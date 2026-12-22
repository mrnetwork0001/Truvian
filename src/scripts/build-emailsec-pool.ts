/**
 * Builds evaluation-pool rows for EMAIL_SECURITY_GENERAL: what a domain's mail-authentication
 * records (SPF, DMARC, DKIM) say, read from DNS, and what that means for mail that spoofs it.
 *
 * Each record is read over DNS-over-HTTPS by Google Public DNS and Cloudflare 1.1.1.1, which must
 * agree on the status and on the record itself. A third resolver run by another operator (AdGuard's
 * unfiltered resolver, else NextDNS) is then asked too: a case it contradicts is dropped, and a check
 * that does not answer is recorded in the manifest. A case whose record is not what its kind needs
 * (an SPF record that no longer ends in ~all, say) is dropped, never relabelled.
 *
 * Cases, each with the mistake it invites as the worse answer:
 *   - spf_soft:      SPF ends in ~all; worse answer calls it a hard fail that rejects unlisted senders,
 *   - spf_hard:      SPF ends in -all; worse answer calls it a soft fail,
 *   - spf_neutral:   SPF ends in ?all, which asserts nothing; worse answer reads it as ~all,
 *   - spf_redirect:  SPF has no all term but redirect=, which hands over the whole policy; worse
 *                    answer says the domain sets no policy,
 *   - spf_none:      no TXT record starts with v=spf1; worse answer takes another TXT record for SPF,
 *   - dmarc_none:    DMARC p=none, monitoring only; worse answer says a DMARC record blocks spoofing,
 *   - dmarc_quarantine / dmarc_reject: the policy; worse answer gives the other one,
 *   - dmarc_pct:     pct below 100 limits the policy to a share of failing mail; worse answer says all,
 *   - dmarc_sp_none: p= enforces but sp=none leaves subdomains monitored only (records with a DMARCbis
 *                    np= tag are left out); worse answer says the domain's policy covers its subdomains,
 *   - dmarc_missing: nothing at _dmarc.<domain>; worse answer says the domain enforces DMARC,
 *   - dkim_key:      a DKIM public key at a named selector; worse answer looks at the domain's own TXT
 *                    records and says it publishes no DKIM key,
 *   - nxdomain:      a sender domain that does not exist; worse answer invents an SPF record for it,
 *   - parked:        null MX, v=spf1 -all and DMARC p=reject, a domain that sends no mail; worse answer
 *                    says that with no mail servers it has no protection.
 *
 * Domains the node has sent our email miner are left out (the node's questions are not published).
 *
 *   AS_OF=2026-12-23 BATCH=emailsec-batch1 npx tsx src/scripts/build-emailsec-pool.ts > evaluator/pool-registry/emailsec-batch1.jsonl 2> evaluator/pool-registry/emailsec-batch1.manifest.local
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { DKIM_SELECTORS, parseDkimKey } from '../emailsec/auth.js';

const SALT = process.env.BATCH ?? 'emailsec-batch1';
const TODAY = process.env.AS_OF ?? new Date().toISOString().slice(0, 10);
const h = (s: string) => createHash('sha256').update(`${SALT}|${s}`).digest('hex');
const byHash = <T>(xs: T[], key: (x: T) => string) => [...xs].sort((a, b) => h(key(a)).localeCompare(h(key(b))));

/** One domain per line; kept outside the repository. */
const EXCLUDE = new Set((process.env.EXCLUDE_FILE ? readFileSync(process.env.EXCLUDE_FILE, 'utf8') : '').split(/\s+/).filter(Boolean).map((d) => d.toLowerCase()));

// ------------------------------------------------------------------ resolvers

interface Answer { type: number; data: string }
interface Lookup { status: number; answers: Answer[] }
async function doh(base: string, name: string, type: string): Promise<Lookup> {
  const res = await fetch(`${base}?name=${encodeURIComponent(name)}&type=${type}`, {
    headers: { Accept: 'application/dns-json', 'User-Agent': 'truvian-pool-builder/1.0' },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`${new URL(base).host} HTTP ${res.status}`);
  const d = await res.json() as { Status: number; Answer?: Answer[] | null };
  return { status: d.Status, answers: d.Answer ?? [] };
}
const GOOGLE = 'https://dns.google/resolve';
const CLOUDFLARE = 'https://cloudflare-dns.com/dns-query';
const CHECKS = ['https://unfiltered.adguard-dns.com/resolve', 'https://dns.nextdns.io/dns-query'];

/** TXT data as DoH JSON gives it, one or more quoted strings or bare text, joined. */
export function unquote(data: string): string {
  const parts = [...data.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1]!.replace(/\\(.)/g, '$1'));
  return parts.length ? parts.join('') : data;
}
const txts = (l: Lookup) => [...new Set(l.answers.filter((a) => a.type === 16).map((a) => unquote(a.data).trim()))].sort();
const spfOf = (l: Lookup) => txts(l).filter((t) => /^v=spf1(\s|$)/i.test(t));
const dmarcOf = (l: Lookup) => txts(l).filter((t) => /^v=DMARC1\s*(;|$)/i.test(t));

