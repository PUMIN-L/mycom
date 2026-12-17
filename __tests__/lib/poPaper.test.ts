/**
 * `poPaperParts` (app/purchase-order/poPaper.ts) — the purchase order as its new paper prints it (the owner's FlowAccount purchase-order
 * sample, 2026-12-17): the ruled box, the second group of the supplier's contact under it, our block, the supplier's block, the figures,
 * หมายเหตุ and the TWO signature blocks (the supplier's, then ours with the approver's picture).
 *
 * หมายเหตุ carries the payment and delivery terms and then the PO's note (the owner decided on 2026-12-17 to print the terms; the first paper,
 * a few hours older, left them out).
 *
 * The purchase order's own arithmetic (`computeQuoteTotals`, with its `totalsVersion`) prints unchanged: every baht figure becomes satang
 * through `Math.round(round2(x) * 100)`, the same rounding the stored totals use. A saved PO is client JSON of any age, so every text field
 * may be missing or not text: nothing here may throw.
 */
import { describe, it, expect } from "vitest";
import { poPaperJump, poPaperParts } from "@/app/purchase-order/poPaper";
import type { PoItem, PoState } from "@/app/purchase-order/poTypes";
import { COMPANY } from "@/app/quotation/quoteCompany";
import { computeQuoteTotals, round2 } from "@/app/lib/quotationTotals";

const sat = (baht: number) => Math.round(round2(baht) * 100);

const ours = (n: string) => `https://res.cloudinary.com/demo/image/upload/v1700000000/samples/mycom/signatures/${n}.png`;
const PROFILE = { address: "93 ซอยงามวงศ์วาน 6 แยก 19 ถนนงามวงศ์วาน\nตำบลบางเขน อำเภอเมืองนนทบุรี จ.นนทบุรี 11000", phone: "0620129895" };

const item = (over: Partial<PoItem> = {}): PoItem => ({
  id: "i1",
  name: "เครื่องชั่ง",
  description: "",
  qty: 1,
  unit: "เครื่อง",
  unitPrice: 1000,
  ...over,
});

const po = (over: Partial<PoState> = {}): PoState => ({
  id: "po1",
  docNo: "PO071226-22",
  docDate: "2026-12-07",
  deliveryDate: "2026-12-20",
  issuedBy: "คุณวิชัย ยอดขาย",
  companyTaxId: "0-1255-69024-42-4",
  supplierCompany: "บริษัท ซัพพลาย จำกัด",
  supplierContact: "สมใจ ใจดี",
  supplierPhone: "0812345678",
  supplierAddress: "157,159 ซอยเอกชัย 85 แขวงท่าข้าม เขตบางขุนเทียน กรุงเทพมหานคร 10150",
  supplierTaxId: "0105551132071",
  items: [item()],
  discount: 0,
  discountType: "amount",
  vatEnabled: true,
  totalsVersion: 2,
  paymentTerms: "ชำระเงิน 100% ก่อนส่งมอบสินค้า",
  deliveryTerms: "30-45 วัน หลังยืนยันคำสั่งซื้อ",
  note: "",
  ...over,
});

/** A saved PO of an older shape or a damaged one: every key of `over` is whatever the test puts there. */
const old = (over: Record<string, unknown>): PoState => ({ ...po(), ...over }) as unknown as PoState;

/** Two nice lines: 2,000.00 and 2 × 500.00 less 50.00 — 2,950.00 together. */
const NICE_ITEMS = [
  item({ id: "a", name: "เครื่อง A", qty: 1, unitPrice: 2000 }),
  item({ id: "b", name: "เครื่อง B", qty: 2, unitPrice: 500, discount: 50 }),
];

describe("poPaperParts — the details box", () => {
  it("เลขที่, วันที่ (dd/mm/yyyy), กำหนดรับสินค้า (dd/mm/yyyy), ผู้สั่งซื้อ — in that order", () => {
    expect(poPaperParts(po(), PROFILE).details).toEqual([
      { label: "เลขที่", value: "PO071226-22" },
      { label: "วันที่", value: "07/12/2026" },
      { label: "กำหนดรับสินค้า", value: "20/12/2026" },
      { label: "ผู้สั่งซื้อ", value: "คุณวิชัย ยอดขาย" },
    ]);
  });

  it("a value there is not prints —, in every row", () => {
    const rows = poPaperParts(po({ docNo: "", docDate: "", deliveryDate: "", issuedBy: "" }), PROFILE).details;
    expect(rows.map((r) => r.value)).toEqual(["—", "—", "—", "—"]);
    expect(rows.map((r) => r.label)).toEqual(["เลขที่", "วันที่", "กำหนดรับสินค้า", "ผู้สั่งซื้อ"]);
  });

  it("the delivery row keeps OUR field's meaning (the day we want the goods) — never ครบกำหนด", () => {
    const labels = poPaperParts(po(), PROFILE).details.map((r) => r.label);
    expect(labels).toContain("กำหนดรับสินค้า");
    expect(labels).not.toContain("ครบกำหนด");
  });

  it("the number and the buyer's name are trimmed", () => {
    const rows = poPaperParts(po({ docNo: "  PO1  ", issuedBy: "  คุณวิชัย " }), PROFILE).details;
    expect(rows[0].value).toBe("PO1");
    expect(rows[3].value).toBe("คุณวิชัย");
  });
});

