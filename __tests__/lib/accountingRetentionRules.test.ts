// @vitest-environment node
/**
 * How long accounting documents are kept (lib/accounting/retentionRules.ts) — the rules only, Q7.1; nothing here deletes.
 * The owner (2026-12-14): invoices, receipts, billing notes, credit and debit notes are kept 6 years, counted from the END
 * of the document's year, and go together as ONE set when they are linked:
 *  • the set is due on 1 January of (year of its NEWEST date + 6 + 1);
 *  • the newest date is the latest of the documents' dates, the dates money was received against them (voided too) and the
 *    dates commission was paid out on them (voided too) — the rule errs on the side of keeping;
 *  • a date that cannot be read (or is before the year 2000) makes the set NEVER due.
 */
import { describe, it, expect } from "vitest";
import {
  RETENTION_YEARS,
  buildRetentionSets,
  isDueOn,
  retentionDueDate,
  setsDueBy,
  type RetentionBillingItem,
  type RetentionDoc,
  type RetentionPayment,
  type RetentionPayout,
  type RetentionSet,
} from "@/app/lib/accounting/retentionRules";

const doc = (id: string, over: Partial<RetentionDoc> = {}): RetentionDoc => ({
  id,
  docType: "INV",
  docNo: `INV-${id}`,
  status: "issued",
  issueDate: "2026-03-05",
  customerPoNo: "",
  buyerName: "บริษัท เอ จำกัด",
  totalSatang: 107000,
  relatedDocId: null,
  salesOrderId: null,
  salesRecordId: null,
  ...over,
});
const pay = (over: Partial<RetentionPayment> = {}): RetentionPayment => ({ documentId: null, receiptId: null, billingNoteId: null, paidDate: "2026-03-10", ...over });
const payout = (salesOrderId: string, paidDate: string): RetentionPayout => ({ salesOrderId, paidDate });
const item = (billingNoteId: string, invoiceId: string): RetentionBillingItem => ({ billingNoteId, invoiceId });

function build(
  documents: RetentionDoc[],
  extra: { payments?: RetentionPayment[]; billingItems?: RetentionBillingItem[]; payouts?: RetentionPayout[] } = {}
): RetentionSet[] {
  return buildRetentionSets({ documents, payments: [], billingItems: [], payouts: [], ...extra });
}
const idsOf = (sets: RetentionSet[]) => sets.map((s) => s.documentIds);

describe("RETENTION_YEARS", () => {
  it("is 6", () => {
    expect(RETENTION_YEARS).toBe(6);
  });
});

describe("retentionDueDate", () => {
  it("is 1 January of the year after the 6th year — counted from the END of the document's year", () => {
    expect(retentionDueDate("2026-03-05")).toBe("2033-01-01");
    expect(retentionDueDate("2026-12-31")).toBe("2033-01-01");
    expect(retentionDueDate("2026-01-01")).toBe("2033-01-01");
    expect(retentionDueDate("2027-01-01")).toBe("2034-01-01");
  });

  it("a leap day counts like any other day of its year", () => {
    expect(retentionDueDate("2028-02-29")).toBe("2035-01-01");
  });

  it("is null for anything that is not a real calendar day", () => {
    for (const bad of ["", "2026-13-01", "2026-02-30", "2027-02-29", "26-01-01", "2026-1-1", "2026/03/05", "abc", " 2026-03-05"]) {
      expect(retentionDueDate(bad), JSON.stringify(bad)).toBeNull();
    }
  });

  it("is null for a year before 2000 — the company began in 2026, so 0026 or 1026 is a typing mistake that would delete a set almost at once", () => {
    for (const bad of ["1026-05-01", "0026-05-01", "1999-12-31"]) {
      expect(retentionDueDate(bad), bad).toBeNull();
    }
  });

  it("the year 2000 itself is readable", () => {
    expect(retentionDueDate("2000-01-01")).toBe("2007-01-01");
  });

  it("a due date that would need a fifth digit is null — it could not be compared as text, so it must never read as due", () => {
    expect(retentionDueDate("9992-12-31")).toBe("9999-01-01");
    expect(retentionDueDate("9993-01-01")).toBeNull();
    expect(retentionDueDate("9999-12-31")).toBeNull();
    const sets = build([doc("far", { issueDate: "9999-12-31" })]);
    expect(sets[0]).toMatchObject({ newestDate: "9999-12-31", dueDate: null });
    expect(setsDueBy(sets, "2999-12-31")).toEqual([]);
  });
});

