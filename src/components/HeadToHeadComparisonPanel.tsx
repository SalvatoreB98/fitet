import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { DettaglioAtleta, HeadToHeadData, PartitaCampionatoAtleta, UpcomingTorneoRegistration } from '../types/fitet';
import { fetchAtleta, fetchAtletaCampionatoPartite, fetchMyTorneiRegistrations } from '../services/api';
import { aggregateAthleteMatchStats } from '../utils/aggregateAthleteStats';
import {
  getMyPlayerId,
  getMyProfileSnapshot,
} from '../utils/myProfile';
import { EloCalculatorModal } from './EloCalculatorModal';
import { HeadToHeadAIPredictor } from './HeadToHeadAIPredictor';
import {
  MATCH_EVENT_OPTIONS,
  MatchMultiplierKey,
  SERIE_CAMPIONATO,
  SerieCampionato,
  SingleMatchCalculationResult,
  applySafeguardRating,
  calculateSingleMatchElo,
  detectAthleteGender,
  detectAthleteSerieCampionato,
  extractAthleteCurrentPoints,
  getSerieCampionatoById,
} from '../utils/eloCalculator';
import './HeadToHeadComparisonPanel.css';

type Tone = 'a' | 'b' | null;
type FormSource = 'ranking' | 'campionato' | null;

interface HeadToHeadComparisonPanelProps {
  atleta1Id: string;
  atleta1Nome: string;
  atleta2Id: string;
  atleta2Nome: string;
  h2h?: HeadToHeadData | null;
}

interface AthleteFormMatch {
  outcome: 'V' | 'S';
  date?: string;
  opponent?: string;
  event?: string;
  score?: string;
}

interface AthleteSnapshot {
  detail: DettaglioAtleta;
  form: AthleteFormMatch[];
  formSource: FormSource;
  championshipMatches: PartitaCampionatoAtleta[];
}

interface AthleteMetrics {
  name: string;
  rank: number | null;
  rankLabel: string | null;
  rankSub: string | null;
  points: number | null;
  pointsLabel: string | null;
  pointsSub: string | null;
  bestRank: number | null;
  bestRankLabel: string | null;
  bestPoints: number | null;
  bestPointsLabel: string | null;
  category: string | null;
  categoryRank?: number | null;
  gender?: 'M' | 'F' | string | null;
  society: string | null;
  societySub: string | null;
  championship: string | null;
  championshipSub: string | null;
  sector: string | null;
  region: string | null;
  ageLabel: string | null;
  ageSub: string | null;
  form: AthleteFormMatch[];
  formSource: FormSource;
  formWins: number;
  formLosses: number;
  formRate: number | null;
  formSummary: string | null;
  seasonRecord: string | null;
  seasonSub: string | null;
  seasonRate: number | null;
  championshipRecord: string | null;
  championshipRecordSub: string | null;
  championshipRate: number | null;
  pointsEarned: number | null;
  pointsEarnedLabel: string | null;
  pointsEarnedSub: string | null;
  lastMatch: AthleteFormMatch | null;
  lastMatchValue: string | null;
  lastMatchSub: string | null;
}

interface ComparisonRow {
  key: string;
  label: string;
  a: React.ReactNode;
  b: React.ReactNode;
  aSub?: React.ReactNode;
  bSub?: React.ReactNode;
  tone?: Tone;
}

interface ComparisonGroup {
  key: string;
  label: string;
  icon: string;
  rows: ComparisonRow[];
}

const parseDateValue = (value?: string): number => {
  const trimmed = value?.trim();
  if (!trimmed) return 0;

  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
    const timestamp = Date.parse(trimmed);
    return Number.isNaN(timestamp) ? 0 : timestamp;
  }

  const parts = trimmed.split(/[\/\-\.]/);
  if (parts.length !== 3) return 0;

  const day = parseInt(parts[0], 10);
  const month = parseInt(parts[1], 10);
  let year = parseInt(parts[2], 10);
  if (year < 100) year += 2000;

  if (!day || !month || !year) return 0;
  return new Date(year, month - 1, day).getTime();
};

const formatDate = (value?: string): string | null => {
  const trimmed = value?.trim();
  if (!trimmed) return null;

  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
    const [year, month, day] = trimmed.slice(0, 10).split('-');
    if (year && month && day) return `${day}/${month}/${year}`;
  }

  return trimmed;
};

const formatNumber = (value: number, maximumFractionDigits = 2): string =>
  new Intl.NumberFormat('it-IT', { maximumFractionDigits }).format(value);

const formatCompactNumber = (value: number): string =>
  new Intl.NumberFormat('it-IT', { maximumFractionDigits: 0 }).format(value);

const formatSigned = (value: number, maximumFractionDigits = 0): string => {
  const formatted = formatNumber(Math.abs(value), maximumFractionDigits);
  if (value > 0) return `+${formatted}`;
  if (value < 0) return `-${formatted}`;
  return formatted;
};

const formatCategory = (value?: string): string | null => {
  const trimmed = value?.trim();
  if (!trimmed) return null;

  const numeric = trimmed.match(/^(\d+)(?:\s*\^.*)?$/);
  if (numeric) return `${numeric[1]}ª Cat.`;
  return trimmed;
};

const shortenName = (name: string): string => {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 2) return name.trim();
  return `${parts[0]} ${parts
    .slice(1)
    .map((part) => `${part.charAt(0).toUpperCase()}.`)
    .join(' ')}`;
};

const calculateAge = (birthDate?: string): number | null => {
  const timestamp = parseDateValue(birthDate);
  if (!timestamp) return null;

  const birth = new Date(timestamp);
  const today = new Date();
  let age = today.getFullYear() - birth.getFullYear();
  const monthDelta = today.getMonth() - birth.getMonth();
  if (monthDelta < 0 || (monthDelta === 0 && today.getDate() < birth.getDate())) {
    age -= 1;
  }

  return age >= 0 && age < 130 ? age : null;
};

const text = (value?: string | null): string | null => {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
};

const extractRankingForm = (detail: DettaglioAtleta): AthleteFormMatch[] => {
  const matches: AthleteFormMatch[] = [];

  (detail.partiteRanking?.campionato || []).forEach((match) => {
    matches.push({
      outcome: match.isVittoria ? 'V' : 'S',
      date: match.data,
      opponent: match.avversario,
      event: match.campionato,
      score: match.risultatoSet,
    });
  });

  (detail.partiteRanking?.tornei || []).forEach((match) => {
    matches.push({
      outcome: match.isVittoria ? 'V' : 'S',
      date: match.data,
      opponent: match.avversario,
      event: [match.torneo, match.gara].filter(Boolean).join(' · '),
      score: match.risultatoSet,
    });
  });

  return matches
    .filter((match) => Boolean(match.date))
    .sort((a, b) => parseDateValue(a.date) - parseDateValue(b.date))
    .slice(-5);
};

