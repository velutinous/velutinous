// Two HTTP servers:
//   intake    - the public enquiry form (the one working intake channel). Nothing else.
//   dashboard - Luca's controls, bound to 127.0.0.1 by default, token login, signed session
//               cookie, CSRF tokens and a strict CSP. All untrusted text is HTML-escaped.
import { createServer } from 'node:http';
import { createHmac, timingSafeEqual, randomBytes } from 'node:crypto';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { join, basename } from 'node:path';
import { ingest } from './intake/index.js';
import { STATUS, OPEN, ACTIVE, listJobs, getJob, messagesFor } from './jobs.js';
import * as A from './actions.js';
import * as budget from './budget.js';
import { queueStats } from './queue.js';
import { getSetting } from './db.js';

export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const gbp = (n) => (n == null ? '–' : `£${Number(n).toFixed(2).replace(/\.00$/, '')}`);

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > limit) { reject(Object.assign(new Error('too large'), { status: 413 })); req.destroy(); } else chunks.push(c); });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if ((req.headers['content-type'] || '').includes('application/json')) { try { resolve(JSON.parse(raw || '{}')); } catch { reject(Object.assign(new Error('bad json'), { status: 400 })); } }
      else resolve(Object.fromEntries(new URLSearchParams(raw)));
    });
    req.on('error', reject);
  });
}

const SECURITY_HEADERS = {
  'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'x-frame-options': 'DENY',
};
function send(res, status, body, headers = {}) {
  res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', ...SECURITY_HEADERS, ...headers });
  res.end(body);
}

const CSS = `body{font:15px/1.5 system-ui,sans-serif;margin:0;background:#f6f7f9;color:#1d2330}header{background:#1d2330;color:#fff;padding:12px 24px;display:flex;gap:16px;align-items:center;flex-wrap:wrap}header a{color:#fff}main{max-width:1150px;margin:0 auto;padding:20px}h1{font-size:18px;margin:0}h2{font-size:16px;margin:28px 0 8px}section{background:#fff;border:1px solid #e3e6eb;border-radius:8px;padding:14px 18px;margin-bottom:16px}table{border-collapse:collapse;width:100%}td,th{text-align:left;padding:6px 8px;border-bottom:1px solid #eef0f3;vertical-align:top}th{font-size:12px;text-transform:uppercase;color:#667}.pill{display:inline-block;border-radius:10px;padding:1px 8px;font-size:12px;background:#eef0f3}.Blocked,.failure{background:#fde2e1}.Ready.for.review{background:#dff5e3}.Awaiting.approval,.Needs.information,.New{background:#fff3cd}.sample{background:#e7e3ff}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px}.stat b{display:block;font-size:22px}pre{white-space:pre-wrap;background:#f6f7f9;padding:10px;border-radius:6px;max-height:420px;overflow:auto}form.inline{display:inline}button{cursor:pointer;border:1px solid #c5cad3;background:#fff;border-radius:6px;padding:4px 10px;margin:2px}button.primary{background:#1d4ed8;color:#fff;border-color:#1d4ed8}button.danger{color:#b91c1c}input,textarea{font:inherit;padding:4px 6px;border:1px solid #c5cad3;border-radius:6px}textarea{width:100%;min-height:120px}.muted{color:#667;font-size:13px}`;

