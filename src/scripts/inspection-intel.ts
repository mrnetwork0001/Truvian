/**
 * NVIDIA #27 Industrial Visual Inspection Intelligence, end to end.
 *
 *   npx tsx src/scripts/inspection-intel.ts --prepare
 *       fetch the 18 DeepPCB boards (pinned commit) and their annotations,
 *       cut 3 x 3 tiles with macOS `sips`, write industrial/inspection/data/
 *       (tiles + manifest.json with labels, source URLs and SHA-256s)
 *   DOTENV_CONFIG_PATH=/path/.env npx tsx src/scripts/inspection-intel.ts
 *       inspect every tile with two NVIDIA vision models, escalate uncertain
 *       boards to Telegraph, score against the labels, write
 *       industrial/runs/inspection-<timestamp>.json
 *   INSPECT_LIMIT=9 / INSPECT_NO_TELEGRAPH=1 for a quick check
 */
import 'dotenv/config';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Buyer, num, str } from '../industrial/buyer.js';
import { MODELS, callCostUsd, nimChat, usageSummary, type NimUsage } from '../industrial/nim.js';
import { DEEPPCB_COMMIT, RAW_BASE, parseAnnotation, tilesFor, type Tile } from '../industrial/inspection/dataset.js';
import { INSPECT_PROMPT, POLICIES, parseReading, scorePolicy, type Reading, type TileReadings } from '../industrial/inspection/inspect.js';

const DATA = resolve('industrial/inspection/data');
const MANIFEST = join(DATA, 'manifest.json');
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');

interface Board { id: string; testUrl: string; templateUrl: string; annotationUrl: string; testSha256: string; templateSha256: string; defects: number; tiles: Tile[] }

async function fetchBuf(url: string): Promise<Buffer> {
  const r = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}

async function prepare() {
  // DeepPCB's own test split (PCBData/test.txt): every 28th line, 18 boards across its groups
  const list = (await fetchBuf(RAW_BASE + 'test.txt')).toString('utf8').trim().split(/\r?\n/);
  const picked = list.filter((_, i) => i % 28 === 0);
  mkdirSync(join(DATA, 'tiles'), { recursive: true });
  const tmp = mkdtempSync(join(tmpdir(), 'deeppcb-'));
  const boards: Board[] = [];
  for (const line of picked) {
    const [img, ann] = line.trim().split(/\s+/);
    const id = img!.split('/').pop()!.replace(/\.jpg$/, '');
    const testUrl = RAW_BASE + img!.replace(/\.jpg$/, '_test.jpg');
    const templateUrl = RAW_BASE + img!.replace(/\.jpg$/, '_temp.jpg');
    const annotationUrl = RAW_BASE + ann!;
    const [test, temp, txt] = await Promise.all([fetchBuf(testUrl), fetchBuf(templateUrl), fetchBuf(annotationUrl)]);
    const boxes = parseAnnotation(txt.toString('utf8'));
    writeFileSync(join(tmp, `${id}_test.jpg`), test);
    writeFileSync(join(tmp, `${id}_temp.jpg`), temp);
    const tiles = tilesFor(id, boxes);
    for (const t of tiles) for (const kind of ['test', 'temp']) {
      // sips: -c <height> <width> --cropOffset <y> <x>
      execFileSync('sips', ['-c', String(t.h), String(t.w), '--cropOffset', String(t.y), String(t.x), join(tmp, `${id}_${kind}.jpg`), '--out', join(DATA, 'tiles', `${t.id}_${kind}.jpg`)], { stdio: 'ignore' });
    }
    boards.push({ id, testUrl, templateUrl, annotationUrl, testSha256: sha(test), templateSha256: sha(temp), defects: boxes.length, tiles });
    console.error(`${id}: ${boxes.length} defects, tiles ${tiles.map((t) => t.label[0]).join('')}`);
  }
  writeFileSync(MANIFEST, JSON.stringify({ source: 'https://github.com/tangsanli5201/DeepPCB', commit: DEEPPCB_COMMIT, licence: 'MIT', selection: 'PCBData/test.txt, every 28th line', boards }, null, 2) + '\n');
  console.error(`wrote ${MANIFEST}`);
}

