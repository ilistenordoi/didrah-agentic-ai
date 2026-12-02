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
  icons: { icon: '/brand/favicon.svg' },
};
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="fa" dir="rtl" suppressHydrationWarning>
    <head><script dangerouslySetInnerHTML={{ __html: initializeTheme }}/></head>
    <body><AppShell>{children}</AppShell></body>
  </html>;
}
