/**
 * Miners known to misbehave on the consumer intents, and why. A known issue
 * never makes an answer "true" or "false" by itself: it stops the widget and
 * the shopper from showing a confident verdict that rests on that miner alone.
 *
 * Each entry cites a public report (telegraphprotocol/bounties issues) or a
 * run of ours, with its date. Catalog ids as GET /api/miners lists them.
 */
export interface KnownIssue {
  minerId: string;
  slug: string;
  intent: string;
  issue: string;
  source: string;
  reportedOn: string;
  /** What the operator said since, if anything */
  status?: string;
}

export const KNOWN_ISSUES: KnownIssue[] = [
  {
    minerId: '20260828', slug: 'a1-preflight', intent: 'LIVE_SHELF_PRICE_GENERAL',
    issue: 'priced the 1GB variant (GBP 43.20) for an 8GB Raspberry Pi 5 variant URL; the answer did not say which variant it priced',
    source: 'https://github.com/telegraphprotocol/bounties/issues/239', reportedOn: '2026-11-26',
    status: 'a reply on the issue (29 Nov) says Shopify variant links are now priced per variant and the answer carries variant_id and sku; not independently re-checked by that report',
  },
  {
    minerId: '302', slug: 'chainsight-oracle', intent: 'SKU_IN_STOCK_GENERAL',
    issue: 'different stock answers to identical asks seconds apart; said in stock for a sold-out variant in 5 of 7 answers',
    source: 'https://github.com/telegraphprotocol/bounties/issues/240', reportedOn: '2026-11-26',
    status: 'reproduced by Truvian on 1 Dec 2026: in_stock false for the 8GB Raspberry Pi 5 at The Pi Hut, twice, while the store feed said available (shopper/runs/2026-12-01T18-05-14-959Z.json, 2026-12-01T18-08-20-204Z.json)',
  },
  {
    minerId: '5001', slug: 'url-sentinel', intent: 'URL_SCAN_VERDICT',
    issue: 'answered safe: true for a phishing URL listed in the OpenPhish community feed at that moment (and safe: true for every URL in the run)',
    source: 'consumer-check/runs/2026-12-01T18-11-19-850Z.json (Truvian run)', reportedOn: '2026-12-01',
  },
  {
    minerId: '79448', slug: 'zk-wxrecord', intent: 'WEATHER_FORECAST_VERIFY_GENERAL',
    issue: 'failed after payment for a place outside its station coverage (no GHCN station within 50 km)',
    source: 'https://github.com/telegraphprotocol/bounties/issues/241', reportedOn: '2026-11-27',
  },
  {
    minerId: '78131', slug: 'zk-wxobs', intent: 'WEATHER_FORECAST_VERIFY_GENERAL',
    issue: 'failed after payment ("could not be retrieved at this time") for an Indian village',
    source: 'https://github.com/telegraphprotocol/bounties/issues/241', reportedOn: '2026-11-27',
  },
  {
    minerId: '731004', slug: 'counterproof-weather-verify', intent: 'WEATHER_FORECAST_VERIFY_GENERAL',
    issue: 'failed after payment with UNKNOWN_PLACE for a named Indian village',
    source: 'https://github.com/telegraphprotocol/bounties/issues/241', reportedOn: '2026-11-27',
  },
];

/** The known issue for this miner on this intent, or null. Pure. */
/** YAML id -> registration id, read from the node's catalog on 2 Dec 2026. */
const REGISTRATION_ID: Record<string, string> = { '20260828': '6255', '302': '6204', '5001': '121', '79448': '5213', '78131': '4929', '731004': '5299' };

export function knownIssue(minerId: string | null | undefined, intent: string, list: KnownIssue[] = KNOWN_ISSUES): KnownIssue | null {
  if (!minerId) return null;
  // Since 2 Dec 2026 the node names a miner by its registration id; the entries above carry the YAML ids they were recorded under.
  const id = String(minerId);
  return list.find((k) => (k.minerId === id || REGISTRATION_ID[k.minerId] === id) && k.intent === intent) ?? null;
}
