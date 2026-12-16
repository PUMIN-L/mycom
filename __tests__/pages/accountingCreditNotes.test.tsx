/**
 * Credit notes, voiding and refunds (step 8), through the real pages:
 *  • writing one: the invoice's own lines picked and cut back, why, the values
 *    the paper prints, and the number it will get — nothing sent while
 *    something is wrong;
 *  • one credit note: the paper (§86/10), voided with a reason and the password;
 *  • the invoice: what credit notes took off, what is due back to the
 *    customer and recording that refund, voiding the invoice itself;
 *  • the list, receivables' money due back, a refund in the payments panel.
 */
import { render, screen, fireEvent, waitFor, within, act } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { describeSignatureOnPage } from "../helpers/signatureOnPage";

const router = { push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() };
let params: Record<string, string> = {};
let search = new URLSearchParams();
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => "/accounting/credit-notes",
  useSearchParams: () => search,
  useParams: () => params,
}));

import NewCreditNotePage from "@/app/accounting/credit-notes/new/page";
import CreditNotePage from "@/app/accounting/credit-notes/[id]/page";
import CreditNoteListPage from "@/app/accounting/credit-notes/page";
import InvoiceDocumentPage from "@/app/accounting/invoices/[id]/page";
import ReceivablesPage from "@/app/accounting/receivables/page";

const SELLER = { name: "บริษัท โปรฟิน แล็บ จำกัด", address: "93 นนทบุรี", taxId: "0107537000114", branchCode: "00000", phone: "", email: "" };
const BANK = { id: "b1", bankName: "กสิกรไทย", accountNo: "123-4-56789-0", accountName: "บจก. โปรฟิน แล็บ", isActive: true, sortOrder: 0 };
const SETTINGS = { seller: SELLER, sellerVersionId: "v1", vatRate: 7, creditDays: 30, bankAccounts: [BANK] };
const LINE = { lineType: "goods", productId: "p1", name: "เครื่องวัดความดัน", qty: 2, unit: "เครื่อง", unitPriceSatang: 100000, discountSatang: 0, amountSatang: 200000, isMachine: false, serials: "", warrantyMonths: null };
/** 2 machines at 1,000.00 + VAT 7% = 2,140.00 — the tax invoice, paid in full. */
const INVOICE = {
  id: "inv1", docType: "INV", docNo: "INV2026110001", status: "issued", source: "internal", externalNote: "", isTaxInvoice: true,
  issueDate: "2026-11-01", dueDate: "2026-12-01", creditDays: 30, companyId: "co1", customerId: "c1", salespersonId: "",
  buyerName: "บริษัท เอ จำกัด", buyerAddress: "1 ถนนงามวงศ์วาน", buyerTaxId: "0105555000001", buyerBranch: "00000",
  priceMode: "exclusive", vatRate: 7, subtotalSatang: 200000, discountSatang: 0, depositSatang: 0, vatBaseSatang: 200000,
  vatSatang: 14000, totalSatang: 214000, paidSatang: 214000, creditedSatang: 0, customerPoNo: "", projectName: "", note: "", salesRecordId: "sale-1",
  relatedDocId: null, issuedAt: "2026-11-01T03:00:00.000Z", issuedBy: "admin", createdBy: "admin", updatedAt: "t1", voidReason: null,
  lines: [LINE],
};
const CREDIT = { issueDate: "2026-11-01", isTaxInvoice: true, priceMode: "exclusive", vatRate: 7, totalSatang: 214000, vatSatang: 14000, vatBaseSatang: 200000, creditedSatang: 0, creditedBaseSatang: 0, debitedSatang: 0, debitedBaseSatang: 0, paidSatang: 214000 };
const IMPACT = { status: "issued", docNo: "INV2026110001", isLatestNumber: true, livePayments: 0, dependentDocs: 0, sale: null, machines: { total: 0, withHistory: 0 }, blockedReason: null };
const CN = {
  id: "cn1", docType: "CN", docNo: "CN2026110001", status: "issued", isTaxInvoice: true, issueDate: "2026-11-19", buyerName: "บริษัท เอ จำกัด",
  buyerAddress: "1 ถนนงามวงศ์วาน", buyerTaxId: "0105555000001", buyerBranch: "00000", priceMode: "exclusive", vatRate: 7, refValueSatang: 200000,
  discountSatang: 0, vatBaseSatang: 100000, vatSatang: 7000, totalSatang: 107000, projectName: "เทสโปรเจค", remark: "",
  note: "รับคืนสินค้า เนื่องจากชำรุดเสียหาย / ไม่ตรงตามตัวอย่างหรือคำพรรณนา — เครื่อง 1 เครื่อง",
  relatedDocId: "inv1", voidReason: null, voidedAt: null, lines: [{ ...LINE, qty: 1, amountSatang: 100000 }],
};
const CN_IMPACT = { ...IMPACT, docNo: "CN2026110001", sale: { id: "credit-sale-1", costSatang: 0, sharedWithOtherDocs: false } };
/** The invoice it lowers (INV2026110001 of 1 Nov, 30 days of credit) and what its paper needs of the document: ผู้ขาย and the customer's usual rate. */
const CREDIT_OF = { id: "inv1", docNo: "INV2026110001", issueDate: "2026-11-01", isTaxInvoice: true, creditDays: 30 };
const PAPER = { salespersonName: "Pumin Lomwong", whtPercent: 0 };
const CONTEXT = { outstandingSatang: 0, serviceBaseSatang: 0, defaultWhtPercent: 0, receiptIsTaxInvoice: false };

const json = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body });
let override: ((path: string, init?: RequestInit) => unknown) | null;
let fetchMock: ReturnType<typeof vi.fn>;
const calls = (path: string, method = "GET") =>
  fetchMock.mock.calls.filter(([u, i]) => new URL(String(u), "http://localhost").pathname === path && ((i as RequestInit | undefined)?.method ?? "GET") === method);
