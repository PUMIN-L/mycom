// @vitest-environment node
/**
 * Debit notes (lib/accounting/debitNotes.ts) — the mirror of the credit note's tests (step 3.2a, v64):
 *  • issued at once against an issued invoice (DN series), a tax document when the invoice was the tax
 *    invoice — checked again under the invoice's lock; the invoice's debited figures re-summed
 *    (`recomputeDebitedTx`); the dashboard's sales raised in the debit note's own month (a positive sale,
 *    the SAME deal as the invoice's sale);
 *  • voided with a reason: its number kept, the invoice owes it no more, its sale (and costs typed on it)
 *    goes — and not when the customer has already paid into it (`debitWithdrawProblem`);
 *  • listed like the credit notes.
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
vi.mock("@/app/lib/salesDashboardStore", () => ({ insertDebitSaleTx: vi.fn(async () => "debit-sale-1") }));
import { insertDebitSaleTx } from "@/app/lib/salesDashboardStore";
vi.mock("@/app/lib/accounting/settings", () => ({ getSellerProfile: vi.fn(async () => ({ seller: {}, versionId: "v1" })) }));
import { getSellerProfile } from "@/app/lib/accounting/settings";
vi.mock("@/app/lib/accounting/audit", () => ({ writeAudit: vi.fn(async () => {}) }));
import { writeAudit } from "@/app/lib/accounting/audit";
vi.mock("@/app/lib/accounting/numbering", () => ({ allocateDocNo: vi.fn(async () => "DN2026110001") }));
import { allocateDocNo } from "@/app/lib/accounting/numbering";
vi.mock("@/app/lib/accounting/creditLedger", () => ({
  creditedOf: vi.fn(async () => ({ totalSatang: 0, vatSatang: 0, baseSatang: 0 })),
  debitedOf: vi.fn(async () => ({ totalSatang: 0, vatSatang: 0, baseSatang: 0 })),
  recomputeDebitedTx: vi.fn(async () => {}),
}));
import { creditedOf, debitedOf, recomputeDebitedTx } from "@/app/lib/accounting/creditLedger";
// The real rules, wrapped, so a test can make the check under the lock answer differently from the first one.
vi.mock("@/app/lib/accounting/debitRules", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/app/lib/accounting/debitRules")>();
  return { ...actual, debitNoteProblems: vi.fn(actual.debitNoteProblems) };
});
import { DEBIT_REASONS, debitNoteProblems, type DebitNoteInput } from "@/app/lib/accounting/debitRules";

import { debitContext, issueDebitNote, listDebitNotes, voidDebitNote } from "@/app/lib/accounting/debitNotes";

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
const sums = (totalSatang: number, baseSatang: number) => ({ totalSatang, vatSatang: totalSatang - baseSatang, baseSatang });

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
/** One more machine at 1,000.00 + VAT = 1,070.00, for "goods beyond the quantity agreed". */
const INPUT: DebitNoteInput = { invoiceId: "inv1", issueDate: "2026-11-19", reason: DEBIT_REASONS[0], remark: "", lines: [line()] };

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
  vi.mocked(creditedOf).mockReset();
  vi.mocked(creditedOf).mockResolvedValue(sums(0, 0));
  vi.mocked(debitedOf).mockReset();
  vi.mocked(debitedOf).mockResolvedValue(sums(0, 0));
  vi.mocked(getAccDocument).mockImplementation(async (id: string) => (id === "inv1" ? (INVOICE as never) : ({ id, docType: "DN" } as never)));
});

