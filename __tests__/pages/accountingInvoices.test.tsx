/**
 * /accounting/invoices…, through the real pages:
 *  • the list: status dots and pills like the owner's sample, overdue in red,
 *    the owed / overdue cards, tabs, search, and delete from the ⋯ menu;
 *  • a new invoice: a company fills the buyer in, totals are live, problems
 *    are said before anything is sent, and issuing shows the number it will
 *    get before it is given;
 *  • an issued one: the paper, printing (ONE button, original + copy in one
 *    file, the PDF named {us}_{number}_{customer}_{ชื่องาน}), and deleting
 *    with everything it takes along said first.
 */
import { render, screen, fireEvent, waitFor, within, act } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const router = { push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() };
let params: Record<string, string> = {};
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => "/accounting/invoices",
  useSearchParams: () => new URLSearchParams(),
  useParams: () => params,
}));

import InvoiceListPage from "@/app/accounting/invoices/page";
import NewInvoicePage from "@/app/accounting/invoices/new/page";
import InvoiceDocumentPage from "@/app/accounting/invoices/[id]/page";
import RecordExternalInvoicePage from "@/app/accounting/invoices/record-external/page";
import NewSalesOrderPage from "@/app/accounting/sales-orders/new/page";
import { describeSignatureOnPage } from "../helpers/signatureOnPage";

const SELLER = { name: "บริษัท โปรฟิน แล็บ จำกัด", address: "93 นนทบุรี", taxId: "0107537000114", branchCode: "00000", phone: "", email: "" };
const SETTINGS = { seller: SELLER, sellerVersionId: "v1", vatRate: 7, creditDays: 30, bankAccounts: [] };
const ROWS = [
  { id: "d1", docNo: null, status: "draft", source: "internal", isTaxInvoice: true, issueDate: "2026-11-18", dueDate: "2026-12-18", buyerName: "บริษัท ร่าง จำกัด", projectName: "", customerPoNo: "", totalSatang: 100000, paidSatang: 0 },
  {
    id: "d2", docNo: "INV2026100040", status: "issued", source: "internal", isTaxInvoice: true, issueDate: "2026-10-14", dueDate: "2026-11-13",
    buyerName: "บริษัท คร๊าฟซ์ แพคเกจจิ้ง ไทย จำกัด", projectName: "เวอร์เนียร์", customerPoNo: "POO2609173", totalSatang: 2225600, paidSatang: 0,
    lineNames: ["เวอร์เนียร์ Mitutoyo 500-196", "ถ่านกระดุม SR44"],
  },
  { id: "d3", docNo: "INV2026110033", status: "issued", source: "internal", isTaxInvoice: true, issueDate: "2026-11-06", dueDate: "2026-12-06", buyerName: "บริษัท เอ จำกัด", projectName: "", customerPoNo: "", totalSatang: 2033000, paidSatang: 0, lineNames: ["อะไหล่ Grip"] },
];
const ISSUED_DOC = {
  id: "d3", docType: "INV", docNo: "INV2026110033", status: "issued", source: "internal", isTaxInvoice: true,
  issueDate: "2026-11-06", dueDate: "2026-12-06", creditDays: 30, companyId: "co1", customerId: "c1", salespersonId: "",
  buyerName: "บริษัท เอ จำกัด", buyerAddress: "1 ถนนงามวงศ์วาน", buyerTaxId: "0107537000114", buyerBranch: "00000",
  priceMode: "exclusive", vatRate: 7, subtotalSatang: 1900000, discountSatang: 0, depositSatang: 0, vatBaseSatang: 1900000,
  vatSatang: 133000, totalSatang: 2033000, paidSatang: 0, customerPoNo: "", projectName: "", note: "",
  salesRecordId: "sale-9", issuedAt: "2026-11-06T03:00:00.000Z", issuedBy: "admin", createdBy: "admin", updatedAt: "t1",
  lines: [{ lineType: "goods", productId: "", name: "อะไหล่ Grip", qty: 1, unit: "ชิ้น", unitPriceSatang: 1900000, discountSatang: 0, amountSatang: 1900000, isMachine: false, serials: "", warrantyMonths: null }],
};
const IMPACT = { status: "issued", docNo: "INV2026110033", isLatestNumber: true, livePayments: 0, dependentDocs: 0, sale: { id: "sale-9", costSatang: 0, sharedWithOtherDocs: false }, machines: { total: 0, withHistory: 0 } };

const json = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body });
let override: ((path: string, init?: RequestInit) => unknown) | null;
let fetchMock: ReturnType<typeof vi.fn>;
const calls = (path: string, method = "GET") =>
  fetchMock.mock.calls.filter(([u, i]) => new URL(String(u), "http://localhost").pathname === path && ((i as RequestInit | undefined)?.method ?? "GET") === method);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-18T05:00:00Z"));
  override = null;
  params = {};
  router.push.mockClear();
  router.replace.mockClear();
  fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), "http://localhost");
    const custom = override?.(url.pathname, init);
    if (custom !== undefined) return custom;
    switch (url.pathname) {
      case "/api/accounting/status": return json({ twoFactorEnabled: true, username: "admin" });
      case "/api/accounting/settings": return json(SETTINGS);
      case "/api/accounting/documents": return json(ROWS);
      case "/api/accounting/documents/summary":
        return json({ outstandingSatang: 4258600, outstandingCount: 2, overdueSatang: 2225600, overdueCount: 1, issuedInMonthSatang: 2033000 });
      case "/api/accounting/audit": return json([]);
      case "/api/companies":
        return json([{ id: "co1", name: "บริษัท เอ จำกัด", addressNo: "1", road: "งามวงศ์วาน", province: "นนทบุรี", taxId: "0107537000114", branchCode: "00000" }]);
      case "/api/customers": return json([{ id: "c1", name: "คุณเอ", companyId: "co1" }]);
      case "/api/salespeople": return json([]);
      case "/api/products": return json([{ id: "p1", title_th: "เครื่องชั่ง AND GR-200" }]);
      default: return json({});
    }
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the invoice list", () => {
  async function loaded() {
    render(<InvoiceListPage />);
    await screen.findByTestId("invoice-table");
  }
  const table = () => within(screen.getByTestId("invoice-table"));

  it("shows each document with its status, the customer and project/PO under it, and overdue in red", async () => {
    await loaded();
    expect(table().getByText("INV2026100040")).toBeInTheDocument();
    expect(table().getByText("เวอร์เนียร์ · PO POO2609173")).toBeInTheDocument();
    expect(table().getByText("22,256.00")).toBeInTheDocument();
    expect(table().getByText("เกินกำหนด")).toBeInTheDocument();
    expect(table().getByText("รอเก็บเงิน")).toBeInTheDocument();
    expect(table().getByText("ร่าง", { selector: "span.rounded-md" })).toBeInTheDocument();
  });

  it("the items of each document on the line under its PO — under the customer when there is no PO; none when the list sent none", async () => {
    await loaded();
    const poLine = table().getByText("เวอร์เนียร์ · PO POO2609173");
    const items = table().getByText("เวอร์เนียร์ Mitutoyo 500-196, ถ่านกระดุม SR44");
    expect(poLine.nextElementSibling).toBe(items);
    expect(items).toHaveAttribute("title", "เวอร์เนียร์ Mitutoyo 500-196, ถ่านกระดุม SR44");
    expect(table().getByText("บริษัท เอ จำกัด").nextElementSibling).toBe(table().getByText("อะไหล่ Grip"));
    // The draft's row (an answer without item names) shows just its customer.
    expect(table().getByText("บริษัท ร่าง จำกัด").nextElementSibling).toBeNull();
  });

  // v64 (the owner, 2026-12-11): a debit note is ADDED to the original invoice — paid in full but for it, the invoice is not "paid".
  it("an invoice paid in full but for a debit note is ชำระบางส่วน, not เก็บเงินแล้ว — and one with nothing added is เก็บเงินแล้ว", async () => {
    const settled = { id: "d4", docNo: "INV2026110040", status: "issued", source: "internal", isTaxInvoice: true, issueDate: "2026-11-06", dueDate: "2026-12-06", buyerName: "บริษัท เอ จำกัด", projectName: "", customerPoNo: "", totalSatang: 1070000, paidSatang: 1070000 };
    override = (path) =>
      path === "/api/accounting/documents"
        ? json([{ ...settled, debitedSatang: 107000 }, { ...settled, id: "d5", docNo: "INV2026110041", debitedSatang: 0 }, { ...settled, id: "d6", docNo: "INV2026110042" }])
        : undefined;
    await loaded();
    const rowOf = (no: string) => within(table().getByText(no).closest("tr")!);
    expect(rowOf("INV2026110040").getByText("ชำระบางส่วน")).toBeInTheDocument();
    expect(rowOf("INV2026110041").getByText("เก็บเงินแล้ว")).toBeInTheDocument();
    // An answer without the field (an older one) is read as no debit note.
    expect(rowOf("INV2026110042").getByText("เก็บเงินแล้ว")).toBeInTheDocument();
  });

  it("with a credit note too: 10,700.00 − 535.00 + 1,070.00, paid 10,235.00, is ชำระบางส่วน; paid 11,235.00 it is เก็บเงินแล้ว", async () => {
    const base = { id: "d4", docNo: "INV2026110040", status: "issued", source: "internal", isTaxInvoice: true, issueDate: "2026-11-06", dueDate: "2026-12-06", buyerName: "บริษัท เอ จำกัด", projectName: "", customerPoNo: "", totalSatang: 1070000, creditedSatang: 53500, debitedSatang: 107000 };
    override = (path) =>
      path === "/api/accounting/documents" ? json([{ ...base, paidSatang: 1023500 }, { ...base, id: "d5", docNo: "INV2026110041", paidSatang: 1123500 }]) : undefined;
    await loaded();
    expect(within(table().getByText("INV2026110040").closest("tr")!).getByText("ชำระบางส่วน")).toBeInTheDocument();
    expect(within(table().getByText("INV2026110041").closest("tr")!).getByText("เก็บเงินแล้ว")).toBeInTheDocument();
  });

  it("shows what is owed and overdue across every invoice", async () => {
    await loaded();
    const cards = within(screen.getByTestId("invoice-summary"));
    expect(cards.getByText("฿42,586.00")).toBeInTheDocument();
    expect(cards.getByText("฿22,256.00")).toBeInTheDocument();
  });

  it("narrows to a status tab and to a search", async () => {
    await loaded();
    fireEvent.click(screen.getByRole("tab", { name: /เกินกำหนด 1/ }));
    expect(table().getAllByRole("row")).toHaveLength(2); // header + one
    fireEvent.click(screen.getByRole("tab", { name: /ทั้งหมด 3/ }));
    fireEvent.change(screen.getByLabelText("ค้นหาเอกสาร"), { target: { value: "POO2609173" } });
    expect(table().getAllByRole("row")).toHaveLength(2);
  });

  it("asks for this year by default and for the range picked", async () => {
    await loaded();
    expect(String(calls("/api/accounting/documents")[0][0])).toContain("from=2026-01-01&to=2027-01-01");
    fireEvent.click(screen.getByRole("button", { name: "ปีนี้" }));
    fireEvent.click(screen.getByRole("button", { name: "เดือนก่อน" }));
    await waitFor(() => expect(String(calls("/api/accounting/documents").at(-1)![0])).toContain("from=2026-10-01&to=2026-11-01"));
  });

  it("deletes a draft from the ⋯ menu, then reloads", async () => {
    override = (path, init) => {
      if (path === "/api/accounting/documents/d1" && !init?.method) {
        return json({ document: {}, seller: SELLER, impact: { ...IMPACT, status: "draft", docNo: null, sale: null } });
      }
      if (path === "/api/accounting/documents/d1" && init?.method === "DELETE") return json({ docNo: null });
      return undefined;
    };
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: "ทำรายการกับ ร่าง" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "ลบ" }));
    expect(await screen.findByText("ลบร่างนี้?")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "ลบร่าง" }));
    await waitFor(() => expect(calls("/api/accounting/documents/d1", "DELETE")).toHaveLength(1));
    await waitFor(() => expect(calls("/api/accounting/documents").length).toBeGreaterThan(1));
  });
});

