// Class strings the /customers lists share with the files that were split off
// page.tsx (a Next page may export nothing but its page component, so what
// the pieces beside it need lives here).

/** A row (or card) reached with Tab shows it — the same ring on every list. */
export const ROW_FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-orange-300";

// whitespace-nowrap: on a phone a header button squeezed into a narrow row used
// to break its words onto three lines; its group wraps to a second row instead.
// A filled orange button is the brand orange with NAVY words — white on that
// orange is too faint (the dashboard's main button is the model).
export const PRIMARY_BUTTON =
  "bg-[var(--brand-orange)] hover:bg-[var(--brand-orange-hover)] text-[var(--brand-navy)] px-5 py-2.5 rounded-xl font-semibold transition-all shadow-sm hover:shadow-md flex items-center gap-2 whitespace-nowrap";
export const SECONDARY_BUTTON =
  "bg-white border border-gray-200 text-gray-700 hover:bg-gray-50 px-5 py-2.5 rounded-xl font-medium transition-all shadow-sm flex items-center gap-2 whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed";
