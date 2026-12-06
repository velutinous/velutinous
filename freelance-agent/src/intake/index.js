// Shared intake path for every channel: record (with dedupe), then queue qualification.
import { recordEnquiry, STATUS } from '../jobs.js';
import { enqueue } from '../queue.js';

export async function ingest(ctx, enquiry) {
  const { db, cfg, notify } = ctx;
  const r = recordEnquiry(db, enquiry);
  if (r.replayed) return { ...r, action: 'ignored-replay' };
  if (r.duplicate) return { ...r, action: 'appended-duplicate' };
  const job = r.job;
  if (r.created || job.status === STATUS.NEEDS_INFO || job.status === STATUS.NEW) {
    const msgId = db.prepare("SELECT MAX(id) id FROM messages WHERE job_id = ? AND direction = 'in'").get(job.id).id;
    enqueue(db, 'intake.qualify', { jobId: job.id, idempotencyKey: `qualify:${job.id}:${msgId}`, maxAttempts: cfg.limits.maxAttempts });
    return { ...r, action: r.created ? 'queued-qualification' : 'requalify-with-answers' };
  }
  await notify.send({ kind: 'decision', jobId: job.id, text: `Client replied on ${job.id} (${job.status}). Read it on the dashboard; nothing has been sent.` });
  return { ...r, action: 'appended-followup' };
}
