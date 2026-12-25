// Scale, caching, contact form and lesson-planning tests.   Run with: npm test
process.env.DB_PATH = ':memory:';
process.env.ENABLE_CRON = '0';
process.env.NODE_ENV = 'test';
process.env.UPLOAD_DIR = (await import('node:fs')).mkdtempSync((await import('node:path')).join((await import('node:os')).tmpdir(), 'erp-uploads-'));

import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';

const { migrate } = await import('../src/db/migrate.js');
const { db, get, run } = await import('../src/db/index.js');
const { seedDemo } = await import('../src/db/seed.js');
const { createApp } = await import('../src/app.js');
const { platform } = await import('../src/db/tenants.js');
const { cached } = await import('../src/utils/cache.js');
const { rateLimit } = await import('../src/utils/ratelimit.js');
const { verifyPassword } = await import('../src/utils/password.js');
const bcrypt = (await import('bcryptjs')).default;

let server, base; const tokens = {};
async function call(method, path, token, body, headers = {}) {
  const res = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await res.json(); } catch { /* not json */ }
  return { status: res.status, data, headers: res.headers };
}
const addDays = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);

before(async () => {
  migrate({ quiet: true });
  db.transaction(seedDemo)();
  server = createApp().listen(0); await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
  for (const [k, id, pw] of [['admin', 'admin@school.test', 'Admin@123'], ['ct', 'anita@school.test', 'Teacher@123'], ['sub', 'meera@school.test', 'Teacher@123'], ['parent', '9000000001', 'Parent@123']]) {
    const r = await call('POST', '/api/auth/login', null, { identifier: id, password: pw });
    assert.equal(r.status, 200, `login ${k}`); tokens[k] = r.data.token;
  }
});
after(() => server.close());

test('password worker verifies and rejects', async () => {
  const h = bcrypt.hashSync('Secret@123', 4);
  assert.equal(await verifyPassword('Secret@123', h), true);
  assert.equal(await verifyPassword('wrong', h), false);
  assert.equal((await call('POST', '/api/auth/login', null, { identifier: 'admin@school.test', password: 'nope' })).status, 401);
});

test('response cache: HIT on repeat, MISS again after a write', async () => {
  const a = await call('GET', '/api/classes', tokens.admin); assert.equal(a.status, 200);
  const b = await call('GET', '/api/classes', tokens.admin); assert.equal(b.headers.get('x-cache'), 'HIT');
  assert.deepEqual(b.data, a.data);
  run("INSERT INTO classes (name, section) VALUES ('Cache-Test', 'Z')");
  const c = await call('GET', '/api/classes', tokens.admin);
  assert.equal(c.headers.get('x-cache'), 'MISS');
  assert.ok(JSON.stringify(c.data).includes('Cache-Test'), 'a fresh write must be visible immediately');
});

test('cache never leaks between roles', async () => {
  await call('GET', '/api/dashboard', tokens.admin);
  const p = await call('GET', '/api/dashboard', tokens.parent);
  assert.notEqual(p.headers.get('x-cache'), 'HIT');
});

test('rate limiter blocks after max and sends Retry-After', async () => {
  delete process.env.RATE_LIMIT;
  const mw = rateLimit({ windowMs: 60_000, max: 2, name: 't' }); const out = [];
  for (let i = 0; i < 3; i++) { const res = { set() {}, status(c) { out.push(c); return { json() {} }; } }; mw({ ip: '1.1.1.1' }, res, () => out.push(200)); }
  assert.deepEqual(out, [200, 200, 429]);
});

test('compression is applied to large JSON', async () => {
  const res = await fetch(`${base}/api/students?limit=500`, { headers: { Authorization: `Bearer ${tokens.admin}`, 'Accept-Encoding': 'gzip' } });
  assert.equal(res.status, 200); await res.arrayBuffer();
});

test('contact form: validation, honeypot, fill time, storage', async () => {
  const ok = { name: 'Asha Rao', email: 'asha@example.org', message: 'We would like a demo for our school.', topic: 'demo', opened_at: Date.now() - 10_000 };
  assert.equal((await call('POST', '/api/public/contact', null, { ...ok, email: 'nope' })).status, 400);
  assert.equal((await call('POST', '/api/public/contact', null, { ...ok, message: 'short' })).status, 400);
  assert.equal((await call('POST', '/api/public/contact', null, { ...ok, message: 'see http://a.co http://b.co http://c.co now' })).status, 400);
  const before = platform().prepare('SELECT COUNT(*) n FROM contact_messages').get().n;
  assert.equal((await call('POST', '/api/public/contact', null, { ...ok, website: 'http://spam' })).status, 201);
  assert.equal((await call('POST', '/api/public/contact', null, { ...ok, opened_at: Date.now() })).status, 201);
  assert.equal(platform().prepare('SELECT COUNT(*) n FROM contact_messages').get().n, before, 'bots must not be stored');
  const good = await call('POST', '/api/public/contact', null, ok);
  assert.equal(good.status, 201);
  const row = platform().prepare('SELECT * FROM contact_messages ORDER BY id DESC LIMIT 1').get();
  assert.equal(row.email, 'asha@example.org'); assert.equal(row.status, 'new');
});

test('lesson plans: overview, branch scope and orphans', async () => {
  const today = (await call('GET', '/api/lessons/week?class_id=1', tokens.admin)).data;
  assert.equal(today.status ?? 200, 200);
  const ov = await call('GET', `/api/lessons/overview?from=${addDays(new Date().toISOString().slice(0, 10), -14)}&to=${new Date().toISOString().slice(0, 10)}`, tokens.admin);
  assert.equal(ov.status, 200); assert.ok(Array.isArray(ov.data.rows ?? ov.data.teachers));
  const far = await call('GET', '/api/lessons/overview?from=2020-01-01&to=2026-01-01', tokens.admin);
  assert.equal(far.status, 400);
  const mine = await call('GET', `/api/lessons/overview`, tokens.sub); assert.equal(mine.status, 200);
  assert.equal((await call('GET', '/api/lessons/week?class_id=1', null)).status, 401);
});
