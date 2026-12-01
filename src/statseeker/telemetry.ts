/**
 * SIMULATED telemetry in Statseeker REST API v2.1 shapes.
 *
 * Shapes follow Statseeker's documentation (docs.statseeker.com, API v2.1):
 *  - envelope: {version, revision, info, data: {success, errmsg, time, objects: [{type, sequence,
 *    status: {success, errcode}, data_total, data: [...]}]}, links}
 *  - a timeseries field asked with formats is an object keyed by format name inside the row,
 *    e.g. "TxUtil": {"min": 1.4, "avg": 1.88, "95th": 2.19}, "ping_rtt": {"vals": [...], "avg": 27.1}
 *  - cdt_device: id, name, ipaddress, site, region, vendor, sysDescr, ping_state, ping_rtt, ping_lost_percent
 *  - cdt_port: id, deviceid, name, ifName, ifAlias, ifDescr, ifSpeed, ifType, ifAdminStatus,
 *    ifOperStatus, RxUtil, TxUtil, InErrors, RxErrorPercent
 *  - event_record: id, time, event, eventid, state, stateid, delta, device, deviceid, entity,
 *    entityid, entityTypeName, entityTypeTitle ("IF-MIB.ifOperStatus" and ".ping_state" events,
 *    as in the documentation's examples)
 *  - syslog: id, time, device, deviceid, entity, entityid, text, type
 * One addition, not in Statseeker: every envelope carries "simulated": true.
 *
 * The operational feed (business KPIs per service and site), the synthetic
 * probes of third parties and the change log are NOT Statseeker data; they
 * stand for the retailer's own operational systems and are simulated too.
 *
 * Deterministic: the same incident gives the same bytes.
 */
import { ESTATE, SIMULATED_LABEL, SITES, SERVICES, rng, seedOf, type Device, type Port, type Service, type ExternalId, EXTERNAL } from './estate.js';
import type { Change, Effect, Incident } from './incidents.js';

export const POLL_S = 300;
export const BEFORE_MIN = 120;
export const AFTER_MIN = 240;

export interface Envelope<T> {
  version: '2.1';
  revision: '15';
  info: 'The Statseeker RESTful API';
  simulated: true;
  data: { success: true; errmsg: 'ok'; time: number; objects: Array<{ type: string; sequence: number; status: { success: true; errcode: 0 }; data_total: number; data: T[] }> };
  links: [];
}

export function envelope<T>(type: string, rows: T[], time: number): Envelope<T> {
  return {
    version: '2.1', revision: '15', info: 'The Statseeker RESTful API', simulated: true,
    data: { success: true, errmsg: 'ok', time, objects: [{ type, sequence: 0, status: { success: true, errcode: 0 }, data_total: rows.length, data: rows }] },
    links: [],
  };
}

export interface TsField { avg: number | null; max: number | null; min?: number | null; '95th'?: number | null; total?: number; vals: Array<number | null> }

export interface DeviceRow {
  id: number; name: string; ipaddress: string; site: string; region: string; vendor: string; sysDescr: string;
  ping_state: 'up' | 'down';
  ping_rtt: TsField;
  ping_lost_percent: TsField;
}

export interface PortRow {
  id: number; deviceid: number; name: string; ifName: string; ifAlias: string; ifDescr: string; ifSpeed: number; ifType: string;
  ifAdminStatus: 'up'; ifOperStatus: 'up' | 'down';
  RxUtil: TsField; TxUtil: TsField; InErrors: TsField; RxErrorPercent: TsField;
}

export interface EventRecordRow {
  id: string; time: number; event: string; eventid: number; state: 'up' | 'down'; stateid: number; delta: number;
  device: string; deviceid: number; entity: string; entityid: number; entityTypeName: string; entityTypeTitle: string;
}

export interface SyslogRow { id: number; time: number; device: string; deviceid: number; entity: string; entityid: number; text: string; type: string }