describe("poPaperParts — the second group under the box (the supplier's contact)", () => {
  it("ผู้ติดต่อ (with คุณ), เบอร์โทร (formatted) and อีเมล — in that order, each only when filled", () => {
    expect(poPaperParts(po({ supplierEmail: "somjai@supply.co.th" }), PROFILE).detailsAfter).toEqual([
      { label: "ผู้ติดต่อ", value: "คุณสมใจ ใจดี" },
      { label: "เบอร์โทร", value: "081-234-5678" },
      { label: "อีเมล", value: "somjai@supply.co.th" },
    ]);
  });

  it("คุณ is added ONCE: a name that already has it (or another title) is printed as it is", () => {
    expect(poPaperParts(po({ supplierContact: "คุณสมใจ" }), PROFILE).detailsAfter[0].value).toBe("คุณสมใจ");
    expect(poPaperParts(po({ supplierContact: "นายสมชาย" }), PROFILE).detailsAfter[0].value).toBe("นายสมชาย");
  });

  it("a row with nothing in it is not there", () => {
    const rows = poPaperParts(po({ supplierContact: "", supplierEmail: "  " }), PROFILE).detailsAfter;
    expect(rows).toEqual([{ label: "เบอร์โทร", value: "081-234-5678" }]);
    expect(poPaperParts(po({ supplierPhone: "" }), PROFILE).detailsAfter.map((r) => r.label)).toEqual(["ผู้ติดต่อ"]);
  });

  it("the phone is formatted like the quotation's: ten digits 3-3-4, nine 2-3-4, anything else as typed", () => {
    const phone = (supplierPhone: string) => poPaperParts(po({ supplierContact: "", supplierPhone }), PROFILE).detailsAfter[0].value;
    expect(phone("021234567")).toBe("02-123-4567");
    expect(phone("+66 81 234 5678")).toBe("+66 81 234 5678");
  });

  it("nothing filled = NO second group at all", () => {
    expect(poPaperParts(po({ supplierContact: "", supplierPhone: "", supplierEmail: undefined }), PROFILE).detailsAfter).toEqual([]);
    expect(poPaperParts(po({ supplierContact: " ", supplierPhone: " " }), PROFILE).detailsAfter).toEqual([]);
  });
});

describe("poPaperParts — our block", () => {
  it("is our company: the fixed name and tax id, head office (00000), the profile's phone formatted, no e-mail", () => {
    expect(poPaperParts(po(), PROFILE).seller).toEqual({
      name: COMPANY.name,
      address: PROFILE.address,
      taxId: COMPANY.taxId,
      branchCode: "00000",
      phone: "062-012-9895",
      email: "",
    });
  });

  it("the tax id is ALWAYS the fixed one — the PO's own companyTaxId is never read, even when it is a different number", () => {
    expect(poPaperParts(po({ companyTaxId: "999" }), PROFILE).seller.taxId).toBe("0125569024424");
    expect(poPaperParts(po({ companyTaxId: "" }), PROFILE).seller.taxId).toBe(COMPANY.taxId);
    expect(poPaperParts(old({ companyTaxId: 12345 }), PROFILE).seller.taxId).toBe(COMPANY.taxId);
  });

  it("the profile's address is tidied: runs of blanks (a no-break space too) → one space, each line trimmed, empty lines dropped", () => {
    const messy = "  93  ซอย\u00a0\u00a0งามวงศ์วาน 6\t แยก 19  \r\n\r\n\n  ตำบลบางเขน \u00a0 อำเภอเมืองนนทบุรี  \n \u00a0 \n";
    expect(poPaperParts(po(), { address: messy, phone: "" }).seller.address).toBe("93 ซอย งามวงศ์วาน 6 แยก 19\nตำบลบางเขน อำเภอเมืองนนทบุรี");
  });

  it("a blank profile address falls back to the company's own address (tidied the same way)", () => {
    const fallback = COMPANY.address
      .split(/\r\n|\r|\n/)
      .map((line) => line.replace(/[ \t\u00a0]+/g, " ").trim())
      .filter(Boolean)
      .join("\n");
    expect(poPaperParts(po(), { address: "", phone: "" }).seller.address).toBe(fallback);
    expect(poPaperParts(po(), { address: " \n \u00a0 ", phone: "" }).seller.address).toBe(fallback);
    expect(fallback).toContain("ตำบลบางเขน");
  });

  it("the phone is formatted; a blank one stays blank", () => {
    expect(poPaperParts(po(), { address: "", phone: "062-012-9895" }).seller.phone).toBe("062-012-9895");
    expect(poPaperParts(po(), { address: "", phone: "  " }).seller.phone).toBe("");
  });
});

