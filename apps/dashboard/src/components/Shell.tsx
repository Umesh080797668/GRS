'use client';

import React, { useState, useEffect, useSyncExternalStore } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { Bell, ChevronDown, Globe, LogOut, Menu, PanelLeftClose, PanelLeftOpen, RefreshCw, Search, ShieldCheck, X, Loader2, MapPin } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { formatRoleLabel } from '../lib/utils';
import {
  getServerSidebarCollapsed,
  readSidebarCollapsed,
  subscribeSidebarCollapsed,
  writeSidebarCollapsed,
} from '../lib/sidebar-state';
import CommandPalette from './CommandPalette';
import { NAV_GROUPS, NAV_ITEMS, activeHref, canSee } from '../lib/navigation';
import { api } from '../lib/api';
import type { Language } from '../lib/translations';

const subscribeOnline = (notify: () => void) => {
  window.addEventListener('online', notify);
  window.addEventListener('offline', notify);
  return () => {
    window.removeEventListener('online', notify);
    window.removeEventListener('offline', notify);
  };
};

export interface ShellProps {
  children: React.ReactNode;
  activePath?: string;
}

export function Shell({ children, activePath }: ShellProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const desktopCollapsed = useSyncExternalStore(
    subscribeSidebarCollapsed,
    readSidebarCollapsed,
    getServerSidebarCollapsed,
  );
  // Preserve desktop collapse preference across page navigations while keeping mobile drawer expanded.
  const collapsed = desktopCollapsed && !mobileMenuOpen;
  const routerPath = usePathname();
  const pathname = activePath || routerPath;

  const router = useRouter();
  const { user, logout, switchArea } = useAuth();
  const { t, lang, setLang } = useLanguage();
  const online = useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);
  const canSeeNotices = ['super_admin', 'sda', 'cdc_secretary'].includes(user?.role ?? '');
  const [unreadNotices, setUnreadNotices] = useState(0);

  useEffect(() => {
    if (!canSeeNotices) return;
    let cancelled = false;
    api
      .getAnnouncements()
      .then((list) => {
        if (!cancelled) setUnreadNotices(list.filter((a) => !a.read).length);
      })
      .catch(() => { });
    return () => {
      cancelled = true;
    };
  }, [canSeeNotices]);

  const [switchingArea, setSwitchingArea] = useState(false);
  const [openDuplicatesCount, setOpenDuplicatesCount] = useState<number>(0);
  const [activeGnList, setActiveGnList] = useState<
    Array<{ gnId: string; gnName?: string; gnNumber?: string; gnCode?: string; teamId?: string; teamNo?: string }>
  >([]);

  useEffect(() => {
    const allowedRoles = ['super_admin', 'admin', 'cg', 'dc', 'sda', 'cdc_secretary'];
    if (!user || !allowedRoles.includes(user.role)) {
      setOpenDuplicatesCount(0);
      return;
    }

    let cancelled = false;
    const refreshOpenCount = () => {
      api
        .getDuplicates({ status: 'open', limit: 1 })
        .then((res) => {
          if (!cancelled && typeof res?.openCount === 'number') {
            setOpenDuplicatesCount(res.openCount);
          }
        })
        .catch(() => { });
    };

    refreshOpenCount();
    const handler = () => refreshOpenCount();
    window.addEventListener('grs:duplicates-updated', handler);
    return () => {
      cancelled = true;
      window.removeEventListener('grs:duplicates-updated', handler);
    };
  }, [user]);

  useEffect(() => {
    if (user?.role === 'cdc_secretary') {
      if (user.assignments && user.assignments.length > 0) {
        setActiveGnList(user.assignments);
      } else {
        api
          .getAssignments()
          .then((res) => {
            if (res.assignments && res.assignments.length > 0) {
              setActiveGnList(res.assignments);
            }
          })
          .catch(() => { });
      }
    }
  }, [user]);

  const handleAreaSwitch = async (e: React.ChangeEvent<HTMLSelectElement>) => {
    const nextGnId = e.target.value;
    if (!nextGnId || nextGnId === user?.gnId) return;
    setSwitchingArea(true);
    try {
      await switchArea(nextGnId);
      window.location.reload();
    } catch (err: any) {
      alert(`Failed to switch GN area: ${err.message}`);
      setSwitchingArea(false);
    }
  };

  const [paletteOpen, setPaletteOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [hash, setHash] = useState('');

  // Close overlays on route change and follow the URL hash for the active menu entry
  useEffect(() => {
    setMobileMenuOpen(false);
    setUserMenuOpen(false);
    const readHash = () => setHash(window.location.hash);
    readHash();
    window.addEventListener('hashchange', readHash);
    return () => window.removeEventListener('hashchange', readHash);
  }, [pathname]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((open) => !open);
      } else if (e.key === 'Escape') {
        setUserMenuOpen(false);
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const currentPath = pathname === '/' ? '/' : pathname?.replace(/\/$/, '') || '/';

  // Role guard: redirect if navigating to a restricted page
  useEffect(() => {
    if (!user?.role) return;
    const item = NAV_ITEMS.find((i) => i.href === currentPath);
    if (item && !canSee(item, user.role)) router.replace('/progress');
  }, [currentPath, user?.role, router]);

  const groups = NAV_GROUPS.map((g) => ({ ...g, items: g.items.filter((i) => canSee(i, user?.role)) })).filter(
    (g) => g.items.length > 0,
  );
  const current = activeHref(currentPath, hash, user?.role);

  const go = (href: string) => {
    setPaletteOpen(false);
    setMobileMenuOpen(false);
    setUserMenuOpen(false);
    setHash(href.includes('#') ? href.slice(href.indexOf('#')) : '');
    router.push(href);
  };

  const displayName = user?.fullName || user?.userCode || '';
  const initials = displayName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => Array.from(part)[0])
    .join('')
    .toUpperCase();

  return (
    <div className="shell-layout">
      <a href="#main-content" className="skip-link">{t('shell.skip')}</a>

      {mobileMenuOpen && <div className="mobile-overlay" onClick={() => setMobileMenuOpen(false)} aria-hidden="true" />}

      <aside className={`sidebar${collapsed ? ' is-collapsed' : ''}${mobileMenuOpen ? ' is-open' : ''}`}>
        <div className="sidebar-brand">
          <span className="brand-mark">GRS</span>
          {!collapsed && (
            <span className="brand-text">
              <strong>GRS<br />Skills Census</strong>
              <span>Sri Lanka · 2026</span>
            </span>
          )}
          <button type="button" className="icon-btn sidebar-close" onClick={() => setMobileMenuOpen(false)} aria-label={t('shell.close_menu')}>
            <X size={18} />
          </button>
        </div>

        <nav className="sidebar-nav" aria-label="Sidebar Navigation">
          {groups.map((group) => (
            <div key={group.key} className="nav-group">
              {!collapsed && <p className="nav-group-label">{t(group.key)}</p>}
              {group.items.map((item) => {
                const isActive = item.href === current;
                const badge = item.key === 'nav.duplicates' && openDuplicatesCount > 0;
                return (
                  <button
                    key={item.key}
                    type="button"
                    className={`nav-item${isActive ? ' is-active' : ''}`}
                    aria-current={isActive ? 'page' : undefined}
                    title={collapsed ? t(item.key) : undefined}
                    aria-label={collapsed ? t(item.key) : undefined}
                    onClick={() => go(item.href)}
                  >
                    <span className="nav-icon">
                      {item.icon}
                      {collapsed && badge && <span className="nav-dot" />}
                    </span>
                    {!collapsed && <span className="nav-label">{t(item.key)}</span>}
                    {!collapsed && badge && (
                      <span className="nav-badge" data-testid="nav-duplicates-badge">
                        {openDuplicatesCount > 99 ? '99+' : openDuplicatesCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        {!collapsed && <div className="sidebar-art" aria-hidden="true" />}

        <div className="sidebar-footer">
          <div className="sidebar-powered" title={t('app.powered_by')}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/zyntrix_diamond.png" alt="Zyntrix Systems" width={18} height={18} />
            {!collapsed && <span>Zyntrix Systems</span>}
          </div>
          <button
            type="button"
            className="icon-btn desktop-collapse-container"
            onClick={() => writeSidebarCollapsed(!desktopCollapsed)}
            aria-label={desktopCollapsed ? t('shell.expand') : t('shell.collapse')}
            title={desktopCollapsed ? t('shell.expand') : t('shell.collapse')}
          >
            {desktopCollapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
          </button>
        </div>
      </aside>

      <div className="shell-main">
        <header className="civic-topbar">
          <div className="topbar-left">
            <button type="button" className="mobile-hamburger-btn" onClick={() => setMobileMenuOpen(true)} aria-label={t('shell.open_menu')}>
              <Menu size={18} />
            </button>
          </div>

          <button type="button" className="search-trigger" onClick={() => setPaletteOpen(true)} aria-label={t('shell.search')}>
            <Search size={16} />
            <span>{t('shell.search')}</span>
            <kbd>Ctrl + K</kbd>
          </button>

          <div className="topbar-right">
            <span className={`top-live${online ? '' : ' is-offline'}`} role="status">
              <i aria-hidden="true" />
              <span>{t(online ? 'shell.live' : 'shell.offline')}</span>
            </span>

            <button type="button" className="top-btn top-refresh" onClick={() => window.location.reload()} disabled={!online} aria-label={t('shell.refresh')} title={t('shell.refresh')}>
              <RefreshCw size={17} />
            </button>

            {canSeeNotices && (
              <button type="button" className="top-btn" onClick={() => go('/announcements')} aria-label={`${t('nav.announcements')}${unreadNotices ? ` (${unreadNotices})` : ''}`} title={t('nav.announcements')}>
                <Bell size={17} />
                {unreadNotices > 0 && <span className="top-count">{unreadNotices > 99 ? '99+' : unreadNotices}</span>}
              </button>
            )}

            {user?.role === 'cdc_secretary' && activeGnList.length > 1 && (
              <label className="area-switch">
                <MapPin size={14} />
                <span className="sr-only">GN Area</span>
                <select value={user.gnId || ''} onChange={handleAreaSwitch} disabled={switchingArea}>
                  {activeGnList.map((a) => (
                    <option key={a.gnId} value={a.gnId}>
                      {a.gnName ? `${a.gnName} (${a.gnNumber || a.gnCode || a.gnId.slice(0, 6)})` : `GN ${a.gnId.slice(0, 8)}`}
                      {a.teamNo ? ` — Team ${a.teamNo}` : ''}
                    </option>
                  ))}
                </select>
                {switchingArea && <Loader2 size={12} className="animate-spin" />}
              </label>
            )}

            <label className="top-lang">
              {lang === 'en' ? (
                <svg viewBox="0 0 60 36" width="22" height="14" aria-hidden="true">
                  <path fill="#012169" d="M0 0h60v36H0z" />
                  <path stroke="#fff" strokeWidth="7" d="M0 0l60 36M60 0L0 36" />
                  <path stroke="#C8102E" strokeWidth="3" d="M0 0l60 36M60 0L0 36" />
                  <path stroke="#fff" strokeWidth="12" d="M30 0v36M0 18h60" />
                  <path stroke="#C8102E" strokeWidth="7" d="M30 0v36M0 18h60" />
                </svg>
              ) : (
                <Globe size={16} />
              )}
              <span className="sr-only">{t('shell.language')}</span>
              <select value={lang} onChange={(e) => setLang(e.target.value as Language)}>
                <option value="en">English</option>
                <option value="si">සිංහල</option>
                <option value="ta">தமிழ்</option>
              </select>
            </label>

            {user && (
              <div className="user-menu">
                <button
                  type="button"
                  className="user-trigger"
                  onClick={() => setUserMenuOpen((open) => !open)}
                  aria-expanded={userMenuOpen}
                  aria-label={t('shell.account')}
                >
                  <span className="avatar">{initials}</span>
                  <ChevronDown size={14} />
                </button>
                {userMenuOpen && (
                  <>
                    <div className="menu-scrim" onClick={() => setUserMenuOpen(false)} />
                    <div className="menu-pop">
                      <div className="menu-head">
                        <strong>{displayName}</strong>
                        <span>{formatRoleLabel(user.role)}</span>
                      </div>
                      <button type="button" onClick={() => go('/security')}>
                        <ShieldCheck size={15} /> {t('nav.security')}
                      </button>
                      <button type="button" className="is-danger" onClick={logout}>
                        <LogOut size={15} /> {t('auth.logout')}
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        </header>

        <main id="main-content" className="shell-content">
          {children}
        </main>

        <footer className="shell-footer">
          <span className={`foot-status${online ? '' : ' is-offline'}`}>
            <i aria-hidden="true" />
            <strong>{t(online ? 'shell.system_online' : 'shell.offline')}</strong>
            <span>GRS Skills Census 2026</span>
          </span>
          <em>{t('shell.tagline')}</em>
        </footer>
      </div>

      {paletteOpen && <CommandPalette groups={groups} onSelect={go} onClose={() => setPaletteOpen(false)} />}
    </div>
  );
}

export default Shell;
