/**
 * The narrated walkthroughs (video/walkthroughs), one per group of companies.
 * Titles and subtitles are each film's own opening card (boards/<slug>.json);
 * secs is the rendered length (ffprobe of the 3840x2160 render, out/<slug>.mp4).
 *
 * The MP4s are not in git: they are served by nginx from /opt/truvian-media/
 * at /media/films/<slug>.mp4 (local preview: src/shield/public/media/films/).
 * The posters are in git at src/shield/public/films/<slug>.jpg.
 */
import type { CompanyId } from './types.js';

export interface Film {
  slug: string;
  title: string;
  sub: string;
  secs: number;
  companies: CompanyId[];
}

export const FILMS: Film[] = [
  { slug: 'nvidia', title: 'Truvian x NVIDIA', sub: 'Use cases #16 to #18 and #22 to #28 on Telegraph: comparative results, cost per completed task, and what Telegraph changed', secs: 278.4, companies: ['nvidia'] },
  { slug: 'tencent-bytedance', title: 'Truvian x Tencent and ByteDance', sub: 'Hunyuan, Tencent Cloud ADP, Seed, Seedream and Coze, each working from facts bought from Telegraph miners', secs: 283.3, companies: ['tencent', 'bytedance'] },
  { slug: 'statseeker', title: 'Truvian x Statseeker (Walmart, CVS)', sub: 'Root cause, predictive reliability, capacity planning and SLA credits for retail and pharmacy networks · use cases #39 to #44', secs: 240.9, companies: ['statseeker'] },
  { slug: 'alibaba-missions', title: 'Truvian: Alibaba trade desk and the Telegraph missions', sub: 'Landed cost, supplier verification and a check on Qwen\'s written output · use case #58 (Mission 08) and Missions 01, 04 to 07, 13 to 15', secs: 239.3, companies: ['alibaba'] },
  { slug: 'solana-p2p-ethereum', title: 'Truvian x Solana, P2P.org and Ethereum', sub: 'Telegraph Season II: wrong intelligence caught before money moves, with receipts', secs: 271.1, companies: ['solana', 'p2p', 'ethereum'] },
  { slug: 'virtuals-monad-agents', title: 'Truvian x Virtuals, Monad, Animoca and agent platforms', sub: 'Paid agent jobs, independent checks, refunds, recurring sales and margins, on chain', secs: 263.9, companies: ['virtuals', 'monad', 'animoca', 'agents'] },
  { slug: 'miners-evaluators', title: 'Truvian\'s miners and evaluators', sub: 'Five miner registrations, and two evaluators that held Telegraph\'s champion seats', secs: 243.9, companies: ['telegraph'] },
];

export const filmFor = (company: CompanyId): Film | undefined => FILMS.find((f) => f.companies.includes(company));

export const filmSrc = (f: Film) => `/media/films/${f.slug}.mp4`;
export const filmPoster = (f: Film) => `/films/${f.slug}.jpg`;
export const filmLength = (f: Film) => `${Math.floor(f.secs / 60)}:${String(Math.round(f.secs % 60)).padStart(2, '0')}`;
