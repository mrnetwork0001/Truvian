/**
 * Tests for Cascade's dependency map (src/live/deps.ts).
 *
 *   npx tsx src/scripts/test-deps.ts            offline checks only
 *   LIVE=1 npx tsx src/scripts/test-deps.ts     offline checks + live smoke (network)
 *
 * Offline checks use small fixtures written here (no protected inputs): domain
 * parsing, HTML resource extraction, evidence tiers and wording, the Yotpo
 * disabled-flag negative case, block classification, and depsVendor / depsChanges
 * against fixture snapshots in a temporary cache directory. The live smoke scans
 * bonds.com.au, billabong.com.au and boody.com into a temporary cache directory
 * (two sweeps, to exercise depsChanges), then checks depsLookup on bonds.com.au
 * and woolworths.com.au and depsVendor / depsShared for Yotpo.
 */
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  CAVEAT, DEPS_UA, SNAPSHOT_SCHEMA, WATCHLIST_SCHEMA,
  classifyBlock, depsChanges, depsLookup, depsShared, depsVendor, extractResources, fingerprint, isChallengeRedirect, listSnapshots, loadWatchlist, normalizeDomain, runSweep, wordingFor,
  type DependencySignal, type FingerprintInput, type HomepageFetch, type Snapshot, type SnapshotDomain,
} from '../live/deps.js';
import { LiveInputError, LiveNotFoundError } from '../live/common.js';

