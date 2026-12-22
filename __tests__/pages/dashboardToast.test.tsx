/**
 * /dashboard — the corner message box.
 *
 * It sits at the TOP right (not the bottom, like the shared toast on other
 * pages), an error stays 8 seconds so a reason can be read, a success keeps its
 * 3 seconds, and every one has a ✕ that closes it at once.
 */
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cloneElement, type ReactElement } from "react";

import { settle, advance } from "../helpers/toastTimers";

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
vi.mock("@/app/lib/xlsxExport", () => ({ downloadExcel: vi.fn(async () => {}) }));

import DashboardPage from "@/app/dashboard/page";
import { downloadExcel } from "@/app/lib/xlsxExport";

const NOW = new Date();
const TODAY = NOW.toISOString().slice(0, 10);
const base = {
  salespersonId: "sp1", salespersonName: "สมชาย", customerId: "c1", customerName: "คุณเอ",
  categoryId: null, qty: 1, unitPrice: "1000.00", costAmount: "400.00", saleType: "service",
  quotationRef: "", poRef: "PO", deliveryRef: "", invoiceRef: "", receiptRef: "",
  warrantyStartDate: null, warrantyEndDate: null, equipmentId: null, note: "", createdAt: "",
};
const RECORDS = [
  { ...base, id: "rec-1", saleDate: TODAY, companyId: "co1", companyName: "บริษัท เอ", productId: "p-a", productName: "Scale A", totalAmount: "3000.00",
    lineItems: [{ productId: "p-a", productName: "Scale A" }] },
];
const DASHBOARD = {
  overview: {
    currentPeriod: { revenue: 1, cost: 0, profit: 1, deals: 1, newCustomers: 0, quotations: 0 },
    previousPeriod: { revenue: 1, cost: 0, profit: 1, deals: 1, newCustomers: 0, quotations: 0 },
    expiringWarranties: 0,
    periodLabel: "ปีนี้",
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
  vi.mocked(downloadExcel).mockReset();
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input), "http://localhost");
    if (url.pathname === "/api/admin/dashboard") return json(DASHBOARD);
    if (url.pathname === "/api/admin/sales") return json(RECORDS);
    return json([]);
  }));
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** The page's one corner message box. */
const toast = () => document.querySelector<HTMLElement>(".fixed.top-6.right-6");
const exportButton = () => screen.getByRole("button", { name: "Excel" });

/** Open the page, wait for the sales table, press Excel; the export fails or works. */
async function pressExcel(failure: boolean) {
  vi.mocked(downloadExcel).mockImplementation(async () => {
    if (failure) throw new Error("no disk");
  });
  render(<DashboardPage />);
  await settle(() => document.querySelectorAll("#sales-records-section tbody tr").length > 0);
  fireEvent.click(exportButton());
  await settle(() => toast() !== null);
}

describe("/dashboard — the corner toast", () => {
  it("a failed export: a red box at the top right with a ✕", async () => {
    await pressExcel(true);
    const box = toast()!;
    expect(box).toHaveClass("bg-red-500", "animate-fade-in");
    expect(box).not.toHaveClass("bottom-6");
    expect(box.textContent).toContain("ไม่สามารถส่งออกไฟล์ Excel ได้");
    expect(screen.getByRole("button", { name: "ปิดข้อความ" })).toHaveAttribute("type", "button");
  });

  it("an error stays 8 seconds: still there at 7.9, gone at 8.1", async () => {
    await pressExcel(true);
    await advance(7900);
    expect(toast()).not.toBeNull();
    await advance(200);
    expect(toast()).toBeNull();
  });

  it("the ✕ removes it at once", async () => {
    await pressExcel(true);
    fireEvent.click(screen.getByRole("button", { name: "ปิดข้อความ" }));
    expect(toast()).toBeNull();
  });

  it("a success is green and keeps its 3 seconds — with a ✕ too", async () => {
    await pressExcel(false);
    expect(toast()).toHaveClass("bg-emerald-500");
    expect(screen.getByRole("button", { name: "ปิดข้อความ" })).toBeInTheDocument();
    await advance(2900);
    expect(toast()).not.toBeNull();
    await advance(200);
    expect(toast()).toBeNull();
  });
});
