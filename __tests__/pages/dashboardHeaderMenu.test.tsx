/**
 * /dashboard — the header's "หน้าอื่น" menu (round 2, step 1), through the real page.
 *
 * The header used to carry two tinted page links, a "รายการขาย ↓" scroll button,
 * Excel and the main button. Now it carries AdminHomeButton, ONE white "หน้าอื่น"
 * menu button, Excel and the main button (brand orange, navy words). What the
 * menu holds — อุปกรณ์ที่ขาย, บันทึกรายจ่าย (real links) and รายการขาย (with the
 * table's count; it scrolls down to the table) — is not in the page until it is
 * opened, and it opens over everything (portaled to <body>).
 */
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cloneElement, type ReactElement } from "react";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/dashboard",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("recharts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("recharts")>();
  return {
    ...actual,
    ResponsiveContainer: ({ children }: { children: ReactElement }) => cloneElement(children, { width: 800, height: 280 } as never),
  };
});

import DashboardPage from "@/app/dashboard/page";

const base = {
  salespersonId: "sp1", salespersonName: "สมชาย", customerId: "c1", customerName: "คุณเอ",
  companyId: "co1", companyName: "บริษัท เอ", categoryId: null, qty: 1, unitPrice: "1000.00",
  totalAmount: "1000.00", costAmount: "400.00", saleType: "service", productId: "", productName: "งานสอบเทียบ",
  quotationRef: "", poRef: "PO", deliveryRef: "", invoiceRef: "", receiptRef: "",
  warrantyStartDate: null, warrantyEndDate: null, equipmentId: null, note: "", createdAt: "",
};
const RECORDS = [
  { ...base, id: "rec-1", saleDate: "2026-10-05" },
  { ...base, id: "rec-2", saleDate: "2026-10-15" },
];
const DASHBOARD = {
  overview: {
    currentPeriod: { revenue: 1, cost: 0, profit: 1, deals: 1, newCustomers: 0, quotations: 0 },
    previousPeriod: { revenue: 1, cost: 0, profit: 1, deals: 1, newCustomers: 0, quotations: 0 },
    expiringWarranties: 0,
    periodLabel: "ปี 2569",
  },
  revenueMonthly: [],
  revenueQuarterly: [],
  revenueByCategory: [],
  topProducts: [],
  topCustomers: [],
  salespersonLeaderboard: [],
  insights: [],
};
const json = (body: unknown) => ({ ok: true, status: 200, json: async () => body });

beforeEach(() => {
  // The page only ever renders at /dashboard, and reads its address only there.
  window.history.replaceState(null, "", "/dashboard");
  Element.prototype.scrollIntoView = vi.fn();
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-19T05:00:00Z"));
  // The new-sale FORM is the main button here (the accounting module off); the
  // module-on branch is tested on its own below.
  vi.stubEnv("NODE_ENV", "production");
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input), "http://localhost");
    if (url.pathname === "/api/admin/dashboard") return json(DASHBOARD);
    if (url.pathname === "/api/admin/sales") return json(RECORDS);
    return json([]);
  }));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

async function renderLoaded() {
  render(<DashboardPage />);
  await waitFor(() => expect(document.getElementById("sales-records-section")?.querySelector("h2")?.textContent).toBe("รายการขาย ปี 2569 (2)"));
}
const menuButton = () => screen.getByRole("button", { name: "หน้าอื่น" });
async function openMenu() {
  await renderLoaded();
  fireEvent.click(menuButton());
  return screen.getByRole("menu");
}
const items = () => screen.getAllByRole("menuitem");