const bodyOf = (path: string, method: string) => JSON.parse(String((calls(path, method)[0][1] as RequestInit).body));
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
      case "/api/accounting/credit-notes/context": return json({ invoice: INVOICE, credit: CREDIT, creditNotes: [], refundDueSatang: 0 });
      case "/api/accounting/documents/next-number": return json({ docNo: "CN2026110001" });
      case "/api/accounting/credit-notes": return init?.method === "POST" ? json({ id: "cn1" }, 201) : json([]);
      case "/api/accounting/documents/cn1": return json({ document: CN, seller: SELLER, impact: CN_IMPACT, paper: PAPER, creditOf: CREDIT_OF });
      case "/api/accounting/documents/inv1": return json({ document: INVOICE, seller: SELLER, impact: IMPACT });
      case "/api/accounting/documents/inv1/payments": return json({ payments: [], ...CONTEXT });
      default: return json([]);
    }
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("writing a credit note", () => {
  beforeEach(() => {
    search = new URLSearchParams("invoice=inv1");
  });
  async function loaded() {
    render(<NewCreditNotePage />);
    return screen.findByRole("button", { name: "+ เครื่องวัดความดัน (2 เครื่อง)" });
  }

  it("takes a line from the invoice, cut back to what came back, and shows the values the paper prints", async () => {
    fireEvent.click(await loaded());
    expect(calls("/api/accounting/credit-notes/context")[0][0]).toContain("invoice=inv1");
    fireEvent.change(screen.getByLabelText("จำนวนรายการที่ 1"), { target: { value: "1" } });
    const values = screen.getByTestId("credit-values");
    expect(values).toHaveTextContent("มูลค่าตามใบกำกับภาษีเดิม2,000.00");
    expect(values).toHaveTextContent("มูลค่าที่ถูกต้อง1,000.00");
    expect(values).toHaveTextContent("ผลต่าง1,000.00");
    expect(values).toHaveTextContent("ภาษีมูลค่าเพิ่ม 7%70.00");
    expect(values).toHaveTextContent("รวมลดหนี้ทั้งสิ้น1,070.00");
    // Paid in full already: the customer will be owed this back.
    expect(screen.getByText(/ลูกค้าจ่ายเกิน 1,070.00 บาท/)).toBeInTheDocument();
  });

  it("issues it after saying the number it will get — then opens it", async () => {
    fireEvent.click(await loaded());
    fireEvent.change(screen.getByLabelText("จำนวนรายการที่ 1"), { target: { value: "1" } });
    fireEvent.change(screen.getByLabelText(/รายละเอียดเพิ่ม/), { target: { value: "เครื่อง 1 เครื่อง" } });
    fireEvent.click(screen.getByRole("button", { name: "ออกใบลดหนี้" }));
    const dialog = screen.getByRole("dialog", { name: "ออกใบลดหนี้?" });
    expect(await within(dialog).findByText("CN2026110001")).toBeInTheDocument();
    expect(calls("/api/accounting/documents/next-number")[0][0]).toContain("type=CN");
    fireEvent.click(within(dialog).getByRole("button", { name: "ยืนยันออกใบลดหนี้" }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/accounting/credit-notes/cn1"));
    expect(bodyOf("/api/accounting/credit-notes", "POST")).toEqual({
      invoiceId: "inv1",
      issueDate: "2026-11-19",
      reason: "รับคืนสินค้า เนื่องจากชำรุดเสียหาย / ไม่ตรงตามตัวอย่างหรือคำพรรณนา — เครื่อง 1 เครื่อง",
      remark: "",
      lines: [{ lineType: "goods", productId: "p1", name: "เครื่องวัดความดัน", description: "", qty: 1, unit: "เครื่อง", unitPriceSatang: 100000, discountSatang: 0, isMachine: false, serials: "", warrantyMonths: null }],
    });
  });

  // v63: a line's description (the second line under its name on the paper) and the หมายเหตุ under the reason.
  describe("the description under each item, and the หมายเหตุ", () => {
    const DESCRIBED = "เครื่อง Thickness\n0.001 ความละเอียด";
    const withDescribedInvoice = () => {
      override = (path) =>
        path === "/api/accounting/credit-notes/context"
          ? json({ invoice: { ...INVOICE, lines: [{ ...LINE, description: DESCRIBED }] }, credit: CREDIT, creditNotes: [], refundDueSatang: 0 })
          : undefined;
    };

    it("a line taken from the invoice starts with that invoice line's description, line break and all", async () => {
      withDescribedInvoice();
      fireEvent.click(await loaded());
      const box = screen.getByLabelText("คำอธิบายรายการที่ 1");
      expect(box).toHaveValue(DESCRIBED);
      expect(box).toHaveAttribute("maxlength", "1000");
      expect(box).toHaveAttribute("placeholder", "คำอธิบาย (บรรทัดใต้ชื่อ — ไม่บังคับ)");
    });

    it("an invoice line that has none starts with an empty one; a line typed in starts empty too", async () => {
      fireEvent.click(await loaded());
      expect(screen.getByLabelText("คำอธิบายรายการที่ 1")).toHaveValue("");
      fireEvent.click(screen.getByRole("button", { name: "+ พิมพ์รายการเอง (ลดราคา)" }));
      expect(screen.getByLabelText("คำอธิบายรายการที่ 2")).toHaveValue("");
    });

    it("sends the description as edited, and the หมายเหตุ — trimmed — beside the reason", async () => {
      withDescribedInvoice();
      fireEvent.click(await loaded());
      fireEvent.change(screen.getByLabelText("จำนวนรายการที่ 1"), { target: { value: "1" } });
      fireEvent.change(screen.getByLabelText("คำอธิบายรายการที่ 1"), { target: { value: "  เครื่อง Thickness รุ่นใหม่  " } });
      fireEvent.change(screen.getByLabelText("หมายเหตุ (ไม่บังคับ)"), { target: { value: "  ส่งคืนทางไปรษณีย์  " } });
      fireEvent.click(screen.getByRole("button", { name: "ออกใบลดหนี้" }));
      fireEvent.click(within(screen.getByRole("dialog", { name: "ออกใบลดหนี้?" })).getByRole("button", { name: "ยืนยันออกใบลดหนี้" }));
      await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/accounting/credit-notes/cn1"));
      const body = bodyOf("/api/accounting/credit-notes", "POST");
      expect(body.lines[0].description).toBe("เครื่อง Thickness รุ่นใหม่");
      expect(body.remark).toBe("ส่งคืนทางไปรษณีย์");
      // The reason is its own: the หมายเหตุ is never folded into it.
      expect(body.reason).toBe("รับคืนสินค้า เนื่องจากชำรุดเสียหาย / ไม่ตรงตามตัวอย่างหรือคำพรรณนา");
    });

    it("sends the invoice line's description as it came when nothing was changed", async () => {
      withDescribedInvoice();
      fireEvent.click(await loaded());
      fireEvent.click(screen.getByRole("button", { name: "ออกใบลดหนี้" }));
      fireEvent.click(within(screen.getByRole("dialog", { name: "ออกใบลดหนี้?" })).getByRole("button", { name: "ยืนยันออกใบลดหนี้" }));
      await waitFor(() => expect(router.replace).toHaveBeenCalled());
      expect(bodyOf("/api/accounting/credit-notes", "POST").lines[0].description).toBe(DESCRIBED);
    });

    it("the หมายเหตุ box sits under the reason, says where it prints, and holds up to 1,000 characters", async () => {
      await loaded();
      const box = screen.getByLabelText("หมายเหตุ (ไม่บังคับ)");
      expect(box.id).toBe("credit-remark");
      expect(box.tagName).toBe("TEXTAREA");
      expect(box).toHaveAttribute("maxlength", "1000");
      expect(screen.getByText("พิมพ์ใต้สาเหตุในใบลดหนี้")).toBeInTheDocument();
      // After the reason's own box ("รายละเอียดเพิ่ม"), in the same section.
      const detail = screen.getByLabelText(/รายละเอียดเพิ่ม/);
      expect(detail.compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it("a หมายเหตุ that is too long stops it, and says so under the box", async () => {
      fireEvent.click(await loaded());
      fireEvent.change(screen.getByLabelText("หมายเหตุ (ไม่บังคับ)"), { target: { value: "ก".repeat(1001) } });
      fireEvent.click(screen.getByRole("button", { name: "ออกใบลดหนี้" }));
      expect(screen.getByText("หมายเหตุยาวเกิน 1000 ตัวอักษร")).toBeInTheDocument();
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(calls("/api/accounting/credit-notes", "POST")).toHaveLength(0);
    });

    it("an empty หมายเหตุ is no problem — and says nothing under the box", async () => {
      fireEvent.click(await loaded());
      fireEvent.click(screen.getByRole("button", { name: "ออกใบลดหนี้" }));
      expect(screen.getByRole("dialog", { name: "ออกใบลดหนี้?" })).toBeInTheDocument();
      expect(screen.queryByText(/หมายเหตุยาวเกิน/)).not.toBeInTheDocument();
    });
  });

  // v64 — the debit note adds to the original invoice (owner 2026-12-11): what is left to credit counts it.
  describe("when the invoice has debit notes", () => {
    const withDebited = (over: Record<string, unknown>) => {
      override = (path) =>
        path === "/api/accounting/credit-notes/context"
          ? json({ invoice: INVOICE, credit: { ...CREDIT, ...over }, creditNotes: [], refundDueSatang: 0 })
          : undefined;
    };
    const summary = () => screen.getByRole("region", { name: "ใบแจ้งหนี้ที่ลดหนี้" });

    it("'ลดได้ไม่เกิน' is the total less credit notes PLUS debit notes: 2,140.00 + 1,070.00 = 3,210.00", async () => {
      withDebited({ debitedSatang: 107000, debitedBaseSatang: 100000 });
      await loaded();
      expect(screen.getByText("ลดได้ไม่เกิน 3,210.00 บาท")).toBeInTheDocument();
    });

    it("counts earlier credit notes and debit notes together: 2,140.00 − 535.00 + 1,070.00 = 2,675.00", async () => {
      withDebited({ creditedSatang: 53500, creditedBaseSatang: 50000, debitedSatang: 107000, debitedBaseSatang: 100000 });
      await loaded();
      expect(screen.getByText("ลดได้ไม่เกิน 2,675.00 บาท")).toBeInTheDocument();
    });

    it("the same limit stops a credit note past it, and lets one up to it", async () => {
      withDebited({ debitedSatang: 107000, debitedBaseSatang: 100000, paidSatang: 0 });
      fireEvent.click(await loaded());
      fireEvent.click(screen.getByRole("button", { name: "+ เครื่องวัดความดัน (2 เครื่อง)" }));
      // 2 × 1,000.00 twice = 4,280.00 > 3,210.00 left.
      fireEvent.click(screen.getByRole("button", { name: "ออกใบลดหนี้" }));
      expect(screen.getByText("ลดหนี้เกินมูลค่าที่เหลือของใบแจ้งหนี้ — เหลือ 3,210.00 บาท")).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "ลบรายการที่ 2" }));
      expect(screen.queryByText(/ลดหนี้เกินมูลค่าที่เหลือ/)).not.toBeInTheDocument();
    });

    it("the summary line says 'เพิ่มหนี้แล้ว' with the amount — beside 'ลดหนี้ไปแล้ว' — and what is owed counts it", async () => {
      withDebited({ creditedSatang: 53500, creditedBaseSatang: 50000, debitedSatang: 107000, debitedBaseSatang: 100000 });
      await loaded();
      // 2,140.00 − 535.00 + 1,070.00 = 2,675.00 owed less 2,140.00 paid = 535.00.
      expect(summary()).toHaveTextContent("ยอดรวม 2,140.00 บาท · ลดหนี้ไปแล้ว 535.00 · เพิ่มหนี้แล้ว 1,070.00 · รับชำระแล้ว 2,140.00 · ค้าง 535.00");
    });

    it("says nothing of it when there is no debit note — the line is as it was", async () => {
      await loaded();
      expect(summary()).not.toHaveTextContent("เพิ่มหนี้แล้ว");
      expect(summary()).toHaveTextContent("ยอดรวม 2,140.00 บาท · รับชำระแล้ว 2,140.00 · ค้าง 0.00");
    });

    it("the original value the paper will print is the invoice as it stands, debit notes included", async () => {
      withDebited({ debitedSatang: 107000, debitedBaseSatang: 100000 });
      fireEvent.click(await loaded());
      fireEvent.change(screen.getByLabelText("จำนวนรายการที่ 1"), { target: { value: "1" } });
      const values = screen.getByTestId("credit-values");
      expect(values).toHaveTextContent("มูลค่าตามใบกำกับภาษีเดิม3,000.00");
      expect(values).toHaveTextContent("มูลค่าที่ถูกต้อง2,000.00");
      expect(values).toHaveTextContent("ผลต่าง1,000.00");
    });
  });

  it("sends nothing with no line, no reason, or more than the invoice has left", async () => {
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: "ออกใบลดหนี้" }));
    expect(screen.getByText("กรุณาเพิ่มรายการที่ลดหนี้อย่างน้อย 1 รายการ")).toBeInTheDocument();
    choose("credit-reasonCase", "อื่น ๆ (ระบุเอง)");
    expect(screen.getByText("กรุณาระบุเหตุที่ลดหนี้")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("ระบุเหตุที่ลดหนี้"), { target: { value: "คิดราคาผิด" } });
    fireEvent.click(screen.getByRole("button", { name: "+ เครื่องวัดความดัน (2 เครื่อง)" }));
    fireEvent.click(screen.getByRole("button", { name: "+ เครื่องวัดความดัน (2 เครื่อง)" }));
    expect(screen.getByText("ลดหนี้เกินมูลค่าที่เหลือของใบแจ้งหนี้ — เหลือ 2,140.00 บาท")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "ออกใบลดหนี้" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "ลบรายการที่ 2" }));
    expect(screen.queryByText(/ลดหนี้เกินมูลค่าที่เหลือ/)).not.toBeInTheDocument();
    expect(calls("/api/accounting/credit-notes", "POST")).toHaveLength(0);
  });

  it("says what the server refused, and stays on the form", async () => {
    override = (path, init) => (path === "/api/accounting/credit-notes" && init?.method === "POST" ? json({ error: "ใบแจ้งหนี้นี้เปลี่ยนไปแล้ว — กรุณาเปิดหน้านี้ใหม่" }, 409) : undefined);
    fireEvent.click(await loaded());
    fireEvent.click(screen.getByRole("button", { name: "ออกใบลดหนี้" }));
    fireEvent.click(within(screen.getByRole("dialog", { name: "ออกใบลดหนี้?" })).getByRole("button", { name: "ยืนยันออกใบลดหนี้" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("ใบแจ้งหนี้นี้เปลี่ยนไปแล้ว — กรุณาเปิดหน้านี้ใหม่");
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("asks for an invoice when none was named, loading nothing", async () => {
    search = new URLSearchParams();
    render(<NewCreditNotePage />);
    expect(await screen.findByRole("alert")).toHaveTextContent("ไม่ได้ระบุใบแจ้งหนี้");
    expect(calls("/api/accounting/credit-notes/context")).toHaveLength(0);
  });
});

describe("one credit note", () => {
  beforeEach(() => {
    params = { id: "cn1" };
  });

  /** The totals' amounts of the paper's original copy, by row. */
  const totalsOf = (root: HTMLElement) =>
    Object.fromEntries([...root.querySelectorAll<HTMLElement>('[data-testid="credit-paper-totals"] [data-row]')].map((r) => [r.getAttribute("data-row"), r.querySelector("[data-amount]")?.textContent ?? null]));

  it("prints what §86/10 asks, on the FlowAccount-style paper: the invoice it lowers, the original, correct and difference values, the VAT on it, and why", async () => {
    render(<CreditNotePage />);
    const original = await screen.findByTestId("credit-copy-original");
    // A tax credit note: the title says so.
    expect(within(original).getByText("ใบลดหนี้/ใบกำกับภาษี")).toBeInTheDocument();
    expect(totalsOf(original)).toEqual({
      original: "2,000.00", correct: "1,000.00", difference: "1,000.00", gap: null,
      subtotal: "1,000.00", exempt: "0.00", taxable: "1,000.00", vat: "70.00", grand: "1,070.00", wht: "0.00", payable: "1,070.00",
    });
    expect(original).toHaveTextContent("สาเหตุ: รับคืนสินค้า เนื่องจากชำรุดเสียหาย");
    // The invoice it lowers — its number and date — in the details box; the page's own panel still links to it.
    expect(within(original).getByText("อ้างอิง", { selector: "dt" }).nextElementSibling).toHaveTextContent("INV2026110001 (01/11/2026)");
    expect(screen.getByRole("link", { name: "INV2026110001" })).toHaveAttribute("href", "/accounting/invoices/inv1");
    // The old paper's two lines are gone.
    expect(screen.queryByTestId("credit-paper-values")).not.toBeInTheDocument();
    expect(screen.queryByTestId("credit-paper-reason")).not.toBeInTheDocument();
  });

  it("the paper takes ผู้ขาย from the answer's paper, and เครดิต / ครบกำหนด from the invoice's credit days counted from the credit note's own date", async () => {
    render(<CreditNotePage />);
    const original = within(await screen.findByTestId("credit-copy-original"));
    const detail = (label: string) => original.getByText(label, { selector: "dt" }).nextElementSibling;
    expect(detail("ผู้ขาย")).toHaveTextContent("Pumin Lomwong");
    expect(detail("เครดิต")).toHaveTextContent("30 วัน");
    // 30 days from 19 Nov 2026 (the credit note's date), not from the invoice's 1 Nov.
    expect(detail("ครบกำหนด")).toHaveTextContent("19/12/2026");
    expect(detail("เลขที่")).toHaveTextContent("CN2026110001");
    expect(detail("วันที่")).toHaveTextContent("19/11/2026");
    expect(detail("ชื่องาน")).toHaveTextContent("เทสโปรเจค");
  });

  it("the customer's usual withholding rate (the answer's paper) comes off the services: 3 % of 1,000.00 is 30.00", async () => {
    override = (path) =>
      path === "/api/accounting/documents/cn1"
        ? json({ document: { ...CN, lines: [{ ...LINE, lineType: "service", qty: 1, amountSatang: 100000 }] }, seller: SELLER, impact: CN_IMPACT, paper: { ...PAPER, whtPercent: 3 }, creditOf: CREDIT_OF })
        : undefined;
    render(<CreditNotePage />);
    const totals = totalsOf(await screen.findByTestId("credit-copy-original"));
    expect(totals.wht).toBe("30.00");
    expect(totals.payable).toBe("1,040.00");
  });

  it("an older answer with no paper and no invoice: ผู้ขาย —, อ้างอิง —, เครดิต — — and nothing withheld", async () => {
    override = (path) => (path === "/api/accounting/documents/cn1" ? json({ document: CN, seller: SELLER, impact: CN_IMPACT }) : undefined);
    render(<CreditNotePage />);
    const original = within(await screen.findByTestId("credit-copy-original"));
    for (const label of ["ผู้ขาย", "อ้างอิง", "เครดิต", "ครบกำหนด"]) expect(original.getByText(label, { selector: "dt" }).nextElementSibling!.textContent, label).toBe("—");
    expect(totalsOf(await screen.findByTestId("credit-copy-original")).wht).toBe("0.00");
  });

  it("the หมายเหตุ the credit note was written with prints under the reason, after an empty line", async () => {
    override = (path) => (path === "/api/accounting/documents/cn1" ? json({ document: { ...CN, remark: "ส่งคืนทางไปรษณีย์" }, seller: SELLER, impact: CN_IMPACT, paper: PAPER, creditOf: CREDIT_OF }) : undefined);
    render(<CreditNotePage />);
    const original = await screen.findByTestId("credit-copy-original");
    expect(original.querySelector(".bn-note p.whitespace-pre-line")!.textContent).toBe(`สาเหตุ: ${CN.note}\n\nส่งคืนทางไปรษณีย์`);
  });

  it("is a wide page, like the invoice's, the receipt's and the billing note's", async () => {
    const { container } = render(<CreditNotePage />);
    await screen.findByTestId("credit-copy-original");
    expect(container.querySelector('[class*="max-w-[100rem]"]')).not.toBeNull();
  });

  describe("printing — ONE button, both copies in one file, named {our company}_{number}_{customer}_{ชื่องาน}", () => {
    const PAGE_TITLE = "หน้าใบลดหนี้";
    const FILE = "บริษัท โปรฟิน แล็บ จำกัด_CN2026110001_บริษัท เอ จำกัด_เทสโปรเจค";
    let titleAtPrint: string[];
    let printSpy: ReturnType<typeof vi.spyOn>;
    beforeEach(() => {
      document.title = PAGE_TITLE;
      titleAtPrint = [];
      printSpy = vi.spyOn(window, "print").mockImplementation(() => { titleAtPrint.push(document.title); });
    });
    afterEach(() => {
      printSpy.mockRestore();
    });
    const printButton = () => screen.findByRole("button", { name: "พิมพ์ / บันทึก PDF" });

    it("ONE button — พิมพ์ / บันทึก PDF, saying ต้นฉบับ + สำเนา come in one file — replaces the two (พิมพ์ต้นฉบับ / พิมพ์สำเนา)", async () => {
      render(<CreditNotePage />);
      const button = await printButton();
      expect(button).toHaveAttribute("title", "ต้นฉบับ + สำเนา ในไฟล์เดียว");
      // The same colours as the first of the two was.
      expect(button.className).toContain("w-full");
      expect(button.className).toContain("bg-sky-600");
      expect(screen.queryByRole("button", { name: "พิมพ์ต้นฉบับ" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "พิมพ์สำเนา" })).not.toBeInTheDocument();
      expect(screen.getAllByRole("button", { name: /พิมพ์/ })).toHaveLength(1);
      const hint = screen.getByText("ได้ต้นฉบับ + สำเนาในไฟล์เดียว — เลือกเครื่องพิมพ์ «Save as PDF» เพื่อบันทึกเป็นไฟล์ PDF");
      expect(hint.className).toContain("text-xs");
      // The old hint is gone, and there is no copy label to switch.
      expect(screen.queryByText("เลือกเครื่องพิมพ์ «Save as PDF» เพื่อบันทึกเป็นไฟล์ PDF")).not.toBeInTheDocument();
      expect(screen.queryByText("(สำเนา)")).not.toBeInTheDocument();
    });

    it("prints once; the file is named while print() runs, and the page's title is put back at afterprint", async () => {
      render(<CreditNotePage />);
      fireEvent.click(await printButton());
      expect(printSpy).toHaveBeenCalledTimes(1);
      expect(titleAtPrint).toEqual([FILE]);
      window.dispatchEvent(new Event("afterprint"));
      expect(document.title).toBe(PAGE_TITLE);
    });

    it("a blank ชื่องาน is left out of the name", async () => {
      override = (path) => (path === "/api/accounting/documents/cn1" ? json({ document: { ...CN, projectName: "" }, seller: SELLER, impact: CN_IMPACT, paper: PAPER, creditOf: CREDIT_OF }) : undefined);
      render(<CreditNotePage />);
      fireEvent.click(await printButton());
      expect(titleAtPrint).toEqual(["บริษัท โปรฟิน แล็บ จำกัด_CN2026110001_บริษัท เอ จำกัด"]);
    });

    it("the paper's font still arriving: the button waits for it (the sheets are cut from the real font), THEN prints — once, the file already named", async () => {
      render(<CreditNotePage />);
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
      render(<CreditNotePage />);
      await printButton();
      expect(document.title).toBe(PAGE_TITLE);
      window.dispatchEvent(new Event("beforeprint"));
      expect(document.title).toBe(FILE);
      window.dispatchEvent(new Event("afterprint"));
      expect(document.title).toBe(PAGE_TITLE);
    });

    it("leaving the page during a print gives the title back, and the listeners go", async () => {
      const { unmount } = render(<CreditNotePage />);
      await printButton();
      window.dispatchEvent(new Event("beforeprint"));
      expect(document.title).toBe(FILE);
      unmount();
      expect(document.title).toBe(PAGE_TITLE);
      window.dispatchEvent(new Event("beforeprint"));
      expect(document.title).toBe(PAGE_TITLE);
    });

    it("a voided credit note still prints — stamped ยกเลิก on both copies", async () => {
      override = (path) => (path === "/api/accounting/documents/cn1" ? json({ document: { ...CN, status: "void", voidReason: "ออกผิดใบ", voidedAt: "2026-11-19T05:00:00.000Z" }, seller: SELLER, impact: CN_IMPACT, paper: PAPER, creditOf: CREDIT_OF }) : undefined);
      render(<CreditNotePage />);
      fireEvent.click(await printButton());
      expect(printSpy).toHaveBeenCalledTimes(1);
      expect(screen.getAllByTestId("credit-void-mark")).toHaveLength(2);
    });
  });

  it("is voided with a reason and the password", async () => {
    render(<CreditNotePage />);
    fireEvent.click(await screen.findByRole("button", { name: "ยกเลิกใบลดหนี้" }));
    const dialog = screen.getByRole("dialog", { name: "ยกเลิกใบลดหนี้ CN2026110001?" });
    expect(within(dialog).getByText(/ยอด 1,070.00 บาท กลับเป็นยอดของใบแจ้งหนี้ INV2026110001/)).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText(/รหัสผ่าน/), { target: { value: "pw" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "ยกเลิกเอกสาร" }));
    expect(await within(dialog).findByText("กรุณาบอกเหตุผลที่ยกเลิก")).toBeInTheDocument();
    expect(calls("/api/accounting/credit-notes/cn1/void", "POST")).toHaveLength(0);
    fireEvent.change(within(dialog).getByLabelText(/เหตุผลที่ยกเลิก/), { target: { value: "ออกผิดใบ" } });
    fireEvent.change(within(dialog).getByLabelText(/รหัสผ่าน/), { target: { value: "pw" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "ยกเลิกเอกสาร" }));
    await waitFor(() => expect(calls("/api/accounting/credit-notes/cn1/void", "POST")).toHaveLength(1));
    expect(bodyOf("/api/accounting/credit-notes/cn1/void", "POST")).toEqual({ reason: "ออกผิดใบ", password: "pw" });
  });

  it("a voided one says so, with its reason, and cannot be voided again", async () => {
    override = (path) => (path === "/api/accounting/documents/cn1" ? json({ document: { ...CN, status: "void", voidReason: "ออกผิดใบ", voidedAt: "2026-11-19T05:00:00.000Z" }, seller: SELLER, impact: CN_IMPACT }) : undefined);
    render(<CreditNotePage />);
    expect(await screen.findByText("เหตุผล: ออกผิดใบ")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "ยกเลิกใบลดหนี้" })).not.toBeInTheDocument();
  });

  it("deleting it says the invoice gets its value back — and that voiding is the way once the customer has it", async () => {
    render(<CreditNotePage />);
    fireEvent.click(await screen.findByRole("button", { name: "ลบเอกสาร" }));
    const dialog = screen.getByRole("dialog", { name: "ลบ CN2026110001?" });
    expect(within(dialog).getByText("ยอดที่ใบนี้ลดหนี้ไว้จะกลับเป็นยอดของใบแจ้งหนี้")).toBeInTheDocument();
    expect(within(dialog).getByText(/ให้กด ยกเลิกใบลดหนี้ แทน/)).toBeInTheDocument();
  });

  // v67, step 2 (the owner, 2026-12-15): a credit note made before the rule has neither the customer's tax id nor the tick.
  describe("the customer's tax id — a warning near the print button when there is none", () => {
    const WARNING = "เอกสารนี้ไม่มีเลขประจำตัวผู้เสียภาษีของลูกค้า — ยังพิมพ์ได้ แต่ควรตรวจก่อนส่งให้ลูกค้า";
    let printSpy: ReturnType<typeof vi.spyOn>;
    beforeEach(() => {
      printSpy = vi.spyOn(window, "print").mockImplementation(() => {});
    });
    afterEach(() => {
      printSpy.mockRestore();
    });
    const serve = (change: Record<string, unknown>) => {
      override = (path) => (path === "/api/accounting/documents/cn1" ? json({ document: { ...CN, ...change }, seller: SELLER, impact: CN_IMPACT, paper: PAPER, creditOf: CREDIT_OF }) : undefined);
    };
    const printButton = () => screen.findByRole("button", { name: "พิมพ์ / บันทึก PDF" });
    const aside = () => screen.getByRole("complementary", { name: "รายละเอียดใบลดหนี้" });

    it("neither: an amber box right above the print button — and printing still works", async () => {
      serve({ buyerTaxId: "" });
      render(<CreditNotePage />);
      const button = await printButton();
      const warning = screen.getByTestId("no-buyer-tax-id-warning");
      expect(warning).toHaveTextContent(WARNING);
      expect(warning.className).toContain("border-amber-200");
      expect(warning.className).toContain("bg-amber-50");
      // The signature picker (2026-12-16) sits between the notice and the button: notice → picker → print button.
      expect(warning.nextElementSibling).toBe(screen.getByTestId("paper-signature-picker"));
      expect(screen.getByTestId("paper-signature-picker").nextElementSibling).toBe(button);
      expect(aside().contains(warning)).toBe(true);
      expect(screen.queryByTestId("buyer-no-tax-id-note")).toBeNull();
      fireEvent.click(button);
      expect(printSpy).toHaveBeenCalledTimes(1);
    });

    it("a tax id: none of it", async () => {
      render(<CreditNotePage />);
      await printButton();
      expect(screen.queryByTestId("no-buyer-tax-id-warning")).toBeNull();
      expect(screen.queryByTestId("buyer-no-tax-id-note")).toBeNull();
    });

    it("the tick: no warning — a small grey line says it was ticked; printing works", async () => {
      serve({ buyerTaxId: "", buyerNoTaxId: true });
      render(<CreditNotePage />);
      const button = await printButton();
      expect(screen.queryByTestId("no-buyer-tax-id-warning")).toBeNull();
      const note = screen.getByTestId("buyer-no-tax-id-note");
      expect(note).toHaveTextContent("ลูกค้าไม่มีเลขผู้เสียภาษี (ติ๊กไว้ตอนออกเอกสาร)");
      expect(note.className).toContain("text-gray-500");
      expect(aside().contains(note)).toBe(true);
      fireEvent.click(button);
      expect(printSpy).toHaveBeenCalledTimes(1);
    });

    it("a voided credit note can be printed — so it has the warning too (an older answer without the tick counts as no tick)", async () => {
      serve({ buyerTaxId: " ", status: "void", voidReason: "ออกผิดใบ", voidedAt: "2026-11-19T05:00:00.000Z" });
      render(<CreditNotePage />);
      await printButton();
      expect(screen.getByTestId("no-buyer-tax-id-warning")).toBeInTheDocument();
    });
  });

  it("says so, instead of breaking, on a document that is not a credit note", async () => {
    override = (path) => (path === "/api/accounting/documents/cn1" ? json({ document: { ...CN, docType: "RE" }, seller: SELLER, impact: CN_IMPACT }) : undefined);
    render(<CreditNotePage />);
    expect(await screen.findByRole("alert")).toHaveTextContent("เอกสารนี้ไม่ใช่ใบลดหนี้");
  });
});

