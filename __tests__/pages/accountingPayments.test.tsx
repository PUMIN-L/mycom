/**
 * Receiving money, through the real pages:
 *  • the invoice's รับชำระเงิน opens with what is owed, the customer's usual
 *    3% worked out on the services before VAT, what actually arrives, and the
 *    receipt it will issue (with its number) — then sends exactly that;
 *  • an amount over what is owed, or an outside receipt with no number, is
 *    refused under its field, sending nothing;
 *  • a payment voids with a reason and the password;
 *  • the receipt prints as ใบเสร็จรับเงิน/ใบกำกับภาษี on the owner's FlowAccount receipt paper (green): the documents it pays in a table,
 *    one print button for ต้นฉบับ + สำเนา, and a switch that blanks the payment row;
 *  • receivables by age; a 50 ทวิ ticked off when it arrives; the receipts list.
 */
import { render, screen, fireEvent, waitFor, within, act, cleanup } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const router = { push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() };
let params: Record<string, string> = {};
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => "/accounting/invoices",
  useSearchParams: () => new URLSearchParams(),
  useParams: () => params,
}));

import InvoiceDocumentPage from "@/app/accounting/invoices/[id]/page";
import ReceiptDocumentPage from "@/app/accounting/receipts/[id]/page";
import ReceiptListPage from "@/app/accounting/receipts/page";
import ReceivablesPage from "@/app/accounting/receivables/page";
import PaymentDialog from "@/app/accounting/payments/PaymentDialog";
import { bangkokDateString } from "@/app/lib/dateFormat";
import { describeSignatureOnPage } from "../helpers/signatureOnPage";

