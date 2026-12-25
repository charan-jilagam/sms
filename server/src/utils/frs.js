import { getSetting } from '../db/index.js';
import { currentTenant } from '../db/index.js';
import { config } from '../config.js';
import { bad } from './http.js';

/**
 * Client for the face-recognition service (https://github.com/charan-jilagam/face-recognition-system).
 * The browser never talks to it directly: Vidyora's server does, so the API key stays on the server.
 * Per school: Settings `frs_url`, `secret.frs_api_key`.
 */
export function frsConfig() {
  // The server's .env (FRS_URL / FRS_API_KEY) wins; a school can still set its own in Settings when .env has none.
  if (config.frs.url) return { url: config.frs.url, key: config.frs.apiKey, fromEnv: true };
  const url = (getSetting('frs_url') || '').trim().replace(/\/+$/, '');
  if (!url) return null;
  return { url, key: getSetting('secret.frs_api_key') || '', fromEnv: false };
}
export function validateFrsUrl(u) {
  let p; try { p = new URL(u); } catch { throw bad('Face-recognition URL is not a valid address'); }
  if (!['http:', 'https:'].includes(p.protocol)) throw bad('Face-recognition URL must start with http:// or https://');
  if (p.username || p.password) throw bad('Do not put a user name or password in the URL; use the API key field');
  return p.toString().replace(/\/+$/, '');
}

/** Person code used inside the FRS. Other schools sharing one FRS get their own prefix so codes can never collide. */
export const personPrefix = () => (currentTenant().code === config.defaultSchoolCode ? '' : `${currentTenant().code}-`);
export const personCodeOf = (biometricCode) => `${personPrefix()}${biometricCode}`;
/** The employee-side code for an FRS person_code, or null when it belongs to someone else's school. */
export function stripPrefix(personCode) {
  const p = personPrefix(); const c = String(personCode || '');
  if (!p) return c || null;
  return c.toLowerCase().startsWith(p.toLowerCase()) ? c.slice(p.length) : null;
}

async function call(path, init = {}, ms = 20000) {
  const c = frsConfig(); if (!c) throw bad('Face recognition is not set up yet. Ask the school admin to add the service address in Biometric settings.');
  let res;
  try { res = await fetch(`${c.url}${path}`, { ...init, headers: { ...(init.headers || {}), ...(c.key ? { 'X-API-Key': c.key } : {}) }, signal: AbortSignal.timeout(ms) }); }
  catch (e) { const err = new Error(`The face-recognition service could not be reached (${e.name === 'TimeoutError' ? 'timed out' : 'connection failed'})`); err.status = 503; throw err; }
  let data = null; try { data = await res.json(); } catch { /* non-JSON */ }
  if (!res.ok) {
    const keyProblem = res.status === 401 || res.status === 403;
    const err = new Error(keyProblem
      ? (c.key ? 'The face-recognition service rejected the API key. FRS_API_KEY in the VIDYORA server .env must be exactly the FRS_API_KEY the face service was started with.'
        : 'The face-recognition service needs an API key. Set FRS_API_KEY in the VIDYORA server .env (the same value the face service runs with).')
      : typeof data?.detail === 'string' ? data.detail : `Face-recognition service answered ${res.status}`);
    err.status = res.status === 401 || res.status === 403 ? 502 : (res.status >= 500 ? 502 : 400); err.upstream = res.status; throw err; }
  return data;
}

const asBlob = (buf, mime = 'image/jpeg') => new Blob([buf], { type: mime });
export const health = () => call('/api/health', {}, 8000);
/** Everyone enrolled in the face service: [{ id, person_code, name, embedding_count }]. */
export const listPersons = () => call('/api/persons', {}, 15000);
/** The face-service record of one person code, or null. */
export async function findPerson(personCode) {
  const all = await listPersons();
  return (all || []).find((p) => String(p.person_code).toLowerCase() === String(personCode).toLowerCase()) || null;
}
/** Removes a person and every face template stored for them. Returns false when they were not there. */
export async function removePerson(personCode) {
  const p = await findPerson(personCode); if (!p) return false;
  await call(`/api/persons/${p.id}`, { method: 'DELETE' }, 20000);
  return true;
}
/** Proves the API key is accepted (the health route is open, the persons route is not). */
export const checkKey = () => call('/api/persons', {}, 10000);

/** -> { faces: [{ person_code, similarity, is_known, ... }], gallery_empty } */
export function recognize(buf, mime, threshold = null) {
  const fd = new FormData(); fd.append('file', asBlob(buf, mime), 'frame.jpg');
  return call(`/api/recognize${threshold ? `?threshold=${encodeURIComponent(threshold)}` : ''}`, { method: 'POST', body: fd });
}
/** files: [{ buf, mime, name }] - name the pose, e.g. front.jpg / left_45.jpg. */
export function enroll(personCode, name, files) {
  const fd = new FormData(); fd.append('person_code', personCode); fd.append('name', name);
  files.forEach((f, i) => fd.append('files', asBlob(f.buf, f.mime), f.name || `front${i ? `_${i}` : ''}.jpg`));
  return call('/api/persons', { method: 'POST', body: fd }, 60000);
}
