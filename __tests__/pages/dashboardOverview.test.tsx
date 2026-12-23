/**
 * The sales dashboard's header and overview, through the real page:
 *
 *  • the badge names the period on screen (it said ประจำปี for a month too);
 *  • period names are in the Christian year; ◀ ▶ step the period, the "now" button jumps
 *    back, and neither goes past the current period or the oldest year;
 *  • the overview cards sit in two full rows, say what each change is
 *    measured against, colour a COST going up red, and move rates in points;
 *  • a slow response for an earlier period never overwrites a newer one;
 *  • list rows are buttons (no "(คลิก…)" notes) and the team rows answer Enter;
 *  • the sales chart marks today's month;
 *  • round 2, step 1: the site's own colours (money in orange, cost and expense
 *    in two violets, the words of a chart in ink, never in a series colour),
 *    Thai names in place of English ones, and the note under the charts as a
 *    short list that is always on screen;
 *  • round 2, step 2: the page is three tabs (the lists are in อันดับ, the table
 *    in รายการขาย), the money chart is ONE chart with a two-view switch, and the
 *    cards are four big and five small. The layout itself is pinned in
 *    dashboardLayout.test.tsx.
 */
import { render, screen, fireEvent, waitFor, within, act } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cloneElement, createElement, type ReactElement, type ReactNode } from "react";
import { periodLabel } from "@/app/lib/dashboardPeriod";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/dashboard",
  useSearchParams: () => new URLSearchParams(),
}));
// What each chart is told to draw — every bar's data key and every tooltip's renderer.
const chartProbe = vi.hoisted(() => ({
  bars: [] as Array<{ dataKey: unknown; name: unknown; fill: unknown }>,
  tooltips: [] as Array<(props: unknown) => ReactNode>,
}));
// A fixed-size chart, so the axes (and today's marker) render in jsdom.
vi.mock("recharts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("recharts")>();
  return {
    ...actual,
    ResponsiveContainer: ({ children }: { children: ReactElement }) => cloneElement(children, { width: 800, height: 280 } as never),
    // Recorded, then drawn exactly as before.
    Bar: (props: { dataKey: unknown; name: unknown; fill: unknown }) => {
      chartProbe.bars.push({ dataKey: props.dataKey, name: props.name, fill: props.fill });
      return createElement(actual.Bar as never, props as never);
    },
    Tooltip: (props: { content?: (p: unknown) => ReactNode }) => {
      if (props.content) chartProbe.tooltips.push(props.content);
      return createElement(actual.Tooltip as never, props as never);
    },
  };
});

import DashboardPage from "@/app/dashboard/page";

const NOW = { year: 2026, month: 9 }; // 19 Oct 2026, Bangkok
const BACKLOG = { rows: [], totals: { backlogSatang: 207000, count: 2, lateSatang: 0, lateCount: 0 } };

const overviewOf = (revenue: number) => ({
  currentPeriod: { revenue, cost: 60000, profit: 30000, deals: 3, newCustomers: 2, quotations: 6 },
  previousPeriod: { revenue: revenue / 1.5, cost: 40000, profit: 15000, deals: 2, newCustomers: 4, quotations: 5 },
  expiringWarranties: 0,
});

function dashboardBody(type: string, value: string, revenue = 150000) {
  const monthly = type === "year"
    ? Array.from({ length: 12 }, (_, i) => ({ period: `${value}-${String(i + 1).padStart(2, "0")}`, revenue: 1000, received: 400, deals: 1, cost: 300, expense: 700, profit: 0, margin: 0 }))
    : [];
  return {
    overview: { ...overviewOf(revenue), periodLabel: periodLabel(type as "year", value, NOW) },
    revenueMonthly: monthly,
    revenueQuarterly: [],
    revenueByCategory: [],
    topProducts: [{ id: "p1", name: "เครื่องชั่ง A", revenue: 90000, qty: 3, deals: 2, percentage: 60 }],
    topCustomers: [{ id: "c1", name: "บริษัท ลูกค้า", revenue: 90000, qty: 0, deals: 2, percentage: 60 }],
    salespersonLeaderboard: [{ id: "s1", name: "สมชาย", revenue: 150000, deals: 3, percentage: 100, avgDealSize: 50000 }],
    insights: [],
  };
}

/** Requests the page made to the dashboard API, as [type, value]. */
let dashboardCalls: Array<[string, string]> = [];
/** When set, a dashboard request waits for the test to release it. */
let gate: ((type: string, value: string) => Promise<void>) | null = null;

beforeEach(() => {
  // The page only ever renders at /dashboard, and reads its address only there.
  window.history.replaceState(null, "", "/dashboard");
  // jsdom has no scrollIntoView; the page scrolls to the sales table.
  Element.prototype.scrollIntoView = vi.fn();
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-19T05:00:00Z"));
  dashboardCalls = [];
  gate = null;
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input), "http://localhost");
    if (url.pathname === "/api/admin/dashboard") {
      const type = url.searchParams.get("periodType") ?? "";
      const value = url.searchParams.get("periodValue") ?? "";
      dashboardCalls.push([type, value]);
      if (gate) await gate(type, value);
      const revenue = value === "2025" ? 120000 : 150000;
      return { ok: true, status: 200, json: async () => dashboardBody(type, value, revenue) };
    }
    if (url.pathname === "/api/accounting/sales-orders/backlog") return { ok: true, status: 200, json: async () => BACKLOG };
    return { ok: true, status: 200, json: async () => [] };
  }));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const badge = () => screen.getByText(/^ภาพรวม(ปี|เดือน|ไตรมาส)/);
