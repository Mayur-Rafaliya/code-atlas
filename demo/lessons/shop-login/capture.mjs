// Breaks each function of demo/shop/auth on purpose, runs the real server and real Chrome, and records what the user sees.
//   node demo/lessons/shop-login/capture.mjs   writes captures.json and shots/ next to lesson.json (about 1.5 minutes)
// For every function x {deleted, throws, returns nothing} x {right password, wrong password}:
// a fresh temp copy with that one change, a fresh server on a fresh port, a fresh Chrome profile,
// "type and press Sign in", wait WAIT_MS, then save the screen, the page text, the requests, the console and the server log.
import fs from 'fs';
import os from 'os';
import net from 'net';
import path from 'path';
import crypto from 'crypto';
import assert from 'assert/strict';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP = path.join(HERE, '../../shop/auth');
const OUT = HERE;
const FILES = ['server.mjs', 'users.mjs', 'session.mjs', 'public/app.js'];
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const WAIT_MS = 3000;
const SCENARIOS = { right: { email: 'asha@shop.test', password: 'let-me-in' }, wrong: { email: 'asha@shop.test', password: 'wrong-password' } };
const MODES = {
  deleted: f => '', // the whole function, including "export", is gone
  throws: f => f.head + `{ throw new Error('${f.name} broke (test)'); }`,
  nothing: f => f.head + '{ return undefined; }',
};

// ---------- find every named function declaration ----------
// shortcut: counts braces without understanding strings or comments; fine for this demo, use a real parser for user projects
function functionsIn(file) {
  const src = fs.readFileSync(path.join(APP, file), 'utf8'), out = [];
  const re = /^(export\s+)?(async\s+)?function\s+(\w+)\s*\([^)]*\)\s*/gm;
  for (let m; (m = re.exec(src));) {
    let i = m.index + m[0].length, depth = 0;
    assert.equal(src[i], '{', `${file}: body of ${m[3]} not found`);
    do { if (src[i] === '{') depth++; else if (src[i] === '}') depth--; i++; } while (depth && i < src.length);
    out.push({ file, name: m[3], start: m.index, end: i, head: m[0], code: src.slice(m.index, i), line: src.slice(0, m.index).split('\n').length });
  }
  return out;
}

// ---------- the server ----------
const freePort = () => new Promise(r => { const s = net.createServer().listen(0, () => { const p = s.address().port; s.close(() => r(p)); }); });
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function startServer(dir) {
  const port = await freePort();
  const p = spawn(process.execPath, ['server.mjs'], { cwd: dir, env: { ...process.env, PORT: String(port) } });
  const s = { port, p, out: '', err: '', exited: null };
  p.stdout.on('data', d => { s.out += d; });
  p.stderr.on('data', d => { s.err += d; });
  p.on('exit', code => { s.exited = code; });
  for (let t = 0; t < 200 && !s.out.includes('listening') && s.exited === null; t++) await sleep(50);
  // "never started" only when the process really quit; alive but silent means this tool is broken, not the app
  if (!s.out.includes('listening') && s.exited === null) { p.kill('SIGKILL'); throw new Error('server neither started nor quit within 10 s'); }
  s.started = s.out.includes('listening');
  return s;
}

// ---------- Chrome, driven over the DevTools protocol (Node 22 has WebSocket built in) ----------
async function openChrome() {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-chrome-'));
  const p = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', 'about:blank']);
  const url = await new Promise((res, rej) => { let buf = ''; p.stderr.on('data', d => { buf += d; const m = /DevTools listening on (ws:\S+)/.exec(buf); if (m) res(m[1]); }); p.on('exit', () => rej(new Error('Chrome exited: ' + buf))); });
  const ws = new WebSocket(url);
  await new Promise(r => ws.addEventListener('open', r, { once: true }));
  let id = 0; const wait = new Map(), listeners = new Set();
  ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && wait.has(m.id)) { wait.get(m.id)(m); wait.delete(m.id); } else listeners.forEach(l => l(m)); });
  const send = (method, params = {}, sessionId) => new Promise((res, rej) => { const i = ++id; wait.set(i, m => m.error ? rej(new Error(method + ': ' + m.error.message)) : res(m.result)); ws.send(JSON.stringify({ id: i, method, params, sessionId })); });
  return { send, listeners, close: () => { ws.close(); p.kill('SIGKILL'); fs.rmSync(profile, { recursive: true, force: true }); } };
}

