// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const conn = { query: vi.fn() };
vi.mock("@/app/lib/db", () => ({
  query: vi.fn(),
  withTransaction: vi.fn(async (fn: (c: typeof conn) => Promise<unknown>) => fn(conn)),
}));

import { query, withTransaction } from "@/app/lib/db";
import {
  createPurchaseOrder,
  getPurchaseOrder,
  listPurchaseOrders,
  cancelPurchaseOrder,
  supersedePurchaseOrder,
  PoDocNoConflictError,
  PurchaseOrderExistsError,
  PurchaseOrderNotFoundError,
  PurchaseOrderFinalizedError,
  purgeExpiredPurchaseOrders,
  samePurchaseOrderContent,
} from "@/app/lib/poStore";

beforeEach(() => {
  vi.clearAllMocks();
  conn.query.mockReset();
});

const dupEntryError = () => Object.assign(new Error("ER_DUP_ENTRY"), { code: "ER_DUP_ENTRY" });

const rec = {
  id: "po1",
  docNo: "PO150926-22",
  data: { supplierCompany: "บริษัท ก", items: [{ qty: 1, unitPrice: 100 }] },
  createdAt: "2026-09-15T00:00:00.000Z",
};

describe("createPurchaseOrder", () => {
  // Same construction as saveQuotationAtomic (quotationStore.ts) — see that
  // file's own tests for the reasoning this mirrors verbatim.
  it("reserves a FREE docNo via an atomic ledger INSERT, then inserts the PO", async () => {
    conn.query
      .mockResolvedValueOnce([{ affectedRows: 1 }]) // INSERT used_docnos
      .mockResolvedValueOnce([{ affectedRows: 1 }]); // INSERT purchase_orders

    await createPurchaseOrder(rec);

    expect(conn.query).toHaveBeenCalledTimes(2);
    expect(conn.query.mock.calls[0][0]).toContain("INSERT INTO used_docnos");
    expect(conn.query.mock.calls[0][1]).toEqual([rec.docNo, rec.id, rec.createdAt]);
    expect(conn.query.mock.calls[1][0]).toContain("INSERT INTO purchase_orders");
  });

  it("throws PoDocNoConflictError and writes NOTHING when a DIFFERENT PO owns the docNo", async () => {
    conn.query
      .mockResolvedValueOnce(Promise.reject(dupEntryError()))
      .mockResolvedValueOnce([[{ quotationId: "other-po" }]]);

    await expect(createPurchaseOrder(rec)).rejects.toBeInstanceOf(PoDocNoConflictError);
    expect(
      conn.query.mock.calls.some(([sql]) => String(sql).includes("INSERT INTO purchase_orders"))
    ).toBe(false);
  });

  it("skips the ledger entirely when the PO has no docNo", async () => {
    conn.query.mockResolvedValueOnce([{ affectedRows: 1 }]);
    await createPurchaseOrder({ ...rec, docNo: "" });
    expect(conn.query).toHaveBeenCalledTimes(1);
    expect(conn.query.mock.calls[0][0]).toContain("INSERT INTO purchase_orders");
  });
});

describe("getPurchaseOrder / listPurchaseOrders", () => {
  it("returns null when the PO doesn't exist", async () => {
    vi.mocked(query).mockResolvedValueOnce([[]] as any);
    expect(await getPurchaseOrder("missing")).toBeNull();
  });

  it("parses the stored JSON blob back into an object", async () => {
    vi.mocked(query).mockResolvedValueOnce([
      [{ id: "po1", docNo: "PO150926-22", data: JSON.stringify({ a: 1 }), supersededById: null, cancelledAt: null, createdAt: "2026-09-15T00:00:00.000Z" }],
    ] as any);
    const rec = await getPurchaseOrder("po1");
    expect(rec?.data).toEqual({ a: 1 });
    expect(rec?.cancelledAt).toBeNull();
  });

  it("summarizes the grand total and supplier name the same way the builder computes them", async () => {
    vi.mocked(query).mockResolvedValueOnce([
      [
        {
          id: "po1",
          docNo: "PO150926-22",
          data: JSON.stringify({
            supplierCompany: "บริษัท ก",
            items: [{ qty: 2, unitPrice: 100 }],
            vatEnabled: true,
          }),
          createdAt: "2026-09-15T00:00:00.000Z",
          cancelledAt: null,
          supersededById: null,
        },
      ],
    ] as any);
    const [summary] = await listPurchaseOrders();
    expect(summary.supplier).toBe("บริษัท ก");
    expect(summary.total).toBeCloseTo(200 * 1.07);
  });
});