describe("the credit-note list", () => {
  it("shows each with the invoice it lowers and why — a voided one marked", async () => {
    override = (path, init) =>
      path === "/api/accounting/credit-notes" && !init?.method
        ? json([
            { id: "cn1", docNo: "CN2026110001", status: "issued", issueDate: "2026-11-19", buyerName: "บริษัท เอ จำกัด", totalSatang: 107000, invoiceId: "inv1", invoiceNo: "INV2026110001", reason: "รับคืนสินค้า" },
            { id: "cn2", docNo: "CN2026110002", status: "void", issueDate: "2026-11-18", buyerName: "ร้าน บี", totalSatang: 5000, invoiceId: "inv2", invoiceNo: "INV2026110002", reason: "คิดราคาผิด" },
          ])
        : undefined;
    render(<CreditNoteListPage />);
    const table = await screen.findByTestId("credit-table");
    const rows = within(table).getAllByRole("row");
    expect(rows[1]).toHaveTextContent("CN2026110001");
    expect(within(rows[1]).getByRole("link", { name: "INV2026110001" })).toHaveAttribute("href", "/accounting/invoices/inv1");
    expect(rows[1]).toHaveTextContent("1,070.00");
    expect(rows[2]).toHaveTextContent("ยกเลิก");
    expect(calls("/api/accounting/credit-notes")[0][0]).toContain("from=2026-01-01");
  });
});

