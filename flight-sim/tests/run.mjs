// Runs every check that needs no browser, several at a time. New tests/*.mjs files are
// picked up by themselves. Usage: npm test, or node flight-sim/tests/run.mjs [name ...]
import { spawn } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
// The landings take over a minute in one go.
const SHARDS = 4;
const jobs = [];
for (const file of readdirSync(at('.')).filter((f) => f.endsWith('.mjs') && f !== 'run.mjs')) {
  if (file !== 'autopilot.mjs') jobs.push({ name: file, args: [at(file)] });
  else
    for (const type of ['a380', 'c172', 'f16'])
      for (let i = 1; i <= SHARDS; i++) jobs.unshift({ name: `${file} ${type} ${i}/${SHARDS}`, args: [at(file), type, `${i}/${SHARDS}`] });
}
jobs.push({ name: 'module list', args: [at('../tools/preload.mjs'), '--check'] });
jobs.push({ name: 'three.js patch', args: [at('../tools/patch-three.mjs'), '--check'] });

const wanted = process.argv.slice(2),
  queue = jobs.filter((j) => !wanted.length || wanted.some((w) => j.name.includes(w))),
  total = queue.length,
  failed = [];
if (!total) {
  console.error('No check matches ' + wanted.join(' '));
  process.exit(1);
}
const run = ({ name, args }) =>
  new Promise((done) => {
    const began = Date.now(),
      child = spawn(process.execPath, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (out += d));
    child.on('close', (code) => {
      const ok = code === 0;
      if (!ok) failed.push(name);
      console.log(`${ok ? 'pass' : 'FAIL'}  ${name} (${((Date.now() - began) / 1000).toFixed(1)} s)` + (ok ? '' : '\n' + out));
      done();
    });
  });
await Promise.all(Array.from({ length: Math.max(1, availableParallelism()) }, async () => {
  while (queue.length) await run(queue.shift());
}));
console.log(failed.length ? `${failed.length} of ${total} checks failed: ${failed.join(', ')}` : `All ${total} checks passed.`);
process.exit(failed.length ? 1 : 0);