describe("cancelPurchaseOrder", () => {
  it("marks the row cancelled", async () => {
    conn.query
      .mockResolvedValueOnce([[{ cancelledAt: null, supersededById: null }]]) // lock+check
      .mockResolvedValueOnce([{ affectedRows: 1 }]); // UPDATE
    await cancelPurchaseOrder("po1", "2026-09-15T00:00:00.000Z");
    expect(conn.query.mock.calls[1][0]).toContain("UPDATE purchase_orders SET cancelledAt");
  });

  it("throws PurchaseOrderNotFoundError for a missing PO", async () => {
    conn.query.mockResolvedValueOnce([[]]);
    await expect(cancelPurchaseOrder("missing", "now")).rejects.toBeInstanceOf(
      PurchaseOrderNotFoundError
    );
  });

  it("refuses a repeat cancel on an already-cancelled PO", async () => {
    conn.query.mockResolvedValueOnce([[{ cancelledAt: "2026-09-01T00:00:00.000Z", supersededById: null }]]);
    const err = await cancelPurchaseOrder("po1", "now").catch((e) => e);
    expect(err).toBeInstanceOf(PurchaseOrderFinalizedError);
    expect(err.reason).toBe("cancelled");
  });

  it("refuses to cancel a PO that has already been superseded", async () => {
    conn.query.mockResolvedValueOnce([[{ cancelledAt: null, supersededById: "po2" }]]);
    const err = await cancelPurchaseOrder("po1", "now").catch((e) => e);
    expect(err).toBeInstanceOf(PurchaseOrderFinalizedError);
    expect(err.reason).toBe("superseded");
  });
});

const newRec = {
  id: "po2",
  docNo: "PO150926-23",
  data: { supplierCompany: "บริษัท ก แก้ไข", items: [] },
  createdAt: "2026-09-15T01:00:00.000Z",
};

describe("supersedePurchaseOrder", () => {
  it("inserts the new PO and stamps the old row's supersededById, in one transaction", async () => {
    conn.query
      .mockResolvedValueOnce([[{ cancelledAt: null, supersededById: null }]]) // lock old row
      .mockResolvedValueOnce([{ affectedRows: 1 }]) // INSERT used_docnos (new docNo)
      .mockResolvedValueOnce([{ affectedRows: 1 }]) // INSERT purchase_orders (new row)
      .mockResolvedValueOnce([{ affectedRows: 1 }]); // UPDATE old row's supersededById

    await supersedePurchaseOrder("po1", newRec);

    expect(conn.query.mock.calls[2][0]).toContain("INSERT INTO purchase_orders");
    const finalCall = conn.query.mock.calls[3];
    expect(finalCall[0]).toContain("UPDATE purchase_orders SET supersededById");
    expect(finalCall[1]).toEqual(["po2", "po1"]);
  });

  it("throws PurchaseOrderNotFoundError when the old PO doesn't exist", async () => {
    conn.query.mockResolvedValueOnce([[]]);
    await expect(supersedePurchaseOrder("missing", newRec)).rejects.toBeInstanceOf(
      PurchaseOrderNotFoundError
    );
  });

  it("refuses to supersede a PO that is already cancelled", async () => {
    conn.query.mockResolvedValueOnce([[{ cancelledAt: "2026-09-01T00:00:00.000Z", supersededById: null }]]);
    const err = await supersedePurchaseOrder("po1", newRec).catch((e) => e);
    expect(err).toBeInstanceOf(PurchaseOrderFinalizedError);
    expect(err.reason).toBe("cancelled");
  });

  it("refuses to supersede a PO that has already been superseded once", async () => {
    conn.query.mockResolvedValueOnce([[{ cancelledAt: null, supersededById: "po-existing" }]]);
    const err = await supersedePurchaseOrder("po1", newRec).catch((e) => e);
    expect(err).toBeInstanceOf(PurchaseOrderFinalizedError);
    expect(err.reason).toBe("superseded");
  });

  it("throws PoDocNoConflictError and never stamps the old row when the new docNo is taken", async () => {
    conn.query
      .mockResolvedValueOnce([[{ cancelledAt: null, supersededById: null }]]) // lock old row
      .mockResolvedValueOnce(Promise.reject(dupEntryError())) // ledger insert fails
      .mockResolvedValueOnce([[{ quotationId: "someone-else" }]]); // owned by someone else

    await expect(supersedePurchaseOrder("po1", newRec)).rejects.toBeInstanceOf(PoDocNoConflictError);
    expect(
      conn.query.mock.calls.some(([sql]) => String(sql).includes("UPDATE purchase_orders SET supersededById"))
    ).toBe(false);
  });
});

