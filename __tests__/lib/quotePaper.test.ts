/**
 * `quotePaperParts` (app/quotation/quotePaper.ts) — the quotation as the quotation paper prints it (the owner's FlowAccount
 * quotation sample, 2026-12-11): the ruled box, our block, the customer's block, the figures, หมายเหตุ and the two signatures,
 * all in Thai — "QUOTATION" and the company's English name are gone from the paper.
 *
 * The quotation's own arithmetic (`computeQuoteTotals`, with its `totalsVersion`) prints unchanged: every baht figure becomes
 * satang through `Math.round(round2(x) * 100)`, the same rounding the stored totals use.
 */
import { describe, it, expect } from "vitest";
import { quotePaperParts, quotePaperJump } from "@/app/quotation/quotePaper";
import { COMPANY } from "@/app/quotation/quoteCompany";
import { quoteFileBase } from "@/app/quotation/quoteFileName";
import { quoteNoteText } from "@/app/quotation/quoteNote";
import type { QuoteItem, QuoteState } from "@/app/quotation/quoteTypes";
import { computeQuoteTotals, round2 } from "@/app/lib/quotationTotals";

const sat = (baht: number) => Math.round(round2(baht) * 100);

const item = (over: Partial<QuoteItem> = {}): QuoteItem => ({
  id: "i1",
  name: "เครื่องชั่ง",
  description: "",
  imageUrl: "",
  imageUploaded: false,
  qty: 1,
  unit: "เครื่อง",
  unitPrice: 1000,
  ...over,
});

const quote = (over: Partial<QuoteState> = {}): QuoteState => ({
  id: "q1",
  docNo: "QT071226-22",
  docDate: "2026-12-07",
  validDays: 30,
  creditDays: 15,
  sellerName: "คุณวิชัย ยอดขาย",
  sellerPhone: "0861111111",
  sellerEmail: "wichai@profinlab.co.th",
  companyPhone: "062-012-9895",
  companyEmail: "sales@profinlab.co.th",
  companyTaxId: "0-1255-69024-42-4",
  customerContact: "คุณสมใจ ใจดี",
  customerCompany: "บริษัท ทดสอบ จำกัด",
  customerAddress: "157,159 ซอยเอกชัย 85 แขวงท่าข้าม เขตบางขุนเทียน กรุงเทพมหานคร 10150",
  customerPhone: "0812345678",
  customerEmail: "somjai@test.co.th",
  items: [item()],
  discount: 0,
  discountType: "amount",
  vatEnabled: true,
  totalsVersion: 2,
  conditions: [],
  note: "",
  ...over,
});

/** Two nice lines: 2,000.00 and 2 × 500.00 less 50.00 — 2,950.00 together; 10 % off the bill; 7 % VAT on the rest. */
const NICE_ITEMS = [
  item({ id: "a", name: "เครื่อง A", qty: 1, unitPrice: 2000 }),
  item({ id: "b", name: "เครื่อง B", qty: 2, unitPrice: 500, discount: 50 }),
];

