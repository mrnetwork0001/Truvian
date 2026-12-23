/**
 * Email authentication lookup for EMAIL_SECURITY_GENERAL, read over DNS-over-HTTPS
 * (Cloudflare 1.1.1.1 first, Google Public DNS 8.8.8.8 as fallback).
 *
 * The scored field `lookup_ok` is the intent's own definition: true when the
 * DNS lookup of the requested record type for the domain succeeded, i.e. the
 * resolver answered DNS status 0 (NOERROR); NXDOMAIN, SERVFAIL, REFUSED and the
 * rest are false. SPF records are queried as the SPF RR type (99); DMARC is the
 * TXT record at _dmarc.<domain>; DKIM has no fixed name, so the answer reports
 * the common selectors that resolve.
 *
 * The answer also carries the authentication picture an email-security question
 * asks about: the SPF policy, the DMARC policy, the MX hosts and the DKIM
 * selectors found.
 */
import { dohQuery } from '../dns/lookup.js';

export class EmailInputError extends Error {}
export class EmailUpstreamError extends Error {}

const STATUS: Record<number, string> = { 0: 'NOERROR', 1: 'FORMERR', 2: 'SERVFAIL', 3: 'NXDOMAIN', 4: 'NOTIMP', 5: 'REFUSED' };

const DNS_TYPE_NUMBER: Record<string, number> = {
  A: 1, NS: 2, CNAME: 5, SOA: 6, PTR: 12, MX: 15, TXT: 16, AAAA: 28, SRV: 33, CAA: 257, SPF: 99,
  NAPTR: 35, DS: 43, SSHFP: 44, DNSKEY: 48, TLSA: 52, SMIMEA: 53, OPENPGPKEY: 61, SVCB: 64, HTTPS: 65, URI: 256,
};
const KNOWN = ['AAAA', 'CNAME', 'MTA-STS', 'BIMI', 'DMARC', 'DKIM', 'SPF', 'TXT', 'MX', 'NS', 'SOA', 'CAA', 'SRV', 'PTR', 'NAPTR', 'DNSKEY', 'HTTPS', 'SVCB', 'TLSA', 'DS', 'A'];

export function normalizeDomain(raw: string): string {
  let s = (raw ?? '').trim().toLowerCase();
  if (!s) throw new EmailInputError('domain is required: an email domain such as example.com');
  if (s.includes('@')) s = s.slice(s.lastIndexOf('@') + 1);
  s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//, '').split(/[/?#]/)[0] ?? '';
  s = s.replace(/\.$/, '');
  if (!s || s.length > 253 || /[\s@]/.test(s) || !/^[a-z0-9._-]+$/.test(s)) throw new EmailInputError(`"${raw.slice(0, 80)}" is not an email domain`);
  return s;
}

export function normalizeRecordType(raw: string): string {
  const s = (raw ?? '').trim().toUpperCase();
  if (!s) throw new EmailInputError('record_type is required: a DNS record type such as MX or TXT (also SPF, DKIM, DMARC)');
  if (KNOWN.includes(s)) return s;
  const m = s.match(/\b(AAAA|CNAME|MTA-STS|BIMI|DMARC|DKIM|SPF|TXT|MX|NS|SOA|CAA|SRV|PTR|NAPTR|DNSKEY|HTTPS|SVCB|TLSA|DS|A)\b/);
  if (m) return m[1]!;
  const word = s.match(/^[A-Z][A-Z0-9-]*$/);
  if (word) return word[0];
  return 'TXT';
}

interface Answer { type: number; data: string }

async function q(name: string, type: string, timeoutMs = 5_000): Promise<{ status: number; answers: Answer[]; source: string } | null> {
  try {
    const { data, source } = await dohQuery(name, type, timeoutMs);
    return { status: data.Status, answers: (data.Answer ?? []).map((a) => ({ type: a.type, data: String(a.data) })), source };
  } catch {
    return null;
  }
}

