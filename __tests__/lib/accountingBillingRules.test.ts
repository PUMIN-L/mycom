/**
 * Billing notes (lib/accounting/billingRules.ts) — pure:
 *  • what makes one: a customer, at least one invoice, a due date not before it;
 *  • money received against it spread over its invoices, oldest first — the
 *    withholding by each one's services, the bank fee by amount, each one's
 *    share of its own VAT (the settling payment takes what is left) — every
 *    share adding up exactly;
 *  • where it stands, from its invoices as they are now.
 * Every figure is worked out by hand.
 */
import { describe, it, expect } from "vitest";
import {
  BILLING_LIMITS,
  BILLING_STATUS_LABELS,
  BILLING_STATUS_STYLES,
  billingCreditOf,
  billingEditBlockedByPayment,
  billingEditChanged,
  billingNoteEditChanges,
  billingNoteProblems,
  billingNoteTextProblem,
  billingStatusOf,
  cleanBillingNoteInput,
  cleanBillingNoteText,
  defaultBillingCreditDays,
  defaultBillingSalespersonId,
  firstBillingProblem,
  spreadBillingPayment,
  suggestedBillingWhtSatang,
  typedBillingInputOf,
  typedBillingNoteChanges,
  type BilledInvoice,
  type BillingNoteEditChanges,
  type BillingNoteEditState,
  type TypedBillingNoteChanges,
  type TypedBillingState,
} from "@/app/lib/accounting/billingRules";
import type { InvoiceInput } from "@/app/lib/accounting/invoiceRules";

describe("cleanBillingNoteInput / billingNoteProblems", () => {
  it("takes each invoice once, in the order given", () => {
    const input = cleanBillingNoteInput({ companyId: "co1", invoiceIds: ["b", "a", "b", "", 5], issueDate: "2026-11-19", creditDays: 30, note: " ส่งพร้อมเช็ค " });
    expect(input.invoiceIds).toEqual(["b", "a", "5"]);
    expect(input.note).toBe("ส่งพร้อมเช็ค");
    expect(input.creditDays).toBe(30);
  });

  it("takes the credit as whole days: typed text and a number alike, none = 0, nonsense stays out of range to be refused", () => {
    const days = (creditDays: unknown) => cleanBillingNoteInput({ creditDays }).creditDays;
    expect(days("45")).toBe(45);
    expect(days(" 7 ")).toBe(7);
    expect(days(29.6)).toBe(30);
    expect(days("")).toBe(0);
    expect(days(undefined)).toBe(0);
    expect(days(null)).toBe(0);
    expect(days("abc")).toBe(-1);
    // The old field is gone: a date typed as นัดชำระ is not read as credit.
    expect(cleanBillingNoteInput({ dueDate: "2026-12-01" })).not.toHaveProperty("dueDate");
  });

  it("wants a customer, an invoice, a date — and a credit of 0–365 whole days", () => {
    const ok = { companyId: "co1", buyerName: "", invoiceIds: ["a"], issueDate: "2026-11-19", creditDays: 30, note: "" };
    expect(firstBillingProblem(billingNoteProblems(ok))).toBeNull();
    expect(firstBillingProblem(billingNoteProblems({ ...ok, creditDays: 0 }))).toBeNull();
    expect(firstBillingProblem(billingNoteProblems({ ...ok, creditDays: 365 }))).toBeNull();
    expect(billingNoteProblems({ ...ok, companyId: "" }).buyerName).toBe("กรุณาเลือกลูกค้า");
    expect(billingNoteProblems({ ...ok, invoiceIds: [] }).invoiceIds).toBe("กรุณาเลือกใบแจ้งหนี้อย่างน้อย 1 ใบ");
    expect(billingNoteProblems({ ...ok, issueDate: "" }).issueDate).toBe("กรุณาเลือกวันที่วางบิล");
    expect(billingNoteProblems({ ...ok, creditDays: -1 }).creditDays).toBe("เครดิตต้องอยู่ระหว่าง 0–365 วัน");
    expect(billingNoteProblems({ ...ok, creditDays: 366 }).creditDays).toBe("เครดิตต้องอยู่ระหว่าง 0–365 วัน");
    expect(billingNoteProblems({ ...ok, creditDays: 1.5 }).creditDays).toBe("เครดิตต้องอยู่ระหว่าง 0–365 วัน");
    expect(billingNoteProblems({ ...ok, invoiceIds: Array.from({ length: 101 }, (_, i) => `i${i}`) }).invoiceIds).toContain("ไม่เกิน 100");
    expect(BILLING_LIMITS.creditDays).toBe(365);
  });

  it("the first problem is the one highest on the form", () => {
    const bad = { companyId: "co1", buyerName: "", invoiceIds: ["a"], issueDate: "2026-11-19", creditDays: 999, note: "x".repeat(BILLING_LIMITS.note + 1) };
    expect(firstBillingProblem(billingNoteProblems(bad))).toBe("เครดิตต้องอยู่ระหว่าง 0–365 วัน");
  });
});

