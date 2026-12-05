import type { ArtifactVersion, Domain, DomainId } from "@/lib/didrah/types";
import { Icon } from "./Icon";

/** Five domains with their real availability and dependency links. Unavailable domains never look live. */
export function StrategyMap({ domains, stats, reviews, onOpen }: {
  domains: Domain[];
  stats: Partial<Record<DomainId, string>>;
  reviews: ArtifactVersion[];
  onOpen?: (id: DomainId) => void;
}) {
  const node = (id: DomainId) => <MapNode key={id} id={id} domains={domains} stats={stats} reviews={reviews} onOpen={onOpen} />;

  return (
    <div className="relative rounded-frame border border-line bg-canvas p-5">
      <svg className="pointer-events-none absolute inset-0 hidden size-full md:block" aria-hidden="true" preserveAspectRatio="none" viewBox="0 0 300 200">
        {/* RTL: column 1 is on the right. business(right,top) -> brand(middle,top) -> three downstream */}
        <line x1="250" y1="52" x2="150" y2="52" stroke="var(--color-line-2)" strokeWidth="1.2" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />
        <line x1="150" y1="52" x2="50" y2="52" stroke="var(--color-line-2)" strokeWidth="1.2" vectorEffect="non-scaling-stroke" />
        <line x1="150" y1="52" x2="150" y2="150" stroke="var(--color-line-2)" strokeWidth="1.2" vectorEffect="non-scaling-stroke" />
        <line x1="150" y1="52" x2="50" y2="150" stroke="var(--color-line-2)" strokeWidth="1.2" vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="relative grid gap-6 md:grid-cols-3 md:gap-x-10 md:gap-y-12">
        {node("business_strategy")}
        {node("brand_strategy")}
        {node("integrated_communications")}
        <div className="max-md:hidden" />
        {node("product_development")}
        {node("visual_identity")}
      </div>
      <p className="relative mt-5 text-label text-muted">خط‌چین: ورودی معادل تأییدشده به‌جای خروجی حوزه بالادستی. ترتیب اجباری بین حوزه‌ها وجود ندارد.</p>
    </div>
  );
}

function MapNode({ id, domains, stats, reviews, onOpen }: {
  id: DomainId;
  domains: Domain[];
  stats: Partial<Record<DomainId, string>>;
  reviews: ArtifactVersion[];
  onOpen?: (id: DomainId) => void;
}) {
  const d = domains.find((x) => x.id === id);
  if (!d) return null;
  const rv = reviews.filter((r) => r.domainId === id && r.status === "needs_review");
    const live = d.availability === "live";
    return (
      <button
        type="button"
        onClick={() => onOpen?.(id)}
        className={`press relative z-10 w-full rounded-card p-4 text-start ${live ? "border-2 border-ai bg-card" : "border-[1.5px] border-dashed border-line-2 bg-canvas hover:bg-card"}`}
      >
        <div className="flex items-center justify-between gap-2">
          <b className="text-body">{d.name}</b>
          <span className={`rounded-tag px-2 py-px text-[12px] font-semibold ${live ? "bg-ai-soft text-ai" : "border border-line-2 text-muted"}`}>{live ? "فعال" : "پیش‌نمایش"}</span>
        </div>
        <div className="mt-1 text-label text-muted">{live ? stats[id] : d.contractNote}</div>
        {rv.map((r) => (
          <div key={r.id} className="mt-2 flex items-center gap-1.5 text-label font-semibold text-attention"><Icon name="warn" size={14} />{r.title} نیازمند بازبینی</div>
        ))}
      </button>
    );
}
