# Agent-platform integrations: Coze, Tencent Cloud ADP, Animoca Minds

Three installable packages on one shared core. The tools are implemented once in
[`src/platforms/`](../../src/platforms) ([`core/`](core/README.md)); each platform
folder is that core described in the platform's own format, generated from one
catalog, plus what ran.

| Use case | Package | What ran (1 Dec 2026) |
|---|---|---|
| ByteDance #34 Coze | [`coze/`](coze/README.md): OpenAPI plugin, 3 workflows | Supplier due diligence, ad-claim fact check, USDC payment verification over the plugin's HTTP route: 9 answers, $0.09 |
| Tencent #29 ADP / Hunyuan | [`tencent-adp/`](tencent-adp/README.md): OpenAPI plugin, 3 agents | Research, procurement/compliance and security agents on Hunyuan hy4 (pinned to Tencent): 22 answers, $0.20, plus $0.047 of Hunyuan |
| Animoca #57 Minds | [`animoca-minds/`](animoca-minds/README.md): Skill parts, OpenAPI, evaluation | Game-token intelligence on 8 labelled addresses / 11 claims: 11 of 11 verdicts right; 30 answers, $0.27 |

All Telegraph answers (61, $0.56 of the $0.70 cap, test USDC on the Season II
devnode) are in [`runs/spend-ledger.jsonl`](runs/spend-ledger.jsonl) with miner,
cost, escrow receipt and signal.

```bash
npx tsx src/scripts/test-platforms.ts          # 25 tests, no network
npx tsx src/scripts/platforms-generate.ts      # regenerate the packages from the catalog
DOTENV_CONFIG_PATH=.env npx tsx src/scripts/platforms-coze-run.ts
DOTENV_CONFIG_PATH=.env npx tsx src/scripts/platforms-adp-agents.ts [agent-id ...]
DOTENV_CONFIG_PATH=.env npx tsx src/scripts/platforms-minds-eval.ts [--full-only]
```

The HTTP route ([`src/platforms/routes.ts`](../../src/platforms/routes.ts),
`/api/platform/v1`) is registered in Shield only when `PLATFORM_API_KEYS` is set;
it is deployed at https://truvian.xyz/api/platform/v1 since 1 Dec (one key and one daily cap per platform). Published on 2 Dec: the Coze plugin and the Truvian Fact Desk agent (submitted to the Coze Agent Store; [store page](https://www.coze.com/store/agent/7714722954739597317) once Coze's review passes), the Tencent Cloud ADP plugin and a [public procurement agent](https://adp.tencentcloud.com/webim_exp/#/chat/QTjOCK), and the Minds skill on the [Ethoswarm Bazaar](https://amind.ai/bazaar/skills/5864B342-F36B-1410-8467-00039CE7DF11).
