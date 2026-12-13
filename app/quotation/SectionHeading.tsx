import type { ReactNode } from "react";
import { SECTION_HEADING } from "./formStyles";

/**
 * The number of a section of the form (1–5), a small round orange badge. It is
 * decoration — the order of the page already says it — so it is `aria-hidden`:
 * a heading's accessible name is its words alone, exactly as before the badge.
 * Part of the FORM, never of the paper (`#quote-paper`).
 */
export function SectionBadge({ n }: { n: number }) {
  return (
    <span
      aria-hidden="true"
      data-testid="section-badge"
      className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-orange-500 text-xs font-bold leading-none text-white tabular-nums"
    >
      {n}
    </span>
  );
}

/**
 * A section card's heading row: its badge, its words, and (optionally) the
 * buttons that belong to the whole section on the right. Every row is at least
 * 32 px tall, so the heading sits at the same height in all five cards whether
 * or not there are buttons beside it; the row wraps on a narrow screen rather
 * than squeeze its words.
 */
export default function SectionHeading({
  n,
  children,
  actions,
}: {
  n: number;
  /** The heading's words — the text of the <h2>. */
  children: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="flex min-h-8 flex-wrap items-center justify-between gap-x-3 gap-y-1">
      <div className="flex min-w-0 items-center gap-2.5">
        <SectionBadge n={n} />
        <h2 className={SECTION_HEADING}>{children}</h2>
      </div>
      {actions}
    </div>
  );
}