async function visit(chrome, port, creds) {
  const { browserContextId } = await chrome.send('Target.createBrowserContext'); // fresh cookies every run
  const { targetId } = await chrome.send('Target.createTarget', { url: 'about:blank', browserContextId });
  const { sessionId } = await chrome.send('Target.attachToTarget', { targetId, flatten: true });
  const S = (m, p) => Promise.race([chrome.send(m, p, sessionId), sleep(10000).then(() => { throw new Error('Chrome did not answer ' + m); })]);
  // a page still waiting for its first answer blocks scripts and screenshots: give up after 3 s and say so
  const tryS = (m, p) => Promise.race([chrome.send(m, p, sessionId), sleep(3000).then(() => null)]).catch(() => null);
  const reqs = new Map(), consoleLines = [];
  let loaded = false;
  const on = m => {
    if (m.sessionId !== sessionId) return;
    const p = m.params;
    if (m.method === 'Network.requestWillBeSent' && p.request.url.startsWith(`http://127.0.0.1:${port}/`) && !p.request.url.endsWith('/favicon.ico') && !reqs.has(p.requestId)) reqs.set(p.requestId, { method: p.request.method, path: new URL(p.request.url).pathname, result: 'no answer yet' });
    if (m.method === 'Network.responseReceived' && reqs.has(p.requestId)) reqs.get(p.requestId).result = String(p.response.status);
    if (m.method === 'Network.loadingFailed' && reqs.has(p.requestId)) reqs.get(p.requestId).result = p.errorText;
    if (m.method === 'Runtime.exceptionThrown') consoleLines.push((p.exceptionDetails.exception?.description || p.exceptionDetails.text).split('\n')[0]);
    if (m.method === 'Runtime.consoleAPICalled' && p.type === 'error') consoleLines.push(p.args.map(a => a.value ?? a.description).join(' '));
    if (m.method === 'Log.entryAdded' && p.entry.level === 'error' && !String(p.entry.url).endsWith('/favicon.ico')) consoleLines.push(p.entry.text);
    if (m.method === 'Page.loadEventFired') loaded = true;
  };
  chrome.listeners.add(on);
  try {
    await Promise.all(['Page.enable', 'Runtime.enable', 'Network.enable', 'Log.enable'].map(m => S(m)));
    await S('Emulation.setDeviceMetricsOverride', { width: 900, height: 600, deviceScaleFactor: 1, mobile: false });
    S('Page.navigate', { url: `http://127.0.0.1:${port}/` }).catch(() => {}); // not awaited: a page the server never answers would wait forever
    for (let t = 0; t < 60 && !loaded; t++) await sleep(50);
    const before = (await tryS('Runtime.evaluate', { expression: 'document.body ? document.body.innerText.trim() : ""', returnByValue: true }))?.result.value || '';
    // a person typing and pressing Sign in; this is outside every function under test
    const js = `(() => { const f = document.querySelector('#login'); if (!f) return false; f.email.value = ${JSON.stringify(creds.email)}; f.password.value = ${JSON.stringify(creds.password)}; f.querySelector('button').click(); return true; })()`;
    const pressed = (await tryS('Runtime.evaluate', { expression: js, returnByValue: true }))?.result.value === true;
    await sleep(WAIT_MS);
    const look = (await tryS('Runtime.evaluate', { expression: '({ text: document.body ? document.body.innerText.trim() : "", url: location.href })', returnByValue: true }))?.result.value || { text: '', url: '' };
    const pic = await tryS('Page.captureScreenshot', { format: 'jpeg', quality: 72 });
    const shot = pic && Buffer.from(pic.data, 'base64');
    const requests = [...reqs.values()].filter((q, i, all) => all.findIndex(o => o.method === q.method && o.path === q.path) === i); // a retry of the same request counts once
    return { pressed, before, ...look, requests, console: [...new Set(consoleLines)], shot };
  } finally {
    chrome.listeners.delete(on);
    await chrome.send('Target.disposeBrowserContext', { browserContextId }).catch(() => {});
  }
}

