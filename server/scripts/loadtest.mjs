// Dependency-free HTTP load test for the School ERP API.
//   node scripts/loadtest.mjs [--url http://localhost:4000] [--c 50] [--d 10] [--school main] [--only dashboard,students] [--json out.json]
// Signs in once per role, then hammers each scenario with --c concurrent keep-alive connections for --d seconds and prints
// requests/second, latency percentiles and error counts. Exit code 1 if any scenario has errors or p95 above --max-p95 (ms).
import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > -1 ? process.argv[i + 1] : d; };
const BASE = new URL(arg('url', 'http://localhost:4000'));
const C = Number(arg('c', 50)), D = Number(arg('d', 10)), SCHOOL = arg('school', 'main');
const ONLY = (arg('only', '') || '').split(',').filter(Boolean), MAX_P95 = Number(arg('max-p95', 0));
const lib = BASE.protocol === 'https:' ? https : http;
const agent = new lib.Agent({ keepAlive: true, maxSockets: C * 2 });

function call(method, path, { token, body, headers = {} } = {}) {
  return new Promise((resolve) => {
    const data = body ? JSON.stringify(body) : null;
    const t0 = process.hrtime.bigint();
    const req = lib.request({ agent, hostname: BASE.hostname, port: BASE.port, path, method, headers: { 'accept-encoding': 'gzip', ...(data ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers } }, (res) => {
      let n = 0; res.on('data', (c) => { n += c.length; });
      res.on('end', () => resolve({ status: res.statusCode, ms: Number(process.hrtime.bigint() - t0) / 1e6, bytes: n, headers: res.headers }));
    });
    req.on('error', () => resolve({ status: 0, ms: Number(process.hrtime.bigint() - t0) / 1e6, bytes: 0, headers: {} }));
    req.setTimeout(30000, () => req.destroy());
    if (data) req.write(data); req.end();
  });
}
async function login(identifier, password) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify({ identifier, password, school: SCHOOL });
    const req = lib.request({ hostname: BASE.hostname, port: BASE.port, path: '/api/auth/login', method: 'POST', headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } }, (res) => {
      let s = ''; res.on('data', (c) => (s += c)); res.on('end', () => { try { const j = JSON.parse(s); j.token ? resolve(j.token) : reject(new Error(`login ${identifier}: ${s}`)); } catch (e) { reject(e); } });
    }); req.on('error', reject); req.end(data);
  });
}

const tok = {};
const pct = (a, p) => a[Math.min(a.length - 1, Math.floor(a.length * p))] ?? 0;
async function scenario(name, make) {
  if (ONLY.length && !ONLY.includes(name)) return null;
  const lat = []; let errors = 0, bytes = 0, done = 0; const codes = {};
  const end = Date.now() + D * 1000;
  await Promise.all(Array.from({ length: C }, async (_, w) => {
    let i = w;
    while (Date.now() < end) {
      const r = await make(i++); done++; lat.push(r.ms); bytes += r.bytes; codes[r.status] = (codes[r.status] || 0) + 1;
      if (r.status === 0 || r.status >= 400) errors++;
    }
  }));
  lat.sort((a, b) => a - b);
  return { name, rps: +(done / D).toFixed(0), p50: +pct(lat, 0.5).toFixed(1), p95: +pct(lat, 0.95).toFixed(1), p99: +pct(lat, 0.99).toFixed(1), max: +(lat[lat.length - 1] || 0).toFixed(0), errors, kb: +(bytes / done / 1024).toFixed(1), codes };
}

const get = (path, role) => () => call('GET', path, { token: tok[role] });
const today = new Date().toISOString().slice(0, 10);
const SCENARIOS = () => [
  ['health', () => call('GET', '/api/health')],
  ['public-schools', () => call('GET', '/api/public/schools')],
  ['login', (i) => call('POST', '/api/auth/login', { body: { identifier: `ldst${(i % 5000) + 1}@students.local`, password: 'Load@12345', school: SCHOOL } })],
  ['dashboard-admin', get('/api/dashboard', 'admin')],
  ['dashboard-teacher', get('/api/dashboard', 'teacher')],
  ['dashboard-parent', get('/api/dashboard', 'parent')],
  ['students-list', get('/api/students?limit=50&page=2', 'admin')],
  ['students-search', (i) => call('GET', `/api/students?q=Load%20Student%20${(i % 900) + 100}`, { token: tok.admin })],
  ['classes', get('/api/classes', 'admin')],
  ['attendance-class', get(`/api/attendance/class/1?date=${today}`, 'teacher')],
  ['fees-admin', get('/api/fees/invoices?limit=50', 'admin')],
  ['fees-dues', get('/api/fees/dues', 'finance')],
  ['fees-transactions', get('/api/fees/transactions', 'finance')],
  ['lessons-week', get('/api/lessons/week?class_id=1', 'teacher')],
  ['notifications', get('/api/notifications', 'parent')],
  ['announcements', get('/api/announcements', 'parent')],
  ['audit', get('/api/system/audit?limit=50', 'admin')],
  ['reports-fees', get('/api/reports/fee-collection', 'admin')],
];

const results = [];
try {
  tok.admin = await login('admin@school.test', 'Admin@123'); tok.teacher = await login('anita@school.test', 'Teacher@123');
  tok.finance = await login('finance@school.test', 'Finance@123'); tok.parent = await login('9000000001', 'Parent@123');
} catch (e) { console.error('Could not sign in with the demo accounts:', e.message); process.exit(2); }
console.log(`Load test ${BASE.origin}  ${C} connections x ${D}s per scenario\n`);
console.log('scenario'.padEnd(20), 'req/s'.padStart(7), 'p50 ms'.padStart(8), 'p95 ms'.padStart(8), 'p99 ms'.padStart(8), 'max ms'.padStart(8), 'KB/resp'.padStart(8), 'errors'.padStart(7), ' codes');
for (const [name, fn] of SCENARIOS()) {
  const r = await scenario(name, fn); if (!r) continue; results.push(r);
  console.log(r.name.padEnd(20), String(r.rps).padStart(7), String(r.p50).padStart(8), String(r.p95).padStart(8), String(r.p99).padStart(8), String(r.max).padStart(8), String(r.kb).padStart(8), String(r.errors).padStart(7), ' ', JSON.stringify(r.codes));
}
if (arg('json')) fs.writeFileSync(arg('json'), JSON.stringify({ at: new Date().toISOString(), c: C, d: D, results }, null, 2));
const bad = results.filter((r) => r.errors > 0 && r.name !== 'login' || (MAX_P95 && r.p95 > MAX_P95));
if (bad.length) { console.log(`\nFAILED: ${bad.map((b) => b.name).join(', ')}`); process.exit(1); }
process.exit(0);
