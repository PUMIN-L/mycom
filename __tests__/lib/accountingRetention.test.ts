// @vitest-environment node
/**
 * What the keeping rules are read from (lib/accounting/retention.ts, Q7.1): four plain reads — the documents, the money
 * received against them, the billing notes' items and the commission payouts — handed to retentionRules.ts. It only
 * reads: no write, no transaction, nothing is deleted or emailed.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/app/lib/db", () => ({ query: vi.fn() }));
import { query } from "@/app/lib/db";

import { loadRetentionSets } from "@/app/lib/accounting/retention";

type Handler = [RegExp, () => unknown[]];
function router(handlers: Handler[]) {
  return async (sql: string) => {
    for (const [pattern, answer] of handlers) if (pattern.test(sql)) return [answer(), []];
    return [[], []];
  };
}
const sqlOf = (pattern: RegExp) => vi.mocked(query).mock.calls.find(([s]) => pattern.test(String(s)))!;

// One acc_documents row the way MySQL hands it over: BIGINT as a string, a missing link as null.
const DOC_ROW = {
  id: "d1", docType: "INV", docNo: "INV2026030001", status: "issued", issueDate: "2026-03-05", customerPoNo: "", buyerName: "บริษัท เอ จำกัด",
  totalSatang: "214000", relatedDocId: null, salesOrderId: null, salesRecordId: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(query).mockReset();
  vi.mocked(query).mockImplementation(router([]) as never);
});

describe("loadRetentionSets: what it reads", () => {
  it("reads the four tables with plain SELECTs — and nothing else", async () => {
    await loadRetentionSets();
    const calls = vi.mocked(query).mock.calls.map(([s]) => String(s));
    expect(calls).toHaveLength(4);
    expect(calls.some((s) => /FROM acc_documents/.test(s))).toBe(true);
    expect(calls.some((s) => /FROM acc_payments/.test(s))).toBe(true);
    expect(calls.some((s) => /FROM acc_billing_items/.test(s))).toBe(true);
    expect(calls.some((s) => /FROM acc_commission_payouts/.test(s))).toBe(true);
    for (const sql of calls) {
      expect(sql.trim().toUpperCase().startsWith("SELECT"), sql).toBe(true);
      expect(sql, sql).not.toMatch(/\b(INSERT|UPDATE|DELETE|REPLACE|ALTER|DROP|CREATE|TRUNCATE|LOCK)\b/i);
      expect(sql, sql).not.toMatch(/FOR UPDATE|SELECT\s+\*/i);
    }
  });

  it("asks each table only for the columns the rules need", async () => {
    await loadRetentionSets();
    const [docSql] = sqlOf(/FROM acc_documents/);
    for (const column of ["id", "docType", "docNo", "status", "issueDate", "customerPoNo", "buyerName", "totalSatang", "relatedDocId", "salesOrderId", "salesRecordId"]) {
      expect(String(docSql), column).toMatch(new RegExp(`\\b${column}\\b`));
    }
    const [paySql] = sqlOf(/FROM acc_payments/);
    for (const column of ["documentId", "receiptId", "billingNoteId", "paidDate"]) expect(String(paySql), column).toMatch(new RegExp(`\\b${column}\\b`));
    const [itemSql] = sqlOf(/FROM acc_billing_items/);
    for (const column of ["billingNoteId", "invoiceId"]) expect(String(itemSql), column).toMatch(new RegExp(`\\b${column}\\b`));
    const [payoutSql] = sqlOf(/FROM acc_commission_payouts/);
    for (const column of ["salesOrderId", "paidDate"]) expect(String(payoutSql), column).toMatch(new RegExp(`\\b${column}\\b`));
  });

  it("takes every row — voided payments and payouts, drafts and voided documents — with no WHERE", async () => {
    await loadRetentionSets();
    for (const [sql] of vi.mocked(query).mock.calls) expect(String(sql), String(sql)).not.toMatch(/\bWHERE\b/i);
  });

  it("no rows, no sets", async () => {
    expect(await loadRetentionSets()).toEqual([]);
  });
});

