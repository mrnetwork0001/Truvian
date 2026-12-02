/**
 * Each platform's package, generated from the one tool catalog (catalog.ts):
 *
 *   openApi('coze' | 'adp' | 'minds' | 'full')  OpenAPI 3.0 for plugin import (Coze "Import",
 *                                               ADP "Custom plugin > based on API > import", any app)
 *   cozePlugin()     the plugin form Coze asks for (name, description, auth, tools)
 *   adpPlugin()      the same for Tencent Cloud ADP, with each tool's manual-form fields
 *   mindsSkill()     the four parts a Minds Skill is made of (registry offering, app manifest,
 *                    tool schemas; the playbook is SKILL.md, written by hand)
 *   agentToolText()  the tools as an agent's system prompt lists them
 *
 * `npx tsx src/scripts/platforms-generate.ts` writes them under integrations/platforms/.
 */
import { ENVELOPE_SCHEMA, TOOLS, toolPath, type JsonSchema, type ToolSpec } from './catalog.js';
import type { ToolName } from './tools.js';

export type Flavor = 'coze' | 'adp' | 'minds' | 'full';

export const PUBLIC_ORIGIN = 'https://truvian.xyz';
const FLAVOR_TOOLS: Record<Flavor, ToolName[]> = {
  coze: ['list_intents', 'ask_intent', 'second_opinion', 'verify_claim', 'counterparty_check', 'payment_check', 'token_intel'],
  adp: ['list_intents', 'ask_intent', 'second_opinion', 'verify_claim', 'counterparty_check', 'payment_check', 'token_intel'],
  minds: ['token_intel'],
  full: TOOLS.map((t) => t.name),
};
const TITLES: Record<Flavor, string> = {
  coze: 'Truvian Telegraph Intelligence (Coze plugin)',
  adp: 'Truvian Telegraph Intelligence (Tencent Cloud ADP plugin)',
  minds: 'Truvian Game-Token Intelligence (Minds skill)',
  full: 'Truvian platform tools',
};
/**
 * Tencent Cloud ADP's tool form takes a description of at most 200 characters (a longer one is
 * refused on import), so its file carries these briefs instead of the catalog's full descriptions.
 */
const ADP_BRIEF: Record<string, string> = {
  list_intents: 'Find the Telegraph intent that answers a question (130+ live: prices, gas, sanctions, registries, CVEs, news, token data, fact-checks). Free. Use it before ask_intent.',
  ask_intent: 'Buy one answer to any Telegraph intent from the top-ranked miner under a spend cap: the typed answer, a receipt and a public signal; one retry on another miner if it fails.',
  second_opinion: 'Buy one more answer to an intent from the best-ranked miner not in exclude_miners. Use it when an answer looks wrong or a decision rests on one source.',
  verify_claim: 'Fact-check one statement through Telegraph miners: SUPPORTED, CONTRADICTED, DISPUTED or UNVERIFIED, with the reasoning, sources and a receipt.',
  counterparty_check: 'Screen a company before paying it: sanctions and corporate registry answers from Telegraph, judged by fixed rules into PROCEED, REVIEW or DECLINE.',
  payment_check: 'Was an agreed USDC payment delivered? Reads the transaction on Ethereum, Base, OP or Arbitrum plus a Telegraph lookup: delivered, not_delivered or needs_investigation.',
  token_intel: "One token's profile: on-chain supply and owner, Telegraph holders, price and liquidity, and a CLEAR / WATCH / RISK rating; optional claims judged TRUE / FALSE / UNVERIFIED.",
};
const ADP_PARAM_BRIEF: Record<string, string> = {
  params_json: 'The intent\'s params as JSON text, e.g. {"symbol":"ETH"}',
  max_usd: 'Per-call spend cap in USD (an answer costs about $0.01)',
};
function adpInput(schema: JsonSchema): JsonSchema {
  const props = (schema as { properties?: Record<string, JsonSchema> }).properties;
  if (!props) return schema;
  const out: Record<string, JsonSchema> = {};
  for (const [k, v] of Object.entries(props)) out[k] = ADP_PARAM_BRIEF[k] ? { ...v, description: ADP_PARAM_BRIEF[k] } : v;
  return { ...schema, properties: out };
}

const ERROR_SCHEMA: JsonSchema = { type: 'object', properties: { ok: { type: 'boolean' }, error: { type: 'string' }, message: { type: 'string' } } };

export function toolsFor(flavor: Flavor): ToolSpec[] {
  return FLAVOR_TOOLS[flavor].map((n) => TOOLS.find((t) => t.name === n)!);
}

