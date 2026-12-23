// The rules of an invoice — pure, shared by the editor (said under each field)
// and the API (which refuses the same things, in the same words).
import { addDaysToDateString, isValidDateString } from "../dateFormat";
import { normalizeBranchCode } from "../thaiTaxId";
import { MAX_AMOUNT_SATANG, computeTotals, lineGrossSatang, type DocTotals, type PriceMode } from "./money";

export type LineType = "goods" | "service";

export interface DocLineInput {
  lineType: LineType;
  /** A catalog product's id, or "" for a line typed by hand. */
  productId: string;
  name: string;
  /**
   * The item's description — printed on its own lines under the name on the invoice and the billing note (the owner's
   * FlowAccount sample: "เครื่อง Thickness" then "0.001 ความละเอียด"; v62). Plain text, line breaks kept. "" / absent: none.
   * The name itself (the dashboard sale, the machine register, the lists) is unchanged.
   */
  description?: string;
  qty: number;
  unit: string;
  unitPriceSatang: number;
  discountSatang: number;
  /** A machine the customer's equipment register should track (serials, warranty). Goods only. */
  isMachine: boolean;
  /** Serial numbers, comma- or line-separated — printed on the delivery note. */
  serials: string;
  /** Warranty from the issue date, in months; null for none. */
  warrantyMonths: number | null;
  /** A delivery invoice's line: the customer-PO line it delivers ("" / absent: not from a PO). */
  sourceLineId?: string;
  /**
   * The withholding rate (หัก ณ ที่จ่าย, %) chosen for THIS line — only a billing note of typed items has one
   * (owner, 2026-12-08). Absent / null: no rate of its own (every invoice and PO line: their withholding is
   * worked out on the services at the customer's usual rate, when money is received).
   */
  whtPercent?: number | null;
}

export interface InvoiceInput {
  issueDate: string;
  creditDays: number;
  companyId: string;
  customerId: string;
  salespersonId: string;
  buyerName: string;
  buyerAddress: string;
  buyerTaxId: string;
  /**
   * The customer has no tax id (a private person, a foreign company) — ticked INSTEAD of a number, so the document may be
   * issued without one (the owner, 2026-12-15; v67). Stored false whenever `buyerTaxId` has a value (`cleanInvoiceInput`).
   */
  buyerNoTaxId: boolean;
  /** "" none · "00000" สำนักงานใหญ่ · five digits a branch. */
  buyerBranch: string;
  priceMode: PriceMode;
  /** Bill-level discount, satang. */
  discountSatang: number;
  /**
   * Whether this invoice is ALSO the tax invoice. Goods: yes — VAT is due on
   * delivery. Services only: no — VAT is due when paid, so the tax invoice is
   * the receipt (ใบเสร็จรับเงิน/ใบกำกับภาษี). A mixed bill may issue it now.
   */
  isTaxInvoice: boolean;
  customerPoNo: string;
  projectName: string;
  note: string;
  lines: DocLineInput[];
  /** The customer PO (SO) this invoice delivers from ("" / absent: none). */
  salesOrderId?: string;
  /** A delivery's share of the PO's deposit, deducted BEFORE VAT (satang; 0 / absent: none). */
  depositSatang?: number;
}

export const INVOICE_LIMITS = {
  lines: 100,
  name: 500,
  description: 1000,
  unit: 30,
  serials: 1000,
  buyerName: 255,
  buyerAddress: 500,
  buyerTaxId: 30,
  customerPoNo: 100,
  projectName: 255,
  note: 1000,
  qtyMax: 1_000_000,
  creditDaysMax: 365,
  warrantyMonthsMax: 120,
  /** Machines one invoice may register — the equipment writer's own cap. */
  machinesMax: 50,
} as const;

const text = (v: unknown, max: number) =>
  (typeof v === "string" || typeof v === "number" ? String(v) : "").trim().slice(0, max);
const int = (v: unknown, fallback = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n) : fallback;
};

