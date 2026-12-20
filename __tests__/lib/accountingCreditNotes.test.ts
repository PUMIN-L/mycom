// @vitest-environment node
/**
 * Credit notes and refunds (lib/accounting/creditNotes.ts):
 *  • issued at once against an issued invoice (CN series), a tax document
 *    when the invoice was the tax invoice — checked again under the invoice's
 *    lock; the invoice's credited figures re-summed; the dashboard's sales
 *    lowered in the credit note's own month (a negative sale, same deal);
 *  • voided with a reason: its number kept, the invoice owes it again, its
 *    negative sale goes;
 *  • a refund: money handed back when credit notes took off more than was
 *    owed — a negative payment, never more than is due back.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const conn = { query: vi.fn() };
vi.mock("@/app/lib/db", () => ({
  query: vi.fn(),
  withTransaction: vi.fn(async (fn: (c: typeof conn) => Promise<unknown>) => fn(conn)),
}));
import { query } from "@/app/lib/db";
vi.mock("@/app/lib/accounting/documents", () => ({
  getAccDocument: vi.fn(),
  replaceLines: vi.fn(async () => {}),
  likeEscape: (s: string) => s.replace(/[!%_]/g, (c) => `!${c}`),
}));
import { getAccDocument, replaceLines } from "@/app/lib/accounting/documents";
vi.mock("@/app/lib/salesDashboardStore", () => ({ insertCreditSaleTx: vi.fn(async () => "credit-sale-1") }));
import { insertCreditSaleTx } from "@/app/lib/salesDashboardStore";
vi.mock("@/app/lib/accounting/settings", () => ({ getSellerProfile: vi.fn(async () => ({ seller: {}, versionId: "v1" })) }));
import { getSellerProfile } from "@/app/lib/accounting/settings";
vi.mock("@/app/lib/accounting/audit", () => ({ writeAudit: vi.fn(async () => {}) }));
import { writeAudit } from "@/app/lib/accounting/audit";
vi.mock("@/app/lib/accounting/numbering", () => ({ allocateDocNo: vi.fn(async () => "CN2026110001") }));
import { allocateDocNo } from "@/app/lib/accounting/numbering";
vi.mock("@/app/lib/accounting/paymentLedger", () => ({ recomputePaidSatang: vi.fn(async () => {}) }));
import { recomputePaidSatang } from "@/app/lib/accounting/paymentLedger";
vi.mock("@/app/lib/accounting/creditLedger", () => ({
  creditedOf: vi.fn(async () => ({ totalSatang: 0, vatSatang: 0, baseSatang: 0 })),
  debitedOf: vi.fn(async () => ({ totalSatang: 0, vatSatang: 0, baseSatang: 0 })),
  recomputeCreditedTx: vi.fn(async () => {}),
}));
import { creditedOf, debitedOf, recomputeCreditedTx } from "@/app/lib/accounting/creditLedger";
vi.mock("@/app/lib/accounting/payments", () => ({
  assertBankAccountUsable: vi.fn(async () => {}),
  insertPaymentTx: vi.fn(async () => "pay-1"),
}));
import { assertBankAccountUsable, insertPaymentTx } from "@/app/lib/accounting/payments";

import { creditContext, issueCreditNote, listCreditNotes, recordRefund, voidCreditNote } from "@/app/lib/accounting/creditNotes";
import type { CreditNoteInput } from "@/app/lib/accounting/creditRules";

const actor = { userId: "admin-001", username: "admin" };

type Handler = [RegExp, (params: unknown[]) => unknown];
function router(handlers: Handler[]) {
  return async (sql: string, params: unknown[] = []) => {
    for (const [pattern, answer] of handlers) if (pattern.test(sql)) return [answer(params), []];
    return [[], []];
  };
}
const statements = () => conn.query.mock.calls.map(([sql]) => String(sql));
const inserted = () => {
  const call = conn.query.mock.calls.find(([sql]) => String(sql).startsWith("INSERT INTO acc_documents"))!;
  const cols = String(call[0]).match(/\(([^)]+)\) VALUES/)![1].split(", ");
  return (col: string) => (call[1] as unknown[])[cols.indexOf(col)];
};

const line = (over: Record<string, unknown> = {}) => ({
  lineType: "goods" as const,
  productId: "p1",
  name: "เครื่องวัดความดัน",
  qty: 1,
  unit: "เครื่อง",
  unitPriceSatang: 100000,
  discountSatang: 0,
  isMachine: false,
  serials: "",
  warrantyMonths: null,
  ...over,
});

/** 2 machines at 1,000.00 + VAT = 2,140.00, the tax invoice, of บริษัท เอ — unpaid. */
const INVOICE = {
  id: "inv1", docType: "INV", status: "issued", docNo: "INV2026110001", issueDate: "2026-11-01", isTaxInvoice: true, priceMode: "exclusive", vatRate: 7,
  subtotalSatang: 200000, vatBaseSatang: 200000, vatSatang: 14000, totalSatang: 214000, paidSatang: 0, creditedSatang: 0, debitedSatang: 0, debitedVatSatang: 0, companyId: "co1", customerId: "c1",
  salespersonId: "sp1", buyerName: "บริษัท เอ จำกัด", buyerAddress: "1 ถนนงามวงศ์วาน", buyerTaxId: "0107537000114", buyerBranch: "00000", customerPoNo: "PO-77",
  projectName: "", salesRecordId: "sale-1", lines: [line({ qty: 2 })],
};
const INPUT: CreditNoteInput = { invoiceId: "inv1", issueDate: "2026-11-19", reason: "รับคืนสินค้า เนื่องจากชำรุด", remark: "", lines: [line()] };

