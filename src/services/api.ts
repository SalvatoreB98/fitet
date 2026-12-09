import {
  DashboardData,
  DettaglioAtleta,
  RefertoIncontro,
  DettaglioPartitaIndividuale,
  ChampionshipItem,
  DettaglioSquadra,
  AthleteSearchResult,
  AthleteHomonymCandidate,
  AtletaCampionatoPartiteResponse,
  AtletaTorneiPartiteResponse,
  HeadToHeadData,
  RankingPageResult,
  RankingCategoryKey,
  TorneiResponse,
  TorneoDettaglioResponse,
  TorneoGaraDettaglioResponse,
  UpcomingTorneoRegistration,
  SocietaDettaglio,
  SocietaStagione,
  SocietaDetectResponse,
  SocietaTeamLookupResponse,
} from '../types/fitet';
import { getRankingCategoryByKey } from '../constants/rankingCategories';
import { saveVenueCache, getVenueCache, getVenueCacheAgeMs, VenueCacheEntry } from '../utils/venueCache';
import { notifyVenueFallback, notifyVenueSyncSuccess } from '../utils/useNetworkStatus';

const API_BASE = '/api';
const DEFAULT_TIMEOUT_MS = 6500; // 6.5s timeout: crucial for basement gyms with weak signal

export class NotFoundApiError extends Error {
  readonly status = 404;
  readonly notFound = true;
  readonly homonyms: AthleteHomonymCandidate[];
  readonly query?: string;
  constructor(
    message = 'Risorsa non trovata',
    homonyms: AthleteHomonymCandidate[] = [],
    query?: string
  ) {
    super(message);
    this.name = 'NotFoundApiError';
    this.homonyms = homonyms;
    this.query = query;
  }
}

export class AmbiguousAthleteApiError extends Error {
  readonly status = 409;
  readonly ambiguous = true;
  readonly query: string;
  readonly candidates: AthleteHomonymCandidate[];
  constructor(
    message = 'Trovati più atleti con lo stesso nominativo',
    query = '',
    candidates: AthleteHomonymCandidate[] = []
  ) {
    super(message);
    this.name = 'AmbiguousAthleteApiError';
    this.query = query;
    this.candidates = candidates;
  }
}

/**
 * Finestra di validità della cache locale: entro questo intervallo i dati
 * vengono restituiti subito da localStorage senza chiamare /api/index.
 * Il refresh manuale (`refresh=true`) ignora sempre questa finestra.
 */
const FRESH_TTL_MS = {
  campionati: 60 * 60 * 1000,
  dashboard: 3 * 60 * 1000,
  atleta: 30 * 60 * 1000,
  referto: 30 * 60 * 1000,
  partita: 30 * 60 * 1000,
  squadra: 15 * 60 * 1000,
  ranking: 15 * 60 * 1000,
  tornei: 10 * 60 * 1000,
  torneoDettaglio: 5 * 60 * 1000,
  torneoGara: 5 * 60 * 1000,
  headToHead: 30 * 60 * 1000,
  partiteCampionato: 10 * 60 * 1000,
  societa: 30 * 60 * 1000,
} as const;

// Deduplica le richieste identiche lanciate in parallelo (es. più tab montate insieme).
const inFlightRequests = new Map<string, Promise<unknown>>();

// Piccole cache in memoria per le richieste "di servizio" che non passano da
// fetchWithVenueFallback (ricerca atleti, punti iscritti).
const AUX_CACHE_TTL_MS = 5 * 60 * 1000;
const searchResultsCache = new Map<string, { data: AthleteSearchResult[]; timestamp: number }>();
const iscrittiPointsCache = new Map<
  string,
  {
    data: Record<string, { atletaId: string | null; puntiClassificaAttuale: number | null }>;
    timestamp: number;
  }
>();
const iscrittiPointsInFlight = new Map<
  string,
  Promise<Record<string, { atletaId: string | null; puntiClassificaAttuale: number | null }>>
