/**
 * The sales dashboard's header and overview, through the real page:
 *
 *  • the badge names the period on screen (it said ประจำปี for a month too);
 *  • period names are in พ.ศ.; ◀ ▶ step the period, the "now" button jumps
 *    back, and neither goes past the current period or the oldest year;
 *  • the overview cards sit in two full rows, say what each change is
 *    measured against, colour a COST going up red, and move rates in points;
 *  • a slow response for an earlier period never overwrites a newer one;
 *  • list rows are buttons (no "(คลิก…)" notes) and the team rows answer Enter;
 *  • the sales chart marks today's month.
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
  bars: [] as Array<{ dataKey: unknown; name: unknown }>,
  tooltips: [] as Array<(props: unknown) => ReactNode>,
}));
// A fixed-size chart, so the axes (and today's marker) render in jsdom.
vi.mock("recharts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("recharts")>();
  return {
    ...actual,
    ResponsiveContainer: ({ children }: { children: ReactElement }) => cloneElement(children, { width: 800, height: 280 } as never),
    // Recorded, then drawn exactly as before.
    Bar: (props: { dataKey: unknown; name: unknown }) => {
      chartProbe.bars.push({ dataKey: props.dataKey, name: props.name });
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
  // jsdom has no scrollIntoView; the page scrolls to the sales table.
  Element.prototype.scrollIntoView = vi.fn();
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
const card = (label: string) => overview().getByText(label).closest("div.rounded-2xl") as HTMLElement;

async function renderLoaded() {
  render(<DashboardPage />);
  await waitFor(() => expect(document.querySelector("[data-overview-cards]")).toBeTruthy());
  expect(overview().getByText("ยอดขาย ปี 2569")).toBeTruthy();
}

describe("dashboard — the period", () => {
  it("names the period on screen, in พ.ศ., in the badge and the year picker", async () => {
    await renderLoaded();
    expect(badge().textContent).toBe("ภาพรวมปี 2569");
    expect(screen.getByRole("button", { name: /ปี 2569/ })).toBeTruthy();
    expect(screen.queryByText("ภาพรวมธุรกิจประจำปี")).toBeNull();
  });

  it("steps back a year with ◀, forward with ▶, and jumps back with ปีนี้ — never past now", async () => {
    await renderLoaded();
    const back = screen.getByRole("button", { name: "ช่วงก่อนหน้า" });
    const forward = screen.getByRole("button", { name: "ช่วงถัดไป" });
    const now = screen.getByRole("button", { name: "ปีนี้" });
    expect(forward).toBeDisabled();
    expect(now).toBeDisabled();

    fireEvent.click(back);
    await waitFor(() => expect(lastCall()).toEqual(["year", "2025"]));
    expect(badge().textContent).toBe("ภาพรวมปี 2568");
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
    fireEvent.click(screen.getByRole("button", { name: "ช่วงก่อนหน้า" })); // any re-render
    await waitFor(() => expect(lastCall()).toEqual(["year", "2025"]));
    fireEvent.click(screen.getByRole("button", { name: "ปีนี้" }));
    await waitFor(() => expect(lastCall()).toEqual(["year", "2027"]));
    expect(screen.getByRole("button", { name: /ปี 2570/ })).toBeTruthy();
  });

  it("keeps the period on screen when the type already shown is picked again", async () => {
    await renderLoaded();
    fireEvent.click(screen.getByRole("button", { name: "ช่วงก่อนหน้า" }));
    await waitFor(() => expect(lastCall()).toEqual(["year", "2025"]));
    const calls = dashboardCalls.length;
    fireEvent.click(screen.getByRole("button", { name: "รายปี" }));
    const options = screen.getAllByRole("button", { name: "รายปี" });
    fireEvent.click(options[options.length - 1]);
    expect(badge().textContent).toBe("ภาพรวมปี 2568");
    expect(dashboardCalls.length).toBe(calls);
  });

  it("does not step back past the oldest year the pickers offer", async () => {
    await renderLoaded();
    const back = screen.getByRole("button", { name: "ช่วงก่อนหน้า" });
    for (let i = 0; i < 4; i++) fireEvent.click(back);
    await waitFor(() => expect(lastCall()).toEqual(["year", "2022"]));
    expect(back).toBeDisabled();
  });

  it("switches to months: the current month, named in พ.ศ., stepping month by month", async () => {
    await renderLoaded();
    fireEvent.click(screen.getByRole("button", { name: "รายปี" }));
    // The period-type panel portals to <body>, after the chart toggle of the same name.
    const options = screen.getAllByRole("button", { name: "รายเดือน" });
    fireEvent.click(options[options.length - 1]);
    await waitFor(() => expect(lastCall()).toEqual(["month", "2026-10"]));
    expect(badge().textContent).toBe("ภาพรวมเดือน ต.ค. 2569");
    fireEvent.click(screen.getByRole("button", { name: "ช่วงก่อนหน้า" }));
    await waitFor(() => expect(lastCall()).toEqual(["month", "2026-09"]));
    expect(badge().textContent).toBe("ภาพรวมเดือน ก.ย. 2569");
    await waitFor(() => expect(screen.getAllByText("จากเดือนก่อน").length).toBeGreaterThan(0));
  });

  it("keeps the newest period's figures when an older request answers last", async () => {
    let releaseFirst!: () => void;
    let first = true;
    gate = (_type, value) =>
      first && value === "2026" ? ((first = false), new Promise<void>((r) => { releaseFirst = r; })) : Promise.resolve();
    render(<DashboardPage />);
    await waitFor(() => expect(dashboardCalls).toEqual([["year", "2026"]]));

    fireEvent.click(screen.getByRole("button", { name: "ช่วงก่อนหน้า" }));
    await waitFor(() => expect(overview().getByText("ยอดขาย ปี 2568")).toBeTruthy());

    await act(async () => { releaseFirst(); });
    // The 2026 answer arrived late; the 2025 figures stay.
    expect(overview().getByText("ยอดขาย ปี 2568")).toBeTruthy();
    expect(overview().queryByText("ยอดขาย ปี 2569")).toBeNull();
    expect(overview().getByText("฿120,000")).toBeTruthy();
  });
});

describe("dashboard — while loading and on failure", () => {
  it("titles the chart with the period picked, even while it loads", async () => {
    await renderLoaded();
    gate = () => new Promise<void>(() => {}); // the next period never answers
    fireEvent.click(screen.getByRole("button", { name: "ช่วงก่อนหน้า" }));
    expect(await screen.findByRole("heading", { name: "ยอดขาย ปี 2568" })).toBeTruthy();
  });

  it("shows no figures — not the previous period's — when a period fails to load", async () => {
    await renderLoaded();
    vi.mocked(fetch).mockImplementation(async () => ({ ok: false, status: 500, json: async () => ({}) }) as Response);
    fireEvent.click(screen.getByRole("button", { name: "ช่วงก่อนหน้า" }));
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
    expect(screen.getByText(/ตัวเลขสองกราฟจึงไม่เท่ากันเป็นปกติ/)).toBeTruthy();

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
  it("sits in two full rows: four money cards, three selling cards", async () => {
    await renderLoaded();
    const rows = Array.from(document.querySelector("[data-overview-cards]")!.children);
    expect(rows.map((r) => r.children.length)).toEqual([4, 3]);
  });

  it("says what each change is measured against, in one ink, without a hover lift", async () => {
    await renderLoaded();
    const sales = card("ยอดขาย ปี 2569");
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
    expect(within(card("Profit Margin")).getByText("20%")).toBeTruthy();
    expect(within(card("Profit Margin")).getByText("↑5 จุด")).toBeTruthy();
    expect(within(card("Conversion Rate")).getByText("↑10 จุด")).toBeTruthy();
  });
});

describe("dashboard — lists and chart", () => {
  it("has no (คลิก…) notes; the top-10 rows are buttons", async () => {
    await renderLoaded();
    expect(document.body.textContent).not.toMatch(/\(คลิก/);
    expect(screen.getByRole("button", { name: /เครื่องชั่ง A/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /บริษัท ลูกค้า/ })).toBeTruthy();
  });

  it("opens a salesperson's sales from the keyboard", async () => {
    await renderLoaded();
    const row = screen.getByRole("row", { name: "ดูประวัติการขายของ สมชาย" });
    expect(row.tabIndex).toBe(0);
    fireEvent.keyDown(row, { key: "Enter" });
    await waitFor(() => expect(document.querySelector("[data-sales-focus]")!.textContent).toContain("เซลล์ «สมชาย»"));
  });

  it("marks today's month on the sales chart", async () => {
    await renderLoaded();
    await waitFor(() => expect(screen.getAllByText("เดือนนี้").length).toBeGreaterThan(0));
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
    await waitFor(() => expect(badge().textContent).toBe("ภาพรวมเดือน ต.ค. 2569"));
    // No toggle for a month — and its days, not one quarter bar, even though "by quarter" was picked on the year.
    await waitFor(() => expect(screen.getAllByText("วันนี้").length).toBeGreaterThan(0));
    expect(screen.queryByRole("group", { name: "แบ่งแท่งกราฟ" })).toBeNull();
    expect(screen.queryByText("ไตรมาสนี้")).toBeNull();
  });
});

// Item 6 — the header: links to other pages apart from what this page does.
describe("dashboard — the header", () => {
  it("keeps links to other pages apart from this page's actions, and names the export Excel", async () => {
    await renderLoaded();
    const nav = screen.getByRole("navigation", { name: "หน้าที่เกี่ยวข้อง" });
    expect(within(nav).getByRole("link", { name: "อุปกรณ์ที่ขาย" })).toHaveAttribute("href", "/customers?tab=equipment");
    expect(within(nav).getByRole("link", { name: "บันทึกรายจ่าย" })).toHaveAttribute("href", "/expenses");
    // Nothing among the links looks like a selected tab — the list and the export are actions beside them.
    expect(within(nav).queryByRole("button")).toBeNull();
    expect(screen.getByRole("button", { name: "Excel" }).textContent).toBe("Excel");
    expect(screen.getByRole("button", { name: /^รายการขาย/ })).toBeTruthy();
  });

  // The two links are the only way to reach /customers (equipment) and /expenses
  // from here — they read as real buttons (tinted pills the size of the
  // รายการขาย / Excel ones) while staying links.
  it("shows อุปกรณ์ที่ขาย and บันทึกรายจ่าย as tinted button-like links with an icon", async () => {
    await renderLoaded();
    const nav = screen.getByRole("navigation", { name: "หน้าที่เกี่ยวข้อง" });
    const cases = [
      { name: "อุปกรณ์ที่ขาย", href: "/customers?tab=equipment", tint: "bg-sky-50" },
      { name: "บันทึกรายจ่าย", href: "/expenses", tint: "bg-rose-50" },
    ];
    for (const { name, href, tint } of cases) {
      const link = within(nav).getByRole("link", { name });
      expect(link).toHaveAttribute("href", href);
      const icon = link.querySelector("svg");
      expect(icon).not.toBeNull();
      expect(icon!.getAttribute("aria-hidden")).toBe("true");
      const classes = link.className.split(/\s+/);
      expect(classes).toContain("rounded-full");
      expect(classes).toContain("border");
      expect(classes).toContain("h-[40px]");
      expect(classes).toContain(tint);
    }
    // Still links, never buttons — nothing in the nav looks like a selected tab.
    expect(within(nav).queryByRole("button")).toBeNull();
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

// Item 11 — one colour per meaning; headings without emoji.
describe("dashboard — colours and headings", () => {
  it("heads the Top 10 lists in words alone, and gives the jump-to-now button the page's interactive colour", async () => {
    await renderLoaded();
    expect(screen.getByRole("heading", { name: "Top 10 สินค้าขายดี" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Top 10 ลูกค้า" })).toBeTruthy();
    expect(screen.queryByText(/🏆|🏢/)).toBeNull();
    const now = screen.getByRole("button", { name: "ปีนี้" });
    expect(now.className).toContain("text-indigo-600");
    expect(now.className).not.toContain("#87704d");
  });
});

// ยอดขาย (top chart) is the invoices issued, by issue date; รายรับ (bottom chart)
// is the money actually collected, by the day it was paid — two different
// series now, so the bottom chart reads `received`, never `revenue`.
describe("dashboard — รายรับ is money collected (the bottom chart)", () => {
  const NOTE =
    "“ยอดขาย” ในกราฟบน นับจากใบแจ้งหนี้ที่ออกแล้ว ตามวันที่ออกใบ ส่วน “รายรับ” ในกราฟล่าง คือเงินที่เก็บได้จริง ตามวันที่รับเงิน (ก่อน VAT นับรวมส่วนที่ลูกค้าหัก ณ ที่จ่าย รวมเงินมัดจำ และหักเงินที่คืนลูกค้า) ใบที่ยังไม่ได้เก็บเงินจึงยังไม่นับ “ต้นทุนสินค้า” ในกราฟบน คือต้นทุนทั้งหมดที่กรอกไว้ในยอดขาย (ราคาทุนสินค้า ค่ารถ ค่าขนส่ง ค่าคอมมิชชั่น ฯลฯ) ส่วน “รายจ่าย” ในกราฟล่าง รวมรายจ่ายบริษัท (ค่าเช่า เงินเดือน ค่าน้ำ-ค่าไฟ) เข้าไปด้วย ตัวเลขสองกราฟจึงไม่เท่ากันเป็นปกติ";

  beforeEach(() => {
    chartProbe.bars.length = 0;
    chartProbe.tooltips.length = 0;
  });

  /** What each chart's tooltip says for one period row, as plain text. */
  function tooltipTexts(row: Record<string, unknown>): string[] {
    return chartProbe.tooltips.map((content) => {
      const { container, unmount } = render(<>{content({ active: true, payload: [{ payload: row }], label: "ม.ค." })}</>);
      const text = container.textContent ?? "";
      unmount();
      return text;
    });
  }

  it("draws the top chart's green bars from `revenue` and the bottom chart's from `received`", async () => {
    await renderLoaded();
    const keys = new Set(chartProbe.bars.map((b) => b.dataKey));
    expect(keys).toEqual(new Set(["cost", "revenue", "expense", "received"]));
  });

  it("the bottom chart's tooltip shows รายรับ as the money collected, not the sales — and its รายจ่าย as before", async () => {
    await renderLoaded();
    const row = { period: "2026-01", name: "ม.ค.", revenue: 1000, received: 400, cost: 300, expense: 700 };
    const texts = tooltipTexts(row);

    const bottom = texts.find((t) => t.includes("รายรับ:"));
    expect(bottom).toBeDefined();
    expect(bottom).toContain("รายรับ: ฿400.00");
    expect(bottom).toContain("รายจ่าย: ฿700.00");
    expect(bottom).not.toContain("1,000.00");
  });

  it("the top chart's tooltip still shows ยอดขาย from `revenue` — the collected money never reaches it", async () => {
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

  it("keeps the legend words รายรับ / รายจ่าย for the bottom chart", async () => {
    await renderLoaded();
    await waitFor(() => expect(document.querySelectorAll(".recharts-legend-item-text").length).toBeGreaterThan(0));
    const legend = Array.from(document.querySelectorAll(".recharts-legend-item-text")).map((e) => e.textContent);
    expect(legend).toEqual(expect.arrayContaining(["รายรับ", "รายจ่าย", "ยอดขาย", "ต้นทุนสินค้า"]));
  });

  it("explains both charts in a permanent note: ยอดขาย by the invoice's date, รายรับ as cash collected (before VAT, withholding counted, deposits in, refunds out)", async () => {
    render(<DashboardPage />);
    // Outside the loading branch — on screen before any data arrives.
    const note = Array.from(document.querySelectorAll("p")).find((p) => p.textContent?.includes(NOTE));
    expect(note).toBeDefined();
    expect(note!.textContent).toContain("หมายเหตุ:");
    expect(note!.className).not.toMatch(/hidden|truncate/);
    await waitFor(() => expect(document.querySelector("[data-overview-cards]")).toBeTruthy());
  });

  it("no longer says the bottom chart's รายรับ is the same figure as ยอดขาย (the old note)", async () => {
    await renderLoaded();
    expect(document.body.textContent).not.toContain("ที่กรอกไว้ตอนบันทึกยอดขาย");
  });
});
