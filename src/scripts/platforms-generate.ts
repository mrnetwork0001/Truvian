/**
 * Write the platform packages (Coze plugin, Tencent ADP plugin, Animoca Minds
 * skill, the core catalog) from src/platforms/catalog.ts.
 *
 *   npx tsx src/scripts/platforms-generate.ts
 *
 * test-platforms.ts fails when a committed file differs from what this writes.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { generatedFiles } from '../platforms/specs.js';

for (const [path, text] of Object.entries(generatedFiles())) {
  const file = resolve(path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
  console.log(`wrote ${path}`);
}