// The ⋯ menu of a row. The list sits in a rounded box with overflow-hidden, and
// a menu drawn INSIDE it was cut off at the box's edge — on the last row (or the
// only one) it opened out of sight. It is drawn on <body>, placed by the button.
describe("the invoice list's ⋯ menu", () => {
  async function loaded() {
    render(<InvoiceListPage />);
    await screen.findByTestId("invoice-table");
  }
  const open = (name: string) => {
    fireEvent.click(screen.getByRole("button", { name }));
    return screen.getByRole("menu");
  };
  /** The button's box on screen — jsdom has no layout, so the test gives it one. */
  const placeButton = (name: string, rect: { top: number; bottom: number; right: number }) => {
    const button = screen.getByRole("button", { name });
    vi.spyOn(button, "getBoundingClientRect").mockReturnValue({ ...rect, left: rect.right - 36, width: 36, height: rect.bottom - rect.top, x: rect.right - 36, y: rect.top, toJSON: () => ({}) } as DOMRect);
  };

  it("is drawn outside the list's clipping box, over everything", async () => {
    await loaded();
    const menu = open("ทำรายการกับ INV2026100040");
    // Not inside the table's box (overflow-hidden would cut it) — on <body>, fixed.
    expect(screen.getByTestId("invoice-table").closest(".overflow-hidden")!.contains(menu)).toBe(false);
    expect(menu.parentElement).toBe(document.body);
    expect(menu.className).toContain("fixed");
    // A list that stops Esc of a window under it, as every dropdown panel does.
    expect(menu.hasAttribute("data-dropdown-panel")).toBe(true);
  });

  it("opens below the button, its right edge on the button's", async () => {
    await loaded();
    placeButton("ทำรายการกับ INV2026100040", { top: 100, bottom: 136, right: 900 });
    const menu = open("ทำรายการกับ INV2026100040");
    expect(menu.style.top).toBe("140px");
    expect(menu.style.left).toBe("740px"); // right 900 − the menu's 160 wide
    expect(menu.style.bottom).toBe("");
  });

  it("opens upward when there is no room below — the last row of a short window", async () => {
    await loaded();
    placeButton("ทำรายการกับ INV2026110033", { top: window.innerHeight - 50, bottom: window.innerHeight - 14, right: 900 });
    const menu = open("ทำรายการกับ INV2026110033");
    expect(menu.style.bottom).toBe("54px"); // 50 from the button's top to the window's bottom, + a 4px gap
    expect(menu.style.top).toBe("");
  });

  it("stays on screen at the left edge of a narrow window", async () => {
    await loaded();
    placeButton("ทำรายการกับ INV2026100040", { top: 100, bottom: 136, right: 100 });
    expect(open("ทำรายการกับ INV2026100040").style.left).toBe("8px");
  });

  it("closes on Esc and on a click elsewhere — and again on the button", async () => {
    await loaded();
    open("ทำรายการกับ INV2026100040");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    open("ทำรายการกับ INV2026100040");
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole("menu")).toBeNull();
    open("ทำรายการกับ INV2026100040");
    fireEvent.click(screen.getByRole("button", { name: "ทำรายการกับ INV2026100040" }));
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("a click inside the menu does not close it by the outside-click rule, and opens the document — once, not twice", async () => {
    await loaded();
    const menu = open("ทำรายการกับ INV2026100040");
    fireEvent.mouseDown(within(menu).getByRole("menuitem", { name: "ดู / พิมพ์" }));
    expect(screen.queryByRole("menu")).not.toBeNull();
    fireEvent.click(within(menu).getByRole("menuitem", { name: "ดู / พิมพ์" }));
    expect(router.push).toHaveBeenCalledTimes(1);
    expect(router.push).toHaveBeenCalledWith("/accounting/invoices/d2");
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("choosing ลบ asks about deleting and does not also open the row", async () => {
    override = (path, init) =>
      path === "/api/accounting/documents/d2" && !init?.method ? json({ document: {}, seller: SELLER, impact: { ...IMPACT, docNo: "INV2026100040" } }) : undefined;
    await loaded();
    const menu = open("ทำรายการกับ INV2026100040");
    fireEvent.click(within(menu).getByRole("menuitem", { name: "ลบ" }));
    expect(router.push).not.toHaveBeenCalled();
  });

  it("follows the button when the page scrolls, and goes with a window resize", async () => {
    await loaded();
    placeButton("ทำรายการกับ INV2026100040", { top: 100, bottom: 136, right: 900 });
    const menu = open("ทำรายการกับ INV2026100040");
    expect(menu.style.top).toBe("140px");
    placeButton("ทำรายการกับ INV2026100040", { top: 60, bottom: 96, right: 900 });
    fireEvent.scroll(window);
    expect(screen.getByRole("menu").style.top).toBe("100px");
  });
});

describe("a new invoice", () => {
  async function loaded() {
    render(<NewInvoicePage />);
    await screen.findByLabelText(/ชื่อลูกค้าที่พิมพ์ในเอกสาร/);
  }

  it("fills the buyer in from the company, and works the totals out as prices are typed", async () => {
    await loaded();
    await waitFor(() => expect(calls("/api/companies")).toHaveLength(1));
    fireEvent.click(screen.getByLabelText(/บริษัทลูกค้า/));
    fireEvent.click(await screen.findByRole("button", { name: /บริษัท เอ จำกัด/ }));
    expect((screen.getByLabelText(/ชื่อลูกค้าที่พิมพ์ในเอกสาร/) as HTMLInputElement).value).toBe("บริษัท เอ จำกัด");
    expect((screen.getByLabelText("เลขประจำตัวผู้เสียภาษี") as HTMLInputElement).value).toBe("0107537000114");
    expect((screen.getByLabelText("สาขา") as HTMLInputElement).value).toBe("สำนักงานใหญ่");

    fireEvent.change(screen.getByLabelText("ชื่อรายการที่ 1"), { target: { value: "เครื่องชั่ง AND GR-200" } });
    fireEvent.change(screen.getByLabelText("ราคา/หน่วย (บาท)"), { target: { value: "58,000" } });
    expect(within(screen.getByTestId("invoice-totals")).getByText("62,060.00")).toBeInTheDocument();
  });

  it("says what is missing before sending anything", async () => {
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: "บันทึกร่าง" }));
    expect(await screen.findByText(/ยังบันทึกไม่ได้: กรุณาเลือกหรือกรอกชื่อลูกค้า/)).toBeInTheDocument();
    expect(calls("/api/accounting/documents", "POST")).toHaveLength(0);
  });

  it("says a branch it cannot read under the field, instead of dropping it", async () => {
    await loaded();
    fireEvent.change(screen.getByLabelText(/ชื่อลูกค้าที่พิมพ์ในเอกสาร/), { target: { value: "บริษัท เอ จำกัด" } });
    fireEvent.change(screen.getByLabelText("สาขา"), { target: { value: "สาขาลาดพร้าว" } });
    fireEvent.change(screen.getByLabelText("ชื่อรายการที่ 1"), { target: { value: "งาน" } });
    fireEvent.change(screen.getByLabelText("ราคา/หน่วย (บาท)"), { target: { value: "100" } });
    fireEvent.click(screen.getByRole("button", { name: "บันทึกร่าง" }));
    expect(await screen.findByText("สาขาต้องเป็น สำนักงานใหญ่ หรือเลขสาขา 5 หลัก เช่น 00001", { selector: "[data-field-error]" })).toBeInTheDocument();
    expect(screen.getByLabelText("สาขา")).toHaveAttribute("aria-invalid", "true");
    expect(calls("/api/accounting/documents", "POST")).toHaveLength(0);
  });

  it("has no withholding field, and the box under the items has no withholding rows — and sends no whtPercent (that is for a billing note of typed items)", async () => {
    override = (path, init) => {
      if (path === "/api/companies") return json([{ id: "co1", name: "บริษัท เอ จำกัด", taxId: "0107537000114", branchCode: "00000", whtPercent: "3.00" }]);
      if (path === "/api/accounting/documents" && init?.method === "POST") return json({ ...ISSUED_DOC, id: "new-1", status: "draft", docNo: null, updatedAt: "t0" }, 201);
      return undefined;
    };
    await loaded();
    await waitFor(() => expect(calls("/api/companies")).toHaveLength(1));
    fireEvent.click(screen.getByLabelText(/บริษัทลูกค้า/));
    fireEvent.click(await screen.findByRole("button", { name: /บริษัท เอ จำกัด/ }));
    fireEvent.click(document.getElementById("inv-line-0-lineType")!);
    fireEvent.click(within(document.querySelector("[data-dropdown-panel]") as HTMLElement).getByText("บริการ"));
    fireEvent.change(screen.getByLabelText("ชื่อรายการที่ 1"), { target: { value: "งาน" } });
    fireEvent.change(screen.getByLabelText("ราคา/หน่วย (บาท)"), { target: { value: "100" } });
    expect(screen.queryByLabelText("หัก ณ ที่จ่าย")).not.toBeInTheDocument();
    expect(document.getElementById("inv-line-0-wht")).toBeNull();
    expect(screen.queryByText("หักภาษี ณ ที่จ่าย")).not.toBeInTheDocument();
    expect(screen.queryByText("ยอดชำระ (หลังหัก ณ ที่จ่าย)")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "บันทึกร่าง" }));
    await waitFor(() => expect(calls("/api/accounting/documents", "POST")).toHaveLength(1));
    const posted = JSON.parse(String((calls("/api/accounting/documents", "POST")[0][1] as RequestInit).body));
    expect(posted.lines[0]).toMatchObject({ lineType: "service", name: "งาน" });
    expect(posted.lines[0]).not.toHaveProperty("whtPercent");
  });

  describe("a line's รายละเอียด (v62 — printed under its name)", () => {
    const post = () => JSON.parse(String((calls("/api/accounting/documents", "POST")[0][1] as RequestInit).body));
    const box = (n: number) => screen.getByLabelText(`รายละเอียดรายการ ${n}`) as HTMLTextAreaElement;
    const fillIn = () => {
      fireEvent.change(screen.getByLabelText(/ชื่อลูกค้าที่พิมพ์ในเอกสาร/), { target: { value: "บริษัท เอ จำกัด" } });
      fireEvent.change(screen.getByLabelText("ชื่อรายการที่ 1"), { target: { value: "เครื่อง Thickness" } });
      fireEvent.change(screen.getByLabelText("ราคา/หน่วย (บาท)"), { target: { value: "15000" } });
    };
    beforeEach(() => {
      override = (path, init) => (path === "/api/accounting/documents" && init?.method === "POST" ? json({ ...ISSUED_DOC, id: "new-1", status: "draft", docNo: null, updatedAt: "t0" }, 201) : undefined);
    });

    it("is a two-row box under the name, with its own placeholder, a 1000-character limit, and a label for each item", async () => {
      await loaded();
      const textarea = box(1);
      expect(textarea.tagName).toBe("TEXTAREA");
      expect(textarea.rows).toBe(2);
      expect(textarea).toHaveAttribute("placeholder", "รายละเอียด (พิมพ์ใต้ชื่อในเอกสาร ถ้ามี)");
      expect(textarea).toHaveAttribute("maxlength", "1000");
      expect(textarea.className).toContain("resize-y");
      // Under the name's own input, in the same line card.
      expect(screen.getByLabelText("ชื่อรายการที่ 1").closest("[data-testid='invoice-line']")).toBe(textarea.closest("[data-testid='invoice-line']"));
      expect(screen.getByLabelText("ชื่อรายการที่ 1").compareDocumentPosition(textarea) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "+ เพิ่มรายการ" }));
      expect(box(2)).toHaveValue("");
    });

    it("what is typed in the box of line 1 is sent as lines[0].description — trimmed at its ends, the line break inside kept; a line left blank sends ''", async () => {
      await loaded();
      fillIn();
      fireEvent.click(screen.getByRole("button", { name: "+ เพิ่มรายการ" }));
      fireEvent.change(screen.getByLabelText("ชื่อรายการที่ 2"), { target: { value: "สายไฟ" } });
      fireEvent.change(screen.getAllByLabelText("ราคา/หน่วย (บาท)")[1], { target: { value: "100" } });
      fireEvent.change(box(1), { target: { value: "  0.001 ความละเอียด\nรุ่นพิเศษ  " } });
      fireEvent.click(screen.getByRole("button", { name: "บันทึกร่าง" }));
      await waitFor(() => expect(calls("/api/accounting/documents", "POST")).toHaveLength(1));
      expect(post().lines.map((l: { description: string }) => l.description)).toEqual(["0.001 ความละเอียด\nรุ่นพิเศษ", ""]);
    });

    it("an invoice that never touches the box still sends '' — the API always stores a string", async () => {
      await loaded();
      fillIn();
      fireEvent.click(screen.getByRole("button", { name: "บันทึกร่าง" }));
      await waitFor(() => expect(calls("/api/accounting/documents", "POST")).toHaveLength(1));
      expect(post().lines[0].description).toBe("");
    });

    it("typing in the box makes the form unsaved (the leave-page warning's snapshot sees it)", async () => {
      await loaded();
      const untouched = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(untouched);
      expect(untouched.defaultPrevented).toBe(false);
      fireEvent.change(box(1), { target: { value: "รายละเอียด" } });
      const typed = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(typed);
      expect(typed.defaultPrevented).toBe(true);
    });

    it("the preview prints it under the name, as the issued paper will", async () => {
      await loaded();
      fillIn();
      fireEvent.change(box(1), { target: { value: "0.001 ความละเอียด" } });
      fireEvent.click(screen.getByRole("button", { name: "ดูตัวอย่างเอกสาร" }));
      const paper = within(await screen.findByTestId("invoice-copy-original"));
      const cell = paper.getByTestId("invoice-paper-items").querySelector("tbody tr.bn-row td:nth-child(2)") as HTMLElement;
      expect(cell.firstChild!.textContent).toBe("เครื่อง Thickness");
      expect(cell.querySelector("span")!.textContent).toBe("0.001 ความละเอียด");
    });
  });

  it("saves, shows the number it will get, and issues on confirmation", async () => {
    override = (path, init) => {
      if (path === "/api/accounting/documents" && init?.method === "POST") {
        return json({ ...ISSUED_DOC, id: "new-1", status: "draft", docNo: null, updatedAt: "t0" }, 201);
      }
      if (path === "/api/accounting/documents/next-number") return json({ docNo: "INV2026110034" });
      if (path === "/api/accounting/documents/new-1/issue") return json({ ...ISSUED_DOC, id: "new-1" });
      return undefined;
    };
    await loaded();
    fireEvent.change(screen.getByLabelText(/ชื่อลูกค้าที่พิมพ์ในเอกสาร/), { target: { value: "บริษัท เอ จำกัด" } });
    fireEvent.change(screen.getByLabelText(/ที่อยู่ลูกค้าที่พิมพ์ในเอกสาร/), { target: { value: "1 ถนนงามวงศ์วาน" } });
    // Issuing needs the customer's tax id now (v67) — or the tick "ลูกค้าไม่มีเลขผู้เสียภาษี".
    fireEvent.change(screen.getByLabelText("เลขประจำตัวผู้เสียภาษี"), { target: { value: "0107537000114" } });
    fireEvent.change(screen.getByLabelText("ชื่อรายการที่ 1"), { target: { value: "อะไหล่ Grip" } });
    fireEvent.change(screen.getByLabelText("ราคา/หน่วย (บาท)"), { target: { value: "19000" } });
    fireEvent.click(screen.getByRole("button", { name: "ออกเอกสาร ▸" }));

    const dialog = await screen.findByRole("dialog", { name: "ออกเอกสารนี้?" });
    expect(within(dialog).getByText("INV2026110034")).toBeInTheDocument();
    expect(within(dialog).getByText("20,330.00 บาท")).toBeInTheDocument();
    const posted = JSON.parse(String((calls("/api/accounting/documents", "POST")[0][1] as RequestInit).body));
    expect(posted.lines[0]).toMatchObject({ name: "อะไหล่ Grip", unitPriceSatang: 1900000, qty: 1 });

    fireEvent.click(within(dialog).getByRole("button", { name: "ยืนยันออกเอกสาร" }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/accounting/invoices/new-1"));
    expect(JSON.parse(String((calls("/api/accounting/documents/new-1/issue", "POST")[0][1] as RequestInit).body))).toEqual({ expectedUpdatedAt: "t0" });
  });
});

