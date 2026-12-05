import { optionPath } from "../EvidenceAtlas";
import { Icon } from "../Icon";
import { StageProgress } from "../NextStep";
import { NumberChip } from "../Provenance";
import { TrustTag } from "../TrustTag";
import { Button, Card, Ident, Label } from "../ui";
import { fa } from "@/lib/didrah/format";
import type { Route } from "../data/context";
import { useDidrah as useStore } from "../data/context";
import type { NextStep } from "@/lib/didrah/workspace";
import { NextStepView } from "./Question";

function headline(next: NextStep, reviews: number, q: string, optionCount: number): string {
  const base: Record<NextStep["kind"], string> = {
    start: "شروع بررسی", attach_sources: "افزودن منابع", archived: "بایگانی‌شده",
    running: `دیدراه در حال تحلیل داده‌های ${q} است.`,
    failed: `اجرای آخر ${q} کامل نشد. یافته‌های قبلی محفوظ است.`,
    answer: next.kind === "answer" ? `برای سنجش گزینه‌های ${q}، به ${fa(next.remaining)} پاسخ شما نیاز است.` : "",
    compare: `${fa(optionCount)} گزینه ${q} آماده سنجش است.`,
    decide: `گزینه ${q} را انتخاب کرده‌اید؛ فقط ثبت تصمیم مانده است.`,
    approve: `تصمیم ${q} ثبت شد و نسخه تازه سند منتظر تأیید شماست.`,
    done: `تصمیم ${q} ثبت و تأیید شد.`,
  };
  return base[next.kind] + (reviews ? ` ${fa(reviews)} دستورکار وابسته هم منتظر بازبینی است.` : "");
}

/** Evidence under one option as dots: sourced support, missing evidence, evidence against. Counts, never a score. */
function EvidenceDots({ sourced, missing, against }: { sourced: number; missing: number; against: number }) {
  return (
    <span className="flex shrink-0 items-center gap-1" aria-hidden>
      {Array.from({ length: sourced }, (_, i) => <i key={`s${i}`} className="block size-2.5 rounded-full bg-ai" />)}
      {Array.from({ length: missing }, (_, i) => <i key={`m${i}`} className="block size-2.5 rounded-full border-[1.5px] border-dashed border-attention" />)}
      {Array.from({ length: against }, (_, i) => <i key={`a${i}`} className="block size-2.5 rounded-full border-[1.5px] border-dotted border-muted" />)}
    </span>
  );
}

/**
 * Home as a morning briefing: one sentence on where things stand, the question closest to a
 * decision with its next step, then what changed, what needs review and the other questions.
 */
