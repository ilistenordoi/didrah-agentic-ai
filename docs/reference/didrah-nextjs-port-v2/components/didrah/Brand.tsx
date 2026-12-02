/**
 * Didrah logo (E1, chosen 2 Dec 2026): a crossroads (راه) above two eyes (دید), knocked out of an ink-blue disc.
 * The right eye is the system colour, the left is violet, the colour of the manager's own acts.
 * Colours come from role tokens, so the mark follows the light and dark themes.
 */
export function BrandMark({ size = 28, className = "" }: { size?: number; className?: string }) {
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} className={className} fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="32" cy="32" r="29" fill="var(--ai)" />
      <path d="M13 28H51M32 28V13" stroke="var(--ink-on-accent)" strokeWidth="5.5" />
      <circle cx="39" cy="42" r="5.5" fill="var(--ink-on-accent)" />
      <circle cx="25" cy="42" r="5.5" fill="var(--human)" stroke="var(--ink-on-accent)" strokeWidth="2" />
    </svg>
  );
}

/**
 * Wordmark: «دیدراه» in Vazirmatn 800, with the two dots of the «ی» drawn as round dots in ink blue (right) and violet (left).
 * Dot centres were measured from the font's own dots (em units, baseline = 0, left edge of the advance = 0);
 * the round dots are drawn slightly larger than the font's diamond dots so they cover them.
 * For production, outline the letters to paths so the wordmark does not depend on the web font.
 */
export function Wordmark({ height = 22, className = "" }: { height?: number; className?: string }) {
  // viewBox in units of 1/100 em: width 243 (advance 2.4258em), from 0.72em above to 0.32em below the baseline
  return (
    <svg viewBox="0 -72 243 104" height={height} width={(height * 243) / 104} className={className} role="img" aria-label="دیدراه" direction="ltr" style={{ direction: "ltr" }}>
      <text x="0" y="0" direction="ltr" style={{ direction: "ltr", unicodeBidi: "plaintext" }} fontFamily="Vazirmatn, Tahoma, sans-serif" fontWeight="800" fontSize="100" fill="var(--ink)">دیدراه</text>
      <circle cx="176.6" cy="14.6" r="9.0" fill="var(--ai)" />
      <circle cx="160.1" cy="14.6" r="9.0" fill="var(--human)" />
    </svg>
  );
}

export function BrandLockup({ size = 28, className = "" }: { size?: number; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 ${className}`}>
      <BrandMark size={size} />
      <Wordmark height={Math.round(size * 0.86)} />
    </span>
  );
}
