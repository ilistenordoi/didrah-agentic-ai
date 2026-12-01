'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { apiTokenStorageKey } from '@/lib/api-http';
import { isBackendModeEnabled } from '@/lib/project-api';
import { strategyPaths } from '@/lib/projects';

type IconName = 'overview' | 'projects' | 'decisions' | 'files' | 'brand' | 'modules' | 'settings' | 'help' | 'menu' | 'collapse' | 'expand' | 'close';
const SIDEBAR_PREFERENCE_KEY = 'didrah.ui.sidebar-collapsed.v1';
const SIDEBAR_PREFERENCE_EVENT = 'didrah:sidebar-preference-change';
let sidebarPreferenceFallback = false;

function subscribeSidebarPreference(onChange: () => void) {
  window.addEventListener('storage', onChange);
  window.addEventListener(SIDEBAR_PREFERENCE_EVENT, onChange);
  return () => {
    window.removeEventListener('storage', onChange);
    window.removeEventListener(SIDEBAR_PREFERENCE_EVENT, onChange);
  };
}

function getSidebarPreferenceSnapshot() {
  try { return window.localStorage.getItem(SIDEBAR_PREFERENCE_KEY) === 'true'; } catch { return sidebarPreferenceFallback; }
}

function getSidebarPreferenceServerSnapshot() { return false; }

