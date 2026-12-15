/**
 * The contacts of ONE company, for the quotation builder's step after a company
 * is picked (app/quotation/companyContacts.ts): who can be offered, and what
 * filling one in writes into the document. Pure.
 */
import { describe, it, expect } from "vitest";
import { contactsOfCompany, contactFields, CONTACT_TYPED_OWN } from "@/app/quotation/companyContacts";

const rows = [
  { id: "c1", name: "คุณสมชาย ใจดี", companyId: "k1", phone: "081-234-5678", email: "somchai@a.co.th" },
  { id: "c2", name: "คุณกานดา", companyId: "k1", phone: "", email: "" },
  { id: "c3", name: "คุณสมหญิง", companyId: "k2", phone: "089-999-0000", email: "" },
  { id: "c4", name: "   ", companyId: "k1", phone: "090-000-0000", email: "" }, // nothing to call them by
  { id: "", name: "คุณไม่มีรหัส", companyId: "k1", phone: "", email: "" }, // nothing to pick them by
  { id: "c6", name: "คุณไม่มีบริษัท", companyId: "", phone: "", email: "" },
  { id: "c7", name: "คุณคอลัมน์ว่าง", phone: "", email: "" }, // no companyId at all
];

describe("contactsOfCompany", () => {
  it("only the contacts of that company, by name in Thai order", () => {
    expect(contactsOfCompany(rows, "k1").map((c) => c.id)).toEqual(["c2", "c1"]);
    expect(contactsOfCompany(rows, "k2").map((c) => c.id)).toEqual(["c3"]);
  });

  it("leaves out a contact with no name and one with no id", () => {
    const ids = contactsOfCompany(rows, "k1").map((c) => c.id);
    expect(ids).not.toContain("c4");
    expect(ids).not.toContain("");
  });

  it("a company with no contacts, and no company at all: nobody (a blank id is never 'the company of' a contact without one)", () => {
    expect(contactsOfCompany(rows, "k9")).toEqual([]);
    expect(contactsOfCompany(rows, "")).toEqual([]);
  });

  it("does not reorder or change what it was given", () => {
    const before = JSON.stringify(rows);
    contactsOfCompany(rows, "k1");
    expect(JSON.stringify(rows)).toBe(before);
  });
});

describe("contactFields — what filling a contact in writes (the rules of picking that contact)", () => {
  const prev = { customerPhone: "02-000-0000", customerEmail: "old@x.co.th" };

  it("the contact's own name, id, phone and e-mail", () => {
    expect(contactFields(rows[0], { phone: "02-111-2222" }, prev)).toEqual({
      customerContact: "คุณสมชาย ใจดี",
      customerId: "c1",
      customerPhone: "081-234-5678",
      customerEmail: "somchai@a.co.th",
    });
  });

  it("no phone on the contact: the company's; none there either: what the document had", () => {
    expect(contactFields(rows[1], { phone: "02-111-2222" }, prev).customerPhone).toBe("02-111-2222");
    expect(contactFields(rows[1], { phone: "" }, prev).customerPhone).toBe("02-000-0000");
    expect(contactFields(rows[1], undefined, prev).customerPhone).toBe("02-000-0000");
  });

  it("no e-mail on the contact: what the document had", () => {
    expect(contactFields(rows[1], undefined, prev).customerEmail).toBe("old@x.co.th");
  });
});

describe("CONTACT_TYPED_OWN", () => {
  it("is not the id of any contact (ids are written as text of letters and digits)", () => {
    expect(CONTACT_TYPED_OWN).toMatch(/^__.+__$/);
  });
});
