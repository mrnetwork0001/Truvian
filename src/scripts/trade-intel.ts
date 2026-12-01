/**
 * Global trade profitability and market access intelligence (Alibaba use case #58;
 * Telegraph Season II Mission 08: a priced intelligence ROI decision with receipts).
 *
 *   npx tsx src/scripts/trade-intel.ts             # decide: three example sourcing cases (Telegraph budget $0.25)
 *   npx tsx src/scripts/trade-intel.ts --monitor   # re-check the orders placed by the latest decision run ($0.12)
 *   npx tsx src/scripts/trade-intel.ts --dry       # no Telegraph asks (every bought fact is missing)
 *
 * Env: TRADE_BUDGET_USD, TRADE_DIR (default trade/runs), TRADE_LLM_MODEL (default qwen/qwen3.7-plus).
 * Output: trade/runs/<time>[-monitor]/report.json (signed with Truvian's memo key, EIP-191 over the
 * sha256 of the canonical JSON) and report.md.
 */
import 'dotenv/config';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { signAnyMemo } from '../shield/memo.js';
import { askPinnedIntent, askTypedIntent, escrowLedger, type TypedAnswer } from '../shield/telegraph.js';
import { createBuyer, type Bought } from '../treasury/buyer.js';
import { runDecide, runMonitor, type DecideReport, type MonitorReport } from '../trade/desk.js';

const monitor = process.argv.includes('--monitor');
const dry = process.argv.includes('--dry');
const budget = Number(process.env.TRADE_BUDGET_USD ?? (monitor ? 0.12 : 0.25));
const root = resolve(process.env.TRADE_DIR ?? 'trade/runs');
const log = (s: string) => console.error(s);
const dryAsk = async (intent: string, params: Record<string, unknown>): Promise<TypedAnswer> => ({ intent, params, ok: false, fields: null, fieldStatus: {}, latencyMs: 0, error: 'dry run: not asked' });
// --replay <run dir>: reuse the answers that run bought (same intent and params), with their receipts and signals;
// anything that run did not buy is bought live. Used to re-render a decision after a desk fix without paying twice.
const replayAt = process.argv.indexOf('--replay');
const replayDir = replayAt > 0 ? process.argv[replayAt + 1] : undefined;
const replayed = replayDir ? (JSON.parse(readFileSync(join(resolve(replayDir), 'report.json'), 'utf8')).report.telegraph as Bought[]) : [];
const replayAsk = async (intent: string, params: Record<string, unknown>, question: string, given?: Bought): Promise<TypedAnswer> => {
  const b = given ?? replayed.find((x) => !x.key.endsWith('-second') && x.intent === intent && JSON.stringify(x.params) === JSON.stringify(params));
  if (!b) return askTypedIntent(intent, params, question);
  return {
    intent, params, ok: b.ok, fields: b.fields, fieldStatus: {}, latencyMs: b.latencyMs, ...(b.error ? { error: `${b.error}` } : {}),
    ...(b.minerId ? { minerId: b.minerId } : {}), ...(b.minerName ? { minerName: b.minerName } : {}), ...(b.servedRank ? { servedRank: b.servedRank } : {}),
    ...(b.costUsd !== null ? { costUsd: b.costUsd } : {}), ...(b.signal ? { signalHash: b.signal.split('/').at(-1)! } : {}),
    ...(b.receipt ? { receipt: { hash: b.receipt, rail: 'replayed', payer: '', miner: '', amountUsd: b.costUsd ?? 0, epochId: null, settlement: `bought by run ${replayDir}` } } : {}),
  };
};
// Replayed answers were paid for by the earlier run: they count toward this run's reported cost, so the budget
// is raised by their sum and `budget` stays what may be spent live.
const replayedUsd = replayed.reduce((s, b) => s + (b.costUsd ?? 0), 0);
const buyer = createBuyer({ budgetUsd: budget + replayedUsd, maxInFlight: 2, log, ...(dry ? { askFn: dryAsk } : replayDir ? { askFn: replayAsk } : {}) });

const escrowBefore = dry ? null : await escrowLedger();
log(`trade: ${monitor ? 'monitor' : 'decide'}${dry ? ' (dry)' : ''}, budget $${budget}, escrow spent before $${escrowBefore?.spentUsd ?? '?'}`);

const fmt = (n: number | null | undefined, d = 2) => (n === null || n === undefined ? 'n/a' : n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }));
const cell = (s: string) => s.replace(/\|/g, '/').replace(/\n+/g, ' ');

