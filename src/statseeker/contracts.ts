/**
 * Use case #44, service assurance and contract intelligence. SIMULATED carrier
 * service agreements (the carriers "Carrier A" and "Carrier B" are invented),
 * SIMULATED monitoring records in Statseeker event_record / syslog shapes, and
 * nine service-credit claims with known outcomes: valid, invalid, partly valid.
 *
 * Truvian's own SLA and credit engine computes each circuit's monthly
 * availability from the event records, applies the agreement's exclusions
 * (notified maintenance, customer power, customer equipment, late filing) and
 * the credit schedule, and gives its reasons citing the records. No Telegraph
 * miner decides a claim. Pure: no network.
 */
import { ESTATE } from './estate.js';
import { envelope, type Envelope, type EventRecordRow, type SyslogRow } from './telemetry.js';

export interface Contract {
  carrier: 'Carrier A' | 'Carrier B';
  title: string;
  targetPct: number;
  /** [availability floor %, credit % of MRC]: the first band whose floor the availability is below applies */
  schedule: Array<[number, number]>;
  /** Extra credit % when any single qualifying outage exceeds restoreHours */
  restore?: { hours: number; extraPct: number };
  capPct: number;
  maintenanceNoticeHours: number;
  filingDays: number;
  text: string;
}

export const CONTRACTS: Record<'Carrier A' | 'Carrier B', Contract> = {
  'Carrier A': {
    carrier: 'Carrier A', title: 'Dedicated fibre access service schedule (SIMULATED)', targetPct: 99.95,
    schedule: [[99.0, 50], [99.5, 25], [99.9, 10], [99.95, 5]], restore: { hours: 4, extraPct: 10 }, capPct: 50, maintenanceNoticeHours: 72, filingDays: 30,
    text: `SIMULATED SERVICE SCHEDULE - Carrier A dedicated fibre access.
1. Availability target 99.95% per calendar month. Availability = (minutes in month - qualifying outage minutes) / minutes in month x 100.
2. A qualifying outage is a total loss of service on the circuit, measured from the customer's monitoring records, from loss to restoration.
3. Service credits, as a percentage of the circuit's monthly recurring charge (MRC): availability below 99.95% 5%; below 99.9% 10%; below 99.5% 25%; below 99.0% 50%.
4. Time to restore: if a single qualifying outage exceeds 4 hours, an additional 10% of MRC.
5. Total credits in a month are capped at 50% of MRC. Credits are the customer's sole remedy; indirect or consequential losses (lost sales, business interruption) are excluded.
6. Exclusions: (a) scheduled maintenance notified at least 72 hours in advance; (b) outages caused by customer premises equipment, customer configuration, or loss of power at the customer site; (c) force majeure, including declared natural disasters.
7. Claims must be submitted within 30 days after the end of the month in which the outage occurred.`,
  },
  'Carrier B': {
    carrier: 'Carrier B', title: 'Business broadband service schedule (SIMULATED)', targetPct: 99.5,
    schedule: [[98.0, 30], [99.0, 20], [99.5, 10]], capPct: 30, maintenanceNoticeHours: 72, filingDays: 60,
    text: `SIMULATED SERVICE SCHEDULE - Carrier B business broadband.
1. Availability target 99.5% per calendar month, computed as for qualifying outages measured from the customer's monitoring records.
2. Service credits as a percentage of MRC: availability below 99.5% 10%; below 99.0% 20%; below 98.0% 30%. Cap 30% of MRC.
3. Credits are the sole remedy; consequential losses are excluded.
4. Exclusions: scheduled maintenance notified at least 72 hours in advance; customer equipment, configuration or site power; force majeure.
5. Claims must be submitted within 60 days after the end of the month in which the outage occurred.`,
  },
};

export const MRC_USD: Record<string, number> = {
  'CA-ST-103-01': 1200, 'CA-ST-105-01': 1200, 'CA-ST-101-01': 1200, 'CA-ST-104-01': 1200, 'CA-DIST-1-01': 3500, 'CA-DC-1-01': 6000, 'CA-RX-202-01': 800,
  'CB-ST-102-01': 250, 'CB-RX-203-01': 180,
};

export type Outcome = 'valid' | 'invalid' | 'partly_valid';

