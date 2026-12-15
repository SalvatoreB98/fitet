import { FitetClient } from './fitetClient';
import { cacheService } from './cacheService';
import { athleteResolver } from './athleteResolver';
import {
  torneoRegistrationsService,
  normalizeRegistrationText,
  parseItalianDateMs,
  societiesMatch,
} from './torneoRegistrationsService';
import {
  parseGestioneGara,
  parseRisultatiGironi,
  parseRisultatiTabellone,
} from '../parsers/torneiParser';
import type {
  AtletaTorneiPartiteResponse,
  PartitaTorneoLiveAtleta,
  TorneoMatchItem,
} from '../../src/types/fitet';

const BASE_URL = 'https://portale.fitet.org/risultati/tornei';
const GARA_MATCHES_LIVE_TTL_MS = 15 * 60 * 1000; // 15 minuti per tornei in corso / appena conclusi
const GARA_MATCHES_DONE_TTL_MS = 24 * 60 * 60 * 1000; // 24 ore per tornei conclusi (> 7 giorni)

interface CachedGaraMatch {
  atleta1: string;
  atleta1Norm: string;
  atleta1Tokens: string;
  atleta1Id?: string | null;
  societa1Norm: string;
  atleta2: string;
  atleta2Norm: string;
  atleta2Tokens: string;
  atleta2Id?: string | null;
  societa2Norm: string;
  set1: number;
  set2: number;
  sets: Array<{ p1: number; p2: number }>;
  vincitore: 1 | 2;
  fase: string;
  orderIndex: number;
}

interface CachedGaraPayload {
  titoloGara: string;
  matches: CachedGaraMatch[];
}

function tokenSetKey(normText: string): string {
  return normText
    .split(' ')
    .filter(Boolean)
    .sort()
    .join(' ');
}

function isSameAthleteName(
  candNorm: string,
  candTokens: string,
  targetNorm: string,
  targetTokens: string
): boolean {
  if (!candNorm || !targetNorm) return false;
  if (candNorm === targetNorm) return true;
  if (candTokens && targetTokens && candTokens.includes(' ') && candTokens === targetTokens) {
    return true;
  }
  return false;
}

function isByeOrEmptyName(name?: string): boolean {
  const clean = (name || '').trim().toUpperCase();
  if (!clean) return true;
  return (
    clean === 'BYE' ||
    clean === '---' ||
    clean === '-' ||
    clean === 'N.D.' ||
    /^BYE\b/.test(clean)
  );
}

function cleanMojibake(text: string): string {
  return (text || '').replace(/Â°/g, '°').replace(/Âª/g, 'ª').trim();
}

function formatShortPhaseLabel(label: string): string {
  const lower = (label || '').toLowerCase();
  if (lower.includes('finale') && !lower.includes('semi') && !lower.includes('quart') && !lower.includes('ottav')) {
    return 'FIN';
  }
  if (lower.includes('semi')) return 'SF';
  if (lower.includes('quart')) return 'QF';
  if (lower.includes('ottav')) return '1/8';
  if (lower.includes('sedices') || lower.includes('16')) return '1/16';
  if (lower.includes('32')) return '1/32';
  if (lower.includes('64')) return '1/64';
  if (lower.includes('128')) return '1/128';
  return label.trim() || 'TAB';
}

function toCachedMatch(
  m: TorneoMatchItem,
  fase: string,
  orderIndex: number
): CachedGaraMatch | null {
  if (isByeOrEmptyName(m.atleta1) || isByeOrEmptyName(m.atleta2)) return null;
  // Considera solo partite effettivamente disputate con vincitore o set registrati
  let vincitore = m.vincitore;
  if (vincitore === null) {
    if (m.set1 > m.set2) vincitore = 1;
    else if (m.set2 > m.set1) vincitore = 2;
    else return null;
  }
  if (m.set1 === 0 && m.set2 === 0 && m.sets.length === 0) return null;

  const atleta1Norm = normalizeRegistrationText(m.atleta1);
  const atleta2Norm = normalizeRegistrationText(m.atleta2);
  if (!atleta1Norm || !atleta2Norm) return null;

  return {
    atleta1: m.atleta1,
    atleta1Norm,
    atleta1Tokens: tokenSetKey(atleta1Norm),
    atleta1Id: m.atleta1Id || null,
    societa1Norm: normalizeRegistrationText(m.societa1 || ''),
    atleta2: m.atleta2,
    atleta2Norm,
    atleta2Tokens: tokenSetKey(atleta2Norm),
    atleta2Id: m.atleta2Id || null,
    societa2Norm: normalizeRegistrationText(m.societa2 || ''),
    set1: m.set1,
    set2: m.set2,
    sets: m.sets || [],
    vincitore,
    fase,
    orderIndex,
  };
}

