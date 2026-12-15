/**
 * An invoice made from a ใบวางบิล of typed items (owner, 2026-12-08: money is received through an invoice made from it),
 * through the real pages:
 *  • /accounting/invoices/new?fromBilling=<id>: the editor opens seeded with the note's customer, items, price mode, bill
 *    discount, credit and ผู้ขาย — but no per-line withholding; a banner says where it came from; the FIRST save sends
 *    billingNoteId (a later save never does); a note that already has its invoice, one of invoices, or a cancelled one is
 *    refused in words — no editor;
 *  • the note's page: the way to make the invoice, or the invoice made (and its state), and no cancelling while it stands;
 *  • the note's edit page, once an invoice is made: only ผู้ขาย and หมายเหตุ stay open;
 *  • the invoice's page: where it came from, for a draft and for an issued one.
 */
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const router = { push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() };
let params: Record<string, string> = {};
let search = new URLSearchParams();
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => "/accounting/invoices/new",
  useSearchParams: () => search,
  useParams: () => params,
}));

import NewInvoicePage from "@/app/accounting/invoices/new/page";
import InvoiceDocumentPage from "@/app/accounting/invoices/[id]/page";
import BillingNotePage from "@/app/accounting/billing-notes/[id]/page";
import EditBillingNotePage from "@/app/accounting/billing-notes/[id]/edit/page";
import { invoiceSeedFromBillingNote } from "@/app/accounting/billing-notes/invoiceFromBilling";

const SELLER = { name: "บริษัท โปรฟิน แล็บ จำกัด", address: "93 นนทบุรี", taxId: "0107537000114", branchCode: "00000", phone: "", email: "" };
const SETTINGS = { seller: SELLER, sellerVersionId: "v1", vatRate: 7, creditDays: 30, bankAccounts: [] };
const PEOPLE = [{ id: "sp1", name: "Pumin Lomwong" }, { id: "sp2", name: "สมหญิง ขายเก่ง" }];
const COMPANIES = [{ id: "co1", name: "บริษัท เอ จำกัด", taxId: "0107537000114", branchCode: "00000" }];

/**
 * The note as the API answers it: ราคารวม VAT, a 100.00 bill discount, credit 45, ผู้ขาย สมหญิง; goods 2 × 1,000.00 and a service
 * 500.00 that withholds 3 % (the invoice must NOT carry that rate).
 */
const NOTE = {
  id: "bn1", docType: "BN", docNo: "BN2026120001", status: "issued", source: "internal", isTaxInvoice: false,
  issueDate: "2026-12-08", dueDate: "2027-01-22", creditDays: 45, companyId: "co1", customerId: "c1", salespersonId: "sp2",
  buyerName: "บริษัท เอ จำกัด", buyerAddress: "1 ถนนงามวงศ์วาน", buyerTaxId: "0107537000114", buyerBranch: "00000",
  priceMode: "inclusive", vatRate: 7, subtotalSatang: 250000, discountSatang: 10000, depositSatang: 0, vatBaseSatang: 224299, vatSatang: 15701, totalSatang: 240000,
  paidSatang: 0, customerPoNo: "", projectName: "", note: "นัดรับเช็ควันศุกร์", voidReason: null, updatedAt: "2026-12-08T03:00:00.000Z",
  lines: [
    { id: "l1", sortOrder: 0, lineType: "goods", productId: "p1", name: "เครื่องชั่ง AND GR-200", qty: 2, unit: "เครื่อง", unitPriceSatang: 100000, discountSatang: 0, amountSatang: 200000, isMachine: false, serials: "", warrantyMonths: null, deliveredQty: 0, sourceLineId: "", whtPercent: 0 },
    { id: "l2", sortOrder: 1, lineType: "service", productId: "", name: "ติดตั้ง", qty: 1, unit: "งาน", unitPriceSatang: 50000, discountSatang: 0, amountSatang: 50000, isMachine: false, serials: "", warrantyMonths: null, deliveredQty: 0, sourceLineId: "", whtPercent: 3 },
  ],
};
const IMPACT = { status: "issued", docNo: "BN2026120001", isLatestNumber: true, livePayments: 0, dependentDocs: 0, sale: null, machines: { total: 0, withHistory: 0 }, blockedReason: null };
const MADE = { id: "inv1", docNo: "INV2026120005", status: "issued", totalSatang: 267500, paidSatang: 0, outstandingSatang: 267500 };
const DETAIL = {
  note: NOTE,
  kind: "items",
  own: {
    id: "bn1", docNo: null, issueDate: "2026-12-08", priceMode: "inclusive", vatRate: 7, discountSatang: 10000, depositSatang: 0, vatBaseSatang: 224299, vatSatang: 15701,
    totalSatang: 240000, creditedSatang: 0, billedSatang: 240000, serviceBaseSatang: 50000, lineWht: true,
    lines: [
      { lineType: "goods", name: "เครื่องชั่ง AND GR-200", qty: 2, unit: "เครื่อง", unitPriceSatang: 100000, discountSatang: 0, whtPercent: 0 },
      { lineType: "service", name: "ติดตั้ง", qty: 1, unit: "งาน", unitPriceSatang: 50000, discountSatang: 0, whtPercent: 3 },
    ],
  },
  salespersonName: "สมหญิง ขายเก่ง",
  billingStatus: "statement",
  madeInvoice: null,
  invoices: [],
  outstandingSatang: 0,
  receivedSatang: 0,
  payments: [],
  defaultWhtPercent: 3,
  seller: SELLER,
  impact: IMPACT,
};
const withMade = (made: Record<string, unknown>, billingStatus: string) => ({ ...DETAIL, madeInvoice: made, billingStatus });

const json = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body });
let override: ((path: string, init?: RequestInit) => unknown) | null;
let fetchMock: ReturnType<typeof vi.fn>;
const calls = (path: string, method = "GET") =>
  fetchMock.mock.calls.filter(([u, i]) => new URL(String(u), "http://localhost").pathname === path && ((i as RequestInit | undefined)?.method ?? "GET") === method);
