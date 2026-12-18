// "กำไรลดไปเท่าไหร่" of a credit note (ใบลดหนี้) on the commission screen (ARCHITECTURE.md §8h, the owner,
// 2026-12-18; schema v70) — pure, the same in the browser and on the server: the cost the commission counts for a
// sale, what a request is, what is wrong with a figure (in Thai), and the one line the PO's history keeps.
//
// A credit note's sale is ONE sales_records row with a NEGATIVE totalAmount (ex VAT) in the PO's deal. Until now the
// commission counted its FULL amount off the PO's profit, even when the goods came back and can be sold again. Its new
// column `creditProfitLoss` says how much profit the credit really took — from 0 up to the credit's amount, ex VAT, the
// same unit as every profit on that screen. NULL (never entered) means the full credit amount, exactly as before.
// Money in whole satang.

import { formatSatang, signedDecimalToSatang } from "./money";

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/**
 * The cost the commission counts for a sale. A CREDIT (a negative total) with a loss entered counts `total + loss`, so its
 * profit `total − cost` is exactly `−loss` — the stored cost and any cost rows of that sale (ค่าคอม rows included) are not
 * counted: the loss is the whole answer. Anything else counts its stored cost, and a loss on a sale that is not a credit is
 * ignored.
 */
export function creditCostSatang(totalSatang: number, storedCostSatang: number, lossSatang: number | null): number {
  return totalSatang < 0 && lossSatang !== null ? totalSatang + lossSatang : storedCostSatang;
}

/** `sales_records.creditProfitLoss` as the driver gives it → satang; NULL (or nothing at all) is null — "the full amount". */
export function lossSatangOfColumn(value: unknown): number | null {
  return value === null || value === undefined || value === "" ? null : signedDecimalToSatang(value);
}

export interface CreditLossEditInput {
  /** The credit note's sale — a delivery of the PO. */
  saleId: string;
  /** The loss as the sale stored it when the editor opened — null = blank. A change made meanwhile is refused, never overwritten. */
  expectedLossSatang: number | null;
  /** The new loss; null = back to the full amount. */
  lossSatang: number | null;
}

/** A figure that may be sent: null (blank) or a whole number of satang. Its range is judged by creditLossProblems. */
const isLoss = (v: unknown): v is number | null => v === null || (typeof v === "number" && Number.isSafeInteger(v));

/**
 * What the browser sent, reduced to its fields — null when it is not an edit at all. Never throws on odd JSON. Both figures
 * must be there (null is a figure: blank / "back to the full amount") — one left out is malformed, never read as "clear".
 */
export function cleanCreditLossEdit(body: unknown): CreditLossEditInput | null {
  try {
    if (!isRecord(body)) return null;
    const saleId = typeof body.saleId === "string" ? body.saleId.trim() : "";
    if (!saleId) return null;
    const { expectedLossSatang, lossSatang } = body;
    if (!isLoss(expectedLossSatang) || !isLoss(lossSatang)) return null;
    return { saleId, expectedLossSatang, lossSatang };
  } catch {
    return null;
  }
}

/** What is wrong with a loss, in Thai — nothing when it can be saved. `creditSatang` is the credit's amount, POSITIVE, ex VAT. */
export function creditLossProblems(lossSatang: number | null, creditSatang: number): string[] {
  if (lossSatang === null) return [];
  if (lossSatang < 0) return ["กำไรที่ลดต้องไม่ติดลบ"];
  if (lossSatang > creditSatang) return [`กำไรที่ลดต้องไม่เกินยอดใบลดหนี้ (${formatSatang(creditSatang)} บาท)`];
  return [];
}

export interface CreditLossChange {
  invoiceRef: string;
  /** The loss before / after — null = the full credit amount. */
  beforeSatang: number | null;
  afterSatang: number | null;
  /** The credit's amount, POSITIVE, ex VAT — what "เต็มจำนวน" is. */
  creditSatang: number;
}

/** A credit number is bounded by its column (255), but the history line stays short whatever it holds. */
const REF_MAX = 100;

/** The one line the PO's history keeps: "ใบลดหนี้ CN-001: กำไรที่ลด เต็มจำนวน 1,000.00 → 300.00". */
export function creditLossDetail(c: CreditLossChange): string {
  const ref = c.invoiceRef ? (c.invoiceRef.length > REF_MAX ? `${c.invoiceRef.slice(0, REF_MAX)}…` : c.invoiceRef) : "(ไม่มีเลขที่)";
  const side = (loss: number | null) => (loss === null ? `เต็มจำนวน ${formatSatang(c.creditSatang)}` : formatSatang(loss));
  return `ใบลดหนี้ ${ref}: กำไรที่ลด ${side(c.beforeSatang)} → ${side(c.afterSatang)}`;
}
