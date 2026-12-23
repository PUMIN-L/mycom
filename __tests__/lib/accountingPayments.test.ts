// @vitest-environment node
/**
 * Money received against an invoice (lib/accounting/payments.ts):
 *  • recording one issues its receipt (RE, our next number — a tax invoice
 *    for services), re-sums what the invoice has been paid, and fills the
 *    dashboard sale's receipt number, all in ONE transaction, the invoice
 *    locked first; refused for more than is owed, checked again under the lock;
 *  • an outside receipt number issues nothing of ours;
 *  • voiding needs a reason, voids the receipt with it (number kept);
 *  • the 50 ทวิ flag; receivables by age.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const conn = { query: vi.fn() };
vi.mock("@/app/lib/db", () => ({
  query: vi.fn(),
  withTransaction: vi.fn(async (fn: (c: typeof conn) => Promise<unknown>) => fn(conn)),
}));
import { query, withTransaction } from "@/app/lib/db";

vi.mock("@/app/lib/accounting/documents", () => ({ getAccDocument: vi.fn() }));
import { getAccDocument } from "@/app/lib/accounting/documents";
vi.mock("@/app/lib/accounting/settings", () => ({ getSellerProfile: vi.fn(async () => ({ seller: {}, versionId: "v1" })) }));
import { getSellerProfile } from "@/app/lib/accounting/settings";
vi.mock("@/app/lib/accounting/audit", () => ({ writeAudit: vi.fn(async () => {}) }));
import { writeAudit } from "@/app/lib/accounting/audit";
vi.mock("@/app/lib/accounting/numbering", () => ({ allocateDocNo: vi.fn(async () => "RE2026110001") }));
import { allocateDocNo } from "@/app/lib/accounting/numbering";

import { listPayments, paymentContext, receiptDetail, receivables, recordPayment, updateCert50, voidPayment } from "@/app/lib/accounting/payments";
import { recomputePaidSatang, syncSaleReceiptRef } from "@/app/lib/accounting/paymentLedger";
import type { PaymentInput } from "@/app/lib/accounting/paymentRules";
import { netTotalSql, overpaidSql, owingSql } from "@/app/lib/accounting/netTotal";

const actor = { userId: "admin-001", username: "admin" };

type Handler = [RegExp, (params: unknown[]) => unknown];
function router(handlers: Handler[]) {
  return async (sql: string, params: unknown[] = []) => {
    for (const [pattern, answer] of handlers) if (pattern.test(sql)) return [answer(params), []];
    return [[], []];
  };
}
const statements = () => vi.mocked(conn.query).mock.calls.map(([sql]) => String(sql));
const insertOf = (table: string) => {
  const call = vi.mocked(conn.query).mock.calls.find(([sql]) => String(sql).startsWith(`INSERT INTO ${table}`));
  if (!call) return null;
  const cols = String(call[0]).match(/\(([^)]+)\) VALUES/)![1].split(", ");
  return (col: string) => (call[1] as unknown[])[cols.indexOf(col)];
};

/** Services 19,000 + VAT 7% = 20,330 — the receipt will be the tax invoice. */
const INVOICE = {
  id: "inv1", docType: "INV", docNo: "INV2026110001", status: "issued", source: "internal", isTaxInvoice: false, issueDate: "2026-11-10",
  companyId: "co1", customerId: "c1", salespersonId: "sp1", buyerName: "บริษัท เอ จำกัด", buyerAddress: "1 ถนนงามวงศ์วาน",
  buyerTaxId: "0107537000114", buyerBranch: "00000", priceMode: "exclusive", vatRate: 7, vatBaseSatang: 1900000, vatSatang: 133000,
  totalSatang: 2033000, paidSatang: 0, customerPoNo: "PO-1", projectName: "", salesRecordId: "sale-1",
  lines: [{ lineType: "service", amountSatang: 1900000, name: "สอบเทียบ", qty: 1, unit: "งาน" }],
};
const PAYMENT: PaymentInput = {
  paidDate: "2026-11-18", method: "transfer", bankAccountId: "b1", amountSatang: 2033000, whtPercent: 3, whtSatang: 57000,
  feeSatang: 0, cert50Received: false, cert50Note: "", externalReceiptNo: "", note: "",
};
const PAYMENT_ROW = { id: "p1", documentId: "inv1", receiptId: "re1", receiptNo: "RE2026110001", paidDate: "2026-11-18", method: "transfer", amountSatang: 2033000, whtPercent: "3.00", whtSatang: 57000, feeSatang: 0, cert50Received: 0 };

/** The transaction's answers for a first, full payment. */
function firstPayment(over: { lockedStatus?: string; livePaid?: number; resum?: number } = {}) {
  conn.query.mockImplementation(router([
    [/SELECT status, totalSatang, vatSatang FROM acc_documents WHERE id = \? FOR UPDATE/, () => [{ status: over.lockedStatus ?? "issued", totalSatang: 2033000, vatSatang: 133000 }]],
    [/COALESCE\(SUM\(amountSatang\), 0\) AS paid/, () => [{ paid: over.resum ?? 2033000 }]],
    [/SELECT id, amountSatang, receiptId, vatSatang FROM acc_payments/, () => (over.livePaid ? [{ id: "p0", amountSatang: over.livePaid, receiptId: null }] : [])],
    [/SELECT receiptId, externalReceiptNo FROM acc_payments/, () => [{ receiptId: "re-new", externalReceiptNo: "" }]],
    [/SELECT id, docNo FROM acc_documents WHERE id IN/, () => [{ id: "re-new", docNo: "RE2026110001" }]],
  ]));
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-18T05:00:00.000Z"));
  vi.clearAllMocks();
  conn.query.mockReset();
  vi.mocked(query).mockReset();
  vi.mocked(query).mockImplementation(router([
    [/SELECT isActive FROM acc_bank_accounts/, () => [{ isActive: 1 }]],
    [/FROM acc_payments p/, () => [PAYMENT_ROW]],
  ]) as never);
  vi.mocked(getAccDocument).mockResolvedValue(INVOICE as never);
  vi.mocked(getSellerProfile).mockResolvedValue({ seller: {} as never, versionId: "v1" });
});
afterEach(() => {
  vi.useRealTimers();
});

