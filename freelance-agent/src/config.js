// Configuration: defaults, overridden by config.json, secrets only from the environment.
// Nothing an enquiry says can change these values: they are read from disk and env at start-up,
// and the only runtime writers are the owner's authenticated controls (see settings in db.js).
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

export const DEFAULTS = {
  owner: {
    name: 'Luca Hales',
    signature: 'Luca',
    timezone: 'Europe/London',
  },
  dataDir: './data',
  pricing: {
    // GBP. null means "not supplied": the agent gives effort estimates and asks Luca to price.
    hourlyRateGbp: null,
    dayRateGbp: null,
    minimumFeeGbp: null,
    // Notional USD -> GBP rate used only to convert execution cost reports.
    usdToGbp: 0.79,
  },
  capacity: {
    hoursPerWeek: 20,          // client hours Luca is willing to take on per week
    maxActiveJobs: 3,          // jobs in Queued/Building/Testing/Ready for review
    deadlineBufferDays: 2,
  },
  limits: {
    maxConcurrentTasks: 1,     // worker tasks running at once
    taskTimeoutMs: 20 * 60 * 1000,
    maxAttempts: 3,
    retryBaseMs: 30 * 1000,
    leaseMs: 25 * 60 * 1000,   // a task lease older than this is recovered after a crash
    pollIntervalMs: 5 * 1000,
  },
  budgets: {
    // Notional execution cost in GBP, as reported by the model runner.
    perJobGbp: 10,
    dailyGbp: 15,
    monthlyGbp: 150,
    portfolioMonthlyGbp: 0,    // separate budget for idle-time portfolio work; 0 = off
    allowOverage: false,       // never spend beyond the subscription without Luca raising this
  },
  brain: {
    kind: 'claude-cli',        // 'claude-cli' | 'heuristic'
    model: 'sonnet',
    buildModel: 'sonnet',
    claudeBin: 'claude',
  },
  builder: {
    kind: 'claude-code',       // 'claude-code' | 'none'
    // Environment variable names the builder may see. Everything else (GitHub tokens, cloud keys,
    // Telegram tokens, dashboard secrets) is stripped before client work runs.
    passEnvPatterns: ['^PATH$', '^HOME$', '^LANG$', '^TERM$', '^TMPDIR$', '^TZ$',
      '^(HTTPS?|NO)_PROXY$', '^(https?|no)_proxy$', '^NODE_EXTRA_CA_CERTS$', '^SSL_CERT_FILE$',
      '^ANTHROPIC_(BASE_URL|API_KEY|AUTH_TOKEN)$', '^CLAUDE_CODE_OAUTH_TOKEN$', '^CLAUDE_SESSION_INGRESS_TOKEN_FILE$',
      '^CLAUDE_CODE_(REMOTE|ENTRYPOINT|USE_CCR_V2|PROVIDER_MANAGED_BY_HOST|ACCOUNT_UUID|ORGANIZATION_UUID|PROXY_RESOLVES_HOSTS)$',
      '^CCR_(AGENT|UPSTREAM)_PROXY_ENABLED$'],
    maxTurns: 60,
    maxFixRounds: 2,
  },
  intake: {
    form: { enabled: true, path: '/enquiry', maxBodyBytes: 32 * 1024, perIpPerHour: 5 },
    github: {
      enabled: false,
      // Only issues carrying this label, opened in these repositories, become enquiries.
      // An ordinary issue is never treated as a paid assignment.
      label: 'hire-request',
      repos: [],
      pollIntervalMs: 10 * 60 * 1000,
    },
    email: {
      enabled: false,
      // Drop-folder importer: any mail forwarder (fetchmail, Gmail filter + script, Cloudflare
      // Email Worker) writes .eml files here. IMAP polling needs credentials from Luca.
      maildir: './data/inbox',
      pollIntervalMs: 2 * 60 * 1000,
    },
  },
  notify: {
    telegram: { enabled: false, chatId: null }, // token from TELEGRAM_BOT_TOKEN
  },
  dashboard: {
    host: '127.0.0.1',
    port: 8787,
    // Token from AGENT_DASHBOARD_TOKEN; the server refuses to start controls without one.
  },
  policy: {
    autoReply: { enabled: false },   // outgoing messages stay drafts
    autoAccept: { enabled: false, rules: [] },
  },
};

function deepMerge(base, over) {
  if (Array.isArray(base) || Array.isArray(over) || typeof over !== 'object' || over === null) return over ?? base;
  const out = { ...base };
  for (const [k, v] of Object.entries(over)) out[k] = k in base ? deepMerge(base[k], v) : v;
  return out;
}

export function loadConfig({ path = 'config.json', overrides = {}, env = process.env } = {}) {
  let fileCfg = {};
  const p = resolve(path);
  if (existsSync(p)) fileCfg = JSON.parse(readFileSync(p, 'utf8'));
  const cfg = deepMerge(deepMerge(DEFAULTS, fileCfg), overrides);
  cfg.secrets = {
    dashboardToken: env.AGENT_DASHBOARD_TOKEN || null,
    telegramToken: env.TELEGRAM_BOT_TOKEN || null,
    githubToken: env.AGENT_GITHUB_TOKEN || null,
  };
  return cfg;
}
