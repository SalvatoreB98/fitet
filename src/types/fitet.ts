export interface SquadraClassifica {
  posizione: number;
  squadraId: string;
  nome: string;
  logoUrl?: string;
  punti: number;
  incontriDisputati: number;
  incontriVinti: number;
  incontriPareggiati: number;
  incontriPersi: number;
  partiteVinte: number;
  partitePerse: number;
  diffPartite: number;
  setVinti: number;
  setPersi: number;
  diffSet: number;
  puntiVinti: number;
  puntiPersi: number;
  diffPunti: number;
  penalizzazioni: number;
  isPromozione: boolean;
  isPlayoff: boolean;
  isRetrocessione: boolean;
  forma: Array<'V' | 'P' | 'N'>;
}

export interface AtletaSquadraDettaglio {
  atletaId: string;
  nome: string;
  isDoppio: boolean;
  rankText: string;
  rankPosizione: number | null;
  rankPunti: number | null;
  partiteDisputate: number;
  partiteVinte: number;
  partitePerse: number;
  setVinti: number;
  setPersi: number;
  puntiVinti: number;
  puntiPersi: number;
  percentualeVittorie: number;
  fotoUrl: string | null;
}

export interface DettaglioSquadra {
  squadraId: string;
  camId: number;
  nome: string;
  logoUrl?: string;
  atleti: AtletaSquadraDettaglio[];
}

/* -------------------------------------------------------------------------
   La mia società (scheda società FITeT)
   ------------------------------------------------------------------------- */

export interface SocietaInfo {
  societyId: string;
  nome: string;
  logoUrl: string;
  alboFederale: string;
  primaAffiliazione?: string;
  indirizzo?: string;
  cap?: string;
  citta?: string;
  provincia?: string;
  regione?: string;
  email?: string;
  sito?: string;
}

export interface SocietaAtletaStagione {
  atletaId: string | null;
  nome: string;
  isDoppio: boolean;
  squadraId: string;
  squadraNome: string;
  rankPosizione: number | null;
  rankPunti: number | null;
  partiteDisputate: number;
  partiteVinte: number;
  partitePerse: number;
  setVinti: number;
  setPersi: number;
  puntiVinti: number;
  puntiPersi: number;
  percentualeVittorie: number;
}

export interface SocietaSquadraStagione {
  squadraId: string;
  nome: string;
  posizione: number | null;
  punti: number;
  incontriDisputati: number;
  incontriVinti: number;
  incontriPareggiati: number;
  incontriPersi: number;
  partiteVinte: number;
  partitePerse: number;
  setVinti: number;
  setPersi: number;
  puntiVinti: number;
  puntiPersi: number;
  penalizzazioni: number;
  atleti: SocietaAtletaStagione[];
}

export interface SocietaCampionatoStagione {
  campId: number;
  nome: string;
  anno: number;
  stagione: string;
  squadre: SocietaSquadraStagione[];
}

export interface SocietaStagione {
  anno: number;
  stagione: string;
  isCorrente: boolean;
  campionati: SocietaCampionatoStagione[];
  puntiTotali: number;
  squadreCount: number;
  atleti: SocietaAtletaStagione[];
  atletiCount: number;
}

export interface SocietaStagioneIndexItem {
  anno: number;
  stagione: string;
  campionati: Array<{ campId: number; nome: string }>;
}

export interface SocietaAtletaStorico {
  tessera: string;
  nome: string;
  presenze: number;
  atletaId?: string | null;
}

export interface SocietaTitolo {
  stagione: string;
  torneo: string;
  gara: string;
  dettaglio?: string;
}

export interface SocietaDettaglio {
  info: SocietaInfo;
  stagioneCorrente: SocietaStagione | null;
  stagioni: SocietaStagioneIndexItem[];
  atletiStorici: SocietaAtletaStorico[];
  titoliNazionali: SocietaTitolo[];
  titoliRegionali: SocietaTitolo[];
  lastUpdated: string;
}

