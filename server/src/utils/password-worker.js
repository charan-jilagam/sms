import { parentPort } from 'node:worker_threads';
import bcrypt from 'bcryptjs';

parentPort.on('message', ({ id, op, pw, hash, cost }) => {
  try { parentPort.postMessage({ id, ok: true, value: op === 'hash' ? bcrypt.hashSync(pw, cost || 10) : bcrypt.compareSync(pw, hash) }); }
  catch (e) { parentPort.postMessage({ id, ok: false, error: e.message }); }
});