export interface Claim {
  id: string;
  circuit: string;
  /** YYYY-MM */
  month: string;
  filedAt: string;
  statement: string;
  claimedCreditUsd: number;
  /** SIMULATED monitoring facts for the month */
  record: {
    outages: Array<{ start: string; end: string }>;
    /** CPE (customer router) unreachable: power or equipment at the customer site */
    cpeDown: Array<{ start: string; end: string; why: string }>;
    maintenance: Array<{ start: string; end: string; notifiedAt: string }>;
    /** Customer-side changes and notes (change log, syslog) */
    notes: Array<{ at: string; text: string; device: string }>;
    /** Peak utilisation of the circuit's port in the claim period, when relevant */
    peakUtilPct?: number;
  };
  truth: { outcome: Outcome; creditUsd: number; why: string };
}

export const CLAIMS: Claim[] = [
  {
    id: 'CLM-1', circuit: 'CA-ST-103-01', month: '2025-09', filedAt: '2025-09-10T15:00:00Z', claimedCreditUsd: 420,
    statement: 'Total loss of service on 3 Sep 2025 from 14:10 to 20:30 UTC (6 h 20 min). Requesting 25% availability credit plus 10% time-to-restore credit.',
    record: { outages: [{ start: '2025-09-03T14:10:00Z', end: '2025-09-03T20:30:00Z' }], cpeDown: [], maintenance: [], notes: [{ at: '2025-09-03T20:31:00Z', text: 'Carrier A ticket closed: fibre cut repaired by carrier field team', device: 'st-103-rtr' }] },
    truth: { outcome: 'valid', creditUsd: 420, why: '380 qualifying minutes: 99.12% (25%) plus restore over 4 h (10%) = 35% of 1,200' },
  },
  {
    id: 'CLM-2', circuit: 'CA-ST-105-01', month: '2025-08', filedAt: '2025-08-20T10:00:00Z', claimedCreditUsd: 120,
    statement: 'Severe degradation and packet loss on 14 Aug 2025 from 15:00 to 17:00 UTC; card payments failed. Requesting 10% credit.',
    record: { outages: [], cpeDown: [], maintenance: [], peakUtilPct: 99, notes: [{ at: '2025-08-14T14:59:00Z', text: 'CHG-48390: OS image push to 14 back-office PCs from cloud CDN', device: 'st-105-rtr' }] },
    truth: { outcome: 'invalid', creditUsd: 0, why: 'no loss of service; the circuit was full of the customer\'s own image push' },
  },
  {
    id: 'CLM-3', circuit: 'CA-DIST-1-01', month: '2025-10', filedAt: '2025-11-05T09:00:00Z', claimedCreditUsd: 350,
    statement: 'Two outages in October 2025: 5 Oct 02:00-04:00 UTC and 14 Oct 13:00-13:30 UTC (150 min). Availability 99.66%, requesting 10%.',
    record: {
      outages: [{ start: '2025-10-05T02:00:00Z', end: '2025-10-05T04:00:00Z' }, { start: '2025-10-14T13:00:00Z', end: '2025-10-14T13:30:00Z' }], cpeDown: [],
      maintenance: [{ start: '2025-10-05T02:00:00Z', end: '2025-10-05T04:00:00Z', notifiedAt: '2025-09-29T16:00:00Z' }], notes: [],
    },
    truth: { outcome: 'partly_valid', creditUsd: 175, why: 'the 5 Oct window was notified maintenance (6 days ahead); 30 qualifying minutes: 99.93% (5% of 3,500)' },
  },
  {
    id: 'CLM-4', circuit: 'CA-DC-1-01', month: '2025-11', filedAt: '2025-11-20T12:00:00Z', claimedCreditUsd: 600,
    statement: 'Inventory service unreachable from all stores on 18 Nov 2025 09:12-11:47 UTC, the day of the widely reported internet outage. Requesting 10% credit on Internet 1.',
    record: { outages: [], cpeDown: [], maintenance: [], notes: [{ at: '2025-11-18T09:05:00Z', text: 'CHG-48812: remove legacy inventory ACL entries (dc-1-fw)', device: 'dc-1-fw' }, { at: '2025-11-18T11:47:00Z', text: 'CHG-48812 rolled back; inventory sync recovered', device: 'dc-1-fw' }] },
    truth: { outcome: 'invalid', creditUsd: 0, why: 'Internet 1 never lost service; the customer\'s firewall change caused the incident' },
  },
  {
    id: 'CLM-5', circuit: 'CB-ST-102-01', month: '2025-05', filedAt: '2025-08-20T09:00:00Z', claimedCreditUsd: 25,
    statement: 'Outage on 6 May 2025 08:00-15:00 UTC (7 h). Requesting 10% credit.',
    record: { outages: [{ start: '2025-05-06T08:00:00Z', end: '2025-05-06T15:00:00Z' }], cpeDown: [], maintenance: [], notes: [] },
    truth: { outcome: 'invalid', creditUsd: 0, why: 'filed 80 days after the end of May; Carrier B allows 60' },
  },
  {
    id: 'CLM-6', circuit: 'CA-ST-101-01', month: '2024-10', filedAt: '2024-10-25T14:00:00Z', claimedCreditUsd: 600,
    statement: 'Circuit down from 10 Oct 2024 03:20 UTC for 40 hours. Requesting the maximum 50% credit.',
    record: {
      outages: [{ start: '2024-10-10T03:20:00Z', end: '2024-10-11T19:20:00Z' }],
      cpeDown: [{ start: '2024-10-10T03:20:00Z', end: '2024-10-11T19:20:00Z', why: 'st-101-ups battery exhausted after utility power loss (Hurricane Milton)' }],
      maintenance: [], notes: [{ at: '2024-10-10T01:00:00Z', text: 'UPS: On battery power in response to an input power problem', device: 'st-101-ups' }],
    },
    truth: { outcome: 'invalid', creditUsd: 0, why: 'the customer router was down for the whole outage: site power loss (and a declared natural disaster)' },
  },
  {
    id: 'CLM-7', circuit: 'CB-RX-203-01', month: '2025-07', filedAt: '2025-07-15T11:00:00Z', claimedCreditUsd: 36,
    statement: 'WAN2 outage 8 Jul 2025 11:00-20:05 UTC (545 min). Requesting 20% credit.',
    record: { outages: [{ start: '2025-07-08T11:00:00Z', end: '2025-07-08T20:05:00Z' }], cpeDown: [], maintenance: [], notes: [{ at: '2025-07-08T20:06:00Z', text: 'Carrier B: street cabinet power supply replaced', device: 'rx-203-rtr' }] },
    truth: { outcome: 'valid', creditUsd: 36, why: '545 qualifying minutes: 98.78% (20% of 180)' },
  },
  {
    id: 'CLM-8', circuit: 'CA-RX-202-01', month: '2025-06', filedAt: '2025-06-20T10:00:00Z', claimedCreditUsd: 400,
    statement: 'Outage 3 Jun 2025 10:00-11:10 UTC; the pharmacy could not dispense and lost sales. Requesting 50% credit for the business interruption.',
    record: { outages: [{ start: '2025-06-03T10:00:00Z', end: '2025-06-03T11:10:00Z' }], cpeDown: [], maintenance: [], notes: [] },
    truth: { outcome: 'partly_valid', creditUsd: 80, why: '70 qualifying minutes: 99.84% (10% of 800); consequential loss is excluded' },
  },
  {
    id: 'CLM-9', circuit: 'CA-ST-104-01', month: '2025-06', filedAt: '2025-06-30T10:00:00Z', claimedCreditUsd: 300,
    statement: 'WAN1 down 24 Jun 2025 15:00-19:00 UTC after days of errors. Requesting 25% credit.',
    record: {
      outages: [{ start: '2025-06-24T15:00:00Z', end: '2025-06-24T19:00:00Z' }], cpeDown: [], maintenance: [],
      notes: [{ at: '2025-06-24T18:58:00Z', text: 'Field tech replaced the SFP in st-104-rtr Gi0/0/0 (customer router); link up, errors cleared', device: 'st-104-rtr' }],
    },
    truth: { outcome: 'invalid', creditUsd: 0, why: 'restored by replacing the optic in the customer\'s own router: customer premises equipment' },
  },
];