/** The transaction's answers: the invoice under its lock, its live payments, its sale. */
const txDb = (over: { inv?: Record<string, unknown> | null; paid?: number; sale?: Record<string, unknown> | null } = {}) =>
  conn.query.mockImplementation(
    router([
      [/SELECT status, totalSatang, paidSatang, salesRecordId FROM acc_documents WHERE id = \? FOR UPDATE/, () => (over.inv === null ? [] : [{ status: "issued", totalSatang: 214000, paidSatang: 0, salesRecordId: "sale-1", ...over.inv }])],
      [/SUM\(amountSatang\), 0\) AS p FROM acc_payments WHERE documentId = \? AND voidedAt IS NULL FOR UPDATE/, () => [{ p: over.paid ?? 0 }]],
      [/SELECT id, dealId FROM sales_records WHERE id = \?/, () => (over.sale === null ? [] : [{ id: "sale-1", dealId: null, ...over.sale }])],
    ])
  );

beforeEach(() => {
  vi.clearAllMocks();
  conn.query.mockReset();
  vi.mocked(query).mockReset();
  vi.mocked(query).mockImplementation(router([[/FROM products WHERE id IN/, () => [{ id: "p1", categoryId: 4 }]]]) as never);
  vi.mocked(getSellerProfile).mockResolvedValue({ seller: {} as never, versionId: "v1" });
  vi.mocked(creditedOf).mockResolvedValue({ totalSatang: 0, vatSatang: 0, baseSatang: 0 });
  vi.mocked(debitedOf).mockReset();
  vi.mocked(debitedOf).mockResolvedValue({ totalSatang: 0, vatSatang: 0, baseSatang: 0 });
  vi.mocked(getAccDocument).mockImplementation(async (id: string) => (id === "inv1" ? (INVOICE as never) : ({ id, docType: "CN" } as never)));
});

describe("creditContext", () => {
  it("is null for anything but an issued invoice", async () => {
    vi.mocked(getAccDocument).mockResolvedValueOnce(null);
    expect(await creditContext("x")).toBeNull();
    vi.mocked(getAccDocument).mockResolvedValueOnce({ ...INVOICE, docType: "RE" } as never);
    expect(await creditContext("x")).toBeNull();
    vi.mocked(getAccDocument).mockResolvedValueOnce({ ...INVOICE, status: "draft" } as never);
    expect(await creditContext("x")).toBeNull();
  });

  it("gives the invoice as the rules see it, its credit notes oldest first, and what is due back", async () => {
    vi.mocked(creditedOf).mockResolvedValue({ totalSatang: 107000, vatSatang: 7000, baseSatang: 100000 });
    vi.mocked(getAccDocument).mockResolvedValue({ ...INVOICE, paidSatang: 214000 } as never);
    vi.mocked(query).mockImplementation(router([[/docType = 'CN' ORDER BY issueDate ASC/, () => [{ id: "cn1", docNo: "CN2026110001", status: "issued", issueDate: "2026-11-10", totalSatang: "107000" }]]]) as never);
    const ctx = (await creditContext("inv1"))!;
    expect(creditedOf).toHaveBeenCalledWith(null, "inv1");
    expect(ctx.credit).toMatchObject({ totalSatang: 214000, creditedSatang: 107000, creditedBaseSatang: 100000, paidSatang: 214000, isTaxInvoice: true });
    expect(ctx.creditNotes).toEqual([{ id: "cn1", docNo: "CN2026110001", status: "issued", issueDate: "2026-11-10", totalSatang: 107000 }]);
    expect(ctx.refundDueSatang).toBe(107000);
  });

  it("does not read the invoice again when the caller has it", async () => {
    vi.mocked(query).mockImplementation(router([]) as never);
    await creditContext("inv1", INVOICE as never);
    expect(getAccDocument).not.toHaveBeenCalled();
  });

  // v64 — the debit note adds to the ORIGINAL invoice: the rules see what it added, beside what credit notes took off.
  it("reads what the invoice's debit notes added beside its credit notes, and gives the rules both", async () => {
    vi.mocked(creditedOf).mockResolvedValue({ totalSatang: 107000, vatSatang: 7000, baseSatang: 100000 });
    vi.mocked(debitedOf).mockResolvedValue({ totalSatang: 53500, vatSatang: 3500, baseSatang: 50000 });
    vi.mocked(getAccDocument).mockResolvedValue({ ...INVOICE, paidSatang: 214000, debitedSatang: 53500, debitedVatSatang: 3500 } as never);
    vi.mocked(query).mockImplementation(router([]) as never);
    const ctx = (await creditContext("inv1"))!;
    expect(debitedOf).toHaveBeenCalledWith(null, "inv1");
    expect(ctx.credit).toMatchObject({ totalSatang: 214000, creditedSatang: 107000, creditedBaseSatang: 100000, debitedSatang: 53500, debitedBaseSatang: 50000, paidSatang: 214000 });
    // Paid 2,140.00 of 2,140.00 − 1,070.00 + 535.00 = 1,605.00: 535.00 is due back.
    expect(ctx.refundDueSatang).toBe(53500);
  });

  it("an invoice with no debit note gives the rules zeros — and the refund is as it was", async () => {
    vi.mocked(creditedOf).mockResolvedValue({ totalSatang: 107000, vatSatang: 7000, baseSatang: 100000 });
    vi.mocked(getAccDocument).mockResolvedValue({ ...INVOICE, paidSatang: 214000 } as never);
    vi.mocked(query).mockImplementation(router([]) as never);
    const ctx = (await creditContext("inv1"))!;
    expect(ctx.credit).toMatchObject({ debitedSatang: 0, debitedBaseSatang: 0 });
    expect(ctx.refundDueSatang).toBe(107000);
  });

  it("a debit note as big as the credit note leaves nothing due back", async () => {
    vi.mocked(creditedOf).mockResolvedValue({ totalSatang: 107000, vatSatang: 7000, baseSatang: 100000 });
    vi.mocked(debitedOf).mockResolvedValue({ totalSatang: 107000, vatSatang: 7000, baseSatang: 100000 });
    vi.mocked(getAccDocument).mockResolvedValue({ ...INVOICE, paidSatang: 214000, debitedSatang: 107000, debitedVatSatang: 7000 } as never);
    vi.mocked(query).mockImplementation(router([]) as never);
    expect((await creditContext("inv1"))!.refundDueSatang).toBe(0);
  });
});