/**
 * Carica e mette in cache tutte le partite disputate (gironi + tabellone) di una singola gara di torneo.
 * Cache condivisa fra tutti gli atleti iscritti alla stessa gara.
 */
async function loadGaraAllMatches(
  idt: number,
  com: number,
  anno: number,
  garaId: string,
  torneoDateMs: number | null,
  forceRefresh = false
): Promise<CachedGaraPayload> {
  const cacheKey = `torneo_gara_live_matches_${idt}_${com}_${anno}_${garaId}`;
  if (!forceRefresh) {
    const cached = cacheService.get<CachedGaraPayload>(cacheKey);
    if (cached) return cached;
  }

  const mapping = athleteResolver.getMapping();
  const gestioneUrl = `${BASE_URL}/gestione_gare_n.php?ANNO=${anno}&GARA=${encodeURIComponent(
    garaId
  )}&IDT=${idt}&COM=${com}&TAB=0`;

  const gestioneHtml = await FitetClient.fetchHtml(gestioneUrl, false, undefined, forceRefresh).catch(() => '');
  const meta = parseGestioneGara(gestioneHtml, mapping);

  if (meta.gironiRanges.length === 0 && meta.turniTabellone.length === 0) {
    const emptyPayload: CachedGaraPayload = {
      titoloGara: meta.titoloGara || '',
      matches: [],
    };
    cacheService.set(cacheKey, emptyPayload, GARA_MATCHES_LIVE_TTL_MS);
    return emptyPayload;
  }

  const allMatches: CachedGaraMatch[] = [];
  let seq = 0;

  // 1. Gironi: una singola richiesta COD_1=1&COD_2=<maxCod> copre tutti i gironi della gara
  if (meta.gironiRanges.length > 0) {
    const maxCod = Math.max(...meta.gironiRanges.map((r) => r.cod2), 1);
    const minCod = Math.min(...meta.gironiRanges.map((r) => r.cod1), 1);
    const bulkUrl = `${BASE_URL}/risultati.php?COD_1=${minCod}&COD_2=${maxCod}&IDT=${idt}&ANNO=${anno}&GARA=${encodeURIComponent(
      garaId
    )}&COM=${com}`;

    let gironi = parseRisultatiGironi(
      await FitetClient.fetchHtml(bulkUrl, false, undefined, forceRefresh).catch(() => ''),
      mapping
    );

    // Fallback sui range singoli solo se la bulk fetch non ha restituito nulla
    if (gironi.length === 0 && meta.gironiRanges.length > 1) {
      const rangeResults = await Promise.all(
        meta.gironiRanges.map(async (r) => {
          const url = `${BASE_URL}/risultati.php?COD_1=${r.cod1}&COD_2=${r.cod2}&IDT=${idt}&ANNO=${anno}&GARA=${encodeURIComponent(
            garaId
          )}&COM=${com}`;
          const html = await FitetClient.fetchHtml(url, false, undefined, forceRefresh).catch(() => '');
          return parseRisultatiGironi(html, mapping);
        })
      );
      gironi = rangeResults.flat();
    }

    for (const girone of gironi) {
      for (const m of girone.partite) {
        const converted = toCachedMatch(m, 'GIR', seq++);
        if (converted) allMatches.push(converted);
      }
    }
  }

  // 2. Tabellone eliminazione diretta: ordina dai turni iniziali (es. 64esimi) fino alla Finale (9)
  if (meta.turniTabellone.length > 0) {
    const sortedTurni = [...meta.turniTabellone].sort((a, b) => a.turno - b.turno);
    const turniResults = await Promise.all(
      sortedTurni.map(async (t) => {
        const url = `${BASE_URL}/risultati_tabellone.php?TAB=${t.tab}&TURNO=${t.turno}&ANNO=${anno}&IDT=${idt}&GARA=${encodeURIComponent(
          garaId
        )}&COM=${com}`;
        const html = await FitetClient.fetchHtml(url, false, undefined, forceRefresh).catch(() => '');
        return {
          fase: formatShortPhaseLabel(t.label),
          matches: parseRisultatiTabellone(html, mapping),
        };
      })
    );

    for (const tr of turniResults) {
      for (const m of tr.matches) {
        const converted = toCachedMatch(m, tr.fase, seq++);
        if (converted) allMatches.push(converted);
      }
    }
  }

  const isOldFinished =
    allMatches.length > 0 &&
    torneoDateMs !== null &&
    (Date.now() - torneoDateMs > 7 * 24 * 60 * 60 * 1000 ||
      (Boolean(meta.vincitore) && Date.now() - torneoDateMs > 3 * 24 * 60 * 60 * 1000));

  const payload: CachedGaraPayload = {
    titoloGara: meta.titoloGara || '',
    matches: allMatches,
  };

  cacheService.set(
    cacheKey,
    payload,
    isOldFinished ? GARA_MATCHES_DONE_TTL_MS : GARA_MATCHES_LIVE_TTL_MS
  );
  return payload;
}

