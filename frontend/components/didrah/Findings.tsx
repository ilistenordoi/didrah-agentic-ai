import type { Finding, NeedsYouItem, NumberValue } from "@/lib/didrah/types";
import { fa } from "@/lib/didrah/format";
import { Icon } from "./Icon";
import { NumberChip } from "./Provenance";
import { ConflictSignal, LimitationSignal, TrustTag } from "./TrustTag";
import { Button, Ident } from "./ui";

const needsTypeLabel: Record<NonNullable<NeedsYouItem["type"]>, string> = {
  unit: "واحد نامشخص",
  conflict: "تعارض منابع",
  definition: "تعریف ناهمسان",
  domain: "حوزه پرسش",
  period: "دوره ناقص",
};

/** One clarification the manager must resolve. Answered items stay visible as a record. */
export function NeedsYouCard({ item, onAnswer, onUndo }: { item: NeedsYouItem; onAnswer: (itemId: string, choiceId: string) => void; onUndo?: (itemId: string) => void }) {
  if (item.answer) {
    return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-card border border-line bg-card px-3 py-2.5 text-label">
        <TrustTag kind="confirmation" />
        <span className="text-ink-2">{item.prompt}</span>
        <b className="text-human">{item.answer.label}</b>
        <span className="text-faint">{item.answer.by} · {item.answer.at}</span>
        {onUndo && <button type="button" onClick={() => onUndo(item.id)} className="press ms-auto rounded-control px-2 py-1 text-ai hover:bg-ai-soft">لغو پاسخ</button>}
      </div>
    );
  }
  return (
    <div className="rounded-card border border-line bg-card p-3">
      <div className="text-label text-muted">{item.type ? needsTypeLabel[item.type] : "توضیح مدیر"} · {/\.[a-z]{3,4}\b/.test(item.context ?? "") ? <Ident>{item.context}</Ident> : item.context}</div>
      <p className="mt-1 text-ink">{item.prompt}</p>
      {item.browserSupported ? (
        <div className="mt-2 flex flex-wrap gap-2">
          {item.choices.map((c) => (
            <Button key={c.id} variant={c.primary ? "primary" : c.id === "defer" ? "ghost" : "secondary"} size="sm" onClick={() => onAnswer(item.id, c.id)}>{c.label}</Button>
          ))}
        </div>
      ) : (
        <p className="mt-2 text-label text-muted">این مورد فعلاً از داخل دیدراه قابل حل نیست؛ تیم فنی آن را انجام می‌دهد و نتیجه همین‌جا ثبت می‌شود.</p>
      )}
      <p className="mt-2 text-label text-attention">{item.impact}</p>
    </div>
  );
}

export function NeedsYouPanel({ items, onAnswer, onUndo }: { items: NeedsYouItem[]; onAnswer: (itemId: string, choiceId: string) => void; onUndo?: (itemId: string) => void }) {
  const open = items.filter((i) => !i.answer);
  const done = items.filter((i) => i.answer);
  if (items.length === 0) return null;
  return (
    <section aria-label="نیازمند پاسخ شما" aria-live="polite" className={`rounded-card border-[1.5px] p-3 ${open.length ? "announce border-attention bg-attention-soft" : "border-line bg-card"}`}>
      <div className={`mb-2 flex items-center gap-2 font-bold ${open.length ? "text-attention" : "text-verified"}`}>
        <Icon name={open.length ? "warn" : "done"} />
        {open.length ? `${fa(open.length)} مورد منتظر پاسخ شماست` : "به همه موارد پاسخ داده‌اید"}
      </div>
      <div className="grid gap-2">
        {open.map((i) => <NeedsYouCard key={i.id} item={i} onAnswer={onAnswer} />)}
        {done.map((i) => <NeedsYouCard key={i.id} item={i} onAnswer={onAnswer} onUndo={onUndo} />)}
      </div>
    </section>
  );
}

export function FindingCard({ finding, numbers, selectedNumberId, onOpenNumber, onAsk }: {
  finding: Finding;
  numbers: Record<string, NumberValue>;
  selectedNumberId?: string | null;
  onOpenNumber: (id: string) => void;
  onAsk?: (findingId: string) => void;
}) {
  const selected = finding.text.some((s) => s.numberId && s.numberId === selectedNumberId);
  return (
    <article className={`rounded-card border bg-card p-3.5 ${selected ? "border-ai ring-1 ring-ai" : "border-line"} ${finding.status === "superseded" ? "opacity-60" : ""}`}>
      <div className="flex flex-wrap items-center gap-2">
        <TrustTag kind={finding.kind} />
        {finding.status === "provisional" && <span className="text-label font-semibold text-attention">موقت</span>}
        {finding.status === "superseded" && <span className="text-label text-muted">جایگزین شده</span>}
      </div>
      <p className="mt-2 text-ink">
        {finding.text.map((seg, i) => {
          const n = seg.numberId ? numbers[seg.numberId] : undefined;
          return n ? <NumberChip key={i} value={n} selected={n.id === selectedNumberId} onOpen={onOpenNumber} /> : <span key={i}>{seg.t}</span>;
        })}
      </p>
      {finding.status === "provisional" && finding.provisionalReason && <p className="mt-1 text-label text-attention">{finding.provisionalReason}</p>}
      {finding.conflict && <ConflictSignal text={finding.conflict} />}
      {finding.limitation && <LimitationSignal text={finding.limitation} />}
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-label text-muted">
        {finding.sources.length > 0 && (
          <span>منبع: {finding.sources.map((s, i) => <span key={s.id}>{i > 0 && "، "}<Ident>{s.fileName}</Ident>{s.location && <> {s.location}</>}</span>)}</span>
        )}
        {finding.basedOn !== undefined && <span>بر پایه {fa(finding.basedOn)} یافته</span>}
        {finding.validationNeed && <span>نیاز به اعتبارسنجی: {finding.validationNeed}</span>}
        {onAsk && (
          <button type="button" onClick={() => onAsk(finding.id)} className="press ms-auto inline-flex items-center gap-1 rounded-control px-2 py-1 text-ai hover:bg-ai-soft">
            <Icon name="chat" size={14} />پرسش درباره این یافته
          </button>
        )}
      </div>
    </article>
  );
}
