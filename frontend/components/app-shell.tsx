'use client';

import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useSyncExternalStore, type ReactNode } from 'react';
import { apiTokenStorageKey } from '@/lib/api-http';
import { isBackendModeEnabled } from '@/lib/project-api';

const themeEvent = 'didrah-theme-change';
function subscribeTheme(listener: () => void) {
  const scheme = window.matchMedia('(prefers-color-scheme: dark)');
  function sync() {
    try {
      if (['light', 'dark'].includes(localStorage.getItem('didrah-theme') ?? '')) {
        const saved = localStorage.getItem('didrah-theme');
        if (saved) document.documentElement.dataset.theme = saved;
        listener();
        return;
      }
    } catch { /* The browser preference is still available. */ }
    document.documentElement.dataset.theme = scheme.matches ? 'dark' : 'light';
    listener();
  }
  window.addEventListener(themeEvent, listener);
  window.addEventListener('storage', sync);
  scheme.addEventListener('change', sync);
  return () => {
    window.removeEventListener(themeEvent, listener);
    window.removeEventListener('storage', sync);
    scheme.removeEventListener('change', sync);
  };
}
function isDark() { return document.documentElement.dataset.theme === 'dark'; }
function lightServerTheme() { return false; }

export function AccessTokenField() {
  return isBackendModeEnabled && <details className="handoff-access">
            <summary>دسترسی</summary>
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
              <button type="submit" className="secondary-button">ورود / خروج با ورودی خالی</button>
            </form>
          </details>;
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const projectPath = pathname.startsWith('/projects/') ? pathname.split('/').slice(0, 3).join('/') : null;
  const dark = useSyncExternalStore(subscribeTheme, isDark, lightServerTheme);
  function toggleTheme() {
    const next = dark ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('didrah-theme', next); } catch { /* The current page keeps its theme. */ }
    window.dispatchEvent(new Event(themeEvent));
  }

  const portRoute = /^\/projects\/[^/]+\/(desk|ledger|map|sources|questions)(?:\/|$)/.test(pathname)
    || pathname.startsWith('/didrah-preview');
  if (portRoute) return <div className="didrah-port">{children}</div>;

  return <div className="handoff-shell">
    <a href="#main-content" className="skip-link">رفتن به محتوای اصلی</a>
    <header className="handoff-header">
      <div className="handoff-header-inner">
        <Link className="handoff-brand" href="/" aria-label="دیدراه، میز کار">
          <Image src={dark ? '/brand/mark-dark.svg' : '/brand/mark-light.svg'} width={32} height={32} alt=""/>
          <span>دیدراه</span>
        </Link>
        <nav className="handoff-main-nav" aria-label="ناوبری اصلی">
          <Link href="/" aria-current={pathname === '/' ? 'page' : undefined}>میز کار</Link>
          <Link href="/projects" aria-current={pathname.startsWith('/projects') ? 'page' : undefined}>پروژه‌ها</Link>
          <Link href={projectPath ? projectPath + '?stage=evidence' : '/projects'}>منابع داده</Link>
          <Link href={projectPath ? projectPath + '?stage=history' : '/#recent-decisions'}>دفتر تصمیم‌ها</Link>
        </nav>
        <div className="handoff-header-actions">
          <AccessTokenField/>
          <button type="button" className="handoff-theme" onClick={toggleTheme} aria-pressed={dark}
            aria-label={dark ? 'رفتن به حالت روشن' : 'رفتن به حالت تیره'} title={dark ? 'حالت روشن' : 'حالت تیره'}>
            <span aria-hidden="true">{dark ? '☀' : '☾'}</span>
          </button>
        </div>
      </div>
    </header>
    <main id="main-content" className="handoff-main" tabIndex={-1}>{children}</main>
  </div>;
}