// v67, step 2 (the owner, 2026-12-15): every document carries the CUSTOMER's tax id — or the tick "ลูกค้าไม่มีเลขผู้เสียภาษี".
// A draft invoice saves without either (a YELLOW line says what is still needed); issuing is refused until one is there — the
// toast says it, the cursor goes to the box and the line turns red. A customer PO and an outside invoice are never asked.
describe("the customer's tax id — or the tick (the invoice form)", () => {
  const TICK = "ลูกค้าไม่มีเลขผู้เสียภาษี";
  const YELLOW = 'ยังไม่มีเลขผู้เสียภาษีของลูกค้า — บันทึกร่างได้ แต่ออกใบแจ้งหนี้ไม่ได้จนกว่าจะใส่เลข หรือติ๊ก "ลูกค้าไม่มีเลขผู้เสียภาษี"';
  const NEEDED = 'กรุณาใส่เลขประจำตัวผู้เสียภาษีของลูกค้า หรือติ๊ก "ลูกค้าไม่มีเลขผู้เสียภาษี"';
  const PO_YELLOW = 'ยังไม่มีเลขผู้เสียภาษีของลูกค้า — บันทึก PO ได้ แต่รับมัดจำไม่ได้จนกว่าจะใส่เลข หรือติ๊ก "ลูกค้าไม่มีเลขผู้เสียภาษี"';
  async function loaded() {
    render(<NewInvoicePage />);
    await screen.findByLabelText(/ชื่อลูกค้าที่พิมพ์ในเอกสาร/);
  }
  const taxBox = () => screen.getByLabelText("เลขประจำตัวผู้เสียภาษี") as HTMLInputElement;
  const tick = () => screen.getByRole("checkbox", { name: TICK }) as HTMLInputElement;
  /** A customer, an address and one item — everything an invoice needs to issue but the tax id. */
  const fillIn = () => {
    fireEvent.change(screen.getByLabelText(/ชื่อลูกค้าที่พิมพ์ในเอกสาร/), { target: { value: "บริษัท เอ จำกัด" } });
    fireEvent.change(screen.getByLabelText(/ที่อยู่ลูกค้าที่พิมพ์ในเอกสาร/), { target: { value: "1 ถนนงามวงศ์วาน" } });
    fireEvent.change(screen.getByLabelText("ชื่อรายการที่ 1"), { target: { value: "อะไหล่ Grip" } });
    fireEvent.change(screen.getByLabelText("ราคา/หน่วย (บาท)"), { target: { value: "19000" } });
  };
  const draftPosted = () => JSON.parse(String((calls("/api/accounting/documents", "POST")[0][1] as RequestInit).body));
  const answerDraft = () => {
    override = (path, init) => {
      if (path === "/api/accounting/documents" && init?.method === "POST") return json({ ...ISSUED_DOC, id: "new-1", status: "draft", docNo: null, updatedAt: "t0" }, 201);
      if (path === "/api/accounting/documents/next-number") return json({ docNo: "INV2026110034" });
      if (path === "/api/accounting/documents/new-1/issue") return json({ ...ISSUED_DOC, id: "new-1" });
      return undefined;
    };
  };

  it("a checkbox 'ลูกค้าไม่มีเลขผู้เสียภาษี' sits right under the tax id box, unticked, with a small grey hint after it", async () => {
    await loaded();
    const box = tick();
    expect(box.checked).toBe(false);
    expect(box.id).toBe("inv-buyerNoTaxId");
    // Under the tax id box, in the same field's block — after the box in the page.
    expect(taxBox().parentElement!.contains(box)).toBe(true);
    expect(taxBox().compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // The label keeps just its words; the hint is beside it, small and grey, in the same row.
    expect(document.querySelector('label[for="inv-buyerNoTaxId"]')!.textContent).toBe(TICK);
    const hint = screen.getByText("(บุคคลธรรมดา / บริษัทต่างประเทศ)");
    expect(hint.className).toContain("text-xs");
    expect(hint.className).toContain("text-gray-500");
    expect(hint.parentElement).toBe(box.closest("div"));
    // The tax id box itself is still the one input labelled so.
    expect(screen.getAllByLabelText(/เลขประจำตัวผู้เสียภาษี/)).toHaveLength(1);
  });

  it("ticking EMPTIES the tax id box and disables it (the disabled look); unticking enables it again — still empty", async () => {
    await loaded();
    fireEvent.change(taxBox(), { target: { value: "0107537000114" } });
    expect(taxBox()).toBeEnabled();
    fireEvent.click(tick());
    expect(tick().checked).toBe(true);
    expect(taxBox().value).toBe("");
    expect(taxBox()).toBeDisabled();
    // Grey, as a disabled box is elsewhere — not the white of an open one.
    expect(taxBox().className).toContain("bg-gray-100");
    expect(taxBox().className).not.toContain("bg-white");
    fireEvent.click(tick());
    expect(tick().checked).toBe(false);
    expect(taxBox()).toBeEnabled();
    expect(taxBox().className).toContain("bg-white");
    expect(taxBox().value).toBe("");
    fireEvent.change(taxBox(), { target: { value: "0105555000001" } });
    expect(taxBox().value).toBe("0105555000001");
  });

  it("the YELLOW line shows at once with neither a number nor the tick — and goes with a number, or with the tick, and comes back", async () => {
    await loaded();
    const line = screen.getByText(YELLOW);
    expect(line.tagName).toBe("P");
    expect(line.className).toContain("text-amber-700");
    expect(line.hasAttribute("data-field-error")).toBe(false);
    // Under the box, in the same block as the tick.
    expect(taxBox().parentElement!.contains(line)).toBe(true);
    fireEvent.change(taxBox(), { target: { value: "0107537000114" } });
    expect(screen.queryByText(YELLOW)).toBeNull();
    fireEvent.change(taxBox(), { target: { value: "" } });
    expect(screen.getByText(YELLOW)).toBeInTheDocument();
    fireEvent.click(tick());
    expect(screen.queryByText(YELLOW)).toBeNull();
    fireEvent.click(tick());
    expect(screen.getByText(YELLOW)).toBeInTheDocument();
    // A box of spaces is no number.
    fireEvent.change(taxBox(), { target: { value: "   " } });
    expect(screen.getByText(YELLOW)).toBeInTheDocument();
  });

  it("the draft SAVES with neither — the body has an empty tax id and buyerNoTaxId: false; the yellow line stays and no problem is raised", async () => {
    answerDraft();
    await loaded();
    fillIn();
    fireEvent.click(screen.getByRole("button", { name: "บันทึกร่าง" }));
    await waitFor(() => expect(calls("/api/accounting/documents", "POST")).toHaveLength(1));
    expect([draftPosted().buyerTaxId, draftPosted().buyerNoTaxId]).toEqual(["", false]);
    expect(screen.queryByText(/ยังบันทึกไม่ได้/)).toBeNull();
    expect(document.getElementById("inv-buyerTaxId-error")).toBeNull();
    expect(taxBox()).not.toHaveAttribute("aria-invalid");
  });

  it("the draft saved with the tick sends buyerNoTaxId: true and an empty tax id", async () => {
    answerDraft();
    await loaded();
    fillIn();
    fireEvent.click(tick());
    fireEvent.click(screen.getByRole("button", { name: "บันทึกร่าง" }));
    await waitFor(() => expect(calls("/api/accounting/documents", "POST")).toHaveLength(1));
    expect([draftPosted().buyerTaxId, draftPosted().buyerNoTaxId]).toEqual(["", true]);
  });

  it("picking a company clears the tick — the company's own number comes in and the box opens again", async () => {
    await loaded();
    await waitFor(() => expect(calls("/api/companies")).toHaveLength(1));
    fireEvent.click(tick());
    expect(taxBox()).toBeDisabled();
    fireEvent.click(screen.getByLabelText(/บริษัทลูกค้า/));
    fireEvent.click(await screen.findByRole("button", { name: /บริษัท เอ จำกัด/ }));
    expect(tick().checked).toBe(false);
    expect(taxBox()).toBeEnabled();
    expect(taxBox().value).toBe("0107537000114");
  });

  it("ออกเอกสาร ▸ with neither: the toast says so, the cursor goes to the tax id box, the line turns red — and nothing is sent, not even the draft", async () => {
    answerDraft();
    await loaded();
    fillIn();
    fireEvent.click(screen.getByRole("button", { name: "ออกเอกสาร ▸" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(NEEDED);
    await waitFor(() => expect(taxBox()).toHaveFocus());
    expect(taxBox()).toHaveAttribute("aria-invalid", "true");
    const red = document.getElementById("inv-buyerTaxId-error")!;
    expect(red).toHaveTextContent(YELLOW);
    expect(red.hasAttribute("data-field-error")).toBe(true);
    expect(red.className).toContain("text-red-600");
    // Where there was a yellow line there is now only the red one.
    expect(screen.getAllByText(YELLOW)).toHaveLength(1);
    expect(calls("/api/accounting/documents", "POST")).toHaveLength(0);
    expect(calls("/api/accounting/documents/new-1/issue", "POST")).toHaveLength(0);
    // A number puts it right: the line goes, and issuing goes on to the confirmation.
    fireEvent.change(taxBox(), { target: { value: "0107537000114" } });
    expect(screen.queryByText(YELLOW)).toBeNull();
    expect(taxBox()).not.toHaveAttribute("aria-invalid");
    fireEvent.click(screen.getByRole("button", { name: "ออกเอกสาร ▸" }));
    expect(await screen.findByRole("dialog", { name: "ออกเอกสารนี้?" })).toBeInTheDocument();
  });

  it("with the tick it issues: the draft goes out with it, the confirmation shows, and the issue is called on confirming", async () => {
    answerDraft();
    await loaded();
    fillIn();
    fireEvent.click(tick());
    fireEvent.click(screen.getByRole("button", { name: "ออกเอกสาร ▸" }));
    const dialog = await screen.findByRole("dialog", { name: "ออกเอกสารนี้?" });
    expect([draftPosted().buyerTaxId, draftPosted().buyerNoTaxId]).toEqual(["", true]);
    fireEvent.click(within(dialog).getByRole("button", { name: "ยืนยันออกเอกสาร" }));
    await waitFor(() => expect(calls("/api/accounting/documents/new-1/issue", "POST")).toHaveLength(1));
  });

  it("ticking counts as a change: the form is unsaved (the leave-page warning sees it), and unticking puts it back", async () => {
    await loaded();
    const untouched = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(untouched);
    expect(untouched.defaultPrevented).toBe(false);
    fireEvent.click(tick());
    const ticked = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(ticked);
    expect(ticked.defaultPrevented).toBe(true);
    fireEvent.click(tick());
    const back = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(back);
    expect(back.defaultPrevented).toBe(false);
  });

  it("a saved draft that has the tick opens ticked, with its tax id box empty and disabled — and no yellow line", async () => {
    params = { id: "d4" };
    const ticked = { ...ISSUED_DOC, id: "d4", docNo: null, status: "draft", salesRecordId: null, issuedAt: null, issuedBy: null, buyerTaxId: "", buyerNoTaxId: true };
    override = (path, init) =>
      path === "/api/accounting/documents/d4" && !init?.method ? json({ document: ticked, seller: SELLER, impact: { ...IMPACT, status: "draft", docNo: null } }) : undefined;
    render(<InvoiceDocumentPage />);
    expect(await screen.findByRole("checkbox", { name: TICK })).toBeChecked();
    expect(taxBox().value).toBe("");
    expect(taxBox()).toBeDisabled();
    expect(screen.queryByText(YELLOW)).toBeNull();
  });

  // A PO is never printed, so saving one is never blocked — but its deposit's receipt IS printed, and a deposit is refused for a PO
  // with neither. So the PO form has the tick too, and a yellow line (its own words) that says what the deposit will need.
  it("the customer PO form has the tick too, with a yellow line of its own — about the deposit, not about issuing", async () => {
    render(<NewSalesOrderPage />);
    await screen.findByLabelText(/เลขที่ PO ลูกค้า/);
    expect(screen.getByLabelText("เลขประจำตัวผู้เสียภาษี")).toBeInTheDocument();
    const box = tick();
    expect(box.checked).toBe(false);
    expect(box.id).toBe("inv-buyerNoTaxId");
    expect(taxBox().parentElement!.contains(box)).toBe(true);
    const line = screen.getByText(PO_YELLOW);
    expect(line.tagName).toBe("P");
    expect(line.className).toContain("text-amber-700");
    expect(taxBox().parentElement!.contains(line)).toBe(true);
    // The invoice's words (about issuing) are not on a PO.
    expect(screen.queryByText(YELLOW)).toBeNull();
    // A number, or the tick, takes the line away; clearing both brings it back.
    fireEvent.change(taxBox(), { target: { value: "0107537000114" } });
    expect(screen.queryByText(PO_YELLOW)).toBeNull();
    fireEvent.change(taxBox(), { target: { value: "" } });
    expect(screen.getByText(PO_YELLOW)).toBeInTheDocument();
    fireEvent.click(tick());
    expect(screen.queryByText(PO_YELLOW)).toBeNull();
    expect(taxBox()).toBeDisabled();
    expect(taxBox().value).toBe("");
    fireEvent.click(tick());
    expect(taxBox()).toBeEnabled();
    expect(screen.getByText(PO_YELLOW)).toBeInTheDocument();
  });

  it("the form that records an invoice issued elsewhere has no tick and no yellow line either", async () => {
    render(<RecordExternalInvoicePage />);
    await screen.findByLabelText(/เลขที่ตามเอกสารจริง/);
    expect(screen.getByLabelText("เลขประจำตัวผู้เสียภาษี")).toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: TICK })).toBeNull();
    expect(document.getElementById("inv-buyerNoTaxId")).toBeNull();
    expect(screen.queryByText(/ยังไม่มีเลขผู้เสียภาษีของลูกค้า/)).toBeNull();
  });
});

// The field "เลขที่ PO ลูกค้า" says, on an invoice's form only, that the number is not printed (the owner, 2026-12-10).
// The customer-PO form (it IS the PO) and the form for an invoice issued elsewhere have no such hint.
describe("the 'เลขที่ PO ลูกค้า' field — (ไม่แสดงในเอกสาร) on the invoice form only", () => {
  const HINT = "(ไม่แสดงในเอกสาร)";

  it("a new invoice: the hint is under the input — a small grey line of its own, outside the label", async () => {
    render(<NewInvoicePage />);
    await screen.findByLabelText(/ชื่อลูกค้าที่พิมพ์ในเอกสาร/);
    const input = document.getElementById("inv-customerPoNo") as HTMLInputElement;
    const hint = screen.getByText(HINT);
    expect(hint.tagName).toBe("P");
    expect(hint.className).toContain("mt-1");
    expect(hint.className).toContain("text-xs");
    expect(hint.className).toContain("text-gray-500");
    // Beside the input, in the field's own block, AFTER the input — and the label keeps its words.
    expect(hint.parentElement).toBe(input.parentElement);
    expect(input.compareDocumentPosition(hint) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const label = document.querySelector('label[for="inv-customerPoNo"]') as HTMLElement;
    expect(label.textContent).toBe("เลขที่ PO ลูกค้า");
    expect(label.contains(hint)).toBe(false);
    expect(screen.getByLabelText("เลขที่ PO ลูกค้า")).toBe(input);
    // Only the one field says it.
    expect(screen.getAllByText(HINT)).toHaveLength(1);
  });

  it("the customer-PO form (it IS the PO): no hint — the number is asked for, with its star", async () => {
    render(<NewSalesOrderPage />);
    await screen.findByLabelText(/เลขที่ PO ลูกค้า/);
    expect(document.getElementById("inv-customerPoNo")).not.toBeNull();
    expect(screen.queryByText(HINT)).toBeNull();
    expect(document.querySelector('label[for="inv-customerPoNo"]')!.textContent).toBe("เลขที่ PO ลูกค้า *");
  });

  it("the form that records an invoice issued elsewhere: no hint", async () => {
    render(<RecordExternalInvoicePage />);
    await screen.findByLabelText(/เลขที่ตามเอกสารจริง/);
    expect(document.getElementById("inv-customerPoNo")).not.toBeNull();
    expect(screen.queryByText(HINT)).toBeNull();
  });
});

// ดูตัวอย่างเอกสาร — the invoice's paper as a draft, drawn while the form is still half typed. The new paper works the
// services' share of the VAT base out (serviceBaseSatang → allocateProportionally) — which must never break on what a
// form holds mid-typing: no line filled, an empty quantity or price, zero amounts, a discount bigger than the bill.
describe("a new invoice — the preview (ดูตัวอย่างเอกสาร)", () => {
  async function loaded() {
    render(<NewInvoicePage />);
    await screen.findByLabelText(/ชื่อลูกค้าที่พิมพ์ในเอกสาร/);
  }
  const open = () => fireEvent.click(screen.getByRole("button", { name: "ดูตัวอย่างเอกสาร" }));
  const original = () => within(screen.getByTestId("invoice-copy-original"));
  const total = (label: string) => original().getByText(label).closest("[data-row]")!.querySelector("[data-amount]")!.textContent;
  const choose = async (id: string, label: string) => {
    fireEvent.click(document.getElementById(id)!);
    fireEvent.click(await within(document.querySelector("[data-dropdown-panel]") as HTMLElement).findByText(label));
  };

  it("opens on a blank new invoice: the draft stamp, no number yet, nothing to copy or print, every total 0.00", async () => {
    await loaded();
    open();
    expect(await screen.findByTestId("invoice-paper")).toBeInTheDocument();
    expect(original().getByTestId("invoice-draft-mark")).toHaveTextContent("ร่าง");
    expect(original().getByText("เลขที่", { selector: "dt" }).nextElementSibling).toHaveTextContent("(ได้เลขตอนออกเอกสาร)");
    // Only looked at: no print root (Ctrl+P prints the page), no copy, no copy word.
    expect(document.querySelector("[data-print-root]")).toBeNull();
    expect(screen.queryByTestId("invoice-copy-duplicate")).toBeNull();
    expect(screen.queryByTestId("invoice-copy-label")).toBeNull();
    for (const label of ["รวมเป็นเงิน", "มูลค่าที่คำนวณภาษี", "ภาษีมูลค่าเพิ่ม", "จำนวนเงินรวมทั้งสิ้น", "หักภาษี ณ ที่จ่ายทั้งสิ้น", "ยอดจ่าย"]) expect(total(label), label).toBe("0.00");
    // …and it hides again.
    fireEvent.click(screen.getByRole("button", { name: "ซ่อนตัวอย่างเอกสาร" }));
    expect(screen.queryByTestId("invoice-paper")).toBeNull();
  });

  it("with one line of no value — a name, an empty quantity, no price — and with a second, blank line beside it", async () => {
    await loaded();
    fireEvent.change(screen.getByLabelText("ชื่อรายการที่ 1"), { target: { value: "งานติดตั้ง" } });
    fireEvent.change(screen.getByLabelText("จำนวน"), { target: { value: "" } });
    open();
    expect(await screen.findByTestId("invoice-paper")).toBeInTheDocument();
    expect(within(original().getByTestId("invoice-paper-items")).getByText("งานติดตั้ง")).toBeInTheDocument();
    expect(total("จำนวนเงินรวมทั้งสิ้น")).toBe("0.00");
    // A second line, still blank.
    fireEvent.click(screen.getByRole("button", { name: "+ เพิ่มรายการ" }));
    expect(screen.getByTestId("invoice-paper")).toBeInTheDocument();
    expect(original().getByTestId("invoice-paper-items").querySelectorAll("tbody tr.bn-row")).toHaveLength(2);
    expect(total("จำนวนเงินรวมทั้งสิ้น")).toBe("0.00");
  });

  it("with a SERVICE line of zero value and a customer that withholds — the services' share of an empty base", async () => {
    override = (path) => {
      if (path === "/api/companies") return json([{ id: "co1", name: "บริษัท เอ จำกัด", taxId: "0107537000114", branchCode: "00000", whtPercent: "3.00" }]);
      return undefined;
    };
    await loaded();
    await waitFor(() => expect(calls("/api/companies")).toHaveLength(1));
    fireEvent.click(screen.getByLabelText(/บริษัทลูกค้า/));
    fireEvent.click(await screen.findByRole("button", { name: /บริษัท เอ จำกัด/ }));
    await choose("inv-line-0-lineType", "บริการ");
    fireEvent.change(screen.getByLabelText("ชื่อรายการที่ 1"), { target: { value: "ค่าติดตั้ง" } });
    fireEvent.change(screen.getByLabelText("จำนวน"), { target: { value: "0" } });
    fireEvent.change(screen.getByLabelText("ราคา/หน่วย (บาท)"), { target: { value: "0" } });
    open();
    expect(await screen.findByTestId("invoice-paper")).toBeInTheDocument();
    expect(original().getByTestId("invoice-paper-items").querySelector("tbody tr.bn-row td:nth-child(8)")!.textContent).toBe("3 %");
    expect(total("หักภาษี ณ ที่จ่ายทั้งสิ้น")).toBe("0.00");
    expect(total("ยอดจ่าย")).toBe("0.00");
  });

  it("with a bill discount bigger than the bill, and a price that is not a number — it still draws", async () => {
    await loaded();
    fireEvent.change(screen.getByLabelText("ชื่อรายการที่ 1"), { target: { value: "งาน" } });
    fireEvent.change(screen.getByLabelText("ราคา/หน่วย (บาท)"), { target: { value: "100" } });
    fireEvent.change(screen.getByLabelText("ส่วนลดท้ายบิล (บาท)"), { target: { value: "500" } });
    open();
    expect(await screen.findByTestId("invoice-paper")).toBeInTheDocument();
    expect(total("รวมเป็นเงิน")).toBe("100.00");
    fireEvent.change(screen.getByLabelText("ราคา/หน่วย (บาท)"), { target: { value: "abc" } });
    fireEvent.change(screen.getByLabelText("ส่วนลดท้ายบิล (บาท)"), { target: { value: "x" } });
    expect(screen.getByTestId("invoice-paper")).toBeInTheDocument();
    expect(total("รวมเป็นเงิน")).toBe("0.00");
  });

  it("shows what the issued paper will: ผู้ขาย from the salespeople, the customer's usual withholding rate on a service, and ชื่องาน — but NOT the customer's PO (the owner, 2026-12-10)", async () => {
    override = (path) => {
      if (path === "/api/companies") return json([{ id: "co1", name: "บริษัท เอ จำกัด", taxId: "0107537000114", branchCode: "00000", whtPercent: "3.00" }]);
      if (path === "/api/salespeople") return json([{ id: "sp1", name: "Pumin Lomwong" }]);
      return undefined;
    };
    await loaded();
    await waitFor(() => expect(calls("/api/salespeople")).toHaveLength(1));
    fireEvent.click(screen.getByLabelText(/บริษัทลูกค้า/));
    fireEvent.click(await screen.findByRole("button", { name: /บริษัท เอ จำกัด/ }));
    await choose("inv-salespersonId", "Pumin Lomwong");
    await choose("inv-line-0-lineType", "บริการ");
    fireEvent.change(screen.getByLabelText("ชื่อรายการที่ 1"), { target: { value: "ค่าติดตั้ง" } });
    fireEvent.change(screen.getByLabelText("ราคา/หน่วย (บาท)"), { target: { value: "5,000" } });
    fireEvent.change(document.getElementById("inv-customerPoNo") as HTMLInputElement, { target: { value: "PO-6611" } });
    fireEvent.change(document.getElementById("inv-projectName") as HTMLInputElement, { target: { value: "เทสโปรเจค" } });
    open();
    expect(await screen.findByTestId("invoice-paper")).toBeInTheDocument();
    expect(original().getByText("ผู้ขาย", { selector: "dt" }).nextElementSibling).toHaveTextContent("Pumin Lomwong");
    expect(original().getByText("ชื่องาน", { selector: "dt" }).nextElementSibling).toHaveTextContent("เทสโปรเจค");
    // The number is typed in the form, yet the paper has no PO row and no PO number anywhere.
    expect((document.getElementById("inv-customerPoNo") as HTMLInputElement).value).toBe("PO-6611");
    expect(original().queryByText("PO ลูกค้า")).toBeNull();
    expect(screen.getByTestId("invoice-paper").textContent).not.toContain("PO-6611");
    expect(screen.getByTestId("invoice-paper").textContent).not.toContain("PO ลูกค้า");
    expect(original().getByTestId("invoice-paper-items").querySelector("tbody tr.bn-row td:nth-child(8)")!.textContent).toBe("3 %");
    expect(total("จำนวนเงินรวมทั้งสิ้น")).toBe("5,350.00");
    expect(total("หักภาษี ณ ที่จ่ายทั้งสิ้น")).toBe("150.00");
    expect(total("ยอดจ่าย")).toBe("5,200.00");
  });
});

describe("a saved draft — a line's รายละเอียด (v62)", () => {
  const DRAFT_DOC = {
    ...ISSUED_DOC, id: "d4", docNo: null, status: "draft", salesRecordId: null, issuedAt: null, issuedBy: null,
    lines: [{ ...ISSUED_DOC.lines[0], description: "0.001 ความละเอียด\nรุ่นพิเศษ" }, { ...ISSUED_DOC.lines[0], name: "สายไฟ" }],
  };
  beforeEach(() => {
    params = { id: "d4" };
    override = (path, init) => {
      if (path !== "/api/accounting/documents/d4") return undefined;
      if (init?.method === "PUT") return json({ ...DRAFT_DOC, updatedAt: "t2" });
      return json({ document: DRAFT_DOC, seller: SELLER, impact: { ...IMPACT, status: "draft", docNo: null } });
    };
  });

  it("opens with each line's stored description in its box — a line with none (an old row) has an empty one", async () => {
    render(<InvoiceDocumentPage />);
    expect(await screen.findByLabelText("รายละเอียดรายการ 1")).toHaveValue("0.001 ความละเอียด\nรุ่นพิเศษ");
    expect(screen.getByLabelText("รายละเอียดรายการ 2")).toHaveValue("");
  });

  it("saving over the draft sends them again — a description changed ALONE goes with the PUT", async () => {
    render(<InvoiceDocumentPage />);
    fireEvent.change(await screen.findByLabelText("รายละเอียดรายการ 2"), { target: { value: "ยาว 5 เมตร" } });
    fireEvent.click(screen.getByRole("button", { name: "บันทึกร่าง" }));
    await waitFor(() => expect(calls("/api/accounting/documents/d4", "PUT")).toHaveLength(1));
    const sent = JSON.parse(String((calls("/api/accounting/documents/d4", "PUT")[0][1] as RequestInit).body));
    expect(sent.lines.map((l: { description: string }) => l.description)).toEqual(["0.001 ความละเอียด\nรุ่นพิเศษ", "ยาว 5 เมตร"]);
  });

  // v67 (the owner, 2026-12-15): the tick "ลูกค้าไม่มีเลขผู้เสียภาษี" lives on the draft — saving over it must not lose it
  // (the box for it is on the form — step 2; here the stored value only has to go round and come back).
  it("a draft with the 'no tax id' tick sends it again when saved over — a save never drops it by accident", async () => {
    override = (path, init) => {
      if (path !== "/api/accounting/documents/d4") return undefined;
      const ticked = { ...DRAFT_DOC, buyerTaxId: "", buyerNoTaxId: true };
      if (init?.method === "PUT") return json({ ...ticked, updatedAt: "t2" });
      return json({ document: ticked, seller: SELLER, impact: { ...IMPACT, status: "draft", docNo: null } });
    };
    render(<InvoiceDocumentPage />);
    fireEvent.change(await screen.findByLabelText("รายละเอียดรายการ 2"), { target: { value: "ยาว 5 เมตร" } });
    fireEvent.click(screen.getByRole("button", { name: "บันทึกร่าง" }));
    await waitFor(() => expect(calls("/api/accounting/documents/d4", "PUT")).toHaveLength(1));
    const sent = JSON.parse(String((calls("/api/accounting/documents/d4", "PUT")[0][1] as RequestInit).body));
    expect([sent.buyerTaxId, sent.buyerNoTaxId]).toEqual(["", true]);
  });

  it("a draft with a tax id sends the tick off — a number wins over it", async () => {
    render(<InvoiceDocumentPage />);
    fireEvent.change(await screen.findByLabelText("รายละเอียดรายการ 2"), { target: { value: "ยาว 5 เมตร" } });
    fireEvent.click(screen.getByRole("button", { name: "บันทึกร่าง" }));
    await waitFor(() => expect(calls("/api/accounting/documents/d4", "PUT")).toHaveLength(1));
    const sent = JSON.parse(String((calls("/api/accounting/documents/d4", "PUT")[0][1] as RequestInit).body));
    expect([sent.buyerTaxId, sent.buyerNoTaxId]).toEqual(["0107537000114", false]);
  });
});

describe("an issued invoice", () => {
  beforeEach(() => {
    params = { id: "d3" };
    override = (path, init) => {
      if (path === "/api/accounting/documents/d3" && !init?.method) return json({ document: ISSUED_DOC, seller: SELLER, impact: IMPACT });
      return undefined;
    };
  });

  it("prints as the paper the customer gets — title, number, total in words", async () => {
    render(<InvoiceDocumentPage />);
    // The paper holds an original, a copy and a hidden measuring copy: every word is there more than once.
    expect((await screen.findAllByText("ใบส่งสินค้า/ใบแจ้งหนี้/ใบกำกับภาษี")).length).toBeGreaterThan(0);
    expect(screen.getAllByText("INV2026110033").length).toBeGreaterThan(0);
    expect(screen.getAllByText(/สองหมื่นสามร้อยสามสิบบาทถ้วน/).length).toBeGreaterThan(0);
  });

  it("a line's description (v62) is printed under its name on the issued paper — the original and the copy", async () => {
    override = (path, init) =>
      path === "/api/accounting/documents/d3" && !init?.method
        ? json({ document: { ...ISSUED_DOC, lines: [{ ...ISSUED_DOC.lines[0], description: "จาระบีเกรดอาหาร" }] }, seller: SELLER, impact: IMPACT })
        : undefined;
    render(<InvoiceDocumentPage />);
    await screen.findByTestId("invoice-paper");
    for (const id of ["invoice-copy-original", "invoice-copy-duplicate"]) {
      const cell = within(screen.getByTestId(id)).getByTestId("invoice-paper-items").querySelector("tbody tr.bn-row td:nth-child(2)") as HTMLElement;
      expect(cell.firstChild!.textContent).toBe("อะไหล่ Grip");
      expect(cell.querySelector("span")!.textContent).toBe("จาระบีเกรดอาหาร");
    }
  });

  it("the paper is the print root, with the original AND the copy (one print = both)", async () => {
    render(<InvoiceDocumentPage />);
    await screen.findByTestId("invoice-paper");
    expect(screen.getByTestId("invoice-paper").hasAttribute("data-print-root")).toBe(true);
    expect(within(screen.getByTestId("invoice-copy-original")).getByTestId("invoice-copy-label")).toHaveTextContent("ต้นฉบับ (เอกสารออกเป็นชุด)");
    expect(within(screen.getByTestId("invoice-copy-duplicate")).getByTestId("invoice-copy-label")).toHaveTextContent("สำเนา (เอกสารออกเป็นชุด)");
  });

  it("the page is wider than the module's others, so the paper has room to grow on screen", async () => {
    render(<InvoiceDocumentPage />);
    await screen.findByTestId("invoice-paper");
    const main = document.querySelector("main")!;
    expect(main.querySelector('[class~="max-w-[100rem]"]')).not.toBeNull();
    expect(main.querySelector(".max-w-7xl")).toBeNull();
  });

  it("says what deleting takes along, and offers to email the code — it asks for no password and sends no code on opening", async () => {
    render(<InvoiceDocumentPage />);
    fireEvent.click(await screen.findByRole("button", { name: "ลบเอกสาร" }));
    const dialog = screen.getByRole("dialog", { name: "ลบ INV2026110033?" });
    expect(within(dialog).getByText(/รายการขายใน dashboard ที่สร้างจากใบนี้จะถูกลบด้วย/)).toBeInTheDocument();
    expect(within(dialog).getByText(/ใบถัดไปจะได้เลขนี้แทน/)).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "ส่งรหัสไปที่อีเมล" })).toBeInTheDocument();
    expect(within(dialog).queryByLabelText(/รหัสผ่าน/)).not.toBeInTheDocument();
    expect(calls("/api/accounting/documents/d3/delete-code", "POST")).toHaveLength(0);
    expect(calls("/api/accounting/documents/d3", "DELETE")).toHaveLength(0);
  });

  it("deletes with the emailed code: asked on the button, sent as { code }, then back to the list", async () => {
    override = (path, init) => {
      if (path === "/api/accounting/documents/d3" && !init?.method) return json({ document: ISSUED_DOC, seller: SELLER, impact: IMPACT });
      if (path === "/api/accounting/documents/d3/delete-code" && init?.method === "POST") return json({ sent: true, email: "a***@gmail.com", minutes: 10 });
      if (path === "/api/accounting/documents/d3" && init?.method === "DELETE") return json({ docNo: "INV2026110033" });
      return undefined;
    };
    render(<InvoiceDocumentPage />);
    fireEvent.click(await screen.findByRole("button", { name: "ลบเอกสาร" }));
    const dialog = screen.getByRole("dialog", { name: "ลบ INV2026110033?" });
    fireEvent.click(within(dialog).getByRole("button", { name: "ส่งรหัสไปที่อีเมล" }));
    fireEvent.change(await within(dialog).findByLabelText("รหัส 6 หลักจากอีเมล"), { target: { value: "123456" } });
    expect(calls("/api/accounting/documents/d3/delete-code", "POST")).toHaveLength(1);
    fireEvent.click(within(dialog).getByRole("button", { name: "ลบเอกสาร" }));
    await waitFor(() => expect(calls("/api/accounting/documents/d3", "DELETE")).toHaveLength(1));
    expect(JSON.parse(String((calls("/api/accounting/documents/d3", "DELETE")[0][1] as RequestInit).body))).toEqual({ code: "123456" });
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/accounting/invoices"));
  });

  it("links to its sale on the dashboard", async () => {
    render(<InvoiceDocumentPage />);
    expect(await screen.findByRole("link", { name: /เปิดรายการขายใน dashboard/ })).toHaveAttribute("href", "/dashboard?edit=sale-9");
  });
});

