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
  WHT_LINE_RATES,
  billingCreditOf,
  billingEditBlockedByPayment,
  billingEditChanged,
  billingNoteEditChanges,
  billingNoteProblems,
  billingNoteTextProblem,
  billingStatusOf,
  cleanBillingNoteInput,
  cleanBillingNoteText,
  cleanTypedBillingInput,
  defaultBillingCreditDays,
  defaultBillingSalespersonId,
  firstBillingProblem,
  lineWhtSatang,
  spreadBillingPayment,
  suggestedBillingWhtSatang,
  typedBillingInputOf,
  typedBillingLockedChange,
  typedBillingNoteChanges,
  typedBillingProblems,
  type BilledInvoice,
  type BillingNoteEditChanges,
  type BillingNoteEditState,
  type TypedBillingNoteChanges,
  type TypedBillingState,
} from "@/app/lib/accounting/billingRules";
import { BUYER_TAX_ID_NEEDED, cleanInvoiceInput, type InvoiceInput } from "@/app/lib/accounting/invoiceRules";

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
    buyerAddress: "1 ถนนงามวงศ์วาน", buyerTaxId: "0107537000114", buyerNoTaxId: false, buyerBranch: "00000", priceMode: "inclusive", discountSatang: 500,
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

  it("the customer's tax id and the 'no tax id' tick (v67) are carried as they are — a note of typed items has them too", () => {
    expect(typedBillingInputOf({ ...typed, buyerTaxId: "", buyerNoTaxId: true })).toMatchObject({ buyerTaxId: "", buyerNoTaxId: true });
    expect(typedBillingInputOf(typed)).toMatchObject({ buyerTaxId: "0107537000114", buyerNoTaxId: false });
  });

  it("each line's description (v62) is kept — a note prints it under the name as an invoice does", () => {
    const withDescription = { ...typed, lines: [{ ...typed.lines[0], description: "0.001 ความละเอียด" }, typed.lines[1]] };
    expect(typedBillingInputOf(withDescription).lines.map((l) => l.description)).toEqual(["0.001 ความละเอียด", undefined]);
  });

  it("does not change what it was given", () => {
    typedBillingInputOf(typed);
    expect(typed.isTaxInvoice).toBe(true);
    expect(typed.lines[0].isMachine).toBe(true);
  });

  it("every line's withholding rate becomes a number — none given is 0 (ไม่หัก), one given is kept as it is, NaN stays for the rules to name", () => {
    const withRates = { ...typed, lines: [{ ...typed.lines[0], whtPercent: 3 }, { ...typed.lines[1], whtPercent: null }, { ...typed.lines[1], whtPercent: 1.5 }, { ...typed.lines[1], whtPercent: NaN }, typed.lines[1]] };
    expect(typedBillingInputOf(withRates).lines.map((l) => l.whtPercent)).toEqual([3, 0, 1.5, NaN, 0]);
    // The copy only — what it was given is not touched.
    expect(typed.lines[1]).not.toHaveProperty("whtPercent");
  });
});

// ── Withholding, chosen line by line (owner, 2026-12-08: "หักภาษี ณ ที่จ่าย — เลือก % ทีละรายการ") ──
describe("WHT_LINE_RATES — what the editor offers", () => {
  it("ไม่หัก, 1 %, 2 %, 3 %, 5 % — no VAT-exempt choice", () => {
    expect([...WHT_LINE_RATES]).toEqual([0, 1, 2, 3, 5]);
  });
});

