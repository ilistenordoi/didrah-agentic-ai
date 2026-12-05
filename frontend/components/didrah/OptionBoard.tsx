import { createContext, use, type ReactNode } from "react";
import type { Criterion, StrategicOption } from "@/lib/didrah/types";
import { fa } from "@/lib/didrah/format";
import { TrustTag } from "./TrustTag";
import { Icon } from "./Icon";
import { Button } from "./ui";

/**
 * Compound component: options as columns, criteria as rows.
 * <OptionBoard.Root options={...}>
 *   <OptionBoard.Criterion criterion={...} onRate={...} />
 *   <OptionBoard.Actions chosenId={...} onChoose={...} />
 * </OptionBoard.Root>
 */
const Ctx = createContext<{ options: StrategicOption[] } | null>(null);
function useBoard() {
  const v = use(Ctx);
  if (!v) throw new Error("OptionBoard parts must be inside OptionBoard.Root");
  return v;
}

/** `onShowPath` adds "what does it stand on?" under each option; the path itself renders elsewhere (inspector). */
function Root({ options, label, children, onShowPath, pathOptionId }: { options: StrategicOption[]; label: string; children: ReactNode; onShowPath?: (optionId: string) => void; pathOptionId?: string | null }) {
  return (
    <Ctx value={{ options }}>
      <div className="overflow-x-auto rounded-card border border-line bg-card">
        <div role="table" aria-label={label} className="grid min-w-[760px]" style={{ gridTemplateColumns: `150px repeat(${options.length}, minmax(190px, 1fr))` }}>
          <div role="row" className="contents">
            <div role="columnheader" className="border-b border-line p-3 text-label text-muted">گزینه‌های جایگاه</div>
            {options.map((o) => (
              <div role="columnheader" key={o.id} className="border-b border-line p-3">
                <div className="text-body font-bold">{o.letter} · {o.title}</div>
                <div className="mt-0.5 text-label text-muted">{o.summary}</div>
                {onShowPath && (
                  <button type="button" aria-pressed={pathOptionId === o.id} onClick={() => onShowPath(o.id)} className={`press mt-2 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-label ${pathOptionId === o.id ? "border-ai bg-ai-soft font-semibold text-ai" : "border-line-2 text-ink-2 hover:bg-canvas"}`}>
                    <Icon name="map" size={13} />مستندات گزینه
                  </button>
                )}
              </div>
            ))}
          </div>
          {children}
        </div>
      </div>
    </Ctx>
  );
}

function Rating({ value, onChange, label }: { value?: number; onChange?: (v: number) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex items-center gap-0.5">
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          role="radio"
          aria-checked={value === n}
          aria-label={`${fa(n)} از ۵`}
          onClick={() => onChange?.(n)}
          className="press grid size-7 place-items-center rounded-full hover:bg-human-soft"
        >
          <span className={`block size-3.5 rounded-full border-[1.5px] ${value !== undefined && n <= value ? "border-human bg-human" : "border-line-2"}`} />
        </button>
      ))}
    </div>
  );
}

function Criterion({ criterion, onRate }: { criterion: Criterion; onRate?: (optionId: string, criterionId: string, rating: number) => void }) {
  const { options } = useBoard();
  return (
    <div role="row" className="contents">
      <div role="rowheader" className="border-b border-line p-3 text-label text-muted">
        {criterion.label}
        <div className="text-[12px] text-faint">{criterion.source === "manager" ? "امتیاز شما" : "از یافته‌ها"}</div>
      </div>
      {options.map((o) => {
        const cell = o.cells[criterion.id] ?? {};
        return (
          <div role="cell" key={o.id} className="border-b border-line p-3 text-label">
            {criterion.source === "manager" ? (
              <div>
                <Rating value={cell.rating} onChange={(v) => onRate?.(o.id, criterion.id, v)} label={`${criterion.label} برای گزینه ${o.letter}`} />
                {cell.rating === undefined && <div className="mt-0.5 text-[12px] text-faint">هنوز امتیاز نداده‌اید</div>}
                {cell.text && <div className="mt-1 text-ink-2">{cell.text}</div>}
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-1.5 text-ink-2">
                {cell.tagKind && <TrustTag kind={cell.tagKind} />}
                <span>{cell.text ?? "—"}</span>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function Actions({ chosenId, onChoose, unavailableReason }: { chosenId?: string; onChoose: (optionId: string) => void; unavailableReason?: string }) {
  const { options } = useBoard();
  return (
    <div role="row" className="contents">
      <div role="cell" className="p-3" />
      {options.map((o) => (
        <div role="cell" key={o.id} className="p-3">
          {o.evidenceWarning && <p className="mb-2 text-label text-attention">{o.evidenceWarning}</p>}
          <Button variant={chosenId === o.id ? "decide" : "secondary"} onClick={() => onChoose(o.id)} unavailableReason={unavailableReason}>
            {chosenId === o.id ? "انتخاب شما" : "انتخاب این گزینه"}
          </Button>
        </div>
      ))}
    </div>
  );
}

export const OptionBoard = { Root, Criterion, Actions };
