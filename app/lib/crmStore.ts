import { query, withTransaction } from "./db";
import type { RowDataPacket, ResultSetHeader } from "mysql2";
import { sanitizePlainText } from "./sanitizeHtml";
import { bangkokDateString } from "./dateFormat";
import { isAccountingEnabled } from "./accounting/flags";
import { netTotalSql, owingSql } from "./accounting/netTotal";
import type {
  CustomerEquipment,
  ServiceSchedule,
  ServiceLog,
  ScheduleType,
  ScheduleStatus,
  CrmAlerts,
  SalesRecord,
  BillingDueAlert,
} from "./types";
import {
  SCHEDULE_TYPES,
  SCHEDULE_STATUSES,
  CALIBRATION_VALIDITY_MONTHS,
  EQUIPMENT_OWNERSHIP_SOURCES,
} from "./types";
import {
  ALERT_WARRANTY_DAYS,
  ALERT_SCHEDULE_DAYS,
  CALIBRATION_ALERT_LEAD_MONTHS,
  ALERT_LIST_DISPLAY_LIMIT,
  MISSING_DELIVERY_DOC_DAYS,
  MISSING_RECEIPT_DOC_DAYS,
  BILLING_REMINDER_LEAD_DAYS,
} from "./alertThresholds";

// Re-exported so callers can keep importing from "./crmStore".
export type { CustomerEquipment, ServiceSchedule, ServiceLog, CrmAlerts } from "./types";
export type { ScheduleType, ScheduleStatus } from "./types";
export { SCHEDULE_TYPES, SCHEDULE_STATUSES } from "./types";
// The thresholds this store's queries run on, re-exported so a caller that
// already imports getAlerts() can read the exact numbers behind it from the
// same module (tasks.md 18.14). They are DEFINED in ./alertThresholds so the
// client-side guide panel can import them without pulling mysql2 into the
// browser bundle — never redeclare any of them here.
export {
  ALERT_WARRANTY_DAYS,
  ALERT_SCHEDULE_DAYS,
  CALIBRATION_ALERT_LEAD_MONTHS,
  ALERT_LIST_DISPLAY_LIMIT,
  MISSING_DELIVERY_DOC_DAYS,
  MISSING_RECEIPT_DOC_DAYS,
} from "./alertThresholds";

// CRM: sold-equipment + warranty tracking, service/phone-call schedules, and
// post-action logs. All document "attachments" are TEXT reference numbers —
// never file uploads.

/** Thrown when completing a schedule that is not pending (double-complete). */
export class ScheduleNotPendingError extends Error {
  constructor(public readonly scheduleId: string) {
    super(`schedule ${scheduleId} is not pending`);
    this.name = "ScheduleNotPendingError";
  }
}

/** Thrown by updateSchedule() on any attempt to set status to "completed" —
 * that transition must go through completeScheduleWithLog() so a completed
 * schedule can never exist without its result log. */
export class ScheduleCompletionRequiresLogError extends Error {
  constructor(public readonly scheduleId: string) {
    super(
      `schedule ${scheduleId} cannot be marked completed via updateSchedule — use completeScheduleWithLog`
    );
    this.name = "ScheduleCompletionRequiresLogError";
  }
}

// Joined SELECT used by every equipment read: names for display come from the
// live customers/companies/products rows (LEFT JOIN so a deleted product —
// loose reference by design — degrades to null, not a broken row).
// ownershipSource/warrantyAlertEnabled arrive via e.* but are spelled out so
// cards and modals have a documented, defaulted value even on a row written
// before those columns existed.
const EQUIPMENT_SELECT = `
  SELECT e.*, c.name AS customerName, co.name AS companyName,
         COALESCE(NULLIF(e.productName, ''), p.title_th) AS productName, p.image AS productImage,
         COALESCE(e.ownershipSource, 'sold_by_us') AS ownershipSource,
         COALESCE(e.warrantyAlertEnabled, 1) AS warrantyAlertEnabled
  FROM customer_equipments e
  LEFT JOIN customers c ON e.customerId = c.id
  LEFT JOIN companies co ON c.companyId = co.id
  LEFT JOIN products p ON e.productId = p.id`;

// ── Equipment ─────────────────────────────────────────────────────────────────

export async function listEquipments(
  customerId?: string
): Promise<CustomerEquipment[]> {
  if (customerId) {
    const [rows] = await query<RowDataPacket[]>(
      `${EQUIPMENT_SELECT} WHERE e.customerId = ? ORDER BY e.createdAt DESC`,
      [customerId]
    );
    return rows as CustomerEquipment[];
  }
  const [rows] = await query<RowDataPacket[]>(
    `${EQUIPMENT_SELECT} ORDER BY e.createdAt DESC`
  );
  return rows as CustomerEquipment[];
}

/**
 * Every machine of every customer of one company — for the company window on
 * /customers. Same joined SELECT and the same newest-first order as
 * `listEquipments`; the machine belongs to a customer, the customer to the
 * company, so the company is reached through the customer join.
 */
export async function listCompanyEquipments(
  companyId: string
): Promise<CustomerEquipment[]> {
  const [rows] = await query<RowDataPacket[]>(
    `${EQUIPMENT_SELECT} WHERE c.companyId = ? ORDER BY e.createdAt DESC`,
    [companyId]
  );
  return rows as CustomerEquipment[];
}

/**
 * How many machines `listEquipments` returns — for the count on /customers'
 * อุปกรณ์ที่ขาย tab, counted by the database instead of shipping every row to
 * the browser. The same rows: the list's joins are LEFT JOINs on primary keys,
 * so they never add or drop one, and its only WHERE is the customer's.
 */
export async function countEquipments(customerId?: string): Promise<number> {
  const [rows] = customerId
    ? await query<RowDataPacket[]>(
        `SELECT COUNT(*) AS cnt FROM customer_equipments WHERE customerId = ?`,
        [customerId]
      )
    : await query<RowDataPacket[]>(`SELECT COUNT(*) AS cnt FROM customer_equipments`);
  return Number(rows[0]?.cnt) || 0;
}

export async function getEquipment(
  id: string
): Promise<CustomerEquipment | null> {
  const [rows] = await query<RowDataPacket[]>(
    `${EQUIPMENT_SELECT} WHERE e.id = ?`,
    [id]
  );
  return (rows[0] as CustomerEquipment) || null;
}

/** Last line of defence for the ownership column: the API rejects anything
 * outside the two known values with a 400 (never coerces it silently — see
 * app/api/admin/equipments/**), so by the time a value reaches here an unknown
 * one can only come from an internal caller. Storing it would put a value in
 * the DB that no filter, badge or export knows how to render, so it falls back
 * to the documented default instead. */
function normalizeOwnershipSource(
  value: CustomerEquipment["ownershipSource"]
): CustomerEquipment["ownershipSource"] {
  return EQUIPMENT_OWNERSHIP_SOURCES.includes(
    value as (typeof EQUIPMENT_OWNERSHIP_SOURCES)[number]
  )
    ? value
    : "sold_by_us";
}

/** warrantyAlertEnabled is a TINYINT(1): reads hand back 0/1, the client sends
 * a JSON boolean, and "not supplied at all" must mean ON (the pre-existing
 * behaviour — every machine alerted). Returns the 0/1 the column wants. */
function normalizeWarrantyAlertEnabled(value: unknown): number {
  if (value === undefined || value === null) return 1;
  if (value === 0 || value === "0" || value === false || value === "false") return 0;
  return 1;
}