const extractChampionshipForm = (matches: PartitaCampionatoAtleta[]): AthleteFormMatch[] =>
  [...matches]
    .sort((a, b) => a.giornata - b.giornata)
    .slice(-5)
    .map((match) => ({
      outcome: match.isVittoria ? 'V' : 'S',
      opponent: match.avversario,
      event: `Giornata ${match.giornata}`,
      score: match.risultatoSet,
    }));

const loadAthleteSnapshot = async (
  athleteId: string,
  fallbackName: string
): Promise<AthleteSnapshot> => {
  const detail = await fetchAtleta(athleteId);
  let championshipMatches: PartitaCampionatoAtleta[] = [];

  const knownCamIds = Array.from(
    new Set([
      ...(detail.campionatiGiocati || []).map((c) => String(c.camId)),
      ...(detail.campionatoAttuale?.camId ? [String(detail.campionatoAttuale.camId)] : []),
    ])
  ).filter(Boolean);

  if (knownCamIds.length > 0) {
    try {
      const results = await Promise.all(
        knownCamIds.map((cId) =>
          fetchAtletaCampionatoPartite(
            detail.id || athleteId,
            cId,
            undefined,
            detail.anagrafica?.nome || fallbackName
          ).catch(() => null)
        )
      );
      for (const res of results) {
        if (res && res.matches && res.matches.length > 0) {
          championshipMatches.push(...res.matches);
        }
      }
    } catch {
      // The panel can still compare ranking and season data without match-level form.
    }
  }

  let form = extractRankingForm(detail);
  let formSource: FormSource = form.length > 0 ? 'ranking' : null;

  if (championshipMatches.length > 0) {
    const aggregated = aggregateAthleteMatchStats(
      detail,
      championshipMatches,
      detail.campionatoAttuale?.nome
    );
    if (aggregated.badges.length > 0) {
      form = aggregated.badges.map((b) => ({
        outcome: b.esito,
        date: b.data,
        opponent: b.avversario,
        event: b.evento,
        score: b.risultatoSet,
      }));
      formSource = aggregated.extraGironeMatches.length > 0 ? 'campionato' : 'ranking';
    }
  }

  return { detail, form, formSource, championshipMatches };
};

const buildMetrics = (snapshot: AthleteSnapshot, fallbackName: string): AthleteMetrics => {
  const { detail, form, formSource } = snapshot;
  const anagrafica = detail.anagrafica;
  const riepilogo = detail.riepilogo;

  const storico = [...(detail.storicoClassifica || [])].sort(
    (a, b) => parseDateValue(a.data) - parseDateValue(b.data)
  );
  const latest = storico.length > 0 ? storico[storico.length - 1] : null;
  const previous = storico.length > 1 ? storico[storico.length - 2] : null;

  const rank = latest?.posizione ?? null;
  const status = text(anagrafica?.stato);
  const rankLabel =
    rank != null
      ? `#${formatCompactNumber(rank)}`
      : latest || status?.toLowerCase().includes('fuori')
        ? 'Fuori quadro'
        : null;

  const rankDelta =
    rank != null && previous?.posizione != null ? previous.posizione - rank : null;
  const rankSubParts: string[] = [];
  if (rankDelta != null) {
    rankSubParts.push(rankDelta === 0 ? 'stabile' : `${formatSigned(rankDelta)} pos.`);
  }
  if (latest?.data) rankSubParts.push(`al ${formatDate(latest.data)}`);
  const rankSub = rankSubParts.length > 0 ? rankSubParts.join(' · ') : null;

  let points = anagrafica?.punti;
  if ((points === undefined || points === null || points < 10) && latest && latest.punti >= 100) {
    points = latest.punti;
  }
  if ((points === undefined || points === null) && latest) {
    points = latest.punti;
  }
  const pointsValue =
    points !== undefined && points !== null && Number.isFinite(points) ? points : null;

  const pointsDelta =
    latest?.punti != null && previous?.punti != null
      ? latest.punti - previous.punti
      : null;
  const pointsSubParts: string[] = [];
  if (pointsDelta != null) {
    pointsSubParts.push(pointsDelta === 0 ? 'stabile' : `${formatSigned(pointsDelta)} pt`);
  }
  if (latest?.data) pointsSubParts.push(`al ${formatDate(latest.data)}`);
  const pointsSub = pointsSubParts.length > 0 ? pointsSubParts.join(' · ') : null;

  const rankedSnapshots = storico
    .map((item) => item.posizione)
    .filter((value): value is number => typeof value === 'number' && value > 0);
  const bestRank = rankedSnapshots.length > 0 ? Math.min(...rankedSnapshots) : null;

  const snapshotPoints = storico
    .map((item) => item.punti)
    .filter((value) => Number.isFinite(value));
  const bestPoints = snapshotPoints.length > 0 ? Math.max(...snapshotPoints) : null;

  const rawCatStr = anagrafica?.categoria || latest?.categoria;
  const category = formatCategory(rawCatStr);
  const catRankMatch = rawCatStr?.match(/(\d+)/);
  const categoryRank = catRankMatch ? parseInt(catRankMatch[1], 10) : null;
  const gender = detectAthleteGender(detail);
  const championshipTeam = text(detail.campionatoAttuale?.squadra);
  const society = text(anagrafica?.societa) || championshipTeam;
  const societySub =
    championshipTeam && society && championshipTeam !== society
      ? `Squadra: ${championshipTeam}`
      : null;
  const championship = text(detail.campionatoAttuale?.nome);
  const championshipSub =
    [detail.campionatoAttuale?.categoria, detail.campionatoAttuale?.regione]
      .filter((value): value is string => Boolean(value?.trim()))
      .join(' · ') || null;

  const age = calculateAge(anagrafica?.dataNascita);
  const ageLabel = age != null ? `${age} anni` : null;
  const ageSub = formatDate(anagrafica?.dataNascita);

  const formWins = form.filter((match) => match.outcome === 'V').length;
  const formLosses = form.length - formWins;
  const formRate = form.length > 0 ? Math.round((formWins / form.length) * 100) : null;
  const formSourceLabel =
    formSource === 'ranking' ? 'ranking' : formSource === 'campionato' ? 'campionato' : null;
  const formSummary =
    form.length > 0
      ? `${formWins}V · ${formLosses}S${formSourceLabel ? ` · ${formSourceLabel}` : ''}`
      : null;

  const aggregatedStats = aggregateAthleteMatchStats(
    detail,
    snapshot.championshipMatches,
    detail.campionatoAttuale?.nome
  );
  const seasonPlayed = aggregatedStats.partiteGiocate;
  const seasonWon = aggregatedStats.partiteVinte;
  const seasonLost = aggregatedStats.partitePerse;
  const seasonRate = seasonPlayed > 0 ? aggregatedStats.percentualePositiva : null;
  const seasonRecord = seasonPlayed > 0 ? `${seasonWon}V · ${seasonLost}S` : null;
  const seasonSub =
    seasonPlayed > 0
      ? `${seasonRate}% su ${seasonPlayed} ${seasonPlayed === 1 ? 'partita' : 'partite'}`
      : null;

  const championshipPlayed = aggregatedStats.campionatoGiocate;
  const championshipWon = aggregatedStats.campionatoVinte;
  const championshipLost = aggregatedStats.campionatoPerse;
  const championshipRate =
    championshipPlayed > 0 ? aggregatedStats.campionatoPercentuale : null;
  const championshipRecord =
    championshipPlayed > 0 ? `${championshipWon}V · ${championshipLost}S` : null;
  const championshipRecordSub =
    championshipPlayed > 0
      ? `${championshipRate}% su ${championshipPlayed} ${championshipPlayed === 1 ? 'partita' : 'partite'
      }`
      : null;

  const pointsEarned =
    riepilogo?.puntiTotali !== undefined && riepilogo?.puntiTotali !== null
      ? riepilogo.puntiTotali
      : null;
  const finalPoints = riepilogo?.punteggioFinale ?? pointsValue;
  const pointsEarnedLabel =
    pointsEarned != null
      ? pointsEarned > 0
        ? `+${formatCompactNumber(pointsEarned)}`
        : formatCompactNumber(pointsEarned)
      : null;
  const pointsEarnedSub = finalPoints != null ? `finale ${formatNumber(finalPoints)}` : null;

  const lastMatch = form.length > 0 ? form[form.length - 1] : null;
  const lastMatchValue = lastMatch
    ? formatDate(lastMatch.date) || text(lastMatch.event) || 'Ultimo match'
    : null;
  const lastMatchSub = lastMatch
    ? `${lastMatch.outcome === 'V' ? 'Vittoria' : 'Sconfitta'}${lastMatch.opponent ? ` vs ${shortenName(lastMatch.opponent)}` : ''
    }`
    : null;

  return {
    name: text(anagrafica?.nome) || fallbackName,
    rank,
    rankLabel,
    rankSub,
    points: pointsValue,
    pointsLabel: pointsValue != null ? formatNumber(pointsValue) : null,
    pointsSub,
    bestRank,
    bestRankLabel: bestRank != null ? `#${formatCompactNumber(bestRank)}` : null,
    bestPoints,
    bestPointsLabel: bestPoints != null ? formatNumber(bestPoints) : null,
    category,
    categoryRank,
    gender,
    society,
    societySub,
    championship,
    championshipSub,
    sector: text(anagrafica?.settore),
    region: text(anagrafica?.regione),
    ageLabel,
    ageSub,
    form,
    formSource,
    formWins,
    formLosses,
    formRate,
    formSummary,
    seasonRecord,
    seasonSub,
    seasonRate,
    championshipRecord,
    championshipRecordSub,
    championshipRate,
    pointsEarned,
    pointsEarnedLabel,
    pointsEarnedSub,
    lastMatch,
    lastMatchValue,
    lastMatchSub,
  };
};

