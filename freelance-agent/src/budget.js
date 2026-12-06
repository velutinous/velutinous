// Spending limits. Every model call is checked before it starts and recorded after it ends.
// Costs are the runner's own reported figures (notional list price when running on a
// subscription), converted to GBP. Quotes and agreed fees are kept separately on the job.
import { now, getSetting, logEvent } from './db.js';

export class BudgetError extends Error { constructor(m) { super(m); this.retryable = false; this.code = 'BUDGET'; } }

function sum(db, where, ...args) {
  return db.prepare(`SELECT COALESCE(SUM(amount_gbp), 0) s FROM costs WHERE ${where}`).get(...args).s;
}

export function spend(db) {
  const day = new Date().toISOString().slice(0, 10);
  const month = day.slice(0, 7);
  return {
    todayGbp: sum(db, "substr(at,1,10) = ? AND budget != 'portfolio'", day),
    monthGbp: sum(db, "substr(at,1,7) = ? AND budget != 'portfolio'", month),
    portfolioMonthGbp: sum(db, "substr(at,1,7) = ? AND budget = 'portfolio'", month),
  };
}
export function jobSpend(db, jobId) { return sum(db, 'job_id = ?', jobId); }

export function limits(db, cfg) {
  // Luca can raise or lower limits from the dashboard; those override config.json.
  return { ...cfg.budgets, ...(getSetting(db, 'budgets') || {}) };
}

export function check(db, cfg, { jobId = null, budget = 'client', estimateGbp = 0 } = {}) {
  const L = limits(db, cfg);
  const s = spend(db);
  if (budget === 'portfolio') {
    if (s.portfolioMonthGbp + estimateGbp > L.portfolioMonthlyGbp) throw new BudgetError(`portfolio budget reached (£${s.portfolioMonthGbp.toFixed(2)} of £${L.portfolioMonthlyGbp})`);
    return;
  }
  if (s.todayGbp + estimateGbp > L.dailyGbp) throw new BudgetError(`daily budget reached (£${s.todayGbp.toFixed(2)} of £${L.dailyGbp})`);
  if (s.monthGbp + estimateGbp > L.monthlyGbp) throw new BudgetError(`monthly budget reached (£${s.monthGbp.toFixed(2)} of £${L.monthlyGbp})`);
  if (jobId) {
    const perJob = getSetting(db, `budget.job.${jobId}`) ?? L.perJobGbp;
    const j = jobSpend(db, jobId);
    if (j + estimateGbp > perJob) throw new BudgetError(`job ${jobId} budget reached (£${j.toFixed(2)} of £${perJob})`);
  }
}

export function record(db, { jobId = null, budget = 'client', kind, amountGbp, detail = null }) {
  db.prepare('INSERT INTO costs (at, job_id, budget, kind, amount_gbp, detail) VALUES (?,?,?,?,?,?)')
    .run(now(), jobId, budget, kind, amountGbp, detail ? JSON.stringify(detail) : null);
  if (amountGbp > 0) logEvent(db, { jobId, type: 'cost', actor: 'budget', detail: { kind, amountGbp: Number(amountGbp.toFixed(4)) } });
}
