import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeCtx, drain, scriptedBuilder, ENQUIRY } from './helpers.js';
import { ingest } from '../src/intake/index.js';
import { getJob, STATUS, messagesFor } from '../src/jobs.js';
import * as A from '../src/actions.js';
import { Worker } from '../src/worker.js';
import * as Q from '../src/queue.js';
import { UsageLimitError } from '../src/brain.js';
import { setSetting } from '../src/db.js';

const owner = { actor: 'owner:cli' };

async function toAgreed(ctx) {
  const r = await ingest(ctx, { ...ENQUIRY, sample: true });
  await drain(ctx);
  let j = getJob(ctx.db, r.job.id);
  assert.equal(j.status, STATUS.AWAITING_APPROVAL, j.blocker || '');
  A.approveQuote(ctx, j.id, owner);
  A.recordClientAgreement(ctx, j.id, { ...owner, evidence: 'test' });
  return j.id;
}

test('enquiry -> qualification -> approval -> build -> tests -> handover', async () => {
  const ctx = makeCtx();
  const r = await ingest(ctx, { ...ENQUIRY, sample: true });
  assert.equal(r.action, 'queued-qualification');
  await drain(ctx);
  let j = getJob(ctx.db, r.job.id);
  assert.equal(j.status, STATUS.AWAITING_APPROVAL);
  assert.equal(j.category, 'project');
  assert.ok(j.quote_gbp > 0, 'quote computed from the configured rate');
  assert.ok(j.deadline_proposed);
  const draft = messagesFor(ctx.db, j.id).find((m) => m.direction === 'out');
  assert.equal(draft.status, 'draft');
  assert.match(draft.body, /£\d+/);
  assert.ok(ctx.sent.some((n) => n.kind === 'decision' && n.jobId === j.id));

  // Building cannot start before Luca approves and the client agrees.
  assert.throws(() => A.recordClientAgreement(ctx, j.id, owner), /approve/);
  A.approveQuote(ctx, j.id, { ...owner, feeGbp: 650 });
  assert.equal(messagesFor(ctx.db, j.id).find((m) => m.direction === 'out').status, 'approved');
  A.recordClientAgreement(ctx, j.id, { ...owner, evidence: 'email' });
  await drain(ctx);

  j = getJob(ctx.db, j.id);
  assert.equal(j.status, STATUS.READY, j.blocker || '');
  assert.equal(j.agreed_fee_gbp, 650);
  for (const f of ['HANDOVER.md', 'TEST-EVIDENCE.md', 'CLIENT-MESSAGE-DRAFT.md']) assert.ok(existsSync(join(j.delivery_dir, f)), f);
  assert.match(readFileSync(join(j.delivery_dir, 'TEST-EVIDENCE.md'), 'utf8'), /PASSED/);
  assert.match(readFileSync(join(j.delivery_dir, 'HANDOVER.md'), 'utf8'), /SAMPLE JOB/);
  assert.ok(ctx.sent.some((n) => n.kind === 'ready'));
  // Nothing is ever sent to the client automatically.
  assert.equal(messagesFor(ctx.db, j.id).filter((m) => m.status === 'sent').length, 0);
});

test('failing tests get bounded fix rounds, then a fix that works', async () => {
  const builder = scriptedBuilder({ failTests: true, fixOnRetry: true });
  const ctx = makeCtx({ builder });
  const id = await toAgreed(ctx);
  await drain(ctx);
  const j = getJob(ctx.db, id);
  assert.equal(j.status, STATUS.READY);
  assert.equal(builder.calls, 2);
  const tests = j.details.evidence.filter((e) => e.kind === 'tests');
  assert.deepEqual(tests.map((t) => t.passed), [false, true]);
});

test('tests that never pass block the job and notify Luca, without faking success', async () => {
  const ctx = makeCtx({ builder: scriptedBuilder({ failTests: true }) });
  const id = await toAgreed(ctx);
  await drain(ctx);
  const j = getJob(ctx.db, id);
  assert.equal(j.status, STATUS.BLOCKED);
  assert.match(j.blocker, /tests still fail/);
  assert.ok(ctx.sent.some((n) => n.kind === 'failure' && n.jobId === id));
  assert.equal(j.delivery_dir, null);
});

