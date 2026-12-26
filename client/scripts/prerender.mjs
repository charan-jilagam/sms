// Pre-renders the public pages (/, /features, /contact, /privacy) into dist/_pages/*.html.
// The server (server/src/site.js) serves these files and swaps %SITE_URL% for the real address.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = path.resolve(import.meta.dirname, '..');
const dist = path.join(root, 'dist');
const ssrDir = path.join(root, 'dist-ssr');
const ssrFile = fs.readdirSync(ssrDir).find((f) => /^entry-server\.(m?js)$/.test(f));
const { render, PAGES, headHtml } = await import(pathToFileURL(path.join(ssrDir, ssrFile)).href);

const template = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
const manifest = JSON.parse(fs.readFileSync(path.join(dist, '.vite', 'manifest.json'), 'utf8'));
const site = Object.values(manifest).find((e) => e.src === 'src/site/SiteApp.jsx');
const preload = site ? [`<link rel="modulepreload" crossorigin href="/${site.file}" />`, ...(site.css || []).map((c) => `<link rel="stylesheet" crossorigin href="/${c}" />`)].join('\n    ') : '';

const outDir = path.join(dist, '_pages');
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

const out = [];
for (const page of PAGES) {
  const body = render(page.path);
  let html = template.replace(/<!--seo:start-->[\s\S]*?<!--seo:end-->/, `${headHtml(page)}\n    ${preload}`);
  html = html.replace('<!--app-html-->', body);
  if (html.includes('<!--app-html-->') || !html.includes('application/ld+json')) throw new Error(`prerender failed for ${page.path}`);
  const file = page.path === '/' ? 'index.html' : `${page.path.slice(1)}.html`;
  fs.writeFileSync(path.join(outDir, file), html);
  out.push({ path: page.path, file, title: page.title, description: page.description, changefreq: page.changefreq, priority: page.priority, lastmod: new Date().toISOString().slice(0, 10) });
  console.log(`prerendered ${page.path} -> _pages/${file} (${(html.length / 1024).toFixed(1)} KB)`);
}
fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify({ pages: out }, null, 1));
