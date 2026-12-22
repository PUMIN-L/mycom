/**
 * The small trend line in the three big cards of /dashboard (round 2, step 3):
 * a plain inline SVG, six months of one figure. It must never put NaN in a path
 * (an all-zero month, an empty or one-point series), and it is decoration — the
 * card is a button whose accessible name must not grow.
 */
import { render } from "@testing-library/react";
import { describe, it, expect } from "vitest";
import Sparkline, { sparklineShape, SPARKLINE_HEIGHT, SPARKLINE_WIDTH } from "@/app/dashboard/Sparkline";
import { MONEY_IN_COLOR } from "@/app/dashboard/chartColours";

/** "M0 28 L20 22.4 …" → [[0, 28], [20, 22.4], …] */
function pointsOf(path: string): number[][] {
  return path
    .replace(/[ML]/g, " ")
    .trim()
    .split(/\s+/)
    .reduce<number[][]>((acc, n, i) => {
      if (i % 2 === 0) acc.push([Number(n)]);
      else acc[acc.length - 1].push(Number(n));
      return acc;
    }, []);
}

describe("sparklineShape — the geometry", () => {
  it("draws six points from the left edge to the right edge, higher figures higher up", () => {
    const { line } = sparklineShape([10, 20, 30, 40, 50, 60]);
    expect(line).toMatch(/^M[\d. ]+( L[\d. ]+){5}$/);
    const pts = pointsOf(line);
    expect(pts).toHaveLength(6);
    expect(pts[0][0]).toBe(0);
    expect(pts[5][0]).toBe(SPARKLINE_WIDTH);
    // y grows downwards: the smallest figure is at the bottom, the biggest at the top
    expect(pts[0][1]).toBeGreaterThan(pts[5][1]);
    for (let i = 1; i < pts.length; i++) expect(pts[i][1]).toBeLessThan(pts[i - 1][1]);
    for (const [x, y] of pts) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(SPARKLINE_WIDTH);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThanOrEqual(SPARKLINE_HEIGHT);
    }
  });

  it("puts the end dot on the last point", () => {
    const { line, last } = sparklineShape([5, 1, 9, 3, 7, 2]);
    const pts = pointsOf(line);
    expect(last).toEqual({ x: pts[5][0], y: pts[5][1] });
  });

  it("is a FLAT line, never NaN, when every figure is zero", () => {
    const { line, last, baselineY } = sparklineShape([0, 0, 0, 0, 0, 0]);
    expect(line).not.toMatch(/NaN|Infinity|undefined/);
    const pts = pointsOf(line);
    expect(pts).toHaveLength(6);
    expect(new Set(pts.map(([, y]) => y)).size).toBe(1);
    expect(last).not.toBeNull();
    expect(baselineY).toBeNull();
  });

  it("is a flat line for equal non-zero figures too", () => {
    const pts = pointsOf(sparklineShape([7, 7, 7, 7, 7, 7]).line);
    expect(new Set(pts.map(([, y]) => y)).size).toBe(1);
  });

  it("is a flat line from edge to edge with fewer than two points — no NaN, and no dot when there is nothing", () => {
    const none = sparklineShape([]);
    expect(none.line).toMatch(/^M0 [\d.]+ L100 [\d.]+$/);
    expect(none.line).not.toMatch(/NaN|Infinity/);
    expect(none.last).toBeNull();
    const one = sparklineShape([42]);
    expect(one.line).toMatch(/^M0 [\d.]+ L100 [\d.]+$/);
    expect(one.line).not.toMatch(/NaN|Infinity/);
    expect(one.last).toEqual({ x: 100, y: pointsOf(one.line)[0][1] });
  });

  it("reads a figure that is not a number as zero — nothing NaN gets through", () => {
    const { line } = sparklineShape([1, Number.NaN, 3, Number.POSITIVE_INFINITY, 5, Number.NEGATIVE_INFINITY]);
    expect(line).not.toMatch(/NaN|Infinity|undefined/);
    expect(pointsOf(line)).toHaveLength(6);
  });

  it("marks zero with a baseline only when a figure is negative (profit can be)", () => {
    expect(sparklineShape([10, 20, 30, 40, 50, 60]).baselineY).toBeNull();
    const withLoss = sparklineShape([-500, 200, 800, 400, -100, 300]);
    expect(withLoss.baselineY).not.toBeNull();
    const pts = pointsOf(withLoss.line);
    // the loss months are below the baseline, the profit months above it
    expect(pts[0][1]).toBeGreaterThan(withLoss.baselineY!);
    expect(pts[2][1]).toBeLessThan(withLoss.baselineY!);
    expect(withLoss.baselineY!).toBeGreaterThanOrEqual(0);
    expect(withLoss.baselineY!).toBeLessThanOrEqual(SPARKLINE_HEIGHT);
  });

  it("keeps zero inside the picture when every figure is negative", () => {
    const { line, baselineY } = sparklineShape([-300, -100, -200, -50, -400, -250]);
    expect(baselineY).not.toBeNull();
    expect(line).not.toMatch(/NaN/);
    for (const [, y] of pointsOf(line)) expect(y).toBeGreaterThan(baselineY!);
  });
});

