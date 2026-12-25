import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Load server/.env (real environment variables always win)
try { process.loadEnvFile(path.join(root, '.env')); } catch { /* no .env file - fine */ }
const env = process.env;
const isProd = env.NODE_ENV === 'production';

if (isProd && (!env.JWT_SECRET || env.JWT_SECRET.length < 24)) {
  console.error('FATAL: set JWT_SECRET (24+ chars) in production');
  process.exit(1);
}

export const config = {
  root,
  isProd,
  port: Number(env.PORT || 4000),
  jwtSecret: env.JWT_SECRET || 'dev-only-secret-do-not-use-in-production',
  jwtExpiresIn: env.JWT_EXPIRES_IN || env.JWT_EXPIRE || '12h',
  dbPath: env.DB_PATH ? (env.DB_PATH === ':memory:' ? ':memory:' : path.resolve(root, env.DB_PATH)) : path.join(root, 'data', 'school.db'),
  uploadDir: path.resolve(root, env.UPLOAD_DIR || 'uploads'),
  backupDir: path.resolve(root, env.BACKUP_DIR || 'data/backups'),
  // Public URL of the web app, used in e-mail links (password reset, account welcome).
  appUrl: (env.APP_URL || env.FRONTEND_URL || (env.CORS_ORIGIN || '').split(',')[0] || 'http://localhost:5173').replace(/\/+$/, ''),
  corsOrigin: (env.CORS_ORIGIN || env.FRONTEND_URL || 'http://localhost:5173').split(',').map((s) => s.trim()),
  paymentProvider: env.PAYMENT_PROVIDER || (env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET ? 'razorpay' : 'mock'),
  razorpay: { keyId: env.RAZORPAY_KEY_ID || '', keySecret: env.RAZORPAY_KEY_SECRET || '' },
  brevoApiKey: env.BREVO_API_KEY || '',
  emailFrom: env.EMAIL_FROM || env.EMAIL_USER || '',
  textbee: { apiKey: env.TEXTBEE_API_KEY || '', deviceId: env.TEXTBEE_DEVICE_ID || '' },
  smsCountryCode: env.SMS_DEFAULT_COUNTRY_CODE || '+91',
  enableCron: env.ENABLE_CRON === '1',            // scheduler is OFF unless ENABLE_CRON=1
  // ---- VIDYORA multi-school -------------------------------------------------------------------------------
  // Every school (tenant) has its own SQLite file; the group registry lives in platform.db next to the default school's DB.
  defaultSchoolCode: (env.DEFAULT_SCHOOL_CODE || 'main').toLowerCase(),
  platformDbPath: env.DB_PATH === ':memory:' ? ':memory:' : path.join(path.dirname(env.DB_PATH ? path.resolve(root, env.DB_PATH) : path.join(root, 'data', 'school.db')), 'platform.db'),
  schoolsDir: path.join(path.dirname(env.DB_PATH && env.DB_PATH !== ':memory:' ? path.resolve(root, env.DB_PATH) : path.join(root, 'data', 'school.db')), 'schools'),
  platformAdmin: { email: env.PLATFORM_ADMIN_EMAIL || '', password: env.PLATFORM_ADMIN_PASSWORD || '' },
  // Face-recognition service (https://github.com/charan-jilagam/face-recognition-system). When set here it applies to every school.
  frs: { url: (env.FRS_URL || '').trim().replace(/\/+$/, ''), apiKey: env.FRS_API_KEY || '' },
  publicSchoolList: env.PUBLIC_SCHOOL_LIST !== '0',  // show the school picker on the login page
  timezone: env.SCHOOL_TZ || env.TZ || 'Asia/Kolkata',
  // ---- scale / deployment ---------------------------------------------------------------------------------
  siteUrl: (env.SITE_URL || '').trim().replace(/\/+$/, ''),         // public address of the website, e.g. https://www.vidyora.app (used for canonical links, sitemap, social cards)
  contactTo: env.CONTACT_TO_EMAIL || env.PLATFORM_ADMIN_EMAIL || '',  // where "Contact us" enquiries are e-mailed
  workers: Math.max(0, Number(env.WEB_CONCURRENCY || 0)),             // >1 starts that many server processes (cluster mode); 0/1 = a single process
  trustProxy: env.TRUST_PROXY ?? '1',                                 // number of proxies in front of the app (nginx / load balancer)
  slowSqlMs: Number(env.SLOW_SQL_MS ?? 250),       // log SQL statements slower than this many ms (0 = off)
  clientDist: path.resolve(root, '..', 'client', 'dist'),
};