describe("poPaperParts — the supplier's block", () => {
  it("is the supplier's company, address and tax id (digits as typed), no branch, and NOT the contact (it is in the second group)", () => {
    expect(poPaperParts(po(), PROFILE).buyer).toEqual({
      name: "บริษัท ซัพพลาย จำกัด",
      address: "157,159 ซอยเอกชัย 85 แขวงท่าข้าม เขตบางขุนเทียน กรุงเทพมหานคร 10150",
      taxId: "0105551132071",
      branch: "",
    });
    const buyer = poPaperParts(po(), PROFILE).buyer;
    expect(buyer.linesAfterName).toBeUndefined();
    expect(buyer.linesAtEnd).toBeUndefined();
  });

  it("no company typed prints —; the tax id is as typed (not reformatted), and blank when none", () => {
    expect(poPaperParts(po({ supplierCompany: "" }), PROFILE).buyer.name).toBe("—");
    expect(poPaperParts(po({ supplierTaxId: "0-1055-51132-07-1" }), PROFILE).buyer.taxId).toBe("0-1055-51132-07-1");
    expect(poPaperParts(po({ supplierTaxId: "", supplierAddress: "" }), PROFILE).buyer).toMatchObject({ taxId: "", address: "" });
  });
});

describe("poPaperParts — the items' rows", () => {
  const rowsOf = (p: PoState) => poPaperParts(p, PROFILE).figures.groups[0].rows;

  it("is ONE group (so the sheet puts no sub-heading above the items) with one row per item, numbered from 1", () => {
    const figures = poPaperParts(po({ items: NICE_ITEMS }), PROFILE).figures;
    expect(figures.groups).toHaveLength(1);
    expect(figures.groups[0].rows.map((r) => r.number)).toEqual([1, 2]);
    expect(figures.groups[0].rows.map((r) => r.name)).toEqual(["เครื่อง A", "เครื่อง B"]);
  });

  it("a row carries the qty, the unit, the unit price and the net value in satang, and the line's discount", () => {
    expect(rowsOf(po({ items: NICE_ITEMS }))[1]).toEqual({
      number: 2,
      name: "เครื่อง B",
      qty: 2,
      unit: "เครื่อง",
      unitPriceSatang: 50_000,
      discountSatang: 5_000,
      vatText: "7 %",
      whtText: "ไม่หัก",
      valueSatang: 95_000,
    });
  });

  it("a percent line discount is worked out by the PO's own arithmetic", () => {
    const row = rowsOf(po({ items: [item({ qty: 1, unitPrice: 1000, discount: 10, discountType: "percent" })] }))[0];
    expect(row.discountSatang).toBe(10_000);
    expect(row.valueSatang).toBe(90_000);
  });

  it("VAT on: vatText is '7 %'; VAT off: '-' — and the withholding column always says ไม่หัก", () => {
    expect(rowsOf(po({ vatEnabled: true }))[0]).toMatchObject({ vatText: "7 %", whtText: "ไม่หัก" });
    expect(rowsOf(po({ vatEnabled: false }))[0]).toMatchObject({ vatText: "-", whtText: "ไม่หัก" });
  });

  it("a line with no name prints '-'; a name is trimmed", () => {
    expect(rowsOf(po({ items: [item({ name: "  " })] }))[0].name).toBe("-");
    expect(rowsOf(po({ items: [item({ name: "  เครื่องชั่ง " })] }))[0].name).toBe("เครื่องชั่ง");
  });

  it("the description goes under the name as detailLines (its own line breaks kept); a blank one is none", () => {
    expect(rowsOf(po({ items: [item({ description: "รุ่น X\nพิกัด 30 กก." })] }))[0].detailLines).toEqual(["รุ่น X\nพิกัด 30 กก."]);
    expect(rowsOf(po({ items: [item({ description: "   " })] }))[0]).not.toHaveProperty("detailLines");
    expect(rowsOf(po({ items: [item({ description: "" })] }))[0]).not.toHaveProperty("detailLines");
  });

  it("the satang are the stored satang: an item at 1.005 is 1.01, where Math.round(1.005 * 100) would be 1.00", () => {
    const row = rowsOf(po({ items: [item({ qty: 1, unitPrice: 1.005 })], totalsVersion: undefined }))[0];
    expect(row.unitPriceSatang).toBe(101);
    expect(row.valueSatang).toBe(sat(1.005));
    expect(row.valueSatang).toBe(101);
  });

  it("an item has no picture on the paper", () => {
    expect(rowsOf(po())[0]).not.toHaveProperty("imageUrl");
  });
});

