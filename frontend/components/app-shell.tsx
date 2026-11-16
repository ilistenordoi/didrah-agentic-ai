'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { strategyPaths } from '@/lib/projects';

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const isProjectRoute = pathname.startsWith('/projects');
  return <div className="app-shell">
    <aside className="sidebar" aria-label="ناوبری اصلی">
      <Link className="brand" href="/" aria-label="دیدراه، صفحه اصلی"><span className="brand-mark" aria-hidden="true">د</span><span>دیدراه<small>پشتیبان تصمیم راهبردی</small></span></Link>
      <div className="nav-label">مدیریت</div>
      <nav className="nav-links" aria-label="صفحه‌ها">
        <Link href="/" className={'nav-link ' + (pathname === '/' ? 'nav-link-active' : '')} aria-current={pathname === '/' ? 'page' : undefined}><span aria-hidden="true">⌂</span> نمای کلی</Link>
        <Link href="/projects" className={'nav-link ' + (isProjectRoute ? 'nav-link-active' : '')} aria-current={isProjectRoute ? 'page' : undefined}><span aria-hidden="true">▤</span> پروژه‌ها</Link>
      </nav>
      <div className="nav-label module-nav-label">مسیرهای راهبردی</div>
      <nav className="nav-links module-links" aria-label="مسیرهای راهبردی">
        {strategyPaths.map(path => path.type === 'mvp'
          ? <Link href="/projects#brand-strategy" className="nav-link module-link" key={path.id}>
              <span aria-hidden="true">◈</span><span className="module-link-copy">{path.name}<small>فعال · در فضای پروژه‌ها</small></span><span className="module-status mvp-badge">MVP</span>
            </Link>
          : <div className="nav-link module-link module-disabled" aria-disabled="true" key={path.id}>
              <span aria-hidden="true">◇</span><span className="module-link-copy">{path.name}<small>دمو · هنوز در دسترس نیست</small></span>
            </div>)}
      </nav>
      <div className="sidebar-foot"><span className="status-dot"/> نسخه MVP <span className="sidebar-version">۰٫۱</span></div>
    </aside>
    <div className="main-column">
      <header className="topbar"><div><span className="topbar-kicker">فضای مدیریت راهبردی</span><strong>دیدراه</strong></div><span className="environment-chip">نسخه MVP</span></header>
      <main className="main-content">{children}</main>
      <footer className="footer">دیدراه · فضای تصمیم‌سازی راهبردی</footer>
    </div>
  </div>;
}