let failed = 0;
const check = (label: string, ok: boolean, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${label}${detail ? `  ${detail}` : ''}`);
  if (!ok) failed++;
};
const throws = async (label: string, fn: () => Promise<unknown>, cls: new (...args: never[]) => Error) => {
  try { await fn(); check(label, false, 'did not throw'); }
  catch (err) { check(label, err instanceof cls, err instanceof Error ? `${err.constructor.name}: ${err.message.slice(0, 80)}` : String(err)); }
};

const T0 = '2026-12-23T08:00:00.000Z';
const T1 = '2026-12-23T09:00:00.000Z';

function baseInput(over: Partial<FingerprintInput> = {}): FingerprintInput {
  return {
    domain: 'demo-retailer.com.au', observedAt: T0, headers: [], cookieNames: [], cnames: [], ns: [], mx: [], txt: [], html: null, tls: null, asn: [],
    ...over,
  };
}
const dep = (deps: DependencySignal[], provider: string) => deps.filter((d) => d.provider === provider);
const hasPhrase = (s: string, phrase: string) => s.toLowerCase().includes(phrase.toLowerCase());

// --- 1. domain parsing -------------------------------------------------------
check('domain: URL, www, port, path, case are normalised', normalizeDomain('https://www.Bonds.com.au:443/shop?x=1') === 'bonds.com.au');
check('domain: trailing dot and bare host', normalizeDomain('woolworths.com.au.') === 'woolworths.com.au' && normalizeDomain('auspost.com.au') === 'auspost.com.au');
check('domain: subdomain kept, www stripped', normalizeDomain('shop.bonds.com.au') === 'shop.bonds.com.au' && normalizeDomain('www.woolworths.com.au') === 'woolworths.com.au');
await throws('domain: empty rejected', async () => normalizeDomain(''), LiveInputError);
await throws('domain: words rejected', async () => normalizeDomain('not a domain'), LiveInputError);
await throws('domain: localhost rejected', async () => normalizeDomain('http://localhost/'), LiveInputError);
await throws('domain: IP rejected', async () => normalizeDomain('1.2.3.4'), LiveInputError);

// --- 2. HTML resource extraction --------------------------------------------
const html = [
  '<html><head>',
  '<script src="https://cdn-widgetsrepository.yotpo.com/v1/loader/ABC123?languageCode=en"></script>',
  '<link rel="stylesheet" href="https://use.typekit.net/xyz.css">',
  '<link rel="stylesheet" href="https://www.demo-retailer.com.au/own.css">',
  '<meta property="og:image" content="https://cdn.shopify.com/s/files/og.png">',
  '<script>window.yotpo = { loader: "https://staticw2.yotpo.com/KEY/widget.js" }; var own="https://www.demo-retailer.com.au/x.js";</script>',
  '</head><body>',
  '<img src="https://cdn.shopify.com/s/files/a.jpg" srcset="https://cdn.shopify.com/s/files/b.jpg 2x">',
  '<img src="data:image/png;base64,AAAA">',
  '<a href="https://www.instagram.com/brand">Instagram</a>',
  '<script>var t = "<a href=\\"https://link.example.net/x\\">";</script>',
  '</body></html>',
].join('\n');
const res = extractResources(html, 'demo-retailer.com.au');
check('html: yotpo loader script tag is a tag resource', res.get('cdn-widgetsrepository.yotpo.com')?.example.where === 'tag' && res.get('cdn-widgetsrepository.yotpo.com')?.count === 1);
check('html: typekit link tag found', res.get('use.typekit.net')?.example.tag === 'link');
check('html: staticw2 in inline script is inline-script', res.get('staticw2.yotpo.com')?.example.where === 'inline-script');
check('html: own domain and data: URIs ignored', !res.has('www.demo-retailer.com.au') && !res.has('demo-retailer.com.au'));
check('html: cdn.shopify.com counted from img src + srcset + meta', res.get('cdn.shopify.com')?.count === 3);
check('html: anchor hosts are not resources', !res.has('www.instagram.com'));
check('html: a tag inside an inline script string is not parsed as a tag', res.get('link.example.net')?.example.where === 'inline-script');

// --- 3. evidence tiers and wording ------------------------------------------
const full = fingerprint(baseInput({
  headers: [['server', 'Vercel'], ['x-vercel-id', 'fra1::abc'], ['powered-by', 'Shopify'], ['cf-ray', 'a6e59a7c9fc7ee86-MXP']],
  cookieNames: ['_shopify_essential', '__cf_bm', 'theme'],
  cnames: [{ from: 'www.demo-retailer.com.au', to: 'shops.myshopify.com' }],
  ns: ['a1-30.akam.net', 'ns-123.awsdns-45.org'],
  mx: ['10 example-com.mail.protection.outlook.com.'],
  txt: ['v=spf1 include:spf.protection.outlook.com include:_spf.google.com include:mail.zendesk.com -all', 'klaviyo-site-verification=Sr6vCi', 'MS=ms36580051', 'google-site-verification=abc'],
  html: '<script src="https://cdn-widgetsrepository.yotpo.com/v1/loader/ABC"></script><script>var s="https://staticw2.yotpo.com/x/widget.js";</script><link rel="stylesheet" href="https://use.typekit.net/abc.css">',
  tls: { ok: true, host: 'www.demo-retailer.com.au', issuerO: "Let's Encrypt", issuerCN: 'YE2', subjectO: null, subjectCN: 'www.demo-retailer.com.au', error: null },
  asn: [{ ip: '104.18.40.164', asn: '13335', holder: 'CLOUDFLARENET - Cloudflare, Inc.', prefix: '104.16.0.0/13' }],
}));
const deps = full.dependencies;
const yotpo = dep(deps, 'Yotpo');
check('tier: script tag host -> strong, wording "uses Yotpo", uses true', yotpo.filter((d) => d.tier === 'strong').length === 1 && yotpo.find((d) => d.tier === 'strong')!.wording === 'uses Yotpo' && yotpo.find((d) => d.tier === 'strong')!.uses === true && yotpo.filter((d) => d.tier === 'medium').every((d) => d.uses === false && d.wording.startsWith('observed on the homepage config')));
check('tier: strong evidence carries the exact URL', yotpo[0]!.evidence.includes('https://cdn-widgetsrepository.yotpo.com/v1/loader/ABC'));
check('tier: header -> strong "uses Vercel" and "uses Shopify"', dep(deps, 'Vercel')[0]?.wording === 'uses Vercel' && dep(deps, 'Shopify')[0]?.tier === 'strong');
check('tier: cookie -> strong "uses Cloudflare Bot Management"', dep(deps, 'Cloudflare Bot Management')[0]?.tier === 'strong' && dep(deps, 'Cloudflare Bot Management')[0]?.signal === 'set_cookie');
check('tier: CNAME target -> strong "uses Shopify"', dep(deps, 'Shopify').some((d) => d.signal === 'dns_cname' && d.tier === 'strong' && d.evidence === 'www.demo-retailer.com.au CNAME shops.myshopify.com'));
check('tier: inline script/config -> medium, "observed on the homepage config", never "uses"', dep(deps, 'Adobe Fonts (Typekit)')[0]?.tier === 'strong' && deps.every((d) => d.tier === 'strong' || !d.wording.startsWith('uses ')));
check('tier: NS -> medium "delegates its DNS to Akamai DNS (akam.net)"', dep(deps, 'Akamai DNS (akam.net)')[0]?.tier === 'medium' && dep(deps, 'Akamai DNS (akam.net)')[0]?.wording === 'delegates its DNS to Akamai DNS (akam.net)' && dep(deps, 'Akamai DNS (akam.net)')[0]?.uses === false);
check('tier: MX -> medium "routes its mail through Microsoft 365 (Exchange Online)"', dep(deps, 'Microsoft 365 (Exchange Online)')[0]?.wording === 'routes its mail through Microsoft 365 (Exchange Online)');
check('tier: SPF -> medium "authorises Microsoft 365 to send its mail"', dep(deps, 'Microsoft 365').some((d) => d.signal === 'dns_spf' && d.wording === 'authorises Microsoft 365 to send its mail' && d.tier === 'medium'));
check('tier: TXT verification -> medium "holds a Klaviyo verification record"', dep(deps, 'Klaviyo')[0]?.wording === 'holds a Klaviyo verification record' && dep(deps, 'Klaviyo')[0]?.signal === 'dns_txt');
check('tier: TXT MS= -> medium "holds a Microsoft 365 verification record"', dep(deps, 'Microsoft 365').some((d) => d.signal === 'dns_txt' && d.wording === 'holds a Microsoft 365 verification record'));
check('tier: SPF include:_spf.google.com -> medium Google Workspace', dep(deps, 'Google Workspace').some((d) => d.signal === 'dns_spf' && d.tier === 'medium'));
check('observation: TLS issuer and ASN never become dependencies', !deps.some((d) => d.provider === "Let's Encrypt" || d.provider.startsWith('AS13335')) && dep(deps, 'Cloudflare').every((d) => d.signal === 'http_header' || d.signal === 'set_cookie'));
check('observation: TLS and ASN listed separately with the observation-only note', full.observations.length === 2 && full.observations.every((o) => o.note.startsWith('Observation only')) && full.observations.some((o) => o.kind === 'tls_issuer' && o.subject === "Let's Encrypt") && full.observations.some((o) => o.kind === 'ip_asn' && o.subject.startsWith('AS13335')));
check('every dependency has evidence, tier, observed_at and wording', deps.every((d) => d.evidence.length > 0 && ['strong', 'medium', 'observation'].includes(d.tier) && d.observed_at === T0 && d.wording.length > 0));
check('dependencies are sorted strong first then by provider', deps.every((d, i) => i === 0 || ['strong', 'medium', 'observation'].indexOf(deps[i - 1]!.tier) <= ['strong', 'medium', 'observation'].indexOf(d.tier)));

// medium-only Yotpo (inline script only): never "uses Yotpo"
const inlineOnly = fingerprint(baseInput({ html: '<script>e.src="//staticw2.yotpo.com//widget.js?lang=en";</script>' }));
const yi = dep(inlineOnly.dependencies, 'Yotpo');
check('medium-only: inline Yotpo is medium, wording "observed on the homepage config", uses false', yi.length === 1 && yi[0]!.tier === 'medium' && yi[0]!.uses === false && yi[0]!.wording.startsWith('observed on the homepage config') && !yi[0]!.wording.startsWith('uses '));

// Yotpo disabled flag is not a dependency; a live config token is (medium)
const disabled = fingerprint(baseInput({ html: '<div data-x="1">"yotpoStarRatingEnabled":false,"yotpoStarRatingWidgetCode":""</div>' }));
check('negative: yotpoStarRatingEnabled:false is not counted', dep(disabled.dependencies, 'Yotpo').length === 0);
const configToken = fingerprint(baseInput({ html: '<script>var cfg = { yotpo_app_key: "vtpt2tx7h8lYkcv8Kkb7sFkgwJRva8l0kUOUY2hP" };</script>' }));
const yc = dep(configToken.dependencies, 'Yotpo');
check('config token: yotpo_app_key -> medium html_text "observed on the homepage config"', yc.length === 1 && yc[0]!.tier === 'medium' && yc[0]!.signal === 'html_text' && yc[0]!.wording.startsWith('observed on the homepage config'));

// blocked page: html is null, so no HTML-derived dependency, but headers still count
const blocked = fingerprint(baseInput({ headers: [['server', 'AkamaiGHost'], ['x-amz-cf-id', 'abc==']], html: null, txt: ['shopify-verification-code=abc'] }));
check('blocked: headers still give strong signals, TXT gives medium, no HTML signals', dep(blocked.dependencies, 'Akamai')[0]?.tier === 'strong' && dep(blocked.dependencies, 'Amazon CloudFront')[0]?.tier === 'strong' && dep(blocked.dependencies, 'Shopify')[0]?.tier === 'medium' && !blocked.dependencies.some((d) => d.signal === 'html_resource'));
check('wordingFor: strong uses; medium never says uses', wordingFor('http_header', 'strong', 'Vercel') === 'uses Vercel' && wordingFor('dns_spf', 'medium', 'Zendesk') === 'authorises Zendesk to send its mail' && wordingFor('dns_txt', 'medium', 'Klaviyo') === 'holds a Klaviyo verification record' && wordingFor('html_resource', 'medium', 'Yotpo') === 'observed on the homepage config (Yotpo)' && wordingFor('dns_ns', 'medium', 'Cloudflare DNS') === 'delegates its DNS to Cloudflare DNS' && wordingFor('dns_mx', 'medium', 'Mimecast') === 'routes its mail through Mimecast');
check('caveat wording is present and exact', CAVEAT === 'Shared infrastructure or a shared vendor is exposure, not evidence of a shared attack or of compromise.');
check('UA carries no email address', DEPS_UA === 'Truvian intelligence (+https://truvian.xyz)' && !DEPS_UA.includes('@'));

// article: "holds an Apple verification record", "holds a Microsoft 365 verification record"
check('wordingFor: a/an agrees with the provider name', wordingFor('dns_txt', 'medium', 'Apple') === 'holds an Apple verification record' && wordingFor('dns_txt', 'medium', 'Anthropic') === 'holds an Anthropic verification record' && wordingFor('dns_txt', 'medium', 'OpenAI') === 'holds an OpenAI verification record' && wordingFor('dns_txt', 'medium', 'HPE') === 'holds an HPE verification record' && wordingFor('dns_txt', 'medium', 'OneTrust') === 'holds a OneTrust verification record' && wordingFor('dns_txt', 'medium', 'Microsoft 365') === 'holds a Microsoft 365 verification record');

// block classification: bot-challenge redirects must not be parsed as the homepage
const mkFetch = (over: Partial<HomepageFetch>): HomepageFetch => ({
  requested_url: 'https://www.demo-retailer.com.au/', final_url: 'https://www.demo-retailer.com.au/', status: 200, hops: [], body: '<html></html>', bytes: 9000, error_type: null, error_detail: null, fetched_at: T0, ...over,
});
const captchaBody = `<!doctype html><html><head><title>Radware Captcha Page</title></head><body>We apologize for the inconvenience...but your activity and behavior on this site made us think that you are a bot.</body></html>`;
check('block: Radware captcha page served at HTTP 200 is not observable', classifyBlock(mkFetch({ final_url: 'https://validate.perfdrive.com/abc?ssk=x', body: captchaBody, bytes: 15040 }))?.type === 'radware_challenge');
check('block: redirect to a perfdrive host is a challenge even if the page text changes', classifyBlock(mkFetch({ final_url: 'https://validate.perfdrive.com/abc', body: '<html>' + 'x'.repeat(9000) + '</html>' }))?.type === 'radware_challenge');
check('block: an ordinary 200 page over 8 KB is not a block', classifyBlock(mkFetch({ body: '<html>' + 'x'.repeat(9000) + '</html>' })) === null);
check('block: HTTP 403 without a signature is http_error; timeout is timeout; NXDOMAIN is dns_nxdomain', classifyBlock(mkFetch({ status: 403, body: '<html>denied</html>' }))?.type === 'http_error' && classifyBlock(mkFetch({ body: null, status: null, bytes: 0, error_type: 'timeout' }))?.type === 'timeout' && classifyBlock(mkFetch({ body: null, status: null, bytes: 0, error_type: 'dns_nxdomain' }))?.type === 'dns_nxdomain');
check('block: isChallengeRedirect only matches known bot-challenge hosts', isChallengeRedirect('https://validate.perfdrive.com/x') && !isChallengeRedirect('https://www.demo-retailer.com.au/') && !isChallengeRedirect(null));

// --- 4. fixture snapshots for depsVendor and depsChanges ---------------------
const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'truvian-deps-test-'));
const cacheDir = path.join(tmpRoot, 'cache');
await fs.mkdir(cacheDir, { recursive: true });
const prevCache = process.env.DEPS_CACHE_DIR;
process.env.DEPS_CACHE_DIR = cacheDir;

function sig(provider: string, tier: 'strong' | 'medium', signal: DependencySignal['signal'], evidence: string, at: string): DependencySignal {
  const mediumWording = signal === 'html_resource' ? `observed on the homepage config (${provider})` : signal === 'dns_txt' ? `holds a ${provider} verification record` : `observed (${provider})`;
  return { provider, category: 'fixture', tier, signal, evidence, observed_at: at, wording: tier === 'strong' ? `uses ${provider}` : mediumWording, uses: tier === 'strong' };
}
function mkDomain(domain: string, at: string, opts: { blocked?: string | null; deps?: DependencySignal[]; bytes?: number } = {}): SnapshotDomain {
  const blocked = opts.blocked ?? null;
  const hp = blocked
    ? { url: `https://www.${domain}/`, final_url: null, http_status: 403, bytes: 500, blocked: true, block_type: blocked, detail: 'fixture block' }
    : { url: `https://www.${domain}/`, final_url: `https://www.${domain}/`, http_status: 200, bytes: opts.bytes ?? 100_000, blocked: false, block_type: null, detail: null };
  return {
    domain, name: `Fixture ${domain}`, sector: 'fixture', observed_at: at, homepage: hp,
    not_observable: blocked ? { scope: 'homepage HTML', block_type: blocked, detail: 'fixture block', note: 'not observable' } : null,
    dependencies: opts.deps ?? [], observations: [], conditional_exposure: [],
  };
}
function mkSnapshot(at: string, domains: SnapshotDomain[]): Snapshot {
  const map: Record<string, SnapshotDomain> = {};
  for (const d of domains) map[d.domain] = d;
  return { schema: SNAPSHOT_SCHEMA, captured_at: at, duration_ms: 1, watchlist_size: domains.length, failed_domains: [], domains: map };
}
const snapA = mkSnapshot(T0, [
  mkDomain('a.example', T0, { deps: [sig('Yotpo', 'strong', 'html_resource', 'cdn-widgetsrepository.yotpo.com x1 (tag-attribute) e.g. https://cdn-widgetsrepository.yotpo.com/v1/loader/A', T0), sig('Shopify', 'strong', 'http_header', 'powered-by: Shopify', T0), sig('Google', 'medium', 'dns_txt', 'TXT google-site-verification=abc', T0)] }),
  mkDomain('b.example', T0, { deps: [sig('Yotpo', 'medium', 'html_resource', 'staticw2.yotpo.com x1 (inline-script/config) e.g. //staticw2.yotpo.com/x/widget.js', T0)] }),
  mkDomain('c.example', T0, { blocked: 'cloudflare_challenge', deps: [sig('Cloudflare', 'strong', 'http_header', 'server: cloudflare', T0)] }),
  mkDomain('d.example', T0, { deps: [sig('Vercel', 'strong', 'http_header', 'server: Vercel', T0)] }),
  mkDomain('f.example', T0, { deps: [sig('New Relic', 'strong', 'html_resource', 'js-agent.newrelic.com x1 (tag-attribute) e.g. https://js-agent.newrelic.com/nr.js', T0)] }),
  mkDomain('g.example', T0, { deps: [sig('Java servlet', 'strong', 'http_header', 'x-powered-by: Servlet/3.0', T0), sig('Akamai', 'strong', 'dns_cname', 'www.g.example CNAME www.g.example.edgekey.net', T0)] }),
]);
const snapB = mkSnapshot(T1, [
  mkDomain('a.example', T1, { deps: [sig('Yotpo', 'strong', 'html_resource', 'cdn-widgetsrepository.yotpo.com x1 (tag-attribute) e.g. https://cdn-widgetsrepository.yotpo.com/v1/loader/A', T1), sig('Cloudflare', 'strong', 'http_header', 'server: cloudflare', T1), sig('Shopify', 'medium', 'dns_txt', 'TXT shopify-verification-code=abc', T1)] }),
  mkDomain('b.example', T1, { deps: [sig('Yotpo', 'medium', 'html_resource', 'staticw2.yotpo.com x1 (inline-script/config) e.g. //staticw2.yotpo.com/x/widget.js', T1)] }),
  mkDomain('c.example', T1, { blocked: 'cloudflare_challenge', deps: [sig('Cloudflare', 'strong', 'http_header', 'server: cloudflare', T1), sig('Yotpo', 'strong', 'html_resource', 'cdn-widgetsrepository.yotpo.com x1 (tag-attribute) e.g. https://cdn-widgetsrepository.yotpo.com/v1/loader/C', T1)] }),
  mkDomain('d.example', T1, { blocked: 'imperva_challenge', deps: [sig('Vercel', 'strong', 'http_header', 'server: Vercel', T1)] }),
  mkDomain('e.example', T1, { deps: [] }),
  mkDomain('f.example', T1, { deps: [], bytes: 15000 }),
  // g: observable in the baseline (Java servlet header), then a Radware captcha redirect (Apache header
  // from validate.perfdrive.com) in the latest sweep. Neither the lost Java servlet header nor the
  // captcha page's Apache header may be reported as a change.
  mkDomain('g.example', T1, { blocked: 'radware_challenge', deps: [sig('Apache httpd', 'strong', 'http_header', 'server: Apache', T1), sig('Akamai', 'strong', 'dns_cname', 'www.g.example CNAME www.g.example.edgekey.net', T1)] }),
]);
await fs.writeFile(path.join(cacheDir, 'snapshot-2026-12-23T08-00-00-000Z.json'), JSON.stringify(snapA));
await fs.writeFile(path.join(cacheDir, 'snapshot-2026-12-23T09-00-00-000Z.json'), JSON.stringify(snapB));

