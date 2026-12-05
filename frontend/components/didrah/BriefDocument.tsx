import { BrandLockup } from "./Brand";
import type { ReactNode } from "react";
import type { DecisionRecord, Finding, NumberValue, SourceRef, StrategicOption } from "@/lib/didrah/types";
import { fa } from "@/lib/didrah/format";
import { trustMeta } from "./TrustTag";

export interface BriefDocumentProps {
  orgName: string;
  domainName: string;
  question: string;
  version: number | null;
  status: "draft" | "approved";
  generatedAt?: string;
  decision: DecisionRecord | null;
  options: StrategicOption[];
  findings: Finding[];
  numbers: Record<string, NumberValue>;
  sources: SourceRef[];
  chartNumberId?: string;
}

function BriefPage({ n, pages, p, children }: { n: number; pages: number; p: BriefDocumentProps; children: ReactNode }) {
  return (
    <section data-theme="light" className="relative mx-auto mb-6 aspect-[1/1.414] w-full max-w-[640px] overflow-hidden border border-line-2 bg-paper px-[8%] pb-[12%] pt-[7%] text-[12px] leading-[1.8] text-ink shadow-[0_1px_0_var(--color-line)] print:mb-0 print:border-0 print:shadow-none" aria-label={`صفحه ${fa(n)}`}>
      {p.status === "draft" && (
        <div className="pointer-events-none absolute inset-0 grid place-items-center text-[72px] font-extrabold text-human/[0.07] [transform:rotate(-24deg)]" aria-hidden="true">پیش‌نویس</div>
      )}
      <header className="flex items-center justify-between border-b-2 border-ink pb-2">
        <BrandLockup size={20} />
        <span className="text-[11px] text-muted">دستورکار تصمیم · {p.domainName}</span>
      </header>
      <div className="relative">{children}</div>
      <footer className="absolute inset-x-[8%] bottom-[4%] flex justify-between border-t border-line-2 pt-1.5 text-[10px] text-muted">
        <span>{p.status === "draft" ? "پیش‌نویس" : "تأییدشده"}{p.version !== null && <> · نسخه {fa(p.version)}</>}{p.generatedAt && <> · تولید {p.generatedAt}</>}</span>
        <span>صفحه {fa(n)} از {fa(pages)}</span>
      </footer>
    </section>
  );
}

/**
 * A4 print layout of the decision brief. The PDF is generated server-side from this
 * route (headless Chromium recommended). Black-and-white safe: trust kinds print as glyph + word.
 */
