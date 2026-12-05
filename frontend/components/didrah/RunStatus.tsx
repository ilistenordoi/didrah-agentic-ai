import type { Run } from "@/lib/didrah/types";
import { fa } from "@/lib/didrah/format";
import { Icon } from "./Icon";
import { Button } from "./ui";

export const runStateLabel: Record<Run["state"], string> = {
  running: "در حال اجرا",
  complete: "کامل",
  complete_limited: "کامل، با محدودیت",
  partial: "نتیجه جزئی",
  failed: "خطا",
  blocked: "منتظر شما",
};

/** Real run events only. No percentage bars, no invented steps. */
export function RunTimeline({ run }: { run: Run }) {
  return (
    <ol className="grid gap-1.5" aria-label={`رویدادهای اجرای ${fa(run.number)}`}>
      {run.events.map((e) => (
        <li key={e.id} className="flex items-baseline gap-2 text-label">
          {e.state === "done" && <Icon name="done" size={14} className="translate-y-0.5 text-verified" />}
          {e.state === "active" && <Icon name="spinner" size={14} className="translate-y-0.5 animate-spin text-ai motion-reduce:animate-none" />}
          {e.state === "waiting" && <Icon name="lock" size={14} className="translate-y-0.5 text-attention" />}
          {e.state === "failed" && <Icon name="x" size={14} className="translate-y-0.5 text-danger" />}
          <span className={e.state === "active" ? "text-ink" : "text-ink-2"}>{e.label}{e.state === "active" && "…"}</span>
        </li>
      ))}
    </ol>
  );
}

/** Banner shown above the work when the run is not simply complete. */
export function RunNotice({ run, onRetry, onGoToNeeds }: { run: Run; onRetry?: () => void; onGoToNeeds?: () => void }) {
  if (run.state === "complete" || run.state === "complete_limited") return null;
  const base = "rounded-card border p-3 text-label";
  if (run.state === "running")
    return (
      <div className={`${base} border-ai/30 bg-ai-soft`} role="status">
        <div className="mb-2 flex items-center gap-2 font-bold text-ai"><Icon name="spinner" className="animate-spin motion-reduce:animate-none" />اجرای {fa(run.number)} در حال انجام است</div>
        <RunTimeline run={run} />
        <p className="mt-2 text-muted">تا پایان این اجرا، یافته‌های اجرای قبلی نمایش داده می‌شوند.</p>
      </div>
    );
  if (run.state === "partial")
    return (
      <div className={`${base} border-attention bg-attention-soft`} role="status">
        <div className="flex items-center gap-2 font-bold text-attention"><Icon name="warn" />نتیجه جزئی</div>
        <p className="mt-1 text-ink-2">{run.subQuestions && `${fa(run.subQuestions.answered)} از ${fa(run.subQuestions.total)} پرسش فرعی پاسخ گرفت. `}یافته‌ها قابل استفاده‌اند، اما این اجرا قابل ثبت به‌عنوان تصمیم نیست.</p>
      </div>
    );
  if (run.state === "failed")
    return (
      <div className={`${base} border-[1.5px] border-danger bg-danger-soft`} role="alert">
        <div className="flex items-center gap-2 font-bold text-danger"><Icon name="warn" />خطا: اجرا ناتمام ماند؛ ارتباط با سرویس تحلیل قطع شد</div>
        <p className="mt-1 text-ink-2">چیزی جای نتیجه ناتمام نمایش داده نمی‌شود. یافته‌ها و پاسخ‌های قبلی شما محفوظ است.</p>
        {onRetry && <Button size="sm" className="mt-2" onClick={onRetry}>تلاش دوباره</Button>}
      </div>
    );
  return (
    <div className={`${base} border-attention bg-attention-soft`} role="status">
      <div className="flex items-center gap-2 font-bold text-attention"><Icon name="lock" />اجرا منتظر پاسخ شماست</div>
      <p className="mt-1 text-ink-2">برای ادامه، موارد «نیازمند شما» را پاسخ دهید.</p>
      {onGoToNeeds && <Button size="sm" className="mt-2" onClick={onGoToNeeds}>رفتن به موارد باز</Button>}
    </div>
  );
}