function subscribeMobileViewport(onChange: () => void) {
  const query = window.matchMedia('(max-width: 900px)');
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

function getMobileViewportSnapshot() { return window.matchMedia('(max-width: 900px)').matches; }
function getMobileViewportServerSnapshot() { return false; }

function NavigationIcon({ name }: { name: IconName }) {
  const paths: Record<IconName, ReactNode> = {
    overview: <><rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"/></>,
    projects: <><path d="M4 7.5h6l2 2h8v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5z"/><path d="M4 7.5V6a1.5 1.5 0 0 1 1.5-1.5h4l2 2H18A1.5 1.5 0 0 1 19.5 8"/></>,
    decisions: <><path d="M7 4.5h10A1.5 1.5 0 0 1 18.5 6v14l-6.5-3-6.5 3V6A1.5 1.5 0 0 1 7 4.5Z"/><path d="m9 10 2 2 4-4"/></>,
    files: <><path d="M6.5 3.5h7l4 4v13h-11a1.5 1.5 0 0 1-1.5-1.5V5a1.5 1.5 0 0 1 1.5-1.5Z"/><path d="M13.5 3.5v4h4M8 12h7M8 15.5h7"/></>,
    brand: <><path d="M12 3 20 8v8l-8 5-8-5V8z"/><circle cx="12" cy="12" r="2.5"/></>,
    modules: <><path d="m12 3 9 5-9 5-9-5z"/><path d="m3 12 9 5 9-5M3 16l9 5 9-5"/></>,
    settings: <><path d="M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z"/><path d="m19.4 15 .1.1 1.1.9-1.1 1.9-1.4-.5a7.7 7.7 0 0 1-1.5.9l-.3 1.5h-2.2l-.3-1.5a7.7 7.7 0 0 1-1.5-.9l-1.4.5-1.1-1.9 1.1-.9a7 7 0 0 1 0-1.8l-1.1-.9 1.1-1.9 1.4.5a7.7 7.7 0 0 1 1.5-.9l.3-1.5h2.2l.3 1.5a7.7 7.7 0 0 1 1.5.9l1.4-.5 1.1 1.9-1.1.9a7 7 0 0 1 0 1.7Z"/></>,
    help: <><circle cx="12" cy="12" r="9"/><path d="M9.7 9a2.4 2.4 0 1 1 4.1 1.7c-1.1 1.1-1.8 1.3-1.8 2.8M12 17h.01"/></>,
    menu: <><path d="M4 6h16M4 12h16M4 18h16"/></>,
    collapse: <><path d="m14.5 5-7 7 7 7"/><path d="M20 4v16"/></>,
    expand: <><path d="m9.5 5 7 7-7 7"/><path d="M4 4v16"/></>,
    close: <><path d="m6 6 12 12M18 6 6 18"/></>,
  };
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const isProjectRoute = pathname.startsWith('/projects');
  const pageLabel = pathname === '/' ? 'نمای کلی' : isProjectRoute ? 'فضای پروژه‌ها' : 'دیدراه';
  const collapsed = useSyncExternalStore(subscribeSidebarPreference, getSidebarPreferenceSnapshot, getSidebarPreferenceServerSnapshot);
  const isMobile = useSyncExternalStore(subscribeMobileViewport, getMobileViewportSnapshot, getMobileViewportServerSnapshot);
  const collapsedRail = collapsed && !isMobile;
  const [mobileOpen, setMobileOpen] = useState(false);
  const [futureModulesOpen, setFutureModulesOpen] = useState(false);
  const mobileTriggerRef = useRef<HTMLButtonElement>(null);
  const futureModulesTriggerRef = useRef<HTMLButtonElement>(null);
  const sidebarRef = useRef<HTMLElement>(null);
  const storedFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!mobileOpen) return;
    storedFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    sidebarRef.current?.querySelector<HTMLElement>('a, button')?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileOpen(false);
      if (event.key !== 'Tab' || !sidebarRef.current) return;
      const items = [...sidebarRef.current.querySelectorAll<HTMLElement>('a[href], button:not(:disabled), [tabindex="0"]')].filter(item => item.getClientRects().length > 0 && window.getComputedStyle(item).visibility !== 'hidden');
      if (!items.length) return;
      const first = items[0]; const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', onKeyDown);
      if (storedFocusRef.current?.isConnected) storedFocusRef.current.focus();
    };
  }, [mobileOpen]);

  useEffect(() => {
    if (!collapsedRail || !futureModulesOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setFutureModulesOpen(false);
      futureModulesTriggerRef.current?.focus();
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [collapsedRail, futureModulesOpen]);

  function toggleCollapsed() {
    const next = !collapsed;
    sidebarPreferenceFallback = next;
    try {
      window.localStorage.setItem(SIDEBAR_PREFERENCE_KEY, String(next));
    } catch { /* The preference remains active for this page session. */ }
    window.dispatchEvent(new Event(SIDEBAR_PREFERENCE_EVENT));
  }

  return <div className="app-shell" data-sidebar-collapsed={collapsedRail ? 'true' : 'false'}>
    <a href="#main-content" className="skip-link">رفتن به محتوای اصلی</a>
    {mobileOpen && <button className="sidebar-backdrop" type="button" onClick={() => setMobileOpen(false)} aria-label="بستن منوی ناوبری"/>}
    <aside ref={sidebarRef} className="sidebar" aria-label="ناوبری اصلی" data-mobile-open={mobileOpen ? 'true' : 'false'}>
      <div className="sidebar-top-row">
        <Link className="brand" href="/" aria-label="دیدراه، صفحه اصلی" onClick={() => setMobileOpen(false)}>
          <span className="brand-mark" aria-hidden="true"><span>د</span><i/></span>
          <span className="brand-copy">دیدراه<small>تصمیم‌سازی راهبردی</small></span>
        </Link>
        <button className="sidebar-toggle desktop-sidebar-toggle" type="button" onClick={toggleCollapsed} aria-label={collapsed ? 'بازکردن نوار ناوبری' : 'جمع‌کردن نوار ناوبری'} aria-expanded={!collapsed} aria-controls="primary-navigation" title={collapsed ? 'بازکردن نوار ناوبری' : 'جمع‌کردن نوار ناوبری'}><NavigationIcon name={collapsed ? 'expand' : 'collapse'}/></button>
        <button className="sidebar-toggle mobile-sidebar-close" type="button" onClick={() => setMobileOpen(false)} aria-label="بستن منوی ناوبری"><NavigationIcon name="close"/></button>
      </div>

      <div className="nav-label">فضای کاری</div>
      <nav className="nav-links" id="primary-navigation" aria-label="صفحه‌های اصلی">
        <Link href="/" className={`nav-link ${pathname === '/' ? 'nav-link-active' : ''}`} aria-label="نمای مدیریتی" data-tooltip="نمای مدیریتی" aria-current={pathname === '/' ? 'page' : undefined} onClick={() => setMobileOpen(false)}>
          <NavigationIcon name="overview"/><span>نمای مدیریتی</span>
        </Link>
        <Link href="/projects" className={`nav-link ${isProjectRoute ? 'nav-link-active' : ''}`} aria-label="پروژه‌ها" data-tooltip="پروژه‌ها" aria-current={isProjectRoute ? 'page' : undefined} onClick={() => setMobileOpen(false)}>
          <NavigationIcon name="projects"/><span>پروژه‌ها</span>
        </Link>
        <Link href="/#recent-decisions" className="nav-link" aria-label="تصمیم‌های مدیر" data-tooltip="تصمیم‌های مدیر" onClick={() => setMobileOpen(false)}>
          <NavigationIcon name="decisions"/><span>تصمیم‌های مدیر</span>
        </Link>
        <Link href="/projects" className="nav-link" aria-label="داده‌ها و فایل‌ها، از داخل پروژه‌ها" data-tooltip="داده‌ها و فایل‌ها · در پروژه‌ها" onClick={() => setMobileOpen(false)}>
          <NavigationIcon name="files"/><span>داده‌ها و فایل‌ها</span><small>در پروژه‌ها</small>
        </Link>
      </nav>

      <div className="nav-label available-module-heading">مسیر فعال</div>
      <nav className="nav-links mvp-module-links" aria-label="مسیر فعال راهبردی">
        {strategyPaths.filter(path => path.type === 'mvp').map(path => <Link href="/projects" className="nav-link module-link module-link-active" aria-label={`${path.name}، فعال در نسخه MVP`} data-tooltip={`${path.name} · فعال در نسخه MVP`} key={path.id} onClick={() => setMobileOpen(false)}>
          <NavigationIcon name="brand"/><span className="module-link-copy">{path.name}<small>فعال در نسخه MVP</small></span><span className="module-status mvp-badge">MVP</span>
        </Link>)}
      </nav>

      <div className="future-modules-heading"><span className="nav-label module-nav-label">مسیرهای آینده</span><button ref={futureModulesTriggerRef} type="button" className="future-modules-toggle" onClick={() => setFutureModulesOpen(value => !value)} aria-expanded={futureModulesOpen} aria-controls={collapsedRail ? 'future-module-popover' : 'future-module-list'} aria-label={futureModulesOpen ? 'بستن مسیرهای آینده' : 'نمایش مسیرهای آینده'} data-tooltip="مسیرهای راهبردی آینده؛ هنوز در دسترس نیستند"><NavigationIcon name="modules"/><span aria-hidden="true">⌄</span></button>
        <section className="module-popover" id="future-module-popover" aria-label="مسیرهای راهبردی آینده" hidden={!collapsedRail || !futureModulesOpen}>
          <div className="module-popover-heading"><strong>مسیرهای آینده</strong><button type="button" aria-label="بستن فهرست مسیرهای آینده" onClick={() => setFutureModulesOpen(false)}><NavigationIcon name="close"/></button></div>
          <p>این ماژول‌ها هنوز در دسترس نیستند.</p>
          <ul>{strategyPaths.filter(path => path.type !== 'mvp').map(path => <li key={path.id}>{path.name}<small>به‌زودی</small></li>)}</ul>
        </section>
      </div>
      <nav className="nav-links module-links" id="future-module-list" aria-label="مسیرهای راهبردی آینده" hidden={!futureModulesOpen || collapsedRail}>
        {strategyPaths.filter(path => path.type !== 'mvp').map(path => <div className="nav-link module-link module-disabled" aria-disabled="true" aria-label={`${path.name}، به‌زودی و هنوز در دسترس نیست`} data-tooltip={`${path.name} · به‌زودی`} key={path.id}>
          <NavigationIcon name="brand"/><span className="module-link-copy">{path.name}<small>به‌زودی · در دسترس نیست</small></span>
        </div>)}
      </nav>
      <div className="sidebar-secondary">
        <div className="nav-label">راهنما و تنظیمات</div>
        <span className="nav-link module-disabled" role="note" tabIndex={0} aria-label="تنظیمات، به‌زودی" data-tooltip="تنظیمات · به‌زودی"><NavigationIcon name="settings"/><span>تنظیمات</span><small>به‌زودی</small></span>
        <span className="nav-link module-disabled" role="note" tabIndex={0} aria-label="راهنما، به‌زودی" data-tooltip="راهنما · به‌زودی"><NavigationIcon name="help"/><span>راهنما</span><small>به‌زودی</small></span>
      </div>

      <div className="sidebar-foot"><span className="sidebar-foot-mark" aria-hidden="true">●</span><span><strong>دیدراه</strong><small>{isBackendModeEnabled ? 'داده پروژه · حالت API' : 'حالت ذخیره محلی'}</small></span><span className="sidebar-version">MVP</span></div>
    </aside>

    <div className="main-column">
      <header className="topbar">
        <button ref={mobileTriggerRef} className="mobile-menu-button" type="button" onClick={() => setMobileOpen(true)} aria-label="بازکردن منوی ناوبری" aria-expanded={mobileOpen} aria-controls="primary-navigation"><NavigationIcon name="menu"/></button>
        <div className="breadcrumb" aria-label="موقعیت فعلی"><span>دیدراه</span><span aria-hidden="true">/</span><strong>{pageLabel}</strong></div>
        <div className="topbar-actions">{isBackendModeEnabled && <details>
          <summary>ورود با توکن</summary>
          <form onSubmit={event => {
            event.preventDefault();
            const token = String(new FormData(event.currentTarget).get('token') ?? '').trim();
            try {
              if (token) sessionStorage.setItem(apiTokenStorageKey, token);
              else sessionStorage.removeItem(apiTokenStorageKey);
              window.location.reload();
            } catch {
              window.alert('ذخیره توکن در این مرورگر در دسترس نیست.');
            }
          }}>
            <label>توکن دسترسی <input name="token" type="password" autoComplete="off" maxLength={1000}/></label>
            <button type="submit">ورود / خروج با ورودی خالی</button>
          </form>
        </details>}<span className="environment-chip" title={isBackendModeEnabled ? 'داده‌های پروژه از API دریافت می‌شوند' : 'پروژه‌ها در این مرورگر ذخیره می‌شوند'}><i aria-hidden="true"/>{isBackendModeEnabled ? 'فضای پروژه متصل' : 'ذخیره محلی'}</span><span className="header-context">استراتژی برند <NavigationIcon name="brand"/></span></div>
      </header>
      <main className="main-content" id="main-content" tabIndex={-1}>{children}</main>
      <footer className="footer"><span>دیدراه</span><span>پشتیبان تصمیم راهبردی · نسخه MVP</span></footer>
    </div>
  </div>;
}