>();
const AUX_CACHE_MAX_ENTRIES = 100;
const CLIENT_CACHE_VERSION_KEY = 'fitet_client_cache_version';

/** Svuota le cache in memoria del client API (usato quando cambia il flag globale lato server). */
export function clearClientApiCaches(): void {
  searchResultsCache.clear();
  iscrittiPointsCache.clear();
  iscrittiPointsInFlight.clear();
  inFlightRequests.clear();
}

function appendCacheVersionParam(url: string): string {
  if (typeof window === 'undefined') return url;
  try {
    const version = localStorage.getItem(CLIENT_CACHE_VERSION_KEY);
    if (!version || version === '1') return url;
    const sep = url.includes('?') ? '&' : '?';
    return `${url}${sep}_cv=${encodeURIComponent(version)}`;
  } catch {
    return url;
  }
}

function readAuxCache<T>(
  cache: Map<string, { data: T; timestamp: number }>,
  key: string
): T | null {
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.timestamp > AUX_CACHE_TTL_MS) {
    cache.delete(key);
    return null;
  }
  return entry.data;
}

function writeAuxCache<T>(
  cache: Map<string, { data: T; timestamp: number }>,
  key: string,
  data: T
): void {
  cache.set(key, { data, timestamp: Date.now() });

  // Evita una crescita illimitata: elimina le voci più vecchie.
  while (cache.size > AUX_CACHE_MAX_ENTRIES) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey === undefined) break;
    cache.delete(oldestKey);
  }
}

/**
 * Esegue una richiesta HTTP con timeout e fallback trasparente
 * sulla cache locale per palestre ("Weak Venue Connection")
 */
async function fetchWithVenueFallback<T>(
  url: string,
  cacheKey: string,
  cacheType: VenueCacheEntry<T>['type'],
  label?: string,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  forceRefresh = false,
  freshTtlMs = 0
): Promise<T> {
  const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;
  const cachedEntry = getVenueCache<T>(cacheKey);

  // 1. Cache locale ancora "fresca": nessuna chiamata di rete.
  if (
    !forceRefresh &&
    cachedEntry &&
    freshTtlMs > 0 &&
    getVenueCacheAgeMs(cachedEntry) < freshTtlMs
  ) {
    return cachedEntry.data;
  }

  // 2. Se siamo offline e non è richiesto un force-refresh manuale, usa subito la cache
  if (isOffline && !forceRefresh) {
    if (cachedEntry) {
      notifyVenueFallback(cachedEntry.cachedTimeFormatted);
      return cachedEntry.data;
    }
  }

  const requestUrl = appendCacheVersionParam(url);

  // 3. Richiesta identica già in corso: condividi la stessa Promise.
  if (!forceRefresh) {
    const inFlight = inFlightRequests.get(requestUrl);
    if (inFlight) {
      return inFlight as Promise<T>;
    }
  }

  const request = (async (): Promise<T> => {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const res = await fetch(requestUrl, {
        signal: controller.signal,
        ...(forceRefresh ? { cache: 'no-store' } : {}),
      });
      clearTimeout(timeoutId);

      if (res.ok) {
        const data = await res.json();
        saveVenueCache(cacheKey, data, cacheType, label);
        notifyVenueSyncSuccess();
        return data;
      }

      if (res.status === 409) {
        let errMessage = 'Trovati più atleti con lo stesso nominativo';
        let query = '';
        let candidates: AthleteHomonymCandidate[] = [];
        try {
          const errData = await res.json();
          if (errData?.error) errMessage = String(errData.error);
          if (errData?.query) query = String(errData.query);
          if (Array.isArray(errData?.candidates)) candidates = errData.candidates;
        } catch {
          // ignore invalid json
        }
        throw new AmbiguousAthleteApiError(errMessage, query, candidates);
      }

      if (res.status === 404) {
        let errMessage = 'Risorsa non trovata';
        let homonyms: AthleteHomonymCandidate[] = [];
        let query: string | undefined;
        try {
          const errData = await res.json();
          if (errData?.error) errMessage = String(errData.error);
          if (Array.isArray(errData?.homonyms)) homonyms = errData.homonyms;
          if (errData?.query) query = String(errData.query);
        } catch {
          // ignore invalid json
        }
        throw new NotFoundApiError(errMessage, homonyms, query);
      }

      // Se il server ha restituito errore (es. 500, 502, 504 gateway timeout tipico del proxy FITeT)
      throw new Error(`Errore server HTTP (${res.status})`);
    } catch (err: any) {
      clearTimeout(timeoutId);

      if (
        err instanceof AmbiguousAthleteApiError ||
        err?.ambiguous ||
        err?.status === 409 ||
        err instanceof NotFoundApiError ||
        err?.notFound ||
        err?.status === 404
      ) {
        throw err;
      }

      // 4. Fallback sulla cache della palestra se disponibile
      const cached = getVenueCache<T>(cacheKey);
      if (cached) {
        console.warn(`[WeakVenueConnection] Connessione debole o assente. Utilizzo dati cache per ${cacheKey}`);
        notifyVenueFallback(cached.cachedTimeFormatted);
        return cached.data;
      }

      // Nessuna cache salvata: rilancia l'errore
      const isTimeout = err.name === 'AbortError';
      const message = isTimeout
        ? 'Connessione debole: la richiesta è scaduta (timeout) e nessun dato è presente in memoria'
        : isOffline
          ? 'Connessione assente (offline): nessun dato salvato precedentemente per questa visualizzazione'
          : err.message || 'Errore di rete';

      throw new Error(message);
    }
  })();

  if (forceRefresh) {
    return request;
  }

  const trackedRequest = request.then(
    (value) => {
      inFlightRequests.delete(requestUrl);
      return value;
    },
    (error) => {
      inFlightRequests.delete(requestUrl);
      throw error;
    }
  );

  inFlightRequests.set(requestUrl, trackedRequest);
  return trackedRequest;
}

