/**
 * SIMULATED enterprise estate for the Statseeker use cases (#39, #40, #41, #42, #44).
 *
 * Nothing here is a real customer's network. Site names, addresses, device
 * names and the carriers "Carrier A" and "Carrier B" are invented. The estate
 * is shaped like a US retailer with stores, in-house pharmacies, distribution
 * centres and one data centre, so that the five use cases can share one data
 * layer: one topology, one business-service map, one telemetry generator.
 *
 * The objects follow Statseeker's documented API resources (API v2.1):
 * devices are `cdt_device` rows, interfaces `cdt_port` rows, ping fields live
 * on the device (ping_state, ping_rtt, ping_lost_percent), events are
 * `event_record` rows and log lines `syslog` rows. See statseeker/README.md
 * for the doc URLs each field comes from.
 */

export const SIMULATED_LABEL = 'SIMULATED: invented estate and telemetry in Statseeker API v2.1 shapes; not a real customer network';

/** Deterministic PRNG (mulberry32): the same seed gives the same telemetry, byte for byte. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A string to a 32-bit seed (FNV-1a), so each entity has its own stream. */
export function seedOf(...parts: Array<string | number>): number {
  let h = 0x811c9dc5;
  for (const ch of parts.join('|')) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

export type SiteKind = 'store' | 'pharmacy' | 'distribution' | 'datacentre';

export interface Site {
  id: string;
  kind: SiteKind;
  city: string;
  region: string;
  /** IANA timezone, for business-hours load shapes */
  tz: string;
}

export const SITES: Site[] = [
  { id: 'ST-101', kind: 'store', city: 'Tampa', region: 'FL', tz: 'America/New_York' },
  { id: 'ST-102', kind: 'store', city: 'Dallas', region: 'TX', tz: 'America/Chicago' },
  { id: 'ST-103', kind: 'store', city: 'Columbus', region: 'OH', tz: 'America/New_York' },
  { id: 'ST-104', kind: 'store', city: 'Denver', region: 'CO', tz: 'America/Denver' },
  { id: 'ST-105', kind: 'store', city: 'Fresno', region: 'CA', tz: 'America/Los_Angeles' },
  { id: 'RX-201', kind: 'pharmacy', city: 'Tampa', region: 'FL', tz: 'America/New_York' },
  { id: 'RX-202', kind: 'pharmacy', city: 'Albany', region: 'NY', tz: 'America/New_York' },
  { id: 'RX-203', kind: 'pharmacy', city: 'Atlanta', region: 'GA', tz: 'America/New_York' },
  { id: 'DIST-1', kind: 'distribution', city: 'Reno', region: 'NV', tz: 'America/Los_Angeles' },
  { id: 'DIST-2', kind: 'distribution', city: 'Atlanta', region: 'GA', tz: 'America/New_York' },
  { id: 'DC-1', kind: 'datacentre', city: 'Ashburn', region: 'VA', tz: 'America/New_York' },
];

export type Role = 'router' | 'switch' | 'pos' | 'wlc' | 'ups' | 'rxws' | 'wms' | 'firewall' | 'server';

export interface Device {
  /** cdt_device.id */
  id: number;
  /** cdt_device.name */
  name: string;
  site: string;
  role: Role;
  ipaddress: string;
  vendor: string;
  sysDescr: string;
}

export interface Port {
  /** cdt_port.id */
  id: number;
  /** cdt_port.deviceid */
  deviceid: number;
  device: string;
  /** cdt_port.ifName */
  ifName: string;
  /** cdt_port.ifAlias: what the circuit or link is */
  ifAlias: string;
  /** cdt_port.ifSpeed, bits per second */
  ifSpeed: number;
  ifType: string;
  /** The carrier behind a WAN port, for the SLA use case */
  carrier?: 'Carrier A' | 'Carrier B';
  /** Circuit id on the carrier's contract */
  circuit?: string;
  /** Normal busy-hour utilisation, percent */
  baseUtil: number;
}

/** Third-party dependencies Statseeker does not poll; seen only through synthetic probes and the ops feed. */
export const EXTERNAL = {
  'EXT-PAY': 'Card payment processor (third party)',
  'EXT-CLOUD': 'Public cloud region hosting order management (third party)',
  'EXT-CLAIMS': 'Pharmacy claims clearinghouse (third party)',
  'EXT-EDR': 'Endpoint security agent vendor on Windows POS and Rx workstations (third party)',
} as const;
export type ExternalId = keyof typeof EXTERNAL;

const DEVICES_BY_KIND: Record<SiteKind, Array<{ suffix: string; role: Role; vendor: string; sysDescr: string }>> = {
  store: [
    { suffix: 'rtr', role: 'router', vendor: 'Cisco', sysDescr: 'Cisco IOS XE Software, ISR4331 SD-WAN edge' },
    { suffix: 'sw', role: 'switch', vendor: 'Cisco', sysDescr: 'Cisco IOS Software, C9200L access switch' },
    { suffix: 'pos', role: 'pos', vendor: 'Microsoft', sysDescr: 'Windows 10 IoT Enterprise POS lane controller' },
    { suffix: 'wlc', role: 'wlc', vendor: 'Aruba', sysDescr: 'ArubaOS controller, inventory handhelds' },
    { suffix: 'ups', role: 'ups', vendor: 'APC', sysDescr: 'APC Smart-UPS 3000 network management card' },
  ],
  pharmacy: [
    { suffix: 'rtr', role: 'router', vendor: 'Cisco', sysDescr: 'Cisco IOS XE Software, ISR1100 SD-WAN edge' },
    { suffix: 'sw', role: 'switch', vendor: 'Cisco', sysDescr: 'Cisco IOS Software, C9200L access switch' },
    { suffix: 'rxws', role: 'rxws', vendor: 'Microsoft', sysDescr: 'Windows 11 Enterprise, pharmacy dispensing workstation' },
    { suffix: 'ups', role: 'ups', vendor: 'APC', sysDescr: 'APC Smart-UPS 1500 network management card' },
  ],
  distribution: [
    { suffix: 'rtr', role: 'router', vendor: 'Cisco', sysDescr: 'Cisco IOS XE Software, ASR1001-X WAN edge' },
    { suffix: 'core-sw', role: 'switch', vendor: 'Cisco', sysDescr: 'Cisco IOS XE Software, C9500 core switch' },
    { suffix: 'wms', role: 'wms', vendor: 'Linux', sysDescr: 'Linux 5.15 warehouse management system host' },
    { suffix: 'wlc', role: 'wlc', vendor: 'Aruba', sysDescr: 'ArubaOS controller, scanners and voice pick' },
  ],
  datacentre: [
    { suffix: 'core-rtr', role: 'router', vendor: 'Juniper', sysDescr: 'Juniper MX204 core router' },
    { suffix: 'fw', role: 'firewall', vendor: 'Palo Alto', sysDescr: 'Palo Alto PA-3260 firewall' },
    { suffix: 'paygw', role: 'server', vendor: 'Linux', sysDescr: 'Linux payment gateway (tokenisation and processor link)' },
    { suffix: 'invapp', role: 'server', vendor: 'Linux', sysDescr: 'Linux inventory service' },
    { suffix: 'rxapp', role: 'server', vendor: 'Linux', sysDescr: 'Linux prescription processing service' },
  ],
};

function buildEstate(): { devices: Device[]; ports: Port[] } {
  const devices: Device[] = [];
  const ports: Port[] = [];
  let did = 1001, pid = 50001;
  SITES.forEach((s, si) => {
    DEVICES_BY_KIND[s.kind].forEach((d, di) => {
      const dev: Device = { id: did++, name: `${s.id.toLowerCase()}-${d.suffix}`, site: s.id, role: d.role, ipaddress: `10.${20 + si}.0.${10 + di}`, vendor: d.vendor, sysDescr: d.sysDescr };
      devices.push(dev);
      const port = (ifName: string, ifAlias: string, ifSpeed: number, baseUtil: number, extra: Partial<Port> = {}) =>
        ports.push({ id: pid++, deviceid: dev.id, device: dev.name, ifName, ifAlias, ifSpeed, ifType: 'ethernetCsmacd', baseUtil, ...extra });
      if (d.role === 'router' && (s.kind === 'store' || s.kind === 'pharmacy')) {
        port('Gi0/0/0', `WAN1 Carrier A fibre ${s.id}`, s.kind === 'store' ? 100e6 : 50e6, s.kind === 'store' ? 38 : 22, { carrier: 'Carrier A', circuit: `CA-${s.id}-01` });
        port('Gi0/0/1', `WAN2 Carrier B broadband ${s.id}`, s.kind === 'store' ? 50e6 : 25e6, 4, { carrier: 'Carrier B', circuit: `CB-${s.id}-01` });
        port('Gi0/1/0', `LAN to ${s.id.toLowerCase()}-sw`, 1e9, 6);
      }
      if (d.role === 'router' && s.kind === 'distribution') {
        port('Gi0/0/0', `WAN1 Carrier A fibre ${s.id}`, 1e9, 31, { carrier: 'Carrier A', circuit: `CA-${s.id}-01` });
        port('Gi0/0/1', `WAN2 Carrier B ${s.id}`, 200e6, 5, { carrier: 'Carrier B', circuit: `CB-${s.id}-01` });
        port('Te0/1/0', `Optic to ${s.id.toLowerCase()}-core-sw`, 10e9, 9);
      }
      if (d.role === 'switch' && s.kind === 'distribution') port('Te1/1/1', `Optic uplink to ${s.id.toLowerCase()}-rtr`, 10e9, 9);
      if (d.role === 'switch' && s.kind !== 'distribution' && s.kind !== 'datacentre') port('Gi1/0/48', `Uplink to ${s.id.toLowerCase()}-rtr`, 1e9, 6);
      if (d.role === 'router' && s.kind === 'datacentre') {
        port('et-0/0/0', 'Internet 1 Carrier A 10G', 10e9, 24, { carrier: 'Carrier A', circuit: 'CA-DC-1-01' });
        port('et-0/0/1', 'Internet 2 Carrier B 10G', 10e9, 18, { carrier: 'Carrier B', circuit: 'CB-DC-1-01' });
      }
      if (d.role === 'firewall') port('ethernet1/1', 'Inside to app servers', 10e9, 21);
    });
  });
  return { devices, ports };
}

export const ESTATE = buildEstate();
export const deviceByName = (name: string): Device => {
  const d = ESTATE.devices.find((x) => x.name === name);
  if (!d) throw new Error(`no device ${name}`);
  return d;
};
export const portOf = (device: string, ifName: string): Port => {
  const p = ESTATE.ports.find((x) => x.device === device && x.ifName === ifName);
  if (!p) throw new Error(`no port ${device} ${ifName}`);
  return p;
};

// ---------------------------------------------------------------------------
// Business-service map: which devices, links and third parties each capability depends on
// ---------------------------------------------------------------------------

export type Service = 'payments' | 'inventory' | 'store_connectivity' | 'fulfilment' | 'pharmacy_app' | 'rx_processing' | 'pharmacy_inventory';

export const SERVICES: Record<Service, { title: string; siteKinds: SiteKind[]; dependsOn: string }> = {
  payments: { title: 'Card payments at the till', siteKinds: ['store'], dependsOn: 'store pos, store sw, store rtr (WAN1 or WAN2), dc-1-fw, dc-1-paygw, EXT-PAY, EXT-EDR (POS agent)' },
  inventory: { title: 'Store inventory systems (handheld counts, stock sync)', siteKinds: ['store'], dependsOn: 'store wlc, store sw, store rtr (WAN1 or WAN2), dc-1-fw, dc-1-invapp' },
  store_connectivity: { title: 'Store WAN connectivity', siteKinds: ['store'], dependsOn: 'store rtr WAN1 (Carrier A) or WAN2 (Carrier B)' },
  fulfilment: { title: 'Order fulfilment at distribution centres', siteKinds: ['distribution'], dependsOn: 'dist wms, dist core-sw, dist optic Te1/1/1 <-> Te0/1/0, dist rtr (WAN), EXT-CLOUD (order management), dc-1-invapp' },
  pharmacy_app: { title: 'Pharmacy application availability', siteKinds: ['pharmacy'], dependsOn: 'rx rxws, rx sw, rx rtr (WAN1 or WAN2), dc-1-fw, dc-1-rxapp, EXT-EDR (workstation agent)' },
  rx_processing: { title: 'Prescription processing (claims adjudication)', siteKinds: ['pharmacy'], dependsOn: 'pharmacy_app path + EXT-CLAIMS' },
  pharmacy_inventory: { title: 'Pharmacy inventory connectivity (wholesaler orders, stock)', siteKinds: ['pharmacy'], dependsOn: 'rx sw, rx rtr (WAN), dc-1-invapp' },
};

/** SIMULATED revenue at risk per site per hour of full outage, USD. Degraded service counts DEGRADED_FACTOR of it. */
export const IMPACT_USD_PER_SITE_HOUR: Record<Service, number> = {
  payments: 9000,
  inventory: 600,
  store_connectivity: 0,
  fulfilment: 25000,
  pharmacy_app: 1500,
  rx_processing: 2500,
  pharmacy_inventory: 300,
};
export const DEGRADED_FACTOR = 0.3;

export type Severity = 'outage' | 'degraded' | 'none';

/** Revenue at risk for a set of services across a set of sites, over hours, at a severity. Integer USD. */
export function impactUsd(services: Service[], sites: string[], hours: number, severity: Severity): number {
  if (severity === 'none') return 0;
  const f = severity === 'outage' ? 1 : DEGRADED_FACTOR;
  let total = 0;
  for (const svc of new Set(services)) {
    const rate = IMPACT_USD_PER_SITE_HOUR[svc];
    if (!rate) continue;
    for (const site of new Set(sites)) {
      const s = SITES.find((x) => x.id === site);
      if (s && SERVICES[svc].siteKinds.includes(s.kind)) total += rate * hours * f;
    }
  }
  return Math.round(total);
}

export type Priority = 'P1' | 'P2' | 'P3' | 'P4';

/** The recovery-priority policy every engine is given, and the ground truth is labelled with. */
export const PRIORITY_POLICY = `P1: prescription processing or the pharmacy application is down at any pharmacy (patient care), OR card payments are down at 2 or more stores, OR fulfilment is down at a distribution centre.
P2: an outage of one business service at one site (other than the P1 cases), OR any degradation with revenue at risk of USD 5,000 per hour or more.
P3: degradation with revenue at risk under USD 5,000 per hour.
P4: no business service is affected (a redundant path carried the load, or the alarm was expected load).`;

export function priorityFor(services: Service[], sites: string[], severity: Severity, hours = 1): Priority {
  if (severity === 'none' || services.length === 0) return 'P4';
  const kinds = (svc: Service) => sites.filter((s) => SERVICES[svc].siteKinds.includes(SITES.find((x) => x.id === s)?.kind ?? 'store'));
  if (severity === 'outage') {
    if ((services.includes('rx_processing') || services.includes('pharmacy_app')) && kinds('rx_processing').length > 0) return 'P1';
    if (services.includes('payments') && kinds('payments').length >= 2) return 'P1';
    if (services.includes('fulfilment') && kinds('fulfilment').length >= 1) return 'P1';
    return 'P2';
  }
  return impactUsd(services, sites, 1, severity) >= 5000 ? 'P2' : 'P3';
}

export const ROOT_CAUSES = [
  'isp_outage', 'config_change', 'failing_optic', 'saturated_link', 'power_environment',
  'upstream_payment_processor', 'upstream_cloud', 'upstream_software_update', 'upstream_clearinghouse', 'expected_load',
] as const;
export type RootCause = (typeof ROOT_CAUSES)[number];
