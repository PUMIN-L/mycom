import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2";
import { withRoute, requireAuth } from "../../../lib/apiHelpers";
import {
  SALES_LIST_LIMIT,
  countSalesRecords,
  createSaleWithLineItems,
  listSalesRecords,
  normalizeSaleType,
} from "../../../lib/salesDashboardStore";
import type { SaleLineItem } from "../../../lib/saleLineItemStore";
import type { EquipmentRowInput } from "../../../lib/crmStore";
import type { SalesRecord } from "../../../lib/types";
import { query } from "../../../lib/db";
import { isValidDateString } from "../../../lib/dateFormat";
import { saleNumbersError } from "../../../lib/saleInput";
import { isAccountingEnabled } from "../../../lib/accounting/flags";
import { ACCOUNTING_ONLY_SALE_MESSAGE } from "../../../lib/saleAccountingLock";

/**
 * Sale payload. Two accepted shapes, both ending in the SAME atomic write:
 *
 *   • multi-line (new): `items[]` + `equipments[]`, one line per product and
 *     one row per physical machine — a bill can mix models, prices and
 *     warranties.
 *   • single-product (legacy): the flat `productId`/`qty`/`unitPrice` +
 *     `serialNumbers[]` fields the existing dashboard form still posts. It is
 *     normalized into exactly one line item here, so a legacy sale is stored
 *     identically to a one-line new sale — without that, it would carry no
 *     `sales_record_items` row and would silently vanish from the product /
 *     category reports, which now read line items only.
 */
type SaleBody = Partial<SalesRecord> & {
  quotationId?: string | null;
  items?: unknown;
  equipments?: unknown;
};

/** Mirrors crmStore's own per-sale cap, so an over-long list is refused with a
 * message instead of being silently truncated by the store. */
const MAX_EQUIPMENT_ROWS = 50;

const EQUIPMENT_FOR_SALE_SQL = `
  SELECT e.id, e.salesRecordId, e.customerId, e.productId,
         COALESCE(NULLIF(e.productName, ''), p.title_th, '') AS productName,
         e.serialNumber, e.quotationNumber, e.warrantyCertNumber, e.warrantyType,
         e.warrantyStartDate, e.warrantyEndDate, e.calibrationDate, e.status,
         e.createdAt
    FROM customer_equipments e
    LEFT JOIN products p ON e.productId = p.id
   WHERE e.salesRecordId = ?
   ORDER BY e.createdAt ASC`;

function badRequest(message: string) {
  return NextResponse.json({ error: message }, { status: 400 });
}

/** A field the caller left out entirely (or cleared) — the store's default applies. */

/**
 * Task 7.2 — line-item validation. Anything that would land as a nonsense
 * amount is rejected here, naming the offending line and field in Thai, rather
 * than being clamped into a plausible-looking number by the store.
 */
function validateItems(items: unknown): string | null {
  if (!Array.isArray(items) || items.length === 0) {
    return "กรุณาระบุรายการสินค้าอย่างน้อย 1 รายการ";
  }
  // `totalAmount` is checked here, not clamped in the store: since the sale
  // records the price AFTER the discount, an explicit 0 is a legal total (a
  // free machine) and is stored as sent — which means a negative or unparseable
  // one can no longer be quietly turned back into qty × unitPrice. It has to be
  // refused with the line named, or a nonsense figure lands in the revenue
  // reports looking exactly like a real one.
  // The same number rules the edit route applies (lib/saleInput.ts).
  for (let i = 0; i < items.length; i++) {
    const raw = items[i];
    const at = `รายการที่ ${i + 1}`;
    if (!raw || typeof raw !== "object") return `${at}: ข้อมูลรายการสินค้าไม่ถูกต้อง`;
    const error = saleNumbersError(raw as Record<string, unknown>, true);
    if (error) return `${at}: ${error}`;
  }
  return null;
}