// ---------- one run: copy, break one function, run, look ----------
async function run(chrome, fn, mode, scenario) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-break-'));
  fs.cpSync(APP, dir, { recursive: true });
  if (fn) {
    const f = path.join(dir, fn.file), src = fs.readFileSync(f, 'utf8');
    fs.writeFileSync(f, src.slice(0, fn.start) + MODES[mode](fn) + src.slice(fn.end));
  }
  const server = await startServer(dir);
  try {
    const seen = await visit(chrome, server.port, SCENARIOS[scenario]);
    const aliveAfter = server.exited === null && await fetch(`http://127.0.0.1:${server.port}/`, { signal: AbortSignal.timeout(1000) }).then(r => r.ok, () => false);
    const name = seen.shot && crypto.createHash('sha1').update(seen.shot).digest('hex').slice(0, 12) + '.jpg'; // identical screens share one file
    if (name) fs.writeFileSync(path.join(OUT, 'shots', name), seen.shot);
    return {
      server: !server.started ? 'never started' : server.exited !== null ? 'crashed' : aliveAfter ? 'running' : 'not answering',
      serverLog: [...server.out.split('\n').filter(l => l && !l.startsWith('listening') && !l.includes('/favicon.ico')), ...server.err.split('\n').filter(l => l.trim() && !/^\s+at |^Node\.js v/.test(l))]
        .join('\n').replaceAll('file://' + fs.realpathSync(dir) + '/', '').replaceAll('file://' + dir + '/', '').split('\n').slice(0, 12).join('\n'),
      pressed: seen.pressed, before: seen.before, text: seen.text, browserError: seen.url.startsWith('chrome-error:'),
      requests: seen.requests, console: seen.console, shot: name ? 'shots/' + name : null,
    };
  } finally {
    server.p.kill('SIGKILL');
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// What the person sees, in one line, compared with the working version.
function screenOf(r, base) {
  if (r.browserError) return { kind: 'down', say: 'Browser error page: ' + r.text.split('\n')[0] };
  if (!r.text && r.requests.some(q => q.path === '/' && q.result === 'no answer yet')) return { kind: 'hang', say: 'Blank page that never finishes loading' };
  if (!r.text) return { kind: 'blank', say: 'Blank screen' };
  if (r.text === base.text) return { kind: 'same', say: 'Looks normal: no visible change' };
  if (r.text.includes('Signing in…')) return { kind: 'stuck', say: 'Still stuck on “Signing in…” after 3 s' };
  const old = new Set([...base.text.split('\n'), ...r.before.split('\n')]); // only what is new on screen
  const extra = r.text.split('\n').filter(l => l.trim() && !old.has(l)).join(' · ');
  return { kind: 'changed', say: 'Shows: ' + (extra || r.text.split('\n')[0]) };
}

// ---------- main ----------
fs.rmSync(path.join(OUT, 'shots'), { recursive: true, force: true });
fs.mkdirSync(path.join(OUT, 'shots'), { recursive: true });
const fns = FILES.flatMap(functionsIn);
const chrome = await openChrome();
const result = { measuredAt: new Date().toISOString(), waitMs: WAIT_MS, scenarios: SCENARIOS, functions: {}, baseline: {} };
try {
  for (const sc of Object.keys(SCENARIOS)) result.baseline[sc] = await run(chrome, null, null, sc);
  // self-check: the unbroken app must work, or every comparison below is meaningless
  assert.ok(result.baseline.right.text.includes('Welcome back, Asha'), 'working app signs in: ' + result.baseline.right.text);
  assert.ok(result.baseline.wrong.text.includes('Wrong email or password'), 'working app rejects a wrong password: ' + result.baseline.wrong.text);
  for (const sc of Object.keys(SCENARIOS)) result.baseline[sc].screen = { kind: 'same', say: sc === 'right' ? 'Welcome back, Asha' : 'Wrong email or password' };

  const jobs = fns.filter(f => !process.env.ONLY || (f.file + '#' + f.name).includes(process.env.ONLY)).flatMap(fn => Object.keys(MODES).flatMap(mode => Object.keys(SCENARIOS).map(sc => ({ fn, mode, sc }))));
  let done = 0;
  const worker = async () => { for (let j; (j = jobs.shift());) {
    const id = j.fn.file + '#' + j.fn.name;
    const r = await run(chrome, j.fn, j.mode, j.sc).catch(e => { throw new Error(`${id} ${j.mode} ${j.sc}: ${e.message}`); });
    r.screen = screenOf(r, result.baseline[j.sc]);
    const F = (result.functions[id] ||= { file: j.fn.file, name: j.fn.name, line: j.fn.line, code: j.fn.code, runs: {} });
    (F.runs[j.mode] ||= {})[j.sc] = r;
    process.stdout.write(`\r${++done} runs`);
  } };
  await Promise.all([1, 2, 3, 4].map(worker));
} finally { chrome.close(); }

fs.writeFileSync(path.join(OUT, 'captures.json'), JSON.stringify(result, null, 1));
console.log(`\n${fns.length} functions measured. Summary (right password):`);
for (const [id, F] of Object.entries(result.functions)) console.log(id.padEnd(30), Object.entries(F.runs).map(([m, r]) => `${m}: ${r.right.screen.kind}/${r.right.server}`).join('  '));
