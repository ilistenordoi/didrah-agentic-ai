import { useMemo, useState } from "react";
import { Icon } from "../Icon";
import { Button, Card, Label } from "../ui";
import type { DomainId } from "@/lib/didrah/types";
import type { Route } from "../data/context";
import { useDidrahContext } from "../data/context";

const examples = [
  "در بازار فعلی چه جایگاهی بگیریم تا فروش آنلاین دوباره رشد کند؟",
  "برای رشد فروش، جایگاه برند را عوض کنیم یا وارد بازار جدید شویم؟",
  "پیام اصلی کمپین بعدی چه باشد؟",
];

/** Frame: the question first; the domain is suggested with its reason and confirmed, never silently chosen. */
export function NewQuestionScreen({ go }: { go: (r: Route) => void }) {
  const { dispatch, project, suggestDomain, createQuestion, openQuestion, state } = useDidrahContext();
  const domains = project?.domains ?? [];
  const [text, setText] = useState("");
  const [context, setContext] = useState("");
  const [picked, setPicked] = useState<DomainId | null>(null);
  const s = useMemo(() => suggestDomain(text), [text, suggestDomain]);
  const name = (id: DomainId) => domains.find((d) => d.id === id)?.name ?? id;
  const live = (id: DomainId) => domains.find((d) => d.id === id)?.availability === "live";
  const choices = [...domains].sort((a, b) => Number(b.availability === "live") - Number(a.availability === "live"));
  const chosen = picked ?? (s?.kind === "single" ? s.domainId : null);

  async function create() {
    if (!chosen || text.trim().length < 6 || state.busy) return;
    const q = await createQuestion(text.trim(), chosen, context.trim() || undefined);
    if (!q) return;
    if (live(chosen)) {
      openQuestion(q.id);
    } else {
      dispatch({ type: "toast", text: `«${name(chosen)}» هنوز اجرا نمی‌شود. پرسش ذخیره شد.` });
      go("desk");
    }
  }

  return (
    <div className="mx-auto max-w-[760px] px-4 py-8">
      <Label>پرسش راهبردی تازه</Label>
      <h1 className="mt-1 text-title font-bold">چه تصمیمی پیش روی شماست؟</h1>
      <p className="mt-2 text-ink-2">پرسش را همان‌طور که با یک مشاور مطرح می‌کنید بنویسید. دیدراه حوزه را پیشنهاد می‌دهد و شما تأیید می‌کنید.</p>

      <div className="mt-6 grid gap-5">
        <div>
          <label htmlFor="q" className="mb-1 block text-label text-muted">پرسش</label>
          <textarea id="q" value={text} onChange={(e) => { setText(e.target.value); setPicked(null); }} rows={3} className="w-full rounded-card border border-line-2 bg-field p-3 text-sub leading-relaxed" placeholder="مثلاً: برند ما چه جایگاهی بگیرد تا…" />
          <div className="mt-2 flex flex-wrap gap-2">
            {examples.map((e) => <button key={e} type="button" onClick={() => { setText(e); setPicked(null); }} className="press rounded-full border border-line bg-card px-3 py-1 text-label text-ink-2 hover:border-line-2">{e}</button>)}
          </div>
        </div>

        {text.trim() && (
          <Card className="p-4" >
            <div aria-live="polite">
              {s?.kind === "single" ? (
                <>
                  <Label>پیشنهاد حوزه (قاعده‌محور، نه طبقه‌بندی هوش مصنوعی)</Label>
                  <p className="mt-1">این پرسش در حوزه <b className="text-ai">{name(s.domainId)}</b> دیده می‌شود، چون {s.reason}.</p>
                </>
              ) : s?.kind === "ambiguous" ? (
                <>
                  <div className="flex items-center gap-2 font-semibold text-attention"><Icon name="warn" />این پرسش به چند حوزه مربوط است. کدام را دنبال کنیم؟</div>
                </>
              ) : <p>حوزه‌ای پیشنهاد نشد؛ خودتان انتخاب کنید</p>}
              <div className="mt-3 flex flex-wrap gap-2" role="radiogroup" aria-label="حوزه">
                {choices.map((domain) => {
                  const reason = s?.kind === "ambiguous" ? s.options.find(option => option.domainId === domain.id)?.reason : undefined;
                  return (
                    <button key={domain.id} type="button" role="radio" aria-checked={chosen === domain.id} onClick={() => setPicked(domain.id)} className={`press rounded-control border px-3 py-2 text-label ${chosen === domain.id ? "border-human bg-human-soft font-semibold text-human" : "border-line-2 bg-card"}`}>
                      {domain.name}{domain.availability !== "live" && " · پیش‌نمایش"}
                      {reason && <span className="block text-[12px] font-normal text-muted">{reason}</span>}
                    </button>
                  );
                })}
              </div>
              {chosen && !live(chosen) && <p className="mt-3 text-label text-attention">«{name(chosen)}» هنوز اجرا نمی‌شود. می‌توانید پرسش را ذخیره کنید تا وقتی فعال شد ادامه دهید.</p>}
            </div>
          </Card>
        )}

        <div>
          <label htmlFor="ctx" className="mb-1 block text-label text-muted">زمینه سازمان (اختیاری)</label>
          <textarea id="ctx" value={context} onChange={(e) => setContext(e.target.value)} rows={2} className="w-full rounded-card border border-line-2 bg-field p-3" placeholder="افق تصمیم، محدودیت‌ها، آنچه قبلاً تصمیم گرفته‌اید…" />
        </div>

        <div className="flex flex-wrap gap-2">
          <Button variant="primary" onClick={create} unavailableReason={!text.trim() ? "ابتدا پرسش را بنویسید" : !chosen ? "حوزه را انتخاب یا تأیید کنید" : undefined}>
            {chosen && !live(chosen) ? "ذخیره پرسش" : "ساخت پرسش و افزودن داده‌ها"}
          </Button>
          <Button onClick={() => go("desk")}>انصراف</Button>
        </div>
      </div>
    </div>
  );
}
