import { missingBuyerTaxId } from "../lib/accounting/invoiceRules";

/** The words of the warning on a document's page — kept here so the five pages and their tests say the same. */
export const NO_BUYER_TAX_ID_WARNING = "เอกสารนี้ไม่มีเลขประจำตัวผู้เสียภาษีของลูกค้า — ยังพิมพ์ได้ แต่ควรตรวจก่อนส่งให้ลูกค้า";
/** The small grey line for a document made with the tick. */
export const BUYER_NO_TAX_ID_NOTE = "ลูกค้าไม่มีเลขผู้เสียภาษี (ติ๊กไว้ตอนออกเอกสาร)";

/**
 * The customer's tax id on an ISSUED document's page, above the print button (the owner, 2026-12-15; v67):
 *  • neither a tax id nor the tick (an older document, or one with the tick taken off since): a small amber warning — it still prints, but is worth
 *    a look before it goes to the customer;
 *  • the tick: one small grey line saying so;
 *  • a tax id: nothing.
 * A tax id wins over the tick, as it does when a document is stored. An older answer without the tick counts as no tick.
 * Printing is never blocked, and the paper says nothing of it — this is for the screen.
 */
export default function BuyerTaxIdNotice({ buyerTaxId, buyerNoTaxId }: { buyerTaxId?: string | null; buyerNoTaxId?: boolean | null }) {
  const taxId = typeof buyerTaxId === "string" ? buyerTaxId : "";
  const ticked = buyerNoTaxId === true;
  if (missingBuyerTaxId({ buyerTaxId: taxId, buyerNoTaxId: ticked })) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900" data-testid="no-buyer-tax-id-warning">
        {NO_BUYER_TAX_ID_WARNING}
      </div>
    );
  }
  if (ticked && taxId.trim() === "") {
    return (
      <p className="text-xs text-gray-500" data-testid="buyer-no-tax-id-note">
        {BUYER_NO_TAX_ID_NOTE}
      </p>
    );
  }
  return null;
}