// ── The owner, 2026-12-08: "เพิ่มผู้ขายได้" — choose the note's ผู้ขาย (or add a new one) ──
describe("the ผู้ขาย a note is made with", () => {
  it("none sent follows the invoices (null); '' is no ผู้ขาย; an id is kept, trimmed", () => {
    expect(cleanBillingNoteInput({}).salespersonId).toBeNull();
    expect(cleanBillingNoteInput({ salespersonId: null }).salespersonId).toBeNull();
    expect(cleanBillingNoteInput({ salespersonId: "" }).salespersonId).toBe("");
    expect(cleanBillingNoteInput({ salespersonId: "  " }).salespersonId).toBe("");
    expect(cleanBillingNoteInput({ salespersonId: " sp1 " }).salespersonId).toBe("sp1");
    expect(cleanBillingNoteInput({ salespersonId: { id: "sp1" } }).salespersonId).toBe("");
  });

  it("defaultBillingSalespersonId: the latest invoice's (by date, the first of a tie, as the server picks the customer); none is ''", () => {
    const a = { issueDate: "2026-11-01", salespersonId: "sp1" };
    const b = { issueDate: "2026-11-05", salespersonId: "sp2" };
    expect(defaultBillingSalespersonId([a, b])).toBe("sp2");
    expect(defaultBillingSalespersonId([b, a])).toBe("sp2");
    expect(defaultBillingSalespersonId([{ ...a, issueDate: b.issueDate }, b])).toBe("sp1");
    expect(defaultBillingSalespersonId([])).toBe("");
    expect(defaultBillingSalespersonId([{ issueDate: "2026-11-01", salespersonId: null }])).toBe("");
    expect(defaultBillingSalespersonId([{ issueDate: "2026-11-01", salespersonId: undefined }])).toBe("");
  });
});

describe("the note's text (typed when making it, edited later)", () => {
  it("is trimmed, text or number only, and kept one past the limit so it can be refused rather than cut", () => {
    expect(cleanBillingNoteText("  เดี๋ยวค่อยเก็บเงิน  ")).toBe("เดี๋ยวค่อยเก็บเงิน");
    expect(cleanBillingNoteText(12)).toBe("12");
    expect(cleanBillingNoteText({})).toBe("");
    expect(cleanBillingNoteText("ก".repeat(BILLING_LIMITS.note + 50))).toHaveLength(BILLING_LIMITS.note + 1);
  });

  it("may be empty (the note removed), up to 1,000 characters, no more", () => {
    expect(billingNoteTextProblem("")).toBeNull();
    expect(billingNoteTextProblem("ก".repeat(BILLING_LIMITS.note))).toBeNull();
    expect(billingNoteTextProblem("ก".repeat(BILLING_LIMITS.note + 1))).toBe(`หมายเหตุยาวเกิน ${BILLING_LIMITS.note} ตัวอักษร`);
  });
});