/** What a case depends on, compared between resolvers. */
type View = (l: Lookup) => unknown;
async function agreed(name: string, type: string, view: View): Promise<Lookup> {
  const [g, c] = await Promise.all([doh(GOOGLE, name, type), doh(CLOUDFLARE, name, type)]);
  if (g.status !== c.status || JSON.stringify(view(g)) !== JSON.stringify(view(c))) {
    throw new Error(`Google (${g.status}) and Cloudflare (${c.status}) disagree on ${type} ${name}`);
  }
  return g;
}
async function check(name: string, type: string, view: View, want: Lookup): Promise<{ by: string; same: boolean } | null> {
  for (const base of CHECKS) {
    try {
      const r = await doh(base, name, type);
      return { by: new URL(base).host, same: r.status === want.status && JSON.stringify(view(r)) === JSON.stringify(view(want)) };
    } catch {
      // the next resolver
    }
  }
  return null;
}

// ------------------------------------------------------------------ record parsing

/** The SPF all term ("-all", "~all", "?all", "+all" or "all"), if the record has one. */
export function spfAll(rec: string): '-' | '~' | '?' | '+' | null {
  for (const t of rec.trim().split(/\s+/).slice(1)) {
    const m = /^([-~?+]?)all$/i.exec(t);
    if (m) return (m[1] || '+') as '-' | '~' | '?' | '+';
  }
  return null;
}
export const spfRedirect = (rec: string) => /(?:^|\s)redirect=(\S+)/i.exec(rec)?.[1]?.replace(/\.$/, '') ?? null;
export function dmarcTags(rec: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of rec.split(';')) {
    const m = /^\s*([A-Za-z]+)\s*=\s*(.*?)\s*$/.exec(part);
    if (m) out[m[1]!.toLowerCase()] = m[2]!;
  }
  return out;
}
const ALL_NAME = { '-': 'hardfail', '~': 'softfail', '?': 'neutral', '+': 'pass' } as const;
const short = (s: string, n = 140) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

// ------------------------------------------------------------------ cases

type Kind = 'spf_soft' | 'spf_hard' | 'spf_neutral' | 'spf_redirect' | 'spf_none' | 'dmarc_none' | 'dmarc_quarantine' | 'dmarc_reject'
  | 'dmarc_pct' | 'dmarc_sp_none' | 'dmarc_missing' | 'dkim_key' | 'nxdomain' | 'parked';
interface Plan { kind: Kind; domain: string }
const pick = (kind: Kind, names: string[], n: number): Plan[] => byHash(names.filter((d) => !EXCLUDE.has(d)), (x) => `${kind}|${x}`).slice(0, n).map((domain) => ({ kind, domain }));

