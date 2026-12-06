// Real restart-recovery test: runs the actual service as a separate process, kills it with
// SIGKILL in the middle of a Claude Code build (no clean shutdown), starts it again, and checks
// that the job resumes and finishes. Also checks /health and the notification log.
// Analysis uses the heuristic brain to keep cost down; the build uses real Claude Code.
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { openDb } from '../src/db.js';

const root = resolve(new URL('..', import.meta.url).pathname);
const dir = process.argv[2] ? resolve(process.argv[2]) : mkdtempSync(join(tmpdir(), 'fa-restart-'));
const cfgFile = join(dir, 'config.json');
const port = 18787;
writeFileSync(cfgFile, JSON.stringify({
  dataDir: join(dir, 'data'), brain: { kind: 'heuristic' }, pricing: { hourlyRateGbp: 1 },
  limits: { leaseMs: 30000, pollIntervalMs: 1000, taskTimeoutMs: 20 * 60 * 1000 },
  intake: { form: { port: port + 1 }, email: { maildir: join(dir, 'data', 'inbox') } }, dashboard: { port },
}));
const env = { ...process.env, AGENT_DASHBOARD_TOKEN: 'restart-test-token-0123456789' };
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cli = (...args) => execFileSync('node', ['--no-warnings', 'bin/agent.js', '--config', cfgFile, ...args], { cwd: root, env, encoding: 'utf8' });
const start = (tag) => { const p = spawn('node', ['--no-warnings', 'bin/agent.js', '--config', cfgFile, 'run'], { cwd: root, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] }); p.stdout.on('data', (d) => process.stdout.write(`[${tag}] ${d}`)); p.stderr.on('data', (d) => process.stdout.write(`[${tag}!] ${d}`)); return p; };
const db = () => openDb(join(dir, 'data', 'agent.db'));
const jobStatus = (id) => { const d = db(); const r = d.prepare('SELECT status, blocker FROM jobs WHERE id = ?').get(id); d.close(); return r; };
async function waitFor(fn, ms, label) { const end = Date.now() + ms; while (Date.now() < end) { const v = fn(); if (v) return v; await sleep(1000); } throw new Error(`timed out waiting for ${label}`); }

const results = [];
const check = (name, ok, detail) => { results.push({ name, ok, detail }); log(ok ? 'PASS' : 'FAIL', name, detail ?? ''); };

let p1 = start('run1');
await sleep(2500);
const health1 = await fetch(`http://127.0.0.1:${port}/health`).then((r) => r.json());
check('health endpoint reports a live heartbeat', health1.ok === true, JSON.stringify(health1));
const r = await fetch(`http://127.0.0.1:${port + 1}/enquiry`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ name: 'Restart Test (SAMPLE)', email: 'restart@example.invalid', message: '[SAMPLE - restart test] Please build a small JavaScript function slugify(title) that turns a blog title into a URL slug, with tests. Budget £50, deadline: by 31 December 2026.' }).toString() });
const id = (await r.text()).match(/ref (J-\d+)/)[1];
await waitFor(() => jobStatus(id)?.status === 'Awaiting approval', 60000, 'qualification');
cli('approve', id, '0');
cli('agreed', id, 'SAMPLE: simulated agreement');
await waitFor(() => jobStatus(id)?.status === 'Building', 60000, 'build start');
await sleep(15000); // let Claude Code get going
process.kill(-p1.pid, 'SIGKILL'); // whole process group: service and its Claude child
log('killed the service with SIGKILL mid-build');
await sleep(1000);
let d = db();
const stuck = d.prepare("SELECT id, status, lease_owner, lease_until FROM tasks WHERE kind = 'job.build'").get();
d.close();
check('build task left running with a lease after the crash', stuck.status === 'running', JSON.stringify(stuck));

const p2 = start('run2');
log('restarted; waiting for lease expiry and recovery');
const final = await waitFor(() => { const s = jobStatus(id); return ['Ready for review', 'Blocked'].includes(s.status) ? s : null; }, 25 * 60000, 'job to finish');
check('job finished after restart', final.status === 'Ready for review', JSON.stringify(final));
d = db();
const recovered = d.prepare("SELECT COUNT(*) n FROM events WHERE type = 'task.recovered'").get().n;
const builds = d.prepare("SELECT attempts, status FROM tasks WHERE kind = 'job.build'").get();
d.close();
check('recovery was recorded and the build re-ran once', recovered >= 1 && builds.status === 'done', JSON.stringify({ recovered, builds }));
const nlog = join(dir, 'data', 'notifications.log');
check('notifications logged', existsSync(nlog) && /ready for your review/.test(readFileSync(nlog, 'utf8')), existsSync(nlog) ? readFileSync(nlog, 'utf8').trim().split('\n').slice(-3).join(' | ') : 'no log');
p2.kill('SIGTERM');
await sleep(3000);
writeFileSync(join(dir, 'restart-report.json'), JSON.stringify({ dir, id, results }, null, 2));
log(`report: ${join(dir, 'restart-report.json')}`);
process.exit(results.every((x) => x.ok) ? 0 : 1);
