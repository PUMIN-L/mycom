/**
 * Customer POs, through the real pages:
 *  • the list: what is still to deliver (ex VAT), late ones in red, ส่งของ ▸
 *    only while something is left, status tabs;
 *  • a new PO: filled from the quotation the customer accepted, the
 *    customer's PO number asked for before anything is sent;
 *  • one PO: ordered / delivered / left per line, its deliveries, and what can
 *    still be done — edit (before any invoice), reschedule, cancel the rest
 *    with a reason (not once everything went), delete (blocked by deliveries);
 *  • a delivery: the invoice opens with what is left, each line's discount and
 *    the bill's following the quantity sent, nothing beyond what is left;
 *  • the dashboard's ยอดรอส่งของ: hidden when the module is off, never taking
 *    the dashboard down with a bad answer.
 */
import { render, screen, fireEvent, waitFor, within, cleanup } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const router = { push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() };
let params: Record<string, string> = {};
let search = new URLSearchParams();
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => "/accounting/sales-orders",
  useSearchParams: () => search,
  useParams: () => params,
}));

import SalesOrderListPage from "@/app/accounting/sales-orders/page";
import NewSalesOrderPage from "@/app/accounting/sales-orders/new/page";
import SalesOrderPage from "@/app/accounting/sales-orders/[id]/page";
import { orderSeedFromQuotation } from "@/app/accounting/sales-orders/quotationSeed";
import { deliveryOrderOf, type OrderDetailView } from "@/app/accounting/sales-orders/orderClient";
import NewInvoicePage from "@/app/accounting/invoices/new/page";
import RecordExternalInvoicePage from "@/app/accounting/invoices/record-external/page";
import ReceiptDocumentPage from "@/app/accounting/receipts/[id]/page";
import InvoicePaper from "@/app/accounting/invoices/InvoicePaper";
import BacklogSection from "@/app/dashboard/BacklogSection";
import { useBacklog } from "@/app/dashboard/useBacklog";

/** The section as the dashboard mounts it: the page reads the backlog once (useBacklog) and hands it down. */
function LiveBacklogSection() {
  const { state, retry } = useBacklog(true);
  return <BacklogSection state={state} onRetry={retry} />;
}

const SELLER = { name: "บริษัท โปรฟิน แล็บ จำกัด", address: "93 นนทบุรี", taxId: "0107537000114", branchCode: "00000", phone: "", email: "" };
const SETTINGS = { seller: SELLER, sellerVersionId: "v1", vatRate: 7, creditDays: 30, bankAccounts: [] };

/**
 * PO-6611: ปั๊มน้ำ 3 × 1,000.00 less 300.00 (one delivered, with 100.00 of it)
 * and ติดตั้ง 1 × 500.00; bill discount 320.00 (90.00 of it delivered).
 * Still to deliver: 2,700 × 2/3 + 500 = 2,300 of 3,200 → 2,880 × 23/32 = 2,070.00.
 */
const ORDER = {
  id: "so1", docType: "SO", status: "issued", customerPoNo: "PO-6611", issueDate: "2026-11-10", expectedDeliveryDate: "2026-11-30",
  creditDays: 30, companyId: "co1", customerId: "c1", salespersonId: "", buyerName: "บริษัท เอ จำกัด", buyerAddress: "1 ถนนงามวงศ์วาน",
  buyerTaxId: "0107537000114", buyerBranch: "00000", priceMode: "exclusive", vatRate: 7, subtotalSatang: 320000, discountSatang: 32000,
  depositSatang: 0, vatBaseSatang: 288000, vatSatang: 20160, totalSatang: 308160, paidSatang: 0, projectName: "โรงงานบางนา", note: "",
  externalNote: "อีเมลลูกค้า 10 พ.ย.", voidReason: null, updatedAt: "t1", isTaxInvoice: false, docNo: null, salesOrderId: null, source: "internal",
  lines: [
    { id: "a", sortOrder: 0, lineType: "goods", productId: "", name: "ปั๊มน้ำ", qty: 3, unit: "ชิ้น", unitPriceSatang: 100000, discountSatang: 30000, amountSatang: 270000, isMachine: false, serials: "", warrantyMonths: null, deliveredQty: 1, sourceLineId: "" },
    { id: "b", sortOrder: 1, lineType: "service", productId: "", name: "ติดตั้ง", qty: 1, unit: "งาน", unitPriceSatang: 50000, discountSatang: 0, amountSatang: 50000, isMachine: false, serials: "", warrantyMonths: null, deliveredQty: 0, sourceLineId: "" },
  ],
};
const BLOCKED = "มีใบแจ้งหนี้ที่ส่งของจาก PO นี้แล้ว — ลบใบแจ้งหนี้นั้นก่อน หรือกด ยกเลิก PO แทน";
const DETAIL = {
  order: ORDER,
  orderStatus: "partial",
  backlogSatang: 207000,
  deliveries: [{ id: "inv1", docNo: "INV2026110001", status: "issued", source: "internal", issueDate: "2026-11-12", totalSatang: 86670 }],
  invoicedLineDiscounts: { a: 10000 },
  invoicedBillDiscountSatang: 9000,
  impact: { status: "issued", docNo: null, isLatestNumber: false, livePayments: 0, dependentDocs: 1, blockedReason: BLOCKED, sale: null, machines: { total: 0, withHistory: 0 }, receiptPayment: null },
};
/** The same PO before anything was delivered from it. */
const UNTOUCHED = {
  ...DETAIL,
  order: { ...ORDER, lines: ORDER.lines.map((l) => ({ ...l, deliveredQty: 0 })) },
  orderStatus: "open",
  backlogSatang: 288000,
  deliveries: [],
  invoicedLineDiscounts: {},
  invoicedBillDiscountSatang: 0,
  impact: { ...DETAIL.impact, dependentDocs: 0, blockedReason: null },
};
const ROWS = [
  { id: "so1", customerPoNo: "PO-6611", issueDate: "2026-11-10", expectedDeliveryDate: "2026-11-15", companyId: "co1", buyerName: "บริษัท เอ จำกัด", projectName: "โรงงานบางนา", status: "issued", orderStatus: "partial", totalSatang: 308160, vatBaseSatang: 288000, backlogSatang: 207000, late: true },
  { id: "so2", customerPoNo: "PO-7000", issueDate: "2026-10-01", expectedDeliveryDate: null, companyId: "", buyerName: "ร้าน บี", projectName: "", status: "issued", orderStatus: "complete", totalSatang: 107000, vatBaseSatang: 100000, backlogSatang: 0, late: false },
];
const BACKLOG = { today: "2026-11-19", rows: [ROWS[0]], totals: { backlogSatang: 207000, count: 1, lateSatang: 207000, lateCount: 1 } };

const json = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body });
let override: ((path: string, init?: RequestInit) => unknown) | null;
let fetchMock: ReturnType<typeof vi.fn>;
const calls = (path: string, method = "GET") =>
  fetchMock.mock.calls.filter(([u, i]) => new URL(String(u), "http://localhost").pathname === path && ((i as RequestInit | undefined)?.method ?? "GET") === method);
const bodyOf = (path: string, method: string) => JSON.parse(String((calls(path, method)[0][1] as RequestInit).body));

