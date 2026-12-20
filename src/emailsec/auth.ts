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
  mx: string[];
  source: string;
}

const DKIM_SELECTORS = ['default', 'google', 'selector1', 'selector2', 'k1', 's1'];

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
  else primaryType = 'TXT'; // DKIM (selector unknown) and other names: the domain's TXT records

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
  const status = effective.status;
  const statusName = STATUS[status] ?? `STATUS ${status}`;
  const lookup_ok = status === 0;

  const txtStrings = (txt?.answers ?? []).map((a) => a.data.replace(/^"|"$/g, '').replace(/"\s+"/g, ''));
  const spf = txtStrings.find((t) => /^v=spf1\b/i.test(t)) ?? null;
  const dmarcStrings = (dmarcQ?.answers ?? []).map((a) => a.data.replace(/^"|"$/g, '').replace(/"\s+"/g, ''));
  const dmarc = dmarcStrings.find((t) => /^v=DMARC1\b/i.test(t)) ?? null;
  const policy = dmarc ? (dmarc.match(/\bp=([a-z]+)/i)?.[1]?.toLowerCase() ?? null) : null;
  // A selector with an empty key (v=DKIM1; p=) is a revoked placeholder, not a published key.
  const selectors = DKIM_SELECTORS.filter((_, i) => (dkimQ[i]?.answers ?? []).some((a) => /v=DKIM1/i.test(a.data) && /\bp=\s*"?[A-Za-z0-9+/]{8,}/i.test(a.data)));
  const mx = (mxQ?.answers ?? []).map((a) => a.data);
  const primaryRecords = effective.answers.map((a) => a.data).slice(0, 25);

  const parts: string[] = [];
  parts.push(
    lookup_ok
      ? `Yes. The ${record_type} lookup for ${domain} succeeded (DNS status NOERROR).`
      : `No. The ${record_type} lookup for ${domain} did not succeed: DNS status ${statusName}.`,
  );
  if (primaryRecords.length) parts.push(`Records: ${primaryRecords.slice(0, 6).join('; ')}.`);
  parts.push(spf ? `SPF: ${spf}.` : 'SPF: no v=spf1 record published.');
  parts.push(dmarc ? `DMARC: ${dmarc}${policy ? ` (policy ${policy})` : ''}.` : 'DMARC: no v=DMARC1 record at _dmarc.' + domain + '.');
  parts.push(mx.length ? `MX: ${mx.slice(0, 4).join('; ')}.` : 'MX: no MX records.');
  parts.push(selectors.length ? `DKIM selectors found: ${selectors.join(', ')}.` : 'DKIM: none of the common selectors (default, google, selector1, selector2, k1, s1) resolved.');
  parts.push(`Source: ${effective.source}, DNS-over-HTTPS.`);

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
    query_name: primaryName,
    query_type: primaryType,
    records: primaryRecords,
    spf,
    dmarc,
    dmarc_policy: policy,
    dkim_selectors: selectors,
    mx,
    source: effective.source,
  };
}
