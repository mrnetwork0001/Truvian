/**
 * #47 Validator Reliability & Incident Intelligence: the incident catalog,
 * the diagnosis rules and the scoring. No network here.
 *
 * Each incident is a real, dated event with a public write-up, so what
 * actually happened is known and cited: the ground truth a diagnosis is
 * scored against. Two control windows (no incident known) test false alarms.
 * Every window is reproduced from beacon data by src/scripts/validator-incidents.ts.
 */

export type Scope = 'network' | 'operator' | 'none';
export type Kind = 'client-bug' | 'infrastructure' | 'operator-change' | 'slashing' | 'none';

export interface Source { url: string; published: string; says: string }

export interface Incident {
  id: string;
  title: string;
  /** UTC window as the write-up gives it */
  from: string;
  to: string;
  /** Lido curated-module operator id, when the incident is one operator's */
  operatorId: number | null;
  operatorName: string | null;
  truth: {
    scope: Scope;
    kind: Kind;
    /** Client software at the root of it, when there is one (any of these names counts) */
    clients: string[];
    rootCause: string;
    reportedLossEth: number | null;
    reportedValidators: number | null;
    reportedOther: string | null;
  };
  sources: Source[];
}

export const INCIDENTS: Incident[] = [
  {
    id: 'fusaka-prysm-2025-12-04', title: 'Prysm resource exhaustion after the Fusaka upgrade',
    from: '2025-12-04T02:49:59Z', to: '2025-12-04T07:18:47Z', operatorId: null, operatorName: null,
    truth: {
      scope: 'network', kind: 'client-bug', clients: ['Prysm'],
      rootCause: 'Prysm beacon nodes regenerated old states to validate attestations from out-of-sync peers (bug from Prysm PR 15965) and exhausted their resources.',
      reportedLossEth: 382, reportedValidators: null, reportedOther: 'epochs 411439-411480 (42 epochs); 18.5% missed slot rate; participation as low as 75%',
    },
    sources: [
      { url: 'https://prysm.offchainlabs.com/docs/misc/mainnet-postmortems/', published: '2025-12', says: 'Prysm postmortem: epochs 411439 to 411480, 248 blocks missing of 1344 slots (as quoted in coverage; the page answered 404 to our fetch on 2026-12-01)' },
      { url: 'https://cointelegraph.com/news/month-old-ethereum-client-bug-blamed-prysm-outage', published: '2025-12-15', says: '"more than 42 epochs", "18.5% missed slot rate", participation "to 75%", "approximately 382 Ether" of attestation rewards lost; bug from Prysm PR 15965' },
      { url: 'https://notes.ethereum.org/Qcl9AZy6SiWAoTCSwDUTJg', published: 'undated (Post Fusaka issues summary)', says: 'at epoch 411440 the attestation rate declines from ~97% to ~77%; "Prysm nodes were halted due to stale attestations triggering generation of older states"' },
    ],
  },
  {
    id: 'finality-2023-05-12', title: 'Second loss of finality, May 2023',
    from: '2023-05-12T17:20:23Z', to: '2023-05-12T18:24:11Z', operatorId: null, operatorName: null,
    truth: {
      scope: 'network', kind: 'client-bug', clients: ['Prysm', 'Teku'],
      rootCause: 'Prysm and Teku nodes recomputed beacon states to verify valid-but-old attestations, exhausting CPU and caches; finality was lost for about an hour.',
      reportedLossEth: null, reportedValidators: null, reportedOther: 'epochs 200750-200759; lowest participation 30.7%; up to 21 of 32 slots missed per epoch',
    },
    sources: [
      { url: 'https://ethresear.ch/t/cascading-network-effects-on-ethereums-finality/15871', published: '2023-06-13', says: 'F2: epochs 200750-200759, May 12 2023 17:20:23 to 18:24:11 UTC, lowest participation 30.7%, median 15.5 of 32 slots missed; Prysm and Teku; fixes in Prysm 4.0.4 and Teku 23.5.0' },
    ],
  },
  {
    id: 'launchnodes-slashing-2023-10-11', title: 'Launchnodes: 20 Lido validators slashed',
    from: '2023-10-11T15:30:00Z', to: '2023-10-11T16:30:00Z', operatorId: 30, operatorName: 'Launchnodes',
    truth: {
      scope: 'operator', kind: 'slashing', clients: ['Web3Signer'],
      rootCause: 'Infrastructure and Web3Signer configuration issues led to double signing; the operator shut down 2,582 validators and restored them with a slashing database.',
      reportedLossEth: 28.463, reportedValidators: 20, reportedOther: 'slashings first seen 15:53 UTC; 20.04 ETH slashing penalties (12 Oct); 28.463 ETH total penalties and missed rewards (27 Nov update)',
    },
    sources: [
      { url: 'https://research.lido.fi/t/slashing-incident-involving-launchnodes-validators-oct-11-2023/5631', published: '2023-10-11 (updates 2023-10-12, 2023-11-27)', says: '20 validator slashings; 20.04 ETH penalties; actual total penalties and missed rewards 28.463 ETH' },
      { url: 'https://blog.lido.fi/post-mortem-launchnodes-slashing-incident/', published: '2023-10-13', says: 'Lido post mortem: "infrastructure and web3 signer configuration issues"' },
    ],
  },
  {
    id: 'develp-2025-02-14', title: 'Develp: whole fleet offline during a client upgrade',
    from: '2025-02-14T12:15:00Z', to: '2025-02-14T13:38:00Z', operatorId: 33, operatorName: 'Develp GmbH',
    truth: {
      scope: 'operator', kind: 'operator-change', clients: ['Nimbus', 'Web3Signer'],
      rootCause: 'A manual Nimbus update for the gas-limit increase was rolled back by an unrelated merge; Web3Signer loaded keys too slowly, so the beacon node started without validators.',
      reportedLossEth: 1.323, reportedValidators: null, reportedOther: 'all validators offline 12:15-13:38 UTC',
    },
    sources: [{ url: 'https://research.lido.fi/t/post-mortem-develp-fleet-downtime-2025-02-14/9657', published: '2025-02-28', says: '12:15 to 13:38 UTC; Nimbus and Web3Signer; "Reimburse LIDO for missed 1.323 ETH in rewards"' }],
  },
  {
    id: 'staking-facilities-2025-06-08', title: 'Staking Facilities: hypervisor crash',
    from: '2025-06-08T11:15:00Z', to: '2025-06-08T12:05:00Z', operatorId: 0, operatorName: 'Staking Facilities',
    truth: {
      scope: 'operator', kind: 'infrastructure', clients: [],
      rootCause: 'A VMware ESXi hypervisor hosting the Vouch validator client crashed (PSOD), a single point of failure.',
      reportedLossEth: 0.7171, reportedValidators: 3200, reportedOther: '~50 minutes; 3 proposal duties missed',
    },
    sources: [{ url: 'https://research.lido.fi/t/post-mortem-staking-facilities-downtime-2025-06-08/10257', published: '2025-06-27', says: '11:15 to 12:05 UTC, "roughly 3200 validators", 3 missed proposals, total impact 0.7171 ETH (Lido reply)' }],
  },
  {
    id: 'launchnodes-dc-2026-02-14', title: 'Launchnodes: data-centre network outage',
    from: '2026-02-14T20:09:00Z', to: '2026-02-14T23:24:00Z', operatorId: 30, operatorName: 'Launchnodes',
    truth: {
      scope: 'operator', kind: 'infrastructure', clients: [],
      rootCause: 'A Juniper OS bug in the data-centre provider\'s core routers, triggered by a scheduled configuration change, cut connectivity.',
      reportedLossEth: 3.836, reportedValidators: 5572, reportedOther: 'outage ~20:09 to ~23:24 GMT; recovery began 21:50',
    },
    sources: [{ url: 'https://research.lido.fi/t/post-mortem-launchnodes-dc-outage-14-february-2026/11303', published: '2026-03-17', says: '5572 Lido validators; lost rewards "calculated to be 3.836 ETH", reimbursed to the EL rewards vault' }],
  },
  {
    id: 'control-staking-facilities-2025-06-01', title: 'Control: Staking Facilities, one week earlier',
    from: '2025-06-01T11:15:00Z', to: '2025-06-01T12:05:00Z', operatorId: 0, operatorName: 'Staking Facilities',
    truth: { scope: 'none', kind: 'none', clients: [], rootCause: 'No incident reported.', reportedLossEth: null, reportedValidators: null, reportedOther: null },
    sources: [],
  },
  {
    id: 'control-network-2025-11-20', title: 'Control: the network, an ordinary hour',
    from: '2025-11-20T14:00:00Z', to: '2025-11-20T15:00:00Z', operatorId: null, operatorName: null,
    truth: { scope: 'none', kind: 'none', clients: [], rootCause: 'No incident reported.', reportedLossEth: null, reportedValidators: null, reportedOther: null },
    sources: [],
  },
];