function latestDecision(): { dir: string; report: DecideReport } | null {
  if (!existsSync(root)) return null;
  const dirs = readdirSync(root).filter((d) => !d.endsWith('-monitor') && !d.includes('dry') && existsSync(join(root, d, 'report.json'))).sort();
  const last = dirs.at(-1);
  return last ? { dir: last, report: JSON.parse(readFileSync(join(root, last, 'report.json'), 'utf8')).report as DecideReport } : null;
}

function decideMarkdown(r: DecideReport, signed: { signer: string | null; sha256: string }): string[] {
  const md: string[] = [
    `# Trade profitability and market access, ${r.startedAt}`, '',
    `> ${r.honesty}`, '',
    `Signed: \`${signed.signer ?? 'unsigned'}\`, sha256 \`${signed.sha256}\`. Telegraph: ${r.cost.asks} asks, ${r.cost.answered} answered, $${r.cost.telegraphUsd}. ECB rates of ${r.sources.ecb.latest}; Drewry WCI of ${r.sources.wci.assessedOn ?? 'n/a'} (Shanghai-Rotterdam $${r.sources.wci.shanghaiRotterdamUsd40 ?? 'n/a'}/40ft; PSS $${r.sources.wci.pssAsiaEuropeUsd40?.join('-') ?? 'n/a'} from ${r.sources.wci.pssEffectiveIso ?? 'n/a'}).`, '',
    ...(r.cost.replayedFrom ? [`Routed Telegraph answers are **replayed** from run \`${r.cost.replayedFrom}\` (bought there, with the receipts and signals shown; not bought again); asks that run did not make, such as pinned second opinions, were bought on this run. Public sources were all re-read on this run.`, ''] : []),
  ];
  for (const c of r.cases) {
    md.push(`## ${c.title}`, '', `${c.importer}. ${c.product}. ${c.tariffService}. USD/${c.currency} ${fmt(c.fx.usdTo, 6)} (ECB ${c.fx.ecbDate}; 90-day ${fmt(c.fx.range90d?.min ?? null, 4)}-${fmt(c.fx.range90d?.max ?? null, 4)}); Telegraph FX check: ${c.fx.telegraph ? `${c.fx.telegraph.answered ?? 'no answer'} (${c.fx.telegraph.status}${c.fx.telegraph.deviationPct !== null ? `, ${c.fx.telegraph.deviationPct}%` : ''})` : 'not asked'}.`, '');
    md.push(`**Decision: ${c.decision.action}${c.decision.pick ? ` ${c.decision.pick}` : ''}** at ${c.decision.retailUsed} ${c.currency} retail (${c.decision.retailBasis}), margin ${c.decision.marginPct ?? 'n/a'}%.${c.decision.reasons.length ? ` ${c.decision.reasons.join('; ')}.` : ''}`, '');
    if (c.firstOpinion.pick !== c.decision.pick || c.firstOpinion.action !== c.decision.action) md.push(`On the routed port answers alone the decision was ${c.firstOpinion.action} ${c.firstOpinion.pick}; the pinned second opinion changed it.`, '');
    md.push(`**Intelligence ROI (Mission 08):** ${c.roi.line}`, '');
    md.push(`| Option | FOB | Pro-forma duty | Tariff duty | Preference | Freight/40ft (+PSS) | Landed/unit (PSS low-high) | Order total | Margin at plan | ETA (port wait) | Requirement gaps | Unpaid USD, worst 90-day FX |`, '|---|---|---|---|---|---|---|---|---|---|---|---|');
    for (const o of c.options) {
      const l = o.landed;
      md.push(`| ${o.option.id} ${o.option.originName} | $${o.option.fobUsd} | ${o.option.claimedDutyPct}% | ${l.dutyPct}% (${l.dutyLines.map((d) => `${d.pct}% ${d.kind}`).join(' + ')}) | ${cell(l.preferenceNote).slice(0, 260)}${l.preferenceUpside ? ` Upside if origin is proved: ${l.preferenceUpside.pct}% (${fmt(l.preferenceUpside.perUnit)}/unit)` : ''} | $${fmt(l.freightUsdPer40, 0)} (+$${fmt(l.pssAddedUsdPer40, 0)}) | ${fmt(l.perUnit.landed)} (${fmt(l.landedLowHigh[0])}-${fmt(l.landedLowHigh[1])}) | ${fmt(l.orderTotal)} | ${o.marginAtPlanPct}% | ${l.eta} (${l.delayDays} d) ${l.onTime ? '' : '**late**'} | ${cell(l.gaps.map((g) => `${g.kind}: ${g.text}`).join('; ') || 'none')} | $${fmt(o.fxExposure.unpaidUsd, 0)}: +${fmt(o.fxExposure.worst?.extra ?? null)} ${c.currency} at the 90-day high, -${fmt(o.fxExposure.best?.saving ?? null)} at the low |`);
    }
    md.push('', `Quote-only view (pro-forma duty, quoted freight, nothing else) picks **${c.naive.pick}** at ${fmt(c.naive.landed)} ${c.currency}/unit.`, '');
    if (c.roi.publicSourceFindings.length) md.push('What the public sources found:', '', ...c.roi.publicSourceFindings.map((f) => `- ${cell(f)}`), '');
    const named = c.options.flatMap((o) => (o.duty?.namedExporters ?? []).map((n) => `${o.option.id}: ${n.code} ${n.name.replace(/<br>/g, '; ').slice(0, 90)} (${n.type}: ${n.duty})`));
    if (named.length) md.push(`Exporters the tariff names with their own trade-remedy code (${named.length}; first 5):`, '', ...named.slice(0, 5).map((n) => `- ${cell(n)}`), '');
    const ctl = [...new Set(c.options.flatMap((o) => [...(o.duty?.controls ?? []).map((x) => `${x.type} (${x.area})`), ...(o.duty?.otherCharges ?? []).map((x) => `${x.type} ${x.duty} from ${x.start}`)]))];
    if (ctl.length) md.push(`Other import measures on these codes (listed, not costed): ${ctl.join('; ')}.`, '');
    md.push(`Shelf price (Telegraph): ${c.shelf.note}.`, '');
    if (c.sanctions) md.push(`Sanctions screen (Telegraph) of ${c.sanctions.name}: ${c.sanctions.ok ? (c.sanctions.matched ? '**match**' : 'no match') : 'no answer'}. Why screened: ${c.sanctions.why}.`, '');
    md.push(`News (Telegraph): ${c.news.text ? cell(c.news.text).slice(0, 500) : 'no usable answer'}`, '');
    md.push(`### Buyer brief${c.brief.writer ? ` (written by ${c.brief.writer.model}, served by ${c.brief.writer.provider} via ${c.brief.writer.via})` : ''}`, '', c.brief.text ?? `not written: ${c.brief.errors.join(' | ')}`, '');
    if (c.brief.numbersNotInFacts.length) md.push(`Numbers in the brief that are not in the facts: ${c.brief.numbersNotInFacts.join(', ')}`, '');
    md.push('### Inputs, real or paper', '', '| Input | Value | Basis | Source |', '|---|---|---|---|', ...c.inputs.map((i) => `| ${cell(i.name)} | ${cell(i.value)} | ${i.basis.toUpperCase()} | ${i.source.startsWith('http') ? `[link](${i.source})` : cell(i.source)} |`), '');
  }
  md.push('## Requirement pages (re-fetched this run)', '', '| Requirement | Quote | Read | Page |', '|---|---|---|---|',
    ...r.requirements.map((q) => `| ${q.title} | ${cell(q.quote)} | ${q.readOn} | [${new URL(q.url).host}](${q.url}): HTTP ${q.recheck.status ?? 'failed'}, marker ${q.recheck.markerFound === null ? 'n/a' : q.recheck.markerFound ? 'found' : 'missing'} |`), '');
  md.push('## Port waiting answers (Telegraph LIVE_PORT_CONGESTION) and how far they can be trusted', '', '| Ask | Port | Miner | Hours waiting | Vessels waiting | Level | Weakness |', '|---|---|---|---|---|---|---|',
    ...r.portAnswers.map((p) => `| ${p.key} | ${cell(p.port)} | ${p.minerId ?? '-'} | ${p.waitHours ?? 'n/a'} | ${p.vesselsWaiting ?? 'n/a'} | ${p.level ?? 'n/a'} | ${p.flags.join('; ') || '-'} |`), '');
  md.push(...telegraphTable(r.telegraph));
  return md;
}