// ── Editing a note (owner, 2026-12-08: "แก้ได้ทุกอย่างจนกว่าจะรับเงิน") ──
describe("billingNoteEditChanges — what an edit changes", () => {
  const before: BillingNoteEditState = {
    companyId: "co1", buyerName: "บริษัท เอ จำกัด", invoiceIds: ["A", "B"], issueDate: "2026-11-19", creditDays: 30, salespersonId: "sp1", note: "นัดรับเช็ค",
  };
  const none: BillingNoteEditChanges = { customer: false, invoices: false, issueDate: false, creditDays: false, salesperson: false, note: false };

  it("the same state changes nothing", () => {
    expect(billingNoteEditChanges(before, { ...before, invoiceIds: [...before.invoiceIds] })).toEqual(none);
  });

  it("each field on its own", () => {
    expect(billingNoteEditChanges(before, { ...before, issueDate: "2026-11-20" })).toEqual({ ...none, issueDate: true });
    expect(billingNoteEditChanges(before, { ...before, creditDays: 45 })).toEqual({ ...none, creditDays: true });
    expect(billingNoteEditChanges(before, { ...before, salespersonId: "sp2" })).toEqual({ ...none, salesperson: true });
    expect(billingNoteEditChanges(before, { ...before, salespersonId: "" })).toEqual({ ...none, salesperson: true });
    expect(billingNoteEditChanges(before, { ...before, note: "" })).toEqual({ ...none, note: true });
    expect(billingNoteEditChanges(before, { ...before, invoiceIds: ["A"] })).toEqual({ ...none, invoices: true });
    expect(billingNoteEditChanges(before, { ...before, invoiceIds: ["A", "B", "C"] })).toEqual({ ...none, invoices: true });
  });

  it("the ORDER of the invoices counts — it is the order money is spread in", () => {
    expect(billingNoteEditChanges(before, { ...before, invoiceIds: ["B", "A"] })).toEqual({ ...none, invoices: true });
  });

  it("the customer: by the record's id — the printed name is not looked at then", () => {
    expect(billingNoteEditChanges(before, { ...before, companyId: "co2" })).toEqual({ ...none, customer: true });
    expect(billingNoteEditChanges(before, { ...before, buyerName: "" })).toEqual(none);
    expect(billingNoteEditChanges(before, { ...before, buyerName: "ชื่ออื่น" })).toEqual(none);
    // From a customer typed by hand to one on record, and back.
    expect(billingNoteEditChanges({ ...before, companyId: "" }, before)).toEqual({ ...none, customer: true });
    expect(billingNoteEditChanges(before, { ...before, companyId: "" })).toEqual({ ...none, customer: true });
  });

  it("a customer typed by hand: by name, whatever its case and the spaces around it", () => {
    const byHand = { ...before, companyId: "", buyerName: "ร้าน บี" };
    expect(billingNoteEditChanges(byHand, { ...byHand, buyerName: "  ร้าน บี  " })).toEqual(none);
    expect(billingNoteEditChanges({ ...byHand, buyerName: "Shop B" }, { ...byHand, buyerName: " shop b" })).toEqual(none);
    expect(billingNoteEditChanges(byHand, { ...byHand, buyerName: "ร้าน ซี" })).toEqual({ ...none, customer: true });
  });
});

describe("billingEditBlockedByPayment / billingEditChanged", () => {
  const none: BillingNoteEditChanges = { customer: false, invoices: false, issueDate: false, creditDays: false, salesperson: false, note: false };

  it("once money came in, the customer, the invoices, the date and the credit are refused — the ผู้ขาย and the note are not", () => {
    expect(billingEditBlockedByPayment({ ...none, customer: true })).toBe(true);
    expect(billingEditBlockedByPayment({ ...none, invoices: true })).toBe(true);
    expect(billingEditBlockedByPayment({ ...none, issueDate: true })).toBe(true);
    expect(billingEditBlockedByPayment({ ...none, creditDays: true })).toBe(true);
    expect(billingEditBlockedByPayment({ ...none, salesperson: true, note: true })).toBe(false);
    expect(billingEditBlockedByPayment(none)).toBe(false);
  });

  it("changed: any one change at all", () => {
    expect(billingEditChanged(none)).toBe(false);
    for (const key of Object.keys(none) as (keyof BillingNoteEditChanges)[]) expect(billingEditChanged({ ...none, [key]: true })).toBe(true);
  });
});