/** Picks `label` in the SearchableDropdown whose trigger is `#id`. */
const choose = (id: string, label: string) => {
  fireEvent.click(document.getElementById(id)!);
  fireEvent.click(within(document.querySelector("[data-dropdown-panel]") as HTMLElement).getByText(label));
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-19T03:00:00Z"));
  override = null;
  params = {};
  search = new URLSearchParams();
  router.push.mockClear();
  router.replace.mockClear();
  fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), "http://localhost");
    const custom = override?.(url.pathname, init);
    if (custom !== undefined) return custom;
    switch (url.pathname) {
      case "/api/accounting/status": return json({ twoFactorEnabled: true, username: "admin" });
      case "/api/accounting/settings": return json(SETTINGS);
      case "/api/accounting/sales-orders": return json(ROWS);
      case "/api/accounting/sales-orders/backlog": return json(BACKLOG);
      case "/api/accounting/sales-orders/so1": return json(DETAIL);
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

describe("the customer-PO list", () => {
  async function loaded() {
    render(<SalesOrderListPage />);
    await screen.findByTestId("order-table");
  }
  const table = () => within(screen.getByTestId("order-table"));

  it("shows what is still to deliver, ex VAT, late in red — and ส่งของ ▸ only while something is left", async () => {
    await loaded();
    const cards = within(screen.getByTestId("order-summary"));
    expect(cards.getAllByText("฿2,070.00")).toHaveLength(2); // all of it is late
    expect(table().getByText("PO-6611")).toBeInTheDocument();
    expect(table().getByText("เกินกำหนดส่ง")).toBeInTheDocument();
    expect(table().getByText("ส่งครบ")).toBeInTheDocument();
    const deliver = table().getAllByRole("link", { name: "ส่งของ ▸" });
    expect(deliver).toHaveLength(1);
    expect(deliver[0]).toHaveAttribute("href", "/accounting/invoices/new?fromOrder=so1");
  });

  it("narrows to a status", async () => {
    await loaded();
    fireEvent.click(screen.getByRole("tab", { name: "ส่งครบ 1" }));
    expect(table().queryByText("PO-6611")).not.toBeInTheDocument();
    expect(table().getByText("PO-7000")).toBeInTheDocument();
  });

  it("says it could not load, instead of breaking, on an answer that is not a list", async () => {
    override = (path) => (path === "/api/accounting/sales-orders" ? json({ error: "x" }) : undefined);
    render(<SalesOrderListPage />);
    expect(await screen.findByRole("alert")).toHaveTextContent("โหลดรายการ PO ลูกค้าไม่สำเร็จ");
  });
});

// The list opens on ปีนี้; a PO of last year still waiting for delivery must not
// disappear with the new year.
describe("the customer-PO list — POs still waiting from other dates", () => {
  const OLD = { ...ROWS[0], id: "old1", customerPoNo: "PO-OLD", issueDate: "2025-12-20", buyerName: "ร้าน เก่า", projectName: "", orderStatus: "open", late: true };
  const OLDER = { ...OLD, id: "old2", customerPoNo: "PO-OLDER", issueDate: "2025-03-01", orderStatus: "partial" };
  /** What the range answers, and what the backlog answers. */
  function serve(list: unknown[], backlog: unknown, backlogStatus = 200) {
    override = (path) => {
      if (path === "/api/accounting/sales-orders") return json(list);
      if (path === "/api/accounting/sales-orders/backlog") return json(backlog, backlogStatus);
      return undefined;
    };
  }
  const withRows = (rows: unknown) => ({ ...BACKLOG, rows });
  const line = (n: number) => `รวม PO ที่ยังรอส่งจากช่วงอื่นอีก ${n} ใบ`;
  const anyLine = () => screen.queryByText(/จากช่วงอื่น/);
  const table = () => within(screen.getByTestId("order-table"));
  const cards = () => screen.getByTestId("order-table").parentElement!.querySelector("ul") as HTMLElement;
  const order = () =>
    Array.from(screen.getByTestId("order-table").querySelectorAll("tbody tr td:nth-child(3)"), (td) => td.textContent);
  async function loaded() {
    render(<SalesOrderListPage />);
    await screen.findByTestId("order-table");
  }

  it("shows them under ปีนี้ on the table and the phone cards, once, newest first, and says how many", async () => {
    serve(ROWS, withRows([OLDER, OLD, ROWS[0]]));
    await loaded();
    expect(order()).toEqual(["PO-6611", "PO-7000", "PO-OLD", "PO-OLDER"]);
    expect(within(cards()).getByText("PO-OLD")).toBeInTheDocument();
    expect(within(cards()).getAllByText("PO-6611")).toHaveLength(1);
    expect(screen.getByText(line(2))).toBeInTheDocument();
  });

  it("is not empty when the range is, and the summary cards stay as they were", async () => {
    serve([], withRows([OLD]));
    await loaded();
    expect(order()).toEqual(["PO-OLD"]);
    expect(screen.queryByText(/ยังไม่มี PO ลูกค้าในช่วงนี้/)).not.toBeInTheDocument();
    expect(within(screen.getByTestId("order-summary")).getByText("1 PO · ณ วันนี้")).toBeInTheDocument();
  });

  it("keeps the empty text when nothing is waiting either", async () => {
    serve([], withRows([]));
    render(<SalesOrderListPage />);
    expect(await screen.findByText(/ยังไม่มี PO ลูกค้าในช่วงนี้/)).toBeInTheDocument();
    expect(anyLine()).not.toBeInTheDocument();
  });

  it("does not bring back a finished or cancelled PO of last year, and says nothing when none was added", async () => {
    // The server's backlog holds no complete or cancelled PO.
    serve(ROWS, withRows([ROWS[0]]));
    await loaded();
    expect(order()).toEqual(["PO-6611", "PO-7000"]);
    expect(anyLine()).not.toBeInTheDocument();
  });

  it("counts them in the tabs, finds them by search and lets them be ticked", async () => {
    serve(ROWS, withRows([OLD, OLDER]));
    await loaded();
    expect(screen.getByRole("tab", { name: "ทั้งหมด 4" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "ส่งบางส่วน 2" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "รอส่งของ 1" }));
    expect(order()).toEqual(["PO-OLD"]);
    // The line counts what was added, whatever the tab and search show.
    expect(screen.getByText(line(2))).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "ทั้งหมด 4" }));
    fireEvent.change(screen.getByRole("textbox", { name: "ค้นหา PO ลูกค้า" }), { target: { value: "po-older" } });
    expect(order()).toEqual(["PO-OLDER"]);
    expect(screen.getByText(line(2))).toBeInTheDocument();
    fireEvent.click(table().getByRole("checkbox", { name: "เลือก PO-OLDER" }));
    expect(table().getByRole("checkbox", { name: "เลือก PO-OLDER" })).toBeChecked();
    expect(within(cards()).getByRole("checkbox", { name: "เลือก PO-OLDER" })).toBeChecked();
  });

  it("adds them to every range, without the line on ทั้งหมด", async () => {
    serve(ROWS, withRows([OLD]));
    await loaded();
    choose("order-range", "เดือนนี้");
    await screen.findByTestId("order-table");
    expect(order()).toContain("PO-OLD");
    expect(screen.getByText(line(1))).toBeInTheDocument();
    choose("order-range", "ทั้งหมด");
    await screen.findByTestId("order-table");
    expect(order()).toContain("PO-OLD");
    expect(anyLine()).not.toBeInTheDocument();
  });

  it.each([
    ["failed", { error: "x" }, 500],
    ["has no rows", { totals: BACKLOG.totals }, 200],
    ["has rows that are not a list", withRows("no"), 200],
    ["has a row without an id", withRows([OLD, { customerPoNo: "PO-X" }]), 200],
    ["is null", null, 200],
  ])("shows the range's list alone when the backlog %s", async (_name, body, status) => {
    serve(ROWS, body, status);
    await loaded();
    expect(order()).toEqual(["PO-6611", "PO-7000"]);
    expect(anyLine()).not.toBeInTheDocument();
  });
});

