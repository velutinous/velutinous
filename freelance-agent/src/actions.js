// Owner controls. Every function here takes an `actor` that must come from a trusted channel
// (authenticated dashboard session, Luca's Telegram chat, or the local CLI). Enquiries, emails,
// issues and repository content never reach these functions.
import { STATUS, getJob, transition, updateJob, TransitionError } from './jobs.js';
import { enqueue, cancelForJob } from './queue.js';
import { logEvent, now, setSetting, getSetting } from './db.js';
import { wrapUntrusted } from './brain.js';

const TRUSTED = /^(owner:(dashboard|telegram|cli)|policy:auto-accept)$/;
function assertTrusted(actor) {
  if (!TRUSTED.test(actor)) throw new Error(`untrusted actor "${actor}" cannot perform owner actions`);
}

export function approveQuote(ctx, jobId, { actor, feeGbp, deadline, note } = {}) {
  assertTrusted(actor);
  const { db } = ctx;
  const job = getJob(db, jobId);
  if (job.status !== STATUS.AWAITING_APPROVAL) throw new TransitionError(`${jobId} is ${job.status}, not awaiting approval`);
  const fee = feeGbp ?? job.quote_gbp;
  if (fee == null) throw new Error('set a price before approving (no rates are configured)');
  updateJob(db, jobId, { agreed_fee_gbp: null, quote_gbp: fee, deadline_proposed: deadline || job.deadline_proposed, approval: { by: actor, at: now(), feeGbp: fee, deadline: deadline || job.deadline_proposed, note: note || null } }, { actor });
  // The proposal draft is now approved to send. Sending itself is a separate, explicit step.
  db.prepare("UPDATE messages SET status = 'approved', approved_by = ?, approved_at = ? WHERE job_id = ? AND direction = 'out' AND status = 'draft' AND purpose = 'proposal'").run(actor, now(), jobId);
  logEvent(db, { jobId, type: 'owner.approved_quote', actor, detail: { feeGbp: fee, deadline } });
  return getJob(db, jobId);
}

/** Luca records that the client accepted the approved scope and price. Starts the build. */
export function recordClientAgreement(ctx, jobId, { actor, evidence }) {
  assertTrusted(actor);
  const { db, cfg } = ctx;
  const job = getJob(db, jobId);
  if (!job.approval) throw new Error(`${jobId}: approve the scope and price first`);
  updateJob(db, jobId, { agreed_fee_gbp: job.approval.feeGbp, client_agreed: { by: actor, at: now(), evidence: evidence || 'confirmed by Luca' } }, { actor });
  transition(db, jobId, STATUS.QUEUED, { actor, reason: 'client agreed scope' });
  enqueue(db, 'job.build', { jobId, idempotencyKey: `build:${jobId}:1`, maxAttempts: cfg.limits.maxAttempts });
  return getJob(db, jobId);
}

export function reject(ctx, jobId, { actor, reason }) {
  assertTrusted(actor);
  cancelForJob(ctx.db, jobId);
  return transition(ctx.db, jobId, STATUS.DECLINED, { actor, reason: reason || 'declined by Luca' });
}

export function setPrice(ctx, jobId, { actor, feeGbp }) {
  assertTrusted(actor);
  return updateJob(ctx.db, jobId, { quote_gbp: Number(feeGbp) }, { actor });
}

export function pauseJob(ctx, jobId, { actor }) { assertTrusted(actor); return updateJob(ctx.db, jobId, { paused: true }, { actor }); }
export function resumeJob(ctx, jobId, { actor }) { assertTrusted(actor); return updateJob(ctx.db, jobId, { paused: false }, { actor }); }
export function pauseAll(ctx, { actor, reason = 'paused by Luca' }) { assertTrusted(actor); setSetting(ctx.db, 'paused', { paused: true, reason, at: now() }, actor); }
export function resumeAll(ctx, { actor }) { assertTrusted(actor); setSetting(ctx.db, 'paused', { paused: false, at: now() }, actor); setSetting(ctx.db, 'usagePause', null, actor); }

export function approveDraft(ctx, messageId, { actor, body }) {
  assertTrusted(actor);
  const { db } = ctx;
  const m = db.prepare("SELECT * FROM messages WHERE id = ? AND direction = 'out'").get(messageId);
  if (!m) throw new Error('no such draft');
  if (body) db.prepare('UPDATE messages SET body = ? WHERE id = ?').run(body, messageId);
  db.prepare("UPDATE messages SET status = 'approved', approved_by = ?, approved_at = ? WHERE id = ?").run(actor, now(), messageId);
  logEvent(db, { jobId: m.job_id, type: 'owner.approved_draft', actor, detail: { messageId } });
}

