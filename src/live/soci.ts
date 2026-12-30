/**
 * Australian critical-infrastructure classification and cyber-incident reporting
 * obligations, as a deterministic rule table for Cascade's exposure views.
 *
 *   sociSectors(input)    GET /intel/soci/sectors        the 11 critical infrastructure sectors (s 8D) and their asset classes
 *   sociClassify(input)   GET|POST /intel/soci/classify  which regimes may apply to an entity or asset after an incident
 *
 * Everything here is read from the authorised legislation text on
 * legislation.gov.au on 2026-12-23 (see SOURCES and READ_AT). No network call
 * is made when a request is handled: identical input gives byte-identical
 * output. The table is general information, not legal advice: whether an asset
 * is a critical infrastructure asset depends on the Act's definitions, the
 * rules made under it and any declaration by the Minister (s 51), and the
 * Register of Critical Infrastructure Assets is not public (s 22).
 *
 * Regimes encoded:
 *   - Security of Critical Infrastructure Act 2018 (C2018A00029), compilation 9 (4 Jun 2026):
 *       s 8D sectors, s 8E sector assets, s 9 critical infrastructure assets and
 *       the asset-class definitions (s 5, 10-12K), s 12L responsible entity,
 *       Part 2 register (s 18A, 22-24, 26), Part 2A risk management program
 *       (s 30AB-30AH), Part 2B cyber incident reporting (s 30BB-30BF).
 *   - Cyber Security Act 2024 (C2024A00098), Part 3 ransomware payment
 *     reporting (s 26, s 27, s 8), with the Cyber Security (Ransomware Payment
 *     Reporting) Rules 2025 (F2025L00278) r 6 turnover threshold.
 *   - Privacy Act 1988 (C2004A03712), compilation 105 (10 Dec 2026), Part IIIC
 *     notifiable data breaches scheme (s 26WE, 26WH, 26WK, 26WL) and the small
 *     business exemption (s 6C, 6D, 6DA, 6E, 6EA).
 */
import { LiveInputError, LiveNotFoundError } from './common.js';

// ------------------------------------------------------------------ metadata

/** UTC time the legislation PDFs were downloaded and read (constant: the table is static). */
export const READ_AT = '2026-12-23T07:40:10.000Z';

export const DISCLAIMER =
  'General information only, not legal advice. Whether an asset is a critical infrastructure asset depends on the definitions in the Security of Critical Infrastructure Act 2018, the rules made under it and any declaration by the Minister (s 51); the Register of Critical Infrastructure Assets is not public (s 22).';

export const SOCI_URL = 'https://www.legislation.gov.au/C2018A00029/2026-06-04/2026-06-04/text/original/pdf';
export const CYBER_URL = 'https://www.legislation.gov.au/C2024A00098/asmade/2024-11-29/text/1/pdf';
export const RULES_URL = 'https://www.legislation.gov.au/F2025L00278/asmade/2025-03-03/text/original/pdf';
export const PRIVACY_URL = 'https://www.legislation.gov.au/C2004A03712/2026-12-10/2026-12-10/text/original/pdf';
export const APP_RULES_URL = 'https://www.legislation.gov.au/F2022L00562/2025-04-04/2025-04-04/text/original/pdf';
export const DEF_RULES_URL = 'https://www.legislation.gov.au/F2021L01769/2023-01-04/2023-01-04/text/original/pdf';
export const CIRMP_RULES_URL = 'https://www.legislation.gov.au/F2023L00112/2026-06-10/2026-06-10/text/original/pdf';
export const TELECOM_RULES_URL = 'https://www.legislation.gov.au/F2025L00325/2025-03-11/2025-03-11/text/original/pdf';
export const ANU_RULES_URL = 'https://www.legislation.gov.au/F2022L00315/2022-03-15/2022-03-15/text/original/pdf';
export const NAVAL_RULES_URL = 'https://www.legislation.gov.au/F2023L00113/2024-02-15/2024-02-15/text/original/pdf';

export const LEGISLATION = {
  soci: {
    name: 'Security of Critical Infrastructure Act 2018', id: 'C2018A00029', compilation: 9,
    compilation_date: '2026-06-04', registered: 'C2026C00213 (registered 05/06/2026)', url: SOCI_URL,
  },
  cyber: {
    name: 'Cyber Security Act 2024', id: 'C2024A00098', compilation: 0,
    compilation_date: '2024-11-29', registered: 'C2024A00098 (as made; PDF served 2026-12-23 marked replaced authorised version registered 03/06/2025)', url: CYBER_URL,
  },
  ransom_rules: {
    name: 'Cyber Security (Ransomware Payment Reporting) Rules 2025', id: 'F2025L00278', compilation: 0,
    compilation_date: '2025-03-03', registered: 'F2025L00278 (as made)', url: RULES_URL,
  },
  privacy: {
    name: 'Privacy Act 1988', id: 'C2004A03712', compilation: 105,
    compilation_date: '2026-12-10', registered: 'C2026C00555 (registered 17/12/2026)', url: PRIVACY_URL,
  },
  app_rules: {
    name: 'Security of Critical Infrastructure (Application) Rules (LIN 22/026) 2022', id: 'F2022L00562', compilation: 1,
    compilation_date: '2025-04-04', registered: 'F2025C00404 (registered 09/04/2025)', url: APP_RULES_URL,
  },
  def_rules: {
    name: 'Security of Critical Infrastructure (Definitions) Rules (LIN 21/039) 2021', id: 'F2021L01769', compilation: 2,
    compilation_date: '2023-01-04', registered: 'F2023C00097 (registered 20/01/2023)', url: DEF_RULES_URL,
  },
  cirmp_rules: {
    name: 'Security of Critical Infrastructure (Critical infrastructure risk management program) Rules (LIN 23/006) 2023', id: 'F2023L00112', compilation: 2,
    compilation_date: '2026-06-10', registered: 'F2026C00562 (registered 07/07/2026)', url: CIRMP_RULES_URL,
  },
  telecom_rules: {
    name: 'Security of Critical Infrastructure (Telecommunications Security and Risk Management Program) Rules 2025', id: 'F2025L00325', compilation: 0,
    compilation_date: '2025-03-11', registered: 'F2025L00325 (as made)', url: TELECOM_RULES_URL,
  },
  anu_rules: {
    name: 'Security of Critical Infrastructure (Australian National University) Rules (LIN 22/041) 2022', id: 'F2022L00315', compilation: 0,
    compilation_date: '2022-03-15', registered: 'F2022L00315 (as made)', url: ANU_RULES_URL,
  },
  naval_rules: {
    name: 'Security of Critical Infrastructure (Naval shipbuilding precinct) Rules (LIN 23/007) 2023', id: 'F2023L00113', compilation: 1,
    compilation_date: '2024-02-15', registered: 'F2024C00177 (registered 27/02/2024)', url: NAVAL_RULES_URL,
  },
} as const;

export interface SourceEntry {
  name: string; url: string; status: string; value: string; read_at?: string;
}

/** Every source consulted, with what it was used for or why it was not used. */
export const SOURCES: SourceEntry[] = [
  { name: 'Security of Critical Infrastructure Act 2018 (C2018A00029), compilation 9, 4 Jun 2026', url: SOCI_URL, status: 'read', value: 'ss 5, 8D, 8E, 8G, 9, 10-12L, 18A, 22-24, 26, 30AB-30AH, 30BB-30BF', read_at: '2026-12-23T07:37:04.000Z' },
  { name: 'Cyber Security Act 2024 (C2024A00098), as made 29 Nov 2024', url: CYBER_URL, status: 'read', value: 's 2 commencement table, s 8, s 9, s 26, s 27, s 28, s 32', read_at: '2026-12-23T07:37:06.000Z' },
  { name: 'Cyber Security (Ransomware Payment Reporting) Rules 2025 (F2025L00278)', url: RULES_URL, status: 'read', value: 'r 6 turnover threshold ($3 million), r 7 report contents', read_at: '2026-12-23T07:37:07.000Z' },
  { name: 'Privacy Act 1988 (C2004A03712), compilation 105, 10 Dec 2026', url: PRIVACY_URL, status: 'read', value: 'ss 6, 6C, 6D, 6DA, 6E, 6EA, 13(4A), 26WA-26WL', read_at: '2026-12-23T07:37:16.000Z' },
  { name: 'SOCI (Application) Rules (LIN 22/026) 2022 (F2022L00562), compilation 1, 4 Apr 2025', url: APP_RULES_URL, status: 'read', value: 'r 3 definitions, r 4 Part 2 assets, r 5 Part 2B assets', read_at: '2026-12-23T07:37:18.000Z' },
  { name: 'SOCI (Definitions) Rules (LIN 21/039) 2021 (F2021L01769), compilation 2, 4 Jan 2023', url: DEF_RULES_URL, status: 'read', value: 'rr 5-16 asset-class thresholds and named entities, r 18 relevant Commonwealth body (Department specified for s 30BF(a) only for ss 30BC(5) and 30BD(5); note: ASD for other provisions of Part 2B)', read_at: '2026-12-23T07:37:18.000Z' },
  { name: 'SOCI (Critical infrastructure risk management program) Rules (LIN 23/006) 2023 (F2023L00112), compilation 2, 10 Jun 2026', url: CIRMP_RULES_URL, status: 'read', value: 'r 4 Part 2A assets, Schedule 1 designated hospitals', read_at: '2026-12-23T07:37:19.000Z' },
  { name: 'SOCI (Telecommunications Security and Risk Management Program) Rules 2025 (F2025L00325)', url: TELECOM_RULES_URL, status: 'read', value: 'r 5 relevant critical infrastructure asset, r 7 Part 2A applies', read_at: '2026-12-23T07:40:09.000Z' },
  { name: 'SOCI (Australian National University) Rules (LIN 22/041) 2022 (F2022L00315)', url: ANU_RULES_URL, status: 'read', value: 's 9(1)(f) prescription for an ANU research asset', read_at: '2026-12-23T07:40:09.000Z' },
  { name: 'SOCI (Naval shipbuilding precinct) Rules (LIN 23/007) 2023 (F2023L00113), compilation 1, 15 Feb 2024', url: NAVAL_RULES_URL, status: 'read', value: 'r 4 prescribed asset, r 5 Part 2A applies', read_at: '2026-12-23T07:40:10.000Z' },
  { name: 'Federal Register of Legislation OData API (titles, versions, documents)', url: 'https://api.prod.legislation.gov.au/v1/titles', status: 'read', value: 'confirmed compilation numbers, dates and registration numbers; no rules under Cyber Security Act s 8 found; no rules under SOCI s 30BF found beyond Definitions Rules r 18 (Department, for ss 30BC(5) and 30BD(5) only)', read_at: '2026-12-23T07:37:20.000Z' },
  { name: 'Cyber and Infrastructure Security Centre (cisc.gov.au)', url: 'https://www.cisc.gov.au/', status: 'blocked: HTTP 403 (Access Denied) on 2026-12-23; not used', value: 'not used' },
  { name: 'ASD / cyber.gov.au reporting pages', url: 'https://www.cyber.gov.au/report-and-recover/report', status: 'blocked: HTTP 403 on 2026-12-23; not used', value: 'not used' },
  { name: 'Department of Home Affairs ransomware payment reporting page', url: 'https://www.homeaffairs.gov.au/about-us/our-portfolios/cyber-security/ransomware-payment-reporting', status: 'blocked: HTTP 403 on 2026-12-23; not used', value: 'not used' },
  { name: 'OAIC notifiable data breaches guidance', url: 'https://www.oaic.gov.au/privacy/notifiable-data-breaches', status: 'blocked: HTTP 403 on 2026-12-23; not used', value: 'not used' },
];

const METHOD =
  'Static rule table read from the authorised legislation text (legislation.gov.au PDFs, downloaded 2026-12-23) and the Federal Register OData API; no network call is made at request time. Matching is keyword-based on the words given and the result is always conditional unless every element of a statutory test is stated in the input.';

// ------------------------------------------------------------------ sectors (s 8D)

export type SectorKey =
  | 'communications' | 'data-storage-processing' | 'financial-services-markets' | 'water-sewerage' | 'energy'
  | 'health-care-medical' | 'higher-education-research' | 'food-grocery' | 'transport' | 'space-technology' | 'defence-industry';

export interface SectorDef {
  key: SectorKey; name: string; short: string; paragraph: string; keywords: string[]; note: string | null;
}

export const SECTORS: SectorDef[] = [
  { key: 'communications', name: 'the communications sector', short: 'communications', paragraph: 's 8D(a)', note: null,
    keywords: ['communications sector', 'communications', 'telecommunications', 'telecoms sector', 'telecom', 'telco', 'broadcasting', 'domain name'] },
  { key: 'data-storage-processing', name: 'the data storage or processing sector', short: 'data storage or processing', paragraph: 's 8D(b)', note: null,
    keywords: ['data storage or processing', 'data storage', 'data processing', 'data centre sector', 'cloud sector', 'data centre', 'data center', 'cloud'] },
  { key: 'financial-services-markets', name: 'the financial services and markets sector', short: 'financial services and markets', paragraph: 's 8D(c)', note: null,
    keywords: ['financial services and markets', 'financial services', 'financial sector', 'finance sector', 'banking sector', 'finance industry', 'bank', 'banking', 'insurer', 'insurance', 'superannuation'] },
  { key: 'water-sewerage', name: 'the water and sewerage sector', short: 'water and sewerage', paragraph: 's 8D(d)', note: null,
    keywords: ['water and sewerage', 'water sector', 'sewerage sector', 'water industry', 'water', 'sewerage'] },
  { key: 'energy', name: 'the energy sector', short: 'energy', paragraph: 's 8D(e)', note: null,
    keywords: ['energy sector', 'energy', 'electricity sector', 'gas sector', 'power sector', 'energy industry', 'electricity', 'gas', 'liquid fuel'] },
  { key: 'health-care-medical', name: 'the health care and medical sector', short: 'health care and medical', paragraph: 's 8D(f)', note: null,
    keywords: ['health care and medical', 'healthcare and medical', 'health sector', 'healthcare sector', 'medical sector', 'health care sector', 'hospital', 'hospitals'] },
  { key: 'higher-education-research', name: 'the higher education and research sector', short: 'higher education and research', paragraph: 's 8D(g)', note: null,
    keywords: ['higher education and research', 'higher education sector', 'higher education', 'research sector', 'university sector', 'university', 'universities'] },
  { key: 'food-grocery', name: 'the food and grocery sector', short: 'food and grocery', paragraph: 's 8D(h)', note: null,
    keywords: ['food and grocery', 'food and grocery sector', 'grocery sector', 'food sector', 'supermarket sector', 'retail food', 'supermarket', 'supermarkets', 'grocery', 'groceries', 'food retail'] },
  { key: 'transport', name: 'the transport sector', short: 'transport', paragraph: 's 8D(i)', note: null,
    keywords: ['transport sector', 'transport', 'freight sector', 'ports sector', 'logistics sector', 'aviation sector', 'port', 'ports', 'freight', 'aviation', 'airport', 'rail'] },
  { key: 'space-technology', name: 'the space technology sector', short: 'space technology', paragraph: 's 8D(j)',
    note: 's 8E deems no asset class to relate to the space technology sector: an asset could be a critical infrastructure asset only if declared under s 51 (s 9(1)(e)) or prescribed by the rules (s 9(1)(f)). No rules prescribing a space technology asset were found on the Federal Register on 2026-12-23.',
    keywords: ['space technology', 'space sector', 'space', 'satellite', 'satellites', 'space object', 'launch vehicle', 'spaceport'] },
  { key: 'defence-industry', name: 'the defence industry sector', short: 'defence industry', paragraph: 's 8D(k)', note: null,
    keywords: ['defence industry', 'defense industry', 'defence sector', 'defense sector', 'defence contractor'] },
];

