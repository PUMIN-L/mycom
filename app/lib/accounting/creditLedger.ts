import "server-only";
import type { RowDataPacket } from "mysql2";
import type { PoolConnection } from "mysql2/promise";
import { query } from "../db";

// What an invoice's issued credit notes took off it (step 8) — and the one
// writer of its cache (`creditedSatang` / `creditedVatSatang`): a full re-sum,
// never `+ amount`, like paidSatang.
//
// And what its issued DEBIT notes added to it (v64, the owner 2026-12-11: a
// debit note is added to the ORIGINAL invoice) — the mirror, with its own cache
// (`debitedSatang` / `debitedVatSatang`) and its own one writer,
// `recomputeDebitedTx`. What the invoice comes to now is
// total − credited + debited (netTotal.ts), and what it owes that less paid.
//
// Imports nothing of the module, so documents.ts (deleting a credit note) and
// creditNotes.ts can both use it without an import cycle. With `conn` the
// reads lock.

type Exec = Pick<PoolConnection, "query"> | null;

const num = (v: unknown) => Number(v) || 0;

/** The sum of one kind of issued note set against an invoice — locked FOR UPDATE when a connection is given. */
async function sumOfNotes(conn: Exec, invoiceId: string, docType: "CN" | "DN"): Promise<{ totalSatang: number; vatSatang: number; baseSatang: number }> {
  const sql = `SELECT COALESCE(SUM(totalSatang), 0) AS t, COALESCE(SUM(vatSatang), 0) AS v, COALESCE(SUM(vatBaseSatang), 0) AS b
       FROM acc_documents WHERE relatedDocId = ? AND docType = '${docType}' AND status = 'issued'${conn ? " FOR UPDATE" : ""}`;
  const [rows] = conn ? await conn.query<RowDataPacket[]>(sql, [invoiceId]) : await query<RowDataPacket[]>(sql, [invoiceId]);
  const r = rows[0];
  return { totalSatang: num(r?.t), vatSatang: num(r?.v), baseSatang: num(r?.b) };
}

export const creditedOf = (conn: Exec, invoiceId: string) => sumOfNotes(conn, invoiceId, "CN");

/** What an invoice's issued debit notes added to it (v64) — read like `creditedOf`: with `conn` it locks. */
export const debitedOf = (conn: Exec, invoiceId: string) => sumOfNotes(conn, invoiceId, "DN");

/** Re-sums what an invoice's issued credit notes took off it. The caller holds the invoice's lock. */
export async function recomputeCreditedTx(conn: Pick<PoolConnection, "query">, invoiceId: string): Promise<void> {
  const credited = await creditedOf(conn, invoiceId);
  await conn.query("UPDATE acc_documents SET creditedSatang = ?, creditedVatSatang = ? WHERE id = ?", [credited.totalSatang, credited.vatSatang, invoiceId]);
}

/**
 * Re-sums what an invoice's issued debit notes added to it — the ONE writer of `debitedSatang` / `debitedVatSatang`
 * (v64). A full re-sum, never `+ amount`. The caller holds the invoice's lock.
 */
export async function recomputeDebitedTx(conn: Pick<PoolConnection, "query">, invoiceId: string): Promise<void> {
  const debited = await debitedOf(conn, invoiceId);
  await conn.query("UPDATE acc_documents SET debitedSatang = ?, debitedVatSatang = ? WHERE id = ?", [debited.totalSatang, debited.vatSatang, invoiceId]);
}
