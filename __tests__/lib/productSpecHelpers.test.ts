/**
 * The product list, the search, the tab counts, the selection, the highlight,
 * naming and checking for /product-specs (app/product-specs/specHelpers.ts).
 */
import { describe, it, expect } from "vitest";
import {
  SPEC_DETAIL_MAX,
  SPEC_NAME_MAX,
  copyName,
  detailNeedsClamp,
  entryKey,
  highlightParts,
  isSpecDirty,
  pickSelected,
  productEntries,
  productName,
  specErrors,
  specStats,
  specsOfEntry,
  tabCounts,
  UNKNOWN_PREFIX,
  type ProductSpec,
  type SpecProduct,
} from "@/app/product-specs/specHelpers";

const product = (id: string, title_th: string, title_en = ""): SpecProduct => ({ id, title_th, title_en });
let seq = 0;
const spec = (productId: string, name: string, detail = "x", createdAt?: string): ProductSpec => ({
  id: `s${++seq}`,
  productId,
  name,
  detail,
  createdAt: createdAt ?? `2025-01-${String(seq).padStart(2, "0")}`,
});

const PRODUCTS = [
  product("utm", "<p>เครื่องทดสอบแรงดึง UTM</p>"),
  product("px", "<p>เครื่องชั่ง PX-3000</p>"),
  product("oven", "", "Hot Air Oven"),
];

describe("productName", () => {
  it("is the Thai title as plain text, else the English, without 🐧", () => {
    expect(productName(PRODUCTS[0])).toBe("เครื่องทดสอบแรงดึง UTM");
    expect(productName(PRODUCTS[2])).toBe("Hot Air Oven");
    expect(productName(product("p", "<b>🐧 ตู้อบ</b> &amp; ชั้นวาง 🐧"))).toBe("ตู้อบ & ชั้นวาง");
    expect(productName(undefined)).toBe("");
  });
});

// The fixture the list tests below share: three products, plus specs of a
// product that is not in the list ("gone"). GHOST is a product with no spec of
// its own yet; its name sorts before the others.
const all = [
  spec("utm", "สเปค 50kN"),
  spec("px", "ชั่งได้ 3 กก."),
  spec("utm", "สเปค 5kN"),
  spec("gone", "สเปคเก่า"),
  spec("utm", "สเปค 10kN", "Capacity 10 kN\nAccuracy ±0.5%"),
  spec("oven", "100 ลิตร", "Temperature 250 °C"),
];
const GHOST = product("ghost", "<p>กล่องเปล่า</p>");
const none = { query: "", tab: "all" as const };

