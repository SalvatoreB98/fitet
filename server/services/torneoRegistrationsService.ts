import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { FitetClient } from './fitetClient';
import { scanAllTornei, type ScannedTorneoItem } from './torneiNotificationService';
import {
  parseDettaglioTorneo,
  parseIscrizioniGara,
  parseGestioneGara,
  parseRisultatiGironi,
} from '../parsers/torneiParser';

const BASE_URL = 'https://portale.fitet.org/risultati/tornei';
const TABLE_NAME = 'torneo_registrations';
const UPSERT_CHUNK_SIZE = 500;
const RECENT_DISPUTATO_RESYNC_DAYS = 10;

/**
 * Restituisce il timestamp di inizio della stagione sportiva FITeT corrente (1 luglio).
 * Es: a dicembre 2026 -> 01/07/2026; a febbraio 2027 -> 01/07/2026.
 */
function getCurrentSeasonStartMs(): number {
  const now = new Date();
  const seasonStartYear = now.getMonth() >= 6 ? now.getFullYear() : now.getFullYear() - 1;
  return new Date(seasonStartYear, 6, 1, 0, 0, 0, 0).getTime();
}

export function isCurrentSeasonTournamentDate(dateMs: number | null): boolean {
  if (dateMs === null) return true;
  return dateMs >= getCurrentSeasonStartMs();
}

export function parseItalianDateMs(value?: string): number | null {
  if (!value) return null;
  const s = value.trim();
  const dmy = s.match(/^(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{2,4})$/);
  if (dmy) {
    const day = parseInt(dmy[1], 10);
    const month = parseInt(dmy[2], 10) - 1;
    let year = parseInt(dmy[3], 10);
    if (year < 100) year += 2000;
    const ms = new Date(year, month, day).getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  const ymd = s.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})$/);
  if (ymd) {
    const ms = new Date(parseInt(ymd[1], 10), parseInt(ymd[2], 10) - 1, parseInt(ymd[3], 10)).getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  return null;
}

export interface UpcomingGaraRegistration {
  garaId: string;
  garaNome: string;
  statusLabel: string;
  societa: string;
}

export interface UpcomingTorneoRegistration {
  torneoKey: string;
  idt: number;
  com: number;
  anno: number;
  torneoNome: string;
  luogo: string;
  data: string;
  regione: string;
  categoriaLabel: string;
  gare: UpcomingGaraRegistration[];
}

export interface SyncRegistrationsResult {
  configured: boolean;
  tableMissing?: boolean;
  upcomingTornei: number;
  processedTornei: number;
  totalRegistrations: number;
  cleanedTornei: number;
}

interface DbRegistrationRow {
  torneo_key: string;
  idt: number;
  com: number;
  anno: number;
  torneo_titolo: string;
  luogo: string;
  data: string;
  regione: string;
  categoria_label: string;
  gara_id: string;
  gara_nome: string;
  athlete_name: string;
  athlete_name_norm: string;
  societa: string;
  societa_norm: string;
  status_label: string;
  updated_at: string;
}

export function normalizeRegistrationText(value: string): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

function isMissingTableError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return (
    error.code === '42P01' ||
    error.code === 'PGRST205' ||
    /could not find the table|does not exist|schema cache/i.test(error.message || '')
  );
}

export function societiesMatch(rowSocNorm: string, targetSocNorm: string): boolean {
  if (!targetSocNorm || !rowSocNorm) return true;
  if (rowSocNorm === targetSocNorm) return true;
  if (rowSocNorm.includes(targetSocNorm) || targetSocNorm.includes(rowSocNorm)) return true;

  const stopWords = new Set(['ASD', 'A', 'S', 'D', 'SSD', 'TT', 'TENNISTAVOLO', 'TENNIS', 'TAVOLO', 'POL', 'GS', 'US', 'SS']);
  const tokensA = rowSocNorm.split(' ').filter((w) => w.length > 2 && !stopWords.has(w));
  const tokensB = new Set(targetSocNorm.split(' ').filter((w) => w.length > 2 && !stopWords.has(w)));
  if (tokensA.length === 0 || tokensB.size === 0) return true;

  return tokensA.some((t) => tokensB.has(t));
}