export interface EmailResult {
  answer: string;
  brief: string;
  domain: string;
  record_type: string;
  lookup_ok: boolean;
  dns_status: string;
  dns_status_code: number;
  query_name: string;
  query_type: string;
  records: string[];
  spf: string | null;
  dmarc: string | null;
  dmarc_policy: string | null;
  dkim_selectors: string[];
  dkim_keys: DkimKey[];
  mx: string[];
  source: string;
}

/**
 * DKIM keys sit at <selector>._domainkey.<domain>, and the selector is the sender's choice, so a
 * DKIM question is answered by trying the selectors mail services use. A key record need not
 * carry v=DKIM1 (RFC 6376 makes the tag optional: Mailchimp's and SendGrid's keys start
 * "k=rsa"), so a record counts when it holds a non-empty public key (p=...). Many selectors are
 * CNAMEs into the mail service's own zone, which names the service.
 */
export const DKIM_SELECTORS = [
  'default', 'google', 'selector1', 'selector2', 'k1', 'k2', 'k3', 's1', 's2', 'dkim', 'dkim1', 'dkim2',
  'mail', 'smtp', 'email', 'mx', 'mta', 'key1', 'key2', 'sig1', 'fm1', 'fm2', 'fm3', 'mandrill', 'mxvault',
  'everlytickey1', 'cm', 'pm', 'zendesk1', 'zendesk2', 'smtpapi', 'protonmail', 'protonmail2', 'protonmail3',
  's1024', 's2048', 'hs1', 'hs2', 'mailjet', 'qualtrics',
];
const DKIM_SERVICES: Array<[RegExp, string]> = [
  [/onmicrosoft\.com$/, 'Microsoft 365'], [/mcsv\.net$/, 'Mailchimp'], [/sendgrid\.net$/, 'SendGrid'],
  [/amazonses\.com$/, 'Amazon SES'], [/mandrillapp\.com$/, 'Mandrill'], [/hubspotemail\.net$/, 'HubSpot'],
  [/zendesk\.com$/, 'Zendesk'], [/mailgun\.org$/, 'Mailgun'], [/protonmail\.ch$/, 'Proton Mail'],
  [/messagingengine\.com$/, 'Fastmail'], [/mktomail\.com$/, 'Marketo'], [/exacttarget\.com$/, 'Salesforce Marketing Cloud'],
  [/sparkpostmail\.com$/, 'SparkPost'], [/(mtasv\.net|postmarkapp\.com)$/, 'Postmark'], [/createsend\.com$/, 'Campaign Monitor'],
  [/klaviyo\.com$/, 'Klaviyo'], [/mailjet\.com$/, 'Mailjet'], [/sendinblue\.com$|brevo\.com$/, 'Brevo'],
];

export interface DkimKey { selector: string; name: string; via: string | null; service: string | null; key_type: string; bits: number | null; testing: boolean }

/** The DKIM key a selector lookup returned, or null when it holds none (absent, or revoked with an empty p=). */
export function parseDkimKey(selector: string, domain: string, answers: Answer[]): DkimKey | null {
  const via = answers.find((a) => a.type === 5)?.data.replace(/\.$/, '').toLowerCase() ?? null;
  for (const a of answers.filter((x) => x.type === 16)) {
    const txt = a.data.replace(/^"|"$/g, '').replace(/"\s*"/g, '');
    const p = txt.match(/(?:^|;)\s*p=\s*([A-Za-z0-9+/=\s]*)/)?.[1]?.replace(/\s+/g, '') ?? '';
    if (p.length < 8) continue;
    const keyType = (txt.match(/(?:^|;)\s*k=\s*([a-z0-9]+)/i)?.[1] ?? 'rsa').toLowerCase();
    const bytes = Math.floor((p.replace(/=+$/, '').length * 3) / 4);
    const bits = keyType === 'ed25519' ? 256
      : bytes <= 100 ? 512 : bytes <= 170 ? 1024 : bytes <= 300 ? 2048 : bytes <= 430 ? 3072 : bytes <= 560 ? 4096 : null;
    const service = via ? DKIM_SERVICES.find(([re]) => re.test(via))?.[1] ?? null : selector === 'google' ? 'Google Workspace' : null;
    const testing = /(?:^|;)\s*t=\s*[^;]*\by\b/i.test(txt);
    return { selector, name: `${selector}._domainkey.${domain}`, via, service, key_type: keyType, bits, testing };
  }
  return null;
}