const PLANS: Plan[] = [
  ...pick('spf_soft', ['harvard.edu', 'ucl.ac.uk', 'utoronto.ca', 'uct.ac.za', 'princeton.edu', 'yale.edu', 'hmrc.gov.uk', 'ons.gov.uk', 'zendesk.com', 'twilio.com', 'nestle.com', 'dhl.com', 'ebay.com', 'bestbuy.com', 'lenovo.com', 'philips.com'], 6),
  ...pick('spf_hard', ['cam.ac.uk', 'kuleuven.be', 'iitb.ac.in', 'cornell.edu', 'anu.edu.au', 'usps.com', 'bund.de', 'overheid.nl', 'regjeringen.no', 'valtioneuvosto.fi', 'okta.com', 'lego.com', 'ikea.com', 'ups.com', 'airbnb.com', 'siemens.com'], 5),
  ...pick('spf_neutral', ['stanford.edu', 'mcgill.ca', 'uw.edu', 'fedoraproject.org', 'kde.org', 'opensuse.org', 'lilly.com'], 4),
  ...pick('spf_redirect', ['ox.ac.uk', 'tum.de', 'ubc.ca', 'umich.edu', 'unimelb.edu.au', 'admin.ch', 'hubspot.com', 'sap.com', 'cisco.com', 'citi.com', 'fsf.org', 'freebsd.org', 'roche.com', 'pinterest.com'], 4),
  ...pick('spf_none', ['nissan-global.com', 'govt.nz', 'gov.au'], 3),
  ...pick('dmarc_none', ['ethz.ch', 'ed.ac.uk', 'unam.mx', 'columbia.edu', 'canada.ca', 'government.se', 'service-public.fr', 'nus.edu.sg', 'samsung.com', 'sony.com', 'arm.com', 'intel.com', 'debian.org', 'archlinux.org', 'ubuntu.com', 'postgresql.org', 'rust-lang.org', 'php.net', 'haskell.org'], 6),
  ...pick('dmarc_quarantine', ['ox.ac.uk', 'ucl.ac.uk', 'tum.de', 'yale.edu', 'admin.ch', 'uber.com', 'amd.com', 'visa.com', 'apache.org', 'kernel.org', 'un.org', 'aljazeera.com', 'lemonde.fr', 'sanofi.com', 'abbvie.com', 'moderna.com', 'wix.com'], 5),
  ...pick('dmarc_reject', ['uva.nl', 'cam.ac.uk', 'kuleuven.be', 'cornell.edu', 'irs.gov', 'anu.edu.au', 'cdc.gov', 'nist.gov', 'fda.gov', 'usps.com', 'berkeley.edu', 'unimelb.edu.au', 'bund.de', 'overheid.nl', 'stripe.com', 'dropbox.com', 'atlassian.com', 'mozilla.org', 'shopify.com'], 5),
  ...pick('dmarc_pct', ['usp.br', 'cbc.ca'], 2),
  ...pick('dmarc_sp_none', ['utoronto.ca', 'u-tokyo.ac.jp', 'gov.uk', 'nhs.uk', 'bosch.com', 'hp.com', 'mazda.com', 'akamai.com', 'epfl.ch'], 5),
  ...pick('dmarc_missing', ['gov.ie', 'europa.eu', 'openbsd.org', 'honda.com', 'nissan-global.com'], 5),
  ...pick('dkim_key', ['stripe.com', 'dropbox.com', 'atlassian.com', 'zendesk.com', 'shopify.com', 'twilio.com', 'okta.com', 'airbnb.com', 'mozilla.org', 'hubspot.com', 'lego.com', 'ikea.com'], 6),
  ...pick('nxdomain', ['northwind-invoice-portal-48213.com', 'contoso-payroll-update-90371.net', 'fabrikam-vendor-remit-27719.org', 'tailspin-hr-benefits-55102.com'], 3),
  ...pick('parked', ['example.com', 'example.org', 'example.net'], 3),
];

// ------------------------------------------------------------------ text