describe("an invoice a credit note lowered", () => {
  beforeEach(() => {
    params = { id: "inv1" };
    override = (path, init) => {
      if (path === "/api/accounting/documents/inv1" && !init?.method) {
        return json({
          document: { ...INVOICE, creditedSatang: 107000 },
          seller: SELLER,
          impact: { ...IMPACT, livePayments: 1, dependentDocs: 1 },
          credit: { creditNotes: [{ id: "cn1", docNo: "CN2026110001", status: "issued", issueDate: "2026-11-19", totalSatang: 107000 }], refundDueSatang: 107000 },
        });
      }
      return undefined;
    };
  });

  it("shows what was credited, nothing owed, the money due back — and its credit notes", async () => {
    render(<InvoiceDocumentPage />);
    expect(await screen.findByTestId("invoice-owed")).toHaveTextContent("0.00");
    expect(screen.getByText("ลดหนี้แล้ว")).toBeInTheDocument();
    expect(screen.getByTestId("invoice-refund-due")).toHaveTextContent("1,070.00");
    expect(screen.getByRole("link", { name: "ใบลดหนี้ CN2026110001" })).toHaveAttribute("href", "/accounting/credit-notes/cn1");
    expect(screen.getByRole("link", { name: "ออกใบลดหนี้" })).toHaveAttribute("href", "/accounting/credit-notes/new?invoice=inv1");
    expect(screen.queryByRole("button", { name: "รับชำระเงิน" })).not.toBeInTheDocument();
    // A credit note hangs off it: voiding is not offered — it says why instead.
    expect(screen.queryByRole("button", { name: "ยกเลิกใบแจ้งหนี้" })).not.toBeInTheDocument();
    expect(screen.getByTestId("invoice-void-blocked")).toBeInTheDocument();
  });

  it("offers no further credit note once nothing is left to take off", async () => {
    override = (path, init) =>
      path === "/api/accounting/documents/inv1" && !init?.method
        ? json({ document: { ...INVOICE, creditedSatang: 214000 }, seller: SELLER, impact: IMPACT, credit: { creditNotes: [], refundDueSatang: 214000 } })
        : undefined;
    render(<InvoiceDocumentPage />);
    await screen.findByTestId("invoice-refund-due");
    expect(screen.queryByRole("link", { name: "ออกใบลดหนี้" })).not.toBeInTheDocument();
  });

  it("records the refund — never more than is due back", async () => {
    override = ((base) => (path: string, init?: RequestInit) =>
      path === "/api/accounting/documents/inv1/refunds" && init?.method === "POST" ? json({ ok: true }, 201) : base!(path, init))(override);
    render(<InvoiceDocumentPage />);
    fireEvent.click(await screen.findByRole("button", { name: "บันทึกคืนเงินลูกค้า" }));
    const dialog = screen.getByRole("dialog", { name: "บันทึกคืนเงินลูกค้า" });
    expect(within(dialog).getByLabelText("ยอดที่คืน (บาท)")).toHaveValue("1,070.00");
    fireEvent.change(within(dialog).getByLabelText("ยอดที่คืน (บาท)"), { target: { value: "2000" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "บันทึกคืนเงิน" }));
    expect(within(dialog).getByText("คืนได้ไม่เกิน 1,070.00 บาท")).toBeInTheDocument();
    expect(calls("/api/accounting/documents/inv1/refunds", "POST")).toHaveLength(0);
    fireEvent.change(within(dialog).getByLabelText("ยอดที่คืน (บาท)"), { target: { value: "1070" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "บันทึกคืนเงิน" }));
    await waitFor(() => expect(calls("/api/accounting/documents/inv1/refunds", "POST")).toHaveLength(1));
    expect(bodyOf("/api/accounting/documents/inv1/refunds", "POST")).toEqual({ paidDate: "2026-11-19", amountSatang: 107000, method: "transfer", bankAccountId: "b1", note: "" });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "บันทึกคืนเงินลูกค้า" })).not.toBeInTheDocument());
  });

  it("the refund keeps its three ways to pay back — no ไม่ระบุ — and starts on โอนเงิน, with its account", async () => {
    render(<InvoiceDocumentPage />);
    fireEvent.click(await screen.findByRole("button", { name: "บันทึกคืนเงินลูกค้า" }));
    const dialog = screen.getByRole("dialog", { name: "บันทึกคืนเงินลูกค้า" });
    const trigger = document.getElementById("refund-method") as HTMLElement;
    expect(trigger).toHaveTextContent("โอนเงิน");
    expect(within(dialog).getByText("จากบัญชี")).toBeInTheDocument();
    fireEvent.click(trigger);
    const panel = within(document.querySelector("[data-dropdown-panel]") as HTMLElement);
    expect(panel.getAllByRole("button").map((o) => o.textContent)).toEqual(["โอนเงิน", "เงินสด", "เช็ค"]);
  });

  it("shows a refund among the payments as money handed back", async () => {
    override = ((base) => (path: string, init?: RequestInit) =>
      path === "/api/accounting/documents/inv1/payments"
        ? json({
            payments: [{ id: "p9", receiptId: null, receiptNo: null, receiptStatus: null, paidDate: "2026-11-19", method: "transfer", bankLabel: "", amountSatang: -107000, whtPercent: 0, whtSatang: 0, feeSatang: 0, netSatang: -107000, cert50Received: false, cert50Note: "", externalReceiptNo: "", note: "คืนเงินลูกค้า", voidedAt: null, voidReason: null }],
            ...CONTEXT,
          })
        : base!(path, init))(override);
    render(<InvoiceDocumentPage />);
    const row = await screen.findByTestId("payment-row");
    expect(row).toHaveTextContent("คืนเงินลูกค้า");
    expect(row).toHaveTextContent("-1,070.00");
    fireEvent.click(within(row).getByRole("button", { name: "ยกเลิกรายการ" }));
    expect(screen.getByText(/คืนเงิน 1,070.00 บาท .* จะกลับเป็นยอดที่ต้องคืนลูกค้า/)).toBeInTheDocument();
  });
});

