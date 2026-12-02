import { createClient, SupabaseClient } from '@supabase/supabase-js';

const CACHE_VERSION_STATE_KEY = 'app_cache_version';
const MEMORY_TTL_MS = 60 * 1000; // 60 secondi di cache in memoria per /api/cache-version

export interface AppCacheVersionState {
  version: string;
  updatedAt: string;
  reason?: string;
}

let supabaseClient: SupabaseClient | null | undefined;
function getSupabaseClient(): SupabaseClient | null {
  if (supabaseClient !== undefined) return supabaseClient;
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;
  if (!url || !key) {
    supabaseClient = null;
    return null;
  }
  supabaseClient = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return supabaseClient;
}

let cachedState: AppCacheVersionState | null = null;
let cachedAtMs = 0;

/**
 * Restituisce il timestamp (ms) dell'ultima invalidazione cache conosciuta in memoria,
 * oppure lo carica da Supabase se scaduto. Usato da FitetClient per invalidare
 * istantaneamente tutte le voci fitet_cache:* più vecchie del purge.
 */
export async function getAppCacheInvalidatedBeforeMs(): Promise<number> {
  const state = await getAppCacheVersion(false);
  const parsed = Date.parse(state.updatedAt);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function getDefaultState(): AppCacheVersionState {
  return {
    version: '1',
    updatedAt: new Date(0).toISOString(),
    reason: 'init',
  };
}

/**
 * Legge la versione corrente della cache globale (flag di invalidazione per i client).
 */
export async function getAppCacheVersion(forceRefresh = false): Promise<AppCacheVersionState> {
  if (!forceRefresh && cachedState && Date.now() - cachedAtMs < MEMORY_TTL_MS) {
    return cachedState;
  }

  const supabase = getSupabaseClient();
  if (!supabase) {
    if (!cachedState) {
      cachedState = getDefaultState();
      cachedAtMs = Date.now();
    }
    return cachedState;
  }

  try {
    const { data, error } = await supabase
      .from('push_state')
      .select('value, updated_at')
      .eq('key', CACHE_VERSION_STATE_KEY)
      .maybeSingle();

    if (!error && data?.value) {
      const parsed = JSON.parse(data.value) as Partial<AppCacheVersionState>;
      if (parsed?.version) {
        cachedState = {
          version: String(parsed.version),
          updatedAt: parsed.updatedAt || data.updated_at || new Date().toISOString(),
          reason: parsed.reason,
        };
        cachedAtMs = Date.now();
        return cachedState;
      }
    }
  } catch (err) {
    console.warn('[CacheVersion] Errore lettura versione cache da Supabase:', err);
  }

  if (!cachedState) {
    cachedState = getDefaultState();
  }
  cachedAtMs = Date.now();
  return cachedState;
}

/**
 * Incrementa/aggiorna la versione globale della cache su Supabase e in memoria.
 * Al prossimo atterraggio, tutti i browser/PWA rileveranno il cambio di flag e
 * svuoteranno localStorage/sessionStorage dei dati cachati.
 */
export async function bumpAppCacheVersion(reason = 'manual'): Promise<AppCacheVersionState> {
  const now = new Date();
  const nextState: AppCacheVersionState = {
    version: String(now.getTime()),
    updatedAt: now.toISOString(),
    reason,
  };

  cachedState = nextState;
  cachedAtMs = Date.now();

  const supabase = getSupabaseClient();
  if (supabase) {
    try {
      const { error } = await supabase
        .from('push_state')
        .upsert(
          {
            key: CACHE_VERSION_STATE_KEY,
            value: JSON.stringify(nextState),
            updated_at: nextState.updatedAt,
          },
          { onConflict: 'key' }
        );
      if (error) {
        console.warn('[CacheVersion] Errore salvataggio versione cache su Supabase:', error.message);
      }
    } catch (err) {
      console.warn('[CacheVersion] Eccezione salvataggio versione cache su Supabase:', err);
    }
  }

  return nextState;
}
