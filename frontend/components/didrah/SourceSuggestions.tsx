"use client";

import { useEffect, useState } from "react";
import { defaultSourceSelection, type SourceSuggestion } from "@/lib/didrah/workspace";
import { useDidrahContext } from "./data/context";
import { Button, Card } from "./ui";

export function SourceSuggestions({ categories, busy }: {
  categories: Array<{ value: string; label: string }>;
  busy: boolean;
}) {
  const { loadSourceSuggestions, attachSources, sourceRefresh } = useDidrahContext();
  const [suggestions, setSuggestions] = useState<SourceSuggestion[] | null>(null);
  const [choices, setChoices] = useState<Record<string, ReturnType<typeof defaultSourceSelection>>>({});
  const [ignored, setIgnored] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    void loadSourceSuggestions().then(rows => {
      if (!live) return;
      setSuggestions(rows);
      setChoices(previous => Object.fromEntries(rows.map(row => [
        row.fileId, previous[row.fileId] ?? defaultSourceSelection(row),
      ])));
      setError("");
    }, (failure: unknown) => {
      if (live) setError(failure instanceof Error ? failure.message : "دریافت منابع پیشنهادی ناموفق بود.");
    });
    return () => { live = false; };
  }, [loadSourceSuggestions, sourceRefresh, attempt]);

  const selected = (suggestions ?? []).flatMap(row => {
    const choice = choices[row.fileId] ?? defaultSourceSelection(row);
    return choice.selected ? [{ fileId: row.fileId, category: choice.category }] : [];
  });

  async function attachSelected() {
    if (!selected.length || selected.length > 100 || busy || error) return;
    if (await attachSources(selected)) {
      const ids = new Set(selected.map(item => item.fileId));
      setSuggestions(rows => rows?.filter(row => !ids.has(row.fileId)) ?? null);
    }
  }

  return <Card className="grid gap-3 p-4">
    <h3 className="font-semibold">منابع پیشنهادی دیدراه</h3>
    {ignored ? <div><Button onClick={() => setIgnored(false)}>نمایش پیشنهادها</Button></div> : error ?
      <p role="alert">{error}{" "}<Button size="sm" onClick={() => setAttempt(value => value + 1)}>تلاش دوباره</Button></p> : suggestions === null ?
      <p role="status">در حال بررسی منابع پروژه…</p> : suggestions.length === 0 ?
      <p role="status" className="text-label text-muted">همه فایل‌های مرتبط پیوست شده‌اند</p> : <>
        <ul className="grid gap-3">
          {suggestions.map(row => {
            const choice = choices[row.fileId] ?? defaultSourceSelection(row);
            function update(changes: Partial<typeof choice>) {
              setChoices(previous => ({ ...previous, [row.fileId]: { ...choice, ...changes } }));
            }
            return <li key={row.fileId} className="grid gap-1 border-b border-line pb-2">
              <label className="flex items-center gap-2 font-semibold">
                <input type="checkbox" checked={choice.selected} disabled={busy}
                  onChange={event => update({ selected: event.currentTarget.checked })} />
                <bdi className="break-all">{row.fileName}</bdi>
              </label>
              <p className="text-label text-muted">{row.reasonFa}</p>
              <label className="text-label">دسته منبع{" "}
                <select className="rounded-control border border-line p-2" value={choice.category ?? ""} disabled={busy}
                  aria-label={`دسته منبع ${row.fileName}`} onChange={event => update({ category: event.currentTarget.value || null })}>
                  <option value="">بدون دسته</option>
                  {categories.map(category => <option key={category.value} value={category.value}>{category.label}</option>)}
                </select>
              </label>
            </li>;
          })}
        </ul>
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" disabled={busy} onClick={attachSelected}
            unavailableReason={!selected.length ? "منابع مورد نظر را انتخاب کنید." :
              selected.length > 100 ? "حداکثر ۱۰۰ منبع را در هر نوبت انتخاب کنید." : undefined}>
            پیوست موارد انتخاب‌شده
          </Button>
          <Button disabled={busy} onClick={() => setIgnored(true)}>نادیده گرفتن</Button>
        </div>
      </>}
  </Card>;
}