describe("a new customer PO", () => {
  const QUOTATION = {
    id: "q1",
    docNo: "QT-2611-001",
    data: {
      companyId: "co1",
      customerId: "c1",
      customerCompany: "บริษัท เอ จำกัด",
      items: [
        { id: "i1", productId: "p1", name: "เครื่องชั่ง AND GR-200", description: "ความละเอียด 0.001 g\nพร้อมฝาครอบ", qty: 2, unit: "เครื่อง", unitPrice: 1500 },
        { id: "i2", name: "ติดตั้ง", qty: 1, unit: "งาน", unitPrice: 200 },
      ],
    },
  };
  beforeEach(() => {
    override = (path, init) => {
      if (path === "/api/quotations") return json([{ id: "q1", docNo: "QT-2611-001", createdAt: "2026-11-05T03:00:00.000Z", customer: "บริษัท เอ จำกัด", total: 3424 }]);
      if (path === "/api/quotations/q1") return json(QUOTATION);
      if (path === "/api/accounting/sales-orders" && init?.method === "POST") return json({ ...ORDER, id: "so9" }, 201);
      return undefined;
    };
  });

  async function fromQuotation() {
    render(<NewSalesOrderPage />);
    // The picker waits for the catalog: a product's line is goods only when the product is known.
    await waitFor(() => expect(document.getElementById("order-quotation")).toBeEnabled());
    await waitFor(() => expect(calls("/api/quotations")).toHaveLength(1));
    choose("order-quotation", "QT-2611-001 · บริษัท เอ จำกัด");
    await screen.findByText(/เติมจากใบเสนอราคาแล้ว/);
  }

  it("fills the customer and the lines in from the quotation — a catalog product as a machine, the rest as a service", async () => {
    await fromQuotation();
    expect(screen.getByLabelText(/ชื่อลูกค้าที่พิมพ์ในเอกสาร/)).toHaveValue("บริษัท เอ จำกัด");
    expect(screen.getByLabelText("ชื่อรายการที่ 1")).toHaveValue("เครื่องชั่ง AND GR-200");
    expect(screen.getByLabelText("ชื่อรายการที่ 2")).toHaveValue("ติดตั้ง");
    expect(screen.getAllByRole("checkbox", { name: /ลงทะเบียนเป็นเครื่องของลูกค้า/ })).toHaveLength(1);
    expect(screen.getByRole("checkbox", { name: /ลงทะเบียนเป็นเครื่องของลูกค้า/ })).toBeChecked();
    expect(screen.getByLabelText("หมายเหตุ (พิมพ์ในเอกสาร)")).toHaveValue("อ้างอิงใบเสนอราคา QT-2611-001");
    expect(within(screen.getByTestId("invoice-totals")).getByText("3,424.00")).toBeInTheDocument();
    expect(screen.getByTestId("order-banner")).toHaveTextContent("ยังไม่นับเป็นยอดขาย");
  });

  it("each quotation item's รายละเอียด / สเปค fills the line's รายละเอียด (v62) — and is sent with the PO; an item with none leaves it empty", async () => {
    await fromQuotation();
    expect(screen.getByLabelText("รายละเอียดรายการ 1")).toHaveValue("ความละเอียด 0.001 g\nพร้อมฝาครอบ");
    expect(screen.getByLabelText("รายละเอียดรายการ 2")).toHaveValue("");
    fireEvent.change(screen.getByLabelText(/เลขที่ PO ลูกค้า/), { target: { value: "PO-6611" } });
    fireEvent.change(screen.getByLabelText(/เก็บ PO ตัวจริงไว้ที่/), { target: { value: "อีเมลลูกค้า 18 พ.ย." } });
    fireEvent.click(screen.getByRole("button", { name: "บันทึก PO ลูกค้า" }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/accounting/sales-orders/so9"));
    const sent = bodyOf("/api/accounting/sales-orders", "POST");
    expect(sent.lines.map((l: { description: string }) => l.description)).toEqual(["ความละเอียด 0.001 g\nพร้อมฝาครอบ", ""]);
  });

  it("has no withholding field on its lines and sends no whtPercent — a line's own rate is for a billing note of typed items", async () => {
    await fromQuotation();
    expect(screen.queryByLabelText("หัก ณ ที่จ่าย")).not.toBeInTheDocument();
    expect(screen.queryByText("ยอดชำระ (หลังหัก ณ ที่จ่าย)")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/เลขที่ PO ลูกค้า/), { target: { value: "PO-6611" } });
    fireEvent.change(screen.getByLabelText(/เก็บ PO ตัวจริงไว้ที่/), { target: { value: "อีเมลลูกค้า 18 พ.ย." } });
    fireEvent.click(screen.getByRole("button", { name: "บันทึก PO ลูกค้า" }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/accounting/sales-orders/so9"));
    for (const line of bodyOf("/api/accounting/sales-orders", "POST").lines) expect(line).not.toHaveProperty("whtPercent");
  });

  // v67: a PO is saved with or without the customer's tax id (it is never printed) — the form just carries the tick,
  // because a deposit's receipt is printed and needs one or the other.
  describe("the customer's tax id — or the tick", () => {
    const PO_TICK = "ลูกค้าไม่มีเลขผู้เสียภาษี";
    const PO_YELLOW = 'ยังไม่มีเลขผู้เสียภาษีของลูกค้า — บันทึก PO ได้ แต่รับมัดจำไม่ได้จนกว่าจะใส่เลข หรือติ๊ก "ลูกค้าไม่มีเลขผู้เสียภาษี"';
    const taxBox = () => screen.getByLabelText("เลขประจำตัวผู้เสียภาษี") as HTMLInputElement;
    async function fillAndSave() {
      fireEvent.change(screen.getByLabelText(/เลขที่ PO ลูกค้า/), { target: { value: "PO-6611" } });
      fireEvent.change(screen.getByLabelText(/เก็บ PO ตัวจริงไว้ที่/), { target: { value: "อีเมลลูกค้า 18 พ.ย." } });
      fireEvent.click(screen.getByRole("button", { name: "บันทึก PO ลูกค้า" }));
      await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/accounting/sales-orders/so9"));
    }

    it("a quotation's company brings its tax id in — no yellow line; with the number cleared the line shows, and the PO still saves (never blocked)", async () => {
      await fromQuotation();
      expect(taxBox().value).toBe("0107537000114");
      expect(screen.queryByText(PO_YELLOW)).toBeNull();
      fireEvent.change(taxBox(), { target: { value: "" } });
      expect(screen.getByText(PO_YELLOW)).toBeInTheDocument();
      await fillAndSave();
      expect(screen.queryByText(/ยังบันทึกไม่ได้/)).toBeNull();
      expect(calls("/api/accounting/sales-orders", "POST")).toHaveLength(1);
      const sent = bodyOf("/api/accounting/sales-orders", "POST");
      expect([sent.buyerTaxId, sent.buyerNoTaxId]).toEqual(["", false]);
    });

    it("with the tick the PO is sent with buyerNoTaxId: true and an empty tax id", async () => {
      await fromQuotation();
      fireEvent.click(screen.getByRole("checkbox", { name: PO_TICK }));
      expect(taxBox().value).toBe("");
      expect(taxBox()).toBeDisabled();
      await fillAndSave();
      const sent = bodyOf("/api/accounting/sales-orders", "POST");
      expect([sent.buyerTaxId, sent.buyerNoTaxId]).toEqual(["", true]);
    });

    it("with a number the PO is sent with it and buyerNoTaxId: false", async () => {
      await fromQuotation();
      await fillAndSave();
      const sent = bodyOf("/api/accounting/sales-orders", "POST");
      expect([sent.buyerTaxId, sent.buyerNoTaxId]).toEqual(["0107537000114", false]);
    });
  });

  it("asks for the customer's PO number before sending anything, then records it and opens it", async () => {
    await fromQuotation();
    fireEvent.click(screen.getByRole("button", { name: "บันทึก PO ลูกค้า" }));
    expect(await screen.findByText("ยังบันทึกไม่ได้: กรุณากรอกเลขที่ PO ของลูกค้า")).toBeInTheDocument();
    expect(calls("/api/accounting/sales-orders", "POST")).toHaveLength(0);

    fireEvent.change(screen.getByLabelText(/เลขที่ PO ลูกค้า/), { target: { value: "PO-6611" } });
    fireEvent.change(screen.getByLabelText(/เก็บ PO ตัวจริงไว้ที่/), { target: { value: "อีเมลลูกค้า 18 พ.ย." } });
    fireEvent.click(screen.getByRole("button", { name: "บันทึก PO ลูกค้า" }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/accounting/sales-orders/so9"));
    const sent = bodyOf("/api/accounting/sales-orders", "POST");
    expect(sent).toMatchObject({ customerPoNo: "PO-6611", storageNote: "อีเมลลูกค้า 18 พ.ย.", isTaxInvoice: false, salesOrderId: "", companyId: "co1" });
    expect(sent.lines[0]).toMatchObject({ productId: "p1", isMachine: true, qty: 2, unitPriceSatang: 150000 });
    expect(sent.lines[1]).toMatchObject({ lineType: "service", isMachine: false });
  });
});

describe("orderSeedFromQuotation — the quotation item's description (v62)", () => {
  const seedOf = (items: Record<string, unknown>[]) =>
    orderSeedFromQuotation({ id: "q1", docNo: "QT-2611-001", data: { items: items as never } }, [], []);

  it("a PO line takes the description of the quotation item at the same place — as text, trimmed at its ends, line breaks kept", () => {
    const seed = seedOf([
      { id: "i1", name: "เครื่องชั่ง", qty: 1, unit: "เครื่อง", unitPrice: 1000, description: "  ความละเอียด 0.001 g\nพร้อมฝาครอบ  " },
      { id: "i2", name: "ติดตั้ง", qty: 1, unit: "งาน", unitPrice: 200, description: "รวมค่าเดินทาง" },
    ]);
    expect(seed.lines.map((l) => [l.name, l.description])).toEqual([["เครื่องชั่ง", "ความละเอียด 0.001 g\nพร้อมฝาครอบ"], ["ติดตั้ง", "รวมค่าเดินทาง"]]);
  });

  it("an item with none, or one that is not text (an old quotation), gives ''", () => {
    const seed = seedOf([
      { id: "i1", name: "ก", qty: 1, unit: "ชิ้น", unitPrice: 10 },
      { id: "i2", name: "ข", qty: 1, unit: "ชิ้น", unitPrice: 10, description: null },
      { id: "i3", name: "ค", qty: 1, unit: "ชิ้น", unitPrice: 10, description: 42 },
      { id: "i4", name: "ง", qty: 1, unit: "ชิ้น", unitPrice: 10, description: "   " },
    ]);
    expect(seed.lines.map((l) => l.description)).toEqual(["", "", "", ""]);
  });

  it("is cut to 1000 characters — what a line's column holds", () => {
    const seed = seedOf([{ id: "i1", name: "ก", qty: 1, unit: "ชิ้น", unitPrice: 10, description: "ก".repeat(1500) }]);
    expect(seed.lines[0].description).toBe("ก".repeat(1000));
  });
});

describe("one customer PO", () => {
  beforeEach(() => {
    params = { id: "so1" };
  });
  async function loaded() {
    render(<SalesOrderPage />);
    await screen.findByTestId("order-lines");
  }

  it("shows each line as ordered, delivered and left, what is still to deliver, and its invoices", async () => {
    await loaded();
    const pump = within(screen.getByTestId("order-lines")).getByText("ปั๊มน้ำ").closest("tr")!;
    expect(within(pump).getByText("3 ชิ้น")).toBeInTheDocument();
    expect(within(pump).getByText("1")).toBeInTheDocument();
    expect(within(pump).getByText("2")).toBeInTheDocument();
    expect(screen.getByTestId("order-backlog")).toHaveTextContent("2,070.00");
    expect(screen.getAllByText("ส่งบางส่วน").length).toBeGreaterThan(0);
    expect(within(screen.getByTestId("order-deliveries")).getByRole("link", { name: "INV2026110001" })).toHaveAttribute("href", "/accounting/invoices/inv1");
    expect(screen.getByRole("link", { name: "ส่งของ / ออกใบแจ้งหนี้ ▸" })).toHaveAttribute("href", "/accounting/invoices/new?fromOrder=so1");
    expect(screen.getByRole("link", { name: /ออกใบแจ้งหนี้จากที่อื่นแล้ว/ })).toHaveAttribute("href", "/accounting/invoices/record-external?fromOrder=so1");
    // Its lines are pointed at by an invoice: no editing them any more.
    expect(screen.queryByRole("button", { name: "แก้ไข PO" })).not.toBeInTheDocument();
  });

  it("cancels what is left — only with a reason", async () => {
    override = (path, init) => (path === "/api/accounting/sales-orders/so1/cancel" && init?.method === "POST" ? json({ ...ORDER, status: "void" }) : undefined);
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: "ยกเลิกส่วนที่เหลือ" }));
    const dialog = screen.getByRole("dialog", { name: "ยกเลิกส่วนที่ยังไม่ได้ส่ง?" });
    expect(within(dialog).getByText(/2,070.00 บาท \(ก่อน VAT\) จะออกจากยอดรอส่งของ/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "ยืนยันยกเลิก" }));
    expect(within(dialog).getByRole("alert")).toHaveTextContent("กรุณาบอกเหตุผลที่ยกเลิก");
    expect(calls("/api/accounting/sales-orders/so1/cancel", "POST")).toHaveLength(0);

    fireEvent.change(within(dialog).getByLabelText(/เหตุผล/), { target: { value: "ลูกค้าไม่เอาส่วนที่เหลือ" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "ยืนยันยกเลิก" }));
    await waitFor(() => expect(calls("/api/accounting/sales-orders/so1")).toHaveLength(2)); // reloaded
    expect(bodyOf("/api/accounting/sales-orders/so1/cancel", "POST")).toEqual({ reason: "ลูกค้าไม่เอาส่วนที่เหลือ" });
  });

  it("moves the delivery date and the notes", async () => {
    override = (path, init) => (path === "/api/accounting/sales-orders/so1" && init?.method === "PATCH" ? json(ORDER) : undefined);
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: "แก้กำหนดส่ง / หมายเหตุ" }));
    const dialog = screen.getByRole("dialog", { name: "แก้กำหนดส่ง / หมายเหตุ" });
    fireEvent.change(within(dialog).getByLabelText("เก็บ PO ตัวจริงไว้ที่"), { target: { value: "แฟ้ม PO 2569" } });
    fireEvent.change(within(dialog).getByLabelText("หมายเหตุ"), { target: { value: "ลูกค้าขอเลื่อน" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "บันทึก" }));
    await waitFor(() => expect(calls("/api/accounting/sales-orders/so1", "PATCH")).toHaveLength(1));
    expect(bodyOf("/api/accounting/sales-orders/so1", "PATCH")).toEqual({ expectedDeliveryDate: "2026-11-30", storageNote: "แฟ้ม PO 2569", note: "ลูกค้าขอเลื่อน" });
  });

  it("says why it cannot be deleted while an invoice delivers from it", async () => {
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: "ลบ PO" }));
    expect(await screen.findByText(`PO PO-6611: ${BLOCKED}`)).toBeInTheDocument();
  });

  it("before anything is delivered: edits its lines, saving over the PO it opened", async () => {
    override = (path, init) => {
      if (path === "/api/accounting/sales-orders/so1" && !init?.method) return json(UNTOUCHED);
      if (path === "/api/accounting/sales-orders/so1" && init?.method === "PUT") return json(UNTOUCHED.order);
      return undefined;
    };
    await loaded();
    expect(screen.getByRole("button", { name: "ยกเลิก PO" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "แก้ไข PO" }));
    fireEvent.change(await screen.findByLabelText("ชื่อรายการที่ 1"), { target: { value: "ปั๊มน้ำ 2 นิ้ว" } });
    fireEvent.click(screen.getByRole("button", { name: "บันทึก PO ลูกค้า" }));
    await waitFor(() => expect(calls("/api/accounting/sales-orders/so1", "PUT")).toHaveLength(1));
    const sent = bodyOf("/api/accounting/sales-orders/so1", "PUT");
    expect(sent).toMatchObject({ expectedUpdatedAt: "t1", customerPoNo: "PO-6611", expectedDeliveryDate: "2026-11-30", storageNote: "อีเมลลูกค้า 10 พ.ย." });
    expect(sent.lines[0].name).toBe("ปั๊มน้ำ 2 นิ้ว");
  });

  it("editing a PO that carries the tick opens it ticked (box empty and shut) — and saves it with the tick still on", async () => {
    const ticked = { ...UNTOUCHED, order: { ...UNTOUCHED.order, buyerTaxId: "", buyerNoTaxId: true } };
    override = (path, init) => {
      if (path === "/api/accounting/sales-orders/so1" && !init?.method) return json(ticked);
      if (path === "/api/accounting/sales-orders/so1" && init?.method === "PUT") return json(ticked.order);
      return undefined;
    };
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: "แก้ไข PO" }));
    expect(await screen.findByRole("checkbox", { name: "ลูกค้าไม่มีเลขผู้เสียภาษี" })).toBeChecked();
    expect(screen.getByLabelText("เลขประจำตัวผู้เสียภาษี")).toBeDisabled();
    expect(screen.queryByText(/ยังไม่มีเลขผู้เสียภาษีของลูกค้า/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "บันทึก PO ลูกค้า" }));
    await waitFor(() => expect(calls("/api/accounting/sales-orders/so1", "PUT")).toHaveLength(1));
    const sent = bodyOf("/api/accounting/sales-orders/so1", "PUT");
    expect([sent.buyerTaxId, sent.buyerNoTaxId]).toEqual(["", true]);
  });

  it("delivered in full: nothing left to cancel or to deliver", async () => {
    override = (path, init) =>
      path === "/api/accounting/sales-orders/so1" && !init?.method
        ? json({ ...DETAIL, order: { ...ORDER, lines: ORDER.lines.map((l) => ({ ...l, deliveredQty: l.qty })) }, orderStatus: "complete", backlogSatang: 0 })
        : undefined;
    await loaded();
    expect(screen.queryByRole("button", { name: /ยกเลิก/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "ส่งของ / ออกใบแจ้งหนี้ ▸" })).not.toBeInTheDocument();
  });

  it("says it could not load, instead of breaking, on an answer that is not a PO", async () => {
    override = (path) => (path === "/api/accounting/sales-orders/so1" ? json({ order: { id: "so1" } }) : undefined);
    render(<SalesOrderPage />);
    expect(await screen.findByText("โหลด PO ลูกค้าไม่สำเร็จ")).toBeInTheDocument();
  });
});

