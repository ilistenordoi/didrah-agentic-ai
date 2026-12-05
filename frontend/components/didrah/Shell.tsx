"use client";

import { AccessTokenField } from "@/components/app-shell";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { BrandLockup } from "./Brand";
import { Icon, type IconName } from "./Icon";
import { SampleBadge } from "./ui";
import { useDidrahContext, useOptionalDidrahContext, type Route } from "./data/context";
import { useTheme } from "@/lib/didrah/theme";

const primaryNav: Array<{ route: Route; label: string; icon: IconName; match: (path: string) => boolean }> = [
  { route: "desk", label: "میز کار", icon: "desk", match: (p) => p.endsWith("/desk") || p.includes("/questions/") },
  { route: "library", label: "منابع داده", icon: "file", match: (p) => p.endsWith("/sources") },
  { route: "ledger", label: "دفتر تصمیم‌ها", icon: "ledger", match: (p) => p.endsWith("/ledger") },
  { route: "map", label: "نقشه استراتژی", icon: "map", match: (p) => p.endsWith("/map") },
];

/**
 * Workspace chrome: top bar (no side menu), main landmark and toast. The brief pages are chromeless because
 * they are read in meetings, on phones and on paper.
 */
export function DidrahShell({ children, banner }: { children: ReactNode; banner?: ReactNode }) {
  const pathname = usePathname();
  const context = useOptionalDidrahContext();
  const { project, state, dispatch, hrefFor } = context ?? {};
  const toast = state?.toast;
  const chromeless = pathname.endsWith("/brief");

  useEffect(() => {
    if (!toast || !dispatch) return;
    const t = window.setTimeout(() => dispatch({ type: "toast", text: null }), 3800);
    return () => window.clearTimeout(t);
  }, [toast, dispatch]);

  return (
    <div className="min-h-dvh">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:start-3 focus:top-3 focus:z-50 focus:rounded-control focus:bg-card focus:p-3">پرش به محتوای اصلی</a>
      {banner}
      {chromeless && !project?.isSample && <div className="no-print flex justify-end p-2"><AccessTokenField/></div>}
      {!chromeless && (
        <header className="no-print border-b border-line bg-card">
          <div className="mx-auto flex max-w-[1440px] flex-wrap items-center gap-x-6 gap-y-2 px-4 py-2.5 lg:px-6">
            <Link href={hrefFor?.("desk") ?? "/projects"} aria-label="دیدراه، میز کار" className="flex items-center"><BrandLockup size={30} /></Link>
            {project && (
              <div className="flex items-center gap-2 text-label text-muted">
                پروژه <b className="font-semibold text-ink">{project.name}</b>{project.isSample && <SampleBadge />}
              </div>
            )}
            <nav aria-label="بخش‌های پروژه" className="order-last -mx-1 flex w-full gap-1 overflow-x-auto md:order-none md:w-auto">
              {!project?.isSample && <Link href="/projects" className="px-3 py-2 text-label">پروژه‌ها</Link>}
              {hrefFor && primaryNav.map((n) => {
                const on = n.match(pathname);
                return (
                  <Link key={n.route} href={hrefFor(n.route)} aria-current={on ? "page" : undefined}
                    className={`press flex min-h-10 shrink-0 items-center gap-2 rounded-control px-3 text-[14px] ${on ? "bg-ai-soft font-semibold text-ai" : "text-ink-2 hover:bg-canvas"}`}>
                    <Icon name={n.icon} size={15} />{n.label}
                  </Link>
                );
              })}
            </nav>
            <div className="ms-auto flex items-center gap-3">
              <ThemeToggle />
              {!project?.isSample && <AccessTokenField/>}
              {project?.manager && (
                <span className="grid size-9 place-items-center rounded-full bg-human-soft text-label font-bold text-human" title={project.manager.name}>
                  {project.manager.initials}
                </span>
              )}
            </div>
          </div>
        </header>
      )}
      <main id="main">{children}</main>
      {toast && (
        <div role="status" className="no-print fixed inset-x-0 bottom-4 z-40 mx-auto w-[min(92vw,440px)] rounded-card bg-ink px-4 py-3 text-label text-canvas">
          {toast}
        </div>
      )}
    </div>
  );
}

export function ThemeToggle() {
  const [theme, setTheme] = useTheme();
  const dark = theme === "dark";
  return (
    <button type="button" onClick={() => setTheme(dark ? "light" : "dark")} aria-pressed={dark}
      className="press grid size-9 place-items-center rounded-full border border-line text-ink-2 hover:bg-canvas"
      title={dark ? "حالت روشن" : "حالت تیره"} aria-label={dark ? "رفتن به حالت روشن" : "رفتن به حالت تیره"}>
      <Icon name={dark ? "sun" : "moon"} size={16} />
    </button>
  );
}

/**
 * Loading, error and empty states around a screen. Errors are shown as they are: no sample data, no silent retry.
 * needsQuestion: the screen reads a question workspace, so a project with no questions gets an empty state instead.
 */
export function DidrahGate({ children, needsQuestion = true }: { children: ReactNode; needsQuestion?: boolean }) {
  const { status, project, derived, hrefFor, reload } = useDidrahContext();

  if (status.status === "error") {
    return (
      <Centered>
        <div role="alert" className="grid gap-3 rounded-card border border-danger bg-card p-5">
          <b className="flex items-center gap-2 text-danger"><Icon name="warn" size={16} />بارگذاری انجام نشد</b>
          <p className="text-ink-2">{status.message}</p>
          <p className="text-label text-muted">داده‌ای جایگزین نشان داده نمی‌شود. پس از رفع مشکل دوباره تلاش کنید.</p>
          <button type="button" onClick={reload} className="press justify-self-start rounded-control border border-line-2 bg-card px-3 py-2 text-label hover:bg-canvas">تلاش دوباره</button>
        </div>
      </Centered>
    );
  }
  if (status.status === "loading" || !project) {
    return <Centered><p role="status" aria-live="polite" className="text-muted">در حال بارگذاری…</p></Centered>;
  }
  if (needsQuestion && !derived) {
    return (
      <Centered>
        <div className="grid gap-3 rounded-card border border-line bg-card p-5">
          <b className="font-display text-ink">هنوز پرسشی در این پروژه نیست</b>
          <p className="text-ink-2">با یک پرسش راهبردی شروع کنید. دیدراه منابع داده را بررسی می‌کند و گزینه‌ها را با پشتوانه‌شان نشان می‌دهد.</p>
          <Link href={hrefFor("new")} className="press justify-self-start rounded-control bg-ai px-3 py-2 text-label font-semibold text-on-accent hover:bg-ai-strong">طرح پرسش تازه</Link>
        </div>
      </Centered>
    );
  }
  return <>{children}</>;
}

function Centered({ children }: { children: ReactNode }) {
  return <div className="mx-auto grid max-w-xl px-4 py-16">{children}</div>;
}
