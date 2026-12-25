# Performance, scaling and deployment notes

## What was wrong, and what changed
VIDYORA's server is Node + SQLite. Every request handler runs synchronously on one thread, so a single slow request (about 100 ms of CPU) holds up everyone behind it. The fixes target exactly that.

| Change | Effect |
|---|---|
| 8 new indexes (migration `010_performance_indexes.sql`) | attendance, fees, lessons and notification queries stop scanning whole tables |
| Version-guarded response cache (`utils/cache.js`) on 36 read endpoints | repeated reads are served from memory. The cache is keyed by school, user or role, branch, date and URL, and is invalidated by any write to the database, so it never serves stale data |
| Uniform `/tracking` rewritten with pre-aggregated joins | about 45 s to about 20 ms at 6,000 students |
| Fee dues JSON list capped (default 500 rows, `limit` up to 5000) | the CSV export is still complete and totals still cover everyone. The screen shows a notice when the list is truncated |
| Password check moved to worker threads | sign-ins no longer freeze the server for everyone else |
| gzip compression, `Cache-Control` on public pages and `/assets` | smaller downloads, fewer repeat requests |
| Rate limits, per-school connection LRU, slow-query and slow-request logs | protects against abuse, bounds memory, shows where time goes |
| Cluster mode (`npm run start:cluster`, `WEB_CONCURRENCY=N`) | uses every CPU core. Cron jobs run on worker 1 only |
| Tables render 100 rows at a time | big lists no longer freeze the browser |

## Measured results
Test data: 6,024 students, 12,060 users, 463,552 attendance rows, 20,000 audit rows. Machine: 2 CPU cores, load generator running on the same machine. 50 concurrent connections, 4 seconds per scenario, rate limits off.

| Scenario | Before (req/s, median) | After (req/s, median) |
|---|---|---|
| Admin dashboard | 21 req/s, 5.1 s | 858 req/s, 54 ms |
| Fees (admin) | 60 req/s | 1,077 req/s |
| Students list | 378 req/s | 1,278 req/s |
| Fee dues | 3.7 s | 808 req/s, 59 ms |
| Uniform tracking | 45 s | about 20 ms |
| Sign-in (bcrypt, deliberately slow) | 87 req/s | 57 req/s with 50 simultaneous sign-ins (1.1 s each) |

Zero errors in all 18 scenarios after the changes. With `WEB_CONCURRENCY=2`, sign-in rose to 80 req/s and most reads were within about 10% of single process, because the load generator was competing for the same two cores. Expect cluster mode to help more on a dedicated server.

Sign-in cost is bcrypt by design (it makes stolen passwords hard to crack). 50 people signing in at the same second is unusual; schools sign in spread over the morning.

## Run the tests yourself
```bash
cd server
DB_PATH=/tmp/load/l.db node src/db/seed.js
DB_PATH=/tmp/load/l.db node scripts/load-seed.js 6000 90        # students, days of attendance
DB_PATH=/tmp/load/l.db RATE_LIMIT=off ENABLE_CRON=0 PORT=4400 node src/index.js &
node scripts/loadtest.mjs --url http://localhost:4400 --c 50 --d 4 --max-p95 500
```
`--only dashboard-admin,students-list` runs selected scenarios, `--json` prints machine-readable output and `--max-p95` makes the command fail if any scenario is slower, so it can run in CI. Never set `RATE_LIMIT=off` in production.

## Production checklist
1. Set `SITE_URL=https://your-domain` (canonical links, sitemap and social cards depend on it).
2. Put nginx, Caddy or a CDN in front. Terminate HTTPS there, set `TRUST_PROXY=1`, and let it cache `/assets/*` (already `immutable`).
3. Run `npm run start:cluster` with `WEB_CONCURRENCY` equal to your CPU cores.
4. Keep the SQLite files on SSD/NVMe and back them up (Backups screen). Watch the log for `[slow-sql]` and `[slow-req]`.
5. Set `CONTACT_TO_EMAIL`, `BREVO_API_KEY` and `EMAIL_FROM` so website enquiries are e-mailed. They are always saved under **Website Enquiries** for the group owner.

## Limits to know about
- Rate limits and the cache are per process. With N workers the real limit is about N times higher. That is fine for abuse protection and cache correctness (the cache checks the database version on every hit).
- SQLite allows one writer at a time per school database. Thousands of users spread across many schools scale well because each school has its own file. A single school with many thousands of simultaneous writers (for example 3,000 teachers marking attendance in the same minute) would eventually need a client-server database such as PostgreSQL.
- Scale out further by running more servers, each owning a subset of schools.

## SEO checklist (after you deploy)
1. Set `SITE_URL`, open `/sitemap.xml` and `/robots.txt` and check the address is right.
2. Add the site to Google Search Console (domain property), submit `https://your-domain/sitemap.xml`, and use URL Inspection on the home page.
3. Add it to Bing Webmaster Tools too.
4. Test the home page with Google's Rich Results Test (Organization, SoftwareApplication and FAQ markup) and PageSpeed Insights.
5. Share the link once in a chat app or social post to confirm the preview card (`og-image.png`).
6. Have a lawyer review the privacy policy page before launch.
Only `/`, `/features`, `/contact` and `/privacy` are indexable. Every other route is sent with `X-Robots-Tag: noindex`.
