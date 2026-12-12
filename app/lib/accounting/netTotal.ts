// What an invoice comes to NOW, written once as SQL — pure, no imports (v64, ARCHITECTURE.md §8g).
//
// The owner decided (2026-12-11) that a debit note (ใบเพิ่มหนี้) is added to the ORIGINAL invoice, as a credit
// note is taken off it: the invoice keeps both sums (`creditedSatang` / `creditedVatSatang`, `debitedSatang` /
// `debitedVatSatang`), and what it comes to is
//
//   its own total − what its credit notes took off + what its debit notes added
//
// and what it OWES is that less what was paid. Every query that asks "does it still owe?" or "was it paid too
// much?" builds the figure from these four functions instead of writing `totalSatang - creditedSatang` by hand —
// so a place cannot be forgotten when the figure changes again. `p` is a table alias WITH its dot ("i."), or ""
// for an unaliased table.

/** An invoice's total as it stands now: its own, less its credit notes, plus its debit notes. */
export const netTotalSql = (p = "") => `(${p}totalSatang - ${p}creditedSatang + ${p}debitedSatang)`;

/** …and its VAT. */
export const netVatSql = (p = "") => `(${p}vatSatang - ${p}creditedVatSatang + ${p}debitedVatSatang)`;

/** It still owes something. */
export const owingSql = (p = "") => `${p}paidSatang < ${netTotalSql(p)}`;

/** It was paid more than it now comes to (money to hand back). */
export const overpaidSql = (p = "") => `${p}paidSatang > ${netTotalSql(p)}`;
