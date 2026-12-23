// @vitest-environment node
/**
 * The owner's tool for the OLD /dashboard sales — the ones typed in by hand
 * before the accounting module existed (lib/manualSalesPurge.ts):
 *  • "old hand-typed" = no acc_documents row points at the sale AND its dealId
 *    is NULL (a dealId belongs to a customer PO and to commission);
 *  • listManualSales shows exactly what would go, the total summed in satang;
 *  • purgeManualSales deletes in ONE transaction, and RE-CHECKS inside it —
 *    an id that was linked, got a dealId or vanished in the meantime is
 *    skipped, never deleted;
 *  • the customers' machines are only UNLINKED (never deleted), the sale's
 *    line items and cost items go by hand first, then the sale;
 *  • one audit row, written last.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const conn = { query: vi.fn() };
vi.mock("@/app/lib/db", () => ({
  query: vi.fn(),
  withTransaction: vi.fn(async (fn: (c: typeof conn) => Promise<unknown>) => fn(conn)),
}));
import { query, withTransaction } from "@/app/lib/db";
vi.mock("@/app/lib/accounting/audit", () => ({ writeAudit: vi.fn(async () => {}) }));
import { writeAudit } from "@/app/lib/accounting/audit";
import { listManualSales, purgeManualSales } from "@/app/lib/manualSalesPurge";

const actor = { userId: "admin-001", username: "admin" };

type SaleRow = { id: string; totalAmount: string; dealId: string | null; saleDate: string };

/**
 * A tiny fake of the tables the purge touches: `conn.query` answers by what the
 * SQL says and remembers every statement, so the tests can read the order of
 * the work and what each statement was given.
 */
let sales: SaleRow[] = [];
let linked: Set<string> = new Set();
let machinesOf: Record<string, number> = {};
let log: Array<{ sql: string; params: unknown[] }> = [];

function fakeDb() {
  conn.query.mockImplementation(async (rawSql: string, params: unknown[] = []) => {
    const sql = String(rawSql).replace(/\s+/g, " ").trim();
    log.push({ sql, params });
    if (/^SELECT .* FROM sales_records WHERE id IN/.test(sql)) {
      return [sales.filter((s) => params.includes(s.id)), []];
    }
    if (/^SELECT .* FROM acc_documents WHERE salesRecordId IN/.test(sql)) {
      return [params.filter((p) => linked.has(String(p))).map((p) => ({ salesRecordId: p })), []];
    }
    if (/^UPDATE customer_equipments SET salesRecordId = '' WHERE salesRecordId IN/.test(sql)) {
      const n = params.reduce<number>((sum, p) => sum + (machinesOf[String(p)] ?? 0), 0);
      return [{ affectedRows: n }, []];
    }
    if (/^DELETE FROM sales_records WHERE id IN/.test(sql)) {
      sales = sales.filter((s) => !params.includes(s.id));
      return [{ affectedRows: params.length }, []];
    }
    return [{ affectedRows: 0 }, []];
  });
}

const sale = (id: string, totalAmount = "1000.00", saleDate = "2026-01-05", dealId: string | null = null): SaleRow => ({ id, totalAmount, dealId, saleDate });
const statements = () => log.map((l) => l.sql);
const idx = (re: RegExp) => statements().findIndex((s) => re.test(s));

beforeEach(() => {
  vi.clearAllMocks();
  conn.query.mockReset();
  sales = [];
  linked = new Set();
  machinesOf = {};
  log = [];
  fakeDb();
});

