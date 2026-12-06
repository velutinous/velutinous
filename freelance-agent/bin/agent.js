#!/usr/bin/env node
// freelance-agent CLI.
//   run                      start worker + intake form + dashboard (the long-running service)
//   status                   list open jobs and agent health
//   intake <file.json|->     record an enquiry from JSON {name,email,subject,body,source?}
//   approve <job> [fee]      approve scope/price/date (local owner action)
//   agreed <job> [evidence]  record client agreement and queue the build
//   pause | resume           pause or resume all work
//   tick                     run one scheduling pass and wait for it (cron-style operation)
import { readFileSync } from 'node:fs';
import { loadConfig } from '../src/config.js';
import { createContext } from '../src/app.js';
import { createIntakeServer, createDashboardServer } from '../src/server.js';
import { ingest } from '../src/intake/index.js';
import { listJobs, OPEN } from '../src/jobs.js';
import * as A from '../src/actions.js';
import * as budget from '../src/budget.js';
import { queueStats } from '../src/queue.js';

const args = process.argv.slice(2);
const cfgPath = args.includes('--config') ? args.splice(args.indexOf('--config'), 2)[1] : 'config.json';
const [cmd, ...rest] = args;
const cfg = loadConfig({ path: cfgPath });
const ctx = createContext(cfg);
const actor = 'owner:cli';

async function main() {
  switch (cmd) {
    case 'run': {
      const intake = createIntakeServer(ctx);
      const intakePort = cfg.intake.form.port || cfg.dashboard.port + 1;
      intake.listen(intakePort, cfg.intake.form.host || '127.0.0.1');
      let dash = null;
      try { dash = createDashboardServer(ctx); dash.listen(cfg.dashboard.port, cfg.dashboard.host); }
      catch (e) { console.error(`Dashboard not started: ${e.message}`); }
      ctx.worker.start();
      console.log(`freelance-agent running. Worker ${ctx.worker.name}. Intake form http://${cfg.intake.form.host || '127.0.0.1'}:${intakePort}${cfg.intake.form.path}${dash ? `. Dashboard http://${cfg.dashboard.host}:${cfg.dashboard.port}/` : ''}`);
      const shutdown = async (sig) => {
        console.log(`${sig}: finishing running tasks, then exiting`);
        intake.close(); dash?.close();
        await ctx.worker.stop();
        ctx.db.close(); process.exit(0);
      };
      process.on('SIGTERM', () => shutdown('SIGTERM'));
      process.on('SIGINT', () => shutdown('SIGINT'));
      return;
    }
    case 'tick': { await Promise.allSettled(ctx.worker.tick()); break; }
    case 'status': {
      const s = budget.spend(ctx.db);
      console.log(JSON.stringify({ worker: ctx.worker.status(), queue: queueStats(ctx.db), spend: s }, null, 2));
      for (const j of listJobs(ctx.db, { statuses: OPEN })) console.log(`${j.id}\t${j.status}\t${j.quote_gbp ?? ''}\t${j.title}`);
      break;
    }
    case 'intake': {
      const src = rest[0] === '-' || !rest[0] ? readFileSync(0, 'utf8') : readFileSync(rest[0], 'utf8');
      const e = JSON.parse(src);
      const r = await ingest(ctx, { source: e.source || 'cli', externalId: e.externalId, name: e.name, email: e.email, subject: e.subject, body: e.body, sample: !!e.sample });
      console.log(`${r.job.id}: ${r.action}`);
      break;
    }
    case 'approve': console.log(A.approveQuote(ctx, rest[0], { actor, feeGbp: rest[1] ? Number(rest[1]) : undefined }).approval); break;
    case 'agreed': console.log(A.recordClientAgreement(ctx, rest[0], { actor, evidence: rest.slice(1).join(' ') }).status); break;
    case 'pause': A.pauseAll(ctx, { actor }); console.log('paused'); break;
    case 'resume': A.resumeAll(ctx, { actor }); console.log('resumed'); break;
    default:
      console.log(readFileSync(new URL(import.meta.url), 'utf8').split('\n').filter((l) => l.startsWith('//')).map((l) => l.slice(3)).join('\n'));
  }
  ctx.db.close();
}

main().catch((e) => { console.error(e.message); process.exit(1); });