export async function fetchCampionati(refresh = false): Promise<ChampionshipItem[]> {
  const url = `${API_BASE}/campionati${refresh ? '?refresh=true' : ''}`;
  return fetchWithVenueFallback<ChampionshipItem[]>(
    url,
    'catalog_campionati',
    'campionati',
    'Elenco Campionati FITeT',
    DEFAULT_TIMEOUT_MS,
    refresh,
    FRESH_TTL_MS.campionati
  );
}

export async function fetchDashboard(cam: number, anno = 41, refresh = false): Promise<DashboardData> {
  const params = new URLSearchParams();
  if (cam) params.set('cam', String(cam));
  if (anno) params.set('anno', String(anno));
  if (refresh) params.set('refresh', 'true');
  const url = `${API_BASE}/dashboard?${params.toString()}`;

  return fetchWithVenueFallback<DashboardData>(
    url,
    `dashboard_${cam}_${anno}`,
    'dashboard',
    `Campionato #${cam}`,
    DEFAULT_TIMEOUT_MS,
    refresh,
    FRESH_TTL_MS.dashboard
  );
}

export interface FetchAtletaOptions {
  name?: string | null;
  camId?: string | null;
  societa?: string | null;
  regione?: string | null;
}

export async function fetchAtleta(
  id: string,
  refresh = false,
  options?: FetchAtletaOptions
): Promise<DettaglioAtleta> {
  const isNumeric = /^\d+$/.test(id.trim());
  const cacheKey = isNumeric
    ? `atleta_${id}`
    : `atleta_${id}_${options?.camId || ''}`;
  let forceRefresh = refresh;
  if (!forceRefresh) {
    const cached = getVenueCache<DettaglioAtleta>(cacheKey);
    const cachedName = cached?.data?.anagrafica?.nome?.trim() || '';
    if (cached && (!cachedName || /^Atleta\s*#?\d+$/i.test(cachedName))) {
      forceRefresh = true;
    }
  }

  const params = new URLSearchParams();
  if (forceRefresh) params.set('refresh', 'true');
  if (options?.name) params.set('name', options.name);
  if (options?.camId) params.set('camId', options.camId);
  if (options?.societa) params.set('societa', options.societa);
  if (options?.regione) params.set('regione', options.regione);

  const qs = params.toString();
  const url = `${API_BASE}/atleta/${encodeURIComponent(id)}${qs ? `?${qs}` : ''}`;
  const timeoutMs = isNumeric ? DEFAULT_TIMEOUT_MS : 11000;

  return fetchWithVenueFallback<DettaglioAtleta>(
    url,
    cacheKey,
    'atleta',
    `Atleta #${id}`,
    timeoutMs,
    forceRefresh,
    FRESH_TTL_MS.atleta
  );
}

export async function fetchReferto(
  incontroId: string,
  cam?: number | string,
  formula = 19,
  refresh = false
): Promise<RefertoIncontro> {
  const params = new URLSearchParams();
  if (cam) params.set('cam', String(cam));
  if (formula) params.set('formula', String(formula));
  if (refresh) params.set('refresh', 'true');
  const url = `${API_BASE}/referto/${incontroId}?${params.toString()}`;

  return fetchWithVenueFallback<RefertoIncontro>(
    url,
    `referto_${incontroId}`,
    'referto',
    `Referto Incontro #${incontroId}`,
    DEFAULT_TIMEOUT_MS,
    refresh,
    FRESH_TTL_MS.referto
  );
}

export async function fetchDettaglioPartita(
  partitaId: string,
  refresh = false
): Promise<DettaglioPartitaIndividuale> {
  const url = `${API_BASE}/partita/${partitaId}${refresh ? '?refresh=true' : ''}`;
  return fetchWithVenueFallback<DettaglioPartitaIndividuale>(
    url,
    `partita_${partitaId}`,
    'referto',
    `Partita #${partitaId}`,
    DEFAULT_TIMEOUT_MS,
    refresh,
    FRESH_TTL_MS.partita
  );
}

export async function refreshAll(cam: number, anno = 41): Promise<{ success: boolean; timestamp: string }> {
  const res = await fetch(`${API_BASE}/refresh?cam=${cam}&anno=${anno}`, { method: 'POST' });
  if (!res.ok) {
    throw new Error(`Errore refresh dati: ${res.statusText}`);
  }
  return res.json();
}

export async function searchAtleti(query: string): Promise<AthleteSearchResult[]> {
  const trimmed = query?.trim() ?? '';
  if (trimmed.length < 2) return [];

  const cacheKey = `search:${trimmed.toLowerCase()}`;
  const cached = readAuxCache(searchResultsCache, cacheKey);
  if (cached) return cached;

  try {
    const res = await fetch(`${API_BASE}/search-atleta?q=${encodeURIComponent(trimmed)}`);
    if (!res.ok) return [];
    const data = await res.json();
    const results: AthleteSearchResult[] = Array.isArray(data) ? data : [];
    writeAuxCache(searchResultsCache, cacheKey, results);
    return results;
  } catch {
    return [];
  }
}

/**
 * Ricerca atleti tramite il form ufficiale FITeT "scelta_atleta.php",
 * usato dal confronto Testa a Testa. Se non disponibile, usa l'autocomplete classico.
 */
export async function searchAtletiScelta(
  query: string,
  excludeId?: string
): Promise<AthleteSearchResult[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];

  const cacheKey = `scelta:${trimmed.toLowerCase()}:${excludeId || ''}`;
  const cached = readAuxCache(searchResultsCache, cacheKey);
  if (cached) return cached;

  const params = new URLSearchParams({ q: trimmed });
  if (excludeId) params.set('excludeId', excludeId);

  try {
    const res = await fetch(`${API_BASE}/search-atleta-scelta?${params.toString()}`);
    if (!res.ok) throw new Error(`Errore ricerca atleti (${res.status})`);
    const data = await res.json();
    const results: AthleteSearchResult[] = Array.isArray(data) ? data : [];
    writeAuxCache(searchResultsCache, cacheKey, results);
    return results;
  } catch {
    return searchAtleti(trimmed);
  }
}

