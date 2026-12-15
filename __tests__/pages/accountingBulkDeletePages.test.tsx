/**
 * Q8.2 — the tick boxes on the SIX accounting lists (invoices, receipts, billing notes, credit notes, debit notes,
 * customer POs), through the real pages:
 *  • a header box "เลือกทั้งหมดที่แสดงอยู่" as the FIRST column and one box per row, named "เลือก ‹number›";
 *  • the same box in each mobile card (outside its link) on the pages that have cards;
 *  • a box never opens the row; a ticked row is highlighted; ticking shows "เลือกแล้ว n ใบ";
 *  • ลบที่เลือก opens the window, which previews exactly the ticked ids in the order the rows are shown;
 *  • a row a filter hides leaves the selection;
 *  • on the invoices page the whole flow: preview, code, delete, the list reloaded, the selection cleared.
 */
import type { ReactElement } from "react";
import { render, screen, fireEvent, waitFor, within, configure } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Every wait here is for a page to reload or a window to change after a (mocked) round trip; on a starved machine
// the default 1 s is too tight, and a test that is only slow must not fail.
configure({ asyncUtilTimeout: 5_000 });

const router = { push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() };
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => "/accounting",
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({}),
}));

import InvoiceListPage from "@/app/accounting/invoices/page";
import ReceiptListPage from "@/app/accounting/receipts/page";
import BillingNoteListPage from "@/app/accounting/billing-notes/page";
import CreditNoteListPage from "@/app/accounting/credit-notes/page";
import DebitNoteListPage from "@/app/accounting/debit-notes/page";
import SalesOrderListPage from "@/app/accounting/sales-orders/page";

const PREVIEW_URL = "/api/accounting/documents/bulk-delete/preview";
const CODE_URL = "/api/accounting/documents/bulk-delete/code";
const DELETE_URL = "/api/accounting/documents/bulk-delete";

const person = (n: number) => ["บริษัท เอ จำกัด", "บริษัท บี จำกัด", "บริษัท ซี จำกัด"][n];

interface PageCase {
  name: string;
  element: () => ReactElement;
  /** The list route (GET). */
  listPath: string;
  tableId: string;
  searchLabel: string;
  /** The rows the list answers, in the order they are shown. */
  rows: Array<Record<string, unknown> & { id: string }>;
  /** What each row's box is called, in the same order. */
  labels: string[];
  /** Where a row leads when it is opened. */
  href: (id: string) => string;
  /** The page has a `md:hidden` list of cards. */
  cards: boolean;
}

