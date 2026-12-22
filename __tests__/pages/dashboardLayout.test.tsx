/**
 * /dashboard — the layout (round 2, step 2), through the real page:
 *
 *  A. three tabs (ภาพรวม / อันดับ / รายการขาย) over panels that stay mounted, and
 *     every way to the sales table now picks รายการขาย first, then scrolls to it
 *     just under the sticky bar;
 *  B. four big cards (ยอดขาย, เงินเข้าจริง, กำไร, ยอดรอส่งของ), each a button that
 *     leads somewhere, and five small ones; the backlog is asked for ONCE;
 *  C. ONE money chart with a two-button switch, and the permanent note under it;
 *  D. the period bar: sticky from `sm` up; on a phone only a compact strip is
 *     pinned (the purchase order's toolbar trick), one copy of every control;
 *  E. the Excel button is an icon on a phone, its word kept for a screen reader.
 *
 * jsdom has no layout, so the boxes are told to the page through a mocked
 * `getBoundingClientRect` (keyed by selector) and `window.scrollTo` is a spy.
 */
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cloneElement, createElement, type ReactElement, type ReactNode } from "react";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/dashboard",
  useSearchParams: () => new URLSearchParams(),
}));
const chartProbe = vi.hoisted(() => ({
  bars: [] as Array<{ dataKey: unknown; fill: unknown }>,
  tooltips: [] as Array<(props: unknown) => ReactNode>,
}));
vi.mock("recharts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("recharts")>();
  return {
    ...actual,
    ResponsiveContainer: ({ children }: { children: ReactElement }) => cloneElement(children, { width: 800, height: 280 } as never),
    Bar: (props: { dataKey: unknown; fill: unknown }) => {
      chartProbe.bars.push({ dataKey: props.dataKey, fill: props.fill });
      return createElement(actual.Bar as never, props as never);
    },
    Tooltip: (props: { content?: (p: unknown) => ReactNode }) => {
      if (props.content) chartProbe.tooltips.push(props.content);
      return createElement(actual.Tooltip as never, props as never);
    },
  };
});
vi.mock("@/app/lib/xlsxExport", () => ({ downloadExcel: vi.fn(async () => {}) }));

import DashboardPage from "@/app/dashboard/page";
import { downloadExcel } from "@/app/lib/xlsxExport";

// ── Fixtures ────────────────────────────────────────────────────────────────

