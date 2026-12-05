/**
 * Free pre-registration checks for a miner YAML, following anjoman.ai's
 * "Check it yourself" (docs/miners/yaml-config) since the public validation
 * endpoint (POST anjoman.ai/dashboard/validate) no longer answers:
 *
 *   1. the file parses as YAML
 *   2. the schema's closed sets: the five required top-level fields, no key
 *      outside the documented top-level / endpoints[] / auth /
 *      semantics.signal_mapping sets, slug kebab-case with a letter, base_url
 *      http(s), every endpoint with description and intents, every endpoint
 *      intent listed in semantics.supported_intents, intent_mapping endpoints
 *      declared
 *   3. every supported intent is canonical on the current Diamond
 *      (isCanonicalIntent, a free eth_call)
 *   4. the slug is free, or already ours (node: /engine/validator/v1/miners/<slug>)
 *   5. with --gold-rush: Gold Rush's specialist filter picks the miner up and
 *      its extra-topic patterns do not misfire
 *
 *   npx tsx src/scripts/validate-miner-yaml.ts telegraph/truvian-qld-geo-miner.yaml [--gold-rush]
 *
 * Read-only: no transaction, no registration. The Diamond address is checked
 * against anjoman.ai/docs/protocol/addresses-and-params before any real
 * registration (see telegraph/REGISTRATION.md).
 */
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { createPublicClient, http, parseAbi } from 'viem';
import { sepolia } from 'viem/chains';

const DIAMOND = '0x72a70e949362670Bf8bceAd24eFC5b8f950aa08b' as const; // since 2026-11-17, per telegraph/REGISTRATION.md
const RPC = 'https://ethereum-sepolia-rpc.publicnode.com';
const NODE = 'https://devnode.telegraphprotocol.com';
const OUR_WALLETS = ['0xcd0a2370f2dc12c1802707b7d9ab3fec891e3c02', '0x72e01ba23b7403dee97093f269ff4545c201db63']; // 6194, and the NVIDIA miner's own wallet

const TOP = new Set(['version', 'kind', 'id', 'slug', 'protocol', 'name', 'description', 'base_url', 'docs', 'auth', 'endpoints', 'semantics',
  'input_schema', 'output_schema', 'intent_mapping', 'polling', 'cache_ttl_sec', 'rate_limit_per_sec', 'circuit_threshold', 'circuit_cooldown_seconds',
  'limitations', 'errors', 'on_chain']);
const ENDPOINT = new Set(['path', 'external_path', 'method', 'description', 'intents', 'params', 'endpoint_base_url', 'content_type', 'multipart_fields', 'param_map']);
const AUTH = new Set(['type', 'env_var', 'header_name', 'value_prefix', 'inject']);
const SIGNAL = new Set(['confidence_field', 'label_field', 'reason_field']);
const SEMANTICS = new Set(['signal_mapping', 'supported_intents']);

const file = process.argv[2];
if (!file) { console.error('usage: validate-miner-yaml.ts <file.yaml> [--gold-rush]'); process.exit(2); }
const errors: string[] = [];
const ok = (m: string) => console.log(`ok   ${m}`);
const fail = (m: string) => { errors.push(m); console.log(`FAIL ${m}`); };

const text = readFileSync(file, 'utf8');
let y: Record<string, any>;
try {
  y = parse(text);
  ok('YAML parses');
} catch (err) {
  console.log(`FAIL YAML does not parse: ${(err as Error).message}`);
  process.exit(1);
}