async function run() {
  if (!existsSync(MANIFEST)) throw new Error('run with --prepare first');
  const startedAt = new Date().toISOString();
  const manifest = JSON.parse(readFileSync(MANIFEST, 'utf8')) as { boards: Board[] };
  const limit = Number(process.env.INSPECT_LIMIT ?? 0) || Infinity;
  const tiles = manifest.boards.flatMap((b) => b.tiles).slice(0, limit);
  const usage: NimUsage = {};
  const img = (p: string) => ({ type: 'image_url' as const, image_url: { url: 'data:image/jpeg;base64,' + readFileSync(p).toString('base64') } });

  const read = async (model: string, t: Tile) => {
    const out = await nimChat(model, [{ role: 'user', content: [{ type: 'text', text: INSPECT_PROMPT }, img(join(DATA, 'tiles', `${t.id}_temp.jpg`)), img(join(DATA, 'tiles', `${t.id}_test.jpg`))] }], usage, 300);
    let reading: Reading | null = null, error: string | null = null;
    try { reading = parseReading(out.text); } catch (e) { error = `unparseable: ${(e as Error).message}; ${out.text.slice(0, 200)}`; }
    return { reading, error, ms: out.ms, listPriceUsd: callCostUsd(model, out.promptTokens, out.completionTokens), promptTokens: out.promptTokens, completionTokens: out.completionTokens };
  };

  type Rec = { tile: Tile; nano: Awaited<ReturnType<typeof read>> | { reading: null; error: string }; super: Awaited<ReturnType<typeof read>> | { reading: null; error: string } };
  const recs: Rec[] = [];
  let next = 0;
  const worker = async () => {
    while (next < tiles.length) {
      const t = tiles[next++]!;
      const safe = (m: string) => read(m, t).catch((e: Error) => ({ reading: null, error: e.message.slice(0, 200) }));
      const [nano, sup] = await Promise.all([safe(MODELS.nanoOmni), safe(MODELS.superVl)]);
      recs.push({ tile: t, nano, super: sup });
      if (recs.length % 18 === 0) console.error(`  ${recs.length}/${tiles.length}`);
    }
  };
  await Promise.all(Array.from({ length: 3 }, worker));
  recs.sort((a, b) => a.tile.id.localeCompare(b.tile.id));
  const readings: TileReadings[] = recs.map((r) => ({ tile: r.tile, nano: r.nano.reading, super: r.super.reading }));

  // Escalation: boards with at least one tile the two models disagree on
  const uncertainBoards = [...new Set(readings.filter((t) => t.tile.label !== 'boundary' && POLICIES['consensus, disagreement escalated']!(t).decision === 'hold').map((t) => t.tile.board))];
  const buyer = new Buyer({ capUsd: 0.1 });
  const escalations: Array<Record<string, unknown>> = [];
  if (process.env.INSPECT_NO_TELEGRAPH !== '1') {
    const boards = manifest.boards.filter((b) => uncertainBoards.includes(b.id)).slice(0, 6);
    for (const b of boards) {
      const a = await buyer.buy('inspection-cell-1', `integrity of board ${b.id} test image`, 'IMAGE_VERIFICATION_GENERAL', { image_url: b.testUrl }, `Has this image been digitally manipulated or edited? ${b.testUrl}`);
      escalations.push({ board: b.id, image: 'test', url: b.testUrl, documented: 'artificial defects added by the dataset authors (DeepPCB README)', verdict: str(a.fields, 'verdict'), confidence: num(a.fields, 'confidence'), summary: str(a.fields, 'summary'), ok: a.ok, receipt: a.receipt, signal: a.signal, minerName: a.minerName, costUsd: a.costUsd, error: a.error });
    }
    // Two templates as a contrast (documented as "manually checked and cleaned", edits not stated)
    for (const b of boards.slice(0, 2)) {
      const a = await buyer.buy('inspection-cell-1', `integrity of board ${b.id} template image`, 'IMAGE_VERIFICATION_GENERAL', { image_url: b.templateUrl }, `Has this image been digitally manipulated or edited? ${b.templateUrl}`);
      escalations.push({ board: b.id, image: 'template', url: b.templateUrl, documented: 'defect-free template, "manually checked and cleaned" (DeepPCB README); whether pixels were edited is not stated', verdict: str(a.fields, 'verdict'), confidence: num(a.fields, 'confidence'), summary: str(a.fields, 'summary'), ok: a.ok, receipt: a.receipt, signal: a.signal, minerName: a.minerName, costUsd: a.costUsd, error: a.error });
    }
  }
  const manipulatedCalls = escalations.filter((e) => e.image === 'test' && typeof e.verdict === 'string' && /manipulated|synthetic/i.test(e.verdict as string)).length;

  // Cost per inspected tile, by policy: list price of the model calls each policy needs + Telegraph per escalated board
  const priceOf = (m: 'nano' | 'super') => recs.map((r) => ('listPriceUsd' in r[m] ? r[m].listPriceUsd : null));
  const superCost = priceOf('super').reduce<number>((a, b) => a + (b ?? 0), 0);
  const superPerTile = superCost / Math.max(1, recs.length);
  const tieredSuperCalls = readings.filter((t) => !(t.nano && t.nano.verdict === 'clean' && t.nano.confidence >= 0.9)).length;
  const policies = Object.entries(POLICIES).map(([name, p]) => {
    const s = scorePolicy(readings, p);
    const superShare = name === 'nano alone' ? 0 : name.startsWith('tiered') ? tieredSuperCalls / Math.max(1, readings.length) : 1;
    const tg = name.startsWith('consensus') ? buyer.spent : 0;
    return {
      policy: name, ...s,
      usdPerTileKnown: Math.round((superPerTile * superShare + tg / Math.max(1, readings.length)) * 1e7) / 1e7,
      costNote: name === 'super alone' ? 'Super VL list price' : name === 'nano alone' ? 'Nano Omni has no published paid price: unknown, shown as 0' : 'Super VL list price for the calls the policy makes; Nano Omni unknown (0 here)' + (tg ? '; plus Telegraph escalations' : ''),
    };
  });
  for (const p of policies) console.error(`${p.policy}: caught ${p.caught}/${p.defective}, missed ${p.missed}, false+ ${p.falsePositives}/${p.clean}, held ${p.held}, type ${p.typeMatch}`);

  const out = {
    useCase: 'NVIDIA #27 Industrial Visual Inspection Intelligence',
    startedAt, finishedAt: new Date().toISOString(),
    dataset: { name: 'DeepPCB', url: 'https://github.com/tangsanli5201/DeepPCB', commit: DEEPPCB_COMMIT, licence: 'MIT', boards: manifest.boards.length, note: 'defects in the tested images were partly added artificially by the dataset authors (README)' },
    models: { nano: MODELS.nanoOmni, super: MODELS.superVl },
    labels: { tiles: readings.length, defect: readings.filter((t) => t.tile.label === 'defect').length, clean: readings.filter((t) => t.tile.label === 'clean').length, boundary: readings.filter((t) => t.tile.label === 'boundary').length },
    policies,
    escalation: {
      uncertainBoards, note: 'Telegraph lists no buyable defect-inspection or captioning intent on 2026-12-01 (IMAGE_CAPTIONING_GENERAL and QUESTION_ANSWERING_GENERAL have no response format); the specialist check bought for an uncertain board is IMAGE_VERIFICATION_GENERAL: is the inspection evidence itself edited?',
      testImagesCalledManipulated: manipulatedCalls, testImagesAsked: escalations.filter((e) => e.image === 'test').length, escalations,
    },
    telegraph: { ...buyer.summary(), asks: buyer.asks },
    nim: usageSummary(usage),
    tiles: recs.map((r) => ({ id: r.tile.id, label: r.tile.label, types: r.tile.types, nano: r.nano.reading ?? { error: r.nano.error }, super: r.super.reading ?? { error: r.super.error }, nanoMs: 'ms' in r.nano ? r.nano.ms : null, superMs: 'ms' in r.super ? r.super.ms : null })),
  };
  mkdirSync(resolve('industrial/runs'), { recursive: true });
  const file = resolve(`industrial/runs/inspection-${startedAt.replace(/[:.]/g, '-')}.json`);
  writeFileSync(file, JSON.stringify(out, null, 2) + '\n');
  console.error(`wrote ${file}; Telegraph $${buyer.spent}`);
}

if (process.argv.includes('--prepare')) await prepare();
else await run();
