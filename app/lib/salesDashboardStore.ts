import "server-only";
import { query, withTransaction } from "./db";
import { ApiError } from "./apiHelpers";
import type { RowDataPacket, ResultSetHeader } from "mysql2";
import { sanitizePlainText } from "./sanitizeHtml";
import { bangkokDateAtHour, bangkokDateString, bangkokParts, isValidDateString } from "./dateFormat";
import { MAX_MONEY_AMOUNT, toSatang } from "./moneyAmount";
import {
  periodDateRange,
  periodLabel as periodLabelOf,
  sameLastYearDateRange,
  shiftPeriod,
  trendMonthsRange,
  type PeriodType,
} from "./dashboardPeriod";
import { paymentExVatSatang } from "./accounting/receivedRules";

// ── Types ────────────────────────────────────────────────────────────────────
import type { SalesRecord, SaleAccountingDoc, CostItem, CustomerEquipment } from "./types";
import { isCreditNoteSale, saleDeleteRefusal, saleEditRefusal } from "./saleAccountingLock";
import { replaceLineItemsForSale, isTotalAmountProvided } from "./saleLineItemStore";
import type { SaleLineItem } from "./saleLineItemStore";
import { syncEquipmentRowsForSalesRecord } from "./crmStore";
import type { EquipmentRowInput } from "./crmStore";

export type { SaleAccountingDoc };

/**
 * `quotationId` is a SOFT link to the source quotation (no FK — quotations are
 * still purged by the retention cron, and a sale must never disappear with
 * one). It lives on the row but not yet on the shared `SalesRecord` type, so
 * every write path accepts it through this widened input type.
 */
type SalesRecordInput = Partial<SalesRecord> & { quotationId?: string | null };

/**
 * Anything that can run a parameterised statement: the module-level `query()`
 * helper (its own connection, auto-commit) or a `withTransaction` connection.
 * Lets one INSERT builder serve both the standalone and the atomic path.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type SqlExecutor = (sql: string, params?: unknown[]) => Promise<any>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type TxConnection = { query: (sql: string, params?: unknown[]) => Promise<any> };

function executorFor(conn?: TxConnection): SqlExecutor {
  return conn
    ? (sql, params) => conn.query(sql, params)
    : (sql, params) => query(sql, params);
}



export const COST_TYPE_LABELS: Record<string, string> = {
  product_cost: "ต้นทุนสินค้า",
  transport: "ค่ารถ / ค่าเดินทาง",
  shipping: "ค่าขนส่ง",
  service_visit: "ค่าเซอร์วิส / ค่าติดตั้ง",
  repair: "ค่าซ่อม",
  commission: "ค่าคอมมิชชั่น",
  other: "อื่นๆ",
};

/** The six figures of one period — what the overview cards are made from. */
export interface PeriodFigures {
  revenue: number;
  deals: number;
  newCustomers: number;
  quotations: number;
  cost: number;
  profit: number;
}

export interface DashboardOverview {
  currentPeriod: PeriodFigures;
  previousPeriod: PeriodFigures;
  /**
   * The same six figures over the same period one year earlier — for a month
   * and a quarter. Null for a year: its previous period already IS last year.
   */
  sameLastYear: PeriodFigures | null;
  expiringWarranties: number;
  periodLabel: string;
}

export interface RevenueByPeriod {
  period: string; // e.g. "2026-01", "2026-Q1", "2026"
  /** ยอดขาย: the invoices issued in the period, by their issue date (sales_records.totalAmount). */
  revenue: number;
  /**
   * รายรับ: money actually COLLECTED in the period, by the day it was paid —
   * live acc_payments before VAT, with what the customer withheld counted as
   * received, deposits in and refunds out (baht; see `paymentExVatSatang`).
   */
  received: number;
  deals: number;
  cost: number;
  expense: number;
  profit: number;
  margin: number; // percentage 0-100
}

export interface TopItem {
  id: string;
  name: string;
  revenue: number;
  qty: number;
  deals: number;
  percentage: number;
  profit?: number;
  profitMargin?: number;
}

export interface SalespersonStats {
  id: string;
  name: string;
  revenue: number;
  deals: number;
  percentage: number;
  avgDealSize: number;
}

export interface SmartInsight {
  type: "positive" | "warning" | "opportunity" | "info";
  icon: string;
  title: string;
  description: string;
}

// ── CRUD ─────────────────────────────────────────────────────────────────────

function cleanDate(d?: string | Date | null): string | undefined {
  if (!d) return undefined;
  // Defense-in-depth: if a raw Date object ever reaches here (e.g. a future
  // query that forgets DATE_FORMAT on a DATE column), format it by its local
  // Y-M-D instead of falling through to String(d).substring(0,10), which reads
  // as "Wed Aug 26" and fails the regex below — silently discarding the date
  // (the bug this replaced) instead of round-tripping it correctly.
  if (d instanceof Date) {
    if (isNaN(d.getTime())) return undefined;
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }
  const s = String(d).trim().substring(0, 10);
  // A day that does not exist ("2026-02-31") is dropped like a malformed one:
  // the warranty columns are DATE, which would refuse it with a 500.
  return isValidDateString(s) ? s : undefined;
}

/**
 * The ONE definition of "is this an equipment sale?".
 *
 * Anything that is not exactly "service" is an equipment sale — that is what
 * this store has always written to the column, and therefore what the row
 * MEANS. It is exported because the API route has to ask the same question
 * before it decides whether to build machine rows: while the route tested
 * `saleType === "equipment"` and the store defaulted everything else IN, a
 * payload that simply omitted the field was stored as an equipment sale for
 * qty machines with ZERO `customer_equipments` rows — the machines vanished,
 * and the «ข้อมูลไม่ครบ» alert that exists to chase missing serials had
 * nothing to chase because no row was ever created to be incomplete.
 */
export function normalizeSaleType(value: unknown): "service" | "equipment" {
  return value === "service" ? "service" : "equipment";
}


function cleanInput(data: SalesRecordInput) {
  return {
    salespersonId: sanitizePlainText(data.salespersonId || "").substring(0, 255),
    customerId: sanitizePlainText(data.customerId || "").substring(0, 255),
    companyId: sanitizePlainText(data.companyId || "").substring(0, 255),
    productId: sanitizePlainText(data.productId || "").substring(0, 255),
    productName: sanitizePlainText(data.productName || "").substring(0, 255),
    categoryId:
      data.categoryId !== undefined &&
      data.categoryId !== null &&
      !isNaN(Number(data.categoryId)) &&
      Number(data.categoryId) > 0
        ? Math.round(Number(data.categoryId))
        : null,
    qty: Math.max(1, Math.min(1000000, Math.round(Number(data.qty) || 0))),
    unitPrice: Math.max(0, Math.min(999999999.99, Number(data.unitPrice) || 0)),
    totalAmount: Math.max(0, Math.min(9999999999.99, Number(data.totalAmount) || 0)),
    /**
     * Whether that number was SENT or defaulted to 0 by the line above — the
     * one bit `Number(x) || 0` throws away, and the one the "auto-compute the
     * total" fallbacks need. A fully discounted sale is worth ฿0, so `> 0` can
     * no longer mean "the caller said nothing". See `isTotalAmountProvided`.
     */
    totalAmountProvided: isTotalAmountProvided(data.totalAmount),
    costAmount: Math.max(0, Math.min(9999999999.99, Number(data.costAmount) || 0)),
    saleType: normalizeSaleType(data.saleType),
    saleDate: (() => {
      const raw = sanitizePlainText(data.saleDate || "").substring(0, 10);
      // No usable date means today — Bangkok's today, not the server's (UTC on
      // Vercel, which is still yesterday until 07:00 here).
      return isValidDateString(raw) ? raw : bangkokDateString(new Date());
    })(),
    quotationRef: sanitizePlainText(data.quotationRef || "").substring(0, 255),
    quotationId: data.quotationId
      ? sanitizePlainText(String(data.quotationId)).substring(0, 36)
      : null,
    poRef: sanitizePlainText(data.poRef || "").substring(0, 255),
    deliveryRef: sanitizePlainText(data.deliveryRef || "").substring(0, 255),
    invoiceRef: sanitizePlainText(data.invoiceRef || "").substring(0, 255),
    receiptRef: sanitizePlainText(data.receiptRef || "").substring(0, 255),
    warrantyStartDate: cleanDate(data.warrantyStartDate) || null,
    warrantyEndDate: cleanDate(data.warrantyEndDate) || null,
    equipmentId: data.equipmentId
      ? sanitizePlainText(data.equipmentId).substring(0, 36)
      : "",
    note: sanitizePlainText(data.note || "").substring(0, 5000),
  };
}

const LIST_SELECT = `
  SELECT sr.*,
         DATE_FORMAT(sr.saleDate, '%Y-%m-%d') AS saleDate,
         DATE_FORMAT(sr.warrantyStartDate, '%Y-%m-%d') AS warrantyStartDate,
         DATE_FORMAT(sr.warrantyEndDate, '%Y-%m-%d') AS warrantyEndDate,
         sp.name AS salespersonName,
         c.name AS customerName,
         co.name AS companyName,
         p.image AS productImage
  FROM sales_records sr
  -- All JOINs below are on PRIMARY KEY columns (sp.id, c.id, co.id, p.id),
  -- so they automatically use indexes. No additional INDEX needed.
  LEFT JOIN salespeople sp ON sr.salespersonId = sp.id
  LEFT JOIN customers c ON sr.customerId = c.id
  LEFT JOIN companies co ON sr.companyId = co.id
  LEFT JOIN products p ON sr.productId = p.id`;

/**
 * INSERT one `sales_records` row through `exec` — the module-level `query()`
 * for the standalone path, or a transaction connection for the atomic
 * create-with-line-items path. Shared so both write exactly the same columns.
 */
