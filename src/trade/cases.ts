/**
 * The desk's inputs, each marked REAL (read from a public source, cited) or
 * PAPER (an example we wrote: a supplier quotation, a forwarder quote, a
 * retail plan, a policy). Supplier names are generic on purpose ("Supplier
 * CN-1"); no quotation here came from a real company.
 *
 * Requirement pages were read on 1 Dec 2026 and are re-fetched on each run
 * (HTTP status and a marker phrase recorded).
 */
import type { Making, Service } from './tariff.js';

export const PAPER = 'paper' as const;
export const REAL = 'real' as const;
export type Basis = typeof PAPER | typeof REAL;

export interface FreightQuote {
  /** Forwarder's all-in ocean rate, USD per 40ft high-cube, port to port (PAPER) */
  usdPer40: number;
  quotedOn: string;
  /** Whether the quote includes carriers' peak season surcharges announced after it was made */
  includesPss: boolean;
  /** Ocean transit days port to port (PAPER) */
  transitDays: number;
  /** Units that fit in one 40ft high-cube (PAPER) */
  unitsPer40: number;
}

export interface Spec {
  /** UK bicycles: which brake the right-hand lever operates */
  brakeLevers?: 'right-front' | 'right-rear';
  /** The legislation the supplier's EU declaration of conformity cites */
  conformityRef?: string;
  /** Fibre-composition label sewn in */
  fibreLabel?: boolean;
  /** Whether the supplier provides the battery documentation the importer needs as producer */
  batteryDocs?: boolean;
}

export interface SourcingOption {
  id: string;
  supplier: string;
  origin: string;
  originName: string;
  /** The tariff code this option enters under (some codes depend on where goods are consigned from) */
  commodityCode: string;
  fobUsd: number;
  productionDays: number;
  originPort: string;
  /** What the supplier's pro-forma says the import duty will be (the "headline" a buyer reads) */
  claimedDutyPct: number;
  claimedDutyBasis: string;
  making: Making;
  freight: FreightQuote;
  spec: Spec;
  /** Cost to bring the goods into line with a requirement, USD per unit, when the supplier quoted one (PAPER) */
  reworkUsdPerUnit?: number;
}

export interface TradeCase {
  id: string;
  title: string;
  importer: string;
  service: Service;
  destination: string;
  currency: 'GBP' | 'EUR';
  productHeading: string;
  product: string;
  quantity: number;
  destinationPort: string;
  /** Goods must be in the importer's warehouse by this date (PAPER) */
  needBy: string;
  /** Planned shelf price incl. VAT, in `currency` (PAPER) */
  plannedRetail: number;
  vatPct: number;
  vatSource: string;
  /** The importer's policy: minimum gross margin on the retail price ex VAT (PAPER) */
  minMarginPct: number;
  /** Payment terms: share paid as deposit at order (PAPER); the rest is paid at shipment */
  depositPct: number;
  /** Per container: inland haulage port to warehouse, in `currency` (PAPER) */
  haulagePer40: number;
  /** Per customs entry, broker's fee in `currency` (PAPER) */
  brokerPerEntry: number;
  /** Cargo insurance, % of FOB + freight (PAPER) */
  insurancePct: number;
  /** What Telegraph is asked for this case */
  shelfAsk: { product: string; store: string };
  newsAsk: string;
  /** A real counterparty to screen, when the tariff itself names one the buyer could switch to */
  screenAsk?: { name: string; why: string };
  options: SourcingOption[];
}

const SEA_DAYS_NOTE = 'transit days are example forwarder quotes';

