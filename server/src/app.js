import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import { config } from './config.js';
import { get } from './db/index.js';
import { authenticate, errorHandler } from './middleware/auth.js';
import auth from './routes/auth.js';
import users from './routes/users.js';
import students from './routes/students.js';
import academic from './routes/academic.js';
import attendance from './routes/attendance.js';
import exams from './routes/exams.js';
import fees from './routes/fees.js';
import finance from './routes/finance.js';
import reports from './routes/reports.js';
import requests from './routes/requests.js';
import comms from './routes/comms.js';
import transport from './routes/transport.js';
import hr from './routes/hr.js';
import system from './routes/system.js';
import dashboard from './routes/dashboard.js';
import admissions from './routes/admissions.js';
import publicRoutes from './routes/public.js';
import branches from './routes/branches.js';
import staffing from './routes/staffing.js';
import biometric from './routes/biometric.js';
import care from './routes/care.js';
import uniforms from './routes/uniforms.js';
import activities from './routes/activities.js';
import lessons from './routes/lessons.js';
import papers from './routes/papers.js';
import platformRoutes from './routes/platform.js';
import broadcasts from './routes/broadcasts.js';
import { rateLimit } from './utils/ratelimit.js';
import { stats as cacheStats, cacheSize } from './utils/cache.js';
import { mountSite } from './site.js';

const proxy = (v) => (v === 'true' ? true : v === 'false' ? false : Number.isNaN(Number(v)) ? v : Number(v));

export function createApp() {
  const app = express();
  app.set('trust proxy', proxy(config.trustProxy));
  app.disable('x-powered-by');
  app.use(helmet({ contentSecurityPolicy: false, crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(compression({ threshold: 1024 }));            // JSON / HTML / JS / CSS shrink 70-90 %: far less bandwidth, faster pages on mobile networks
  app.use(cors({ origin: config.corsOrigin, credentials: false }));
  app.use(express.json({ limit: '1mb' }));

  // Slow-request log: anything over SLOW_REQUEST_MS (default 1500) is printed, so problems are visible without a profiler.
  const slowMs = Number(process.env.SLOW_REQUEST_MS ?? 1500);
  if (slowMs > 0) app.use((req, res, next) => {
    const t0 = process.hrtime.bigint();
    res.on('finish', () => { const ms = Number(process.hrtime.bigint() - t0) / 1e6; if (ms >= slowMs) console.warn(`[slow-request] ${ms.toFixed(0)}ms ${req.method} ${req.originalUrl.split('?')[0]} -> ${res.statusCode}`); });
    next();
  });

  // API answers are private and must be revalidated (ETag makes that a cheap 304); public routes below set their own caching.
  app.use('/api', (_q, res, next) => { res.set('Cache-Control', 'private, no-cache'); next(); });
  // Abuse protection. The limits are generous because a whole school often shares ONE public IP address (school Wi-Fi / NAT).
  app.use('/api/auth', rateLimit({ windowMs: 5 * 60_000, max: 400, name: 'auth', message: 'Too many sign-in attempts from this network. Please wait a few minutes.' }));
  app.use('/api/public', rateLimit({ windowMs: 60_000, max: 600, name: 'public' }));
  app.use('/api', rateLimit({ windowMs: 60_000, max: 1800, name: 'api', key: (req) => (req.headers.authorization || '').slice(-32) || req.ip }));   // per signed-in session

  app.get('/api/health', (_q, res) => res.json({ ok: true, time: new Date().toISOString(), db: !!get('SELECT 1 x'), pid: process.pid, uptime: Math.round(process.uptime()), cache: { ...cacheStats, entries: cacheSize() } }));

  app.use('/api/public', publicRoutes);      // school picker, logo, branding: no sign-in needed
  app.use('/api/platform', platformRoutes);
  app.use('/api/broadcasts', broadcasts);    // flyers / short videos / notices shared by the group owner  // group owner console (create / suspend / enter schools)
  app.use('/api/auth', auth);
  app.use('/api/branches', branches);
  app.use('/api/care', care);               // health, growth, medical camps
  app.use('/api/uniforms', uniforms);
  app.use('/api/lessons', lessons);
  app.use('/api/qpapers', papers);        // question bank + paper builder (the older /api/papers is the file-upload list)
  app.use('/api/activities', activities);
  app.use('/api/biometric', biometric);      // face / device punches for staff
  app.use('/api/users', users);
  app.use('/api/students', students);
  app.use('/api', academic);          // classes, subjects, periods, timetable
  app.use('/api/attendance', attendance);
  app.use('/api', exams);             // exams, marks, results, papers
  app.use('/api/fees', fees);
  app.use('/api/finance', finance);
  app.use('/api/reports', reports);
  app.use('/api', requests);          // leaves, change-requests
  app.use('/api', comms);             // announcements, diary, tickets, community, notifications
  app.use('/api/transport', transport);
  app.use('/api/hr', staffing);              // shifts, punches, live board, alerts, letters (falls through to hr for the rest)
  app.use('/api/hr', hr);
  app.use('/api/dashboard', dashboard);
  app.use('/api/system', system);
  app.use('/api/admissions', admissions);

  app.use('/api', (_q, res) => res.status(404).json({ error: 'Endpoint not found' }));

  // The React app + the pre-rendered public website (SEO pages, sitemap, robots.txt) from the same port in production
  mountSite(app);
  app.use(errorHandler);
  return app;
}
