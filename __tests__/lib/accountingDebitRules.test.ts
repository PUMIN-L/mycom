/**
 * Debit-note rules (lib/accounting/debitRules.ts) — pure, the mirror of the credit note's (the owner, 2026-12-11):
 *  • the §86/9 reasons a debit note may be raised for;
 *  • a debit note's figures at the invoice's price mode and VAT rate, and the values the paper prints
 *    (original / correct / difference, before VAT) — the original being the invoice as it stands now, its
 *    credit notes taken off and its earlier debit notes added;
 *  • what is wrong with one: its date, its reason, its หมายเหตุ, its lines and its total — and NO upper limit,
 *    since a debit note ADDS value (the extra is collected on the same invoice);
 *  • the line under the paper's title, saying whether it is a tax document.
 */
import { describe, it, expect } from "vitest";
import {
  DEBIT_LIMITS,
  DEBIT_REASONS,
  cleanDebitNoteInput,
  debitAddsGoods,
  debitNoteKind,
  debitNoteProblems,
  debitTotals,
  debitValues,
  debitWithdrawProblem,
  type DebitInvoice,
  type DebitNoteInput,
} from "@/app/lib/accounting/debitRules";
import type { DocLineInput } from "@/app/lib/accounting/invoiceRules";

const line = (over: Partial<DocLineInput> = {}): DocLineInput => ({
  lineType: "goods",
  productId: "p1",
  name: "เครื่องวัดความดัน",
  qty: 1,
  unit: "เครื่อง",
  unitPriceSatang: 100000,
  discountSatang: 0,
  isMachine: false,
  serials: "",
  warrantyMonths: null,
  ...over,
});

/** 2 machines at 1,000.00 + VAT 7% = 2,140.00 — the tax invoice, nothing paid, credited or debited yet. */
const INVOICE: DebitInvoice = {
  issueDate: "2026-11-01",
  isTaxInvoice: true,
  priceMode: "exclusive",
  vatRate: 7,
  totalSatang: 214000,
  vatSatang: 14000,
  vatBaseSatang: 200000,
  creditedSatang: 0,
  creditedBaseSatang: 0,
  debitedSatang: 0,
  debitedBaseSatang: 0,
  paidSatang: 0,
};
const INPUT: DebitNoteInput = { invoiceId: "inv1", issueDate: "2026-11-19", reason: DEBIT_REASONS[0], remark: "", lines: [line()] };

describe("DEBIT_REASONS", () => {
  it("are the three cases §86/9 allows, in this order", () => {
    expect([...DEBIT_REASONS]).toEqual([
      "เพิ่มราคาสินค้า เนื่องจากสินค้าเกินกว่าจำนวนที่ตกลงซื้อขาย",
      "เพิ่มราคาค่าบริการ เนื่องจากให้บริการเกินกว่าข้อกำหนดที่ตกลงกัน",
      "คำนวณราคาสินค้า/บริการผิดพลาด ต่ำกว่าที่เป็นจริง",
    ]);
  });
});

describe("DEBIT_LIMITS", () => {
  it("is 500 for the reason, 1,000 for the หมายเหตุ and 300 for a voiding reason — as the credit note's", () => {
    expect(DEBIT_LIMITS).toEqual({ reason: 500, remark: 1000, voidReason: 300 });
  });
});

