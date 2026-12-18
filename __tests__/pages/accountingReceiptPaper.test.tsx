/**
 * The receipt paper (receipts/ReceiptPaper.tsx) in the owner's FlowAccount receipt style (2026-12-10) — green, on the shared
 * A4 SheetPaper like the billing note's and the invoice's: the title ใบเสร็จรับเงิน / ใบเสร็จรับเงิน/ใบกำกับภาษี, one print =
 * ต้นฉบับ then สำเนา (the copy's small triangle at the bottom right), the details box (เลขที่, วันที่, ผู้ขาย) with ชื่องาน under
 * it, a table of the DOCUMENTS the receipt pays (an invoice, the invoices of a billing note, or a customer PO for a deposit)
 * with detail lines under each, the totals, the amount in words, the note, the payment row (การชำระเงินจะสมบูรณ์เมื่อ… —
 * four boxes and ธนาคาร / เลขที่ / วันที่ / จำนวนเงิน) pinned above the signatures, and the two signature pairs.
 *
 * The figures themselves are guarded in lib/accountingReceiptPaperTotals.test.ts; the sheet machinery (the documents'
 * table, the text rows, the closing block) in accountingSheetPaper.test.tsx. Here: the paper as it reads.
 */
import { createRef } from "react";
import { render, within, cleanup } from "@testing-library/react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import ReceiptPaper, { RECEIPT_OUR_SIGN_ROLE, type ReceiptPaperDocument, type ReceiptPaperPayment } from "@/app/accounting/receipts/ReceiptPaper";
import type { SheetPaperHandle } from "@/app/accounting/SheetPaper";
import { measureBillingPaper } from "@/app/accounting/billing-notes/measureBillingPaper";
import { BILLING_PAPER_CSS, BILLING_PURPLE, INVOICE_BLUE, RECEIPT_GREEN, RECEIPT_PAY } from "@/app/accounting/billing-notes/billingPaperStyle";
import { PAPER_PRINT_CSS } from "@/app/accounting/paperPrint";
import type { ReceiptPaysRef } from "@/app/lib/accounting/receiptPaperTotals";
import { BILLING_SHEET, billingBodyLimits } from "@/app/lib/accounting/billingPages";
import { BUILTIN_LOGO_URL } from "@/app/lib/quotationLogo";
import { describeOurSignature } from "../helpers/ourSignatureOnPaper";

// jsdom has no layout: without a measure the paper is one sheet per copy.
vi.mock("@/app/accounting/billing-notes/measureBillingPaper", () => ({ measureBillingPaper: vi.fn(() => null) }));
const measure = vi.mocked(measureBillingPaper);

const GREEN = "#56af31";
const GREEN_RGB = "rgb(86, 175, 49)";

const SELLER = { name: "บริษัท โปรฟิน แล็บสเกล จำกัด", address: "93 ซอยงามวงศ์วาน 27 อำเภอเมืองนนทบุรี จังหวัดนนทบุรี 11000", taxId: "0125569024424", branchCode: "00000", phone: "0620129895", email: "" };

/** The sample's invoice: 2 × 15,000.00 + 7% VAT = 32,100.00, 30 days credit. */
const PAY: ReceiptPaysRef = {
  id: "inv1", docType: "INV", docNo: "INV202612080001", customerPoNo: "", issueDate: "2026-12-08", dueDate: "2027-01-07", vatRate: 7,
  totalSatang: 3_210_000, amountSatang: 3_210_000, whtSatang: 0, lines: [{ name: "เครื่อง Thickness", qty: 2, unit: "เครื่อง" }],
};

/** …received in full: a plain receipt (the invoice was the tax invoice). */
const DOC: ReceiptPaperDocument = {
  docNo: "RE202612100001", status: "issued", isTaxInvoice: false, issueDate: "2026-12-10",
  buyerName: "คุณสมใจ", buyerAddress: "157,159 ซอยเอกชัย 85 แขวงท่าข้าม เขตบางขุนเทียน กรุงเทพมหานคร 10150", buyerTaxId: "0105551132071", buyerBranch: "",
  customerPoNo: "", projectName: "เทสโปรเจค (เทสรายละเอียด )", note: "",
  vatRate: 7, vatBaseSatang: 3_000_000, vatSatang: 210_000, totalSatang: 3_210_000,
};

const PAYMENT: ReceiptPaperPayment = {
  paidDate: "2026-12-10", method: "transfer", bankLabel: "กสิกรไทย 123-4-56789-0", bankName: "กสิกรไทย", accountNo: "123-4-56789-0",
  amountSatang: 3_210_000, whtPercent: 0, whtSatang: 0, note: "",
};

type PaperProps = Partial<Omit<Parameters<typeof ReceiptPaper>[0], "doc" | "payment">> & { doc?: Partial<ReceiptPaperDocument>; payment?: Partial<ReceiptPaperPayment> | null };
function paper({ doc, payment, ...rest }: PaperProps = {}) {
  return (
    <ReceiptPaper
      seller={SELLER}
      pays={[PAY]}
      salespersonName="Pumin Lomwong"
      {...rest}
      doc={{ ...DOC, ...doc }}
      payment={payment === null ? null : { ...PAYMENT, ...payment }}
    />
  );
}

beforeEach(() => measure.mockReturnValue(null));
afterEach(cleanup);

const original = () => within(document.querySelector('[data-testid="receipt-copy-original"]') as HTMLElement);
const duplicate = () => within(document.querySelector('[data-testid="receipt-copy-duplicate"]') as HTMLElement);
const detail = (label: string) => original().getByText(label, { selector: "dt" }).nextElementSibling as HTMLElement;
/** A label of the totals box (the table's head has its own ยอดชำระ). */
const totalsLabel = (label: string, scope = original()) => within(scope.getByTestId("receipt-paper-totals")).getByText(label);
const totalOf = (label: string) => (totalsLabel(label).closest("[data-row]")!.querySelector("[data-amount]") as HTMLElement).textContent;
const docRows = (scope = original()) => [...scope.getByTestId("receipt-paper-docs").querySelectorAll("tbody tr")] as HTMLElement[];
const cellsOf = (tr: Element) => [...tr.querySelectorAll("td")].map((td) => td.textContent);

/** The payment row: which boxes are ticked, and the four values. */
function paymentRow(scope = original()) {
  const block = scope.getByTestId("receipt-closing-block");
  const boxes = Object.fromEntries(["cash", "cheque", "transfer", "card"].map((k) => [k, block.querySelector(`[data-testid="receipt-pay-box-${k}"]`) as HTMLElement]));
  const ticked = Object.entries(boxes).filter(([, el]) => el.getAttribute("data-checked") === "true").map(([k]) => k);
  const field = (k: string) => (block.querySelector(`[data-testid="receipt-pay-field-${k}"]`) as HTMLElement).textContent;
  return { block, boxes, ticked, bank: field("bank"), no: field("no"), date: field("date"), amount: field("amount") };
}

