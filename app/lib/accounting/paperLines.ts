// The items of a paper — pure, shared by the invoice's and the credit note's papers (ARCHITECTURE.md §8g).
//
// A document's lines become the paper's `PaperLineIn`s (billingPaperTotals.ts). Under an item's name the owner's FlowAccount
// samples print, one to a line and in this order:
//
//   the line's description        its own line breaks kept — only when there is some
//   S/N: A1, A2                   a machine's serial numbers — only a machine, only when it has some
//
// Moved out of InvoicePaper unchanged, so a credit note lays its items out exactly as the invoice it lowers does.
import { splitSerials, type DocLineInput } from "./invoiceRules";
import type { PaperLineIn } from "./billingPaperTotals";

export function paperLinesOf(lines: readonly DocLineInput[]): PaperLineIn[] {
  return lines.map((l) => {
    const serials = l.isMachine ? splitSerials(l.serials) : [];
    // Under the name, in this order: the line's description (when there is some), then the machine's serial numbers.
    const description = l.description ?? "";
    const detailLines = [...(description.trim() !== "" ? [description] : []), ...(serials.length > 0 ? [`S/N: ${serials.join(", ")}`] : [])];
    return {
      lineType: l.lineType,
      name: l.name,
      qty: l.qty,
      unit: l.unit,
      unitPriceSatang: l.unitPriceSatang,
      discountSatang: l.discountSatang,
      ...(detailLines.length > 0 ? { detailLines } : {}),
    };
  });
}