const MONEY_IN = "#e85a00";
const COST = "#8b7be0";
const EXPENSE = "#5b45c4";
const rgb = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${n >> 16}, ${(n >> 8) & 255}, ${n & 255})`;
};

const base = {
  salespersonId: "sp1", salespersonName: "สมชาย", customerId: "c1", customerName: "คุณเอ",
  categoryId: null, qty: 1, unitPrice: "1000.00", costAmount: "400.00", saleType: "service",
  quotationRef: "", poRef: "PO", deliveryRef: "", invoiceRef: "", receiptRef: "",
  warrantyStartDate: null, warrantyEndDate: null, equipmentId: null, note: "", createdAt: "",
};
const RECORDS = [
  { ...base, id: "rec-1", saleDate: "2026-10-05", companyId: "co1", companyName: "บริษัท เอ", productId: "p-a", productName: "Scale A", totalAmount: "3000.00",
    lineItems: [{ productId: "p-a", productName: "Scale A" }, { productId: "p-b", productName: "Scale B" }] },
  { ...base, id: "rec-2", saleDate: "2026-10-15", companyId: "co1", companyName: "บริษัท เอ", productId: "p-b", productName: "Scale B", totalAmount: "2000.00",
    lineItems: [{ productId: "p-b", productName: "Scale B" }] },
  { ...base, id: "rec-3", saleDate: "2026-09-10", companyId: "co2", companyName: "บริษัท บี", productId: "p-c", productName: "Scale C", totalAmount: "1500.00",
    lineItems: [{ productId: "p-c", productName: "Scale C" }] },
];
const top = (id: string, name: string, deals: number) => ({ id, name, revenue: 1000, qty: 1, deals, percentage: 10 });
const DASHBOARD = {
  overview: {
    currentPeriod: { revenue: 150000, cost: 60000, profit: 30000, deals: 3, newCustomers: 2, quotations: 6 },
    previousPeriod: { revenue: 100000, cost: 40000, profit: 15000, deals: 2, newCustomers: 4, quotations: 5 },
    expiringWarranties: 0,
    periodLabel: "ปี 2569",
  },
  // 12 months of 400 collected: เงินเข้าจริง = 4,800
  revenueMonthly: Array.from({ length: 12 }, (_, i) => ({
    period: `2026-${String(i + 1).padStart(2, "0")}`, revenue: 1000, received: 400, deals: 1, cost: 300, expense: 700, profit: 0, margin: 0,
  })),
  revenueQuarterly: [],
  revenueByCategory: [],
  topProducts: [top("p-b", "Scale B", 2), top("p-c", "Scale C", 1)],
  topCustomers: [top("co1", "บริษัท เอ", 2)],
  salespersonLeaderboard: [{ id: "sp1", name: "สมชาย", revenue: 1, deals: 3, percentage: 100, avgDealSize: 1 }],
  insights: [],
};
const BACKLOG = {
  rows: [{ id: "so1", customerPoNo: "PO-6611", buyerName: "บริษัท เอ จำกัด", projectName: "", expectedDeliveryDate: "2026-11-15", backlogSatang: 207000, late: true }],
  totals: { backlogSatang: 207000, count: 2, lateSatang: 100000, lateCount: 1 },
};

// ── The page's surroundings ─────────────────────────────────────────────────

const json = (body: unknown) => ({ ok: true, status: 200, json: async () => body });
let backlog: { status: number; body: unknown };
let backlogCalls: number;
let dashboardGate: Promise<void> | null;
let dashboardFails: boolean;
let dashboardCalls: Array<[string, string]>;
/** Boxes the page may measure: the first selector an element matches gives its rect. */
let rects: Record<string, Partial<DOMRect>>;
let rectSpy: { mockRestore: () => void };
const scrollTo = vi.fn();

beforeEach(() => {
  // The page only ever renders at /dashboard, and reads its address only there.
  window.history.replaceState(null, "", "/dashboard");
  Element.prototype.scrollIntoView = vi.fn();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-19T05:00:00Z"));
  chartProbe.bars.length = 0;
  chartProbe.tooltips.length = 0;
  vi.mocked(downloadExcel).mockReset();
  backlog = { status: 200, body: BACKLOG };
  backlogCalls = 0;
  dashboardGate = null;
  dashboardFails = false;
  dashboardCalls = [];
  rects = {};
  scrollTo.mockReset();
  window.scrollTo = scrollTo as unknown as typeof window.scrollTo;
  Object.defineProperty(window, "scrollY", { configurable: true, writable: true, value: 0 });
  rectSpy = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const found = Object.entries(rects).find(([selector]) => this.matches(selector));
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: () => ({}), ...(found?.[1] ?? {}) } as DOMRect;
  });
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input), "http://localhost");
    if (url.pathname === "/api/admin/dashboard") {
      dashboardCalls.push([url.searchParams.get("periodType") ?? "", url.searchParams.get("periodValue") ?? ""]);
      if (dashboardGate) await dashboardGate;
      return dashboardFails ? { ok: false, status: 500, json: async () => ({}) } : json(DASHBOARD);
    }
    if (url.pathname === "/api/admin/sales") return json(RECORDS);
    if (url.pathname === "/api/accounting/sales-orders/backlog") {
      backlogCalls++;
      return { ok: backlog.status < 400, status: backlog.status, json: async () => backlog.body };
    }
    const one = RECORDS.find((r) => url.pathname === `/api/admin/sales/${r.id}`);
    if (one) return json(one);
    return json([]);
  }));
});

afterEach(() => {
  rectSpy.mockRestore();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const tableHeading = () => document.getElementById("sales-records-section")?.querySelector("h2")?.textContent;
const tab = (name: string | RegExp) => screen.getByRole("tab", { name });
const bigCards = () => within(screen.getByTestId("big-cards"));
const smallCards = () => within(screen.getByTestId("small-cards"));
const bigCard = (key: "sales" | "received" | "profit" | "backlog") => document.querySelector(`[data-big-card="${key}"]`) as HTMLElement;
const stepButton = (name: "ช่วงก่อนหน้า" | "ช่วงถัดไป") =>
  screen.getAllByRole("button", { name }).find((b) => !b.hasAttribute("data-compact-step")) as HTMLElement;
const lastScrollTop = () => (scrollTo.mock.calls[scrollTo.mock.calls.length - 1][0] as { top: number }).top;

async function renderLoaded() {
  render(<DashboardPage />);
  await waitFor(() => expect(document.querySelector("[data-overview-cards]")).toBeTruthy());
  await waitFor(() => expect(tableHeading()).toBe("รายการขาย ปี 2569 (3)"));
  await waitFor(() => expect(document.querySelector("[data-backlog-loading]")).toBeNull());
}

// ── A. The tabs ─────────────────────────────────────────────────────────────

describe("dashboard layout — the tabs", () => {
  it("has a tablist of three tabs, ภาพรวม selected, each tab tied to its panel", async () => {
    await renderLoaded();
    const list = screen.getByRole("tablist", { name: "ส่วนของหน้า" });
    const tabs = within(list).getAllByRole("tab");
    expect(tabs.map((t) => t.textContent?.replace(/\d+$/, ""))).toEqual(["ภาพรวม", "อันดับ", "รายการขาย"]);
    expect(tabs.map((t) => t.getAttribute("aria-selected"))).toEqual(["true", "false", "false"]);
    expect(tabs.map((t) => t.tabIndex)).toEqual([0, -1, -1]);
    for (const t of tabs) {
      expect(t.tagName).toBe("BUTTON");
      expect(t.getAttribute("type")).toBe("button");
      const panel = document.getElementById(t.getAttribute("aria-controls")!)!;
      expect(panel.getAttribute("role")).toBe("tabpanel");
      expect(panel.getAttribute("aria-labelledby")).toBe(t.id);
    }
  });

  it("keeps the two other panels in the document but hidden, and holds the right things in each", async () => {
    await renderLoaded();
    const [overview, ranking, records] = screen.getAllByRole("tab").map((t) => document.getElementById(t.getAttribute("aria-controls")!)!);
    expect(overview.hasAttribute("hidden")).toBe(false);
    expect(ranking.hasAttribute("hidden")).toBe(true);
    expect(records.hasAttribute("hidden")).toBe(true);

    expect(overview.querySelector("[data-overview-cards]")).toBeTruthy();
    expect(overview.querySelector("#money-chart")).toBeTruthy();
    expect(within(overview).getByText("สัดส่วนตามหมวดหมู่")).toBeTruthy();
    expect(overview.querySelector("#backlog-section")).toBeTruthy();
    expect(within(ranking).getByRole("heading", { name: "สินค้าขายดี 10 อันดับแรก", hidden: true })).toBeTruthy();
    expect(within(ranking).getByRole("heading", { name: "ลูกค้ายอดซื้อสูงสุด 10 อันดับแรก", hidden: true })).toBeTruthy();
    expect(within(ranking).getByRole("heading", { name: "ผลงานทีมขาย", hidden: true })).toBeTruthy();
    expect(records.querySelector("#sales-records-section")).toBeTruthy();
    // And not the other way round.
    expect(overview.querySelector("#sales-records-section")).toBeNull();
    expect(ranking.querySelector("[data-overview-cards]")).toBeNull();
  });

  it("shows the rankings and hides the overview when อันดับ is picked — and back", async () => {
    await renderLoaded();
    expect(screen.queryByRole("heading", { name: "สินค้าขายดี 10 อันดับแรก" })).toBeNull();
    fireEvent.click(tab("อันดับ"));
    expect(tab("อันดับ").getAttribute("aria-selected")).toBe("true");
    expect(tab("ภาพรวม").getAttribute("aria-selected")).toBe("false");
    expect(tab("อันดับ").tabIndex).toBe(0);
    expect(tab("ภาพรวม").tabIndex).toBe(-1);
    expect(screen.getByRole("heading", { name: "สินค้าขายดี 10 อันดับแรก" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "ยอดขายและต้นทุน ปี 2569" })).toBeNull();
    // Hidden, not removed: a role query skips the cards, the document still holds them.
    expect(screen.queryAllByRole("button", { name: /^ยอดขาย ปี 2569/ })).toHaveLength(0);
    expect(document.querySelector("[data-testid='big-cards']")).toBeTruthy();

    fireEvent.click(tab("ภาพรวม"));
    expect(screen.getByRole("heading", { name: "ยอดขายและต้นทุน ปี 2569" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "สินค้าขายดี 10 อันดับแรก" })).toBeNull();
  });

  it("moves with ArrowRight / ArrowLeft (wrapping) and Home / End — the focus and the selection together", async () => {
    await renderLoaded();
    const selected = () => screen.getAllByRole("tab").find((t) => t.getAttribute("aria-selected") === "true")!.textContent?.replace(/\d+$/, "");
    tab("ภาพรวม").focus();
    fireEvent.keyDown(tab("ภาพรวม"), { key: "ArrowRight" });
    expect(selected()).toBe("อันดับ");
    expect(document.activeElement).toBe(tab("อันดับ"));
    fireEvent.keyDown(tab("อันดับ"), { key: "ArrowRight" });
    expect(selected()).toBe("รายการขาย");
    fireEvent.keyDown(tab(/^รายการขาย/), { key: "ArrowRight" });
    expect(selected()).toBe("ภาพรวม");
    expect(document.activeElement).toBe(tab("ภาพรวม"));
    fireEvent.keyDown(tab("ภาพรวม"), { key: "ArrowLeft" });
    expect(selected()).toBe("รายการขาย");
    fireEvent.keyDown(tab(/^รายการขาย/), { key: "ArrowLeft" });
    expect(selected()).toBe("อันดับ");
    fireEvent.keyDown(tab("อันดับ"), { key: "Home" });
    expect(selected()).toBe("ภาพรวม");
    expect(document.activeElement).toBe(tab("ภาพรวม"));
    fireEvent.keyDown(tab("ภาพรวม"), { key: "End" });
    expect(selected()).toBe("รายการขาย");
    expect(document.activeElement).toBe(tab(/^รายการขาย/));
  });

  it("gives the รายการขาย tab the table's count as a small badge — and none when there are no sales", async () => {
    await renderLoaded();
    expect(tab(/^รายการขาย/).querySelector("[data-tab-count]")!.textContent).toBe("3");
    expect(tab("ภาพรวม").querySelector("[data-tab-count]")).toBeNull();
    expect(tab("อันดับ").querySelector("[data-tab-count]")).toBeNull();
  });

  it("shows no count on the tab while the table is empty", async () => {
    vi.mocked(fetch).mockImplementation(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), "http://localhost");
      if (url.pathname === "/api/admin/dashboard") return json(DASHBOARD) as Response;
      return json([]) as Response;
    });
    render(<DashboardPage />);
    await waitFor(() => expect(tableHeading()).toBe("รายการขาย ปี 2569 (0)"));
    expect(screen.getByRole("tab", { name: "รายการขาย" }).querySelector("[data-tab-count]")).toBeNull();
  });

  it("keeps every panel mounted: what was typed in the table's search is still there after a round trip", async () => {
    await renderLoaded();
    const search = () => within(document.getElementById("sales-records-section")!).getByPlaceholderText(/ค้นหาสินค้า/) as HTMLInputElement;
    fireEvent.click(tab(/^รายการขาย/));
    fireEvent.change(search(), { target: { value: "Scale C" } });
    const input = search();
    fireEvent.click(tab("ภาพรวม"));
    fireEvent.click(tab(/^รายการขาย/));
    expect(search()).toBe(input); // the same element — it was never unmounted
    expect(search().value).toBe("Scale C");
  });

  it("draws the load-error box above the panels, not inside one", async () => {
    dashboardFails = true;
    render(<DashboardPage />);
    const box = await screen.findByTestId("dashboard-load-error");
    expect(box.closest("[role='tabpanel']")).toBeNull();
    for (const t of screen.getAllByRole("tab")) {
      const panel = document.getElementById(t.getAttribute("aria-controls")!)!;
      expect(box.compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });
});

// ── A. Every way to the table ───────────────────────────────────────────────

describe("dashboard layout — every way to the table picks รายการขาย and scrolls to it under the bar", () => {
  beforeEach(() => {
    rects = {
      "[data-period-toolbar]": { height: 70, bottom: 70 },
      "#sales-records-section": { top: 900 },
      "#money-chart": { top: 600 },
      "#backlog-section": { top: 1400 },
    };
    (window as unknown as { scrollY: number }).scrollY = 100;
  });
  const recordsSelected = () => tab(/^รายการขาย/).getAttribute("aria-selected") === "true";

  it("the menu's รายการขาย item", async () => {
    await renderLoaded();
    scrollTo.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "หน้าอื่น" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /^รายการขาย/ }));
    expect(recordsSelected()).toBe(true);
    await waitFor(() => expect(scrollTo).toHaveBeenCalled());
    // 100 (scrolled) + 900 (the table's top) - 70 (the bar) is flush; a small gap above that.
    expect(lastScrollTop()).toBeGreaterThan(910);
    expect(lastScrollTop()).toBeLessThan(930);
    expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
  });

  it("a Top 10 row with several bills", async () => {
    await renderLoaded();
    fireEvent.click(tab("อันดับ"));
    scrollTo.mockClear();
    fireEvent.click(screen.getByRole("button", { name: /Scale B/ }));
    expect(recordsSelected()).toBe(true);
    await waitFor(() => expect(scrollTo).toHaveBeenCalled());
    expect(lastScrollTop()).toBeGreaterThan(910);
    expect(lastScrollTop()).toBeLessThan(930);
    expect(document.querySelector("[data-sales-focus]")!.textContent).toContain("เฉพาะสินค้า «Scale B»");
  });

  it("a leaderboard row", async () => {
    await renderLoaded();
    fireEvent.click(tab("อันดับ"));
    scrollTo.mockClear();
    fireEvent.click(screen.getByRole("row", { name: "ดูประวัติการขายของ สมชาย" }));
    expect(recordsSelected()).toBe(true);
    await waitFor(() => expect(scrollTo).toHaveBeenCalled());
    expect(lastScrollTop()).toBeGreaterThan(910);
    expect(document.querySelector("[data-sales-focus]")!.textContent).toContain("เซลล์ «สมชาย»");
  });

  it("the ยอดขาย card and the กำไร card — each shows the period's whole list", async () => {
    await renderLoaded();
    for (const key of ["sales", "profit"] as const) {
      fireEvent.click(tab("อันดับ"));
      fireEvent.click(screen.getByRole("button", { name: /Scale B/ })); // narrows the table…
      fireEvent.click(tab("ภาพรวม"));
      expect(document.querySelector("[data-sales-focus]")).toBeTruthy();
      scrollTo.mockClear();
      fireEvent.click(bigCard(key));
      expect(recordsSelected()).toBe(true);
      await waitFor(() => expect(scrollTo).toHaveBeenCalled());
      expect(lastScrollTop()).toBeGreaterThan(910);
      expect(lastScrollTop()).toBeLessThan(930);
      expect(document.querySelector("[data-sales-focus]")).toBeNull(); // …and the card brings back the period's list
      expect(tableHeading()).toBe("รายการขาย ปี 2569 (3)");
    }
  });

  it("a Top 10 row with ONE bill opens that bill's window and leaves the tab alone", async () => {
    await renderLoaded();
    fireEvent.click(tab("อันดับ"));
    scrollTo.mockClear();
    fireEvent.click(screen.getByRole("button", { name: /Scale C/ }));
    expect(await screen.findByText("รายละเอียดยอดขาย")).toBeTruthy();
    expect(tab("อันดับ").getAttribute("aria-selected")).toBe("true");
    expect(recordsSelected()).toBe(false);
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it("measures the strip, not the bar, on a phone where the bar has no box of its own", async () => {
    rects["[data-period-strip]"] = { height: 90 };
    await renderLoaded();
    (document.querySelector("[data-period-toolbar]") as HTMLElement).style.display = "contents";
    scrollTo.mockClear();
    fireEvent.click(bigCard("sales"));
    await waitFor(() => expect(scrollTo).toHaveBeenCalled());
    // 100 + 900 - 90 = 910 is flush with a 90 px strip; the gap puts it a little above.
    expect(lastScrollTop()).toBeGreaterThan(890);
    expect(lastScrollTop()).toBeLessThan(910);
  });
});

describe("dashboard layout — picking a tab while scrolled", () => {
  beforeEach(() => {
    rects = { "[data-period-toolbar]": { height: 70, bottom: 70 } };
  });

  it("scrolls (instantly) so the panels start just under the bar when the page is scrolled past their top", async () => {
    await renderLoaded();
    rects["[data-dash-panels]"] = { top: -400 };
    (window as unknown as { scrollY: number }).scrollY = 500;
    scrollTo.mockClear();
    fireEvent.click(tab("อันดับ"));
    await waitFor(() => expect(scrollTo).toHaveBeenCalledTimes(1));
    const call = scrollTo.mock.calls[0][0] as { top: number; behavior: string };
    expect(call.behavior).toBe("instant");
    // 500 - 400 - 70 = 30 is flush under the bar; the gap puts it a little above.
    expect(call.top).toBeGreaterThan(10);
    expect(call.top).toBeLessThan(30);
  });

  it("does not scroll when the panels' top is still on screen", async () => {
    await renderLoaded();
    rects["[data-dash-panels]"] = { top: 300 };
    (window as unknown as { scrollY: number }).scrollY = 0;
    scrollTo.mockClear();
    fireEvent.click(tab("อันดับ"));
    fireEvent.click(tab(/^รายการขาย/));
    expect(scrollTo).not.toHaveBeenCalled();
  });
});

// ── B. The cards ────────────────────────────────────────────────────────────

describe("dashboard layout — the four big cards", () => {
  it("are four buttons in a row of their own, each saying where it goes", async () => {
    await renderLoaded();
    const buttons = bigCards().getAllByRole("button");
    expect(buttons).toHaveLength(4);
    for (const b of buttons) expect(b.getAttribute("type")).toBe("button");
    const grid = screen.getByTestId("big-cards");
    expect(grid.className).toContain("grid-cols-2");
    expect(grid.className).toContain("lg:grid-cols-4");

    const sales = within(bigCard("sales"));
    expect(sales.getByText("ยอดขาย ปี 2569")).toBeTruthy();
    expect(sales.getByText("฿150,000").className).toContain("tabular-nums");
    expect(sales.getByText("↑50%").className).toContain("text-emerald-600");
    expect(sales.getByText("จากปีก่อน")).toBeTruthy();
    expect(sales.getByText("ดูรายการขาย ›")).toBeTruthy();

    const profit = within(bigCard("profit"));
    expect(profit.getByText("กำไร ปี 2569")).toBeTruthy();
    expect(profit.getByText("฿30,000")).toBeTruthy();
    expect(profit.getByText("↑100%")).toBeTruthy();
    expect(profit.getByText("ดูรายการขาย ›")).toBeTruthy();
  });

  it("shows เงินเข้าจริง as the sum of the period's `received`, with no change line, and leads to the chart", async () => {
    await renderLoaded();
    const card = bigCard("received");
    const inside = within(card);
    expect(inside.getByText("เงินเข้าจริง")).toBeTruthy();
    expect(inside.getByText("฿4,800")).toBeTruthy();
    expect(inside.getByText("เงินที่เก็บได้จริง ก่อน VAT")).toBeTruthy();
    expect(inside.getByText("ดูกราฟรายรับ ›")).toBeTruthy();
    expect(card.textContent).not.toMatch(/[↑↓→]|จากปีก่อน|จากเดือนก่อน/);
  });

  it("adds `received` in whole satang — a long run of cents leaves no float dust", async () => {
    const odd = { ...DASHBOARD, revenueMonthly: [0.1, 0.2, 0.3, 1234.56].map((received, i) => ({ ...DASHBOARD.revenueMonthly[i], received })) };
    vi.mocked(fetch).mockImplementation(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), "http://localhost");
      if (url.pathname === "/api/admin/dashboard") return json(odd) as Response;
      if (url.pathname === "/api/admin/sales") return json(RECORDS) as Response;
      if (url.pathname === "/api/accounting/sales-orders/backlog") return json(BACKLOG) as Response;
      return json([]) as Response;
    });
    await renderLoaded();
    expect(within(bigCard("received")).getByText("฿1,235")).toBeTruthy(); // 1235.16
  });

  it("shows ยอดรอส่งของ from the backlog, with the late count in red", async () => {
    await renderLoaded();
    const inside = within(bigCard("backlog"));
    expect(inside.getByText("ยอดรอส่งของ")).toBeTruthy();
    expect(inside.getByText("฿2,070")).toBeTruthy();
    expect(inside.getByText("ณ วันนี้ · 2 PO")).toBeTruthy();
    const late = inside.getByText(/ส่งช้า 1/);
    expect(late.className).toMatch(/text-red-/);
    expect(inside.getByText("ดูรายละเอียด ›")).toBeTruthy();
  });

  it("shows the ยอดรอส่งของ card in whole baht like its neighbours, while the section below keeps its satang", async () => {
    backlog = { status: 200, body: { ...BACKLOG, totals: { ...BACKLOG.totals, backlogSatang: 17300049 } } };
    await renderLoaded();
    // 17,300,049 satang = ฿173,000.49: the card rounds it like ยอดขาย / กำไร / เงินเข้าจริง do.
    const inside = within(bigCard("backlog"));
    expect(inside.getByText("฿173,000")).toBeTruthy();
    expect(inside.queryByText(/173,000\.49/)).toBeNull();
    // The section's own figure is exact to the satang.
    const totals = within(screen.getByTestId("backlog-totals"));
    expect(totals.getByText("฿173,000.49")).toBeTruthy();
  });

  it("says nothing about late when none is late", async () => {
    backlog = { status: 200, body: { ...BACKLOG, totals: { ...BACKLOG.totals, lateSatang: 0, lateCount: 0 } } };
    await renderLoaded();
    expect(within(bigCard("backlog")).queryByText(/ส่งช้า/)).toBeNull();
    expect(within(bigCard("backlog")).getByText("ณ วันนี้ · 2 PO")).toBeTruthy();
  });

  it("leads เงินเข้าจริง to the รายรับ & รายจ่าย view and scrolls to the chart", async () => {
    await renderLoaded();
    rects["[data-period-toolbar]"] = { height: 70 };
    rects["#money-chart"] = { top: 600 };
    scrollTo.mockClear();
    expect(screen.getByRole("button", { name: "ยอดขาย & ต้นทุน" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(bigCard("received"));
    expect(screen.getByRole("button", { name: "รายรับ & รายจ่าย" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "ยอดขาย & ต้นทุน" }).getAttribute("aria-pressed")).toBe("false");
    await waitFor(() => expect(scrollTo).toHaveBeenCalled());
    expect(lastScrollTop()).toBeGreaterThan(510);
    expect(lastScrollTop()).toBeLessThan(530);
  });

  it("leads ยอดรอส่งของ to the section below", async () => {
    await renderLoaded();
    rects["[data-period-toolbar]"] = { height: 70 };
    rects["#backlog-section"] = { top: 1400 };
    scrollTo.mockClear();
    fireEvent.click(bigCard("backlog"));
    await waitFor(() => expect(scrollTo).toHaveBeenCalled());
    expect(lastScrollTop()).toBeGreaterThan(1310);
    expect(lastScrollTop()).toBeLessThan(1330);
    expect(document.getElementById("backlog-section")!.getAttribute("data-testid")).toBe("backlog-section");
  });

  it("has three cards on a three-column row when the backlog module answers 404", async () => {
    backlog = { status: 404, body: { error: "ไม่พบหน้านี้" } };
    await renderLoaded();
    expect(bigCards().getAllByRole("button")).toHaveLength(3);
    expect(bigCard("backlog")).toBeNull();
    expect(document.getElementById("backlog-section")).toBeNull();
    const grid = screen.getByTestId("big-cards");
    expect(grid.className).toContain("grid-cols-1");
    expect(grid.className).toContain("sm:grid-cols-3");
    expect(grid.className).not.toContain("lg:grid-cols-4");
  });

  it("has three cards, and never asks for the backlog, with the accounting module off", async () => {
    vi.stubEnv("NODE_ENV", "production");
    await renderLoaded();
    expect(bigCards().getAllByRole("button")).toHaveLength(3);
    expect(backlogCalls).toBe(0);
    expect(document.getElementById("backlog-section")).toBeNull();
  });

  it("says โหลดไม่สำเร็จ on the card when the backlog fails — the card stays a button — and ลองใหม่ asks again", async () => {
    backlog = { status: 503, body: { error: "ฐานข้อมูลไม่ตอบสนอง" } };
    await renderLoaded();
    const card = bigCard("backlog");
    expect(card.tagName).toBe("BUTTON");
    const failed = within(card).getByText("โหลดไม่สำเร็จ");
    expect(failed.className).toMatch(/text-red-/);
    const section = within(document.getElementById("backlog-section")!);
    expect(section.getByRole("alert").textContent).toContain("ฐานข้อมูลไม่ตอบสนอง");
    expect(backlogCalls).toBe(1);

    backlog = { status: 200, body: BACKLOG };
    fireEvent.click(section.getByRole("button", { name: "ลองใหม่" }));
    await waitFor(() => expect(within(bigCard("backlog")).getByText("฿2,070")).toBeTruthy());
    expect(backlogCalls).toBe(2);
    expect(within(document.getElementById("backlog-section")!).getByTestId("backlog-totals")).toBeTruthy();
  });

  it("asks for the backlog exactly ONCE on load — the card and the section share it — and not again when tabs change", async () => {
    await renderLoaded();
    expect(backlogCalls).toBe(1);
    fireEvent.click(tab("อันดับ"));
    fireEvent.click(tab(/^รายการขาย/));
    fireEvent.click(tab("ภาพรวม"));
    fireEvent.click(stepButton("ช่วงก่อนหน้า"));
    await waitFor(() => expect(dashboardCalls).toContainEqual(["year", "2025"]));
    expect(backlogCalls).toBe(1);
  });

  it("shows a skeleton in the backlog card while it loads", async () => {
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    vi.mocked(fetch).mockImplementation(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), "http://localhost");
      if (url.pathname === "/api/accounting/sales-orders/backlog") {
        await held;
        return json(BACKLOG) as Response;
      }
      if (url.pathname === "/api/admin/dashboard") return json(DASHBOARD) as Response;
      return json([]) as Response;
    });
    render(<DashboardPage />);
    await waitFor(() => expect(document.querySelector("[data-overview-cards]")).toBeTruthy());
    const card = bigCard("backlog");
    expect(card.querySelector("[data-backlog-loading]")).toBeTruthy();
    expect(card.querySelector(".animate-pulse")).toBeTruthy();
    release();
    await waitFor(() => expect(within(bigCard("backlog")).getByText("฿2,070")).toBeTruthy());
  });
});

describe("dashboard layout — the loading skeleton", () => {
  it("is four big and five small cards while the figures load", async () => {
    let release!: () => void;
    dashboardGate = new Promise<void>((r) => (release = r));
    render(<DashboardPage />);
    expect(document.querySelectorAll("[data-skeleton-card='big']")).toHaveLength(4);
    expect(document.querySelectorAll("[data-skeleton-card='small']")).toHaveLength(5);
    release();
    await waitFor(() => expect(document.querySelector("[data-overview-cards]")).toBeTruthy());
    expect(document.querySelectorAll("[data-skeleton-card]")).toHaveLength(0);
  });

  it("is three big cards when there will be no backlog card", async () => {
    vi.stubEnv("NODE_ENV", "production");
    dashboardGate = new Promise<void>(() => {});
    render(<DashboardPage />);
    expect(document.querySelectorAll("[data-skeleton-card='big']")).toHaveLength(3);
    expect(document.querySelectorAll("[data-skeleton-card='small']")).toHaveLength(5);
  });

  it("drops to three big when the module answers 404 while the figures still load", async () => {
    backlog = { status: 404, body: {} };
    dashboardGate = new Promise<void>(() => {});
    render(<DashboardPage />);
    await waitFor(() => expect(document.querySelectorAll("[data-skeleton-card='big']")).toHaveLength(3));
  });
});

describe("dashboard layout — the five small cards", () => {
  it("keep the same figures and change lines, smaller, and are not buttons", async () => {
    await renderLoaded();
    const grid = screen.getByTestId("small-cards");
    expect(grid.className).toContain("grid-cols-2");
    expect(grid.className).toContain("sm:grid-cols-3");
    expect(grid.className).toContain("lg:grid-cols-5");
    expect(smallCards().queryAllByRole("button")).toHaveLength(0);
    const card = (label: string) => smallCards().getByText(label).closest("div.rounded-2xl") as HTMLElement;
    expect(grid.children).toHaveLength(5);

    expect(within(card("ต้นทุนและรายจ่ายรวม")).getByText("฿60,000")).toBeTruthy();
    expect(within(card("ต้นทุนและรายจ่ายรวม")).getByText("↑50%").className).toContain("text-red-500");
    expect(within(card("อัตรากำไร")).getByText("20%")).toBeTruthy();
    expect(within(card("อัตรากำไร")).getByText("↑5 จุด")).toBeTruthy();
    expect(within(card("จำนวนดีล")).getByText("3")).toBeTruthy();
    expect(within(card("จำนวนดีล")).getByText("↑50%").className).toContain("text-emerald-600");
    expect(within(card("ลูกค้าใหม่")).getByText("2")).toBeTruthy();
    expect(within(card("ลูกค้าใหม่")).getByText("↓50%").className).toContain("text-red-500");
    expect(within(card("อัตราปิดการขาย")).getByText("50%")).toBeTruthy();
    expect(within(card("อัตราปิดการขาย")).getByText("↑10 จุด")).toBeTruthy();
    expect(within(card("อัตราปิดการขาย")).getByText("ดีล ÷ ใบเสนอราคา")).toBeTruthy();
    for (const label of ["ต้นทุนและรายจ่ายรวม", "อัตรากำไร", "จำนวนดีล", "ลูกค้าใหม่", "อัตราปิดการขาย"]) {
      expect(card(label).className, label).toContain("p-4");
      expect(card(label).className, label).not.toContain("p-5");
    }
    expect(within(card("อัตรากำไร")).getByText("20%").className).toContain("text-xl");
  });
});

// ── C. One chart with a switch ──────────────────────────────────────────────

describe("dashboard layout — the money chart and its switch", () => {
  const NOTE_LINES = [
    "“ยอดขาย” (มุมมอง ยอดขาย & ต้นทุน) — ใบแจ้งหนี้ที่ออกแล้ว นับตามวันที่ออกใบ",
    "“รายรับ” (มุมมอง รายรับ & รายจ่าย) — เงินที่เก็บได้จริง นับตามวันที่รับเงิน ก่อน VAT นับรวมส่วนที่ลูกค้าหัก ณ ที่จ่าย รวมเงินมัดจำ และหักเงินที่คืนลูกค้า ใบที่ยังไม่ได้เก็บเงินจึงยังไม่นับ",
    "“ต้นทุนสินค้า” (มุมมอง ยอดขาย & ต้นทุน) — ต้นทุนทั้งหมดที่กรอกไว้ในยอดขาย (ราคาทุนสินค้า ค่ารถ ค่าขนส่ง ค่าคอมมิชชั่น ฯลฯ)",
    "“รายจ่าย” (มุมมอง รายรับ & รายจ่าย) — ต้นทุนสินค้า รวมกับรายจ่ายบริษัท (ค่าเช่า เงินเดือน ค่าน้ำ-ค่าไฟ)",
    "ตัวเลขสองมุมมองจึงไม่เท่ากันเป็นปกติ",
  ];
  function expectNote(note: HTMLElement) {
    expect(within(note).getByRole("heading", { name: "หมายเหตุ" })).toBeTruthy();
    const items = within(within(note).getByRole("list")).getAllByRole("listitem");
    expect(items.map((li) => li.textContent)).toEqual(NOTE_LINES);
    // Always on screen: nothing hides, clips or folds it, here or on the way up to the panel.
    for (let el: HTMLElement | null = note; el && el !== document.body; el = el.parentElement) {
      if (el.getAttribute("role") === "tabpanel") break;
      expect(el.hasAttribute("hidden"), el.tagName).toBe(false);
      for (const token of el.className.split(/\s+/)) {
        expect(token === "hidden" || token === "sm:block" || token.startsWith("truncate"), `${el.tagName} ${token}`).toBe(false);
      }
    }
    for (const li of items) expect(li.className).not.toMatch(/hidden|truncate/);
    const swatches = items.map((li) => (li.querySelector("[aria-hidden='true']") as HTMLElement | null)?.style.backgroundColor ?? null);
    expect(swatches).toEqual([rgb(MONEY_IN), rgb(MONEY_IN), rgb(COST), rgb(EXPENSE), null]);
  }
  const chartCard = () => document.getElementById("money-chart") as HTMLElement;
  const dataKeys = () => new Set(chartProbe.bars.map((b) => b.dataKey));
  const lastTooltipText = () => {
    const content = chartProbe.tooltips[chartProbe.tooltips.length - 1];
    const row = { period: "2026-01", name: "ม.ค.", revenue: 1000, received: 400, cost: 300, expense: 700 };
    const { container, unmount } = render(<>{content({ active: true, payload: [{ payload: row }], label: "ม.ค." })}</>);
    const text = container.textContent ?? "";
    unmount();
    return text;
  };

  it("is ONE chart card with a two-button switch, ยอดขาย & ต้นทุน first and pressed", async () => {
    await renderLoaded();
    expect(chartCard().querySelectorAll(".recharts-wrapper")).toHaveLength(1);
    const group = within(chartCard()).getByRole("group", { name: "มุมมองกราฟ" });
    const buttons = within(group).getAllByRole("button");
    expect(buttons.map((b) => b.textContent)).toEqual(["ยอดขาย & ต้นทุน", "รายรับ & รายจ่าย"]);
    expect(buttons.map((b) => b.getAttribute("aria-pressed"))).toEqual(["true", "false"]);
    expect(within(chartCard()).getByRole("heading", { name: "ยอดขายและต้นทุน ปี 2569" })).toBeTruthy();
    expect(dataKeys()).toEqual(new Set(["cost", "revenue"]));
    const fills = Object.fromEntries(chartProbe.bars.map((b) => [String(b.dataKey), b.fill]));
    expect(fills).toEqual({ cost: COST, revenue: MONEY_IN });
    expect(lastTooltipText()).toContain("ยอดขาย: ฿1,000.00");
    expect(lastTooltipText()).toContain("ต้นทุนสินค้า: ฿300.00");
    expect(lastTooltipText()).not.toContain("400.00");
    await waitFor(() => {
      const words = Array.from(chartCard().querySelectorAll(".recharts-legend-item-text")).map((e) => e.textContent);
      expect(words).toEqual(expect.arrayContaining(["ยอดขาย", "ต้นทุนสินค้า"]));
      expect(words).not.toContain("รายรับ");
    });
  });

  it("switches to รายรับ & รายจ่าย: its heading, its bars, its tooltip and its legend — still one chart", async () => {
    await renderLoaded();
    chartProbe.bars.length = 0;
    chartProbe.tooltips.length = 0;
    fireEvent.click(within(chartCard()).getByRole("button", { name: "รายรับ & รายจ่าย" }));
    const group = within(chartCard()).getByRole("group", { name: "มุมมองกราฟ" });
    expect(within(group).getAllByRole("button").map((b) => b.getAttribute("aria-pressed"))).toEqual(["false", "true"]);
    expect(within(chartCard()).getByRole("heading", { name: "รายรับและรายจ่าย ปี 2569" })).toBeTruthy();
    expect(within(chartCard()).queryByRole("heading", { name: "ยอดขายและต้นทุน ปี 2569" })).toBeNull();
    expect(chartCard().querySelectorAll(".recharts-wrapper")).toHaveLength(1);
    expect(dataKeys()).toEqual(new Set(["expense", "received"]));
    const fills = Object.fromEntries(chartProbe.bars.map((b) => [String(b.dataKey), b.fill]));
    expect(fills).toEqual({ expense: EXPENSE, received: MONEY_IN });
    expect(lastTooltipText()).toContain("รายรับ: ฿400.00");
    expect(lastTooltipText()).toContain("รายจ่าย: ฿700.00");
    expect(lastTooltipText()).not.toContain("1,000.00");
    await waitFor(() => {
      const words = Array.from(chartCard().querySelectorAll(".recharts-legend-item-text")).map((e) => e.textContent);
      expect(words).toEqual(expect.arrayContaining(["รายรับ", "รายจ่าย"]));
      expect(words).not.toContain("ยอดขาย");
    });
  });

  it("keeps the year-only toggle beside the switch, and the chosen view when the period steps", async () => {
    await renderLoaded();
    expect(within(chartCard()).getByRole("group", { name: "แบ่งแท่งกราฟ" })).toBeTruthy();
    fireEvent.click(within(chartCard()).getByRole("button", { name: "รายรับ & รายจ่าย" }));
    fireEvent.click(stepButton("ช่วงก่อนหน้า"));
    await waitFor(() => expect(within(chartCard()).getByRole("heading", { name: "รายรับและรายจ่าย ปี 2568" })).toBeTruthy());
    expect(within(chartCard()).getByRole("button", { name: "รายรับ & รายจ่าย" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("keeps the note — five lines with the new pointers — on screen in both views", async () => {
    await renderLoaded();
    expectNote(screen.getByTestId("chart-note"));
    expect(chartCard().contains(screen.getByTestId("chart-note"))).toBe(true);
    fireEvent.click(within(chartCard()).getByRole("button", { name: "รายรับ & รายจ่าย" }));
    expectNote(screen.getByTestId("chart-note"));
    expect(document.body.textContent).not.toContain("สองกราฟ");
    expect(document.body.textContent).not.toMatch(/\(กราฟบน\)|\(กราฟล่าง\)/);
  });

  it("keeps the note while the figures load and after they failed", async () => {
    dashboardGate = new Promise<void>(() => {});
    const first = render(<DashboardPage />);
    expect(document.querySelector("[data-overview-cards]")).toBeNull();
    expectNote(screen.getByTestId("chart-note"));
    first.unmount();

    dashboardGate = null;
    dashboardFails = true;
    render(<DashboardPage />);
    await screen.findByTestId("dashboard-load-error");
    expectNote(screen.getByTestId("chart-note"));
    fireEvent.click(within(chartCard()).getByRole("button", { name: "รายรับ & รายจ่าย" }));
    expectNote(screen.getByTestId("chart-note"));
    expect(within(chartCard()).getByText("โหลดไม่สำเร็จ")).toBeTruthy();
  });
});

// ── D. The period bar ───────────────────────────────────────────────────────

describe("dashboard layout — the sticky period bar", () => {
  const bar = () => document.querySelector("[data-period-toolbar]") as HTMLElement;
  const strip = () => bar().querySelector("[data-period-strip]") as HTMLElement;

  it("is sticky from sm up, has no box of its own below it, and pins only its strip on a phone", async () => {
    await renderLoaded();
    const tokens = bar().className.split(/\s+/);
    expect(tokens).toEqual(expect.arrayContaining(["sm:sticky", "sm:top-0", "sm:z-30", "max-sm:contents"]));
    expect(strip().className.split(/\s+/)).toEqual(expect.arrayContaining(["max-sm:sticky", "max-sm:top-0", "max-sm:z-30"]));
    // Both carry the same soft ground, so the page does not show through.
    expect(bar().className).toContain("bg-gray-50/95");
    expect(strip().className).toContain("bg-gray-50/95");
  });

  it("holds the period controls AND the tabs, one copy of each", async () => {
    await renderLoaded();
    const inside = within(bar());
    expect(inside.getAllByRole("button", { name: "รายปี" })).toHaveLength(1);
    expect(inside.getAllByRole("button", { name: "ปีนี้" })).toHaveLength(1);
    expect(inside.getAllByRole("button", { name: "ปี 2569" })).toHaveLength(1);
    expect(inside.getAllByRole("tablist")).toHaveLength(1);
    expect(strip().contains(inside.getByRole("tablist"))).toBe(true);
    expect(screen.getAllByRole("button", { name: "รายปี" })).toHaveLength(1);
    // The full ◀ ▶ and the compact pair are told apart by data-compact-step.
    expect(bar().querySelectorAll("button[aria-label='ช่วงก่อนหน้า']")).toHaveLength(2);
    expect(bar().querySelectorAll("button[aria-label='ช่วงถัดไป']")).toHaveLength(2);
    expect(bar().querySelectorAll("[data-compact-step]")).toHaveLength(2);
    expect(strip().querySelectorAll("[data-compact-step]")).toHaveLength(2);
  });

  it("has a compact ◀ label ▶ line for a phone, hidden from sm up, that steps like the full pair", async () => {
    await renderLoaded();
    const compactBack = strip().querySelector("[data-compact-step][aria-label='ช่วงก่อนหน้า']") as HTMLButtonElement;
    const compactNext = strip().querySelector("[data-compact-step][aria-label='ช่วงถัดไป']") as HTMLButtonElement;
    const line = compactBack.parentElement as HTMLElement;
    expect(line.className).toContain("sm:hidden");
    expect(line.contains(compactNext)).toBe(true);
    expect(within(line).getByText("ปี 2569")).toBeTruthy();
    // Same disabled rules: nothing after the current period.
    expect(compactNext.disabled).toBe(true);
    expect(compactBack.disabled).toBe(false);
    expect(stepButton("ช่วงถัดไป")).toBeDisabled();

    fireEvent.click(compactBack);
    await waitFor(() => expect(dashboardCalls[dashboardCalls.length - 1]).toEqual(["year", "2025"]));
    expect(within(line).getByText("ปี 2568")).toBeTruthy();
    expect(screen.getByText(/^ภาพรวมปี 2568/)).toBeTruthy();
    expect(compactNext.disabled).toBe(false);
    expect(stepButton("ช่วงถัดไป")).not.toBeDisabled();
    fireEvent.click(compactNext);
    await waitFor(() => expect(dashboardCalls[dashboardCalls.length - 1]).toEqual(["year", "2026"]));
    expect(within(line).getByText("ปี 2569")).toBeTruthy();
    expect(compactNext.disabled).toBe(true);
  });

  it("stops the compact ◀ at the oldest year, like the full one", async () => {
    await renderLoaded();
    const compactBack = strip().querySelector("[data-compact-step][aria-label='ช่วงก่อนหน้า']") as HTMLButtonElement;
    for (let i = 0; i < 4; i++) fireEvent.click(compactBack);
    await waitFor(() => expect(dashboardCalls[dashboardCalls.length - 1]).toEqual(["year", "2022"]));
    expect(compactBack.disabled).toBe(true);
    expect(stepButton("ช่วงก่อนหน้า")).toBeDisabled();
  });

  it("drops the white card's own ◀ ▶ on a phone — the pinned strip's pair is the phone's only one — and keeps them from sm up", async () => {
    await renderLoaded();
    for (const name of ["ช่วงก่อนหน้า", "ช่วงถัดไป"] as const) {
      const full = stepButton(name);
      const tokens = full.className.split(/\s+/);
      expect(tokens).toContain("max-sm:hidden");
      // No sm: or base `hidden`: it is still there from sm up.
      expect(tokens).not.toContain("hidden");
      expect(tokens.some((t) => t.startsWith("sm:hidden"))).toBe(false);
      // The grid-order classes only mattered while it was shown on a phone.
      expect(tokens.some((t) => t.startsWith("max-sm:order-") || t.startsWith("max-sm:justify-self-"))).toBe(false);

      const compact = strip().querySelector(`[data-compact-step][aria-label='${name}']`) as HTMLElement;
      expect(compact.className.split(/\s+/)).not.toContain("max-sm:hidden");
    }
  });

  it("lays the phone card out as: type picker + jump-to-now, then the value pickers across both columns", async () => {
    await renderLoaded();
    const card = stepButton("ช่วงก่อนหน้า").parentElement as HTMLElement;
    const cardTokens = card.className.split(/\s+/);
    expect(cardTokens).toContain("max-sm:grid");
    expect(cardTokens).toContain("max-sm:grid-cols-[minmax(0,1fr)_auto]");
    expect(cardTokens).not.toContain("max-sm:grid-cols-[auto_minmax(0,1fr)_auto]");

    // Row 1: the type picker takes the flexible column (no longer both), the button is the auto one.
    const typePicker = card.firstElementChild as HTMLElement;
    expect(within(typePicker).getByRole("button", { name: "รายปี" })).toBeTruthy();
    const typeTokens = typePicker.className.split(/\s+/);
    expect(typeTokens).toContain("max-sm:order-1");
    expect(typeTokens).toContain("max-sm:w-full");
    expect(typeTokens).not.toContain("max-sm:col-span-2");
    const jump = within(card).getByRole("button", { name: "ปีนี้" });
    expect(jump.className.split(/\s+/)).toContain("max-sm:order-2");

    // Row 2: the value picker(s), whichever period type is chosen.
    const pickers = () => Array.from(card.children).filter((c) => c.className.split(/\s+/).includes("max-sm:order-4")) as HTMLElement[];
    expect(pickers()).toHaveLength(1);
    expect(pickers()[0].className.split(/\s+/)).toContain("max-sm:col-span-2");
    expect(within(pickers()[0]).getByRole("button", { name: "ปี 2569" })).toBeTruthy();

    for (const [typeName, optionName, expectedCall] of [
      ["รายปี", "รายเดือน", ["month", "2026-10"]],
      ["รายเดือน", "รายไตรมาส", ["quarter", "2026-Q4"]],
    ] as const) {
      fireEvent.click(screen.getByRole("button", { name: typeName }));
      const options = screen.getAllByRole("button", { name: optionName });
      fireEvent.click(options[options.length - 1]);
      await waitFor(() => expect(dashboardCalls[dashboardCalls.length - 1]).toEqual(expectedCall));
      expect(pickers()).toHaveLength(1);
      expect(pickers()[0].className.split(/\s+/)).toContain("max-sm:col-span-2");
    }
  });

  it("still steps from the card's own ◀ ▶ (a phone hides them with CSS; both pairs stay in the page)", async () => {
    await renderLoaded();
    fireEvent.click(stepButton("ช่วงก่อนหน้า"));
    await waitFor(() => expect(dashboardCalls[dashboardCalls.length - 1]).toEqual(["year", "2025"]));
    fireEvent.click(stepButton("ช่วงถัดไป"));
    await waitFor(() => expect(dashboardCalls[dashboardCalls.length - 1]).toEqual(["year", "2026"]));
  });

  it("names the compact line's period in months too", async () => {
    await renderLoaded();
    fireEvent.click(screen.getByRole("button", { name: "รายปี" }));
    const options = screen.getAllByRole("button", { name: "รายเดือน" });
    fireEvent.click(options[options.length - 1]);
    await waitFor(() => expect(dashboardCalls[dashboardCalls.length - 1]).toEqual(["month", "2026-10"]));
    const compactBack = strip().querySelector("[data-compact-step][aria-label='ช่วงก่อนหน้า']") as HTMLElement;
    expect(within(compactBack.parentElement as HTMLElement).getByText("เดือน ต.ค. 2569")).toBeTruthy();
  });
});

// ── E. The header on a phone ────────────────────────────────────────────────

describe("dashboard layout — the Excel button on a phone", () => {
  it("shows only its icon below sm: the word is screen-reader text that comes back from sm up, the name stays Excel", async () => {
    await renderLoaded();
    const excel = screen.getByRole("button", { name: "Excel" });
    expect(excel.getAttribute("title")).toBe("ส่งออกรายการขายที่ตารางแสดงเป็นไฟล์ Excel");
    expect(excel.querySelector("svg")!.getAttribute("aria-hidden")).toBe("true");
    const word = within(excel).getByText("Excel");
    expect(word.className.split(/\s+/)).toEqual(expect.arrayContaining(["sr-only", "sm:not-sr-only"]));
  });

  it("is a 40 px square below sm — and the header's button row has the tighter gap — so the hub button, หน้าอื่น and Excel fit one row", async () => {
    await renderLoaded();
    const excel = screen.getByRole("button", { name: "Excel" });
    const tokens = excel.className.split(/\s+/);
    // Below sm: square, no side padding, the icon centred. From sm up it keeps its padding and word.
    expect(tokens).toEqual(expect.arrayContaining(["h-[40px]", "max-sm:w-10", "max-sm:px-0", "max-sm:justify-center", "px-4"]));
    // The row it sits in: gap-2 on a phone, the old gap-3 from sm up (never a bare gap-3).
    const row = excel.parentElement as HTMLElement;
    const rowTokens = row.className.split(/\s+/);
    expect(rowTokens).toEqual(expect.arrayContaining(["gap-2", "sm:gap-3"]));
    expect(rowTokens).not.toContain("gap-3");
    // It is the row with หน้าอื่น in it.
    expect(within(row).getByRole("button", { name: /หน้าอื่น/ })).toBeTruthy();
  });

  it("is named กำลังส่งออก… while it writes", async () => {
    vi.mocked(downloadExcel).mockImplementation(() => new Promise<void>(() => {}));
    await renderLoaded();
    fireEvent.click(screen.getByRole("button", { name: "Excel" }));
    const busy = await screen.findByRole("button", { name: "กำลังส่งออก…" });
    expect(within(busy).getByText("กำลังส่งออก…").className).toContain("sr-only");
    expect(busy).toBeDisabled();
  });
});
