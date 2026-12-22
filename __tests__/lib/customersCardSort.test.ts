// @vitest-environment node
/**
 * The "เรียงตาม" choices of the card lists on /customers (app/customers/cardSort.ts).
 * The table headers sort by clicking; a card has no header, so one dropdown
 * offers the same sorts — and sets the very same sort state the headers set.
 */
import { describe, it, expect } from "vitest";
import {
  COMPANY_SORTS,
  CUSTOMER_SORTS,
  EQUIPMENT_SORTS,
  describeCompanySort,
  describeCustomerSort,
  describeEquipmentSort,
  pickSort,
  sortOptions,
  sortValue,
} from "@/app/customers/cardSort";
import type { CompanySortKey, CustomerSortKey, SortState } from "@/app/customers/listHelpers";
import type { EquipmentSortKey } from "@/app/customers/equipmentHelpers";

describe("sortValue", () => {
  it("is key:dir, and 'default' for the list's own order (no sort)", () => {
    expect(sortValue({ key: "name", dir: "asc" })).toBe("name:asc");
    expect(sortValue({ key: "activity", dir: "desc" })).toBe("activity:desc");
    expect(sortValue(null)).toBe("default");
  });
});

describe("what each tab offers", () => {
  it("customers: the note order first (the default), then name, company, province, caretaker — ก → ฮ", () => {
    expect(CUSTOMER_SORTS.map(describeCustomerSort)).toEqual([
      "บันทึกล่าสุด (ใหม่ → เก่า)",
      "ชื่อลูกค้า (ก → ฮ)",
      "บริษัท (ก → ฮ)",
      "จังหวัด (ก → ฮ)",
      "เซลล์ผู้ดูแล (ก → ฮ)",
    ]);
    // The first choice is the page's own default sort.
    expect(CUSTOMER_SORTS[0]).toEqual({ key: "activity", dir: "desc" });
  });

  it("companies: the list's own order (newest added first) comes first, and the most customers first is there", () => {
    expect(COMPANY_SORTS[0]).toBeNull();
    expect(COMPANY_SORTS.map(describeCompanySort)).toEqual([
      "ค่าเริ่มต้น (เพิ่มล่าสุดก่อน)",
      "ชื่อบริษัท (ก → ฮ)",
      "จังหวัด (ก → ฮ)",
      "เซลล์ผู้ดูแล (ก → ฮ)",
      "ลูกค้ามากสุดก่อน",
    ]);
    expect(COMPANY_SORTS[4]).toEqual({ key: "customers", dir: "desc" });
  });

  it("equipment: the list's own order first, then its four keys; warranty end oldest date first", () => {
    expect(EQUIPMENT_SORTS[0]).toBeNull();
    const labels = EQUIPMENT_SORTS.map(describeEquipmentSort);
    expect(labels[0]).toBe("ค่าเริ่มต้น (เพิ่มล่าสุดก่อน)");
    expect(labels).toHaveLength(5);
    // asc = the EARLIEST end date first (long expired machines), so the label names the date
    // order and never promises "nearest first".
    expect(labels).toContain("หมดประกัน (เก่า → ใหม่)");
    expect(describeEquipmentSort({ key: "warrantyEnd", dir: "desc" })).toBe("หมดประกัน (ใหม่ → เก่า)");
    expect(labels.join("|")).not.toMatch(/ใกล้สุด|ไกลสุด/);
    expect(EQUIPMENT_SORTS.filter(Boolean).map((s) => s!.key)).toEqual(["customer", "product", "serial", "warrantyEnd"]);
    expect(EQUIPMENT_SORTS.find((s) => s?.key === "warrantyEnd")).toEqual({ key: "warrantyEnd", dir: "asc" });
  });
});

describe("every sort a header can set has a Thai name", () => {
  const dirs = ["asc", "desc"] as const;
  const customerKeys: CustomerSortKey[] = ["activity", "name", "company", "province", "salesperson"];
  const companyKeys: CompanySortKey[] = ["name", "province", "district", "salesperson", "customers"];
  const equipmentKeys: EquipmentSortKey[] = ["customer", "product", "serial", "warrantyEnd"];

  it("customers, companies, equipment — both directions, all different, none empty", () => {
    const labels = (list: string[]) => {
      expect(list.every((l) => l.trim() !== "" && !/undefined|null/.test(l))).toBe(true);
      expect(new Set(list).size).toBe(list.length);
    };
    labels(customerKeys.flatMap((key) => dirs.map((dir) => describeCustomerSort({ key, dir }))));
    labels(companyKeys.flatMap((key) => dirs.map((dir) => describeCompanySort({ key, dir }))));
    labels(equipmentKeys.flatMap((key) => dirs.map((dir) => describeEquipmentSort({ key, dir }))));
  });
});

describe("sortOptions", () => {
  it("lists the offered sorts, each once, in order", () => {
    const options = sortOptions(CUSTOMER_SORTS, { key: "activity", dir: "desc" }, describeCustomerSort);
    expect(options.map((o) => o.value)).toEqual(["activity:desc", "name:asc", "company:asc", "province:asc", "salesperson:asc"]);
    expect(options.map((o) => o.label)).toEqual(CUSTOMER_SORTS.map(describeCustomerSort));
  });

  it("adds the sort a header set when it is not one of the offered, so the dropdown never shows nothing", () => {
    const current: SortState<CustomerSortKey> = { key: "name", dir: "desc" };
    const options = sortOptions(CUSTOMER_SORTS, current, describeCustomerSort);
    expect(options).toHaveLength(CUSTOMER_SORTS.length + 1);
    expect(options[options.length - 1]).toEqual({ value: "name:desc", label: "ชื่อลูกค้า (ฮ → ก)" });
  });

  it("a list with no sort (null) is its own offered choice, never added twice", () => {
    const options = sortOptions(COMPANY_SORTS, null, describeCompanySort);
    expect(options).toHaveLength(COMPANY_SORTS.length);
    expect(options[0]).toEqual({ value: "default", label: "ค่าเริ่มต้น (เพิ่มล่าสุดก่อน)" });
  });
});

describe("pickSort", () => {
  it("turns a chosen value back into the sort state it stands for", () => {
    expect(pickSort(CUSTOMER_SORTS, "name:asc")).toEqual({ key: "name", dir: "asc" });
    expect(pickSort(COMPANY_SORTS, "customers:desc")).toEqual({ key: "customers", dir: "desc" });
    expect(pickSort(EQUIPMENT_SORTS, "warrantyEnd:asc")).toEqual({ key: "warrantyEnd", dir: "asc" });
  });

  it("'default' is null where the list has its own order", () => {
    expect(pickSort(COMPANY_SORTS, "default")).toBeNull();
    expect(pickSort(EQUIPMENT_SORTS, "default")).toBeNull();
  });

  it("undefined for anything that was not offered (customers have no 'default')", () => {
    expect(pickSort(CUSTOMER_SORTS, "default")).toBeUndefined();
    expect(pickSort(CUSTOMER_SORTS, "name:desc")).toBeUndefined();
    expect(pickSort(CUSTOMER_SORTS, "bogus")).toBeUndefined();
    expect(pickSort(CUSTOMER_SORTS, "")).toBeUndefined();
  });
});
