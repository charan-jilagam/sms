import { Worker } from 'node:worker_threads';
import os from 'node:os';
import bcrypt from 'bcryptjs';

/**
 * bcrypt is deliberately slow (~60 ms per check). bcryptjs is pure JavaScript, so doing it on the main thread freezes the whole
 * server for that long, and a morning rush of sign-ins would queue every other request behind it.
 * verifyPassword() runs the check on a small pool of worker threads instead, so the API stays responsive.
 * Hashes are ordinary bcrypt hashes, so existing passwords keep working.
 */
const SIZE = Math.max(1, Math.min(4, Number(process.env.PASSWORD_WORKERS || (os.cpus().length > 2 ? 2 : 1))));
let workers = null, rr = 0, seq = 0;
const pending = new Map();

function start() {
  workers = Array.from({ length: SIZE }, () => {
    const w = new Worker(new URL('./password-worker.js', import.meta.url));
    w.on('message', ({ id, ok, value, error }) => { const p = pending.get(id); if (!p) return; pending.delete(id); ok ? p.resolve(value) : p.reject(new Error(error)); });
    w.on('error', (e) => { for (const [id, p] of pending) { if (p.w === w) { pending.delete(id); p.reject(e); } } workers = null; });
    w.unref();   // after the listeners: adding a 'message' listener would otherwise keep the process alive
    return w;
  });
}
function ask(msg) {
  return new Promise((resolve, reject) => {
    try { if (!workers) start(); } catch { return resolve(msg.op === 'hash' ? bcrypt.hashSync(msg.pw, msg.cost || 10) : bcrypt.compareSync(msg.pw, msg.hash)); }   // threads unavailable: fall back to the main thread
    const id = ++seq; const w = workers[rr++ % workers.length];
    pending.set(id, { resolve, reject, w });
    w.postMessage({ id, ...msg });
  });
}
export const verifyPassword = (pw, hash) => ask({ op: 'compare', pw, hash });
export const hashPasswordAsync = (pw, cost = 10) => ask({ op: 'hash', pw, cost });