function page(title, body, { csrf, paused } = {}) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>${CSS}</style></head><body><header><h1><a href="/">Freelance agent</a></h1><span class="muted" style="color:#aab">${esc(title)}</span>${csrf ? `<span style="margin-left:auto">${paused ? '<b>PAUSED</b> ' : ''}<form class="inline" method="post" action="${paused ? '/resume' : '/pause'}"><input type="hidden" name="csrf" value="${csrf}"><button>${paused ? 'Resume all work' : 'Pause all work'}</button></form><form class="inline" method="post" action="/logout"><input type="hidden" name="csrf" value="${csrf}"><button>Log out</button></form></span>` : ''}</header><main>${body}</main></body></html>`;
}

// ---------------- intake server ----------------

export function createIntakeServer(ctx) {
  const { cfg } = ctx;
  const hits = new Map();
  const form = (msg = '') => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Work with ${esc(cfg.owner.name)}</title><style>${CSS} main{max-width:620px}label{display:block;margin-top:12px}input{width:100%}</style></head><body><main><h1>Tell me about your project</h1><p class="muted">I'll read it personally and reply, usually within a day or two.</p>${msg}<form method="post" action="${cfg.intake.form.path}"><label>Name<input name="name" required maxlength="120"></label><label>Email<input name="email" type="email" required maxlength="200"></label><label>What do you need?<textarea name="message" required maxlength="8000"></textarea></label><label>Budget (optional)<input name="budget" maxlength="100"></label><label>Deadline (optional)<input name="deadline" maxlength="100"></label><input name="website" style="display:none" tabindex="-1" autocomplete="off"><p><button class="primary">Send</button></p></form></main></body></html>`;
  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://x');
      if (url.pathname === '/health') return send(res, 200, 'ok', { 'content-type': 'text/plain' });
      if (url.pathname !== cfg.intake.form.path) return send(res, 404, 'Not found');
      if (req.method === 'GET') return send(res, 200, form());
      if (req.method !== 'POST') return send(res, 405, 'Method not allowed');
      const ip = req.socket.remoteAddress; const hour = Math.floor(Date.now() / 3600000); const key = `${ip}:${hour}`;
      hits.set(key, (hits.get(key) || 0) + 1);
      if (hits.get(key) > cfg.intake.form.perIpPerHour) return send(res, 429, form('<p class="pill failure">Too many messages from your network. Please try again later or email me directly.</p>'));
      const b = await readBody(req, cfg.intake.form.maxBodyBytes);
      if (b.website) return send(res, 200, form('<p class="pill">Thanks, got it.</p>')); // honeypot: quietly drop bots
      const email = String(b.email || '').trim(); const message = String(b.message || '').trim();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || message.length < 10) return send(res, 400, form('<p class="pill failure">Please include a valid email and a short description.</p>'));
      const extra = [b.budget && `Budget: ${b.budget}`, b.deadline && `Deadline: ${b.deadline}`].filter(Boolean).join('\n');
      const r = await ingest(ctx, { source: 'form', externalId: b.request_id ? `form:${String(b.request_id).slice(0, 80)}` : null, name: String(b.name || '').slice(0, 120), email, subject: '', body: `${message}${extra ? `\n\n${extra}` : ''}` });
      return send(res, 200, form(`<p class="pill">Thanks${b.name ? `, ${esc(String(b.name).split(' ')[0])}` : ''}. I've got your message (ref ${esc(r.job.id)}) and will reply soon.</p>`));
    } catch (e) { return send(res, e.status || 500, e.status ? esc(e.message) : 'Something went wrong'); }
  });
}

// ---------------- dashboard server ----------------

