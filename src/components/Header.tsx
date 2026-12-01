import React, { useRef, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  getCachedUserRegion,
  subscribeToUserRegion,
} from '../utils/geolocation';
import { useFavoriteAthletes } from '../utils/favorites';
import { useBodyScrollLock } from '../utils/useBodyScrollLock';
import type { SocietaInfo } from '../types/fitet';
import {
  getPushNotificationStatus,
  preparePushNotifications,
  subscribeToPush,
  unsubscribeFromPush,
  isStandaloneMode,
  type PushNotificationStatus,
} from '../services/pushNotifications';

export type MainViewType = 'home' | 'campionato' | 'tornei' | 'classifiche';
export type ChampionshipTabType = 'classifica' | 'calendario' | 'statistiche';
export type TorneiPortalView = 'miei' | 'mappa' | 'risultati' | 'programma';

interface HeaderProps {
  mainView: MainViewType;
  onChangeMainView: (view: MainViewType) => void;
  lastUpdated: string | null;
  isRefreshing: boolean;
  onRefresh: () => void;
  theme?: 'light' | 'dark';
  onToggleTheme?: (event?: React.MouseEvent) => void;
  activeTab: ChampionshipTabType;
  onChangeTab: (tab: ChampionshipTabType) => void;
  counts: {
    classifica: number;
    calendario: number;
    statistiche: number;
  };
  torneiTab?: TorneiPortalView;
  onChangeTorneiTab?: (tab: TorneiPortalView) => void;
  torneiCounts?: {
    miei?: number;
    mappa?: number;
    risultati?: number;
    programma?: number;
  };
  hasMyPlayer?: boolean;
  onSelectAthleteById: (id: string, name: string) => void;
  championshipName?: string;
  championshipRegion?: string;
  isConsulting?: boolean;
  onReturnToMyChampionship?: () => void;
  onOpenChampionshipModal?: () => void;
  onOpenRegioniModal?: () => void;
  onOpenEloCalculatorModal?: () => void;
  onOpenFavoritesModal?: () => void;
  onOpenSearchModal?: () => void;
  onOpenInstallAppModal?: () => void;
  onPrecacheChampionship?: () => void;
  onOpenMySociety?: () => void;
  mySocietyInfo?: SocietaInfo | null;
}