const snaps = await listSnapshots(cacheDir);
check('snapshots: listed in capture order', snaps.length === 2 && snaps[0]!.captured_at === T0 && snaps[1]!.captured_at === T1);

// --- 5. depsVendor ------------------------------------------------------------
const v: any = await depsVendor({ vendor: 'yotpo' });
check('vendor: strong domains are the ones with strong evidence only', v.strong_domains.length === 2 && v.strong_domains.map((d: any) => d.domain).join(',') === 'a.example,c.example');
check('vendor: medium-only domains listed separately, never counted as uses', v.medium_only_domains.length === 1 && v.medium_only_domains[0].domain === 'b.example' && v.medium_only_domains[0].signals[0].wording.startsWith('observed on the homepage config'));
check('vendor: counts and matched providers, including blocked domains without a match', v.matched_providers.join(',') === 'Yotpo' && v.counts.strong_domains === 2 && v.counts.medium_only_domains === 1 && v.counts.not_observable_without_match === 2 && v.not_observable_without_match[0].domain === 'd.example' && v.not_observable_without_match[1].domain === 'g.example');
check('vendor: answer states the count, the date and the caveat, never "uses" for medium', hasPhrase(v.answer, '2 of 7 watched domains showed strong evidence that they use Yotpo') && v.answer.includes('2026-12-23T09:00:00Z') && v.answer.includes(CAVEAT) && hasPhrase(v.answer, 'never as "uses Yotpo"'));
check('vendor: snapshot source is a snapshot name, not a local filesystem path', v.sources.length === 1 && v.sources[0].url.startsWith('snapshot:') && !JSON.stringify(v.sources).includes('/Users/'));
check('vendor: brief at most 80 characters', v.brief.length <= 80, `(${v.brief.length})`);
check('vendor: outputs never contain the word "affected"', !JSON.stringify(v).toLowerCase().includes('affected'));
const vNone: any = await depsVendor({ vendor: 'nosuchvendor' });
check('vendor: unknown vendor returns zero matches, not an error', vNone.strong_domains.length === 0 && vNone.medium_only_domains.length === 0 && vNone.matched_providers.length === 0 && hasPhrase(vNone.answer, 'No watched domain showed strong or medium evidence'));
const vShop: any = await depsVendor({ vendor: 'shopify' });
check('vendor: prefix match covers Shopify variants; a medium-only match is not a strong domain', vShop.matched_providers.join(',') === 'Shopify' && vShop.strong_domains.length === 0 && vShop.medium_only_domains.length === 1 && vShop.medium_only_domains[0].domain === 'a.example');
await throws('vendor: missing vendor is a 400', async () => depsVendor({}), LiveInputError);