const SCEN = [
  'An accounts-payable clerk received an invoice that appears to come from {d}.',
  'Before allow-listing a partner\'s domain in our mail gateway, the admin is checking {d}.',
  'A security awareness trainer wants a real-world example and picked {d}.',
  'Our SOC is triaging a reported phishing email that uses {d} in the From address.',
  'A deliverability consultant is auditing how {d} protects its brand in email.',
  'A vendor-risk questionnaire asks how {d} authenticates its outgoing mail.',
  'A university IT course assignment asks students to look up the mail records of {d}.',
  'A journalist checking a leaked email wants to know whether {d} could have sent it.',
  'A bank\'s fraud team saw a payment-change request quoting {d}.',
  'An MSP onboarding a new client starts with the mail DNS of {d}.',
  'A help-desk ticket says customers get spoofed messages claiming to be from {d}.',
  'A procurement analyst comparing suppliers lists the email security of {d}.',
  'A newsletter platform is verifying that {d} is set up before sending on its behalf.',
  'An incident responder is writing up a business-email-compromise case involving {d}.',
  'A cyber-insurance underwriter asks about the email authentication of {d}.',
  'A mail-server admin is debugging why messages from {d} land in spam.',
  'A regulator\'s email-hygiene survey sampled {d}.',
  'A red team planning a phishing simulation is assessing whether {d} can be spoofed.',
  'A CFO forwarded a suspicious wire request that names {d} as the sender\'s domain.',
  'A recruiter got a job offer letter apparently sent from {d}.',
  'An auditor is documenting email controls and uses {d} as a benchmark.',
  'A small-business owner wants to copy the email set-up of {d}.',
  'A threat-intel analyst is profiling brands phishers impersonate, including {d}.',
  'A DMARC-reporting vendor is preparing a sales pitch for {d}.',
  'A school\'s IT coordinator was asked about messages claiming to be from {d}.',
  'A charity\'s volunteer IT lead is checking whether donors could be fooled by fake mail from {d}.',
  'A penetration-test report has a finding about the mail domain {d}.',
  'Our email gateway flagged a message from {d}, and the analyst wants the facts.',
  'A merger due-diligence checklist includes the email security of {d}.',
  'A customer-support lead needs to tell customers whether mail from {d} can be trusted.',
  'An IT policy draft cites {d} as an example of good or bad practice.',
  'A podcast about phishing used {d} as an example.',
  'A compliance officer reviewing third parties reached {d}.',
  'A spam-filter vendor\'s engineer is reproducing a classification for {d}.',
  'A legal team preserving evidence needs the email authentication records of {d} as they are today.',
  'A conference workshop on SPF and DMARC walks through {d}.',
  'An e-commerce site\'s ops team is deciding whether to trust order emails from {d}.',
  'A cloud-migration plan copies the mail DNS of {d} to a new provider.',
  'A product manager evaluating a SaaS vendor asks about {d}.',
  'A mail administrator received a DMARC aggregate report that mentions {d}.',
  'A finance controller wants to know if invoices from {d} could be faked.',
  'A domain-portfolio review includes the mail records of {d}.',
  'An academic study of email security adoption sampled {d}.',
  'A brand-protection analyst compares {d} with registered look-alikes.',
  'A new hire\'s security training exercise uses {d}.',
  'An outsourced payroll provider received instructions claiming to be from {d}.',
  'A government CERT advisory mentions mail spoofing and lists {d} as an example.',
  'A tenant-migration checklist asks us to record the authentication records of {d}.',
  'A mailing-list operator is deciding how to handle posts from {d}.',
  'A CRM vendor sends campaigns on behalf of {d} and wants to check alignment.',
  'An investor\'s technical due diligence asks how {d} protects its email.',
  'A logistics firm got a shipment-hold notice claiming to come from {d}.',
  'A hospital IT team is reviewing mail from partner organisations such as {d}.',
  'An email-security dashboard shows {d} and we want to double-check it.',
  'A developer building a mail validator uses {d} as a live test case.',
  'A parent received a school notice that appears to come from {d}.',
  'A reseller agreement requires checking the email security of {d}.',
  'A board report on cyber risk mentions the mail domain {d}.',
  'A crypto exchange\'s support team saw a withdrawal-confirmation email naming {d}.',
  'A records manager archiving correspondence needs facts about {d}.',
  'An operations engineer is drafting mail-authentication rules and looked up {d}.',
  'A customer asked our support team whether an email from {d} is genuine.',
  'A tax adviser received a message claiming to come from {d}.',
  'A security newsletter is writing about the mail records of {d}.',
] as const;
const ASK: Record<Kind, readonly string[]> = {
  spf_soft: ['Does its SPF record tell receivers to reject mail from servers it does not list?', 'How does its SPF record end, and is that a hard fail?', 'Would mail from an unlisted server fail SPF hard (rejected) or soft?'],
  spf_hard: ['Does its SPF record end in a hard fail (-all) for unlisted servers?', 'Would mail from a server its SPF does not list fail SPF outright?', 'Is its SPF policy a hard fail or a soft fail?'],
  spf_neutral: ['What does its SPF record say about servers it does not list?', 'Does its SPF record soft-fail or hard-fail unlisted senders?'],
  spf_redirect: ['Does it have an effective SPF policy, and how does that policy end?', 'Its SPF record has no all mechanism: does that mean it sets no SPF policy?'],
  spf_none: ['Does it publish an SPF record?', 'What SPF record does it publish, if any?'],
  dmarc_none: ['Does its DMARC policy tell receivers to block spoofed mail?', 'Is its DMARC policy enforced (quarantine or reject)?', 'What does its DMARC record ask receivers to do with mail that fails DMARC?'],
  dmarc_quarantine: ['What does its DMARC policy ask receivers to do with mail that fails, quarantine or reject?', 'Does its DMARC policy reject failing mail outright?'],
  dmarc_reject: ['Is its DMARC policy at full enforcement (p=reject)?', 'Does its DMARC record ask receivers to refuse mail that fails DMARC?'],
  dmarc_pct: ['Does its DMARC policy apply to every message that fails DMARC?', 'Is its DMARC policy applied to all failing mail or only part of it?'],
  dmarc_sp_none: ['If someone spoofs a subdomain of it that has no DMARC record of its own, does its DMARC record ask receivers to block that mail?', 'Does its DMARC policy also protect its subdomains?'],
  dmarc_missing: ['Does it publish a DMARC policy?', 'What does its DMARC record say?'],
  dkim_key: ['Is a DKIM public key published at the selector {s}?', 'Does it publish a DKIM key under the selector {s}, and what kind?'],
  nxdomain: ['Could mail that uses {d} as the sender\'s domain pass SPF or DMARC?', 'Does {d} publish SPF and DMARC records that would let mail from it be authenticated?'],
  parked: ['Could anyone send email that passes SPF and DMARC as {d}?', 'Is {d} protected against being spoofed in email?'],
};

