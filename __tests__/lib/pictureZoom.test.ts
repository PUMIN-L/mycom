// @vitest-environment node
/**
 * The maths behind the full-screen picture viewer (lib/pictureZoom.ts).
 *
 * Everything is in CSS pixels. `x`, `y` are how far the picture's CENTRE is from
 * the stage's centre; zoom is relative to "fit" (1 = the whole picture on the
 * stage). The numbers below are worked by hand from the sizes in each test.
 */
import { describe, it, expect } from "vitest";
import { fitSize, maxZoom, clampView, zoomAt, type View } from "@/app/lib/pictureZoom";

const A4 = { w: 595, h: 842 };
const DESKTOP = { w: 1920, h: 1080 };
const PHONE = { w: 390, h: 844 };
const BIG = { w: 4000, h: 3000 };

describe("fitSize", () => {
  it("fits an A4 page on a 1920x1080 screen by its height, enlarged a little", () => {
    const f = fitSize(A4, DESKTOP);
    expect(f.scale).toBeCloseTo(1080 / 842, 6);
    expect(f.h).toBeCloseTo(1080, 6);
    expect(f.w).toBeCloseTo(763.2, 1);
  });

  it("fits an A4 page on a 390x844 phone by its width", () => {
    const f = fitSize(A4, PHONE);
    expect(f.scale).toBeCloseTo(390 / 595, 6);
    expect(f.w).toBeCloseTo(390, 6);
    expect(f.h).toBeCloseTo(551.9, 1);
  });

  it("shrinks a 4000x3000 photo to the screen", () => {
    const f = fitSize(BIG, DESKTOP);
    expect(f.scale).toBeCloseTo(0.36, 6);
    expect(f.w).toBeCloseTo(1440, 6);
    expect(f.h).toBeCloseTo(1080, 6);
  });

  it("enlarges a tiny picture at most 2x", () => {
    const f = fitSize({ w: 100, h: 50 }, DESKTOP);
    expect(f.scale).toBe(2);
    expect(f.w).toBe(200);
    expect(f.h).toBe(100);
  });

  it("answers a safe size for zero or NaN sizes, picture or stage", () => {
    const safe = { w: 0, h: 0, scale: 1 };
    expect(fitSize({ w: 0, h: 100 }, DESKTOP)).toEqual(safe);
    expect(fitSize({ w: 100, h: 0 }, DESKTOP)).toEqual(safe);
    expect(fitSize({ w: NaN, h: 100 }, DESKTOP)).toEqual(safe);
    expect(fitSize({ w: 100, h: 100 }, { w: 0, h: 500 })).toEqual(safe);
    expect(fitSize({ w: 100, h: 100 }, { w: 500, h: NaN })).toEqual(safe);
    expect(fitSize({ w: -5, h: 100 }, DESKTOP)).toEqual(safe);
  });
});

describe("maxZoom", () => {
  it("is 4 when that already reaches twice the picture's own pixels", () => {
    expect(maxZoom(1.2827)).toBe(4);
    expect(maxZoom(0.655)).toBe(4);
    expect(maxZoom(2)).toBe(4);
  });

  it("is larger for a picture shown far smaller than its pixels, so it can reach 2x", () => {
    expect(maxZoom(0.36)).toBeCloseTo(2 / 0.36, 6); // 5.56
    expect(maxZoom(0.1)).toBeCloseTo(20, 6);
  });

  it("is 4 for a nonsense scale", () => {
    expect(maxZoom(0)).toBe(4);
    expect(maxZoom(NaN)).toBe(4);
    expect(maxZoom(-1)).toBe(4);
  });
});

