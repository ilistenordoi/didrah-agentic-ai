import { SourceUpload } from "../SourceUpload";
import { useDidrahContext } from "../data/context";
import { ClarificationAnswer, ReadinessChecklist, StartAnalysisControl } from "../QuestionReadiness";
import { useState } from "react";
import { DecisionComposer } from "../DecisionComposer";
import { EvidenceAtlas, OptionPath, optionPath } from "../EvidenceAtlas";
import { NextStepCard, StageProgress } from "../NextStep";
import { FindingCard, NeedsYouPanel } from "../Findings";
import { Icon } from "../Icon";
import { OptionBoard } from "../OptionBoard";
import { NumberChip, ProvenancePanel } from "../Provenance";
import { QuestionSpine } from "../QuestionSpine";
import { RunNotice, RunTimeline } from "../RunStatus";
import { TrustTag } from "../TrustTag";
import { Button, Card, Chip, Dialog, Ident, Label, SectionTitle } from "../ui";
import { fa } from "@/lib/didrah/format";
import type { SpineSection, Stage } from "@/lib/didrah/types";
import type { Route } from "../data/context";
import { useDidrah as useStore } from "../data/context";
import type { NextStep } from "@/lib/didrah/workspace";

export function QuestionScreen({ route, go }: { route: Route; go: (r: Route) => void }) {
  const section = route.slice(2) as SpineSection;
  const st = useStore();
  const { run, spine, dispatch, state, question } = st;
  const domainName = st.domains.find((d) => d.id === question.domainId)?.name ?? "";
  const [historyOpen, setHistoryOpen] = useState(false);
  const showInspector = section === "findings" || section === "evidence" || (section === "options" && st.hasEvidenceLinks);
  const stepHome: Partial<Record<NextStep["kind"], SpineSection[]>> = { answer: ["evidence", "findings"], compare: ["options"], decide: ["decision", "options"], approve: ["outputs"], running: [], failed: [] };
  const showBar = section !== "overview" && st.next.kind !== "done" && !(stepHome[st.next.kind] ?? []).includes(section) && st.next.kind !== "running" && st.next.kind !== "failed";

  return (
    <div className="mx-auto max-w-[1440px] lg:grid lg:min-h-[calc(100dvh-110px)] lg:grid-cols-[230px_minmax(0,1fr)]">
      <aside className="min-w-0 border-line bg-canvas px-3 py-3 max-lg:border-b lg:border-e lg:py-5">
        <QuestionSpine items={spine} active={section} onSelect={(s) => go(`q-${s}`)} run={run} onOpenHistory={() => setHistoryOpen(true)} />
      </aside>

      <div className={`min-w-0 ${showInspector ? "xl:grid xl:grid-cols-[minmax(0,1fr)_320px]" : ""}`}>
        <div className="grid min-w-0 content-start gap-5 px-4 py-5 lg:px-7 [&>*]:min-w-0">
          <header>
            <div className="flex flex-wrap items-center gap-2">
              <Chip icon="conf" tone="human">حوزه: {domainName}</Chip>
              {question.upstream && <Chip>وابسته به: {question.upstream}</Chip>}
            </div>
            <h1 className="mt-2 font-display text-question font-bold">{question.title}</h1>
            <div className="mt-2 flex flex-wrap gap-2 md:hidden">
              <Button size="sm" icon="phone" onClick={() => go("phone")}>نمای خلاصه موبایل</Button>
            </div>
          </header>
          {run && !st.readiness && <RunNotice run={run} onRetry={() => dispatch({ type: "retry" })} onGoToNeeds={() => go("q-evidence")} />}
          {section !== "overview" && st.next.kind === "running" && <div role="status"><NextStepView go={go} /></div>}
          {showBar && <NextStepView variant="bar" go={go} />}
          {section === "overview" && <OverviewSection go={go} />}
          {section === "context" && <ContextSection go={go} />}
          {section === "evidence" && <EvidenceSection key={question.id} />}
          {section === "findings" && <FindingsSection go={go} />}
          {section === "options" && <OptionsSection go={go} />}
          {section === "decision" && <DecisionSection go={go} />}
          {section === "outputs" && <OutputsSection go={go} />}
        </div>
        {showInspector && (
          <aside aria-label="منشأ عدد" className="border-line bg-card max-xl:mx-4 max-xl:mb-6 max-xl:rounded-card max-xl:border xl:border-s xl:sticky xl:top-0 xl:h-dvh xl:overflow-y-auto">
            {section === "options" ? <OptionInspector go={go} /> : <ProvenancePanel value={state.selectedNumberId ? st.numbers[state.selectedNumberId] ?? null : null} onClose={() => dispatch({ type: "selectNumber", id: null })} onShowRows={() => go("q-evidence")} />}
          </aside>
        )}
      </div>

      <Dialog open={historyOpen} onClose={() => setHistoryOpen(false)} title="تاریخچه اجراها">
        <ul className="grid gap-3 text-label">
          {run && <li><b>اجرای {fa(run.number)}</b> · {run.startedAt}<div className="mt-1"><RunTimeline run={run} /></div></li>}
          {st.runHistory.map((h) => <li key={h.number} className="text-muted"><b className="text-ink-2">اجرای {fa(h.number)}</b> · {h.startedAt} · {h.summary}</li>)}
        </ul>
      </Dialog>
      <AskDrawer />
    </div>
  );
}