// ── A saved PO is never overwritten (step 4, B1) ─────────────────────────────
//
// The first save can reach the server and its answer be lost; the admin then changes something and presses save again with the SAME id. The
// old insert (`ON DUPLICATE KEY UPDATE`) rewrote the stored PO — even a cancelled or a superseded one. These tests run the store against a
// small in-memory stand-in for the three tables it touches, so what is KEPT afterwards can be looked at, not only which statements were sent.

interface FakePo {
  docNo: string;
  data: unknown;
  cancelledAt: string | null;
  supersededById: string | null;
  createdAt: string;
}

/** The same value with every object's keys in the opposite order — what the JSON column hands back is not in the order it was given. */
function reversedKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(reversedKeys);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).reverse().map(([k, v]) => [k, reversedKeys(v)]));
  }
  return value;
}

function fakePoDb(seed: { po?: Record<string, FakePo>; ledger?: Record<string, string> } = {}, dataForm: "string" | "object" = "string") {
  const po = new Map<string, FakePo>(Object.entries(seed.po ?? {}));
  const ledger = new Map<string, { quotationId: string; createdAt: string }>(
    Object.entries(seed.ledger ?? {}).map(([docNo, quotationId]) => [docNo, { quotationId, createdAt: "seed" }])
  );
  const log: string[] = [];
  conn.query.mockImplementation(async (sql: string, params: unknown[] = []) => {
    const s = String(sql).replace(/\s+/g, " ").trim();
    log.push(s);
    if (s.startsWith("INSERT INTO used_docnos")) {
      const [docNo, quotationId, createdAt] = params as string[];
      if (ledger.has(docNo)) throw dupEntryError();
      ledger.set(docNo, { quotationId, createdAt });
      return [{ affectedRows: 1 }];
    }
    if (s.startsWith("SELECT quotationId FROM used_docnos WHERE docNo = ? FOR UPDATE")) {
      const row = ledger.get(params[0] as string);
      return [row ? [{ quotationId: row.quotationId }] : []];
    }
    if (s.startsWith("UPDATE used_docnos SET createdAt = ? WHERE docNo = ?")) {
      const row = ledger.get(params[1] as string);
      if (row) row.createdAt = params[0] as string;
      return [{ affectedRows: row ? 1 : 0 }];
    }
    if (s.startsWith("INSERT INTO purchase_orders")) {
      const [id, docNo, data, createdAt] = params as string[];
      const overwrites = /ON DUPLICATE KEY UPDATE/i.test(s);
      if (po.has(id) && !overwrites) throw dupEntryError();
      const parsed = reversedKeys(JSON.parse(data)); // the column does not keep the order it was given
      const previous = po.get(id);
      po.set(id, {
        docNo,
        data: dataForm === "string" ? JSON.stringify(parsed) : parsed,
        cancelledAt: overwrites ? previous?.cancelledAt ?? null : null,
        supersededById: overwrites ? previous?.supersededById ?? null : null,
        createdAt,
      });
      return [{ affectedRows: 1 }];
    }
    if (/^SELECT .+ FROM purchase_orders WHERE id = \? FOR UPDATE/.test(s)) {
      const row = po.get(params[0] as string);
      return [row ? [{ ...row }] : []];
    }
    if (s.startsWith("UPDATE purchase_orders SET supersededById = ? WHERE id = ?")) {
      const row = po.get(params[1] as string);
      if (row) row.supersededById = params[0] as string;
      return [{ affectedRows: row ? 1 : 0 }];
    }
    throw new Error(`the fake database was asked something unexpected: ${s}`);
  });
  return {
    po,
    ledger,
    log,
    /** Every statement that changed something. */
    writes: () => log.filter((s) => /^(INSERT|UPDATE|DELETE)/.test(s)),
    /** What the store has done to `purchase_orders` itself (not to the number ledger). */
    poWrites: () => log.filter((s) => /^(INSERT INTO|UPDATE|DELETE FROM) purchase_orders/.test(s)),
  };
}

/** The first run of a callback committed and only its answer was lost, so `withTransaction` runs it again (db.ts). */
function runCallbackTwice() {
  vi.mocked(withTransaction).mockImplementationOnce((async (fn: (c: typeof conn) => Promise<unknown>) => {
    await fn(conn);
    return fn(conn);
  }) as never);
}

