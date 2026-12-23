// @vitest-environment node
/**
 * The Excel list that goes with the 30-day notice (lib/accounting/retentionSheets.ts, Q7.2): everything that will be
 * deleted, as three sheets — the documents, their lines, the money received against them. Pure: rows in, sheets out.
 * Money is satang in and baht out, as numbers, and listed in `moneyColumns` so Excel shows #,##0.00 and still adds it up.
 */
import { describe, it, expect } from "vitest";
import {
  retentionFileName,
  retentionSheets,
  type RetentionSheetDoc,
  type RetentionSheetLine,
  type RetentionSheetPayment,
  type RetentionSheetsInput,
} from "@/app/lib/accounting/retentionSheets";
import type { RetentionDoc, RetentionSet } from "@/app/lib/accounting/retentionRules";

const DOC_HEADERS = [
  "ชุดที่", "วันที่จะลบ", "ประเภทเอกสาร", "เลขที่", "สถานะ", "วันที่เอกสาร", "ลูกค้า", "เลขประจำตัวผู้เสียภาษี", "สาขา",
  "PO ลูกค้า", "โปรเจค", "มูลค่าก่อนภาษี", "ภาษีมูลค่าเพิ่ม", "ยอดรวม", "รับชำระแล้ว", "เหตุผลที่ยกเลิก",
];
const LINE_HEADERS = [
  "ชุดที่", "เลขที่เอกสาร", "ลำดับ", "สินค้า/บริการ", "รายละเอียด", "จำนวน", "หน่วย", "ราคาต่อหน่วย", "ส่วนลด", "จำนวนเงิน", "หมายเลขเครื่อง",
];
const PAY_HEADERS = [
  "ชุดที่", "เอกสาร", "ใบเสร็จ", "ใบวางบิล", "วันที่รับ", "วิธีรับ", "จำนวนเงิน", "หัก ณ ที่จ่าย", "ค่าธรรมเนียม", "หมายเหตุ", "สถานะ",
];

// What the rules know of a document (7.1) …
const ruleDoc = (id: string, over: Partial<RetentionDoc> = {}): RetentionDoc => ({
  id, docType: "INV", docNo: `INV-${id}`, status: "issued", issueDate: "2026-03-05", customerPoNo: "", buyerName: "บริษัท เอ จำกัด",
  totalSatang: 107000, relatedDocId: null, salesOrderId: null, salesRecordId: null, ...over,
});
// … and in full (what the notice reads).
const fullDoc = (id: string, over: Partial<RetentionSheetDoc> = {}): RetentionSheetDoc => ({
  id, docType: "INV", docNo: `INV-${id}`, status: "issued", isTaxInvoice: true, issueDate: "2026-03-05", buyerName: "บริษัท เอ จำกัด",
  buyerTaxId: "0105512345678", buyerBranch: "00000", customerPoNo: "", projectName: "", vatBaseSatang: 100000, vatSatang: 7000,
  totalSatang: 107000, paidSatang: 0, voidReason: null, ...over,
});
const set = (docs: RetentionDoc[], dueDate = "2033-01-01"): RetentionSet => {
  const documentIds = docs.map((d) => d.id).sort();
  return { key: documentIds[0], documentIds, documents: docs, newestDate: "2026-03-05", dueDate };
};
const line = (documentId: string, sortOrder: number, over: Partial<RetentionSheetLine> = {}): RetentionSheetLine => ({
  documentId, sortOrder, name: `สินค้า ${sortOrder}`, description: "", qty: 1, unit: "เครื่อง", unitPriceSatang: 100000, discountSatang: 0,
  amountSatang: 100000, serials: "", ...over,
});
const pay = (documentId: string | null, over: Partial<RetentionSheetPayment> = {}): RetentionSheetPayment => ({
  id: `pay-${documentId}`, documentId, receiptId: null, billingNoteId: null, paidDate: "2026-04-01", method: "transfer", amountSatang: 107000, whtSatang: 0,
  feeSatang: 0, note: "", voidedAt: null, ...over,
});

