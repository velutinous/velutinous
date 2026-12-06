import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '../src/config.js';
import { createContext } from '../src/app.js';

export function makeCtx({ overrides = {}, builder, brain, env = {} } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'fa-test-'));
  const cfg = loadConfig({ path: join(dir, 'none.json'), env: { AGENT_DASHBOARD_TOKEN: 'test-token-0123456789abcdef', ...env }, overrides: {
    dataDir: dir, brain: { kind: 'heuristic' },
    pricing: { hourlyRateGbp: 50 },
    limits: { retryBaseMs: 1, pollIntervalMs: 10, taskTimeoutMs: 60000 },
    intake: { email: { maildir: join(dir, 'inbox') } },
    ...overrides } });
  const sent = [];
  const notify = { async send(n) { sent.push(n); return { sent: true }; } };
  const ctx = createContext(cfg, { builder: builder || scriptedBuilder(), brain, notify: overrides.realNotify ? undefined : notify });
  ctx.sent = sent; ctx.dir = dir;
  return ctx;
}

/** A builder that writes a tiny, real Node project with passing (or failing) tests. */
export function scriptedBuilder({ failTests = false, fixOnRetry = false, throwError = null } = {}) {
  let calls = 0;
  return {
    kind: 'scripted',
    get calls() { return calls; },
    async build({ cwd }) {
      calls++;
      if (throwError) throw throwError();
      const broken = failTests && !(fixOnRetry && calls > 1);
      writeFileSync(join(cwd, 'package.json'), JSON.stringify({ name: 'demo', type: 'module', scripts: { test: 'node --test' } }));
      writeFileSync(join(cwd, 'add.js'), `export const add = (a, b) => a ${broken ? '-' : '+'} b;\n`);
      mkdirSync(join(cwd, 'test'), { recursive: true });
      writeFileSync(join(cwd, 'test', 'add.test.js'), `import test from 'node:test'; import assert from 'node:assert'; import { add } from '../add.js';\ntest('adds', () => assert.equal(add(2, 3), 5));\n`);
      writeFileSync(join(cwd, 'README.md'), '# demo\n\nRun `npm test`.\n');
      return { text: `scripted build ${calls}` };
    },
  };
}

/** Run worker ticks until the queue is idle (or a limit is hit). */
export async function drain(ctx, max = 40) {
  for (let i = 0; i < max; i++) {
    const started = ctx.worker.tick();
    if (!started.length) {
      const pending = ctx.db.prepare("SELECT COUNT(*) n FROM tasks WHERE status IN ('queued','running') AND kind NOT LIKE 'poll.%'").get().n;
      const ready = ctx.db.prepare("SELECT COUNT(*) n FROM tasks WHERE status = 'queued' AND run_at <= ? AND kind NOT LIKE 'poll.%'").get(new Date().toISOString()).n;
      if (!pending) return;
      if (!ready) await new Promise((r) => setTimeout(r, 15));
    }
    await Promise.allSettled(started);
  }
}

export const ENQUIRY = {
  source: 'form', name: 'Sam Patel', email: 'sam@example.com',
  body: 'Hi Luca, I need a small website for my bakery with an opening hours page and a contact form. Budget £600, deadline: by 20 January 2027.',
};