export async function fetchSquadra(
  squadraId: string,
  cam?: number | string,
  anno = 41,
  refresh = false
): Promise<DettaglioSquadra> {
  const params = new URLSearchParams();
  if (cam) params.set('cam', String(cam));
  if (anno) params.set('anno', String(anno));
  if (refresh) params.set('refresh', 'true');
  const url = `${API_BASE}/squadra/${encodeURIComponent(squadraId)}?${params.toString()}`;

  return fetchWithVenueFallback<DettaglioSquadra>(
    url,
    `squadra_${squadraId}_${cam || 0}`,
    'squadra',
    `Squadra #${squadraId}`,
    DEFAULT_TIMEOUT_MS,
    refresh,
    FRESH_TTL_MS.squadra
  );
}

const SOCIETY_TIMEOUT_MS = 45000;

export async function fetchSocieta(
  societyId: string,
  anno = 41,
  refresh = false
): Promise<SocietaDettaglio> {
  const params = new URLSearchParams();
  if (anno) params.set('anno', String(anno));
  if (refresh) params.set('refresh', 'true');
  const url = `${API_BASE}/societa/${encodeURIComponent(societyId)}?${params.toString()}`;

  return fetchWithVenueFallback<SocietaDettaglio>(
    url,
    `societa_${societyId}_${anno}`,
    'societa',
    `Società #${societyId}`,
    SOCIETY_TIMEOUT_MS,
    refresh,
    FRESH_TTL_MS.societa
  );
}

