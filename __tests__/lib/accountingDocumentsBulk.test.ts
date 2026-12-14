// @vitest-environment node
/**
 * What deleting many documents at once (Q8, lib/accounting/bulkDelete.ts) needs from lib/accounting/documents.ts:
 *  • deleteAccDocumentTx — the delete's whole body on a connection the caller owns (no transaction of its own), which
 *    deleteAccDocument wraps in ONE transaction exactly as before; its audit line can carry a note;
 *  • deletionImpactTx — what a delete would do, read under that connection with the locks a delete takes, in its order;
 *  • deletionTargets — the documents behind a list of ids, one read.
 * (The single delete's own tests are in accountingDocuments.test.ts and are unchanged.)
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const conn = { query: vi.fn() };
vi.mock("@/app/lib/db", () => ({
  query: vi.fn(),
  withTransaction: vi.fn(async (fn: (c: typeof conn) => Promise<unknown>) => fn(conn)),
}));
import { query, withTransaction } from "@/app/lib/db";

vi.mock("@/app/lib/salesDashboardStore", () => ({ prepareSaleWithLineItems: vi.fn(), insertPreparedSaleTx: vi.fn() }));
vi.mock("@/app/lib/accounting/settings", () => ({ getSellerProfile: vi.fn(), getVatRate: vi.fn(async () => 7) }));
vi.mock("@/app/lib/accounting/audit", () => ({ writeAudit: vi.fn(async () => {}) }));
import { writeAudit } from "@/app/lib/accounting/audit";
vi.mock("@/app/lib/accounting/numbering", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/app/lib/accounting/numbering")>()),
  allocateDocNo: vi.fn(),
  releaseDocNoIfLatest: vi.fn(async () => true),
}));

import { deleteAccDocument, deleteAccDocumentTx, deletionImpactTx, deletionTargets } from "@/app/lib/accounting/documents";

const actor = { userId: "admin-001", username: "admin" };

type Handler = [RegExp, (params: unknown[]) => unknown];
function router(handlers: Handler[]) {
  return async (sql: string, params: unknown[] = []) => {
    for (const [pattern, answer] of handlers) if (pattern.test(sql)) return [answer(params), []];
    return [[], []];
  };
}
/** The detail of the last audit line written. */
const lastDetail = () => String(vi.mocked(writeAudit).mock.calls.at(-1)![1].detail ?? "");
const statements = () => vi.mocked(conn.query).mock.calls.map(([sql]) => String(sql));

const invoiceRow = {
  id: "d1",
  docType: "INV",
  status: "issued",
  docNo: "INV2026120005",
  salesRecordId: null,
  relatedDocId: null,
  salesOrderId: null,
  customerPoNo: "PO-1",
  buyerName: "บริษัท เอ",
  totalSatang: 6206000,
};
const freeInvoice = (row: Record<string, unknown> = invoiceRow) =>
  router([
    [/SELECT docType, relatedDocId FROM acc_documents WHERE id = \?$/, () => [{ docType: row.docType, relatedDocId: row.relatedDocId }]],
    [/FROM acc_documents WHERE id = \? FOR UPDATE/, () => [row]],
    [/COUNT\(\*\) AS n FROM acc_payments/, () => [{ n: 0 }]],
    [/WHERE relatedDocId/, () => [{ n: 0 }]],
    [/FROM acc_counters/, () => [{ lastNo: 5 }]],
  ]);

beforeEach(() => {
  vi.clearAllMocks();
  conn.query.mockReset();
  vi.mocked(query).mockReset();
});

