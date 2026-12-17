/**
 * Items from the product catalog on a purchase order (step P.5, app/purchase-order/poProducts.ts) — pure rules:
 *   • `poProductLabel` — a product's name as a PO line shows it: the quotation's `productLabel` rule (title_th or title_en, the HTML stripped, the 🐧
 *     marker removed), re-implemented here because a page.tsx exports only its page;
 *   • `linkedProductIds` — the ids of the products a supplier is linked to (`Supplier.linkedProducts`);
 *   • `poProductOptions` — the picker's rows: the picked supplier's own products FIRST (each saying so), then every other product ก→ฮ, each once;
 *   • `isUntouchedPoItem` — is a line still exactly as a new-line button made it (so a picked product may fill it).
 */
import { describe, it, expect } from "vitest";
import { thCompare } from "@/app/lib/thCompare";
import {
  LINKED_PRODUCT_SUBLABEL,
  isUntouchedPoItem,
  linkedProductIds,
  poProductLabel,
  poProductOptions,
  type PoProduct,
} from "@/app/purchase-order/poProducts";
import type { PoItem } from "@/app/purchase-order/poTypes";

const product = (id: string, title_th: string, extra: Partial<PoProduct> = {}): PoProduct => ({ id, title_th, title_en: "", image: "", ...extra });

describe("poProductLabel", () => {
  it("is the Thai title, or the English one when there is no Thai title", () => {
    expect(poProductLabel({ id: "a", title_th: "เครื่องวัดความหนา", title_en: "Thickness gauge" })).toBe("เครื่องวัดความหนา");
    expect(poProductLabel({ id: "a", title_th: "", title_en: "Thickness gauge" })).toBe("Thickness gauge");
    expect(poProductLabel({ id: "a", title_th: "เครื่องวัด  ", title_en: "Gauge" })).toBe("เครื่องวัด");
  });

  it("takes the HTML off, decodes what sanitize-html escaped, and removes the 🐧 marker", () => {
    expect(poProductLabel({ id: "a", title_th: "<p>เครื่องวัด <b>ความหนา</b></p>", title_en: "" })).toBe("เครื่องวัด ความหนา");
    expect(poProductLabel({ id: "a", title_th: "Hardness &amp; Durometer", title_en: "" })).toBe("Hardness & Durometer");
    expect(poProductLabel({ id: "a", title_th: "🐧 เครื่องวัด 🐧", title_en: "" })).toBe("เครื่องวัด");
  });

  it("is an empty text — never a throw — for a product with no title at all or an odd value", () => {
    expect(poProductLabel({ id: "a" })).toBe("");
    expect(poProductLabel({ id: "a", title_th: null, title_en: null })).toBe("");
    expect(poProductLabel({ id: "a", title_th: undefined, title_en: "" })).toBe("");
  });
});

describe("linkedProductIds", () => {
  it("lists the ids of the supplier's linked products, in order", () => {
    expect(
      linkedProductIds({
        linkedProducts: [
          { id: "p2", title_th: "ข", title_en: "" },
          { id: "p1", title_th: "ก", title_en: "" },
        ],
      })
    ).toEqual(["p2", "p1"]);
  });

  it("is empty for no supplier, a supplier with no links, and odd JSON (never a throw)", () => {
    expect(linkedProductIds(undefined)).toEqual([]);
    expect(linkedProductIds(null)).toEqual([]);
    expect(linkedProductIds({})).toEqual([]);
    expect(linkedProductIds({ linkedProducts: [] })).toEqual([]);
    expect(linkedProductIds({ linkedProducts: "x" as unknown as never })).toEqual([]);
    expect(linkedProductIds({ linkedProducts: [null, 5, { id: 7 }, { id: "" }, { id: "ok" }] as unknown as never })).toEqual(["ok"]);
  });
});