function telegraphTable(t: DecideReport['telegraph']): string[] {
  return ['## Every Telegraph answer bought', '', '| Key | Intent | Params | Miner (rank) | Receipt | Signal | Cost | Result |', '|---|---|---|---|---|---|---|---|',
    ...t.map((b) => `| ${b.key} | ${b.intent} | \`${cell(JSON.stringify(b.params))}\` | ${b.minerId ?? '-'} ${b.minerName ?? ''} ${b.servedRank ? `(${b.servedRank})` : ''} | ${b.receipt ? `\`${b.receipt.slice(0, 18)}…\`` : '-'} | ${b.signal ? `[signal](${b.signal})` : '-'} | ${b.costUsd ?? '-'} | ${b.ok ? `\`${cell(JSON.stringify(b.fields)).slice(0, 160)}\`` : `failed: ${cell(b.error ?? '').slice(0, 100)}`} |`)];
}

function monitorMarkdown(r: MonitorReport, signed: { signer: string | null; sha256: string }): string[] {
  return [
    `# Trade order monitor, ${r.startedAt}`, '', `> ${r.honesty}`, '',
    `Baseline decision run: ${r.baseline.startedAt}. Signed: \`${signed.signer ?? 'unsigned'}\`, sha256 \`${signed.sha256}\`. Telegraph: ${r.cost.asks} asks, ${r.cost.answered} answered, $${r.cost.telegraphUsd}.`, '',
    ...r.orders.flatMap((o) => [
      `## ${o.caseId}: order ${o.order.option} (${o.order.supplier}), placed ${o.order.orderedOn}`, '',
      `Baseline: duty ${o.order.baseline.dutyPct}%, USD rate ${fmt(o.order.baseline.fx, 6)}, ETA ${o.order.baseline.eta}, landed ${fmt(o.order.baseline.landedPerUnit)}/unit. Now: duty ${o.now.dutyPct ?? 'n/a'}%, USD rate ${fmt(o.now.fx, 6)}, ETA ${o.now.eta}.`, '',
      '| Severity | Topic | Change |', '|---|---|---|', ...o.changes.map((c) => `| ${c.severity} | ${c.topic} | ${cell(c.text)} |`), '',
      `News (Telegraph): ${o.news ? cell(o.news).slice(0, 400) : 'no usable answer'}`, '',
    ]),
    `## Summary${r.summary.writer ? ` (written by ${r.summary.writer.model}, served by ${r.summary.writer.provider})` : ''}`, '', r.summary.text ?? `not written: ${r.summary.errors.join(' | ')}`, '',
    ...(r.summary.numbersNotInFacts.length ? [`Numbers in the summary that are not in the facts: ${r.summary.numbersNotInFacts.join(', ')}`, ''] : []),
    ...telegraphTable(r.telegraph),
  ];
}

