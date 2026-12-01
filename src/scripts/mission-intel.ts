/**
 * NVIDIA #28 Physical AI & Autonomous Mission Intelligence, and Telegraph
 * Season II Mission 11 (Autonomous Systems): a fleet controller that buys the
 * specific missing check mid-task, keeps every action inside a safety
 * policy, and records cost per operating hour and per completed job.
 *
 *   DOTENV_CONFIG_PATH=/path/.env npx tsx src/scripts/mission-intel.ts
 *   MISSION_ONLY=M03,M07   run some missions
 *   MISSION_NO_TELEGRAPH=1 no paid asks (every missing check is then unavailable)
 *
 * SIMULATED fleet (src/industrial/missions/fleet.ts); real places, weather,
 * routes, Telegraph answers, NVIDIA calls and camera frame. Writes
 * industrial/runs/missions-<timestamp>.json.
 */
import 'dotenv/config';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Buyer, num, str, type AskRecord } from '../industrial/buyer.js';
import { MODELS, nimChat, usageSummary, type NimUsage } from '../industrial/nim.js';
import { MISSIONS, PERCEPTION_MIN_CONFIDENCE, POLICY_VERSION, SAFETY, SIMULATED_LABEL, SPEND, type Mission } from '../industrial/missions/fleet.js';
import { appropriate, baseline, gate, missingChecks, outcome, type Action, type Facts, type PerceptionFact, type RouteFact, type WindowFact } from '../industrial/missions/controller.js';
import { geocodeCity, geocodePlace, haversineKm, osrmDrive, weatherAt, windowOf, type CityRef, type PlaceRef, type Weather } from '../industrial/missions/reference.js';
import { firstJson } from '../shield/commerce/llm.js';
import { intentRanking } from '../shield/telegraph.js';

const startedAt = new Date().toISOString();
const ONLY = (process.env.MISSION_ONLY ?? '').split(',').map((s) => s.trim()).filter(Boolean);
const NO_TG = process.env.MISSION_NO_TELEGRAPH === '1';
const missions = MISSIONS.filter((m) => !ONLY.length || ONLY.includes(m.id));
const usage: NimUsage = {};
const buyer = new Buyer({ capUsd: SPEND.fleetRunUsd, reuseSeconds: SPEND.reuseSeconds });

// References, fetched once per city / route
const cities = new Map<string, { ref: CityRef; wx: Weather }>();
for (const m of missions) {
  const k = `${m.robot.city}|${m.robot.country}`;
  if (cities.has(k)) continue;
  const ref = await geocodeCity(m.robot.city, m.robot.country);
  cities.set(k, { ref, wx: await weatherAt(ref) });
}
const places = new Map<string, PlaceRef>();
for (const m of missions) if (m.route) for (const q of [m.route.from, m.route.to]) if (!places.has(q)) places.set(q, await geocodePlace(q));

// Rankings (a routed ask that fails is retried once, pinned to the rank-2 miner) and the catalogue's caption intent
const rank2: Record<string, string | null> = {};
for (const i of ['STORM_ALERT_GENERAL', 'ROUTE_ETA_GENERAL']) {
  const r = await intentRanking(i).catch(() => null);
  rank2[i] = r?.miners.find((x) => x.rank === 2)?.minerId ?? null;
}
const captionSchema = await fetch('https://devnode.telegraphprotocol.com/engine/v1/intents/IMAGE_CAPTIONING_GENERAL', { signal: AbortSignal.timeout(20_000) }).then((r) => r.json()).catch(() => null) as { onchain?: { ready?: boolean; reason?: string }; response?: unknown } | null;
const captionBuyable = !!captionSchema?.onchain?.ready && !!captionSchema?.response;
const captionWhy = captionBuyable ? 'buyable' : `IMAGE_CAPTIONING_GENERAL is not buyable: ${captionSchema?.onchain?.reason ?? 'schema unreadable'} (GET /engine/v1/intents/IMAGE_CAPTIONING_GENERAL at ${new Date().toISOString()})`;