describe("productEntries", () => {
  it("lists every product A→Z, then one entry per product that is not in the list", () => {
    const entries = productEntries(PRODUCTS, all, none);
    expect(entries.map((e) => e.name)).toEqual(["เครื่องชั่ง PX-3000", "เครื่องทดสอบแรงดึง UTM", "Hot Air Oven", ""]);
    expect(entries.map((e) => e.known)).toEqual([true, true, true, false]);
    expect(entries.map((e) => e.key)).toEqual(["px", "utm", "oven", `${UNKNOWN_PREFIX}gone`]);
    expect(entries.map((e) => e.productId)).toEqual(["px", "utm", "oven", "gone"]);
    expect(entries.map((e) => e.total)).toEqual([1, 3, 1, 1]);
  });

  it("uses 'unknown:' as the prefix of an unknown entry's key", () => {
    expect(UNKNOWN_PREFIX).toBe("unknown:");
  });

  it("lists a product with no spec, with a total of 0", () => {
    const entries = productEntries([...PRODUCTS, GHOST], all, none);
    const ghost = entries.find((e) => e.productId === "ghost")!;
    expect(ghost).toMatchObject({ known: true, total: 0, matched: 0, key: "ghost" });
    expect(entries[0].key).toBe("ghost");
  });

  it("takes the name as the quotation shows it: no HTML, no 🐧", () => {
    const entries = productEntries([product("p", "<b>🐧 ตู้อบ</b> &amp; ชั้นวาง 🐧")], [], none);
    expect(entries.map((e) => e.name)).toEqual(["ตู้อบ & ชั้นวาง"]);
  });

  it("keeps two missing products apart, ordered by id, and leaves the input alone", () => {
    const input = [spec("x2", "b"), spec("x1", "a"), spec("x2", "c")];
    const entries = productEntries([], input, none);
    expect(entries.map((e) => e.key)).toEqual([`${UNKNOWN_PREFIX}x1`, `${UNKNOWN_PREFIX}x2`]);
    expect(entries.map((e) => e.total)).toEqual([1, 2]);
    expect(input.map((s) => s.name)).toEqual(["b", "a", "c"]);
  });

  it("an empty search matches every product in full", () => {
    const entries = productEntries(PRODUCTS, all, none);
    expect(entries.every((e) => e.nameMatches && e.matched === e.total)).toBe(true);
  });

  it("a search on the product's name keeps it with all its specs", () => {
    const entries = productEntries(PRODUCTS, all, { query: " px-3000 ", tab: "all" });
    expect(entries.map((e) => e.productId)).toEqual(["px"]);
    expect(entries[0]).toMatchObject({ nameMatches: true, matched: 1, total: 1 });
    const hot = productEntries(PRODUCTS, all, { query: "HOT AIR", tab: "all" });
    expect(hot.map((e) => e.productId)).toEqual(["oven"]);
    expect(hot[0].nameMatches).toBe(true);
  });

  it("a search on a spec's heading or detail keeps the product, counting only the specs that match", () => {
    const byHeading = productEntries(PRODUCTS, all, { query: "10kn", tab: "all" });
    expect(byHeading.map((e) => e.productId)).toEqual(["utm"]);
    expect(byHeading[0]).toMatchObject({ nameMatches: false, matched: 1, total: 3 });
    const byDetail = productEntries(PRODUCTS, all, { query: "±0.5", tab: "all" });
    expect(byDetail.map((e) => e.productId)).toEqual(["utm"]);
    expect(byDetail[0]).toMatchObject({ matched: 1, total: 3 });
    // "สเปค" is in all three of utm's headings, and in the unknown product's one.
    const both = productEntries(PRODUCTS, all, { query: "สเปค", tab: "all" });
    expect(both.map((e) => [e.productId, e.matched])).toEqual([["utm", 3], ["gone", 1]]);
  });

  it("finds nothing for a word that is nowhere, and never matches the 'not found' label", () => {
    expect(productEntries(PRODUCTS, all, { query: "ไม่มีคำนี้", tab: "all" })).toEqual([]);
    expect(productEntries(PRODUCTS, all, { query: "ไม่พบสินค้า", tab: "all" })).toEqual([]);
  });

  it("the 'with' tab keeps products with at least one spec (the unknown ones too), 'without' the empty ones", () => {
    const products = [...PRODUCTS, GHOST];
    expect(productEntries(products, all, { query: "", tab: "with" }).map((e) => e.productId)).toEqual(["px", "utm", "oven", "gone"]);
    expect(productEntries(products, all, { query: "", tab: "without" }).map((e) => e.productId)).toEqual(["ghost"]);
  });

  it("a search and a tab work together; a product with no spec is found by its name only", () => {
    const products = [...PRODUCTS, GHOST];
    expect(productEntries(products, all, { query: "กล่องเปล่า", tab: "all" }).map((e) => e.productId)).toEqual(["ghost"]);
    expect(productEntries(products, all, { query: "กล่องเปล่า", tab: "with" })).toEqual([]);
    expect(productEntries(products, all, { query: "กล่องเปล่า", tab: "without" }).map((e) => e.productId)).toEqual(["ghost"]);
    expect(productEntries(products, all, { query: "px", tab: "without" })).toEqual([]);
  });
});

