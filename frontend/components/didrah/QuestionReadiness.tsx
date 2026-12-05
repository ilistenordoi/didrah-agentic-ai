"use client";

import { useId, useState } from "react";
import { useDidrah, useDidrahContext } from "./data/context";
import { SourceSuggestions } from "./SourceSuggestions";
import { Button, Card } from "./ui";

const labels: Record<string, string> = {
  organizational_brief: "شرح سازمان", audience: "مخاطبان", brand_context: "زمینه برند",
  competitors: "رقبا", pricing: "قیمت‌گذاری", performance: "عملکرد", brand_health: "سلامت برند", budget: "بودجه",
};

export function StartAnalysisControl() {
  const { canStart, dispatch, state } = useDidrah();
  const [adaptive, setAdaptive] = useState(false);
  return <div className="grid gap-2">
    <label className="text-label"><input type="checkbox" checked={adaptive} disabled={state.busy}
      onChange={event => setAdaptive(event.currentTarget.checked)}/> بررسی تکمیلی منابع و محاسبات</label>
    <Button variant="primary" disabled={!canStart || state.busy}
      onClick={() => dispatch({ type: "start", adaptive })}>شروع بررسی</Button>
  </div>;
}

export function ReadinessChecklist({ fileId, setFileId }: { fileId: string; setFileId: (id: string) => void }) {
  const { readiness, sources, dispatch, state, canStart, question, project } = useDidrah();
  const { attachSource } = useDidrahContext();
  const attachHintId = useId();
  const [category, setCategory] = useState("");
  if (!readiness) return null;
  const attached = new Set(readiness.files.map(file => file.fileId));
  const options = sources.filter(file => !attached.has(file.id));
  const attachReason = options.some(file => file.id === fileId) ? undefined
    : sources.length === 0 ? "هنوز فایلی در این پروژه نیست؛ اول بارگذاری کنید"
    : options.length === 0 ? "همه فایل‌های پروژه پیوست شده‌اند"
    : "ابتدا یک فایل را از فهرست انتخاب کنید";
  const needs = [...readiness.needed.required, ...readiness.needed.optional];
  const archived = "status" in question && question.status === "archived";
  return <Card className="grid gap-3 p-4">
    <h2 className="font-bold">آمادگی بررسی</h2>
    <ul className="grid gap-1 text-label">
      {readiness.needed.required.map(item => <li key={item.category}>
        {item.attached ? "✓ " : "○ "}{labels[item.category] ?? item.category}
        {item.attached ? " · پیوست شده" : " · بدون منبع"}
      </li>)}
    </ul>
    {readiness.missing.map(item => <p key={item.category} className="text-label text-attention">{item.impact}</p>)}
    {readiness.files.map(file => <div key={file.fileId} className="flex flex-wrap items-center justify-between gap-2 text-label">
      <bdi>{sources.find(source => source.id === file.fileId)?.fileName ?? file.fileId}</bdi>
      <span>{file.readable ? "خواندنی" : "نیازمند پردازش"}</span>
      <Button size="sm" disabled={state.busy || archived} onClick={() => dispatch({ type: "detach", fileId: file.fileId })}>جدا کردن منبع</Button>
    </div>)}
    {!project.isSample && !archived && <SourceSuggestions busy={state.busy}
      categories={needs.map(item => ({ value: item.category, label: labels[item.category] ?? item.category }))} />}
    {!archived && <form className="grid gap-2" onSubmit={async event => {
      event.preventDefault();
      if (attachReason || state.busy) return;
      if (await attachSource(fileId, category || undefined)) setFileId("");
    }}>
      <h3 className="font-semibold">افزودن دستی</h3>
      <label>منبع پروژه <select className="border border-line rounded-control p-2" value={fileId} disabled={state.busy}
        onChange={event => setFileId(event.currentTarget.value)}>
        <option value="">انتخاب فایل</option>
        {options.map(file => <option value={file.id} key={file.id}>{file.fileName}</option>)}
      </select></label>
      <label>دسته منبع <select className="border border-line rounded-control p-2" value={category}
        onChange={event => setCategory(event.currentTarget.value)}>
        <option value="">بدون دسته</option>
        {needs.map(item => <option key={item.category} value={item.category}>{labels[item.category] ?? item.category}</option>)}
      </select></label>
      <Button type="submit" unavailableReason={attachReason} disabled={state.busy}
        aria-describedby={attachReason ? attachHintId : undefined}>پیوست منبع</Button>
      {attachReason && <p id={attachHintId} className="text-label text-muted">{attachReason}</p>}
    </form>}
    {readiness.blockedReason && <p className="text-label text-muted" role="status">{readiness.blockedReason}</p>}
    {canStart && <StartAnalysisControl/>}
  </Card>;
}

export function ClarificationAnswer({ id }: { id: string }) {
  const { dispatch, state } = useDidrah();
  const [answer, setAnswer] = useState("");
  return <form className="grid w-full gap-2" onSubmit={event => {
    event.preventDefault();
    if (answer.trim()) dispatch({ type: "continue", clarificationId: id, answer: answer.trim() });
  }}>
    <label>پاسخ شما <textarea className="block w-full rounded-control border border-line p-2" dir="auto"
      maxLength={1200} required disabled={state.busy} value={answer} onChange={event => setAnswer(event.currentTarget.value)}/></label>
    <Button type="submit" variant="primary" disabled={state.busy || !answer.trim()}>ثبت پاسخ و ادامه بررسی</Button>
  </form>;
}
