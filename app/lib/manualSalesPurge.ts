import "server-only";
import type { ResultSetHeader, RowDataPacket } from "mysql2";
import { query, withTransaction } from "./db";
import { writeAudit } from "./accounting/audit";
import { formatSatang, satangToBaht, signedDecimalToSatang } from "./accounting/money";
import { formatDisplayDate } from "./dateFormat";

// The owner's one-time clean-up of the OLD hand-typed /dashboard sales
// (ARCHITECTURE.md §8f, "Old hand-typed sales"): typed in before the accounting
// module existed, with no payment data behind them. From now on ยอดขาย = the
// invoices issued, so these are deleted — but only when the OWNER presses it:
// nothing here runs by itself (no migration, no start-up job), because the
// delete cannot be undone and runs on the live database.
//
// "Old hand-typed" = a sales_records row that
//   • no acc_documents row points at (an invoice's, an external invoice's or a
//     credit note's sale is the document's — credit notes' negative sales are
//     linked, so they are never in), AND
//   • has no dealId (set only by the accounting module: a sale with one belongs
//     to a customer PO and to commission — never touched).
//
// What goes with each sale: its sales_record_items and sale_cost_items (by hand,
// first — the FKs cascade only where the database enforces them).
// What STAYS: the customers' machines (customer_equipments) — their warranty and
// service history are kept, they are only unlinked (salesRecordId = ''); and
// everything of the accounting module, /expenses and commission.

/** Ids per IN (…) list — one statement never carries more. */
const BATCH = 500;

export interface ManualSaleRow {
  id: string;
  /** "YYYY-MM-DD" */
  saleDate: string;
  productName: string;
  customerName: string;
  companyName: string;
  /** Baht. */
  totalAmount: number;
  costAmount: number;
  /** How many customer machines are linked to this sale. */
  machines: number;
}

export interface ManualSalesSummary {
  count: number;
  totalAmount: number;
  costAmount: number;
  firstDate: string | null;
  lastDate: string | null;
  /** Machines linked to any of these sales (kept — only unlinked). */
  machines: number;
}

export interface ManualSalesList {
  rows: ManualSaleRow[];
  summary: ManualSalesSummary;
}

export interface PurgeResult {
  deleted: number;
  /** Asked for but no longer "old hand-typed" (linked, given a deal, or gone) — left alone. */
  skipped: number;
  machinesUnlinked: number;
  /** Baht. */
  totalAmount: number;
}

interface Actor {
  userId: string;
  username: string;
}

const marks = (n: number) => Array.from({ length: n }, () => "?").join(", ");

function batches<T>(items: T[]): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += BATCH) out.push(items.slice(i, i + BATCH));
  return out;
}

/**
 * Every old hand-typed sale, oldest first, with how many machines each carries —
 * exactly what the purge would delete, for the owner to read before typing the
 * confirmation. Money is summed in satang, so the total is exact.
 */
export async function listManualSales(): Promise<ManualSalesList> {
  const [found] = await query<RowDataPacket[]>(
    `SELECT sr.id,
            DATE_FORMAT(sr.saleDate, '%Y-%m-%d') AS saleDate,
            sr.productName, sr.totalAmount, sr.costAmount,
            c.name AS customerName,
            co.name AS companyName
       FROM sales_records sr
       LEFT JOIN customers c ON sr.customerId = c.id
       LEFT JOIN companies co ON sr.companyId = co.id
      WHERE sr.dealId IS NULL
        AND NOT EXISTS (SELECT 1 FROM acc_documents d WHERE d.salesRecordId = sr.id)
      ORDER BY sr.saleDate, sr.createdAt, sr.id`
  );
  const sales: RowDataPacket[] = Array.isArray(found) ? found : [];

  // Machines per sale: one grouped count per batch of ids.
  const machinesOf = new Map<string, number>();
  for (const batch of batches(sales.map((r) => String(r.id)))) {
    const [counted] = await query<RowDataPacket[]>(
      `SELECT salesRecordId, COUNT(*) AS machines FROM customer_equipments
        WHERE salesRecordId IN (${marks(batch.length)}) GROUP BY salesRecordId`,
      batch
    );
    for (const c of Array.isArray(counted) ? counted : []) {
      machinesOf.set(String(c.salesRecordId), Number(c.machines) || 0);
    }
  }

  let totalSatang = 0;
  let costSatang = 0;
  let machines = 0;
  const rows: ManualSaleRow[] = sales.map((r) => {
    const total = signedDecimalToSatang(r.totalAmount);
    const cost = signedDecimalToSatang(r.costAmount);
    const count = machinesOf.get(String(r.id)) ?? 0;
    totalSatang += total;
    costSatang += cost;
    machines += count;
    return {
      id: String(r.id),
      saleDate: String(r.saleDate ?? ""),
      productName: String(r.productName ?? ""),
      customerName: String(r.customerName ?? ""),
      companyName: String(r.companyName ?? ""),
      totalAmount: satangToBaht(total),
      costAmount: satangToBaht(cost),
      machines: count,
    };
  });

  return {
    rows,
    summary: {
      count: rows.length,
      totalAmount: satangToBaht(totalSatang),
      costAmount: satangToBaht(costSatang),
      firstDate: rows.length > 0 ? rows[0].saleDate : null,
      lastDate: rows.length > 0 ? rows[rows.length - 1].saleDate : null,
      machines,
    },
  };
}