describe("cleanDebitNoteInput", () => {
  it("coerces what the browser sent, and a debit note registers no machine and delivers nothing of a PO", () => {
    const clean = cleanDebitNoteInput({
      invoiceId: " inv1 ",
      issueDate: "2026-11-19",
      reason: "  เพิ่มราคา  ",
      lines: [{ ...line(), isMachine: true, serials: "SN1", warrantyMonths: 12, sourceLineId: "pol1", qty: "2", unitPriceSatang: "100000" }],
    });
    expect(clean.invoiceId).toBe("inv1");
    expect(clean.reason).toBe("เพิ่มราคา");
    expect(clean.lines[0]).toMatchObject({ qty: 2, unitPriceSatang: 100000, isMachine: false, serials: "", warrantyMonths: null, sourceLineId: "" });
  });

  it("keeps one character too many of the reason and of the หมายเหตุ, so the check can say it is too long", () => {
    expect(cleanDebitNoteInput({ reason: "ก".repeat(900) }).reason).toHaveLength(DEBIT_LIMITS.reason + 1);
    expect(cleanDebitNoteInput({ reason: "ก".repeat(DEBIT_LIMITS.reason) }).reason).toHaveLength(DEBIT_LIMITS.reason);
    expect(cleanDebitNoteInput({ remark: "ก".repeat(2000) }).remark).toHaveLength(DEBIT_LIMITS.remark + 1);
    expect(cleanDebitNoteInput({ remark: "ก".repeat(DEBIT_LIMITS.remark) }).remark).toHaveLength(DEBIT_LIMITS.remark);
  });

  it("nothing sent is nothing", () => {
    expect(cleanDebitNoteInput(null)).toEqual({ invoiceId: "", issueDate: "", reason: "", remark: "", lines: [] });
    expect(cleanDebitNoteInput(undefined)).toEqual({ invoiceId: "", issueDate: "", reason: "", remark: "", lines: [] });
  });

  it("keeps the หมายเหตุ trimmed; a number is its text, and anything else is none", () => {
    expect(cleanDebitNoteInput({ remark: "  ส่งของเพิ่มอีก 2 ชิ้น  " }).remark).toBe("ส่งของเพิ่มอีก 2 ชิ้น");
    expect(cleanDebitNoteInput({ remark: 42 }).remark).toBe("42");
    expect(cleanDebitNoteInput({ remark: { x: 1 } }).remark).toBe("");
    expect(cleanDebitNoteInput({}).remark).toBe("");
  });

  it("cuts the invoice's id and the date at their own lengths", () => {
    const clean = cleanDebitNoteInput({ invoiceId: "x".repeat(60), issueDate: "2026-11-19-and-more" });
    expect(clean.invoiceId).toHaveLength(36);
    expect(clean.issueDate).toBe("2026-11-19");
  });

  it("keeps each line's description, trimmed, its own line break kept", () => {
    const clean = cleanDebitNoteInput({
      lines: [{ ...line(), description: "  เครื่อง Thickness\n0.001 ความละเอียด  " }, { ...line() }],
    });
    expect(clean.lines[0].description).toBe("เครื่อง Thickness\n0.001 ความละเอียด");
    expect(clean.lines[1].description).toBe("");
  });
});

describe("debitTotals", () => {
  it("works the figures out at the invoice's price mode and VAT rate — the VAT added on top of exclusive prices", () => {
    expect(debitTotals(INPUT, INVOICE)).toMatchObject({ vatBaseSatang: 100000, vatSatang: 7000, totalSatang: 107000 });
  });

  it("prices that include VAT: 1,070.00 holds 70.00 of it", () => {
    expect(debitTotals({ lines: [line({ unitPriceSatang: 107000 })] }, { priceMode: "inclusive", vatRate: 7 })).toMatchObject({ vatBaseSatang: 100000, vatSatang: 7000, totalSatang: 107000 });
  });

  it("an invoice without VAT adds none", () => {
    expect(debitTotals(INPUT, { priceMode: "exclusive", vatRate: 0 })).toMatchObject({ vatBaseSatang: 100000, vatSatang: 0, totalSatang: 100000 });
  });
});

describe("debitValues", () => {
  it("the original is the invoice's value before VAT; the correct value is that plus the difference", () => {
    expect(debitValues(INVOICE, 100000)).toEqual({ originalSatang: 200000, correctSatang: 300000, differenceSatang: 100000 });
  });

  it("the original is the invoice as it STANDS: earlier credit notes taken off, earlier debit notes added", () => {
    const standing = { vatBaseSatang: 200000, creditedBaseSatang: 50000, debitedBaseSatang: 30000 };
    expect(debitValues(standing, 20000)).toEqual({ originalSatang: 180000, correctSatang: 200000, differenceSatang: 20000 });
    expect(debitValues({ ...standing, creditedBaseSatang: 0 }, 20000)).toEqual({ originalSatang: 230000, correctSatang: 250000, differenceSatang: 20000 });
    expect(debitValues({ ...standing, debitedBaseSatang: 0 }, 20000)).toEqual({ originalSatang: 150000, correctSatang: 170000, differenceSatang: 20000 });
  });

  it("correct is always the original plus the difference — a debit note makes the value larger", () => {
    for (const d of [1, 100, 99999]) {
      const v = debitValues(INVOICE, d);
      expect(v.correctSatang).toBe(v.originalSatang + d);
      expect(v.correctSatang).toBeGreaterThan(v.originalSatang);
    }
  });
});