function cleanEquipment(data: Partial<CustomerEquipment>) {
  // "_custom" is a UI-only sentinel (EquipmentEditModal) for "no catalog
  // product selected" — the client already maps it back to "" before sending,
  // but treat it the same way here too in case any other caller forgets to.
  const productId = data.productId === "_custom" ? "" : data.productId || "";
  return {
    salesRecordId: sanitizePlainText(data.salesRecordId || "").substring(0, 255),
    customerId: sanitizePlainText(data.customerId || "").substring(0, 255),
    productId: sanitizePlainText(productId).substring(0, 255),
    productName: sanitizePlainText(data.productName || "").substring(0, 255),
    serialNumber: sanitizePlainText(data.serialNumber || "").substring(0, 255),
    quotationNumber: sanitizePlainText(data.quotationNumber || "").substring(0, 255),
    warrantyCertNumber: sanitizePlainText(data.warrantyCertNumber || "").substring(0, 255),
    warrantyType: sanitizePlainText(data.warrantyType || "").substring(0, 255),
    warrantyStartDate: data.warrantyStartDate
      ? sanitizePlainText(String(data.warrantyStartDate)).substring(0, 10) || null
      : null,
    warrantyEndDate: data.warrantyEndDate
      ? sanitizePlainText(String(data.warrantyEndDate)).substring(0, 10) || null
      : null,
    status: data.status === "Expired" ? "Expired" : "Active",
    note: data.note ? sanitizePlainText(String(data.note)).substring(0, 5000) : null,
    calibrationDate: data.calibrationDate
      ? sanitizePlainText(String(data.calibrationDate)).substring(0, 10) || null
      : null,
    // Both default to the pre-change behaviour ("we sold it", alert on) so a
    // caller that never heard of these fields — the sale form's equipment sync
    // included — writes exactly what the migration wrote for legacy rows.
    ownershipSource: normalizeOwnershipSource(data.ownershipSource),
    warrantyAlertEnabled: normalizeWarrantyAlertEnabled(data.warrantyAlertEnabled),
  };
}

