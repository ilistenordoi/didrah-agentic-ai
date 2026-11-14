import type { Metadata } from 'next';
import './globals.css';
import { AppShell } from '@/components/app-shell';

export const metadata: Metadata = { title: 'دیدراه | تصمیم‌سازی راهبردی', description: 'فضای مدیریت و تصمیم‌سازی راهبردی دیدراه' };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="fa" dir="rtl"><body><AppShell>{children}</AppShell></body></html>;
}
