// UI checks on the built app against the real Rust core (docs/adr/0004). `npm run test:ui` builds the
// bridge and the frontend first. Every file in tests/ui/areas is a part of its own; they run side by side,
// and the one with time budgets runs alone at the end.
//
// Usage: node tests/ui/run.mjs [pattern]   (only scenarios whose name matches)
//        node tests/ui/areas/import.mjs    (one area, its output as it happens)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ROOT } from './harness.mjs';

const AREAS = path.join(ROOT, 'tests', 'ui', 'areas');
const RESULTS = path.join(ROOT, 'test-results', 'ui');
const ALONE = ['performance'];
const all = fs.readdirSync(AREAS).filter((f) => f.endsWith('.mjs')).map((f) => path.basename(f, '.mjs'));
const waiting = all.filter((a) => !ALONE.includes(a));
// Each area keeps a browser, the app's core and a small server busy.
const sideBySide = Math.max(1, Math.min(waiting.length, Math.floor(os.cpus().length / 2)));

fs.rmSync(RESULTS, { recursive: true, force: true });

function runArea(area) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join(AREAS, `${area}.mjs`), ...process.argv.slice(2)], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    child.on('exit', (code) => {
      if (out.trim()) console.log(`\n=== ${area}${out.trimEnd() ? `\n${out.trimEnd()}` : ''}`);
      const file = path.join(RESULTS, `${area}.json`);
      const results = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : [];
      // An area that died has no results file; that must not look like a pass.
      if (code !== 0 && !results.some((r) => !r.ok)) results.push({ name: `${area}: ended with code ${code}`, ok: false });
      resolve(results);
    });
  });
}

const results = [];
await Promise.all(Array.from({ length: sideBySide }, async () => {
  while (waiting.length) results.push(...await runArea(waiting.shift()));
}));
for (const area of ALONE) results.push(...await runArea(area));

const failed = results.filter((r) => !r.ok);
const summary = `${results.length - failed.length} of ${results.length} checks passed`;
if (failed.length) console.log(`\nFailed:\n${failed.map((r) => `  ${r.name}`).join('\n')}`);
if (!results.length) console.log('\nNo scenario matches.');
console.log(`\n${summary}`);
fs.writeFileSync(path.join(ROOT, 'test-results', 'ui.json'), JSON.stringify({ summary, results }, null, 2));
process.exit(failed.length || !results.length ? 1 : 0);
