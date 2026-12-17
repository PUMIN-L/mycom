// @vitest-environment node
/**
 * Which product photos decorate the /contact page. Pure: the page hands in the
 * public catalog (getProductsData) and gets back the photos to show — a whole
 * number of rows, best sellers first, no photo twice.
 */
import { describe, it, expect, vi } from "vitest";

// pickContactPhotos asks productStore.isProductPublic, the one rule for "may a
// visitor see this product". productStore opens the database at import time,
// so give it nothing to open — the rule itself is the real one.
vi.mock("next/cache", () => ({ unstable_cache: (fn: unknown) => fn }));
vi.mock("@/app/lib/db", () => ({ query: vi.fn(), withTransaction: vi.fn(), getDbConnection: vi.fn() }));
vi.mock("@/app/lib/revisionStore", () => ({ saveRevision: vi.fn() }));

import { CONTACT_PHOTO_MAX, CONTACT_PHOTO_ROW, pickContactPhotos } from "@/app/lib/contactShowcase";
import type { ProductData } from "@/app/lib/types";

/** A public product with a photo of its own, named after its id. */
function product(id: string, over: Partial<ProductData> = {}): ProductData {
  return {
    id,
    categoryId: 1,
    image: `https://res.cloudinary.com/demo/image/upload/v1/${id}.jpg`,
    title_th: `<p>เครื่อง ${id}</p>`,
    title_en: `<p>Machine ${id}</p>`,
    title_zh: `<p>机器 ${id}</p>`,
    desc_th: "",
    desc_en: "",
    desc_zh: "",
    createdAt: "2026-01-01",
    ...over,
  };
}

/** `n` plain public products p1..pn. */
function catalog(n: number): ProductData[] {
  return Array.from({ length: n }, (_, i) => product(`p${i + 1}`));
}

const ids = (photos: { id: string }[]) => photos.map((p) => p.id);

describe("the numbers", () => {
  it("a row is 3 photos and the page shows at most 2 rows", () => {
    expect(CONTACT_PHOTO_ROW).toBe(3);
    expect(CONTACT_PHOTO_MAX).toBe(6);
  });
});

describe("pickContactPhotos — which products", () => {
  it("shows public products only: an unpublished one or one waiting to be deleted never appears", () => {
    const products = [
      product("hidden", { isPublished: false }),
      product("doomed", { pendingDeleteAt: "2026-12-01 10:00:00" }),
      ...catalog(3),
    ];
    expect(ids(pickContactPhotos(products, {}))).toEqual(["p1", "p2", "p3"]);
  });

  it("treats a product with no isPublished flag (a legacy row) as public", () => {
    const products = catalog(3).map((p) => {
      const legacy = { ...p };
      delete legacy.isPublished;
      return legacy;
    });
    expect(ids(pickContactPhotos(products, {}))).toEqual(["p1", "p2", "p3"]);
  });

  it("needs a photo: an empty or blank image is skipped", () => {
    const products = [
      product("none", { image: "" }),
      product("spaces", { image: "   " }),
      product("tab", { image: "\t\n" }),
      ...catalog(3),
    ];
    expect(ids(pickContactPhotos(products, {}))).toEqual(["p1", "p2", "p3"]);
  });

  it("trims the image URL it keeps", () => {
    const products = [product("padded", { image: "  /images/padded.jpg  " }), ...catalog(2)];
    const picked = pickContactPhotos(products, {});
    expect(picked[0].image).toBe("/images/padded.jpg");
  });

  it("never shows the same photo twice: the second product with that URL is skipped", () => {
    const shared = "https://res.cloudinary.com/demo/image/upload/v1/shared.jpg";
    const products = [
      product("first", { image: shared }),
      product("second", { image: shared }),
      product("third", { image: ` ${shared} ` }), // the same URL, only padded
      ...catalog(3),
    ];
    // 4 different photos are available (first, p1, p2, p3): a row of 3.
    expect(ids(pickContactPhotos(products, {}))).toEqual(["first", "p1", "p2"]);

    // With two more different ones (6 in all) the two rows fill, and "second" and "third" are still out.
    const more = [...products, product("p4"), product("p5")];
    expect(ids(pickContactPhotos(more, {}))).toEqual(["first", "p1", "p2", "p3", "p4", "p5"]);
  });

  it("lets the best seller keep a photo it shares with an earlier product in the catalog", () => {
    const products = [
      product("plain", { image: "/images/shared.jpg" }),
      product("star", { image: "/images/shared.jpg", bestSellerRank: 1 }),
      ...catalog(2),
    ];
    expect(ids(pickContactPhotos(products, {}))).toEqual(["star", "p1", "p2"]);
  });

  it("counts only the photos that are really different when it decides how many to show", () => {
    // Three products, but one photo between two of them: only 2 distinct photos, so none.
    const products = [
      product("a", { image: "/images/same.jpg" }),
      product("b", { image: "/images/same.jpg" }),
      product("c"),
    ];
    expect(pickContactPhotos(products, {})).toEqual([]);
  });
});

