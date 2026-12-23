import React, { useMemo, useEffect, useRef, useState, lazy, Suspense } from 'react';
import './ClassificaTab.css';
import './StatisticheTab.css';
import { ChampionshipItem, DashboardData, MatchVideoInfo, PartitaCalendario, SocietaInfo, UpcomingTorneoRegistration } from '../types/fitet';
import { LazyYouTubeThumb } from './LazyYouTubeThumb';
import { TeamLogo } from './TeamLogo';
import {
  useFavoriteAthletes,
  useFavoriteChampionships,
  saveFavoriteAthlete,
  FavoriteAthlete,
} from '../utils/favorites';
import { useRecentHistory } from '../utils/history';
import { fetchAtleta, fetchMyTorneiRegistrations } from '../services/api';
import { AthleteAvatar } from './AthleteAvatar';
import type { HeadToHeadPlayer } from './HeadToHeadPickerModal';
import { MyProfileHero } from './MyProfileHero';
import type { PlayerChampionshipStatus } from './MyProfileHero';

const MatchVideoModal = lazy(() => import('./MatchVideoModal').then((m) => ({ default: m.MatchVideoModal })));
const SearchAtletaModal = lazy(() => import('./SearchAtletaModal').then((m) => ({ default: m.SearchAtletaModal })));
const HeadToHeadModal = lazy(() => import('./HeadToHeadModal').then((m) => ({ default: m.HeadToHeadModal })));
const HeadToHeadPickerModal = lazy(() => import('./HeadToHeadPickerModal').then((m) => ({ default: m.HeadToHeadPickerModal })));
const TeamMatchPreviewModal = lazy(() => import('./TeamMatchPreviewModal').then((m) => ({ default: m.TeamMatchPreviewModal })));
import {
  getMyPlayerId,
  getMyProfileSnapshot,
  getMyPlayedChampionships,
  getMyChampionshipId,
} from '../utils/myProfile';
import { MarqueeText } from './MarqueeText';
import {
  SERIE_CONFIGS,
  getChampionshipSerieKey,
  cleanChampionshipCardName,
  type SerieGroupKey,
} from '../utils/championshipUtils';
import {
  ITALIAN_REGIONS,
  regionToSlug,
  getRegionSeoMeta,
} from '../utils/geolocation';
import {
  preparePushNotifications,
  getPushNotificationStatus,
  isStandaloneMode,
  isAndroid,
  isDesktop,
  canEnablePushInBrowser,
  subscribeToPush,
  unsubscribeFromPush,
  type PushNotificationStatus,
} from '../services/pushNotifications';
import './HomeTab.css';
import { cleanItaDate } from '../utils/utils';

interface HomeTabProps {
  currentCamId: number | null;
  myCamId?: number | null;
  isConsulting?: boolean;
  consultingChampionship?: {
    id: number;
    nome: string;
    regione?: string;
    categoria?: string;
  } | null;
  annoId: number;
  currentChampionship?: {
    nome: string;
    regione: string;
    categoria?: string;
  };
  campionati: ChampionshipItem[];
  isLoadingCampionati?: boolean;
  onSelectChampionship: (camId: number, annoId?: number) => void;
  onAutoSelectProfileChampionship: (camId: number) => void;
  onReturnToMyChampionship?: () => void;
  onCloseConsultation?: () => void;
  onNavigateTab: (tab: 'home' | 'classifica' | 'calendario' | 'statistiche' | 'cercaAtleta') => void;
  onOpenChampionshipModal: () => void;
  onOpenInstallAppModal: () => void;
  onOpenAtletaModal: (id: string, name: string) => void;
  dashboardData?: DashboardData | null;
  activeRegionPage?: string | null;
  onSelectRegionPage?: (region: string | null) => void;
  onOpenMySociety?: () => void;
  onOpenSociety?: (societyName?: string) => void;
  onSelectTeam?: (teamName: string, squadraId?: string) => void;
  onOpenUpcomingTorneo?: (torneo: UpcomingTorneoRegistration) => void;
  mySocietyInfo?: SocietaInfo | null;
}