const input = (over: Partial<RetentionSheetsInput> = {}): RetentionSheetsInput => ({
  sets: [set([ruleDoc("a1")])],
  deleteOn: "2033-01-01",
  documents: [fullDoc("a1")],
  lines: [],
  payments: [],
  ...over,
});

describe("retentionSheets: the three sheets", () => {
  it("is เอกสาร, รายการสินค้า, รับชำระ — in that order — each with its columns in order", () => {
    const sheets = retentionSheets(
      input({ lines: [line("a1", 1)], payments: [pay("a1")] })
    );
    expect(sheets.map((s) => s.name)).toEqual(["เอกสาร", "รายการสินค้า", "รับชำระ"]);
    expect(Object.keys(sheets[0].rows[0])).toEqual(DOC_HEADERS);
    expect(Object.keys(sheets[1].rows[0])).toEqual(LINE_HEADERS);
    expect(Object.keys(sheets[2].rows[0])).toEqual(PAY_HEADERS);
  });

  it("each sheet has a heading that says what it is and when the delete happens", () => {
    const sheets = retentionSheets(input({ lines: [line("a1", 1)], payments: [pay("a1")], deleteOn: "2033-01-01" }));
    const subjects = ["เอกสาร", "รายการสินค้า", "รับชำระ"];
    sheets.forEach((s, i) => {
      expect(s.title, s.name).toBeDefined();
      const heading = (s.title ?? []).join("\n");
      expect(heading, s.name).toContain(subjects[i]);
      expect(heading, s.name).toContain("1 ม.ค. 2033");
    });
  });

  it("lists the money columns of each sheet, so Excel shows #,##0.00 and still adds them up", () => {
    const [docs, lines, pays] = retentionSheets(input({ lines: [line("a1", 1)], payments: [pay("a1")] }));
    expect(docs.moneyColumns).toEqual(["มูลค่าก่อนภาษี", "ภาษีมูลค่าเพิ่ม", "ยอดรวม", "รับชำระแล้ว"]);
    expect(lines.moneyColumns).toEqual(["ราคาต่อหน่วย", "ส่วนลด", "จำนวนเงิน"]);
    expect(pays.moneyColumns).toEqual(["จำนวนเงิน", "หัก ณ ที่จ่าย", "ค่าธรรมเนียม"]);
  });

  it("an empty list of payments is an empty sheet (the writer puts its own 'no data' row in)", () => {
    const [, lines, pays] = retentionSheets(input());
    expect(lines.rows).toEqual([]);
    expect(pays.rows).toEqual([]);
  });
});