export const Header: React.FC<HeaderProps> = ({
  mainView,
  onChangeMainView,
  lastUpdated,
  isRefreshing,
  onRefresh,
  theme = 'light',
  onToggleTheme,
  activeTab,
  onChangeTab,
  counts,
  torneiTab = 'mappa',
  onChangeTorneiTab,
  torneiCounts,
  hasMyPlayer = false,
  onSelectAthleteById,
  championshipName,
  championshipRegion,
  isConsulting = false,
  onReturnToMyChampionship,
  onOpenChampionshipModal,
  onOpenRegioniModal,
  onOpenEloCalculatorModal,
  onOpenFavoritesModal,
  onOpenSearchModal,
  onOpenInstallAppModal,
  onPrecacheChampionship,
  onOpenMySociety,
  mySocietyInfo,
}) => {
  const { favoritesCount } = useFavoriteAthletes();
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 768px)').matches : false
  );
  const [userRegion, setUserRegionState] = useState<string>(getCachedUserRegion);
  const [societyLogoError, setSocietyLogoError] = useState(false);
  const [pushStatus, setPushStatus] = useState<PushNotificationStatus>(() => ({
    supported: false,
    permission: 'default',
    subscribed: false,
    standalone: isStandaloneMode(),
  }));
  const [isPushLoading, setIsPushLoading] = useState(false);
  const [pushFeedback, setPushFeedback] = useState<string | null>(null);
  const navRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useBodyScrollLock(isMenuOpen && isMobileViewport);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(max-width: 768px)');
    const onChange = () => setIsMobileViewport(mq.matches);
    onChange();
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  useEffect(() => {
    let active = true;
    const refreshPush = async () => {
      await preparePushNotifications();
      const status = await getPushNotificationStatus();
      if (active) setPushStatus(status);
    };
    refreshPush();
    const handleSync = () => {
      refreshPush();
    };
    window.addEventListener('fitet:push-status-changed', handleSync);
    return () => {
      active = false;
      window.removeEventListener('fitet:push-status-changed', handleSync);
    };
  }, []);

  useEffect(() => {
    if (!isMenuOpen) return;
    setPushFeedback(null);
    getPushNotificationStatus()
      .then((status) => setPushStatus(status))
      .catch(() => undefined);
  }, [isMenuOpen]);

  const handleTogglePushFromMenu = async () => {
    if (isPushLoading || !pushStatus.supported || pushStatus.permission === 'denied') return;
    setIsPushLoading(true);
    setPushFeedback(null);
    try {
      if (pushStatus.subscribed) {
        await unsubscribeFromPush();
        setPushStatus((prev) => ({ ...prev, subscribed: false }));
        setPushFeedback('Notifiche disattivate');
        window.dispatchEvent(new CustomEvent('fitet:push-status-changed', { detail: { subscribed: false } }));
      } else {
        const result = await subscribeToPush();
        setPushStatus((prev) => ({ ...prev, subscribed: true, permission: 'granted' }));
        setPushFeedback(result.welcomeSent ? 'Attivate! Notifica inviata.' : 'Notifiche attivate!');
        window.dispatchEvent(new CustomEvent('fitet:push-status-changed', { detail: { subscribed: true } }));
      }
    } catch (err: any) {
      setPushFeedback(err?.message || 'Operazione non riuscita');
    } finally {
      setIsPushLoading(false);
      getPushNotificationStatus()
        .then((status) => setPushStatus(status))
        .catch(() => undefined);
    }
  };

  useEffect(() => {
    setSocietyLogoError(false);
  }, [mySocietyInfo?.logoUrl]);

  useEffect(() => {
    return subscribeToUserRegion((nextRegion) => {
      setUserRegionState(nextRegion);
    });
  }, []);

  // Close menu on Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsMenuOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Close menu when clicking outside
  useEffect(() => {
    if (!isMenuOpen) return;
    const handleClickOutside = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (
        menuRef.current &&
        !menuRef.current.contains(target) &&
        !dropdownRef.current?.contains(target)
      ) {
        setIsMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('touchstart', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
    };
  }, [isMenuOpen]);

  const centerTab = (tab: string, targetBtn?: HTMLElement | null) => {
    const nav = navRef.current;
    if (!nav) return;

    const btn = targetBtn || nav.querySelector<HTMLButtonElement>(`.portal-nav-tab[data-tab="${tab}"]`);
    if (!btn) return;

    // Precise horizontal centering inside portal-nav
    const targetLeft = btn.offsetLeft + (btn.offsetWidth / 2) - (nav.clientWidth / 2);
    nav.scrollTo({
      left: Math.max(0, targetLeft),
      behavior: 'smooth',
    });
  };

  const handleTabClick = (tab: ChampionshipTabType, e: React.MouseEvent<HTMLButtonElement>) => {
    centerTab(tab, e.currentTarget);
    onChangeTab(tab);
  };

  const handleTorneiTabClick = (tab: TorneiPortalView, e: React.MouseEvent<HTMLButtonElement>) => {
    centerTab(tab, e.currentTarget);
    onChangeTorneiTab?.(tab);
  };

  useEffect(() => {
    if (mainView === 'campionato') {
      centerTab(activeTab);
    } else if (mainView === 'tornei' && torneiTab) {
      centerTab(torneiTab);
    }
  }, [activeTab, torneiTab, mainView]);

  return (
    <>
      <nav>
        {/* Official Blue Top Header Bar */}
        <div className="portal-header">
          <div className='portal-header-logo'>
            <a href="https://portale.fitet.org/" target="_blank" rel="noopener noreferrer">
              <img className='logo-fitet' src="/bw.webp" alt="FITeT" width={180} height={135} />
            </a>
          </div>

          {/* Championship Switcher Button - Shown ONLY in 'campionato' view per user request */}
          {mainView === 'campionato' ? (
            <button
              type="button"
              className="portal-title-btn"
              onClick={onOpenChampionshipModal}
              title="Cambia campionato FITeT"
              aria-label="Cambia campionato FITeT"
            >
              <div className="portal-title-block">
                <div className="portal-title-heading-row">
                  <h1>{championshipName || 'CAMPIONATO'}</h1>
                  {isConsulting && (
                    <span className="header-consulting-badge" title="Stai visualizzando questo campionato in consultazione">
                      <i className="bi bi-eye-fill me-1"></i> Consultazione
                    </span>
                  )}
                  <span className="championship-switcher-badge" aria-hidden="true">
                    <i className="bi bi-chevron-down"></i>
                  </span>
                </div>
                <small>{(championshipRegion || getCachedUserRegion() || 'FITET').toUpperCase()}</small>
              </div>
            </button>
          ) : (
            <div className="portal-title-block portal-title-static" style={{ cursor: 'default' }}>
              <div className="portal-title-heading-row">
                <h1>
                  {mainView === 'home'
                    ? 'HOME'
                    : mainView === 'tornei'
                      ? 'TORNEI'
                      : 'CLASSIFICHE'}
                </h1>
              </div>
              <small>
                {mainView === 'home'
                  ? 'HOME & PREFERITI'
                  : mainView === 'tornei'
                    ? 'MANIFESTAZIONI NAZIONALI E REGIONALI'
                    : 'RANKING UFFICIALE'}
              </small>
            </div>
          )}

          <div className="portal-header-sponsor">
            <img className='logo-stag' src="/STAG.webp" alt="STAG" width={230} height={70} />
          </div>

          <div className="portal-header-actions" ref={menuRef}>
            {/* Burger Button in Alto a Destra */}
            <button
              type="button"
              className={`portal-burger-btn ${isMenuOpen ? 'is-open' : ''}`}
              onClick={() => setIsMenuOpen((prev) => !prev)}
              title={isMenuOpen ? 'Chiudi menu' : 'Menu opzioni'}
              aria-label="Menu opzioni"
              aria-expanded={isMenuOpen}
            >
              <span className="burger-box">
                <span className="burger-bar burger-bar-1"></span>
                <span className="burger-bar burger-bar-2"></span>
                <span className="burger-bar burger-bar-3"></span>
              </span>
            </button>

            {/* Floating Dropdown & Backdrop */}
            {isMenuOpen && (() => {
              const menuContent = (
                <>
                  <div
                    className="portal-burger-backdrop"
                    onClick={() => setIsMenuOpen(false)}
                    aria-hidden="true"
                  />
                  <div
                    ref={dropdownRef}
                    className={`portal-burger-dropdown${isMobileViewport ? ' is-mobile-fullscreen' : ''}`}
                    role="menu"
                  >
                  <div className="burger-menu-header">
                    <span className="burger-menu-title">Menu Rapido</span>
                    <button className="burger-menu-close" onClick={() => setIsMenuOpen(false)}><i className='bi bi-x-lg'></i></button>
                  </div>

                  <div className="burger-menu-items">
                    {/* 1. Home Dashboard */}
                    <button
                      type="button"
                      role="menuitem"
                      className={`burger-menu-item ${mainView === 'home' ? 'is-active' : ''}`}
                      onClick={() => {
                        setIsMenuOpen(false);
                        onChangeMainView('home');
                      }}
                    >
                      <div className="burger-item-icon-box icon-home">
                        <i className="bi bi-house-door-fill"></i>
                      </div>
                      <div className="burger-item-content">
                        <span className="burger-item-title">Home Dashboard</span>
                        <span className="burger-item-desc">Preferiti, cronologia e accesso rapido</span>
                      </div>
                      {mainView === 'home' ? (
                        <span className="burger-item-badge-active">Attivo</span>
                      ) : (
                        <i className="bi bi-chevron-right burger-item-arrow"></i>
                      )}
                    </button>

                    {/* 2. La mia società */}
                    {onOpenMySociety && (
                      <button
                        type="button"
                        role="menuitem"
                        className="burger-menu-item"
                        onClick={() => {
                          setIsMenuOpen(false);
                          onOpenMySociety();
                        }}
                      >
                        <div
                          className="burger-item-icon-box"
                          style={{
                            padding: 0,
                            overflow: 'hidden',
                            background: '#ffffff',
                            border: '1px solid rgba(148, 163, 184, 0.35)',
                          }}
                        >
                          {mySocietyInfo?.logoUrl && !societyLogoError ? (
                            <img
                              src={mySocietyInfo.logoUrl}
                              alt={mySocietyInfo.nome || 'La mia società'}
                              style={{ width: '100%', height: '100%', objectFit: 'contain', padding: 3 }}
                              loading="lazy"
                              referrerPolicy="no-referrer"
                              onError={() => setSocietyLogoError(true)}
                            />
                          ) : (
                            <i className="bi bi-buildings-fill" style={{ color: '#0284c7' }}></i>
                          )}
                        </div>
                        <div className="burger-item-content">
                          <span className="burger-item-title">La mia società</span>
                          <span className="burger-item-desc">
                            {mySocietyInfo?.nome || 'Squadre, atleti, punti e storico'}
                          </span>
                        </div>
                        <i className="bi bi-chevron-right burger-item-arrow"></i>
                      </button>
                    )}

                    {/* 2a. Campionato */}
                    <button
                      type="button"
                      role="menuitem"
                      className={`burger-menu-item ${mainView === 'campionato' ? 'is-active' : ''}`}
                      onClick={() => {
                        setIsMenuOpen(false);
                        onChangeMainView('campionato');
                      }}
                    >
                      <div className="burger-item-icon-box icon-trophy">
                        <i className="bi bi-shield-fill"></i>
                      </div>
                      <div className="burger-item-content">
                        <span className="burger-item-title">Campionato</span>
                        <span className="burger-item-desc">
                          {championshipName ? `${championshipName}` : 'Classifica squadre e calendario'}
                        </span>
                      </div>
                      {mainView === 'campionato' ? (
                        <span className="burger-item-badge-active">Attivo</span>
                      ) : (
                        <i className="bi bi-chevron-right burger-item-arrow"></i>
                      )}
                    </button>

                    {/* 2a. Tornei */}
                    <button
                      type="button"
                      role="menuitem"
                      className={`burger-menu-item ${mainView === 'tornei' ? 'is-active' : ''}`}
                      onClick={() => {
                        setIsMenuOpen(false);
                        onChangeMainView('tornei');
                      }}
                    >
                      <div className="burger-item-icon-box icon-trophy">
                        <i className="bi bi-trophy-fill"></i>
                      </div>
                      <div className="burger-item-content">
                        <span className="burger-item-title">Tornei</span>
                        <span className="burger-item-desc">Tornei Top, Open, Nazionali e Regionali</span>
                      </div>
                      {mainView === 'tornei' ? (
                        <span className="burger-item-badge-active">Attivo</span>
                      ) : (
                        <i className="bi bi-chevron-right burger-item-arrow"></i>
                      )}
                    </button>

                    {/* 4. Ricerca / Scheda Atleta (Apre SearchAtletaModal) */}
                    <button
                      type="button"
                      role="menuitem"
                      className="burger-menu-item"
                      onClick={() => {
                        setIsMenuOpen(false);
                        onOpenSearchModal?.();
                      }}
                    >
                      <div className="burger-item-icon-box icon-search">
                        <i className="bi bi-search"></i>
                      </div>
                      <div className="burger-item-content">
                        <span className="burger-item-title">Ricerca Atleta</span>
                        <span className="burger-item-desc">Cerca atleti e apri schede profilo</span>
                      </div>
                      <i className="bi bi-chevron-right burger-item-arrow"></i>
                    </button>

                    {/* 5. Atleti Preferiti */}
                    {onOpenFavoritesModal && (
                      <button
                        type="button"
                        role="menuitem"
                        className="burger-menu-item"
                        onClick={() => {
                          setIsMenuOpen(false);
                          onOpenFavoritesModal();
                        }}
                      >
                        <div className="burger-item-icon-box icon-star">
                          <i className="bi bi-person-hearts"></i>
                        </div>
                        <div className="burger-item-content">
                          <span className="burger-item-title">Atleti Preferiti</span>
                          <span className="burger-item-desc">
                            {favoritesCount > 0
                              ? `${favoritesCount} ${favoritesCount === 1 ? 'atleta salvato' : 'atleti salvati'}`
                              : 'Schede atleti salvate'}
                          </span>
                        </div>
                        {favoritesCount > 0 ? (
                          <span className="burger-item-badge-count">{favoritesCount}</span>
                        ) : (
                          <i className="bi bi-chevron-right burger-item-arrow"></i>
                        )}
                      </button>
                    )}

                    {/* 6. Cambia Campionato */}
                    <button
                      type="button"
                      role="menuitem"
                      className="burger-menu-item"
                      onClick={() => {
                        setIsMenuOpen(false);
                        onOpenChampionshipModal?.();
                      }}
                    >
                      <div className="burger-item-icon-box icon-trophy">
                        <i className="bi bi-grid-3x3-gap-fill"></i>
                      </div>
                      <div className="burger-item-content">
                        <span className="burger-item-title">Cambia Campionato</span>
                        <span className="burger-item-desc" title={championshipName || 'Seleziona campionato'}>
                          {championshipName || 'Seleziona campionato FITeT'}
                        </span>
                      </div>
                      <i className="bi bi-chevron-right burger-item-arrow"></i>
                    </button>

                    {/* 6b. Calcolatore Ranking / EloTT */}
                    {onOpenEloCalculatorModal && (
                      <button
                        type="button"
                        role="menuitem"
                        className="burger-menu-item"
                        onClick={() => {
                          setIsMenuOpen(false);
                          onOpenEloCalculatorModal();
                        }}
                      >
                        <div className="burger-item-icon-box" style={{ background: 'rgba(16, 185, 129, 0.14)', color: '#059669' }}>
                          <i className="bi bi-calculator-fill"></i>
                        </div>
                        <div className="burger-item-content">
                          <span className="burger-item-title">Calcolatore Ranking / EloTT</span>
                          <span className="burger-item-desc">Simula variazioni punti e bonus FITeT</span>
                        </div>
                        <i className="bi bi-chevron-right burger-item-arrow"></i>
                      </button>
                    )}

                    {/* 7. Scarica App */}
                    {onOpenInstallAppModal && (
                      <button
                        type="button"
                        role="menuitem"
                        className="burger-menu-item"
                        onClick={() => {
                          setIsMenuOpen(false);
                          onOpenInstallAppModal();
                        }}
                      >
                        <div className="burger-item-icon-box icon-download">
                          <i className="bi bi-download"></i>
                        </div>
                        <div className="burger-item-content">
                          <span className="burger-item-title">Scarica App</span>
                          <span className="burger-item-desc">Installa per uso a schermo intero (PWA)</span>
                        </div>
                        <i className="bi bi-chevron-right burger-item-arrow"></i>
                      </button>
                    )}

                    {/* 7b. Attiva / Disattiva Notifiche Push */}
                    <button
                      type="button"
                      role="menuitem"
                      className="burger-menu-item"
                      onClick={handleTogglePushFromMenu}
                      disabled={isPushLoading || !pushStatus.supported || pushStatus.permission === 'denied'}
                      aria-pressed={pushStatus.subscribed}
                    >
                      <div
                        className="burger-item-icon-box"
                        style={
                          pushStatus.subscribed
                            ? { background: 'var(--color-success-bg)', color: 'var(--color-success-text)' }
                            : undefined
                        }
                      >
                        <i className={pushStatus.subscribed ? 'bi bi-bell-fill' : 'bi bi-bell'}></i>
                      </div>
                      <div className="burger-item-content">
                        <span className="burger-item-title">
                          {isPushLoading
                            ? 'Attendere...'
                            : pushStatus.subscribed
                              ? 'Notifiche attive'
                              : pushStatus.permission === 'denied'
                                ? 'Notifiche bloccate'
                                : pushStatus.supported
                                  ? 'Attiva notifiche'
                                  : 'Notifiche non disponibili'}
                        </span>
                        <span className="burger-item-desc">
                          {pushFeedback
                            ? pushFeedback
                            : pushStatus.permission === 'denied'
                              ? 'Abilita dalle impostazioni del browser'
                              : !pushStatus.supported
                                ? 'Non supportate su questo browser'
                                : pushStatus.subscribed
                                  ? 'Avvisi attivi • Clicca per disattivare'
                                  : 'Avvisi su match, classifica e tornei'}
                        </span>
                      </div>
                      {isPushLoading ? (
                        <span className="spinner-border spinner-border-sm text-primary" role="status" aria-hidden="true"></span>
                      ) : pushStatus.subscribed ? (
                        <span
                          className="badge"
                          style={{
                            background: 'var(--color-success-bg)',
                            color: 'var(--color-success-text)',
                            border: '1px solid var(--color-success-border)',
                            fontSize: '10px',
                            fontWeight: 700,
                          }}
                        >
                          ON
                        </span>
                      ) : (
                        <i className="bi bi-chevron-right burger-item-arrow"></i>
                      )}
                    </button>

                    {/* 8. Toggle Dark / Light Mode */}
                    {onToggleTheme && (
                      <div
                        role="menuitem"
                        tabIndex={0}
                        className="burger-menu-item burger-menu-item-theme"
                        onClick={(e) => onToggleTheme(e)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onToggleTheme();
                          }
                        }}
                      >
                        <div className={`burger-item-icon-box ${theme === 'dark' ? 'icon-moon' : 'icon-sun'}`}>
                          <i className={theme === 'dark' ? 'bi bi-moon-stars-fill' : 'bi bi-sun-fill'}></i>
                        </div>
                        <div className="burger-item-content">
                          <span className="burger-item-title">
                            {theme === 'dark' ? 'Modalità Scura' : 'Modalità Chiara'}
                          </span>
                          <span className="burger-item-desc">
                            {theme === 'dark' ? 'Passa alla modalità chiara' : 'Passa alla modalità scura'}
                          </span>
                        </div>
                        <div className="burger-item-action" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            className={`theme-toggle-pill ${theme === 'dark' ? 'is-dark' : 'is-light'}`}
                            onClick={(e) => onToggleTheme(e)}
                            title={theme === 'dark' ? 'Passa alla modalità Chiara (Giorno)' : 'Passa alla modalità Scura (Notte)'}
                            aria-label="Cambia tema giorno/notte"
                          >
                            <span className="theme-toggle-track">
                              <span className="theme-toggle-icon icon-sun" aria-hidden="true">
                                <i className="bi bi-sun-fill"></i>
                              </span>
                              <span className="theme-toggle-icon icon-moon" aria-hidden="true">
                                <i className="bi bi-moon-stars-fill"></i>
                              </span>
                              <span className="theme-toggle-thumb" aria-hidden="true">
                                <i className={theme === 'dark' ? 'bi bi-moon-stars-fill' : 'bi bi-sun-fill'}></i>
                              </span>
                            </span>
                          </button>
                        </div>
                      </div>
                    )}

                    {/* 9. Comitati Regionali FITeT (Apre RegioniModal) */}
                    {/* {onOpenRegioniModal && (
                      <button
                        type="button"
                        role="menuitem"
                        className="burger-menu-item"
                        onClick={() => {
                          setIsMenuOpen(false);
                          onOpenRegioniModal();
                        }}
                      >
                        <div className="burger-item-icon-box" style={{ background: 'rgba(2, 132, 199, 0.12)', color: '#0284c7' }}>
                          <i className="bi bi-geo-alt-fill"></i>
                        </div>
                        <div className="burger-item-content">
                          <span className="burger-item-title">Comitati Regionali</span>
                          <span className="burger-item-desc">
                            {userRegion ? `Attivo: ${userRegion}` : 'Gironi e comitati regionali FITeT'}
                          </span>
                        </div>
                        <i className="bi bi-chevron-right burger-item-arrow"></i>
                      </button>
                    )} */}
                  </div>
                </div>
              </>
              );
              return isMobileViewport && typeof document !== 'undefined'
                ? createPortal(menuContent, document.body)
                : menuContent;
            })()}
          </div>
        </div>

        {/* Unified Sub-Navigation Tabs: Shown for 'campionato' and 'tornei' */}
        {(mainView === 'campionato' || mainView === 'tornei') && (
          <div className="portal-nav" ref={navRef} aria-label={mainView === 'campionato' ? "Sezioni campionato" : "Sezioni tornei"}>
            {mainView === 'campionato' ? (
              <>
                <button
                  type="button"
                  data-tab="classifica"
                  className={`portal-nav-tab ${activeTab === 'classifica' ? 'active' : ''}`}
                  onClick={(e) => handleTabClick('classifica', e)}
                >
                  <i className="bi bi-shield-fill"></i>
                  <span>Classifica Squadre</span>
                  <span className="tab-badge">{counts.classifica}</span>
                </button>

                <button
                  type="button"
                  data-tab="calendario"
                  className={`portal-nav-tab ${activeTab === 'calendario' ? 'active' : ''}`}
                  onClick={(e) => handleTabClick('calendario', e)}
                >
                  <i className="bi bi-calendar3"></i>
                  <span>Calendario & Risultati</span>
                  <span className="tab-badge">{counts.calendario}G</span>
                </button>

                <button
                  type="button"
                  data-tab="statistiche"
                  className={`portal-nav-tab ${activeTab === 'statistiche' ? 'active' : ''}`}
                  onClick={(e) => handleTabClick('statistiche', e)}
                >
                  <i className="bi bi-person-lines-fill"></i>
                  <span>Atleti Girone</span>
                  <span className="tab-badge">{counts.statistiche}</span>
                </button>
              </>
            ) : (
              <>
                {hasMyPlayer && (
                  <button
                    type="button"
                    data-tab="miei"
                    className={`portal-nav-tab ${torneiTab === 'miei' ? 'active' : ''}`}
                    onClick={(e) => handleTorneiTabClick('miei', e)}
                    aria-current={torneiTab === 'miei' ? 'page' : undefined}
                  >
                    <i className="bi bi-person-fill"></i>
                    <span>I Miei Tornei</span>
                    {typeof torneiCounts?.miei === 'number' && (
                      <span className="tab-badge">{torneiCounts.miei}</span>
                    )}
                  </button>
                )}

                <button
                  type="button"
                  data-tab="mappa"
                  className={`portal-nav-tab ${torneiTab === 'mappa' ? 'active' : ''}`}
                  onClick={(e) => handleTorneiTabClick('mappa', e)}
                  aria-current={torneiTab === 'mappa' ? 'page' : undefined}
                >
                  <i className="bi bi-map-fill"></i>
                  <span>Mappa</span>
                  {typeof torneiCounts?.mappa === 'number' && (
                    <span className="tab-badge">{torneiCounts.mappa}</span>
                  )}
                </button>

                <button
                  type="button"
                  data-tab="risultati"
                  className={`portal-nav-tab ${torneiTab === 'risultati' ? 'active' : ''}`}
                  onClick={(e) => handleTorneiTabClick('risultati', e)}
                  aria-current={torneiTab === 'risultati' ? 'page' : undefined}
                >
                  <i className="bi bi-trophy-fill"></i>
                  <span>Risultati</span>
                  {typeof torneiCounts?.risultati === 'number' && (
                    <span className="tab-badge">{torneiCounts.risultati}</span>
                  )}
                </button>

                <button
                  type="button"
                  data-tab="programma"
                  className={`portal-nav-tab ${torneiTab === 'programma' ? 'active' : ''}`}
                  onClick={(e) => handleTorneiTabClick('programma', e)}
                  aria-current={torneiTab === 'programma' ? 'page' : undefined}
                >
                  <i className="bi bi-calendar3"></i>
                  <span>In Programma</span>
                  {typeof torneiCounts?.programma === 'number' && (
                    <span className="tab-badge">{torneiCounts.programma}</span>
                  )}
                </button>
              </>
            )}
          </div>
        )}
      </nav>

      <style>{`
        .spin-anim {
          animation: spin 0.5s linear infinite;
        }
        @keyframes spin {
          from { 
            transform: rotate(0deg);
            opacity: 0;
          }
          to { 
            transform: rotate(360deg); 
            opacity: 1; 
          }
        }
      `}</style>
    </>
  );
};
