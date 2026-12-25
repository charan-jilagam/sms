import { renderToString } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import SiteApp from './site/SiteApp.jsx';
export { PAGES, headHtml } from './site/content.js';

/** Renders one public page to an HTML string (used at build time by scripts/prerender.mjs). */
export function render(url) {
  return renderToString(<StaticRouter location={url}><SiteApp /></StaticRouter>);
}