describe("defaultBillingCreditDays — what the form starts with, from the invoices picked", () => {
  const days = (...creditDays: number[]) => defaultBillingCreditDays(creditDays.map((d) => ({ creditDays: d })));
  it("is the most common credit among them", () => {
    expect(days(30, 30, 15)).toBe(30);
    expect(days(15, 30, 15, 15, 30)).toBe(15);
    expect(days(45)).toBe(45);
  });
  it("a tie goes to the larger", () => {
    expect(days(15, 30)).toBe(30);
    expect(days(0, 7, 7, 0)).toBe(7);
  });
  it("none picked: 0", () => {
    expect(days()).toBe(0);
  });
  it("a credit of 0 counts like any other, and nonsense (null from an old row) is 0", () => {
    expect(days(0, 0, 30)).toBe(0);
    expect(defaultBillingCreditDays([{ creditDays: null as unknown as number }, { creditDays: NaN }, { creditDays: 30 }])).toBe(0);
  });
});

describe("billingCreditOf — the เครดิต and ครบกำหนด a paper prints", () => {
  it("a note made with credit days: that many days, and its due date", () => {
    expect(billingCreditOf({ issueDate: "2026-12-07", dueDate: "2027-01-06", creditDays: 30 })).toEqual({ days: 30, dueDate: "2027-01-06" });
  });
  it("credit 0: due the day it is issued", () => {
    expect(billingCreditOf({ issueDate: "2026-12-07", dueDate: "2026-12-07", creditDays: 0 })).toEqual({ days: 0, dueDate: "2026-12-07" });
  });
  it("an OLD note (credit 0, a date typed as นัดชำระ): the days between issue and that date; that date", () => {
    expect(billingCreditOf({ issueDate: "2026-11-19", dueDate: "2026-11-30", creditDays: 0 })).toEqual({ days: 11, dueDate: "2026-11-30" });
  });
  it("credit days but no stored date: worked out from the issue date", () => {
    expect(billingCreditOf({ issueDate: "2026-12-07", dueDate: null, creditDays: 30 })).toEqual({ days: 30, dueDate: "2027-01-06" });
  });
  it("neither: nothing to print", () => {
    expect(billingCreditOf({ issueDate: "2026-12-07", dueDate: null, creditDays: 0 })).toEqual({ days: null, dueDate: null });
  });
});

/**
 * A: goods 1,070.00 (it is the tax invoice) · B: services 535.00 (500.00 before
 * VAT) · C: services 214.00, half of it paid (with 7.00 of its VAT).
 */
const INVOICES: BilledInvoice[] = [
  { id: "A", totalSatang: 107000, vatSatang: 7000, paidSatang: 0, vatPaidSatang: 0, serviceBaseSatang: 0, receiptIsTaxInvoice: false },
  { id: "B", totalSatang: 53500, vatSatang: 3500, paidSatang: 0, vatPaidSatang: 0, serviceBaseSatang: 50000, receiptIsTaxInvoice: true },
  { id: "C", totalSatang: 21400, vatSatang: 1400, paidSatang: 10700, vatPaidSatang: 700, serviceBaseSatang: 20000, receiptIsTaxInvoice: true },
];