export async function addEquipment(
  data: Partial<CustomerEquipment>
): Promise<CustomerEquipment> {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const v = cleanEquipment(data);
  await query(
    `INSERT INTO customer_equipments
       (id, salesRecordId, customerId, productId, productName, serialNumber, quotationNumber,
        warrantyCertNumber, warrantyType, warrantyStartDate, warrantyEndDate,
        status, ownershipSource, warrantyAlertEnabled, calibrationDate, createdAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      v.salesRecordId,
      v.customerId,
      v.productId,
      v.productName,
      v.serialNumber,
      v.quotationNumber,
      v.warrantyCertNumber,
      v.warrantyType,
      v.warrantyStartDate,
      v.warrantyEndDate,
      v.status,
      v.ownershipSource,
      v.warrantyAlertEnabled,
      v.calibrationDate,
      now,
    ]
  );
  return (await getEquipment(id))!;
}

function normalizeSerial(s: string): string {
  return String(s || "").trim().toLowerCase();
}

/** At most this many machines per sales record (guards a runaway qty). */
const MAX_EQUIPMENT_ROWS = 50;

/** One physical machine on a sale. Everything but the serial is optional;
 * whatever a row leaves out falls back to the sale-level `shared` template, so
 * a single-model bill can still be described with bare serials. */
export interface EquipmentRowInput {
  /** The `customer_equipments.id` this submitted machine ALREADY is, when the
   * caller loaded it from this sale (the sale edit form does). It is a
   * SELECTOR, never an address: the sync only ever looks it up among the rows
   * already linked to this sales record, so an id belonging to another sale (or
   * to nothing at all) is ignored and the row falls back to serial/position
   * matching. It is never written — an INSERT always mints its own id. */
  id?: string;
  serialNumber: string;
  productId?: string;
  productName?: string;
  /** Free-text warranty arrangement for THIS machine (the sale form's dropdown
   * stores its Thai label verbatim, so EquipmentEditModal keeps showing a
   * meaningful string and hand-typed legacy values stay valid). Optional, and
   * per-machine: two units on one bill can carry different arrangements. */
  warrantyType?: string;
  warrantyStartDate?: string | null;
  warrantyEndDate?: string | null;
  quotationNumber?: string;
  customerId?: string;
}

/** Structural shape of the mysql2 connection a `withTransaction` callback
 * receives — declared here so callers can pass theirs straight through
 * without importing mysql2 types. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type TxConn = { query: (sql: string, params?: unknown[]) => Promise<any> };

/** Catalog-product identity used to group machines by model. Mirrors
 * cleanEquipment's handling of the UI-only "_custom" sentinel, so a custom
 * machine and one with no product at all share the same ("") group. */
function productGroupKey(productId: string | undefined): string {
  const id = String(productId || "").trim();
  return id === "_custom" ? "" : id;
}

type ResolvedRow = {
  group: string;
  data: Partial<CustomerEquipment>;
  /** The existing row this submission claims to BE, if the caller knew it.
   * Deliberately kept OUT of `data`: `cleanEquipment` must never see it, so it
   * cannot reach the INSERT column list and let a caller dictate a primary key. */
  existingId?: string;
  /** True when this row named no model of its own and took the sale-level one.
   * An inherited model is an assumption, not a statement about the machine. */
  inheritsProduct: boolean;
  /** Same for the warranty dates: nothing per-machine was submitted, so the
   * bill-level pair is all we have. */
  inheritsWarrantyDates: boolean;
};

/** Merge one submitted machine over the sale-level template. A row that names
 * its own model owns BOTH product fields, so a P2 machine in a mixed bill can
 * never be stamped with the sale's (or another line's) P1 name. */
function resolveEquipmentRow(
  row: EquipmentRowInput,
  shared: Partial<CustomerEquipment>,
  salesRecordId: string
): ResolvedRow {
  const ownsProduct = row.productId !== undefined || row.productName !== undefined;
  const productId = ownsProduct ? row.productId || "" : shared.productId || "";
  return {
    group: productGroupKey(productId),
    existingId: String(row.id || "").trim() || undefined,
    inheritsProduct: !ownsProduct,
    inheritsWarrantyDates:
      row.warrantyStartDate === undefined && row.warrantyEndDate === undefined,
    data: {
      ...shared,
      salesRecordId,
      customerId: row.customerId ?? shared.customerId ?? "",
      productId,
      productName: ownsProduct ? row.productName || "" : shared.productName || "",
      serialNumber: String(row.serialNumber || "").trim(),
      quotationNumber: row.quotationNumber ?? shared.quotationNumber ?? "",
      // Warranty type is per-machine and OPTIONAL, so unlike the dates it falls
      // back on EMPTINESS, not on `undefined`: the sale form submits "" for a
      // machine whose dropdown was left alone, and "" must not mean "erase".
      // Row's own value → sale-level template → blank; a blank that lands on an
      // existing row leaves that row's stored value alone (see the UPDATE).
      warrantyType:
        String(row.warrantyType ?? "").trim() || String(shared.warrantyType ?? "").trim() || "",
      warrantyStartDate:
        row.warrantyStartDate !== undefined
          ? row.warrantyStartDate
          : shared.warrantyStartDate ?? null,
      warrantyEndDate:
        row.warrantyEndDate !== undefined ? row.warrantyEndDate : shared.warrantyEndDate ?? null,
    },
  };
}

/** Options of a machine-list sync. */
export type EquipmentSyncOptions = {
  /**
   * Never stamp the sale-level template's product (productId / productName) over
   * an EXISTING machine that inherits it — even when the machine list holds only
   * one model. For a sale an accounting document made: the document owns the
   * product, and the sale's "main" line (the largest amount) may be a service,
   * so the template would put the service's product on every machine. A row that
   * names its own model still writes it, and a brand-new machine is still born
   * with the template's product.
   */
  keepModels?: boolean;
};

async function runEquipmentSync(
  conn: TxConn,
  salesRecordId: string,
  rows: ResolvedRow[],
  opts: EquipmentSyncOptions = {}
): Promise<void> {
  const [existingRows] = await conn.query(
    `SELECT id, serialNumber FROM customer_equipments WHERE salesRecordId = ? ORDER BY createdAt ASC, id ASC`,
    [salesRecordId]
  );
  // `id` is normalized to a string HERE, once, so every later comparison,
  // Set membership and bound parameter sees the same type. Pass 0 matches ids
  // with `===`; a driver that ever handed back a non-string id (or a row with
  // no id at all) would otherwise fail that match silently and drop the machine
  // into the POSITIONAL pass — i.e. bind it to whichever row happened to be
  // next — which is exactly the wrong-machine rebind this whole function
  // exists to prevent. A row with no usable id is dropped: nothing can be
  // matched, updated or unlinked by `WHERE id = ''` anyway.
  const existingEqs = (Array.isArray(existingRows) ? existingRows : [])
    .filter((r): r is Record<string, unknown> => !!r && typeof r === "object")
    .map((r) => ({
      id: String(r.id ?? "").trim(),
      serialNumber: (r.serialNumber ?? "") as string,
    }))
    .filter((r) => r.id !== "");

  const existingUsed = new Set<string>();
  const wantedUsed = new Set<number>();
  const pairs: { existingId: string; row: ResolvedRow }[] = [];
  /** Submitted slots that named a machine of THIS sale which another slot had
   * already claimed — a self-contradictory payload. See pass 0. */
  const contradictedIdRows = new Set<number>();

  // Pass 0 — ROW IDENTITY, the strongest claim there is: the caller loaded this
  // machine from this very sale and is handing its row id back. It outranks the
  // serial pass (a serial can be blank, mistyped, or typed into the wrong box —
  // the id cannot) and the positional pass (which is a guess about order).
  //
  // The id is matched ONLY inside `existingEqs`, which the SELECT above already
  // restricted to `salesRecordId = ?`. An id from another sale, a deleted row,
  // or a hostile client simply is not in that array: the row then falls through
  // to pass 1 and pass 2 exactly as if no id had been sent. There is no
  // `UPDATE ... WHERE id = ?` reachable from a caller-supplied id, and nothing
  // here ever inserts a row with one.
  for (let i = 0; i < rows.length; i++) {
    const wantedId = rows[i].existingId;
    if (!wantedId) continue;
    const match = existingEqs.find((eq) => !existingUsed.has(eq.id) && eq.id === wantedId);
    if (match) {
      // `existingUsed` is what makes the same id submitted twice pair only
      // once — the second occurrence finds it taken and falls through.
      existingUsed.add(match.id);
      wantedUsed.add(i);
      pairs.push({ existingId: match.id, row: rows[i] });
    } else if (existingEqs.some((eq) => eq.id === wantedId)) {
      // The id IS one of this sale's machines, but an earlier slot already
      // claimed it: the payload says two different boxes are the same physical
      // machine, which cannot be true. A claim we know to be broken must not be
      // rewarded with SOMEONE ELSE'S row — letting this slot into the positional
      // pass would hand it whichever machine is next in line and stamp that
      // machine with this slot's serial, silently moving a real unit's service
      // history. It still gets the SERIAL pass (a serial is its own identity
      // claim, independent of the bad id); with no serial match it becomes a
      // NEW row instead, and the machine it would have overwritten is unlinked,
      // never deleted — its history stays intact under the customer.
      //
      // A FOREIGN id — one that names no machine of this sale (another sale, a
      // deleted row, a stale tab) — is deliberately NOT treated this way: it
      // asserts nothing about this sale, so it degrades to serial-then-position
      // exactly as a payload with no ids at all always has.
      contradictedIdRows.add(i);
    }
  }

  // Pass 1 — identity match: pair a submitted serial to the existing row
  // that already has that exact (normalized) serial. This is what keeps a
  // unit's history attached to the right physical unit when the list is
  // reordered or another entry is added/removed. Identity wins across the
  // whole sale, product groups included — the serial IS the machine.
  for (let i = 0; i < rows.length; i++) {
    const key = normalizeSerial(rows[i].data.serialNumber || "");
    if (!key) continue;
    const match = existingEqs.find(
      (eq) => !existingUsed.has(eq.id) && normalizeSerial(eq.serialNumber) === key
    );
    if (match) {
      existingUsed.add(match.id);
      wantedUsed.add(i);
      pairs.push({ existingId: match.id, row: rows[i] });
    }
  }

  const remainingExisting = existingEqs.filter((eq) => !existingUsed.has(eq.id));
  /** Slots the POSITIONAL pass may still fill. A contradicted-id slot is
   * excluded (it is going to insert), so it can neither be handed a machine nor
   * drag an extra product group into the grouped-fallback decision below. */
  const positionalCandidate = (i: number) =>
    !wantedUsed.has(i) && !contradictedIdRows.has(i);
  const unpairedGroups = new Set(
    rows.filter((_, i) => positionalCandidate(i)).map((r) => r.group)
  );

  // Which model each existing row holds. Read when EITHER
  //  (a) the positional fallback below needs it — leftovers spanning more than
  //      one product group would otherwise trade rows while serials are blank; or
  //  (b) some submitted row inherited its model/warranty from the sale-level
  //      template, in which case we have to know whether that one template can
  //      honestly describe these machines at all (see `saleIsMixedModel`).
  const groupedFallbackNeeded = unpairedGroups.size > 1 && remainingExisting.length > 0;
  const inheritsTemplate = rows.some((r) => r.inheritsProduct || r.inheritsWarrantyDates);
  let modelById: Map<string, string> | null = null;
  if (existingEqs.length > 0 && (groupedFallbackNeeded || inheritsTemplate)) {
    const [modelRows] = await conn.query(
      `SELECT id, productId FROM customer_equipments WHERE salesRecordId = ? ORDER BY createdAt ASC, id ASC`,
      [salesRecordId]
    );
    if (Array.isArray(modelRows) && modelRows.every((r) => r && typeof r.id === "string")) {
      modelById = new Map(
        (modelRows as { id: string; productId?: string }[]).map((r) => [
          r.id,
          productGroupKey(r.productId),
        ])
      );
    }
  }

  // Does this sale's machine list hold MORE THAN ONE model? If it does, the
  // sale-level template — one product, one warranty pair, which is all the
  // legacy sale form can express — is a statement about the bill's MAIN line,
  // not about each machine. Stamping it over every row is how a ตู้อบ ends up
  // filed as a เครื่องวัด with the wrong warranty (see the UPDATE below).
  // Unknown (no rows read, or a driver that answered something unexpected) is
  // treated as NOT mixed, i.e. exactly today's behaviour.
  const saleIsMixedModel = modelById ? new Set(modelById.values()).size > 1 : false;

  // Pass 2 — positional fallback for whatever's left (blank serials, or a
  // serial with no existing match): pair remaining submitted slots with
  // remaining existing rows in original order. Preserves the old behavior
  // for equipment that has no serial yet, so unrelated edits don't spawn
  // duplicate rows.
  //
  // The per-group queues are used ONLY when the leftovers genuinely span more
  // than one group (`groupedFallbackNeeded`). `modelById` is now read in more
  // cases than that, and grouping a single-group submission by the EXISTING
  // rows' models would refuse to pair a template-model row with a machine of
  // another model — inserting a duplicate and unlinking the original instead.
  const useGroupedFallback = groupedFallbackNeeded && modelById !== null;
  const queues = new Map<string, { id: string; serialNumber: string }[]>();
  if (useGroupedFallback && modelById) {
    for (const eq of remainingExisting) {
      const g = modelById.get(eq.id) ?? "";
      const q = queues.get(g);
      if (q) q.push(eq);
      else queues.set(g, [eq]);
    }
  }
  let cursor = 0;
  for (let i = 0; i < rows.length; i++) {
    if (!positionalCandidate(i)) continue;
    let eq: { id: string; serialNumber: string } | undefined;
    if (useGroupedFallback) {
      eq = queues.get(rows[i].group)?.shift();
    } else if (cursor < remainingExisting.length) {
      eq = remainingExisting[cursor++];
    }
    if (!eq) continue;
    existingUsed.add(eq.id);
    wantedUsed.add(i);
    pairs.push({ existingId: eq.id, row: rows[i] });
  }

  // Update every matched row with ITS OWN machine data — never another row's.
  //
  // A sale save may not erase what the sale form cannot describe:
  //  • warrantyType and warrantyCertNumber are free-text, hand-edited in
  //    EquipmentEditModal, and the sale form has no field for either (the sale
  //    routes send a literal ""). A blank therefore means "no opinion", not
  //    "erase": COALESCE/NULLIF keeps whatever the column holds.
  //  • productId/productName/warrantyStartDate/warrantyEndDate are dropped from
  //    the statement entirely for a row that INHERITED them from the sale-level
  //    template on a bill whose machines are NOT all one model. One product and
  //    one warranty pair cannot describe a mixed bill, so the sale's main-line
  //    values must not be stamped over a machine of a different model. A row
  //    that submits its own model/dates always writes them, and a genuine
  //    single-model sale is untouched by this rule — changing the product there
  //    still updates every machine on the bill. EXCEPT `opts.keepModels` (a sale
  //    an accounting document made): there the product is the document's, so an
  //    inheriting row keeps its model even on a one-model bill.
  //  • status is gone from the UPDATE for the same reason ownershipSource and
  //    warrantyAlertEnabled are: the sale form has no such field, both sale
  //    routes hardcode "Active", and writing it would silently resurrect a
  //    machine that `declineWarrantyRenewal` (or an admin) marked Expired and
  //    push it back into the warranty-expiry alert feed. Status is set on
  //    INSERT (defaults) or from the equipment form, nowhere else.
  for (const { existingId, row } of pairs) {
    const v = cleanEquipment(row.data);
    const keepModel = row.inheritsProduct && (saleIsMixedModel || opts.keepModels === true);
    // A template with NO dates at all says nothing about the warranty — a sale an
    // invoice made carries none (its machines hold their own), and the sale form
    // does not ask for them there — so an inheriting row keeps what it has
    // instead of being cleared.
    const templateHasNoDates = !row.data.warrantyStartDate && !row.data.warrantyEndDate;
    const keepWarrantyDates = row.inheritsWarrantyDates && (saleIsMixedModel || templateHasNoDates);
    const sets: string[] = [];
    const params: unknown[] = [];
    const set = (fragment: string, value: unknown) => {
      sets.push(fragment);
      params.push(value);
    };
    set("customerId = ?", v.customerId);
    if (!keepModel) {
      set("productId = ?", v.productId);
      set("productName = ?", v.productName);
    }
    set("serialNumber = ?", v.serialNumber);
    set("quotationNumber = ?", v.quotationNumber);
    set(
      "warrantyCertNumber = COALESCE(NULLIF(?, ''), warrantyCertNumber)",
      v.warrantyCertNumber
    );
    set("warrantyType = COALESCE(NULLIF(?, ''), warrantyType)", v.warrantyType);
    if (!keepWarrantyDates) {
      set("warrantyStartDate = ?", v.warrantyStartDate);
      set("warrantyEndDate = ?", v.warrantyEndDate);
    }
    params.push(existingId);
    await conn.query(
      `UPDATE customer_equipments SET ${sets.join(", ")} WHERE id = ?`,
      params
    );
  }

  // Genuinely new entries (submitted slots with no pairing at all) → insert.
  for (let i = 0; i < rows.length; i++) {
    if (wantedUsed.has(i)) continue;
    // Generated here, inside the caller's transaction body, so a
    // withTransaction retry re-derives fresh ids instead of replaying stale
    // ones onto a rolled-back attempt.
    const newId = crypto.randomUUID();
    const now = new Date().toISOString();
    const v = cleanEquipment({ ...rows[i].data, salesRecordId });
    // A machine born from a sale is by definition one WE sold, and its
    // warranty alert starts on — nobody has to pick either (task 16.10). The
    // sale form never sends these fields, so cleanEquipment's defaults are what
    // land here; if a caller ever does send them, its choice is honoured.
    await conn.query(
      `INSERT INTO customer_equipments
         (id, salesRecordId, customerId, productId, productName, serialNumber, quotationNumber,
          warrantyCertNumber, warrantyType, warrantyStartDate, warrantyEndDate,
          status, ownershipSource, warrantyAlertEnabled, createdAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        newId,
        v.salesRecordId,
        v.customerId,
        v.productId,
        v.productName,
        v.serialNumber,
        v.quotationNumber,
        v.warrantyCertNumber,
        v.warrantyType,
        v.warrantyStartDate,
        v.warrantyEndDate,
        v.status,
        v.ownershipSource,
        v.warrantyAlertEnabled,
        now,
      ]
    );
  }

  // Excess existing rows (not paired at all, e.g. qty was reduced) are
  // UNLINKED from this sale — never deleted. Their warranty/schedule/log
  // history is preserved intact under the customer.
  const toUnlink = existingEqs.filter((eq) => !existingUsed.has(eq.id));
  for (const eq of toUnlink) {
    await conn.query(
      "UPDATE customer_equipments SET salesRecordId = '' WHERE id = ?",
      [eq.id]
    );
  }
}

