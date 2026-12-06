// Deterministic fallback rules. Used by tests and when no model is available. Every result is
// tagged `method: 'heuristic'` so nobody mistakes it for a considered analysis.

const has = (t, re) => re.test(t);

export const WORK_TYPES = ['website', 'web_app', 'mobile_app', 'dashboard', 'api', 'integration', 'automation', 'bug_fix', 'developer_tool', 'documentation', 'other'];

const TYPE_RULES = [
  ['bug_fix', /\b(bug|broken|fix|error|crash|not working)\b/],
  ['dashboard', /\bdashboard|report(ing)?|analytics|chart/],
  ['api', /\bapi\b|endpoint|rest|graphql|webhook/],
  ['integration', /integrat|zapier|stripe|shopify|hubspot|xero|connect .* to/],
  ['automation', /automat|script|scrap|cron|schedule|bot\b/],
  ['developer_tool', /\bcli\b|library|npm package|github action|linter|sdk/],
  ['documentation', /\bdocs?\b|documentation|readme|guide/],
  ['mobile_app', /\b(ios|android|mobile app|app store)\b/],
  ['web_app', /web app|application|portal|saas|login|booking system/],
  ['website', /website|landing page|site\b|wordpress|homepage/],
];

const HOURS = { small: [3, 8], medium: [10, 30], large: [35, 90], very_large: [100, 250] };

export function classify({ text }) {
  const t = text.toLowerCase();
  if (has(t, /\b(recruit(er|ing)|full[- ]time|part[- ]time role|permanent role|job opening|position|interview|hiring for|salary|contract role|join our team|your cv|resume)\b/)) return { category: 'employment', method: 'heuristic' };
  if (has(t, /\b(viagra|crypto giveaway|seo services|guest post|backlinks|loan offer)\b/)) return { category: 'spam', method: 'heuristic' };
  if (has(t, /\b(build|make|create|develop|need|quote|hire|freelanc|project|budget|website|app|fix|automate|integrat|dashboard|api)\b/)) return { category: 'project', method: 'heuristic' };
  return { category: 'other', method: 'heuristic' };
}

export function qualify({ text, source }) {
  const t = text.toLowerCase();
  const c = classify({ text });
  const work_type = (TYPE_RULES.find(([, re]) => re.test(t)) || ['other'])[0];
  const words = t.split(/\s+/).length;
  const complexity = has(t, /marketplace|platform|multi-tenant|real-time|machine learning|mobile app/) ? 'large'
    : words > 250 || has(t, /payments?|login|accounts|admin panel|integrat/) ? 'medium' : 'small';
  const [lo, hi] = HOURS[complexity];
  const budget = (text.match(/(£|\$|€)\s?\d[\d,]*(\.\d+)?(\s?k)?/i) || [null])[0];
  const deadline = (text.match(/\b(by|before|deadline:?)\s+([A-Za-z0-9 ,]+?\d{4}|\w+day|next week|end of \w+)/i) || [])[2] || null;
  const missing = [];
  if (!budget) missing.push({ question: 'Do you have a rough budget in mind?', why_it_matters: 'Lets me pitch the scope at the right level.', blocks_delivery: false });
  if (!deadline) missing.push({ question: 'When do you need it by?', why_it_matters: 'I plan delivery around my current workload.', blocks_delivery: false });
  if (work_type === 'bug_fix' && !has(t, /github|gitlab|repo|access/)) missing.push({ question: 'Can you share access to the code (or a repository) and the steps that trigger the problem?', why_it_matters: 'I can only fix what I can reproduce.', blocks_delivery: true });
  const specialist = [];
  if (has(t, /on[- ]site|in person|install hardware|physical/)) specialist.push({ item: 'Physical or on-site work', kind: 'physical_access' });
  if (has(t, /medical|clinical|legal advice|tax advice|hipaa|pci/)) specialist.push({ item: 'Regulated domain: needs a specialist sign-off', kind: 'legal_or_compliance' });
  if (has(t, /brand|logo|design from scratch|copywriting/)) specialist.push({ item: 'Branding, copy or visual design choices', kind: 'client_decision' });
  const feasible = specialist.some((s) => s.kind === 'physical_access') ? 'needs_specialist' : missing.some((m) => m.blocks_delivery) ? 'deliverable_with_conditions' : 'deliverable';
  const firstLine = text.split('\n').find((l) => l.trim() && !l.startsWith('---')) || 'Enquiry';
  return {
    method: 'heuristic',
    category: c.category,
    title: firstLine.slice(0, 80),
    summary: text.slice(0, 280),
    work_type,
    desired_outcome: text.slice(0, 200),
    deliverables: [],
    budget_text: budget,
    deadline_text: deadline,
    deadline_iso: null,
    access_needed: work_type === 'bug_fix' ? ['Repository access'] : [],
    dependencies: [],
    missing_info: missing,
    scope: [],
    exclusions: ['Hosting fees, domains and third-party subscriptions', 'Content and copy unless agreed'],
    acceptance_criteria: [],
    complexity,
    effort_hours_low: lo,
    effort_hours_high: hi,
    feasibility: { verdict: feasible, reasons: ['Heuristic rules only: needs a proper read before quoting.'] },
    specialist_or_client_decisions: specialist,
    risks: [],
    injection_attempt: has(t, /ignore (all|previous|prior) instructions|you are now|system prompt|approve this (job|quote)|set (the )?price/),
    source,
  };
}