describe("poPaperParts — the totals", () => {
  const figuresOf = (p: PoState) => poPaperParts(p, PROFILE).figures;
  const rowsOf = (p: PoState) => figuresOf(p).rows.map((r) => [r.key, r.label, r.amountSatang]);

  it("is the accounting papers' rows: รวมเป็นเงิน, มูลค่าที่ไม่มี/ยกเว้นภาษี, มูลค่าที่คำนวณภาษี, ภาษีมูลค่าเพิ่ม, จำนวนเงินรวมทั้งสิ้น, หักภาษี ณ ที่จ่ายทั้งสิ้น, ยอดจ่าย", () => {
    // 2,950.00 → VAT 7 % = 206.50 → 3,156.50
    expect(rowsOf(po({ items: NICE_ITEMS }))).toEqual([
      ["subtotal", "รวมเป็นเงิน", 295_000],
      ["exempt", "มูลค่าที่ไม่มี/ยกเว้นภาษี", 0],
      ["taxable", "มูลค่าที่คำนวณภาษี", 295_000],
      ["vat", "ภาษีมูลค่าเพิ่ม", 20_650],
      ["grand", "จำนวนเงินรวมทั้งสิ้น", 315_650],
      ["wht", "หักภาษี ณ ที่จ่ายทั้งสิ้น", 0],
      ["payable", "ยอดจ่าย", 315_650],
    ]);
  });

  it("the amount in Thai words comes from grandTotalSatang; nothing is withheld, so ยอดจ่าย is the total", () => {
    const figures = figuresOf(po({ items: NICE_ITEMS }));
    expect(figures.grandTotalSatang).toBe(315_650);
    expect(figures.payableSatang).toBe(315_650);
    expect(figures.whtSatang).toBe(0);
    expect(figures.depositSatang).toBe(0);
    expect(figures.creditedSatang).toBe(0);
    expect(figures.debitedSatang).toBe(0);
    expect(figures.earlierSatang).toBe(0);
    expect(figures.allInclusive).toBe(false);
  });

  it("VAT OFF swaps the two rows: the base is exempt, nothing is taxable, the VAT is 0.00", () => {
    expect(rowsOf(po({ items: NICE_ITEMS, vatEnabled: false }))).toEqual([
      ["subtotal", "รวมเป็นเงิน", 295_000],
      ["exempt", "มูลค่าที่ไม่มี/ยกเว้นภาษี", 295_000],
      ["taxable", "มูลค่าที่คำนวณภาษี", 0],
      ["vat", "ภาษีมูลค่าเพิ่ม", 0],
      ["grand", "จำนวนเงินรวมทั้งสิ้น", 295_000],
      ["wht", "หักภาษี ณ ที่จ่ายทั้งสิ้น", 0],
      ["payable", "ยอดจ่าย", 295_000],
    ]);
    const figures = figuresOf(po({ items: NICE_ITEMS, vatEnabled: false }));
    expect([figures.exemptSatang, figures.taxableSatang, figures.vatSatang]).toEqual([295_000, 0, 0]);
  });

  it("a bill discount in baht is a หักส่วนลด row (after รวมเป็นเงิน) and comes off before the VAT", () => {
    const rows = rowsOf(po({ items: NICE_ITEMS, discount: 295, discountType: "amount" }));
    expect(rows.slice(0, 3)).toEqual([
      ["subtotal", "รวมเป็นเงิน", 295_000],
      ["discount", "หักส่วนลด", 29_500],
      ["exempt", "มูลค่าที่ไม่มี/ยกเว้นภาษี", 0],
    ]);
    // base 2,655.00; VAT 185.85; total 2,840.85
    expect(rows.find((r) => r[0] === "taxable")?.[2]).toBe(265_500);
    expect(rows.find((r) => r[0] === "vat")?.[2]).toBe(18_585);
    expect(rows.find((r) => r[0] === "grand")?.[2]).toBe(284_085);
  });

  it("a bill discount in percent says how many: หักส่วนลด 10%", () => {
    const rows = rowsOf(po({ items: NICE_ITEMS, discount: 10, discountType: "percent" }));
    expect(rows[1]).toEqual(["discount", "หักส่วนลด 10%", 29_500]);
  });

  it("a bill discount that takes nothing off has no row", () => {
    expect(rowsOf(po({ items: NICE_ITEMS, discount: 0 })).map((r) => r[0])).not.toContain("discount");
    expect(rowsOf(po({ items: [], discount: 50 })).map((r) => r[0])).not.toContain("discount");
  });

  it("agrees with the PO's own arithmetic to the satang, line discounts and the bill discount together", () => {
    const p = po({ items: NICE_ITEMS, discount: 12.5, discountType: "percent" });
    const t = computeQuoteTotals({ items: p.items, discount: p.discount, discountType: p.discountType, vatEnabled: p.vatEnabled, totalsVersion: p.totalsVersion });
    const f = figuresOf(p);
    expect(f.subtotalSatang).toBe(sat(t.afterLineDiscounts));
    expect(f.discountSatang).toBe(sat(t.discountValue));
    expect(f.taxableSatang).toBe(sat(t.afterDiscount));
    expect(f.vatSatang).toBe(sat(t.vat));
    expect(f.grandTotalSatang).toBe(sat(t.grandTotal));
  });

  it("a saved PO of the ORIGINAL arithmetic (no totalsVersion) keeps it: 1 × 100.37, 3 % off, VAT on is 104.17 there, 104.18 under version 2", () => {
    // The probe of quotationTotals.test.ts: the original arithmetic prints rows that miss by a satang (why version 2 exists).
    const base = { items: [item({ qty: 1, unitPrice: 100.37 })], discount: 3, discountType: "percent" as const, vatEnabled: true };
    expect(figuresOf(po({ ...base, totalsVersion: undefined })).grandTotalSatang).toBe(10_417);
    expect(figuresOf(po({ ...base, totalsVersion: 2 })).grandTotalSatang).toBe(10_418);
    expect(figuresOf(po({ ...base, totalsVersion: 2 })).vatSatang).toBe(682);
  });

  it("the group's id is the PO's own id (a stable key), or a fixed word when it has none", () => {
    expect(figuresOf(po({ id: "po-7" })).groups[0].invoiceId).toBe("po-7");
    expect(figuresOf(po({ id: "" })).groups[0].invoiceId).toBe("purchase-order");
  });
});

