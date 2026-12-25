import React from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import './styles.css';

// The public website (/, /features, /contact, /privacy) is pre-rendered to HTML by the server so search engines can read it.
// A visitor who is not signed in gets only that small bundle (and hydrates the existing HTML); everyone else loads the full app.
const SITE_PATHS = ['/', '/features', '/contact', '/privacy'];
const path = window.location.pathname.replace(/\/+$/, '') || '/';
let signedIn = false;
try { signedIn = !!localStorage.getItem('erp_token'); } catch { /* storage unavailable */ }
const rootEl = document.getElementById('root');

async function start() {
  if (SITE_PATHS.includes(path) && !signedIn) {
    const { default: SiteApp } = await import('./site/SiteApp.jsx');
    const tree = <React.StrictMode><BrowserRouter><SiteApp /></BrowserRouter></React.StrictMode>;
    if (rootEl.hasChildNodes()) hydrateRoot(rootEl, tree); else createRoot(rootEl).render(tree);
  } else {
    rootEl.textContent = '';                                   // drop the pre-rendered page: the app takes over
    const [{ default: App }, { AuthProvider }, { ToastProvider }] = await Promise.all([import('./App.jsx'), import('./lib/auth.jsx'), import('./components/ui.jsx')]);
    createRoot(rootEl).render(
      <React.StrictMode>
        <BrowserRouter><AuthProvider><ToastProvider><App /></ToastProvider></AuthProvider></BrowserRouter>
      </React.StrictMode>,
    );
  }
  // No CSS transitions while the first screen is being painted; they come back after two frames.
  requestAnimationFrame(() => requestAnimationFrame(() => document.documentElement.classList.remove('no-anim')));
}
start();