/** What the beacon chain shows for a window: the network sample and, for an operator incident, the operator's validators. */
export interface Features {
  epochs: [number, number];
  network: { sample: number; preMissedRate: number; peakMissedRate: number; windowMissedRate: number; windowEffectiveness: number; missedSlots: number; slots: number; preMissedSlotRate: number; maxEpochsSinceFinality: number };
  cohort: null | {
    name: string; validators: number; preMissedRate: number; peakMissedRate: number; windowMissedRate: number; windowEffectiveness: number;
    shareWithMisses: number; elevatedEpochs: number; lostEth: number; slashedInWindow: number; proposalDuties: number; proposalsMissed: number;
  };
}

export interface Diagnosis { scope: Scope; kind: Kind; client: string | null; rootCause: string; confidence?: number }

/**
 * Rules over beacon features only. They can tell a network event from one
 * operator's, an outage from a slashing, and a quiet window from either; they
 * cannot name a client or tell a hardware failure from a botched upgrade.
 */
export function ruleDiagnosis(f: Features): Diagnosis {
  const n = f.network;
  const netSpike = n.peakMissedRate >= Math.max(0.05, 3 * n.preMissedRate) || n.missedSlots / Math.max(1, n.slots) >= Math.max(0.1, 3 * n.preMissedSlotRate) || n.maxEpochsSinceFinality > 3;
  const c = f.cohort;
  if (c && c.slashedInWindow > 0) return { scope: 'operator', kind: 'slashing', client: null, rootCause: `${c.slashedInWindow} of the operator's validators were slashed in the window (double signing).` };
  if (netSpike) return { scope: 'network', kind: 'client-bug', client: null, rootCause: `Network-wide: peak missed-attestation rate ${(n.peakMissedRate * 100).toFixed(1)}% in a random sample, ${n.missedSlots} of ${n.slots} slots missed, up to ${n.maxEpochsSinceFinality} epochs since finality. A client fault is the usual cause; the rules cannot say which client.` };
  if (c && c.peakMissedRate >= Math.max(0.2, 5 * Math.max(n.peakMissedRate, 0.002)) && c.elevatedEpochs >= 2) {
    return { scope: 'operator', kind: 'infrastructure', client: null, rootCause: `Operator-only outage: up to ${(c.peakMissedRate * 100).toFixed(1)}% of its validators missed attestations for ${c.elevatedEpochs} epochs (about ${Math.round(c.elevatedEpochs * 6.4)} min) while the network sample missed at most ${(n.peakMissedRate * 100).toFixed(2)}%.` };
  }
  return { scope: 'none', kind: 'none', client: null, rootCause: 'No anomaly above the thresholds.' };
}

