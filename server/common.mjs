import {createHash} from 'node:crypto';

export const DAY = 86400000;
export const HOUR = 3600000;
export const ROOT = new URL('../', import.meta.url||'file:///server/common.mjs');
export const hash = value => createHash('sha256').update(typeof value === 'string' ? value : JSON.stringify(value)).digest('hex');
export const iso = time => new Date(time).toISOString();
export const nowIso = () => iso(Date.now());
export const num = v => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null;
export function setting(name, fallback, min, max) {
  const n = Number(process.env[name] ?? fallback);
  return Number.isInteger(n) ? Math.min(max, Math.max(min,n)) : fallback;
}
export class Problem extends Error {
  constructor(status, message, choices = []) { super(message); this.status = status; this.choices = choices; }
}
export function safeUrl(s) {
  try {
    const u = new URL(s);
    if (u.protocol !== 'https:' || u.username || u.password || u.port || [...u.searchParams.keys()].some(k => /key|secret|credential/i.test(k))) return null;
    return u.href;
  } catch { return null; }
}
export function addressBytes(s) {
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,90}$/.test(s)) return 0;
  const chars = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  let n=0n;
  for (const c of s) n=n*58n+BigInt(chars.indexOf(c));
  const leading=(s.match(/^1*/)||[''])[0].length;
  return leading+(n===0n?0:Math.ceil(n.toString(16).length/2));
}
export function publicError(error) {
  return error instanceof Problem ? error.message : 'The investigation could not be completed. Try again or open a recorded Frame.';
}