test('a crashing step is retried a bounded number of times, then blocks with a failure alert', async () => {
  const builder = scriptedBuilder({ throwError: () => new Error('builder crashed') });
  const ctx = makeCtx({ builder, overrides: { limits: { maxAttempts: 2, retryBaseMs: 1, pollIntervalMs: 10, taskTimeoutMs: 60000 } } });
  const id = await toAgreed(ctx);
  await drain(ctx);
  assert.equal(builder.calls, 2);
  const j = getJob(ctx.db, id);
  assert.equal(j.status, STATUS.BLOCKED);
  assert.match(j.blocker, /failed after 2 attempt/);
  const alerts = ctx.sent.filter((n) => n.kind === 'failure');
  assert.equal(alerts.length, 1);
});

test('restart recovery: a task left running by a killed worker is picked up by a new one', async () => {
  const ctx = makeCtx();
  const id = await toAgreed(ctx);
  // Simulate a worker that claimed the build and died (no completion, lease in the past).
  const t = Q.claim(ctx.db, 'dead-worker', { leaseMs: 1, maxConcurrent: 1 });
  assert.equal(t.kind, 'job.build');
  await new Promise((r) => setTimeout(r, 5));
  ctx.worker = new Worker(ctx, { name: 'fresh-worker' });
  await drain(ctx);
  const j = getJob(ctx.db, id);
  assert.equal(j.status, STATUS.READY);
  const ev = ctx.db.prepare("SELECT type FROM events WHERE type = 'task.recovered'").all();
  assert.equal(ev.length, 1);
});

test('usage limit pauses cleanly and resumes later without losing the attempt', async () => {
  let hit = true;
  const builder = { kind: 'x', async build(args) { if (hit) { hit = false; throw new UsageLimitError('usage limit reached', new Date(Date.now() + 3600e3).toISOString()); } return scriptedBuilder().build(args); } };
  const ctx = makeCtx({ builder });
  const id = await toAgreed(ctx);
  await drain(ctx, 5);
  assert.ok(ctx.worker.status().usagePausedUntil);
  assert.equal(ctx.db.prepare("SELECT attempts FROM tasks WHERE kind='job.build'").get().attempts, 0);
  assert.equal(ctx.worker.tick().length, 0, 'no work while usage-paused');
  setSetting(ctx.db, 'usagePause', null, 'test'); // window resets
  ctx.db.prepare("UPDATE tasks SET run_at = ? WHERE kind = 'job.build'").run(new Date().toISOString());
  await drain(ctx);
  assert.equal(getJob(ctx.db, id).status, STATUS.READY);
});

test('pause button stops new work; per-job pause holds only that job', async () => {
  const ctx = makeCtx();
  const id = await toAgreed(ctx);
  A.pauseAll(ctx, owner);
  assert.equal(ctx.worker.tick().length, 0);
  A.resumeAll(ctx, owner);
  A.pauseJob(ctx, id, owner);
  assert.equal(ctx.worker.tick().length, 0);
  A.resumeJob(ctx, id, owner);
  await drain(ctx);
  assert.equal(getJob(ctx.db, id).status, STATUS.READY);
});

test('per-job budget stops spending and blocks the job', async () => {
  const ctx = makeCtx();
  const id = await toAgreed(ctx);
  ctx.db.prepare("INSERT INTO costs (at, job_id, budget, kind, amount_gbp) VALUES (?, ?, 'client', 'model:build', 999)").run(new Date().toISOString(), id);
  ctx.builder = { kind: 'x', build: async () => { (await import('../src/budget.js')).check(ctx.db, ctx.cfg, { jobId: id }); } };
  await drain(ctx);
  const j = getJob(ctx.db, id);
  assert.equal(j.status, STATUS.BLOCKED);
  assert.match(j.blocker, /budget/);
});

test('recruiter messages are routed to Luca, not quoted', async () => {
  const ctx = makeCtx();
  const r = await ingest(ctx, { source: 'email', name: 'Jo', email: 'jo@agency.test', body: 'Hi Luca, I am a recruiter with a full-time role at a fintech. Are you open to an interview?' });
  await drain(ctx);
  const j = getJob(ctx.db, r.job.id);
  assert.equal(j.category, 'employment');
  assert.equal(j.status, STATUS.CLOSED);
  assert.equal(messagesFor(ctx.db, j.id).filter((m) => m.direction === 'out').length, 0);
  assert.ok(ctx.sent.some((n) => n.kind === 'routed'));
});

