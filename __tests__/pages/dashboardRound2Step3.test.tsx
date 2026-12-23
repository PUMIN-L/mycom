/**
 * /dashboard — round 2, step 3 ("ใช้สะดวกขึ้น"), through the real page:
 *
 *  A. the address keeps the period and the tab (`?period=&value=&tab=`), read
 *     ONCE on mount (the first request is already for the address's period),
 *     written with replaceState on every change, every other parameter kept;
 *  B. the sales table sorts by วันที่, ยอดรวม, กำไร, อัตรากำไร;
 *  C. a six-month trend line in the three big cards (ยอดขาย, เงินเข้าจริง, กำไร);
 *  D. a second change line "จากเดือนเดียวกันปีก่อน" on ยอดขาย and กำไร (month, quarter);
 *  E. the table on a phone: a minimum width, so it scrolls sideways.
 *
 * The page "now" is 10 Dec 2026 (Bangkok), so 2026-11 is a month it offers.
 */
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cloneElement, useInsertionEffect, type ReactElement } from "react";
import { renderToString } from "react-dom/server";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/dashboard",
  // What the real hook gives: the address as it is now (AutoEditHandler reads ?edit= from it).
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
vi.mock("recharts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("recharts")>();
  return {
    ...actual,
    ResponsiveContainer: ({ children }: { children: ReactElement }) => cloneElement(children, { width: 800, height: 280 } as never),
  };
});
vi.mock("@/app/lib/xlsxExport", () => ({ downloadExcel: vi.fn(async () => {}) }));

import DashboardPage from "@/app/dashboard/page";
import { downloadExcel } from "@/app/lib/xlsxExport";

// ── Fixtures ────────────────────────────────────────────────────────────────

const base = {
  salespersonId: "sp1", salespersonName: "สมชาย", customerId: "c1", customerName: "คุณเอ", companyId: "co1", companyName: "บริษัท เอ",
  categoryId: null, qty: 1, unitPrice: "1000.00", saleType: "service",
  quotationRef: "", poRef: "PO", deliveryRef: "", invoiceRef: "", receiptRef: "",
  warrantyStartDate: null, warrantyEndDate: null, equipmentId: null, note: "", createdAt: "",
};
const sale = (id: string, saleDate: string, total: number, cost: number) => ({
  ...base, id, saleDate, totalAmount: `${total}.00`, costAmount: `${cost}.00`, productId: `p-${id}`, productName: `P-${id}`,
  lineItems: [{ productId: `p-${id}`, productName: `P-${id}` }],
});
/**
 * Twelve sales, newest first — as the API sends them (ORDER BY saleDate DESC):
 *   D 20 Nov  5000 / 5500  a loss: profit -500, margin -10
 *   B 15 Oct  2000 / 1990  profit 10,   margin 1
 *   A  5 Oct  3000 / 400   profit 2600, margin 87
 *   C 10 Sep  1500 / 0     no cost typed yet: profit 1500, NO margin (a badge)
 *   E  1 Aug   800 / 100   profit 700,  margin 88
 *   F1…F7 7…1 Jul   100i / 50i   profit 50i, margin 50 (all equal)
 */
const RECORDS = [
  sale("D", "2026-11-20", 5000, 5500),
  sale("B", "2026-10-15", 2000, 1990),
  sale("A", "2026-10-05", 3000, 400),
  sale("C", "2026-09-10", 1500, 0),
  sale("E", "2026-08-01", 800, 100),
  ...Array.from({ length: 7 }, (_, k) => sale(`F${k + 1}`, `2026-07-0${7 - k}`, 100 * (k + 1), 50 * (k + 1))),
];
const NEWEST_FIRST = RECORDS.map((r) => r.id);

const top = (id: string, name: string, deals: number) => ({ id, name, revenue: 1000, qty: 1, deals, percentage: 10 });
const figures = (revenue: number, cost: number, profit: number) => ({ revenue, cost, profit, deals: 3, newCustomers: 2, quotations: 6 });
const monthRow = (period: string, i: number) => ({
  period, revenue: 1000 * (i + 1), received: 400 * (i + 1), deals: 1, cost: 300, expense: 700, profit: 100 * (i + 1) - 250, margin: 0,
});
/** Six months, July–December. Profit goes from a loss (-150) to 350. */
const TREND = ["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"].map(monthRow);
const ZERO_TREND = TREND.map((r) => ({ ...r, revenue: 0, received: 0, profit: 0, cost: 0, expense: 0 }));

