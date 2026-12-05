/**
 * One number formatter for the whole app.
 * "read"  → Persian digits, Persian separators (prose, titles, summaries, UI counts)
 * "check" → Latin digits, tabular, "." decimal and "," thousands (tables, charts, formulas, provenance)
 */
export type NumberMode = "read" | "check";

const readFmt = new Intl.NumberFormat("fa-IR", { maximumFractionDigits: 1 });
const checkFmt = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });

export function formatNumber(value: number, opts: { mode: NumberMode; percent?: boolean; signed?: boolean } = { mode: "read" }): string {
  const f = opts.mode === "read" ? readFmt : checkFmt;
  const abs = f.format(Math.abs(value));
  const sign = value < 0 ? "−" : opts.signed && value > 0 ? "+" : "";
  if (opts.percent) return opts.mode === "read" ? `${sign}${abs}٪` : `${sign}${abs}%`;
  return `${sign}${abs}`;
}

/** Persian digits for short UI counts like "۳ از ۵". */
export function fa(n: number | null): string {
  if (n === null) return "—";
  return formatNumber(n, { mode: "read" });
}


export function formatDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat("fa-IR-u-ca-persian", {
    dateStyle: "medium", timeZone: "Asia/Tehran",
  }).format(date);
}