// ------------------------------------------------------------------ asset classes (s 8E, s 9, definitions and rules)

export interface RuleRef { specified: boolean; basis: string; note: string | null }

export interface AssetClassDef {
  key: string; name: string; sector: SectorKey;
  definition: string; s9: string; s8e: string; responsible_entity: string;
  test: string; threshold: string | null;
  register: RuleRef; cirmp: RuleRef; part2b: RuleRef;
  keywords: string[];
  missing_facts: string[];
}

const NOT_SPECIFIED_REGISTER = 'not specified in the Application Rules (LIN 22/026) 2022 r 4(1)';
const NOT_SPECIFIED_CIRMP = 'not specified in the CIRMP Rules (LIN 23/006) 2023 r 4(1) or another instrument found';
const NOT_SPECIFIED_2B = 'not specified in the Application Rules (LIN 22/026) 2022 r 5(1)';
const DECLARATION_REGISTER = 'Part 2 would apply only if the asset is the subject of a declaration under s 51 determining that Part 2 applies (s 18A(1)(b)) or was a critical infrastructure asset immediately before s 18A commenced (s 18A(1)(c)).';
const DECLARATION_CIRMP = 'Part 2A would apply only if the asset is the subject of a declaration under s 51 determining that Part 2A applies (s 30AB(1)(b)).';
const DECLARATION_2B = 'Part 2B would apply only if the asset is the subject of a declaration under s 51 determining that Part 2B applies (s 30BB(1)(b)).';

