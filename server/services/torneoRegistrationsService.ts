import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { FitetClient } from './fitetClient';
import { scanAllTornei, type ScannedTorneoItem } from './torneiNotificationService';
import { parseDettaglioTorneo, parseIscrizioniGara } from '../parsers/torneiParser';

const BASE_URL = 'https://portale.fitet.org/risultati/tornei';
const TABLE_NAME = 'torneo_registrations';
const UPSERT_CHUNK_SIZE = 500;
const RECENT_TOURNAMENT_RETENTION_DAYS = 45;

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
   * Scansiona tutti i tornei FITeT attualmente `in_programma`, estrae gli iscritti
   * dalle relative gare e aggiorna la tabella `torneo_registrations` su Supabase.
   *
   * Progettato per mantenere RAM e CPU minime: processa un torneo alla volta
   * (concorrenza limitata sulle gare) senza trattenere HTML in memoria.
   */
  async syncUpcomingRegistrations(options?: {
    torneoConcurrency?: number;
    garaConcurrency?: number;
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
    const allTornei = await scanAllTornei(6);
    // Deduplica per com-idt: un torneo multi-categoria (es. Top 4-5-6) appare con più `tipo`
    // ma punta alla stessa pagina iscrizioni.php?IDT=...&COM=...
    const upcomingByComIdt = new Map<string, ScannedTorneoItem>();
    for (const t of allTornei) {
      if (t.status !== 'in_programma') continue;
      const comIdtKey = `${t.com}-${t.idt}`;
      if (!upcomingByComIdt.has(comIdtKey)) {
        upcomingByComIdt.set(comIdtKey, t);
      }
    }
    const upcoming = Array.from(upcomingByComIdt.values());
    const activeKeys = new Set(upcoming.map((t) => t.key));

    let processedTornei = 0;
    let totalRegistrations = 0;
    let tableMissing = false;

    for (const torneo of upcoming) {
      if (tableMissing) break;

      try {
        const rows = await this.scrapeSingleTorneoRegistrations(torneo, garaConcurrency);
        if (rows === null) continue; // fetch iscrizioni fallito, non toccare i dati esistenti

        // Sostituisce le righe del torneo in modo atomico per torneo_key
        const { error: delErr } = await this.supabase
          .from(TABLE_NAME)
          .delete()
          .eq('torneo_key', torneo.key);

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
      upcomingTornei: upcoming.length,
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
    let iscrizioniHtml = '';
    try {
      iscrizioniHtml = await FitetClient.fetchHtml(iscrizioniUrl);
    } catch {
      return null;
    }

    const dettaglio = parseDettaglioTorneo(
      '',
      iscrizioniHtml,
      torneo.idt,
      torneo.com,
      torneo.anno || 41
    );
    const gareIscrizioni = dettaglio.gare.filter((g) => g.mode === 'iscrizioni');
    if (gareIscrizioni.length === 0) return [];

    const dedup = new Map<string, DbRegistrationRow>();
    const nowIso = new Date().toISOString();
    let idx = 0;

    const worker = async () => {
      while (idx < gareIscrizioni.length) {
        const gara = gareIscrizioni[idx++];
        const garaUrl = `${BASE_URL}/iscrizioni_gara.php?GARA=${encodeURIComponent(
          gara.garaId
        )}&IDT=${torneo.idt}&COM=${torneo.com}&ANNO=${gara.anno || torneo.anno || 41}`;

        try {
          const garaHtml = await FitetClient.fetchHtml(garaUrl);
          const parsedGara = parseIscrizioniGara(garaHtml);

          for (const iscritto of parsedGara.iscritti) {
            if (iscritto.posizione <= 0 || /rinuncia/i.test(iscritto.statusLabel || '')) continue;
            const athleteNameNorm = normalizeRegistrationText(iscritto.nome);
            if (!athleteNameNorm) continue;

            const societaNorm = normalizeRegistrationText(iscritto.societa);
            const dedupKey = `${gara.garaId}__${athleteNameNorm}__${societaNorm}`;
            if (dedup.has(dedupKey)) continue;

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
              gara_id: String(gara.garaId),
              gara_nome: gara.nome || parsedGara.titoloGara || 'Gara',
              athlete_name: iscritto.nome,
              athlete_name_norm: athleteNameNorm,
              societa: iscritto.societa || '',
              societa_norm: societaNorm,
              status_label: iscritto.statusLabel || 'Iscritto',
              updated_at: nowIso,
            });
          }
        } catch {
          // Ignora la singola gara se non raggiungibile
        }
      }
    };

    await Promise.all(
      Array.from({ length: Math.min(garaConcurrency, gareIscrizioni.length) }, () => worker())
    );

    return Array.from(dedup.values());
  }

  private async cleanupFinishedTornei(activeKeys: Set<string>): Promise<number> {
    if (!this.supabase) return 0;

    const { data, error } = await this.supabase
      .from(TABLE_NAME)
      .select('torneo_key, data');

    if (error || !data) return 0;

    // Mantiene i tornei conclusi di recente (ultimi 45 giorni) finché le loro partite
    // non vengono assorbite nella classifica mensile FITeT, così AtletaModal può
    // continuare a leggere gli incontri live del torneo appena disputato.
    const cutoffMs = Date.now() - RECENT_TOURNAMENT_RETENTION_DAYS * 24 * 60 * 60 * 1000;
    const keyDates = new Map<string, number | null>();
    for (const r of data as Array<{ torneo_key: string; data?: string }>) {
      if (!r.torneo_key) continue;
      if (!keyDates.has(r.torneo_key)) {
        keyDates.set(r.torneo_key, parseItalianDateMs(r.data));
      }
    }

    const staleKeys = Array.from(keyDates.entries())
      .filter(([k, dateMs]) => {
        if (activeKeys.has(k)) return false;
        if (dateMs !== null && dateMs >= cutoffMs) return false;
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