describe("issueCreditNote", () => {
  it("refuses what is not an issued invoice", async () => {
    vi.mocked(getAccDocument).mockResolvedValueOnce(null);
    await expect(issueCreditNote(INPUT, actor)).rejects.toMatchObject({ status: 404, message: "ไม่พบใบแจ้งหนี้นี้" });
    vi.mocked(getAccDocument).mockResolvedValueOnce({ ...INVOICE, status: "void" } as never);
    await expect(issueCreditNote(INPUT, actor)).rejects.toMatchObject({ status: 409, message: "ใบแจ้งหนี้นี้ถูกยกเลิกแล้ว — ออกใบลดหนี้ไม่ได้" });
    vi.mocked(getAccDocument).mockResolvedValueOnce({ ...INVOICE, status: "draft" } as never);
    await expect(issueCreditNote(INPUT, actor)).rejects.toMatchObject({ status: 409, message: "ออกใบแจ้งหนี้ก่อนจึงจะลดหนี้ได้" });
    expect(conn.query).not.toHaveBeenCalled();
  });

  it("says what is wrong before touching anything", async () => {
    await expect(issueCreditNote({ ...INPUT, reason: "" }, actor)).rejects.toMatchObject({ status: 400, message: "กรุณาระบุเหตุที่ลดหนี้" });
    expect(conn.query).not.toHaveBeenCalled();
  });

  it("needs the company's details to print", async () => {
    vi.mocked(getSellerProfile).mockResolvedValue({ seller: {} as never, versionId: null as never });
    await expect(issueCreditNote(INPUT, actor)).rejects.toMatchObject({ status: 409 });
    expect(conn.query).not.toHaveBeenCalled();
  });

  it("issues it in one transaction: the invoice locked first, numbered, its lines, the invoice's credit re-summed", async () => {
    txDb();
    await issueCreditNote(INPUT, actor);
    expect(statements()[0]).toMatch(/FROM acc_documents WHERE id = \? FOR UPDATE/);
    expect(creditedOf).toHaveBeenCalledWith(conn, "inv1");
    expect(allocateDocNo).toHaveBeenCalledWith(conn, "CN", "2026-11-19");
    const row = inserted();
    expect(row("docType")).toBe("CN");
    expect(row("docNo")).toBe("CN2026110001");
    expect(row("status")).toBe("issued");
    expect(row("isTaxInvoice")).toBe(1);
    expect(row("relatedDocId")).toBe("inv1");
    expect(row("note")).toBe("รับคืนสินค้า เนื่องจากชำรุด");
    expect(row("sellerVersionId")).toBe("v1");
    expect(row("buyerName")).toBe("บริษัท เอ จำกัด");
    expect([row("vatBaseSatang"), row("vatSatang"), row("totalSatang")]).toEqual([100000, 7000, 107000]);
    expect(row("refValueSatang")).toBe(200000);
    expect(replaceLines).toHaveBeenCalledWith(conn, expect.any(String), INPUT.lines);
    expect(recomputeCreditedTx).toHaveBeenCalledWith(conn, "inv1");
    const audits = vi.mocked(writeAudit).mock.calls.map(([, a]) => [a.action, a.docNo, a.detail]);
    expect(audits[0]).toEqual(["doc.issue", "CN2026110001", expect.stringContaining("ออกใบลดหนี้ · บริษัท เอ จำกัด · 1,070.00 บาท · ของใบแจ้งหนี้ INV2026110001")]);
    expect(audits[1]).toEqual(["doc.update", "INV2026110001", "ลดหนี้ 1,070.00 บาท (ใบลดหนี้ CN2026110001)"]);
  });

  // v67 (the owner, 2026-12-15): a credit note COPIES the customer from its invoice — the "no tax id" tick too — and is
  // never refused for lacking a tax id: an invoice issued before the rule has neither, and an issued invoice cannot be edited.
  it("copies the invoice's customer, the 'no tax id' tick (v67) with it — written as 1 or 0", async () => {
    txDb();
    vi.mocked(getAccDocument).mockImplementation(async () => ({ ...INVOICE, buyerTaxId: "", buyerNoTaxId: true } as never));
    await issueCreditNote(INPUT, actor);
    expect([inserted()("buyerTaxId"), inserted()("buyerNoTaxId")]).toEqual(["", 1]);
    conn.query.mockClear();
    txDb();
    vi.mocked(getAccDocument).mockImplementation(async () => INVOICE as never);
    await issueCreditNote(INPUT, actor);
    expect([inserted()("buyerTaxId"), inserted()("buyerNoTaxId")]).toEqual(["0107537000114", 0]);
  });

  it("is NOT refused for an invoice with neither a tax id nor the tick — an old invoice cannot be edited, so its credit note must still be possible", async () => {
    txDb();
    vi.mocked(getAccDocument).mockImplementation(async () => ({ ...INVOICE, buyerTaxId: "", buyerNoTaxId: false } as never));
    await issueCreditNote(INPUT, actor);
    expect(allocateDocNo).toHaveBeenCalled();
    expect([inserted()("buyerTaxId"), inserted()("buyerNoTaxId")]).toEqual(["", 0]);
  });

  // v63: the paper prints "สาเหตุ: <the reason>", then the หมายเหตุ apart — two columns, two sources.
  it("keeps the reason in `note` and the หมายเหตุ in `remark` — each as given, none moved into the other", async () => {
    txDb();
    await issueCreditNote({ ...INPUT, remark: "ลูกค้าส่งคืนทางไปรษณีย์ วันที่ 5" }, actor);
    const row = inserted();
    expect(row("note")).toBe("รับคืนสินค้า เนื่องจากชำรุด");
    expect(row("remark")).toBe("ลูกค้าส่งคืนทางไปรษณีย์ วันที่ 5");
  });

  it("writes an empty หมายเหตุ as '' (the column is NOT NULL), and nothing of it into the reason", async () => {
    txDb();
    await issueCreditNote(INPUT, actor);
    expect(inserted()("remark")).toBe("");
    expect(inserted()("note")).toBe("รับคืนสินค้า เนื่องจากชำรุด");
  });

  it("refuses a หมายเหตุ that is too long, before touching anything", async () => {
    await expect(issueCreditNote({ ...INPUT, remark: "ก".repeat(1001) }, actor)).rejects.toMatchObject({ status: 400, message: "หมายเหตุยาวเกิน 1000 ตัวอักษร" });
    expect(conn.query).not.toHaveBeenCalled();
  });

  it("stores each line with its own description — the line under its name on the paper", async () => {
    txDb();
    const lines = [line({ description: "เครื่อง Thickness\n0.001 ความละเอียด" }), line({ name: "ค่าติดตั้ง", lineType: "service", productId: "", description: "" })];
    await issueCreditNote({ ...INPUT, lines }, actor);
    expect(replaceLines).toHaveBeenCalledWith(conn, expect.any(String), [
      expect.objectContaining({ name: "เครื่องวัดความดัน", description: "เครื่อง Thickness\n0.001 ความละเอียด" }),
      expect.objectContaining({ name: "ค่าติดตั้ง", description: "" }),
    ]);
  });

  it("prints the value it was set against less what earlier credit notes took", async () => {
    vi.mocked(creditedOf).mockResolvedValue({ totalSatang: 53500, vatSatang: 3500, baseSatang: 50000 });
    txDb();
    await issueCreditNote(INPUT, actor);
    expect(inserted()("refValueSatang")).toBe(150000);
  });

  // ── v64: the debit note adds to the original invoice, so a credit note is set against the invoice as it stands ──
  describe("with debit notes on the invoice", () => {
    const debits = (totalSatang: number, baseSatang: number) => ({ totalSatang, vatSatang: totalSatang - baseSatang, baseSatang });

    it("prints the value it was set against with the debit notes added: value − credit notes + debit notes", async () => {
      vi.mocked(creditedOf).mockResolvedValue({ totalSatang: 53500, vatSatang: 3500, baseSatang: 50000 });
      vi.mocked(debitedOf).mockResolvedValue(debits(32100, 30000));
      txDb();
      await issueCreditNote(INPUT, actor);
      expect(inserted()("refValueSatang")).toBe(200000 - 50000 + 30000);
    });

    it("with only a debit note, the value is the invoice's plus it", async () => {
      vi.mocked(debitedOf).mockResolvedValue(debits(107000, 100000));
      txDb();
      await issueCreditNote(INPUT, actor);
      expect(inserted()("refValueSatang")).toBe(300000);
    });

    it("reads the debit notes before the lock for the first check, and again UNDER the invoice's lock — after it", async () => {
      txDb();
      await issueCreditNote(INPUT, actor);
      expect(debitedOf).toHaveBeenCalledWith(null, "inv1");
      expect(debitedOf).toHaveBeenCalledWith(conn, "inv1");
      const lockAt = conn.query.mock.invocationCallOrder[0];
      expect(String(conn.query.mock.calls[0][0])).toMatch(/FROM acc_documents WHERE id = \? FOR UPDATE/);
      const debitedUnderLock = vi.mocked(debitedOf).mock.calls.findIndex(([c]) => (c as unknown) === conn);
      const creditedUnderLock = vi.mocked(creditedOf).mock.calls.findIndex(([c]) => (c as unknown) === conn);
      expect(vi.mocked(debitedOf).mock.invocationCallOrder[debitedUnderLock]).toBeGreaterThan(lockAt);
      expect(vi.mocked(creditedOf).mock.invocationCallOrder[creditedUnderLock]).toBeGreaterThan(lockAt);
    });

    it("lets a credit note take off what a debit note added — more than the invoice's own total", async () => {
      // 2,140.00 + 1,070.00 debited = 3,210.00 left: a credit note of exactly that is fine.
      vi.mocked(debitedOf).mockResolvedValue(debits(107000, 100000));
      txDb();
      const big = { ...INPUT, lines: [line({ qty: 2, unitPriceSatang: 150000 })] };
      await issueCreditNote(big, actor);
      expect(allocateDocNo).toHaveBeenCalled();
      expect(inserted()("totalSatang")).toBe(321000);
    });

    it("the limit check before the lock counts it: without the debit note the same credit note is refused", async () => {
      txDb();
      const big = { ...INPUT, lines: [line({ qty: 2, unitPriceSatang: 150000 })] };
      await expect(issueCreditNote(big, actor)).rejects.toMatchObject({ status: 400, message: "ลดหนี้เกินมูลค่าที่เหลือของใบแจ้งหนี้ — เหลือ 2,140.00 บาท" });
      expect(conn.query).not.toHaveBeenCalled();
    });

    it("the limit check UNDER the lock counts it too: a debit note voided while the form was open → refused, nothing issued", async () => {
      // The first check (outside the lock) saw the debit note; by the time the invoice is locked it is gone.
      vi.mocked(debitedOf).mockImplementation(async (c) => (c === null ? debits(107000, 100000) : debits(0, 0)));
      txDb();
      const big = { ...INPUT, lines: [line({ qty: 2, unitPriceSatang: 150000 })] };
      await expect(issueCreditNote(big, actor)).rejects.toMatchObject({ status: 409, message: "ลดหนี้เกินมูลค่าที่เหลือของใบแจ้งหนี้ — เหลือ 2,140.00 บาท" });
      expect(allocateDocNo).not.toHaveBeenCalled();
      expect(statements().some((s) => s.startsWith("INSERT INTO acc_documents"))).toBe(false);
    });

    it("an invoice that is not the tax invoice: what is still owed counts the debit note, read under the lock", async () => {
      // Not the tax invoice, 1,500.00 paid, a 1,070.00 debit note → 2,140.00 + 1,070.00 − 1,500.00 = 1,710.00 owed.
      vi.mocked(getAccDocument).mockResolvedValue({ ...INVOICE, isTaxInvoice: false } as never);
      vi.mocked(debitedOf).mockResolvedValue(debits(107000, 100000));
      txDb({ paid: 150000 });
      const bigger = { ...INPUT, lines: [line({ unitPriceSatang: 160000 })] };
      await expect(issueCreditNote(bigger, actor)).rejects.toMatchObject({ status: 409, message: "ใบแจ้งหนี้นี้ไม่ใช่ใบกำกับภาษี — ลดได้ไม่เกินยอดที่ยังค้าง 1,710.00 บาท" });
      txDb({ paid: 150000 });
      await issueCreditNote({ ...INPUT, lines: [line({ unitPriceSatang: 150000 })] }, actor);
      expect(inserted()("totalSatang")).toBe(160500);
    });
  });

  it("lowers the dashboard's sales in its own month — a negative sale in the invoice sale's deal", async () => {
    txDb();
    await issueCreditNote(INPUT, actor);
    expect(insertCreditSaleTx).toHaveBeenCalledWith(conn, {
      saleDate: "2026-11-19",
      dealId: "sale-1",
      salespersonId: "sp1",
      customerId: "c1",
      companyId: "co1",
      saleType: "equipment",
      poRef: "PO-77",
      invoiceRef: "CN2026110001",
      note: "ใบลดหนี้ CN2026110001 ของใบแจ้งหนี้ INV2026110001",
      // Goods taken back: the quantity sold goes down too.
      lines: [{ productId: "p1", productName: "เครื่องวัดความดัน", categoryId: 4, qty: -1, totalAmount: -1000 }],
    });
    expect(conn.query).toHaveBeenCalledWith("UPDATE acc_documents SET salesRecordId = ? WHERE id = ?", ["credit-sale-1", expect.any(String)]);
  });

  it("joins the deal the invoice's sale is already in, and shares the value over the lines as an invoice's sale is", async () => {
    txDb({ sale: { dealId: "deal-9" } });
    await issueCreditNote({ ...INPUT, lines: [line({ unitPriceSatang: 60000 }), line({ productId: "", name: "ค่าติดตั้ง", lineType: "service", unitPriceSatang: 40000 })] }, actor);
    const call = vi.mocked(insertCreditSaleTx).mock.calls[0][1];
    expect(call.dealId).toBe("deal-9");
    expect(call.lines.map((l) => [l.productName, l.categoryId, l.qty, l.totalAmount])).toEqual([["เครื่องวัดความดัน", 4, -1, -600], ["ค่าติดตั้ง", null, 0, -400]]);
  });

  it("a price cut takes value off the dashboard, not quantity", async () => {
    txDb();
    await issueCreditNote({ ...INPUT, reason: "ลดราคาสินค้า เนื่องจากผิดข้อกำหนด / ชำรุด / ขาดจำนวน" }, actor);
    expect(vi.mocked(insertCreditSaleTx).mock.calls[0][1].lines).toEqual([{ productId: "p1", productName: "เครื่องวัดความดัน", categoryId: 4, qty: 0, totalAmount: -1000 }]);
  });

  it("writes no sale when the invoice's own sale is gone", async () => {
    txDb({ sale: null });
    await issueCreditNote(INPUT, actor);
    expect(insertCreditSaleTx).not.toHaveBeenCalled();
    expect(recomputeCreditedTx).toHaveBeenCalled();
  });

  it("refuses when the invoice was voided while the form was open", async () => {
    txDb({ inv: { status: "void" } });
    await expect(issueCreditNote(INPUT, actor)).rejects.toMatchObject({ status: 409, message: "ใบแจ้งหนี้นี้เปลี่ยนไปแล้ว — กรุณาเปิดหน้านี้ใหม่" });
    expect(allocateDocNo).not.toHaveBeenCalled();
  });

  it("checks again with what was paid meanwhile — read under the lock", async () => {
    vi.mocked(getAccDocument).mockResolvedValue({ ...INVOICE, isTaxInvoice: false } as never);
    txDb({ paid: 150000 });
    await expect(issueCreditNote(INPUT, actor)).rejects.toMatchObject({ status: 409, message: "ใบแจ้งหนี้นี้ไม่ใช่ใบกำกับภาษี — ลดได้ไม่เกินยอดที่ยังค้าง 640.00 บาท" });
    expect(allocateDocNo).not.toHaveBeenCalled();
  });
});

