import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { config } from './config.js';

/**
 * Serves the React build, and the public marketing website with proper search-engine support.
 *
 *  - The marketing pages (/, /features, /contact, ...) are pre-rendered to real HTML at build time (client/scripts/prerender.mjs),
 *    so crawlers and social-media bots see headings, text, meta tags and structured data without running JavaScript.
 *  - /sitemap.xml, /robots.txt and /llms.txt are generated from that list, using SITE_URL (or the address the visitor used).
 *  - Everything behind the sign-in (the app) is marked noindex so Google only lists the public site.
 *  - Hashed files in /assets are cached for a year; the HTML is revalidated.
 */
const PLACEHOLDER = '%SITE_URL%';
const dist = config.clientDist;
const pagesDir = path.join(dist, '_pages');

export const siteBase = (req) => config.siteUrl || `${req.protocol}://${req.get('host')}`;

function readManifest() {
  try { return JSON.parse(fs.readFileSync(path.join(pagesDir, 'manifest.json'), 'utf8')); } catch { return null; }
}

export function mountSite(app) {
  if (!fs.existsSync(path.join(dist, 'index.html'))) return false;       // API-only mode (the dev server serves the client)
  const manifest = readManifest();
  const shell = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
  const pages = new Map();                                              // url path -> html with placeholders
  for (const p of manifest?.pages || []) { try { pages.set(p.path, fs.readFileSync(path.join(pagesDir, p.file), 'utf8')); } catch { /* skip a page that failed to build */ } }

  // ---- crawler files ---------------------------------------------------------------------------------------------
  app.get('/robots.txt', (req, res) => {
    res.type('text/plain').set('Cache-Control', 'public, max-age=3600').send([
      'User-agent: *', 'Allow: /', 'Disallow: /api/', 'Disallow: /login', 'Disallow: /reset-password', 'Disallow: /forgot-password', 'Disallow: /apply/track', 'Disallow: /kiosk', '',
      `Sitemap: ${siteBase(req)}/sitemap.xml`, '',
    ].join('\n'));
  });
  app.get('/sitemap.xml', (req, res) => {
    const base = siteBase(req);
    const urls = [...pages.keys()].map((p) => { const m = manifest.pages.find((x) => x.path === p); return `  <url><loc>${base}${p === '/' ? '/' : p}</loc><lastmod>${m.lastmod}</lastmod><changefreq>${m.changefreq || 'monthly'}</changefreq><priority>${m.priority ?? 0.6}</priority></url>`; });
    res.type('application/xml').set('Cache-Control', 'public, max-age=3600').send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`);
  });
  app.get('/llms.txt', (req, res) => {
    const base = siteBase(req);
    res.type('text/plain').set('Cache-Control', 'public, max-age=3600').send([
      '# VIDYORA', '', '> VIDYORA is a school management system (ERP) for single schools and groups of schools with many branches: admissions, attendance, fees, exams and report cards, lesson plans, HR and payroll, transport, notices and parent communication.', '',
      '## Pages', ...(manifest?.pages || []).map((p) => `- [${p.title}](${base}${p.path}): ${p.description}`), '',
    ].join('\n'));
  });

  // ---- pre-rendered public pages -------------------------------------------------------------------------------------
  const cache = new Map();
  const sendPage = (p) => (req, res) => {
    const base = siteBase(req);
    const key = `${p}|${base}`;
    let html = cache.get(key);
    if (!html) { html = pages.get(p).split(PLACEHOLDER).join(base); if (cache.size < 50) cache.set(key, html); }
    res.type('html').set('Cache-Control', 'public, max-age=300, stale-while-revalidate=86400').send(html);
  };
  for (const p of pages.keys()) { app.get(p, sendPage(p)); if (p !== '/') app.get(`${p}/`, (req, res) => res.redirect(301, p)); }

  // ---- static files --------------------------------------------------------------------------------------------------
  app.use('/_pages', (_q, res) => res.status(404).end());
  app.use(express.static(dist, {
    index: false, maxAge: '1d', etag: true,
    setHeaders(res, file) { if (/[\\/]assets[\\/]/.test(file)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable'); },
  }));

  // ---- the application shell for every other path (client-side routing). Not for search engines. ----------------------
  app.get('*', (_q, res) => {
    res.type('html').set({ 'Cache-Control': 'no-cache', 'X-Robots-Tag': 'noindex, nofollow' }).send(shell);
  });
  return true;
}