describe("tabCounts", () => {
  const products = [...PRODUCTS, GHOST];

  it("counts every product, those with a spec and those without", () => {
    expect(tabCounts(products, all, "")).toEqual({ all: 5, with: 4, without: 1 });
  });

  it("follows the search", () => {
    expect(tabCounts(products, all, "px")).toEqual({ all: 1, with: 1, without: 0 });
    expect(tabCounts(products, all, "กล่องเปล่า")).toEqual({ all: 1, with: 0, without: 1 });
    expect(tabCounts(products, all, "ไม่มีคำนี้")).toEqual({ all: 0, with: 0, without: 0 });
  });
});

describe("specsOfEntry", () => {
  const entryOf = (productId: string, query = "") =>
    productEntries(PRODUCTS, all, { query, tab: "all" }).find((e) => e.productId === productId)!;

  it("orders a product's specs by number, not by text: 5, 10, 50", () => {
    expect(specsOfEntry(all, entryOf("utm"), "").map((s) => s.name)).toEqual(["สเปค 5kN", "สเปค 10kN", "สเปค 50kN"]);
  });

  it("breaks a tie in heading by age, oldest first", () => {
    const twins = [spec("px", "A", "new", "2025-03-01"), spec("px", "A", "old", "2025-01-01")];
    const entry = productEntries(PRODUCTS, twins, none).find((e) => e.productId === "px")!;
    expect(specsOfEntry(twins, entry, "").map((s) => s.detail)).toEqual(["old", "new"]);
  });

  it("gives only that product's specs", () => {
    expect(specsOfEntry(all, entryOf("px"), "").map((s) => s.name)).toEqual(["ชั่งได้ 3 กก."]);
    const unknown = productEntries(PRODUCTS, all, none).find((e) => !e.known)!;
    expect(specsOfEntry(all, unknown, "").map((s) => s.name)).toEqual(["สเปคเก่า"]);
    const ghost = productEntries([GHOST], [], none)[0];
    expect(specsOfEntry(all, ghost, "")).toEqual([]);
  });

  it("with a search, keeps the specs that match — unless the product's name did", () => {
    expect(specsOfEntry(all, entryOf("utm", "10kn"), "10kn").map((s) => s.name)).toEqual(["สเปค 10kN"]);
    expect(specsOfEntry(all, entryOf("utm", " ±0.5 "), " ±0.5 ").map((s) => s.name)).toEqual(["สเปค 10kN"]);
    // The name "เครื่องทดสอบแรงดึง UTM" matches: every spec of it stays.
    expect(specsOfEntry(all, entryOf("utm", "แรงดึง"), "แรงดึง")).toHaveLength(3);
    expect(specsOfEntry(all, entryOf("utm"), "   ")).toHaveLength(3);
  });

  it("leaves the input alone", () => {
    const input = [spec("px", "b"), spec("px", "a")];
    const entry = productEntries(PRODUCTS, input, none).find((e) => e.productId === "px")!;
    specsOfEntry(input, entry, "");
    expect(input.map((s) => s.name)).toEqual(["b", "a"]);
  });
});

describe("specStats", () => {
  it("counts every spec, and the products that have one or not (unknown products' specs count only as specs)", () => {
    expect(specStats([...PRODUCTS, GHOST], all)).toEqual({ specs: 6, products: 4, withSpecs: 3, without: 1 });
    expect(specStats([], [])).toEqual({ specs: 0, products: 0, withSpecs: 0, without: 0 });
    expect(specStats([], all)).toEqual({ specs: 6, products: 0, withSpecs: 0, without: 0 });
  });
});

describe("entryKey", () => {
  it("is the productId for a product in the list, 'unknown:' plus the id for one that is not", () => {
    expect(entryKey(PRODUCTS, "utm")).toBe("utm");
    expect(entryKey(PRODUCTS, "gone")).toBe(`${UNKNOWN_PREFIX}gone`);
    expect(entryKey([], "x")).toBe("unknown:x");
  });

  it("is the key the list gives the same product", () => {
    const entries = productEntries(PRODUCTS, all, none);
    for (const e of entries) expect(entryKey(PRODUCTS, e.productId)).toBe(e.key);
  });
});