/**
 * Deletes the given old hand-typed sales — in ONE transaction, and only the ones
 * the transaction itself confirms are still old hand-typed: each batch of ids is
 * locked (FOR UPDATE) and re-checked there (no dealId, and no acc_documents row
 * pointing at it — a plain read, never a lock on the document: the accounting
 * module locks a document first and its sale second). An id that fails the
 * check, or is not found, is `skipped`, never deleted.
 *
 * For the confirmed ones: the customers' machines are UNLINKED (never deleted),
 * the line items and cost items go, then the sales. One audit row, last.
 */
export async function purgeManualSales(ids: string[], actor: Actor): Promise<PurgeResult> {
  const wanted = [...new Set(ids.filter((id) => typeof id === "string" && id !== ""))];
  if (wanted.length === 0) return { deleted: 0, skipped: 0, machinesUnlinked: 0, totalAmount: 0 };

  // withTransaction may run this body again after a deadlock — so everything it
  // counts is declared inside it, and what it re-reads is what is true now.
  return withTransaction(async (conn) => {
    let deleted = 0;
    let machinesUnlinked = 0;
    let totalSatang = 0;
    let firstDate: string | null = null;
    let lastDate: string | null = null;

    for (const batch of batches(wanted)) {
      const [locked] = await conn.query<RowDataPacket[]>(
        `SELECT id, totalAmount, dealId, DATE_FORMAT(saleDate, '%Y-%m-%d') AS saleDate
           FROM sales_records WHERE id IN (${marks(batch.length)}) ORDER BY id FOR UPDATE`,
        batch
      );
      // A sale with a dealId belongs to a customer PO — never ours to delete.
      const noDeal = (Array.isArray(locked) ? locked : []).filter((r) => r.dealId === null || r.dealId === undefined);
      if (noDeal.length === 0) continue;

      const [pointedAt] = await conn.query<RowDataPacket[]>(
        `SELECT DISTINCT salesRecordId FROM acc_documents WHERE salesRecordId IN (${marks(noDeal.length)})`,
        noDeal.map((r) => String(r.id))
      );
      const linked = new Set((Array.isArray(pointedAt) ? pointedAt : []).map((d) => String(d.salesRecordId)));
      const confirmed = noDeal.filter((r) => !linked.has(String(r.id)));
      if (confirmed.length === 0) continue;
      const confirmedIds = confirmed.map((r) => String(r.id));

      // The machines stay — their warranty and service history with them.
      const [unlinked] = await conn.query<ResultSetHeader>(
        `UPDATE customer_equipments SET salesRecordId = '' WHERE salesRecordId IN (${marks(confirmedIds.length)})`,
        confirmedIds
      );
      machinesUnlinked += Number(unlinked?.affectedRows) || 0;
      // Items and cost items by hand, then the sales: the FKs cascade only
      // where the database enforces them. The last statement still carries
      // dealId IS NULL — a guard at the statement itself.
      await conn.query(`DELETE FROM sales_record_items WHERE salesRecordId IN (${marks(confirmedIds.length)})`, confirmedIds);
      await conn.query(`DELETE FROM sale_cost_items WHERE salesRecordId IN (${marks(confirmedIds.length)})`, confirmedIds);
      await conn.query(`DELETE FROM sales_records WHERE id IN (${marks(confirmedIds.length)}) AND dealId IS NULL`, confirmedIds);

      deleted += confirmed.length;
      for (const r of confirmed) {
        totalSatang += signedDecimalToSatang(r.totalAmount);
        const day = String(r.saleDate ?? "");
        if (day) {
          if (firstDate === null || day < firstDate) firstDate = day;
          if (lastDate === null || day > lastDate) lastDate = day;
        }
      }
    }

    if (deleted > 0) {
      const days = firstDate && lastDate ? ` (วันที่ ${formatDisplayDate(firstDate)}–${formatDisplayDate(lastDate)})` : "";
      await writeAudit(conn, {
        ...actor,
        action: "sales.purge",
        documentId: null,
        docNo: null,
        detail: `ลบยอดขายที่กรอกเองบน Dashboard ${deleted} รายการ รวม ${formatSatang(totalSatang)} บาท${days} · เครื่องของลูกค้า ${machinesUnlinked} เครื่องเก็บไว้`,
      });
    }

    return { deleted, skipped: wanted.length - deleted, machinesUnlinked, totalAmount: satangToBaht(totalSatang) };
  });
}
