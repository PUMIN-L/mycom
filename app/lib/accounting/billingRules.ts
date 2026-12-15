// Billing notes (ใบวางบิล, docType BN) — pure, shared by the pages and the API
// (step 7, ARCHITECTURE.md §8g).
//
// A billing note lists one customer's open invoices for them to pay together
// (within its credit — เครดิต N วัน, due on issue date + N). It is not a tax document. Money received
// against it is spread over its invoices, oldest first: one payment row per
// invoice (each invoice owes less), all under ONE receipt — two when goods and
// services are mixed, since the services' receipt is the tax invoice and the
// goods' is not.
//
// A note may instead be of TYPED ITEMS, with no invoice (owner, 2026-12-08) — a statement
// only (แจ้งยอด): see `typedBillingInputOf` and `typedBillingNoteChanges` below.
import { daysBetweenDateStrings, isValidDateString } from "../dateFormat";
import {
  BUYER_TAX_ID_NEEDED,
  INVOICE_LIMITS,
  cleanInvoiceInput,
  dueDateOf,
  invoiceProblems,
  missingBuyerTaxId,
  type InvoiceInput,
  type InvoiceProblems,
} from "./invoiceRules";
import { allocateProportionally, type PriceMode } from "./money";
import { receiptVatSatang, suggestedWhtSatang } from "./paymentRules";

export interface BillingNoteInput {
  /** The customer — the record when linked ("" when typed by hand: matched by name). */
  companyId: string;
  buyerName: string;
  invoiceIds: string[];
  issueDate: string;
  /** เครดิต: whole days from the issue date to the due date (0–365). The due date is the server's own sum. */
  creditDays: number;
  note: string;
  /**
   * ผู้ขาย (owner, 2026-12-08: chosen on the form): a salesperson's id, "" for
   * none. Not given (null / absent) = the latest invoice's, as notes were made before.
   */
  salespersonId?: string | null;
}

export const BILLING_LIMITS = { invoices: 100, note: 1000, voidReason: 300, creditDays: 365 } as const;

const text = (v: unknown, max: number) => (typeof v === "string" || typeof v === "number" ? String(v) : "").trim().slice(0, max);

/** The credit as whole days: none (or empty) is 0; text that is not a number stays out of range, to be refused. */
const creditDaysOf = (v: unknown): number => {
  if (v === undefined || v === null || (typeof v === "string" && !v.trim())) return 0;
  if (typeof v !== "string" && typeof v !== "number") return -1;
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n) : -1;
};

/**
 * The note's text — typed when the note is made, edited later. Kept one
 * character past the limit so the check can say "too long" instead of cutting it silently.
 */
export const cleanBillingNoteText = (v: unknown): string => text(v, BILLING_LIMITS.note + 1);

/** What is wrong with a note's text, in Thai — an empty one (the note taken off) is fine. */
export const billingNoteTextProblem = (note: string): string | null =>
  note.length > BILLING_LIMITS.note ? `หมายเหตุยาวเกิน ${BILLING_LIMITS.note} ตัวอักษร` : null;

export function cleanBillingNoteInput(raw: unknown): BillingNoteInput {
  const b = (raw ?? {}) as Record<string, unknown>;
  const ids = Array.isArray(b.invoiceIds) ? b.invoiceIds : [];
  return {
    companyId: text(b.companyId, 255),
    buyerName: text(b.buyerName, 255),
    // Each invoice once, in the order given.
    invoiceIds: [...new Set(ids.map((id) => text(id, 36)).filter(Boolean))].slice(0, BILLING_LIMITS.invoices + 1),
    issueDate: text(b.issueDate, 10),
    creditDays: creditDaysOf(b.creditDays),
    note: cleanBillingNoteText(b.note),
    salespersonId: b.salespersonId === undefined || b.salespersonId === null ? null : text(b.salespersonId, 64),
  };
}

/**
 * The ผู้ขาย a new note starts with: the salesperson on the LATEST of the
 * invoices picked (by date; the first of a tie, in the order given — the
 * invoice the server takes the customer from). None picked, or none on it, is "".
 */