describe("debitContext", () => {
  it("is null for anything but an issued invoice", async () => {
    vi.mocked(getAccDocument).mockResolvedValueOnce(null);
    expect(await debitContext("x")).toBeNull();
    vi.mocked(getAccDocument).mockResolvedValueOnce({ ...INVOICE, docType: "RE" } as never);
    expect(await debitContext("x")).toBeNull();
    vi.mocked(getAccDocument).mockResolvedValueOnce({ ...INVOICE, docType: "CN" } as never);
    expect(await debitContext("x")).toBeNull();
    vi.mocked(getAccDocument).mockResolvedValueOnce({ ...INVOICE, status: "draft" } as never);
    expect(await debitContext("x")).toBeNull();
  });

  it("gives the invoice as the rules see it — what its credit notes took off and its debit notes added — and its debit notes oldest first", async () => {
    vi.mocked(creditedOf).mockResolvedValue(sums(107000, 100000));
    vi.mocked(debitedOf).mockResolvedValue(sums(53500, 50000));
    vi.mocked(getAccDocument).mockResolvedValue({ ...INVOICE, paidSatang: 100000 } as never);
    vi.mocked(query).mockImplementation(
      router([[/docType = 'DN' ORDER BY issueDate ASC, docNo ASC/, () => [{ id: "dn1", docNo: "DN2026110001", status: "issued", issueDate: "2026-11-10", totalSatang: "53500" }]]]) as never
    );
    const ctx = (await debitContext("inv1"))!;
    expect(creditedOf).toHaveBeenCalledWith(null, "inv1");
    expect(debitedOf).toHaveBeenCalledWith(null, "inv1");
    expect(ctx.invoice.id).toBe("inv1");
    expect(ctx.debit).toMatchObject({
      issueDate: "2026-11-01", isTaxInvoice: true, priceMode: "exclusive", vatRate: 7, totalSatang: 214000, vatBaseSatang: 200000,
      creditedSatang: 107000, creditedBaseSatang: 100000, debitedSatang: 53500, debitedBaseSatang: 50000, paidSatang: 100000,
    });
    expect(ctx.debitNotes).toEqual([{ id: "dn1", docNo: "DN2026110001", status: "issued", issueDate: "2026-11-10", totalSatang: 53500 }]);
  });

  it("does not read the invoice again when the caller has it", async () => {
    vi.mocked(query).mockImplementation(router([]) as never);
    await debitContext("inv1", INVOICE as never);
    expect(getAccDocument).not.toHaveBeenCalled();
  });
});