describe("the title and the copy words", () => {
  it("not the tax invoice: ใบเสร็จรับเงิน, large — with ต้นฉบับ on the original and สำเนา on the copy", () => {
    render(paper());
    for (const copy of [original(), duplicate()]) {
      const title = copy.getByText("ใบเสร็จรับเงิน", { selector: ".bn-title" });
      expect(title.className).not.toContain("bn-title-small");
    }
    expect(original().getByTestId("receipt-copy-label")).toHaveTextContent(/^ต้นฉบับ$/);
    expect(duplicate().getByTestId("receipt-copy-label")).toHaveTextContent(/^สำเนา$/);
    expect(document.querySelector('[data-testid="receipt-copy-original"]')!.textContent).not.toContain("สำเนา");
    expect(document.querySelector('[data-testid="receipt-copy-duplicate"]')!.textContent).not.toContain("ต้นฉบับ");
    expect(original().queryByText(/ใบกำกับภาษี/)).toBeNull();
  });

  it("the tax invoice: ใบเสร็จรับเงิน/ใบกำกับภาษี (no spaces round the /) — and 'ต้นฉบับ (เอกสารออกเป็นชุด)' / 'สำเนา (เอกสารออกเป็นชุด)' like the invoice's", () => {
    render(paper({ doc: { isTaxInvoice: true } }));
    expect(original().getByText("ใบเสร็จรับเงิน/ใบกำกับภาษี", { selector: ".bn-title" })).toBeInTheDocument();
    expect(duplicate().getByText("ใบเสร็จรับเงิน/ใบกำกับภาษี", { selector: ".bn-title" })).toBeInTheDocument();
    expect(original().getByTestId("receipt-copy-label")).toHaveTextContent("ต้นฉบับ (เอกสารออกเป็นชุด)");
    expect(duplicate().getByTestId("receipt-copy-label")).toHaveTextContent("สำเนา (เอกสารออกเป็นชุด)");
  });
});

