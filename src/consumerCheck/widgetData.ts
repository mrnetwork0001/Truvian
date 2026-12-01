/**
 * The data the static widget shows: the newest result for each input id
 * across every run file in consumer-check/runs, each with the run file it
 * came from and that run's memo signature, so any card traces to its signed
 * record. Written as consumer-check/widget/latest.js (a plain script, so the
 * page also works opened from disk).
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export interface WidgetCard {
  runFile: string;
  runSha256: string | null;
  runSigner: string | null;
  result: Record<string, unknown> & { input: { id: string }; checkedAt: string };
}

/** Newest result per input id. Pure over the parsed run files (oldest first). */
export function newestPerInput(runs: Array<{ file: string; body: { report?: { results?: unknown[] }; signature?: { sha256?: string; signer?: string | null } } }>): WidgetCard[] {
  const byId = new Map<string, WidgetCard>();
  for (const run of runs) {
    for (const r of run.body.report?.results ?? []) {
      const result = r as WidgetCard['result'];
      if (!result?.input?.id) continue;
      const prev = byId.get(result.input.id);
      if (prev && prev.result.checkedAt > result.checkedAt) continue;
      byId.set(result.input.id, { runFile: run.file, runSha256: run.body.signature?.sha256 ?? null, runSigner: run.body.signature?.signer ?? null, result });
    }
  }
  return [...byId.values()];
}

export function writeWidgetData(runsDir: string, outFile: string): WidgetCard[] {
  const files = readdirSync(runsDir).filter((f) => f.endsWith('.json')).sort();
  const runs = files.map((f) => ({ file: `consumer-check/runs/${f}`, body: JSON.parse(readFileSync(join(runsDir, f), 'utf8')) }));
  const cards = newestPerInput(runs);
  writeFileSync(outFile, `// Written by src/scripts/consumer-check-run.ts: the newest result per input across ${files.length} run file(s).\nwindow.TRUVIAN_CHECK_CARDS = ${JSON.stringify({ builtAt: new Date().toISOString(), cards }, null, 1)};\n`);
  return cards;
}