describe("whose commission a customer PO is (ค่าคอมของ)", () => {
  beforeEach(() => {
    params = { id: "so1" };
  });
  const row = () => screen.getByTestId("order-commission");
  const PUT_PATH = "/api/accounting/sales-orders/so1/commission";
  const withChoice = (commissionOf: "ford" | "tor" | null, emailSent: boolean | null = null) => {
    override = (path, init) => {
      if (path === PUT_PATH && init?.method === "PUT") {
        const to = JSON.parse(String(init.body)).commissionOf;
        return json({ order: { ...ORDER, commissionOf: to }, emailSent });
      }
      if (path === "/api/accounting/sales-orders/so1" && (init?.method ?? "GET") === "GET") return json({ ...DETAIL, order: { ...ORDER, commissionOf } });
      return undefined;
    };
  };
  async function loaded() {
    render(<SalesOrderPage />);
    await screen.findByTestId("order-lines");
  }

  it("not chosen yet: says so; the first choice is saved (no email for it) and the PO reloaded", async () => {
    withChoice(null);
    await loaded();
    expect(row()).toHaveTextContent("ยังไม่เลือก");
    fireEvent.click(within(row()).getByRole("button", { name: "เลือก" }));
    const dialog = screen.getByRole("dialog", { name: "ค่าคอมของ PO นี้" });
    // Nothing to save until a choice is made.
    expect(within(dialog).getByRole("button", { name: "บันทึก" })).toBeDisabled();
    choose("commission-kind", "ลูกค้าฟอร์ด");
    fireEvent.click(within(dialog).getByRole("button", { name: "บันทึก" }));
    await waitFor(() => expect(calls(PUT_PATH, "PUT")).toHaveLength(1));
    expect(bodyOf(PUT_PATH, "PUT")).toEqual({ commissionOf: "ford" });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "ค่าคอมของ PO นี้" })).not.toBeInTheDocument());
    // Reloaded — the notice shows again once the PO is back on screen.
    await waitFor(() => expect(calls("/api/accounting/sales-orders/so1").length).toBeGreaterThanOrEqual(2));
    expect(await screen.findByTestId("commission-notice")).toHaveTextContent("บันทึกค่าคอมของ PO แล้ว");
  });

  it("chosen: shows whose, and a switch to the other person says the owner will be emailed — then that it was", async () => {
    withChoice("ford", true);
    await loaded();
    expect(row()).toHaveTextContent("ลูกค้าฟอร์ด");
    fireEvent.click(within(row()).getByRole("button", { name: "เปลี่ยน" }));
    const dialog = screen.getByRole("dialog", { name: "ค่าคอมของ PO นี้" });
    // The same person again is nothing to save.
    expect(within(dialog).getByRole("button", { name: "บันทึก" })).toBeDisabled();
    choose("commission-kind", "ลูกค้าพี่ต่อ");
    expect(within(dialog).getByText(/ระบบจะส่งอีเมลแจ้งเจ้าของ/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "บันทึก" }));
    await waitFor(() => expect(bodyOf(PUT_PATH, "PUT")).toEqual({ commissionOf: "tor" }));
    expect(await screen.findByTestId("commission-notice")).toHaveTextContent("ส่งอีเมลแจ้งเจ้าของแล้ว");
  });

  it("says when the email could not go — the change is kept", async () => {
    withChoice("ford", false);
    await loaded();
    fireEvent.click(within(row()).getByRole("button", { name: "เปลี่ยน" }));
    choose("commission-kind", "ลูกค้าพี่ต่อ");
    fireEvent.click(within(screen.getByRole("dialog", { name: "ค่าคอมของ PO นี้" })).getByRole("button", { name: "บันทึก" }));
    expect(await screen.findByTestId("commission-notice")).toHaveTextContent("ส่งอีเมลแจ้งไม่สำเร็จ");
  });

  it("keeps the window open with the server's reason when it is refused", async () => {
    override = (path, init) =>
      path === PUT_PATH && init?.method === "PUT" ? json({ error: "จ่ายค่าคอมของ PO นี้แล้ว — ยกเลิกการบันทึกจ่ายก่อน" }, 409) : undefined;
    await loaded();
    fireEvent.click(within(row()).getByRole("button", { name: "เลือก" }));
    const dialog = screen.getByRole("dialog", { name: "ค่าคอมของ PO นี้" });
    choose("commission-kind", "ลูกค้าพี่ต่อ");
    fireEvent.click(within(dialog).getByRole("button", { name: "บันทึก" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("จ่ายค่าคอมของ PO นี้แล้ว — ยกเลิกการบันทึกจ่ายก่อน");
  });
});

// v67 (the owner, 2026-12-15): a delivery invoice COPIES the customer from its PO — the 'no tax id' tick too.
describe("deliveryOrderOf — the 'no tax id' tick (v67) goes with the customer to the delivery invoice", () => {
  it("carries the PO's tick — and an older answer (no such field) is off", () => {
    expect(deliveryOrderOf({ ...DETAIL, order: { ...ORDER, buyerTaxId: "", buyerNoTaxId: true } } as unknown as OrderDetailView)).toMatchObject({ buyerTaxId: "", buyerNoTaxId: true });
    expect(deliveryOrderOf({ ...DETAIL, order: { ...ORDER, buyerNoTaxId: false } } as unknown as OrderDetailView).buyerNoTaxId).toBe(false);
    expect(deliveryOrderOf(DETAIL as unknown as OrderDetailView).buyerNoTaxId).toBe(false);
  });
});

describe("a delivery from a customer PO", () => {
  beforeEach(() => {
    search = new URLSearchParams("fromOrder=so1");
  });
  async function loaded() {
    render(<NewInvoicePage />);
    await screen.findByTestId("delivery-banner");
  }
  const qty = (i: number) => screen.getAllByLabelText("จำนวนที่ส่งรอบนี้")[i];
  const lineDiscount = (i: number) => screen.getAllByLabelText("ส่วนลด (บาท)")[i];

  it("opens with what is left of each line, its discount, and what is left of the bill's", async () => {
    await loaded();
    expect(screen.getByTestId("delivery-banner")).toHaveTextContent("PO-6611");
    expect(screen.getByLabelText("ชื่อรายการที่ 1")).toHaveValue("ปั๊มน้ำ");
    expect(qty(0)).toHaveValue("2");
    expect(qty(1)).toHaveValue("1");
    expect(screen.getAllByTestId("delivery-hint")[0]).toHaveTextContent("PO สั่ง 3 · ส่งแล้ว 1 · เหลือ 2");
    // The rest of the line's 300.00 (100.00 went with the first delivery), the rest of the bill's 320.00.
    expect(lineDiscount(0)).toHaveValue("200.00");
    expect(screen.getByLabelText("ส่วนลดท้ายบิล (บาท)")).toHaveValue("230.00");
    expect(screen.getByLabelText(/เลขที่ PO ลูกค้า/)).toHaveValue("PO-6611");
  });

  it("follows the quantity sent with both discounts", async () => {
    await loaded();
    fireEvent.change(qty(0), { target: { value: "1" } });
    expect(lineDiscount(0)).toHaveValue("100.00");
    // 900 + 500 of 3,200 → 320 × 14/32 = 140.00
    expect(screen.getByLabelText("ส่วนลดท้ายบิล (บาท)")).toHaveValue("140.00");
    expect(within(screen.getByTestId("invoice-totals")).getByText("1,348.20")).toBeInTheDocument();
  });

  it("keeps a discount typed by hand", async () => {
    await loaded();
    fireEvent.change(lineDiscount(0), { target: { value: "50" } });
    fireEvent.change(qty(0), { target: { value: "1" } });
    expect(lineDiscount(0)).toHaveValue("50");
  });

  it("sends nothing beyond what is left of a line", async () => {
    await loaded();
    fireEvent.change(qty(0), { target: { value: "3" } });
    fireEvent.click(screen.getByRole("button", { name: "บันทึกร่าง" }));
    expect(await screen.findByText("ยังบันทึกไม่ได้: เกินจำนวนที่เหลือใน PO (เหลือ 2 ชิ้น)")).toBeInTheDocument();
    expect(calls("/api/accounting/documents", "POST")).toHaveLength(0);
  });

  it("each line opens with its PO line's description (v62) and the draft sends it — a line with none sends ''", async () => {
    override = (path, init) => {
      if (path === "/api/accounting/sales-orders/so1") return json({ ...DETAIL, order: { ...ORDER, lines: [{ ...ORDER.lines[0], description: "ปั๊มสแตนเลส\nรุ่น 2 นิ้ว" }, ORDER.lines[1]] } });
      if (path === "/api/accounting/documents" && init?.method === "POST") return json({ ...ORDER, id: "inv-new", docType: "INV", status: "draft" }, 201);
      return undefined;
    };
    await loaded();
    expect(screen.getByLabelText("รายละเอียดรายการ 1")).toHaveValue("ปั๊มสแตนเลส\nรุ่น 2 นิ้ว");
    expect(screen.getByLabelText("รายละเอียดรายการ 2")).toHaveValue("");
    fireEvent.click(screen.getByRole("button", { name: "บันทึกร่าง" }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/accounting/invoices/inv-new"));
    expect(bodyOf("/api/accounting/documents", "POST").lines.map((l: { description: string }) => l.description)).toEqual(["ปั๊มสแตนเลส\nรุ่น 2 นิ้ว", ""]);
  });

  it("saves the draft pointing at the PO and each of its lines", async () => {
    override = (path, init) => (path === "/api/accounting/documents" && init?.method === "POST" ? json({ ...ORDER, id: "inv-new", docType: "INV", status: "draft" }, 201) : undefined);
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: "บันทึกร่าง" }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/accounting/invoices/inv-new"));
    const sent = bodyOf("/api/accounting/documents", "POST");
    expect(sent).toMatchObject({ salesOrderId: "so1", customerPoNo: "PO-6611", discountSatang: 23000 });
    expect(sent.lines.map((l: { sourceLineId: string; qty: number; discountSatang: number }) => [l.sourceLineId, l.qty, l.discountSatang])).toEqual([["a", 2, 20000], ["b", 1, 0]]);
  });

  it("will not open from a cancelled PO, nor one delivered in full — here or as an outside invoice", async () => {
    override = (path) => (path === "/api/accounting/sales-orders/so1" ? json({ ...DETAIL, order: { ...ORDER, status: "void" }, orderStatus: "cancelled" }) : undefined);
    const { unmount } = render(<NewInvoicePage />);
    expect(await screen.findByText("PO ลูกค้านี้ถูกยกเลิกแล้ว — ส่งของจาก PO นี้ไม่ได้")).toBeInTheDocument();
    unmount();
    override = (path) => (path === "/api/accounting/sales-orders/so1" ? json({ ...DETAIL, orderStatus: "complete", backlogSatang: 0 }) : undefined);
    render(<RecordExternalInvoicePage />);
    expect(await screen.findByText("PO ลูกค้านี้ส่งของครบแล้ว")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "กลับไปที่ PO PO-6611" })).toHaveAttribute("href", "/accounting/sales-orders/so1");
  });

  it("still opens while a line is left to send — even one with nothing to charge", async () => {
    override = (path) => (path === "/api/accounting/sales-orders/so1" ? json({ ...DETAIL, backlogSatang: 0 }) : undefined);
    render(<NewInvoicePage />);
    expect(await screen.findByTestId("delivery-banner")).toBeInTheDocument();
  });

  it("records an outside invoice against the PO, opening with what is left", async () => {
    render(<RecordExternalInvoicePage />);
    expect(await screen.findByTestId("delivery-banner")).toHaveTextContent("PO-6611");
    expect(screen.getAllByLabelText("จำนวนที่ส่งรอบนี้")[0]).toHaveValue("2");
    expect(screen.getByLabelText(/เลขที่ตามเอกสารจริง/)).toBeInTheDocument();
  });
});

