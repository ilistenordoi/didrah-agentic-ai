import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";

/*
  Integration: merge into the repo's existing app/layout.tsx. Keep its auth/providers; add
  lang="fa" dir="rtl", suppressHydrationWarning on <html> (the theme script sets data-theme before
  React hydrates), the font links and the theme script below.
  Fonts: Vazirmatn (OFL) from Google Fonts. Do not bundle proprietary fonts.
*/
export const metadata: Metadata = {
  title: "دیدراه",
  icons: { icon: "/didrah-favicon.svg" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f5f1e8" },
    { media: "(prefers-color-scheme: dark)", color: "#131414" },
  ],
};

const themeScript = `try{var t=localStorage.getItem("didrah-theme");document.documentElement.dataset.theme=t==="dark"||t==="light"?t:(matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light")}catch(e){}`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="fa" dir="rtl" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link href="https://fonts.googleapis.com/css2?family=Vazirmatn:wght@400;500;600;700;800&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet" />
      </head>
      <body>{children}</body>
    </html>
  );
}