const DASHBOARD = {
  overview: {
    // ยอดขาย 150,000 against 100,000 before (↑50%) and 125,000 a year ago (↑20%);
    // กำไร 30,000 against 15,000 before (↑100%) and 40,000 a year ago (↓25%).
    currentPeriod: figures(150000, 60000, 30000),
    previousPeriod: figures(100000, 40000, 15000),
    sameLastYear: figures(125000, 70000, 40000) as ReturnType<typeof figures> | null,
    expiringWarranties: 0,
    periodLabel: "ปี 2026",
  },
  revenueMonthly: TREND,
  revenueQuarterly: [],
  revenueByCategory: [],
  trend: TREND,
  topProducts: [top("p-B", "P-B", 1)],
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
let dashboardCalls: Array<[string, string]>;
/** The "from" of every request the customer-POs chart made. */
let orderCalls: string[];
let dashboardGate: Promise<void> | null;
let dashboardFails: boolean;
let trendBody: typeof TREND;
let lastYearOf: (type: string) => ReturnType<typeof figures> | null;
let replaceSpy: ReturnType<typeof vi.spyOn>;
let pushSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-10T05:00:00Z"));
  vi.mocked(downloadExcel).mockReset();
  dashboardCalls = [];
  orderCalls = [];
  dashboardGate = null;
  dashboardFails = false;
  trendBody = TREND;
  lastYearOf = (type) => (type === "year" ? null : DASHBOARD.overview.sameLastYear);
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input), "http://localhost");
    if (url.pathname === "/api/admin/dashboard") {
      const type = url.searchParams.get("periodType") ?? "";
      dashboardCalls.push([type, url.searchParams.get("periodValue") ?? ""]);
      if (dashboardGate) await dashboardGate;
      if (dashboardFails) return { ok: false, status: 500, json: async () => ({}) };
      return json({ ...DASHBOARD, trend: trendBody, overview: { ...DASHBOARD.overview, sameLastYear: lastYearOf(type) } });
    }
    if (url.pathname === "/api/admin/sales") return json(RECORDS);
    if (url.pathname === "/api/accounting/sales-orders/backlog") return json(BACKLOG);
    if (url.pathname === "/api/accounting/sales-orders/by-date") {
      orderCalls.push(url.searchParams.get("from") ?? "");
      return json({ days: [] });
    }
    const one = RECORDS.find((r) => url.pathname === `/api/admin/sales/${r.id}`);
    if (one) return json(one);
    if (/^\/api\/admin\/sales\/[^/]+\/(costs|items)$/.test(url.pathname)) return json({ items: [] });
    return json([]);
  }));
});

afterEach(() => {
  replaceSpy?.mockRestore();
  pushSpy?.mockRestore();
  window.history.replaceState(null, "", "/");
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Open /dashboard with `search` already in the address, as a reload would find it. */
function renderAt(search = "") {
  // (a test may open the page more than once: start from fresh spies)
  replaceSpy?.mockRestore();
  pushSpy?.mockRestore();
  window.history.replaceState(null, "", `/dashboard${search}`);
  replaceSpy = vi.spyOn(window.history, "replaceState");
  pushSpy = vi.spyOn(window.history, "pushState");
  return render(<DashboardPage />);
}
const overviewShown = () => waitFor(() => expect(document.querySelector("[data-overview-cards]")).toBeTruthy());
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 20));
async function loaded() {
  await overviewShown();
  await waitFor(() => expect(document.querySelector("[data-backlog-loading]")).toBeNull());
  await settle();
}
const tab = (name: string | RegExp) => screen.getByRole("tab", { name });
const bigCard = (key: "sales" | "received" | "profit" | "backlog") => document.querySelector(`[data-big-card="${key}"]`) as HTMLElement;
const stepButton = (name: "ช่วงก่อนหน้า" | "ช่วงถัดไป") =>
  screen.getAllByRole("button", { name }).find((b) => !b.hasAttribute("data-compact-step")) as HTMLElement;
const searchNow = () => new URLSearchParams(window.location.search);

// ── A. The address ──────────────────────────────────────────────────────────