export interface SocietaDetectResponse {
  found: boolean;
  societyId?: string;
  info?: SocietaInfo;
  camId?: number;
  teamName?: string;
  teamId?: string;
  societyName?: string;
  needsManual?: boolean;
  reason?: string;
}

export interface SocietaTeamLookupResponse {
  found: boolean;
  societyId?: string;
  info?: SocietaInfo;
}


export interface MatchVideoInfo {
  videoId: string;
  channelName: string;
  channelUrl?: string;
  title: string;
  publishedAt?: string;
  league?: string | null;
  matchDay?: number | null;
  teamHome?: string | null;
  teamAway?: string | null;
  previewUrl?: string | null;
}

export interface PartitaCalendario {
  id: string;
  giornata: number;
  tipo: 'andata' | 'ritorno';
  data: string;
  ora: string;
  squadraCasa: string;
  squadraOspite: string;
  risultato: string;
  puntiCasa: number | null;
  puntiOspite: number | null;
  disputato: boolean;
  refertoUrl: string | null;
  incontroId: string | null;
  vincitore: 'casa' | 'ospite' | 'pareggio' | null;
  formula?: number;
  youtubeVideoId?: string | null;
  video?: MatchVideoInfo | null;
  videos?: MatchVideoInfo[];
}

export interface ChampionshipItem {
  id: number;
  nome: string;
  categoria: string;
  regione: string;
  regioneId?: number;
  anno?: number;
  formula?: number;
  sesso?: 'M' | 'F';
}

export interface GiornataCalendario {
  numero: number;
  titolo: string;
  partiteAndata: PartitaCalendario[];
  partiteRitorno: PartitaCalendario[];
}

export interface SetScore {
  setNumero: number;
  puntiCasa: number;
  puntiOspite: number;
}

export interface PartitaRefertoIndividuale {
  id: string;
  numero: number;
  atletaCasa: string;
  atletaOspite: string;
  isCasaWinner: boolean;
  isOspiteWinner: boolean;
  sets: SetScore[];
  setVintiCasa: number;
  setVintiOspite: number;
}

export interface RefertoIncontro {
  incontroId: string;
  camId?: string;
  formulaId?: string;
  giornata: string;
  arbitro?: string;
  campoGara?: string;
  squadraCasa: {
    nome: string;
    logoUrl?: string;
    punti: number;
    setTotali: number;
    puntiTotali: number;
  };
  squadraOspite: {
    nome: string;
    logoUrl?: string;
    punti: number;
    setTotali: number;
    puntiTotali: number;
  };
  partite: PartitaRefertoIndividuale[];
}

export interface DettaglioPartitaIndividuale {
  id: string;
  atletaCasa: {
    nome: string;
    bandieraUrl?: string;
    fotoUrl?: string;
    atletaId?: string;
  };
  atletaOspite: {
    nome: string;
    bandieraUrl?: string;
    fotoUrl?: string;
    atletaId?: string;
  };
  risultatoSet: string;
  puntiTotali: string;
  sets: Array<{
    setNumero: number;
    puntiCasa: number;
    puntiOspite: number;
  }>;
}


export interface StatisticaAtleta {
  posizione?: number;
  nazionalita: string;
  bandieraUrl: string;
  atleta: string;
  atletaId: string | null;
  squadra: string;
  incontriDisputati: number;
  partiteDisputate: number;
  partiteVinte: number;
  partitePerse: number;
  setVinti: number;
  setPersi: number;
  puntiVinti: number;
  puntiPersi: number;
  percentualeVittorie: number;
}

export interface StoricoRankingSnapshot {
  data: string;
  punti: number;
  posizione: number | null;
  categoria: string;
}

export interface PartitaRankingCampionato {
  data: string;
  campionato: string;
  punti: number;
  risultato: string;
  isVittoria: boolean;
  avversario: string;
  avversarioId?: string;
  risultatoSet?: string;
  sesso?: string;
  stato?: string;
}

