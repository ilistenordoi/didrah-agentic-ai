import { SourceUpload } from "../SourceUpload";
import { Icon } from "../Icon";
import { DecisionHorizon, type HorizonEvent } from "../DecisionHorizon";
import { Badge, StrategyBoard, type BoardCard } from "../StrategyBoard";
import { TrustTag } from "../TrustTag";
import { Button, Card, Ident, Label } from "../ui";
import { fa } from "@/lib/didrah/format";
import type { Route } from "../data/context";
import { useDidrah as useStore, useDidrahContext } from "../data/context";

const MONTHS = ["فروردین", "اردیبهشت", "خرداد", "تیر", "مرداد", "شهریور", "مهر", "آبان", "آذر", "دی", "بهمن", "اسفند"];
/** First day of each solar month as a day of the year (months 1–6 have 31 days, 7–11 have 30). */
const monthStart = (m: number) => (m <= 6 ? (m - 1) * 31 + 1 : 186 + (m - 7) * 30 + 1);

export function LedgerScreen() {
  const { project, derived, state, openQuestion } = useDidrahContext();
  if (!project) return null;
  const { decisions, domains } = project;
  const today = project.today?.day;
  const from = today === undefined ? 1 : Math.max(1, today - 70);
  const to = today === undefined ? 365 : Math.min(365, today + 79);
  const months = MONTHS.map((label, i) => ({ day: monthStart(i + 1), label })).filter(m => m.day >= from && m.day <= to);
  const dn = (id: string) => domains.find(d => d.id === id)?.name;
  const events: HorizonEvent[] = project.history.flatMap(event => event.day === null ? [] : [{ ...event, day: event.day }]);
  return (
    <div className="mx-auto max-w-[1100px] px-4 py-6">
      <Label>دفتر تصمیم‌ها</Label>
      <h1 className="mt-1 text-title font-bold">مسیر تصمیم‌های {project.name}</h1>
      <p className="mt-2 max-w-[68ch] text-ink-2">هر تصمیم همراه با دلیل، پشتوانه و نسخه‌اش. خط زمان فقط رویدادهای ثبت‌شده را نشان می‌دهد.</p>
      {today !== undefined && <div className="mt-5">
        <DecisionHorizon events={events.filter((e) => e.day >= from && e.day <= to)} today={today} from={from} to={to} months={months} />
      </div>}
      <h2 className="mt-8 text-sub font-bold">همه تصمیم‌ها</h2>
      {decisions.length === 0 && <p className="mt-3 text-muted">هنوز تصمیمی ثبت نشده است.</p>}
      <ol className="mt-3 grid gap-3">
        {decisions.map((d) => (
          <li key={d.id}>
            <Card className="p-5">
              <div className="flex flex-wrap items-center gap-2 text-label text-muted">
                <span className="text-ai">{dn(d.domainId)}</span><span>·</span><span>{d.decidedAt}</span><span>·</span>{d.version !== null && <span>نسخه {fa(d.version)}</span>}
                <span className={`ms-auto font-semibold ${d.approval === "approved" ? "text-verified" : "text-human"}`}>{d.approval === "approved" ? `تأییدشده ${d.approvedAt}` : "منتظر تأیید"}</span>
              </div>
              <div className="mt-2 text-label text-muted">{d.questionTitle}</div>
              <div className="mt-1 flex flex-wrap items-center gap-2"><TrustTag kind="confirmation" /><b className="text-sub">{d.choice.label}</b></div>
              <p className="mt-2 text-ink-2">{d.rationale}</p>
              <div className="mt-2 text-label text-muted">{d.decidedBy && <>{d.decidedBy} · </>}اجرای {fa(d.runNumber)}{d.evidenceCount !== null && <> · {fa(d.evidenceCount)} یافته</>}</div>
              {derived && d.id === state.decision?.id && <Button size="sm" className="mt-3" onClick={() => openQuestion(derived.question.id)}>باز کردن پرسش</Button>}
            </Card>
          </li>
        ))}
      </ol>
    </div>
  );
}