class TorneoRegistrationsService {
  private supabase: SupabaseClient | null = null;

  constructor() {
    const url = process.env.SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;

    if (url && key) {
      try {
        this.supabase = createClient(url, key, {
          auth: { persistSession: false, autoRefreshToken: false },
        });
      } catch (err) {
        console.error('❌ [TorneoRegistrations] Errore inizializzazione Supabase:', err);
        this.supabase = null;
      }
    }
  }

  isConfigured(): boolean {
    return this.supabase !== null;
  }

  /**
   * Legge in modo paginato tutti i tornei attualmente indicizzati su Supabase
   * (evita il limite di 1000 righe per singola query PostgREST).
   */
  private async fetchIndexedTorneiMetadata(): Promise<{
    byKey: Map<string, { com: number; idt: number; data: string; dateMs: number | null }>;
    comIdtSet: Set<string>;
    tableMissing: boolean;
  }> {
    const byKey = new Map<string, { com: number; idt: number; data: string; dateMs: number | null }>();
    const comIdtSet = new Set<string>();
    if (!this.supabase) return { byKey, comIdtSet, tableMissing: false };

    const PAGE_SIZE = 1000;
    let from = 0;

    while (true) {
      const { data, error } = await this.supabase
        .from(TABLE_NAME)
        .select('torneo_key, com, idt, data')
        .range(from, from + PAGE_SIZE - 1);

      if (error) {
        if (isMissingTableError(error)) {
          return { byKey, comIdtSet, tableMissing: true };
        }
        console.warn('[TorneoRegistrations] Errore lettura metadati indicizzati:', error.message);
        break;
      }

      const rows = (data || []) as Array<{
        torneo_key: string;
        com: number;
        idt: number;
        data?: string;
      }>;

      for (const r of rows) {
        if (!r.torneo_key) continue;
        if (!byKey.has(r.torneo_key)) {
          byKey.set(r.torneo_key, {
            com: r.com,
            idt: r.idt,
            data: r.data || '',
            dateMs: parseItalianDateMs(r.data),
          });
        }
        if (r.com !== undefined && r.idt !== undefined) {
          comIdtSet.add(`${r.com}-${r.idt}`);
        }
      }

      if (rows.length < PAGE_SIZE) break;
      from += PAGE_SIZE;
    }

    return { byKey, comIdtSet, tableMissing: false };
  }

