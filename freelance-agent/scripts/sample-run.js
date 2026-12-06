// End-to-end verification with a clearly labelled SAMPLE enquiry, using the real components:
// HTTP intake form -> SQLite job -> Claude qualification -> owner approval (CLI actor, sample
// fee £0) -> simulated client agreement (labelled) -> Claude Code build in an isolated
// workspace -> real tests -> acceptance check -> review -> handover package.
// Also checks duplicate handling through the same form. Writes a JSON report.
import { writeFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { loadConfig } from '../src/config.js';
import { createContext } from '../src/app.js';
import { createIntakeServer } from '../src/server.js';
import { getJob, messagesFor } from '../src/jobs.js';
import * as A from '../src/actions.js';
import * as budget from '../src/budget.js';

const dataDir = resolve(process.argv[2] || 'data-sample');
if (process.argv.includes('--fresh')) rmSync(dataDir, { recursive: true, force: true });
const cfg = loadConfig({ path: 'none.json', overrides: { dataDir, intake: { email: { maildir: join(dataDir, 'inbox') } }, limits: { pollIntervalMs: 500 } } });
const ctx = createContext(cfg);
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

const SAMPLE = {
  name: 'Sample Client (TEST)',
  email: 'sample-client@example.invalid',
  message: `[SAMPLE ENQUIRY FOR TESTING THE AGENT - NOT A REAL CLIENT]

Hi Luca, I run a small cafe and my developer friend says you could help. I need a tiny JavaScript module for our website that answers "are we open right now?".

- I give it our weekly opening hours (some days closed, and Friday we close late at 1am, so past midnight).
- It tells me if we're open at a given date/time, and if closed, when we next open.
- Times are UK time.
- Please include tests and a short README so my friend can drop it into the site.

Budget is around £150. Would be great to have it in the next couple of weeks.`,
  budget: '£150',
  deadline: 'within two weeks',
};

async function post(url, body) {
  return fetch(url, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body).toString() });
}

async function drain(maxMs) {
  const end = Date.now() + maxMs;
  while (Date.now() < end) {
    await Promise.allSettled(ctx.worker.tick());
    const pending = ctx.db.prepare("SELECT COUNT(*) n FROM tasks WHERE status IN ('queued','running') AND kind NOT LIKE 'poll.%'").get().n;
    if (!pending) return true;
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

const report = { started: new Date().toISOString(), steps: [] };
const step = (name, ok, detail) => { report.steps.push({ name, ok, detail }); log(ok ? 'PASS' : 'FAIL', name, detail ? JSON.stringify(detail).slice(0, 300) : ''); };

const server = createIntakeServer(ctx);
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const formUrl = `http://127.0.0.1:${server.address().port}/enquiry`;
try {
  const r1 = await post(formUrl, { ...SAMPLE, request_id: 'sample-1' });
  const ref = (await r1.text()).match(/ref (J-\d+)/)[1];
  ctx.db.prepare('UPDATE jobs SET sample = 1 WHERE id = ?').run(ref);
  step('intake via HTTP form', r1.status === 200, { job: ref });

  const replay = await post(formUrl, { ...SAMPLE, request_id: 'sample-1' });
  const resend = await post(formUrl, { ...SAMPLE, message: SAMPLE.message + '\n\nSorry, sending again in case the first one failed.' });
  const jobs = ctx.db.prepare('SELECT COUNT(*) n FROM jobs').get().n;
  const msgs = messagesFor(ctx.db, ref).map((m) => m.status);
  step('duplicate submissions do not create new jobs', replay.status === 200 && resend.status === 200 && jobs === 1, { jobs, messages: msgs });

  log('qualifying with Claude...');
  await drain(5 * 60e3);
  let j = getJob(ctx.db, ref);
  step('qualification', j.status === 'Awaiting approval' || j.status === 'Needs information', { status: j.status, category: j.category, effort: [j.details.effort_hours_low, j.details.effort_hours_high], quote: j.quote_gbp, deliver: j.deadline_proposed, missing: j.details.missing_info, criteria: j.details.acceptance_criteria });
  const draft = messagesFor(ctx.db, ref).find((m) => m.direction === 'out');
  step('reply drafted, not sent', draft?.status === 'draft', { draft: draft?.body });

  if (j.status === 'Needs information') {
    // Answer as the (sample) client through the same form, threaded by job reference.
    await post(formUrl, { name: SAMPLE.name, email: SAMPLE.email, message: `[SAMPLE] Re [${ref}]: answers to your questions. Use the IANA zone Europe/London. Hours are given as an object like { mon: [["08:00","16:00"]], fri: [["08:00","01:00"]], sun: [] }. No public holidays needed.` });
    await drain(5 * 60e3);
    j = getJob(ctx.db, ref);
    step('re-qualified after client answers', j.status === 'Awaiting approval', { status: j.status });
  }

  A.approveQuote(ctx, ref, { actor: 'owner:cli', feeGbp: 0, note: 'SAMPLE: no real fee' });
  A.recordClientAgreement(ctx, ref, { actor: 'owner:cli', evidence: 'SAMPLE: simulated client agreement for verification' });
  step('approval gate passed by owner actor', getJob(ctx.db, ref).status === 'Queued');

  log('building with Claude Code (this takes a few minutes)...');
  const done = await drain(40 * 60e3);
  j = getJob(ctx.db, ref);
  const tests = (j.details.evidence || []).filter((e) => e.kind === 'tests');
  step('build, test, review, handover', j.status === 'Ready for review', { status: j.status, blocker: j.blocker, finished: done, tests: tests.map((t) => ({ round: t.round, passed: t.passed, command: t.command })), acceptance: j.details.acceptance_check?.overall, review: j.details.review?.verdict, package: j.delivery_dir });
  report.costGbp = budget.jobSpend(ctx.db, ref);
  report.notifications = ctx.db.prepare('SELECT kind, text, delivered FROM notifications ORDER BY id').all();
  report.sentToClient = messagesFor(ctx.db, ref).filter((m) => m.status === 'sent').length;
  step('nothing sent to the client', report.sentToClient === 0);
} catch (e) {
  step('run', false, { error: e.stack });
} finally {
  server.close();
  report.finished = new Date().toISOString();
  writeFileSync(join(dataDir, 'sample-report.json'), JSON.stringify(report, null, 2));
  log(`report: ${join(dataDir, 'sample-report.json')}`);
  ctx.db.close();
  process.exit(report.steps.every((s) => s.ok) ? 0 : 1);
}