export function MapScreen({ go }: { go: (r: Route) => void }) {
  const { artifacts, next, stageStates, state, needs, decisions, dispatch, project, question, domains, questions, findings, options, openQuestion } = useStore();
  const saved = () => dispatch({ type: "toast", text: "این حوزه پیش‌نمایش است و هنوز اجرا نمی‌شود. پرسش ذخیره شده تا وقتی فعال شود." });
  const openNeeds = needs.filter((n) => !n.answer && n.browserSupported).length;
  const current = (Object.entries(stageStates).find(([, v]) => v === "current")?.[0] ?? "commit") as BoardCard["stage"];
  const reviews = artifacts.filter((a) => a.status === "needs_review");
  const d1 = state.decision;
  const cards: BoardCard[] = [
    ...decisions.filter((d) => d.id !== d1?.id).map((d): BoardCard => ({ id: d.id, domainId: d.domainId, stage: "commit", title: d.choice.label, tone: "done", badges: <Badge tone="human">تصمیم شما · {d.decidedAt}</Badge>, onOpen: () => go("ledger") })),
    next.kind === "done" || d1
      ? { id: question.id, domainId: question.domainId, stage: "commit", title: question.title, tone: next.kind === "done" ? "done" : "current", badges: <Badge tone="human">{d1?.approval === "approved" ? "تصمیم شما · تأییدشده" : "تصمیم شما · منتظر تأیید"}</Badge>, onOpen: () => go("q-overview") }
      : { id: question.id, domainId: question.domainId, stage: current, title: question.title, tone: "current", badges: <>{openNeeds > 0 && <Badge tone="attention">{fa(openNeeds)} پرسش منتظر شما</Badge>}<Badge>{fa(findings.length)} یافته · {fa(options.length)} گزینه</Badge></>, action: <Button size="sm" variant="primary" onClick={() => go("q-overview")}>ادامه</Button>, onOpen: () => go("q-overview") },
    ...questions.filter((q) => q.id !== question.id).map((q): BoardCard => {
      const live = domains.find((d) => d.id === q.domainId)?.availability === "live";
      return { id: q.id, domainId: q.domainId, stage: "frame", title: q.title, tone: live ? "current" : "saved", badges: <Badge>{q.stateLabel}</Badge>, onOpen: live ? () => openQuestion(q.id) : saved };
    }),
    ...artifacts.filter((a) => a.domainId).map((a): BoardCard => ({ id: a.id, domainId: a.domainId!, stage: "commit", title: `${a.title} نسخه ${fa(a.version)}`, tone: a.status === "needs_review" ? "review" : "done", badges: a.status === "needs_review" ? <Badge tone="attention">نیازمند بازبینی</Badge> : <Badge tone="verified">تأییدشده</Badge> })),
  ];
  const liveNames = domains.filter((d) => d.availability === "live").map((d) => `حوزه ${d.name}`).join(" و ");
  const kpis = [
    { n: openNeeds, label: "پرسش منتظر پاسخ شما", tone: openNeeds ? "text-attention" : "" },
    { n: d1 && d1.approval === "pending" ? 1 : 0, label: "تصمیم منتظر تأیید شما", tone: d1 && d1.approval === "pending" ? "text-human" : "" },
    { n: reviews.length, label: "خروجی نیازمند بازبینی", tone: reviews.length ? "text-attention" : "" },
    { n: decisions.length, label: "تصمیم ثبت‌شده", tone: "text-human" },
  ];
  return (
    <div className="mx-auto max-w-[1240px] px-4 py-6 lg:px-6">
      <Label>نقشه استراتژی</Label>
      <h1 className="mt-1 text-title font-bold">استراتژی {project.name} در یک نگاه</h1>
      <p className="mt-2 max-w-[70ch] text-ink-2">هر پرسش و خروجی در حوزه خودش و در مرحله فعلی‌اش آمده است. ترتیب ردیف‌ها همان ترتیبی است که تصمیم‌ها بر پایه هم ساخته می‌شوند. امروز {liveNames} فعال است و حوزه‌های دیگر هاشور خورده‌اند.</p>
      <ul className="mt-5 grid grid-cols-2 gap-3 md:grid-cols-4">
        {kpis.map((k) => (
          <li key={k.label} className="rounded-card border border-line bg-card px-4 py-3">
            <b className={`block text-[26px] leading-tight ${k.tone}`}>{fa(k.n)}</b>
            <span className="text-label text-muted">{k.label}</span>
          </li>
        ))}
      </ul>
      <div className="mt-5"><StrategyBoard domains={domains} cards={cards} /></div>
    </div>
  );
}

export function LibraryScreen({ go }: { go: (r: Route) => void }) {
  const { project, derived, reload } = useDidrahContext();
  if (!project) return null;
  if (!project.isSample) return <div className="mx-auto max-w-[960px] px-4 py-6"><h1 className="mb-4 text-title font-bold">منابع داده پروژه</h1><SourceUpload key={project.id} projectId={project.id} onChange={reload} showLibrary /></div>;
  const needs = derived?.needs ?? [];
  const sources = project.sources;
  const open = needs.filter((n) => !n.answer);
  return (
    <div className="mx-auto max-w-[960px] px-4 py-6">
      <Label>منابع داده پروژه</Label>
      <h1 className="mt-1 text-title font-bold">{fa(sources.length)} منبع · {fa(open.length)} مورد باز</h1>
      <p className="mt-2 text-ink-2">فایل‌ها و داده‌ها در سطح پروژه نگه داشته می‌شوند و هر پرسش، در هر حوزه، در محدوده دسترسی مجاز از آن استفاده می‌کند.</p>
      <ul className="mt-6 grid gap-2">
        {sources.map((f) => (
          <li key={f.id}>
            <Card className="flex flex-wrap items-center gap-3 p-4">
              <Icon name="file" className="text-muted" /><Ident>{f.fileName}</Ident>
              <span className="grow text-label text-muted">{f.detail}</span>
            </Card>
          </li>
        ))}
      </ul>
      <Button className="mt-4" onClick={() => go("q-evidence")}>رسیدگی به موارد باز</Button>
    </div>
  );
}