describe("pickSelected", () => {
  const entries = productEntries([GHOST, ...PRODUCTS], all, none);

  it("keeps the current one while it is in the list", () => {
    expect(pickSelected(entries, "utm")).toBe("utm");
    expect(pickSelected(entries, "ghost")).toBe("ghost");
  });

  it("else takes the first product that has specs — skipping empty ones at the top", () => {
    expect(entries[0].key).toBe("ghost");
    expect(pickSelected(entries, "")).toBe("px");
    expect(pickSelected(entries, "gone-for-good")).toBe("px");
  });

  it("else the first one, else nothing", () => {
    const emptyOnes = productEntries([GHOST], [], none);
    expect(pickSelected(emptyOnes, "")).toBe("ghost");
    expect(pickSelected([], "utm")).toBe("");
  });
});

describe("highlightParts", () => {
  const joined = (parts: { text: string }[]) => parts.map((p) => p.text).join("");

  it("is one plain part when the search is blank or not there", () => {
    expect(highlightParts("Capacity", "")).toEqual([{ text: "Capacity", hit: false }]);
    expect(highlightParts("Capacity", "   ")).toEqual([{ text: "Capacity", hit: false }]);
    expect(highlightParts("Capacity", "xyz")).toEqual([{ text: "Capacity", hit: false }]);
    expect(highlightParts("", "x")).toEqual([{ text: "", hit: false }]);
  });

  it("marks every occurrence, ignoring case, and keeps the text's own letters", () => {
    expect(highlightParts("Capacity 5 kN, capacity 10 KN", "KN")).toEqual([
      { text: "Capacity 5 ", hit: false },
      { text: "kN", hit: true },
      { text: ", capacity 10 ", hit: false },
      { text: "KN", hit: true },
    ]);
    expect(highlightParts("สเปค 5kN", " 5KN ")).toEqual([
      { text: "สเปค ", hit: false },
      { text: "5kN", hit: true },
    ]);
  });

  it("starts or ends on a hit without an empty part", () => {
    expect(highlightParts("abcabc", "abc")).toEqual([
      { text: "abc", hit: true },
      { text: "abc", hit: true },
    ]);
  });

  it("takes regex characters literally", () => {
    expect(highlightParts("a.c abc (x)", "a.c")).toEqual([
      { text: "a.c", hit: true },
      { text: " abc (x)", hit: false },
    ]);
    expect(highlightParts("f(x) = [y]+1", "(x)")).toEqual([
      { text: "f", hit: false },
      { text: "(x)", hit: true },
      { text: " = [y]+1", hit: false },
    ]);
    expect(highlightParts("±0.5% **bold** \\ ?", "±0.5%").map((p) => p.hit)).toEqual([true, false]);
    expect(highlightParts("a*b", "*").filter((p) => p.hit)).toHaveLength(1);
  });

  it("never loses or adds a character, and never overlaps hits", () => {
    const text = "aaaa Aa aA";
    const parts = highlightParts(text, "aa");
    expect(joined(parts)).toBe(text);
    expect(parts.filter((p) => p.hit)).toHaveLength(4);
  });
});

describe("copyName", () => {
  it("adds (สำเนา), then counts up past headings already taken", () => {
    expect(copyName("สเปค 5kN", ["สเปค 5kN"])).toBe("สเปค 5kN (สำเนา)");
    expect(copyName("สเปค 5kN", ["สเปค 5kN", "สเปค 5kN (สำเนา)"])).toBe("สเปค 5kN (สำเนา 2)");
    expect(copyName("สเปค 5kN", ["สเปค 5kN (สำเนา)", " สเปค 5kN (สำเนา 2) "])).toBe("สเปค 5kN (สำเนา 3)");
  });

  it("counts on from the original when copying a copy", () => {
    expect(copyName("สเปค 5kN (สำเนา)", ["สเปค 5kN", "สเปค 5kN (สำเนา)"])).toBe("สเปค 5kN (สำเนา 2)");
    expect(copyName("สเปค 5kN (สำเนา 2)", ["สเปค 5kN (สำเนา)", "สเปค 5kN (สำเนา 2)"])).toBe("สเปค 5kN (สำเนา 3)");
  });

  it("stays within the API's limit by shortening the original part", () => {
    const long = "ก".repeat(SPEC_NAME_MAX);
    const copy = copyName(long, [long]);
    expect(copy.length).toBeLessThanOrEqual(SPEC_NAME_MAX);
    expect(copy.endsWith(" (สำเนา)")).toBe(true);
    const second = copyName(long, [long, copy]);
    expect(second.length).toBeLessThanOrEqual(SPEC_NAME_MAX);
    expect(second.endsWith(" (สำเนา 2)")).toBe(true);
  });
});

