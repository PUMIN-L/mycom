// Which product photos decorate the /contact page. Pure — no React, no I/O: the
// page hands in the public catalog (getProductsData) and gets back the photos to
// show, each already carrying where it links and its name in every language.
//
// The page is for reaching the company, so the photos are only a decoration —
// "instruments we supply" — and a decoration that looks broken is worse than
// none: fewer than a row's worth of photos is shown as nothing at all.

import { productHref } from "./productLinks";
import { isProductPublic } from "./productStore";
import { htmlToText } from "./stripHtml";
import type { ProductData } from "./types";

/** One photo for the contact page: a product's picture, its link and its names. */
export interface ContactProductPhoto {
  id: string;
  /** The product's photo URL, trimmed. */
  image: string;
  /** Where it links: the product's content page, or the gateway that finds it. */
  href: string;
  /** Plain text on one line (htmlToText: the stored titles are rich text), "" when that language has none. */
  title_th: string;
  title_en: string;
  title_zh: string;
}

/** Photos in one row of the grid. The count shown is always a whole number of rows. */
export const CONTACT_PHOTO_ROW = 3;
/** The most photos shown: two rows. */
export const CONTACT_PHOTO_MAX = 6;

/**
 * The photos to show, in order:
 *  - public products with a photo only (isProductPublic; a blank image is no photo);
 *  - best sellers first, by rank, then the rest in the order given (the catalog's);
 *    the sort is stable, so two products of the same rank keep that order;
 *  - a photo already taken is not shown again, whichever product carries it;
 *  - a whole number of rows: 6 when at least 6 are left, 3 when 3 to 5 are, and
 *    none ([]) when fewer than 3 — one or two lonely frames look broken.
 *
 * `contentIdByProduct` is getProductsData's map of product id → content page id.
 */
export function pickContactPhotos(
  products: ProductData[],
  contentIdByProduct: Record<string, string>
): ContactProductPhoto[] {
  const withPhoto = products
    .filter((p) => isProductPublic(p))
    .map((p) => ({ product: p, image: (p.image ?? "").trim() }))
    .filter((p) => p.image !== "");

  // Best sellers first (rank 1 before rank 2), then everyone else as given. Array.sort is stable.
  const ranked = withPhoto
    .filter((p) => p.product.bestSellerRank != null)
    .sort((a, b) => (a.product.bestSellerRank as number) - (b.product.bestSellerRank as number));
  const rest = withPhoto.filter((p) => p.product.bestSellerRank == null);

  const taken = new Set<string>();
  const distinct = [...ranked, ...rest].filter(({ image }) => {
    if (taken.has(image)) return false;
    taken.add(image);
    return true;
  });

  const count = Math.min(CONTACT_PHOTO_MAX, Math.floor(distinct.length / CONTACT_PHOTO_ROW) * CONTACT_PHOTO_ROW);

  return distinct.slice(0, count).map(({ product, image }) => ({
    id: product.id,
    image,
    href: productHref(product.id, contentIdByProduct),
    title_th: htmlToText(product.title_th),
    title_en: htmlToText(product.title_en),
    title_zh: htmlToText(product.title_zh),
  }));
}
