// @vitest-environment node
/**
 * /dashboard speaks in the site's one set of colours (round 2, step 1).
 *
 * What this pins, by reading the source of every file in app/dashboard:
 *  - no decorative Tailwind hue is left: indigo, sky, violet, purple, blue and
 *    yellow are gone (the meaning colours — green, red, amber — are not scanned);
 *  - none of the old hex codes is left (the old chart greens / ambers / roses,
 *    the indigo marker, the green main buttons, the gold of the old title);
 *  - the four chart colours live in ONE file, chartColours.ts, and are the files'
 *    only way to name them — the charts import them.
 */
import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";

const dir = path.resolve(__dirname, "../../app/dashboard");
const files = fs.readdirSync(dir).filter((name) => /\.tsx?$/.test(name));
const read = (name: string) => fs.readFileSync(path.join(dir, name), "utf8");

/** A Tailwind class of a decorative hue, with its shade: `text-indigo-600`, `hover:bg-sky-50/40`. */
const DECORATIVE_HUE = /\b(?:indigo|sky|violet|purple|blue|yellow)-(?:50|100|200|300|400|500|600|700|800|900|950)\b/g;

const OLD_HEX = ["#10b981", "#f59e0b", "#f43f5e", "#0284c7", "#4f46e5", "#065f46", "#047857", "#064e3b", "#87704d", "#f9f7f4"];

describe("the scanner reads what it is meant to", () => {
  it("finds the dashboard's files, the colour file and the files that must import it", () => {
    expect(files).toEqual(
      expect.arrayContaining(["page.tsx", "SalesTable.tsx", "ViewRecordModal.tsx", "OrdersChartSection.tsx", "BacklogSection.tsx", "CategoryShareChart.tsx", "categorySlices.ts", "chartColours.ts"])
    );
    for (const name of ["page.tsx", "OrdersChartSection.tsx", "categorySlices.ts"]) {
      expect(read(name), name).toMatch(/import\s*\{[^}]*MONEY_IN_COLOR[^}]*\}\s*from\s*"\.\/chartColours"/);
    }
  });

  it("the hue pattern catches a decorative class (also behind a prefix and with a slash) and lets the brand ones be", () => {
    const sample = 'className="hover:bg-indigo-50/30 text-sky-700 border-violet-100 bg-orange-50 text-[var(--brand-orange-text)] bg-red-600 text-amber-700"';
    expect(sample.match(DECORATIVE_HUE)).toEqual(["indigo-50", "sky-700", "violet-100"]);
  });
});

describe("no decorative hue under app/dashboard", () => {
  it("has no indigo, sky, violet, purple, blue or yellow class", () => {
    const offenders = files.flatMap((name) => (read(name).match(DECORATIVE_HUE) ?? []).map((hit) => `${name}: ${hit}`));
    expect(offenders).toEqual([]);
  });

  it("has none of the old hex codes", () => {
    const offenders = files.flatMap((name) => {
      const source = read(name).toLowerCase();
      return OLD_HEX.filter((hex) => source.includes(hex)).map((hex) => `${name}: ${hex}`);
    });
    expect(offenders).toEqual([]);
  });
});

describe("chartColours.ts", () => {
  it("exports exactly the four chart colours", async () => {
    const chartColours = await import("@/app/dashboard/chartColours");
    expect({ ...chartColours }).toEqual({
      MONEY_IN_COLOR: "#e85a00",
      COST_COLOR: "#8b7be0",
      EXPENSE_COLOR: "#5b45c4",
      CURRENT_MARK_COLOR: "#b84700",
    });
  });

  it("is the only dashboard file that spells a chart colour out as a hex code", async () => {
    const chartColours = await import("@/app/dashboard/chartColours");
    const hexes = Object.values(chartColours).map((hex) => hex.toLowerCase());
    const offenders = files
      .filter((name) => name !== "chartColours.ts")
      .flatMap((name) => hexes.filter((hex) => read(name).toLowerCase().includes(hex)).map((hex) => `${name}: ${hex}`));
    expect(offenders).toEqual([]);
  });
});