const toneHigher = (valueA?: number | null, valueB?: number | null): Tone => {
  if (valueA == null || valueB == null || valueA === valueB) return null;
  return valueA > valueB ? 'a' : 'b';
};

const toneRank = (rankA?: number | null, rankB?: number | null): Tone => {
  if (rankA != null && rankB == null) return 'a';
  if (rankB != null && rankA == null) return 'b';
  if (rankA != null && rankB != null && rankA !== rankB) {
    return rankA < rankB ? 'a' : 'b';
  }
  return null;
};

const compactRows = (rows: Array<ComparisonRow | null>): ComparisonRow[] =>
  rows.filter((row): row is ComparisonRow => Boolean(row && (row.a != null || row.b != null)));

const FormBadges: React.FC<{ form: AthleteFormMatch[]; side: 'a' | 'b' }> = ({ form, side }) => (
  <span
    className={`h2h-cmp-form is-${side}`}
    aria-label={`Forma recente: ${form
      .map((match) => (match.outcome === 'V' ? 'vittoria' : 'sconfitta'))
      .join(', ')}`}
  >
    {form.map((match, index) => (
      <span
        key={`${match.date || 'nd'}-${match.opponent || ''}-${index}`}
        className={`h2h-cmp-form-badge ${match.outcome === 'V' ? 'is-win' : 'is-loss'
          }${index === form.length - 1 ? ' is-latest' : ''}`}
        title={`${match.outcome === 'V' ? 'Vittoria' : 'Sconfitta'}${match.opponent ? ` vs ${match.opponent}` : ''
          }${match.date ? ` · ${match.date}` : ''}`}
      >
        {match.outcome}
      </span>
    ))}
  </span>
);

const ComparisonRowView: React.FC<{ row: ComparisonRow }> = ({ row }) => {
  const renderValue = (content: React.ReactNode) => {
    if (content == null) {
      return <span className="h2h-cmp-value is-empty">—</span>;
    }
    if (typeof content === 'string' || typeof content === 'number') {
      return <span className="h2h-cmp-value">{content}</span>;
    }
    return content;
  };

  return (
    <div className="h2h-cmp-row">
      <div className={`h2h-cmp-cell is-a${row.tone === 'a' ? ' is-best' : ''}`}>
        {renderValue(row.a)}
        {row.aSub != null && row.aSub !== '' && <span className="h2h-cmp-sub">{row.aSub}</span>}
      </div>
      <div className="h2h-cmp-label">{row.label}</div>
      <div className={`h2h-cmp-cell is-b${row.tone === 'b' ? ' is-best' : ''}`}>
        {renderValue(row.b)}
        {row.bSub != null && row.bSub !== '' && <span className="h2h-cmp-sub">{row.bSub}</span>}
      </div>
    </div>
  );
};

