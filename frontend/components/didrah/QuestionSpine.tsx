import type { Run, SpineItem, SpineSection } from "@/lib/didrah/types";
import { fa } from "@/lib/didrah/format";
import { Icon, type IconName } from "./Icon";
import { stages } from "./NextStep";
import { runStateLabel } from "./RunStatus";

const statusIcon: Record<SpineItem["status"], { icon: IconName; cls: string }> = {
  done: { icon: "done", cls: "text-verified" },
  open: { icon: "ring", cls: "text-faint" },
  attention: { icon: "warn", cls: "text-attention" },
  yours: { icon: "pen", cls: "text-human" },
  locked: { icon: "lock", cls: "text-faint" },
};

function Item({ it, on, onSelect }: { it: SpineItem; on: boolean; onSelect: (id: SpineSection) => void }) {
  const s = statusIcon[it.status];
  return (
    <li className="max-lg:shrink-0">
      <button
        type="button"
        onClick={() => onSelect(it.id)}
        aria-current={on ? "page" : undefined}
        className={`press flex min-h-10 w-full items-center gap-2.5 rounded-control px-3 text-start ${on ? "bg-ai-soft font-semibold text-ai" : "text-ink-2 hover:bg-ink/5"}`}
      >
        <Icon name={it.id === "overview" ? "arrow" : s.icon} size={17} className={it.id === "overview" ? "text-ai" : on && it.status === "open" ? "text-ai" : s.cls} />
        <span className="whitespace-nowrap">{it.label}</span>
        {it.meta && <small className={`ms-auto whitespace-nowrap ps-2 text-[13px] ${it.status === "attention" ? "font-semibold text-attention" : it.status === "yours" ? "font-semibold text-human" : "text-muted"}`}>{it.meta}</small>}
      </button>
    </li>
  );
}

/**
 * Section navigation for one question, grouped under the four plain-language stages.
 * The stages explain the order; every section stays one click away (non-linear).
 */
export function QuestionSpine({ items, active, onSelect, run, onOpenHistory }: {
  items: SpineItem[];
  active: SpineSection;
  onSelect: (id: SpineSection) => void;
  run: Run | null;
  onOpenHistory?: () => void;
}) {
  const overview = items.find((i) => i.id === "overview");
  return (
    <nav aria-label="بخش‌های این پرسش" className="flex flex-col gap-1">
      {/* phone and tablet: one scrolling row */}
      <ul className="flex gap-0.5 overflow-x-auto lg:hidden">
        {items.map((it) => <Item key={it.id} it={it} on={it.id === active} onSelect={onSelect} />)}
      </ul>
      {/* desk: grouped by stage */}
      <div className="max-lg:hidden">
        {overview && <ul><Item it={overview} on={active === "overview"} onSelect={onSelect} /></ul>}
        {stages.map((st, i) => {
          const group = items.filter((it) => it.stage === st.id);
          if (!group.length) return null;
          const done = group.every((g) => g.status === "done");
          return (
            <div key={st.id} className="mt-4">
              <div className="flex items-baseline gap-2 px-3 pb-1">
                <span className={`grid size-5 shrink-0 place-items-center rounded-full text-[11px] font-bold ${done ? "bg-verified text-on-accent" : "bg-line text-ink-2"}`}>{done ? "✓" : fa(i + 1)}</span>
                <span className="text-label font-bold text-ink-2">{st.label}</span>
              </div>
              <div className="px-3 pb-1 ps-10 text-[12px] leading-snug text-muted">{st.hint}</div>
              <ul className="grid gap-0.5">{group.map((it) => <Item key={it.id} it={it} on={it.id === active} onSelect={onSelect} />)}</ul>
            </div>
          );
        })}
      </div>
      {run && <div className="mt-6 border-t border-line px-3 pt-3 text-label text-muted max-lg:hidden">
        <div>اجرای {fa(run.number)} · {run.startedAt}</div>
        <div className={run.state === "failed" ? "font-semibold text-danger" : run.state === "partial" ? "text-attention" : ""}>{runStateLabel[run.state]}{run.limitations.length > 0 && run.state === "complete_limited" ? ` · ${fa(run.limitations.length)} محدودیت` : ""}</div>
        {onOpenHistory && <button type="button" onClick={onOpenHistory} className="press mt-1 rounded-control text-ai hover:underline">تاریخچه اجراها</button>}
      </div>}
    </nav>
  );
}
