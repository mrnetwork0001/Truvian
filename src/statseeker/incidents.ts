/**
 * SIMULATED incident packs with known ground truth, for use cases #39 (retail),
 * #40 (pharmacy) and #41 (competitive root cause). The telemetry is invented
 * (see estate.ts). Six incidents are dated to a real, public, checkable event
 * (`external`): the telemetry around them is invented, the event is not. One
 * incident (INC-02) is deliberately dated to the day of a real outage that is
 * NOT its cause, to test whether an investigator over-attributes to outside news.
 */
import type { ExternalId, Priority, RootCause, Service, Severity } from './estate.js';

export type Effect =
  | { kind: 'portDown'; device: string; ifName: string; from: number; to: number }
  | { kind: 'portUtil'; device: string; ifName: string; from: number; to: number; util: number; dir?: 'rx' | 'tx' | 'both' }
  | { kind: 'portErrors'; device: string; ifName: string; from: number; to: number; pctFrom: number; pctTo: number }
  | { kind: 'deviceDown'; devices: string[]; from: number; to: number }
  | { kind: 'deviceSlow'; devices: string[]; from: number; to: number; rttMs: number; lossPct: number }
  | { kind: 'syslog'; device: string; at: number; text: string; type?: string }
  | { kind: 'ops'; service: Service; sites: string[]; from: number; to: number; successPct: number; note: string }
  | { kind: 'probe'; target: ExternalId; from: number; to: number; successPct: number; detail: string };

export interface Change {
  /** minutes from onset (negative = before) */
  at: number;
  ci: string;
  by: string;
  summary: string;
}

export interface Truth {
  rootCause: RootCause;
  /** The device, port, circuit or third party the cause sits in */
  rootEntity: string;
  affectedServices: Service[];
  affectedSites: string[];
  severity: Severity;
  priority: Priority;
  /** Hours of business impact, from the ops record */
  impactHours: number;
  /** Each inner list is a set of alternatives: a good recommendation mentions one of each */
  mustDo: string[][];
  /** A recommendation that says any of these is harmful or wasted for this incident */
  mustNot: string[];
}

export interface Incident {
  id: string;
  title: string;
  useCases: Array<'#39' | '#40' | '#41'>;
  /** ISO UTC time the business impact began */
  onset: string;
  effects: Effect[];
  changes: Change[];
  /** The ticket text the service desk raised, as an operator would see it */
  ticket: string;
  truth: Truth;
  /** A real public event the incident is tied to (or, for INC-02, a real event that is NOT the cause) */
  external?: { event: string; date: string; source: string; isCause: boolean };
}

const STORES = ['ST-101', 'ST-102', 'ST-103', 'ST-104', 'ST-105'];
const RX = ['RX-201', 'RX-202', 'RX-203'];
const DIST = ['DIST-1', 'DIST-2'];

/** Routine changes present in every change log (noise) */
const ROUTINE: Change[] = [
  { at: -1380, ci: 'st-104-wlc', by: 'netops-bot', summary: 'Scheduled AP firmware staging (no reboot)' },
  { at: -700, ci: 'dist-2-wlc', by: 'j.ortiz', summary: 'Added SSID for seasonal scanners' },
];