describe("retentionSheets: เอกสาร", () => {
  it("numbers the sets 1..N in the order given, and lists each set's members in the set's own order", () => {
    // The set's members come sorted by date, then number; `documents` (the full rows) arrive in any order.
    const first = set([ruleDoc("b1", { docNo: "INV-B1", issueDate: "2026-01-10" }), ruleDoc("b2", { docNo: "RE-B2", docType: "RE", issueDate: "2026-02-01" })]);
    const second = set([ruleDoc("a1", { docNo: "INV-A1" })]);
    const sheets = retentionSheets(
      input({
        sets: [first, second],
        documents: [fullDoc("a1", { docNo: "INV-A1" }), fullDoc("b2", { docNo: "RE-B2", docType: "RE", issueDate: "2026-02-01" }), fullDoc("b1", { docNo: "INV-B1", issueDate: "2026-01-10" })],
      })
    );
    const rows = sheets[0].rows;
    expect(rows.map((r) => [r["ชุดที่"], r["เลขที่"]])).toEqual([
      [1, "INV-B1"],
      [1, "RE-B2"],
      [2, "INV-A1"],
    ]);
    expect(rows.every((r) => r["วันที่จะลบ"] === "1 ม.ค. 2033")).toBe(true);
  });

  it("writes money as baht NUMBERS (satang / 100), never as text", () => {
    const [docs] = retentionSheets(input({ documents: [fullDoc("a1", { vatBaseSatang: 100050, vatSatang: 7004, totalSatang: 107054, paidSatang: 5 })] }));
    const row = docs.rows[0];
    expect(row["มูลค่าก่อนภาษี"]).toBe(1000.5);
    expect(row["ภาษีมูลค่าเพิ่ม"]).toBe(70.04);
    expect(row["ยอดรวม"]).toBe(1070.54);
    expect(row["รับชำระแล้ว"]).toBe(0.05);
  });

  it("names the document the way it is printed: a tax invoice, a receipt, a billing note, a credit note, a debit note", () => {
    const docs = [
      ["INV", true, "ใบแจ้งหนี้/ใบกำกับภาษี"],
      ["INV", false, "ใบแจ้งหนี้"],
      ["RE", true, "ใบเสร็จรับเงิน/ใบกำกับภาษี"],
      ["BN", false, "ใบวางบิล"],
      ["CN", true, "ใบลดหนี้"],
      ["DN", true, "ใบเพิ่มหนี้"],
    ] as const;
    const sheets = retentionSheets(
      input({
        sets: [set(docs.map(([t], i) => ruleDoc(`d${i}`, { docType: t })))],
        documents: docs.map(([t, tax], i) => fullDoc(`d${i}`, { docType: t, isTaxInvoice: tax })),
      })
    );
    // Same date and number order: the set lists them by number, so read them back by their number.
    const byNo = new Map(sheets[0].rows.map((r) => [r["เลขที่"], r["ประเภทเอกสาร"]]));
    docs.forEach(([, , label], i) => expect(byNo.get(`INV-d${i}`), label).toBe(label));
  });

  it("a customer PO is 'PO ลูกค้า', and its number is the customer's own", () => {
    const [docs] = retentionSheets(
      input({
        sets: [set([ruleDoc("so1", { docType: "SO", docNo: "SO2026030001", customerPoNo: "PO-998" })])],
        documents: [fullDoc("so1", { docType: "SO", docNo: "SO2026030001", customerPoNo: "PO-998", isTaxInvoice: false })],
      })
    );
    expect(docs.rows[0]["ประเภทเอกสาร"]).toBe("PO ลูกค้า");
    expect(docs.rows[0]["เลขที่"]).toBe("PO-998");
    expect(docs.rows[0]["PO ลูกค้า"]).toBe("PO-998");
  });

  it("a draft without a number says (ร่าง); a void says ยกเลิกแล้ว with its reason; an issued document says ออกแล้ว and no reason", () => {
    const [docs] = retentionSheets(
      input({
        sets: [
          set([
            ruleDoc("d1", { docNo: null, status: "draft", issueDate: "2026-01-01" }),
            ruleDoc("v1", { docNo: "INV-V1", status: "void", issueDate: "2026-02-01" }),
            ruleDoc("i1", { docNo: "INV-I1", status: "issued", issueDate: "2026-03-01" }),
          ]),
        ],
        documents: [
          fullDoc("d1", { docNo: null, status: "draft", issueDate: "2026-01-01" }),
          fullDoc("v1", { docNo: "INV-V1", status: "void", issueDate: "2026-02-01", voidReason: "ออกผิดลูกค้า" }),
          // A reason left on a row that is not void is not shown as one.
          fullDoc("i1", { docNo: "INV-I1", status: "issued", issueDate: "2026-03-01", voidReason: "ค้างจากของเก่า" }),
        ],
      })
    );
    const [draft, voided, issued] = docs.rows;
    expect([draft["เลขที่"], draft["สถานะ"], draft["เหตุผลที่ยกเลิก"]]).toEqual(["(ร่าง)", "ร่าง", ""]);
    expect([voided["เลขที่"], voided["สถานะ"], voided["เหตุผลที่ยกเลิก"]]).toEqual(["INV-V1", "ยกเลิกแล้ว", "ออกผิดลูกค้า"]);
    expect([issued["เลขที่"], issued["สถานะ"], issued["เหตุผลที่ยกเลิก"]]).toEqual(["INV-I1", "ออกแล้ว", ""]);
  });

  it("shows the customer, the tax id grouped as printed, the branch, the project and the document date", () => {
    const [docs] = retentionSheets(
      input({
        documents: [fullDoc("a1", { buyerName: "บริษัท ซี จำกัด", buyerTaxId: "0105512345678", buyerBranch: "00001", projectName: "งานโรงงาน 2", customerPoNo: "PO-7", issueDate: "2026-12-31" })],
        sets: [set([ruleDoc("a1", { issueDate: "2026-12-31" })])],
      })
    );
    const row = docs.rows[0];
    expect(row["ลูกค้า"]).toBe("บริษัท ซี จำกัด");
    expect(row["เลขประจำตัวผู้เสียภาษี"]).toBe("0-1055-12345-67-8");
    expect(row["สาขา"]).toBe("สาขาที่ 00001");
    expect(row["โปรเจค"]).toBe("งานโรงงาน 2");
    expect(row["PO ลูกค้า"]).toBe("PO-7");
    expect(row["วันที่เอกสาร"]).toBe("31 ธ.ค. 2026");
  });

  it("a document whose full row could not be read is still listed, from what the rules know — never dropped", () => {
    const [docs] = retentionSheets(
      input({
        sets: [set([ruleDoc("gone", { docNo: "INV-GONE", buyerName: "ลูกค้าที่หายไป", totalSatang: 50000 })])],
        documents: [],
      })
    );
    expect(docs.rows).toHaveLength(1);
    expect(docs.rows[0]["เลขที่"]).toBe("INV-GONE");
    expect(docs.rows[0]["ลูกค้า"]).toBe("ลูกค้าที่หายไป");
    expect(docs.rows[0]["ยอดรวม"]).toBe(500);
    expect(docs.rows[0]["ชุดที่"]).toBe(1);
  });
});

