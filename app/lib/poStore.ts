import { query, withTransaction } from "./db";
import { bangkokDateString, bangkokDateAtHourFromNow } from "./dateFormat";
import type { RowDataPacket, ResultSetHeader } from "mysql2";
import type { PoolConnection } from "mysql2/promise";
import { computeQuoteTotals } from "./quotationTotals";

// Persisted purchase orders. `data` is the opaque client-side PO state (items,
// supplier snapshot, terms — see app/purchase-order/page.tsx), stored as JSON,
// the same "one blob per document" shape `quotations` uses.
//
// UNLIKE quotations, a PO is never edited in place once saved: there is no
// `updatePurchaseOrder`, and this file has no function that rewrites `data`
// for an id that already has a row — a save that finds its id taken either IS
// that very PO (success, nothing written) or is refused
// (`PurchaseOrderExistsError`). The only ways to change what a PO says
// after it exists are `cancelPurchaseOrder` (stops it counting, keeps the
// row) and `supersedePurchaseOrder` (issues a brand-new PO with a brand-new
// number and stamps the old row's `supersededById`) — the rigor an issued
// invoice gets, because a PO is a commitment already sent to a supplier.
export interface PurchaseOrderRecord {
  id: string;
  docNo: string;
  data: unknown;
  supersededById: string | null;
  cancelledAt: string | null;
  createdAt: string;
}

// mysql2 may return JSON columns already parsed (object) or as a string.
function parseJson<T>(value: unknown, fallback: T): T {
  if (value == null) return fallback;
  if (typeof value === "string") {
    try {
      return JSON.parse(value) as T;
    } catch {
      return fallback;
    }
  }
  return value as T;
}

function rowToPurchaseOrder(row: RowDataPacket): PurchaseOrderRecord {
  return {
    id: row.id,
    docNo: row.docNo ?? "",
    data: parseJson(row.data, {}),
    supersededById: row.supersededById ?? null,
    cancelledAt: row.cancelledAt ?? null,
    createdAt: row.createdAt,
  };
}

/** Thrown by createPurchaseOrder when the docNo is owned by a different PO. */
export class PoDocNoConflictError extends Error {
  constructor(public readonly docNo: string) {
    super(`docNo ${docNo} is already reserved by another purchase order`);
    this.name = "PoDocNoConflictError";
  }
}

export class PurchaseOrderNotFoundError extends Error {
  constructor(public readonly id: string) {
    super(`purchase order ${id} not found`);
    this.name = "PurchaseOrderNotFoundError";
  }
}

/** Thrown by cancelPurchaseOrder/supersedePurchaseOrder when the row is
 *  already in a terminal state (cancelled or superseded) — both actions
 *  refuse a repeat, so a PO's history stays a single unambiguous chain. */
export class PurchaseOrderFinalizedError extends Error {
  constructor(public readonly id: string, public readonly reason: "cancelled" | "superseded") {
    super(`purchase order ${id} is already ${reason}`);
    this.name = "PurchaseOrderFinalizedError";
  }
}

/**
 * Thrown when a save finds its id already stored and it is not the very same
 * PO: another content or number (`different`), or one that was cancelled
 * (`cancelled`) or replaced (`superseded`) since. `docNo` is the STORED
 * number ("" when it has none), for the message. A save that is the same PO
 * again is not an error — see `insertPurchaseOrderOnce`.
 */
export class PurchaseOrderExistsError extends Error {
  constructor(
    public readonly id: string,
    public readonly docNo: string,
    public readonly reason: "different" | "cancelled" | "superseded"
  ) {
    super(`ใบสั่งซื้อ ${id} มีอยู่แล้ว (${reason})`);
    this.name = "PurchaseOrderExistsError";
  }
}

/** JSON as the column would give it back: text is parsed (and kept as text if it is not JSON), anything else goes through a JSON round trip. */
function asStoredJson(value: unknown): unknown {
  if (typeof value === "string") {
    try {
      return JSON.parse(value);
    } catch {
      return value;
    }
  }
  const text = JSON.stringify(value);
  return text === undefined ? null : JSON.parse(text);
}

function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, i) => sameJson(item, b[i]));
  }
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length && keys.every((k) => Object.prototype.hasOwnProperty.call(right, k) && sameJson(left[k], right[k]));
}

/**
 * Is `incoming` the same PO content as what the table holds? Deep equality
 * after a JSON round trip of BOTH sides — not string equality, because the JSON
 * column gives its keys back in another order than they were written, and the
 * round trip is also what drops a key holding `undefined`. The order of an
 * object's keys never matters; the order of an array does (a PO's lines).
 */