  /**
   * Scansiona i tornei FITeT della stagione corrente (`in_programma` + eventuali `disputato`
   * mancanti o disputati negli ultimi 10 giorni), estrae gli iscritti dalle relative gare
   * e aggiorna la tabella `torneo_registrations` su Supabase.
   *
   * I tornei `disputato` già presenti su Supabase e più vecchi di 10 giorni vengono saltati
   * così da mantenere il cron leggero e veloce, conservando al tempo stesso lo storico completo
   * della stagione (fondamentale sia per i tornei successivi all'ultima classifica mensile
   * sia per gli atleti Fuori Quadro/Non classificati il cui #fragment-3 FITeT è vuoto).
   */
  async syncUpcomingRegistrations(options?: {
    torneoConcurrency?: number;
    garaConcurrency?: number;
    includeAllDisputato?: boolean;
    maxDisputatoPerRun?: number;
  }): Promise<SyncRegistrationsResult> {
    if (!this.supabase) {
      return {
        configured: false,
        upcomingTornei: 0,
        processedTornei: 0,
        totalRegistrations: 0,
        cleanedTornei: 0,
      };
    }

    const garaConcurrency = Math.max(1, Math.min(3, options?.garaConcurrency ?? 2));
    const includeAllDisputato = options?.includeAllDisputato === true;
    const maxDisputatoPerRun = options?.maxDisputatoPerRun ?? 40;

    const [allTornei, indexedMeta] = await Promise.all([
      scanAllTornei(6),
      this.fetchIndexedTorneiMetadata(),
    ]);

    if (indexedMeta.tableMissing) {
      return {
        configured: true,
        tableMissing: true,
        upcomingTornei: 0,
        processedTornei: 0,
        totalRegistrations: 0,
        cleanedTornei: 0,
      };
    }

    // Deduplica per com-idt dando priorità a `in_programma` se un torneo multi-categoria appare più volte
    const seasonByComIdt = new Map<string, ScannedTorneoItem>();
    for (const t of allTornei) {
      const dateMs = parseItalianDateMs(t.data);
      if (!isCurrentSeasonTournamentDate(dateMs)) continue;
      const comIdtKey = `${t.com}-${t.idt}`;
      const existing = seasonByComIdt.get(comIdtKey);
      if (!existing || (existing.status !== 'in_programma' && t.status === 'in_programma')) {
        seasonByComIdt.set(comIdtKey, t);
      }
    }

    const nowMs = Date.now();
    const recentDisputatoCutoffMs = nowMs - RECENT_DISPUTATO_RESYNC_DAYS * 24 * 60 * 60 * 1000;

    const upcomingList: ScannedTorneoItem[] = [];
    const disputatoToSync: Array<{ torneo: ScannedTorneoItem; dateMs: number }> = [];

    for (const [comIdtKey, t] of seasonByComIdt.entries()) {
      if (t.status === 'in_programma') {
        upcomingList.push(t);
        continue;
      }
      const dateMs = parseItalianDateMs(t.data) ?? 0;
      const isAlreadyIndexed = indexedMeta.comIdtSet.has(comIdtKey);
      const isRecentlyPlayed = dateMs >= recentDisputatoCutoffMs;

      if (includeAllDisputato || !isAlreadyIndexed || isRecentlyPlayed) {
        disputatoToSync.push({ torneo: t, dateMs });
      }
    }

    // Prioritizza i tornei disputati più recenti (es. ultimo weekend non ancora a ranking)
    disputatoToSync.sort((a, b) => b.dateMs - a.dateMs);
    const limitedDisputato =
      maxDisputatoPerRun > 0
        ? disputatoToSync.slice(0, maxDisputatoPerRun).map((d) => d.torneo)
        : disputatoToSync.map((d) => d.torneo);

    const targetsToProcess = [...upcomingList, ...limitedDisputato];
    const activeKeys = new Set(Array.from(seasonByComIdt.values()).map((t) => t.key));

    let processedTornei = 0;
    let totalRegistrations = 0;
    let tableMissing = false;

    for (const torneo of targetsToProcess) {
      if (tableMissing) break;

      try {
        const rows = await this.scrapeSingleTorneoRegistrations(torneo, garaConcurrency);
        if (rows === null) continue; // fetch iscrizioni fallito, non toccare i dati esistenti
        // Se un torneo disputato restituisce 0 iscritti ma era già presente, non cancellare i dati buoni
        if (
          rows.length === 0 &&
          torneo.status === 'disputato' &&
          indexedMeta.comIdtSet.has(`${torneo.com}-${torneo.idt}`)
        ) {
          continue;
        }

        // Sostituisce le righe del torneo in modo atomico per com+idt (evita duplicati se cambia tipo/key)
        const { error: delErr } = await this.supabase
          .from(TABLE_NAME)
          .delete()
          .eq('com', torneo.com)
          .eq('idt', torneo.idt);

        if (delErr) {
          if (isMissingTableError(delErr)) {
            tableMissing = true;
            break;
          }
          console.warn(`[TorneoRegistrations] Errore delete ${torneo.key}:`, delErr.message);
          continue;
        }

        for (let i = 0; i < rows.length; i += UPSERT_CHUNK_SIZE) {
          const chunk = rows.slice(i, i + UPSERT_CHUNK_SIZE);
          const { error: insErr } = await this.supabase
            .from(TABLE_NAME)
            .upsert(chunk, { onConflict: 'torneo_key,gara_id,athlete_name_norm,societa_norm' });

          if (insErr) {
            if (isMissingTableError(insErr)) {
              tableMissing = true;
              break;
            }
            console.warn(`[TorneoRegistrations] Errore upsert ${torneo.key}:`, insErr.message);
          }
        }

        processedTornei += 1;
        totalRegistrations += rows.length;
      } catch (err) {
        console.warn(`[TorneoRegistrations] Errore sync torneo ${torneo.key}:`, err);
      }
    }

    let cleanedTornei = 0;
    if (!tableMissing) {
      cleanedTornei = await this.cleanupFinishedTornei(activeKeys);
    }

    return {
      configured: true,
      ...(tableMissing ? { tableMissing: true } : {}),
      upcomingTornei: targetsToProcess.length,
      processedTornei,
      totalRegistrations,
      cleanedTornei,
    };
  }