const lastCall = () => dashboardCalls[dashboardCalls.length - 1];
const overview = () => within(document.querySelector("[data-overview-cards]") as HTMLElement);
const card = (label: string) => overview().getByText(label).closest("button, div.rounded-2xl") as HTMLElement;
/** ◀ ▶ of the full controls (the phone's compact line has a second pair with the same names). */
const stepButton = (name: "ช่วงก่อนหน้า" | "ช่วงถัดไป") =>
  screen.getAllByRole("button", { name }).find((b) => !b.hasAttribute("data-compact-step")) as HTMLElement;
/** The page's tabs: the lists are in อันดับ, the table in รายการขาย — the other panels are hidden. */
const openTab = (name: string | RegExp) => fireEvent.click(screen.getByRole("tab", { name }));

// The chart colours, written out here on purpose: a test that imports the app's
// own constants could not notice one of them drifting.
const MONEY_IN = "#e85a00";
const COST = "#8b7be0";
const EXPENSE = "#5b45c4";
const CURRENT_MARK = "#b84700";
/** What jsdom reports for a colour set in a style attribute. */
const rgb = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${n >> 16}, ${(n >> 8) & 255}, ${n & 255})`;
};

async function renderLoaded() {
  render(<DashboardPage />);
  await waitFor(() => expect(document.querySelector("[data-overview-cards]")).toBeTruthy());
  expect(overview().getByText("ยอดขาย ปี 2026")).toBeTruthy();
}

describe("dashboard — the period", () => {
  it("names the period on screen, in the Christian year, in the badge and the year picker", async () => {
    await renderLoaded();
    expect(badge().textContent).toBe("ภาพรวมปี 2026");
    expect(screen.getByRole("button", { name: "ปี 2026" })).toBeTruthy();
    expect(screen.queryByText("ภาพรวมธุรกิจประจำปี")).toBeNull();
  });

  it("offers the last five years in the year picker, every one in the Christian year", async () => {
    await renderLoaded();
    fireEvent.click(screen.getByRole("button", { name: "ปี 2026" }));
    for (const year of [2022, 2023, 2024, 2025]) expect(screen.getByRole("button", { name: `ปี ${year}` })).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "ปี 2026" }).length).toBeGreaterThan(1);
    expect(document.body.textContent).not.toMatch(/ปี 25[6-9]\d/);
  });

  it("steps back a year with ◀, forward with ▶, and jumps back with ปีนี้ — never past now", async () => {
    await renderLoaded();
    const back = stepButton("ช่วงก่อนหน้า");
    const forward = stepButton("ช่วงถัดไป");
    const now = screen.getByRole("button", { name: "ปีนี้" });
    expect(forward).toBeDisabled();
    expect(now).toBeDisabled();

    fireEvent.click(back);
    await waitFor(() => expect(lastCall()).toEqual(["year", "2025"]));
    expect(badge().textContent).toBe("ภาพรวมปี 2025");
    expect(forward).not.toBeDisabled();
    expect(now).not.toBeDisabled();

    fireEvent.click(now);
    await waitFor(() => expect(lastCall()).toEqual(["year", "2026"]));
    expect(forward).toBeDisabled();
  });

  it("offers the new year in its picker when the page was left open over New Year", async () => {
    vi.setSystemTime(new Date("2026-12-31T16:58:00Z")); // 23:58 on 31 Dec in Bangkok
    await renderLoaded();
    vi.setSystemTime(new Date("2026-12-31T17:05:00Z")); // 00:05 on 1 Jan 2027
    fireEvent.click(stepButton("ช่วงก่อนหน้า")); // any re-render
    await waitFor(() => expect(lastCall()).toEqual(["year", "2025"]));
    fireEvent.click(screen.getByRole("button", { name: "ปีนี้" }));
    await waitFor(() => expect(lastCall()).toEqual(["year", "2027"]));
    expect(screen.getByRole("button", { name: "ปี 2027" })).toBeTruthy();
  });

  it("keeps the period on screen when the type already shown is picked again", async () => {
    await renderLoaded();
    fireEvent.click(stepButton("ช่วงก่อนหน้า"));
    await waitFor(() => expect(lastCall()).toEqual(["year", "2025"]));
    const calls = dashboardCalls.length;
    fireEvent.click(screen.getByRole("button", { name: "รายปี" }));
    const options = screen.getAllByRole("button", { name: "รายปี" });
    fireEvent.click(options[options.length - 1]);
    expect(badge().textContent).toBe("ภาพรวมปี 2025");
    expect(dashboardCalls.length).toBe(calls);
  });

  it("does not step back past the oldest year the pickers offer", async () => {
    await renderLoaded();
    const back = stepButton("ช่วงก่อนหน้า");
    for (let i = 0; i < 4; i++) fireEvent.click(back);
    await waitFor(() => expect(lastCall()).toEqual(["year", "2022"]));
    expect(back).toBeDisabled();
  });

  it("switches to months: the current month, named in the Christian year, stepping month by month", async () => {
    await renderLoaded();
    fireEvent.click(screen.getByRole("button", { name: "รายปี" }));
    // The period-type panel portals to <body>, after the chart toggle of the same name.
    const options = screen.getAllByRole("button", { name: "รายเดือน" });
    fireEvent.click(options[options.length - 1]);
    await waitFor(() => expect(lastCall()).toEqual(["month", "2026-10"]));
    expect(badge().textContent).toBe("ภาพรวมเดือน ต.ค. 2026");
    fireEvent.click(stepButton("ช่วงก่อนหน้า"));
    await waitFor(() => expect(lastCall()).toEqual(["month", "2026-09"]));
    expect(badge().textContent).toBe("ภาพรวมเดือน ก.ย. 2026");
    await waitFor(() => expect(screen.getAllByText("จากเดือนก่อน").length).toBeGreaterThan(0));
  });

  it("keeps the newest period's figures when an older request answers last", async () => {
    let releaseFirst!: () => void;
    let first = true;
    gate = (_type, value) =>
      first && value === "2026" ? ((first = false), new Promise<void>((r) => { releaseFirst = r; })) : Promise.resolve();
    render(<DashboardPage />);
    await waitFor(() => expect(dashboardCalls).toEqual([["year", "2026"]]));

    fireEvent.click(stepButton("ช่วงก่อนหน้า"));
    await waitFor(() => expect(overview().getByText("ยอดขาย ปี 2025")).toBeTruthy());

    await act(async () => { releaseFirst(); });
    // The 2026 answer arrived late; the 2025 figures stay.
    expect(overview().getByText("ยอดขาย ปี 2025")).toBeTruthy();
    expect(overview().queryByText("ยอดขาย ปี 2026")).toBeNull();
    expect(overview().getByText("฿120,000")).toBeTruthy();
  });
});

describe("dashboard — while loading and on failure", () => {
  it("titles the chart with the period picked, even while it loads", async () => {
    await renderLoaded();
    gate = () => new Promise<void>(() => {}); // the next period never answers
    fireEvent.click(stepButton("ช่วงก่อนหน้า"));
    expect(await screen.findByRole("heading", { name: "ยอดขายและต้นทุน ปี 2025" })).toBeTruthy();
  });

  it("shows no figures — not the previous period's — when a period fails to load", async () => {
    await renderLoaded();
    vi.mocked(fetch).mockImplementation(async () => ({ ok: false, status: 500, json: async () => ({}) }) as Response);
    fireEvent.click(stepButton("ช่วงก่อนหน้า"));
    expect(within(await screen.findByTestId("dashboard-load-error")).getByText("โหลดข้อมูล Dashboard ไม่สำเร็จ")).toBeTruthy();
    expect(document.querySelector("[data-overview-cards]")).toBeNull();
    expect(screen.queryByText("฿150,000")).toBeNull();
  });

  // Item 3: a failure is said on the page until it is fixed — never "ยังไม่มีข้อมูล".
  it("says the period did not load — not that it had no sales — and loads it again on ลองใหม่", async () => {
    const working = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (input, init) =>
      new URL(String(input), "http://localhost").pathname === "/api/admin/dashboard"
        ? ({ ok: false, status: 503, json: async () => ({ error: "ฐานข้อมูลไม่ตอบสนอง" }) } as Response)
        : working(input, init)
    );
    render(<DashboardPage />);
    const box = await screen.findByTestId("dashboard-load-error");
    expect(box.getAttribute("role")).toBe("alert");
    expect(within(box).getByText("ฐานข้อมูลไม่ตอบสนอง")).toBeTruthy();
    expect(within(box).getByText(/ยังไม่ได้โหลด — ไม่ได้แปลว่าไม่มียอดขาย/)).toBeTruthy();
    // Every list says it did not load; none says there is nothing.
    expect(screen.getAllByText("โหลดไม่สำเร็จ").length).toBeGreaterThanOrEqual(5);
    expect(screen.queryByText("ยังไม่มีข้อมูล")).toBeNull();
    // The permanent note under the charts stays.
    expect(screen.getByText(/ตัวเลขสองมุมมองจึงไม่เท่ากันเป็นปกติ/)).toBeTruthy();

    vi.mocked(fetch).mockImplementation(working);
    fireEvent.click(within(box).getByRole("button", { name: "ลองใหม่" }));
    await waitFor(() => expect(document.querySelector("[data-overview-cards]")).toBeTruthy());
    expect(screen.queryByTestId("dashboard-load-error")).toBeNull();
    expect(screen.queryByText("โหลดไม่สำเร็จ")).toBeNull();
  });

  it("says a session that ran out, in the box", async () => {
    vi.mocked(fetch).mockImplementation(async () => ({ ok: false, status: 401, json: async () => ({}) }) as Response);
    render(<DashboardPage />);
    expect(within(await screen.findByTestId("dashboard-load-error")).getByText(/เซสชัน/)).toBeTruthy();
  });

  it("says the sales list did not load — with ลองใหม่ — and will not export an empty file from it", async () => {
    const working = vi.mocked(fetch).getMockImplementation()!;
    let salesFail = true;
    vi.mocked(fetch).mockImplementation(async (input, init) =>
      new URL(String(input), "http://localhost").pathname === "/api/admin/sales" && salesFail
        ? ({ ok: false, status: 500, json: async () => ({}) } as Response)
        : working(input, init)
    );
    await renderLoaded();
    openTab(/^รายการขาย/); // the table is in its own tab
    const box = await screen.findByTestId("sales-load-error");
    expect(within(box).getByText("โหลดรายการขายไม่สำเร็จ")).toBeTruthy();
    expect(screen.queryByText(/ยังไม่มีรายการขาย/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Excel" }));
    expect(await screen.findByText("โหลดรายการขายไม่สำเร็จ — กดลองใหม่ที่ตารางก่อนส่งออก")).toBeTruthy();

    salesFail = false;
    fireEvent.click(within(box).getByRole("button", { name: "ลองใหม่" }));
    await waitFor(() => expect(screen.queryByTestId("sales-load-error")).toBeNull());
    expect(await screen.findByText(/ยังไม่มีรายการขาย/)).toBeTruthy();
  });
});

describe("dashboard — the overview cards", () => {
  it("sits in two rows: four big cards (the backlog is the fourth), five small ones", async () => {
    await renderLoaded();
    await waitFor(() => expect(document.querySelector("[data-backlog-loading]")).toBeNull());
    const rows = Array.from(document.querySelector("[data-overview-cards]")!.children);
    expect(rows.map((r) => r.children.length)).toEqual([4, 5]);
    expect(rows.map((r) => r.getAttribute("data-testid"))).toEqual(["big-cards", "small-cards"]);
  });

  it("says what each change is measured against, in one ink, without a hover lift", async () => {
    await renderLoaded();
    const sales = card("ยอดขาย ปี 2026");
    expect(within(sales).getByText("฿150,000").className).toContain("text-gray-900");
    expect(within(sales).getByText("↑50%").className).toContain("text-emerald-600");
    expect(within(sales).getByText("จากปีก่อน")).toBeTruthy();
    expect(sales.className).not.toContain("hover:-translate-y-1");
  });

  it("colours a cost going UP red", async () => {
    await renderLoaded();
    expect(within(card("ต้นทุนและรายจ่ายรวม")).getByText("↑50%").className).toContain("text-red-500");
    expect(within(card("ลูกค้าใหม่")).getByText("↓50%").className).toContain("text-red-500");
  });

  it("moves the margin and the conversion rate in points", async () => {
    await renderLoaded();
    // margin 30,000/150,000 = 20% vs 15,000/100,000 = 15%; conversion 3/6 = 50% vs 2/5 = 40%
    expect(within(card("อัตรากำไร")).getByText("20%")).toBeTruthy();
    expect(within(card("อัตรากำไร")).getByText("↑5 จุด")).toBeTruthy();
    expect(within(card("อัตราปิดการขาย")).getByText("↑10 จุด")).toBeTruthy();
  });

  it("names the conversion rate in Thai and says, in a small gray line, what it is worked out from", async () => {
    await renderLoaded();
    const rate = card("อัตราปิดการขาย");
    expect(within(rate).getByText("50%")).toBeTruthy();
    const hint = within(rate).getByText("ดีล ÷ ใบเสนอราคา");
    expect(hint.className).toMatch(/text-gray-/);
    expect(hint.className).toContain("text-xs");
    // Only that card carries a hint.
    expect(within(card("อัตรากำไร")).queryByText(/÷/)).toBeNull();
    expect(within(card("จำนวนดีล")).queryByText(/÷/)).toBeNull();
  });
});

describe("dashboard — lists and chart", () => {
  it("has no (คลิก…) notes; the top-10 rows are buttons", async () => {
    await renderLoaded();
    openTab("อันดับ");
    expect(document.body.textContent).not.toMatch(/\(คลิก/);
    expect(screen.getByRole("button", { name: /เครื่องชั่ง A/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /บริษัท ลูกค้า/ })).toBeTruthy();
  });

  it("opens a salesperson's sales from the keyboard", async () => {
    await renderLoaded();
    openTab("อันดับ");
    const row = screen.getByRole("row", { name: "ดูประวัติการขายของ สมชาย" });
    expect(row.tabIndex).toBe(0);
    fireEvent.keyDown(row, { key: "Enter" });
    await waitFor(() => expect(document.querySelector("[data-sales-focus]")!.textContent).toContain("เซลล์ «สมชาย»"));
  });

  it("marks today's month on the sales chart", async () => {
    await renderLoaded();
    await waitFor(() => expect(screen.getAllByText("เดือนนี้").length).toBeGreaterThan(0));
    // The marker is the brand's dark orange (it was indigo).
    for (const marker of screen.getAllByText("เดือนนี้")) expect(marker.getAttribute("fill")).toBe(CURRENT_MARK);
  });

  // Item 5 — bars by month or by quarter is a choice for a year only.
  it("offers by-month / by-quarter bars for a year only — a month always shows its days", async () => {
    const working = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      const url = new URL(String(input), "http://localhost");
      if (url.pathname === "/api/admin/dashboard" && url.searchParams.get("periodType") === "month") {
        const body = dashboardBody("month", "2026-10");
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ...body,
            revenueMonthly: Array.from({ length: 31 }, (_, i) => ({ period: `2026-10-${String(i + 1).padStart(2, "0")}`, revenue: 100, deals: 1, cost: 0, expense: 0, profit: 0, margin: 0 })),
            revenueQuarterly: [{ period: "2026-Q4", revenue: 3100, deals: 31, cost: 0, expense: 0, profit: 0, margin: 0 }],
          }),
        } as Response;
      }
      if (url.pathname === "/api/admin/dashboard" && url.searchParams.get("periodType") === "year") {
        const body = dashboardBody("year", url.searchParams.get("periodValue") ?? "2026");
        const quarters = ["Q1", "Q2", "Q3", "Q4"].map((q) => ({ period: `2026-${q}`, revenue: 3000, deals: 3, cost: 0, expense: 0, profit: 0, margin: 0 }));
        return { ok: true, status: 200, json: async () => ({ ...body, revenueQuarterly: quarters }) } as Response;
      }
      return working(input, init);
    });
    await renderLoaded();
    const toggle = screen.getByRole("group", { name: "แบ่งแท่งกราฟ" });
    fireEvent.click(within(toggle).getByRole("button", { name: "แยกตามไตรมาส" }));
    expect(within(toggle).getByRole("button", { name: "แยกตามไตรมาส" }).getAttribute("aria-pressed")).toBe("true");
    await waitFor(() => expect(screen.getAllByText("ไตรมาสนี้").length).toBeGreaterThan(0));

    fireEvent.click(screen.getByRole("button", { name: "รายปี" }));
    const options = screen.getAllByRole("button", { name: "รายเดือน" });
    fireEvent.click(options[options.length - 1]);
    await waitFor(() => expect(badge().textContent).toBe("ภาพรวมเดือน ต.ค. 2026"));
    // No toggle for a month — and its days, not one quarter bar, even though "by quarter" was picked on the year.
    await waitFor(() => expect(screen.getAllByText("วันนี้").length).toBeGreaterThan(0));
    expect(screen.queryByRole("group", { name: "แบ่งแท่งกราฟ" })).toBeNull();
    expect(screen.queryByText("ไตรมาสนี้")).toBeNull();
  });
});

// Round 2, step 1 — the header has fewer buttons: the two tinted page links and
// the "รายการขาย ↓" scroll button moved into the หน้าอื่น menu. The menu itself
// (its links, keyboard and placement) is pinned in dashboardHeaderMenu.test.tsx.
describe("dashboard — the header", () => {
  it("has no row of tinted page links and no scroll button of its own any more, and still names the export Excel", async () => {
    await renderLoaded();
    expect(screen.queryByRole("navigation", { name: "หน้าที่เกี่ยวข้อง" })).toBeNull();
    expect(screen.queryByRole("link", { name: "อุปกรณ์ที่ขาย" })).toBeNull();
    expect(screen.queryByRole("link", { name: "บันทึกรายจ่าย" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^รายการขาย/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Excel" }).textContent).toBe("Excel");
    expect(screen.getByRole("button", { name: "หน้าอื่น" })).toBeTruthy();
  });
});

// 2026-12-15 — "back to top" at the foot of every page longer than one screen is
// ONE button in the root layout (app/layout.tsx), not one per page: the
// dashboard page itself draws no copy (two would stack at its foot).
describe("dashboard — back to top", () => {
  it("draws no กลับขึ้นด้านบน button of its own — the layout's serves it", async () => {
    await renderLoaded();
    expect(screen.queryByRole("button", { name: "กลับขึ้นด้านบน" })).toBeNull();
    expect(document.getElementById("page-top")).toBeNull(); // the target is the layout's, not the page's
  });
});

// Item 11 — one colour per meaning; headings without emoji. Round 2, step 1 —
// the site's own colours and Thai words.
describe("dashboard — colours and headings", () => {
  it("heads the top lists in Thai words alone, and gives the jump-to-now button the brand's orange text", async () => {
    await renderLoaded();
    openTab("อันดับ");
    expect(screen.getByRole("heading", { name: "สินค้าขายดี 10 อันดับแรก" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "ลูกค้ายอดซื้อสูงสุด 10 อันดับแรก" })).toBeTruthy();
    expect(screen.queryByText(/🏆|🏢/)).toBeNull();
    const now = screen.getByRole("button", { name: "ปีนี้" });
    expect(now.className).toContain("text-[var(--brand-orange-text)]");
    expect(now.className).not.toContain("indigo");
    expect(now.className).not.toContain("#87704d");
  });

  it("shows no English name where there is a Thai one: Profit Margin, Conversion Rate, Top 10, Margin", async () => {
    await renderLoaded();
    const text = document.body.textContent ?? "";
    for (const english of ["Profit Margin", "Conversion Rate", "Top 10", "Margin"]) {
      expect(text, english).not.toContain(english);
    }
  });

  it("has a plain navy title on a plain gray page — no gradient, no gold — and an orange-tinted period badge", async () => {
    await renderLoaded();
    const title = screen.getByRole("heading", { level: 1, name: "ภาพรวมยอดขาย" });
    expect(title.className).toContain("text-[var(--brand-navy)]");
    for (const gone of ["gradient", "text-transparent", "bg-clip-text", "#87704d", "#170d3e"]) {
      expect(title.className, gone).not.toContain(gone);
    }
    const page = title.closest("div.min-h-screen") as HTMLElement;
    expect(page.className).toContain("bg-gray-50");
    expect(page.className).not.toContain("gradient");
    expect(badge().className).toContain("bg-[var(--brand-peach)]");
    expect(badge().className).toContain("text-[var(--brand-orange-text)]");
    expect(badge().className).not.toContain("#");
  });

  it("gives the rank badges of the two top lists a peach ground and orange words, and their rows an orange hover", async () => {
    await renderLoaded();
    openTab("อันดับ");
    for (const name of [/เครื่องชั่ง A/, /บริษัท ลูกค้า/]) {
      const row = screen.getByRole("button", { name });
      const rank = row.querySelector("span") as HTMLElement;
      expect(rank.textContent).toBe("1");
      expect(rank.className).toContain("bg-[var(--brand-peach)]");
      expect(rank.className).toContain("text-[var(--brand-orange-text)]");
      expect(row.className).toContain("hover:bg-orange-50/60");
      expect(`${row.className} ${rank.className}`).not.toMatch(/amber|indigo/);
    }
  });

  it("colours the team's ranks 1-3 peach and the rest gray, and draws every share bar in the chart orange", async () => {
    const working = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      const url = new URL(String(input), "http://localhost");
      if (url.pathname !== "/api/admin/dashboard") return working(input, init);
      const body = dashboardBody(url.searchParams.get("periodType") ?? "", url.searchParams.get("periodValue") ?? "");
      const team = ["สมชาย", "สมหญิง", "สมศักดิ์", "สมศรี"].map((name, i) => ({ id: `s${i}`, name, revenue: 1000 - i, deals: 1, percentage: 25, avgDealSize: 1000 }));
      return { ok: true, status: 200, json: async () => ({ ...body, salespersonLeaderboard: team }) } as Response;
    });
    await renderLoaded();
    openTab("อันดับ");
    const rows = screen.getAllByRole("row", { name: /^ดูประวัติการขายของ/ });
    expect(rows).toHaveLength(4);
    rows.forEach((row, i) => {
      const rank = row.querySelector("td div") as HTMLElement;
      expect(rank.textContent).toBe(String(i + 1));
      if (i < 3) {
        expect(rank.className).toContain("bg-[var(--brand-peach)]");
        expect(rank.className).toContain("text-[var(--brand-orange-text)]");
      } else {
        expect(rank.className).toContain("bg-gray-100");
        expect(rank.className).toContain("text-gray-500");
      }
      expect(rank.className).not.toMatch(/yellow|indigo|bg-orange-100|bg-gray-200/);
      expect(row.className).toContain("hover:bg-orange-50/60");
      const bar = row.querySelector("div[style*='width']") as HTMLElement;
      expect(bar.style.backgroundColor).toBe(rgb(MONEY_IN));
      expect(bar.className).not.toContain("indigo");
    });
  });
});

// Round 2, step 1 — what the two money views are drawn in, and how they speak.
// (Step 2: ONE chart shows one view at a time; this switches to the other.)
describe("dashboard — the charts' colours and the words of a chart", () => {
  beforeEach(() => {
    chartProbe.bars.length = 0;
    chartProbe.tooltips.length = 0;
  });

  const fillOf = (dataKey: string) => chartProbe.bars.find((b) => b.dataKey === dataKey)?.fill;
  const showView = (name: "ยอดขาย & ต้นทุน" | "รายรับ & รายจ่าย") => fireEvent.click(screen.getByRole("button", { name }));

  it("draws money in orange in both views, the cost in light violet and the expense in deep violet", async () => {
    await renderLoaded();
    expect(fillOf("revenue")).toBe(MONEY_IN);
    expect(fillOf("cost")).toBe(COST);
    showView("รายรับ & รายจ่าย");
    expect(fillOf("received")).toBe(MONEY_IN);
    expect(fillOf("expense")).toBe(EXPENSE);
  });

  it("prints each tooltip line in ink, beside a small swatch of the series colour — the words never wear it", async () => {
    await renderLoaded();
    const row = { period: "2026-01", name: "ม.ค.", revenue: 1000, received: 400, cost: 300, expense: 700 };
    const bodies: HTMLElement[] = [];
    for (const name of ["ยอดขาย & ต้นทุน", "รายรับ & รายจ่าย"] as const) {
      showView(name);
      const content = chartProbe.tooltips[chartProbe.tooltips.length - 1];
      bodies.push(render(<>{content({ active: true, payload: [{ payload: row }], label: "ม.ค." })}</>).container);
    }
    expect(bodies).toHaveLength(2);
    const expected: Array<[RegExp, string]> = [
      [/^ยอดขาย: ฿1,000\.00$/, MONEY_IN],
      [/^ต้นทุนสินค้า: ฿300\.00$/, COST],
      [/^รายรับ: ฿400\.00$/, MONEY_IN],
      [/^รายจ่าย: ฿700\.00$/, EXPENSE],
    ];
    for (const [text, colour] of expected) {
      const words = bodies.map((body) => within(body).queryByText(text)).find((el) => el !== null)!;
      expect(words, String(text)).toBeTruthy();
      const line = words.closest("div") as HTMLElement;
      expect(`${line.className} ${words.className}`).toMatch(/text-gray-(700|900)/);
      expect(`${line.className} ${words.className}`).not.toMatch(/text-(emerald|rose|red|amber|orange|violet|indigo|sky)-/);
      expect(line.style.color).toBe("");
      expect(words.style.color).toBe("");
      const swatch = line.querySelector("[aria-hidden='true']") as HTMLElement;
      expect(swatch.className).toContain("inline-block");
      expect(swatch.className).toContain("h-2.5");
      expect(swatch.className).toContain("w-2.5");
      expect(swatch.className).toContain("rounded-sm");
      expect(swatch.style.backgroundColor).toBe(rgb(colour));
      expect(swatch.textContent).toBe("");
    }
  });

  it("says the legend words in ink — Recharts would paint them in the series colour", async () => {
    await renderLoaded();
    for (const name of ["ยอดขาย & ต้นทุน", "รายรับ & รายจ่าย"] as const) {
      showView(name);
      await waitFor(() => expect(document.querySelectorAll(".recharts-legend-item-text").length).toBe(2));
      for (const item of Array.from(document.querySelectorAll(".recharts-legend-item-text"))) {
        const label = item.firstElementChild as HTMLElement | null;
        expect(label, item.textContent ?? "").not.toBeNull();
        expect(label!.tagName).toBe("SPAN");
        expect(label!.className).toContain("text-gray-700");
      }
    }
  });
});

// ยอดขาย (the first view) is the invoices issued, by issue date; รายรับ (the
// second view) is the money actually collected, by the day it was paid — two
// different series, so the second view reads `received`, never `revenue`.
describe("dashboard — รายรับ is money collected (the รายรับ & รายจ่าย view)", () => {
  // The permanent note under the chart, as five short lines (round 2, step 1) —
  // the same facts the one long sentence said, nothing dropped; step 2 points
  // each line at the VIEW it belongs to, now that there is one chart.
  const NOTE_LINES = [
    "“ยอดขาย” (มุมมอง ยอดขาย & ต้นทุน) — ใบแจ้งหนี้ที่ออกแล้ว นับตามวันที่ออกใบ",
    "“รายรับ” (มุมมอง รายรับ & รายจ่าย) — เงินที่เก็บได้จริง นับตามวันที่รับเงิน ก่อน VAT นับรวมส่วนที่ลูกค้าหัก ณ ที่จ่าย รวมเงินมัดจำ และหักเงินที่คืนลูกค้า ใบที่ยังไม่ได้เก็บเงินจึงยังไม่นับ",
    "“ต้นทุนสินค้า” (มุมมอง ยอดขาย & ต้นทุน) — ต้นทุนทั้งหมดที่กรอกไว้ในยอดขาย (ราคาทุนสินค้า ค่ารถ ค่าขนส่ง ค่าคอมมิชชั่น ฯลฯ)",
    "“รายจ่าย” (มุมมอง รายรับ & รายจ่าย) — ต้นทุนสินค้า รวมกับรายจ่ายบริษัท (ค่าเช่า เงินเดือน ค่าน้ำ-ค่าไฟ)",
    "ตัวเลขสองมุมมองจึงไม่เท่ากันเป็นปกติ",
  ];

  /** The note is a heading and a list of five lines; the first four wear the swatch of the series they name. */
  function expectNote(note: HTMLElement) {
    expect(within(note).getByRole("heading", { name: "หมายเหตุ" })).toBeTruthy();
    const list = within(note).getByRole("list");
    const items = within(list).getAllByRole("listitem");
    expect(items.map((li) => li.textContent)).toEqual(NOTE_LINES);
    // Always on screen: nothing hides, clips or folds it, here or on the way up.
    for (let el: HTMLElement | null = list; el && el !== document.body; el = el.parentElement) {
      for (const token of el.className.split(/\s+/)) {
        expect(token === "hidden" || token === "sm:block" || token.startsWith("truncate"), `${el.tagName} ${token}`).toBe(false);
      }
    }
    for (const li of items) expect(li.className).not.toMatch(/hidden|truncate/);
    const swatches = items.map((li) => (li.querySelector("[aria-hidden='true']") as HTMLElement | null)?.style.backgroundColor ?? null);
    expect(swatches).toEqual([rgb(MONEY_IN), rgb(MONEY_IN), rgb(COST), rgb(EXPENSE), null]);
  }

  beforeEach(() => {
    chartProbe.bars.length = 0;
    chartProbe.tooltips.length = 0;
  });

  /** What each view's tooltip says for one period row, as plain text: the ยอดขาย & ต้นทุน view's, then the รายรับ & รายจ่าย view's. */
  function tooltipTexts(row: Record<string, unknown>): string[] {
    const texts: string[] = [];
    for (const name of ["ยอดขาย & ต้นทุน", "รายรับ & รายจ่าย"] as const) {
      fireEvent.click(screen.getByRole("button", { name }));
      const content = chartProbe.tooltips[chartProbe.tooltips.length - 1];
      const { container, unmount } = render(<>{content({ active: true, payload: [{ payload: row }], label: "ม.ค." })}</>);
      texts.push(container.textContent ?? "");
      unmount();
    }
    return texts;
  }

  it("draws the first view's bars from `revenue` and `cost` and the second view's from `received` and `expense`", async () => {
    await renderLoaded();
    expect(new Set(chartProbe.bars.map((b) => b.dataKey))).toEqual(new Set(["cost", "revenue"]));
    chartProbe.bars.length = 0;
    fireEvent.click(screen.getByRole("button", { name: "รายรับ & รายจ่าย" }));
    expect(new Set(chartProbe.bars.map((b) => b.dataKey))).toEqual(new Set(["expense", "received"]));
  });

  it("the รายรับ & รายจ่าย view's tooltip shows รายรับ as the money collected, not the sales — and its รายจ่าย as before", async () => {
    await renderLoaded();
    const row = { period: "2026-01", name: "ม.ค.", revenue: 1000, received: 400, cost: 300, expense: 700 };
    const texts = tooltipTexts(row);

    const bottom = texts.find((t) => t.includes("รายรับ:"));
    expect(bottom).toBeDefined();
    expect(bottom).toContain("รายรับ: ฿400.00");
    expect(bottom).toContain("รายจ่าย: ฿700.00");
    expect(bottom).not.toContain("1,000.00");
  });

  it("the ยอดขาย & ต้นทุน view's tooltip still shows ยอดขาย from `revenue` — the collected money never reaches it", async () => {
    await renderLoaded();
    const texts = tooltipTexts({ period: "2026-01", name: "ม.ค.", revenue: 1000, received: 400, cost: 300, expense: 700 });

    const top = texts.find((t) => t.includes("ยอดขาย:"));
    expect(top).toBeDefined();
    expect(top).toContain("ยอดขาย: ฿1,000.00");
    expect(top).toContain("ต้นทุนสินค้า: ฿300.00");
    expect(top).not.toContain("400.00");
  });

  it("a period with no `received` shows ฿0.00 rather than breaking", async () => {
    await renderLoaded();
    const bottom = tooltipTexts({ period: "2026-01", name: "ม.ค.", revenue: 1000, cost: 0, expense: 0 }).find((t) => t.includes("รายรับ:"));
    expect(bottom).toContain("รายรับ: ฿0.00");
  });

  it("keeps the legend words รายรับ / รายจ่าย for the second view, ยอดขาย / ต้นทุนสินค้า for the first", async () => {
    await renderLoaded();
    const legend = () => Array.from(document.querySelectorAll(".recharts-legend-item-text")).map((e) => e.textContent);
    await waitFor(() => expect(legend().length).toBeGreaterThan(0));
    expect(legend()).toEqual(expect.arrayContaining(["ยอดขาย", "ต้นทุนสินค้า"]));
    fireEvent.click(screen.getByRole("button", { name: "รายรับ & รายจ่าย" }));
    await waitFor(() => expect(legend()).toEqual(expect.arrayContaining(["รายรับ", "รายจ่าย"])));
  });

  it("explains both views in a permanent note: ยอดขาย by the invoice's date, รายรับ as cash collected (before VAT, withholding counted, deposits in, refunds out)", async () => {
    render(<DashboardPage />);
    // Outside the loading branch — on screen before any data arrives.
    expect(document.querySelector("[data-overview-cards]")).toBeNull();
    expectNote(screen.getByTestId("chart-note"));
    await waitFor(() => expect(document.querySelector("[data-overview-cards]")).toBeTruthy());
    expectNote(screen.getByTestId("chart-note"));
  });

  it("keeps the note on screen when the figures failed to load", async () => {
    vi.mocked(fetch).mockImplementation(async () => ({ ok: false, status: 500, json: async () => ({}) }) as Response);
    render(<DashboardPage />);
    await screen.findByTestId("dashboard-load-error");
    expectNote(screen.getByTestId("chart-note"));
  });

  it("no longer carries the old one-sentence note", async () => {
    await renderLoaded();
    expect(document.body.textContent).not.toContain("หมายเหตุ:");
    expect(Array.from(document.querySelectorAll("p")).some((p) => (p.textContent ?? "").includes("ในกราฟบน นับจากใบแจ้งหนี้"))).toBe(false);
  });

  it("no longer says the bottom chart's รายรับ is the same figure as ยอดขาย (the old note)", async () => {
    await renderLoaded();
    expect(document.body.textContent).not.toContain("ที่กรอกไว้ตอนบันทึกยอดขาย");
  });
});
