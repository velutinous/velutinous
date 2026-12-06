// Durable task queue in SQLite: leases for crash recovery, idempotency keys against duplicate
// events, bounded retries with exponential backoff, and checkpoints so long tasks can resume.
import { now, logEvent } from './db.js';

export function enqueue(db, kind, { jobId = null, payload = {}, idempotencyKey = null, runAt = null, maxAttempts = 3 } = {}) {
  const at = now();
  try {
    const r = db.prepare(`INSERT INTO tasks (kind, job_id, payload, max_attempts, run_at, idempotency_key, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)`)
      .run(kind, jobId, JSON.stringify(payload), maxAttempts, runAt || at, idempotencyKey, at, at);
    return { id: Number(r.lastInsertRowid), created: true };
  } catch (e) {
    if (idempotencyKey && /UNIQUE/.test(e.message)) {
      const row = db.prepare('SELECT id FROM tasks WHERE idempotency_key = ?').get(idempotencyKey);
      return { id: row.id, created: false };
    }
    throw e;
  }
}

/** Return tasks whose lease expired (worker crashed or was killed) to the queue. */
export function recoverExpired(db, at = now()) {
  const rows = db.prepare("SELECT id, kind, job_id, attempts, max_attempts FROM tasks WHERE status = 'running' AND lease_until < ?").all(at);
  for (const t of rows) {
    const dead = t.attempts >= t.max_attempts;
    db.prepare("UPDATE tasks SET status = ?, lease_owner = NULL, lease_until = NULL, updated_at = ?, last_error = COALESCE(last_error, 'lease expired (worker stopped mid-task)') WHERE id = ?")
      .run(dead ? 'dead' : 'queued', at, t.id);
    logEvent(db, { jobId: t.job_id, type: dead ? 'task.dead' : 'task.recovered', actor: 'queue', detail: { taskId: t.id, kind: t.kind, attempts: t.attempts } });
  }
  return rows.length;
}

export function claim(db, owner, { leaseMs, maxConcurrent, at = now() }) {
  return db.tx(() => {
    const running = db.prepare("SELECT COUNT(*) n FROM tasks WHERE status = 'running'").get().n;
    if (running >= maxConcurrent) return null;
    // Tasks for a paused job wait; so do tasks for a job that already has a running task.
    const t = db.prepare(`SELECT t.* FROM tasks t LEFT JOIN jobs j ON j.id = t.job_id
      WHERE t.status = 'queued' AND t.run_at <= ? AND (j.id IS NULL OR j.paused = 0)
        AND (t.job_id IS NULL OR NOT EXISTS (SELECT 1 FROM tasks r WHERE r.job_id = t.job_id AND r.status = 'running'))
      ORDER BY t.run_at, t.id LIMIT 1`).get(at);
    if (!t) return null;
    const until = new Date(Date.parse(at) + leaseMs).toISOString();
    db.prepare("UPDATE tasks SET status = 'running', attempts = attempts + 1, lease_owner = ?, lease_until = ?, updated_at = ? WHERE id = ?").run(owner, until, at, t.id);
    return { ...t, attempts: t.attempts + 1, payload: JSON.parse(t.payload), checkpoint: t.checkpoint ? JSON.parse(t.checkpoint) : null };
  });
}

export function checkpoint(db, taskId, data, { leaseMs } = {}) {
  const at = now();
  if (leaseMs) db.prepare('UPDATE tasks SET checkpoint = ?, lease_until = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(data), new Date(Date.now() + leaseMs).toISOString(), at, taskId);
  else db.prepare('UPDATE tasks SET checkpoint = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(data), at, taskId);
}

export function complete(db, taskId) {
  db.prepare("UPDATE tasks SET status = 'done', lease_owner = NULL, lease_until = NULL, updated_at = ? WHERE id = ?").run(now(), taskId);
}

/** Record a failure. Retries with backoff until max_attempts, then marks the task dead. */
export function fail(db, task, error, { retryBaseMs, retryable = true } = {}) {
  const msg = String(error?.message || error).slice(0, 2000);
  const dead = !retryable || task.attempts >= task.max_attempts;
  const runAt = new Date(Date.now() + retryBaseMs * 2 ** (task.attempts - 1)).toISOString();
  db.prepare('UPDATE tasks SET status = ?, last_error = ?, run_at = ?, lease_owner = NULL, lease_until = NULL, updated_at = ? WHERE id = ?')
    .run(dead ? 'dead' : 'queued', msg, dead ? task.run_at : runAt, now(), task.id);
  logEvent(db, { jobId: task.job_id, type: dead ? 'task.dead' : 'task.retry', actor: 'queue', detail: { taskId: task.id, kind: task.kind, attempts: task.attempts, error: msg } });
  return { dead };
}

/** Put a task back without counting the attempt (used when pausing for usage limits). */
export function release(db, task, runAt) {
  db.prepare("UPDATE tasks SET status = 'queued', attempts = attempts - 1, run_at = ?, lease_owner = NULL, lease_until = NULL, updated_at = ? WHERE id = ?").run(runAt, now(), task.id);
}

export function cancelForJob(db, jobId) {
  db.prepare("UPDATE tasks SET status = 'cancelled', updated_at = ? WHERE job_id = ? AND status = 'queued'").run(now(), jobId);
}

export function queueStats(db) {
  const rows = db.prepare('SELECT status, COUNT(*) n FROM tasks GROUP BY status').all();
  return Object.fromEntries(rows.map((r) => [r.status, r.n]));
}