export function DeskScreen({ go }: { go: (r: Route) => void }) {
  const { next, stageStates, questions, artifacts, options, findings, evidenceLinks, evidenceGaps, hasEvidenceLinks, numbers, run, state, dispatch, project, question, domains, activity, openQuestion } = useStore();
  const q = question.shortTitle ?? question.title;
  const reviews = artifacts.filter((a) => a.status === "needs_review");
  const domainName = (id: string) => domains.find((d) => d.id === id)?.name ?? id;
  const others = questions.filter((x) => x.id !== question.id);
  /** The key number: the first calculated number in the findings, if there is one. */
  const key = findings.find((f) => f.kind === "calculation" && f.text.some((t) => t.numberId));
  const keyId = key?.text.find((t) => t.numberId)?.numberId;
  const keyNumber = keyId ? numbers[keyId] : undefined;
  const stageRoute = { frame: "q-context", ground: "q-evidence", weigh: "q-options", commit: "q-decision" } as const;

  return (
    <div className="mx-auto grid max-w-[1240px] gap-6 px-4 py-6 lg:px-6 lg:py-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0 max-w-[48ch]">
          {(project.today || project.manager) && <Label>{[project.today?.label, project.manager?.name].filter(Boolean).join(" · ")}</Label>}
          <h1 className="mt-1 text-[clamp(22px,2.4vw,27px)] font-bold leading-[1.6]">{headline(next, reviews.length, q, options.length)}</h1>
        </div>
        <Button variant="primary" icon="plus" onClick={() => go("new")}>پرسش راهبردی تازه</Button>
      </div>

      <article aria-label="پرسش نزدیک به تصمیم" className="grid overflow-hidden rounded-frame border border-line bg-card lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <div className="grid content-start gap-4 p-5 lg:p-6">
          <div className="flex flex-wrap items-center gap-2 text-label">
            <span className="rounded-full border border-ai px-2.5 py-px font-semibold text-ai">{domainName(question.domainId)}</span>
            {run && <span className="text-muted">اجرای {fa(run.number)} · {run.state === "complete_limited" ? `کامل، با ${fa(run.limitations.length)} محدودیت` : run.state === "complete" ? "کامل" : run.state === "failed" ? <b className="text-danger">خطا</b> : "در جریان"}</span>}
          </div>
          <button type="button" onClick={() => go("q-overview")} className="press rounded-control text-start text-question font-bold leading-[1.6] hover:text-ai">{question.title}</button>
          <StageProgress states={stageStates} onSelect={(s) => go(stageRoute[s])} />
          <NextStepView go={go} />
          {next.kind !== "done" && artifacts.some(item => item.artifactType === "brand_strategy" && item.isCurrent
            && item.decisionId === state.decision?.id && item.content?.format === "didrah-strategic-report-v1") &&
            <div><Button icon="doc" onClick={() => go("pdf")}>پیش‌نمایش PDF</Button></div>}
        </div>
        <aside className="grid content-start gap-3 border-line bg-raised p-5 max-lg:border-t lg:border-s lg:p-6">
          <div className="text-label font-semibold text-muted">{fa(options.length)} گزینه{hasEvidenceLinks ? " و پشتوانه هرکدام" : ""}</div>
          <ul className="divide-y divide-line">
            {options.map((o) => {
              const p = optionPath(o, findings, evidenceLinks, evidenceGaps);
              const missing = p.gaps.length + p.unsourced.length;
              const sourced = p.supports.length - missing;
              return (
                <li key={o.id}>
                  <button type="button" onClick={() => { dispatch({ type: "focus", optionId: o.id }); go("q-options"); }} className="press flex w-full items-center gap-3 py-2.5 text-start text-label hover:text-ai">
                    <b className="min-w-0 grow text-body">{o.letter} · {o.title}</b>
                    {hasEvidenceLinks && <EvidenceDots sourced={sourced} missing={missing} against={p.against.length} />}
                    {hasEvidenceLinks && <span className="w-[150px] shrink-0 whitespace-nowrap text-muted">{fa(sourced)} منبع{missing ? ` · ${fa(missing)} بدون پشتوانه` : ""}{p.against.length ? ` · ${fa(p.against.length)} مخالف` : ""}</span>}
                  </button>
                </li>
              );
            })}
          </ul>
          {hasEvidenceLinks && <p className="text-[12px] text-muted">هر نقطه یک یافته است؛ این امتیاز نیست.</p>}
          {keyNumber && key && (
            <div className="grid gap-1 border-t border-line pt-3">
              <div className="text-label font-semibold text-muted">عدد کلیدی</div>
              <p className="text-label"><TrustTag kind={key.kind} /> {keyNumber.provenance.metric} <NumberChip value={keyNumber} onOpen={(id) => { dispatch({ type: "selectNumber", id }); go("q-findings"); }} /></p>
              <p className="text-[12px] text-muted"><Ident>{keyNumber.provenance.source.fileName}</Ident>{keyNumber.provenance.coverage && ` · ${fa(keyNumber.provenance.coverage.covered)} از ${fa(keyNumber.provenance.coverage.total)}؛ ${keyNumber.provenance.coverage.note ?? ""}`}</p>
            </div>
          )}
          <Button className="justify-self-start" onClick={() => go("q-overview")}>ادامه این پرسش</Button>
        </aside>
      </article>

      <div className={`grid gap-4 ${activity ? "md:grid-cols-3" : "md:grid-cols-2"}`}>
        {activity && (
        <Card className="p-4">
          <Label className="mb-2 font-semibold">از آخرین بازدید شما</Label>
          <ul className="divide-y divide-line text-label">
            {activity.map((a) => (
              <li key={a.id} className="flex gap-3 py-2">
                <time className="w-12 shrink-0 text-faint">{a.at}</time>
                <span className={a.tone === "attention" ? "text-ink" : "text-ink-2"}>{a.tone === "attention" && <Icon name="warn" size={13} className="me-1 inline text-attention" />}{a.text}</span>
              </li>
            ))}
          </ul>
        </Card>
        )}
        <Card className="p-4">
          <Label className="mb-2 font-semibold">نیازمند بازبینی</Label>
          {reviews.length === 0 ? (
            <p className="text-label text-muted">فعلاً موردی برای بازبینی نیست. اگر سندی تغییر کند، خروجی‌هایی که از آن ساخته شده‌اند اینجا نمایش داده می‌شوند.</p>
          ) : (
            <ul className="grid gap-2 text-label">
              {reviews.map((r) => <li key={r.id}><b>{r.title} نسخه {fa(r.version)}</b><div className="text-muted">{r.reviewReason}</div></li>)}
            </ul>
          )}
          <Button size="sm" variant="quiet" className="mt-2 -ms-3" onClick={() => go("map")}>نمایش در نقشه استراتژی</Button>
        </Card>
        <Card className="p-4">
          <Label className="mb-2 font-semibold">پرسش‌های دیگر</Label>
          <ul className="grid gap-2.5 text-label">
            {others.map((q) => (
              <li key={q.id}>
                <button type="button" onClick={() => (domains.find((d) => d.id === q.domainId)?.availability === "live" ? openQuestion(q.id) : dispatch({ type: "toast", text: "این حوزه هنوز اجرا نمی‌شود. پرسش ذخیره شده تا وقتی فعال شود." }))} className="press w-full rounded-control text-start hover:text-ai">
                  <span className="block font-semibold">{q.title}</span>
                  <span className="text-muted">{domainName(q.domainId)} · {q.stateLabel}</span>
                </button>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}