const CASES: PageCase[] = [
  {
    name: "invoices",
    element: () => <InvoiceListPage />,
    listPath: "/api/accounting/documents",
    tableId: "invoice-table",
    searchLabel: "ค้นหาเอกสาร",
    rows: [
      { id: "i1", docNo: "INV2026110002", status: "issued", source: "internal", isTaxInvoice: true, issueDate: "2026-11-12", dueDate: "2026-12-12", buyerName: person(0), projectName: "", customerPoNo: "", totalSatang: 107000, paidSatang: 0 },
      { id: "i2", docNo: "INV2026110001", status: "issued", source: "internal", isTaxInvoice: true, issueDate: "2026-11-06", dueDate: "2026-12-06", buyerName: person(1), projectName: "", customerPoNo: "", totalSatang: 214000, paidSatang: 0 },
      { id: "i3", docNo: null, status: "draft", source: "internal", isTaxInvoice: true, issueDate: "2026-11-05", dueDate: null, buyerName: person(2), projectName: "", customerPoNo: "", totalSatang: 50000, paidSatang: 0 },
    ],
    labels: ["เลือก INV2026110002", "เลือก INV2026110001", "เลือก ร่าง"],
    href: (id) => `/accounting/invoices/${id}`,
    cards: true,
  },
  {
    name: "receipts",
    element: () => <ReceiptListPage />,
    listPath: "/api/accounting/documents",
    tableId: "receipt-table",
    searchLabel: "ค้นหาใบเสร็จ",
    rows: [
      { id: "r1", docNo: "RE2026110002", status: "issued", isTaxInvoice: true, issueDate: "2026-11-12", buyerName: person(0), projectName: "", totalSatang: 107000, relatedDocId: "i1", relatedDocNo: "INV2026110002", relatedDocType: "INV" },
      { id: "r2", docNo: "RE2026110001", status: "issued", isTaxInvoice: true, issueDate: "2026-11-06", buyerName: person(1), projectName: "", totalSatang: 214000, relatedDocId: "i2", relatedDocNo: "INV2026110001", relatedDocType: "INV" },
      { id: "r3", docNo: "RE2026100009", status: "void", isTaxInvoice: true, issueDate: "2026-10-30", buyerName: person(2), projectName: "", totalSatang: 50000, relatedDocId: "i3", relatedDocNo: "INV2026100009", relatedDocType: "INV" },
    ],
    labels: ["เลือก RE2026110002", "เลือก RE2026110001", "เลือก RE2026100009"],
    href: (id) => `/accounting/receipts/${id}`,
    cards: true,
  },
  {
    name: "billing notes",
    element: () => <BillingNoteListPage />,
    listPath: "/api/accounting/billing-notes",
    tableId: "billing-table",
    searchLabel: "ค้นหาใบวางบิล",
    rows: [
      { id: "b1", docNo: "BN2026110002", billingStatus: "open", issueDate: "2026-11-12", dueDate: "2026-12-12", buyerName: person(0), totalSatang: 107000, outstandingSatang: 107000, invoiceCount: 1 },
      { id: "b2", docNo: "BN2026110001", billingStatus: "paid", issueDate: "2026-11-06", dueDate: null, buyerName: person(1), totalSatang: 214000, outstandingSatang: 0, invoiceCount: 2 },
      { id: "b3", docNo: "BN2026100003", billingStatus: "open", issueDate: "2026-10-30", dueDate: null, buyerName: person(2), totalSatang: 50000, outstandingSatang: 50000, invoiceCount: 1, kind: "items" },
    ],
    labels: ["เลือก BN2026110002", "เลือก BN2026110001", "เลือก BN2026100003"],
    href: (id) => `/accounting/billing-notes/${id}`,
    cards: false,
  },
  {
    name: "credit notes",
    element: () => <CreditNoteListPage />,
    listPath: "/api/accounting/credit-notes",
    tableId: "credit-table",
    searchLabel: "ค้นหาใบลดหนี้",
    rows: [
      { id: "c1", docNo: "CN2026110002", status: "issued", issueDate: "2026-11-12", buyerName: person(0), totalSatang: 10700, invoiceId: "i1", invoiceNo: "INV2026110002", reason: "คืนสินค้า" },
      { id: "c2", docNo: "CN2026110001", status: "issued", issueDate: "2026-11-06", buyerName: person(1), totalSatang: 21400, invoiceId: "i2", invoiceNo: "INV2026110001", reason: "ส่วนลด" },
      { id: "c3", docNo: "CN2026100001", status: "void", issueDate: "2026-10-30", buyerName: person(2), totalSatang: 5000, invoiceId: null, invoiceNo: null, reason: "ผิดราคา" },
    ],
    labels: ["เลือก CN2026110002", "เลือก CN2026110001", "เลือก CN2026100001"],
    href: (id) => `/accounting/credit-notes/${id}`,
    cards: false,
  },
  {
    name: "debit notes",
    element: () => <DebitNoteListPage />,
    listPath: "/api/accounting/debit-notes",
    tableId: "debit-table",
    searchLabel: "ค้นหาใบเพิ่มหนี้",
    rows: [
      { id: "d1", docNo: "DN2026110002", status: "issued", issueDate: "2026-11-12", buyerName: person(0), totalSatang: 10700, invoiceId: "i1", invoiceNo: "INV2026110002", reason: "ส่งสินค้าเพิ่ม" },
      { id: "d2", docNo: "DN2026110001", status: "issued", issueDate: "2026-11-06", buyerName: person(1), totalSatang: 21400, invoiceId: "i2", invoiceNo: "INV2026110001", reason: "ค่าขนส่ง" },
      { id: "d3", docNo: "DN2026100001", status: "void", issueDate: "2026-10-30", buyerName: person(2), totalSatang: 5000, invoiceId: null, invoiceNo: null, reason: "ผิดราคา" },
    ],
    labels: ["เลือก DN2026110002", "เลือก DN2026110001", "เลือก DN2026100001"],
    href: (id) => `/accounting/debit-notes/${id}`,
    cards: false,
  },
  {
    name: "customer POs",
    element: () => <SalesOrderListPage />,
    listPath: "/api/accounting/sales-orders",
    tableId: "order-table",
    searchLabel: "ค้นหา PO ลูกค้า",
    rows: [
      { id: "o1", customerPoNo: "PO-6611", issueDate: "2026-11-12", expectedDeliveryDate: null, buyerName: person(0), projectName: "", orderStatus: "open", totalSatang: 107000, vatBaseSatang: 100000, backlogSatang: 100000, late: false },
      { id: "o2", customerPoNo: "PO-6600", issueDate: "2026-11-06", expectedDeliveryDate: null, buyerName: person(1), projectName: "", orderStatus: "partial", totalSatang: 214000, vatBaseSatang: 200000, backlogSatang: 50000, late: false },
      { id: "o3", customerPoNo: "PO-6500", issueDate: "2026-10-30", expectedDeliveryDate: null, buyerName: person(2), projectName: "", orderStatus: "complete", totalSatang: 50000, vatBaseSatang: 50000, backlogSatang: 0, late: false },
    ],
    labels: ["เลือก PO-6611", "เลือก PO-6600", "เลือก PO-6500"],
    href: (id) => `/accounting/sales-orders/${id}`,
    cards: true,
  },
];

