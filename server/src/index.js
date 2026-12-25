import cluster from 'node:cluster';
import { config } from './config.js';
import { migrate } from './db/migrate.js';
import { createApp } from './app.js';
import { startCron } from './jobs/index.js';
import { get, db } from './db/index.js';

// With WEB_CONCURRENCY > 1 the primary (src/cluster.js) migrates once and each worker serves requests; the scheduler runs on worker 1 only.
const isWorker = cluster.isWorker;
if (!isWorker) migrate();                                        // schools are migrated when they are first opened (safe with several processes)
const app = createApp();
const tasks = !isWorker || cluster.worker.id === 1 ? startCron() : [];
const server = app.listen(config.port, () => {
  console.log(`School ERP API listening on http://localhost:${config.port}${isWorker ? ` (worker ${cluster.worker.id}, pid ${process.pid})` : ''}`);
  if (!isWorker && !get("SELECT 1 x FROM users WHERE role = 'admin' LIMIT 1")) console.log('No admin account yet. Run:  npm run seed   (demo data)  or  npm run seed -- --minimal');
});
// Keep-alive longer than the usual 60 s idle timeout of load balancers, or they reuse a socket the server already closed.
server.keepAliveTimeout = 65_000; server.headersTimeout = 66_000;
const stop = () => {
  tasks.forEach((t) => t.stop());
  try { db.pragma('optimize'); } catch { /* ignore */ }          // refresh query-planner statistics
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 10_000).unref();
};
process.on('SIGINT', stop); process.on('SIGTERM', stop);
void config;