describe("spreadBillingPayment", () => {
  it("pays every invoice in full when it is all paid — the withholding on the services, the fee by amount, each its VAT", () => {
    const shares = spreadBillingPayment(INVOICES, { amountSatang: 171200, whtSatang: 1800, feeSatang: 30 });
    expect(shares.map((s) => [s.invoiceId, s.amountSatang, s.whtSatang, s.vatSatang, s.receiptIsTaxInvoice])).toEqual([
      ["A", 107000, 0, 7000, false],
      ["B", 53500, 1500, 3500, true],
      // The payment that settles C declares the VAT left of it.
      ["C", 10700, 300, 700, true],
    ]);
    expect(shares.reduce((s, x) => s + x.feeSatang, 0)).toBe(30);
    expect(shares.map((s) => s.feeSatang)).toEqual([19, 9, 2]);
  });

  it("pays the oldest first, and a part of the next — its share of the VAT", () => {
    const shares = spreadBillingPayment(INVOICES, { amountSatang: 120000, whtSatang: 0, feeSatang: 0 });
    // 13,000 of B's 53,500: 3,500 × 13,000 / 53,500 = 850.47 → 850
    expect(shares.map((s) => [s.invoiceId, s.amountSatang, s.vatSatang])).toEqual([["A", 107000, 7000], ["B", 13000, 850]]);
  });

  it("spreads what was withheld by amount when nothing is a service — what the customer withheld is what they withheld", () => {
    const goods = INVOICES.map((i) => ({ ...i, serviceBaseSatang: 0 }));
    const shares = spreadBillingPayment(goods, { amountSatang: 160500, whtSatang: 300, feeSatang: 0 });
    expect(shares.map((s) => s.whtSatang)).toEqual([200, 100]);
  });

  it("takes nothing from an invoice paid in full already", () => {
    const paid = [{ ...INVOICES[0], paidSatang: 107000 }, INVOICES[1]];
    expect(spreadBillingPayment(paid, { amountSatang: 1000, whtSatang: 0, feeSatang: 0 }).map((s) => s.invoiceId)).toEqual(["B"]);
  });
});

describe("suggestedBillingWhtSatang", () => {
  it("is the rate on each invoice's services, as far as the amount pays them", () => {
    expect(suggestedBillingWhtSatang(INVOICES, 171200, 3)).toBe(1800);
    // A takes 107,000 (goods); B 13,000 of 53,500 → 3% of its services' share = 364.48 → 364
    expect(suggestedBillingWhtSatang(INVOICES, 120000, 3)).toBe(364);
    expect(suggestedBillingWhtSatang(INVOICES, 171200, 0)).toBe(0);
  });
});

describe("billingStatusOf", () => {
  const inv = (totalSatang: number, paidSatang: number, billedSatang: number) => ({ totalSatang, paidSatang, billedSatang });
  it("is paid once every invoice is settled — on the note or not — and partly paid once anything came in since it was billed", () => {
    expect(billingStatusOf({ status: "issued" }, [inv(100, 100, 100), inv(50, 50, 50)])).toBe("paid");
    expect(billingStatusOf({ status: "issued" }, [inv(100, 40, 100), inv(50, 0, 50)])).toBe("partial");
    expect(billingStatusOf({ status: "issued" }, [inv(100, 0, 100)])).toBe("open");
    // Billed after half was paid: nothing has come in since.
    expect(billingStatusOf({ status: "issued" }, [inv(100, 50, 50)])).toBe("open");
    expect(billingStatusOf({ status: "void" }, [inv(100, 100, 100)])).toBe("cancelled");
  });
});