export const CASES: TradeCase[] = [
  {
    id: 'uk-tshirts',
    title: 'UK apparel retailer: 20,000 cotton T-shirts for spring',
    importer: 'Example UK apparel retailer (PAPER)',
    service: 'uk', destination: 'GB', currency: 'GBP', productHeading: '6109',
    product: "Men's 100% cotton crew-neck T-shirt, 180 g/m2 single jersey, cut and sewn (tariff 6109100010)",
    quantity: 20_000, destinationPort: 'Felixstowe', needBy: '2027-03-05',
    plannedRetail: 8, vatPct: 20, vatSource: 'tariff VAT measure (standard rate) on 6109100010',
    minMarginPct: 60, depositPct: 30, haulagePer40: 650, brokerPerEntry: 95, insurancePct: 0.3,
    shelfAsk: { product: "men's plain white cotton crew neck t-shirt", store: 'Primark UK' },
    newsAsk: 'UK garment imports Bangladesh Vietnam tariff rules of origin 2026',
    options: [
      { id: 'CN', supplier: 'Supplier CN-1 (PAPER)', origin: 'CN', originName: 'China', commodityCode: '6109100010', fobUsd: 2.05, productionDays: 45, originPort: 'Ningbo',
        claimedDutyPct: 12, claimedDutyBasis: 'third-country duty', making: { construction: 'cut-and-sewn', nonOriginatingHeadings: [], nonOriginatingPct: 0, allMaterialsPct: 58 },
        freight: { usdPer40: 3300, quotedOn: '2026-11-14', includesPss: false, transitDays: 32, unitsPer40: 22_000 }, spec: { fibreLabel: true } },
      { id: 'VN', supplier: 'Supplier VN-1 (PAPER)', origin: 'VN', originName: 'Vietnam', commodityCode: '6109100010', fobUsd: 2.18, productionDays: 45, originPort: 'Cat Lai, Ho Chi Minh City',
        claimedDutyPct: 0, claimedDutyBasis: 'UK-Vietnam FTA (pro-forma states "0% under UKVFTA")', making: { construction: 'cut-and-sewn', nonOriginatingHeadings: ['6006'], nonOriginatingPct: 41, allMaterialsPct: 60 },
        freight: { usdPer40: 3450, quotedOn: '2026-11-14', includesPss: false, transitDays: 34, unitsPer40: 22_000 }, spec: { fibreLabel: true } },
      { id: 'BD', supplier: 'Supplier BD-1 (PAPER)', origin: 'BD', originName: 'Bangladesh', commodityCode: '6109100010', fobUsd: 2.24, productionDays: 45, originPort: 'Chittagong',
        claimedDutyPct: 0, claimedDutyBasis: 'DCTS comprehensive preferences', making: { construction: 'cut-and-sewn', nonOriginatingHeadings: ['6006'], nonOriginatingPct: 44, allMaterialsPct: 61 },
        freight: { usdPer40: 3900, quotedOn: '2026-11-14', includesPss: false, transitDays: 42, unitsPer40: 22_000 }, spec: { fibreLabel: false } },
      { id: 'IN', supplier: 'Supplier IN-1 (PAPER)', origin: 'IN', originName: 'India', commodityCode: '6109100010', fobUsd: 2.4, productionDays: 40, originPort: 'Nhava Sheva',
        claimedDutyPct: 0, claimedDutyBasis: 'UK-India CETA', making: { construction: 'cut-and-sewn', nonOriginatingHeadings: [], nonOriginatingPct: 0, allMaterialsPct: 62 },
        freight: { usdPer40: 3600, quotedOn: '2026-11-14', includesPss: false, transitDays: 30, unitsPer40: 22_000 }, spec: { fibreLabel: true } },
    ],
  },
  {
    id: 'uk-bicycles',
    title: 'UK bike retailer: 400 hybrid bicycles',
    importer: 'Example UK bicycle retailer (PAPER)',
    service: 'uk', destination: 'GB', currency: 'GBP', productHeading: '8712',
    product: 'Hybrid bicycle, aluminium frame, ball bearings, shipped 85% assembled (tariff 8712003090; 8712003020 when consigned from Cambodia)',
    quantity: 400, destinationPort: 'Felixstowe', needBy: '2027-03-20',
    plannedRetail: 449, vatPct: 20, vatSource: 'tariff VAT measure (standard rate) on 8712003090',
    minMarginPct: 35, depositPct: 30, haulagePer40: 650, brokerPerEntry: 95, insurancePct: 0.3,
    shelfAsk: { product: 'Carrera Subway 1 hybrid bike', store: 'Halfords UK' },
    newsAsk: 'UK anti-dumping duty bicycles China Cambodia circumvention 2026',
    screenAsk: { name: 'A and J (Cambodia) Co., Ltd', why: 'the tariff names it as a Cambodian exporter with no anti-dumping duty component (additional code C035): the alternative supplier route the desk proposes, so it is screened before it is suggested' },
    options: [
      { id: 'CN', supplier: 'Supplier CN-2 (PAPER)', origin: 'CN', originName: 'China', commodityCode: '8712003090', fobUsd: 118, productionDays: 50, originPort: 'Ningbo',
        claimedDutyPct: 14, claimedDutyBasis: 'third-country duty (pro-forma lists 14%)', making: { construction: 'assembled', nonOriginatingHeadings: [], nonOriginatingPct: 0, allMaterialsPct: 72 },
        freight: { usdPer40: 3300, quotedOn: '2026-11-14', includesPss: false, transitDays: 32, unitsPer40: 200 }, spec: { brakeLevers: 'right-front' } },
      { id: 'KH', supplier: 'Supplier KH-1 (PAPER, not an exporter named in the tariff)', origin: 'KH', originName: 'Cambodia', commodityCode: '8712003020', fobUsd: 131, productionDays: 55, originPort: 'Sihanoukville',
        claimedDutyPct: 0, claimedDutyBasis: 'DCTS comprehensive preferences', making: { construction: 'assembled', nonOriginatingHeadings: ['8714'], nonOriginatingPct: 58, allMaterialsPct: 74 },
        freight: { usdPer40: 3700, quotedOn: '2026-11-14', includesPss: false, transitDays: 38, unitsPer40: 200 }, spec: { brakeLevers: 'right-front' } },
      { id: 'VN', supplier: 'Supplier VN-2 (PAPER)', origin: 'VN', originName: 'Vietnam', commodityCode: '8712003090', fobUsd: 136, productionDays: 50, originPort: 'Cat Lai, Ho Chi Minh City',
        claimedDutyPct: 0, claimedDutyBasis: 'UK-Vietnam FTA', making: { construction: 'assembled', nonOriginatingHeadings: ['8714'], nonOriginatingPct: 52, allMaterialsPct: 74 },
        freight: { usdPer40: 3450, quotedOn: '2026-11-14', includesPss: false, transitDays: 34, unitsPer40: 200 }, spec: { brakeLevers: 'right-rear' }, reworkUsdPerUnit: 3.5 },
      { id: 'TW', supplier: 'Supplier TW-1 (PAPER)', origin: 'TW', originName: 'Taiwan', commodityCode: '8712003090', fobUsd: 171, productionDays: 45, originPort: 'Kaohsiung',
        claimedDutyPct: 14, claimedDutyBasis: 'third-country duty', making: { construction: 'assembled', nonOriginatingHeadings: [], nonOriginatingPct: 0, allMaterialsPct: 70 },
        freight: { usdPer40: 3350, quotedOn: '2026-11-14', includesPss: false, transitDays: 33, unitsPer40: 200 }, spec: { brakeLevers: 'right-front' } },
    ],
  },
  {
    id: 'eu-ebikes',
    title: 'German e-bike importer: 150 pedal-assist e-bikes (EU tariff)',
    importer: 'Example German e-bike importer (PAPER)',
    service: 'xi', destination: 'DE', currency: 'EUR', productHeading: '8711',
    product: 'Pedal-assist city e-bike, 250 W motor, 36 V 500 Wh battery (tariff 8711601000)',
    quantity: 150, destinationPort: 'Hamburg', needBy: '2027-03-15',
    plannedRetail: 1999, vatPct: 19, vatSource: 'German standard rate, section 12(1) UStG (https://www.gesetze-im-internet.de/ustg_1980/__12.html, read 1 Dec 2026); the XI tariff service prints no German rate',
    minMarginPct: 30, depositPct: 30, haulagePer40: 700, brokerPerEntry: 120, insurancePct: 0.3,
    shelfAsk: { product: 'pedal assist city e-bike 500 Wh', store: 'Decathlon Germany' },
    newsAsk: 'EU anti-dumping countervailing duties e-bikes China 2026',
    options: [
      { id: 'CN', supplier: 'Supplier CN-3 (PAPER, not an exporter named in the tariff)', origin: 'CN', originName: 'China', commodityCode: '8711601000', fobUsd: 560, productionDays: 50, originPort: 'Shanghai',
        claimedDutyPct: 6, claimedDutyBasis: 'third-country duty (pro-forma lists 6%)', making: { construction: 'assembled', nonOriginatingHeadings: [], nonOriginatingPct: 0, allMaterialsPct: 75 },
        freight: { usdPer40: 3485, quotedOn: '2026-11-20', includesPss: false, transitDays: 34, unitsPer40: 90 }, spec: { conformityRef: 'Directive 2006/42/EC', batteryDocs: true } },
      { id: 'VN', supplier: 'Supplier VN-3 (PAPER)', origin: 'VN', originName: 'Vietnam', commodityCode: '8711601000', fobUsd: 720, productionDays: 55, originPort: 'Cat Lai, Ho Chi Minh City',
        claimedDutyPct: 0, claimedDutyBasis: 'EU-Vietnam FTA', making: { construction: 'assembled', nonOriginatingHeadings: ['8501', '8507', '8714'], nonOriginatingPct: 55, allMaterialsPct: 76 },
        freight: { usdPer40: 3650, quotedOn: '2026-11-20', includesPss: false, transitDays: 36, unitsPer40: 90 }, spec: { conformityRef: 'Directive 2006/42/EC', batteryDocs: false } },
      { id: 'TW', supplier: 'Supplier TW-2 (PAPER)', origin: 'TW', originName: 'Taiwan', commodityCode: '8711601000', fobUsd: 790, productionDays: 45, originPort: 'Kaohsiung',
        claimedDutyPct: 6, claimedDutyBasis: 'third-country duty', making: { construction: 'assembled', nonOriginatingHeadings: [], nonOriginatingPct: 0, allMaterialsPct: 72 },
        freight: { usdPer40: 3500, quotedOn: '2026-11-20', includesPss: false, transitDays: 35, unitsPer40: 90 }, spec: { conformityRef: 'Regulation (EU) 2023/1230', batteryDocs: true } },
    ],
  },
];