describe("issueDebitNote", () => {
  it("refuses what is not an issued invoice", async () => {
    vi.mocked(getAccDocument).mockResolvedValueOnce(null);
    await expect(issueDebitNote(INPUT, actor)).rejects.toMatchObject({ status: 404, message: "ไม่พบใบแจ้งหนี้นี้" });
    vi.mocked(getAccDocument).mockResolvedValueOnce({ ...INVOICE, docType: "RE" } as never);
    await expect(issueDebitNote(INPUT, actor)).rejects.toMatchObject({ status: 404 });
    vi.mocked(getAccDocument).mockResolvedValueOnce({ ...INVOICE, status: "void" } as never);
    await expect(issueDebitNote(INPUT, actor)).rejects.toMatchObject({ status: 409, message: "ใบแจ้งหนี้นี้ถูกยกเลิกแล้ว — ออกใบเพิ่มหนี้ไม่ได้" });
    vi.mocked(getAccDocument).mockResolvedValueOnce({ ...INVOICE, status: "draft" } as never);
    await expect(issueDebitNote(INPUT, actor)).rejects.toMatchObject({ status: 409, message: "ออกใบแจ้งหนี้ก่อนจึงจะเพิ่มหนี้ได้" });
    expect(conn.query).not.toHaveBeenCalled();
  });

  it("says what is wrong before touching anything — 400", async () => {
    await expect(issueDebitNote({ ...INPUT, reason: "" }, actor)).rejects.toMatchObject({ status: 400, message: "กรุณาระบุเหตุที่เพิ่มหนี้" });
    await expect(issueDebitNote({ ...INPUT, issueDate: "2026-10-01" }, actor)).rejects.toMatchObject({ status: 400, message: "วันที่ใบเพิ่มหนี้ต้องไม่ก่อนวันที่ใบแจ้งหนี้" });
    await expect(issueDebitNote({ ...INPUT, remark: "ก".repeat(1001) }, actor)).rejects.toMatchObject({ status: 400, message: "หมายเหตุยาวเกิน 1000 ตัวอักษร" });
    await expect(issueDebitNote({ ...INPUT, lines: [] }, actor)).rejects.toMatchObject({ status: 400 });
    expect(conn.query).not.toHaveBeenCalled();
    expect(allocateDocNo).not.toHaveBeenCalled();
  });

  it("needs the company's details to print", async () => {
    vi.mocked(getSellerProfile).mockResolvedValue({ seller: {} as never, versionId: null as never });
    await expect(issueDebitNote(INPUT, actor)).rejects.toMatchObject({ status: 409 });
    expect(conn.query).not.toHaveBeenCalled();
  });

  // v67 (the owner, 2026-12-15): a debit note COPIES the customer from its invoice — the "no tax id" tick too — and is
  // never refused for lacking a tax id: an invoice issued before the rule has neither, and an issued invoice cannot be edited.
  it("copies the invoice's customer, the 'no tax id' tick (v67) with it — written as 1 or 0", async () => {
    txDb();
    vi.mocked(getAccDocument).mockImplementation(async () => ({ ...INVOICE, buyerTaxId: "", buyerNoTaxId: true } as never));
    await issueDebitNote(INPUT, actor);
    expect([inserted()("buyerTaxId"), inserted()("buyerNoTaxId")]).toEqual(["", 1]);
    conn.query.mockClear();
    txDb();
    vi.mocked(getAccDocument).mockImplementation(async () => INVOICE as never);
    await issueDebitNote(INPUT, actor);
    expect([inserted()("buyerTaxId"), inserted()("buyerNoTaxId")]).toEqual(["0107537000114", 0]);
  });

  it("is NOT refused for an invoice with neither a tax id nor the tick — an old invoice cannot be edited, so its debit note must still be possible", async () => {
    txDb();
    vi.mocked(getAccDocument).mockImplementation(async () => ({ ...INVOICE, buyerTaxId: "", buyerNoTaxId: false } as never));
    await issueDebitNote(INPUT, actor);
    expect(allocateDocNo).toHaveBeenCalled();
    expect([inserted()("buyerTaxId"), inserted()("buyerNoTaxId")]).toEqual(["", 0]);
  });

  it("issues it in one transaction: the invoice locked first, numbered DN, its lines, the invoice's debit re-summed", async () => {
    txDb();
    await issueDebitNote(INPUT, actor);
    expect(statements()[0]).toMatch(/FROM acc_documents WHERE id = \? FOR UPDATE/);
    expect(creditedOf).toHaveBeenCalledWith(conn, "inv1");
    expect(debitedOf).toHaveBeenCalledWith(conn, "inv1");
    expect(allocateDocNo).toHaveBeenCalledWith(conn, "DN", "2026-11-19");
    const row = inserted();
    expect(row("docType")).toBe("DN");
    expect(row("docNo")).toBe("DN2026110001");
    expect(row("status")).toBe("issued");
    expect(row("source")).toBe("internal");
    expect(row("isTaxInvoice")).toBe(1);
    expect(row("creditDays")).toBe(0);
    expect(row("issueDate")).toBe("2026-11-19");
    expect(row("relatedDocId")).toBe("inv1");
    expect(row("note")).toBe(DEBIT_REASONS[0]);
    expect(row("sellerVersionId")).toBe("v1");
    expect([row("buyerName"), row("buyerAddress"), row("buyerTaxId"), row("buyerBranch")]).toEqual(["บริษัท เอ จำกัด", "1 ถนนงามวงศ์วาน", "0107537000114", "00000"]);
    expect([row("companyId"), row("customerId"), row("salespersonId")]).toEqual(["co1", "c1", "sp1"]);
    expect([row("priceMode"), row("vatRate")]).toEqual(["exclusive", 7]);
    expect([row("subtotalSatang"), row("vatBaseSatang"), row("vatSatang"), row("totalSatang")]).toEqual([100000, 100000, 7000, 107000]);
    expect([row("customerPoNo"), row("projectName")]).toEqual(["PO-77", ""]);
    expect(row("issuedBy")).toBe("admin");
    expect(row("refValueSatang")).toBe(200000);
    expect(replaceLines).toHaveBeenCalledWith(conn, expect.any(String), INPUT.lines);
    expect(recomputeDebitedTx).toHaveBeenCalledWith(conn, "inv1");
    const audits = vi.mocked(writeAudit).mock.calls.map(([, a]) => [a.action, a.docNo, a.detail]);
    expect(audits).toHaveLength(2);
    expect(audits[0]).toEqual(["doc.issue", "DN2026110001", `ออกใบเพิ่มหนี้ · บริษัท เอ จำกัด · 1,070.00 บาท · ของใบแจ้งหนี้ INV2026110001 · ${DEBIT_REASONS[0]}`]);
    expect(audits[1]).toEqual(["doc.update", "INV2026110001", "เพิ่มหนี้ 1,070.00 บาท (ใบเพิ่มหนี้ DN2026110001)"]);
    expect(vi.mocked(writeAudit).mock.calls[0][1].documentId).toEqual(expect.any(String));
    expect(vi.mocked(writeAudit).mock.calls[1][1].documentId).toBe("inv1");
  });

  it("returns the new document read back", async () => {
    txDb();
    const doc = await issueDebitNote(INPUT, actor);
    expect(doc).toMatchObject({ docType: "DN" });
    expect(vi.mocked(getAccDocument).mock.calls.at(-1)![0]).toBe(String(inserted()("id")));
  });

  it("an invoice that is not the tax invoice gets a plain debit note", async () => {
    vi.mocked(getAccDocument).mockResolvedValue({ ...INVOICE, isTaxInvoice: false } as never);
    txDb();
    await issueDebitNote(INPUT, actor);
    expect(inserted()("isTaxInvoice")).toBe(0);
  });

  // v63: the paper prints the reason ("สาเหตุ: …") and the หมายเหตุ apart — two columns, two sources.
  it("keeps the reason in `note` and the หมายเหตุ in `remark` — none moved into the other; no หมายเหตุ is ''", async () => {
    txDb();
    await issueDebitNote({ ...INPUT, remark: "ส่งเพิ่มอีก 1 เครื่อง วันที่ 5" }, actor);
    expect(inserted()("note")).toBe(DEBIT_REASONS[0]);
    expect(inserted()("remark")).toBe("ส่งเพิ่มอีก 1 เครื่อง วันที่ 5");
    conn.query.mockClear();
    txDb();
    await issueDebitNote(INPUT, actor);
    expect(inserted()("remark")).toBe("");
  });

  it("stores each line with its own description — the line under its name on the paper", async () => {
    txDb();
    const lines = [line({ description: "เครื่อง Thickness\n0.001 ความละเอียด" }), line({ name: "ค่าติดตั้ง", lineType: "service", productId: "", description: "" })];
    await issueDebitNote({ ...INPUT, lines }, actor);
    expect(replaceLines).toHaveBeenCalledWith(conn, expect.any(String), [
      expect.objectContaining({ name: "เครื่องวัดความดัน", description: "เครื่อง Thickness\n0.001 ความละเอียด" }),
      expect.objectContaining({ name: "ค่าติดตั้ง", description: "" }),
    ]);
  });

  it("prints the value it was set against: the invoice's value − earlier credit notes + earlier debit notes", async () => {
    vi.mocked(creditedOf).mockResolvedValue(sums(53500, 50000));
    vi.mocked(debitedOf).mockResolvedValue(sums(32100, 30000));
    txDb();
    await issueDebitNote(INPUT, actor);
    expect(inserted()("refValueSatang")).toBe(200000 - 50000 + 30000);
  });

  it("the figures that go on the paper are read UNDER the invoice's lock — after it, not before", async () => {
    txDb();
    await issueDebitNote(INPUT, actor);
    const lockAt = conn.query.mock.invocationCallOrder[0];
    expect(String(conn.query.mock.calls[0][0])).toMatch(/FROM acc_documents WHERE id = \? FOR UPDATE/);
    for (const read of [creditedOf, debitedOf]) {
      const under = vi.mocked(read).mock.calls.findIndex(([c]) => (c as unknown) === conn);
      expect(under).toBeGreaterThan(-1);
      expect(vi.mocked(read).mock.invocationCallOrder[under]).toBeGreaterThan(lockAt);
    }
    // The payments are read locked too.
    expect(statements().some((s) => /AS p FROM acc_payments WHERE documentId = \? AND voidedAt IS NULL FOR UPDATE/.test(s))).toBe(true);
  });

  it("has NO upper limit: a debit note on an invoice already paid and credited is issued, and what the invoice then owes grows", async () => {
    vi.mocked(getAccDocument).mockResolvedValue({ ...INVOICE, paidSatang: 214000, creditedSatang: 214000 } as never);
    vi.mocked(creditedOf).mockResolvedValue(sums(214000, 200000));
    txDb({ paid: 214000 });
    await issueDebitNote({ ...INPUT, lines: [line({ qty: 100, unitPriceSatang: 5000000 })] }, actor);
    expect(allocateDocNo).toHaveBeenCalled();
    expect(inserted()("docType")).toBe("DN");
  });

  it("checks the rules again under the invoice's lock — a problem found there is a 409, nothing numbered or written", async () => {
    const real = vi.mocked(debitNoteProblems).getMockImplementation()!;
    vi.mocked(debitNoteProblems)
      .mockImplementationOnce(real)
      .mockImplementationOnce(() => ({ fields: {}, lines: {}, first: "วันที่ใบเพิ่มหนี้ต้องไม่ก่อนวันที่ใบแจ้งหนี้" }));
    txDb();
    await expect(issueDebitNote(INPUT, actor)).rejects.toMatchObject({ status: 409, message: "วันที่ใบเพิ่มหนี้ต้องไม่ก่อนวันที่ใบแจ้งหนี้" });
    expect(debitNoteProblems).toHaveBeenCalledTimes(2);
    expect(allocateDocNo).not.toHaveBeenCalled();
    expect(statements().some((s) => s.startsWith("INSERT INTO acc_documents"))).toBe(false);
    expect(recomputeDebitedTx).not.toHaveBeenCalled();
  });

  it("refuses when the invoice was voided while the form was open", async () => {
    txDb({ inv: { status: "void" } });
    await expect(issueDebitNote(INPUT, actor)).rejects.toMatchObject({ status: 409, message: "ใบแจ้งหนี้นี้เปลี่ยนไปแล้ว — กรุณาเปิดหน้านี้ใหม่" });
    expect(allocateDocNo).not.toHaveBeenCalled();
    txDb({ inv: null });
    await expect(issueDebitNote(INPUT, actor)).rejects.toMatchObject({ status: 409 });
  });

  // ── The dashboard: more sold, in this month, in the SAME deal ──
  describe("the dashboard's sale", () => {
    it("raises the sales in its own month — a positive sale in the invoice sale's deal, qty for goods beyond the quantity agreed", async () => {
      txDb();
      await issueDebitNote(INPUT, actor);
      expect(insertDebitSaleTx).toHaveBeenCalledWith(conn, {
        saleDate: "2026-11-19",
        dealId: "sale-1",
        salespersonId: "sp1",
        customerId: "c1",
        companyId: "co1",
        saleType: "equipment",
        poRef: "PO-77",
        invoiceRef: "DN2026110001",
        note: "ใบเพิ่มหนี้ DN2026110001 ของใบแจ้งหนี้ INV2026110001",
        lines: [{ productId: "p1", productName: "เครื่องวัดความดัน", categoryId: 4, qty: 1, totalAmount: 1000 }],
      });
      expect(conn.query).toHaveBeenCalledWith("UPDATE acc_documents SET salesRecordId = ? WHERE id = ?", ["debit-sale-1", expect.any(String)]);
      // The id the note was written under is the one its sale is linked to.
      const linked = conn.query.mock.calls.find(([sql]) => String(sql).startsWith("UPDATE acc_documents SET salesRecordId"))!;
      expect((linked[1] as unknown[])[1]).toBe(inserted()("id"));
    });

    it("joins the deal the invoice's sale is already in, and shares the value over the lines as an invoice's sale is — summing to the debit note's value before VAT", async () => {
      txDb({ sale: { dealId: "deal-9" } });
      await issueDebitNote({ ...INPUT, lines: [line({ unitPriceSatang: 60000 }), line({ productId: "", name: "ค่าติดตั้ง", lineType: "service", unitPriceSatang: 40000 })] }, actor);
      const call = vi.mocked(insertDebitSaleTx).mock.calls[0][1];
      expect(call.dealId).toBe("deal-9");
      // Goods beyond the quantity agreed add units; the installation adds value only.
      expect(call.lines.map((l) => [l.productName, l.categoryId, l.qty, l.totalAmount])).toEqual([["เครื่องวัดความดัน", 4, 1, 600], ["ค่าติดตั้ง", null, 0, 400]]);
      expect(call.lines.reduce((s, l) => s + l.totalAmount, 0)).toBe(Number(inserted()("vatBaseSatang")) / 100);
    });

    it("positive amounts, ex VAT, even when the price entered includes VAT", async () => {
      vi.mocked(getAccDocument).mockResolvedValue({ ...INVOICE, priceMode: "inclusive" } as never);
      txDb();
      await issueDebitNote({ ...INPUT, lines: [line({ unitPriceSatang: 107000 })] }, actor);
      expect([inserted()("vatBaseSatang"), inserted()("vatSatang"), inserted()("totalSatang")]).toEqual([100000, 7000, 107000]);
      expect(vi.mocked(insertDebitSaleTx).mock.calls[0][1].lines[0].totalAmount).toBe(1000);
    });

    it.each([
      ["a service beyond the terms agreed", DEBIT_REASONS[1]],
      ["a price worked out too low", DEBIT_REASONS[2]],
      ["a reason typed by hand", "ลูกค้าขอเพิ่มรายการ"],
    ])("adds value only, no units, for %s", async (_what, reason) => {
      txDb();
      await issueDebitNote({ ...INPUT, reason }, actor);
      expect(vi.mocked(insertDebitSaleTx).mock.calls[0][1].lines).toEqual([{ productId: "p1", productName: "เครื่องวัดความดัน", categoryId: 4, qty: 0, totalAmount: 1000 }]);
    });

    it("goods beyond the quantity agreed: a service line on it still adds no units", async () => {
      txDb();
      await issueDebitNote({ ...INPUT, lines: [line({ lineType: "service", productId: "", name: "ค่าบริการเพิ่ม" })] }, actor);
      expect(vi.mocked(insertDebitSaleTx).mock.calls[0][1].lines[0]).toMatchObject({ productName: "ค่าบริการเพิ่ม", categoryId: null, qty: 0, totalAmount: 1000 });
    });

    it("an invoice of services only makes a service sale", async () => {
      vi.mocked(getAccDocument).mockResolvedValue({ ...INVOICE, lines: [line({ lineType: "service" })] } as never);
      txDb();
      await issueDebitNote(INPUT, actor);
      expect(vi.mocked(insertDebitSaleTx).mock.calls[0][1].saleType).toBe("service");
    });

    it("writes no sale when the invoice's own sale is gone — the note still counts on the invoice", async () => {
      txDb({ sale: null });
      await issueDebitNote(INPUT, actor);
      expect(insertDebitSaleTx).not.toHaveBeenCalled();
      expect(statements().some((s) => s.startsWith("UPDATE acc_documents SET salesRecordId"))).toBe(false);
      expect(recomputeDebitedTx).toHaveBeenCalledWith(conn, "inv1");
    });

    it("writes no sale when the invoice never had one", async () => {
      txDb({ inv: { salesRecordId: null } });
      await issueDebitNote(INPUT, actor);
      expect(insertDebitSaleTx).not.toHaveBeenCalled();
    });

    it("the sale is written before the invoice's debit is re-summed, and the re-sum before the audits", async () => {
      txDb();
      await issueDebitNote(INPUT, actor);
      const sale = vi.mocked(insertDebitSaleTx).mock.invocationCallOrder[0];
      const resum = vi.mocked(recomputeDebitedTx).mock.invocationCallOrder[0];
      const audit = vi.mocked(writeAudit).mock.invocationCallOrder[0];
      expect(sale).toBeLessThan(resum);
      expect(resum).toBeLessThan(audit);
    });
  });
});

