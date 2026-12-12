// @vitest-environment node
/**
 * What an invoice's credit notes took off it (lib/accounting/creditLedger.ts):
 * the sum over its ISSUED credit notes only — read with locks inside a
 * transaction — and the one writer of the invoice's cache, a full re-sum.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/app/lib/db", () => ({ query: vi.fn() }));
import { query } from "@/app/lib/db";
import { creditedOf, debitedOf, recomputeCreditedTx, recomputeDebitedTx } from "@/app/lib/accounting/creditLedger";

const conn = { query: vi.fn() };

beforeEach(() => {
  vi.clearAllMocks();
  conn.query.mockReset();
});

describe("creditedOf", () => {
  it("sums the issued credit notes of the invoice — DECIMALs come back as strings", async () => {
    vi.mocked(query).mockResolvedValue([[{ t: "160500", v: "10500", b: "150000" }], []] as never);
    expect(await creditedOf(null, "inv1")).toEqual({ totalSatang: 160500, vatSatang: 10500, baseSatang: 150000 });
    const [sql, params] = vi.mocked(query).mock.calls[0];
    expect(String(sql)).toContain("WHERE relatedDocId = ? AND docType = 'CN' AND status = 'issued'");
    expect(String(sql)).not.toContain("FOR UPDATE");
    expect(params).toEqual(["inv1"]);
  });

  it("reads with locks inside a transaction", async () => {
    conn.query.mockResolvedValue([[{ t: 0, v: 0, b: 0 }], []]);
    expect(await creditedOf(conn, "inv1")).toEqual({ totalSatang: 0, vatSatang: 0, baseSatang: 0 });
    expect(String(conn.query.mock.calls[0][0])).toMatch(/FOR UPDATE$/);
    expect(query).not.toHaveBeenCalled();
  });
});

describe("recomputeCreditedTx", () => {
  it("writes the full re-sum — never adds to what is there", async () => {
    conn.query.mockResolvedValueOnce([[{ t: 107000, v: 7000, b: 100000 }], []]).mockResolvedValueOnce([{}, []]);
    await recomputeCreditedTx(conn, "inv1");
    expect(conn.query).toHaveBeenLastCalledWith("UPDATE acc_documents SET creditedSatang = ?, creditedVatSatang = ? WHERE id = ?", [107000, 7000, "inv1"]);
  });
});

// What an invoice's issued DEBIT notes added to it (v64, the owner 2026-12-11: the extra goes onto the original
// invoice) — the mirror of the credit notes' sum, with its own one writer.
describe("debitedOf", () => {
  it("sums the issued debit notes of the invoice — DECIMALs come back as strings", async () => {
    vi.mocked(query).mockResolvedValue([[{ t: "53500", v: "3500", b: "50000" }], []] as never);
    expect(await debitedOf(null, "inv1")).toEqual({ totalSatang: 53500, vatSatang: 3500, baseSatang: 50000 });
    const [sql, params] = vi.mocked(query).mock.calls[0];
    expect(String(sql)).toContain("WHERE relatedDocId = ? AND docType = 'DN' AND status = 'issued'");
    expect(String(sql)).not.toContain("FOR UPDATE");
    expect(params).toEqual(["inv1"]);
  });

  it("counts debit notes only — never a credit note, and never a voided or draft one (the WHERE says issued)", async () => {
    vi.mocked(query).mockResolvedValue([[{ t: 0, v: 0, b: 0 }], []] as never);
    await debitedOf(null, "inv1");
    const sql = String(vi.mocked(query).mock.calls[0][0]);
    expect(sql).toContain("docType = 'DN'");
    expect(sql).not.toContain("'CN'");
    expect(sql).toContain("status = 'issued'");
    expect(sql).toMatch(/SUM\(totalSatang\)[\s\S]*SUM\(vatSatang\)[\s\S]*SUM\(vatBaseSatang\)/);
  });

  it("reads with locks inside a transaction — and only then", async () => {
    conn.query.mockResolvedValue([[{ t: 0, v: 0, b: 0 }], []]);
    expect(await debitedOf(conn, "inv1")).toEqual({ totalSatang: 0, vatSatang: 0, baseSatang: 0 });
    expect(String(conn.query.mock.calls[0][0])).toMatch(/FOR UPDATE$/);
    expect(query).not.toHaveBeenCalled();
  });

  it("an invoice with no debit note is all zeros (no row, or NULLs)", async () => {
    vi.mocked(query).mockResolvedValue([[], []] as never);
    expect(await debitedOf(null, "inv1")).toEqual({ totalSatang: 0, vatSatang: 0, baseSatang: 0 });
    vi.mocked(query).mockResolvedValue([[{ t: null, v: null, b: null }], []] as never);
    expect(await debitedOf(null, "inv1")).toEqual({ totalSatang: 0, vatSatang: 0, baseSatang: 0 });
  });
});

describe("recomputeDebitedTx", () => {
  it("writes the full re-sum of BOTH columns, for that invoice — never adds to what is there", async () => {
    conn.query.mockResolvedValueOnce([[{ t: 107000, v: 7000, b: 100000 }], []]).mockResolvedValueOnce([{}, []]);
    await recomputeDebitedTx(conn, "inv1");
    expect(conn.query).toHaveBeenCalledTimes(2);
    // The sum is read under the lock, from that invoice's debit notes.
    expect(String(conn.query.mock.calls[0][0])).toContain("docType = 'DN'");
    expect(conn.query.mock.calls[0][1]).toEqual(["inv1"]);
    expect(conn.query).toHaveBeenLastCalledWith("UPDATE acc_documents SET debitedSatang = ?, debitedVatSatang = ? WHERE id = ?", [107000, 7000, "inv1"]);
  });

  it("writes zeros when its last debit note is gone (voided or deleted)", async () => {
    conn.query.mockResolvedValueOnce([[{ t: 0, v: 0, b: 0 }], []]).mockResolvedValueOnce([{}, []]);
    await recomputeDebitedTx(conn, "inv9");
    expect(conn.query).toHaveBeenLastCalledWith("UPDATE acc_documents SET debitedSatang = ?, debitedVatSatang = ? WHERE id = ?", [0, 0, "inv9"]);
  });

  it("leaves the credited columns alone — each cache has its own writer", async () => {
    conn.query.mockResolvedValueOnce([[{ t: 5, v: 1, b: 4 }], []]).mockResolvedValueOnce([{}, []]);
    await recomputeDebitedTx(conn, "inv1");
    expect(String(conn.query.mock.calls[1][0])).not.toContain("credited");
  });
});