const SAVED_DATA = { supplierCompany: "บริษัท ก", items: [{ qty: 1, unitPrice: 100, name: "น็อต" }], vatEnabled: true, docDate: "2026-09-15" };
const stored = (over: Partial<FakePo> = {}): FakePo => ({
  docNo: rec.docNo,
  data: JSON.stringify(reversedKeys({ ...SAVED_DATA })),
  cancelledAt: null,
  supersededById: null,
  createdAt: "2026-09-15T00:00:00.000Z",
  ...over,
});
interface PoSave {
  id: string;
  docNo: string;
  data: unknown;
  createdAt: string;
}
/** A save of the same PO as `rec`, made later (a second press of the button). */
const again = (over: Partial<PoSave> = {}): PoSave => ({ ...rec, data: SAVED_DATA, createdAt: "2026-09-15T00:05:00.000Z", ...over });

describe("samePurchaseOrderContent — equal after a JSON round trip", () => {
  it("ignores the order of an object's keys, at every depth", () => {
    expect(samePurchaseOrderContent({ a: 1, b: { c: 2, d: [{ x: 1, y: 2 }] } }, { b: { d: [{ y: 2, x: 1 }], c: 2 }, a: 1 })).toBe(true);
  });

  it("does NOT ignore the order of an array", () => {
    expect(samePurchaseOrderContent({ items: [1, 2] }, { items: [2, 1] })).toBe(false);
    expect(samePurchaseOrderContent({ items: [{ n: "a" }, { n: "b" }] }, { items: [{ n: "b" }, { n: "a" }] })).toBe(false);
  });

  it("takes what the stored JSON text says: a string is read as JSON, an object as it is", () => {
    expect(samePurchaseOrderContent('{"b":2,"a":1}', { a: 1, b: 2 })).toBe(true);
    expect(samePurchaseOrderContent({ a: 1, b: 2 }, '{"b":2,"a":1}')).toBe(true);
    expect(samePurchaseOrderContent('{"b":2,"a":1}', '{"a":1,"b":2}')).toBe(true);
  });

  it("drops only what JSON drops — a key holding undefined is no key", () => {
    expect(samePurchaseOrderContent({ a: 1, gone: undefined }, { a: 1 })).toBe(true);
    expect(samePurchaseOrderContent({ a: 1, gone: null }, { a: 1 })).toBe(false); // null is a value
    expect(samePurchaseOrderContent({ a: 1, b: "" }, { a: 1 })).toBe(false);
  });

  it("tells a different value, a missing key, an extra key and a different type apart", () => {
    expect(samePurchaseOrderContent({ a: 1 }, { a: 2 })).toBe(false);
    expect(samePurchaseOrderContent({ a: 1, b: 2 }, { a: 1 })).toBe(false);
    expect(samePurchaseOrderContent({ a: 1 }, { a: 1, b: 2 })).toBe(false);
    expect(samePurchaseOrderContent({ a: 1 }, { a: "1" })).toBe(false);
    expect(samePurchaseOrderContent({ a: [] }, { a: {} })).toBe(false);
    expect(samePurchaseOrderContent({ a: 1 }, [1])).toBe(false);
  });

  it("does not crash on what is not an object", () => {
    expect(samePurchaseOrderContent(null, null)).toBe(true);
    expect(samePurchaseOrderContent(undefined, null)).toBe(true);
    expect(samePurchaseOrderContent(5, 5)).toBe(true);
    expect(samePurchaseOrderContent(5, 6)).toBe(false);
    expect(samePurchaseOrderContent({}, null)).toBe(false);
  });
});

