/**
 * TLS certificate check for SSL_VERIFICATION_CERT: a real TLS handshake with the
 * host on port 443 (or the port given), reading the certificate it serves.
 *
 * The verdict follows the intent's categories:
 *   valid              the chain verifies against the system trust store and the
 *                      hostname matches the certificate (socket.authorized)
 *   expired            the certificate's notAfter is in the past (CERT_HAS_EXPIRED)
 *   self_signed        the certificate is self-signed (DEPTH_ZERO_SELF_SIGNED_CERT,
 *                      SELF_SIGNED_CERT_IN_CHAIN)
 *   hostname_mismatch  the certificate is for another name (ERR_TLS_CERT_ALTNAME_INVALID)
 *   untrusted          any other chain verification failure (unknown CA, incomplete chain)
 *   unreachable        no TLS connection could be made (DNS failure, refused, timeout)
 *
 * The certificate is read with rejectUnauthorized:false so an invalid certificate
 * still yields its issuer, subject and expiry; the trust decision is the socket's
 * own `authorized` / `authorizationError`.
 */
import net from 'node:net';
import tls from 'node:tls';

export class CertInputError extends Error {}

export type CertCategory = 'valid' | 'expired' | 'self_signed' | 'hostname_mismatch' | 'untrusted' | 'unreachable';

export interface CertResult {
  answer: string;
  brief: string;
  host: string;
  port: number;
  /** The intent's scored field: whether the certificate is currently valid and trusted. */
  certificate_valid: boolean;
  valid: boolean;
  category: CertCategory;
  issuer: string | null;
  subject: string | null;
  valid_from: string | null;
  valid_to: string | null;
  days_until_expiry: number | null;
  error: string | null;
  source: string;
}

