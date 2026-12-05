import { useRouter, useSearchParams } from "next/navigation";
import type { ArtifactVersion, ArtifactVersionDetail, StrategicReport } from "@/lib/didrah/types";
import { BrandLockup } from "../Brand";
import { useEffect, useState } from "react";
import { BriefDocument, reportStatusLabel } from "../BriefDocument";
import { DecisionBrief } from "../DecisionBrief";
import { ProvenancePanel } from "../Provenance";
import { Button, Dialog } from "../ui";
import type { Route } from "../data/context";
import { useDidrah as useStore, useDidrahContext } from "../data/context";

function useBriefProps(go: (r: Route) => void, onNumber: (id: string) => void) {
  const st = useStore();
  const domainName = st.domains.find((d) => d.id === st.question.domainId)?.name ?? "";
  return {
    question: st.question.title,
    domainName,
    run: st.run,
    options: st.options,
    chosenId: st.state.chosenOptionId ?? (st.state.decision?.choice.kind === "option" ? st.state.decision.choice.optionId : undefined),
    keyFindings: st.findings.filter((f) => f.status === "normal" && f.sources.length > 0).slice(0, 3),
    numbers: st.numbers,
    openItems: st.needs.filter((n) => !n.answer && n.browserSupported),
    affects: st.artifacts.filter((a) => a.derivedFrom).map((a) => a.title),
    eligible: st.eligibility.eligible && !st.state.decision,
    ineligibleReason: st.state.decision ? "تصمیم ثبت شده است" : st.eligibility.eligible ? undefined : st.eligibility.reason,
    onOpenNumber: onNumber,
    onChoose: (id: string) => st.dispatch({ type: "choose", optionId: id }),
    onDecide: () => go("q-decision"),
    onAnswerNeeds: () => go("q-evidence"),
  };
}

/** Shared screen in a meeting: large, read-only, numbers still open to their source. */
export function MeetingScreen({ go }: { go: (r: Route) => void }) {
  const st = useStore();
  const [num, setNum] = useState<string | null>(null);
  const props = useBriefProps(go, setNum);
  return (
    <div className="min-h-dvh bg-paper">
      <div className="no-print flex items-center justify-between border-b border-line px-6 py-3">
        <span className="flex items-center gap-2 font-extrabold text-ink-2"><BrandLockup size={24} /> · نمای جلسه</span>
        <Button size="sm" onClick={() => go("q-options")}>خروج از نمای جلسه</Button>
      </div>
      <div className="mx-auto max-w-[1200px] px-6 py-10">
        <DecisionBrief variant="meeting" {...props} />
      </div>
      <Dialog open={num !== null} onClose={() => setNum(null)} title="منبع این عدد">
        <div className="-m-4"><ProvenancePanel value={num ? st.numbers[num] ?? null : null} /></div>
      </Dialog>
    </div>
  );
}