// --- 6. depsChanges -----------------------------------------------------------
const ch: any = await depsChanges({});
check('changes: baseline is the previous snapshot and latest is the newest', ch.baseline_captured_at === T0 && ch.latest_captured_at === T1);
const ap = ch.appeared.map((a: any) => `${a.domain}:${a.provider}`).sort();
const dis = ch.disappeared.map((a: any) => `${a.domain}:${a.provider}`).sort();
check('changes: Cloudflare appeared on a.example; Google disappeared; Shopify changed tier', ap.includes('a.example:Cloudflare') && dis.includes('a.example:Google') && ch.tier_changed.some((t: any) => t.domain === 'a.example' && t.provider === 'Shopify' && t.from === 'strong' && t.to === 'medium'));
check('changes: a blocked-in-either-sweep domain has HTML signals excluded, not reported as appeared', !ap.some((x: string) => x.startsWith('c.example:')) && ch.html_not_comparable.some((x: any) => x.domain === 'c.example') && ch.html_not_comparable.some((x: any) => x.domain === 'd.example'));
check('changes: d.example went observable -> not observable; c stayed blocked', ch.newly_not_observable.some((x: any) => x.domain === 'd.example') && !ch.newly_not_observable.some((x: any) => x.domain === 'c.example'));
check('changes: a >2x homepage size change excludes HTML signals instead of reporting them disappeared', !dis.some((x: string) => x.startsWith('f.example:')) && ch.html_not_comparable.some((x: any) => x.domain === 'f.example' && x.reason === 'response_size_changed' && x.baseline_bytes === 100000 && x.latest_bytes === 15000));
check('changes: captcha-page headers are not reported as appeared/disappeared on a domain that became blocked', !ap.some((x: string) => x.startsWith('g.example:')) && !dis.some((x: string) => x.startsWith('g.example:')) && !ch.tier_changed.some((t: any) => t.domain === 'g.example') && ch.html_not_comparable.some((x: any) => x.domain === 'g.example' && x.reason === 'blocked') && ch.newly_not_observable.some((x: any) => x.domain === 'g.example' && x.block_type === 'radware_challenge'));
check('changes: answer says page-derived signals (headers and cookies included) were not compared for blocked domains', hasPhrase(ch.answer, 'page-derived dependencies (script/link tags, inline config, response headers and cookies) were not compared'));
check('changes: added and removed watchlist domains', ch.added_domains.join(',') === 'e.example' && ch.removed_domains.length === 0);
check('changes: answer has counts, dates and the caveat; brief <= 80', ch.answer.includes('appeared') && ch.answer.includes('disappeared') && ch.answer.includes('2026-12-23T08:00:00Z') && ch.answer.includes(CAVEAT) && ch.brief.length <= 80 && !JSON.stringify(ch).toLowerCase().includes('affected'));
const chSince: any = await depsChanges({ since: T0 });
check('changes: since selects the snapshot at or before the time', chSince.baseline_captured_at === T0 && chSince.latest_captured_at === T1);
await throws('changes: invalid since is a 400', async () => depsChanges({ since: 'not-a-date' }), LiveInputError);
await throws('changes: since before the first snapshot is a 404', async () => depsChanges({ since: '2026-12-23T07:00:00Z' }), LiveNotFoundError);
await throws('changes: since after the latest snapshot is a 404', async () => depsChanges({ since: '2026-12-23T23:00:00Z' }), LiveNotFoundError);

