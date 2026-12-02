import fs from 'fs';
import path from 'path';
import * as cheerio from 'cheerio';
import { FitetClient } from './fitetClient';
import { getRuntimeCacheDir } from './runtimeCacheDir';
import { cacheService } from './cacheService';
import { DEFAULT_ID_CLASS, getLatestIdClass } from './rankingClassService';
import { formatSocietyName } from '../parsers/textUtils';
import { parseItalianNumber } from '../parsers/atletaParser';
import type { AthleteHomonymCandidate, AthleteSearchResult } from '../../src/types/fitet';
import defaultMapping from '../data/athlete_mapping.json';

const PROBE_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 ore
const MAX_HOMONYM_PROBES = 12;

export interface ResolveAthleteOptions {
  idClass?: number;
  camId?: number | string | null;
  societa?: string | null;
  regione?: string | null;
  excludeId?: string | null;
  forceProbe?: boolean;
}

export interface ResolveAthleteCandidatesResult {
  resolvedId: string | null;
  activeCandidates: AthleteHomonymCandidate[];
  allCandidates: AthleteHomonymCandidate[];
  isAmbiguous: boolean;
}

interface RawSearchCandidate {
  id: string;
  value: string;
  label?: string;
}

function normalizeLetters(s: string): string {
  return (s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z]/g, '')
    .toUpperCase();
}