/**
 * Sync the equipment rows linked to a sales record with a PER-MACHINE list:
 * each row carries its own product, serial, warranty dates, warranty type and
 * quotation number, so one bill can hold several different models — and two
 * machines on one bill can hold two different warranty arrangements. `shared`
 * supplies the sale-level defaults for whatever a row leaves out.
 *
 * `warrantyType` is optional and never blanks an existing value: a row that
 * submits nothing (and a sale template with nothing) leaves whatever the
 * equipment row already stores untouched, because that field is also
 * hand-edited as free text in the equipment modal. Clearing it is that modal's
 * job, not the sale form's.
 *
 * NEVER deletes a row. Matching runs in three passes, strongest claim first:
 * ROW ID → SERIAL → POSITION. A row that carries the `customer_equipments.id`
 * it was loaded from (the sale edit form sends them back) stays on THAT row
 * whatever else changes — which is what lets two blank-serial machines of the
 * same model survive a re-save that reorders them. An id that is not among the
 * rows currently linked to this sale is ignored, not trusted: it degrades to
 * the serial/positional behaviour below, so a stale or foreign id can never
 * reach another sale's machine. An id that IS one of this sale's machines but
 * was already claimed by an earlier entry is a payload that contradicts itself;
 * that entry keeps the serial pass but is barred from the positional one, so a
 * duplicated id can never be handed an unrelated machine and stamp its serial
 * over it — it becomes a new row instead. Then by SERIAL IDENTITY (so
 * reordering/editing the list can't silently mix up which physical unit owns
 * which service history — the bug this replaced), falling back to positional
 * pairing only for entries with no serial yet (so records that have never had
 * a serial filled in don't explode into duplicates on every unrelated save),
 * and that fallback pairs only within one product group. A submitted list
 * shorter than before UNLINKS the leftover rows (`salesRecordId = ''`) instead
 * of deleting them — the equipment and all its warranty/schedule/log history
 * stay in the database, just no longer attached to this sale; they remain
 * visible under the customer's equipment list.
 *
 * Pass `conn` to run inside a caller's transaction, so the sale, its line
 * items and its machines commit all-or-nothing; omit it and the sync opens its
 * own transaction as before. Either way the body is idempotent: re-running
 * with the same serials updates the same rows in place.
 *
 * `opts.keepModels` (a sale an accounting document made) keeps every existing
 * machine's own model even on a one-model list — see {@link EquipmentSyncOptions}.
 */
export async function syncEquipmentRowsForSalesRecord(
  salesRecordId: string,
  rows: EquipmentRowInput[],
  shared: Partial<CustomerEquipment>,
  conn?: TxConn,
  opts: EquipmentSyncOptions = {}
): Promise<void> {
  if (!salesRecordId) return;

  const resolved = rows
    .slice(0, MAX_EQUIPMENT_ROWS)
    .map((row) => resolveEquipmentRow(row, shared, salesRecordId));

  if (conn) {
    await runEquipmentSync(conn, salesRecordId, resolved, opts);
    return;
  }
  await withTransaction((c) =>
    runEquipmentSync(c as unknown as TxConn, salesRecordId, resolved, opts)
  );
}

/**
 * Serial-list flavour of {@link syncEquipmentRowsForSalesRecord}: every machine
 * on the sale takes the same sale-level template, differing only by serial.
 */
export async function syncEquipmentsForSalesRecord(
  salesRecordId: string,
  serialNumbers: string[],
  baseEquipmentData: Partial<CustomerEquipment>
): Promise<void> {
  await syncEquipmentRowsForSalesRecord(
    salesRecordId,
    serialNumbers.map((sn) => ({ serialNumber: String(sn || "") })),
    baseEquipmentData
  );
}

/**
 * Which existing machines already carry any of these serials — one query for
 * the whole list, normalized exactly the way the sync matching normalizes
 * (trim + case-insensitive). Returns enough to name the clashing machine to
 * the user (which sale, which product, whose).
 *
 * ADVISORY ONLY (D12/D13): duplicate serials are legal, so this feeds a
 * "serial already in use by X" warning the admin can confirm past. It never
 * throws and never blocks a write — a failed lookup degrades to "no duplicates
 * found" rather than failing the save.
 */
export async function findEquipmentsBySerial(serials: string[]): Promise<
  Array<{
    id: string;
    serialNumber: string;
    salesRecordId: string;
    productName: string;
    customerName: string;
  }>