export function defaultBillingSalespersonId(invoices: readonly { issueDate: string; salespersonId?: string | null }[]): string {
  const latest = [...invoices].sort((a, b) => String(b.issueDate).localeCompare(String(a.issueDate)))[0];
  return latest?.salespersonId ? String(latest.salespersonId) : "";
}

export type BillingNoteProblems = Partial<Record<keyof BillingNoteInput, string>>;

export function billingNoteProblems(input: BillingNoteInput): BillingNoteProblems {
  const p: BillingNoteProblems = {};
  if (!input.companyId && !input.buyerName) p.buyerName = "กรุณาเลือกลูกค้า";
  if (input.invoiceIds.length === 0) p.invoiceIds = "กรุณาเลือกใบแจ้งหนี้อย่างน้อย 1 ใบ";
  else if (input.invoiceIds.length > BILLING_LIMITS.invoices) p.invoiceIds = `ใบวางบิลหนึ่งใบมีได้ไม่เกิน ${BILLING_LIMITS.invoices} ใบแจ้งหนี้`;
  if (!isValidDateString(input.issueDate)) p.issueDate = "กรุณาเลือกวันที่วางบิล";
  if (!Number.isInteger(input.creditDays) || input.creditDays < 0 || input.creditDays > BILLING_LIMITS.creditDays) {
    p.creditDays = `เครดิตต้องอยู่ระหว่าง 0–${BILLING_LIMITS.creditDays} วัน`;
  }
  const noteProblem = billingNoteTextProblem(input.note);
  if (noteProblem) p.note = noteProblem;
  return p;
}

export const firstBillingProblem = (p: BillingNoteProblems) =>
  (["buyerName", "invoiceIds", "issueDate", "creditDays", "note"] as const).map((k) => p[k]).find(Boolean) ?? null;

// ── Editing a note (owner, 2026-12-08: "แก้ได้ทุกอย่างจนกว่าจะรับเงิน") ──────────

/** The parts of a note an edit can touch, as the form sees them — before and after. */
export interface BillingNoteEditState {
  companyId: string;
  /** The customer's name — only looked at for one typed by hand (no record). */
  buyerName: string;
  /** In the note's order: it is the order money is spread over them. */
  invoiceIds: string[];
  issueDate: string;
  creditDays: number;
  /** "" for none. */
  salespersonId: string;
  note: string;
}

export interface BillingNoteEditChanges {
  customer: boolean;
  invoices: boolean;
  issueDate: boolean;
  creditDays: boolean;
  salesperson: boolean;
  note: boolean;
}

const nameKey = (name: string) => name.trim().toLowerCase();

/**
 * What an edit changes. The customer is the record when there is one (the
 * printed name is not compared then — it is taken from the invoices again);
 * one typed by hand is known by its name, in any case and with any spaces
 * around it. The invoices differ when the lists do, ORDER included.
 */
export function billingNoteEditChanges(before: BillingNoteEditState, after: BillingNoteEditState): BillingNoteEditChanges {
  const sameCustomer = before.companyId || after.companyId ? before.companyId === after.companyId : nameKey(before.buyerName) === nameKey(after.buyerName);
  return {
    customer: !sameCustomer,
    invoices: before.invoiceIds.length !== after.invoiceIds.length || before.invoiceIds.some((id, i) => id !== after.invoiceIds[i]),
    issueDate: before.issueDate !== after.issueDate,
    creditDays: before.creditDays !== after.creditDays,
    salesperson: before.salespersonId !== after.salespersonId,
    note: before.note !== after.note,
  };
}

/**
 * Once money is received against a note the customer, the invoices, the date and
 * the credit are what that money was taken against — an edit of them is refused.
 * The ผู้ขาย and the text stay open.
 */
export const billingEditBlockedByPayment = (c: BillingNoteEditChanges): boolean => c.customer || c.invoices || c.issueDate || c.creditDays;

export const billingEditChanged = (c: BillingNoteEditChanges | TypedBillingNoteChanges): boolean => Object.values(c).some(Boolean);

