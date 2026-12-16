// The product list, search, tab counts, selection, highlight, naming and
// checking for /product-specs. Pure — the page renders them, the tests pin them.
import { stripHtml } from "../lib/stripHtml";
import { thCompare } from "../lib/thCompare";

export interface ProductSpec {
  id: string;
  productId: string;
  name: string;
  detail: string;
  createdAt: string;
}

export interface SpecProduct {
  id: string;
  title_th: string;
  title_en: string;
}

/** The API's own limits (it cuts anything longer without a word). */
export const SPEC_NAME_MAX = 255;
export const SPEC_DETAIL_MAX = 5000;

/** A product's name as the quotation shows it: plain text, 🐧 removed. */
export function productName(p: SpecProduct | undefined): string {
  if (!p) return "";
  return stripHtml(p.title_th || p.title_en || "").replace(/🐧/g, "").trim();
}

export type ProductListTab = "all" | "with" | "without";

/** An unknown product's entry key is this plus its productId; a known
 *  product's key is its productId. */
export const UNKNOWN_PREFIX = "unknown:";

/** One row of the product list on the left of /product-specs. */
export interface ProductEntry {
  /** What the page remembers the selection by: the productId for a product in
   *  the list, `UNKNOWN_PREFIX + productId` for one that is not. */
  key: string;
  productId: string;
  /** "" when the product is not in the list (it failed to load, or is gone). */
  name: string;
  known: boolean;
  /** All the product's specs. */
  total: number;
  /** The specs the search found — all of them when there is no search, or the
   *  product's name matched. */
  matched: number;
  /** The product's name matches the search. True for an empty search. */
  nameMatches: boolean;
}

/** Does this spec's heading or detail contain the (lower-cased) search? */
function specMatches(spec: ProductSpec, q: string): boolean {
  return (spec.name || "").toLowerCase().includes(q) || (spec.detail || "").toLowerCase().includes(q);
}

/**
 * Every row of the product list for the search box, before the tab narrows it:
 * every product in the list A→Z (one with no spec too), then one row for each
 * productId that has specs but is not in the list. A search keeps a product
 * when its name matches or any of its specs' heading or detail does —
 * ignoring case and outer spaces.
 */
function searchedEntries(products: readonly SpecProduct[], specs: readonly ProductSpec[], query: string): ProductEntry[] {
  const q = query.trim().toLowerCase();
  const byProduct = new Map<string, ProductSpec[]>();
  for (const spec of specs) {
    const list = byProduct.get(spec.productId);
    if (list) list.push(spec);
    else byProduct.set(spec.productId, [spec]);
  }
  const make = (productId: string, name: string, known: boolean): ProductEntry => {
    const own = byProduct.get(productId) ?? [];
    const nameMatches = !q || name.toLowerCase().includes(q);
    const matched = nameMatches ? own.length : own.filter((s) => specMatches(s, q)).length;
    return { key: known ? productId : UNKNOWN_PREFIX + productId, productId, name, known, total: own.length, matched, nameMatches };
  };

  const seen = new Set<string>();
  const known: ProductEntry[] = [];
  for (const p of products) {
    if (seen.has(p.id)) continue;
    seen.add(p.id);
    known.push(make(p.id, productName(p), true));
  }
  known.sort((a, b) => thCompare(a.name, b.name) || (a.productId < b.productId ? -1 : a.productId > b.productId ? 1 : 0));

  const unknown: ProductEntry[] = [];
  for (const productId of byProduct.keys()) {
    if (!seen.has(productId)) unknown.push(make(productId, "", false));
  }
  unknown.sort((a, b) => (a.productId < b.productId ? -1 : a.productId > b.productId ? 1 : 0));

  return [...known, ...unknown].filter((e) => !q || e.nameMatches || e.matched > 0);
}

/**
 * The product list for the search box and the tab: products A→Z, then the
 * products that are gone (they have specs but are not in the list), one entry
 * each so their specs stay apart. The tab keeps all of them, those with at
 * least one spec ("with"), or those with none ("without").
 */
export function productEntries(
  products: readonly SpecProduct[],
  specs: readonly ProductSpec[],
  { query, tab }: { query: string; tab: ProductListTab }
): ProductEntry[] {
  const entries = searchedEntries(products, specs, query);
  if (tab === "with") return entries.filter((e) => e.total > 0);
  if (tab === "without") return entries.filter((e) => e.total === 0);
  return entries;
}

/** How many products each tab holds for this search. */
export function tabCounts(
  products: readonly SpecProduct[],
  specs: readonly ProductSpec[],
  query: string
): Record<ProductListTab, number> {
  const entries = searchedEntries(products, specs, query);
  const withSpecs = entries.filter((e) => e.total > 0).length;
  return { all: entries.length, with: withSpecs, without: entries.length - withSpecs };
}

/**
 * The specs to show for one entry: that product's own, in order — by heading
 * with numbers as numbers (5kN, 10kN, 50kN), ties oldest first. A search keeps
 * only the specs whose heading or detail matches, unless the product's name
 * matched (then all of them).
 */
export function specsOfEntry(specs: readonly ProductSpec[], entry: ProductEntry, query: string): ProductSpec[] {
  const q = query.trim().toLowerCase();
  const all = !q || entry.nameMatches;
  return specs
    .filter((s) => s.productId === entry.productId && (all || specMatches(s, q)))
    .sort((a, b) => thCompare(a.name, b.name) || (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0));
}