describe("voidCreditNote", () => {
  const voidDb = (cn: Record<string, unknown> | null = {}) =>
    conn.query.mockImplementation(
      router([
        [/SELECT relatedDocId FROM acc_documents WHERE id = \?$/, () => (cn === null ? [] : [{ relatedDocId: "inv1" }])],
        [/SELECT id, docNo FROM acc_documents WHERE id = \? FOR UPDATE/, () => [{ id: "inv1", docNo: "INV2026110001" }]],
        [/SELECT docType, status, docNo, salesRecordId, totalSatang FROM acc_documents WHERE id = \? FOR UPDATE/, () => [{ docType: "CN", status: "issued", docNo: "CN2026110001", salesRecordId: "credit-sale-1", totalSatang: 107000, ...cn }]],
      ])
    );

  it("asks why, within its length — before anything is locked", async () => {
    await expect(voidCreditNote("cn1", "  ", actor)).rejects.toMatchObject({ status: 400, message: "กรุณาบอกเหตุผลที่ยกเลิก" });
    await expect(voidCreditNote("cn1", "ก".repeat(301), actor)).rejects.toMatchObject({ status: 400 });
    expect(conn.query).not.toHaveBeenCalled();
  });

  it("refuses what is not a live credit note", async () => {
    voidDb(null);
    await expect(voidCreditNote("cn1", "ออกผิด", actor)).rejects.toMatchObject({ status: 404 });
    voidDb({ docType: "RE" });
    await expect(voidCreditNote("cn1", "ออกผิด", actor)).rejects.toMatchObject({ status: 404 });
    voidDb({ status: "void" });
    await expect(voidCreditNote("cn1", "ออกผิด", actor)).rejects.toMatchObject({ status: 409, message: "ใบลดหนี้นี้ถูกยกเลิกไปแล้ว" });
  });

  it("locks the invoice first, keeps the number marked void, removes its negative sale and gives the invoice its value back", async () => {
    voidDb();
    await voidCreditNote("cn1", "ออกผิดใบ", actor);
    const sql = statements();
    expect(sql.findIndex((s) => s.startsWith("SELECT id, docNo FROM acc_documents"))).toBeLessThan(sql.findIndex((s) => s.startsWith("SELECT docType, status")));
    expect(conn.query).toHaveBeenCalledWith(expect.stringContaining("SET status = 'void', voidReason = ?"), ["ออกผิดใบ", expect.any(String), "admin", expect.any(String), "cn1"]);
    expect(sql.find((s) => s.includes("SET status = 'void'"))).toContain("salesRecordId = NULL");
    expect(conn.query).toHaveBeenCalledWith("DELETE FROM sales_record_items WHERE salesRecordId = ?", ["credit-sale-1"]);
    expect(conn.query).toHaveBeenCalledWith("DELETE FROM sales_records WHERE id = ?", ["credit-sale-1"]);
    expect(recomputeCreditedTx).toHaveBeenCalledWith(conn, "inv1");
    const audits = vi.mocked(writeAudit).mock.calls.map(([, a]) => [a.action, a.docNo, a.detail]);
    expect(audits).toEqual([
      ["doc.void", "CN2026110001", "ยกเลิกใบลดหนี้ · เหตุผล: ออกผิดใบ"],
      ["doc.update", "INV2026110001", "ยกเลิกใบลดหนี้ CN2026110001 — 1,070.00 บาท กลับเป็นยอดของใบนี้ · เหตุผล: ออกผิดใบ"],
    ]);
  });

  it("has no sale to remove when it never wrote one", async () => {
    voidDb({ salesRecordId: null });
    await voidCreditNote("cn1", "ออกผิดใบ", actor);
    expect(statements().some((s) => s.startsWith("DELETE FROM sales_records"))).toBe(false);
  });
});

