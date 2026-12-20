import { describe, it, expect } from "vitest";
import { linkLines, blockedHints, linksUrl, deleteUrl, KIND_NOUN, BLOCKED_HINT, caretakerNotice } from "@/app/customers/linkHelpers";

/** Every accounting count at 1 — one of each type, plus one of a type that is none of them. */
const ONE_OF_EACH = { salesOrders: 1, invoices: 1, billingNotes: 1, receipts: 1, creditNotes: 1, debitNotes: 1, otherAccountingDocs: 1 };
const ACCOUNTING_LINES = [
  "PO ลูกค้า 1 ใบ",
  "ใบแจ้งหนี้ 1 ใบ",
  "ใบวางบิล 1 ใบ",
  "ใบเสร็จรับเงิน 1 ใบ",
  "ใบลดหนี้ 1 ใบ",
  "ใบเพิ่มหนี้ 1 ใบ",
  "เอกสารบัญชีอื่น 1 ใบ",
];
const ACCOUNTING_HINT_START = "ใบร่างแก้ไขหรือลบได้ที่หน้าบัญชี ส่วนเอกสารที่ออกแล้วต้องเก็บไว้ จึงควรเก็บ";

describe("linkLines", () => {
  it("a customer: one line per kind of record still pointing at it, in a fixed order", () => {
    expect(linkLines("customer", { serviceJobs: 1, equipments: 2, salesRecords: 0, callSchedules: 3 })).toEqual([
      "เครื่องมือ 2 เครื่อง",
      "นัดโทรติดตาม 3 นัด",
      "ใบ Job 1 ใบ",
    ]);
    expect(linkLines("customer", { salesRecords: 4 })).toEqual(["รายการขาย 4 รายการ"]);
  });

  // A person listed on a job sheet as an additional contact holds the record just as the sheet's own customer does.
  it("a customer who is an additional contact on job sheets: its own line, right after the sheets of their own", () => {
    expect(linkLines("customer", { serviceJobContacts: 2 })).toEqual(["ใบ Job (ผู้ติดต่อเพิ่มเติม) 2 ใบ"]);
    expect(
      linkLines("customer", { serviceJobContacts: 1, serviceJobs: 3, equipments: 1, invoices: 1 })
    ).toEqual(["เครื่องมือ 1 เครื่อง", "ใบ Job 3 ใบ", "ใบ Job (ผู้ติดต่อเพิ่มเติม) 1 ใบ", "ใบแจ้งหนี้ 1 ใบ"]);
    // …and only a customer's: a company and a salesperson have no such count.
    expect(linkLines("company", { serviceJobContacts: 2 })).toEqual([]);
    expect(linkLines("salesperson", { serviceJobContacts: 2 })).toEqual([]);
  });

  it("held ONLY by an additional-contact line the usual hint still shows — it is the record's own count", () => {
    expect(blockedHints("customer", { serviceJobContacts: 1 })).toEqual([BLOCKED_HINT.customer]);
  });

  it("a company and a salesperson", () => {
    expect(linkLines("company", { customers: 12, serviceJobs: 2 })).toEqual(["ลูกค้า 12 ราย", "ใบ Job 2 ใบ"]);
    expect(linkLines("salesperson", { salesRecords: 1 })).toEqual(["รายการขาย 1 รายการ"]);
  });

  it("separates thousands", () => {
    expect(linkLines("company", { customers: 1234 })).toEqual(["ลูกค้า 1,234 ราย"]);
  });

  it("counts given as text are read as numbers", () => {
    expect(linkLines("salesperson", { salesRecords: "3" })).toEqual(["รายการขาย 3 รายการ"]);
  });

  it("nothing pointing at it — or an answer that is not counts — is no lines", () => {
    expect(linkLines("customer", { equipments: 0, salesRecords: 0, callSchedules: 0, serviceJobs: 0 })).toEqual([]);
    expect(linkLines("customer", { equipments: -1, salesRecords: "x", callSchedules: null })).toEqual([]);
    expect(linkLines("customer", [])).toEqual([]);
    expect(linkLines("customer", null)).toEqual([]);
    expect(linkLines("customer", "<html>")).toEqual([]);
    // Another kind's keys are not this kind's.
    expect(linkLines("salesperson", { customers: 5 })).toEqual([]);
  });

  // The accounting documents (the owner decided: no record that still has one can be deleted) — the same list for all
  // three kinds, one line per type, after the kind's own lines.
  it.each(["customer", "company", "salesperson"] as const)("a %s: one line per type of accounting document, in a fixed order", (kind) => {
    expect(linkLines(kind, ONE_OF_EACH)).toEqual(ACCOUNTING_LINES);
  });

  it("the accounting lines come after the kind's own, with their counts", () => {
    expect(linkLines("customer", { equipments: 2, invoices: 3, serviceJobs: 1, receipts: 1 })).toEqual([
      "เครื่องมือ 2 เครื่อง",
      "ใบ Job 1 ใบ",
      "ใบแจ้งหนี้ 3 ใบ",
      "ใบเสร็จรับเงิน 1 ใบ",
    ]);
    expect(linkLines("company", { customers: 12, salesOrders: 2, otherAccountingDocs: 1 })).toEqual([
      "ลูกค้า 12 ราย",
      "PO ลูกค้า 2 ใบ",
      "เอกสารบัญชีอื่น 1 ใบ",
    ]);
    expect(linkLines("salesperson", { salesRecords: 1, creditNotes: 1, debitNotes: 4 })).toEqual([
      "รายการขาย 1 รายการ",
      "ใบลดหนี้ 1 ใบ",
      "ใบเพิ่มหนี้ 4 ใบ",
    ]);
  });

  it("an accounting count of none, or nonsense, is no line; thousands are separated", () => {
    expect(linkLines("company", { invoices: 0, receipts: "x", creditNotes: -1, debitNotes: null })).toEqual([]);
    expect(linkLines("company", { invoices: 1234 })).toEqual(["ใบแจ้งหนี้ 1,234 ใบ"]);
  });
});