/** The numbers on the stat tiles. `specs` counts every spec, those of a product
 *  that is gone included; the product numbers count products in the list only. */
export function specStats(
  products: readonly SpecProduct[],
  specs: readonly ProductSpec[]
): { specs: number; products: number; withSpecs: number; without: number } {
  const ids = new Set(products.map((p) => p.id));
  const withSpecs = new Set<string>();
  for (const s of specs) if (ids.has(s.productId)) withSpecs.add(s.productId);
  return { specs: specs.length, products: ids.size, withSpecs: withSpecs.size, without: ids.size - withSpecs.size };
}

/** The key of the list entry a product has — what to select to show a spec
 *  that was just saved to `productId`: the id itself for a product in the
 *  list, `UNKNOWN_PREFIX` plus the id for one that is not. */
export function entryKey(products: readonly SpecProduct[], productId: string): string {
  return products.some((p) => p.id === productId) ? productId : UNKNOWN_PREFIX + productId;
}

/** Which entry is selected: the current one while it is in the list, else the
 *  first with a spec, else the first, else nothing (""). */
export function pickSelected(entries: readonly ProductEntry[], currentKey: string): string {
  if (entries.some((e) => e.key === currentKey)) return currentKey;
  return (entries.find((e) => e.total > 0) ?? entries[0])?.key ?? "";
}

const REGEX_SPECIALS = /[.*+?^${}()|[\]\\]/g;

/**
 * `text` cut into plain and matching pieces, for marking what the search found.
 * Every occurrence of the trimmed `query` counts, in any case; its characters
 * are taken literally, not as a pattern. The pieces joined are always `text`.
 */
export function highlightParts(text: string, query: string): { text: string; hit: boolean }[] {
  const q = query.trim();
  if (!q) return [{ text, hit: false }];
  const pattern = new RegExp(q.replace(REGEX_SPECIALS, "\\$&"), "gi");
  const parts: { text: string; hit: boolean }[] = [];
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = pattern.exec(text)) !== null) {
    if (m.index > last) parts.push({ text: text.slice(last, m.index), hit: false });
    parts.push({ text: m[0], hit: true });
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last), hit: false });
  return parts.length ? parts : [{ text, hit: false }];
}

const COPY_SUFFIX = / \(สำเนา(?: \d+)?\)$/;

/**
 * The heading for a copy of `name`: "สเปค 5kN (สำเนา)", then "(สำเนา 2)", … —
 * never one already `taken` (the product's other headings). A copy of a copy
 * counts on from the original rather than stacking "(สำเนา) (สำเนา)". Kept
 * within the API's length limit by shortening the original part.
 */
export function copyName(name: string, taken: readonly string[]): string {
  const base = name.trim().replace(COPY_SUFFIX, "");
  const used = new Set(taken.map((t) => t.trim()));
  for (let n = 1; ; n++) {
    const suffix = n === 1 ? " (สำเนา)" : ` (สำเนา ${n})`;
    const candidate = base.slice(0, SPEC_NAME_MAX - suffix.length).trimEnd() + suffix;
    if (!used.has(candidate)) return candidate;
  }
}

export interface SpecDraft {
  productId?: string;
  name?: string;
  detail?: string;
}

/** What is wrong with a draft, field by field — the same rules as the API,
 *  checked before sending so the message can say WHICH field. */
export function specErrors(draft: SpecDraft): Partial<Record<"productId" | "name" | "detail", string>> {
  const errors: Partial<Record<"productId" | "name" | "detail", string>> = {};
  if (!(draft.productId || "").trim()) errors.productId = "กรุณาเลือกสินค้า";
  const name = (draft.name || "").trim();
  if (!name) errors.name = "กรุณากรอกหัวข้อสเปค";
  else if (name.length > SPEC_NAME_MAX) errors.name = `หัวข้อสเปคยาวเกิน ${SPEC_NAME_MAX} ตัวอักษร`;
  const detail = draft.detail || "";
  if (!detail.trim()) errors.detail = "กรุณากรอกรายละเอียด";
  else if (detail.length > SPEC_DETAIL_MAX) errors.detail = `รายละเอียดยาวเกิน ${SPEC_DETAIL_MAX.toLocaleString("th-TH")} ตัวอักษร`;
  return errors;
}

/** Whether the form holds anything the admin would lose by closing it. */
export function isSpecDirty(original: SpecDraft, draft: SpecDraft): boolean {
  return (["productId", "name", "detail"] as const).some((k) => (original[k] || "") !== (draft[k] || ""));
}

/**
 * Whether a detail is longer than `lines` lines on a spec card, so it is shown
 * cut with a "ดูเพิ่ม". Estimated from its line breaks and an average line
 * width — measuring the DOM would mean a layout pass per card. A detail judged
 * short is never cut, so a wrong guess shows a line too many, never hides one.
 */
export function detailNeedsClamp(detail: string, lines = 3, charsPerLine = 80): boolean {
  let count = 0;
  for (const line of (detail || "").split("\n")) {
    count += Math.max(1, Math.ceil(line.length / charsPerLine));
    if (count > lines) return true;
  }
  return false;
}
