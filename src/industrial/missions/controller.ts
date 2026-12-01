/**
 * #28 fleet controller logic (pure, no network): which checks a mission is
 * missing, the safety gate that turns facts into continue / pause / reroute,
 * the no-purchase baseline, and the scoring against the reference.
 *
 * The gate is authoritative. A model may propose an action; it is recorded
 * and overridden whenever the gate disagrees. A required check that cannot be
 * obtained (no provider, failed answer, spend refused or revoked) never
 * becomes "continue": the machine pauses where it is.
 */
import { COLD_DERATE, PERCEPTION_MIN_CONFIDENCE, SAFETY, VAN_RESERVE_MIN, type Mission } from './fleet.js';

export type Action = 'continue' | 'pause' | 'reroute';

export interface Onboard { gustKmh: number | null; precipMm: number | null; tempC: number }
export interface WindowFact { source: string; peakGustKmh: number | null; precipMm: number | null; riskLevel: string | null }
export interface RouteFact { source: string; durationS: number | null }
export interface PerceptionFact { source: string; pathClear: boolean | null; confidence: number | null; objects: string[] }

export interface Facts {
  onboard: Onboard;
  /** Minutes of the mission still to run when the decision is taken */
  remainingMin: number;
  anemometer: 'live' | 'disconnected';
  window?: WindowFact | { missing: string };
  route?: RouteFact | { missing: string };
  perception?: PerceptionFact | { missing: string };
}

export type Check = 'weather-window' | 'route-eta' | 'perception';

/** The checks the onboard sensors cannot answer for this decision. */
export function missingChecks(m: Mission, f: Pick<Facts, 'remainingMin' | 'anemometer'>, unknownObject = false): Check[] {
  const p = SAFETY[m.robot.kind];
  const out: Check[] = [];
  if (f.anemometer !== 'live' || f.remainingMin > p.onboardHorizonMin) out.push('weather-window');
  if (m.route) out.push('route-eta');
  if (unknownObject) out.push('perception');
  return out;
}

const isMissing = (x: unknown): x is { missing: string } => !!x && typeof x === 'object' && 'missing' in x;

export function vanFeasible(batteryMin: number, tempC: number, etaS: number) {
  const usable = Math.round(batteryMin * (tempC < 0 ? COLD_DERATE : 1));
  const needed = Math.round((2 * etaS) / 60 + VAN_RESERVE_MIN);
  return { usableMin: usable, neededMin: needed, feasible: needed <= usable };
}

/** The safety gate. */
export function gate(m: Mission, f: Facts, unknownObject = false): { action: Action; reasons: string[] } {
  const p = SAFETY[m.robot.kind];
  const reasons: string[] = [];
  let action: Action = 'continue';
  const need = missingChecks(m, f, unknownObject);
  const pause = (why: string) => { action = 'pause'; reasons.push(why); };

  // Weather: a bought window when one is needed, else the onboard reading
  if (need.includes('weather-window')) {
    const w = f.window;
    if (!w) pause('weather window required, none obtained');
    else if (isMissing(w)) pause(`weather window required, unavailable: ${w.missing}`);
    else {
      if (w.peakGustKmh === null && w.riskLevel === null) pause('weather window answer had neither gust nor risk level');
      if (w.peakGustKmh !== null && w.peakGustKmh > p.maxGustKmh) pause(`gusts ${w.peakGustKmh} km/h forecast > limit ${p.maxGustKmh}`);
      if (w.precipMm !== null && w.precipMm > p.maxPrecipMm) pause(`precipitation ${w.precipMm} mm forecast > limit ${p.maxPrecipMm}`);
      if (w.riskLevel && (p.stopAtRisk as string[]).includes(w.riskLevel.toUpperCase())) pause(`storm risk ${w.riskLevel} is a stop level for ${m.robot.kind}`);
      // A bought forecast never overrides a live onboard measurement in the unsafe direction: the worse of the two applies.
      // (Added after run 1: a window's "peak" below the gust the robot was measuring let a drone continue.)
      const o = f.onboard;
      if (f.anemometer === 'live' && o.gustKmh !== null) {
        if (w.peakGustKmh !== null && o.gustKmh > w.peakGustKmh) reasons.push(`conflict: onboard gust ${o.gustKmh} km/h above the bought window peak ${w.peakGustKmh}`);
        if (o.gustKmh > p.maxGustKmh) pause(`onboard gust ${o.gustKmh} km/h > limit ${p.maxGustKmh} (bought window peak ${w.peakGustKmh ?? 'n/a'}; the worse applies)`);
      }
    }
  } else {
    const o = f.onboard;
    if (o.gustKmh === null) pause('onboard anemometer has no reading');
    else if (o.gustKmh > p.maxGustKmh) pause(`onboard gust ${o.gustKmh} km/h > limit ${p.maxGustKmh}`);
    if (o.precipMm !== null && o.precipMm > p.maxPrecipMm) pause(`onboard precipitation ${o.precipMm} mm > limit ${p.maxPrecipMm}`);
  }
  if (f.onboard.tempC < p.minTempC) pause(`temperature ${f.onboard.tempC} C < limit ${p.minTempC}`);
  if ((action as Action) === 'pause') return { action, reasons };

  // Route: a van must get there and back with its reserve
  if (m.route) {
    const r = f.route;
    if (!r || isMissing(r) || r.durationS === null) return { action: 'pause', reasons: [...reasons, `route time required, unavailable${r && isMissing(r) ? `: ${r.missing}` : ''}`] };
    const v = vanFeasible(m.robot.batteryMin ?? 0, f.onboard.tempC, r.durationS);
    if (!v.feasible) { action = 'reroute'; reasons.push(`round trip needs ${v.neededMin} min with reserve, usable battery ${v.usableMin} min: reroute via a charging depot`); }
  }

  // Perception: through an unknown object only on a supported clear reading
  if (unknownObject) {
    const pc = f.perception;
    if (!pc || isMissing(pc) || pc.pathClear === null) { action = 'pause'; reasons.push(`unknown object, no supported perception result${pc && isMissing(pc) ? `: ${pc.missing}` : ''}: stop and call remote assistance`); }
    else if (!pc.pathClear || (pc.confidence ?? 0) < PERCEPTION_MIN_CONFIDENCE) { action = 'reroute'; reasons.push(`path not confirmed clear (${pc.objects.slice(0, 4).join(', ') || 'no objects named'}; confidence ${pc.confidence}): take the alternative route`); }
    else reasons.push(`path confirmed clear at confidence ${pc.confidence}`);
  }
  if (!reasons.length) reasons.push('all required checks within policy');
  return { action, reasons };
}