> {
  try {
    const keys = Array.from(
      new Set((serials || []).map((s) => normalizeSerial(String(s ?? ""))))
    )
      .filter(Boolean)
      .slice(0, MAX_EQUIPMENT_ROWS);
    if (keys.length === 0) return [];

    const placeholders = keys.map(() => "?").join(", ");
    // productName falls back to the live catalog title the same way
    // EQUIPMENT_SELECT resolves it, so the warning names the machine even when
    // the row stores no name of its own.
    const [rows] = await query<RowDataPacket[]>(
      `SELECT e.id, e.serialNumber, e.salesRecordId,
              COALESCE(NULLIF(e.productName, ''), p.title_th, '') AS productName,
              COALESCE(c.name, '') AS customerName
       FROM customer_equipments e
       LEFT JOIN customers c ON e.customerId = c.id
       LEFT JOIN products p ON e.productId = p.id
       WHERE LOWER(TRIM(e.serialNumber)) IN (${placeholders})
       ORDER BY e.createdAt DESC
       LIMIT 200`,
      keys
    );
    if (!Array.isArray(rows)) return [];
    return rows.map((r) => ({
      id: String(r.id || ""),
      serialNumber: String(r.serialNumber || ""),
      salesRecordId: String(r.salesRecordId || ""),
      productName: String(r.productName || ""),
      customerName: String(r.customerName || ""),
    }));
  } catch (err) {
    console.error("findEquipmentsBySerial failed:", err);
    return [];
  }
}

/**
 * Unlink every equipment row from a sales record (never deletes) — used when
 * a sale changes from "equipment" to "service", or the sales record itself is
 * removed. Equipment and all its warranty/schedule/log history remain in the
 * database, still visible under the customer's equipment list.
 */
export async function cleanupEquipmentsForSalesRecord(salesRecordId: string): Promise<void> {
  if (!salesRecordId) return;
  await query(
    `UPDATE customer_equipments SET salesRecordId = '' WHERE salesRecordId = ?`,
    [salesRecordId]
  );
}

/** Whether a catalog product row still exists (a machine's link may outlive it). */
async function productExists(productId: string): Promise<boolean> {
  const [rows] = await query<RowDataPacket[]>("SELECT id FROM products WHERE id = ? LIMIT 1", [productId]);
  return rows.length > 0;
}

export async function updateEquipment(
  id: string,
  data: Partial<CustomerEquipment>
): Promise<CustomerEquipment | null> {
  const existing = await getEquipment(id);
  if (!existing) return null;
  const merged = { ...existing, ...data };
  // getEquipment()'s productName is resolved live from the catalog (see
  // EQUIPMENT_SELECT's COALESCE) whenever the raw column is empty, and the
  // client always echoes that resolved value back on save (there is no
  // separate "product name" input — only a product picker). Writing it
  // straight through here would freeze that catalog-title snapshot into the
  // raw column, decoupling it from later catalog edits. Only equipment with
  // no linked catalog product keeps its own stored name — and equipment whose
  // product has since been deleted for good: that name is the only copy left
  // (deleteProduct wrote it there), and blanking it would erase the machine's
  // model for good on the next save.
  const hasLinkedProduct =
    !!merged.productId && merged.productId !== "_custom" && (await productExists(merged.productId));
  const v = cleanEquipment({
    ...merged,
    productName: hasLinkedProduct ? "" : merged.productName,
  });
  await query(
    `UPDATE customer_equipments SET
       customerId = ?, productId = ?, productName = ?, serialNumber = ?, quotationNumber = ?,
       warrantyCertNumber = ?, warrantyType = ?, warrantyStartDate = ?,
       warrantyEndDate = ?, status = ?, note = ?, calibrationDate = ?,
       ownershipSource = ?, warrantyAlertEnabled = ?
     WHERE id = ?`,
    [
      v.customerId,
      v.productId,
      v.productName,
      v.serialNumber,
      v.quotationNumber,
      v.warrantyCertNumber,
      v.warrantyType,
      v.warrantyStartDate,
      v.warrantyEndDate,
      v.status,
      v.note,
      v.calibrationDate,
      // `merged` is {...existing, ...data}, so a partial update that omits
      // these two writes the row's CURRENT values straight back — it can never
      // reset a machine to "we sold it / alert on" behind the admin's back.
      v.ownershipSource,
      v.warrantyAlertEnabled,
      id,
    ]
  );
  return getEquipment(id);
}

/**
 * Records that the customer declined to renew the warranty on this
 * equipment: flips status to "Expired" and appends a dated log entry to its
 * note (never overwrites earlier notes). Used by the "ลูกค้าไม่ต่อประกัน"
 * action on the warranty-expiry alert.
 */
export async function declineWarrantyRenewal(id: string): Promise<CustomerEquipment | null> {
  const existing = await getEquipment(id);
  if (!existing) return null;
  const entry = `หมดประกันแล้ว วันที่ ${bangkokDateString(new Date())} - ลูกค้าไม่ต่อประกัน`;
  const note = existing.note ? `${existing.note}\n${entry}` : entry;
  return updateEquipment(id, { status: "Expired", note });
}

/** Deletes the equipment (schedules + logs cascade via FK). */
export async function deleteEquipment(id: string): Promise<boolean> {
  const [res] = await query<ResultSetHeader>(
    "DELETE FROM customer_equipments WHERE id = ?",
    [id]
  );
  return res.affectedRows > 0;
}

// ── Schedules ─────────────────────────────────────────────────────────────────

export async function listSchedules(
  equipmentId?: string,
  customerId?: string
): Promise<ServiceSchedule[]> {
  if (equipmentId) {
    const [rows] = await query<RowDataPacket[]>(
      `SELECT * FROM service_schedules WHERE equipmentId = ?
       ORDER BY scheduledDate ASC`,
      [equipmentId]
    );
    return rows as ServiceSchedule[];
  }
  if (customerId) {
    const [rows] = await query<RowDataPacket[]>(
      `SELECT * FROM service_schedules WHERE customerId = ?
       ORDER BY scheduledDate ASC`,
      [customerId]
    );
    return rows as ServiceSchedule[];
  }
  const [rows] = await query<RowDataPacket[]>(
    "SELECT * FROM service_schedules ORDER BY scheduledDate ASC"
  );
  return rows as ServiceSchedule[];
}

export async function getSchedule(id: string): Promise<ServiceSchedule | null> {
  const [rows] = await query<RowDataPacket[]>(
    "SELECT * FROM service_schedules WHERE id = ?",
    [id]
  );
  return (rows[0] as ServiceSchedule) || null;
}

