// Notifications to Luca: Telegram when configured, always the dashboard feed and a log file.
// Deduplicated, so a retried task or a restart never sends the same alert twice.
import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { now, logEvent } from './db.js';

export function makeNotifier({ db, cfg, fetchImpl = globalThis.fetch }) {
  const logFile = join(cfg.dataDir, 'notifications.log');
  mkdirSync(cfg.dataDir, { recursive: true });

  async function telegram(text) {
    const token = cfg.secrets.telegramToken; const chat = cfg.notify.telegram.chatId;
    if (!cfg.notify.telegram.enabled || !token || !chat) return 'telegram:not-configured';
    const res = await fetchImpl(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: chat, text: text.slice(0, 3900), disable_web_page_preview: true }),
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw new Error(`telegram ${res.status}`);
    return 'telegram:ok';
  }

  return {
    async send({ kind, jobId = null, text, dedupeKey = null }) {
      const key = dedupeKey || `${kind}:${jobId || ''}:${text}`;
      const at = now();
      try {
        db.prepare('INSERT INTO notifications (at, kind, job_id, text, dedupe_key) VALUES (?,?,?,?,?)').run(at, kind, jobId, text, key);
      } catch (e) {
        if (/UNIQUE/.test(e.message)) return { sent: false, duplicate: true };
        throw e;
      }
      appendFileSync(logFile, `${at} [${kind}] ${text}\n`);
      let delivered;
      try { delivered = await telegram(`${kind === 'failure' ? '⚠️ ' : ''}${text}`); }
      catch (e) { delivered = `telegram:failed (${e.message})`; logEvent(db, { jobId, type: 'notify.failed', actor: 'notify', detail: { error: e.message } }); }
      db.prepare('UPDATE notifications SET delivered = ? WHERE dedupe_key = ?').run(delivered, key);
      return { sent: true, delivered };
    },
  };
}
