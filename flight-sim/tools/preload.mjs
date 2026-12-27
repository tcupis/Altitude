// Lists every module the page needs in flight_simulator.html, so the browser fetches them
// together instead of discovering them import by import. Each address carries a mark made from
// the file's contents: a browser that kept some files from before an update would otherwise mix
// them with new ones, and no aircraft would load. Run after any change to a module or to
// ui.css: node flight-sim/tools/preload.mjs
// With --check it changes nothing and fails if the list is out of date.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..'),
  page = join(root, 'flight_simulator.html'),
  html = readFileSync(page, 'utf8'),
  imports = { three: './flight-sim/vendor/three.module.min.js' };
const seen = new Set();
(function visit(file) {
  if (seen.has(file)) return;
  seen.add(file);
  const code = readFileSync(join(root, file), 'utf8');
  for (const [, name] of code.matchAll(/^(?:import|export)\b[^'";]*?\bfrom\s*['"]([^'"]+)['"]|^import\s*['"]([^'"]+)['"]/gm).map((m) => [0, m[1] || m[2]])) {
    if (name.startsWith('.')) visit(posix.join(posix.dirname(file), name));
    else if (imports[name]) visit(posix.normalize(imports[name]));
    else throw new Error(file + ' imports ' + name + ', which this list of packages lacks');
  }
})('flight-sim/main.js');

// The same for either kind of line end, as Git may change those.
const marked = (file) => file + '?v=' + createHash('sha256').update(readFileSync(join(root, file), 'utf8').replaceAll('\r\n', '\n')).digest('hex').slice(0, 10);
const files = [...seen].sort(),
  map = Object.fromEntries([...Object.entries(imports).map(([name, file]) => [name, posix.normalize(file)]), ...files.map((f) => ['./' + f, f])].map(([name, file]) => [name, './' + marked(file)]));

const START = '    <!-- Modules, listed by tools/preload.mjs -->\n',
  END = '    <!-- End of modules -->\n';
const [before, rest] = html.split(START),
  after = rest.split(END)[1];
const list =
  `    <script type="importmap">\n${JSON.stringify({ imports: map }, null, 1)}\n    </script>\n` +
  files.map((f) => `    <link rel="modulepreload" href="${marked(f)}" />\n`).join('');
const address = (text, file) => text.replace(new RegExp(`"${file.replaceAll('.', '\\.')}(\\?v=\\w+)?"`), `"${marked(file)}"`);
const next = address(before, 'flight-sim/ui.css') + START + list + END + address(after, 'flight-sim/main.js');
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