// ── A note of typed items (owner, 2026-12-08: "ใบวางบิลสร้างใหม่เองได้โดยที่ไม่ต้องมีใบแจ้งหนี้ค้างชำระ") ──
describe("typedBillingInputOf — what a note of typed items does not carry is forced off", () => {
  const typed: InvoiceInput = {
    issueDate: "2026-12-08", creditDays: 30, companyId: "co1", customerId: "c1", salespersonId: "sp1", buyerName: "บริษัท เอ จำกัด",
    buyerAddress: "1 ถนนงามวงศ์วาน", buyerTaxId: "0107537000114", buyerBranch: "00000", priceMode: "inclusive", discountSatang: 500,
    isTaxInvoice: true, customerPoNo: "PO-1", projectName: "โครงการ", note: "นัดรับเช็ค", salesOrderId: "so1", depositSatang: 10000,
    lines: [
      { lineType: "goods", productId: "p1", name: "เครื่องชั่ง", qty: 2, unit: "เครื่อง", unitPriceSatang: 100000, discountSatang: 1000, isMachine: true, serials: "SN-1, SN-2", warrantyMonths: 12, sourceLineId: "L1" },
      { lineType: "service", productId: "", name: "ติดตั้ง", qty: 1, unit: "งาน", unitPriceSatang: 50000, discountSatang: 0, isMachine: false, serials: "", warrantyMonths: null },
    ],
  };

  it("no tax invoice, no customer PO no., no project name, no customer PO link, no deposit", () => {
    const out = typedBillingInputOf(typed);
    expect([out.isTaxInvoice, out.customerPoNo, out.projectName, out.salesOrderId, out.depositSatang]).toEqual([false, "", "", "", 0]);
  });

  it("on every line: no machine, no serials, no warranty, no PO line to deliver", () => {
    const out = typedBillingInputOf(typed);
    for (const l of out.lines) expect([l.isMachine, l.serials, l.warrantyMonths, l.sourceLineId]).toEqual([false, "", null, ""]);
  });

  it("everything else is untouched — the customer, date, credit, ผู้ขาย, price mode, discounts, note, and each line's items and money", () => {
    const out = typedBillingInputOf(typed);
    expect(out).toMatchObject({
      issueDate: "2026-12-08", creditDays: 30, companyId: "co1", customerId: "c1", salespersonId: "sp1", buyerName: "บริษัท เอ จำกัด",
      buyerAddress: "1 ถนนงามวงศ์วาน", buyerTaxId: "0107537000114", buyerBranch: "00000", priceMode: "inclusive", discountSatang: 500, note: "นัดรับเช็ค",
    });
    expect(out.lines.map((l) => [l.lineType, l.productId, l.name, l.qty, l.unit, l.unitPriceSatang, l.discountSatang])).toEqual([
      ["goods", "p1", "เครื่องชั่ง", 2, "เครื่อง", 100000, 1000],
      ["service", "", "ติดตั้ง", 1, "งาน", 50000, 0],
    ]);
  });

  it("does not change what it was given", () => {
    typedBillingInputOf(typed);
    expect(typed.isTaxInvoice).toBe(true);
    expect(typed.lines[0].isMachine).toBe(true);
  });
});

