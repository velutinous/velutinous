// Telegram control channel: Luca's chat only. Messages from any other chat are ignored and
// logged. Commands: /status, /approve J-0001 [fee], /agreed J-0001, /reject J-0001 reason,
// /pause, /resume, /pausejob J-0001, /resumejob J-0001.
import * as A from '../actions.js';
import { getSetting, setSetting, logEvent } from '../db.js';
import { listJobs, OPEN } from '../jobs.js';

export async function handleCommand(ctx, text) {
  const actor = 'owner:telegram';
  const [cmd, id, ...rest] = text.trim().split(/\s+/);
  const jobId = id?.toUpperCase();
  switch (cmd.toLowerCase().replace(/@.*/, '')) {
    case '/status': {
      const open = listJobs(ctx.db, { statuses: OPEN });
      return open.length ? open.slice(0, 15).map((j) => `${j.id} ${j.status}: ${j.title}`).join('\n') : 'No open jobs.';
    }
    case '/approve': { const fee = rest[0] ? Number(rest[0].replace(/[£,]/g, '')) : undefined; const j = A.approveQuote(ctx, jobId, { actor, feeGbp: fee }); return `Approved ${j.id} at £${j.approval.feeGbp}, delivery ${j.approval.deadline}. Proposal draft marked approved; send it, then /agreed ${j.id} once the client accepts.`; }
    case '/agreed': { const j = A.recordClientAgreement(ctx, jobId, { actor, evidence: rest.join(' ') || 'client accepted (via Telegram)' }); return `${j.id} queued for build.`; }
    case '/reject': A.reject(ctx, jobId, { actor, reason: rest.join(' ') }); return `${jobId} declined.`;
    case '/pause': A.pauseAll(ctx, { actor }); return 'All work paused.';
    case '/resume': A.resumeAll(ctx, { actor }); return 'Resumed.';
    case '/pausejob': A.pauseJob(ctx, jobId, { actor }); return `${jobId} paused.`;
    case '/resumejob': A.resumeJob(ctx, jobId, { actor }); return `${jobId} resumed.`;
    default: return 'Commands: /status, /approve J-0001 [fee], /agreed J-0001, /reject J-0001 reason, /pause, /resume, /pausejob J-0001, /resumejob J-0001';
  }
}

export async function pollTelegram(ctx, { fetchImpl = globalThis.fetch } = {}) {
  const { db, cfg } = ctx;
  const token = cfg.secrets.telegramToken; const chat = String(cfg.notify.telegram.chatId || '');
  if (!cfg.notify.telegram.enabled || !token || !chat) return { skipped: 'telegram not configured' };
  const offset = getSetting(db, 'telegram.offset', 0);
  const res = await fetchImpl(`https://api.telegram.org/bot${token}/getUpdates?timeout=0&offset=${offset}`, { signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw Object.assign(new Error(`telegram getUpdates ${res.status}`), { retryable: true });
  const { result = [] } = await res.json();
  for (const u of result) {
    setSetting(db, 'telegram.offset', u.update_id + 1, 'system');
    const m = u.message; if (!m?.text) continue;
    if (String(m.chat.id) !== chat) { logEvent(db, { type: 'telegram.ignored', actor: 'telegram', detail: { chat: m.chat.id } }); continue; }
    let reply;
    try { reply = await handleCommand(ctx, m.text); } catch (e) { reply = `Couldn't do that: ${e.message}`; }
    await fetchImpl(`https://api.telegram.org/bot${token}/sendMessage`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chat_id: chat, text: reply }) });
  }
  return { processed: result.length };
}