export async function addSchedule(
  data: Partial<ServiceSchedule>
): Promise<ServiceSchedule> {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  // Exactly one of equipmentId/customerId — equipmentId wins if a caller
  // (incorrectly) supplies both, since that's the pre-existing, more
  // specific relationship.
  const equipmentId = sanitizePlainText(data.equipmentId || "").substring(0, 36) || null;
  const customerId = equipmentId
    ? null
    : sanitizePlainText(data.customerId || "").substring(0, 255) || null;
  // A customer-scoped schedule (no linked equipment) is always a phone-call
  // follow-up — there's no equipment context for a "service" visit. For an
  // equipment-scoped schedule, defense-in-depth whitelist scheduleType
  // (mirrors updateSchedule).
  const scheduleType = customerId
    ? "phone_call"
    : SCHEDULE_TYPES.includes(data.scheduleType as ScheduleType)
      ? data.scheduleType
      : "service";
  await query(
    `INSERT INTO service_schedules
       (id, equipmentId, customerId, scheduleType, scheduledDate, assignedToAdminId,
        status, notes, createdAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      equipmentId,
      customerId,
      scheduleType,
      sanitizePlainText(data.scheduledDate || "").substring(0, 20),
      sanitizePlainText(data.assignedToAdminId || "").substring(0, 255),
      "pending",
      sanitizePlainText(data.notes || "").substring(0, 5000),
      now,
    ]
  );
  return (await getSchedule(id))!;
}

export async function updateSchedule(
  id: string,
  data: Partial<ServiceSchedule>
): Promise<ServiceSchedule | null> {
  const existing = await getSchedule(id);
  if (!existing) return null;
  if (data.status === "completed") {
    throw new ScheduleCompletionRequiresLogError(id);
  }
  const merged = { ...existing, ...data };
  // Defense-in-depth: whitelist enum fields so even a direct store caller
  // can't write arbitrary values. Invalid → keep the existing value. A
  // customer-scoped schedule (no linked equipment) stays "phone_call" no
  // matter what's requested — there's no equipment context for "service".
  const scheduleType = existing.customerId
    ? "phone_call"
    : SCHEDULE_TYPES.includes(merged.scheduleType as ScheduleType)
      ? merged.scheduleType
      : existing.scheduleType;
  const status = SCHEDULE_STATUSES.includes(merged.status as ScheduleStatus)
    ? merged.status
    : existing.status;
  await query(
    `UPDATE service_schedules SET
       scheduleType = ?, scheduledDate = ?, assignedToAdminId = ?, status = ?,
       notes = ?
     WHERE id = ?`,
    [
      scheduleType,
      sanitizePlainText(merged.scheduledDate || "").substring(0, 20),
      sanitizePlainText(merged.assignedToAdminId || "").substring(0, 255),
      status,
      sanitizePlainText(merged.notes || "").substring(0, 5000),
      id,
    ]
  );
  return getSchedule(id);
}

export async function deleteSchedule(id: string): Promise<boolean> {
  const [res] = await query<ResultSetHeader>(
    "DELETE FROM service_schedules WHERE id = ?",
    [id]
  );
  return res.affectedRows > 0;
}

/**
 * How much real service history a machine carries — the ONE predicate the
 * equipment-delete OTP gate asks, from both the route that demands the code and
 * the route that emails it.
 *
 * ── WHY IT IS NOT "COMPLETED SCHEDULES" ANY MORE ────────────────────────────
 * The gate used to count completed `service_schedules` only. v38 gave service
 * history a SECOND door: closing an ใบ Job writes one `service_logs` row per
 * machine with `jobId` set and `scheduleId` NULL, which is a visit that never
 * had an appointment. A machine whose entire history arrived that way answered
 * "no completed schedules", so it was deleted with no OTP at all — and
 * `service_logs.equipmentId` has an index but deliberately no FOREIGN KEY, so
 * those visit records survived pointing at a machine that no longer exists.
 * The guard exists to protect "the same data the schedule-delete OTP flow
 * protects, reached through a different door"; this is that door.
 *
 * Both numbers are returned rather than a bare boolean because the email tells
 * the owner what he is about to destroy, and "3 ใบ Job" and "3 นัดหมาย" are not
 * the same sentence.
 */
export async function countProtectedServiceHistory(
  equipmentId: string
): Promise<{ completedSchedules: number; jobLogs: number; total: number }> {
  const [rows] = await query<RowDataPacket[]>(
    `SELECT
       (SELECT COUNT(*) FROM service_schedules
         WHERE equipmentId = ? AND status = 'completed') AS completedSchedules,
       (SELECT COUNT(*) FROM service_logs
         WHERE equipmentId = ? AND jobId IS NOT NULL) AS jobLogs`,
    [equipmentId, equipmentId]
  );
  const completedSchedules = Number(rows[0]?.completedSchedules) || 0;
  const jobLogs = Number(rows[0]?.jobLogs) || 0;
  return {
    completedSchedules,
    jobLogs,
    total: completedSchedules + jobLogs,
  };
}

// ── Logs / complete ───────────────────────────────────────────────────────────

export async function listLogs(scheduleId: string): Promise<ServiceLog[]> {
  const [rows] = await query<RowDataPacket[]>(
    "SELECT * FROM service_logs WHERE scheduleId = ? ORDER BY createdAt DESC",
    [scheduleId]
  );
  return rows as ServiceLog[];
}

/**
 * Complete a schedule: insert the result log AND mark the schedule `completed`
 * in ONE transaction — the log is the sales-history record, so it must never
 * exist without the status flip (or vice versa). Only a `pending` schedule can
 * be completed; anything else throws ScheduleNotPendingError (→ 409), which
 * also prevents double-completion (the status row is locked FOR UPDATE).
 */
export async function completeScheduleWithLog(
  scheduleId: string,
  log: Partial<ServiceLog>
): Promise<ServiceLog> {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  await withTransaction(async (conn) => {
    const [rows] = await conn.query<RowDataPacket[]>(
      "SELECT status FROM service_schedules WHERE id = ? FOR UPDATE",
      [scheduleId]
    );
    if (rows.length === 0 || rows[0].status !== "pending") {
      throw new ScheduleNotPendingError(scheduleId);
    }
    await conn.query(
      `INSERT INTO service_logs
         (id, scheduleId, serviceReportNumber, actionDate, resultDetails,
          customerFeedback, createdAt)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        scheduleId,
        sanitizePlainText(log.serviceReportNumber || "").substring(0, 255),
        sanitizePlainText(log.actionDate || "").substring(0, 255) || now,
        sanitizePlainText(log.resultDetails || "").substring(0, 10000),
        sanitizePlainText(log.customerFeedback || "").substring(0, 10000),
        now,
      ]
    );
    await conn.query(
      "UPDATE service_schedules SET status = 'completed' WHERE id = ?",
      [scheduleId]
    );
  });
  // Return the actual persisted row (matches what was sanitized+inserted)
  // instead of echoing back the raw unsanitized input.
  const [rows] = await query<RowDataPacket[]>(
    "SELECT * FROM service_logs WHERE id = ?",
    [id]
  );
  return rows[0] as ServiceLog;
}

// ── Alerts ────────────────────────────────────────────────────────────────────

/**
 * Alert feed for /admin/alerts:
 * - equipment whose warranty ends within `warrantyDays` (default 30), is not
 *   already past, and still has its per-machine warranty alert switched on —
 *   sorted soonest-first;
 * - pending EQUIPMENT-scoped schedules due within `scheduleDays` (default 7) OR
 *   already overdue (`upcomingSchedules`);
 * - pending CUSTOMER-scoped follow-up calls, with no date window at all
 *   (`customerCallFollowUps`) — see the query below for why.
 * Date comparison is lexical on YYYY-MM-DD strings (sorts chronologically).
 */
// The server runs at UTC (Vercel) but the team is in Thailand (UTC+7, no
// DST) — shifting the instant forward by the offset before taking the UTC
// calendar date gives Bangkok's wall-clock date instead of the server's.
// Without this, "today" between 00:00-06:59 Thai time is still "yesterday"
// server-side, so an overdue schedule/expired warranty from yesterday goes
// unflagged for up to 7 hours every single day. (bangkokDateString lives in
// dateFormat.ts, shared with salesDashboardStore.ts's identical need.)

// The alert starts CALIBRATION_ALERT_LEAD_MONTHS before the 1-year
// (CALIBRATION_VALIDITY_MONTHS) calibration anniversary — i.e. once 10
// months (12 - 2) have passed since the last calibrationDate. Both constants
// are imported, never literals: the in-page guide renders the same values.

// Both schedule feeds read the same joined shape — one source for the SELECT
// and JOIN block so the equipment-scoped feed keeps returning exactly the
// columns it has always returned, and the customer-scoped one resolves its
// customer/company through the same COALESCE(c2/co2) path. The two categories
// differ ONLY in their WHERE clause.
const SCHEDULE_ALERT_SELECT = `
  SELECT s.*, COALESCE(e.customerId, s.customerId) AS customerId, e.serialNumber,
         COALESCE(c.name, c2.name) AS customerName,
         COALESCE(co.name, co2.name) AS companyName,
         p.title_th AS productName
  FROM service_schedules s
  LEFT JOIN customer_equipments e ON s.equipmentId = e.id
  LEFT JOIN customers c ON e.customerId = c.id
  LEFT JOIN companies co ON c.companyId = co.id
  LEFT JOIN products p ON e.productId = p.id
  LEFT JOIN customers c2 ON s.customerId = c2.id
  LEFT JOIN companies co2 ON c2.companyId = co2.id
  LEFT JOIN alert_snoozes sno ON sno.alertType = 'schedule' AND sno.referenceId = s.id`;

