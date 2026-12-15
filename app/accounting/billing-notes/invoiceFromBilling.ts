import type { DocLineInput, InvoiceInput } from "../../lib/accounting/invoiceRules";

/**
 * What an invoice made from a ใบวางบิล of typed items opens with (owner, 2026-12-08: money is received through an invoice
 * made from the note) — the note's customer, ผู้ขาย, price mode, bill discount, credit, หมายเหตุ and items, to check and save.
 * Pure: the page that opens the new invoice reads the note, this hands the editor what to fill in.
 */
export type InvoiceSeed = Partial<InvoiceInput> & { lines: DocLineInput[] };

/** The note as GET /api/accounting/billing-notes/[id] answers it (`note`) — only what the invoice takes. */
export interface BillingNoteForInvoice {
  companyId?: string | null;
  customerId?: string | null;
  salespersonId?: string | null;
  buyerName?: string | null;
  buyerAddress?: string | null;
  buyerTaxId?: string | null;
  /** The note's "no tax id" tick (v67) — absent from an older answer. */
  buyerNoTaxId?: boolean | null;
  buyerBranch?: string | null;
  priceMode?: string | null;
  discountSatang?: number | null;
  creditDays?: number | null;
  note?: string | null;
  lines: {
    lineType?: string | null;
    productId?: string | null;
    name?: string | null;
    /** The description printed under the name (v62) — an older answer has none. */
    description?: string | null;
    qty?: number | string | null;
    unit?: string | null;
    unitPriceSatang?: number | string | null;
    discountSatang?: number | string | null;
  }[];
}

const text = (v: unknown): string => (typeof v === "string" ? v : "");

/**
 * Left out on purpose, so the invoice is its own document: the issue date (a new invoice is dated today), the customer's PO
 * no. and the project, the PO link, the deposit and the tax-invoice tick (that follows the items, as ever) — and, on every
 * line, the withholding rate (an invoice has none: it is typed when the money is received), the machine tick, serials,
 * warranty and the PO line.
 */
export function invoiceSeedFromBillingNote(note: BillingNoteForInvoice): InvoiceSeed {
  return {
    companyId: text(note.companyId),
    customerId: text(note.customerId),
    salespersonId: text(note.salespersonId),
    buyerName: text(note.buyerName),
    buyerAddress: text(note.buyerAddress),
    buyerTaxId: text(note.buyerTaxId),
    // The invoice copies the customer — the tick too (v67), but a tax id wins over it.
    buyerNoTaxId: note.buyerNoTaxId === true && text(note.buyerTaxId).trim() === "",
    buyerBranch: text(note.buyerBranch),
    priceMode: note.priceMode === "inclusive" ? "inclusive" : "exclusive",
    discountSatang: Number(note.discountSatang) || 0,
    creditDays: Number(note.creditDays) || 0,
    note: text(note.note),
    lines: note.lines.map((l) => ({
      lineType: l.lineType === "service" ? "service" : "goods",
      productId: text(l.productId),
      name: text(l.name),
      description: text(l.description),
      qty: Number(l.qty),
      unit: text(l.unit),
      unitPriceSatang: Number(l.unitPriceSatang) || 0,
      discountSatang: Number(l.discountSatang) || 0,
      isMachine: false,
      serials: "",
      warrantyMonths: null,
      sourceLineId: "",
    })),
  };
}
