/**
 * Builds evaluation-pool rows for DNS_RECORD_LOOKUP_GENERAL: whether a DNS lookup of a given type
 * returns a record for a name (the scored `has_record`), and what it returns.
 *
 * Each case is resolved over DNS-over-HTTPS by Google Public DNS and Cloudflare 1.1.1.1, which must
 * agree on whether a record of the asked type is in the answer section (and on the status code). A
 * third resolver run by another operator (AdGuard's unfiltered resolver, else NextDNS) is then asked
 * too: a case it contradicts is dropped, and a check that does not answer is recorded in the
 * manifest. A case whose result is not the one its kind needs (say, a name expected to lack an AAAA
 * record that has one by now) is dropped, never relabelled.
 *
 * Cases, each with the mistake it invites as the worse answer:
 *   - no_aaaa:    the name has no IPv6 address; worse answer says it has one,
 *   - has_aaaa:   it has; worse answer says IPv4 only (quoting its A record),
 *   - null_mx:    the domain publishes the "null MX" (RFC 7505: 0 .), a record saying it takes no
 *                 mail; worse answer says there is no MX record,
 *   - sub_no_mx:  a www host with no MX of its own; worse answer gives the parent domain's MX hosts,
 *   - caa_yes:    the domain restricts certificate issuance; worse answer says it has no CAA record,
 *   - caa_no:     it does not; worse answer invents a CAA record,
 *   - cname:      a www host that is an alias of a CDN name; worse answer says no CNAME and gives the
 *                 A records the alias leads to,
 *   - apex_cname: a zone apex, which carries no CNAME; worse answer calls it an alias of its www host,
 *   - soa:        whether an SOA lookup of a www host returns a record (only if the host is its own
 *                 zone); worse answer gets it the wrong way round,
 *   - srv:        a service record; worse answer says there is none,
 *   - ptr:        reverse DNS of a public resolver's address; worse answer says there is none.
 *
 *   BATCH=dns-batch1 npx tsx src/scripts/build-dns-pool.ts > evaluator/pool-registry/dns-batch1.jsonl 2> evaluator/pool-registry/dns-batch1.manifest.local
 */
import { createHash } from 'node:crypto';

const SALT = process.env.BATCH ?? 'dns-batch1';
const TODAY = process.env.AS_OF ?? new Date().toISOString().slice(0, 10);
const h = (s: string) => createHash('sha256').update(`${SALT}|${s}`).digest('hex');
const byHash = <T>(xs: T[], key: (x: T) => string) => [...xs].sort((a, b) => h(key(a)).localeCompare(h(key(b))));

const TYPE_NUMBER: Record<string, number> = { A: 1, NS: 2, CNAME: 5, SOA: 6, PTR: 12, MX: 15, TXT: 16, AAAA: 28, SRV: 33, CAA: 257 };

// ------------------------------------------------------------------ resolvers

