import type { SVGProps } from "react";

export type IconName =
  | "fact" | "calc" | "conf" | "ass" | "int" | "hyp" | "rec" | "unclassified"
  | "warn" | "done" | "lock" | "ring" | "pen" | "logo" | "file" | "chat" | "close"
  | "map" | "desk" | "ledger" | "plus" | "search" | "doc" | "phone" | "screen" | "arrow" | "spinner" | "x" | "sun" | "moon";

const paths: Record<IconName, React.ReactNode> = {
  fact: <rect x="3" y="3" width="10" height="10" rx="1.5" fill="currentColor" />,
  calc: <path d="M3 6h10M3 10h10" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />,
  conf: <><circle cx="8" cy="8" r="6.3" fill="none" stroke="currentColor" strokeWidth="1.8" /><path d="M5 8.3l2 2 4-4.2" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></>,
  ass: <circle cx="8" cy="8" r="5.8" fill="none" stroke="currentColor" strokeWidth="1.8" strokeDasharray="2.6 2" />,
  int: <><circle cx="8" cy="8" r="5.8" fill="none" stroke="currentColor" strokeWidth="1.8" /><path d="M8 2.2a5.8 5.8 0 0 1 0 11.6z" fill="currentColor" /></>,
  hyp: <path d="M8 2.5l6 10.5H2z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />,
  rec: <path d="M13 8H3m4-4L3 8l4 4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />,
  unclassified: <path d="M3 5h10M3 8h7M3 11h9" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />,
  warn: <><path d="M8 1.8l6.6 11.7H1.4z" fill="currentColor" /><path d="M8 6v3.6" stroke="var(--ink-on-accent)" strokeWidth="1.7" strokeLinecap="round" /><circle cx="8" cy="11.6" r="1" fill="var(--ink-on-accent)" /></>,
  done: <><circle cx="8" cy="8" r="7" fill="currentColor" /><path d="M5 8.2l2 2 4-4.2" fill="none" stroke="var(--ink-on-accent)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></>,
  lock: <><rect x="3" y="7" width="10" height="7" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.6" /><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" fill="none" stroke="currentColor" strokeWidth="1.6" /></>,
  ring: <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="1.6" />,
  pen: <path d="M3 13l1-3.5L10.5 3 13 5.5 6.5 12z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />,
  sun: <><circle cx="8" cy="8" r="3" fill="none" stroke="currentColor" strokeWidth="1.6" /><path d="M8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M3.4 12.6l1.1-1.1M11.5 4.5l1.1-1.1" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></>,
  moon: <path d="M13.2 10.3A5.6 5.6 0 0 1 5.7 2.8a5.6 5.6 0 1 0 7.5 7.5z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />,
  logo: <><circle cx="8" cy="8" r="6.6" fill="none" stroke="currentColor" strokeWidth="1.5" /><path d="M3.5 11c2.3-.6 3.4-2.3 4.6-4S10.4 4.2 12.7 3.6" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /><circle cx="8" cy="7" r="1.5" fill="currentColor" /></>,
  file: <><path d="M4 2h5l3 3v9H4z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" /><path d="M9 2v3h3" fill="none" stroke="currentColor" strokeWidth="1.5" /></>,
  chat: <path d="M2.5 4a1.5 1.5 0 0 1 1.5-1.5h8A1.5 1.5 0 0 1 13.5 4v5.5A1.5 1.5 0 0 1 12 11H7l-3 2.5V11a1.5 1.5 0 0 1-1.5-1.5z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />,
  close: <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />,
  x: <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />,
  map: <><circle cx="4" cy="4" r="2" fill="none" stroke="currentColor" strokeWidth="1.5" /><circle cx="12" cy="8" r="2" fill="none" stroke="currentColor" strokeWidth="1.5" /><circle cx="4" cy="12" r="2" fill="none" stroke="currentColor" strokeWidth="1.5" /><path d="M6 4.8l4 2.4M6 11.2l4-2.4" stroke="currentColor" strokeWidth="1.5" /></>,
  desk: <><rect x="2.5" y="3" width="11" height="10" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.5" /><path d="M2.5 6.5h11" stroke="currentColor" strokeWidth="1.5" /></>,
  ledger: <><path d="M4 2.5h8v11H4z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" /><path d="M6 5.5h4M6 8h4M6 10.5h2.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" /></>,
  plus: <path d="M8 3v10M3 8h10" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />,
  search: <><circle cx="7" cy="7" r="4.2" fill="none" stroke="currentColor" strokeWidth="1.6" /><path d="M10.2 10.2L13.5 13.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></>,
  doc: <><path d="M4 2h8v12H4z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" /><path d="M6 5h4M6 7.5h4M6 10h4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" /></>,
  phone: <><rect x="4.5" y="1.5" width="7" height="13" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.5" /><path d="M7 12.2h2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" /></>,
  screen: <><rect x="1.5" y="3" width="13" height="8.5" rx="1" fill="none" stroke="currentColor" strokeWidth="1.5" /><path d="M5.5 14h5M8 11.5V14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></>,
  arrow: <path d="M10 3.5L5.5 8l4.5 4.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />,
  spinner: <path d="M8 2a6 6 0 1 0 6 6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />,
};

export function Icon({ name, size = 16, className = "", ...rest }: { name: IconName; size?: number } & Omit<SVGProps<SVGSVGElement>, "name">) {
  return (
    <svg viewBox="0 0 16 16" width={size} height={size} aria-hidden="true" focusable="false" className={`shrink-0 ${className}`} {...rest}>
      {paths[name]}
    </svg>
  );
}