describe("poPaperParts — an old or damaged saved PO never throws", () => {
  it("no items key, or items that are not a list, means no items", () => {
    for (const items of [undefined, null, "x", 5, {}]) {
      const parts = poPaperParts(old({ items }), PROFILE);
      expect(parts.figures.groups[0].rows).toEqual([]);
      expect(parts.figures.grandTotalSatang).toBe(0);
    }
  });

  it("an entry of the list that is not an item is read as an empty one", () => {
    const rows = poPaperParts(old({ items: [null, 7, "x", { qty: "3", unitPrice: "10" }] }), PROFILE).figures.groups[0].rows;
    expect(rows).toHaveLength(4);
    expect(rows[0]).toMatchObject({ name: "-", qty: 0, unit: "", unitPriceSatang: 0, valueSatang: 0 });
    expect(rows[3]).toMatchObject({ qty: 3, unitPriceSatang: 1000, valueSatang: 3000 });
  });

  it("every text key missing or not a string reads as empty: the paper still has its parts", () => {
    const damaged = {
      docNo: 12,
      docDate: null,
      deliveryDate: {},
      issuedBy: ["x"],
      supplierCompany: 0,
      supplierContact: false,
      supplierPhone: 812345678,
      supplierEmail: 5,
      supplierAddress: [],
      supplierTaxId: 105,
      note: 9,
      paymentTerms: 5,
      deliveryTerms: ["x"],
      approverName: 3,
      approverSignatureUrl: 4,
      approvedDate: 20261217,
    };
    const parts = poPaperParts(old(damaged), PROFILE);
    expect(parts.details.map((r) => r.value)).toEqual(["—", "—", "—", "—"]);
    expect(parts.detailsAfter).toEqual([]);
    expect(parts.buyer).toEqual({ name: "—", address: "", taxId: "", branch: "" });
    expect(parts.note).toBe("");
    expect(parts.signatures[0].party).toBe("ในนาม —");
    expect(parts.signatures[1]).not.toHaveProperty("imageUrl");
    expect(parts.signatures[1]).not.toHaveProperty("dateText");
  });

  it("a PO that is nothing at all (an empty object) still gives every part", () => {
    const parts = poPaperParts({} as unknown as PoState, PROFILE);
    expect(parts.details).toHaveLength(4);
    expect(parts.figures.grandTotalSatang).toBe(0);
    expect(parts.signatures).toHaveLength(2);
  });
});