describe("buildRetentionSets: which documents are one set", () => {
  it("a document with no links is a set of one", () => {
    const sets = build([doc("a")]);
    expect(sets).toHaveLength(1);
    expect(sets[0]).toMatchObject({ key: "a", documentIds: ["a"], newestDate: "2026-03-05", dueDate: "2033-01-01" });
    expect(sets[0].documents).toEqual([doc("a")]);
  });

  it("no documents, no sets", () => {
    expect(build([])).toEqual([]);
    expect(build([], { payments: [pay({ documentId: "x" })], payouts: [payout("x", "2026-01-01")] })).toEqual([]);
  });

  it("two unrelated documents are two sets", () => {
    const sets = build([doc("a"), doc("b")]);
    expect(idsOf(sets)).toEqual([["a"], ["b"]]);
  });

  it("relatedDocId joins a receipt to its invoice — whatever the types", () => {
    expect(idsOf(build([doc("inv"), doc("re", { docType: "RE", relatedDocId: "inv" })]))).toEqual([["inv", "re"]]);
    expect(idsOf(build([doc("so", { docType: "SO", docNo: null }), doc("re", { docType: "RE", relatedDocId: "so" })]))).toEqual([["re", "so"]]);
    expect(idsOf(build([doc("inv"), doc("cn", { docType: "CN", relatedDocId: "inv" })]))).toEqual([["cn", "inv"]]);
    expect(idsOf(build([doc("inv"), doc("dn", { docType: "DN", relatedDocId: "inv" })]))).toEqual([["dn", "inv"]]);
    expect(idsOf(build([doc("bn", { docType: "BN" }), doc("inv", { relatedDocId: "bn" })]))).toEqual([["bn", "inv"]]);
    // The direction does not matter, nor does the order of the input.
    expect(idsOf(build([doc("re", { docType: "RE", relatedDocId: "inv" }), doc("inv")]))).toEqual([["inv", "re"]]);
  });

  it("salesOrderId joins an invoice to the customer PO it was delivered from", () => {
    const sets = build([doc("so", { docType: "SO", docNo: null }), doc("inv", { salesOrderId: "so" })]);
    expect(idsOf(sets)).toEqual([["inv", "so"]]);
  });

  it("a shared salesRecordId joins the documents of one sale on the Dashboard", () => {
    const sets = build([doc("a", { salesRecordId: "sale1" }), doc("b", { salesRecordId: "sale1" }), doc("c", { salesRecordId: "sale2" })]);
    expect(idsOf(sets)).toEqual([["a", "b"], ["c"]]);
  });

  it("an empty salesRecordId or relatedDocId or salesOrderId links nothing", () => {
    const sets = build([
      doc("a", { salesRecordId: "", relatedDocId: "", salesOrderId: "" }),
      doc("b", { salesRecordId: "", relatedDocId: "", salesOrderId: "" }),
    ]);
    expect(idsOf(sets)).toEqual([["a"], ["b"]]);
  });

  it("a payment row joins its document and its receipt", () => {
    const sets = build([doc("inv"), doc("re", { docType: "RE" })], { payments: [pay({ documentId: "inv", receiptId: "re" })] });
    expect(idsOf(sets)).toEqual([["inv", "re"]]);
  });

  it("a payment row through a billing note joins the note, the receipt and the invoice", () => {
    const sets = build([doc("inv"), doc("re", { docType: "RE" }), doc("bn", { docType: "BN" })], {
      payments: [pay({ documentId: "inv", receiptId: "re", billingNoteId: "bn" })],
    });
    expect(idsOf(sets)).toEqual([["bn", "inv", "re"]]);
  });

  it("a payment row with only some of its three links still joins the ones it has", () => {
    const sets = build([doc("inv"), doc("bn", { docType: "BN" }), doc("other")], { payments: [pay({ documentId: "inv", billingNoteId: "bn", receiptId: "" })] });
    expect(idsOf(sets)).toEqual([["bn", "inv"], ["other"]]);
  });

  it("a billing item joins the billing note and its invoice", () => {
    const sets = build([doc("bn", { docType: "BN" }), doc("inv"), doc("other")], { billingItems: [item("bn", "inv")] });
    expect(idsOf(sets)).toEqual([["bn", "inv"], ["other"]]);
  });

  it("links are transitive: a customer PO, its invoice and the invoice's receipt are one set", () => {
    const sets = build([
      doc("so", { docType: "SO", docNo: null }),
      doc("inv", { salesOrderId: "so" }),
      doc("re", { docType: "RE", relatedDocId: "inv" }),
    ]);
    expect(idsOf(sets)).toEqual([["inv", "re", "so"]]);
  });

  it("an invoice and its credit note are one set even when a receipt hangs on the same invoice", () => {
    const sets = build([doc("inv"), doc("cn", { docType: "CN", relatedDocId: "inv" }), doc("re", { docType: "RE", relatedDocId: "inv" })]);
    expect(idsOf(sets)).toEqual([["cn", "inv", "re"]]);
  });

  it("a billing note with two invoices that each have a receipt is ONE set", () => {
    const sets = build(
      [
        doc("bn", { docType: "BN" }),
        doc("inv1"),
        doc("inv2"),
        doc("re1", { docType: "RE", relatedDocId: "inv1" }),
        doc("re2", { docType: "RE", relatedDocId: "inv2" }),
        doc("lonely"),
      ],
      { billingItems: [item("bn", "inv1"), item("bn", "inv2")] }
    );
    expect(idsOf(sets)).toEqual([["bn", "inv1", "inv2", "re1", "re2"], ["lonely"]]);
  });

  it("drafts and voided documents are members like any other", () => {
    const sets = build([
      doc("inv"),
      doc("draft", { docType: "RE", status: "draft", docNo: null, relatedDocId: "inv" }),
      doc("voided", { docType: "CN", status: "void", relatedDocId: "inv" }),
    ]);
    expect(idsOf(sets)).toEqual([["draft", "inv", "voided"]]);
  });

  it("a link to an id that is not among the documents is ignored and creates no member", () => {
    const sets = build(
      [
        doc("a", { relatedDocId: "gone1", salesOrderId: "gone2" }),
        doc("b", { relatedDocId: "gone1" }),
        doc("c", { salesRecordId: null }),
      ],
      {
        payments: [pay({ documentId: "gone3", receiptId: "gone4", billingNoteId: "gone5" })],
        billingItems: [item("gone6", "gone7"), item("gone6", "a")],
      }
    );
    // "a" and "b" both point at "gone1", which is not a document, so that is no link between them.
    expect(idsOf(sets)).toEqual([["a"], ["b"], ["c"]]);
    expect(sets.flatMap((s) => s.documentIds).sort()).toEqual(["a", "b", "c"]);
  });

  it("a payment row or billing item whose documents are gone changes no date", () => {
    const sets = build([doc("a")], {
      payments: [pay({ documentId: "gone", paidDate: "2031-01-01" }), pay({ documentId: "gone", paidDate: "not a date" })],
      billingItems: [item("gone", "gone2")],
      payouts: [payout("gone", "2031-01-01"), payout("gone", "garbage")],
    });
    expect(sets[0]).toMatchObject({ newestDate: "2026-03-05", dueDate: "2033-01-01" });
  });

  it("the same id twice in the input is one document", () => {
    const sets = build([doc("a"), doc("a")]);
    expect(sets).toHaveLength(1);
    expect(sets[0].documentIds).toEqual(["a"]);
    expect(sets[0].documents).toHaveLength(1);
  });

  it("a document that points at itself is still a set of one", () => {
    const sets = build([doc("a", { relatedDocId: "a", salesOrderId: "a" })]);
    expect(idsOf(sets)).toEqual([["a"]]);
  });
});