describe("poProductOptions", () => {
  const catalog = [
    product("p-kho", "ค้อน", { image: "https://img/kho.png" }),
    product("p-kor", "กล้อง"),
    product("p-khor", "ขาตั้ง"),
    product("p-eng", "", { title_en: "Gauge" }),
  ];

  it("with no supplier's products: every product ก→ฮ, none flagged as the supplier's", () => {
    const rows = poProductOptions(catalog, []);
    const labels = rows.map((r) => r.label);
    expect(labels).toEqual([...labels].sort(thCompare));
    expect(labels).toEqual(expect.arrayContaining(["กล้อง", "ขาตั้ง", "ค้อน", "Gauge"]));
    expect(rows).toHaveLength(4);
    expect(rows.every((r) => r.subLabel === undefined)).toBe(true);
    expect(rows.map((r) => r.value).sort()).toEqual(["p-eng", "p-kho", "p-khor", "p-kor"]);
  });

  it("puts the supplier's linked products FIRST, each with the sub-line, then all the others ก→ฮ", () => {
    const rows = poProductOptions(catalog, ["p-kho", "p-eng"]);
    expect(rows.slice(0, 2).map((r) => r.value).sort()).toEqual(["p-eng", "p-kho"]);
    expect(rows.slice(0, 2).every((r) => r.subLabel === LINKED_PRODUCT_SUBLABEL)).toBe(true);
    expect(LINKED_PRODUCT_SUBLABEL).toBe("สินค้าของผู้จำหน่ายรายนี้");
    // The others: ก→ฮ, with no sub-line.
    expect(rows.slice(2).map((r) => r.label)).toEqual(["กล้อง", "ขาตั้ง"]);
    expect(rows.slice(2).every((r) => r.subLabel === undefined)).toBe(true);
    // The linked group is in ก→ฮ order too.
    const linked = rows.slice(0, 2).map((r) => r.label);
    expect(linked).toEqual([...linked].sort(thCompare));
  });

  it("lists each product once — a repeated product, or a repeated link, makes one row", () => {
    const rows = poProductOptions([...catalog, product("p-kor", "กล้อง (ซ้ำ)")], ["p-kor", "p-kor"]);
    expect(rows.filter((r) => r.value === "p-kor")).toHaveLength(1);
    expect(rows[0].value).toBe("p-kor");
    expect(rows[0].label).toBe("กล้อง");
    expect(rows).toHaveLength(4);
  });

  it("ignores a linked id the catalog does not have", () => {
    const rows = poProductOptions(catalog, ["ghost", "p-kho"]);
    expect(rows).toHaveLength(4);
    expect(rows[0].value).toBe("p-kho");
    expect(rows.find((r) => r.value === "ghost")).toBeUndefined();
  });

  it("gives each row the product's picture, or none", () => {
    const rows = poProductOptions(catalog, []);
    expect(rows.find((r) => r.value === "p-kho")!.imageUrl).toBe("https://img/kho.png");
    expect(rows.find((r) => r.value === "p-kor")!.imageUrl).toBeUndefined();
  });

  it("labels each row by poProductLabel (HTML off, 🐧 off)", () => {
    const rows = poProductOptions([product("a", "<p>🐧 เครื่อง A</p>")], []);
    expect(rows[0].label).toBe("เครื่อง A");
  });

  it("is empty for an empty or odd catalog", () => {
    expect(poProductOptions([], ["a"])).toEqual([]);
    expect(poProductOptions(null as unknown as PoProduct[], [])).toEqual([]);
    expect(poProductOptions([null, 5, { nope: 1 }] as unknown as PoProduct[], [])).toEqual([]);
  });

  it("accepts the ids as any iterable (a Set)", () => {
    const rows = poProductOptions(catalog, new Set(["p-khor"]));
    expect(rows[0].value).toBe("p-khor");
    expect(rows[0].subLabel).toBe(LINKED_PRODUCT_SUBLABEL);
  });
});

describe("isUntouchedPoItem", () => {
  const blank = (): PoItem => ({ id: "i1", name: "", description: "", qty: 1, unit: "ชิ้น", unitPrice: 0 });

  it("is true for a line exactly as the new-line button made it", () => {
    expect(isUntouchedPoItem(blank())).toBe(true);
  });

  it("a name of only spaces, or a description of only spaces, is still untouched", () => {
    expect(isUntouchedPoItem({ ...blank(), name: "   " })).toBe(true);
    expect(isUntouchedPoItem({ ...blank(), description: " \n " })).toBe(true);
  });

  it("is false once anything was typed: a name, a description, another quantity, a price", () => {
    expect(isUntouchedPoItem({ ...blank(), name: "น็อต" })).toBe(false);
    expect(isUntouchedPoItem({ ...blank(), description: "สีดำ" })).toBe(false);
    expect(isUntouchedPoItem({ ...blank(), qty: 2 })).toBe(false);
    expect(isUntouchedPoItem({ ...blank(), qty: 0 })).toBe(false);
    expect(isUntouchedPoItem({ ...blank(), unitPrice: 5 })).toBe(false);
  });

  it("a line with a discount is not untouched", () => {
    expect(isUntouchedPoItem({ ...blank(), discount: 10, discountType: "percent" })).toBe(false);
    expect(isUntouchedPoItem({ ...blank(), discount: 0 })).toBe(true);
  });

  it("a line of an odd shape (a missing key, a non-text name) reads as touched or blank without a throw", () => {
    expect(() => isUntouchedPoItem({ id: "x" } as unknown as PoItem)).not.toThrow();
    expect(isUntouchedPoItem({ ...blank(), name: undefined as unknown as string })).toBe(true);
  });
});
