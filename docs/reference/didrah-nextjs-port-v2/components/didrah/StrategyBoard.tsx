import type { ReactNode } from "react";
import type { Domain, DomainId, Stage } from "@/lib/didrah/types";
import { fa } from "@/lib/didrah/format";
import { stages } from "./NextStep";

export interface BoardCard {
  id: string;
  domainId: DomainId;
  stage: Stage;
  title: string;
  /** current: the question being worked on now; done: decided or approved; review: needs review; saved: waiting for its domain */
  tone: "current" | "done" | "review" | "saved";
  badges?: ReactNode;
  action?: ReactNode;
  onOpen?: () => void;
}

const toneClass: Record<BoardCard["tone"], string> = {
  current: "border-[1.5px] border-ai ring-4 ring-ai-soft",
  done: "border-verified",
  review: "border-attention",
  saved: "border-line",
};

/**
 * The whole strategy on one wall: domains as rows (in the order decisions flow),
 * the four stages as columns, every question or output placed where it stands.
 * Domains that do not run yet are hatched and say so.
 */
export function StrategyBoard({ domains, cards }: { domains: Domain[]; cards: BoardCard[] }) {
  return (
    <div className="overflow-x-auto rounded-frame border border-line bg-card">
      <div role="table" aria-label="نقشه استراتژی: حوزه‌ها و مراحل" className="grid min-w-[880px] grid-cols-[160px_repeat(4,minmax(0,1fr))]">
        <div role="row" className="contents">
          <div role="columnheader" className="border-b border-line bg-raised p-3 text-label font-bold">حوزه</div>
          {stages.map((s, i) => (
            <div role="columnheader" key={s.id} className="border-b border-s border-line bg-raised p-3">
              <div className="text-label font-bold">{fa(i + 1)}. {s.label}</div>
              <div className="text-[12px] text-muted">{s.hint}</div>
            </div>
          ))}
        </div>
        {domains.map((d, r) => {
          const live = d.availability === "live";
          const last = r === domains.length - 1;
          const hatch = live ? "" : "hatch-quiet";
          return (
            <div role="row" key={d.id} className="contents">
              <div role="rowheader" className={`p-3 ${last ? "" : "border-b"} border-line ${hatch}`}>
                <div className="text-label font-bold">{d.name}</div>
                <div className={`text-[12px] ${live ? "font-semibold text-ai" : "text-muted"}`}>{live ? "فعال" : "پیش‌نمایش · هنوز فعال نیست"}</div>
              </div>
              {stages.map((s) => (
                <div role="cell" key={s.id} className={`grid min-h-24 content-start gap-2 border-s border-line p-2.5 ${last ? "" : "border-b"} ${hatch}`}>
                  {cards.filter((c) => c.domainId === d.id && c.stage === s.id).map((c) => (
                    <div key={c.id} className={`rounded-card border bg-card p-3 text-label ${toneClass[c.tone]}`}>
                      {c.onOpen ? <button type="button" onClick={c.onOpen} className="press text-start font-semibold leading-relaxed hover:text-ai">{c.title}</button> : <div className="font-semibold leading-relaxed">{c.title}</div>}
                      {c.badges && <div className="mt-1.5 flex flex-wrap gap-1.5">{c.badges}</div>}
                      {c.action && <div className="mt-2">{c.action}</div>}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function Badge({ tone = "neutral", children }: { tone?: "neutral" | "attention" | "human" | "verified" | "ai"; children: ReactNode }) {
  const cls = { neutral: "border-line text-muted", attention: "border-attention bg-attention-soft text-attention font-semibold", human: "border-human text-human font-semibold", verified: "border-verified text-verified", ai: "border-ai text-ai" }[tone];
  return <span className={`inline-flex items-center rounded-full border px-2 py-px text-[12px] ${cls}`}>{children}</span>;
}