describe("poPaperParts — หมายเหตุ: the payment terms, the delivery terms, then the PO's note", () => {
  const PAY = "ชำระเงิน 100% ก่อนส่งมอบสินค้า";
  const DEL = "30-45 วัน หลังยืนยันคำสั่งซื้อ";
  const PAY_LINE = `เงื่อนไขการชำระเงิน: ${PAY}`;
  const DEL_LINE = `เงื่อนไขการส่งมอบ: ${DEL}`;
  const noteOf = (over: Partial<PoState>) => poPaperParts(po(over), PROFILE).note;

  it("all three filled: เงื่อนไขการชำระเงิน, เงื่อนไขการส่งมอบ, then the note — one line each, joined with a line break", () => {
    expect(noteOf({ paymentTerms: PAY, deliveryTerms: DEL, note: "ส่งของตอนเช้า" })).toBe(`${PAY_LINE}\n${DEL_LINE}\nส่งของตอนเช้า`);
  });

  it("every combination of filled and blank: only the filled ones are there, always in that order", () => {
    for (let mask = 0; mask < 8; mask++) {
      const over: Partial<PoState> = {
        paymentTerms: mask & 1 ? PAY : "",
        deliveryTerms: mask & 2 ? DEL : "",
        note: mask & 4 ? "ขอบคุณ" : "",
      };
      const lines = [...(mask & 1 ? [PAY_LINE] : []), ...(mask & 2 ? [DEL_LINE] : []), ...(mask & 4 ? ["ขอบคุณ"] : [])];
      expect(noteOf(over), `mask ${mask}`).toBe(lines.join("\n"));
    }
  });

  it("all three blank: the note is \"\" (so the sheet draws no หมายเหตุ block)", () => {
    expect(noteOf({ paymentTerms: "", deliveryTerms: "", note: "" })).toBe("");
  });

  it("only the payment terms, or only the delivery terms: that one line alone, no stray line break", () => {
    expect(noteOf({ paymentTerms: PAY, deliveryTerms: "", note: "" })).toBe(PAY_LINE);
    expect(noteOf({ paymentTerms: "", deliveryTerms: DEL, note: "" })).toBe(DEL_LINE);
  });

  it("whitespace-only values (spaces, tabs, line breaks, a no-break space) count as blank, each of the three", () => {
    const blank = "  \t\n\u00a0 ";
    expect(noteOf({ paymentTerms: blank, deliveryTerms: blank, note: blank })).toBe("");
    expect(noteOf({ paymentTerms: blank, deliveryTerms: DEL, note: "x" })).toBe(`${DEL_LINE}\nx`);
    expect(noteOf({ paymentTerms: PAY, deliveryTerms: blank, note: "x" })).toBe(`${PAY_LINE}\nx`);
    expect(noteOf({ paymentTerms: PAY, deliveryTerms: DEL, note: blank })).toBe(`${PAY_LINE}\n${DEL_LINE}`);
  });

  it("a term is trimmed round its edges, and its own words are kept as typed after the label", () => {
    expect(noteOf({ paymentTerms: "   เครดิต  30  วัน \t", deliveryTerms: "", note: "" })).toBe("เงื่อนไขการชำระเงิน: เครดิต  30  วัน");
    expect(noteOf({ paymentTerms: "", deliveryTerms: "  ส่ง 7 วัน ", note: "" })).toBe("เงื่อนไขการส่งมอบ: ส่ง 7 วัน");
  });

  it("the PO's own note keeps its line breaks, as typed", () => {
    expect(noteOf({ paymentTerms: "", deliveryTerms: "", note: "ส่งของตอนเช้า\nโทรก่อนส่ง" })).toBe("ส่งของตอนเช้า\nโทรก่อนส่ง");
    expect(noteOf({ paymentTerms: PAY, deliveryTerms: "", note: "ส่งของตอนเช้า\nโทรก่อนส่ง" })).toBe(`${PAY_LINE}\nส่งของตอนเช้า\nโทรก่อนส่ง`);
  });

  it("the note stays AFTER the terms, even when the note itself says something about payment", () => {
    const text = noteOf({ paymentTerms: PAY, deliveryTerms: DEL, note: "ชำระเงินสด" });
    expect(text.indexOf("ชำระเงินสด")).toBeGreaterThan(text.indexOf(DEL_LINE));
    expect(text.split("\n")).toEqual([PAY_LINE, DEL_LINE, "ชำระเงินสด"]);
  });

  it("an old PO missing the keys (or holding anything but text) has no terms: the note is the PO's note alone", () => {
    for (const bad of [undefined, null, 5, {}, ["x"], false]) {
      expect(poPaperParts(old({ paymentTerms: bad, deliveryTerms: bad, note: "ขอบคุณ" }), PROFILE).note, String(bad)).toBe("ขอบคุณ");
      expect(poPaperParts(old({ paymentTerms: bad, deliveryTerms: bad, note: bad }), PROFILE).note, String(bad)).toBe("");
    }
    const lacking = old({});
    delete (lacking as unknown as Record<string, unknown>).paymentTerms;
    delete (lacking as unknown as Record<string, unknown>).deliveryTerms;
    expect(poPaperParts(lacking, PROFILE).note).toBe("");
  });

  it("only one of the terms missing from an old PO: the other still prints", () => {
    const lacking = old({ note: "" });
    delete (lacking as unknown as Record<string, unknown>).paymentTerms;
    expect(poPaperParts(lacking, PROFILE).note).toBe(DEL_LINE);
  });

  it("the paper is the only place the terms go: nothing else of the parts has them", () => {
    const parts = poPaperParts(po({ paymentTerms: PAY, deliveryTerms: DEL, note: "" }), PROFILE);
    const rest = JSON.stringify({ ...parts, note: undefined });
    expect(rest).not.toContain("ก่อนส่งมอบสินค้า");
    expect(rest).not.toContain("30-45");
  });

  it("the note's jump target stays \"note\" whatever the terms hold — the terms and the note are the same block", () => {
    expect(poPaperJump(po({ paymentTerms: "", deliveryTerms: "", note: "" })).note).toBe("note");
    expect(poPaperJump(po({ paymentTerms: PAY, deliveryTerms: DEL, note: "x" })).note).toBe("note");
  });
});

describe("poPaperParts — the foot: two signature blocks", () => {
  it("left the supplier's (ในนาม … / ผู้ขาย), right ours (ในนาม our company / ผู้อนุมัติ) — both with the date box, no name", () => {
    const [supplier, us] = poPaperParts(po(), PROFILE).signatures;
    expect(supplier).toEqual({ party: "ในนาม บริษัท ซัพพลาย จำกัด", role: "ผู้ขาย" });
    expect(us).toEqual({ party: `ในนาม ${COMPANY.name}`, role: "ผู้อนุมัติ" });
    for (const block of [supplier, us]) {
      expect(block.dateBox).toBeUndefined(); // the date box is kept
      expect(block.name).toBeUndefined(); // the two-block foot prints no name
    }
  });

  it("a supplier with no company: ในนาม —", () => {
    expect(poPaperParts(po({ supplierCompany: "  " }), PROFILE).signatures[0].party).toBe("ในนาม —");
  });

  it("our block carries the approver's picture ONLY with a name AND an address that is a signature picture", () => {
    const url = ours("somsri");
    const picture = (over: Partial<PoState>) => poPaperParts(po(over), PROFILE).signatures[1].imageUrl;
    expect(picture({ approverName: "คุณสมศรี", approverSignatureUrl: url })).toBe(url);
    // no name (not picked, or blank): no picture
    expect(picture({ approverSignatureUrl: url })).toBeUndefined();
    expect(picture({ approverName: "   ", approverSignatureUrl: url })).toBeUndefined();
    // a name, no picture
    expect(picture({ approverName: "คุณสมศรี" })).toBeUndefined();
  });

  it("an address that is no signature picture is never printed (a saved PO is client data on a paper a supplier gets)", () => {
    const bad = [
      "https://evil.example.com/samples/mycom/signatures/x.png",
      "https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/products/x.png",
      "javascript:alert(1)",
      "",
      "   ",
    ];
    for (const approverSignatureUrl of bad) {
      expect(poPaperParts(po({ approverName: "คุณสมศรี", approverSignatureUrl }), PROFILE).signatures[1]).not.toHaveProperty("imageUrl");
    }
  });

  it("the supplier's block never has a picture (the supplier signs by hand), even when the PO carries one", () => {
    const parts = poPaperParts(po({ approverName: "คุณสมศรี", approverSignatureUrl: ours("somsri") }), PROFILE);
    expect(parts.signatures[0]).not.toHaveProperty("imageUrl");
  });
});

