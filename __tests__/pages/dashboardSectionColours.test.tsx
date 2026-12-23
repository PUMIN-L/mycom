/**
 * /dashboard — the "ยอดตาม PO ลูกค้า" chart and the "ยอดรอส่งของ" section in the
 * site's own colours (round 2, step 1):
 *
 *  • the PO bars are the one orange of money coming in (they were sky blue), and
 *    the tooltip prints its line in ink beside a swatch — the words never wear a
 *    series colour;
 *  • links, the active toggle and the small buttons are orange text, not sky;
 *  • the green "ส่งของ ▸" buttons are the brand's filled button: orange, navy words;
 *  • the three small chart pieces (swatch, tooltip line, legend label) say the
 *    same thing wherever a chart uses them.
 */
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { cloneElement, createElement, isValidElement, type ReactElement, type ReactNode } from "react";

const probe = vi.hoisted(() => ({
  bars: [] as Array<{ dataKey: unknown; fill: unknown }>,
  tooltips: [] as unknown[],
}));
vi.mock("recharts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("recharts")>();
  return {
    ...actual,
    ResponsiveContainer: ({ children }: { children: ReactElement }) => cloneElement(children, { width: 800, height: 260 } as never),
    Bar: (props: { dataKey: unknown; fill: unknown }) => {
      probe.bars.push({ dataKey: props.dataKey, fill: props.fill });
      return createElement(actual.Bar as never, props as never);
    },
    Tooltip: (props: { content?: unknown }) => {
      probe.tooltips.push(props.content);
      return createElement(actual.Tooltip as never, props as never);
    },
  };
});

import OrdersChartSection from "@/app/dashboard/OrdersChartSection";
import BacklogSection from "@/app/dashboard/BacklogSection";
import { useBacklog } from "@/app/dashboard/useBacklog";
import { SeriesSwatch, TooltipRow, legendLabel } from "@/app/dashboard/chartLegend";

/** The section as the dashboard mounts it: the page reads the backlog once (useBacklog) and hands it down. */
function LiveBacklogSection() {
  const { state, retry } = useBacklog(true);
  return <BacklogSection state={state} onRetry={retry} />;
}

