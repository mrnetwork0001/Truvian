/**
 * Render a Statseeker run record as Markdown tables (for statseeker/README.md).
 *
 *   npx tsx src/scripts/statseeker-tables.ts statseeker/runs/<time>/report.json [more report.json ...]
 *
 * With several records, each section is taken from the last record that has it
 * (a full run, then a re-run of one part, say).
 */
import { readFileSync } from 'node:fs';

const files = process.argv.slice(2);
if (!files.length) throw new Error('usage: statseeker-tables.ts <report.json> ...');
const reports = files.map((f) => ({ file: f, r: JSON.parse(readFileSync(f, 'utf8')).report }));
const last = (k: string) => [...reports].reverse().find((x) => x.r[k] && (!Array.isArray(x.r[k]) || x.r[k].length));
const pct = (x: number) => `${Math.round(x * 1000) / 10}%`;
const out: string[] = [];

const inc = last('incidentSummary');
if (inc) {
  const s = inc.r.incidentSummary;
  out.push(`### #39 / #40 / #41: incident investigation (${inc.r.incidents.length} incidents, run ${inc.r.startedAt})\n`);
  const row = (name: string, x: any, ms?: number) => `| ${name} | ${pct(x.rootCause)} | ${pct(x.rootEntity)} | ${x.completeness} | ${x.servicesF1} | ${pct(x.priority)} | ${pct(x.impactOk)} | ${x.recovery} | ${x.harmful} |${ms !== undefined ? ` ${(ms / 1000).toFixed(1)} s |` : ''}`;
  for (const [title, key] of [['All 12 incidents (#41 competitive root cause)', 'all'], ['Retail incidents (#39)', 'retail39'], ['Pharmacy incidents (#40)', 'pharmacy40'], ['Incidents tied to a real public event', 'externalTied']] as const) {
    const g = s[key];
    out.push(`**${title}** (n = ${g.rules.n})\n`);
    out.push(`| Engine | Root cause | Root entity | Completeness | Services F1 | Priority | Impact within 25% | Recovery actions | Harmful actions |${key === 'all' ? ' Time per investigation |' : ''}`);
    out.push(`|---|---|---|---|---|---|---|---|---|${key === 'all' ? '---|' : ''}`);
    out.push(row('Rules (baseline)', g.rules, key === 'all' ? s.msPerInvestigation.rules : undefined));
    out.push(row('Nemotron', g.nemotron, key === 'all' ? s.msPerInvestigation.nemotron : undefined));
    out.push(row('Nemotron + Telegraph', g.nemotronTelegraph, key === 'all' ? s.msPerInvestigation.nemotronTelegraph : undefined));
    out.push('');
  }
  out.push('**Per incident** (truth / rules / Nemotron / Nemotron + Telegraph; root cause and priority)\n');
  out.push('| Incident | Truth | Rules | Nemotron | Nemotron + Telegraph | Claim Nemotron asked Telegraph to check | Telegraph verdict |');
  out.push('|---|---|---|---|---|---|---|');
  for (const r of inc.r.incidents) {
    const t = r.truth;
    const d = (x: any) => (x ? `${x.rootCause} ${x.priority}` : 'error');
    const ev = r.llmTelegraph.evidence;
    out.push(`| ${r.id} ${r.title} | ${t.rootCause} ${t.priority} | ${d(r.baseline.diagnosis)} | ${d(r.llm.diagnosis)} | ${d(r.llmTelegraph.diagnosis)} | ${ev ? ev.claim.replace(/\|/g, '/') : 'none asked'} | ${ev ? (ev.verdict ?? `no answer: ${String(ev.error).slice(0, 60)}`) : ''} |`);
  }
  out.push('');
}

