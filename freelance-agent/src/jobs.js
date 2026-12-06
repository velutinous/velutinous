// Job records: one per enquiry, a validated status machine, deduplication and conversation history.
import { createHash } from 'node:crypto';
import { now, logEvent, nextId } from './db.js';

export const STATUS = Object.freeze({
  NEW: 'New',
  NEEDS_INFO: 'Needs information',
  AWAITING_APPROVAL: 'Awaiting approval',
  QUEUED: 'Queued',
  BUILDING: 'Building',
  TESTING: 'Testing',
  READY: 'Ready for review',
  DELIVERED: 'Delivered',
  BLOCKED: 'Blocked',
  // Terminal outcomes for records that will not be built:
  DECLINED: 'Declined',   // a project we chose not to take, or the client walked away
  CLOSED: 'Closed',       // not client work (recruiter, ordinary issue, spam) or finished
});

const S = STATUS;
const TRANSITIONS = {
  [S.NEW]: [S.NEEDS_INFO, S.AWAITING_APPROVAL, S.CLOSED, S.DECLINED, S.BLOCKED],
  [S.NEEDS_INFO]: [S.NEEDS_INFO, S.AWAITING_APPROVAL, S.DECLINED, S.CLOSED, S.BLOCKED],
  [S.AWAITING_APPROVAL]: [S.NEEDS_INFO, S.QUEUED, S.DECLINED, S.CLOSED, S.BLOCKED],
  [S.QUEUED]: [S.BUILDING, S.BLOCKED, S.DECLINED],
  [S.BUILDING]: [S.TESTING, S.QUEUED, S.BLOCKED],
  [S.TESTING]: [S.READY, S.BUILDING, S.BLOCKED],
  [S.READY]: [S.DELIVERED, S.BUILDING, S.QUEUED, S.BLOCKED],
  [S.DELIVERED]: [S.QUEUED, S.CLOSED],
  [S.BLOCKED]: Object.values(S).filter((s) => s !== S.BLOCKED),
  [S.DECLINED]: [S.NEW],
  [S.CLOSED]: [S.NEW],
};
export const ACTIVE = [S.QUEUED, S.BUILDING, S.TESTING, S.READY];
export const OPEN = [S.NEW, S.NEEDS_INFO, S.AWAITING_APPROVAL, ...ACTIVE, S.BLOCKED];

export class TransitionError extends Error {}

export function normaliseEmail(e) {
  return e ? String(e).trim().toLowerCase() : null;
}

function words(text) {
  return new Set(String(text).toLowerCase().replace(/[^a-z0-9£$ ]+/g, ' ').split(/\s+/).filter((w) => w.length > 2));
}
export function similarity(a, b) {
  const A = words(a); const B = words(b);
  if (!A.size || !B.size) return 0;
  let inter = 0; for (const w of A) if (B.has(w)) inter++;
  return inter / (A.size + B.size - inter);
}
export function fingerprint(email, text) {
  return createHash('sha256').update(`${normaliseEmail(email) || ''}\n${[...words(text)].sort().join(' ')}`).digest('hex').slice(0, 24);
}

function hydrate(row) {
  if (!row) return null;
  const parse = (v) => (v ? JSON.parse(v) : null);
  return { ...row, sample: !!row.sample, paused: !!row.paused, details: parse(row.details) || {}, approval: parse(row.approval), client_agreed: parse(row.client_agreed) };
}

export function getJob(db, id) {
  return hydrate(db.prepare('SELECT * FROM jobs WHERE id = ?').get(id));
}
export function listJobs(db, { statuses } = {}) {
  const rows = statuses
    ? db.prepare(`SELECT * FROM jobs WHERE status IN (${statuses.map(() => '?').join(',')}) ORDER BY updated_at DESC`).all(...statuses)
    : db.prepare('SELECT * FROM jobs ORDER BY updated_at DESC').all();
  return rows.map(hydrate);
}
export function messagesFor(db, jobId) {
  return db.prepare('SELECT * FROM messages WHERE job_id = ? ORDER BY id').all(jobId);
}

/**
 * Record an inbound enquiry. Returns { job, created, duplicate, replayed }.
 * - replayed: the same external event was already processed (duplicate-event protection).
 * - duplicate: same client resent the same request; appended to the existing job's history.
 * - thread match: a message that names an existing job (e.g. "[J-0007]" in the subject) or is
 *   a reply in a known thread is appended to that job instead of creating a new one.
 */