const SELLER = { name: "บริษัท โปรฟิน แล็บ จำกัด", address: "93 นนทบุรี", taxId: "0107537000114", branchCode: "00000", phone: "", email: "" };
const BANK = { id: "b1", bankName: "กสิกรไทย", accountNo: "123-4-56789-0", accountName: "บจก. โปรฟิน แล็บ", isActive: true, sortOrder: 0 };
const SETTINGS = { seller: SELLER, sellerVersionId: "v1", vatRate: 7, creditDays: 30, bankAccounts: [BANK] };
/** Services 19,000 + VAT 1,330 = 20,330 — not the tax invoice; its receipt will be. */
const INVOICE = {
  id: "inv1", docType: "INV", docNo: "INV2026110001", status: "issued", source: "internal", externalNote: "", isTaxInvoice: false,
  issueDate: "2026-11-10", dueDate: "2026-12-10", creditDays: 30, companyId: "co1", customerId: "c1", salespersonId: "",
  buyerName: "บริษัท เอ จำกัด", buyerAddress: "1 ถนนงามวงศ์วาน", buyerTaxId: "0105555000001", buyerBranch: "00000",
  priceMode: "exclusive", vatRate: 7, subtotalSatang: 1900000, discountSatang: 0, depositSatang: 0, vatBaseSatang: 1900000,
  vatSatang: 133000, totalSatang: 2033000, paidSatang: 0, customerPoNo: "", projectName: "", note: "", salesRecordId: "sale-1",
  relatedDocId: null, issuedAt: "2026-11-10T03:00:00.000Z", issuedBy: "admin", createdBy: "admin", updatedAt: "t1",
  lines: [{ lineType: "service", productId: "", name: "สอบเทียบเครื่องชั่ง", qty: 1, unit: "งาน", unitPriceSatang: 1900000, discountSatang: 0, amountSatang: 1900000, isMachine: false, serials: "", warrantyMonths: null }],
};
const IMPACT = { status: "issued", docNo: "INV2026110001", isLatestNumber: true, livePayments: 0, dependentDocs: 0, sale: null, machines: { total: 0, withHistory: 0 } };
const CONTEXT = { outstandingSatang: 2033000, serviceBaseSatang: 1900000, defaultWhtPercent: 3, receiptIsTaxInvoice: true };
const PAYMENT = {
  id: "p1", receiptId: "re1", receiptNo: "RE2026110001", receiptStatus: "issued", paidDate: "2026-11-18", method: "transfer",
  bankLabel: "กสิกรไทย 123-4-56789-0", amountSatang: 2033000, whtPercent: 3, whtSatang: 57000, feeSatang: 0, netSatang: 1976000,
  cert50Received: false, cert50Note: "", externalReceiptNo: "", note: "", voidedAt: null, voidReason: null,
};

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
  override = null;
  params = {};
  router.replace.mockClear();
  router.push.mockClear();
  fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), "http://localhost");
    const custom = override?.(url.pathname, init);
    if (custom !== undefined) return custom;
    switch (url.pathname) {
      case "/api/accounting/status": return json({ twoFactorEnabled: true, username: "admin" });
      case "/api/accounting/settings": return json(SETTINGS);
      case "/api/accounting/documents/inv1": return json({ document: INVOICE, seller: SELLER, impact: IMPACT });
      case "/api/accounting/documents/inv1/payments": return json({ payments: [], ...CONTEXT });
      case "/api/accounting/documents/next-number": return json({ docNo: "RE2026110001" });
      default: return json([]);
    }
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("รับชำระเงิน on an invoice", () => {
  beforeEach(() => {
    params = { id: "inv1" };
  });
  async function openDialog() {
    render(<InvoiceDocumentPage />);
    const button = await screen.findByRole("button", { name: "รับชำระเงิน" });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    return screen.getByRole("dialog", { name: "รับชำระเงิน" });
  }

  it("opens with what is owed, 3% of the services withheld, what arrives, and the receipt it will issue", async () => {
    const dialog = await openDialog();
    expect(within(dialog).getByLabelText("ยอดที่ลูกค้าชำระ (บาท)")).toHaveValue("20,330.00");
    expect(within(dialog).getByLabelText("ยอดที่ถูกหัก (บาท)")).toHaveValue("570.00");
    expect(within(dialog).getByTestId("payment-net")).toHaveTextContent("19,760.00");
    expect(within(dialog).getByText(/ลูกค้ารายนี้หักประจำ 3%/)).toBeInTheDocument();
    expect(within(dialog).getByText(/ออกใบเสร็จรับเงิน\/ใบกำกับภาษีจากระบบ/)).toBeInTheDocument();
    expect(await within(dialog).findByText(/จะได้เลขที่ RE2026110001/)).toBeInTheDocument();
  });

  it("works the withholding out again for a part payment, keeps one typed by hand, and gives it back on request", async () => {
    const dialog = await openDialog();
    fireEvent.change(within(dialog).getByLabelText("ยอดที่ลูกค้าชำระ (บาท)"), { target: { value: "10165" } });
    expect(within(dialog).getByLabelText("ยอดที่ถูกหัก (บาท)")).toHaveValue("285.00");
    fireEvent.change(within(dialog).getByLabelText("ยอดที่ถูกหัก (บาท)"), { target: { value: "300" } });
    fireEvent.change(within(dialog).getByLabelText("ยอดที่ลูกค้าชำระ (บาท)"), { target: { value: "20330" } });
    expect(within(dialog).getByLabelText("ยอดที่ถูกหัก (บาท)")).toHaveValue("300");
    fireEvent.click(within(dialog).getByRole("button", { name: "คำนวณใหม่จากอัตรา" }));
    expect(within(dialog).getByLabelText("ยอดที่ถูกหัก (บาท)")).toHaveValue("570.00");
    choose("pay-whtRate", "ไม่หัก");
    expect(within(dialog).getByLabelText("ยอดที่ถูกหัก (บาท)")).toHaveValue("0.00");
    expect(within(dialog).getByTestId("payment-net")).toHaveTextContent("20,330.00");
  });

  it("sends exactly what it showed, then says which receipt it issued and links to it", async () => {
    override = (path, init) =>
      path === "/api/accounting/documents/inv1/payments" && init?.method === "POST"
        ? json({ payment: PAYMENT, receipt: { id: "re1", docNo: "RE2026110001", title: "ใบเสร็จรับเงิน/ใบกำกับภาษี" }, paidSatang: 2033000 }, 201)
        : undefined;
    const dialog = await openDialog();
    // The dialog starts on ไม่ระบุ (no account) — a transfer is chosen on purpose here, to send the account too.
    choose("pay-method", "โอนเงิน");
    fireEvent.click(within(dialog).getByLabelText(/ได้รับหนังสือรับรองการหักภาษี/));
    fireEvent.change(within(dialog).getByLabelText("เก็บ 50 ทวิ ไว้ที่"), { target: { value: "แฟ้ม 50 ทวิ 2569" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "บันทึกรับชำระ" }));

    expect(await screen.findByRole("status")).toHaveTextContent("บันทึกรับชำระแล้ว — ออกใบเสร็จรับเงิน/ใบกำกับภาษี RE2026110001");
    expect(screen.getByRole("link", { name: "เปิด / พิมพ์ใบเสร็จ" })).toHaveAttribute("href", "/accounting/receipts/re1");
    expect(screen.queryByRole("dialog", { name: "รับชำระเงิน" })).toBeNull();
    expect(bodyOf("/api/accounting/documents/inv1/payments", "POST")).toEqual({
      paidDate: bangkokDateString(new Date()),
      method: "transfer",
      bankAccountId: "b1",
      amountSatang: 2033000,
      whtPercent: 3,
      whtSatang: 57000,
      feeSatang: 0,
      cert50Received: true,
      cert50Note: "แฟ้ม 50 ทวิ 2569",
      externalReceiptNo: "",
      note: "",
    });
  });

  it("never shows the number for a date other than the one picked", async () => {
    const dialog = await openDialog();
    expect(await within(dialog).findByText(/จะได้เลขที่ RE2026110001/)).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText("วันที่รับเงิน"), { target: { value: "" } });
    expect(within(dialog).queryByText(/จะได้เลขที่/)).toBeNull();
  });

  it("a void after recording takes the 'recorded' note away", async () => {
    let recordedOnce = false;
    override = (path, init) => {
      if (path === "/api/accounting/documents/inv1/payments" && init?.method === "POST") {
        recordedOnce = true;
        return json({ payment: PAYMENT, receipt: { id: "re1", docNo: "RE2026110001", title: "ใบเสร็จรับเงิน/ใบกำกับภาษี" }, paidSatang: 2033000 }, 201);
      }
      if (path === "/api/accounting/documents/inv1/payments") return json(recordedOnce ? { payments: [PAYMENT], ...CONTEXT, outstandingSatang: 0 } : { payments: [], ...CONTEXT });
      if (path === "/api/accounting/payments/p1/void") return json({ ...PAYMENT, voidedAt: "x" });
      return undefined;
    };
    const dialog = await openDialog();
    fireEvent.click(within(dialog).getByRole("button", { name: "บันทึกรับชำระ" }));
    expect(await screen.findByRole("status")).toHaveTextContent("บันทึกรับชำระแล้ว");

    fireEvent.click(within(await screen.findByTestId("payment-row")).getByRole("button", { name: "ยกเลิกรายการ" }));
    const voidDialog = screen.getByRole("dialog", { name: "ยกเลิกรายการรับชำระ?" });
    fireEvent.change(within(voidDialog).getByLabelText(/เหตุผลที่ยกเลิก/), { target: { value: "ผิด" } });
    fireEvent.change(within(voidDialog).getByLabelText(/รหัสผ่าน/), { target: { value: "pw" } });
    fireEvent.click(within(voidDialog).getByRole("button", { name: "ยกเลิกรายการ" }));
    await waitFor(() => expect(screen.queryByText(/บันทึกรับชำระแล้ว/)).toBeNull());
  });

  it("refuses more than is owed under the field, sending nothing", async () => {
    const dialog = await openDialog();
    fireEvent.change(within(dialog).getByLabelText("ยอดที่ลูกค้าชำระ (บาท)"), { target: { value: "20330.01" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "บันทึกรับชำระ" }));
    expect(within(dialog).getByText("ยอดเกินยอดค้างชำระของใบนี้", { selector: "[data-field-error]" })).toBeInTheDocument();
    expect(calls("/api/accounting/documents/inv1/payments", "POST")).toHaveLength(0);
  });

  it("takes the number of a receipt issued elsewhere — and wants one", async () => {
    override = (path, init) =>
      path === "/api/accounting/documents/inv1/payments" && init?.method === "POST" ? json({ payment: PAYMENT, receipt: null, paidSatang: 2033000 }, 201) : undefined;
    const dialog = await openDialog();
    fireEvent.click(within(dialog).getByLabelText(/ออกใบเสร็จจากที่อื่นแล้ว/));
    fireEvent.click(within(dialog).getByRole("button", { name: "บันทึกรับชำระ" }));
    expect(within(dialog).getByText("กรุณากรอกเลขที่ใบเสร็จที่ออกจากที่อื่น", { selector: "[data-field-error]" })).toBeInTheDocument();
    expect(calls("/api/accounting/documents/inv1/payments", "POST")).toHaveLength(0);

    fireEvent.change(within(dialog).getByLabelText("เลขที่ใบเสร็จตามเอกสารจริง"), { target: { value: "เล่ม 3/45" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "บันทึกรับชำระ" }));
    await waitFor(() => expect(calls("/api/accounting/documents/inv1/payments", "POST")).toHaveLength(1));
    expect(bodyOf("/api/accounting/documents/inv1/payments", "POST")).toMatchObject({ externalReceiptNo: "เล่ม 3/45" });
    expect(await screen.findByRole("status")).toHaveTextContent("บันทึกรับชำระแล้ว");
  });

  it("a payments answer it cannot read shows in the panel — the invoice stays on screen", async () => {
    override = (path) => (path === "/api/accounting/documents/inv1/payments" ? json([]) : undefined);
    render(<InvoiceDocumentPage />);
    expect(await within(await screen.findByTestId("payments-panel")).findByText("โหลดรายการรับชำระไม่สำเร็จ")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "พิมพ์ / บันทึก PDF" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "รับชำระเงิน" })).toBeDisabled();
  });

  it("cash goes into no account", async () => {
    override = (path, init) =>
      path === "/api/accounting/documents/inv1/payments" && init?.method === "POST" ? json({ payment: PAYMENT, receipt: null, paidSatang: 2033000 }, 201) : undefined;
    const dialog = await openDialog();
    // The dialog starts on ไม่ระบุ, which has no account either — so bring the account field up first, then see cash take it away.
    choose("pay-method", "โอนเงิน");
    expect(within(dialog).getByText("เข้าบัญชี")).toBeInTheDocument();
    choose("pay-method", "เงินสด");
    expect(within(dialog).queryByText("เข้าบัญชี")).toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: "บันทึกรับชำระ" }));
    await waitFor(() => expect(calls("/api/accounting/documents/inv1/payments", "POST")).toHaveLength(1));
    expect(bodyOf("/api/accounting/documents/inv1/payments", "POST")).toMatchObject({ method: "cash", bankAccountId: "" });
  });

  describe("วิธีรับเงิน: ไม่ระบุ", () => {
    const methodTrigger = () => document.getElementById("pay-method") as HTMLElement;

    it("starts on ไม่ระบุ, the first of four choices — no เข้าบัญชี field, though an account is on file", async () => {
      const dialog = await openDialog();
      expect(methodTrigger()).toHaveTextContent("ไม่ระบุ");
      expect(within(dialog).queryByText("เข้าบัญชี")).toBeNull();
      expect(document.getElementById("pay-bank")).toBeNull();
      fireEvent.click(methodTrigger());
      const panel = within(document.querySelector("[data-dropdown-panel]") as HTMLElement);
      expect(panel.getAllByRole("button").map((o) => o.textContent)).toEqual(["ไม่ระบุ", "โอนเงิน", "เงินสด", "เช็ค"]);
    });

    it("saves with method 'none' and no account — nothing asked of the account, and the request says so", async () => {
      override = (path, init) =>
        path === "/api/accounting/documents/inv1/payments" && init?.method === "POST" ? json({ payment: PAYMENT, receipt: null, paidSatang: 2033000 }, 201) : undefined;
      const dialog = await openDialog();
      fireEvent.click(within(dialog).getByRole("button", { name: "บันทึกรับชำระ" }));
      await waitFor(() => expect(calls("/api/accounting/documents/inv1/payments", "POST")).toHaveLength(1));
      expect(within(dialog).queryByText("กรุณาเลือกบัญชีที่รับเงิน")).toBeNull();
      expect(bodyOf("/api/accounting/documents/inv1/payments", "POST")).toMatchObject({ method: "none", bankAccountId: "", amountSatang: 2033000 });
    });

    it("choosing โอนเงิน brings the เข้าบัญชี field back (the account on file chosen) and the request carries it; ไม่ระบุ again takes it away and sends none", async () => {
      override = (path, init) =>
        path === "/api/accounting/documents/inv1/payments" && init?.method === "POST" ? json({ payment: PAYMENT, receipt: null, paidSatang: 2033000 }, 201) : undefined;
      const dialog = await openDialog();
      choose("pay-method", "โอนเงิน");
      expect(within(dialog).getByText("เข้าบัญชี")).toBeInTheDocument();
      expect(document.getElementById("pay-bank")).toHaveTextContent("กสิกรไทย 123-4-56789-0");
      choose("pay-method", "เช็ค");
      expect(within(dialog).getByText("เข้าบัญชี")).toBeInTheDocument();
      choose("pay-method", "ไม่ระบุ");
      expect(within(dialog).queryByText("เข้าบัญชี")).toBeNull();
      choose("pay-method", "โอนเงิน");
      fireEvent.click(within(dialog).getByRole("button", { name: "บันทึกรับชำระ" }));
      await waitFor(() => expect(calls("/api/accounting/documents/inv1/payments", "POST")).toHaveLength(1));
      expect(bodyOf("/api/accounting/documents/inv1/payments", "POST")).toMatchObject({ method: "transfer", bankAccountId: "b1" });
    });
  });
});