describe("dashboard header — before the menu is opened", () => {
  it("has no link to the equipment or the expenses page in the document, and ONE closed หน้าอื่น button", async () => {
    await renderLoaded();
    expect(document.querySelector("a[href='/expenses']")).toBeNull();
    expect(document.querySelector("a[href^='/customers']")).toBeNull();
    expect(screen.queryByRole("navigation", { name: "หน้าที่เกี่ยวข้อง" })).toBeNull();
    // The old scroll button and its count are not on the row either.
    expect(screen.queryByRole("button", { name: /^รายการขาย/ })).toBeNull();
    expect(document.querySelector("[data-records-count]")).toBeNull();

    const buttons = screen.getAllByRole("button", { name: "หน้าอื่น" });
    expect(buttons).toHaveLength(1);
    expect(buttons[0].getAttribute("aria-haspopup")).toBe("menu");
    expect(buttons[0].getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("menu")).toBeNull();
    // A small chevron, hidden from a screen reader, so the button reads as a menu.
    const chevron = buttons[0].querySelector("svg");
    expect(chevron).not.toBeNull();
    expect(chevron!.getAttribute("aria-hidden")).toBe("true");
  });

  it("is a white pill like Excel's", async () => {
    await renderLoaded();
    const excel = screen.getByRole("button", { name: "Excel" });
    for (const button of [menuButton(), excel]) {
      const classes = button.className.split(/\s+/);
      expect(classes).toEqual(expect.arrayContaining(["rounded-full", "border", "border-gray-200", "bg-white", "h-[40px]", "whitespace-nowrap", "shrink-0"]));
    }
  });

  it("keeps AdminHomeButton, the menu, Excel and the main button, in that order, on a row that wraps", async () => {
    await renderLoaded();
    const home = screen.getByRole("link", { name: /กลับหน้าระบบจัดการ/ });
    const main = screen.getByRole("button", { name: "บันทึกยอดขาย" });
    const order = [home, menuButton(), screen.getByRole("button", { name: "Excel" }), main];
    for (let i = 1; i < order.length; i++) {
      expect(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING, `${i}`).toBeTruthy();
    }
    // Wraps at every width (no sideways scroll at 320px): the row is flex-wrap, never flex-nowrap.
    const row = menuButton().closest(".flex-wrap") as HTMLElement;
    expect(row.contains(main)).toBe(true);
    expect(row.contains(home)).toBe(true);
    expect(row.className).toContain("flex-wrap");
    expect(row.className).not.toContain("flex-nowrap");
  });

  it("opens the new-sale form from the main button (module off), in brand orange with navy words", async () => {
    await renderLoaded();
    const main = screen.getByRole("button", { name: "บันทึกยอดขาย" });
    expect(main.className).toContain("bg-[var(--brand-orange)]");
    expect(main.className).toContain("text-[var(--brand-navy)]");
    expect(main.className).toContain("hover:bg-[var(--brand-orange-hover)]");
    expect(main.className).not.toContain("text-white");
    expect(main.className).not.toMatch(/emerald|#065f46|#047857|#064e3b/);
    fireEvent.click(main);
    expect(screen.getByRole("dialog", { name: "บันทึกยอดขาย" })).toBeTruthy();
  });

  it("leads to a new invoice from the main button when the accounting module is on — same words, same colours", async () => {
    vi.unstubAllEnvs(); // the module is on outside production
    await renderLoaded();
    const main = screen.getByRole("link", { name: /บันทึกยอดขาย/ });
    expect(main).toHaveAttribute("href", "/accounting/invoices/new");
    expect(main.textContent).toBe("บันทึกยอดขาย (ออกใบแจ้งหนี้)");
    expect(main.className).toContain("bg-[var(--brand-orange)]");
    expect(main.className).toContain("text-[var(--brand-navy)]");
    expect(main.className).toContain("hover:bg-[var(--brand-orange-hover)]");
    expect(main.className).not.toContain("text-white");
    expect(screen.getByRole("button", { name: "Excel" })).toBeTruthy();
  });
});

describe("dashboard header — the open menu", () => {
  it("opens over the page, on <body>, with the two links and รายการขาย with the table's count", async () => {
    const menu = await openMenu();
    expect(menuButton().getAttribute("aria-expanded")).toBe("true");
    expect(menu.parentElement).toBe(document.body);
    expect(menu.className).toEqual(expect.stringContaining("fixed"));
    expect(menu.className).toContain("z-9999");
    expect(menu.className).toContain("bg-white");
    expect(menu.className).toContain("rounded-xl");
    expect(menu.className).toContain("shadow-lg");

    // Each <li> says it is no item itself; each control inside is the menu item.
    const rows = Array.from(menu.querySelectorAll("li"));
    expect(rows).toHaveLength(3);
    expect(rows.every((li) => li.getAttribute("role") === "none")).toBe(true);
    const found = items();
    expect(found).toHaveLength(3);
    expect(found.map((el) => el.getAttribute("role"))).toEqual(["menuitem", "menuitem", "menuitem"]);

    expect(within(menu).getByRole("menuitem", { name: "อุปกรณ์ที่ขาย" })).toHaveAttribute("href", "/customers?tab=equipment");
    expect(within(menu).getByRole("menuitem", { name: "บันทึกรายจ่าย" })).toHaveAttribute("href", "/expenses");
    // Real links, so a middle-click or Ctrl-click opens a new tab.
    expect(within(menu).getByRole("menuitem", { name: "อุปกรณ์ที่ขาย" }).tagName).toBe("A");
    expect(within(menu).getByRole("menuitem", { name: "บันทึกรายจ่าย" }).tagName).toBe("A");
    for (const name of ["อุปกรณ์ที่ขาย", "บันทึกรายจ่าย"]) {
      const icon = within(menu).getByRole("menuitem", { name }).querySelector("svg");
      expect(icon, name).not.toBeNull();
      expect(icon!.getAttribute("aria-hidden")).toBe("true");
    }

    const records = within(menu).getByRole("menuitem", { name: /^รายการขาย/ });
    expect(records.tagName).toBe("BUTTON");
    expect(records.querySelector("[data-records-count]")!.textContent).toBe("2");
  });

  it("shows the count only when there is one", async () => {
    vi.mocked(fetch).mockImplementation(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), "http://localhost");
      if (url.pathname === "/api/admin/dashboard") return json(DASHBOARD) as Response;
      return json([]) as Response;
    });
    render(<DashboardPage />);
    await waitFor(() => expect(document.getElementById("sales-records-section")?.querySelector("h2")?.textContent).toBe("รายการขาย ปี 2569 (0)"));
    fireEvent.click(menuButton());
    expect(screen.getByRole("menuitem", { name: "รายการขาย" })).toBeTruthy();
    expect(document.querySelector("[data-records-count]")).toBeNull();
  });

  it("puts the focus on the first item when it opens", async () => {
    await openMenu();
    expect(document.activeElement).toBe(items()[0]);
  });

  it("moves between the items with ArrowDown and ArrowUp, wrapping round, and Home / End go to the ends", async () => {
    await openMenu();
    const [first, second, third] = items();
    fireEvent.keyDown(first, { key: "ArrowDown" });
    expect(document.activeElement).toBe(second);
    fireEvent.keyDown(second, { key: "ArrowDown" });
    expect(document.activeElement).toBe(third);
    fireEvent.keyDown(third, { key: "ArrowDown" });
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(first, { key: "ArrowUp" });
    expect(document.activeElement).toBe(third);
    fireEvent.keyDown(third, { key: "ArrowUp" });
    expect(document.activeElement).toBe(second);
    fireEvent.keyDown(second, { key: "Home" });
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(first, { key: "End" });
    expect(document.activeElement).toBe(third);
  });

  it("closes on Escape and gives the focus back to the button", async () => {
    await openMenu();
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(menuButton().getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(menuButton());
  });

  it("closes on Tab, leaving the focus at the button so the next Tab goes on from there", async () => {
    await openMenu();
    fireEvent.keyDown(items()[1], { key: "Tab" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(menuButton());
  });

  it("closes on a mouse press outside it, but not on one inside", async () => {
    const menu = await openMenu();
    fireEvent.mouseDown(menu);
    expect(screen.getByRole("menu")).toBeTruthy();
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("closes when the button is pressed again", async () => {
    await openMenu();
    fireEvent.click(menuButton());
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("closes when a link in it is clicked", async () => {
    await openMenu();
    // Stop jsdom from trying to leave the page.
    const stop = (e: Event) => e.preventDefault();
    document.addEventListener("click", stop);
    try {
      fireEvent.click(screen.getByRole("menuitem", { name: "บันทึกรายจ่าย" }));
    } finally {
      document.removeEventListener("click", stop);
    }
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("goes to the sales table from รายการขาย — picks its tab, scrolls down to it — and closes", async () => {
    await openMenu();
    expect(screen.getByRole("tab", { name: /^รายการขาย/ }).getAttribute("aria-selected")).toBe("false");
    fireEvent.click(screen.getByRole("menuitem", { name: /^รายการขาย/ }));
    expect(screen.queryByRole("menu")).toBeNull();
    expect(screen.getByRole("tab", { name: /^รายการขาย/ }).getAttribute("aria-selected")).toBe("true");
    await waitFor(() => expect(window.scrollTo).toHaveBeenCalled());
  });

  it("stays on the screen: placed from the button, and the page can still be told it moved", async () => {
    const menu = await openMenu();
    // Clamped inside the screen (8px) whatever the button's place — jsdom has no layout, so every box is 0.
    expect(parseFloat(menu.style.left)).toBeGreaterThanOrEqual(8);
    fireEvent(window, new Event("resize"));
    fireEvent.scroll(document.body);
    expect(parseFloat(menu.style.left)).toBeGreaterThanOrEqual(8);
    expect(screen.getByRole("menu")).toBe(menu);
  });
});