// ── A note of typed items (owner, 2026-12-08: "ใบวางบิลสร้างใหม่เองได้โดยที่ไม่ต้องมีใบแจ้งหนี้ค้างชำระ") ──
//
// A statement only (แจ้งยอด): its items are typed as an invoice's, but it is no
// receivable and no sale, and carries nothing an invoice carries beyond its money.

/** "invoices": lists a customer's open invoices (acc_billing_items). "items": its own typed lines (acc_document_lines). */
export type BillingNoteKind = "invoices" | "items";

/**
 * The invoice input with everything a note of typed items does not carry forced
 * off — no tax-invoice tick, customer PO no., project name, PO link or deposit,
 * and on each line no machine, serials, warranty or PO line. A copy: the input is not changed.
 * Every line has a withholding rate of its own (owner, 2026-12-08): none given is 0 (ไม่หัก); a
 * NaN stays, for `typedBillingProblems` to name.
 */
export function typedBillingInputOf(input: InvoiceInput): InvoiceInput {
  return {
    ...input,
    isTaxInvoice: false,
    customerPoNo: "",
    projectName: "",
    salesOrderId: "",
    depositSatang: 0,
    lines: input.lines.map((l) => ({ ...l, isMachine: false, serials: "", warrantyMonths: null, sourceLineId: "", whtPercent: l.whtPercent ?? 0 })),
  };
}

// ── The withholding of each line (owner, 2026-12-08: "หักภาษี ณ ที่จ่าย — เลือก % ทีละรายการ") ──
//
// On a note of typed items EACH LINE has its own rate, chosen from ไม่หัก / 1 % / 2 % / 3 % / 5 % (a
// customer's own usual rate, such as 1.5, is offered too). A note of invoices is unchanged: its lines come
// from the invoices and keep the rule of the payment dialog (the customer's rate on the services).

/** The rates the editor offers on every line — 0 is ไม่หัก. */
export const WHT_LINE_RATES = [0, 1, 2, 3, 5] as const;

/** A line's rate as the body gave it: none (missing, empty, null) is 0; a number or numeric text as it is; anything else NaN, so the rules name it. */
const whtPercentOf = (v: unknown): number => {
  if (v === undefined || v === null || (typeof v === "string" && v.trim() === "")) return 0;
  if (typeof v !== "number" && typeof v !== "string") return NaN;
  return Number(v);
};

/**
 * A note of typed items as the routes read the body: the invoice's own cleaning, what a note does not
 * carry forced off, and each line's withholding rate read from its own raw line. An invoice's cleaning
 * (`cleanInvoiceInput`) gives its lines no rate.
 */
export function cleanTypedBillingInput(raw: unknown): InvoiceInput {
  const body = (raw ?? {}) as Record<string, unknown>;
  const rawLines: unknown[] = Array.isArray(body.lines) ? body.lines.slice(0, INVOICE_LIMITS.lines + 1) : [];
  const typed = typedBillingInputOf(cleanInvoiceInput(raw));
  return {
    ...typed,
    lines: typed.lines.map((l, i) => {
      const rawLine = rawLines[i];
      return { ...l, whtPercent: whtPercentOf(rawLine && typeof rawLine === "object" ? (rawLine as Record<string, unknown>).whtPercent : undefined) };
    }),
  };
}

/** A rate the server accepts: a number from 0 to 100 with at most two decimals. */
const isWhtRate = (rate: number): boolean => Number.isFinite(rate) && rate >= 0 && rate <= 100 && Math.abs(Math.round(rate * 100) - rate * 100) < 1e-6;

/**
 * What is wrong with a note of typed items: the invoice's own rules, the customer's tax id — or the tick that says they
 * have none (it is issued the moment it is made, so it needs one of the two; said under the tax id field; v67) — and each
 * line's withholding rate (said under the line).
 *
 * `requireTaxId: false` leaves the tax id out: for a note an invoice has been made from, whose customer part is locked —
 * only its ผู้ขาย and หมายเหตุ may change, and an old note made without one must still be able to change those (v67).
 * Default true: making a note, and editing one whose customer part is still open.
 */