describe("deleteAccDocumentTx", () => {
  it("runs on the connection it is given and opens no transaction of its own", async () => {
    conn.query.mockImplementation(freeInvoice());
    const result = await deleteAccDocumentTx(conn as never, "d1", actor, { confirmed: true });
    expect(result).toMatchObject({ docNo: "INV2026120005", releasedNumber: true, saleDeleted: false });
    expect(withTransaction).not.toHaveBeenCalled();
    expect(statements()).toContain("DELETE FROM acc_documents WHERE id = ?");
    expect(writeAudit).toHaveBeenCalledWith(conn, expect.objectContaining({ action: "doc.delete", documentId: "d1" }));
  });

  it("deleteAccDocument is that, in ONE transaction", async () => {
    conn.query.mockImplementation(freeInvoice());
    const result = await deleteAccDocument("d1", actor, { confirmed: true });
    expect(result).toMatchObject({ docNo: "INV2026120005", releasedNumber: true });
    expect(withTransaction).toHaveBeenCalledTimes(1);
    expect(statements()).toContain("DELETE FROM acc_documents WHERE id = ?");
  });

  it("an audit note ends the delete's own audit line — in place of the emailed-code note a single delete adds", async () => {
    conn.query.mockImplementation(freeInvoice());
    await deleteAccDocumentTx(conn as never, "d1", actor, { confirmed: true, auditNote: " (ลบหลายใบพร้อมกัน)" });
    expect(vi.mocked(writeAudit).mock.calls.filter(([, a]) => a.documentId === "d1" && a.action === "doc.delete")).toHaveLength(1);
    expect(lastDetail().endsWith(" (ลบหลายใบพร้อมกัน)")).toBe(true);
    expect(lastDetail()).not.toContain("ยืนยันด้วยรหัสจากอีเมล");
  });

  it("with a code spent AND a note, the note stands alone (the batch says it was confirmed itself)", async () => {
    conn.query.mockImplementation(freeInvoice());
    const spendCode = vi.fn(async () => {});
    await deleteAccDocumentTx(conn as never, "d1", actor, { confirmed: true, spendCode, auditNote: " (ลบหลายใบพร้อมกัน · ยืนยันด้วยรหัสจากอีเมล)" });
    expect(lastDetail().endsWith(" (ลบหลายใบพร้อมกัน · ยืนยันด้วยรหัสจากอีเมล)")).toBe(true);
    expect(lastDetail().split("ยืนยันด้วยรหัสจากอีเมล")).toHaveLength(2);
  });

  it("without a note the single delete's line is as it was — a spent code says so, a draft says nothing", async () => {
    conn.query.mockImplementation(freeInvoice());
    await deleteAccDocumentTx(conn as never, "d1", actor, { confirmed: true, spendCode: vi.fn(async () => {}) });
    expect(lastDetail().endsWith(" (ยืนยันด้วยรหัสจากอีเมล)")).toBe(true);
    vi.mocked(writeAudit).mockClear();
    conn.query.mockImplementation(freeInvoice({ ...invoiceRow, status: "draft", docNo: null }));
    await deleteAccDocumentTx(conn as never, "d1", actor, { confirmed: false });
    expect(lastDetail()).not.toContain("(");
  });
});