describe("a printable paper: ต้นฉบับ then สำเนา, in the green", () => {
  it("is the print root, with an original and a copy and the print stylesheet — one root, as the other papers", () => {
    const { container } = render(paper());
    const root = container.querySelector('[data-testid="receipt-paper"]')!;
    expect(root.hasAttribute("data-print-root")).toBe(true);
    expect(container.querySelectorAll("[data-print-root]")).toHaveLength(1);
    expect(container.querySelector('[data-testid="receipt-copy-original"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="receipt-copy-duplicate"]')).not.toBeNull();
    expect([...container.querySelectorAll("style")].map((s) => s.textContent)).toEqual([PAPER_PRINT_CSS, BILLING_PAPER_CSS]);
  });

  it("the green is the sample's #56af31 — one constant, beside the billing note's purple and the invoice's blue", () => {
    expect(RECEIPT_GREEN).toBe(GREEN);
    expect(new Set([RECEIPT_GREEN, INVOICE_BLUE, BILLING_PURPLE]).size).toBe(3);
  });

  it("the copy's triangle (bottom right) is on the copy only, filled with the green", () => {
    const { container } = render(paper());
    const corners = container.querySelectorAll('[data-testid="receipt-copy-corner"]');
    expect(corners).toHaveLength(1);
    expect(document.querySelector('[data-testid="receipt-copy-duplicate"]')!.contains(corners[0])).toBe(true);
    expect(corners[0].querySelector("polygon")!.getAttribute("fill")).toBe(GREEN);
    expect(corners[0].querySelector("polygon")!.getAttribute("points")).toBe("100,0 100,100 0,100");
  });

  it("every label — title, copy word, the details, ลูกค้า, the totals, หมายเหตุ — is the green; nothing is the purple or the blue", () => {
    const { container } = render(paper({ doc: { note: "ขอบคุณครับ" } }));
    for (const copy of [original(), duplicate()]) {
      expect(copy.getByText("ใบเสร็จรับเงิน", { selector: ".bn-title" })).toHaveStyle({ color: GREEN_RGB });
      for (const label of ["เลขที่", "วันที่", "ผู้ขาย", "ชื่องาน"]) expect(copy.getByText(label, { selector: "dt" }), label).toHaveStyle({ color: GREEN_RGB });
      expect(copy.getByText("ลูกค้า")).toHaveStyle({ color: GREEN_RGB });
      expect(copy.getByText("หมายเหตุ")).toHaveStyle({ color: GREEN_RGB });
      for (const label of ["รวมเป็นเงิน", "มูลค่าที่ไม่มี/ยกเว้นภาษี", "มูลค่าที่คำนวณภาษี", "ภาษีมูลค่าเพิ่ม 7%", "จำนวนเงินรวมทั้งสิ้น", "หักภาษี ณ ที่จ่ายทั้งสิ้น", "ยอดชำระ"]) {
        expect(totalsLabel(label, copy), label).toHaveStyle({ color: GREEN_RGB });
      }
    }
    for (const label of container.querySelectorAll('[data-testid="receipt-copy-label"]')) expect(label).toHaveStyle({ color: GREEN_RGB });
    expect(container.innerHTML).not.toMatch(/#754595|rgb\(117, 69, 149\)/i);
    expect(container.innerHTML).not.toMatch(/#2c97ce|rgb\(44, 151, 206\)/i);
  });

  // The owner moved it on 2026-12-18 (it was the website's small logo BESIDE our name on every accounting paper): the new PROFINLAB
  // logo ABOVE the name, as on the quotation. The rule is guarded for all five papers in accountingPaperLogo.test.tsx.
  it("the logo is ABOVE our name, as on the quotation: the built-in PROFINLAB logo, before the name, not beside it", () => {
    render(paper());
    const logo = original().getByRole("img", { name: "โลโก้บริษัท" });
    const name = original().getByTestId("receipt-seller-name");
    expect(logo).toHaveClass("bn-logo-above");
    expect(logo).toHaveAttribute("src", BUILTIN_LOGO_URL);
    expect(logo.compareDocumentPosition(name) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(logo.parentElement).toHaveClass("bn-head-left");
    expect(logo.closest(".flex")).toBeNull();
    expect(name).toHaveTextContent("บริษัท โปรฟิน แล็บสเกล จำกัด (สำนักงานใหญ่)");
  });

  it("the old paper is gone — none of its words or its frame", () => {
    const { container } = render(paper());
    for (const gone of ["ได้รับเงินจาก", "ลำดับ", "รายการ", "ชำระโดย", "ยอดชำระสุทธิ", "ผู้มีอำนาจลงนาม", "อ้างอิงใบแจ้งหนี้", "มูลค่าก่อนภาษีมูลค่าเพิ่ม"]) {
      expect(original().queryByText(gone, { exact: true }), gone).toBeNull();
    }
    expect(container.querySelector('[data-testid="receipt-payment"]')).toBeNull();
    expect(container.querySelector('[data-testid="receipt-billed-invoice"]')).toBeNull();
    expect(container.innerHTML).not.toContain("max-w-[210mm]");
  });

  it("nothing names FlowAccount — no footer, no credit, no numbered corner", () => {
    const { container } = render(paper());
    expect(container.textContent).not.toMatch(/flowaccount/i);
    expect(container.textContent).not.toContain("เราใช้");
    expect(container.querySelector('[data-testid="receipt-corner-number"]')).toBeNull();
  });
});

describe("the details", () => {
  it("เลขที่, วันที่ (DD/MM/YYYY) and ผู้ขาย — in that order, in the box; no เครดิต, no ครบกำหนด", () => {
    render(paper());
    const box = original().getByText("เลขที่", { selector: "dt" }).closest("dl")!;
    expect([...box.querySelectorAll("dt")].map((dt) => [dt.textContent, dt.nextElementSibling!.textContent])).toEqual([
      ["เลขที่", "RE202612100001"],
      ["วันที่", "10/12/2026"],
      ["ผู้ขาย", "Pumin Lomwong"],
    ]);
    expect(box.className).toContain("bn-details");
    expect(box.className).not.toContain("bn-details-after");
    expect(original().queryByText("เครดิต")).toBeNull();
    expect(original().queryByText("ครบกำหนด")).toBeNull();
  });

  it("ผู้ขาย is — when there is no salesperson (not given, or blank)", () => {
    for (const salespersonName of [undefined, ""]) {
      cleanup();
      render(paper({ salespersonName }));
      expect(detail("ผู้ขาย")).toHaveTextContent("—");
    }
  });

  it("ชื่องาน is under the box — not in it; blank (or only spaces): no block under the box at all", () => {
    render(paper());
    const after = original().getByText("ชื่องาน", { selector: "dt" }).closest("dl")!;
    expect(after.className).toContain("bn-details-after");
    expect(after.textContent).toBe("ชื่องานเทสโปรเจค (เทสรายละเอียด )");
    for (const projectName of ["", "  "]) {
      cleanup();
      const { container } = render(paper({ doc: { projectName } }));
      expect(container.querySelector(".bn-details-after")).toBeNull();
      expect(original().queryByText("ชื่องาน")).toBeNull();
    }
  });

  it("the buyer: name, the address spaced after its label words and broken at the district, the tax ID without dashes; ours: tax ID and phone", () => {
    render(paper({ doc: { buyerAddress: "เลขที่ 88 หมู่ 8 ซอย8 ถนนวงเวียนกลาง ตำบลบนบก อำเภอมีไก่ จังหวัดนอนมา 88888", buyerBranch: "00000" } }));
    expect(original().getByTestId("receipt-buyer-name")).toHaveTextContent("คุณสมใจ (สำนักงานใหญ่)");
    expect(original().getByTestId("receipt-buyer-address").textContent).toBe("เลขที่ 88 หมู่ 8 ซอย 8 ถนน วงเวียนกลาง ตำบล บนบก\nอำเภอ มีไก่ จังหวัด นอนมา 88888");
    expect(original().getByText("เลขประจำตัวผู้เสียภาษี 0105551132071")).toBeInTheDocument();
    expect(original().getByText("เลขประจำตัวผู้เสียภาษี 0125569024424")).toBeInTheDocument();
    expect(original().getByText("โทร. 0620129895")).toBeInTheDocument();
  });
});

describe("the customer's PO number", () => {
  // The page hands the paper the WHOLE document, which carries the customer's PO number — and each invoice carries its own.
  it("is NOT on the paper of an invoice's receipt — not in the original, the copy or the measuring copy — though the document and the invoice carry it", () => {
    const { container } = render(paper({ doc: { customerPoNo: "PO-6611" }, pays: [{ ...PAY, customerPoNo: "PO-6611" }] }));
    for (const copy of [original(), duplicate()]) {
      expect(copy.queryByText("PO ลูกค้า")).toBeNull();
      expect(copy.queryByText(/PO-6611/)).toBeNull();
    }
    expect(container.innerHTML).not.toContain("PO-6611");
    expect(container.textContent).not.toContain("PO ลูกค้า");
  });

  it("is NOT on a billing note's receipt either, whichever invoice carries one", () => {
    const { container } = render(paper({ doc: { customerPoNo: "PO-6611" }, pays: [{ ...PAY, customerPoNo: "PO-6611" }, { ...PAY, id: "inv2", docNo: "INV202612080002", customerPoNo: "PO-7" }], billing: { docNo: "BN202612090001", issueDate: "2026-12-09" } }));
    expect(container.innerHTML).not.toContain("PO-6611");
    expect(container.innerHTML).not.toContain("PO-7");
  });

  it("IS on a deposit's receipt — the PO is the document being paid: its number in the document column ('PO-6611', never 'PO PO-6611'), and its words under it", () => {
    const po: ReceiptPaysRef = {
      id: "so1", docType: "SO", docNo: null, customerPoNo: "PO-6611", issueDate: "2026-12-05", dueDate: null, vatRate: 7,
      totalSatang: 5_350_000, amountSatang: 1_070_000, whtSatang: 0, lines: [{ name: "เครื่องวัดความหนา", qty: 1, unit: "เครื่อง" }],
    };
    render(paper({ doc: { customerPoNo: "PO-6611", vatBaseSatang: 1_000_000, vatSatang: 70_000, totalSatang: 1_070_000 }, pays: [po], payment: { amountSatang: 1_070_000 } }));
    const [row, details] = docRows();
    expect(cellsOf(row)).toEqual(["1", "PO-6611", "05/12/2026", "", "10,700.00", "0.00", "10,700.00"]);
    expect(details.textContent).toBe("เงินมัดจำ ตาม PO ลูกค้า ลงวันที่ 05/12/2026 (มูลค่า PO 53,500.00 บาท)");
    expect(original().queryByText("PO ลูกค้า", { exact: true })).toBeNull();
  });
});

describe("the table of documents", () => {
  it("the heads, the sample's — but the amount's is ยอดก่อนหัก ณ ที่จ่าย (the sample's 'ยอดรวมก่อนภาษี' held a VAT-inclusive amount)", () => {
    render(paper());
    const heads = [...original().getByTestId("receipt-paper-docs").querySelectorAll("thead th")].map((th) => th.textContent);
    expect(heads).toEqual(["#", "เลขที่เอกสาร", "เอกสารวันที่", "วันครบกำหนด", "ยอดก่อนหัก ณ ที่จ่าย", "หัก ณ ที่จ่าย", "ยอดชำระ"]);
    expect(original().queryByText("ยอดรวมก่อนภาษี")).toBeNull();
    expect(original().getByTestId("receipt-paper-docs").className).toContain("bn-docs");
    // The items' table is not there.
    expect(original().queryByTestId("receipt-paper-items")).toBeNull();
  });

  it("the sample's row: 1, INV…, 08/12/2026, 07/01/2027, 32,100.00, 0.00, 32,100.00", () => {
    render(paper());
    const rows = docRows();
    expect(rows).toHaveLength(1);
    expect(cellsOf(rows[0])).toEqual(["1", "INV202612080001", "08/12/2026", "07/01/2027", "32,100.00", "0.00", "32,100.00"]);
  });

  it("the copy has the same rows", () => {
    render(paper());
    expect(docRows(duplicate()).map((r) => r.outerHTML)).toEqual(docRows().map((r) => r.outerHTML));
  });

  it("an invoice without a due date leaves that cell empty", () => {
    render(paper({ pays: [{ ...PAY, dueDate: null }] }));
    expect(cellsOf(docRows()[0])[3]).toBe("");
  });

  it("withholding: the row says what is withheld and what arrives; so do the totals", () => {
    render(paper({
      doc: { isTaxInvoice: true, vatBaseSatang: 1_900_000, vatSatang: 133_000, totalSatang: 2_033_000 },
      pays: [{ ...PAY, totalSatang: 2_033_000, amountSatang: 2_033_000, whtSatang: 57_000, lines: [{ name: "สอบเทียบเครื่องชั่ง", qty: 1, unit: "งาน" }] }],
      payment: { amountSatang: 2_033_000, whtPercent: 3, whtSatang: 57_000 },
    }));
    expect(cellsOf(docRows()[0])).toEqual(["1", "INV202612080001", "08/12/2026", "07/01/2027", "20,330.00", "570.00", "19,760.00"]);
    expect(totalOf("หักภาษี ณ ที่จ่ายทั้งสิ้น")).toBe("570.00");
    expect(totalOf("ยอดชำระ")).toBe("19,760.00");
  });

  it("the withholding is ONE figure on the paper: the totals add up the table's column, whatever the payment itself says", () => {
    render(paper({
      doc: { isTaxInvoice: true, vatBaseSatang: 1_900_000, vatSatang: 133_000, totalSatang: 2_033_000 },
      pays: [{ ...PAY, totalSatang: 2_033_000, amountSatang: 2_033_000, whtSatang: 57_000 }],
      payment: { amountSatang: 2_033_000, whtSatang: 999 },
    }));
    expect(cellsOf(docRows()[0]).slice(4)).toEqual(["20,330.00", "570.00", "19,760.00"]);
    expect(totalOf("หักภาษี ณ ที่จ่ายทั้งสิ้น")).toBe("570.00");
    expect(totalOf("ยอดชำระ")).toBe("19,760.00");
    // …and the payment row says the same amount (it is filled from the paper's own figures, not from the payment's).
    expect(paymentRow().amount).toBe("19,760.00");
  });

  it("a billing note's receipt: one row per invoice, numbered in order, 'ตามใบวางบิล …' under the first only", () => {
    const second = { ...PAY, id: "inv2", docNo: "INV202612080002", issueDate: "2026-12-09", dueDate: null, vatRate: 0, totalSatang: 50_000, amountSatang: 50_000, lines: [{ name: "ค่าขนส่ง", qty: 1, unit: "ครั้ง" }] };
    render(paper({
      doc: { vatBaseSatang: 3_050_000, vatSatang: 210_000, totalSatang: 3_260_000 }, pays: [PAY, second], payment: { amountSatang: 3_260_000 },
      billing: { docNo: "BN202612090001", issueDate: "2026-12-09" },
    }));
    const rows = docRows();
    // [doc 1, its note line, doc 2] — plain receipt: no items.
    expect(rows.map((r) => r.textContent)).toEqual([
      "1INV20261208000108/12/202607/01/202732,100.000.0032,100.00",
      "ตามใบวางบิล เลขที่ BN202612090001 ลงวันที่ 09/12/2026",
      "2INV20261208000209/12/2026500.000.00500.00",
    ]);
    expect(original().getByTestId("receipt-paper-docs").querySelectorAll("tr.bn-docrow")).toHaveLength(2);
    expect(original().getByText("2 รายการ")).toBeInTheDocument();
  });
});

describe("the lines under a document", () => {
  const SERVICES = { ...PAY, lines: [{ name: "สอบเทียบเครื่องชั่ง", qty: 1, unit: "งาน" }, { name: "ค่าเดินทาง", qty: 1.5, unit: "วัน" }] };

  it("a receipt that is the tax invoice names the services it is for — one line each, spanning the row, under it", () => {
    render(paper({ doc: { isTaxInvoice: true }, pays: [SERVICES] }));
    const rows = docRows();
    expect(rows.map((r) => r.className.includes("bn-detailrow"))).toEqual([false, true, true]);
    expect(rows.slice(1).map((r) => r.textContent)).toEqual(["สอบเทียบเครื่องชั่ง 1 งาน", "ค่าเดินทาง 1.5 วัน"]);
    // …in both copies.
    expect(duplicate().getByText("ค่าเดินทาง 1.5 วัน")).toBeInTheDocument();
  });

  it("a receipt that is not the tax invoice lists none — the invoice already did", () => {
    render(paper({ doc: { isTaxInvoice: false }, pays: [SERVICES] }));
    expect(docRows()).toHaveLength(1);
    expect(original().queryByText(/สอบเทียบเครื่องชั่ง/)).toBeNull();
  });

  it("paid in part: 'ชำระบางส่วน จากยอด … บาท'", () => {
    render(paper({ doc: { vatBaseSatang: 934_579, vatSatang: 65_421, totalSatang: 1_000_000 }, pays: [{ ...PAY, amountSatang: 1_000_000 }], payment: { amountSatang: 1_000_000 } }));
    expect(docRows()[1].textContent).toBe("ชำระบางส่วน จากยอด 32,100.00 บาท");
  });

  it("only the LAST row of a document carries the rule: the document and its lines read as one block", () => {
    render(paper({ doc: { isTaxInvoice: true }, pays: [SERVICES, { ...PAY, id: "inv2", docNo: "INV202612080002" }] }));
    // [doc 1, line, line, doc 2, line]  — doc 2 has the sample's one item.
    expect(docRows().map((r) => r.classList.contains("bn-ruled"))).toEqual([false, false, true, false, true]);
  });
});

describe("the totals", () => {
  it("the sample's: จำนวนรวม 1 รายการ, รวมเป็นเงิน 30,000.00 … ยอดชำระ 32,100.00 — and the amount in words", () => {
    render(paper());
    expect(original().getByText("1 รายการ")).toBeInTheDocument();
    expect(totalOf("รวมเป็นเงิน")).toBe("30,000.00");
    expect(totalOf("มูลค่าที่ไม่มี/ยกเว้นภาษี")).toBe("0.00");
    expect(totalOf("มูลค่าที่คำนวณภาษี")).toBe("30,000.00");
    expect(totalOf("ภาษีมูลค่าเพิ่ม 7%")).toBe("2,100.00");
    expect(totalOf("จำนวนเงินรวมทั้งสิ้น")).toBe("32,100.00");
    expect(totalOf("หักภาษี ณ ที่จ่ายทั้งสิ้น")).toBe("0.00");
    expect(totalOf("ยอดชำระ")).toBe("32,100.00");
    expect(original().getByTestId("receipt-baht-text")).toHaveTextContent("(สามหมื่นสองพันหนึ่งร้อยบาทถ้วน)");
  });

  it("the rows, in the sample's order; the light rule before the exempt row and the heavy one after the grand total", () => {
    render(paper());
    const box = original().getByTestId("receipt-paper-totals");
    expect([...box.querySelectorAll("[data-row]")].map((r) => r.getAttribute("data-row"))).toEqual(["count", "subtotal", "exempt", "taxable", "vat", "grand", "wht", "payable"]);
    expect(box.querySelector('[data-row="exempt"]')!.previousElementSibling!.className).toBe("bn-trule-light");
    expect(box.querySelector('[data-row="grand"]')!.nextElementSibling!.className).toBe("bn-trule");
    // The text row has no amount and no บาท.
    expect(box.querySelector('[data-row="count"]')!.textContent).toBe("จำนวนรวม1 รายการ");
    // The bank's fee is ours and is not on the paper.
    expect(original().queryByText(/ค่าธรรมเนียม/)).toBeNull();
  });

  it("no VAT: the VAT row has no rate, everything is exempt, nothing taxed", () => {
    render(paper({ doc: { vatRate: 0, vatBaseSatang: 50_000, vatSatang: 0, totalSatang: 50_000 }, pays: [{ ...PAY, vatRate: 0, totalSatang: 50_000, amountSatang: 50_000 }], payment: { amountSatang: 50_000 } }));
    expect(totalOf("ภาษีมูลค่าเพิ่ม")).toBe("0.00");
    expect(totalOf("มูลค่าที่ไม่มี/ยกเว้นภาษี")).toBe("500.00");
    expect(totalOf("มูลค่าที่คำนวณภาษี")).toBe("0.00");
    expect(original().queryByText(/ภาษีมูลค่าเพิ่ม \d/)).toBeNull();
  });

  it("no payment (an old receipt): nothing is withheld, the whole total is to be paid", () => {
    render(paper({ payment: null }));
    expect(totalOf("หักภาษี ณ ที่จ่ายทั้งสิ้น")).toBe("0.00");
    expect(totalOf("ยอดชำระ")).toBe("32,100.00");
  });
});

describe("the note", () => {
  it("the document's note under หมายเหตุ; the payment's note only when the document has none; nothing when both are blank", () => {
    render(paper({ doc: { note: "ของเอกสาร" }, payment: { note: "ของการชำระ" } }));
    expect(original().getByText("หมายเหตุ")).toBeInTheDocument();
    expect(original().getByText("ของเอกสาร")).toBeInTheDocument();
    expect(original().queryByText("ของการชำระ")).toBeNull();
    cleanup();
    render(paper({ doc: { note: "" }, payment: { note: "ของการชำระ" } }));
    expect(original().getByText("ของการชำระ")).toBeInTheDocument();
    cleanup();
    render(paper({ doc: { note: "  " }, payment: { note: "" } }));
    expect(original().queryByText("หมายเหตุ")).toBeNull();
    cleanup();
    render(paper({ payment: null }));
    expect(original().queryByText("หมายเหตุ")).toBeNull();
  });
});

describe("the signatures", () => {
  it("'ในนาม {customer}' + ผู้จ่ายเงิน on the left, 'ในนาม {us}' + ผู้รับเงิน on the right — each with a วันที่ line — on both copies", () => {
    render(paper());
    for (const copy of [original(), duplicate()]) {
      const sign = copy.getByTestId("receipt-signatures");
      expect([...sign.querySelectorAll(":scope > div > p")].map((p) => p.textContent)).toEqual(["ในนาม คุณสมใจ", "ในนาม บริษัท โปรฟิน แล็บสเกล จำกัด"]);
      expect(within(sign).getByText("ผู้จ่ายเงิน")).toBeInTheDocument();
      expect(within(sign).getByText("ผู้รับเงิน")).toBeInTheDocument();
      expect(within(sign).getAllByText("วันที่")).toHaveLength(2);
    }
  });

  it("a missing name is —", () => {
    render(paper({ seller: { ...SELLER, name: "" }, doc: { buyerName: "" } }));
    expect(within(original().getByTestId("receipt-signatures")).getAllByText("ในนาม —")).toHaveLength(2);
  });
});

describe("a cancelled receipt", () => {
  it("wears the red ยกเลิก stamp on every sheet of both copies; a live one has none", () => {
    render(paper({ doc: { status: "void" } }));
    for (const copy of [original(), duplicate()]) {
      expect(copy.getByTestId("receipt-void-mark")).toHaveTextContent("ยกเลิก");
      expect(copy.getByTestId("receipt-void-mark").querySelector("span")!.className).toContain("text-red-200/80");
    }
    cleanup();
    render(paper());
    expect(document.querySelector('[data-testid="receipt-void-mark"]')).toBeNull();
    expect(document.querySelector('[data-testid="receipt-draft-mark"]')).toBeNull();
  });
});

describe("the payment row — pinned above the signatures, on both copies", () => {
  it("says การชำระเงินจะสมบูรณ์เมื่อบริษัทได้รับเงินเรียบร้อยแล้ว, with the four boxes in order — เงินสด, เช็ค, โอนเงิน, บัตรเครดิต — and the four blanks", () => {
    render(paper());
    for (const copy of [original(), duplicate()]) {
      const block = copy.getByTestId("receipt-closing-block");
      expect(block).toHaveTextContent("การชำระเงินจะสมบูรณ์เมื่อบริษัทได้รับเงินเรียบร้อยแล้ว");
      const text = block.textContent!;
      const at = ["เงินสด", "เช็ค", "โอนเงิน", "บัตรเครดิต"].map((w) => text.indexOf(w));
      expect(at.every((i) => i >= 0)).toBe(true);
      expect([...at].sort((a, b) => a - b)).toEqual(at);
      const at2 = ["ธนาคาร", "เลขที่", "วันที่", "จำนวนเงิน"].map((w) => text.lastIndexOf(w));
      expect(at2.every((i) => i >= 0)).toBe(true);
      expect([...at2].sort((a, b) => a - b)).toEqual(at2);
    }
  });

  it("is above the signatures in the sheet, and on the sheet's closing part only", () => {
    render(paper());
    const sheet = original().getByTestId("receipt-sheet");
    const kids = [...sheet.children].map((c) => c.getAttribute("data-testid") ?? c.className);
    expect(kids.indexOf("receipt-closing-block")).toBeGreaterThan(-1);
    expect(kids.indexOf("receipt-closing-block")).toBeLessThan(kids.indexOf("receipt-signatures"));
  });

  it("each box is a 12-pt square drawn in an inline SVG, its border #999999 — a CSS border could not be (the stylesheet keeps one rule colour)", () => {
    render(paper());
    for (const key of ["cash", "cheque", "transfer", "card"]) {
      const box = paymentRow().boxes[key];
      const rect = box.querySelector("svg rect")!;
      expect(rect.getAttribute("stroke")).toBe("#999999");
      expect(rect.getAttribute("fill")).toBe("none");
      expect(box.querySelector("svg")!.getAttribute("width")).toBe("16");
      expect(box.querySelector("svg")!.getAttribute("height")).toBe("16");
    }
  });

  it("the values sit 5 pt above their rules — clear of them, and still under the boxes", () => {
    render(paper());
    const px = (el: HTMLElement) => parseFloat(el.style.top);
    // (Line 2's block-relative tops are 8 pt = 10.67 px lower since the owner's 2026-12-15 request — see the describe below: the block's
    // top moved UP by that much, so line 2's own place on the sheet is where it always was.)
    expect(RECEIPT_PAY.valueTop).toBe(32.94);
    const fields = [["bank", "ธนาคาร"], ["no", "เลขที่"], ["date", "วันที่"], ["amount", "จำนวนเงิน"]] as const;
    for (const copy of [original(), duplicate()]) {
      const block = copy.getByTestId("receipt-closing-block");
      const boxBottom = px(block.querySelector('[data-testid="receipt-pay-box-cash"]') as HTMLElement) + 16;
      expect(boxBottom).toBeCloseTo(16.13, 2);
      for (const [key, word] of fields) {
        const value = block.querySelector(`[data-testid="receipt-pay-field-${key}"]`) as HTMLElement;
        const rule = value.previousElementSibling as HTMLElement;
        const label = within(block).getByText(word, { selector: ".bn-pay-text" });
        expect(value.style.top, `${key} value`).toBe("32.94px");
        expect(rule.className, `${key} rule`).toContain("bn-pay-rule");
        expect(rule.style.top, `${key} rule`).toBe("49.9px");
        expect(label.style.top, `${key} label`).toBe("39.74px");
        // The value's baseline (its top + 10.8 px) is 5 pt = 6.67 px above the centre line of its 1 px rule.
        expect(px(rule) + 0.5 - (px(value) + 10.8), `${key} gap`).toBeCloseTo(5 * (4 / 3), 1);
        // Raised, but never as far as the boxes above.
        expect(px(value), `${key} under the boxes`).toBeGreaterThan(boxBottom);
      }
    }
  });

  // The owner (2026-12-15), pointing at the two lines of the payment block: "ในใบเสร็จรับเงิน 2 บรรทัดนี้เพิ่มความห่างอีกหน่อย" — 8 pt more between
  // them. Line 2 (labels, rules, values) is already close to the signatures, so it does NOT move down: LINE 1 (the sentence and the boxes with
  // their words) moves UP by 8 pt = 10.67 px — the block's `topPx` goes up by that much and line 2's tops, which are measured from the block's
  // top, grow by it, so every place of line 2 on the sheet is exactly where it was.
  describe("8 pt more between the two lines (the owner, 2026-12-15): line 1 moves up, line 2 stays", () => {
    const EXTRA_PX = 8 * (4 / 3);
    /** The block's geometry before the change (block-relative tops, and the block's top from the sheet's top), all in px. */
    const OLD = { topPx: 877.6, sentence: 0.93, wordTop: 0.93, boxTop: 0.13, labelTop: 29.07, ruleTop: 39.23, valueTop: 22.27 };
    const BASELINE = 10.8;

    it("the block's top is 8 pt higher on the sheet", () => {
      expect(RECEIPT_PAY.topPx).toBeCloseTo(OLD.topPx - EXTRA_PX, 1);
      expect(RECEIPT_PAY.topPx).toBeCloseTo(866.93, 2);
    });

    it("line 1 — the sentence, the boxes, their words — keeps its place inside the block, so on the sheet it is 8 pt higher", () => {
      expect(RECEIPT_PAY.sentence.top).toBeCloseTo(OLD.sentence, 2);
      expect(RECEIPT_PAY.wordTop).toBeCloseTo(OLD.wordTop, 2);
      expect(RECEIPT_PAY.boxTop).toBeCloseTo(OLD.boxTop, 2);
      // On the sheet: each is 10.67 px higher than it was.
      expect(RECEIPT_PAY.topPx + RECEIPT_PAY.sentence.top).toBeCloseTo(OLD.topPx + OLD.sentence - EXTRA_PX, 1);
      expect(RECEIPT_PAY.topPx + RECEIPT_PAY.boxTop).toBeCloseTo(OLD.topPx + OLD.boxTop - EXTRA_PX, 1);
    });

    it("line 2 — the labels, the rules, the values — is 10.67 px lower inside the block, so on the sheet it is exactly where it was", () => {
      expect(RECEIPT_PAY.labelTop).toBeCloseTo(OLD.labelTop + EXTRA_PX, 1);
      expect(RECEIPT_PAY.ruleTop).toBeCloseTo(OLD.ruleTop + EXTRA_PX, 1);
      expect(RECEIPT_PAY.valueTop).toBeCloseTo(OLD.valueTop + EXTRA_PX, 1);
      expect(RECEIPT_PAY.topPx + RECEIPT_PAY.labelTop).toBeCloseTo(OLD.topPx + OLD.labelTop, 1);
      expect(RECEIPT_PAY.topPx + RECEIPT_PAY.ruleTop).toBeCloseTo(OLD.topPx + OLD.ruleTop, 1);
      expect(RECEIPT_PAY.topPx + RECEIPT_PAY.valueTop).toBeCloseTo(OLD.topPx + OLD.valueTop, 1);
    });

    it("the two lines are 8 pt further apart than they were: the labels' top is 38.81 px under the sentence's (29.1 pt), not 28.14 px (21.1 pt)", () => {
      const was = OLD.labelTop - OLD.sentence;
      const now = RECEIPT_PAY.labelTop - RECEIPT_PAY.sentence.top;
      expect(was).toBeCloseTo(28.14, 2);
      expect(now - was).toBeCloseTo(EXTRA_PX, 1);
      expect(now).toBeCloseTo(38.81, 1);
      // In points: the baselines were 21.1 pt apart (667.0 → 688.1), now 29.1.
      expect(now / (4 / 3)).toBeCloseTo(21.1 + 8, 1);
    });

    it("the values still sit 5 pt above their rules, and the rules and labels keep their own spacing", () => {
      expect(RECEIPT_PAY.ruleTop + 0.5 - (RECEIPT_PAY.valueTop + BASELINE)).toBeCloseTo(5 * (4 / 3), 1);
      expect(RECEIPT_PAY.ruleTop - RECEIPT_PAY.labelTop).toBeCloseTo(OLD.ruleTop - OLD.labelTop, 1);
      expect(RECEIPT_PAY.labelTop - RECEIPT_PAY.valueTop).toBeCloseTo(OLD.labelTop - OLD.valueTop, 1);
    });

    it("the boxes stay aligned with line 1's words: each word is where it was, against its box, and the sentence shares the words' top", () => {
      expect(RECEIPT_PAY.wordTop - RECEIPT_PAY.boxTop).toBeCloseTo(OLD.wordTop - OLD.boxTop, 2);
      expect(RECEIPT_PAY.sentence.top).toBe(RECEIPT_PAY.wordTop);
      render(paper());
      for (const copy of [original(), duplicate()]) {
        const block = copy.getByTestId("receipt-closing-block");
        const sentence = within(block).getByText("การชำระเงินจะสมบูรณ์เมื่อบริษัทได้รับเงินเรียบร้อยแล้ว");
        expect(sentence.style.top).toBe(`${RECEIPT_PAY.sentence.top}px`);
        for (const m of RECEIPT_PAY.methods) {
          const box = block.querySelector(`[data-testid="receipt-pay-box-${m.key}"]`) as HTMLElement;
          const word = within(block).getByText(m.label, { selector: ".bn-pay-text" });
          expect(box.style.top, `${m.key} box`).toBe(`${RECEIPT_PAY.boxTop}px`);
          expect(word.style.top, `${m.key} word`).toBe(`${RECEIPT_PAY.wordTop}px`);
          expect(word.style.top, `${m.key} word`).toBe(sentence.style.top);
        }
      }
    });

    it("drawn on the sheet, on both copies: the block is pinned at the new top, line 1 and line 2 at their places inside it", () => {
      render(paper());
      for (const copy of [original(), duplicate()]) {
        const block = copy.getByTestId("receipt-closing-block");
        expect(block.style.top).toBe(`${RECEIPT_PAY.topPx}px`);
        for (const f of RECEIPT_PAY.fields) {
          expect(within(block).getByText(f.label, { selector: ".bn-pay-text" }).style.top, `${f.key} label`).toBe(`${RECEIPT_PAY.labelTop}px`);
          const value = block.querySelector(`[data-testid="receipt-pay-field-${f.key}"]`) as HTMLElement;
          expect(value.style.top, `${f.key} value`).toBe(`${RECEIPT_PAY.valueTop}px`);
          expect((value.previousElementSibling as HTMLElement).style.top, `${f.key} rule`).toBe(`${RECEIPT_PAY.ruleTop}px`);
        }
      }
    });

    it("line 2 still ends above the signatures, with room: its rule is at ≈ 916.8 px on the sheet, the signatures start at 944.5", () => {
      expect(RECEIPT_PAY.topPx + RECEIPT_PAY.ruleTop + 1).toBeLessThan(BILLING_SHEET.signTopPx);
      expect(RECEIPT_PAY.topPx + RECEIPT_PAY.ruleTop).toBeCloseTo(916.83, 1);
    });

    it("the room above the block (what the paginator is given) is 10.67 px smaller: the closing unit has to end 48 px above the block's NEW top", () => {
      const limits = billingBodyLimits(319.4, RECEIPT_PAY.topPx);
      expect(limits.closingLimit).toBeCloseTo(OLD.topPx - 48 - 319.4 - EXTRA_PX, 1);
      expect(limits.closingLimit).toBeCloseTo(RECEIPT_PAY.topPx - BILLING_SHEET.signGapPx - 319.4, 5);
    });

    // bodyTop 300 → the room above the block was 877.6 − 48 − 300 = 529.6 px, now 866.93 − 48 − 300 = 518.93. The closing unit is the head (24)
    // + the one row + the totals (207) + the note (0).
    it("end to end: a closing unit 514 px tall still fits on the closing sheet; one of 524 px — which fitted before — gets its own sheet, in both copies", () => {
      const sheetsOf = (copy: "original" | "duplicate") => [...document.querySelectorAll<HTMLElement>(`[data-testid="receipt-copy-${copy}"] [data-testid="receipt-sheet"]`)];
      const rowHeight = (closingUnit: number) => closingUnit - 24 - 207;

      measure.mockReturnValue({ bodyTop: 300, tableHead: 24, units: [rowHeight(514)], totals: 207, note: 0 });
      render(paper());
      for (const copy of ["original", "duplicate"] as const) expect(sheetsOf(copy), copy).toHaveLength(1);
      cleanup();

      measure.mockReturnValue({ bodyTop: 300, tableHead: 24, units: [rowHeight(524)], totals: 207, note: 0 });
      render(paper());
      for (const copy of ["original", "duplicate"] as const) {
        const sheets = sheetsOf(copy);
        expect(sheets, copy).toHaveLength(2);
        expect(sheets.map((s) => !!s.querySelector('[data-testid="receipt-closing-block"]')), copy).toEqual([false, true]);
        expect(sheets.map((s) => !!s.querySelector('[data-testid="receipt-signatures"]')), copy).toEqual([false, true]);
        // The items and the totals end on the first sheet, above the block.
        expect(sheets[0].querySelector('[data-testid="receipt-paper-totals"]'), copy).not.toBeNull();
      }
    });
  });

  describe("filled from the recorded payment", () => {
    it("a transfer: โอนเงิน ticked (a black ✓ inside the box), the bank, the account number, the date and the amount received", () => {
      render(paper());
      const row = paymentRow();
      expect(row.ticked).toEqual(["transfer"]);
      expect(row.boxes.transfer.querySelector("svg path")!.getAttribute("stroke")).toBe("#000000");
      expect(row.bank).toBe("กสิกรไทย");
      expect(row.no).toBe("123-4-56789-0");
      expect(row.date).toBe("10/12/2026");
      expect(row.amount).toBe("32,100.00");
      // Both copies say the same.
      const copy = paymentRow(duplicate());
      expect([copy.ticked, copy.bank, copy.no, copy.date, copy.amount]).toEqual([row.ticked, row.bank, row.no, row.date, row.amount]);
    });

    it("the amount is what ARRIVES: the receipt's total less the withholding — the totals' own ยอดชำระ", () => {
      render(paper({
        doc: { isTaxInvoice: true, vatBaseSatang: 1_900_000, vatSatang: 133_000, totalSatang: 2_033_000 },
        pays: [{ ...PAY, totalSatang: 2_033_000, amountSatang: 2_033_000, whtSatang: 57_000 }],
        payment: { amountSatang: 2_033_000, whtPercent: 3, whtSatang: 57_000 },
      }));
      expect(paymentRow().amount).toBe("19,760.00");
      expect(paymentRow().amount).toBe(totalOf("ยอดชำระ"));
    });

    it("cash: เงินสด ticked, the date and the amount — no bank, no number", () => {
      render(paper({ payment: { method: "cash", bankLabel: "", bankName: "", accountNo: "" } }));
      const row = paymentRow();
      expect(row.ticked).toEqual(["cash"]);
      expect([row.bank, row.no, row.date, row.amount]).toEqual(["", "", "10/12/2026", "32,100.00"]);
    });

    it("a cheque: เช็ค ticked, the date and the amount — the bank and the number are the CUSTOMER's, which we do not know: blank, though one of ours is on record", () => {
      render(paper({ payment: { method: "cheque" } }));
      const row = paymentRow();
      expect(row.ticked).toEqual(["cheque"]);
      expect([row.bank, row.no, row.date, row.amount]).toEqual(["", "", "10/12/2026", "32,100.00"]);
      expect(document.body.textContent).not.toContain("123-4-56789-0");
    });

    it("ไม่ระบุ ('none'): no box ticked, ธนาคาร and เลขที่ blank (even with an account on the record), the date and the amount still filled", () => {
      render(paper({ payment: { method: "none" } }));
      for (const copy of [original(), duplicate()]) {
        const row = paymentRow(copy);
        expect(row.ticked).toEqual([]);
        expect(row.block.querySelector('[data-checked="true"]')).toBeNull();
        expect(row.block.querySelector("svg path")).toBeNull();
        expect([row.bank, row.no, row.date, row.amount]).toEqual(["", "", "10/12/2026", "32,100.00"]);
      }
      for (const key of ["cash", "cheque", "transfer", "card"]) {
        expect(document.querySelector(`[data-testid="receipt-pay-box-${key}"]`)).toHaveAttribute("data-checked", "false");
      }
    });

    it("บัตรเครดิต is a box only — the system has no such method — and is never ticked; an unknown method ticks nothing", () => {
      for (const method of ["transfer", "cash", "cheque", "other"]) {
        cleanup();
        render(paper({ payment: { method } }));
        expect(paymentRow().ticked).not.toContain("card");
      }
      expect(paymentRow().ticked).toEqual([]);
    });
  });

  describe("blank", () => {
    it("with the switch off (fillPayment false): every box empty and the four blanks empty, though a payment is recorded", () => {
      render(paper({ fillPayment: false }));
      for (const copy of [original(), duplicate()]) {
        const row = paymentRow(copy);
        expect(row.ticked).toEqual([]);
        expect([row.bank, row.no, row.date, row.amount]).toEqual(["", "", "", ""]);
        expect(row.block.querySelector("svg path")).toBeNull();
      }
      // The sentence and the labels are still printed — only the filling is left out.
      expect(original().getByTestId("receipt-closing-block")).toHaveTextContent("การชำระเงินจะสมบูรณ์เมื่อบริษัทได้รับเงินเรียบร้อยแล้ว");
      // …and the rest of the paper is as it was: the switch is the payment row's alone.
      expect(totalOf("ยอดชำระ")).toBe("32,100.00");
    });

    it("the switch is on by default", () => {
      render(paper());
      expect(paymentRow().ticked).toEqual(["transfer"]);
    });

    it("no payment at all (an old receipt, or one whose payment is gone): everything blank", () => {
      render(paper({ payment: null }));
      const row = paymentRow();
      expect(row.ticked).toEqual([]);
      expect([row.bank, row.no, row.date, row.amount]).toEqual(["", "", "", ""]);
    });
  });
});

describe("many documents: the sheets", () => {
  const ROW_H = 24.15;
  const manyPays = (n: number): ReceiptPaysRef[] => Array.from({ length: n }, (_, i) => ({ ...PAY, id: `inv${i + 1}`, docNo: `INV2026120800${String(i + 1).padStart(2, "0")}`, totalSatang: 100_000, amountSatang: 100_000 }));
  const manyDoc = (n: number): Partial<ReceiptPaperDocument> => ({ vatBaseSatang: n * 93_458, vatSatang: n * 6_542, totalSatang: n * 100_000 });
  const sheetsOf = (copy: "original" | "duplicate") => [...document.querySelectorAll<HTMLElement>(`[data-testid="receipt-copy-${copy}"] [data-testid="receipt-sheet"]`)];
  const rowsOf = (sheet: HTMLElement) => [...sheet.querySelectorAll('[data-testid="receipt-paper-docs"] tbody tr')];
  /** bodyTop 300 leaves 750.7 px; the head takes 24, so 30 rows fit. */
  const measureOf = (n: number) => ({ bodyTop: 300, tableHead: 24, units: Array(n).fill(ROW_H), totals: 207, note: 0 });

  it("40 documents: 30 on the first sheet, 10 on the second, the head repeated; the totals, the payment row and the signatures on the LAST sheet only — in both copies", () => {
    measure.mockReturnValue(measureOf(40));
    render(paper({ pays: manyPays(40), doc: manyDoc(40) }));
    for (const copy of ["original", "duplicate"] as const) {
      const sheets = sheetsOf(copy);
      expect(sheets.map((s) => rowsOf(s).length), copy).toEqual([30, 10]);
      expect(sheets.map((s) => s.querySelector("thead th")!.textContent)).toEqual(["#", "#"]);
      expect(sheets.map((s) => !!s.querySelector('[data-testid="receipt-paper-totals"]'))).toEqual([false, true]);
      expect(sheets.map((s) => !!s.querySelector('[data-testid="receipt-closing-block"]'))).toEqual([false, true]);
      expect(sheets.map((s) => !!s.querySelector('[data-testid="receipt-signatures"]'))).toEqual([false, true]);
      expect(sheets.flatMap((s) => rowsOf(s).map((r) => r.querySelector("td")!.textContent))).toEqual(Array.from({ length: 40 }, (_, i) => String(i + 1)));
    }
    expect(original().getAllByTestId("receipt-page-number").map((p) => p.textContent)).toEqual(["หน้าที่ 1/2", "หน้าที่ 2/2"]);
    expect(document.querySelectorAll('[data-testid="receipt-closing-block"]')).toHaveLength(2);
  });

  it("45 documents: the payment row needs more room than the signatures did — the closing part gets a sheet of its own, with the payment row and the signatures; the totals stay on the sheet before", () => {
    measure.mockReturnValue(measureOf(45));
    render(paper({ pays: manyPays(45), doc: manyDoc(45) }));
    const sheets = sheetsOf("original");
    expect(sheets.map((s) => rowsOf(s).length)).toEqual([30, 15, 0]);
    expect(sheets.map((s) => !!s.querySelector('[data-testid="receipt-paper-totals"]'))).toEqual([false, true, false]);
    expect(sheets.map((s) => !!s.querySelector('[data-testid="receipt-closing-block"]'))).toEqual([false, false, true]);
    expect(sheets.map((s) => !!s.querySelector('[data-testid="receipt-signatures"]'))).toEqual([false, false, true]);
  });

  describe("a document's lines stay on the sheet of their document", () => {
    // A receipt that is the tax invoice: each document has the services it is for under it — document k with `lines[k]` lines.
    const itemName = (k: number, j: number) => `สินค้า ${k}${j === 0 ? "" : ` ข้อ ${j + 1}`}`;
    const withLines = (n: number, linesOf: (k: number) => number): ReceiptPaysRef[] =>
      manyPays(n).map((p, i) => ({ ...p, lines: Array.from({ length: linesOf(i + 1) }, (_, j) => ({ name: itemName(i + 1, j), qty: 1, unit: "ชิ้น" })) }));
    const textsOf = (sheet: HTMLElement) => rowsOf(sheet).map((r) => r.textContent);

    // bodyTop 300 and a 24 px head leave 30 rows of 24.15 px. 14 documents with one line each are 28 rows; the 15th document
    // has 2 lines under it, 3 rows: rows 28, 29 and 30 — the break falls between its two lines.
    it("a document whose block would be cut by the break moves whole to the next sheet — in the original and in the copy", () => {
      const pays = withLines(15, (k) => (k === 15 ? 2 : 1));
      measure.mockReturnValue({ bodyTop: 300, tableHead: 24, units: Array(31).fill(ROW_H), totals: 207, note: 0 });
      render(paper({ doc: { isTaxInvoice: true, ...manyDoc(15) }, pays }));
      for (const copy of ["original", "duplicate"] as const) {
        const sheets = sheetsOf(copy);
        expect(sheets, copy).toHaveLength(2);
        // Sheet 1 ends with the 14th document's own line — not with the 15th document's row.
        expect(rowsOf(sheets[0]), copy).toHaveLength(28);
        expect(textsOf(sheets[0]).at(-1), copy).toBe("สินค้า 14 1 ชิ้น");
        // Sheet 2 begins with the 15th document: its row, and BOTH of its lines under it.
        const second = rowsOf(sheets[1]);
        expect(second.map((r) => r.className.includes("bn-detailrow")), copy).toEqual([false, true, true]);
        expect(second[0].querySelector("td")!.textContent, copy).toBe("15");
        expect(textsOf(sheets[1]).slice(1), copy).toEqual(["สินค้า 15 1 ชิ้น", "สินค้า 15 ข้อ 2 1 ชิ้น"]);
        // The totals, the payment row and the signatures are on the last sheet only.
        expect(sheets.map((s) => !!s.querySelector('[data-testid="receipt-paper-totals"]'))).toEqual([false, true]);
        expect(sheets.map((s) => !!s.querySelector('[data-testid="receipt-signatures"]'))).toEqual([false, true]);
      }
    });

    it("every row is on a sheet once, in order, whichever documents are cut — 30 documents of different heights", () => {
      const pays = withLines(30, (k) => 1 + (k % 4));
      const rowsTotal = pays.reduce((sum, p) => sum + 1 + p.lines.length, 0);
      measure.mockReturnValue({ bodyTop: 300, tableHead: 24, units: Array(rowsTotal).fill(ROW_H), totals: 207, note: 0 });
      render(paper({ doc: { isTaxInvoice: true, ...manyDoc(30) }, pays }));
      for (const copy of ["original", "duplicate"] as const) {
        const sheets = sheetsOf(copy);
        expect(sheets.length, copy).toBeGreaterThan(2);
        const all = sheets.flatMap((s) => textsOf(s));
        expect(all, copy).toHaveLength(rowsTotal);
        expect(new Set(all.filter((t) => /^สินค้า/.test(t!))).size, copy).toBe(rowsTotal - 30);
        // No sheet BEGINS with a detail line (a document row has no `bn-detailrow`; its lines do): each starts with a document.
        for (const sheet of sheets) {
          const first = rowsOf(sheet)[0];
          if (first) expect(first.className, copy).not.toContain("bn-detailrow");
        }
      }
    });

    it("a plain receipt (no lines under its documents): every row is a block of its own, so the sheets break where they always did", () => {
      measure.mockReturnValue(measureOf(40));
      render(paper({ pays: manyPays(40), doc: manyDoc(40) }));
      expect(sheetsOf("original").map((s) => rowsOf(s).length)).toEqual([30, 10]);
    });
  });

  it("the payment row's place is the room's end: the closing sheet's body is clipped above it, not above the signatures", () => {
    measure.mockReturnValue(measureOf(3));
    render(paper({ pays: manyPays(3), doc: manyDoc(3) }));
    const body = sheetsOf("original").at(-1)!.querySelector(".bn-body") as HTMLElement;
    const top = parseFloat((sheetsOf("original").at(-1)!.querySelector('[data-testid="receipt-closing-block"]') as HTMLElement).style.top);
    expect(top).toBeGreaterThan(850);
    expect(top).toBeLessThan(944.5);
    expect(parseFloat(body.style.maxHeight)).toBeCloseTo(top - 48 - 300, 5);
  });
});

describe("the handle", () => {
  it("the ref reaches the sheets: prepareForPrint is there and does not throw", async () => {
    const ref = createRef<SheetPaperHandle>();
    render(paper({ ref }));
    expect(typeof ref.current?.prepareForPrint).toBe("function");
    await expect(Promise.resolve(ref.current!.prepareForPrint())).resolves.toBeUndefined();
  });
});

// ── Our side's signature picture and date (the owner, 2026-12-16) ──
describeOurSignature({
  paper: "the receipt's paper",
  prefix: "receipt",
  role: "ผู้รับเงิน",
  roleConstant: RECEIPT_OUR_SIGN_ROLE,
  draw: (fields) => paper({ doc: fields }),
});
