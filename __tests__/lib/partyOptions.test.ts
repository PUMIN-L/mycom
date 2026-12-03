/**
 * The quotation builder's ONE customer search (app/quotation/partyOptions.ts):
 * contacts and companies in a single list, each saying which it is and what
 * tells it apart from a namesake (its company / its province, and its phone).
 * Pure.
 */
import { describe, it, expect } from "vitest";
import { partyOptions, parsePartyValue } from "@/app/quotation/partyOptions";

describe("partyOptions", () => {
  it("a contact: value customer:<id>, labelled with the name, its company and phone in the sub-line", () => {
    const [opt] = partyOptions(
      [{ id: "c1", name: "คุณสมชาย", companyName: "บริษัท เอ จำกัด", phone: "081-234-5678" }],
      []
    );
    expect(opt).toEqual({
      value: "customer:c1",
      label: "คุณสมชาย",
      subLabel: "ผู้ติดต่อ · บริษัท เอ จำกัด · 081-234-5678",
    });
  });

  it("a company: value company:<id>, its province (official name) and phone in the sub-line", () => {
    const [opt] = partyOptions(
      [],
      [{ id: "k1", name: "บริษัท บี จำกัด", province: "กทม.", phone: "02-111-2222" }]
    );
    expect(opt).toEqual({
      value: "company:k1",
      label: "บริษัท บี จำกัด",
      subLabel: "บริษัท · กรุงเทพมหานคร · 02-111-2222",
    });
  });

  it("a province that is none of the 77 is shown as typed", () => {
    const [opt] = partyOptions([], [{ id: "k1", name: "X", province: " Vientiane ", phone: "" }]);
    expect(opt.subLabel).toBe("บริษัท · Vientiane");
  });

  it("skips empty parts — never a dangling separator", () => {
    const opts = partyOptions(
      [
        { id: "c1", name: "ก", companyName: "", phone: "081" },
        { id: "c2", name: "ข", companyName: "บริษัท", phone: "" },
        { id: "c3", name: "ค", companyName: null, phone: null },
        { id: "c4", name: "ง" },
      ],
      [
        { id: "k1", name: "จ", province: "", phone: "02" },
        { id: "k2", name: "ฉ", province: "ภูเก็ต", phone: "" },
        { id: "k3", name: "ช", province: null, phone: null },
        { id: "k4", name: "ซ" },
      ]
    );
    expect(opts.map((o) => o.subLabel)).toEqual([
      "ผู้ติดต่อ · 081",
      "ผู้ติดต่อ · บริษัท",
      "ผู้ติดต่อ",
      "ผู้ติดต่อ",
      "บริษัท · 02",
      "บริษัท · ภูเก็ต",
      "บริษัท",
      "บริษัท",
    ]);
    for (const o of opts) {
      expect(o.subLabel).not.toMatch(/^ · | · $| ·  · /);
    }
  });

  it("whitespace-only parts count as empty", () => {
    const [a] = partyOptions([{ id: "c1", name: "ก", companyName: "  ", phone: " " }], []);
    expect(a.subLabel).toBe("ผู้ติดต่อ");
  });

  it("contacts first, then companies — each group Thai-sorted by name, numbers as numbers", () => {
    const opts = partyOptions(
      [
        { id: "c1", name: "ไก่" },
        { id: "c2", name: "กุ้ง" },
        { id: "c3", name: "ร้าน 10" },
        { id: "c4", name: "ร้าน 2" },
      ],
      [
        { id: "k1", name: "ซ" },
        { id: "k2", name: "ก" },
      ]
    );
    expect(opts.map((o) => o.value)).toEqual([
      "customer:c2", // กุ้ง
      "customer:c1", // ไก่
      "customer:c4", // ร้าน 2
      "customer:c3", // ร้าน 10
      "company:k2", // ก
      "company:k1", // ซ
    ]);
  });

  it("a contact and a company with the same id do not collide", () => {
    const opts = partyOptions([{ id: "1", name: "ก" }], [{ id: "1", name: "ก" }]);
    expect(new Set(opts.map((o) => o.value)).size).toBe(2);
  });

  it("does not change what it is given", () => {
    const customers = [
      { id: "c1", name: "ข" },
      { id: "c2", name: "ก" },
    ];
    const companies = [
      { id: "k1", name: "ข" },
      { id: "k2", name: "ก" },
    ];
    const before = JSON.stringify([customers, companies]);
    partyOptions(customers, companies);
    expect(JSON.stringify([customers, companies])).toBe(before);
  });

  it("an empty system gives an empty list", () => {
    expect(partyOptions([], [])).toEqual([]);
  });

  it("rows without an id are left out (they could not be picked)", () => {
    const opts = partyOptions(
      [{ id: "", name: "ไม่มีรหัส" }, { id: "c1", name: "มีรหัส" }],
      [{ id: "", name: "ไม่มีรหัส" }]
    );
    expect(opts.map((o) => o.value)).toEqual(["customer:c1"]);
  });
});