describe("cleanTypedBillingInput — a note of typed items as the route reads the body", () => {
  const body = (lines: unknown[]) => ({
    kind: "items", issueDate: "2026-12-08", creditDays: "30", companyId: "co1", customerId: "c1", salespersonId: "sp1", buyerName: " บริษัท เอ จำกัด ", buyerAddress: "1 ถนนงามวงศ์วาน",
    buyerTaxId: "0107537000114", buyerBranch: "00000", priceMode: "exclusive", discountSatang: "0", isTaxInvoice: true, customerPoNo: "PO-1", projectName: "โครงการ", note: " นัดรับเช็ค ",
    salesOrderId: "so1", depositSatang: 5000, lines,
  });
  const line = (extra: Record<string, unknown> = {}) => ({ lineType: "goods", productId: "p1", name: "เครื่องชั่ง", qty: "2", unit: "เครื่อง", unitPriceSatang: "100000", discountSatang: 0, isMachine: true, serials: "SN-1", ...extra });

  it("each line's rate is read from its own raw line — a number, a numeric text, or none (missing, empty text, null → 0)", () => {
    const out = cleanTypedBillingInput(body([line({ whtPercent: 3 }), line({ whtPercent: "1.5" }), line(), line({ whtPercent: "" }), line({ whtPercent: null }), line({ whtPercent: "  5 " })]));
    expect(out.lines.map((l) => l.whtPercent)).toEqual([3, 1.5, 0, 0, 0, 5]);
  });

  it("text that is not a number, and anything that is not a number or text, stays NaN — so the rules name it, never a silent 0 or 1", () => {
    const out = cleanTypedBillingInput(body([line({ whtPercent: "abc" }), line({ whtPercent: true }), line({ whtPercent: {} }), line({ whtPercent: [3] }), line({ whtPercent: "3 %" })]));
    expect(out.lines.every((l) => Number.isNaN(l.whtPercent))).toBe(true);
  });

  it("an out-of-range rate is kept as sent (−1, 101) for the rules to refuse — it is not clamped", () => {
    expect(cleanTypedBillingInput(body([line({ whtPercent: -1 }), line({ whtPercent: 101 }), line({ whtPercent: Infinity })])).lines.map((l) => l.whtPercent)).toEqual([-1, 101, Infinity]);
  });

  it("everything else is typedBillingInputOf(cleanInvoiceInput(body)) — the invoice's cleaning, then what a note does not carry forced off", () => {
    const raw = body([line({ whtPercent: 3 }), line({ lineType: "service", whtPercent: 5 })]);
    const expected = typedBillingInputOf(cleanInvoiceInput(raw));
    const out = cleanTypedBillingInput(raw);
    expect(out).toEqual({ ...expected, lines: expected.lines.map((l, i) => ({ ...l, whtPercent: [3, 5][i] })) });
    expect([out.isTaxInvoice, out.customerPoNo, out.projectName, out.salesOrderId, out.depositSatang]).toEqual([false, "", "", "", 0]);
    expect(out.lines.map((l) => [l.isMachine, l.serials, l.warrantyMonths, l.sourceLineId])).toEqual([[false, "", null, ""], [false, "", null, ""]]);
  });

  it("each line's description (v62) is read like an invoice's — trimmed at its ends, line breaks kept, cut at 1000, '' when none — and goes on to the note", () => {
    const out = cleanTypedBillingInput(body([line({ description: "  0.001 ความละเอียด\nรุ่นพิเศษ " }), line(), line({ description: "ก".repeat(1200) })]));
    expect(out.lines.map((l) => l.description)).toEqual(["0.001 ความละเอียด\nรุ่นพิเศษ", "", "ก".repeat(1000)]);
  });

  it("the 'no tax id' tick (v67) is read as the invoice's is — a tax id wins over it", () => {
    expect(cleanTypedBillingInput({ ...body([line()]), buyerTaxId: "", buyerNoTaxId: true })).toMatchObject({ buyerTaxId: "", buyerNoTaxId: true });
    expect(cleanTypedBillingInput({ ...body([line()]), buyerTaxId: "0107537000114", buyerNoTaxId: true }).buyerNoTaxId).toBe(false);
  });

  it("an invoice's own cleaning is unchanged: its lines get NO whtPercent", () => {
    for (const l of cleanInvoiceInput(body([line({ whtPercent: 3 })])).lines) expect(l).not.toHaveProperty("whtPercent");
  });

  it("a body that is not an object, or has no lines, gives no lines (the rules then say so)", () => {
    expect(cleanTypedBillingInput(null).lines).toEqual([]);
    expect(cleanTypedBillingInput({ lines: "x" }).lines).toEqual([]);
    expect(cleanTypedBillingInput(undefined).lines).toEqual([]);
  });

  it("a hole or junk in the lines list is a line with no rate (0), as the invoice's cleaning makes it a blank line", () => {
    const out = cleanTypedBillingInput(body([null, "x", line({ whtPercent: 3 })]));
    expect(out.lines.map((l) => l.whtPercent)).toEqual([0, 0, 3]);
  });
});