/** Accepts "example.com", "https://example.com/path", "example.com:8443", "[::1]". */
export function normalizeHost(raw: string): { host: string; port: number } {
  let s = raw.trim().toLowerCase();
  if (!s) throw new CertInputError('host is required: a hostname such as example.com');
  s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//, '');
  s = s.split(/[/?#]/)[0] ?? '';
  let port = 443;
  if (s.startsWith('[')) {
    const m = s.match(/^\[([^\]]+)\](?::(\d+))?$/);
    if (!m) throw new CertInputError(`"${raw.slice(0, 80)}" is not a hostname`);
    s = m[1]!;
    if (m[2]) port = Number(m[2]);
  } else if (s.indexOf(':') !== -1 && s.indexOf(':') === s.lastIndexOf(':')) {
    const [h, p] = s.split(':');
    s = h ?? '';
    if (p) port = Number(p);
  }
  s = s.replace(/\.$/, '');
  if (!s || s.length > 253 || /[\s@]/.test(s)) throw new CertInputError(`"${raw.slice(0, 80)}" is not a hostname`);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new CertInputError(`port in "${raw.slice(0, 80)}" is not valid`);
  return { host: s, port };
}

interface Handshake {
  ok: boolean;
  authorized: boolean;
  authError: string | null;
  cert: tls.PeerCertificate | null;
  error: string | null;
}

function handshakeOnce(host: string, port: number, timeoutMs: number): Promise<Handshake> {
  return new Promise((resolve) => {
    let settled = false;
    const done = (h: Handshake) => {
      if (settled) return;
      settled = true;
      resolve(h);
    };
    const servername = net.isIP(host) ? undefined : host;
    const socket = tls.connect(
      { host, port, ...(servername ? { servername } : {}), rejectUnauthorized: false, timeout: timeoutMs },
      () => {
        const cert = socket.getPeerCertificate(false);
        const authorized = socket.authorized === true;
        const raw = socket.authorizationError as unknown;
        const code = raw == null ? null : typeof raw === 'string' ? raw : ((raw as { code?: string }).code ?? String(raw));
        socket.end();
        done({ ok: true, authorized, authError: code, cert: cert && Object.keys(cert).length ? cert : null, error: null });
      },
    );
    socket.on('timeout', () => {
      socket.destroy();
      done({ ok: false, authorized: false, authError: null, cert: null, error: 'ETIMEDOUT' });
    });
    socket.on('error', (err: NodeJS.ErrnoException) => {
      done({ ok: false, authorized: false, authError: null, cert: null, error: err.code ?? err.message });
    });
  });
}

async function handshake(host: string, port: number): Promise<Handshake> {
  const first = await handshakeOnce(host, port, 8_000);
  if (first.ok || first.error === 'ENOTFOUND' || first.error === 'EAI_AGAIN') return first;
  // One retry for a transient reset or timeout; a host that is down still answers unreachable.
  return handshakeOnce(host, port, 8_000);
}

function classify(h: Handshake): CertCategory {
  if (!h.ok) return 'unreachable';
  if (h.authorized) return 'valid';
  const code = h.authError ?? '';
  if (/CERT_HAS_EXPIRED|CERT_UNTRUSTED_EXPIRED|CERT_REVOKED.*EXPIRED/i.test(code)) return 'expired';
  if (/SELF_SIGNED|SELF_SIGNED/i.test(code)) return 'self_signed';
  if (/ALTNAME|HOSTNAME/i.test(code)) return 'hostname_mismatch';
  const cert = h.cert;
  if (cert?.valid_to && new Date(cert.valid_to).getTime() < Date.now()) return 'expired';
  return 'untrusted';
}

function nameOf(part: tls.Certificate | undefined): string | null {
  if (!part) return null;
  const o = part.O ?? part.CN ?? part.OU;
  if (typeof o === 'string' && o.trim()) return o.trim();
  return null;
}

function subjectOf(cert: tls.PeerCertificate): string | null {
  const cn = cert.subject?.CN;
  return typeof cn === 'string' && cn ? cn : null;
}

const fmtDays = (n: number) => (n === 0 ? 'today' : n > 0 ? `${n} day${n === 1 ? '' : 's'} from now` : `${-n} day${-n === 1 ? '' : 's'} ago`);

export async function checkCertificate(rawHost: string): Promise<CertResult> {
  const { host, port } = normalizeHost(rawHost);
  const h = await handshake(host, port);
  const category = classify(h);
  const cert = h.cert;
  const issuer = nameOf(cert?.issuer);
  const subject = cert ? subjectOf(cert) : null;
  const fromDate = cert?.valid_from ? new Date(cert.valid_from) : null;
  const toDate = cert?.valid_to ? new Date(cert.valid_to) : null;
  const validFrom = fromDate && !Number.isNaN(fromDate.getTime()) ? fromDate.toISOString() : null;
  const validTo = toDate && !Number.isNaN(toDate.getTime()) ? toDate.toISOString() : null;
  const days = toDate && !Number.isNaN(toDate.getTime()) ? Math.floor((toDate.getTime() - Date.now()) / 86_400_000) : null;
  const valid = category === 'valid';
  const where = port === 443 ? host : `${host}:${port}`;

  let answer: string;
  if (category === 'valid') {
    answer = `Yes. The TLS certificate for ${where} is valid and trusted: issued by ${issuer ?? 'an unknown CA'}${subject && subject !== host ? ` to ${subject}` : ''}, valid until ${validTo} (${fmtDays(days ?? 0)}).`;
  } else if (category === 'expired') {
    answer = `No. The TLS certificate for ${where} is expired: issued by ${issuer ?? 'an unknown CA'}${subject && subject !== host ? ` to ${subject}` : ''}, it expired on ${validTo} (${fmtDays(days ?? 0)}).`;
  } else if (category === 'self_signed') {
    answer = `No. ${where} serves a self-signed certificate (issuer ${issuer ?? 'unknown'}), which is not trusted by public clients; it is valid until ${validTo}.`;
  } else if (category === 'hostname_mismatch') {
    answer = `No. The certificate served by ${where} does not match the hostname: it is issued by ${issuer ?? 'an unknown CA'} to ${subject ?? 'another name'} and is valid until ${validTo}.`;
  } else if (category === 'untrusted') {
    answer = `No. The certificate served by ${where} is not trusted: the chain does not verify against public trust stores (${h.authError ?? 'verification failed'}); issued by ${issuer ?? 'an unknown CA'}${subject ? ` to ${subject}` : ''}, valid until ${validTo}.`;
  } else {
    answer = `No. No TLS certificate could be checked for ${where}: the connection failed (${h.error ?? 'unreachable'}).`;
  }

  const brief =
    category === 'valid' ? `${host}: certificate valid, ${issuer ?? 'trusted'}, ${days ?? '?'} days left`
    : category === 'expired' ? `${host}: certificate expired ${validTo?.slice(0, 10) ?? ''}`.trim()
    : category === 'self_signed' ? `${host}: self-signed certificate`
    : category === 'hostname_mismatch' ? `${host}: certificate hostname mismatch`
    : category === 'untrusted' ? `${host}: certificate not trusted`
    : `${host}: unreachable (${h.error ?? 'no connection'})`;

  return {
    answer,
    brief: brief.slice(0, 80),
    host,
    port,
    certificate_valid: valid,
    valid,
    category,
    issuer,
    subject,
    valid_from: validFrom,
    valid_to: validTo,
    days_until_expiry: days,
    error: h.error,
    source: 'live TLS handshake with the host, verified against the system trust store',
  };
}