export function BriefDocument(p: BriefDocumentProps) {
  const pages = 3;
  const sourceIndex = (id: string) => p.sources.findIndex((s) => s.id === id) + 1;
  const glyph: Record<string, string> = { fact: "■", calculation: "=", confirmation: "✓", assumption: "◌", interpretation: "◐", hypothesis: "△", recommendation: "←", unclassified: "≡" };
  const chart = p.chartNumberId ? p.numbers[p.chartNumberId] : undefined;


  return (
    <div>
      <BriefPage pages={pages} p={p} n={1}>
        <div className="mt-4 text-muted">{p.orgName} · {p.domainName}</div>
        <h1 className="mt-1 text-[20px] font-bold leading-[1.45]">{p.question}</h1>
        <div className="mt-4 rounded-[4px] border border-line-2 p-3">
          {p.decision ? (
            <>
              <div className="font-bold text-human">✓ تصمیم: {p.decision.choice.label}</div>
              <div className="mt-1">{p.decision.rationale}</div>
              <div className="mt-1 text-[11px] text-muted">{p.decision.decidedBy && <>{p.decision.decidedBy} · </>}{p.decision.decidedAt} · {p.decision.approval === "approved" ? `تأییدشده ${p.decision.approvedAt ?? ""}` : "در انتظار تأیید"}</div>
            </>
          ) : (
            <div className="font-bold text-human">در انتظار تصمیم</div>
          )}
        </div>
        <h2 className="mt-5 text-[14px] font-bold">گزینه‌ها در یک نگاه</h2>
        <table className="mt-2 w-full border-collapse text-[11px]">
          <thead><tr className="border-b border-ink text-start"><th className="py-1 text-start">گزینه</th><th className="py-1 text-start">پشتوانه</th><th className="py-1 text-start">ریسک اصلی</th></tr></thead>
          <tbody>
            {p.options.map((o) => (
              <tr key={o.id} className="border-b border-line-2 align-top">
                <td className="py-1.5 pe-2"><b>{o.letter} · {o.title}</b></td>
                <td className="py-1.5 pe-2">{o.cells["evidence"]?.text ?? "—"}</td>
                <td className="py-1.5">{o.cells["risk"]?.text ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </BriefPage>

      <BriefPage pages={pages} p={p} n={2}>
        <h2 className="mt-4 text-[14px] font-bold">یافته‌های کلیدی</h2>
        <ul className="mt-2 grid gap-2">
          {p.findings.map((f) => (
            <li key={f.id}>
              <b>{glyph[f.kind]} {trustMeta[f.kind].label}</b>{" "}
              {f.text.map((s, i) => <span key={i}>{s.numberId ? p.numbers[s.numberId]?.readLabel : s.t}</span>)}
              {f.sources.map((s) => <sup key={s.id} className="ms-0.5 text-ai">[{fa(sourceIndex(s.id))}]</sup>)}
            </li>
          ))}
        </ul>
        {chart?.provenance.series && (
          <figure className="mt-5">
            <figcaption className="mb-1 font-bold">{chart.provenance.metric} ({chart.provenance.unit}) · <span className="num-check">{chart.provenance.period}</span></figcaption>
            <div dir="ltr" className="grid h-24 items-end gap-[3px] border-b border-ink" style={{ gridTemplateColumns: `repeat(${chart.provenance.series.length}, minmax(0,1fr))` }}>
              {chart.provenance.series.map((s) => s.value === null
                ? <div key={s.label} className="hatch h-full border border-dashed border-attention" />
                : <div key={s.label} className={s.group === "a" ? "bg-ink/35" : "bg-ink"} style={{ height: `${(s.value / 1100) * 100}%` }} />)}
            </div>
            <table dir="ltr" className="mt-2 w-full border-collapse text-[10px]">
              <tbody>
                <tr>{chart.provenance.series.map((s) => <td key={s.label} className="border-b border-line-2 text-center">{s.label}</td>)}</tr>
                <tr>{chart.provenance.series.map((s) => <td key={s.label} className="num-check text-center">{s.value === null ? "n/a" : s.value.toLocaleString("en-US")}</td>)}</tr>
              </tbody>
            </table>
            <p className="mt-1 text-[10px] text-muted">ماه هاشورخورده بدون داده است و صفر حساب نشده.</p>
          </figure>
        )}
      </BriefPage>

      <BriefPage pages={pages} p={p} n={3}>
        <h2 className="mt-4 text-[14px] font-bold">منابع و ارجاع‌ها</h2>
        <ol className="mt-2 grid gap-1.5">
          {p.sources.map((s, i) => (
            <li key={s.id} className="flex gap-2">
              <span className="text-ai">[{fa(i + 1)}]</span>
              <span><bdi dir="ltr" translate="no" className="font-mono text-[10.5px]">{s.fileName}{s.location ? ` › ${s.location}` : ""}</bdi></span>
            </li>
          ))}
        </ol>
        <h2 className="mt-5 text-[14px] font-bold">راهنمای برچسب‌ها</h2>
        <div className="mt-1 grid grid-cols-2 gap-1 text-[11px]">
          {(["fact", "calculation", "confirmation", "assumption", "interpretation", "hypothesis"] as const).map((k) => <span key={k}><b>{glyph[k]}</b> {trustMeta[k].label}</span>)}
        </div>
      </BriefPage>
    </div>
  );
}
