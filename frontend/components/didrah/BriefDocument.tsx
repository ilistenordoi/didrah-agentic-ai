import { BrandLockup } from "./Brand";
import type { ReactNode } from "react";
import type { ArtifactVersion, ArtifactVersionDetail, StrategicReport, DecisionRecord, Finding, NumberValue, SourceRef, StrategicOption } from "@/lib/didrah/types";
import { fa, formatDate } from "@/lib/didrah/format";
import { TrustTag, trustMeta } from "./TrustTag";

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

interface ReportDocumentProps {
  orgName: string;
  question: string;
  report: ArtifactVersion & { content: StrategicReport };
  approval?: ArtifactVersionDetail["events"][number];
}

export const reportStatusLabel: Record<ArtifactVersion["status"], string> = {
  draft: "پیش‌نویس", awaiting_review: "منتظر بازبینی", approved: "تأییدشده",
  needs_review: "نیازمند بازبینی", superseded: "نسخه پیشین",
};

const proseDigits = (text: string) => text.replace(/[0-9٠-٩]/g, digit => "۰۱۲۳۴۵۶۷۸۹"[digit.charCodeAt(0) - (digit <= "9" ? 48 : 0x660)]);
function tableNumbers(value: unknown, path = ""): Array<[string, number]> {
  if (typeof value === "number") return [[path, value]];
  if (value && typeof value === "object") {
    return Object.entries(value).flatMap(([key, child]) => tableNumbers(child, path ? `${path}.${key}` : key));
  }
  return [];
}

function StrategicReportDocument({ orgName, question, report, approval }: ReportDocumentProps) {
  const sources = report.provenance?.evidence ?? [];
  const calculation = report.provenance?.calculationEvidence;
  return <article className="didrah-report mx-auto grid max-w-3xl gap-5 rounded-card border border-line bg-paper p-6 text-ink shadow-sm" dir="rtl" data-theme="light">
    <header className="didrah-report-header grid gap-2 border-b border-line pb-3">
      <h1 className="text-title font-bold">{report.title}</h1>
      <p>{proseDigits(orgName)} · نسخه {fa(report.version)} · {reportStatusLabel[report.status]}</p>
      <p>{proseDigits(question)}</p>
      {approval && <p className="font-semibold">تأیید {approval.actorId === "local-development" ? "مدیر" : <bdi>{approval.actorId}</bdi>} · {formatDate(approval.createdAt)} · نسخه {fa(report.version)}</p>}
      {approval?.detail.reviewerNote && <p className="whitespace-pre-wrap">یادداشت بازبین: {proseDigits(approval.detail.reviewerNote)}</p>}
    </header>
    {report.content.sections.map(section => <section key={section.key}>
      <h2 className="mb-1 flex flex-wrap items-center gap-2 text-sub font-semibold">{section.label} <TrustTag kind={section.kind} /></h2>
      {section.lines.length ? section.lines.map((line, index) => <p key={index} className="whitespace-pre-wrap break-words">{proseDigits(line)}</p>)
        : <p className="text-label text-muted">متنی برای این بخش ثبت نشده است.</p>}
      {section.source_ids.length > 0 && <p className="text-label text-muted">
        منابع: {sources.filter(source => section.source_ids.includes(source.sourceId)).map(source => source.fileName).join("، ")}
      </p>}
      {calculation && section.calculation_ids.includes(calculation.calculationId) && <p className="text-label text-muted">ارجاع به جدول محاسبات ثبت‌شده</p>}
    </section>)}
    {calculation && <section>
      <h2 className="mb-2 flex items-center gap-2 text-sub font-semibold">محاسبات ثبت‌شده <TrustTag kind="calculation" /></h2>
      <p>منبع: <bdi>{calculation.provenance.fileName}</bdi></p>
      <table className="mt-2 w-full border-collapse text-start">
        <thead><tr><th scope="col" className="border border-line p-2 text-start">فیلد</th><th scope="col" className="border border-line p-2 text-start">مقدار</th></tr></thead>
        <tbody>{tableNumbers(calculation.result).map(([field, value]) => <tr key={field}>
          <td className="border border-line p-2"><bdi>{field}</bdi></td>
          <td className="border border-line p-2"><bdi dir="ltr">{String(value)}</bdi></td>
        </tr>)}</tbody>
      </table>
    </section>}
    <section>
      <h2 className="mb-2 flex items-center gap-2 text-sub font-semibold">فهرست شواهد <TrustTag kind="fact" /></h2>
      {sources.length ? <ul className="list-disc ps-6">{sources.map(source => <li key={source.sourceId}>
        <bdi>{source.fileName}</bdi>{source.pageNumber != null && <> · صفحه {fa(source.pageNumber)}</>}
        {source.startLine != null && <> · خط {fa(source.startLine)}</>}{source.sheetName && <> · برگه <bdi>{source.sheetName}</bdi></>}
      </li>)}</ul> : <p>منبعی در تصمیم ثبت نشده است.</p>}
    </section>
    <footer className="border-t border-line pt-3 text-label">تهیه‌شده با دیدراه · نیازمند قضاوت مدیر</footer>
  </article>;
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
export function BriefDocument(p: BriefDocumentProps | ReportDocumentProps) {
  if ("report" in p) return <StrategicReportDocument {...p} />;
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