describe("typedBillingProblems — the invoice's own rules, and each line's withholding rate", () => {
  const VALID: InvoiceInput = {
    issueDate: "2026-12-08", creditDays: 30, companyId: "co1", customerId: "", salespersonId: "", buyerName: "บริษัท เอ จำกัด",
    buyerAddress: "", buyerTaxId: "0107537000114", buyerNoTaxId: false, buyerBranch: "", priceMode: "exclusive", discountSatang: 0, isTaxInvoice: false, customerPoNo: "", projectName: "", note: "",
    lines: [{ lineType: "service", productId: "", name: "ติดตั้ง", qty: 1, unit: "งาน", unitPriceSatang: 50000, discountSatang: 0, isMachine: false, serials: "", warrantyMonths: null, whtPercent: 3 }],
  };
  const withRate = (whtPercent: number | null | undefined, extra: Record<string, unknown> = {}): InvoiceInput => ({ ...VALID, lines: [{ ...VALID.lines[0], whtPercent, ...extra }] });
  const WRONG = "หัก ณ ที่จ่ายไม่ถูกต้อง";

  it("a note that is fine has no problem", () => {
    expect(typedBillingProblems(VALID, 7)).toEqual({ fields: {}, lines: {}, first: null });
  });

  it("0, 1, 1.5, 2, 3, 5, 7.25 and 100 are accepted — any rate from 0 to 100 with at most 2 decimals (a customer's own usual rate may be offered)", () => {
    for (const rate of [0, 1, 1.5, 2, 3, 5, 7.25, 100]) expect(typedBillingProblems(withRate(rate), 7).first).toBeNull();
  });

  it("no rate at all (absent or null) is none withheld — not a problem", () => {
    expect(typedBillingProblems(withRate(undefined), 7).first).toBeNull();
    expect(typedBillingProblems(withRate(null), 7).first).toBeNull();
  });

  it("−1, 101, 1.234, NaN and Infinity are refused with the Thai text, under the line's whtPercent", () => {
    for (const rate of [-1, 101, 1.234, 0.001, NaN, Infinity]) {
      const p = typedBillingProblems(withRate(rate), 7);
      expect(p.lines[0]).toEqual({ whtPercent: WRONG });
      expect(p.first).toBe(WRONG);
      expect(p.fields).toEqual({});
    }
  });

  it("names the line that is wrong — the others have none", () => {
    const input = { ...VALID, lines: [{ ...VALID.lines[0] }, { ...VALID.lines[0], whtPercent: 150 }, { ...VALID.lines[0] }] };
    expect(Object.keys(typedBillingProblems(input, 7).lines)).toEqual(["1"]);
  });

  it("the invoice's own problems still come, in its own words — a header problem is the first, then the lines in order", () => {
    expect(typedBillingProblems({ ...withRate(3), buyerName: "" }, 7).first).toBe("กรุณาเลือกหรือกรอกชื่อลูกค้า");
    const both = typedBillingProblems(withRate(150, { name: "" }), 7);
    expect(both.lines[0]).toEqual({ name: "กรุณากรอกชื่อรายการ", whtPercent: WRONG });
    expect(both.first).toBe("กรุณากรอกชื่อรายการ");
    expect(typedBillingProblems({ ...withRate(150), buyerName: "" }, 7).first).toBe("กรุณาเลือกหรือกรอกชื่อลูกค้า");
  });

  // The owner (2026-12-15): a note of typed items is issued the moment it is made, so it cannot be made without the
  // customer's tax id — or the tick that says they have none. Said under the tax id field (the editor shows it there).
  describe("the customer's tax id — or the tick that says they have none (v67)", () => {
    it("neither: refused, under the buyerTaxId field, in the owner's words — and it is the first problem when nothing else is wrong", () => {
      const p = typedBillingProblems({ ...VALID, buyerTaxId: "", buyerNoTaxId: false }, 7);
      expect(p.fields).toEqual({ buyerTaxId: BUYER_TAX_ID_NEEDED });
      expect(p.first).toBe(BUYER_TAX_ID_NEEDED);
      expect(p.lines).toEqual({});
    });

    it("spaces alone are no tax id", () => {
      expect(typedBillingProblems({ ...VALID, buyerTaxId: "  ", buyerNoTaxId: false }, 7).first).toBe(BUYER_TAX_ID_NEEDED);
    });

    it("a tax id passes; the tick passes; both pass", () => {
      expect(typedBillingProblems({ ...VALID, buyerTaxId: "0107537000114", buyerNoTaxId: false }, 7).first).toBeNull();
      expect(typedBillingProblems({ ...VALID, buyerTaxId: "", buyerNoTaxId: true }, 7).first).toBeNull();
      expect(typedBillingProblems({ ...VALID, buyerTaxId: "0107537000114", buyerNoTaxId: true }, 7).first).toBeNull();
    });

    it("the other header problems come first; then this one; and a line's problem (said under the line) comes after it", () => {
      const noName = typedBillingProblems({ ...VALID, buyerName: "", buyerTaxId: "", buyerNoTaxId: false }, 7);
      expect(noName.first).toBe("กรุณาเลือกหรือกรอกชื่อลูกค้า");
      expect(noName.fields.buyerTaxId).toBe(BUYER_TAX_ID_NEEDED);
      const badRate = typedBillingProblems({ ...withRate(150), buyerTaxId: "", buyerNoTaxId: false }, 7);
      expect(badRate.fields.buyerTaxId).toBe(BUYER_TAX_ID_NEEDED);
      expect(badRate.lines[0]).toEqual({ whtPercent: WRONG });
      expect(badRate.first).toBe(BUYER_TAX_ID_NEEDED);
    });

    // The customer part of a note an invoice was made from is locked — the rule must not stand in the way of its ผู้ขาย / หมายเหตุ edit.
    describe("requireTaxId: false — a note whose customer part can no longer change", () => {
      const NEITHER = { ...VALID, buyerTaxId: "", buyerNoTaxId: false };

      it("asks for it by default — and with requireTaxId: true", () => {
        expect(typedBillingProblems(NEITHER, 7).first).toBe(BUYER_TAX_ID_NEEDED);
        expect(typedBillingProblems(NEITHER, 7, {}).first).toBe(BUYER_TAX_ID_NEEDED);
        expect(typedBillingProblems(NEITHER, 7, { requireTaxId: true }).first).toBe(BUYER_TAX_ID_NEEDED);
      });

      it("false: no tax-id problem at all — neither the field's nor the first", () => {
        const p = typedBillingProblems(NEITHER, 7, { requireTaxId: false });
        expect(p.fields).toEqual({});
        expect(p.lines).toEqual({});
        expect(p.first).toBeNull();
        expect(typedBillingProblems({ ...NEITHER, buyerTaxId: "  " }, 7, { requireTaxId: false }).first).toBeNull();
      });

      it("false: everything else is asked for as before — the name, an item, a withholding rate", () => {
        expect(typedBillingProblems({ ...NEITHER, buyerName: "" }, 7, { requireTaxId: false }).first).toBe("กรุณาเลือกหรือกรอกชื่อลูกค้า");
        const badRate = typedBillingProblems({ ...withRate(150), buyerTaxId: "", buyerNoTaxId: false }, 7, { requireTaxId: false });
        expect(badRate.fields.buyerTaxId).toBeUndefined();
        expect(badRate.lines[0]).toEqual({ whtPercent: WRONG });
        expect(badRate.first).toBe(WRONG);
      });
    });
  });
});