// The dialog itself: an account picked for a transfer is still demanded; ไม่ระบุ needs none.
describe("PaymentDialog — the account check follows the method", () => {
  const CTX = { outstandingSatang: 2033000, serviceBaseSatang: 0, defaultWhtPercent: 0, receiptIsTaxInvoice: false };
  const noop = () => {};
  const open = (bankAccounts: (typeof BANK)[]) =>
    render(
      <PaymentDialog invoice={{ id: "inv1", docNo: "INV2026110001", issueDate: "2026-11-10", totalSatang: 2033000 }} context={CTX} bankAccounts={bankAccounts as never} onCancel={noop} onRecorded={noop} />
    );

  it("a transfer with accounts on file but none chosen is refused under เข้าบัญชี — ไม่ระบุ with the same state is not, and sends", async () => {
    // The dialog opened before the accounts arrived: it holds no account while the list now has one.
    const view = open([]);
    view.rerender(
      <PaymentDialog invoice={{ id: "inv1", docNo: "INV2026110001", issueDate: "2026-11-10", totalSatang: 2033000 }} context={CTX} bankAccounts={[BANK] as never} onCancel={noop} onRecorded={noop} />
    );
    const dialog = screen.getByRole("dialog", { name: "รับชำระเงิน" });
    choose("pay-method", "โอนเงิน");
    fireEvent.click(within(dialog).getByRole("button", { name: "บันทึกรับชำระ" }));
    expect(within(dialog).getByText("กรุณาเลือกบัญชีที่รับเงิน", { selector: "[data-field-error]" })).toBeInTheDocument();
    expect(calls("/api/accounting/documents/inv1/payments", "POST")).toHaveLength(0);

    choose("pay-method", "ไม่ระบุ");
    expect(within(dialog).queryByText("กรุณาเลือกบัญชีที่รับเงิน")).toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: "บันทึกรับชำระ" }));
    await waitFor(() => expect(calls("/api/accounting/documents/inv1/payments", "POST")).toHaveLength(1));
    expect(bodyOf("/api/accounting/documents/inv1/payments", "POST")).toMatchObject({ method: "none", bankAccountId: "" });
  });
});