export const ASSET_CLASSES: AssetClassDef[] = [
  {
    key: 'critical_telecommunications_asset', name: 'critical telecommunications asset', sector: 'communications',
    definition: 's 5 (definition of critical telecommunications asset)', s9: 's 9(1)(a)', s8e: 's 8E(2)(a)', responsible_entity: 's 12L(1)',
    test: 'A telecommunications network owned or operated by a carrier or a carriage service provider and used to supply a carriage service, or any other asset owned or operated by a carrier or carriage service provider and used in connection with the supply of a carriage service (s 5).',
    threshold: null,
    register: { specified: true, basis: 'Application Rules r 4(1)(n)', note: 'only a critical telecommunications asset owned or operated by a carrier, or a relevant carriage service provider asset (r 3: used in connection with the supply of at least 20,000 active total carriage services, or used for carriage services supplied to a Commonwealth entity).' },
    cirmp: { specified: true, basis: 'Telecommunications Security and Risk Management Program Rules 2025 (F2025L00325) r 7(1)', note: "a 'relevant critical infrastructure asset' (r 5: a critical telecommunications asset owned or operated by a carrier, or a relevant carriage service provider asset)." },
    part2b: { specified: true, basis: 'Application Rules r 5(1)(u)', note: 'only a critical telecommunications asset owned or operated by a carrier, or a relevant carriage service provider asset (r 3: at least 20,000 active total carriage services, or carriage services supplied to a Commonwealth entity).' },
    keywords: ['telecommunications', 'telecom', 'telco', 'carrier', 'carriage service', 'carriage service provider', 'mobile network', 'mobile carrier', 'broadband network', 'nbn', 'internet service provider', 'isp', 'phone network', 'fibre network', 'fibre optic', '5g network', 'submarine cable', 'telecommunications network', 'telco network'],
    missing_facts: ['whether the asset is a telecommunications network or other asset owned or operated by a carrier or a carriage service provider and used to supply, or in connection with the supply of, a carriage service (s 5)', 'whether the entity is the carrier or carriage service provider that owns or operates the asset, or another entity prescribed by the rules (s 12L(1))', 'whether the carrier or relevant carriage service provider asset condition in the Application Rules r 4(1)(n) and r 5(1)(u) is met'],
  },
  {
    key: 'critical_broadcasting_asset', name: 'critical broadcasting asset', sector: 'communications',
    definition: 's 12E', s9: 's 9(1)(b)', s8e: 's 8E(2)(b)', responsible_entity: 's 12L(2)',
    test: 'Broadcasting transmission assets owned or operated by the same entity and located on a critical transmission site (s 12E(1)(a)), or located on at least 50 different sites and not broadcasting re-transmission assets (s 12E(1)(b)), or owned or operated by an entity critical to the transmission of a broadcasting service (s 12E(1)(c)).',
    threshold: 'Definitions Rules r 11: TX Australia Pty Ltd (ABN 98 086 979 339) is critical to the transmission of a broadcasting service.',
    register: { specified: true, basis: 'Application Rules r 4(1)(a)', note: null },
    cirmp: { specified: true, basis: 'CIRMP Rules r 4(1)(a)', note: null },
    part2b: { specified: true, basis: 'Application Rules r 5(1)(a)', note: null },
    keywords: ['broadcasting', 'broadcast', 'television transmission', 'tv transmission', 'radio transmission', 'transmission tower', 'broadcast transmitter', 'transmitter site', 'television tower', 'radio tower', 'broadcast tower'],
    missing_facts: ['whether the asset is a broadcasting transmission asset and the site or entity test in s 12E(1) and the rules is met', 'whether the entity is the owner or operator of the asset referred to in s 12E(1) (s 12L(2))'],
  },
  {
    key: 'critical_domain_name_system', name: 'critical domain name system', sector: 'communications',
    definition: 's 12KA', s9: 's 9(1)(c)', s8e: 's 8E(2)(c)', responsible_entity: 's 12L(3)',
    test: 'An asset used in connection with the administration of an Australian domain name system, managed by an entity and of a kind that the rules prescribe as critical to that administration (s 12KA(1)).',
    threshold: 'Definitions Rules r 16: .au Domain Administration Ltd (ABN 38 079 009 340) is critical to the administration of an Australian domain name system; an entity that administers the .au ccTLD system; the registry database, the public WHOIS service, the .au top level authoritative name servers and the listed second level authoritative name servers.',
    register: { specified: true, basis: 'Application Rules r 4(1)(b)', note: null },
    cirmp: { specified: true, basis: 'CIRMP Rules r 4(1)(b)', note: null },
    part2b: { specified: true, basis: 'Application Rules r 5(1)(b)', note: null },
    keywords: ['domain name', 'domain names', 'dns', 'domain registry', 'domain name system', 'cctld', 'auda', 'whois', 'name server', 'nameserver', 'top level domain', 'registry database'],
    missing_facts: ['whether the asset is used in connection with the administration of an Australian domain name system and is of a kind prescribed in Definitions Rules r 16(3)', 'whether the entity is the entity prescribed in Definitions Rules r 16(1)-(2) (s 12L(3))'],
  },
  {
    key: 'critical_data_storage_or_processing_asset', name: 'critical data storage or processing asset', sector: 'data-storage-processing',
    definition: 's 12F', s9: 's 9(1)(d)', s8e: 's 8E(3)', responsible_entity: 's 12L(4)',
    test: 'An asset owned or operated by a data storage or processing provider and used wholly or primarily to provide a data storage or processing service that relates to business critical data and is provided to an end-user that is the Commonwealth, a State, a Territory or a body established by their laws (s 12F(1)), or to the responsible entity for a critical infrastructure asset (s 12F(2)), where the provider knows that use, and the asset is not otherwise a critical infrastructure asset.',
    threshold: null,
    register: { specified: true, basis: 'Application Rules r 4(1)(c)', note: null },
    cirmp: { specified: true, basis: 'CIRMP Rules r 4(1)(c)', note: null },
    part2b: { specified: true, basis: 'Application Rules r 5(1)(c)', note: null },
    keywords: ['data centre', 'data centers', 'cloud provider', 'cloud service', 'cloud hosting', 'data storage', 'data processing', 'colocation', 'hosting provider', 'managed service provider', 'msp', 'business critical data', 'cloud infrastructure'],
    missing_facts: ['whether the asset is used wholly or primarily to provide a data storage or processing service relating to business critical data to the Commonwealth, a State, a Territory, a body established by their laws, or the responsible entity for a critical infrastructure asset (s 12F(1)-(2))', 'whether the provider knows that the asset is used that way (s 12F(1)(c), (2)(c))', 'whether the entity is the data storage or processing provider (s 12L(4))'],
  },
  {
    key: 'critical_banking_asset', name: 'critical banking asset', sector: 'financial-services-markets',
    definition: 's 12G', s9: 's 9(1)(da)', s8e: 's 8E(4)(a)', responsible_entity: 's 12L(5)',
    test: 'An asset owned or operated by an authorised deposit-taking institution (ADI) that is critical to the security and reliability of the financial services and markets sector and used in connection with the carrying on of banking business (s 12G(1)(a)), or owned or operated by a related body corporate of such an ADI (s 12G(1)(b)).',
    threshold: 'Definitions Rules r 12: an ADI, or a body corporate, with assets over $50 billion is critical to the security and reliability of the financial services and markets sector.',
    register: { specified: false, basis: NOT_SPECIFIED_REGISTER, note: DECLARATION_REGISTER },
    cirmp: { specified: false, basis: NOT_SPECIFIED_CIRMP, note: DECLARATION_CIRMP },
    part2b: { specified: true, basis: 'Application Rules r 5(1)(d)', note: null },
    keywords: ['bank', 'banks', 'banking', 'adi', 'authorised deposit taking institution', 'authorised deposit-taking institution', 'deposit taking', 'credit union', 'building society', 'neobank', 'retail bank', 'commercial bank', 'mortgage lender'],
    missing_facts: ['whether the entity is an authorised deposit-taking institution with assets over $50 billion, or a related body corporate of one (s 12G; Definitions Rules r 12)', 'whether the asset is used in connection with the carrying on of banking business (s 12G(1)(a)(iii))', 'whether the entity is the ADI or related body corporate (s 12L(5))'],
  },
  {
    key: 'critical_superannuation_asset', name: 'critical superannuation asset', sector: 'financial-services-markets',
    definition: 's 12J', s9: 's 9(1)(db)', s8e: 's 8E(4)(b)', responsible_entity: 's 12L(6)',
    test: 'An asset owned or operated by an RSE licensee that is critical to the security and reliability of the financial services and markets sector and used in connection with the operation of a superannuation fund (s 12J(1)).',
    threshold: 'Definitions Rules r 14: an RSE licensee is critical if it is a trustee of a registrable superannuation entity that has assets over $20 billion.',
    register: { specified: false, basis: NOT_SPECIFIED_REGISTER, note: DECLARATION_REGISTER },
    cirmp: { specified: false, basis: NOT_SPECIFIED_CIRMP, note: DECLARATION_CIRMP },
    part2b: { specified: true, basis: 'Application Rules r 5(1)(e)', note: null },
    keywords: ['superannuation', 'superannuation fund', 'super fund', 'superannuation trustee', 'rse licensee', 'registrable superannuation entity', 'retirement fund', 'pension fund', 'industry fund'],
    missing_facts: ['whether the entity is an RSE licensee that is a trustee of a registrable superannuation entity with assets over $20 billion (s 12J; Definitions Rules r 14)', 'whether the asset is used in connection with the operation of a superannuation fund (s 12J(1)(b))', 'whether the entity is the RSE licensee (s 12L(6))'],
  },
  {
    key: 'critical_insurance_asset', name: 'critical insurance asset', sector: 'financial-services-markets',
    definition: 's 12H', s9: 's 9(1)(dc)', s8e: 's 8E(4)(c)', responsible_entity: 's 12L(7)',
    test: 'An asset owned or operated by an entity that carries on insurance business (or life insurance business) that is critical to the security and reliability of the financial services and markets sector and used in connection with the carrying on of insurance business, or owned or operated by a related body corporate of such an entity (s 12H(1)).',
    threshold: 'Definitions Rules r 13: general insurance entities with assets over $2 billion; life insurance entities with assets over $5 billion; health insurance entities with assets over $500 million.',
    register: { specified: false, basis: NOT_SPECIFIED_REGISTER, note: DECLARATION_REGISTER },
    cirmp: { specified: false, basis: NOT_SPECIFIED_CIRMP, note: DECLARATION_CIRMP },
    part2b: { specified: true, basis: 'Application Rules r 5(1)(f)', note: null },
    keywords: ['insurance', 'insurer', 'insurers', 'underwriter', 'reinsurance', 'life insurance', 'health insurance', 'general insurance', 'insurance company'],
    missing_facts: ['whether the entity is an insurer with assets over the threshold in Definitions Rules r 13 ($2 billion general, $5 billion life, $500 million health)', 'whether the asset is used in connection with the carrying on of insurance business (s 12H(1)(a)(iii))', 'whether the entity is the insurer or related body corporate (s 12L(7))'],
  },
  {
    key: 'critical_financial_market_infrastructure_asset', name: 'critical financial market infrastructure asset', sector: 'financial-services-markets',
    definition: 's 12D', s9: 's 9(1)(dd)', s8e: 's 8E(4)(d)', responsible_entity: 's 12L(8)',
    test: 'An asset used in connection with the operation of a financial market, clearing and settlement facility, significant financial benchmark, derivative trade repository or payment system that the rules prescribe as critical to the security and reliability of the financial services and markets sector, owned or operated by the licensed body corporate or an associated entity (s 12D(1)).',
    threshold: 'Definitions Rules r 10: a financial market operated under a Tier 1 licence meeting the turnover thresholds in r 10(1); a clearing and settlement facility subject to the RBA financial stability standards; a benchmark declared under s 908AC(2) of the Corporations Act; a derivative trade repository with at least $20 trillion average daily notional value; payment systems listed in r 10(5) (Mastercard, Visa, EFTPOS, New Payments Platform).',
    register: { specified: true, basis: 'Application Rules r 4(1)(d)', note: 'only a critical financial market infrastructure asset that is a payment system.' },
    cirmp: { specified: true, basis: 'CIRMP Rules r 4(1)(l)', note: 'only a critical financial market infrastructure asset mentioned in paragraph 12D(1)(i) (a payment system).' },
    part2b: { specified: true, basis: 'Application Rules r 5(1)(g)', note: null },
    keywords: ['stock exchange', 'asx', 'clearing house', 'clearing and settlement', 'settlement facility', 'payment system', 'payments system', 'eftpos', 'mastercard', 'visa', 'new payments platform', 'npp', 'trade repository', 'financial benchmark', 'financial market', 'market infrastructure', 'bpay', 'payment network', 'card scheme'],
    missing_facts: ['whether the asset is used in connection with a financial market, clearing and settlement facility, benchmark, derivative trade repository or payment system that meets the rules test in Definitions Rules r 10', 'whether the entity holds the relevant licence (Australian market licence, Australian CS facility licence, benchmark administrator licence or derivative trade repository licence) or is an associated entity (s 12D(1))', 'for Part 2 and Part 2A: whether the asset is a payment system (Application Rules r 4(1)(d); CIRMP Rules r 4(1)(l))'],
  },
  {
    key: 'critical_water_asset', name: 'critical water asset', sector: 'water-sewerage',
    definition: 's 5 (definition of critical water asset)', s9: 's 9(1)(de)', s8e: 's 8E(5)', responsible_entity: 's 12L(9)',
    test: 'One or more water or sewerage systems or networks managed by a single water utility that ultimately deliver services to at least 100,000 water connections or 100,000 sewerage connections (s 5).',
    threshold: null,
    register: { specified: false, basis: NOT_SPECIFIED_REGISTER, note: DECLARATION_REGISTER },
    cirmp: { specified: true, basis: 'CIRMP Rules r 4(1)(m)', note: null },
    part2b: { specified: true, basis: 'Application Rules r 5(1)(t)', note: null },
    keywords: ['water utility', 'water and sewerage', 'sewerage', 'water network', 'water supply', 'drinking water', 'water treatment', 'wastewater', 'water connections', 'sewer network', 'water authority', 'water corporation'],
    missing_facts: ['whether the system or network is managed by a single water utility and delivers services to at least 100,000 water connections or 100,000 sewerage connections (s 5)', 'whether the entity is the water utility that holds the licence, approval or authorisation to operate the asset (s 12L(9))'],
  },
  {
    key: 'critical_electricity_asset', name: 'critical electricity asset', sector: 'energy',
    definition: 's 10', s9: 's 9(1)(df)', s8e: 's 8E(6)(a)', responsible_entity: 's 12L(10)',
    test: 'A network, system or interconnector for the transmission or distribution of electricity to ultimately service at least 100,000 customers (or a number prescribed by the rules), or an electricity generation station that is critical to ensuring the security and reliability of electricity networks or systems in a State or Territory (s 10(1)).',
    threshold: 'Definitions Rules r 5: an electricity generation station is critical if it provides a system restart ancillary service, or has an installed capacity of at least 30 megawatts and is connected to a wholesale electricity market.',
    register: { specified: true, basis: 'Application Rules r 4(1)(l)', note: 'only a critical electricity asset that was not a critical infrastructure asset immediately before s 18A commenced; Part 2 continues to apply to assets that were critical infrastructure assets immediately before that commencement (Application Rules r 4(1) Note 1; s 18A(1)(c)).' },
    cirmp: { specified: true, basis: 'CIRMP Rules r 4(1)(d)', note: null },
    part2b: { specified: true, basis: 'Application Rules r 5(1)(r)', note: null },
    keywords: ['electricity', 'power grid', 'electricity network', 'electricity transmission', 'electricity distribution', 'electricity transmission network', 'electricity distribution network', 'power transmission network', 'power distribution network', 'power station', 'power plant', 'electricity generation', 'electricity generator', 'substation', 'interconnector', 'electricity grid', 'poles and wires', 'generation station'],
    missing_facts: ['whether the asset is a transmission or distribution network or system serving at least 100,000 customers, or a generation station meeting Definitions Rules r 5 (s 10)', 'whether the entity holds the licence, approval or authorisation to operate the asset (s 12L(10))'],
  },
  {
    key: 'critical_gas_asset', name: 'critical gas asset', sector: 'energy',
    definition: 's 12', s9: 's 9(1)(dg)', s8e: 's 8E(6)(b)', responsible_entity: 's 12L(11)',
    test: 'A gas processing facility with capacity of at least 300 terajoules per day, a gas storage facility with maximum daily withdrawal capacity of at least 75 terajoules per day, a network or system for the distribution of gas to ultimately service at least 100,000 customers, a gas transmission pipeline critical to ensuring the security and reliability of a gas market, or a control room or other asset required to operate such a pipeline (s 12(1)).',
    threshold: 'Definitions Rules r 6: the Tasmanian Gas Pipeline and Carpentaria Gas Pipeline, and gas transmission pipelines with at least the nameplate rating for their market (Eastern 200 TJ/day, Northern 80 TJ/day, Western 150 TJ/day).',
    register: { specified: true, basis: 'Application Rules r 4(1)(m)', note: 'only a critical gas asset that was not a critical infrastructure asset immediately before s 18A commenced; Part 2 continues to apply to assets that were critical infrastructure assets immediately before that commencement (Application Rules r 4(1) Note 1; s 18A(1)(c)).' },
    cirmp: { specified: true, basis: 'CIRMP Rules r 4(1)(f)', note: null },
    part2b: { specified: true, basis: 'Application Rules r 5(1)(s)', note: null },
    keywords: ['gas', 'gas pipeline', 'gas network', 'gas distribution', 'gas transmission', 'gas storage', 'gas processing', 'lng', 'natural gas', 'gas utility'],
    missing_facts: ['whether the asset meets a capacity or customer threshold in s 12(1) or the pipeline test in Definitions Rules r 6', 'whether the entity holds the licence, approval or authorisation to operate the asset (s 12L(11))'],
  },
  {
    key: 'critical_energy_market_operator_asset', name: 'critical energy market operator asset', sector: 'energy',
    definition: 's 5 (definition of critical energy market operator asset)', s9: 's 9(1)(dh)', s8e: 's 8E(6)(c)', responsible_entity: 's 12L(12)',
    test: 'An asset owned or operated by Australian Energy Market Operator Limited, Power and Water Corporation, Regional Power Corporation or Electricity Networks Corporation, used in connection with the operation of an energy market or system and critical to its security and reliability, excluding critical electricity, gas and liquid fuel assets (s 5).',
    threshold: null,
    register: { specified: true, basis: 'Application Rules r 4(1)(k)', note: null },
    cirmp: { specified: true, basis: 'CIRMP Rules r 4(1)(e)', note: null },
    part2b: { specified: true, basis: 'Application Rules r 5(1)(o)', note: null },
    keywords: ['energy market operator', 'aemo', 'wholesale electricity market', 'energy market', 'market operator', 'power and water corporation'],
    missing_facts: ['whether the asset is owned or operated by one of the four bodies named in s 5 and is critical to the security and reliability of an energy market or system', 'whether the entity is the operator named in s 12L(12)'],
  },
  {
    key: 'critical_liquid_fuel_asset', name: 'critical liquid fuel asset', sector: 'energy',
    definition: 's 12A', s9: 's 9(1)(di)', s8e: 's 8E(6)(d)', responsible_entity: 's 12L(13)',
    test: 'A liquid fuel refinery, liquid fuel pipeline or liquid fuel storage facility that the rules prescribe as critical to ensuring the security and reliability of a liquid fuel market (s 12A(1)).',
    threshold: 'Definitions Rules r 7: refineries at Corio (Victoria) and Lytton (Queensland); the listed pipelines (Sydney Metropolitan, Gore Bay, Westernport Altona Geelong, Longford (Dutson) to Hastings, Melbourne Airport Jet Fuel, Kurnell to Sydney Airport, Brisbane Airport Jet Fuel, Perth Airport Jet Fuel); storage facilities with a storage capacity of more than 50 megalitres.',
    register: { specified: true, basis: 'Application Rules r 4(1)(j)', note: null },
    cirmp: { specified: true, basis: 'CIRMP Rules r 4(1)(k)', note: null },
    part2b: { specified: true, basis: 'Application Rules r 5(1)(n)', note: null },
    keywords: ['liquid fuel', 'refinery', 'oil refinery', 'fuel pipeline', 'fuel storage', 'petrol', 'diesel', 'jet fuel', 'aviation fuel', 'fuel terminal', 'fuel depot', 'fuel import terminal'],
    missing_facts: ['whether the asset is a refinery, pipeline or storage facility meeting the rules test in Definitions Rules r 7', 'whether the entity operates the refinery, pipeline or storage facility (s 12L(13))'],
  },
  {
    key: 'critical_hospital', name: 'critical hospital', sector: 'health-care-medical',
    definition: 's 5 (definition of critical hospital)', s9: 's 9(1)(dj)', s8e: 's 8E(7)', responsible_entity: 's 12L(14)',
    test: 'A hospital that has a general intensive care unit (s 5, definition of critical hospital).',
    threshold: 'CIRMP Rules Schedule 1 lists the designated hospitals to which Part 2A applies: named hospitals in New South Wales, Victoria, Queensland, Western Australia, South Australia, Tasmania, the Australian Capital Territory and the Northern Territory.',
    register: { specified: true, basis: 'Application Rules r 4(1)(f)', note: null },
    cirmp: { specified: true, basis: 'CIRMP Rules r 4(1)(g)', note: 'only a designated hospital listed in Schedule 1 to the CIRMP Rules.' },
    part2b: { specified: true, basis: 'Application Rules r 5(1)(i)', note: null },
    keywords: ['hospital', 'hospitals', 'intensive care', 'icu', 'public hospital', 'private hospital', 'local hospital network', 'health network'],
    missing_facts: ['whether the hospital has a general intensive care unit (s 5, definition of critical hospital)', 'whether the entity is the local hospital network (public hospital) or the licence holder (private hospital) (s 12L(14))', 'for Part 2A: whether the hospital is a designated hospital listed in Schedule 1 to the CIRMP Rules'],
  },
  {
    key: 'critical_education_asset', name: 'critical education asset', sector: 'higher-education-research',
    definition: 's 5 (definition of critical education asset)', s9: 's 9(1)(dk)', s8e: 's 8E(8)', responsible_entity: 's 12L(15)',
    test: 'An asset owned or operated by an entity registered in the Australian university category of the National Register of Higher Education Providers, used in connection with a program of research that is critical to a critical infrastructure sector (other than higher education and research), the defence of Australia or national security (s 5).',
    threshold: 'Separately, the SOCI (Australian National University) Rules 2022 (F2022L00315) prescribe under s 9(1)(f) an asset owned or operated by the Australian National University used in connection with such a research program as a critical infrastructure asset.',
    register: { specified: false, basis: NOT_SPECIFIED_REGISTER, note: DECLARATION_REGISTER },
    cirmp: { specified: false, basis: NOT_SPECIFIED_CIRMP, note: DECLARATION_CIRMP },
    part2b: { specified: true, basis: 'Application Rules r 5(1)(j)', note: null },
    keywords: ['university', 'universities', 'higher education', 'research program', 'research infrastructure', 'tertiary education', 'national register of higher education providers'],
    missing_facts: ['whether the entity is registered in the Australian university category of the National Register of Higher Education Providers and the asset is used in connection with a program of research critical to a sector, defence or national security (s 5)', 'whether the entity is the university (s 12L(15))'],
  },
  {
    key: 'critical_food_and_grocery_asset', name: 'critical food and grocery asset', sector: 'food-grocery',
    definition: 's 12K', s9: 's 9(1)(dl)', s8e: 's 8E(9)', responsible_entity: 's 12L(16)',
    test: 'A network used for the distribution or supply of essential food or essential groceries, owned or operated by a critical supermarket retailer, a critical food wholesaler or a critical grocery wholesaler (s 12K(1)).',
    threshold: 'Definitions Rules r 15: critical supermarket retailers are Aldi Pty Limited (ABN 68 086 493 950), Coles Group Limited (ABN 11 004 089 936) and Woolworths Group Limited (ABN 88 000 014 675); the critical grocery wholesaler is MetCash Trading Limited (ABN 61 000 031 569). No critical food wholesaler is named in the Definitions Rules.',
    register: { specified: true, basis: 'Application Rules r 4(1)(e)', note: null },
    cirmp: { specified: true, basis: 'CIRMP Rules r 4(1)(h)', note: null },
    part2b: { specified: true, basis: 'Application Rules r 5(1)(h)', note: null },
    keywords: ['supermarket', 'supermarkets', 'supermarket retailer', 'grocery', 'groceries', 'grocery wholesaler', 'food wholesaler', 'food distribution', 'grocery distribution', 'food supply', 'fresh food', 'food retail', 'food and grocery', 'essential food', 'essential groceries', 'woolworths', 'coles', 'aldi', 'metcash', 'iga', 'foodworks'],
    missing_facts: ['whether the entity is a critical supermarket retailer, a critical food wholesaler or a critical grocery wholesaler under s 12K(1)(b) and the rules (Definitions Rules r 15(1) names Aldi Pty Limited, Coles Group Limited and Woolworths Group Limited as critical supermarket retailers and r 15(2) names MetCash Trading Limited as a critical grocery wholesaler; no critical food wholesaler is named)', 'whether the asset is a network used for the distribution or supply of essential food or essential groceries (s 12K(1)(a))', 'whether the entity is the responsible entity for the asset (s 12L(16))'],
  },
  {
    key: 'critical_port', name: 'critical port', sector: 'transport',
    definition: 's 11', s9: 's 9(1)(dm)', s8e: 's 8E(10)(a)', responsible_entity: 's 12L(17)',
    test: 'Land that forms part of a security regulated port listed in s 11: Broome Port, Port Adelaide, Port of Brisbane, Port of Cairns, Port of Christmas Island, Port of Dampier, Port of Darwin, Port of Eden, Port of Fremantle, Port of Geelong, Port of Gladstone, Port of Hay Point, Port of Hobart, Port of Melbourne, Port of Newcastle, Port of Port Botany, Port of Port Hedland, Port of Rockhampton, Port of Sydney Harbour, Port of Townsville, or a security regulated port prescribed by the rules.',
    threshold: null,
    register: { specified: false, basis: NOT_SPECIFIED_REGISTER, note: DECLARATION_REGISTER },
    cirmp: { specified: false, basis: NOT_SPECIFIED_CIRMP, note: DECLARATION_CIRMP },
    part2b: { specified: true, basis: 'Application Rules r 5(1)(q)', note: null },
    keywords: ['port', 'ports', 'port operator', 'harbour', 'harbor', 'container terminal', 'container port', 'wharf', 'stevedore', 'berth', 'port terminal', 'port of melbourne', 'port botany', 'port of brisbane', 'port of sydney', 'port of newcastle', 'port of fremantle', 'port adelaide', 'port of darwin', 'port of hobart', 'port of townsville', 'port of gladstone', 'port kembla'],
    missing_facts: ['whether the land forms part of a security regulated port listed in s 11 (or prescribed by the rules)', 'whether the entity is the port operator (within the meaning of the Maritime Transport and Offshore Facilities Security Act 2003) for the port (s 12L(17))'],
  },
  {
    key: 'critical_freight_infrastructure_asset', name: 'critical freight infrastructure asset', sector: 'transport',
    definition: 's 12B', s9: 's 9(1)(dn)', s8e: 's 8E(10)(b)', responsible_entity: 's 12L(18)',
    test: 'A road or rail network that, in accordance with the rules, functions as a critical corridor for the transportation of goods between 2 States, a State and a Territory, 2 Territories or 2 regional centres, or an intermodal transfer facility that, in accordance with the rules, is critical to that transportation (s 12B(1)).',
    threshold: 'Definitions Rules r 8 and Schedule 1: intermodal transfer facilities at listed locations owned or operated by the listed entity.',
    register: { specified: true, basis: 'Application Rules r 4(1)(g)', note: null },
    cirmp: { specified: true, basis: 'CIRMP Rules r 4(1)(i)', note: null },
    part2b: { specified: true, basis: 'Application Rules r 5(1)(k)', note: null },
    keywords: ['freight rail', 'freight road', 'rail corridor', 'freight corridor', 'intermodal', 'intermodal terminal', 'intermodal transfer', 'inland rail', 'road network', 'rail network', 'highway corridor'],
    missing_facts: ['whether the road or rail network functions as a critical corridor between the places in s 12B(1)(a)-(b), or the intermodal transfer facility meets Definitions Rules r 8 and Schedule 1', 'whether the entity is the responsible entity under s 12L(18) (the Commonwealth, a State, a Territory, the body responsible for managing the asset, or the entity prescribed by the rules)'],
  },
  {
    key: 'critical_freight_services_asset', name: 'critical freight services asset', sector: 'transport',
    definition: 's 12C', s9: 's 9(1)(do)', s8e: 's 8E(10)(c)', responsible_entity: 's 12L(19)',
    test: 'A network used by an entity carrying on a business that, in accordance with the rules, is critical to the transportation of goods by road, rail, inland waters or sea (s 12C(1)).',
    threshold: 'Definitions Rules r 9: a business with an annual revenue of at least $150 million that provides a road freight transport, freight forwarding, rail freight transport or water freight service involving the transport or storage of the goods listed in r 9(c) (including food and groceries to or from a critical supermarket retailer or critical grocery wholesaler, and liquid fuel to or from a critical liquid fuel asset).',
    register: { specified: true, basis: 'Application Rules r 4(1)(h)', note: null },
    cirmp: { specified: true, basis: 'CIRMP Rules r 4(1)(j)', note: null },
    part2b: { specified: true, basis: 'Application Rules r 5(1)(l)', note: null },
    keywords: ['freight forwarding', 'freight forwarder', 'road freight', 'rail freight', 'freight transport', 'freight service', 'logistics', 'courier', 'trucking', 'linehaul', 'water freight', 'freight company'],
    missing_facts: ['whether the business meets the test in s 12C(2) and Definitions Rules r 9 (annual revenue of at least $150 million and the goods listed in r 9(c))', 'whether the asset is a network used by that business (s 12C(1))', 'whether the entity is the business referred to in s 12C(1) (s 12L(19))'],
  },
  {
    key: 'critical_public_transport_asset', name: 'critical public transport asset', sector: 'transport',
    definition: 's 5 (definition of critical public transport asset)', s9: 's 9(1)(dp)', s8e: 's 8E(10)(d)', responsible_entity: 's 12L(20)',
    test: 'A public transport network or system managed by a single entity and capable of handling at least 5 million passenger journeys per month, other than a critical aviation asset (s 5).',
    threshold: null,
    register: { specified: true, basis: 'Application Rules r 4(1)(i)', note: null },
    cirmp: { specified: false, basis: NOT_SPECIFIED_CIRMP, note: DECLARATION_CIRMP },
    part2b: { specified: true, basis: 'Application Rules r 5(1)(m)', note: null },
    keywords: ['public transport', 'metro', 'metropolitan rail', 'commuter rail', 'passenger rail', 'bus network', 'tram', 'light rail', 'ferry network', 'ferry service', 'passenger transport', 'transport network'],
    missing_facts: ['whether the network or system is managed by a single entity and capable of handling at least 5 million passenger journeys per month (s 5)', 'whether the entity is the entity referred to in paragraph (a) of the definition (s 12L(20))'],
  },
  {
    key: 'critical_aviation_asset', name: 'critical aviation asset', sector: 'transport',
    definition: 's 5 (definition of critical aviation asset)', s9: 's 9(1)(dq)', s8e: 's 8E(10)(e)', responsible_entity: 's 12L(21)',
    test: 'An asset used in connection with the provision of an air service and owned or operated by an aircraft operator or a regulated air cargo agent, or an asset used by an airport operator in connection with the operation of an airport (s 5).',
    threshold: null,
    register: { specified: false, basis: NOT_SPECIFIED_REGISTER, note: DECLARATION_REGISTER },
    cirmp: { specified: false, basis: NOT_SPECIFIED_CIRMP, note: DECLARATION_CIRMP },
    part2b: { specified: true, basis: 'Application Rules r 5(1)(p) and r 5(2)', note: 'only a designated airport; an asset used to perform an Australian prescribed air service operating screened air services that depart from a designated airport; or a cargo terminal owned or operated by a regulated air cargo agent that is also a cargo terminal operator and is located at a designated airport. Application Rules r 5(4) also excludes an asset that becomes a critical aviation asset on or after the commencement of Part 1 of Schedule 3 to the Transport Security Amendment (Critical Infrastructure) Act 2022; that Act was not found on the Federal Register on 2026-12-23, so the exclusion appears not to be in effect.' },
    keywords: ['airport', 'airports', 'airline', 'airlines', 'air service', 'aviation', 'aircraft operator', 'air cargo', 'airport operator', 'airport terminal', 'air cargo terminal', 'regional airport'],
    missing_facts: ['whether the asset is used in connection with the provision of an air service and owned or operated by an aircraft operator or regulated air cargo agent, or used by an airport operator in connection with the operation of an airport (s 5)', 'whether the entity is the aircraft operator, regulated air cargo agent or airport operator (s 12L(21))', 'for Part 2B: whether the asset is within the limited class in Application Rules r 5(2) (designated airport, screened air service departing a designated airport, or cargo terminal of a regulated air cargo agent at a designated airport)'],
  },
  {
    key: 'critical_defence_industry_asset', name: 'critical defence industry asset', sector: 'defence-industry',
    definition: 's 5 (definition of critical defence industry asset)', s9: 's 9(1)(dr)', s8e: 's 8E(11)', responsible_entity: 's 12L(22)',
    test: 'An asset that is being, or will be, supplied by an entity to the Defence Department, or the Australian Defence Force, under a contract, and consists of, or enables, a critical defence capability (s 5).',
    threshold: 'Naval shipbuilding precinct Rules (LIN 23/007) 2023 r 4: an asset within the Osborne Naval Shipyard precinct (Lefevre Peninsula, South Australia) used for the primary purposes of naval shipbuilding or sustainment is a critical infrastructure asset under s 9(1)(f).',
    register: { specified: false, basis: NOT_SPECIFIED_REGISTER, note: DECLARATION_REGISTER },
    cirmp: { specified: true, basis: 'Naval shipbuilding precinct Rules (LIN 23/007) 2023 r 5(1)', note: 'only a critical infrastructure asset mentioned in r 4(1) (within the Osborne Naval Shipyard precinct, used for the primary purposes of naval shipbuilding or sustainment); Part 2A applies 12 months after the asset becomes a critical infrastructure asset (r 5(2)). No other instrument specifying critical defence industry assets for Part 2A was found on 2026-12-23.' },
    part2b: { specified: false, basis: NOT_SPECIFIED_2B, note: DECLARATION_2B },
    keywords: ['defence', 'defense', 'defence industry', 'defence contractor', 'defence contract', 'adf', 'australian defence force', 'defence department', 'naval shipbuilding', 'naval shipyard', 'shipyard', 'materiel', 'weapon system', 'weapons', 'military'],
    missing_facts: ['whether the asset is being or will be supplied to the Defence Department or the Australian Defence Force under a contract and consists of, or enables, a critical defence capability (s 5)', 'whether the entity is the entity referred to in paragraph (a) of the definition (s 12L(22))'],
  },
];