describe("buildRetentionSets: the newest date and the due date", () => {
  it("the newest date governs: an invoice of 2026 with a receipt of 2027 is due on 2034-01-01, BOTH of them", () => {
    const sets = build([doc("inv", { issueDate: "2026-11-30" }), doc("re", { docType: "RE", issueDate: "2027-01-05", relatedDocId: "inv" })]);
    expect(sets).toHaveLength(1);
    expect(sets[0]).toMatchObject({ newestDate: "2027-01-05", dueDate: "2034-01-01", documentIds: ["inv", "re"] });
  });

  it("a set whose documents share a year is due on the 1 January after the 6th year", () => {
    const sets = build([doc("inv", { issueDate: "2026-03-05" }), doc("re", { docType: "RE", issueDate: "2026-12-31", relatedDocId: "inv" })]);
    expect(sets[0]).toMatchObject({ newestDate: "2026-12-31", dueDate: "2033-01-01" });
  });

  it("a payment's paidDate later than every document date moves the due date", () => {
    const sets = build([doc("inv", { issueDate: "2026-03-05" })], { payments: [pay({ documentId: "inv", paidDate: "2028-06-01" })] });
    expect(sets[0]).toMatchObject({ newestDate: "2028-06-01", dueDate: "2035-01-01" });
  });

  it("a payment earlier than the newest document changes nothing", () => {
    const sets = build([doc("inv", { issueDate: "2027-03-05" })], { payments: [pay({ documentId: "inv", paidDate: "2026-04-01" })] });
    expect(sets[0]).toMatchObject({ newestDate: "2027-03-05", dueDate: "2034-01-01" });
  });

  it("a VOIDED payment still counts (the row carries no flag the rules look at, so it is read like any other)", () => {
    // The row type has no voided column on purpose: voided or live, the date money moved is a date of the set.
    const row: RetentionPayment = pay({ documentId: "inv", paidDate: "2029-02-02" });
    expect(Object.keys(row).sort()).toEqual(["billingNoteId", "documentId", "paidDate", "receiptId"]);
    const sets = build([doc("inv")], { payments: [row] });
    expect(sets[0].dueDate).toBe("2036-01-01");
  });

  it("a payment row that names several members puts its date on the ONE set they form", () => {
    const sets = build([doc("inv"), doc("re", { docType: "RE" }), doc("bn", { docType: "BN" }), doc("other")], {
      payments: [pay({ documentId: "inv", receiptId: "re", billingNoteId: "bn", paidDate: "2030-05-05" })],
    });
    expect(sets.map((s) => [s.documentIds, s.dueDate])).toEqual([
      [["other"], "2033-01-01"],
      [["bn", "inv", "re"], "2037-01-01"],
    ]);
  });

  it("a payment row that names a member only through its receipt still counts for that member's set", () => {
    const sets = build([doc("re", { docType: "RE" })], { payments: [pay({ documentId: "gone", receiptId: "re", paidDate: "2027-07-07" })] });
    expect(sets[0]).toMatchObject({ newestDate: "2027-07-07", dueDate: "2034-01-01" });
  });

  it("a commission payout's paidDate counts for the set of its customer PO — voided or not", () => {
    const docs = [doc("so", { docType: "SO", docNo: null, issueDate: "2026-02-01" }), doc("inv", { salesOrderId: "so", issueDate: "2026-03-01" })];
    const sets = build(docs, { payouts: [payout("so", "2027-04-04"), payout("so", "2026-05-05")] });
    expect(sets).toHaveLength(1);
    expect(sets[0]).toMatchObject({ newestDate: "2027-04-04", dueDate: "2034-01-01" });
  });

  it("a payout of a customer PO that is not among the documents counts for nothing", () => {
    const sets = build([doc("inv")], { payouts: [payout("someone-else", "2040-01-01")] });
    expect(sets[0].dueDate).toBe("2033-01-01");
  });

  it("each set has its own newest date", () => {
    const sets = build([doc("a", { issueDate: "2026-01-01" }), doc("b", { issueDate: "2027-06-01" }), doc("b2", { issueDate: "2026-02-02", relatedDocId: "b" })]);
    expect(sets.map((s) => [s.key, s.newestDate, s.dueDate])).toEqual([
      ["a", "2026-01-01", "2033-01-01"],
      ["b", "2027-06-01", "2034-01-01"],
    ]);
  });
});