export function typedBillingProblems(input: InvoiceInput, vatRate: number, opts: { requireTaxId?: boolean } = {}): InvoiceProblems {
  const p = invoiceProblems(input, vatRate);
  if (opts.requireTaxId !== false && missingBuyerTaxId(input)) p.fields.buyerTaxId = BUYER_TAX_ID_NEEDED;
  input.lines.forEach((line, i) => {
    if (!isWhtRate(line.whtPercent ?? 0)) p.lines[i] = { ...p.lines[i], whtPercent: "หัก ณ ที่จ่ายไม่ถูกต้อง" };
  });
  const first = Object.values(p.fields).find(Boolean) ?? Object.values(p.lines).flatMap((l) => Object.values(l)).find(Boolean) ?? null;
  return { ...p, first };
}

/**
 * The withholding of a note whose lines each have a rate: every line's share of the VAT base (as
 * `serviceBaseSatang` shares it — by the lines' amounts), added up PER RATE, then each rate's share
 * withheld as the payment dialog suggests (`suggestedWhtSatang`: the billed share of what is owed, half
 * up at the satang). With billed = net — the editor's case — it is round(base × rate ÷ 100) for each
 * rate. A rate that is not a positive number withholds nothing.
 */
export function lineWhtSatang(
  lines: readonly { amountSatang: number; whtPercent: number }[],
  vatBaseSatang: number,
  billedSatang: number,
  netSatang: number
): number {
  if (lines.length === 0 || !(vatBaseSatang > 0)) return 0;
  const shares = allocateProportionally(lines.map((l) => l.amountSatang), vatBaseSatang);
  const baseOfRate = new Map<number, number>();
  lines.forEach((l, i) => {
    const rate = Number(l.whtPercent);
    if (rate > 0) baseOfRate.set(rate, (baseOfRate.get(rate) ?? 0) + shares[i]);
  });
  let total = 0;
  for (const [rate, base] of baseOfRate) total += suggestedWhtSatang(billedSatang, netSatang, base, rate);
  return total;
}

/** A note of typed items as the editor sees it — before and after an edit. */
export interface TypedBillingState {
  companyId: string;
  customerId: string;
  buyerName: string;
  buyerAddress: string;
  buyerTaxId: string;
  /** The customer has no tax id (v67) — ticked instead of a number. */
  buyerNoTaxId: boolean;
  buyerBranch: string;
  issueDate: string;
  creditDays: number;
  /** "" for none. */
  salespersonId: string;
  priceMode: PriceMode;
  discountSatang: number;
  note: string;
  /** In the order they print. */
  lines: {
    lineType: string;
    productId: string;
    name: string;
    /** The description printed under the name ("" = none) — a change of it alone is a change of the lines. */
    description: string;
    qty: number;
    unit: string;
    unitPriceSatang: number;
    discountSatang: number;
    /** The line's own withholding rate (0 = ไม่หัก). */
    whtPercent: number;
  }[];
}

export type TypedBillingNoteChanges = {
  customer: boolean;
  issueDate: boolean;
  creditDays: boolean;
  salesperson: boolean;
  priceMode: boolean;
  discount: boolean;
  lines: boolean;
  note: boolean;
};

/**
 * Once an invoice has been made from a note of typed items (owner, 2026-12-08), the invoice was made
 * from what the note says — only the ผู้ขาย and the หมายเหตุ may still change. True when an edit
 * changes anything OTHER than those two (a part added to `TypedBillingNoteChanges` later is locked by default).
 */
export const typedBillingLockedChange = (c: TypedBillingNoteChanges): boolean =>
  Object.entries(c).some(([part, changed]) => changed && part !== "salesperson" && part !== "note");

/**
 * What an edit of a note of typed items changes. Any of the seven customer fields (the "no tax id" tick, v67, included)
 * is a change of the customer; the lines differ when the lists do — a field of
 * any line (its description too; qty and the withholding rate compared as numbers: the database's "2.00" is 2), or their ORDER.
 */
