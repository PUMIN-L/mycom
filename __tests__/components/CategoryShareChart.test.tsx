/**
 * The dashboard's สัดส่วนตามหมวดหมู่ chart. It was a donut with a key under it;
 * it is now a list of horizontal bars (round 2, step 1) — no Recharts at all.
 * Each row has the name (it wraps, never cut), the share in bold with the amount
 * under it, and a bar under both whose width IS the share of the total, so the
 * bars add up to 100%. The numbers carry the meaning; the bars are decoration
 * (`aria-hidden`). Named categories are all the site's orange; the folded
 * "อื่นๆ" and "ไม่ระบุหมวด" rows keep their neutral grays.
 */
import fs from "fs";
import path from "path";
import { render, screen, within } from "@testing-library/react";
import { describe, it, expect } from "vitest";
import CategoryShareChart from "@/app/dashboard/CategoryShareChart";
import {
  categorySlices,
  MAX_NAMED_CATEGORIES,
  OTHER_COLOR,
  UNCATEGORISED_COLOR,
} from "@/app/dashboard/categorySlices";
import type { TopItem } from "@/app/dashboard/types";

// Written out on purpose: a test that imports the app's own constant could not
// notice it drifting (the colour file's value is pinned in dashboardColours.test.ts).
const MONEY_IN = "#e85a00";
/** What jsdom reports for a colour set in a style attribute. */
const rgb = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${n >> 16}, ${(n >> 8) & 255}, ${n & 255})`;
};

const item = (id: string, name: string, revenue: number): TopItem => ({ id, name, revenue, qty: 1, deals: 1, percentage: 0 });

describe("categorySlices", () => {
  it("names up to eight categories before folding, largest first, each in the one orange", () => {
    expect(MAX_NAMED_CATEGORIES).toBe(8);
    const slices = categorySlices([item("a", "A", 300), item("b", "B", 200), item("c", "C", 100)]);
    expect(slices.map((s) => s.name)).toEqual(["A", "B", "C"]);
    expect(slices.map((s) => s.color)).toEqual([MONEY_IN, MONEY_IN, MONEY_IN]);
    expect(slices.map((s) => s.percentage)).toEqual([50, 33.33, 16.67]);
  });

  it("folds categories past the eighth into one อื่นๆ slice, in its own gray", () => {
    const many = Array.from({ length: 11 }, (_, i) => item(`c${i}`, `หมวด ${i}`, 110 - i * 10));
    const slices = categorySlices(many);
    expect(slices).toHaveLength(9);
    expect(slices.slice(0, 8).map((s) => s.name)).toEqual(many.slice(0, 8).map((m) => m.name));
    expect(slices.slice(0, 8).map((s) => s.color)).toEqual(Array(8).fill(MONEY_IN));
    expect(slices[8]).toMatchObject({ key: "other-categories", name: "อื่นๆ (3 หมวด)", revenue: 30 + 20 + 10, color: OTHER_COLOR });
  });

  it("keeps ไม่ระบุหมวด as its own gray slice, last, whatever its size", () => {
    const slices = categorySlices([item("unknown", "ไม่ระบุหมวด", 500), item("p", "งานพิมพ์", 100)]);
    expect(slices.map((s) => [s.name, s.color])).toEqual([
      ["งานพิมพ์", MONEY_IN],
      ["ไม่ระบุหมวด", UNCATEGORISED_COLOR],
    ]);
    expect(slices[1].percentage).toBe(83.33);
  });

  it("merges every uncategorised row — no category, or a deleted one — into ONE gray slice", () => {
    // A deleted category keeps its id but comes back with the fallback name.
    const slices = categorySlices([
      item("p", "งานพิมพ์", 300),
      item("unknown", "ไม่ระบุหมวด", 100),
      item("7", "ไม่ระบุหมวด", 50),
      item("9", "ไม่ระบุหมวด", 50),
    ]);
    expect(slices.map((s) => [s.name, s.revenue, s.color])).toEqual([
      ["งานพิมพ์", 300, MONEY_IN],
      ["ไม่ระบุหมวด", 200, UNCATEGORISED_COLOR],
    ]);
    expect(slices[1].percentage).toBe(40);
  });

  it("gives every slice its own key, even for a category whose id is 'other' or 'uncategorised'", () => {
    const many = [item("other", "หมวด other", 1000), item("uncategorised", "หมวด u", 900)].concat(
      Array.from({ length: 9 }, (_, i) => item(`c${i}`, `หมวด ${i}`, 100 - i))
    );
    const keys = categorySlices([...many, item("unknown", "ไม่ระบุหมวด", 5)]).map((s) => s.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("leaves out categories with nothing sold", () => {
    expect(categorySlices([item("a", "A", 100), item("z", "Z", 0)]).map((s) => s.name)).toEqual(["A"]);
  });
});

describe("CategoryShareChart", () => {
  it("lists every category: name (tags stripped), share and amount", () => {
    render(
      <CategoryShareChart
        items={[item("p", "<p>งานพิมพ์</p>", 250000), item("unknown", "ไม่ระบุหมวด", 39750)]}
      />
    );
    const rows = within(screen.getByRole("list", { name: "สัดส่วนยอดขายตามหมวดหมู่" })).getAllByRole("listitem");
    expect(rows.map((r) => r.textContent)).toEqual(["งานพิมพ์86.28%฿250,000", "ไม่ระบุหมวด13.72%฿39,750"]);
  });

  it("draws bars, not a donut — no Recharts anywhere", () => {
    const { container } = render(<CategoryShareChart items={[item("a", "A", 600), item("b", "B", 400)]} />);
    expect(container.querySelector(".recharts-wrapper, .recharts-surface, .recharts-pie, svg")).toBeNull();
    const source = fs.readFileSync(path.resolve(__dirname, "../../app/dashboard/CategoryShareChart.tsx"), "utf8");
    expect(source).not.toMatch(/from\s+["']recharts["']/);
  });

  it("gives each row a bar as wide as its share of the total, so the bars add up to 100%", () => {
    render(<CategoryShareChart items={[item("p", "งานพิมพ์", 250000), item("unknown", "ไม่ระบุหมวด", 39750)]} />);
    const bars = screen.getAllByTestId("category-bar");
    expect(bars.map((b) => b.style.width)).toEqual(["86.28%", "13.72%"]);
    expect(bars.reduce((sum, b) => sum + parseFloat(b.style.width), 0)).toBeCloseTo(100, 5);
  });

  it("sits each bar in a gray track, rounded, and hides it from a screen reader — the numbers carry the meaning", () => {
    render(<CategoryShareChart items={[item("a", "A", 1), item("b", "B", 3)]} />);
    for (const bar of screen.getAllByTestId("category-bar")) {
      expect(bar.getAttribute("aria-hidden")).toBe("true");
      expect(bar.className).toContain("rounded-full");
      const track = bar.parentElement as HTMLElement;
      for (const token of ["h-2", "rounded-full", "bg-gray-100"]) expect(track.className.split(/\s+/)).toContain(token);
    }
  });

  it("paints the named categories in the one orange and the two neutral rows in their grays", () => {
    const many = Array.from({ length: 10 }, (_, i) => item(`c${i}`, `หมวด ${i}`, 1000 - i * 10)).concat(item("unknown", "ไม่ระบุหมวด", 500));
    render(<CategoryShareChart items={many} />);
    const colours = screen.getAllByTestId("category-bar").map((b) => b.style.backgroundColor);
    expect(colours).toEqual([...Array(8).fill(rgb(MONEY_IN)), rgb(OTHER_COLOR), rgb(UNCATEGORISED_COLOR)]);
    // A named row's bar and an uncategorised one do not share a colour.
    expect(new Set(colours).size).toBe(3);
  });

  it("folds past the eighth category into one อื่นๆ row, and merges the uncategorised into one", () => {
    const items = Array.from({ length: 11 }, (_, i) => item(`c${i}`, `หมวด ${i}`, 110 - i * 10)).concat(
      item("unknown", "ไม่ระบุหมวด", 20),
      item("7", "ไม่ระบุหมวด", 10)
    );
    render(<CategoryShareChart items={items} />);
    const rows = within(screen.getByRole("list", { name: "สัดส่วนยอดขายตามหมวดหมู่" })).getAllByRole("listitem");
    expect(rows).toHaveLength(10);
    expect(rows[8].textContent).toContain("อื่นๆ (3 หมวด)");
    expect(rows[9].textContent).toContain("ไม่ระบุหมวด");
  });

  it("wraps a long name instead of cutting it off", () => {
    const long = "เครื่องชั่งน้ำหนักดิจิตอลความละเอียดสูงสำหรับห้องปฏิบัติการวิเคราะห์ทางเคมี";
    render(<CategoryShareChart items={[item("a", long, 100), item("b", "อื่น", 50)]} />);
    const name = screen.getByText(long);
    expect(name.className).toContain("break-words");
    expect(name.className).not.toContain("truncate");
  });

  it("says ยอดรวม and the total on the top line", () => {
    render(<CategoryShareChart items={[item("a", "A", 1000), item("b", "B", 234)]} />);
    expect(screen.getByText("ยอดรวม").nextElementSibling?.textContent).toBe("฿1,234");
  });

  it("says there is no data when nothing was sold", () => {
    render(<CategoryShareChart items={[item("a", "A", 0)]} />);
    expect(screen.getByText("ยังไม่มีข้อมูล")).toBeTruthy();
    expect(screen.queryByTestId("category-bar")).toBeNull();
  });
});
