/**
 * Jurisdiction context for the five-jurisdiction diligence pack: who keeps
 * the register, who regulates, which sanctions regime is home, and what a
 * free public source can and cannot show there. Written into every pack so a
 * reviewer reads each finding in its jurisdiction's terms.
 *
 * The registry authority codes are GLEIF's (GET api.gleif.org/api/v1/
 * registration-authorities/<code>, read 2026-12-01). The limits are stated
 * where Truvian relies on them; nothing here is legal advice.
 */

export type SanctionsListId = 'ofac-sdn' | 'uk-sanctions-list' | 'eu-fsf' | 'un-consolidated';

export interface JurisdictionContext {
  /** ISO 3166 code as GLEIF writes it (US-DE, GB, IE, SG, AE-AZ) */
  code: string;
  name: string;
  registry: { authority: string; gleifCode: string; url: string };
  /** The regulator for the activity diligenced (crypto-asset services) and its public register */
  regulator: { name: string; register: string; url: string };
  /** The sanctions list that is home in this jurisdiction; every entity is screened against all four lists */
  homeSanctions: SanctionsListId;
  /** What the free public sources Truvian reads can and cannot establish here */
  limits: string[];
}

export const SANCTIONS_LISTS: Record<SanctionsListId, { name: string; authority: string; url: string; format: 'csv' | 'xml' }> = {
  'ofac-sdn': { name: 'Specially Designated Nationals and Blocked Persons List', authority: 'US Treasury, Office of Foreign Assets Control', url: 'https://sanctionslistservice.ofac.treas.gov/api/PublicationPreview/exports/SDN.CSV', format: 'csv' },
  'uk-sanctions-list': { name: 'UK Sanctions List', authority: 'UK Foreign, Commonwealth & Development Office', url: 'https://sanctionslist.fcdo.gov.uk/docs/UK-Sanctions-List.csv', format: 'csv' },
  'eu-fsf': { name: 'Consolidated list of persons, groups and entities subject to EU financial sanctions', authority: 'European Commission (Financial Sanctions Files)', url: 'https://webgate.ec.europa.eu/fsd/fsf/public/files/csvFullSanctionsList_1_1/content?token=dG9rZW4tMjAxNw', format: 'csv' },
  'un-consolidated': { name: 'United Nations Security Council Consolidated List', authority: 'UN Security Council', url: 'https://scsanctions.un.org/resources/xml/en/consolidated.xml', format: 'xml' },
};

export const JURISDICTIONS: Record<string, JurisdictionContext> = {
  'US-DE': {
    code: 'US-DE', name: 'United States (Delaware)',
    registry: { authority: 'Delaware Division of Corporations', gleifCode: 'RA000602', url: 'https://corp.delaware.gov/' },
    regulator: { name: 'US Securities and Exchange Commission (filings); FinCEN and state regulators (money transmission)', register: 'SEC EDGAR', url: 'https://www.sec.gov/edgar/search/' },
    homeSanctions: 'ofac-sdn',
    limits: [
      'Delaware\'s free entity search shows that an entity exists, its file number and formation date; a good-standing status costs a fee, so "active" here rests on GLEIF and the Telegraph answer, not on a Delaware certificate.',
      'EDGAR lists what the entity filed with the SEC; a private company files little (Form D, Schedule 13G), and EDGAR says nothing about state money-transmitter licences.',
    ],
  },
  GB: {
    code: 'GB', name: 'United Kingdom (England and Wales)',
    registry: { authority: 'Companies House', gleifCode: 'RA000585', url: 'https://find-and-update.company-information.service.gov.uk/' },
    regulator: { name: 'Financial Conduct Authority', register: 'FCA Financial Services Register', url: 'https://register.fca.org.uk/' },
    homeSanctions: 'uk-sanctions-list',
    limits: [
      'Companies House states on every page that it does not check the accuracy of the information filed.',
      'The FCA register is a JavaScript application and is not read by this pack; FCA authorisation is not verified here.',
    ],
  },
  IE: {
    code: 'IE', name: 'Ireland (EU member state)',
    registry: { authority: 'Companies Registration Office', gleifCode: 'RA000402', url: 'https://cro.ie/' },
    regulator: { name: 'Central Bank of Ireland (MiCA competent authority)', register: 'ESMA interim MiCA register of crypto-asset service providers', url: 'https://www.esma.europa.eu/sites/default/files/2024-12/CASPS.csv' },
    homeSanctions: 'eu-fsf',
    limits: [
      'The CRO search (core.cro.ie) refused automated requests (HTTP 403, 2026-12-01), so company status rests on GLEIF and the Telegraph answer.',
      'ESMA\'s MiCA register is described by ESMA as interim; the competent authority\'s own register prevails.',
    ],
  },
  SG: {
    code: 'SG', name: 'Singapore',
    registry: { authority: 'Accounting and Corporate Regulatory Authority (ACRA)', gleifCode: 'RA000523', url: 'https://www.acra.gov.sg/' },
    regulator: { name: 'Monetary Authority of Singapore', register: 'MAS Financial Institutions Directory', url: 'https://eservices.mas.gov.sg/fid' },
    homeSanctions: 'un-consolidated',
    limits: [
      'ACRA business profiles are paid extracts (BizFile); company status rests on GLEIF and the Telegraph answer.',
      'The MAS directory renders its results with JavaScript; a licence is neither confirmed nor ruled out by this pack.',
      'Singapore gives effect to UN Security Council designations through MAS regulations; the UN list is screened as the home list.',
    ],
  },
  'AE-AZ': {
    code: 'AE-AZ', name: 'United Arab Emirates (Abu Dhabi Global Market)',
    registry: { authority: 'Abu Dhabi Global Market Registration Authority', gleifCode: 'RA000569', url: 'https://www.adgm.com/public-registers' },
    regulator: { name: 'ADGM Financial Services Regulatory Authority', register: 'FSRA public register', url: 'https://www.adgm.com/public-registers/fsra' },
    homeSanctions: 'un-consolidated',
    limits: [
      'ADGM is a financial free zone with its own companies register, separate from onshore Abu Dhabi.',
      'The UAE Local Terrorist List is published by the Executive Office for Control and Non-Proliferation (uaeiec.gov.ae) as a web page, not a list file, and is not screened by this pack; the UN list is.',
      'The FSRA register search is not read as evidence: a keyword search page that returns nothing can also mean the page filters in the browser.',
    ],
  },
};

export function jurisdictionOf(code: string): JurisdictionContext | null {
  return JURISDICTIONS[code] ?? null;
}