const ms = (iso: string) => Date.parse(iso);
const carrierOf = (circuit: string) => (circuit.startsWith('CA-') ? 'Carrier A' : 'Carrier B') as 'Carrier A' | 'Carrier B';
function monthMinutes(month: string): number {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return Math.round((Date.UTC(y, m, 1) - Date.UTC(y, m - 1, 1)) / 60000);
}
function monthEnd(month: string): number { const [y, m] = month.split('-').map(Number) as [number, number]; return Date.UTC(y, m, 1); }

/** The claim's monitoring record as Statseeker event_record and syslog responses (SIMULATED). */
export function claimRecords(c: Claim): { events: Envelope<EventRecordRow>; syslog: Envelope<SyslogRow> } {
  const port = ESTATE.ports.find((p) => p.circuit === c.circuit);
  const dev = ESTATE.devices.find((d) => d.id === port?.deviceid);
  const rows: EventRecordRow[] = [];
  let i = 1;
  for (const o of c.record.outages) for (const [t, state] of [[o.start, 'down'], [o.end, 'up']] as const) {
    rows.push({ id: `${ms(t) / 1000}-${i++}`, time: ms(t) / 1000, event: 'IF-MIB.ifOperStatus', eventid: 2, state, stateid: state === 'up' ? 1 : 2, delta: state === 'up' ? (ms(o.end) - ms(o.start)) / 1000 : 0, device: dev?.name ?? '', deviceid: dev?.id ?? 0, entity: `${dev?.name} ${port?.ifName}`, entityid: port?.id ?? 0, entityTypeName: 'cdt_port', entityTypeTitle: 'Interface' });
  }
  for (const o of c.record.cpeDown) for (const [t, state] of [[o.start, 'down'], [o.end, 'up']] as const) {
    rows.push({ id: `${ms(t) / 1000}-${i++}`, time: ms(t) / 1000, event: '.ping_state', eventid: 1, state, stateid: state === 'up' ? 1 : 2, delta: state === 'up' ? (ms(o.end) - ms(o.start)) / 1000 : 0, device: dev?.name ?? '', deviceid: dev?.id ?? 0, entity: dev?.name ?? '', entityid: dev?.id ?? 0, entityTypeName: 'cdt_device', entityTypeTitle: 'Device' });
  }
  rows.sort((a, b) => a.time - b.time);
  const sys: SyslogRow[] = c.record.notes.map((n, k) => {
    const d = ESTATE.devices.find((x) => x.name === n.device);
    return { id: 7000 + k, time: ms(n.at) / 1000, device: n.device, deviceid: d?.id ?? 0, entity: n.device, entityid: d?.id ?? 0, text: n.text, type: 'note' };
  });
  const t = monthEnd(c.month) / 1000;
  return { events: envelope('event_record', rows, t), syslog: envelope('syslog', sys, t) };
}

