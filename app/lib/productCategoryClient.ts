// What /create-product and /edit-product/[id] share about making a category on
// the way to saving a product. The two pages stay two pages; only this part —
// the same on both — lives here.

import { errorMessageOf } from "./apiErrorMessage";

export interface ProductCategory {
  id: number;
  name_th: string;
  name_en: string;
  name_zh: string;
  sortOrder: number;
}

/** What the admin reads when the server's answer carries no reason of its own. */
export const CREATE_CATEGORY_FAILED = "สร้างหมวดหมู่ใหม่ไม่สำเร็จ";

/**
 * Create a category and hand back the stored row (the server answers with the
 * whole row, id included). A refusal throws an Error whose message is the
 * server's own reason (Thai, e.g. a name over 255 characters), or
 * CREATE_CATEGORY_FAILED when it gave none.
 */
export async function createCategory(names: { th: string; en: string; zh: string }): Promise<ProductCategory> {
  const res = await fetch("/api/products/categories", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name_th: names.th,
      name_en: names.en,
      name_zh: names.zh || names.en,
    }),
  });
  if (!res.ok) throw new Error(await errorMessageOf(res, CREATE_CATEGORY_FAILED));
  return (await res.json()) as ProductCategory;
}

/**
 * The list with `category` in it. A category that was just created has to be in
 * the page's list, or the dropdown shows "หมวดหมู่เดิม (#id)" for it and a second
 * press of save would create it again; one whose id is already there (a
 * refetch got there first) is not added twice.
 */
export function withCategory(list: ProductCategory[], category: ProductCategory): ProductCategory[] {
  return list.some((c) => c.id === category.id) ? list : [...list, category];
}
