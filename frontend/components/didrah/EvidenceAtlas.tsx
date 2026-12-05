"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { EvidenceGap, EvidenceLink, Finding, NumberValue, StrategicOption } from "@/lib/didrah/types";
import { fa } from "@/lib/didrah/format";
import { NumberChip } from "./Provenance";
import { TrustTag } from "./TrustTag";
import { Ident } from "./ui";

/** What one option rests on. Counts only; never a score. */
export interface OptionPathData {
  option: StrategicOption;
  supports: Finding[];
  against: Finding[];
  gaps: EvidenceGap[];
  /** Supporting findings with no source file and no gap (assumptions, unsourced claims). */
  unsourced: Finding[];
}

export function optionPath(option: StrategicOption, findings: Finding[], links: EvidenceLink[], gaps: EvidenceGap[]): OptionPathData {
  const byId = new Map(findings.map((f) => [f.id, f]));
  const mine = links.filter((l) => l.optionId === option.id);
  const supports = mine.filter((l) => l.relation === "supports").map((l) => byId.get(l.findingId)).filter((f): f is Finding => Boolean(f));
  const against = mine.filter((l) => l.relation === "against").map((l) => byId.get(l.findingId)).filter((f): f is Finding => Boolean(f));
  const myGaps = gaps.filter((g) => supports.some((f) => f.id === g.findingId));
  const unsourced = supports.filter((f) => f.sources.length === 0 && !myGaps.some((g) => g.findingId === f.id));
  return { option, supports, against, gaps: myGaps, unsourced };
}

function FindingText({ finding, numbers, selectedNumberId, onOpenNumber }: { finding: Finding; numbers: Record<string, NumberValue>; selectedNumberId?: string | null; onOpenNumber?: (id: string) => void }) {
  return (
    <>
      {finding.text.map((seg, i) => {
        const n = seg.numberId ? numbers[seg.numberId] : undefined;
        return n ? <NumberChip key={i} value={n} selected={n.id === selectedNumberId} onOpen={onOpenNumber} /> : <span key={i}>{seg.t}</span>;
      })}
    </>
  );
}

/**
 * The path of one option, read back as plain steps. Works on its own (options screen, phone)
 * and as the reading companion of EvidenceAtlas.
 */
export function OptionPath({ path, numbers, selectedNumberId, onOpenNumber, footer }: {
  path: OptionPathData;
  numbers: Record<string, NumberValue>;
  selectedNumberId?: string | null;
  onOpenNumber?: (id: string) => void;
  footer?: ReactNode;
}) {
  const { option, supports, against, gaps, unsourced } = path;
  const sourced = supports.length - gaps.length - unsourced.length;
  return (
    <div className="grid gap-3">
      <h3 className="text-body font-bold">گزینه {option.letter} به چه یافته‌هایی تکیه دارد؟</h3>
      {supports.length === 0 && <p className="text-label text-muted">هنوز هیچ یافته‌ای به این گزینه مرتبط نشده است.</p>}
      <ol className="grid gap-2.5">
        {supports.map((f, i) => {
          const gap = gaps.find((g) => g.findingId === f.id);
          const bare = unsourced.includes(f);
          const warn = Boolean(gap) || bare;
          return (
            <li key={f.id} className="flex gap-2.5 text-label">
              <span aria-hidden className={`mt-0.5 grid size-5 shrink-0 place-items-center rounded-full text-[11px] font-bold ${warn ? "bg-attention-soft text-attention" : "bg-ai-soft text-ai"}`}>{warn ? "!" : fa(i + 1)}</span>
              <div className="min-w-0">
                <TrustTag kind={f.kind} /> <span className="text-ink"><FindingText finding={f} numbers={numbers} selectedNumberId={selectedNumberId} onOpenNumber={onOpenNumber} /></span>
                <div className="mt-0.5 text-muted">
                  {f.sources.length > 0 && <>از {f.sources.map((s, k) => <span key={s.id}>{k > 0 && "، "}<Ident>{s.fileName}</Ident></span>)}</>}
                  {gap && <b className="font-semibold text-attention">هنوز داده‌ای برایش نداریم؛ با {gap.label} می‌توان آن را سنجید.</b>}
                  {bare && <b className="font-semibold text-attention">{f.basedOn ? `برداشتی از ${fa(f.basedOn)} یافته؛ منبع مستقیم ندارد.` : "منبعی ندارد؛ فرضی است که شما یا تیم مطرح کرده‌اید."}</b>}
                </div>
              </div>
            </li>
          );
        })}
      </ol>
      {against.length > 0 && (
        <div className="grid gap-2 border-t border-line pt-3">
          <div className="text-label font-semibold text-ink-2">یافته‌های مخالف</div>
          {against.map((f) => (
            <div key={f.id} className="flex gap-2.5 text-label">
              <span aria-hidden className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border border-dashed border-line-2 text-[11px] text-muted">−</span>
              <div><TrustTag kind={f.kind} /> <span className="text-ink-2"><FindingText finding={f} numbers={numbers} selectedNumberId={selectedNumberId} onOpenNumber={onOpenNumber} /></span></div>
            </div>
          ))}
        </div>
      )}
      {supports.length > 0 && (
        <p className="border-t border-line pt-2 text-label text-muted">
          {fa(Math.max(sourced, 0))} از {fa(supports.length)} پشتوانه منبع دارند. این فقط شمارش است، نه امتیاز؛ قضاوت با شماست.
        </p>
      )}
      {footer}
    </div>
  );
}