describe("specErrors", () => {
  it("names each missing field", () => {
    expect(specErrors({})).toEqual({
      productId: "กรุณาเลือกสินค้า",
      name: "กรุณากรอกหัวข้อสเปค",
      detail: "กรุณากรอกรายละเอียด",
    });
  });

  it("treats spaces as empty, as the API does", () => {
    expect(specErrors({ productId: "p", name: "   ", detail: " \n " })).toEqual({
      name: "กรุณากรอกหัวข้อสเปค",
      detail: "กรุณากรอกรายละเอียด",
    });
  });

  it("is happy with a complete draft", () => {
    expect(specErrors({ productId: "p", name: "สเปค", detail: "รายละเอียด" })).toEqual({});
  });

  it("refuses what the API would cut short", () => {
    const e = specErrors({ productId: "p", name: "ก".repeat(SPEC_NAME_MAX + 1), detail: "ข".repeat(SPEC_DETAIL_MAX + 1) });
    expect(e.name).toBe("หัวข้อสเปคยาวเกิน 255 ตัวอักษร");
    expect(e.detail).toBe("รายละเอียดยาวเกิน 5,000 ตัวอักษร");
    expect(specErrors({ productId: "p", name: "ก".repeat(SPEC_NAME_MAX), detail: "ข".repeat(SPEC_DETAIL_MAX) })).toEqual({});
  });
});

describe("isSpecDirty", () => {
  it("is true only when a field changed", () => {
    const original = { productId: "p", name: "a", detail: "b" };
    expect(isSpecDirty(original, { ...original })).toBe(false);
    expect(isSpecDirty(original, { ...original, detail: "b2" })).toBe(true);
    expect(isSpecDirty(original, { ...original, productId: "q" })).toBe(true);
    expect(isSpecDirty({ productId: "", name: "", detail: "" }, {})).toBe(false);
    expect(isSpecDirty({}, { name: "x" })).toBe(true);
  });
});

describe("detailNeedsClamp", () => {
  it("is false for three short lines or fewer", () => {
    expect(detailNeedsClamp("")).toBe(false);
    expect(detailNeedsClamp("a\nb\nc")).toBe(false);
    expect(detailNeedsClamp("x".repeat(240))).toBe(false);
  });

  it("is true for a fourth line, or a line long enough to wrap past three", () => {
    expect(detailNeedsClamp("a\nb\nc\nd")).toBe(true);
    expect(detailNeedsClamp("x".repeat(241))).toBe(true);
    expect(detailNeedsClamp("a\n" + "x".repeat(161))).toBe(true);
  });

  it("is cut at eight lines for a spec card (2026-12-16)", () => {
    const eight = Array.from({ length: 8 }, (_, i) => `line ${i}`).join("\n");
    expect(detailNeedsClamp(eight, 8)).toBe(false);
    expect(detailNeedsClamp(`${eight}\nline 8`, 8)).toBe(true);
    expect(detailNeedsClamp("x".repeat(640), 8)).toBe(false);
    expect(detailNeedsClamp("x".repeat(641), 8)).toBe(true);
  });

  it("takes the line count and width it is given", () => {
    expect(detailNeedsClamp("a\nb", 1)).toBe(true);
    expect(detailNeedsClamp("x".repeat(30), 3, 10)).toBe(false);
    expect(detailNeedsClamp("x".repeat(31), 3, 10)).toBe(true);
  });
});