// v64, step 3.2b — the dialog's suggestion divides by the withholding's POOL (the invoice and its issued debit notes) when
// the server gives it: goods of 1,070.00 with a debit note of SERVICES 100.00 + VAT 7.00 → 1,177.00 owed, 100.00 of services.
describe("PaymentDialog — the withholding's suggestion follows the pool (the invoice and its debit notes)", () => {
  const BASE_CTX = { outstandingSatang: 117700, serviceBaseSatang: 10000, defaultWhtPercent: 3, receiptIsTaxInvoice: false };
  const noop = () => {};
  const open = (context: object) =>
    render(
      <PaymentDialog invoice={{ id: "inv1", docNo: "INV2026110001", issueDate: "2026-11-10", totalSatang: 107000 }} context={context as typeof BASE_CTX} bankAccounts={[BANK] as never} onCancel={noop} onRecorded={noop} />
    );

  it("uses the pool's total when it is given: 3% of the 100.00 of services = 3.00 on paying the 1,177.00", () => {
    open({ ...BASE_CTX, whtTotalSatang: 117700 });
    const dialog = screen.getByRole("dialog", { name: "รับชำระเงิน" });
    expect(within(dialog).getByLabelText("ยอดที่ลูกค้าชำระ (บาท)")).toHaveValue("1,177.00");
    expect(within(dialog).getByLabelText("ยอดที่ถูกหัก (บาท)")).toHaveValue("3.00");
    // A part payment keeps the same proportion: half of it → half the withholding.
    fireEvent.change(within(dialog).getByLabelText("ยอดที่ลูกค้าชำระ (บาท)"), { target: { value: "588.50" } });
    expect(within(dialog).getByLabelText("ยอดที่ถูกหัก (บาท)")).toHaveValue("1.50");
  });

  it("falls back on the invoice's own total when the context has none (a billing note's, a deposit's, an older answer) — exactly as before", () => {
    open(BASE_CTX);
    const dialog = screen.getByRole("dialog", { name: "รับชำระเงิน" });
    // 117,700 × 10,000 × 3% ÷ 107,000 = 3.30 — the old way, over the invoice's 1,070.00.
    expect(within(dialog).getByLabelText("ยอดที่ถูกหัก (บาท)")).toHaveValue("3.30");
  });

  it("the invoice page hands the dialog what the payments route answered, whtTotalSatang included", async () => {
    params = { id: "inv1" };
    override = (path) =>
      path === "/api/accounting/documents/inv1/payments" ? json({ payments: [], ...BASE_CTX, whtTotalSatang: 117700 }) : undefined;
    render(<InvoiceDocumentPage />);
    const button = await screen.findByRole("button", { name: "รับชำระเงิน" });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    const dialog = screen.getByRole("dialog", { name: "รับชำระเงิน" });
    // The invoice on this page is services 20,330.00 (CONTEXT's own): the answer's figures are the ones used.
    expect(within(dialog).getByLabelText("ยอดที่ลูกค้าชำระ (บาท)")).toHaveValue("1,177.00");
    expect(within(dialog).getByLabelText("ยอดที่ถูกหัก (บาท)")).toHaveValue("3.00");
  });
});