// The customer's PO number is on the SCREEN only (the invoice page's right-hand panel), never on the paper — the owner, 2026-12-10.
describe("an issued invoice — the customer's PO number (screen only)", () => {
  let doc: Record<string, unknown>;
  beforeEach(() => {
    params = { id: "d3" };
    doc = { ...ISSUED_DOC, customerPoNo: "PO-6611" };
    override = (path, init) => (path === "/api/accounting/documents/d3" && !init?.method ? json({ document: doc, seller: SELLER, impact: IMPACT }) : undefined);
  });
  /** The panel's first card is the one with the number, the totals and ครบกำหนด. */
  const panelRow = () => screen.queryByTestId("invoice-customer-po");

  it("the panel shows PO ลูกค้า and the number, with (ไม่แสดงในเอกสาร) under it — after ครบกำหนด", async () => {
    render(<InvoiceDocumentPage />);
    await screen.findByTestId("invoice-paper");
    const dd = panelRow()!;
    expect(dd.tagName).toBe("DD");
    expect(dd.firstChild!.textContent).toBe("PO-6611");
    const note = within(dd).getByText("(ไม่แสดงในเอกสาร)");
    expect(note.tagName).toBe("SPAN");
    expect(note.className).toContain("block");
    expect(note.className).toContain("text-xs");
    expect(dd.className).toContain("text-right");
    // A long number must not push the panel wider than it is.
    expect(dd.className).toContain("wrap-anywhere");
    const dt = dd.previousElementSibling as HTMLElement;
    expect(dt.tagName).toBe("DT");
    expect(dt.textContent).toBe("PO ลูกค้า");
    // In the same list, right after ครบกำหนด.
    const due = within(dd.closest("dl") as HTMLElement).getByText("ครบกำหนด", { selector: "dt" });
    expect(due.nextElementSibling!.nextElementSibling).toBe(dt);
  });

  it("the paper does NOT have it — not in the original, the copy or the measuring copy", async () => {
    render(<InvoiceDocumentPage />);
    await screen.findByTestId("invoice-paper");
    expect(panelRow()).not.toBeNull();
    const paper = screen.getByTestId("invoice-paper");
    expect(paper.textContent).not.toContain("PO-6611");
    expect(paper.textContent).not.toContain("PO ลูกค้า");
    for (const id of ["invoice-copy-original", "invoice-copy-duplicate"]) {
      expect(within(screen.getByTestId(id)).queryByText(/PO-6611|PO ลูกค้า/)).toBeNull();
    }
  });

  it("no row at all when the number is blank (or only spaces)", async () => {
    for (const customerPoNo of ["", "   "]) {
      doc = { ...ISSUED_DOC, customerPoNo };
      const { unmount } = render(<InvoiceDocumentPage />);
      await screen.findByTestId("invoice-paper");
      expect(panelRow()).toBeNull();
      expect(screen.queryByText("PO ลูกค้า", { selector: "dt" })).toBeNull();
      expect(screen.queryByText("(ไม่แสดงในเอกสาร)")).toBeNull();
      unmount();
    }
  });

  it("an invoice issued elsewhere shows the number WITHOUT the bracket — we do not know what its original says", async () => {
    doc = { ...ISSUED_DOC, source: "external", externalNote: "แฟ้มใบกำกับ 2569 ตู้ 2", customerPoNo: "PO-6611" };
    render(<InvoiceDocumentPage />);
    await screen.findByTestId("external-banner");
    const dd = panelRow()!;
    expect(dd.textContent).toBe("PO-6611");
    expect(dd.previousElementSibling!.textContent).toBe("PO ลูกค้า");
    expect(screen.queryByText("(ไม่แสดงในเอกสาร)")).toBeNull();
    // Its paper does not print it either.
    expect(screen.getByTestId("invoice-paper").textContent).not.toContain("PO-6611");
  });

  it("the card 'ส่งของจาก PO ลูกค้า … →' is still there for a delivery, besides the panel's row", async () => {
    doc = { ...ISSUED_DOC, customerPoNo: "PO-6611", salesOrderId: "so1" };
    render(<InvoiceDocumentPage />);
    const link = await screen.findByRole("link", { name: "ส่งของจาก PO ลูกค้า PO-6611 →" });
    expect(link).toHaveAttribute("href", "/accounting/sales-orders/so1");
    expect(panelRow()).not.toBeNull();
    expect(screen.getByTestId("invoice-paper").textContent).not.toContain("PO-6611");
  });
});

