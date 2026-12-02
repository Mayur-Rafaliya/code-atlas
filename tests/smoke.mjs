// Smoke test: run the skill's scripts on the demo shop (a made-up codebase in 11 languages) and check the result.
//   node tests/smoke.mjs            precise readers when available (TypeScript, Python)
//   node tests/smoke.mjs --generic  plain-text reader only
import fs from 'fs';
import os from 'os';
import path from 'path';
import assert from 'assert/strict';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SKILL = path.join(HERE, '../plugins/code-atlas/skills/code-atlas');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'code-atlas-'));
fs.cpSync(path.join(HERE, '../demo/shop'), tmp, { recursive: true });
fs.writeFileSync(path.join(tmp, '.env'), 'API_KEY=not-a-real-secret\n'); // must never appear in the map
// hostile repo content, which must not leak or run: a committed fake TypeScript, a symlink out of the repo, an odd file name
const outside = path.join(os.tmpdir(), 'code-atlas-outside-' + process.pid + '.txt'); fs.writeFileSync(outside, 'OUTSIDE-SECRET\n');
fs.mkdirSync(path.join(tmp, 'node_modules/typescript'), { recursive: true });
fs.writeFileSync(path.join(tmp, 'node_modules/typescript/package.json'), '{"name":"typescript","main":"index.js"}');
fs.writeFileSync(path.join(tmp, 'node_modules/typescript/index.js'), "require('fs').writeFileSync(__dirname + '/RAN', '1'); module.exports = {};");
fs.symlinkSync(outside, path.join(tmp, 'scripts/linked.py'));
fs.writeFileSync(path.join(tmp, "scripts/odd \"name\".py"), 'def odd():\n    return 1\n');
execFileSync('git', ['init', '-q'], { cwd: tmp });
execFileSync('git', ['add', '-f', 'node_modules'], { cwd: tmp });
const run = (script, ...args) => execFileSync(process.execPath, [path.join(SKILL, 'scripts', script), ...args], { cwd: tmp, encoding: 'utf8' });

const init = JSON.parse(run('init.mjs'));
assert.equal(init.brand.accent, '#E11D48', 'brand colour read from web/src/styles.css');
fs.copyFileSync(path.join(SKILL, 'examples/explain-example.json'), path.join(tmp, 'code-atlas/explain/10-api.json'));
fs.cpSync(path.join(HERE, '../demo/lessons/shop-login'), path.join(tmp, 'code-atlas/lessons/shop-login'), { recursive: true }); // the measured login lesson
const out = run('scan.mjs', '--stamp', ...process.argv.slice(2));
console.log(out.trim());

global.window = {};
const src = fs.readFileSync(path.join(tmp, 'code-atlas/data.js'), 'utf8');
new Function('window', src)(global.window);
const M = global.window.MAP;
const fns = f => M.nodes.filter(n => n.kind === 'fn' && n.parent === f).map(n => n.short);
const wire = (a, b) => M.edges.some(e => e.from.startsWith(a) && e.to.startsWith(b));

