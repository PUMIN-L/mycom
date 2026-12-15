"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import DatePicker from "../../components/DatePicker";
import SearchableDropdown from "../../components/SearchableDropdown";
import Spinner from "../../components/Spinner";
import { useModalEscape } from "../../components/useModalEscape";
import { errorMessageOf } from "../../lib/apiErrorMessage";
import { bangkokDateString, formatDisplayDate, toLocalDateString } from "../../lib/dateFormat";
import { normalizeBranchCode, taxIdWarning } from "../../lib/thaiTaxId";
import { companyAddressText } from "../../customers/companyAddress";
import { branchDraftOf } from "../../customers/formHelpers";
import { computeTotals, formatSatang, lineGrossSatang, parseBahtToSatang, withVatOverride, type PriceMode } from "../../lib/accounting/money";
import {
  BUYER_TAX_ID_NEEDED,
  EXTERNAL_LIMITS,
  INVOICE_LIMITS,
  defaultIsTaxInvoice,
  dueDateOf,
  externalProblems,
  invoiceProblems,
  invoiceTitle,
  issueProblems,
  missingBuyerTaxId,
  type DocLineInput,
  type ExternalFields,
  type InvoiceInput,
  type LineType,
} from "../../lib/accounting/invoiceRules";
import {
  ORDER_LIMITS,
  deliveryBillDiscount,
  deliveryCompletesOrder,
  deliveryLineDiscount,
  deliveryLinesOf,
  orderProblems,
  overDeliveryProblems,
  remainingQty,
  type OrderForDelivery,
} from "../../lib/accounting/orderRules";
import { deliveryDepositSatang } from "../../lib/accounting/depositRules";
import { WHT_LINE_RATES, lineWhtSatang, typedBillingInputOf, typedBillingProblems } from "../../lib/accounting/billingRules";
import type { SellerProfile } from "../../lib/accounting/types";
import SalespersonPicker from "../SalespersonPicker";
import type { AccountingLookups, LookupCompany } from "../useAccountingLookups";
import InvoicePaper from "./InvoicePaper";

/** A document as the API answers it — what the editor opens and gets back. */
export interface EditorDocument extends Omit<InvoiceInput, "salesOrderId"> {
  id: string;
  updatedAt: string;
  status: string;
  docNo: string | null;
  salesOrderId?: string | null;
  /** A customer PO's: when the goods are due, and where its paper is kept. */
  expectedDeliveryDate?: string | null;
  externalNote?: string;
}

/**
 * The customer PO a delivery invoice sends from: how much of each line is
 * left (and the discounts already used), plus the header the invoice opens
 * with. Built by the page from GET /api/accounting/sales-orders/[id].
 */
export interface DeliveryOrder extends OrderForDelivery {
  companyId: string;
  customerId: string;
  salespersonId: string;
  buyerName: string;
  buyerAddress: string;
  buyerTaxId: string;
  /** The PO's "no tax id" tick (v67) — the delivery invoice opens with it; absent from an older answer. */
  buyerNoTaxId?: boolean;
  buyerBranch: string;
  priceMode: PriceMode;
  creditDays: number;
  projectName: string;
  /** Its deposits not yet deducted, before VAT (step 6). */
  depositLeftSatang: number;
}

/**
 * What a delivery deducts of the PO's deposit: its share (the last delivery
 * the rest), never more than its own value before VAT.
 */
function depositFor(order: DeliveryOrder, lines: DocLineInput[], discountSatang: number, priceMode: PriceMode, vatRate: number): number {
  if (order.depositLeftSatang <= 0) return 0;
  const usable = lines.filter((l) => Number.isFinite(l.qty) && l.qty > 0 && l.unitPriceSatang >= 0 && l.discountSatang >= 0);
  const cap = computeTotals({ lines: usable, discountSatang: Math.max(0, discountSatang), priceMode, vatRate });
  const capExVat = cap.vatBaseSatang;
  return deliveryDepositSatang(order, usable, deliveryCompletesOrder(order, usable), capExVat);
}

interface LineDraft {
  key: string;
  lineType: LineType;
  productId: string;
  name: string;
  /** The text printed under the name on the paper ("" = none; v62) — kept as typed here, trimmed when sent. */
  description: string;
  qty: string;
  unit: string;
  unitPrice: string;
  discount: string;
  isMachine: boolean;
  serials: string;
  warrantyMonths: string;
  /** The customer-PO line it delivers ("" = not from the PO). */
  sourceLineId: string;
  /** A delivery line's discount follows its quantity until the admin types one. */
  discountTouched: boolean;
  /**
   * Billing mode only (owner, 2026-12-08): the line's withholding rate in %, as text — "0" is ไม่หัก. It follows the
   * rule (a service the customer's usual rate, goods ไม่หัก) until the admin picks one for the line (`whtTouched`);
   * a note opened for editing keeps every line's stored rate.
   */
  wht: string;
  whtTouched: boolean;
}

interface Draft {
  issueDate: string;
  creditDays: string;
  companyId: string;
  customerId: string;
  salespersonId: string;
  buyerName: string;
  buyerAddress: string;
  buyerTaxId: string;
  /** The customer has no tax id (v67) — ticked instead of a number; the box for it is on the form. Sent only while the number is empty. */
  buyerNoTaxId: boolean;
  /** "" · "สำนักงานใหญ่" · "สาขา 00001" (customers/formHelpers.branchDraftOf). */
  buyerBranch: string;
  priceMode: PriceMode;
  discount: string;
  isTaxInvoice: boolean;
  /** Still following the goods/services rule — until the admin ticks the box himself. */
  taxInvoiceAuto: boolean;
  customerPoNo: string;
  projectName: string;
  note: string;
  lines: LineDraft[];
  /** Outside documents only: the number as printed, where the paper is kept, the VAT as printed ("" = the system's). */
  docNo: string;
  externalNote: string;
  vatOverride: string;
  /** A delivery: the customer PO it sends from (""). */
  salesOrderId: string;
  /** The bill discount of a delivery follows what is delivered until the admin types one. */
  discountTouched: boolean;
  /** A delivery: the PO's deposit it deducts, before VAT — following what is delivered until the admin types one. */
  deposit: string;
  depositTouched: boolean;
  /** A customer PO (order mode): when the goods are due, where its paper is kept. */
  expectedDeliveryDate: string;
  storageNote: string;
}

let keySeq = 0;
const newKey = () => `line-${++keySeq}`;
const moneyText = (satang: number) => (satang ? formatSatang(satang) : "");

const emptyLine = (): LineDraft => ({
  key: newKey(),
  lineType: "goods",
  productId: "",
  name: "",
  description: "",
  qty: "1",
  unit: "",
  unitPrice: "",
  discount: "",
  isMachine: false,
  serials: "",
  warrantyMonths: "",
  sourceLineId: "",
  discountTouched: false,
  wht: "0",
  whtTouched: false,
});

const qtyString = (qty: number) => String(Math.round(qty * 100) / 100);
/** What a line's หัก ณ ที่จ่าย offers: ไม่หัก, 1%, 2%, 3%, 5% — and the line's own rate when it is none of them (a customer's usual 1.5), in its place. */
function whtOptions(current: string): { value: string; label: string }[] {
  const rates: number[] = [...WHT_LINE_RATES];
  const own = Number(current);
  if (Number.isFinite(own) && own > 0 && !rates.includes(own)) rates.push(own);
  return rates.sort((a, b) => a - b).map((r) => ({ value: String(r), label: r === 0 ? "ไม่หัก" : `${r}%` }));
}
/** A rate as the draft holds it — no rate (null, absent) is "0", ไม่หัก; the database's "3.00" is "3". */
const whtString = (rate: number | string | null | undefined) => String(Number(rate) > 0 ? Number(rate) : 0);

function lineDraftOf(l: DocLineInput): LineDraft {
  return {
    key: newKey(),
    lineType: l.lineType,
    productId: l.productId,
    name: l.name,
    description: l.description ?? "",
    qty: qtyString(l.qty),
    unit: l.unit,
    unitPrice: formatSatang(l.unitPriceSatang),
    discount: moneyText(l.discountSatang),
    isMachine: l.isMachine,
    serials: l.serials,
    warrantyMonths: l.warrantyMonths === null ? "" : String(l.warrantyMonths),
    sourceLineId: l.sourceLineId ?? "",
    discountTouched: false,
    wht: whtString(l.whtPercent),
    whtTouched: false,
  };
}

