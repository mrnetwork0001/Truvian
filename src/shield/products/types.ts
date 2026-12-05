/** Shared types and link bases for the product catalogue (catalog.ts). */
export const GH = 'https://github.com/mrnetwork0001/Truvian/blob/main';
export const TREE = 'https://github.com/mrnetwork0001/Truvian/tree/main';

export type CompanyId = 'nvidia' | 'tencent' | 'bytedance' | 'statseeker' | 'alibaba' | 'solana' | 'p2p' | 'ethereum' | 'virtuals' | 'monad' | 'animoca' | 'agents' | 'telegraph';

export interface Company {
  id: CompanyId;
  name: string;
  logo: string | null; // under /brand/partners/
  /** 'dark' artwork is inverted on the dark theme, 'light' artwork on the light theme */
  tone?: 'dark' | 'light';
  /** A wordmark: shown at its own width in place of the name */
  wide?: boolean;
  blurb: string;
}

export interface Product {
  slug: string;
  company: CompanyId;
  name: string;
  tagline: string;
  useCases: string[];
  status: { kind: 'live' | 'active' | 'run'; text: string };
  kpis: Array<{ v: string; k: string; src?: string }>;
  summary: string[];
  tryIt?: { label: string; href: string; note?: string };
  video?: { href: string; label: string } | null;
  results: { intro?: string; head?: string[]; rows?: string[][]; points?: string[]; source?: string };
  receipts: Array<{ label: string; href: string; note?: string }>;
  commercial: { buyers: string; price: string; text: string };
  code: Array<{ label: string; href: string }>;
  test?: string;
  worksWith: Array<{ slug: string; how: string }>;
  caveats: string[];
}