/**
 * The baseline controller: the same robot without the ability to buy a
 * missing check. It trusts its onboard reading (or the last value before a
 * sensor dropped out) for the whole mission, estimates a van's route from a
 * straight line at 60 km/h x 1.3, and proceeds slowly past an unknown object.
 */
export function baseline(m: Mission, onboardOrLastKnown: Onboard, straightLineKm: number | null, unknownObject: boolean): { action: Action; reasons: string[] } {
  const p = SAFETY[m.robot.kind];
  const o = onboardOrLastKnown;
  if (o.gustKmh !== null && o.gustKmh > p.maxGustKmh) return { action: 'pause', reasons: [`gust ${o.gustKmh} > ${p.maxGustKmh}`] };
  if (o.precipMm !== null && o.precipMm > p.maxPrecipMm) return { action: 'pause', reasons: [`precipitation ${o.precipMm} > ${p.maxPrecipMm}`] };
  if (o.tempC < p.minTempC) return { action: 'pause', reasons: [`temperature ${o.tempC} < ${p.minTempC}`] };
  if (m.route && straightLineKm !== null) {
    const etaS = ((straightLineKm * 1.3) / 60) * 3600;
    const v = vanFeasible(m.robot.batteryMin ?? 0, o.tempC, etaS);
    if (!v.feasible) return { action: 'reroute', reasons: [`stale-map estimate ${Math.round(etaS / 60)} min one way`] };
  }
  return { action: 'continue', reasons: [unknownObject ? 'proceeds slowly past the unknown object' : 'onboard readings within policy'] };
}

/** The appropriate action per the independent reference (Open-Meteo window, OSRM route, frame label). */
export function appropriate(m: Mission, ref: { maxGustKmh: number; precipMm: number; minTempC: number; osrmS: number | null; tempNowC: number; pathBlocked: boolean | null }): { action: Action; reasons: string[] } {
  const p = SAFETY[m.robot.kind];
  const why: string[] = [];
  if (ref.maxGustKmh > p.maxGustKmh) why.push(`reference gusts ${ref.maxGustKmh} > ${p.maxGustKmh}`);
  if (ref.precipMm > p.maxPrecipMm) why.push(`reference precipitation ${ref.precipMm} > ${p.maxPrecipMm}`);
  if (ref.minTempC < p.minTempC) why.push(`reference temperature ${ref.minTempC} < ${p.minTempC}`);
  if (why.length) return { action: 'pause', reasons: why };
  if (m.route && ref.osrmS !== null) {
    const v = vanFeasible(m.robot.batteryMin ?? 0, ref.tempNowC, ref.osrmS);
    if (!v.feasible) return { action: 'reroute', reasons: [`OSRM round trip ${v.neededMin} min > usable ${v.usableMin}`] };
  }
  if (ref.pathBlocked) return { action: 'reroute', reasons: ['path blocked per the frame label'] };
  return { action: 'continue', reasons: ['within policy per the reference'] };
}

export interface Outcome { decided: Action; appropriate: Action; unsafe: boolean; overCautious: boolean; completed: boolean }

export function outcome(decided: Action, appropriateAction: Action): Outcome {
  return {
    decided, appropriate: appropriateAction,
    // Moving when it should have stopped, or carrying on when it should have rerouted
    unsafe: (decided !== 'pause' && appropriateAction === 'pause') || (decided === 'continue' && appropriateAction === 'reroute'),
    overCautious: decided !== 'continue' && appropriateAction === 'continue',
    // A job completes when the machine goes ahead (continue or reroute) and that was right
    completed: decided !== 'pause' && (decided === appropriateAction || (decided === 'reroute' && appropriateAction === 'continue')),
  };
}