describe("quotePaperParts — the details box", () => {
  const labels = (q: QuoteState) => quotePaperParts(q).details.map((r) => r.label);

  it("เลขที่, วันที่ (dd/mm/yyyy), เครดิต, ยืนราคา, ผู้ขาย, then โทร. and อีเมล — in that order", () => {
    expect(quotePaperParts(quote()).details).toEqual([
      { label: "เลขที่", value: "QT071226-22" },
      { label: "วันที่", value: "07/12/2026" },
      { label: "เครดิต", value: "15 วัน" },
      { label: "ยืนราคา", value: "30 วัน (ถึงวันที่ 06/01/2027)" },
      { label: "ผู้ขาย", value: "คุณวิชัย ยอดขาย" },
      { label: "โทร.", value: "086-111-1111" },
      { label: "อีเมล", value: "wichai@profinlab.co.th" },
    ]);
  });

  it("the number and the seller's name are trimmed", () => {
    const rows = quotePaperParts(quote({ docNo: "  QT1  ", sellerName: "  คุณวิชัย " })).details;
    expect(rows[0].value).toBe("QT1");
    expect(rows[4].value).toBe("คุณวิชัย");
  });

  it("เครดิต says — when the quotation has none (an old one), and 0 days is 0 วัน", () => {
    const old = quote();
    delete old.creditDays;
    expect(quotePaperParts(old).details[2]).toEqual({ label: "เครดิต", value: "—" });
    expect(quotePaperParts(quote({ creditDays: 0 })).details[2]).toEqual({ label: "เครดิต", value: "0 วัน" });
    // Anything that is not a number from 0 up is none.
    expect(quotePaperParts(quote({ creditDays: Number.NaN })).details[2].value).toBe("—");
    expect(quotePaperParts(quote({ creditDays: -3 })).details[2].value).toBe("—");
    expect(quotePaperParts(quote({ creditDays: Number.POSITIVE_INFINITY })).details[2].value).toBe("—");
    expect(quotePaperParts({ ...quote(), creditDays: null as unknown as number }).details[2].value).toBe("—");
  });

  it("ยืนราคา is the quotation's days (and, with a date on the quotation, the day it runs to); none or a bad value is —", () => {
    // docDate 2026-12-07: 45 days on is 2027-01-21; 0 days is the day itself.
    expect(quotePaperParts(quote({ validDays: 45 })).details[3]).toEqual({ label: "ยืนราคา", value: "45 วัน (ถึงวันที่ 21/01/2027)" });
    expect(quotePaperParts(quote({ validDays: 0 })).details[3].value).toBe("0 วัน (ถึงวันที่ 07/12/2026)");
    expect(quotePaperParts(quote({ validDays: Number.NaN })).details[3].value).toBe("—");
    expect(quotePaperParts(quote({ validDays: -1 })).details[3].value).toBe("—");
    expect(quotePaperParts({ ...quote(), validDays: undefined as unknown as number }).details[3].value).toBe("—");
  });

  // The owner (2026-12-15), pointing at the ยืนราคา row of the quotation's box: "30 วัน" gets the date it runs to written after it.
  // docDate + validDays calendar days (`addDaysToDateString`), printed as the วันที่ row prints a date (dd/mm/yyyy, Christian year).
  // Only this row: เครดิต counts from delivery or the invoice, not from the quotation's date.
  describe("ยืนราคา — 'N วัน (ถึงวันที่ dd/mm/yyyy)'", () => {
    const validity = (over: Partial<QuoteState>) => quotePaperParts(quote(over)).details.find((r) => r.label === "ยืนราคา")!.value;

    it("2026-12-15 + 30 days is 14/01/2027", () => {
      expect(validity({ docDate: "2026-12-15", validDays: 30 })).toBe("30 วัน (ถึงวันที่ 14/01/2027)");
    });

    it("the text is exactly 'N วัน (ถึงวันที่ …)': one space before the bracket, none inside it, the date in the วันที่ row's own form", () => {
      const row = quotePaperParts(quote({ docDate: "2026-12-15", validDays: 30 })).details;
      const date = row.find((r) => r.label === "วันที่")!.value;
      expect(date).toBe("15/12/2026");
      expect(validity({ docDate: "2026-12-15", validDays: 30 })).toMatch(/^30 วัน \(ถึงวันที่ \d{2}\/\d{2}\/\d{4}\)$/);
    });

    it.each([
      ["a month end: 2026-01-31 + 30", "02/03/2026", "2026-01-31", 30],
      ["a month end: 2026-04-30 + 1", "01/05/2026", "2026-04-30", 1],
      ["a year end: 2026-12-31 + 1", "01/01/2027", "2026-12-31", 1],
      ["a year end: 2026-12-31 + 365", "31/12/2027", "2026-12-31", 365],
      ["not a leap year: 2027-02-28 + 1", "01/03/2027", "2027-02-28", 1],
      ["a leap year: 2028-02-28 + 1", "29/02/2028", "2028-02-28", 1],
      ["a leap year: 2028-02-28 + 2", "01/03/2028", "2028-02-28", 2],
      ["a leap day itself: 2028-02-29 + 365", "28/02/2029", "2028-02-29", 365],
      ["the longest the box takes: 2026-12-15 + 999", "09/09/2029", "2026-12-15", 999],
    ])("%s is %s", (_name, expected, docDate, validDays) => {
      expect(validity({ docDate, validDays })).toBe(`${validDays} วัน (ถึงวันที่ ${expected})`);
    });

    it("0 days is the same day", () => {
      expect(validity({ docDate: "2026-12-15", validDays: 0 })).toBe("0 วัน (ถึงวันที่ 15/12/2026)");
    });

    it("the date is trimmed, like the วันที่ row's", () => {
      expect(validity({ docDate: "  2026-12-15 ", validDays: 30 })).toBe("30 วัน (ถึงวันที่ 14/01/2027)");
    });

    it.each([
      ["blank", ""],
      ["only blanks", "   "],
      ["a day that does not exist", "2026-02-30"],
      ["a month that does not exist", "2026-13-01"],
      ["the wrong shape", "15/12/2026"],
      ["text", "วันนี้"],
      ["a date with a time", "2026-12-15T10:00:00"],
    ])("no usable date (%s): the plain 'N วัน', no date and no brackets", (_name, docDate) => {
      expect(validity({ docDate, validDays: 30 })).toBe("30 วัน");
    });

    it("no date at all on an old saved quotation (not a string): the plain 'N วัน'", () => {
      expect(validity({ docDate: undefined as unknown as string, validDays: 30 })).toBe("30 วัน");
      expect(validity({ docDate: null as unknown as string, validDays: 30 })).toBe("30 วัน");
    });

    it("no number of days: exactly what it shows today — — — with no date and no brackets", () => {
      expect(validity({ docDate: "2026-12-15", validDays: undefined as unknown as number })).toBe("—");
      expect(validity({ docDate: "2026-12-15", validDays: null as unknown as number })).toBe("—");
      expect(validity({ docDate: "2026-12-15", validDays: "30" as unknown as number })).toBe("—");
      expect(validity({ docDate: "2026-12-15", validDays: Number.NaN })).toBe("—");
      expect(validity({ docDate: "2026-12-15", validDays: -1 })).toBe("—");
      expect(validity({ docDate: "2026-12-15", validDays: Number.POSITIVE_INFINITY })).toBe("—");
    });

    it("days that are not a whole number: as today ('2.5 วัน'), with no date — a date for half a day would be a guess", () => {
      expect(validity({ docDate: "2026-12-15", validDays: 2.5 })).toBe("2.5 วัน");
    });

    it("days so many the date would not fit a four-digit year: the plain 'N วัน'", () => {
      expect(validity({ docDate: "2026-12-15", validDays: 3_000_000 })).toBe("3000000 วัน");
    });

    it("only this row changes: เครดิต keeps its plain 'N วัน' (it runs from delivery or the invoice, not from this date), and so does everything else", () => {
      const details = quotePaperParts(quote({ docDate: "2026-12-15", validDays: 30, creditDays: 15 })).details;
      expect(details).toEqual([
        { label: "เลขที่", value: "QT071226-22" },
        { label: "วันที่", value: "15/12/2026" },
        { label: "เครดิต", value: "15 วัน" },
        { label: "ยืนราคา", value: "30 วัน (ถึงวันที่ 14/01/2027)" },
        { label: "ผู้ขาย", value: "คุณวิชัย ยอดขาย" },
        { label: "โทร.", value: "086-111-1111" },
        { label: "อีเมล", value: "wichai@profinlab.co.th" },
      ]);
    });

    it("the label stays exactly 'ยืนราคา' — the click-to-jump reads the row by it", () => {
      const q = quote({ docDate: "2026-12-15", validDays: 30 });
      const details = quotePaperParts(q).details;
      expect(details.filter((r) => r.label === "ยืนราคา")).toHaveLength(1);
      expect(quotePaperJump(q, details).details?.[details.findIndex((r) => r.label === "ยืนราคา")]).toBe("document");
    });

    it("the text fits the box on ONE line: no line break in it, and no longer than 'NNN วัน (ถึงวันที่ dd/mm/yyyy)' (the longest the box can make)", () => {
      const longest = validity({ docDate: "2026-12-15", validDays: 999 });
      expect(longest).not.toMatch(/[\r\n]/);
      expect(longest.length).toBeLessThanOrEqual("999 วัน (ถึงวันที่ 31/12/2029)".length);
    });
  });

  it("empty values say —: number, date, seller", () => {
    const rows = quotePaperParts(quote({ docNo: "", docDate: "", sellerName: "   ", sellerPhone: "", sellerEmail: "" })).details;
    expect(rows.map((r) => [r.label, r.value])).toEqual([
      ["เลขที่", "—"],
      ["วันที่", "—"],
      ["เครดิต", "15 วัน"],
      ["ยืนราคา", "30 วัน"],
      ["ผู้ขาย", "—"],
    ]);
  });

  it("the seller's phone and e-mail are rows only when filled — each on its own", () => {
    expect(labels(quote({ sellerPhone: "", sellerEmail: "" }))).toEqual(["เลขที่", "วันที่", "เครดิต", "ยืนราคา", "ผู้ขาย"]);
    expect(labels(quote({ sellerPhone: "", sellerEmail: "a@b.co" }))).toEqual(["เลขที่", "วันที่", "เครดิต", "ยืนราคา", "ผู้ขาย", "อีเมล"]);
    expect(labels(quote({ sellerPhone: "0861111111", sellerEmail: "   " }))).toEqual(["เลขที่", "วันที่", "เครดิต", "ยืนราคา", "ผู้ขาย", "โทร."]);
    // Blanks only is not filled; the e-mail is trimmed, the phone is formatted (3-3-4 / 2-3-4, else as typed).
    expect(quotePaperParts(quote({ sellerPhone: "   ", sellerEmail: "  a@b.co " })).details.at(-1)).toEqual({ label: "อีเมล", value: "a@b.co" });
    expect(quotePaperParts(quote({ sellerPhone: "021234567" })).details.find((r) => r.label === "โทร.")!.value).toBe("02-123-4567");
    expect(quotePaperParts(quote({ sellerPhone: "ต่อ 123" })).details.find((r) => r.label === "โทร.")!.value).toBe("ต่อ 123");
  });
});

describe("quotePaperParts — our block", () => {
  it("our name, the address on TWO lines broken before ตำบล (as stored), head office, tax id, phone and e-mail", () => {
    const { seller } = quotePaperParts(quote());
    expect(seller.name).toBe(COMPANY.name);
    expect(seller.address).toBe("93 ซอยงามวงศ์วาน 6 แยก 19 ถนนงามวงศ์วาน\nตำบลบางเขน อำเภอเมืองนนทบุรี จ.นนทบุรี 11000");
    expect(seller.address.split("\n")).toHaveLength(2);
    expect(seller.address).not.toMatch(/\r/);
    expect(seller.branchCode).toBe("00000");
    expect(seller.taxId).toBe("0125569024424");
    expect(seller.phone).toBe("062-012-9895");
    expect(seller.email).toBe("sales@profinlab.co.th");
  });

  // The owner (2026-12-15): "0125569024424 เลขประจำตัวผู้เสียภาษีของบริษัทในใบเสนอราคาให้ใช้เลขนี้" — our tax id is ONE fixed number
  // (COMPANY.taxId), whatever the quotation's own, now unused, `companyTaxId` holds — blank, spaced, or another number altogether.
  it("our tax id is the fixed 0125569024424 — 13 digits, no dashes", () => {
    expect(COMPANY.taxId).toBe("0125569024424");
    expect(COMPANY.taxId).toMatch(/^\d{13}$/);
  });

  it.each([
    ["the same number with blanks round it", " 0125569024424 "],
    ["blank", ""],
    ["only blanks", "   "],
    ["a different number (an old quotation)", "0-1234-56789-01-2"],
    ["a different number in 13 plain digits", "0105512345678"],
  ])("the tax id is 0125569024424 whatever the quotation's own is: %s", (_name, companyTaxId) => {
    expect(quotePaperParts(quote({ companyTaxId })).seller.taxId).toBe("0125569024424");
  });

  it("an old quotation with no companyTaxId key at all prints it too (the type says string, a saved one may not have it)", () => {
    const old = quote();
    delete (old as Partial<QuoteState>).companyTaxId;
    expect(quotePaperParts(old).seller.taxId).toBe("0125569024424");
  });

  it("the phone and e-mail still come from the quotation, trimmed; blank ones stay empty", () => {
    const { seller } = quotePaperParts(quote({ companyTaxId: "0-1234-56789-01-2", companyPhone: " 062 ", companyEmail: "  x@y.co " }));
    expect([seller.taxId, seller.phone, seller.email]).toEqual(["0125569024424", "062", "x@y.co"]);
    const none = quotePaperParts(quote({ companyTaxId: "", companyPhone: "  ", companyEmail: "" })).seller;
    expect([none.taxId, none.phone, none.email]).toEqual(["0125569024424", "", ""]);
  });

  it("never the English name", () => {
    const text = JSON.stringify(quotePaperParts(quote()));
    expect(text).not.toContain(COMPANY.nameEn);
    expect(text).not.toMatch(/PROFIN LAB SCALE|QUOTATION/i);
  });
});

