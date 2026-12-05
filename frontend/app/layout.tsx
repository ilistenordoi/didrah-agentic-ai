import type { Metadata } from 'next';
import './globals.css';
import './handoff-tokens.css';
import './handoff.css';
import { AppShell } from '@/components/app-shell';

const initializeTheme = `(() => {
  let saved;
  try { saved = localStorage.getItem('didrah-theme'); } catch {}
  document.documentElement.dataset.theme = saved === 'light' || saved === 'dark'
    ? saved : matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
})();`;

export const metadata: Metadata = {
  title: 'دیدراه | تصمیم‌سازی راهبردی',
  description: 'فضای مدیریت و تصمیم‌سازی راهبردی دیدراه',
  icons: { icon: '/didrah-favicon.svg' },
};
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="fa" dir="rtl" suppressHydrationWarning>
    <head>
      <script dangerouslySetInnerHTML={{ __html: initializeTheme }}/>
      {/* JetBrains Mono is used by the port for identifiers. */}
      {/* eslint-disable-next-line @next/next/no-page-custom-font */}
      <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500&amp;display=swap"/>
    </head>
    <body><AppShell>{children}</AppShell></body>
  </html>;
}