// v64 (the owner, 2026-12-11): a debit note is ADDED to the original invoice, as a credit note is taken off it.
describe("an invoice a debit note was added to", () => {
  beforeEach(() => {
    params = { id: "inv1" };
  });
  const withDocument = (document: Record<string, unknown>, credit = { creditNotes: [], refundDueSatang: 0 }) => {
    override = (path, init) =>
      path === "/api/accounting/documents/inv1" && !init?.method ? json({ document, seller: SELLER, impact: IMPACT, credit }) : undefined;
  };

  it("paid in full but for a debit note of 1,070.00: it owes that, offers รับชำระเงิน, and is ชำระบางส่วน — not paid", async () => {
    withDocument({ ...INVOICE, debitedSatang: 107000, debitedVatSatang: 7000 });
    render(<InvoiceDocumentPage />);
    expect(await screen.findByTestId("invoice-owed")).toHaveTextContent("1,070.00");
    expect(screen.getByRole("button", { name: "รับชำระเงิน" })).toBeInTheDocument();
    expect(screen.getByText("ชำระบางส่วน")).toBeInTheDocument();
  });

  it("with a credit note too: 2,140.00 − 535.00 + 1,070.00 − 2,000.00 paid = 675.00 owed", async () => {
    withDocument({ ...INVOICE, paidSatang: 200000, creditedSatang: 53500, debitedSatang: 107000 });
    render(<InvoiceDocumentPage />);
    expect(await screen.findByTestId("invoice-owed")).toHaveTextContent("675.00");
  });

  it("a credit note can still be made while a debit note left value to take off — what is left is total − credited + debited", async () => {
    // Every baht of the invoice's own was credited; the debit note's 1,070.00 is still there to credit.
    withDocument({ ...INVOICE, creditedSatang: 214000, debitedSatang: 107000, debitedVatSatang: 7000 }, { creditNotes: [], refundDueSatang: 107000 });
    render(<InvoiceDocumentPage />);
    await screen.findByTestId("invoice-refund-due");
    expect(screen.getByRole("link", { name: "ออกใบลดหนี้" })).toHaveAttribute("href", "/accounting/credit-notes/new?invoice=inv1");
  });

  it("with the debit note credited too (nothing left), no further credit note is offered", async () => {
    withDocument({ ...INVOICE, creditedSatang: 321000, debitedSatang: 107000 }, { creditNotes: [], refundDueSatang: 107000 });
    render(<InvoiceDocumentPage />);
    await screen.findByTestId("invoice-refund-due");
    expect(screen.queryByRole("link", { name: "ออกใบลดหนี้" })).not.toBeInTheDocument();
  });
});

