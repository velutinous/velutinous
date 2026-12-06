// Automatic acceptance: OFF unless Luca enables it and writes explicit rules. A rule can only
// approve the agent's own quote for Luca; it never sends anything (see autoReply) and the build
// still waits for the client's agreement. Example rule:
//   { "workTypes": ["bug_fix","automation"], "maxPriceGbp": 300, "minLeadDays": 5,
//     "requireCapacity": true, "requireVerifiedContact": true }
export function matchAutoAccept(job, cfg) {
  const p = cfg.policy.autoAccept;
  if (!p?.enabled || !Array.isArray(p.rules)) return null;
  const d = job.details;
  if (job.status !== 'Awaiting approval' || job.quote_gbp == null || d.injection_attempt) return null;
  if (d.feasibility?.verdict !== 'deliverable' || (d.specialist_or_client_decisions || []).length) return null;
  const leadDays = (Date.parse(job.deadline_proposed) - Date.now()) / 86400000;
  for (const [i, r] of p.rules.entries()) {
    if (r.workTypes && !r.workTypes.includes(d.work_type)) continue;
    if (r.maxPriceGbp != null && job.quote_gbp > r.maxPriceGbp) continue;
    if (r.minLeadDays != null && !(leadDays >= r.minLeadDays)) continue;
    if (r.requireCapacity && d.workload?.atCapacity) continue;
    if (r.requireVerifiedContact && job.contact_verification === 'unverified') continue;
    if (d.deadline_conflict) continue;
    return { rule: i, ...r };
  }
  return null;
}