export interface PartitaRankingTorneo {
  data: string;
  torneo: string;
  gara: string;
  avversario: string;
  avversarioId?: string;
  risultatoSet?: string;
  fase?: string;
  risultato: string;
  isVittoria: boolean;
  punti?: number;
  stato?: string;
  isDiscarded?: boolean;
}

export interface DettaglioPuntiRanking {
  puntiIniziali?: number;
  campionato?: number;
  tornei?: number;
  vittorieTornei?: number;
  protezione?: number;
  finali?: number;
}

export interface PartiteRankingAtleta {
  campionato: PartitaRankingCampionato[];
  tornei: PartitaRankingTorneo[];
  dettaglioPunti?: DettaglioPuntiRanking;
  rawSubtle?: string;
}

export interface CampionatoAttualeInfo {
  camId: number;
  nome: string;
  categoria?: string;
  regione?: string;
  squadra?: string;
}

export interface DettaglioAtleta {
  id: string;
  anagrafica: {
    nome: string;
    nazionalita: string;
    bandieraUrl: string;
    fotoId: string;
    fotoUrl: string;
    dataNascita: string;
    luogoNascita?: string;
    settore: string;
    societa: string;
    regione: string;
    categoria: string;
    punti: number;
    stato: string;
    recordClassifica?: string;
    logoUrl?: string;
  };
  riepilogo: {
    puntiIniziali: number;
    puntiInizialiData: string;
    puntiTotali: number;
    punteggioFinale: number;
    partiteGiocate: number;
    partiteVinte: number;
    partitePerse: number;
    percentualePositiva: number;
  };
  storicoClassifica: StoricoRankingSnapshot[];
  partiteRanking?: PartiteRankingAtleta;
  campionatoAttuale?: CampionatoAttualeInfo;
  campionatiGiocati?: CampionatoAttualeInfo[];
}

export interface ChampionshipInfo {
  id: number;
  anno: number;
  nome: string;
  girone: string;
  regione: string;
  categoria?: string;
}

export interface DashboardData {
  classifica: SquadraClassifica[];
  calendario: GiornataCalendario[];
  statisticheAtleti: StatisticaAtleta[];
  lastUpdated: string;
  championship: ChampionshipInfo;
}

export interface AthleteHomonymCandidate {
  id: string;
  nome: string;
  dataNascita?: string | null;
  tessera?: string | null;
  societa?: string | null;
  regione?: string | null;
  categoria?: string | null;
  punti?: number | null;
  stato?: string | null;
  fotoUrl: string;
  isActive: boolean;
}

export interface AthleteSearchResult {
  id: string;
  value: string;
  label: string;
  dataNascita?: string | null;
  tessera?: string | null;
  fotoUrl?: string | null;
  societa?: string | null;
  regione?: string | null;
  categoria?: string | null;
  punti?: number | null;
  isActive?: boolean;
}

export interface PartitaCampionatoAtleta {
  giornata: number;
  data?: string;
  avversario: string;
  squadra: string;
  setVinti: number;
  setPersi: number;
  risultatoSet: string;
  sets: string[];
  isVittoria: boolean;
}

export interface PartitaTorneoLiveAtleta {
  data: string;
  torneo: string;
  gara: string;
  avversario: string;
  avversarioId?: string;
  risultatoSet: string;
  sets: string[];
  fase: string;
  risultato: 'V' | 'S';
  isVittoria: boolean;
  idt?: number;
  com?: number;
  garaId?: string;
  playOrder?: number;
  isFromLiveTorneo?: boolean;
}

export interface AtletaTorneiPartiteResponse {
  matches: PartitaTorneoLiveAtleta[];
  torneiChecked: number;
}

export interface AtletaCampionatoPartiteResponse {
  camId: string;
  campionatoNome?: string;
  squadra?: string;
  matches: PartitaCampionatoAtleta[];
  error?: string;
}

