import { clearAllVenueCache } from './venueCache';
import { clearPhotoCache } from './photoCache';
import { clearClientApiCaches } from '../services/api';

export const CLIENT_CACHE_VERSION_KEY = 'fitet_client_cache_version';
export const CACHE_PURGED_EVENT = 'fitet-cache-purged';

const SESSION_KEYS_TO_KEEP = new Set<string>([
  'fitet_traffic_source_sent',
  'fitet_chunk_reload_at',
]);

const LOCAL_CACHE_EXACT_KEYS = [
  'fitet_my_profile_snapshot',
  'fitet_my_society_info',
  'fitet_my_society_detect_failed',
  'fitet_favorite_championships_meta',
];

const LOCAL_CACHE_PREFIXES = [
  'fitet_venue_cache_',
  'h2h_pred_',
  'team_match_pred_',
];

interface ServerCacheVersionResponse {
  version?: string;
  updatedAt?: string;
  reason?: string;
}

function hasAnyCachedClientData(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k) continue;
      if (LOCAL_CACHE_EXACT_KEYS.includes(k)) return true;
      if (LOCAL_CACHE_PREFIXES.some((p) => k.startsWith(p))) return true;
    }
  } catch {
    // ignore storage access errors
  }
  return false;
}

/**
 * Svuota tutti i dati cachati da localStorage, sessionStorage e memoria API
 * preservando le preferenze personali dell'utente (profilo collegato, preferiti,
 * tema, regione, sottoscrizioni push).
 */
export function clearClientDataCaches(): void {
  if (typeof window === 'undefined') return;

  // 1. Venue cache (manifest + tutte le chiavi fitet_venue_cache_*)
  try {
    clearAllVenueCache();
  } catch {
    // ignore
  }

  // 2. Sweep chiavi dati in localStorage (venue orfane, predizioni AI, snapshot profilo/società)
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key) continue;
      if (
        LOCAL_CACHE_EXACT_KEYS.includes(key) ||
        LOCAL_CACHE_PREFIXES.some((prefix) => key.startsWith(prefix))
      ) {
        keysToRemove.push(key);
      }
    }
    for (const key of keysToRemove) {
      localStorage.removeItem(key);
    }
  } catch {
    // ignore
  }

  // 3. SessionStorage: foto cache + eventuali chiavi cache temporanee di sessione
  try {
    clearPhotoCache();
    const sessionKeysToRemove: string[] = [];
    for (let i = 0; i < sessionStorage.length; i++) {
      const key = sessionStorage.key(i);
      if (!key) continue;
      if (SESSION_KEYS_TO_KEEP.has(key)) continue;
      if (key.startsWith('fitet_')) {
        sessionKeysToRemove.push(key);
      }
    }
    for (const key of sessionKeysToRemove) {
      sessionStorage.removeItem(key);
    }
  } catch {
    // ignore
  }

  // 4. Cache in-memory delle API client
  clearClientApiCaches();
}

/**
 * Controlla all'atterraggio il flag globale `/api/cache-version` sul server.
 * Se il server segnala una nuova versione (es. dopo aggiornamento classifiche o pulizia admin),
 * svuota automaticamente localStorage/sessionStorage dei dati cachati prima del mount dell'app.
 */
export async function syncClientCacheOnLanding(options?: {
  timeoutMs?: number;
  reloadIfChanged?: boolean;
}): Promise<{ updated: boolean; version: string | null }> {
  if (typeof window === 'undefined') return { updated: false, version: null };

  let storedVersion: string | null = null;
  try {
    storedVersion = localStorage.getItem(CLIENT_CACHE_VERSION_KEY);
  } catch {
    return { updated: false, version: null };
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { updated: false, version: storedVersion };
  }

  const timeoutMs = options?.timeoutMs ?? 2200;
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch('/api/cache-version', {
      cache: 'no-store',
      signal: controller.signal,
    });
    window.clearTimeout(timer);

    if (!res.ok) {
      return { updated: false, version: storedVersion };
    }

    const payload = (await res.json()) as ServerCacheVersionResponse;
    const serverVersion = payload?.version ? String(payload.version).trim() : null;
    if (!serverVersion) {
      return { updated: false, version: storedVersion };
    }

    if (storedVersion !== serverVersion) {
      const shouldPurge = storedVersion !== null || hasAnyCachedClientData();
      if (shouldPurge) {
        clearClientDataCaches();
      }
      try {
        localStorage.setItem(CLIENT_CACHE_VERSION_KEY, serverVersion);
      } catch {
        // ignore quota errors
      }

      if (shouldPurge) {
        console.info(
          `[CacheSync] Cache locale aggiornata alla versione ${serverVersion}${
            payload.reason ? ` (${payload.reason})` : ''
          }`
        );
        window.dispatchEvent(
          new CustomEvent(CACHE_PURGED_EVENT, {
            detail: { version: serverVersion, reason: payload.reason },
          })
        );
        if (options?.reloadIfChanged) {
          window.location.reload();
        }
        return { updated: true, version: serverVersion };
      }
    }

    return { updated: false, version: serverVersion };
  } catch {
    window.clearTimeout(timer);
    return { updated: false, version: storedVersion };
  }
}

let visibilityListenerRegistered = false;
let lastVisibilityCheckAt = 0;
const VISIBILITY_CHECK_THROTTLE_MS = 5 * 60 * 1000; // max 1 check ogni 5 minuti

/**
 * Ricontrolla il flag quando una PWA/tab lasciata aperta torna in primo piano,
 * così anche gli utenti che non ricaricano mai la pagina ricevono i nuovi dati.
 */
export function initBackgroundCacheVersionCheck(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined' || visibilityListenerRegistered) {
    return;
  }
  visibilityListenerRegistered = true;

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    const now = Date.now();
    if (now - lastVisibilityCheckAt < VISIBILITY_CHECK_THROTTLE_MS) return;
    lastVisibilityCheckAt = now;

    void syncClientCacheOnLanding({ timeoutMs: 3000, reloadIfChanged: true });
  });
}