describe("buildRetentionSets: a date that cannot be read means NEVER due", () => {
  it("one unreadable document date makes the whole set null — newestDate and dueDate", () => {
    const sets = build([doc("inv"), doc("re", { docType: "RE", relatedDocId: "inv", issueDate: "2026-13-01" })]);
    expect(sets).toHaveLength(1);
    expect(sets[0].newestDate).toBeNull();
    expect(sets[0].dueDate).toBeNull();
    // Its members are still listed, so the owner can see what is stuck.
    expect(sets[0].documentIds).toEqual(["inv", "re"]);
  });

  it("an unreadable payment date makes the set null", () => {
    const sets = build([doc("inv")], { payments: [pay({ documentId: "inv", paidDate: "" })] });
    expect(sets[0]).toMatchObject({ newestDate: null, dueDate: null });
  });

  it("an unreadable payout date makes the set null", () => {
    const sets = build([doc("so", { docType: "SO", docNo: null })], { payouts: [payout("so", "2026-02-30")] });
    expect(sets[0]).toMatchObject({ newestDate: null, dueDate: null });
  });

  it("a year before 2000 anywhere in the set makes it null, even next to a good date", () => {
    expect(build([doc("a", { issueDate: "0026-05-01" })])[0].dueDate).toBeNull();
    expect(build([doc("a", { issueDate: "1026-05-01" })])[0].dueDate).toBeNull();
    const sets = build([doc("a", { issueDate: "2026-05-01" })], { payments: [pay({ documentId: "a", paidDate: "1026-05-01" })] });
    expect(sets[0]).toMatchObject({ newestDate: null, dueDate: null });
  });

  it("only the set that holds the bad date is null — the others keep their due dates", () => {
    const sets = build([doc("good"), doc("bad", { issueDate: "oops" })]);
    expect(sets.map((s) => [s.key, s.dueDate])).toEqual([
      ["good", "2033-01-01"],
      ["bad", null],
    ]);
  });

  it("setsDueBy never returns a set with an unreadable date, however late the day", () => {
    const sets = build([doc("good"), doc("bad", { issueDate: "oops" })]);
    expect(setsDueBy(sets, "2999-12-31").map((s) => s.key)).toEqual(["good"]);
    expect(isDueOn(sets[1], "2999-12-31")).toBe(false);
  });
});