for (const k of ['version', 'kind', 'slug', 'name', 'base_url']) if (y[k] === undefined) fail(`(root): ${k} is required`);
for (const k of Object.keys(y)) if (!TOP.has(k)) fail(`(root): Additional property ${k} is not allowed`);
if (String(y.version) !== '1') fail('version must be "1"');
if (!['miner', 'validator', 'subnet'].includes(y.kind)) fail('kind must be miner, validator or subnet');
if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(String(y.slug)) || !/[a-z]/.test(String(y.slug))) fail('slug not kebab-case with a letter');
if (!/^https?:\/\//.test(String(y.base_url))) fail('base_url must start with http:// or https://');
if (y.auth) {
  for (const k of Object.keys(y.auth)) if (!AUTH.has(k)) fail(`auth: Additional property ${k} is not allowed`);
  if (!['bearer', 'header', 'none'].includes(y.auth.type)) fail('Invalid auth.type');
}
const supported: string[] = y.semantics?.supported_intents ?? [];
for (const k of Object.keys(y.semantics ?? {})) if (!SEMANTICS.has(k)) fail(`semantics: Additional property ${k} is not allowed`);
for (const k of Object.keys(y.semantics?.signal_mapping ?? {})) if (!SIGNAL.has(k)) fail(`semantics.signal_mapping: Additional property ${k} is not allowed`);
if (!supported.length) fail('Missing supported_intents');
const endpoints: Record<string, any>[] = y.endpoints ?? [];
if (!endpoints.some((e) => Array.isArray(e.intents) && e.intents.length)) fail('no endpoint declares any intents');
endpoints.forEach((e, i) => {
  for (const k of Object.keys(e)) if (!ENDPOINT.has(k)) fail(`endpoints.${i}: Additional property ${k} is not allowed`);
  for (const k of ['path', 'external_path', 'method']) if (!e[k]) fail(`endpoints.${i}: ${k} is required`);
  if (!e.description) fail(`endpoint ${e.path} has no description`);
  for (const intent of e.intents ?? []) if (!supported.includes(intent)) fail(`endpoint ${e.path} declares intent ${intent} not listed in semantics.supported_intents`);
  if (!e.params) console.log(`warn endpoint ${e.path} declares no params`);
});
for (const [intent, m] of Object.entries((y.intent_mapping ?? {}) as Record<string, any>)) {
  if (!supported.includes(intent)) fail(`intent_mapping ${intent} is not a supported intent`);
  if (!endpoints.some((e) => e.path === m.endpoint)) fail(`intent_mapping ${intent} names undeclared endpoint ${m.endpoint}`);
  for (const [field, out] of Object.entries((m.output ?? {}) as Record<string, any>)) if (!out?.path && !out?.formula) fail(`intent_mapping ${intent}.output.${field} reads no path`);
}
if (!errors.length) ok('schema: required fields, closed key sets, slug, base_url, endpoints, intents, intent_mapping');

const client = createPublicClient({ chain: sepolia, transport: http(RPC) });
const abi = parseAbi(['function isCanonicalIntent(string) view returns (bool)']);
for (const intent of supported) {
  const canonical = await client.readContract({ address: DIAMOND, abi, functionName: 'isCanonicalIntent', args: [intent] });
  canonical ? ok(`${intent} is canonical on ${DIAMOND}`) : fail(`unsupported intent ${intent}`);
}

const slug = await (await fetch(`${NODE}/engine/validator/v1/miners/${y.slug}`)).json() as Record<string, any>;
if (slug.error === 'miner not found') ok(`slug ${y.slug} is free`);
else {
  const owner = String(slug.miner?.MinerAddress ?? slug.miner?.miner_address ?? '').toLowerCase();
  OUR_WALLETS.includes(owner) ? ok(`slug ${y.slug} is ours (${owner})`) : fail(`slug ${y.slug} is used by ${owner || 'another miner'}`);
}

if (process.argv.includes('--gold-rush')) {
  // Gold Rush's filters (fexx301/oathcast payment-canary/src/gold-rush.ts, read 2026-12-05).
  const SPECIALIST = /\b(gold|goldfields?|mining|mines?|geolog\w*|queensland|minerals?|ore)\b/i;
  const NOT_SPECIALIST = /\b(bitcoin|hashprice|hash ?rate|crypto|token|defi|blockchain)\b/i;
  const EXTRA = { price: /gold[ -]price/i, price_real: /(closure|then) vs today|inflation-adjusted/i, land: /native title|land and rights/i, remain: /what might remain/i };
  const catalogue = `${y.name} ${y.description}`;
  SPECIALIST.test(catalogue) && !NOT_SPECIALIST.test(catalogue) ? ok('Gold Rush picks it up as a specialist') : fail('Gold Rush would not pick it up');
  const extra = Object.entries(EXTRA).filter(([, re]) => re.test(String(y.description))).map(([k]) => k);
  extra.length ? fail(`Gold Rush would also ask its extra questions: ${extra.join(', ')}`) : ok('no Gold Rush extra-topic pattern misfires');
  if (!supported.includes('RESEARCH_QUERY_GENERAL')) fail('Gold Rush only asks miners on RESEARCH_QUERY_GENERAL');
}

console.log(errors.length ? `\n${errors.length} problem(s)` : '\nclean');
process.exit(errors.length ? 1 : 0);