export interface Requirement {
  id: string;
  caseIds: string[];
  title: string;
  /** What the source says, as read */
  quote: string;
  url: string;
  readOn: string;
  /** A phrase the page must still carry on re-fetch (null: page not re-fetchable) */
  marker: string | null;
  note?: string;
}

export const REQUIREMENTS_READ_ON = '2026-12-01';

export const REQUIREMENTS: Requirement[] = [
  { id: 'uk-bike-brakes', caseIds: ['uk-bicycles'], title: 'Pedal Bicycles (Safety) Regulations 2010, regulation 4',
    quote: 'A person must not supply a bicycle unless ... (3) The bicycle must be fitted with a bell ... (4) ... the brake lever intended to be operated by the right hand must operate the front brake; and the brake lever intended to be operated by the left hand must operate the rear brake.',
    url: 'https://www.legislation.gov.uk/uksi/2010/198/regulation/4', readOn: REQUIREMENTS_READ_ON, marker: 'must operate the front brake' },
  { id: 'uk-textile-label', caseIds: ['uk-tshirts'], title: 'Textile Products (Labelling and Fibre Composition) Regulations 2012',
    quote: 'Enforcement in the UK of Regulation (EU) No 1007/2011 on textile fibre names and related labelling and marking of the fibre composition of textile products.',
    url: 'https://www.legislation.gov.uk/uksi/2012/1102/made', readOn: REQUIREMENTS_READ_ON, marker: '1007/2011' },
  { id: 'eu-machinery-2027', caseIds: ['eu-ebikes'], title: 'Machinery Regulation (EU) 2023/1230 replaces Directive 2006/42/EC',
    quote: 'The new Machinery Regulation ... applies on a mandatory basis as of 20 January 2027. All machinery placed on the EU market before 20 January 2027 must comply with the current Machinery Directive 2006/42/EC.',
    url: 'https://single-market-economy.ec.europa.eu/sectors/mechanical-engineering/machinery_en', readOn: REQUIREMENTS_READ_ON, marker: '20 January 2027',
    note: 'Pedal-assist cycles (EPAC) are placed on the market under the machinery rules with harmonised standard EN 15194 (Commission Implementing Decision (EU) 2023/69, https://eur-lex.europa.eu/eli/dec_impl/2023/69/oj, found by web search on 1 Dec 2026; EUR-Lex answered the desk\'s fetch with a bot check, so it is not re-fetched).' },
  { id: 'eu-batteries-lmt', caseIds: ['eu-ebikes'], title: 'Batteries Regulation (EU) 2023/1542: e-bike batteries are LMT batteries',
    quote: 'Covering five distinct categories - portable batteries, light means of transport (LMT) batteries (e-bikes/e-scooters), ... - the regulation sets binding requirements for sustainability, safety, labelling, supply chain due diligence, and end-of-life management.',
    url: 'https://environment.ec.europa.eu/topics/waste-and-recycling/batteries_en', readOn: REQUIREMENTS_READ_ON, marker: 'light means of transport' },
  { id: 'uk-ce-ukca', caseIds: [], title: 'UKCA and CE marking in Great Britain',
    quote: 'the UK continues to recognise the CE marking, alongside or in place of the UKCA marking, for the Great Britain market under The Product Safety and Metrology (Amendment) Regulations 2024.',
    url: 'https://www.gov.uk/guidance/using-the-ukca-marking', readOn: REQUIREMENTS_READ_ON, marker: 'CE marking' },
];

export { SEA_DAYS_NOTE };