// v67, step 2 (the owner, 2026-12-15): an invoice issued BEFORE the rule has neither the customer's tax id nor the tick. It may
// still be printed — a small amber warning above the print button says to look before it goes to the customer.
describe("an issued invoice — the customer's tax id (v67): a warning near the print button when it has neither", () => {
  const WARNING = "เอกสารนี้ไม่มีเลขประจำตัวผู้เสียภาษีของลูกค้า — ยังพิมพ์ได้ แต่ควรตรวจก่อนส่งให้ลูกค้า";
  const NOTE = "ลูกค้าไม่มีเลขผู้เสียภาษี (ติ๊กไว้ตอนออกเอกสาร)";
  let doc: Record<string, unknown>;
  let printSpy: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    params = { id: "d3" };
    doc = { ...ISSUED_DOC, buyerTaxId: "" };
    override = (path, init) => (path === "/api/accounting/documents/d3" && !init?.method ? json({ document: doc, seller: SELLER, impact: IMPACT }) : undefined);
    printSpy = vi.spyOn(window, "print").mockImplementation(() => {});
  });
  afterEach(() => {
    printSpy.mockRestore();
  });
  const open = async () => {
    render(<InvoiceDocumentPage />);
    await screen.findByTestId("invoice-paper");
  };
  const printButton = () => screen.getByRole("button", { name: "พิมพ์ / บันทึก PDF" });

  it("neither a tax id nor the tick: an amber box with the words, in the panel, right above the print button — and printing still works", async () => {
    await open();
    const warning = screen.getByTestId("no-buyer-tax-id-warning");
    expect(warning).toHaveTextContent(WARNING);
    expect(warning.className).toContain("border-amber-200");
    expect(warning.className).toContain("bg-amber-50");
    expect(warning.className).toContain("text-xs");
    // The signature picker (2026-12-16) sits between the notice and the button: notice → picker → print button.
    expect(warning.nextElementSibling).toBe(screen.getByTestId("paper-signature-picker"));
    expect(screen.getByTestId("paper-signature-picker").nextElementSibling).toBe(printButton());
    expect(screen.getByRole("complementary", { name: "รายละเอียดเอกสาร" }).contains(warning)).toBe(true);
    expect(screen.queryByTestId("buyer-no-tax-id-note")).toBeNull();
    fireEvent.click(printButton());
    expect(printSpy).toHaveBeenCalledTimes(1);
  });

  it("a tax id: no warning, no note", async () => {
    doc = { ...ISSUED_DOC, buyerTaxId: "0107537000114" };
    await open();
    expect(screen.queryByTestId("no-buyer-tax-id-warning")).toBeNull();
    expect(screen.queryByTestId("buyer-no-tax-id-note")).toBeNull();
  });

  it("the tick: no warning — one small grey line says it was ticked when the document was issued; printing works", async () => {
    doc = { ...ISSUED_DOC, buyerTaxId: "", buyerNoTaxId: true };
    await open();
    expect(screen.queryByTestId("no-buyer-tax-id-warning")).toBeNull();
    const note = screen.getByTestId("buyer-no-tax-id-note");
    expect(note).toHaveTextContent(NOTE);
    expect(note.className).toContain("text-xs");
    expect(note.className).toContain("text-gray-500");
    expect(screen.getByRole("complementary", { name: "รายละเอียดเอกสาร" }).contains(note)).toBe(true);
    fireEvent.click(printButton());
    expect(printSpy).toHaveBeenCalledTimes(1);
  });

  it("an older answer with no buyerNoTaxId at all counts as false — the warning; a tax id of only spaces is no tax id", async () => {
    doc = { ...ISSUED_DOC, buyerTaxId: "  " };
    expect("buyerNoTaxId" in doc).toBe(false);
    await open();
    expect(screen.getByTestId("no-buyer-tax-id-warning")).toBeInTheDocument();
  });

  it("a voided invoice can be printed too — so it has the warning too", async () => {
    doc = { ...ISSUED_DOC, buyerTaxId: "", status: "void", voidReason: "ออกผิด" };
    await open();
    expect(screen.getByTestId("no-buyer-tax-id-warning")).toHaveTextContent(WARNING);
    expect(printButton()).toBeInTheDocument();
  });

  it("an invoice issued elsewhere has no print button — and neither the warning nor the note", async () => {
    for (const buyerNoTaxId of [false, true]) {
      doc = { ...ISSUED_DOC, buyerTaxId: "", buyerNoTaxId, source: "external", externalNote: "แฟ้มใบกำกับ 2569 ตู้ 2" };
      const { unmount } = render(<InvoiceDocumentPage />);
      await screen.findByTestId("external-banner");
      expect(screen.queryByRole("button", { name: "พิมพ์ / บันทึก PDF" })).toBeNull();
      expect(screen.queryByTestId("no-buyer-tax-id-warning")).toBeNull();
      expect(screen.queryByTestId("buyer-no-tax-id-note")).toBeNull();
      unmount();
    }
  });

  it("the paper does not print the warning or the note — they are for the screen", async () => {
    await open();
    expect(screen.getByTestId("invoice-paper").textContent).not.toContain("ยังพิมพ์ได้");
    expect(screen.getByTestId("invoice-paper").textContent).not.toContain("ไม่มีเลขผู้เสียภาษี");
  });
});