// ── Step 6: deposits and the payment plan ────────────────────────────────────

/** 500.00 deposited (467.29 before VAT), nothing deducted yet; a plan of 30% deposit and the rest on the invoices. */
const DEPOSITED = {
  ...DETAIL,
  deposits: { receivedSatang: 50000, receivedExVatSatang: 46729, deductedSatang: 0, leftSatang: 46729 },
  plan: [
    { id: "i1", label: "มัดจำ 30%", stage: "deposit", amountSatang: 92448, dueDate: "2026-11-15", receivedSatang: 50000, status: "partial", late: true },
    { id: "i2", label: "ส่วนที่เหลือ 70%", stage: "invoice", amountSatang: 215712, dueDate: "", receivedSatang: 0, status: "open", late: false },
  ],
};
const DEPOSIT_ROW = {
  id: "p1", receiptId: "re1", receiptNo: "RE2026110006", receiptStatus: "issued", paidDate: "2026-11-12", method: "transfer", bankLabel: "",
  amountSatang: 50000, whtPercent: 0, whtSatang: 0, feeSatang: 0, netSatang: 50000, cert50Received: false, cert50Note: "", externalReceiptNo: "", note: "",
  voidedAt: null, voidReason: null,
};
const DEPOSIT_CONTEXT = {
  payments: [DEPOSIT_ROW], outstandingSatang: 200000, serviceBaseSatang: 0, defaultWhtPercent: 0, receiptIsTaxInvoice: true,
  receivedSatang: 50000, receivedExVatSatang: 46729, deductedSatang: 0, leftSatang: 46729,
};

