import { MONEY_IN_COLOR } from "./chartColours";

// The small trend line in the big cards of /dashboard: six months of one figure
// as a plain inline SVG (no Recharts), drawn in the colour money coming in always
// has. A decoration — the card around it is a button whose name must not grow —
// so it is hidden from a screen reader, caption and all.

/** The figure a line shows; also the `data-sparkline` of its box. */
export type SparklineId = "revenue" | "received" | "profit";

/** The drawing's own units: it is stretched to the card's width, 32 px tall. */
export const SPARKLINE_WIDTH = 100;
export const SPARKLINE_HEIGHT = 32;
/** Room above and below the line for the dot (radius 3) and half the 2 px stroke. */
const PAD = 4;
const MIDDLE = SPARKLINE_HEIGHT / 2;

/** A coordinate with at most two decimals, so a path stays short and exact. */
const coord = (n: number) => Math.round(n * 100) / 100;

/**
 * The geometry of a line through `values`, oldest first, spread from the left
 * edge to the right: the smallest figure at the bottom, the biggest at the top.
 * A flat line across the middle when there is nothing to draw — all figures
 * equal (all zero), or fewer than two of them; a figure that is not a number
 * counts as zero, so no NaN ever reaches a path. When a figure is negative
 * (profit can be) zero is kept inside the picture and `baselineY` says where it
 * is. `last` is the point of the newest month (null when there is none).
 */
export function sparklineShape(values: readonly number[]): {
  line: string;
  last: { x: number; y: number } | null;
  baselineY: number | null;
} {
  const figures = values.map((v) => (Number.isFinite(v) ? v : 0));
  if (figures.length < 2) {
    return {
      line: `M0 ${MIDDLE} L${SPARKLINE_WIDTH} ${MIDDLE}`,
      last: figures.length === 1 ? { x: SPARKLINE_WIDTH, y: MIDDLE } : null,
      baselineY: null,
    };
  }
  const lowest = Math.min(...figures);
  const hasLoss = lowest < 0;
  const highest = hasLoss ? Math.max(0, ...figures) : Math.max(...figures);
  const span = highest - lowest;
  const yOf = (v: number) => (span === 0 ? MIDDLE : coord(PAD + ((highest - v) / span) * (SPARKLINE_HEIGHT - 2 * PAD)));
  const points = figures.map((v, i) => ({ x: coord((i / (figures.length - 1)) * SPARKLINE_WIDTH), y: yOf(v) }));
  return {
    line: points.map((p, i) => `${i === 0 ? "M" : "L"}${p.x} ${p.y}`).join(" "),
    last: points[points.length - 1],
    baselineY: hasLoss ? yOf(0) : null,
  };
}

/**
 * Six months of one figure, with a dot on the newest and a tiny caption under
 * it. The line and the dot keep their 2 px / 6 px width however wide the card is
 * (`vector-effect: non-scaling-stroke`), and the dot is a round-capped point
 * rather than a circle, which the stretching would squash into an oval.
 */
export default function Sparkline({ id, values }: { id: SparklineId; values: readonly number[] }) {
  const { line, last, baselineY } = sparklineShape(values);
  return (
    <span data-sparkline={id} aria-hidden="true" className="block">
      <svg
        viewBox={`0 0 ${SPARKLINE_WIDTH} ${SPARKLINE_HEIGHT}`}
        preserveAspectRatio="none"
        width="100%"
        height={SPARKLINE_HEIGHT}
        aria-hidden="true"
        focusable="false"
        className="block h-8 w-full overflow-visible"
      >
        {baselineY !== null && (
          <line
            data-sparkline-baseline
            x1={0}
            x2={SPARKLINE_WIDTH}
            y1={baselineY}
            y2={baselineY}
            stroke="currentColor"
            strokeWidth={1}
            vectorEffect="non-scaling-stroke"
            className="text-gray-300"
          />
        )}
        <path
          data-sparkline-line
          d={line}
          fill="none"
          stroke={MONEY_IN_COLOR}
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
        {last && (
          <path
            data-sparkline-dot
            d={`M${last.x} ${last.y} L${last.x} ${last.y}`}
            fill="none"
            stroke={MONEY_IN_COLOR}
            strokeWidth={6}
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
        )}
      </svg>
      <span className="mt-1 block text-[11px] text-gray-400">6 เดือนล่าสุด</span>
    </span>
  );
}