describe("dashboard address — reading it on arrival", () => {
  it("asks for the address's period in the FIRST request — and only once (no default-period request first)", async () => {
    renderAt("?period=month&value=2026-11");
    await loaded();
    expect(dashboardCalls).toEqual([["month", "2026-11"]]);
    expect(screen.getByText("ภาพรวมเดือน พ.ย. 2026")).toBeTruthy();
    // Nothing was changed, so nothing is written: the address is left as it was.
    expect(replaceSpy).not.toHaveBeenCalled();
    expect(window.location.search).toBe("?period=month&value=2026-11");
  });

  it("reads a quarter and a year too", async () => {
    const quarter = renderAt("?period=quarter&value=2026-Q3");
    await loaded();
    expect(dashboardCalls).toEqual([["quarter", "2026-Q3"]]);
    expect(screen.getByText("ภาพรวมไตรมาส 3 ปี 2026")).toBeTruthy();
    quarter.unmount();

    dashboardCalls = [];
    renderAt("?period=year&value=2025");
    await loaded();
    expect(dashboardCalls).toEqual([["year", "2025"]]);
    expect(screen.getByText("ภาพรวมปี 2025")).toBeTruthy();
  });

  it("opens the tab the address names", async () => {
    renderAt("?tab=records");
    await loaded();
    expect(tab(/^รายการขาย/).getAttribute("aria-selected")).toBe("true");
    expect(tab("ภาพรวม").getAttribute("aria-selected")).toBe("false");
    expect(document.getElementById("dash-panel-records")!.hasAttribute("hidden")).toBe(false);
    expect(document.getElementById("dash-panel-overview")!.hasAttribute("hidden")).toBe(true);
    // The period it did not name is today's year, asked for once.
    expect(dashboardCalls).toEqual([["year", "2026"]]);
    expect(replaceSpy).not.toHaveBeenCalled();
  });

  it("opens อันดับ for ?tab=ranking, and ภาพรวม for ?tab=overview", async () => {
    const ranking = renderAt("?tab=ranking");
    await loaded();
    expect(tab("อันดับ").getAttribute("aria-selected")).toBe("true");
    ranking.unmount();

    renderAt("?tab=overview");
    await loaded();
    expect(tab("ภาพรวม").getAttribute("aria-selected")).toBe("true");
  });

  it("ignores a bad period or tab: today's year, ภาพรวม, no error shown, and the address is left as it is", async () => {
    for (const bad of [
      "?period=week&value=2026-11",
      "?value=2026-11",
      "?period=month&value=2027-02",
      "?period=year&value=2010",
      "?tab=settings",
    ]) {
      dashboardCalls = [];
      const view = renderAt(bad);
      await loaded();
      const expected = bad.startsWith("?period=month") ? ["month", "2026-12"] : ["year", "2026"];
      expect(dashboardCalls, bad).toEqual([expected]);
      expect(tab("ภาพรวม").getAttribute("aria-selected"), bad).toBe("true");
      expect(screen.queryByTestId("dashboard-load-error"), bad).toBeNull();
      expect(replaceSpy, bad).not.toHaveBeenCalled();
      expect(window.location.search, bad).toBe(bad);
      view.unmount();
    }
  });

  it("a period with a bad value opens that type's current period; a good tab beside a bad period still opens", async () => {
    renderAt("?period=quarter&value=2026-Q9&tab=records");
    await loaded();
    expect(dashboardCalls).toEqual([["quarter", "2026-Q4"]]);
    expect(tab(/^รายการขาย/).getAttribute("aria-selected")).toBe("true");
  });

  it("hydrates a prerendered page without a mismatch, then opens the address's view with ONE request", async () => {
    window.history.replaceState(null, "", "/dashboard?period=month&value=2026-11&tab=records");
    // What the server sends: it has no address, so this is the default view…
    const html = renderToString(<DashboardPage />);
    expect(html).toContain("ปี 2026");
    expect(html).not.toContain("พ.ย.");
    expect(dashboardCalls).toEqual([]);
    const container = document.body.appendChild(document.createElement("div"));
    container.innerHTML = html;
    const problems = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      // …which the browser hydrates, and only then applies the address.
      replaceSpy = vi.spyOn(window.history, "replaceState");
      render(<DashboardPage />, { container, hydrate: true });
      await loaded();
      expect(problems.mock.calls.flat().join(" ")).not.toMatch(/hydrat|did not match|server rendered/i);
    } finally {
      problems.mockRestore();
    }
    expect(dashboardCalls).toEqual([["month", "2026-11"]]);
    // The customer-POs chart waits for the address too: no request for the default year first.
    expect(orderCalls).toEqual(["2026-11-01"]);
    expect(screen.getByText("ภาพรวมเดือน พ.ย. 2026")).toBeTruthy();
    expect(tab(/^รายการขาย/).getAttribute("aria-selected")).toBe("true");
    expect(replaceSpy).not.toHaveBeenCalled();
  });

  it("a CLIENT navigation into /dashboard: the first render still sees the OLD page's address, so the new one is read once Next has written it", async () => {
    // Coming from another page by a next/link: the address is still the old page's
    // while the new page renders for the first time…
    window.history.replaceState(null, "", "/adminpanel?tab=companies");
    // …because Next writes the new URL (HistoryUpdater) in an INSERTION effect, i.e.
    // during commit. This sibling, placed before the page, does the same.
    function NextWritesTheAddress() {
      useInsertionEffect(() => {
        window.history.replaceState(null, "", "/dashboard?period=month&value=2026-09&tab=records");
      }, []);
      return null;
    }
    render(
      <>
        <NextWritesTheAddress />
        <DashboardPage />
      </>,
    );
    await loaded();
    // One request, and it is for the address the link named — never the default year.
    expect(dashboardCalls).toEqual([["month", "2026-09"]]);
    expect(orderCalls).toEqual(["2026-09-01"]);
    expect(screen.getByText("ภาพรวมเดือน ก.ย. 2026")).toBeTruthy();
    expect(tab(/^รายการขาย/).getAttribute("aria-selected")).toBe("true");
  });

  it("a page that is not at /dashboard reads nothing and fetches nothing (it only ever renders there)", async () => {
    window.history.replaceState(null, "", "/adminpanel?period=month&value=2026-09&tab=records");
    render(<DashboardPage />);
    await settle();
    expect(dashboardCalls).toEqual([]);
    expect(orderCalls).toEqual([]);
  });

  it("a bare /dashboard stays bare: nothing is written on first load", async () => {
    renderAt("");
    await loaded();
    expect(dashboardCalls).toEqual([["year", "2026"]]);
    expect(replaceSpy).not.toHaveBeenCalled();
    expect(window.location.search).toBe("");
  });
});