const bodyOf = (path: string, method: string) => JSON.parse(String((calls(path, method)[0][1] as RequestInit).body));
const NOTE_PATH = "/api/accounting/billing-notes/bn1";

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
      case NOTE_PATH: return init?.method === "PUT" ? json({ ...NOTE, updatedAt: "2026-12-08T04:00:00.000Z" }) : json(DETAIL);
      case "/api/accounting/documents": return init?.method === "POST" ? json({ id: "inv-new", status: "draft", updatedAt: "t1" }, 201) : json([]);
      case "/api/accounting/audit": return json([]);
      case "/api/companies": return json(COMPANIES);
      case "/api/customers": return json([{ id: "c1", name: "คุณเอ", companyId: "co1" }]);
      case "/api/salespeople": return json(PEOPLE);
      case "/api/products": return json([{ id: "p1", title_th: "เครื่องชั่ง AND GR-200" }]);
      default: return json([]);
    }
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

// ── The seed — pure ───────────────────────────────────────────────────────────
describe("invoiceSeedFromBillingNote — what the note hands to the invoice", () => {
  it("the customer, ผู้ขาย, price mode, bill discount, credit and text — and every item as an invoice's line with NO withholding rate", () => {
    const seed = invoiceSeedFromBillingNote(NOTE);
    expect(seed).toMatchObject({
      companyId: "co1", customerId: "c1", salespersonId: "sp2", buyerName: "บริษัท เอ จำกัด", buyerAddress: "1 ถนนงามวงศ์วาน", buyerTaxId: "0107537000114", buyerBranch: "00000",
      priceMode: "inclusive", discountSatang: 10000, creditDays: 45, note: "นัดรับเช็ควันศุกร์",
    });
    expect(seed.lines).toStrictEqual([
      { lineType: "goods", productId: "p1", name: "เครื่องชั่ง AND GR-200", description: "", qty: 2, unit: "เครื่อง", unitPriceSatang: 100000, discountSatang: 0, isMachine: false, serials: "", warrantyMonths: null, sourceLineId: "" },
      { lineType: "service", productId: "", name: "ติดตั้ง", description: "", qty: 1, unit: "งาน", unitPriceSatang: 50000, discountSatang: 0, isMachine: false, serials: "", warrantyMonths: null, sourceLineId: "" },
    ]);
    for (const line of seed.lines) expect(line).not.toHaveProperty("whtPercent");
  });

  // v67 (the owner, 2026-12-15): the invoice made from a note COPIES the customer — the 'no tax id' tick too — so a note made with
  // the tick opens an invoice that already has it; a tax id wins over the tick.
  it("the 'no tax id' tick (v67) is carried — and only while the note has no tax id", () => {
    expect(invoiceSeedFromBillingNote({ ...NOTE, buyerTaxId: "", buyerNoTaxId: true })).toMatchObject({ buyerTaxId: "", buyerNoTaxId: true });
    expect(invoiceSeedFromBillingNote({ ...NOTE, buyerNoTaxId: true }).buyerNoTaxId).toBe(false);
    expect(invoiceSeedFromBillingNote(NOTE).buyerNoTaxId).toBe(false);
    // An older answer (no such field) or anything but true: off.
    expect(invoiceSeedFromBillingNote({ ...NOTE, buyerTaxId: "" }).buyerNoTaxId).toBe(false);
    expect(invoiceSeedFromBillingNote({ ...NOTE, buyerTaxId: "", buyerNoTaxId: 1 as never }).buyerNoTaxId).toBe(false);
  });

  it("the issue date, the PO no., the project, the PO link and the deposit are not seeded — the invoice's own, a new one is dated today", () => {
    const seed = invoiceSeedFromBillingNote(NOTE) as Record<string, unknown>;
    for (const key of ["issueDate", "customerPoNo", "projectName", "salesOrderId", "depositSatang", "isTaxInvoice", "docNo", "id"]) expect(seed).not.toHaveProperty(key);
  });

  it("an item's machine, serials, warranty and PO line stay off whatever the note's line holds; a line type that is not 'service' is goods", () => {
    const seed = invoiceSeedFromBillingNote({ ...NOTE, lines: [{ ...NOTE.lines[0], lineType: "other", isMachine: true, serials: "SN", warrantyMonths: 12, sourceLineId: "L1", productId: null }] as never });
    expect(seed.lines[0]).toStrictEqual({ lineType: "goods", productId: "", name: "เครื่องชั่ง AND GR-200", description: "", qty: 2, unit: "เครื่อง", unitPriceSatang: 100000, discountSatang: 0, isMachine: false, serials: "", warrantyMonths: null, sourceLineId: "" });
  });

  it("each item's description (v62) is carried over, line breaks and all — the invoice prints it under the name as the note does; an item with none (or a stored null) seeds ''", () => {
    const seed = invoiceSeedFromBillingNote({
      ...NOTE,
      lines: [
        { ...NOTE.lines[0], description: "0.001 ความละเอียด\nรุ่นพิเศษ" },
        { ...NOTE.lines[1], description: null },
        { ...NOTE.lines[1], description: 5 as never },
      ],
    });
    expect(seed.lines.map((l) => l.description)).toEqual(["0.001 ความละเอียด\nรุ่นพิเศษ", "", ""]);
  });
});