// Printing: ONE button, both copies in one file, named {us}_{number}_{customer}_{ชื่องาน}
// (the owner's FlowAccount invoice sample), and ผู้ขาย + the customer's withholding rate from the answer's `paper`.
describe("an issued invoice — printing and its paper's extras", () => {
  const PAGE_TITLE = "หน้าใบแจ้งหนี้";
  const FILE = "บริษัท โปรฟิน แล็บ จำกัด_INV2026110033_บริษัท เอ จำกัด_เทสโปรเจค (เทสรายละเอียด )";
  const SERVICE_LINE = { ...ISSUED_DOC.lines[0], lineType: "service", name: "ค่าติดตั้ง", unit: "งาน", unitPriceSatang: 500000, amountSatang: 500000 };
  let doc: Record<string, unknown>;
  let paperExtras: unknown;
  let titleAtPrint: string[];
  let printSpy: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    params = { id: "d3" };
    // 19,000.00 of goods + 5,000.00 of services, 7% VAT.
    doc = {
      ...ISSUED_DOC, projectName: "เทสโปรเจค (เทสรายละเอียด )", lines: [ISSUED_DOC.lines[0], SERVICE_LINE],
      subtotalSatang: 2400000, vatBaseSatang: 2400000, vatSatang: 168000, totalSatang: 2568000,
    };
    paperExtras = { salespersonName: "Pumin Lomwong", whtPercent: 3 };
    override = (path, init) => {
      if (path === "/api/accounting/documents/d3" && !init?.method) return json({ document: doc, seller: SELLER, impact: IMPACT, ...(paperExtras === undefined ? {} : { paper: paperExtras }) });
      return undefined;
    };
    document.title = PAGE_TITLE;
    titleAtPrint = [];
    printSpy = vi.spyOn(window, "print").mockImplementation(() => { titleAtPrint.push(document.title); });
  });
  afterEach(() => {
    printSpy.mockRestore();
  });
  const printButton = () => screen.findByRole("button", { name: "พิมพ์ / บันทึก PDF" });

  it("ONE button — พิมพ์ / บันทึก PDF, saying ต้นฉบับ + สำเนา come in one file — replaces the two (พิมพ์ต้นฉบับ / พิมพ์สำเนา)", async () => {
    render(<InvoiceDocumentPage />);
    const button = await printButton();
    expect(button).toHaveAttribute("title", "ต้นฉบับ + สำเนา ในไฟล์เดียว");
    expect(button.className).toContain("w-full");
    expect(screen.queryByRole("button", { name: "พิมพ์ต้นฉบับ" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "พิมพ์สำเนา" })).not.toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /พิมพ์/ })).toHaveLength(1);
    const hint = screen.getByText("ได้ต้นฉบับ + สำเนาในไฟล์เดียว — เลือกเครื่องพิมพ์ «Save as PDF» เพื่อบันทึกเป็นไฟล์ PDF");
    expect(hint.className).toContain("text-xs");
    // The old hint is gone, and there is no copy label to switch.
    expect(screen.queryByText("เลือกเครื่องพิมพ์ «Save as PDF» เพื่อบันทึกเป็นไฟล์ PDF")).not.toBeInTheDocument();
    expect(screen.queryByText("(สำเนา)")).not.toBeInTheDocument();
  });

  it("prints once; the file is named {our company}_{number}_{customer}_{ชื่องาน} while print() runs, and put back at afterprint", async () => {
    render(<InvoiceDocumentPage />);
    fireEvent.click(await printButton());
    expect(printSpy).toHaveBeenCalledTimes(1);
    expect(titleAtPrint).toEqual([FILE]);
    window.dispatchEvent(new Event("afterprint"));
    expect(document.title).toBe(PAGE_TITLE);
  });

  it("a blank ชื่องาน is left out of the name", async () => {
    doc = { ...doc, projectName: "" };
    render(<InvoiceDocumentPage />);
    fireEvent.click(await printButton());
    expect(titleAtPrint).toEqual(["บริษัท โปรฟิน แล็บ จำกัด_INV2026110033_บริษัท เอ จำกัด"]);
  });

  it("the paper's font still arriving: the button waits for it (the sheets are cut from the real font), THEN prints — once, the file already named", async () => {
    render(<InvoiceDocumentPage />);
    const button = await printButton();
    let arrive!: () => void;
    const ready = new Promise<void>((resolve) => { arrive = resolve; });
    Object.defineProperty(document, "fonts", { configurable: true, value: { status: "loading", ready, addEventListener: () => {}, removeEventListener: () => {} } });
    try {
      fireEvent.click(button);
      expect(printSpy).not.toHaveBeenCalled();
      expect(document.title).toBe(FILE);
      arrive();
      await act(async () => { await ready; });
      await waitFor(() => expect(printSpy).toHaveBeenCalledTimes(1));
      expect(titleAtPrint).toEqual([FILE]);
    } finally {
      delete (document as unknown as { fonts?: unknown }).fonts;
    }
  });

  it("plain Ctrl+P (no button): beforeprint sets the name, afterprint gives the title back", async () => {
    render(<InvoiceDocumentPage />);
    await printButton();
    expect(document.title).toBe(PAGE_TITLE);
    window.dispatchEvent(new Event("beforeprint"));
    expect(document.title).toBe(FILE);
    window.dispatchEvent(new Event("afterprint"));
    expect(document.title).toBe(PAGE_TITLE);
  });

  it("leaving the page during a print gives the title back, and the listeners go", async () => {
    const { unmount } = render(<InvoiceDocumentPage />);
    await printButton();
    window.dispatchEvent(new Event("beforeprint"));
    expect(document.title).toBe(FILE);
    unmount();
    expect(document.title).toBe(PAGE_TITLE);
    window.dispatchEvent(new Event("beforeprint"));
    expect(document.title).toBe(PAGE_TITLE);
  });

  it("ผู้ขาย and the customer's usual withholding rate come from the answer's paper: the name in the details, the rate on the service row", async () => {
    render(<InvoiceDocumentPage />);
    await printButton();
    const original = within(screen.getByTestId("invoice-copy-original"));
    expect(original.getByText("ผู้ขาย", { selector: "dt" }).nextElementSibling).toHaveTextContent("Pumin Lomwong");
    const rows = [...original.getByTestId("invoice-paper-items").querySelectorAll("tbody tr.bn-row")];
    expect(rows.map((r) => r.querySelectorAll("td")[7].textContent)).toEqual(["ไม่หัก", "3 %"]);
    // 3 % of the 5,000.00 of services.
    expect(original.getByText("หักภาษี ณ ที่จ่ายทั้งสิ้น").closest("[data-row]")!.querySelector("[data-amount]")).toHaveTextContent("150.00");
  });

  it("an answer without a paper (an older one): ผู้ขาย — and nothing withheld", async () => {
    paperExtras = undefined;
    render(<InvoiceDocumentPage />);
    await printButton();
    const original = within(screen.getByTestId("invoice-copy-original"));
    expect(original.getByText("ผู้ขาย", { selector: "dt" }).nextElementSibling).toHaveTextContent("—");
    const rows = [...original.getByTestId("invoice-paper-items").querySelectorAll("tbody tr.bn-row")];
    expect(rows.map((r) => r.querySelectorAll("td")[7].textContent)).toEqual(["ไม่หัก", "ไม่หัก"]);
  });

  it("a cancelled invoice's paper wears the ยกเลิก stamp (it can still be printed, never as a live one)", async () => {
    doc = { ...doc, status: "void", voidReason: "ลูกค้ายกเลิก" };
    render(<InvoiceDocumentPage />);
    await printButton();
    expect(within(screen.getByTestId("invoice-copy-original")).getByTestId("invoice-void-mark")).toBeInTheDocument();
  });
});