/** Asset classes grouped by sector, in s 8E order. */
export function assetClassesForSector(key: SectorKey): AssetClassDef[] {
  return ASSET_CLASSES.filter((a) => a.sector === key);
}

// ------------------------------------------------------------------ input parsing

export type EntityType = 'company' | 'commonwealth_body' | 'state_body' | 'government_business_enterprise' | 'individual' | 'partnership' | 'trust' | 'unincorporated_association';
export type IncidentType = 'ransomware_payment' | 'data_breach' | 'availability' | 'integrity' | 'other';
export type RegimeStatus = 'certain' | 'conditional' | 'does_not_apply';

export const ENTITY_TYPES: EntityType[] = ['company', 'commonwealth_body', 'state_body', 'government_business_enterprise', 'individual', 'partnership', 'trust', 'unincorporated_association'];
export const INCIDENT_TYPES: IncidentType[] = ['ransomware_payment', 'data_breach', 'availability', 'integrity', 'other'];

export const ENTITY_TYPE_LABEL: Record<EntityType, string> = {
  company: 'a company or other business',
  commonwealth_body: 'a Commonwealth body (department, agency or other Commonwealth body)',
  state_body: 'a State or Territory body',
  government_business_enterprise: 'a government business enterprise established by a Commonwealth law',
  individual: 'an individual carrying on a business',
  partnership: 'a partnership',
  trust: 'a trust',
  unincorporated_association: 'an unincorporated association',
};

function cleanToken(s: string): string {
  return s.toLowerCase().replace(/[-_/]+/g, ' ').replace(/\s+/g, ' ').trim();
}

const ENTITY_ALIASES: Record<string, EntityType> = {
  company: 'company', business: 'company', corporation: 'company', corporate: 'company', 'listed company': 'company', 'private company': 'company',
  'pty ltd': 'company', pty: 'company', sme: 'company', smb: 'company', retailer: 'company', 'supermarket retailer': 'company', bank: 'company',
  insurer: 'company', 'port operator': 'company', operator: 'company', startup: 'company', firm: 'company', enterprise: 'company', organisation: 'company', organization: 'company',
  'commonwealth body': 'commonwealth_body', 'commonwealth government': 'commonwealth_body', 'commonwealth department': 'commonwealth_body',
  'federal government': 'commonwealth_body', 'federal government department': 'commonwealth_body', 'federal department': 'commonwealth_body',
  'government department': 'commonwealth_body', 'commonwealth agency': 'commonwealth_body', 'federal agency': 'commonwealth_body',
  'commonwealth entity': 'commonwealth_body', department: 'commonwealth_body', agency: 'commonwealth_body', commonwealth: 'commonwealth_body', federal: 'commonwealth_body',
  'state body': 'state_body', 'state government': 'state_body', 'state government department': 'state_body', 'state department': 'state_body',
  'territory government': 'state_body', 'territory body': 'state_body', 'local government': 'state_body', council: 'state_body', state: 'state_body', territory: 'state_body',
  gbe: 'government_business_enterprise', 'government business enterprise': 'government_business_enterprise', 'commonwealth gbe': 'government_business_enterprise',
  individual: 'individual', sole: 'individual', 'sole trader': 'individual', sole_trader: 'individual',
  partnership: 'partnership', trust: 'trust', 'unincorporated association': 'unincorporated_association', association: 'unincorporated_association',
};

/** Entity type from the input; defaults to "company" and says so. */
export function parseEntityType(raw: unknown): { type: EntityType; stated: boolean } {
  const s = typeof raw === 'string' ? raw : raw == null ? '' : String(raw);
  const key = cleanToken(s);
  if (!key) return { type: 'company', stated: false };
  const hit = ENTITY_ALIASES[key];
  if (hit) return { type: hit, stated: true };
  throw new LiveInputError(`entity_type "${s.slice(0, 40)}" is not recognised; use one of: ${ENTITY_TYPES.join(', ')}`);
}

const INCIDENT_ALIASES: Record<string, IncidentType> = {
  ransomware_payment: 'ransomware_payment', ransomware: 'ransomware_payment', ransom: 'ransomware_payment', 'ransom payment': 'ransomware_payment', 'ransomware payment': 'ransomware_payment',
  data_breach: 'data_breach', 'data breach': 'data_breach', breach: 'data_breach', 'privacy breach': 'data_breach', 'personal data breach': 'data_breach', exfiltration: 'data_breach', 'data leak': 'data_breach',
  availability: 'availability', outage: 'availability', downtime: 'availability', 'availability outage': 'availability', disruption: 'availability', ddos: 'availability',
  integrity: 'integrity', tampering: 'integrity', modification: 'integrity', corruption: 'integrity', 'integrity attack': 'integrity',
  other: 'other', unknown: 'other', unspecified: 'other', none: 'other',
  // The descriptor's own example: a cyber security incident of no named kind. Every SOCI regime that does not turn on
  // ransomware, a data breach, availability or integrity still applies, as with "other".
  cyber_incident: 'other', 'cyber incident': 'other', 'cyber security incident': 'other', 'cybersecurity incident': 'other', 'cyber attack': 'other', cyberattack: 'other',
};

/** Incident type from the input; defaults to "other" and says so. */
export function parseIncidentType(raw: unknown): { type: IncidentType; stated: boolean } {
  const s = typeof raw === 'string' ? raw : raw == null ? '' : String(raw);
  const key = cleanToken(s);
  if (!key) return { type: 'other', stated: false };
  const hit = INCIDENT_ALIASES[key];
  if (hit) return { type: hit, stated: true };
  throw new LiveInputError(`incident_type "${s.slice(0, 40)}" is not recognised; use one of: ${INCIDENT_TYPES.join(', ')}`);
}

/** Annual turnover in Australian dollars from a number or a string such as "$50,000,000" or "50m"; null when not given. */
export function parseTurnoverAud(raw: unknown): number | null {
  if (raw === undefined || raw === null) return null;
  const s = (typeof raw === 'number' ? String(raw) : String(raw)).trim();
  if (!s) return null;
  const m = /^\$?\s*([0-9][0-9,]*(?:\.[0-9]+)?)\s*(m|mil|million|b|bn|billion)?$/i.exec(s);
  if (!m) throw new LiveInputError(`annual_turnover_aud "${s.slice(0, 40)}" is not a number of Australian dollars (e.g. 50000000 or "$50m")`);
  let v = Number(m[1]!.replace(/,/g, ''));
  const suffix = (m[2] ?? '').toLowerCase();
  if (suffix === 'm' || suffix === 'mil' || suffix === 'million') v *= 1_000_000;
  if (suffix === 'b' || suffix === 'bn' || suffix === 'billion') v *= 1_000_000_000;
  if (!Number.isFinite(v) || v < 0) throw new LiveInputError('annual_turnover_aud must be zero or more');
  return v;
}

function parseBool(raw: unknown): boolean | null {
  if (raw === undefined || raw === null || raw === '') return null;
  if (typeof raw === 'boolean') return raw;
  const s = String(raw).trim().toLowerCase();
  if (['yes', 'true', '1', 'y'].includes(s)) return true;
  if (['no', 'false', '0', 'n'].includes(s)) return false;
  throw new LiveInputError(`"${String(raw).slice(0, 20)}" is not a yes/no value`);
}

const str = (v: unknown): string => (typeof v === 'string' ? v : v == null ? '' : String(v));
const first = (input: Record<string, unknown>, ...keys: string[]): string => {
  for (const k of keys) {
    const v = str(input[k]).trim();
    if (v) return v;
  }
  return '';
};

// ------------------------------------------------------------------ keyword matching