export async function fetchSocietaStagione(
  societyId: string,
  anno: number,
  refresh = false
): Promise<SocietaStagione> {
  const url = `${API_BASE}/societa/${encodeURIComponent(societyId)}/stagione/${anno}${refresh ? '?refresh=true' : ''}`;

  return fetchWithVenueFallback<SocietaStagione>(
    url,
    `societa_stagione_${societyId}_${anno}`,
    'societa',
    `Società #${societyId} · ${anno}`,
    SOCIETY_TIMEOUT_MS,
    refresh,
    FRESH_TTL_MS.societa
  );
}

export async function detectMySociety(
  atletaId: string,
  anno = 41
): Promise<SocietaDetectResponse> {
  const url = `${API_BASE}/societa/detect?atletaId=${encodeURIComponent(atletaId)}&anno=${anno}`;
  return fetchWithVenueFallback<SocietaDetectResponse>(
    url,
    `societa_detect_${atletaId}_${anno}`,
    'societa',
    'La mia società',
    SOCIETY_TIMEOUT_MS,
    false,
    FRESH_TTL_MS.societa
  );
}

async function societyLookupRequest(
  url: string
): Promise<SocietaTeamLookupResponse> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), SOCIETY_TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timeoutId);
    if (!res.ok) {
      throw new Error(`Errore server HTTP (${res.status})`);
    }
    return (await res.json()) as SocietaTeamLookupResponse;
  } catch (err: any) {
    clearTimeout(timeoutId);
    const isTimeout = err.name === 'AbortError';
    throw new Error(
      isTimeout
        ? 'Ricerca scaduta: riprova con una connessione migliore'
        : err.message || 'Errore nella ricerca della società'
    );
  }
}

export interface SocietaLookupContext {
  camId?: number | null;
  atletaId?: string | null;
  squadraId?: string | null;
  regione?: string | null;
  logoUrl?: string | null;
  societyId?: string | null;
}