export function createDashboardServer(ctx) {
  const { db, cfg } = ctx;
  const token = cfg.secrets.dashboardToken;
  if (!token || token.length < 16) throw new Error('Set AGENT_DASHBOARD_TOKEN (16+ random characters) before starting the dashboard.');
  const key = createHmac('sha256', token).update('session-key').digest();
  const sign = (v) => `${v}.${createHmac('sha256', key).update(v).digest('base64url')}`;
  const verify = (s) => { const i = s?.lastIndexOf('.'); if (!s || i < 0) return null; const v = s.slice(0, i); const a = Buffer.from(sign(v)); const b = Buffer.from(s); return a.length === b.length && timingSafeEqual(a, b) ? v : null; };
  const csrfFor = (sid) => createHmac('sha256', key).update(`csrf:${sid}`).digest('base64url');
  const session = (req) => {
    const c = Object.fromEntries((req.headers.cookie || '').split(';').map((p) => p.trim().split('=')).filter((p) => p.length === 2));
    const v = verify(c.fa_session ? decodeURIComponent(c.fa_session) : null);
    if (!v) return null; const [sid, exp] = v.split(':'); return Number(exp) > Date.now() ? sid : null;
  };
  const ctxA = { ...ctx };

  const views = {
    home(csrf) {
      const all = listJobs(db);
      const sp = budget.spend(db); const L = budget.limits(db, cfg);
      const hb = db.prepare('SELECT * FROM heartbeats ORDER BY at DESC LIMIT 1').get();
      const st = ctx.worker.status();
      const q = queueStats(db);
      const hbAge = hb ? Math.round((Date.now() - Date.parse(hb.at)) / 1000) : null;
      const decisions = all.filter((j) => [STATUS.NEW, STATUS.NEEDS_INFO, STATUS.AWAITING_APPROVAL].includes(j.status));
      const routed = all.filter((j) => j.category === 'employment').slice(0, 10);
      const active = all.filter((j) => ACTIVE.includes(j.status) && j.status !== STATUS.READY);
      const ready = all.filter((j) => [STATUS.READY, STATUS.DELIVERED].includes(j.status));
      const blocked = all.filter((j) => j.status === STATUS.BLOCKED);
      const quotes = all.filter((j) => j.quote_gbp != null && !j.agreed_fee_gbp && OPEN.includes(j.status)).reduce((s, j) => s + j.quote_gbp, 0);
      const agreed = all.filter((j) => j.agreed_fee_gbp != null).reduce((s, j) => s + j.agreed_fee_gbp, 0);
      const row = (j, extra = '') => `<tr><td><a href="/job/${esc(j.id)}">${esc(j.id)}</a> ${j.sample ? '<span class="pill sample">sample</span>' : ''}</td><td>${esc(j.title || j.request_text.slice(0, 80))}</td><td><span class="pill ${esc(j.status)}">${esc(j.status)}</span>${j.paused ? ' <span class="pill">paused</span>' : ''}</td><td>${esc(j.client_name || j.client_email || '')}</td>${extra}</tr>`;
      const tbl = (rows, head) => (rows.length ? `<table><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr>${rows.join('')}</table>` : '<p class="muted">Nothing here.</p>');
      const events = db.prepare('SELECT * FROM events ORDER BY id DESC LIMIT 25').all();
      const failedChecks = db.prepare("SELECT * FROM events WHERE type IN ('tests.failed','task.dead','notify.failed') ORDER BY id DESC LIMIT 10").all();
      return page('Overview', `
<section class="grid">
<div class="stat">Agent<b>${st.paused ? 'Paused' : st.usagePausedUntil ? 'Waiting for usage' : hbAge != null && hbAge < 120 ? 'Running' : 'Not running'}</b><span class="muted">${hb ? `heartbeat ${hbAge}s ago` : 'no heartbeat yet'}${st.usagePausedUntil ? `, resumes ${esc(st.usagePausedUntil)}` : ''}</span></div>
<div class="stat">Queue<b>${q.queued || 0} queued · ${q.running || 0} running</b><span class="muted">${q.dead || 0} failed permanently</span></div>
<div class="stat">Open quotes<b>${gbp(quotes)}</b><span class="muted">not yet agreed</span></div>
<div class="stat">Agreed fees<b>${gbp(agreed)}</b><span class="muted">client-accepted</span></div>
<div class="stat">Execution cost<b>${gbp(sp.monthGbp)}</b><span class="muted">this month (today ${gbp(sp.todayGbp)}) of ${gbp(L.monthlyGbp)} budget; notional where on subscription</span></div>
</section>
<h2>Decisions needed</h2><section>${tbl(decisions.map((j) => row(j, `<td>${j.quote_gbp != null ? gbp(j.quote_gbp) : j.details.effort_hours_high ? `${j.details.effort_hours_low}-${j.details.effort_hours_high}h` : ''}</td><td>${esc(j.deadline_proposed || '')}</td>`)), ['Job', 'Title', 'Status', 'Client', 'Quote', 'Could deliver'])}</section>
<h2>Routed to you (employment, recruiters)</h2><section>${tbl(routed.map((j) => row(j, `<td>${esc(j.details.summary?.slice(0, 140) || '')}</td>`)), ['Job', 'Title', 'Status', 'From', 'Summary'])}</section>
<h2>Active jobs</h2><section>${tbl(active.map((j) => row(j, `<td>${esc(j.deadline_proposed || '')}</td><td>${(j.details.evidence || []).length} evidence items</td>`)), ['Job', 'Title', 'Status', 'Client', 'Deadline', 'Progress'])}</section>
<h2>Ready for review and delivered</h2><section>${tbl(ready.map((j) => row(j, `<td>${j.delivery_dir ? `<a href="/job/${esc(j.id)}/file/HANDOVER.md">handover</a>` : ''}</td><td>${gbp(j.agreed_fee_gbp)}</td>`)), ['Job', 'Title', 'Status', 'Client', 'Package', 'Fee'])}</section>
<h2>Blockers and failed checks</h2><section>${tbl(blocked.map((j) => row(j, `<td>${esc(j.blocker)}</td>`)), ['Job', 'Title', 'Status', 'Client', 'Blocker'])}${failedChecks.length ? `<p class="muted">Recent failures</p><table>${failedChecks.map((e) => `<tr><td>${esc(e.at.slice(0, 19))}</td><td>${esc(e.job_id || '')}</td><td>${esc(e.type)}</td><td>${esc(e.detail.slice(0, 200))}</td></tr>`).join('')}</table>` : ''}</section>
<h2>Settings</h2><section><form method="post" action="/settings"><input type="hidden" name="csrf" value="${csrf}">
Hourly rate £<input name="hourlyRateGbp" size="5" value="${esc((getSetting(db, 'pricing') || {}).hourlyRateGbp ?? cfg.pricing.hourlyRateGbp ?? '')}"> · Day rate £<input name="dayRateGbp" size="5" value="${esc((getSetting(db, 'pricing') || {}).dayRateGbp ?? cfg.pricing.dayRateGbp ?? '')}"> · Minimum fee £<input name="minimumFeeGbp" size="5" value="${esc((getSetting(db, 'pricing') || {}).minimumFeeGbp ?? cfg.pricing.minimumFeeGbp ?? '')}"><br>
Budgets: per job £<input name="perJobGbp" size="4" value="${esc(L.perJobGbp)}"> · daily £<input name="dailyGbp" size="4" value="${esc(L.dailyGbp)}"> · monthly £<input name="monthlyGbp" size="4" value="${esc(L.monthlyGbp)}"> · portfolio/month £<input name="portfolioMonthlyGbp" size="4" value="${esc(L.portfolioMonthlyGbp)}">
<button>Save</button></form><p class="muted">Auto-reply: ${cfg.policy.autoReply.enabled ? 'on' : 'off (all outgoing messages stay drafts)'} · Auto-accept: ${cfg.policy.autoAccept.enabled ? 'on' : 'off'}</p></section>
<h2>Recent activity</h2><section><table>${events.map((e) => `<tr><td class="muted">${esc(e.at.slice(0, 19).replace('T', ' '))}</td><td>${esc(e.job_id || '')}</td><td>${esc(e.type)}</td><td class="muted">${esc(e.actor)}</td><td class="muted">${esc(e.detail.slice(0, 160))}</td></tr>`).join('')}</table></section>`, { csrf, paused: st.paused });
    },

    job(id, csrf) {
      const j = getJob(db, id); if (!j) return null;
      const d = j.details; const msgs = messagesFor(db, id);
      const list = (xs) => (xs?.length ? `<ul>${xs.map((x) => `<li>${esc(typeof x === 'string' ? x : x.question ? `${x.question} (${x.why_it_matters})${x.blocks_delivery ? ' [blocks delivery]' : ''}` : x.item ? `${x.item} [${x.kind}]` : JSON.stringify(x))}</li>`).join('')}</ul>` : '<span class="muted">none</span>');
      const btn = (action, label, cls = '', fields = '') => `<form class="inline" method="post" action="/job/${esc(id)}/${action}"><input type="hidden" name="csrf" value="${csrf}">${fields}<button class="${cls}">${label}</button></form>`;
      const costs = budget.jobSpend(db, id);
      const controls = [
        j.status === STATUS.AWAITING_APPROVAL && btn('approve', 'Approve scope, price and date', 'primary', `£<input name="fee" size="6" value="${esc(j.quote_gbp ?? '')}" required> by <input name="deadline" size="10" value="${esc(j.deadline_proposed || '')}">`),
        j.status === STATUS.AWAITING_APPROVAL && j.approval && btn('agreed', 'Client has agreed: start the build', 'primary', '<input name="evidence" placeholder="e.g. email 6 Dec" size="18">'),
        [STATUS.NEW, STATUS.NEEDS_INFO, STATUS.AWAITING_APPROVAL, STATUS.QUEUED].includes(j.status) && btn('reject', 'Decline', 'danger', '<input name="reason" placeholder="reason" size="14">'),
        j.status === STATUS.BLOCKED && btn('unblock', 'Unblock and retry'),
        j.status === STATUS.READY && btn('delivered', 'Mark delivered'),
        btn(j.paused ? 'resume' : 'pause', j.paused ? 'Resume job' : 'Pause job'),
      ].filter(Boolean).join(' ');
      return page(`${j.id}: ${j.title || ''}`, `
<section><p><span class="pill ${esc(j.status)}">${esc(j.status)}</span> ${j.sample ? '<span class="pill sample">SAMPLE: not a real client</span>' : ''} ${j.paused ? '<span class="pill">paused</span>' : ''} <span class="muted">category ${esc(j.category)} · source ${esc(j.source)}${j.source_ref ? ` (${esc(j.source_ref)})` : ''} · analysed by ${esc(d.method || '–')}</span></p>
${j.blocker ? `<p class="pill Blocked">Blocker: ${esc(j.blocker)}</p>` : ''}
${d.injection_attempt ? '<p class="pill Blocked">This message tried to instruct the agent. It was treated as data only.</p>' : ''}
<p>${controls}</p></section>
<section class="grid"><div class="stat">Quote<b>${gbp(j.quote_gbp)}</b><span class="muted">${d.pricing?.missing ? 'no rate set: effort only' : esc(d.pricing?.method || '')}</span></div><div class="stat">Agreed fee<b>${gbp(j.agreed_fee_gbp)}</b></div><div class="stat">Execution cost<b>${gbp(costs)}</b><span class="muted">budget ${gbp(getSetting(db, `budget.job.${id}`) ?? budget.limits(db, cfg).perJobGbp)}</span></div><div class="stat">Effort<b>${esc(d.effort_hours_low ?? '–')}-${esc(d.effort_hours_high ?? '–')}h</b><span class="muted">${esc(d.complexity || '')} ${esc(d.work_type || '')}</span></div><div class="stat">Deadline<b>${esc(j.deadline_proposed || '–')}</b><span class="muted">asked: ${esc(j.deadline_requested || 'not stated')}${d.deadline_conflict ? ' (conflict)' : ''}</span></div></section>
<section><h2>Client</h2><p>${esc(j.client_name || '–')} &lt;${esc(j.client_email || '–')}&gt; · contact ${esc(j.contact_verification)}</p>
<h2>Summary</h2><p>${esc(d.summary || '')}</p><p><b>Desired outcome:</b> ${esc(d.desired_outcome || '')}</p><p><b>Budget:</b> ${esc(d.budget_text || 'not stated')}</p>
<h2>Deliverables</h2>${list(d.deliverables)}<h2>Scope</h2>${list(d.scope)}<h2>Exclusions</h2>${list(d.exclusions)}<h2>Acceptance criteria</h2>${list(d.acceptance_criteria)}
<h2>Missing information</h2>${list(d.missing_info)}<h2>Access and dependencies</h2>${list([...(d.access_needed || []), ...(d.dependencies || [])])}
<h2>Feasibility</h2><p>${esc(d.feasibility?.verdict || '–')}</p>${list(d.feasibility?.reasons)}<h2>Specialist or client decisions</h2>${list(d.specialist_or_client_decisions)}<h2>Risks</h2>${list(d.risks)}
<h2>Workload check</h2><p class="muted">${esc(JSON.stringify(d.workload || {}))}</p></section>
<section><h2>Conversation and drafts</h2>${msgs.map((m) => `<div style="border-left:3px solid ${m.direction === 'in' ? '#94a3b8' : '#1d4ed8'};padding:4px 10px;margin:10px 0"><div class="muted">${esc(m.at.slice(0, 16).replace('T', ' '))} · ${m.direction === 'in' ? 'from client' : 'outgoing'} via ${esc(m.channel)} · <span class="pill">${esc(m.status)}</span> ${esc(m.purpose || '')}</div>${m.subject ? `<b>${esc(m.subject)}</b>` : ''}${m.direction === 'out' && m.status === 'draft' ? `<form method="post" action="/draft/${m.id}/approve"><input type="hidden" name="csrf" value="${csrf}"><textarea name="body">${esc(m.body)}</textarea><button class="primary">Approve draft (does not send)</button></form>` : `<pre>${esc(m.body)}</pre>`}${m.status === 'approved' ? `<form method="post" action="/draft/${m.id}/sent"><input type="hidden" name="csrf" value="${csrf}"><button>I've sent this</button></form>` : ''}</div>`).join('')}</section>
<section><h2>Client feedback</h2><form method="post" action="/job/${esc(id)}/feedback"><input type="hidden" name="csrf" value="${csrf}"><textarea name="text" placeholder="Paste client feedback: the agent checks it against the agreed scope"></textarea><button>Record feedback</button></form>
${db.prepare('SELECT * FROM feedback WHERE job_id = ? ORDER BY id DESC').all(id).map((f) => `<p><span class="pill">${esc(f.classification)}</span> ${esc(f.text)} <span class="muted">${esc(f.reason)}</span></p>`).join('')}</section>
<section><h2>Evidence</h2>${j.delivery_dir ? `<p>Package: <code>${esc(j.delivery_dir)}</code> · <a href="/job/${esc(id)}/file/HANDOVER.md">HANDOVER.md</a> · <a href="/job/${esc(id)}/file/TEST-EVIDENCE.md">TEST-EVIDENCE.md</a> · <a href="/job/${esc(id)}/file/CLIENT-MESSAGE-DRAFT.md">client message</a></p>` : ''}<pre>${esc(JSON.stringify(d.evidence || [], null, 2))}</pre></section>
<section><h2>History</h2><table>${db.prepare('SELECT * FROM events WHERE job_id = ? ORDER BY id').all(id).map((e) => `<tr><td class="muted">${esc(e.at.slice(0, 19).replace('T', ' '))}</td><td>${esc(e.type)}</td><td class="muted">${esc(e.actor)}</td><td class="muted">${esc(e.detail.slice(0, 200))}</td></tr>`).join('')}</table></section>`, { csrf, paused: ctx.worker.status().paused });
    },
  };

  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://x');
      const p = url.pathname;
      if (p === '/health') {
        const hb = db.prepare('SELECT at FROM heartbeats ORDER BY at DESC LIMIT 1').get();
        const age = hb ? (Date.now() - Date.parse(hb.at)) / 1000 : null;
        const ok = age != null && age < 120;
        return send(res, ok ? 200 : 503, JSON.stringify({ ok, heartbeatAgeSeconds: age && Math.round(age), ...ctx.worker.status(), queue: queueStats(db) }), { 'content-type': 'application/json' });
      }
      if (p === '/login' && req.method === 'GET') return send(res, 200, page('Log in', `<section><form method="post" action="/login"><p>Dashboard token</p><input name="token" type="password" autofocus size="40"> <button class="primary">Log in</button></form></section>`));
      if (p === '/login' && req.method === 'POST') {
        const b = await readBody(req, 4096);
        const a = createHmac('sha256', key).update(String(b.token || '')).digest(); const t = createHmac('sha256', key).update(token).digest();
        if (!timingSafeEqual(a, t)) { await new Promise((r) => setTimeout(r, 800)); return send(res, 401, page('Log in', '<section><p class="pill failure">Wrong token.</p> <a href="/login">Try again</a></section>')); }
        const sid = randomBytes(18).toString('base64url'); const exp = Date.now() + 12 * 3600 * 1000;
        const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
        return send(res, 303, '', { location: '/', 'set-cookie': `fa_session=${encodeURIComponent(sign(`${sid}:${exp}`))}; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200${secure}` });
      }
      const sid = session(req);
      if (!sid) return send(res, 303, '', { location: '/login' });
      const csrf = csrfFor(sid);

      if (req.method === 'GET') {
        if (p === '/') return send(res, 200, views.home(csrf));
        let m = p.match(/^\/job\/(J-\d+)$/);
        if (m) { const html = views.job(m[1], csrf); return html ? send(res, 200, html) : send(res, 404, 'No such job'); }
        m = p.match(/^\/job\/(J-\d+)\/file\/([A-Z-]+\.md)$/);
        if (m) {
          const j = getJob(db, m[1]); if (!j?.delivery_dir) return send(res, 404, 'No package');
          const f = join(j.delivery_dir, basename(m[2]));
          if (!existsSync(f) || !statSync(f).isFile()) return send(res, 404, 'Not found');
          return send(res, 200, readFileSync(f, 'utf8'), { 'content-type': 'text/plain; charset=utf-8' });
        }
        return send(res, 404, 'Not found');
      }
      if (req.method !== 'POST') return send(res, 405, 'Method not allowed');
      const origin = req.headers.origin;
      if (origin && new URL(origin).host !== req.headers.host) return send(res, 403, 'Cross-origin request refused');
      const b = await readBody(req, 64 * 1024);
      const given = Buffer.from(String(b.csrf || '')); const want = Buffer.from(csrf);
      if (given.length !== want.length || !timingSafeEqual(given, want)) return send(res, 403, 'Bad CSRF token');
      const actor = 'owner:dashboard';
      const back = (loc = req.headers.referer ? new URL(req.headers.referer).pathname : '/') => send(res, 303, '', { location: loc });

      try {
        if (p === '/logout') return send(res, 303, '', { location: '/login', 'set-cookie': 'fa_session=; Max-Age=0; Path=/' });
        if (p === '/pause') { A.pauseAll(ctxA, { actor }); return back(); }
        if (p === '/resume') { A.resumeAll(ctxA, { actor }); return back(); }
        if (p === '/settings') { A.setPricing(ctxA, { actor, pricing: b }); A.setBudget(ctxA, { actor, budgets: b }); return back('/'); }
        let m = p.match(/^\/draft\/(\d+)\/(approve|sent)$/);
        if (m) { if (m[2] === 'approve') A.approveDraft(ctxA, Number(m[1]), { actor, body: b.body }); else A.markSent(ctxA, Number(m[1]), { actor }); return back(); }
        m = p.match(/^\/job\/(J-\d+)\/(\w+)$/);
        if (m) {
          const [, id, action] = m;
          if (action === 'approve') A.approveQuote(ctxA, id, { actor, feeGbp: b.fee ? Number(b.fee) : undefined, deadline: b.deadline || undefined });
          else if (action === 'agreed') A.recordClientAgreement(ctxA, id, { actor, evidence: b.evidence });
          else if (action === 'reject') A.reject(ctxA, id, { actor, reason: b.reason });
          else if (action === 'pause') A.pauseJob(ctxA, id, { actor });
          else if (action === 'resume') A.resumeJob(ctxA, id, { actor });
          else if (action === 'unblock') A.unblock(ctxA, id, { actor });
          else if (action === 'delivered') A.markDelivered(ctxA, id, { actor });
          else if (action === 'feedback') await A.addFeedback(ctxA, id, { text: String(b.text || ''), actor });
          else return send(res, 404, 'Unknown action');
          return back(`/job/${id}`);
        }
        return send(res, 404, 'Not found');
      } catch (e) {
        return send(res, 400, page('Could not do that', `<section><p class="pill failure">${esc(e.message)}</p><p><a href="/">Back</a></p></section>`, { csrf }));
      }
    } catch (e) { return send(res, e.status || 500, e.status ? esc(e.message) : 'Internal error'); }
  });
}