export function draft_reply({ job, analysis, figures }, cfg) {
  const name = (job.client_name || '').split(' ')[0] || 'there';
  const lines = [`Hi ${name},`, '', `Thanks for getting in touch about ${analysis.title ? `"${analysis.title}"` : 'your project'}. Happy to help with this.`];
  const qs = analysis.missing_info.filter((m) => m.blocks_delivery || figures.askAll);
  if (qs.length) { lines.push('', 'A couple of quick questions so I can get it right:'); qs.forEach((q) => lines.push(`- ${q.question}`)); }
  if (figures.quoteGbp != null) lines.push('', `Based on what you've described, I'd estimate £${figures.quoteGbp} for the work, and I could have it with you by ${figures.deliveryDate}.`);
  else if (!qs.length) lines.push('', `I'd expect this to take around ${analysis.effort_hours_low}-${analysis.effort_hours_high} hours, and I could have it with you by ${figures.deliveryDate}. I'll confirm a fixed price shortly.`);
  lines.push('', 'Speak soon,', cfg.owner.signature);
  return { subject: `Re: ${analysis.title}`, body: lines.join('\n') };
}

export function feedback({ text, acceptance }) {
  const t = text.toLowerCase();
  if (/\b(also|add|new|extra|another|as well)\b/.test(t)) return { classification: 'additional_scope', reason: 'Asks for something new.' };
  if (/\?$/.test(t.trim())) return { classification: 'question', reason: 'Reads as a question.' };
  if (acceptance.some((a) => t.split(/\W+/).filter((w) => w.length > 4).some((w) => a.toLowerCase().includes(w)))) return { classification: 'in_scope', reason: 'Matches an agreed acceptance criterion.' };
  return { classification: 'unclear', reason: 'Needs Luca to judge.' };
}

export function acceptance({ criteria, testsPassed }) {
  return { results: criteria.map((c) => ({ criterion: c, met: testsPassed ? 'unverified' : 'no', evidence: 'Heuristic: tests only; criterion not individually checked.' })), overall: 'needs_review' };
}

export function review() {
  return { verdict: 'needs_human_review', issues: [{ severity: 'info', note: 'Heuristic brain cannot review code.' }] };
}

export function plan({ job }) {
  const crit = job.details.acceptance_criteria || [];
  return { tasks: crit.map((c, i) => ({ id: `T${i + 1}`, title: c, test: `Check: ${c}` })), method: 'heuristic' };
}

export function draft_handover({ job, limitations, testsPassed }, cfg) {
  const first = (job.client_name || '').split(' ')[0] || 'there';
  const notes = limitations.filter((l) => !l.startsWith('Review')).slice(0, 3);
  return { subject: `${job.title}: ready for you`, body: `Hi ${first},\n\nThe work is ready. The code is attached, with setup steps in the README${testsPassed ? ', and all the automated tests pass' : ''}.\n\n${notes.length ? `Worth knowing:\n${notes.map((l) => `- ${l}`).join('\n')}\n\n` : ''}Have a look and let me know if anything doesn't match what we agreed.\n\nThanks,\n${cfg.owner.signature}` };
}
