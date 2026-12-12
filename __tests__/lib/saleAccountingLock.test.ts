// @vitest-environment node
import { describe, it, expect } from "vitest";
import {
  ACCOUNTING_ONLY_SALE_MESSAGE,
  LOCKED_SALE_NOTICE,
  accountingDocHref,
  accountingDocLabel,
  accountingDocName,
  isCreditNoteSale,
  saleDeleteRefusal,
  saleEditRefusal,
} from "@/app/lib/saleAccountingLock";

const inv = { id: "inv-1", docType: "INV", docNo: "INV-2026-0001" };
const cn = { id: "cn-1", docType: "CN", docNo: "CN-2026-0002" };
const dn = { id: "dn-1", docType: "DN", docNo: "DN2026110001" };

describe("accountingDocLabel / accountingDocName", () => {
  it("names the document by its type", () => {
    expect(accountingDocLabel(inv)).toBe("ใบแจ้งหนี้");
    expect(accountingDocLabel(cn)).toBe("ใบลดหนี้");
    expect(accountingDocLabel(dn)).toBe("ใบเพิ่มหนี้");
    expect(accountingDocLabel({ id: "x", docType: "BN", docNo: "BN-1" })).toBe("เอกสารบัญชี");
  });

  it("puts the number after the label, and leaves it out (no double space) when there is none", () => {
    expect(accountingDocName(inv)).toBe("ใบแจ้งหนี้ INV-2026-0001");
    expect(accountingDocName({ ...inv, docNo: null })).toBe("ใบแจ้งหนี้");
    expect(accountingDocName({ ...cn, docNo: "" })).toBe("ใบลดหนี้");
    expect(accountingDocName(dn)).toBe("ใบเพิ่มหนี้ DN2026110001");
    expect(accountingDocName({ ...dn, docNo: null })).toBe("ใบเพิ่มหนี้");
  });
});

describe("accountingDocHref", () => {
  it("links an invoice, a credit note and a debit note to their own pages", () => {
    expect(accountingDocHref(inv)).toBe("/accounting/invoices/inv-1");
    expect(accountingDocHref(cn)).toBe("/accounting/credit-notes/cn-1");
    expect(accountingDocHref(dn)).toBe("/accounting/debit-notes/dn-1");
    expect(accountingDocHref({ ...dn, id: "a/b" })).toBe("/accounting/debit-notes/a%2Fb");
  });

  it("falls back to the accounting home for any other document, and encodes the id", () => {
    expect(accountingDocHref({ id: "b1", docType: "BN", docNo: null })).toBe("/accounting");
    expect(accountingDocHref({ id: "a/b", docType: "INV", docNo: null })).toBe("/accounting/invoices/a%2Fb");
  });
});

describe("isCreditNoteSale", () => {
  it("is a credit note by its document type, or by a negative total", () => {
    expect(isCreditNoteSale({ totalAmount: 100, accountingDoc: cn })).toBe(true);
    expect(isCreditNoteSale({ totalAmount: -500, accountingDoc: null })).toBe(true);
    expect(isCreditNoteSale({ totalAmount: "-500.00" as unknown as number })).toBe(true);
  });

  it("is not one for an invoice sale or a plain sale", () => {
    expect(isCreditNoteSale({ totalAmount: 100, accountingDoc: inv })).toBe(false);
    // A debit note's sale is positive: it raises sales, it is no reduction, and stays editable for costs and notes.
    expect(isCreditNoteSale({ totalAmount: 1000, accountingDoc: dn })).toBe(false);
    expect(isCreditNoteSale({ totalAmount: "1000.00" as unknown as number, accountingDoc: dn })).toBe(false);
    expect(isCreditNoteSale({ totalAmount: 0 })).toBe(false);
    expect(isCreditNoteSale({ totalAmount: "80000.00" as unknown as number })).toBe(false);
  });
});

describe("the refusals, in Thai", () => {
  it("a delete says where to cancel instead", () => {
    expect(saleDeleteRefusal(inv)).toBe(
      "ยอดขายนี้มาจากใบแจ้งหนี้ INV-2026-0001 — ลบจาก Dashboard ไม่ได้ ถ้าต้องการยกเลิก ให้ยกเลิกใบแจ้งหนี้ที่ระบบบัญชี"
    );
    expect(saleDeleteRefusal(cn)).toContain("ยกเลิกใบลดหนี้ที่ระบบบัญชี");
    expect(saleDeleteRefusal(dn)).toBe(
      "ยอดขายนี้มาจากใบเพิ่มหนี้ DN2026110001 — ลบจาก Dashboard ไม่ได้ ถ้าต้องการยกเลิก ให้ยกเลิกใบเพิ่มหนี้ที่ระบบบัญชี"
    );
    expect(saleDeleteRefusal({ id: "x", docType: "BN", docNo: null })).toBe(
      "ยอดขายนี้มาจากเอกสารบัญชี — ลบจาก Dashboard ไม่ได้ ถ้าต้องการยกเลิก ให้ยกเลิกเอกสารบัญชีที่ระบบบัญชี"
    );
  });

  it("an edit names the fields and what is still editable", () => {
    expect(saleEditRefusal(inv, ["ยอดรวม", "ลูกค้า"])).toBe(
      "ยอดขายนี้มาจากใบแจ้งหนี้ INV-2026-0001 — แก้ ยอดรวม / ลูกค้า จาก Dashboard ไม่ได้ ต้องแก้ที่ระบบบัญชี " +
        "(ต้นทุน หมายเหตุ เลขใบส่งของ การรับประกัน และ Serial ยังแก้ที่นี่ได้)"
    );
  });

  it("a hand-typed sale is refused while the module is on, and the banner text is fixed", () => {
    expect(ACCOUNTING_ONLY_SALE_MESSAGE).toBe("บันทึกยอดขายได้จากการออกใบแจ้งหนี้ในระบบบัญชีเท่านั้น (เมนู บัญชี › ใบแจ้งหนี้ › สร้างใบใหม่)");
    expect(LOCKED_SALE_NOTICE).toBe(
      "ยอดเงิน วันที่ขาย ลูกค้า เซลล์ สินค้า และเลขเอกสาร แก้ได้ที่ระบบบัญชีเท่านั้น — ที่นี่แก้ได้เฉพาะ ต้นทุน หมายเหตุ เลขใบส่งของ การรับประกัน และ Serial"
    );
  });
});
