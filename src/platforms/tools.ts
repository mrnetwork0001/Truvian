/**
 * The tools every platform integration exposes, implemented once over the core
 * (src/platforms/core.ts). Each returns the same envelope:
 *
 *   { ok, tool, summary, result, evidence, spend, network }
 *
 * `evidence` holds a record for every Telegraph answer the call bought (miner,
 * cost, signal hash, escrow receipt); `spend` what the call cost against its cap.
 * Decisions come from fixed rules over the evidence, never from a model.
 */
import { formatUnits, getAddress, isAddress, parseAbi } from 'viem';
import { getClient, type SupportedChain } from '../config/chains.js';
import { recommend } from '../shield/commerce/diligence.js';
import type { Finding, Purchase, PurchaseKey } from '../shield/preflight.js';
import { registryJudge, sanctionsJudge } from '../shield/settlement.js';
import { anchorBlock, parseChain, readTokenFacts, TokenFactsError } from '../shield/tokenFacts.js';
import { checkTxAnswer, decide, type SettlementAgreement } from '../settlementIntel/records.js';
import { readTxEvidence } from '../settlementIntel/evidence.js';
import { Desk, NETWORK_NOTE, ToolInputError, checkIntentName, type AskResult, type Evidence } from './core.js';
import {
  judgeClaim, judgeSupplyTelegraphOnly, marketCapUsd, normalizeTokenClaims, supplyAgreement, tokenFlags, tokenRating,
  type ChainView, type TelegraphView, type WalletShare,
} from './tokenIntel.js';

export interface ToolEnvelope {
  ok: boolean;
  tool: string;
  summary: string;
  result: Record<string, unknown>;
  evidence: Evidence[];
  spend: { callUsd: number; sessionSpentUsd: number; sessionCapUsd: number; remainingUsd: number; refusals: string[] };
  network: string;
}

export type ToolName = 'list_intents' | 'ask_intent' | 'second_opinion' | 'verify_claim' | 'counterparty_check' | 'payment_check' | 'token_intel';
export type ToolHandler = (args: Record<string, unknown>) => Promise<ToolEnvelope>;

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const num = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};
const bool = (v: unknown, dflt: boolean): boolean => (v === undefined || v === null || v === '' ? dflt : v === true || v === 'true');

function maxUsdOf(args: Record<string, unknown>): number | undefined {
  if (args.max_usd === undefined || args.max_usd === null || args.max_usd === '') return undefined;
  const n = num(args.max_usd);
  if (n === null || n <= 0 || n > 10) throw new ToolInputError('max_usd must be a positive amount in USD, e.g. 0.05');
  return n;
}

/** Params as an object, or as JSON text (`params_json`, for platforms whose plugin forms take no free-form objects). */
export function paramsOf(args: Record<string, unknown>): Record<string, unknown> {
  let p: unknown = args.params;
  if ((p === undefined || p === null || p === '') && typeof args.params_json === 'string') {
    try { p = JSON.parse(args.params_json); } catch { throw new ToolInputError('params_json must be a JSON object, e.g. {"symbol":"ETH"}'); }
  }
  if (typeof p === 'string') {
    try { p = JSON.parse(p); } catch { throw new ToolInputError('params must be an object, e.g. {"symbol":"ETH"}'); }
  }
  if (!p || typeof p !== 'object' || Array.isArray(p)) throw new ToolInputError('params (or params_json) must be an object of the intent\'s request params, e.g. {"symbol":"ETH"}');
  return p as Record<string, unknown>;
}

/** An AskResult as a Purchase, so Shield's own judges (settlement.ts) apply unchanged. */
export function asPurchase(key: PurchaseKey, intent: string, params: Record<string, unknown>, a: AskResult): Purchase {
  const used = a.evidence.find((e) => e.id === a.used) ?? a.evidence[a.evidence.length - 1];
  const p: Purchase = {
    key, intent, params, ok: a.ok, fields: a.ok ? a.fields : null, fieldStatus: {},
    costUsd: a.evidence.reduce((s, e) => s + e.costUsd, 0), latencyMs: a.evidence.reduce((s, e) => s + e.latencyMs, 0),
    reused: false, boughtAt: used?.at ?? new Date().toISOString(),
  };
  if (used?.minerId) p.minerId = used.minerId;
  if (used?.minerName) p.minerName = used.minerName;
  if (used?.signalHash) p.signalHash = used.signalHash;
  if (a.error) p.error = a.error;
  return p;
}

