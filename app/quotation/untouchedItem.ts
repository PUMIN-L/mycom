// Is a quotation line still exactly as a new-line button made it? Pure and
// dependency-free. The builder's "+ เพิ่มสินค้าจากระบบ" fills such a line with
// the chosen product instead of leaving it as an empty row above the new one
// (a new quotation starts with one blank line, so that is the usual case).

import { NEW_PICTURE } from "./itemPicture";

/** What a new line starts with, id aside — the one place these defaults live,
 *  for the page's `newItem()` and for the check below. A fresh object each
 *  time. */
export function blankItemFields() {
  return {
    name: "",
    description: "",
    imageUrl: "",
    imageUploaded: false,
    qty: 1,
    unit: "เครื่อง",
    unitPrice: 0,
    ...NEW_PICTURE,
  };
}

/** The fields the check reads. Structural on purpose, so the page's own
 *  `QuoteItem` fits without this module knowing about it. */
export interface UntouchedCheckItem {
  productId?: string;
  name: string;
  description: string;
  imageUrl: string;
  imageUploaded: boolean;
  qty: number;
  unit: string;
  unitPrice: number;
  discount?: number;
  discountType?: string;
}

/** Nothing, or only spaces (a saved line of an older shape may lack the field). */
const isBlank = (v: unknown) => typeof v !== "string" || v.trim() === "";

/**
 * True when nothing has been done to the line since it was made: no product
 * behind it, a blank name and description (spaces only is blank), no picture,
 * the starting quantity, unit and price, and no discount keys. A quantity or
 * unit changed (a chip counts), a price typed, a discount of 0 that was written
 * down — any of these is a touch, and the line is never overwritten. The
 * picture's position and size are not read: with no picture they say nothing.
 */
export function isUntouchedItem(item: UntouchedCheckItem): boolean {
  const blank = blankItemFields();
  return (
    !item.productId &&
    isBlank(item.name) &&
    isBlank(item.description) &&
    !item.imageUrl &&
    item.imageUploaded === blank.imageUploaded &&
    item.qty === blank.qty &&
    item.unit === blank.unit &&
    item.unitPrice === blank.unitPrice &&
    item.discount === undefined &&
    item.discountType === undefined
  );
}