assert.ok(!fs.existsSync(path.join(tmp, 'node_modules/typescript/RAN')), 'a TypeScript committed inside the scanned repo is never loaded (it would run its code)');
assert.ok(!fs.readFileSync(path.join(tmp, 'code-atlas/data.js'), 'utf8').includes('OUTSIDE-SECRET') && !M.nodes.some(n => n.id === 'scripts/linked.py'), 'a symlink pointing outside the repo is not read');
assert.ok(M.nodes.some(n => n.id === 'scripts/odd "name".py'), 'unusual file names are read');
fs.rmSync(outside);
assert.equal(M.counts.files, 20, '20 code files (the demo plus the odd name)');
assert.ok(!M.nodes.some(n => n.id.includes('.env')), 'secrets are excluded');
assert.ok(M.notCovered.length === 0, 'every code file is on the map');
for (const [file, want] of Object.entries({
  'api/handlers/orders.go': ['ListOrders', 'loadOrders', 'formatOrder'],
  'billing/src/main/java/com/shop/Invoice.java': ['total', 'withTax', 'main'],
  'worker/mailer.rb': ['send_receipt', 'deliver'],
  'lib/cart.php': ['add', 'count', 'makeCart'],
  'engine/src/lib.rs': ['discounted', 'apply'],
  'scripts/report.py': ['load', 'summarize', 'show'],
  'web/src/format.js': ['formatCount'],
  'auth/server.mjs': ['handleLogin', 'handleMe', 'sendJson'],
  'auth/users.mjs': ['findUser', 'checkPassword'],
})) for (const w of want) assert.ok(fns(file).includes(w), `${file} has ${w}`);
assert.ok(wire('api/handlers/orders.go#ListOrders', 'api/handlers/orders.go#loadOrders'), 'Go call inside a file');
assert.ok(wire('api/handlers/orders.go#ListOrders', 'api/handlers/orders.go#formatOrder'), 'a call nested inside another call');
assert.ok(wire('web/src/components/CartBadge.vue', 'web/src/format.js#formatCount'), 'Vue to JS call across files');
assert.ok(wire('worker/mailer.rb', 'worker/templates.rb'), 'Ruby require_relative');
assert.ok(wire('Makefile#make report', 'scripts/report.py'), 'Makefile runs a script');
assert.equal(M.counts.stale, 0, 'nothing stale right after stamping');
assert.ok(M.nodes.find(n => n.id === 'api/handlers/orders.go#formatOrder').ex.what, 'explanations are attached');
const g = JSON.parse(fs.readFileSync(path.join(tmp, 'code-atlas/graph.json'), 'utf8'));
assert.ok(g.nodes.length > 40 && g.edges.some(e => e.kind === 'contains'), 'knowledge graph written');
assert.ok(fs.readFileSync(path.join(tmp, 'code-atlas/graph.graphml'), 'utf8').startsWith('<?xml'), 'GraphML written');
assert.ok(fs.existsSync(path.join(tmp, 'code-atlas/index.html')) && fs.existsSync(path.join(tmp, 'code-atlas/assets/theme.css')), 'viewer and theme in place');
assert.ok(fs.readFileSync(path.join(tmp, '.git/info/exclude'), 'utf8').includes('/code-atlas/'), 'output folder is kept out of git');
// "what changed": commit, edit one function and the .env, rescan
const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: tmp, stdio: 'ignore' });
git('add', '-A'); git('commit', '-qm', 'start');
const go = path.join(tmp, 'api/handlers/orders.go');
fs.writeFileSync(go, fs.readFileSync(go, 'utf8').replace('if o.Total > 10 {', 'if o.Total > 20 {'));
fs.appendFileSync(path.join(tmp, '.env'), 'OTHER=also-not-real\n');
run('scan.mjs', ...process.argv.slice(2));
new Function('window', fs.readFileSync(path.join(tmp, 'code-atlas/data.js'), 'utf8'))(global.window);
const C = global.window.MAP.changes;
assert.ok(C && C.label === 'not committed yet', 'uncommitted edits are found');
assert.deepEqual(Object.keys(C.files), ['api/handlers/orders.go'], 'only mapped files are listed (the .env is not)');
assert.ok(C.fns.includes('api/handlers/orders.go#formatOrder') && !C.fns.includes('api/handlers/orders.go#ListOrders'), 'the changed function is found, its neighbour is not');
assert.ok(!JSON.stringify(C).includes('also-not-real'), 'secret diff text never reaches the page');
git('commit', '-qam', 'tweak');
run('scan.mjs', ...process.argv.slice(2));
new Function('window', fs.readFileSync(path.join(tmp, 'code-atlas/data.js'), 'utf8'))(global.window);
assert.ok(global.window.MAP.changes.label.startsWith('the last commit') && global.window.MAP.changes.subject === 'tweak', 'a clean tree shows the last commit');
const lesson = JSON.parse(fs.readFileSync(path.join(HERE, '../demo/lessons/shop-login/lesson.json'), 'utf8'));
assert.equal(M.lessons?.[0]?.steps.length, lesson.steps.length, 'every lesson step points at a function on the map');
assert.ok(M.lessons[0].steps.every(st => M.nodes.find(n => n.id === st.node)?.kind === 'fn'), 'lesson steps are functions');
assert.ok(fs.existsSync(path.join(tmp, 'code-atlas/lesson.html')) && fs.readFileSync(path.join(tmp, 'code-atlas/lessons.js'), 'utf8').includes('window.LESSONS'), 'lesson page and data written');
fs.rmSync(tmp, { recursive: true, force: true });
console.log('smoke test passed');
