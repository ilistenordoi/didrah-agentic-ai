import type { ReactNode } from "react";
import { NeedsYouCard } from "../Findings";
import { ProvenancePanel } from "../Provenance";
import { RunNotice } from "../RunStatus";
import { ConflictSignal, LimitationSignal, TrustTag, trustMeta } from "../TrustTag";
import { Button, Card, SampleBadge } from "../ui";
import type { TrustKind } from "@/lib/didrah/types";
import { baseNeeds, makeRun } from "../data/sample-fixtures";

/** DESIGN PREVIEW ONLY: a gallery of states over sample data. Not routed in production. */
const MANAGER = "مریم رضایی";

function Spec({ title, en, children }: { title: string; en: string; children: ReactNode }) {
  return (
    <section className="grid gap-3">
      <div>
        <h2 className="text-sub font-bold">{title}</h2>
        <p dir="ltr" className="text-left text-label text-muted">{en}</p>
      </div>
      {children}
    </section>
  );
}

/** Every component in every state, for review and for engineers mapping real data. */
export function StatesScreen() {
  const kinds = Object.keys(trustMeta) as TrustKind[];
  const backendLabel = { today: "Backend today", partial: "Backend: some cases", target: "Target capability" };
  const noop = () => undefined;
  return (
    <div className="mx-auto grid max-w-[1100px] gap-10 px-4 py-8">
      <div>
        <h1 className="text-title font-bold">گالری وضعیت‌ها</h1>
        <p dir="ltr" className="text-left text-label text-muted">States gallery: each component in each state it must support. Reference for integration.</p>
      </div>

      <Spec title="برچسب‌های اعتماد" en="TrustTag: shape + word. Labels render only when the backend supplies the kind; otherwise 'unclassified'.">
        <div className="grid gap-2 sm:grid-cols-2">
          {kinds.map((k) => (
            <Card key={k} className="flex items-center justify-between gap-3 p-3">
              <TrustTag kind={k} />
              <span dir="ltr" className="text-label text-muted">{trustMeta[k].en} · {backendLabel[trustMeta[k].backend]}</span>
            </Card>
          ))}
        </div>
        <ConflictSignal text="مقدار محاسبه‌شده برای همین دوره +6.2% است." />
        <LimitationSignal text="دی ۱۴۰۴ در فایل فروش وجود ندارد." />
      </Spec>

      <Spec title="نیازمند شما" en="NeedsYouCard: open, answered (recorded as manager confirmation), and no browser interface yet.">
        <div className="grid gap-2">
          <NeedsYouCard item={baseNeeds[0]!} onAnswer={noop} />
          <NeedsYouCard item={{ ...baseNeeds[0]!, answer: { choiceId: "packages", label: "تعداد بسته", by: MANAGER, at: "۱۱ آذر ۱۴۰۵" } }} onAnswer={noop} onUndo={noop} />
          <NeedsYouCard item={baseNeeds[2]!} onAnswer={noop} />
        </div>
      </Spec>

      <Spec title="وضعیت اجرا" en="RunNotice: running (real events), partial (not approvable), blocked, failed (nothing substituted). Complete shows no banner.">
        <div className="grid gap-3 md:grid-cols-2">
          {(["running", "partial", "blocked", "failed"] as const).map((s) => <RunNotice key={s} run={makeRun(s)} onRetry={noop} onGoToNeeds={noop} />)}
        </div>
      </Spec>

      <Spec title="دکمه‌ها" en="Button: primary (system), decide (human authority, violet), secondary, ghost, quiet; 'unavailable' states its reason on hover/focus.">
        <div className="flex flex-wrap gap-2">
          <Button variant="primary">مقایسه گزینه‌ها</Button>
          <Button variant="decide">ثبت تصمیم با نام شما</Button>
          <Button>انصراف</Button>
          <Button variant="ghost">تصمیم خودم را می‌نویسم</Button>
          <Button variant="quiet">نقشه استراتژی</Button>
          <Button variant="decide" unavailableReason="این اجرا جزئی است و قابل ثبت به‌عنوان تصمیم نیست.">ثبت تصمیم با نام شما</Button>
        </div>
      </Spec>

      <Spec title="منشأ عدد، خالی" en="ProvenancePanel empty state.">
        <Card className="max-w-[360px]"><ProvenancePanel value={null} /></Card>
      </Spec>

      <Spec title="حالت‌های خالی و در دسترس نبودن" en="Empty, unavailable domain, demo data badge.">
        <div className="grid gap-3 md:grid-cols-3">
          <Card className="p-4 text-label"><b className="text-ink">هنوز منبعی اضافه نشده</b><p className="mt-1 text-muted">فایل فروش، پژوهش بازار یا گزارش رقبا را اضافه کنید. بدون فایل هم می‌توانید تحلیل کنید؛ نتیجه فقط بر پایه زمینه‌ای است که نوشته‌اید.</p></Card>
          <Card className="border-dashed p-4 text-label"><b className="text-ink">توسعه محصول · پیش‌نمایش</b><p className="mt-1 text-muted">این حوزه هنوز اجرا نمی‌شود. می‌توانید پرسش را ذخیره کنید تا وقتی فعال شد ادامه دهید.</p></Card>
          <Card className="p-4 text-label"><SampleBadge /><p className="mt-2 text-muted">پروژه‌های نمونه همیشه این نشان را دارند و به داده‌های واقعی دسترسی ندارند.</p></Card>
        </div>
      </Spec>
    </div>
  );
}