export function recordEnquiry(db, enquiry) {
  const { source, externalId, name, email, subject = '', body, threadRef, verification = 'unverified', sample = false, sourceRef = null } = enquiry;
  if (!body || !String(body).trim()) throw new Error('empty enquiry');
  const em = normaliseEmail(email);
  return db.tx(() => {
    if (externalId) {
      const seen = db.prepare('SELECT job_id FROM seen_events WHERE source = ? AND external_id = ?').get(source, externalId);
      if (seen) return { job: getJob(db, seen.job_id), created: false, duplicate: true, replayed: true };
    }
    const fp = fingerprint(em, `${subject} ${body}`);
    let target = null; let duplicate = false;
    const ref = threadRef || (`${subject}\n${String(body).slice(0, 500)}`.match(/\[?\b(J-\d{4,})\b\]?/) || [])[1];
    if (ref) target = getJob(db, ref);
    // A job id alone is not proof of identity: the sender must match the job's contact.
    if (target && target.client_email && target.client_email !== em) target = null;
    if (target && !threadRef && !em) target = null;
    if (!target && em) {
      const candidates = db.prepare(`SELECT * FROM jobs WHERE client_email = ? AND status IN (${OPEN.map(() => '?').join(',')}) ORDER BY created_at DESC LIMIT 5`).all(em, ...OPEN).map(hydrate);
      for (const c of candidates) {
        if (c.fingerprint === fp || similarity(c.request_text, `${subject} ${body}`) >= 0.6) { target = c; duplicate = true; break; }
      }
    }
    const at = now();
    let job; let created = false;
    if (target) {
      job = target;
      db.prepare('UPDATE jobs SET updated_at = ? WHERE id = ?').run(at, job.id);
      logEvent(db, { jobId: job.id, type: duplicate ? 'enquiry.duplicate' : 'enquiry.followup', actor: `client:${source}`, detail: { externalId } });
    } else {
      const id = nextId(db, 'job', 'J');
      db.prepare(`INSERT INTO jobs (id, created_at, updated_at, status, source, source_ref, sample, client_name, client_email, contact_verification, request_text, fingerprint, title)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(id, at, at, S.NEW, source, sourceRef, sample ? 1 : 0, name || null, em, verification, `${subject ? subject + '\n\n' : ''}${body}`, fp, subject ? String(subject).slice(0, 120) : null);
      job = getJob(db, id); created = true;
      logEvent(db, { jobId: id, type: 'enquiry.received', actor: `client:${source}`, detail: { externalId, sample } });
    }
    db.prepare(`INSERT INTO messages (job_id, at, direction, channel, author, subject, body, status, external_id) VALUES (?,?,?,?,?,?,?,?,?)`)
      .run(job.id, at, 'in', source, name || em || 'unknown', subject || null, String(body), duplicate ? 'duplicate' : 'received', externalId || null);
    if (externalId) db.prepare('INSERT INTO seen_events (source, external_id, at, job_id) VALUES (?,?,?,?)').run(source, externalId, at, job.id);
    return { job: getJob(db, job.id), created, duplicate, replayed: false };
  });
}

export function transition(db, id, to, { actor = 'agent', reason = null, blocker = null } = {}) {
  const job = getJob(db, id);
  if (!job) throw new TransitionError(`no job ${id}`);
  if (job.status === to && to !== S.NEEDS_INFO) return job;
  if (!TRANSITIONS[job.status]?.includes(to)) throw new TransitionError(`${id}: ${job.status} -> ${to} is not allowed`);
  const at = now();
  if (to === S.BLOCKED) {
    db.prepare('UPDATE jobs SET status = ?, blocker = ?, blocked_from = ?, updated_at = ? WHERE id = ?').run(to, blocker || reason || 'unspecified', job.status, at, id);
  } else {
    db.prepare('UPDATE jobs SET status = ?, blocker = NULL, blocked_from = NULL, updated_at = ? WHERE id = ?').run(to, at, id);
  }
  logEvent(db, { jobId: id, type: 'status', actor, detail: { from: job.status, to, reason, blocker } });
  return getJob(db, id);
}

export function updateJob(db, id, fields, { actor = 'agent' } = {}) {
  const allowed = ['category', 'title', 'client_name', 'quote_gbp', 'agreed_fee_gbp', 'deadline_requested', 'deadline_proposed', 'workspace', 'delivery_dir', 'paused'];
  const sets = []; const vals = [];
  for (const [k, v] of Object.entries(fields)) {
    if (k === 'details') {
      const cur = getJob(db, id).details;
      sets.push('details = ?'); vals.push(JSON.stringify({ ...cur, ...v }));
    } else if (k === 'approval' || k === 'client_agreed') {
      sets.push(`${k} = ?`); vals.push(v == null ? null : JSON.stringify(v));
    } else if (allowed.includes(k)) {
      sets.push(`${k} = ?`); vals.push(typeof v === 'boolean' ? (v ? 1 : 0) : v);
    } else throw new Error(`field ${k} is not updatable`);
  }
  sets.push('updated_at = ?'); vals.push(now());
  db.prepare(`UPDATE jobs SET ${sets.join(', ')} WHERE id = ?`).run(...vals, id);
  logEvent(db, { jobId: id, type: 'job.updated', actor, detail: { fields: Object.keys(fields) } });
  return getJob(db, id);
}

export function addDraft(db, jobId, { channel, subject, body, purpose }) {
  // Older unsent drafts for the same purpose are superseded, so there is only ever one live draft.
  db.prepare("UPDATE messages SET status = 'superseded' WHERE job_id = ? AND direction = 'out' AND status = 'draft' AND purpose = ?").run(jobId, purpose);
  const r = db.prepare(`INSERT INTO messages (job_id, at, direction, channel, author, subject, body, status, purpose) VALUES (?,?,?,?,?,?,?,?,?)`)
    .run(jobId, now(), 'out', channel, 'agent', subject || null, body, 'draft', purpose);
  logEvent(db, { jobId, type: 'draft.created', detail: { purpose, messageId: Number(r.lastInsertRowid) } });
  return Number(r.lastInsertRowid);
}

export function addEvidence(db, jobId, item) {
  const job = getJob(db, jobId);
  const evidence = [...(job.details.evidence || []), { at: now(), ...item }];
  return updateJob(db, jobId, { details: { evidence } });
}