export const HomeTab: React.FC<HomeTabProps> = ({
  currentCamId,
  myCamId,
  isConsulting = false,
  consultingChampionship = null,
  annoId,
  currentChampionship,
  campionati,
  onSelectChampionship,
  onAutoSelectProfileChampionship,
  onReturnToMyChampionship,
  onCloseConsultation,
  onNavigateTab,
  onOpenChampionshipModal,
  onOpenInstallAppModal,
  onOpenAtletaModal,
  dashboardData,
  activeRegionPage = null,
  onSelectRegionPage,
  onOpenMySociety,
  onOpenSociety,
  onSelectTeam,
  onOpenUpcomingTorneo,
  mySocietyInfo,
}) => {
  const [myUpcomingTornei, setMyUpcomingTornei] = useState<UpcomingTorneoRegistration[]>([]);
  const [homeSortField, setHomeSortField] = useState<'pos' | 'nome' | 'g' | 'punti'>('pos');
  const [homeSortAsc, setHomeSortAsc] = useState<boolean>(true);

  const handleHomeStandingsSort = (field: 'pos' | 'nome' | 'g' | 'punti') => {
    if (homeSortField === field) {
      setHomeSortAsc((prev) => !prev);
    } else {
      setHomeSortField(field);
      setHomeSortAsc(field === 'pos' || field === 'nome');
    }
  };

  const myTeamNameNorm = useMemo(() => {
    const playerId = getMyPlayerId();
    if (playerId && dashboardData?.statisticheAtleti) {
      const matched = dashboardData.statisticheAtleti.find(
        (st) => st.atletaId && String(st.atletaId) === String(playerId)
      );
      if (matched?.squadra) return matched.squadra.trim().toLowerCase();
    }
    const played = getMyPlayedChampionships().find((p) => p.camId === currentCamId);
    if (played?.squadra) return played.squadra.trim().toLowerCase();
    if (mySocietyInfo?.nome) return mySocietyInfo.nome.trim().toLowerCase();
    return '';
  }, [dashboardData?.statisticheAtleti, currentCamId, mySocietyInfo?.nome]);

  // Incontri del prossimo giorno di gara: se la squadra gioca due giornate nella stessa data, escono entrambe
  const nextMatchDay = useMemo(() => {
    const cal = dashboardData?.calendario || [];
    if (cal.length === 0) return null;

    const isBye = (name?: string | null) => /^(riposo|bye|-)$/i.test((name || '').trim());
    const parseMatchTimestamp = (dateStr?: string, timeStr?: string): number => {
      if (!dateStr) return Number.MAX_SAFE_INTEGER;
      const m = dateStr.trim().match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})$/);
      if (!m) return Number.MAX_SAFE_INTEGER;
      const day = parseInt(m[1], 10);
      const month = parseInt(m[2], 10) - 1;
      const yearRaw = parseInt(m[3], 10);
      const year = yearRaw < 100 ? 2000 + yearRaw : yearRaw;
      let hours = 23;
      let minutes = 59;
      if (timeStr) {
        const tm = timeStr.trim().match(/^(\d{1,2})[:.](\d{2})$/);
        if (tm) {
          hours = parseInt(tm[1], 10);
          minutes = parseInt(tm[2], 10);
        }
      }
      return new Date(year, month, day, hours, minutes, 0, 0).getTime();
    };

    const candidates: Array<{
      match: PartitaCalendario;
      giornata: number;
      fase: 'andata' | 'ritorno';
      ts: number;
      involvesMyTeam: boolean;
    }> = [];

    for (const g of cal) {
      const blocks: Array<{ fase: 'andata' | 'ritorno'; list: PartitaCalendario[] }> = [
        { fase: 'andata', list: g.partiteAndata || [] },
        { fase: 'ritorno', list: g.partiteRitorno || [] },
      ];
      for (const block of blocks) {
        for (const m of block.list) {
          if (m.disputato) continue;
          if (isBye(m.squadraCasa) || isBye(m.squadraOspite)) continue;
          const casaNorm = m.squadraCasa.trim().toLowerCase();
          const ospiteNorm = m.squadraOspite.trim().toLowerCase();
          const involvesMyTeam = Boolean(
            myTeamNameNorm && (casaNorm === myTeamNameNorm || ospiteNorm === myTeamNameNorm)
          );
          candidates.push({
            match: m,
            giornata: g.numero,
            fase: block.fase,
            ts: parseMatchTimestamp(m.data, m.ora),
            involvesMyTeam,
          });
        }
      }
    }

    if (candidates.length === 0) return null;
    const myMatches = myTeamNameNorm ? candidates.filter((c) => c.involvesMyTeam) : [];
    const pool = myMatches.length > 0 ? myMatches : candidates;

    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const todayTs = todayStart.getTime();

    const sorted = [...pool].sort((a, b) => a.ts - b.ts || a.giornata - b.giornata);
    const first = sorted.find((c) => c.ts >= todayTs) || sorted[0];
    const hasDate = first.ts !== Number.MAX_SAFE_INTEGER;
    const dayKey = new Date(first.ts).toDateString();

    // Senza una squadra di riferimento (o senza data) resta il solo primo incontro
    const matches =
      hasDate && myMatches.length > 0
        ? sorted.filter((c) => new Date(c.ts).toDateString() === dayKey)
        : [first];

    const dateLabel = hasDate
      ? new Date(first.ts).toLocaleDateString('it-IT', {
          weekday: 'long',
          day: 'numeric',
          month: 'long',
          year: 'numeric',
        })
      : first.match.data || 'Data da definire';

    return { dateLabel, matches };
  }, [dashboardData?.calendario, myTeamNameNorm]);

  const sortedHomeClassifica = useMemo(() => {
    const list = dashboardData?.classifica || [];
    return [...list].sort((a, b) => {
      let valA: number | string = a.posizione;
      let valB: number | string = b.posizione;
      if (homeSortField === 'nome') {
        valA = a.nome.toLowerCase();
        valB = b.nome.toLowerCase();
      } else if (homeSortField === 'g') {
        valA = a.incontriDisputati;
        valB = b.incontriDisputati;
      } else if (homeSortField === 'punti') {
        valA = a.punti;
        valB = b.punti;
      }
      if (valA !== valB) {
        return homeSortAsc ? (valA > valB ? 1 : -1) : (valB > valA ? 1 : -1);
      }
      return a.posizione - b.posizione;
    });
  }, [dashboardData?.classifica, homeSortField, homeSortAsc]);

  const renderHomeSortIndicator = (field: string) => {
    if (field !== homeSortField) {
      return (
        <i
          className="bi bi-arrow-down-up"
          style={{ marginLeft: '4px', opacity: 0.35, fontSize: '10px' }}
          title="Clicca per ordinare"
        />
      );
    }
    return (
      <i
        className={homeSortAsc ? 'bi bi-caret-up-fill' : 'bi bi-caret-down-fill'}
        style={{
          marginLeft: '4px',
          color: 'var(--color-primary-600)',
          fontSize: '11px',
        }}
      />
    );
  };

  const renderHomePosBadge = (pos: number) => {
    if (pos === 1) {
      return (
        <span className="pos-badge-podium pos-badge-gold" title="1° Posto (Promozione Diretta)">
          <i className="bi bi-trophy-fill"></i>
        </span>
      );
    }
    if (pos === 2) {
      return (
        <span className="pos-badge-podium pos-badge-silver" title="2° Posto (Playoff Promozione)">
          <i className="bi bi-award-fill"></i>
        </span>
      );
    }
    if (pos === 3) {
      return (
        <span className="pos-badge-podium pos-badge-bronze" title="3° Posto (Playoff Promozione)">
          <i className="bi bi-award-fill"></i>
        </span>
      );
    }
    return <span className="pos-num-plain">{pos}</span>;
  };
  const {
    favorites: favoriteAthletes,
    favoritesCount: athletesCount,
    removeFavorite: removeAthleteFavorite,
    isFavorite: isFavoriteAthlete,
    toggleFavorite: toggleAthleteFavorite,
  } = useFavoriteAthletes();

  const {
    favoriteIds: favoriteChampIds,
    favoritesCount: champCount,
    cachedMeta,
    isFavorite: isFavoriteChamp,
    toggleFavorite: toggleChampFavorite,
    removeFavorite: removeChampFavorite,
  } = useFavoriteChampionships();

  const {
    recentAthletes,
    recentChampionships,
    clearAthletes,
    clearChampionships,
    removeAthlete,
    removeChampionship,
  } = useRecentHistory();

  // Stato campionato atleta configurato nel profilo
  const [profileStatus, setProfileStatus] = useState<PlayerChampionshipStatus>(() => {
    const id = getMyPlayerId();
    if (!id) return { playerId: null, hasChampionship: false, loading: false };
    const snap = getMyProfileSnapshot(id);
    return {
      playerId: id,
      hasChampionship: snap?.hasChampionship ?? true,
      loading: !snap || snap.hasChampionship === undefined,
      athleteName: snap?.name,
    };
  });

  // Modale Cerca Atleta
  const [isSearchAtletaModalOpen, setIsSearchAtletaModalOpen] = useState(false);

  // Modale Testa a Testa (selezione due atleti + storico FITeT)
  const [isH2hPickerOpen, setIsH2hPickerOpen] = useState(false);
  const [selectedNextMatchPreview, setSelectedNextMatchPreview] = useState<PartitaCalendario | null>(null);
  const [h2hPlayers, setH2hPlayers] = useState<{
    player1: HeadToHeadPlayer;
    player2: HeadToHeadPlayer;
  } | null>(null);

  const handleOpenH2hPicker = () => {
    setH2hPlayers(null);
    setIsH2hPickerOpen(true);
  };

  useEffect(() => {
    const handleCloseAllModals = () => {
      setIsSearchAtletaModalOpen(false);
      setIsH2hPickerOpen(false);
      setH2hPlayers(null);
      setSelectedHomeVideo(null);
      setSelectedNextMatchPreview(null);
    };
    window.addEventListener('fitet:close-modals', handleCloseAllModals);
    return () => window.removeEventListener('fitet:close-modals', handleCloseAllModals);
  }, []);

  // ── Video Recenti (in fondo alla Home) ────────────────────────────────
  const [homeVideos, setHomeVideos] = useState<MatchVideoInfo[]>([]);
  const [selectedHomeVideo, setSelectedHomeVideo] = useState<MatchVideoInfo | null>(null);
  const [videoSearchQuery, setVideoSearchQuery] = useState('');
  const [isVideoSearchOpen, setIsVideoSearchOpen] = useState(false);
  const [expandedVideoGroups, setExpandedVideoGroups] = useState<Record<string, boolean>>({});
  const videoSearchInputRef = useRef<HTMLInputElement>(null);

  const filteredHomeVideos = useMemo(() => {
    const q = videoSearchQuery.trim().toLowerCase();
    if (!q) return homeVideos;
    const tokens = q.split(/\s+/).filter(Boolean);
    return homeVideos.filter((v) => {
      const serieKey = getChampionshipSerieKey({ categoria: v.league || '', nome: v.title || '' });
      const serieTitle = SERIE_CONFIGS[serieKey]?.title || '';
      const haystack = [
        v.teamHome || '',
        v.teamAway || '',
        v.title || '',
        v.league || '',
        serieTitle,
        v.channelName || '',
        v.matchDay ? `${v.matchDay} giornata` : '',
      ]
        .join(' ')
        .toLowerCase();
      return tokens.every((tok) => haystack.includes(tok));
    });
  }, [homeVideos, videoSearchQuery]);

  const groupedHomeVideos = useMemo(() => {
    const groups: Record<SerieGroupKey, MatchVideoInfo[]> = {
      serie_a: [],
      serie_b: [],
      serie_c: [],
      serie_d: [],
      altri: [],
    };
    filteredHomeVideos.forEach((v) => {
      const key = getChampionshipSerieKey({ categoria: v.league || '', nome: v.title || '' });
      groups[key].push(v);
    });
    return groups;
  }, [filteredHomeVideos]);

  useEffect(() => {
    let isMounted = true;
    fetch('/api/videos')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (isMounted && data && Array.isArray(data.videos)) {
          const sanitized: MatchVideoInfo[] = data.videos
            .map((v: any) => ({
              videoId: String(v?.videoId || v?.video_id || '').trim(),
              channelName: v?.channelName || v?.channel_name || 'YouTube',
              channelUrl: v?.channelUrl || v?.channel_url || '',
              title: v?.title || '',
              publishedAt: v?.publishedAt || v?.published_at || '',
              league: v?.league || null,
              matchDay: v?.matchDay ?? v?.match_day ?? null,
              teamHome: v?.teamHome || v?.team_home || null,
              teamAway: v?.teamAway || v?.team_away || null,
              date: v?.publishedAt || v?.published_At || null,
              previewUrl: v?.previewUrl || v?.preview_url || null,

            }))
            .filter((v: MatchVideoInfo) => Boolean(v.videoId) && v.videoId !== 'undefined' && v.videoId !== 'null');
          setHomeVideos(sanitized);
        }
      })
      .catch(() => { });
    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    const snap = getMyProfileSnapshot();
    const playerName = (profileStatus.athleteName || snap?.name || '').trim();
    if (!profileStatus.playerId || !playerName) {
      setMyUpcomingTornei([]);
      return;
    }
    let active = true;
    const societyName = (mySocietyInfo?.nome || snap?.squadra || '').trim();
    fetchMyTorneiRegistrations(playerName, societyName || undefined)
      .then((list) => {
        if (active) setMyUpcomingTornei(Array.isArray(list) ? list : []);
      })
      .catch(() => {
        if (active) setMyUpcomingTornei([]);
      });
    return () => {
      active = false;
    };
  }, [profileStatus.playerId, profileStatus.athleteName, mySocietyInfo?.nome]);

  const myNextTorneo = useMemo(() => {
    if (myUpcomingTornei.length === 0) return null;
    const parseDateTs = (d: string) => {
      const m = (d || '').trim().match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})$/);
      if (!m) return Number.MAX_SAFE_INTEGER;
      const y = parseInt(m[3], 10);
      return new Date(y < 100 ? 2000 + y : y, parseInt(m[2], 10) - 1, parseInt(m[1], 10)).getTime();
    };
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const todayTs = todayStart.getTime();
    const sorted = [...myUpcomingTornei].sort((a, b) => parseDateTs(a.data) - parseDateTs(b.data));
    return sorted.find((t) => parseDateTs(t.data) >= todayTs) || sorted[0];
  }, [myUpcomingTornei]);

  // ── Web Push Notifications (PWA) ──────────────────────────────────────
  const [pushStatus, setPushStatus] = useState<PushNotificationStatus>(() => ({
    supported: false,
    permission: 'default',
    subscribed: false,
    standalone: isStandaloneMode(),
  }));
  const [isPushLoading, setIsPushLoading] = useState(false);
  const [pushStatusLoaded, setPushStatusLoaded] = useState(false);
  const [isPushCollapsing, setIsPushCollapsing] = useState(false);
  const [isPushDismissed, setIsPushDismissed] = useState(false);
  const prevSubscribedRef = useRef<boolean | null>(null);
  const [pushFeedback, setPushFeedback] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);

  useEffect(() => {
    let active = true;

    const refreshPushStatus = async () => {
      // Precarica service worker e chiave VAPID senza chiedere permessi.
      await preparePushNotifications();
      const status = await getPushNotificationStatus();
      if (!active) return;
      setPushStatus(status);
      setPushStatusLoaded(true);
      if (prevSubscribedRef.current === null) {
        prevSubscribedRef.current = status.subscribed;
        if (status.subscribed) {
          setIsPushDismissed(true);
        }
      }
    };

    refreshPushStatus();

    const displayModeQuery =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(display-mode: standalone)')
        : null;

    const handleDisplayModeChange = () => {
      if (active) {
        setPushStatus((prev) => ({ ...prev, standalone: isStandaloneMode() }));
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        refreshPushStatus();
      }
    };

    const handlePushSyncEvent = (event: Event) => {
      const detail = (event as CustomEvent<{ subscribed?: boolean }>).detail;
      if (typeof detail?.subscribed === 'boolean') {
        setPushStatus((prev) => ({ ...prev, subscribed: detail.subscribed! }));
        setPushStatusLoaded(true);
      }
      refreshPushStatus();
    };

    displayModeQuery?.addEventListener?.('change', handleDisplayModeChange);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('fitet:push-status-changed', handlePushSyncEvent);

    return () => {
      active = false;
      displayModeQuery?.removeEventListener?.('change', handleDisplayModeChange);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('fitet:push-status-changed', handlePushSyncEvent);
    };
  }, []);

  useEffect(() => {
    if (!pushStatusLoaded) return;
    if (pushStatus.subscribed) {
      if (!isPushDismissed) {
        let collapseTimer: number | undefined;
        const delayTimer = window.setTimeout(() => {
          setIsPushCollapsing(true);
          collapseTimer = window.setTimeout(() => {
            setIsPushDismissed(true);
            setIsPushCollapsing(false);
          }, 460);
        }, 5000);
        return () => {
          window.clearTimeout(delayTimer);
          if (collapseTimer !== undefined) window.clearTimeout(collapseTimer);
        };
      }
    } else {
      setIsPushCollapsing(false);
      setIsPushDismissed(false);
    }
  }, [pushStatus.subscribed, pushStatusLoaded, isPushDismissed]);

  const handleTogglePush = async () => {
    if (isPushLoading) return;

    setIsPushLoading(true);
    setPushFeedback(null);

    try {
      if (pushStatus.subscribed) {
        await unsubscribeFromPush();
        setPushStatus((prev) => ({ ...prev, subscribed: false }));
        setPushFeedback({
          type: 'info',
          text: 'Notifiche disattivate. Puoi riattivarle quando vuoi.',
        });
      } else {
        const result = await subscribeToPush();
        setPushStatus((prev) => ({ ...prev, subscribed: true, permission: 'granted' }));
        setPushFeedback({
          type: 'success',
          text: result.welcomeSent
            ? 'Notifiche attivate! Ti abbiamo inviato una notifica di benvenuto.'
            : 'Notifiche attivate!',
        });
      }
    } catch (err: any) {
      setPushFeedback({
        type: 'error',
        text: err?.message || 'Operazione non riuscita. Riprova.',
      });
    } finally {
      setIsPushLoading(false);
      window.dispatchEvent(new CustomEvent('fitet:push-status-changed'));
      getPushNotificationStatus()
        .then((status) => setPushStatus(status))
        .catch(() => undefined);
    }
  };

  // Sincronizza in background i dati dei preferiti con l'ultimo snapshot ufficiale
  const syncedRef = useRef<boolean>(false);
  useEffect(() => {
    if (favoriteAthletes.length === 0 || syncedRef.current) return;
    syncedRef.current = true;

    favoriteAthletes.forEach((fav) => {
      if (!fav.id || !/^\d+$/.test(fav.id)) return;
      fetchAtleta(fav.id)
        .then((data) => {
          const storico = data.storicoClassifica || [];
          const ultimoSnapshot = storico.length > 0 ? storico[storico.length - 1] : null;
          const rankingReale = ultimoSnapshot?.posizione ?? undefined;
          const puntiReali = data.anagrafica.punti || ultimoSnapshot?.punti || undefined;
          const catReale = data.anagrafica.categoria || ultimoSnapshot?.categoria || undefined;

          if (
            (rankingReale !== undefined && rankingReale !== fav.ranking) ||
            (puntiReali !== undefined && puntiReali !== fav.punti) ||
            (catReale !== undefined && catReale !== fav.categoria) ||
            (!fav.squadra && data.anagrafica.societa)
          ) {
            saveFavoriteAthlete({
              id: data.id,
              name: data.anagrafica.nome,
              squadra: data.anagrafica.societa || fav.squadra,
              ranking: rankingReale ?? fav.ranking,
              punti: puntiReali ?? fav.punti,
              categoria: catReale ?? fav.categoria,
              dataNascita: data.anagrafica.dataNascita || fav.dataNascita,
              fotoUrl: data.anagrafica.fotoUrl || fav.fotoUrl,
            });
          }
        })
        .catch(() => { });
    });
  }, [favoriteAthletes]);

  // Campionati preferiti risolti con metadata
  const resolvedFavoriteChampionships = useMemo(() => {
    return favoriteChampIds
      .map((id) => {
        const foundInCatalog = campionati.find((c) => c.id === id);
        if (foundInCatalog) return foundInCatalog;
        const cached = cachedMeta[id];
        if (cached) {
          return {
            id,
            nome: cached.nome,
            regione: cached.regione,
            categoria: cached.categoria,
            anno: cached.anno || 41,
          } as ChampionshipItem;
        }
        return null;
      })
      .filter((c): c is ChampionshipItem => c !== null);
  }, [favoriteChampIds, campionati, cachedMeta]);

  // Campionati effettivamente giocati dall'atleta del profilo
  const myPlayedChampionships = useMemo(() => {
    const fromProfile = getMyPlayedChampionships();
    if (fromProfile && fromProfile.length > 0) {
      return fromProfile.map((p) => {
        const found = campionati.find((c) => c.id === p.camId);
        return {
          id: p.camId,
          nome: found?.nome || p.nome,
          regione: found?.regione || p.regione || 'Nazionale',
          categoria: found?.categoria || p.categoria,
          anno: found?.anno || annoId,
          squadra: p.squadra,
        } as ChampionshipItem & { squadra?: string };
      });
    }

    const primaryId = myCamId || currentCamId;
    if (primaryId) {
      const found = campionati.find((c) => c.id === primaryId);
      if (found) return [found];
      if (currentChampionship && primaryId === currentCamId) {
        return [
          {
            id: primaryId,
            nome: currentChampionship.nome,
            regione: currentChampionship.regione,
            categoria: currentChampionship.categoria,
            anno: annoId,
          } as ChampionshipItem,
        ];
      }
    }
    return [];
  }, [myCamId, currentCamId, campionati, currentChampionship, annoId, profileStatus]);

  const [selectedPlayedIndex, setSelectedPlayedIndex] = useState(0);

  // Campionato attivo mostrato nella Home (priorità assoluta ai campionati giocati dall'atleta!)
  const activeChampionship = useMemo(() => {
    if (myPlayedChampionships.length > 0) {
      const idx = Math.min(selectedPlayedIndex, myPlayedChampionships.length - 1);
      return myPlayedChampionships[idx] || myPlayedChampionships[0];
    }
    if (currentChampionship && currentCamId) {
      return {
        id: currentCamId,
        nome: currentChampionship.nome,
        regione: currentChampionship.regione,
        categoria: currentChampionship.categoria,
        anno: annoId,
      } as ChampionshipItem;
    }
    if (currentCamId) {
      const found = campionati.find((c) => c.id === currentCamId);
      if (found) return found;
    }
    return null;
  }, [myPlayedChampionships, selectedPlayedIndex, currentChampionship, currentCamId, campionati, annoId]);

  const isPlayedChampionship = useMemo(() => {
    if (!activeChampionship) return false;
    return myPlayedChampionships.some((c) => c.id === activeChampionship.id);
  }, [myPlayedChampionships, activeChampionship]);

  const activeSerieConfig = useMemo(() => {
    if (!activeChampionship) return null;
    const key = getChampionshipSerieKey(activeChampionship);
    return SERIE_CONFIGS[key];
  }, [activeChampionship]);

  const activeCleanTitle = useMemo(() => {
    if (!activeChampionship) return '';
    return cleanChampionshipCardName(activeChampionship.nome, activeChampionship.categoria);
  }, [activeChampionship]);

  const handleProfileChampionshipDetected = (championshipId: number) => {
    onAutoSelectProfileChampionship(championshipId);
  };

  // Evita ripetizioni tra preferiti e cronologia:
  // Mostra nella cronologia solo gli atleti che NON sono già nei preferiti
  const filteredRecentAthletes = useMemo(() => {
    const favIds = new Set(favoriteAthletes.map((a) => a.id));
    return recentAthletes.filter((a) => !favIds.has(a.id));
  }, [recentAthletes, favoriteAthletes]);

  // Mostra nella cronologia solo i campionati che NON sono già nei preferiti e NON sono il campionato attivo in hero
  const filteredRecentChampionships = useMemo(() => {
    const favIds = new Set(favoriteChampIds);
    return recentChampionships.filter(
      (c) => !favIds.has(c.id) && (!activeChampionship || c.id !== activeChampionship.id)
    );
  }, [recentChampionships, favoriteChampIds, activeChampionship]);
  const formatCategoria = (cat?: string): string | null => {
    if (!cat) return null;
    const trimmed = cat.trim();
    const num = trimmed.replace(/\D/g, '');
    if (num) {
      return `${num}ª Cat.`;
    }
    return trimmed;
  };

  const formatTimestamp = (timestamp: number): string => {
    const diff = Date.now() - timestamp;
    const minutes = Math.floor(diff / 60000);
    if (minutes < 1) return 'Poco fa';
    if (minutes < 60) return `${minutes} min fa`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours} ore fa`;
    const days = Math.floor(hours / 24);
    if (days === 1) return 'Ieri';
    return `${days} gg fa`;
  };

  const handleOpenChampionship = (
    champId: number,
    champAnno = 41,
    targetTab: 'classifica' | 'calendario' = 'classifica'
  ) => {
    onSelectChampionship(champId, champAnno);
    onNavigateTab(targetTab);
  };

  // Su Android il toggle è disponibile anche nel browser, senza installazione.
  // Su iOS e sulle altre piattaforme resta visibile solo nella PWA installata.
  const canShowPushSection =
    pushStatusLoaded &&
    (!isPushDismissed || isPushCollapsing) &&
    (pushStatus.standalone || (canEnablePushInBrowser() && pushStatus.supported));

  // Campionati filtrati per la pagina regionale attiva (/regioni/:slug)
  const regionalPageChampionships = useMemo(() => {
    if (!activeRegionPage) return [];
    const target = activeRegionPage.toLowerCase();
    return campionati.filter((c) => (c.regione || '').toLowerCase() === target);
  }, [campionati, activeRegionPage]);

  const regionalPageSeo = useMemo(() => {
    if (!activeRegionPage) return null;
    return getRegionSeoMeta(activeRegionPage);
  }, [activeRegionPage]);

  return (
    <div className="home-container">
      {/* ───────────────────────────────────────────────────────────
          BARRA DI ACCESSO RAPIDO MOBILE-FIRST (Anti Pogo-Sticking):
          Ricerca immediata Atleta/Società + Selettore rapido Gironi e Regioni
         ─────────────────────────────────────────────────────────── */}
      <section className="home-quick-access-card" aria-label="Ricerca rapida e selezione regione">

      </section>

      {/* ───────────────────────────────────────────────────────────
          PAGINA DEDICATA REGIONE (/regioni/:slug) - SEO & Accesso Diretto Gironi
         ─────────────────────────────────────────────────────────── */}
      {activeRegionPage && regionalPageSeo && (
        <section className="home-section home-regional-landing" aria-labelledby="heading-region-seo">
          <div className="home-regional-landing-header">
            <div>
              <div className="home-regional-kicker">
                <i className="bi bi-geo-alt-fill me-1"></i>
                Comitato Regionale FITeT {activeRegionPage}
              </div>
              <h1 id="heading-region-seo" className="home-regional-h1">
                {regionalPageSeo.h1}
              </h1>
              <p className="home-regional-desc">
                {regionalPageSeo.description}
              </p>
            </div>
            <div className="home-regional-actions">
              <span className="home-section-count">
                {regionalPageChampionships.length}{' '}
                {regionalPageChampionships.length === 1 ? 'girone attivo' : 'gironi attivi'}
              </span>
              <button
                type="button"
                className="home-section-btn"
                onClick={() => onSelectRegionPage?.(null)}
              >
                <i className="bi bi-arrow-left me-1"></i>
                Tutte le regioni
              </button>
            </div>
          </div>

          {regionalPageChampionships.length > 0 ? (
            <div className="home-cards-grid home-cards-grid--compact">
              {regionalPageChampionships.map((champ) => {
                const isFav = isFavoriteChamp(champ.id);
                const serieKey = getChampionshipSerieKey(champ);
                const serieConfig = SERIE_CONFIGS[serieKey];
                const cleanTitle = cleanChampionshipCardName(champ.nome, champ.categoria);

                return (
                  <div
                    key={`reg-page-champ-${champ.id}`}
                    className="home-borderless-card"
                    onClick={() => handleOpenChampionship(champ.id, champ.anno || annoId, 'classifica')}
                  >
                    <div className="home-card-top">
                      <div className="home-card-badges">
                        <span className="home-soft-region">
                          <i className="bi bi-geo-alt"></i>
                          {champ.regione || activeRegionPage}
                        </span>
                      </div>

                      <button
                        type="button"
                        className="home-card-fav-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleChampFavorite(champ.id, champ);
                        }}
                        title={isFav ? 'Rimuovi dai preferiti' : 'Aggiungi ai preferiti'}
                      >
                        <i className={isFav ? 'bi bi-star-fill text-warning' : 'bi bi-star'}></i>
                      </button>
                    </div>

                    <div className="home-card-main">
                      <h2 className="home-card-title" title={champ.nome}>
                        {cleanTitle}
                      </h2>
                      {cleanTitle !== champ.nome && (
                        <p className="home-card-sub">{champ.nome}</p>
                      )}
                    </div>

                    <div className="home-card-actions">
                      <button
                        type="button"
                        className="home-action-btn btn-main"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleOpenChampionship(champ.id, champ.anno || annoId, 'classifica');
                        }}
                      >
                        <i className="bi bi-trophy"></i>
                        <span>Classifica</span>
                      </button>
                      <button
                        type="button"
                        className="home-action-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleOpenChampionship(champ.id, champ.anno || annoId, 'calendario');
                        }}
                      >
                        <i className="bi bi-calendar3"></i>
                        <span>Calendario</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="home-empty-simple">
              Caricamento gironi FITeT {activeRegionPage} in corso...
            </p>
          )}
        </section>
      )}

      {/* ───────────────────────────────────────────────────────────
          IL MIO PROFILO (Scheda personale o invito alla configurazione)
         ─────────────────────────────────────────────────────────── */}
      <MyProfileHero
        onOpenAtletaModal={onOpenAtletaModal}
        onChampionshipDetected={handleProfileChampionshipDetected}
        onProfileStatusChange={setProfileStatus}
      />

      {myNextTorneo && (
        <section
          className="home-hero home-hero-sub home-next-torneo-card"
          aria-label="Il mio prossimo torneo"
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '1rem',
          }}
        >
          <div className="home-hero-content w-100">
            <div className="home-hero-badge-row">
              <span
                className="home-hero-pill"
                style={{
                  color: 'var(--color-info-text)',
                  backgroundColor: 'var(--color-info-bg)',
                  border: '1px solid var(--color-info-border)',
                }}
              >
                <i className="bi bi-calendar-check"></i>
                <span>Iscritto</span>
              </span>
              {myNextTorneo.data && (
                <span className="home-hero-region">
                  <i className="bi bi-calendar3"></i>
                  {myNextTorneo.data}
                </span>
              )}
            </div>

            <h3 className="home-hero-title" title={myNextTorneo.torneoNome}>
              Torneo in programma
            </h3>
            <p></p>
            <p className="home-hero-subtitle">
              {myNextTorneo.luogo}
              {myNextTorneo.gare && myNextTorneo.gare.length > 0
                ? ` · ${myNextTorneo.gare.map((g) => g.garaNome).join(' · ')}`
                : ''}
            </p>
          </div>

          <div className="home-hero-actions">
            <button
              type="button"
              className="home-hero-btn home-hero-btn-secondary"
              onClick={() => onOpenUpcomingTorneo?.(myNextTorneo)}
              title="Apri le gare e gli iscritti del torneo"
            >
              <i className="bi bi-diagram-3-fill"></i>
              <span>Apri torneo</span>
            </button>
          </div>
        </section>
      )}

      {/* ───────────────────────────────────────────────────────────
          AVVISO GIOCATORE SENZA CAMPIONATO
         ─────────────────────────────────────────────────────────── */}
      {profileStatus.playerId && !profileStatus.loading && !profileStatus.hasChampionship && (
        <div className="home-player-warning-banner" role="alert">
          <div className="warning-banner-icon-box">
            <i className="bi bi-exclamation-triangle-fill"></i>
          </div>
          <div className="warning-banner-content">
            <div className="warning-banner-title">
              {profileStatus.athleteName ? (
                <span><strong>{profileStatus.athleteName}</strong>: nessun campionato trovato per il momento</span>
              ) : (
                <span>Nessun campionato trovato per il momento</span>
              )}
            </div>
            <p className="warning-banner-desc">
              L&apos;atleta non risulta iscritto ad alcun campionato attivo della stagione. Puoi selezionare comunque un campionato dal catalogo generale per consultarne le classifiche e calendario.
            </p>
          </div>
          <button
            type="button"
            className="warning-banner-btn"
            onClick={onOpenChampionshipModal}
            title="Sfoglia catalogo campionati"
          >
            <i className="bi bi-trophy me-1"></i> Sfoglia campionati
          </button>
        </div>
      )}

      {/* ───────────────────────────────────────────────────────────
          BANNER CONSULTAZIONE ATTIVA (se l'utente sta consultando un altro campionato)
         ─────────────────────────────────────────────────────────── */}
      {isConsulting && consultingChampionship && (
        <div className="home-consultation-banner" role="status">
          <div className="home-consultation-icon-box">
            <i className="bi bi-eye-fill"></i>
          </div>
          <div className="home-consultation-info">
            <div className="home-consultation-tag-row">
              <span className="home-consultation-tag">Stai consultando</span>
              <span className="home-consultation-tag-chip">Modalità Consultazione</span>
            </div>
            <h3 className="home-consultation-title" title={consultingChampionship.nome}>
              {cleanChampionshipCardName(consultingChampionship.nome, consultingChampionship.categoria)}
            </h3>
            <div className="home-consultation-sub">
              <i className="bi bi-geo-alt me-1"></i> {consultingChampionship.regione || 'Nazionale'}
              {consultingChampionship.categoria && ` • ${consultingChampionship.categoria}`}
            </div>
          </div>
          <div className="home-consultation-actions">
            <button
              type="button"
              className="home-consultation-btn home-consultation-btn-primary"
              onClick={() => {
                onSelectChampionship(consultingChampionship.id, annoId);
                onNavigateTab('classifica');
              }}
              title="Continua la consultazione di questo campionato"
            >
              <i className="bi bi-arrow-right-circle"></i>
              <span>Continua</span>
            </button>
            {(onCloseConsultation || onReturnToMyChampionship) && (
              <button
                type="button"
                className="home-consultation-btn home-consultation-btn-ghost"
                onClick={onCloseConsultation || onReturnToMyChampionship}
                title="Chiudi la consultazione"
              >
                <i className="bi bi-x-lg"></i>
                <span>Chiudi</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* ───────────────────────────────────────────────────────────
          HERO CAMPIONATO PERSONALE (I campionati effettivamente giocati)
         ─────────────────────────────────────────────────────────── */}
      <section className="home-hero" aria-label="Panoramica Campionato">
        {/* Selettore multi-campionato se l'atleta gioca in più gironi/serie */}
        {myPlayedChampionships.length > 1 && (
          <div className="home-played-selector-bar">
            <div className="home-played-selector-header">
              <i className="bi bi-person-lines-fill me-1"></i>
              <span>I tuoi campionati giocati ({myPlayedChampionships.length}):</span>
            </div>
            <div className="home-played-pills">
              {myPlayedChampionships.map((champ, idx) => (
                <button
                  key={champ.id}
                  type="button"
                  className={`home-played-pill ${idx === selectedPlayedIndex ? 'active' : ''}`}
                  onClick={() => setSelectedPlayedIndex(idx)}
                >
                  <i className="bi bi-trophy-fill me-1"></i>
                  <span>{champ.categoria || cleanChampionshipCardName(champ.nome)}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {activeChampionship ? (
          <>
            <div className="home-hero-content">
              <div className="home-hero-badge-row">
                <span
                  className="home-hero-pill"
                  style={{
                    color: isPlayedChampionship ? '#047857' : '#0284c7',
                    backgroundColor: isPlayedChampionship ? '#ecfdf5' : '#f0f9ff',
                  }}
                >
                  <span className="home-hero-pulse-dot"></span>
                  <i className={`bi ${isPlayedChampionship ? 'bi-shield-check' : 'bi-trophy'} me-1`}></i>
                  <span>{isPlayedChampionship ? 'Il tuo campionato' : 'In corso'}</span>
                </span>
                {activeSerieConfig && (
                  <span
                    className="home-hero-pill"
                    style={{
                      color: activeSerieConfig.accent,
                      backgroundColor: `${activeSerieConfig.accent}14`,
                    }}
                  >
                    <i className={`bi ${activeSerieConfig.icon}`}></i>
                    {activeChampionship.categoria || activeSerieConfig.title}
                  </span>
                )}
                <span className="home-hero-region">
                  <i className="bi bi-geo-alt"></i>
                  {activeChampionship.regione || 'Nazionale'}
                </span>
              </div>

              <h2 className="home-hero-title" title={activeChampionship.nome}>
                {activeCleanTitle}
              </h2>
              {activeCleanTitle !== activeChampionship.nome && (
                <p className="home-hero-subtitle">{activeChampionship.nome}</p>
              )}
            </div>

            <div className="home-hero-actions">
              <button
                type="button"
                className="home-hero-btn home-hero-btn-secondary"
                onClick={() =>
                  handleOpenChampionship(
                    activeChampionship.id,
                    activeChampionship.anno || annoId,
                    'classifica'
                  )
                }
                title="Visualizza Classifica"
              >
                <i className="bi bi-trophy"></i>
                <span>Classifica</span>
              </button>
              <button
                type="button"
                className="home-hero-btn home-hero-btn-secondary"
                onClick={() =>
                  handleOpenChampionship(
                    activeChampionship.id,
                    activeChampionship.anno || annoId,
                    'calendario'
                  )
                }
                title="Visualizza Calendario"
              >
                <i className="bi bi-calendar3"></i>
                <span>Calendario</span>
              </button>
              <button
                type="button"
                className="home-hero-btn home-hero-btn-secondary"
                onClick={onOpenChampionshipModal}
                title="Sfoglia e consulta altri campionati FITeT senza cambiare il tuo"
                style={{ minWidth: '185px' }}
              >
                <i className="bi bi-search"></i>
                <span>Consulta campionati</span>
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="home-hero-content">
              <div className="home-hero-badge-row">
                <span
                  className="home-hero-pill"
                  style={{
                    color: 'var(--color-primary-600, #01579b)',
                    backgroundColor: 'var(--color-primary-light, #eff6ff)',
                  }}
                >
                  <i className="bi bi-trophy"></i>
                  <span>Campionati FITeT </span>
                </span>
              </div>
              <h2 className="home-hero-title">Esplora i Campionati</h2>
              <p className="home-hero-subtitle">
                Scegli un campionato per consultare classifiche, calendari, referti e statistiche.
              </p>
            </div>

            <div className="home-hero-actions">
              <button
                type="button"
                className="home-hero-btn home-hero-btn-primary"
                onClick={onOpenChampionshipModal}
                title="Sfoglia campionati"
              >
                <i className="bi bi-grid-fill"></i>
                <span>Campionati</span>
              </button>
              <button
                type="button"
                className="home-hero-btn home-hero-btn-secondary"
                onClick={() => setIsSearchAtletaModalOpen(true)}
                title="Cerca atleti e giocatori"
              >
                <i className="bi bi-search"></i>
                <span>Cerca Giocatori</span>
              </button>
            </div>
          </>
        )}
      </section>
      {nextMatchDay && (
        <section
          className="home-hero home-hero-sub home-next-match-card"
          aria-label="Prossima giornata di gara"
        >
          <div className="home-next-match-header">
            <h3 className="home-next-match-heading">
              {nextMatchDay.matches.length > 1 ? 'Prossimi incontri' : 'Prossimo incontro'}
            </h3>
            <span className="home-next-match-date">
              <i className="bi bi-calendar3"></i>
              {nextMatchDay.dateLabel}
            </span>
          </div>

          <ul className="home-next-match-list">
            {nextMatchDay.matches.map(({ match, giornata, fase }) => (
              <li key={`${fase}-${giornata}-${match.id}`} className="home-next-match-row">
                <div className="home-next-match-meta">
                  <span className="home-next-match-time">{match.ora || '--:--'}</span>
                  <span className="home-next-match-round">
                    {giornata}ª {fase === 'andata' ? 'andata' : 'ritorno'}
                  </span>
                </div>

                {[match.squadraCasa, match.squadraOspite].map((team, idx) => (
                  <React.Fragment key={idx}>
                    {idx === 1 && <span className="home-next-match-vs">VS</span>}
                    <button
                      type="button"
                      className={`home-next-match-team ${idx === 0 ? 'is-casa' : 'is-ospite'}${
                        myTeamNameNorm && team.trim().toLowerCase() === myTeamNameNorm ? ' is-my-team' : ''
                      }`}
                      onClick={() => onSelectTeam?.(team)}
                      title={`Scheda ${team}`}
                    >
                      <TeamLogo teamName={team} size={28} />
                      <span className="home-next-match-team-name">{team}</span>
                    </button>
                  </React.Fragment>
                ))}

                <button
                  type="button"
                  className="home-section-btn home-next-match-preview"
                  onClick={() => setSelectedNextMatchPreview(match)}
                  title="Apri anteprima incontro e probabili formazioni"
                  aria-label={`Anteprima ${match.squadraCasa} - ${match.squadraOspite}`}
                >
                  <i className="bi bi-stars"></i>
                  <span>Anteprima</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {onOpenMySociety && (
        <section
          className="home-hero home-hero-sub"
          aria-label="La mia società"
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '1rem',
          }}
        >
          <div
            className="home-hero-content w-100"
            style={{ display: 'flex', alignItems: 'center', gap: '0.9rem', minWidth: 0 }}
          >
            <TeamLogo
              teamName={mySocietyInfo?.nome || 'La mia società'}
              logoUrl={mySocietyInfo?.logoUrl}
              size={46}
              className="societa-home-hero-logo"
              style={{
                borderRadius: 10,
                background: '#ffffff',
                padding: 3,
                border: '1px solid rgba(148, 163, 184, 0.35)',
                flexShrink: 0,
              }}
            />
            <div style={{ minWidth: 0 }}>
              <div className="my-profile-empty-eyebrow">La tua società</div>
              <h3 className="home-hero-title" style={{ margin: 0 }}>
                {mySocietyInfo?.nome || 'La mia società'}
              </h3>
              <p className="home-hero-subtitle" style={{ margin: 0 }}>
                Squadre, punti, atleti e storico
              </p>
            </div>
          </div>

          <div className="home-hero-actions">
            <button
              type="button"
              className="home-hero-btn home-hero-btn-secondary"
              onClick={onOpenMySociety}
              style={{ minWidth: '128px', justifyContent: 'center' }}
              title="Apri la scheda della tua società"
            >
              <i className="bi bi-buildings"></i>
              <span>Apri</span>
            </button>
          </div>
        </section>
      )}
      {sortedHomeClassifica.length > 0 && (
        <div className="ranking-card-block primary-official home-official-standings">
          <div className="ranking-section-header official-header">
            <div className="official-title-group">
              <span className="official-crown">
                <i className="bi bi-trophy-fill text-warning"></i>
              </span>
              <div>
                <div className="official-main-title">Classifica Ufficiale</div>
              </div>
            </div>
            <div className="official-badge-group">
              <span className="section-badge">{sortedHomeClassifica.length} squadre</span>
            </div>
          </div>

          <div className="grid-table-container">
            <div className="grid-table classifica-ufficiale-grid">
              <div className="grid-header-row">
                <div
                  className="grid-th text-center"
                  onClick={() => handleHomeStandingsSort('pos')}
                  title="Ordina per Posizione"
                >
                  Pos {renderHomeSortIndicator('pos')}
                </div>
                <div
                  className="grid-th text-left"
                  style={{ paddingLeft: '8px' }}
                  onClick={() => handleHomeStandingsSort('nome')}
                  title="Ordina per Squadra"
                >
                  Squadra {renderHomeSortIndicator('nome')}
                </div>
                <div
                  className="grid-th text-center"
                  title="Incontri disputati"
                  onClick={() => handleHomeStandingsSort('g')}
                >
                  G {renderHomeSortIndicator('g')}
                </div>
                <div
                  className="grid-th text-center"
                  title="Punti Classifica Ufficiali"
                  onClick={() => handleHomeStandingsSort('punti')}
                >
                  Punti {renderHomeSortIndicator('punti')}
                </div>
              </div>

              {sortedHomeClassifica.map((sq) => {
                const isMyTeam = Boolean(
                  myTeamNameNorm && sq.nome.trim().toLowerCase() === myTeamNameNorm
                );
                return (
                  <div
                    key={sq.squadraId}
                    className={`grid-data-row${isMyTeam ? ' is-my-team' : ''}`}
                    style={{ cursor: onSelectTeam ? 'pointer' : 'default' }}
                    onClick={() => onSelectTeam?.(sq.nome, sq.squadraId)}
                    title={`Visualizza scheda squadra ${sq.nome}`}
                  >
                    <div className="grid-cell text-center">
                      {renderHomePosBadge(sq.posizione)}
                    </div>
                    <div className="grid-cell text-left" style={{ paddingLeft: '8px', overflow: 'hidden' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', overflow: 'hidden', width: '100%', minWidth: 0 }}>
                        <div className="standings-team-photo-wrapper">
                          <TeamLogo
                            teamName={sq.nome}
                            logoUrl={sq.logoUrl}
                            className="standings-team-logo"
                          />
                        </div>
                        <div style={{ flex: 1, minWidth: 0, overflow: 'hidden' }}>
                          <MarqueeText
                            text={sq.nome}
                            style={{
                              fontWeight: isMyTeam ? '700' : '600',
                              color: isMyTeam ? 'var(--color-primary-600)' : 'var(--text-dark)',
                            }}
                          />
                        </div>
                      </div>
                    </div>
                    <div className="grid-cell text-center" style={{ color: 'var(--text-muted)', fontWeight: '600' }}>
                      {sq.incontriDisputati}
                    </div>
                    <div className="grid-cell text-center">
                      <span className="badge-points-official">
                        {sq.punti} pt
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="official-card-footer" />
        </div>
      )}

      {/* ───────────────────────────────────────────────────────────
          SEZIONE 1: CAMPIONATI PREFERITI (mostrata solo se presenti)
         ─────────────────────────────────────────────────────────── */}
      {resolvedFavoriteChampionships.length > 0 && (
        <section className="home-section" aria-labelledby="heading-fav-championships">
          <div className="home-section-header">
            <div className="home-section-title-wrap">
              <h3 id="heading-fav-championships" className="home-section-title">
                Campionati Preferiti
                <span className="home-section-count">
                  {champCount} {champCount === 1 ? 'salvato' : 'salvati'}
                </span>
              </h3>
            </div>

            <button
              type="button"
              className="home-section-btn"
              onClick={onOpenChampionshipModal}
              title="Aggiungi altri campionati"
            >
              <i className="bi bi-plus-lg"></i>
              <span>Sfoglia Campionati</span>
            </button>
          </div>

          <div className="home-cards-grid home-cards-grid--compact">
            {resolvedFavoriteChampionships.map((champ) => {
              const serieKey = getChampionshipSerieKey(champ);
              const serieConfig = SERIE_CONFIGS[serieKey];
              const isActive = currentCamId === champ.id;
              const cleanTitle = cleanChampionshipCardName(champ.nome, champ.categoria);

              return (
                <div
                  key={`fav-champ-${champ.id}`}
                  className={`home-borderless-card ${isActive ? 'is-active-champ' : ''}`}
                >
                  <div className="home-card-top">
                    <div className="home-card-badges">
                      <span className="home-soft-region">
                        <i className="bi bi-geo-alt"></i>
                        {champ.regione || 'Nazionale'}
                      </span>
                    </div>

                    <button
                      type="button"
                      className="home-card-fav-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        removeChampFavorite(champ.id);
                      }}
                      title="Rimuovi dai preferiti"
                      aria-label="Rimuovi campionato dai preferiti"
                    >
                      <i className="bi bi-star-fill text-warning"></i>
                    </button>
                  </div>

                  <div
                    className="home-card-main"
                    onClick={() => handleOpenChampionship(champ.id, champ.anno || 41, 'classifica')}
                  >
                    <h4 className="home-card-title" title={champ.nome}>
                      {champ.nome}
                    </h4>
                    {cleanTitle !== champ.nome && (
                      <p className="home-card-sub">{champ.nome}</p>
                    )}
                  </div>

                  <div className="home-card-actions">
                    <button
                      type="button"
                      className="home-action-btn btn-main"
                      onClick={() => handleOpenChampionship(champ.id, champ.anno || 41, 'classifica')}
                    >
                      <i className="bi bi-trophy"></i>
                      <span>Classifica</span>
                    </button>
                    <button
                      type="button"
                      className="home-action-btn"
                      onClick={() => handleOpenChampionship(champ.id, champ.anno || 41, 'calendario')}
                    >
                      <i className="bi bi-calendar3"></i>
                      <span>Calendario</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <section
        className="home-hero home-hero-sub"
        aria-label="Archivio e Strumenti"
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '1rem',
        }}
      >
        <div className="home-hero-content w-100">
          <div className="my-profile-empty-eyebrow">
            Consulta storico e compara atleti

          </div>
          <h3 className="home-hero-title" style={{ margin: 0 }}>
            Archivio e comparatore
          </h3>
        </div>

        <div className="home-hero-actions">
          <button
            type="button"
            className="home-hero-btn home-hero-btn-secondary"
            onClick={handleOpenH2hPicker}
            title="Confronta due atleti"
          >
            <i className="bi bi-arrow-left-right"></i>
            <span>Testa a Testa</span>
          </button>
        </div>
      </section>
      {!pushStatus.standalone && (
        <section
          className="home-hero home-hero-sub"
          aria-label="Versione app"
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '1rem',
          }}
        >
          <div className="home-hero-content w-100">
            <div className="my-profile-empty-eyebrow">
              Aggiungi in home per un accesso rapido
            </div>
            <h3 className="home-hero-title" style={{ margin: 0 }}>
              Versione senza installazione
            </h3>
            <p className="home-hero-subtitle">
              {isAndroid() ? (
                pushStatus.supported ? (
                  <>
                    Aggiungi l&apos;app alla schermata Home per un accesso
                    rapido. Le notifiche push sono già disponibili qui sotto.
                  </>
                ) : (
                  <>
                    Aggiungi l&apos;app alla schermata Home per un accesso
                    rapido.
                  </>
                )
              ) : isDesktop() ? (
                canEnablePushInBrowser() && pushStatus.supported ? (
                  <>
                    Installa l&apos;app sul tuo computer per un accesso rapido.
                    Le notifiche push sono già disponibili qui sotto.
                  </>
                ) : (
                  <>
                    Installa l&apos;app sul tuo computer per un accesso rapido.
                  </>
                )
              ) : (
                <>
                  Aggiungendo l&apos;app alla schermata Home potrai anche
                  attivare le notifiche push e ricevere gli avvisi su nuovi match
                  del tuo campionato, classifiche e tornei FITeT.
                </>
              )}
            </p>
          </div>

          <div className="home-hero-actions">
            <button
              type="button"
              className="home-hero-btn home-hero-btn-secondary"
              onClick={onOpenInstallAppModal}
              title="Scarica la versione app del portale"
            >
              <i className="bi bi-download"></i>
              <span>Scarica App</span>
            </button>
          </div>
        </section>
      )}

      {canShowPushSection && (
        <section
          className={`home-hero home-hero-sub home-push-section${isPushCollapsing ? ' is-collapsing' : ''}`}
          aria-label="Notifiche push"
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '1rem',
          }}
        >
          <div className="home-hero-content w-100">
            <div className="my-profile-empty-eyebrow">
              Resta sempre aggiornato
            </div>
            <h3 className="home-hero-title" style={{ margin: 0 }}>
              Notifiche push
            </h3>
            <p className="home-hero-subtitle">
              Ricevi un avviso quando ci sono nuovi match o cambi di classifica del tuo campionato, nuove classifiche FITeT e nuovi tornei.
            </p>

            {!pushStatus.supported && (
              <p className="home-push-feedback is-error">
                Il tuo dispositivo o browser non supporta le notifiche push.
              </p>
            )}

            {pushStatus.supported && pushStatus.permission === 'denied' && (
              <p className="home-push-feedback is-error">
                Notifiche bloccate. Abilitale dalle impostazioni del dispositivo.
              </p>
            )}

            {pushFeedback && (
              <p
                className={`home-push-feedback is-${pushFeedback.type}`}
                role="status"
              >
                {pushFeedback.text}
              </p>
            )}
          </div>

          <div className="home-hero-actions">
            <button
              type="button"
              className={`home-hero-btn home-push-btn ${pushStatus.subscribed ? 'is-active' : 'home-hero-btn-primary'
                }`}
              onClick={handleTogglePush}
              disabled={
                !pushStatus.supported ||
                isPushLoading ||
                pushStatus.permission === 'denied'
              }
              aria-pressed={pushStatus.subscribed}
              title={
                pushStatus.subscribed
                  ? 'Disattiva le notifiche push'
                  : 'Attiva le notifiche push'
              }
            >
              <i
                className={
                  pushStatus.subscribed ? 'bi bi-bell-fill' : 'bi bi-bell'
                }
              ></i>
              <span>
                {isPushLoading
                  ? 'Attendere...'
                  : pushStatus.subscribed
                    ? 'Notifiche attive'
                    : pushStatus.supported
                      ? 'Attiva notifiche'
                      : 'Notifiche non disponibili'}
              </span>
            </button>
          </div>
        </section>
      )}


      {/* ───────────────────────────────────────────────────────────
          SEZIONE 2: ATLETI PREFERITI
         ─────────────────────────────────────────────────────────── */}
      <section className="home-section" aria-labelledby="heading-fav-athletes">
        <div className="home-section-header">
          <div className="home-section-title-wrap">
            <h3 id="heading-fav-athletes" className="home-section-title">
              Atleti Preferiti
              {athletesCount > 0 && (
                <span className="home-section-count">
                  {athletesCount} {athletesCount === 1 ? 'salvato' : 'salvati'}
                </span>
              )}
            </h3>
          </div>

          <button
            type="button"
            className="home-section-btn home-section-btn--icon"
            onClick={() => setIsSearchAtletaModalOpen(true)}
            title="Cerca giocatori"
            aria-label="Cerca giocatori"
            style={{ minWidth: '43px' }}
          >
            <i className="bi bi-search"></i>
          </button>
        </div>

        {favoriteAthletes.length > 0 ? (
          <div className="home-cards-grid home-cards-grid--compact home-cards-grid--athletes">
            {favoriteAthletes.map((athlete: FavoriteAthlete) => (
              <div
                key={`fav-athlete-${athlete.id}`}
                className="home-borderless-card home-athlete-card"
                onClick={() => onOpenAtletaModal(athlete.id, athlete.name)}
              >
                <div className="home-athlete-top">
                  <div className="title-wrapper">
                    <div className="home-athlete-profile">
                      <div className="home-athlete-avatar-wrap">
                        <AthleteAvatar
                          atletaId={athlete.id}
                          nome={athlete.name}
                          size={46}
                        />
                      </div>
                      <div className="home-athlete-info">
                        <MarqueeText
                          text={athlete.name}
                          className="home-card-title"
                        />
                        {athlete.squadra ? (
                          <div className="home-athlete-team" title={athlete.squadra}>
                            <span>{athlete.squadra}</span>
                          </div>
                        ) : (
                          <div className="home-athlete-team">
                            <i className="bi bi-person"></i>
                            <span>Tessera #{athlete.id}</span>
                          </div>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      className="home-card-fav-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        removeAthleteFavorite(athlete.id);
                      }}
                      title="Rimuovi atleta dai preferiti"
                      aria-label="Rimuovi atleta dai preferiti"
                    >
                      <i className="bi bi-star-fill text-warning"></i>
                    </button>
                  </div>
                </div>

                <div className="home-athlete-stats-row">
                  <div className="home-athlete-stat">
                    <span className="home-athlete-stat-label">Ranking</span>
                    <span className="home-athlete-stat-val rank">
                      {athlete.ranking ? `#${athlete.ranking}` : '—'}
                    </span>
                  </div>
                  <div className="home-athlete-stat">
                    <span className="home-athlete-stat-label">Punti</span>
                    <span className="home-athlete-stat-val points">
                      {athlete.punti !== undefined && athlete.punti !== null
                        ? athlete.punti.toLocaleString('it-IT')
                        : '—'}
                    </span>
                  </div>
                  <div className="home-athlete-stat">
                    <span className="home-athlete-stat-label">Categoria</span>
                    <span className="home-athlete-stat-val">
                      {formatCategoria(athlete.categoria) || '—'}
                    </span>
                  </div>
                </div>

                <div className="home-card-footer-link">
                  <span>Apri Scheda Atleta</span>
                  <i className="bi bi-arrow-right"></i>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="home-empty-simple">Nessun atleta preferito</p>
        )}
      </section>

      {/* ───────────────────────────────────────────────────────────
          SEZIONE 3: CRONOLOGIA ATLETI VISITATI (mostrata solo se presenti)
         ─────────────────────────────────────────────────────────── */}
      {filteredRecentAthletes.length > 0 && (
        <section className="home-section" aria-labelledby="heading-recent-athletes">
          <div className="home-section-header">
            <div className="home-section-title-wrap">
              <h3 id="heading-recent-athletes" className="home-section-title">
                Cronologia Atleti Visitati
                <span className="home-section-count">
                  {filteredRecentAthletes.length} {filteredRecentAthletes.length === 1 ? 'atleta' : 'atleti'}
                </span>
              </h3>
            </div>

            <button
              type="button"
              className="home-section-btn text-muted"
              onClick={clearAthletes}
              title="Svuota cronologia atleti"
            >
              <i className="bi bi-trash3"></i>

            </button>
          </div>

          <div className="home-cards-grid home-cards-grid--compact home-cards-grid--athletes">
            {filteredRecentAthletes.map((item) => {
              const isFav = isFavoriteAthlete(item.id);

              return (
                <div
                  key={`recent-athlete-${item.id}`}
                  className="home-borderless-card home-athlete-card"
                  onClick={() => onOpenAtletaModal(item.id, item.name)}
                >
                  <div className="home-athlete-top">
                    <div className="title-wrapper">
                      <div className="home-athlete-profile">
                        <div className="home-athlete-avatar-wrap">
                          <AthleteAvatar
                            atletaId={item.id}
                            nome={item.name}
                            size={42}
                          />
                        </div>
                        <div className="home-athlete-info">
                          <MarqueeText
                            text={item.name}
                            className="home-card-title"
                          />
                          <div className="home-athlete-team">
                            {item.squadra ? (
                              <span title={item.squadra}>{item.squadra}</span>
                            ) : (
                              <span>Tessera #{item.id}</span>
                            )}
                          </div>
                        </div>
                      </div>
                      <div className="home-athlete-stats-row">
                        <div className="home-athlete-stat">
                          <span className="home-athlete-stat-label">Ranking</span>
                          <span className="home-athlete-stat-val rank">
                            {item.ranking ? `#${item.ranking}` : '—'}
                          </span>
                        </div>
                        <div className="home-athlete-stat">
                          <span className="home-athlete-stat-label">Punti</span>
                          <span className="home-athlete-stat-val points">
                            {item.punti !== undefined && item.punti !== null
                              ? item.punti.toLocaleString('it-IT')
                              : '—'}
                          </span>
                        </div>
                        <div className="home-athlete-stat">
                          <span className="home-athlete-stat-label">Categoria</span>
                          <span className="home-athlete-stat-val">
                            {formatCategoria(item.categoria) || '—'}
                          </span>
                        </div>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <button
                          type="button"
                          className="home-card-fav-btn"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleAthleteFavorite({
                              id: item.id,
                              name: item.name,
                              squadra: item.squadra,
                            });
                          }}
                          title={isFav ? 'Rimuovi dai preferiti' : 'Aggiungi ai preferiti'}
                          aria-label="Salva come preferito"
                        >
                          <i className={isFav ? 'bi bi-star-fill text-warning' : 'bi bi-star'}></i>
                        </button>
                        <button
                          type="button"
                          className="home-card-fav-btn"
                          onClick={(e) => {
                            e.stopPropagation();
                            removeAthlete(item.id);
                          }}
                          title="Rimuovi da cronologia"
                          aria-label="Rimuovi da cronologia"
                          style={{ fontSize: '13px' }}
                        >
                          <i className="bi bi-x-lg"></i>
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="home-card-footer-link" style={{ justifyContent: 'space-between' }}>
                    <small className="text-muted" style={{ fontSize: '11px' }}>
                      <i className="bi bi-clock me-1"></i>
                      {formatTimestamp(item.timestamp)}
                    </small>
                    <span>Apri Scheda →</span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* ───────────────────────────────────────────────────────────
          SEZIONE 4: CRONOLOGIA CAMPIONATI VISITATI (mostrata solo se presenti)
         ─────────────────────────────────────────────────────────── */}
      {filteredRecentChampionships.length > 0 && (
        <section className="home-section" aria-labelledby="heading-recent-championships">
          <div className="home-section-header">
            <div className="home-section-title-wrap">
              <h3 id="heading-recent-championships" className="home-section-title">
                Cronologia Campionati Visitati
                <span className="home-section-count">
                  {filteredRecentChampionships.length} {filteredRecentChampionships.length === 1 ? 'campionato' : 'campionati'}
                </span>
              </h3>
            </div>

            <button
              type="button"
              className="home-section-btn text-muted"
              onClick={clearChampionships}
              title="Svuota cronologia campionati"
            >
              <i className="bi bi-trash3"></i>
              <span>Svuota</span>
            </button>
          </div>

          <div className="home-cards-grid home-cards-grid--compact">
            {filteredRecentChampionships.map((item) => {
              const isFav = isFavoriteChamp(item.id);
              const serieKey = getChampionshipSerieKey(item);
              const serieConfig = SERIE_CONFIGS[serieKey];
              const cleanTitle = cleanChampionshipCardName(item.nome, item.categoria);

              return (
                <div
                  key={`recent-champ-${item.id}`}
                  className="home-borderless-card"
                  onClick={() => handleOpenChampionship(item.id, item.anno || 41, 'classifica')}
                >
                  <div className="home-card-top">
                    <div className="home-card-badges">
                      <span className="home-soft-region">
                        <i className="bi bi-geo-alt"></i>
                        {item.regione || 'Nazionale'}
                      </span>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <button
                        type="button"
                        className="home-card-fav-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleChampFavorite(item.id, item);
                        }}
                        title={isFav ? 'Rimuovi dai preferiti' : 'Aggiungi ai preferiti'}
                        aria-label="Salva campionato come preferito"
                      >
                        <i className={isFav ? 'bi bi-star-fill text-warning' : 'bi bi-star'}></i>
                      </button>
                      <button
                        type="button"
                        className="home-card-fav-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          removeChampionship(item.id);
                        }}
                        title="Rimuovi da cronologia"
                        aria-label="Rimuovi da cronologia"
                        style={{ fontSize: '13px' }}
                      >
                        <i className="bi bi-x-lg"></i>
                      </button>
                    </div>
                  </div>

                  <div className="home-card-main">
                    <h4 className="home-card-title" title={item.nome}>
                      {cleanTitle}
                    </h4>
                    {cleanTitle !== item.nome && (
                      <p className="home-card-sub">{item.nome}</p>
                    )}
                  </div>

                  <div className="home-card-actions">
                    <button
                      type="button"
                      className="home-action-btn btn-main"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleOpenChampionship(item.id, item.anno || 41, 'classifica');
                      }}
                    >
                      <i className="bi bi-trophy"></i>
                      <span>Classifica</span>
                    </button>
                    <button
                      type="button"
                      className="home-action-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleOpenChampionship(item.id, item.anno || 41, 'calendario');
                      }}
                    >
                      <i className="bi bi-calendar3"></i>
                      <span>Calendario</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}
      {/* ====================================================================
          SEZIONE 5: VIDEO IN CODA
         ==================================================================== */}
      {homeVideos.length > 0 && (
        <section className="home-section" aria-labelledby="heading-home-videos">
          <div className="home-section-header">
            <div className="home-section-title-wrap">
              <h3 id="heading-home-videos" className="home-section-title">
                Video rilevanti
                <span className="home-section-count">
                  {filteredHomeVideos.length}
                </span>
              </h3>
            </div>

            <div className={`search-expandable-box ${(isVideoSearchOpen || videoSearchQuery) ? 'is-open' : ''}`}>
              <button
                type="button"
                className={`home-section-btn home-section-btn--icon ${(isVideoSearchOpen || videoSearchQuery) ? 'active' : ''}`}
                onClick={() => {
                  if (isVideoSearchOpen && !videoSearchQuery) {
                    setIsVideoSearchOpen(false);
                  } else {
                    setIsVideoSearchOpen(true);
                    setTimeout(() => videoSearchInputRef.current?.focus(), 50);
                  }
                }}
                title={isVideoSearchOpen || videoSearchQuery ? 'Chiudi ricerca' : 'Cerca tra i video'}
                aria-label="Cerca tra i video"
                style={{ minWidth: '43px' }}
              >
                <i className="bi bi-search"></i>
              </button>
              <div className="search-expandable-content">
                <input
                  ref={videoSearchInputRef}
                  type="text"
                  className="search-expandable-input"
                  placeholder="Cerca squadra, serie..."
                  value={videoSearchQuery}
                  onChange={(e) => setVideoSearchQuery(e.target.value)}
                />
                {videoSearchQuery && (
                  <button
                    type="button"
                    className="search-expandable-clear"
                    onClick={() => {
                      setVideoSearchQuery('');
                      videoSearchInputRef.current?.focus();
                    }}
                    title="Cancella ricerca"
                  >
                    <i className="bi bi-x-lg"></i>
                  </button>
                )}
              </div>
            </div>
          </div>

          {filteredHomeVideos.length > 0 ? (
            <div>
              {(['serie_a', 'serie_b', 'serie_c', 'serie_d', 'altri'] as SerieGroupKey[]).map((groupKey) => {
                const list = groupedHomeVideos[groupKey];
                if (!list || list.length === 0) return null;
                const serieConfig = SERIE_CONFIGS[groupKey];

                const isGroupExpanded = Boolean(expandedVideoGroups[groupKey]) || videoSearchQuery.trim().length > 0;
                const INITIAL_VIDEOS_LIMIT = 4;
                const visibleVideos = isGroupExpanded ? list : list.slice(0, INITIAL_VIDEOS_LIMIT);
                const hiddenVideosCount = Math.max(0, list.length - visibleVideos.length);

                return (
                  <div key={groupKey} className="championship-group-section">
                    <div className="home-section-title-wrap" style={{ marginBottom: '10px' }}>
                      <h4 className="home-section-title">
                        <span
                          className="home-soft-pill"
                          style={{
                            backgroundColor: `${serieConfig.accent}16`,

                          }}
                        >
                          <i className={`bi ${serieConfig.icon}`}></i>
                          {serieConfig.title}
                        </span>
                        <span className="home-section-count">
                          {list.length}
                        </span>
                      </h4>
                    </div>

                    <div className="home-cards-grid">
                      {visibleVideos.map((video) => {
                        const hasTeams = Boolean(video.teamHome && video.teamAway);
                        const mainTitle = hasTeams ? `${video.teamHome} - ${video.teamAway}` : video.title;

                        return (
                          <div
                            key={video.videoId}
                            className="home-borderless-card home-video-card clickable"
                            onClick={() => setSelectedHomeVideo(video)}
                          >
                            <div className="home-video-card-row">
                              <div className="home-video-thumb-box">
                                <LazyYouTubeThumb
                                  videoId={video.videoId}
                                  alt=""
                                  className="home-video-thumb-img"
                                />
                                <span className="home-video-thumb-overlay">
                                  <i className="bi bi-play-fill"></i>
                                </span>
                              </div>

                              <div className="home-video-card-body">
                                <span>
                                  {video.matchDay ? (
                                    <span className="home-soft-region">
                                      {video.matchDay}ª Giornata
                                    </span>
                                  ) : (
                                    <span className="home-soft-region">
                                      {video.channelName}
                                    </span>
                                  )}
                                </span>
                                <h4 className="home-card-title home-video-card-title" title={video.title}>
                                  {mainTitle}
                                </h4>
                                {video.matchDay && video.channelName && (
                                  <p className="home-card-sub home-video-card-sub">
                                    {video.channelName}
                                  </p>
                                )}
                                {video.publishedAt && (
                                  <span className="home-soft-region date">{cleanItaDate(video.publishedAt)}</span>
                                )}
                              </div>
                            </div>
                            <div className="home-card-badges">
                              <span
                                className="home-soft-pill serie"
                                style={{
                                  backgroundColor: `${serieConfig.accent}16`,

                                }}
                              >
                                <i className={`bi ${serieConfig.icon}`}></i>
                                {video.league || serieConfig.title}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                    {hiddenVideosCount > 0 && (
                      <div style={{ display: 'flex', justifyContent: 'center', marginTop: '12px' }}>
                        <button
                          type="button"
                          className="home-section-btn"
                          onClick={() =>
                            setExpandedVideoGroups((prev) => ({ ...prev, [groupKey]: true }))
                          }
                        >
                          <span>Mostra altri {hiddenVideosCount} video</span>
                          <i className="bi bi-chevron-down" aria-hidden="true"></i>
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="home-empty-simple">
              Nessun video trovato per &quot;{videoSearchQuery}&quot;
            </p>
          )}
        </section>
      )}

      {/* Modali Lazy Loaded */}
      <Suspense fallback={null}>
        {/* Modale Video */}
        {selectedHomeVideo && (
          <MatchVideoModal
            isOpen={Boolean(selectedHomeVideo)}
            onClose={() => setSelectedHomeVideo(null)}
            videos={[selectedHomeVideo]}
            initialVideoId={selectedHomeVideo.videoId}
            squadraCasa={selectedHomeVideo.teamHome || undefined}
            squadraOspite={selectedHomeVideo.teamAway || undefined}
            giornata={selectedHomeVideo.matchDay || undefined}
          />
        )}

        {/* Modale Ricerca Atleta */}
        {isSearchAtletaModalOpen && (
          <SearchAtletaModal
            isOpen={isSearchAtletaModalOpen}
            onClose={() => setIsSearchAtletaModalOpen(false)}
            onSelectAthlete={(id, name) => {
              setIsSearchAtletaModalOpen(false);
              onOpenAtletaModal(id, name);
            }}
          />
        )}

        {/* Modale selezione due atleti per il Testa a Testa */}
        {isH2hPickerOpen && (
          <HeadToHeadPickerModal
            isOpen={isH2hPickerOpen}
            onClose={() => setIsH2hPickerOpen(false)}
            onCompare={(player1, player2) => {
              setIsH2hPickerOpen(false);
              setH2hPlayers({ player1, player2 });
            }}
          />
        )}

        {/* Storico Testa a Testa tra i due atleti selezionati */}
        {h2hPlayers && (
          <HeadToHeadModal
            isOpen={true}
            atleta1Id={h2hPlayers.player1.id}
            atleta1Nome={h2hPlayers.player1.name}
            atleta2Id={h2hPlayers.player2.id}
            atleta2Nome={h2hPlayers.player2.name}
            onClose={() => setH2hPlayers(null)}
            onSelectAthlete={onOpenAtletaModal}
            onNewSearch={() => {
              setH2hPlayers(null);
              setIsH2hPickerOpen(true);
            }}
          />
        )}

        {/* Anteprima Prossimo Incontro */}
        {selectedNextMatchPreview && (
          <TeamMatchPreviewModal
            isOpen={Boolean(selectedNextMatchPreview)}
            match={selectedNextMatchPreview}
            camId={currentCamId ?? undefined}
            annoId={annoId}
            championshipName={activeChampionship?.nome}
            calendario={dashboardData?.calendario || []}
            classifica={dashboardData?.classifica || []}
            onClose={() => setSelectedNextMatchPreview(null)}
            onOpenSquadraModal={(teamName) => onSelectTeam?.(teamName)}
            onOpenAtletaModal={onOpenAtletaModal}
          />
        )}
      </Suspense>
    </div>
  );
};