/**
 * Task 7.2, amended by report 7 — SHAPE ONLY.
 *
 * A serial is NO LONGER required. The owner hit the real case the old rule
 * assumed away (the machine is sold and the bill has to be recorded before the
 * serial is in hand), so a machine may be saved with `serialNumber: ""` and is
 * chased afterwards by the «ข้อมูลไม่ครบ» alert category, which already fires
 * on `serialNumber = '' OR serialNumber IS NULL OR warrantyStartDate IS NULL`
 * (`getAlerts`). Re-adding the requirement here would silently re-block the
 * form, which no longer blocks on its own.
 *
 * What is still refused: a row that is not an object at all, and a
 * `serialNumber` that is present but not a string (an object/array would land
 * in the column as "[object Object]" — that is a malformed request, not a
 * machine whose serial is not known yet).
 *
 * A serial that DUPLICATES an existing machine is deliberately NOT rejected:
 * duplicates are legal and are surfaced as a confirmable warning in the form
 * (D12), so blocking them here would make that confirmation impossible to
 * honour.
 */
function validateEquipments(rows: unknown[]): string | null {
  for (let i = 0; i < rows.length; i++) {
    const raw = rows[i];
    const at = `เครื่องที่ ${i + 1}`;
    if (!raw || typeof raw !== "object") return `${at}: ข้อมูลอุปกรณ์ไม่ถูกต้อง`;
    const serial = (raw as Record<string, unknown>).serialNumber;
    if (serial !== undefined && serial !== null && typeof serial !== "string") {
      return `${at}: รูปแบบ Serial Number (serialNumber) ไม่ถูกต้อง`;
    }
  }
  return null;
}

/** The legacy flat payload, expressed as the one line item it has always been. */
function legacyLineItem(body: SaleBody): Partial<SaleLineItem> {
  return {
    productId: body.productId || "",
    productName: body.productName || "",
    categoryId: body.categoryId ?? null,
    qty: body.qty,
    unitPrice: body.unitPrice,
    totalAmount: body.totalAmount,
    costAmount: body.costAmount,
    quotationItemId: null,
    sortOrder: 0,
  };
}

/**
 * Legacy machines: bare serials that inherit the sale-level product, warranty
 * dates and quotation number. The old route created `min(qty, 50)` rows and
 * ignored serials beyond that — the cap is preserved exactly.
 *
 * Report 7 changed ONE thing: the list is PADDED up to `limit` instead of
 * stopping at whatever the caller typed. It used to be impossible to get here
 * with a short (or blank) list — the route refused the request — but now that a
 * serial may be left for later, "3 machines sold, no serial typed" has to
 * become THREE rows with a blank serial, not zero. Each of them is one physical
 * machine the «ข้อมูลไม่ครบ» alert can then chase; dropping them would lose the
 * machines silently, which is exactly what the alert is meant to prevent.
 */
function legacyEquipments(body: SaleBody): EquipmentRowInput[] {
  // `normalizeSaleType`, never a bare `=== "equipment"`: the store defaults
  // every value that is not exactly "service" IN, so a payload with no
  // saleType at all is an equipment sale — and a direct comparison here
  // answered "no machines" for a row the store then wrote as an equipment
  // sale, losing every machine on it without a word.
  if (normalizeSaleType(body.saleType) !== "equipment") return [];
  const qty = Math.max(1, Number(body.qty) || 1);
  const limit = Math.min(qty, MAX_EQUIPMENT_ROWS);
  const serials = Array.isArray(body.serialNumbers) ? body.serialNumbers : [];
  return Array.from({ length: limit }, (_, i) => ({
    serialNumber: String(serials[i] ?? "").trim(),
  }));
}

async function listEquipmentsForSale(salesRecordId: string) {
  const [rows] = await query<RowDataPacket[]>(EQUIPMENT_FOR_SALE_SQL, [salesRecordId]);
  return Array.isArray(rows) ? rows : [];
}

// GET /api/admin/sales — list sales records (filterable)
export const GET = withRoute(
  "โหลดรายการยอดขายไม่สำเร็จ",
  async (request: NextRequest) => {
    await requireAuth();
    const url = request.nextUrl;
    const filters = {
      salespersonId: url.searchParams.get("salespersonId") || undefined,
      customerId: url.searchParams.get("customerId") || undefined,
      categoryId: url.searchParams.get("categoryId")
        ? Number(url.searchParams.get("categoryId"))
        : undefined,
      dateFrom: url.searchParams.get("dateFrom") || undefined,
      dateTo: url.searchParams.get("dateTo") || undefined,
    };
    const records = await listSalesRecords(filters);
    // The list is cut at its limit (newest first). Say how many there really
    // are, so the page can tell the admin the older ones are not in it.
    const total = records.length >= SALES_LIST_LIMIT ? await countSalesRecords(filters) : records.length;
    return NextResponse.json(records, { headers: { "X-Total-Count": String(Math.max(total, records.length)) } });
  }
);