export function samePurchaseOrderContent(stored: unknown, incoming: unknown): boolean {
  return sameJson(asStoredJson(stored), asStoredJson(incoming));
}

/**
 * Put a PO row in on `conn` — a PLAIN insert, never an overwrite. A save that
 * finds its id taken (the first one reached the server and only its answer was
 * lost, `withTransaction` ran the callback again, or the admin pressed save a
 * second time) reads that row `FOR UPDATE` and decides: cancelled or
 * superseded → `PurchaseOrderExistsError`; the same number and the same
 * content → it is saved already, so nothing is written and `createdAt` stays
 * the first one; anything else → `PurchaseOrderExistsError("different")`.
 * Only a unique key (the id) stops two inserts racing — TiDB takes no gap lock
 * on a row that does not exist — and the read afterwards is a locking one, so
 * it sees what the winner committed rather than this transaction's snapshot.
 */
async function insertPurchaseOrderOnce(
  conn: PoolConnection,
  rec: { id: string; docNo: string; data: unknown; createdAt: string }
): Promise<void> {
  try {
    await conn.query(
      "INSERT INTO purchase_orders (id, docNo, data, createdAt) VALUES (?, ?, ?, ?)",
      [rec.id, rec.docNo, JSON.stringify(rec.data), rec.createdAt]
    );
  } catch (err) {
    if ((err as { code?: string })?.code !== "ER_DUP_ENTRY") throw err;
    const [rows] = await conn.query<RowDataPacket[]>(
      "SELECT docNo, data, cancelledAt, supersededById FROM purchase_orders WHERE id = ? FOR UPDATE",
      [rec.id]
    );
    // Gone again before it could be read (deleted in between): nothing to compare with — the duplicate is reported as it was.
    if (rows.length === 0) throw err;
    judgeStoredPurchaseOrder(rec, rows[0]);
  }
}

/** Throws unless `stored` (a row of purchase_orders) is, still active, exactly the PO `rec` describes. */
function judgeStoredPurchaseOrder(rec: { id: string; docNo: string; data: unknown }, stored: RowDataPacket): void {
  const storedDocNo = String(stored.docNo ?? "");
  if (stored.cancelledAt) throw new PurchaseOrderExistsError(rec.id, storedDocNo, "cancelled");
  if (stored.supersededById) throw new PurchaseOrderExistsError(rec.id, storedDocNo, "superseded");
  if (storedDocNo !== rec.docNo || !samePurchaseOrderContent(stored.data, rec.data)) {
    throw new PurchaseOrderExistsError(rec.id, storedDocNo, "different");
  }
}

/**
 * Create a purchase order AND reserve its docNo atomically, in one
 * transaction — the exact same construction as saveQuotationAtomic
 * (quotationStore.ts), reusing the SAME `used_docnos` ledger table (a PO's
 * numbers therefore can never collide with a quotation's or an invoice's).
 * See that function's own doc comment for why the docNo is claimed via an
 * INSERT (a real, always-enforced PRIMARY KEY constraint) rather than a
 * SELECT ... FOR UPDATE check: TiDB takes no gap lock on a row that doesn't
 * exist yet, so locking before checking is a no-op for a brand-new docNo.
 *
 * The `purchase_orders` insert is a plain one (`insertPurchaseOrderOnce`): it
 * never rewrites a row. Saving the same PO again — `withTransaction`'s own
 * replay after a lost COMMIT, or a second press of save after a lost answer —
 * finds its row and is a success that writes nothing; a changed, cancelled or
 * superseded PO is refused with `PurchaseOrderExistsError`.
 */
export async function createPurchaseOrder(rec: {
  id: string;
  docNo: string;
  data: unknown;
  createdAt: string;
}): Promise<void> {
  await withTransaction(async (conn) => {
    if (rec.docNo) {
      try {
        await conn.query(
          "INSERT INTO used_docnos (docNo, quotationId, createdAt) VALUES (?, ?, ?)",
          [rec.docNo, rec.id, rec.createdAt]
        );
      } catch (err) {
        if ((err as { code?: string })?.code !== "ER_DUP_ENTRY") throw err;
        const [rows] = await conn.query<RowDataPacket[]>(
          "SELECT quotationId FROM used_docnos WHERE docNo = ? FOR UPDATE",
          [rec.docNo]
        );
        if (rows.length === 0 || String(rows[0].quotationId) !== rec.id) {
          throw new PoDocNoConflictError(rec.docNo);
        }
        await conn.query(
          "UPDATE used_docnos SET createdAt = ? WHERE docNo = ?",
          [rec.createdAt, rec.docNo]
        );
      }
    }
    await insertPurchaseOrderOnce(conn, rec);
  });
}