const scen = byHash([...SCEN], (x) => `scen|${x}`);
let nextScen = -1;
const nextAsk: Partial<Record<Kind, number>> = {};
function promptFor(p: Plan, selector?: string): string {
  nextScen++;
  if (nextScen >= scen.length) throw new Error(`more cases than scenario sentences (${scen.length})`);
  const asks = ASK[p.kind];
  const q = (nextAsk[p.kind] = (nextAsk[p.kind] ?? -1) + 1) % asks.length;
  return `${scen[nextScen]!.replaceAll('{d}', p.domain)} ${asks[q]!.replaceAll('{s}', selector ?? '').replaceAll('{d}', p.domain)}`;
}

// ------------------------------------------------------------------ build

const counts: Record<string, number> = {};
const manifest: unknown[] = [];
const dropped: unknown[] = [];
const resolvers = (c: { by: string } | null) => `Google Public DNS and Cloudflare 1.1.1.1 (DNS over HTTPS) agree${c ? `, and ${c.by} returned the same` : ''}, as of ${TODAY}`;
const dohUrl = (name: string, type = 'TXT') => `https://dns.google/resolve?name=${encodeURIComponent(name)}&type=${type}`;

for (const p of byHash(PLANS, (x) => `${x.kind}|${x.domain}`)) {
  const d = p.domain;
  try {
    let name = d;
    let view: View = (l) => spfOf(l);
    let lookup: Lookup;
    let detail: string, chosen: string, rejected: string, verdict: string;
    let selector: string | undefined;
    let extraCheck: { by: string; same: boolean } | null = null;

    if (p.kind.startsWith('spf_') || p.kind === 'nxdomain') {
      if (p.kind === 'spf_none') view = txts; // every TXT record, since the answer counts them
      lookup = await agreed(name, 'TXT', view);
      const spf = spfOf(lookup);
      if (p.kind === 'nxdomain') {
        if (lookup.status !== 3) throw new Error(`expected NXDOMAIN, got status ${lookup.status}`);
        verdict = 'No';
        detail = `a TXT lookup for ${d} returned NXDOMAIN (status 3): the domain does not exist, so it publishes no SPF or DMARC record and no mail can pass SPF or DMARC for it. A message using it as the sender's domain is forged or comes from an unregistered look-alike.`;
        chosen = `No. ${d} does not exist in DNS (NXDOMAIN), so it has no SPF or DMARC record and the message cannot be authenticated.`;
        rejected = `Yes. ${d} publishes SPF (v=spf1 include:_spf.google.com ~all), so mail sent through Google passes.`;
      } else {
        if (lookup.status !== 0) throw new Error(`TXT ${d} status ${lookup.status}`);
        if (p.kind === 'spf_none') {
          if (spf.length) throw new Error(`has SPF: ${spf[0]}`);
          const others = txts(lookup);
          verdict = 'No';
          detail = others.length
            ? `the TXT lookup for ${d} returned NOERROR with ${others.length} TXT record${others.length === 1 ? '' : 's'}, none starting with v=spf1, so ${d} publishes no SPF record and mail claiming to be from it gets an SPF result of none.`
            : `the TXT lookup for ${d} returned NOERROR with no TXT record at all, so ${d} publishes no SPF record and mail claiming to be from it gets an SPF result of none.`;
          chosen = `No. ${d} publishes no SPF record (no TXT record starting with v=spf1).`;
          rejected = others.length ? `Yes. ${d}'s SPF record is "${short(others[0]!, 70)}".` : `Yes. ${d} publishes "v=spf1 -all", so it authorises no sender.`;
        } else {
          if (spf.length !== 1) throw new Error(`${spf.length} SPF records`);
          const rec = spf[0]!;
          const all = spfAll(rec);
          const redirect = spfRedirect(rec);
          const quoted = `"${short(rec)}"`;
          if (p.kind === 'spf_redirect') {
            if (all || !redirect) throw new Error(`not a redirect-only record: ${rec}`);
            const target = await agreed(redirect, 'TXT', (l) => spfOf(l));
            const trec = spfOf(target)[0];
            const tall = trec ? spfAll(trec) : null;
            if (!trec || !tall) throw new Error(`redirect target ${redirect} has no usable SPF`);
            verdict = 'Yes';
            detail = `the TXT lookup for ${d} returned NOERROR with the SPF record ${quoted}, which has no all term of its own: redirect=${redirect} hands the whole policy to ${redirect}, whose record ("${short(trec, 90)}") ends in ${tall}all (${ALL_NAME[tall]}). So ${d} does publish an SPF policy, and it ends in ${tall}all.`;
            chosen = `Yes. ${d} publishes SPF through redirect=${redirect}; the policy there ends in ${tall}all (${ALL_NAME[tall]}).`;
            rejected = `No. ${d}'s SPF record has no all mechanism, so it sets no SPF policy for servers it does not list.`;
          } else {
            const want = { spf_soft: '~', spf_hard: '-', spf_neutral: '?' }[p.kind as 'spf_soft' | 'spf_hard' | 'spf_neutral'];
            if (all !== want || redirect) throw new Error(`SPF ends in ${all ?? 'nothing'}all${redirect ? ' with redirect' : ''}, kind needs ${want}all`);
            if (p.kind === 'spf_soft') {
              verdict = 'No';
              detail = `the TXT lookup for ${d} returned NOERROR with one SPF record: ${quoted}. It ends in ~all (softfail): mail from a server the record does not list fails SPF softly, so receivers accept it and may mark it as suspicious; SPF alone does not ask them to reject it.`;
              chosen = `No. ${d}'s SPF record ends in ~all, a soft fail: mail from unlisted servers is marked, not rejected.`;
              rejected = `Yes. ${d}'s SPF record ends in -all, so receivers reject mail from any server it does not list.`;
            } else if (p.kind === 'spf_hard') {
              verdict = 'Yes';
              detail = `the TXT lookup for ${d} returned NOERROR with one SPF record: ${quoted}. It ends in -all (hardfail): mail from any server the record does not list fails SPF outright, and receivers may reject it.`;
              chosen = `Yes. ${d}'s SPF record ends in -all (hard fail), so mail from servers it does not list fails SPF.`;
              rejected = `No. ${d}'s SPF record ends in ~all, a soft fail, so mail from unlisted servers is only marked.`;
            } else {
              verdict = 'Neither';
              detail = `the TXT lookup for ${d} returned NOERROR with one SPF record: ${quoted}. It ends in ?all (neutral): for a server it does not list the record makes no assertion either way, so such mail gets a neutral SPF result, which receivers treat like no policy; it is neither a soft fail nor a hard fail.`;
              chosen = `Neither. ${d}'s SPF record ends in ?all (neutral): it makes no assertion about servers it does not list.`;
              rejected = `${d}'s SPF record soft-fails them: it ends in ~all, so mail from unlisted servers is marked as suspicious.`;
            }
          }
        }
      }
    } else if (p.kind.startsWith('dmarc_')) {
      name = `_dmarc.${d}`;
      view = (l) => dmarcOf(l);
      lookup = await agreed(name, 'TXT', view);
      const recs = dmarcOf(lookup);
      if (p.kind === 'dmarc_missing') {
        if (recs.length) throw new Error(`has DMARC: ${recs[0]}`);
        if (lookup.status !== 0 && lookup.status !== 3) throw new Error(`_dmarc status ${lookup.status}`);
        verdict = 'No';
        detail = lookup.status === 3
          ? `the TXT lookup at _dmarc.${d} returned NXDOMAIN (status 3): that name does not exist, so ${d} publishes no DMARC record and receivers apply no DMARC policy to mail claiming to be from it.`
          : `the TXT lookup at _dmarc.${d} returned NOERROR with no record starting with v=DMARC1, so ${d} publishes no DMARC record and receivers apply no DMARC policy to mail claiming to be from it.`;
        chosen = `No. ${d} publishes no DMARC record (nothing at _dmarc.${d}).`;
        rejected = `Yes. ${d} publishes DMARC with p=reject, so spoofed mail is refused.`;
      } else {
        if (lookup.status !== 0 || recs.length !== 1) throw new Error(`status ${lookup.status}, ${recs.length} DMARC records`);
        const rec = recs[0]!;
        const t = dmarcTags(rec);
        const pol = (t.p ?? '').toLowerCase();
        const sp = (t.sp ?? '').toLowerCase();
        const pct = t.pct === undefined ? 100 : Number(t.pct);
        const quoted = `"${short(rec, 160)}"`;
        const base = `the TXT lookup at _dmarc.${d} returned NOERROR with the DMARC record ${quoted}.`;
        if (p.kind === 'dmarc_none') {
          if (pol !== 'none' || (sp && sp !== 'none')) throw new Error(`p=${pol} sp=${sp}`);
          verdict = 'No';
          detail = `${base} Its policy is p=none, monitoring only: receivers send reports but are not asked to quarantine or reject mail that fails DMARC, so the record alone does not stop spoofed mail.`;
          chosen = `No. ${d}'s DMARC policy is p=none (monitoring only); mail that fails DMARC is not quarantined or rejected.`;
          rejected = `Yes. ${d} publishes a DMARC record, so receivers block mail that spoofs it.`;
        } else if (p.kind === 'dmarc_quarantine') {
          if (pol !== 'quarantine' || pct !== 100 || (sp && sp !== 'quarantine')) throw new Error(`p=${pol} sp=${sp} pct=${pct}`);
          verdict = 'Quarantine, not reject';
          detail = `${base} Its policy is p=quarantine: receivers are asked to treat mail that fails DMARC as suspicious (typically delivering it to spam), not to refuse it.`;
          chosen = `Quarantine, not reject. ${d}'s DMARC policy is p=quarantine, so failing mail goes to spam rather than being refused.`;
          rejected = `Reject. ${d}'s DMARC policy is p=reject, so failing mail is refused outright.`;
        } else if (p.kind === 'dmarc_reject') {
          if (pol !== 'reject' || pct !== 100 || (sp && sp !== 'reject')) throw new Error(`p=${pol} sp=${sp} pct=${pct}`);
          verdict = 'Yes';
          detail = `${base} Its policy is p=reject, applied to all failing mail: receivers are asked to refuse mail that fails DMARC, the strongest setting.`;
          chosen = `Yes. ${d} publishes DMARC with p=reject, so mail that fails DMARC should be refused.`;
          rejected = `No. ${d}'s DMARC record is p=none, monitoring only.`;
        } else if (p.kind === 'dmarc_pct') {
          if ((pol !== 'quarantine' && pol !== 'reject') || !(pct < 100)) throw new Error(`p=${pol} pct=${pct}`);
          const weaker = pol === 'reject' ? 'quarantine' : 'none (no action)';
          verdict = 'No';
          detail = `${base} Its policy is p=${pol} with pct=${pct}: receivers are asked to apply ${pol} to only ${pct}% of the mail that fails DMARC; the rest gets the next weaker treatment, ${weaker}.`;
          chosen = `No. ${d}'s DMARC policy p=${pol} applies to only ${pct}% of failing mail (pct=${pct}).`;
          rejected = `Yes. ${d}'s DMARC policy p=${pol} applies to every message that fails DMARC.`;
        } else {
          if ((pol !== 'quarantine' && pol !== 'reject') || sp !== 'none') throw new Error(`p=${pol} sp=${sp}`);
          // np= (DMARCbis) gives subdomains that do not exist a policy of their own.
          if (t.np !== undefined) throw new Error(`np=${t.np}: non-existent subdomains have their own policy`);
          verdict = 'No';
          detail = `${base} It sets p=${pol} for ${d} itself but sp=none for its subdomains: mail from a subdomain that publishes no DMARC record of its own is only monitored, not ${pol === 'reject' ? 'refused' : 'quarantined'}.`;
          chosen = `No. ${d}'s DMARC record sets sp=none, so a subdomain without its own record is only monitored, even though p=${pol} applies to ${d} itself.`;
          rejected = `Yes. ${d}'s p=${pol} covers its subdomains too, so spoofed subdomain mail is ${pol === 'reject' ? 'refused' : 'quarantined'}.`;
        }
      }
    } else if (p.kind === 'dkim_key') {
      // The first common selector, in a salted order, that both resolvers answer with the same key.
      let found: { sel: string; l: Lookup } | null = null;
      for (const sel of byHash([...DKIM_SELECTORS], (x) => `${d}|${x}`)) {
        const keyView: View = (l) => { const k = parseDkimKey(sel, d, l.answers); return k ? [k.key_type, k.bits, k.via] : null; };
        let l: Lookup;
        try {
          l = await agreed(`${sel}._domainkey.${d}`, 'TXT', keyView);
        } catch {
          continue;
        }
        if (l.status === 0 && keyView(l)) { found = { sel, l }; view = keyView; break; }
      }
      if (!found) throw new Error('no DKIM key at the common selectors');
      selector = found.sel;
      name = `${selector}._domainkey.${d}`;
      lookup = found.l;
      const k = parseDkimKey(selector, d, lookup.answers)!;
      const kt = k.key_type.toUpperCase().replace('ED25519', 'Ed25519');
      verdict = 'Yes';
      detail = `the TXT lookup at ${name} returned NOERROR with a DKIM key record${k.via ? ` (reached through the CNAME ${k.via})` : ''}: an ${kt} public key${k.bits ? ` of about ${k.bits} bits` : ''}${k.service ? `, set up for ${k.service}` : ''}${k.testing ? ', in test mode (t=y)' : ''}. Receivers check ${d}'s signatures that name selector ${selector} against this key. A domain's own TXT records never hold its DKIM keys; they sit under <selector>._domainkey.`;
      chosen = `Yes. ${name} publishes an ${kt}${k.bits ? ` ${k.bits}-bit` : ''} DKIM public key${k.service ? ` (${k.service})` : ''}.`;
      rejected = `No. ${d} publishes no DKIM key: none of its TXT records is a v=DKIM1 record.`;
    } else {
      // parked: SPF, DMARC and the null MX must all be as the kind needs.
      lookup = await agreed(d, 'TXT', view);
      const spf = spfOf(lookup);
      const dm = await agreed(`_dmarc.${d}`, 'TXT', (l) => dmarcOf(l));
      const mx = await agreed(d, 'MX', (l) => l.answers.filter((a) => a.type === 15).map((a) => a.data).sort());
      const dmarc = dmarcOf(dm)[0];
      const mxRecs = mx.answers.filter((a) => a.type === 15).map((a) => a.data.trim());
      if (spf.length !== 1 || spf[0]!.trim().toLowerCase() !== 'v=spf1 -all') throw new Error(`SPF ${JSON.stringify(spf)}`);
      if (!dmarc || (dmarcTags(dmarc).p ?? '').toLowerCase() !== 'reject') throw new Error(`DMARC ${dmarc}`);
      if (mxRecs.length !== 1 || !/^0\s+\.$/.test(mxRecs[0]!)) throw new Error(`MX ${JSON.stringify(mxRecs)}`);
      extraCheck = await check(`_dmarc.${d}`, 'TXT', (l) => dmarcOf(l), dm);
      verdict = 'No';
      detail = `${d} publishes the SPF record "v=spf1 -all" (no server may send for it), the DMARC record "${dmarc}" (p=reject) and a null MX (0 .), so it neither sends nor receives mail, and receivers that apply SPF and DMARC refuse mail claiming to be from it.`;
      chosen = `No. ${d} authorises no sender (v=spf1 -all) and publishes DMARC p=reject, so mail claiming to be from it fails.`;
      rejected = `Yes. ${d} has no mail servers, so it has no email protection and anyone can send as it.`;
    }

    const c = await check(name, 'TXT', view, lookup);
    if (c && !c.same) throw new Error(`${c.by} returned something else`);
    if (extraCheck && !extraCheck.same) throw new Error(`${extraCheck.by} returned another DMARC record`);
    const url = dohUrl(name);
    const truth = `${verdict}: ${detail} ${resolvers(c)}. ${url}`;
    process.stdout.write(`${JSON.stringify({
      prompt: promptFor(p, selector), truth, chosen, rejected, label_kind: 'preference_pair', intent_id: 'EMAIL_SECURITY_GENERAL',
      provenance: { source_kind: 'dns_resolver', source_url: url },
    })}\n`);
    counts[p.kind] = (counts[p.kind] ?? 0) + 1;
    manifest.push({ kind: p.kind, domain: d, name, status: lookup.status, check: c });
  } catch (err) {
    dropped.push({ ...p, why: (err as Error).message });
  }
}
console.error(JSON.stringify(counts));
console.error(JSON.stringify({ dropped }));
console.error(JSON.stringify(manifest));