// ── listManualSales ──────────────────────────────────────────────────────────
describe("listManualSales", () => {
  const listRow = (over: Record<string, unknown> = {}) => ({
    id: "s1",
    saleDate: "2026-01-05",
    productName: "เครื่องวัดความดัน",
    customerName: "คุณสมชาย",
    companyName: "บริษัท ก จำกัด",
    totalAmount: "1500.00",
    costAmount: "900.00",
    ...over,
  });

  it("asks only for the sales no document points at and that carry no dealId — a plain read, oldest first", async () => {
    vi.mocked(query).mockResolvedValueOnce([[], []] as never);
    await listManualSales();
    const sql = String(vi.mocked(query).mock.calls[0][0]).replace(/\s+/g, " ");
    expect(sql).toContain("sr.dealId IS NULL");
    expect(sql).toContain("NOT EXISTS (SELECT 1 FROM acc_documents d WHERE d.salesRecordId = sr.id)");
    expect(sql).toMatch(/ORDER BY sr\.saleDate, sr\.createdAt/);
    expect(sql).toContain("LEFT JOIN customers c ON sr.customerId = c.id");
    expect(sql).toContain("LEFT JOIN companies co ON sr.companyId = co.id");
    expect(sql).not.toMatch(/FOR UPDATE/i);
  });

  it("answers each sale with its names, money as baht numbers and how many machines it carries", async () => {
    vi.mocked(query)
      .mockResolvedValueOnce([[listRow(), listRow({ id: "s2", saleDate: "2026-02-01", customerName: null, companyName: null })], []] as never)
      .mockResolvedValueOnce([[{ salesRecordId: "s1", machines: 2 }], []] as never);
    const out = await listManualSales();
    expect(out.rows).toEqual([
      { id: "s1", saleDate: "2026-01-05", productName: "เครื่องวัดความดัน", customerName: "คุณสมชาย", companyName: "บริษัท ก จำกัด", totalAmount: 1500, costAmount: 900, machines: 2 },
      { id: "s2", saleDate: "2026-02-01", productName: "เครื่องวัดความดัน", customerName: "", companyName: "", totalAmount: 1500, costAmount: 900, machines: 0 },
    ]);
    // The machine count is one grouped read, never a delete.
    const machineSql = String(vi.mocked(query).mock.calls[1][0]).replace(/\s+/g, " ");
    expect(machineSql).toMatch(/FROM customer_equipments WHERE salesRecordId IN \(\?, \?\) GROUP BY salesRecordId/);
    expect(vi.mocked(query).mock.calls[1][1]).toEqual(["s1", "s2"]);
  });

  it("the summary adds in satang — 0.10 + 0.20 is 0.30, not 0.30000000000000004 — and names the first and last day and the machines", async () => {
    vi.mocked(query)
      .mockResolvedValueOnce([
        [
          listRow({ id: "a", saleDate: "2025-11-03", totalAmount: "0.10", costAmount: "0.01" }),
          listRow({ id: "b", saleDate: "2025-12-31", totalAmount: "0.20", costAmount: "0.02" }),
          listRow({ id: "c", saleDate: "2026-01-09", totalAmount: "1234567.89", costAmount: "0.07" }),
        ],
        [],
      ] as never)
      .mockResolvedValueOnce([[{ salesRecordId: "a", machines: 1 }, { salesRecordId: "c", machines: 3 }], []] as never);
    const { summary } = await listManualSales();
    expect(summary).toEqual({
      count: 3,
      totalAmount: 1234568.19,
      costAmount: 0.1,
      firstDate: "2025-11-03",
      lastDate: "2026-01-09",
      machines: 4,
    });
  });

  it("nothing to list: an empty answer, and no second read", async () => {
    vi.mocked(query).mockResolvedValueOnce([[], []] as never);
    const out = await listManualSales();
    expect(out).toEqual({ rows: [], summary: { count: 0, totalAmount: 0, costAmount: 0, firstDate: null, lastDate: null, machines: 0 } });
    expect(query).toHaveBeenCalledTimes(1);
  });

  it("counts machines in batches of 500 ids", async () => {
    const rows = Array.from({ length: 1200 }, (_, i) => listRow({ id: `s${i}` }));
    vi.mocked(query)
      .mockResolvedValueOnce([rows, []] as never)
      .mockResolvedValue([[], []] as never);
    const out = await listManualSales();
    expect(out.rows).toHaveLength(1200);
    const machineCalls = vi.mocked(query).mock.calls.slice(1);
    expect(machineCalls).toHaveLength(3);
    expect(machineCalls.map((c) => (c[1] as unknown[]).length)).toEqual([500, 500, 200]);
  });
});