describe("the invoice's payments", () => {
  beforeEach(() => {
    params = { id: "inv1" };
    override = (path, init) => {
      if (path === "/api/accounting/documents/inv1" && !init?.method) return json({ document: { ...INVOICE, paidSatang: 2033000 }, seller: SELLER, impact: { ...IMPACT, livePayments: 1 } });
      if (path === "/api/accounting/documents/inv1/payments") return json({ payments: [PAYMENT], ...CONTEXT, outstandingSatang: 0 });
      if (path === "/api/accounting/payments/p1/void") return json({ ...PAYMENT, voidedAt: "x" });
      return undefined;
    };
  });

  it("lists each payment with its receipt and the 50 ทวิ still to come — and nothing left to receive", async () => {
    render(<InvoiceDocumentPage />);
    const row = await screen.findByTestId("payment-row");
    expect(within(row).getByRole("link", { name: "ใบเสร็จ RE2026110001" })).toHaveAttribute("href", "/accounting/receipts/re1");
    expect(within(row).getByText("หัก ณ ที่จ่าย 3% 570.00")).toBeInTheDocument();
    expect(within(row).getByText("ยังไม่ได้รับ 50 ทวิ")).toBeInTheDocument();
    expect(within(row).getByText(/เงินเข้า 19,760.00/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "รับชำระเงิน" })).toBeNull();
  });

  it("voids one with a reason and the password", async () => {
    render(<InvoiceDocumentPage />);
    const row = await screen.findByTestId("payment-row");
    fireEvent.click(within(row).getByRole("button", { name: "ยกเลิกรายการ" }));
    const dialog = screen.getByRole("dialog", { name: "ยกเลิกรายการรับชำระ?" });
    expect(within(dialog).getByText(/ใบเสร็จ RE2026110001 จะถูกยกเลิก/)).toBeInTheDocument();

    fireEvent.change(within(dialog).getByLabelText(/รหัสผ่าน/), { target: { value: "pw" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "ยกเลิกรายการ" }));
    expect(await within(dialog).findByText("กรุณาบอกเหตุผลที่ยกเลิก")).toBeInTheDocument();
    expect(calls("/api/accounting/payments/p1/void", "POST")).toHaveLength(0);

    fireEvent.change(within(dialog).getByLabelText(/เหตุผลที่ยกเลิก/), { target: { value: "บันทึกยอดผิด" } });
    fireEvent.change(within(dialog).getByLabelText(/รหัสผ่าน/), { target: { value: "pw" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "ยกเลิกรายการ" }));
    await waitFor(() => expect(calls("/api/accounting/payments/p1/void", "POST")).toHaveLength(1));
    expect(bodyOf("/api/accounting/payments/p1/void", "POST")).toEqual({ reason: "บันทึกยอดผิด", password: "pw" });
  });
});