describe("lineWhtSatang — the withholding of a note whose lines each have their own rate", () => {
  /** A line as the money sees it: its amount (qty × price less its discount) in satang, and its rate. */
  const ln = (amountSatang: number, whtPercent: number) => ({ amountSatang, whtPercent });

  it("mixed rates: each rate's share of the VAT base, times the rate — goods or service alike", () => {
    // 1,000.00 @3 + 500.00 @0 + 200.00 @5 + 300.00 @3 = 2,000.00 (+ VAT 140.00 = 2,140.00): 3 % of 1,300.00 = 39.00, 5 % of 200.00 = 10.00
    expect(lineWhtSatang([ln(100000, 3), ln(50000, 0), ln(20000, 5), ln(30000, 3)], 200000, 214000, 214000)).toBe(4900);
  });

  it("with billed = net = the total it is round(base × rate / 100) per rate", () => {
    // 3 % of 1,000.00 and 1 % of 1,000.00 and 2 % of 1,000.00 — on a base of 3,000.00
    expect(lineWhtSatang([ln(100000, 3), ln(100000, 1), ln(100000, 2)], 300000, 321000, 321000)).toBe(3000 + 1000 + 2000);
  });

  it("a bill discount shrinks the base — each line's share of it, not its full amount", () => {
    // 1,000.00 @3 and 1,000.00 @5, bill discount 200.00 → base 1,800.00 → shares 900.00 each: 27.00 + 45.00
    expect(lineWhtSatang([ln(100000, 3), ln(100000, 5)], 180000, 192600, 192600)).toBe(2700 + 4500);
  });

  it("prices that include VAT: the base is the VAT-free base, not the amount typed", () => {
    // 1,070.00 incl. 7 % → base 1,000.00 → 3 % = 30.00 (not 32.10)
    expect(lineWhtSatang([ln(107000, 3)], 100000, 107000, 107000)).toBe(3000);
  });

  it("rounds half up once per RATE (the lines of one rate add up first)", () => {
    // 1.50 @3 and 1.50 @3, no VAT: 3 % of 3.00 = 0.09 — not 0.05 + 0.05 (each line rounded) = 0.10
    expect(lineWhtSatang([ln(150, 3), ln(150, 3)], 300, 300, 300)).toBe(9);
    // two different rates: 3 % of 1.50 = 0.045 → 0.05, 5 % of 1.50 = 0.075 → 0.08 (each half up) → 0.13
    expect(lineWhtSatang([ln(150, 3), ln(150, 5)], 300, 300, 300)).toBe(5 + 8);
    // 1 % of 0.50 = 0.005 → 0.01 (half up)
    expect(lineWhtSatang([ln(50, 1)], 50, 50, 50)).toBe(1);
  });

  it("all ไม่หัก (0 %), or no lines: nothing", () => {
    expect(lineWhtSatang([ln(100000, 0), ln(50000, 0)], 150000, 160500, 160500)).toBe(0);
    expect(lineWhtSatang([], 0, 0, 0)).toBe(0);
  });

  it("a rate that is not a positive number (typed junk, NaN, negative) withholds nothing — the line counts as ไม่หัก", () => {
    expect(lineWhtSatang([ln(100000, NaN), ln(100000, -5), ln(100000, 3)], 300000, 321000, 321000)).toBe(3000);
  });

  it("a base of nothing, or less, withholds nothing", () => {
    expect(lineWhtSatang([ln(100000, 3)], 0, 107000, 107000)).toBe(0);
    expect(lineWhtSatang([ln(100000, 3)], -5000, 107000, 107000)).toBe(0);
  });

  it("billed below the net scales it — the paid share of what is owed", () => {
    // base 1,000.00 @3 = 30.00 in full; half of it billed (535.00 of 1,070.00) → 15.00
    expect(lineWhtSatang([ln(100000, 3)], 100000, 53500, 107000)).toBe(1500);
  });

  it("the shares of the base add up to it (a base that does not divide evenly loses nothing)", () => {
    // A base of 1,000.01 over three equal lines, all @5: the shares are 333.34 + 333.34 + 333.33 (largest remainder),
    // which add up to the base, so the whole is 5 % of 1,000.01 = 50.0005 → 50.00
    expect(lineWhtSatang([ln(33334, 5), ln(33334, 5), ln(33334, 5)], 100001, 107001, 107001)).toBe(5000);
  });
});

