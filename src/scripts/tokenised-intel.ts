/**
 * Institutional tokenised asset intelligence (Ethereum use case #52; Telegraph
 * Season II Mission 03, institutional markets).
 *
 *   npx tsx src/scripts/tokenised-intel.ts                 # buys from Telegraph (budget $0.45)
 *   TOKENISED_DRY=1 npx tsx src/scripts/tokenised-intel.ts # chain and pages only, no Telegraph asks
 *
 * For nine real tokenised funds and notes on Ethereum (src/tokenised/assets.ts):
 *  1. Pins Ethereum's finalized block; every chain read is made at it.
 *  2. Reads the token (name, symbol, decimals, supply), its proxy and control
 *     addresses (owner, admins, pausers, allowlists, KYC registries, sanctions
 *     oracles; Safe thresholds), its NAV oracle, and 7 days of Transfer logs.
 *  3. Simulates (eth_call, nothing signed) a transfer from a real holder to a
 *     fresh address: does the chain enforce what the issuer says?
 *  4. Buys from Telegraph's ranked miners: supply, the holder's balance, the
 *     issuer's registry entry, filings or news, and holder counts; each
 *     number is reconciled with the chain.
 *  5. Re-fetches every issuer page quoted, records its hash and fetch time,
 *     checks the quoted words, and reads live figures (AUM, outstanding).
 *  6. Writes one memo per asset: a mark, a diligence decision, the
 *     discrepancies, and every input with its id, block, URL, receipt and
 *     cost, so a reviewer can rebuild it. Each memo is signed.
 *
 * Output: tokenised/runs/<time>/{report.json, report.md, memos/<SYMBOL>.json}
 */
import 'dotenv/config';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { signAnyMemo } from '../shield/memo.js';
import { escrowLedger, type TypedAnswer } from '../shield/telegraph.js';
import { DISCLOSURES_READ_ON, TOKENISED_ASSETS, type TokenisedAsset } from '../tokenised/assets.js';
import { chainReader, PROBE_RECIPIENT, pinFinalized, readAsset, scanTransfers, wholeUnits, type AssetChainFacts, type ChainRead, type TransferActivity } from '../tokenised/read.js';
import { checkAgainstIssuerTotal, daysUntil, decide, fmtUsd, parseUsdFigure, readRegistry, reconcileNumber, strikeMark, watchHits, type Finding } from '../tokenised/rules.js';
import { createBuyer, num, type Bought } from '../treasury/buyer.js';

const dry = process.env.TOKENISED_DRY === '1';
const budget = Number(process.env.TOKENISED_BUDGET_USD ?? 0.45);
const windowBlocks = BigInt(process.env.TOKENISED_LOG_BLOCKS ?? 50_400); // about 7 days of 12 s blocks
const startedAt = new Date().toISOString();
const today = startedAt.slice(0, 10);
const dir = resolve(process.env.TOKENISED_DIR ?? 'tokenised/runs', startedAt.replace(/[:.]/g, '-'));
mkdirSync(join(dir, 'memos'), { recursive: true });
const log = (s: string) => console.error(s);

const dryAsk = async (intent: string, params: Record<string, unknown>): Promise<TypedAnswer> => ({ intent, params, ok: false, fields: null, fieldStatus: {}, latencyMs: 0, error: 'not asked: dry run (TOKENISED_DRY=1)' });
const buyer = createBuyer({ budgetUsd: budget, maxInFlight: 2, log, ...(dry ? { askFn: dryAsk } : {}) });
const escrowBefore = dry ? null : await escrowLedger();
log(`tokenised: ${dry ? 'DRY RUN' : `budget $${budget}`}, escrow spent before $${escrowBefore?.spentUsd ?? '?'}`);

// 1. The pinned block
const pin = await pinFinalized();
log(`tokenised: pinned Ethereum finalized block ${pin.number} (${pin.timestamp})`);