describe("isDueOn and setsDueBy", () => {
  const sets = build([
    doc("y26", { issueDate: "2026-06-01" }),
    doc("y27", { issueDate: "2027-06-01" }),
    doc("y27b", { issueDate: "2027-01-01" }),
    doc("y28", { issueDate: "2028-06-01" }),
  ]);

  it("the boundary: due 2033-01-01 is not due on 2032-12-31, and is due on 2033-01-01 and every day after", () => {
    const set = sets.find((s) => s.key === "y26")!;
    expect(set.dueDate).toBe("2033-01-01");
    expect(isDueOn(set, "2032-12-31")).toBe(false);
    expect(isDueOn(set, "2033-01-01")).toBe(true);
    expect(isDueOn(set, "2033-01-02")).toBe(true);
    expect(isDueOn(set, "2040-06-30")).toBe(true);
  });

  it("a day that is not a real date makes nothing due — keep rather than delete", () => {
    const set = sets.find((s) => s.key === "y26")!;
    for (const bad of ["", "abc", "2033-13-01", "2033-1-1", "9999"]) {
      expect(isDueOn(set, bad), JSON.stringify(bad)).toBe(false);
    }
    expect(setsDueBy(sets, "abc")).toEqual([]);
  });

  it("setsDueBy returns only the due sets, sorted by dueDate then key", () => {
    expect(setsDueBy(sets, "2032-12-31")).toEqual([]);
    expect(setsDueBy(sets, "2033-01-01").map((s) => s.key)).toEqual(["y26"]);
    expect(setsDueBy(sets, "2034-01-01").map((s) => s.key)).toEqual(["y26", "y27", "y27b"]);
    expect(setsDueBy(sets, "2035-06-01").map((s) => s.key)).toEqual(["y26", "y27", "y27b", "y28"]);
  });

  it("setsDueBy puts a later-keyed set with an earlier due date first, and does not change its input", () => {
    const input: RetentionSet[] = [...sets].reverse();
    const copy = [...input];
    const out = setsDueBy(input, "2035-01-01");
    expect(out.map((s) => s.dueDate)).toEqual(["2033-01-01", "2034-01-01", "2034-01-01", "2035-01-01"]);
    expect(out.map((s) => s.key)).toEqual(["y26", "y27", "y27b", "y28"]);
    expect(input).toEqual(copy);
  });
});