export interface HeadToHeadIncontro {
  anno: string;
  data: string;
  gara: string;
  vincente: string;
  punteggio: string;
  setAtleta1: number;
  setAtleta2: number;
  isVittoriaAtleta1: boolean;
}

export interface HeadToHeadData {
  atleta1: {
    id: string;
    nome: string;
    vittorie: number;
    fotoUrl?: string;
  };
  atleta2: {
    id: string;
    nome: string;
    vittorie: number;
    fotoUrl?: string;
  };
  totaleIncontri: number;
  incontri: HeadToHeadIncontro[];
}

export interface RankingAthleteItem {
  rank: number;
  hasOfficialRank?: boolean;
  atletaId: string;
  nome: string;
  dataNascita: string;
  settore: string;
  punti: number;
  posNazOrVariazione: string;
  provinciaOrRegione: string;
  categoria: string;
}

export interface RankingPageResult {
  title: string;
  sesso: 'M' | 'F';
  isRegionale: boolean;
  comitId?: number;
  totalAthletes: number;
  totalPages: number;
  currentPage: number;
  athletes: RankingAthleteItem[];
  category?: string;
}

export * from '../constants/rankingCategories';

export interface TorneoCategoryOption {
  key: string;
  label: string;
  shortLabel: string;
  group: 'top' | 'open' | 'nazionali' | 'regionali';
  tor: number;
  comit: number;
  id: number;
  icon: string;
  description: string;
}

export interface TorneoItem {
  idt: number;
  anno: number;
  com: number;
  tipo: number;
  data: string;
  luogo: string;
  regione?: string;
  regioneId?: number;
  status: 'disputato' | 'in_programma';
  href: string;
  categoriaKey?: string;
  categoriaLabel?: string;
}

export interface TorneoSectionResult {
  key: string;
  title: string;
  shortLabel: string;
  tor: number;
  comit: number;
  id: number;
  reg?: number;
  regioneNome?: string;
  tornei: TorneoItem[];
  availableRegions?: Array<{ regId: number; name: string; tor: number; id: number; comit: number }>;
}

export interface TorneiResponse {
  title: string;
  categoryKey: string;
  comitId: number;
  regId?: number;
  sections: TorneoSectionResult[];
  totalTornei: number;
  lastUpdated: string;
}

export interface TorneoGaraLink {
  garaId: string;
  nome: string;
  anno: number;
  idt: number;
  com: number;
  isDoppio: boolean;
  mode: 'risultati' | 'iscrizioni';
}

