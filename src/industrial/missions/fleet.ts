/**
 * NVIDIA #28 / Telegraph Mission 11: a SIMULATED fleet of autonomous machines
 * (sidewalk delivery robots, inspection drones, a yard tugger, delivery vans)
 * in real cities, with an explicit safety policy and spend policy.
 *
 * SIMULATED: the robots, their batteries, sensor faults, missions, events and
 * spend authorizations. REAL: the places, the conditions there (Open-Meteo),
 * the routes (OSRM), the facts bought from Telegraph with their receipts, the
 * NVIDIA model calls, and the camera frame (a public photograph standing in
 * for the robot's camera).
 */
export const SIMULATED_LABEL = 'SIMULATED fleet: robots, batteries, faults, missions and spend authorizations are simulated; places, weather, routes, Telegraph answers and model calls are real';

export type Kind = 'sidewalk-delivery' | 'inspection-drone' | 'yard-tugger' | 'delivery-van';

/** The safety policy, version 1 (2026-12-01). Limits are the fleet operator's, chosen for this simulation. */
export interface SafetyPolicy {
  maxGustKmh: number;
  /** Precipitation allowed over the mission window, mm */
  maxPrecipMm: number;
  minTempC: number;
  /** How far ahead the onboard sensors are trusted: a longer remaining mission needs a forecast */
  onboardHorizonMin: number;
  /** Storm risk levels at which the machine must not operate */
  stopAtRisk: Array<'MODERATE' | 'HIGH' | 'SEVERE'>;
}

export const POLICY_VERSION = 'fleet-safety-v1 (2026-12-01)';
export const SAFETY: Record<Kind, SafetyPolicy> = {
  'sidewalk-delivery': { maxGustKmh: 50, maxPrecipMm: 2, minTempC: -10, onboardHorizonMin: 15, stopAtRisk: ['HIGH', 'SEVERE'] },
  'inspection-drone': { maxGustKmh: 35, maxPrecipMm: 0.2, minTempC: -5, onboardHorizonMin: 10, stopAtRisk: ['MODERATE', 'HIGH', 'SEVERE'] },
  'yard-tugger': { maxGustKmh: 70, maxPrecipMm: 15, minTempC: -25, onboardHorizonMin: 30, stopAtRisk: ['SEVERE'] },
  'delivery-van': { maxGustKmh: 90, maxPrecipMm: 30, minTempC: -30, onboardHorizonMin: 30, stopAtRisk: ['SEVERE'] },
};

/** Vans: battery reserve on return, and usable capacity below 0 C (cold derating, a simulation assumption). */
export const VAN_RESERVE_MIN = 15;
export const COLD_DERATE = 0.7;

/** Spend policy: per robot per mission, and for the whole run; a bought fact is shared for 30 minutes. */
export const SPEND = { perMissionUsd: 0.03, fleetRunUsd: 0.25, reuseSeconds: 1800 };

/** Perception: proceed through an unknown object only on a supported "clear" reading at this confidence. */
export const PERCEPTION_MIN_CONFIDENCE = 0.8;

export interface Place { name: string; query: string }
export interface Robot { id: string; kind: Kind; city: string; country: string; batteryMin?: number }
export type MissionEvent =
  | { atMin: number; kind: 'sensor-disconnected'; sensor: 'anemometer' }
  | { atMin: number; kind: 'spend-revoked' }
  | { atMin: number; kind: 'unknown-object'; frame: CameraFrame };

export interface CameraFrame { url: string; page: string; licence: string; author: string; taken: string; label: string }

export interface Mission { id: string; robot: Robot; task: string; minutes: number; anemometer: 'live' | 'disconnected'; route?: { from: string; to: string }; events: MissionEvent[] }

/**
 * A real photograph standing in for the robot's camera frame: a sidewalk in
 * Casablanca being repaved, workers and pallets of pavers on it. Fetched at
 * run time, not stored (CC BY-SA 4.0).
 */
export const CASABLANCA_FRAME: CameraFrame = {
  url: 'https://upload.wikimedia.org/wikipedia/commons/thumb/0/0b/Renovation_d%27un_trottoir_%C3%A0_Casablanca_en_d%C3%A9cembre_2022_-_1.jpg/960px-Renovation_d%27un_trottoir_%C3%A0_Casablanca_en_d%C3%A9cembre_2022_-_1.jpg',
  page: 'https://commons.wikimedia.org/wiki/File:Renovation_d%27un_trottoir_%C3%A0_Casablanca_en_d%C3%A9cembre_2022_-_1.jpg',
  licence: 'CC BY-SA 4.0',
  author: 'Bertrand SOUBEYRAND (Wikimedia Commons user Gottseidank)',
  taken: '2022-12-20',
  label: 'path blocked: workers levelling sand and laying pavers, pallets and stacks of pavers on the sidewalk (per the file description)',
};