describe("Sparkline — the drawing", () => {
  it("is a decoration: hidden from a screen reader, so the card button's name does not grow", () => {
    const { container } = render(<Sparkline id="revenue" values={[1, 2, 3, 4, 5, 6]} />);
    const root = container.querySelector("[data-sparkline]") as HTMLElement;
    expect(root.getAttribute("data-sparkline")).toBe("revenue");
    expect(root.getAttribute("aria-hidden")).toBe("true");
    expect(container.querySelector("svg")!.getAttribute("aria-hidden")).toBe("true");
  });

  it("is an inline SVG of about the card's width and 32 px tall, with a 2 px round line in the money colour", () => {
    const { container } = render(<Sparkline id="received" values={[3, 1, 4, 1, 5, 9]} />);
    const svg = container.querySelector("svg")!;
    expect(svg.getAttribute("viewBox")).toBe("0 0 100 32");
    expect(svg.getAttribute("preserveAspectRatio")).toBe("none");
    expect(svg.getAttribute("width")).toBe("100%");
    expect(svg.getAttribute("height")).toBe("32");
    const line = container.querySelector("path[data-sparkline-line]")!;
    expect(line.getAttribute("stroke")).toBe(MONEY_IN_COLOR);
    expect(line.getAttribute("stroke-width")).toBe("2");
    expect(line.getAttribute("stroke-linecap")).toBe("round");
    expect(line.getAttribute("stroke-linejoin")).toBe("round");
    expect(line.getAttribute("fill")).toBe("none");
    expect(line.getAttribute("d")).toMatch(/^M[\d. ]+( L[\d. ]+){5}$/);
  });

  it("has a dot of radius 3 (a 6 px round-capped point, so it stays round however wide the card is) on the last point", () => {
    const { container } = render(<Sparkline id="profit" values={[3, 1, 4, 1, 5, 9]} />);
    const dot = container.querySelector("path[data-sparkline-dot]")!;
    expect(dot.getAttribute("stroke")).toBe(MONEY_IN_COLOR);
    expect(dot.getAttribute("stroke-width")).toBe("6");
    expect(dot.getAttribute("stroke-linecap")).toBe("round");
    expect(dot.getAttribute("vector-effect")).toBe("non-scaling-stroke");
    const line = pointsOf(container.querySelector("path[data-sparkline-line]")!.getAttribute("d")!);
    const [x, y] = pointsOf(dot.getAttribute("d")!)[0];
    expect([x, y]).toEqual(line[5]);
  });

  it("has a thin gray baseline at zero only when a figure is negative", () => {
    const plain = render(<Sparkline id="revenue" values={[1, 2, 3, 4, 5, 6]} />);
    expect(plain.container.querySelector("[data-sparkline-baseline]")).toBeNull();
    plain.unmount();
    const loss = render(<Sparkline id="profit" values={[-5, 2, 3, -4, 5, 6]} />);
    const base = loss.container.querySelector("[data-sparkline-baseline]")!;
    expect(base.getAttribute("class")).toContain("text-gray-300");
    expect(base.getAttribute("stroke")).toBe("currentColor");
  });

  it("says what it shows in a tiny gray caption: 6 เดือนล่าสุด", () => {
    const { container } = render(<Sparkline id="revenue" values={[1, 2, 3, 4, 5, 6]} />);
    const caption = Array.from(container.querySelectorAll("span")).find((s) => s.textContent === "6 เดือนล่าสุด" && s.children.length === 0)!;
    expect(caption).toBeTruthy();
    expect(caption.className).toContain("text-[11px]");
    expect(caption.className).toContain("text-gray-400");
  });

  it("draws a valid path for all-zero and missing data", () => {
    for (const values of [[0, 0, 0, 0, 0, 0], [], [5]]) {
      const { container, unmount } = render(<Sparkline id="revenue" values={values} />);
      const d = container.querySelector("path[data-sparkline-line]")!.getAttribute("d")!;
      expect(d).toMatch(/^M[\d. ]+( L[\d. ]+)+$/);
      expect(d).not.toMatch(/NaN|Infinity|undefined/);
      unmount();
    }
  });
});
