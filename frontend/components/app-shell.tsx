import Link from 'next/link';
import type { ReactNode } from 'react';

export function AppShell({ children }: { children: ReactNode }) {
  return <div className="app-shell">
    <aside className="sidebar" aria-label="ناوبری اصلی">
      <Link className="brand" href="/" aria-label="دیدراه، صفحه اصلی"><span className="brand-mark">د</span><span>دیدراه<small>سامانه پشتیبان تصمیم راهبردی</small></span></Link>
      <div className="nav-label">فضای کاری</div>
      <nav className="nav-links">
        <Link href="/" className="nav-link"><span aria-hidden="true">⌂</span> نمای کلی</Link>
        <Link href="/projects" className="nav-link"><span aria-hidden="true">▤</span> پروژه‌ها</Link>
      </nav>
      <div className="sidebar-foot"><span className="status-dot"/> نسخه MVP <span className="sidebar-version">۰٫۱</span></div>
    </aside>
    <div className="main-column">
      <header className="topbar"><div><span className="topbar-kicker">فضای مدیریت راهبردی</span><strong>دیدراه</strong></div><span className="user-chip" aria-label="نسخه نمایشی">ن</span></header>
      <main className="main-content">{children}</main>
      <footer className="footer">دیدراه · فضای تصمیم‌سازی راهبردی</footer>
    </div>
  </div>;
}