describe("voiding an invoice", () => {
  beforeEach(() => {
    params = { id: "inv1" };
  });

  it("is not offered while a payment is recorded against it", async () => {
    override = (path) =>
      path === "/api/accounting/documents/inv1/payments"
        ? json({ payments: [{ id: "p1", receiptId: "re1", receiptNo: "RE2026110001", receiptStatus: "issued", paidDate: "2026-11-18", method: "transfer", bankLabel: "", amountSatang: 214000, whtPercent: 0, whtSatang: 0, feeSatang: 0, netSatang: 214000, cert50Received: false, cert50Note: "", externalReceiptNo: "", note: "", voidedAt: null, voidReason: null }], ...CONTEXT })
        : undefined;
    render(<InvoiceDocumentPage />);
    expect(await screen.findByTestId("invoice-void-blocked")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "ยกเลิกใบแจ้งหนี้" })).not.toBeInTheDocument();
  });

  it("says what goes with it, then asks a reason and the password", async () => {
    render(<InvoiceDocumentPage />);
    fireEvent.click(await screen.findByRole("button", { name: "ยกเลิกใบแจ้งหนี้" }));
    const dialog = screen.getByRole("dialog", { name: "ยกเลิกใบแจ้งหนี้ INV2026110001?" });
    expect(within(dialog).getByText(/รายการขายใน dashboard ที่สร้างจากใบนี้จะถูกลบ/)).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText(/เหตุผลที่ยกเลิก/), { target: { value: "ลูกค้ายกเลิกคำสั่งซื้อ" } });
    fireEvent.change(within(dialog).getByLabelText(/รหัสผ่าน/), { target: { value: "pw" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "ยกเลิกเอกสาร" }));
    await waitFor(() => expect(calls("/api/accounting/documents/inv1/void", "POST")).toHaveLength(1));
    expect(bodyOf("/api/accounting/documents/inv1/void", "POST")).toEqual({ reason: "ลูกค้ายกเลิกคำสั่งซื้อ", password: "pw" });
  });

  it("a voided invoice says so, with its reason — nothing more to do on it", async () => {
    override = (path) => (path === "/api/accounting/documents/inv1" ? json({ document: { ...INVOICE, status: "void", voidReason: "ออกผิดลูกค้า" }, seller: SELLER, impact: IMPACT }) : undefined);
    render(<InvoiceDocumentPage />);
    expect(await screen.findByText("ใบแจ้งหนี้นี้ถูกยกเลิกแล้ว")).toBeInTheDocument();
    // Printed, it says so across it — on the original and on the copy (one print holds both).
    const marks = screen.getAllByTestId("invoice-void-mark");
    expect(marks).toHaveLength(2);
    for (const mark of marks) expect(mark).toHaveTextContent("ยกเลิก");
    expect(screen.getByText("เหตุผล: ออกผิดลูกค้า")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "ยกเลิกใบแจ้งหนี้" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "ออกใบลดหนี้" })).not.toBeInTheDocument();
  });

  it("a credit note's link opened as an invoice goes to the credit note's own page", async () => {
    params = { id: "cn1" };
    render(<InvoiceDocumentPage />);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/accounting/credit-notes/cn1"));
  });
});