// วันวางบิล — the day the bill is handed to the customer (the owner,
// 2026-11-23). Set on the invoice's page, with a note that the CRM alert
// comes BILLING_REMINDER_LEAD_DAYS (7) days before it.
describe("an issued invoice — วันวางบิล", () => {
  let saved: string | null;
  let refuse: string | null;
  let status: string;
  beforeEach(() => {
    params = { id: "d3" };
    saved = null;
    refuse = null;
    status = "issued";
    override = (path, init) => {
      if (path === "/api/accounting/documents/d3" && !init?.method) {
        return json({ document: { ...ISSUED_DOC, status, billingDate: saved }, seller: SELLER, impact: IMPACT });
      }
      if (path === "/api/accounting/documents/d3/billing-date" && init?.method === "PATCH") {
        if (refuse) return json({ error: refuse }, 400);
        saved = JSON.parse(String(init.body)).billingDate;
        return json({ ...ISSUED_DOC, billingDate: saved });
      }
      return undefined;
    };
  });
  const box = () => screen.getByTestId("invoice-billing-date");
  const sent = () => calls("/api/accounting/documents/d3/billing-date", "PATCH").map(([, i]) => JSON.parse(String((i as RequestInit).body)));

  it("says it is not set yet — and, with a star, that the reminder comes 7 days before", async () => {
    render(<InvoiceDocumentPage />);
    await screen.findByTestId("invoice-billing-date");
    expect(box()).toHaveTextContent("วันวางบิล");
    expect(box()).toHaveTextContent("ยังไม่ได้กำหนด");
    expect(box()).toHaveTextContent("* ระบบจะแจ้งเตือนก่อนถึงวันวางบิล 7 วัน");
  });

  it("sets it, and shows the day saved", async () => {
    render(<InvoiceDocumentPage />);
    fireEvent.click(await screen.findByRole("button", { name: "กำหนดวันวางบิล" }));
    fireEvent.change(screen.getByPlaceholderText("เลือกวันวางบิล"), { target: { value: "2026-11-30" } });
    fireEvent.click(screen.getByRole("button", { name: "บันทึกวันวางบิล" }));
    await waitFor(() => expect(sent()).toEqual([{ billingDate: "2026-11-30" }]));
    await waitFor(() => expect(box()).toHaveTextContent("30 พ.ย. 2026"));
    expect(screen.getByRole("button", { name: "เปลี่ยนวันวางบิล" })).toBeInTheDocument();
  });

  it("ยกเลิก leaves it as it was, sending nothing", async () => {
    render(<InvoiceDocumentPage />);
    fireEvent.click(await screen.findByRole("button", { name: "กำหนดวันวางบิล" }));
    fireEvent.click(within(box()).getByRole("button", { name: "ยกเลิก" }));
    expect(box()).toHaveTextContent("ยังไม่ได้กำหนด");
    expect(sent()).toEqual([]);
  });

  it("clears it", async () => {
    saved = "2026-11-30";
    render(<InvoiceDocumentPage />);
    await waitFor(() => expect(box()).toHaveTextContent("30 พ.ย. 2026"));
    fireEvent.click(screen.getByRole("button", { name: "ล้างวันวางบิล" }));
    await waitFor(() => expect(sent()).toEqual([{ billingDate: null }]));
    await waitFor(() => expect(box()).toHaveTextContent("ยังไม่ได้กำหนด"));
  });

  it("says why when the server refuses, and keeps the form open", async () => {
    refuse = "วันวางบิลต้องไม่ก่อนวันที่ของใบแจ้งหนี้";
    render(<InvoiceDocumentPage />);
    fireEvent.click(await screen.findByRole("button", { name: "กำหนดวันวางบิล" }));
    fireEvent.change(screen.getByPlaceholderText("เลือกวันวางบิล"), { target: { value: "2026-11-01" } });
    fireEvent.click(screen.getByRole("button", { name: "บันทึกวันวางบิล" }));
    expect(await within(box()).findByRole("alert")).toHaveTextContent("วันวางบิลต้องไม่ก่อนวันที่ของใบแจ้งหนี้");
    expect(screen.getByPlaceholderText("เลือกวันวางบิล")).toBeInTheDocument();
  });

  it("a cancelled invoice shows its day but offers no change", async () => {
    saved = "2026-11-30";
    status = "void";
    render(<InvoiceDocumentPage />);
    await waitFor(() => expect(box()).toHaveTextContent("30 พ.ย. 2026"));
    expect(within(box()).queryByRole("button")).toBeNull();
  });
});

