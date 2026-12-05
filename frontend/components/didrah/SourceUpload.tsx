"use client";

import { useEffect, useRef, useState } from "react";
import { projectFileApi, type ProjectFile } from "@/lib/project-file-api";
import { Button, Card } from "./ui";

type Status = "uploading" | "processing" | "ready" | "failed" | "uploaded";
const labels: Record<Status, string> = {
  uploading: "در حال بارگذاری", processing: "در حال پردازش", ready: "آماده",
  failed: "خطا", uploaded: "در انتظار پردازش",
};
type Row = { name: string; status: Status; file?: ProjectFile; error?: string };

export function SourceUpload({ projectId, onChange, onUploaded, showLibrary = false }: {
  projectId: string; onChange: () => void; onUploaded?: (file: ProjectFile) => void; showLibrary?: boolean;
}) {
  const [library, setLibrary] = useState<Record<string, Row>>({});
  const [updates, setUpdates] = useState<Record<string, Row>>({});
  const [loadError, setLoadError] = useState("");
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const active = useRef(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState("");

  useEffect(() => {
    if (!showLibrary) return;
    let live = true;
    void projectFileApi.list(projectId).then(async files => {
      const rows: Array<[string, Row]> = [];
      for (let offset = 0; offset < files.length && live; offset += 4) {
        rows.push(...await Promise.all(files.slice(offset, offset + 4).map(async (file): Promise<[string, Row]> => {
          let status: Status = file.status === "processed" ? "ready" : file.status;
          let error: string | undefined;
          if (file.fileType !== "csv" && file.fileType !== "xlsx") {
            try {
              const extraction = await projectFileApi.extraction(projectId, file.id);
              status = extraction.status === "extracted" ? "ready" : extraction.status === "not_extracted" ? "uploaded" : "failed";
            } catch {
              status = "failed";
              error = "دریافت وضعیت استخراج ناموفق بود.";
            }
          }
          return [file.id, { name: file.originalFilename, file, status, error }];
        })));
      }
      if (live) { setLibrary(Object.fromEntries(rows)); setLoading(false); }
    }, (failure: Error) => {
      if (live) { setLoadError(failure.message); setLoading(false); }
    });
    return () => { live = false; };
  }, [projectId, showLibrary, attempt]);

  async function prepare(file: ProjectFile) {
    const row = { name: file.originalFilename, file };
    setUpdates(previous => ({ ...previous, [file.id]: { ...row, status: "processing" } }));
    try {
      await projectFileApi.prepare(projectId, file);
      setUpdates(previous => ({ ...previous, [file.id]: { ...row, status: "ready" } }));
    } catch (failure) {
      setUpdates(previous => ({ ...previous, [file.id]: { ...row, status: "failed",
        error: failure instanceof Error ? failure.message : "آماده‌سازی فایل ناموفق بود." } }));
    } finally { onChange(); }
  }

  async function upload(selected: File) {
    if (active.current) return;
    active.current = true;
    setBusy(true);
    setUpdates(previous => ({ ...previous, pending: { name: selected.name, status: "uploading" } }));
    try {
      const file = await projectFileApi.upload(projectId, selected);
      setUpdates(previous => {
        const next = { ...previous };
        delete next.pending;
        return next;
      });
      onUploaded?.(file);
      onChange();
      await prepare(file);
    } catch (failure) {
      setUpdates(previous => ({ ...previous, pending: { name: selected.name, status: "failed",
        error: failure instanceof Error ? failure.message : "بارگذاری فایل ناموفق بود." } }));
    } finally { active.current = false; setBusy(false); }
  }

  const rows = Object.entries({ ...library, ...updates });
  return <Card className="grid gap-3 p-4">
    <div className="flex flex-wrap items-center gap-3">
      <input ref={fileInput} type="file" accept=".csv,.xlsx,.pdf,.docx,.txt,.md" hidden disabled={busy}
        onChange={event => {
          const selected = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (selected) {
            setFileName(selected.name);
            void upload(selected);
          }
        }} />
      <Button icon="file" disabled={busy} onClick={() => fileInput.current?.click()}>انتخاب فایل</Button>
      <bdi className="break-all text-label text-muted" role="status">{fileName || "فایلی انتخاب نشده"}</bdi>
    </div>
    {showLibrary && loading && <p role="status">در حال دریافت فایل‌ها…</p>}
    {loadError && <div role="alert" className="text-danger">{loadError}{" "}
      <Button size="sm" onClick={() => { setLoadError(""); setLoading(true); setAttempt(value => value + 1); }}>تلاش دوباره</Button>
    </div>}
    {showLibrary && !loading && !loadError && !rows.length && <p className="text-muted">هنوز فایلی بارگذاری نشده است.</p>}
    <ul className="grid gap-2" aria-live="polite">
      {rows.map(([id, row]) => <li key={id} className="flex flex-wrap items-center gap-2 border-t border-line pt-2 text-label">
        <bdi className="min-w-0 break-all font-semibold">{row.name}</bdi>
        {row.file && <span className="text-muted">{row.file.fileType.toUpperCase()} · {Math.ceil(row.file.sizeBytes / 1024).toLocaleString("fa")} کیلوبایت</span>}
        <span className={row.status === "failed" ? "text-danger" : "text-muted"}>{labels[row.status]}</span>
        {row.error && <span className="text-danger">{row.error}</span>}
        {row.file && (row.status === "failed" || row.status === "uploaded") && <Button size="sm" disabled={busy} onClick={() => {
          if (active.current || !row.file) return;
          active.current = true;
          setBusy(true);
          void prepare(row.file).finally(() => { active.current = false; setBusy(false); });
        }}>پردازش فایل</Button>}
      </li>)}
    </ul>
  </Card>;
}