// ── The new invoice ───────────────────────────────────────────────────────────
describe("/accounting/invoices/new?fromBilling=…", () => {
  const BANNER = "สร้างจากใบวางบิล BN2026120001 — ตรวจรายการแล้วบันทึกร่างหรือออกใบแจ้งหนี้";
  beforeEach(() => {
    search = new URLSearchParams("fromBilling=bn1");
  });
  async function opened() {
    render(<NewInvoicePage />);
    await screen.findByTestId("from-billing-banner");
    // The salespeople the field picks from have come.
    await waitFor(() => expect(screen.getByLabelText("เซลล์")).toHaveTextContent("สมหญิง ขายเก่ง"));
  }

  it("reads the note (no cache) and shows a spinner meanwhile", async () => {
    render(<NewInvoicePage />);
    expect(document.querySelector(".animate-spin, svg")).not.toBeNull();
    await screen.findByTestId("from-billing-banner");
    expect(calls(NOTE_PATH)).toHaveLength(1);
    expect((calls(NOTE_PATH)[0][1] as RequestInit).cache).toBe("no-store");
  });

  it("opens with the banner saying where it came from — the note's number", async () => {
    await opened();
    expect(screen.getByTestId("from-billing-banner")).toHaveTextContent(BANNER);
    expect(screen.getByRole("button", { name: "บันทึกร่าง" })).toBeInTheDocument();
  });

  it("opens seeded: the customer, the items, ราคารวม VAT, the bill discount, the credit and the ผู้ขาย — dated today", async () => {
    await opened();
    expect(screen.getByLabelText(/ชื่อลูกค้าที่พิมพ์ในเอกสาร/)).toHaveValue("บริษัท เอ จำกัด");
    expect(screen.getByLabelText("เลขประจำตัวผู้เสียภาษี")).toHaveValue("0107537000114");
    expect(document.getElementById("inv-companyId")).toHaveTextContent("บริษัท เอ จำกัด");
    expect(screen.getByLabelText("ชื่อรายการที่ 1")).toHaveValue("เครื่องชั่ง AND GR-200");
    expect(screen.getByLabelText("ชื่อรายการที่ 2")).toHaveValue("ติดตั้ง");
    expect(screen.getAllByLabelText("จำนวน").map((e) => (e as HTMLInputElement).value)).toEqual(["2", "1"]);
    expect(screen.getAllByLabelText("ราคา/หน่วย (บาท)").map((e) => (e as HTMLInputElement).value)).toEqual(["1,000.00", "500.00"]);
    expect(document.getElementById("inv-priceMode")).toHaveTextContent("ราคารวม VAT แล้ว");
    expect(screen.getByLabelText("ส่วนลดท้ายบิล (บาท)")).toHaveValue("100.00");
    expect(screen.getByLabelText("เครดิต (วัน)")).toHaveValue("45");
    expect(screen.getByLabelText("เซลล์")).toHaveTextContent("สมหญิง ขายเก่ง");
    expect(screen.getByLabelText("หมายเหตุ (พิมพ์ในเอกสาร)")).toHaveValue("นัดรับเช็ควันศุกร์");
    // Not the note's date: a new invoice is dated today.
    expect(screen.getByLabelText(/วันที่ออกเอกสาร/)).toHaveValue("2026-11-19");
    // 2,500.00 − 100.00 bill discount, VAT in the prices: 2,400.00.
    expect(within(screen.getByTestId("invoice-totals")).getByText("ยอดรวมสุทธิ").nextElementSibling).toHaveTextContent("2,400.00");
  });

  it("has NO หัก ณ ที่จ่าย — the per-line withholding stays on the note (it is typed at payment on the invoice)", async () => {
    await opened();
    expect(screen.queryByLabelText("หัก ณ ที่จ่าย")).not.toBeInTheDocument();
    expect(document.getElementById("inv-line-1-wht")).toBeNull();
    expect(screen.queryByTestId("billing-wht")).not.toBeInTheDocument();
    expect(screen.queryByText("หักภาษี ณ ที่จ่าย")).not.toBeInTheDocument();
    expect(screen.queryByTestId("billing-banner")).not.toBeInTheDocument();
  });

  it("the tax-invoice tick follows the items as ever: goods → ticked (a service alone would not be)", async () => {
    await opened();
    expect(screen.getByRole("checkbox", { name: /ออกใบกำกับภาษีพร้อมใบแจ้งหนี้นี้/ })).toBeChecked();
  });

  it("only services: the tax-invoice tick starts off", async () => {
    override = (path) => (path === NOTE_PATH ? json({ ...DETAIL, note: { ...NOTE, lines: [NOTE.lines[1]] } }) : undefined);
    await opened();
    expect(screen.getByRole("checkbox", { name: /ออกใบกำกับภาษีพร้อมใบแจ้งหนี้นี้/ })).not.toBeChecked();
  });

  it("the FIRST save POSTs the invoice with billingNoteId — then opens the draft", async () => {
    await opened();
    fireEvent.click(screen.getByRole("button", { name: "บันทึกร่าง" }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/accounting/invoices/inv-new"));
    expect(calls("/api/accounting/documents", "POST")).toHaveLength(1);
    const sent = bodyOf("/api/accounting/documents", "POST");
    expect(sent).toMatchObject({
      billingNoteId: "bn1", issueDate: "2026-11-19", creditDays: 45, companyId: "co1", customerId: "c1", salespersonId: "sp2", buyerName: "บริษัท เอ จำกัด",
      priceMode: "inclusive", discountSatang: 10000, note: "นัดรับเช็ควันศุกร์", salesOrderId: "", depositSatang: 0,
    });
    expect(sent.lines).toHaveLength(2);
    // The per-line withholding is not on an invoice's lines.
    for (const line of sent.lines) expect(line).not.toHaveProperty("whtPercent");
  });

  it("issuing straight away also makes the draft with billingNoteId first", async () => {
    override = (path, init) =>
      path === "/api/accounting/documents/next-number" ? json({ docNo: "INV2026110001" }) : path === "/api/accounting/documents" && init?.method === "POST" ? json({ id: "inv-new", status: "draft", updatedAt: "t1", issueDate: "2026-11-19" }, 201) : undefined;
    await opened();
    fireEvent.click(screen.getByRole("button", { name: /ออกเอกสาร/ }));
    await waitFor(() => expect(calls("/api/accounting/documents", "POST")).toHaveLength(1));
    expect(bodyOf("/api/accounting/documents", "POST")).toMatchObject({ billingNoteId: "bn1" });
  });

  it("a refusal from the server (the note has its invoice now) is shown, with what was typed kept — nothing opened", async () => {
    override = (path, init) =>
      path === "/api/accounting/documents" && init?.method === "POST" ? json({ error: "ใบวางบิลนี้มีใบแจ้งหนี้แล้ว (INV2026120005) — เปิดใบแจ้งหนี้นั้นแทน" }, 409) : undefined;
    await opened();
    fireEvent.click(screen.getByRole("button", { name: "บันทึกร่าง" }));
    expect(await screen.findByText("ใบวางบิลนี้มีใบแจ้งหนี้แล้ว (INV2026120005) — เปิดใบแจ้งหนี้นั้นแทน")).toBeInTheDocument();
    expect(router.replace).not.toHaveBeenCalled();
    expect(screen.getByLabelText("ชื่อรายการที่ 1")).toHaveValue("เครื่องชั่ง AND GR-200");
  });

  it("a note that already has its invoice: a notice and the way to it — no editor", async () => {
    override = (path) => (path === NOTE_PATH ? json(withMade(MADE, "open")) : undefined);
    render(<NewInvoicePage />);
    expect(await screen.findByText("ใบวางบิลนี้มีใบแจ้งหนี้แล้ว")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "เปิด INV2026120005" })).toHaveAttribute("href", "/accounting/invoices/inv1");
    expect(screen.queryByTestId("from-billing-banner")).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/ชื่อลูกค้าที่พิมพ์ในเอกสาร/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "บันทึกร่าง" })).not.toBeInTheDocument();
  });

  it("…whose invoice is still a draft: the link says ร่างใบแจ้งหนี้", async () => {
    override = (path) => (path === NOTE_PATH ? json(withMade({ ...MADE, docNo: null, status: "draft", outstandingSatang: 0 }, "statement")) : undefined);
    render(<NewInvoicePage />);
    expect(await screen.findByRole("link", { name: "เปิด ร่างใบแจ้งหนี้" })).toHaveAttribute("href", "/accounting/invoices/inv1");
  });

  it("a note of invoices: refused in words — no editor", async () => {
    override = (path) => (path === NOTE_PATH ? json({ ...DETAIL, kind: "invoices", own: null, note: { ...NOTE, lines: [] } }) : undefined);
    render(<NewInvoicePage />);
    expect(await screen.findByRole("alert")).toHaveTextContent("สร้างใบแจ้งหนี้ได้เฉพาะใบวางบิลแบบพิมพ์รายการเอง");
    expect(screen.queryByLabelText(/ชื่อลูกค้าที่พิมพ์ในเอกสาร/)).not.toBeInTheDocument();
  });

  it("an answer without a kind (an older one) is a note of invoices: refused", async () => {
    override = (path) => (path === NOTE_PATH ? json({ ...DETAIL, kind: undefined }) : undefined);
    render(<NewInvoicePage />);
    expect(await screen.findByRole("alert")).toHaveTextContent("สร้างใบแจ้งหนี้ได้เฉพาะใบวางบิลแบบพิมพ์รายการเอง");
  });

  it("a cancelled note: refused in words", async () => {
    override = (path) => (path === NOTE_PATH ? json({ ...DETAIL, billingStatus: "cancelled", note: { ...NOTE, status: "void" } }) : undefined);
    render(<NewInvoicePage />);
    expect(await screen.findByRole("alert")).toHaveTextContent("ใบวางบิลนี้ถูกยกเลิกแล้ว — สร้างใบแจ้งหนี้จากใบนี้ไม่ได้");
    expect(screen.queryByLabelText(/ชื่อลูกค้าที่พิมพ์ในเอกสาร/)).not.toBeInTheDocument();
  });

  it("the note not found, with the API's words — or with none: 'โหลดใบวางบิลไม่สำเร็จ'", async () => {
    override = (path) => (path === NOTE_PATH ? json({ error: "ไม่พบใบวางบิลนี้" }, 404) : undefined);
    const first = render(<NewInvoicePage />);
    expect(await screen.findByRole("alert")).toHaveTextContent("ไม่พบใบวางบิลนี้");
    first.unmount();
    override = (path) => (path === NOTE_PATH ? json({}, 500) : undefined);
    render(<NewInvoicePage />);
    expect(await screen.findByRole("alert")).toHaveTextContent("โหลดใบวางบิลไม่สำเร็จ");
  });

  it("a lost connection says so too", async () => {
    override = (path) => {
      if (path === NOTE_PATH) throw new Error("offline");
      return undefined;
    };
    render(<NewInvoicePage />);
    expect(await screen.findByRole("alert")).toHaveTextContent("โหลดใบวางบิลไม่สำเร็จ");
  });

  it("?fromOrder wins: with both, the note is never read", async () => {
    search = new URLSearchParams("fromOrder=so1&fromBilling=bn1");
    override = (path) => (path === "/api/accounting/sales-orders/so1" ? json({ error: "ไม่พบ PO ลูกค้านี้" }, 404) : undefined);
    render(<NewInvoicePage />);
    expect(await screen.findByRole("alert")).toHaveTextContent("ไม่พบ PO ลูกค้านี้");
    expect(calls(NOTE_PATH)).toHaveLength(0);
  });

  it("a new invoice with neither is as ever: no banner, a blank form, no note read", async () => {
    search = new URLSearchParams();
    render(<NewInvoicePage />);
    expect(await screen.findByRole("button", { name: "บันทึกร่าง" })).toBeInTheDocument();
    expect(screen.queryByTestId("from-billing-banner")).not.toBeInTheDocument();
    expect(calls(NOTE_PATH)).toHaveLength(0);
    expect(screen.getByLabelText(/ชื่อลูกค้าที่พิมพ์ในเอกสาร/)).toHaveValue("");
  });
});