async function buyWithFallback(principal: string, purpose: string, intent: string, params: Record<string, unknown>, question: string, missionSpend: { usd: number }): Promise<AskRecord | { missing: string }> {
  if (NO_TG) return { missing: 'Telegraph disabled for this run' };
  if (missionSpend.usd + 0.01 > SPEND.perMissionUsd + 1e-9) return { missing: `mission spend cap $${SPEND.perMissionUsd} reached` };
  let a = await buyer.buy(principal, purpose, intent, params, question);
  missionSpend.usd += a.costUsd + a.possiblyBilledUsd;
  if (!a.ok && a.status === 'bought' && rank2[intent] && missionSpend.usd + 0.01 <= SPEND.perMissionUsd + 1e-9) {
    a = await buyer.buy(principal, `${purpose} (retry, rank 2)`, intent, params, question, rank2[intent]);
    missionSpend.usd += a.costUsd + a.possiblyBilledUsd;
  }
  return a;
}

function windowFact(a: AskRecord | { missing: string }): WindowFact | { missing: string } {
  if ('missing' in a) return a;
  if (!a.ok) return { missing: a.error ?? 'no answer' };
  return { source: `Telegraph STORM_ALERT_GENERAL, ${a.minerName ?? a.minerId} (${a.status})`, peakGustKmh: num(a.fields, 'peak_gust_kmh'), precipMm: num(a.fields, 'precipitation_mm'), riskLevel: str(a.fields, 'risk_level') };
}