describe("typedBillingNoteChanges — what an edit of a note of typed items changes", () => {
  const before: TypedBillingState = {
    companyId: "co1", customerId: "c1", buyerName: "บริษัท เอ จำกัด", buyerAddress: "1 ถนนงามวงศ์วาน", buyerTaxId: "0107537000114", buyerBranch: "00000",
    issueDate: "2026-12-08", creditDays: 30, salespersonId: "sp1", priceMode: "exclusive", discountSatang: 0, note: "นัดรับเช็ค",
    lines: [
      { lineType: "goods", productId: "p1", name: "เครื่องชั่ง", qty: 2, unit: "เครื่อง", unitPriceSatang: 100000, discountSatang: 0 },
      { lineType: "service", productId: "", name: "ติดตั้ง", qty: 1, unit: "งาน", unitPriceSatang: 50000, discountSatang: 0 },
    ],
  };
  const none: TypedBillingNoteChanges = { customer: false, issueDate: false, creditDays: false, salesperson: false, priceMode: false, discount: false, lines: false, note: false };
  const copy = (): TypedBillingState => ({ ...before, lines: before.lines.map((l) => ({ ...l })) });

  it("the same state changes nothing — qty compared as numbers (the database's '2.00' is 2)", () => {
    expect(typedBillingNoteChanges(before, copy())).toEqual(none);
    const stored = copy();
    stored.lines[0].qty = Number("2.00");
    expect(typedBillingNoteChanges(before, stored)).toEqual(none);
  });

  it("each of the six customer fields on its own is a change of the customer", () => {
    for (const field of ["companyId", "customerId", "buyerName", "buyerAddress", "buyerTaxId", "buyerBranch"] as const) {
      expect(typedBillingNoteChanges(before, { ...copy(), [field]: "อื่น" })).toEqual({ ...none, customer: true });
    }
  });

  it("the date, the credit, the ผู้ขาย, the price mode, the bill discount and the note — each on its own", () => {
    expect(typedBillingNoteChanges(before, { ...copy(), issueDate: "2026-12-09" })).toEqual({ ...none, issueDate: true });
    expect(typedBillingNoteChanges(before, { ...copy(), creditDays: 45 })).toEqual({ ...none, creditDays: true });
    expect(typedBillingNoteChanges(before, { ...copy(), salespersonId: "sp2" })).toEqual({ ...none, salesperson: true });
    expect(typedBillingNoteChanges(before, { ...copy(), salespersonId: "" })).toEqual({ ...none, salesperson: true });
    expect(typedBillingNoteChanges(before, { ...copy(), priceMode: "inclusive" })).toEqual({ ...none, priceMode: true });
    expect(typedBillingNoteChanges(before, { ...copy(), discountSatang: 100 })).toEqual({ ...none, discount: true });
    expect(typedBillingNoteChanges(before, { ...copy(), note: "" })).toEqual({ ...none, note: true });
  });

  it("the lines: a longer or shorter list, and any field of any line", () => {
    expect(typedBillingNoteChanges(before, { ...copy(), lines: [before.lines[0]] })).toEqual({ ...none, lines: true });
    expect(typedBillingNoteChanges(before, { ...copy(), lines: [...before.lines, { ...before.lines[0] }] })).toEqual({ ...none, lines: true });
    for (const patch of [
      { lineType: "goods" }, { productId: "p2" }, { name: "ติดตั้งใหม่" }, { qty: 3 }, { unit: "ชิ้น" }, { unitPriceSatang: 50100 }, { discountSatang: 1 },
    ]) {
      const after = copy();
      after.lines[1] = { ...after.lines[1], ...patch };
      expect(typedBillingNoteChanges(before, after)).toEqual({ ...none, lines: true });
    }
  });

  it("the ORDER of the lines counts — it is the order they print in", () => {
    expect(typedBillingNoteChanges(before, { ...copy(), lines: [before.lines[1], before.lines[0]] })).toEqual({ ...none, lines: true });
  });

  it("billingEditChanged says whether any one of them changed", () => {
    expect(billingEditChanged(none)).toBe(false);
    for (const key of Object.keys(none) as (keyof TypedBillingNoteChanges)[]) expect(billingEditChanged({ ...none, [key]: true })).toBe(true);
  });
});

describe("billingStatusOf — a note of typed items is a statement (แจ้งยอด)", () => {
  it("kind items → statement, whatever its invoices say (it has none)", () => {
    expect(billingStatusOf({ status: "issued", kind: "items" }, [])).toBe("statement");
  });

  it("cancelled still wins", () => {
    expect(billingStatusOf({ status: "void", kind: "items" }, [])).toBe("cancelled");
  });

  it("kind invoices, or no kind (every caller before), is derived from the invoices as ever", () => {
    expect(billingStatusOf({ status: "issued", kind: "invoices" }, [{ totalSatang: 100, paidSatang: 0, billedSatang: 100 }])).toBe("open");
    expect(billingStatusOf({ status: "issued" }, [{ totalSatang: 100, paidSatang: 100, billedSatang: 100 }])).toBe("paid");
    expect(billingStatusOf({ status: "issued" }, [])).toBe("open");
  });

  it("แจ้งยอด has its label and its violet badge", () => {
    expect(BILLING_STATUS_LABELS.statement).toBe("แจ้งยอด");
    expect(BILLING_STATUS_STYLES.statement).toBe("bg-violet-50 text-violet-700");
  });
});