describe("the receipt's page", () => {
  const RECEIPT = {
    id: "re1", docType: "RE", docNo: "RE2026110001", status: "issued", isTaxInvoice: true, issueDate: "2026-11-18",
    buyerName: "บริษัท เอ จำกัด", buyerAddress: "1 ถนนงามวงศ์วาน", buyerTaxId: "0105555000001", buyerBranch: "00000",
    customerPoNo: "", projectName: "", vatRate: 7, vatBaseSatang: 1900000, vatSatang: 133000, totalSatang: 2033000,
    relatedDocId: "inv1", voidReason: null,
  };
  /** What `receiptDetail` brings for the paper: the payment (with the bank's name and the account number apart) and the documents it pays. */
  const RECEIPT_PAYMENT = { ...PAYMENT, bankName: "กสิกรไทย", accountNo: "123-4-56789-0" };
  const PAYS = [
    { id: "inv1", docType: "INV", docNo: "INV2026110001", customerPoNo: "", issueDate: "2026-11-10", dueDate: "2026-12-10", vatRate: 7, totalSatang: 2033000, amountSatang: 2033000, whtSatang: 57000, lines: [{ name: "สอบเทียบเครื่องชั่ง", qty: 1, unit: "งาน" }] },
  ];
  let answer: Record<string, unknown>;
  beforeEach(() => {
    params = { id: "re1" };
    answer = {
      document: RECEIPT,
      seller: SELLER,
      impact: { ...IMPACT, docNo: "RE2026110001", receiptPayment: { amountSatang: 2033000, voided: false, invoiceId: "inv1", invoiceNo: "INV2026110001" } },
      receipt: {
        payment: RECEIPT_PAYMENT,
        invoice: { id: "inv1", docNo: "INV2026110001", issueDate: "2026-11-10", totalSatang: 2033000, paidSatang: 2033000, lines: [{ name: "สอบเทียบเครื่องชั่ง", qty: 1, unit: "งาน", lineType: "service" }] },
        pays: PAYS,
      },
      paper: { salespersonName: "Pumin Lomwong", whtPercent: 3 },
    };
    override = (path) => (path === "/api/accounting/documents/re1" ? json(answer) : undefined);
  });
  const original = () => within(screen.getByTestId("receipt-copy-original"));

  it("prints as the tax invoice on the receipt paper: the invoice it pays in a table with its services under it, the VAT, the withholding, ผู้ขาย and the payment row", async () => {
    render(<ReceiptDocumentPage />);
    expect((await screen.findAllByText("ใบเสร็จรับเงิน/ใบกำกับภาษี")).length).toBeGreaterThan(0);
    const rows = [...original().getByTestId("receipt-paper-docs").querySelectorAll("tbody tr")];
    expect([...rows[0].querySelectorAll("td")].map((td) => td.textContent)).toEqual(["1", "INV2026110001", "10/11/2026", "10/12/2026", "20,330.00", "570.00", "19,760.00"]);
    expect(rows[1].textContent).toBe("สอบเทียบเครื่องชั่ง 1 งาน");
    expect(original().getByText("ภาษีมูลค่าเพิ่ม 7%")).toBeInTheDocument();
    expect(original().getByText("หักภาษี ณ ที่จ่ายทั้งสิ้น").closest("[data-row]")!.querySelector("[data-amount]")).toHaveTextContent("570.00");
    expect(original().getByText("ผู้ขาย", { selector: "dt" }).nextElementSibling).toHaveTextContent("Pumin Lomwong");
    const block = original().getByTestId("receipt-closing-block");
    expect(block.querySelector('[data-testid="receipt-pay-box-transfer"]')).toHaveAttribute("data-checked", "true");
    expect(block.querySelector('[data-testid="receipt-pay-field-bank"]')).toHaveTextContent("กสิกรไทย");
    expect(block.querySelector('[data-testid="receipt-pay-field-no"]')).toHaveTextContent("123-4-56789-0");
    expect(block.querySelector('[data-testid="receipt-pay-field-date"]')).toHaveTextContent("18/11/2026");
    expect(block.querySelector('[data-testid="receipt-pay-field-amount"]')).toHaveTextContent("19,760.00");
    // The old paper's frame is gone, and the side panel still links to the invoice.
    expect(screen.queryByTestId("receipt-payment")).toBeNull();
    expect(screen.getByRole("link", { name: /ใบแจ้งหนี้ INV2026110001/ })).toHaveAttribute("href", "/accounting/invoices/inv1");
  });

  it("an answer without a paper or pays (an older one): ผู้ขาย — and an empty table, the totals still the receipt's own", async () => {
    answer = { ...answer, paper: undefined, receipt: { payment: RECEIPT_PAYMENT, invoice: null } };
    render(<ReceiptDocumentPage />);
    await screen.findByTestId("receipt-copy-original");
    expect(original().getByText("ผู้ขาย", { selector: "dt" }).nextElementSibling).toHaveTextContent("—");
    expect(original().getByTestId("receipt-paper-docs").querySelectorAll("tbody tr")).toHaveLength(0);
    expect(original().getByText("0 รายการ")).toBeInTheDocument();
    expect(original().getByText("จำนวนเงินรวมทั้งสิ้น").closest("[data-row]")!.querySelector("[data-amount]")).toHaveTextContent("20,330.00");
  });

  it("a billing note's receipt: the note's number and date under the first invoice (from the answer's billing)", async () => {
    answer = {
      ...answer,
      receipt: {
        payment: RECEIPT_PAYMENT, invoice: null, pays: PAYS,
        billing: { id: "bn1", docNo: "BN2026110001", issueDate: "2026-11-17", invoices: [{ id: "inv1", docNo: "INV2026110001", issueDate: "2026-11-10", amountSatang: 2033000 }] },
      },
    };
    render(<ReceiptDocumentPage />);
    await screen.findByTestId("receipt-copy-original");
    expect(original().getByText("ตามใบวางบิล เลขที่ BN2026110001 ลงวันที่ 17/11/2026")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /ใบวางบิล BN2026110001/ })).toHaveAttribute("href", "/accounting/billing-notes/bn1");
  });

  // v67, step 2 (the owner, 2026-12-15): a receipt made before the rule has neither the customer's tax id nor the tick.
  describe("the customer's tax id — a warning near the print button when there is none", () => {
    const WARNING = "เอกสารนี้ไม่มีเลขประจำตัวผู้เสียภาษีของลูกค้า — ยังพิมพ์ได้ แต่ควรตรวจก่อนส่งให้ลูกค้า";
    let printSpy: ReturnType<typeof vi.spyOn>;
    beforeEach(() => {
      printSpy = vi.spyOn(window, "print").mockImplementation(() => {});
    });
    afterEach(() => {
      printSpy.mockRestore();
    });
    const printButton = () => screen.findByRole("button", { name: "พิมพ์ / บันทึก PDF" });
    const aside = () => screen.getByRole("complementary", { name: "รายละเอียดใบเสร็จ" });

    it("neither: an amber box right above the print button — and printing still works", async () => {
      answer = { ...answer, document: { ...RECEIPT, buyerTaxId: "" } };
      render(<ReceiptDocumentPage />);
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
      render(<ReceiptDocumentPage />);
      await printButton();
      expect(screen.queryByTestId("no-buyer-tax-id-warning")).toBeNull();
      expect(screen.queryByTestId("buyer-no-tax-id-note")).toBeNull();
    });

    it("the tick: no warning — a small grey line says it was ticked; printing works", async () => {
      answer = { ...answer, document: { ...RECEIPT, buyerTaxId: "", buyerNoTaxId: true } };
      render(<ReceiptDocumentPage />);
      const button = await printButton();
      expect(screen.queryByTestId("no-buyer-tax-id-warning")).toBeNull();
      const note = screen.getByTestId("buyer-no-tax-id-note");
      expect(note).toHaveTextContent("ลูกค้าไม่มีเลขผู้เสียภาษี (ติ๊กไว้ตอนออกเอกสาร)");
      expect(note.className).toContain("text-gray-500");
      expect(aside().contains(note)).toBe(true);
      fireEvent.click(button);
      expect(printSpy).toHaveBeenCalledTimes(1);
    });

    it("a voided receipt can be printed — so it has the warning too (an older answer without the tick counts as no tick)", async () => {
      answer = { ...answer, document: { ...RECEIPT, buyerTaxId: " ", status: "void", voidReason: "บันทึกยอดผิด" } };
      render(<ReceiptDocumentPage />);
      await printButton();
      expect(screen.getByTestId("no-buyer-tax-id-warning")).toBeInTheDocument();
    });
  });

  // Our side's signature picture and date (the owner, 2026-12-16).
  describeSignatureOnPage({
    name: "the receipt's page",
    prefix: "receipt",
    role: "ผู้รับเงิน",
    issueDate: "2026-11-18",
    issueDateText: "18/11/2026",
    docPath: "/api/accounting/documents/re1",
    answer: (change) => ({ ...answer, document: { ...RECEIPT, ...change } }),
    voided: { status: "void", voidReason: "บันทึกยอดผิด" },
    use: (fn) => {
      override = fn;
    },
    calls: (path, method) => calls(path, method),
    open: async () => {
      render(<ReceiptDocumentPage />);
      await screen.findByRole("button", { name: "พิมพ์ / บันทึก PDF" });
    },
  });

  // Printing: ONE button, both copies in one file, named {us}_{RE no.}_{customer}_{ชื่องาน}; and a switch that blanks the payment row.
  describe("printing", () => {
    const PAGE_TITLE = "หน้าใบเสร็จ";
    const FILE = "บริษัท โปรฟิน แล็บ จำกัด_RE2026110001_บริษัท เอ จำกัด";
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
    const ticked = () =>
      ["cash", "cheque", "transfer", "card"].filter((k) => original().getByTestId("receipt-closing-block").querySelector(`[data-testid="receipt-pay-box-${k}"]`)!.getAttribute("data-checked") === "true");

    it("ONE button — พิมพ์ / บันทึก PDF, saying ต้นฉบับ + สำเนา come in one file — replaces the two (พิมพ์ต้นฉบับ / พิมพ์สำเนา); the paper holds both copies", async () => {
      render(<ReceiptDocumentPage />);
      const button = await printButton();
      expect(button).toHaveAttribute("title", "ต้นฉบับ + สำเนา ในไฟล์เดียว");
      expect(button.className).toContain("w-full");
      expect(screen.queryByRole("button", { name: "พิมพ์ต้นฉบับ" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "พิมพ์สำเนา" })).not.toBeInTheDocument();
      expect(screen.getAllByRole("button", { name: /พิมพ์/ })).toHaveLength(1);
      expect(screen.getByText("ได้ต้นฉบับ + สำเนาในไฟล์เดียว — เลือกเครื่องพิมพ์ «Save as PDF» เพื่อบันทึกเป็นไฟล์ PDF").className).toContain("text-xs");
      expect(screen.queryByText("เลือกเครื่องพิมพ์ «Save as PDF» เพื่อบันทึกเป็นไฟล์ PDF")).not.toBeInTheDocument();
      expect(screen.getByTestId("receipt-copy-original")).toBeInTheDocument();
      expect(screen.getByTestId("receipt-copy-duplicate")).toBeInTheDocument();
      expect(screen.getAllByTestId("receipt-paper")).toHaveLength(1);
    });

    it("prints once; the file is named {our company}_{RE number}_{customer}_{ชื่องาน} while print() runs, and put back at afterprint", async () => {
      render(<ReceiptDocumentPage />);
      fireEvent.click(await printButton());
      expect(printSpy).toHaveBeenCalledTimes(1);
      expect(titleAtPrint).toEqual([FILE]);
      window.dispatchEvent(new Event("afterprint"));
      expect(document.title).toBe(PAGE_TITLE);
    });

    it("a filled-in ชื่องาน is in the name, after the customer", async () => {
      answer = { ...answer, document: { ...RECEIPT, projectName: "เทสโปรเจค (เทสรายละเอียด )" } };
      render(<ReceiptDocumentPage />);
      fireEvent.click(await printButton());
      expect(titleAtPrint).toEqual([`${FILE}_เทสโปรเจค (เทสรายละเอียด )`]);
    });

    it("plain Ctrl+P (no button): beforeprint sets the name, afterprint gives the title back", async () => {
      render(<ReceiptDocumentPage />);
      await printButton();
      window.dispatchEvent(new Event("beforeprint"));
      expect(document.title).toBe(FILE);
      window.dispatchEvent(new Event("afterprint"));
      expect(document.title).toBe(PAGE_TITLE);
    });

    it("the paper's font still arriving: the button waits for it, THEN prints — once, the file already named", async () => {
      render(<ReceiptDocumentPage />);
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

    it("the switch 'เติมวิธีชำระเงินที่บันทึกไว้ในใบเสร็จ' is beside the button, ticked, with its hint — the payment row is filled", async () => {
      render(<ReceiptDocumentPage />);
      await printButton();
      const box = screen.getByRole("checkbox", { name: "เติมวิธีชำระเงินที่บันทึกไว้ในใบเสร็จ" });
      expect(box).toBeChecked();
      expect(screen.getByText("เอาออก = เว้นว่างไว้เขียนเอง")).toBeInTheDocument();
      expect(ticked()).toEqual(["transfer"]);
    });

    it("taken off: the whole payment row is blank — the boxes, the bank, the number, the date, the amount — in both copies; the rest of the paper is as it was; put back: filled again", async () => {
      render(<ReceiptDocumentPage />);
      await printButton();
      const box = screen.getByRole("checkbox", { name: "เติมวิธีชำระเงินที่บันทึกไว้ในใบเสร็จ" });
      fireEvent.click(box);
      expect(box).not.toBeChecked();
      for (const copyId of ["receipt-copy-original", "receipt-copy-duplicate"]) {
        const block = within(screen.getByTestId(copyId)).getByTestId("receipt-closing-block");
        expect(block.querySelectorAll('[data-checked="true"]')).toHaveLength(0);
        for (const k of ["bank", "no", "date", "amount"]) expect(block.querySelector(`[data-testid="receipt-pay-field-${k}"]`)!.textContent).toBe("");
      }
      expect(original().getByText("หักภาษี ณ ที่จ่ายทั้งสิ้น").closest("[data-row]")!.querySelector("[data-amount]")).toHaveTextContent("570.00");
      fireEvent.click(box);
      expect(box).toBeChecked();
      expect(ticked()).toEqual(["transfer"]);
    });

    it("the choice is for that print only — nothing is sent to the server and nothing is stored in the browser", async () => {
      const setItem = vi.spyOn(Storage.prototype, "setItem");
      try {
        render(<ReceiptDocumentPage />);
        await printButton();
        const writes = () => fetchMock.mock.calls.filter(([, i]) => ["POST", "PUT", "PATCH", "DELETE"].includes(String((i as RequestInit | undefined)?.method ?? "GET").toUpperCase()));
        fireEvent.click(screen.getByRole("checkbox", { name: "เติมวิธีชำระเงินที่บันทึกไว้ในใบเสร็จ" }));
        fireEvent.click(await printButton());
        expect(writes()).toHaveLength(0);
        expect(setItem).not.toHaveBeenCalled();
      } finally {
        setItem.mockRestore();
      }
      // A fresh page starts with it on again.
      cleanup();
      render(<ReceiptDocumentPage />);
      await printButton();
      expect(screen.getByRole("checkbox", { name: "เติมวิธีชำระเงินที่บันทึกไว้ในใบเสร็จ" })).toBeChecked();
    });

    it("no payment (an old receipt): no switch — there is nothing to fill — and the row is blank", async () => {
      answer = { ...answer, receipt: { payment: null, invoice: null, pays: PAYS } };
      render(<ReceiptDocumentPage />);
      await printButton();
      expect(screen.queryByRole("checkbox", { name: "เติมวิธีชำระเงินที่บันทึกไว้ในใบเสร็จ" })).not.toBeInTheDocument();
      expect(ticked()).toEqual([]);
    });

    it("a cancelled receipt's paper wears the ยกเลิก stamp (it can still be printed, never as a live one)", async () => {
      answer = { ...answer, document: { ...RECEIPT, status: "void", voidReason: "บันทึกยอดผิด" } };
      render(<ReceiptDocumentPage />);
      await printButton();
      expect(original().getByTestId("receipt-void-mark")).toBeInTheDocument();
    });
  });

  it("deleting it says the payment goes with it — and to void it instead if the customer has it", async () => {
    render(<ReceiptDocumentPage />);
    fireEvent.click(await screen.findByRole("button", { name: "ลบเอกสาร" }));
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("รายการรับชำระ 20,330.00 บาท ของ INV2026110001 จะถูกลบด้วย");
    expect(dialog).toHaveTextContent("ให้กด ยกเลิกใบเสร็จ แทน");
  });

  it("a voided one says so, offers no second void, and deleting it takes no payment", async () => {
    override = (path) =>
      path === "/api/accounting/documents/re1"
        ? json({
            document: { ...RECEIPT, status: "void", voidReason: "บันทึกยอดผิด" },
            seller: SELLER,
            impact: { ...IMPACT, status: "void", docNo: "RE2026110001", receiptPayment: { amountSatang: 2033000, voided: true, invoiceId: "inv1", invoiceNo: "INV2026110001" } },
            receipt: { payment: { ...PAYMENT, voidedAt: "x", voidReason: "บันทึกยอดผิด" }, invoice: null },
          })
        : undefined;
    render(<ReceiptDocumentPage />);
    expect(await screen.findByText("ใบเสร็จนี้ถูกยกเลิกแล้ว")).toBeInTheDocument();
    expect(screen.getByText("เหตุผล: บันทึกยอดผิด")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "ยกเลิกใบเสร็จ" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "ลบเอกสาร" }));
    const dialog = screen.getByRole("dialog");
    expect(dialog).not.toHaveTextContent("จะถูกลบด้วย");
    expect(dialog).toHaveTextContent("ใบเสร็จนี้ยกเลิกแล้ว");
  });

  it("voiding it is voiding its payment", async () => {
    render(<ReceiptDocumentPage />);
    fireEvent.click(await screen.findByRole("button", { name: "ยกเลิกใบเสร็จ" }));
    expect(screen.getByRole("dialog", { name: "ยกเลิกรายการรับชำระ?" })).toBeInTheDocument();
  });
});