/** NOT Statseeker: the retailer's own business KPIs (simulated) */
export interface OpsSeries { service: Service; site: string; successPct: Array<number>; note: string | null }
export interface ProbeSeries { target: ExternalId; title: string; successPct: number[]; detail: string | null }

export interface CaseData {
  simulated: string;
  incident: string;
  start: number;
  end: number;
  pollSeconds: number;
  times: number[];
  devices: Envelope<DeviceRow>;
  ports: Envelope<PortRow>;
  events: Envelope<EventRecordRow>;
  syslog: Envelope<SyslogRow>;
  ops: OpsSeries[];
  probes: ProbeSeries[];
  changes: Array<Change & { time: number }>;
}

const r3 = (x: number) => Math.round(x * 1000) / 1000;
const r2 = (x: number) => Math.round(x * 100) / 100;

function localHour(t: number, tz: string): number {
  return Number(new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', hourCycle: 'h23' }).format(new Date(t * 1000)));
}

/** Diurnal load shape: busy 9-21 local */
function shape(t: number, tz: string): number {
  const h = localHour(t, tz);
  if (h >= 9 && h < 21) return 1;
  if (h >= 7 && h < 9) return 0.6;
  if (h >= 21 && h < 23) return 0.5;
  return 0.15;
}

function stats(vals: Array<number | null>, withTotal = false): TsField {
  const v = vals.filter((x): x is number => x !== null);
  if (v.length === 0) return { avg: null, max: null, min: null, '95th': null, vals, ...(withTotal ? { total: 0 } : {}) };
  const sorted = [...v].sort((a, b) => a - b);
  const p95 = sorted[Math.min(sorted.length - 1, Math.ceil(0.95 * sorted.length) - 1)]!;
  const out: TsField = { avg: r3(v.reduce((a, b) => a + b, 0) / v.length), max: r3(sorted[sorted.length - 1]!), min: r3(sorted[0]!), '95th': r3(p95), vals };
  if (withTotal) out.total = Math.round(v.reduce((a, b) => a + b, 0));
  return out;
}

const within = (m: number, e: { from: number; to: number }) => m >= e.from && m < e.to;

export function buildCase(inc: Incident): CaseData {
  const onset = Math.floor(Date.parse(inc.onset) / 1000);
  const start = onset - BEFORE_MIN * 60;
  const end = onset + AFTER_MIN * 60;
  const times: number[] = [];
  for (let t = start; t < end; t += POLL_S) times.push(t);
  const mins = times.map((t) => (t - onset) / 60);
  const fx = inc.effects;
  const siteOf = (name: string) => SITES.find((s) => s.id === ESTATE.devices.find((d) => d.name === name)?.site)!;

  // devices
  const deviceDownAt = (d: Device, m: number) => fx.some((e) => e.kind === 'deviceDown' && e.devices.includes(d.name) && within(m, e));
  const devices: DeviceRow[] = ESTATE.devices.map((d) => {
    const R = rng(seedOf(inc.id, 'dev', d.name));
    const site = siteOf(d.name);
    const base = site.kind === 'datacentre' ? 1.2 : site.kind === 'distribution' ? 14 : 24 + (d.id % 7) * 3;
    const rtt: Array<number | null> = [], lost: Array<number | null> = [];
    mins.forEach((m) => {
      if (deviceDownAt(d, m)) { rtt.push(null); lost.push(100); return; }
      const slow = fx.find((e): e is Extract<Effect, { kind: 'deviceSlow' }> => e.kind === 'deviceSlow' && e.devices.includes(d.name) && within(m, e));
      const jitter = 1 + (R() - 0.5) * 0.2;
      if (slow) { rtt.push(r3(slow.rttMs * jitter)); lost.push(r2(Math.max(0, slow.lossPct * (0.6 + R() * 0.8)))); return; }
      rtt.push(r3(base * jitter)); lost.push(R() < 0.01 ? 1 : 0);
    });
    return {
      id: d.id, name: d.name, ipaddress: d.ipaddress, site: d.site, region: site.region, vendor: d.vendor, sysDescr: d.sysDescr,
      ping_state: deviceDownAt(d, mins[mins.length - 1]!) ? 'down' : 'up',
      ping_rtt: stats(rtt), ping_lost_percent: stats(lost),
    };
  });

  // ports
  const portDownAt = (p: Port, m: number) => fx.some((e) => e.kind === 'portDown' && e.device === p.device && e.ifName === p.ifName && within(m, e))
    || fx.some((e) => e.kind === 'deviceDown' && e.devices.includes(p.device) && within(m, e));
  const ports: PortRow[] = ESTATE.ports.map((p) => {
    const R = rng(seedOf(inc.id, 'port', p.id));
    const site = siteOf(p.device);
    const rx: Array<number | null> = [], tx: Array<number | null> = [], errs: Array<number | null> = [], errPct: Array<number | null> = [];
    mins.forEach((m, i) => {
      if (portDownAt(p, m)) { rx.push(0); tx.push(0); errs.push(0); errPct.push(0); return; }
      const t = times[i]!;
      const util = fx.find((e): e is Extract<Effect, { kind: 'portUtil' }> => e.kind === 'portUtil' && e.device === p.device && e.ifName === p.ifName && within(m, e));
      let u = p.baseUtil * shape(t, site.tz) * (0.85 + R() * 0.3);
      let ru = u, tu = u * 0.55;
      if (util) {
        const target = Math.min(100, util.util * (0.97 + R() * 0.03));
        if (util.dir !== 'tx') ru = target;
        if (util.dir !== 'rx') tu = util.dir === 'both' ? target * 0.92 : tu;
      }
      const err = fx.find((e): e is Extract<Effect, { kind: 'portErrors' }> => e.kind === 'portErrors' && e.device === p.device && e.ifName === p.ifName && within(m, e));
      const pct = err ? err.pctFrom + (err.pctTo - err.pctFrom) * ((m - err.from) / Math.max(1, err.to - err.from)) * (0.8 + R() * 0.4) : (R() < 0.02 ? 0.001 : 0);
      const pkts = (ru / 100) * p.ifSpeed * POLL_S / 8 / 800;
      rx.push(r2(Math.min(100, ru))); tx.push(r2(Math.min(100, tu)));
      errPct.push(r3(pct)); errs.push(Math.round((pct / 100) * pkts));
    });
    return {
      id: p.id, deviceid: p.deviceid, name: p.ifName, ifName: p.ifName, ifAlias: p.ifAlias, ifDescr: p.ifName, ifSpeed: p.ifSpeed, ifType: p.ifType,
      ifAdminStatus: 'up', ifOperStatus: portDownAt(p, mins[mins.length - 1]!) ? 'down' : 'up',
      RxUtil: stats(rx), TxUtil: stats(tx), InErrors: stats(errs, true), RxErrorPercent: stats(errPct),
    };
  });

  // event_record: state transitions
  const events: EventRecordRow[] = [];
  let eid = 1;
  const transitions = (series: boolean[], push: (t: number, up: boolean, delta: number) => void) => {
    let last = series[0]!, lastT = start;
    series.forEach((up, i) => {
      if (i > 0 && up !== last) { push(times[i]!, up, times[i]! - lastT); last = up; lastT = times[i]!; }
    });
  };
  for (const d of ESTATE.devices) {
    transitions(mins.map((m) => !deviceDownAt(d, m)), (t, up, delta) => events.push({
      id: `${t}-${eid++}`, time: t, event: '.ping_state', eventid: 1, state: up ? 'up' : 'down', stateid: up ? 1 : 2, delta,
      device: d.name, deviceid: d.id, entity: d.name, entityid: d.id, entityTypeName: 'cdt_device', entityTypeTitle: 'Device',
    }));
  }
  for (const p of ESTATE.ports) {
    // a flap shorter than a poll is still an event: use minute resolution for ifOperStatus
    const minuteMins: number[] = [];
    for (let m = -BEFORE_MIN; m < AFTER_MIN; m++) minuteMins.push(m);
    let last = true, lastT = start;
    for (const m of minuteMins) {
      const up = !portDownAt(p, m);
      if (up !== last) {
        const t = onset + m * 60;
        events.push({ id: `${t}-${eid++}`, time: t, event: 'IF-MIB.ifOperStatus', eventid: 2, state: up ? 'up' : 'down', stateid: up ? 1 : 2, delta: t - lastT, device: p.device, deviceid: p.deviceid, entity: `${p.device} ${p.ifName}`, entityid: p.id, entityTypeName: 'cdt_port', entityTypeTitle: 'Interface' });
        last = up; lastT = t;
      }
    }
  }
  events.sort((a, b) => a.time - b.time || a.entityid - b.entityid);

  const syslog: SyslogRow[] = fx.filter((e): e is Extract<Effect, { kind: 'syslog' }> => e.kind === 'syslog').map((e, i) => {
    const d = ESTATE.devices.find((x) => x.name === e.device)!;
    return { id: 9000 + i, time: onset + e.at * 60, device: d.name, deviceid: d.id, entity: d.name, entityid: d.id, text: e.text, type: e.type ?? 'syslog' };
  }).sort((a, b) => a.time - b.time);

  const ops: OpsSeries[] = [];
  for (const s of SITES) {
    for (const svc of Object.keys(SERVICES) as Service[]) {
      if (!SERVICES[svc].siteKinds.includes(s.kind) || svc === 'store_connectivity') continue;
      const R = rng(seedOf(inc.id, 'ops', s.id, svc));
      let note: string | null = null;
      const series = mins.map((m) => {
        const e = fx.find((x): x is Extract<Effect, { kind: 'ops' }> => x.kind === 'ops' && x.service === svc && x.sites.includes(s.id) && within(m, x));
        if (e) { note = e.note; return r2(Math.max(0, Math.min(100, e.successPct + (R() - 0.5) * 2))); }
        return r2(99.2 + R() * 0.7);
      });
      ops.push({ service: svc, site: s.id, successPct: series, note });
    }
  }
  const probes: ProbeSeries[] = (Object.keys(EXTERNAL) as ExternalId[]).map((target) => {
    const R = rng(seedOf(inc.id, 'probe', target));
    let detail: string | null = null;
    const series = mins.map((m) => {
      const e = fx.find((x): x is Extract<Effect, { kind: 'probe' }> => x.kind === 'probe' && x.target === target && within(m, x));
      if (e) { detail = e.detail; return r2(Math.max(0, Math.min(100, e.successPct + (R() - 0.5) * 4))); }
      return r2(99.5 + R() * 0.5);
    });
    return { target, title: EXTERNAL[target], successPct: series, detail };
  });

  return {
    simulated: SIMULATED_LABEL, incident: inc.id, start, end, pollSeconds: POLL_S, times,
    devices: envelope('cdt_device', devices, end), ports: envelope('cdt_port', ports, end),
    events: envelope('event_record', events, end), syslog: envelope('syslog', syslog, end),
    ops, probes, changes: inc.changes.map((c) => ({ ...c, time: onset + c.at * 60 })).sort((a, b) => a.time - b.time),
  };
}

// ---------------------------------------------------------------------------
// The operator's view of a case: what an engineer reads off Statseeker and the ops tools
// ---------------------------------------------------------------------------

const iso = (t: number) => new Date(t * 1000).toISOString().replace(':00.000Z', 'Z');

/** A compact text case file: every engine (rules or model) sees the same evidence. */
export function caseFile(inc: Incident, c: CaseData): string {
  const L: string[] = [];
  L.push(`SIMULATED CASE ${inc.id} (invented telemetry, Statseeker API v2.1 shapes). Window ${iso(c.start)} to ${iso(c.end)}, polled every ${c.pollSeconds / 60} min. Times UTC.`);
  L.push(`Ticket: ${inc.ticket}`);
  L.push(`Business impact lasted ${inc.truth.impactHours} h per the ops record (from the start of impact to recovery).`);
  L.push('\nDevices not healthy (cdt_device: ping_state now, ping_rtt ms avg/max, ping_lost_percent max):');
  const devs = c.devices.data.objects[0]!.data.filter((d) => d.ping_state !== 'up' || (d.ping_lost_percent.max ?? 0) > 1 || (d.ping_rtt.max ?? 0) > 100);
  for (const d of devs) L.push(`  ${d.name} (${d.site}, ${d.sysDescr}): ping_state=${d.ping_state} rtt avg ${d.ping_rtt.avg ?? 'n/a'} max ${d.ping_rtt.max ?? 'n/a'}, lost max ${d.ping_lost_percent.max}%`);
  if (devs.length === 0) L.push('  none: all devices up, rtt normal, no loss');
  L.push(`  (${c.devices.data.objects[0]!.data_total} devices polled in all)`);
  L.push('\nInterfaces, top 8 by max utilisation and every interface with errors or down (cdt_port):');
  const ports = c.ports.data.objects[0]!.data;
  const top = [...ports].sort((a, b) => Math.max(b.RxUtil.max ?? 0, b.TxUtil.max ?? 0) - Math.max(a.RxUtil.max ?? 0, a.TxUtil.max ?? 0)).slice(0, 8);
  const bad = ports.filter((p) => p.ifOperStatus === 'down' || (p.RxErrorPercent.max ?? 0) > 0.05 || c.events.data.objects[0]!.data.some((e) => e.entityid === p.id));
  for (const p of [...new Map([...top, ...bad].map((p) => [p.id, p])).values()]) {
    const dev = ESTATE.devices.find((d) => d.id === p.deviceid)!;
    L.push(`  ${dev.name} ${p.ifName} "${p.ifAlias}" ${p.ifSpeed / 1e6} Mb/s oper=${p.ifOperStatus} RxUtil avg/max ${p.RxUtil.avg}/${p.RxUtil.max}% TxUtil avg/max ${p.TxUtil.avg}/${p.TxUtil.max}% RxErrorPercent first-hour/last-hour/max ${firstLast(p.RxErrorPercent.vals)} InErrors total ${p.InErrors.total}`);
  }
  L.push('\nevent_record (state changes):');
  const ev = c.events.data.objects[0]!.data;
  for (const e of ev.slice(0, 40)) L.push(`  ${iso(e.time)} ${e.entity} ${e.event} -> ${e.state}`);
  if (ev.length > 40) L.push(`  ... ${ev.length - 40} more`);
  if (ev.length === 0) L.push('  none');
  L.push('\nsyslog:');
  for (const s of c.syslog.data.objects[0]!.data) L.push(`  ${iso(s.time)} ${s.device}: ${s.text}`);
  if (c.syslog.data.objects[0]!.data.length === 0) L.push('  none');
  L.push('\nBusiness KPIs (ops feed, not Statseeker), success % normal ~99.5; showing those below 98 at any point:');
  const lowOps = c.ops.filter((o) => Math.min(...o.successPct) < 98);
  for (const o of lowOps) L.push(`  ${o.service} @ ${o.site}: min ${Math.min(...o.successPct)}% ${o.note ? `(${o.note})` : ''}`);
  if (lowOps.length === 0) L.push('  all business KPIs normal');
  L.push('\nSynthetic probes of third parties (not Statseeker):');
  for (const p of c.probes) L.push(`  ${p.target} ${p.title}: min ${Math.min(...p.successPct)}% ${p.detail ? `(${p.detail})` : ''}`);
  L.push('\nChange log (last 24 h):');
  for (const ch of c.changes) L.push(`  ${iso(ch.time)} ${ch.ci} by ${ch.by}: ${ch.summary}`);
  return L.join('\n');
}

function firstLast(vals: Array<number | null>): string {
  const per = 3600 / POLL_S;
  const avg = (a: Array<number | null>) => { const v = a.filter((x): x is number => x !== null); return v.length ? r3(v.reduce((s, x) => s + x, 0) / v.length) : 0; };
  return `${avg(vals.slice(0, per))}/${avg(vals.slice(-per))}/${Math.max(...vals.map((x) => x ?? 0))}`;
}