export function openApi(flavor: Flavor, origin = PUBLIC_ORIGIN): Record<string, unknown> {
  const paths: Record<string, unknown> = {};
  for (const t of toolsFor(flavor)) {
    paths[toolPath(t.name)] = {
      post: {
        operationId: t.name,
        summary: t.title,
        description: flavor === 'adp' ? ADP_BRIEF[t.name] ?? t.description.slice(0, 200) : t.description,
        // Coze sets the key at plugin level (Service token, header X-Api-Key); an OpenAPI security
        // requirement on its tools fails there with "missing AuthenticationFunc", so the coze file declares none.
        ...(t.paid || flavor === 'coze' || flavor === 'adp' ? {} : { security: [] }),
        requestBody: { required: true, content: { 'application/json': { schema: flavor === 'adp' ? adpInput(t.input) : t.input, example: t.example } } },
        responses: {
          200: { description: 'The tool envelope: summary, result, evidence (receipts and signals) and spend', content: { 'application/json': { schema: ENVELOPE_SCHEMA(t.result) } } },
          400: { description: 'Invalid input', content: { 'application/json': { schema: ERROR_SCHEMA } } },
          ...(t.paid ? {
            401: { description: 'Missing or unknown API key', content: { 'application/json': { schema: ERROR_SCHEMA } } },
            429: { description: 'The key\'s daily spend cap is reached', content: { 'application/json': { schema: ERROR_SCHEMA } } },
          } : {}),
          504: { description: 'No answer within the deadline', content: { 'application/json': { schema: ERROR_SCHEMA } } },
        },
      },
    };
  }
  return {
    openapi: flavor === 'adp' ? '3.0.0' : '3.0.1',
    info: {
      title: TITLES[flavor],
      version: '1.0.0',
      // Coze limits a plugin's description to 50 characters when it is edited.
      description: flavor === 'coze' ? 'Telegraph miner answers with receipts and caps' : flavor === 'adp' ? 'Telegraph Protocol miner answers with spend caps, receipts and public signals.' : 'Live, specialist intelligence bought from Telegraph Protocol\'s ranked miners, with a spend cap, a receipt and a public signal for every answer, and fixed rules for every decision. Season II: answers are real, paid in test USDC on Telegraph\'s devnode.',
    },
    servers: [{ url: origin }],
    // Coze and ADP set the key at plugin level; a security requirement in the file fails there.
    ...(flavor === 'coze' || flavor === 'adp' ? {} : {
      components: { securitySchemes: { ApiKeyAuth: { type: 'apiKey', in: 'header', name: 'X-Api-Key' } } },
      security: [{ ApiKeyAuth: [] }],
    }),
    paths,
  };
}

const AUTH_NOTE = 'API key in header X-Api-Key (ask the Truvian operator for a key; each key has a daily spend cap)';

export function cozePlugin(origin = PUBLIC_ORIGIN): Record<string, unknown> {
  return {
    note: 'The fields Coze\'s "Create plugin" form asks for. Import openapi.json for the tools; this file is the values to type into the form, not an import format.',
    plugin_name: 'truvian_telegraph',
    plugin_display_name: 'Truvian Telegraph Intelligence',
    plugin_description: 'Live specialist intelligence from Telegraph Protocol\'s ranked miners (prices, sanctions, company registries, fact-checks, transactions, token supply and holders...) with a spend cap, a receipt and a public signal for every answer. Fixed rules decide; models do not.',
    create_method: 'Import (from file openapi.json, or from URL ' + `${origin}/api/platform/v1/openapi/coze)`,
    plugin_url: origin,
    auth: { type: 'Service', location: 'Header', parameter_name: 'X-Api-Key', service_token: '<your Truvian platform key>' },
    tools: toolsFor('coze').map((t) => ({ name: t.name, description: t.description, method: 'POST', path: toolPath(t.name), paid: t.paid })),
  };
}

const TYPE_ADP: Record<string, string> = { string: 'string', number: 'float', integer: 'int', boolean: 'bool', array: 'array', object: 'object' };

export function adpPlugin(origin = PUBLIC_ORIGIN): Record<string, unknown> {
  return {
    note: 'Tencent Cloud ADP: Plugin Marketplace > Custom Plugins > Create New Plugin > Based on API. Import openapi.json (OpenAPI 3.0.0); these are the same tools as manual-form values for when the import needs a fix by hand.',
    name: 'Truvian Telegraph Intelligence',
    description: 'Specialist intelligence from Telegraph Protocol\'s ranked miners with spend caps, receipts, public signals and second opinions; Truvian Shield\'s fixed rules decide.',
    authorization: { method: 'APIKey', location: 'Header', parameter_name: 'X-Api-Key', key_value: '<your Truvian platform key>' },
    import: { file: 'openapi.json', url: `${origin}/api/platform/v1/openapi/adp` },
    tools: toolsFor('adp').map((t) => ({
      tool_name: t.name,
      tool_description: t.description,
      method: 'POST',
      url: `${origin}${toolPath(t.name)}`,
      headers: [{ name: 'Content-Type', value: 'application/json' }],
      inputs: Object.entries(t.input.properties).map(([name, s]) => ({
        name, type: TYPE_ADP[String(s.type)] ?? 'string', required: t.input.required.includes(name), description: String(s.description ?? ''),
      })),
      outputs: [
        { name: 'ok', type: 'bool' }, { name: 'summary', type: 'string' }, { name: 'result', type: 'object' },
        { name: 'evidence', type: 'array', description: 'receipts and signals' }, { name: 'spend', type: 'object' },
      ],
    })),
  };
}

