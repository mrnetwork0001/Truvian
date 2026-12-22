// pm2 process definitions for the apps added since 30 Nov 2026. Separate from
// the miner's and Shield's files so each can be started or reloaded alone:
//   pm2 start deploy/ecosystem.extras.config.cjs && pm2 save
// Both read /opt/truvian/.env (dotenv): NVIDIA_API_KEY for the miner, and
// MONAD_TESTNET_KEY (a buyer key holding test USDC only) for the watch.
module.exports = {
  apps: [
    {
      // Telegraph miner registration 6234: translation on NVIDIA-hosted models.
      // nginx serves it at https://miner.truvian.xyz/nvidia/ (deploy/nginx-miner.conf).
      name: 'truvian-nvidia-miner',
      cwd: __dirname + '/..',
      script: 'node_modules/.bin/tsx',
      args: 'src/nvidia/translateMiner.ts',
      env: { NVIDIA_MINER_PORT: 8798, NVIDIA_MINER_HOST: '127.0.0.1', NIM_TRANSLATE_MODEL: 'nvidia/nemotron-3.5-super-vl-120b-a12b' },
      instances: 1,
      autorestart: true,
    },
    {
      // Translation miner on Tencent Hunyuan (HY-MT2 7B through OpenRouter, pinned to
      // Tencent): same code as 6234 with TRANSLATE_BACKEND=hunyuan. Served at
      // https://miner.truvian.xyz/hunyuan/ (telegraph/truvian-hunyuan-miner.yaml).
      name: 'truvian-hunyuan-miner',
      cwd: __dirname + '/..',
      script: 'node_modules/.bin/tsx',
      args: 'src/nvidia/translateMiner.ts',
      env: { NVIDIA_MINER_PORT: 8803, NVIDIA_MINER_HOST: '127.0.0.1', TRANSLATE_BACKEND: 'hunyuan' },
      instances: 1,
      autorestart: true,
    },
    {
      // Translation miner on ByteDance Seed 2.0 Lite (BytePlus ModelArk): same code
      // with TRANSLATE_BACKEND=seed. Served at https://miner.truvian.xyz/seed/
      // (telegraph/truvian-seed-miner.yaml).
      name: 'truvian-seed-miner',
      cwd: __dirname + '/..',
      script: 'node_modules/.bin/tsx',
      args: 'src/nvidia/translateMiner.ts',
      env: { NVIDIA_MINER_PORT: 8804, NVIDIA_MINER_HOST: '127.0.0.1', TRANSLATE_BACKEND: 'seed' },
      instances: 1,
      autorestart: true,
    },
    {
      // Queensland gold and mining geology reports for RESEARCH_QUERY_GENERAL
      // (src/qldgeo): GSQ open company exploration reports, keyless. Built for
      // Gold Rush and any app. Served at https://miner.truvian.xyz/qld-geo/
      // (deploy/nginx-miner.conf; telegraph/truvian-qld-geo-miner.yaml).
      name: 'truvian-qld-geo-miner',
      cwd: __dirname + '/..',
      script: 'node_modules/.bin/tsx',
      args: 'src/qldgeo/miner.ts',
      env: { QLD_GEO_MINER_PORT: 8805, QLD_GEO_MINER_HOST: '127.0.0.1' },
      instances: 1,
      autorestart: true,
    },
    {
      // Live-data miners (src/live): FX (EUR, SEK, CAD), crypto price, current
      // temperature, forecast, IP geolocation, beacon validator, onchain metric and
      // vulnerability triage, one path prefix per Telegraph registration. nginx
      // serves each at https://truth.truvian.xyz/<prefix>/
      // (deploy/scorer/nginx/truvian-truth.conf); YAMLs telegraph/truvian-{fx-eur,
      // fx-sek,fx-cad,crypto-price,temperature,forecast,ipgeo,validator,
      // onchain-metric,vuln-triage}-miner.yaml.
      name: 'truvian-live',
      cwd: __dirname + '/..',
      script: 'node_modules/.bin/tsx',
      args: 'src/live/miner.ts',
      env: { LIVE_MINER_PORT: 8815, LIVE_MINER_HOST: '127.0.0.1' },
      instances: 1,
      autorestart: true,
    },
    {
      // The DeFi watch agent: one cycle every two hours, each answer bought
      // through the Monad gateway and checked against the chain. Reports go
      // to monad/runs/.
      name: 'truvian-defi-watch',
      cwd: __dirname + '/..',
      script: 'node_modules/.bin/tsx',
      args: 'src/scripts/monad-defi-watch.ts',
      env: { MONAD_WATCH_CYCLES: 100000, MONAD_WATCH_MINUTES: 120 },
      instances: 1,
      autorestart: true,
    },
    {
      // Continuous enterprise intelligence (Tencent use case #02): a cycle every
      // six hours over the watchlist; significant events go to /api/investigate.
      name: 'truvian-enterprise-watch',
      cwd: __dirname + '/..',
      script: 'node_modules/.bin/tsx',
      args: 'src/scripts/enterprise-watch.ts',
      env: { ENTERPRISE_WATCH_CYCLES: 100000, ENTERPRISE_WATCH_MINUTES: 360 },
      instances: 1,
      autorestart: true,
    },
    {
      // Continuous creative intelligence (ByteDance use case #06): a cycle every
      // six hours; outdated ads get new copy from Seed (ARK_API_KEY), checked
      // against the facts bought from Telegraph.
      name: 'truvian-creative-watch',
      cwd: __dirname + '/..',
      script: 'node_modules/.bin/tsx',
      args: 'src/scripts/creative-watch.ts',
      env: { CREATIVE_WATCH_CYCLES: 100000, CREATIVE_WATCH_MINUTES: 360 },
      instances: 1,
      autorestart: true,
    },
  ],
};