describe("receivables", () => {
  it("lists the money due back to customers, each leading to its invoice", async () => {
    override = (path) =>
      path === "/api/accounting/receivables"
        ? json({
            today: "2026-11-19",
            groups: [],
            totals: { current: 0, d1_30: 0, d31_60: 0, d61_90: 0, d90plus: 0, all: 0 },
            missingCert50: [],
            missingCert50Satang: 0,
            refundsDue: [{ invoiceId: "inv1", invoiceNo: "INV2026110001", buyerName: "บริษัท เอ จำกัด", refundDueSatang: 107000 }],
          })
        : undefined;
    render(<ReceivablesPage />);
    const section = await screen.findByTestId("refunds-due");
    expect(section).toHaveTextContent("ต้องคืนเงินลูกค้า");
    expect(section).toHaveTextContent("1,070.00");
    expect(within(section).getByRole("link", { name: "INV2026110001" })).toHaveAttribute("href", "/accounting/invoices/inv1");
  });
});

// ── Our side's signature picture and date (the owner, 2026-12-16) ──
describeSignatureOnPage({
  name: "one credit note",
  prefix: "credit",
  role: "ผู้อนุมัติ/ผู้รับสินค้าคืน",
  issueDate: "2026-11-19",
  issueDateText: "19/11/2026",
  docPath: "/api/accounting/documents/cn1",
  answer: (change) => ({ document: { ...CN, ...change }, seller: SELLER, impact: CN_IMPACT, paper: PAPER, creditOf: CREDIT_OF }),
  voided: { status: "void", voidReason: "ออกผิดใบ", voidedAt: "2026-11-19T05:00:00.000Z" },
  use: (fn) => {
    override = fn;
  },
  calls: (path, method) => calls(path, method),
  open: async () => {
    params = { id: "cn1" };
    render(<CreditNotePage />);
    await screen.findByRole("button", { name: "พิมพ์ / บันทึก PDF" });
  },
});