// empty cache dir: vendor and changes are 404, not invented data
const emptyDir = path.join(tmpRoot, 'empty');
await fs.mkdir(emptyDir, { recursive: true });
process.env.DEPS_CACHE_DIR = emptyDir;
await throws('vendor: no snapshot is a 404', async () => depsVendor({ vendor: 'yotpo' }), LiveNotFoundError);
await throws('changes: no snapshot is a 404', async () => depsChanges({}), LiveNotFoundError);
process.env.DEPS_CACHE_DIR = cacheDir;

// --- 7. watchlist -------------------------------------------------------------
const wl = await loadWatchlist();
const wlDomains = wl.domains.map((d) => d.domain);
const named = ['woolworths.com.au', 'bunnings.com.au', 'nab.com.au', 'auspost.com.au', 'homeaffairs.gov.au', 'coles.com.au', 'qantas.com', 'optus.com.au', 'medibank.com.au', 'jbhifi.com.au', 'kmart.com.au', 'bigw.com.au', 'myer.com.au', 'davidjones.com', 'chemistwarehouse.com.au', 'officeworks.com.au', 'woolworthsgroup.com.au'];
check('watchlist: schema and 94 unique normalised domains', wl.schema === WATCHLIST_SCHEMA && wl.domains.length === 94 && new Set(wlDomains).size === 94 && wlDomains.every((d) => normalizeDomain(d) === d));
check('watchlist: all 17 named large organisations present', named.every((d) => wlDomains.includes(d)));
check('watchlist: scout dead/wrong seeds removed and replacements present', !wlDomains.some((d) => ['hismile.com', 'hismile.com.au', 'penation.com', 'penation.com.au', 'zanui.com.au', 'mydeal.com.au', 'zeroco.com.au', 'rebel.com.au'].includes(d)) && wlDomains.includes('pe-nation.com') && wlDomains.includes('rebelsport.com.au') && wlDomains.includes('bonds.com.au'));
check('watchlist: every entry has a name and sector', wl.domains.every((d) => d.name.length > 1 && d.sector.length > 1));