function draftOf(
  doc: EditorDocument | null,
  creditDays: number,
  order: DeliveryOrder | null,
  seed: Partial<InvoiceInput> | null = null,
  vatRate = 7
): Draft {
  if (!doc && seed) {
    // A new document opened with what is known already (a quotation's lines and customer; a billing note's
    // customer, ผู้ขาย, price mode, bill discount, credit and items). What a seed does not give stays as a blank one has it.
    const blank = draftOf(null, creditDays, null);
    const lines = seed.lines && seed.lines.length > 0 ? seed.lines.map(lineDraftOf) : blank.lines;
    return {
      ...blank,
      companyId: seed.companyId ?? blank.companyId,
      customerId: seed.customerId ?? blank.customerId,
      salespersonId: seed.salespersonId ?? blank.salespersonId,
      buyerName: seed.buyerName ?? blank.buyerName,
      buyerAddress: seed.buyerAddress ?? blank.buyerAddress,
      buyerTaxId: seed.buyerTaxId ?? blank.buyerTaxId,
      buyerNoTaxId: seed.buyerNoTaxId ?? blank.buyerNoTaxId,
      buyerBranch: seed.buyerBranch !== undefined ? branchDraftOf(seed.buyerBranch) : blank.buyerBranch,
      priceMode: seed.priceMode ?? blank.priceMode,
      discount: seed.discountSatang !== undefined ? moneyText(seed.discountSatang) : blank.discount,
      creditDays: seed.creditDays !== undefined ? String(seed.creditDays) : blank.creditDays,
      note: seed.note ?? blank.note,
      lines,
      // The tax-invoice tick follows the items it is opened with (goods → ticked; services alone → not), until the admin ticks it himself.
      isTaxInvoice: seed.lines && seed.lines.length > 0 ? defaultIsTaxInvoice(seed.lines) : blank.isTaxInvoice,
    };
  }
  if (!doc && order) {
    // A new delivery: everything the PO still holds, its header as ordered, its share of the deposit.
    const lines = deliveryLinesOf(order);
    const discount = deliveryBillDiscount(order, lines, deliveryCompletesOrder(order, lines));
    return {
      ...draftOf(null, order.creditDays, null),
      companyId: order.companyId,
      customerId: order.customerId,
      salespersonId: order.salespersonId,
      buyerName: order.buyerName,
      buyerAddress: order.buyerAddress,
      buyerTaxId: order.buyerTaxId,
      buyerNoTaxId: order.buyerNoTaxId === true,
      buyerBranch: branchDraftOf(order.buyerBranch),
      priceMode: order.priceMode,
      discount: moneyText(discount),
      deposit: moneyText(depositFor(order, lines, discount, order.priceMode, vatRate)),
      customerPoNo: order.customerPoNo,
      projectName: order.projectName,
      isTaxInvoice: defaultIsTaxInvoice(lines),
      lines: lines.length > 0 ? lines.map(lineDraftOf) : [emptyLine()],
      salesOrderId: order.id,
    };
  }
  if (!doc) {
    return {
      issueDate: bangkokDateString(new Date()),
      creditDays: String(creditDays),
      companyId: "",
      customerId: "",
      salespersonId: "",
      buyerName: "",
      buyerAddress: "",
      buyerTaxId: "",
      buyerNoTaxId: false,
      buyerBranch: "",
      priceMode: "exclusive",
      discount: "",
      isTaxInvoice: true,
      taxInvoiceAuto: true,
      customerPoNo: "",
      projectName: "",
      note: "",
      lines: [emptyLine()],
      docNo: "",
      externalNote: "",
      vatOverride: "",
      salesOrderId: "",
      discountTouched: false,
      deposit: "",
      depositTouched: false,
      expectedDeliveryDate: "",
      storageNote: "",
    };
  }
  return {
    issueDate: doc.issueDate,
    creditDays: String(doc.creditDays),
    companyId: doc.companyId,
    customerId: doc.customerId,
    salespersonId: doc.salespersonId,
    buyerName: doc.buyerName,
    buyerAddress: doc.buyerAddress,
    buyerTaxId: doc.buyerTaxId,
    buyerNoTaxId: doc.buyerNoTaxId === true,
    buyerBranch: branchDraftOf(doc.buyerBranch),
    priceMode: doc.priceMode,
    discount: moneyText(doc.discountSatang),
    isTaxInvoice: doc.isTaxInvoice,
    taxInvoiceAuto: doc.isTaxInvoice === defaultIsTaxInvoice(doc.lines),
    customerPoNo: doc.customerPoNo,
    projectName: doc.projectName,
    note: doc.note,
    // A saved draft keeps the discounts it was saved with — and a saved note of typed items the withholding rate of
    // every line — nothing moves on its own.
    lines: doc.lines.map((l) => ({ ...lineDraftOf(l), discountTouched: true, whtTouched: true })),
    docNo: "",
    externalNote: "",
    vatOverride: "",
    salesOrderId: doc.salesOrderId ?? "",
    discountTouched: true,
    deposit: moneyText(doc.depositSatang ?? 0),
    depositTouched: true,
    expectedDeliveryDate: doc.expectedDeliveryDate ?? "",
    storageNote: doc.externalNote ?? "",
  };
}

/**
 * The draft as the API takes it. Text that is not a number is sent as an impossible one (−1 / NaN) so the rules name it.
 * `billing`: a note of typed items — each line also carries its withholding rate; no other kind of document sends one.
 */
function inputOf(d: Draft, billing = false): InvoiceInput {
  const money = (text: string, emptyIs: number) => (text.trim() === "" ? emptyIs : parseBahtToSatang(text) ?? -1);
  return {
    issueDate: d.issueDate,
    creditDays: d.creditDays.trim() === "" ? 0 : Number.isInteger(Number(d.creditDays)) ? Number(d.creditDays) : -1,
    companyId: d.companyId,
    customerId: d.customerId,
    salespersonId: d.salespersonId,
    buyerName: d.buyerName.trim(),
    buyerAddress: d.buyerAddress.trim(),
    buyerTaxId: d.buyerTaxId.trim(),
    // A number wins over the tick, as the server stores it (cleanInvoiceInput).
    buyerNoTaxId: d.buyerNoTaxId && d.buyerTaxId.trim() === "",
    buyerBranch: normalizeBranchCode(d.buyerBranch) ?? "",
    priceMode: d.priceMode,
    discountSatang: money(d.discount, 0),
    isTaxInvoice: d.isTaxInvoice,
    customerPoNo: d.customerPoNo.trim(),
    projectName: d.projectName.trim(),
    note: d.note.trim(),
    lines: d.lines.map((l) => ({
      lineType: l.lineType,
      productId: l.productId,
      name: l.name.trim(),
      description: l.description.trim(),
      qty: l.qty.trim() === "" ? NaN : Number(l.qty.replace(/,/g, "")),
      unit: l.unit.trim(),
      unitPriceSatang: money(l.unitPrice, -1),
      discountSatang: money(l.discount, 0),
      isMachine: l.lineType === "goods" && l.isMachine,
      serials: l.lineType === "goods" && l.isMachine ? l.serials : "",
      warrantyMonths: l.lineType === "goods" && l.isMachine && l.warrantyMonths.trim() !== "" ? Number(l.warrantyMonths) : null,
      sourceLineId: d.salesOrderId ? l.sourceLineId : "",
      ...(billing ? { whtPercent: l.wht.trim() === "" ? 0 : Number(l.wht) } : {}),
    })),
    salesOrderId: d.salesOrderId,
    depositSatang: d.salesOrderId ? money(d.deposit, 0) : 0,
  };
}

/** Lines with whatever is valid in them, for live totals while typing. */
const forTotals = (lines: DocLineInput[]) =>
  lines.map((l) => ({
    qty: Number.isFinite(l.qty) && l.qty > 0 ? l.qty : 0,
    unitPriceSatang: Math.max(0, l.unitPriceSatang),
    discountSatang: Math.max(0, l.discountSatang),
  }));

const LABEL = "block text-sm font-semibold text-gray-700 mb-1";
/** An invoice draft with neither the customer's tax id nor the tick: it still saves, but cannot be issued (v67; the owner, 2026-12-15). */
const DRAFT_TAX_ID_LINE = 'ยังไม่มีเลขผู้เสียภาษีของลูกค้า — บันทึกร่างได้ แต่ออกใบแจ้งหนี้ไม่ได้จนกว่าจะใส่เลข หรือติ๊ก "ลูกค้าไม่มีเลขผู้เสียภาษี"';
// A customer PO is saved with neither (it is never printed) — but the receipt of its deposit is, so a deposit waits for one of them.
const ORDER_TAX_ID_LINE = 'ยังไม่มีเลขผู้เสียภาษีของลูกค้า — บันทึก PO ได้ แต่รับมัดจำไม่ได้จนกว่าจะใส่เลข หรือติ๊ก "ลูกค้าไม่มีเลขผู้เสียภาษี"';
/** `off`: a box switched off by a tick beside it (the tax id box, under "ลูกค้าไม่มีเลขผู้เสียภาษี") — grey, as a disabled box is elsewhere. */
function inputClass(invalid?: boolean, off?: boolean) {
  return `w-full border rounded-xl px-3 py-2 outline-none transition-all focus:ring-2 ${
    invalid ? "bg-red-50 border-red-500 focus:ring-red-500" : off ? "bg-gray-100 text-gray-500 border-gray-200" : "bg-white border-gray-200 focus:ring-sky-500"
  }`;
}
function Problem({ id, children }: { id: string; children: string | undefined }) {
  if (!children) return null;
  return (
    <p id={id} data-field-error className="mt-1 text-sm text-red-600">
      {children}
    </p>
  );
}

