import type { RowDataPacket } from "mysql2";
import { query } from "./db";

// What still points at a customer, a company or a salesperson — the same
// tables their DELETE routes refuse on, counted, so /customers can say in the
// delete dialog WHY a record cannot go ("เครื่องมือ 2 เครื่อง, ใบ Job 1 ใบ")
// before the admin presses ลบ, instead of a bare "ลบไม่สำเร็จ" after.
//
// Read-only. The DELETE routes stay the authority: they check again at the
// moment of deleting, so a link added between this count and the click is
// still refused there.
//
// ACCOUNTING DOCUMENTS (the owner): a record that still has any cannot be
// deleted, whatever their status — a draft or a void one keeps it too. The
// document keeps the buyer's name, but its links (the buyer's usual
// withholding, the company in the dashboard's top customers, the customer the
// machines are registered to when a draft is issued, the ผู้ขาย read live)
// would point at nobody, and no foreign key stops it. They are counted per
// type (flat numbers, see AccountingDocCounts); `signerId` is NOT a link — the
// document keeps its own copy of the signer's name and picture.

/** The accounting documents (`acc_documents`) that name the record, per type. */
export interface AccountingDocCounts {
  /** INV */
  invoices: number;
  /** SO — the customer's PO */
  salesOrders: number;
  /** BN */
  billingNotes: number;
  /** RE */
  receipts: number;
  /** CN */
  creditNotes: number;
  /** DN */
  debitNotes: number;
  /** Any other docType, so a type added later still blocks with a reason. */
  otherAccountingDocs: number;
}

export interface CustomerLinkCounts extends AccountingDocCounts {
  /** customer_equipments — no FK; deleting would orphan the machines. */
  equipments: number;
  /** sales_records — no FK; the sales history would name nobody. */
  salesRecords: number;
  /** service_schedules (customer-scoped follow-up calls), every status — ON
   *  DELETE CASCADE, so deleting would silently wipe the call history. */
  callSchedules: number;
  /** How many of `callSchedules` are done, and how many cancelled. The rest
   *  are still to be made: /crm/alerts lists only those (less the snoozed). */
  callsCompleted: number;
  callsCancelled: number;
  /** service_jobs — read the customer's name live, no FK. */
  serviceJobs: number;
  /** service_job_contacts (v71) — the sheets this customer is listed on as an
   *  ADDITIONAL contact; the sheet reads their name and phone live, no FK. */
  serviceJobContacts: number;
}

export interface CompanyLinkCounts extends AccountingDocCounts {
  customers: number;
  serviceJobs: number;
}

export interface SalespersonLinkCounts extends AccountingDocCounts {
  salesRecords: number;
}

/** COUNT(*) comes back as a number or, for BIGINT, a string. */
function countOf(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

async function firstRow(sql: string, params: unknown[]): Promise<Record<string, unknown>> {
  const [rows] = await query<RowDataPacket[]>(sql, params);
  return (rows[0] as Record<string, unknown> | undefined) ?? {};
}

// A Map, not an object: a docType read from the database is never looked up
// among Object.prototype's own names.
const ACCOUNTING_TYPE_KEY = new Map<string, Exclude<keyof AccountingDocCounts, "otherAccountingDocs">>([
  ["INV", "invoices"],
  ["SO", "salesOrders"],
  ["BN", "billingNotes"],
  ["RE", "receipts"],
  ["CN", "creditNotes"],
  ["DN", "debitNotes"],
]);

/**
 * The accounting documents of one record, per type. `sql` is the whole query —
 * `SELECT docType, COUNT(*) AS n FROM acc_documents WHERE <column> = ? GROUP BY
 * docType` — written out in each caller, so the column it checks stays where
 * deleteBlockers.test.ts compares it with the DELETE route's own check.
 */
async function accountingDocCounts(sql: string, id: string): Promise<AccountingDocCounts> {
  const counts: AccountingDocCounts = {
    invoices: 0,
    salesOrders: 0,
    billingNotes: 0,
    receipts: 0,
    creditNotes: 0,
    debitNotes: 0,
    otherAccountingDocs: 0,
  };
  const [rows] = await query<RowDataPacket[]>(sql, [id]);
  for (const row of rows) {
    counts[ACCOUNTING_TYPE_KEY.get(String(row.docType)) ?? "otherAccountingDocs"] += countOf(row.n);
  }
  return counts;
}

export async function customerLinkCounts(id: string): Promise<CustomerLinkCounts> {
  // The calls are read once for all three of their counts, as a one-row table.
  const [row, accounting] = await Promise.all([
    firstRow(
      `SELECT
       (SELECT COUNT(*) FROM customer_equipments WHERE customerId = ?) AS equipments,
       (SELECT COUNT(*) FROM sales_records WHERE customerId = ?) AS salesRecords,
       (SELECT COUNT(*) FROM service_jobs WHERE customerId = ?) AS serviceJobs,
       (SELECT COUNT(*) FROM service_job_contacts WHERE customerId = ?) AS serviceJobContacts,
       calls.callSchedules, calls.callsCompleted, calls.callsCancelled
       FROM (SELECT COUNT(*) AS callSchedules,
                    SUM(status = 'completed') AS callsCompleted,
                    SUM(status = 'cancelled') AS callsCancelled
               FROM service_schedules WHERE customerId = ?) AS calls`,
      [id, id, id, id, id]
    ),
    accountingDocCounts("SELECT docType, COUNT(*) AS n FROM acc_documents WHERE customerId = ? GROUP BY docType", id),
  ]);
  return {
    equipments: countOf(row.equipments),
    salesRecords: countOf(row.salesRecords),
    callSchedules: countOf(row.callSchedules),
    callsCompleted: countOf(row.callsCompleted),
    callsCancelled: countOf(row.callsCancelled),
    serviceJobs: countOf(row.serviceJobs),
    serviceJobContacts: countOf(row.serviceJobContacts),
    ...accounting,
  };
}

export async function companyLinkCounts(id: string): Promise<CompanyLinkCounts> {
  const [row, accounting] = await Promise.all([
    firstRow(
      `SELECT
       (SELECT COUNT(*) FROM customers WHERE companyId = ?) AS customers,
       (SELECT COUNT(*) FROM service_jobs WHERE companyId = ?) AS serviceJobs`,
      [id, id]
    ),
    accountingDocCounts("SELECT docType, COUNT(*) AS n FROM acc_documents WHERE companyId = ? GROUP BY docType", id),
  ]);
  return { customers: countOf(row.customers), serviceJobs: countOf(row.serviceJobs), ...accounting };
}

export async function salespersonLinkCounts(id: string): Promise<SalespersonLinkCounts> {
  const [row, accounting] = await Promise.all([
    firstRow("SELECT (SELECT COUNT(*) FROM sales_records WHERE salespersonId = ?) AS salesRecords", [id]),
    accountingDocCounts("SELECT docType, COUNT(*) AS n FROM acc_documents WHERE salespersonId = ? GROUP BY docType", id),
  ]);
  return { salesRecords: countOf(row.salesRecords), ...accounting };
}