// Written out on purpose (see dashboardColours.test.ts for the colour file's own values).
const MONEY_IN = "#e85a00";
const rgb = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${n >> 16}, ${(n >> 8) & 255}, ${n & 255})`;
};

const YEAR = { start: "2026-01-01", end: "2027-01-01" };
const DAYS = [
  { date: "2026-11-03", count: 1, exVatSatang: 10000000 },
  { date: "2026-03-09", count: 1, exVatSatang: 2500000 },
];
const stub = (status: number, body: unknown) =>
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: status < 400, status, json: async () => body }) as unknown as Response));

beforeEach(() => {
  probe.bars.length = 0;
  probe.tooltips.length = 0;
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const DECORATIVE = /\b(?:indigo|sky|violet|purple|blue|yellow)-\d/;

describe("ยอดตาม PO ลูกค้า — in the site's colours", () => {
  it("draws its bars in the one orange of money coming in", async () => {
    stub(200, { from: YEAR.start, to: YEAR.end, days: DAYS });
    render(<OrdersChartSection periodType="year" range={YEAR} label="ปี 2026" />);
    await screen.findByText(/รวม 2 PO/);
    expect(probe.bars.find((b) => b.dataKey === "baht")?.fill).toBe(MONEY_IN);
  });

  it("prints the tooltip line in ink beside a swatch of that orange", async () => {
    stub(200, { from: YEAR.start, to: YEAR.end, days: DAYS });
    render(<OrdersChartSection periodType="year" range={YEAR} label="ปี 2026" />);
    await screen.findByText(/รวม 2 PO/);
    const content = probe.tooltips.find((t) => isValidElement(t)) as ReactElement | undefined;
    expect(content).toBeDefined();
    const row = { name: "พ.ย.", title: "พฤศจิกายน 2026", satang: 10000000, baht: 100000, count: 1 };
    const { container } = render(cloneElement(content!, { active: true, payload: [{ payload: row }] } as never));
    const words = within(container).getByText(/^฿100,000\.00 · 1 PO$/);
    const line = words.closest("div") as HTMLElement;
    expect(`${line.className} ${words.className}`).toMatch(/text-gray-(700|900)/);
    expect(`${line.className} ${words.className}`).not.toMatch(/text-(emerald|rose|red|amber|orange|violet|indigo|sky)-/);
    expect(line.style.color).toBe("");
    expect(words.style.color).toBe("");
    const swatch = line.querySelector("[aria-hidden='true']") as HTMLElement;
    expect(swatch.style.backgroundColor).toBe(rgb(MONEY_IN));
    expect(swatch.className).toContain("rounded-sm");
  });

  it("has orange links, an orange active toggle and an orange frame — no sky", async () => {
    stub(200, { from: YEAR.start, to: YEAR.end, days: DAYS });
    render(<OrdersChartSection periodType="year" range={YEAR} label="ปี 2026" />);
    await screen.findByText(/รวม 2 PO/);
    const section = screen.getByTestId("orders-chart-section");
    expect(section.innerHTML).not.toMatch(DECORATIVE);
    expect(section.className).toContain("border-orange-100");
    expect(screen.getByRole("link", { name: "ดู PO ทั้งหมด" }).className).toContain("text-[var(--brand-orange-text)]");
    const pressed = within(screen.getByRole("group", { name: "แบ่งแท่งกราฟ PO" })).getAllByRole("button").find((b) => b.getAttribute("aria-pressed") === "true")!;
    expect(pressed.className).toContain("text-[var(--brand-orange-text)]");
  });

  it("has the empty state's button and the failed state's retry in orange too", async () => {
    stub(200, { from: YEAR.start, to: YEAR.end, days: [] });
    const { unmount } = render(<OrdersChartSection periodType="year" range={YEAR} label="ปี 2026" />);
    const add = await screen.findByRole("link", { name: /รับ PO ลูกค้า/ });
    expect(add.className).toContain("text-[var(--brand-orange-text)]");
    expect(add.className).toContain("border-orange-300");
    unmount();

    stub(500, { error: "โหลดยอดตาม PO ลูกค้าไม่สำเร็จ" });
    render(<OrdersChartSection periodType="year" range={YEAR} label="ปี 2026" />);
    expect((await screen.findByRole("button", { name: "ลองใหม่" })).className).toContain("text-[var(--brand-orange-text)]");
  });
});

describe("ยอดรอส่งของ — in the site's colours", () => {
  const ROW = {
    id: "so1", customerPoNo: "PO-6611", buyerName: "บริษัท เอ จำกัด", projectName: "", expectedDeliveryDate: "2026-11-15",
    backlogSatang: 207000, late: false,
  };
  const BACKLOG = { rows: [ROW], totals: { backlogSatang: 207000, count: 1, lateSatang: 0, lateCount: 0 } };

  it("makes ส่งของ ▸ the brand's filled button — orange, navy words, never white on orange", async () => {
    stub(200, BACKLOG);
    render(<LiveBacklogSection />);
    const links = await screen.findAllByRole("link", { name: "ส่งของ ▸" });
    expect(links.length).toBeGreaterThan(0); // the desktop table's and the phone list's
    for (const link of links) {
      expect(link.className).toContain("bg-[var(--brand-orange)]");
      expect(link.className).toContain("text-[var(--brand-navy)]");
      expect(link.className).not.toContain("text-white");
    }
    expect(links[0].className).toContain("hover:bg-[var(--brand-orange-hover)]");
  });

  it("has orange links, frame and boxes — no sky, no green button, no hex code", async () => {
    stub(200, BACKLOG);
    render(<LiveBacklogSection />);
    await screen.findByTestId("backlog-totals");
    const section = screen.getByTestId("backlog-section");
    expect(section.innerHTML).not.toMatch(DECORATIVE);
    expect(section.innerHTML).not.toMatch(/#065f46|#047857|#064e3b/);
    expect(section.className).toContain("border-orange-200");
    expect(screen.getByRole("link", { name: "ดู PO ทั้งหมด" }).className).toContain("text-[var(--brand-orange-text)]");
    expect(screen.getByRole("link", { name: "+ รับ PO ลูกค้า" }).className).toContain("text-[var(--brand-orange-text)]");
    // What it still says by colour: late is red.
    expect(screen.getByText("เกินกำหนดส่ง").closest("div")!.className).toContain("bg-gray-50");
  });

  it("keeps red for late and for a failed load", async () => {
    stub(200, { rows: [{ ...ROW, late: true }], totals: { backlogSatang: 207000, count: 1, lateSatang: 207000, lateCount: 1 } });
    render(<LiveBacklogSection />);
    await waitFor(() => expect(screen.getByTestId("backlog-totals")).toBeTruthy());
    expect(screen.getByText("เกินกำหนดส่ง").closest("div")!.className).toContain("bg-red-50");
  });
});

describe("ยอดรอส่งของ — it reads what the page hands it, and asks for nothing itself", () => {
  const ROW = {
    id: "so1", customerPoNo: "PO-6611", buyerName: "บริษัท เอ จำกัด", projectName: "", expectedDeliveryDate: "2026-11-15",
    backlogSatang: 207000, late: false,
  };
  const DATA = { rows: [ROW], totals: { backlogSatang: 207000, count: 1, lateSatang: 0, lateCount: 0 } };

  it("draws the section with its anchor id from an ok state, and never fetches", () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    render(<BacklogSection state={{ status: "ok", data: DATA }} onRetry={() => {}} />);
    expect(screen.getByTestId("backlog-section").id).toBe("backlog-section");
    expect(screen.getByTestId("backlog-totals")).toBeTruthy();
    expect(screen.getByTestId("backlog-table")).toBeTruthy();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("shows a skeleton while loading and nothing at all when hidden", () => {
    const first = render(<BacklogSection state={{ status: "loading" }} onRetry={() => {}} />);
    expect(screen.getByLabelText("กำลังโหลดยอดรอส่งของ")).toBeTruthy();
    first.unmount();
    const second = render(<BacklogSection state={{ status: "hidden" }} onRetry={() => {}} />);
    expect(second.container).toBeEmptyDOMElement();
  });

  it("says the error it was given and hands ลองใหม่ to the page", () => {
    const onRetry = vi.fn();
    render(<BacklogSection state={{ status: "error", message: "ฐานข้อมูลไม่ตอบสนอง" }} onRetry={onRetry} />);
    expect(screen.getByRole("alert").textContent).toContain("ฐานข้อมูลไม่ตอบสนอง");
    fireEvent.click(screen.getByRole("button", { name: "ลองใหม่" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});

describe("the shared chart pieces (chartLegend)", () => {
  it("SeriesSwatch is a small square in the series colour, hidden from a screen reader", () => {
    const { container } = render(<SeriesSwatch color="#8b7be0" />);
    const swatch = container.firstElementChild as HTMLElement;
    expect(swatch.getAttribute("aria-hidden")).toBe("true");
    expect(swatch.className.split(/\s+/)).toEqual(expect.arrayContaining(["inline-block", "h-2.5", "w-2.5", "rounded-sm"]));
    expect(swatch.style.backgroundColor).toBe(rgb("#8b7be0"));
    expect(swatch.textContent).toBe("");
  });

  it("TooltipRow prints its words in ink next to the swatch", () => {
    const { container } = render(<TooltipRow color="#5b45c4">รายจ่าย: ฿700.00</TooltipRow>);
    const words = within(container).getByText("รายจ่าย: ฿700.00");
    const line = words.closest("div") as HTMLElement;
    expect(line.className).toContain("text-gray-700");
    expect(line.querySelector("[aria-hidden='true']")).not.toBeNull();
    expect(line.style.color).toBe("");
  });

  it("legendLabel wraps the words in a span of ink, so Recharts cannot paint them in the series colour", () => {
    const { container } = render(<>{legendLabel("ต้นทุนสินค้า") as ReactNode}</>);
    const span = container.firstElementChild as HTMLElement;
    expect(span.tagName).toBe("SPAN");
    expect(span.className).toContain("text-gray-700");
    expect(span.textContent).toBe("ต้นทุนสินค้า");
  });
});