describe("deposits on a customer PO", () => {
  beforeEach(() => {
    params = { id: "so1" };
    override = (path, init) => {
      if (path === "/api/accounting/sales-orders/so1" && !init?.method) return json(DEPOSITED);
      if (path === "/api/accounting/sales-orders/so1/deposits" && !init?.method) return json(DEPOSIT_CONTEXT);
      if (path === "/api/accounting/sales-orders/so1/deposits" && init?.method === "POST") {
        return json({ payment: { id: "p2" }, receipt: { id: "re7", docNo: "RE2026110007", title: "ใบเสร็จรับเงิน/ใบกำกับภาษี" }, paidSatang: 100000 }, 201);
      }
      if (path === "/api/accounting/documents/next-number") return json({ docNo: "RE2026110007" });
      if (path === "/api/accounting/sales-orders/so1/plan" && init?.method === "PUT") return json({ plan: [] });
      return undefined;
    };
  });
  async function loaded() {
    render(<SalesOrderPage />);
    await screen.findByTestId("order-lines");
    await screen.findByTestId("deposit-summary");
  }

  it("shows what was deposited, deducted and is left, and the deposits with their receipts", async () => {
    await loaded();
    const summary = within(screen.getByTestId("deposit-summary"));
    expect(summary.getByText("500.00")).toBeInTheDocument();
    expect(summary.getByText("467.29")).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: "ใบเสร็จ RE2026110006" })).toHaveAttribute("href", "/accounting/receipts/re1");
  });

  it("takes a deposit: always our receipt/tax invoice, no outside one — posted to the PO, its receipt then linked", async () => {
    await loaded();
    fireEvent.click(await screen.findByRole("button", { name: "รับเงินมัดจำ" }));
    const dialog = screen.getByRole("dialog", { name: "รับเงินมัดจำ" });
    expect(within(dialog).getByText(/รับมัดจำได้ไม่เกิน/)).toHaveTextContent("2,000.00");
    expect(within(dialog).queryByText(/ออกใบเสร็จจากที่อื่นแล้ว/)).not.toBeInTheDocument();
    expect(within(dialog).getByText(/ออกใบเสร็จรับเงิน\/ใบกำกับภาษีจากระบบ/)).toBeInTheDocument();
    expect(within(dialog).getByLabelText("ยอดที่ลูกค้าชำระ (บาท)")).toHaveValue("");
    fireEvent.change(within(dialog).getByLabelText("ยอดที่ลูกค้าชำระ (บาท)"), { target: { value: "2500" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "บันทึกรับมัดจำ" }));
    expect(await within(dialog).findByText("มัดจำเกินมูลค่าที่ยังไม่ได้ส่ง (รวมมัดจำที่ยังไม่ได้หัก)")).toBeInTheDocument();
    expect(calls("/api/accounting/sales-orders/so1/deposits", "POST")).toHaveLength(0);

    fireEvent.change(within(dialog).getByLabelText("ยอดที่ลูกค้าชำระ (บาท)"), { target: { value: "500" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "บันทึกรับมัดจำ" }));
    expect(await screen.findByRole("link", { name: "ใบเสร็จรับเงิน/ใบกำกับภาษี RE2026110007" })).toHaveAttribute("href", "/accounting/receipts/re7");
    expect(bodyOf("/api/accounting/sales-orders/so1/deposits", "POST")).toMatchObject({ amountSatang: 50000, externalReceiptNo: "" });
  });

  // v67: a deposit's receipt is a printed tax invoice, so a PO with neither the customer's tax id nor the tick takes no deposit.
  // The screen says so beside the button; the button still works, so the server's refusal is shown like any other.
  describe("a PO with neither a tax id nor the tick (v67)", () => {
    const MESSAGE = 'PO ลูกค้านี้ยังไม่มีเลขผู้เสียภาษีของลูกค้า — แก้ที่ PO ก่อน: ใส่เลข หรือติ๊ก "ลูกค้าไม่มีเลขผู้เสียภาษี"';
    // Nothing delivered from it unless a test says so (DEPOSITED carries one invoice) — the rule asks only while the PO can be edited.
    const poWith = (patch: Record<string, unknown>, detailPatch: Record<string, unknown> = {}) => {
      const base = override!;
      override = (path, init) =>
        path === "/api/accounting/sales-orders/so1" && !init?.method ? json({ ...DEPOSITED, deliveries: [], ...detailPatch, order: { ...ORDER, ...patch } }) : base(path, init);
    };

    it("shows an amber warning with the message above the deposit button — the button stays usable", async () => {
      poWith({ buyerTaxId: "", buyerNoTaxId: false });
      await loaded();
      const warning = screen.getByTestId("deposit-no-tax-id-warning");
      expect(warning).toHaveTextContent(MESSAGE);
      expect(warning.className).toContain("bg-amber-50");
      expect(warning.className).toContain("text-amber-900");
      const button = screen.getByRole("button", { name: "รับเงินมัดจำ" });
      expect(button).toBeEnabled();
      // Beside the button, in the same box, above it.
      expect(warning.parentElement).toBe(button.parentElement);
      expect(warning.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it("a box of spaces is no number — the warning shows; an older PO with no tick at all counts as unticked", async () => {
      poWith({ buyerTaxId: "   ", buyerNoTaxId: undefined });
      await loaded();
      expect(screen.getByTestId("deposit-no-tax-id-warning")).toHaveTextContent(MESSAGE);
    });

    it("no warning with a tax id, nor with the tick instead", async () => {
      poWith({ buyerTaxId: "0107537000114", buyerNoTaxId: false });
      await loaded();
      expect(screen.queryByTestId("deposit-no-tax-id-warning")).toBeNull();
      expect(screen.getByRole("button", { name: "รับเงินมัดจำ" })).toBeEnabled();
      cleanup();
      poWith({ buyerTaxId: "", buyerNoTaxId: true });
      await loaded();
      expect(screen.queryByTestId("deposit-no-tax-id-warning")).toBeNull();
      expect(screen.getByRole("button", { name: "รับเงินมัดจำ" })).toBeEnabled();
    });

    it("no warning once an invoice delivers from the PO — issued or a draft: the PO cannot be edited any more, and the deposit is not refused for this", async () => {
      for (const deliveries of [DETAIL.deliveries, [{ ...DETAIL.deliveries[0], status: "draft", docNo: null }]]) {
        poWith({ buyerTaxId: "", buyerNoTaxId: false }, { deliveries });
        await loaded();
        expect(screen.queryByRole("button", { name: "แก้ไข PO" })).toBeNull();
        expect(screen.queryByTestId("deposit-no-tax-id-warning")).toBeNull();
        expect(screen.getByRole("button", { name: "รับเงินมัดจำ" })).toBeEnabled();
        cleanup();
      }
    });

    it("…and the deposit then goes through — the server takes it, the receipt is linked", async () => {
      poWith({ buyerTaxId: "", buyerNoTaxId: false }, { deliveries: DETAIL.deliveries });
      await loaded();
      fireEvent.click(screen.getByRole("button", { name: "รับเงินมัดจำ" }));
      const dialog = screen.getByRole("dialog", { name: "รับเงินมัดจำ" });
      fireEvent.change(within(dialog).getByLabelText("ยอดที่ลูกค้าชำระ (บาท)"), { target: { value: "500" } });
      fireEvent.click(within(dialog).getByRole("button", { name: "บันทึกรับมัดจำ" }));
      expect(await screen.findByRole("link", { name: "ใบเสร็จรับเงิน/ใบกำกับภาษี RE2026110007" })).toHaveAttribute("href", "/accounting/receipts/re7");
    });

    it("no warning where no deposit can be taken — a cancelled PO, or one delivered in full", async () => {
      poWith({ buyerTaxId: "", buyerNoTaxId: false, status: "void" });
      await loaded();
      expect(screen.queryByTestId("deposit-no-tax-id-warning")).toBeNull();
      cleanup();
      poWith({ buyerTaxId: "", buyerNoTaxId: false }, { orderStatus: "complete" });
      await loaded();
      expect(screen.queryByTestId("deposit-no-tax-id-warning")).toBeNull();
    });

    it("the button still opens the dialog, and the server's 400 is shown in it — nothing is recorded", async () => {
      poWith({ buyerTaxId: "", buyerNoTaxId: false });
      const base = override!;
      override = (path, init) =>
        path === "/api/accounting/sales-orders/so1/deposits" && init?.method === "POST" ? json({ error: MESSAGE }, 400) : base(path, init);
      await loaded();
      fireEvent.click(screen.getByRole("button", { name: "รับเงินมัดจำ" }));
      const dialog = screen.getByRole("dialog", { name: "รับเงินมัดจำ" });
      fireEvent.change(within(dialog).getByLabelText("ยอดที่ลูกค้าชำระ (บาท)"), { target: { value: "500" } });
      fireEvent.click(within(dialog).getByRole("button", { name: "บันทึกรับมัดจำ" }));
      expect(await within(dialog).findByText(MESSAGE)).toBeInTheDocument();
      expect(calls("/api/accounting/sales-orders/so1/deposits", "POST")).toHaveLength(1);
      expect(screen.queryByRole("link", { name: /RE2026110007/ })).toBeNull();
    });
  });

  it("shows the plan, each item where the money puts it, with what to do next", async () => {
    await loaded();
    const plan = within(screen.getByTestId("order-plan"));
    const first = plan.getByText("มัดจำ 30%").closest("li")!;
    expect(within(first).getByText(/เลยกำหนด/)).toHaveTextContent("รับแล้ว 500.00");
    const second = plan.getByText("ส่วนที่เหลือ 70%").closest("li")!;
    expect(within(second).getByRole("link", { name: "รับเงินที่ INV2026110001" })).toHaveAttribute("href", "/accounting/invoices/inv1");

    // Taking the rest of the deposit item opens the dialog with what is left of it.
    fireEvent.click(within(first).getByRole("button", { name: "รับมัดจำงวดนี้" }));
    expect(within(screen.getByRole("dialog", { name: "รับเงินมัดจำ" })).getByLabelText("ยอดที่ลูกค้าชำระ (บาท)")).toHaveValue("424.48");
  });

  it("edits the plan — a deposit percent and the rest on the invoices — never more than the PO", async () => {
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: "แก้แผน" }));
    const dialog = screen.getByRole("dialog", { name: "แผนเก็บเงิน" });
    fireEvent.change(within(dialog).getByLabelText("มัดจำ (%)"), { target: { value: "40" } });
    fireEvent.click(within(dialog).getByRole("button", { name: /สร้างแผน/ }));
    expect(within(dialog).getByLabelText("ชื่องวดที่ 1")).toHaveValue("มัดจำ 40%");
    expect(within(dialog).getByLabelText("ยอดงวดที่ 1 (บาท รวม VAT)")).toHaveValue("1,232.64");
    expect(within(dialog).getByLabelText("ยอดงวดที่ 2 (บาท รวม VAT)")).toHaveValue("1,848.96");

    fireEvent.change(within(dialog).getByLabelText("ยอดงวดที่ 2 (บาท รวม VAT)"), { target: { value: "2000" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "บันทึกแผน" }));
    expect(within(dialog).getByRole("alert")).toHaveTextContent("ยอดรวมทุกงวดเกินยอด PO (รวม VAT)");
    expect(calls("/api/accounting/sales-orders/so1/plan", "PUT")).toHaveLength(0);

    fireEvent.change(within(dialog).getByLabelText("ยอดงวดที่ 2 (บาท รวม VAT)"), { target: { value: "1848.96" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "บันทึกแผน" }));
    await waitFor(() => expect(calls("/api/accounting/sales-orders/so1/plan", "PUT")).toHaveLength(1));
    expect(bodyOf("/api/accounting/sales-orders/so1/plan", "PUT")).toEqual({
      items: [
        { label: "มัดจำ 40%", stage: "deposit", amountSatang: 123264, dueDate: "" },
        { label: "ส่วนที่เหลือ 60%", stage: "invoice", amountSatang: 184896, dueDate: "" },
      ],
    });
  });

  it("says when everything went but some deposit was never deducted — the customer paid too much", async () => {
    override = (path, init) => {
      if (path === "/api/accounting/sales-orders/so1" && !init?.method) {
        return json({ ...DEPOSITED, order: { ...ORDER, lines: ORDER.lines.map((l) => ({ ...l, deliveredQty: l.qty })) }, orderStatus: "complete", backlogSatang: 0 });
      }
      if (path === "/api/accounting/sales-orders/so1/deposits") return json({ ...DEPOSIT_CONTEXT, outstandingSatang: 0 });
      return undefined;
    };
    await loaded();
    expect(screen.getByTestId("deposit-left-over")).toHaveTextContent("467.29");
    expect(screen.queryByRole("button", { name: "รับเงินมัดจำ" })).not.toBeInTheDocument();
  });

  it("warns, when cancelling, that a deposit not yet deducted stays on record", async () => {
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: "ยกเลิกส่วนที่เหลือ" }));
    expect(within(screen.getByRole("dialog", { name: "ยกเลิกส่วนที่ยังไม่ได้ส่ง?" })).getByText(/มีเงินมัดจำที่ยังไม่ได้หัก 467.29 บาท/)).toBeInTheDocument();
  });
});

