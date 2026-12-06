// GitHub intake: only issues that carry the designated label (default "hire-request") in
// repositories Luca listed. Ordinary issues, mentions and PRs are never treated as paid work.
import { ingest } from './index.js';
import { getSetting, setSetting } from '../db.js';

export async function pollGitHub(ctx, { fetchImpl = globalThis.fetch } = {}) {
  const { db, cfg } = ctx;
  const g = cfg.intake.github;
  if (!g.enabled || !g.repos.length) return { skipped: 'github intake disabled' };
  const headers = { accept: 'application/vnd.github+json', 'user-agent': 'freelance-agent' };
  if (cfg.secrets.githubToken) headers.authorization = `Bearer ${cfg.secrets.githubToken}`;
  const since = getSetting(db, 'github.since', null);
  const results = [];
  for (const repo of g.repos) {
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) continue;
    const url = `https://api.github.com/repos/${repo}/issues?labels=${encodeURIComponent(g.label)}&state=open&per_page=50${since ? `&since=${since}` : ''}`;
    const res = await fetchImpl(url, { headers, signal: AbortSignal.timeout(20000) });
    if (!res.ok) throw Object.assign(new Error(`GitHub ${repo}: HTTP ${res.status}`), { retryable: res.status >= 500 || res.status === 429 });
    for (const issue of await res.json()) {
      if (issue.pull_request) continue;
      results.push(await ingest(ctx, {
        source: 'github', externalId: `gh-issue:${repo}#${issue.number}`, sourceRef: issue.html_url,
        name: issue.user?.login, email: null, verification: 'github-identity',
        subject: issue.title, body: `${issue.body || ''}\n\n(GitHub issue ${repo}#${issue.number} by @${issue.user?.login}, labelled ${g.label})`,
      }));
    }
  }
  setSetting(db, 'github.since', new Date().toISOString(), 'system');
  return { processed: results.length };
}
