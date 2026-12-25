import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import fs from 'node:fs';
import path from 'node:path';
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

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(helmet({ contentSecurityPolicy: false, crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(cors({ origin: config.corsOrigin, credentials: false }));
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_q, res) => res.json({ ok: true, time: new Date().toISOString(), db: !!get('SELECT 1 x') }));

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

  // Serve the built React app from the same port when available (production)
  if (fs.existsSync(path.join(config.clientDist, 'index.html'))) {
    app.use(express.static(config.clientDist));
    app.get('*', (_q, res) => res.sendFile(path.join(config.clientDist, 'index.html')));
  }
  app.use(errorHandler);
  return app;
}
