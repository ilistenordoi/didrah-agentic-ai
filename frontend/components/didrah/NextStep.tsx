import type { ReactNode } from "react";
import type { Stage } from "@/lib/didrah/types";
import { fa } from "@/lib/didrah/format";
import { Icon, type IconName } from "./Icon";

export const stages: Array<{ id: Stage; label: string; hint: string }> = [
  { id: "frame", label: "طرح پرسش", hint: "دقیقاً درباره چه چیزی تصمیم می‌گیریم" },
  { id: "ground", label: "داده‌ها", hint: "داده‌ها چه می‌گویند و کجا مبهم‌اند" },
  { id: "weigh", label: "سنجش گزینه‌ها", hint: "پشتوانه هر گزینه چیست" },
  { id: "commit", label: "تصمیم", hint: "انتخاب نهایی، به نام شما" },
];

export type StageState = "done" | "current" | "todo";

/** Four-stage progress. Purely a reading aid; every stage stays clickable. */
export function StageProgress({ states, onSelect, className = "" }: { states: Record<Stage, StageState>; onSelect?: (s: Stage) => void; className?: string }) {
  return (
    <ol aria-label="مراحل این پرسش" className={`grid grid-cols-4 gap-1.5 ${className}`}>
      {stages.map((s, i) => {
        const st = states[s.id];
        return (
          <li key={s.id}>
            <button type="button" onClick={() => onSelect?.(s.id)} aria-current={st === "current" ? "step" : undefined} className="press group grid w-full gap-1.5 rounded-control p-1 text-start">
              <span className={`block h-1.5 rounded-full ${st === "done" ? "bg-verified" : st === "current" ? "bg-ai" : "bg-line"}`} />
              <span className={`text-label ${st === "current" ? "font-bold text-ai" : st === "done" ? "text-ink-2" : "text-muted"} group-hover:underline`}>
                {st === "done" ? "✓ " : `${fa(i + 1)}. `}{s.label}
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

type Tone = "attention" | "ai" | "human" | "verified" | "danger";
const toneClass: Record<Tone, { eyebrow: string; ring: string; icon: IconName }> = {
  attention: { eyebrow: "text-attention", ring: "border-attention", icon: "warn" },
  danger: { eyebrow: "text-danger", ring: "border-danger", icon: "warn" },
  ai: { eyebrow: "text-ai", ring: "border-ai", icon: "arrow" },
  human: { eyebrow: "text-human", ring: "border-human", icon: "pen" },
  verified: { eyebrow: "text-verified", ring: "border-line", icon: "done" },
};

/**
 * The one thing to do next, with why it matters. Shown large on the question overview
 * and as a slim bar on other sections when the step lives elsewhere.
 */
export function NextStepCard({ tone, eyebrow, title, why, after, children, variant = "focus", onOpen }: {
  tone: Tone;
  eyebrow: string;
  title: ReactNode;
  why?: ReactNode;
  after?: string;
  children?: ReactNode;
  variant?: "focus" | "bar";
  onOpen?: () => void;
}) {
  const t = toneClass[tone];
  if (variant === "bar")
    return (
      <div className={`flex flex-wrap items-center gap-x-3 gap-y-1 rounded-card border bg-card px-4 py-2.5 ${t.ring}`}>
        <span className={`inline-flex items-center gap-1.5 text-label font-bold ${t.eyebrow}`}><Icon name={t.icon} size={14} />قدم بعدی</span>
        <span className="min-w-0 grow text-label text-ink-2">{title}</span>
        {onOpen && <button type="button" onClick={onOpen} className="press rounded-control px-2.5 py-1 text-label font-semibold text-ai hover:bg-ai-soft">مشاهده ←</button>}
      </div>
    );
  return (
    <section aria-label="قدم بعدی" aria-live="polite" className={`announce rounded-focus border-[1.5px] bg-card p-5 md:p-6 ${t.ring}`}>
      <div className={`flex items-center gap-1.5 text-label font-bold ${t.eyebrow}`}><Icon name={t.icon} size={14} />{eyebrow}</div>
      <div className="mt-2 font-display text-[19px] font-bold leading-[1.7] text-ink md:text-[21px]">{title}</div>
      {children && <div className="mt-4 flex flex-wrap gap-2.5">{children}</div>}
      {why && <p className="mt-4 text-label text-muted">{why}</p>}
      {after && <p className="mt-1 text-label text-ink-2">{after}</p>}
    </section>
  );
}