/** No outbound mail channel is wired yet: Luca sends the approved text himself, then marks it sent. */
export function markSent(ctx, messageId, { actor }) {
  assertTrusted(actor);
  const m = ctx.db.prepare("SELECT * FROM messages WHERE id = ? AND direction = 'out'").get(messageId);
  if (m.status !== 'approved') throw new Error('approve the draft before marking it sent');
  ctx.db.prepare("UPDATE messages SET status = 'sent' WHERE id = ?").run(messageId);
  logEvent(ctx.db, { jobId: m.job_id, type: 'message.sent', actor, detail: { messageId, via: 'manual' } });
}

export function markDelivered(ctx, jobId, { actor }) {
  assertTrusted(actor);
  return transition(ctx.db, jobId, STATUS.DELIVERED, { actor, reason: 'handed over' });
}

export function unblock(ctx, jobId, { actor }) {
  assertTrusted(actor);
  const { db, cfg } = ctx;
  const job = getJob(db, jobId);
  if (job.status !== STATUS.BLOCKED) throw new TransitionError(`${jobId} is not blocked`);
  const back = [STATUS.BUILDING, STATUS.TESTING].includes(job.blocked_from) ? STATUS.QUEUED : job.blocked_from;
  transition(db, jobId, back, { actor, reason: 'unblocked by Luca' });
  if (back === STATUS.QUEUED) enqueue(db, 'job.build', { jobId, idempotencyKey: `build:${jobId}:unblock:${Date.now()}`, maxAttempts: cfg.limits.maxAttempts });
  return getJob(db, jobId);
}

export function setBudget(ctx, { actor, budgets }) {
  assertTrusted(actor);
  const clean = {};
  for (const k of ['perJobGbp', 'dailyGbp', 'monthlyGbp', 'portfolioMonthlyGbp']) if (budgets[k] != null && budgets[k] !== '') clean[k] = Math.max(0, Number(budgets[k]));
  setSetting(ctx.db, 'budgets', { ...(getSetting(ctx.db, 'budgets') || {}), ...clean }, actor);
}

export function setPricing(ctx, { actor, pricing }) {
  assertTrusted(actor);
  const clean = {};
  for (const k of ['hourlyRateGbp', 'dayRateGbp', 'minimumFeeGbp']) if (pricing[k] != null && pricing[k] !== '') clean[k] = Math.max(0, Number(pricing[k]));
  setSetting(ctx.db, 'pricing', { ...(getSetting(ctx.db, 'pricing') || {}), ...clean }, actor);
}

const FEEDBACK_SCHEMA = { type: 'object', additionalProperties: false, required: ['classification', 'reason'], properties: { classification: { type: 'string', enum: ['in_scope', 'additional_scope', 'question', 'unclear'] }, reason: { type: 'string' } } };

/**
 * Client feedback after delivery or review. In-scope fixes to agreed acceptance criteria are
 * queued automatically (that work is already agreed). Anything new is flagged for a quote.
 */
export async function addFeedback(ctx, jobId, { text, actor = 'owner:dashboard' }) {
  const { db, brain, notify, cfg } = ctx;
  const job = getJob(db, jobId);
  const acceptance = job.details.acceptance_criteria || [];
  const r = await brain.json({
    purpose: 'feedback', jobId,
    system: 'Compare client feedback with the agreed scope and acceptance criteria. in_scope = the delivered work does not meet something already agreed. additional_scope = asks for anything not in the agreed scope (needs a new quote). question = only asks for information.',
    prompt: `Agreed scope: ${JSON.stringify(job.details.scope || [])}\nExclusions: ${JSON.stringify(job.details.exclusions || [])}\nAcceptance criteria: ${JSON.stringify(acceptance)}\nFeedback:\n${wrapUntrusted('client-feedback', text)}`,
    schema: FEEDBACK_SCHEMA, input: { text, acceptance },
  });
  const res = db.prepare('INSERT INTO feedback (job_id, at, text, classification, reason) VALUES (?,?,?,?,?)').run(jobId, now(), text, r.classification, r.reason);
  logEvent(db, { jobId, type: 'feedback', actor, detail: r });
  if (r.classification === 'in_scope' && [STATUS.READY, STATUS.DELIVERED].includes(job.status)) {
    transition(db, jobId, STATUS.QUEUED, { reason: 'agreed revision' });
    enqueue(db, 'job.build', { jobId, payload: { revision: Number(res.lastInsertRowid), feedback: text }, idempotencyKey: `revision:${jobId}:${res.lastInsertRowid}`, maxAttempts: cfg.limits.maxAttempts });
  } else {
    await notify.send({ kind: 'decision', jobId, text: `Feedback on ${jobId} looks like ${r.classification.replace('_', ' ')}: ${r.reason} Nothing promised to the client.` });
  }
  return r;
}