describe("loadRetentionSets: mapping the rows", () => {
  it("turns string BIGINTs into numbers and a null or empty link into null", async () => {
    vi.mocked(query).mockImplementation(router([
      [/FROM acc_documents/, () => [
        { ...DOC_ROW },
        { ...DOC_ROW, id: "d2", docType: "RE", docNo: "", status: "draft", totalSatang: 0, relatedDocId: "", salesOrderId: "", salesRecordId: "", customerPoNo: null, buyerName: null },
      ]],
    ]) as never);
    const sets = await loadRetentionSets();
    expect(sets).toHaveLength(2);
    expect(sets[0].documents[0]).toEqual({
      id: "d1", docType: "INV", docNo: "INV2026030001", status: "issued", issueDate: "2026-03-05", customerPoNo: "", buyerName: "บริษัท เอ จำกัด",
      totalSatang: 214000, relatedDocId: null, salesOrderId: null, salesRecordId: null,
    });
    // An empty or null text is "" — an empty docNo or link is null (a draft has no number yet).
    expect(sets[1].documents[0]).toEqual({
      id: "d2", docType: "RE", docNo: null, status: "draft", issueDate: "2026-03-05", customerPoNo: "", buyerName: "",
      totalSatang: 0, relatedDocId: null, salesOrderId: null, salesRecordId: null,
    });
  });

  it("an empty link row links nothing — two such documents stay two sets", async () => {
    vi.mocked(query).mockImplementation(router([
      [/FROM acc_documents/, () => [
        { ...DOC_ROW, id: "d1", relatedDocId: "", salesOrderId: "", salesRecordId: "" },
        { ...DOC_ROW, id: "d2", relatedDocId: "", salesOrderId: "", salesRecordId: "" },
      ]],
      [/FROM acc_payments/, () => [{ documentId: "", receiptId: null, billingNoteId: "", paidDate: "2026-04-01" }]],
    ]) as never);
    const sets = await loadRetentionSets();
    expect(sets.map((s) => s.documentIds)).toEqual([["d1"], ["d2"]]);
  });

  it("keeps ids as text and the links of the other tables as they are", async () => {
    vi.mocked(query).mockImplementation(router([
      [/FROM acc_documents/, () => [
        { ...DOC_ROW, id: "bn1", docType: "BN" },
        { ...DOC_ROW, id: "inv1" },
        { ...DOC_ROW, id: "re1", docType: "RE" },
      ]],
      [/FROM acc_billing_items/, () => [{ billingNoteId: "bn1", invoiceId: "inv1" }]],
      [/FROM acc_payments/, () => [{ documentId: "inv1", receiptId: "re1", billingNoteId: null, paidDate: "2027-02-02" }]],
    ]) as never);
    const sets = await loadRetentionSets();
    expect(sets).toHaveLength(1);
    expect(sets[0].documentIds).toEqual(["bn1", "inv1", "re1"]);
    expect(sets[0].dueDate).toBe("2034-01-01");
  });
});

describe("loadRetentionSets: the whole way through", () => {
  it("a customer PO, the invoice made from it, its receipt, the payment and a commission payout are ONE set; an unrelated document is its own", async () => {
    vi.mocked(query).mockImplementation(router([
      [/FROM acc_documents/, () => [
        { ...DOC_ROW, id: "x1", docNo: "INV2026050009", issueDate: "2026-05-01" },
        { ...DOC_ROW, id: "so1", docType: "SO", docNo: null, customerPoNo: "PO-77", issueDate: "2026-02-01" },
        { ...DOC_ROW, id: "inv1", salesOrderId: "so1", issueDate: "2026-03-05" },
        { ...DOC_ROW, id: "re1", docType: "RE", docNo: "RE2026030001", relatedDocId: "inv1", issueDate: "2026-03-06" },
      ]],
      [/FROM acc_payments/, () => [{ documentId: "inv1", receiptId: "re1", billingNoteId: null, paidDate: "2026-03-06" }]],
      [/FROM acc_commission_payouts/, () => [{ salesOrderId: "so1", paidDate: "2027-01-15" }]],
    ]) as never);
    const sets = await loadRetentionSets();
    expect(sets.map((s) => [s.key, s.documentIds, s.newestDate, s.dueDate])).toEqual([
      // The unrelated document is due first: 2026 + 6 + 1.
      ["x1", ["x1"], "2026-05-01", "2033-01-01"],
      // The set waits for its newest date, the payout of 15 January 2027.
      ["inv1", ["inv1", "re1", "so1"], "2027-01-15", "2034-01-01"],
    ]);
    expect(sets[1].documents.map((d) => d.id)).toEqual(["so1", "inv1", "re1"]);
  });

  it("a row with an unreadable date keeps its set from ever being due", async () => {
    vi.mocked(query).mockImplementation(router([
      [/FROM acc_documents/, () => [{ ...DOC_ROW, id: "d1", issueDate: "0026-03-05" }]],
    ]) as never);
    const sets = await loadRetentionSets();
    expect(sets).toHaveLength(1);
    expect(sets[0]).toMatchObject({ newestDate: null, dueDate: null });
  });
});