// The owner (2026-11-23): an invoice still owed says whether its bill is out,
// in the status column and as two tabs to narrow by.
describe("the invoice list — ออกใบวางบิลแล้ว / ยังไม่ได้ออกใบวางบิล", () => {
  const LIST = [
    { id: "b1", docNo: "INV2026110003", status: "issued", source: "internal", isTaxInvoice: true, issueDate: "2026-11-15", dueDate: "2026-12-15", buyerName: "บริษัท เจเจบี จำกัด", projectName: "", customerPoNo: "123456", totalSatang: 2140000, paidSatang: 0, onBillingNote: true },
    { id: "b2", docNo: "INV2026110002", status: "issued", source: "internal", isTaxInvoice: true, issueDate: "2026-11-14", dueDate: "2026-12-14", buyerName: "บริษัท หมีน้อย จำกัด", projectName: "", customerPoNo: "5555", totalSatang: 21400000, paidSatang: 0, onBillingNote: false },
    { id: "b3", docNo: "INV2026110001", status: "issued", source: "internal", isTaxInvoice: true, issueDate: "2026-11-13", dueDate: "2026-12-13", buyerName: "บริษัท หมีน้อย จำกัด", projectName: "", customerPoNo: "", totalSatang: 5243000, paidSatang: 5243000, onBillingNote: true },
    { id: "b4", docNo: "INV2026100009", status: "issued", source: "internal", isTaxInvoice: true, issueDate: "2026-10-01", dueDate: "2026-10-31", buyerName: "บริษัท ซี จำกัด", projectName: "", customerPoNo: "", totalSatang: 100000, paidSatang: 0 },
  ];
  beforeEach(() => {
    override = (path) => (path === "/api/accounting/documents" ? json(LIST) : undefined);
  });
  const table = () => within(screen.getByTestId("invoice-table"));
  const rowOf = (docNo: string) => table().getByText(docNo).closest("tr")!;

  it("says it beside รอเก็บเงิน — and beside เกินกำหนด, which is waiting too", async () => {
    render(<InvoiceListPage />);
    await screen.findByTestId("invoice-table");
    expect(rowOf("INV2026110003").textContent).toContain("รอเก็บเงิน");
    expect(rowOf("INV2026110003").textContent).toContain("ออกใบวางบิลแล้ว");
    expect(rowOf("INV2026110002").textContent).toContain("ยังไม่ได้ออกใบวางบิล");
    // An older answer without the field reads as not billed.
    expect(rowOf("INV2026100009").textContent).toContain("เกินกำหนด");
    expect(rowOf("INV2026100009").textContent).toContain("ยังไม่ได้ออกใบวางบิล");
  });

  it("says nothing about it once the money is in", async () => {
    render(<InvoiceListPage />);
    await screen.findByTestId("invoice-table");
    expect(rowOf("INV2026110001").textContent).toContain("เก็บเงินแล้ว");
    expect(rowOf("INV2026110001").textContent).not.toMatch(/ใบวางบิล/);
  });

  it("two tabs narrow to them, counting only the invoices still owed", async () => {
    render(<InvoiceListPage />);
    await screen.findByTestId("invoice-table");
    fireEvent.click(screen.getByRole("tab", { name: "ออกใบวางบิลแล้ว 1" }));
    expect(table().getAllByRole("row")).toHaveLength(2); // header + INV2026110003
    expect(table().getByText("INV2026110003")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "ยังไม่ได้ออกใบวางบิล 2" }));
    expect(table().getAllByRole("row")).toHaveLength(3);
    expect(table().queryByText("INV2026110003")).toBeNull();
  });
});

// ── Our side's signature picture and date (the owner, 2026-12-16) ──
describeSignatureOnPage({
  name: "an issued invoice",
  prefix: "invoice",
  role: "ผู้อนุมัติ",
  issueDate: "2026-11-06",
  issueDateText: "06/11/2026",
  docPath: "/api/accounting/documents/d3",
  answer: (change) => ({ document: { ...ISSUED_DOC, ...change }, seller: SELLER, impact: IMPACT }),
  voided: { status: "void", voidReason: "ออกผิด" },
  use: (fn) => {
    override = fn;
  },
  calls: (path, method) => calls(path, method),
  open: async () => {
    params = { id: "d3" };
    render(<InvoiceDocumentPage />);
    await screen.findByRole("button", { name: "พิมพ์ / บันทึก PDF" });
  },
});

describe("an issued invoice — the signature picker is for what can be printed here", () => {
  const PIC = "https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/signatures/somchai.png";
  beforeEach(() => {
    params = { id: "d3" };
  });

  it("an invoice issued elsewhere has no print button, so no picker (its paper is only looked at)", async () => {
    override = (path, init) =>
      path === "/api/accounting/documents/d3" && !init?.method ? json({ document: { ...ISSUED_DOC, source: "external", externalNote: "แฟ้มใบกำกับ 2569 ตู้ 2" }, seller: SELLER, impact: IMPACT }) : undefined;
    render(<InvoiceDocumentPage />);
    await screen.findByTestId("external-banner");
    expect(screen.queryByRole("button", { name: "พิมพ์ / บันทึก PDF" })).toBeNull();
    expect(screen.queryByTestId("paper-signature-picker")).toBeNull();
  });

  it("a draft is in the editor — no print button, no picker", async () => {
    override = (path, init) =>
      path === "/api/accounting/documents/d3" && !init?.method
        ? json({ document: { ...ISSUED_DOC, status: "draft", docNo: null, issuedAt: null, issuedBy: null }, seller: SELLER, impact: IMPACT })
        : undefined;
    render(<InvoiceDocumentPage />);
    // The editor is up (its date field is "วันที่ออกเอกสาร") — it has no print button and no picker.
    await screen.findByText("วันที่ออกเอกสาร", { exact: false });
    expect(screen.queryByRole("button", { name: "พิมพ์ / บันทึก PDF" })).toBeNull();
    expect(screen.queryByTestId("paper-signature-picker")).toBeNull();
  });

  it("a save is a line in the document's history — the list is read again, as it is after every other change there", async () => {
    let history = 0;
    override = (path, init) => {
      if (path === "/api/accounting/documents/d3" && !init?.method) return json({ document: ISSUED_DOC, seller: SELLER, impact: IMPACT });
      if (path === "/api/accounting/audit") {
        history += 1;
        return json([]);
      }
      if (path === "/api/salespeople") return json([{ id: "s1", name: "สมชาย ใจดี", signatureUrl: PIC }]);
      if (path === "/api/accounting/documents/d3/signature" && init?.method === "PATCH") return json({ ...ISSUED_DOC, signerId: "s1", signerName: "สมชาย ใจดี", signatureUrl: PIC, signDate: null });
      return undefined;
    };
    render(<InvoiceDocumentPage />);
    await screen.findByRole("button", { name: "พิมพ์ / บันทึก PDF" });
    await waitFor(() => expect(screen.getByTestId("paper-signature-picker")).toHaveAttribute("data-list", "ready"));
    await waitFor(() => expect(history).toBeGreaterThan(0));
    const before = history;
    fireEvent.click(document.getElementById("paper-signer")!);
    fireEvent.click(within(document.querySelector("[data-dropdown-panel]") as HTMLElement).getByText("สมชาย ใจดี"));
    await waitFor(() => expect(history).toBeGreaterThan(before));
  });
});