// v64 (the owner, 2026-12-11): a debit note is ADDED to the original invoice — a delivery paid in full but for a debit note still owes.
describe("the plan's 'receive on the invoice' link counts a delivery's debit notes", () => {
  /** The one delivery: 866.70 (86,670 satang), as the plan's collected-on-the-invoices item would be received on. */
  const delivery = (o: { paidSatang: number; creditedSatang?: number; debitedSatang?: number }) => ({
    id: "inv1", docNo: "INV2026110001", status: "issued", source: "internal", issueDate: "2026-11-12", totalSatang: 86670, depositSatang: 0, creditedSatang: 0, ...o,
  });
  async function planWith(d: ReturnType<typeof delivery>) {
    params = { id: "so1" };
    override = (path, init) => {
      if (path === "/api/accounting/sales-orders/so1" && !init?.method) return json({ ...DEPOSITED, deliveries: [d] });
      if (path === "/api/accounting/sales-orders/so1/deposits" && !init?.method) return json(DEPOSIT_CONTEXT);
      return undefined;
    };
    render(<SalesOrderPage />);
    await screen.findByTestId("order-lines");
    await screen.findByTestId("deposit-summary");
    return within(screen.getByText("ส่วนที่เหลือ 70%").closest("li")!);
  }

  it("paid in full but for a debit note: the delivery still owes — 'รับเงินที่ INV…', not 'ส่งของ ▸'", async () => {
    const item = await planWith(delivery({ paidSatang: 86670, debitedSatang: 10000 }));
    expect(item.getByRole("link", { name: "รับเงินที่ INV2026110001" })).toHaveAttribute("href", "/accounting/invoices/inv1");
    expect(item.queryByRole("link", { name: "ส่งของ ▸" })).not.toBeInTheDocument();
  });

  it("with a credit note too (200.00 off, 100.00 on): 866.70 − 200.00 + 100.00 = 766.70, so 666.70 paid still owes", async () => {
    const item = await planWith(delivery({ paidSatang: 66670, creditedSatang: 20000, debitedSatang: 10000 }));
    expect(item.getByRole("link", { name: "รับเงินที่ INV2026110001" })).toBeInTheDocument();
  });

  it("paid in full with no debit note (an answer without the field, as an older one) owes nothing — the link is 'ส่งของ ▸', as it was", async () => {
    const item = await planWith(delivery({ paidSatang: 86670 }));
    expect(item.queryByRole("link", { name: /รับเงินที่/ })).not.toBeInTheDocument();
    expect(item.getByRole("link", { name: "ส่งของ ▸" })).toBeInTheDocument();
  });
});

