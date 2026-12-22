/**
 * /customers step 4 — the two filters (เซลล์ผู้ดูแล, จังหวัด) on the customers
 * and companies tabs, and the count of companies per salesperson. The pure part:
 * what the dropdowns offer, whether a customer or a company passes, and how many
 * companies each salesperson looks after (app/customers/listHelpers.ts).
 */
import { describe, it, expect } from "vitest";
import {
  FILTER_ALL,
  FILTER_NONE,
  NO_FILTERS,
  caretakerFilterOptions,
  caretakerIdsByCompany,
  companyCountsBySalesperson,
  companyMatchesFilters,
  customerMatchesFilters,
  hasFilters,
  provinceFilterOptions,
  provinceOptions,
  provincesByCompany,
  thCompare,
  validFilterValue,
} from "@/app/customers/listHelpers";

const COMPANIES = [
  { id: "co1", name: "ก", province: "กทม.", salespersonId: "s1" },
  { id: "co2", name: "ข", province: "กรุงเทพมหานคร", salespersonId: "s2" },
  { id: "co3", name: "ค", province: "จ.ชลบุรี", salespersonId: "s1" },
  { id: "co4", name: "ง", province: "", salespersonId: null },
  // A caretaker who is no longer on the salespeople list: nobody, as the column shows it.
  { id: "co5", name: "จ", province: "ระยอง", salespersonId: "s-gone" },
  { id: "co6", name: "ฉ", salespersonId: "s1" },
];
// The API's order is not the Thai order: วิชัย, มาลี, สมศรี → มาลี, วิชัย, สมศรี.
const SALESPEOPLE = [
  { id: "s1", name: "คุณวิชัย" },
  { id: "s2", name: "คุณมาลี" },
  { id: "s3", name: "คุณสมศรี" },
];
const NAMES = new Map(SALESPEOPLE.map((s) => [s.id, s.name]));

const all = { salespersonId: FILTER_ALL, province: FILTER_ALL };

describe("caretakerIdsByCompany", () => {
  it("maps a company to the id of the salesperson who looks after it", () => {
    const ids = caretakerIdsByCompany(COMPANIES, NAMES);
    expect(ids.get("co1")).toBe("s1");
    expect(ids.get("co2")).toBe("s2");
    expect(ids.get("co3")).toBe("s1");
    expect(ids.get("co6")).toBe("s1");
  });

  it("leaves out a company with nobody, and one whose salesperson is no longer on the list", () => {
    const ids = caretakerIdsByCompany(COMPANIES, NAMES);
    expect(ids.has("co4")).toBe(false);
    expect(ids.has("co5")).toBe(false);
    expect(ids.size).toBe(4);
  });

  it("skips a company with no id", () => {
    expect(caretakerIdsByCompany([{ name: "x", salespersonId: "s1" }], NAMES).size).toBe(0);
  });
});

describe("provinceOptions — the provinces the listed companies have", () => {
  it("is the official names, once each, in Thai order — กทม. and กรุงเทพมหานคร are one", () => {
    expect(provinceOptions(COMPANIES)).toEqual(["กรุงเทพมหานคร", "ชลบุรี", "ระยอง"]);
  });

  it("leaves out a company with no province, and gives nothing for no companies", () => {
    expect(provinceOptions([{ id: "x", name: "x", province: "  " }, { id: "y", name: "y" }])).toEqual([]);
    expect(provinceOptions([])).toEqual([]);
  });

  it("keeps a place that is not an official province as typed (a typo is still a place the list shows)", () => {
    expect(provinceOptions([{ id: "x", name: "x", province: "เมืองนอก" }, { id: "y", name: "y", province: "ชลบุรี" }])).toEqual(
      ["เมืองนอก", "ชลบุรี"].sort(thCompare)
    );
  });
});

