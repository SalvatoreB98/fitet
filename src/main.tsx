import React from 'react';
import ReactDOM from 'react-dom/client';
import 'bootstrap/dist/css/bootstrap.min.css';
import './styles/bootstrap-icons-subset.css';
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/inter/latin-700.css';
import '@fontsource/poppins/latin-300.css';
import '@fontsource/poppins/latin-400.css';
import '@fontsource/poppins/latin-500.css';
import '@fontsource/poppins/latin-600.css';
import '@fontsource/poppins/latin-700.css';
import './index.css';
import './transitions.css';
import { App } from './App';
import { registerServiceWorker } from './services/pushNotifications';
import { initDelegatedClickTracking } from './utils/analyticsTracker';
import {
  consumePendingNotificationNavigation,
  navigateToNotificationUrl,
} from './utils/notificationNavigation';
import {
  syncClientCacheOnLanding,
  initBackgroundCacheVersionCheck,
} from './utils/cacheSync';

// Se dopo un nuovo deploy un chunk lazy vecchio non esiste più sul server,
// ricarica una sola volta la pagina per scaricare il nuovo index.html e i nuovi asset.
const RELOAD_COOLDOWN_MS = 15_000;
const tryReloadOnStaleChunk = () => {
  try {
    const last = Number(sessionStorage.getItem('fitet_chunk_reload_at') || '0');
    const now = Date.now();
    if (now - last < RELOAD_COOLDOWN_MS) return;
    sessionStorage.setItem('fitet_chunk_reload_at', String(now));
    window.location.reload();
  } catch {
    window.location.reload();
  }
};

window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault();
  tryReloadOnStaleChunk();
});

window.addEventListener('unhandledrejection', (event) => {
  const msg = String((event.reason && (event.reason.message || event.reason)) || '');
  if (
    msg.includes('Failed to fetch dynamically imported module') ||
    msg.includes('Importing a module script failed')
  ) {
    event.preventDefault();
    tryReloadOnStaleChunk();
  }
});

// Registra il service worker per le Web Push Notifications (PWA).
// È idempotente e non blocca il rendering dell'app.
registerServiceWorker().catch(() => undefined);
initDelegatedClickTracking();

async function bootstrap(): Promise<void> {
  // 1. Controlla all'atterraggio se il server ha invalidato la cache (es. nuove classifiche):
  //    in tal caso svuota localStorage/sessionStorage dei dati cachati prima del mount di React.
  await Promise.all([
    syncClientCacheOnLanding({ timeoutMs: 2200, reloadIfChanged: false }),
    (async () => {
      // Su alcune piattaforme (es. PWA iOS) il click sulla notifica apre lo
      // start_url: recuperiamo l'URL reale salvato dal service worker prima di
      // inizializzare lo stato della SPA.
      try {
        const pendingUrl = await consumePendingNotificationNavigation();
        if (pendingUrl) {
          navigateToNotificationUrl(pendingUrl, 'replace');
        }
      } catch {
        // Ignora: l'app deve avviarsi comunque.
      }
    })(),
  ]);

  initBackgroundCacheVersionCheck();

  ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );
}

void bootstrap();
