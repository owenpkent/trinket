// Bundles fuzz/targets/*.fuzz.ts to out/fuzz/<target>.fuzz.cjs (out/ is gitignored).
// readdirSync, not fs.globSync: globSync needs Node 22 and Node 20 is supported.
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { bundle } from './bundle.mjs';

const targetDir = fileURLToPath(new URL('./targets/', import.meta.url));
const entries = readdirSync(targetDir)
  .filter((f) => f.endsWith('.fuzz.ts'))
  .map((f) => `fuzz/targets/${f}`);

bundle(entries, 'out/fuzz').catch(() => process.exit(1));