describe("a rate change alone is a change of the note's lines", () => {
  const base = {
    companyId: "co1", customerId: "c1", buyerName: "บริษัท เอ จำกัด", buyerAddress: "1", buyerTaxId: "0107537000114", buyerNoTaxId: false, buyerBranch: "00000",
    issueDate: "2026-12-08", creditDays: 30, salespersonId: "sp1", priceMode: "exclusive" as const, discountSatang: 0, note: "",
    lines: [{ lineType: "goods", productId: "", name: "ก", description: "", qty: 1, unit: "ชิ้น", unitPriceSatang: 100, discountSatang: 0, whtPercent: 0 }],
  };
  const none = { customer: false, issueDate: false, creditDays: false, salesperson: false, priceMode: false, discount: false, lines: false, note: false };

  it("0 → 3 is 'lines' and nothing else", () => {
    expect(typedBillingNoteChanges(base, { ...base, lines: [{ ...base.lines[0], whtPercent: 3 }] })).toEqual({ ...none, lines: true });
  });

  it("compared as numbers — the database's '3.00' (read as 3) is the 3 the form sends, and 1.5 is 1.5", () => {
    const stored = { ...base, lines: [{ ...base.lines[0], whtPercent: Number("3.00") }] };
    expect(typedBillingNoteChanges(stored, { ...base, lines: [{ ...base.lines[0], whtPercent: 3 }] })).toEqual(none);
    expect(typedBillingNoteChanges({ ...base, lines: [{ ...base.lines[0], whtPercent: 1.5 }] }, { ...base, lines: [{ ...base.lines[0], whtPercent: 1.5 }] })).toEqual(none);
    expect(typedBillingNoteChanges({ ...base, lines: [{ ...base.lines[0], whtPercent: 1.5 }] }, { ...base, lines: [{ ...base.lines[0], whtPercent: 1.51 }] })).toEqual({ ...none, lines: true });
  });
});