  private async scrapeSingleTorneoRegistrations(
    torneo: ScannedTorneoItem,
    garaConcurrency: number
  ): Promise<DbRegistrationRow[] | null> {
    const iscrizioniUrl = `${BASE_URL}/iscrizioni.php?IDT=${torneo.idt}&COM=${torneo.com}`;
    const elencoGareUrl = `${BASE_URL}/elenco_gare.php?IDT=${torneo.idt}&COM=${torneo.com}`;

    let iscrizioniHtml = '';
    let elencoGareHtml = '';
    try {
      iscrizioniHtml = await FitetClient.fetchHtml(iscrizioniUrl);
    } catch {
      // Se è un torneo disputato proviamo comunque elenco_gare.php prima di arrenderci
      if (torneo.status !== 'disputato') return null;
    }

    if (torneo.status === 'disputato') {
      elencoGareHtml = await FitetClient.fetchHtml(elencoGareUrl).catch(() => '');
    }

    if (!iscrizioniHtml && !elencoGareHtml) {
      return null;
    }

    const dettaglio = parseDettaglioTorneo(
      elencoGareHtml,
      iscrizioniHtml,
      torneo.idt,
      torneo.com,
      torneo.anno || 41
    );

    // Unisci per garaId le gare da iscrizioni + (se disputato) eventuali gare presenti solo in elenco_gare
    const gareById = new Map<string, (typeof dettaglio.gare)[number]>();
    for (const g of dettaglio.gare) {
      const existing = gareById.get(g.garaId);
      if (!existing || g.mode === 'iscrizioni') {
        gareById.set(g.garaId, g);
      }
    }
    const targetGare = Array.from(gareById.values());
    if (targetGare.length === 0) return [];

    const dedup = new Map<string, DbRegistrationRow>();
    const nowIso = new Date().toISOString();
    let idx = 0;

    const pushRow = (
      garaId: string,
      garaNome: string,
      athleteName: string,
      societa: string,
      statusLabel: string
    ) => {
      const athleteNameNorm = normalizeRegistrationText(athleteName);
      if (!athleteNameNorm) return;
      const societaNorm = normalizeRegistrationText(societa);
      const dedupKey = `${garaId}__${athleteNameNorm}__${societaNorm}`;
      if (dedup.has(dedupKey)) return;

      dedup.set(dedupKey, {
        torneo_key: torneo.key,
        idt: torneo.idt,
        com: torneo.com,
        anno: torneo.anno || 41,
        torneo_titolo: dettaglio.titolo || torneo.categoriaLabel || torneo.luogo || 'Torneo FITeT',
        luogo: torneo.luogo || '',
        data: torneo.data || '',
        regione: torneo.regione || '',
        categoria_label: torneo.categoriaLabel || '',
        gara_id: String(garaId),
        gara_nome: garaNome || 'Gara',
        athlete_name: athleteName,
        athlete_name_norm: athleteNameNorm,
        societa: societa || '',
        societa_norm: societaNorm,
        status_label: statusLabel || 'Iscritto',
        updated_at: nowIso,
      });
    };

    const worker = async () => {
      while (idx < targetGare.length) {
        const gara = targetGare[idx++];
        const annoGara = gara.anno || torneo.anno || 41;
        const garaUrl = `${BASE_URL}/iscrizioni_gara.php?GARA=${encodeURIComponent(
          gara.garaId
        )}&IDT=${torneo.idt}&COM=${torneo.com}&ANNO=${annoGara}`;

        let foundForGara = 0;
        try {
          const garaHtml = await FitetClient.fetchHtml(garaUrl);
          const parsedGara = parseIscrizioniGara(garaHtml);

          for (const iscritto of parsedGara.iscritti) {
            if (iscritto.posizione <= 0 || /rinuncia/i.test(iscritto.statusLabel || '')) continue;
            pushRow(
              gara.garaId,
              gara.nome || parsedGara.titoloGara || 'Gara',
              iscritto.nome,
              iscritto.societa || '',
              iscritto.statusLabel || 'Iscritto'
            );
            foundForGara++;
          }
        } catch {
          // Ignora errore su iscrizioni_gara e prova eventuale fallback risultati se disputato
        }

        // Fallback per tornei disputati senza pagina iscrizioni popolata: estrae i partecipanti dai gironi
        if (foundForGara === 0 && torneo.status === 'disputato' && !/\bdoppio\b/i.test(gara.nome || '')) {
          try {
            const gestUrl = `${BASE_URL}/gestione_gare_n.php?ANNO=${annoGara}&GARA=${encodeURIComponent(
              gara.garaId
            )}&IDT=${torneo.idt}&COM=${torneo.com}&TAB=0`;
            const gestHtml = await FitetClient.fetchHtml(gestUrl).catch(() => '');
            const meta = parseGestioneGara(gestHtml, {});
            if (meta.gironiRanges.length > 0) {
              const minCod = Math.min(...meta.gironiRanges.map((r) => r.cod1), 1);
              const maxCod = Math.max(...meta.gironiRanges.map((r) => r.cod2), 1);
              const risUrl = `${BASE_URL}/risultati.php?COD_1=${minCod}&COD_2=${maxCod}&IDT=${torneo.idt}&ANNO=${annoGara}&GARA=${encodeURIComponent(
                gara.garaId
              )}&COM=${torneo.com}`;
              const risHtml = await FitetClient.fetchHtml(risUrl).catch(() => '');
              const gironi = parseRisultatiGironi(risHtml, {});
              for (const gir of gironi) {
                for (const m of gir.partite) {
                  if (m.atleta1 && !/^BYE\b/i.test(m.atleta1.trim())) {
                    pushRow(gara.garaId, gara.nome || meta.titoloGara || 'Gara', m.atleta1, m.societa1 || '', 'Disputato');
                  }
                  if (m.atleta2 && !/^BYE\b/i.test(m.atleta2.trim())) {
                    pushRow(gara.garaId, gara.nome || meta.titoloGara || 'Gara', m.atleta2, m.societa2 || '', 'Disputato');
                  }
                }
              }
            }
          } catch {
            // Ignora fallback fallito
          }
        }
      }
    };

    await Promise.all(
      Array.from({ length: Math.min(garaConcurrency, targetGare.length) }, () => worker())
    );

    return Array.from(dedup.values());
  }

