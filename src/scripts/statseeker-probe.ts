/**
 * Two paid probe asks made while designing the Statseeker product, to see
 * which Telegraph intents return usable external evidence for an incident
 * (WEB_SEARCH_GENERAL against FACT_CHECK_GENERAL). Real answers, recorded as
 * returned.
 *
 *   npx tsx src/scripts/statseeker-probe.ts statseeker/runs/probe-intents.json
 */
import 'dotenv/config';
import { writeFileSync } from 'node:fs';
import { askTypedIntent } from '../shield/telegraph.js';

const at = new Date().toISOString();
const asks = await Promise.all([
  askTypedIntent('WEB_SEARCH_GENERAL', { query: 'Square payments outage September 7 2023 sellers unable to process card payments cause' }, 'Was there a Square payments outage on 7 September 2023, and what caused it?'),
  askTypedIntent('FACT_CHECK_GENERAL', { claim: 'On 19 July 2024 a faulty CrowdStrike Falcon sensor update crashed Windows computers worldwide, disrupting retail point-of-sale systems.' }, 'Is this claim true?'),
]);
writeFileSync(process.argv[2] ?? 'statseeker/runs/probe-intents.json', JSON.stringify({ note: 'Probe asks made while designing the Statseeker product, to pick intents. Real paid Telegraph answers, as returned.', at, asks }, null, 2));
for (const a of asks) console.log(a.intent, a.ok, a.costUsd, a.minerId, a.minerName, a.signalHash, a.error ?? '', JSON.stringify(a.fields).slice(0, 900));
