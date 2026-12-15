import {
  DettaglioAtleta,
  PartitaCampionatoAtleta,
  PartitaRankingCampionato,
  PartitaRankingTorneo,
  PartitaTorneoLiveAtleta,
} from '../types/fitet';

export interface EnrichedRankingCampionatoMatch extends PartitaRankingCampionato {
  giornata?: number;
  sets?: string[];
  isFromLiveGirone?: boolean;
  chronoOrder?: number;
}

export interface EnrichedRankingTorneoMatch extends PartitaRankingTorneo {
  sets?: string[];
  isFromLiveTorneo?: boolean;
  idt?: number;
  com?: number;
  garaId?: string;
  playOrder?: number;
  chronoOrder?: number;
}

export interface AthleteFormBadge {
  esito: 'V' | 'S';
  data: string;
  avversario: string;
  evento?: string;
  isVittoria: boolean;
  risultatoSet?: string;
  giornata?: number;
}

export interface AggregatedAthleteStats {
  partiteGiocate: number;
  partiteVinte: number;
  partitePerse: number;
  percentualePositiva: number;
  campionatoGiocate: number;
  campionatoVinte: number;
  campionatoPerse: number;
  campionatoPercentuale: number;
  torneiGiocate: number;
  torneiVinte: number;
  torneiPerse: number;
  matchedRankingByGironeIndex: Array<PartitaRankingCampionato | undefined>;
  extraGironeMatches: PartitaCampionatoAtleta[];
  mergedCampionatoMatches: EnrichedRankingCampionatoMatch[];
  extraTorneiMatches: PartitaTorneoLiveAtleta[];
  mergedTorneiMatches: EnrichedRankingTorneoMatch[];
  badges: AthleteFormBadge[];
}

const normOpp = (s?: string): string =>
  (s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

const isSameOpponent = (aRaw?: string, bRaw?: string): boolean => {
  const a = normOpp(aRaw);
  const b = normOpp(bRaw);
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.length >= 4 && b.length >= 4 && (a.includes(b) || b.includes(a))) {
    return true;
  }
  return false;
};

/**
 * Aggrega senza duplicazioni né omissioni le partite provenienti dalla scheda
 * ranking FITeT (#fragment-1 / #fragment-3) e le partite live del campionato
 * (/api/atleta-campionato-partite), ricalcolando il totale aggiornato.
 */
export const parseMatchDateValue = (value?: string): number => {
  if (!value) return 0;
  const s = value.trim();

  const dmyMatch = s.match(/^(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{2,4})$/);
  if (dmyMatch) {
    const day = parseInt(dmyMatch[1], 10);
    const month = parseInt(dmyMatch[2], 10) - 1;
    let year = parseInt(dmyMatch[3], 10);
    if (year < 100) year += 2000;
    return new Date(year, month, day).getTime();
  }

  const ymdMatch = s.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})$/);
  if (ymdMatch) {
    const year = parseInt(ymdMatch[1], 10);
    const month = parseInt(ymdMatch[2], 10) - 1;
    const day = parseInt(ymdMatch[3], 10);
    return new Date(year, month, day).getTime();
  }

  return 0;
};