describe("clampView", () => {
  const fitted = fitSize(A4, DESKTOP); // 763.2 x 1080

  it("keeps zoom within 1 .. maxZoom", () => {
    expect(clampView({ zoom: 0.2, x: 0, y: 0 }, fitted, DESKTOP).zoom).toBe(1);
    expect(clampView({ zoom: 99, x: 0, y: 0 }, fitted, DESKTOP).zoom).toBe(4);
    expect(clampView({ zoom: 2.5, x: 0, y: 0 }, fitted, DESKTOP).zoom).toBe(2.5);
  });

  it("centres a picture that fits: at zoom 1 nothing can be moved", () => {
    expect(clampView({ zoom: 1, x: 50, y: 30 }, fitted, DESKTOP)).toEqual({ zoom: 1, x: 0, y: 0 });
  });

  it("centres a side that still fits when zoomed, and limits the other", () => {
    // zoom 2: 1526 x 2160 on 1920 x 1080 — the width fits, the height does not.
    const limit = (2 * fitted.h - DESKTOP.h) / 2; // 540
    const v = clampView({ zoom: 2, x: 400, y: 1000 }, fitted, DESKTOP);
    expect(v.x).toBe(0);
    expect(v.y).toBeCloseTo(limit, 6);
    expect(clampView({ zoom: 2, x: 0, y: -1000 }, fitted, DESKTOP).y).toBeCloseTo(-limit, 6);
  });

  it("stops a 4000x3000 photo at its edges", () => {
    const f = fitSize(BIG, DESKTOP); // 1440 x 1080
    // zoom 2: 2880 x 2160
    const v = clampView({ zoom: 2, x: 9999, y: -9999 }, f, DESKTOP);
    expect(v.x).toBeCloseTo((2 * f.w - DESKTOP.w) / 2, 6); // 480
    expect(v.y).toBeCloseTo(-(2 * f.h - DESKTOP.h) / 2, 6); // -540
    // inside the limits it is left alone
    expect(clampView({ zoom: 2, x: 100, y: -200 }, f, DESKTOP)).toEqual({ zoom: 2, x: 100, y: -200 });
  });

  it("works on a phone", () => {
    const f = fitSize(A4, PHONE); // 390 x 551.9
    const v = clampView({ zoom: 3, x: 5000, y: 5000 }, f, PHONE); // 1170 x 1655.7
    expect(v.x).toBeCloseTo((3 * f.w - PHONE.w) / 2, 6); // 390
    expect(v.y).toBeCloseTo((3 * f.h - PHONE.h) / 2, 4); // 405.8
  });

  it("answers the centred fit for a picture of no size, and ignores NaN positions", () => {
    expect(clampView({ zoom: 3, x: 40, y: 40 }, { w: 0, h: 0, scale: 1 }, DESKTOP)).toEqual({ zoom: 1, x: 0, y: 0 });
    const v = clampView({ zoom: 2, x: NaN, y: Infinity }, fitSize(BIG, DESKTOP), DESKTOP);
    expect(Number.isFinite(v.x)).toBe(true);
    expect(Number.isFinite(v.y)).toBe(true);
  });
});

describe("zoomAt", () => {
  const f = fitSize(A4, DESKTOP);
  const start: View = { zoom: 2, x: 0, y: 200 };

  /** The spot of the picture under `p`, in fit-sized units from the picture's centre. */
  const spotUnder = (v: View, p: { x: number; y: number }) => ({
    x: (p.x - v.x) / v.zoom,
    y: (p.y - v.y) / v.zoom,
  });

  it("keeps the spot under the point where it was", () => {
    const p = { x: 300, y: -100 };
    const next = zoomAt(start, 3, p, f, DESKTOP);
    expect(next.zoom).toBe(3);
    const before = spotUnder(start, p);
    const after = spotUnder(next, p);
    expect(after.x).toBeCloseTo(before.x, 6);
    expect(after.y).toBeCloseTo(before.y, 6);
    // worked by hand: y' = -100 - (-100 - 200) * 3 / 2 = 350
    expect(next.y).toBeCloseTo(350, 6);
  });

  it("zooming out to 1 puts the picture back in the centre, wherever the point was", () => {
    expect(zoomAt({ zoom: 3, x: 150, y: 300 }, 1, { x: 400, y: 200 }, f, DESKTOP)).toEqual({ zoom: 1, x: 0, y: 0 });
  });

  it("stops at the limits of zoom", () => {
    expect(zoomAt(start, 100, { x: 0, y: 0 }, f, DESKTOP).zoom).toBe(4);
    expect(zoomAt(start, 0.1, { x: 0, y: 0 }, f, DESKTOP).zoom).toBe(1);
  });

  it("clamps the position it computes", () => {
    // A point far to the lower right of the centre, zoomed in from fit: the
    // picture would slide past its own edge; it stops at the edge instead.
    const big = fitSize(BIG, DESKTOP);
    const next = zoomAt({ zoom: 1, x: 0, y: 0 }, 2, { x: -900, y: -500 }, big, DESKTOP);
    expect(next.x).toBeLessThanOrEqual((2 * big.w - DESKTOP.w) / 2 + 1e-9);
    expect(next.x).toBeGreaterThanOrEqual(-(2 * big.w - DESKTOP.w) / 2 - 1e-9);
    expect(next.y).toBeLessThanOrEqual((2 * big.h - DESKTOP.h) / 2 + 1e-9);
  });

  it("changes nothing for a picture of no size", () => {
    expect(zoomAt({ zoom: 1, x: 0, y: 0 }, 2, { x: 10, y: 10 }, { w: 0, h: 0, scale: 1 }, DESKTOP)).toEqual({
      zoom: 1,
      x: 0,
      y: 0,
    });
  });
});