describe("partyOptions with a search", () => {
  const CUSTOMERS = [
    { id: "c1", name: "คุณสมชาย ใจดี", companyId: "k1", companyName: "บริษัท เอ จำกัด", phone: "081-234-5678", email: "somchai@a.co.th", department: "จัดซื้อ" },
    { id: "c2", name: "คุณสมหญิง", companyId: "k2", companyName: "บริษัท บี จำกัด", phone: "0899990000", email: "", department: "" },
    { id: "c3", name: "คุณสมศักดิ์", companyId: "k3", companyName: "บริษัท ซี จำกัด", phone: "+66 81 777 8888", email: "", department: "" },
    { id: "c4", name: "คุณอิสระ", companyId: "", companyName: "", phone: "", email: "" },
  ];
  const COMPANIES = [
    { id: "k1", name: "บริษัท เอ จำกัด", province: "กรุงเทพมหานคร", district: "คลองเตย", postalCode: "10110", phone: "02-111-2222" },
    { id: "k2", name: "บริษัท บี จำกัด", province: "ชลบุรี", district: "ศรีราชา", postalCode: "20110", phone: "038 222 333" },
    { id: "k3", name: "บริษัท ซี จำกัด", province: "กทม.", phone: "" },
  ];
  const values = (query: string) => partyOptions(CUSTOMERS, COMPANIES, query).map((o) => o.value);

  it("a blank query is the whole list, exactly as without one", () => {
    const all = partyOptions(CUSTOMERS, COMPANIES);
    expect(all).toHaveLength(7);
    for (const q of ["", " ", "   "]) expect(partyOptions(CUSTOMERS, COMPANIES, q), JSON.stringify(q)).toEqual(all);
  });

  it("a phone is found by its digits, however it is typed and however it is stored", () => {
    // stored "081-234-5678"
    for (const q of ["0812345678", "081-234-5678", "081 234 5678", "+66 81 234 5678", "+66812345678", "234567", "081-234"]) {
      expect(values(q), q).toEqual(["customer:c1"]);
    }
    // stored as plain digits
    expect(values("089-999-0000")).toEqual(["customer:c2"]);
    expect(values("0899990000")).toEqual(["customer:c2"]);
    // stored with +66
    expect(values("0817778888")).toEqual(["customer:c3"]);
    expect(values("081-777-8888")).toEqual(["customer:c3"]);
    expect(values("+66 81 777 8888")).toEqual(["customer:c3"]);
  });

  it("a company's phone too, and a company is not found by a contact's phone", () => {
    expect(values("021112222")).toEqual(["company:k1"]);
    expect(values("02-111-2222")).toEqual(["company:k1"]);
    expect(values("038222333")).toEqual(["company:k2"]);
    expect(values("0812345678")).not.toContain("company:k1");
  });

  it("fewer than three digits is not a phone search", () => {
    // ("08" would otherwise be nearly everyone.)
    expect(values("08")).toEqual([]);
  });

  it("กทม and bangkok find a company in กรุงเทพมหานคร AND a contact of such a company — whichever way it is stored", () => {
    for (const q of ["กทม", "bangkok", "กรุงเทพมหานคร", "กรุงเทพ"]) {
      // c1 / k1 stored as the official name; c3 / k3 stored as "กทม."
      expect(values(q).sort(), q).toEqual(["company:k1", "company:k3", "customer:c1", "customer:c3"].sort());
    }
  });

  it("a contact is found by its company's province, a company by its district", () => {
    expect(values("ชลบุรี")).toEqual(["customer:c2", "company:k2"]);
    expect(values("ศรีราชา")).toEqual(["company:k2"]);
  });

  it("two words may be found across the fields", () => {
    expect(values("สมชาย ชลบุรี")).toEqual([]); // สมชาย's company is in กรุงเทพมหานคร
    expect(values("สมชาย กทม")).toEqual(["customer:c1"]);
    expect(values("สมหญิง ชลบุรี")).toEqual(["customer:c2"]);
    expect(values("เอ จัดซื้อ")).toEqual(["customer:c1"]);
    expect(values("บริษัท ศรีราชา")).toEqual(["company:k2"]);
  });

  it("name, company, department and e-mail still find a contact", () => {
    expect(values("สมศักดิ์")).toEqual(["customer:c3"]);
    expect(values("บี จำกัด")).toEqual(["customer:c2", "company:k2"]);
    expect(values("จัดซื้อ")).toEqual(["customer:c1"]);
    expect(values("somchai@")).toEqual(["customer:c1"]);
  });

  it("keeps the order, values and sub-lines of the full list", () => {
    const all = partyOptions(CUSTOMERS, COMPANIES);
    const found = partyOptions(CUSTOMERS, COMPANIES, "บริษัท");
    expect(found.length).toBeGreaterThan(1);
    expect(found).toEqual(all.filter((o) => found.some((f) => f.value === o.value)));
    expect(found.find((o) => o.value === "company:k3")!.subLabel).toBe("บริษัท · กรุงเทพมหานคร");
  });

  it("nothing found is an empty list; the inputs are not changed", () => {
    const before = JSON.stringify([CUSTOMERS, COMPANIES]);
    expect(values("ไม่มีแน่นอน")).toEqual([]);
    expect(JSON.stringify([CUSTOMERS, COMPANIES])).toBe(before);
  });

  it("rows without an id stay out, found or not", () => {
    expect(partyOptions([{ id: "", name: "สมชาย" }], [{ id: "", name: "สมชาย" }], "สมชาย")).toEqual([]);
  });
});

describe("parsePartyValue", () => {
  it("reads both kinds", () => {
    expect(parsePartyValue("customer:c1")).toEqual({ kind: "customer", id: "c1" });
    expect(parsePartyValue("company:k9")).toEqual({ kind: "company", id: "k9" });
  });

  it("is the inverse of what partyOptions writes", () => {
    const opts = partyOptions([{ id: "a-b:c", name: "ก" }], [{ id: "xyz", name: "ข" }]);
    expect(parsePartyValue(opts[0].value)).toEqual({ kind: "customer", id: "a-b:c" });
    expect(parsePartyValue(opts[1].value)).toEqual({ kind: "company", id: "xyz" });
  });

  it("anything else is null", () => {
    for (const v of ["", "c1", "customer", "customer:", "company:", ":c1", "person:c1", "Customer:c1"]) {
      expect(parsePartyValue(v), v).toBeNull();
    }
  });
});