describe("retentionSheets: รายการสินค้า", () => {
  it("one row per line, document by document in the order of the first sheet, each document's lines by sortOrder", () => {
    const sheets = retentionSheets(
      input({
        sets: [set([ruleDoc("a1", { docNo: "INV-A1", issueDate: "2026-01-01" })]), set([ruleDoc("b1", { docNo: "INV-B1" })])],
        documents: [fullDoc("a1", { docNo: "INV-A1", issueDate: "2026-01-01" }), fullDoc("b1", { docNo: "INV-B1" })],
        // The lines come from the database in no particular order.
        lines: [line("b1", 0, { name: "B ตัวแรก" }), line("a1", 2, { name: "A ตัวที่สอง" }), line("a1", 1, { name: "A ตัวแรก" })],
      })
    );
    expect(sheets[1].rows.map((r) => [r["ชุดที่"], r["เลขที่เอกสาร"], r["ลำดับ"], r["สินค้า/บริการ"]])).toEqual([
      [1, "INV-A1", 1, "A ตัวแรก"],
      [1, "INV-A1", 2, "A ตัวที่สอง"],
      [2, "INV-B1", 1, "B ตัวแรก"],
    ]);
  });

  it("maps every column: quantity as a number, money as baht, the machine numbers", () => {
    const [, lines] = retentionSheets(
      input({
        lines: [line("a1", 0, { name: "เครื่องชั่ง", description: "รุ่น X", qty: 2.5, unit: "เครื่อง", unitPriceSatang: 123456, discountSatang: 1000, amountSatang: 307640, serials: "SN1, SN2" })],
      })
    );
    expect(lines.rows[0]).toEqual({
      "ชุดที่": 1,
      "เลขที่เอกสาร": "INV-a1",
      "ลำดับ": 1,
      "สินค้า/บริการ": "เครื่องชั่ง",
      "รายละเอียด": "รุ่น X",
      "จำนวน": 2.5,
      "หน่วย": "เครื่อง",
      "ราคาต่อหน่วย": 1234.56,
      "ส่วนลด": 10,
      "จำนวนเงิน": 3076.4,
      "หมายเลขเครื่อง": "SN1, SN2",
    });
  });

  it("a line of a document that is not in the notice is not listed", () => {
    const [, lines] = retentionSheets(input({ lines: [line("a1", 0), line("stranger", 0)] }));
    expect(lines.rows).toHaveLength(1);
  });
});