export async function getPurchaseOrder(id: string): Promise<PurchaseOrderRecord | null> {
  const [rows] = await query<RowDataPacket[]>(
    "SELECT * FROM purchase_orders WHERE id = ?",
    [id]
  );
  return rows.length > 0 ? rowToPurchaseOrder(rows[0]) : null;
}

export interface PurchaseOrderSummary {
  id: string;
  docNo: string;
  docDate: string;
  createdAt: string;
  supplier: string;
  total: number;
  cancelledAt: string | null;
  supersededById: string | null;
}

interface PoDataLite {
  items?: Array<{
    qty?: number;
    unitPrice?: number;
    discount?: number;
    discountType?: "amount" | "percent";
  }>;
  discount?: number;
  discountType?: "amount" | "percent";
  vatEnabled?: boolean;
  /** Which arithmetic the document was issued under (quotationTotals.ts). */
  totalsVersion?: number;
  supplierCompany?: string;
  docDate?: string;
}

function summarize(data: PoDataLite): { supplier: string; total: number; docDate: string } {
  return {
    supplier: data.supplierCompany || "-",
    total: computeQuoteTotals(data).grandTotal,
    docDate: data.docDate || "",
  };
}

const LIST_LIMIT = 2000;

/** Saved-PO summaries, newest first, at most LIMIT 2000 — purchase orders are
 *  financial/procurement records,
 *  never auto-purged, so this list only grows. */
export async function listPurchaseOrders(): Promise<PurchaseOrderSummary[]> {
  const [rows] = await query<RowDataPacket[]>(
    `SELECT id, docNo, data, createdAt, cancelledAt, supersededById
       FROM purchase_orders
      ORDER BY createdAt DESC
      LIMIT ${LIST_LIMIT}`
  );
  return rows.map((r) => {
    const { supplier, total, docDate } = summarize(parseJson<PoDataLite>(r.data, {}));
    return {
      id: r.id,
      docNo: r.docNo ?? "",
      docDate,
      createdAt: r.createdAt,
      supplier,
      total,
      cancelledAt: r.cancelledAt ?? null,
      supersededById: r.supersededById ?? null,
    };
  });
}

/**
 * ยกเลิกใบสั่งซื้อ — non-destructive: the row (and its reserved docNo) stay
 * exactly as they were, just marked cancelled. Refuses a repeat cancel on a
 * row that is already cancelled OR already superseded, so a PO's status
 * history stays one unambiguous chain rather than something that can be
 * toggled back and forth.
 */
export async function cancelPurchaseOrder(id: string, cancelledAt: string): Promise<void> {
  await withTransaction(async (conn) => {
    const [rows] = await conn.query<RowDataPacket[]>(
      "SELECT cancelledAt, supersededById FROM purchase_orders WHERE id = ? FOR UPDATE",
      [id]
    );
    if (rows.length === 0) throw new PurchaseOrderNotFoundError(id);
    if (rows[0].cancelledAt) throw new PurchaseOrderFinalizedError(id, "cancelled");
    if (rows[0].supersededById) throw new PurchaseOrderFinalizedError(id, "superseded");
    await conn.query(
      "UPDATE purchase_orders SET cancelledAt = ? WHERE id = ?",
      [cancelledAt, id]
    );
  });
}

/**
 * ลบใบสั่งซื้อออกจากระบบอย่างถาวร (hard-delete). ทำได้ทุกสถานะ (active /
 * cancelled / superseded) เพราะระบบมีการปริ๊นเก็บประวัติแยกต่างหากอยู่แล้ว.
 * Throws PurchaseOrderNotFoundError ถ้าไม่มี row ที่ id นั้น.
 */
export async function deletePurchaseOrder(id: string): Promise<void> {
  const [result] = await query<ResultSetHeader>(
    "DELETE FROM purchase_orders WHERE id = ?",
    [id]
  );
  if (result.affectedRows === 0) throw new PurchaseOrderNotFoundError(id);
}

/**
 * Auto-purge: ลบ PO ทั้งหมดที่ createdAt < cutoffIso ออกจาก DB
 * (mirror ของ purgeExpiredQuotations ใน quotationStore.ts).
 * คืนค่าจำนวน row ที่ถูกลบ.
 * ใช้โดย cron /api/quotations/cleanup เท่านั้น.
 */