function normalizeTokenSetKey(s: string): string {
  return (s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/['\u2018\u2019\u02BC`\u00B4]/g, ' ')
    .replace(/[^a-zA-Z\s]/g, ' ')
    .toUpperCase()
    .split(/\s+/)
    .filter(Boolean)
    .sort()
    .join(' ');
}

function isExactAthleteNameMatch(candidateValue: string, queryName: string): boolean {
  const cLetters = normalizeLetters(candidateValue);
  const qLetters = normalizeLetters(queryName);
  if (!cLetters || !qLetters) return false;
  if (cLetters === qLetters) return true;

  const cTokens = normalizeTokenSetKey(candidateValue);
  const qTokens = normalizeTokenSetKey(queryName);
  if (cTokens && qTokens && cTokens.includes(' ') && cTokens === qTokens) {
    return true;
  }
  return false;
}

function normalizeContextText(s?: string | null): string {
  return (s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase();
}

function extractLabelMeta(label?: string): { dataNascita: string | null; tessera: string | null } {
  const dateMatch = label ? label.match(/\((\d{2}\/\d{2}\/\d{4})\)/) : null;
  const tesseraMatch = label ? label.match(/\[(\d+)\]/) : null;
  return {
    dataNascita: dateMatch ? dateMatch[1] : null,
    tessera: tesseraMatch ? tesseraMatch[1] : null,
  };
}

function parseQuickAthleteProfile(
  html: string,
  id: string,
  fallbackName: string,
  fallbackMeta: { dataNascita: string | null; tessera: string | null }
): AthleteHomonymCandidate {
  const fotoUrl = `https://portale.fitet.org/images/atleti/${id}.jpg`;

  if (!html || /non sono presenti dettagli per questo atleta/i.test(html)) {
    return {
      id,
      nome: fallbackName,
      dataNascita: fallbackMeta.dataNascita,
      tessera: fallbackMeta.tessera,
      societa: null,
      regione: null,
      categoria: null,
      punti: null,
      stato: null,
      fotoUrl,
      isActive: false,
    };
  }

  const $ = cheerio.load(html);
  const nomeRaw = $('p.titolo').first().text().replace(/\s+/g, ' ').trim();
  const hasRealName = Boolean(nomeRaw && !/^Atleta\s+\d+$/i.test(nomeRaw));

  if (!hasRealName) {
    return {
      id,
      nome: fallbackName,
      dataNascita: fallbackMeta.dataNascita,
      tessera: fallbackMeta.tessera,
      societa: null,
      regione: null,
      categoria: null,
      punti: null,
      stato: null,
      fotoUrl,
      isActive: false,
    };
  }

  const getFieldValue = (label: string): string => {
    let result = '';
    $('td').each((_, td) => {
      const $td = $(td);
      if ($td.text().trim().toLowerCase().includes(label.toLowerCase())) {
        const nextTd = $td.next('td');
        if (nextTd.length > 0) {
          result = nextTd.text().replace(/\s+/g, ' ').trim();
          return false;
        }
      }
    });
    return result;
  };

  const dataNascitaRaw = getFieldValue('Dati di Nascita');
  const dataNascitaMatch = dataNascitaRaw.match(/(\d{2}\/\d{2}\/\d{4})/);
  const dataNascita = dataNascitaMatch ? dataNascitaMatch[1] : fallbackMeta.dataNascita;

  const societaRaw = getFieldValue("Societa' appartenenza") || getFieldValue('Societa') || '';
  const societa = societaRaw ? formatSocietyName(societaRaw) : null;
  const regione = getFieldValue('Regione') || null;

  const catRaw = getFieldValue('Categoria');
  let categoria: string | null = catRaw || null;
  let punti: number | null = null;
  const puntiMatch = catRaw.match(/punti\s*([\d\.,]+)/i);
  if (puntiMatch) {
    punti = Math.round(parseItalianNumber(puntiMatch[1]));
    categoria = catRaw.replace(/punti\s*[\d\.,]+/i, '').trim() || null;
  }

  let stato: string | null = $('.style5').text().trim() || null;
  if (!stato) {
    const classNum = $('p.classifica').text().trim();
    stato = classNum ? `N. ${classNum}` : null;
  }

  return {
    id,
    nome: nomeRaw || fallbackName,
    dataNascita,
    tessera: fallbackMeta.tessera,
    societa,
    regione,
    categoria,
    punti,
    stato,
    fotoUrl,
    isActive: true,
  };
}

function sortHomonymCandidates(list: AthleteHomonymCandidate[]): AthleteHomonymCandidate[] {
  return [...list].sort((a, b) => {
    if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
    const ptsA = typeof a.punti === 'number' ? a.punti : -1;
    const ptsB = typeof b.punti === 'number' ? b.punti : -1;
    if (ptsA !== ptsB) return ptsB - ptsA;
    const idA = parseInt(a.id, 10) || 0;
    const idB = parseInt(b.id, 10) || 0;
    return idB - idA;
  });
}

export class AthleteResolver {
  private staticMappingFile: string;
  private runtimeMappingFile: string;
  private mapping: Record<string, string>;
  private championshipMapping = new Map<number, Record<string, string>>();
  private ambiguousNames = new Set<string>();
  private resolvedChampionships = new Set<number>();

  constructor() {
    this.mapping = { ...defaultMapping };
    this.staticMappingFile = path.resolve(process.cwd(), 'server', 'data', 'athlete_mapping.json');
    this.runtimeMappingFile = path.join(getRuntimeCacheDir(), 'athlete_mapping.json');
    this.loadMapping();
  }

  private loadMapping() {
    try {
      if (fs.existsSync(this.runtimeMappingFile)) {
        const content = fs.readFileSync(this.runtimeMappingFile, 'utf8');
        this.mapping = { ...this.mapping, ...JSON.parse(content) };
      }
      if (fs.existsSync(this.staticMappingFile)) {
        const content = fs.readFileSync(this.staticMappingFile, 'utf8');
        this.mapping = { ...this.mapping, ...JSON.parse(content) };
      }
    } catch {
      this.mapping = { ...defaultMapping };
    }
  }

  private saveMapping() {
    try {
      const dir = path.dirname(this.runtimeMappingFile);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(this.runtimeMappingFile, JSON.stringify(this.mapping, null, 2), 'utf8');
    } catch {
      // Ignored in read-only serverless environment
    }
  }

  public reloadMapping() {
    this.loadMapping();
  }

  public invalidateMappingId(name: string, badId: string): void {
    const cleanName = (name || '').trim().toUpperCase().replace(/\s+/g, ' ');
    if (!cleanName) return;
    if (this.mapping[cleanName] === badId) {
      delete this.mapping[cleanName];
      this.saveMapping();
    }
    this.ambiguousNames.add(cleanName);
  }

  getMapping(): Record<string, string> {
    this.loadMapping();
    return { ...this.mapping };
  }

  getChampionshipMapping(cam: number): Record<string, string> {
    return { ...(this.championshipMapping.get(cam) || {}) };
  }

  /**
   * Verifica in parallelo quali candidati omonimi hanno una scheda attiva nella classifica FITeT corrente.
   */
  async probeCandidates(
    candidates: RawSearchCandidate[],
    idClass?: number,
    maxBudgetMs = 4500
  ): Promise<AthleteHomonymCandidate[]> {
    if (!candidates || candidates.length === 0) return [];

    const resolvedIdClass = idClass ?? await getLatestIdClass(false, false).catch(() => DEFAULT_ID_CLASS);

    // Deduplica per ID e ordina dal più recente (ID più alto -> più probabile che sia attivo)
    const uniqueMap = new Map<string, RawSearchCandidate>();
    for (const c of candidates) {
      if (c && c.id && /^\d+$/.test(c.id) && !uniqueMap.has(c.id)) {
        uniqueMap.set(c.id, c);
      }
    }

    const sortedRaw = Array.from(uniqueMap.values()).sort((a, b) => {
      return (parseInt(b.id, 10) || 0) - (parseInt(a.id, 10) || 0);
    });

    const probed: AthleteHomonymCandidate[] = [];
    const toFetch: RawSearchCandidate[] = [];

    for (const item of sortedRaw) {
      const cacheKey = `probe_atleta_${item.id}_c${resolvedIdClass}`;
      const cached = cacheService.get<AthleteHomonymCandidate>(cacheKey);
      if (cached) {
        probed.push(cached);
      } else if (toFetch.length < MAX_HOMONYM_PROBES) {
        toFetch.push(item);
      }
    }

    if (toFetch.length > 0) {
      const deadline = Date.now() + maxBudgetMs;
      const batchSize = 3;

      for (let i = 0; i < toFetch.length; i += batchSize) {
        if (Date.now() >= deadline) break;
        const batch = toFetch.slice(i, i + batchSize);
        const batchResults = await Promise.all(
          batch.map(async (item) => {
            const meta = extractLabelMeta(item.label);
            try {
              const html = await FitetClient.fetchSchedaAtleta(item.id, resolvedIdClass);
              const parsed = parseQuickAthleteProfile(html, item.id, item.value, meta);
              cacheService.set(`probe_atleta_${item.id}_c${resolvedIdClass}`, parsed, PROBE_CACHE_TTL_MS);
              return parsed;
            } catch {
              return {
                id: item.id,
                nome: item.value,
                dataNascita: meta.dataNascita,
                tessera: meta.tessera,
                societa: null,
                regione: null,
                categoria: null,
                punti: null,
                stato: null,
                fotoUrl: `https://portale.fitet.org/images/atleti/${item.id}.jpg`,
                isActive: false,
              } satisfies AthleteHomonymCandidate;
            }
          })
        );
        probed.push(...batchResults);
      }
    }

    return sortHomonymCandidates(probed);
  }

  /**
   * Arricchisce i risultati di ricerca (/api/search-atleta) quando sono presenti omonimi,
   * così da mostrare prima gli atleti attivi (con società, regione, punti) e segnalare quelli inattivi.
   */
  async enrichSearchHomonyms(
    results: AthleteSearchResult[],
    idClass?: number,
    maxBudgetMs = 2500
  ): Promise<AthleteSearchResult[]> {
    if (!results || results.length < 2) return results;

    // Raggruppa per nome normalizzato
    const groups = new Map<string, AthleteSearchResult[]>();
    for (const item of results) {
      const key = normalizeLetters(item.value);
      if (!key) continue;
      const arr = groups.get(key) || [];
      arr.push(item);
      groups.set(key, arr);
    }

    const homonymGroups = Array.from(groups.values()).filter((g) => g.length >= 2);
    if (homonymGroups.length === 0) return results;

    // Evita di rallentare ricerche generiche con decine di gruppi omonimi (es. solo "Rossi"):
    // sonda solo se i candidati omonimi nei primi risultati sono al massimo 15.
    const toProbe: RawSearchCandidate[] = [];
    for (const group of homonymGroups) {
      for (const item of group) {
        if (toProbe.length >= MAX_HOMONYM_PROBES) break;
        toProbe.push({ id: item.id, value: item.value, label: item.label });
      }
      if (toProbe.length >= MAX_HOMONYM_PROBES) break;
    }

    if (toProbe.length === 0) return results;

    const probed = await this.probeCandidates(toProbe, idClass, maxBudgetMs);
    const probedById = new Map(probed.map((p) => [p.id, p]));

    const enriched = results.map((item) => {
      const info = probedById.get(item.id);
      if (!info) return item;
      return {
        ...item,
        dataNascita: info.dataNascita || item.dataNascita || null,
        societa: info.societa,
        regione: info.regione,
        categoria: info.categoria,
        punti: info.punti,
        isActive: info.isActive,
      };
    });

    // Riordina all'interno dei gruppi di omonimi (e promuove gli omonimi attivi sopra gli inattivi)
    const indexById = new Map(enriched.map((item, idx) => [item.id, idx]));
    return [...enriched].sort((a, b) => {
      const aActive = a.isActive;
      const bActive = b.isActive;
      // Solo se almeno uno è stato sondato e appartengono allo stesso nome (o uno è esplicitamente inattivo)
      const sameName = normalizeLetters(a.value) === normalizeLetters(b.value);
      if (sameName && aActive !== bActive) {
        if (aActive === true) return -1;
        if (bActive === true) return 1;
        if (aActive === false) return 1;
        if (bActive === false) return -1;
      }
      if (sameName && aActive === true && bActive === true) {
        const ptsA = typeof a.punti === 'number' ? a.punti : -1;
        const ptsB = typeof b.punti === 'number' ? b.punti : -1;
        if (ptsA !== ptsB) return ptsB - ptsA;
        return (parseInt(b.id, 10) || 0) - (parseInt(a.id, 10) || 0);
      }
      // Spinge gli omonimi noti come inattivi verso il fondo rispetto agli altri risultati esatti
      if (aActive === false && bActive !== false) return 1;
      if (bActive === false && aActive !== false) return -1;
      return (indexById.get(a.id) ?? 0) - (indexById.get(b.id) ?? 0);
    });
  }

  /**
   * Risolve un nominativo atleta gestendo omonimi e profili inattivi/storici su FITeT.
   */
  async resolveAthleteCandidates(
    name: string,
    options: ResolveAthleteOptions = {}
  ): Promise<ResolveAthleteCandidatesResult> {
    const cleanName = (name || '').trim().toUpperCase().replace(/\s+/g, ' ');
    if (!cleanName) {
      return { resolvedId: null, activeCandidates: [], allCandidates: [], isAmbiguous: false };
    }

    const excludeId = options.excludeId ? String(options.excludeId).trim() : null;

    // 1. Se abbiamo il camId e l'atleta è già stato indicizzato da percentuali.php di quel campionato, usa quello!
    if (options.camId && !options.forceProbe) {
      const camNum = Number(options.camId);
      if (Number.isFinite(camNum) && camNum > 0) {
        const camMap = this.championshipMapping.get(camNum);
        const camMatchedId = camMap?.[cleanName];
        if (camMatchedId && camMatchedId !== excludeId) {
          return {
            resolvedId: camMatchedId,
            activeCandidates: [],
            allCandidates: [],
            isAmbiguous: false,
          };
        }
      }
    }

    // 2. Ricerca dinamica sull'autocomplete FITeT
    try {
      let results = await FitetClient.searchAtleta(cleanName);
      let exactMatches = results.filter((r) => isExactAthleteNameMatch(r.value, cleanName));

      // Fallback se l'ordine cognome/nome o apostrofi non hanno dato match diretti
      if (exactMatches.length === 0 && cleanName.includes(' ')) {
        const words = cleanName.split(' ').filter(Boolean);
        const surname = words[0];
        if (surname && surname.length >= 2) {
          const byFirst = await FitetClient.searchAtleta(surname);
          exactMatches = byFirst.filter((r) => isExactAthleteNameMatch(r.value, cleanName));
          if (exactMatches.length === 0 && words.length >= 2) {
            const lastWord = words[words.length - 1];
            if (lastWord && lastWord.length >= 2 && lastWord !== surname) {
              const byLast = await FitetClient.searchAtleta(lastWord);
              exactMatches = byLast.filter((r) => isExactAthleteNameMatch(r.value, cleanName));
            }
          }
          if (results.length === 0) results = byFirst;
        }
      }

      // Se non esistono match esatti, prova un match parziale univoco o il mapping statico
      if (exactMatches.length === 0) {
        const target = normalizeLetters(cleanName);
        const partial = results.find(
          (r) =>
            r.id !== excludeId &&
            (normalizeLetters(r.value).includes(target) || target.includes(normalizeLetters(r.value)))
        );
        if (partial) {
          return {
            resolvedId: partial.id,
            activeCandidates: [],
            allCandidates: [],
            isAmbiguous: false,
          };
        }
        const mapped = this.mapping[cleanName];
        if (mapped && mapped !== excludeId && !options.forceProbe) {
          return {
            resolvedId: mapped,
            activeCandidates: [],
            allCandidates: [],
            isAmbiguous: false,
          };
        }
        return { resolvedId: null, activeCandidates: [], allCandidates: [], isAmbiguous: false };
      }

      // 3. Caso semplice: esiste un solo record FITeT con quel nominativo (nessuna omonimia)
      if (exactMatches.length === 1) {
        const single = exactMatches[0];
        if (excludeId && single.id === excludeId) {
          return { resolvedId: null, activeCandidates: [], allCandidates: [], isAmbiguous: false };
        }
        if (!this.ambiguousNames.has(cleanName)) {
          this.mapping[cleanName] = single.id;
          this.saveMapping();
        }
        return {
          resolvedId: single.id,
          activeCandidates: [],
          allCandidates: [],
          isAmbiguous: false,
        };
      }

      // 4. Caso OMONIMI (>= 2 record FITeT con lo stesso nominativo, es. RIZZO MARCO o ROSSI MARCO)
      this.ambiguousNames.add(cleanName);
      const probed = await this.probeCandidates(exactMatches, options.idClass, 5000);
      const activeCandidates = probed.filter((c) => c.isActive && c.id !== excludeId);

      // 4a. Un solo omonimo attivo (es. RIZZO MARCO: 2 inattivi + 1 attivo -> 830618)
      if (activeCandidates.length === 1) {
        const winner = activeCandidates[0];
        if (!excludeId) {
          this.mapping[cleanName] = winner.id;
          this.saveMapping();
        }
        return {
          resolvedId: winner.id,
          activeCandidates,
          allCandidates: probed,
          isAmbiguous: false,
        };
      }

      // 4b. Più omonimi attivi: prova a disambiguare tramite contesto (società / regione)
      if (activeCandidates.length >= 2) {
        const ctxSocieta = normalizeContextText(options.societa);
        if (ctxSocieta && ctxSocieta.length >= 3) {
          const bySoc = activeCandidates.filter((c) => {
            const cSoc = normalizeContextText(c.societa);
            return cSoc && (cSoc.includes(ctxSocieta) || ctxSocieta.includes(cSoc));
          });
          if (bySoc.length === 1) {
            return {
              resolvedId: bySoc[0].id,
              activeCandidates,
              allCandidates: probed,
              isAmbiguous: false,
            };
          }
        }

        const ctxRegione = normalizeContextText(options.regione);
        if (ctxRegione && ctxRegione.length >= 3) {
          const byReg = activeCandidates.filter((c) => {
            const cReg = normalizeContextText(c.regione);
            return cReg && (cReg === ctxRegione || cReg.includes(ctxRegione));
          });
          if (byReg.length === 1) {
            return {
              resolvedId: byReg[0].id,
              activeCandidates,
              allCandidates: probed,
              isAmbiguous: false,
            };
          }
        }

        // Non disambiguabile automaticamente: segnala ambiguità con la lista dei candidati attivi
        return {
          resolvedId: null,
          activeCandidates,
          allCandidates: probed,
          isAmbiguous: true,
        };
      }

      // 4c. Nessun omonimo attivo nella classifica corrente
      return {
        resolvedId: null,
        activeCandidates: [],
        allCandidates: probed,
        isAmbiguous: false,
      };
    } catch (err) {
      console.warn(`Dynamic athlete resolution failed for ${cleanName}:`, err);
      const mapped = this.mapping[cleanName];
      if (mapped && mapped !== excludeId && !options.forceProbe) {
        return { resolvedId: mapped, activeCandidates: [], allCandidates: [], isAmbiguous: false };
      }
      return { resolvedId: null, activeCandidates: [], allCandidates: [], isAmbiguous: false };
    }
  }

  /**
   * Resolves athlete name to a single ID, preferring active homonyms over inactive records.
   */
  async resolveAthleteId(name: string, options: ResolveAthleteOptions = {}): Promise<string | null> {
    const cleanName = (name || '').trim().toUpperCase().replace(/\s+/g, ' ');
    if (!cleanName) return null;

    if (options.camId && !options.forceProbe) {
      const camNum = Number(options.camId);
      const camMatched = Number.isFinite(camNum) ? this.championshipMapping.get(camNum)?.[cleanName] : undefined;
      if (camMatched && camMatched !== options.excludeId) {
        return camMatched;
      }
    }

    if (
      !options.forceProbe &&
      !options.excludeId &&
      !options.societa &&
      !options.regione &&
      this.mapping[cleanName] &&
      !this.ambiguousNames.has(cleanName)
    ) {
      return this.mapping[cleanName];
    }

    const res = await this.resolveAthleteCandidates(cleanName, options);
    if (res.resolvedId) return res.resolvedId;
    if (res.activeCandidates.length > 0) return res.activeCandidates[0].id;
    return null;
  }

  /**
   * Resolves all athlete IDs for a given championship by crawling percentuali.php of its teams
   */
  async resolveAthletesForChampionship(cam: number, squadraIds: string[]): Promise<Record<string, string>> {
    if (!squadraIds || squadraIds.length === 0 || this.resolvedChampionships.has(cam)) {
      return this.getMapping();
    }
    this.resolvedChampionships.add(cam);

    const camMap: Record<string, string> = this.championshipMapping.get(cam) || {};
    let newFound = 0;
    await Promise.all(
      squadraIds.map(async (sqId) => {
        try {
          const text = await FitetClient.fetchHtml(
            `https://portale.fitet.org/risultati/campionati/percentuali.php?SQUADRA=${sqId}&CAM=${cam}`
          );
          const $p = cheerio.load(text);
          $p('a[href*="IDA="]').each((_, a) => {
            const href = $p(a).attr('href') || '';
            const m = href.match(/IDA=(\d+)/i);
            const name = $p(a).text().replace(/\s+/g, ' ').trim().toUpperCase();
            if (m && name) {
              camMap[name] = m[1];
              if (!this.mapping[name]) {
                this.mapping[name] = m[1];
                newFound++;
              } else if (this.mapping[name] !== m[1]) {
                // Omonimo rilevato in due campionati/squadre diverse: marcalo come ambiguo
                this.ambiguousNames.add(name);
              }
            }
          });
        } catch (err) {
          console.warn(`Error resolving athletes from team ${sqId} in CAM ${cam}:`, err);
        }
      })
    );

    this.championshipMapping.set(cam, camMap);

    if (newFound > 0) {
      this.saveMapping();
      console.log(`[AthleteResolver] Auto-indexed ${newFound} new athletes for CAM ${cam}. Total indexed: ${Object.keys(this.mapping).length}`);
    }

    return this.getMapping();
  }
}

export const athleteResolver = new AthleteResolver();