/** Which answer a fact rests on: the evidence id, miner and signal, for a summary line. */
const cite = (a: AskResult): string => {
  const e = a.evidence.find((x) => x.id === a.used);
  return e ? `[${e.id}: ${e.minerName ?? e.minerId ?? 'miner'}${e.signalHash ? `, signal ${e.signalHash.slice(0, 10)}…` : ''}]` : '[no answer]';
};

const FACT_CHECK = 'FACT_CHECK_GENERAL';
const SUPPORTED = new Set(['True', 'Mostly True']);
const CONTRADICTED = new Set(['False', 'Mostly False', 'Misleading']);
export type ClaimStatus = 'SUPPORTED' | 'CONTRADICTED' | 'DISPUTED' | 'UNVERIFIED';
export function claimStatus(verdicts: string[]): ClaimStatus {
  const s = verdicts.filter((v) => SUPPORTED.has(v)).length;
  const c = verdicts.filter((v) => CONTRADICTED.has(v)).length;
  if (s && c) return 'DISPUTED';
  if (verdicts.includes('Mixed')) return 'DISPUTED';
  if (c) return 'CONTRADICTED';
  if (s) return 'SUPPORTED';
  return 'UNVERIFIED';
}

/**
 * An answer that names another token is no evidence about this one (on 1 Dec a
 * holder-count miner answered a SAND question with USDC's holders). Pure.
 */
export function aboutToken(f: Record<string, unknown>, address: string, symbol: string | null): string | null {
  const t = typeof f.token === 'string' ? f.token.trim() : '';
  if (/^0x[0-9a-fA-F]{40}$/.test(t) && t.toLowerCase() !== address.toLowerCase()) return `the answer is about ${t}${typeof f.token_symbol === 'string' ? ` (${f.token_symbol})` : ''}, not ${address}`;
  const s = typeof f.token_symbol === 'string' ? f.token_symbol.trim() : '';
  if (!t && s && symbol && s.toUpperCase() !== symbol.toUpperCase()) return `the answer is about ${s}, not ${symbol}`;
  return null;
}

const ERC20_BALANCE =parseAbi(['function balanceOf(address) view returns (uint256)']);
const PAY_CHAINS = ['ethereum', 'base', 'optimism', 'arbitrum'] as const;