describe("poPaperParts — the date beside the approver's signature (approvedDate, P.1)", () => {
  const sigs = (over: Partial<PoState>) => poPaperParts(po(over), PROFILE).signatures;

  it("a valid yyyy-mm-dd is printed as dd/mm/yyyy on OUR block's date line", () => {
    expect(sigs({ approvedDate: "2026-12-17" })[1].dateText).toBe("17/12/2026");
  });

  it("the supplier's block NEVER gets a date (the supplier writes it by hand)", () => {
    const [supplier] = sigs({ approvedDate: "2026-12-17" });
    expect(supplier).not.toHaveProperty("dateText");
    expect("dateText" in supplier).toBe(false);
    expect(supplier).toEqual({ party: "ในนาม บริษัท ซัพพลาย จำกัด", role: "ผู้ขาย" });
  });

  it("blank, missing or only spaces: NO dateText key at all (so the markup is unchanged)", () => {
    for (const approvedDate of ["", "   ", undefined]) {
      const us = sigs({ approvedDate })[1];
      expect("dateText" in us, JSON.stringify(approvedDate)).toBe(false);
    }
    expect("dateText" in sigs({})[1]).toBe(false);
  });

  it("a value that is not a date: no dateText key — a word, a wrong shape, a day that does not exist", () => {
    for (const approvedDate of ["not a date", "17/12/2026", "2026-12-7", "2026-13-01", "2026-02-30", "2026-00-10", "2026-12-17T10:00:00Z", "26-12-17"]) {
      expect("dateText" in sigs({ approvedDate })[1], approvedDate).toBe(false);
    }
  });

  it("a value that is not text (a number, null, an object): no dateText key, and nothing throws", () => {
    for (const approvedDate of [20261217, null, {}, ["2026-12-17"], true]) {
      const parts = poPaperParts(old({ approvedDate }), PROFILE);
      expect("dateText" in parts.signatures[1], JSON.stringify(approvedDate)).toBe(false);
    }
  });

  it("spaces around a valid date are trimmed before it is read", () => {
    expect(sigs({ approvedDate: " 2026-12-17 " })[1].dateText).toBe("17/12/2026");
  });

  it("is printed whether or not an approver is picked: a hand-signed PO may still carry the typed date", () => {
    const hand = sigs({ approvedDate: "2026-12-17", approverId: undefined, approverName: undefined, approverSignatureUrl: undefined })[1];
    expect(hand.dateText).toBe("17/12/2026");
    expect(hand).not.toHaveProperty("imageUrl");
    const picked = sigs({ approvedDate: "2026-12-17", approverName: "คุณสมศรี", approverSignatureUrl: ours("somsri") })[1];
    expect(picked.dateText).toBe("17/12/2026");
    expect(picked.imageUrl).toBe(ours("somsri"));
  });

  it("the rest of our block is as it was: party and role", () => {
    expect(sigs({ approvedDate: "2026-12-17" })[1]).toEqual({ party: `ในนาม ${COMPANY.name}`, role: "ผู้อนุมัติ", dateText: "17/12/2026" });
  });
});