describe("dashboard address — writing it", () => {
  it("writes the period and the value on every step, with replaceState — never pushState (Back still leaves the page)", async () => {
    renderAt("");
    await loaded();
    fireEvent.click(stepButton("ช่วงก่อนหน้า"));
    await waitFor(() => expect(replaceSpy).toHaveBeenCalledTimes(1));
    expect(replaceSpy).toHaveBeenLastCalledWith(null, "", "/dashboard?period=year&value=2025");
    expect(window.location.search).toBe("?period=year&value=2025");
    fireEvent.click(stepButton("ช่วงถัดไป"));
    await waitFor(() => expect(replaceSpy).toHaveBeenCalledTimes(2));
    expect(replaceSpy).toHaveBeenLastCalledWith(null, "", "/dashboard?period=year&value=2026");
    expect(pushSpy).not.toHaveBeenCalled();
  });

  it("writes the type when it changes (to that type's current period), and the value of the pickers", async () => {
    renderAt("");
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: "รายปี" }));
    const options = screen.getAllByRole("button", { name: "รายเดือน" });
    fireEvent.click(options[options.length - 1]);
    await waitFor(() => expect(replaceSpy).toHaveBeenCalled());
    expect(replaceSpy).toHaveBeenLastCalledWith(null, "", "/dashboard?period=month&value=2026-12");
    fireEvent.click(stepButton("ช่วงก่อนหน้า"));
    await waitFor(() => expect(replaceSpy).toHaveBeenLastCalledWith(null, "", "/dashboard?period=month&value=2026-11"));
    // …and the jump back to the current period writes it too.
    fireEvent.click(screen.getByRole("button", { name: "เดือนนี้" }));
    await waitFor(() => expect(replaceSpy).toHaveBeenLastCalledWith(null, "", "/dashboard?period=month&value=2026-12"));
  });

  it("writes the tab when it is not ภาพรวม, and takes it out again for ภาพรวม", async () => {
    renderAt("");
    await loaded();
    fireEvent.click(tab("อันดับ"));
    await waitFor(() => expect(replaceSpy).toHaveBeenCalledTimes(1));
    expect(replaceSpy).toHaveBeenLastCalledWith(null, "", "/dashboard?period=year&value=2026&tab=ranking");
    fireEvent.click(tab(/^รายการขาย/));
    await waitFor(() => expect(replaceSpy).toHaveBeenCalledTimes(2));
    expect(replaceSpy).toHaveBeenLastCalledWith(null, "", "/dashboard?period=year&value=2026&tab=records");
    fireEvent.click(tab("ภาพรวม"));
    await waitFor(() => expect(replaceSpy).toHaveBeenCalledTimes(3));
    expect(replaceSpy).toHaveBeenLastCalledWith(null, "", "/dashboard?period=year&value=2026");
  });

  it("keeps every other parameter — ?edit= — when it writes", async () => {
    // An id no sale has: the page opens nothing for it, but the parameter stays in the address.
    renderAt("?edit=no-such-sale&period=year&value=2026&tab=records");
    await loaded();
    expect(replaceSpy).not.toHaveBeenCalled();
    fireEvent.click(stepButton("ช่วงก่อนหน้า"));
    await waitFor(() => expect(replaceSpy).toHaveBeenCalledTimes(1));
    const next = searchNow();
    expect(next.get("edit")).toBe("no-such-sale");
    expect(next.get("period")).toBe("year");
    expect(next.get("value")).toBe("2025");
    expect(next.get("tab")).toBe("records");
    fireEvent.click(tab("ภาพรวม"));
    await waitFor(() => expect(replaceSpy).toHaveBeenCalledTimes(2));
    const overview = searchNow();
    expect(overview.get("edit")).toBe("no-such-sale");
    expect(overview.has("tab")).toBe(false);
  });

  it("still opens the sale ?edit= names (the address is read in its own place)", async () => {
    renderAt("?edit=B");
    expect(await screen.findByRole("dialog", { name: "แก้ไขรายการ" })).toBeTruthy();
  });

  it("rewrites a bad address (all of it) the first time the user changes something", async () => {
    renderAt("?period=bogus&value=x&tab=settings");
    await loaded();
    expect(replaceSpy).not.toHaveBeenCalled();
    fireEvent.click(tab("อันดับ"));
    await waitFor(() => expect(replaceSpy).toHaveBeenCalledTimes(1));
    const next = searchNow();
    expect(next.get("period")).toBe("year");
    expect(next.get("value")).toBe("2026");
    expect(next.get("tab")).toBe("ranking");
  });

  it("a reload reads back what was written (a month, on the sales list)", async () => {
    const first = renderAt("");
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: "รายปี" }));
    const options = screen.getAllByRole("button", { name: "รายเดือน" });
    fireEvent.click(options[options.length - 1]);
    fireEvent.click(stepButton("ช่วงก่อนหน้า"));
    fireEvent.click(tab(/^รายการขาย/));
    await waitFor(() => expect(window.location.search).toBe("?period=month&value=2026-11&tab=records"));
    first.unmount();

    dashboardCalls = [];
    render(<DashboardPage />);
    await loaded();
    expect(dashboardCalls).toEqual([["month", "2026-11"]]);
    expect(tab(/^รายการขาย/).getAttribute("aria-selected")).toBe("true");
  });
});

// ── B. The table sorts ──────────────────────────────────────────────────────