describe("listCreditNotes", () => {
  it("lists in the range and matching the search, newest first, each with its invoice", async () => {
    vi.mocked(query).mockImplementation(router([[/FROM acc_documents d LEFT JOIN acc_documents i/, () => [
      { id: "cn1", docNo: "CN2026110001", status: "issued", issueDate: "2026-11-19", buyerName: "บริษัท เอ จำกัด", totalSatang: "107000", relatedDocId: "inv1", note: "รับคืน", invoiceNo: "INV2026110001" },
    ]]]) as never);
    const rows = await listCreditNotes({ from: "2026-11-01", to: "2026-12-01", q: "50%" });
    expect(rows).toEqual([{ id: "cn1", docNo: "CN2026110001", status: "issued", issueDate: "2026-11-19", buyerName: "บริษัท เอ จำกัด", totalSatang: 107000, invoiceId: "inv1", invoiceNo: "INV2026110001", reason: "รับคืน" }]);
    const [sql, params] = vi.mocked(query).mock.calls[0];
    expect(String(sql)).toContain("d.docType = 'CN'");
    expect(String(sql)).toContain("ORDER BY d.issueDate DESC");
    expect(params).toEqual(["2026-11-01", "2026-12-01", "%50!%%", "%50!%%", "%50!%%"]);
  });

  it("lists all of them when nothing narrows it", async () => {
    vi.mocked(query).mockImplementation(router([]) as never);
    expect(await listCreditNotes({})).toEqual([]);
    expect(vi.mocked(query).mock.calls[0][1]).toEqual([]);
  });
});