const json = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body });
let fetchMock: ReturnType<typeof vi.fn>;
/** What the list route answers right now — a delete changes it. */
let listRows: unknown[];
let override: ((path: string, init?: RequestInit) => unknown) | null;
const calls = (path: string, method = "GET") =>
  fetchMock.mock.calls.filter(([u, i]) => new URL(String(u), "http://localhost").pathname === path && ((i as RequestInit | undefined)?.method ?? "GET") === method) as [string, RequestInit][];

/** The preview/code/delete answers a page test starts with: every id can go, with the code. */
function itemOf(id: string) {
  return { id, docType: "INV", docNo: id.toUpperCase(), customerPoNo: "", buyerName: "บริษัท เอ จำกัด", totalSatang: 100000, status: "issued" };
}

function serveCase(c: PageCase) {
  listRows = c.rows;
  override = null;
  fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), "http://localhost");
    const custom = override?.(url.pathname, init);
    if (custom !== undefined) return custom;
    switch (url.pathname) {
      case "/api/accounting/status": return json({ twoFactorEnabled: true, username: "admin" });
      case "/api/accounting/documents/summary":
        return json({ outstandingSatang: 0, outstandingCount: 0, overdueSatang: 0, overdueCount: 0, issuedInMonthSatang: 0 });
      case "/api/accounting/sales-orders/backlog": return json({ totals: { backlogSatang: 0, count: 0, lateSatang: 0, lateCount: 0 } });
      case c.listPath: return json(listRows);
      case PREVIEW_URL: {
        const ids = JSON.parse(String(init?.body)).ids as string[];
        return json({ deleted: ids.map(itemOf), skipped: [], needsCode: true });
      }
      default: return json({});
    }
  });
  vi.stubGlobal("fetch", fetchMock);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-18T05:00:00Z"));
  router.push.mockClear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe.each(CASES)("the $name list — tick boxes", (c) => {
  async function loaded() {
    serveCase(c);
    const view = render(c.element());
    const tableEl = await screen.findByTestId(c.tableId);
    return { ...view, tableEl, table: within(tableEl) };
  }
  const box = (table: ReturnType<typeof within>, index: number) => table.getByRole("checkbox", { name: c.labels[index] }) as HTMLInputElement;
  const bodyRows = (tableEl: HTMLElement) => Array.from(tableEl.querySelectorAll("tbody tr")) as HTMLElement[];

  it("has the header box 'เลือกทั้งหมดที่แสดงอยู่' as the FIRST column and one box per row, first in its row", async () => {
    const { tableEl, table } = await loaded();
    const header = table.getByRole("checkbox", { name: "เลือกทั้งหมดที่แสดงอยู่" });
    expect(header.closest("th")).toBe(tableEl.querySelector("thead th"));
    const rows = bodyRows(tableEl);
    expect(rows).toHaveLength(c.rows.length);
    c.labels.forEach((_, i) => {
      expect(box(table, i).closest("td")).toBe(rows[i].querySelector("td"));
    });
    expect(table.getAllByRole("checkbox")).toHaveLength(c.rows.length + 1);
    // Every header cell still has a body cell under it.
    const heads = tableEl.querySelectorAll("thead th").length;
    for (const row of rows) expect(row.querySelectorAll("td")).toHaveLength(heads);
  });

  it("starts with nothing ticked and no bar", async () => {
    const { table } = await loaded();
    for (const checkbox of table.getAllByRole("checkbox")) expect(checkbox).not.toBeChecked();
    expect(screen.queryByTestId("bulk-delete-bar")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "ลบที่เลือก" })).not.toBeInTheDocument();
  });

  it("ticking two rows shows เลือกแล้ว 2 ใบ, half-ticks the header box and lights the two rows", async () => {
    const { tableEl, table } = await loaded();
    fireEvent.click(box(table, 0));
    fireEvent.click(box(table, 2));
    expect(screen.getByText("เลือกแล้ว 2 ใบ")).toBeInTheDocument();
    expect(box(table, 0)).toBeChecked();
    expect(box(table, 1)).not.toBeChecked();
    expect(box(table, 2)).toBeChecked();
    const header = table.getByRole("checkbox", { name: "เลือกทั้งหมดที่แสดงอยู่" }) as HTMLInputElement;
    expect(header.indeterminate).toBe(true);
    expect(header).not.toBeChecked();
    const rows = bodyRows(tableEl);
    expect(rows[0]).toHaveClass("bg-sky-50");
    expect(rows[1]).not.toHaveClass("bg-sky-50");
    expect(rows[2]).toHaveClass("bg-sky-50");
    // Unticking one lowers the count; the bar's red button and clear are there.
    fireEvent.click(box(table, 2));
    expect(screen.getByText("เลือกแล้ว 1 ใบ")).toBeInTheDocument();
    expect(rows[2]).not.toHaveClass("bg-sky-50");
    expect(screen.getByRole("button", { name: "ลบที่เลือก" })).toBeEnabled();
  });

  it("the header box ticks every shown row; pressed again it clears them; ยกเลิกการเลือก clears too", async () => {
    const { table } = await loaded();
    const header = () => table.getByRole("checkbox", { name: "เลือกทั้งหมดที่แสดงอยู่" }) as HTMLInputElement;
    fireEvent.click(header());
    expect(screen.getByText(`เลือกแล้ว ${c.rows.length} ใบ`)).toBeInTheDocument();
    expect(header()).toBeChecked();
    expect(header().indeterminate).toBe(false);
    c.labels.forEach((_, i) => expect(box(table, i)).toBeChecked());
    fireEvent.click(header());
    expect(screen.queryByTestId("bulk-delete-bar")).not.toBeInTheDocument();
    c.labels.forEach((_, i) => expect(box(table, i)).not.toBeChecked());
    fireEvent.click(box(table, 1));
    fireEvent.click(screen.getByRole("button", { name: "ยกเลิกการเลือก" }));
    expect(screen.queryByTestId("bulk-delete-bar")).not.toBeInTheDocument();
    expect(box(table, 1)).not.toBeChecked();
  });

  it("a click on a box — or on the cell round it — does not open the row; a click elsewhere in the row still does", async () => {
    const { tableEl, table } = await loaded();
    fireEvent.click(box(table, 0));
    fireEvent.click(box(table, 0).closest("td")!);
    fireEvent.click(table.getByRole("checkbox", { name: "เลือกทั้งหมดที่แสดงอยู่" }).closest("th")!);
    expect(router.push).not.toHaveBeenCalled();
    fireEvent.click(bodyRows(tableEl)[0].querySelectorAll("td")[1]);
    expect(router.push).toHaveBeenCalledTimes(1);
    expect(router.push).toHaveBeenCalledWith(c.href(c.rows[0].id));
  });

  it("ลบที่เลือก opens the window, which previews exactly the ticked ids in the order the rows are shown", async () => {
    const { table } = await loaded();
    fireEvent.click(box(table, 2)); // ticked last row first…
    fireEvent.click(box(table, 0)); // …then the first
    fireEvent.click(screen.getByRole("button", { name: "ลบที่เลือก" }));
    await screen.findByRole("dialog");
    await waitFor(() => expect(calls(PREVIEW_URL, "POST")).toHaveLength(1));
    expect(JSON.parse(String(calls(PREVIEW_URL, "POST")[0][1].body))).toEqual({ ids: [c.rows[0].id, c.rows[2].id] });
    // Opening it asked for no code and deleted nothing.
    expect(calls(CODE_URL, "POST")).toHaveLength(0);
    expect(calls(DELETE_URL, "POST")).toHaveLength(0);
    await screen.findByText("จะลบ 2 ใบ");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("closing the window with ยกเลิก keeps the ticks and reloads nothing", async () => {
    const { table } = await loaded();
    fireEvent.click(box(table, 0));
    fireEvent.click(screen.getByRole("button", { name: "ลบที่เลือก" }));
    await screen.findByText("จะลบ 1 ใบ");
    const before = calls(c.listPath).length;
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "ยกเลิก" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByText("เลือกแล้ว 1 ใบ")).toBeInTheDocument();
    expect(box(table, 0)).toBeChecked();
    expect(calls(c.listPath)).toHaveLength(before);
  });

  it("a row the search hides leaves the selection — and is not ticked again when the search is lifted", async () => {
    const { table } = await loaded();
    fireEvent.click(box(table, 0));
    fireEvent.click(box(table, 1));
    expect(screen.getByText("เลือกแล้ว 2 ใบ")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(c.searchLabel), { target: { value: person(1) } });
    expect(table.queryByRole("checkbox", { name: c.labels[0] })).not.toBeInTheDocument();
    expect(screen.getByText("เลือกแล้ว 1 ใบ")).toBeInTheDocument();
    // Only the row still shown is sent.
    fireEvent.click(screen.getByRole("button", { name: "ลบที่เลือก" }));
    await waitFor(() => expect(calls(PREVIEW_URL, "POST")).toHaveLength(1));
    expect(JSON.parse(String(calls(PREVIEW_URL, "POST")[0][1].body))).toEqual({ ids: [c.rows[1].id] });
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "ยกเลิก" }));
    fireEvent.change(screen.getByLabelText(c.searchLabel), { target: { value: "" } });
    expect(box(table, 0)).not.toBeChecked();
    expect(box(table, 1)).toBeChecked();
    expect(screen.getByText("เลือกแล้ว 1 ใบ")).toBeInTheDocument();
  });

  it("keeps the last row clear of the bar while it shows", async () => {
    const { tableEl } = await loaded();
    const holder = tableEl.closest("div.space-y-5") as HTMLElement | null;
    expect(holder).not.toBeNull();
    expect(holder!.className).not.toContain("pb-20");
    fireEvent.click(screen.getAllByRole("checkbox")[1]);
    expect(holder!.className).toContain("pb-20");
  });

  if (c.cards) {
    it("each card has the same box, OUTSIDE its link — ticking it ticks the row and opens nothing", async () => {
      const { container, table } = await loaded();
      const list = container.querySelector("ul.md\\:hidden") as HTMLElement;
      expect(list).not.toBeNull();
      const cardBox = within(list).getByRole("checkbox", { name: c.labels[1] });
      expect(cardBox.closest("a")).toBeNull();
      expect(within(list).getAllByRole("checkbox")).toHaveLength(c.rows.length);
      fireEvent.click(cardBox);
      expect(router.push).not.toHaveBeenCalled();
      expect(screen.getByText("เลือกแล้ว 1 ใบ")).toBeInTheDocument();
      expect(box(table, 1)).toBeChecked();
      expect(within(list).getByRole("checkbox", { name: c.labels[1] })).toBeChecked();
      expect(within(list).getByRole("checkbox", { name: c.labels[0] })).not.toBeChecked();
      expect(cardBox.closest("li")).toHaveClass("bg-sky-50");
      // The card's link still leads to the document.
      expect(within(list).getAllByRole("link")[1]).toHaveAttribute("href", c.href(c.rows[1].id));
    });
  }
});

