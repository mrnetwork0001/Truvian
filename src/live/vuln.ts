/**
 * VULNERABILITY_TRIAGE_GENERAL: a CVE's CVSS v3.1 base score (NVD's primary
 * score), with its severity, vector, known-exploited status and EPSS.
 *
 * Built on the CVE miner's lookup (src/cve/lookup.ts): NVD is read with
 * backoff and the CVE.org record alongside. The scored number is NVD's own
 * v3.1 assessment when it has one, then v3.0, then the CNA's v3.x. A CVE with
 * no v3 score at all is answered with the best score that exists (v4.0, then
 * v2), and the answer and `cvss_version` say which version it is.
 */
import { lookupCve } from '../cve/lookup.js';

export async function triage(raw: string) {
  const r = await lookupCve(raw);
  const v3 = r.cvss_version === '3.1' || r.cvss_version === '3.0';
  const score = r.cvss_score;
  const lead = score == null
    ? `${r.cve_id} has no CVSS score published.`
    : v3
      ? `${r.cve_id} has a CVSS v${r.cvss_version} base score of ${score.toFixed(1)} (${r.severity}), scored by ${r.scored_by}.`
      : `${r.cve_id} has no CVSS v3 score; its CVSS v${r.cvss_version} base score is ${score.toFixed(1)} (${r.severity}), scored by ${r.scored_by}.`;
  const kev = r.known_exploited == null ? '' : r.known_exploited ? ` It is in CISA's Known Exploited Vulnerabilities catalog (added ${r.kev?.date_added}).` : " It is not in CISA's Known Exploited Vulnerabilities catalog.";
  const epss = r.epss ? ` EPSS: ${(r.epss.epss * 100).toFixed(1)}% chance of exploitation in the next 30 days (percentile ${(r.epss.percentile * 100).toFixed(1)}).` : '';
  const priority = score == null ? 'unscored' : r.known_exploited ? 'urgent: exploited in the wild' : score >= 9 ? 'critical' : score >= 7 ? 'high' : score >= 4 ? 'medium' : 'low';
  return {
    answer: `${lead}${kev}${epss} Triage priority: ${priority}.`,
    brief: score == null ? `${r.cve_id}: no CVSS score` : `${r.cve_id}: CVSS ${score.toFixed(1)} ${r.severity}`,
    cve_id: r.cve_id,
    cvss_base_score: score,
    cvss_version: r.cvss_version,
    severity: r.severity,
    cvss_vector: r.cvss_vector,
    scored_by: r.scored_by,
    priority,
    known_exploited: r.known_exploited,
    kev: r.kev,
    epss: r.epss,
    other_scores: r.other_scores,
    description: r.description,
    published: r.published,
    last_modified: r.last_modified,
    cwe: r.cwe,
    source: r.source,
    source_url: r.source_url,
    degraded: r.degraded,
  };
}