export function mindsSkill(origin = PUBLIC_ORIGIN): { registryOffering: Record<string, unknown>; appManifest: Record<string, unknown>; toolSchemas: Record<string, unknown> } {
  const t = TOOLS.find((x) => x.name === 'token_intel')!;
  return {
    registryOffering: {
      name: 'Game-Token Intelligence',
      handle: 'truvian-game-token-intel',
      tagline: 'Supply, holders, price, liquidity and news for any game or digital-asset token, checked against the chain, with a receipt for every fact.',
      description: 'Profiles one token for a trader, a game studio or a listing desk. The chain is read at one block for supply, decimals, upgradeability, owner and the balance of wallets you name; Telegraph Protocol\'s ranked miners supply holder count, USD price, pool liquidity and news, each with the miner, cost and public signal. Telegraph\'s supply is cross-checked against the chain, claims (a whitepaper\'s supply, a pitch deck\'s holder count) are judged TRUE / FALSE / UNVERIFIED, and fixed flags rate the token CLEAR, WATCH or RISK.',
      category: 'Digital assets / Research',
      provider: 'Truvian (independent Telegraph Season II entry)',
      pricing: 'About $0.03 per profile (three Telegraph answers at about $0.01 each; liquidity and news add $0.01 each). Season II: paid in test USDC on Telegraph\'s devnode.',
      inputs: Object.keys(t.input.properties),
      outputs: ['rating', 'supply (chain) and Telegraph cross-check', 'holders', 'price and market cap', 'liquidity', 'news', 'wallet shares', 'flags', 'claim verdicts', 'evidence with receipts'],
      evaluation: 'a labelled set and the measured results are in eval/ (eval/results.md)',
    },
    appManifest: {
      app: 'Truvian',
      base_url: origin,
      auth: { type: 'api_key', header: 'X-Api-Key', note: 'stored in My Connections; the Mind never holds it' },
      operations: [{ operationId: t.name, method: 'POST', path: toolPath(t.name) }],
      openapi: `${origin}/api/platform/v1/openapi/minds`,
      scopes: { reads: ['public chain state', 'Telegraph answers bought from the key\'s escrow allowance'], writes: [], spends: 'Telegraph answers only, under the key\'s daily cap and the per-call max_usd' },
    },
    toolSchemas: {
      tools: [{ name: t.name, description: t.description, input_schema: t.input, output_schema: ENVELOPE_SCHEMA(t.result) }],
    },
  };
}

/** The tools as an agent sees them in its system prompt: name, purpose and input fields. */
export function agentToolText(names: ToolName[]): string {
  return names.map((n) => {
    const t = TOOLS.find((x) => x.name === n)!;
    const fields = Object.entries(t.input.properties).map(([k, s]) => `${k}${t.input.required.includes(k) ? '' : '?'}: ${String(s.type)}${s.enum ? ` (${(s.enum as string[]).join('|')})` : ''}`);
    return `- ${t.name}(${fields.join(', ')})${t.paid ? ' [paid]' : ' [free]'}: ${t.description}`;
  }).join('\n');
}

/** Every generated package file, path (from the repo root) to its text. */
export function generatedFiles(origin = PUBLIC_ORIGIN): Record<string, string> {
  const j = (v: unknown) => `${JSON.stringify(v, null, 2)}\n`;
  const minds = mindsSkill(origin);
  return {
    'integrations/platforms/core/tools.json': j({ note: 'Generated from src/platforms/catalog.ts: the one description of the platform tools', tools: TOOLS.map((t) => ({ name: t.name, title: t.title, paid: t.paid, route: `POST ${toolPath(t.name)}`, description: t.description, input: t.input, output: ENVELOPE_SCHEMA(t.result), example: t.example })) }),
    'integrations/platforms/core/openapi.json': j(openApi('full', origin)),
    'integrations/platforms/coze/openapi.json': j(openApi('coze', origin)),
    'integrations/platforms/coze/plugin.json': j(cozePlugin(origin)),
    'integrations/platforms/tencent-adp/openapi.json': j(openApi('adp', origin)),
    'integrations/platforms/tencent-adp/plugin.json': j(adpPlugin(origin)),
    'integrations/platforms/animoca-minds/openapi.json': j(openApi('minds', origin)),
    'integrations/platforms/animoca-minds/skill/registry-offering.json': j(minds.registryOffering),
    'integrations/platforms/animoca-minds/skill/app-manifest.json': j(minds.appManifest),
    'integrations/platforms/animoca-minds/skill/tool-schemas.json': j(minds.toolSchemas),
  };
}
