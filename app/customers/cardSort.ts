// The "เรียงตาม" dropdown over the CARD lists on /customers. The tables sort when
// a header is clicked; a card has no header, so this one dropdown offers the
// same sorts and sets the very same sort state the headers set — change the
// window's width and the two agree. Pure: the page renders it, the tests pin it.
import type { SearchableDropdownOption } from "../components/SearchableDropdown";
import type { EquipmentSort } from "./equipmentHelpers";
import type { CompanySortKey, CustomerSortKey, SortDir, SortState } from "./listHelpers";

/** A sort as the dropdown's value; `null` — the list in the order it came — is "default". */
export function sortValue(sort: { key: string; dir: SortDir } | null): string {
  return sort ? `${sort.key}:${sort.dir}` : "default";
}

/**
 * The dropdown's options: the sorts on offer, in order. A sort a HEADER set
 * that is not on offer (name ฮ → ก, say, from a click on the wide table, before
 * the window was narrowed) is added at the end, so the dropdown always shows
 * what the cards really are sorted by instead of an empty box.
 */
export function sortOptions<S extends { key: string; dir: SortDir }>(
  offered: readonly (S | null)[],
  current: S | null,
  describe: (sort: S | null) => string
): SearchableDropdownOption[] {
  const shown = offered.some((sort) => sortValue(sort) === sortValue(current)) ? offered : [...offered, current];
  return shown.map((sort) => ({ value: sortValue(sort), label: describe(sort) }));
}

/** The sort a chosen option stands for: a sort, `null` (the list's own order), or `undefined` when it is not on offer. */
export function pickSort<S extends { key: string; dir: SortDir }>(
  offered: readonly (S | null)[],
  value: string
): S | null | undefined {
  return offered.find((sort) => sortValue(sort) === value);
}

/** "ก → ฮ" / "ฮ → ก": how a name-like column reads in each direction. */
const NAME_ORDER: Record<SortDir, string> = { asc: "ก → ฮ", desc: "ฮ → ก" };

// ── ลูกค้า ───────────────────────────────────────────────────────────────────

/** The note order (newest first) is the page's default and comes first. */
export const CUSTOMER_SORTS: readonly SortState<CustomerSortKey>[] = [
  { key: "activity", dir: "desc" },
  { key: "name", dir: "asc" },
  { key: "company", dir: "asc" },
  { key: "province", dir: "asc" },
  { key: "salesperson", dir: "asc" },
];

export function describeCustomerSort(sort: SortState<CustomerSortKey> | null): string {
  if (!sort) return "บันทึกล่าสุด (ใหม่ → เก่า)";
  switch (sort.key) {
    case "activity":
      return sort.dir === "desc" ? "บันทึกล่าสุด (ใหม่ → เก่า)" : "บันทึกล่าสุด (เก่า → ใหม่)";
    case "name":
      return `ชื่อลูกค้า (${NAME_ORDER[sort.dir]})`;
    case "company":
      return `บริษัท (${NAME_ORDER[sort.dir]})`;
    case "province":
      return `จังหวัด (${NAME_ORDER[sort.dir]})`;
    case "salesperson":
      return `เซลล์ผู้ดูแล (${NAME_ORDER[sort.dir]})`;
  }
}

// ── บริษัท ───────────────────────────────────────────────────────────────────

/** `null` first: no sort is the list as the API sends it, newest added first
 *  (`GET /api/companies` is `ORDER BY createdAt DESC`). */
export const COMPANY_SORTS: readonly (SortState<CompanySortKey> | null)[] = [
  null,
  { key: "name", dir: "asc" },
  { key: "province", dir: "asc" },
  { key: "salesperson", dir: "asc" },
  { key: "customers", dir: "desc" },
];

export function describeCompanySort(sort: SortState<CompanySortKey> | null): string {
  if (!sort) return "ค่าเริ่มต้น (เพิ่มล่าสุดก่อน)";
  switch (sort.key) {
    case "name":
      return `ชื่อบริษัท (${NAME_ORDER[sort.dir]})`;
    case "province":
      return `จังหวัด (${NAME_ORDER[sort.dir]})`;
    case "district":
      return `อำเภอ (${NAME_ORDER[sort.dir]})`;
    case "salesperson":
      return `เซลล์ผู้ดูแล (${NAME_ORDER[sort.dir]})`;
    case "customers":
      return sort.dir === "desc" ? "ลูกค้ามากสุดก่อน" : "ลูกค้าน้อยสุดก่อน";
  }
}

// ── อุปกรณ์ที่ขาย ────────────────────────────────────────────────────────────

/** `null` first: the list as the API sends it, newest added first
 *  (`ORDER BY e.createdAt DESC`). */
export const EQUIPMENT_SORTS: readonly (EquipmentSort | null)[] = [
  null,
  { key: "customer", dir: "asc" },
  { key: "product", dir: "asc" },
  { key: "serial", dir: "asc" },
  { key: "warrantyEnd", dir: "asc" },
];

export function describeEquipmentSort(sort: EquipmentSort | null): string {
  if (!sort) return "ค่าเริ่มต้น (เพิ่มล่าสุดก่อน)";
  switch (sort.key) {
    case "customer":
      return `ลูกค้า (${NAME_ORDER[sort.dir]})`;
    case "product":
      return `สินค้า (${NAME_ORDER[sort.dir]})`;
    case "serial":
      return sort.dir === "asc" ? "S/N (น้อย → มาก)" : "S/N (มาก → น้อย)";
    case "warrantyEnd":
      // Ascending puts the EARLIEST end date first, i.e. machines that expired long ago, so
      // "nearest first" would be a wrong promise. Say the date order, like the note-date label.
      return sort.dir === "asc" ? "หมดประกัน (เก่า → ใหม่)" : "หมดประกัน (ใหม่ → เก่า)";
  }
}