export async function purgeExpiredPurchaseOrders(retentionDays: number): Promise<number> {
  // A Bangkok calendar date, through the shared helpers. This used to derive the
  // offset from getTimezoneOffset() and then mix local getters with a UTC read:
  // right on Vercel (UTC), wrong anywhere else, because on a host already set to
  // Bangkok time it applied the seven hours twice. The helpers shift the epoch
  // and read UTC fields, so the host clock does not enter into it. Midday keeps
  // the instant clear of either midnight.
  //
  // `createdAt` is a full ISO timestamp in a VARCHAR column, so comparing it
  // against a 10-character date sorts that entire day AFTER the cutoff: a PO
  // created on the boundary day is kept rather than purged. Deleting a day less
  // than asked is the safe direction here, and is left as it is.
  const cutoff = bangkokDateString(bangkokDateAtHourFromNow(-retentionDays, 12));

  const [result] = await query<ResultSetHeader>(
    "DELETE FROM purchase_orders WHERE createdAt < ?",
    [cutoff]
  );
  return result.affectedRows;
}

/**
 * ออกใบใหม่แทนใบเดิม — a full replacement, not an edit: mints a brand-new PO
 * (its own docNo, claimed the same atomic way createPurchaseOrder does) and,
 * in the SAME transaction, stamps the old row's `supersededById` so the two
 * are linked forever. Refuses when the old row is already cancelled or
 * already superseded, for the same "one unambiguous chain" reason
 * cancelPurchaseOrder does.
 *
 * Safe to run twice (`withTransaction` replays a callback after a lost COMMIT,
 * and the admin may press the button again after a lost answer): an old row
 * that already names THIS replacement means it was made — the new row is then
 * looked at and, when it is there, active and the same, the answer is success
 * with nothing written (no second stamp). A PO is never its own replacement.
 */
export async function supersedePurchaseOrder(
  oldId: string,
  newRec: { id: string; docNo: string; data: unknown; createdAt: string }
): Promise<void> {
  await withTransaction(async (conn) => {
    const [rows] = await conn.query<RowDataPacket[]>(
      "SELECT docNo, cancelledAt, supersededById FROM purchase_orders WHERE id = ? FOR UPDATE",
      [oldId]
    );
    if (rows.length === 0) throw new PurchaseOrderNotFoundError(oldId);
    // It would stamp a PO as replaced by itself — and the plain insert below would only report the id as taken.
    if (newRec.id === oldId) throw new PurchaseOrderExistsError(newRec.id, String(rows[0].docNo ?? ""), "different");
    if (rows[0].cancelledAt) throw new PurchaseOrderFinalizedError(oldId, "cancelled");
    if (rows[0].supersededById) {
      if (String(rows[0].supersededById) !== newRec.id) throw new PurchaseOrderFinalizedError(oldId, "superseded");
      // This very replacement was made already (a replay): all that is left to check is that its row is still the one asked for.
      const [made] = await conn.query<RowDataPacket[]>(
        "SELECT docNo, data, cancelledAt, supersededById FROM purchase_orders WHERE id = ? FOR UPDATE",
        [newRec.id]
      );
      if (made.length === 0) throw new PurchaseOrderFinalizedError(oldId, "superseded");
      judgeStoredPurchaseOrder(newRec, made[0]);
      return;
    }

    if (newRec.docNo) {
      try {
        await conn.query(
          "INSERT INTO used_docnos (docNo, quotationId, createdAt) VALUES (?, ?, ?)",
          [newRec.docNo, newRec.id, newRec.createdAt]
        );
      } catch (err) {
        if ((err as { code?: string })?.code !== "ER_DUP_ENTRY") throw err;
        const [ledgerRows] = await conn.query<RowDataPacket[]>(
          "SELECT quotationId FROM used_docnos WHERE docNo = ? FOR UPDATE",
          [newRec.docNo]
        );
        if (ledgerRows.length === 0 || String(ledgerRows[0].quotationId) !== newRec.id) {
          throw new PoDocNoConflictError(newRec.docNo);
        }
        await conn.query(
          "UPDATE used_docnos SET createdAt = ? WHERE docNo = ?",
          [newRec.createdAt, newRec.docNo]
        );
      }
    }

    await insertPurchaseOrderOnce(conn, newRec);

    await conn.query(
      "UPDATE purchase_orders SET supersededById = ? WHERE id = ?",
      [newRec.id, oldId]
    );
  });
}