describe("recordPayment", () => {
  it("issues the receipt — a tax invoice for services, with all the invoice's VAT on a full payment", async () => {
    firstPayment();
    const result = await recordPayment("inv1", PAYMENT, actor);

    expect(allocateDocNo).toHaveBeenCalledWith(conn, "RE", "2026-11-18");
    const re = insertOf("acc_documents")!;
    expect(re("docType")).toBe("RE");
    expect(re("docNo")).toBe("RE2026110001");
    expect(re("status")).toBe("issued");
    expect(re("isTaxInvoice")).toBe(1);
    expect(re("relatedDocId")).toBe("inv1");
    expect(re("issueDate")).toBe("2026-11-18");
    expect(re("totalSatang")).toBe(2033000);
    expect(re("vatSatang")).toBe(133000);
    expect(re("vatBaseSatang")).toBe(1900000);
    expect(re("paidSatang")).toBe(2033000);
    expect(re("buyerTaxId")).toBe("0107537000114");
    expect(re("sellerVersionId")).toBe("v1");
    expect(result.receipt).toMatchObject({ docNo: "RE2026110001", title: "ใบเสร็จรับเงิน/ใบกำกับภาษี" });
    expect(result.paidSatang).toBe(2033000);
  });

  // v67 (the owner, 2026-12-15): a receipt COPIES the customer from what it pays — the "no tax id" tick too — and is never
  // refused for lacking a tax id: an invoice issued before the rule has neither, and an issued invoice cannot be edited.
  it("copies the invoice's customer, the 'no tax id' tick (v67) with it — written as 1 or 0", async () => {
    firstPayment();
    vi.mocked(getAccDocument).mockResolvedValue({ ...INVOICE, buyerTaxId: "", buyerNoTaxId: true } as never);
    await recordPayment("inv1", PAYMENT, actor);
    expect([insertOf("acc_documents")!("buyerTaxId"), insertOf("acc_documents")!("buyerNoTaxId")]).toEqual(["", 1]);
    conn.query.mockClear();
    firstPayment();
    vi.mocked(getAccDocument).mockResolvedValue(INVOICE as never);
    await recordPayment("inv1", PAYMENT, actor);
    expect([insertOf("acc_documents")!("buyerTaxId"), insertOf("acc_documents")!("buyerNoTaxId")]).toEqual(["0107537000114", 0]);
  });

  it("is NOT refused for an invoice with neither a tax id nor the tick — its receipt must still be possible", async () => {
    firstPayment();
    vi.mocked(getAccDocument).mockResolvedValue({ ...INVOICE, buyerTaxId: "", buyerNoTaxId: false } as never);
    const result = await recordPayment("inv1", PAYMENT, actor);
    expect(result.receipt).not.toBeNull();
    expect([insertOf("acc_documents")!("buyerTaxId"), insertOf("acc_documents")!("buyerNoTaxId")]).toEqual(["", 0]);
  });

  it("records the payment against the invoice with its withholding, pointing at the receipt", async () => {
    firstPayment();
    await recordPayment("inv1", { ...PAYMENT, cert50Received: true, cert50Note: "แฟ้ม 50 ทวิ" }, actor);
    const p = insertOf("acc_payments")!;
    expect(p("documentId")).toBe("inv1");
    expect(p("receiptId")).toBe(insertOf("acc_documents")!("id"));
    expect(p("amountSatang")).toBe(2033000);
    expect(p("whtPercent")).toBe(3);
    expect(p("whtSatang")).toBe(57000);
    expect(p("cert50Received")).toBe(1);
    expect(p("cert50Note")).toBe("แฟ้ม 50 ทวิ");
    expect(p("bankAccountId")).toBe("b1");
  });

  it("re-sums the invoice's paid amount and fills the sale's receipt number, in the same transaction, invoice locked first", async () => {
    firstPayment({ resum: 2033000 });
    await recordPayment("inv1", PAYMENT, actor);
    const calls = vi.mocked(conn.query).mock.calls;
    expect(calls).toContainEqual(["UPDATE acc_documents SET paidSatang = ? WHERE id = ?", [2033000, "inv1"]]);
    expect(calls).toContainEqual(["UPDATE sales_records SET receiptRef = ? WHERE id = ?", ["RE2026110001", "sale-1"]]);
    const order = statements();
    const invoiceLock = order.findIndex((s) => /FROM acc_documents WHERE id = \? FOR UPDATE/.test(s));
    const paymentsLock = order.findIndex((s) => /FROM acc_payments WHERE documentId = \? AND voidedAt IS NULL FOR UPDATE/.test(s));
    expect(invoiceLock).toBeGreaterThan(-1);
    expect(invoiceLock).toBeLessThan(paymentsLock);
    expect(withTransaction).toHaveBeenCalledTimes(1);
    expect(writeAudit).toHaveBeenCalledWith(conn, expect.objectContaining({ action: "doc.issue", docNo: "RE2026110001" }));
    expect(writeAudit).toHaveBeenCalledWith(conn, expect.objectContaining({ action: "payment.create", documentId: "inv1", detail: expect.stringContaining("หัก ณ ที่จ่าย 3% 570.00") }));
    // Dates in the history read as the pages print them.
    expect(writeAudit).toHaveBeenCalledWith(conn, expect.objectContaining({ action: "payment.create", detail: expect.stringContaining("(โอนเงิน 18 พ.ย. 2026)") }));
  });

  it("a goods invoice was the tax invoice already — its receipt is a plain one", async () => {
    vi.mocked(getAccDocument).mockResolvedValue({ ...INVOICE, isTaxInvoice: true } as never);
    firstPayment();
    const result = await recordPayment("inv1", PAYMENT, actor);
    expect(insertOf("acc_documents")!("isTaxInvoice")).toBe(0);
    expect(result.receipt?.title).toBe("ใบเสร็จรับเงิน");
  });

  it("with an outside receipt number, issues no receipt and spends no number of ours", async () => {
    firstPayment();
    conn.query.mockImplementation(router([
      [/SELECT status, totalSatang, vatSatang/, () => [{ status: "issued", totalSatang: 2033000, vatSatang: 133000 }]],
      [/COALESCE\(SUM/, () => [{ paid: 2033000 }]],
      [/SELECT receiptId, externalReceiptNo FROM acc_payments/, () => [{ receiptId: null, externalReceiptNo: "เล่ม 3/45" }]],
    ]));
    const result = await recordPayment("inv1", { ...PAYMENT, externalReceiptNo: "เล่ม 3/45" }, actor);
    expect(allocateDocNo).not.toHaveBeenCalled();
    expect(insertOf("acc_documents")).toBeNull();
    expect(insertOf("acc_payments")!("receiptId")).toBeNull();
    expect(result.receipt).toBeNull();
    expect(vi.mocked(conn.query).mock.calls).toContainEqual(["UPDATE sales_records SET receiptRef = ? WHERE id = ?", ["เล่ม 3/45", "sale-1"]]);
    // ...nor needs our company set up
    expect(getSellerProfile).not.toHaveBeenCalled();
  });

  it("the payment that settles the invoice declares the VAT that is left, so the receipts add up to the invoice's", async () => {
    vi.mocked(getAccDocument).mockResolvedValue({ ...INVOICE, paidSatang: 1016500 } as never);
    conn.query.mockImplementation(router([
      [/SELECT status, totalSatang, vatSatang/, () => [{ status: "issued", totalSatang: 2033000, vatSatang: 133000 }]],
      [/COALESCE\(SUM/, () => [{ paid: 2033000 }]],
      [/SELECT id, amountSatang, receiptId, vatSatang FROM acc_payments/, () => [{ id: "p0", amountSatang: 1016500, receiptId: "re0" }]],
      [/SELECT id, vatSatang FROM acc_documents WHERE id IN/, () => [{ id: "re0", vatSatang: 66501 }]],
    ]));
    await recordPayment("inv1", { ...PAYMENT, amountSatang: 1016500, whtSatang: 28500 }, actor);
    expect(insertOf("acc_documents")!("vatSatang")).toBe(133000 - 66501);
    // Read with a lock: an earlier receipt committed while this one waited is not in the snapshot.
    expect(statements()).toContain("SELECT id, vatSatang FROM acc_documents WHERE id IN (?) FOR UPDATE");
  });

  it("refuses more than is owed when a payment landed meanwhile — checked again under the lock", async () => {
    firstPayment({ livePaid: 1000000 });
    await expect(recordPayment("inv1", PAYMENT, actor)).rejects.toMatchObject({ status: 409, message: "ยอดเกินยอดค้างชำระ — ตอนนี้ค้างอยู่ 10,330.00 บาท" });
    expect(insertOf("acc_payments")).toBeNull();
    expect(allocateDocNo).not.toHaveBeenCalled();
  });

  it("refuses a draft, a voided invoice, and a receipt, before opening a transaction", async () => {
    vi.mocked(getAccDocument).mockResolvedValue({ ...INVOICE, status: "draft" } as never);
    await expect(recordPayment("inv1", PAYMENT, actor)).rejects.toMatchObject({ status: 409, message: "ออกใบแจ้งหนี้ก่อนจึงจะรับชำระได้" });
    vi.mocked(getAccDocument).mockResolvedValue({ ...INVOICE, status: "void" } as never);
    await expect(recordPayment("inv1", PAYMENT, actor)).rejects.toMatchObject({ status: 409 });
    vi.mocked(getAccDocument).mockResolvedValue({ ...INVOICE, docType: "RE" } as never);
    await expect(recordPayment("inv1", PAYMENT, actor)).rejects.toMatchObject({ status: 404 });
    vi.mocked(getAccDocument).mockResolvedValue(null);
    await expect(recordPayment("inv1", PAYMENT, actor)).rejects.toMatchObject({ status: 404 });
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it("refuses a problem in the payment, in Thai, before opening a transaction", async () => {
    await expect(recordPayment("inv1", { ...PAYMENT, paidDate: "2026-11-19" }, actor)).rejects.toMatchObject({ status: 400, message: "วันที่รับเงินต้องไม่เกินวันนี้" });
    await expect(recordPayment("inv1", { ...PAYMENT, amountSatang: 2033001 }, actor)).rejects.toMatchObject({ status: 400, message: "ยอดเกินยอดค้างชำระของใบนี้" });
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it("refuses an account that is closed or gone", async () => {
    vi.mocked(query).mockImplementation(router([[/SELECT isActive FROM acc_bank_accounts/, () => [{ isActive: 0 }]]]) as never);
    await expect(recordPayment("inv1", PAYMENT, actor)).rejects.toMatchObject({ status: 400, message: "บัญชีธนาคารนี้ปิดใช้แล้ว — เลือกบัญชีอื่น" });
    vi.mocked(query).mockImplementation(router([]) as never);
    await expect(recordPayment("inv1", PAYMENT, actor)).rejects.toMatchObject({ status: 400 });
  });

  it("will not issue a receipt before our company is set up", async () => {
    vi.mocked(getSellerProfile).mockResolvedValue({ seller: {} as never, versionId: null });
    await expect(recordPayment("inv1", PAYMENT, actor)).rejects.toMatchObject({ status: 409 });
    expect(withTransaction).not.toHaveBeenCalled();
  });
});

describe("voidPayment", () => {
  function recorded(over: { voidedAt?: string | null; receiptStatus?: string } = {}) {
    conn.query.mockImplementation(router([
      [/SELECT documentId, groupId, billingNoteId FROM acc_payments WHERE id = \?$/, () => [{ documentId: "inv1" }]],
      [/SELECT docType, docNo, salesRecordId, customerPoNo, vatRate FROM acc_documents WHERE id = \? FOR UPDATE/, () => [{ docNo: "INV2026110001", salesRecordId: "sale-1" }]],
      [/SELECT id, receiptId, amountSatang, voidedAt FROM acc_payments WHERE id = \? FOR UPDATE/, () => [{ id: "p1", receiptId: "re1", amountSatang: 2033000, voidedAt: over.voidedAt ?? null }]],
      [/SELECT docNo, status FROM acc_documents WHERE id = \? FOR UPDATE/, () => [{ docNo: "RE2026110001", status: over.receiptStatus ?? "issued" }]],
      [/COALESCE\(SUM/, () => [{ paid: 0 }]],
      [/SELECT receiptId, externalReceiptNo FROM acc_payments/, () => []],
    ]));
  }

  it("needs a reason", async () => {
    await expect(voidPayment("p1", "   ", actor)).rejects.toMatchObject({ status: 400, message: "กรุณาบอกเหตุผลที่ยกเลิก" });
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it("voids the payment and its receipt (the number stays), the invoice owes it again, the sale loses the receipt number", async () => {
    recorded();
    await voidPayment("p1", "บันทึกยอดผิด", actor);
    const calls = vi.mocked(conn.query).mock.calls;
    expect(calls).toContainEqual([
      "UPDATE acc_payments SET voidedAt = ?, voidedBy = ?, voidReason = ? WHERE id = ?",
      ["2026-11-18T05:00:00.000Z", "admin", "บันทึกยอดผิด", "p1"],
    ]);
    expect(statements().some((s) => s.startsWith("UPDATE acc_documents SET status = 'void'"))).toBe(true);
    expect(statements().some((s) => s.startsWith("DELETE"))).toBe(false);
    expect(calls).toContainEqual(["UPDATE acc_documents SET paidSatang = ? WHERE id = ?", [0, "inv1"]]);
    expect(calls).toContainEqual(["UPDATE sales_records SET receiptRef = ? WHERE id = ?", ["", "sale-1"]]);
    expect(writeAudit).toHaveBeenCalledWith(conn, expect.objectContaining({ action: "doc.void", docNo: "RE2026110001" }));
    expect(writeAudit).toHaveBeenCalledWith(conn, expect.objectContaining({ action: "payment.void", documentId: "inv1", detail: expect.stringContaining("บันทึกยอดผิด") }));
  });

  it("locks the invoice before the payment — the order recording takes", async () => {
    recorded();
    await voidPayment("p1", "ผิด", actor);
    const order = statements();
    expect(order.findIndex((s) => s.startsWith("SELECT docType, docNo, salesRecordId, customerPoNo, vatRate FROM acc_documents"))).toBeLessThan(
      order.findIndex((s) => s.startsWith("SELECT id, receiptId, amountSatang, voidedAt FROM acc_payments"))
    );
  });

  it("refuses a payment voided already, and one that is not there", async () => {
    recorded({ voidedAt: "2026-11-17T00:00:00.000Z" });
    await expect(voidPayment("p1", "ผิด", actor)).rejects.toMatchObject({ status: 409 });
    conn.query.mockImplementation(router([]));
    await expect(voidPayment("p1", "ผิด", actor)).rejects.toMatchObject({ status: 404 });
  });

  // Step 6 — a deposit on a customer PO.
  describe("a deposit", () => {
    function deposit(deducted: number) {
      conn.query.mockImplementation(router([
        [/SELECT documentId, groupId, billingNoteId FROM acc_payments WHERE id = \?$/, () => [{ documentId: "so1" }]],
        [/SELECT docType, docNo, salesRecordId, customerPoNo, vatRate FROM acc_documents WHERE id = \? FOR UPDATE/, () => [{ docType: "SO", docNo: null, salesRecordId: null, customerPoNo: "PO-6611", vatRate: "7.00" }]],
        [/SELECT id, receiptId, amountSatang, voidedAt FROM acc_payments WHERE id = \? FOR UPDATE/, () => [{ id: "p1", receiptId: "re1", amountSatang: 3210000, voidedAt: null }]],
        [/SELECT vatBaseSatang FROM acc_documents WHERE id = \? FOR UPDATE/, () => [{ vatBaseSatang: 3000000 }]],
        [/SELECT id, amountSatang, receiptId FROM acc_payments WHERE documentId = \? AND voidedAt IS NULL/, () => [{ id: "p1", amountSatang: 3210000, receiptId: "re1" }]],
        [/SELECT id, vatBaseSatang FROM acc_documents WHERE id IN/, () => [{ id: "re1", vatBaseSatang: 3000000 }]],
        [/COALESCE\(SUM\(depositSatang\), 0\) AS d/, () => [{ d: deducted }]],
        [/SELECT docNo, status FROM acc_documents WHERE id = \? FOR UPDATE/, () => [{ docNo: "RE2026110007", status: "issued" }]],
        [/COALESCE\(SUM\(amountSatang\), 0\) AS paid/, () => [{ paid: 0 }]],
      ]));
    }

    it("cannot be voided while a delivery invoice has deducted it", async () => {
      deposit(1000000);
      await expect(voidPayment("p1", "ลูกค้าขอคืน", actor)).rejects.toMatchObject({ status: 409, message: expect.stringContaining("ลบใบแจ้งหนี้ที่หักมัดจำก่อน") });
      expect(statements().some((s) => s.startsWith("UPDATE"))).toBe(false);
    });

    it("is voided with its receipt otherwise — the PO's deposits re-summed, its history says so", async () => {
      deposit(0);
      await voidPayment("p1", "ลูกค้าขอคืน", actor);
      expect(vi.mocked(conn.query).mock.calls).toContainEqual(["UPDATE acc_documents SET paidSatang = ? WHERE id = ?", [0, "so1"]]);
      expect(writeAudit).toHaveBeenCalledWith(conn, expect.objectContaining({ action: "payment.void", documentId: "so1", docNo: "PO-6611", detail: expect.stringMatching(/^ยกเลิกเงินมัดจำ 32,100.00 บาท/) }));
    });
  });
});

describe("updateCert50", () => {
  it("marks the 50 ทวิ received, with where it is kept, and logs it on the invoice", async () => {
    conn.query.mockImplementation(router([
      [/SELECT documentId, whtSatang, voidedAt, groupId, billingNoteId FROM acc_payments/, () => [{ documentId: "inv1", whtSatang: 57000, voidedAt: null }]],
      [/SELECT docNo FROM acc_documents/, () => [{ docNo: "INV2026110001" }]],
    ]));
    await updateCert50("p1", { received: true, note: " แฟ้ม 50 ทวิ 2569 " }, actor);
    expect(vi.mocked(conn.query).mock.calls).toContainEqual(["UPDATE acc_payments SET cert50Received = ?, cert50Note = ? WHERE id = ?", [1, "แฟ้ม 50 ทวิ 2569", "p1"]]);
    expect(writeAudit).toHaveBeenCalledWith(conn, expect.objectContaining({ action: "payment.update", documentId: "inv1", detail: expect.stringContaining("แฟ้ม 50 ทวิ 2569") }));
  });

  it("refuses a voided payment, and one nothing was withheld from", async () => {
    conn.query.mockImplementation(router([[/FROM acc_payments/, () => [{ documentId: "inv1", whtSatang: 57000, voidedAt: "x" }]]]));
    await expect(updateCert50("p1", { received: true, note: "" }, actor)).rejects.toMatchObject({ status: 409 });
    conn.query.mockImplementation(router([[/FROM acc_payments/, () => [{ documentId: "inv1", whtSatang: 0, voidedAt: null }]]]));
    await expect(updateCert50("p1", { received: true, note: "" }, actor)).rejects.toMatchObject({ status: 409 });
  });
});

describe("paymentContext", () => {
  it("brings the customer's usual withholding, the service base, and which receipt it would issue", async () => {
    vi.mocked(query).mockImplementation(router([
      [/SELECT whtPercent FROM companies/, () => [{ whtPercent: "3.00" }]],
      [/FROM acc_payments p/, () => [PAYMENT_ROW]],
    ]) as never);
    const ctx = await paymentContext("inv1");
    expect(ctx).toMatchObject({ defaultWhtPercent: 3, serviceBaseSatang: 1900000, outstandingSatang: 2033000, receiptIsTaxInvoice: true });
    expect(ctx!.payments[0]).toMatchObject({ id: "p1", receiptNo: "RE2026110001", whtPercent: 3, netSatang: 2033000 - 57000 });
  });

  it("is null for anything but an invoice", async () => {
    vi.mocked(getAccDocument).mockResolvedValue({ ...INVOICE, docType: "RE" } as never);
    expect(await paymentContext("re1")).toBeNull();
  });
});

// v64, step 3.2b — the withholding's POOL of an invoice is the invoice AND its issued debit notes: the dialog suggests
// `suggestedWhtSatang(amount, whtTotalSatang, serviceBaseSatang, %)` with the pool's two figures (credit notes shrink
// both sides in proportion, so they are not taken off here).
describe("paymentContext — the withholding's pool (the invoice and its issued debit notes)", () => {
  /** Goods of 1,000.00 + VAT 70.00 = 1,070.00 — the tax invoice already. */
  const GOODS = {
    ...INVOICE, isTaxInvoice: true, vatBaseSatang: 100000, vatSatang: 7000, totalSatang: 107000,
    lines: [{ lineType: "goods", amountSatang: 100000, name: "เครื่อง", qty: 1, unit: "เครื่อง" }],
  };
  /** The debit notes the read finds, and their lines — answered by what the SQL asks for. */
  const poolDb = (dns: { id: string; totalSatang: number; vatBaseSatang: number; lines: { lineType: string; amountSatang: number }[] }[]) =>
    vi.mocked(query).mockImplementation(router([
      [/SELECT whtPercent FROM companies/, () => [{ whtPercent: "3.00" }]],
      [/docType = 'DN' AND status = 'issued'/, () => dns.map((d) => ({ id: d.id, relatedDocId: "inv1", totalSatang: d.totalSatang, vatBaseSatang: d.vatBaseSatang }))],
      [/FROM acc_document_lines WHERE documentId IN/, () => dns.flatMap((d) => d.lines.map((l) => ({ documentId: d.id, ...l })))],
      [/FROM acc_payments p/, () => [PAYMENT_ROW]],
    ]) as never);
  const dnSqls = () => vi.mocked(query).mock.calls.map(([sql]) => String(sql)).filter((s) => s.includes("docType = 'DN'"));
  const SERVICES_NOTE = { id: "dn1", totalSatang: 10700, vatBaseSatang: 10000, lines: [{ lineType: "service", amountSatang: 10000 }] };
  const GOODS_NOTE = { id: "dn2", totalSatang: 5350, vatBaseSatang: 5000, lines: [{ lineType: "goods", amountSatang: 5000 }] };

  it("a debit note of SERVICES on an invoice of goods: the pool's services (100.00) and total (1,070.00 + 107.00) — today it would say 0 services", async () => {
    vi.mocked(getAccDocument).mockResolvedValue({ ...GOODS, debitedSatang: 10700, debitedVatSatang: 700 } as never);
    poolDb([SERVICES_NOTE]);
    const ctx = (await paymentContext("inv1"))!;
    expect(ctx.serviceBaseSatang).toBe(10000);
    expect(ctx.whtTotalSatang).toBe(107000 + 10700);
    // What it owes is still the net figure: the invoice and its debit note together.
    expect(ctx.outstandingSatang).toBe(117700);
  });

  it("a debit note of GOODS on an invoice of services keeps the invoice's own services — and the total still takes the note in", async () => {
    vi.mocked(getAccDocument).mockResolvedValue({ ...INVOICE, debitedSatang: 5350, debitedVatSatang: 350 } as never);
    poolDb([GOODS_NOTE]);
    const ctx = (await paymentContext("inv1"))!;
    expect(ctx.serviceBaseSatang).toBe(1900000);
    expect(ctx.whtTotalSatang).toBe(2033000 + 5350);
  });

  it("with a credit note too: the pool is the invoice's GROSS total plus the debit notes (the credit shrinks both sides, as before)", async () => {
    // Services 19,000.00 + VAT = 20,330.00; half credited; a debit note of services 100.00 + VAT = 107.00.
    vi.mocked(getAccDocument).mockResolvedValue({ ...INVOICE, creditedSatang: 1016500, creditedVatSatang: 66500, debitedSatang: 10700, debitedVatSatang: 700 } as never);
    poolDb([SERVICES_NOTE]);
    const ctx = (await paymentContext("inv1"))!;
    expect(ctx.serviceBaseSatang).toBe(1900000 + 10000);
    expect(ctx.whtTotalSatang).toBe(2033000 + 10700);
    expect(ctx.outstandingSatang).toBe(2033000 - 1016500 + 10700);
  });

  it("reads the debit notes ONCE — their documents, then their lines — as a plain read, only for this invoice", async () => {
    vi.mocked(getAccDocument).mockResolvedValue({ ...GOODS, debitedSatang: 10700, debitedVatSatang: 700 } as never);
    poolDb([SERVICES_NOTE]);
    await paymentContext("inv1");
    expect(dnSqls()).toHaveLength(1);
    expect(dnSqls()[0]).not.toContain("FOR UPDATE");
    const docsCall = vi.mocked(query).mock.calls.find(([sql]) => String(sql).includes("docType = 'DN'"))!;
    expect(docsCall[1]).toEqual(["inv1"]);
    expect(vi.mocked(query).mock.calls.filter(([sql]) => /FROM acc_document_lines WHERE documentId IN/.test(String(sql)))).toHaveLength(1);
  });

  it("with no debit note: whtTotalSatang is the invoice's own total, the services are its own — and no debit note is asked for at all", async () => {
    poolDb([]);
    const ctx = (await paymentContext("inv1"))!;
    expect(ctx.whtTotalSatang).toBe(2033000);
    expect(ctx.serviceBaseSatang).toBe(1900000);
    expect(dnSqls()).toHaveLength(0);
    expect(vi.mocked(query).mock.calls.some(([sql]) => String(sql).includes("FROM acc_document_lines"))).toBe(false);
  });

  it("a credit note alone (nothing debited): the invoice's own gross total, still no debit-note read", async () => {
    vi.mocked(getAccDocument).mockResolvedValue({ ...INVOICE, creditedSatang: 1016500, creditedVatSatang: 66500, debitedSatang: 0 } as never);
    poolDb([]);
    const ctx = (await paymentContext("inv1"))!;
    expect(ctx.whtTotalSatang).toBe(2033000);
    expect(ctx.serviceBaseSatang).toBe(1900000);
    expect(dnSqls()).toHaveLength(0);
  });
});

describe("receivables", () => {
  it("open invoices by customer and age, and the 50 ทวิ still to come in", async () => {
    vi.mocked(query).mockImplementation(router([
      [/FROM acc_documents\s+WHERE docType = 'INV'/, () => [
        { id: "inv1", docNo: "INV2026110001", source: "internal", issueDate: "2026-09-01", dueDate: "2026-10-01", companyId: "co1", buyerName: "บริษัท เอ", totalSatang: 2033000, paidSatang: 1000000 },
      ]],
      [/FROM acc_payments p\s+JOIN acc_documents d/, () => [
        { id: "p1", documentId: "inv1", paidDate: "2026-10-05", whtPercent: "3.00", whtSatang: 30000, externalReceiptNo: "", invoiceNo: "INV2026110001", docType: "INV", buyerName: "บริษัท เอ", receiptNo: "RE2026100001" },
        // Step 6 — withholding on a deposit: it pays a customer PO, named by the PO.
        { id: "p2", documentId: "so1", paidDate: "2026-10-01", whtPercent: "3.00", whtSatang: 9000, externalReceiptNo: "", invoiceNo: "PO PO-6611", docType: "SO", buyerName: "บริษัท เอ", receiptNo: "RE2026100002" },
      ]],
    ]) as never);
    const r = await receivables("2026-11-18");
    expect(r.totals).toMatchObject({ all: 1033000, d31_60: 1033000 });
    expect(r.groups[0]).toMatchObject({ name: "บริษัท เอ", outstandingSatang: 1033000 });
    expect(r.missingCert50).toEqual([
      { paymentId: "p1", invoiceId: "inv1", invoiceNo: "INV2026110001", deposit: false, buyerName: "บริษัท เอ", paidDate: "2026-10-05", receiptNo: "RE2026100001", whtPercent: 3, whtSatang: 30000, billing: false },
      { paymentId: "p2", invoiceId: "so1", invoiceNo: "PO PO-6611", deposit: true, buyerName: "บริษัท เอ", paidDate: "2026-10-01", receiptNo: "RE2026100002", whtPercent: 3, whtSatang: 9000, billing: false },
    ]);
    expect(r.missingCert50Satang).toBe(39000);
    const certSql = vi.mocked(query).mock.calls.map(([sql]) => String(sql)).find((s) => s.includes("cert50Received = 0"))!;
    expect(certSql).toContain("COALESCE(d.docNo, CONCAT('PO ', d.customerPoNo)) AS invoiceNo");
  });
});

describe("the payment ledger", () => {
  it("re-sums live payments — never adds to the cached figure", async () => {
    conn.query.mockImplementation(router([[/COALESCE\(SUM/, () => [{ paid: "1500000" }]]]));
    expect(await recomputePaidSatang(conn as never, "inv1")).toBe(1500000);
    expect(statements()[0]).toContain("WHERE documentId = ? AND voidedAt IS NULL FOR UPDATE");
    expect(statements().some((s) => /paidSatang = paidSatang/.test(s))).toBe(false);
  });

  it("puts every live receipt number on the sale once, oldest first, cut to the column — read with locks", async () => {
    conn.query.mockImplementation(router([
      [/SELECT receiptId, externalReceiptNo FROM acc_payments/, () => [
        { receiptId: "re1", externalReceiptNo: "" },
        { receiptId: null, externalReceiptNo: "เล่ม 3/45" },
        { receiptId: "re1", externalReceiptNo: "" },
      ]],
      [/SELECT id, docNo FROM acc_documents WHERE id IN/, () => [{ id: "re1", docNo: "RE2026110001" }]],
    ]));
    await syncSaleReceiptRef(conn as never, "sale-1", "inv1");
    expect(vi.mocked(conn.query).mock.calls).toContainEqual(["UPDATE sales_records SET receiptRef = ? WHERE id = ?", ["RE2026110001, เล่ม 3/45", "sale-1"]]);
    expect(statements().filter((s) => s.startsWith("SELECT")).every((s) => s.endsWith("FOR UPDATE"))).toBe(true);

    conn.query.mockReset();
    const many = Array.from({ length: 30 }, (_, i) => `re${i}`);
    conn.query.mockImplementation(router([
      [/SELECT receiptId, externalReceiptNo FROM acc_payments/, () => many.map((id) => ({ receiptId: id, externalReceiptNo: "" }))],
      [/SELECT id, docNo FROM acc_documents WHERE id IN/, () => many.map((id, i) => ({ id, docNo: `RE20261100${String(i).padStart(2, "0")}` }))],
    ]));
    await syncSaleReceiptRef(conn as never, "sale-1", "inv1");
    const ref = vi.mocked(conn.query).mock.calls.find(([sql]) => String(sql).startsWith("UPDATE sales_records"))![1] as string[];
    expect(ref[0].length).toBe(255);
    expect(ref[0].endsWith("…")).toBe(true);
  });

  it("leaves the sales alone when the invoice has none", async () => {
    await syncSaleReceiptRef(conn as never, null, "inv1");
    expect(conn.query).not.toHaveBeenCalled();
  });
});

// Step 7 — each payment keeps its share of VAT; what came in against a billing note goes as it came.
describe("a payment's own share of VAT", () => {
  it("is kept on the payment itself", async () => {
    vi.mocked(getAccDocument).mockResolvedValue(INVOICE as never);
    firstPayment();
    await recordPayment("inv1", PAYMENT, actor);
    expect(insertOf("acc_payments")!("vatSatang")).toBe(133000);
  });

  it("is what counts for the invoice — a receipt covering several invoices declares more than its share", async () => {
    vi.mocked(getAccDocument).mockResolvedValue({ ...INVOICE, paidSatang: 1016500 } as never);
    conn.query.mockImplementation(router([
      [/SELECT status, totalSatang, vatSatang/, () => [{ status: "issued", totalSatang: 2033000, vatSatang: 133000 }]],
      [/COALESCE\(SUM/, () => [{ paid: 2033000 }]],
      // An earlier share, under a billing note's receipt (whose own VAT is larger).
      [/SELECT id, amountSatang, receiptId, vatSatang FROM acc_payments/, () => [{ id: "p0", amountSatang: 1016500, receiptId: "re-bn", vatSatang: 66500 }]],
      [/SELECT id, vatSatang FROM acc_documents WHERE id IN/, () => [{ id: "re-bn", vatSatang: 999999 }]],
    ]));
    await recordPayment("inv1", { ...PAYMENT, amountSatang: 1016500, whtSatang: 28500 }, actor);
    expect(insertOf("acc_documents")!("vatSatang")).toBe(133000 - 66500);
    expect(statements().some((s) => s.startsWith("SELECT id, vatSatang FROM acc_documents"))).toBe(false);
  });
});

describe("a payment received against a billing note", () => {
  function group(over: { voided?: boolean } = {}) {
    conn.query.mockImplementation(router([
      [/SELECT documentId, groupId, billingNoteId FROM acc_payments WHERE id = \?$/, () => [{ documentId: "A", groupId: "g1", billingNoteId: "bn1" }]],
      [/SELECT docNo FROM acc_documents WHERE id = \? FOR UPDATE/, () => [{ docNo: "BN2026110001" }]],
      [/SELECT id, documentId FROM acc_payments WHERE groupId = \?$/, () => [{ id: "p1", documentId: "A" }, { id: "p2", documentId: "B" }]],
      [/SELECT id, docNo, salesRecordId FROM acc_documents WHERE id IN/, () => [{ id: "A", docNo: "INV2026110001", salesRecordId: "sale-A" }, { id: "B", docNo: "INV2026110002", salesRecordId: null }]],
      [/SELECT id, documentId, receiptId, amountSatang, voidedAt FROM acc_payments WHERE groupId = \? FOR UPDATE/, () => [
        { id: "p1", documentId: "A", receiptId: "re1", amountSatang: 107000, voidedAt: over.voided ? "x" : null },
        { id: "p2", documentId: "B", receiptId: "re2", amountSatang: 53500, voidedAt: over.voided ? "x" : null },
      ]],
      [/SELECT docNo, status FROM acc_documents WHERE id = \? FOR UPDATE/, (p) => [{ docNo: p[0] === "re1" ? "RE2026110007" : "RE2026110008", status: "issued" }]],
      [/COALESCE\(SUM\(amountSatang\), 0\) AS paid/, () => [{ paid: 0 }]],
      [/COALESCE\(SUM\(whtSatang\), 0\) AS w/, () => [{ w: 1500 }]],
      [/SELECT documentId, whtSatang, voidedAt, groupId, billingNoteId FROM acc_payments/, () => [{ documentId: "B", whtSatang: 1500, voidedAt: null, groupId: "g1", billingNoteId: "bn1" }]],
      [/SELECT docNo FROM acc_documents WHERE id = \?$/, () => [{ docNo: "BN2026110001" }]],
    ]));
  }

  it("is voided whole — every invoice's share and both receipts — the note first, then its invoices", async () => {
    group();
    await voidPayment("p1", "เช็คเด้ง", actor);
    const order = statements();
    expect(order.indexOf("SELECT docNo FROM acc_documents WHERE id = ? FOR UPDATE")).toBeLessThan(order.findIndex((s) => s.startsWith("SELECT id, docNo, salesRecordId FROM acc_documents WHERE id IN")));
    const calls = vi.mocked(conn.query).mock.calls;
    expect(calls).toContainEqual(["UPDATE acc_payments SET voidedAt = ?, voidedBy = ?, voidReason = ? WHERE groupId = ? AND voidedAt IS NULL", [expect.any(String), "admin", "เช็คเด้ง", "g1"]]);
    expect(statements().filter((s) => s.startsWith("UPDATE acc_documents SET status = 'void'"))).toHaveLength(2);
    expect(calls).toContainEqual(["UPDATE acc_documents SET paidSatang = ? WHERE id = ?", [0, "A"]]);
    expect(calls).toContainEqual(["UPDATE acc_documents SET paidSatang = ? WHERE id = ?", [0, "B"]]);
    expect(writeAudit).toHaveBeenCalledWith(conn, expect.objectContaining({ action: "payment.void", documentId: "bn1", detail: expect.stringContaining("1,605.00") }));
    expect(writeAudit).toHaveBeenCalledWith(conn, expect.objectContaining({ action: "payment.void", documentId: "A", detail: expect.stringContaining("ตามใบวางบิล BN2026110001") }));
  });

  it("refuses to void it twice", async () => {
    group({ voided: true });
    await expect(voidPayment("p1", "ซ้ำ", actor)).rejects.toMatchObject({ status: 409 });
  });

  it("has ONE 50 ทวิ for all its shares — marked on every one that was withheld", async () => {
    group();
    await updateCert50("p2", { received: true, note: "แฟ้ม 50 ทวิ 2569" }, actor);
    expect(vi.mocked(conn.query).mock.calls).toContainEqual(["UPDATE acc_payments SET cert50Received = ?, cert50Note = ? WHERE groupId = ? AND whtSatang > 0", [1, "แฟ้ม 50 ทวิ 2569", "g1"]]);
    expect(writeAudit).toHaveBeenCalledWith(conn, expect.objectContaining({ action: "payment.update", documentId: "bn1", detail: expect.stringContaining("15.00 บาท") }));
  });
});

describe("receiptDetail — a billing note's receipt", () => {
  it("adds its payments up, and lists each invoice it pays with how much of it", async () => {
    vi.mocked(query).mockImplementation(router([
      [/WHERE p\.receiptId = \?/, () => [
        { ...PAYMENT_ROW, id: "p1", documentId: "A", amountSatang: 107000, whtSatang: 0, groupId: "g1", billingNoteId: "bn1" },
        { ...PAYMENT_ROW, id: "p2", documentId: "B", amountSatang: 53500, whtSatang: 1500, groupId: "g1", billingNoteId: "bn1" },
      ]],
      [/FROM acc_documents WHERE id IN/, () => [
        { id: "A", docType: "INV", docNo: "INV2026110001", customerPoNo: "", issueDate: "2026-11-01", dueDate: "2026-12-01", vatRate: "7.00", totalSatang: 107000 },
        { id: "B", docType: "INV", docNo: "INV2026110002", customerPoNo: "", issueDate: "2026-11-05", dueDate: null, vatRate: "0.00", totalSatang: 160000 },
      ]],
    ]) as never);
    vi.mocked(getAccDocument).mockResolvedValue({ id: "bn1", docType: "BN", docNo: "BN2026110001", issueDate: "2026-11-19", totalSatang: 160500, paidSatang: 0, lines: [] } as never);
    const detail = await receiptDetail("re1", "bn1");
    expect(detail.invoice).toBeNull();
    expect(detail.payment).toMatchObject({ amountSatang: 160500, whtSatang: 1500 });
    expect(detail.billing).toEqual({
      id: "bn1",
      docNo: "BN2026110001",
      issueDate: "2026-11-19",
      invoices: [
        { id: "A", docNo: "INV2026110001", issueDate: "2026-11-01", amountSatang: 107000 },
        { id: "B", docNo: "INV2026110002", issueDate: "2026-11-05", amountSatang: 53500 },
      ],
    });
  });
});

// The receipt's paper (the owner's FlowAccount receipt sample, 2026-12-10) lists the documents it pays: `pays`.
describe("receiptDetail — pays, the documents a receipt pays (for its paper)", () => {
  const BANK = { bankName: "กสิกรไทย", accountNo: "123-4-56789-0" };
  const sqlCalls = () => vi.mocked(query).mock.calls.map(([sql]) => String(sql));

  /** A billing note's receipt: A (7% VAT, in full) and B (no VAT, 535.00 of 1,600.00 + 15.00 withheld). */
  function billingReceipt(extra: Record<string, unknown>[] = []) {
    vi.mocked(query).mockImplementation(router([
      [/WHERE p\.receiptId = \?/, () => [
        { ...PAYMENT_ROW, ...BANK, id: "p1", documentId: "A", amountSatang: 107000, whtSatang: 0, groupId: "g1", billingNoteId: "bn1" },
        { ...PAYMENT_ROW, ...BANK, id: "p2", documentId: "B", amountSatang: 53500, whtSatang: 1500, groupId: "g1", billingNoteId: "bn1" },
        ...extra,
      ]],
      [/FROM acc_documents WHERE id IN/, () => [
        { id: "A", docType: "INV", docNo: "INV2026110001", customerPoNo: "", issueDate: "2026-11-01", dueDate: "2026-12-01", vatRate: "7.00", totalSatang: 107000 },
        { id: "B", docType: "INV", docNo: "INV2026110002", customerPoNo: "PO-9", issueDate: "2026-11-05", dueDate: null, vatRate: "0.00", totalSatang: 160000 },
        { id: "C", docType: "INV", docNo: "INV2026110003", customerPoNo: "", issueDate: "2026-11-06", dueDate: null, vatRate: "7.00", totalSatang: 5000 },
      ]],
      [/FROM acc_document_lines WHERE documentId IN/, () => [
        { documentId: "A", name: "ปั๊มน้ำ", qty: "2.00", unit: "ชิ้น" },
        { documentId: "B", name: "ค่าขนส่ง", qty: "1.00", unit: "ครั้ง" },
        { documentId: "A", name: "ท่อ", qty: "10.50", unit: "เมตร" },
        { documentId: "C", name: "น็อต", qty: "1.00", unit: "ตัว" },
      ]],
    ]) as never);
    vi.mocked(getAccDocument).mockResolvedValue({ id: "bn1", docType: "BN", docNo: "BN2026110001", issueDate: "2026-11-19", totalSatang: 160500, paidSatang: 0, lines: [] } as never);
  }

  it("a billing note's: one entry per invoice paid, in the order the payments were made, each with ITS OWN figures and items", async () => {
    billingReceipt();
    const detail = await receiptDetail("re1", "bn1", 160500);
    expect(detail.pays).toEqual([
      {
        id: "A", docType: "INV", docNo: "INV2026110001", customerPoNo: "", issueDate: "2026-11-01", dueDate: "2026-12-01", vatRate: 7,
        totalSatang: 107000, amountSatang: 107000, whtSatang: 0,
        lines: [{ name: "ปั๊มน้ำ", qty: 2, unit: "ชิ้น" }, { name: "ท่อ", qty: 10.5, unit: "เมตร" }],
      },
      {
        id: "B", docType: "INV", docNo: "INV2026110002", customerPoNo: "PO-9", issueDate: "2026-11-05", dueDate: null, vatRate: 0,
        totalSatang: 160000, amountSatang: 53500, whtSatang: 1500,
        lines: [{ name: "ค่าขนส่ง", qty: 1, unit: "ครั้ง" }],
      },
    ]);
  });

  it("an invoice paid by two of the receipt's payments is one entry with them added up", async () => {
    billingReceipt([{ ...PAYMENT_ROW, id: "p3", documentId: "A", amountSatang: 1000, whtSatang: 30, groupId: "g1", billingNoteId: "bn1" }]);
    const detail = await receiptDetail("re1", "bn1", 161500);
    expect(detail.pays.map((p) => [p.id, p.amountSatang, p.whtSatang])).toEqual([["A", 108000, 30], ["B", 53500, 1500]]);
  });

  it("reads the invoices in ONE query and their items in ONE — however many invoices there are — plus the payments (three reads in all)", async () => {
    billingReceipt([{ ...PAYMENT_ROW, id: "p3", documentId: "C", amountSatang: 5000, whtSatang: 0, groupId: "g1", billingNoteId: "bn1" }]);
    const detail = await receiptDetail("re1", "bn1", 165500);
    expect(detail.pays).toHaveLength(3);
    const sql = sqlCalls();
    expect(sql).toHaveLength(3);
    expect(sql.filter((s) => /FROM acc_documents WHERE id IN/.test(s))).toHaveLength(1);
    expect(sql.filter((s) => /FROM acc_document_lines WHERE documentId IN/.test(s))).toHaveLength(1);
    // The IN lists carry every invoice, once.
    const docsCall = vi.mocked(query).mock.calls.find(([s]) => /FROM acc_documents WHERE id IN/.test(String(s)))!;
    expect(docsCall[1]).toEqual(["A", "B", "C"]);
    expect(vi.mocked(getAccDocument)).toHaveBeenCalledTimes(1);
  });

  it("a billing note whose payments are gone has no entries — and reads nothing more", async () => {
    vi.mocked(query).mockImplementation(router([[/WHERE p\.receiptId = \?/, () => []]]) as never);
    vi.mocked(getAccDocument).mockResolvedValue({ id: "bn1", docType: "BN", docNo: "BN2026110001", issueDate: "2026-11-19", totalSatang: 0, paidSatang: 0, lines: [] } as never);
    const detail = await receiptDetail("re1", "bn1", 0);
    expect(detail.pays).toEqual([]);
    expect(detail.payment).toBeNull();
    expect(sqlCalls()).toHaveLength(1);
  });

  const INV = {
    id: "inv1", docType: "INV", docNo: "INV2026110001", issueDate: "2026-11-10", dueDate: "2026-12-10", vatRate: 7, customerPoNo: "PO-1",
    totalSatang: 2033000, paidSatang: 0,
    lines: [{ name: "สอบเทียบ", qty: 1, unit: "งาน", lineType: "service", amountSatang: 1900000 }, { name: "ค่าเดินทาง", qty: 2, unit: "วัน", lineType: "service", amountSatang: 0 }],
  };

  it("an invoice's: ONE entry — its own figures and items, what the receipt's payment settles and withholds", async () => {
    vi.mocked(getAccDocument).mockResolvedValue(INV as never);
    vi.mocked(query).mockImplementation(router([[/WHERE p\.receiptId = \?/, () => [{ ...PAYMENT_ROW, ...BANK, amountSatang: 1000000, whtSatang: 28500 }]]]) as never);
    const detail = await receiptDetail("re1", "inv1", 1000000);
    expect(detail.pays).toEqual([
      {
        id: "inv1", docType: "INV", docNo: "INV2026110001", customerPoNo: "PO-1", issueDate: "2026-11-10", dueDate: "2026-12-10", vatRate: 7,
        totalSatang: 2033000, amountSatang: 1000000, whtSatang: 28500,
        lines: [{ name: "สอบเทียบ", qty: 1, unit: "งาน" }, { name: "ค่าเดินทาง", qty: 2, unit: "วัน" }],
      },
    ]);
    // Only the payments are read — the invoice came with its items already.
    expect(sqlCalls()).toHaveLength(1);
  });

  it("the receipt's payments on it are added up (a receipt can carry more than one payment)", async () => {
    vi.mocked(getAccDocument).mockResolvedValue(INV as never);
    vi.mocked(query).mockImplementation(router([[/WHERE p\.receiptId = \?/, () => [
      { ...PAYMENT_ROW, id: "p1", amountSatang: 1000000, whtSatang: 28500 },
      { ...PAYMENT_ROW, id: "p2", amountSatang: 500000, whtSatang: 1500 },
    ]]]) as never);
    const detail = await receiptDetail("re1", "inv1", 1500000);
    expect(detail.pays).toHaveLength(1);
    expect(detail.pays[0]).toMatchObject({ amountSatang: 1500000, whtSatang: 30000 });
  });

  it("no payment row found: the receipt's own total (given by the caller) and no withholding", async () => {
    vi.mocked(getAccDocument).mockResolvedValue(INV as never);
    vi.mocked(query).mockImplementation(router([[/WHERE p\.receiptId = \?/, () => []]]) as never);
    const detail = await receiptDetail("re1", "inv1", 2033000);
    expect(detail.payment).toBeNull();
    expect(detail.pays).toHaveLength(1);
    expect(detail.pays[0]).toMatchObject({ amountSatang: 2033000, whtSatang: 0, totalSatang: 2033000 });
    // …and with no total given at all, nothing is invented.
    const bare = await receiptDetail("re1", "inv1");
    expect(bare.pays[0]).toMatchObject({ amountSatang: 0, whtSatang: 0 });
  });

  it("a deposit's (a customer PO): ONE entry typed SO, with the PO's number, items and no due date", async () => {
    vi.mocked(getAccDocument).mockResolvedValue({
      id: "so1", docType: "SO", docNo: null, issueDate: "2026-12-05", dueDate: null, vatRate: 7, customerPoNo: "PO-6611", totalSatang: 5350000, paidSatang: 1070000,
      lines: [{ name: "เครื่องวัดความหนา", qty: 1, unit: "เครื่อง", lineType: "goods", amountSatang: 5000000 }],
    } as never);
    vi.mocked(query).mockImplementation(router([[/WHERE p\.receiptId = \?/, () => [{ ...PAYMENT_ROW, documentId: "so1", amountSatang: 1070000, whtSatang: 0 }]]]) as never);
    const detail = await receiptDetail("re1", "so1", 1070000);
    expect(detail.pays).toEqual([
      {
        id: "so1", docType: "SO", docNo: null, customerPoNo: "PO-6611", issueDate: "2026-12-05", dueDate: null, vatRate: 7,
        totalSatang: 5350000, amountSatang: 1070000, whtSatang: 0, lines: [{ name: "เครื่องวัดความหนา", qty: 1, unit: "เครื่อง" }],
      },
    ]);
  });

  it("a receipt whose invoice is gone has no entries", async () => {
    vi.mocked(getAccDocument).mockResolvedValue(null as never);
    vi.mocked(query).mockImplementation(router([[/WHERE p\.receiptId = \?/, () => [PAYMENT_ROW]]]) as never);
    expect((await receiptDetail("re1", "gone", 100)).pays).toEqual([]);
    expect((await receiptDetail("re1", null, 100)).pays).toEqual([]);
  });

  it("the payment the paper gets carries the bank's NAME and the account NUMBER separately — an invoice's receipt and a billing note's alike", async () => {
    vi.mocked(getAccDocument).mockResolvedValue(INV as never);
    vi.mocked(query).mockImplementation(router([[/WHERE p\.receiptId = \?/, () => [{ ...PAYMENT_ROW, ...BANK }]]]) as never);
    const single = await receiptDetail("re1", "inv1", 1);
    expect(single.payment).toMatchObject({ bankName: "กสิกรไทย", accountNo: "123-4-56789-0", bankLabel: "กสิกรไทย 123-4-56789-0" });

    billingReceipt();
    const group = await receiptDetail("re1", "bn1", 160500);
    expect(group.payment).toMatchObject({ bankName: "กสิกรไทย", accountNo: "123-4-56789-0", amountSatang: 160500, whtSatang: 1500 });
  });

  it("a cash payment has no bank: both are empty strings, never undefined", async () => {
    vi.mocked(getAccDocument).mockResolvedValue(INV as never);
    vi.mocked(query).mockImplementation(router([[/WHERE p\.receiptId = \?/, () => [{ ...PAYMENT_ROW, method: "cash", bankName: null, accountNo: null }]]]) as never);
    const detail = await receiptDetail("re1", "inv1", 1);
    expect(detail.payment).toMatchObject({ bankName: "", accountNo: "", bankLabel: "" });
  });

  // The paper says one withholding: the table's rows and the payment row come from the same payments, to the satang.
  describe("the payment and the documents agree — what the rows add up to is what the payment says", () => {
    const sumOf = (pays: { amountSatang: number; whtSatang: number }[]) => ({ amountSatang: pays.reduce((s, p) => s + p.amountSatang, 0), whtSatang: pays.reduce((s, p) => s + p.whtSatang, 0) });

    it("a billing note's (two invoices, a withholding on one)", async () => {
      billingReceipt();
      const d = await receiptDetail("re1", "bn1", 160500);
      expect(sumOf(d.pays)).toEqual({ amountSatang: d.payment!.amountSatang, whtSatang: d.payment!.whtSatang });
      expect(d.payment).toMatchObject({ amountSatang: 160500, whtSatang: 1500 });
    });

    it("an invoice's, even when the receipt carries two payments: the payment is their sum, as the one row is", async () => {
      vi.mocked(getAccDocument).mockResolvedValue(INV as never);
      vi.mocked(query).mockImplementation(router([[/WHERE p\.receiptId = \?/, () => [
        { ...PAYMENT_ROW, id: "p1", amountSatang: 1000000, whtSatang: 28500, feeSatang: 100 },
        { ...PAYMENT_ROW, id: "p2", amountSatang: 500000, whtSatang: 1500, feeSatang: 50 },
      ]]]) as never);
      const d = await receiptDetail("re1", "inv1", 1500000);
      expect(sumOf(d.pays)).toEqual({ amountSatang: 1500000, whtSatang: 30000 });
      expect(d.payment).toMatchObject({ amountSatang: 1500000, whtSatang: 30000, feeSatang: 150, netSatang: 1500000 - 30000 - 150 });
      // …and the first row's own identity is kept (the page's links and void button use it).
      expect(d.payment!.id).toBe("p1");
    });

    it("a deposit's", async () => {
      vi.mocked(getAccDocument).mockResolvedValue({
        id: "so1", docType: "SO", docNo: null, issueDate: "2026-12-05", dueDate: null, vatRate: 7, customerPoNo: "PO-6611", totalSatang: 5350000, paidSatang: 1070000,
        lines: [{ name: "เครื่องวัดความหนา", qty: 1, unit: "เครื่อง", lineType: "goods", amountSatang: 5000000 }],
      } as never);
      vi.mocked(query).mockImplementation(router([[/WHERE p\.receiptId = \?/, () => [{ ...PAYMENT_ROW, documentId: "so1", amountSatang: 1070000, whtSatang: 0 }]]]) as never);
      const d = await receiptDetail("re1", "so1", 1070000);
      expect(sumOf(d.pays)).toEqual({ amountSatang: d.payment!.amountSatang, whtSatang: d.payment!.whtSatang });
    });

    it("no payment row: both say the receipt's own total and nothing withheld (the caller's total only fills the document)", async () => {
      vi.mocked(getAccDocument).mockResolvedValue(INV as never);
      vi.mocked(query).mockImplementation(router([[/WHERE p\.receiptId = \?/, () => []]]) as never);
      const d = await receiptDetail("re1", "inv1", 2033000);
      expect(d.payment).toBeNull();
      expect(sumOf(d.pays)).toEqual({ amountSatang: 2033000, whtSatang: 0 });
    });
  });

  it("the bank's two fields are added ONLY here: a payment read any other way (the invoice's list) has none", async () => {
    vi.mocked(query).mockImplementation(router([[/FROM acc_payments p/, () => [{ ...PAYMENT_ROW, ...BANK }]]]) as never);
    const [p] = await listPayments("inv1");
    expect(p).not.toHaveProperty("bankName");
    expect(p).not.toHaveProperty("accountNo");
    expect(p.bankLabel).toBe("กสิกรไทย 123-4-56789-0");
  });

  it("a stored 'none' (ไม่ระบุ) is read back as 'none' — the other methods as they are, an unknown one still as a transfer", async () => {
    for (const [stored, read] of [["none", "none"], ["transfer", "transfer"], ["cash", "cash"], ["cheque", "cheque"], ["bitcoin", "transfer"], ["", "transfer"]] as const) {
      vi.mocked(query).mockImplementation(router([[/FROM acc_payments p/, () => [{ ...PAYMENT_ROW, method: stored }]]]) as never);
      const [p] = await listPayments("inv1");
      expect(p.method).toBe(read);
    }
  });
});

// Step 8 — what credit notes took off an invoice, as its payments see it.
describe("payments after a credit note", () => {
  /** Half of the services credited: 10,165.00 off (VAT 665.00) — 10,165.00 left to pay, VAT 665.00 of it. */
  const CREDITED = { t: 1016500, v: 66500, b: 950000 };
  const creditedDb = (over: { livePaid?: number } = {}) =>
    conn.query.mockImplementation(router([
      [/SELECT status, totalSatang, vatSatang FROM acc_documents WHERE id = \? FOR UPDATE/, () => [{ status: "issued", totalSatang: 2033000, vatSatang: 133000 }]],
      [/relatedDocId = \? AND docType = 'CN'/, () => [CREDITED]],
      [/COALESCE\(SUM\(amountSatang\), 0\) AS paid/, () => [{ paid: 1016500 }]],
      [/SELECT id, amountSatang, receiptId, vatSatang FROM acc_payments/, () => (over.livePaid ? [{ id: "p0", amountSatang: over.livePaid, receiptId: null }] : [])],
      [/SELECT receiptId, externalReceiptNo FROM acc_payments/, () => [{ receiptId: "re-new", externalReceiptNo: "" }]],
      [/SELECT id, docNo FROM acc_documents WHERE id IN/, () => [{ id: "re-new", docNo: "RE2026110001" }]],
    ]));

  it("asks only for what is left, its credit notes taken off", async () => {
    vi.mocked(getAccDocument).mockResolvedValue({ ...INVOICE, creditedSatang: 1016500 } as never);
    vi.mocked(query).mockImplementation(router([[/SELECT whtPercent FROM companies/, () => [{ whtPercent: "3.00" }]]]) as never);
    expect((await paymentContext("inv1"))!.outstandingSatang).toBe(1016500);
    await expect(recordPayment("inv1", PAYMENT, actor)).rejects.toMatchObject({ status: 400 });
  });

  it("the receipt declares the VAT the invoice has left after the credit note — read under the invoice's lock", async () => {
    vi.mocked(getAccDocument).mockResolvedValue({ ...INVOICE, creditedSatang: 1016500 } as never);
    creditedDb();
    await recordPayment("inv1", { ...PAYMENT, amountSatang: 1016500, whtSatang: 28500 }, actor);
    const re = insertOf("acc_documents")!;
    expect(re("totalSatang")).toBe(1016500);
    expect(re("vatSatang")).toBe(66500);
    expect(insertOf("acc_payments")!("vatSatang")).toBe(66500);
    const sql = statements();
    expect(sql.find((s) => s.includes("AS t, COALESCE(SUM(vatSatang)"))).toContain("FOR UPDATE");
    expect(sql.findIndex((s) => s.startsWith("SELECT status, totalSatang, vatSatang"))).toBeLessThan(sql.findIndex((s) => s.includes("AS t, COALESCE(SUM(vatSatang)")));
  });

  it("refuses what a credit note issued meanwhile took off — checked again under the lock", async () => {
    // The page was opened before the credit note: it still thinks 20,330.00 is owed.
    creditedDb();
    await expect(recordPayment("inv1", PAYMENT, actor)).rejects.toMatchObject({ status: 409, message: "ยอดเกินยอดค้างชำระ — ตอนนี้ค้างอยู่ 10,165.00 บาท" });
    expect(insertOf("acc_payments")).toBeNull();
  });

  it("receivables count what is left after credit notes, and list the money due back to customers", async () => {
    vi.mocked(query).mockImplementation(router([
      [/FROM acc_documents\s+WHERE docType = 'INV' AND status = 'issued' AND paidSatang > /, () => [
        { id: "inv2", docNo: "INV2026110002", buyerName: "ร้าน บี", totalSatang: 214000, creditedSatang: 107000, paidSatang: 214000 },
        // Refunded already, as the cache may still say for a moment — nothing due.
        { id: "inv3", docNo: "INV2026110003", buyerName: "ร้าน ซี", totalSatang: 214000, creditedSatang: 107000, paidSatang: 107000 },
      ]],
      [/FROM acc_documents\s+WHERE docType = 'INV'/, () => [
        { id: "inv1", docNo: "INV2026110001", source: "internal", issueDate: "2026-11-01", dueDate: "2026-12-01", companyId: "co1", buyerName: "บริษัท เอ", totalSatang: 1016500, paidSatang: 0 },
      ]],
    ]) as never);
    const r = await receivables("2026-11-18");
    expect(r.totals.all).toBe(1016500);
    expect(r.refundsDue).toEqual([{ invoiceId: "inv2", invoiceNo: "INV2026110002", buyerName: "ร้าน บี", refundDueSatang: 107000 }]);
    const sql = vi.mocked(query).mock.calls.map(([s]) => String(s));
    const open = sql.find((s) => s.includes(owingSql()))!;
    expect(open).toContain(`${netTotalSql()} AS totalSatang`);
  });
});

// v64 (the owner 2026-12-11) — what an invoice's debit notes added to it, as its payments and the receivables see it.
describe("payments after a debit note", () => {
  /** Services of 10,000.00 + VAT 700.00 = 10,700.00. */
  const INV = { ...INVOICE, vatBaseSatang: 1000000, vatSatang: 70000, totalSatang: 1070000, lines: [{ lineType: "service", amountSatang: 1000000, name: "สอบเทียบ", qty: 1, unit: "งาน" }] };
  /** What the debit note added: 1,070.00 (VAT 70.00) — and what a credit note took off: 535.00 (VAT 35.00). */
  const DEBITED = { t: 107000, v: 7000, b: 100000 };
  const CREDITED = { t: 53500, v: 3500, b: 50000 };
  const NO_WHT = { ...PAYMENT, whtPercent: 0, whtSatang: 0 };
  /**
   * The transaction's answers: the invoice, what its credit and debit notes add up to (under the lock), the one
   * live payment it had (`paid`, declaring `paidVat` of VAT) and the re-summed paid figure after this payment.
   */
  const lockedDb = (o: { credited?: typeof CREDITED; debited?: typeof DEBITED; paid: number; paidVat: number; after: number }) =>
    conn.query.mockImplementation(router([
      [/SELECT status, totalSatang, vatSatang FROM acc_documents WHERE id = \? FOR UPDATE/, () => [{ status: "issued", totalSatang: 1070000, vatSatang: 70000 }]],
      [/relatedDocId = \? AND docType = 'CN'/, () => (o.credited ? [o.credited] : [])],
      [/relatedDocId = \? AND docType = 'DN'/, () => (o.debited ? [o.debited] : [])],
      [/COALESCE\(SUM\(amountSatang\), 0\) AS paid/, () => [{ paid: o.after }]],
      [/SELECT id, amountSatang, receiptId, vatSatang FROM acc_payments/, () => [{ id: "p0", amountSatang: o.paid, receiptId: null, vatSatang: o.paidVat }]],
      [/SELECT receiptId, externalReceiptNo FROM acc_payments/, () => [{ receiptId: "re-new", externalReceiptNo: "" }]],
      [/SELECT id, docNo FROM acc_documents WHERE id IN/, () => [{ id: "re-new", docNo: "RE2026110001" }]],
    ]));

  it("asks for what the invoice owes WITH its debit note: paid in full but for 1,070.00, it owes 1,070.00", async () => {
    vi.mocked(getAccDocument).mockResolvedValue({ ...INV, paidSatang: 1070000, debitedSatang: 107000, debitedVatSatang: 7000 } as never);
    vi.mocked(query).mockImplementation(router([[/SELECT whtPercent FROM companies/, () => [{ whtPercent: "3.00" }]]]) as never);
    expect((await paymentContext("inv1"))!.outstandingSatang).toBe(107000);
  });

  it("with a credit note too: 10,700.00 − 535.00 + 1,070.00 − 10,000.00 = 1,235.00", async () => {
    vi.mocked(getAccDocument).mockResolvedValue({ ...INV, paidSatang: 1000000, creditedSatang: 53500, creditedVatSatang: 3500, debitedSatang: 107000, debitedVatSatang: 7000 } as never);
    vi.mocked(query).mockImplementation(router([[/SELECT whtPercent FROM companies/, () => [{ whtPercent: "3.00" }]]]) as never);
    expect((await paymentContext("inv1"))!.outstandingSatang).toBe(123500);
  });

  it("accepts a payment of the debit note's 1,070.00 on an invoice already paid its 10,700.00 — its receipt declares the debit note's VAT share, 70.00", async () => {
    vi.mocked(getAccDocument).mockResolvedValue({ ...INV, paidSatang: 1070000, debitedSatang: 107000, debitedVatSatang: 7000 } as never);
    lockedDb({ debited: DEBITED, paid: 1070000, paidVat: 70000, after: 1177000 });
    await recordPayment("inv1", { ...NO_WHT, amountSatang: 107000 }, actor);
    const re = insertOf("acc_documents")!;
    expect([re("totalSatang"), re("vatSatang")]).toEqual([107000, 7000]);
    expect(insertOf("acc_payments")!("vatSatang")).toBe(7000);
    // Read under the invoice's lock, with the credit notes' sum.
    const sql = statements();
    const debitRead = sql.findIndex((s) => s.includes("relatedDocId = ? AND docType = 'DN'"));
    expect(sql[debitRead]).toContain("FOR UPDATE");
    expect(sql.findIndex((s) => s.startsWith("SELECT status, totalSatang, vatSatang"))).toBeLessThan(debitRead);
  });

  it("refuses one satang more — said before the transaction when the page already shows the debit note, and again under the lock when it was seen late", async () => {
    vi.mocked(getAccDocument).mockResolvedValue({ ...INV, paidSatang: 1070000, debitedSatang: 107000, debitedVatSatang: 7000 } as never);
    lockedDb({ debited: DEBITED, paid: 1070000, paidVat: 70000, after: 1177000 });
    await expect(recordPayment("inv1", { ...NO_WHT, amountSatang: 107001 }, actor)).rejects.toMatchObject({ status: 400 });
    expect(withTransaction).not.toHaveBeenCalled();
    // A page that thought 1,071.00 was owed (a debit note since lowered): the lock says 1,070.00.
    vi.mocked(getAccDocument).mockResolvedValue({ ...INV, paidSatang: 1070000, debitedSatang: 107100, debitedVatSatang: 7000 } as never);
    await expect(recordPayment("inv1", { ...NO_WHT, amountSatang: 107001 }, actor)).rejects.toMatchObject({ status: 409, message: "ยอดเกินยอดค้างชำระ — ตอนนี้ค้างอยู่ 1,070.00 บาท" });
    expect(insertOf("acc_payments")).toBeNull();
  });

  it("with a credit note too, it takes 1,235.00 and the receipt declares the VAT that is left: 700.00 − 35.00 + 70.00 − 654.21 paid before", async () => {
    vi.mocked(getAccDocument).mockResolvedValue({ ...INV, paidSatang: 1000000, creditedSatang: 53500, creditedVatSatang: 3500, debitedSatang: 107000, debitedVatSatang: 7000 } as never);
    lockedDb({ credited: CREDITED, debited: DEBITED, paid: 1000000, paidVat: 65421, after: 1123500 });
    await recordPayment("inv1", { ...NO_WHT, amountSatang: 123500 }, actor);
    const re = insertOf("acc_documents")!;
    expect([re("totalSatang"), re("vatSatang")]).toEqual([123500, 73500 - 65421]);
    await expect(recordPayment("inv1", { ...NO_WHT, amountSatang: 123501 }, actor)).rejects.toMatchObject({ status: 400 });
  });

  it("receivables: the open invoices are asked for by the net form, and the money due back counts the debit notes", async () => {
    vi.mocked(query).mockImplementation(router([
      [/FROM acc_documents\s+WHERE docType = 'INV' AND status = 'issued' AND paidSatang > /, () => [
        // 10,700.00 paid, a credit note of 1,070.00 and a debit note of 535.00: 535.00 due back.
        { id: "inv2", docNo: "INV2026110002", buyerName: "ร้าน บี", totalSatang: 1070000, creditedSatang: 107000, debitedSatang: 53500, paidSatang: 1070000 },
        // The debit note cancels the credit note exactly: nothing due.
        { id: "inv3", docNo: "INV2026110003", buyerName: "ร้าน ซี", totalSatang: 1070000, creditedSatang: 107000, debitedSatang: 107000, paidSatang: 1070000 },
      ]],
      [/FROM acc_documents\s+WHERE docType = 'INV'/, () => [
        { id: "inv1", docNo: "INV2026110001", source: "internal", issueDate: "2026-11-01", dueDate: "2026-12-01", companyId: "co1", buyerName: "บริษัท เอ", totalSatang: 1177000, paidSatang: 1070000 },
      ]],
    ]) as never);
    const r = await receivables("2026-11-18");
    expect(r.totals.all).toBe(107000);
    expect(r.refundsDue).toEqual([{ invoiceId: "inv2", invoiceNo: "INV2026110002", buyerName: "ร้าน บี", refundDueSatang: 53500 }]);
    const sql = vi.mocked(query).mock.calls.map(([s]) => String(s));
    const open = sql.find((s) => s.includes(owingSql()))!;
    expect(open).toContain(`${netTotalSql()} AS totalSatang`);
    expect(open).not.toContain("paidSatang + creditedSatang");
    const refunds = sql.find((s) => s.includes(overpaidSql()))!;
    expect(refunds.split(/\sFROM\s/)[0]).toContain("debitedSatang");
    expect(refunds).not.toContain("paidSatang + creditedSatang");
  });
});

describe("voiding a refund", () => {
  it("puts the money back as due to the customer, and says so in the history — there is no receipt to void", async () => {
    conn.query.mockImplementation(router([
      [/SELECT documentId, groupId, billingNoteId FROM acc_payments WHERE id = \?$/, () => [{ documentId: "inv1" }]],
      [/SELECT docType, docNo, salesRecordId, customerPoNo, vatRate FROM acc_documents WHERE id = \? FOR UPDATE/, () => [{ docType: "INV", docNo: "INV2026110001", salesRecordId: "sale-1" }]],
      [/SELECT id, receiptId, amountSatang, voidedAt FROM acc_payments WHERE id = \? FOR UPDATE/, () => [{ id: "p9", receiptId: null, amountSatang: -107000, voidedAt: null }]],
      [/COALESCE\(SUM/, () => [{ paid: 214000 }]],
      [/SELECT receiptId, externalReceiptNo FROM acc_payments/, () => []],
    ]));
    await voidPayment("p9", "โอนคืนผิดบัญชี", actor);
    expect(statements().some((s) => s.startsWith("UPDATE acc_documents SET status = 'void'"))).toBe(false);
    expect(vi.mocked(conn.query).mock.calls).toContainEqual(["UPDATE acc_documents SET paidSatang = ? WHERE id = ?", [214000, "inv1"]]);
    expect(writeAudit).toHaveBeenCalledWith(conn, expect.objectContaining({ action: "payment.void", detail: "ยกเลิกการคืนเงินลูกค้า 1,070.00 บาท · เหตุผล: โอนคืนผิดบัญชี" }));
  });
});
