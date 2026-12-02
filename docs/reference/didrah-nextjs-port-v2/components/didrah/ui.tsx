import type { ButtonHTMLAttributes, ReactNode } from "react";
import { Icon, type IconName } from "./Icon";

type Variant = "primary" | "decide" | "secondary" | "ghost" | "quiet";

const variantClass: Record<Variant, string> = {
  primary: "bg-ai text-on-accent border-ai hover:bg-ai-strong",
  decide: "bg-human text-on-accent border-human hover:bg-human-strong",
  secondary: "bg-card text-ink border-line-2 hover:bg-canvas",
  ghost: "bg-transparent text-muted border-line-2 border-dashed hover:bg-canvas",
  quiet: "bg-transparent text-ai border-transparent hover:bg-ai-soft",
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  icon?: IconName;
  /** When set, the button stays focusable but explains why it cannot act. */
  unavailableReason?: string;
  size?: "md" | "sm";
}

/** Button with an explicit "unavailable" state that states its reason instead of silently greying out. */
export function Button({ variant = "secondary", icon, unavailableReason, size = "md", className = "", children, onClick, ...rest }: ButtonProps) {
  const unavailable = Boolean(unavailableReason);
  return (
    <button
      type="button"
      aria-disabled={unavailable || undefined}
      title={unavailableReason}
      onClick={unavailable ? undefined : onClick}
      className={`press inline-flex items-center justify-center gap-2 rounded-control border font-medium ${size === "md" ? "min-h-10 px-4 text-[14px] pointer-coarse:min-h-11" : "min-h-8 px-3 text-label"} ${variantClass[variant]} ${unavailable ? "opacity-50 cursor-not-allowed hover:bg-transparent" : ""} ${className}`}
      {...rest}
    >
      {icon && <Icon name={icon} size={15} />}
      {children}
    </button>
  );
}

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-card border border-line bg-card ${className}`}>{children}</div>;
}

/** Section heading. `hint` is one plain sentence on what the section is for, for first-time readers. */
export function SectionTitle({ children, aside, hint }: { children: ReactNode; aside?: ReactNode; hint?: ReactNode }) {
  return (
    <div className="mb-3 flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
      <div className="min-w-0">
        <h2 className="text-sub font-bold text-ink">{children}</h2>
        {hint && <p className="mt-0.5 max-w-[60ch] text-label text-muted">{hint}</p>}
      </div>
      {aside}
    </div>
  );
}

export function Label({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`text-label text-muted ${className}`}>{children}</div>;
}

export function Ident({ children }: { children: ReactNode }) {
  return <bdi className="ident" translate="no">{children}</bdi>;
}

export function Chip({ children, icon, tone = "neutral" }: { children: ReactNode; icon?: IconName; tone?: "neutral" | "human" | "verified" | "attention" | "ai" }) {
  const toneClass = {
    neutral: "text-ink-2",
    human: "text-human",
    verified: "text-verified",
    attention: "text-attention",
    ai: "text-ai",
  }[tone];
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-card px-2.5 py-0.5 text-label text-ink-2">
      {icon && <Icon name={icon} size={13} className={toneClass} />}
      {children}
    </span>
  );
}

export function SampleBadge() {
  return (
    <span className="inline-flex items-center gap-1 rounded-tag border border-attention bg-attention-soft px-2 py-0.5 text-label font-semibold text-attention" title="این پروژه داده نمونه است و به داده واقعی دسترسی ندارد">
      داده نمونه
    </span>
  );
}

/** Modal dialog: role=dialog, closes on Escape or backdrop click, focus starts on the close button. Swap for the app's accessible primitive on integration. */
export function Dialog({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  return open ? (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink/30 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="w-full max-w-md rounded-frame border border-line bg-card p-5"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.key === "Escape" && onClose()}
      >
        <div className="mb-3 flex items-center justify-between gap-3">
          <h3 className="text-sub font-bold">{title}</h3>
          <button type="button" onClick={onClose} className="press grid size-10 place-items-center rounded-control text-muted hover:bg-canvas" aria-label="بستن" autoFocus>
            <Icon name="close" />
          </button>
        </div>
        {children}
      </div>
    </div>
  ) : null;
}
