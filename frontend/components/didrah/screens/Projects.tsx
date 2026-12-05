"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { isBackendModeEnabled, type Project } from "@/lib/project-api";
import { fa, formatDate } from "@/lib/didrah/format";
import { DomainPicker } from "../DomainPicker";
import type { Domain, DomainId } from "@/lib/didrah/types";
import { apiAdapter, type FirstQuestionProgress } from "../data/api-adapter";
import { Button, Card, Label } from "../ui";

const statusLabels = { draft: "پیش‌نویس", "in-progress": "در حال بررسی", completed: "تکمیل‌شده" };
type Activity = Awaited<ReturnType<typeof apiAdapter.projectActivity>>;
const field = "mt-1 block w-full rounded-control border border-line-2 bg-field p-2";

export function ProjectsScreen() {
  const router = useRouter();
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [activity, setActivity] = useState<Record<string, Activity | null>>({});
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [saveError, setSaveError] = useState("");
  const [busy, setBusy] = useState(false);
  const [projectNamed, setProjectNamed] = useState(false);
  const [domains, setDomains] = useState<Domain[]>([]);
  const [domainError, setDomainError] = useState("");
  const [question, setQuestion] = useState("");
  const [domainId, setDomainId] = useState<DomainId | null>(null);
  const progress = useRef<FirstQuestionProgress>({ projectId: null, named: false });
  const suggestion = apiAdapter.suggestDomain(question);
  const saving = useRef(false);

  useEffect(() => {
    if (!isBackendModeEnabled) return;
    let live = true;
    void apiAdapter.listDomains().then(
      result => { if (live) setDomains(result); },
      (failure: Error) => { if (live) setDomainError(failure.message); },
    );
    void apiAdapter.listProjects().then(async rows => {
      if (!live) return;
      setProjects(rows);
      for (let offset = 0; offset < rows.length && live; offset += 4) {
        const batch = await Promise.all(rows.slice(offset, offset + 4).map(async project => {
          try { return [project.id, await apiAdapter.projectActivity(project.id)] as const; }
          catch { return [project.id, null] as const; }
        }));
        if (live) setActivity(previous => ({ ...previous, ...Object.fromEntries(batch) }));
      }
    }, (failure: Error) => { if (live) setError(failure.message); });
    return () => { live = false; };
  }, [attempt]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const title = String(form.get("title") ?? "").trim();
    const strategicQuestion = question.trim();
    const context = String(form.get("context") ?? "").trim();
    if (saving.current) return;
    if (!title || !strategicQuestion || !domainId || !domains.some(domain => domain.id === domainId)) {
      setSaveError("نام پروژه و پرسش راهبردی را وارد کنید و حوزه را انتخاب کنید.");
      return;
    }
    saving.current = true;
    setBusy(true);
    setSaveError("");
    try {
      const result = await apiAdapter.saveFirstQuestion(progress.current, {
        projectName: title, question: strategicQuestion, context: context || undefined, domainId,
      });
      router.push(`/projects/${encodeURIComponent(result.projectId)}/questions/${encodeURIComponent(result.questionId)}?section=evidence`);
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : "ذخیره پروژه و پرسش ناموفق بود.";
      setProjectNamed(progress.current.named);
      if (progress.current.projectId) setAttempt(previous => previous + 1);
      const saved = progress.current.projectId
        ? progress.current.named ? "پروژه ذخیره شد، اما پرسش ثبت نشد. " : "پروژه ایجاد شد، اما نام آن ثبت نشد. "
        : "";
      setSaveError(saved + message);
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  return <div className="mx-auto grid max-w-[1100px] gap-5 px-4 py-8">
    <header><Label>دیدراه</Label><h1 className="text-title font-bold">پروژه‌ها</h1></header>
    {!isBackendModeEnabled ? <Card className="p-5"><p role="alert">سرویس دیدراه تنظیم نشده است.</p></Card> : <>
      <Card className="p-5">
        <h2 className="text-sub font-bold">پروژه تازه</h2>
        <form className="mt-3 grid gap-3" onSubmit={submit}>
          <label>نام پروژه<input className={field} name="title" required maxLength={160} readOnly={busy || projectNamed} /></label>
          <label>پرسش راهبردی شما<textarea className={field} value={question} onChange={event => {
            setQuestion(event.currentTarget.value);
            setDomainId(null);
          }} required maxLength={300} rows={3} readOnly={busy} /></label>
          <label>زمینه سازمان (اختیاری)<textarea className={field} name="context" rows={2} readOnly={busy} /></label>
          {question.trim() && (domains.length > 0
            ? <DomainPicker domains={domains} suggestion={suggestion} selected={domainId} onSelect={setDomainId} disabled={busy} />
            : domainError ? <div role="alert">{domainError}{" "}<Button onClick={() => {
              setDomainError(""); setAttempt(previous => previous + 1);
            }}>تلاش دوباره</Button></div> : <p role="status">در حال دریافت حوزه‌های راهبردی…</p>)}
          {saveError && <p role="alert" className="text-danger">{saveError}</p>}
          <div><Button type="submit" variant="primary" disabled={busy}
            unavailableReason={!domainId ? "حوزه پرسش را انتخاب کنید." : undefined}>
            {busy ? "در حال ثبت…" : saveError ? "تلاش دوباره" : "ساخت پروژه و ثبت پرسش"}
          </Button></div>
        </form>
      </Card>
      {error ? <Card className="grid gap-3 p-5"><p role="alert">{error}</p><div>
        <Button onClick={() => { setError(""); setAttempt(previous => previous + 1); }}>تلاش دوباره</Button>
      </div></Card> : !projects ? <p role="status">در حال دریافت پروژه‌ها…</p> : projects.length === 0 ?
        <Card className="p-5">هنوز پروژه‌ای ثبت نشده است. اولین پروژه را از فرم بالا بسازید.</Card> :
        <ul className="grid gap-3">{projects.map(project => {
          const details = activity[project.id];
          const latest = [project.updatedAt, ...(details?.timestamps ?? [])].reduce((a, b) => Date.parse(b) > Date.parse(a) ? b : a);
          return <li key={project.id}><Card className="p-4">
            <Link href={`/projects/${encodeURIComponent(project.id)}/desk`} className="text-sub font-bold text-ai"><bdi>{project.title}</bdi></Link>
            <p className="mt-1 whitespace-pre-wrap break-words">{project.issueDescription}</p>
            <div className="mt-2 flex flex-wrap gap-3 text-label text-muted">
              <span>{statusLabels[project.status]}</span>
              <span>پرسش باز: {details?.openQuestions != null ? fa(details.openQuestions) : details === undefined ? "در حال دریافت…" : "در دسترس نیست"}</span>
              <span>{details ? "آخرین فعالیت" : "آخرین تغییر پروژه"}: <time dateTime={latest}>{formatDate(latest)}</time></span>
            </div>
          </Card></li>;
        })}</ul>}
    </>}
  </div>;
}
