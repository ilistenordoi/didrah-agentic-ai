import type { Finding, NeedsYouItem, NumberValue, Run, StrategicOption } from "@/lib/didrah/types";
import { fa } from "@/lib/didrah/format";
import { Icon } from "./Icon";
import { NumberChip } from "./Provenance";
import { runStateLabel } from "./RunStatus";
import { TrustTag } from "./TrustTag";
import { Button, Label } from "./ui";

/**
 * Read-only decision brief. Same component for the meeting screen ("meeting") and the phone ("phone").
 * Answers: what am I deciding, can I trust what supports it, what happens if I approve.
 */
export function DecisionBrief({ variant, question, domainName, run, options, chosenId, keyFindings, numbers, openItems, affects, eligible, ineligibleReason, onOpenNumber, onChoose, onDecide, onAnswerNeeds }: {
  variant: "meeting" | "phone";
  question: string;
  domainName: string;
  run: Run | null;
  options: StrategicOption[];
  chosenId?: string;
  keyFindings: Finding[];
  numbers: Record<string, NumberValue>;
  openItems: NeedsYouItem[];
  affects: string[];
  eligible: boolean;
  ineligibleReason?: string;
  onOpenNumber: (id: string) => void;
  onChoose: (id: string) => void;
  onDecide: () => void;
  onAnswerNeeds: () => void;
}) {
  const big = variant === "meeting";
  return (
    <div className={big ? "grid gap-6" : "grid gap-4"}>
      <div>
        <Label>برای تصمیم · {domainName}</Label>
        <h1 className={`${big ? "text-title" : "text-sub"} mt-1 font-bold`}>{question}</h1>
        <div className={`mt-2 inline-flex items-center gap-1.5 text-label ${eligible ? "text-verified" : "text-attention"}`}>
          <Icon name={eligible ? "done" : "warn"} size={14} />{run && <>اجرای {fa(run.number)} · {runStateLabel[run.state]} · </>} {eligible ? "قابل تصمیم" : ineligibleReason}
        </div>
      </div>

      <section aria-label="گزینه‌ها">
        <Label className="mb-2">گزینه‌ها</Label>
        <div className={big ? "grid gap-4 md:grid-cols-3" : "grid gap-2"}>
          {options.map((o) => {
            const on = chosenId === o.id;
            return (
              <button key={o.id} type="button" onClick={() => onChoose(o.id)} aria-pressed={on} className={`press flex flex-col items-start justify-start rounded-card border bg-card text-start ${big ? "p-5" : "p-3"} ${on ? "border-human ring-1 ring-human" : "border-line hover:border-line-2"}`}>
                <div className={`${big ? "text-sub" : "text-body"} font-bold`}>{o.letter} · {o.title}</div>
                <div className="mt-1 text-label text-muted">{o.summary}</div>
                <div className="mt-2 text-label text-ink-2">{o.cells["evidence"]?.text}</div>
                {o.evidenceWarning && <div className="mt-1 text-label text-attention">{o.evidenceWarning}</div>}
              </button>
            );
          })}
        </div>
      </section>

      <section aria-label="پشتوانه">
        <Label className="mb-2">آنچه پشت این تصمیم است</Label>
        <ul className="grid gap-2">
          {keyFindings.map((f) => (
            <li key={f.id} className={`flex flex-wrap items-baseline gap-2 ${big ? "text-sub" : "text-body"}`}>
              <TrustTag kind={f.kind} />
              <span>{f.text.map((s, i) => { const n = s.numberId ? numbers[s.numberId] : undefined; return n ? <NumberChip key={i} value={n} onOpen={onOpenNumber} /> : <span key={i}>{s.t}</span>; })}</span>
            </li>
          ))}
        </ul>
      </section>

      {openItems.length > 0 && (
        <div className="rounded-card border-[1.5px] border-attention bg-attention-soft p-3 text-label">
          <b className="text-attention">{fa(openItems.length)} مورد باز:</b> {openItems.map((i) => i.prompt).join(" ")}
          <div><button type="button" onClick={onAnswerNeeds} className="press mt-1 rounded-control text-ai hover:underline">پاسخ دادن</button></div>
        </div>
      )}

      {affects.length > 0 && <p className="text-label text-muted">اثر پس از ثبت: {affects.join("، ")} برای بازبینی علامت می‌خورند.</p>}

      <div className="flex flex-wrap gap-2">
        <Button variant="decide" onClick={onDecide} unavailableReason={!chosenId ? "ابتدا یک گزینه انتخاب کنید" : eligible ? undefined : ineligibleReason} className={big ? "" : "grow"}>ادامه برای ثبت تصمیم</Button>
      </div>
      {(!chosenId || !eligible) && <p className="-mt-2 text-label text-muted">{!chosenId ? "برای ادامه، یکی از گزینه‌ها را انتخاب کنید." : ineligibleReason}</p>}
    </div>
  );
}