describe("dashboard sales table — sorting by its headers", () => {
  async function renderTable() {
    renderAt("?tab=records");
    await loaded();
    await waitFor(() => expect(heading()).toBe("รายการขาย ปี 2026 (12)"));
  }
  const section = () => within(document.getElementById("sales-records-section") as HTMLElement);
  const heading = () => document.getElementById("sales-records-section")?.querySelector("h2")?.textContent;
  /** The bills on the page shown, in order. */
  const listed = () =>
    Array.from(document.querySelectorAll("#sales-records-section tbody tr[aria-label]")).map(
      (row) => /ดูรายการขาย P-(\S+)/.exec(row.getAttribute("aria-label") ?? "")?.[1] ?? ""
    );
  const header = (name: string) => section().getByRole("columnheader", { name });
  const sortBy = (name: string) => fireEvent.click(within(header(name)).getByRole("button"));
  const sortedHeaders = () =>
    ["วันที่", "ยอดรวม", "กำไร", "อัตรากำไร"].filter((name) => /^(ascending|descending)$/.test(header(name).getAttribute("aria-sort") ?? ""));

  it("starts as the list always was: newest date first — the SAME order the list comes in", async () => {
    await renderTable();
    expect(listed()).toEqual(NEWEST_FIRST.slice(0, 10));
    expect(header("วันที่").getAttribute("aria-sort")).toBe("descending");
    expect(sortedHeaders()).toEqual(["วันที่"]);
  });

  it("makes วันที่, ยอดรวม, กำไร and อัตรากำไร buttons, and the other columns plain text", async () => {
    await renderTable();
    for (const name of ["วันที่", "ยอดรวม", "กำไร", "อัตรากำไร"]) {
      const button = within(header(name)).getByRole("button");
      expect(button.getAttribute("type"), name).toBe("button");
      expect(button.textContent, name).toContain(name);
    }
    for (const name of ["สินค้า", "ลูกค้า/บริษัท", "เซลล์", "จำนวน", "การจัดการ"]) {
      expect(within(header(name)).queryByRole("button"), name).toBeNull();
      expect(header(name).hasAttribute("aria-sort"), name).toBe(false);
    }
  });

  it("marks only the sorted column with aria-sort and a ↓ / ↑ arrow; the others have none and a faint ↕", async () => {
    await renderTable();
    const arrowOf = (name: string) => within(header(name)).getByRole("button").querySelector("[aria-hidden='true']")!.textContent;
    expect(arrowOf("วันที่")).toBe("\u2193");
    for (const name of ["ยอดรวม", "กำไร", "อัตรากำไร"]) {
      expect(arrowOf(name), name).toBe("\u2195");
      expect(header(name).getAttribute("aria-sort") ?? "none", name).toBe("none");
    }
    sortBy("ยอดรวม");
    expect(header("ยอดรวม").getAttribute("aria-sort")).toBe("descending");
    expect(arrowOf("ยอดรวม")).toBe("\u2193");
    expect(arrowOf("วันที่")).toBe("\u2195");
    expect(sortedHeaders()).toEqual(["ยอดรวม"]);
    sortBy("ยอดรวม");
    expect(header("ยอดรวม").getAttribute("aria-sort")).toBe("ascending");
    expect(arrowOf("ยอดรวม")).toBe("\u2191");
  });

  it("ยอดรวม: the first click puts the biggest first, the second flips it", async () => {
    await renderTable();
    sortBy("ยอดรวม");
    expect(listed()).toEqual(["D", "A", "B", "C", "E", "F7", "F6", "F5", "F4", "F3"]);
    sortBy("ยอดรวม");
    expect(listed()).toEqual(["F1", "F2", "F3", "F4", "F5", "F6", "F7", "E", "C", "B"]);
  });

  it("กำไร: the same profit the row shows, biggest first; a loss last", async () => {
    await renderTable();
    sortBy("กำไร");
    expect(header("กำไร").getAttribute("aria-sort")).toBe("descending");
    expect(listed()).toEqual(["A", "C", "E", "F7", "F6", "F5", "F4", "F3", "F2", "F1"]);
    sortBy("กำไร");
    expect(listed()).toEqual(["D", "B", "F1", "F2", "F3", "F4", "F5", "F6", "F7", "E"]);
    // The row's own cell agrees: the first row now is the biggest loss.
    const firstProfit = document.querySelector("#sales-records-section tbody tr[aria-label] td:nth-child(8)")!;
    expect(firstProfit.textContent).toBe("฿-500.00");
  });

  it("อัตรากำไร: the margin the row shows; a sale with no cost typed yet (a badge, no number) counts as the lowest; equal margins keep their order", async () => {
    await renderTable();
    sortBy("อัตรากำไร");
    expect(header("อัตรากำไร").getAttribute("aria-sort")).toBe("descending");
    // E 88%, A 87%, the seven at 50% in the order they came, then B 1% — D (−10%) and C (no margin) are on page 2.
    expect(listed()).toEqual(["E", "A", "F1", "F2", "F3", "F4", "F5", "F6", "F7", "B"]);
    fireEvent.click(section().getByRole("button", { name: "ถัดไป" }));
    expect(listed()).toEqual(["D", "C"]);
    sortBy("อัตรากำไร");
    // Ascending: no margin first, then the loss, B, the seven (still in the order they came), A, E.
    expect(listed()).toEqual(["C", "D", "B", "F1", "F2", "F3", "F4", "F5", "F6", "F7"]);
    expect(document.querySelector("#sales-records-section [data-testid='no-cost-badge']")).toBeTruthy();
  });

  it("วันที่: the first click on the sorted column flips it to oldest first; another column starts biggest/newest first", async () => {
    await renderTable();
    sortBy("วันที่");
    expect(header("วันที่").getAttribute("aria-sort")).toBe("ascending");
    expect(listed()).toEqual(["F7", "F6", "F5", "F4", "F3", "F2", "F1", "E", "C", "A"]);
    sortBy("กำไร");
    expect(header("กำไร").getAttribute("aria-sort")).toBe("descending");
    expect(header("วันที่").getAttribute("aria-sort") ?? "none").toBe("none");
    sortBy("วันที่");
    expect(header("วันที่").getAttribute("aria-sort")).toBe("descending");
    expect(listed()).toEqual(NEWEST_FIRST.slice(0, 10));
  });

  it("sorts the WHOLE filtered list, not just the page shown, and goes back to page 1", async () => {
    await renderTable();
    expect(section().getByText("หน้า 1 / 2")).toBeTruthy();
    fireEvent.click(section().getByRole("button", { name: "ถัดไป" }));
    expect(section().getByText("หน้า 2 / 2")).toBeTruthy();
    expect(listed()).toEqual(["F6", "F7"]);
    sortBy("ยอดรวม");
    expect(section().getByText("หน้า 1 / 2")).toBeTruthy();
    // D (5,000) was on page 1 already; the smallest of all is on page 2 with the biggest first…
    expect(listed()[0]).toBe("D");
    fireEvent.click(section().getByRole("button", { name: "ถัดไป" }));
    expect(listed()).toEqual(["F2", "F1"]);
    // …and ascending, the smallest sale (F1, on the old page 2) is the first row of the first page.
    sortBy("ยอดรวม");
    expect(section().getByText("หน้า 1 / 2")).toBeTruthy();
    expect(listed()[0]).toBe("F1");
  });

  it("keeps the sort when the search narrows the list, and the count heading says the narrowed count", async () => {
    await renderTable();
    sortBy("ยอดรวม");
    fireEvent.change(screen.getByRole("textbox", { name: "ค้นหารายการขาย" }), { target: { value: "P-F" } });
    await waitFor(() => expect(heading()).toBe("รายการขาย ปี 2026 (7)"));
    expect(header("ยอดรวม").getAttribute("aria-sort")).toBe("descending");
    expect(listed()).toEqual(["F7", "F6", "F5", "F4", "F3", "F2", "F1"]);
  });

  it("does NOT change the Excel export: it keeps the list's own order", async () => {
    await renderTable();
    sortBy("ยอดรวม");
    expect(listed()[0]).toBe("D");
    sortBy("กำไร");
    fireEvent.click(screen.getByRole("button", { name: "Excel" }));
    await waitFor(() => expect(downloadExcel).toHaveBeenCalledTimes(1));
    const rows = vi.mocked(downloadExcel).mock.calls[0][1][0].rows as Record<string, unknown>[];
    expect(rows.map((r) => r["วันที่"])).toEqual(RECORDS.map((r) => r.saleDate));
  });

  it("does not put the sort in the address", async () => {
    await renderTable();
    sortBy("ยอดรวม");
    sortBy("กำไร");
    await settle();
    expect(replaceSpy).not.toHaveBeenCalled();
    expect(window.location.search).toBe("?tab=records");
  });
});