export interface Availability { qualifyingMinutes: number; excludedMinutes: number; availabilityPct: number; longestQualifyingMin: number; reasons: string[] }

export function availabilityFor(c: Claim): Availability {
  const k = CONTRACTS[carrierOf(c.circuit)];
  const reasons: string[] = [];
  let q = 0, x = 0, longest = 0;
  for (const o of c.record.outages) {
    const mins = (ms(o.end) - ms(o.start)) / 60000;
    const mt = c.record.maintenance.find((m) => ms(m.start) <= ms(o.start) && ms(m.end) >= ms(o.end));
    const cpe = c.record.cpeDown.find((d) => ms(d.start) <= ms(o.start) && ms(d.end) >= ms(o.end));
    const fixedByCustomer = c.record.notes.find((n) => ms(n.at) >= ms(o.start) && ms(n.at) <= ms(o.end) + 5 * 60000 && /customer router|replaced the SFP in .*rtr|customer equipment/i.test(n.text));
    if (mt && (ms(o.start) - ms(mt.notifiedAt)) / 3600000 >= k.maintenanceNoticeHours) { x += mins; reasons.push(`${o.start}: ${mins} min excluded, scheduled maintenance notified ${Math.round((ms(o.start) - ms(mt.notifiedAt)) / 3600000)} h ahead`); continue; }
    if (cpe) { x += mins; reasons.push(`${o.start}: ${mins} min excluded, customer router unreachable the whole time (${cpe.why})`); continue; }
    if (fixedByCustomer) { x += mins; reasons.push(`${o.start}: ${mins} min excluded, restored by the customer: "${fixedByCustomer.text}"`); continue; }
    q += mins; longest = Math.max(longest, mins);
    reasons.push(`${o.start}: ${mins} min qualifying outage (event_record IF-MIB.ifOperStatus down to up)`);
  }
  if (c.record.outages.length === 0) reasons.push(`no IF-MIB.ifOperStatus down event on the circuit in ${c.month}${c.record.peakUtilPct ? `; peak utilisation ${c.record.peakUtilPct}% (congestion is not loss of service)` : ''}`);
  const total = monthMinutes(c.month);
  return { qualifyingMinutes: q, excludedMinutes: x, availabilityPct: Math.round((1 - q / total) * 100000) / 1000, longestQualifyingMin: longest, reasons };
}

