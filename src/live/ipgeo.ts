/**
 * IP_GEOLOCATION_GENERAL: where an IP address is located (country, city,
 * latitude, longitude) and the network that owns it.
 *
 * IP geolocation databases disagree, most of all for anycast and cloud
 * addresses (8.8.8.8 is placed in Mountain View, San Jose, Ashburn or the
 * middle of the United States depending on the database). Six keyless
 * services are read at once: ipinfo.io, ipwho.is, ip-api.com, FreeIPAPI,
 * ipapi.co and GeoJS. The answer is the location most of them agree on: for
 * each city-level result, count the results in the same country within
 * 100 km; the result with the most agreement wins (ties go to the service
 * listed first). Country-level results with no city (a country's centre
 * point) only count when nothing more precise exists. Every service's own
 * answer is listed.
 */
import { isIP } from 'node:net';
import { LiveInputError, LiveUpstreamError, TtlCache, getJson } from './common.js';

interface Geo {
  service: string;
  country: string | null;
  country_code: string | null;
  region: string | null;
  city: string | null;
  latitude: number;
  longitude: number;
  isp: string | null;
  asn: string | null;
}

const n = (v: unknown): number | null => {
  const x = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
  return Number.isFinite(x) ? x : null;
};
const s = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

/** Private, loopback, link-local, CGNAT, documentation and multicast ranges have no public location. */
export function isPublic(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) {
    const [a, b] = ip.split('.').map(Number) as [number, number];
    if (a === 10 || a === 127 || a === 0 || a >= 224) return false;
    if (a === 169 && b === 254) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && b === 168) return false;
    if (a === 100 && b >= 64 && b <= 127) return false;
    if (ip.startsWith('192.0.2.') || ip.startsWith('198.51.100.') || ip.startsWith('203.0.113.') || (a === 198 && (b === 18 || b === 19))) return false;
    return true;
  }
  if (v === 6) {
    const lower = ip.toLowerCase();
    if (lower === '::1' || lower === '::') return false;
    if (/^f[cd]/.test(lower) || /^fe[89ab]/.test(lower) || lower.startsWith('ff') || lower.startsWith('2001:db8')) return false;
    return true;
  }
  return false;
}

export function parseIp(raw: string): string {
  let ip = String(raw ?? '').trim();
  if (!ip) throw new LiveInputError('ip is required, e.g. 8.8.8.8');
  ip = ip.replace(/^\[|\]$/g, '');
  if (!isIP(ip)) throw new LiveInputError(`"${String(raw).slice(0, 45)}" is not an IPv4 or IPv6 address`);
  if (!isPublic(ip)) throw new LiveInputError(`${ip} is a private, reserved or documentation address: it has no public location`);
  return ip;
}

const SERVICES: Array<{ name: string; url: (ip: string) => string; read: (d: any, ip: string) => Geo | null }> = [
  {
    name: 'ipinfo.io',
    url: (ip) => `https://ipinfo.io/${ip}/json`,
    read: (d) => {
      const [lat, lon] = String(d?.loc ?? '').split(',').map(Number);
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || d?.bogon) return null;
      const org = s(d?.org);
      return { service: 'ipinfo.io', country: null, country_code: s(d?.country), region: s(d?.region), city: s(d?.city), latitude: lat!, longitude: lon!, isp: org ? org.replace(/^AS\d+\s+/, '') : null, asn: org?.match(/^AS\d+/)?.[0] ?? null };
    },
  },
  {
    name: 'ipwho.is',
    url: (ip) => `https://ipwho.is/${ip}`,
    read: (d) => {
      if (d?.success === false) return null;
      const lat = n(d?.latitude), lon = n(d?.longitude);
      if (lat == null || lon == null) return null;
      return { service: 'ipwho.is', country: s(d?.country), country_code: s(d?.country_code), region: s(d?.region), city: s(d?.city), latitude: lat, longitude: lon, isp: s(d?.connection?.isp) ?? s(d?.connection?.org), asn: d?.connection?.asn ? `AS${d.connection.asn}` : null };
    },
  },
  {
    name: 'ip-api.com',
    url: (ip) => `http://ip-api.com/json/${ip}?fields=status,message,country,countryCode,regionName,city,lat,lon,isp,org,as`,
    read: (d) => {
      if (d?.status !== 'success') return null;
      const lat = n(d?.lat), lon = n(d?.lon);
      if (lat == null || lon == null) return null;
      return { service: 'ip-api.com', country: s(d?.country), country_code: s(d?.countryCode), region: s(d?.regionName), city: s(d?.city), latitude: lat, longitude: lon, isp: s(d?.isp) ?? s(d?.org), asn: s(d?.as)?.match(/^AS\d+/)?.[0] ?? null };
    },
  },
  {
    name: 'FreeIPAPI',
    url: (ip) => `https://freeipapi.com/api/json/${ip}`,
    read: (d) => {
      const lat = n(d?.latitude), lon = n(d?.longitude);
      if (lat == null || lon == null || (lat === 0 && lon === 0)) return null;
      return { service: 'FreeIPAPI', country: s(d?.countryName), country_code: s(d?.countryCode), region: s(d?.regionName), city: s(d?.cityName), latitude: lat, longitude: lon, isp: s(d?.asnOrganization), asn: d?.asn ? `AS${d.asn}` : null };
    },
  },
  {
    name: 'ipapi.co',
    url: (ip) => `https://ipapi.co/${ip}/json/`,
    read: (d) => {
      if (d?.error) return null;
      const lat = n(d?.latitude), lon = n(d?.longitude);
      if (lat == null || lon == null) return null;
      return { service: 'ipapi.co', country: s(d?.country_name), country_code: s(d?.country_code), region: s(d?.region), city: s(d?.city), latitude: lat, longitude: lon, isp: s(d?.org), asn: s(d?.asn) };
    },
  },
  {
    name: 'GeoJS',
    url: (ip) => `https://get.geojs.io/v1/ip/geo/${ip}.json`,
    read: (d) => {
      const lat = n(d?.latitude), lon = n(d?.longitude);
      if (lat == null || lon == null) return null;
      return { service: 'GeoJS', country: s(d?.country), country_code: s(d?.country_code), region: s(d?.region), city: s(d?.city), latitude: lat, longitude: lon, isp: s(d?.organization_name), asn: d?.asn ? `AS${d.asn}` : null };
    },
  },
];