describe("buildRetentionSets: the same input always gives the same output", () => {
  it("key is the smallest id, documentIds are sorted, members are sorted by issueDate then docNo (nulls last) then id", () => {
    const sets = build([
      doc("m3", { issueDate: "2026-03-01", docNo: "B-2", relatedDocId: "m1" }),
      doc("m1", { issueDate: "2026-03-01", docNo: "B-2" }),
      doc("m2", { issueDate: "2026-03-01", docNo: null, relatedDocId: "m1" }),
      doc("m0", { issueDate: "2026-04-01", docNo: "A-1", relatedDocId: "m1" }),
      doc("m9", { issueDate: "2026-02-01", docNo: "Z-9", relatedDocId: "m1" }),
    ]);
    expect(sets).toHaveLength(1);
    expect(sets[0].key).toBe("m0");
    expect(sets[0].documentIds).toEqual(["m0", "m1", "m2", "m3", "m9"]);
    // Feb first; then March: docNo "B-2" (m1, m3 — by id), then the one with no docNo (m2); April last.
    expect(sets[0].documents.map((d) => d.id)).toEqual(["m9", "m1", "m3", "m2", "m0"]);
  });

  it("ids are compared as plain strings, not by locale or by number", () => {
    const sets = build([doc("b"), doc("B"), doc("10"), doc("9")], {
      billingItems: [item("b", "B"), item("B", "10"), item("10", "9")],
    });
    expect(sets).toHaveLength(1);
    expect(sets[0].documentIds).toEqual(["10", "9", "B", "b"]);
    expect(sets[0].key).toBe("10");
  });

  it("sets come out sorted by dueDate (null last), then key", () => {
    const sets = build([
      doc("z", { issueDate: "2026-01-01" }),
      doc("a", { issueDate: "2028-01-01" }),
      doc("m", { issueDate: "2027-01-01" }),
      doc("bad", { issueDate: "nope" }),
      doc("b", { issueDate: "2026-12-31" }),
      doc("c", { issueDate: "2026-02-02" }),
    ]);
    expect(sets.map((s) => [s.key, s.dueDate])).toEqual([
      ["b", "2033-01-01"],
      ["c", "2033-01-01"],
      ["z", "2033-01-01"],
      ["m", "2034-01-01"],
      ["a", "2035-01-01"],
      ["bad", null],
    ]);
  });

  it("a shuffled input — documents, payments, billing items and payouts — gives exactly the same result", () => {
    const documents = [
      doc("so", { docType: "SO", docNo: null, issueDate: "2026-01-10" }),
      doc("inv1", { salesOrderId: "so", issueDate: "2026-02-10" }),
      doc("inv2", { issueDate: "2026-02-11" }),
      doc("bn", { docType: "BN", docNo: "BN-1", issueDate: "2026-03-01" }),
      doc("re1", { docType: "RE", relatedDocId: "inv1", issueDate: "2026-03-05" }),
      doc("re2", { docType: "RE", relatedDocId: "inv2", issueDate: "2026-03-06" }),
      doc("cn", { docType: "CN", relatedDocId: "inv2", issueDate: "2027-01-02" }),
      doc("sale-a", { salesRecordId: "s1", issueDate: "2026-07-07" }),
      doc("sale-b", { salesRecordId: "s1", issueDate: "2026-07-08" }),
      doc("alone", { issueDate: "2026-09-09" }),
      doc("broken", { issueDate: "2026-99-99" }),
    ];
    const payments = [
      pay({ documentId: "inv1", receiptId: "re1", paidDate: "2026-03-05" }),
      pay({ documentId: "inv2", receiptId: "re2", billingNoteId: "bn", paidDate: "2028-03-06" }),
    ];
    const billingItems = [item("bn", "inv1"), item("bn", "inv2")];
    const payouts = [payout("so", "2026-04-04"), payout("so", "2026-05-05")];

    const straight = buildRetentionSets({ documents, payments, billingItems, payouts });
    const reversed = buildRetentionSets({
      documents: [...documents].reverse(),
      payments: [...payments].reverse(),
      billingItems: [...billingItems].reverse(),
      payouts: [...payouts].reverse(),
    });
    const rotated = buildRetentionSets({
      documents: [...documents.slice(5), ...documents.slice(0, 5)],
      payments,
      billingItems,
      payouts: [...payouts].reverse(),
    });
    expect(reversed).toEqual(straight);
    expect(rotated).toEqual(straight);
    // And what that result is: one big set (so, invoices, receipts, note, credit note) due from its newest date, the payment of 2028.
    expect(straight.map((s) => [s.documentIds, s.dueDate])).toEqual([
      [["alone"], "2033-01-01"],
      [["sale-a", "sale-b"], "2033-01-01"],
      [["bn", "cn", "inv1", "inv2", "re1", "re2", "so"], "2035-01-01"],
      [["broken"], null],
    ]);
  });
});