  private async cleanupFinishedTornei(activeKeys: Set<string>): Promise<number> {
    if (!this.supabase) return 0;

    const indexed = await this.fetchIndexedTorneiMetadata();
    if (indexed.tableMissing || indexed.byKey.size === 0) return 0;

    // Conserva tutti i tornei della stagione sportiva corrente (dal 1 luglio)
    // ed elimina soltanto eventuali residui di stagioni precedenti.
    const staleKeys = Array.from(indexed.byKey.entries())
      .filter(([k, meta]) => {
        if (activeKeys.has(k)) return false;
        if (isCurrentSeasonTournamentDate(meta.dateMs)) return false;
        return true;
      })
      .map(([k]) => k);

    if (staleKeys.length === 0) return 0;

    const { error: delErr } = await this.supabase
      .from(TABLE_NAME)
      .delete()
      .in('torneo_key', staleKeys);

    if (delErr) {
      console.warn('[TorneoRegistrations] Errore pulizia tornei conclusi:', delErr.message);
      return 0;
    }

    return staleKeys.length;
  }

  /**
   * Legge da Supabase i tornei a cui l'atleta risulta iscritto.
   * Zero chiamate a FITeT, zero parsing HTML.
   *
   * - `includeRecentPlayed = false` (default, per la tab Tornei "In programma"):
   *   restituisce i tornei futuri o in corso negli ultimi 2 giorni.
   * - `includeRecentPlayed = true` (per recuperare partite live dei tornei in corso/recenti):
   *   restituisce tutte le registrazioni presenti in tabella.
   */
  async getUpcomingForAthlete(
    athleteName: string,
    societa?: string,
    options?: { includeRecentPlayed?: boolean }
  ): Promise<UpcomingTorneoRegistration[]> {
    if (!this.supabase) return [];

    const nameNorm = normalizeRegistrationText(athleteName);
    if (!nameNorm) return [];

    const { data, error } = await this.supabase
      .from(TABLE_NAME)
      .select(
        'torneo_key, idt, com, anno, torneo_titolo, luogo, data, regione, categoria_label, gara_id, gara_nome, societa, societa_norm, status_label'
      )
      .eq('athlete_name_norm', nameNorm);

    if (error) {
      if (!isMissingTableError(error)) {
        console.warn('[TorneoRegistrations] Errore lettura iscrizioni atleta:', error.message);
      }
      return [];
    }

    const rows = (data || []) as Array<{
      torneo_key: string;
      idt: number;
      com: number;
      anno: number;
      torneo_titolo: string;
      luogo: string;
      data: string;
      regione: string;
      categoria_label: string;
      gara_id: string;
      gara_nome: string;
      societa: string;
      societa_norm: string;
      status_label: string;
    }>;

    const socNorm = normalizeRegistrationText(societa || '');
    const includeRecentPlayed = options?.includeRecentPlayed === true;
    const recentUpcomingCutoffMs = Date.now() - 3 * 24 * 60 * 60 * 1000;

    const filtered = rows.filter((r) => {
      if (socNorm && !societiesMatch(r.societa_norm || '', socNorm)) {
        return false;
      }
      if (!includeRecentPlayed) {
        const dateMs = parseItalianDateMs(r.data);
        if (dateMs !== null && dateMs < recentUpcomingCutoffMs) {
          return false;
        }
      }
      return true;
    });

    const grouped = new Map<string, UpcomingTorneoRegistration>();
    for (const row of filtered) {
      const groupKey = `${row.com}-${row.idt}`;
      let entry = grouped.get(groupKey);
      if (!entry) {
        entry = {
          torneoKey: row.torneo_key,
          idt: row.idt,
          com: row.com,
          anno: row.anno,
          torneoNome: row.torneo_titolo,
          luogo: row.luogo,
          data: row.data,
          regione: row.regione,
          categoriaLabel: row.categoria_label,
          gare: [],
        };
        grouped.set(groupKey, entry);
      }
      if (!entry.gare.some((g) => g.garaId === row.gara_id)) {
        entry.gare.push({
          garaId: row.gara_id,
          garaNome: row.gara_nome,
          statusLabel: row.status_label || 'Iscritto',
          societa: row.societa || '',
        });
      }
    }

    return Array.from(grouped.values());
  }
}

export const torneoRegistrationsService = new TorneoRegistrationsService();
