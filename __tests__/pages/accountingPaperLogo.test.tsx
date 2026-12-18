/**
 * The company logo on every paper the accounting module prints — invoice / tax invoice, receipt, billing note, credit note,
 * debit note. Since the owner's word of 2026-12-18 ("เอกสารทางบัญชีทั้งหมดให้ย้าย logo บริษัทไปข้างบนชื่อบริษัทเรา เหมือนกับใบเสนอราคา")
 * it is the new PROFINLAB logo (`BUILTIN_LOGO_URL`, fixed — it does NOT follow the quotation-logo library's default) stacked ABOVE
 * our company's name, exactly as the quotation, the purchase order and the job sheet have it. (Before, from 2026-11-20 to 2026-12-17,
 * it was the website's small logo BESIDE the name.) The commission payout paper has its own test (accountingCommissionPayoutPaper).
 */
import type { ReactElement } from "react";
import { render, cleanup } from "@testing-library/react";
import { describe, it, expect, afterEach } from "vitest";
import InvoicePaper from "@/app/accounting/invoices/InvoicePaper";
import ReceiptPaper from "@/app/accounting/receipts/ReceiptPaper";
import BillingNotePaper from "@/app/accounting/billing-notes/BillingNotePaper";
import CreditNotePaper from "@/app/accounting/credit-notes/CreditNotePaper";
import DebitNotePaper from "@/app/accounting/debit-notes/DebitNotePaper";
import { SELLER_LOGO_SRC } from "@/app/accounting/SellerLogo";
import { BUILTIN_LOGO_URL } from "@/app/lib/quotationLogo";

const SELLER = { name: "บริษัท โปรฟิน แล็บ จำกัด", address: "93 นนทบุรี", taxId: "0107537000114", branchCode: "00000", phone: "", email: "" };
const BUYER = { buyerName: "บริษัท เอ จำกัด", buyerAddress: "1 ถนนงามวงศ์วาน", buyerTaxId: "0107537000114", buyerBranch: "00000" };
const GOODS = { lineType: "goods" as const, productId: "", name: "ปั๊มน้ำ", qty: 1, unit: "ชิ้น", unitPriceSatang: 100000, discountSatang: 0, isMachine: false, serials: "", warrantyMonths: null, amountSatang: 100000 };

afterEach(cleanup);

/** Each paper: the prefix of its test ids (`<prefix>-copy-original`, `<prefix>-seller-name`) and how it is drawn. */
const PAPERS: { name: string; prefix: string; element: () => ReactElement }[] = [
  {
    name: "an invoice / tax invoice",
    prefix: "invoice",
    element: () => (
      <InvoicePaper
        printable
        seller={SELLER}
        doc={{
          docNo: "INV2026110009", isTaxInvoice: true, issueDate: "2026-11-19", dueDate: null, creditDays: 0, ...BUYER,
          projectName: "", note: "", priceMode: "exclusive", vatRate: 7,
          subtotalSatang: 100000, discountSatang: 0, depositSatang: 0, vatBaseSatang: 100000, vatSatang: 7000, totalSatang: 107000,
          lines: [GOODS],
        }}
      />
    ),
  },
  {
    name: "a receipt",
    prefix: "receipt",
    element: () => (
      <ReceiptPaper
        seller={SELLER}
        payment={null}
        pays={[]}
        doc={{
          docNo: "RE2026110006", status: "issued", isTaxInvoice: true, issueDate: "2026-11-12", ...BUYER,
          customerPoNo: "", projectName: "", vatRate: 7, vatBaseSatang: 46729, vatSatang: 3271, totalSatang: 50000,
        }}
      />
    ),
  },
  {
    name: "a billing note",
    prefix: "billing",
    element: () => (
      <BillingNotePaper
        seller={SELLER}
        invoices={[{ id: "i1", docNo: "INV2026110001", issueDate: "2026-11-01", priceMode: "exclusive", vatRate: 7, discountSatang: 0, depositSatang: 0, vatBaseSatang: 100000, vatSatang: 7000, totalSatang: 107000, creditedSatang: 0, billedSatang: 107000, serviceBaseSatang: 0, lines: [{ lineType: "goods", name: "ปั๊มน้ำ", qty: 1, unit: "ชิ้น", unitPriceSatang: 100000, discountSatang: 0 }] }]}
        doc={{ docNo: "BN2026110001", status: "issued", issueDate: "2026-11-20", dueDate: "2026-12-01", creditDays: 11, ...BUYER, note: "", salespersonName: "" }}
        whtPercent={0}
      />
    ),
  },
  {
    name: "a credit note",
    prefix: "credit",
    element: () => (
      <CreditNotePaper
        seller={SELLER}
        invoice={{ docNo: "INV2026110001", issueDate: "2026-11-01", creditDays: 30 }}
        doc={{
          docNo: "CN2026110001", status: "issued", isTaxInvoice: true, issueDate: "2026-11-20", ...BUYER, projectName: "",
          priceMode: "exclusive", vatRate: 7, refValueSatang: 100000, discountSatang: 0, vatBaseSatang: 10000, vatSatang: 700, totalSatang: 10700, note: "", remark: "",
          lines: [{ ...GOODS, name: "ส่วนลดเพิ่ม", unit: "รายการ", unitPriceSatang: 10000, amountSatang: 10000 }],
        }}
      />
    ),
  },
  {
    name: "a debit note",
    prefix: "debit",
    element: () => (
      <DebitNotePaper
        seller={SELLER}
        invoice={{ docNo: "INV2026110001", issueDate: "2026-11-01", creditDays: 30 }}
        doc={{
          docNo: "DN2026110001", status: "issued", isTaxInvoice: true, issueDate: "2026-11-20", ...BUYER, projectName: "",
          priceMode: "exclusive", vatRate: 7, refValueSatang: 100000, discountSatang: 0, vatBaseSatang: 10000, vatSatang: 700, totalSatang: 10700, note: "", remark: "",
          lines: [{ ...GOODS, name: "ค่าขนส่งเพิ่ม", unit: "รายการ", unitPriceSatang: 10000, amountSatang: 10000 }],
        }}
      />
    ),
  },
];