// 2. Telegraph asks that need nothing from the chain: queued now, two in flight
const asks = new Map<string, Promise<Bought>>();
const ask = (key: string, label: string, intent: string, params: Record<string, unknown>) => {
  if (!asks.has(key)) asks.set(key, buyer.ask(key, label, intent, params));
  return asks.get(key)!;
};
for (const a of TOKENISED_ASSETS) {
  ask(`supply-${a.symbol}`, `${a.symbol} total supply on Ethereum`, 'TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL', { token: `${a.symbol} ${a.address} on Ethereum` });
  ask(`registry-${a.registryAsk.askKey}`, `${a.registryAsk.company} in the corporate registry`, 'CORPORATE_REGISTRY_LOOKUP_GENERAL', { company: a.registryAsk.company, jurisdiction: a.registryAsk.jurisdiction });
  ask(`watch-${a.symbol}`, `${a.symbol}: ${a.watchAsk.intent === 'NEWS_SEARCH_GENERAL' ? 'news' : 'regulatory filings'}`, a.watchAsk.intent, a.watchAsk.params);
  if (a.holderAsk) ask(`holders-${a.symbol}`, `${a.symbol} holder count on Ethereum`, 'TOKEN_HOLDER_COUNT_GENERAL', { token: a.address, chain: 'Ethereum' });
}