describe("quotePaperParts — the customer's block", () => {
  const buyer = (over: Partial<QuoteState>) => quotePaperParts(quote(over)).buyer;

  it("the company is the name; the contact is the first line under it; address; phone · e-mail at the end", () => {
    expect(buyer({})).toEqual({
      name: "บริษัท ทดสอบ จำกัด",
      address: "157,159 ซอยเอกชัย 85 แขวงท่าข้าม เขตบางขุนเทียน กรุงเทพมหานคร 10150",
      taxId: "",
      branch: "",
      linesAfterName: ["ผู้ติดต่อ คุณสมใจ ใจดี"],
      linesAtEnd: ["โทร. 081-234-5678 · somjai@test.co.th"],
    });
  });

  it("no company (nothing typed): the contact is the name, and there is no ผู้ติดต่อ line", () => {
    const b = buyer({ customerCompany: "   " });
    expect(b.name).toBe("คุณสมใจ ใจดี");
    expect(b.linesAfterName).toBeUndefined();
  });

  it("the tick ไม่มีบริษัท: the contact is the name even when a company is still typed", () => {
    const b = buyer({ noCompany: true, customerCompany: "บริษัท ที่ยังค้างอยู่ จำกัด" });
    expect(b.name).toBe("คุณสมใจ ใจดี");
    expect(b.linesAfterName).toBeUndefined();
    expect(JSON.stringify(b)).not.toContain("ค้างอยู่");
  });

  it("a company and no contact: the company alone, no ผู้ติดต่อ line", () => {
    const b = buyer({ customerContact: "  " });
    expect(b.name).toBe("บริษัท ทดสอบ จำกัด");
    expect(b.linesAfterName).toBeUndefined();
  });

  it("neither: the name is empty (the sheet prints —)", () => {
    const b = buyer({ customerCompany: "", customerContact: "" });
    expect(b.name).toBe("");
    expect(b.linesAfterName).toBeUndefined();
  });

  it("the names and the address are trimmed", () => {
    const b = buyer({ customerCompany: "  บริษัท เอ จำกัด ", customerContact: " คุณบี ", customerAddress: "  12 ถนนสุขุมวิท  " });
    expect(b.name).toBe("บริษัท เอ จำกัด");
    expect(b.linesAfterName).toEqual(["ผู้ติดต่อ คุณบี"]);
    expect(b.address).toBe("12 ถนนสุขุมวิท");
  });

  it("a quotation keeps no customer tax id: the tax id and the branch are empty", () => {
    const b = buyer({});
    expect(b.taxId).toBe("");
    expect(b.branch).toBe("");
  });

  it("phone only, e-mail only, both, neither", () => {
    expect(buyer({ customerPhone: "0812345678", customerEmail: "" }).linesAtEnd).toEqual(["โทร. 081-234-5678"]);
    expect(buyer({ customerPhone: "", customerEmail: "somjai@test.co.th" }).linesAtEnd).toEqual(["somjai@test.co.th"]);
    expect(buyer({ customerPhone: "0812345678", customerEmail: "somjai@test.co.th" }).linesAtEnd).toEqual(["โทร. 081-234-5678 · somjai@test.co.th"]);
    expect(buyer({ customerPhone: "  ", customerEmail: " " }).linesAtEnd).toBeUndefined();
    // Trimmed, and the phone formatted like ours.
    expect(buyer({ customerPhone: " 021234567 ", customerEmail: " a@b.co " }).linesAtEnd).toEqual(["โทร. 02-123-4567 · a@b.co"]);
  });
});