/** The same brief, stacked, inside a phone frame for review. On a real phone it is the page itself. */
export function PhoneScreen({ go }: { go: (r: Route) => void }) {
  const st = useStore();
  const [num, setNum] = useState<string | null>(null);
  const props = useBriefProps(go, setNum);
  return (
    <div className="min-h-dvh bg-canvas py-6">
      <div className="no-print mx-auto mb-4 flex max-w-[400px] items-center justify-between px-4 text-label text-muted">
        <span>نمای موبایل · خلاصه تصمیم</span>
        <button type="button" onClick={() => go("q-findings")} className="press rounded-control px-2 py-1 text-ai hover:bg-ai-soft">بازگشت به میز</button>
      </div>
      <div className="relative mx-auto w-[min(390px,100%)] overflow-hidden rounded-[40px] border-[10px] border-[#1c2030] bg-canvas max-[420px]:rounded-none max-[420px]:border-0">
        <div dir="ltr" className="flex justify-between bg-card px-6 pb-1 pt-2 text-[12px] font-semibold"><span>15:05</span><span>5G ▮▮▮</span></div>
        <div className="flex items-center gap-2 border-b border-line bg-card px-4 py-2.5 font-extrabold text-ai"><BrandLockup size={22} /></div>
        <div className="max-h-[720px] overflow-y-auto p-4">
          <DecisionBrief variant="phone" {...props} />
        </div>
        {num && (
          <div className="absolute inset-0 z-10 flex flex-col justify-end bg-ink/30" onClick={() => setNum(null)}>
            <div role="dialog" aria-modal="true" aria-label="منشأ عدد" className="max-h-[80%] overflow-y-auto rounded-t-[20px] bg-card" onClick={(e) => e.stopPropagation()}>
              <div className="mx-auto mt-2 h-1 w-10 rounded-full bg-line-2" />
              <ProvenancePanel value={st.numbers[num] ?? null} onClose={() => setNum(null)} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/** Print route for PDF generation. Server-side rendering of this view to PDF is not implemented yet. */
export function PdfScreen({ go }: { go: (r: Route) => void }) {
  const st = useStore();
  const d = st.state.decision;
  return (
    <div className="min-h-dvh bg-sunken pb-10">
      <div className="no-print sticky top-0 z-10 flex flex-wrap items-center gap-3 border-b border-line bg-card px-4 py-3">
        <b>پیش‌نمایش دستورکار PDF</b>
        <span className="text-label text-muted">A4 · راست‌به‌چپ · {d?.approval === "approved" ? "نسخه تأییدشده" : "پیش‌نویس"}</span>
        <div className="ms-auto flex flex-wrap gap-2">
          <Button size="sm" variant="primary" icon="doc" unavailableReason="تولید PDF هنوز در سرور پیاده نشده است. این صفحه همان نمایی است که سرور به PDF تبدیل خواهد کرد.">دریافت PDF</Button>
          <Button size="sm" onClick={() => go("q-outputs")}>بازگشت</Button>
        </div>
      </div>
      <div className="px-4 pt-6">
        <BriefDocument
          orgName={st.project.name}
          domainName={st.domains.find((x) => x.id === st.question.domainId)?.name ?? ""}
          question={st.question.title}
          version={d ? d.version : (st.artifacts.find((a) => !a.derivedFrom && a.status === "approved")?.version ?? 1)}
          status={d?.approval === "approved" ? "approved" : "draft"}
          generatedAt={st.project.today?.label}
          decision={d}
          options={st.options}
          findings={st.findings.filter((f) => f.status !== "superseded").slice(0, 5)}
          numbers={st.numbers}
          sources={st.briefSources}
          chartNumberId={Object.values(st.numbers).find((n) => n.provenance.series?.length)?.id}
        />
      </div>
    </div>
  );
}

const editableSections = new Set([
  "executive_summary", "value_proposition", "brand_architecture", "brand_principles", "proof_points", "kpis",
]);

export function ReportScreen({ go }: { go: (r: Route) => void }) {
  const { artifacts, state } = useStore();
  const versionId = useSearchParams().get("artifact");
  const artifact = versionId ? artifacts.find(item => item.id === versionId) : artifacts.find(item =>
    item.artifactType === "brand_strategy" && item.isCurrent && item.decisionId === state.decision?.id
    && item.content?.format === "didrah-strategic-report-v1");
  if (!artifact?.content || artifact.content.format !== "didrah-strategic-report-v1") {
    return <div className="mx-auto max-w-2xl p-6">
      <p>سند این تصمیم هنوز ساخته نشده است.</p>
      <Button className="mt-3" onClick={() => go("q-outputs")}>خروجی‌ها</Button>
    </div>;
  }
  return <ReportView key={artifact.id} report={{ ...artifact, content: artifact.content }} go={go} />;
}

function ReportView({ report, go }: { report: ArtifactVersion & { content: StrategicReport }; go: (r: Route) => void }) {
  const { project, question, state, dispatch } = useStore();
  const { loadArtifactDetail, reviseReport, hrefFor } = useDidrahContext();
  const router = useRouter();
  const [detail, setDetail] = useState<ArtifactVersionDetail | null>(null);
  const [detailError, setDetailError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [editing, setEditing] = useState<StrategicReport | null>(null);
  const [approving, setApproving] = useState(false);
  const [note, setNote] = useState("");
  const editable = report.isCurrent && report.decisionId === state.decision?.id && !("status" in question && question.status === "archived");
  const approval = detail?.events.filter(event => event.action === "approved").at(-1);

  useEffect(() => {
    let live = true;
    void loadArtifactDetail(report.id).then(
      result => { if (live) { setDetail(result); setDetailError(""); } },
      error => { if (live) setDetailError(error instanceof Error ? error.message : "جزئیات سند دریافت نشد."); },
    );
    return () => { live = false; };
  }, [report.id, report.status, loadArtifactDetail, attempt]);

  return <div className="didrah-report-screen min-h-dvh bg-canvas p-4">
    <div className="no-print mx-auto mb-4 grid max-w-3xl gap-3">
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => go("q-outputs")}>بازگشت به خروجی‌ها</Button>
        <Button icon="doc" disabled={report.status === "approved" && !detail} onClick={() => window.print()}>چاپ / PDF</Button>
        {editable && <Button disabled={!detail || state.busy} onClick={() => setEditing(report.content)}>ویرایش</Button>}
        {editable && report.status !== "approved" && report.status !== "superseded" &&
          <Button variant="decide" disabled={state.busy} onClick={() => setApproving(true)}>تأیید با یادداشت</Button>}
        {editable && report.artifactType === "brand_strategy" && report.status === "approved" &&
          <Button variant="primary" disabled={state.busy} onClick={() => dispatch({ type: "deriveBriefs" })}>ساخت بریف ارتباطات و طراحی</Button>}
      </div>
      {detailError && <p role="alert">{detailError}{" "}<Button onClick={() => setAttempt(value => value + 1)}>تلاش دوباره</Button></p>}
      {editing && <form className="grid gap-3 rounded-card border border-line bg-card p-4" onSubmit={async event => {
        event.preventDefault();
        if (!detail || state.busy) return;
        const success = await reviseReport(report, { ...editing, sections: editing.sections.map(section => ({ ...section, lines: section.lines.filter(line => line.trim()) })) }, detail.dependencies.map(item => item.upstreamId));
        if (success) {
          setEditing(null);
          if (report.artifactType !== "brand_strategy") go("q-outputs");
          else router.replace(hrefFor("pdf"));
        }
      }}>
        {editing.sections.filter(section => editableSections.has(section.key)).map(section => <label key={section.key}>
          {section.label}
          <textarea className="block w-full rounded-control border border-line p-2" rows={3}
            value={section.lines.join("\n")} onChange={event => {
              const lines = event.currentTarget.value.split("\n");
              setEditing({ ...editing, sections: editing.sections.map(item => item.key === section.key ? { ...item, lines } : item) });
            }} />
        </label>)}
        <div className="flex gap-2">
          <Button type="submit" variant="primary" disabled={state.busy}>ذخیره نسخه تازه</Button>
          <Button onClick={() => setEditing(null)}>انصراف</Button>
        </div>
      </form>}
      {approving && report.status !== "approved" && <form className="grid gap-2 rounded-card border border-line bg-card p-4"
        onSubmit={event => {
          event.preventDefault();
          if (!note.trim() || state.busy) return;
          dispatch({ type: "approve", versionId: report.id, reviewerNote: note.trim() });
        }}>
        <label>یادداشت بازبین<textarea required maxLength={2000} value={note} onChange={event => setNote(event.currentTarget.value)}
          className="block w-full rounded-control border border-line p-2" rows={3} /></label>
        <div className="flex gap-2">
          <Button type="submit" variant="decide" disabled={state.busy || !note.trim()}>ثبت تأیید</Button>
          <Button onClick={() => setApproving(false)}>انصراف</Button>
        </div>
      </form>}
      <p className="text-label text-muted">{reportStatusLabel[report.status]}</p>
    </div>
    <BriefDocument orgName={project.name} question={question.title} report={report} approval={approval} />
  </div>;
}
