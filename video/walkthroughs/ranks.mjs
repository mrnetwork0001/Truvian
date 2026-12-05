// Truvian's ranks on Telegraph's node leaderboard for finished epochs, read live
// from the node. Used by the miners-and-evaluators walkthrough.
//   node video/walkthroughs/ranks.mjs 121 122 123 124
const NODE = 'https://devnode.telegraphprotocol.com';
const INTENTS = ['ONCHAIN_TX_LOOKUP_GENERAL', 'LANGUAGE_TRANSLATION_GENERAL', 'RESEARCH_QUERY_GENERAL'];
const REG = { 'truvian-onchain-truth': 6194, 'truvian-seed-translate': 6267, 'truvian-hunyuan-translate': 6266, 'truvian-nvidia-translate': 6234, 'truvian-qld-geo-reports': 6349 };
const epochs = process.argv.slice(2).map(Number);
for (const e of epochs) {
  const d = await (await fetch(`${NODE}/leaderboard/miners/epoch/${e}`)).json();
  for (const intent of INTENTS) {
    const rows = d.intents?.[intent] ?? [];
    for (const r of rows.filter((x) => String(x.miner_slug).startsWith('truvian-')).sort((a, b) => a.rank - b.rank)) {
      console.log(`epoch ${e}  ${intent.replace('_GENERAL', '').padEnd(22)} ${String(REG[r.miner_slug] ?? '').padEnd(5)} ${r.miner_slug.padEnd(26)} #${r.rank} of ${rows.length}  score ${Number(r.score).toFixed(4)}`);
    }
  }
  console.log('');
}
console.log(`source: ${NODE}/leaderboard/miners/epoch/<n>`);