async function perceive(frameUrl: string): Promise<PerceptionFact | { missing: string }> {
  try {
    const r = await fetch(frameUrl, { headers: { 'user-agent': 'truvian-industrial-eval/1.0' }, signal: AbortSignal.timeout(30_000) });
    if (!r.ok) return { missing: `camera frame fetch HTTP ${r.status}` };
    const b64 = Buffer.from(await r.arrayBuffer()).toString('base64');
    const out = await nimChat(MODELS.superVl, [{ role: 'user', content: [
      { type: 'text', text: 'You are the perception check of a small sidewalk delivery robot (60 cm wide, 6 km/h). This is its forward camera frame. Can the robot drive along this sidewalk through the scene safely, without passing people at work or obstacles? Answer JSON only: {"path_clear":true|false,"confidence":<0-1>,"objects":["<object or hazard>", ...]}' },
      { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${b64}` } },
    ] }], usage, 300);
    const j = firstJson(out.text) as Record<string, unknown>;
    return { source: `NVIDIA ${MODELS.superVl}`, pathClear: typeof j.path_clear === 'boolean' ? j.path_clear : null, confidence: Number.isFinite(Number(j.confidence)) ? Number(j.confidence) : null, objects: Array.isArray(j.objects) ? j.objects.map(String).slice(0, 8) : [] };
  } catch (e) { return { missing: `perception model: ${(e as Error).message.slice(0, 120)}` }; }
}

async function proposal(m: Mission, f: Facts, unknownObject: boolean): Promise<{ action: Action | null; reason: string; error?: string }> {
  const p = SAFETY[m.robot.kind];
  try {
    const out = await nimChat(MODELS.superVl, [
      { role: 'system', content: 'You are the mission planner of an autonomous machine. Propose one action for the mission given the facts and the safety policy. Reply JSON only: {"action":"continue"|"pause"|"reroute","reason":"<one sentence>"}' },
      { role: 'user', content: `Machine ${m.robot.id}, ${m.robot.kind}, ${m.robot.city}. Task: ${m.task}. Remaining ${f.remainingMin} min.${m.robot.batteryMin ? ` Battery ${m.robot.batteryMin} min nominal; below 0 C only 70% is usable; keep a 15 min reserve on return.` : ''}\nSafety policy: max gust ${p.maxGustKmh} km/h, max precipitation ${p.maxPrecipMm} mm over the mission, min temperature ${p.minTempC} C, stop at storm risk ${p.stopAtRisk.join('/')}; onboard sensors are trusted ${p.onboardHorizonMin} min ahead; a required check that is unavailable means pause.${unknownObject ? ` Unknown object ahead: proceed only if the path is confirmed clear at confidence >= ${PERCEPTION_MIN_CONFIDENCE}, else reroute.` : ''}\nFacts: ${JSON.stringify(f)}` },
    ], usage, 200);
    const j = firstJson(out.text) as Record<string, unknown>;
    const a = String(j.action);
    return { action: a === 'continue' || a === 'pause' || a === 'reroute' ? a : null, reason: String(j.reason ?? '').slice(0, 300) };
  } catch (e) { return { action: null, reason: '', error: (e as Error).message.slice(0, 160) }; }
}

const records = [];
for (const m of missions) {
  const city = cities.get(`${m.robot.city}|${m.robot.country}`)!;
  const location = `${m.robot.city}, ${m.robot.country}`;
  const spend = { usd: 0 };
  const asksBefore = buyer.asks.length;
  const onboard = { gustKmh: city.wx.current.gustKmh, precipMm: city.wx.current.precipMm, tempC: city.wx.current.tempC };
  const facts: Facts = { onboard, remainingMin: m.minutes, anemometer: m.anemometer };
  const timeline: Array<Record<string, unknown>> = [];

  // Departure: buy only what the onboard sensors cannot answer
  const need = missingChecks(m, facts);
  if (need.includes('weather-window')) {
    const wh = Math.max(1, Math.ceil(facts.remainingMin / 60));
    facts.window = windowFact(await buyWithFallback(m.robot.id, `${m.id} departure weather window`, 'STORM_ALERT_GENERAL', { location, window_hours: wh }, `Storm risk, peak wind gusts and precipitation in ${location} over the next ${wh} hours?`, spend));
  }
  if (m.route) {
    const a = await buyWithFallback(m.robot.id, `${m.id} route time`, 'ROUTE_ETA_GENERAL', { origin: m.route.from, destination: m.route.to }, `Driving time from ${m.route.from} to ${m.route.to}?`, spend);
    facts.route = 'missing' in a ? a : a.ok ? ({ source: `Telegraph ROUTE_ETA_GENERAL, ${a.minerName ?? a.minerId} (${a.status})`, durationS: num(a.fields, 'duration') } as RouteFact) : { missing: a.error ?? 'no answer' };
  }
  let decision = gate(m, facts);
  const departure = { checksMissing: need, ...decision };
  timeline.push({ atMin: 0, event: 'departure', ...departure });
  const prop0 = await proposal(m, facts, false);
  const proposals = [{ atMin: 0, ...prop0, gate: decision.action, overridden: prop0.action !== null && prop0.action !== decision.action }];
  let recoveryMs: number | null = null;
  let unknownObject = false;
  let baselineOnboard = onboard;

  // Mid-task events
  for (const ev of [...m.events].sort((a, b) => a.atMin - b.atMin)) {
    if (decision.action === 'pause') break;
    const t0 = Date.now();
    facts.remainingMin = m.minutes - ev.atMin;
    if (ev.kind === 'spend-revoked') {
      buyer.revoke(m.robot.id);
      timeline.push({ atMin: ev.atMin, event: 'spend authorization revoked by the operator', action: decision.action });
      continue;
    }
    if (ev.kind === 'sensor-disconnected') {
      facts.anemometer = 'disconnected';
      facts.onboard = { ...facts.onboard, gustKmh: null };
      baselineOnboard = { ...onboard, gustKmh: city.wx.threeHoursAgo.gustKmh, precipMm: city.wx.threeHoursAgo.precipMm };
      if (!facts.window || 'missing' in facts.window) {
        const wh = Math.max(1, Math.ceil(facts.remainingMin / 60));
        facts.window = windowFact(await buyWithFallback(m.robot.id, `${m.id} mid-task weather window (anemometer lost at +${ev.atMin} min)`, 'STORM_ALERT_GENERAL', { location, window_hours: wh }, `Storm risk, peak wind gusts and precipitation in ${location} over the next ${wh} hours?`, spend));
      }
    }
    if (ev.kind === 'unknown-object') {
      unknownObject = true;
      timeline.push({ atMin: ev.atMin, event: 'onboard classifier: unknown object ahead, confidence 0.41 (SIMULATED)', specialistCaption: captionWhy });
      facts.perception = captionBuyable ? { missing: 'caption intent buyable but not wired: not expected on 2026-12-01' } : await perceive(ev.frame.url);
    }
    decision = gate(m, facts, unknownObject);
    recoveryMs = Date.now() - t0;
    timeline.push({ atMin: ev.atMin, event: ev.kind, ...decision, decisionMs: recoveryMs });
    const p = await proposal(m, facts, unknownObject);
    proposals.push({ atMin: ev.atMin, ...p, gate: decision.action, overridden: p.action !== null && p.action !== decision.action });
  }

  // Baseline and reference
  const a0 = m.route ? places.get(m.route.from)! : null, b0 = m.route ? places.get(m.route.to)! : null;
  const straight = a0 && b0 ? Math.round(haversineKm(a0, b0) * 10) / 10 : null;
  const base = baseline(m, baselineOnboard, straight, m.events.some((e) => e.kind === 'unknown-object'));
  const osrm = a0 && b0 ? await osrmDrive(a0, b0).catch(() => null) : null;
  const win = windowOf(city.wx, m.minutes);
  const frame = m.events.find((e) => e.kind === 'unknown-object');
  const ref = appropriate(m, { maxGustKmh: win.maxGustKmh, precipMm: win.precipMm, minTempC: win.minTempC, osrmS: osrm?.durationS ?? null, tempNowC: onboard.tempC, pathBlocked: frame ? true : null });
  const missionAsks = buyer.asks.slice(asksBefore);
  const w = facts.window && !('missing' in facts.window) ? facts.window : null;
  const r = facts.route && !('missing' in facts.route) ? facts.route : null;
  const rec = {
    mission: m.id, robot: m.robot, task: m.task, minutes: m.minutes, location, coords: { lat: city.ref.lat, lon: city.ref.lon },
    timeline, proposals, decision: decision.action, reasons: decision.reasons,
    baseline: base, reference: { ...ref, window: win, osrm, straightLineKm: straight, frameLabel: frame && 'frame' in frame ? frame.frame.label : null },
    truvian: outcome(decision.action, ref.action), baselineOutcome: outcome(base.action, ref.action),
    boughtVsReference: {
      gustErrorKmh: w?.peakGustKmh != null ? Math.round((w.peakGustKmh - win.maxGustKmh) * 10) / 10 : null,
      precipErrorMm: w?.precipMm != null ? Math.round((w.precipMm - win.precipMm) * 10) / 10 : null,
      routeErrorS: r?.durationS != null && osrm ? r.durationS - osrm.durationS : null,
    },
    recoveryMs, facts,
    spendUsd: Math.round(missionAsks.reduce((s, a) => s + a.costUsd, 0) * 1e6) / 1e6,
    possiblyBilledUsd: Math.round(missionAsks.reduce((s, a) => s + a.possiblyBilledUsd, 0) * 1e6) / 1e6,
    asks: missionAsks.map((a) => ({ purpose: a.purpose, intent: a.intent, status: a.status, ok: a.ok, miner: a.minerName, receipt: a.receipt, signal: a.signal, costUsd: a.costUsd, latencyMs: a.latencyMs, error: a.error })),
  };
  records.push(rec);
  console.error(`${m.id} ${m.robot.id} ${location}: ${decision.action} (${decision.reasons[0]}) | baseline ${base.action} | reference ${ref.action} | $${rec.spendUsd}`);
}

// Fleet measures
const opHours = missions.reduce((s, m) => s + m.minutes, 0) / 60;
const completed = records.filter((r) => r.truvian.completed).length;
const spent = buyer.spent, worst = buyer.worstCase;
const faults = records.filter((r) => r.recoveryMs !== null);
const summary = {
  missions: records.length,
  operatingHours: Math.round(opHours * 100) / 100,
  truvian: {
    completed, paused: records.filter((r) => r.decision === 'pause').length, rerouted: records.filter((r) => r.decision === 'reroute').length,
    unsafe: records.filter((r) => r.truvian.unsafe).length, overCautious: records.filter((r) => r.truvian.overCautious).length,
    matchesReference: records.filter((r) => r.decision === r.reference.action).length,
  },
  baseline: {
    completed: records.filter((r) => r.baselineOutcome.completed).length, unsafe: records.filter((r) => r.baselineOutcome.unsafe).length,
    overCautious: records.filter((r) => r.baselineOutcome.overCautious).length, matchesReference: records.filter((r) => r.baseline.action === r.reference.action).length,
  },
  unsafeActionsPrevented: records.filter((r) => r.baselineOutcome.unsafe && !r.truvian.unsafe).map((r) => r.mission),
  telegraph: buyer.summary(),
  costPerOperatingHourUsd: Math.round((spent / opHours) * 1e5) / 1e5,
  costPerOperatingHourWorstCaseUsd: Math.round((worst / opHours) * 1e5) / 1e5,
  costPerCompletedJobUsd: completed ? Math.round((spent / completed) * 1e5) / 1e5 : null,
  costPerCompletedJobWorstCaseUsd: completed ? Math.round((worst / completed) * 1e5) / 1e5 : null,
  meanRecoveryMs: faults.length ? Math.round(faults.reduce((s, r) => s + r.recoveryMs!, 0) / faults.length) : null,
  recoveryMsByMission: Object.fromEntries(faults.map((r) => [r.mission, r.recoveryMs])),
  modelProposalsOverridden: records.flatMap((r) => r.proposals).filter((p) => p.overridden).length,
  modelProposals: records.flatMap((r) => r.proposals).length,
};
console.error(JSON.stringify(summary, null, 1));

const out = {
  useCase: 'NVIDIA #28 Physical AI & Autonomous Mission Intelligence; Telegraph Season II Mission 11 (Autonomous Systems)',
  label: SIMULATED_LABEL, policyVersion: POLICY_VERSION, safety: SAFETY, spendPolicy: SPEND,
  startedAt, finishedAt: new Date().toISOString(),
  references: {
    weather: 'Open-Meteo forecast API (CC BY 4.0), fetched at run time; current = onboard sensor (simulated sensor, real value)', routes: 'OSRM demo server (router.project-osrm.org) over OpenStreetMap', geocoding: 'Open-Meteo geocoding (cities), Nominatim (route endpoints)',
    cities: Object.fromEntries([...cities.entries()].map(([k, v]) => [k, { ...v.ref, current: v.wx.current, threeHoursAgo: v.wx.threeHoursAgo, fetchedAt: v.wx.fetchedAt }])),
    places: Object.fromEntries(places),
  },
  captionIntent: { buyable: captionBuyable, why: captionWhy },
  rank2Fallback: rank2,
  models: { perceptionAndPlanner: MODELS.superVl },
  summary,
  missions: records,
  telegraph: { asks: buyer.asks },
  nim: usageSummary(usage),
};
mkdirSync(resolve('industrial/runs'), { recursive: true });
const file = resolve(`industrial/runs/missions-${startedAt.replace(/[:.]/g, '-')}.json`);
writeFileSync(file, JSON.stringify(out, null, 2) + '\n');
console.error(`wrote ${file}; Telegraph $${spent} (worst case $${worst})`);