/**
 * Estrae le partite disputate nei tornei in programma / recenti a cui l'atleta risulta iscritto
 * su Supabase (`torneo_registrations`), così da mostrarle e conteggiarle in AtletaModal
 * anche prima dell'uscita della classifica mensile FITeT.
 */
export async function getAtletaLiveTorneiPartite(params: {
  nome: string;
  societa?: string;
  atletaId?: string;
  forceRefresh?: boolean;
}): Promise<AtletaTorneiPartiteResponse> {
  const targetNorm = normalizeRegistrationText(params.nome);
  if (!targetNorm) {
    return { matches: [], torneiChecked: 0 };
  }
  const targetTokens = tokenSetKey(targetNorm);
  const targetSocNorm = normalizeRegistrationText(params.societa || '');

  const registrations = await torneoRegistrationsService.getUpcomingForAthlete(
    params.nome,
    params.societa,
    { includeRecentPlayed: true }
  );

  if (registrations.length === 0) {
    return { matches: [], torneiChecked: 0 };
  }

  // Controlla solo i tornei già iniziati o disputati (data <= oggi + 1 giorno per fuso/multi-giorno)
  const tomorrowCutoffMs = Date.now() + 24 * 60 * 60 * 1000;
  const eligibleTornei = registrations.filter((reg) => {
    const dateMs = parseItalianDateMs(reg.data);
    if (dateMs === null) return true;
    return dateMs <= tomorrowCutoffMs;
  });

  if (eligibleTornei.length === 0) {
    return { matches: [], torneiChecked: 0 };
  }

  const mapping = athleteResolver.getMapping();
  const resolveOpponentId = (name: string, existingId?: string | null): string | undefined => {
    if (existingId && /^\d+$/.test(existingId)) return existingId;
    const clean = (name || '').trim().toUpperCase().replace(/\s+/g, ' ');
    if (!clean) return undefined;
    if (mapping[clean]) return mapping[clean];
    const parts = clean.split(' ');
    if (parts.length === 2) {
      const swapped = `${parts[1]} ${parts[0]}`;
      if (mapping[swapped]) return mapping[swapped];
    }
    return undefined;
  };

  // Costruisce la lista di gare Singolo da ispezionare
  const tasks: Array<{
    idt: number;
    com: number;
    anno: number;
    torneoNome: string;
    data: string;
    dateMs: number | null;
    garaId: string;
    garaNome: string;
  }> = [];

  for (const reg of eligibleTornei) {
    const dateMs = parseItalianDateMs(reg.data);
    for (const g of reg.gare) {
      // Le gare di doppio non entrano nelle statistiche individuali FITeT
      if (/\bdoppio\b/i.test(g.garaNome || '')) continue;
      tasks.push({
        idt: reg.idt,
        com: reg.com,
        anno: reg.anno || 41,
        torneoNome: cleanMojibake(reg.torneoNome || reg.luogo || 'Torneo FITeT'),
        data: reg.data || '',
        dateMs,
        garaId: g.garaId,
        garaNome: cleanMojibake(g.garaNome || `Gara ${g.garaId}`),
      });
    }
  }

  const collected: Array<PartitaTorneoLiveAtleta & { _sortTs: number; _order: number }> = [];
  const seenKeys = new Set<string>();

  // Esegui le gare con concorrenza limitata (max 4) per non sovraccaricare FITeT
  let idx = 0;
  const concurrency = Math.min(4, tasks.length);
  const worker = async () => {
    while (idx < tasks.length) {
      const task = tasks[idx++];
      try {
        const garaPayload = await loadGaraAllMatches(
          task.idt,
          task.com,
          task.anno,
          task.garaId,
          task.dateMs,
          params.forceRefresh
        );

        for (const m of garaPayload.matches) {
          const isPlayer1 =
            (params.atletaId && m.atleta1Id === params.atletaId) ||
            (isSameAthleteName(m.atleta1Norm, m.atleta1Tokens, targetNorm, targetTokens) &&
              (!targetSocNorm || !m.societa1Norm || societiesMatch(m.societa1Norm, targetSocNorm)));
          const isPlayer2 =
            !isPlayer1 &&
            ((params.atletaId && m.atleta2Id === params.atletaId) ||
              (isSameAthleteName(m.atleta2Norm, m.atleta2Tokens, targetNorm, targetTokens) &&
                (!targetSocNorm || !m.societa2Norm || societiesMatch(m.societa2Norm, targetSocNorm))));

          if (!isPlayer1 && !isPlayer2) continue;

          const isVittoria = isPlayer1 ? m.vincitore === 1 : m.vincitore === 2;
          const mySets = isPlayer1 ? m.set1 : m.set2;
          const oppSets = isPlayer1 ? m.set2 : m.set1;
          const avversario = isPlayer1 ? m.atleta2 : m.atleta1;
          const avversarioId = resolveOpponentId(
            avversario,
            isPlayer1 ? m.atleta2Id : m.atleta1Id
          );

          const formattedSets = m.sets.map((s) =>
            isPlayer1 ? `${s.p1}-${s.p2}` : `${s.p2}-${s.p1}`
          );

          const dedupKey = `${task.com}_${task.idt}_${task.garaId}_${m.fase}_${normalizeRegistrationText(
            avversario
          )}_${mySets}-${oppSets}`;
          if (seenKeys.has(dedupKey)) continue;
          seenKeys.add(dedupKey);

          collected.push({
            data: task.data,
            torneo: task.torneoNome,
            gara: cleanMojibake(garaPayload.titoloGara || task.garaNome || `Gara ${task.garaId}`),
            avversario,
            avversarioId,
            risultatoSet: `${mySets}-${oppSets}`,
            sets: formattedSets,
            fase: m.fase,
            risultato: isVittoria ? 'V' : 'S',
            isVittoria,
            idt: task.idt,
            com: task.com,
            garaId: task.garaId,
            playOrder: m.orderIndex,
            isFromLiveTorneo: true,
            _sortTs: task.dateMs ?? 0,
            _order: m.orderIndex,
          });
        }
      } catch (err) {
        console.warn(
          `[AtletaTorneiMatches] Errore caricamento gara IDT=${task.idt} COM=${task.com} GARA=${task.garaId}:`,
          err
        );
      }
    }
  };

  await Promise.all(Array.from({ length: concurrency }, () => worker()));

  // Ordina per data decrescente e, a parità di torneo, ordine cronologico inverso (Finale prima dei gironi)
  collected.sort((a, b) => {
    if (b._sortTs !== a._sortTs) return b._sortTs - a._sortTs;
    return b._order - a._order;
  });

  const matches: PartitaTorneoLiveAtleta[] = collected.map(({ _sortTs, _order, ...rest }) => rest);
  return {
    matches,
    torneiChecked: eligibleTornei.length,
  };
}
