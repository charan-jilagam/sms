// VIDYORA: face service address/key from .env, camera guidance for automatic capture, second demo school.
process.env.DB_PATH = ':memory:';
process.env.ENABLE_CRON = '0';
process.env.NODE_ENV = 'test';
process.env.UPLOAD_DIR = (await import('node:fs')).mkdtempSync((await import('node:path')).join((await import('node:os')).tmpdir(), 'vidyora3-uploads-'));

import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
const http = (await import('node:http')).default;

// A fake face-recognition service that behaves like the real one: the key is required on /api/persons and /api/recognize.
const KEY = 'test-frs-key-0123456789';
const frs = { faces: [], reject: false, keys: [] };
const frsServer = http.createServer((req, res) => {
  req.resume(); req.on('end', () => {
    res.setHeader('Content-Type', 'application/json'); frs.keys.push(req.headers['x-api-key']);
    if (req.url.startsWith('/api/health')) return res.end('{"status":"ok"}');
    if (frs.reject || req.headers['x-api-key'] !== KEY) { res.statusCode = 401; return res.end('{"detail":"Invalid or missing API key."}'); }
    if (req.url.startsWith('/api/persons')) return res.end('[]');
    if (req.url.startsWith('/api/recognize')) return res.end(JSON.stringify({ faces: frs.faces, gallery_empty: true }));
    res.statusCode = 404; res.end('{}');
  });
});
await new Promise((r) => frsServer.listen(0, '127.0.0.1', r));
process.env.FRS_URL = `http://127.0.0.1:${frsServer.address().port}/`;
process.env.FRS_API_KEY = KEY;

const { migrate } = await import('../src/db/migrate.js');
const { db } = await import('../src/db/index.js');
const { seedDemo } = await import('../src/db/seed.js');
const { createApp } = await import('../src/app.js');
const { judgeFace } = await import('../src/routes/biometric.js');

let server, base; let admin, teacher;
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('fake-jpeg-body')]);
async function call(method, path, token, body) {
  const res = await fetch(base + path, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body && !(body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}) }, body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await res.json(); } catch { /* */ } return { status: res.status, data };
}
const frame = (w = 480, h = 360) => { const fd = new FormData(); fd.append('image', new Blob([JPG], { type: 'image/jpeg' }), 'f.jpg'); fd.append('w', w); fd.append('h', h); return fd; };
before(async () => {
  migrate({ quiet: true }); db.transaction(seedDemo)();
  server = createApp().listen(0); await new Promise((r) => server.once('listening', r)); base = `http://127.0.0.1:${server.address().port}`;
  admin = (await call('POST', '/api/auth/login', null, { identifier: 'admin@school.test', password: 'Admin@123', school: 'main' })).data.token;
  teacher = (await call('POST', '/api/auth/login', null, { identifier: 'anita@school.test', password: 'Teacher@123', school: 'main' })).data.token;
});
after(() => { server.close(); frsServer.closeAllConnections?.(); frsServer.close(); });

test('face service address and key come from .env and cannot be overridden or leaked', async () => {
  const c = await call('GET', '/api/biometric/config', admin);
  assert.equal(c.data.from_env, true); assert.equal(c.data.has_api_key, true);
  assert.equal(c.data.frs_url, process.env.FRS_URL.replace(/\/+$/, ''));
  assert.ok(!JSON.stringify(c.data).includes(KEY), 'the key is never sent to the browser');
  const put = await call('PUT', '/api/biometric/config', admin, { frs_url: 'http://evil.example', api_key: 'x' });
  assert.equal(put.status, 200); assert.equal(put.data.frs_url, c.data.frs_url, 'the .env address stays in force');
  const st = await call('GET', '/api/biometric/status', admin);
  assert.equal(st.data.reachable, true); assert.equal(st.data.key_ok, true); assert.ok(frs.keys.includes(KEY));
});

test('a rejected key gives an actionable message instead of a bare 401', async () => {
  frs.reject = true;
  const st = await call('GET', '/api/biometric/status', admin);
  frs.reject = false;
  assert.equal(st.data.reachable, false); assert.match(st.data.error, /FRS_API_KEY/); assert.match(st.data.error, /\.env/);
});

test('camera guidance: auto-capture only when one face is the right size and centred', async () => {
  const at = async (faces) => { frs.faces = faces; return (await call('POST', '/api/biometric/guide', teacher, frame())).data; };
  assert.equal((await at([])).ready, false);
  assert.match((await at([])).hint, /No face/);
  assert.match((await at([{ bbox: [100, 80, 200, 180], det_score: 0.9 }, { bbox: [250, 80, 350, 180], det_score: 0.9 }])).hint, /one person/i);
  assert.match((await at([{ bbox: [220, 160, 280, 220], det_score: 0.9 }])).hint, /closer/i);
  assert.match((await at([{ bbox: [20, 10, 460, 350], det_score: 0.9 }])).hint, /further back/i);
  assert.match((await at([{ bbox: [10, 100, 130, 260], det_score: 0.9 }])).hint, /Centre/i);
  assert.match((await at([{ bbox: [160, 90, 320, 270], det_score: 0.4 }])).hint, /still|light/i);
  const good = await at([{ bbox: [160, 90, 320, 270], det_score: 0.95 }]);
  assert.equal(good.ready, true); assert.equal(good.hint, null); assert.equal(good.faces, 1);
  assert.deepEqual(good.box.map((n) => +n.toFixed(2)), [0.33, 0.25, 0.67, 0.75]);
});

test('guidance input is validated and closed to parents and anonymous callers', async () => {
  assert.equal((await call('POST', '/api/biometric/guide', null, frame())).status, 401);
  const parent = (await call('POST', '/api/auth/login', null, { identifier: '9000000001', password: 'Parent@123', school: 'main' })).data.token;
  assert.equal((await call('POST', '/api/biometric/guide', parent, frame())).status, 403);
  const noDims = new FormData(); noDims.append('image', new Blob([JPG], { type: 'image/jpeg' }), 'f.jpg');
  assert.equal((await call('POST', '/api/biometric/guide', teacher, noDims)).status, 400);
  const notImg = new FormData(); notImg.append('image', new Blob(['hello'], { type: 'text/plain' }), 'f.txt'); notImg.append('w', 100); notImg.append('h', 100);
  assert.equal((await call('POST', '/api/biometric/guide', teacher, notImg)).status, 400);
});

test('judgeFace thresholds', () => {
  assert.equal(judgeFace([{ bbox: [100, 50, 200, 170], det_score: 0.9 }], 400, 300).ready, true);
  assert.equal(judgeFace([], 400, 300).faces, 0);
});