function km(a: Geo, b: Geo): number {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (b.latitude - a.latitude) * rad, dLon = (b.longitude - a.longitude) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

const cc = (g: Geo) => (g.country_code ?? '').toUpperCase();

export interface IpGeoAnswer {
  answer: string; brief: string; ip: string; country: string | null; country_code: string | null; region: string | null; city: string | null;
  latitude: number; longitude: number; isp: string | null; asn: string | null;
  agreeing_services: string[]; services: Array<Geo & { error?: string }>; missed: Array<{ service: string; error: string }>; method: string; source: string; read_at: string;
}

const cache = new TtlCache<IpGeoAnswer>(12 * 3600_000, 5000);
const COUNTRY_NAMES = new Intl.DisplayNames(['en'], { type: 'region' });

export async function locateIp(raw: string): Promise<IpGeoAnswer> {
  const ip = parseIp(raw);
  const hit = cache.get(ip);
  if (hit) return hit;
  const settled = await Promise.allSettled(SERVICES.map((svc) => getJson(svc.url(ip), { timeoutMs: 6_000 }).then((d) => svc.read(d, ip))));
  const found: Geo[] = [];
  const missed: Array<{ service: string; error: string }> = [];
  settled.forEach((r, i) => {
    const svc = SERVICES[i]!;
    if (r.status === 'fulfilled' && r.value) found.push(r.value);
    else missed.push({ service: svc.name, error: r.status === 'rejected' ? String(r.reason instanceof Error ? r.reason.message : r.reason).slice(0, 120) : 'no location for this address' });
  });
  if (!found.length) throw new LiveUpstreamError(`no geolocation service answered for ${ip}: ${missed.map((m) => `${m.service}: ${m.error}`).join('; ')}`);

  const withCity = found.filter((g) => g.city);
  const pool = withCity.length ? withCity : found;
  let anchor = pool[0]!, bestVotes = -1, agreeing: Geo[] = [];
  for (const g of pool) {
    const near = found.filter((o) => cc(o) === cc(g) && km(o, g) <= 100);
    if (near.length > bestVotes) { anchor = g; bestVotes = near.length; agreeing = near; }
  }
  // The reported point is the medoid of the agreeing group (the city-level result
  // closest to all the others), not whichever service happened to be listed first.
  const candidates = agreeing.filter((g) => g.city);
  let best = anchor, bestSum = Infinity;
  for (const g of candidates.length ? candidates : [anchor]) {
    const sum = agreeing.reduce((acc, o) => acc + km(g, o), 0);
    if (sum < bestSum) { best = g; bestSum = sum; }
  }
  const country = best.country ?? found.find((g) => cc(g) === cc(best) && g.country)?.country ?? (cc(best) ? COUNTRY_NAMES.of(cc(best)) ?? null : null);
  // The operator: the most common ISP name among the services (they word it differently; ipinfo's AS name is the usual tie-breaker).
  const ispCounts = new Map<string, number>();
  for (const g of found) if (g.isp) ispCounts.set(g.isp, (ispCounts.get(g.isp) ?? 0) + 1);
  const isp = [...ispCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? best.isp;
  const asn = best.asn ?? found.find((g) => g.asn)?.asn ?? null;
  const lat = Number(best.latitude.toFixed(6)), lon = Number(best.longitude.toFixed(6));
  const place = [best.city, best.region && best.region !== best.city ? best.region : null, country].filter(Boolean).join(', ');
  const out: IpGeoAnswer = {
    answer: `${ip} is located in ${place || 'an unknown place'} (latitude ${lat}, longitude ${lon}), on the network of ${isp ?? 'an unknown operator'}${asn ? ` (${asn})` : ''}. ${agreeing.length} of ${found.length} geolocation services agree within 100 km (${agreeing.map((g) => g.service).join(', ')}); location from ${best.service}.`,
    brief: `${ip}: ${best.city ?? country ?? '?'}${cc(best) ? `, ${cc(best)}` : ''}`,
    ip,
    country,
    country_code: cc(best) || null,
    region: best.region,
    city: best.city,
    latitude: lat,
    longitude: lon,
    isp,
    asn,
    agreeing_services: agreeing.map((g) => g.service),
    services: found,
    missed,
    method: 'location most services agree on (same country, within 100 km)',
    source: found.map((g) => g.service).join('; '),
    read_at: new Date().toISOString(),
  };
  cache.set(ip, out);
  return out;
}