describe("a delivery deducting the deposit", () => {
  beforeEach(() => {
    search = new URLSearchParams("fromOrder=so1");
    override = (path, init) => {
      if (path === "/api/accounting/sales-orders/so1") return json({ ...DETAIL, deposits: { receivedSatang: 32100, receivedExVatSatang: 30000, deductedSatang: 0, leftSatang: 30000 } });
      if (path === "/api/accounting/documents" && init?.method === "POST") return json({ ...ORDER, id: "inv-new", docType: "INV", status: "draft" }, 201);
      return undefined;
    };
  });
  async function loaded() {
    render(<NewInvoicePage />);
    await screen.findByTestId("delivery-banner");
  }
  const deposit = () => screen.getByLabelText("หักเงินมัดจำ (ก่อน VAT)");

  it("deducts what is left of the deposit on the delivery that empties the PO — VAT on the rest only", async () => {
    await loaded();
    expect(deposit()).toHaveValue("300.00");
    expect(screen.getByTestId("deposit-hint")).toHaveTextContent("300.00");
    // 2,300 − 230 bill discount − 300 deposit = 1,770 + VAT 123.90
    expect(within(screen.getByTestId("invoice-totals")).getByText("1,893.90")).toBeInTheDocument();
  });

  it("deducts a share of it when only part is sent, and keeps one typed by hand", async () => {
    await loaded();
    fireEvent.change(screen.getAllByLabelText("จำนวนที่ส่งรอบนี้")[0], { target: { value: "1" } });
    // 900 + 500 of the 2,300 still held → 300 × 14/23 = 182.61
    expect(deposit()).toHaveValue("182.61");
    fireEvent.change(deposit(), { target: { value: "100" } });
    fireEvent.change(screen.getAllByLabelText("จำนวนที่ส่งรอบนี้")[0], { target: { value: "2" } });
    expect(deposit()).toHaveValue("100");
  });

  it("deducts no more than is left of the deposit", async () => {
    await loaded();
    fireEvent.change(deposit(), { target: { value: "400" } });
    fireEvent.click(screen.getByRole("button", { name: "บันทึกร่าง" }));
    expect(await screen.findByText("ยังบันทึกไม่ได้: หักมัดจำเกินมัดจำที่เหลือ (เหลือ 300.00 บาท)")).toBeInTheDocument();
    expect(calls("/api/accounting/documents", "POST")).toHaveLength(0);
  });

  it("saves the deduction with the draft", async () => {
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: "บันทึกร่าง" }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/accounting/invoices/inv-new"));
    expect(bodyOf("/api/accounting/documents", "POST")).toMatchObject({ salesOrderId: "so1", depositSatang: 30000 });
  });

  it("records an outside invoice paid in full by the deposit — it comes to nothing, and is still recorded", async () => {
    override = (path, init) => {
      // 2,070.00 still to deliver before VAT, all of it deposited ahead.
      if (path === "/api/accounting/sales-orders/so1") return json({ ...DETAIL, deposits: { receivedSatang: 221490, receivedExVatSatang: 207000, deductedSatang: 0, leftSatang: 207000 } });
      if (path === "/api/accounting/documents/external" && init?.method === "POST") return json({ ...ORDER, id: "inv-x", docType: "INV", status: "issued" }, 201);
      return undefined;
    };
    render(<RecordExternalInvoicePage />);
    await screen.findByTestId("delivery-banner");
    expect(deposit()).toHaveValue("2,070.00");
    fireEvent.change(screen.getByLabelText(/เลขที่ตามเอกสารจริง/), { target: { value: "IV-9" } });
    fireEvent.change(screen.getByLabelText(/เก็บต้นฉบับไว้ที่/), { target: { value: "แฟ้มใบกำกับ 2569" } });
    fireEvent.click(screen.getByRole("button", { name: "บันทึกเอกสาร" }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/accounting/invoices/inv-x"));
    expect(bodyOf("/api/accounting/documents/external", "POST")).toMatchObject({ depositSatang: 207000, salesOrderId: "so1" });
  });
});

describe("the invoice paper with a deposit", () => {
  it("prints the deposit with its VAT on a bill whose prices include VAT — so its rows add up", () => {
    // 1,070.00 with VAT, less a deposit of 300.00 before VAT (321.00 with it) → 749.00
    render(
      <InvoicePaper
        seller={SELLER}
        doc={{
          docNo: "INV2026110009", isTaxInvoice: true, issueDate: "2026-11-19", dueDate: null, creditDays: 0,
          buyerName: "บริษัท เอ จำกัด", buyerAddress: "1 ถนนงามวงศ์วาน", buyerTaxId: "0107537000114", buyerBranch: "00000",
          projectName: "", note: "", priceMode: "inclusive", vatRate: 7,
          subtotalSatang: 107000, discountSatang: 0, depositSatang: 30000, vatBaseSatang: 70000, vatSatang: 4900, totalSatang: 74900,
          lines: [{ lineType: "goods", productId: "", name: "ปั๊มน้ำ", qty: 1, unit: "ชิ้น", unitPriceSatang: 107000, discountSatang: 0, isMachine: false, serials: "", warrantyMonths: null, amountSatang: 107000 }],
        }}
      />
    );
    // The paper holds the same rows on every sheet and in its hidden measuring copy: the first is the one looked at.
    expect(screen.getAllByText("หักเงินมัดจำ (รวม VAT)")[0].nextElementSibling).toHaveTextContent("321.00");
  });
});

describe("a deposit's receipt", () => {
  it("prints as a deposit on the customer PO and leads back to it", async () => {
    params = { id: "re1" };
    override = (path) =>
      path === "/api/accounting/documents/re1"
        ? json({
            document: {
              id: "re1", docType: "RE", docNo: "RE2026110006", status: "issued", isTaxInvoice: true, issueDate: "2026-11-12", relatedDocId: "so1", voidReason: null,
              buyerName: "บริษัท เอ จำกัด", buyerAddress: "1 ถนนงามวงศ์วาน", buyerTaxId: "0107537000114", buyerBranch: "00000", customerPoNo: "PO-6611", projectName: "",
              vatRate: 7, vatBaseSatang: 46729, vatSatang: 3271, totalSatang: 50000,
            },
            seller: SELLER,
            impact: { status: "issued", docNo: "RE2026110006", isLatestNumber: true, livePayments: 0, dependentDocs: 0, sale: null, machines: { total: 0, withHistory: 0 } },
            receipt: {
              payment: { ...DEPOSIT_ROW },
              invoice: { id: "so1", docType: "SO", docNo: null, issueDate: "2026-11-10", totalSatang: 308160, paidSatang: 50000, lines: [] },
              // The receipt's paper (the owner's FlowAccount receipt sample, 2026-12-10): the PO is the document it pays.
              pays: [{ id: "so1", docType: "SO", docNo: null, customerPoNo: "PO-6611", issueDate: "2026-11-10", dueDate: null, vatRate: 7, totalSatang: 308160, amountSatang: 50000, whtSatang: 0, lines: [] }],
            },
          })
        : undefined;
    render(<ReceiptDocumentPage />);
    const original = within(await screen.findByTestId("receipt-copy-original"));
    const rows = [...original.getByTestId("receipt-paper-docs").querySelectorAll("tbody tr")];
    expect([...rows[0].querySelectorAll("td")].map((td) => td.textContent)).toEqual(["1", "PO-6611", "10/11/2026", "", "500.00", "0.00", "500.00"]);
    expect(rows[1].textContent).toBe("เงินมัดจำ ตาม PO ลูกค้า ลงวันที่ 10/11/2026 (มูลค่า PO 3,081.60 บาท)");
    expect(screen.getByRole("link", { name: /มัดจำของ PO ลูกค้า PO-6611/ })).toHaveAttribute("href", "/accounting/sales-orders/so1");
  });
});

describe("the dashboard's ยอดรอส่งของ", () => {
  it("shows the deposits received and not yet deducted", async () => {
    override = (path) =>
      path === "/api/accounting/sales-orders/backlog"
        ? json({ ...BACKLOG, rows: [{ ...ROWS[0], depositLeftSatang: 46729 }], totals: { ...BACKLOG.totals, depositLeftSatang: 46729 } })
        : undefined;
    render(<LiveBacklogSection />);
    expect(await within(await screen.findByTestId("backlog-totals")).findByText("฿467.29")).toBeInTheDocument();
    expect(within(screen.getByTestId("backlog-table")).getByText("467.29")).toBeInTheDocument();
  });
});

describe("the dashboard's ยอดรอส่งของ", () => {
  const row = (n: number, late = false) => ({ ...ROWS[0], id: `so${n}`, customerPoNo: `PO-${n}`, late, backlogSatang: 10000 });

  it("shows the totals and the first eight POs, late ones marked, each with ส่งของ ▸", async () => {
    override = (path) =>
      path === "/api/accounting/sales-orders/backlog"
        ? json({ today: "2026-11-19", rows: [row(1, true), ...Array.from({ length: 8 }, (_, i) => row(i + 2))], totals: { backlogSatang: 90000, count: 9, lateSatang: 10000, lateCount: 1 } })
        : undefined;
    render(<LiveBacklogSection />);
    const table = within(await screen.findByTestId("backlog-table"));
    expect(within(screen.getByTestId("backlog-totals")).getByText("฿900.00")).toBeInTheDocument();
    expect(table.getAllByRole("row")).toHaveLength(9); // the header + 8
    expect(table.getByText(/\(เลยแล้ว\)/)).toBeInTheDocument();
    expect(table.getAllByRole("link", { name: "ส่งของ ▸" })[0]).toHaveAttribute("href", "/accounting/invoices/new?fromOrder=so1");
    expect(screen.getByRole("link", { name: "ดูอีก 1 PO →" })).toHaveAttribute("href", "/accounting/sales-orders");
  });

  it("is not there at all while the module is switched off", async () => {
    override = (path) => (path === "/api/accounting/sales-orders/backlog" ? json({ error: "ไม่พบหน้านี้" }, 404) : undefined);
    const { container } = render(<LiveBacklogSection />);
    await waitFor(() => expect(calls("/api/accounting/sales-orders/backlog")).toHaveLength(1));
    await waitFor(() => expect(container).toBeEmptyDOMElement());
  });

  it("says it could not load on a bad answer — never taking the dashboard down — and tries again", async () => {
    let answer: unknown = { rows: "x" };
    override = (path) => (path === "/api/accounting/sales-orders/backlog" ? json(answer) : undefined);
    render(<LiveBacklogSection />);
    expect(await screen.findByRole("alert")).toHaveTextContent("โหลดยอดรอส่งของไม่สำเร็จ");
    answer = BACKLOG;
    fireEvent.click(screen.getByRole("button", { name: "ลองใหม่" }));
    expect(await screen.findByTestId("backlog-table")).toBeInTheDocument();
  });
});