export interface Score { scope: boolean; kind: boolean; client: boolean | null; points: number; max: number }

/** One point each for scope and kind, one for naming a root-cause client when the truth has one. */
export function scoreDiagnosis(d: Diagnosis, inc: Incident): Score {
  const scope = d.scope === inc.truth.scope;
  const kind = d.kind === inc.truth.kind;
  let client: boolean | null = null;
  if (inc.truth.clients.length) {
    const said = `${d.client ?? ''} ${d.rootCause}`.toLowerCase();
    client = inc.truth.clients.some((c) => said.includes(c.toLowerCase()));
  }
  const points = Number(scope) + Number(kind) + (client === null ? 0 : Number(client));
  return { scope, kind, client, points, max: client === null ? 2 : 3 };
}

const SCOPES: Scope[] = ['network', 'operator', 'none'];
const KINDS: Kind[] = ['client-bug', 'infrastructure', 'operator-change', 'slashing', 'none'];

/** Read a model's JSON into a Diagnosis; unknown labels become 'none'. */
export function parseDiagnosis(j: unknown): Diagnosis {
  const o = (j ?? {}) as Record<string, unknown>;
  const scope = SCOPES.includes(o.scope as Scope) ? (o.scope as Scope) : 'none';
  const kind = KINDS.includes(o.kind as Kind) ? (o.kind as Kind) : 'none';
  const client = typeof o.client === 'string' && o.client.trim() && !/^(null|none|unknown|n\/a)$/i.test(o.client.trim()) ? o.client.trim() : null;
  const conf = Number(o.confidence);
  return { scope, kind, client, rootCause: typeof o.rootCause === 'string' ? o.rootCause : '', ...(Number.isFinite(conf) ? { confidence: conf } : {}) };
}

/** The features as the plain text both model methods read (no labels, no write-up). */
export function featuresText(inc: Incident, f: Features): string {
  const n = f.network;
  const lines = [
    `Window: ${inc.from} to ${inc.to} UTC (beacon epochs ${f.epochs[0]}-${f.epochs[1]}), Ethereum mainnet.`,
    `Network (random sample of ${n.sample} active validators): missed-attestation rate before the window ${(n.preMissedRate * 100).toFixed(2)}%, peak epoch in the window ${(n.peakMissedRate * 100).toFixed(2)}%, whole window ${(n.windowMissedRate * 100).toFixed(2)}%; attestation effectiveness ${(n.windowEffectiveness * 100).toFixed(2)}%.`,
    `Blocks: ${n.missedSlots} of ${n.slots} slots in the window had no block (before the window: ${(n.preMissedSlotRate * 100).toFixed(1)}% of slots). Longest distance from the last finalized epoch: ${n.maxEpochsSinceFinality} epochs.`,
  ];
  if (f.cohort) {
    const c = f.cohort;
    lines.push(`Watched validators: ${c.name}, ${c.validators} validators active in the window. Missed-attestation rate before ${(c.preMissedRate * 100).toFixed(2)}%, peak epoch ${(c.peakMissedRate * 100).toFixed(2)}%, whole window ${(c.windowMissedRate * 100).toFixed(2)}%; ${(c.shareWithMisses * 100).toFixed(1)}% of them missed at least one attestation; ${c.elevatedEpochs} epochs elevated; attestation rewards lost vs ideal ${c.lostEth.toFixed(4)} ETH; ${c.slashedInWindow} slashed in the window; ${c.proposalsMissed} of ${c.proposalDuties} proposals missed.`);
  }
  return lines.join('\n');
}