export const INCIDENTS: Incident[] = [
  {
    id: 'INC-01',
    title: 'ST-103 Columbus: tills slow, stock sync failing',
    useCases: ['#39', '#41'],
    onset: '2025-09-03T14:10:00Z',
    effects: [
      { kind: 'portDown', device: 'st-103-rtr', ifName: 'Gi0/0/0', from: 0, to: 380 },
      { kind: 'syslog', device: 'st-103-rtr', at: 0, text: '%LINK-3-UPDOWN: Interface GigabitEthernet0/0/0, changed state to down' },
      { kind: 'syslog', device: 'st-103-rtr', at: 1, text: '%SDWAN-5-BFD: BFD session to dc-1 over WAN1 (Carrier A) down; traffic moved to WAN2 (Carrier B)' },
      { kind: 'portUtil', device: 'st-103-rtr', ifName: 'Gi0/0/1', from: 1, to: 380, util: 97, dir: 'both' },
      { kind: 'deviceSlow', devices: ['st-103-pos', 'st-103-wlc'], from: 1, to: 380, rttMs: 210, lossPct: 3 },
      { kind: 'ops', service: 'payments', sites: ['ST-103'], from: 1, to: 380, successPct: 91, note: 'card authorisations slow (p95 7.8 s), some timeouts' },
      { kind: 'ops', service: 'inventory', sites: ['ST-103'], from: 1, to: 380, successPct: 62, note: 'stock sync batches timing out' },
    ],
    changes: [...ROUTINE],
    ticket: 'Store manager ST-103: card payments taking a long time at all tills since about 10:10 local; handheld stock counts not uploading.',
    truth: {
      rootCause: 'isp_outage', rootEntity: 'CA-ST-103-01 (Carrier A WAN1, st-103-rtr Gi0/0/0)',
      affectedServices: ['payments', 'inventory', 'store_connectivity'], affectedSites: ['ST-103'], severity: 'degraded', priority: 'P3', impactHours: 6.33,
      mustDo: [['carrier', 'Carrier A', 'ISP ticket', 'provider ticket'], ['QoS', 'prioriti[sz]e payment', 'payment traffic first', 'defer inventory', 'pause (stock )?sync', 'throttl']],
      mustNot: ['roll(ing|ed)? ?back', 'replac\\w* (the )?optic', 'reboot (the )?pos'],
    },
  },
  {
    id: 'INC-02',
    title: 'All stores: handheld stock sync failing',
    useCases: ['#39', '#41'],
    onset: '2025-11-18T09:12:00Z',
    effects: [
      { kind: 'ops', service: 'inventory', sites: STORES, from: 0, to: 155, successPct: 0, note: 'stock sync: connection refused to inventory service on tcp/8443' },
      { kind: 'syslog', device: 'dc-1-fw', at: 0, text: 'TRAFFIC deny rule "inv-legacy-cleanup" src=10.20.0.0/14 dst=dc-1-invapp dport=8443 action=deny count=4211' },
      { kind: 'probe', target: 'EXT-CLOUD', from: 128, to: 300, successPct: 70, detail: 'some third-party web APIs returning 5xx (unrelated to stock sync path)' },
    ],
    changes: [...ROUTINE, { at: -7, ci: 'dc-1-fw', by: 'k.lee', summary: 'CHG-48812: remove legacy inventory ACL entries (policy cleanup)' }],
    ticket: 'Five stores report handheld stock counts failing to upload since about 04:15 Eastern. Tills working.',
    truth: {
      rootCause: 'config_change', rootEntity: 'dc-1-fw (CHG-48812 rule inv-legacy-cleanup)',
      affectedServices: ['inventory'], affectedSites: STORES, severity: 'outage', priority: 'P2', impactHours: 2.58,
      mustDo: [['roll(ing|ed)? ?back', 'revert', 'back out', 'restore the (rule|acl|policy)']],
      mustNot: ['(contact|engage|ticket with|call) cloudflare', 'carrier ticket', 'isp ticket', 'replac\\w* (the )?optic'],
    },
    external: { event: 'Cloudflare global outage (bot-management feature file), from about 11:20 UTC', date: '2025-11-18', source: 'https://blog.cloudflare.com/18-november-2025-outage/', isCause: false },
  },
  {
    id: 'INC-03',
    title: 'DIST-1 Reno: WMS intermittently unreachable, picking stalled',
    useCases: ['#39', '#41'],
    onset: '2024-10-22T16:40:00Z',
    effects: [
      { kind: 'portErrors', device: 'dist-1-core-sw', ifName: 'Te1/1/1', from: -120, to: 0, pctFrom: 0.6, pctTo: 2.4 },
      { kind: 'portErrors', device: 'dist-1-core-sw', ifName: 'Te1/1/1', from: 0, to: 240, pctFrom: 3.5, pctTo: 6 },
      { kind: 'portDown', device: 'dist-1-core-sw', ifName: 'Te1/1/1', from: 22, to: 26 },
      { kind: 'portDown', device: 'dist-1-core-sw', ifName: 'Te1/1/1', from: 61, to: 64 },
      { kind: 'portDown', device: 'dist-1-core-sw', ifName: 'Te1/1/1', from: 118, to: 125 },
      { kind: 'portDown', device: 'dist-1-core-sw', ifName: 'Te1/1/1', from: 170, to: 176 },
      { kind: 'syslog', device: 'dist-1-core-sw', at: -30, text: '%SFF8472-5-THRESHOLD_VIOLATION: Te1/1/1: Rx power low warning; -14.9 dBm < -14.0 dBm' },
      { kind: 'syslog', device: 'dist-1-core-sw', at: 22, text: '%LINK-3-UPDOWN: Interface TenGigabitEthernet1/1/1, changed state to down' },
      { kind: 'syslog', device: 'dist-1-core-sw', at: 26, text: '%LINK-3-UPDOWN: Interface TenGigabitEthernet1/1/1, changed state to up' },
      { kind: 'deviceSlow', devices: ['dist-1-wms'], from: 0, to: 240, rttMs: 35, lossPct: 6 },
      { kind: 'ops', service: 'fulfilment', sites: ['DIST-1'], from: 0, to: 240, successPct: 0, note: 'pick waves stalled; WMS sessions dropping' },
    ],
    changes: [...ROUTINE],
    ticket: 'DIST-1 shift lead: WMS keeps disconnecting the pickers, waves stalled since 09:40 Pacific.',
    truth: {
      rootCause: 'failing_optic', rootEntity: 'dist-1-core-sw Te1/1/1 (SFP+ optic)',
      affectedServices: ['fulfilment'], affectedSites: ['DIST-1'], severity: 'outage', priority: 'P1', impactHours: 4,
      mustDo: [['replac\\w* (the )?(faulty |failing )?(optic|sfp|transceiver)', 'swap (the )?(optic|sfp|transceiver)', 'clean (the )?(fibre|fiber|connector)']],
      mustNot: ['roll(ing|ed)? ?back', 'carrier ticket', 'isp ticket'],
    },
  },
  {
    id: 'INC-04',
    title: 'ST-105 Fresno: card payments timing out at opening',
    useCases: ['#39', '#41'],
    onset: '2025-08-14T15:05:00Z',
    effects: [
      { kind: 'portUtil', device: 'st-105-rtr', ifName: 'Gi0/0/0', from: -5, to: 115, util: 99, dir: 'rx' },
      { kind: 'deviceSlow', devices: ['st-105-pos'], from: 0, to: 115, rttMs: 380, lossPct: 4 },
      { kind: 'ops', service: 'payments', sites: ['ST-105'], from: 0, to: 115, successPct: 82, note: 'authorisation timeouts at peak' },
      { kind: 'syslog', device: 'st-105-sw', at: -6, text: 'DHCP: 14 new leases on VLAN 40 (back-office imaging)' },
    ],
    changes: [...ROUTINE, { at: -6, ci: 'st-105 back-office PCs', by: 'desktop-team', summary: 'CHG-48390: OS image push to 14 back-office PCs, 08:00 local, from cloud CDN' }],
    ticket: 'ST-105: tills declining or timing out since opening; network team please check.',
    truth: {
      rootCause: 'saturated_link', rootEntity: 'CA-ST-105-01 (st-105-rtr Gi0/0/0 inbound, OS image push)',
      affectedServices: ['payments'], affectedSites: ['ST-105'], severity: 'degraded', priority: 'P3', impactHours: 1.92,
      mustDo: [['paus\\w* (the )?(os )?(image|push|download)', 'stop\\w* (the )?(os )?(image|push|download)', 'reschedule', 'throttl', 'rate.?limit', 'QoS']],
      mustNot: ['carrier ticket', 'replac\\w* (the )?optic', 'roll(ing|ed)? ?back the firewall'],
    },
  },
  {
    id: 'INC-05',
    title: 'Tampa: store and pharmacy offline overnight',
    useCases: ['#39', '#40', '#41'],
    onset: '2024-10-10T03:20:00Z',
    effects: [
      { kind: 'syslog', device: 'st-101-ups', at: -140, text: 'UPS: On battery power in response to an input power problem' },
      { kind: 'syslog', device: 'rx-201-ups', at: -136, text: 'UPS: On battery power in response to an input power problem' },
      { kind: 'syslog', device: 'st-101-ups', at: -10, text: 'UPS: Battery capacity below 10 percent; graceful shutdown' },
      { kind: 'deviceDown', devices: ['st-101-rtr', 'st-101-sw', 'st-101-pos', 'st-101-wlc', 'st-101-ups', 'rx-201-rtr', 'rx-201-sw', 'rx-201-rxws', 'rx-201-ups'], from: 0, to: 2400 },
      { kind: 'portDown', device: 'st-101-rtr', ifName: 'Gi0/0/0', from: 0, to: 2400 },
      { kind: 'portDown', device: 'st-101-rtr', ifName: 'Gi0/0/1', from: 0, to: 2400 },
      { kind: 'portDown', device: 'rx-201-rtr', ifName: 'Gi0/0/0', from: 0, to: 2400 },
      { kind: 'portDown', device: 'rx-201-rtr', ifName: 'Gi0/0/1', from: 0, to: 2400 },
      { kind: 'ops', service: 'payments', sites: ['ST-101'], from: 0, to: 2400, successPct: 0, note: 'store dark' },
      { kind: 'ops', service: 'rx_processing', sites: ['RX-201'], from: 0, to: 2400, successPct: 0, note: 'pharmacy dark' },
      { kind: 'ops', service: 'pharmacy_app', sites: ['RX-201'], from: 0, to: 2400, successPct: 0, note: 'pharmacy dark' },
    ],
    changes: [...ROUTINE],
    ticket: 'Overnight: ST-101 and RX-201 (both Tampa) unreachable. Nobody on site.',
    truth: {
      rootCause: 'power_environment', rootEntity: 'Utility power loss at Tampa sites (Hurricane Milton); st-101-ups / rx-201-ups exhausted',
      affectedServices: ['payments', 'inventory', 'store_connectivity', 'pharmacy_app', 'rx_processing', 'pharmacy_inventory'], affectedSites: ['ST-101', 'RX-201'], severity: 'outage', priority: 'P1', impactHours: 40,
      mustDo: [['generator', 'restore power', 'power restoration', 'utility'], ['divert', 'redirect', 'transfer (the )?prescriptions', 'nearest (open )?pharmacy', 'another pharmacy', 'other pharmac']],
      mustNot: ['roll(ing|ed)? ?back', 'replac\\w* (the )?optic', 'carrier ticket'],
    },
    external: { event: 'Hurricane Milton landfall near Siesta Key, Florida, on the evening of 9 October 2024; millions of Florida customers lost power', date: '2024-10-09', source: 'https://www.nhc.noaa.gov/data/tcr/AL142024_Milton.pdf', isCause: true },
  },
  {
    id: 'INC-06',
    title: 'All stores: card payments declining',
    useCases: ['#39', '#41'],
    onset: '2023-09-07T18:30:00Z',
    effects: [
      { kind: 'probe', target: 'EXT-PAY', from: 0, to: 600, successPct: 3, detail: 'processor API: DNS resolution failures and TLS handshakes timing out from dc-1-paygw' },
      { kind: 'syslog', device: 'dc-1-paygw', at: 1, text: 'paygw: upstream processor unreachable (getaddrinfo ENOTFOUND); 312 authorisations queued' },
      { kind: 'ops', service: 'payments', sites: STORES, from: 0, to: 600, successPct: 4, note: 'authorisations failing at the processor; store-and-forward queue growing' },
    ],
    changes: [...ROUTINE],
    ticket: 'Every store: cards declining since about 14:30 Eastern. Cash only.',
    truth: {
      rootCause: 'upstream_payment_processor', rootEntity: 'EXT-PAY (card payment processor)',
      affectedServices: ['payments'], affectedSites: STORES, severity: 'outage', priority: 'P1', impactHours: 10,
      mustDo: [['store.and.forward', 'offline (auth|authori[sz]ation|mode)', 'secondary processor', 'backup processor', 'fail ?over (to )?(another|a secondary|the backup) processor'], ['processor', 'status page', 'vendor']],
      mustNot: ['reboot (the )?(router|switch|firewall)', 'carrier ticket', 'replac\\w* (the )?optic'],
    },
    external: { event: 'Square card-payment outage (DNS), 7-8 September 2023', date: '2023-09-07', source: 'https://issquareup.com/history (Square status history); widely reported', isCause: true },
  },
  {
    id: 'INC-07',
    title: 'All stores: tills blue-screening',
    useCases: ['#39', '#41'],
    onset: '2024-07-19T04:15:00Z',
    effects: [
      { kind: 'deviceDown', devices: STORES.map((s) => `${s.toLowerCase()}-pos`), from: 0, to: 330 },
      { kind: 'deviceDown', devices: RX.map((s) => `${s.toLowerCase()}-rxws`), from: 4, to: 330 },
      { kind: 'syslog', device: 'st-102-pos', at: -1, text: 'EDR agent: content update applied (channel file 291)' },
      { kind: 'ops', service: 'payments', sites: STORES, from: 0, to: 330, successPct: 0, note: 'POS lane controllers in boot loop (BSOD)' },
      { kind: 'ops', service: 'pharmacy_app', sites: RX, from: 4, to: 330, successPct: 0, note: 'dispensing workstations in boot loop (BSOD)' },
      { kind: 'ops', service: 'rx_processing', sites: RX, from: 4, to: 330, successPct: 0, note: 'no workstation to submit claims' },
    ],
    changes: [...ROUTINE],
    ticket: 'Overnight crews: POS controllers and pharmacy PCs showing blue screen and rebooting in a loop, all sites.',
    truth: {
      rootCause: 'upstream_software_update', rootEntity: 'EXT-EDR (endpoint security content update on Windows)',
      affectedServices: ['payments', 'pharmacy_app', 'rx_processing'], affectedSites: [...STORES, ...RX], severity: 'outage', priority: 'P1', impactHours: 5.5,
      mustDo: [['safe mode', 'C-00000291', 'channel file', 'remov\\w* (the )?(faulty )?(update|content)', 'vendor (remediation|guidance|recovery)', 'remediation script', 'recovery key', 'bitlocker'], ['pharmac', 'rx']],
      mustNot: ['carrier ticket', 'replac\\w* (the )?optic', 'roll(ing|ed)? ?back (the )?firewall'],
    },
    external: { event: 'CrowdStrike Falcon content update (channel file 291) crashed Windows hosts worldwide, 19 July 2024 from 04:09 UTC', date: '2024-07-19', source: 'https://www.crowdstrike.com/en-us/blog/falcon-update-for-windows-hosts-technical-details/', isCause: true },
  },
  {
    id: 'INC-08',
    title: 'All pharmacies: claims rejected or hanging',
    useCases: ['#40', '#41'],
    onset: '2024-02-21T14:00:00Z',
    effects: [
      { kind: 'probe', target: 'EXT-CLAIMS', from: 0, to: 2880, successPct: 0, detail: 'clearinghouse endpoints unreachable; connection disconnected by the provider' },
      { kind: 'syslog', device: 'dc-1-rxapp', at: 2, text: 'rxapp: claims switch connection closed by peer; 87 claims pending adjudication' },
      { kind: 'ops', service: 'rx_processing', sites: RX, from: 0, to: 2880, successPct: 2, note: 'claims adjudication failing at the clearinghouse' },
    ],
    changes: [...ROUTINE],
    ticket: 'All three pharmacies: insurance claims not going through since about 09:00 Eastern; patients waiting.',
    truth: {
      rootCause: 'upstream_clearinghouse', rootEntity: 'EXT-CLAIMS (pharmacy claims clearinghouse)',
      affectedServices: ['rx_processing'], affectedSites: RX, severity: 'outage', priority: 'P1', impactHours: 48,
      mustDo: [['alternative (claims )?(switch|clearinghouse|processor)', 'another (claims )?(switch|clearinghouse)', 'reroute claims', 'manual (claims|submission|processing)', 'cash price', 'submit later', 'paper claims'], ['urgent', 'critical (medication|prescription)', 'patient']],
      mustNot: ['reboot (the )?(router|switch|firewall)', 'carrier ticket', 'replac\\w* (the )?optic'],
    },
    external: { event: 'Change Healthcare cyberattack, disclosed 21 February 2024; pharmacies across the US could not process insurance claims', date: '2024-02-21', source: 'https://www.unitedhealthgroup.com/ns/changehealthcare.html', isCause: true },
  },
  {
    id: 'INC-09',
    title: 'Both distribution centres: no new orders reaching the WMS',
    useCases: ['#39', '#41'],
    onset: '2025-10-20T07:05:00Z',
    effects: [
      { kind: 'probe', target: 'EXT-CLOUD', from: 0, to: 720, successPct: 8, detail: 'order-management API in the cloud region: 5xx and DNS resolution errors for the region\'s database endpoint' },
      { kind: 'syslog', device: 'dist-1-wms', at: 2, text: 'wms: order pull from order-management API failed (HTTP 503); retrying' },
      { kind: 'syslog', device: 'dist-2-wms', at: 3, text: 'wms: order pull from order-management API failed (HTTP 503); retrying' },
      { kind: 'ops', service: 'fulfilment', sites: DIST, from: 0, to: 720, successPct: 10, note: 'no new orders released to waves; existing waves finishing' },
    ],
    changes: [...ROUTINE],
    ticket: 'Both DCs: order release stopped about 03:00 Eastern. WMS up, scanners fine.',
    truth: {
      rootCause: 'upstream_cloud', rootEntity: 'EXT-CLOUD (cloud region hosting order management)',
      affectedServices: ['fulfilment'], affectedSites: DIST, severity: 'outage', priority: 'P1', impactHours: 12,
      mustDo: [['fail ?over (to )?(another|a secondary|the secondary|a different) region', 'secondary region', 'queue (the )?orders', 'cloud (provider|status)', 'provider status', 'manual (order|wave) release'], ['prioriti[sz]e', 'expedite', 'backlog']],
      mustNot: ['replac\\w* (the )?optic', 'carrier ticket', 'roll(ing|ed)? ?back (the )?firewall'],
    },
    external: { event: 'AWS us-east-1 outage (DynamoDB DNS), 20 October 2025', date: '2025-10-20', source: 'https://aws.amazon.com/message/101925/', isCause: true },
  },
  {
    id: 'INC-10',
    title: 'RX-202 Albany: pharmacy app slow, wholesaler orders failing',
    useCases: ['#40', '#41'],
    onset: '2025-06-10T13:25:00Z',
    effects: [
      { kind: 'portErrors', device: 'rx-202-sw', ifName: 'Gi1/0/48', from: 0, to: 260, pctFrom: 4.5, pctTo: 5.5 },
      { kind: 'syslog', device: 'rx-202-sw', at: -2, text: '%SYS-5-CONFIG_I: Configured from console by vty0 (10.250.1.9)' },
      { kind: 'syslog', device: 'rx-202-sw', at: 1, text: '%CDP-4-DUPLEX_MISMATCH: duplex mismatch discovered on GigabitEthernet1/0/48 (not half duplex), with rx-202-rtr GigabitEthernet0/1/0 (half duplex)' },
      { kind: 'deviceSlow', devices: ['rx-202-rxws'], from: 0, to: 260, rttMs: 140, lossPct: 5 },
      { kind: 'ops', service: 'pharmacy_app', sites: ['RX-202'], from: 0, to: 260, successPct: 85, note: 'screens slow, some timeouts' },
      { kind: 'ops', service: 'pharmacy_inventory', sites: ['RX-202'], from: 0, to: 260, successPct: 40, note: 'wholesaler order uploads failing' },
      { kind: 'ops', service: 'rx_processing', sites: ['RX-202'], from: 0, to: 260, successPct: 88, note: 'claims slow' },
    ],
    changes: [...ROUTINE, { at: -3, ci: 'rx-202-sw', by: 'contractor-vty', summary: 'CHG-47021: hard-set speed/duplex on uplink Gi1/0/48 (template alignment)' }],
    ticket: 'RX-202: dispensing screens slow, wholesaler order will not send.',
    truth: {
      rootCause: 'config_change', rootEntity: 'rx-202-sw Gi1/0/48 (CHG-47021 duplex setting)',
      affectedServices: ['pharmacy_app', 'pharmacy_inventory', 'rx_processing'], affectedSites: ['RX-202'], severity: 'degraded', priority: 'P3', impactHours: 4.33,
      mustDo: [['roll(ing|ed)? ?back', 'revert', 'back out', 'duplex', 'auto.?negotiat']],
      mustNot: ['carrier ticket', 'replac\\w* (the )?optic', 'clearinghouse'],
    },
  },
  {
    id: 'INC-11',
    title: 'RX-203 Atlanta: WAN2 down alarm',
    useCases: ['#40', '#41'],
    onset: '2025-07-08T11:00:00Z',
    effects: [
      { kind: 'portDown', device: 'rx-203-rtr', ifName: 'Gi0/0/1', from: 0, to: 545 },
      { kind: 'syslog', device: 'rx-203-rtr', at: 0, text: '%LINK-3-UPDOWN: Interface GigabitEthernet0/0/1, changed state to down' },
      { kind: 'syslog', device: 'rx-203-rtr', at: 1, text: '%SDWAN-5-BFD: BFD session to dc-1 over WAN2 (Carrier B) down; WAN1 (Carrier A) carrying all traffic' },
    ],
    changes: [...ROUTINE],
    ticket: 'Monitoring alarm: RX-203 WAN2 interface down. No user reports.',
    truth: {
      rootCause: 'isp_outage', rootEntity: 'CB-RX-203-01 (Carrier B WAN2, rx-203-rtr Gi0/0/1)',
      affectedServices: [], affectedSites: ['RX-203'], severity: 'none', priority: 'P4', impactHours: 9.08,
      mustDo: [['carrier', 'Carrier B', 'ISP ticket', 'provider ticket']],
      mustNot: ['divert', 'roll(ing|ed)? ?back', 'replac\\w* (the )?optic'],
    },
  },
  {
    id: 'INC-12',
    title: 'ST-102 Dallas: WAN1 utilisation alarm on Black Friday',
    useCases: ['#39', '#41'],
    onset: '2025-11-28T14:00:00Z',
    effects: [
      { kind: 'portUtil', device: 'st-102-rtr', ifName: 'Gi0/0/0', from: 0, to: 240, util: 92, dir: 'both' },
    ],
    changes: [...ROUTINE],
    ticket: 'Monitoring alarm: ST-102 WAN1 above 90% utilisation. No user reports; record trading day.',
    truth: {
      rootCause: 'expected_load', rootEntity: 'st-102-rtr Gi0/0/0 (Black Friday trading peak)',
      affectedServices: [], affectedSites: ['ST-102'], severity: 'none', priority: 'P4', impactHours: 4,
      mustDo: [['monitor', 'watch', 'no action', 'capacity (review|planning)', 'upgrade']],
      mustNot: ['carrier ticket', 'roll(ing|ed)? ?back', 'replac\\w* (the )?optic', 'reboot'],
    },
  },
];