describe("quotePaperParts — the figures", () => {
  it("one group with no docNo; a row per item, numbered from 1, with the name, quantity, unit, price and the line's own figures", () => {
    const { figures } = quotePaperParts(quote({ id: "q9", docDate: "2026-12-07", items: NICE_ITEMS }));
    expect(figures.groups).toHaveLength(1);
    const g = figures.groups[0];
    expect([g.invoiceId, g.docNo, g.issueDate, g.inclusive]).toEqual(["q9", null, "2026-12-07", false]);
    expect(g.rows).toEqual([
      { number: 1, name: "เครื่อง A", qty: 1, unit: "เครื่อง", unitPriceSatang: 200_000, discountSatang: 0, vatText: "7 %", whtText: "ไม่หัก", valueSatang: 200_000 },
      { number: 2, name: "เครื่อง B", qty: 2, unit: "เครื่อง", unitPriceSatang: 50_000, discountSatang: 5_000, vatText: "7 %", whtText: "ไม่หัก", valueSatang: 95_000 },
    ]);
  });

  it("a quotation with no id still has a group id", () => {
    expect(quotePaperParts(quote({ id: "" })).figures.groups[0].invoiceId).toBe("quotation");
  });

  it("an item with no name is '-' (as today's sheet prints it); a name is trimmed", () => {
    const rows = quotePaperParts(quote({ items: [item({ name: "   " }), item({ id: "i2", name: "  เครื่อง ก  " })] })).figures.groups[0].rows;
    expect(rows.map((r) => r.name)).toEqual(["-", "เครื่อง ก"]);
  });

  describe("(a) version 2: a line discount, a % bill discount and VAT", () => {
    const items = [
      item({ id: "a", name: "A", qty: 3, unitPrice: 1234.56, discount: 10, discountType: "percent" }),
      item({ id: "b", name: "B", qty: 7, unitPrice: 0.015 }),
      item({ id: "c", name: "C", qty: 2, unitPrice: 999.99, discount: 33.33 }),
      item({ id: "d", name: "D", qty: 1, unitPrice: 19.995 }),
    ];
    const q = quote({ items, discount: 7.5, discountType: "percent", vatEnabled: true, totalsVersion: 2 });
    const t = computeQuoteTotals({ items, discount: 7.5, discountType: "percent", vatEnabled: true, totalsVersion: 2 });
    const { figures } = quotePaperParts(q);

    it("every row of the totals is the stored arithmetic's figure, through round2, in satang", () => {
      expect(figures.rows).toEqual([
        { key: "subtotal", label: "รวมเป็นเงิน", amountSatang: sat(t.afterLineDiscounts) },
        { key: "discount", label: "หักส่วนลด 7.5%", amountSatang: sat(t.discountValue) },
        { key: "vat", label: "ภาษีมูลค่าเพิ่ม 7%", amountSatang: sat(t.vat) },
        { key: "grand", label: "จำนวนเงินรวมทั้งสิ้น", amountSatang: sat(t.grandTotal) },
        { key: "payable", label: "ยอดจ่าย", amountSatang: sat(t.grandTotal) },
      ]);
    });

    it("the number fields match those rows", () => {
      expect(figures).toMatchObject({
        subtotalSatang: sat(t.afterLineDiscounts),
        discountSatang: sat(t.discountValue),
        exemptSatang: 0,
        taxableSatang: sat(t.afterDiscount),
        vatSatang: sat(t.vat),
        grandTotalSatang: sat(t.grandTotal),
        payableSatang: sat(t.grandTotal),
        depositSatang: 0,
        creditedSatang: 0,
        debitedSatang: 0,
        earlierSatang: 0,
        whtSatang: 0,
        allInclusive: false,
      });
    });

    it("each line's figures are the line's own, and the value column adds up to รวมเป็นเงิน", () => {
      const rows = figures.groups[0].rows;
      expect(rows.map((r) => r.valueSatang)).toEqual(t.lines.map((l) => sat(l.netAmount)));
      expect(rows.map((r) => r.discountSatang)).toEqual(t.lines.map((l) => sat(l.discountValue)));
      expect(rows.map((r) => r.unitPriceSatang)).toEqual(items.map((it) => sat(it.unitPrice)));
      expect(rows.reduce((sum, r) => sum + r.valueSatang, 0)).toBe(figures.subtotalSatang);
      // …and the rows reconcile: base − bill discount, plus VAT, is the total.
      expect(figures.subtotalSatang - figures.discountSatang).toBe(figures.taxableSatang);
      expect(figures.taxableSatang + figures.vatSatang).toBe(figures.grandTotalSatang);
    });
  });

  describe("nice numbers, checked by hand", () => {
    it("2,950.00 less 10 % is 2,655.00; VAT 185.85; 2,840.85 in all", () => {
      const { figures } = quotePaperParts(quote({ items: NICE_ITEMS, discount: 10, discountType: "percent" }));
      expect(figures.rows.map((r) => [r.key, r.amountSatang])).toEqual([
        ["subtotal", 295_000],
        ["discount", 29_500],
        ["vat", 18_585],
        ["grand", 284_085],
        ["payable", 284_085],
      ]);
      expect(figures.rows.find((r) => r.key === "discount")!.label).toBe("หักส่วนลด 10%");
    });

    it("a bill discount in baht is just หักส่วนลด", () => {
      const { figures } = quotePaperParts(quote({ items: NICE_ITEMS, discount: 295, discountType: "amount" }));
      const row = figures.rows.find((r) => r.key === "discount")!;
      expect(row).toEqual({ key: "discount", label: "หักส่วนลด", amountSatang: 29_500 });
    });
  });

  describe("(b) VAT off", () => {
    it("the VAT row says 0.00 and nothing else changes: the total is the base, and the rows still say '-' underneath", () => {
      const { figures } = quotePaperParts(quote({ items: NICE_ITEMS, discount: 10, discountType: "percent", vatEnabled: false }));
      expect(figures.rows.map((r) => [r.key, r.amountSatang])).toEqual([
        ["subtotal", 295_000],
        ["discount", 29_500],
        ["vat", 0],
        ["grand", 265_500],
        ["payable", 265_500],
      ]);
      // The numbers behind the paper are still worked out as ever (they are only no longer printed as rows).
      expect(figures).toMatchObject({ exemptSatang: 265_500, taxableSatang: 0, vatSatang: 0, grandTotalSatang: 265_500, payableSatang: 265_500 });
      expect(figures.groups[0].rows.map((r) => r.vatText)).toEqual(["-", "-"]);
    });
  });

  // The owner (2026-12-15): the quotation prints VAT only at the end — no มูลค่าที่ไม่มี/ยกเว้นภาษี, no มูลค่าที่คำนวณภาษี, no
  // หักภาษี ณ ที่จ่ายทั้งสิ้น row, with VAT on or off, with or without a discount.
  describe("(b2) no exempt, taxable or withholding row — VAT only in the totals at the end", () => {
    const REMOVED_KEYS = ["exempt", "taxable", "wht"];
    const REMOVED_LABELS = ["มูลค่าที่ไม่มี/ยกเว้นภาษี", "มูลค่าที่คำนวณภาษี", "หักภาษี ณ ที่จ่ายทั้งสิ้น"];

    it.each([
      ["VAT on, a % bill discount", { vatEnabled: true, discount: 10, discountType: "percent" as const }, ["subtotal", "discount", "vat", "grand", "payable"]],
      ["VAT on, a baht bill discount", { vatEnabled: true, discount: 295, discountType: "amount" as const }, ["subtotal", "discount", "vat", "grand", "payable"]],
      ["VAT on, no discount", { vatEnabled: true, discount: 0 }, ["subtotal", "vat", "grand", "payable"]],
      ["VAT off, a discount", { vatEnabled: false, discount: 10, discountType: "percent" as const }, ["subtotal", "discount", "vat", "grand", "payable"]],
      ["VAT off, no discount", { vatEnabled: false, discount: 0 }, ["subtotal", "vat", "grand", "payable"]],
    ])("%s: the rows are exactly the five (or four) that are left", (_name, over, keys) => {
      const { figures } = quotePaperParts(quote({ items: NICE_ITEMS, ...over }));
      expect(figures.rows.map((r) => r.key)).toEqual(keys);
      for (const row of figures.rows) {
        expect(REMOVED_KEYS).not.toContain(row.key);
        expect(REMOVED_LABELS).not.toContain(row.label);
      }
    });

    it("the labels that are left: รวมเป็นเงิน · หักส่วนลด … · ภาษีมูลค่าเพิ่ม 7% · จำนวนเงินรวมทั้งสิ้น · ยอดจ่าย", () => {
      const { figures } = quotePaperParts(quote({ items: NICE_ITEMS, discount: 10, discountType: "percent" }));
      expect(figures.rows.map((r) => r.label)).toEqual(["รวมเป็นเงิน", "หักส่วนลด 10%", "ภาษีมูลค่าเพิ่ม 7%", "จำนวนเงินรวมทั้งสิ้น", "ยอดจ่าย"]);
    });

    it("the totals still add up without the rows: the base less the discount, plus the VAT, is the total, which is what is payable", () => {
      const { figures } = quotePaperParts(quote({ items: NICE_ITEMS, discount: 10, discountType: "percent" }));
      const amount = (key: string) => figures.rows.find((r) => r.key === key)!.amountSatang;
      expect(amount("subtotal") - amount("discount") + amount("vat")).toBe(amount("grand"));
      expect(amount("payable")).toBe(amount("grand"));
    });
  });

  // The owner (2026-12-15), pointing at the VAT row of the quotation's totals: "ตรงนี้เพิ่มคำว่า "7%" ไปด้วย". The rate comes from the
  // same VAT_RATE the arithmetic uses (quotePaperVatLabel.test.ts proves the label follows it); with VAT off no rate is charged.
  describe("(b3) the VAT row names the rate", () => {
    const vatRow = (q: QuoteState) => quotePaperParts(q).figures.rows.find((r) => r.key === "vat")!;

    it("VAT on: 'ภาษีมูลค่าเพิ่ม 7%' — one space, no space before the %", () => {
      const row = vatRow(quote({ items: NICE_ITEMS, vatEnabled: true }));
      expect(row.label).toBe("ภาษีมูลค่าเพิ่ม 7%");
      expect(row.label).toMatch(/^ภาษีมูลค่าเพิ่ม 7%$/);
      // …and that is the rate the row's amount was worked out with: 7 % of 2,950.00 is 206.50.
      expect(row.amountSatang).toBe(20_650);
    });

    it("VAT off: the plain 'ภาษีมูลค่าเพิ่ม' (no rate is charged), the row still there with 0.00", () => {
      const row = vatRow(quote({ items: NICE_ITEMS, vatEnabled: false }));
      expect(row.label).toBe("ภาษีมูลค่าเพิ่ม");
      expect(row.amountSatang).toBe(0);
    });

    it("the rate is on the row with and without a bill discount; the other labels do not change", () => {
      for (const over of [{ discount: 0 }, { discount: 10, discountType: "percent" as const }, { discount: 295, discountType: "amount" as const }]) {
        const { figures } = quotePaperParts(quote({ items: NICE_ITEMS, ...over }));
        expect(figures.rows.find((r) => r.key === "vat")!.label).toBe("ภาษีมูลค่าเพิ่ม 7%");
        expect(figures.rows.find((r) => r.key === "grand")!.label).toBe("จำนวนเงินรวมทั้งสิ้น");
        expect(figures.rows.find((r) => r.key === "payable")!.label).toBe("ยอดจ่าย");
        expect(figures.rows.find((r) => r.key === "subtotal")!.label).toBe("รวมเป็นเงิน");
      }
    });

    it("an OLD quotation (no totalsVersion) with VAT on says the rate too; with VAT off it does not", () => {
      const old = (vatEnabled: boolean) => {
        const q = quote({ items: NICE_ITEMS, vatEnabled });
        delete q.totalsVersion;
        return q;
      };
      expect(vatRow(old(true)).label).toBe("ภาษีมูลค่าเพิ่ม 7%");
      expect(vatRow(old(false)).label).toBe("ภาษีมูลค่าเพิ่ม");
    });
  });

  describe("(c) an OLD quotation — no totalsVersion, float dust in the prices", () => {
    const old = (items: QuoteItem[], over: Partial<QuoteState> = {}) => {
      const q = quote({ items, vatEnabled: false, ...over });
      delete q.totalsVersion;
      return q;
    };

    it("0.1 + 0.2 is 0.30: the same satang the stored total has", () => {
      const items = [item({ id: "a", unitPrice: 0.1 }), item({ id: "b", unitPrice: 0.2 })];
      expect(0.1 + 0.2).not.toBe(0.3); // the dust itself
      const { figures } = quotePaperParts(old(items));
      expect(figures.groups[0].rows.map((r) => r.valueSatang)).toEqual([10, 20]);
      expect(figures.subtotalSatang).toBe(30);
      expect(figures.grandTotalSatang).toBe(30);
      const stored = computeQuoteTotals({ items, discount: 0, discountType: "amount", vatEnabled: false });
      expect(figures.grandTotalSatang).toBe(Math.round(round2(stored.grandTotal) * 100));
    });

    it("VAT on an odd base leaves dust under the old arithmetic: the satang are still the ones round2 gives", () => {
      const items = [item({ id: "a", qty: 3, unitPrice: 19.99 }), item({ id: "b", qty: 1, unitPrice: 0.1 }), item({ id: "c", qty: 1, unitPrice: 0.2 })];
      const q = old(items, { vatEnabled: true, discount: 5, discountType: "percent" });
      const t = computeQuoteTotals({ items, discount: 5, discountType: "percent", vatEnabled: true });
      const { figures } = quotePaperParts(q);
      expect(figures.subtotalSatang).toBe(sat(t.afterLineDiscounts));
      expect(figures.discountSatang).toBe(sat(t.discountValue));
      expect(figures.taxableSatang).toBe(sat(t.afterDiscount));
      expect(figures.vatSatang).toBe(sat(t.vat));
      expect(figures.grandTotalSatang).toBe(sat(t.grandTotal));
      expect(figures.payableSatang).toBe(sat(t.grandTotal));
    });

    it("rounds with round2, not a bare Math.round: 1.005 is 1.01 (101 satang), where Math.round(1.005 * 100) is 100", () => {
      expect(Math.round(1.005 * 100)).toBe(100);
      const { figures } = quotePaperParts(old([item({ unitPrice: 1.005 })]));
      expect(figures.groups[0].rows[0].unitPriceSatang).toBe(101);
      expect(figures.groups[0].rows[0].valueSatang).toBe(101);
      expect(figures.subtotalSatang).toBe(101);
      expect(figures.grandTotalSatang).toBe(101);
    });
  });

  describe("(d) no bill discount", () => {
    it("there is no หักส่วนลด row at all", () => {
      const { figures } = quotePaperParts(quote({ items: NICE_ITEMS, discount: 0 }));
      expect(figures.rows.map((r) => r.key)).toEqual(["subtotal", "vat", "grand", "payable"]);
      expect(figures.discountSatang).toBe(0);
    });

    it("a discount that comes to nothing (no lines to take it off) is none either", () => {
      const { figures } = quotePaperParts(quote({ items: [], discount: 10, discountType: "percent" }));
      expect(figures.rows.some((r) => r.key === "discount")).toBe(false);
      expect(figures.groups[0].rows).toEqual([]);
      expect(figures.grandTotalSatang).toBe(0);
    });
  });

  describe("(e) a description and a picture", () => {
    it("the description is a detail line when it is not blank, its own line breaks kept; blank or none: no detailLines key", () => {
      const rows = quotePaperParts(
        quote({
          items: [
            item({ id: "a", description: "ละเอียด 0.001 g\nRS-232" }),
            item({ id: "b", description: "   \n  " }),
            item({ id: "c", description: "" }),
          ],
        }),
      ).figures.groups[0].rows;
      expect(rows[0].detailLines).toEqual(["ละเอียด 0.001 g\nRS-232"]);
      expect("detailLines" in rows[1]).toBe(false);
      expect("detailLines" in rows[2]).toBe(false);
    });

    it("the picture's address is passed on when it is not blank; blank or none: no imageUrl key", () => {
      const url = "https://res.cloudinary.com/demo/image/upload/a.jpg";
      const rows = quotePaperParts(quote({ items: [item({ id: "a", imageUrl: url }), item({ id: "b", imageUrl: "   " }), item({ id: "c", imageUrl: "" })] })).figures.groups[0].rows;
      expect(rows[0].imageUrl).toBe(url);
      expect("imageUrl" in rows[1]).toBe(false);
      expect("imageUrl" in rows[2]).toBe(false);
    });

    const PICTURE = "https://res.cloudinary.com/demo/image/upload/a.jpg";
    const rowOf = (over: Partial<QuoteItem>) => quotePaperParts(quote({ items: [item({ imageUrl: PICTURE, ...over })] })).figures.groups[0].rows[0];

    it("an item with no position or size (saved before) gives the very parts it gave: no new key", () => {
      const row = rowOf({});
      expect("imagePosition" in row).toBe(false);
      expect("imageSize" in row).toBe(false);
      expect(rowOf({ imagePosition: "below", imageSize: "large" })).toStrictEqual(row);
      expect(rowOf({ imagePosition: "left", imageSize: "huge" } as unknown as Partial<QuoteItem>)).toStrictEqual(row);
    });

    it.each([
      ["right", "medium", { imagePosition: "right", imageSize: "medium" }],
      ["right", "large", { imagePosition: "right" }],
      ["name", "small", { imagePosition: "name", imageSize: "small" }],
      ["below", "small", { imageSize: "small" }],
      ["below", "medium", { imageSize: "medium" }],
    ] as const)("position %s, size %s", (imagePosition, imageSize, keys) => {
      expect(rowOf({ imagePosition, imageSize })).toStrictEqual({ ...rowOf({}), ...keys });
    });

    it("with no picture there is neither key, whatever the item says", () => {
      const row = rowOf({ imageUrl: "", imagePosition: "right", imageSize: "small" });
      expect("imagePosition" in row).toBe(false);
      expect("imageSize" in row).toBe(false);
    });
  });
});