describe("debitNoteProblems", () => {
  it("passes a debit note", () => {
    expect(debitNoteProblems(INPUT, INVOICE)).toEqual({ fields: {}, lines: {}, first: null });
  });

  it("asks for a date, not before the invoice's — the invoice's own day is fine", () => {
    expect(debitNoteProblems({ ...INPUT, issueDate: "" }, INVOICE).first).toBe("กรุณาเลือกวันที่ใบเพิ่มหนี้");
    expect(debitNoteProblems({ ...INPUT, issueDate: "2026-02-31" }, INVOICE).fields.issueDate).toBe("กรุณาเลือกวันที่ใบเพิ่มหนี้");
    expect(debitNoteProblems({ ...INPUT, issueDate: "2026-10-31" }, INVOICE).fields.issueDate).toBe("วันที่ใบเพิ่มหนี้ต้องไม่ก่อนวันที่ใบแจ้งหนี้");
    expect(debitNoteProblems({ ...INPUT, issueDate: "2026-11-01" }, INVOICE).first).toBeNull();
  });

  it("asks why, within its length", () => {
    expect(debitNoteProblems({ ...INPUT, reason: "" }, INVOICE).first).toBe("กรุณาระบุเหตุที่เพิ่มหนี้");
    expect(debitNoteProblems({ ...INPUT, reason: "ก".repeat(DEBIT_LIMITS.reason + 1) }, INVOICE).fields.reason).toBe(`เหตุผลยาวเกิน ${DEBIT_LIMITS.reason} ตัวอักษร`);
    expect(debitNoteProblems({ ...INPUT, reason: "ก".repeat(DEBIT_LIMITS.reason) }, INVOICE).first).toBeNull();
  });

  it("every one of the three §86/9 reasons passes", () => {
    for (const reason of DEBIT_REASONS) expect(debitNoteProblems({ ...INPUT, reason }, INVOICE).first, reason).toBeNull();
  });

  it("a หมายเหตุ within its length — or none — is fine; one too long is named, and it blocks nothing else", () => {
    expect(debitNoteProblems({ ...INPUT, remark: "" }, INVOICE).fields.remark).toBeUndefined();
    expect(debitNoteProblems({ ...INPUT, remark: "ก".repeat(DEBIT_LIMITS.remark) }, INVOICE)).toEqual({ fields: {}, lines: {}, first: null });
    const tooLong = debitNoteProblems({ ...INPUT, remark: "ก".repeat(DEBIT_LIMITS.remark + 1) }, INVOICE);
    expect(tooLong.fields.remark).toBe(`หมายเหตุยาวเกิน ${DEBIT_LIMITS.remark} ตัวอักษร`);
    expect(tooLong.first).toBe(`หมายเหตุยาวเกิน ${DEBIT_LIMITS.remark} ตัวอักษร`);
    // The other checks still run beside it: a missing line and a missing reason are told as well.
    const all = debitNoteProblems({ ...INPUT, reason: "", lines: [], remark: "ก".repeat(DEBIT_LIMITS.remark + 1) }, INVOICE);
    expect(all.fields.remark).toBeDefined();
    expect(all.fields.reason).toBe("กรุณาระบุเหตุที่เพิ่มหนี้");
    expect(all.fields.lines).toBe("กรุณาเพิ่มรายการที่เพิ่มหนี้อย่างน้อย 1 รายการ");
  });

  it("asks for at least one line, each with a name, a quantity and a price — the message says 'ที่เพิ่มหนี้'", () => {
    expect(debitNoteProblems({ ...INPUT, lines: [] }, INVOICE).fields.lines).toBe("กรุณาเพิ่มรายการที่เพิ่มหนี้อย่างน้อย 1 รายการ");
    const bad = debitNoteProblems({ ...INPUT, lines: [line({ name: "", qty: 0 })] }, INVOICE);
    expect(bad.lines[0]).toMatchObject({ name: "กรุณากรอกชื่อรายการ", qty: "จำนวนต้องมากกว่า 0" });
    expect(bad.first).toBe("กรุณากรอกชื่อรายการ");
    expect(bad.fields.total).toBeUndefined();
  });

  it("refuses nothing to add", () => {
    const none = debitNoteProblems({ ...INPUT, lines: [line({ unitPriceSatang: 0 })] }, INVOICE);
    expect(none.fields.total).toBe("ยอดเพิ่มหนี้ต้องมากกว่า 0 บาท");
    expect(none.first).toBe("ยอดเพิ่มหนี้ต้องมากกว่า 0 บาท");
  });

  it("has NO upper limit: a debit note far bigger than the invoice is fine — it adds value, it takes none away", () => {
    const huge = { ...INPUT, lines: [line({ qty: 50, unitPriceSatang: 10_000_000 })] };
    expect(debitTotals(huge, INVOICE).totalSatang).toBeGreaterThan(INVOICE.totalSatang * 100);
    expect(debitNoteProblems(huge, INVOICE)).toEqual({ fields: {}, lines: {}, first: null });
  });

  it("is not held back by what the invoice has had paid, credited or debited — not even when it is not the tax invoice", () => {
    for (const invoice of [
      { ...INVOICE, paidSatang: 214000 },
      { ...INVOICE, isTaxInvoice: false, paidSatang: 214000 },
      { ...INVOICE, creditedSatang: 214000, creditedBaseSatang: 200000 },
      { ...INVOICE, debitedSatang: 107000, debitedBaseSatang: 100000 },
    ]) {
      expect(debitNoteProblems(INPUT, invoice).first).toBeNull();
    }
  });

  it("a line typed in (not one of the invoice's) is fine", () => {
    const typed = line({ lineType: "service", productId: "", name: "ค่าบริการเพิ่มเติมนอกข้อตกลง", unit: "งาน", unitPriceSatang: 300000 });
    expect(debitNoteProblems({ ...INPUT, reason: DEBIT_REASONS[1], lines: [typed] }, INVOICE)).toEqual({ fields: {}, lines: {}, first: null });
  });

  it("a line's description needs nothing of the checks (it is optional text)", () => {
    expect(debitNoteProblems({ ...INPUT, lines: [line({ description: "" })] }, INVOICE).first).toBeNull();
    expect(debitNoteProblems({ ...INPUT, lines: [line({ description: "0.001 ความละเอียด" })] }, INVOICE).first).toBeNull();
  });

  it("works with prices that include VAT", () => {
    const inclusive = { ...INVOICE, priceMode: "inclusive" as const };
    expect(debitNoteProblems({ ...INPUT, lines: [line({ unitPriceSatang: 107000 })] }, inclusive).first).toBeNull();
  });

  describe("`first` — the order the problems are told in: date, reason, หมายเหตุ, lines, the first line's own problem, total", () => {
    const longRemark = "ก".repeat(DEBIT_LIMITS.remark + 1);

    it("the date first", () => {
      expect(debitNoteProblems({ issueDate: "", invoiceId: "inv1", reason: "", remark: longRemark, lines: [] }, INVOICE).first).toBe("กรุณาเลือกวันที่ใบเพิ่มหนี้");
    });

    it("then the reason", () => {
      expect(debitNoteProblems({ ...INPUT, reason: "", remark: longRemark, lines: [] }, INVOICE).first).toBe("กรุณาระบุเหตุที่เพิ่มหนี้");
    });

    it("then the หมายเหตุ", () => {
      expect(debitNoteProblems({ ...INPUT, remark: longRemark, lines: [] }, INVOICE).first).toBe(`หมายเหตุยาวเกิน ${DEBIT_LIMITS.remark} ตัวอักษร`);
    });

    it("then the lines as a whole", () => {
      expect(debitNoteProblems({ ...INPUT, lines: [] }, INVOICE).first).toBe("กรุณาเพิ่มรายการที่เพิ่มหนี้อย่างน้อย 1 รายการ");
    });

    it("then the first line's own problem", () => {
      const two = debitNoteProblems({ ...INPUT, lines: [line({ name: "" }), line({ qty: 0 })] }, INVOICE);
      expect(two.first).toBe("กรุณากรอกชื่อรายการ");
      expect(Object.keys(two.lines)).toEqual(["0", "1"]);
    });

    it("the total last — and only when the lines themselves are fine", () => {
      expect(debitNoteProblems({ ...INPUT, lines: [line({ unitPriceSatang: 0 })] }, INVOICE).first).toBe("ยอดเพิ่มหนี้ต้องมากกว่า 0 บาท");
      // A line with a problem hides the total's check (it could not be worked out).
      const withBad = debitNoteProblems({ ...INPUT, lines: [line({ unitPriceSatang: 0 }), line({ name: "" })] }, INVOICE);
      expect(withBad.fields.total).toBeUndefined();
      expect(withBad.first).toBe("กรุณากรอกชื่อรายการ");
    });
  });
});