describe("the receipts list's total line", () => {
  it("still sits under the amount column, now one column further right", async () => {
    const c = CASES[1];
    serveCase(c);
    render(c.element());
    const tableEl = await screen.findByTestId(c.tableId);
    const heads = Array.from(tableEl.querySelectorAll("thead th"));
    const foot = Array.from(tableEl.querySelectorAll("tfoot tr td"));
    const spans = foot.map((td) => Number(td.getAttribute("colspan") ?? 1));
    expect(spans.reduce((a, b) => a + b, 0)).toBe(heads.length);
    // The sum is the cell under "ยอดรับ".
    let column = 0;
    let sumColumn = -1;
    foot.forEach((td, i) => {
      if (td.textContent?.includes("1,070.00") || td.textContent?.includes("3,210.00")) sumColumn = column;
      column += spans[i];
    });
    expect(heads[sumColumn]?.textContent).toBe("ยอดรับ");
  });
});

describe("the invoices list — the whole flow", () => {
  const c = CASES[0];
  async function loaded() {
    serveCase(c);
    render(c.element());
    const tableEl = await screen.findByTestId(c.tableId);
    return within(tableEl);
  }

  it("preview → send the code → type it → delete → the result → the list reloads and the ticks are gone", async () => {
    const table = await loaded();
    const rowsAfter = [c.rows[2]];
    override = (path, init) => {
      if (path === PREVIEW_URL) {
        return json({
          deleted: [{ ...itemOf("i1"), docNo: "INV2026110002" }, { ...itemOf("i2"), docNo: "INV2026110001" }],
          skipped: [],
          needsCode: true,
        });
      }
      if (path === CODE_URL) {
        return json({ sent: true, email: "a***@gmail.com", minutes: 10, preview: { deleted: [itemOf("i1"), itemOf("i2")], skipped: [], needsCode: true } });
      }
      if (path === DELETE_URL && init?.method === "POST") {
        listRows = rowsAfter;
        return json({ deleted: [itemOf("i1"), itemOf("i2")], skipped: [] });
      }
      return undefined;
    };
    fireEvent.click(table.getByRole("checkbox", { name: "เลือก INV2026110001" }));
    fireEvent.click(table.getByRole("checkbox", { name: "เลือก INV2026110002" }));
    expect(screen.getByText("เลือกแล้ว 2 ใบ")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "ลบที่เลือก" }));
    await screen.findByText("จะลบ 2 ใบ");
    expect(JSON.parse(String(calls(PREVIEW_URL, "POST")[0][1].body))).toEqual({ ids: ["i1", "i2"] });
    expect(calls(CODE_URL, "POST")).toHaveLength(0);

    fireEvent.click(screen.getByRole("button", { name: "ส่งรหัสไปที่อีเมล" }));
    const input = await screen.findByLabelText("รหัส 6 หลักจากอีเมล");
    expect(JSON.parse(String(calls(CODE_URL, "POST")[0][1].body))).toEqual({ ids: ["i1", "i2"] });
    fireEvent.change(input, { target: { value: "654321" } });
    fireEvent.click(screen.getByRole("button", { name: "ลบ 2 ใบ" }));
    await screen.findByText("ลบแล้ว 2 ใบ");
    expect(JSON.parse(String(calls(DELETE_URL, "POST")[0][1].body))).toEqual({ ids: ["i1", "i2"], code: "654321" });
    // Nothing reloaded until the result is closed.
    expect(calls(c.listPath)).toHaveLength(1);

    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "ปิด" }));
    await waitFor(() => expect(calls(c.listPath)).toHaveLength(2));
    const reloaded = within(await screen.findByTestId("invoice-table"));
    await waitFor(() => expect(reloaded.queryByRole("checkbox", { name: "เลือก INV2026110001" })).not.toBeInTheDocument());
    expect(reloaded.getAllByRole("checkbox")).toHaveLength(2); // the header and the one draft left
    for (const checkbox of reloaded.getAllByRole("checkbox")) expect(checkbox).not.toBeChecked();
    expect(screen.queryByTestId("bulk-delete-bar")).not.toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("a draft alone: no code, one delete, then the list reloads", async () => {
    const table = await loaded();
    override = (path, init) => {
      if (path === PREVIEW_URL) return json({ deleted: [{ ...itemOf("i3"), status: "draft", docNo: null }], skipped: [], needsCode: false });
      if (path === DELETE_URL && init?.method === "POST") {
        listRows = c.rows.slice(0, 2);
        return json({ deleted: [{ ...itemOf("i3"), status: "draft", docNo: null }], skipped: [] });
      }
      return undefined;
    };
    fireEvent.click(table.getByRole("checkbox", { name: "เลือก ร่าง" }));
    fireEvent.click(screen.getByRole("button", { name: "ลบที่เลือก" }));
    await screen.findByText("จะลบ 1 ใบ");
    expect(screen.queryByRole("button", { name: "ส่งรหัสไปที่อีเมล" })).not.toBeInTheDocument();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "ลบ 1 ใบ" }));
    await screen.findByText("ลบแล้ว 1 ใบ");
    expect(JSON.parse(String(calls(DELETE_URL, "POST")[0][1].body))).toEqual({ ids: ["i3"] });
    expect(calls(CODE_URL, "POST")).toHaveLength(0);
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "ปิด" }));
    await waitFor(() => expect(calls(c.listPath)).toHaveLength(2));
    await waitFor(() => expect(screen.queryByRole("checkbox", { name: "เลือก ร่าง" })).not.toBeInTheDocument());
    expect(screen.queryByTestId("bulk-delete-bar")).not.toBeInTheDocument();
  });

  it("Escape on the result still reloads the list and clears the ticks", async () => {
    const table = await loaded();
    override = (path, init) => {
      if (path === PREVIEW_URL) return json({ deleted: [{ ...itemOf("i3"), status: "draft", docNo: null }], skipped: [], needsCode: false });
      if (path === DELETE_URL && init?.method === "POST") return json({ deleted: [{ ...itemOf("i3"), status: "draft", docNo: null }], skipped: [] });
      return undefined;
    };
    fireEvent.click(table.getByRole("checkbox", { name: "เลือก ร่าง" }));
    fireEvent.click(screen.getByRole("button", { name: "ลบที่เลือก" }));
    await screen.findByText("จะลบ 1 ใบ");
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "ลบ 1 ใบ" }));
    await screen.findByText("ลบแล้ว 1 ใบ");
    // Esc reaches the window through a listener whose LATEST handler React swaps in from an effect, a moment after
    // the result is on screen — until then the handler is the "deleting…" screen's, where Esc rightly does nothing.
    // On a starved machine the key can land in that gap and is simply lost (a longer wait would not bring it back;
    // a person is never that quick). So press it again until the window takes it — it stops at the first reload.
    await waitFor(() => {
      if (calls(c.listPath).length < 2) fireEvent.keyDown(document, { key: "Escape" });
      expect(calls(c.listPath)).toHaveLength(2);
    });
    expect(screen.queryByTestId("bulk-delete-bar")).not.toBeInTheDocument();
  });

  it("the single delete in the row's ⋯ menu is still there", async () => {
    const table = await loaded();
    expect(table.getByRole("button", { name: "ทำรายการกับ INV2026110002" })).toBeInTheDocument();
  });
});