describe("typedBillingNoteChanges — what an edit of a note of typed items changes", () => {
  const before: TypedBillingState = {
    companyId: "co1", customerId: "c1", buyerName: "บริษัท เอ จำกัด", buyerAddress: "1 ถนนงามวงศ์วาน", buyerTaxId: "0107537000114", buyerNoTaxId: false, buyerBranch: "00000",
    issueDate: "2026-12-08", creditDays: 30, salespersonId: "sp1", priceMode: "exclusive", discountSatang: 0, note: "นัดรับเช็ค",
    lines: [
      { lineType: "goods", productId: "p1", name: "เครื่องชั่ง", description: "", qty: 2, unit: "เครื่อง", unitPriceSatang: 100000, discountSatang: 0, whtPercent: 0 },
      { lineType: "service", productId: "", name: "ติดตั้ง", description: "", qty: 1, unit: "งาน", unitPriceSatang: 50000, discountSatang: 0, whtPercent: 3 },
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

  it("the 'no tax id' tick (v67) on its own is a change of the customer — ticked, and taken off again", () => {
    expect(typedBillingNoteChanges(before, { ...copy(), buyerNoTaxId: true })).toEqual({ ...none, customer: true });
    expect(typedBillingNoteChanges({ ...copy(), buyerTaxId: "", buyerNoTaxId: true }, { ...copy(), buyerTaxId: "", buyerNoTaxId: false })).toEqual({ ...none, customer: true });
    expect(typedBillingNoteChanges({ ...copy(), buyerTaxId: "", buyerNoTaxId: true }, { ...copy(), buyerTaxId: "", buyerNoTaxId: true })).toEqual(none);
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
      { lineType: "goods" }, { productId: "p2" }, { name: "ติดตั้งใหม่" }, { description: "รายละเอียดใหม่" }, { qty: 3 }, { unit: "ชิ้น" }, { unitPriceSatang: 50100 }, { discountSatang: 1 }, { whtPercent: 5 },
    ]) {
      const after = copy();
      after.lines[1] = { ...after.lines[1], ...patch };
      expect(typedBillingNoteChanges(before, after)).toEqual({ ...none, lines: true });
    }
  });

  it("the ORDER of the lines counts — it is the order they print in", () => {
    expect(typedBillingNoteChanges(before, { ...copy(), lines: [before.lines[1], before.lines[0]] })).toEqual({ ...none, lines: true });
  });

  it("a description (v62) changed ALONE is a change of the lines and of nothing else — added, removed, or only a line break moved", () => {
    const stored = { ...copy(), lines: [{ ...before.lines[0], description: "บรรทัดแรก\nบรรทัดสอง" }, before.lines[1]] };
    expect(typedBillingNoteChanges(before, stored)).toEqual({ ...none, lines: true });
    expect(typedBillingNoteChanges(stored, before)).toEqual({ ...none, lines: true });
    expect(typedBillingNoteChanges(stored, { ...stored, lines: [{ ...stored.lines[0], description: "บรรทัดแรก บรรทัดสอง" }, stored.lines[1]] })).toEqual({ ...none, lines: true });
    // The same text again is nothing.
    expect(typedBillingNoteChanges(stored, { ...stored, lines: stored.lines.map((l) => ({ ...l })) })).toEqual(none);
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

// ── A note of typed items that has an invoice made from it (owner, 2026-12-08) ──
describe("billingStatusOf — a note of typed items WITH its invoice follows the invoice's money", () => {
  const inv = (totalSatang: number, paidSatang: number) => ({ totalSatang, paidSatang, billedSatang: totalSatang });

  it("no invoice (or only a draft, which the caller leaves out): still แจ้งยอด", () => {
    expect(billingStatusOf({ status: "issued", kind: "items" }, [])).toBe("statement");
  });

  it("its issued invoice unpaid → open (รอชำระ)", () => {
    expect(billingStatusOf({ status: "issued", kind: "items" }, [inv(267500, 0)])).toBe("open");
  });

  it("part of it paid → partial (ชำระบางส่วน)", () => {
    expect(billingStatusOf({ status: "issued", kind: "items" }, [inv(267500, 100000)])).toBe("partial");
  });

  it("all of it paid → paid (ชำระครบ)", () => {
    expect(billingStatusOf({ status: "issued", kind: "items" }, [inv(267500, 267500)])).toBe("paid");
  });

  it("a cancelled note is ยกเลิก first, whatever its invoice says", () => {
    expect(billingStatusOf({ status: "void", kind: "items" }, [inv(267500, 267500)])).toBe("cancelled");
    expect(billingStatusOf({ status: "void", kind: "items" }, [])).toBe("cancelled");
  });
});

describe("typedBillingLockedChange — once an invoice is made from the note only the ผู้ขาย and the หมายเหตุ may change", () => {
  const none: TypedBillingNoteChanges = { customer: false, issueDate: false, creditDays: false, salesperson: false, priceMode: false, discount: false, lines: false, note: false };

  it("nothing changed, or only the ผู้ขาย and/or the หมายเหตุ: not a locked change", () => {
    expect(typedBillingLockedChange(none)).toBe(false);
    expect(typedBillingLockedChange({ ...none, salesperson: true })).toBe(false);
    expect(typedBillingLockedChange({ ...none, note: true })).toBe(false);
    expect(typedBillingLockedChange({ ...none, salesperson: true, note: true })).toBe(false);
  });

  it("every other part on its own is a locked change — customer, date, credit, price mode, bill discount, items", () => {
    for (const key of ["customer", "issueDate", "creditDays", "priceMode", "discount", "lines"] as const) {
      expect(typedBillingLockedChange({ ...none, [key]: true })).toBe(true);
    }
  });

  it("a locked part changed together with the ผู้ขาย or the หมายเหตุ is still a locked change", () => {
    expect(typedBillingLockedChange({ ...none, lines: true, note: true })).toBe(true);
    expect(typedBillingLockedChange({ ...none, issueDate: true, salesperson: true })).toBe(true);
  });
});