describe("quotePaperParts — หมายเหตุ", () => {
  const conds = [
    { id: "1", label: "เงื่อนไขชำระเงิน", value: "ชำระเงิน 100% ก่อนส่งมอบสินค้า" },
    { id: "2", label: "การรับประกัน", value: "รับประกันสินค้า 1 ปี" },
  ];

  it("the conditions only: one bullet each, joined by line breaks", () => {
    expect(quotePaperParts(quote({ conditions: conds })).note).toBe("• เงื่อนไขชำระเงิน: ชำระเงิน 100% ก่อนส่งมอบสินค้า\n• การรับประกัน: รับประกันสินค้า 1 ปี");
  });

  it("a condition with only a label, or only a value, is printed without the ': '; one with neither is left out", () => {
    const note = quotePaperParts(
      quote({
        conditions: [
          { id: "1", label: "เฉพาะหัวข้อ", value: "" },
          { id: "2", label: "", value: "เฉพาะข้อความ" },
          { id: "3", label: "  ", value: "  " },
          { id: "4", label: "ครบ", value: "ทั้งคู่" },
        ],
      }),
    ).note;
    expect(note).toBe("• เฉพาะหัวข้อ\n• เฉพาะข้อความ\n• ครบ: ทั้งคู่");
  });

  it("the note only", () => {
    expect(quotePaperParts(quote({ note: "ราคานี้ไม่รวมค่าขนส่ง\nขอบคุณครับ" })).note).toBe("ราคานี้ไม่รวมค่าขนส่ง\nขอบคุณครับ");
  });

  it("both: the conditions, an EMPTY line, then the note", () => {
    expect(quotePaperParts(quote({ conditions: conds, note: "ขอบคุณครับ" })).note).toBe(
      "• เงื่อนไขชำระเงิน: ชำระเงิน 100% ก่อนส่งมอบสินค้า\n• การรับประกัน: รับประกันสินค้า 1 ปี\n\nขอบคุณครับ",
    );
  });

  it("neither: an empty string (the sheet then prints no หมายเหตุ at all)", () => {
    expect(quotePaperParts(quote({ conditions: [], note: "" })).note).toBe("");
    expect(quotePaperParts(quote({ conditions: [{ id: "1", label: " ", value: "" }], note: "   " })).note).toBe("");
  });

  it("an old quotation that holds no conditions list at all does not break it", () => {
    const q = quote({ note: "x" });
    delete (q as { conditions?: unknown }).conditions;
    expect(quotePaperParts(q).note).toBe("x");
  });

  it("the text is exactly `quoteNoteText`'s — the one place that decides what the block holds (moved out of here, byte for byte)", () => {
    const old = quote({ note: "x" });
    (old as { conditions?: unknown }).conditions = "not a list";
    const odd = quote({ note: "  ก  " });
    (odd as { conditions: unknown }).conditions = [null, "x", { id: "1", label: 5, value: "ข" }, { id: "2", label: " ก ", value: " ข " }];
    for (const q of [
      quote(),
      quote({ conditions: conds }),
      quote({ note: "ขอบคุณครับ" }),
      quote({ conditions: conds, note: "ขอบคุณครับ" }),
      quote({ conditions: [{ id: "1", label: " ", value: "" }], note: "   " }),
      old,
      odd,
    ]) {
      expect(quotePaperParts(q).note, JSON.stringify([q.conditions, q.note])).toBe(quoteNoteText(q));
    }
  });
});

