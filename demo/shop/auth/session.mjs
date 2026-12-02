import { randomBytes } from 'node:crypto';

const sessions = new Map(); // shortcut: kept in memory and lost on restart; a real shop stores them in a database

export function createSession(userId) {
  const token = randomBytes(24).toString('hex');
  sessions.set(token, userId);
  return token;
}

export function readSession(cookie) {
  const token = /(?:^|;\s*)sid=([^;]+)/.exec(cookie || '')?.[1];
  return token ? sessions.get(token) : undefined;
}