describe("voidDebitNote", () => {
  const INV_TOTAL = 214000;
  /** The invoice 2,140.00 with its one 1,070.00 debit note; `paid` is what its live payments sum to. */
  const voidDb = (over: { dn?: Record<string, unknown> | null; paid?: number } = {}) =>
    conn.query.mockImplementation(
      router([
        [/SELECT relatedDocId FROM acc_documents WHERE id = \?$/, () => (over.dn === null ? [] : [{ relatedDocId: "inv1" }])],
        [/SELECT id, docNo, totalSatang FROM acc_documents WHERE id = \? FOR UPDATE/, () => [{ id: "inv1", docNo: "INV2026110001", totalSatang: INV_TOTAL }]],
        [/SELECT docType, status, docNo, salesRecordId, totalSatang FROM acc_documents WHERE id = \? FOR UPDATE/, () => [{ docType: "DN", status: "issued", docNo: "DN2026110001", salesRecordId: "debit-sale-1", totalSatang: 107000, ...over.dn }]],
        [/SUM\(amountSatang\), 0\) AS p FROM acc_payments WHERE documentId = \? AND voidedAt IS NULL FOR UPDATE/, () => [{ p: over.paid ?? 0 }]],
      ])
    );
  beforeEach(() => {
    vi.mocked(debitedOf).mockResolvedValue(sums(107000, 100000));
  });

  it("asks why, within its length — before anything is locked", async () => {
    await expect(voidDebitNote("dn1", "  ", actor)).rejects.toMatchObject({ status: 400, message: "กรุณาบอกเหตุผลที่ยกเลิก" });
    await expect(voidDebitNote("dn1", "ก".repeat(301), actor)).rejects.toMatchObject({ status: 400, message: "เหตุผลยาวเกิน 300 ตัวอักษร" });
    expect(conn.query).not.toHaveBeenCalled();
  });

  it("refuses what is not a live debit note", async () => {
    voidDb({ dn: null });
    await expect(voidDebitNote("dn1", "ออกผิด", actor)).rejects.toMatchObject({ status: 404, message: "ไม่พบใบเพิ่มหนี้นี้" });
    voidDb({ dn: { docType: "CN" } });
    await expect(voidDebitNote("dn1", "ออกผิด", actor)).rejects.toMatchObject({ status: 404 });
    voidDb({ dn: { docType: "RE" } });
    await expect(voidDebitNote("dn1", "ออกผิด", actor)).rejects.toMatchObject({ status: 404 });
    voidDb({ dn: { status: "void" } });
    await expect(voidDebitNote("dn1", "ออกผิด", actor)).rejects.toMatchObject({ status: 409, message: "ใบเพิ่มหนี้นี้ถูกยกเลิกไปแล้ว" });
    expect(statements().some((s) => s.includes("SET status = 'void'"))).toBe(false);
  });

  it("locks the invoice first, then the debit note; keeps the number marked void; removes its sale and gives the invoice its value back", async () => {
    voidDb();
    await voidDebitNote("dn1", "ออกผิดใบ", actor);
    const sql = statements();
    expect(sql.findIndex((s) => s.startsWith("SELECT id, docNo, totalSatang FROM acc_documents"))).toBeLessThan(sql.findIndex((s) => s.startsWith("SELECT docType, status")));
    expect(conn.query).toHaveBeenCalledWith(expect.stringContaining("SET status = 'void', voidReason = ?"), ["ออกผิดใบ", expect.any(String), "admin", expect.any(String), "dn1"]);
    expect(sql.find((s) => s.includes("SET status = 'void'"))).toContain("salesRecordId = NULL");
    expect(conn.query).toHaveBeenCalledWith("DELETE FROM sales_record_items WHERE salesRecordId = ?", ["debit-sale-1"]);
    expect(conn.query).toHaveBeenCalledWith("DELETE FROM sale_cost_items WHERE salesRecordId = ?", ["debit-sale-1"]);
    expect(conn.query).toHaveBeenCalledWith("DELETE FROM sales_records WHERE id = ?", ["debit-sale-1"]);
    // Its items and costs go before the sale row they hang off.
    const saleAt = sql.indexOf("DELETE FROM sales_records WHERE id = ?");
    expect(sql.indexOf("DELETE FROM sales_record_items WHERE salesRecordId = ?")).toBeLessThan(saleAt);
    expect(sql.indexOf("DELETE FROM sale_cost_items WHERE salesRecordId = ?")).toBeLessThan(saleAt);
    expect(recomputeDebitedTx).toHaveBeenCalledWith(conn, "inv1");
    // The re-sum comes after the note is marked void (it sums issued notes only).
    expect(vi.mocked(recomputeDebitedTx).mock.invocationCallOrder[0]).toBeGreaterThan(conn.query.mock.invocationCallOrder[sql.findIndex((s) => s.includes("SET status = 'void'"))]);
    const audits = vi.mocked(writeAudit).mock.calls.map(([, a]) => [a.action, a.docNo, a.detail]);
    expect(audits).toEqual([
      ["doc.void", "DN2026110001", "ยกเลิกใบเพิ่มหนี้ · เหตุผล: ออกผิดใบ"],
      ["doc.update", "INV2026110001", "ยกเลิกใบเพิ่มหนี้ DN2026110001 — 1,070.00 บาท ออกจากยอดของใบนี้ · เหตุผล: ออกผิดใบ"],
    ]);
    expect(vi.mocked(writeAudit).mock.calls[1][1].documentId).toBe("inv1");
  });

  it("returns the debit note read back", async () => {
    voidDb();
    expect(await voidDebitNote("dn1", "ออกผิดใบ", actor)).toMatchObject({ id: "dn1" });
  });

  it("has no sale to remove when it never wrote one", async () => {
    voidDb({ dn: { salesRecordId: null } });
    await voidDebitNote("dn1", "ออกผิดใบ", actor);
    expect(statements().some((s) => s.startsWith("DELETE FROM sales_records"))).toBe(false);
    expect(statements().some((s) => s.startsWith("DELETE FROM sale_cost_items"))).toBe(false);
    expect(recomputeDebitedTx).toHaveBeenCalledWith(conn, "inv1");
  });

  describe("when the customer has paid into it (debitWithdrawProblem, read under the locks)", () => {
    const REFUSAL = "ลูกค้าชำระยอดของใบเพิ่มหนี้นี้แล้ว — ยกเลิกรายการรับชำระก่อนจึงจะยกเลิกใบเพิ่มหนี้ได้";

    it("refuses when paid more than the invoice comes to without it — 409, nothing written", async () => {
      voidDb({ paid: 214001 });
      await expect(voidDebitNote("dn1", "ออกผิดใบ", actor)).rejects.toMatchObject({ status: 409, message: REFUSAL });
      expect(statements().some((s) => s.includes("SET status = 'void'"))).toBe(false);
      expect(statements().some((s) => s.startsWith("DELETE FROM"))).toBe(false);
      expect(recomputeDebitedTx).not.toHaveBeenCalled();
      expect(writeAudit).not.toHaveBeenCalled();
    });

    it("allows it when paid exactly up to what the invoice comes to without it", async () => {
      voidDb({ paid: 214000 });
      await voidDebitNote("dn1", "ออกผิดใบ", actor);
      expect(statements().some((s) => s.includes("SET status = 'void'"))).toBe(true);
    });

    it("an invoice nothing was paid on: allowed", async () => {
      voidDb({ paid: 0 });
      await voidDebitNote("dn1", "ออกผิดใบ", actor);
      expect(recomputeDebitedTx).toHaveBeenCalled();
    });

    it("what a credit note took off lowers the limit: 2,140.00 − 535.00 = 1,605.00 may be paid, not one satang more", async () => {
      vi.mocked(creditedOf).mockResolvedValue(sums(53500, 50000));
      voidDb({ paid: 160501 });
      await expect(voidDebitNote("dn1", "ออกผิดใบ", actor)).rejects.toMatchObject({ status: 409, message: REFUSAL });
      voidDb({ paid: 160500 });
      await voidDebitNote("dn1", "ออกผิดใบ", actor);
      expect(recomputeDebitedTx).toHaveBeenCalledTimes(1);
    });

    it("another debit note on the invoice stays: only THIS note's total comes off the limit", async () => {
      // Two notes: 1,070.00 (this one) and 535.00 — 2,140.00 + 1,605.00 debited; without this one it is 2,675.00.
      vi.mocked(debitedOf).mockResolvedValue(sums(160500, 150000));
      voidDb({ paid: 267500 });
      await voidDebitNote("dn1", "ออกผิดใบ", actor);
      voidDb({ paid: 267501 });
      await expect(voidDebitNote("dn1", "ออกผิดใบ", actor)).rejects.toMatchObject({ status: 409, message: REFUSAL });
    });

    it("reads the credit and debit sums with the connection (locking), and the payments FOR UPDATE — after both locks", async () => {
      voidDb({ paid: 100 });
      await voidDebitNote("dn1", "ออกผิดใบ", actor);
      expect(creditedOf).toHaveBeenCalledWith(conn, "inv1");
      expect(debitedOf).toHaveBeenCalledWith(conn, "inv1");
      const sql = statements();
      const paidAt = sql.findIndex((s) => /AS p FROM acc_payments WHERE documentId = \? AND voidedAt IS NULL FOR UPDATE/.test(s));
      expect(paidAt).toBeGreaterThan(sql.findIndex((s) => s.startsWith("SELECT docType, status")));
      expect(conn.query.mock.calls[paidAt][1]).toEqual(["inv1"]);
      const under = vi.mocked(debitedOf).mock.calls.findIndex(([c]) => (c as unknown) === conn);
      expect(vi.mocked(debitedOf).mock.invocationCallOrder[under]).toBeGreaterThan(conn.query.mock.invocationCallOrder[sql.findIndex((s) => s.startsWith("SELECT docType, status"))]);
    });
  });
});