/** "SN-1, SN-2\nSN-3" → ["SN-1", "SN-2", "SN-3"]. */
export function splitSerials(serials: string): string[] {
  return String(serials ?? "")
    .split(/[\n,]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Goods on the bill → the invoice is the tax invoice; services only → the receipt will be. */
export function defaultIsTaxInvoice(lines: readonly Pick<DocLineInput, "lineType">[]): boolean {
  return lines.some((l) => l.lineType === "goods");
}

/** The title the paper prints. */
export function invoiceTitle(doc: { isTaxInvoice: boolean; lines: readonly Pick<DocLineInput, "lineType">[] }): string {
  const hasGoods = doc.lines.some((l) => l.lineType === "goods");
  const parts = [hasGoods ? "ใบส่งสินค้า" : null, "ใบแจ้งหนี้", doc.isTaxInvoice ? "ใบกำกับภาษี" : null].filter(Boolean);
  return parts.join(" / ");
}

export function dueDateOf(issueDate: string, creditDays: number): string | null {
  if (!isValidDateString(issueDate)) return null;
  return addDaysToDateString(issueDate, Math.max(0, Math.round(creditDays || 0)));
}

/** The input as the API takes it — every field coerced and cut to its column. */
export function cleanInvoiceInput(raw: unknown): InvoiceInput {
  const body = (raw ?? {}) as Record<string, unknown>;
  const rawLines = Array.isArray(body.lines) ? body.lines.slice(0, INVOICE_LIMITS.lines + 1) : [];
  const lines: DocLineInput[] = rawLines.map((l) => {
    const line = (l ?? {}) as Record<string, unknown>;
    const lineType: LineType = line.lineType === "service" ? "service" : "goods";
    const warranty = line.warrantyMonths === null || line.warrantyMonths === "" || line.warrantyMonths === undefined ? null : int(line.warrantyMonths, 0);
    return {
      lineType,
      productId: text(line.productId, 255),
      name: text(line.name, INVOICE_LIMITS.name),
      description: text(line.description, INVOICE_LIMITS.description),
      qty: Number(line.qty),
      unit: text(line.unit, INVOICE_LIMITS.unit),
      unitPriceSatang: int(line.unitPriceSatang, -1),
      discountSatang: int(line.discountSatang, 0),
      isMachine: lineType === "goods" && line.isMachine === true,
      serials: lineType === "goods" ? text(line.serials, INVOICE_LIMITS.serials) : "",
      warrantyMonths: lineType === "goods" && line.isMachine === true ? warranty : null,
      sourceLineId: text(line.sourceLineId, 36),
    };
  });
  const branch = normalizeBranchCode(text(body.buyerBranch, 30));
  const buyerTaxId = text(body.buyerTaxId, INVOICE_LIMITS.buyerTaxId).replace(/^(\d)-?(\d{4})-?(\d{5})-?(\d{2})-?(\d)$/, "$1$2$3$4$5");
  return {
    issueDate: text(body.issueDate, 10),
    creditDays: int(body.creditDays, 0),
    companyId: text(body.companyId, 255),
    customerId: text(body.customerId, 255),
    salespersonId: text(body.salespersonId, 255),
    buyerName: text(body.buyerName, INVOICE_LIMITS.buyerName),
    buyerAddress: text(body.buyerAddress, INVOICE_LIMITS.buyerAddress),
    buyerTaxId,
    // A number wins over the tick, so the two can never disagree on a stored document (v67).
    buyerNoTaxId: body.buyerNoTaxId === true && buyerTaxId === "",
    buyerBranch: branch ?? "",
    priceMode: body.priceMode === "inclusive" ? "inclusive" : "exclusive",
    discountSatang: int(body.discountSatang, 0),
    isTaxInvoice: typeof body.isTaxInvoice === "boolean" ? body.isTaxInvoice : defaultIsTaxInvoice(lines),
    customerPoNo: text(body.customerPoNo, INVOICE_LIMITS.customerPoNo),
    projectName: text(body.projectName, INVOICE_LIMITS.projectName),
    note: text(body.note, INVOICE_LIMITS.note),
    lines,
    salesOrderId: text(body.salesOrderId, 36),
    depositSatang: int(body.depositSatang, 0),
  };
}

export interface InvoiceProblems {
  /** Header fields, by name. */
  fields: Partial<Record<keyof InvoiceInput, string>>;
  /** Line problems, by line index then field. */
  lines: Record<number, Partial<Record<keyof DocLineInput, string>>>;
  /** The first problem, for a toast or the API's single `error`. */
  first: string | null;
}

/**
 * What is wrong with a draft — enough to save it. Issuing asks for more
 * (issueProblems). `machinesCap: false` — a customer PO, which registers no
 * machine itself (each delivery invoice does, within the cap).
 */
export function invoiceProblems(input: InvoiceInput, vatRate: number, opts: { machinesCap?: boolean } = {}): InvoiceProblems {
  const fields: InvoiceProblems["fields"] = {};
  const lines: InvoiceProblems["lines"] = {};
  if (!isValidDateString(input.issueDate)) fields.issueDate = "กรุณาเลือกวันที่ออกเอกสาร";
  if (input.creditDays < 0 || input.creditDays > INVOICE_LIMITS.creditDaysMax) {
    fields.creditDays = `เครดิตต้องอยู่ระหว่าง 0–${INVOICE_LIMITS.creditDaysMax} วัน`;
  }
  if (!input.buyerName) fields.buyerName = "กรุณาเลือกหรือกรอกชื่อลูกค้า";
  if (input.lines.length === 0) fields.lines = "กรุณาเพิ่มรายการสินค้าหรือบริการอย่างน้อย 1 รายการ";
  if (input.lines.length > INVOICE_LIMITS.lines) fields.lines = `เอกสารหนึ่งใบมีได้ไม่เกิน ${INVOICE_LIMITS.lines} รายการ`;

  input.lines.forEach((line, i) => {
    const p: Partial<Record<keyof DocLineInput, string>> = {};
    if (!line.name) p.name = "กรุณากรอกชื่อรายการ";
    if (!Number.isFinite(line.qty) || line.qty <= 0) p.qty = "จำนวนต้องมากกว่า 0";
    else if (line.qty > INVOICE_LIMITS.qtyMax) p.qty = "จำนวนมากเกินไป";
    else if (Math.abs(Math.round(line.qty * 100) - line.qty * 100) > 1e-6) p.qty = "จำนวนมีทศนิยมได้ไม่เกิน 2 ตำแหน่ง";
    if (line.unitPriceSatang < 0) p.unitPriceSatang = "กรุณากรอกราคาต่อหน่วย";
    else if (line.unitPriceSatang > MAX_AMOUNT_SATANG) p.unitPriceSatang = "ราคาสูงเกินไป";
    if (!p.qty && !p.unitPriceSatang) {
      if (line.discountSatang < 0) p.discountSatang = "ส่วนลดติดลบไม่ได้";
      else if (line.discountSatang > lineGrossSatang(line)) p.discountSatang = "ส่วนลดมากกว่าราคาของรายการ";
    }
    if (line.isMachine) {
      const serialCount = splitSerials(line.serials).length;
      if (Number.isInteger(line.qty) && serialCount > line.qty) p.serials = `ใส่ Serial เกินจำนวน (${serialCount} จาก ${line.qty} เครื่อง)`;
      else if (!Number.isInteger(line.qty)) p.qty = "เครื่องที่ติดตาม Serial ต้องเป็นจำนวนเต็ม";
      if (line.warrantyMonths !== null && (line.warrantyMonths < 0 || line.warrantyMonths > INVOICE_LIMITS.warrantyMonthsMax)) {
        p.warrantyMonths = `ประกันต้องอยู่ระหว่าง 0–${INVOICE_LIMITS.warrantyMonthsMax} เดือน`;
      }
    }
    if (Object.keys(p).length > 0) lines[i] = p;
  });

  const lineProblemsFree = Object.keys(lines).length === 0 && !fields.lines;
  if (lineProblemsFree) {
    if (input.discountSatang < 0) fields.discountSatang = "ส่วนลดติดลบไม่ได้";
    else {
      const totals = computeTotals({ lines: input.lines, discountSatang: 0, priceMode: input.priceMode, vatRate });
      if (input.discountSatang > totals.subtotalSatang) fields.discountSatang = "ส่วนลดท้ายบิลมากกว่ายอดรวม";
    }
  }
  const deposit = input.depositSatang ?? 0;
  if (deposit < 0) fields.depositSatang = "หักมัดจำติดลบไม่ได้";
  else if (deposit > 0 && lineProblemsFree && !fields.discountSatang) {
    const totals = computeTotals({ lines: input.lines, discountSatang: input.discountSatang, depositSatang: deposit, priceMode: input.priceMode, vatRate });
    if (totals.vatBaseSatang < 0) fields.depositSatang = "หักมัดจำมากกว่ายอดของใบนี้";
  }

  const machines = input.lines.filter((l) => l.isMachine).reduce((s, l) => s + (Number.isInteger(l.qty) ? l.qty : 0), 0);
  if (opts.machinesCap !== false && machines > INVOICE_LIMITS.machinesMax) {
    fields.lines = `ติดตามเครื่องได้ไม่เกิน ${INVOICE_LIMITS.machinesMax} เครื่องต่อเอกสาร (ตอนนี้ ${machines})`;
  }

  const first =
    Object.values(fields).find(Boolean) ??
    Object.values(lines).flatMap((p) => Object.values(p)).find(Boolean) ??
    null;
  return { fields, lines, first };
}

/** The customer's tax id, or the tick that says they have none — needed to issue (the owner, 2026-12-15). */
export const BUYER_TAX_ID_NEEDED = "กรุณาใส่เลขประจำตัวผู้เสียภาษีของลูกค้า หรือติ๊ก \"ลูกค้าไม่มีเลขผู้เสียภาษี\"";

/**
 * A customer PO is saved with or without the customer's tax id (it is never printed), but the RECEIPT of its deposit is a printed
 * tax invoice — so a deposit is refused for a PO with neither the tax id nor the tick (the owner, 2026-12-15). One source of the
 * words, for the server's 400 and the PO page's warning.
 */
export const DEPOSIT_TAX_ID_NEEDED = "PO ลูกค้านี้ยังไม่มีเลขผู้เสียภาษีของลูกค้า — แก้ที่ PO ก่อน: ใส่เลข หรือติ๊ก \"ลูกค้าไม่มีเลขผู้เสียภาษี\"";

/** True when the document has neither the customer's tax id nor the tick — shared by the editor and the API. */
export function missingBuyerTaxId(input: { buyerTaxId: string; buyerNoTaxId: boolean }): boolean {
  return input.buyerTaxId.trim() === "" && !input.buyerNoTaxId;
}

/**
 * What issuing needs beyond a savable draft: something to charge, a contact
 * to register machines under, the buyer's address on a tax invoice, and the
 * customer's tax id — or the tick that says they have none (v67). Saving a
 * draft never asks for the tax id.
 */
export function issueProblems(input: InvoiceInput, totals: DocTotals): string[] {
  const problems: string[] = [];
  // A delivery paid in full by its deposit comes to nothing — and is still the delivery note.
  const coveredByDeposit = totals.totalSatang === 0 && totals.depositSatang > 0;
  if (totals.totalSatang <= 0 && !coveredByDeposit) problems.push("ยอดรวมต้องมากกว่า 0 บาท");
  if (input.isTaxInvoice && !input.buyerAddress) problems.push("ใบกำกับภาษีต้องมีที่อยู่ของลูกค้า");
  if (input.lines.some((l) => l.isMachine) && !input.customerId) {
    problems.push("มีเครื่องที่ต้องลงทะเบียน — กรุณาเลือกผู้ติดต่อของลูกค้าที่จะผูกเครื่องไว้");
  }
  if (missingBuyerTaxId(input)) problems.push(BUYER_TAX_ID_NEEDED);
  return problems;
}

// ── A document issued elsewhere, recorded here (step 3) ─────────────────────

export interface ExternalFields {
  /** The number as printed on the paper. */
  docNo: string;
  /** Where the paper is kept (no file is uploaded — the owner's choice). */
  externalNote: string;
  /** VAT as printed, when it differs from what the system works out; null = the system's. */
  vatSatangOverride: number | null;
}

export const EXTERNAL_LIMITS = { docNo: 60, externalNote: 255, vatToleranceSatang: 100 } as const;

/** Our own numbers' shape — an outside number must not look like one, or the two series could collide. */
const INTERNAL_NUMBER = /^(INV|RE|BN|CN|DN)\d{10}$/;

export function cleanExternalFields(raw: unknown): ExternalFields {
  const body = (raw ?? {}) as Record<string, unknown>;
  const override = body.vatSatangOverride;
  return {
    docNo: text(body.docNo, EXTERNAL_LIMITS.docNo + 1),
    externalNote: text(body.externalNote, EXTERNAL_LIMITS.externalNote + 1),
    vatSatangOverride: override === null || override === undefined || override === "" ? null : int(override, -1),
  };
}

/** What is wrong with the outside-document fields, by field; `computedVatSatang` is the system's VAT for the same lines. */
export function externalProblems(fields: ExternalFields, computedVatSatang: number): Partial<Record<keyof ExternalFields, string>> {
  const problems: Partial<Record<keyof ExternalFields, string>> = {};
  if (!fields.docNo) problems.docNo = "กรุณากรอกเลขที่ตามที่พิมพ์บนเอกสารจริง";
  else if (fields.docNo.length > EXTERNAL_LIMITS.docNo) problems.docNo = `เลขที่ยาวเกิน ${EXTERNAL_LIMITS.docNo} ตัวอักษร`;
  else if (INTERNAL_NUMBER.test(fields.docNo)) {
    problems.docNo = "เลขนี้มีรูปแบบเดียวกับเลขที่ระบบออกเอง (เช่น INV2026110001) — เอกสารจากที่อื่นต้องใช้เลขคนละรูปแบบ ไม่อย่างนั้นเลขจะชนกัน";
  }
  if (!fields.externalNote) problems.externalNote = "กรุณาบอกว่าเก็บต้นฉบับไว้ที่ไหน เช่น แฟ้มใบกำกับ 2026 ตู้ 2";
  else if (fields.externalNote.length > EXTERNAL_LIMITS.externalNote) problems.externalNote = `ยาวเกิน ${EXTERNAL_LIMITS.externalNote} ตัวอักษร`;
  if (fields.vatSatangOverride !== null) {
    if (fields.vatSatangOverride < 0) problems.vatSatangOverride = "กรุณากรอก VAT เป็นตัวเลข";
    else if (Math.abs(fields.vatSatangOverride - computedVatSatang) > EXTERNAL_LIMITS.vatToleranceSatang) {
      problems.vatSatangOverride = "VAT ต่างจากที่คำนวณได้เกิน 1 บาท — ตรวจตัวเลขกับเอกสารจริงอีกครั้ง";
    }
  }
  return problems;
}

// ── How a document shows in a list ──────────────────────────────────────────

export type DisplayStatus = "draft" | "awaiting" | "overdue" | "partial" | "paid" | "void";

export const STATUS_LABELS: Record<DisplayStatus, string> = {
  draft: "ร่าง",
  awaiting: "รอเก็บเงิน",
  overdue: "เกินกำหนด",
  partial: "ชำระบางส่วน",
  paid: "เก็บเงินแล้ว",
  void: "ยกเลิก",
};

/** Badge and dot colours — orange "waiting" and green "done", as on the owner's sample. */
export const STATUS_STYLES: Record<DisplayStatus, { badge: string; dot: string }> = {
  draft: { badge: "bg-gray-100 text-gray-600", dot: "bg-gray-400" },
  awaiting: { badge: "bg-orange-50 text-orange-600", dot: "bg-orange-400" },
  overdue: { badge: "bg-red-50 text-red-600", dot: "bg-red-500" },
  partial: { badge: "bg-sky-50 text-sky-700", dot: "bg-sky-500" },
  paid: { badge: "bg-green-50 text-green-700", dot: "bg-green-500" },
  void: { badge: "bg-gray-100 text-gray-400 line-through", dot: "bg-gray-300" },
};

/** Whether an invoice still owed has its bill out (the owner, 2026-11-23). */
export type BillingState = "billed" | "unbilled";

export const BILLING_STATE_LABELS: Record<BillingState, string> = {
  billed: "ออกใบวางบิลแล้ว",
  unbilled: "ยังไม่ได้ออกใบวางบิล",
};

export const BILLING_STATE_STYLES: Record<BillingState, string> = {
  billed: "bg-sky-50 text-sky-700",
  unbilled: "bg-gray-100 text-gray-600",
};

/**
 * For an invoice still owed — รอเก็บเงิน, เกินกำหนด or ชำระบางส่วน: "billed"
 * when an ISSUED billing note carries it, "unbilled" otherwise. Null when
 * there is nothing to collect (a draft, paid, cancelled).
 */
export function billingStateOf(display: DisplayStatus, onBillingNote: boolean): BillingState | null {
  if (display !== "awaiting" && display !== "overdue" && display !== "partial") return null;
  return onBillingNote ? "billed" : "unbilled";
}

export function displayStatusOf(
  doc: { status: string; totalSatang: number; paidSatang: number; dueDate: string | null; creditedSatang?: number; debitedSatang?: number },
  today: string
): DisplayStatus {
  if (doc.status === "draft") return "draft";
  if (doc.status === "void") return "void";
  // Its credit notes take off what it comes to (step 8), its debit notes add to it (v64): paid when
  // paid + credited ≥ total + debited. An invoice paid in full whose debit note is unpaid is not "paid".
  const comesTo = doc.totalSatang + (doc.debitedSatang ?? 0);
  if (doc.paidSatang + (doc.creditedSatang ?? 0) >= comesTo && comesTo > 0) return "paid";
  if (doc.paidSatang > 0) return "partial";
  if (doc.dueDate && doc.dueDate < today) return "overdue";
  return "awaiting";
}
