// Wires the pieces together. Tests build the same context with fakes swapped in.
import { join, resolve } from 'node:path';
import { openDb } from './db.js';
import { makeBrain, ClaudeCliBrain } from './brain.js';
import { makeNotifier } from './notify.js';
import { claudeCodeBuilder } from './executor.js';
import { Worker } from './worker.js';

export function createContext(cfg, { brain, builder, notify, db } = {}) {
  cfg.dataDir = resolve(cfg.dataDir);
  cfg.intake.email.maildir = resolve(cfg.intake.email.maildir);
  const ctx = { cfg };
  ctx.db = db || openDb(join(cfg.dataDir, 'agent.db'));
  ctx.brain = brain || makeBrain(ctx.db, cfg);
  // The builder always needs a real agent runner, even when analysis uses the heuristic brain.
  ctx.agentRunner = ctx.brain.kind === 'claude-cli' ? ctx.brain : new ClaudeCliBrain({ db: ctx.db, cfg });
  ctx.notify = notify || makeNotifier({ db: ctx.db, cfg });
  ctx.builder = builder || (cfg.builder.kind === 'claude-code' ? claudeCodeBuilder(ctx) : { kind: 'none', build: async () => { throw Object.assign(new Error('no builder configured'), { retryable: false }); } });
  ctx.worker = new Worker(ctx);
  return ctx;
}
