import React, { useState, useEffect, useRef, useMemo, useCallback, lazy, Suspense } from 'react';
import { flushSync } from 'react-dom';
import { DashboardData, ChampionshipItem, SocietaInfo, UpcomingTorneoRegistration } from './types/fitet';
import { fetchDashboard, fetchCampionati, detectMySociety, type SocietaLookupContext } from './services/api';
import { Header, MainViewType, ChampionshipTabType, TorneiPortalView } from './components/Header';
import { useSlideDirection } from './utils/useSlideDirection';
import { HomeTab } from './components/HomeTab';
import { BottomBar } from './components/BottomBar';
import { PingPongLoader } from './components/PingPongLoader';
import { CoffeeNudge } from './components/CoffeeNudge';

const MemoHomeTab = React.memo(HomeTab);

// Lazy loaded tabs
const ClassificaTab = React.memo(lazy(() => import('./components/ClassificaTab').then((m) => ({ default: m.ClassificaTab }))));
const CalendarioTab = React.memo(lazy(() => import('./components/CalendarioTab').then((m) => ({ default: m.CalendarioTab }))));
const StatisticheTab = React.memo(lazy(() => import('./components/StatisticheTab').then((m) => ({ default: m.StatisticheTab }))));
const ClassificheRankingTab = React.memo(lazy(() => import('./components/ClassificheRankingTab').then((m) => ({ default: m.ClassificheRankingTab }))));
const TorneiTab = React.memo(lazy(() => import('./components/TorneiTab').then((m) => ({ default: m.TorneiTab }))));

// Lazy loaded modals
const AtletaModal = lazy(() => import('./components/AtletaModal').then((m) => ({ default: m.AtletaModal })));
const ChampionshipModal = lazy(() => import('./components/ChampionshipModal').then((m) => ({ default: m.ChampionshipModal })));
const RegioniModal = lazy(() => import('./components/RegioniModal').then((m) => ({ default: m.RegioniModal })));
const EloCalculatorModal = lazy(() => import('./components/EloCalculatorModal').then((m) => ({ default: m.EloCalculatorModal })));
const SquadraModal = lazy(() => import('./components/SquadraModal').then((m) => ({ default: m.SquadraModal })));
const SocietaModal = lazy(() => import('./components/SocietaModal').then((m) => ({ default: m.SocietaModal })));
const SearchAtletaModal = lazy(() => import('./components/SearchAtletaModal').then((m) => ({ default: m.SearchAtletaModal })));
const FavoritesModal = lazy(() => import('./components/FavoritesModal').then((m) => ({ default: m.FavoritesModal })));
const InstallAppModal = lazy(() => import('./components/InstallAppModal').then((m) => ({ default: m.InstallAppModal })));
const IntroMotionGraphic = lazy(() => import('./components/IntroMotionGraphic').then((m) => ({ default: m.IntroMotionGraphic })));
import { registerTeamLogos, resolveCachedSocietyId } from './utils/teamLogos';
import { addRecentAthlete, addRecentChampionship } from './utils/history';
import { initAnalyticsStep, trackClick, trackDailyVisit, trackTrafficSource } from './utils/analyticsTracker';
import { VenueConnectionBanner } from './components/VenueConnectionBanner';
import { preCacheChampionshipForVenue } from './services/api';
import {
  getMyChampionshipId,
  setMyChampionshipId,
  getMyPlayedChampionships,
  subscribeToMyProfile,
  getMyPlayerId,
  PUSH_CONTEXT_CHANGED_EVENT,
} from './utils/myProfile';
import {
  getMySocietyId,
  getMySocietyInfo,
  setMySociety,
  subscribeToMySociety,
  isSocietyDetectionFailed,
  markSocietyDetectionFailed,
} from './utils/mySociety';
import {
  getRegionFromUrl,
  getRegionSeoMeta,
  regionToSlug,
  setUserRegion,
} from './utils/geolocation';
import {
  clearPendingNotificationNavigation,
  consumePendingNotificationNavigation,
  navigateToNotificationUrl,
} from './utils/notificationNavigation';

// La scheda società segue sempre la stagione FITeT in corso.
const SOCIETY_ANNO = 41;