// ── purgeManualSales ─────────────────────────────────────────────────────────
describe("purgeManualSales", () => {
  it("deletes the confirmed sales in one transaction: unlinks the machines, deletes the items and cost items by hand, then the sales", async () => {
    sales = [sale("s1", "1500.00", "2026-01-05"), sale("s2", "2500.50", "2026-03-20")];
    machinesOf = { s1: 2, s2: 1 };
    const result = await purgeManualSales(["s1", "s2"], actor);
    expect(result).toEqual({ deleted: 2, skipped: 0, machinesUnlinked: 3, totalAmount: 4000.5 });
    expect(withTransaction).toHaveBeenCalledTimes(1);
    expect(query).not.toHaveBeenCalled(); // everything through the transaction's connection

    const order = [
      idx(/^SELECT .* FROM sales_records WHERE id IN .* FOR UPDATE$/),
      idx(/^SELECT .* FROM acc_documents WHERE salesRecordId IN/),
      idx(/^UPDATE customer_equipments SET salesRecordId = '' WHERE salesRecordId IN/),
      idx(/^DELETE FROM sales_record_items WHERE salesRecordId IN/),
      idx(/^DELETE FROM sale_cost_items WHERE salesRecordId IN/),
      idx(/^DELETE FROM sales_records WHERE id IN/),
    ];
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order); // in exactly this order
    for (const i of order.slice(2)) expect(log[i].params).toEqual(["s1", "s2"]);
    expect(sales).toEqual([]);
  });

  it("locks the sales rows (FOR UPDATE) and reads acc_documents plainly — no lock on it, the accounting module locks the document first", async () => {
    sales = [sale("s1")];
    await purgeManualSales(["s1"], actor);
    const lock = log[idx(/FROM sales_records WHERE id IN/)].sql;
    expect(lock).toMatch(/FOR UPDATE$/);
    const docs = log[idx(/FROM acc_documents/)].sql;
    expect(docs).not.toMatch(/FOR UPDATE/i);
  });

  it("NEVER deletes a customer's machine — it only unlinks it", async () => {
    sales = [sale("s1"), sale("s2")];
    machinesOf = { s1: 4 };
    await purgeManualSales(["s1", "s2"], actor);
    expect(statements().some((s) => /DELETE\s+FROM\s+customer_equipments/i.test(s))).toBe(false);
    expect(statements().some((s) => /customer_equipments/.test(s) && !/^UPDATE customer_equipments SET salesRecordId = '' WHERE salesRecordId IN/.test(s))).toBe(false);
  });

  it("re-checks inside the transaction: a sale that got linked to a document, got a dealId or vanished is skipped and never deleted", async () => {
    sales = [sale("ok", "100.00"), sale("linked", "200.00"), sale("deal", "300.00", "2026-01-05", "PO-1")];
    linked = new Set(["linked"]);
    const result = await purgeManualSales(["ok", "linked", "deal", "ghost"], actor);
    expect(result).toEqual({ deleted: 1, skipped: 3, machinesUnlinked: 0, totalAmount: 100 });
    // Not one write touched the three that did not qualify.
    for (const l of log.filter((l) => /^(UPDATE|DELETE)/.test(l.sql))) {
      expect(l.params).toEqual(["ok"]);
    }
    expect(sales.map((s) => s.id).sort()).toEqual(["deal", "linked"]);
  });

  it("the sales DELETE itself still carries dealId IS NULL — a last guard at the statement", async () => {
    sales = [sale("s1")];
    await purgeManualSales(["s1"], actor);
    expect(log[idx(/^DELETE FROM sales_records/)].sql).toMatch(/AND dealId IS NULL$/);
  });

  it("nothing qualifies: nothing written, no audit row", async () => {
    sales = [sale("deal", "300.00", "2026-01-05", "PO-1"), sale("linked")];
    linked = new Set(["linked"]);
    const result = await purgeManualSales(["deal", "linked", "ghost"], actor);
    expect(result).toEqual({ deleted: 0, skipped: 3, machinesUnlinked: 0, totalAmount: 0 });
    expect(statements().filter((s) => /^(UPDATE|DELETE)/.test(s))).toEqual([]);
    expect(writeAudit).not.toHaveBeenCalled();
  });

  it("an id sent twice counts once", async () => {
    sales = [sale("s1")];
    const result = await purgeManualSales(["s1", "s1"], actor);
    expect(result).toMatchObject({ deleted: 1, skipped: 0 });
    expect(log[idx(/FROM sales_records WHERE id IN/)].params).toEqual(["s1"]);
  });

  it("no ids: nothing opened, nothing written", async () => {
    const result = await purgeManualSales([], actor);
    expect(result).toEqual({ deleted: 0, skipped: 0, machinesUnlinked: 0, totalAmount: 0 });
    expect(withTransaction).not.toHaveBeenCalled();
    expect(writeAudit).not.toHaveBeenCalled();
  });

  it("more than 500 ids go in batches of at most 500 per IN list — all in ONE transaction, with ONE audit row", async () => {
    sales = Array.from({ length: 1100 }, (_, i) => sale(`s${i}`, "10.00"));
    const result = await purgeManualSales(sales.map((s) => s.id), actor);
    expect(result).toMatchObject({ deleted: 1100, skipped: 0, totalAmount: 11000 });
    expect(withTransaction).toHaveBeenCalledTimes(1);
    for (const l of log) expect(l.params.length).toBeLessThanOrEqual(500);
    const locks = log.filter((l) => /FROM sales_records WHERE id IN .* FOR UPDATE$/.test(l.sql));
    expect(locks.map((l) => l.params.length)).toEqual([500, 500, 100]);
    expect(log.filter((l) => /^DELETE FROM sales_records/.test(l.sql))).toHaveLength(3);
    expect(writeAudit).toHaveBeenCalledTimes(1);
  });

  it("writes one audit row, last, through the transaction's connection — who, what, how much, which days, how many machines kept", async () => {
    sales = [sale("s1", "1500.00", "2026-03-20"), sale("s2", "2500.50", "2026-01-05")];
    machinesOf = { s1: 2, s2: 1 };
    await purgeManualSales(["s1", "s2"], actor);
    expect(writeAudit).toHaveBeenCalledTimes(1);
    expect(writeAudit).toHaveBeenCalledWith(conn, {
      ...actor,
      action: "sales.purge",
      documentId: null,
      docNo: null,
      detail: "ลบยอดขายที่กรอกเองบน Dashboard 2 รายการ รวม 4,000.50 บาท (วันที่ 5 ม.ค. 2026–20 มี.ค. 2026) · เครื่องของลูกค้า 3 เครื่องเก็บไว้",
    });
    // …after every delete.
    const lastWrite = Math.max(...vi.mocked(conn.query).mock.invocationCallOrder);
    expect(vi.mocked(writeAudit).mock.invocationCallOrder[0]).toBeGreaterThan(lastWrite);
  });

  it("the audit detail counts only what was really deleted, and the total adds in satang", async () => {
    sales = [sale("a", "0.10"), sale("b", "0.20"), sale("deal", "999.00", "2026-01-05", "PO-9")];
    const result = await purgeManualSales(["a", "b", "deal"], actor);
    expect(result.totalAmount).toBe(0.3);
    const detail = String(vi.mocked(writeAudit).mock.calls[0][1].detail);
    expect(detail).toContain("2 รายการ รวม 0.30 บาท");
  });

  it("a statement that fails stops the work: the error goes up and no audit row is written", async () => {
    sales = [sale("s1")];
    conn.query.mockImplementation(async (rawSql: string) => {
      const sql = String(rawSql).replace(/\s+/g, " ").trim();
      if (/^DELETE FROM sale_cost_items/.test(sql)) throw new Error("boom");
      if (/^SELECT .* FROM sales_records/.test(sql)) return [sales, []];
      return [[], []];
    });
    await expect(purgeManualSales(["s1"], actor)).rejects.toThrow("boom");
    expect(writeAudit).not.toHaveBeenCalled();
  });
});