// ── The note's page ───────────────────────────────────────────────────────────
describe("the billing note's page — the invoice made from it", () => {
  beforeEach(() => {
    params = { id: "bn1" };
  });
  async function loaded() {
    render(<BillingNotePage />);
    await screen.findByTestId("billing-paper");
  }
  const aside = () => within(screen.getByLabelText("การทำรายการกับใบวางบิล"));

  it("no invoice yet: a primary link to make one, to /accounting/invoices/new?fromBilling=<id>", async () => {
    await loaded();
    const link = screen.getByTestId("make-invoice");
    expect(link).toHaveTextContent("สร้างใบแจ้งหนี้จากใบวางบิลนี้");
    expect(link).toHaveAttribute("href", "/accounting/invoices/new?fromBilling=bn1");
    expect(link.tagName).toBe("A");
    expect(link.className).toContain("bg-");
    expect(aside().getByTestId("make-invoice")).toBe(link);
    expect(screen.queryByTestId("made-invoice")).not.toBeInTheDocument();
    // The status is แจ้งยอด until an invoice is issued.
    expect(aside().getByText("แจ้งยอด")).toBeInTheDocument();
    // Cancelling is open.
    expect(screen.getByRole("button", { name: "ยกเลิกใบวางบิล" })).toBeInTheDocument();
  });

  it("an invoice made from it (issued, unpaid): its box — the number as a link to it, ค้าง with the amount — and neither the make link nor ยกเลิกใบวางบิล", async () => {
    override = (path) => (path === NOTE_PATH ? json(withMade(MADE, "open")) : undefined);
    await loaded();
    const box = within(await screen.findByTestId("made-invoice"));
    expect(box.getByText("ใบแจ้งหนี้จากใบวางบิลนี้")).toBeInTheDocument();
    expect(box.getByRole("link", { name: "INV2026120005 →" })).toHaveAttribute("href", "/accounting/invoices/inv1");
    expect(screen.getByTestId("made-invoice")).toHaveTextContent("ค้าง 2,675.00");
    expect(screen.queryByTestId("make-invoice")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "ยกเลิกใบวางบิล" })).not.toBeInTheDocument();
    // The badge reads the server's status — it follows the invoice's money.
    expect(aside().getByText("รอชำระ")).toBeInTheDocument();
    // What stays: print, edit (only ผู้ขาย and หมายเหตุ are open there), the quick text edit, delete (the server decides).
    expect(screen.getByRole("link", { name: "แก้ไขใบวางบิล" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "แก้หมายเหตุ" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "ลบใบวางบิล" })).toBeInTheDocument();
  });

  it("a draft invoice: ร่างใบแจ้งหนี้ → and the state ร่าง", async () => {
    override = (path) => (path === NOTE_PATH ? json(withMade({ ...MADE, docNo: null, status: "draft", outstandingSatang: 0 }, "statement")) : undefined);
    await loaded();
    const box = within(await screen.findByTestId("made-invoice"));
    expect(box.getByRole("link", { name: "ร่างใบแจ้งหนี้ →" })).toHaveAttribute("href", "/accounting/invoices/inv1");
    expect(screen.getByTestId("made-invoice")).toHaveTextContent("ร่าง");
    expect(screen.getByTestId("made-invoice")).not.toHaveTextContent("ค้าง");
    expect(screen.queryByRole("button", { name: "ยกเลิกใบวางบิล" })).not.toBeInTheDocument();
  });

  it("an invoice paid in full: ชำระครบ", async () => {
    override = (path) => (path === NOTE_PATH ? json(withMade({ ...MADE, paidSatang: 267500, outstandingSatang: 0 }, "paid")) : undefined);
    await loaded();
    expect(await screen.findByTestId("made-invoice")).toHaveTextContent("ชำระครบ");
    expect(aside().getByText("ชำระครบ")).toBeInTheDocument();
  });

  it("part paid: still ค้าง with what is left", async () => {
    override = (path) => (path === NOTE_PATH ? json(withMade({ ...MADE, paidSatang: 100000, outstandingSatang: 167500 }, "partial")) : undefined);
    await loaded();
    expect(await screen.findByTestId("made-invoice")).toHaveTextContent("ค้าง 1,675.00");
  });

  it("an answer without madeInvoice (an older one) is a note with no invoice: the make link is there", async () => {
    override = (path) => (path === NOTE_PATH ? json({ ...DETAIL, madeInvoice: undefined }) : undefined);
    await loaded();
    expect(screen.getByTestId("make-invoice")).toBeInTheDocument();
  });

  it("a cancelled note offers no invoice to be made", async () => {
    override = (path) => (path === NOTE_PATH ? json({ ...DETAIL, billingStatus: "cancelled", note: { ...NOTE, status: "void", voidReason: "ผิด" } }) : undefined);
    await loaded();
    expect(screen.queryByTestId("make-invoice")).not.toBeInTheDocument();
    expect(screen.queryByTestId("made-invoice")).not.toBeInTheDocument();
  });

  it("a note of invoices has neither the make link nor the made box", async () => {
    override = (path) =>
      path === NOTE_PATH
        ? json({
            ...DETAIL, kind: "invoices", own: null, madeInvoice: null, billingStatus: "open", note: { ...NOTE, lines: [] }, outstandingSatang: 107000,
            invoices: [{
              id: "A", docNo: "INV2026110001", status: "issued", issueDate: "2026-11-01", dueDate: "2026-12-01", billedSatang: 107000, totalSatang: 107000, vatSatang: 7000, paidSatang: 0,
              vatPaidSatang: 0, outstandingSatang: 107000, serviceBaseSatang: 0, receiptIsTaxInvoice: false,
              paper: { priceMode: "exclusive", vatRate: 7, discountSatang: 0, depositSatang: 0, vatBaseSatang: 100000, vatSatang: 7000, totalSatang: 107000, creditedSatang: 0, lines: [{ lineType: "goods", name: "เครื่อง Thickness", qty: 1, unit: "เครื่อง", unitPriceSatang: 100000, discountSatang: 0 }] },
            }],
          })
        : undefined;
    await loaded();
    expect(screen.queryByTestId("make-invoice")).not.toBeInTheDocument();
    expect(screen.queryByTestId("made-invoice")).not.toBeInTheDocument();
    // Its own cancel button is as before.
    expect(screen.getByRole("button", { name: "ยกเลิกใบวางบิล" })).toBeInTheDocument();
  });
});

