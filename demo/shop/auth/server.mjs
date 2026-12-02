import http from 'node:http';
import fs from 'node:fs';
import { findUser, checkPassword, userById } from './users.mjs';
import { createSession, readSession } from './session.mjs';

const PUBLIC = new URL('./public/', import.meta.url);
const PORT = Number(process.env.PORT) || 3000;

const server = http.createServer((req, res) => {
  res.on('finish', () => console.log(req.method, req.url, res.statusCode));
  if (req.method === 'GET' && req.url === '/') return sendFile(res, 'login.html', 'text/html');
  if (req.method === 'GET' && req.url === '/app.js') return sendFile(res, 'app.js', 'text/javascript');
  if (req.method === 'POST' && req.url === '/login') return handleLogin(req, res);
  if (req.method === 'GET' && req.url === '/me') return handleMe(req, res);
  sendJson(res, 404, { error: 'Not found' });
});
server.listen(PORT, () => console.log(`listening on http://localhost:${PORT}`));

async function handleLogin(req, res) {
  try {
    const { email, password } = JSON.parse(await readBody(req));
    const user = findUser(email);
    if (!user || !checkPassword(user, password)) return sendJson(res, 401, { error: 'Wrong email or password' });
    const token = createSession(user.id);
    res.setHeader('Set-Cookie', `sid=${token}; HttpOnly; SameSite=Lax; Path=/`);
    sendJson(res, 200, { ok: true });
  } catch (err) {
    console.error(err);
    sendJson(res, 500, { error: 'Something went wrong' });
  }
}

function handleMe(req, res) {
  const user = userById(readSession(req.headers.cookie));
  if (!user) return sendJson(res, 401, { error: 'Not signed in' });
  sendJson(res, 200, { name: user.name, email: user.email });
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => { body += chunk; if (body.length > 10000) reject(new Error('Body too large')); });
    req.on('end', () => resolve(body));
    req.on('error', reject);
  });
}

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function sendFile(res, name, type) {
  res.writeHead(200, { 'Content-Type': type });
  res.end(fs.readFileSync(new URL(name, PUBLIC)));
}