describe("receivables", () => {
  const DATA = {
    today: "2026-11-18",
    groups: [
      {
        key: "co:co1", name: "บริษัท เอ จำกัด", outstandingSatang: 2033000, maxDaysOverdue: 48,
        buckets: { current: 0, d1_30: 0, d31_60: 2033000, d61_90: 0, d90plus: 0 },
        invoices: [{ id: "inv1", docNo: "INV2026110001", issueDate: "2026-09-01", dueDate: "2026-10-01", totalSatang: 2033000, paidSatang: 0, outstandingSatang: 2033000, daysOverdue: 48, bucket: "d31_60" }],
      },
    ],
    totals: { current: 0, d1_30: 0, d31_60: 2033000, d61_90: 0, d90plus: 0, all: 2033000 },
    missingCert50: [{ paymentId: "p9", invoiceId: "inv0", invoiceNo: "INV2026100004", buyerName: "บริษัท บี จำกัด", paidDate: "2026-10-20", receiptNo: "RE2026100002", whtPercent: 3, whtSatang: 30000 }],
    missingCert50Satang: 30000,
  };
  beforeEach(() => {
    override = (path) => (path === "/api/accounting/receivables" ? json(DATA) : path === "/api/accounting/payments/p9" ? json({ id: "p9" }) : undefined);
  });

  it("shows what is owed by customer and age, and the invoices behind it", async () => {
    render(<ReceivablesPage />);
    expect(await screen.findByTestId("receivables-summary")).toHaveTextContent("เกินกำหนดแล้ว฿20,330.00");
    const table = screen.getByTestId("ageing-table");
    fireEvent.click(within(table).getByRole("button", { name: /บริษัท เอ จำกัด/ }));
    expect(within(table).getByRole("link", { name: "INV2026110001" })).toHaveAttribute("href", "/accounting/invoices/inv1");
    expect(within(table).getByText("เกิน 48 วัน")).toBeInTheDocument();
  });

  it("ticks off a 50 ทวิ when the paper arrives", async () => {
    render(<ReceivablesPage />);
    const table = await screen.findByTestId("cert50-table");
    fireEvent.click(within(table).getByRole("button", { name: "ได้รับแล้ว" }));
    const dialog = screen.getByRole("dialog", { name: "หนังสือรับรองการหักภาษี (50 ทวิ)" });
    fireEvent.change(within(dialog).getByLabelText("เก็บไว้ที่"), { target: { value: "แฟ้ม 50 ทวิ 2569" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "บันทึก" }));
    await waitFor(() => expect(calls("/api/accounting/payments/p9", "PATCH")).toHaveLength(1));
    expect(bodyOf("/api/accounting/payments/p9", "PATCH")).toEqual({ cert50Received: true, cert50Note: "แฟ้ม 50 ทวิ 2569" });
  });
});

describe("the receipts list", () => {
  it("names each receipt's invoice, and totals the live ones", async () => {
    override = (path) =>
      path === "/api/accounting/documents"
        ? json([
            { id: "re2", docNo: "RE2026110002", status: "void", isTaxInvoice: true, issueDate: "2026-11-18", buyerName: "บริษัท บี", projectName: "", totalSatang: 50000, relatedDocId: "inv2", relatedDocNo: "INV2026110002" },
            { id: "re1", docNo: "RE2026110001", status: "issued", isTaxInvoice: true, issueDate: "2026-11-18", buyerName: "บริษัท เอ จำกัด", projectName: "", totalSatang: 2033000, relatedDocId: "inv1", relatedDocNo: "INV2026110001" },
          ])
        : undefined;
    render(<ReceiptListPage />);
    const table = await screen.findByTestId("receipt-table");
    expect(within(table).getByRole("link", { name: "INV2026110001" })).toHaveAttribute("href", "/accounting/invoices/inv1");
    expect(within(table).getByText("รวม (ไม่นับที่ยกเลิก)").closest("tr")).toHaveTextContent("20,330.00");
    expect(new URL(String(calls("/api/accounting/documents")[0][0]), "http://localhost").searchParams.get("type")).toBe("RE");
  });
});