// ── C. The trend line ───────────────────────────────────────────────────────

describe("dashboard big cards — the six-month trend line", () => {
  const sparkOf = (card: HTMLElement) => card.querySelector("[data-sparkline]") as HTMLElement | null;

  it("draws one in ยอดขาย, เงินเข้าจริง and กำไร — and none in ยอดรอส่งของ", async () => {
    renderAt("");
    await loaded();
    expect(Array.from(document.querySelectorAll("[data-sparkline]")).map((el) => el.getAttribute("data-sparkline"))).toEqual(["revenue", "received", "profit"]);
    expect(sparkOf(bigCard("sales"))!.getAttribute("data-sparkline")).toBe("revenue");
    expect(sparkOf(bigCard("received"))!.getAttribute("data-sparkline")).toBe("received");
    expect(sparkOf(bigCard("profit"))!.getAttribute("data-sparkline")).toBe("profit");
    expect(bigCard("backlog")).toBeTruthy();
    expect(sparkOf(bigCard("backlog"))).toBeNull();
    // No sparkline in the small cards either.
    expect(within(screen.getByTestId("small-cards")).queryByText("6 เดือนล่าสุด")).toBeNull();
  });

  it("pushes the line and the foot to the bottom TOGETHER (one mt-auto block), so a row of cards lines up — nothing is spread out by justify-between", async () => {
    renderAt("");
    await loaded();
    const foots = { sales: "ดูรายการขาย ›", received: "ดูกราฟรายรับ ›", profit: "ดูรายการขาย ›", backlog: "ดูรายละเอียด ›" } as const;
    for (const key of ["sales", "received", "profit", "backlog"] as const) {
      const card = bigCard(key);
      // (the spare height of a card must not be shared out between all its children)
      expect(card.className.split(/\s+/)).not.toContain("justify-between");
      const foot = within(card).getByText(foots[key]);
      const bottom = foot.parentElement as HTMLElement;
      // The block is the card's LAST child, pushed down by its auto top margin…
      expect(bottom.parentElement).toBe(card);
      expect(card.lastElementChild).toBe(bottom);
      expect(bottom.className.split(/\s+/)).toContain("mt-auto");
      // …the foot is last in it and carries no margin of its own…
      expect(bottom.lastElementChild).toBe(foot);
      expect(foot.className.split(/\s+/)).not.toContain("mt-3");
      if (key === "backlog") {
        // …a card with no line (ยอดรอส่งของ) keeps just its foot at the bottom…
        expect(bottom.children).toHaveLength(1);
        expect(sparkOf(card)).toBeNull();
      } else {
        // …and the line sits right above the foot, in the same block.
        const spark = sparkOf(card)!;
        expect(bottom.children).toHaveLength(2);
        expect(bottom.children[0].contains(spark)).toBe(true);
        expect(spark.compareDocumentPosition(foot) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      }
      // The figure and the change lines stay where they were, at the top: before the block, not pushed.
      for (const el of Array.from(card.children)) {
        if (el !== bottom) expect(el.className.split(/\s+/)).not.toContain("mt-auto");
      }
    }
  });

  it("says what it is under the line, and is a decoration — the card's own name does not grow", async () => {
    renderAt("");
    await loaded();
    for (const key of ["sales", "received", "profit"] as const) {
      const card = bigCard(key);
      expect(within(card).getByText("6 เดือนล่าสุด")).toBeTruthy();
      expect(sparkOf(card)!.getAttribute("aria-hidden")).toBe("true");
      expect(card.querySelector("svg")!.getAttribute("aria-hidden")).toBe("true");
    }
    // Hidden from the accessibility tree, so the button is still named by its label, figure and foot.
    const salesButton = screen.getByRole("button", { name: /^ยอดขาย ปี 2026/ });
    expect(salesButton.getAttribute("data-big-card")).toBe("sales");
    expect(screen.getByRole("button", { name: /^ยอดขาย ปี 2026.*ดูรายการขาย ›$/ })).toBe(salesButton);
  });

  it("each line is drawn from its own figure over the six months: ยอดขาย, รายรับ, กำไร", async () => {
    renderAt("");
    await loaded();
    const ys = (key: string) =>
      (document.querySelector(`[data-sparkline="${key}"] path[data-sparkline-line]`)!.getAttribute("d")!)
        .replace(/[ML]/g, " ").trim().split(/\s+/).map(Number).filter((_, i) => i % 2 === 1);
    // Every figure rises over the six months, so the line rises (y falls) all the way.
    for (const key of ["revenue", "received", "profit"]) {
      const y = ys(key);
      expect(y, key).toHaveLength(6);
      for (let i = 1; i < y.length; i++) expect(y[i], key).toBeLessThan(y[i - 1]);
    }
    // Profit went through a loss, so only its line has the baseline at zero.
    expect(document.querySelector("[data-sparkline='profit'] [data-sparkline-baseline]")).toBeTruthy();
    expect(document.querySelector("[data-sparkline='revenue'] [data-sparkline-baseline]")).toBeNull();
    expect(document.querySelector("[data-sparkline='received'] [data-sparkline-baseline]")).toBeNull();
  });

  it("draws a valid flat line — never NaN — when the six months are all zero", async () => {
    trendBody = ZERO_TREND;
    renderAt("");
    await loaded();
    for (const key of ["revenue", "received", "profit"]) {
      const d = document.querySelector(`[data-sparkline="${key}"] path[data-sparkline-line]`)!.getAttribute("d")!;
      expect(d, key).toMatch(/^M[\d. ]+( L[\d. ]+)+$/);
      expect(d, key).not.toMatch(/NaN|Infinity|undefined/);
    }
  });

  it("draws a valid flat line when the API sends no trend at all", async () => {
    trendBody = undefined as never;
    renderAt("");
    await loaded();
    expect(document.querySelectorAll("[data-sparkline]")).toHaveLength(3);
    const d = document.querySelector("[data-sparkline='revenue'] path[data-sparkline-line]")!.getAttribute("d")!;
    expect(d).not.toMatch(/NaN|Infinity|undefined/);
  });

  it("has none while the figures load, and none when they fail to load", async () => {
    let release!: () => void;
    dashboardGate = new Promise<void>((resolve) => { release = resolve; });
    renderAt("");
    await waitFor(() => expect(document.querySelector("[data-skeleton-card='big']")).toBeTruthy());
    expect(document.querySelectorAll("[data-sparkline]")).toHaveLength(0);
    release();
    await overviewShown();
    expect(document.querySelectorAll("[data-sparkline]")).toHaveLength(3);
  });

  it("has none on a load error", async () => {
    dashboardFails = true;
    renderAt("");
    await waitFor(() => expect(screen.getByTestId("dashboard-load-error")).toBeTruthy());
    expect(document.querySelectorAll("[data-sparkline]")).toHaveLength(0);
  });
});

// ── D. The same period last year ────────────────────────────────────────────

describe("dashboard big cards — the same period last year", () => {
  /** The change lines of a card, in order, as the owner reads them. */
  const lines = (card: HTMLElement) => Array.from(card.querySelectorAll("[data-change]")).map((el) => el.textContent);
  const lineOf = (card: HTMLElement, which: "previous" | "last-year") => card.querySelector(`[data-change='${which}']`) as HTMLElement | null;

  it("a month: ยอดขาย and กำไร get a SECOND line, จากเดือนเดียวกันปีก่อน, worked out and coloured like the first", async () => {
    renderAt("?period=month&value=2026-11");
    await loaded();
    expect(lines(bigCard("sales"))).toEqual(["↑50% จากเดือนก่อน", "↑20% จากเดือนเดียวกันปีก่อน"]);
    expect(lines(bigCard("profit"))).toEqual(["↑100% จากเดือนก่อน", "↓25% จากเดือนเดียวกันปีก่อน"]);
    // Same colours: up is green, down is red — on the second line as on the first.
    expect(within(lineOf(bigCard("sales"), "last-year")!).getByText("↑20%").className).toContain("text-emerald-600");
    expect(within(lineOf(bigCard("profit"), "last-year")!).getByText("↓25%").className).toContain("text-red-500");
    expect(within(lineOf(bigCard("profit"), "previous")!).getByText("↑100%").className).toContain("text-emerald-600");
    // The first line is first in the card.
    const card = bigCard("sales");
    expect(lineOf(card, "previous")!.compareDocumentPosition(lineOf(card, "last-year")!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("a quarter says จากไตรมาสเดียวกันปีก่อน", async () => {
    renderAt("?period=quarter&value=2026-Q3");
    await loaded();
    expect(lines(bigCard("sales"))).toEqual(["↑50% จากไตรมาสก่อน", "↑20% จากไตรมาสเดียวกันปีก่อน"]);
    expect(lines(bigCard("profit"))[1]).toBe("↓25% จากไตรมาสเดียวกันปีก่อน");
  });

  it("a year shows only its one line, as before (its previous period already is last year)", async () => {
    renderAt("");
    await loaded();
    expect(lines(bigCard("sales"))).toEqual(["↑50% จากปีก่อน"]);
    expect(lines(bigCard("profit"))).toEqual(["↑100% จากปีก่อน"]);
    expect(document.body.textContent).not.toContain("เดียวกัน");
  });

  it("leaves เงินเข้าจริง, ยอดรอส่งของ and the five small cards as they were", async () => {
    renderAt("?period=month&value=2026-11");
    await loaded();
    expect(lines(bigCard("received"))).toEqual([]);
    expect(lines(bigCard("backlog"))).toEqual([]);
    expect(within(screen.getByTestId("small-cards")).queryByText(/เดือนเดียวกันปีก่อน/)).toBeNull();
    expect(within(screen.getByTestId("small-cards")).getAllByText("จากเดือนก่อน").length).toBeGreaterThan(0);
  });

  it("shows no second line when last year had nothing to compare with (a change of '—' is not shown, as for the first line)", async () => {
    lastYearOf = () => figures(0, 0, 0);
    renderAt("?period=month&value=2026-11");
    await loaded();
    expect(lines(bigCard("sales"))).toEqual(["↑50% จากเดือนก่อน"]);
    expect(lines(bigCard("profit"))).toEqual(["↑100% จากเดือนก่อน"]);
  });

  it("shows no second line when the API sent no sameLastYear (null)", async () => {
    lastYearOf = () => null;
    renderAt("?period=month&value=2026-11");
    await loaded();
    expect(lines(bigCard("sales"))).toEqual(["↑50% จากเดือนก่อน"]);
  });
});

// ── E. The table on a phone ─────────────────────────────────────────────────

describe("dashboard sales table — on a phone", () => {
  it("has a minimum width so a phone scrolls it sideways instead of squeezing a name letter by letter", async () => {
    renderAt("?tab=records");
    await loaded();
    const table = document.querySelector("#sales-records-section table") as HTMLElement;
    const tokens = table.className.split(/\s+/);
    expect(tokens).toContain("w-full");
    expect(tokens).toContain("min-w-[56rem]");
    // …inside the box that scrolls sideways.
    expect(table.parentElement!.className.split(/\s+/)).toContain("overflow-x-auto");
  });

  it("keeps the date and the salesperson's name on one line", async () => {
    renderAt("?tab=records");
    await loaded();
    const cells = document.querySelector("#sales-records-section tbody tr[aria-label]")!.querySelectorAll("td");
    // ▸ | วันที่ | สินค้า | ลูกค้า/บริษัท | เซลล์ | จำนวน | ยอดรวม | กำไร | อัตรากำไร | การจัดการ
    expect(cells[1].className.split(/\s+/)).toContain("whitespace-nowrap");
    expect(cells[4].className.split(/\s+/)).toContain("whitespace-nowrap");
    expect(cells[4].textContent).toBe("สมชาย");
  });
});