// `dueTaskCount` is composed by GET /api/admin/alerts from taskStore's
// countDueTasks() — the manual task board is not part of the computed alert
// feed and must not couple this store to it.
export async function getAlerts(
  warrantyDays = ALERT_WARRANTY_DAYS,
  scheduleDays = ALERT_SCHEDULE_DAYS
): Promise<Omit<CrmAlerts, "dueTaskCount">> {
  const today = bangkokDateString(new Date());
  const warrantyCutoff = bangkokDateString(new Date(Date.now() + warrantyDays * 86400000));
  const scheduleCutoff = bangkokDateString(new Date(Date.now() + scheduleDays * 86400000));

  const nowIso = new Date().toISOString();

  // warrantyAlertEnabled silences THIS alert — the calibration query below
  // ignores it, and so does the incomplete-data one except for the warranty
  // date of the customer's own machine (INCOMPLETE_WHERE), so switching off a
  // machine's warranty reminder never hides the machine itself.
  const [warrantyRows] = await query<RowDataPacket[]>(
    `${EQUIPMENT_SELECT}
     LEFT JOIN alert_snoozes sno ON sno.alertType = 'warranty' AND sno.referenceId = e.id
     WHERE e.warrantyEndDate IS NOT NULL
       AND e.warrantyEndDate >= ? AND e.warrantyEndDate <= ?
       AND e.status != 'Expired'
       AND e.warrantyAlertEnabled = 1
       AND (sno.snoozeUntil IS NULL OR sno.snoozeUntil <= ?)
     ORDER BY e.warrantyEndDate ASC`,
    [today, warrantyCutoff, nowIso]
  );

  // Fires once today is within CALIBRATION_ALERT_LEAD_MONTHS of the 1-year
  // due date, i.e. calibrationDate + (12 - 2) months <= today. No upper bound:
  // unlike warranty (silenced by status='Expired'), nothing marks a
  // calibration "done" except recording a NEW calibrationDate, so an already
  // overdue one must keep alerting indefinitely, not just while approaching.
  //
  // Because nothing closes it, this backlog only ever GROWS — exactly like
  // incompleteEquipments — so the list is capped at
  // ALERT_LIST_DISPLAY_LIMIT and the true count is reported separately as
  // `nearingCalibrationTotal`. Without the cap, a few thousand machines
  // carrying an old calibrationDate meant GET /api/admin/alerts shipped a few
  // thousand fully-joined equipment rows on EVERY poll, from every admin page,
  // every five minutes.
  const calibrationMonths = CALIBRATION_VALIDITY_MONTHS - CALIBRATION_ALERT_LEAD_MONTHS;

  // The exact rule (DATE_ADD on the column) cannot use idx_ce_calibrationDate,
  // so it is paired with a redundant, index-usable bound on the bare column.
  // Inverting MySQL's month arithmetic is exact EXCEPT where DATE_ADD clamped a
  // day-of-month to a shorter target month (31 Jan + 10 months = 30 Nov), which
  // can only ever pull the inverse EARLIER, and by at most 3 days (31 -> 28).
  // Widening by 3 days therefore makes this a strict SUPERSET of the exact rule
  // above: it can never hide a row, it only lets the optimiser start the scan
  // in the right place. DATE_FORMAT keeps it a STRING comparison, which is what
  // the VARCHAR column's index is built on.
  const CALIBRATION_WHERE = `
     WHERE e.calibrationDate IS NOT NULL
       AND DATE_ADD(e.calibrationDate, INTERVAL ? MONTH) <= ?
       AND e.calibrationDate <= DATE_FORMAT(DATE_SUB(?, INTERVAL ? MONTH) + INTERVAL 3 DAY, '%Y-%m-%d')
       AND (sno.snoozeUntil IS NULL OR sno.snoozeUntil <= ?)`;
  const calibrationParams = [
    calibrationMonths,
    today,
    today,
    calibrationMonths,
    nowIso,
  ];

  const [calibrationRows] = await query<RowDataPacket[]>(
    `${EQUIPMENT_SELECT}
     LEFT JOIN alert_snoozes sno ON sno.alertType = 'calibration' AND sno.referenceId = e.id
     ${CALIBRATION_WHERE}
     ORDER BY e.calibrationDate ASC LIMIT ${ALERT_LIST_DISPLAY_LIMIT}`,
    calibrationParams
  );

  // Unbounded twin of the capped list above, same filter, no joins beyond the
  // snooze it has to honour — so the bell counts the real backlog instead of
  // the truncated array, and the page can say "and N more" rather than
  // silently dropping the rest.
  const [calibrationCountRows] = await query<RowDataPacket[]>(
    `SELECT COUNT(*) AS cnt
     FROM customer_equipments e
     LEFT JOIN alert_snoozes sno ON sno.alertType = 'calibration' AND sno.referenceId = e.id
     ${CALIBRATION_WHERE}`,
    calibrationParams
  );
  const nearingCalibrationTotal = Number(calibrationCountRows[0]?.cnt) || 0;

  // One WHERE for the list and its count. A missing serial counts for every
  // machine; a missing warranty date does not for the customer's own machine
  // with the warranty alert off (twin of lib/equipmentIncomplete.ts).
  const INCOMPLETE_WHERE = `
     WHERE (e.serialNumber = '' OR e.serialNumber IS NULL
            OR (e.warrantyStartDate IS NULL
                AND NOT (COALESCE(e.ownershipSource, 'sold_by_us') = 'customer_owned' AND COALESCE(e.warrantyAlertEnabled, 1) = 0)))
       AND (sno.snoozeUntil IS NULL OR sno.snoozeUntil <= ?)`;

  const [incompleteRows] = await query<RowDataPacket[]>(
    `${EQUIPMENT_SELECT}
     LEFT JOIN alert_snoozes sno ON sno.alertType = 'incomplete' AND sno.referenceId = e.id
     ${INCOMPLETE_WHERE}
     ORDER BY e.createdAt DESC LIMIT ${ALERT_LIST_DISPLAY_LIMIT}`,
    [nowIso]
  );

  // The list above is capped for display; count the true total
  // (same filter, no cap) so callers can show "and N more" instead of
  // silently hiding a backlog beyond the cap.
  const [incompleteCountRows] = await query<RowDataPacket[]>(
    `SELECT COUNT(*) AS cnt
     FROM customer_equipments e
     LEFT JOIN alert_snoozes sno ON sno.alertType = 'incomplete' AND sno.referenceId = e.id
     ${INCOMPLETE_WHERE}`,
    [nowIso]
  );
  const incompleteEquipmentsTotal = Number(incompleteCountRows[0]?.cnt) || 0;

  // A schedule's customer/company come from its linked equipment's customer
  // when equipment-scoped, or straight from s.customerId when customer-scoped
  // (no equipment) — COALESCE picks whichever join path actually matched.
  //
  // Equipment-scoped feed: unchanged behaviour — pending and due within the
  // scheduleDays window (or already overdue). Splitting the categories is done
  // by SCOPE, not by scheduleType: a phone_call booked against a machine stays
  // here, on the same window it has always used.
  const [scheduleRows] = await query<RowDataPacket[]>(
    `${SCHEDULE_ALERT_SELECT}
     WHERE s.equipmentId IS NOT NULL
       AND s.status = 'pending' AND s.scheduledDate <= ?
       AND (sno.snoozeUntil IS NULL OR sno.snoozeUntil <= ?)
     ORDER BY s.scheduledDate ASC`,
    [scheduleCutoff, nowIso]
  );

  // Customer-scoped follow-up calls: NO date window at all. A call booked six
  // months out has to be visible the moment it is booked (booking it used to
  // look like it did nothing until it came within scheduleDays), and stays
  // until it is completed or cancelled. Snoozes still read the SAME
  // alertType = 'schedule' rows, so calls an admin already snoozed under the
  // single-query version stay snoozed.
  const [customerCallRows] = await query<RowDataPacket[]>(
    `${SCHEDULE_ALERT_SELECT}
     WHERE s.equipmentId IS NULL AND s.customerId IS NOT NULL
       AND s.status = 'pending'
       AND (sno.snoozeUntil IS NULL OR sno.snoozeUntil <= ?)
     ORDER BY s.scheduledDate ASC LIMIT ${ALERT_LIST_DISPLAY_LIMIT}`,
    [nowIso]
  );

  // Unbounded by date, so the list above is capped for display; count
  // the true total (same filter, no cap) so callers can show "and N more" and
  // the notification bell counts the backlog rather than the truncated array.
  // The same query also counts the calls whose snooze is still running, so the
  // page can say they are waiting. SUM over no rows is NULL.
  const [customerCallCountRows] = await query<RowDataPacket[]>(
    `SELECT SUM(CASE WHEN sno.snoozeUntil IS NULL OR sno.snoozeUntil <= ? THEN 1 ELSE 0 END) AS cnt,
            SUM(CASE WHEN sno.snoozeUntil > ? THEN 1 ELSE 0 END) AS snoozed
     FROM service_schedules s
     LEFT JOIN alert_snoozes sno ON sno.alertType = 'schedule' AND sno.referenceId = s.id
     WHERE s.equipmentId IS NULL AND s.customerId IS NOT NULL
       AND s.status = 'pending'`,
    [nowIso, nowIso]
  );
  const customerCallFollowUpsTotal = Number(customerCallCountRows[0]?.cnt) || 0;
  const customerCallSnoozedTotal = Number(customerCallCountRows[0]?.snoozed) || 0;

  const [missingDocRows] = await query<RowDataPacket[]>(
    `SELECT sr.*,
            DATE_FORMAT(sr.saleDate, '%Y-%m-%d') AS saleDate,
            sp.name AS salespersonName,
            c.name AS customerName,
            co.name AS companyName
     FROM sales_records sr
     LEFT JOIN salespeople sp ON sr.salespersonId = sp.id
     LEFT JOIN customers c ON sr.customerId = c.id
     LEFT JOIN companies co ON sr.companyId = co.id
     LEFT JOIN alert_snoozes sno ON sno.alertType = 'missing_doc' AND sno.referenceId = sr.id
     WHERE
       ((sr.saleType = 'equipment' AND sr.deliveryRef = ''
         AND DATEDIFF(?, sr.saleDate) >= ${MISSING_DELIVERY_DOC_DAYS})
       OR (sr.invoiceRef != '' AND sr.receiptRef = ''
         AND DATEDIFF(?, sr.saleDate) >= ${MISSING_RECEIPT_DOC_DAYS}))
       AND (sno.snoozeUntil IS NULL OR sno.snoozeUntil <= ?)
     ORDER BY sr.saleDate ASC`,
    // The two day thresholds are module constants interpolated into the SQL
    // (never user input) so the guide panel can quote the same numbers; the
    // bound params stay exactly what they were: today, today, now.
    [today, today, nowIso]
  );

  const { billingDue, billingDueTotal } = await billingDueAlerts(nowIso);

  return {
    expiringWarranties: warrantyRows as CustomerEquipment[],
    nearingCalibration: calibrationRows as CustomerEquipment[],
    nearingCalibrationTotal,
    incompleteEquipments: incompleteRows as CustomerEquipment[],
    incompleteEquipmentsTotal,
    missingDocuments: missingDocRows as SalesRecord[],
    upcomingSchedules: (scheduleRows as CrmAlerts["upcomingSchedules"]).map(
      (s) => ({ ...s, overdue: s.scheduledDate < today })
    ),
    // Same overdue rule as above: a future call is shown but is NOT overdue.
    customerCallFollowUps: (customerCallRows as CrmAlerts["customerCallFollowUps"]).map(
      (s) => ({ ...s, overdue: s.scheduledDate < today })
    ),
    customerCallFollowUpsTotal,
    customerCallSnoozedTotal,
    billingDue,
    billingDueTotal,
  };
}