// --- 8. live smoke (LIVE=1) ---------------------------------------------------
if (process.env.LIVE === '1') {
  const liveDir = path.join(tmpRoot, 'live-cache');
  const smoke = ['bonds.com.au', 'billabong.com.au', 'boody.com'];
  const t0 = Date.now();
  const sweep1 = await runSweep({ domains: smoke, cacheDir: liveDir, concurrency: 3 });
  check('live: runSweep scanned 3 domains and wrote a dated snapshot', sweep1.domains_scanned === 3 && sweep1.observable_domains === 3 && /snapshot-.*\.json$/.test(sweep1.snapshot_path), `${Date.now() - t0} ms`);
  process.env.DEPS_CACHE_DIR = liveDir;
  const lv: any = await depsVendor({ vendor: 'yotpo' });
  check('live: depsVendor yotpo shows the three retailers on strong evidence', lv.strong_domains.length === 3 && lv.medium_only_domains.length === 0 && lv.matched_providers.join(',') === 'Yotpo');
  check('live: depsVendor answer names Yotpo, the date and the caveat', hasPhrase(lv.answer, 'use Yotpo') && lv.answer.includes(CAVEAT) && lv.brief.length <= 80);
  await throws('live: depsChanges needs two snapshots', async () => depsChanges({}), LiveNotFoundError);
  const sweep2 = await runSweep({ domains: smoke, cacheDir: liveDir, concurrency: 3 });
  check('live: second sweep keeps the first snapshot', (await listSnapshots(liveDir)).length === 2 && sweep2.snapshot_path !== sweep1.snapshot_path);
  const lc: any = await depsChanges({});
  check('live: depsChanges compares the two sweeps and stays honest about noise', typeof lc.counts.appeared === 'number' && lc.counts.disappeared === 0 && lc.baseline_captured_at === sweep1.captured_at && lc.latest_captured_at === sweep2.captured_at, `appeared ${lc.counts.appeared}, disappeared ${lc.counts.disappeared}`);
  check('live: changes output never contains "affected"', !JSON.stringify(lc).toLowerCase().includes('affected'));

  const lb: any = await depsLookup({ domain: 'bonds.com.au' });
  const lbProviders = lb.providers.map((p: any) => `${p.provider}:${p.tier}`);
  check('live: depsLookup bonds.com.au is observable and strong on Vercel and Yotpo', lb.homepage.blocked === false && lb.homepage.http_status === 200 && lbProviders.includes('Vercel:strong') && lbProviders.includes('Yotpo:strong') && lb.not_observable === null);
  const lbOwn = [lb.answer, lb.brief, lb.method, lb.caveat, ...lb.conditional_exposure.map((c: any) => c.statement)].join(' ').toLowerCase();
  check('live: depsLookup answer leads with the domain, has the caveat, brief <= 80, no "affected" in its own wording', lb.answer.startsWith('bonds.com.au (Bonds):') && lb.answer.includes(CAVEAT) && lb.brief.length <= 80 && !lbOwn.includes('affected'));
  check('live: depsLookup lists sources with URLs and read_at', Array.isArray(lb.sources) && lb.sources.length >= 4 && lb.sources.every((s: any) => typeof s.url === 'string' && typeof s.status === 'string') && !Number.isNaN(Date.parse(lb.read_at)));
  check('live: conditional exposure is separate and says "would be exposed if"', Array.isArray(lb.conditional_exposure) && lb.conditional_exposure.length > 0 && lb.conditional_exposure.every((c: any) => c.statement.includes('would be exposed if')) && lb.conditional_exposure.some((c: any) => c.provider === 'Yotpo' && c.tier === 'strong'));

  const lw: any = await depsLookup({ domain: 'woolworths.com.au' });
  check('live: depsLookup woolworths.com.au reports the block as not observable, not as no dependency', lw.homepage.blocked === true && lw.not_observable !== null && lw.not_observable.block_type === 'http_error' && hasPhrase(lw.answer, 'not a finding of no dependency'));
  check('live: woolworths.com.au still has Akamai strong evidence from CNAME/headers and medium DNS signals', lw.providers.some((p: any) => p.provider === 'Akamai' && p.tier === 'strong') && lw.providers.some((p: any) => p.tier === 'medium'));

  // lounge.com.au: www.lounge.com.au is NXDOMAIN but the apex resolves and answers; the scan must fall back to the apex.
  const ll: any = await depsLookup({ domain: 'lounge.com.au' });
  check('live: lounge.com.au (www NXDOMAIN, apex resolves) is observable from the apex, not reported as not resolving', ll.homepage.blocked === false && ll.homepage.http_status === 200 && ll.homepage.url === 'https://lounge.com.au/' && ll.not_observable === null && ll.providers.some((p: any) => p.provider === 'Cloudflare' && p.tier === 'strong') && !hasPhrase(ll.answer, 'does not resolve'));

  const ls: any = await depsShared({ domains: smoke.join(',') });
  const lsYotpo = ls.shared.find((x: any) => x.provider === 'Yotpo');
  check('live: depsShared finds Yotpo shared by the three retailers on strong evidence', lsYotpo?.tier === 'strong' && lsYotpo?.domain_count === 3 && lsYotpo?.domains.length === 3);
  check('live: depsShared answer has counts, the caveat and never says "affected"', ls.answer.includes('share') && ls.answer.includes(CAVEAT) && ls.brief.length <= 80 && !JSON.stringify(ls).toLowerCase().includes('affected'));
  check('live: depsShared keeps shared observations out of attribution', ls.shared_observations.every((o: any) => !ls.shared.some((s: any) => s.provider === o.subject)) && ls.shared_observations.every((o: any) => o.note.startsWith('Observation only')));
  await throws('live: depsShared with one domain is a 400', async () => depsShared({ domains: 'bonds.com.au' }), LiveInputError);
  await throws('live: depsLookup with a bad domain is a 400', async () => depsLookup({ domain: 'not a domain' }), LiveInputError);
}

if (prevCache === undefined) delete process.env.DEPS_CACHE_DIR; else process.env.DEPS_CACHE_DIR = prevCache;
await fs.rm(tmpRoot, { recursive: true, force: true });

console.log(failed ? `\n${failed} check(s) FAILED` : '\nall checks passed');
process.exit(failed ? 1 : 0);
