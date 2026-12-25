// Multi-process start:  WEB_CONCURRENCY=4 node src/cluster.js     (npm run start:cluster)
// Node runs your JavaScript on ONE CPU core. This starts one worker per core so a 4-core server handles about 4x the traffic.
// All workers share the same SQLite files (WAL mode lets many readers and one writer work at the same time).
import cluster from 'node:cluster';
import os from 'node:os';

const wanted = Number(process.env.WEB_CONCURRENCY || os.availableParallelism?.() || os.cpus().length);
if (wanted <= 1) {
  await import('./index.js');
} else if (cluster.isPrimary) {
  const { migrate } = await import('./db/migrate.js');
  migrate();                                                       // one process migrates the main school first; schools are migrated when first opened
  console.log(`primary ${process.pid}: starting ${wanted} workers`);
  for (let i = 0; i < wanted; i++) cluster.fork();
  cluster.on('exit', (w, code, sig) => {
    if (shuttingDown) return;
    console.error(`worker ${w.process.pid} stopped (${sig || code}); starting a new one`);
    setTimeout(() => cluster.fork(), 500);
  });
  let shuttingDown = false;
  const stop = () => { shuttingDown = true; for (const w of Object.values(cluster.workers)) w.process.kill('SIGTERM'); setTimeout(() => process.exit(0), 11_000).unref(); };
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
} else {
  await import('./index.js');
}