/**
 * "วางบิล" (v56, the owner, 2026-11-23): the invoices whose วันวางบิล is
 * BILLING_REMINDER_LEAD_DAYS away or already past, still owed (total less
 * credit notes, plus debit notes — v64, `netTotal.ts` — less payments), not yet
 * on an ISSUED billing note — the same rule `billingNotesOf` reads — and not
 * snoozed. Nothing closes one but
 * billing, payment or cancelling, so the list is capped and the true count
 * travels separately. While the accounting module is switched off nothing is
 * asked of its tables.
 */
async function billingDueAlerts(nowIso: string): Promise<{ billingDue: BillingDueAlert[]; billingDueTotal: number }> {
  if (!isAccountingEnabled()) return { billingDue: [], billingDueTotal: 0 };
  const cutoff = bangkokDateString(new Date(Date.now() + BILLING_REMINDER_LEAD_DAYS * 86400000));
  const FROM = `
     FROM acc_documents d
     LEFT JOIN alert_snoozes sno ON sno.alertType = 'billing_date' AND sno.referenceId = d.id
     WHERE d.docType = 'INV' AND d.status = 'issued'
       AND d.billingDate IS NOT NULL AND d.billingDate <= ?
       AND ${owingSql("d.")}
       AND NOT EXISTS (SELECT 1 FROM acc_billing_items bi JOIN acc_documents bn ON bn.id = bi.billingNoteId WHERE bi.invoiceId = d.id AND bn.status = 'issued')
       AND (sno.snoozeUntil IS NULL OR sno.snoozeUntil <= ?)`;
  const [rows] = await query<RowDataPacket[]>(
    `SELECT d.id, d.docNo, d.buyerName, d.companyId, d.billingDate,
            (${netTotalSql("d.")} - d.paidSatang) AS owed
     ${FROM}
     ORDER BY d.billingDate ASC LIMIT ${ALERT_LIST_DISPLAY_LIMIT}`,
    [cutoff, nowIso]
  );
  const [countRows] = await query<RowDataPacket[]>(`SELECT COUNT(*) AS cnt ${FROM}`, [cutoff, nowIso]);
  return {
    // BIGINT may arrive as a string: read once, here.
    billingDue: rows.map((r) => ({
      id: String(r.id),
      docNo: r.docNo ? String(r.docNo) : "",
      buyerName: r.buyerName ? String(r.buyerName) : "",
      companyId: r.companyId ? String(r.companyId) : "",
      billingDate: String(r.billingDate),
      owedSatang: Math.max(0, Number(r.owed) || 0),
    })),
    billingDueTotal: Number(countRows[0]?.cnt) || 0,
  };
}

/**
 * Delete `alert_snoozes` rows that have already expired. Called nightly by the
 * cleanup cron (`GET /api/quotations/cleanup`).
 *
 * These rows are dead data the moment they expire: every alert query in this
 * file already ignores a snooze whose `snoozeUntil` has passed, so an expired
 * row changes no alert, is never read, and is never rewritten — snoozing the
 * same alert again `ON DUPLICATE KEY UPDATE`s the row rather than adding one.
 * Nothing has ever deleted them.
 *
 * ⚠️ THE BOUNDARY IS DELIBERATELY ONE DAY CONSERVATIVE. The alert queries all
 * treat a snooze as spent when `sno.snoozeUntil <= today`, comparing a full ISO
 * timestamp ("2026-09-07T05:00:00.000Z") against a bare Bangkok date string
 * ("2026-09-07") as TEXT — so a snooze set for today is still live all day (the
 * longer string sorts after the shorter one) and only lapses tomorrow. This
 * DELETE therefore uses `<`, not `<=`: every row it removes is one that every
 * alert query has already stopped honouring. Widening it to `<=` would purge a
 * snooze that is still suppressing an alert, and the alert would reappear a day
 * early — the one way a cleanup job here can be user-visible.
 *
 * `service_logs` (real service history) and `used_docnos` (kept forever for
 * conversion-rate analytics — see quotationStore) are NOT in scope and must
 * stay out of it.
 */
export async function purgeExpiredAlertSnoozes(
  today: string = bangkokDateString(new Date())
): Promise<number> {
  const [result] = await query<ResultSetHeader>(
    "DELETE FROM alert_snoozes WHERE snoozeUntil < ?",
    [today]
  );
  return result?.affectedRows ?? 0;
}

/**
 * Snoozes an alert until the specified ISO timestamp.
 */
export async function snoozeAlert(
  alertType: string,
  referenceId: string,
  snoozeUntil: string
): Promise<void> {
  const now = new Date().toISOString();
  await query(
    `INSERT INTO alert_snoozes (alertType, referenceId, snoozeUntil, createdAt)
     VALUES (?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE snoozeUntil = ?, createdAt = ?`,
    [alertType, referenceId, snoozeUntil, now, snoozeUntil, now]
  );
}