export function createTools(desk: Desk): Record<ToolName, ToolHandler> {
  const g = desk.guard;
  const wrap = (tool: ToolName, run: (args: Record<string, unknown>) => Promise<{ ok: boolean; summary: string; result: Record<string, unknown> }>): ToolHandler => async (args) => {
    const from = g.evidence.length;
    const refusedFrom = g.refusals.length;
    const spentBefore = g.spentUsd;
    const out = await run(args ?? {});
    return {
      ok: out.ok, tool, summary: out.summary, result: out.result,
      evidence: g.evidence.slice(from),
      spend: {
        callUsd: Number((g.spentUsd - spentBefore).toFixed(6)), sessionSpentUsd: g.spentUsd, sessionCapUsd: g.policy.capUsd, remainingUsd: g.remainingUsd,
        refusals: g.refusals.slice(refusedFrom).map((r) => r.reason),
      },
      network: NETWORK_NOTE,
    };
  };

  return {
    list_intents: wrap('list_intents', async (args) => {
      const intent = str(args.intent);
      if (intent) {
        const d = await desk.port.intent(intent);
        if (!d) return { ok: false, summary: `no intent named ${intent}`, result: {} };
        return { ok: true, summary: `${d.intent}: ${d.params.length} params, scored field ${d.fields.find((f) => f.scored)?.name ?? 'none'}, ${d.miners} miners`, result: { ...d } };
      }
      const words = str(args.search).toLowerCase().split(/\s+/).filter(Boolean);
      const all = await desk.port.intents();
      const hits = all.filter((i) => words.every((w) => `${i.intent} ${i.about}`.toLowerCase().includes(w)));
      return { ok: true, summary: `${hits.length} of ${all.length} live intents${words.length ? ` match "${words.join(' ')}"` : ''}`, result: { count: hits.length, intents: hits.slice(0, 60) } };
    }),

    ask_intent: wrap('ask_intent', async (args) => {
      const intent = str(args.intent);
      checkIntentName(intent);
      const params = paramsOf(args);
      const opts: Parameters<Desk['ask']>[3] = { recover: bool(args.recover, true) };
      const maxUsd = maxUsdOf(args);
      if (maxUsd !== undefined) opts.maxUsd = maxUsd;
      if (str(args.miner)) opts.pin = str(args.miner);
      if (str(args.question)) opts.question = str(args.question).slice(0, 500);
      const a = await desk.ask('ask_intent', intent, params, opts);
      const summary = a.ok
        ? `${intent} answered ${cite(a)}${a.recovery ? ` after recovery (${a.recovery.detail})` : ''}: ${JSON.stringify(a.fields).slice(0, 240)}`
        : `${intent}: no usable answer (${a.error})${a.recovery ? `; recovery ${a.recovery.outcome}: ${a.recovery.detail}` : ''}`;
      return { ok: a.ok, summary, result: { intent, params, answer: a.fields, usedEvidence: a.used, recovery: a.recovery, refused: a.refused, error: a.error } };
    }),

    second_opinion: wrap('second_opinion', async (args) => {
      const intent = str(args.intent);
      checkIntentName(intent);
      const params = paramsOf(args);
      const exclude = Array.isArray(args.exclude_miners) ? args.exclude_miners.map(String) : str(args.exclude_miners) ? str(args.exclude_miners).split(',').map((s) => s.trim()) : [];
      const a = await desk.secondOpinion('second_opinion', intent, params, exclude, maxUsdOf(args));
      return { ok: a.ok, summary: a.ok ? `${intent} second opinion ${cite(a)}: ${JSON.stringify(a.fields).slice(0, 240)}` : `${intent}: no second opinion (${a.error})`, result: { intent, params, answer: a.fields, usedEvidence: a.used, refused: a.refused, error: a.error } };
    }),

    verify_claim: wrap('verify_claim', async (args) => {
      const claim = str(args.claim);
      if (claim.length < 8 || claim.length > 600) throw new ToolInputError('claim must be one factual statement, 8 to 600 characters');
      const maxUsd = maxUsdOf(args);
      const twoSources = bool(args.two_sources, false);
      const opts: Parameters<Desk['ask']>[3] = {
        question: `Fact-check this claim: ${claim}`,
        recover: bool(args.recover, true),
        // "Unverified" settles nothing: worth one answer from another miner
        accept: (f) => (typeof f.verdict === 'string' && f.verdict !== 'Unverified' ? null : `verdict ${JSON.stringify(f.verdict ?? null)} settles nothing`),
      };
      if (maxUsd !== undefined) opts.maxUsd = maxUsd;
      const first = await desk.ask('verify_claim', FACT_CHECK, { claim }, opts);
      const answers = [first];
      if (twoSources && first.ok && !(desk.recoverBy !== undefined && Date.now() > desk.recoverBy)) {
        const used = first.evidence.find((e) => e.id === first.used);
        answers.push(await desk.secondOpinion('verify_claim', FACT_CHECK, { claim }, used?.minerId ? [used.minerId] : [], maxUsd));
      }
      const verdicts = answers.flatMap((a) => a.evidence.map((e) => (e.ok && e.fields && typeof e.fields.verdict === 'string' ? e.fields.verdict : null))).filter((v): v is string => v !== null);
      const status = claimStatus(verdicts);
      const best = answers.find((a) => a.ok) ?? first;
      const f = best.fields ?? {};
      return {
        ok: verdicts.length > 0, summary: `${status}: "${claim.slice(0, 120)}" (verdicts ${verdicts.join(', ') || 'none'}) ${cite(best)}`,
        result: { claim, status, verdicts, reasoning: typeof f.reasoning === 'string' ? f.reasoning.slice(0, 800) : null, sources: Array.isArray(f.sources) ? f.sources.slice(0, 8) : [], recovery: first.recovery, rule: 'SUPPORTED: True or Mostly True; CONTRADICTED: False, Mostly False or Misleading; DISPUTED: Mixed, or sources disagree; UNVERIFIED: no answer settles it' },
      };
    }),

    counterparty_check: wrap('counterparty_check', async (args) => {
      const name = str(args.name);
      const jurisdiction = str(args.jurisdiction);
      if (name.length < 2 || name.length > 160) throw new ToolInputError('name must be the counterparty\'s legal name');
      if (jurisdiction.length < 2 || jurisdiction.length > 60) throw new ToolInputError('jurisdiction must name the country (or state) of registration');
      const maxUsd = maxUsdOf(args);
      const o = maxUsd === undefined ? {} : { maxUsd };
      const [s, r] = await Promise.all([
        desk.ask('counterparty_check', 'SANCTIONS_SCREENING_MATCH_GENERAL', { name }, { ...o, question: `Is "${name}" on a sanctions list?` }),
        desk.ask('counterparty_check', 'CORPORATE_REGISTRY_LOOKUP_GENERAL', { company: name, jurisdiction }, { ...o, question: `Registry record of ${name} in ${jurisdiction}` }),
      ]);
      const findings: Finding[] = [
        ...sanctionsJudge(asPurchase('sanctions', s.intent, { name }, s), name),
        ...registryJudge(asPurchase('registry', r.intent, { company: name, jurisdiction }, r), name, jurisdiction),
      ];
      const rec = recommend(findings);
      return {
        ok: s.ok || r.ok,
        summary: `${name} (${jurisdiction}): ${rec.recommendation}. ${findings.map((x) => `${x.severity.toUpperCase()} ${x.title}`).join('; ')}`,
        result: {
          name, jurisdiction, recommendation: rec.recommendation, rule: rec.rule,
          findings: findings.map((x) => ({ rule: x.rule, severity: x.severity, title: x.title, detail: x.detail })),
          sanctions: { answer: s.fields, usedEvidence: s.used, recovery: s.recovery, error: s.error },
          registry: { answer: r.fields, usedEvidence: r.used, recovery: r.recovery, error: r.error },
        },
      };
    }),

    payment_check: wrap('payment_check', async (args) => {
      const chain = str(args.chain).toLowerCase() as (typeof PAY_CHAINS)[number];
      if (!PAY_CHAINS.includes(chain)) throw new ToolInputError(`chain must be one of ${PAY_CHAINS.join(', ')} (USDC payments)`);
      const tx = str(args.tx_hash);
      if (!/^0x[0-9a-fA-F]{64}$/.test(tx)) throw new ToolInputError('tx_hash must be 0x followed by 64 hexadecimal characters');
      const payee = str(args.payee);
      if (!isAddress(payee, { strict: false })) throw new ToolInputError('payee must be the address that should have been paid');
      const minUsdc = str(args.min_usdc).replace(/,/g, '');
      if (!/^\d+(\.\d{1,6})?$/.test(minUsdc)) throw new ToolInputError('min_usdc must be the agreed USDC amount, e.g. 15 or 3007.588864');
      const agreement: SettlementAgreement = { id: 'payment_check', label: 'caller-supplied terms', chain, txHash: tx as `0x${string}`, payee: getAddress(payee), minUsdc, why: 'payment_check' };
      if (str(args.deadline)) agreement.deadline = str(args.deadline);
      const maxUsd = maxUsdOf(args);
      const [ev, tg] = await Promise.all([
        readTxEvidence(chain, agreement.txHash),
        desk.ask('payment_check', 'ONCHAIN_TX_LOOKUP_GENERAL', { tx_hash: tx, chain }, { ...(maxUsd === undefined ? {} : { maxUsd }), question: `Status of ${tx} on ${chain}` }),
      ]);
      const check = tg.ok ? checkTxAnswer(ev, tg.fields) : null;
      const d = decide(agreement, ev, check);
      const { receipt: _receipt, ...chainEvidence } = ev;
      return {
        ok: true,
        summary: `${d.verdict.toUpperCase()}: ${d.reasons[0] ?? ''}${check ? ` Telegraph ${cite(tg)}: ${check.note}.` : ` Telegraph: ${tg.error ?? 'no answer'}.`}`,
        result: {
          verdict: d.verdict, reasons: d.reasons, paidUsdc: (Number(d.paidRaw) / 1e6).toString(), agreed: { chain, payee: agreement.payee, minUsdc, deadline: agreement.deadline ?? null },
          chain: chainEvidence, telegraphCheck: check, telegraph: { answer: tg.fields, usedEvidence: tg.used, recovery: tg.recovery, error: tg.error },
          rule: 'the chain decides (receipt archives, USDC Transfer logs, finality); Telegraph\'s transaction lookup is a recorded second opinion',
        },
      };
    }),

    token_intel: wrap('token_intel', async (args) => {
      let chain: SupportedChain;
      try { chain = parseChain(args.chain ?? 'ethereum'); } catch (err) { throw new ToolInputError((err as Error).message); }
      const token = str(args.token);
      if (!isAddress(token, { strict: false })) throw new ToolInputError('token must be the token contract address (0x...)');
      let claims;
      try { claims = normalizeTokenClaims(args.claims); } catch (err) { throw new ToolInputError((err as Error).message); }
      const wallets = Array.isArray(args.wallets) ? args.wallets.map(String) : str(args.wallets) ? str(args.wallets).split(',').map((s) => s.trim()) : [];
      if (wallets.length > 5 || wallets.some((w) => !isAddress(w, { strict: false }))) throw new ToolInputError('wallets must be at most 5 addresses');
      const pool = str(args.pool);
      const includeNews = bool(args.include_news, false);
      const maxUsd = maxUsdOf(args);
      const o = maxUsd === undefined ? {} : { maxUsd };

      let facts;
      try {
        const at = await anchorBlock(chain);
        facts = await readTokenFacts(chain, getAddress(token), at);
      } catch (err) {
        if (err instanceof TokenFactsError) return { ok: false, summary: `chain read failed: ${err.message}`, result: { error: err.message } };
        throw err;
      }
      const cv: ChainView = {
        isToken: facts.isContract && facts.decimals !== null && facts.totalSupply !== null,
        symbol: facts.symbol, name: facts.name, decimals: facts.decimals, totalSupply: facts.totalSupply,
        upgradeable: facts.proxy !== null, owner: facts.owner, block: facts.block,
      };
      const chainOut = { chain, address: facts.address, block: facts.block, blockTime: facts.blockTime, symbol: facts.symbol, name: facts.name, decimals: facts.decimals, totalSupply: facts.totalSupply, upgradeable: cv.upgradeable, proxy: facts.proxy, owner: facts.owner, source: `${facts.chainLabel} JSON-RPC (Truvian chain registry, not Telegraph)` };
      if (!cv.isToken) {
        const flags = tokenFlags(cv, { supply: null, holders: null, priceUsd: null, liquidityUsd: null }, []);
        return { ok: true, summary: `NOT_A_TOKEN: ${facts.address} on ${chain} holds no ERC-20 contract at block ${facts.block}; nothing was bought`, result: { rating: 'NOT_A_TOKEN', chain: chainOut, flags, claims: claims.map((c) => judgeClaim(c, cv, { supply: null, holders: null, priceUsd: null, liquidityUsd: null })) } };
      }
      const label = facts.chainLabel;
      const name = facts.name ?? facts.symbol ?? 'token';
      const asks: Array<Promise<AskResult> | null> = [
        desk.ask('token_intel', 'TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL', { token: `${name} (${facts.address}) on ${label}` }, { ...o, question: `What is the current total supply of ${name} (${facts.address}) on ${label}, in whole tokens?` }),
        desk.ask('token_intel', 'TOKEN_HOLDER_COUNT_GENERAL', { token: facts.address, chain }, { ...o, question: `How many addresses hold ${name} (${facts.address}) on ${label}?`, accept: (f) => aboutToken(f, facts.address, facts.symbol) }),
        facts.symbol ? desk.ask('token_intel', 'CRYPTO_PRICE_USD', { symbol: facts.symbol }, { ...o, question: `Price of ${facts.symbol} in USD` }) : null,
        pool ? desk.ask('token_intel', 'LIQUIDITY_DEPTH_VERIFY_GENERAL', { pool, chain }, { ...o, question: `Liquidity in USD of the DEX pool ${pool} on ${label}` }) : null,
        includeNews ? desk.ask('token_intel', 'NEWS_SEARCH_GENERAL', { query: `${name} (${facts.symbol ?? ''}) token` }, { ...o, question: `Latest news on ${name} (${facts.symbol ?? ''})` }) : null,
      ];
      const [supply, holders, price, liquidity, news] = await Promise.all(asks.map((p) => p ?? Promise.resolve(null)));
      const field = (a: AskResult | null, k: string) => (a?.ok && a.fields ? num(a.fields[k]) : null);
      const tg: TelegraphView = { supply: field(supply ?? null, 'total_supply'), holders: field(holders ?? null, 'holders_count'), priceUsd: field(price ?? null, 'price_usd'), liquidityUsd: field(liquidity ?? null, 'liquidity_usd') };

      const shares: WalletShare[] = await Promise.all(wallets.map(async (w): Promise<WalletShare> => {
        try {
          const raw = await getClient(chain).readContract({ address: facts.address, abi: ERC20_BALANCE, functionName: 'balanceOf', args: [getAddress(w)], blockNumber: BigInt(facts.block) });
          const supplyRaw = BigInt(facts.totalSupplyRaw ?? '0');
          const whole = formatUnits(raw, facts.decimals ?? 0);
          return { address: getAddress(w), whole, pctOfSupply: supplyRaw > 0n ? Number((raw * 1_000_000n) / supplyRaw) / 10_000 : null };
        } catch (err) {
          return { address: w, whole: null, pctOfSupply: null, error: err instanceof Error ? err.message.slice(0, 120) : String(err) };
        }
      }));
      const flags = tokenFlags(cv, tg, shares);
      const rating = tokenRating(cv, flags);
      const mcap = marketCapUsd(cv, tg);
      const supplyCheck = supplyAgreement(cv, tg);
      const judged = claims.map((c) => ({ ...judgeClaim(c, cv, tg), telegraphOnly: judgeSupplyTelegraphOnly(c, tg) }));
      const n = news?.ok && news.fields ? news.fields : null;
      const ref = (a: AskResult | null | undefined) => (a ? { answer: a.fields, usedEvidence: a.used, recovery: a.recovery, error: a.error } : null);
      return {
        ok: true,
        summary: `${facts.symbol ?? name} on ${chain}: ${rating}. Supply ${facts.totalSupply} (chain, block ${facts.block}; ${supplyCheck.text}); holders ${tg.holders ?? 'unknown'}${holders ? ` ${cite(holders)}` : ''}; price ${tg.priceUsd === null ? 'unknown' : `$${tg.priceUsd}`}${mcap === null ? '' : `, market cap about $${Math.round(mcap).toLocaleString('en-US')}`}${flags.length ? `. Flags: ${flags.map((f) => f.key).join(', ')}` : ''}`,
        result: {
          rating, chain: chainOut,
          telegraph: { totalSupply: ref(supply), holders: ref(holders), price: ref(price), liquidity: ref(liquidity), news: ref(news) },
          supplyCheck, marketCapUsd: mcap === null ? null : Math.round(mcap), holdersCount: tg.holders, priceUsd: tg.priceUsd, liquidityUsd: tg.liquidityUsd,
          walletShares: shares, flags, claims: judged,
          news: n ? { brief: n.brief ?? null, answer: typeof n.answer === 'string' ? n.answer.slice(0, 600) : null, sources: Array.isArray(n.sources) ? n.sources.slice(0, 6) : [] } : null,
          rule: 'chain decides supply, decimals, upgradeability, owner and named-wallet balances; Telegraph supplies holders, price, liquidity and news and is cross-checked on supply; RISK if any risk flag, WATCH if any watch flag, else CLEAR',
        },
      };
    }),
  };
}