describe("the dropdowns' choices", () => {
  it("เซลล์ผู้ดูแล: ทั้งหมด first, every salesperson in Thai order by id, ไม่มีผู้ดูแล last", () => {
    expect(caretakerFilterOptions(SALESPEOPLE)).toEqual([
      { value: FILTER_ALL, label: "เซลล์ผู้ดูแล: ทั้งหมด" },
      { value: "s2", label: "คุณมาลี" },
      { value: "s1", label: "คุณวิชัย" },
      { value: "s3", label: "คุณสมศรี" },
      { value: FILTER_NONE, label: "ไม่มีผู้ดูแล" },
    ]);
  });

  it("with no salespeople there are still the two fixed choices", () => {
    expect(caretakerFilterOptions([]).map((o) => o.label)).toEqual(["เซลล์ผู้ดูแล: ทั้งหมด", "ไม่มีผู้ดูแล"]);
  });

  it("จังหวัด: ทั้งหมด first, the used provinces by their official names, ไม่ระบุจังหวัด last", () => {
    expect(provinceFilterOptions(COMPANIES)).toEqual([
      { value: FILTER_ALL, label: "จังหวัด: ทั้งหมด" },
      { value: "กรุงเทพมหานคร", label: "กรุงเทพมหานคร" },
      { value: "ชลบุรี", label: "ชลบุรี" },
      { value: "ระยอง", label: "ระยอง" },
      { value: FILTER_NONE, label: "ไม่ระบุจังหวัด" },
    ]);
  });

  it("the two fixed values cannot be mistaken for a salesperson id or a province name", () => {
    expect(FILTER_ALL).not.toBe(FILTER_NONE);
    expect(provinceOptions(COMPANIES)).not.toContain(FILTER_ALL);
    expect(provinceOptions(COMPANIES)).not.toContain(FILTER_NONE);
  });
});

describe("validFilterValue — a choice that is no longer on offer is 'all', not a list that shows nothing", () => {
  const options = caretakerFilterOptions(SALESPEOPLE);
  it("keeps a choice that is on offer", () => {
    expect(validFilterValue("s2", options)).toBe("s2");
    expect(validFilterValue(FILTER_NONE, options)).toBe(FILTER_NONE);
    expect(validFilterValue(FILTER_ALL, options)).toBe(FILTER_ALL);
  });
  it("turns one that is gone (a salesperson deleted, a province nobody has any more) into all", () => {
    expect(validFilterValue("s-deleted", options)).toBe(FILTER_ALL);
    expect(validFilterValue("ภูเก็ต", provinceFilterOptions(COMPANIES))).toBe(FILTER_ALL);
  });
});

describe("hasFilters", () => {
  it("is false for all / all, true when either is set", () => {
    expect(hasFilters(NO_FILTERS)).toBe(false);
    expect(hasFilters(all)).toBe(false);
    expect(hasFilters({ ...all, salespersonId: "s1" })).toBe(true);
    expect(hasFilters({ ...all, province: FILTER_NONE })).toBe(true);
  });
});

describe("customerMatchesFilters — by their company's caretaker and province", () => {
  const caretakerIds = caretakerIdsByCompany(COMPANIES, NAMES);
  const provinces = provincesByCompany(COMPANIES);
  const pass = (c: { companyId?: string | null }, f: Partial<typeof all>) =>
    customerMatchesFilters(c, { ...all, ...f }, caretakerIds, provinces);

  it("everyone passes all / all, with a company or without", () => {
    for (const c of [{ companyId: "co1" }, { companyId: "co4" }, { companyId: "" }, { companyId: null }, {}]) {
      expect(pass(c, {})).toBe(true);
    }
  });

  it("a salesperson: only the customers of the companies they look after", () => {
    expect(pass({ companyId: "co1" }, { salespersonId: "s1" })).toBe(true);
    expect(pass({ companyId: "co3" }, { salespersonId: "s1" })).toBe(true);
    expect(pass({ companyId: "co2" }, { salespersonId: "s1" })).toBe(false);
    expect(pass({ companyId: "" }, { salespersonId: "s1" })).toBe(false);
  });

  it("ไม่มีผู้ดูแล: a company with nobody, one whose salesperson is gone, a customer with no company or an unknown one", () => {
    expect(pass({ companyId: "co4" }, { salespersonId: FILTER_NONE })).toBe(true);
    expect(pass({ companyId: "co5" }, { salespersonId: FILTER_NONE })).toBe(true);
    expect(pass({ companyId: "" }, { salespersonId: FILTER_NONE })).toBe(true);
    expect(pass({ companyId: null }, { salespersonId: FILTER_NONE })).toBe(true);
    expect(pass({ companyId: "co-unknown" }, { salespersonId: FILTER_NONE })).toBe(true);
    expect(pass({ companyId: "co1" }, { salespersonId: FILTER_NONE })).toBe(false);
  });

  it("a province: by its official name, so 'กทม.' and 'กรุงเทพมหานคร' companies are one province", () => {
    expect(pass({ companyId: "co1" }, { province: "กรุงเทพมหานคร" })).toBe(true);
    expect(pass({ companyId: "co2" }, { province: "กรุงเทพมหานคร" })).toBe(true);
    expect(pass({ companyId: "co3" }, { province: "กรุงเทพมหานคร" })).toBe(false);
    // "จ.ชลบุรี" is stored; the filter says ชลบุรี.
    expect(pass({ companyId: "co3" }, { province: "ชลบุรี" })).toBe(true);
  });

  it("ไม่ระบุจังหวัด: a company with no province, no company, an unknown company", () => {
    expect(pass({ companyId: "co4" }, { province: FILTER_NONE })).toBe(true);
    expect(pass({ companyId: "co6" }, { province: FILTER_NONE })).toBe(true);
    expect(pass({ companyId: "" }, { province: FILTER_NONE })).toBe(true);
    expect(pass({ companyId: "co-unknown" }, { province: FILTER_NONE })).toBe(true);
    expect(pass({ companyId: "co1" }, { province: FILTER_NONE })).toBe(false);
  });

  it("both together are an AND", () => {
    expect(pass({ companyId: "co1" }, { salespersonId: "s1", province: "กรุงเทพมหานคร" })).toBe(true);
    expect(pass({ companyId: "co3" }, { salespersonId: "s1", province: "กรุงเทพมหานคร" })).toBe(false);
    expect(pass({ companyId: "co2" }, { salespersonId: "s1", province: "กรุงเทพมหานคร" })).toBe(false);
    expect(pass({ companyId: "co4" }, { salespersonId: FILTER_NONE, province: FILTER_NONE })).toBe(true);
  });
});

