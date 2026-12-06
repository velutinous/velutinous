import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { makeCtx } from './helpers.js';
import { parseEml, pollMaildir } from '../src/intake/email.js';
import { pollGitHub } from '../src/intake/github.js';
import { pollTelegram } from '../src/intake/telegram.js';
import { builderEnv, sandboxEnv } from '../src/executor.js';
import { DEFAULTS } from '../src/config.js';

const EML = (id, extra = '') => `From: "Kim Lee" <kim@shop.test>\nSubject: Shopify stock sync\nMessage-ID: <${id}@shop.test>\nAuthentication-Results: mx; dkim=pass; spf=pass\n${extra}Content-Type: text/plain\n\nHi, can you build a script that syncs stock from our supplier CSV into Shopify nightly?\n`;

test('parses .eml headers, body and sender verification', () => {
  const m = parseEml(EML('a1'));
  assert.equal(m.email, 'kim@shop.test');
  assert.equal(m.name, 'Kim Lee');
  assert.equal(m.verification, 'email-dkim-pass');
  assert.match(m.body, /syncs stock/);
});

test('email drop folder: imports once, threads replies by In-Reply-To', async () => {
  const ctx = makeCtx({ overrides: { intake: { email: { enabled: true } } } });
  const dir = ctx.cfg.intake.email.maildir; mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, '1.eml'), EML('a1'));
  writeFileSync(join(dir, '2.eml'), EML('a1')); // same Message-ID delivered twice
  await pollMaildir(ctx);
  assert.equal(ctx.db.prepare('SELECT COUNT(*) n FROM jobs').get().n, 1);
  assert.equal(ctx.db.prepare('SELECT COUNT(*) n FROM messages').get().n, 1);
  writeFileSync(join(dir, '3.eml'), EML('a2', 'In-Reply-To: <a1@shop.test>\n').replace('Hi, can you build a script', 'Answering your questions: about 400 SKUs. Build the script'));
  await pollMaildir(ctx);
  assert.equal(ctx.db.prepare('SELECT COUNT(*) n FROM jobs').get().n, 1);
  assert.equal(ctx.db.prepare('SELECT COUNT(*) n FROM messages').get().n, 2);
  assert.equal(readdirSync(dir).filter((f) => f.endsWith('.eml')).length, 0);
});

test('GitHub intake asks only for labelled issues, skips PRs, ignores replays', async () => {
  const ctx = makeCtx({ overrides: { intake: { github: { enabled: true, repos: ['velutinous/siterisk'] } } } });
  const urls = [];
  const fetchImpl = async (url) => { urls.push(url); return { ok: true, json: async () => [
    { number: 7, title: 'Paid: add PDF export', body: 'We can pay £300', user: { login: 'acme' }, html_url: 'https://github.com/x/7' },
    { number: 8, title: 'PR', pull_request: {}, user: { login: 'z' } },
  ] }; };
  await pollGitHub(ctx, { fetchImpl });
  await pollGitHub(ctx, { fetchImpl });
  assert.match(urls[0], /labels=hire-request/);
  assert.equal(ctx.db.prepare('SELECT COUNT(*) n FROM jobs').get().n, 1);
  assert.equal(ctx.db.prepare("SELECT contact_verification v FROM jobs").get().v, 'github-identity');
});

test('Telegram commands are accepted only from Luca\'s chat', async () => {
  const ctx = makeCtx({ overrides: { notify: { telegram: { enabled: true, chatId: 111 } } }, env: { TELEGRAM_BOT_TOKEN: 't' } });
  const replies = [];
  const fetchImpl = async (url, opts) => {
    if (url.includes('getUpdates')) return { ok: true, json: async () => ({ result: [
      { update_id: 1, message: { chat: { id: 999 }, text: '/pause' } },
      { update_id: 2, message: { chat: { id: 111 }, text: '/status' } },
    ] }) };
    replies.push(JSON.parse(opts.body)); return { ok: true };
  };
  await pollTelegram(ctx, { fetchImpl });
  assert.equal(ctx.worker.status().paused, false, 'stranger could not pause');
  assert.equal(replies.length, 1);
  assert.equal(replies[0].chat_id, '111');
});

test('builder and test environments carry no unrelated credentials', () => {
  const env = { PATH: '/bin', HOME: '/h', GH_TOKEN: 'x', GITHUB_TOKEN: 'x', AWS_SECRET_ACCESS_KEY: 'x', TELEGRAM_BOT_TOKEN: 'x', AGENT_DASHBOARD_TOKEN: 'x', ANTHROPIC_BASE_URL: 'u' };
  const b = builderEnv({ builder: DEFAULTS.builder }, env);
  assert.deepEqual(Object.keys(b).sort(), ['ANTHROPIC_BASE_URL', 'HOME', 'PATH']);
  const s = sandboxEnv('/tmp/fa-ws-test', env);
  assert.equal(s.ANTHROPIC_BASE_URL, undefined);
  assert.equal(s.GH_TOKEN, undefined);
  assert.equal(s.HOME, join('/tmp/fa-ws-test', '.home'));
});

test('notifier: deduplicates, logs to file, records Telegram delivery failures', async () => {
  const { makeNotifier } = await import('../src/notify.js');
  const ctx = makeCtx({ overrides: { notify: { telegram: { enabled: true, chatId: 1 } } }, env: { TELEGRAM_BOT_TOKEN: 't' } });
  const n = makeNotifier({ db: ctx.db, cfg: ctx.cfg, fetchImpl: async () => ({ ok: false, status: 502 }) });
  const a = await n.send({ kind: 'failure', text: 'J-0001 blocked', dedupeKey: 'k1' });
  const b = await n.send({ kind: 'failure', text: 'J-0001 blocked', dedupeKey: 'k1' });
  assert.equal(a.delivered, 'telegram:failed (telegram 502)');
  assert.equal(b.duplicate, true);
  const { readFileSync } = await import('node:fs');
  assert.match(readFileSync(join(ctx.dir, 'notifications.log'), 'utf8'), /\[failure\] J-0001 blocked/);
  assert.equal(ctx.db.prepare("SELECT COUNT(*) n FROM events WHERE type='notify.failed'").get().n, 1);
});

test('npm is run through node on Windows (no shell needed)', async () => {
  const { resolveCommand } = await import('../src/brain.js');
  const [bin, args] = resolveCommand('npm', ['test'], 'win32', 'C:/node/node.exe');
  assert.equal(bin, 'C:/node/node.exe');
  assert.match(args[0], /npm-cli\.js$/);
  assert.deepEqual(args.slice(1), ['test']);
  assert.deepEqual(resolveCommand('git', ['status'], 'win32'), ['git', ['status']]);
});
