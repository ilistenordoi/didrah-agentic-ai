"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { isBackendModeEnabled, type Project } from "@/lib/project-api";
import { fa, formatDate } from "@/lib/didrah/format";
import { apiAdapter } from "../data/api-adapter";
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
  const created = useRef<string | null>(null);
  const saving = useRef(false);

  useEffect(() => {
    if (!isBackendModeEnabled) return;
    let live = true;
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
    const issue = String(form.get("issue") ?? "").trim();
    if (saving.current) return;
    if (!title || !issue) { setSaveError("نام و شرح مسئله پروژه را وارد کنید."); return; }
    saving.current = true;
    setBusy(true);
    setSaveError("");
    try {
      created.current ??= (await apiAdapter.createProject(issue)).id;
      await apiAdapter.nameProject(created.current, title);
      router.push(`/projects/${encodeURIComponent(created.current)}/desk`);
    } catch (failure) {
      setSaveError(created.current
        ? "پروژه ساخته شد، اما نام آن ثبت نشد. برای ثبت نام دوباره تلاش کنید."
        : failure instanceof Error ? failure.message : "ایجاد پروژه ناموفق بود.");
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
          <label>نام پروژه<input className={field} name="title" required maxLength={160} /></label>
          <label>شرح مسئله<textarea className={field} name="issue" required maxLength={20000} rows={3} /></label>
          <p className="text-label text-muted">حوزه: استراتژی برند</p>
          {saveError && <p role="alert" className="text-danger">{saveError}</p>}
          <div><Button type="submit" variant="primary" disabled={busy}>{busy ? "در حال ثبت…" : "ساخت پروژه"}</Button></div>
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
