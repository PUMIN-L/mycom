import type { ReactNode } from "react";

// The small pieces the dashboard's charts share. A chart's words are never
// painted in a series colour (orange or violet text on white is hard to read,
// and a colour alone must not name a series): the words are ink, and the
// colour is a small square swatch beside them, hidden from a screen reader
// because the words already say which series it is.

/** A small square in a series' colour. */
export function SeriesSwatch({ color }: { color: string }) {
  return <span aria-hidden="true" className="inline-block h-2.5 w-2.5 shrink-0 rounded-sm" style={{ backgroundColor: color }} />;
}

/** One line of a chart tooltip: the swatch of its series, then its words in ink. */
export function TooltipRow({ color, children }: { color: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-2 font-medium text-gray-700">
      <SeriesSwatch color={color} />
      <span>{children}</span>
    </div>
  );
}

/**
 * What a Recharts `<Legend formatter>` returns. Recharts paints the legend's
 * words in the series colour unless what the formatter returns sets its own;
 * this span does, so the words stay ink.
 */
export function legendLabel(text: string) {
  return <span className="text-gray-700">{text}</span>;
}