describe("retentionSheets: รับชำระ", () => {
  it("lists the payment rows that name a document of the notice, by paid date, with the set and the numbers looked up", () => {
    const sheets = retentionSheets(
      input({
        sets: [
          set([
            ruleDoc("inv", { docNo: "INV-1" }),
            ruleDoc("rec", { docType: "RE", docNo: "RE-1" }),
            ruleDoc("bn", { docType: "BN", docNo: "BN-1" }),
          ]),
        ],
        documents: [fullDoc("inv", { docNo: "INV-1" }), fullDoc("rec", { docType: "RE", docNo: "RE-1" }), fullDoc("bn", { docType: "BN", docNo: "BN-1" })],
        payments: [
          pay("inv", { id: "p2", paidDate: "2026-05-10", receiptId: "rec", billingNoteId: "bn", amountSatang: 50000, whtSatang: 1500, feeSatang: 30, note: "งวดสอง", method: "cash" }),
          pay("inv", { id: "p1", paidDate: "2026-04-01", receiptId: null, billingNoteId: null, amountSatang: 57000, note: "งวดแรก" }),
          // Names nothing of this notice.
          pay("elsewhere", { id: "p3", paidDate: "2026-01-01" }),
        ],
      })
    );
    const rows = sheets[2].rows;
    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual({
      "ชุดที่": 1, "เอกสาร": "INV-1", "ใบเสร็จ": "", "ใบวางบิล": "", "วันที่รับ": "1 เม.ย. 2026", "วิธีรับ": "โอนเงิน",
      "จำนวนเงิน": 570, "หัก ณ ที่จ่าย": 0, "ค่าธรรมเนียม": 0, "หมายเหตุ": "งวดแรก", "สถานะ": "",
    });
    expect(rows[1]).toEqual({
      "ชุดที่": 1, "เอกสาร": "INV-1", "ใบเสร็จ": "RE-1", "ใบวางบิล": "BN-1", "วันที่รับ": "10 พ.ค. 2026", "วิธีรับ": "เงินสด",
      "จำนวนเงิน": 500, "หัก ณ ที่จ่าย": 15, "ค่าธรรมเนียม": 0.3, "หมายเหตุ": "งวดสอง", "สถานะ": "",
    });
  });

  it("a voided payment stays on the list, marked ยกเลิกแล้ว", () => {
    const [, , pays] = retentionSheets(input({ payments: [pay("a1", { voidedAt: "2026-04-02T03:00:00.000Z" }), pay("a1", { id: "ok", paidDate: "2026-04-05" })] }));
    expect(pays.rows.map((r) => r["สถานะ"])).toEqual(["ยกเลิกแล้ว", ""]);
  });

  it("a payment that names the document only through its receipt or its billing note is still this set's", () => {
    const [, , pays] = retentionSheets(
      input({
        sets: [set([ruleDoc("a1"), ruleDoc("r1", { docType: "RE", docNo: "RE-R1" })]), set([ruleDoc("z9")])],
        documents: [fullDoc("a1"), fullDoc("r1", { docType: "RE", docNo: "RE-R1" }), fullDoc("z9")],
        payments: [pay("outside-the-notice", { receiptId: "r1" })],
      })
    );
    expect(pays.rows).toHaveLength(1);
    expect(pays.rows[0]["ชุดที่"]).toBe(1);
    expect(pays.rows[0]["ใบเสร็จ"]).toBe("RE-R1");
    // The document it names is not part of the notice, so there is no number to show.
    expect(pays.rows[0]["เอกสาร"]).toBe("");
  });

  it("an unknown way of receiving is shown as it was stored", () => {
    const [, , pays] = retentionSheets(input({ payments: [pay("a1", { method: "bitcoin" })] }));
    expect(pays.rows[0]["วิธีรับ"]).toBe("bitcoin");
  });
});

describe("retentionFileName", () => {
  it("names the file after the day the delete happens", () => {
    expect(retentionFileName("2033-01-01")).toBe("เอกสารบัญชีครบ6ปี-ลบวันที่-2033-01-01.xlsx");
  });
});