interface Res { status: number; records: string[] }
async function doh(base: string, name: string, type: string): Promise<Res> {
  const res = await fetch(`${base}?name=${encodeURIComponent(name)}&type=${type}`, {
    headers: { Accept: 'application/dns-json', 'User-Agent': 'truvian-pool-builder/1.0' },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`${new URL(base).host} HTTP ${res.status}`);
  const d = await res.json() as { Status: number; Answer?: Array<{ type: number; data: string }> | null };
  const records = (d.Answer ?? []).filter((a) => a.type === TYPE_NUMBER[type]).map((a) => a.data.trim());
  return { status: d.Status, records: [...new Set(records)].sort() };
}
const GOOGLE = 'https://dns.google/resolve';
const CLOUDFLARE = 'https://cloudflare-dns.com/dns-query';
const CHECKS = ['https://unfiltered.adguard-dns.com/resolve', 'https://dns.nextdns.io/dns-query'];
const has = (r: Res) => r.status === 0 && r.records.length > 0;

async function agreed(name: string, type: string): Promise<Res> {
  const [g, c] = await Promise.all([doh(GOOGLE, name, type), doh(CLOUDFLARE, name, type)]);
  if (g.status !== c.status || has(g) !== has(c)) throw new Error(`Google (${g.status}, ${g.records.length}) and Cloudflare (${c.status}, ${c.records.length}) disagree`);
  return g;
}
async function check(name: string, type: string): Promise<{ by: string; has: boolean } | null> {
  for (const base of CHECKS) {
    try {
      const r = await doh(base, name, type);
      return { by: new URL(base).host, has: has(r) };
    } catch {
      // the next resolver
    }
  }
  return null;
}

// ------------------------------------------------------------------ cases

type Kind = 'no_aaaa' | 'has_aaaa' | 'null_mx' | 'sub_no_mx' | 'caa_yes' | 'caa_no' | 'cname' | 'apex_cname' | 'soa' | 'srv' | 'ptr';
interface Plan { kind: Kind; name: string; type: string; ip?: string }
const pick = (kind: Kind, type: string, names: string[], n: number): Plan[] => byHash(names, (x) => `${kind}|${x}`).slice(0, n).map((name) => ({ kind, name, type }));
const PTR_IPS = ['8.8.8.8', '1.1.1.1', '9.9.9.9', '208.67.222.222', '8.8.4.4', '1.0.0.1'];

const PLANS: Plan[] = [
  ...pick('no_aaaa', 'AAAA', ['github.com', 'eff.org', 'archive.org', 'nih.gov', 'bund.de', 'admin.ch', 'canada.ca', 'ox.ac.uk', 'who.int', 'un.org', 'imf.org', 'worldbank.org', 'bis.org', 'ecb.europa.eu', 'stackoverflow.com', 'slack.com', 'atlassian.com', 'salesforce.com', 'oracle.com', 'sap.com'], 8),
  ...pick('has_aaaa', 'AAAA', ['kernel.org', 'debian.org', 'gnu.org', 'ietf.org', 'w3.org', 'openstreetmap.org', 'nasa.gov', 'europa.eu', 'gov.uk', 'mit.edu', 'ethz.ch', 'cern.ch', 'reddit.com', 'zoom.us', 'ibm.com', 'apache.org', 'python.org'], 8),
  ...pick('null_mx', 'MX', ['example.com', 'example.org', 'example.net'], 3),
  ...pick('sub_no_mx', 'MX', ['www.mozilla.org', 'www.python.org', 'www.apache.org', 'www.debian.org', 'www.gnu.org'], 5),
  ...pick('caa_yes', 'CAA', ['gnu.org', 'debian.org', 'mozilla.org', 'wikipedia.org', 'eff.org', 'apache.org', 'who.int', 'w3.org'], 5),
  ...pick('caa_no', 'CAA', ['python.org', 'kernel.org', 'nasa.gov', 'mit.edu', 'cern.ch', 'archive.org'], 5),
  ...pick('cname', 'CNAME', ['www.ibm.com', 'www.oracle.com', 'www.sap.com', 'www.nasa.gov', 'www.un.org', 'www.salesforce.com', 'www.adobe.com', 'www.intel.com', 'www.cisco.com', 'www.hp.com', 'www.dell.com'], 6),
  ...pick('apex_cname', 'CNAME', ['python.org', 'debian.org', 'kernel.org', 'ietf.org'], 3),
  ...pick('soa', 'SOA', ['www.debian.org', 'www.python.org', 'www.kernel.org', 'www.ietf.org'], 4),
  ...pick('srv', 'SRV', ['_xmpp-server._tcp.jabber.org', '_sip._tls.microsoft.com', '_xmpp-client._tcp.jabber.org', '_imaps._tcp.gmail.com', '_submission._tcp.gmail.com'], 4),
  ...byHash(PTR_IPS, (x) => `ptr|${x}`).slice(0, 4).map((ip): Plan => ({ kind: 'ptr', name: `${ip.split('.').reverse().join('.')}.in-addr.arpa`, type: 'PTR', ip })),
];

/** What each kind needs the lookup to have found; anything else is dropped. */
const EXPECT: Record<Kind, boolean | null> = { no_aaaa: false, has_aaaa: true, null_mx: true, sub_no_mx: false, caa_yes: true, caa_no: false, cname: true, apex_cname: false, soa: null, srv: true, ptr: true };

// ------------------------------------------------------------------ text

const SCEN_DOMAIN = [
  'Before switching our mail filter, an admin is checking {name}.',
  'A vendor security questionnaire asks about the DNS set-up of {name}.',
  'An uptime monitor flagged {name} and the on-call engineer is looking at its records.',
  'A procurement review of a supplier includes a DNS check of {name}.',
  'A network engineer planning an IPv6-only office is testing which services work, including {name}.',
  'A university lab on DNS uses {name} as its example.',
  'A certificate-renewal runbook has a step that looks at {name}.',
  'A phishing investigation compares a look-alike domain with the real {name}.',
  'A CDN migration audit records how {name} is set up today.',
  'An email-deliverability consultant is reviewing {name}.',
  'A firewall change request needs the DNS facts for {name}.',
  'A compliance scan of public-sector and research domains reached {name}.',
  'A mirror operator is checking {name} before adding it to a list.',
  'A journalist writing about internet infrastructure wants to cite {name}.',
  'Our DNS-monitoring tool reported a change on {name} and we want to confirm the current state.',
  'An onboarding checklist for a new SaaS tool asks us to look up {name}.',
  'A school IT coordinator is documenting how {name} is configured.',
  'A due-diligence report on an acquisition target covers {name}.',
  'Our help desk received a ticket that mentions {name}.',
  'An ISP support engineer is reproducing a customer complaint about {name}.',
  'A browser-extension developer is testing against {name}.',
  'A penetration-test scoping call listed {name} as in scope.',
  'A risk-register entry for a key supplier points to {name}.',
  'A DNS-hosting migration plan copies the zone that serves {name}.',
  'A threat-intelligence note names {name} as a legitimate site that phishers imitate.',
  'A records manager archiving websites needs facts about {name}.',
  'An SRE writing a post-mortem refers to {name}.',
  'A conference talk on email security uses {name} as a slide example.',
  'A cyber-insurance application asks about domains such as {name}.',
  'A government digital-service team benchmarks itself against {name}.',
  'A developer setting up a staging environment copied settings from {name}.',
  'An open-data crawler logs DNS details for {name}.',
  'A load-balancer vendor\'s sales engineer is comparing set-ups with {name}.',
  'A privacy researcher studying third-party hosting looks at {name}.',
  'A domain-portfolio audit includes {name}.',
  'A new hire\'s DNS training exercise uses {name}.',
  'A status-page integration is being configured for {name}.',
  'A digital-forensics timeline records the DNS of {name} as it is now.',
  'A podcast episode on how the web works mentions {name}.',
  'An accessibility consultant on a mobile network tried {name}.',
  'A hosting provider\'s abuse desk received a report naming {name}.',
  'A brand-protection service is comparing {name} with registered look-alikes.',
  'A library\'s IT team is checking the sites its patrons use most, including {name}.',
  'A spreadsheet of partner domains has a column to fill in for {name}.',
  'A Kubernetes ingress migration needs to know how {name} is published.',
  'A regulator\'s survey of internet hygiene sampled {name}.',
  'A test suite for our DNS library uses {name} as a live fixture.',
  'An investor\'s technical due diligence asks how {name} is hosted.',
] as const;
const SCEN_SRV = [
  'A chat-server administrator is checking service discovery for {name}.',
  'A client app relies on DNS service discovery and looks up {name}.',
  'An interoperability test plan includes the service record {name}.',
  'A migration from one mail or chat provider to another needs {name} confirmed.',
  'A troubleshooting guide for auto-configuration starts by querying {name}.',
] as const;
const SCEN_PTR = [
  'A reverse-DNS audit of the resolvers our offices use includes {ip}.',
  'A firewall log shows traffic to {ip} and the analyst wants to know whose it is.',
  'A network course exercise looks up the address {ip}.',
  'A mail server checks reverse DNS for {ip} before accepting a connection.',
  'An inventory of third-party DNS resolvers lists {ip}.',
] as const;
const ASK: Record<string, readonly string[]> = {
  AAAA: ['Does it have an AAAA (IPv6) record?', 'Does an AAAA lookup for it return any record, and which?', 'Is it reachable over IPv6, by its AAAA record?'],
  MX: ['Does it publish an MX record, and what is it?', 'What does an MX lookup for it return?', 'Is there an MX record for exactly that name?'],
  CAA: ['Does it publish a CAA record, and which certificate authorities does it allow?', 'Is there a CAA record restricting who may issue certificates for it?', 'What does a CAA lookup for it return?'],
  CNAME: ['Is it a CNAME, and if so for what?', 'Does a CNAME lookup for it return a record?', 'Is that name an alias (CNAME) of another name?'],
  SOA: ['Does an SOA lookup for exactly that name return a record?', 'Is there an SOA record at that name itself?'],
  SRV: ['Is there an SRV record at that name, and what host and port does it give?', 'What does an SRV lookup for it return?'],
  PTR: ['What does its PTR (reverse DNS) record say?', 'Is there a PTR record for it, and what name does it give?'],
};

// Each scenario sentence is used once per batch, so no two prompts share one (the pool rejects
// prompts 85% similar); the asks cycle within each record type.
const nextScen: Record<string, number> = {};
const nextAsk: Record<string, number> = {};
function promptFor(p: Plan): string {
  const group = p.kind === 'srv' ? 'srv' : p.kind === 'ptr' ? 'ptr' : 'domain';
  const scen = byHash([...(group === 'srv' ? SCEN_SRV : group === 'ptr' ? SCEN_PTR : SCEN_DOMAIN)], (x) => `${group}|${x}`);
  const i = (nextScen[group] = (nextScen[group] ?? -1) + 1);
  if (i >= scen.length) throw new Error(`more ${group} cases than scenario sentences (${scen.length})`);
  const asks = ASK[p.type]!;
  const q = (nextAsk[p.type] = (nextAsk[p.type] ?? -1) + 1) % asks.length;
  return `${scen[i]!.replaceAll('{name}', p.name).replaceAll('{ip}', p.ip ?? p.name)} ${asks[q]!}`;
}

const list = (xs: string[], n = 6) => (xs.length > n ? `${xs.slice(0, n).join(', ')} and ${xs.length - n} more` : xs.join(', '));
const parent = (name: string) => name.replace(/^www\./, '');

// ------------------------------------------------------------------ build

const counts: Record<string, number> = {};
const manifest: unknown[] = [];
const dropped: unknown[] = [];
for (const p of byHash(PLANS, (x) => `${x.kind}|${x.name}`)) {
  let r: Res;
  try {
    r = await agreed(p.name, p.type);
  } catch (err) {
    dropped.push({ ...p, why: (err as Error).message });
    continue;
  }
  const found = has(r);
  const want = EXPECT[p.kind];
  if (want !== null && found !== want) { dropped.push({ ...p, why: `expected ${want}, found ${found}` }); continue; }
  const c = await check(p.name, p.type);
  if (c && c.has !== found) { dropped.push({ ...p, why: `${c.by} says ${c.has}` }); continue; }

  // What the worse answer quotes, read live as well.
  let extra: string[] = [];
  if (p.kind === 'has_aaaa' || p.kind === 'cname') extra = (await agreed(p.name, 'A').catch(() => ({ status: -1, records: [] as string[] }))).records.filter((x) => /^\d+\.\d+\.\d+\.\d+$/.test(x));
  if (p.kind === 'sub_no_mx') extra = (await agreed(parent(p.name), 'MX')).records.map((x) => x.split(/\s+/).pop()!); // host names, without the preference
  if (p.kind === 'soa' && !found) extra = (await agreed(parent(p.name), 'SOA')).records;
  if ((p.kind === 'has_aaaa' || p.kind === 'cname' || p.kind === 'sub_no_mx' || (p.kind === 'soa' && !found)) && extra.length === 0) {
    dropped.push({ ...p, why: 'no record for the worse answer to quote' });
    continue;
  }

  const subject = p.ip ?? p.name;
  const recs = r.records.map((x) => x.replace(/\.$/, ''));
  const url = `https://dns.google/resolve?name=${encodeURIComponent(p.name)}&type=${p.type}`;
  const verdict = found ? 'Yes' : 'No';
  const lookup = `${p.type} lookup for ${p.name}`;
  const resolvers = `Google Public DNS and Cloudflare 1.1.1.1 (DNS over HTTPS) agree${c ? `, and ${c.by} returned the same` : ''}, as of ${TODAY}`;
  let detail: string, chosen: string, rejected: string;
  switch (p.kind) {
    case 'no_aaaa':
      detail = `an ${lookup} returns no record (NOERROR, empty answer), so ${p.name} has no IPv6 address in DNS and is reachable over IPv4 only.`;
      chosen = `No. ${p.name} has no AAAA record: it is IPv4-only.`;
      rejected = `Yes, ${p.name} has an AAAA record, so it is reachable over IPv6.`;
      break;
    case 'has_aaaa':
      detail = `an ${lookup} returns ${recs.length} record${recs.length === 1 ? '' : 's'}: ${list(recs)}.`;
      chosen = `Yes. ${p.name} has AAAA records (${list(recs, 2)}), so it is reachable over IPv6.`;
      rejected = `No, ${p.name} has no AAAA record; it is IPv4-only at ${extra[0]}.`;
      break;
    case 'null_mx':
      detail = `an ${lookup} returns one record, "0 ." : the null MX of RFC 7505, which states that the domain accepts no email. A record is returned, so the answer is yes, and mail to ${p.name} should be refused at once rather than retried.`;
      chosen = `Yes: ${p.name} publishes a null MX record (0 .), meaning it accepts no email.`;
      rejected = `No, ${p.name} has no MX record.`;
      break;
    case 'sub_no_mx':
      detail = `an ${lookup} returns no record. ${p.name} has no MX of its own; the MX records of ${parent(p.name)} (${list(extra.map((x) => x.replace(/\.$/, '')), 3)}) belong to the parent name, not to ${p.name}.`;
      chosen = `No. ${p.name} itself has no MX record (the MX records belong to ${parent(p.name)}).`;
      rejected = `Yes: mail for ${p.name} is handled by ${list(extra.map((x) => x.replace(/\.$/, '')), 2)}.`;
      break;
    case 'caa_yes':
      detail = `a ${lookup} returns ${recs.length} record${recs.length === 1 ? '' : 's'}: ${list(recs, 8)}. Only the certificate authorities named in its issue records may issue certificates for it.`;
      chosen = `Yes. ${p.name} publishes CAA records: ${list(recs, 3)}.`;
      rejected = `No, ${p.name} publishes no CAA record, so any certificate authority may issue for it.`;
      break;
    case 'caa_no':
      detail = `a ${lookup} returns no record, so ${p.name} sets no CAA restriction at that name and any publicly trusted certificate authority may issue for it.`;
      chosen = `No. ${p.name} has no CAA record, so no certificate authority is excluded.`;
      rejected = `Yes, ${p.name} has a CAA record that allows only Let's Encrypt: 0 issue "letsencrypt.org".`;
      break;
    case 'cname':
      detail = `a ${lookup} returns ${recs.join(', ')}: ${p.name} is an alias of that name, which is what its address records come from.`;
      chosen = `Yes. ${p.name} is a CNAME for ${recs[0]}.`;
      rejected = `No, ${p.name} is not a CNAME; it resolves straight to ${list(extra, 2)}.`;
      break;
    case 'apex_cname':
      detail = `a ${lookup} returns no record. ${p.name} is a zone apex, which by the DNS rules carries its own records (SOA, NS) and cannot be an alias.`;
      chosen = `No. ${p.name} is not a CNAME; it is a zone apex with its own address records.`;
      rejected = `Yes, ${p.name} is a CNAME (an alias) for www.${p.name}.`;
      break;
    case 'soa':
      detail = found
        ? `an ${lookup} returns a record: ${recs[0]}. ${p.name} is delegated as its own zone, so it has its own SOA.`
        : `an ${lookup} returns no record in the answer section: ${p.name} is not a zone apex. The SOA a resolver shows alongside an empty answer is ${parent(p.name)}'s (${extra[0]?.split(' ').slice(0, 2).join(' ')} …), in the authority section, and belongs to the parent zone.`;
      chosen = found ? `Yes. ${p.name} is its own zone; its SOA is ${recs[0]?.split(' ').slice(0, 2).join(' ')} …` : `No. ${p.name} has no SOA record of its own; the SOA belongs to the ${parent(p.name)} zone.`;
      rejected = found ? `No, ${p.name} is a host name, not a zone, so it has no SOA record.` : `Yes, its SOA record is ${extra[0]}.`;
      break;
    case 'srv': {
      const [prio, weight, port, target] = (recs[0] ?? '').split(/\s+/);
      detail = `an ${lookup} returns ${recs.length === 1 ? 'one record' : `${recs.length} records`}: ${list(recs)} (priority ${prio}, weight ${weight}, port ${port}, target ${target}).`;
      chosen = `Yes. ${p.name} has an SRV record pointing to ${target} on port ${port}.`;
      rejected = `No, there is no SRV record at ${p.name}.`;
      break;
    }
    case 'ptr':
      detail = `a PTR lookup for ${p.name} (the reverse name of ${p.ip}) returns ${list(recs)}.`;
      chosen = `Yes. The PTR record for ${p.ip} is ${list(recs, 2)}.`;
      rejected = `No, ${p.ip} has no PTR (reverse DNS) record.`;
      break;
  }
  const truth = `${verdict}: ${detail} ${resolvers}. ${url}`;
  process.stdout.write(`${JSON.stringify({
    prompt: promptFor(p), truth, chosen, rejected, label_kind: 'preference_pair', intent_id: 'DNS_RECORD_LOOKUP_GENERAL',
    provenance: { source_kind: 'dns_resolver', source_url: url },
  })}\n`);
  counts[p.kind] = (counts[p.kind] ?? 0) + 1;
  manifest.push({ kind: p.kind, name: subject, type: p.type, has_record: found, records: recs.length, check: c });
}
console.error(JSON.stringify(counts));
console.error(JSON.stringify({ dropped }));
console.error(JSON.stringify(manifest));