const getAthleteFromUrl = (): { id: string; name: string } | null => {
  if (typeof window === 'undefined') return null;
  const pathname = window.location.pathname;
  const match = pathname.match(/^\/(?:player|atleta)\/([^/?#]+)/i);
  if (match && match[1]) {
    const raw = decodeURIComponent(match[1]).trim();
    if (raw) return { id: raw, name: '' };
  }
  const urlParams = new URLSearchParams(window.location.search);
  const paramId = urlParams.get('player') || urlParams.get('atleta') || urlParams.get('atletaId');
  if (paramId && paramId.trim()) {
    return { id: paramId.trim(), name: '' };
  }
  return null;
};

export const App: React.FC = () => {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // Il campionato personale / giocato dell'atleta
  const [myCamId, setMyCamId] = useState<number | null>(() => {
    return getMyChampionshipId();
  });

  // Campionato attualmente visualizzato (in consultazione o personale)
  const [camId, setCamId] = useState<number | null>(() => {
    if (typeof window !== 'undefined') {
      const urlParams = new URLSearchParams(window.location.search);
      const urlCam = urlParams.get('cam');
      if (urlCam && /^\d+$/.test(urlCam)) return parseInt(urlCam, 10);
      const savedCam = localStorage.getItem('fitet_selected_cam');
      if (savedCam && /^\d+$/.test(savedCam)) return parseInt(savedCam, 10);
      const myId = getMyChampionshipId();
      if (myId) return myId;
    }
    return null;
  });

  const [annoId, setAnnoId] = useState<number>(() => {
    if (typeof window !== 'undefined') {
      const urlParams = new URLSearchParams(window.location.search);
      const urlAnno = urlParams.get('anno');
      if (urlAnno && /^\d+$/.test(urlAnno)) return parseInt(urlAnno, 10);
    }
    return 41;
  });

  const [campionati, setCampionati] = useState<ChampionshipItem[]>([]);
  const [loadingCampionati, setLoadingCampionati] = useState<boolean>(false);
  const [isChampionshipModalOpen, setIsChampionshipModalOpen] = useState<boolean>(false);
  const [isFavoritesModalOpen, setIsFavoritesModalOpen] = useState<boolean>(false);
  const [isSearchModalOpen, setIsSearchModalOpen] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      const q = new URLSearchParams(window.location.search).get('q');
      return Boolean(q && q.trim());
    }
    return false;
  });
  const [isInstallModalOpen, setIsInstallModalOpen] = useState<boolean>(false);
  const [isEloCalculatorOpen, setIsEloCalculatorOpen] = useState<boolean>(false);

  // Pagina / Modale regionale SEO dedicata (/regioni/marche, /regioni/piemonte, /regioni/calabria, ecc.)
  const [activeRegionPage, setActiveRegionPage] = useState<string | null>(() => {
    const reg = getRegionFromUrl();
    if (reg) {
      setUserRegion(reg);
    }
    return reg;
  });

  const [isRegioniModalOpen, setIsRegioniModalOpen] = useState<boolean>(() => {
    return Boolean(getRegionFromUrl());
  });

  // Rimossa la schermata intermedia "Entra nel nuovo portale" per azzerare il pogo-sticking
  const [showIntro, setShowIntro] = useState<boolean>(false);

  const handleIntroComplete = () => {
    setShowIntro(false);
  };

  // Main 4-view navigation: 'home' | 'campionato' | 'tornei' | 'classifiche'
  const [mainView, setMainView] = useState<MainViewType>(() => {
    if (typeof window !== 'undefined') {
      if (getRegionFromUrl()) {
        return 'home';
      }
      const urlParams = new URLSearchParams(window.location.search);
      const viewParam = urlParams.get('view');
      if (viewParam && ['home', 'campionato', 'tornei', 'classifiche'].includes(viewParam)) {
        return viewParam as MainViewType;
      }
      const tabParam = urlParams.get('tab');
      if (tabParam === 'classifiche') return 'classifiche';
      if (tabParam === 'tornei' || ['miei', 'mappa', 'risultati', 'programma'].includes(tabParam || '')) return 'tornei';
      const camParam = urlParams.get('cam');
      if (camParam && ['classifica', 'calendario', 'statistiche'].includes(tabParam || '')) {
        return 'campionato';
      }
      const savedView = localStorage.getItem('fitet_main_view') as MainViewType | null;
      if (savedView && ['home', 'campionato', 'tornei', 'classifiche'].includes(savedView)) {
        return savedView;
      }
    }
    return 'home';
  });

  // Championship internal subtabs: 'classifica' | 'calendario' | 'statistiche'
  const [championshipTab, setChampionshipTab] = useState<ChampionshipTabType>(() => {
    if (typeof window !== 'undefined') {
      const urlParams = new URLSearchParams(window.location.search);
      const tabParam = urlParams.get('tab');
      if (tabParam && ['classifica', 'calendario', 'statistiche'].includes(tabParam)) {
        return tabParam as ChampionshipTabType;
      }
    }
    return 'classifica';
  });

  const [hasMyPlayer, setHasMyPlayer] = useState<boolean>(() => Boolean(getMyPlayerId()));

  const [torneiTab, setTorneiTab] = useState<TorneiPortalView>(() => {
    if (typeof window !== 'undefined') {
      const urlParams = new URLSearchParams(window.location.search);
      const tabParam = urlParams.get('tab') as TorneiPortalView | null;
      if (tabParam && ['miei', 'mappa', 'risultati', 'programma'].includes(tabParam)) {
        if (tabParam === 'miei' && !getMyPlayerId()) return 'mappa';
        return tabParam;
      }
    }
    return getMyPlayerId() ? 'miei' : 'mappa';
  });

  const mainSlide = useSlideDirection<MainViewType>(mainView, ['home', 'tornei', 'campionato', 'classifiche']);
  const tabSlide = useSlideDirection<ChampionshipTabType>(championshipTab, ['classifica', 'calendario', 'statistiche']);

  const [torneiCounts, setTorneiCounts] = useState<{
    miei?: number;
    mappa?: number;
    risultati?: number;
    programma?: number;
  }>({});

  const [selectedTeamFilter, setSelectedTeamFilter] = useState<string | null>(null);
  const [selectedGiornataFilter, setSelectedGiornataFilter] = useState<number | null>(null);

  // Athlete modal navigation stack synced with /player/:id URL
  const [athleteStack, setAthleteStack] = useState<
    Array<{ key: string; id: string; name: string; fromReferto?: boolean; mode?: 'full' | 'preview' }>
  >(() => {
    const fromUrl = getAthleteFromUrl();
    if (fromUrl) {
      return [{ key: 'athlete-init', id: fromUrl.id, name: fromUrl.name, mode: 'full' }];
    }
    return [];
  });
  const athleteKeyCounter = useRef(0);
  const closingAthleteIdRef = useRef<string | null>(null);

  useEffect(() => {
    const initialLabel =
      mainView === 'home'
        ? 'Home'
        : mainView === 'campionato'
          ? `Campionato: ${championshipTab}`
          : mainView === 'tornei'
            ? `Tornei: ${torneiTab}`
            : 'Classifiche';
    initAnalyticsStep(initialLabel);
    trackDailyVisit();
    trackTrafficSource();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setSelectedAthlete = (a: { id: string; name: string; fromReferto?: boolean }) => {
    addRecentAthlete({ id: a.id, name: a.name });
    trackClick('Scheda Atleta');
    setAthleteStack((prev) => {
      const top = prev[prev.length - 1];
      if (top && top.id === a.id && top.name === a.name && top.mode !== 'preview') return prev;
      athleteKeyCounter.current += 1;
      return [...prev, { key: `athlete-${athleteKeyCounter.current}`, ...a, mode: 'full' }];
    });

    if (typeof window !== 'undefined') {
      const targetPath = `/player/${encodeURIComponent(a.id)}`;
      if (window.location.pathname !== targetPath) {
        const url = new URL(window.location.href);
        url.pathname = targetPath;
        url.searchParams.delete('player');
        url.searchParams.delete('atleta');
        url.searchParams.delete('atletaId');
        window.history.pushState(
          { ...(window.history.state || {}), athleteId: a.id, athleteName: a.name, pushedByApp: true },
          '',
          url.toString()
        );
      }
    }
  };

  const openPreviewAthlete = (id: string, name: string) => {
    setAthleteStack((prev) => {
      const top = prev[prev.length - 1];
      if (top && top.id === id && top.name === name) return prev;
      athleteKeyCounter.current += 1;
      return [...prev, { key: `athlete-${athleteKeyCounter.current}`, id, name, mode: 'preview' }];
    });
  };

  const promotePreviewAthlete = (itemKey: string, resolvedId: string, resolvedName: string) => {
    addRecentAthlete({ id: resolvedId, name: resolvedName });
    trackClick('Scheda Atleta');
    setAthleteStack((prev) =>
      prev.map((item) =>
        item.key === itemKey
          ? { ...item, id: resolvedId, name: resolvedName, mode: 'full' }
          : item
      )
    );

    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.pathname = `/player/${encodeURIComponent(resolvedId)}`;
      url.searchParams.delete('player');
      url.searchParams.delete('atleta');
      url.searchParams.delete('atletaId');
      window.history.pushState(
        { ...(window.history.state || {}), athleteId: resolvedId, athleteName: resolvedName, pushedByApp: true },
        '',
        url.toString()
      );
    }
  };

  const closeTopAthlete = () => {
    if (typeof window === 'undefined') return;

    const top = athleteStack[athleteStack.length - 1];

    if (top?.mode === 'preview') {
      setAthleteStack((prev) => prev.slice(0, -1));
      return;
    }

    // Se la scheda atleta è stata aperta dalla modale del referto, chiudere la
    // scheda deve riattivare la schermata del referto: svuota solo lo stack degli
    // atleti e NON deve chiudere l'intero flusso (referto incluso).
    if (top?.fromReferto) {
      setAthleteStack((prev) => prev.slice(0, -1));
      const url = new URL(window.location.href);
      url.pathname = '/';
      url.searchParams.delete('player');
      url.searchParams.delete('atleta');
      url.searchParams.delete('atletaId');
      window.history.replaceState(
        { ...(window.history.state || {}), athleteId: null, pushedByApp: false },
        '',
        url.toString()
      );
      return;
    }

    if (window.history.state?.athleteId && window.history.state?.pushedByApp) {
      closingAthleteIdRef.current = top?.id || null;
      window.history.back();
      return;
    }

    // Se non c'è una cronologia interna (es. atterraggio diretto su /player/:id),
    // aggiorna stack e URL con replaceState senza mai ricaricare la pagina.
    setAthleteStack((prev) => {
      const nextStack = prev.slice(0, -1);
      const nextTop = nextStack[nextStack.length - 1];

      if (nextTop) {
        const url = new URL(window.location.href);
        url.pathname = `/player/${encodeURIComponent(nextTop.id)}`;
        window.history.replaceState(
          { ...(window.history.state || {}), athleteId: nextTop.id },
          '',
          url.toString()
        );
      } else {
        const url = new URL(window.location.href);
        url.pathname = '/';
        url.searchParams.delete('player');
        url.searchParams.delete('atleta');
        url.searchParams.delete('atletaId');
        window.history.replaceState(
          { ...(window.history.state || {}), athleteId: null, pushedByApp: false },
          '',
          url.toString()
        );
      }

      return nextStack;
    });
  };

  const handleResolveAthlete = (resolvedId: string, resolvedName: string) => {
    addRecentAthlete({ id: resolvedId, name: resolvedName });
    setAthleteStack((prev) => {
      if (prev.length === 0) return prev;
      const copy = [...prev];
      const lastIdx = copy.length - 1;
      copy[lastIdx] = { ...copy[lastIdx], id: resolvedId, name: resolvedName };
      return copy;
    });

    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.pathname = `/player/${encodeURIComponent(resolvedId)}`;
      url.searchParams.delete('player');
      url.searchParams.delete('atleta');
      url.searchParams.delete('atletaId');
      window.history.replaceState(
        { ...(window.history.state || {}), athleteId: resolvedId, athleteName: resolvedName },
        '',
        url.toString()
      );
    }
  };

  const selectedAthlete = athleteStack.length > 0 ? athleteStack[athleteStack.length - 1] : null;
  const [selectedSquadra, setSelectedSquadra] = useState<{ id: string; name: string } | null>(null);
  const [mySocietyId, setMySocietyId] = useState<string | null>(() => getMySocietyId());
  const [mySocietyInfo, setMySocietyInfo] = useState<SocietaInfo | null>(() => getMySocietyInfo());
  const [isSocietyModalOpen, setIsSocietyModalOpen] = useState(false);
  const [societyModalTarget, setSocietyModalTarget] = useState<{
    societyId: string | null;
    query?: string | null;
    info?: SocietaInfo | null;
    context?: SocietaLookupContext | null;
    isOwnSociety: boolean;
  } | null>(null);
  const [returnToSociety, setReturnToSociety] = useState<{ id: string; name: string } | null>(null);

  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('fitet_theme');
      if (saved === 'dark' || saved === 'light') return saved;
      if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
        return 'dark';
      }
    }
    return 'light';
  });

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('fitet_theme', theme);
  }, [theme]);

  const isTransitioningRef = useRef(false);

  const handleToggleTheme = (event?: React.MouseEvent) => {
    if (isTransitioningRef.current) return;
    const nextTheme = theme === 'light' ? 'dark' : 'light';

    if (typeof document !== 'undefined' && typeof (document as any).startViewTransition === 'function') {
      isTransitioningRef.current = true;

      let x = window.innerWidth - 60;
      let y = 35;

      if (event && event.clientX && event.clientY) {
        x = event.clientX;
        y = event.clientY;
      } else {
        const toggleBtn = document.querySelector('.theme-toggle-pill');
        if (toggleBtn) {
          const rect = toggleBtn.getBoundingClientRect();
          x = rect.left + rect.width / 2;
          y = rect.top + rect.height / 2;
        }
      }

      const endRadius = Math.hypot(
        Math.max(x, window.innerWidth - x),
        Math.max(y, window.innerHeight - y)
      );

      const transition = (document as any).startViewTransition(() => {
        flushSync(() => {
          setTheme(nextTheme);
        });
        document.documentElement.setAttribute('data-theme', nextTheme);
        localStorage.setItem('fitet_theme', nextTheme);
      });

      transition.ready.then(() => {
        document.documentElement.animate(
          {
            clipPath: [
              `circle(0px at ${x}px ${y}px)`,
              `circle(${endRadius}px at ${x}px ${y}px)`,
            ],
          },
          {
            duration: 380,
            easing: 'ease-out',
            pseudoElement: '::view-transition-new(root)',
          }
        );
      }).catch(() => {
        // Fallback if transition was cancelled
      });

      transition.finished.finally(() => {
        isTransitioningRef.current = false;
      });
    } else {
      setTheme(nextTheme);
      document.documentElement.setAttribute('data-theme', nextTheme);
      localStorage.setItem('fitet_theme', nextTheme);
    }
  };

  const loadDashboard = async (targetCam = camId, targetAnno = annoId, force = false) => {
    if (!targetCam) {
      setLoading(false);
      return;
    }
    if (force) {
      setRefreshing(true);
    } else {
      setLoading(true);
      // Se stiamo caricando un campionato diverso da quello attualmente nei dati, azzera i dati vecchi per mostrare subito il loader
      if (data && data.championship?.id !== targetCam) {
        setData(null);
      }
    }
    setError(null);

    try {
      const result = await fetchDashboard(targetCam, targetAnno, force);
      setData(result);
      if (result.classifica) {
        registerTeamLogos(result.classifica);
      }

      if (result.championship && !getRegionFromUrl()) {
        document.title = `FITeT ${result.championship.nome} - ${result.championship.regione} | Risultati & Classifica`;
      }
    } catch (err: any) {
      setError(err.message || 'Errore nel caricamento dei dati FITeT');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  // Pre-fetch championship catalog on mount
  useEffect(() => {
    let active = true;
    setLoadingCampionati(true);
    fetchCampionati()
      .then((items) => {
        if (active) setCampionati(items);
      })
      .catch((err) => console.error('Errore caricamento campionati:', err))
      .finally(() => {
        if (active) setLoadingCampionati(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // Weak Venue Connection: ascolta richieste di retry manuali o riconnessione
  useEffect(() => {
    const handleVenueRetry = () => {
      if (camId) {
        loadDashboard(camId, annoId, true);
      }
    };
    window.addEventListener('fitet-venue-retry', handleVenueRetry);
    window.addEventListener('fitet-connection-restored', handleVenueRetry);
    return () => {
      window.removeEventListener('fitet-venue-retry', handleVenueRetry);
      window.removeEventListener('fitet-connection-restored', handleVenueRetry);
    };
  }, [camId, annoId]);

  // Pre-caching del campionato per consultazione offline in palestra
  const [isPrecaching, setIsPrecaching] = useState<boolean>(false);
  const [precacheStatus, setPrecacheStatus] = useState<string | null>(null);

  const handlePrecache = async () => {
    if (!camId || isPrecaching) return;
    setIsPrecaching(true);
    try {
      await preCacheChampionshipForVenue(camId, annoId, (step) => {
        setPrecacheStatus(step);
      });
      setTimeout(() => {
        setIsPrecaching(false);
        setPrecacheStatus('Campionato salvato per la palestra! Pronto offline.');
        setTimeout(() => setPrecacheStatus(null), 3000);
      }, 600);
    } catch {
      setIsPrecaching(false);
      setPrecacheStatus('Errore durante il salvataggio');
      setTimeout(() => setPrecacheStatus(null), 3000);
    }
  };

  // Fetch dashboard whenever camId or annoId changes
  useEffect(() => {
    if (!camId) {
      setLoading(false);
      return;
    }

    loadDashboard(camId, annoId);

    // Sync URL and localStorage
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('cam', String(camId));
      if (annoId !== 41) url.searchParams.set('anno', String(annoId));
      else url.searchParams.delete('anno');
      window.history.replaceState({ ...(window.history.state || {}), cam: camId, anno: annoId }, '', url.toString());
      localStorage.setItem('fitet_selected_cam', String(camId));
      window.dispatchEvent(new CustomEvent(PUSH_CONTEXT_CHANGED_EVENT));
    }
  }, [camId, annoId, showIntro]);

  // Ascolta aggiornamenti del profilo per sincronizzare il campionato personale e stato atleta
  useEffect(() => {
    return subscribeToMyProfile(() => {
      const updatedMyCam = getMyChampionshipId();
      setMyCamId(updatedMyCam);
      if (updatedMyCam && !camId) {
        setCamId(updatedMyCam);
      }
      const playerExists = Boolean(getMyPlayerId());
      setHasMyPlayer(playerExists);
      if (!playerExists) {
        setTorneiTab((prev) => (prev === 'miei' ? 'mappa' : prev));
      }
    });
  }, [camId]);

  // La società salvata sul dispositivo resta la fonte principale.
  useEffect(() => {
    return subscribeToMySociety((societyId, info) => {
      setMySocietyId(societyId);
      setMySocietyInfo(info);
    });
  }, []);

  // Rilevamento automatico una tantum dall'atleta del profilo.
  useEffect(() => {
    if (!hasMyPlayer || mySocietyId) return;
    const playerId = getMyPlayerId();
    if (!playerId || isSocietyDetectionFailed(playerId)) return;

    let active = true;
    detectMySociety(playerId, SOCIETY_ANNO)
      .then((result) => {
        if (!active) return;
        if (result.found && result.societyId) {
          setMySociety(result.societyId, result.info);
          setMySocietyId(result.societyId);
          setMySocietyInfo(result.info || null);
        } else {
          markSocietyDetectionFailed(playerId);
        }
      })
      .catch(() => {
        if (active) markSocietyDetectionFailed(playerId);
      });

    return () => {
      active = false;
    };
  }, [hasMyPlayer, mySocietyId]);

  const handleSocietySelected = (societyId: string, info?: SocietaInfo) => {
    const stored = getMySocietyInfo();
    if (
      getMySocietyId() !== societyId ||
      (info && (stored?.nome !== info.nome || stored?.logoUrl !== info.logoUrl))
    ) {
      setMySociety(societyId, info);
    }
    setMySocietyId(societyId);
    setMySocietyInfo(info || stored || null);
  };

  const pushSocietyHistoryState = (extra: Record<string, any>) => {
    if (typeof window === 'undefined' || window.history.state?.societyModal) return;
    const url = new URL(window.location.href);
    if (url.pathname.startsWith('/player/') || url.pathname.startsWith('/giocatore/')) {
      url.pathname = '/';
    }
    window.history.pushState(
      { ...(window.history.state || {}), societyModal: true, ...extra },
      '',
      url.toString()
    );
  };

  const closeAllAppModals = (options?: { keepSearch?: boolean; keepSociety?: boolean }) => {
    if (!options?.keepSearch) setIsSearchModalOpen(false);
    setIsChampionshipModalOpen(false);
    setIsRegioniModalOpen(false);
    setActiveRegionPage(null);
    setIsEloCalculatorOpen(false);
    setIsFavoritesModalOpen(false);
    setIsInstallModalOpen(false);
    if (!options?.keepSociety) {
      setIsSocietyModalOpen(false);
      setSocietyModalTarget(null);
      setReturnToSociety(null);
    }
    setAthleteStack([]);
    setSelectedSquadra(null);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('fitet:close-modals'));
    }
  };

  const handleOpenMySociety = () => {
    trackClick('La mia società');
    closeAllAppModals({ keepSociety: true });
    setReturnToSociety(null);
    setSocietyModalTarget(null);
    pushSocietyHistoryState({ societyId: mySocietyId || '' });
    setIsSocietyModalOpen(true);
  };

  const handleOpenSocietyByName = (societyName?: string, context?: SocietaLookupContext) => {
    const clean = (societyName || '').trim();
    if (!clean && !context?.societyId && !context?.squadraId && !context?.atletaId) {
      handleOpenMySociety();
      return;
    }

    const resolvedSocietyId =
      context?.societyId ||
      resolveCachedSocietyId(clean, context?.logoUrl) ||
      (mySocietyId &&
      mySocietyInfo?.nome &&
      clean &&
      mySocietyInfo.nome.trim().toLowerCase() === clean.toLowerCase()
        ? mySocietyId
        : null);

    const matchedOwnInfo =
      resolvedSocietyId && mySocietyId && String(resolvedSocietyId) === String(mySocietyId)
        ? mySocietyInfo
        : null;

    trackClick(`Società: ${clean || resolvedSocietyId || 'Scheda'}`);
    setReturnToSociety(null);
    setSelectedSquadra(null);
    setAthleteStack([]);
    setSocietyModalTarget({
      societyId: resolvedSocietyId,
      query: clean || null,
      info: matchedOwnInfo,
      context: context || null,
      isOwnSociety: false,
    });
    pushSocietyHistoryState({ societyQuery: clean, societyId: resolvedSocietyId || '' });
    setIsSocietyModalOpen(true);
  };

  const handleCloseMySociety = () => {
    if (typeof window !== 'undefined' && window.history.state?.societyModal) {
      window.history.back();
      return;
    }
    setIsSocietyModalOpen(false);
    setSocietyModalTarget(null);
  };


  const myPlayedChampionships = useMemo(() => {
    return getMyPlayedChampionships();
  }, [myCamId]);

  const isConsulting = useMemo(() => {
    if (!camId || !myCamId) return false;
    if (camId === myCamId) return false;
    const isOneOfPlayed = myPlayedChampionships.some((pc) => pc.camId === camId);
    return !isOneOfPlayed;
  }, [camId, myCamId, myPlayedChampionships]);

  // Se viene rilevato il campionato dell'atleta nel profilo, allinea il campionato personale
  const handleAutoSelectProfileChampionship = (newCam: number) => {
    if (!newCam) return;
    setMyCamId(newCam);
    setMyChampionshipId(newCam);
    if (!camId) {
      const match = campionati.find((c) => c.id === newCam);
      setCamId(newCam);
      if (match?.anno) setAnnoId(match.anno);
    }
  };

  const handleReturnToMyChampionship = () => {
    if (!myCamId) return;
    const match = campionati.find((c) => c.id === myCamId);
    handleSelectChampionship(myCamId, match?.anno || 41);
  };

  const handleCloseConsultation = () => {
    if (!myCamId) return;
    const match = campionati.find((c) => c.id === myCamId);
    const targetAnno = match?.anno || 41;
    setSelectedTeamFilter(null);
    if (myCamId !== camId || !data) {
      setData(null);
      setLoading(true);
    }
    setCamId(myCamId);
    setAnnoId(targetAnno);
    localStorage.setItem('fitet_selected_cam', String(myCamId));

    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('cam', String(myCamId));
      if (mainView === 'home') {
        url.searchParams.delete('view');
        url.searchParams.delete('tab');
      }
      window.history.pushState({ ...(window.history.state || {}), cam: myCamId }, '', url.toString());
    }
  };

  const handleSetAsMyChampionship = (newCam: number) => {
    setMyCamId(newCam);
    setMyChampionshipId(newCam);
    setPrecacheStatus('Campionato impostato come tuo campionato principale!');
    setTimeout(() => setPrecacheStatus(null), 3500);
  };

  const selectChampionshipInternal = (
    newCam: number,
    newAnno = 41,
    fromSociety?: { id: string; name: string } | null
  ) => {
    setReturnToSociety(fromSociety || null);
    setSelectedTeamFilter(null);
    setIsRegioniModalOpen(false);
    setActiveRegionPage(null);
    if (newCam !== camId || !data) {
      setData(null);
      setLoading(true);
    }
    setCamId(newCam);
    setAnnoId(newAnno);
    setMainView('campionato');
    localStorage.setItem('fitet_main_view', 'campionato');

    const match = campionati.find((c) => c.id === newCam);
    if (match) {
      addRecentChampionship({
        id: match.id,
        nome: match.nome,
        regione: match.regione,
        categoria: match.categoria,
        anno: match.anno || newAnno,
      });
    }

    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.pathname = '/';
      url.searchParams.set('cam', String(newCam));
      url.searchParams.set('view', 'campionato');
      url.searchParams.set('tab', championshipTab);
      window.history.pushState(
        {
          ...(window.history.state || {}),
          cam: newCam,
          view: 'campionato',
          societyModal: false,
          fromSocietyId: fromSociety?.id || '',
          fromSocietyName: fromSociety?.name || '',
        },
        '',
        url.toString()
      );
    }
    trackClick(`Campionato: ${championshipTab}`);
  };

  const handleSelectChampionship = (newCam: number, newAnno = 41) => {
    selectChampionshipInternal(newCam, newAnno, null);
  };

  const handleSelectChampionshipFromSociety = (
    newCam: number,
    newAnno = 41,
    societySnap?: { id: string; name: string }
  ) => {
    const fallbackSnap = {
      id: societySnap?.id || societyModalTarget?.societyId || mySocietyId || '',
      name:
        societySnap?.name ||
        societyModalTarget?.info?.nome ||
        societyModalTarget?.query ||
        mySocietyInfo?.nome ||
        'Società',
    };
    selectChampionshipInternal(newCam, newAnno, fallbackSnap);
  };

  const scrollToNav = () => {
    const nav = document.querySelector('.portal-nav');
    if (nav) {
      const rect = nav.getBoundingClientRect();
      if (rect.top < 0) {
        window.scrollTo(0, window.scrollY + rect.top);
      }
    } else {
      window.scrollTo(0, 0);
    }
  };

  const handleMainViewChange = (view: MainViewType) => {
    closeAllAppModals();
    setMainView(view);
    localStorage.setItem('fitet_main_view', view);

    let flowTarget = 'Home';
    if (view === 'classifiche') flowTarget = 'Classifiche';
    else if (view === 'campionato') flowTarget = `Campionato: ${championshipTab}`;
    else if (view === 'tornei') flowTarget = `Tornei: ${torneiTab}`;

    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.pathname = '/';
      if (view === 'home') {
        url.searchParams.delete('view');
        url.searchParams.delete('tab');
      } else if (view === 'classifiche') {
        url.searchParams.set('view', view);
        url.searchParams.delete('tab');
      } else if (view === 'tornei') {
        url.searchParams.set('view', 'tornei');
        const currentTab = url.searchParams.get('tab');
        if (!currentTab || !['miei', 'mappa', 'risultati', 'programma'].includes(currentTab)) {
          const defaultTab = hasMyPlayer ? 'miei' : 'mappa';
          url.searchParams.set('tab', defaultTab);
          setTorneiTab(defaultTab);
          flowTarget = `Tornei: ${defaultTab}`;
        } else {
          flowTarget = `Tornei: ${currentTab}`;
        }
      } else if (view === 'campionato') {
        url.searchParams.set('view', 'campionato');
        url.searchParams.set('tab', championshipTab);
      }
      const nextState = { ...(window.history.state || {}), view } as Record<string, unknown>;
      delete nextState.athleteId;
      delete nextState.athleteName;
      delete nextState.pushedByApp;
      delete nextState.societyModal;
      delete nextState.societyId;
      delete nextState.societyQuery;
      delete nextState.torneoModalStep;
      window.history.pushState(nextState, '', url.toString());
    }

    trackClick(flowTarget);
    window.scrollTo(0, 0);
  };

  const handleChampionshipTabChange = (tab: ChampionshipTabType) => {
    setChampionshipTab(tab);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('view', 'campionato');
      url.searchParams.set('tab', tab);
      window.history.pushState({ ...(window.history.state || {}), view: 'campionato', tab }, '', url.toString());
    }
    trackClick(`Campionato: ${tab}`);
    scrollToNav();
  };

  const handleTorneiTabChange = (tab: TorneiPortalView) => {
    setTorneiTab(tab);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('view', 'tornei');
      url.searchParams.set('tab', tab);
      window.history.pushState({ ...(window.history.state || {}), view: 'tornei', tab }, '', url.toString());
    }
    trackClick(`Tornei: ${tab}`);
    scrollToNav();
  };

  // Aggiorna dinamicamente Title, Meta Description e Canonical per le pagine regionali (/regioni/:slug) o Home
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const descMeta = document.querySelector('meta[name="description"]');
    const canonicalLink = document.querySelector('link[rel="canonical"]');

    if (activeRegionPage && isRegioniModalOpen) {
      const seo = getRegionSeoMeta(activeRegionPage);
      document.title = seo.title;
      if (descMeta) descMeta.setAttribute('content', seo.description);
      if (canonicalLink) canonicalLink.setAttribute('href', seo.canonical);
    } else if (mainView === 'home' && !activeRegionPage) {
      document.title = 'Portale Risultati FITeT – Classifiche e Gironi Rapidi da Mobile';
      if (descMeta) {
        descMeta.setAttribute(
          'content',
          'Consulta risultati, gironi, classifiche campionati, tornei e schede atleta FITeT in tempo reale. Interfaccia moderna, veloce e ottimizzata per smartphone. Web app indipendente.'
        );
      }
      if (canonicalLink) canonicalLink.setAttribute('href', 'https://portale-risultati-tt.it/');
    }
  }, [activeRegionPage, isRegioniModalOpen, mainView]);

  const handleSelectRegionPage = (region: string | null) => {
    setActiveRegionPage(region);
    if (region) {
      setUserRegion(region);
    }
    setIsRegioniModalOpen(true);
    trackClick(region ? `Regione: ${region}` : 'Modale Regioni');
    if (typeof window !== 'undefined') {
      const targetUrl = region ? `/regioni/${regionToSlug(region)}` : '/';
      window.history.pushState(
        { ...(window.history.state || {}), regionPage: region },
        '',
        targetUrl
      );
    }
  };

  // Se si clicca sul pulsante X della modale delle regioni si torna alla Home
  const handleCloseRegioniModal = () => {
    setIsRegioniModalOpen(false);
    setActiveRegionPage(null);
    setMainView('home');
    localStorage.setItem('fitet_main_view', 'home');

    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.pathname = '/';
      url.searchParams.delete('view');
      url.searchParams.delete('tab');
      url.searchParams.delete('regione');
      url.searchParams.delete('region');
      window.history.pushState(
        { ...(window.history.state || {}), regionPage: null, view: 'home' },
        '',
        url.toString()
      );
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  // Browser back / forward popstate handler + Service Worker push notification click handler
  useEffect(() => {
    const syncFromCurrentUrl = () => {
      const regionFromPath = getRegionFromUrl();
      setActiveRegionPage(regionFromPath);
      if (regionFromPath) {
        setUserRegion(regionFromPath);
        setIsRegioniModalOpen(true);
      } else {
        setIsRegioniModalOpen(false);
      }

      const urlParams = new URLSearchParams(window.location.search);
      const viewParam = urlParams.get('view');
      const tabParam = urlParams.get('tab');

      if (viewParam === 'classifiche') {
        setMainView('classifiche');
        localStorage.setItem('fitet_main_view', 'classifiche');
      } else if (viewParam === 'tornei' || ['miei', 'mappa', 'risultati', 'programma'].includes(tabParam || '')) {
        setMainView('tornei');
        localStorage.setItem('fitet_main_view', 'tornei');
        if (tabParam && ['miei', 'mappa', 'risultati', 'programma'].includes(tabParam)) {
          if (tabParam === 'miei' && !getMyPlayerId()) {
            setTorneiTab('mappa');
          } else {
            setTorneiTab(tabParam as TorneiPortalView);
          }
        } else {
          setTorneiTab(getMyPlayerId() ? 'miei' : 'mappa');
        }
        if (urlParams.get('torneoIdt') && urlParams.get('torneoCom')) {
          window.dispatchEvent(new CustomEvent('fitet:open-torneo-from-url'));
        }
      } else if (viewParam === 'campionato' || (urlParams.get('cam') && tabParam && ['classifica', 'calendario', 'statistiche'].includes(tabParam))) {
        setMainView('campionato');
        localStorage.setItem('fitet_main_view', 'campionato');
        if (tabParam && ['classifica', 'calendario', 'statistiche'].includes(tabParam)) {
          setChampionshipTab(tabParam as ChampionshipTabType);
        }
      } else {
        setMainView('home');
        localStorage.setItem('fitet_main_view', 'home');
      }

      const urlCam = urlParams.get('cam');
      if (urlCam && /^\d+$/.test(urlCam)) {
        const parsedCam = parseInt(urlCam, 10);
        setCamId((prev) => (prev !== parsedCam ? parsedCam : prev));
      }
      const urlAnno = urlParams.get('anno');
      if (urlAnno && /^\d+$/.test(urlAnno)) {
        const parsedAnno = parseInt(urlAnno, 10);
        setAnnoId((prev) => (prev !== parsedAnno ? parsedAnno : prev));
      }

      // Sync athlete modal stack with URL
      const routePlayer = getAthleteFromUrl();
      const closingId = closingAthleteIdRef.current;
      closingAthleteIdRef.current = null;

      if (closingId && routePlayer && routePlayer.id === closingId) {
        const cleanUrl = new URL(window.location.href);
        cleanUrl.pathname = '/';
        cleanUrl.searchParams.delete('player');
        cleanUrl.searchParams.delete('atleta');
        cleanUrl.searchParams.delete('atletaId');
        window.history.replaceState(
          { ...(window.history.state || {}), athleteId: null, pushedByApp: false },
          '',
          cleanUrl.toString()
        );
        setAthleteStack((prev) => prev.slice(0, -1));
      } else if (routePlayer) {
        setAthleteStack((prev) => {
          const top = prev[prev.length - 1];
          if (top && top.id === routePlayer.id) return prev;
          const existingIdx = prev.findIndex((item) => item.id === routePlayer.id);
          if (existingIdx !== -1) {
            return prev.slice(0, existingIdx + 1);
          }
          athleteKeyCounter.current += 1;
          return [...prev, { key: `athlete-${athleteKeyCounter.current}`, id: routePlayer.id, name: '' }];
        });
      } else {
        setAthleteStack((prev) => (prev.length > 0 ? [] : prev));
      }

      // Sync SocietaModal and "Torna alla società" state with browser history
      const histState = (window.history.state || {}) as Record<string, any>;
      if (histState.societyModal) {
        setIsSocietyModalOpen(true);
        setReturnToSociety(null);
      } else {
        setIsSocietyModalOpen(false);
        if (histState.fromSocietyName) {
          setReturnToSociety({
            id: histState.fromSocietyId || '',
            name: histState.fromSocietyName,
          });
        } else {
          setReturnToSociety(null);
        }
      }
    };

    const handleServiceWorkerMessage = (event: MessageEvent) => {
      if (event.data?.type !== 'PUSH_NOTIFICATION_CLICK' || !event.data?.url) return;
      if (!navigateToNotificationUrl(event.data.url, 'push')) return;
      void clearPendingNotificationNavigation();
      syncFromCurrentUrl();
    };

    // Forza il ricalcolo dei layer `position: fixed` su iOS Safari/PWA
    // al rientro da blocco schermo o background (bug noto di WebKit).
    const resyncIosFixedLayers = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'hidden') return;
      window.requestAnimationFrame(() => {
        const y = window.scrollY;
        const x = window.scrollX;
        if (y > 0) {
          window.scrollTo({ left: x, top: y - 1, behavior: 'instant' as ScrollBehavior });
          window.scrollTo({ left: x, top: y, behavior: 'instant' as ScrollBehavior });
        } else {
          document.documentElement.style.transform = 'translateZ(0)';
          void document.documentElement.offsetHeight;
          document.documentElement.style.transform = '';
        }
      });
    };

    // Fallback per le piattaforme che non consegnano il messaggio del service
    // worker (tipicamente PWA iOS): quando l'app torna in primo piano leggiamo
    // l'URL pendente salvato in Cache Storage dal click sulla notifica.
    const handleAppBecameVisible = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      resyncIosFixedLayers();
      void (async () => {
        const pendingUrl = await consumePendingNotificationNavigation();
        if (!pendingUrl) return;
        if (!navigateToNotificationUrl(pendingUrl, 'push')) return;
        syncFromCurrentUrl();
      })();
    };

    window.addEventListener('popstate', syncFromCurrentUrl);
    window.addEventListener('pageshow', resyncIosFixedLayers);
    document.addEventListener('visibilitychange', handleAppBecameVisible);
    window.addEventListener('focus', handleAppBecameVisible);

    // All'avvio la scrittura della cache da parte del service worker può
    // arrivare qualche istante dopo: riprova senza bloccare il rendering.
    const pendingNavRetryTimers = [0, 250, 750, 1500].map((delay) =>
      window.setTimeout(handleAppBecameVisible, delay)
    );

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', handleServiceWorkerMessage);
    }
    return () => {
      window.removeEventListener('popstate', syncFromCurrentUrl);
      window.removeEventListener('pageshow', resyncIosFixedLayers);
      document.removeEventListener('visibilitychange', handleAppBecameVisible);
      window.removeEventListener('focus', handleAppBecameVisible);
      pendingNavRetryTimers.forEach((timer) => window.clearTimeout(timer));
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('message', handleServiceWorkerMessage);
      }
    };
  }, []);

  const handleOpenSquadra = (teamName: string, squadraId?: string) => {
    let resolvedId = squadraId;
    if (!resolvedId && data?.classifica) {
      const match = data.classifica.find(
        (sq) => sq.nome.toUpperCase().trim() === teamName.toUpperCase().trim()
      );
      if (match) resolvedId = match.squadraId;
    }
    setSelectedSquadra({ id: resolvedId || teamName, name: teamName });
    trackClick('Dettaglio Squadra');
  };

  const activeChampionshipInfo = campionati.find((c) => c.id === camId) || null;
  const headerChampionshipName =
    data && data.championship?.id === camId
      ? data.championship.nome
      : activeChampionshipInfo?.nome || (camId ? `Campionato #${camId}` : undefined);
  const headerChampionshipRegion =
    data && data.championship?.id === camId
      ? data.championship.regione
      : activeChampionshipInfo?.regione || undefined;

  // Il promemoria caffè non deve mai comparire sopra intro o modali aperte
  const isAnyOverlayOpen =
    showIntro ||
    isChampionshipModalOpen ||
    isRegioniModalOpen ||
    isEloCalculatorOpen ||
    isFavoritesModalOpen ||
    isSearchModalOpen ||
    isInstallModalOpen ||
    isSocietyModalOpen ||
    athleteStack.length > 0 ||
    Boolean(selectedSquadra);

  // Handler stabilizzati per evitare re-render delle tab nascoste durante il cambio vista (INP)
  const appHandlersRef = useRef({
    handleMainViewChange,
    handleSelectChampionship,
    handleAutoSelectProfileChampionship,
    handleReturnToMyChampionship,
    handleCloseConsultation,
    handleOpenMySociety,
    handleOpenSocietyByName,
    handleOpenSquadra,
    handleTorneiTabChange,
    setSelectedAthlete,
  });
  appHandlersRef.current = {
    handleMainViewChange,
    handleSelectChampionship,
    handleAutoSelectProfileChampionship,
    handleReturnToMyChampionship,
    handleCloseConsultation,
    handleOpenMySociety,
    handleOpenSocietyByName,
    handleOpenSquadra,
    handleTorneiTabChange,
    setSelectedAthlete,
  };

  const stableMainViewChange = useCallback((view: MainViewType) => appHandlersRef.current.handleMainViewChange(view), []);
  const stableSelectChampionship = useCallback((newCam: number, newAnno?: number) => appHandlersRef.current.handleSelectChampionship(newCam, newAnno), []);
  const stableAutoSelectProfileChampionship = useCallback((newCam: number) => appHandlersRef.current.handleAutoSelectProfileChampionship(newCam), []);
  const stableReturnToMyChampionship = useCallback(() => appHandlersRef.current.handleReturnToMyChampionship(), []);
  const stableCloseConsultation = useCallback(() => appHandlersRef.current.handleCloseConsultation(), []);
  const stableOpenMySociety = useCallback(() => appHandlersRef.current.handleOpenMySociety(), []);
  const stableOpenSocietyByName = useCallback((societyName?: string, context?: SocietaLookupContext) => appHandlersRef.current.handleOpenSocietyByName(societyName, context), []);
  const stableOpenSquadra = useCallback((teamName: string, squadraId?: string) => appHandlersRef.current.handleOpenSquadra(teamName, squadraId), []);
  const stableTorneiTabChange = useCallback((tab: TorneiPortalView) => appHandlersRef.current.handleTorneiTabChange(tab), []);
  const stableOpenAtleta = useCallback((id: string, name: string) => appHandlersRef.current.setSelectedAthlete({ id, name, fromReferto: false }), []);
  const stableOpenAtletaFromReferto = useCallback((id: string, name: string) => appHandlersRef.current.setSelectedAthlete({ id, name, fromReferto: true }), []);
  const stableOpenSearchWithTrack = useCallback(() => {
    trackClick('Ricerca Atleta');
    setIsSearchModalOpen(true);
  }, []);
  const stableOpenSearch = useCallback(() => setIsSearchModalOpen(true), []);
  const stableOpenChampionshipModal = useCallback(() => {
    trackClick('Modale Campionato');
    setIsChampionshipModalOpen(true);
  }, []);
  const stableOpenInstallAppModal = useCallback(() => {
    trackClick('Installa App');
    setIsInstallModalOpen(true);
  }, []);
  const stableClearTeamFilter = useCallback(() => setSelectedTeamFilter(null), []);
  const stableSelectTeamFilter = useCallback((team: string) => setSelectedTeamFilter(team), []);
  const stableHomeNavigateTab = useCallback((tab: string) => {
    if (tab === 'cercaAtleta') {
      trackClick('Ricerca Atleta');
      setIsSearchModalOpen(true);
    } else if (['classifica', 'calendario', 'statistiche'].includes(tab)) {
      setMainView('campionato');
      setChampionshipTab(tab as ChampionshipTabType);
      trackClick(`Campionato: ${tab}`);
    }
  }, []);

  const stableOpenUpcomingTorneo = useCallback((torneo: UpcomingTorneoRegistration) => {
    closeAllAppModals();
    setMainView('tornei');
    setTorneiTab('miei');
    localStorage.setItem('fitet_main_view', 'tornei');
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.pathname = '/';
      url.searchParams.set('view', 'tornei');
      url.searchParams.set('tab', 'miei');
      url.searchParams.set('torneoIdt', String(torneo.idt));
      url.searchParams.set('torneoCom', String(torneo.com));
      if (torneo.anno) url.searchParams.set('torneoAnno', String(torneo.anno));
      if (torneo.data) url.searchParams.set('torneoData', torneo.data);
      if (torneo.luogo) url.searchParams.set('torneoLuogo', torneo.luogo);
      if (torneo.regione) url.searchParams.set('torneoRegione', torneo.regione);
      url.searchParams.set('torneoStatus', 'in_programma');
      window.history.pushState({ view: 'tornei', tab: 'miei' }, '', url.toString());
      window.setTimeout(() => {
        window.dispatchEvent(new CustomEvent('fitet:open-torneo-from-url'));
      }, 40);
    }
    trackClick(`Torneo Home: ${torneo.torneoNome}`);
    window.scrollTo(0, 0);
  }, []);

  const consultingChampionshipObj = useMemo(() => {
    if (!isConsulting || !camId) return null;
    return (
      campionati.find((c) => c.id === camId) ||
      (data?.championship?.id === camId
        ? data.championship
        : { id: camId, nome: `Campionato #${camId}` })
    );
  }, [isConsulting, camId, campionati, data?.championship]);

  return (
    <div className="portal-container">
      {/* Motion Graphic Intro (first access only) */}
      {showIntro && (
        <Suspense fallback={null}>
          <IntroMotionGraphic onComplete={handleIntroComplete} />
        </Suspense>
      )}

      {/* Top Header */}
      <Header
        mainView={mainView}
        onChangeMainView={handleMainViewChange}
        lastUpdated={data?.lastUpdated || null}
        isRefreshing={refreshing}
        onRefresh={() => camId && loadDashboard(camId, annoId, true)}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        activeTab={championshipTab}
        onChangeTab={handleChampionshipTabChange}
        counts={{
          classifica: (data && data.championship?.id === camId) ? data.classifica.length : 0,
          calendario: (data && data.championship?.id === camId) ? data.calendario.length : 0,
          statistiche: (data && data.championship?.id === camId) ? data.statisticheAtleti.length : 0,
        }}
        torneiTab={torneiTab}
        onChangeTorneiTab={handleTorneiTabChange}
        torneiCounts={torneiCounts}
        hasMyPlayer={hasMyPlayer}
        onSelectAthleteById={(id, name) => setSelectedAthlete({ id, name })}
        championshipName={headerChampionshipName}
        championshipRegion={headerChampionshipRegion}
        isConsulting={isConsulting}
        onReturnToMyChampionship={handleReturnToMyChampionship}
        onOpenChampionshipModal={() => {
          trackClick('Modale Campionato');
          setIsChampionshipModalOpen(true);
        }}
        onOpenRegioniModal={() => {
          trackClick('Modale Regioni');
          setIsRegioniModalOpen(true);
        }}
        onOpenEloCalculatorModal={() => {
          trackClick('Calcolatore ELO');
          setIsEloCalculatorOpen(true);
        }}
        onOpenFavoritesModal={() => {
          trackClick('Preferiti');
          setIsFavoritesModalOpen(true);
        }}
        onOpenSearchModal={() => {
          trackClick('Ricerca Atleta');
          setIsSearchModalOpen(true);
        }}
        onOpenInstallAppModal={() => {
          trackClick('Installa App');
          setIsInstallModalOpen(true);
        }}
        onOpenMySociety={handleOpenMySociety}
        mySocietyInfo={mySocietyInfo}
        onPrecacheChampionship={camId ? handlePrecache : undefined}
      />

      {/* Weak Venue Connection Banner (Indicatore e fallback automatico per palestre con segnale debole/assente) */}
      <VenueConnectionBanner
        onRefresh={() => camId && loadDashboard(camId, annoId, true)}
        currentChampionshipName={headerChampionshipName}
        onOpenPrecache={camId ? handlePrecache : undefined}
      />

      {/* Error Alert */}
      {error && mainView === 'campionato' && (
        <div className="portal-error-alert">
          <div>
            <strong>Errore di connessione a portale.fitet.org:</strong> {error}
          </div>
          <button className="btn-action" onClick={() => camId && loadDashboard(camId, annoId, true)}>
            Riprova
          </button>
        </div>
      )}

      {/* Main Content Area: Retains mounted tab panels to eliminate CLS */}
      <main className={`portal-main ${mainView !== 'campionato' && mainView !== 'tornei' ? 'without-portal-nav' : ''}`}>
        {/* VIEW 1: Home Dashboard */}
        <div
          className={`tab-panel ${mainView === 'home' ? mainSlide : ''}`}
          role="tabpanel"
          id="tabpanel-home"
          aria-labelledby="tab-home"
          hidden={mainView !== 'home'}
        >
          <MemoHomeTab
            currentCamId={camId}
            myCamId={myCamId}
            isConsulting={isConsulting}
            consultingChampionship={consultingChampionshipObj}
            onReturnToMyChampionship={stableReturnToMyChampionship}
            onCloseConsultation={stableCloseConsultation}
            annoId={annoId}
            currentChampionship={data?.championship}
            campionati={campionati}
            isLoadingCampionati={loadingCampionati}
            onSelectChampionship={stableSelectChampionship}
            onAutoSelectProfileChampionship={stableAutoSelectProfileChampionship}
            onNavigateTab={stableHomeNavigateTab}
            onOpenChampionshipModal={stableOpenChampionshipModal}
            onOpenInstallAppModal={stableOpenInstallAppModal}
            onOpenAtletaModal={stableOpenAtleta}
            dashboardData={data}
            onOpenMySociety={stableOpenMySociety}
            onOpenSociety={stableOpenSocietyByName}
            onSelectTeam={stableOpenSquadra}
            onOpenUpcomingTorneo={stableOpenUpcomingTorneo}
            mySocietyInfo={mySocietyInfo}
          />
        </div>

        {/* VIEW 2: Classifiche FITeT (Nazionali e Regionali) */}
        <div
          className={`tab-panel ${mainView === 'classifiche' ? mainSlide : ''}`}
          role="tabpanel"
          id="tabpanel-classifiche"
          aria-labelledby="tab-classifiche"
          hidden={mainView !== 'classifiche'}
        >
          <Suspense fallback={<PingPongLoader />}>
            <ClassificheRankingTab
              onOpenAtletaModal={stableOpenAtleta}
              onOpenSearchModal={stableOpenSearch}
              isActive={mainView === 'classifiche'}
            />
          </Suspense>
        </div>

        {/* VIEW 2b: Tornei & Manifestazioni FITeT */}
        <div
          className={`tab-panel ${mainView === 'tornei' ? mainSlide : ''}`}
          role="tabpanel"
          id="tabpanel-tornei"
          aria-labelledby="tab-tornei"
          hidden={mainView !== 'tornei'}
        >
          <Suspense fallback={<PingPongLoader />}>
            <TorneiTab
              onOpenAtletaModal={stableOpenAtleta}
              portalView={torneiTab}
              onPortalViewChange={stableTorneiTabChange}
              onUpdateCounts={setTorneiCounts}
              isActive={mainView === 'tornei'}
            />
          </Suspense>
        </div>

        {/* VIEW 3: Campionato (Classifica, Calendario, Statistiche) */}
        <div
          className={`tab-panel ${mainView === 'campionato' ? mainSlide : ''}`}
          role="tabpanel"
          id="tabpanel-campionato"
          aria-labelledby="tab-campionato"
          hidden={mainView !== 'campionato'}
        >
          {/* Banner Modalità Consultazione Campionato */}
          {isConsulting && (
            <div className="consultation-mode-bar" role="status">
              <div className="consultation-mode-info">
                <span className="consultation-mode-badge">
                  <i className="bi bi-eye-fill me-1"></i> MODALITÀ CONSULTAZIONE
                </span>
                <span className="consultation-mode-text">
                  Stai consultando: <strong>{data?.championship?.nome || activeChampionshipInfo?.nome || `Campionato #${camId}`}</strong>
                </span>
              </div>
              <div className="consultation-mode-actions">
                <button
                  type="button"
                  className="consultation-btn consultation-btn-primary"
                  onClick={handleReturnToMyChampionship}
                  title="Torna al tuo campionato personale"
                >
                  <i className="bi bi-arrow-return-left me-1"></i>
                  <span>Torna al mio campionato</span>
                </button>
              </div>
            </div>
          )}

          {/* Se un campionato è selezionato ma i dati stanno caricando o appartengono al vecchio campionato, mostra il PingPongLoader con le palline */}
          {camId && (loading || !data || (data.championship && data.championship.id !== camId)) ? (
            <PingPongLoader
              targetChampionship={activeChampionshipInfo}
              camId={camId}
            />
          ) : !camId ? (
            <div className="no-championship-screen">
              <div className="no-championship-icon-badge">
                <i className="bi bi-shield-fill"></i>
              </div>
              <h2 className="no-championship-title">
                Nessun Campionato Selezionato
              </h2>
              <p className="no-championship-desc">
                Scegli il campionato FITeT da consultare per visualizzare la classifica squadre, calendario e statistiche.
              </p>
              <div style={{ display: 'flex', gap: '10px', justifyContent: 'center', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn-action no-championship-btn"
                  onClick={() => setIsChampionshipModalOpen(true)}
                >
                  <i className="bi bi-shield-fill me-2"></i>
                  Scegli Campionato
                </button>
              </div>
            </div>
          ) : data ? (
            <Suspense fallback={<PingPongLoader targetChampionship={activeChampionshipInfo} camId={camId ?? undefined} />}>
              {/* SubTab: Classifica */}
              <div
                className={`tab-panel ${championshipTab === 'classifica' ? tabSlide : ''}`}
                role="tabpanel"
                id="tabpanel-classifica"
                aria-labelledby="tab-classifica"
                hidden={championshipTab !== 'classifica'}
              >
                <ClassificaTab
                  classifica={data.classifica}
                  onSelectTeam={stableOpenSquadra}
                  camId={camId ?? undefined}
                  championshipName={headerChampionshipName}
                />
              </div>

              {/* SubTab: Calendario */}
              <div
                className={`tab-panel ${championshipTab === 'calendario' ? tabSlide : ''}`}
                role="tabpanel"
                id="tabpanel-calendario"
                aria-labelledby="tab-calendario"
                hidden={championshipTab !== 'calendario'}
              >
                <CalendarioTab
                  calendario={data.calendario}
                  classifica={data.classifica}
                  championshipName={headerChampionshipName}
                  selectedTeamFilter={selectedTeamFilter}
                  statisticheAtleti={data.statisticheAtleti}
                  isSubmodalOpen={Boolean(selectedAthlete) || Boolean(selectedSquadra)}
                  currentCamId={camId ?? undefined}
                  annoId={annoId}
                  initialGiornata={selectedGiornataFilter}
                  onClearTeamFilter={stableClearTeamFilter}
                  onSelectTeamFilter={stableSelectTeamFilter}
                  onOpenSquadraModal={stableOpenSquadra}
                  onOpenAtletaModal={stableOpenAtletaFromReferto}
                  isActive={mainView === 'campionato' && championshipTab === 'calendario'}
                />
              </div>

              {/* SubTab: Statistiche */}
              <div
                className={`tab-panel ${championshipTab === 'statistiche' ? tabSlide : ''}`}
                role="tabpanel"
                id="tabpanel-statistiche"
                aria-labelledby="tab-statistiche"
                hidden={championshipTab !== 'statistiche'}
              >
                <StatisticheTab
                  statistiche={data.statisticheAtleti}
                  onOpenAtletaModal={stableOpenAtleta}
                  camId={camId ?? undefined}
                  championshipName={headerChampionshipName}
                />
              </div>
            </Suspense>
          ) : null}
        </div>
      </main>

      {/* Footer */}
      <footer className="portal-footer mt-5 text-center" style={{ paddingBottom: '90px', position: 'relative', zIndex: 1 }}>
        <div>
          <div>Progetto non ufficiale della community, dati sincronizzati automaticamente da portale.fitet.org</div>
          <div className="portal-footer-coffee mt-3">
            Se ti sta tornando utile, puoi{' '}
            <a href="https://buymeacoffee.com/salvatore.butera" target="_blank" rel="noopener noreferrer">
              offrirmi un caffè
            </a>
          </div>
          <p className='mt-3'>
            Per feedback o segnalazioni{' '}
            <a href="mailto:salvatore.butera1998@gmail.com">
              salvatore.butera1998@gmail.com
            </a>
          </p>
        </div>
      </footer>

      {/* Promemoria discreto per sostenere il progetto (una sola volta) */}
      <CoffeeNudge isSuppressed={isAnyOverlayOpen} />

      {/* Pillola flottante per tornare alla società dopo aver aperto un campionato */}
      {returnToSociety && mainView === 'campionato' && !isSocietyModalOpen && (
        <div className="return-society-pill-wrap" role="region" aria-label="Torna alla società">
          <button
            type="button"
            className="return-society-pill-btn"
            onClick={() => {
              if (typeof window !== 'undefined' && window.history.state?.fromSocietyName) {
                window.history.back();
              } else {
                handleOpenMySociety();
              }
            }}
          >
            <i className="bi bi-arrow-left"></i>
            <span>Torna a {returnToSociety.name}</span>
          </button>
          <button
            type="button"
            className="return-society-pill-close"
            onClick={() => setReturnToSociety(null)}
            aria-label="Chiudi avviso"
            title="Nascondi"
          >
            <i className="bi bi-x-lg"></i>
          </button>
        </div>
      )}

      {/* Fixed Rounded Bottom Bar */}
      <BottomBar
        activeView={mainView}
        onChangeView={stableMainViewChange}
        onOpenSearchModal={stableOpenSearchWithTrack}
        onOpenMySociety={stableOpenMySociety}
        mySocietyInfo={mySocietyInfo}
      />

      <Suspense fallback={null}>
        {/* Global Search Athlete Modal */}
        {isSearchModalOpen && (
          <SearchAtletaModal
            isOpen={isSearchModalOpen}
            onClose={() => setIsSearchModalOpen(false)}
            onSelectAthlete={(id, name) => setSelectedAthlete({ id, name, fromReferto: false })}
          />
        )}

        {/* Championship Picker Modal */}
        {isChampionshipModalOpen && (
          <ChampionshipModal
            isOpen={isChampionshipModalOpen}
            currentCamId={camId || 0}
            myCamId={myCamId}
            campionati={campionati}
            isLoadingCampionati={loadingCampionati}
            onClose={() => setIsChampionshipModalOpen(false)}
            onSelectChampionship={handleSelectChampionship}
          />
        )}

        {/* Comitati Regionali Modal */}
        {isRegioniModalOpen && (
          <RegioniModal
            isOpen={isRegioniModalOpen}
            activeRegion={activeRegionPage}
            currentCamId={camId || 0}
            myCamId={myCamId}
            campionati={campionati}
            isLoadingCampionati={loadingCampionati}
            onSelectRegion={handleSelectRegionPage}
            onSelectChampionship={handleSelectChampionship}
            onClose={handleCloseRegioniModal}
          />
        )}

        {/* Calcolatore Ranking / EloTT FITeT Modal */}
        {isEloCalculatorOpen && (
          <EloCalculatorModal
            isOpen={isEloCalculatorOpen}
            onClose={() => setIsEloCalculatorOpen(false)}
          />
        )}

        {/* Favorite Athletes Modal */}
        {isFavoritesModalOpen && (
          <FavoritesModal
            isOpen={isFavoritesModalOpen}
            onClose={() => setIsFavoritesModalOpen(false)}
            onSelectAthlete={(id, name) => setSelectedAthlete({ id, name, fromReferto: false })}
            onGoToSearch={() => setIsSearchModalOpen(true)}
          />
        )}

        {/* Install PWA Modal */}
        {isInstallModalOpen && (
          <InstallAppModal
            isOpen={isInstallModalOpen}
            onClose={() => setIsInstallModalOpen(false)}
          />
        )}

        {/* La mia società / Scheda società */}
        {isSocietyModalOpen && (
          <SocietaModal
            societyId={societyModalTarget ? societyModalTarget.societyId : mySocietyId}
            initialLookupQuery={societyModalTarget?.query || null}
            initialInfo={societyModalTarget ? societyModalTarget.info : mySocietyInfo}
            lookupContext={
              societyModalTarget
                ? societyModalTarget.context || null
                : !mySocietyId && hasMyPlayer
                  ? { atletaId: getMyPlayerId() }
                  : null
            }
            isOwnSociety={societyModalTarget ? societyModalTarget.isOwnSociety : true}
            annoId={SOCIETY_ANNO}
            onClose={handleCloseMySociety}
            onSocietySelected={
              societyModalTarget && !societyModalTarget.isOwnSociety
                ? () => {}
                : handleSocietySelected
            }
            onOpenAtletaModal={(id, name) => setSelectedAthlete({ id, name, fromReferto: false })}
            onSelectChampionship={handleSelectChampionshipFromSociety}
          />
        )}

        {/* Athlete Detail Profile Modal Stack */}
        {athleteStack.map((a, index) => (
          <AtletaModal
            key={a.key}
            atletaId={a.id}
            athleteName={a.name}
            camId={camId !== null ? String(camId) : undefined}
            campionatoNome={data?.championship?.nome}
            returnLabel={a.fromReferto ? 'Torna al referto' : 'Indietro'}
            isTopModal={index === athleteStack.length - 1}
            initialMode={a.mode || 'full'}
            zIndex={1200 + index * 20}
            onClose={closeTopAthlete}
            onSelectAthlete={(id, name) => setSelectedAthlete({ id, name, fromReferto: false })}
            onPreviewAthlete={(id, name) => openPreviewAthlete(id, name)}
            onPromoteToFull={(resolvedId, resolvedName) => promotePreviewAthlete(a.key, resolvedId, resolvedName)}
            onResolveAthlete={handleResolveAthlete}
            onOpenSociety={handleOpenSocietyByName}
            onNavigateToGiornata={(targetCamId, giornata, tab) => {
              setAthleteStack([]);
              if (targetCamId && targetCamId !== camId) {
                handleSelectChampionship(targetCamId, annoId);
              }
              setSelectedGiornataFilter(typeof giornata === 'number' ? giornata : null);
              setMainView('campionato');
              setChampionshipTab(tab || (typeof giornata === 'number' ? 'calendario' : 'classifica'));
            }}
          />
        ))}

        {/* Team Details & Athletes Modal */}
        {selectedSquadra && (
          <SquadraModal
            squadraId={selectedSquadra.id}
            squadraNome={selectedSquadra.name}
            camId={camId ?? 0}
            annoId={annoId}
            onClose={() => setSelectedSquadra(null)}
            onOpenAtletaModal={(id, name) => setSelectedAthlete({ id, name, fromReferto: false })}
            onOpenSociety={handleOpenSocietyByName}
            onFilterCalendario={(teamName) => {
              setSelectedTeamFilter(teamName);
              setMainView('campionato');
              setChampionshipTab('calendario');
            }}
          />
        )}
      </Suspense>
      {/* Toast progresso salvataggio per la palestra */}
      {precacheStatus && (
        <div className="atleta-share-toast" style={{ bottom: '85px', zIndex: 10050 }} role="status">
          <i className="bi bi-cloud-arrow-down-fill text-info me-2"></i>
          <span>{precacheStatus}</span>
        </div>
      )}
    </div>
  );
};