describe("listDebitNotes", () => {
  it("lists in the range and matching the search, newest first, each with its invoice", async () => {
    vi.mocked(query).mockImplementation(
      router([
        [
          /FROM acc_documents d LEFT JOIN acc_documents i/,
          () => [{ id: "dn1", docNo: "DN2026110001", status: "issued", issueDate: "2026-11-19", buyerName: "บริษัท เอ จำกัด", totalSatang: "107000", relatedDocId: "inv1", note: "เพิ่มราคา", invoiceNo: "INV2026110001" }],
        ],
      ]) as never
    );
    const rows = await listDebitNotes({ from: "2026-11-01", to: "2026-12-01", q: "50%" });
    expect(rows).toEqual([{ id: "dn1", docNo: "DN2026110001", status: "issued", issueDate: "2026-11-19", buyerName: "บริษัท เอ จำกัด", totalSatang: 107000, invoiceId: "inv1", invoiceNo: "INV2026110001", reason: "เพิ่มราคา" }]);
    const [sql, params] = vi.mocked(query).mock.calls[0];
    expect(String(sql)).toContain("d.docType = 'DN'");
    expect(String(sql)).toContain("ORDER BY d.issueDate DESC");
    expect(params).toEqual(["2026-11-01", "2026-12-01", "%50!%%", "%50!%%", "%50!%%"]);
  });

  it("lists all of them when nothing narrows it", async () => {
    vi.mocked(query).mockImplementation(router([]) as never);
    expect(await listDebitNotes({})).toEqual([]);
    expect(vi.mocked(query).mock.calls[0][1]).toEqual([]);
  });
});