describe("blockedHints — what to do about it, under the list", () => {
  const ACCOUNTING_NOUN = { customer: "ลูกค้ารายนี้", company: "บริษัทนี้", salesperson: "พนักงานขายคนนี้" } as const;
  const own = {
    customer: { equipments: 1 },
    company: { customers: 1 },
    salesperson: { salesRecords: 1 },
  } as const;
  const kinds = ["customer", "company", "salesperson"] as const;

  it.each(kinds)("a %s held only by its own records: the usual hint, as before", (kind) => {
    expect(blockedHints(kind, own[kind])).toEqual([BLOCKED_HINT[kind]]);
  });

  it.each(kinds)("a %s held only by accounting documents: only the accounting hint — the usual one would send them to move records that are not there", (kind) => {
    const hints = blockedHints(kind, { invoices: 2 });
    expect(hints).toEqual([`${ACCOUNTING_HINT_START}${ACCOUNTING_NOUN[kind]}ไว้`]);
    expect(hints).not.toContain(BLOCKED_HINT[kind]);
  });

  it.each(kinds)("a %s held by both: the usual hint first, then the accounting one", (kind) => {
    expect(blockedHints(kind, { ...own[kind], receipts: 1 })).toEqual([BLOCKED_HINT[kind], `${ACCOUNTING_HINT_START}${ACCOUNTING_NOUN[kind]}ไว้`]);
  });

  it.each(kinds)("a %s with no counts, none at all or an answer that is not counts (the server's own refusal): the usual hint", (kind) => {
    for (const counts of [undefined, null, [], {}, "<html>", { invoices: 0, equipments: 0 }]) {
      expect(blockedHints(kind, counts)).toEqual([BLOCKED_HINT[kind]]);
    }
  });

  it("any type of accounting document is enough, an unknown one included", () => {
    for (const key of Object.keys(ONE_OF_EACH)) {
      expect(blockedHints("company", { [key]: 1 })).toEqual([`${ACCOUNTING_HINT_START}บริษัทนี้ไว้`]);
    }
  });
});

describe("urls", () => {
  it("each kind has its own route, the id encoded", () => {
    expect(linksUrl("customer", "a/b")).toBe("/api/customers/a%2Fb/links");
    expect(linksUrl("company", "co1")).toBe("/api/companies/co1/links");
    expect(linksUrl("salesperson", "sp1")).toBe("/api/salespeople/sp1/links");
    expect(deleteUrl("customer", "c 1")).toBe("/api/customers/c%201");
    expect(deleteUrl("company", "co1")).toBe("/api/companies/co1");
    expect(deleteUrl("salesperson", "sp1")).toBe("/api/salespeople/sp1");
  });
});

describe("wording", () => {
  it("every kind says what it is, why it cannot go and what to do", () => {
    for (const kind of ["customer", "company", "salesperson"] as const) {
      expect(KIND_NOUN[kind].title).toBeTruthy();
      expect(KIND_NOUN[kind].refused).toMatch(/^ลบ.+ไม่ได้$/);
      expect(KIND_NOUN[kind].done).toMatch(/^ลบ.+สำเร็จ$/);
      expect(BLOCKED_HINT[kind]).toMatch(/ก่อน/);
    }
  });
});

describe("caretakerNotice — deleting a salesperson who looks after companies", () => {
  it("nothing to say when they look after none", () => {
    expect(caretakerNotice([])).toBeNull();
  });

  it("names them, ก→ฮ, and says they will have nobody", () => {
    expect(caretakerNotice(["บริษัท ข", "บริษัท ก"])).toBe(
      "ดูแลบริษัทอยู่ 2 บริษัท: บริษัท ก, บริษัท ข — ลบแล้วบริษัทเหล่านี้จะเป็น เซลล์ผู้ดูแล: ไม่ระบุ"
    );
  });

  it("names five and counts the rest", () => {
    const many = ["ก", "ข", "ค", "ง", "จ", "ฉ", "ช"].map((c) => `บริษัท ${c}`);
    expect(caretakerNotice(many)).toBe(
      "ดูแลบริษัทอยู่ 7 บริษัท: บริษัท ก, บริษัท ข, บริษัท ค, บริษัท ง, บริษัท จ และอีก 2 บริษัท — ลบแล้วบริษัทเหล่านี้จะเป็น เซลล์ผู้ดูแล: ไม่ระบุ"
    );
  });
});
