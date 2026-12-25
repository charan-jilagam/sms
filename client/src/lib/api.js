const KEY = 'erp_token';
export const getToken = () => localStorage.getItem(KEY);
export const setToken = (t) => (t ? localStorage.setItem(KEY, t) : localStorage.removeItem(KEY));

// Which school (typed / chosen on the sign-in page) and which branch the signed-in admin is looking at.
const read = (k) => { try { return localStorage.getItem(k) || ''; } catch { return ''; } };
const write = (k, v) => { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch { /* storage unavailable */ } };
export const getSchool = () => read('vidyora_school');
export const setSchool = (c) => write('vidyora_school', c);
export const getBranch = () => read('vidyora_branch');
export const setBranch = (b) => write('vidyora_branch', b == null ? '' : String(b));
/** Headers every request carries: the school (for pages used before sign-in) and the branch filter. */
function scopeHeaders(signedIn) {
  const h = {};
  const sc = getSchool(); if (sc && !signedIn) h['X-School'] = sc;
  const br = getBranch(); if (br && signedIn) h['X-Branch-Id'] = br;
  return h;
}

export class ApiError extends Error {
  constructor(message, status, details) { super(message); this.status = status; this.details = details; }
}

async function request(method, path, body, isForm) {
  const t = getToken();
  const headers = scopeHeaders(!!t);
  if (t) headers.Authorization = `Bearer ${t}`;
  if (body && !isForm) headers['Content-Type'] = 'application/json';
  let res;
  try {
    res = await fetch(`/api${path}`, { method, headers, body: body ? (isForm ? body : JSON.stringify(body)) : undefined });
  } catch {
    throw new ApiError('Cannot reach the server. Check your connection and try again.', 0);
  }
  let data = null;
  const ct = res.headers.get('content-type') || '';
  if (ct.includes('application/json')) data = await res.json().catch(() => null);
  if (!res.ok) {
    const msg = data?.error || `Request failed (${res.status})`;
    // The branch this browser remembered was closed or removed: forget it and show the whole school again.
    if (res.status === 400 && /Unknown or inactive branch/i.test(msg)) { setBranch(''); window.dispatchEvent(new CustomEvent('vidyora:branch-reset')); }
    if (res.status === 401 || (res.status === 403 && /account is|awaiting|deactivated/i.test(msg) && t)) window.dispatchEvent(new CustomEvent('erp:logout', { detail: msg }));
    throw new ApiError(msg, res.status, data?.details);
  }
  return data;
}

export const api = {
  get: (p) => request('GET', p),
  post: (p, b = {}) => request('POST', p, b),
  put: (p, b = {}) => request('PUT', p, b),
  del: (p) => request('DELETE', p),
  upload: (p, formData) => request('POST', p, formData, true),
  /** Fetch a protected binary (e.g. a student photo) as a Blob, sending the auth header. */
  async blob(path) {
    const res = await fetch(`/api${path}`, { headers: { Authorization: `Bearer ${getToken()}`, ...scopeHeaders(true) } });
    if (!res.ok) throw new ApiError('Not available', res.status);
    return res.blob();
  },
  /** Download a protected file (CSV exports, receipts, question papers) */
  async download(path, filename) {
    const res = await fetch(`/api${path}`, { headers: { Authorization: `Bearer ${getToken()}`, ...scopeHeaders(true) } });
    if (!res.ok) throw new ApiError((await res.json().catch(() => ({}))).error || 'Download failed', res.status);
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  },
};