describe("recordRefund", () => {
  const REFUND = { paidDate: "2026-11-10", method: "transfer" as const, bankAccountId: "bank1", amountSatang: 107000, note: "" };
  const refundDb = (inv: Record<string, unknown> | null = {}, paid = 214000) =>
    conn.query.mockImplementation(
      router([
        [/SELECT docType, status, docNo, totalSatang, creditedSatang, debitedSatang FROM acc_documents WHERE id = \? FOR UPDATE/, () => (inv === null ? [] : [{ docType: "INV", status: "issued", docNo: "INV2026110001", totalSatang: 214000, creditedSatang: 107000, debitedSatang: 0, ...inv }])],
        [/AS p FROM acc_payments WHERE documentId = \? AND voidedAt IS NULL FOR UPDATE/, () => [{ p: paid }]],
      ])
    );

  it("checks the date, the amount and the note before anything", async () => {
    await expect(recordRefund("inv1", { ...REFUND, paidDate: "19/11/2026" }, actor)).rejects.toMatchObject({ status: 400, message: "วันที่คืนเงินไม่ถูกต้อง" });
    await expect(recordRefund("inv1", { ...REFUND, paidDate: "2999-01-01" }, actor)).rejects.toMatchObject({ status: 400 });
    await expect(recordRefund("inv1", { ...REFUND, amountSatang: 0 }, actor)).rejects.toMatchObject({ status: 400, message: "กรุณากรอกยอดที่คืน" });
    await expect(recordRefund("inv1", { ...REFUND, note: "ก".repeat(501) }, actor)).rejects.toMatchObject({ status: 400 });
    expect(conn.query).not.toHaveBeenCalled();
  });

  // The date is checked as a REAL calendar day (isValidDateString), not by its shape: "2026-02-31" has the shape and is no day.
  it.each(["2026-02-31", "2026-04-31", "2026-13-01", "2026-00-10", "2026-11-00", "2026-11-32", "2025-02-29"])(
    "refuses %s — it looks like a date and is not one — before anything is read",
    async (paidDate) => {
      await expect(recordRefund("inv1", { ...REFUND, paidDate }, actor)).rejects.toMatchObject({ status: 400, message: "วันที่คืนเงินไม่ถูกต้อง" });
      expect(conn.query).not.toHaveBeenCalled();
      expect(assertBankAccountUsable).not.toHaveBeenCalled();
    }
  );

  it("takes a real leap day", async () => {
    refundDb();
    await recordRefund("inv1", { ...REFUND, paidDate: "2024-02-29" }, actor);
    expect(vi.mocked(insertPaymentTx).mock.calls[0][1].input).toMatchObject({ paidDate: "2024-02-29" });
  });

  it("refuses an account that is not ours or no longer used", async () => {
    vi.mocked(assertBankAccountUsable).mockRejectedValueOnce(Object.assign(new Error("บัญชีนี้ปิดใช้งานแล้ว"), { status: 400 }));
    await expect(recordRefund("inv1", REFUND, actor)).rejects.toThrow("บัญชีนี้ปิดใช้งานแล้ว");
    expect(conn.query).not.toHaveBeenCalled();
  });

  it("refuses anything but an invoice", async () => {
    refundDb(null);
    await expect(recordRefund("inv1", REFUND, actor)).rejects.toMatchObject({ status: 404 });
  });

  // Only an ISSUED invoice has money to hand back. An invoice with live payments (a refund's own rows included) cannot be voided (voidInvoice
  // refuses it), so the refusal below never locks an owed refund in.
  it("refuses a DRAFT invoice — issue it first — and reads nothing further", async () => {
    refundDb({ status: "draft" });
    await expect(recordRefund("inv1", REFUND, actor)).rejects.toMatchObject({ status: 409, message: "ออกใบแจ้งหนี้ก่อนจึงจะคืนเงินได้" });
    expect(statements()).toHaveLength(1); // only the invoice under its lock
    expect(insertPaymentTx).not.toHaveBeenCalled();
    expect(recomputePaidSatang).not.toHaveBeenCalled();
    expect(writeAudit).not.toHaveBeenCalled();
  });

  it("refuses a CANCELLED invoice", async () => {
    refundDb({ status: "void" });
    await expect(recordRefund("inv1", REFUND, actor)).rejects.toMatchObject({ status: 409, message: "ใบแจ้งหนี้นี้ถูกยกเลิกแล้ว — คืนเงินไม่ได้" });
    expect(statements()).toHaveLength(1);
    expect(insertPaymentTx).not.toHaveBeenCalled();
    expect(writeAudit).not.toHaveBeenCalled();
  });

  it("refuses any other status the same way as a cancelled one — only 'issued' may be refunded", async () => {
    for (const status of ["voided", "cancelled", "", null]) {
      refundDb({ status });
      await expect(recordRefund("inv1", REFUND, actor)).rejects.toMatchObject({ status: 409, message: "ใบแจ้งหนี้นี้ถูกยกเลิกแล้ว — คืนเงินไม่ได้" });
    }
    expect(insertPaymentTx).not.toHaveBeenCalled();
  });

  it("the 404 for something that is not an invoice still comes before the status", async () => {
    refundDb({ docType: "QUO", status: "draft" });
    await expect(recordRefund("inv1", REFUND, actor)).rejects.toMatchObject({ status: 404, message: "ไม่พบใบแจ้งหนี้นี้" });
  });

  it("an issued invoice is refunded as before (the status check lets it through)", async () => {
    refundDb({ status: "issued" });
    await recordRefund("inv1", REFUND, actor);
    expect(insertPaymentTx).toHaveBeenCalledTimes(1);
  });

  it("never hands back more than is due — read under the invoice's lock", async () => {
    refundDb({}, 214000);
    await expect(recordRefund("inv1", { ...REFUND, amountSatang: 107001 }, actor)).rejects.toMatchObject({ status: 409, message: "คืนเงินเกินยอดที่ต้องคืน — ต้องคืน 1,070.00 บาท" });
    refundDb({}, 107000);
    await expect(recordRefund("inv1", REFUND, actor)).rejects.toMatchObject({ status: 409, message: "ใบนี้ไม่มียอดที่ต้องคืนเงินลูกค้า" });
    expect(insertPaymentTx).not.toHaveBeenCalled();
  });

  it("records a negative payment with no receipt and no VAT, then re-sums what the invoice was paid", async () => {
    refundDb();
    await recordRefund("inv1", REFUND, actor);
    expect(statements()[0]).toContain("FOR UPDATE");
    expect(insertPaymentTx).toHaveBeenCalledWith(conn, {
      documentId: "inv1",
      receiptId: null,
      input: expect.objectContaining({ paidDate: "2026-11-10", method: "transfer", bankAccountId: "bank1", amountSatang: -107000, whtSatang: 0, feeSatang: 0, note: "คืนเงินลูกค้า" }),
      actor,
      now: expect.any(String),
      vatSatang: 0,
    });
    expect(recomputePaidSatang).toHaveBeenCalledWith(conn, "inv1");
    const [, audit] = vi.mocked(writeAudit).mock.calls[0];
    expect(audit).toMatchObject({ action: "payment.create", documentId: "inv1", docNo: "INV2026110001" });
    expect(audit.detail).toContain("คืนเงินลูกค้า 1,070.00 บาท");
  });

  // v64 — what the invoice's debit notes added is read with the invoice row, under its lock, and counted.
  describe("with debit notes on the invoice", () => {
    it("reads debitedSatang with the invoice row, under the lock", async () => {
      refundDb();
      await recordRefund("inv1", REFUND, actor);
      expect(statements()[0]).toMatch(/SELECT docType, status, docNo, totalSatang, creditedSatang, debitedSatang FROM acc_documents WHERE id = \? FOR UPDATE/);
    });

    it("what is due back is less by what the debit notes added: 2,140.00 paid of 2,140.00 − 1,070.00 + 535.00 → 535.00", async () => {
      refundDb({ debitedSatang: 53500 }, 214000);
      await expect(recordRefund("inv1", { ...REFUND, amountSatang: 53501 }, actor)).rejects.toMatchObject({ status: 409, message: "คืนเงินเกินยอดที่ต้องคืน — ต้องคืน 535.00 บาท" });
      expect(insertPaymentTx).not.toHaveBeenCalled();
      await recordRefund("inv1", { ...REFUND, amountSatang: 53500 }, actor);
      expect(vi.mocked(insertPaymentTx).mock.calls[0][1].input).toMatchObject({ amountSatang: -53500 });
    });

    it("a debit note as big as the credit note leaves nothing to hand back", async () => {
      refundDb({ debitedSatang: 107000 }, 214000);
      await expect(recordRefund("inv1", REFUND, actor)).rejects.toMatchObject({ status: 409, message: "ใบนี้ไม่มียอดที่ต้องคืนเงินลูกค้า" });
      expect(insertPaymentTx).not.toHaveBeenCalled();
    });

    it("a NULL or missing debitedSatang reads as 0 — the refund is as it was", async () => {
      refundDb({ debitedSatang: null }, 214000);
      await recordRefund("inv1", REFUND, actor);
      expect(insertPaymentTx).toHaveBeenCalledTimes(1);
    });
  });

  it("a cash refund names no bank account", async () => {
    refundDb();
    await recordRefund("inv1", { ...REFUND, method: "cash", note: "คืนเงินสดที่สำนักงาน" }, actor);
    expect(vi.mocked(insertPaymentTx).mock.calls[0][1].input).toMatchObject({ bankAccountId: "", note: "คืนเงินสดที่สำนักงาน" });
  });
});
