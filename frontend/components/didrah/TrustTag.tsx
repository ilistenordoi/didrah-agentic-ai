import type { TrustKind } from "@/lib/didrah/types";
import { Icon, type IconName } from "./Icon";

export const trustMeta: Record<TrustKind, { label: string; en: string; icon: IconName; cls: string; backend: "today" | "partial" | "target" }> = {
  fact: { label: "واقعیت", en: "Fact", icon: "fact", cls: "bg-canvas text-ink border border-line-2", backend: "today" },
  calculation: { label: "محاسبه", en: "Calculation", icon: "calc", cls: "bg-verified-soft text-verified", backend: "today" },
  confirmation: { label: "تأیید مدیر", en: "Manager confirmation", icon: "conf", cls: "bg-human-soft text-human", backend: "today" },
  assumption: { label: "فرض", en: "Assumption", icon: "ass", cls: "border-[1.5px] border-dashed border-muted text-muted", backend: "partial" },
  interpretation: { label: "تفسیر", en: "Interpretation", icon: "int", cls: "bg-ai-soft text-ai", backend: "target" },
  hypothesis: { label: "فرضیه", en: "Hypothesis", icon: "hyp", cls: "border-[1.5px] border-dotted border-attention text-attention", backend: "target" },
  recommendation: { label: "توصیه", en: "Recommendation", icon: "rec", cls: "bg-ai text-on-accent", backend: "target" },
  unclassified: { label: "متن تحلیلی · طبقه‌بندی‌نشده", en: "Unclassified analysis", icon: "unclassified", cls: "border border-line text-muted", backend: "today" },
};

/** The kind of a statement, always shape + word, never colour alone. */
export function TrustTag({ kind, compact = false }: { kind: TrustKind; compact?: boolean }) {
  const m = trustMeta[kind];
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-tag px-2 py-px text-label font-semibold ${m.cls}`} title={m.en}>
      <Icon name={m.icon} size={13} />
      {!compact && m.label}
      {compact && <span className="sr-only">{m.label}</span>}
    </span>
  );
}

export function ConflictSignal({ text }: { text: string }) {
  return (
    <div className="mt-2 flex items-start gap-2 rounded-control border-[1.5px] border-attention bg-card px-3 py-2 text-label text-attention">
      <Icon name="warn" size={14} className="mt-1" />
      <span><b>مغایر با محاسبه:</b> {text}</span>
    </div>
  );
}

export function LimitationSignal({ text }: { text: string }) {
  return (
    <div className="mt-2 flex items-start gap-2 rounded-control bg-attention-soft px-3 py-2 text-label text-attention">
      <Icon name="warn" size={14} className="mt-1" />
      <span><b>محدودیت داده:</b> {text}</span>
    </div>
  );
}