describe("createPurchaseOrder — a saved PO is never overwritten", () => {
  it("a new PO goes in with ONE plain INSERT — no ON DUPLICATE KEY UPDATE, so nothing can be rewritten", async () => {
    conn.query
      .mockResolvedValueOnce([{ affectedRows: 1 }]) // INSERT used_docnos
      .mockResolvedValueOnce([{ affectedRows: 1 }]); // INSERT purchase_orders
    await createPurchaseOrder(rec);
    const poInserts = conn.query.mock.calls.filter(([sql]) => String(sql).includes("INSERT INTO purchase_orders"));
    expect(poInserts).toHaveLength(1);
    expect(String(poInserts[0][0])).not.toMatch(/ON DUPLICATE KEY/i);
    expect(poInserts[0][1]).toEqual([rec.id, rec.docNo, JSON.stringify(rec.data), rec.createdAt]);
  });

  it("the same id and the same content is saved already: success, nothing rewritten, createdAt stays the first one — keys in another order, data as a JSON string", async () => {
    const db = fakePoDb({ po: { po1: stored() }, ledger: { [rec.docNo]: "po1" } }, "string");
    await expect(createPurchaseOrder(again())).resolves.toBeUndefined();
    expect(db.poWrites().filter((s) => s.startsWith("UPDATE"))).toEqual([]);
    expect(db.po.get("po1")).toEqual(stored());
    expect(db.po.get("po1")!.createdAt).toBe("2026-09-15T00:00:00.000Z");
  });

  it("... and when the column hands the data back as an object", async () => {
    const db = fakePoDb({ po: { po1: stored({ data: reversedKeys({ ...SAVED_DATA }) }) }, ledger: { [rec.docNo]: "po1" } }, "object");
    await expect(createPurchaseOrder(again())).resolves.toBeUndefined();
    expect(db.poWrites().filter((s) => s.startsWith("UPDATE"))).toEqual([]);
    expect(db.po.get("po1")!.createdAt).toBe("2026-09-15T00:00:00.000Z");
  });

  it("a key holding undefined is no key: the sent data that carries one still equals the stored", async () => {
    fakePoDb({ po: { po1: stored() }, ledger: { [rec.docNo]: "po1" } });
    await expect(createPurchaseOrder(again({ data: { ...SAVED_DATA, picture: undefined } }))).resolves.toBeUndefined();
  });

  it("the same id with OTHER content is refused as 'different' — the stored PO is untouched, and the error names the stored number", async () => {
    const db = fakePoDb({ po: { po1: stored() }, ledger: { [rec.docNo]: "po1" } });
    const changed = again({ data: { ...SAVED_DATA, items: [{ qty: 2, unitPrice: 100, name: "น็อต" }] } });
    const err = await createPurchaseOrder(changed).catch((e) => e);
    expect(err).toBeInstanceOf(PurchaseOrderExistsError);
    expect(err).toMatchObject({ id: "po1", docNo: rec.docNo, reason: "different" });
    expect(db.po.get("po1")).toEqual(stored());
  });

  it("the same id and content under ANOTHER number is 'different' too, and names the number it is stored under", async () => {
    const db = fakePoDb({ po: { po1: stored() }, ledger: { [rec.docNo]: "po1" } });
    const err = await createPurchaseOrder(again({ docNo: "PO150926-99" })).catch((e) => e);
    expect(err).toBeInstanceOf(PurchaseOrderExistsError);
    expect(err).toMatchObject({ id: "po1", docNo: rec.docNo, reason: "different" });
    expect(db.po.get("po1")!.docNo).toBe(rec.docNo);
  });

  it("a CANCELLED PO is refused as 'cancelled' even with the very same content, and stays as it was", async () => {
    const cancelled = stored({ cancelledAt: "2026-09-16T00:00:00.000Z" });
    const db = fakePoDb({ po: { po1: cancelled }, ledger: { [rec.docNo]: "po1" } });
    const err = await createPurchaseOrder(again()).catch((e) => e);
    expect(err).toBeInstanceOf(PurchaseOrderExistsError);
    expect(err).toMatchObject({ id: "po1", docNo: rec.docNo, reason: "cancelled" });
    expect(db.po.get("po1")).toEqual(cancelled);
  });

  it("a SUPERSEDED PO is refused as 'superseded' even with the very same content, and stays as it was", async () => {
    const superseded = stored({ supersededById: "po2" });
    const db = fakePoDb({ po: { po1: superseded }, ledger: { [rec.docNo]: "po1" } });
    const err = await createPurchaseOrder(again()).catch((e) => e);
    expect(err).toBeInstanceOf(PurchaseOrderExistsError);
    expect(err).toMatchObject({ id: "po1", docNo: rec.docNo, reason: "superseded" });
    expect(db.po.get("po1")).toEqual(superseded);
  });

  it("a cancelled PO that was also superseded answers 'cancelled' (the first thing that ended it)", async () => {
    fakePoDb({ po: { po1: stored({ cancelledAt: "2026-09-16T00:00:00.000Z", supersededById: "po2" }) }, ledger: { [rec.docNo]: "po1" } });
    const err = await createPurchaseOrder(again()).catch((e) => e);
    expect(err).toMatchObject({ reason: "cancelled" });
  });

  it("a PO with no number (no ledger) is protected the same way", async () => {
    const db = fakePoDb({ po: { po1: stored({ docNo: "" }) } });
    await expect(createPurchaseOrder(again({ docNo: "" }))).resolves.toBeUndefined();
    const err = await createPurchaseOrder(again({ docNo: "", data: { other: 1 } })).catch((e) => e);
    expect(err).toBeInstanceOf(PurchaseOrderExistsError);
    expect(err).toMatchObject({ docNo: "", reason: "different" });
    expect(db.poWrites().filter((s) => s.startsWith("UPDATE"))).toEqual([]);
  });

  it("a callback that runs AGAIN after a lost COMMIT (withTransaction's replay) saves once and answers success", async () => {
    const db = fakePoDb();
    runCallbackTwice();
    await expect(createPurchaseOrder(rec)).resolves.toBeUndefined();
    expect(db.po.size).toBe(1);
    expect(db.po.get("po1")!.createdAt).toBe(rec.createdAt);
    expect(db.poWrites().filter((s) => s.startsWith("INSERT"))).toHaveLength(2); // the second one is the refused duplicate
    expect(db.poWrites().filter((s) => s.startsWith("UPDATE"))).toEqual([]);
  });

  it("any other database error passes through untouched, and nothing is read afterwards", async () => {
    const boom = Object.assign(new Error("lost connection"), { code: "PROTOCOL_CONNECTION_LOST" });
    conn.query
      .mockResolvedValueOnce([{ affectedRows: 1 }]) // INSERT used_docnos
      .mockRejectedValueOnce(boom); // INSERT purchase_orders
    await expect(createPurchaseOrder(rec)).rejects.toBe(boom);
    expect(conn.query).toHaveBeenCalledTimes(2);
  });

  it("a duplicate whose row is gone by the time it is read is rethrown as the duplicate it was (the save is simply pressed again)", async () => {
    const dup = dupEntryError();
    conn.query
      .mockResolvedValueOnce([{ affectedRows: 1 }]) // INSERT used_docnos
      .mockRejectedValueOnce(dup) // INSERT purchase_orders
      .mockResolvedValueOnce([[]]); // SELECT ... FOR UPDATE finds nothing
    await expect(createPurchaseOrder(rec)).rejects.toBe(dup);
  });

  it("reads the stored row with a LOCK (FOR UPDATE) after the duplicate", async () => {
    fakePoDb({ po: { po1: stored() }, ledger: { [rec.docNo]: "po1" } });
    await createPurchaseOrder(again());
    const select = conn.query.mock.calls.map(([sql]) => String(sql)).find((s) => /FROM purchase_orders WHERE id = \?/.test(s))!;
    expect(select).toMatch(/FOR UPDATE\s*$/);
    for (const col of ["docNo", "data", "cancelledAt", "supersededById"]) expect(select).toContain(col);
  });
});