const buildComparisonGroups = (
  athleteA: AthleteMetrics | null,
  athleteB: AthleteMetrics | null,
  h2h?: HeadToHeadData | null
): ComparisonGroup[] => {
  const rankingRows = compactRows([
    {
      key: 'rank',
      label: 'Posizione',
      a: athleteA?.rankLabel ?? null,
      b: athleteB?.rankLabel ?? null,
      aSub: athleteA?.rankSub,
      bSub: athleteB?.rankSub,
      tone: toneRank(athleteA?.rank, athleteB?.rank),
    },
    {
      key: 'points',
      label: 'Punti ranking',
      a: athleteA?.pointsLabel ?? null,
      b: athleteB?.pointsLabel ?? null,
      aSub: athleteA?.pointsSub,
      bSub: athleteB?.pointsSub,
      tone: toneHigher(athleteA?.points, athleteB?.points),
    },
    {
      key: 'best-rank',
      label: 'Miglior rank',
      a: athleteA?.bestRankLabel ?? null,
      b: athleteB?.bestRankLabel ?? null,
      tone: toneRank(athleteA?.bestRank, athleteB?.bestRank),
    },
    {
      key: 'best-points',
      label: 'Picco punti',
      a: athleteA?.bestPointsLabel ?? null,
      b: athleteB?.bestPointsLabel ?? null,
      tone: toneHigher(athleteA?.bestPoints, athleteB?.bestPoints),
    },
    {
      key: 'category',
      label: 'Categoria',
      a: athleteA?.category ?? null,
      b: athleteB?.category ?? null,
    },
  ]);

  const formRows = compactRows([
    {
      key: 'form',
      label: 'Ultime 5',
      a:
        athleteA && athleteA.form.length > 0 ? (
          <FormBadges form={athleteA.form} side="a" />
        ) : null,
      b:
        athleteB && athleteB.form.length > 0 ? (
          <FormBadges form={athleteB.form} side="b" />
        ) : null,
      aSub: athleteA?.formSummary,
      bSub: athleteB?.formSummary,
      tone: toneHigher(athleteA?.formRate, athleteB?.formRate),
    },
    {
      key: 'form-rate',
      label: 'Rendimento forma',
      a: athleteA?.formRate != null ? `${athleteA.formRate}%` : null,
      b: athleteB?.formRate != null ? `${athleteB.formRate}%` : null,
      aSub:
        athleteA && athleteA.form.length > 0
          ? `${athleteA.formWins}V · ${athleteA.formLosses}S`
          : null,
      bSub:
        athleteB && athleteB.form.length > 0
          ? `${athleteB.formWins}V · ${athleteB.formLosses}S`
          : null,
      tone: toneHigher(athleteA?.formRate, athleteB?.formRate),
    },
    {
      key: 'season',
      label: 'Bilancio ranking',
      a: athleteA?.seasonRecord ?? null,
      b: athleteB?.seasonRecord ?? null,
      aSub: athleteA?.seasonSub,
      bSub: athleteB?.seasonSub,
      tone: toneHigher(athleteA?.seasonRate, athleteB?.seasonRate),
    },
    {
      key: 'championship-record',
      label: 'Bilancio campionato',
      a: athleteA?.championshipRecord ?? null,
      b: athleteB?.championshipRecord ?? null,
      aSub: athleteA?.championshipRecordSub,
      bSub: athleteB?.championshipRecordSub,
      tone: toneHigher(athleteA?.championshipRate, athleteB?.championshipRate),
    },
    {
      key: 'season-points',
      label: 'Punti guadagnati',
      a: athleteA?.pointsEarnedLabel ?? null,
      b: athleteB?.pointsEarnedLabel ?? null,
      aSub: athleteA?.pointsEarnedSub,
      bSub: athleteB?.pointsEarnedSub,
      tone: toneHigher(athleteA?.pointsEarned, athleteB?.pointsEarned),
    },
    {
      key: 'last-match',
      label: 'Ultima partita',
      a: athleteA?.lastMatchValue ?? null,
      b: athleteB?.lastMatchValue ?? null,
      aSub: athleteA?.lastMatchSub,
      bSub: athleteB?.lastMatchSub,
    },
  ]);

  const profileRows = compactRows([
    {
      key: 'society',
      label: 'Società',
      a: athleteA?.society ?? null,
      b: athleteB?.society ?? null,
      aSub: athleteA?.societySub,
      bSub: athleteB?.societySub,
    },
    {
      key: 'championship',
      label: 'Campionato',
      a: athleteA?.championship ?? null,
      b: athleteB?.championship ?? null,
      aSub: athleteA?.championshipSub,
      bSub: athleteB?.championshipSub,
    },
    {
      key: 'sector',
      label: 'Settore',
      a: athleteA?.sector ?? null,
      b: athleteB?.sector ?? null,
    },
    {
      key: 'region',
      label: 'Regione',
      a: athleteA?.region ?? null,
      b: athleteB?.region ?? null,
    },
    {
      key: 'age',
      label: 'Età',
      a: athleteA?.ageLabel ?? null,
      b: athleteB?.ageLabel ?? null,
      aSub: athleteA?.ageSub,
      bSub: athleteB?.ageSub,
    },
  ]);

  const encounters = h2h?.incontri || [];
  const winsA =
    h2h?.atleta1.vittorie ??
    encounters.filter((encounter) => encounter.isVittoriaAtleta1).length;
  const winsB =
    h2h?.atleta2.vittorie ??
    encounters.filter((encounter) => !encounter.isVittoriaAtleta1).length;
  const total = h2h?.totaleIncontri ?? winsA + winsB;
  const lastEncounter =
    encounters.length > 0
      ? encounters.reduce(
        (latest, encounter) =>
          parseDateValue(encounter.data) >= parseDateValue(latest.data) ? encounter : latest,
        encounters[0]
      )
      : null;
  const lastEncounterSub = lastEncounter
    ? `${formatDate(lastEncounter.data) || 'Data n.d.'} · ${lastEncounter.punteggio}`
    : null;

  const h2hRows = compactRows([
    total > 0
      ? {
        key: 'h2h-balance',
        label: 'Bilancio H2H',
        a: String(winsA),
        b: String(winsB),
        aSub: `su ${total} ${total === 1 ? 'incontro' : 'incontri'}`,
        bSub: `su ${total} ${total === 1 ? 'incontro' : 'incontri'}`,
        tone: toneHigher(winsA, winsB),
      }
      : null,
    lastEncounter
      ? {
        key: 'h2h-last',
        label: 'Ultimo incontro',
        a: lastEncounter.isVittoriaAtleta1 ? 'Vittoria' : 'Sconfitta',
        b: lastEncounter.isVittoriaAtleta1 ? 'Sconfitta' : 'Vittoria',
        aSub: lastEncounterSub,
        bSub: lastEncounterSub,
        tone: lastEncounter.isVittoriaAtleta1 ? ('a' as Tone) : ('b' as Tone),
      }
      : null,
  ]);

  return [
    { key: 'ranking', label: 'Ranking', icon: 'bi-graph-up-arrow', rows: rankingRows },
    { key: 'form', label: 'Forma e stagione', icon: 'bi-activity', rows: formRows },
    { key: 'profile', label: 'Profilo', icon: 'bi-person-badge', rows: profileRows },
    { key: 'h2h', label: 'Testa a testa', icon: 'bi-arrow-left-right', rows: h2hRows },
  ].filter((group) => group.rows.length > 0);
};

interface HeadToHeadEloEntry {
  key: string;
  name: string;
  badgeLabel: string;
  calc: SingleMatchCalculationResult;
  gain: number;
  finalRating: number;
}