const startedAt = new Date().toISOString();
const dir = join(root, `${startedAt.replace(/[:.]/g, '-')}${monitor ? '-monitor' : ''}${dry ? '-dry' : ''}`);
let report: DecideReport | MonitorReport;
if (monitor) {
  const base = latestDecision();
  if (!base) throw new Error(`no decision run in ${root} to monitor; run without --monitor first`);
  log(`trade: monitoring the orders of ${base.dir}`);
  report = await runMonitor(base.report, { budgetUsd: budget, log, buyer });
} else {
  // Pinned second opinions replay too when the earlier run bought them from the same miner
  const pinnedReplay = (minerId: string) => createBuyer({ budgetUsd: budget + replayedUsd, maxInFlight: 1, log, askFn: async (intent, params, question) => {
    const b = replayed.find((x) => x.key.endsWith('-second') && x.minerId === minerId && x.intent === intent && JSON.stringify(x.params) === JSON.stringify(params));
    return b ? replayAsk(intent, params, question, b) : askPinnedIntent(minerId, intent, params);
  } });
  report = await runDecide({ budgetUsd: budget + replayedUsd, log, buyer, ...(replayDir ? { pinnedBuyer: pinnedReplay } : {}),...(replayDir ? { replayedFrom: replayDir } : {}) });
}
const escrowAfter = dry ? null : await escrowLedger();
const full = { ...report, escrow: { spentBefore: escrowBefore?.spentUsd ?? null, spentAfter: escrowAfter?.spentUsd ?? null, account: escrowAfter?.url ?? null } };
const signed = await signAnyMemo(full);
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, 'report.json'), JSON.stringify({ report: full, ...signed }, null, 2));
const md = report.mode === 'monitor' ? monitorMarkdown(report as MonitorReport, signed) : decideMarkdown(report as DecideReport, signed);
writeFileSync(join(dir, 'report.md'), md.join('\n') + '\n');
if (report.mode === 'decide') for (const c of (report as DecideReport).cases) log(`  ${c.id}: ${c.decision.action} ${c.decision.pick ?? ''} (quote-only ${c.naive.pick}); ${c.roi.line.slice(0, 220)}`);
else for (const o of (report as MonitorReport).orders) log(`  ${o.caseId}: ${o.changes.filter((c) => c.severity !== 'info').map((c) => `${c.severity} ${c.topic}`).join(', ') || 'no change'}`);
log(`trade: Telegraph $${report.cost.telegraphUsd} (${report.cost.answered}/${report.cost.asks} answered); escrow spent ${escrowBefore?.spentUsd ?? '?'} -> ${escrowAfter?.spentUsd ?? '?'} -> ${dir}`);