export default function InvoiceEditor({
  initial,
  vatRate,
  defaultCreditDays,
  seller,
  lookups,
  onSaved,
  onIssued,
  onDeleteDraft,
  mode = "internal",
  noteSuggestions = [],
  order = null,
  seed = null,
  fromBilling = null,
  billingLocked = null,
}: {
  initial: EditorDocument | null;
  vatRate: number;
  defaultCreditDays: number;
  /** Our company as it would print; null until set up (issuing is then refused). */
  seller: SellerProfile | null;
  lookups: AccountingLookups;
  onSaved: (doc: EditorDocument) => void;
  onIssued: (doc: EditorDocument) => void;
  onDeleteDraft?: () => void;
  /**
   * "external": recording an invoice issued elsewhere — its own number, where the paper is kept, saved as issued at once.
   * "order": a customer PO received — not a sale, no tax invoice, saved as is (no draft, no issue).
   * "billing": a ใบวางบิล of typed items, no invoice (owner, 2026-12-08) — a statement only. The items are typed as an
   * invoice's, but nothing an invoice carries beyond its money is asked (no tax-invoice tick, machine, PO no., project,
   * deposit, preview, draft); วันที่วางบิล, เครดิต and ผู้ขาย are asked as on the billing-note form, and ONE button makes the
   * note (POST /api/accounting/billing-notes, kind "items") — or, opened on one, saves it (PUT).
   */
  mode?: "internal" | "external" | "order" | "billing";
  /** Where outside papers were kept lately (external mode). */
  noteSuggestions?: string[];
  /** A delivery invoice: the customer PO it sends from — what is left of each line bounds it. */
  order?: DeliveryOrder | null;
  /** A NEW document opened with these fields already filled (a customer PO from a quotation; an invoice from a billing note). */
  seed?: Partial<InvoiceInput> | null;
  /**
   * A NEW invoice made from a ใบวางบิล of typed items: its id and number. A banner says where it came from, and the FIRST
   * save (the POST that makes the draft) carries `billingNoteId` — the server links the draft to the note; a later save
   * (a PUT) never does.
   */
  fromBilling?: { id: string; docNo: string | null } | null;
  /**
   * Billing mode, a note an invoice has been made from (draft or issued): everything it was made from is closed — only the
   * ผู้ขาย and the หมายเหตุ stay open (the server refuses anything else). `invoiceNo` is the invoice's number, null while a draft.
   */
  billingLocked?: { invoiceNo: string | null } | null;
}) {
  const external = mode === "external";
  const ordering = mode === "order";
  const billing = mode === "billing";
  // A note an invoice was made from: all but the ผู้ขาย and the หมายเหตุ is closed (one `<fieldset disabled>` around each part).
  const locked = billing && !!billingLocked;
  const [opened] = useState<Draft>(() => draftOf(initial, defaultCreditDays, ordering ? null : order, seed, vatRate));
  // Opened from a seed, the form already holds work worth warning about before leaving.
  const [blankSnapshot] = useState(() => JSON.stringify(draftOf(initial, defaultCreditDays, ordering ? null : order, null, vatRate)));
  const [draft, setDraft] = useState<Draft>(opened);
  const [savedSnapshot, setSavedSnapshot] = useState(() => (seed ? blankSnapshot : JSON.stringify(opened)));
  const [current, setCurrent] = useState<EditorDocument | null>(initial);
  const [attempted, setAttempted] = useState(false);
  // Issuing was refused for want of the customer's tax id (an invoice draft): its yellow line turns red until it is put right.
  const [taxIdRefused, setTaxIdRefused] = useState(false);
  const [busy, setBusy] = useState<"save" | "issue" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ docNo: string | null; doc: EditorDocument } | null>(null);
  const [showPreview, setShowPreview] = useState(false);
  const errorRef = useRef<HTMLParagraphElement>(null);

  const dirty = JSON.stringify(draft) !== savedSnapshot;
  useEffect(() => {
    if (!dirty) return;
    const handler = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty]);

  // A billing note carries nothing an invoice does beyond its money: what it does not carry is forced off HERE, so the
  // problems, the totals and what is sent all come from the same input (an inherited machine tick can never raise a problem).
  const input = useMemo(() => (billing ? typedBillingInputOf(inputOf(draft, true)) : inputOf(draft)), [draft, billing]);
  const computedTotals = useMemo(
    () =>
      computeTotals({
        lines: forTotals(input.lines),
        discountSatang: Math.max(0, input.discountSatang),
        depositSatang: Math.max(0, input.depositSatang ?? 0),
        priceMode: input.priceMode,
        vatRate,
      }),
    [input, vatRate]
  );
  /** Outside documents: the number, the storage note and the VAT as printed. */
  const externalFields: ExternalFields = useMemo(
    () => ({
      docNo: draft.docNo.trim(),
      externalNote: draft.externalNote.trim(),
      vatSatangOverride: draft.vatOverride.trim() === "" ? null : parseBahtToSatang(draft.vatOverride) ?? -1,
    }),
    [draft.docNo, draft.externalNote, draft.vatOverride]
  );
  const externalIssues = external ? externalProblems(externalFields, computedTotals.vatSatang) : {};
  const totals =
    external && externalFields.vatSatangOverride !== null && externalFields.vatSatangOverride >= 0
      ? withVatOverride(computedTotals, externalFields.vatSatangOverride, input.priceMode)
      : computedTotals;
  // Billing mode: what is withheld, from each line's own rate — the SAME function the paper totals with, billed = net = the total.
  const billingWht = useMemo(() => {
    if (!billing) return 0;
    const safe = forTotals(input.lines);
    const lines = safe.map((l, i) => ({ amountSatang: lineGrossSatang(l) - l.discountSatang, whtPercent: input.lines[i].whtPercent ?? 0 }));
    return lineWhtSatang(lines, totals.vatBaseSatang, Math.max(0, totals.totalSatang), Math.max(0, totals.totalSatang));
  }, [billing, input.lines, totals.vatBaseSatang, totals.totalSatang]);
  // A branch typed as something that is not one would otherwise be dropped
  // without a word on its way to the API (inputOf sends ""), so it is a
  // problem of its own, said under the field.
  const orderInput = useMemo(
    () => ({ ...input, isTaxInvoice: false, salesOrderId: "", expectedDeliveryDate: draft.expectedDeliveryDate, storageNote: draft.storageNote.trim() }),
    [input, draft.expectedDeliveryDate, draft.storageNote]
  );
  const problems = useMemo(() => {
    const p: ReturnType<typeof orderProblems> = ordering ? orderProblems(orderInput, vatRate) : billing ? typedBillingProblems(input, vatRate, { requireTaxId: !locked }) : invoiceProblems(input, vatRate);
    // A delivery never sends more of a PO line than is left on it.
    if (order && input.salesOrderId) {
      const over = overDeliveryProblems(order, input.lines);
      for (const [i, message] of Object.entries(over)) {
        p.lines[Number(i)] = { ...p.lines[Number(i)], qty: p.lines[Number(i)]?.qty ?? message };
        p.first = p.first ?? message;
      }
      // Never more of the deposit than is left of it.
      if (!p.fields.depositSatang && (input.depositSatang ?? 0) > order.depositLeftSatang) {
        const message = order.depositLeftSatang > 0 ? `หักมัดจำเกินมัดจำที่เหลือ (เหลือ ${formatSatang(order.depositLeftSatang)} บาท)` : "PO นี้ไม่มีมัดจำเหลือให้หัก";
        p.fields.depositSatang = message;
        p.first = p.first ?? message;
      }
    }
    if (draft.buyerBranch.trim() && normalizeBranchCode(draft.buyerBranch) === null) {
      const branch = "สาขาต้องเป็น สำนักงานใหญ่ หรือเลขสาขา 5 หลัก เช่น 00001";
      return { ...p, fields: { ...p.fields, buyerBranch: branch }, first: p.first ?? branch };
    }
    return p;
  }, [input, orderInput, ordering, billing, locked, order, vatRate, draft.buyerBranch]);
  const firstExternal = Object.values(externalIssues).find(Boolean) ?? null;
  const shown = attempted ? problems : { fields: {}, lines: {}, first: null };
  const shownExternal = attempted ? externalIssues : {};
  // The tick "ลูกค้าไม่มีเลขผู้เสียภาษี" is on an invoice, on a note of typed items and on a customer PO (its deposit's receipt needs
  // one of the two); only the form for an invoice issued elsewhere is never asked.
  const asksTaxId = !external;
  // Ticked: the tax id box is emptied and switched off.
  const taxIdOff = asksTaxId && draft.buyerNoTaxId;
  // An invoice draft or a PO with neither: said at once in yellow (it saves — a PO is never blocked); red, for an invoice, once
  // issuing was refused. A note of typed items has no draft — its problem comes with the others, after an attempt
  // (`shown.fields.buyerTaxId`).
  const draftTaxIdLine = asksTaxId && !billing && missingBuyerTaxId(input);
  const taxIdProblem = billing ? shown.fields.buyerTaxId : draftTaxIdLine && !ordering && taxIdRefused ? DRAFT_TAX_ID_LINE : undefined;
  const dueDate = dueDateOf(input.issueDate, Math.max(0, input.creditDays));

  const orderLines = useMemo(() => new Map((order?.lines ?? []).map((l) => [l.id, l])), [order]);
  /**
   * A delivery's discounts follow what is delivered, until the admin types
   * one: each PO line's by its quantity, the bill's by the amount delivered.
   */
  const withDeliveryDiscounts = (next: Draft): Draft => {
    if (!order || !next.salesOrderId) return next;
    const lines = next.lines.map((l) => {
      const ol = l.sourceLineId ? orderLines.get(l.sourceLineId) : undefined;
      if (!ol || l.discountTouched) return l;
      const qty = Number(l.qty.replace(/,/g, ""));
      return { ...l, discount: moneyText(deliveryLineDiscount(ol, qty)) };
    });
    const asInput = inputOf({ ...next, lines });
    const usable = asInput.lines.filter((l) => Number.isFinite(l.qty) && l.qty > 0 && l.unitPriceSatang >= 0 && l.discountSatang >= 0);
    const discount = next.discountTouched ? next.discount : moneyText(deliveryBillDiscount(order, usable, deliveryCompletesOrder(order, usable)));
    const discountSatang = discount.trim() === "" ? 0 : parseBahtToSatang(discount) ?? 0;
    const deposit = next.depositTouched ? next.deposit : moneyText(depositFor(order, usable, discountSatang, next.priceMode, vatRate));
    return { ...next, lines, discount, deposit };
  };

  /**
   * Billing mode: each line's withholding follows the rule — a SERVICE the customer's usual rate (the picked company's; none
   * for one typed by hand), GOODS ไม่หัก — until a rate is picked for that line. A line's type, the customer, a new line: all
   * re-apply it to the lines not picked by hand. Every other mode is left alone.
   */
  const withLineWht = (next: Draft): Draft => {
    if (!billing) return next;
    const usual = Number(lookups.companies.find((c) => c.id === next.companyId)?.whtPercent);
    const customerRate = Number.isFinite(usual) && usual > 0 ? usual : 0;
    return { ...next, lines: next.lines.map((l) => (l.whtTouched ? l : { ...l, wht: whtString(l.lineType === "service" ? customerRate : 0) })) };
  };

  const set = (patch: Partial<Draft>) => {
    setDraft((d) => {
      const next = withLineWht(withDeliveryDiscounts({ ...d, ...patch }));
      if (next.taxInvoiceAuto) next.isTaxInvoice = defaultIsTaxInvoice(next.lines);
      return next;
    });
    setError(null);
  };
  const setLine = (key: string, patch: Partial<LineDraft>) =>
    set({ lines: draft.lines.map((l) => (l.key === key ? { ...l, ...patch, ...("discount" in patch ? { discountTouched: true } : {}), ...("wht" in patch ? { whtTouched: true } : {}) } : l)) });

  const contacts = lookups.customers.filter((c) => c.companyId === draft.companyId);
  const pickCompany = (id: string) => {
    const company = lookups.companies.find((c) => c.id === id) as LookupCompany | undefined;
    if (!company) {
      set({ companyId: "", customerId: "" });
      return;
    }
    set({
      companyId: id,
      customerId: "",
      buyerName: company.name,
      buyerAddress: companyAddressText(company as Parameters<typeof companyAddressText>[0]),
      buyerTaxId: company.taxId ?? "",
      buyerNoTaxId: false,
      buyerBranch: branchDraftOf(company.branchCode ?? ""),
    });
  };

  const pickProduct = (key: string, productId: string) => {
    const product = lookups.products.find((p) => p.id === productId);
    const line = draft.lines.find((l) => l.key === key)!;
    const previous = lookups.products.find((p) => p.id === line.productId);
    setLine(key, {
      productId,
      name: !line.name || (previous && line.name === previous.title) ? product?.title ?? line.name : line.name,
      lineType: "goods",
      unit: line.unit || "เครื่อง",
      // A product is a machine to register — except on a billing note, which registers none.
      isMachine: billing ? false : productId ? true : line.isMachine,
    });
  };

  const showError = (message: string) => {
    setError(message);
    setTimeout(() => errorRef.current?.scrollIntoView?.({ block: "nearest" }), 0);
  };

  /** Saves the draft (new or over itself) — or, in order mode, the customer PO; the saved document, or null when it did not land. */
  const save = async (): Promise<EditorDocument | null> => {
    setAttempted(true);
    setTaxIdRefused(false);
    if (problems.first) {
      setTimeout(() => document.querySelector<HTMLElement>("[aria-invalid='true']")?.focus(), 0);
      return null;
    }
    if (ordering && totals.totalSatang <= 0) {
      showError("ยอดรวมต้องมากกว่า 0 บาท");
      return null;
    }
    const base = ordering ? "/api/accounting/sales-orders" : "/api/accounting/documents";
    const body = ordering ? orderInput : input;
    const res = await fetch(current ? `${base}/${encodeURIComponent(current.id)}` : base, {
      method: current ? "PUT" : "POST",
      headers: { "Content-Type": "application/json" },
      // The first save of an invoice made from a billing note links it to the note; once it is saved (`current`), never again.
      body: JSON.stringify(current ? { ...body, expectedUpdatedAt: current.updatedAt } : fromBilling ? { ...body, billingNoteId: fromBilling.id } : body),
    });
    if (!res.ok) {
      showError(await errorMessageOf(res, ordering ? "บันทึก PO ลูกค้าไม่สำเร็จ" : "บันทึกร่างไม่สำเร็จ"));
      return null;
    }
    const doc: EditorDocument = await res.json();
    setCurrent(doc);
    setSavedSnapshot(JSON.stringify(draft));
    return doc;
  };

  const onSaveClick = async () => {
    if (busy) return;
    setBusy("save");
    try {
      const doc = await save();
      if (doc) onSaved(doc);
    } catch {
      showError(`${ordering ? "บันทึก PO ลูกค้าไม่สำเร็จ" : "บันทึกร่างไม่สำเร็จ"} ตรวจสอบการเชื่อมต่อแล้วลองใหม่`);
    } finally {
      setBusy(null);
    }
  };

  /** External mode: records the outside invoice — issued at once, never a draft. */
  const onRecordClick = async () => {
    if (busy) return;
    setAttempted(true);
    if (problems.first || firstExternal) {
      setTimeout(() => document.querySelector<HTMLElement>("[aria-invalid='true']")?.focus(), 0);
      return;
    }
    // A delivery paid in full by its deposit comes to nothing — and is still recorded.
    if (totals.totalSatang < 0 || (totals.totalSatang === 0 && !(totals.depositSatang > 0))) return showError("ยอดรวมต้องมากกว่า 0 บาท");
    if (input.lines.some((l) => l.isMachine) && !input.customerId) {
      return showError("มีเครื่องที่ต้องลงทะเบียน — กรุณาเลือกผู้ติดต่อของลูกค้าที่จะผูกเครื่องไว้");
    }
    setBusy("issue");
    try {
      const res = await fetch("/api/accounting/documents/external", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...input, ...externalFields }),
      });
      if (!res.ok) {
        showError(await errorMessageOf(res, "บันทึกเอกสารไม่สำเร็จ"));
        return;
      }
      const doc: EditorDocument = await res.json();
      setSavedSnapshot(JSON.stringify(draft)); // nothing left unsaved
      onIssued(doc);
    } catch {
      showError("บันทึกเอกสารไม่สำเร็จ ตรวจสอบการเชื่อมต่อแล้วลองใหม่");
    } finally {
      setBusy(null);
    }
  };

  const issueIssues = issueProblems(input, totals);
  const onIssueClick = async () => {
    if (busy) return;
    setAttempted(true);
    setTaxIdRefused(false);
    if (problems.first) {
      setTimeout(() => document.querySelector<HTMLElement>("[aria-invalid='true']")?.focus(), 0);
      return;
    }
    if (!seller) return showError("ยังไม่ได้ตั้งข้อมูลบริษัทสำหรับพิมพ์บนเอกสาร — ไปที่ ตั้งค่าบัญชี ก่อน");
    if (issueIssues.length > 0) {
      // No tax id and no tick: the cursor goes to the box, and its yellow line turns red.
      if (issueIssues[0] === BUYER_TAX_ID_NEEDED) {
        setTaxIdRefused(true);
        setTimeout(() => document.getElementById("inv-buyerTaxId")?.focus(), 0);
      }
      return showError(issueIssues[0]);
    }
    setBusy("issue");
    try {
      const doc = dirty || !current ? await save() : current;
      if (!doc) return;
      const next = await fetch(`/api/accounting/documents/next-number?type=INV&date=${encodeURIComponent(doc.issueDate)}`, { cache: "no-store" });
      const preview = next.ok ? ((await next.json())?.docNo as string) : null;
      setConfirm({ docNo: preview, doc });
    } catch {
      showError("ส่งข้อมูลไม่สำเร็จ ตรวจสอบการเชื่อมต่อแล้วลองใหม่");
    } finally {
      setBusy(null);
    }
  };

  const issueNow = async (): Promise<string | null> => {
    if (!confirm) return null;
    const res = await fetch(`/api/accounting/documents/${encodeURIComponent(confirm.doc.id)}/issue`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ expectedUpdatedAt: confirm.doc.updatedAt }),
    });
    if (!res.ok) return errorMessageOf(res, "ออกเอกสารไม่สำเร็จ");
    const issued: EditorDocument = await res.json();
    setSavedSnapshot(JSON.stringify(draft)); // nothing left unsaved — leave without the browser's warning
    onIssued(issued);
    return null;
  };

  /**
   * Billing mode: makes the note (POST) — or, when this editor is open on one (or has just made one), saves it (PUT with the
   * page's updatedAt, so a note changed since is refused). Nothing is sent until it is complete; the server works out the
   * totals again and refuses what the browser's rules missed.
   */
  const onBillingClick = async () => {
    if (busy) return;
    setAttempted(true);
    if (problems.first) {
      setTimeout(() => document.querySelector<HTMLElement>("[aria-invalid='true']")?.focus(), 0);
      return;
    }
    if (totals.totalSatang <= 0) return showError("ยอดรวมต้องมากกว่า 0 บาท");
    const failed = current ? "บันทึกการแก้ไขไม่สำเร็จ" : "ออกใบวางบิลไม่สำเร็จ";
    setBusy("save");
    try {
      const res = await fetch(current ? `/api/accounting/billing-notes/${encodeURIComponent(current.id)}` : "/api/accounting/billing-notes", {
        method: current ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(current ? { ...input, kind: "items", expectedUpdatedAt: current.updatedAt } : { ...input, kind: "items" }),
      });
      if (!res.ok) {
        showError(await errorMessageOf(res, failed));
        return;
      }
      const doc: EditorDocument = await res.json();
      setCurrent(doc);
      setSavedSnapshot(JSON.stringify(draft)); // nothing left unsaved — leave without the browser's warning
      onSaved(doc);
    } catch {
      showError(`${failed} ตรวจสอบการเชื่อมต่อแล้วลองใหม่`);
    } finally {
      setBusy(null);
    }
  };

  const lineTotal = (i: number) => {
    const l = forTotals(input.lines)[i];
    return lineGrossSatang(l) - l.discountSatang;
  };

  return (
    <div className="space-y-6">
      {error && (
        <p ref={errorRef} role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </p>
      )}
      {attempted && (firstExternal || problems.first) && (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          ยังบันทึกไม่ได้: {firstExternal ?? problems.first}
        </p>
      )}

      {billing && (
        <p className="rounded-xl border border-violet-200 bg-violet-50 px-4 py-3 text-sm text-violet-900" data-testid="billing-banner">
          ใบวางบิลแบบพิมพ์รายการเอง — แจ้งยอดให้ลูกค้าเท่านั้น ยังไม่เป็นลูกหนี้และยังไม่นับเป็นยอดขาย (รับเงินผ่านใบแจ้งหนี้)
        </p>
      )}
      {billing && billingLocked && (
        <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900" data-testid="billing-locked-banner">
          ใบวางบิลนี้มีใบแจ้งหนี้ {billingLocked.invoiceNo ?? "(ร่าง)"} แล้ว — แก้ได้เฉพาะผู้ขายและหมายเหตุ
        </p>
      )}
      {!billing && fromBilling && (
        <p className="rounded-xl border border-violet-200 bg-violet-50 px-4 py-3 text-sm text-violet-900" data-testid="from-billing-banner">
          สร้างจากใบวางบิล {fromBilling.docNo ?? ""} — ตรวจรายการแล้วบันทึกร่างหรือออกใบแจ้งหนี้
        </p>
      )}
      {ordering && (
        <p className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900" data-testid="order-banner">
          PO ลูกค้ายังไม่นับเป็นยอดขาย — จะเป็นยอดขายเมื่อส่งของและออกใบแจ้งหนี้ (ส่งทีละส่วนได้) ระหว่างนี้แสดงในส่วน «ยอดรอส่งของ» บน dashboard
        </p>
      )}
      {!ordering && order && draft.salesOrderId && (
        <p className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900" data-testid="delivery-banner">
          ส่งของจาก PO ลูกค้า <span className="font-semibold">{order.customerPoNo}</span> — ส่งไม่ครบแก้จำนวนลงได้ ที่เหลือยังค้างใน PO
        </p>
      )}

      {external && (
        <section className="bg-amber-50/60 rounded-2xl border border-amber-200 p-5 space-y-4" aria-labelledby="inv-external">
          <div>
            <h2 id="inv-external" className="text-base font-bold text-gray-900">เอกสารที่ออกจากที่อื่น</h2>
            <p className="text-sm text-gray-600">
              ใส่เลขที่และยอดตามเอกสารจริง ระบบไม่ใช้เลขรันของตัวเองกับใบนี้ — บันทึกแล้วเข้าลูกหนี้และรายการขายใน dashboard ทันที
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="inv-docNo" className={LABEL}>เลขที่ตามเอกสารจริง <span className="text-red-500">*</span></label>
              <input id="inv-docNo" className={inputClass(!!shownExternal.docNo)} maxLength={EXTERNAL_LIMITS.docNo}
                aria-invalid={!!shownExternal.docNo || undefined} value={draft.docNo} onChange={(e) => set({ docNo: e.target.value })} />
              <Problem id="inv-docNo-error">{shownExternal.docNo}</Problem>
            </div>
            <div>
              <label htmlFor="inv-externalNote" className={LABEL}>เก็บต้นฉบับไว้ที่ <span className="text-red-500">*</span></label>
              <input id="inv-externalNote" list="inv-externalNote-options" placeholder="เช่น แฟ้มใบกำกับ 2569 ตู้ 2"
                className={inputClass(!!shownExternal.externalNote)} maxLength={EXTERNAL_LIMITS.externalNote}
                aria-invalid={!!shownExternal.externalNote || undefined} value={draft.externalNote} onChange={(e) => set({ externalNote: e.target.value })} />
              <datalist id="inv-externalNote-options">
                {noteSuggestions.map((n) => (
                  <option key={n} value={n} />
                ))}
              </datalist>
              <Problem id="inv-externalNote-error">{shownExternal.externalNote}</Problem>
            </div>
          </div>
        </section>
      )}

      <section className="bg-white rounded-2xl border border-gray-200 p-5 space-y-4" aria-labelledby="inv-customer">
        <h2 id="inv-customer" className="text-base font-bold text-gray-900">ลูกค้า</h2>
        <fieldset disabled={locked} className="space-y-4 min-w-0">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label htmlFor="inv-companyId" className={LABEL}>บริษัทลูกค้า (เลือกแล้วเติมที่อยู่และเลขภาษีให้)</label>
            <SearchableDropdown
              id="inv-companyId"
              value={draft.companyId}
              onChange={pickCompany}
              placeholder={lookups.status === "loading" ? "กำลังโหลดรายชื่อ…" : "เลือกบริษัท หรือพิมพ์ข้อมูลเองด้านล่าง"}
              options={[{ value: "", label: "— ไม่เลือก (พิมพ์เอง) —" }, ...lookups.companies.map((c) => ({ value: c.id, label: c.name, subLabel: c.taxId || undefined }))]}
              buttonClassName="h-[42px] rounded-xl !border-gray-200"
            />
          </div>
          <div>
            <label htmlFor="inv-customerId" className={LABEL}>ผู้ติดต่อ</label>
            <fieldset disabled={!draft.companyId} className="contents">
              <SearchableDropdown
                id="inv-customerId"
                value={draft.customerId}
                onChange={(customerId) => set({ customerId })}
                placeholder={draft.companyId ? "เลือกผู้ติดต่อ" : "เลือกบริษัทก่อน"}
                options={[{ value: "", label: "— ไม่ระบุ —" }, ...contacts.map((c) => ({ value: c.id, label: c.name }))]}
                searchable={contacts.length > 8}
                buttonClassName="h-[42px] rounded-xl !border-gray-200"
              />
            </fieldset>
          </div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label htmlFor="inv-buyerName" className={LABEL}>ชื่อลูกค้าที่พิมพ์ในเอกสาร <span className="text-red-500">*</span></label>
            <input id="inv-buyerName" className={inputClass(!!shown.fields.buyerName)} maxLength={INVOICE_LIMITS.buyerName}
              aria-invalid={!!shown.fields.buyerName || undefined} value={draft.buyerName} onChange={(e) => set({ buyerName: e.target.value })} />
            <Problem id="inv-buyerName-error">{shown.fields.buyerName}</Problem>
          </div>
          <div className="grid grid-cols-[1fr_auto] gap-3">
            <div>
              <label htmlFor="inv-buyerTaxId" className={LABEL}>เลขประจำตัวผู้เสียภาษี</label>
              <input id="inv-buyerTaxId" inputMode="numeric" className={inputClass(!!taxIdProblem, taxIdOff)} maxLength={INVOICE_LIMITS.buyerTaxId}
                disabled={taxIdOff} aria-invalid={!!taxIdProblem || undefined} aria-describedby={taxIdProblem ? "inv-buyerTaxId-error" : undefined}
                value={draft.buyerTaxId} onChange={(e) => set({ buyerTaxId: e.target.value })} />
              {taxIdWarning(draft.buyerTaxId) && <p className="mt-1 text-sm text-amber-700">{taxIdWarning(draft.buyerTaxId)}</p>}
              {asksTaxId && (
                <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1">
                  <input id="inv-buyerNoTaxId" type="checkbox" className="h-4 w-4 accent-sky-600" checked={draft.buyerNoTaxId}
                    onChange={(e) => set({ buyerNoTaxId: e.target.checked, ...(e.target.checked ? { buyerTaxId: "" } : {}) })} />
                  <label htmlFor="inv-buyerNoTaxId" className="text-sm font-medium text-gray-800">ลูกค้าไม่มีเลขผู้เสียภาษี</label>
                  <span className="text-xs text-gray-500">(บุคคลธรรมดา / บริษัทต่างประเทศ)</span>
                </div>
              )}
              {draftTaxIdLine && !taxIdProblem && <p className="mt-1 text-sm text-amber-700">{ordering ? ORDER_TAX_ID_LINE : DRAFT_TAX_ID_LINE}</p>}
              <Problem id="inv-buyerTaxId-error">{taxIdProblem}</Problem>
            </div>
            <div>
              <label htmlFor="inv-buyerBranch" className={LABEL}>สาขา</label>
              <input id="inv-buyerBranch" className={`${inputClass(!!shown.fields.buyerBranch)} w-36`} placeholder="สำนักงานใหญ่"
                aria-invalid={!!shown.fields.buyerBranch || undefined} aria-describedby={shown.fields.buyerBranch ? "inv-buyerBranch-error" : undefined}
                value={draft.buyerBranch} onChange={(e) => set({ buyerBranch: e.target.value })} />
            </div>
            <div className="col-span-2 -mt-2">
              <Problem id="inv-buyerBranch-error">{shown.fields.buyerBranch}</Problem>
            </div>
          </div>
        </div>
        <div>
          <label htmlFor="inv-buyerAddress" className={LABEL}>ที่อยู่ลูกค้าที่พิมพ์ในเอกสาร{!billing && draft.isTaxInvoice && <span className="text-red-500"> *</span>}</label>
          <textarea id="inv-buyerAddress" rows={2} className={`${inputClass()} resize-none`} maxLength={INVOICE_LIMITS.buyerAddress}
            value={draft.buyerAddress} onChange={(e) => set({ buyerAddress: e.target.value })} />
        </div>
        </fieldset>
      </section>

      <section className="bg-white rounded-2xl border border-gray-200 p-5 space-y-4" aria-labelledby="inv-doc">
        <h2 id="inv-doc" className="text-base font-bold text-gray-900">{ordering ? "PO ของลูกค้า" : billing ? "ใบวางบิล" : "เอกสาร"}</h2>
        <div className={`grid grid-cols-1 sm:grid-cols-2 gap-4 ${billing ? "lg:grid-cols-3" : "lg:grid-cols-4"}`}>
          <fieldset disabled={locked} className="contents">
          <div>
            <label htmlFor="inv-issueDate" className={LABEL}>
              {external ? "วันที่ตามเอกสารจริง" : ordering ? "วันที่ของ PO" : billing ? "วันที่วางบิล" : "วันที่ออกเอกสาร"} <span className="text-red-500">*</span>
            </label>
            <DatePicker
              id="inv-issueDate"
              selected={draft.issueDate ? new Date(`${draft.issueDate}T00:00:00`) : null}
              onChange={(date) => set({ issueDate: date ? toLocalDateString(date) : "" })}
              className={inputClass(!!shown.fields.issueDate)}
            />
            <Problem id="inv-issueDate-error">{shown.fields.issueDate}</Problem>
          </div>
          <div>
            <label htmlFor="inv-creditDays" className={LABEL}>{ordering ? "เครดิตตาม PO (วัน)" : "เครดิต (วัน)"}</label>
            <input id="inv-creditDays" inputMode="numeric" className={inputClass(!!shown.fields.creditDays)}
              aria-invalid={!!shown.fields.creditDays || undefined} value={draft.creditDays} onChange={(e) => set({ creditDays: e.target.value })} />
            <Problem id="inv-creditDays-error">{shown.fields.creditDays}</Problem>
            {!ordering && dueDate && <p className="mt-1 text-xs text-gray-500">ครบกำหนด {formatDisplayDate(dueDate)}</p>}
          </div>
          </fieldset>
          {!billing && (
            <div>
              <label htmlFor="inv-customerPoNo" className={LABEL}>เลขที่ PO ลูกค้า{ordering && <span className="text-red-500"> *</span>}</label>
              <input id="inv-customerPoNo" className={inputClass(!!shown.fields.customerPoNo)} maxLength={INVOICE_LIMITS.customerPoNo}
                aria-invalid={!!shown.fields.customerPoNo || undefined} readOnly={!ordering && !!draft.salesOrderId}
                value={draft.customerPoNo} onChange={(e) => set({ customerPoNo: e.target.value })} />
              <Problem id="inv-customerPoNo-error">{shown.fields.customerPoNo}</Problem>
              {/* The number is kept (list, search, link to the PO) but not printed — the owner, 2026-12-10. Not on the PO form (it IS the PO) nor an outside invoice. */}
              {!ordering && !external && <p className="mt-1 text-xs text-gray-500">(ไม่แสดงในเอกสาร)</p>}
            </div>
          )}
          {billing ? (
            <div>
              <label htmlFor="inv-salespersonId" className={LABEL}>ผู้ขาย</label>
              <SalespersonPicker id="inv-salespersonId" value={draft.salespersonId} onChange={(salespersonId) => set({ salespersonId })}
                people={lookups.salespeople} loading={lookups.status === "loading"} buttonClassName="h-[42px] rounded-xl !border-gray-200" />
              <p className="mt-1 text-xs text-gray-500">พิมพ์ชื่อที่ยังไม่มีเพื่อเพิ่มเซลล์ใหม่</p>
            </div>
          ) : (
            <div>
              <label htmlFor="inv-salespersonId" className={LABEL}>เซลล์</label>
              <SearchableDropdown id="inv-salespersonId" value={draft.salespersonId} onChange={(salespersonId) => set({ salespersonId })}
                placeholder="— ไม่ระบุ —" options={[{ value: "", label: "— ไม่ระบุ —" }, ...lookups.salespeople.map((s) => ({ value: s.id, label: s.name }))]}
                searchable={lookups.salespeople.length > 8} buttonClassName="h-[42px] rounded-xl !border-gray-200" />
            </div>
          )}
        </div>
        {!billing && (
          <div>
            <label htmlFor="inv-projectName" className={LABEL}>ชื่อโปรเจค / งาน (แสดงใต้ชื่อลูกค้าในรายการ)</label>
            <input id="inv-projectName" className={inputClass()} maxLength={INVOICE_LIMITS.projectName}
              value={draft.projectName} onChange={(e) => set({ projectName: e.target.value })} />
          </div>
        )}
        {ordering && (
          <div className="grid grid-cols-1 md:grid-cols-[14rem_1fr] gap-4">
            <div>
              <label htmlFor="inv-expectedDeliveryDate" className={LABEL}>กำหนดส่งของ</label>
              <DatePicker
                id="inv-expectedDeliveryDate"
                selected={draft.expectedDeliveryDate ? new Date(`${draft.expectedDeliveryDate}T00:00:00`) : null}
                onChange={(date) => set({ expectedDeliveryDate: date ? toLocalDateString(date) : "" })}
                className={inputClass(!!shown.fields.expectedDeliveryDate)}
              />
              <Problem id="inv-expectedDeliveryDate-error">{shown.fields.expectedDeliveryDate}</Problem>
            </div>
            <div>
              <label htmlFor="inv-storageNote" className={LABEL}>เก็บ PO ตัวจริงไว้ที่ (ไม่ต้องแนบไฟล์)</label>
              <input id="inv-storageNote" className={inputClass(!!shown.fields.storageNote)} maxLength={ORDER_LIMITS.storageNote}
                placeholder="เช่น อีเมลลูกค้า 18 พ.ย. / แฟ้ม PO ลูกค้า 2569" aria-invalid={!!shown.fields.storageNote || undefined}
                value={draft.storageNote} onChange={(e) => set({ storageNote: e.target.value })} />
              <Problem id="inv-storageNote-error">{shown.fields.storageNote}</Problem>
            </div>
          </div>
        )}
      </section>

      <section className="bg-white rounded-2xl border border-gray-200 p-5 space-y-4" aria-labelledby="inv-lines">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="inv-lines" className="text-base font-bold text-gray-900">รายการสินค้า / บริการ</h2>
          <fieldset disabled={locked} className="w-56 min-w-0">
            <SearchableDropdown
              id="inv-priceMode"
              value={draft.priceMode}
              onChange={(v) => set({ priceMode: v === "inclusive" ? "inclusive" : "exclusive" })}
              options={[
                { value: "exclusive", label: "ราคายังไม่รวม VAT" },
                { value: "inclusive", label: "ราคารวม VAT แล้ว" },
              ]}
              searchable={false}
              buttonClassName="h-[38px] rounded-xl !border-gray-200"
            />
          </fieldset>
        </div>
        <Problem id="inv-lines-error">{shown.fields.lines}</Problem>

        <fieldset disabled={locked} className="space-y-4 min-w-0">
        <ol className="space-y-3">
          {draft.lines.map((line, i) => {
            const p = shown.lines[i] ?? {};
            const id = (field: string) => `inv-line-${i}-${field}`;
            return (
              <li key={line.key} className="rounded-xl border border-gray-200 p-4 space-y-3" data-testid="invoice-line">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="text-sm font-bold text-gray-500 w-6">{i + 1}.</span>
                  <div className="w-36">
                    <SearchableDropdown
                      id={id("lineType")}
                      value={line.lineType}
                      onChange={(v) => setLine(line.key, { lineType: v === "service" ? "service" : "goods", isMachine: v === "service" ? false : line.isMachine })}
                      options={[
                        { value: "goods", label: "สินค้า" },
                        { value: "service", label: "บริการ" },
                      ]}
                      searchable={false}
                      buttonClassName="h-[38px] rounded-xl !border-gray-200"
                    />
                  </div>
                  <div className="flex-1 min-w-48">
                    <SearchableDropdown
                      id={id("productId")}
                      value={line.productId}
                      onChange={(v) => pickProduct(line.key, v)}
                      placeholder="เลือกจากแคตตาล็อก (ไม่บังคับ)"
                      options={[{ value: "", label: "— ไม่ใช้แคตตาล็อก —" }, ...lookups.products.map((p) => ({ value: p.id, label: p.title }))]}
                      buttonClassName="h-[38px] rounded-xl !border-gray-200"
                    />
                  </div>
                  {draft.lines.length > 1 && (
                    <button type="button" onClick={() => set({ lines: draft.lines.filter((l) => l.key !== line.key) })}
                      className="px-3 py-1.5 text-sm rounded-lg border border-red-200 text-red-600 hover:bg-red-50" aria-label={`ลบรายการที่ ${i + 1}`}>
                      ลบ
                    </button>
                  )}
                </div>
                <div>
                  <label htmlFor={id("name")} className="sr-only">ชื่อรายการที่ {i + 1}</label>
                  <input id={id("name")} placeholder="ชื่อรายการที่พิมพ์ในเอกสาร" className={inputClass(!!p.name)} maxLength={INVOICE_LIMITS.name}
                    aria-invalid={!!p.name || undefined} value={line.name} onChange={(e) => setLine(line.key, { name: e.target.value })} />
                  <Problem id={id("name-error")}>{p.name}</Problem>
                </div>
                <div>
                  <label htmlFor={id("description")} className="sr-only">รายละเอียดรายการ {i + 1}</label>
                  <textarea id={id("description")} rows={2} placeholder="รายละเอียด (พิมพ์ใต้ชื่อในเอกสาร ถ้ามี)" className={`${inputClass()} resize-y`}
                    maxLength={INVOICE_LIMITS.description} value={line.description} onChange={(e) => setLine(line.key, { description: e.target.value })} />
                </div>
                <div className={`grid grid-cols-2 gap-3 ${billing ? "sm:grid-cols-6" : "sm:grid-cols-5"}`}>
                  <div>
                    <label htmlFor={id("qty")} className="block text-xs font-semibold text-gray-600 mb-1">{line.sourceLineId ? "จำนวนที่ส่งรอบนี้" : "จำนวน"}</label>
                    <input id={id("qty")} inputMode="decimal" className={inputClass(!!p.qty)} aria-invalid={!!p.qty || undefined}
                      value={line.qty} onChange={(e) => setLine(line.key, { qty: e.target.value })} />
                    <Problem id={id("qty-error")}>{p.qty}</Problem>
                    <DeliveryHint line={orderLines.get(line.sourceLineId)} />
                  </div>
                  <div>
                    <label htmlFor={id("unit")} className="block text-xs font-semibold text-gray-600 mb-1">หน่วย</label>
                    <input id={id("unit")} className={inputClass()} maxLength={INVOICE_LIMITS.unit} placeholder="เครื่อง / ชิ้น / งาน"
                      value={line.unit} onChange={(e) => setLine(line.key, { unit: e.target.value })} />
                  </div>
                  <div>
                    <label htmlFor={id("unitPrice")} className="block text-xs font-semibold text-gray-600 mb-1">ราคา/หน่วย (บาท)</label>
                    <input id={id("unitPrice")} inputMode="decimal" className={`${inputClass(!!p.unitPriceSatang)} text-right`}
                      aria-invalid={!!p.unitPriceSatang || undefined} value={line.unitPrice} onChange={(e) => setLine(line.key, { unitPrice: e.target.value })} />
                    <Problem id={id("unitPrice-error")}>{p.unitPriceSatang}</Problem>
                  </div>
                  <div>
                    <label htmlFor={id("discount")} className="block text-xs font-semibold text-gray-600 mb-1">ส่วนลด (บาท)</label>
                    <input id={id("discount")} inputMode="decimal" className={`${inputClass(!!p.discountSatang)} text-right`}
                      aria-invalid={!!p.discountSatang || undefined} value={line.discount} onChange={(e) => setLine(line.key, { discount: e.target.value })} />
                    <Problem id={id("discount-error")}>{p.discountSatang}</Problem>
                  </div>
                  {billing && (
                    <div>
                      <label htmlFor={id("wht")} className="block text-xs font-semibold text-gray-600 mb-1">หัก ณ ที่จ่าย</label>
                      <SearchableDropdown
                        id={id("wht")}
                        value={line.wht}
                        onChange={(v) => setLine(line.key, { wht: v })}
                        options={whtOptions(line.wht)}
                        searchable={false}
                        buttonClassName="h-[42px] rounded-xl !border-gray-200"
                      />
                      <Problem id={id("wht-error")}>{p.whtPercent}</Problem>
                    </div>
                  )}
                  <div>
                    <p className="block text-xs font-semibold text-gray-600 mb-1">จำนวนเงิน</p>
                    <p className="px-3 py-2 text-right font-semibold tabular-nums" data-testid="line-total">{formatSatang(lineTotal(i))}</p>
                  </div>
                </div>
                {line.lineType === "goods" && !billing && (
                  <div className="space-y-3">
                    <label className="inline-flex items-center gap-2 text-sm text-gray-700">
                      <input type="checkbox" checked={line.isMachine} onChange={(e) => setLine(line.key, { isMachine: e.target.checked })} className="h-4 w-4" />
                      ลงทะเบียนเป็นเครื่องของลูกค้า (เก็บ Serial / ประกัน — เครื่องชั่ง เครื่องมือ ไม่ใช่อะไหล่)
                    </label>
                    {line.isMachine && (
                      <div className={`grid grid-cols-1 gap-3 ${ordering ? "sm:grid-cols-[10rem_1fr]" : "sm:grid-cols-[1fr_10rem]"}`}>
                        {ordering ? (
                          <p className="text-xs text-gray-500 sm:order-2 self-end pb-2">Serial ใส่ตอนส่งของ (ออกใบแจ้งหนี้) — ระบบลงทะเบียนเครื่องตอนนั้น</p>
                        ) : (
                          <div>
                            <label htmlFor={id("serials")} className="block text-xs font-semibold text-gray-600 mb-1">Serial Number (คั่นด้วยจุลภาคหรือขึ้นบรรทัดใหม่ — ใส่ทีหลังได้)</label>
                            <textarea id={id("serials")} rows={2} className={`${inputClass(!!p.serials)} resize-none`} maxLength={INVOICE_LIMITS.serials}
                              aria-invalid={!!p.serials || undefined} value={line.serials} onChange={(e) => setLine(line.key, { serials: e.target.value })} />
                            <Problem id={id("serials-error")}>{p.serials}</Problem>
                          </div>
                        )}
                        <div>
                          <label htmlFor={id("warrantyMonths")} className="block text-xs font-semibold text-gray-600 mb-1">ประกัน (เดือน)</label>
                          <input id={id("warrantyMonths")} inputMode="numeric" placeholder="เช่น 12" className={inputClass(!!p.warrantyMonths)}
                            aria-invalid={!!p.warrantyMonths || undefined} value={line.warrantyMonths} onChange={(e) => setLine(line.key, { warrantyMonths: e.target.value })} />
                          <Problem id={id("warrantyMonths-error")}>{p.warrantyMonths}</Problem>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ol>
        <button type="button" onClick={() => set({ lines: [...draft.lines, emptyLine()] })} disabled={draft.lines.length >= INVOICE_LIMITS.lines}
          className="px-4 py-2 rounded-xl border border-sky-200 text-sky-700 font-semibold hover:bg-sky-50 disabled:opacity-50">
          + เพิ่มรายการ
        </button>
        </fieldset>
      </section>

      <section className="bg-white rounded-2xl border border-gray-200 p-5 grid grid-cols-1 lg:grid-cols-[1fr_22rem] gap-6" aria-labelledby="inv-totals">
        <div className="space-y-4">
          <div>
            <label htmlFor="inv-note" className={LABEL}>หมายเหตุ (พิมพ์ในเอกสาร)</label>
            <textarea id="inv-note" rows={3} className={`${inputClass()} resize-none`} maxLength={INVOICE_LIMITS.note}
              value={draft.note} onChange={(e) => set({ note: e.target.value })} />
          </div>
          {!ordering && !billing && (
            <label className="flex items-start gap-2 text-sm text-gray-700">
              <input type="checkbox" className="h-4 w-4 mt-0.5" checked={draft.isTaxInvoice}
                onChange={(e) => set({ isTaxInvoice: e.target.checked, taxInvoiceAuto: false })} />
              <span>
                ออกใบกำกับภาษีพร้อมใบแจ้งหนี้นี้
                <span className="block text-xs text-gray-500">
                  ขายสินค้า: ออกพร้อมกันตอนส่งของ · งานบริการล้วน: ไม่ต้องติ๊ก — ระบบจะออกใบเสร็จรับเงิน/ใบกำกับภาษีให้ตอนรับเงิน
                  {!draft.taxInvoiceAuto && " (ตั้งเองแล้ว)"}
                </span>
              </span>
            </label>
          )}
        </div>
        <div>
          <h2 id="inv-totals" className="sr-only">สรุปยอด</h2>
          <dl className="grid grid-cols-[1fr_auto] gap-y-1.5 tabular-nums text-sm" data-testid="invoice-totals">
            <dt className="text-gray-600">รวมเป็นเงิน</dt>
            <dd className="text-right">{formatSatang(totals.subtotalSatang)}</dd>
            <dt className="text-gray-600 self-center"><label htmlFor="inv-discount">ส่วนลดท้ายบิล (บาท)</label></dt>
            <dd>
              <fieldset disabled={locked} className="contents">
                <input id="inv-discount" inputMode="decimal" className={`${inputClass(!!shown.fields.discountSatang)} text-right w-36 ml-auto block py-1`}
                  aria-invalid={!!shown.fields.discountSatang || undefined} value={draft.discount} onChange={(e) => set({ discount: e.target.value, discountTouched: true })} />
              </fieldset>
            </dd>
            {shown.fields.discountSatang && <dd className="col-span-2 text-sm text-red-600 text-right">{shown.fields.discountSatang}</dd>}
            {!ordering && order && draft.salesOrderId && (order.depositLeftSatang > 0 || draft.deposit.trim() !== "") && (
              <>
                <dt className="text-gray-600 self-center"><label htmlFor="inv-deposit">หักเงินมัดจำ (ก่อน VAT)</label></dt>
                <dd>
                  <input id="inv-deposit" inputMode="decimal" className={`${inputClass(!!shown.fields.depositSatang)} text-right w-36 ml-auto block py-1`}
                    aria-invalid={!!shown.fields.depositSatang || undefined} value={draft.deposit}
                    onChange={(e) => set({ deposit: e.target.value, depositTouched: true })} />
                </dd>
                <dd className="col-span-2 text-xs text-gray-500 text-right" data-testid="deposit-hint">
                  มัดจำของ PO นี้ที่ยังไม่ได้หัก {formatSatang(order.depositLeftSatang)} บาท
                </dd>
                {shown.fields.depositSatang && <dd className="col-span-2 text-sm text-red-600 text-right">{shown.fields.depositSatang}</dd>}
              </>
            )}
            <dt className="text-gray-600">มูลค่าก่อนภาษี</dt>
            <dd className="text-right">{formatSatang(totals.vatBaseSatang)}</dd>
            {external ? (
              <>
                <dt className="text-gray-600 self-center"><label htmlFor="inv-vatOverride">ภาษีมูลค่าเพิ่ม {vatRate}% (ตามเอกสาร)</label></dt>
                <dd>
                  <input id="inv-vatOverride" inputMode="decimal" placeholder={formatSatang(computedTotals.vatSatang)}
                    className={`${inputClass(!!shownExternal.vatSatangOverride)} text-right w-36 ml-auto block py-1`}
                    aria-invalid={!!shownExternal.vatSatangOverride || undefined}
                    value={draft.vatOverride} onChange={(e) => set({ vatOverride: e.target.value })} />
                </dd>
                {shownExternal.vatSatangOverride && <dd className="col-span-2 text-sm text-red-600 text-right">{shownExternal.vatSatangOverride}</dd>}
              </>
            ) : (
              <>
                <dt className="text-gray-600">ภาษีมูลค่าเพิ่ม {vatRate}%</dt>
                <dd className="text-right">{formatSatang(totals.vatSatang)}</dd>
              </>
            )}
            <dt className="font-bold text-gray-900 border-t border-gray-200 pt-2">ยอดรวมสุทธิ</dt>
            <dd className="font-bold text-gray-900 text-right border-t border-gray-200 pt-2">{formatSatang(totals.totalSatang)}</dd>
            {billing && (
              <>
                <dt className="text-gray-600 pt-1">หักภาษี ณ ที่จ่าย</dt>
                <dd className="text-right pt-1" data-testid="billing-wht">{formatSatang(billingWht)}</dd>
                <dt className="font-bold text-gray-900">ยอดชำระ (หลังหัก ณ ที่จ่าย)</dt>
                <dd className="font-bold text-gray-900 text-right" data-testid="billing-payable">{formatSatang(totals.totalSatang - billingWht)}</dd>
              </>
            )}
          </dl>
        </div>
      </section>

      <div className="flex flex-wrap items-center gap-3">
        {!ordering && !billing && (
          <button type="button" onClick={() => setShowPreview((v) => !v)} className="px-4 py-2.5 rounded-xl border border-gray-300 font-semibold text-gray-700 hover:bg-gray-50">
            {showPreview ? "ซ่อนตัวอย่างเอกสาร" : "ดูตัวอย่างเอกสาร"}
          </button>
        )}
        {onDeleteDraft && current && (
          <button type="button" onClick={onDeleteDraft} className="px-4 py-2.5 rounded-xl border border-red-200 text-red-600 font-semibold hover:bg-red-50">
            {ordering ? "ลบ PO" : "ลบร่าง"}
          </button>
        )}
        <div className="ml-auto flex flex-wrap gap-3">
          {billing ? (
            <button type="button" onClick={() => void onBillingClick()} disabled={!!busy}
              className="px-5 py-2.5 rounded-xl bg-green-600 text-white font-semibold hover:bg-green-700 disabled:opacity-60 flex items-center gap-2">
              {busy === "save" && <Spinner className="h-4 w-4 text-white" />}
              {current ? "บันทึกการแก้ไข" : "ออกใบวางบิล"}
            </button>
          ) : ordering ? (
            <button type="button" onClick={() => void onSaveClick()} disabled={!!busy}
              className="px-5 py-2.5 rounded-xl bg-green-600 text-white font-semibold hover:bg-green-700 disabled:opacity-60 flex items-center gap-2">
              {busy === "save" && <Spinner className="h-4 w-4 text-white" />}
              บันทึก PO ลูกค้า
            </button>
          ) : external ? (
            <button type="button" onClick={() => void onRecordClick()} disabled={!!busy}
              className="px-5 py-2.5 rounded-xl bg-green-600 text-white font-semibold hover:bg-green-700 disabled:opacity-60 flex items-center gap-2">
              {busy === "issue" && <Spinner className="h-4 w-4 text-white" />}
              บันทึกเอกสาร
            </button>
          ) : (
            <>
              <button type="button" onClick={() => void onSaveClick()} disabled={!!busy}
                className="px-5 py-2.5 rounded-xl border border-sky-300 text-sky-700 font-semibold hover:bg-sky-50 disabled:opacity-60 flex items-center gap-2">
                {busy === "save" && <Spinner className="h-4 w-4 text-sky-600" />}
                บันทึกร่าง
              </button>
              <button type="button" onClick={() => void onIssueClick()} disabled={!!busy}
                className="px-5 py-2.5 rounded-xl bg-green-600 text-white font-semibold hover:bg-green-700 disabled:opacity-60 flex items-center gap-2">
                {busy === "issue" && <Spinner className="h-4 w-4 text-white" />}
                ออกเอกสาร ▸
              </button>
            </>
          )}
        </div>
      </div>

      {showPreview && !ordering && !billing && (
        <InvoicePaper
          draft
          printable={false}
          seller={seller ?? { name: "", address: "", taxId: "", branchCode: "", phone: "", email: "" }}
          // ผู้ขาย and the customer's usual withholding rate, as the issued paper will print them — taken from the lists the form
          // picks from (the issued paper's page gets them from the server).
          whtPercent={Number(lookups.companies.find((c) => c.id === input.companyId)?.whtPercent) || 0}
          doc={{
            ...input,
            salespersonName: lookups.salespeople.find((s) => s.id === input.salespersonId)?.name ?? "",
            docNo: external ? externalFields.docNo || null : null,
            dueDate,
            creditDays: Math.max(0, input.creditDays),
            vatRate,
            ...totals,
            lines: input.lines.map((l, i) => ({ ...l, ...forTotals([l])[0], amountSatang: lineTotal(i) })),
          }}
        />
      )}

      {confirm && (
        <IssueConfirmDialog
          docNo={confirm.docNo}
          title={invoiceTitle(input)}
          buyerName={input.buyerName}
          totalSatang={totals.totalSatang}
          issueDate={input.issueDate}
          onCancel={() => setConfirm(null)}
          onConfirm={issueNow}
        />
      )}
    </div>
  );
}

/** Under a delivery line's quantity: what the PO ordered of it, what went already, what is left. */
function DeliveryHint({ line }: { line: OrderForDelivery["lines"][number] | undefined }) {
  if (!line) return null;
  const n = (q: number) => q.toLocaleString("en-US", { maximumFractionDigits: 2 });
  return (
    <p className="mt-1 text-xs text-gray-500" data-testid="delivery-hint">
      PO สั่ง {n(line.qty)} · ส่งแล้ว {n(line.deliveredQty)} · <span className="font-semibold text-gray-700">เหลือ {n(remainingQty(line))}</span>
    </p>
  );
}

/** "This is what you are about to issue" — the number, who, how much — and that it cannot be edited after. */
function IssueConfirmDialog({
  docNo,
  title,
  buyerName,
  totalSatang,
  issueDate,
  onCancel,
  onConfirm,
}: {
  docNo: string | null;
  title: string;
  buyerName: string;
  totalSatang: number;
  issueDate: string;
  onCancel: () => void;
  onConfirm: () => Promise<string | null>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useModalEscape(ref, () => {
    if (!busy) onCancel();
  });
  const go = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    let problem: string | null;
    try {
      problem = await onConfirm();
    } catch {
      problem = "ออกเอกสารไม่สำเร็จ ตรวจสอบการเชื่อมต่อแล้วลองใหม่";
    }
    setBusy(false);
    if (problem) setError(problem);
  };
  return (
    <div className="fixed inset-0 z-110 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => !busy && onCancel()}></div>
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby="issue-confirm-title" className="relative bg-white rounded-2xl shadow-2xl p-6 w-full max-w-md">
        <h2 id="issue-confirm-title" className="text-lg font-bold text-gray-900 mb-3">ออกเอกสารนี้?</h2>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm mb-4">
          <dt className="text-gray-500">เอกสาร</dt>
          <dd className="font-semibold">{title}</dd>
          <dt className="text-gray-500">จะได้เลขที่</dt>
          <dd className="font-semibold tabular-nums">{docNo ?? "เลขถัดไปของเดือน"}</dd>
          <dt className="text-gray-500">วันที่</dt>
          <dd>{formatDisplayDate(issueDate)}</dd>
          <dt className="text-gray-500">ลูกค้า</dt>
          <dd>{buyerName}</dd>
          <dt className="text-gray-500">ยอดรวมสุทธิ</dt>
          <dd className="font-semibold tabular-nums">{formatSatang(totalSatang)} บาท</dd>
        </dl>
        <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
          ออกแล้วแก้ไขไม่ได้ ถ้าข้อมูลผิดต้องลบหรือยกเลิกแล้วออกใบใหม่ — ระบบจะบันทึกยอดขายใน dashboard ให้อัตโนมัติ
        </p>
        {error && <p role="alert" className="mt-3 text-sm text-red-600">{error}</p>}
        <div className="flex gap-3 mt-6">
          <button type="button" onClick={onCancel} disabled={busy} className="flex-1 px-4 py-2.5 rounded-xl border border-gray-300 font-semibold hover:bg-gray-50 disabled:opacity-60">
            กลับไปแก้
          </button>
          <button type="button" onClick={() => void go()} disabled={busy}
            className="flex-1 px-4 py-2.5 rounded-xl bg-green-600 text-white font-semibold hover:bg-green-700 disabled:opacity-60 flex justify-center items-center gap-2">
            {busy && <Spinner className="h-4 w-4 text-white" />}
            {busy ? "กำลังออก…" : "ยืนยันออกเอกสาร"}
          </button>
        </div>
      </div>
    </div>
  );
}