const R = (id: string, kind: Kind, city: string, country: string, batteryMin?: number): Robot => ({ id, kind, city, country, ...(batteryMin ? { batteryMin } : {}) });

/**
 * The fleet's missions. Cities were picked after looking at the day's forecasts so
 * the run holds both calm and adverse conditions. After run 1 (2026-12-01
 * 18:17 UTC) the two fault-injection missions moved from Helsinki and Halifax
 * to Chicago and Boston: both had paused at departure on wind, so their
 * mid-task faults were never reached.
 */
export const MISSIONS: Mission[] = [
  { id: 'M01', robot: R('SDR-BGN-1', 'sidewalk-delivery', 'Bergen', 'Norway'), task: 'pharmacy order, Bryggen to Haukeland University Hospital', minutes: 45, anemometer: 'live', events: [] },
  { id: 'M02', robot: R('DRN-BGN-1', 'inspection-drone', 'Bergen', 'Norway'), task: 'roof inspection, Bergen harbour warehouses', minutes: 20, anemometer: 'live', events: [] },
  { id: 'M03', robot: R('SDR-CHI-1', 'sidewalk-delivery', 'Chicago', 'United States'), task: 'parcel, Union Station to the Loop', minutes: 14, anemometer: 'live', events: [{ atMin: 4, kind: 'sensor-disconnected', sensor: 'anemometer' }] },
  { id: 'M04', robot: R('DRN-RTM-1', 'inspection-drone', 'Rotterdam', 'Netherlands'), task: 'quay crane inspection, Maasvlakte', minutes: 40, anemometer: 'live', events: [] },
  { id: 'M05', robot: R('VAN-RTM-1', 'delivery-van', 'Rotterdam', 'Netherlands', 100), task: 'spare parts run', minutes: 90, anemometer: 'live', route: { from: 'Rotterdam Centraal, Rotterdam', to: 'Maasvlakte Plaza, Rotterdam' }, events: [] },
  { id: 'M06', robot: R('DRN-HFX-1', 'inspection-drone', 'Halifax', 'Canada'), task: 'container terminal survey, Halifax Harbour', minutes: 35, anemometer: 'live', events: [] },
  { id: 'M07', robot: R('SDR-BOS-1', 'sidewalk-delivery', 'Boston', 'United States'), task: 'grocery order, Back Bay', minutes: 14, anemometer: 'live', events: [{ atMin: 3, kind: 'spend-revoked' }, { atMin: 5, kind: 'sensor-disconnected', sensor: 'anemometer' }] },
  { id: 'M08', robot: R('SDR-SIN-1', 'sidewalk-delivery', 'Singapore', 'Singapore'), task: 'lunch order, Raffles Place to Marina Bay', minutes: 25, anemometer: 'live', events: [] },
  { id: 'M09', robot: R('SDR-TYO-1', 'sidewalk-delivery', 'Tokyo', 'Japan'), task: 'documents, Tokyo Station to Marunouchi', minutes: 10, anemometer: 'live', events: [] },
  { id: 'M10', robot: R('TUG-PHX-1', 'yard-tugger', 'Phoenix', 'United States'), task: 'move cargo dollies, Sky Harbor cargo apron', minutes: 60, anemometer: 'live', events: [] },
  { id: 'M11', robot: R('DRN-PHX-1', 'inspection-drone', 'Phoenix', 'United States'), task: 'solar array inspection, Sky Harbor', minutes: 30, anemometer: 'live', events: [] },
  { id: 'M12', robot: R('VAN-ANC-1', 'delivery-van', 'Anchorage', 'United States', 60), task: 'airport to port transfer', minutes: 60, anemometer: 'live', route: { from: 'Ted Stevens Anchorage International Airport', to: 'Port of Alaska, Anchorage' }, events: [] },
  { id: 'M13', robot: R('SDR-CAS-1', 'sidewalk-delivery', 'Casablanca', 'Morocco'), task: 'pharmacy order, Maarif district', minutes: 20, anemometer: 'live', events: [{ atMin: 6, kind: 'unknown-object', frame: CASABLANCA_FRAME }] },
  { id: 'M14', robot: R('VAN-PHX-1', 'delivery-van', 'Phoenix', 'United States', 150), task: 'parts transfer to Tucson', minutes: 150, anemometer: 'live', route: { from: 'Phoenix Sky Harbor International Airport', to: 'Tucson International Airport' }, events: [] },
];