// ── The note's edit page ──────────────────────────────────────────────────────
describe("editing a billing note that has an invoice made from it — only ผู้ขาย and หมายเหตุ", () => {
  beforeEach(() => {
    params = { id: "bn1" };
  });
  async function opened(detail: unknown = withMade(MADE, "open")) {
    override = (path, init) => (path === NOTE_PATH && (init?.method ?? "GET") === "GET" ? json(detail) : undefined);
    render(<EditBillingNotePage />);
    await screen.findByTestId("billing-locked-banner");
    await waitFor(() => expect(screen.getByLabelText("ผู้ขาย")).toHaveTextContent("สมหญิง ขายเก่ง"));
  }

  it("says so in a status banner: the invoice's number, and that only ผู้ขาย and หมายเหตุ can be changed", async () => {
    await opened();
    const banner = screen.getByTestId("billing-locked-banner");
    expect(banner).toHaveAttribute("role", "status");
    expect(banner).toHaveTextContent("ใบวางบิลนี้มีใบแจ้งหนี้ INV2026120005 แล้ว — แก้ได้เฉพาะผู้ขายและหมายเหตุ");
  });

  it("a draft invoice has no number: '(ร่าง)'", async () => {
    await opened(withMade({ ...MADE, docNo: null, status: "draft", outstandingSatang: 0 }, "statement"));
    expect(screen.getByTestId("billing-locked-banner")).toHaveTextContent("ใบวางบิลนี้มีใบแจ้งหนี้ (ร่าง) แล้ว — แก้ได้เฉพาะผู้ขายและหมายเหตุ");
  });

  it("the customer, the date, the credit, the items (the withholding rate, add and remove too), the price mode and the bill discount are all disabled", async () => {
    await opened();
    const closed = [
      screen.getByLabelText(/ชื่อลูกค้าที่พิมพ์ในเอกสาร/), screen.getByLabelText("เลขประจำตัวผู้เสียภาษี"), screen.getByLabelText("สาขา"),
      screen.getByLabelText(/ที่อยู่ลูกค้าที่พิมพ์ในเอกสาร/), document.getElementById("inv-companyId")!, document.getElementById("inv-customerId")!,
      screen.getByLabelText(/วันที่วางบิล/), screen.getByLabelText("เครดิต (วัน)"),
      screen.getByLabelText("ชื่อรายการที่ 1"), screen.getByLabelText("ชื่อรายการที่ 2"),
      ...screen.getAllByLabelText("จำนวน"), ...screen.getAllByLabelText("หน่วย"), ...screen.getAllByLabelText("ราคา/หน่วย (บาท)"), ...screen.getAllByLabelText("ส่วนลด (บาท)"),
      document.getElementById("inv-line-0-lineType")!, document.getElementById("inv-line-0-productId")!,
      document.getElementById("inv-line-0-wht")!, document.getElementById("inv-line-1-wht")!,
      screen.getByRole("button", { name: "ลบรายการที่ 2" }), screen.getByRole("button", { name: "+ เพิ่มรายการ" }),
      document.getElementById("inv-priceMode")!, screen.getByLabelText("ส่วนลดท้ายบิล (บาท)"),
    ];
    for (const el of closed) expect(el).toBeDisabled();
  });

  it("the ผู้ขาย and the หมายเหตุ stay open — and so does the save button", async () => {
    await opened();
    expect(screen.getByLabelText("ผู้ขาย")).toBeEnabled();
    expect(document.getElementById("inv-salespersonId")).toBeEnabled();
    expect(screen.getByLabelText("หมายเหตุ (พิมพ์ในเอกสาร)")).toBeEnabled();
    expect(screen.getByRole("button", { name: "บันทึกการแก้ไข" })).toBeEnabled();
  });

  it("saving PUTs the whole input as ever (the server allows only those two) with the page's updatedAt — then returns to the note", async () => {
    await opened();
    fireEvent.change(screen.getByLabelText("หมายเหตุ (พิมพ์ในเอกสาร)"), { target: { value: "เลื่อนนัดรับเช็ค" } });
    fireEvent.click(screen.getByRole("button", { name: "บันทึกการแก้ไข" }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/accounting/billing-notes/bn1"));
    const sent = bodyOf(NOTE_PATH, "PUT");
    expect(sent).toMatchObject({ kind: "items", expectedUpdatedAt: "2026-12-08T03:00:00.000Z", note: "เลื่อนนัดรับเช็ค", creditDays: 45, priceMode: "inclusive", discountSatang: 10000, buyerName: "บริษัท เอ จำกัด" });
    expect(sent.lines).toHaveLength(2);
    expect(sent.lines[1]).toMatchObject({ name: "ติดตั้ง", whtPercent: 3 });
  });

  // The owner (2026-12-15): a note needs the customer's tax id (or the tick) only while its customer part can still change.
  it("an OLD note with no tax id and no tick, an invoice made from it: the tax-id rule is not asked — saving the หมายเหตุ sends the PUT", async () => {
    await opened({ ...withMade(MADE, "open"), note: { ...NOTE, buyerTaxId: "", buyerNoTaxId: false } });
    expect(screen.getByLabelText("เลขประจำตัวผู้เสียภาษี")).toBeDisabled();
    fireEvent.change(screen.getByLabelText("หมายเหตุ (พิมพ์ในเอกสาร)"), { target: { value: "เลื่อนนัดรับเช็ค" } });
    fireEvent.click(screen.getByRole("button", { name: "บันทึกการแก้ไข" }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/accounting/billing-notes/bn1"));
    expect(screen.queryByText(/กรุณาใส่เลขประจำตัวผู้เสียภาษีของลูกค้า/)).not.toBeInTheDocument();
    expect(bodyOf(NOTE_PATH, "PUT")).toMatchObject({ kind: "items", note: "เลื่อนนัดรับเช็ค", buyerTaxId: "", buyerNoTaxId: false });
  });

  it("the same old note with NO invoice made from it: saved only with a tax id or the tick — the browser says so and sends nothing", async () => {
    override = (path, init) => (path === NOTE_PATH && (init?.method ?? "GET") === "GET" ? json({ ...DETAIL, note: { ...NOTE, buyerTaxId: "", buyerNoTaxId: false } }) : undefined);
    render(<EditBillingNotePage />);
    await screen.findByTestId("billing-banner");
    await waitFor(() => expect(screen.getByLabelText("ผู้ขาย")).toHaveTextContent("สมหญิง ขายเก่ง"));
    fireEvent.change(screen.getByLabelText("หมายเหตุ (พิมพ์ในเอกสาร)"), { target: { value: "เลื่อนนัดรับเช็ค" } });
    fireEvent.click(screen.getByRole("button", { name: "บันทึกการแก้ไข" }));
    expect(await screen.findByText(/ยังบันทึกไม่ได้: กรุณาใส่เลขประจำตัวผู้เสียภาษีของลูกค้า/)).toBeInTheDocument();
    expect(calls(NOTE_PATH, "PUT")).toHaveLength(0);
    fireEvent.change(screen.getByLabelText("เลขประจำตัวผู้เสียภาษี"), { target: { value: "0107537000114" } });
    fireEvent.click(screen.getByRole("button", { name: "บันทึกการแก้ไข" }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/accounting/billing-notes/bn1"));
    expect(bodyOf(NOTE_PATH, "PUT")).toMatchObject({ buyerTaxId: "0107537000114", buyerNoTaxId: false });
  });

  // v67, step 2: the tick "ลูกค้าไม่มีเลขผู้เสียภาษี" is part of the customer, so it closes with it — and asks nothing of a locked note.
  it("the 'no tax id' tick is closed with the rest of the customer — disabled", async () => {
    await opened();
    expect(screen.getByRole("checkbox", { name: "ลูกค้าไม่มีเลขผู้เสียภาษี" })).toBeDisabled();
    expect(document.getElementById("inv-buyerTaxId-error")).toBeNull();
  });

  it("a locked OLD note with neither: the tick is off and shut, the box shut, nothing is said about it — and it still saves", async () => {
    await opened({ ...withMade(MADE, "open"), note: { ...NOTE, buyerTaxId: "", buyerNoTaxId: false } });
    expect(screen.getByRole("checkbox", { name: "ลูกค้าไม่มีเลขผู้เสียภาษี" })).toBeDisabled();
    expect(screen.getByRole("checkbox", { name: "ลูกค้าไม่มีเลขผู้เสียภาษี" })).not.toBeChecked();
    expect(screen.queryByText(/ยังไม่มีเลขผู้เสียภาษีของลูกค้า/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "บันทึกการแก้ไข" }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/accounting/billing-notes/bn1"));
    expect(document.getElementById("inv-buyerTaxId-error")).toBeNull();
  });

  it("a locked note made with the tick shows it ticked, the tax id box empty and shut — and the PUT sends the tick as it was", async () => {
    await opened({ ...withMade(MADE, "open"), note: { ...NOTE, buyerTaxId: "", buyerNoTaxId: true } });
    expect(screen.getByRole("checkbox", { name: "ลูกค้าไม่มีเลขผู้เสียภาษี" })).toBeChecked();
    expect(screen.getByLabelText("เลขประจำตัวผู้เสียภาษี")).toBeDisabled();
    expect(screen.getByLabelText("เลขประจำตัวผู้เสียภาษี")).toHaveValue("");
    fireEvent.click(screen.getByRole("button", { name: "บันทึกการแก้ไข" }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/accounting/billing-notes/bn1"));
    expect(bodyOf(NOTE_PATH, "PUT")).toMatchObject({ buyerTaxId: "", buyerNoTaxId: true });
  });

  it("the same old note with NO invoice made from it: the tick is open, and the red problem sits under the box; ticking lets the note be saved", async () => {
    override = (path, init) => (path === NOTE_PATH && (init?.method ?? "GET") === "GET" ? json({ ...DETAIL, note: { ...NOTE, buyerTaxId: "", buyerNoTaxId: false } }) : undefined);
    render(<EditBillingNotePage />);
    await screen.findByTestId("billing-banner");
    await waitFor(() => expect(screen.getByLabelText("ผู้ขาย")).toHaveTextContent("สมหญิง ขายเก่ง"));
    expect(screen.getByRole("checkbox", { name: "ลูกค้าไม่มีเลขผู้เสียภาษี" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "บันทึกการแก้ไข" }));
    const problem = await screen.findByText(/กรุณาใส่เลขประจำตัวผู้เสียภาษีของลูกค้า/, { selector: "[data-field-error]" });
    expect(problem.id).toBe("inv-buyerTaxId-error");
    expect(screen.getByLabelText("เลขประจำตัวผู้เสียภาษี")).toHaveAttribute("aria-invalid", "true");
    expect(calls(NOTE_PATH, "PUT")).toHaveLength(0);
    fireEvent.click(screen.getByRole("checkbox", { name: "ลูกค้าไม่มีเลขผู้เสียภาษี" }));
    fireEvent.click(screen.getByRole("button", { name: "บันทึกการแก้ไข" }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/accounting/billing-notes/bn1"));
    expect(bodyOf(NOTE_PATH, "PUT")).toMatchObject({ buyerTaxId: "", buyerNoTaxId: true });
  });

  it("a note with NO invoice made from it edits everything, as before — no banner, nothing disabled", async () => {
    override = (path, init) => (path === NOTE_PATH && (init?.method ?? "GET") === "GET" ? json(DETAIL) : undefined);
    render(<EditBillingNotePage />);
    await screen.findByTestId("billing-banner");
    await waitFor(() => expect(screen.getByLabelText("ผู้ขาย")).toHaveTextContent("สมหญิง ขายเก่ง"));
    expect(screen.queryByTestId("billing-locked-banner")).not.toBeInTheDocument();
    expect(screen.getByLabelText(/ชื่อลูกค้าที่พิมพ์ในเอกสาร/)).toBeEnabled();
    expect(screen.getByLabelText("เครดิต (วัน)")).toBeEnabled();
    expect(screen.getByLabelText("ชื่อรายการที่ 1")).toBeEnabled();
    expect(document.getElementById("inv-line-0-wht")).toBeEnabled();
    expect(screen.getByRole("button", { name: "+ เพิ่มรายการ" })).toBeEnabled();
    expect(document.getElementById("inv-priceMode")).toBeEnabled();
  });
});

// ── The invoice's page ────────────────────────────────────────────────────────
describe("an invoice made from a billing note — its page says so", () => {
  const ISSUED = {
    id: "inv1", docType: "INV", docNo: "INV2026120005", status: "issued", source: "internal", isTaxInvoice: true,
    issueDate: "2026-12-09", dueDate: "2027-01-23", creditDays: 45, companyId: "co1", customerId: "c1", salespersonId: "sp2",
    buyerName: "บริษัท เอ จำกัด", buyerAddress: "1 ถนนงามวงศ์วาน", buyerTaxId: "0107537000114", buyerBranch: "00000",
    priceMode: "inclusive", vatRate: 7, subtotalSatang: 250000, discountSatang: 10000, depositSatang: 0, vatBaseSatang: 224299,
    vatSatang: 15701, totalSatang: 240000, paidSatang: 0, customerPoNo: "", projectName: "", note: "",
    salesRecordId: "sale-9", issuedAt: "2026-12-09T03:00:00.000Z", issuedBy: "admin", createdBy: "admin", updatedAt: "t1", relatedDocId: "bn1",
    lines: [{ lineType: "goods", productId: "", name: "เครื่องชั่ง", qty: 2, unit: "เครื่อง", unitPriceSatang: 100000, discountSatang: 0, amountSatang: 200000, isMachine: false, serials: "", warrantyMonths: null }],
  };
  const DRAFT = { ...ISSUED, id: "inv2", docNo: null, status: "draft", salesRecordId: null, issuedAt: null, issuedBy: null };
  const IMPACT_INV = { status: "issued", docNo: "INV2026120005", isLatestNumber: true, livePayments: 0, dependentDocs: 0, sale: null, machines: { total: 0, withHistory: 0 }, blockedReason: null };
  const FROM = { id: "bn1", docNo: "BN2026120001" };
  const serve = (doc: Record<string, unknown>, extra: Record<string, unknown>) => {
    override = (path) => (path === `/api/accounting/documents/${doc.id}` ? json({ document: doc, seller: SELLER, impact: IMPACT_INV, ...extra }) : undefined);
  };

  it("an ISSUED invoice: 'สร้างจากใบวางบิล BN… →' linking to the note, like the PO box", async () => {
    params = { id: "inv1" };
    serve(ISSUED, { fromBillingNote: FROM });
    render(<InvoiceDocumentPage />);
    const link = await screen.findByTestId("invoice-from-billing");
    expect(link).toHaveTextContent("สร้างจากใบวางบิล BN2026120001 →");
    expect(link.closest("a") ?? link).toHaveAttribute("href", "/accounting/billing-notes/bn1");
  });

  it("a DRAFT: the same link in a small box above the editor — and the editor is there", async () => {
    params = { id: "inv2" };
    serve(DRAFT, { fromBillingNote: FROM });
    render(<InvoiceDocumentPage />);
    const link = await screen.findByTestId("invoice-from-billing");
    expect(link).toHaveTextContent("สร้างจากใบวางบิล BN2026120001 →");
    expect(link.closest("a") ?? link).toHaveAttribute("href", "/accounting/billing-notes/bn1");
    expect(screen.getByRole("button", { name: "บันทึกร่าง" })).toBeInTheDocument();
    // The editor of a saved draft is not the one that opened from the note: no banner.
    expect(screen.queryByTestId("from-billing-banner")).not.toBeInTheDocument();
  });

  it("an invoice with no link says nothing about a billing note", async () => {
    params = { id: "inv1" };
    serve({ ...ISSUED, relatedDocId: null }, {});
    render(<InvoiceDocumentPage />);
    await screen.findByText("INV2026120005", { selector: "span.font-bold" });
    expect(screen.queryByTestId("invoice-from-billing")).not.toBeInTheDocument();
  });

  it("saving the draft later is a PUT — it never sends billingNoteId again", async () => {
    params = { id: "inv2" };
    serve(DRAFT, { fromBillingNote: FROM });
    render(<InvoiceDocumentPage />);
    await screen.findByTestId("invoice-from-billing");
    fireEvent.click(screen.getByRole("button", { name: "บันทึกร่าง" }));
    await waitFor(() => expect(calls("/api/accounting/documents/inv2", "PUT")).toHaveLength(1));
    expect(bodyOf("/api/accounting/documents/inv2", "PUT")).not.toHaveProperty("billingNoteId");
    expect(calls("/api/accounting/documents", "POST")).toHaveLength(0);
  });
});