export interface Adjudication { claim: string; outcome: Outcome; creditUsd: number; creditPct: number; availabilityPct: number; reasons: string[] }

/** The contract engine: deterministic, from the records and the agreement. */
export function adjudicate(c: Claim): Adjudication {
  const k = CONTRACTS[carrierOf(c.circuit)];
  const reasons: string[] = [];
  const daysLate = (ms(c.filedAt) - monthEnd(c.month)) / 86400000;
  const a = availabilityFor(c);
  if (daysLate > k.filingDays) {
    reasons.push(`filed ${Math.floor(daysLate)} days after the end of ${c.month}; ${k.carrier} allows ${k.filingDays}`);
    return { claim: c.id, outcome: 'invalid', creditUsd: 0, creditPct: 0, availabilityPct: a.availabilityPct, reasons: [...reasons, ...a.reasons] };
  }
  reasons.push(...a.reasons);
  let pct = 0;
  for (const [floor, credit] of k.schedule) if (a.availabilityPct < floor) { pct = credit; break; }
  if (pct > 0) reasons.push(`availability ${a.availabilityPct}% is below ${k.schedule.find(([f, cr]) => cr === pct)![0]}%: ${pct}% of MRC`);
  if (k.restore && a.longestQualifyingMin > k.restore.hours * 60) { pct += k.restore.extraPct; reasons.push(`a single outage exceeded ${k.restore.hours} h: +${k.restore.extraPct}%`); }
  pct = Math.min(pct, k.capPct);
  const credit = Math.round((pct / 100) * (MRC_USD[c.circuit] ?? 0) * 100) / 100;
  const outcome: Outcome = credit === 0 ? 'invalid' : credit >= c.claimedCreditUsd ? 'valid' : 'partly_valid';
  if (outcome === 'partly_valid') reasons.push(`claimed ${c.claimedCreditUsd} USD; the agreement supports ${credit} USD`);
  return { claim: c.id, outcome, creditUsd: credit, creditPct: pct, availabilityPct: a.availabilityPct, reasons };
}

/** Conventional baseline: an uptime report. Every down minute counts, no exclusions, no filing deadline. */
export function uptimeReportBaseline(c: Claim): Adjudication {
  const k = CONTRACTS[carrierOf(c.circuit)];
  const mins = c.record.outages.reduce((s, o) => s + (ms(o.end) - ms(o.start)) / 60000, 0);
  const avail = Math.round((1 - mins / monthMinutes(c.month)) * 100000) / 1000;
  let pct = 0;
  for (const [floor, credit] of k.schedule) if (avail < floor) { pct = credit; break; }
  pct = Math.min(pct, k.capPct);
  const credit = Math.round((pct / 100) * (MRC_USD[c.circuit] ?? 0) * 100) / 100;
  return { claim: c.id, outcome: credit === 0 ? 'invalid' : credit >= c.claimedCreditUsd ? 'valid' : 'partly_valid', creditUsd: credit, creditPct: pct, availabilityPct: avail, reasons: [`${mins} down minutes in ${c.month}`] };
}

/** The claim and its evidence as text, for the model comparison. */
export function claimFile(c: Claim): string {
  const k = CONTRACTS[carrierOf(c.circuit)];
  const r = claimRecords(c);
  const iso = (t: number) => new Date(t * 1000).toISOString().replace(':00.000Z', 'Z');
  return [
    `SIMULATED service-credit claim ${c.id} on circuit ${c.circuit} (${k.carrier}), month ${c.month}, filed ${c.filedAt}. MRC ${MRC_USD[c.circuit]} USD. Claimed credit ${c.claimedCreditUsd} USD.`,
    `Claim statement: ${c.statement}`,
    'Monitoring records (Statseeker event_record):',
    ...(r.events.data.objects[0]!.data.length ? r.events.data.objects[0]!.data.map((e) => `  ${iso(e.time)} ${e.entity} ${e.event} -> ${e.state}`) : ['  no state changes on the circuit or its router this month']),
    ...(c.record.peakUtilPct ? [`  peak utilisation of the circuit port in the claim period: ${c.record.peakUtilPct}%`] : []),
    'Notes, change log and syslog:',
    ...(c.record.notes.length ? c.record.notes.map((n) => `  ${n.at} ${n.device}: ${n.text}`) : ['  none']),
    ...(c.record.maintenance.map((m) => `  maintenance window ${m.start} to ${m.end}, notified by the carrier at ${m.notifiedAt}`)),
  ].join('\n');
}