export interface TorneoDettaglioResponse {
  idt: number;
  com: number;
  anno: number;
  titolo: string;
  sottotitolo: string;
  status: 'disputato' | 'in_programma';
  pdfSinteticoUrl: string | null;
  tabelloniHomeUrl: string | null;
  gare: TorneoGaraLink[];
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

export interface TorneoIscrittoItem {
  posizione: number;
  nome: string;
  atletaId?: string | null;
  punti: string;
  puntiIscrizione: number;
  puntiClassificaAttuale?: number | null;
  societa: string;
  statusClass: string;
  statusLabel: string;
}

export interface TorneoMatchItem {
  atleta1: string;
  atleta1Id?: string | null;
  societa1: string;
  atleta2: string;
  atleta2Id?: string | null;
  societa2: string;
  set1: number;
  set2: number;
  sets: Array<{ p1: number; p2: number }>;
  vincitore: 1 | 2 | null;
  schedule?: string;
}

export interface TorneoGironeItem {
  numero: string;
  partite: TorneoMatchItem[];
  classifica: Array<{
    posizione: number;
    nome: string;
    atletaId?: string | null;
    societa: string;
    punti: number;
    giocate: number;
    vinte: number;
    perse: number;
    setVinti: number;
    setPersi: number;
  }>;
}

export interface TorneoGaraDettaglioResponse {
  idt: number;
  com: number;
  garaId: string;
  anno: number;
  titoloGara: string;
  mode: 'risultati' | 'iscrizioni';
  isDoppio: boolean;
  vincitore?: string | null;
  vincitoreId?: string | null;
  vincitoreFotoUrl?: string | null;
  valoreRanking?: string | null;
  maxIscritti?: string | null;
  iscritti: TorneoIscrittoItem[];
  gironiRanges: Array<{ cod1: number; cod2: number; label: string }>;
  activeGironiRange?: { cod1: number; cod2: number } | null;
  gironi: TorneoGironeItem[];
  turniTabellone: Array<{ tab: number; turno: number; label: string }>;
  activeTurno?: { tab: number; turno: number; label: string } | null;
  partiteTabellone: TorneoMatchItem[];
  allTurniTabellone?: Array<{ tab: number; turno: number; label: string; matches: TorneoMatchItem[] }>;
}

export interface SimulatedIndividualMatch {
  numero: number;
  slotLabel?: string;
  isDoppio?: boolean;
  atletaCasa: string;
  atletaCasaId?: string;
  atletaOspite: string;
  atletaOspiteId?: string;
  vincitore: 'casa' | 'ospite';
  probCasa: number;
  setCasa: number;
  setOspite: number;
  puntiCasa: number;
  puntiOspite: number;
  nota: string;
}

export interface TeamMatchPrediction {
  probCasa: number;
  probPareggio: number;
  probOspite: number;
  puntiIncontroCasa: number;
  puntiIncontroOspite: number;
  setStimatiCasa: number;
  setStimatiOspite: number;
  puntiStimatiCasa: number;
  puntiStimatiOspite: number;
  keyFactor: string;
  analysis: string;
  incontriSimulati: SimulatedIndividualMatch[];
}

export interface TeamMatchAIPlayerInput {
  atletaId: string;
  nome: string;
  rankPosizione: number | null;
  rankPunti: number | null;
  partiteDisputate: number;
  partiteVinte: number;
  partitePerse: number;
  setVinti: number;
  setPersi: number;
  puntiVinti: number;
  puntiPersi: number;
  percentualeVittorie: number;
  evaluationScore: number;
}

export interface TeamMatchLineupSlots {
  /** Chiavi o nomi per i 3 singolaristi: [A, B, C] per casa o [X, Y, Z] per ospite */
  singles: [string, string, string];
  /** Coppia del doppio (2 nomi giocatore), usata nelle formule con doppio */
  doubles: [string, string];
}

export interface TeamMatchAITeamInput {
  nome: string;
  posizione?: number | null;
  puntiClassifica?: number | null;
  incontriDisputati?: number;
  incontriVinti?: number;
  incontriPareggiati?: number;
  incontriPersi?: number;
  partiteVinte?: number;
  partitePerse?: number;
  setVinti?: number;
  setPersi?: number;
  puntiVinti?: number;
  puntiPersi?: number;
  forma?: string[];
  players: TeamMatchAIPlayerInput[];
  lineup?: TeamMatchLineupSlots;
}

export interface TeamMatchFormulaInfo {
  formulaId?: number | string;
  label: string;
  expectedTotalMatches: number;
  winningThreshold: number | null;
  drawsPossible: boolean;
  hasDoubles: boolean;
  sampleScores: string[];
}

export interface PredictTeamMatchRequestBody {
  camId?: number | string;
  championshipName?: string;
  giornata?: number;
  fase?: 'andata' | 'ritorno';
  matchDate?: string;
  formulaInfo: TeamMatchFormulaInfo;
  homeTeam: TeamMatchAITeamInput;
  awayTeam: TeamMatchAITeamInput;
  reverseFixture?: {
    giornata: number;
    fase: string;
    data: string;
    risultato: string;
    puntiCasa: number | null;
    puntiOspite: number | null;
    casaNome: string;
    ospiteNome: string;
  } | null;
}