/** Lower-case, "&" to "and", punctuation to spaces: "Food & Grocery" -> "food and grocery". */
export function normaliseWords(s: string): string {
  return s.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function variants(kw: string): string[] {
  const k = normaliseWords(kw);
  if (!k) return [];
  const out = [k, `${k}s`];
  if (k.endsWith('y')) out.push(`${k.slice(0, -1)}ies`);
  return out;
}

function matchedKeywords(textNorm: string, keywords: string[]): string[] {
  const padded = ` ${textNorm} `;
  return keywords.filter((kw) => variants(kw).some((v) => padded.includes(` ${v} `)));
}

export interface ClassificationMatch {
  sector_matches: Array<{ sector: SectorDef; matched_terms: string[] }>;
  asset_class_matches: Array<{ asset_class: AssetClassDef; matched_terms: string[]; matched_by: 'asset class keywords' | 'sector name only' }>;
}

/** Which sectors and asset classes the given words point to. Pure function, exported for tests. */
export function matchClassification(words: string): ClassificationMatch {
  const text = normaliseWords(words);
  const sectorMatches: Array<{ sector: SectorDef; matched_terms: string[] }> = [];
  for (const s of SECTORS) {
    const terms = matchedKeywords(text, s.keywords);
    if (terms.length) sectorMatches.push({ sector: s, matched_terms: terms });
  }
  const classMatches: ClassificationMatch['asset_class_matches'] = [];
  for (const c of ASSET_CLASSES) {
    const terms = matchedKeywords(text, c.keywords);
    if (terms.length) classMatches.push({ asset_class: c, matched_terms: terms, matched_by: 'asset class keywords' });
  }
  if (classMatches.length === 0 && sectorMatches.length > 0) {
    for (const sm of sectorMatches) {
      for (const c of assetClassesForSector(sm.sector.key)) {
        classMatches.push({ asset_class: c, matched_terms: sm.matched_terms, matched_by: 'sector name only' });
      }
    }
  }
  // Stable order: s 8D sector order, then s 9 order inside each sector.
  const sectorOrder = new Map(SECTORS.map((s, i) => [s.key, i]));
  classMatches.sort((a, b) => {
    const sa = sectorOrder.get(a.asset_class.sector) ?? 99;
    const sb = sectorOrder.get(b.asset_class.sector) ?? 99;
    if (sa !== sb) return sa - sb;
    return ASSET_CLASSES.indexOf(a.asset_class) - ASSET_CLASSES.indexOf(b.asset_class);
  });
  return { sector_matches: sectorMatches, asset_class_matches: classMatches };
}

// ------------------------------------------------------------------ sociSectors

export interface SectorAssetClassOut {
  key: string; name: string; definition: string; critical_infrastructure_asset: string; deemed_sector_asset: string;
  statutory_test: string; rules_threshold: string | null; responsible_entity: string;
  register_part2: { applies_if_asset_is_ci_asset: boolean; basis: string; note: string | null };
  cirmp_part2a: { applies_if_asset_is_ci_asset: boolean; basis: string; note: string | null };
  incident_reporting_part2b: { applies_if_asset_is_ci_asset: boolean; basis: string; note: string | null };
}

export interface SectorOut {
  key: SectorKey; name: string; paragraph: string; asset_class_count: number; asset_classes: SectorAssetClassOut[]; note: string | null;
}

function sectorOut(s: SectorDef): SectorOut {
  const classes = assetClassesForSector(s.key);
  return {
    key: s.key, name: s.name, paragraph: s.paragraph, asset_class_count: classes.length, note: s.note,
    asset_classes: classes.map((c) => ({
      key: c.key, name: c.name, definition: c.definition, critical_infrastructure_asset: c.s9, deemed_sector_asset: c.s8e,
      statutory_test: c.test, rules_threshold: c.threshold, responsible_entity: c.responsible_entity,
      register_part2: { applies_if_asset_is_ci_asset: c.register.specified, basis: c.register.basis, note: c.register.note },
      cirmp_part2a: { applies_if_asset_is_ci_asset: c.cirmp.specified, basis: c.cirmp.basis, note: c.cirmp.note },
      incident_reporting_part2b: { applies_if_asset_is_ci_asset: c.part2b.specified, basis: c.part2b.basis, note: c.part2b.note },
    })),
  };
}

function findSector(raw: string): SectorDef {
  const q = normaliseWords(raw);
  const direct = SECTORS.find((s) => s.key === raw.trim().toLowerCase() || normaliseWords(s.short) === q || normaliseWords(s.name) === q);
  if (direct) return direct;
  const m = matchClassification(raw);
  const hit = m.sector_matches[0];
  if (hit) return hit.sector;
  const viaAsset = m.asset_class_matches[0];
  if (viaAsset) return SECTORS.find((s) => s.key === viaAsset.asset_class.sector)!;
  throw new LiveNotFoundError(`no critical infrastructure sector in SOCI Act s 8D matches "${raw.slice(0, 40)}"; the sectors are: ${SECTORS.map((s) => s.short).join(', ')}`);
}

export async function sociSectors(input: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  const filter = first(input, 'sector', 'query', 'q', 'name');
  const list = filter ? [findSector(filter)] : SECTORS;
  const sectors = list.map(sectorOut);
  const classCount = sectors.reduce((n, s) => n + s.asset_class_count, 0);
  const names = sectors.map((s) => s.name.replace(/^the /, '').replace(/ sector$/, ''));
  const answer = filter
    ? `SOCI Act 2018 s 8D lists 11 critical infrastructure sectors; "${filter}" is ${list[0]!.name} (${list[0]!.paragraph}), with ${sectors[0]!.asset_class_count} deemed asset class${sectors[0]!.asset_class_count === 1 ? '' : 'es'}${sectors[0]!.note ? ` (${sectors[0]!.note})` : ''}. An asset is a critical infrastructure asset only if it meets the definition in s 9 and the asset-class rules (s 5, 10-12K and the Definitions Rules); ${DISCLAIMER}`
    : `The Security of Critical Infrastructure Act 2018 s 8D lists 11 critical infrastructure sectors: ${names.join('; ')}. Across them, s 8E and s 9 deem ${classCount} asset classes to be critical infrastructure assets, with thresholds in the Definitions Rules and the other instruments read. An asset is a critical infrastructure asset only if it meets the definition in s 9 and the asset-class rules; ${DISCLAIMER}`;
  const brief = filter ? `SOCI s 8D: ${list[0]!.short} (${sectors[0]!.asset_class_count} asset class${sectors[0]!.asset_class_count === 1 ? '' : 'es'})` : 'SOCI Act s 8D: 11 critical infrastructure sectors';
  return {
    answer,
    brief,
    sector_count: sectors.length,
    asset_class_count: classCount,
    sectors,
    legislation: LEGISLATION,
    disclaimer: DISCLAIMER,
    not_legal_advice: true,
    method: `${METHOD} Sectors and deeming provisions are quoted from SOCI Act s 8D, s 8E and s 9; asset-class tests from s 5, s 10-12K and the rules listed in legislation; Part 2, 2A and 2B application from the Application Rules, CIRMP Rules, Telecommunications Rules and Naval shipbuilding precinct Rules.`,
    sources: SOURCES,
    read_at: READ_AT,
  };
}

// ------------------------------------------------------------------ obligations and regime builders

export interface Obligation {
  id: string; regime: string; requirement: string; legal_source: string;
  deadline: string | null; deadline_trigger: string | null; recipient: string | null;
  penalty: string | null; applies_if: string | null; notes: string | null;
}

export interface RegimeResult {
  id: string; name: string; status: RegimeStatus; applies: boolean | null;
  summary: string; basis: string; conditions: string[]; missing_facts: string[];
  obligations: Obligation[]; note: string | null;
}

const RECIPIENT_SECRETARY = 'the Secretary of the Department (Register of Critical Infrastructure Assets)';
const RECIPIENT_ASD = 'ASD (the relevant Commonwealth body for a report under s 30BC(1) or s 30BD(1): the SOCI (Definitions) Rules (LIN 21/039) 2021 r 18 specifies the Department for s 30BF(a) only for the exemption powers in ss 30BC(5) and 30BD(5), and the note to r 18 states that for other provisions of Part 2B the relevant Commonwealth body is ASD)';
const RECIPIENT_RANSOM = 'the designated Commonwealth body: the Department and ASD (Cyber Security Act s 8(b); no rules specifying a Department or body for s 8 were found on the Federal Register on 2026-12-23)';
const RECIPIENT_OAIC = 'the Commissioner (Information Commissioner, Office of the Australian Information Commissioner, OAIC)';
const S9_2A = 'An asset owned by the Commonwealth or by a body corporate established by a law of the Commonwealth (other than a government business enterprise) is not a critical infrastructure asset unless it is declared under s 51 or prescribed by the rules (s 9(2A)).';

const OBL_REGISTER_INITIAL: Obligation = {
  id: 'soci_part2_initial_information', regime: 'soci_register',
  requirement: 'Give the Secretary the operational information for the asset in the approved form.',
  legal_source: 'SOCI Act s 23(2)(a), (3)', deadline: 'by the later of the end of the grace period for the asset and the end of 30 days after the day the entity becomes a reporting entity for the asset',
  deadline_trigger: 'the entity is, or will be, a reporting entity for the asset at the end of the grace period (s 23(1))',
  recipient: RECIPIENT_SECRETARY, penalty: 'civil penalty: 50 penalty units (s 23(2))', applies_if: null, notes: 'The Register is not made public (s 22).',
};
const OBL_REGISTER_EVENT: Obligation = {
  id: 'soci_part2_notifiable_event', regime: 'soci_register',
  requirement: 'Notify the Secretary of a notifiable event and give the information required by s 24(3).',
  legal_source: 'SOCI Act s 24(2), (3); s 26 (meaning of notifiable event)', deadline: 'within 30 days after the event occurs',
  deadline_trigger: 'a notifiable event occurs in relation to the asset: the operational or interest and control information held by the Secretary becomes incorrect or incomplete, an entity becomes a reporting entity, or a reporting entity becomes an entity to which the Act applies (s 26)',
  recipient: RECIPIENT_SECRETARY, penalty: 'civil penalty: 50 penalty units (s 24(2))', applies_if: null, notes: 'A cyber security incident is not itself a notifiable event; it is one only if it has that effect on the information held (s 26(a)).',
};
const OBL_CIRMP_ADOPT: Obligation = {
  id: 'soci_part2a_adopt_cirmp', regime: 'soci_cirmp',
  requirement: 'Adopt and maintain a critical infrastructure risk management program that applies to the entity; the program must identify each hazard where there is a material risk of a relevant impact on each asset, minimise or eliminate that risk so far as reasonably practicable, and mitigate the relevant impact so far as reasonably practicable.',
  legal_source: 'SOCI Act s 30AC; s 30AH(1)', deadline: null, deadline_trigger: null, recipient: null,
  penalty: 'civil penalty: 200 penalty units (s 30AC)', applies_if: null, notes: 'The program must comply with requirements specified in the rules (s 30AH(1)(c)).',
};
const OBL_CIRMP_COMPLY: Obligation = {
  id: 'soci_part2a_comply', regime: 'soci_cirmp', requirement: 'Comply with the critical infrastructure risk management program (as varied).',
  legal_source: 'SOCI Act s 30AD', deadline: null, deadline_trigger: null, recipient: null, penalty: 'civil penalty: 200 penalty units (s 30AD)', applies_if: null, notes: null,
};
const OBL_CIRMP_REVIEW: Obligation = {
  id: 'soci_part2a_review', regime: 'soci_cirmp', requirement: 'Review the critical infrastructure risk management program on a regular basis.',
  legal_source: 'SOCI Act s 30AE', deadline: null, deadline_trigger: null, recipient: null, penalty: 'civil penalty: 200 penalty units (s 30AE)', applies_if: null, notes: null,
};
const OBL_CIRMP_UPDATE: Obligation = {
  id: 'soci_part2a_update', regime: 'soci_cirmp', requirement: 'Take all reasonable steps to ensure the critical infrastructure risk management program is up to date.',
  legal_source: 'SOCI Act s 30AF', deadline: null, deadline_trigger: null, recipient: null, penalty: 'civil penalty: 200 penalty units (s 30AF)', applies_if: null, notes: null,
};
const OBL_CIRMP_ANNUAL: Obligation = {
  id: 'soci_part2a_annual_report', regime: 'soci_cirmp',
  requirement: 'Give the relevant Commonwealth regulator (or the Secretary if there is none) an annual report on the program in the approved form, approved by the board or other governing body, including a statement on whether the program was up to date and, if a hazard had a significant relevant impact on an asset, the matters in s 30AG(2)(d).',
  legal_source: 'SOCI Act s 30AG(2)', deadline: 'within 90 days after the end of the financial year', deadline_trigger: 'the entity was the responsible entity for an asset and had a critical infrastructure risk management program during the financial year',
  recipient: 'the relevant Commonwealth regulator, or the Secretary if there is none (s 30AG(2)(a)-(b))', penalty: 'civil penalty: 150 penalty units (s 30AG(2))', applies_if: null, notes: 'The report is not admissible in evidence against the entity in civil proceedings relating to a contravention of a civil penalty provision of the Act (s 30AG(3)).',
};

function soc30bc(appliesIf: string): Obligation {
  return {
    id: 'soci_part2b_12_hour_report', regime: 'soci_incident_reporting',
    requirement: 'Give the relevant Commonwealth body a report about the incident, in writing in the approved form or orally (if oral, a written record in the approved form must follow).',
    legal_source: 'SOCI Act s 30BC(1), (2), (3)', deadline: 'as soon as practicable, and in any event within 12 hours, after the entity becomes aware',
    deadline_trigger: 'becoming aware that a cyber security incident has occurred or is occurring and has had, or is having, a significant impact (whether direct or indirect) on the availability of the asset (s 30BC(1)(b))',
    recipient: RECIPIENT_ASD, penalty: 'civil penalty: 50 penalty units (s 30BC(1)); a further 50 penalty units for failing to give the written record (s 30BC(3))',
    applies_if: appliesIf, notes: 'If the report is given orally, the written record in the approved form must be given to the body within 84 hours after the oral report (s 30BC(3)(b)). Section 30BEA defines a significant impact on availability: the asset is used in connection with the provision of essential goods or services and the incident has materially disrupted the availability of those essential goods or services, or circumstances specified in the rules exist.',
  };
}
function soc30bd(appliesIf: string): Obligation {
  return {
    id: 'soci_part2b_72_hour_report', regime: 'soci_incident_reporting',
    requirement: 'Give the relevant Commonwealth body a report about the incident, in writing in the approved form or orally (if oral, a written record in the approved form must follow).',
    legal_source: 'SOCI Act s 30BD(1), (2), (3); s 8G(2) (relevant impact)', deadline: 'as soon as practicable, and in any event within 72 hours, after the entity becomes aware',
    deadline_trigger: 'becoming aware that a cyber security incident has occurred, is occurring or is imminent and has had, is having, or is likely to have, a relevant impact on the asset — an impact on availability, integrity, reliability or the confidentiality of information about the asset, information stored in the asset, or computer data (s 30BD(1)(b); s 8G(2))',
    recipient: RECIPIENT_ASD, penalty: 'civil penalty: 50 penalty units (s 30BD(1)); a further 50 penalty units for failing to give the written record (s 30BD(3))',
    applies_if: appliesIf, notes: 'If the report is given orally, the written record in the approved form must be given to the body within 48 hours after the oral report (s 30BD(3)(b)).',
  };
}
const OBL_RANSOM_REPORT: Obligation = {
  id: 'csa_part3_ransomware_payment_report', regime: 'ransomware_payment_reporting',
  requirement: 'Give the designated Commonwealth body a ransomware payment report containing the matters in s 27(2) that the entity knows or can find out by reasonable search or enquiry (contact and business details, the cyber security incident and its impact, the demand, the payment, and communications with the extorting entity), in the approved form and manner (s 27(4); Rules r 7).',
  legal_source: 'Cyber Security Act 2024 s 27(1), (2), (4); Cyber Security (Ransomware Payment Reporting) Rules 2025 r 7',
  deadline: 'within 72 hours', deadline_trigger: 'after making the ransomware payment or becoming aware that the ransomware payment has been made (whichever is applicable) (s 27(1))',
  recipient: RECIPIENT_RANSOM, penalty: 'civil penalty: 60 penalty units (s 27(5))', applies_if: null,
  notes: 'Part 3 commenced 29 May 2025 (s 2, table item 3). Information in a ransomware payment report is not admissible in evidence against the reporting business entity in the proceedings listed in s 32; protection from liability for acts done in good faith in compliance with s 27 (s 28).',
};
const OBL_NDB_ASSESS: Obligation = {
  id: 'privacy_ndb_assessment_30_days', regime: 'notifiable_data_breach',
  requirement: 'Carry out a reasonable and expeditious assessment of whether there are reasonable grounds to believe that the relevant circumstances amount to an eligible data breach of the entity.',
  legal_source: 'Privacy Act 1988 s 26WH(2)', deadline: 'within 30 days (take all reasonable steps to ensure the assessment is completed within 30 days)',
  deadline_trigger: 'after the entity becomes aware of reasonable grounds to suspect that there may have been an eligible data breach of the entity (s 26WH(1)(a))',
  recipient: null, penalty: 'a contravention is taken to be an interference with the privacy of an individual (s 13(4A))', applies_if: 'the entity is aware of reasonable grounds to suspect an eligible data breach but is not yet aware of reasonable grounds to believe one has happened (s 26WH(1))',
  notes: 'Not required where the entity is already aware of reasonable grounds to believe an eligible data breach happened (s 26WH(1)(b)); s 26WJ deals with breaches that are also breaches of other entities.',
};
const OBL_NDB_STATEMENT: Obligation = {
  id: 'privacy_ndb_statement_to_commissioner', regime: 'notifiable_data_breach',
  requirement: 'Prepare a statement complying with s 26WK(3) (identity and contact details of the entity, a description of the eligible data breach, the kinds of information concerned, and recommended steps for individuals) and give a copy to the Commissioner.',
  legal_source: 'Privacy Act 1988 s 26WK(2), (3)', deadline: 'as soon as practicable', deadline_trigger: 'after the entity becomes aware that there are reasonable grounds to believe that there has been an eligible data breach of the entity (s 26WK(1))',
  recipient: RECIPIENT_OAIC, penalty: 'a contravention is taken to be an interference with the privacy of an individual (s 13(4A))', applies_if: null, notes: null,
};
const OBL_NDB_NOTIFY: Obligation = {
  id: 'privacy_ndb_notify_individuals', regime: 'notifiable_data_breach',
  requirement: "Notify the contents of the statement to each individual to whom the relevant information relates (or each individual at risk), or, if neither is practicable, publish a copy of the statement on the entity's website and take reasonable steps to publicise its contents.",
  legal_source: 'Privacy Act 1988 s 26WL(2), (3)', deadline: 'as soon as practicable', deadline_trigger: 'after the completion of the preparation of the statement (s 26WL(3))',
  recipient: 'the affected individuals (or the entity\'s website if individual notification is not practicable) (s 26WL(2))', penalty: 'a contravention is taken to be an interference with the privacy of an individual (s 13(4A))', applies_if: null,
  notes: 'Not required where s 26WN (enforcement related activities) or s 26WP (inconsistency with a secrecy provision) applies.',
};

function unique(xs: string[]): string[] {
  return [...new Set(xs)];
}

function candidateMissingFacts(cands: Array<{ asset_class: AssetClassDef }>): string[] {
  return unique(cands.flatMap((c) => c.asset_class.missing_facts.map((m) => `${c.asset_class.name}: ${m}`)));
}

export interface Candidate {
  asset_class: AssetClassDef; matched_terms: string[]; matched_by: 'asset class keywords' | 'sector name only';
}

function buildRegister(cands: Candidate[], wordsGiven: boolean, entityType: EntityType): RegimeResult {
  const base = { id: 'soci_register', name: 'Security of Critical Infrastructure Act 2018 Part 2 — Register of Critical Infrastructure Assets' };
  const specified = cands.filter((c) => c.asset_class.register.specified);
  const notSpecified = cands.filter((c) => !c.asset_class.register.specified);
  if (cands.length === 0 && !wordsGiven) {
    return { ...base, status: 'conditional', applies: null,
      summary: 'Part 2 (Register of Critical Infrastructure Assets): may apply if the entity is the responsible entity for a critical infrastructure asset to which Part 2 applies; no sector or asset description was given to test that.',
      basis: 'no sector or asset description was given; Part 2 applies only to a critical infrastructure asset specified in the Application Rules r 4(1), declared under s 51 or a critical infrastructure asset immediately before s 18A commenced (s 18A)',
      conditions: ['the asset is a critical infrastructure asset to which Part 2 applies (s 18A)'], missing_facts: ['sector or asset description', 'whether the entity is the responsible entity for a critical infrastructure asset to which Part 2 applies'],
      obligations: [OBL_REGISTER_INITIAL, OBL_REGISTER_EVENT], note: null };
  }
  if (cands.length === 0) {
    return { ...base, status: 'does_not_apply', applies: false,
      summary: 'Part 2 (Register of Critical Infrastructure Assets): does not apply on the stated facts — no critical infrastructure asset class in s 9(1) matched the words given.',
      basis: 'no critical infrastructure asset class in s 9(1) matched the words given', conditions: [], missing_facts: [], obligations: [], note: DECLARATION_REGISTER };
  }
  const conditions: string[] = [];
  const notes: string[] = [];
  if (entityType === 'commonwealth_body') notes.push(S9_2A);
  if (specified.length > 0) {
    for (const c of specified) conditions.push(`${c.asset_class.name}: specified in ${c.asset_class.register.basis}${c.asset_class.register.note ? ` — ${c.asset_class.register.note}` : ''}`);
    if (notSpecified.length > 0) notes.push(`Not specified in Application Rules r 4(1) for: ${notSpecified.map((c) => c.asset_class.name).join('; ')}.`);
    return { ...base, status: 'conditional', applies: null,
      summary: `Part 2 (Register of Critical Infrastructure Assets): may apply if the asset is a critical infrastructure asset to which Part 2 applies — the responsible entity must give the Secretary the operational information for the asset in the approved form by the later of the end of the grace period and 30 days after becoming a reporting entity (s 23(3)), and notify notifiable events within 30 days (s 24(2)(b)); the Register is not public (s 22).`,
      basis: 'Part 2 applies to an asset specified in the Application Rules r 4(1), declared under s 51 with a determination that Part 2 applies, or a critical infrastructure asset immediately before s 18A commenced (s 18A(1))',
      conditions, missing_facts: unique([...candidateMissingFacts(specified), 'whether the entity is the responsible entity for the asset (s 12L)']),
      obligations: [OBL_REGISTER_INITIAL, OBL_REGISTER_EVENT], note: notes.length ? notes.join(' ') : null };
  }
  return { ...base, status: 'does_not_apply', applies: false,
    summary: `Part 2 (Register of Critical Infrastructure Assets): does not apply to the matched asset class${cands.length === 1 ? '' : 'es'} (${cands.map((c) => c.asset_class.name).join('; ')}) under the Application Rules r 4(1) as it stands — Part 2 is not specified for ${cands.length === 1 ? 'it' : 'them'} there, and would apply only if the asset was a critical infrastructure asset immediately before s 18A commenced (s 18A(1)(c)) or is declared under s 51 (s 18A(1)(b)).`,
    basis: cands.map((c) => `${c.asset_class.name}: ${c.asset_class.register.basis}`).join('; '), conditions: [], missing_facts: [],
    obligations: [], note: [DECLARATION_REGISTER, ...notes].join(' ') };
}

function buildCirmp(cands: Candidate[], wordsGiven: boolean, entityType: EntityType): RegimeResult {
  const base = { id: 'soci_cirmp', name: 'Security of Critical Infrastructure Act 2018 Part 2A — critical infrastructure risk management program' };
  const specified = cands.filter((c) => c.asset_class.cirmp.specified);
  const notSpecified = cands.filter((c) => !c.asset_class.cirmp.specified);
  const obligations = [OBL_CIRMP_ADOPT, OBL_CIRMP_COMPLY, OBL_CIRMP_REVIEW, OBL_CIRMP_UPDATE, OBL_CIRMP_ANNUAL];
  if (cands.length === 0 && !wordsGiven) {
    return { ...base, status: 'conditional', applies: null,
      summary: 'Part 2A (critical infrastructure risk management program): may apply if the entity is the responsible entity for a critical infrastructure asset to which Part 2A applies; no sector or asset description was given to test that.',
      basis: 'no sector or asset description was given; Part 2A applies only to a critical infrastructure asset specified in the rules or declared under s 51 with a determination that Part 2A applies (s 30AB)',
      conditions: ['the asset is a critical infrastructure asset to which Part 2A applies (s 30AB)'], missing_facts: ['sector or asset description', 'whether the entity is the responsible entity for a critical infrastructure asset to which Part 2A applies'],
      obligations, note: null };
  }
  if (cands.length === 0) {
    return { ...base, status: 'does_not_apply', applies: false,
      summary: 'Part 2A (critical infrastructure risk management program): does not apply on the stated facts — no critical infrastructure asset class in s 9(1) matched the words given.',
      basis: 'no critical infrastructure asset class in s 9(1) matched the words given', conditions: [], missing_facts: [], obligations: [], note: DECLARATION_CIRMP };
  }
  const notes: string[] = [];
  if (entityType === 'commonwealth_body') notes.push(S9_2A);
  if (specified.length > 0) {
    const conditions = specified.map((c) => `${c.asset_class.name}: specified in ${c.asset_class.cirmp.basis}${c.asset_class.cirmp.note ? ` — ${c.asset_class.cirmp.note}` : ''}`);
    if (notSpecified.length > 0) notes.push(`Not specified for Part 2A: ${notSpecified.map((c) => c.asset_class.name).join('; ')}.`);
    return { ...base, status: 'conditional', applies: null,
      summary: 'Part 2A (critical infrastructure risk management program): may apply if the asset is a critical infrastructure asset to which Part 2A applies — the responsible entity must adopt and maintain a critical infrastructure risk management program, comply with it, review it, keep it up to date, and give an annual report within 90 days after the end of the financial year (s 30AC-30AG; civil penalties of 150-200 penalty units).',
      basis: 'Part 2A applies to an asset specified in the rules (CIRMP Rules r 4(1), the Telecommunications Rules r 7(1), the Naval shipbuilding precinct Rules r 5(1), or another instrument) or declared under s 51 with a determination that Part 2A applies (s 30AB(1))',
      conditions, missing_facts: unique([...candidateMissingFacts(specified), 'whether the entity is the responsible entity for the asset (s 12L)']),
      obligations, note: notes.length ? notes.join(' ') : null };
  }
  return { ...base, status: 'does_not_apply', applies: false,
    summary: `Part 2A (critical infrastructure risk management program): does not apply to the matched asset class${cands.length === 1 ? '' : 'es'} (${cands.map((c) => c.asset_class.name).join('; ')}) — Part 2A is not specified for ${cands.length === 1 ? 'it' : 'them'} in the rules found.`,
    basis: cands.map((c) => `${c.asset_class.name}: ${c.asset_class.cirmp.basis}`).join('; '), conditions: [], missing_facts: [],
    obligations: [], note: [DECLARATION_CIRMP, ...notes].join(' ') };
}

function buildIncidentReporting(cands: Candidate[], wordsGiven: boolean, entityType: EntityType, incidentType: IncidentType): RegimeResult {
  const base = { id: 'soci_incident_reporting', name: 'Security of Critical Infrastructure Act 2018 Part 2B — mandatory cyber incident reporting' };
  const specified = cands.filter((c) => c.asset_class.part2b.specified);
  const notSpecified = cands.filter((c) => !c.asset_class.part2b.specified);
  const appliesIf12 = incidentType === 'availability'
    ? 'the incident has had, or is having, a significant impact (whether direct or indirect) on the availability of the asset; the input states an availability incident but not whether the impact is significant'
    : `only if the incident has had, or is having, a significant impact (whether direct or indirect) on the availability of the asset (not indicated by incident_type=${incidentType})`;
  const appliesIf72 = incidentType === 'availability'
    ? 'the incident has had, is having, or is likely to have, a relevant impact on the asset (s 8G(2)); a significant availability impact is a relevant impact, and so is a lesser availability impact'
    : incidentType === 'integrity'
      ? 'the incident has had, is having, or is likely to have, a relevant impact on the asset — an integrity impact is a relevant impact (s 8G(2)(b))'
      : incidentType === 'data_breach'
        ? 'the incident has had, is having, or is likely to have, a relevant impact on the asset — a confidentiality impact on information about the asset, information stored in the asset, or computer data is a relevant impact (s 8G(2)(d))'
        : `the incident has had, is having, or is likely to have, a relevant impact on the asset (not stated by incident_type=${incidentType})`;
  const obligations = [soc30bc(appliesIf12), soc30bd(appliesIf72)];
  const summaryLead = 'Part 2B (mandatory cyber incident reporting): ';
  if (cands.length === 0 && !wordsGiven) {
    return { ...base, status: 'conditional', applies: null,
      summary: `${summaryLead}may apply if the entity is the responsible entity for a critical infrastructure asset to which Part 2B applies — report to ASD within 12 hours after becoming aware of a significant impact on the availability of the asset (s 30BC) or within 72 hours after becoming aware of any other relevant impact (s 30BD); no sector or asset description was given to test that.`,
      basis: 'no sector or asset description was given; Part 2B applies only to a critical infrastructure asset specified in the Application Rules r 5(1) or declared under s 51 with a determination that Part 2B applies (s 30BB)',
      conditions: ['the asset is a critical infrastructure asset to which Part 2B applies (s 30BB)'], missing_facts: ['sector or asset description', 'whether the entity is the responsible entity for a critical infrastructure asset to which Part 2B applies'],
      obligations, note: null };
  }
  if (cands.length === 0) {
    return { ...base, status: 'does_not_apply', applies: false,
      summary: `${summaryLead}does not apply on the stated facts — no critical infrastructure asset class in s 9(1) matched the words given.`,
      basis: 'no critical infrastructure asset class in s 9(1) matched the words given', conditions: [], missing_facts: [], obligations: [], note: DECLARATION_2B };
  }
  const notes: string[] = [];
  if (entityType === 'commonwealth_body') notes.push(S9_2A);
  if (specified.length === 0) {
    return { ...base, status: 'does_not_apply', applies: false,
      summary: `${summaryLead}does not apply to the matched asset class${cands.length === 1 ? '' : 'es'} (${cands.map((c) => c.asset_class.name).join('; ')}) — Part 2B is not specified for ${cands.length === 1 ? 'it' : 'them'} in the Application Rules r 5(1).`,
      basis: cands.map((c) => `${c.asset_class.name}: ${c.asset_class.part2b.basis}`).join('; '), conditions: [], missing_facts: [], obligations: [],
      note: [DECLARATION_2B, ...notes].join(' ') };
  }
  const conditions = specified.map((c) => `${c.asset_class.name}: specified in ${c.asset_class.part2b.basis}${c.asset_class.part2b.note ? ` — ${c.asset_class.part2b.note}` : ''}`);
  if (notSpecified.length > 0) notes.push(`Not specified for Part 2B: ${notSpecified.map((c) => c.asset_class.name).join('; ')}.`);
  const how = incidentType === 'availability'
    ? 'report to ASD as soon as practicable and within 12 hours after becoming aware of a significant impact on the availability of the asset (s 30BC), or within 72 hours after becoming aware of any other relevant impact (s 30BD)'
    : incidentType === 'integrity'
      ? 'report to ASD as soon as practicable and within 72 hours after becoming aware of a relevant impact on the asset (s 30BD; an integrity impact is a relevant impact); 12 hours applies only for a significant impact on availability (s 30BC)'
      : incidentType === 'data_breach'
        ? 'report to ASD as soon as practicable and within 72 hours after becoming aware of a relevant impact on the asset, which includes a confidentiality impact on information about the asset or information stored in it (s 30BD; s 8G(2)(d)); 12 hours applies only for a significant impact on availability (s 30BC)'
        : 'report to ASD within 12 hours after becoming aware of a significant impact on availability (s 30BC) or within 72 hours after becoming aware of any other relevant impact (s 30BD), depending on the incident\'s impact on the asset';
  return { ...base, status: 'conditional', applies: null,
    summary: `${summaryLead}may apply if the asset is a critical infrastructure asset to which Part 2B applies and the entity is its responsible entity — ${how}; the recipient is ASD (the note to Definitions Rules r 18; s 30BF).`,
    basis: 'Part 2B applies to an asset specified in the Application Rules r 5(1) or declared under s 51 with a determination that Part 2B applies (s 30BB(1)); the responsible entity for the asset is the entity liable (s 30BC(1)(a), 30BD(1)(a))',
    conditions, missing_facts: unique([...candidateMissingFacts(specified), 'whether the entity is the responsible entity for the asset (s 12L)']),
    obligations, note: notes.length ? notes.join(' ') : null };
}

function buildRansomware(cands: Candidate[], wordsGiven: boolean, entityType: EntityType, incidentType: IncidentType, turnover: number | null, carryingOn: { value: boolean; stated: boolean }): RegimeResult {
  const base = { id: 'ransomware_payment_reporting', name: 'Cyber Security Act 2024 Part 3 — ransomware payment reporting' };
  const notNow = `${base.name.split(' — ')[0]} does not apply on the stated facts: incident_type=${incidentType} states no ransomware payment; Part 3 applies only if a ransomware payment is made, or the entity becomes aware that another entity provided one on its behalf (s 26(1)(e)).`;
  if (incidentType !== 'ransomware_payment') {
    return { ...base, status: 'does_not_apply', applies: false, summary: notNow,
      basis: 's 26(1)(e): the Part applies only where the entity provides, or is aware another entity has provided on its behalf, a ransomware payment to the extorting entity', conditions: [], missing_facts: [], obligations: [],
      note: 'If a ransomware payment is made or becomes known, re-run with incident_type=ransomware_payment.' };
  }
  const p2b = cands.filter((c) => c.asset_class.part2b.specified);
  const nonP2b = cands.filter((c) => !c.asset_class.part2b.specified);
  const exceeds = turnover !== null && turnover > 3_000_000;
  const isGov = entityType === 'commonwealth_body' || entityType === 'state_body' || entityType === 'government_business_enterprise';
  // A GBE established by a Commonwealth law is usually a "Commonwealth body" under Cyber Security Act s 8 (a body established for a public purpose by a Commonwealth law and not an authority of the Crown), so it is treated as excluded from the turnover limb.
  const govKind = entityType === 'government_business_enterprise'
    ? 'a government business enterprise established by a Commonwealth law (a body established for a public purpose by a Commonwealth law and not an authority of the Crown is a Commonwealth body: Cyber Security Act s 8)'
    : 'a Commonwealth body or State body';
  const obligations = [OBL_RANSOM_REPORT];
  const thresholdText = 'the turnover threshold is $3 million (Cyber Security (Ransomware Payment Reporting) Rules 2025 r 6(1); a business carried on for part of the previous financial year uses the formula in r 6(2))';
  const limbA = 's 26(2)(a): carrying on a business in Australia with annual turnover for the previous financial year exceeding $3 million, and not a Commonwealth body or State body, and not a responsible entity for a critical infrastructure asset';
  const limbB = 's 26(2)(b): a responsible entity for a critical infrastructure asset to which Part 2B of the SOCI Act applies';
  const carryNote = carryingOn.stated ? '' : ' (the input does not say whether the entity carries on a business in Australia; entity_type is taken to mean that it does)';
  const p2bMissing = p2b.length ? candidateMissingFacts(p2b) : [];

  if (isGov) {
    if (p2b.length > 0) {
      return { ...base, status: 'conditional', applies: null,
        summary: `Part 3 (ransomware payment reporting): may apply — ${govKind} is excluded from the turnover limb (s 26(2)(a)(ii)) and is a reporting business entity only as a responsible entity for a critical infrastructure asset to which Part 2B applies (s 26(2)(b)); if so, report the payment to the Department and ASD within 72 hours (s 27(1)).`,
        basis: `${govKind} is excluded from the turnover limb (s 26(2)(a)(ii)); the matched asset class may bring the entity within s 26(2)(b)`,
        conditions: p2b.map((c) => `${c.asset_class.name}: Part 2B applies under ${c.asset_class.part2b.basis}${c.asset_class.part2b.note ? ` — ${c.asset_class.part2b.note}` : ''}`),
        missing_facts: unique([...p2bMissing, 'whether the entity is the responsible entity for the asset (s 12L)']), obligations, note: null };
    }
    if (cands.length === 0 && !wordsGiven) {
      return { ...base, status: 'conditional', applies: null,
        summary: `Part 3 (ransomware payment reporting): may apply — ${govKind} is excluded from the turnover limb (s 26(2)(a)(ii)) and is a reporting business entity only as a responsible entity for a critical infrastructure asset to which Part 2B applies (s 26(2)(b)); no sector or asset description was given to test that.`,
        basis: 's 26(2)(a)(ii) excludes Commonwealth bodies and State bodies from the turnover limb; s 26(2)(b) captures a responsible entity for a Part 2B asset',
        conditions: ['the entity is the responsible entity for a critical infrastructure asset to which Part 2B applies (s 26(2)(b))'],
        missing_facts: ['sector or asset description', 'whether the entity is the responsible entity for a critical infrastructure asset to which Part 2B applies'], obligations, note: null };
    }
    return { ...base, status: 'does_not_apply', applies: false,
      summary: `Part 3 (ransomware payment reporting): does not apply on the stated facts — ${govKind} is excluded from the turnover limb (s 26(2)(a)(ii)), and no critical infrastructure asset to which Part 2B applies was matched for the responsible entity limb (s 26(2)(b)).`,
      basis: 's 26(2)(a)(ii) and s 26(2)(b)', conditions: [], missing_facts: [], obligations: [], note: 'A Commonwealth body can be the responsible entity for an asset it manages (for example s 12L(18)(a) for a critical freight infrastructure asset); describe the asset to test s 26(2)(b).' };
  }

  if (!carryingOn.value) {
    if (p2b.length > 0) {
      return { ...base, status: 'conditional', applies: null,
        summary: 'Part 3 (ransomware payment reporting): may apply — the entity is stated not to be carrying on a business in Australia, so the turnover limb (s 26(2)(a)) is not met; it is a reporting business entity only if it is the responsible entity for a critical infrastructure asset to which Part 2B applies (s 26(2)(b)).',
        basis: 's 26(2)(a)(i) requires carrying on a business in Australia; s 26(2)(b) has no such requirement',
        conditions: ['the entity is the responsible entity for a critical infrastructure asset to which Part 2B applies (s 26(2)(b))'],
        missing_facts: unique([...p2bMissing, 'whether the entity is the responsible entity for the asset (s 12L)']), obligations, note: null };
    }
    return { ...base, status: 'does_not_apply', applies: false,
      summary: 'Part 3 (ransomware payment reporting): does not apply on the stated facts — the entity is stated not to be carrying on a business in Australia (s 26(2)(a)(i)) and no critical infrastructure asset to which Part 2B applies was matched (s 26(2)(b)).',
      basis: 's 26(2)(a)(i) and s 26(2)(b)', conditions: [], missing_facts: [], obligations: [], note: null };
  }

  if (cands.length === 0 && !wordsGiven) {
    return { ...base, status: 'conditional', applies: null,
      summary: 'Part 3 (ransomware payment reporting): may apply — no sector or asset description was given, so whether the entity is the responsible entity for a critical infrastructure asset to which Part 2B applies (s 26(2)(b)) is unknown, and the turnover limb (s 26(2)(a)) depends on the turnover for the previous financial year.',
      basis: `${limbA}; or ${limbB}`,
      conditions: [limbA, limbB],
      missing_facts: unique(['sector or asset description', 'whether the entity is the responsible entity for a critical infrastructure asset to which Part 2B applies', ...(turnover === null ? ['annual turnover for the previous financial year (whether it exceeds $3 million)'] : [])]),
      obligations, note: null };
  }

  if (p2b.length > 0 && nonP2b.length === 0) {
    if (exceeds) {
      return { ...base, status: 'certain', applies: true,
        summary: `Part 3 (ransomware payment reporting): applies — the entity is a reporting business entity and must report the payment to the Department and ASD within 72 hours of making it or becoming aware it was made (s 27(1)); ${thresholdText}.`,
        basis: `turnover above $3 million satisfies the turnover limb (s 26(2)(a)) unless the entity is a responsible entity for a critical infrastructure asset; if it is, the matched asset class (${p2b.map((c) => c.asset_class.name).join('; ')}) is one to which Part 2B applies, so s 26(2)(b) is satisfied${carryNote}`,
        conditions: [`${limbA}; or ${limbB}`],
        missing_facts: unique(p2bMissing), obligations, note: null };
    }
    if (turnover === null) {
      return { ...base, status: 'conditional', applies: null,
        summary: 'Part 3 (ransomware payment reporting): may apply — the matched asset class is one to which Part 2B applies, so the entity is a reporting business entity if it is the responsible entity for that asset (s 26(2)(b), no turnover test); otherwise it is one only if its turnover for the previous financial year exceeds $3 million (s 26(2)(a)), which was not stated.',
        basis: `${limbA}; or ${limbB}`, conditions: [`${limbA}; or ${limbB}`],
        missing_facts: unique(['annual turnover for the previous financial year (whether it exceeds $3 million)', ...p2bMissing, 'whether the entity is the responsible entity for the asset (s 12L)']), obligations, note: null };
    }
    return { ...base, status: 'conditional', applies: null,
      summary: `Part 3 (ransomware payment reporting): may apply — the stated turnover (AUD ${formatAud(turnover)}) does not exceed $3 million, so the turnover limb (s 26(2)(a)) is not met; the entity is a reporting business entity only if it is the responsible entity for a critical infrastructure asset to which Part 2B applies (s 26(2)(b), which has no turnover test).`,
      basis: `${limbB} (the turnover limb s 26(2)(a)(i) requires turnover above $3 million)`,
      conditions: ['the entity is the responsible entity for a critical infrastructure asset to which Part 2B applies (s 26(2)(b))'],
      missing_facts: unique([...p2bMissing, 'whether the entity is the responsible entity for the asset (s 12L)']), obligations, note: null };
  }

  if (p2b.length > 0 && nonP2b.length > 0) {
    return { ...base, status: 'conditional', applies: null,
      summary: `Part 3 (ransomware payment reporting): may apply — the words given match both asset classes to which Part 2B applies (${p2b.map((c) => c.asset_class.name).join('; ')}) and ones to which it does not (${nonP2b.map((c) => c.asset_class.name).join('; ')}); the entity is a reporting business entity if it is not a responsible entity for a critical infrastructure asset and its turnover exceeds $3 million (s 26(2)(a)), or if it is the responsible entity for a Part 2B asset (s 26(2)(b)).`,
      basis: `${limbA}; or ${limbB}`, conditions: [limbA, limbB],
      missing_facts: unique(['which asset class applies', 'whether the entity is the responsible entity for a Part 2B asset (s 12L)', ...(turnover === null ? ['annual turnover for the previous financial year (whether it exceeds $3 million)'] : [])]),
      obligations, note: null };
  }

  // No asset class matched the words given: no critical infrastructure asset was identified.
  if (cands.length === 0) {
    if (exceeds) {
      return { ...base, status: 'certain', applies: true,
        summary: `Part 3 (ransomware payment reporting): applies — the entity is a reporting business entity and must report the payment to the Department and ASD within 72 hours of making it or becoming aware it was made (s 27(1)); ${thresholdText}.`,
        basis: `annual turnover above $3 million and no critical infrastructure asset class in s 9(1) matched the words given, so the turnover limb (s 26(2)(a)) is met${carryNote}`,
        conditions: [limbA], missing_facts: [], obligations,
        note: 'This assumes the words given describe the entity\'s relevant business; if the entity is in fact the responsible entity for a critical infrastructure asset outside Part 2B it would fall outside both limbs (s 26(2)(a)(iii), (b)).' };
    }
    if (turnover === null) {
      return { ...base, status: 'conditional', applies: null,
        summary: 'Part 3 (ransomware payment reporting): may apply — no critical infrastructure asset class in s 9(1) matched the words given, so whether the entity is a reporting business entity turns on whether its annual turnover for the previous financial year exceeds $3 million (s 26(2)(a)), which was not stated.',
        basis: limbA, conditions: [limbA], missing_facts: ['annual turnover for the previous financial year (whether it exceeds $3 million)'], obligations, note: null };
    }
    return { ...base, status: 'does_not_apply', applies: false,
      summary: `Part 3 (ransomware payment reporting): does not apply on the stated facts — the stated turnover (AUD ${formatAud(turnover)}) does not exceed $3 million (s 26(2)(a)(i)) and no critical infrastructure asset to which Part 2B applies was matched (s 26(2)(b)).`,
      basis: 's 26(2)(a)(i) (turnover threshold $3 million, Rules r 6(1)) and s 26(2)(b)', conditions: [], missing_facts: [], obligations: [], note: null };
  }

  // Candidates exist but none is a Part 2B asset (for example a critical defence industry asset).
  const names = cands.map((c) => c.asset_class.name).join('; ');
  if (exceeds) {
    return { ...base, status: 'conditional', applies: null,
      summary: `Part 3 (ransomware payment reporting): may apply — the stated turnover exceeds $3 million, so the entity is a reporting business entity under s 26(2)(a) unless it is the responsible entity for a critical infrastructure asset (s 26(2)(a)(iii)); the matched asset class (${names}) is not one to which Part 2B applies, so if the entity is its responsible entity neither limb is met.`,
      basis: `${limbA} (s 26(2)(a)(iii) excludes an entity that is a responsible entity for a critical infrastructure asset); ${limbB} (the matched asset class is not a Part 2B asset)`,
      conditions: ['the entity is not the responsible entity for a critical infrastructure asset, or is the responsible entity for a different critical infrastructure asset to which Part 2B applies'],
      missing_facts: unique([...candidateMissingFacts(nonP2b), 'whether the entity is the responsible entity for the matched asset (s 12L)']), obligations, note: null };
  }
  if (turnover === null) {
    return { ...base, status: 'conditional', applies: null,
      summary: `Part 3 (ransomware payment reporting): may apply — the matched asset class (${names}) is not one to which Part 2B applies; the entity is a reporting business entity only if it is the responsible entity for a different critical infrastructure asset to which Part 2B applies (s 26(2)(b)) or its turnover for the previous financial year exceeds $3 million (s 26(2)(a)), which was not stated.`,
      basis: `${limbA}; or ${limbB}`, conditions: [limbA, limbB],
      missing_facts: unique(['annual turnover for the previous financial year (whether it exceeds $3 million)', 'whether the entity is the responsible entity for a critical infrastructure asset to which Part 2B applies']), obligations, note: null };
  }
  return { ...base, status: 'does_not_apply', applies: false,
    summary: `Part 3 (ransomware payment reporting): does not apply on the stated facts — turnover does not exceed $3 million (s 26(2)(a)(i)) and the matched asset class (${names}) is not one to which Part 2B applies (s 26(2)(b)).`,
    basis: 's 26(2)(a)(i) (turnover threshold $3 million, Rules r 6(1)) and s 26(2)(b)', conditions: [], missing_facts: [], obligations: [],
    note: 'If the entity is also the responsible entity for a different critical infrastructure asset to which Part 2B applies, it is a reporting business entity under s 26(2)(b).' };
}

function buildNdb(cands: Candidate[], wordsGiven: boolean, entityType: EntityType, incidentType: IncidentType, turnover: number | null): RegimeResult {
  const base = { id: 'notifiable_data_breach', name: 'Privacy Act 1988 Part IIIC — notifiable data breaches scheme' };
  if (entityType === 'state_body') {
    return { ...base, status: 'does_not_apply', applies: false,
      summary: 'Part IIIC (notifiable data breaches): does not apply — a State or Territory body is not an APP entity: "agency" covers Commonwealth bodies only (s 6(1)) and a State or Territory authority is excluded from "organisation" (s 6C(1)); State and Territory privacy laws are not covered by this table.',
      basis: 'Privacy Act s 6(1) (agency, APP entity) and s 6C(1) (organisation excludes a State or Territory authority)', conditions: [], missing_facts: [], obligations: [],
      note: 'State and Territory privacy legislation may impose separate breach notification duties; it is not encoded here.' };
  }
  const fits = incidentType === 'data_breach' || incidentType === 'ransomware_payment';
  if (!fits) {
    return { ...base, status: 'does_not_apply', applies: false,
      summary: `Part IIIC (notifiable data breaches): does not apply on the stated incident type (${incidentType}) — an eligible data breach requires unauthorised access to, unauthorised disclosure of, or loss of, personal information that a reasonable person would conclude is likely to result in serious harm (s 26WE(2)).`,
      basis: 's 26WE(2) (meaning of eligible data breach)', conditions: [], missing_facts: [], obligations: [],
      note: 'If personal information was also accessed, disclosed or lost, re-run with incident_type=data_breach.' };
  }
  const obligations = [OBL_NDB_ASSESS, OBL_NDB_STATEMENT, OBL_NDB_NOTIFY];
  const eligibleCondition = 'the incident is an eligible data breach: unauthorised access to, unauthorised disclosure of, or loss of, personal information held by the entity that a reasonable person would conclude is likely to result in serious harm to the individuals (s 26WE(2))';
  const ransomwareNote = incidentType === 'ransomware_payment' ? 'A ransomware payment does not itself trigger Part IIIC; the scheme applies only if the incident was also an eligible data breach of personal information (s 26WE(2)).' : null;

  if (entityType === 'commonwealth_body') {
    return { ...base, status: 'conditional', applies: null,
      summary: 'Part IIIC (notifiable data breaches): may apply — a Commonwealth department or a body established for a public purpose by a Commonwealth law is an agency (s 6(1)), so an APP entity (s 6(1)); if the incident is an eligible data breach of personal information, assess within 30 days (s 26WH(2)), give a statement to the OAIC as soon as practicable (s 26WK(2)) and notify affected individuals as soon as practicable (s 26WL).',
      basis: 'an agency is an APP entity (Privacy Act s 6(1)); s 26WE(1)(a) applies to an APP entity that holds personal information and must not breach APP 11.1',
      conditions: [eligibleCondition, 'the entity is an APP entity: a Commonwealth department, or a body or tribunal established or appointed for a public purpose by or under a Commonwealth law (whether incorporated or not, but not an incorporated company, society or association), is an agency (s 6(1) "agency")'],
      missing_facts: ['whether the information involved is personal information (s 6(1))', 'whether the access, disclosure or loss would be likely to result in serious harm to any individual (s 26WE(2))', 'whether a s 26WF remedial action or another exception applies', ...(ransomwareNote ? ['whether the incident involved personal information at all'] : [])],
      obligations, note: ransomwareNote };
  }

  // Business entity types: an organisation unless a small business operator (s 6C(1), s 6D).
  if (turnover !== null && turnover > 3_000_000) {
    return { ...base, status: 'conditional', applies: null,
      summary: `Part IIIC (notifiable data breaches): may apply — annual turnover above $3,000,000 means the entity is not a small business operator (s 6D(1)) and so is an organisation and an APP entity (s 6C(1)); if the incident is an eligible data breach of personal information, assess within 30 days (s 26WH(2)), give a statement to the OAIC as soon as practicable (s 26WK(2)) and notify affected individuals as soon as practicable (s 26WL).`,
      basis: `annual turnover AUD ${formatAud(turnover)} is above $3,000,000, so the entity is not a small business operator (s 6D(1)) and is an organisation (s 6C(1))`,
      conditions: [eligibleCondition, 'the entity is an APP entity: an organisation is a body corporate, partnership, trust, unincorporated association or individual that is not a small business operator, a registered political party, an agency or a State or Territory authority (s 6C(1))'],
      missing_facts: ['whether the information involved is personal information (s 6(1))', 'whether the access, disclosure or loss would be likely to result in serious harm to any individual (s 26WE(2))', 'whether a s 26WF remedial action or another exception applies', ...(ransomwareNote ? ['whether the incident involved personal information at all'] : [])],
      obligations, note: ransomwareNote };
  }
  if (turnover !== null) {
    return { ...base, status: 'conditional', applies: null,
      summary: `Part IIIC (notifiable data breaches): may apply — the stated annual turnover (AUD ${formatAud(turnover)}) is $3,000,000 or less, so the entity is a small business operator (s 6D(1)) and is not an organisation or APP entity (s 6C(1)) unless an exception applies (s 6D(4), 6D(9), 6E or 6EA).`,
      basis: 'a business with annual turnover of $3,000,000 or less is a small business (s 6D(1)); a small business operator is not an organisation (s 6C(1))',
      conditions: [eligibleCondition, 'the entity is not a small business operator because an exception applies'],
      missing_facts: ['whether the business has had annual turnover of more than $3,000,000 for a financial year that ended after the later of the time it started and the commencement of s 6D (s 6D(4)(a))', 'whether the business provides a health service to another individual and holds any health information except in an employee record (s 6D(4)(b))', 'whether the business discloses personal information about another individual to anyone else for a benefit, service or advantage (s 6D(4)(c))', 'whether the business provides a benefit, service or advantage to collect personal information about another individual from anyone else (s 6D(4)(d))', 'whether the entity is a contracted service provider for a Commonwealth contract (s 6D(4)(e)) or a credit reporting body (s 6D(4)(f))', 'whether the entity is related to a body corporate that carries on a business that is not a small business (s 6D(9))', 'whether the entity is an AML/CTF reporting entity, a registered employee association, accredited under the consumer data right, prescribed by the regulations, or has chosen to be treated as an organisation (s 6E, s 6EA)'],
      obligations, note: [ransomwareNote, 'On the stated turnover the entity is a small business operator and Part IIIC does not apply unless one of the exceptions listed in missing_facts is met.'].filter(Boolean).join(' ') };
  }
  return { ...base, status: 'conditional', applies: null,
    summary: 'Part IIIC (notifiable data breaches): may apply — annual turnover for the previous financial year was not stated; a business with annual turnover of $3,000,000 or less is a small business operator (s 6D(1)) and not an organisation (s 6C(1)) unless an exception applies, while one above that is an organisation and an APP entity.',
    basis: 'an organisation is a body corporate, partnership, trust, unincorporated association or individual that is not a small business operator (s 6C(1)); a small business has annual turnover of $3,000,000 or less for the previous financial year (s 6D(1))',
    conditions: [eligibleCondition],
    missing_facts: ['annual turnover for the previous financial year (whether it is $3,000,000 or less)', 'if it is $3,000,000 or less: whether any exception in s 6D(4), 6D(9), 6E or 6EA applies', 'whether the information involved is personal information (s 6(1))', 'whether the access, disclosure or loss would be likely to result in serious harm to any individual (s 26WE(2))'],
    obligations, note: ransomwareNote };
}

// ------------------------------------------------------------------ sociClassify

/** "50000000" -> "50,000,000" (whole dollars, no float). */
export function formatAud(n: number): string {
  const whole = Math.round ? Math.round(n) : n;
  return String(Math.trunc(whole)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

const REGIME_SHORT: Record<string, string> = {
  soci_register: 'register', soci_cirmp: 'CIRMP', soci_incident_reporting: 'incident report',
  ransomware_payment_reporting: 'ransomware report', notifiable_data_breach: 'data breach',
};

function briefFor(regimes: RegimeResult[]): string {
  const word: Record<RegimeStatus, string> = { certain: 'applies', conditional: 'may apply', does_not_apply: 'no' };
  const parts = regimes.map((r) => `${REGIME_SHORT[r.id] ?? r.id} ${word[r.status]}`);
  // Prefer the regimes that apply, then the ones that may apply, then the ones that do not.
  const rank: Record<RegimeStatus, number> = { certain: 0, conditional: 1, does_not_apply: 2 };
  const ordered = regimes.map((r, i) => ({ r, i })).sort((a, b) => rank[a.r.status] - rank[b.r.status] || a.i - b.i).map((x) => x.r);
  let out = '';
  for (const r of ordered) {
    const piece = `${REGIME_SHORT[r.id] ?? r.id} ${word[r.status]}`;
    const next = out ? `${out}; ${piece}` : piece;
    if (next.length > 80) break;
    out = next;
  }
  if (!out) out = parts[0]!.slice(0, 80);
  return out;
}

export async function sociClassify(input: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  const sectorWords = first(input, 'sector', 'industry', 'industry_words', 'query', 'q');
  const assetWords = first(input, 'asset', 'asset_description', 'description', 'asset_class');
  const words = [sectorWords, assetWords].filter(Boolean).join(' ').trim();
  if (words.length > 600) throw new LiveInputError('the sector or asset description may be at most 600 characters');

  const entityRaw = first(input, 'entity_type', 'entity', 'organisation_type', 'organization_type');
  const incidentRaw = first(input, 'incident_type', 'incident', 'incident_kind');
  const turnoverRaw = first(input, 'annual_turnover_aud', 'annual_turnover', 'turnover', 'turnover_aud');
  const carryRaw = input['carries_on_business_in_australia'];

  if (!words && !entityRaw && !incidentRaw) {
    throw new LiveInputError('give sector or industry words, an asset description, or an entity_type (e.g. sector=supermarket&entity_type=company&annual_turnover_aud=50000000&incident_type=ransomware_payment)');
  }

  const entity = parseEntityType(entityRaw);
  const incident = parseIncidentType(incidentRaw);
  const turnover = parseTurnoverAud(turnoverRaw);
  const carryParsed = parseBool(carryRaw);
  const businessLike = entity.type === 'company' || entity.type === 'partnership' || entity.type === 'trust' || entity.type === 'individual' || entity.type === 'unincorporated_association' || entity.type === 'government_business_enterprise';
  const carryingOn = carryParsed !== null
    ? { value: carryParsed, stated: true }
    : { value: businessLike, stated: false };

  const match = matchClassification(words);
  const cands: Candidate[] = match.asset_class_matches;

  const assumptions: string[] = [];
  if (!entity.stated) assumptions.push('entity_type was not given; treated as company (a company or other business)');
  if (!incident.stated) assumptions.push('incident_type was not given; treated as other');
  if (carryParsed === null && businessLike) assumptions.push('carries_on_business_in_australia was not given; taken as yes from entity_type (pass carries_on_business_in_australia=no if it is not)');

  // --- SOCI classification
  const sectorKeys = new Set<SectorKey>([...match.sector_matches.map((m) => m.sector.key), ...cands.map((c) => c.asset_class.sector)]);
  const sectorsOut = SECTORS.filter((s) => sectorKeys.has(s.key)).map((s) => {
    const sm = match.sector_matches.find((m) => m.sector.key === s.key);
    return { key: s.key, name: s.name, paragraph: s.paragraph, matched_terms: sm ? sm.matched_terms : [] };
  });
  const classOut = cands.map((c) => ({
    key: c.asset_class.key, name: c.asset_class.name,
    sector: c.asset_class.sector, sector_name: SECTORS.find((s) => s.key === c.asset_class.sector)!.name,
    definition: c.asset_class.definition, critical_infrastructure_asset: c.asset_class.s9, deemed_sector_asset: c.asset_class.s8e,
    responsible_entity: c.asset_class.responsible_entity,
    statutory_test: c.asset_class.test, rules_threshold: c.asset_class.threshold,
    matched_terms: c.matched_terms, matched_by: c.matched_by,
    status: 'conditional' as const,
    missing_facts: c.asset_class.missing_facts,
    regimes: {
      register_part2: { applies_if_asset_is_ci_asset: c.asset_class.register.specified, basis: c.asset_class.register.basis, note: c.asset_class.register.note },
      cirmp_part2a: { applies_if_asset_is_ci_asset: c.asset_class.cirmp.specified, basis: c.asset_class.cirmp.basis, note: c.asset_class.cirmp.note },
      incident_reporting_part2b: { applies_if_asset_is_ci_asset: c.asset_class.part2b.specified, basis: c.asset_class.part2b.basis, note: c.asset_class.part2b.note },
    },
  }));

  let classificationStatus: 'conditional' | 'does_not_apply' | 'not_determined';
  let classificationSummary: string;
  const classificationNotes: string[] = [];
  if (cands.length > 0) {
    classificationStatus = 'conditional';
    classificationSummary = `Critical infrastructure asset classification: may be a ${cands.map((c) => c.asset_class.name).join(' or ')} (${cands.map((c) => `${c.asset_class.definition}; ${c.asset_class.s9}; ${c.asset_class.s8e}`).join(' | ')}), which depends on facts the input does not state.${entity.type === 'commonwealth_body' ? ` ${S9_2A}` : ''}`;
    if (entity.type === 'commonwealth_body') classificationNotes.push(S9_2A);
  } else if (sectorKeys.size > 0) {
    classificationStatus = 'does_not_apply';
    classificationSummary = `Critical infrastructure asset classification: the words given point to ${sectorsOut.map((s) => s.name).join(', ')} (${sectorsOut.map((s) => s.paragraph).join(', ')}), but s 8E deems no asset class to relate to that sector; an asset could be a critical infrastructure asset only if declared under s 51 (s 9(1)(e)) or prescribed by the rules (s 9(1)(f)).`;
    for (const s of SECTORS) if (sectorKeys.has(s.key) && s.note) classificationNotes.push(s.note);
  } else if (words) {
    classificationStatus = 'does_not_apply';
    classificationSummary = 'Critical infrastructure asset classification: no sector in s 8D or asset class in s 9(1) matched the words given, so no critical infrastructure asset was identified on the stated facts.';
  } else {
    classificationStatus = 'not_determined';
    classificationSummary = `Critical infrastructure asset classification: no sector or asset description was given, so no asset class in s 9(1) was tested.${entity.type === 'commonwealth_body' ? ` ${S9_2A}` : ''}`;
    if (entity.type === 'commonwealth_body') classificationNotes.push(S9_2A);
  }

  // --- regimes
  const regimes: RegimeResult[] = [
    buildRegister(cands, !!words, entity.type),
    buildCirmp(cands, !!words, entity.type),
    buildIncidentReporting(cands, !!words, entity.type, incident.type),
    buildRansomware(cands, !!words, entity.type, incident.type, turnover, carryingOn),
    buildNdb(cands, !!words, entity.type, incident.type, turnover),
  ];
  for (const r of regimes) {
    r.obligations = r.obligations.map((o) => ({ ...o }));
  }

  const obligations = regimes.flatMap((r) => r.obligations.map((o) => ({ ...o, regime_name: r.name, regime_status: r.status })));

  // --- answer
  const factsLine = `Facts used: ${words ? `words "${words}"` : 'no sector or asset words'}; entity_type ${entity.type}${entity.stated ? '' : ' (default)'}; annual_turnover_aud ${turnover === null ? 'not stated' : `AUD ${formatAud(turnover)}`}; incident_type ${incident.type}${incident.stated ? '' : ' (default)'}.`;
  const live = regimes.filter((r) => r.status !== 'does_not_apply');
  const liveSorted = [...regimes.filter((r) => r.status === 'certain'), ...regimes.filter((r) => r.status === 'conditional')];
  const dead = regimes.filter((r) => r.status === 'does_not_apply');
  const answerParts: string[] = [];
  if (live.length === 0) {
    answerParts.push(`${classificationSummary} No regime in this table applies on the stated facts.`);
    for (const r of dead) answerParts.push(r.summary);
  } else {
    answerParts.push(classificationSummary);
    for (const r of liveSorted) answerParts.push(r.summary);
    if (dead.length > 0) answerParts.push(`Does not apply on the stated facts: ${dead.map((r) => `${r.name.split(' — ')[0]} (${r.name.split(' — ')[1] ?? ''})`).join('; ')}.`);
  }
  answerParts.push(DISCLAIMER);
  const answer = answerParts.join(' ').replace(/\s+/g, ' ').trim();

  const statusCounts = {
    certain: regimes.filter((r) => r.status === 'certain').map((r) => r.id),
    conditional: regimes.filter((r) => r.status === 'conditional').map((r) => r.id),
    does_not_apply: regimes.filter((r) => r.status === 'does_not_apply').map((r) => r.id),
  };

  return {
    answer,
    brief: briefFor(regimes),
    query: {
      words: words || null,
      entity_type: entity.type, entity_type_stated: entity.stated,
      annual_turnover_aud: turnover, annual_turnover_stated: turnover !== null,
      incident_type: incident.type, incident_type_stated: incident.stated,
      carries_on_business_in_australia: carryingOn.value, carries_on_business_stated: carryingOn.stated,
    },
    assumptions,
    status_counts: statusCounts,
    soci_classification: {
      status: classificationStatus,
      summary: classificationSummary,
      sectors: sectorsOut,
      asset_classes: classOut,
      facts_missing: unique(cands.flatMap((c) => c.asset_class.missing_facts)),
      notes: unique(classificationNotes),
    },
    regimes,
    obligations,
    disclaimer: DISCLAIMER,
    not_legal_advice: true,
    legislation: LEGISLATION,
    method: `${METHOD} Each regime's status is certain only when the input determines every element of its statutory test; otherwise conditional, with the facts the input does not state listed in missing_facts.`,
    sources: SOURCES,
    read_at: READ_AT,
  };
}