export function typedBillingNoteChanges(before: TypedBillingState, after: TypedBillingState): TypedBillingNoteChanges {
  const lineSame = (a: TypedBillingState["lines"][number], b: TypedBillingState["lines"][number]) =>
    a.lineType === b.lineType &&
    a.productId === b.productId &&
    a.name === b.name &&
    a.description === b.description &&
    Number(a.qty) === Number(b.qty) &&
    a.unit === b.unit &&
    a.unitPriceSatang === b.unitPriceSatang &&
    a.discountSatang === b.discountSatang &&
    (Number(a.whtPercent) || 0) === (Number(b.whtPercent) || 0);
  return {
    customer:
      before.companyId !== after.companyId ||
      before.customerId !== after.customerId ||
      before.buyerName !== after.buyerName ||
      before.buyerAddress !== after.buyerAddress ||
      before.buyerTaxId !== after.buyerTaxId ||
      before.buyerNoTaxId !== after.buyerNoTaxId ||
      before.buyerBranch !== after.buyerBranch,
    issueDate: before.issueDate !== after.issueDate,
    creditDays: before.creditDays !== after.creditDays,
    salesperson: before.salespersonId !== after.salespersonId,
    priceMode: before.priceMode !== after.priceMode,
    discount: before.discountSatang !== after.discountSatang,
    lines: before.lines.length !== after.lines.length || before.lines.some((l, i) => !lineSame(l, after.lines[i])),
    note: before.note !== after.note,
  };
}

/**
 * The credit a new note starts with: the MOST COMMON credit among the invoices
 * picked, a tie going to the larger; none picked is 0. The admin may type over it.
 */
export function defaultBillingCreditDays(invoices: readonly { creditDays: number }[]): number {
  const counts = new Map<number, number>();
  for (const inv of invoices) {
    const d = Number.isFinite(Number(inv.creditDays)) ? Math.max(0, Math.round(Number(inv.creditDays))) : 0;
    counts.set(d, (counts.get(d) ?? 0) + 1);
  }
  let best = 0;
  let bestCount = 0;
  for (const [days, count] of counts) {
    if (count > bestCount || (count === bestCount && days > best)) {
      best = days;
      bestCount = count;
    }
  }
  return best;
}

/**
 * The เครดิต and ครบกำหนด a paper prints. A note made since this version has
 * both stored. An OLD one (credit 0 and a date typed as นัดชำระ) reads as the
 * days between its issue date and that date. With neither, nothing to print.
 */
export function billingCreditOf(note: { issueDate: string; dueDate: string | null; creditDays: number }): { days: number | null; dueDate: string | null } {
  const stored = Number(note.creditDays) > 0 ? Math.round(Number(note.creditDays)) : 0;
  const dueDate = note.dueDate && isValidDateString(note.dueDate) ? note.dueDate : stored > 0 ? dueDateOf(note.issueDate, stored) : null;
  if (!dueDate) return { days: null, dueDate: null };
  return { days: stored > 0 ? stored : Math.max(0, daysBetweenDateStrings(note.issueDate, dueDate) ?? 0), dueDate };
}

// ── Money received against a billing note ───────────────────────────────────

/** One of a billing note's invoices, as it stands when the money comes in. */
export interface BilledInvoice {
  id: string;
  totalSatang: number;
  vatSatang: number;
  /** Received on it so far, and the VAT those payments declared. */
  paidSatang: number;
  vatPaidSatang: number;
  /** Its services before VAT — the withholding base. */
  serviceBaseSatang: number;
  /** Its receipt is the tax invoice (services only: VAT falls due on payment). */
  receiptIsTaxInvoice: boolean;
}

export interface BillingShare {
  invoiceId: string;
  amountSatang: number;
  whtSatang: number;
  feeSatang: number;
  /** Its share of its invoice's VAT (the settling payment takes what is left). */
  vatSatang: number;
  receiptIsTaxInvoice: boolean;
}

const owedOf = (inv: BilledInvoice) => Math.max(0, inv.totalSatang - inv.paidSatang);

/** What the billing note's invoices still owe, all together. */
export const billedOutstandingSatang = (invoices: readonly BilledInvoice[]) => invoices.reduce((s, i) => s + owedOf(i), 0);