describe("supersedePurchaseOrder — a replacement is made once, and never over another PO", () => {
  const OLD: FakePo = stored({ docNo: "PO150926-22" });
  const base = () => ({ po: { po1: { ...OLD } }, ledger: { "PO150926-22": "po1" } });
  const NEW_DATA = { supplierCompany: "บริษัท ก แก้ไข", items: [{ qty: 3, unitPrice: 50 }] };
  const replacement = (over: Partial<PoSave> = {}): PoSave => ({ ...newRec, data: NEW_DATA, ...over });

  it("makes the replacement and stamps the old PO (the normal path, unchanged)", async () => {
    const db = fakePoDb(base());
    await supersedePurchaseOrder("po1", replacement());
    expect(db.po.get("po2")).toMatchObject({ docNo: newRec.docNo, createdAt: newRec.createdAt, supersededById: null });
    expect(db.po.get("po1")!.supersededById).toBe("po2");
    expect(db.poWrites().find((s) => s.startsWith("INSERT INTO purchase_orders"))).not.toMatch(/ON DUPLICATE KEY/i);
  });

  it("a replay of the very same replacement is success and changes nothing — through withTransaction's second run of the callback", async () => {
    const db = fakePoDb(base());
    runCallbackTwice();
    await expect(supersedePurchaseOrder("po1", replacement())).resolves.toBeUndefined();
    expect(db.po.get("po1")!.supersededById).toBe("po2");
    expect(db.po.get("po2")!.createdAt).toBe(newRec.createdAt);
    expect(db.poWrites().filter((s) => s.startsWith("INSERT INTO purchase_orders"))).toHaveLength(1); // the second run wrote no row
    expect(db.poWrites().filter((s) => s.startsWith("UPDATE"))).toHaveLength(1); // ... and stamped no second time
  });

  it("a replay made later (the button pressed again after a lost answer) writes nothing at all — the keys may come in another order", async () => {
    const db = fakePoDb(base());
    await supersedePurchaseOrder("po1", replacement());
    const before = db.writes().length;
    const first = db.po.get("po2")!.createdAt;
    await expect(supersedePurchaseOrder("po1", replacement({ createdAt: "2026-09-15T02:00:00.000Z", data: reversedKeys(NEW_DATA) }))).resolves.toBeUndefined();
    expect(db.writes().slice(before)).toEqual([]);
    expect(db.po.get("po2")!.createdAt).toBe(first);
  });

  it("refuses to make a PO the replacement of ITSELF — 'different', and nothing is written", async () => {
    const db = fakePoDb(base());
    const err = await supersedePurchaseOrder("po1", replacement({ id: "po1" })).catch((e) => e);
    expect(err).toBeInstanceOf(PurchaseOrderExistsError);
    expect(err).toMatchObject({ id: "po1", reason: "different" });
    expect(db.writes()).toEqual([]);
    expect(db.po.get("po1")!.supersededById).toBeNull();
    expect(db.po.get("po1")!.data).toEqual(OLD.data);
  });

  it("an old PO superseded by ANOTHER one is refused as before (Finalized: superseded) — nothing is written", async () => {
    const db = fakePoDb({ po: { po1: { ...OLD, supersededById: "po-other" } }, ledger: { "PO150926-22": "po1" } });
    const err = await supersedePurchaseOrder("po1", replacement()).catch((e) => e);
    expect(err).toBeInstanceOf(PurchaseOrderFinalizedError);
    expect(err).toMatchObject({ id: "po1", reason: "superseded" });
    expect(db.writes()).toEqual([]);
  });

  it("an old PO that is cancelled is refused as before, even when it also names this replacement", async () => {
    const db = fakePoDb({ po: { po1: { ...OLD, cancelledAt: "2026-09-16T00:00:00.000Z", supersededById: "po2" } }, ledger: { "PO150926-22": "po1" } });
    const err = await supersedePurchaseOrder("po1", replacement()).catch((e) => e);
    expect(err).toBeInstanceOf(PurchaseOrderFinalizedError);
    expect(err).toMatchObject({ reason: "cancelled" });
    expect(db.writes()).toEqual([]);
  });

  it("the old PO names this replacement but the new row is GONE: 'superseded' as today, nothing is written", async () => {
    const db = fakePoDb({ po: { po1: { ...OLD, supersededById: "po2" } } });
    const err = await supersedePurchaseOrder("po1", replacement()).catch((e) => e);
    expect(err).toBeInstanceOf(PurchaseOrderFinalizedError);
    expect(err).toMatchObject({ id: "po1", reason: "superseded" });
    expect(db.writes()).toEqual([]);
  });

  it("the old PO names this replacement but the new row says something ELSE: 'different' (the stored number is named), nothing is written", async () => {
    const db = fakePoDb({
      po: { po1: { ...OLD, supersededById: "po2" }, po2: stored({ docNo: newRec.docNo, data: JSON.stringify({ supplierCompany: "อีกบริษัท" }) }) },
      ledger: { "PO150926-22": "po1", [newRec.docNo]: "po2" },
    });
    const err = await supersedePurchaseOrder("po1", replacement()).catch((e) => e);
    expect(err).toBeInstanceOf(PurchaseOrderExistsError);
    expect(err).toMatchObject({ id: "po2", docNo: newRec.docNo, reason: "different" });
    expect(db.writes()).toEqual([]);
  });

  it("... or under another number: 'different'", async () => {
    fakePoDb({
      po: { po1: { ...OLD, supersededById: "po2" }, po2: stored({ docNo: "PO150926-77", data: JSON.stringify(NEW_DATA) }) },
    });
    const err = await supersedePurchaseOrder("po1", replacement()).catch((e) => e);
    expect(err).toMatchObject({ id: "po2", docNo: "PO150926-77", reason: "different" });
  });

  it("the old PO names this replacement but the new row has since been cancelled or superseded: refused with that reason", async () => {
    for (const [over, reason] of [
      [{ cancelledAt: "2026-09-17T00:00:00.000Z" }, "cancelled"],
      [{ supersededById: "po3" }, "superseded"],
    ] as const) {
      fakePoDb({ po: { po1: { ...OLD, supersededById: "po2" }, po2: stored({ docNo: newRec.docNo, data: JSON.stringify(NEW_DATA), ...over }) } });
      const err = await supersedePurchaseOrder("po1", replacement()).catch((e) => e);
      expect(err).toBeInstanceOf(PurchaseOrderExistsError);
      expect(err).toMatchObject({ id: "po2", reason });
    }
  });

  it("a new row that exists already under that id with other content is refused ('different'), and the old PO is NOT stamped", async () => {
    const db = fakePoDb({
      po: { po1: { ...OLD }, po2: stored({ docNo: newRec.docNo, data: JSON.stringify({ supplierCompany: "อีกบริษัท" }) }) },
      ledger: { "PO150926-22": "po1", [newRec.docNo]: "po2" },
    });
    const err = await supersedePurchaseOrder("po1", replacement()).catch((e) => e);
    expect(err).toBeInstanceOf(PurchaseOrderExistsError);
    expect(err).toMatchObject({ id: "po2", reason: "different" });
    expect(db.po.get("po1")!.supersededById).toBeNull();
    expect(db.po.get("po2")!.data).toBe(JSON.stringify({ supplierCompany: "อีกบริษัท" }));
  });

  it("a new row that exists already with the same content (saved on its own first) is kept as it is, and the old PO is stamped", async () => {
    const db = fakePoDb({
      po: { po1: { ...OLD }, po2: stored({ docNo: newRec.docNo, data: JSON.stringify(reversedKeys(NEW_DATA)) }) },
      ledger: { "PO150926-22": "po1", [newRec.docNo]: "po2" },
    });
    await supersedePurchaseOrder("po1", replacement());
    expect(db.po.get("po1")!.supersededById).toBe("po2");
    expect(db.po.get("po2")!.createdAt).toBe("2026-09-15T00:00:00.000Z");
  });

  it("still never stamps the old row when the new number is taken by another PO", async () => {
    const db = fakePoDb({ po: { po1: { ...OLD } }, ledger: { "PO150926-22": "po1", [newRec.docNo]: "someone-else" } });
    await expect(supersedePurchaseOrder("po1", replacement())).rejects.toBeInstanceOf(PoDocNoConflictError);
    expect(db.writes().some((s) => s.startsWith("UPDATE purchase_orders"))).toBe(false);
  });

  it("any other database error passes through", async () => {
    const boom = Object.assign(new Error("lost connection"), { code: "PROTOCOL_CONNECTION_LOST" });
    conn.query
      .mockResolvedValueOnce([[{ docNo: "PO150926-22", cancelledAt: null, supersededById: null }]]) // lock old row
      .mockResolvedValueOnce([{ affectedRows: 1 }]) // INSERT used_docnos
      .mockRejectedValueOnce(boom); // INSERT purchase_orders
    await expect(supersedePurchaseOrder("po1", replacement())).rejects.toBe(boom);
  });
});