describe("debitNoteKind", () => {
  it("a tax invoice's debit note is a tax document, under §86/9", () => {
    expect(debitNoteKind(true)).toBe("เอกสารทางภาษี ตามมาตรา 86/9 แห่งประมวลรัษฎากร");
  });

  it("otherwise it is not a tax document — it only adds to what is to be paid", () => {
    expect(debitNoteKind(false)).toBe("ไม่ใช่เอกสารทางภาษี — เพิ่มยอดที่ต้องชำระ");
  });
});

// Step 3.2a — what the dashboard's sale counts as quantity: only goods beyond the quantity agreed add units.
describe("debitAddsGoods", () => {
  it("is true only for the first case — goods beyond the quantity agreed", () => {
    expect(debitAddsGoods(DEBIT_REASONS[0])).toBe(true);
    expect(debitAddsGoods(DEBIT_REASONS[1])).toBe(false);
    expect(debitAddsGoods(DEBIT_REASONS[2])).toBe(false);
  });

  it("a reason typed by hand adds value only — no units", () => {
    expect(debitAddsGoods("ลูกค้าขอเพิ่มสินค้า")).toBe(false);
    expect(debitAddsGoods("")).toBe(false);
  });
});

// Step 3.2a — a debit note the customer has already paid into cannot be taken away: its receipts declared its VAT.
describe("debitWithdrawProblem", () => {
  /** 2,140.00 invoice with one 1,070.00 debit note on it (the note being taken away). */
  const STANDING = { totalSatang: 214000, creditedSatang: 0, debitedSatang: 107000, paidSatang: 0 };
  const NOTE = 107000;
  const VOID_TEXT = "ลูกค้าชำระยอดของใบเพิ่มหนี้นี้แล้ว — ยกเลิกรายการรับชำระก่อนจึงจะยกเลิกใบเพิ่มหนี้ได้";
  const DELETE_TEXT = "ลูกค้าชำระยอดของใบเพิ่มหนี้นี้แล้ว — ยกเลิกรายการรับชำระก่อนจึงจะลบใบเพิ่มหนี้ได้";

  it("nothing paid at all: allowed, for a void and a delete", () => {
    expect(debitWithdrawProblem(STANDING, NOTE, "void")).toBeNull();
    expect(debitWithdrawProblem(STANDING, NOTE, "delete")).toBeNull();
  });

  it("paid only what the invoice comes to without the note: allowed — the edge itself", () => {
    expect(debitWithdrawProblem({ ...STANDING, paidSatang: 214000 }, NOTE, "void")).toBeNull();
    expect(debitWithdrawProblem({ ...STANDING, paidSatang: 214000 }, NOTE, "delete")).toBeNull();
  });

  it("one satang more than that: refused, in the words of the action", () => {
    expect(debitWithdrawProblem({ ...STANDING, paidSatang: 214001 }, NOTE, "void")).toBe(VOID_TEXT);
    expect(debitWithdrawProblem({ ...STANDING, paidSatang: 214001 }, NOTE, "delete")).toBe(DELETE_TEXT);
  });

  it("paid in full including the note: refused", () => {
    expect(debitWithdrawProblem({ ...STANDING, paidSatang: 321000 }, NOTE, "void")).toBe(VOID_TEXT);
  });

  it("what a credit note took off lowers the limit: 2,140.00 − 535.00 credited = 1,605.00", () => {
    const withCredit = { ...STANDING, creditedSatang: 53500 };
    expect(debitWithdrawProblem({ ...withCredit, paidSatang: 160500 }, NOTE, "void")).toBeNull();
    expect(debitWithdrawProblem({ ...withCredit, paidSatang: 160501 }, NOTE, "void")).toBe(VOID_TEXT);
  });

  it("another debit note on the invoice stays: only THIS note's total comes off the limit", () => {
    // 2,140.00 + 1,070.00 + 535.00 debited = 3,745.00 now; without the 535.00 note it is 3,210.00.
    const two = { ...STANDING, debitedSatang: 160500 };
    expect(debitWithdrawProblem({ ...two, paidSatang: 321000 }, 53500, "delete")).toBeNull();
    expect(debitWithdrawProblem({ ...two, paidSatang: 321001 }, 53500, "delete")).toBe(DELETE_TEXT);
  });

  it("an invoice that has been overpaid (a refund pending) is refused too — the money in is the money in", () => {
    expect(debitWithdrawProblem({ ...STANDING, paidSatang: 500000 }, NOTE, "void")).toBe(VOID_TEXT);
  });
});