async function insertSalesRecordRow(
  exec: SqlExecutor,
  id: string,
  v: ReturnType<typeof cleanInput>,
  now: string
): Promise<void> {
  // Auto-compute totalAmount only when the caller sent none — a SUBMITTED ฿0 is
  // a real total now that a sale records the price after the discount.
  const totalAmount = v.totalAmountProvided ? v.totalAmount : v.qty * v.unitPrice;
  await exec(
    `INSERT INTO sales_records
       (id, salespersonId, customerId, companyId, productId, productName,
        categoryId, qty, unitPrice, totalAmount, costAmount, saleType, saleDate, quotationRef,
        poRef, deliveryRef, invoiceRef, receiptRef, warrantyStartDate, warrantyEndDate,
        equipmentId, note, createdAt, quotationId)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id, v.salespersonId, v.customerId, v.companyId, v.productId,
      v.productName, v.categoryId, v.qty, v.unitPrice, totalAmount,
      v.costAmount, v.saleType, v.saleDate, v.quotationRef,
      v.poRef, v.deliveryRef, v.invoiceRef, v.receiptRef, v.warrantyStartDate, v.warrantyEndDate,
      v.equipmentId, v.note, now, v.quotationId,
    ]
  );
}

/**
 * Fill in productName/categoryId from the catalog for a row that only carries
 * a productId. Pure read — safe to run before opening a transaction.
 */
async function resolveProductDefaults(
  exec: SqlExecutor,
  v: { productId: string; productName: string; categoryId: number | null }
): Promise<void> {
  if (v.productName || !v.productId) return;
  const [pRows] = (await exec(
    "SELECT title_th, title_en, categoryId FROM products WHERE id = ?",
    [v.productId]
  )) as [RowDataPacket[], unknown];
  if (pRows[0]) {
    v.productName = sanitizePlainText(pRows[0].title_th || pRows[0].title_en || "").substring(0, 255);
    if (v.categoryId === null && typeof pRows[0].categoryId === "number") {
      v.categoryId = pRows[0].categoryId;
    }
  }
}

/**
 * Insert a bare `sales_records` row with NO line items. Since v33 the product /
 * category reports read `sales_record_items`, so a sale written through here is
 * invisible to them — use `createSaleWithLineItems` for anything user-facing.
 */
export async function addSalesRecord(
  data: SalesRecordInput
): Promise<SalesRecord> {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const v = cleanInput(data);

  // Auto-populate product name and category if only productId is provided
  await resolveProductDefaults(executorFor(), v);

  await insertSalesRecordRow(executorFor(), id, v, now);
  return (await getSalesRecord(id))!;
}

/**
 * The accounting document each of these sales was made by (`acc_documents.
 * salesRecordId` — an issued invoice, a recorded external invoice, a credit
 * or debit note), one query for all of them. A sale with no entry in the map was
 * typed in by hand. Several documents may point at one sale: the invoice wins,
 * then a credit or debit note, then whichever came first.
 *
 * `salesRecordId` has no index and does not need one — `acc_documents` is
 * small, and this is one `IN (…)` scan per list or per sale.
 */
export async function accountingDocsOf(saleIds: string[]): Promise<Map<string, SaleAccountingDoc>> {
  const found = new Map<string, SaleAccountingDoc>();
  if (saleIds.length === 0) return found;
  const result = await query<RowDataPacket[]>(
    `SELECT id, docType, docNo, salesRecordId FROM acc_documents
      WHERE salesRecordId IN (${saleIds.map(() => "?").join(", ")})`,
    saleIds
  );
  const rows: RowDataPacket[] = Array.isArray(result?.[0]) ? result[0] : [];
  const rank = (docType: string) => (docType === "INV" ? 0 : docType === "CN" || docType === "DN" ? 1 : 2);
  for (const r of rows) {
    const saleId = String(r.salesRecordId ?? "");
    if (!saleId) continue;
    const doc: SaleAccountingDoc = { id: String(r.id), docType: String(r.docType ?? ""), docNo: r.docNo ? String(r.docNo) : null };
    const kept = found.get(saleId);
    if (!kept || rank(doc.docType) < rank(kept.docType)) found.set(saleId, doc);
  }
  return found;
}

export async function getSalesRecord(id: string): Promise<SalesRecord | null> {
  const [rows] = await query<RowDataPacket[]>(
    `${LIST_SELECT} WHERE sr.id = ?`,
    [id]
  );
  const record = (rows && rows[0] as SalesRecord) || null;
  if (record) {
    // `equipments` carries the ROW ID of each machine, in the same order as the
    // flat `serialNumbers` list the legacy sale form renders. The edit form
    // sends those ids back on save, which is what keeps every box bound to the
    // machine it was loaded from (pass 0 in `runEquipmentSync`) instead of to
    // whatever position it happens to sit in. `serialNumbers` is kept as it
    // was — ViewRecordModal and the form's own inputs read it.
    // `id ASC` breaks the tie when two machines were inserted in the same
    // millisecond: `createdAt` is a VARCHAR ISO string, so without it the two
    // reads that define "position" could disagree with each other.
    const result = await query<RowDataPacket[]>(
      `SELECT id, serialNumber, productId, productName FROM customer_equipments
        WHERE salesRecordId = ? ORDER BY createdAt ASC, id ASC`,
      [id]
    );
    if (result && Array.isArray(result[0])) {
      const machines = result[0].map((eq: any) => ({
        id: String(eq.id || ""),
        serialNumber: String(eq.serialNumber || ""),
        productId: String(eq.productId || ""),
        productName: String(eq.productName || ""),
      }));
      record.equipments = machines;
      record.serialNumbers = machines.map((eq) => eq.serialNumber);
    } else {
      record.equipments = [];
      record.serialNumbers = [];
    }
    // The document that made this sale, if one did (an invoice's sale cannot
    // be changed or deleted from the dashboard — see `updateSalesRecord`).
    record.accountingDoc = (await accountingDocsOf([id])).get(id) ?? null;
  }
  return record;
}

/**
 * Refuses a scalar edit that a bill with SEVERAL line items cannot express.
 *
 * Same shape, and the same reason, as `ProductCostNotAttributableError`: the
 * legacy edit form has ONE จำนวน and ONE ราคา/หน่วย for a bill that holds
 * several different products, and there is no defensible way to split a new
 * quantity or price across them. Accepting the edit and quietly leaving the
 * lines alone is what used to leave the overview cards and the product /
 * category reports quoting two different revenue figures for the same sale —
 * permanently, with nothing to flag the divergence.
 *
 * The message names the fields that were refused AND where the change belongs:
 * a refusal the admin cannot act on is barely better than the wrong number.
 */
export class SaleScalarsNotAttributableError extends Error {
  /** Thai labels of the fields this edit tried to change. */
  readonly fields: string[];
  /** How many line items the bill actually has. */
  readonly lineCount: number;
  constructor(lineCount: number, fields: string[]) {
    super(
      `ใบขายนี้มีสินค้า ${lineCount} รายการ แต่ฟอร์มนี้แก้ได้ครั้งละ 1 สินค้า ` +
        `จึงแก้ ${fields.join(" / ")} จากหน้านี้ไม่ได้ ` +
        `(ยอดขายรวมจะไม่ตรงกับรายการสินค้าในบิล) — ` +
        `กดลูกศร ▸ หน้าแถวในตาราง "รายการขาย" เพื่อดูรายการสินค้าทั้งหมดของบิลนี้ ` +
        `ถ้าต้องแก้จำนวน ราคา หรือตัวสินค้า ให้ลบใบขายนี้แล้วสร้างใหม่จากใบเสนอราคาเดิม ` +
        `ส่วนวันที่ขาย ลูกค้า เซลล์ เลขที่ PO / Invoice / ใบส่งของ / ใบเสร็จ ` +
        `การรับประกัน และหมายเหตุ แก้จากหน้านี้ได้ตามปกติ`
    );
    this.name = "SaleScalarsNotAttributableError";
    this.fields = fields;
    this.lineCount = lineCount;
  }
}

/**
 * The `sales_records` columns that merely RESTATE the sale's line items, with
 * the Thai label of the field that edits each one. Changing one of these on a
 * multi-line bill is exactly what broke
 * `sales_records.totalAmount = SUM(items.totalAmount)`.
 */
const LINE_DERIVED_SCALARS = [
  ["productId", "สินค้าจากระบบ"],
  ["productName", "ชื่อสินค้า"],
  ["categoryId", "หมวดหมู่สินค้า"],
  ["qty", "จำนวน"],
  ["unitPrice", "ราคาต่อหน่วย"],
] as const;

/**
 * The total a write would store for this input — ONE rule, used by the row and
 * by the line item, so the two can never disagree by a rounding step.
 */
function effectiveTotalAmount(v: ReturnType<typeof cleanInput>): number {
  return round2(v.totalAmountProvided ? v.totalAmount : v.qty * v.unitPrice);
}

/**
 * Which line-derived scalars this edit actually CHANGES, in Thai.
 *
 * BOTH sides go through `cleanInput` first, so a cleaned value is never
 * compared against a raw DB one: mysql2 hands DECIMAL back as a string, and
 * comparing `"80000.00"` against `80000` would refuse every save that merely
 * re-posts the record it loaded — which is what both edit forms do on EVERY
 * save, including a pure "fill in the invoice number" one.
 */
function changedLineDerivedScalars(
  before: ReturnType<typeof cleanInput>,
  after: ReturnType<typeof cleanInput>
): string[] {
  const changed: string[] = LINE_DERIVED_SCALARS.filter(
    ([field]) => before[field] !== after[field]
  ).map(([, label]) => label);
  if (effectiveTotalAmount(before) !== effectiveTotalAmount(after)) {
    changed.push("ยอดรวม");
  }
  return changed;
}

const SELECT_LINE_IDS_SQL = `SELECT id FROM sales_record_items WHERE salesRecordId = ?
     ORDER BY sortOrder ASC, createdAt ASC`;

/**
 * What an accounting document owns on the sale it made, with the Thai name of
 * the field that edits each, in the order the refusal lists them. The money is
 * `effectiveTotalAmount`, listed after the unit price.
 */
const ACCOUNTING_OWNED_SCALARS = [
  ["saleType", "ประเภทการขาย"],
  ["salespersonId", "เซลล์"],
  ["customerId", "ลูกค้า"],
  ["companyId", "บริษัท"],
  ["productId", "สินค้าจากระบบ"],
  ["productName", "ชื่อสินค้า"],
  ["categoryId", "หมวดหมู่สินค้า"],
  ["qty", "จำนวน"],
  ["unitPrice", "ราคาต่อหน่วย"],
] as const;
const ACCOUNTING_OWNED_AFTER_TOTAL = [
  ["saleDate", "วันที่ขาย"],
  ["poRef", "เลขที่ PO"],
  ["quotationId", "ใบเสนอราคา"],
] as const;

/**
 * Which of the fields a document owns this edit CHANGES, in Thai. Both sides go
 * through `cleanInput` (as `changedLineDerivedScalars` does), so a DECIMAL that
 * mysql2 returned as `"80000.00"` is not a change against the `80000` the form
 * posts back — a plain re-post of the record must go through.
 */
function changedAccountingOwnedFields(
  before: ReturnType<typeof cleanInput>,
  after: ReturnType<typeof cleanInput>
): string[] {
  const changed: string[] = ACCOUNTING_OWNED_SCALARS.filter(([field]) => before[field] !== after[field]).map(([, label]) => label);
  if (effectiveTotalAmount(before) !== effectiveTotalAmount(after)) changed.push("ยอดรวม");
  for (const [field, label] of ACCOUNTING_OWNED_AFTER_TOTAL) {
    if (before[field] !== after[field]) changed.push(label);
  }
  return changed;
}

/** The sale's line-item ids in display order, on the caller's connection. */
async function readLineItemIds(
  conn: TxConnection,
  salesRecordId: string
): Promise<string[]> {
  const [rows] = (await conn.query(SELECT_LINE_IDS_SQL, [salesRecordId])) as [
    RowDataPacket[],
    unknown,
  ];
  return (Array.isArray(rows) ? rows : []).map((r) => String(r.id));
}

/**
 * A credit note's sale (made by a credit note, or with negative amounts) belongs
 * to the accounting module: the sale form would clamp its reduction to ฿0, and
 * the cost endpoints would write onto a sale whose edit form is refused. Throws
 * the 409 for `updateSalesRecord` and for every cost write; a debit note's and
 * an invoice's sale are let through.
 */
export function refuseCreditNoteSale(record: Parameters<typeof isCreditNoteSale>[0]): void {
  if (isCreditNoteSale(record)) {
    throw new ApiError(409, "รายการนี้มาจากใบลดหนี้ — แก้ไขหรือยกเลิกที่ระบบบัญชี (ใบลดหนี้) แทน");
  }
}

export async function updateSalesRecord(
  id: string,
  data: SalesRecordInput
): Promise<SalesRecord | null> {
  const existing = await getSalesRecord(id);
  if (!existing) return null;
  refuseCreditNoteSale(existing);
  /** The invoice / credit note that made this sale, if one did (read by `getSalesRecord`). */
  const doc = existing.accountingDoc ?? null;
  /** The stored sale, cleaned — the baseline every "did this change?" test uses. */
  const before = cleanInput(existing);
  // A sale a document made keeps the document's invoice and receipt numbers
  // whatever the body says: the accounting module writes them (a payment records
  // the receipt), and a form opened before that payment re-posts a stale one.
  const v = cleanInput({
    ...existing,
    ...data,
    ...(doc ? { invoiceRef: existing.invoiceRef, receiptRef: existing.receiptRef } : {}),
  });
  if (doc) {
    // The document owns the amounts, date, customer, salesperson, product and
    // PO: changing them here moved the dashboard and left the document as it
    // was. A plain read, taken before the transaction and with no lock on
    // acc_documents — the accounting module locks the document first and the
    // sale second, so locking them the other way round could deadlock.
    const owned = changedAccountingOwnedFields(before, v);
    if (owned.length > 0) throw new ApiError(409, saleEditRefusal(doc, owned));
  }
  // The quantity WRITTEN. A sale a document made keeps the one it has: a debit
  // note's sale holds 0 (value added, no units), and `cleanInput` lifts that to
  // 1 — which a save of only a note or a cost used to write to the sale and to
  // its line. The "did it change?" tests above and below still read the cleaned
  // `v.qty`, so an old tab that posts 1 for a stored 0 is no change, and 2 is.
  const storedQty = Number(existing.qty);
  const writeQty = doc && existing.qty != null && Number.isFinite(storedQty) ? storedQty : v.qty;
  // The merge means "provided" is true whenever the STORED sale has a total, so
  // a plain re-save of a discounted sale keeps its ฿0/net figure instead of
  // being healed back up to qty × unitPrice.
  const totalAmount = effectiveTotalAmount(v);
  await withTransaction(async (conn) => {
    // Same lock as every other write that touches this sale's totals, so a
    // concurrent recalc cannot interleave between the row and its line items.
    await conn.query(LOCK_SALE_SQL, [id]);
    // Read the lines INSIDE the attempt, under that lock: what this edit is
    // allowed to do depends on them, and a `withTransaction` retry must
    // re-decide from the current rows rather than replay a decision taken
    // against a pre-race snapshot.
    const lineIds = await readLineItemIds(conn, id);

    if (lineIds.length > 1) {
      // A multi-line bill. The lines are authoritative (see
      // `createSaleWithLineItems`: revenue attribution is never read from the
      // scalar columns again) and the scalars only restate them, so an edit
      // that would restate them WRONGLY is refused outright — nothing is
      // written, and the admin is told where the change belongs.
      const changed = changedLineDerivedScalars(before, v);
      if (changed.length > 0) {
        throw new SaleScalarsNotAttributableError(lineIds.length, changed);
      }
    }

    await conn.query(
      `UPDATE sales_records SET
         salespersonId = ?, customerId = ?, companyId = ?, productId = ?,
         productName = ?, categoryId = ?, qty = ?, unitPrice = ?,
         totalAmount = ?, costAmount = ?, saleType = ?, saleDate = ?, quotationRef = ?,
         poRef = ?, deliveryRef = ?, invoiceRef = ?, receiptRef = ?, warrantyStartDate = ?, warrantyEndDate = ?,
         equipmentId = ?, note = ?, quotationId = ?
       WHERE id = ?`,
      [
        v.salespersonId, v.customerId, v.companyId, v.productId,
        v.productName, v.categoryId, writeQty, v.unitPrice, totalAmount,
        v.costAmount, v.saleType, v.saleDate, v.quotationRef,
        v.poRef, v.deliveryRef, v.invoiceRef, v.receiptRef, v.warrantyStartDate, v.warrantyEndDate,
        v.equipmentId, v.note, v.quotationId, id,
      ]
    );

    if (lineIds.length > 1) {
      // THE REPAIR PATH. The scalars just written are the ones that were
      // already stored (anything else was refused above), so re-deriving them
      // from the lines is a no-op on a healthy sale — and the fix on a sale an
      // OLDER build already drifted, which nothing else in the app re-derives.
      // Every allowed edit of a multi-line bill therefore leaves
      // `totalAmount = SUM(items.totalAmount)` true, whatever it was before.
      await recalcSaleTotalsTx(conn, id);
    } else {
      await syncSingleLineItemToScalars(conn, id, { ...v, qty: writeQty }, totalAmount, lineIds);
    }
  });
  return getSalesRecord(id);
}

/**
 * Carry a SCALAR edit (the legacy single-product form) down to the sale's line
 * item, in the same transaction as the row update.
 *
 * Since v33 "สินค้าขายดี" / "รายได้ตามหมวดหมู่" read `sales_record_items`, so a
 * row-only edit would leave the reports showing the OLD product and amount
 * while the overview cards show the new one — permanently, with nothing to
 * flag the divergence. The invariant that must hold is
 * `SUM(items.totalAmount) = sales_records.totalAmount` for the same sale.
 *
 * `lineIds` is read by the CALLER, which is what decides whether this runs at
 * all: a sale with several lines cannot be described by the scalar columns, so
 * `updateSalesRecord` refuses that edit outright (see
 * `SaleScalarsNotAttributableError`) instead of arriving here and returning.
 * The guard below stays as a precondition check for any future caller.
 *
 * `costAmount` deliberately stays put: product cost is owned by the line item
 * and the cost-item endpoints recompute the sale total from it. The one
 * exception is the line this creates when a sale somehow has none, which uses
 * the v33 backfill's own formula (sale cost minus the bill-level cost items) so
 * `SUM(line costs) + SUM(non-product cost items)` still reproduces the cached
 * `costAmount` exactly.
 */
async function syncSingleLineItemToScalars(
  conn: TxConnection,
  salesRecordId: string,
  v: ReturnType<typeof cleanInput>,
  totalAmount: number,
  lineIds: string[]
): Promise<void> {
  if (lineIds.length > 1) return;

  if (lineIds.length === 1) {
    await conn.query(
      `UPDATE sales_record_items
          SET productId = ?, productName = ?, categoryId = ?, qty = ?,
              unitPrice = ?, totalAmount = ?
        WHERE id = ?`,
      [
        v.productId,
        v.productName,
        v.categoryId,
        v.qty,
        v.unitPrice,
        round2(totalAmount),
        lineIds[0],
      ]
    );
    return;
  }

  const [costRows] = (await conn.query(
    `SELECT COALESCE(SUM(amount), 0) AS other FROM sale_cost_items
      WHERE salesRecordId = ? AND costType <> 'product_cost'`,
    [salesRecordId]
  )) as [RowDataPacket[], unknown];
  const lineCost = Math.max(0, round2(v.costAmount - Number(costRows?.[0]?.other || 0)));

  // id/createdAt are minted inside the caller's transaction body so a retry
  // re-derives them rather than replaying ids from a rolled-back attempt.
  await conn.query(
    `INSERT INTO sales_record_items
       (id, salesRecordId, productId, productName, categoryId, qty,
        unitPrice, totalAmount, costAmount, quotationItemId, sortOrder, createdAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 0, ?)`,
    [
      crypto.randomUUID(),
      salesRecordId,
      v.productId,
      v.productName,
      v.categoryId,
      v.qty,
      v.unitPrice,
      round2(totalAmount),
      lineCost,
      new Date().toISOString(),
    ]
  );
}

export async function deleteSalesRecord(id: string): Promise<boolean> {
  // A sale a document made is deleted by cancelling that document (the
  // accounting module removes its sale itself) — never from here, which would
  // leave an issued invoice with no sale.
  const doc = (await accountingDocsOf([id])).get(id);
  if (doc) throw new ApiError(409, saleDeleteRefusal(doc));
  const [res] = await query<ResultSetHeader>(
    "DELETE FROM sales_records WHERE id = ?",
    [id]
  );
  return res.affectedRows > 0;
}

// ── Atomic write: sale + line items + equipment ──────────────────────────────

/**
 * THE cost definition for `sales_records.costAmount` — every cost typed into
 * the sale, counted exactly once:
 *
 *   SUM(sales_record_items.costAmount)                            product cost, per line
 * + SUM(sale_cost_items.amount WHERE costType <> 'product_cost')  ค่ารถ / ค่าคอม / ฯลฯ
 *
 * Legacy `product_cost` rows in `sale_cost_items` are KEPT as history (never
 * deleted) but excluded here: after the v33 backfill that same money already
 * sits on the sale's line item, so summing both would double-count the product
 * cost and silently restate every profit/margin figure that reads costAmount.
 */
const COST_AMOUNT_SUM_SQL = `
  SELECT COALESCE((SELECT SUM(costAmount) FROM sales_record_items
                   WHERE salesRecordId = ?), 0)
       + COALESCE((SELECT SUM(amount) FROM sale_cost_items
                   WHERE salesRecordId = ? AND costType <> 'product_cost'), 0) AS total`;

const LOCK_SALE_SQL = "SELECT id FROM sales_records WHERE id = ? FOR UPDATE";

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

/** Per-line values, cleaned to the same bounds as the sales_records columns. */
interface LineSummary {
  productId: string;
  productName: string;
  categoryId: number | null;
  qty: number;
  unitPrice: number;
  totalAmount: number;
  costAmount: number;
  sortOrder: number;
}

function cleanLineItem(item: Partial<SaleLineItem>, index: number): LineSummary {
  const qty = Math.max(1, Math.min(1000000, Math.round(Number(item.qty) || 0)));
  const unitPrice = Math.max(0, Math.min(999999999.99, Number(item.unitPrice) || 0));
  const provided = Math.max(0, Math.min(9999999999.99, Number(item.totalAmount) || 0));
  const sortOrder = Number.isFinite(Number(item.sortOrder)) ? Math.round(Number(item.sortOrder)) : index;
  return {
    productId: sanitizePlainText(item.productId || "").substring(0, 255),
    productName: sanitizePlainText(item.productName || "").substring(0, 255),
    categoryId:
      item.categoryId !== undefined &&
      item.categoryId !== null &&
      !isNaN(Number(item.categoryId)) &&
      Number(item.categoryId) > 0
        ? Math.round(Number(item.categoryId))
        : null,
    qty,
    unitPrice,
    // A submitted ฿0 is kept as ฿0 — see `isTotalAmountProvided`. This is the
    // line that decides what the product / category reports count as revenue.
    totalAmount: isTotalAmountProvided(item.totalAmount)
      ? round2(provided)
      : round2(qty * unitPrice),
    costAmount: Math.max(0, Math.min(9999999999.99, Number(item.costAmount) || 0)),
    sortOrder,
  };
}

/**
 * Recompute the sale's cached scalar totals from its line items, inside the
 * caller's transaction, locking the sale row first — the same discipline as
 * `recalcCostAmount`, and for the same reason: two concurrent edits on the
 * SAME sale must serialize, or the later write can persist a pre-race snapshot
 * and leave totalAmount/qty permanently out of sync with the line items.
 *
 * Returns null (and writes NOTHING) when the sale has no line items, so an
 * empty read can never zero out a real sale's revenue.
 *
 * Two callers, both inside the transaction that could otherwise break the
 * invariant: `createSaleWithLineItems` (derive the cached scalars from what was
 * actually persisted) and `updateSalesRecord` on a multi-line bill (re-derive
 * them after an allowed edit, which also repairs a row an older build drifted).
 * There is deliberately NO exported stand-alone version: an exported repair
 * function nobody calls reads as "the invariant heals itself" when it does not.
 */
async function recalcSaleTotalsTx(
  conn: TxConnection,
  salesRecordId: string
): Promise<{ totalAmount: number; qty: number; costAmount: number } | null> {
  await conn.query(LOCK_SALE_SQL, [salesRecordId]);
  const [aggRows] = (await conn.query(
    `SELECT COUNT(*) AS lineCount,
            COALESCE(SUM(totalAmount), 0) AS totalAmount,
            COALESCE(SUM(qty), 0) AS qty
     FROM sales_record_items WHERE salesRecordId = ?`,
    [salesRecordId]
  )) as [RowDataPacket[], unknown];
  const agg = aggRows?.[0];
  if (!agg || Number(agg.lineCount || 0) === 0) return null;

  const [costRows] = (await conn.query(COST_AMOUNT_SUM_SQL, [
    salesRecordId,
    salesRecordId,
  ])) as [RowDataPacket[], unknown];

  const totals = {
    totalAmount: round2(Number(agg.totalAmount || 0)),
    // 0 is a real quantity: a debit note's lines may all be value added, no units.
    // A hand-typed sale's lines are each at least 1, so its sum never gets here.
    qty: Math.max(0, Math.round(Number(agg.qty || 0))),
    costAmount: round2(Number(costRows?.[0]?.total || 0)),
  };
  await conn.query(
    `UPDATE sales_records SET totalAmount = ?, qty = ?, costAmount = ? WHERE id = ?`,
    [totals.totalAmount, totals.qty, totals.costAmount, salesRecordId]
  );
  return totals;
}

export interface CreateSaleWithLineItemsInput {
  sale: SalesRecordInput;
  items: Partial<SaleLineItem>[];
  equipments: EquipmentRowInput[];
}

/**
 * Create a sale, ALL of its line items and ALL of its equipment rows in ONE
 * transaction — all-or-nothing. This replaces the old flow (commit the sale,
 * then loop `addEquipment` afterwards), which could leave a committed sale
 * with only some of its machines and no way to tell the difference from a
 * complete one. There is no partial success left to report.
 *
 * The scalar product columns on `sales_records` are still filled so the
 * overview cards / exports that read them do not go blank:
 *   qty / totalAmount / costAmount = the SUMS over the line items
 *   productId / productName / categoryId / unitPrice = the MAIN line, defined
 *   as the line with the highest totalAmount (ties broken by the lowest
 *   sortOrder, then submission order) — the line that dominates the bill is
 *   the least misleading single label for it. Revenue attribution must never
 *   be read from these columns again; the reports group by line items.
 */
export async function createSaleWithLineItems(
  input: CreateSaleWithLineItemsInput
): Promise<SalesRecord> {
  const prepared = await prepareSaleWithLineItems(input);
  const saleId = await withTransaction((conn) => insertPreparedSaleTx(conn, prepared));
  return (await getSalesRecord(saleId))!;
}

/** A sale ready to write: cleaned, its products resolved from the catalog. */
export type PreparedSale = Awaited<ReturnType<typeof prepareSaleWithLineItems>>;

/**
 * Everything `createSaleWithLineItems` does BEFORE its transaction — the
 * cleaning and the catalog reads — so another module's transaction can write
 * the sale as part of its own (the accounting module issues an invoice and
 * creates its sale all-or-nothing). Pair with `insertPreparedSaleTx`.
 */
export async function prepareSaleWithLineItems(input: CreateSaleWithLineItemsInput) {
  const rawItems = (input.items || []).filter(Boolean);
  if (rawItems.length === 0) {
    throw new Error("ต้องมีรายการสินค้าอย่างน้อย 1 รายการ");
  }
  const equipments = Array.isArray(input.equipments) ? input.equipments : [];
  const exec = executorFor();

  // Catalog lookups are pure reads — resolve them BEFORE opening the
  // transaction so the (retryable) transaction body stays short and writes only.
  const lines = rawItems.map((item, i) => cleanLineItem(item, i));
  for (const line of lines) {
    await resolveProductDefaults(exec, line);
  }

  const totalQty = lines.reduce((s, l) => s + l.qty, 0);
  const totalAmount = round2(lines.reduce((s, l) => s + l.totalAmount, 0));
  const totalCost = round2(lines.reduce((s, l) => s + l.costAmount, 0));

  const main = lines.reduce((best, l) =>
    l.totalAmount > best.totalAmount ||
    (l.totalAmount === best.totalAmount && l.sortOrder < best.sortOrder)
      ? l
      : best
  );

  const v = cleanInput({
    ...input.sale,
    productId: main.productId,
    productName: main.productName,
    categoryId: main.categoryId,
    unitPrice: main.unitPrice,
    qty: totalQty,
    totalAmount,
    costAmount: totalCost,
  });

  // Line items carry the resolved product name/category so the reports never
  // have to fall back to the sale's scalar columns.
  const itemsToPersist: Partial<SaleLineItem>[] = rawItems.map((item, i) => ({
    ...item,
    productId: lines[i].productId,
    productName: lines[i].productName,
    categoryId: lines[i].categoryId,
    qty: lines[i].qty,
    unitPrice: lines[i].unitPrice,
    totalAmount: lines[i].totalAmount,
    costAmount: lines[i].costAmount,
    sortOrder: lines[i].sortOrder,
    quotationItemId: item.quotationItemId ?? null,
  }));

  // Defaults for machines whose own row leaves a field out; per-machine values
  // always win (a bill can mix models, warranties and serials).
  const sharedEquipment: Partial<CustomerEquipment> = {
    customerId: v.customerId,
    productId: main.productId,
    productName: main.productName,
    quotationNumber: v.quotationRef,
    warrantyCertNumber: "",
    warrantyType: "",
    warrantyStartDate: v.warrantyStartDate,
    warrantyEndDate: v.warrantyEndDate,
    status: "Active",
  };

  return { v, itemsToPersist, equipments, sharedEquipment };
}

/**
 * Writes a prepared sale — the record, its line items, its machines — through
 * `conn`, inside the caller's transaction. Returns the new sale's id. Every
 * UUID is minted here, inside the transaction: withTransaction retries the
 * whole body on a lost connection, and ids minted outside would be reused.
 */
export async function insertPreparedSaleTx(conn: TxConnection, prepared: PreparedSale): Promise<string> {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  await insertSalesRecordRow(executorFor(conn), id, prepared.v, now);
  await replaceLineItemsForSale(conn, id, prepared.itemsToPersist);
  // Re-derive the cached totals from what was actually persisted, so the
  // invariant holds against the line-item writer's own rounding.
  await recalcSaleTotalsTx(conn, id);
  if (prepared.equipments.length > 0) {
    await syncEquipmentRowsForSalesRecord(id, prepared.equipments, prepared.sharedEquipment, conn);
  }
  return id;
}

/** What a credit note's or a debit note's sale is written from (`insertCreditSaleTx`, `insertDebitSaleTx`). */
interface NoteSaleInput {
  saleDate: string;
  dealId: string;
  salespersonId: string;
  customerId: string;
  companyId: string;
  saleType: string;
  poRef: string;
  invoiceRef: string;
  note: string;
  lines: { productId: string; productName: string; categoryId: number | null; qty: number; totalAmount: number }[];
}

/** A note's sale line once its quantity and amount are clamped to the note's side of zero. */
type NoteSaleLine = NoteSaleInput["lines"][number] & { sortOrder: number };

/**
 * Writes a note's sale — the record and its lines — through `conn`: the one writer behind a credit note's and a debit
 * note's sale, so both come out the same shape. `lines` are already clamped; `main` is the line that names the sale.
 * Its cost is 0 — never typed here (the commission screen and the dashboard type it later).
 */
async function writeNoteSaleTx(conn: TxConnection, c: Omit<NoteSaleInput, "lines">, lines: NoteSaleLine[], main: NoteSaleLine): Promise<string> {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  // A line with no quantity (a price cut, a value added) has no unit price: its "unit price" is the amount itself.
  const unitPriceOf = (l: { qty: number; totalAmount: number }) => (l.qty !== 0 ? round2(l.totalAmount / l.qty) : l.totalAmount);
  const totalAmount = round2(lines.reduce((s, l) => s + l.totalAmount, 0));
  const qty = lines.reduce((s, l) => s + l.qty, 0);
  await conn.query(
    `INSERT INTO sales_records
       (id, salespersonId, customerId, companyId, productId, productName,
        categoryId, qty, unitPrice, totalAmount, costAmount, saleType, saleDate, quotationRef,
        poRef, deliveryRef, invoiceRef, receiptRef, warrantyStartDate, warrantyEndDate,
        equipmentId, note, createdAt, quotationId, dealId)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id, c.salespersonId, c.customerId, c.companyId, main.productId, main.productName,
      main.categoryId, qty, unitPriceOf(main), totalAmount, 0, c.saleType, c.saleDate, "",
      c.poRef, "", c.invoiceRef, "", null, null,
      "", c.note, now, null, c.dealId,
    ]
  );
  for (const l of lines) {
    await conn.query(
      `INSERT INTO sales_record_items
         (id, salesRecordId, productId, productName, categoryId, qty,
          unitPrice, totalAmount, costAmount, quotationItemId, sortOrder, createdAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [crypto.randomUUID(), id, l.productId, l.productName, l.categoryId, l.qty, unitPriceOf(l), l.totalAmount, 0, null, l.sortOrder, now]
    );
  }
  return id;
}

/**
 * A credit note's reduction of sales (accounting step 8 — the owner's choice:
 * in the credit note's OWN month, the original month kept as it was): a sale
 * whose amounts are NEGATIVE, dated the credit note's day, in the deal of the
 * sale it reduces (`dealId`, so the deal count does not move). Written here by
 * hand, because every other writer keeps amounts at ฿0 or above — and never
 * edited from the dashboard's form (`updateSalesRecord` refuses one).
 * `lines[].totalAmount` are baht, negative.
 *
 * `lines[].qty` is never above 0: minus what was taken back (goods returned), 0
 * for a price cut — so the quantities sold go down only for goods that came back.
 */
export async function insertCreditSaleTx(conn: TxConnection, c: NoteSaleInput): Promise<string> {
  if (c.lines.length === 0) throw new Error("ใบลดหนี้ต้องมีรายการอย่างน้อย 1 รายการ");
  const lines = c.lines.map((l, i) => ({
    ...l,
    qty: Math.min(0, Math.round(l.qty)) || 0,
    totalAmount: round2(Math.min(0, l.totalAmount)),
    sortOrder: i,
  }));
  // The line taking the most off names the sale, as the largest line names a bill.
  const main = lines.reduce((best, l) => (l.totalAmount < best.totalAmount ? l : best));
  return writeNoteSaleTx(conn, c, lines, main);
}

/**
 * A debit note's addition to sales (accounting step 3.2a — the owner, 2026-12-11): the mirror of the credit sale. A
 * sale whose amounts are POSITIVE, dated the debit note's day (its OWN month — the invoice's month stays as it was),
 * in the deal of the invoice's sale (`dealId`, so the deal count does not move — it is the same deal, not a new one).
 * Its cost is 0: the owner types it later, on the commission screen or the dashboard. It is a positive sale, so the
 * dashboard's form may still edit its cost and note like an invoice's.
 * `lines[].totalAmount` are baht, ex VAT.
 *
 * `lines[].qty` is never below 0: the quantity added (goods beyond the quantity agreed), 0 for a service beyond the
 * terms or a price worked out too low — so the quantities sold go up only for goods actually added.
 */
export async function insertDebitSaleTx(conn: TxConnection, c: NoteSaleInput): Promise<string> {
  if (c.lines.length === 0) throw new Error("ใบเพิ่มหนี้ต้องมีรายการอย่างน้อย 1 รายการ");
  const lines = c.lines.map((l, i) => ({
    ...l,
    qty: Math.max(0, Math.round(l.qty)) || 0,
    totalAmount: round2(Math.max(0, l.totalAmount)),
    sortOrder: i,
  }));
  // The line adding the most names the sale, as the largest line names a bill.
  const main = lines.reduce((best, l) => (l.totalAmount > best.totalAmount ? l : best));
  return writeNoteSaleTx(conn, c, lines, main);
}

/** The most sales one list answers with, newest first — past it the list is CUT, and says so (X-Total-Count). */
export const SALES_LIST_LIMIT = 1000;

interface SalesListFilters {
  salespersonId?: string;
  customerId?: string;
  categoryId?: number;
  dateFrom?: string;
  dateTo?: string;
}

/** How many sales match `filters` — what the list would hold without its limit. */
export async function countSalesRecords(filters?: SalesListFilters): Promise<number> {
  const { clause, params } = salesListWhere(filters);
  const [rows] = await query<RowDataPacket[]>(`SELECT COUNT(*) AS n FROM sales_records sr${clause}`, params);
  return Number(rows[0]?.n) || 0;
}

function salesListWhere(filters?: SalesListFilters): { clause: string; params: unknown[] } {
  const where: string[] = [];
  const params: unknown[] = [];
  if (filters?.salespersonId) {
    where.push("sr.salespersonId = ?");
    params.push(filters.salespersonId);
  }
  if (filters?.customerId) {
    where.push("sr.customerId = ?");
    params.push(filters.customerId);
  }
  if (filters?.categoryId !== undefined && filters.categoryId !== null) {
    where.push("sr.categoryId = ?");
    params.push(filters.categoryId);
  }
  const dateFrom = cleanDate(filters?.dateFrom);
  if (dateFrom) {
    where.push("sr.saleDate >= ?");
    params.push(dateFrom);
  }
  const dateTo = cleanDate(filters?.dateTo);
  if (dateTo) {
    where.push("sr.saleDate <= ?");
    params.push(dateTo);
  }
  return { clause: where.length > 0 ? ` WHERE ${where.join(" AND ")}` : "", params };
}

export async function listSalesRecords(filters?: SalesListFilters): Promise<SalesRecord[]> {
  const { clause, params } = salesListWhere(filters);
  const [rows] = await query<RowDataPacket[]>(
    `${LIST_SELECT}${clause} ORDER BY sr.saleDate DESC LIMIT ${SALES_LIST_LIMIT}`,
    params
  );
  const records = rows as SalesRecord[];
  if (records.length === 0) return records;

  // Which products each bill holds. The dashboard's Top 10 สินค้า counts line
  // items, so its table has to find a bill by ANY of its lines — not just the
  // one product the record's own columns name.
  const [lineRows] = await query<RowDataPacket[]>(
    `SELECT salesRecordId, productId, productName FROM sales_record_items
      WHERE salesRecordId IN (${records.map(() => "?").join(", ")})
      ORDER BY sortOrder ASC, createdAt ASC`,
    records.map((r) => r.id)
  );
  const linesBySale = new Map<string, { productId: string; productName: string }[]>();
  for (const line of lineRows) {
    const key = String(line.salesRecordId);
    const list = linesBySale.get(key) ?? [];
    list.push({ productId: String(line.productId ?? ""), productName: String(line.productName ?? "") });
    linesBySale.set(key, list);
  }
  // The invoice / credit note that made each sale — the table shows a link to it
  // in place of a delete button, and a credit note's sale offers no edit.
  const docsBySale = await accountingDocsOf(records.map((r) => String(r.id)));
  return records.map((r) => ({
    ...r,
    lineItems: linesBySale.get(String(r.id)) ?? [],
    accountingDoc: docsBySale.get(String(r.id)) ?? null,
  }));
}

// ── Aggregate Queries ────────────────────────────────────────────────────────

export function getPeriodDateRange(periodType?: string, periodValue?: string) {
  const type: PeriodType = periodType === "year" || periodType === "quarter" ? periodType : "month";
  // Only the DEFAULT (no explicit periodValue) reads "now" — use Bangkok's
  // calendar date/month, not the server's own (UTC on Vercel), or the
  // default view picks the wrong month/quarter/year for up to 7 hours a day.
  // periodDateRange (dashboardPeriod.ts, shared with the page — its sales
  // table keeps to the same days) also turns a malformed part — "Q9", month
  // "13" — into the current one rather than a NaN date in the SQL.
  const now = bangkokParts(new Date());
  const cur = periodDateRange(type, periodValue, now);
  const prev = periodDateRange(type, shiftPeriod(type, periodValue, -1, now), now);
  // The six months of the big cards' trend line, and (month / quarter only) the
  // same period a year earlier — both from dashboardPeriod.ts, like the rest.
  const trend = trendMonthsRange(type, periodValue, now);
  const lastYear = sameLastYearDateRange(type, periodValue, now);
  return {
    curStart: cur.start,
    curEnd: cur.end,
    prevStart: prev.start,
    prevEnd: cur.start,
    trendStart: trend.start,
    trendEnd: trend.end,
    lastYearStart: lastYear ? lastYear.start : null,
    lastYearEnd: lastYear ? lastYear.end : null,
    periodLabel: periodLabelOf(type, periodValue, now),
  };
}

/**
 * The six figures of ONE period `[start, end)`: the sales (revenue, deals, cost
 * of goods), the company's expenses, the customers added and the quotations
 * issued. One helper for the current period, the one before it and — for a
 * month or a quarter — the same one a year earlier, so the three can never be
 * worked out differently. Its four queries are asked together.
 */
async function periodFigures(start: string, end: string): Promise<PeriodFigures> {
  // customers.createdAt and used_docnos.createdAt are UTC ISO strings, while the
  // period bounds are plain Bangkok dates. Compared as they are, "2026-08-01"
  // sorts as 07:00 Thai time on the 1st, so something made between 00:00 and
  // 07:00 there counted in the month before. These two queries therefore get
  // each bound as the UTC instant of Bangkok midnight; the sales and expenses
  // columns are DATEs and keep the plain dates.
  const atMidnight = (day: string) => bangkokDateAtHour(day, 0).toISOString();
  const [from, to] = [atMidnight(start), atMidnight(end)];
  const [[salesRows], [expenseRows], [customerRows], [quotationRows]] = await Promise.all([
    query<RowDataPacket[]>(
      `SELECT COALESCE(SUM(totalAmount), 0) AS revenue, COUNT(DISTINCT CASE WHEN totalAmount >= 0 THEN COALESCE(dealId, id) END) AS deals,
              COALESCE(SUM(costAmount), 0) AS cost
       FROM sales_records WHERE saleDate >= ? AND saleDate < ?`,
      [start, end]
    ),
    query<RowDataPacket[]>(
      `SELECT COALESCE(SUM(amount), 0) AS expenses
       FROM expenses WHERE expenseDate >= ? AND expenseDate < ?`,
      [start, end]
    ),
    // New customers this period
    query<RowDataPacket[]>(
      `SELECT COUNT(*) AS cnt FROM customers WHERE createdAt >= ? AND createdAt < ?`,
      [from, to]
    ),
    // Quotations — used_docnos is a SHARED ledger for both quotations (docNo
    // prefix "QT") and billing documents (prefixes "INV"/"BN"/"RC"), so this
    // must filter to quotations only or it silently counts every issued
    // document type as a "quotation" (permanently deflating Conversion Rate
    // for any business that also issues billing documents).
    query<RowDataPacket[]>(
      `SELECT COUNT(*) AS cnt FROM used_docnos WHERE docNo LIKE 'QT%' AND createdAt >= ? AND createdAt < ?`,
      [from, to]
    ),
  ]);
  const revenue = Number(salesRows[0]?.revenue || 0);
  const cost = Number(salesRows[0]?.cost || 0) + Number(expenseRows[0]?.expenses || 0);
  return {
    revenue,
    deals: Number(salesRows[0]?.deals || 0),
    newCustomers: Number(customerRows[0]?.cnt || 0),
    quotations: Number(quotationRows[0]?.cnt || 0),
    cost,
    profit: revenue - cost,
  };
}

/**
 * DEALS, here and in every figure below: COUNT(DISTINCT COALESCE(dealId, id)).
 * A sale is one deal — except that each delivery of one customer PO is its own
 * sale (its date, machines and costs) carrying the PO as `dealId` (v51,
 * lib/accounting), and they count once: "1 PO = 1 ดีล".
 *
 * A credit note's reduction (step 8) is a sale of NEGATIVE amounts in the deal
 * it lowers, dated in its own month: it takes revenue off there, but it is no
 * purchase — never counted as a deal (`totalAmount >= 0` only), so a return
 * in November is not a November deal.
 *
 * `lastYear` is the same period one year earlier (a month or a quarter; null /
 * left out for a year): its figures come back as `sameLastYear`, worked out by
 * the very same `periodFigures`. The warranty count is asked once whatever.
 */
export async function getDashboardOverview(
  curStart: string,
  curEnd: string,
  prevStart: string,
  prevEnd: string,
  lastYear: { start: string; end: string } | null = null
): Promise<Omit<DashboardOverview, 'periodLabel'>> {
  // Expiring warranties (≤30 days) — Bangkok calendar date, not the server's
  // own (UTC on Vercel), or this window is off by up to a day for 7 hours
  // every day.
  const now = new Date();
  const thirtyDaysLater = bangkokDateString(
    new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000)
  );
  const today = bangkokDateString(now);

  const [currentPeriod, previousPeriod, sameLastYear, [expWarranty]] = await Promise.all([
    periodFigures(curStart, curEnd),
    periodFigures(prevStart, prevEnd),
    lastYear ? periodFigures(lastYear.start, lastYear.end) : Promise.resolve(null),
    query<RowDataPacket[]>(
      `SELECT COUNT(*) AS cnt FROM customer_equipments
       WHERE warrantyEndDate IS NOT NULL AND warrantyEndDate >= ? AND warrantyEndDate <= ?
         AND status = 'Active'`,
      [today, thirtyDaysLater]
    ),
  ]);

  return {
    currentPeriod,
    previousPeriod,
    sameLastYear,
    expiringWarranties: Number(expWarranty[0]?.cnt || 0),
  };
}

type RevenuePeriodGranularity = "month" | "day" | "quarter";

// The SQL period expressions differ only in how the date is formatted; the
// surrounding query (table, WHERE, GROUP BY) is otherwise identical across
// month/day/quarter, so only this piece needs to vary per granularity.
const REVENUE_PERIOD_SQL: Record<RevenuePeriodGranularity, { sales: string; expense: string }> = {
  month: { sales: "DATE_FORMAT(saleDate, '%Y-%m')", expense: "DATE_FORMAT(expenseDate, '%Y-%m')" },
  day: { sales: "DATE_FORMAT(saleDate, '%Y-%m-%d')", expense: "DATE_FORMAT(expenseDate, '%Y-%m-%d')" },
  quarter: {
    sales: "CONCAT(YEAR(saleDate), '-Q', QUARTER(saleDate))",
    expense: "CONCAT(YEAR(expenseDate), '-Q', QUARTER(expenseDate))",
  },
};

function revenuePeriodKey(granularity: RevenuePeriodGranularity, d: Date): string {
  const y = d.getFullYear();
  if (granularity === "month") return `${y}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  if (granularity === "day") {
    return `${y}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }
  return `${y}-Q${Math.floor(d.getMonth() / 3) + 1}`;
}

/** Mutates `d` forward to the start of the next period for `granularity`. */
function advanceRevenuePeriod(granularity: RevenuePeriodGranularity, d: Date): void {
  if (granularity === "month") d.setMonth(d.getMonth() + 1);
  else if (granularity === "day") d.setDate(d.getDate() + 1);
  else d.setMonth(d.getMonth() + 3);
}

/**
 * The bucket a payment paid on `paidDate` falls in — the same key
 * `revenuePeriodKey` makes for that day. `paidDate` is a 'YYYY-MM-DD' string, so
 * the key comes from the text itself (no Date, no timezone): a payment on the
 * last day of a month is that month's whatever the server's clock says. Null for
 * anything that is not such a date.
 */
function paidDatePeriodKey(granularity: RevenuePeriodGranularity, paidDate: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(paidDate);
  if (!m) return null;
  if (granularity === "day") return paidDate;
  if (granularity === "month") return `${m[1]}-${m[2]}`;
  return `${m[1]}-Q${Math.floor((Number(m[2]) - 1) / 3) + 1}`;
}

/** A nullable BIGINT column as a number — NULL stays null (it means "not recorded", which 0 does not). */
const nullableSatang = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

/**
 * Money collected per period, in satang before VAT: every LIVE payment paid in
 * `[dateFromRaw, dateToRaw)` — a part payment on its own day, a deposit on the
 * day it came in, a refund (negative) on the day it went back — valued by
 * `paymentExVatSatang` and put in its period's bucket. Voided payments are left
 * out in the SQL: a mistake that was recorded again is not money.
 */
async function getReceivedSatangByPeriod(
  granularity: RevenuePeriodGranularity,
  dateFromRaw: string,
  dateToRaw: string
): Promise<Map<string, number>> {
  const [rows] = await query<RowDataPacket[]>(
    `SELECT p.paidDate, p.amountSatang, p.vatSatang,
            d.docType, d.totalSatang AS docTotalSatang, d.vatSatang AS docVatSatang, d.vatRate AS docVatRate,
            r.vatSatang AS receiptVatSatang
     FROM acc_payments p
     JOIN acc_documents d ON d.id = p.documentId
     LEFT JOIN acc_documents r ON r.id = p.receiptId
     WHERE p.voidedAt IS NULL AND p.paidDate >= ? AND p.paidDate < ?`,
    [dateFromRaw, dateToRaw]
  );
  const received = new Map<string, number>();
  for (const p of rows) {
    const key = paidDatePeriodKey(granularity, String(p.paidDate ?? ""));
    if (!key) continue;
    const exVat = paymentExVatSatang({
      amountSatang: Number(p.amountSatang) || 0,
      vatSatang: nullableSatang(p.vatSatang),
      receiptVatSatang: nullableSatang(p.receiptVatSatang),
      docType: String(p.docType ?? ""),
      docTotalSatang: Number(p.docTotalSatang) || 0,
      docVatSatang: Number(p.docVatSatang) || 0,
      docVatRate: Number(p.docVatRate) || 0,
    });
    received.set(key, (received.get(key) ?? 0) + exVat);
  }
  return received;
}

function buildRevenuePeriodRow(
  period: string,
  salesRow: RowDataPacket | undefined,
  expenseRow: RowDataPacket | undefined,
  receivedSatang: number
): RevenueByPeriod {
  const revenue = Number(salesRow?.revenue || 0);
  const cost = Number(salesRow?.cost || 0);
  const rawExpense = Number(expenseRow?.expenses || 0);
  const profit = revenue - cost - rawExpense;
  return {
    period,
    revenue,
    // Satang are summed as whole numbers and turned into baht once, here.
    received: receivedSatang / 100,
    deals: Number(salesRow?.deals || 0),
    cost,
    // The dashboard chart's "รายจ่าย" series is meant to read as total
    // company outflow (matching the "ต้นทุนและรายจ่ายรวม" figure on the
    // overview card and the combined total shown on the Expenses page),
    // so it includes sales_records.costAmount here too — profit above is
    // still derived from the raw cost/expense values so nothing is
    // double-counted.
    expense: cost + rawExpense,
    profit,
    margin: revenue > 0 ? Math.round((profit / revenue) * 10000) / 100 : 0,
  };
}

async function getRevenueByPeriod(
  granularity: RevenuePeriodGranularity,
  dateFromRaw: string,
  dateToRaw: string
): Promise<RevenueByPeriod[]> {
  const periodSql = REVENUE_PERIOD_SQL[granularity];
  const params: unknown[] = [dateFromRaw, dateToRaw];
  const [rows] = await query<RowDataPacket[]>(
    `SELECT ${periodSql.sales} AS period,
            COALESCE(SUM(totalAmount), 0) AS revenue,
            COALESCE(SUM(costAmount), 0) AS cost,
            COUNT(DISTINCT CASE WHEN totalAmount >= 0 THEN COALESCE(dealId, id) END) AS deals
     FROM sales_records
     WHERE saleDate >= ? AND saleDate < ?
     GROUP BY period ORDER BY period`,
    params
  );

  const [expRows] = await query<RowDataPacket[]>(
    `SELECT ${periodSql.expense} AS period,
            COALESCE(SUM(amount), 0) AS expenses
     FROM expenses
     WHERE expenseDate >= ? AND expenseDate < ?
     GROUP BY period ORDER BY period`,
    params
  );

  const receivedMap = await getReceivedSatangByPeriod(granularity, dateFromRaw, dateToRaw);

  const map = new Map(rows.map((r) => [r.period, r]));
  const expMap = new Map(expRows.map((r) => [r.period, r]));

  const start = new Date(dateFromRaw + "T00:00:00");
  const end = new Date(dateToRaw + "T00:00:00");
  const result: RevenueByPeriod[] = [];
  const seen = new Set<string>(); // a period can't recur with these fixed steps, but guard anyway
  let d = new Date(start);
  while (d < end) {
    const period = revenuePeriodKey(granularity, d);
    if (!seen.has(period)) {
      seen.add(period);
      result.push(buildRevenuePeriodRow(period, map.get(period), expMap.get(period), receivedMap.get(period) ?? 0));
    }
    advanceRevenuePeriod(granularity, d);
  }
  return result;
}

export async function getRevenueByMonth(dateFromRaw: string, dateToRaw: string): Promise<RevenueByPeriod[]> {
  return getRevenueByPeriod("month", dateFromRaw, dateToRaw);
}

export async function getRevenueByDay(dateFromRaw: string, dateToRaw: string): Promise<RevenueByPeriod[]> {
  return getRevenueByPeriod("day", dateFromRaw, dateToRaw);
}

export async function getRevenueByQuarter(dateFromRaw: string, dateToRaw: string): Promise<RevenueByPeriod[]> {
  return getRevenueByPeriod("quarter", dateFromRaw, dateToRaw);
}

/** Same rounding-to-2-decimals percentage calc used by every leaderboard/breakdown below. */
function percentageOf(value: number, total: number): number {
  return total > 0 ? Math.round((value / total) * 10000) / 100 : 0;
}

/**
 * WHERE clause + params for an optional HALF-OPEN range
 * `[dateFromRaw, dateToExclusiveRaw)` on `dateColumn` — callers pass the exact
 * column reference (aliased or not).
 *
 * THE UPPER BOUND IS EXCLUSIVE, and it has to be: every caller is handed
 * `curEnd` from `getPeriodDateRange`, which is the FIRST DAY OF THE NEXT
 * period, and `getDashboardOverview` already reads it that way
 * (`saleDate < curEnd`). This helper used to emit `<= dateTo`, so a sale dated
 * exactly on that boundary — 2026-10-01 for "เดือน ก.ย. 2026" — was counted in
 * September AND in October by all four breakdowns while the ยอดขายรวม card
 * counted it once, in October only. The breakdown totals then exceeded the
 * card by that sale's amount, with nothing on screen to say why.
 */
function buildSaleDateRangeWhere(
  dateColumn: string,
  dateFromRaw?: string,
  dateToExclusiveRaw?: string
): { clause: string; params: unknown[] } {
  const where: string[] = [];
  const params: unknown[] = [];
  const dateFrom = cleanDate(dateFromRaw);
  const dateToExclusive = cleanDate(dateToExclusiveRaw);
  if (dateFrom) { where.push(`${dateColumn} >= ?`); params.push(dateFrom); }
  if (dateToExclusive) { where.push(`${dateColumn} < ?`); params.push(dateToExclusive); }
  return { clause: where.length > 0 ? `WHERE ${where.join(" AND ")}` : "", params };
}

/**
 * Revenue split by product category, grouped from LINE ITEMS — a bill with
 * three products in two categories now credits each category its own share
 * instead of dumping the whole bill on the sale's single scalar categoryId.
 *
 * Every join is a LEFT JOIN and the bucket fallbacks are unchanged
 * (`id` "unknown" / `name` "ไม่ระบุหมวด"): a line with no category, or one
 * pointing at a deleted category, must still be counted, or the report total
 * stops matching SUM(sales_records.totalAmount) for the same window. The date
 * filter stays on the PARENT sale's saleDate, over the same HALF-OPEN window
 * the ยอดขายรวม card uses — `[dateFrom, dateToExclusive)`.
 *
 * After the v33 backfill each historical sale has exactly one line item
 * carrying its own scalar values, so every historical figure here is
 * byte-for-byte what the old sales_records-level query returned — including
 * `deals`, since COUNT(DISTINCT salesRecordId) over one-line-per-sale data
 * equals the old COUNT(*).
 */
export async function getRevenueByCategory(
  dateFromRaw?: string,
  dateToExclusiveRaw?: string
): Promise<TopItem[]> {
  const { clause, params } = buildSaleDateRangeWhere("sr.saleDate", dateFromRaw, dateToExclusiveRaw);
  const [rows] = await query<RowDataPacket[]>(
    `SELECT sri.categoryId AS id,
            COALESCE(pc.name_th, 'ไม่ระบุหมวด') AS name,
            COALESCE(SUM(sri.totalAmount), 0) AS revenue,
            COALESCE(SUM(sri.qty), 0) AS qty,
            COUNT(DISTINCT CASE WHEN COALESCE(sr.totalAmount, 0) >= 0 THEN COALESCE(sr.dealId, sri.salesRecordId) END) AS deals
     FROM sales_record_items sri
     LEFT JOIN sales_records sr ON sri.salesRecordId = sr.id
     LEFT JOIN product_categories pc ON sri.categoryId = pc.id
     ${clause}
     GROUP BY sri.categoryId, pc.name_th
     ORDER BY revenue DESC`,
    params
  );
  const totalRev = rows.reduce((s, r) => s + Number(r.revenue), 0);
  return rows.map((r) => ({
    id: String(r.id ?? "unknown"),
    name: r.name,
    revenue: Number(r.revenue),
    qty: Number(r.qty),
    deals: Number(r.deals),
    percentage: percentageOf(Number(r.revenue), totalRev),
  }));
}

/**
 * Best sellers, grouped from LINE ITEMS (see getRevenueByCategory for the
 * bucket/date-filter/backfill reasoning — the bucket fallbacks here are the
 * untouched `id` "unspecified" / `name` "ไม่ระบุสินค้า").
 *
 * `deals` is COUNT(DISTINCT COALESCE(dealId, salesRecordId)): one bill is one
 * deal for that product, never one deal per line — and every delivery of one
 * customer PO (`sales_records.dealId`, v51) is still that one deal.
 */
export async function getTopProducts(
  limit = 10,
  dateFromRaw?: string,
  dateToExclusiveRaw?: string
): Promise<TopItem[]> {
  const safeLimit = Math.max(1, Math.min(100, Math.round(Number(limit) || 10)));
  const { clause, params } = buildSaleDateRangeWhere("sr.saleDate", dateFromRaw, dateToExclusiveRaw);
  const [rows] = await query<RowDataPacket[]>(
    `SELECT sri.productId AS id, sri.productName AS name,
            COALESCE(SUM(sri.totalAmount), 0) AS revenue,
            COALESCE(SUM(sri.qty), 0) AS qty,
            COUNT(DISTINCT CASE WHEN COALESCE(sr.totalAmount, 0) >= 0 THEN COALESCE(sr.dealId, sri.salesRecordId) END) AS deals
     FROM sales_record_items sri
     LEFT JOIN sales_records sr ON sri.salesRecordId = sr.id
     ${clause}
     GROUP BY sri.productId, sri.productName
     ORDER BY revenue DESC LIMIT ?`,
    [...params, safeLimit]
  );
  const totalRev = rows.reduce((s, r) => s + Number(r.revenue), 0);
  return rows.map((r) => ({
    id: String(r.id || "unspecified"),
    name: r.name || "ไม่ระบุสินค้า",
    revenue: Number(r.revenue),
    qty: Number(r.qty),
    deals: Number(r.deals),
    percentage: percentageOf(Number(r.revenue), totalRev),
  }));
}

export async function getTopCustomers(
  limit = 10,
  dateFromRaw?: string,
  dateToExclusiveRaw?: string
): Promise<TopItem[]> {
  const safeLimit = Math.max(1, Math.min(100, Math.round(Number(limit) || 10)));
  const { clause, params } = buildSaleDateRangeWhere("sr.saleDate", dateFromRaw, dateToExclusiveRaw);
  const [rows] = await query<RowDataPacket[]>(
    `SELECT sr.companyId AS id,
            COALESCE(co.name, 'ไม่ระบุ') AS name,
            COALESCE(SUM(sr.totalAmount), 0) AS revenue,
            COALESCE(SUM(sr.qty), 0) AS qty,
            COUNT(DISTINCT CASE WHEN sr.totalAmount >= 0 THEN COALESCE(sr.dealId, sr.id) END) AS deals
     FROM sales_records sr
     LEFT JOIN companies co ON sr.companyId = co.id
     ${clause}
     GROUP BY sr.companyId, co.name
     ORDER BY revenue DESC LIMIT ?`,
    [...params, safeLimit]
  );
  const totalRev = rows.reduce((s, r) => s + Number(r.revenue), 0);
  return rows.map((r) => ({
    id: String(r.id || "unspecified"),
    name: r.name || "ไม่ระบุ",
    revenue: Number(r.revenue),
    qty: Number(r.qty),
    deals: Number(r.deals),
    percentage: percentageOf(Number(r.revenue), totalRev),
  }));
}

export async function getSalespersonLeaderboard(
  dateFromRaw?: string,
  dateToExclusiveRaw?: string
): Promise<SalespersonStats[]> {
  const { clause, params } = buildSaleDateRangeWhere("sr.saleDate", dateFromRaw, dateToExclusiveRaw);
  const [rows] = await query<RowDataPacket[]>(
    `SELECT sr.salespersonId AS id,
            COALESCE(sp.name, sr.salespersonId) AS name,
            COALESCE(SUM(sr.totalAmount), 0) AS revenue,
            COALESCE(SUM(sr.costAmount), 0) AS cost,
            COUNT(DISTINCT CASE WHEN sr.totalAmount >= 0 THEN COALESCE(sr.dealId, sr.id) END) AS deals
     FROM sales_records sr
     LEFT JOIN salespeople sp ON sr.salespersonId = sp.id
     ${clause}
     GROUP BY sr.salespersonId, sp.name
     ORDER BY revenue DESC`,
    params
  );
  const totalRev = rows.reduce((s, r) => s + Number(r.revenue), 0);
  return rows.map((r) => ({
    id: String(r.id || "unspecified"),
    name: (r.name && String(r.name).trim()) || "ไม่ระบุเซลล์",
    revenue: Number(r.revenue),
    deals: Number(r.deals),
    percentage: percentageOf(Number(r.revenue), totalRev),
    avgDealSize: Number(r.deals) > 0 ? Math.round(Number(r.revenue) / Number(r.deals)) : 0,
  }));
}

// ── Smart Insights (rule-based) ──────────────────────────────────────────────

export async function getSmartInsights(
  curStart: string,
  curEnd: string,
  prevStart: string,
  prevEnd: string,
  periodLabel: string
): Promise<SmartInsight[]> {
  const insights: SmartInsight[] = [];
  const now = new Date();
  
  const [curRev] = await query<RowDataPacket[]>(
    `SELECT COALESCE(SUM(totalAmount), 0) AS rev FROM sales_records WHERE saleDate >= ? AND saleDate < ?`,
    [curStart, curEnd]
  );
  const [prevRev] = await query<RowDataPacket[]>(
    `SELECT COALESCE(SUM(totalAmount), 0) AS rev FROM sales_records WHERE saleDate >= ? AND saleDate < ?`,
    [prevStart, prevEnd]
  );
  const cur = Number(curRev[0]?.rev || 0);
  const prev = Number(prevRev[0]?.rev || 0);
  if (prev > 0) {
    const pctChange = Math.round(((cur - prev) / prev) * 100);
    if (pctChange > 0) {
      insights.push({
        type: "positive", icon: "📈",
        title: `ยอดขาย${periodLabel}เพิ่มขึ้น ${pctChange}%`,
        description: `เทียบกับช่วงก่อนหน้า (${prev.toLocaleString()} → ${cur.toLocaleString()} บาท)`,
      });
    } else if (pctChange < -10) {
      insights.push({
        type: "warning", icon: "📉",
        title: `ยอดขายเดือนนี้ลดลง ${Math.abs(pctChange)}%`,
        description: `เทียบกับเดือนก่อน — อาจต้องเพิ่มกิจกรรม push sales`,
      });
    }
  } else if (prev === 0 && cur > 0) {
    insights.push({
      type: "positive", icon: "📈",
      title: `ยอดขายเดือนนี้ ${cur.toLocaleString()} บาท`,
      description: "เริ่มต้นมียอดขายในเดือนนี้ (เดือนก่อนหน้าไม่มียอดขาย)",
    });
  }

  // Bangkok calendar date/month, not the server's own (UTC on Vercel) — see
  // getDashboardOverview/getPeriodDateRange for the same reasoning.
  const { year, month } = bangkokParts(now);

  // 2. Customers with no purchase in 6+ months
  const sixMonthsDate = new Date(year, month - 6, 1);
  const sixMonthsAgo = `${sixMonthsDate.getFullYear()}-${String(sixMonthsDate.getMonth() + 1).padStart(2, "0")}-01`;
  const [dormant] = await query<RowDataPacket[]>(
    `SELECT COUNT(DISTINCT companyId) AS cnt FROM sales_records
     WHERE companyId IS NOT NULL AND companyId != '' AND companyId NOT IN (
       SELECT DISTINCT companyId FROM sales_records WHERE saleDate >= ? AND totalAmount >= 0 AND companyId IS NOT NULL AND companyId != ''
     )`,
    [sixMonthsAgo]
  );
  const dormantCount = Number(dormant[0]?.cnt || 0);
  if (dormantCount > 0) {
    insights.push({
      type: "warning", icon: "⏰",
      title: `${dormantCount} ลูกค้าไม่ได้ซื้อมา 6+ เดือน`,
      description: "ควร follow up เพื่อรักษาความสัมพันธ์และเสนอขายเพิ่ม",
    });
  }

  // 3. Top selling category this month
  const [topCat] = await query<RowDataPacket[]>(
    `SELECT COALESCE(pc.name_th, 'ไม่ระบุ') AS name,
            COALESCE(SUM(sr.totalAmount), 0) AS rev
     FROM sales_records sr
     LEFT JOIN product_categories pc ON sr.categoryId = pc.id
     WHERE sr.saleDate >= ? AND sr.saleDate < ?
     GROUP BY sr.categoryId, pc.name_th
     ORDER BY rev DESC LIMIT 1`,
    [curStart, curEnd]
  );
  if (topCat[0]?.name && Number(topCat[0]?.rev) > 0) {
    insights.push({
      type: "info", icon: "🏆",
      title: `หมวด "${topCat[0].name}" ขายดีสุดเดือนนี้`,
      description: `ยอดรวม ${Number(topCat[0].rev).toLocaleString()} บาท`,
    });
  }

  // 4. Repeat customers rate (exclude unlinked empty companies). Counted in
  // DEALS: one customer PO delivered in two parts is one purchase, not a repeat.
  const [repeatData] = await query<RowDataPacket[]>(
    `SELECT
       COUNT(DISTINCT companyId) AS total,
       SUM(CASE WHEN cnt >= 2 THEN 1 ELSE 0 END) AS repeaters
     FROM (
       SELECT companyId, COUNT(DISTINCT CASE WHEN totalAmount >= 0 THEN COALESCE(dealId, id) END) AS cnt FROM sales_records
       WHERE companyId IS NOT NULL AND companyId != ''
       GROUP BY companyId
     ) sub`
  );
  const totalCustomers = Number(repeatData[0]?.total || 0);
  const repeatCustomers = Number(repeatData[0]?.repeaters || 0);
  if (totalCustomers > 0) {
    const repeatRate = Math.round((repeatCustomers / totalCustomers) * 100);
    insights.push({
      type: repeatRate >= 30 ? "positive" : "opportunity",
      icon: repeatRate >= 30 ? "🔄" : "💡",
      title: `Repeat Customer Rate: ${repeatRate}%`,
      description: `${repeatCustomers} จาก ${totalCustomers} บริษัทซื้อซ้ำ ≥ 2 ครั้ง`,
    });
  }

  // 5. Expiring warranties
  const thirtyDaysLater = bangkokDateString(
    new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000)
  );
  const today = bangkokDateString(now);
  const [expiring] = await query<RowDataPacket[]>(
    `SELECT COUNT(*) AS cnt FROM customer_equipments
     WHERE warrantyEndDate IS NOT NULL AND warrantyEndDate >= ? AND warrantyEndDate <= ?
       AND status = 'Active'`,
    [today, thirtyDaysLater]
  );
  if (Number(expiring[0]?.cnt) > 0) {
    insights.push({
      type: "warning", icon: "🔔",
      title: `${expiring[0].cnt} เครื่องประกันจะหมดใน 30 วัน`,
      description: "โอกาสเสนอขาย extended warranty หรือ service contract",
    });
  }

  return insights;
}

// ── Cost Item CRUD ───────────────────────────────────────────────────────────
//
// WHERE THE MONEY LIVES
//
//   ต้นทุนสินค้า (product cost)   → sales_record_items.costAmount
//   ค่ารถ / ค่าคอม / ฯลฯ         → sale_cost_items (costType <> 'product_cost')
//
// `sale_cost_items` rows with costType 'product_cost' are LEGACY history only:
// the v33 backfill already copied their money onto the sale's line item, so
// COST_AMOUNT_SUM_SQL excludes them and nothing below ever creates a new one.
//
// Because that money is stored in one place and only one place, every read and
// every write below goes through the SAME place:
//
//   - `getCostItems` presents the line items' product cost as ONE synthetic
//     `product_cost` entry and HIDES the legacy rows, so the cost calculator
//     always shows the number that is actually counted;
//   - `syncCostItems` treats the submitted sheet as authoritative and writes an
//     ABSOLUTE product cost onto the line;
//   - the single-item endpoints address that same synthetic entry by id.
//
// The one thing none of them do is relative arithmetic (`costAmount + delta`).
// A delta needs a baseline, the baseline has to be read before the write, and
// nothing re-derives the line from the rows afterwards — so any lost, doubled
// or interleaved delta (two admin tabs, or a `withTransaction` retry after a
// commit whose ack was lost) drifts the stored cost permanently. Absolute
// writes plus a re-derived total are idempotent and converge instead.

const VALID_COST_TYPES = new Set([
  "product_cost", "transport", "shipping", "service_visit",
  "repair", "commission", "other",
]);

/**
 * costType values that live UIs send but that are not (and never were) stored
 * types. `SalesRecordEditModal` offers "product" for 📦 ต้นทุนค่าสินค้า and
 * "labor" for 👷 ค่าแรง/ค่าบริการ.
 *
 * Without this map `cleanCostInput` would fall through to its "other" default,
 * which is a BILL-LEVEL type that COST_AMOUNT_SUM_SQL counts — so a legacy
 * sale's ต้นทุนสินค้า would be counted twice: once on the line item and once
 * again as an "other" row. Mapping them to the real types keeps one baht in
 * one bucket.
 */
const COST_TYPE_ALIASES: Record<string, string> = {
  product: "product_cost",
  labor: "service_visit",
};

function normalizeCostType(raw: string | undefined): string {
  const t = COST_TYPE_ALIASES[raw || ""] || raw || "";
  return VALID_COST_TYPES.has(t) ? t : "other";
}

function cleanCostInput(data: Partial<CostItem>) {
  return {
    costType: normalizeCostType(data.costType),
    label: sanitizePlainText(data.label || "").substring(0, 255),
    // Settled to the satang here, so the amount handed back (and summed into
    // the product cost) is the one DECIMAL(12,2) stores.
    amount: toSatang(Math.max(0, Math.min(MAX_MONEY_AMOUNT, Number(data.amount) || 0))),
    note: sanitizePlainText(data.note || "").substring(0, 5000),
  };
}

/**
 * Sum the sale's true total cost (see COST_AMOUNT_SUM_SQL) and write it back.
 * Caller must already hold the sale row's lock.
 */
async function sumAndWriteCostAmount(
  conn: TxConnection,
  salesRecordId: string
): Promise<number> {
  const [rows] = (await conn.query(COST_AMOUNT_SUM_SQL, [
    salesRecordId,
    salesRecordId,
  ])) as [RowDataPacket[], unknown];
  const total = round2(Number(rows[0]?.total || 0));
  await conn.query(
    `UPDATE sales_records SET costAmount = ? WHERE id = ?`,
    [total, salesRecordId]
  );
  return total;
}

// ── The sale's product cost, as ONE addressable bucket ───────────────────────

/**
 * The id `getCostItems` gives the synthetic ต้นทุนสินค้า entry. It is derived
 * from the sale id (never stored), so it is stable across reloads and cannot
 * collide with a `sale_cost_items` UUID.
 */
const PRODUCT_COST_ID_PREFIX = "product-cost:";

function productCostItemId(salesRecordId: string): string {
  return `${PRODUCT_COST_ID_PREFIX}${salesRecordId}`;
}

/** The sale id an id from `productCostItemId` refers to, or null. */
function saleIdOfProductCostItem(id: string): string | null {
  return id.startsWith(PRODUCT_COST_ID_PREFIX)
    ? id.slice(PRODUCT_COST_ID_PREFIX.length) || null
    : null;
}

const SELECT_LINES_SQL = `SELECT id, costAmount FROM sales_record_items
     WHERE salesRecordId = ? ORDER BY sortOrder ASC, createdAt ASC`;

async function readLines(
  conn: TxConnection,
  salesRecordId: string
): Promise<{ id: string; costAmount: number }[]> {
  const [rows] = (await conn.query(SELECT_LINES_SQL, [salesRecordId])) as [
    RowDataPacket[],
    unknown,
  ];
  return (Array.isArray(rows) ? rows : []).map((r) => ({
    id: String(r.id),
    costAmount: Number(r.costAmount || 0),
  }));
}

/** Refuses a bill-level write of ต้นทุนสินค้า; the caller is told where it goes. */
export class ProductCostIsPerLineError extends Error {
  constructor() {
    super(
      "ต้นทุนสินค้าเก็บที่รายการสินค้า ไม่ใช่ค่าใช้จ่ายระดับใบขาย — แก้ที่รายการต้นทุนสินค้าของใบขายนี้"
    );
    this.name = "ProductCostIsPerLineError";
  }
}

/**
 * Thrown when a bill-level ต้นทุนสินค้า cannot be attributed to a line. Loud on
 * purpose: the alternative is guessing a per-line split nobody typed, or
 * dropping the amount on the floor.
 */
export class ProductCostNotAttributableError extends Error {
  constructor() {
    super(
      "ใบขายนี้มีสินค้าหลายรายการ — ต้นทุนสินค้าต้องแก้ที่แต่ละรายการ ไม่ใช่ที่ค่าใช้จ่ายรวมของใบขาย"
    );
    this.name = "ProductCostNotAttributableError";
  }
}

/**
 * Write the sale's product cost — an ABSOLUTE amount, never a delta — onto the
 * line item that owns it, under the caller's lock and on the caller's
 * transaction connection.
 *
 *  - exactly ONE line  → that line carries the whole product cost (the legacy
 *    shape, and the shape every v33-backfilled sale has);
 *  - ZERO lines        → self-heal by inserting one line mirroring the sale's
 *    scalars (a sale written through the legacy `addSalesRecord` path, or one
 *    created before the backfill ran), then write to it. `sale` is needed for
 *    that; pass null to skip healing;
 *  - MORE THAN ONE     → per-line costs are owned by the lines. An UNCHANGED
 *    amount (the round trip of what `getCostItems` reported) is a no-op;
 *    anything else throws, because splitting a single bill-level number across
 *    lines would invent per-line figures and silently ignoring it would throw
 *    the user's money away.
 */
async function writeProductCost(
  conn: TxConnection,
  salesRecordId: string,
  amount: number,
  sale: ReturnType<typeof cleanInput> | null
): Promise<void> {
  const target = Math.max(0, round2(amount));
  let lines = await readLines(conn, salesRecordId);

  if (lines.length > 1) {
    const current = round2(lines.reduce((s, l) => s + l.costAmount, 0));
    if (current !== target) throw new ProductCostNotAttributableError();
    return;
  }

  if (lines.length === 0) {
    if (!sale) {
      if (target === 0) return;
      throw new ProductCostNotAttributableError();
    }
    const totalAmount = sale.totalAmountProvided
      ? sale.totalAmount
      : sale.qty * sale.unitPrice;
    // `lines` is empty here — that is the branch condition — so the sync takes
    // its INSERT path and mints the one line this sale should have had.
    await syncSingleLineItemToScalars(conn, salesRecordId, sale, totalAmount, []);
    lines = await readLines(conn, salesRecordId);
    if (lines.length !== 1) throw new ProductCostNotAttributableError();
  }

  await conn.query(
    `UPDATE sales_record_items SET costAmount = ? WHERE id = ?`,
    [target, lines[0].id]
  );
}

/**
 * Lock the sale, set its product cost to an absolute amount, re-derive
 * costAmount from the persisted rows. Idempotent — running it twice with the
 * same amount leaves the same numbers — so `withTransaction`'s retry (which
 * can re-run a body whose commit was already durable but whose ack was lost)
 * is safe, and two concurrent edits converge on whichever ran last instead of
 * stacking their deltas.
 */
async function setProductCost(
  salesRecordId: string,
  amount: number
): Promise<number> {
  const record = await getSalesRecord(salesRecordId);
  const sale = record ? cleanInput(record) : null;
  return withTransaction(async (conn) => {
    await conn.query(LOCK_SALE_SQL, [salesRecordId]);
    await writeProductCost(conn, salesRecordId, amount, sale);
    return sumAndWriteCostAmount(conn, salesRecordId);
  });
}

/**
 * Recalculate the cached costAmount on sales_records: the per-line product
 * cost on `sales_record_items` plus every bill-level cost item that is not a
 * legacy `product_cost` row (see COST_AMOUNT_SUM_SQL for why that type is
 * excluded rather than deleted).
 *
 * Locks the sale's row (SELECT ... FOR UPDATE) before summing+writing, inside
 * one transaction — without this, two concurrent cost-item edits on the SAME
 * sale (e.g. two admin tabs) could each read the sum BEFORE the other's item
 * was inserted, then write back in reverse-completion order, leaving
 * costAmount permanently out of sync with the true sum (and every
 * profit/margin figure that reads costAmount along with it). The lock forces
 * concurrent recalcs to serialize, so whichever finishes last always re-reads
 * the CURRENT total rather than a stale pre-race snapshot.
 */
export async function recalcCostAmount(salesRecordId: string): Promise<number> {
  return withTransaction(async (conn) => {
    await conn.query(LOCK_SALE_SQL, [salesRecordId]);
    return sumAndWriteCostAmount(conn, salesRecordId);
  });
}

/**
 * The sale's cost sheet, as the cost calculator should show it: every
 * bill-level cost item, plus ONE synthetic ต้นทุนสินค้า entry carrying the
 * product cost that `COST_AMOUNT_SUM_SQL` actually counts —
 * `SUM(sales_record_items.costAmount)`.
 *
 * Legacy `product_cost` rows are deliberately NOT returned. They still exist
 * (cost history is never auto-deleted) but they are excluded from the total,
 * and a form that reloaded one would re-submit a number nobody is counting —
 * silently reverting the last correction on the very next save. What is shown
 * here is exactly what is counted, so GET → save → GET is a fixed point.
 */
export async function getCostItems(salesRecordId: string): Promise<CostItem[]> {
  const [rows] = await query<RowDataPacket[]>(
    `SELECT * FROM sale_cost_items
      WHERE salesRecordId = ? AND costType <> 'product_cost'
      ORDER BY createdAt ASC`,
    [salesRecordId]
  );
  const [lineRows] = await query<RowDataPacket[]>(
    `SELECT COALESCE(SUM(costAmount), 0) AS productCost, MIN(createdAt) AS createdAt
       FROM sales_record_items WHERE salesRecordId = ?`,
    [salesRecordId]
  );
  const productCost = round2(Number(lineRows?.[0]?.productCost || 0));
  const items = (rows as CostItem[]) || [];
  if (productCost <= 0) return items;
  return [
    {
      id: productCostItemId(salesRecordId),
      salesRecordId,
      costType: "product_cost",
      label: COST_TYPE_LABELS.product_cost,
      amount: productCost,
      note: "",
      createdAt: String(lineRows?.[0]?.createdAt || ""),
    },
    ...items,
  ];
}

/**
 * Add one BILL-LEVEL cost item (ค่ารถ / ค่าคอม / ฯลฯ).
 *
 * ต้นทุนสินค้า is refused rather than stored: it belongs to a line item, a
 * sale has exactly one product-cost bucket already (the synthetic entry
 * `getCostItems` returns), and "add 12,000 to it" is not an operation that can
 * be retried safely — a `withTransaction` retry after a lost commit ack would
 * add it twice. Callers set it with PUT on that entry's id, or through
 * `syncCostItems`.
 */
export async function addCostItem(
  salesRecordId: string,
  data: Partial<CostItem>
): Promise<CostItem> {
  const v = cleanCostInput(data);
  if (v.costType === "product_cost") {
    throw new ProductCostIsPerLineError();
  }
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  await query(
    `INSERT INTO sale_cost_items (id, salesRecordId, costType, label, amount, note, createdAt)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [id, salesRecordId, v.costType, v.label, v.amount, v.note, now]
  );
  await recalcCostAmount(salesRecordId);
  const [rows] = await query<RowDataPacket[]>(
    `SELECT * FROM sale_cost_items WHERE id = ?`,
    [id]
  );
  return rows[0] as CostItem;
}

/**
 * Update ONE cost item.
 *
 * The synthetic ต้นทุนสินค้า entry is a real target: PUT on its id writes the
 * new amount straight onto the sale's line item. An absolute SET, so the
 * result of two concurrent edits is one of the two amounts — never their sum.
 *
 * `salesRecordId` is the sale the request is addressed to, and the item must
 * be ONE OF ITS OWN: an item of another sale answers null (404), exactly like
 * one that does not exist. The route used to check only that the sale in the
 * URL existed, so /sales/A/costs/<an item of B> edited B's cost sheet and
 * recalculated B's margin through a URL that named A.
 */
export async function updateCostItem(
  salesRecordId: string,
  id: string,
  data: Partial<CostItem>
): Promise<CostItem | null> {
  const productCostSaleId = saleIdOfProductCostItem(id);
  if (productCostSaleId) {
    if (productCostSaleId !== salesRecordId) return null;
    if (data.costType !== undefined && normalizeCostType(data.costType) !== "product_cost") {
      throw new ProductCostIsPerLineError();
    }
    const amount = Math.max(0, Math.min(9999999999.99, Number(data.amount) || 0));
    await setProductCost(productCostSaleId, amount);
    const items = await getCostItems(productCostSaleId);
    return items.find((i) => i.id === id) || null;
  }

  const [existing] = await query<RowDataPacket[]>(
    `SELECT * FROM sale_cost_items WHERE id = ? AND salesRecordId = ?`,
    [id, salesRecordId]
  );
  if (!existing[0]) return null;
  const v = cleanCostInput({ ...existing[0], ...data });
  // A bill-level row cannot be turned INTO product cost: that money would have
  // to move onto a line item, and this endpoint has no line to move it to.
  if (v.costType === "product_cost" && existing[0].costType !== "product_cost") {
    throw new ProductCostIsPerLineError();
  }
  await query(
    `UPDATE sale_cost_items SET costType = ?, label = ?, amount = ?, note = ? WHERE id = ? AND salesRecordId = ?`,
    [v.costType, v.label, v.amount, v.note, id, salesRecordId]
  );
  await recalcCostAmount(existing[0].salesRecordId);
  const [rows] = await query<RowDataPacket[]>(
    `SELECT * FROM sale_cost_items WHERE id = ?`,
    [id]
  );
  return rows[0] as CostItem;
}

/**
 * Delete ONE cost item.
 *
 * Deleting the synthetic ต้นทุนสินค้า entry clears the sale's per-line product
 * cost to 0 — the only way to say "this sale has no product cost", and the
 * reason the amount is not a one-way ratchet.
 *
 * Deleting a LEGACY `product_cost` row moves the total by nothing, because
 * COST_AMOUNT_SUM_SQL never counted it: its money sits on the line item and
 * stays there. Taking that amount off the line instead would destroy live
 * product cost the row does not own.
 *
 * Only an item of `salesRecordId` itself is deleted (see updateCostItem): one
 * of another sale answers false (404) and stays where it is.
 */
export async function deleteCostItem(salesRecordId: string, id: string): Promise<boolean> {
  const productCostSaleId = saleIdOfProductCostItem(id);
  if (productCostSaleId) {
    if (productCostSaleId !== salesRecordId) return false;
    await setProductCost(productCostSaleId, 0);
    return true;
  }

  const [existing] = await query<RowDataPacket[]>(
    `SELECT salesRecordId, costType, amount FROM sale_cost_items WHERE id = ? AND salesRecordId = ?`,
    [id, salesRecordId]
  );
  const [res] = await query<ResultSetHeader>(
    `DELETE FROM sale_cost_items WHERE id = ? AND salesRecordId = ?`,
    [id, salesRecordId]
  );
  if (res.affectedRows > 0 && existing[0]) {
    await recalcCostAmount(existing[0].salesRecordId);
  }
  return res.affectedRows > 0;
}

/**
 * Replace a sale's cost sheet — the whole thing, exactly as submitted.
 *
 * The bill-level rows (ค่ารถ / ค่าคอม / ฯลฯ) are deleted and re-inserted from
 * the payload. The submitted ต้นทุนสินค้า rows are SUMMED and that total is
 * written onto the sale's line item, which is where COST_AMOUNT_SUM_SQL reads
 * product cost from. Nothing the user typed is discarded and nothing is
 * counted twice: the amount lands in exactly one place.
 *
 * The payload is AUTHORITATIVE, including its silences — a sheet with no
 * ต้นทุนสินค้า row sets the product cost to 0. That is safe because
 * `getCostItems` reports the stored product cost as a row of that sheet, so a
 * form that loaded the sale sends it back; a sheet without one is a sheet the
 * user emptied on purpose. It is also what makes the amount correctable
 * downwards and clearable at all — a "only ever raise it" rule would pin every
 * sale to its first-ever number.
 *
 * Legacy `product_cost` rows in `sale_cost_items` are left where they are (cost
 * history is never deleted automatically) and are neither summed nor returned
 * by `getCostItems`, so they cannot revert a correction.
 */
export async function syncCostItems(
  salesRecordId: string,
  items: Partial<CostItem>[]
): Promise<CostItem[]> {
  const existing = await getSalesRecord(salesRecordId);
  if (!existing) return [];
  const sale = cleanInput(existing);

  return await withTransaction(async (conn) => {
    // Lock first (same reasoning as recalcCostAmount) so a concurrent edit on
    // this sale cannot interleave its delete/insert with ours.
    await conn.query(LOCK_SALE_SQL, [salesRecordId]);

    await conn.query(
      `DELETE FROM sale_cost_items WHERE salesRecordId = ? AND costType <> 'product_cost'`,
      [salesRecordId]
    );

    const insertedItems: CostItem[] = [];
    let submittedProductCost = 0;
    for (const item of items) {
      // An emptied row is dropped — and so is one that is ฿0.00 once rounded
      // (0.004 was "more than 0" and became a zero-baht cost row).
      if (!(toSatang(Number(item.amount)) > 0)) continue;
      const v = cleanCostInput(item);
      if (v.costType === "product_cost") {
        // Bridged onto the line item below instead of being stored here — one
        // sale has one product cost, so the submitted rows are summed.
        submittedProductCost = round2(submittedProductCost + v.amount);
        continue;
      }
      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      await conn.query(
        `INSERT INTO sale_cost_items (id, salesRecordId, costType, label, amount, note, createdAt)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [id, salesRecordId, v.costType, v.label, v.amount, v.note, now]
      );
      insertedItems.push({ id, salesRecordId, ...v, createdAt: now } as CostItem);
    }

    // Carry the submitted ต้นทุนสินค้า onto the sale's line item — same
    // transaction, still under the FOR UPDATE lock taken above. Throws rather
    // than guesses if the sale is a multi-line bill whose per-line costs this
    // single number would have to be split across.
    await writeProductCost(conn, salesRecordId, submittedProductCost, sale);

    // Re-derive costAmount from the persisted rows (line items + bill-level
    // costs) rather than from the loop's running total, so the sale's product
    // cost is never dropped by a cost-item edit.
    await sumAndWriteCostAmount(conn, salesRecordId);

    return insertedItems;
  });
}

// ── One delivery's costs edited at once (the commission screen, §8h) ─────────

export interface SaleCostRowEdit {
  costType: string;
  label: string;
  note: string;
  /** Baht. */
  amount: number;
}

export interface SaleCostEdit {
  /** Product lines' cost — ABSOLUTE, baht. */
  lines: { id: string; costAmount: number }[];
  add: SaleCostRowEdit[];
  update: (SaleCostRowEdit & { id: string })[];
  remove: string[];
}

type CostRowFigures = { costType: string; label: string; note: string; amount: number };

export interface SaleCostEditResult {
  /** The lines whose cost changed. */
  lines: { id: string; productName: string; before: number; after: number }[];
  added: { costType: string; label: string; amount: number }[];
  /** The rows that changed (one sent back as it was is not listed). */
  updated: { id: string; before: CostRowFigures; after: CostRowFigures }[];
  removed: { id: string; costType: string; label: string; amount: number }[];
  costAmountBefore: number;
  costAmountAfter: number;
}

const COST_ROW_GONE = "รายการต้นทุนนี้ถูกแก้หรือลบจากที่อื่นแล้ว — กรุณาโหลดใหม่แล้วแก้อีกครั้ง";

/** A DECIMAL(12,2) as whole satang — compared and summed without float dust. */
const satangOf = (v: unknown) => Math.round((Number(v) || 0) * 100);

/** The sale's lines and bill-level rows — LOCKING reads (see applySaleCostEditTx). */
async function lockedCostsTx(conn: TxConnection, salesRecordId: string): Promise<{ lines: RowDataPacket[]; rows: RowDataPacket[] }> {
  const [lines] = (await conn.query(
    "SELECT id, productName, costAmount FROM sales_record_items WHERE salesRecordId = ? ORDER BY sortOrder ASC, createdAt ASC FOR UPDATE",
    [salesRecordId]
  )) as [RowDataPacket[], unknown];
  const [rows] = (await conn.query("SELECT id, costType, label, note, amount FROM sale_cost_items WHERE salesRecordId = ? FOR UPDATE", [
    salesRecordId,
  ])) as [RowDataPacket[], unknown];
  return { lines: Array.isArray(lines) ? lines : [], rows: Array.isArray(rows) ? rows : [] };
}

/** COST_AMOUNT_SUM_SQL's definition, over rows read under lock: lines + every bill-level row but legacy product_cost. */
const lockedTotalSatang = ({ lines, rows }: { lines: RowDataPacket[]; rows: RowDataPacket[] }) =>
  lines.reduce((s, l) => s + satangOf(l.costAmount), 0) + rows.reduce((s, r) => s + (String(r.costType) === "product_cost" ? 0 : satangOf(r.amount)), 0);

/**
 * One delivery's costs edited at once — the commission screen's editor (§8h):
 * each named product line's cost set to an ABSOLUTE amount (written only when
 * it changes), the bill-level rows added / changed / removed, then costAmount
 * re-derived from the rows as they are after it. The caller holds the sale's
 * lock (SELECT … FOR UPDATE) on `conn`, its transaction.
 *
 * Every read is a LOCKING read: in a TiDB transaction a plain SELECT reads the
 * snapshot the transaction began with, which would miss a cost another tab
 * saved while this waited for the lock — and the sum written back would drop it.
 *
 * Only this sale's own lines and rows; a legacy `product_cost` row is never
 * touched (history, not counted); ต้นทุนสินค้า never becomes a bill-level row.
 * An id that is not one of them (another sale's, or gone since) refuses the
 * whole edit before anything is written. Text is cleaned as every other cost
 * write cleans it (cleanCostInput).
 */
export async function applySaleCostEditTx(conn: TxConnection, salesRecordId: string, edit: SaleCostEdit): Promise<SaleCostEditResult> {
  for (const row of [...edit.add, ...edit.update]) {
    if (normalizeCostType(row.costType) === "product_cost") throw new ProductCostIsPerLineError();
  }
  const before = await lockedCostsTx(conn, salesRecordId);
  const lineOf = new Map(before.lines.map((l) => [String(l.id), l]));
  const rowOf = new Map(before.rows.filter((r) => String(r.costType) !== "product_cost").map((r) => [String(r.id), r]));
  if (edit.lines.some((l) => !lineOf.has(l.id)) || [...edit.update.map((u) => u.id), ...edit.remove].some((id) => !rowOf.has(id))) {
    throw new ApiError(409, COST_ROW_GONE);
  }

  const result: SaleCostEditResult = {
    lines: [],
    added: [],
    updated: [],
    removed: [],
    costAmountBefore: lockedTotalSatang(before) / 100,
    costAmountAfter: 0,
  };
  for (const l of edit.lines) {
    const line = lineOf.get(l.id)!;
    const target = toSatang(Math.max(0, Math.min(MAX_MONEY_AMOUNT, Number(l.costAmount) || 0)));
    const was = satangOf(line.costAmount);
    if (satangOf(target) === was) continue;
    await conn.query("UPDATE sales_record_items SET costAmount = ? WHERE id = ? AND salesRecordId = ?", [target, l.id, salesRecordId]);
    result.lines.push({ id: l.id, productName: String(line.productName ?? ""), before: was / 100, after: target });
  }
  for (const id of edit.remove) {
    const row = rowOf.get(id)!;
    await conn.query("DELETE FROM sale_cost_items WHERE id = ? AND salesRecordId = ?", [id, salesRecordId]);
    result.removed.push({ id, costType: String(row.costType), label: String(row.label ?? ""), amount: satangOf(row.amount) / 100 });
  }
  for (const u of edit.update) {
    const row = rowOf.get(u.id)!;
    const was: CostRowFigures = { costType: String(row.costType), label: String(row.label ?? ""), note: String(row.note ?? ""), amount: satangOf(row.amount) / 100 };
    const v = cleanCostInput({ costType: u.costType, label: u.label, note: u.note, amount: u.amount });
    const now: CostRowFigures = { costType: v.costType, label: v.label, note: v.note, amount: v.amount };
    if (was.costType === now.costType && was.label === now.label && was.note === now.note && satangOf(was.amount) === satangOf(now.amount)) continue;
    await conn.query("UPDATE sale_cost_items SET costType = ?, label = ?, amount = ?, note = ? WHERE id = ? AND salesRecordId = ?", [
      v.costType,
      v.label,
      v.amount,
      v.note,
      u.id,
      salesRecordId,
    ]);
    result.updated.push({ id: u.id, before: was, after: now });
  }
  for (const a of edit.add) {
    const v = cleanCostInput({ costType: a.costType, label: a.label, note: a.note, amount: a.amount });
    await conn.query(
      `INSERT INTO sale_cost_items (id, salesRecordId, costType, label, amount, note, createdAt)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [crypto.randomUUID(), salesRecordId, v.costType, v.label, v.amount, v.note, new Date().toISOString()]
    );
    result.added.push({ costType: v.costType, label: v.label, amount: v.amount });
  }

  // The sum as the rows are now — read again under lock, after the writes.
  result.costAmountAfter = lockedTotalSatang(await lockedCostsTx(conn, salesRecordId)) / 100;
  await conn.query("UPDATE sales_records SET costAmount = ? WHERE id = ?", [result.costAmountAfter, salesRecordId]);
  return result;
}
