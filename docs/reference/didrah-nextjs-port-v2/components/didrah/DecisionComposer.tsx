"use client";

import { useState } from "react";
import type { ArtifactVersion, StrategicOption } from "@/lib/didrah/types";
import { TrustTag } from "./TrustTag";
import { Button, Label } from "./ui";

export interface Eligibility {
  eligible: boolean;
  reason?: string;
}

/**
 * The one deliberate act: select a persisted option or author a decision, give a rationale, record it.
 * Eligibility is decided upstream (existing backend checks); this component only states it.
 */
export function DecisionComposer({ options, initialOptionId, eligibility, affects, onSubmit, onCancel }: {
  options: StrategicOption[];
  initialOptionId?: string;
  eligibility: Eligibility;
  affects: ArtifactVersion[];
  onSubmit: (d: { optionId?: string; authored?: string; rationale: string }) => void;
  onCancel?: () => void;
}) {
  const [mode, setMode] = useState<"option" | "authored">(initialOptionId || options.length ? "option" : "authored");
  const [optionId, setOptionId] = useState<string | undefined>(initialOptionId);
  const [authored, setAuthored] = useState("");
  const [rationale, setRationale] = useState("");
  const [touched, setTouched] = useState(false);

  const choiceMissing = mode === "option" ? !optionId : authored.trim().length < 8;
  const rationaleMissing = rationale.trim().length < 10;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setTouched(true);
    if (!eligibility.eligible || choiceMissing || rationaleMissing) return;
    onSubmit(mode === "option" ? { optionId, rationale } : { authored, rationale });
  }

  return (
    <form onSubmit={submit} className="grid gap-4" noValidate>
      <fieldset className="grid gap-2">
        <legend className="mb-1 text-label text-muted">تصمیم شما</legend>
        {options.map((o) => (
          <label key={o.id} className={`flex min-h-11 cursor-pointer items-start gap-3 rounded-card border p-3 ${mode === "option" && optionId === o.id ? "border-human bg-human-soft" : "border-line bg-card hover:bg-canvas"}`}>
            <input type="radio" name="choice" className="mt-1.5 accent-[var(--human)]" checked={mode === "option" && optionId === o.id} onChange={() => { setMode("option"); setOptionId(o.id); }} />
            <span><b>{o.letter} · {o.title}</b><span className="block text-label text-muted">{o.summary}</span></span>
          </label>
        ))}
        <label className={`flex min-h-11 cursor-pointer items-start gap-3 rounded-card border border-dashed p-3 ${mode === "authored" ? "border-human bg-human-soft" : "border-line-2 bg-card hover:bg-canvas"}`}>
          <input type="radio" name="choice" className="mt-1.5 accent-[var(--human)]" checked={mode === "authored"} onChange={() => setMode("authored")} />
          <span className="grow"><b>تصمیم خودم را می‌نویسم</b><span className="block text-label text-muted">وقتی هیچ گزینه‌ای دقیقاً تصمیم شما نیست.</span>
            {mode === "authored" && (
              <textarea aria-label="متن تصمیم" value={authored} onChange={(e) => setAuthored(e.target.value)} rows={2} placeholder="مثلاً: ترکیب الف و ب با تمرکز بر…" className="mt-2 w-full rounded-control border border-line-2 bg-field p-2 text-body" />
            )}
          </span>
        </label>
        {touched && choiceMissing && <p className="text-label font-semibold text-attention">یک گزینه انتخاب کنید یا تصمیم خود را بنویسید.</p>}
      </fieldset>

      <div>
        <label htmlFor="rationale" className="mb-1 block text-label text-muted">دلیل شما، با کلمات خودتان</label>
        <textarea id="rationale" value={rationale} onChange={(e) => setRationale(e.target.value)} rows={3} placeholder="چرا این تصمیم؟ چه چیزی باید بعداً بررسی شود…" className="w-full rounded-control border border-line-2 bg-field p-3 text-body" />
        {touched && rationaleMissing && <p className="mt-1 text-label font-semibold text-attention">دلیل تصمیم را بنویسید؛ در دفتر تصمیم‌ها کنار تصمیم ذخیره می‌شود.</p>}
      </div>

      {affects.length > 0 && (
        <div>
          <Label>این تصمیم روی این موارد اثر می‌گذارد</Label>
          <ul className="mt-1 grid gap-1 text-label">
            {affects.map((a) => <li key={a.id} className="text-ink-2">{a.title} · <span className="text-muted">پس از ثبت، برای بازبینی علامت‌گذاری می‌شود؛ نسخه قبلی در تاریخچه می‌ماند</span></li>)}
          </ul>
        </div>
      )}

      <div className={`rounded-control px-3 py-2 text-label ${eligibility.eligible ? "bg-verified-soft text-verified" : "bg-attention-soft text-attention"}`} role="status">
        {eligibility.eligible ? <span className="inline-flex items-center gap-1.5"><TrustTag kind="calculation" compact /> این اجرا کامل است و می‌توانید تصمیم را بر پایه آن ثبت کنید.</span> : eligibility.reason}
      </div>

      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="decide" unavailableReason={eligibility.eligible ? undefined : eligibility.reason} onClick={() => undefined}>ثبت تصمیم با نام شما</Button>
        {onCancel && <Button variant="secondary" onClick={onCancel}>انصراف</Button>}
      </div>
    </form>
  );
}