export function aggregateAthleteMatchStats(
  atleta: DettaglioAtleta | null | undefined,
  campionatoPartite?: PartitaCampionatoAtleta[] | null,
  fallbackCampNome?: string | null,
  torneiLivePartite?: PartitaTorneoLiveAtleta[] | null
): AggregatedAthleteStats {
  const rankingCampionato: PartitaRankingCampionato[] =
    atleta?.partiteRanking?.campionato || [];
  const rankingTornei: PartitaRankingTorneo[] =
    atleta?.partiteRanking?.tornei || [];
  const gironeMatches: PartitaCampionatoAtleta[] = campionatoPartite || [];
  const liveTorneiMatches: PartitaTorneoLiveAtleta[] = torneiLivePartite || [];

  const usedRankingIdx = new Set<number>();
  const matchedRankingByGironeIndex: Array<PartitaRankingCampionato | undefined> = [];
  const matchedGironeByRankingIndex = new Map<number, PartitaCampionatoAtleta>();
  const extraGironeMatches: PartitaCampionatoAtleta[] = [];

  for (let idx = 0; idx < gironeMatches.length; idx++) {
    const m = gironeMatches[idx];
    const targetOpp = normOpp(m.avversario);

    // 1. Match esatto su nome avversario normalizzato + stesso esito (V/S)
    let matchIdx = rankingCampionato.findIndex(
      (rm, rIdx) =>
        !usedRankingIdx.has(rIdx) &&
        normOpp(rm.avversario) === targetOpp &&
        rm.isVittoria === m.isVittoria
    );

    // 2. Match parziale su nome avversario (>= 4 caratteri) + stesso esito (V/S)
    if (matchIdx === -1) {
      matchIdx = rankingCampionato.findIndex(
        (rm, rIdx) =>
          !usedRankingIdx.has(rIdx) &&
          isSameOpponent(rm.avversario, m.avversario) &&
          rm.isVittoria === m.isVittoria
      );
    }

    // 3. Fallback: match esatto su nome avversario anche se l'esito differisse
    if (matchIdx === -1) {
      matchIdx = rankingCampionato.findIndex(
        (rm, rIdx) =>
          !usedRankingIdx.has(rIdx) && normOpp(rm.avversario) === targetOpp
      );
    }

    if (matchIdx !== -1) {
      usedRankingIdx.add(matchIdx);
      matchedRankingByGironeIndex[idx] = rankingCampionato[matchIdx];
      matchedGironeByRankingIndex.set(matchIdx, m);
    } else {
      matchedRankingByGironeIndex[idx] = undefined;
      extraGironeMatches.push(m);
    }
  }

  const defaultCampLabel =
    fallbackCampNome ||
    atleta?.campionatoAttuale?.nome ||
    rankingCampionato[0]?.campionato ||
    'Campionato';

  // Costruisce la lista unificata e deduplicata delle partite di campionato:
  // - Tutte le partite di rankingCampionato (arricchite coi set del girone se abbinate)
  // - Più le nuove partite del girone (extraGironeMatches) non ancora presenti nel ranking
  const mergedCampionatoMatches: EnrichedRankingCampionatoMatch[] = [
    ...rankingCampionato.map((rm, rIdx) => {
      const matchedGirone = matchedGironeByRankingIndex.get(rIdx);
      return {
        ...rm,
        risultatoSet: rm.risultatoSet || matchedGirone?.risultatoSet,
        giornata: matchedGirone?.giornata,
        sets: matchedGirone?.sets,
        isVittoria: matchedGirone ? matchedGirone.isVittoria : rm.isVittoria,
      };
    }),
    ...extraGironeMatches.map((m) => ({
      data: m.data || `G${m.giornata}`,
      campionato: defaultCampLabel,
      punti: undefined as unknown as number,
      risultato: m.isVittoria ? 'V' : 'S',
      sesso: '',
      stato: 'G',
      avversario: m.avversario,
      risultatoSet: m.risultatoSet,
      isVittoria: m.isVittoria,
      giornata: m.giornata,
      sets: m.sets,
      isFromLiveGirone: true,
    })),
  ];

  const campionatoGiocate = mergedCampionatoMatches.length;
  const campionatoVinte = mergedCampionatoMatches.filter((m) => m.isVittoria).length;
  const campionatoPerse = campionatoGiocate - campionatoVinte;
  const campionatoPercentuale =
    campionatoGiocate > 0 ? Math.round((campionatoVinte / campionatoGiocate) * 100) : 0;

  // Deduplica partite live dei tornei in programma / recenti contro rankingTornei
  const usedRankingTorneoIdx = new Set<number>();
  const matchedLiveTorneoByRankingIdx = new Map<number, PartitaTorneoLiveAtleta>();
  const extraTorneiMatches: PartitaTorneoLiveAtleta[] = [];

  const areTorneoDatesCompatible = (a?: string, b?: string): boolean => {
    const tsA = parseMatchDateValue(a);
    const tsB = parseMatchDateValue(b);
    if (!tsA || !tsB) return true;
    // I tornei possono svolgersi su 2-3 giorni (sabato/domenica/lunedì)
    return Math.abs(tsA - tsB) <= 4 * 86400000;
  };

  const isSameTorneoPhaseGroup = (a?: string, b?: string): boolean => {
    const isGirA = /^GIR/i.test((a || '').trim());
    const isGirB = /^GIR/i.test((b || '').trim());
    return isGirA === isGirB;
  };

  for (const lm of liveTorneiMatches) {
    const targetOpp = normOpp(lm.avversario);

    // 1. Match esatto su avversario + stesso esito + stessa macro-fase (GIR vs TAB) + data compatibile
    let matchIdx = rankingTornei.findIndex(
      (rm, rIdx) =>
        !usedRankingTorneoIdx.has(rIdx) &&
        normOpp(rm.avversario) === targetOpp &&
        rm.isVittoria === lm.isVittoria &&
        isSameTorneoPhaseGroup(rm.fase, lm.fase) &&
        areTorneoDatesCompatible(rm.data, lm.data)
    );

    // 2. Match esatto su avversario + stesso esito + data compatibile (qualsiasi fase)
    if (matchIdx === -1) {
      matchIdx = rankingTornei.findIndex(
        (rm, rIdx) =>
          !usedRankingTorneoIdx.has(rIdx) &&
          normOpp(rm.avversario) === targetOpp &&
          rm.isVittoria === lm.isVittoria &&
          areTorneoDatesCompatible(rm.data, lm.data)
      );
    }

    // 3. Match parziale su avversario + stesso esito + data compatibile
    if (matchIdx === -1) {
      matchIdx = rankingTornei.findIndex(
        (rm, rIdx) =>
          !usedRankingTorneoIdx.has(rIdx) &&
          isSameOpponent(rm.avversario, lm.avversario) &&
          rm.isVittoria === lm.isVittoria &&
          areTorneoDatesCompatible(rm.data, lm.data)
      );
    }

    // 4. Fallback: match esatto su avversario + data compatibile
    if (matchIdx === -1) {
      matchIdx = rankingTornei.findIndex(
        (rm, rIdx) =>
          !usedRankingTorneoIdx.has(rIdx) &&
          normOpp(rm.avversario) === targetOpp &&
          areTorneoDatesCompatible(rm.data, lm.data)
      );
    }

    if (matchIdx !== -1) {
      usedRankingTorneoIdx.add(matchIdx);
      matchedLiveTorneoByRankingIdx.set(matchIdx, lm);
    } else {
      extraTorneiMatches.push(lm);
    }
  }

  const mergedTorneiMatches: EnrichedRankingTorneoMatch[] = [
    ...rankingTornei.map((rm, rIdx) => {
      const matchedLive = matchedLiveTorneoByRankingIdx.get(rIdx);
      return {
        ...rm,
        risultatoSet: rm.risultatoSet || matchedLive?.risultatoSet,
        sets: matchedLive?.sets,
        avversarioId: rm.avversarioId || matchedLive?.avversarioId,
        fase: rm.fase || matchedLive?.fase,
        idt: matchedLive?.idt,
        com: matchedLive?.com,
        garaId: matchedLive?.garaId,
        playOrder: matchedLive?.playOrder,
      };
    }),
    ...extraTorneiMatches.map((lm) => ({
      data: lm.data,
      torneo: lm.torneo,
      gara: lm.gara,
      avversario: lm.avversario,
      avversarioId: lm.avversarioId,
      risultatoSet: lm.risultatoSet,
      sets: lm.sets,
      fase: lm.fase,
      risultato: lm.risultato,
      isVittoria: lm.isVittoria,
      stato: 'G',
      idt: lm.idt,
      com: lm.com,
      garaId: lm.garaId,
      playOrder: lm.playOrder,
      isFromLiveTorneo: true,
    })),
  ];

  const torneiGiocate = mergedTorneiMatches.length;
  const torneiVinte = mergedTorneiMatches.filter((m) => m.isVittoria).length;
  const torneiPerse = torneiGiocate - torneiVinte;

  const parsedRankingCount = rankingCampionato.length + rankingTornei.length;
  const riepilogoGiocate = atleta?.riepilogo?.partiteGiocate ?? 0;
  const riepilogoVinte = atleta?.riepilogo?.partiteVinte ?? 0;
  const riepilogoPerse = atleta?.riepilogo?.partitePerse ?? 0;

  let partiteGiocate = campionatoGiocate + torneiGiocate;
  let partiteVinte = campionatoVinte + torneiVinte;
  let partitePerse = campionatoPerse + torneiPerse;

  // Se l'iframe #fragment-3 non avesse restituito le partite ma #fragment-1 ha un riepilogo valido,
  // usa il riepilogo come base e somma solo le nuove partite extra live (girone + tornei) non conteggiate.
  const totalExtraCount = extraGironeMatches.length + extraTorneiMatches.length;
  const totalExtraWins =
    extraGironeMatches.filter((m) => m.isVittoria).length +
    extraTorneiMatches.filter((m) => m.isVittoria).length;
  const totalExtraLosses = totalExtraCount - totalExtraWins;

  if (parsedRankingCount === 0 && riepilogoGiocate > 0) {
    // Per atleti Fuori Quadro / Non classificati (#fragment-3 vuoto ma #fragment-1 valorizzato
    // fino alla data dell'ultima classifica pubblicata), evita di sommare due volte le partite
    // live (girone o tornei) disputate ENTRO la data dell'ultima classifica.
    const latestRankingSnapshotTs = (atleta?.storicoClassifica || []).reduce((maxTs, snap) => {
      const ts = parseMatchDateValue(snap.data);
      return ts > maxTs ? ts : maxTs;
    }, 0);

    const isPostRankingMatch = (dateStr?: string): boolean => {
      if (latestRankingSnapshotTs <= 0) return true;
      const ts = parseMatchDateValue(dateStr);
      // Senza data esplicita (es. Gx) non assumiamo sia post-ranking per evitare doppi conteggi
      if (ts === 0) return false;
      return ts > latestRankingSnapshotTs;
    };

    const postRankingGirone = extraGironeMatches.filter((m) => isPostRankingMatch(m.data));
    const postRankingTornei = extraTorneiMatches.filter((m) => isPostRankingMatch(m.data));
    const postExtraCount = postRankingGirone.length + postRankingTornei.length;
    const postExtraWins =
      postRankingGirone.filter((m) => m.isVittoria).length +
      postRankingTornei.filter((m) => m.isVittoria).length;
    const postExtraLosses = postExtraCount - postExtraWins;

    const estimatedTotal = riepilogoGiocate + postExtraCount;
    if (estimatedTotal > partiteGiocate) {
      partiteGiocate = estimatedTotal;
      partiteVinte = riepilogoVinte + postExtraWins;
      partitePerse = riepilogoPerse + postExtraLosses;
    }
  } else if (riepilogoGiocate > parsedRankingCount && parsedRankingCount > 0) {
    // Caso raro in cui #fragment-1 include partite non elencate in #fragment-3
    partiteGiocate = riepilogoGiocate + totalExtraCount;
    partiteVinte = riepilogoVinte + totalExtraWins;
    partitePerse = riepilogoPerse + totalExtraLosses;
  }

  const percentualePositiva =
    partiteGiocate > 0
      ? Math.round((partiteVinte / partiteGiocate) * 100)
      : atleta?.riepilogo?.percentualePositiva ?? 0;

  // Calcolo badges forma recente (le ultime 5 di tutte le partite in ordine cronologico:
  // indice 0 a sinistra = meno recente, ultimo indice a destra = partita più recente).
  let maxRankingCampDateTs = 0;
  let maxMatchedGiornata = 0;
  for (const m of mergedCampionatoMatches) {
    if (!m.isFromLiveGirone) {
      const ts = parseMatchDateValue(m.data);
      if (ts > maxRankingCampDateTs) maxRankingCampDateTs = ts;
      if (m.giornata && m.giornata > maxMatchedGiornata) maxMatchedGiornata = m.giornata;
    }
  }

  let maxRankingDateTs = maxRankingCampDateTs;
  for (const tm of rankingTornei) {
    const ts = parseMatchDateValue(tm.data);
    if (ts > maxRankingDateTs) maxRankingDateTs = ts;
  }

  const getTorneoPhaseOrder = (fase?: string): number => {
    const f = (fase || '').trim().toUpperCase();
    if (!f) return 45;
    if (f === 'GIR' || f.startsWith('GIR')) return 10;
    if (f.includes('128')) return 20;
    if (f.includes('64')) return 30;
    if (f.includes('32')) return 40;
    if (f.includes('16') || f.includes('SEDIC')) return 50;
    if (f === 'TAB' || f.startsWith('TAB')) return 55;
    if (f.includes('1/8') || f.includes('OTTAV')) return 60;
    if (f === 'QF' || f.includes('QUART')) return 70;
    if (f === 'SF' || f.includes('SEMI')) return 80;
    if (f === 'FIN' || f.includes('FINALE')) return 90;
    return 45;
  };

  interface MatchWithScore extends AthleteFormBadge {
    dateTs: number;
    subOrder: number;
    tieOrder: number;
    sourceRef: EnrichedRankingCampionatoMatch | EnrichedRankingTorneoMatch;
  }

  const allMatchesWithScore: MatchWithScore[] = [];
  let tieCounter = 0;

  // 1. Partite di campionato (ranking + live girone)
  mergedCampionatoMatches.forEach((m, idx) => {
    let dateTs = parseMatchDateValue(m.data);
    if (dateTs === 0) {
      // Sintetizza una data plausibile SOLO se la data reale manca del tutto
      const base = maxRankingCampDateTs > 0
        ? maxRankingCampDateTs
        : maxRankingDateTs > 0
          ? maxRankingDateTs
          : Date.now() - 14 * 86400000;
      const deltaGiornate = Math.max(1, (m.giornata || 1) - maxMatchedGiornata);
      dateTs = Math.min(Date.now(), base + deltaGiornate * 7 * 86400000);
    }

    const giornataKey = typeof m.giornata === 'number' && m.giornata > 0 ? m.giornata : 0;
    allMatchesWithScore.push({
      esito: m.isVittoria ? 'V' : 'S',
      data: m.data || (m.giornata ? `G${m.giornata}` : ''),
      avversario: m.avversario,
      evento: m.campionato,
      isVittoria: Boolean(m.isVittoria),
      risultatoSet: m.risultatoSet,
      giornata: m.giornata,
      dateTs,
      subOrder: giornataKey * 1000 + idx,
      tieOrder: tieCounter++,
      sourceRef: m,
    });
  });

  // 2. Partite di tornei (ranking + live tornei in programma/recenti)
  const totalMergedTornei = mergedTorneiMatches.length;
  mergedTorneiMatches.forEach((m, idx) => {
    let dateTs = parseMatchDateValue(m.data);
    if (dateTs === 0 && m.isFromLiveTorneo) {
      const base = maxRankingDateTs > 0 ? maxRankingDateTs : Date.now() - 7 * 86400000;
      dateTs = Math.min(Date.now(), base + 86400000);
    }

    const phaseRank = getTorneoPhaseOrder(m.fase);
    // Le partite live tornei arrivano dall'API in ordine decrescente (Finale prima dei Gironi),
    // ma conservano `playOrder` crescente (0 = primo incontro di girone ... N = turno più avanzato).
    const withinPhaseOrder =
      typeof m.playOrder === 'number'
        ? m.playOrder
        : m.isFromLiveTorneo
          ? totalMergedTornei - idx
          : idx;

    allMatchesWithScore.push({
      esito: m.isVittoria ? 'V' : 'S',
      data: m.data,
      avversario: m.avversario,
      evento: m.torneo || m.gara || 'Torneo',
      isVittoria: Boolean(m.isVittoria),
      risultatoSet: m.risultatoSet,
      dateTs,
      subOrder: phaseRank * 10000 + withinPhaseOrder,
      tieOrder: tieCounter++,
      sourceRef: m,
    });
  });

  allMatchesWithScore.sort((a, b) => {
    if (a.dateTs !== b.dateTs) return a.dateTs - b.dateTs;
    if (a.subOrder !== b.subOrder) return a.subOrder - b.subOrder;
    return a.tieOrder - b.tieOrder;
  });

  // Salva l'indice cronologico crescente (0 = meno recente, N-1 = più recente)
  // su ogni partita unificata, così ogni vista (slider, elenco, filtri) ordina in modo coerente.
  allMatchesWithScore.forEach((item, sortedIdx) => {
    item.sourceRef.chronoOrder = sortedIdx;
  });

  const badges: AthleteFormBadge[] = allMatchesWithScore
    .slice(-5)
    .map(({ dateTs: _d, subOrder: _s, tieOrder: _t, sourceRef: _ref, ...badge }) => badge);

  return {
    partiteGiocate,
    partiteVinte,
    partitePerse,
    percentualePositiva,
    campionatoGiocate,
    campionatoVinte,
    campionatoPerse,
    campionatoPercentuale,
    torneiGiocate,
    torneiVinte,
    torneiPerse,
    matchedRankingByGironeIndex,
    extraGironeMatches,
    mergedCampionatoMatches,
    extraTorneiMatches,
    mergedTorneiMatches,
    badges,
  };
}

