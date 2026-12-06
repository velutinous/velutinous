// The background worker: heartbeats, crash recovery, pause handling, usage-limit backoff,
// bounded concurrency and timeouts. Handlers are plain async functions keyed by task kind.
import { hostname } from 'node:os';
import { now, logEvent, getSetting, setSetting } from './db.js';
import * as Q from './queue.js';
import { STATUS, getJob, transition } from './jobs.js';
import { qualifyJob } from './qualify.js';
import { stageBuild, stageTest, stageHandover } from './executor.js';
import { pollGitHub } from './intake/github.js';
import { pollMaildir } from './intake/email.js';
import { pollTelegram } from './intake/telegram.js';

export const HANDLERS = {
  'intake.qualify': (ctx, t) => qualifyJob(ctx, t.job_id),
  'job.build': stageBuild,
  'job.test': stageTest,
  'job.handover': stageHandover,
  'poll.github': (ctx) => pollGitHub(ctx),
  'poll.email': (ctx) => pollMaildir(ctx),
  'poll.telegram': (ctx) => pollTelegram(ctx),
};

function withTimeout(promise, ms, label) {
  let timer;
  return Promise.race([promise, new Promise((_, rej) => { timer = setTimeout(() => rej(Object.assign(new Error(`${label} timed out after ${ms} ms`), { retryable: true })), ms); })]).finally(() => clearTimeout(timer));
}

export class Worker {
  constructor(ctx, { name = `${hostname()}:${process.pid}`, handlers = HANDLERS } = {}) {
    this.ctx = ctx; this.name = name; this.handlers = handlers; this.running = new Set(); this.timer = null; this.stopping = false;
  }

  status() {
    const { db } = this.ctx;
    const paused = getSetting(db, 'paused', { paused: false });
    const usage = getSetting(db, 'usagePause', null);
    return { paused: !!paused.paused, pauseReason: paused.reason || null, usagePausedUntil: usage && usage.until > now() ? usage.until : null };
  }

  schedulePolls() {
    const { db, cfg } = this.ctx;
    const slot = (ms) => Math.floor(Date.now() / ms);
    if (cfg.intake.github.enabled) Q.enqueue(db, 'poll.github', { idempotencyKey: `poll.github:${slot(cfg.intake.github.pollIntervalMs)}`, maxAttempts: 2 });
    if (cfg.intake.email.enabled) Q.enqueue(db, 'poll.email', { idempotencyKey: `poll.email:${slot(cfg.intake.email.pollIntervalMs)}`, maxAttempts: 2 });
    if (cfg.notify.telegram.enabled) Q.enqueue(db, 'poll.telegram', { idempotencyKey: `poll.telegram:${slot(30000)}`, maxAttempts: 1 });
  }

  /** One scheduling pass. Returns the promises of tasks started (tests await them). */
  tick() {
    const { db, cfg } = this.ctx;
    db.prepare('INSERT INTO heartbeats (worker, at, pid, info) VALUES (?,?,?,?) ON CONFLICT(worker) DO UPDATE SET at=excluded.at, info=excluded.info')
      .run(this.name, now(), process.pid, JSON.stringify({ running: this.running.size }));
    Q.recoverExpired(db);
    const st = this.status();
    if (st.paused || st.usagePausedUntil || this.stopping) return [];
    this.schedulePolls();
    const started = [];
    while (this.running.size < cfg.limits.maxConcurrentTasks) {
      const task = Q.claim(db, this.name, { leaseMs: cfg.limits.leaseMs, maxConcurrent: cfg.limits.maxConcurrentTasks });
      if (!task) break;
      const p = this.run(task).finally(() => this.running.delete(p));
      this.running.add(p); started.push(p);
    }
    return started;
  }

  async run(task) {
    const { db, cfg, notify } = this.ctx;
    const handler = this.handlers[task.kind];
    logEvent(db, { jobId: task.job_id, type: 'task.start', actor: this.name, detail: { taskId: task.id, kind: task.kind, attempt: task.attempts } });
    try {
      if (!handler) throw Object.assign(new Error(`no handler for ${task.kind}`), { retryable: false });
      await withTimeout(Promise.resolve(handler(this.ctx, task)), cfg.limits.taskTimeoutMs, task.kind);
      Q.complete(db, task.id);
      logEvent(db, { jobId: task.job_id, type: 'task.done', actor: this.name, detail: { taskId: task.id, kind: task.kind } });
    } catch (err) {
      if (err.code === 'USAGE_LIMIT') {
        const until = err.resetAt || new Date(Date.now() + 30 * 60 * 1000).toISOString();
        Q.release(db, task, until);
        setSetting(db, 'usagePause', { until, reason: err.message.slice(0, 200) }, 'system');
        await notify.send({ kind: 'failure', dedupeKey: `usage:${until}`, text: `Claude usage limit reached. Work paused cleanly until ${until}; it resumes on its own. No extra spending.` });
        return;
      }
      const { dead } = Q.fail(db, task, err, { retryBaseMs: cfg.limits.retryBaseMs, retryable: err.retryable !== false });
      if (dead && task.job_id) {
        const job = getJob(db, task.job_id);
        const blocker = `${task.kind} failed after ${task.attempts} attempt(s): ${String(err.message).slice(0, 300)}`;
        if (job && ![STATUS.BLOCKED, STATUS.CLOSED, STATUS.DECLINED].includes(job.status)) transition(db, job.id, STATUS.BLOCKED, { blocker });
        await notify.send({ kind: 'failure', jobId: task.job_id, dedupeKey: `dead:${task.id}`, text: `${task.job_id} blocked. ${blocker}` });
      } else if (dead) {
        await notify.send({ kind: 'failure', dedupeKey: `dead:${task.id}`, text: `Background task ${task.kind} failed: ${String(err.message).slice(0, 300)}` });
      }
    }
  }

  start() {
    const loop = () => { if (this.stopping) return; try { this.tick(); } catch (e) { console.error('tick failed', e); } this.timer = setTimeout(loop, this.ctx.cfg.limits.pollIntervalMs); };
    loop();
  }

  async stop() {
    this.stopping = true; clearTimeout(this.timer);
    await Promise.allSettled([...this.running]);
  }
}