/**
 * `amountSatang` spread over the invoices in their order (the oldest first),
 * each taking what it still owes; the withholding spread by each share's
 * services (by amount when nothing is a service — what the customer withheld
 * is what they withheld), the bank fee by amount. Each share adds up exactly.
 */
export function spreadBillingPayment(
  invoices: readonly BilledInvoice[],
  pay: { amountSatang: number; whtSatang: number; feeSatang: number }
): BillingShare[] {
  let left = Math.max(0, pay.amountSatang);
  const taken = invoices
    .map((inv) => {
      const amount = Math.min(owedOf(inv), left);
      left -= amount;
      return { inv, amount };
    })
    .filter((t) => t.amount > 0);
  const amounts = taken.map((t) => t.amount);
  // 1% stands for any rate: only the proportions matter.
  const serviceWeights = taken.map((t) => suggestedWhtSatang(t.amount, t.inv.totalSatang, t.inv.serviceBaseSatang, 100));
  const whtWeights = serviceWeights.some((w) => w > 0) ? serviceWeights : amounts;
  const wht = allocateProportionally(whtWeights, Math.max(0, pay.whtSatang));
  const fee = allocateProportionally(amounts, Math.max(0, pay.feeSatang));
  return taken.map((t, i) => ({
    invoiceId: t.inv.id,
    amountSatang: t.amount,
    whtSatang: wht[i],
    feeSatang: fee[i],
    vatSatang: receiptVatSatang(t.amount, t.inv, { paidSatang: t.inv.paidSatang, vatSatang: t.inv.vatPaidSatang }),
    receiptIsTaxInvoice: t.inv.receiptIsTaxInvoice,
  }));
}

/** The withholding to suggest for paying `amountSatang` at `whtPercent` — each invoice's services, as they are paid. */
export function suggestedBillingWhtSatang(invoices: readonly BilledInvoice[], amountSatang: number, whtPercent: number): number {
  return spreadBillingPayment(invoices, { amountSatang, whtSatang: 0, feeSatang: 0 }).reduce((sum, s) => {
    const inv = invoices.find((i) => i.id === s.invoiceId)!;
    return sum + suggestedWhtSatang(s.amountSatang, inv.totalSatang, inv.serviceBaseSatang, whtPercent);
  }, 0);
}

// ── Where a billing note stands ─────────────────────────────────────────────

export type BillingStatus = "open" | "partial" | "paid" | "cancelled" | "statement";

export const BILLING_STATUS_LABELS: Record<BillingStatus, string> = {
  open: "รอชำระ",
  partial: "ชำระบางส่วน",
  paid: "ชำระครบ",
  cancelled: "ยกเลิก",
  statement: "แจ้งยอด",
};

export const BILLING_STATUS_STYLES: Record<BillingStatus, string> = {
  open: "bg-orange-50 text-orange-600",
  partial: "bg-sky-50 text-sky-700",
  paid: "bg-green-50 text-green-700",
  cancelled: "bg-gray-100 text-gray-500",
  statement: "bg-violet-50 text-violet-700",
};

/**
 * From its invoices as they are now — paid on the billing note or directly:
 * every one settled → ชำระครบ; something received → บางส่วน. A note of typed
 * items with no invoice has nothing to pay: แจ้งยอด (a cancelled one is still ยกเลิก). Once
 * an invoice has been issued from it (owner, 2026-12-08: money is received through that
 * invoice) the caller gives that invoice here and the note follows its money, exactly as a
 * note of invoices does.
 */
export function billingStatusOf(
  note: { status: string; kind?: BillingNoteKind },
  invoices: readonly { totalSatang: number; paidSatang: number; billedSatang: number }[]
): BillingStatus {
  if (note.status === "void") return "cancelled";
  if (note.kind === "items" && invoices.length === 0) return "statement";
  if (invoices.length > 0 && invoices.every((i) => i.paidSatang >= i.totalSatang)) return "paid";
  // Anything received since it was billed (what it owed then, less what it owes now).
  return invoices.some((i) => i.billedSatang - Math.max(0, i.totalSatang - i.paidSatang) > 0) ? "partial" : "open";
}