interface HeadToHeadEloSimulation {
  pointsA: number;
  pointsB: number;
  genderA: 'M' | 'F';
  genderB: 'M' | 'F';
  hasValidPoints: boolean;
  isSameChampionship: boolean;
  sameChampionship: {
    serie: SerieCampionato;
    campionatoName: string;
    winA: SingleMatchCalculationResult;
    winB: SingleMatchCalculationResult;
    finalRatingA: number;
    finalRatingB: number;
  } | null;
  activeSelectValue: string;
  shouldAutoOpen: boolean;
  entryA: HeadToHeadEloEntry;
  entryB: HeadToHeadEloEntry;
}

const inferTournamentMultiplierKey = (title: string): MatchMultiplierKey => {
  const s = (title || '').toLowerCase();
  if (/campionat[oi]\s+italian[oi]/i.test(s) && !/giovanil|veteran|paralimp/i.test(s)) {
    return 'campionati_italiani_cat';
  }
  if (/giovanil|veteran|paralimp/i.test(s)) {
    return 'tornei_giovanili_vet_para';
  }
  if (/top\s*[456]|open\s*[456]|[456]\s*\^|[456]ª/i.test(s)) {
    return 'tornei_naz_open_456';
  }
  return 'campionati_squadre_tornei_std';
};

const buildEloSimulation = (
  detailA?: DettaglioAtleta | null,
  detailB?: DettaglioAtleta | null,
  metricsA?: AthleteMetrics | null,
  metricsB?: AthleteMetrics | null,
  options?: {
    selectedEventValue?: string | null;
    registeredTornei?: UpcomingTorneoRegistration[];
    isTorneiContext?: boolean;
  }
): HeadToHeadEloSimulation | null => {
  if (!detailA && !detailB) return null;

  const extractedA = extractAthleteCurrentPoints(detailA);
  const extractedB = extractAthleteCurrentPoints(detailB);
  const pointsA = Math.round(extractedA > 0 ? extractedA : metricsA?.points ?? 0);
  const pointsB = Math.round(extractedB > 0 ? extractedB : metricsB?.points ?? 0);
  const hasValidPoints = pointsA > 0 && pointsB > 0;

  const genderA = detectAthleteGender(detailA) || 'M';
  const genderB = detectAthleteGender(detailB) || 'M';
  const isMixedGender = genderA !== genderB;
  const femalePlayerA: 'A' | 'B' = genderA === 'F' ? 'A' : 'B';
  const femalePlayerB: 'A' | 'B' = genderB === 'F' ? 'A' : 'B';

  const camsA = [
    ...(detailA?.campionatiGiocati || []),
    ...(detailA?.campionatoAttuale ? [detailA.campionatoAttuale] : []),
  ];
  const camsB = [
    ...(detailB?.campionatiGiocati || []),
    ...(detailB?.campionatoAttuale ? [detailB.campionatoAttuale] : []),
  ];

  const sharedCam = camsA.find((ca) =>
    camsB.some((cb) => ca.camId && cb.camId && String(ca.camId) === String(cb.camId))
  );

  const serieIdA = detectAthleteSerieCampionato(detailA);
  const serieIdB = detectAthleteSerieCampionato(detailB);

  const isSameChampionship = Boolean(
    sharedCam || (serieIdA && serieIdB && serieIdA === serieIdB)
  );

  const sharedSerieId = isSameChampionship
    ? (sharedCam ? detectAthleteSerieCampionato(null, [sharedCam]) : null) ||
    serieIdA ||
    serieIdB
    : null;

  let sameChampionship: HeadToHeadEloSimulation['sameChampionship'] = null;
  if (isSameChampionship && sharedSerieId) {
    const serie = getSerieCampionatoById(sharedSerieId);
    if (serie) {
      const winA = calculateSingleMatchElo({
        ratingA: pointsA,
        ratingB: pointsB,
        isWin: true,
        eventKey: serie.id,
        isMixedGender,
        femalePlayer: femalePlayerA,
      });
      const winB = calculateSingleMatchElo({
        ratingA: pointsB,
        ratingB: pointsA,
        isWin: true,
        eventKey: serie.id,
        isMixedGender,
        femalePlayer: femalePlayerB,
      });
      sameChampionship = {
        serie,
        campionatoName: sharedCam?.nome || serie.label,
        winA,
        winB,
        finalRatingA: applySafeguardRating(pointsA, winA.effectiveDelta).finalRating,
        finalRatingB: applySafeguardRating(pointsB, winB.effectiveDelta).finalRating,
      };
    }
  }

  const registeredTornei = options?.registeredTornei || [];
  const isTorneiContext = Boolean(options?.isTorneiContext);
  const hasRegisteredTorneo = registeredTornei.length > 0;
  const shouldAutoOpen = Boolean(isSameChampionship || hasRegisteredTorneo || isTorneiContext);

  let activeSelectValue = options?.selectedEventValue || '';
  if (!activeSelectValue) {
    if ((isTorneiContext || !isSameChampionship) && hasRegisteredTorneo) {
      activeSelectValue = `reg:${registeredTornei[0].torneoKey}`;
    } else if (isSameChampionship && sharedSerieId) {
      activeSelectValue = `serie:${sharedSerieId}`;
    } else if (hasRegisteredTorneo) {
      activeSelectValue = `reg:${registeredTornei[0].torneoKey}`;
    } else {
      activeSelectValue = 'event:campionati_squadre_tornei_std';
    }
  }

  let eventKey = 'campionati_squadre_tornei_std';
  let eventName = 'Torneo Reg. / Assoluto / Open';
  let badgeLabel = '1.0×';

  if (activeSelectValue.startsWith('reg:')) {
    const key = activeSelectValue.slice(4);
    const reg = registeredTornei.find((t) => t.torneoKey === key) || registeredTornei[0];
    if (reg) {
      const multKey = inferTournamentMultiplierKey(`${reg.torneoNome} ${reg.categoriaLabel}`);
      const opt = MATCH_EVENT_OPTIONS.find((o) => o.key === multKey) || MATCH_EVENT_OPTIONS[2];
      eventKey = opt.key;
      eventName = reg.torneoNome;
      badgeLabel = `${opt.multiplier.toFixed(1)}×`;
    }
  } else if (activeSelectValue.startsWith('serie:')) {
    const serieId = activeSelectValue.slice(6);
    const serie = getSerieCampionatoById(serieId) || getSerieCampionatoById('D1_M')!;
    eventKey = serie.id;
    eventName = isSameChampionship && sharedSerieId === serie.id && sharedCam?.nome ? sharedCam.nome : serie.label;
    badgeLabel = `Base ${serie.puntiBase} pt`;
  } else if (activeSelectValue.startsWith('event:')) {
    const multKey = activeSelectValue.slice(6);
    const opt = MATCH_EVENT_OPTIONS.find((o) => o.key === multKey) || MATCH_EVENT_OPTIONS[2];
    eventKey = opt.key;
    eventName = opt.shortLabel;
    badgeLabel = `${opt.multiplier.toFixed(1)}×`;
  }

  const calcA = calculateSingleMatchElo({
    ratingA: pointsA,
    ratingB: pointsB,
    isWin: true,
    eventKey,
    isMixedGender,
    femalePlayer: femalePlayerA,
  });

  const calcB = calculateSingleMatchElo({
    ratingA: pointsB,
    ratingB: pointsA,
    isWin: true,
    eventKey,
    isMixedGender,
    femalePlayer: femalePlayerB,
  });

  const entryA: HeadToHeadEloEntry = {
    key: eventKey,
    name: eventName,
    badgeLabel,
    calc: calcA,
    gain: calcA.effectiveDelta,
    finalRating: applySafeguardRating(pointsA, calcA.effectiveDelta).finalRating,
  };

  const entryB: HeadToHeadEloEntry = {
    key: eventKey,
    name: eventName,
    badgeLabel,
    calc: calcB,
    gain: calcB.effectiveDelta,
    finalRating: applySafeguardRating(pointsB, calcB.effectiveDelta).finalRating,
  };

  return {
    pointsA,
    pointsB,
    genderA,
    genderB,
    hasValidPoints,
    isSameChampionship: Boolean(sameChampionship),
    sameChampionship,
    activeSelectValue,
    shouldAutoOpen,
    entryA,
    entryB,
  };
};

