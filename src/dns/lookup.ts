/**
 * DNS record lookup for DNS_RECORD_LOOKUP_GENERAL, read over DNS-over-HTTPS
 * (Cloudflare 1.1.1.1 first, Google Public DNS 8.8.8.8 as fallback).
 *
 * `has_record` is the scored field: the resolver answered NOERROR and the
 * answer section holds at least one record of the requested type. A name that
 * does not exist (NXDOMAIN), or exists without a record of that type, is false.
 */
import net from 'node:net';

export class DnsInputError extends Error {}
export class DnsUpstreamError extends Error {}

export const RECORD_TYPES = ['A', 'AAAA', 'CNAME', 'MX', 'NS', 'TXT', 'SOA', 'CAA', 'SRV', 'PTR'] as const;
export type RecordType = (typeof RECORD_TYPES)[number];

const TYPE_NUMBER: Record<string, number> = { A: 1, NS: 2, CNAME: 5, SOA: 6, PTR: 12, MX: 15, TXT: 16, AAAA: 28, SRV: 33, CAA: 257 };
const TYPE_NAME: Record<number, string> = Object.fromEntries(Object.entries(TYPE_NUMBER).map(([k, v]) => [v, k]));
const STATUS: Record<number, string> = { 0: 'NOERROR', 1: 'FORMERR', 2: 'SERVFAIL', 3: 'NXDOMAIN', 4: 'NOTIMP', 5: 'REFUSED' };

const UA = 'truvian-dns/1.0 (+https://truvian.xyz)';

export function normalizeRecordType(raw: string): RecordType {
  const s = (raw ?? '').trim().toUpperCase();
  if (!s) throw new DnsInputError(`record_type is required: one of ${RECORD_TYPES.join(', ')}`);
  if ((RECORD_TYPES as readonly string[]).includes(s)) return s as RecordType;
  // Lenient: "mx", "TXT (SPF)", "A record" — take the first DNS type named.
  const m = s.match(/\b(AAAA|CNAME|CAA|SRV|PTR|TXT|MX|NS|SOA|A)\b/);
  if (m) return m[1] as RecordType;
  throw new DnsInputError(`record_type "${raw.slice(0, 40)}" is not served: use one of ${RECORD_TYPES.join(', ')}`);
}

export function normalizeName(raw: string, type: RecordType): string {
  let s = (raw ?? '').trim().toLowerCase();
  if (!s) throw new DnsInputError('name is required: a domain name such as example.com');
  s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//, '').split(/[/?#]/)[0] ?? '';
  s = s.replace(/\.$/, '');
  if (!s || s.length > 253 || /[\s@]/.test(s)) throw new DnsInputError(`"${raw.slice(0, 80)}" is not a domain name`);
  if (type === 'PTR' && net.isIP(s) && !s.endsWith('.arpa')) {
    if (net.isIPv4(s)) s = `${s.split('.').reverse().join('.')}.in-addr.arpa`;
    else s = `${s.replace(/:/g, '').split('').reverse().join('.')}.ip6.arpa`;
  }
  return s;
}

interface DohAnswer { name: string; type: number; TTL: number; data: string }
interface DohResponse { Status: number; Answer?: DohAnswer[] }

const RESOLVERS: Array<{ label: string; url: (name: string, type: string) => string }> = [
  { label: 'Cloudflare DNS-over-HTTPS (1.1.1.1)', url: (name, type) => `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(name)}&type=${encodeURIComponent(type)}` },
  { label: 'Google Public DNS-over-HTTPS (8.8.8.8)', url: (name, type) => `https://dns.google/resolve?name=${encodeURIComponent(name)}&type=${encodeURIComponent(type)}` },
];

export async function dohQuery(name: string, type: string, timeoutMs = 6_000): Promise<{ data: DohResponse; source: string }> {
  let last: unknown;
  for (const resolver of RESOLVERS) {
    try {
      const res = await fetch(resolver.url(name, type), {
        headers: { Accept: 'application/dns-json', 'User-Agent': UA },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as DohResponse & { error?: string };
      if (data.error) throw new Error(String(data.error));
      if (typeof data.Status !== 'number') throw new Error('no DNS status in the response');
      return { data, source: resolver.label };
    } catch (err) {
      last = err;
    }
  }
  throw new DnsUpstreamError(`no DNS-over-HTTPS resolver answered for ${name} ${type}: ${last instanceof Error ? last.message : String(last)}`);
}

export interface DnsResult {
  answer: string;
  brief: string;
  name: string;
  record_type: RecordType;
  has_record: boolean;
  record_count: number;
  records: string[];
  dns_status: string;
  dns_status_code: number;
  source: string;
  source_url: string;
}

export async function lookupRecord(rawName: string, rawType: string): Promise<DnsResult> {
  const record_type = normalizeRecordType(rawType);
  const name = normalizeName(rawName, record_type);
  const typeNum = TYPE_NUMBER[record_type]!;
  const { data, source } = await dohQuery(name, record_type);
  const status = data.Status;
  const matching = (data.Answer ?? []).filter((a) => a.type === typeNum).map((a) => String(a.data));
  const has_record = status === 0 && matching.length > 0;
  const statusName = STATUS[status] ?? `STATUS ${status}`;
  const records = matching.slice(0, 25);

  let answer: string;
  if (has_record) {
    // MX, NS, CNAME and PTR data end in the root dot, which already closes the sentence.
    const list = `${records.slice(0, 6).join('; ')}${matching.length > 6 ? `; and ${matching.length - 6} more` : ''}`;
    answer = `Yes. ${name} has ${matching.length} ${record_type} record${matching.length === 1 ? '' : 's'}: ${list}${list.endsWith('.') ? '' : '.'} Source: ${source}, DNS status ${statusName}.`;
  } else if (status === 0) {
    answer = `No. ${name} exists (DNS status NOERROR) but has no ${record_type} record. Source: ${source}.`;
  } else {
    answer = `No. The ${record_type} lookup for ${name} returned no record: DNS status ${statusName}. Source: ${source}.`;
  }

  const brief = has_record
    ? `${name} has ${matching.length} ${record_type} record${matching.length === 1 ? '' : 's'}`
    : `${name}: no ${record_type} record (${statusName})`;

  return {
    answer,
    brief: brief.slice(0, 80),
    name,
    record_type,
    has_record,
    record_count: matching.length,
    records,
    dns_status: statusName,
    dns_status_code: status,
    source,
    source_url: `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(name)}&type=${record_type}`,
  };
}