// POST /api/admin/sales — create a sales record, its line items and its
// machines in ONE transaction. There is no partial success to report any more,
// so the old HTTP 207 branch is gone: the write either lands whole or nothing
// is written at all and the caller gets an error.
export const POST = withRoute(
  "บันทึกยอดขายไม่สำเร็จ",
  async (request: NextRequest) => {
    await requireAuth();
    // With the accounting module on, a sale IS an issued invoice: issuing one
    // records the sale by itself, so a hand-typed one would count twice (and
    // belong to no document). Refused before the body is even read. The module
    // off (the live site before go-live) still takes the dashboard's own form.
    if (isAccountingEnabled()) {
      return NextResponse.json({ error: ACCOUNTING_ONLY_SALE_MESSAGE }, { status: 409 });
    }
    const body = (await request.json()) as SaleBody;

    if (!body.saleDate || !/^\d{4}-\d{2}-\d{2}$/.test(body.saleDate)) {
      return badRequest("กรุณาระบุวันที่ขาย (YYYY-MM-DD)");
    }
    if (!isValidDateString(body.saleDate)) {
      return badRequest("วันที่ไม่ถูกต้อง");
    }
    if (body.deliveryRef && !body.invoiceRef) {
      return badRequest(
        "ถ้าระบุอ้างอิงเลขใบส่งสินค้า ต้องระบุอ้างอิงเลขใบ invoice ด้วย"
      );
    }

    let items: Partial<SaleLineItem>[];
    let equipments: EquipmentRowInput[];

    if (body.items !== undefined) {
      const itemsError = validateItems(body.items);
      if (itemsError) return badRequest(itemsError);

      if (body.equipments !== undefined && !Array.isArray(body.equipments)) {
        return badRequest("ข้อมูลอุปกรณ์ (equipments) ไม่ถูกต้อง");
      }
      const rows = (body.equipments as unknown[]) || [];
      if (rows.length > MAX_EQUIPMENT_ROWS) {
        return badRequest(
          `บันทึกอุปกรณ์ได้สูงสุด ${MAX_EQUIPMENT_ROWS} เครื่องต่อใบขาย 1 ใบ (ส่งมา ${rows.length} เครื่อง)`
        );
      }
      const equipmentError = validateEquipments(rows);
      if (equipmentError) return badRequest(equipmentError);

      items = body.items as Partial<SaleLineItem>[];
      equipments = rows as EquipmentRowInput[];
    } else {
      if (!body.productName && !body.productId) {
        return badRequest("กรุณาระบุสินค้า");
      }
      // Report 7 — the per-machine "ขาดชิ้นที่ N" blocker is GONE from this
      // branch too: the flat form is the plain "เพิ่มรายการขาย" form, so
      // leaving the rule here would keep refusing exactly the bill the owner
      // asked to be able to record. Only the SHAPE is still checked;
      // `legacyEquipments` pads the list to one row per machine and the
      // «ข้อมูลไม่ครบ» alert takes it from there.
      //
      // PRESENT-BUT-WRONG is refused; ABSENT is not. A `serialNumbers` that is
      // not an array is a malformed field and the caller has to hear about it.
      // A payload that simply omits it is the oldest flat shape there is, and
      // it is an equipment sale by default — refusing it would break a caller
      // that has always worked, while accepting it now produces one blank
      // machine row per `qty` instead of the nothing it used to produce. That
      // silent nothing was the bug: qty machines recorded as sold, zero rows
      // written, and the alert built to chase missing serials had no row to
      // chase because none was ever created.
      if (
        body.serialNumbers !== undefined &&
        !Array.isArray(body.serialNumbers)
      ) {
        return badRequest("ข้อมูล Serial Number ไม่ถูกต้อง");
      }
      items = [legacyLineItem(body)];
      equipments = legacyEquipments(body);
    }

    // `quotationId` and `quotationRef` both ride along on `body` (task 7.7):
    // the store persists whichever is present, so a hand-typed reference with
    // no quotation selected is stored just as happily as a linked one.
    const record = await createSaleWithLineItems({ sale: body, items, equipments });
    const createdEquipments = await listEquipmentsForSale(record.id);

    return NextResponse.json({ record, createdEquipments }, { status: 201 });
  }
);
