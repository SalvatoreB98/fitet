import type { TorneoIscrittoItem } from '../types/fitet';

export type RegisteredPlayer = TorneoIscrittoItem;

export interface SimulateGroupsOptions {
  groupSize?: 4 | 3;
  shuffleTies?: boolean;
  seed?: number;
}

export interface SimulatedGroupPlayer {
  seed: number;
  tier: number;
  player: TorneoIscrittoItem;
  points: number;
  club: string;
  isTieGroup: boolean;
  swappedForClubConflict: boolean;
  originalGroupNumber?: number;
}

export interface SimulatedGroup {
  groupNumber: number;
  targetSize: number;
  players: SimulatedGroupPlayer[];
  hasClubConflict: boolean;
}

export interface GroupSimulationResult {
  groups: SimulatedGroup[];
  totalConfirmed: number;
  numGroups: number;
  fullGroupsCount: number;
  reducedGroupsCount: number;
  groupSize: 4 | 3;
  bracketSize: number;
  qualifiersDirect: number;
  bestThirdsNeeded: number;
  unresolvedConflicts: number;
  swappedCount: number;
  tieCount: number;
}

function normalizeClubName(club?: string): string {
  return (club || '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function isConfirmedPlayer(player: TorneoIscrittoItem): boolean {
  if (!Number.isFinite(player.posizione) || player.posizione <= 0) return false;
  if (/\(\s*rinuncia\s*\)/i.test(player.nome || '')) return false;
  const s = (player.statusLabel || '').trim().toLowerCase();
  if (!s) return true;
  if (
    s.includes('rinuncia') ||
    s.includes('riserva') ||
    s.includes('ritirat') ||
    s.includes('non ammess') ||
    s.includes('esclus') ||
    s.includes('cancellat')
  ) {
    return false;
  }
  return s.includes('ammesso') || s.includes('iscritto');
}

function getEffectivePoints(player: TorneoIscrittoItem): number {
  if (typeof player.puntiClassificaAttuale === 'number' && Number.isFinite(player.puntiClassificaAttuale)) {
    return player.puntiClassificaAttuale;
  }
  return Number.isFinite(player.puntiIscrizione) ? player.puntiIscrizione : 0;
}

function createMulberry32(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffleSlice<T>(arr: T[], start: number, end: number, rand: () => number): void {
  for (let i = end - 1; i > start; i--) {
    const j = start + Math.floor(rand() * (i - start + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
}

function hasDuplicateClub(players: SimulatedGroupPlayer[]): boolean {
  const seen = new Set<string>();
  for (const entry of players) {
    const c = normalizeClubName(entry.club);
    if (!c) continue;
    if (seen.has(c)) return true;
    seen.add(c);
  }
  return false;
}

function groupHasClub(players: SimulatedGroupPlayer[], clubNorm: string, excludeIdx = -1): boolean {
  if (!clubNorm) return false;
  for (let i = 0; i < players.length; i++) {
    if (i === excludeIdx) continue;
    if (normalizeClubName(players[i].club) === clubNorm) return true;
  }
  return false;
}

function nextPowerOf2(n: number): number {
  if (n <= 1) return 2;
  let p = 1;
  while (p < n) p *= 2;
  return p;
}

/**
 * Simula i gironi di qualificazione secondo il regolamento FITeT a partire dall'elenco iscritti:
 * 1. Filtra gli atleti confermati ("Ammesso di diritto" / "Iscritto") e ordina per punti DESC.
 * 2. Calcola numero gironi e dimensioni ridotte partendo dal Girone 1.
 * 3. Distribuisce le teste di serie a serpentina per fascia.
 * 4. Risolve i conflitti di stessa società scambiando nella stessa fascia con l'adiacente valido.
 */
export function simulateTournamentGroups(
  players: RegisteredPlayer[],
  options?: SimulateGroupsOptions
): GroupSimulationResult {
  const groupSize: 4 | 3 = options?.groupSize === 3 ? 3 : 4;
  const shuffleTies = Boolean(options?.shuffleTies);

  const confirmed = players.filter((p) => isConfirmedPlayer(p));
  const totalConfirmed = confirmed.length;

  if (totalConfirmed === 0) {
    return {
      groups: [],
      totalConfirmed: 0,
      numGroups: 0,
      fullGroupsCount: 0,
      reducedGroupsCount: 0,
      groupSize,
      bracketSize: 0,
      qualifiersDirect: 0,
      bestThirdsNeeded: 0,
      unresolvedConflicts: 0,
      swappedCount: 0,
      tieCount: 0,
    };
  }

  // 1. Ordinamento per punteggio decrescente (stabile su posizione)
  const sorted = [...confirmed].sort((a, b) => {
    const diff = getEffectivePoints(b) - getEffectivePoints(a);
    if (diff !== 0) return diff;
    return (a.posizione || 0) - (b.posizione || 0);
  });

  // Conta frequenze punti per individuare i blocchi soggetti a sorteggio
  const pointsFreq = new Map<number, number>();
  for (const p of sorted) {
    const pts = getEffectivePoints(p);
    pointsFreq.set(pts, (pointsFreq.get(pts) || 0) + 1);
  }

  // Mescolamento casuale opzionale dei blocchi a pari punti
  if (shuffleTies) {
    const rand =
      typeof options?.seed === 'number'
        ? createMulberry32(options.seed)
        : Math.random;
    let i = 0;
    while (i < sorted.length) {
      const pts = getEffectivePoints(sorted[i]);
      let j = i + 1;
      while (j < sorted.length && getEffectivePoints(sorted[j]) === pts) {
        j += 1;
      }
      if (j - i > 1) {
        shuffleSlice(sorted, i, j, rand);
      }
      i = j;
    }
  }

  // 2. Calcolo numero gironi e dimensioni (i gironi ridotti partono dal Girone 1)
  const numGroups = Math.ceil(totalConfirmed / groupSize);
  const baseSize = Math.floor(totalConfirmed / numGroups);
  const extraCount = totalConfirmed % numGroups;
  const reducedGroupsCount = extraCount === 0 ? 0 : numGroups - extraCount;
  const fullGroupsCount = numGroups - reducedGroupsCount;

  const groups: SimulatedGroup[] = Array.from({ length: numGroups }, (_, idx) => {
    const targetSize = idx < reducedGroupsCount ? baseSize : baseSize + 1;
    return {
      groupNumber: idx + 1,
      targetSize,
      players: [],
      hasClubConflict: false,
    };
  });

  // 3. Distribuzione a serpentina per fasce
  let cursor = 0;
  let tier = 1;
  while (cursor < sorted.length) {
    const forward = tier % 2 === 1;
    for (let step = 0; step < numGroups && cursor < sorted.length; step++) {
      const gIdx = forward ? step : numGroups - 1 - step;
      const group = groups[gIdx];
      if (group.players.length >= group.targetSize) continue;

      const player = sorted[cursor];
      const pts = getEffectivePoints(player);
      group.players.push({
        seed: cursor + 1,
        tier,
        player,
        points: pts,
        club: player.societa || '',
        isTieGroup: (pointsFreq.get(pts) || 0) > 1,
        swappedForClubConflict: false,
      });
      cursor += 1;
    }
    tier += 1;
  }

  // 4. Risoluzione vincolo stessa società (dalla fascia più bassa in su)
  const maxTier = tier - 1;
  for (let pass = 0; pass < 2; pass++) {
    for (let gIdx = 0; gIdx < numGroups; gIdx++) {
      const group = groups[gIdx];
      if (!hasDuplicateClub(group.players)) continue;

      // Esamina gli atleti del girone partendo dalla fascia più bassa (tier più alto)
      for (let t = maxTier; t >= 2; t--) {
        const pIdx = group.players.findIndex((entry) => entry.tier === t);
        if (pIdx === -1) continue;

        const entry = group.players[pIdx];
        const clubNorm = normalizeClubName(entry.club);
        if (!clubNorm || !groupHasClub(group.players, clubNorm, pIdx)) continue;

        // Cerca lo scambio più vicino nella stessa fascia (prima adiacenti ±1, poi ±2, ...)
        let swapped = false;
        for (let dist = 1; dist < numGroups && !swapped; dist++) {
          const candidateIndices = [gIdx - dist, gIdx + dist];
          for (const otherGIdx of candidateIndices) {
            if (otherGIdx < 0 || otherGIdx >= numGroups) continue;
            const otherGroup = groups[otherGIdx];
            const otherPIdx = otherGroup.players.findIndex((o) => o.tier === t);
            if (otherPIdx === -1) continue;

            const otherEntry = otherGroup.players[otherPIdx];
            const otherClubNorm = normalizeClubName(otherEntry.club);

            // Evita di introdurre nuovi conflitti in entrambi i gironi
            if (clubNorm && groupHasClub(otherGroup.players, clubNorm, otherPIdx)) continue;
            if (otherClubNorm && groupHasClub(group.players, otherClubNorm, pIdx)) continue;

            // Esegui lo scambio mantenendo tracciamento
            const entryOrigGroup = entry.originalGroupNumber ?? group.groupNumber;
            const otherOrigGroup = otherEntry.originalGroupNumber ?? otherGroup.groupNumber;

            group.players[pIdx] = {
              ...otherEntry,
              swappedForClubConflict: true,
              originalGroupNumber: otherOrigGroup,
            };
            otherGroup.players[otherPIdx] = {
              ...entry,
              swappedForClubConflict: true,
              originalGroupNumber: entryOrigGroup,
            };
            swapped = true;
            break;
          }
        }
      }
    }
  }

  let unresolvedConflicts = 0;
  let swappedCount = 0;
  let tieCount = 0;

  for (const group of groups) {
    // Ordina i giocatori nel girone per fascia / testa di serie crescente
    group.players.sort((a, b) => a.seed - b.seed);
    group.hasClubConflict = hasDuplicateClub(group.players);
    if (group.hasClubConflict) unresolvedConflicts += 1;
    for (const entry of group.players) {
      if (entry.swappedForClubConflict) swappedCount += 1;
      if (entry.isTieGroup) tieCount += 1;
    }
  }

  const qualifiersDirect = numGroups * 2;
  const bracketSize = nextPowerOf2(qualifiersDirect);
  const bestThirdsNeeded = Math.max(0, bracketSize - qualifiersDirect);

  return {
    groups,
    totalConfirmed,
    numGroups,
    fullGroupsCount,
    reducedGroupsCount,
    groupSize,
    bracketSize,
    qualifiersDirect,
    bestThirdsNeeded,
    unresolvedConflicts,
    swappedCount,
    tieCount,
  };
}