function ContextSection({ go }: { go: (r: Route) => void }) {
  const { question } = useStore();
  return (
    <section>
      <SectionTitle aside={<Button size="sm" unavailableReason="ویرایش زمینه هنوز به سرویس وصل نشده است. پس از اتصال، تغییر زمینه اجرای تازه پیشنهاد می‌دهد.">ویرایش زمینه</Button>}>پرسش و زمینه</SectionTitle>
      <Card>
        <dl className="divide-y divide-line">
          {question.context.map((c) => (
            <div key={c.label} className="grid gap-1 p-4 md:grid-cols-[160px_minmax(0,1fr)]">
              <dt className="text-label text-muted">{c.label}</dt>
              <dd className="m-0">{c.value}</dd>
            </div>
          ))}
        </dl>
      </Card>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button variant="primary" onClick={() => go("q-evidence")}>رفتن به منابع</Button>
        <Button onClick={() => go("q-findings")}>دیدن یافته‌ها</Button>
      </div>
    </section>
  );
}

function EvidenceSection() {
  const { needs, dispatch, sources, sourcePreview, readiness, project } = useStore();
  const [compact, setCompact] = useState(true);
  const [fileId, setFileId] = useState("");
  const { reload } = useDidrahContext();
  const readinessStyling = { unknown: { label: "بازبینی نشده", cls: "text-muted", icon: "file" as const }, ready: { label: "آماده", cls: "text-verified", icon: "done" as const }, issues: { label: "نیازمند بررسی", cls: "text-attention", icon: "warn" as const }, checking: { label: "در حال بررسی", cls: "text-ai", icon: "spinner" as const }, unsupported: { label: "پشتیبانی نمی‌شود", cls: "text-muted", icon: "x" as const } };
  return (
    <>
      {!project.isSample && <SourceUpload key={project.id} projectId={project.id} onChange={reload} onUploaded={file => setFileId(file.id)} />}
      <ReadinessChecklist fileId={fileId} setFileId={setFileId} />
      {readiness && <p className="text-label text-muted">
        <a className="underline" href={`/projects/${encodeURIComponent(project.id)}/sources`}>بارگذاری و پردازش فایل‌ها در منابع پروژه</a>
      </p>}
      {needs.filter(item => item.responseType === "manager_context" && item.id).map(item =>
        <Card key={item.id} className="grid gap-2 p-4"><p>{item.prompt}</p><ClarificationAnswer id={item.id}/></Card>)}
      <NeedsYouPanel items={needs.filter(item => item.responseType !== "manager_context")} onAnswer={(id, c) => dispatch({ type: "answer", id, choiceId: c })} onUndo={(id) => dispatch({ type: "undo", id })} />
      <section>
        <SectionTitle aside={<span className="text-label text-muted">مشترک در همه حوزه‌های پروژه</span>}>منابع این پرسش</SectionTitle>
        <ul className="grid gap-2">
          {sources.filter(f => !readiness || readiness.files.some(file => file.fileId === f.id)).map((f) => {
            const r = readinessStyling[f.readiness];
            return (
              <li key={f.id}>
                <Card className="flex flex-wrap items-center gap-x-4 gap-y-1 p-3.5">
                  <Icon name="file" className="text-muted" />
                  <Ident>{f.fileName}</Ident>
                  <span className="grow text-label text-muted">{f.detail}</span>
                  <span className={`inline-flex items-center gap-1 text-label font-semibold ${r.cls}`}><Icon name={r.icon} size={14} />{r.label}</span>
                </Card>
              </li>
            );
          })}
        </ul>

      </section>
      {sourcePreview && <section>
        <SectionTitle aside={
          <span className="flex items-center gap-3 text-label text-muted">مقادیر عیناً از فایل
            <button type="button" aria-pressed={compact} onClick={() => setCompact(!compact)} className="press rounded-control border border-line-2 bg-card px-2.5 py-1 text-ink-2 hover:bg-canvas">{compact ? "نمای فشرده" : "نمای باز"}</button>
          </span>}>پیش‌نمایش داده</SectionTitle>
        <div data-density={compact ? "compact" : undefined}><Card className="overflow-x-auto">
          <div className="border-b border-line px-4 py-2 text-label text-muted"><Ident>{`${sourcePreview.file} › ${sourcePreview.sheet}`}</Ident> · {fa(sourcePreview.rows.length)} ردیف از {fa(sourcePreview.totalRows)}</div>
          <table className="w-full min-w-[480px] border-collapse text-label">
            <thead>
              <tr>{sourcePreview.headers.map((h) => <th key={h} className="border-b border-line px-4 py-2 text-right font-medium text-muted"><Ident>{h}</Ident>{sourcePreview.flaggedColumns?.[h] && <span className="ms-1 text-attention">· {sourcePreview.flaggedColumns[h]}</span>}</th>)}</tr>
            </thead>
            <tbody>
              {sourcePreview.rows.map((r, i) => {
                const empty = r.slice(1).every((c) => c === "—");
                return (
                  <tr key={i} className={empty ? "bg-attention-soft" : ""}>
                    {r.map((c, j) => <td key={j} className="num-check border-b border-line px-4 py-2 text-right">{empty && j === 1 ? <span className="font-sans text-attention" dir="rtl">داده‌ای برای این دوره موجود نیست</span> : c}</td>)}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card></div>
      </section>}
    </>
  );
}

function FindingsSection({ go }: { go: (r: Route) => void }) {
  const { findings, needs, numbers, state, dispatch, options, evidenceLinks, evidenceGaps, hasEvidenceLinks, run, missingInformation, assumptions } = useStore();
  const open = needs.filter((n) => !n.answer);
  const focus = options.find((o) => o.id === state.focusOptionId);
  const view = hasEvidenceLinks ? state.findingsView : "list";
  return (
    <>
      {open.length > 0 && <NeedsYouPanel items={open.filter(item => item.responseType !== "manager_context")} onAnswer={(id, c) => dispatch({ type: "answer", id, choiceId: c })} />}
      <section>
        <SectionTitle
          hint={view === "map" ? "روی یک گزینه بزنید تا ببینید به کدام یافته‌ها و منابع تکیه دارد." : "یافته‌های دیدراه از داده‌های شما، هرکدام با نوع و منبعش."}
          aside={hasEvidenceLinks &&
            <div role="group" aria-label="نمای یافته‌ها" className="inline-flex overflow-hidden rounded-control border border-line-2 bg-card text-label">
              {(["list", "map"] as const).map((v) => (
                <button key={v} type="button" aria-pressed={view === v} onClick={() => dispatch({ type: "view", view: v })} className={`press inline-flex min-h-9 items-center gap-1.5 px-3 ${view === v ? "bg-ai-soft font-semibold text-ai" : "text-ink-2 hover:bg-canvas"}`}>
                  <Icon name={v === "list" ? "ledger" : "map"} size={14} />{v === "list" ? "فهرست" : "نقشه"}
                </button>
              ))}
            </div>
          }>یافته‌ها</SectionTitle>
        {view === "list" ? (
          <>
            <TrustLegend />
            {Object.keys(numbers).length > 0 && <section className="my-3 rounded-card border border-line p-3" aria-label="محاسبات ثبت‌شده">
              <h3 className="font-semibold">محاسبات ثبت‌شده</h3>
              <ul className="mt-2 grid gap-2">{Object.values(numbers).map(number => (
                <li key={number.id}><bdi>{number.provenance.metric}</bdi>{" "}<NumberChip value={number}
                  selected={number.id === state.selectedNumberId} onOpen={id => dispatch({ type: "selectNumber", id })} /></li>
              ))}</ul>
            </section>}
            <div className="mt-3 grid gap-3">
              {findings.map((f) => (
                <FindingCard key={f.id} finding={f} numbers={numbers} selectedNumberId={state.selectedNumberId} onOpenNumber={(id) => dispatch({ type: "selectNumber", id })} onAsk={(id) => dispatch({ type: "ask", findingId: id })} />
              ))}
            </div>
          </>
        ) : (
          <div className="grid gap-4">
            <div className="md:hidden">
              <p className="mb-2 text-label text-muted">در گوشی، به‌جای نقشه، پشتوانه هر گزینه به‌صورت فهرست نمایش داده می‌شود.</p>
              <div role="group" aria-label="گزینه‌ها" className="flex flex-wrap gap-2">
                {options.map((o) => (
                  <button key={o.id} type="button" aria-pressed={o.id === state.focusOptionId} onClick={() => dispatch({ type: "focus", optionId: o.id })} className={`press min-h-10 rounded-full border-[1.5px] border-ai px-3.5 text-label font-bold ${o.id === state.focusOptionId ? "bg-ai text-on-accent" : "bg-card text-ai"}`}>{o.letter} · {o.title}</button>
                ))}
              </div>
            </div>
            <div className="max-md:hidden"><EvidenceAtlas options={options} findings={findings} links={evidenceLinks} gaps={evidenceGaps} focusOptionId={state.focusOptionId} onFocus={(id) => dispatch({ type: "focus", optionId: id })} numbers={numbers} selectedNumberId={state.selectedNumberId} onOpenNumber={(id) => dispatch({ type: "selectNumber", id })} /></div>
            {focus ? (
              <Card className="p-4"><OptionPath path={optionPath(focus, findings, evidenceLinks, evidenceGaps)} numbers={numbers} selectedNumberId={state.selectedNumberId} onOpenNumber={(id) => dispatch({ type: "selectNumber", id })} /></Card>
            ) : (
              <p className="text-label text-muted">هنوز گزینه‌ای انتخاب نکرده‌اید. خط‌های آبی نشان می‌دهند هر یافته از کدام منبع آمده و از کدام گزینه پشتیبانی می‌کند.</p>
            )}
          </div>
        )}
        {assumptions.length > 0 && <div className="mt-4">
          <h3 className="font-semibold">فرض‌ها</h3>
          <ul className="list-disc ps-6">{assumptions.map((item, index) => <li key={index}>{item}</li>)}</ul>
        </div>}
        {missingInformation.length > 0 && <div className="mt-4">
          <h3 className="font-semibold">داده‌هایی که کم است</h3>
          <ul className="list-disc ps-6">{missingInformation.map((item, index) => <li key={index}>{item}</li>)}</ul>
        </div>}
        {!!run?.limitations.length && <details className="mt-4 rounded-control border border-line p-3">
          <summary className="cursor-pointer font-semibold">محدودیت‌های این اجرا ({fa(run.limitations.length)})</summary>
          <ul className="mt-2 list-disc ps-6 text-label">{run.limitations.map((item, index) => <li key={index}>{item}</li>)}</ul>
        </details>}
      </section>
      <div><Button variant="primary" onClick={() => go("q-options")}>مقایسه گزینه‌ها</Button></div>
    </>
  );
}

function TrustLegend() {
  const kinds = ["fact", "calculation", "confirmation", "assumption", "interpretation", "hypothesis"] as const;
  return (
    <details className="group rounded-card border border-line bg-card px-4 py-2.5 text-label">
      <summary className="cursor-pointer list-none font-semibold text-ai marker:hidden">راهنمای برچسب‌ها <span className="font-normal text-muted">نوع هر جمله نشان می‌دهد چقدر می‌توانید به آن تکیه کنید.</span></summary>
      <ul className="mt-3 grid gap-2 sm:grid-cols-2">
        {kinds.map((k) => <li key={k} className="flex items-center gap-2"><TrustTag kind={k} /><span className="text-muted">{trustHelp[k]}</span></li>)}
      </ul>
    </details>
  );
}

const trustHelp = {
  fact: "مستقیم از یک منبع؛ قابل ارجاع",
  calculation: "دیدراه محاسبه کرده است؛ روی عدد بزنید تا فرمول و سلول‌ها را ببینید",
  confirmation: "شما تأیید کرده‌اید",
  assumption: "فرض شده؛ منبعی پشتش نیست",
  interpretation: "برداشت از چند یافته؛ رابطه علّی ثابت نشده",
  hypothesis: "باید آزموده شود؛ هنوز پشتوانه‌ای ندارد",
} as const;

function OptionsSection({ go }: { go: (r: Route) => void }) {
  const { options, state, dispatch, eligibility, criteria, hasEvidenceLinks, run, canStart, next } = useStore();
  const partial = run?.state === "partial";
  return (
    <section>
      <SectionTitle hint={`${fa(options.length)} گزینه ممکن، کنار هم.${hasEvidenceLinks ? " پشتوانه هر گزینه را ببینید،" : ""} به معیارهای خودتان امتیاز بدهید و یکی را انتخاب کنید.`} aside={<span className="text-label text-muted">امتیازها را شما می‌دهید؛ دیدراه وزن‌دهی پنهان ندارد</span>}>گزینه‌ها</SectionTitle>
      {partial && <Card className="mb-3 flex flex-wrap items-center gap-3 p-3">
        <p>این اجرا کامل نشد؛ گزینه‌ها فقط برای مطالعه‌اند. برای ثبت تصمیم، بررسی را دوباره اجرا کنید.</p>
        <Button variant="primary" disabled={state.busy || next.kind === "running"}
          unavailableReason={!canStart && !state.busy ? "برای شروع، آمادگی منابع را بررسی کنید." : undefined}
          onClick={() => dispatch({ type: "retry" })}>اجرای دوباره</Button>
      </Card>}
      <OptionBoard.Root options={options} label="مقایسه گزینه‌ها" pathOptionId={state.focusOptionId} onShowPath={hasEvidenceLinks ? (id) => dispatch({ type: "focus", optionId: id }) : undefined}>
        {criteria.map((c) => <OptionBoard.Criterion key={c.id} criterion={c} onRate={(o, cr, r) => dispatch({ type: "rate", optionId: o, criterionId: cr, rating: r })} />)}
        {!partial && <OptionBoard.Actions chosenId={state.chosenOptionId} onChoose={(id) => { dispatch({ type: "choose", optionId: id }); go("q-decision"); }} unavailableReason={eligibility.eligible ? undefined : eligibility.reason ?? "امکان ثبت تصمیم وجود ندارد."} />}
      </OptionBoard.Root>
      {options.some(option => option.content) && <ul className="mt-4 grid gap-3 md:grid-cols-2">
        {options.map(option => option.content && <li key={option.id}><Card className="p-4">
          <h3 className="font-semibold">{option.title}</h3>
          {option.content.rationale && <p className="mt-2 whitespace-pre-wrap">{option.content.rationale}</p>}
          {!!option.content.risks?.length && <><h4 className="mt-3 font-semibold">ریسک‌ها</h4>
            <ul className="list-disc ps-5">{option.content.risks.map((risk, index) => <li key={index}>{risk}</li>)}</ul></>}
        </Card></li>)}
      </ul>}
      {!partial && <div className="mt-3 flex flex-wrap items-center gap-3">
        <Button variant="ghost" icon="pen" onClick={() => go("q-decision")}>تصمیم خودم را می‌نویسم</Button>
        {!eligibility.eligible && <span className="text-label text-attention">{eligibility.reason}</span>}
      </div>}
    </section>
  );
}

function DecisionSection({ go }: { go: (r: Route) => void }) {
  const { options, state, dispatch, eligibility, artifacts } = useStore();
  const d = state.decision;
  if (d && !eligibility.eligible)
    return (
      <section>
        <SectionTitle>تصمیم ثبت‌شده</SectionTitle>
        <Card className="border-human p-5">
          <TrustTag kind="confirmation" />
          <div className="mt-2 text-sub font-bold">{d.choice.label}</div>
          <p className="mt-2 text-ink-2">{d.rationale}</p>
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-label text-muted">
            <span>{d.decidedBy && <>{d.decidedBy} · </>}{d.decidedAt}</span><span>بر پایه اجرای {fa(d.runNumber)} {d.evidenceCount !== null && <> و {fa(d.evidenceCount)} یافته</>}</span>
            <span className={d.approval === "approved" ? "font-semibold text-verified" : "font-semibold text-human"}>{d.approval === "approved" ? `تأییدشده · ${d.approvedAt}` : "منتظر تأیید خروجی"}</span>
          </div>
        </Card>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button variant={d.approval === "approved" ? "secondary" : "decide"} onClick={() => go("q-outputs")}>خروجی‌ها</Button>
          <Button onClick={() => go("ledger")}>دفتر تصمیم‌ها</Button>
        </div>
      </section>
    );
  return (
    <section className="max-w-[720px]">
      <SectionTitle>ثبت تصمیم</SectionTitle>
      <DecisionComposer
        key={state.chosenOptionId ?? "none"}
        options={options}
        initialOptionId={state.chosenOptionId}
        eligibility={eligibility}
        affects={artifacts.filter((a) => a.domainId)}
        onSubmit={(x) => dispatch({ type: "decide", ...x })}
        onCancel={() => go("q-options")}
      />
    </section>
  );
}

function OutputsSection({ go }: { go: (r: Route) => void }) {
  const { artifacts, state, dispatch } = useStore();
  const d = state.decision;
  const statusLabel = { awaiting_review: ["منتظر بازبینی", "text-attention"], draft: ["پیش‌نویس", "text-human"], approved: ["تأییدشده", "text-verified"], needs_review: ["نیازمند بازبینی", "text-attention"], superseded: ["نسخه قبلی", "text-muted"] } as const;
  if (!d)
    return (
      <Card className="p-5">
        <div className="flex items-center gap-2 font-semibold text-ink-2"><Icon name="lock" />خروجی‌ها پس از ثبت تصمیم ساخته می‌شوند</div>
        <p className="mt-2 text-label text-muted">سند استراتژی برند، بیانیه جایگاه، ارزش پیشنهادی، معماری برند، اصول، نقاط اثبات، شاخص‌ها و دستورکارهای مشتق از تصمیم شما ساخته می‌شوند.</p>
        <Button className="mt-3" variant="primary" onClick={() => go("q-decision")}>رفتن به تصمیم</Button>
      </Card>
    );
  const brand = artifacts.find((a) => !a.derivedFrom && (!a.decisionId || a.decisionId === d?.id) && (a.status === "draft" || a.status === "approved" || a.status === "needs_review" || a.status === "awaiting_review"));
  if (!brand) return <Card className="p-5 text-label text-muted">سند این تصمیم هنوز ساخته نشده است. وقتی آماده شود، همین‌جا نمایش داده می‌شود.</Card>;
  return (
    <>
      <section>
        <SectionTitle>{brand.title} · نسخه {fa(brand.version)}</SectionTitle>
        <Card className="p-5">
          <div className="flex flex-wrap items-center gap-3">
            <span className={`text-label font-semibold ${statusLabel[brand.status][1]}`}>{statusLabel[brand.status][0]}</span>
            <span className="text-label text-muted">بر پایه تصمیم «{d.choice.label}»</span>
          </div>
          {brand.sections && brand.sections.length > 0 && (
            <dl className="mt-4 grid gap-3 text-body md:grid-cols-2">
              {brand.sections.map((x) => (
                <div key={x.label}><dt className="text-label text-muted">{x.label}</dt><dd className="m-0">{x.kind && <TrustTag kind={x.kind} />} {x.value}{x.note && <span className="text-muted"> ({x.note})</span>}</dd></div>
              ))}
            </dl>
          )}
          <div className="mt-5 flex flex-wrap gap-2">
            {d.approval === "pending" && <Button variant="decide" onClick={() => dispatch({ type: "approve", versionId: brand.id })}>تأیید نسخه {fa(brand.version)} با نام شما</Button>}
            <Button icon="doc" onClick={() => go("pdf")}>پیش‌نمایش دستورکار PDF</Button>
            <Button icon="screen" onClick={() => go("meeting")}>نمای جلسه</Button>
            <Button icon="doc" unavailableReason="تولید PDF هنوز در سرور پیاده نشده است. پیش‌نمایش در دسترس است.">دریافت PDF</Button>
          </div>
        </Card>
      </section>
      <section>
        <SectionTitle>نسخه‌ها و خروجی‌های وابسته</SectionTitle>
        <Card>
          <ul className="divide-y divide-line">
            {artifacts.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 p-4">
                <span className="font-semibold">{a.title} · نسخه {fa(a.version)}</span>
                <span className={`text-label font-semibold ${statusLabel[a.status][1]}`}>{statusLabel[a.status][0]}</span>
                <span className="grow text-label text-muted">{a.reviewReason ?? a.derivedFrom ?? a.updatedAt}</span>
                {a.status === "needs_review" && <Button size="sm" onClick={() => dispatch({ type: "toast", text: "بازبینی دستورکار در حوزه مقصد انجام می‌شود که هنوز اجرا نمی‌شود. نسخه قبلی تأییدشده محفوظ است." })}>بازبینی</Button>}
              </li>
            ))}
          </ul>
        </Card>
      </section>
    </>
  );
}

function OptionInspector({ go }: { go: (r: Route) => void }) {
  const { options, findings, numbers, state, dispatch, evidenceLinks, evidenceGaps } = useStore();
  const focus = options.find((o) => o.id === state.focusOptionId);
  if (!focus)
    return (
      <div className="p-5 text-label text-muted">
        <div className="mb-1 flex items-center gap-2 font-semibold text-ink-2"><Icon name="map" />پشتوانه گزینه</div>
        زیر هر گزینه «مستندات گزینه» را بزنید تا ببینید به کدام یافته‌ها و منابع تکیه دارد و کجا داده کم داریم.
      </div>
    );
  return (
    <div className="p-5">
      <OptionPath path={optionPath(focus, findings, evidenceLinks, evidenceGaps)} numbers={numbers} selectedNumberId={state.selectedNumberId} onOpenNumber={(id) => { dispatch({ type: "selectNumber", id }); go("q-findings"); }}
        footer={<Button size="sm" icon="map" onClick={() => { dispatch({ type: "view", view: "map" }); go("q-findings"); }}>نمایش روی نقشه</Button>} />
    </div>
  );
}

export function NextStepView({ variant = "focus", go }: { variant?: "focus" | "bar"; go: (r: Route) => void }) {
  const { next, dispatch, options, run, artifacts, hasEvidenceLinks, canStart, state } = useStore();
  const draft = artifacts.find((a) => !a.derivedFrom && (a.status === "draft" || a.status === "approved"));
  const prior = artifacts.find((a) => !a.derivedFrom && a.status === "approved" && a.id !== draft?.id);
  const failedStep = run?.events.find((e) => e.state === "failed")?.label;
  const reviewCount = artifacts.filter((a) => a.status === "needs_review").length;
  const bar = variant === "bar";
  switch (next.kind) {
    case "start":
      return <NextStepCard variant={variant} tone="ai" eyebrow="آماده بررسی" title="منابع آماده‌اند. بررسی را آغاز کنید." onOpen={() => go("q-evidence")}><StartAnalysisControl/></NextStepCard>;
    case "attach_sources":
      return <NextStepCard variant={variant} tone="attention" eyebrow="منابع داده" title="آمادگی را بررسی کنید و منبع خواندنی پیوست کنید." onOpen={() => go("q-evidence")}><Button onClick={() => go("q-evidence")}>چک‌لیست آمادگی</Button></NextStepCard>;
    case "archived":
      return <NextStepCard variant={variant} tone="ai" eyebrow="بایگانی" title="این پرسش بایگانی شده است."/>;

    case "running":
      return <NextStepCard variant={variant} tone="ai" eyebrow="دیدراه در حال کار است" title="اجرای تازه در حال تحلیل داده‌هاست. یافته‌های قبلی تا پایان آن در دسترس می‌مانند." why="لازم نیست منتظر بمانید؛ وقتی کار تمام شود یا پرسشی پیش بیاید، همین‌جا می‌بینید." />;
    case "failed":
      return <NextStepCard variant={variant} tone="danger" eyebrow="خطا: اجرای آخر کامل نشد" title={`${failedStep ? `«${failedStep}» ناتمام ماند.` : "اجرا ناتمام ماند."} یافته‌های اجرای قبلی محفوظ است.`} onOpen={() => dispatch({ type: "retry" })}><Button variant="primary" disabled={state.busy || (!canStart && !state.runState)} onClick={() => dispatch({ type: "retry" })}>اجرای دوباره</Button></NextStepCard>;
    case "answer": {
      const it = next.item;
      if (bar) return <NextStepCard variant="bar" tone="attention" eyebrow="" title={`${it.prompt} (${fa(next.remaining)} پرسش منتظر شما)`} onOpen={() => go("q-evidence")} />;
      return (
        <NextStepCard tone="attention" eyebrow={`پیش از سنجش گزینه‌ها · پرسش ${fa(1)} از ${fa(next.remaining)}`} title={it.prompt}
          why={it.impact || it.context ? <>{it.impact && <>چرا می‌پرسیم: {it.impact}</>}{it.context && <> منبع: <Ident>{it.context}</Ident></>}</> : undefined}
          after={next.remaining === 1 ? "با این پاسخ، همه گزینه‌ها آماده سنجش می‌شوند." : `پس از این، ${fa(next.remaining - 1)} پرسش دیگر باقی می‌ماند.`}>
          {it.responseType === "manager_context" && it.id && <ClarificationAnswer id={it.id}/>}
          {it.choices.map((c) => <Button key={c.id} variant={c.primary ? "primary" : c.id === "defer" ? "ghost" : "secondary"} onClick={() => dispatch({ type: "answer", id: it.id, choiceId: c.id })}>{c.label}</Button>)}
        </NextStepCard>
      );
    }
    case "compare":
      return <NextStepCard variant={variant} tone="ai" eyebrow="یافته‌ها آماده است" title={`${fa(options.length)} گزینه آماده است. ${hasEvidenceLinks ? "پشتوانه هرکدام را ببینید و " : ""}یکی را انتخاب کنید.`} why="دیدراه به گزینه‌ها امتیاز نمی‌دهد؛ فقط پشتوانه هرکدام را نشان می‌دهد و قضاوت با شماست." onOpen={() => go("q-options")}><Button variant="primary" onClick={() => go("q-options")}>مقایسه گزینه‌ها</Button>{hasEvidenceLinks && <Button onClick={() => { dispatch({ type: "view", view: "map" }); go("q-findings"); }} icon="map">دیدن نقشه یافته‌ها</Button>}</NextStepCard>;
    case "decide": {
      const o = options.find((x) => x.id === next.optionId);
      return <NextStepCard variant={variant} tone="human" eyebrow="تصمیم با شماست" title={o ? `گزینه «${o.letter} · ${o.title}» را انتخاب کرده‌اید. دلیلتان را بنویسید و تصمیم را ثبت کنید.` : "تصمیم خود را ثبت کنید."} why="تصمیم به نام شما و همراه با پیوند به همین اجرا و یافته‌هایش ذخیره می‌شود." onOpen={() => go("q-decision")}><Button variant="decide" onClick={() => go("q-decision")}>ثبت تصمیم</Button></NextStepCard>;
    }
    case "approve":
      return <NextStepCard variant={variant} tone="human" eyebrow="فقط یک قدم مانده" title={`${draft ? `${draft.title} نسخه ${fa(draft.version)}` : "سند تازه"} از تصمیم شما ساخته شد. آن را بخوانید و تأیید کنید.`} why={prior ? `تا تأیید نکنید، نسخه ${fa(prior.version)} مبنای خروجی‌های وابسته می‌ماند.` : "تا تأیید نکنید، این سند مبنای کار دیگری نمی‌شود."} onOpen={() => go("q-outputs")}><Button variant="decide" onClick={() => go("q-outputs")}>بررسی و تأیید</Button></NextStepCard>;
    case "done":
      return <NextStepCard variant={variant} tone="verified" eyebrow="این پرسش بسته شد" title={`تصمیم ثبت شد.${reviewCount ? ` ${fa(reviewCount)} خروجی وابسته برای بازبینی علامت‌گذاری شده است.` : ""}`} onOpen={() => go("q-outputs")}><Button onClick={() => go("meeting")} icon="screen">نمای جلسه</Button><Button onClick={() => go("pdf")} icon="doc">پیش‌نمایش PDF</Button></NextStepCard>;
  }
}

function OverviewSection({ go }: { go: (r: Route) => void }) {
  const { findings, numbers, dispatch, stageStates, run, hasEvidenceLinks } = useStore();
  const sectionFor: Record<Stage, Route> = { frame: "q-context", ground: "q-evidence", weigh: "q-options", commit: "q-decision" };
  const top = findings.filter((f) => f.status === "normal" && f.sources.length > 0).slice(0, 3);
  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
      <div className="grid content-start gap-4">
        <StageProgress states={stageStates} onSelect={(s) => go(sectionFor[s])} />
        <NextStepView go={go} />
        <p className="text-label text-muted">لازم نیست مرحله‌به‌مرحله پیش بروید؛ هر بخش از فهرست بخش‌ها در دسترس است.</p>
      </div>
      <section aria-label="آنچه تا اینجا می‌دانیم" className="grid content-start gap-3">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-body font-bold">آنچه تا اینجا می‌دانیم</h2>
          {run && <span className="text-label text-muted">از اجرای {fa(run.number)}</span>}
        </div>
        {top.map((f) => (
          <FindingCard key={f.id} finding={f} numbers={numbers} onOpenNumber={(id) => { dispatch({ type: "selectNumber", id }); go("q-findings"); }} />
        ))}
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => go("q-findings")}>همه {fa(findings.length)} یافته</Button>
          {hasEvidenceLinks && <Button size="sm" icon="map" onClick={() => { dispatch({ type: "view", view: "map" }); go("q-findings"); }}>نقشه یافته‌ها</Button>}
        </div>
      </section>
    </div>
  );
}