export const HeadToHeadComparisonPanel: React.FC<HeadToHeadComparisonPanelProps> = ({
  atleta1Id,
  atleta1Nome,
  atleta2Id,
  atleta2Nome,
  h2h,
}) => {
  const [isOpen, setIsOpen] = useState<boolean>(true);
  const [isEloOpen, setIsEloOpen] = useState<boolean>(false);
  const userToggledEloRef = useRef<boolean>(false);
  const [isEloModalOpen, setIsEloModalOpen] = useState<boolean>(false);
  const [eloWinner, setEloWinner] = useState<'a' | 'b'>('a');
  const [selectedEventValue, setSelectedEventValue] = useState<string | null>(null);
  const [registeredTornei, setRegisteredTornei] = useState<UpcomingTorneoRegistration[]>([]);
  const [profiles, setProfiles] = useState<{
    a: AthleteSnapshot | null;
    b: AthleteSnapshot | null;
  }>({ a: null, b: null });
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [partialName, setPartialName] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState<number>(0);
  const panelId = useId();
  const eloPanelId = useId();

  const pairKey = `${atleta1Id}::${atleta2Id}`;

  useEffect(() => {
    setProfiles({ a: null, b: null });
    setLoadedKey(null);
    setError(null);
    setPartialName(null);
    setEloWinner('a');
    setSelectedEventValue(null);
    setRegisteredTornei([]);
    setIsEloOpen(false);
    userToggledEloRef.current = false;
  }, [pairKey]);

  useEffect(() => {
    if (!atleta1Id || !atleta2Id || loadedKey === pairKey) return;

    let active = true;

    const load = async () => {
      const myId = getMyPlayerId();
      const mySnap = getMyProfileSnapshot(myId);
      const regPromise = mySnap?.name
        ? fetchMyTorneiRegistrations(mySnap.name, mySnap.squadra).catch(() => [])
        : Promise.resolve([] as UpcomingTorneoRegistration[]);

      const [[resultA, resultB], regTornei] = await Promise.all([
        Promise.allSettled([
          loadAthleteSnapshot(atleta1Id, atleta1Nome),
          loadAthleteSnapshot(atleta2Id, atleta2Nome),
        ]),
        regPromise,
      ]);

      if (!active) return;

      const profileA = resultA.status === 'fulfilled' ? resultA.value : null;
      const profileB = resultB.status === 'fulfilled' ? resultB.value : null;

      if (!profileA && !profileB) {
        setError('Impossibile recuperare i dati di confronto.');
        return;
      }

      setProfiles({ a: profileA, b: profileB });
      setRegisteredTornei(regTornei);
      setLoadedKey(pairKey);
      setPartialName(!profileA ? atleta1Nome : !profileB ? atleta2Nome : null);
      setError(null);
    };

    void load();

    return () => {
      active = false;
    };
  }, [atleta1Id, atleta1Nome, atleta2Id, atleta2Nome, pairKey, loadedKey, retryNonce]);

  const metricsA = useMemo(
    () => (profiles.a ? buildMetrics(profiles.a, atleta1Nome) : null),
    [profiles.a, atleta1Nome]
  );
  const metricsB = useMemo(
    () => (profiles.b ? buildMetrics(profiles.b, atleta2Nome) : null),
    [profiles.b, atleta2Nome]
  );
  const groups = useMemo(
    () => buildComparisonGroups(metricsA, metricsB, h2h),
    [metricsA, metricsB, h2h]
  );
  const isTorneiContext =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('view') === 'tornei';

  const eloSim = useMemo(
    () =>
      buildEloSimulation(profiles.a?.detail, profiles.b?.detail, metricsA, metricsB, {
        selectedEventValue,
        registeredTornei,
        isTorneiContext,
      }),
    [profiles.a, profiles.b, metricsA, metricsB, selectedEventValue, registeredTornei, isTorneiContext]
  );

  const isReady = loadedKey === pairKey;
  const showLoading = !isReady && !error;

  useEffect(() => {
    if (!isReady || !eloSim || userToggledEloRef.current) return;
    setIsEloOpen(eloSim.shouldAutoOpen);
  }, [isReady, eloSim?.shouldAutoOpen]);

  const toggleSubtitle = showLoading
    ? 'Recupero ranking, forma e statistiche...'
    : error
      ? 'Dati di confronto non disponibili'
      : 'Ranking, forma, punti e pronostico IA';

  const eloSubtitle = showLoading
    ? 'Calcolo punti in palio...'
    : eloSim && eloSim.hasValidPoints
      ? !isEloOpen && !eloSim.shouldAutoOpen && !selectedEventValue
        ? 'Seleziona un torneo o campionato per simulare i punti'
        : `${eloSim.entryA.name}: +${eloSim.entryA.gain} pt (${shortenName(atleta1Nome)}) · +${eloSim.entryB.gain} pt (${shortenName(atleta2Nome)})`
      : 'Simula i punti in palio nello scontro diretto';

  const handleRetry = () => {
    setError(null);
    setPartialName(null);
    setLoadedKey(null);
    setProfiles({ a: null, b: null });
    setRetryNonce((value) => value + 1);
  };

  const activePlayerForModal = eloWinner === 'a'
    ? {
      id: atleta1Id,
      name: atleta1Nome,
      points: eloSim?.pointsA,
      gender: eloSim?.genderA,
      serieKey: eloSim?.entryA.key,
      campionatiGiocati: profiles.a?.detail.campionatiGiocati,
    }
    : {
      id: atleta2Id,
      name: atleta2Nome,
      points: eloSim?.pointsB,
      gender: eloSim?.genderB,
      serieKey: eloSim?.entryB.key,
      campionatiGiocati: profiles.b?.detail.campionatiGiocati,
    };

  const activeOpponentForModal = eloWinner === 'a'
    ? {
      id: atleta2Id,
      name: atleta2Nome,
      points: eloSim?.pointsB,
      gender: eloSim?.genderB,
      serieKey: eloSim?.entryB.key,
      campionatiGiocati: profiles.b?.detail.campionatiGiocati,
    }
    : {
      id: atleta1Id,
      name: atleta1Nome,
      points: eloSim?.pointsA,
      gender: eloSim?.genderA,
      serieKey: eloSim?.entryA.key,
      campionatiGiocati: profiles.a?.detail.campionatiGiocati,
    };

  return (
    <>
      {/* Sezione Punti in Palio (ELO): Card diretta se stesso campionato, altrimenti Accordion */}
      {isReady && eloSim && eloSim.sameChampionship ? (
        <div className="h2h-elo-camp-card">
          <div className="h2h-elo-camp-header">
            <div className="h2h-elo-camp-title-wrap">
              <span className="h2h-elo-camp-icon" aria-hidden="true">
                <i className="bi bi-lightning-charge-fill"></i>
              </span>
              <div className="h2h-elo-camp-copy">
                <span className="h2h-elo-camp-kicker">Punti in palio · Stesso Campionato</span>
                <span className="h2h-elo-camp-name" title={eloSim.sameChampionship.campionatoName}>
                  {eloSim.sameChampionship.campionatoName}
                </span>
              </div>
            </div>
            <span className="h2h-elo-camp-base-badge">
              Base {eloSim.sameChampionship.serie.puntiBase} pt
            </span>
          </div>

          <div className="h2h-elo-camp-grid">
            {/* Giocatore 1 */}
            <div className="h2h-elo-camp-box is-a">
              <span className="h2h-elo-camp-player" title={atleta1Nome}>
                Se vince {shortenName(atleta1Nome)}
              </span>
              <span className="h2h-elo-camp-pts">
                +{eloSim.sameChampionship.winA.effectiveDelta} <small>pt</small>
              </span>
              <span className="h2h-elo-camp-sub">
                {eloSim.sameChampionship.winA.bonusInattesoCampionato > 0
                  ? `${eloSim.sameChampionship.winA.puntiBaseCampionato} base + ${eloSim.sameChampionship.winA.bonusInattesoCampionato} bonus`
                  : `${eloSim.sameChampionship.winA.puntiBaseCampionato} pt base`}
              </span>
            </div>

            {/* Giocatore 2 */}
            <div className="h2h-elo-camp-box is-b">
              <span className="h2h-elo-camp-player" title={atleta2Nome}>
                Se vince {shortenName(atleta2Nome)}
              </span>
              <span className="h2h-elo-camp-pts">
                +{eloSim.sameChampionship.winB.effectiveDelta} <small>pt</small>
              </span>
              <span className="h2h-elo-camp-sub">
                {eloSim.sameChampionship.winB.bonusInattesoCampionato > 0
                  ? `${eloSim.sameChampionship.winB.puntiBaseCampionato} base + ${eloSim.sameChampionship.winB.bonusInattesoCampionato} bonus`
                  : `${eloSim.sameChampionship.winB.puntiBaseCampionato} pt base`}
              </span>
            </div>
          </div>

          <button
            type="button"
            className="h2h-elo-open-calc-btn"
            onClick={() => setIsEloModalOpen(true)}
          >
            <i className="bi bi-calculator" aria-hidden="true"></i>
            <span>Apri Calcolatore ELO</span>
            <i className="bi bi-chevron-right" aria-hidden="true"></i>
          </button>
        </div>
      ) : (
        <div className={`h2h-cmp-panel h2h-elo-panel${isEloOpen ? ' is-open' : ''}`}>
          <button
            type="button"
            className="h2h-cmp-toggle"
            onClick={() => {
              userToggledEloRef.current = true;
              setIsEloOpen((v) => !v);
            }}
            aria-expanded={isEloOpen}
            aria-controls={eloPanelId}
            title={isEloOpen ? 'Chiudi simulatore punti ELO' : 'Apri simulatore punti ELO'}
          >
            <span className="h2h-cmp-toggle-icon is-elo" aria-hidden="true">
              <i className="bi bi-lightning-charge-fill"></i>
            </span>
            <span className="h2h-cmp-toggle-copy">
              <span className="h2h-cmp-toggle-title">Punti in palio · Simulatore ELO</span>
              <span className="h2h-cmp-toggle-sub">{eloSubtitle}</span>
            </span>
            <span className="h2h-cmp-toggle-chevron" aria-hidden="true">
              <i className="bi bi-chevron-down"></i>
            </span>
          </button>

          {isEloOpen && (
            <div
              id={eloPanelId}
              className="h2h-cmp-body"
              role="region"
              aria-label={`Simulazione punti tra ${atleta1Nome} e ${atleta2Nome}`}
            >
              {showLoading && (
                <div className="h2h-cmp-state">
                  <span className="spinner-border spinner-border-sm" role="status" aria-hidden="true"></span>
                  <p>Calcolo punti ranking in palio...</p>
                </div>
              )}

              {!showLoading && (!eloSim || !eloSim.hasValidPoints) && (
                <div className="h2h-cmp-note">
                  <i className="bi bi-info-circle" aria-hidden="true"></i>
                  <span>Punti ranking attuali non disponibili per entrambi gli atleti.</span>
                </div>
              )}

              {!showLoading && eloSim && eloSim.hasValidPoints && (
                <>
                  {/* Toggle sulla vittoria di uno o dell'altro */}
                  <div className="h2h-elo-winner-toggle" role="tablist" aria-label="Seleziona vincitore">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={eloWinner === 'a'}
                      className={`h2h-elo-winner-btn ${eloWinner === 'a' ? 'is-active is-a' : ''}`}
                      onClick={() => setEloWinner('a')}
                    >
                      <span className="h2h-elo-winner-label">
                        Vince {shortenName(atleta1Nome)}
                      </span>
                      <span className="h2h-elo-winner-pts">{formatNumber(eloSim.pointsA)} pt</span>
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={eloWinner === 'b'}
                      className={`h2h-elo-winner-btn ${eloWinner === 'b' ? 'is-active is-b' : ''}`}
                      onClick={() => setEloWinner('b')}
                    >
                      <span className="h2h-elo-winner-label">
                        Vince {shortenName(atleta2Nome)}
                      </span>
                      <span className="h2h-elo-winner-pts">{formatNumber(eloSim.pointsB)} pt</span>
                    </button>
                  </div>

                  {/* Selettore torneo / campionato per il calcolo ELO */}
                  <div className="h2h-elo-tournaments-list">
                    {(() => {
                      const entry = eloWinner === 'a' ? eloSim.entryA : eloSim.entryB;
                      return (
                        <div className="h2h-elo-tournament-row">
                          <div className="h2h-elo-tournament-info">
                            <span className="h2h-elo-mult-badge">{entry.badgeLabel}</span>
                            <select
                              className="h2h-elo-tournament-select"
                              value={eloSim.activeSelectValue}
                              onChange={(e) => setSelectedEventValue(e.target.value)}
                              aria-label="Seleziona torneo o campionato"
                              title={entry.name}
                            >
                              {registeredTornei.length > 0 && (
                                <optgroup label="Tornei a cui sei iscritto">
                                  {registeredTornei.map((t) => (
                                    <option key={t.torneoKey} value={`reg:${t.torneoKey}`}>
                                      {t.torneoNome}
                                    </option>
                                  ))}
                                </optgroup>
                              )}
                              <optgroup label="Tornei e Manifestazioni">
                                {MATCH_EVENT_OPTIONS.map((opt) => (
                                  <option key={opt.key} value={`event:${opt.key}`}>
                                    {opt.shortLabel}
                                  </option>
                                ))}
                              </optgroup>
                              <optgroup label="Campionati a Squadre">
                                {SERIE_CAMPIONATO.map((s) => (
                                  <option key={s.id} value={`serie:${s.id}`}>
                                    {s.label} (Base {s.puntiBase} pt)
                                  </option>
                                ))}
                              </optgroup>
                            </select>
                          </div>
                          <div className="h2h-elo-tournament-gain">
                            <span className="h2h-elo-gain-pill">+{entry.gain} pt</span>
                            <span className="h2h-elo-new-total">
                              → {formatNumber(entry.finalRating)}
                            </span>
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                </>
              )}

              <button
                type="button"
                className="h2h-elo-open-calc-btn"
                onClick={() => setIsEloModalOpen(true)}
              >
                <i className="bi bi-calculator" aria-hidden="true"></i>
                <span>Apri Calcolatore ELO</span>
                <i className="bi bi-chevron-right" aria-hidden="true"></i>
              </button>
            </div>
          )}
        </div>
      )}

      {isEloModalOpen && (
        <EloCalculatorModal
          isOpen={isEloModalOpen}
          onClose={() => setIsEloModalOpen(false)}
          initialPlayerA={activePlayerForModal}
          initialOpponent={activeOpponentForModal}
        />
      )}

      <div className={`h2h-cmp-panel${isOpen ? ' is-open' : ''}`}>
        <button
          type="button"
          className="h2h-cmp-toggle"
          onClick={() => setIsOpen((value) => !value)}
          aria-expanded={isOpen}
          aria-controls={panelId}
          title={isOpen ? 'Chiudi il confronto completo' : 'Apri il confronto completo'}
        >
          <span className="h2h-cmp-toggle-icon" aria-hidden="true">
            <i className="bi bi-bar-chart-line-fill"></i>
          </span>
          <span className="h2h-cmp-toggle-copy">
            <span className="h2h-cmp-toggle-title">Confronto e pronostico IA</span>
            <span className="h2h-cmp-toggle-sub">{toggleSubtitle}</span>
          </span>
          <span className="h2h-cmp-toggle-chevron" aria-hidden="true">
            <i className="bi bi-chevron-down"></i>
          </span>
        </button>

        {isOpen && (
          <div
            id={panelId}
            className="h2h-cmp-body"
            role="region"
            aria-label={`Confronto completo tra ${atleta1Nome} e ${atleta2Nome}`}
          >
            {showLoading && (
              <div className="h2h-cmp-state">
                <span className="spinner-border spinner-border-sm" role="status" aria-hidden="true"></span>
                <p>Recupero ranking, forma e statistiche...</p>
              </div>
            )}

            {!showLoading && error && (
              <div className="h2h-cmp-state is-error">
                <span className="h2h-cmp-state-icon" aria-hidden="true">
                  <i className="bi bi-exclamation-triangle"></i>
                </span>
                <p>{error}</p>
                <button type="button" className="h2h-cmp-retry" onClick={handleRetry}>
                  <i className="bi bi-arrow-clockwise" aria-hidden="true"></i>
                  Riprova
                </button>
              </div>
            )}

            {!showLoading && !error && isReady && (
              <>
                {partialName && (
                  <div className="h2h-cmp-note is-warning">
                    <i className="bi bi-exclamation-circle" aria-hidden="true"></i>
                    <span>Dati non disponibili per {partialName}. Il confronto mostra solo le informazioni recuperate.</span>
                  </div>
                )}

                <HeadToHeadAIPredictor
                  athleteA={{
                    id: atleta1Id,
                    name: atleta1Nome,
                    rank: metricsA?.rank ?? 0,
                    points: metricsA?.points ?? undefined,
                    recentForm: metricsA?.formSummary ?? (metricsA ? `${metricsA.formWins}V-${metricsA.formLosses}S` : undefined),
                    h2hWins: h2h?.atleta1.vittorie ?? 0,
                  }}
                  athleteB={{
                    id: atleta2Id,
                    name: atleta2Nome,
                    rank: metricsB?.rank ?? 0,
                    points: metricsB?.points ?? undefined,
                    recentForm: metricsB?.formSummary ?? (metricsB ? `${metricsB.formWins}V-${metricsB.formLosses}S` : undefined),
                    h2hWins: h2h?.atleta2.vittorie ?? 0,
                  }}
                  className="mb-3"
                />

                <div className="h2h-cmp-table-head">
                  <span className="h2h-cmp-table-name is-a" title={atleta1Nome}>
                    {atleta1Nome}
                  </span>
                  <span className="h2h-cmp-table-vs">vs</span>
                  <span className="h2h-cmp-table-name is-b" title={atleta2Nome}>
                    {atleta2Nome}
                  </span>
                </div>

                {groups.map((group) => (
                  <section className="h2h-cmp-group" key={group.key}>
                    <div className="h2h-cmp-group-title">
                      <i className={`bi ${group.icon}`} aria-hidden="true"></i>
                      <span>{group.label}</span>
                    </div>
                    {group.rows.map((row) => (
                      <ComparisonRowView key={row.key} row={row} />
                    ))}
                  </section>
                ))}

                {groups.length === 0 && (
                  <div className="h2h-cmp-note">
                    <i className="bi bi-info-circle" aria-hidden="true"></i>
                    <span>Nessun dato di confronto disponibile per questi atleti.</span>
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </>
  );
};