const COPIES = ["original", "duplicate"] as const;

describe("the company logo on the accounting papers (the owner, 2026-12-18: ABOVE our name, as on the quotation)", () => {
  describe.each(PAPERS)("$name", ({ prefix, element }) => {
    const copy = (kind: (typeof COPIES)[number]) => document.querySelector(`[data-testid="${prefix}-copy-${kind}"]`) as HTMLElement;

    it("every copy — the original and the copy — has exactly ONE `img.bn-logo-above`: the built-in PROFINLAB logo, alt 'โลโก้บริษัท'", () => {
      render(element());
      for (const kind of COPIES) {
        expect(copy(kind), kind).not.toBeNull();
        const logos = copy(kind).querySelectorAll("img.bn-logo-above");
        expect(logos, kind).toHaveLength(1);
        expect(logos[0], kind).toHaveAttribute("src", BUILTIN_LOGO_URL);
        expect(logos[0], kind).toHaveAttribute("alt", "โลโก้บริษัท");
        // It is the only logo on the sheet: no second picture beside the name.
        expect(copy(kind).querySelectorAll('img[alt="โลโก้บริษัท"]'), kind).toHaveLength(1);
      }
    });

    it("it is STACKED over our name, not beside it: before the name in the document, the column's own child, no flex row around it", () => {
      render(element());
      for (const kind of COPIES) {
        const logo = copy(kind).querySelector("img.bn-logo-above") as HTMLImageElement;
        const name = copy(kind).querySelector(`[data-testid="${prefix}-seller-name"]`) as HTMLElement;
        expect(name, kind).not.toBeNull();
        // DOCUMENT_POSITION_FOLLOWING: the name comes after the logo.
        expect(logo.compareDocumentPosition(name) & Node.DOCUMENT_POSITION_FOLLOWING, kind).toBeTruthy();
        // Straight in the heading's left column, with the block that holds the name as the very next element.
        expect(logo.parentElement, kind).toHaveClass("bn-head-left");
        expect(logo.nextElementSibling!.contains(name), kind).toBe(true);
        // The old beside-the-name layout was a `flex` row around the logo and the name: there is none now.
        expect(logo.closest(".flex"), kind).toBeNull();
        expect(name.closest(".flex"), kind).toBeNull();
        expect(copy(kind).querySelector(".bn-head-left .flex"), kind).toBeNull();
      }
    });

    it("the website's small logo is nowhere on the paper", () => {
      const { container } = render(element());
      expect(document.querySelector(`img[src="${SELLER_LOGO_SRC}"]`)).toBeNull();
      expect(document.querySelector('img[src="/images/profin-logo-3.png"]')).toBeNull();
      expect(container.innerHTML).not.toContain("profin-logo-3");
    });
  });

  it("the logo is the built-in PROFINLAB file, fixed (it does not follow the quotation-logo library's default)", () => {
    expect(BUILTIN_LOGO_URL).toBe("/images/profinlab-logo-wordmark.png");
  });

  it("SELLER_LOGO_SRC is still the website's own logo file — SheetPaper's fallback when a paper passes no `logoAbove`, which no paper does any more", () => {
    expect(SELLER_LOGO_SRC).toBe("/images/profin-logo-3.png");
  });
});