const describeKey = (k: DkimKey) => `${k.selector} (${[k.service, `${k.key_type.toUpperCase()}${k.bits ? ` ${k.bits}-bit` : ''}`, k.testing ? 'test mode' : null].filter(Boolean).join(', ')})`;

export async function checkEmailSecurity(rawDomain: string, rawType: string): Promise<EmailResult> {
  const domain = normalizeDomain(rawDomain);
  const record_type = normalizeRecordType(rawType);

  // The lookup the scored field reports on.
  let primaryName = domain;
  let primaryType: string;
  if (record_type === 'DMARC') { primaryName = `_dmarc.${domain}`; primaryType = 'TXT'; }
  else if (record_type === 'BIMI') { primaryName = `default._bimi.${domain}`; primaryType = 'TXT'; }
  else if (record_type === 'MTA-STS') { primaryName = `_mta-sts.${domain}`; primaryType = 'TXT'; }
  else if (DNS_TYPE_NUMBER[record_type]) primaryType = record_type;
  else primaryType = 'TXT'; // DKIM (answered from the selector lookups below) and other names: the domain's TXT records

  const [primary, txt, dmarcQ, mxQ, ...dkimQ] = await Promise.all([
    q(primaryName, primaryType),
    q(domain, 'TXT'),
    q(`_dmarc.${domain}`, 'TXT'),
    q(domain, 'MX'),
    ...DKIM_SELECTORS.map((sel) => q(`${sel}._domainkey.${domain}`, 'TXT', 4_000)),
  ]);

  if (!primary) throw new EmailUpstreamError(`no DNS-over-HTTPS resolver answered for ${primaryName} ${primaryType}`);
  // SPF RR type not supported by a resolver: fall back to the domain's TXT records for the status.
  let effective = primary;
  if (primaryType === 'SPF' && primary.answers.length === 0 && primary.status !== 0) {
    const retry = await q(domain, 'TXT');
    if (retry) effective = retry;
  }
  let status = effective.status;
  let statusName = STATUS[status] ?? `STATUS ${status}`;
  let lookup_ok = status === 0;

  const txtStrings = (txt?.answers ?? []).map((a) => a.data.replace(/^"|"$/g, '').replace(/"\s+"/g, ''));
  const spf = txtStrings.find((t) => /^v=spf1\b/i.test(t)) ?? null;
  const dmarcStrings = (dmarcQ?.answers ?? []).map((a) => a.data.replace(/^"|"$/g, '').replace(/"\s+"/g, ''));
  const dmarc = dmarcStrings.find((t) => /^v=DMARC1\b/i.test(t)) ?? null;
  const policy = dmarc ? (dmarc.match(/\bp=([a-z]+)/i)?.[1]?.toLowerCase() ?? null) : null;
  // A selector with an empty key (p=) is a revoked placeholder, not a published key.
  const keys = DKIM_SELECTORS.map((sel, i) => parseDkimKey(sel, domain, dkimQ[i]?.answers ?? [])).filter((k): k is DkimKey => k !== null);
  const selectors = keys.map((k) => k.selector);
  const dkimAnswered = dkimQ.filter((x) => x !== null).length;
  const mx = (mxQ?.answers ?? []).filter((a) => a.type === 15).map((a) => a.data.trim());
  const nullMx = mx.length === 1 && /^0\s+\.$/.test(mx[0]!); // RFC 7505: the domain takes no email
  const primaryRecords = effective.answers.map((a) => a.data).slice(0, 25);

  const parts: string[] = [];
  let queryName = primaryName;
  let records = primaryRecords;
  if (record_type === 'DKIM') {
    // The DKIM lookup is the TXT lookup at <selector>._domainkey.<domain>: it succeeded when a
    // selector returned a key. The domain's own TXT records are not DKIM records.
    if (dkimAnswered === 0) throw new EmailUpstreamError(`no DNS-over-HTTPS resolver answered the DKIM selector lookups for ${domain}`);
    lookup_ok = keys.length > 0;
    if (lookup_ok) { status = 0; statusName = 'NOERROR'; }
    queryName = lookup_ok ? keys[0]!.name : `<selector>._domainkey.${domain}`;
    records = keys.map((k) => `${k.name}${k.via ? ` (CNAME ${k.via})` : ''}: ${k.key_type} key${k.bits ? ` ${k.bits}-bit` : ''}`);
    const names = keys.map((k) => k.name);
    const lookedUp = names.length === 1
      ? `The TXT lookup at ${names[0]} returned NOERROR with a public key.`
      : `The TXT lookups at ${names.slice(0, -1).join(', ')} and ${names[names.length - 1]} each returned NOERROR with a public key.`;
    parts.push(
      lookup_ok
        ? `Yes. ${domain} publishes DKIM keys at ${keys.length} of the ${DKIM_SELECTORS.length} common selectors checked: ${keys.map(describeKey).join('; ')}. ${lookedUp}`
        : status === 0
          ? `No. No DKIM key was found for ${domain}: TXT lookups at ${DKIM_SELECTORS.length} common selectors (<selector>._domainkey.${domain}) returned none. A DKIM key can sit under any selector name, so mail may still be signed with one not on this list.`
          : `No. The domain ${domain} does not resolve (DNS status ${statusName}), so it publishes no DKIM key.`,
    );
  } else {
    parts.push(
      lookup_ok
        ? `Yes. The ${record_type} lookup for ${domain} succeeded (DNS status NOERROR).`
        : `No. The ${record_type} lookup for ${domain} did not succeed: DNS status ${statusName}.`,
    );
    const shown = primaryRecords.slice(0, 6).join('; ');
    if (primaryRecords.length) parts.push(`Records: ${shown}${shown.endsWith('.') ? '' : '.'}`);
  }
  parts.push(spf ? `SPF: ${spf}.` : 'SPF: no v=spf1 record published.');
  parts.push(dmarc ? `DMARC: ${dmarc}${policy ? ` (policy ${policy})` : ''}.` : 'DMARC: no v=DMARC1 record at _dmarc.' + domain + '.');
  parts.push(nullMx ? 'MX: a null MX (0 .), so the domain accepts no email.' : mx.length ? `MX: ${mx.slice(0, 4).map((m) => m.replace(/\.$/, '')).join('; ')}.` : 'MX: no MX records.');
  if (record_type !== 'DKIM') parts.push(keys.length ? `DKIM keys found at: ${keys.map(describeKey).join('; ')}.` : `DKIM: no key at the ${DKIM_SELECTORS.length} common selectors checked.`);
  // The resolver label already names the protocol ("Cloudflare DNS-over-HTTPS (1.1.1.1)").
  parts.push(`Source: ${effective.source}.`);

  const brief = lookup_ok
    ? `${domain} ${record_type} lookup OK${spf ? ', SPF' : ''}${dmarc ? ', DMARC' : ''}`
    : `${domain} ${record_type} lookup failed (${statusName})`;

  return {
    answer: parts.join(' '),
    brief: brief.slice(0, 80),
    domain,
    record_type,
    lookup_ok,
    dns_status: statusName,
    dns_status_code: status,
    query_name: queryName,
    query_type: primaryType,
    records,
    spf,
    dmarc,
    dmarc_policy: policy,
    dkim_selectors: selectors,
    dkim_keys: keys,
    mx,
    source: effective.source,
  };
}