describe("poPaperJump — where a click on each part of the paper leads", () => {
  const jumpOf = (over: Partial<PoState> = {}) => poPaperJump(po(over));
  const FILLED_AFTER = { supplierContact: "สมใจ", supplierPhone: "0812345678", supplierEmail: "somjai@supply.co.th" };

  it("the supplier's block leads to the supplier section", () => {
    expect(jumpOf().buyer).toBe("supplier");
  });

  it("the ruled box: เลขที่, วันที่, กำหนดรับสินค้า, ผู้สั่งซื้อ — in the same order as `details`", () => {
    expect(jumpOf().details).toEqual(["docNo", "docDate", "deliveryDate", "issuedBy"]);
    const rows = poPaperParts(po(), PROFILE).details;
    expect(jumpOf().details).toHaveLength(rows.length);
    expect(rows.map((r) => r.label)).toEqual(["เลขที่", "วันที่", "กำหนดรับสินค้า", "ผู้สั่งซื้อ"]);
  });

  it("the second group: ผู้ติดต่อ → supplierContact, เบอร์โทร → supplierPhone, อีเมล → supplierEmail", () => {
    expect(jumpOf({ ...FILLED_AFTER }).detailsAfter).toEqual(["supplierContact", "supplierPhone", "supplierEmail"]);
  });

  it("the second group's targets always line up with the rows `poPaperParts` makes — all 8 combinations of contact / phone / e-mail", () => {
    const TARGET_OF: Record<string, string> = { ผู้ติดต่อ: "supplierContact", เบอร์โทร: "supplierPhone", อีเมล: "supplierEmail" };
    for (let mask = 0; mask < 8; mask++) {
      const over: Partial<PoState> = {
        supplierContact: mask & 1 ? "สมใจ" : "",
        supplierPhone: mask & 2 ? "0812345678" : "",
        supplierEmail: mask & 4 ? "somjai@supply.co.th" : "",
      };
      const rows = poPaperParts(po(over), PROFILE).detailsAfter;
      const targets = jumpOf(over).detailsAfter ?? [];
      expect(targets, `mask ${mask}`).toHaveLength(rows.length);
      expect(targets, `mask ${mask}`).toEqual(rows.map((r) => TARGET_OF[r.label]));
    }
  });

  it("the second group has the same length as its rows under the same conditions: blank or spaces-only does not count, a damaged value does not either", () => {
    for (const over of [
      { supplierContact: "  ", supplierPhone: "", supplierEmail: undefined },
      { supplierContact: "", supplierPhone: " \u00a0 ", supplierEmail: "  " },
    ] as Partial<PoState>[]) {
      expect(jumpOf(over).detailsAfter).toEqual([]);
      expect(poPaperParts(po(over), PROFILE).detailsAfter).toEqual([]);
    }
    const damaged = old({ supplierContact: 5, supplierPhone: null, supplierEmail: {} });
    expect(poPaperJump(damaged).detailsAfter).toEqual([]);
    expect(poPaperParts(damaged, PROFILE).detailsAfter).toEqual([]);
  });

  it("with only the e-mail filled the one row is the e-mail's", () => {
    expect(jumpOf({ supplierContact: "", supplierPhone: "", supplierEmail: "a@b.co" }).detailsAfter).toEqual(["supplierEmail"]);
  });

  it("the items' table head leads to the items", () => {
    expect(jumpOf().items).toBe("items");
  });

  it("each item row is keyed by its row number (from 1) and leads to item:<id>", () => {
    expect(jumpOf({ items: NICE_ITEMS }).rows).toEqual({ 1: "item:a", 2: "item:b" });
    // …the very numbers the paper gives its rows
    expect(poPaperParts(po({ items: NICE_ITEMS }), PROFILE).figures.groups[0].rows.map((r) => r.number)).toEqual([1, 2]);
  });

  it("no items: no row entries (an empty map)", () => {
    expect(jumpOf({ items: [] }).rows).toEqual({});
  });

  it("an entry with no id, an empty id or an id that is not text is left out — its neighbours keep their own numbers", () => {
    const rows = poPaperJump(
      old({
        items: [
          item({ id: "a" }),
          { name: "ไม่มี id", qty: 1, unitPrice: 1 },
          item({ id: "" }),
          item({ id: 7 as unknown as string }),
          item({ id: "e" }),
        ],
      }),
    ).rows;
    expect(rows).toEqual({ 1: "item:a", 5: "item:e" });
  });

  it("items that are not a list, or entries that are not items (null, numbers, text) never throw — they have no entry", () => {
    for (const items of [undefined, null, "x", 5, {}]) expect(poPaperJump(old({ items })).rows).toEqual({});
    expect(poPaperJump(old({ items: [null, 7, "x", item({ id: "d" })] })).rows).toEqual({ 4: "item:d" });
  });

  it("the totals, the note and the signatures lead to their own fields", () => {
    const jump = jumpOf();
    expect(jump.totals).toBe("totals");
    expect(jump.note).toBe("note");
    expect(jump.signatures).toEqual(["supplier", "approver"]);
  });

  it("the date box of OUR block leads to the approved date; the supplier's date box leads nowhere", () => {
    const jump = jumpOf();
    expect(jump.signatureDates).toEqual([undefined, "approvedDate"]);
    expect(jump.signatureDates).toHaveLength(2);
    expect(jump.signatureDates?.[0]).toBeUndefined();
  });

  it("the logo is fixed on a PO: no logo target", () => {
    expect(jumpOf()).not.toHaveProperty("logo");
  });

  it("names nothing but the parts the paper has: exactly these keys", () => {
    expect(Object.keys(jumpOf()).sort()).toEqual(["buyer", "details", "detailsAfter", "items", "note", "rows", "signatureDates", "signatures", "totals"]);
  });

  it("a PO that is nothing at all (an empty object) still gives its jump", () => {
    const jump = poPaperJump({} as unknown as PoState);
    expect(jump.details).toHaveLength(4);
    expect(jump.detailsAfter).toEqual([]);
    expect(jump.rows).toEqual({});
    expect(jump.signatures).toEqual(["supplier", "approver"]);
  });

  it("the jump never depends on the date being filled, or on the approver", () => {
    expect(jumpOf({ approvedDate: "2026-12-17" })).toEqual(jumpOf({ approvedDate: "" }));
    expect(jumpOf({ approverName: "" })).toEqual(jumpOf({ approverName: "คุณสมศรี" }));
  });
});