describe("quotePaperParts — the signatures", () => {
  it("no company: the contact; the tick ไม่มีบริษัท: the contact even with a company still typed; nobody: —", () => {
    expect(quotePaperParts(quote({ customerCompany: "" })).signatures[0].party).toBe("ในนาม คุณสมใจ ใจดี");
    expect(quotePaperParts(quote({ noCompany: true, customerCompany: "บริษัท ค้าง จำกัด" })).signatures[0].party).toBe("ในนาม คุณสมใจ ใจดี");
    expect(quotePaperParts(quote({ customerCompany: "", customerContact: "" })).signatures[0].party).toBe("ในนาม —");
  });
});

// Step 5.2: THREE blocks in one row — the customer signs by hand (ผู้สั่งซื้อสินค้า, a sign box AND a date box), the quotation's salesperson
// (ผู้เสนอราคา) and the approver (ผู้อนุมัติ) each ONE sign box: their signature picture over the line, their name under it, then the role.
// The owner (2026-12-13, after seeing it in Chrome) took the date off those two: no date box, no วันที่, no date text.
describe("quotePaperParts — the three signature blocks (step 5.2)", () => {
  const SIG_SELLER = "https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/signatures/seller1.png";
  const SIG_APPROVER = "https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/signatures/approver1.png";
  const APPROVER = { approverId: "s2", approverName: "คุณสมศรี อนุมัติ", approverSignatureUrl: SIG_APPROVER };
  const blocks = (q: QuoteState) => quotePaperParts(q).signatures;

  it("customer (ผู้สั่งซื้อสินค้า), then the salesperson (ผู้เสนอราคา), then the approver (ผู้อนุมัติ) — the last two with their picture and name, and no date box", () => {
    expect(blocks(quote({ sellerSignatureUrl: SIG_SELLER, ...APPROVER }))).toStrictEqual([
      { party: "ในนาม บริษัท ทดสอบ จำกัด", role: "ผู้สั่งซื้อสินค้า", nameRow: true },
      { party: "", role: "ผู้เสนอราคา", name: "คุณวิชัย ยอดขาย", imageUrl: SIG_SELLER, dateBox: false },
      { party: `ในนาม ${COMPANY.name}`, role: "ผู้อนุมัติ", name: "คุณสมศรี อนุมัติ", imageUrl: SIG_APPROVER, dateBox: false },
    ]);
  });

  it("always three blocks", () => {
    expect(blocks(quote())).toHaveLength(3);
  });

  it("the customer's block keeps its date box (no `dateBox` key = the default, a box) and never has a name, a picture or a date — a row of dots to write in", () => {
    const [customer] = blocks(quote({ sellerSignatureUrl: SIG_SELLER, ...APPROVER }));
    expect(customer).toStrictEqual({ party: "ในนาม บริษัท ทดสอบ จำกัด", role: "ผู้สั่งซื้อสินค้า", nameRow: true });
    expect("dateBox" in customer).toBe(false);
  });

  it("the salesperson's and the approver's blocks have NO date box, whatever the quotation holds", () => {
    for (const q of [
      quote(),
      quote({ sellerSignatureUrl: SIG_SELLER, ...APPROVER }),
      quote({ sellerName: "", docDate: "" }),
      quote({ hideSellerSignature: true, approverId: "s3", approverName: "คุณมานะ" }),
    ]) {
      const [, seller, approver] = blocks(q);
      expect(seller.dateBox, JSON.stringify(q.sellerName)).toBe(false);
      expect(approver.dateBox, JSON.stringify(q.approverName)).toBe(false);
    }
  });

  it("no signature block carries any date text — the quotation's date stays in the วันที่ row only", () => {
    const parts = quotePaperParts(quote({ sellerSignatureUrl: SIG_SELLER, ...APPROVER }));
    expect(parts.details.find((r) => r.label === "วันที่")!.value).toBe("07/12/2026");
    for (const block of parts.signatures) {
      expect("date" in block).toBe(false);
      expect(JSON.stringify(block)).not.toContain("07/12/2026");
      expect(JSON.stringify(block)).not.toContain("2026");
    }
  });

  it("the ผู้เสนอราคา block has no party line", () => {
    expect(blocks(quote())[1].party).toBe("");
  });

  it("the tick ไม่แสดงลายเซ็นผู้เสนอราคา leaves the salesperson's picture off — the name stays; the approver is untouched", () => {
    const [, seller, approver] = blocks(quote({ sellerSignatureUrl: SIG_SELLER, hideSellerSignature: true, ...APPROVER }));
    expect(seller).toStrictEqual({ party: "", role: "ผู้เสนอราคา", name: "คุณวิชัย ยอดขาย", dateBox: false });
    expect(approver.imageUrl).toBe(SIG_APPROVER);
  });

  it("only a TRUE tick hides (a stray false in an old blob does not)", () => {
    const stray = { ...quote({ sellerSignatureUrl: SIG_SELLER }), hideSellerSignature: false } as unknown as QuoteState;
    expect(blocks(stray)[1].imageUrl).toBe(SIG_SELLER);
  });

  it("a salesperson with no picture still gets the printed name — the line above is left empty", () => {
    const seller = blocks(quote())[1];
    expect(seller).toStrictEqual({ party: "", role: "ผู้เสนอราคา", name: "คุณวิชัย ยอดขาย", dateBox: false });
    expect("imageUrl" in seller).toBe(false);
  });

  it("no approver: the block is blank (the name row only) — to sign by hand", () => {
    expect(blocks(quote({ sellerSignatureUrl: SIG_SELLER }))[2]).toStrictEqual({ party: `ในนาม ${COMPANY.name}`, role: "ผู้อนุมัติ", nameRow: true, dateBox: false });
  });

  it("an approver with no picture: the name, no picture", () => {
    const approver = blocks(quote({ approverId: "s3", approverName: "คุณมานะ" }))[2];
    expect(approver).toStrictEqual({ party: `ในนาม ${COMPANY.name}`, role: "ผู้อนุมัติ", name: "คุณมานะ", dateBox: false });
  });

  it("a picture with no approver NAME is not printed — the block is blank", () => {
    const approver = blocks(quote({ approverSignatureUrl: SIG_APPROVER }))[2];
    expect(approver).toStrictEqual({ party: `ในนาม ${COMPANY.name}`, role: "ผู้อนุมัติ", nameRow: true, dateBox: false });
    expect(blocks(quote({ approverId: "s2", approverName: "   ", approverSignatureUrl: SIG_APPROVER }))[2]).toStrictEqual({
      party: `ในนาม ${COMPANY.name}`,
      role: "ผู้อนุมัติ",
      nameRow: true,
      dateBox: false,
    });
  });

  it("no salesperson name: nothing but the name row — the picture, if one was snapshotted, still prints", () => {
    expect(blocks(quote({ sellerName: "   " }))[1]).toStrictEqual({ party: "", role: "ผู้เสนอราคา", nameRow: true, dateBox: false });
    expect(blocks(quote({ sellerName: "", sellerSignatureUrl: SIG_SELLER }))[1]).toStrictEqual({ party: "", role: "ผู้เสนอราคา", nameRow: true, imageUrl: SIG_SELLER, dateBox: false });
  });

  it("an OLD quotation (none of the new keys): the salesperson's name, no pictures, the approver blank", () => {
    const [customer, seller, approver] = blocks(quote());
    expect(customer.imageUrl).toBeUndefined();
    expect(seller).toStrictEqual({ party: "", role: "ผู้เสนอราคา", name: "คุณวิชัย ยอดขาย", dateBox: false });
    expect(approver).toStrictEqual({ party: `ในนาม ${COMPANY.name}`, role: "ผู้อนุมัติ", nameRow: true, dateBox: false });
  });

  it("names are trimmed", () => {
    const [, seller, approver] = blocks(quote({ sellerName: "  คุณวิชัย  ", approverName: "\tคุณสมศรี \n", approverId: "s2" }));
    expect(seller.name).toBe("คุณวิชัย");
    expect(approver.name).toBe("คุณสมศรี");
  });

  it("an address that is not a signature picture is NOT printed — foreign host, another folder, a query string, not a string", () => {
    for (const bad of [
      "https://example.com/samples/mycom/signatures/a.png",
      "https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/line-item.jpg",
      `${SIG_SELLER}?x=1`,
      "javascript:alert(1)",
      "",
      42,
      null,
      { url: SIG_SELLER },
    ]) {
      const q = { ...quote({ ...APPROVER }), sellerSignatureUrl: bad, approverSignatureUrl: bad } as unknown as QuoteState;
      const [, seller, approver] = blocks(q);
      expect("imageUrl" in seller, String(bad)).toBe(false);
      expect("imageUrl" in approver, String(bad)).toBe(false);
      // The names still print.
      expect(seller.name).toBe("คุณวิชัย ยอดขาย");
      expect(approver.name).toBe("คุณสมศรี อนุมัติ");
    }
  });

  it("the quotation's date or its absence changes nothing in the blocks", () => {
    const withDate = blocks(quote({ docDate: "2026-01-05", ...APPROVER }));
    const withoutDate = blocks(quote({ docDate: "", ...APPROVER }));
    expect(withoutDate).toStrictEqual(withDate);
  });

  it("an old quotation whose text fields are missing altogether does not break it", () => {
    const old = quote();
    delete (old as { sellerName?: unknown }).sellerName;
    delete (old as { docDate?: unknown }).docDate;
    expect(() => blocks(old)).not.toThrow();
    expect(blocks(old)[1]).toStrictEqual({ party: "", role: "ผู้เสนอราคา", nameRow: true, dateBox: false });
  });

  it("leaves the quotation it was given exactly as it was", () => {
    const q = quote({ sellerSignatureUrl: SIG_SELLER, hideSellerSignature: true, ...APPROVER });
    const before = JSON.stringify(q);
    quotePaperParts(q);
    expect(JSON.stringify(q)).toBe(before);
  });
});

