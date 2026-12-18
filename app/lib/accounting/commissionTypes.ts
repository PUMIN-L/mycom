// The commission program's shapes (ARCHITECTURE.md §8h) — pure, no server
// code: the server works them out (commissionData.ts, commissionReport.ts)
// and the browser draws them (the month screen, the Excel, the PDF).

import type { CommissionKind, CommissionPoResult, RateRules } from "./commission";
import type { OrderStatus } from "./orderRules";
import type { SellerProfile } from "./types";

/**
 * Where a PO stands. "month-cost-missing" (the owner, 2026-12-17) is a PO that would be "payable" but another PO of its
 * month has no cost typed — the ladder counts the month's running profit, so nothing of the month is paid until every
 * PO has its cost.
 */
export type CommissionStatus = "unassigned" | "not-delivered" | "cost-missing" | "awaiting-payment" | "payable" | "month-cost-missing" | "paid";

/** Where a PO stands, as the owner reads it. */
export const COMMISSION_STATUS_LABELS: Record<CommissionStatus, string> = {
  paid: "จ่ายแล้ว",
  payable: "จ่ายได้",
  "month-cost-missing": "รอต้นทุน PO อื่นในเดือนนี้",
  "awaiting-payment": "รอลูกค้าจ่าย",
  "not-delivered": "ยังส่งของไม่ครบ",
  "cost-missing": "ยังไม่กรอกต้นทุน",
  unassigned: "ยังไม่เลือกค่าคอมของใคร",
};

/** A live paid-out mark: what was LOCKED when it was paid (schema v60). */
export interface PayoutInfo {
  id: string;
  paidDate: string;
  profitSatang: number;
  fordSatang: number;
  torSatang: number;
  companySatang: number;
  createdBy: string;
}

export interface CommissionMonthRow extends CommissionPoResult {
  customerPoNo: string;
  buyerName: string;
  issueDate: string;
  status: string;
  orderStatus: OrderStatus;
  /** Its sales so far, ex VAT (a credit note negative). */
  salesSatang: number;
  /** The costs typed on them, the "ค่าคอมมิชชั่น" rows left out. */
  costSatang: number;
  /** The profit known so far — null when nothing is. */
  profitSatang: number | null;
  /** A delivery with something to charge has no cost typed yet. */
  costMissing: boolean;
  paidInFull: boolean;
  /** What its issued invoices still owe. */
  owedSatang: number;
  commissionStatus: CommissionStatus;
  /** Marked paid — what was locked then; null when it was not. */
  payout: PayoutInfo | null;
  /** Worked out now less what was paid — a change since (0 when not paid). */
  differenceFordSatang: number;
  differenceTorSatang: number;
  /**
   * Paid, but as it stands now it could not be (a refund, a cost taken away…) — why, by the PO's OWN status; else null.
   * Another PO of the month lacking its cost is not a reason: a payout made earlier is never flagged for it.
   */
  paidButNot: Exclude<CommissionStatus, "payable" | "month-cost-missing" | "paid"> | null;
}

export interface PersonTotals {
  /** Everything worked out for the month, as it stands now. */
  totalSatang: number;
  /** Marked paid — the amounts locked then. */
  paidSatang: number;
  /** On POs that may be paid now. */
  payableSatang: number;
  /** On the others — waiting for the customer, a delivery or a cost. */
  waitingSatang: number;
  /** On the paid ones: as it stands now less what was paid. */
  differenceSatang: number;
}

export interface CommissionTotals {
  ford: PersonTotals;
  tor: PersonTotals;
  companySatang: number;
  /** The profit the month counts (chosen POs, a loss as 0). */
  profitSatang: number;
  /** POs nobody chose yet. */
  unassigned: number;
  /** POs of the month whose cost is not all typed — no commission of the month is paid until this is 0. */
  costMissing: number;
}

export interface CommissionMonth {
  month: string;
  rateSet: { id: string | null; effectiveMonth: string; rules: RateRules };
  rows: CommissionMonthRow[];
  totals: CommissionTotals;
  /** Invoices of the month not delivered from a PO — no commission, but not lost from sight. */
  invoicesWithoutPo: number;
}

// ── What a PO's profit is made of (decision 12) ──────────────────────────────

export interface CostLine {
  /** The sale line (sales_record_items.id) — what the editor sets the cost of. */
  id: string;
  productName: string;
  qty: number;
  costSatang: number;
}

export interface OtherCost {
  /** The cost row (sale_cost_items.id). */
  id: string;
  costType: string;
  typeLabel: string;
  label: string;
  note: string;
  amountSatang: number;
  /** False for a "ค่าคอมมิชชั่น" row — shown, never deducted. */
  counted: boolean;
}

export interface DeliveryCosts {
  saleId: string;
  saleDate: string;
  invoiceRef: string;
  /** A credit note's sale — negative. */
  credit: boolean;
  /** A debit note's sale — positive, in the PO's deal; its cost starts at 0 and is never "waiting for cost". */
  debit: boolean;
  salesSatang: number;
  /** The cost the commission counts. A credit note with a loss typed counts total + loss (its profit is then −loss) — see creditLossRules.ts. */
  costSatang: number;
  /** salesSatang − costSatang: the profit the commission counts for this delivery. */
  profitSatang: number;
  costMissing: boolean;
  /** The cost as the sale stores it (ค่าคอม rows included) — an edit checks nobody changed it meanwhile. */
  storedCostSatang: number;
  /**
   * A credit note's "กำไรลดไปเท่าไหร่" as stored (schema v70, the owner 2026-12-18): how much profit it really took, 0 .. its
   * amount, ex VAT — the credit editor checks nobody changed it meanwhile. Null when it is blank (the full credit amount comes
   * off the profit, as before) and for any sale that is not a credit note.
   */
  creditLossSatang: number | null;
  items: CostLine[];
  costs: OtherCost[];
}

export interface PoCosts {
  poId: string;
  customerPoNo: string;
  deliveries: DeliveryCosts[];
  /** What the commission counts — a delivery with no cost yet left out (its sales apart). */
  totals: { salesSatang: number; costSatang: number; profitSatang: number; notCountedSatang: number; waitingCostSalesSatang: number };
}

// ── The payout summary (the PDF) ─────────────────────────────────────────────

/** One live paid-out mark, with its PO — the amounts as they were locked. */
export interface PayoutReportRow {
  /** The mark's id. */
  id: string;
  salesOrderId: string;
  customerPoNo: string;
  buyerName: string;
  /** The PO's date. */
  issueDate: string;
  kind: CommissionKind | null;
  profitSatang: number;
  ladderFromSatang: number | null;
  ladderToSatang: number | null;
  fordSatang: number;
  torSatang: number;
  companySatang: number;
  rateSetId: string | null;
  paidDate: string;
  createdBy: string;
  /** As its month stands now, it is worked out differently (or could not be paid). */
  changedSince: boolean;
}

export interface PayoutRateSet {
  id: string | null;
  effectiveMonth: string;
  rules: RateRules;
}

export interface PayoutReport {
  /** The paid dates, "YYYY-MM-DD", both included. */
  from: string;
  to: string;
  rows: PayoutReportRow[];
  /** The rate sets the marks were worked out with. */
  rateSets: PayoutRateSet[];
  /** How many rows changed since they were paid. */
  changedSince: number;
  seller: SellerProfile;
  exportedBy: string;
  exportedAt: string;
  /** Each PO's costs by its id — only when asked for. */
  costs?: Record<string, PoCosts>;
}
