/**
 * Mission 06 (Resources & Agriculture): the sites, their customers and the
 * operational thresholds each one acts on.
 *
 * The sites are EXAMPLE operator sites placed at real towns' coordinates (a
 * grain district, an iron-ore mining hub, a cattle district and a feedlot
 * district); they are not named businesses. The thresholds are EXAMPLE
 * operator rules chosen by Truvian to make the days-to-impact concrete, not
 * agronomic or regulatory standards. Observation stations are real: Bureau of
 * Meteorology (BOM) automatic weather stations and a US NWS ASOS station.
 */
export type Variable = 'temp_max_c' | 'temp_min_c' | 'precip_mm' | 'gust_kmh';

export interface Threshold {
  id: string;
  label: string;
  variable: Variable;
  op: '>=' | '<=';
  value: number;
  /** What the operator does when the threshold is forecast, and by when */
  action: string;
}

export type Observer =
  | { kind: 'bom'; station: string; url: string }
  | { kind: 'nws'; station: string; url: string };

export interface Site {
  id: string;
  name: string;
  customer: string;
  /** What they use today, as the mission asks: the alternative this replaces */
  today: string;
  lat: number;
  lon: number;
  tz: string;
  /** The place name sent to Telegraph (WEATHER_* intents take a city or place name) */
  telegraphLocation: string;
  /** The word an answer's `location` echo must contain to be about this site */
  placeWord: string;
  /**
   * When the echo names more than the town, it must also name one of these
   * (state or country): "Newman, California, United States" is not Newman, WA.
   */
  regionWords: string[];
  observer: Observer;
  thresholds: Threshold[];
}

export const SITES: Site[] = [
  {
    id: 'moree-grain',
    name: 'Moree district grain harvest (NSW, Australia)',
    customer: 'a grain grower or contract harvester in the Moree district during the winter-crop harvest',
    today: 'a public 7-day town forecast and phone calls to neighbours',
    lat: -29.47, lon: 149.85, tz: 'Australia/Sydney',
    telegraphLocation: 'Moree, New South Wales, Australia', placeWord: 'moree', regionWords: ['new south wales', 'nsw', 'australia'],
    observer: { kind: 'bom', station: 'Moree Aero (BOM 95527)', url: 'https://www.bom.gov.au/fwo/IDN60801/IDN60801.95527.json' },
    thresholds: [
      { id: 'harvest-rain', label: 'harvest-stopping rain, 5 mm or more in a day', variable: 'precip_mm', op: '>=', value: 5, action: 'harvest ready paddocks before the impact day; line up storage and drying for wet grain' },
      { id: 'harvest-heat', label: 'heat, 40 °C or more', variable: 'temp_max_c', op: '>=', value: 40, action: 'harvest early mornings only; fire unit on standby in the paddock' },
    ],
  },
  {
    id: 'newman-mine',
    name: 'Newman iron-ore mining hub (Pilbara, WA, Australia)',
    customer: 'a mine-site superintendent planning outdoor shifts and lifting work',
    today: 'the site weather station (present conditions only) and a regional forecast',
    lat: -23.36, lon: 119.73, tz: 'Australia/Perth',
    telegraphLocation: 'Newman, Western Australia, Australia', placeWord: 'newman', regionWords: ['western australia', 'australia'],
    observer: { kind: 'bom', station: 'Newman Airport (BOM 94317)', url: 'https://www.bom.gov.au/fwo/IDW60801/IDW60801.94317.json' },
    thresholds: [
      { id: 'heat-stress', label: 'heat, 42 °C or more', variable: 'temp_max_c', op: '>=', value: 42, action: 'switch outdoor crews to the heat work/rest roster from the impact day; move heavy outdoor tasks to night shift' },
      { id: 'lifting-wind', label: 'gusts of 70 km/h or more', variable: 'gust_kmh', op: '>=', value: 70, action: 'reschedule crane and elevated work away from the impact day' },
    ],
  },
  {
    id: 'longreach-cattle',
    name: 'Longreach cattle district (central-west Queensland, Australia)',
    customer: 'a cattle station manager running water points and road transport',
    today: 'the district forecast and road-condition reports after the fact',
    lat: -23.44, lon: 144.25, tz: 'Australia/Brisbane',
    telegraphLocation: 'Longreach, Queensland, Australia', placeWord: 'longreach', regionWords: ['queensland', 'qld', 'australia'],
    observer: { kind: 'bom', station: 'Longreach Aero (BOM 94346)', url: 'https://www.bom.gov.au/fwo/IDQ60801/IDQ60801.94346.json' },
    thresholds: [
      { id: 'water-heat', label: 'heat, 40 °C or more', variable: 'temp_max_c', op: '>=', value: 40, action: 'daily water-point runs from the day before impact' },
      { id: 'road-cut', label: 'road-cutting rain, 25 mm or more in a day', variable: 'precip_mm', op: '>=', value: 25, action: 'move cattle trucks and supplies before the impact day; unsealed roads may close' },
    ],
  },
  {
    id: 'dodge-feedlot',
    name: 'Dodge City feedlot district (Kansas, USA)',
    customer: 'a feedlot manager adjusting rations and bedding for cold and wet pens',
    today: 'the NWS point forecast read by hand',
    lat: 37.75, lon: -100.02, tz: 'America/Chicago',
    telegraphLocation: 'Dodge City, Kansas, USA', placeWord: 'dodge', regionWords: ['kansas', 'ks'],
    observer: { kind: 'nws', station: 'Dodge City Regional Airport (NWS KDDC)', url: 'https://api.weather.gov/stations/KDDC/observations' },
    thresholds: [
      { id: 'cold-stress', label: 'cold, minimum of -10 °C or lower', variable: 'temp_min_c', op: '<=', value: -10, action: 'raise rations and lay bedding the day before impact' },
      { id: 'wet-pens', label: 'wet pens, 10 mm or more of precipitation in a day', variable: 'precip_mm', op: '>=', value: 10, action: 'scrape pens and stock feed before the impact day' },
    ],
  },
];