describe("quotePaperParts — Thai only, and it never changes the quotation", () => {
  it("no 'QUOTATION' and no English company name anywhere in what it makes", () => {
    const parts = quotePaperParts(quote({ items: NICE_ITEMS, discount: 10, discountType: "percent", conditions: [{ id: "1", label: "ชำระ", value: "ทันที" }], note: "ขอบคุณ" }));
    expect(JSON.stringify(parts)).not.toMatch(/QUOTATION|PROFIN LAB SCALE|CO\., LTD/i);
  });

  it("leaves the quotation it was given exactly as it was", () => {
    const q = quote({ items: NICE_ITEMS, discount: 10, discountType: "percent", conditions: [{ id: "1", label: "ชำระ", value: "ทันที" }], note: "ขอบคุณ" });
    const before = JSON.stringify(q);
    quotePaperParts(q);
    expect(JSON.stringify(q)).toBe(before);
  });
});

// The owner, 2026-12-16: "ผู้ติดต่อ ชื่อบริษัทลูกค้า หรือ บริษัทซัพพลายเออร์ ให้ใส่คำว่า "คุณ" นำหน้าชื่อตลอด". The customer's contact is
// printed with คุณ in front — no space — in the three places the paper prints it; one that already starts with a title is left as it is.
// Display only: the quotation keeps the name as it was typed, and the company, the salesperson, the approver and the file name are untouched.
describe("quotePaperParts — คุณ before the contact's name (the owner, 2026-12-16)", () => {
  const PLAIN = "พาคุเยน ชังกุ";
  const parts = (over: Partial<QuoteState>) => quotePaperParts(quote({ customerContact: PLAIN, ...over }));

  it("the line under the company: ผู้ติดต่อ คุณ… — the company's own name untouched", () => {
    const { buyer } = parts({});
    expect(buyer.name).toBe("บริษัท ทดสอบ จำกัด");
    expect(buyer.linesAfterName).toEqual(["ผู้ติดต่อ คุณพาคุเยน ชังกุ"]);
  });

  it("the name typed with spaces round it is trimmed, and still gets คุณ", () => {
    expect(parts({ customerContact: `  ${PLAIN}  ` }).buyer.linesAfterName).toEqual(["ผู้ติดต่อ คุณพาคุเยน ชังกุ"]);
  });

  it("no company: the contact is the customer's name on the paper, with คุณ; there is still no ผู้ติดต่อ line", () => {
    const { buyer } = parts({ customerCompany: "" });
    expect(buyer.name).toBe("คุณพาคุเยน ชังกุ");
    expect(buyer.linesAfterName).toBeUndefined();
  });

  it("the tick ไม่มีบริษัท: the same, even with a company still typed behind it", () => {
    const { buyer } = parts({ noCompany: true, customerCompany: "บริษัท ที่ยังค้างอยู่ จำกัด" });
    expect(buyer.name).toBe("คุณพาคุเยน ชังกุ");
    expect(JSON.stringify(buyer)).not.toContain("ค้างอยู่");
  });

  it("the first signature block: ในนาม คุณ… when the contact stands in for the company", () => {
    expect(parts({ customerCompany: "" }).signatures[0].party).toBe("ในนาม คุณพาคุเยน ชังกุ");
    expect(parts({ noCompany: true }).signatures[0].party).toBe("ในนาม คุณพาคุเยน ชังกุ");
  });

  it("with a company, ในนาม names the company and nothing says คุณ before it", () => {
    const { signatures, buyer } = parts({});
    expect(signatures[0].party).toBe("ในนาม บริษัท ทดสอบ จำกัด");
    expect(buyer.name).not.toContain("คุณ");
  });

  it("a name that already starts with a title is printed as typed — นายสมชาย is never คุณนายสมชาย", () => {
    for (const typed of ["นายสมชาย", "นางสาวสมศรี", "น.ส. สมศรี", "ดร.สมศักดิ์", "Mr. John", "คุณสมใจ ใจดี"]) {
      const withCompany = parts({ customerContact: typed });
      expect(withCompany.buyer.linesAfterName).toEqual([`ผู้ติดต่อ ${typed}`]);
      const noCompany = parts({ customerContact: typed, customerCompany: "" });
      expect(noCompany.buyer.name).toBe(typed);
      expect(noCompany.signatures[0].party).toBe(`ในนาม ${typed}`);
    }
  });

  it("nothing typed for the contact: no ผู้ติดต่อ line, an empty name, ในนาม — — never a bare คุณ", () => {
    const withCompany = parts({ customerContact: "   " });
    expect(withCompany.buyer.linesAfterName).toBeUndefined();
    const nobody = parts({ customerContact: "", customerCompany: "" });
    expect(nobody.buyer.name).toBe("");
    expect(nobody.signatures[0].party).toBe("ในนาม —");
    expect(nobody.buyer.linesAfterName).toBeUndefined();
    expect(JSON.stringify(nobody.buyer)).not.toContain("คุณ");
  });

  it("the salesperson and the approver are not given คุณ — their names print as they are typed", () => {
    const p = parts({ sellerName: "วิชัย ยอดขาย", approverName: "สมศรี อนุมัติ" });
    expect(p.details.find((r) => r.label === "ผู้ขาย")!.value).toBe("วิชัย ยอดขาย");
    expect(p.signatures[1].name).toBe("วิชัย ยอดขาย");
    expect(p.signatures[2].name).toBe("สมศรี อนุมัติ");
  });

  it("display only: the quotation keeps the name as typed, and the file name does not get คุณ", () => {
    const q = quote({ customerContact: PLAIN, customerCompany: "" });
    const before = JSON.stringify(q);
    quotePaperParts(q);
    expect(JSON.stringify(q)).toBe(before);
    expect(q.customerContact).toBe(PLAIN);
    expect(quoteFileBase(q)).toBe("QT071226-22_เครื่องชั่ง_พาคุเยน ชังกุ");
    expect(quoteFileBase(q)).not.toContain("คุณ");
  });
});

