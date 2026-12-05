/**
 * Truvian's products, one entry each, so every product can be submitted and
 * shown on its own (Telegraph Season II asked for separate products, not one
 * merged app). src/scripts/build-products.ts renders this into static pages
 * under src/shield/public/products/. Inline text takes [link](url), `code`
 * and **bold**. Every figure must come from the repository or a live endpoint
 * named beside it.
 */
import type { Company, Product } from './types.js';
export type { Company, CompanyId, Product } from './types.js';
import { products as nvidia } from './entries/nvidia.js';
import { products as tencent } from './entries/tencent.js';
import { products as bytedance } from './entries/bytedance.js';
import { products as statseeker } from './entries/statseeker.js';
import { products as alibaba } from './entries/alibaba.js';
import { products as solana } from './entries/solana.js';
import { products as p2p } from './entries/p2p.js';
import { products as ethereum } from './entries/ethereum.js';
import { products as virtuals } from './entries/virtuals.js';
import { products as monad } from './entries/monad.js';
import { products as animoca } from './entries/animoca.js';
import { products as agents } from './entries/agents.js';
import { products as telegraph } from './entries/telegraph.js';

export const COMPANIES: Company[] = [
  { id: 'nvidia', name: 'NVIDIA', logo: 'nvidia.svg', blurb: 'Nemotron, NeMo Agent Toolkit and NVIDIA-hosted models, with Telegraph in the loop.' },
  { id: 'tencent', name: 'Tencent', logo: 'hunyuan.svg', blurb: 'Hunyuan agents and Tencent Cloud ADP, working from facts bought on Telegraph.' },
  { id: 'bytedance', name: 'ByteDance', logo: 'bytedance.svg', blurb: 'Seed, Seedream and Coze, with every number researched through Telegraph.' },
  { id: 'statseeker', name: 'Statseeker', logo: 'statseeker.png', tone: 'dark', wide: true, blurb: 'Network intelligence for retail and pharmacy estates.' },
  { id: 'alibaba', name: 'Alibaba', logo: null, blurb: 'Supplier verification and landed costs, with Qwen writing the brief.' },
  { id: 'solana', name: 'Solana', logo: 'solana.svg', blurb: 'Settlement, payments and decision anchors on Solana.' },
  { id: 'p2p', name: 'P2P.org', logo: 'p2p.svg', tone: 'light', wide: true, blurb: 'Validator, staking and RPC assurance from beacon and chain data.' },
  { id: 'ethereum', name: 'Ethereum', logo: 'ethereum.svg', tone: 'dark', blurb: 'Tokenised assets, stablecoin treasury, agent registries and settlement on Ethereum.' },
  { id: 'virtuals', name: 'Virtuals', logo: 'virtuals.png', blurb: 'Truvian as a paid agent on Virtuals ACP, on Base mainnet.' },
  { id: 'monad', name: 'Monad', logo: 'monad.svg', blurb: 'Telegraph answers sold over x402 on Monad.' },
  { id: 'animoca', name: 'Animoca Minds', logo: 'minds.png', tone: 'light', blurb: 'A Truvian skill for Minds agents.' },
  { id: 'agents', name: 'OpenClaw and Hermes', logo: null, blurb: 'Telegraph for open agent frameworks: an MCP server and skills.' },
  { id: 'telegraph', name: 'Telegraph network', logo: 'telegraph.png', tone: 'light', blurb: 'What Truvian runs on Telegraph itself: the Shield desks, miners, evaluators and missions.' },
];

export const PRODUCTS: Product[] = [
  ...nvidia, ...tencent, ...bytedance, ...statseeker, ...alibaba, ...solana, ...p2p,
  ...ethereum, ...virtuals, ...monad, ...animoca, ...agents, ...telegraph,
];
