// @vitest-environment node
/**
 * "กำไรลดไปเท่าไหร่" of a credit note, edited on the commission screen
 * (lib/accounting/commissionCreditLoss.ts → editCreditLoss; the owner, 2026-12-18; schema v70):
 *  • what was sent checked first (in Thai), the PO a customer PO;
 *  • then under the SALE's lock (a locking read — TiDB): a delivery of THIS PO, a credit note, its loss as it was when the
 *    editor opened, a loss from 0 up to the credit's amount, and not the same as stored;
 *  • written in baht (NULL = back to the full amount), a line in the PO's history in the same transaction;
 *  • a PO already marked paid may still be edited — the payouts are never read or touched;
 *  • answers the PO's costs as they are now.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const conn = { query: vi.fn() };
vi.mock("@/app/lib/db", () => ({
  query: vi.fn(),
  withTransaction: vi.fn(async (fn: (c: typeof conn) => Promise<unknown>) => fn(conn)),
}));
import { query } from "@/app/lib/db";
vi.mock("@/app/lib/accounting/audit", () => ({ writeAudit: vi.fn(async () => {}) }));
import { writeAudit } from "@/app/lib/accounting/audit";
vi.mock("@/app/lib/accounting/commissionData", () => ({
  commissionCosts: vi.fn(async (id: string) => ({ poId: id, customerPoNo: "PO-C", deliveries: [], totals: {} })),
}));
import { commissionCosts } from "@/app/lib/accounting/commissionData";
import { editCreditLoss } from "@/app/lib/accounting/commissionCreditLoss";

const actor = { userId: "admin-001", username: "admin" };
const BODY = { saleId: "cn1", expectedLossSatang: null, lossSatang: 30_000 };
// A credit note's sale: −1,000.00 ex VAT, its loss blank.
const SALE = { id: "cn1", dealId: "C", invoiceRef: "CN2026110001", totalAmount: "-1000.00", creditProfitLoss: null };
const withSale = (sale: Record<string, unknown> | null) =>
  conn.query.mockImplementation(async (sql: string) => (/FROM sales_records WHERE id = \? FOR UPDATE/.test(String(sql)) ? [sale ? [sale] : [], []] : [[], []]));
const updates = () => conn.query.mock.calls.filter(([sql]) => String(sql).startsWith("UPDATE sales_records"));

beforeEach(() => {
  vi.clearAllMocks();
  conn.query.mockReset();
  vi.mocked(query).mockResolvedValue([[{ id: "C", docType: "SO", customerPoNo: "PO-C" }], []] as never);
  withSale(SALE);
});

describe("editCreditLoss", () => {
  it("writes under the sale's lock, in baht, with a line in the PO's history — and answers the PO's costs as they are now", async () => {
    const answer = await editCreditLoss("C", BODY, actor);
    expect(String(conn.query.mock.calls[0][0])).toMatch(/^SELECT id, dealId, invoiceRef, totalAmount, creditProfitLoss FROM sales_records WHERE id = \? FOR UPDATE$/);
    expect(conn.query.mock.calls[0][1]).toEqual(["cn1"]);
    expect(updates()).toHaveLength(1);
    expect(String(updates()[0][0])).toMatch(/^UPDATE sales_records SET creditProfitLoss = \? WHERE id = \?$/);
    expect(updates()[0][1]).toEqual([300, "cn1"]);
    expect(writeAudit).toHaveBeenCalledWith(conn, {
      ...actor,
      action: "commission.creditLoss",
      documentId: "C",
      docNo: "PO-C",
      detail: "ใบลดหนี้ CN2026110001: กำไรที่ลด เต็มจำนวน 1,000.00 → 300.00",
    });
    expect(commissionCosts).toHaveBeenCalledWith("C");
    expect(answer).toMatchObject({ poId: "C", customerPoNo: "PO-C" });
  });

  it("the update and the history line are written through the same connection (one transaction), the line after the update", async () => {
    await editCreditLoss("C", BODY, actor);
    expect(vi.mocked(writeAudit).mock.calls[0][0]).toBe(conn);
    expect(vi.mocked(writeAudit).mock.invocationCallOrder[0]).toBeGreaterThan(conn.query.mock.invocationCallOrder[1]);
  });

  it("a figure to another figure; 0 is a real answer, and the credit's whole amount is allowed", async () => {
    withSale({ ...SALE, creditProfitLoss: "300.00" });
    await editCreditLoss("C", { saleId: "cn1", expectedLossSatang: 30_000, lossSatang: 0 }, actor);
    expect(updates()[0][1]).toEqual([0, "cn1"]);
    expect(vi.mocked(writeAudit).mock.calls[0][1]).toMatchObject({ detail: "ใบลดหนี้ CN2026110001: กำไรที่ลด 300.00 → 0.00" });
    await editCreditLoss("C", { saleId: "cn1", expectedLossSatang: 30_000, lossSatang: 100_000 }, actor);
    expect(updates()[1][1]).toEqual([1000, "cn1"]);
  });

  it("back to the full amount: a null loss is written as NULL, and the history says เต็มจำนวน", async () => {
    withSale({ ...SALE, creditProfitLoss: "300.00" });
    await editCreditLoss("C", { saleId: "cn1", expectedLossSatang: 30_000, lossSatang: null }, actor);
    expect(updates()[0][1]).toEqual([null, "cn1"]);
    expect(writeAudit).toHaveBeenCalledWith(
      conn,
      expect.objectContaining({ action: "commission.creditLoss", detail: "ใบลดหนี้ CN2026110001: กำไรที่ลด 300.00 → เต็มจำนวน 1,000.00" })
    );
  });

  it("what was sent is checked before anything is locked — not an edit (400), a PO that is not one (404)", async () => {
    for (const body of [null, undefined, "x", [], {}, { saleId: "cn1" }, { saleId: "cn1", expectedLossSatang: null }, { saleId: "cn1", expectedLossSatang: null, lossSatang: 1.5 }]) {
      await expect(editCreditLoss("C", body, actor), JSON.stringify(body)).rejects.toMatchObject({ status: 400, message: "ข้อมูลกำไรที่ลดไม่ถูกต้อง" });
    }
    vi.mocked(query).mockResolvedValue([[{ id: "C", docType: "INV", customerPoNo: "" }], []] as never);
    await expect(editCreditLoss("C", BODY, actor)).rejects.toMatchObject({ status: 404, message: "ไม่พบ PO ลูกค้านี้" });
    vi.mocked(query).mockResolvedValue([[], []] as never);
    await expect(editCreditLoss("C", BODY, actor)).rejects.toMatchObject({ status: 404, message: "ไม่พบ PO ลูกค้านี้" });
    expect(conn.query).not.toHaveBeenCalled();
    expect(writeAudit).not.toHaveBeenCalled();
  });

  it("not this PO's delivery — no such sale, or one of another PO (404)", async () => {
    for (const sale of [null, { ...SALE, dealId: "X" }, { ...SALE, dealId: null }]) {
      withSale(sale);
      await expect(editCreditLoss("C", BODY, actor)).rejects.toMatchObject({ status: 404, message: "ไม่พบการส่งของนี้ใน PO นี้" });
    }
    expect(updates()).toHaveLength(0);
    expect(writeAudit).not.toHaveBeenCalled();
  });

  it("not a credit note: an ordinary delivery, a debit note's sale, or a sale of 0 (409)", async () => {
    for (const totalAmount of ["49000.00", "10000.00", "0.00"]) {
      withSale({ ...SALE, totalAmount });
      await expect(editCreditLoss("C", BODY, actor), totalAmount).rejects.toMatchObject({ status: 409, message: "การส่งของครั้งนี้ไม่ใช่ใบลดหนี้" });
    }
    expect(updates()).toHaveLength(0);
  });

  it("the loss changed since the editor opened (409) — overwritten never; blank vs a figure either way", async () => {
    const message = "กำไรที่ลดของใบลดหนี้นี้ถูกแก้จากที่อื่นหลังจากเปิดดู — กรุณาโหลดใหม่แล้วแก้อีกครั้ง";
    // Someone typed 500.00 meanwhile; the editor opened on blank.
    withSale({ ...SALE, creditProfitLoss: "500.00" });
    await expect(editCreditLoss("C", BODY, actor)).rejects.toMatchObject({ status: 409, message });
    // The editor opened on 300.00; it is blank now.
    withSale(SALE);
    await expect(editCreditLoss("C", { saleId: "cn1", expectedLossSatang: 30_000, lossSatang: 100 }, actor)).rejects.toMatchObject({ status: 409, message });
    // Opened on 300.00; it is 0.00 now (0 is not blank).
    withSale({ ...SALE, creditProfitLoss: "0.00" });
    await expect(editCreditLoss("C", { saleId: "cn1", expectedLossSatang: 30_000, lossSatang: 100 }, actor)).rejects.toMatchObject({ status: 409, message });
    expect(updates()).toHaveLength(0);
    expect(writeAudit).not.toHaveBeenCalled();
  });

  it("a loss that is not allowed (400, the first problem): below 0, above the credit's amount", async () => {
    await expect(editCreditLoss("C", { ...BODY, lossSatang: -1 }, actor)).rejects.toMatchObject({ status: 400, message: "กำไรที่ลดต้องไม่ติดลบ" });
    await expect(editCreditLoss("C", { ...BODY, lossSatang: 100_001 }, actor)).rejects.toMatchObject({
      status: 400,
      message: "กำไรที่ลดต้องไม่เกินยอดใบลดหนี้ (1,000.00 บาท)",
    });
    expect(updates()).toHaveLength(0);
    expect(writeAudit).not.toHaveBeenCalled();
  });

  it("the same figure as stored — nothing changed: said so, nothing written, nothing in the history", async () => {
    withSale({ ...SALE, creditProfitLoss: "300.00" });
    await expect(editCreditLoss("C", { saleId: "cn1", expectedLossSatang: 30_000, lossSatang: 30_000 }, actor)).rejects.toMatchObject({ status: 400, message: "ไม่มีอะไรเปลี่ยน" });
    // Blank to blank too.
    withSale(SALE);
    await expect(editCreditLoss("C", { saleId: "cn1", expectedLossSatang: null, lossSatang: null }, actor)).rejects.toMatchObject({ status: 400, message: "ไม่มีอะไรเปลี่ยน" });
    expect(updates()).toHaveLength(0);
    expect(writeAudit).not.toHaveBeenCalled();
  });

  it("the checks run in the brief's order: another PO's sale before not-a-credit before changed-meanwhile before the range before same-as-stored", async () => {
    // Everything wrong at once: another PO's, not a credit, changed, out of range.
    withSale({ ...SALE, dealId: "X", totalAmount: "100.00", creditProfitLoss: "5.00" });
    await expect(editCreditLoss("C", { saleId: "cn1", expectedLossSatang: null, lossSatang: -5 }, actor)).rejects.toMatchObject({ status: 404 });
    withSale({ ...SALE, totalAmount: "100.00", creditProfitLoss: "5.00" });
    await expect(editCreditLoss("C", { saleId: "cn1", expectedLossSatang: null, lossSatang: -5 }, actor)).rejects.toMatchObject({ status: 409, message: "การส่งของครั้งนี้ไม่ใช่ใบลดหนี้" });
    withSale({ ...SALE, creditProfitLoss: "5.00" });
    await expect(editCreditLoss("C", { saleId: "cn1", expectedLossSatang: null, lossSatang: -5 }, actor)).rejects.toMatchObject({ status: 409, message: expect.stringContaining("ถูกแก้จากที่อื่น") });
    withSale(SALE);
    await expect(editCreditLoss("C", { saleId: "cn1", expectedLossSatang: null, lossSatang: -5 }, actor)).rejects.toMatchObject({ status: 400, message: "กำไรที่ลดต้องไม่ติดลบ" });
  });

  it("a PO whose commission is already marked paid may still be edited — payouts are never read, refused or touched", async () => {
    conn.query.mockImplementation(async (sql: string) => {
      if (/FROM sales_records WHERE id = \? FOR UPDATE/.test(String(sql))) return [[SALE], []];
      if (/acc_commission_payouts/.test(String(sql))) return [[{ id: "pay1", salesOrderId: "C", voidedAt: null }], []];
      return [[], []];
    });
    vi.mocked(query).mockImplementation(async (sql: string) =>
      /acc_commission_payouts/.test(String(sql)) ? ([[{ id: "pay1" }], []] as never) : ([[{ id: "C", docType: "SO", customerPoNo: "PO-C" }], []] as never)
    );
    await expect(editCreditLoss("C", BODY, actor)).resolves.toMatchObject({ poId: "C" });
    expect(updates()).toHaveLength(1);
    expect(writeAudit).toHaveBeenCalledTimes(1);
    expect(conn.query.mock.calls.some(([sql]) => /acc_commission_payouts/.test(String(sql)))).toBe(false);
    expect(vi.mocked(query).mock.calls.some(([sql]) => /acc_commission_payouts/.test(String(sql)))).toBe(false);
  });

  it("the PO it answers about vanishing meanwhile is a 404, not a crash", async () => {
    vi.mocked(commissionCosts).mockResolvedValueOnce(null);
    await expect(editCreditLoss("C", BODY, actor)).rejects.toMatchObject({ status: 404, message: "ไม่พบ PO ลูกค้านี้" });
  });
});