describe("pickContactPhotos — the order", () => {
  it("puts best sellers first, rank 1 before rank 2, then the rest in catalog order", () => {
    const products = [
      product("plain-a"),
      product("rank3", { bestSellerRank: 3 }),
      product("plain-b"),
      product("rank1", { bestSellerRank: 1 }),
      product("rank2", { bestSellerRank: 2 }),
      product("plain-c"),
    ];
    expect(ids(pickContactPhotos(products, {}))).toEqual([
      "rank1",
      "rank2",
      "rank3",
      "plain-a",
      "plain-b",
      "plain-c",
    ]);
  });

  it("is stable: two products with the same rank keep the catalog order", () => {
    const products = [
      product("tie-b", { bestSellerRank: 2 }),
      product("tie-a", { bestSellerRank: 2 }),
      product("top", { bestSellerRank: 1 }),
      product("x"),
    ];
    expect(ids(pickContactPhotos(products, {}))).toEqual(["top", "tie-b", "tie-a"]);
  });

  it("treats a null rank as no rank", () => {
    const products = [
      product("null-rank", { bestSellerRank: null }),
      product("ranked", { bestSellerRank: 5 }),
      product("plain"),
    ];
    expect(ids(pickContactPhotos(products, {}))).toEqual(["ranked", "null-rank", "plain"]);
  });

  it("does not change the list it was given", () => {
    const products = [product("b", { bestSellerRank: 2 }), product("a", { bestSellerRank: 1 }), product("c")];
    const before = products.map((p) => p.id);
    pickContactPhotos(products, {});
    expect(products.map((p) => p.id)).toEqual(before);
  });

  it("a best seller with no photo gives its place to the next one", () => {
    const products = [
      product("ranked-no-photo", { bestSellerRank: 1, image: "" }),
      product("ranked", { bestSellerRank: 2 }),
      ...catalog(2),
    ];
    expect(ids(pickContactPhotos(products, {}))).toEqual(["ranked", "p1", "p2"]);
  });
});

describe("pickContactPhotos — how many: a whole row, never a lonely frame", () => {
  it.each([
    [0, 0],
    [1, 0],
    [2, 0],
    [3, 3],
    [4, 3],
    [5, 3],
    [6, 6],
    [7, 6],
    [20, 6],
  ])("%i available photos -> %i shown", (available, shown) => {
    const picked = pickContactPhotos(catalog(available), {});
    expect(picked).toHaveLength(shown);
    expect(ids(picked)).toEqual(ids(catalog(available)).slice(0, shown));
  });

  it("returns an empty array, not null, for no catalog at all", () => {
    expect(pickContactPhotos([], {})).toEqual([]);
  });

  it("exactly 2 usable photos is none, however many products there are", () => {
    const products = [...catalog(2), product("hidden", { isPublished: false }), product("blank", { image: "" })];
    expect(pickContactPhotos(products, {})).toEqual([]);
  });

  it("exactly 5 usable photos is 3", () => {
    const products = [...catalog(5), product("hidden", { isPublished: false })];
    expect(pickContactPhotos(products, {})).toHaveLength(3);
  });
});

describe("pickContactPhotos — where each photo links", () => {
  it("goes straight to the content page when the product has one", () => {
    const picked = pickContactPhotos(catalog(3), { p1: "c-77" });
    expect(picked[0].href).toBe("/showcase/c-77");
  });

  it("goes through the gateway when it has none", () => {
    const picked = pickContactPhotos(catalog(3), { p1: "c-77" });
    expect(picked[1].href).toBe("/showcase/product/p2");
    expect(picked[2].href).toBe("/showcase/product/p3");
  });

  it("encodes an id that is not URL-safe", () => {
    const products = [product("a b/c"), ...catalog(2)];
    expect(pickContactPhotos(products, {})[0].href).toBe("/showcase/product/a%20b%2Fc");
  });
});

describe("pickContactPhotos — the names", () => {
  it("strips the rich text a product title is stored as", () => {
    const products = [
      product("rich", {
        title_th: '<p><strong style="font-size: 20px">OHAUS </strong></p><p>เครื่องชั่งวิเคราะห์</p>',
        title_en: "<p>OHAUS</p><p>Analytical balance</p>",
        title_zh: "",
      }),
      ...catalog(2),
    ];
    const first = pickContactPhotos(products, {})[0];
    expect(first.title_th).toBe("OHAUS เครื่องชั่งวิเคราะห์");
    expect(first.title_en).toBe("OHAUS Analytical balance");
  });

  it("decodes entities once, trims and collapses whitespace", () => {
    const products = [
      product("ent", {
        title_th: "<p>  Hardness &amp; Durometer \n\n tester  </p>",
        title_en: "<p>A&nbsp;&nbsp;B</p>",
        title_zh: "",
      }),
      ...catalog(2),
    ];
    const first = pickContactPhotos(products, {})[0];
    expect(first.title_th).toBe("Hardness & Durometer tester");
    expect(first.title_en).toBe("A B");
  });

  it("keeps a blank title as an empty string, so the page falls back to another language", () => {
    const products = [product("blank", { title_th: "<p> </p>", title_en: "", title_zh: "" }), ...catalog(2)];
    const first = pickContactPhotos(products, {})[0];
    expect(first.title_th).toBe("");
    expect(first.title_en).toBe("");
    expect(first.title_zh).toBe("");
  });

  it("carries id, image and all three titles", () => {
    const [first] = pickContactPhotos(catalog(3), {});
    expect(first).toEqual({
      id: "p1",
      image: "https://res.cloudinary.com/demo/image/upload/v1/p1.jpg",
      href: "/showcase/product/p1",
      title_th: "เครื่อง p1",
      title_en: "Machine p1",
      title_zh: "机器 p1",
    });
  });
});
