// Email intake via a drop folder of .eml files. Any forwarder can feed it (a Gmail/Outlook rule
// plus a small sync script, fetchmail, or a Cloudflare Email Worker). Processed files move to
// processed/. Message-ID gives duplicate-event protection; In-Reply-To/[J-0001] threads replies.
import { readdirSync, readFileSync, renameSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { ingest } from './index.js';

export function parseEml(raw) {
  const text = raw.replace(/\r\n/g, '\n');
  const split = text.indexOf('\n\n');
  const head = text.slice(0, split).replace(/\n[ \t]+/g, ' ');
  let body = text.slice(split + 2);
  const h = {};
  for (const line of head.split('\n')) { const i = line.indexOf(':'); if (i > 0) h[line.slice(0, i).toLowerCase()] = line.slice(i + 1).trim(); }
  const ct = h['content-type'] || '';
  const boundary = (ct.match(/boundary="?([^";]+)"?/) || [])[1];
  if (boundary) {
    const part = body.split(`--${boundary}`).find((p) => /content-type:\s*text\/plain/i.test(p));
    if (part) body = part.slice(part.indexOf('\n\n') + 2);
  }
  if (/quoted-printable/i.test(h['content-transfer-encoding'] || '') || /quoted-printable/i.test(body.slice(0, 200))) body = body.replace(/=\n/g, '').replace(/=([0-9A-F]{2})/g, (_, x) => String.fromCharCode(parseInt(x, 16)));
  const from = h.from || '';
  const email = (from.match(/<([^>]+)>/) || [null, from])[1]?.trim();
  const name = from.includes('<') ? from.slice(0, from.indexOf('<')).replace(/"/g, '').trim() : null;
  const auth = h['authentication-results'] || '';
  return {
    name, email, subject: h.subject || '', body: body.trim(),
    messageId: h['message-id'] || null, inReplyTo: h['in-reply-to'] || null,
    verification: /dkim=pass/i.test(auth) && /spf=pass|dmarc=pass/i.test(auth) ? 'email-dkim-pass' : 'unverified',
  };
}

export async function pollMaildir(ctx) {
  const { db, cfg } = ctx;
  const e = cfg.intake.email;
  if (!e.enabled) return { skipped: 'email intake disabled' };
  const dir = e.maildir; const done = join(dir, 'processed');
  if (!existsSync(dir)) return { processed: 0 };
  mkdirSync(done, { recursive: true });
  let n = 0;
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.eml')).sort()) {
    const m = parseEml(readFileSync(join(dir, f), 'utf8'));
    let threadRef = null;
    if (m.inReplyTo) {
      const row = db.prepare("SELECT job_id FROM seen_events WHERE source = 'email' AND external_id = ?").get(m.inReplyTo);
      threadRef = row?.job_id || null;
    }
    await ingest(ctx, { source: 'email', externalId: m.messageId || `file:${f}`, name: m.name, email: m.email, subject: m.subject, body: m.body, verification: m.verification, threadRef });
    renameSync(join(dir, f), join(done, f));
    n++;
  }
  return { processed: n };
}
