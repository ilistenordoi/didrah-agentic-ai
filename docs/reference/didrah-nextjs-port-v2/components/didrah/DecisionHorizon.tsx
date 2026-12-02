import type { ReactNode } from "react";

export interface HorizonEvent {
  id: string;
  /** Day of the solar year, 1–365. */
  day: number;
  date: string;
  kind: "decision" | "approved" | "derived" | "active";
  title: string;
  meta?: ReactNode;
  onOpen?: () => void;
}

const dot: Record<HorizonEvent["kind"], string> = {
  decision: "bg-human",
  approved: "bg-verified",
  derived: "bg-line-2",
  active: "bg-ai ring-4 ring-ai-soft",
};

/**
 * Decisions on a line through time, read right to left (RTL: earlier is on the right).
 * Only real, dated events. Labels alternate above and below the line in two lanes so close
 * events never overlap. Below 720px the line scrolls sideways inside its card.
 */
export function DecisionHorizon({ events, today, from, to, months }: {
  events: HorizonEvent[];
  today: number;
  from: number;
  to: number;
  months: Array<{ day: number; label: string }>;
}) {
  const pos = (day: number) => `${((day - from) / (to - from)) * 100}%`;
  const sorted = [...events].sort((a, b) => a.day - b.day);
  const LINE = 172;
  const lane = [{ up: true, len: 26 }, { up: false, len: 26 }, { up: true, len: 104 }, { up: false, len: 104 }];
  return (
    <div className="overflow-x-auto rounded-frame border border-line bg-card px-5 py-4">
      <div className="relative min-w-[720px]" style={{ height: LINE * 2 + 10 }}>
        <div className="absolute inset-x-0 border-t-2 border-line-2" style={{ top: LINE }} />
        {months.map((m) => (
          <div key={m.label} className="absolute translate-x-1/2 text-[11.5px] text-faint" style={{ right: pos(m.day), top: LINE + 8 }}>{m.label}</div>
        ))}
        <div className="absolute border-s-2 border-dashed border-ai" style={{ right: pos(today), top: 18, bottom: 6 }}>
          <span className="absolute -top-5 translate-x-1/2 whitespace-nowrap text-[12px] font-bold text-ai" style={{ right: 0 }}>امروز</span>
        </div>
        {sorted.map((e, i) => {
          const l = lane[i % lane.length]!;
          const stemTop = l.up ? LINE - l.len : LINE;
          return (
            <div key={e.id}>
              <span aria-hidden className="absolute w-px bg-line-2" style={{ right: pos(e.day), top: stemTop, height: l.len }} />
              <span aria-hidden className={`absolute size-3.5 translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-card ${dot[e.kind]}`} style={{ right: pos(e.day), top: LINE }} />
              <div className="absolute w-[190px] translate-x-1/2 text-center text-label leading-snug" style={{ right: pos(e.day), ...(l.up ? { bottom: LINE * 2 + 10 - (LINE - l.len) } : { top: LINE + l.len }) }}>
                <div className={`rounded-control border bg-card px-2 py-1.5 ${e.kind === "active" ? "border-ai" : "border-line"}`}>
                  {e.kind === "decision" && <span className="mb-0.5 inline-block rounded-tag border border-human px-1.5 text-[11.5px] font-bold text-human">تصمیم شما</span>}
                  {e.onOpen ? <button type="button" onClick={e.onOpen} className="press block w-full font-semibold hover:text-ai">{e.title}</button> : <div className="font-semibold">{e.title}</div>}
                  <div className="text-[12px] text-muted">{e.date}{e.meta ? <> · {e.meta}</> : null}</div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