export async function lookupSocieta(
  query: string,
  anno = 41,
  context?: SocietaLookupContext | null
): Promise<SocietaTeamLookupResponse> {
  const params = new URLSearchParams({ q: query, anno: String(anno) });
  if (context?.camId) params.set('cam', String(context.camId));
  if (context?.atletaId) params.set('atletaId', String(context.atletaId));
  if (context?.squadraId) params.set('squadraId', String(context.squadraId));
  if (context?.regione) params.set('regione', String(context.regione));
  return societyLookupRequest(`${API_BASE}/societa/lookup?${params.toString()}`);
}

export async function fetchAtletaTorneiPartite(
  nome: string,
  societa?: string,
  atletaId?: string,
  force = false
): Promise<AtletaTorneiPartiteResponse> {
  const cleanName = (nome || '').trim();
  if (!cleanName) {
    return { matches: [], torneiChecked: 0 };
  }

  const params = new URLSearchParams({ nome: cleanName });
  if (societa) params.set('societa', societa);
  if (atletaId) params.set('atletaId', atletaId);
  if (force) params.set('force', 'true');

  const url = `${API_BASE}/atleta-tornei-partite?${params.toString()}`;
  const cacheKey = `tornei_partite_${atletaId || cleanName.toUpperCase()}`;

  return fetchWithVenueFallback<AtletaTorneiPartiteResponse>(
    url,
    cacheKey,
    'atleta',
    `Partite tornei ${cleanName}`,
    12000,
    force,
    FRESH_TTL_MS.partiteCampionato
  );
}

export async function fetchSocietaByTeam(
  teamId: string,
  cam?: number,
  anno = 41
): Promise<SocietaTeamLookupResponse> {
  const params = new URLSearchParams();
  if (cam) params.set('cam', String(cam));
  params.set('anno', String(anno));
  return societyLookupRequest(
    `${API_BASE}/societa/team/${encodeURIComponent(teamId)}?${params.toString()}`
  );
}

export async function resolveSocietaHistoricalAthlete(
  nome: string,
  tessera?: string
): Promise<string | null> {
  const params = new URLSearchParams({ nome });
  if (tessera) params.set('tessera', tessera);
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 20000);
  try {
    const res = await fetch(`${API_BASE}/societa/atleta-storico?${params.toString()}`, {
      signal: controller.signal,
    });
    clearTimeout(timeoutId);
    if (!res.ok) return null;
    const data = await res.json();
    return data?.atletaId || null;
  } catch {
    clearTimeout(timeoutId);
    return null;
  }
}

export async function fetchAtletaCampionatoPartite(
  atletaId: string,
  cam: string | number,
  squadraId?: string,
  atletaNome?: string,
  force = false,
  regione?: string
): Promise<AtletaCampionatoPartiteResponse> {
  const params = new URLSearchParams({
    atletaId,
    cam: String(cam),
  });
  if (squadraId) params.append('squadraId', squadraId);
  if (atletaNome) params.append('atletaNome', atletaNome);
  if (regione) params.append('regione', regione);
  if (force) params.append('force', 'true');
  const url = `${API_BASE}/atleta-campionato-partite?${params.toString()}`;

  return fetchWithVenueFallback<AtletaCampionatoPartiteResponse>(
    url,
    `partite_${atletaId}_${cam}`,
    'atleta',
    `Partite ${atletaNome || atletaId}`,
    DEFAULT_TIMEOUT_MS,
    force,
    FRESH_TTL_MS.partiteCampionato
  );
}

export async function fetchHeadToHead(
  atleta1: string,
  atleta2: string,
  idClass?: number
): Promise<HeadToHeadData> {
  const params = new URLSearchParams({
    atleta1,
    atleta2,
  });
  if (idClass) {
    params.set('idClass', String(idClass));
  }
  const url = `${API_BASE}/head-to-head?${params.toString()}`;

  return fetchWithVenueFallback<HeadToHeadData>(
    url,
    `h2h_${atleta1}_${atleta2}`,
    'atleta',
    `H2H ${atleta1} vs ${atleta2}`,
    DEFAULT_TIMEOUT_MS,
    false,
    FRESH_TTL_MS.headToHead
  );
}

