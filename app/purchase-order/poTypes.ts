// What a purchase order is made of. These lived inside `page.tsx` (a page.tsx exports only its page); the new paper
// (`poPaper.ts` / `PurchaseOrderPaper.tsx`) reads them too, so they moved here — `PoItem` and `PoState` unchanged — and the four optional keys
// below were added (step D.1); `approvedDate` came later (step P.1).

export interface PoItem {
  id: string;
  name: string;
  description: string;
  qty: number;
  unit: string;
  unitPrice: number;
  discount?: number;
  discountType?: "amount" | "percent";
}

export interface PoState {
  id: string;
  docNo: string;
  docDate: string; // yyyy-mm-dd
  deliveryDate: string; // วันที่ต้องการรับสินค้า
  issuedBy: string; // ผู้จัดทำ/ผู้สั่งซื้อ
  companyTaxId: string;
  supplierId?: string;
  supplierCompany: string;
  supplierContact: string;
  supplierPhone: string;
  /**
   * The supplier contact's e-mail, typed on the PO or filled from the supplier picked (a supplier keeps an e-mail since schema v69). OPTIONAL like
   * every key added after the first release: a PO is one JSON blob, so one saved before this has no such key and reads as empty. Printed in the
   * second details group of the paper, when filled.
   */
  supplierEmail?: string;
  supplierAddress: string;
  supplierTaxId: string;
  items: PoItem[];
  discount: number;
  discountType: "amount" | "percent";
  vatEnabled: boolean;
  /** Which arithmetic this document was issued under (lib/quotationTotals.ts).
   *  A FRESH document gets the current one (2026-10-07 on); a new version keeps
   *  its source's, so a saved document without it keeps the original for good. */
  totalsVersion?: number;
  paymentTerms: string;
  deliveryTerms: string;
  note: string;
  /**
   * ผู้อนุมัติ as picked from the salespeople: the person's id, name and signature picture — all three absent = เซ็นมือ (a blank line to sign
   * on). The same three keys and meaning as the quotation's (`quotation/quoteTypes.ts`). OPTIONAL, for the same reason as `supplierEmail`.
   */
  approverId?: string;
  approverName?: string;
  /**
   * The address of the approver's signature picture — a SNAPSHOT of the address the person had when picked (changing their picture later does
   * not touch a PO already saved). Printed on the paper only with an approver name, and only when it is a signature address; the server keeps
   * only a picture in OUR signatures folder on OUR cloud (`withoutForeignPoPictures`), since the paper goes to a supplier.
   */
  approverSignatureUrl?: string;
  /**
   * วันที่อนุมัติ — the date written beside the approver's signature, yyyy-mm-dd (typed on the form, step P.1). Printed as dd/mm/yyyy on the
   * date line of ผู้อนุมัติ, whether or not an approver is picked (a hand-signed PO may carry the typed date too). OPTIONAL, for the same reason
   * as `supplierEmail`: a PO saved before it has no such key and reads as empty — nothing is printed. Blank is only warned about
   * (`poProblems`), never a blocker.
   */
  approvedDate?: string;
}