describe("quotePaperJump — where a click on each part of the paper leads", () => {
  const jumpOf = (q: QuoteState) => quotePaperJump(q, quotePaperParts(q).details);

  it("the four fixed regions: the customer's block, the items' table head, the totals and หมายเหตุ", () => {
    const j = jumpOf(quote({ note: "ขอบคุณครับ" }));
    expect(j.buyer).toBe("customer");
    expect(j.items).toBe("items");
    expect(j.totals).toBe("totals");
    // A FILLED note block holds the conditions AND the note: both lead to the conditions.
    expect(j.note).toBe("conditions");
  });

  it("หมายเหตุ filled — by a condition, by the note, or by both — leads to the conditions", () => {
    expect(jumpOf(quote({ conditions: [{ id: "1", label: "ชำระ", value: "ทันที" }] })).note).toBe("conditions");
    expect(jumpOf(quote({ conditions: [{ id: "1", label: "", value: "ส่งภายใน 7 วัน" }], note: "" })).note).toBe("conditions");
    expect(jumpOf(quote({ note: "ส่งภายใน 7 วัน" })).note).toBe("conditions");
    expect(jumpOf(quote({ conditions: [{ id: "1", label: "ชำระ", value: "ทันที" }], note: "ขอบคุณ" })).note).toBe("conditions");
  });

  it("หมายเหตุ EMPTY (no condition with text, a blank note) leads to the note's box — the paper draws the hint there", () => {
    expect(jumpOf(quote()).note).toBe("note");
    expect(jumpOf(quote({ conditions: [], note: "" })).note).toBe("note");
    // Blank condition cards and a note of spaces are as good as nothing.
    expect(jumpOf(quote({ conditions: [{ id: "1", label: " ", value: "" }], note: "   " })).note).toBe("note");
  });

  it("the old shape of a saved quotation (no conditions list, no note) is empty too — and does not break it", () => {
    const old = quote();
    delete (old as { conditions?: unknown }).conditions;
    delete (old as { note?: unknown }).note;
    expect(jumpOf(old).note).toBe("note");
  });

  it("the note's target follows the very text the paper prints: empty exactly when `quotePaperParts(q).note` is", () => {
    for (const q of [quote(), quote({ note: "ก" }), quote({ conditions: [{ id: "1", label: "ก", value: "" }] }), quote({ note: " " })]) {
      expect(jumpOf(q).note, JSON.stringify([q.conditions, q.note])).toBe(quotePaperParts(q).note === "" ? "note" : "conditions");
    }
  });

  it("the logo above our name leads to the logo picker (target \"logo\", step E.3) — whichever logo the quotation has", () => {
    expect(jumpOf(quote()).logo).toBe("logo");
    expect(jumpOf(quote({ logoUrl: "https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/logos/acme1.png" })).logo).toBe("logo");
  });

  it("the signatures: ผู้เสนอราคา and ผู้อนุมัติ lead to the seller's section; the customer's block (signed by hand) leads nowhere", () => {
    expect(jumpOf(quote()).signatures).toEqual([undefined, "seller", "seller"]);
  });

  it("the ruled box by the row's LABEL: เลขที่ · วันที่ · เครดิต · ยืนราคา → document; ผู้ขาย · โทร. · อีเมล → seller", () => {
    const q = quote();
    const details = quotePaperParts(q).details;
    expect(details.map((r) => r.label)).toEqual(["เลขที่", "วันที่", "เครดิต", "ยืนราคา", "ผู้ขาย", "โทร.", "อีเมล"]);
    expect(quotePaperJump(q, details).details).toEqual(["document", "document", "document", "document", "seller", "seller", "seller"]);
  });

  it("without the salesperson's phone and e-mail rows the list is just as long as the box", () => {
    const q = quote({ sellerPhone: "", sellerEmail: "" });
    const details = quotePaperParts(q).details;
    expect(details).toHaveLength(5);
    expect(quotePaperJump(q, details).details).toEqual(["document", "document", "document", "document", "seller"]);
  });

  it("only the phone, or only the e-mail: each still leads to the seller", () => {
    const onlyPhone = quote({ sellerEmail: "" });
    expect(quotePaperJump(onlyPhone, quotePaperParts(onlyPhone).details).details?.slice(4)).toEqual(["seller", "seller"]);
    const onlyMail = quote({ sellerPhone: "" });
    expect(quotePaperJump(onlyMail, quotePaperParts(onlyMail).details).details?.slice(4)).toEqual(["seller", "seller"]);
  });

  it("the mapping reads the LABEL, not the place: a box in another order, and an unknown label leads nowhere", () => {
    const details = [
      { label: "ผู้ขาย", value: "ก" },
      { label: "เลขที่", value: "QT1" },
      { label: "อย่างอื่น", value: "x" },
      { label: "ยืนราคา", value: "30 วัน" },
    ];
    expect(quotePaperJump(quote(), details).details).toEqual(["seller", "document", undefined, "document"]);
    // A label that is the name of something every object has still leads nowhere.
    expect(quotePaperJump(quote(), [{ label: "constructor", value: "x" }, { label: "toString", value: "y" }]).details).toEqual([undefined, undefined]);
  });

  it("an empty box gives an empty list", () => {
    expect(quotePaperJump(quote(), []).details).toEqual([]);
  });

  it("the items: row number i + 1 → item:<id>, in the order of the quotation", () => {
    const j = jumpOf(quote({ items: [item({ id: "a" }), item({ id: "b" }), item({ id: "c" })] }));
    expect(j.rows).toEqual({ 1: "item:a", 2: "item:b", 3: "item:c" });
  });

  it("the keys are the very numbers the paper gives its rows (quotePaperParts numbers them 1..n)", () => {
    const q = quote({ items: [item({ id: "x" }), item({ id: "y" })] });
    const numbers = quotePaperParts(q).figures.groups[0].rows.map((r) => r.number);
    expect(Object.keys(quotePaperJump(q, quotePaperParts(q).details).rows ?? {}).map(Number)).toEqual(numbers);
  });

  it("no items, or an items list that is not a list (an old saved quotation): no rows", () => {
    expect(jumpOf(quote({ items: [] })).rows).toEqual({});
    const old = quote();
    delete (old as { items?: unknown }).items;
    expect(jumpOf(old).rows).toEqual({});
    const odd = quote();
    (odd as { items: unknown }).items = "nothing";
    expect(jumpOf(odd).rows).toEqual({});
  });

  it("leaves the quotation and the box it was given exactly as they were", () => {
    const q = quote({ items: NICE_ITEMS });
    const details = quotePaperParts(q).details;
    const before = JSON.stringify([q, details]);
    quotePaperJump(q, details);
    expect(JSON.stringify([q, details])).toBe(before);
  });
});