export async function fetchRanking(
  page = 1,
  sesso: 'M' | 'F' = 'M',
  comit?: string | number,
  category: RankingCategoryKey = 'generale',
  refresh = false
): Promise<RankingPageResult> {
  const catDef = getRankingCategoryByKey(category);
  const params = new URLSearchParams({
    page: String(page),
    sesso,
    category: catDef.key,
    tipo: String(catDef.tipo),
    sett: String(catDef.sett),
    s: String(catDef.s),
    fq: String(catDef.fq),
    g: String(catDef.g),
    v: String(catDef.v),
  });
  if (catDef.p !== undefined) {
    params.set('p', String(catDef.p));
  }
  if (comit && String(comit) !== '0' && String(comit) !== 'all') {
    params.set('comit', String(comit));
  }
  if (refresh) {
    params.set('refresh', 'true');
  }
  const url = `${API_BASE}/ranking?${params.toString()}`;

  return fetchWithVenueFallback<RankingPageResult>(
    url,
    `ranking_${sesso}_${comit || 'naz'}_${catDef.key}_p${page}`,
    'ranking',
    `Classifica ${catDef.shortLabel} ${sesso} p.${page}`,
    DEFAULT_TIMEOUT_MS,
    refresh,
    FRESH_TTL_MS.ranking
  );
}

export async function fetchTornei(
  category = 'all',
  comit = 0,
  reg = 0,
  refresh = false
): Promise<TorneiResponse> {
  const params = new URLSearchParams({ category });
  if (comit > 0) params.set('comit', String(comit));
  if (reg > 0) params.set('reg', String(reg));
  if (refresh) params.set('refresh', 'true');
  const url = `${API_BASE}/tornei?${params.toString()}`;

  return fetchWithVenueFallback<TorneiResponse>(
    url,
    `tornei_${category}_c${comit}_r${reg}`,
    'tornei',
    `Tornei FITeT (${category})`,
    12000,
    refresh,
    FRESH_TTL_MS.tornei
  );
}

export async function fetchTorneoDettaglio(
  idt: number,
  com: number,
  anno = 41,
  refresh = false
): Promise<TorneoDettaglioResponse> {
  const params = new URLSearchParams({
    idt: String(idt),
    com: String(com),
    anno: String(anno),
  });
  if (refresh) params.set('refresh', 'true');
  const url = `${API_BASE}/tornei/dettaglio?${params.toString()}`;

  return fetchWithVenueFallback<TorneoDettaglioResponse>(
    url,
    `torneo_dettaglio_${idt}_${com}_${anno}`,
    'tornei',
    `Torneo #${idt}`,
    DEFAULT_TIMEOUT_MS,
    refresh,
    FRESH_TTL_MS.torneoDettaglio
  );
}

export async function fetchMyTorneiRegistrations(
  nome: string,
  societa?: string
): Promise<UpcomingTorneoRegistration[]> {
  const cleanName = nome.trim();
  if (!cleanName) return [];

  const params = new URLSearchParams({ nome: cleanName });
  if (societa && societa.trim()) {
    params.set('societa', societa.trim());
  }

  try {
    const res = await fetch(`${API_BASE}/tornei/mie-iscrizioni?${params.toString()}`);
    if (!res.ok) return [];
    const json = await res.json();
    return Array.isArray(json?.tornei) ? json.tornei : [];
  } catch {
    return [];
  }
}