type Line = { d: string; kind: "focus" | "focusGap" | "base" | "dim" | "against" | "gap" };

/**
 * Evidence map: options, findings and sources in three columns, read from right to left.
 * Focusing an option keeps its path lit and fades the rest. Lines are drawn from measured
 * node positions, so the layout itself is plain CSS grid and reflows with the container.
 * Always offer the list view beside it; the map is a second way to read the same content.
 */
export function EvidenceAtlas({ options, findings, links, gaps, focusOptionId, onFocus, numbers, selectedNumberId, onOpenNumber }: {
  options: StrategicOption[];
  findings: Finding[];
  links: EvidenceLink[];
  gaps: EvidenceGap[];
  focusOptionId: string | null;
  onFocus: (optionId: string | null) => void;
  numbers: Record<string, NumberValue>;
  selectedNumberId?: string | null;
  onOpenNumber?: (id: string) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [size, setSize] = useState({ w: 0, h: 0 });

  const files = [...new Set(findings.flatMap((f) => f.sources.map((s) => s.fileName)))];
  const focusLinks = focusOptionId ? links.filter((l) => l.optionId === focusOptionId) : [];
  const litFindings = new Set(focusLinks.map((l) => l.findingId));
  const litFiles = new Set(findings.filter((f) => litFindings.has(f.id)).flatMap((f) => f.sources.map((s) => s.fileName)));
  const litGaps = new Set(gaps.filter((g) => litFindings.has(g.findingId)).map((g) => g.id));
  const dimmed = (lit: boolean) => (focusOptionId && !lit ? "opacity-40" : "");

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const draw = () => {
      const r = el.getBoundingClientRect();
      const at = (key: string) => el.querySelector<HTMLElement>(`[data-node="${key}"]`)?.getBoundingClientRect();
      // RTL: options are on the right. A line leaves the left edge of the right-hand node.
      const curve = (a: DOMRect, b: DOMRect) => {
        const x1 = a.left - r.left, y1 = a.top + a.height / 2 - r.top, x2 = b.right - r.left, y2 = b.top + b.height / 2 - r.top, mx = (x1 + x2) / 2;
        return `M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`;
      };
      const out: Line[] = [];
      for (const l of links) {
        const a = at(`o-${l.optionId}`), b = at(`f-${l.findingId}`);
        if (!a || !b) continue;
        const focus = l.optionId === focusOptionId;
        const gapped = gaps.some((g) => g.findingId === l.findingId);
        out.push({ d: curve(a, b), kind: l.relation === "against" ? (focusOptionId && !focus ? "dim" : "against") : focus ? (gapped ? "focusGap" : "focus") : focusOptionId ? "dim" : "base" });
      }
      for (const f of findings) {
        const a = at(`f-${f.id}`);
        if (!a) continue;
        for (const s of f.sources) {
          const b = at(`s-${s.fileName}`);
          if (b) out.push({ d: curve(a, b), kind: focusOptionId ? (litFindings.has(f.id) ? "focus" : "dim") : "base" });
        }
        for (const g of gaps.filter((x) => x.findingId === f.id)) {
          const b = at(`g-${g.id}`);
          if (b) out.push({ d: curve(a, b), kind: focusOptionId && !litFindings.has(f.id) ? "dim" : "gap" });
        }
      }
      setSize({ w: r.width, h: r.height });
      setLines(out);
    };
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(el);
    document.fonts?.ready.then(draw);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusOptionId, findings, links, gaps]);

  const stroke: Record<Line["kind"], string> = {
    focus: "stroke-ai [stroke-width:2.4]",
    focusGap: "stroke-attention [stroke-width:2.4] [stroke-dasharray:6_5]",
    gap: "stroke-attention [stroke-width:1.6] [stroke-dasharray:6_5]",
    base: "stroke-[var(--c-atlas-line)] [stroke-width:1.5]",
    against: "stroke-muted [stroke-width:1.5] [stroke-dasharray:3_4]",
    dim: "stroke-line [stroke-width:1.2]",
  };

  return (
    <div className="overflow-x-auto rounded-card border border-line bg-[var(--c-atlas-bg)]">
      <div ref={box} className="relative grid min-w-[700px] grid-cols-[170px_minmax(0,1fr)_190px] gap-x-14 px-5 pb-6 pt-3">
        <svg aria-hidden className="pointer-events-none absolute inset-0" width={size.w} height={size.h} viewBox={`0 0 ${size.w} ${size.h}`}>
          {lines.map((l, i) => <path key={i} d={l.d} fill="none" className={stroke[l.kind]} />)}
        </svg>
        {(["گزینه‌ها", "یافته‌ها", "منابع"] as const).map((h) => <div key={h} className="pb-3 text-center text-label font-semibold text-muted">{h}</div>)}

        <div className="relative flex flex-col justify-around gap-4" role="group" aria-label="گزینه‌ها؛ یکی را برای دیدن مسیرش انتخاب کنید">
          {options.map((o) => {
            const on = o.id === focusOptionId;
            return (
              <button key={o.id} type="button" data-node={`o-${o.id}`} aria-pressed={on} onClick={() => onFocus(on ? null : o.id)}
                className={`press rounded-full border-[1.5px] border-ai px-3.5 py-1.5 text-label font-bold ${on ? "bg-ai text-on-accent" : "bg-card text-ai hover:bg-ai-soft"} ${focusOptionId && !on ? "opacity-60" : ""}`}>
                {o.letter} · {o.title}
              </button>
            );
          })}
        </div>

        <ul className="relative grid content-start gap-2.5">
          {findings.map((f) => (
            <li key={f.id} data-node={`f-${f.id}`} className={`rounded-control border bg-card px-3 py-2 text-label leading-relaxed ${litFindings.has(f.id) ? "border-ai" : "border-line"} ${dimmed(litFindings.has(f.id))}`}>
              <TrustTag kind={f.kind} />{" "}
              <span className="text-ink"><FindingText finding={f} numbers={numbers} selectedNumberId={selectedNumberId} onOpenNumber={onOpenNumber} /></span>
              {f.status === "provisional" && <span className="ms-1 font-semibold text-attention">· موقت</span>}
            </li>
          ))}
        </ul>

        <ul className="relative flex flex-col justify-around gap-4">
          {files.map((name) => (
            <li key={name} data-node={`s-${name}`} className={`rounded-control border border-dashed border-line-2 bg-card px-2.5 py-1.5 text-center ${dimmed(litFiles.has(name))}`}><Ident>{name}</Ident></li>
          ))}
          {gaps.map((g) => (
            <li key={g.id} data-node={`g-${g.id}`} className={`rounded-control border-[1.5px] border-dashed border-attention bg-attention-soft px-2.5 py-1.5 text-center text-label font-semibold text-attention ${dimmed(litGaps.has(g.id))}`}>کمبود داده: {g.label}</li>
          ))}
        </ul>
      </div>
      <div className="flex flex-wrap gap-x-5 gap-y-1 border-t border-line bg-card px-5 py-2 text-[12px] text-muted">
        <span className="inline-flex items-center gap-1.5"><i className="inline-block w-6 border-t-2 border-ai" />پشتیبانی</span>
        <span className="inline-flex items-center gap-1.5"><i className="inline-block w-6 border-t-2 border-dashed border-attention" />بدون پشتوانه کافی</span>
        <span className="inline-flex items-center gap-1.5"><i className="inline-block w-6 border-t-2 border-dotted border-muted" />مخالف گزینه</span>
      </div>
    </div>
  );
}
