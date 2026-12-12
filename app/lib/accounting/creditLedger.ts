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
// `issuedDebitNotesOf` reads the notes themselves, with their lines, for many invoices at once — the withholding's
// pool (paymentRules.whtPoolOf) needs their service lines.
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

/** One issued debit note as the withholding's pool needs it: what it comes to, its VAT base and its lines (`whtPoolOf`). */
export interface IssuedDebitNote {
  totalSatang: number;
  vatBaseSatang: number;
  lines: { lineType: string; amountSatang: number }[];
}

/**
 * The issued debit notes of many invoices WITH their lines, by invoice — two reads however many invoices (the notes, then
 * their lines), and none at all for an empty list. An invoice without a debit note is simply not in the map. With `conn`
 * both reads lock: a debit note issued while the caller waited for the invoice's lock is seen with its lines (a plain
 * read inside a transaction would still be looking at the older snapshot).
 */
export async function issuedDebitNotesOf(conn: Exec, invoiceIds: readonly string[]): Promise<Map<string, IssuedDebitNote[]>> {
  const out = new Map<string, IssuedDebitNote[]>();
  if (invoiceIds.length === 0) return out;
  const lock = conn ? " FOR UPDATE" : "";
  const read = async (sql: string, params: string[]): Promise<RowDataPacket[]> => {
    const [rows] = conn ? await conn.query<RowDataPacket[]>(sql, params) : await query<RowDataPacket[]>(sql, params);
    return rows;
  };
  const marks = (n: number) => Array.from({ length: n }, () => "?").join(", ");
  const docs = await read(
    `SELECT id, relatedDocId, totalSatang, vatBaseSatang FROM acc_documents WHERE docType = 'DN' AND status = 'issued' AND relatedDocId IN (${marks(invoiceIds.length)})${lock}`,
    [...invoiceIds]
  );
  if (docs.length === 0) return out;
  const noteIds = docs.map((d) => String(d.id));
  const lines = await read(
    `SELECT documentId, lineType, amountSatang FROM acc_document_lines WHERE documentId IN (${marks(noteIds.length)}) ORDER BY documentId ASC, sortOrder ASC${lock}`,
    noteIds
  );
  const linesOf = new Map<string, IssuedDebitNote["lines"]>();
  for (const l of lines) {
    const key = String(l.documentId);
    linesOf.set(key, [...(linesOf.get(key) ?? []), { lineType: String(l.lineType ?? ""), amountSatang: num(l.amountSatang) }]);
  }
  for (const d of docs) {
    const key = String(d.relatedDocId);
    out.set(key, [...(out.get(key) ?? []), { totalSatang: num(d.totalSatang), vatBaseSatang: num(d.vatBaseSatang), lines: linesOf.get(String(d.id)) ?? [] }]);
  }
  return out;
}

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