// The cutoff decides what gets DELETED, and it used to be computed from
// getTimezoneOffset() — correct on Vercel (UTC), off by seven hours on a host
// already set to Bangkok time. Nothing would have reported that: the purge does
// not fail, it just picks a slightly different day. These pin the shape and the
// timezone-independence instead.
describe("purgeExpiredPurchaseOrders — cutoff date", () => {
  const RETENTION = 730;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(query).mockResolvedValue([{ affectedRows: 0 }] as any);
  });

  /** The cutoff string the purge passed to the DELETE. */
  async function cutoffFor(now: string): Promise<string> {
    vi.setSystemTime(new Date(now));
    await purgeExpiredPurchaseOrders(RETENTION);
    const [sql, params] = vi.mocked(query).mock.calls.at(-1) as [string, unknown[]];
    expect(sql).toContain("DELETE FROM purchase_orders WHERE createdAt < ?");
    return String(params[0]);
  }

  afterEach(() => {
    vi.useRealTimers();
  });

  it("is a plain YYYY-MM-DD Bangkok date, retentionDays back", async () => {
    vi.useFakeTimers();
    // 2026-09-19 12:00 UTC = 19:00 Bangkok, same calendar day either way.
    const cutoff = await cutoffFor("2026-09-19T12:00:00Z");
    expect(cutoff).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(cutoff).toBe("2024-09-19"); // 730 days back, no leap day in that span
  });

  it("uses Bangkok's calendar day, not the server's, just after UTC midnight", async () => {
    vi.useFakeTimers();
    // 2026-09-19 00:30 UTC is already 07:30 on the 19th in Bangkok. A UTC-based
    // cutoff would still be on the 18th and purge a day too much.
    expect(await cutoffFor("2026-09-19T00:30:00Z")).toBe("2024-09-19");
  });

  it("follows Bangkok over the date line, not UTC", async () => {
    vi.useFakeTimers();
    // 18:00 UTC is already 01:00 the NEXT day in Bangkok, so the cutoff must
    // advance with it. A UTC-based calculation would still be on the 19th and
    // keep a day it was asked to purge — the mirror of the earlier case, and the
    // pair of them is what proves the offset is applied once and in one
    // direction.
    expect(await cutoffFor("2026-09-19T18:00:00Z")).toBe("2024-09-20");
  });
});