export async function fetchTorneoGara(
  options: {
    idt: number;
    com: number;
    gara: string;
    anno?: number;
    isDoppio?: boolean;
    mode?: 'risultati' | 'iscrizioni';
    cod1?: number;
    cod2?: number;
    tab?: number;
    turno?: number;
    lite?: boolean;
    phase?: 'gironi' | 'tabellone' | 'iscritti';
  },
  refresh = false
): Promise<TorneoGaraDettaglioResponse> {
  const params = new URLSearchParams({
    idt: String(options.idt),
    com: String(options.com),
    gara: options.gara,
    anno: String(options.anno || 41),
    isDoppio: String(Boolean(options.isDoppio)),
    mode: options.mode || 'risultati',
  });
  if (options.cod1 !== undefined) params.set('cod1', String(options.cod1));
  if (options.cod2 !== undefined) params.set('cod2', String(options.cod2));
  if (options.tab !== undefined) params.set('tab', String(options.tab));
  if (options.turno !== undefined) params.set('turno', String(options.turno));
  if (options.lite) params.set('lite', 'true');
  if (options.phase) params.set('phase', options.phase);
  if (refresh) params.set('refresh', 'true');

  const url = `${API_BASE}/tornei/gara?${params.toString()}`;
  const cacheKey = `torneo_gara_${options.idt}_${options.com}_${options.gara}_${options.mode || 'ris'}_c${options.cod1 || 0}_t${options.turno || 0}_${options.lite ? 'lite' : options.phase || 'full'}`;

  return fetchWithVenueFallback<TorneoGaraDettaglioResponse>(
    url,
    cacheKey,
    'tornei',
    `Gara ${options.gara} Torneo #${options.idt}`,
    10000,
    refresh,
    FRESH_TTL_MS.torneoGara
  );
}

type IscrittiCurrentPoints = Record<
  string,
  { atletaId: string | null; puntiClassificaAttuale: number | null }
>;

export async function fetchIscrittiCurrentPoints(
  iscritti: Array<{ nome: string; atletaId?: string | null }>
): Promise<IscrittiCurrentPoints> {
  if (iscritti.length === 0) return {};

  const normalized = iscritti
    .map((i) => `${i.atletaId || ''}|${i.nome}`)
    .sort()
    .join('\n');
  const cacheKey = normalized;

  const cached = readAuxCache(iscrittiPointsCache, cacheKey);
  if (cached) return cached;

  const inFlight = iscrittiPointsInFlight.get(cacheKey);
  if (inFlight) return inFlight;

  const request = (async (): Promise<IscrittiCurrentPoints> => {
    const response = await fetch(`${API_BASE}/tornei/iscritti-punti`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ iscritti }),
    });
    if (!response.ok) {
      throw new Error('Impossibile recuperare i punti attuali degli iscritti');
    }
    const data = await response.json();
    const results: IscrittiCurrentPoints = data.results || {};
    writeAuxCache(iscrittiPointsCache, cacheKey, results);
    return results;
  })().finally(() => {
    if (iscrittiPointsInFlight.get(cacheKey) === request) {
      iscrittiPointsInFlight.delete(cacheKey);
    }
  });

  iscrittiPointsInFlight.set(cacheKey, request);
  return request;
}

/**
 * Salva in anticipo tutti i dati del campionato e delle squadre per la consultazione offline in palestra
 */
export async function preCacheChampionshipForVenue(
  camId: number,
  annoId = 41,
  onProgress?: (step: string, percent: number) => void
): Promise<void> {
  try {
    onProgress?.('Caricamento dati campionato...', 20);
    const dashboard = await fetchDashboard(camId, annoId, false);

    onProgress?.('Salvataggio classifica e calendario...', 50);
    saveVenueCache(`dashboard_${camId}_${annoId}`, dashboard, 'dashboard', dashboard.championship?.nome);

    // Pre-carica schede squadre
    const squadre = dashboard.classifica || [];
    for (let i = 0; i < Math.min(squadre.length, 8); i++) {
      const sq = squadre[i];
      if (sq.squadraId) {
        onProgress?.(`Salvataggio squadra ${sq.nome}...`, 50 + Math.floor((i / squadre.length) * 45));
        await fetchSquadra(sq.squadraId, camId, annoId, false).catch(() => null);
      }
    }

    onProgress?.('Tutti i dati sono pronti per la palestra!', 100);
  } catch (err: any) {
    console.warn('[PreCache] Errore salvataggio campionato:', err);
    throw err;
  }
}
