import type { NumberValue } from "@/lib/didrah/types";
import { Icon } from "./Icon";
import { Button, Ident, Label } from "./ui";

/** A number inside prose. Reads in Persian digits; opens its provenance. */
export function NumberChip({ value, selected, onOpen }: { value: NumberValue; selected?: boolean; onOpen?: (id: string) => void }) {
  return (
    <button
      type="button"
      onClick={() => onOpen?.(value.id)}
      aria-pressed={selected}
      aria-label={`${value.readLabel}، نمایش منشأ عدد`}
      className={`press mx-0.5 inline whitespace-nowrap rounded-tag border-b-2 px-1.5 font-bold ${selected ? "bg-verified text-on-accent border-verified" : "bg-verified-soft text-verified border-verified hover:bg-[color-mix(in_srgb,var(--verified)_16%,var(--surface-card))]"}`}
    >
      {value.readLabel}
    </button>
  );
}

function MonthBars({ series }: { series: NonNullable<NumberValue["provenance"]["series"]> }) {
  const max = Math.max(...series.map((s) => s.value ?? 0)) * 1.08;
  return (
    <figure className="mt-3" aria-label="روند ماهانه؛ ماه بدون داده هاشور خورده است">
      {/* Charts: time runs left to right (design rule), labels stay Persian. */}
      <div dir="ltr" className="grid h-24 items-end gap-[3px]" style={{ gridTemplateColumns: `repeat(${series.length}, minmax(0,1fr))` }}>
        {series.map((s) =>
          s.value === null ? (
            <div key={s.label} className="hatch h-full rounded-t-[2px] border border-dashed border-attention" title={`${s.label}: بدون داده`} />
          ) : (
            <div
              key={s.label}
              className={`rounded-t-[2px] ${s.group === "a" ? "bg-verified/40" : "bg-verified"}`}
              style={{ height: `${(s.value / max) * 100}%` }}
              title={`${s.label}: ${s.value.toLocaleString("en-US")}`}
            />
          ),
        )}
      </div>
      <div dir="ltr" className="mt-1 grid gap-[3px] text-center text-[12px] text-faint" style={{ gridTemplateColumns: `repeat(${series.length}, minmax(0,1fr))` }}>
        {series.map((s) => <span key={s.label}>{s.label}</span>)}
      </div>
      <figcaption className="mt-2 flex flex-wrap gap-3 text-[12px] text-muted">
        <span className="inline-flex items-center gap-1"><i className="inline-block size-2.5 rounded-[2px] bg-verified/40" />نیمه اول</span>
        <span className="inline-flex items-center gap-1"><i className="inline-block size-2.5 rounded-[2px] bg-verified" />نیمه دوم</span>
        <span className="inline-flex items-center gap-1"><i className="hatch inline-block size-2.5 rounded-[2px] border border-attention" />بدون داده</span>
      </figcaption>
    </figure>
  );
}

/** Full lineage of a number. Checked values use Latin digits. */
export function ProvenancePanel({ value, onClose, onShowRows }: { value: NumberValue | null; onClose?: () => void; onShowRows?: () => void }) {
  if (!value) {
    return (
      <div className="p-4 text-label text-muted">
        <Label>منشأ عدد</Label>
        <p className="mt-2">روی هر عدد سبز کلیک کنید تا سنجه، عملیات، منبع، دوره و پوشش آن را ببینید.</p>
      </div>
    );
  }
  const p = value.provenance;
  const rows: Array<[string, React.ReactNode]> = [
    ["سنجه", `${p.metric}${p.unit ? `، ${p.unit}` : ""}`],
    ["عملیات", <>{p.operation}{p.formula && <><br /><span className="num-check text-ink-2">{p.formula}</span></>}</>],
    ["منبع", <Ident key="src">{`${p.source.fileName}${p.source.location ? " › " + p.source.location : ""}`}</Ident>],
    ...(p.filters ? ([["فیلتر", p.filters]] as Array<[string, React.ReactNode]>) : []),
    ["دوره", <span key="period" className="num-check">{p.period}</span>],
  ];
  return (
    <div className="p-4" aria-live="polite">
      <div className="flex items-start justify-between gap-2">
        <Label>منشأ عدد</Label>
        {onClose && (
          <button type="button" onClick={onClose} aria-label="بستن منشأ عدد" className="press -m-2 grid size-10 place-items-center rounded-control text-muted hover:bg-canvas">
            <Icon name="close" size={14} />
          </button>
        )}
      </div>
      <div className="num-check mt-1 block text-right text-[32px] font-bold leading-tight tracking-tight text-verified">{value.checkValue}</div>
      <dl className="mt-3 grid grid-cols-[72px_minmax(0,1fr)] gap-x-3 gap-y-2 text-label">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-muted">{k}</dt>
            <dd className="m-0 text-ink">{v}</dd>
          </div>
        ))}
        {p.coverage && (
          <div className="contents">
            <dt className="text-muted">پوشش</dt>
            <dd className={`m-0 font-semibold ${p.coverage.covered < p.coverage.total ? "text-attention" : "text-verified"}`}>
              <span className="num-check">{p.coverage.covered}/{p.coverage.total}</span> ماه{p.coverage.note ? `. ${p.coverage.note}` : ""}
            </dd>
          </div>
        )}
      </dl>
      {p.series && <MonthBars series={p.series} />}
      {p.raw && <details className="mt-3 text-label"><summary>جزئیات ثبت‌شده محاسبه</summary><pre dir="ltr" className="mt-1 whitespace-pre-wrap break-all">{JSON.stringify(p.raw, null, 2)}</pre></details>}
      {p.reconciled !== null && <div className={`mt-3 flex items-center gap-1.5 text-label font-semibold ${p.reconciled ? "text-verified" : "text-attention"}`}>
        <Icon name={p.reconciled ? "done" : "warn"} size={15} />
        {p.reconciled ? "قابل بازتولید · ردیف‌ها تطبیق داده شد" : "تطبیق ردیف‌ها هنوز انجام نشده"}
      </div>}
      {!p.raw && onShowRows && <Button className="mt-3" size="sm" onClick={onShowRows} icon="file">مشاهده ردیف‌های منبع</Button>}
    </div>
  );
}