describe("companyMatchesFilters — the company's own caretaker and province", () => {
  const pass = (c: (typeof COMPANIES)[number], f: Partial<typeof all>) => companyMatchesFilters(c, { ...all, ...f }, NAMES);
  const by = (id: string) => COMPANIES.find((c) => c.id === id)!;

  it("all / all passes every company", () => {
    expect(COMPANIES.every((c) => pass(c, {}))).toBe(true);
  });

  it("a salesperson", () => {
    expect(COMPANIES.filter((c) => pass(c, { salespersonId: "s1" })).map((c) => c.id)).toEqual(["co1", "co3", "co6"]);
    expect(COMPANIES.filter((c) => pass(c, { salespersonId: "s3" })).map((c) => c.id)).toEqual([]);
  });

  it("ไม่มีผู้ดูแล: nobody, or a salesperson who is gone", () => {
    expect(COMPANIES.filter((c) => pass(c, { salespersonId: FILTER_NONE })).map((c) => c.id)).toEqual(["co4", "co5"]);
  });

  it("a province, with กทม. and กรุงเทพมหานคร as one", () => {
    expect(COMPANIES.filter((c) => pass(c, { province: "กรุงเทพมหานคร" })).map((c) => c.id)).toEqual(["co1", "co2"]);
    expect(COMPANIES.filter((c) => pass(c, { province: FILTER_NONE })).map((c) => c.id)).toEqual(["co4", "co6"]);
  });

  it("both together are an AND", () => {
    expect(pass(by("co1"), { salespersonId: "s1", province: "กรุงเทพมหานคร" })).toBe(true);
    expect(pass(by("co2"), { salespersonId: "s1", province: "กรุงเทพมหานคร" })).toBe(false);
  });
});

describe("companyCountsBySalesperson — how many companies each looks after", () => {
  it("counts the companies whose salespersonId is that person", () => {
    const counts = companyCountsBySalesperson(COMPANIES);
    expect(counts.get("s1")).toBe(3);
    expect(counts.get("s2")).toBe(1);
  });

  it("has no entry for a person with none (the page reads that as 0) and none for nobody", () => {
    const counts = companyCountsBySalesperson(COMPANIES);
    expect(counts.has("s3")).toBe(false);
    expect(counts.has("")).toBe(false);
    expect(counts.get("null")).toBeUndefined();
  });

  it("counts a salesperson id even if that person is not on the list (the caller looks up the ones it shows)", () => {
    expect(companyCountsBySalesperson(COMPANIES).get("s-gone")).toBe(1);
  });
});