describe("deletionImpactTx", () => {
  it("answers the document and what deleting it would do, read on the connection it is given", async () => {
    conn.query.mockImplementation(freeInvoice());
    const found = await deletionImpactTx(conn as never, "d1");
    expect(found?.doc).toEqual({
      id: "d1",
      docType: "INV",
      status: "issued",
      docNo: "INV2026120005",
      customerPoNo: "PO-1",
      buyerName: "บริษัท เอ",
      totalSatang: 6206000,
    });
    expect(found?.impact).toMatchObject({ status: "issued", docNo: "INV2026120005", livePayments: 0, dependentDocs: 0, blockedReason: null, isLatestNumber: true });
    expect(query).not.toHaveBeenCalled();
  });

  it("is read with LOCKING reads — a payment committed while the batch waited must count", async () => {
    conn.query.mockImplementation(freeInvoice());
    await deletionImpactTx(conn as never, "d1");
    expect(statements()).toContain("SELECT COUNT(*) AS n FROM acc_payments WHERE documentId = ? AND voidedAt IS NULL FOR UPDATE");
    expect(statements()).toContain("SELECT COUNT(*) AS n FROM acc_documents WHERE relatedDocId = ? OR salesOrderId = ? FOR UPDATE");
  });

  it("says why it cannot be deleted — the dialog's own reason", async () => {
    conn.query.mockImplementation(
      router([
        [/SELECT docType, relatedDocId FROM acc_documents WHERE id = \?$/, () => [{ docType: "INV", relatedDocId: null }]],
        [/FROM acc_documents WHERE id = \? FOR UPDATE/, () => [invoiceRow]],
        [/COUNT\(\*\) AS n FROM acc_payments/, () => [{ n: 2 }]],
      ])
    );
    const found = await deletionImpactTx(conn as never, "d1");
    expect(found?.impact.livePayments).toBe(2);
    expect(found?.impact.blockedReason).toBe("ใบนี้มีรายการรับชำระแล้ว — ยกเลิกรายการรับชำระก่อนจึงจะลบได้");
  });

  it("locks a receipt's invoice BEFORE the receipt, the order every delete and payment change takes", async () => {
    const receipt = { ...invoiceRow, id: "re1", docType: "RE", docNo: "RE2026120001", relatedDocId: "d1" };
    conn.query.mockImplementation(
      router([
        [/SELECT docType, relatedDocId FROM acc_documents WHERE id = \?$/, () => [{ docType: "RE", relatedDocId: "d1" }]],
        [/FROM acc_documents WHERE id = \? FOR UPDATE/, (p) => (p[0] === "d1" ? [{ id: "d1" }] : [receipt])],
        [/SELECT amountSatang, voidedAt, documentId FROM acc_payments WHERE receiptId/, () => [{ amountSatang: 100, voidedAt: null, documentId: "d1" }]],
        [/SELECT docNo, docType, customerPoNo FROM acc_documents WHERE id = \?/, () => [{ docNo: "INV2026120005", docType: "INV" }]],
        [/COUNT\(\*\) AS n/, () => [{ n: 0 }]],
        [/FROM acc_counters/, () => [{ lastNo: 1 }]],
      ])
    );
    const found = await deletionImpactTx(conn as never, "re1");
    expect(found?.doc.docType).toBe("RE");
    expect(found?.impact.receiptPayment).toMatchObject({ amountSatang: 100, voided: false, invoiceId: "d1", invoiceNo: "INV2026120005" });
    const calls = vi.mocked(conn.query).mock.calls;
    const invoiceLock = calls.findIndex(([sql, p]) => /FROM acc_documents WHERE id = \? FOR UPDATE/.test(String(sql)) && (p as unknown[])[0] === "d1");
    const receiptLock = calls.findIndex(([sql, p]) => /FROM acc_documents WHERE id = \? FOR UPDATE/.test(String(sql)) && (p as unknown[])[0] === "re1");
    expect(invoiceLock).toBeGreaterThan(-1);
    expect(invoiceLock).toBeLessThan(receiptLock);
  });

  it("null when there is no such document", async () => {
    conn.query.mockImplementation(router([[/SELECT docType, relatedDocId/, () => []]]));
    await expect(deletionImpactTx(conn as never, "ghost")).resolves.toBeNull();
    conn.query.mockImplementation(
      router([
        [/SELECT docType, relatedDocId FROM acc_documents WHERE id = \?$/, () => [{ docType: "INV", relatedDocId: null }]],
        [/FOR UPDATE/, () => []],
      ])
    );
    await expect(deletionImpactTx(conn as never, "gone-meanwhile")).resolves.toBeNull();
  });
});

describe("deletionTargets", () => {
  const rows = [
    { id: "a", docType: "INV", status: "issued", docNo: "INV2026120001", customerPoNo: "PO-1", buyerName: "บริษัท เอ", totalSatang: "6206000" },
    { id: "b", docType: "SO", status: "draft", docNo: null, customerPoNo: null, buyerName: "บริษัท บี", totalSatang: 100 },
  ];

  it("outside a transaction: one read of every id, as plain values", async () => {
    vi.mocked(query).mockImplementation(router([[/FROM acc_documents WHERE id IN/, () => rows]]) as never);
    const found = await deletionTargets(null, ["a", "b", "ghost"]);
    expect(vi.mocked(query)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(query).mock.calls[0][1]).toEqual(["a", "b", "ghost"]);
    expect(String(vi.mocked(query).mock.calls[0][0])).toMatch(/WHERE id IN \(\?, \?, \?\)$/);
    expect(found).toEqual([
      { id: "a", docType: "INV", status: "issued", docNo: "INV2026120001", customerPoNo: "PO-1", buyerName: "บริษัท เอ", totalSatang: 6206000 },
      { id: "b", docType: "SO", status: "draft", docNo: null, customerPoNo: "", buyerName: "บริษัท บี", totalSatang: 100 },
    ]);
  });

  it("inside a transaction: on that connection", async () => {
    conn.query.mockImplementation(router([[/FROM acc_documents WHERE id IN/, () => rows]]));
    await deletionTargets(conn as never, ["a"]);
    expect(conn.query).toHaveBeenCalledTimes(1);
    expect(query).not.toHaveBeenCalled();
  });

  it("no ids, no read", async () => {
    await expect(deletionTargets(null, [])).resolves.toEqual([]);
    expect(query).not.toHaveBeenCalled();
    expect(conn.query).not.toHaveBeenCalled();
  });
});