// 3. Issuer pages, each fetched once
interface PageFetch { url: string; fetchedAt: string; status: number | null; sha256: string | null; bytes: number | null; text: string; error: string | null }
async function fetchPage(url: string): Promise<PageFetch> {
  const fetchedAt = new Date().toISOString();
  try {
    const res = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; tokenised-desk/1.0)', accept: 'text/html,application/xhtml+xml,text/markdown,*/*' }, redirect: 'follow', signal: AbortSignal.timeout(25_000) });
    const buf = Buffer.from(await res.arrayBuffer());
    const raw = buf.toString('utf8');
    const text = raw.replace(/<(?!https?:)[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&#x27;|&#39;|&rsquo;/g, "'").replace(/&quot;/g, '"').replace(/&nbsp;/g, ' ').replace(/\\\$/g, '$').replace(/\s+/g, ' ');
    return { url, fetchedAt, status: res.status, sha256: createHash('sha256').update(buf).digest('hex'), bytes: buf.length, text, error: null };
  } catch (err) {
    return { url, fetchedAt, status: null, sha256: null, bytes: null, text: '', error: err instanceof Error ? err.message.slice(0, 160) : String(err) };
  }
}
const urls = [...new Set(TOKENISED_ASSETS.flatMap((a) => [...a.disclosures.map((d) => d.url), ...(a.termination ? [a.termination.url] : [])]))];
const pagesP = Promise.all(urls.map(fetchPage)).then((ps) => new Map(ps.map((p) => [p.url, p])));

// 4. Chain reads per asset (three assets at a time: public endpoints rate-limit)
const readers = new Map(TOKENISED_ASSETS.map((a) => [a.symbol, chainReader(pin, a.symbol)]));
const facts = new Map<string, AssetChainFacts>();
{
  const queue = [...TOKENISED_ASSETS];
  await Promise.all([0, 1, 2].map(async () => {
    for (let a = queue.shift(); a; a = queue.shift()) {
      facts.set(a.symbol, await readAsset(a, readers.get(a.symbol)!));
      log(`  chain ${a.symbol}: supply ${facts.get(a.symbol)!.supplyWhole}, NAV ${facts.get(a.symbol)!.nav.usd}`);
    }
  }));
}

// 5. Seven days of transfers, then a real holder per asset: balance, simulated transfer, Telegraph balance
const toBlock = BigInt(pin.number);
const scan = await scanTransfers(TOKENISED_ASSETS, toBlock - windowBlocks + 1n, toBlock, log);
log(`tokenised: Transfer logs ${scan.chunks} chunks${scan.error ? `, stopped: ${scan.error}` : ''}`);
interface HolderProbe { address: string | null; balanceRead: ChainRead | null; balanceWhole: number | null; simulation: ChainRead | null; note: string }
const holders = new Map<string, HolderProbe>();
for (const a of TOKENISED_ASSETS) {
  const r = readers.get(a.symbol)!;
  const act = scan.byAsset.get(a.symbol)!;
  let probe: HolderProbe = { address: null, balanceRead: null, balanceWhole: null, simulation: null, note: act.topRecipients.length ? 'no recipient in the window still holds the token' : 'no transfers in the window' };
  for (const cand of act.topRecipients) {
    const bal = await r.call(`balance of ${cand.address} (largest recent recipient)`, a.address, 'function balanceOf(address) view returns (uint256)', [cand.address]);
    if (bal.value === null || BigInt(String(bal.value)) === 0n) continue;
    const raw = BigInt(String(bal.value));
    const one = 10n ** BigInt(a.decimals);
    const sim = await r.simulateTransfer(`transfer from a holder to a fresh address (${PROBE_RECIPIENT})`, a.address, cand.address as `0x${string}`, raw < one ? raw : one);
    probe = { address: cand.address, balanceRead: bal, balanceWhole: wholeUnits(raw, a.decimals), simulation: sim, note: 'largest recipient in the window that still holds the token' };
    break;
  }
  holders.set(a.symbol, probe);
  if (probe.address) ask(`balance-${a.symbol}`, `${a.symbol} balance of ${probe.address}`, 'WALLET_BALANCE_CHECK_GENERAL', { address: probe.address, chain: 'Ethereum', token: a.address });
}

const answers = new Map<string, Bought>();
for (const [k, p] of asks) answers.set(k, await p);
const pages = await pagesP;
log(`tokenised: ${answers.size} Telegraph asks (${[...answers.values()].filter((b) => b.ok).length} answered), $${buyer.spentUsd()}`);

// 6. One memo per asset
const shortAddr = (s: string) => `${s.slice(0, 6)}…${s.slice(-4)}`;
const memos: Array<{ symbol: string; memo: Record<string, unknown>; sha256: string; signature: string | null; signer: string | null; decision: string; markUsd: number | null; findings: Finding[] }> = [];
for (const a of TOKENISED_ASSETS) {
  const f = facts.get(a.symbol)!;
  const r = readers.get(a.symbol)!;
  const act: TransferActivity = scan.byAsset.get(a.symbol)!;
  const holder = holders.get(a.symbol)!;
  const findings: Finding[] = [];
  const cid = (label: string) => r.reads.find((x) => x.what === label)?.id ?? '';

  // Disclosures, as re-fetched on this run
  const disclosures = a.disclosures.map((d, i) => {
    const p = pages.get(d.url)!;
    const markerFound = d.marker && p.status === 200 ? p.text.toLowerCase().includes(d.marker.toLowerCase()) : null;
    const m = d.extract && p.text ? p.text.match(new RegExp(d.extract.pattern, 'i')) : null;
    return { id: `${a.symbol}-D${i + 1}`, ...d, readOn: DISCLOSURES_READ_ON, recheck: { fetchedAt: p.fetchedAt, status: p.status, sha256: p.sha256, bytes: p.bytes, markerFound, error: p.error }, extracted: d.extract ? { label: d.extract.label, value: m?.[1]?.trim() ?? null } : null };
  });
  const did = (i: number) => `${a.symbol}-D${i + 1}`;

  // Telegraph answers for this asset
  const keys = [`supply-${a.symbol}`, `balance-${a.symbol}`, `holders-${a.symbol}`, `registry-${a.registryAsk.askKey}`, `watch-${a.symbol}`].filter((k) => answers.has(k));
  const tIds = new Map(keys.map((k, i) => [k, `${a.symbol}-T${i + 1}`]));
  const tg = (k: string) => answers.get(k);

  // Identity
  if (f.name !== a.onChainName || f.symbol !== a.symbol || f.decimals !== a.decimals) {
    findings.push({ severity: 'act', topic: 'identity', text: `The token at ${a.address} answers name "${f.name}", symbol "${f.symbol}", ${f.decimals} decimals; expected "${a.onChainName}" / ${a.symbol} / ${a.decimals}.`, evidence: [cid('token name'), cid('token symbol'), cid('token decimals')] });
  }
  if (a.currentName && f.name !== a.currentName.name) {
    findings.push({ severity: 'watch', topic: 'identity', text: `The token still calls itself "${f.name}"; the issuer now names the fund "${a.currentName.name}". Agreements must name the fund as the issuer does and identify the token by address.`, evidence: [cid('token name'), ...disclosures.filter((d) => d.url === a.currentName!.source).map((d) => d.id)] });
  }
  if (!a.addressSource.issuer) {
    findings.push({ severity: 'uncertain', topic: 'identity', text: `${a.symbol}'s Ethereum address is not on any issuer page read (${a.addressSource.note}): confirm it with the issuer or its transfer agent before relying on it.`, evidence: [cid('token name')] });
  }

  // Supply, holders, balance against Telegraph
  const supplyAg = reconcileNumber(tg(`supply-${a.symbol}`)?.fields ?? null, 'total_supply', f.supplyWhole);
  if (supplyAg.status === 'disagrees') findings.push({ severity: 'watch', topic: 'telegraph', text: `Telegraph's supply answer (${fmtUsd(supplyAg.answered)}) differs from totalSupply at block ${pin.number} (${fmtUsd(f.supplyWhole)}) by ${supplyAg.deviationPct}%: rejected, the chain is used.`, evidence: [tIds.get(`supply-${a.symbol}`)!, cid('total supply')] });
  const holdersB = tg(`holders-${a.symbol}`);
  const holdersAnswered = num(holdersB?.fields ?? null, 'holders_count');
  let holdersStatus = holdersB ? (holdersAnswered === null ? 'unanswered' : 'unchecked') : 'not asked';
  if (f.holderCount !== null && holdersAnswered !== null) {
    holdersStatus = holdersAnswered === f.holderCount ? 'agrees' : 'disagrees';
    if (holdersStatus === 'disagrees') findings.push({ severity: 'watch', topic: 'holders', text: `Telegraph counts ${holdersAnswered} holders; the token's own walletCount() is ${f.holderCount} at block ${pin.number}: the chain is used.`, evidence: [tIds.get(`holders-${a.symbol}`)!, cid('holding wallets counted by the token')] });
  } else if (holdersAnswered !== null && holdersAnswered < act.topRecipients.length) {
    findings.push({ severity: 'watch', topic: 'holders', text: `Telegraph counts ${holdersAnswered} holders, fewer than the addresses seen receiving it in 7 days.`, evidence: [tIds.get(`holders-${a.symbol}`)!] });
  }
  const balAg = reconcileNumber(tg(`balance-${a.symbol}`)?.fields ?? null, 'balance', holder.balanceWhole);
  if (balAg.status === 'disagrees') findings.push({ severity: 'watch', topic: 'telegraph', text: `Telegraph's balance for ${holder.address} (${fmtUsd(balAg.answered)}) differs from balanceOf at block ${pin.number} (${fmtUsd(holder.balanceWhole)}): rejected.`, evidence: [tIds.get(`balance-${a.symbol}`)!, holder.balanceRead?.id ?? ''] });

  // Transfer restrictions: what the issuer says against what the chain does
  const sim = holder.simulation?.value as { wouldSucceed: boolean; revert: string | null } | null | undefined;
  const simEv = [holder.simulation?.id ?? '', ...disclosures.filter((d) => d.topic === 'transfers').map((d) => d.id)].filter(Boolean);
  if (!sim) {
    findings.push({ severity: 'uncertain', topic: 'restrictions', text: `Transfer restrictions not tested on chain: ${holder.simulation?.error ?? holder.note}.`, evidence: simEv });
  } else if (a.issuerSaysTransfers === 'restricted' && sim.wouldSucceed) {
    findings.push({ severity: 'act', topic: 'restrictions', text: `The issuer says transfers are restricted, but at block ${pin.number} a transfer from ${holder.address} to a fresh, never-onboarded address would go through.`, evidence: simEv });
  } else if (a.issuerSaysTransfers === 'open' && !sim.wouldSucceed) {
    findings.push({ severity: 'uncertain', topic: 'restrictions', text: `The issuer calls ${a.symbol} freely transferable, but a transfer to a fresh address reverts at block ${pin.number} ("${sim.revert}"): a recipient must be on the issuer's list first.`, evidence: simEv });
  } else {
    findings.push({ severity: 'info', topic: 'restrictions', text: sim.wouldSucceed ? `A transfer from a holder to a fresh address would go through at block ${pin.number}: the chain enforces no allowlist${a.issuerSaysTransfers === null ? ' (the issuer pages read say nothing either way)' : ''}.` : `Enforced on chain: a transfer from a holder to a fresh address reverts at block ${pin.number} ("${sim.revert}").`, evidence: simEv });
  }

  // Control
  const paused = f.controls.find((c) => c.label === 'paused')?.read.value;
  if (paused === true) findings.push({ severity: 'act', topic: 'control', text: `${a.symbol} is paused at block ${pin.number}.`, evidence: [cid('paused')] });
  for (const c of f.controls) {
    if (c.profile && c.profile.codeBytes === 0) findings.push({ severity: 'watch', topic: 'control', text: `${c.label} (${shortAddr(c.profile.address)}) is a single key (no contract code, so no multisig); its role: ${c.meaning}.`, evidence: [c.read.id] });
  }
  if (f.implementation) {
    const admin = f.controls.find((c) => c.label === 'proxy admin');
    findings.push({ severity: 'info', topic: 'control', text: `Upgradeable: logic at ${shortAddr(f.implementation)}${admin?.profile ? `, proxy admin ${shortAddr(admin.profile.address)}${admin.profile.safe ? ` (a Safe, ${admin.profile.safe.threshold} of ${admin.profile.safe.owners})` : admin.profile.codeBytes ? ` (contract, ${admin.profile.codeBytes} bytes)` : ' (a single key)'}` : ''}. The issuer can change the token's rules without the holder's consent.`, evidence: [cid('EIP-1967 implementation slot'), ...(admin ? [admin.read.id] : [])] });
  }
  for (const e of a.expectControl ?? []) {
    const got = f.controls.find((c) => c.label === e.label)?.read;
    const v = typeof got?.value === 'string' ? got.value : null;
    if (v && v.toLowerCase() !== e.address.toLowerCase()) findings.push({ severity: 'uncertain', topic: 'restrictions', text: `The issuer's docs name ${e.address} for this role; the token's ${e.label} is ${v} at block ${pin.number}. Ask the issuer which list decides who may hold ${a.symbol}.`, evidence: [got!.id, did(e.disclosure)] });
    else if (v) findings.push({ severity: 'info', topic: 'restrictions', text: `The token's ${e.label} (${shortAddr(v)}) is the contract the issuer's docs name.`, evidence: [got!.id, did(e.disclosure)] });
  }

  // NAV and mark
  const mark = strikeMark(f.supplyWhole, f.nav.usd, f.nav.basis);
  if (a.nav.kind === 'oracle' && f.nav.usd === null) findings.push({ severity: 'uncertain', topic: 'nav', text: `NAV oracle unreadable or not what it says it is (${f.nav.basis}).`, evidence: f.nav.read ? [f.nav.read.id] : [] });
  for (const t of a.issuerTotals ?? []) {
    const d = disclosures.find((x) => x.extracted?.label === t.extractLabel);
    const fin = checkAgainstIssuerTotal(mark.markUsd, parseUsdFigure(d?.extracted?.value), t.label, [cid('total supply'), ...(f.nav.read ? [f.nav.read.id] : []), d?.id ?? '']);
    if (fin) findings.push(fin);
  }

  // Disclosures
  for (const d of disclosures) {
    if (d.readBy === 'raw' && d.recheck.status !== 200) findings.push({ severity: 'uncertain', topic: 'disclosure', text: `${new URL(d.url).host}${new URL(d.url).pathname} did not answer on this run (${d.recheck.status ?? d.recheck.error}): the quote is as read on ${d.readOn}.`, evidence: [d.id] });
    else if (d.readBy === 'raw' && d.marker && d.recheck.markerFound === false) findings.push({ severity: 'uncertain', topic: 'disclosure', text: `The quoted words ("${d.marker}") are no longer on ${d.url}: the disclosure may have changed since ${d.readOn}.`, evidence: [d.id] });
  }
  for (const c of a.conflicts ?? []) findings.push({ severity: 'uncertain', topic: 'disclosure', text: `The issuer's disclosures disagree: ${c.text}.`, evidence: c.disclosures.map(did) });
  const undated = disclosures.filter((d) => !d.asOf).length;
  if (undated) findings.push({ severity: 'info', topic: 'disclosure', text: `${undated} of ${disclosures.length} quoted disclosures carry no date on the page; their date is the read date (${DISCLOSURES_READ_ON}) and the fetch time recorded.`, evidence: disclosures.filter((d) => !d.asOf).map((d) => d.id) });

  // Issuer registry, filings and news
  const reg = readRegistry(a.registryAsk.company, tg(`registry-${a.registryAsk.askKey}`)?.fields ?? null);
  const regEv = [tIds.get(`registry-${a.registryAsk.askKey}`)!];
  if (reg.status === 'confirmed') findings.push({ severity: 'info', topic: 'issuer', text: `Registry: ${reg.note}.`, evidence: regEv });
  else findings.push({ severity: 'uncertain', topic: 'issuer', text: `The issuer entity (${a.registryAsk.company}, ${a.registryAsk.jurisdiction}) is not confirmed by the registry answer: ${reg.note}. Obtain a certificate of good standing.`, evidence: regEv });
  const w = tg(`watch-${a.symbol}`);
  const wText = w?.ok ? [w.fields?.answer, w.fields?.brief, ...(Array.isArray(w.fields?.filings) ? (w.fields!.filings as unknown[]) : [])].filter((x) => typeof x === 'string').join(' ') : null;
  const hits = watchHits(wText);
  if (hits.length) findings.push({ severity: 'watch', topic: 'status', text: `Telegraph ${a.watchAsk.intent === 'NEWS_SEARCH_GENERAL' ? 'news' : 'filings'} mention: ${hits.join(', ')}. Read: "${(wText ?? '').slice(0, 220)}"`, evidence: [tIds.get(`watch-${a.symbol}`)!] });

  // Termination
  const terminationDays = a.termination ? daysUntil(today, a.termination.date) : null;
  if (a.termination) findings.push({ severity: 'act', topic: 'status', text: `The issuer terminates ${a.symbol} on ${a.termination.date} (${terminationDays} days after this memo); ${fmtUsd(f.supplyWhole)} tokens are still outstanding on Ethereum at block ${pin.number}.`, evidence: [cid('total supply'), ...disclosures.filter((d) => d.url === a.termination!.url).map((d) => d.id)] });

  // Activity
  findings.push({ severity: 'info', topic: 'activity', text: `Blocks ${act.fromBlock}-${act.toBlock} (7 days): ${act.mints} mints (${fmtUsd(act.mintedWhole)}), ${act.burns} burns (${fmtUsd(act.burnedWhole)}), ${act.transfers} transfers (${fmtUsd(act.movedWhole)}) among ${act.counterparties} addresses.`, evidence: [`${a.symbol}-C-logs`] });
  const issued = f.controls.find((c) => c.label === 'cumulative issued');
  if (issued && issued.read.value !== null && f.supplyWhole !== null) {
    const iw = wholeUnits(BigInt(String(issued.read.value)), a.decimals);
    findings.push({ severity: 'info', topic: 'supply', text: `${fmtUsd(iw)} tokens issued on Ethereum to date, ${fmtUsd(f.supplyWhole)} outstanding: ${((1 - f.supplyWhole / iw) * 100).toFixed(1)}% of all issuance has been redeemed.`, evidence: [issued.read.id, cid('total supply')] });
  }

  const decision = decide({ paused: paused === true ? true : paused === false ? false : null, terminationDays, findings, mark });

  const telegraphInputs = keys.map((k) => {
    const b = tg(k)!;
    return { id: tIds.get(k)!, key: k, intent: b.intent, params: b.params, ok: b.ok, minerId: b.minerId, servedRank: b.servedRank, receipt: b.receipt, signal: b.signal, costUsd: b.costUsd, fields: b.fields, error: b.error, sharedWith: k.startsWith('registry-') ? TOKENISED_ASSETS.filter((x) => `registry-${x.registryAsk.askKey}` === k && x.symbol !== a.symbol).map((x) => x.symbol) : [] };
  });
  const memo = {
    version: 'truvian-tokenised-memo/1' as const,
    kind: 'Evidence-backed mark and bilateral diligence decision (Telegraph Mission 03; Ethereum use case #52)',
    asset: { symbol: a.symbol, name: f.name, address: a.address, chain: 'Ethereum (1)', addressSource: a.addressSource, issuer: a.issuer },
    asOf: { block: pin.number, blockHash: pin.hash, blockTime: pin.timestamp, tag: pin.tag },
    preparedAt: new Date().toISOString(),
    mark: { ...mark, navUpdatedAt: f.nav.updatedAt, currency: 'USD' },
    decision: decision.decision,
    conditions: decision.conditions,
    findings,
    investigations: a.offChain,
    onChain: {
      supplyRaw: f.supplyRaw, supplyWhole: f.supplyWhole, decimals: f.decimals, implementation: f.implementation, proxyAdmin: f.proxyAdmin,
      holderCountOnChain: f.holderCount, controls: f.controls.map((c) => ({ label: c.label, meaning: c.meaning, value: c.read.value, readId: c.read.id, profile: c.profile })),
      holderProbe: { address: holder.address, balanceWhole: holder.balanceWhole, note: holder.note, simulation: sim ?? null, recipient: PROBE_RECIPIENT },
      activity7d: act,
    },
    reconciliation: { supply: supplyAg, holders: { answered: holdersAnswered, chain: f.holderCount, status: holdersStatus }, balance: balAg, registry: reg },
    inputs: {
      chain: [...r.reads, { id: `${a.symbol}-C-logs`, what: 'Transfer events (eth_getLogs) of the token', contract: a.address, call: `getLogs Transfer ${act.fromBlock}-${act.toBlock}`, block: pin.number, value: { mints: act.mints, burns: act.burns, transfers: act.transfers }, source: act.source, error: act.error }],
      disclosures,
      telegraph: telegraphInputs,
    },
    cost: {
      telegraphUsd: Number(telegraphInputs.filter((t) => !t.sharedWith.length || TOKENISED_ASSETS.find((x) => `registry-${x.registryAsk.askKey}` === t.key)!.symbol === a.symbol).reduce((s, t) => s + (t.costUsd ?? 0), 0).toFixed(6)),
      telegraphAsks: telegraphInputs.length,
      chainReads: r.reads.length + 1,
      chainCostUsd: 0,
      note: 'Chain reads are free (public endpoints). A registry answer shared by two assets is costed to the first.',
    },
    reconstruct: `Re-run every chain input at block ${pin.number} (hash ${pin.hash}) on any Ethereum archive node: the values must match. Re-fetch each disclosure URL and compare its sha256 (pages change; the quote and read date stand). Fetch each Telegraph signal URL and match its receipt in the escrow account.`,
  };
  const signed = await signAnyMemo(memo);
  writeFileSync(join(dir, 'memos', `${a.symbol}.json`), JSON.stringify({ memo, ...signed }, null, 2));
  memos.push({ symbol: a.symbol, memo, sha256: signed.sha256, signature: signed.signature, signer: signed.signer, decision: decision.decision, markUsd: mark.markUsd, findings });
  log(`  memo ${a.symbol}: ${decision.decision}, mark $${fmtUsd(mark.markUsd)}, ${findings.filter((x) => x.severity !== 'info').length} findings`);
}

const escrowAfter = dry ? null : await escrowLedger();
const report = {
  version: 'truvian-tokenised/1' as const,
  useCase: 'Ethereum #52 Institutional Tokenised Asset Intelligence; Telegraph Mission 03 (institutional markets)',
  startedAt, finishedAt: new Date().toISOString(), dryRun: dry, pin,
  honesty: 'Assets, contracts, chain reads (at the pinned block), Telegraph answers and issuer pages are real and read on this run. Quotes were read from the issuers\' pages on ' + DISCLOSURES_READ_ON + ' and re-fetched on this run. Decisions apply the desk\'s rules for an eligible institution; they are not investment advice and do not replace the issuer\'s onboarding.',
  memos: memos.map((m) => ({ symbol: m.symbol, decision: m.decision, markUsd: m.markUsd, sha256: m.sha256, signer: m.signer, file: `memos/${m.symbol}.json` })),
  telegraph: [...answers.values()],
  cost: {
    telegraphUsd: buyer.spentUsd(), asks: buyer.bought.length, answered: buyer.bought.filter((b) => b.ok).length, budgetUsd: budget,
    escrowSpentBefore: escrowBefore?.spentUsd ?? null, escrowSpentAfter: escrowAfter?.spentUsd ?? null, escrowAccount: escrowAfter?.url ?? null,
  },
  logScan: { fromBlock: (toBlock - windowBlocks + 1n).toString(), toBlock: pin.number, chunks: scan.chunks, source: scan.source, error: scan.error },
};
const signed = await signAnyMemo(report);
writeFileSync(join(dir, 'report.json'), JSON.stringify({ report, ...signed }, null, 2));

// Markdown for people
const sevOrder = { act: 0, watch: 1, uncertain: 2, info: 3 } as const;
const md: string[] = [
  `# Tokenised asset intelligence, ${startedAt}`, '',
  `> ${report.honesty}`, '',
  `Pinned: Ethereum finalized block **${pin.number}** (${pin.timestamp}, hash \`${pin.hash}\`). Report signed by \`${signed.signer ?? 'unsigned'}\`, sha256 \`${signed.sha256}\`. Telegraph: ${report.cost.asks} asks, ${report.cost.answered} answered, $${report.cost.telegraphUsd}.`, '',
  '## Decisions and marks', '',
  '| Asset | Supply on Ethereum | NAV (source) | Mark (USD) | Holder probe: transfer to a fresh address | Decision | Memo sha256 |', '|---|---|---|---|---|---|---|',
  ...memos.map((m) => {
    const mm = m.memo as { mark: { supplyWhole: number | null; navUsd: number | null }; onChain: { holderProbe: { simulation: { wouldSucceed: boolean; revert: string | null } | null } } };
    const a = TOKENISED_ASSETS.find((x) => x.symbol === m.symbol)!;
    const s = mm.onChain.holderProbe.simulation;
    return `| ${m.symbol} | ${fmtUsd(mm.mark.supplyWhole)} | ${mm.mark.navUsd ?? 'n/a'} (${a.nav.kind}) | ${fmtUsd(m.markUsd)} | ${s ? (s.wouldSucceed ? 'goes through' : `reverts: ${String(s.revert).slice(0, 60)}`) : 'not tested'} | **${m.decision}** | \`${m.sha256.slice(0, 12)}…\` |`;
  }),
  '', '## Findings per asset (act, watch, uncertain first)', '',
  ...memos.flatMap((m) => [`### ${m.symbol}`, '', ...[...m.findings].sort((x, y) => sevOrder[x.severity] - sevOrder[y.severity]).map((f) => `- **${f.severity}** (${f.topic}): ${f.text} _[${f.evidence.filter(Boolean).join(', ')}]_`), '']),
  '## Every Telegraph answer bought', '',
  '| Key | Intent | Params | Miner (rank) | Receipt | Signal | Cost | Result |', '|---|---|---|---|---|---|---|---|',
  ...[...answers.values()].map((b) => `| ${b.key} | ${b.intent} | \`${JSON.stringify(b.params).replace(/\|/g, '/')}\` | ${b.minerId ?? '-'}${b.servedRank ? ` (${b.servedRank})` : ''} | ${b.receipt ? `\`${b.receipt.slice(0, 18)}…\`` : '-'} | ${b.signal ? `[signal](${b.signal})` : '-'} | ${b.costUsd ?? '-'} | ${b.ok ? `\`${JSON.stringify(b.fields).slice(0, 160).replace(/\|/g, '/')}\`` : `failed: ${(b.error ?? '').slice(0, 100).replace(/\|/g, '/')}`} |`),
];
writeFileSync(join(dir, 'report.md'), md.join('\n') + '\n');
log(`tokenised: done -> ${dir}; Telegraph $${report.cost.telegraphUsd} (${report.cost.answered}/${report.cost.asks}); escrow ${escrowBefore?.spentUsd ?? '?'} -> ${escrowAfter?.spentUsd ?? '?'}`);