function AskDrawer() {
  const { state, dispatch, findings, chat, project } = useStore();
  const f = findings.find((x) => x.id === state.askFindingId);
  if (!f) return null;
  return (
    <div className="fixed inset-0 z-40 bg-ink/20" onClick={() => dispatch({ type: "ask", findingId: null })}>
      <aside role="dialog" aria-modal="true" aria-label="گفت‌وگو درباره یافته" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.key === "Escape" && dispatch({ type: "ask", findingId: null })} className="absolute inset-y-0 start-0 flex w-[min(440px,100vw)] flex-col border-e border-line bg-card [overscroll-behavior:contain]">
        <div className="flex items-center justify-between border-b border-line p-4">
          <b>گفت‌وگو درباره این یافته</b>
          <button type="button" autoFocus onClick={() => dispatch({ type: "ask", findingId: null })} aria-label="بستن" className="press grid size-10 place-items-center rounded-control text-muted hover:bg-canvas"><Icon name="close" /></button>
        </div>
        <div className="border-b border-line bg-canvas p-4 text-label"><TrustTag kind={f.kind} /> <span className="text-ink-2">{f.text.map((s) => s.t).join("")}</span></div>
        <div className="grow space-y-3 overflow-y-auto p-4">
          {project.isSample && <Label>نمونه گفت‌وگو</Label>}
          {chat.map((c) => (
            <div key={c.id} className={`rounded-card p-3 text-label ${c.role === "manager" ? "ms-8 bg-human-soft" : "me-8 bg-ai-soft"}`}>
              <div className="mb-1 font-semibold">{c.role === "manager" ? "شما" : "دیدراه"}</div>{c.text}
            </div>
          ))}
        </div>
        <div className="border-t border-line p-4">
          <label htmlFor="ask" className="sr-only">پرسش شما</label>
          <textarea id="ask" rows={2} disabled className="w-full rounded-control border border-line-2 bg-field p-2 opacity-60" placeholder="پرسش درباره این یافته…" />
          <p className="mt-1 text-label text-muted">گفت‌وگو درباره یافته هنوز به سرویس وصل نشده است. پس از اتصال، به همین یافته و اجرا پیوند می‌ماند.</p>
        </div>
      </aside>
    </div>
  );
}