test('without rates the agent gives effort only and refuses to approve without a price', async () => {
  const ctx = makeCtx({ overrides: { pricing: { hourlyRateGbp: null } } });
  const r = await ingest(ctx, ENQUIRY);
  await drain(ctx);
  const j = getJob(ctx.db, r.job.id);
  assert.equal(j.quote_gbp, null);
  assert.ok(j.details.pricing.missing);
  assert.throws(() => A.approveQuote(ctx, j.id, owner), /set a price/);
  A.approveQuote(ctx, j.id, { ...owner, feeGbp: 400 });
});

test('owner actions refuse untrusted actors', async () => {
  const ctx = makeCtx();
  const r = await ingest(ctx, ENQUIRY);
  await drain(ctx);
  assert.throws(() => A.approveQuote(ctx, r.job.id, { actor: 'client:email' }), /untrusted/);
  assert.throws(() => A.pauseAll(ctx, { actor: 'client:form' }), /untrusted/);
});

test('in-scope feedback queues an agreed revision; new asks are flagged for a quote', async () => {
  const ctx = makeCtx();
  const id = await toAgreed(ctx);
  await drain(ctx);
  const add = await A.addFeedback(ctx, id, { text: 'Lovely. Could you also add an online shop?' });
  assert.equal(add.classification, 'additional_scope');
  assert.equal(getJob(ctx.db, id).status, STATUS.READY);
  assert.ok(ctx.sent.some((n) => /additional scope/.test(n.text)));
});

test('in-scope feedback against an agreed criterion queues a revision build automatically', async () => {
  const ctx = makeCtx();
  const id = await toAgreed(ctx);
  await drain(ctx);
  (await import('../src/jobs.js')).updateJob(ctx.db, id, { details: { acceptance_criteria: ['Opening hours page lists every day of the week'] } });
  const r = await A.addFeedback(ctx, id, { text: 'The opening hours page is missing Sunday.' });
  assert.equal(r.classification, 'in_scope');
  await drain(ctx);
  const j = getJob(ctx.db, id);
  assert.equal(j.status, STATUS.READY);
  assert.equal(j.details.evidence.filter((e) => e.kind === 'build').length, 2);
});

test('auto-accept is off by default and, when enabled, only approves within Luca\'s rules', async () => {
  const off = makeCtx();
  const a = await ingest(off, ENQUIRY); await drain(off);
  assert.equal(getJob(off.db, a.job.id).approval, null);

  const on = makeCtx({ overrides: { policy: { autoAccept: { enabled: true, rules: [{ workTypes: ['website'], maxPriceGbp: 100000 }] } } } });
  const b = await ingest(on, ENQUIRY); await drain(on);
  const j = getJob(on.db, b.job.id);
  assert.equal(j.approval?.by, 'policy:auto-accept');
  assert.equal(j.status, STATUS.AWAITING_APPROVAL, 'still waits for the client to agree');

  const tight = makeCtx({ overrides: { policy: { autoAccept: { enabled: true, rules: [{ workTypes: ['website'], maxPriceGbp: 10 }] } } } });
  const c = await ingest(tight, ENQUIRY); await drain(tight);
  assert.equal(getJob(tight.db, c.job.id).approval, null);
});

test('review findings get one bounded fix round before handover', async () => {
  const { HeuristicBrain } = await import('../src/brain.js');
  const builder = scriptedBuilder();
  const ctx = makeCtx({ builder });
  const h = new HeuristicBrain({ db: ctx.db, cfg: ctx.cfg });
  let reviews = 0;
  ctx.brain = { kind: 'stub', json: async (a) => (a.purpose === 'review' ? (reviews++, { verdict: 'minor_issues', issues: [{ severity: 'minor', file: 'add.js', note: 'edge case' }] }) : h.json(a)) };
  const id = await toAgreed(ctx);
  await drain(ctx);
  const j = getJob(ctx.db, id);
  assert.equal(j.status, STATUS.READY);
  assert.equal(builder.calls, 2, 'initial build + one review fix, not a loop');
  assert.equal(reviews, 2);
  assert.ok(j.details.evidence.some((e) => e.kind === 'review-fix'));
});
