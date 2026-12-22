// Lists every module the page needs in flight_simulator.html, so the browser fetches them
// together instead of discovering them import by import. Run after adding, removing or
// renaming a module: node flight-sim/tools/preload.mjs
// With --check it changes nothing and fails if the list is out of date.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..'),
  page = join(root, 'flight_simulator.html'),
  html = readFileSync(page, 'utf8'),
  { imports } = JSON.parse(html.match(/<script type="importmap">([^]*?)<\/script>/)[1]);
const seen = new Set();
(function visit(file) {
  if (seen.has(file)) return;
  seen.add(file);
  const code = readFileSync(join(root, file), 'utf8');
  for (const [, name] of code.matchAll(/^(?:import|export)\b[^'";]*?\bfrom\s*['"]([^'"]+)['"]|^import\s*['"]([^'"]+)['"]/gm).map((m) => [0, m[1] || m[2]])) {
    if (name.startsWith('.')) visit(posix.join(posix.dirname(file), name));
    else if (imports[name]) visit(posix.normalize(imports[name]));
    else throw new Error(file + ' imports ' + name + ', which the import map lacks');
  }
})('flight-sim/main.js');

const START = '    <!-- Modules, listed by tools/preload.mjs -->\n',
  END = '    <!-- End of modules -->\n';
const [before, rest] = html.split(START),
  after = rest.split(END)[1];
const list = [...seen].sort().map((f) => `    <link rel="modulepreload" href="${f}" />\n`).join('');
const next = before + START + list + END + after;
if (process.argv.includes('--check')) {
  if (next !== html) {
    console.error('The module list in flight_simulator.html is out of date. Run node flight-sim/tools/preload.mjs');
    process.exit(1);
  }
  console.log(seen.size + ' modules listed.');
} else {
  writeFileSync(page, next);
  console.log(seen.size + ' modules written.');
}