const pr = last('predict');
if (pr) {
  const p = pr.r.predict;
  out.push(`### #42: predictive reliability (test window ${p.results[Object.keys(p.results)[0]!].window.from.slice(0, 10)} to ${p.results[Object.keys(p.results)[0]!].window.to.slice(0, 10)}, ${p.results[Object.keys(p.results)[0]!].failures} failures; useful warning 1 h to ${p.horizonDays} days ahead)\n`);
  out.push('| Provider | Failures warned | Missed | False alarms | Median warning | Warning per failure (h) |');
  out.push('|---|---|---|---|---|---|');
  for (const [k, v] of Object.entries<any>(p.results)) out.push(`| ${k} | ${v.detected}/${v.failures} | ${v.missed.join(', ') || 'none'} | ${v.falseAlarms} | ${v.medianWarningHours ?? 'n/a'} h | ${Object.entries(v.warningHours).map(([f, h]) => `${f}: ${h}`).join(', ')} |`);
  out.push(`\nTelegraph external precursor: claim "${p.external.claim}" -> verdict **${p.external.verdict ?? 'no answer'}**${p.external.confirmed ? ` (alarm raised for the Tampa sites at ${p.external.alarmAt})` : ' (not confirmed, so no alarm was raised)'}.\n`);
}

const cl = last('claimSummary');
if (cl) {
  const s = cl.r.claimSummary;
  out.push(`### #44: service-credit claims (${cl.r.claims.length} claims, run ${cl.r.startedAt})\n`);
  out.push('| Engine | Outcome accuracy | Credit exact | Total credit (USD) |');
  out.push('|---|---|---|---|');
  out.push(`| Ground truth | | | ${s.truthTotalCreditUsd} (claimed ${s.claimedTotalUsd}) |`);
  out.push(`| Truvian SLA and credit engine (deterministic) | ${pct(s.engine.outcome)} | ${pct(s.engine.credit)} | ${s.engine.totalCreditUsd} |`);
  out.push(`| Uptime report (baseline) | ${pct(s.uptimeReport.outcome)} | ${pct(s.uptimeReport.credit)} | ${s.uptimeReport.totalCreditUsd} |`);
  out.push(`| Nemotron | ${pct(s.nemotron.outcome)} | ${pct(s.nemotron.credit)} | ${s.nemotron.totalCreditUsd} |`);
  out.push('\n| Claim | Truth | Truvian engine | Uptime report | Nemotron | Telegraph evidence |');
  out.push('|---|---|---|---|---|---|');
  for (const c of cl.r.claims) out.push(`| ${c.id} ${c.circuit} ${c.month} (claimed ${c.claimedCreditUsd}) | ${c.truth.outcome} ${c.truth.creditUsd} | ${c.engine.outcome} ${c.engine.creditUsd} | ${c.uptime.outcome} ${c.uptime.creditUsd} | ${c.llm.outcome ?? 'error'} ${c.llm.creditUsd ?? ''} | ${c.evidence ? `fact-check: ${c.evidence.verdict ?? `no answer (${String(c.evidence.error).slice(0, 50)})`}` : 'none'} |`);
  out.push('');
}

out.push('### Telegraph asks and cost\n');
out.push('| Run | Purpose | Intent | Answered | Miner | Cost | Receipt | Signal |');
out.push('|---|---|---|---|---|---|---|---|');
for (const { r } of reports) for (const a of r.telegraph) out.push(`| ${r.startedAt.slice(0, 16)} | ${a.purpose} | ${a.intent} | ${a.ok ? 'yes' : `no: ${String(a.error).slice(0, 70)}`} | ${a.minerName ?? ''} | ${a.costUsd ?? '?'} | ${a.receipt ? `\`${a.receipt.slice(0, 12)}…\`` : ''} | ${a.signal ? `[${a.signal.split('/').pop()!.slice(0, 10)}…](${a.signal})` : ''} |`);
out.push('');
for (const { r } of reports) out.push(`- Run ${r.startedAt} (${r.only}): Telegraph ${r.cost.telegraphAsks} asks, ${r.cost.telegraphAnswered} answered, ${r.cost.telegraphUsd} USD billed per receipts; Nemotron ${r.models.investigator.calls} calls, ${r.models.investigator.promptTokens + r.models.investigator.completionTokens} tokens, ${r.models.investigator.failures} failures, ${(r.models.investigator.latencyMs / 1000).toFixed(0)} s of model time.`);
console.log(out.join('\n'));
