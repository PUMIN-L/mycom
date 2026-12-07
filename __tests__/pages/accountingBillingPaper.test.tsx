/**
 * The billing note's paper (ใบวางบิล) — made to look like the owner's FlowAccount
 * sample (2026-12-07): ONE print root holding both copies (page 1 ต้นฉบับ,
 * page 2 สำเนา), purple labels, DD/MM/YYYY dates, tax IDs without dashes, เครดิต /
 * ครบกำหนด / ผู้ขาย, our branch after our name, a table of the billed invoices'
 * ITEMS (a sub-heading per invoice when there are several), the totals
 * block, หมายเหตุ, and the signatures "ในนาม …".
 */
import { render, within, cleanup } from "@testing-library/react";
import { describe, it, expect, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import BillingNotePaper from "@/app/accounting/billing-notes/BillingNotePaper";
import { BILLING_PAPER_CSS, BILLING_PURPLE } from "@/app/accounting/billing-notes/billingPaperStyle";
import { PAPER_PRINT_CSS } from "@/app/accounting/paperPrint";
import { spaceAddressLabels } from "@/app/lib/thaiAddressSpacing";
import type { PaperInvoiceIn } from "@/app/lib/accounting/billingPaperTotals";

const SELLER = { name: "บริษัท โปรฟิน แล็บสเกล จำกัด", address: "93 ซอยงามวงศ์วาน 27 อำเภอเมืองนนทบุรี จังหวัดนนทบุรี 11000", taxId: "0125569024424", branchCode: "00000", phone: "0620129895", email: "" };
const DOC = {
  docNo: "BN202612070001",
  status: "issued",
  issueDate: "2026-12-07",
  dueDate: "2027-01-06",
  creditDays: 30,
  buyerName: "คุณสมใจ",
  buyerAddress: "157,159 ซอยเอกชัย 85 แขวงท่าข้าม เขตบางขุนเทียน กรุงเทพมหานคร 10150",
  buyerTaxId: "0105551132071",
  buyerBranch: "",
  note: "เดี๋ยวค่อยเก็บเงิน",
  salespersonName: "Pumin Lomwong",
};
/** The sample's invoice: 15,000.00 + 7 % = 16,050.00. */
const SAMPLE_INVOICE: PaperInvoiceIn = {
  id: "i1",
  docNo: "INV202612070001",
  issueDate: "2026-12-07",
  priceMode: "exclusive",
  vatRate: 7,
  discountSatang: 0,
  depositSatang: 0,
  vatBaseSatang: 1_500_000,
  vatSatang: 105_000,
  totalSatang: 1_605_000,
  creditedSatang: 0,
  billedSatang: 1_605_000,
  serviceBaseSatang: 0,
  lines: [{ lineType: "goods", name: "เครื่อง Thickness 0.001 ความละเอียด", qty: 1, unit: "เครื่อง", unitPriceSatang: 1_500_000, discountSatang: 0 }],
};
const paper = (over: { doc?: Partial<typeof DOC>; invoices?: PaperInvoiceIn[]; whtPercent?: number; seller?: typeof SELLER } = {}) => (
  <BillingNotePaper seller={over.seller ?? SELLER} doc={{ ...DOC, ...over.doc }} invoices={over.invoices ?? [SAMPLE_INVOICE]} whtPercent={over.whtPercent ?? 0} />
);

afterEach(cleanup);

const original = () => within(document.querySelector('[data-testid="billing-copy-original"]') as HTMLElement);
const duplicate = () => within(document.querySelector('[data-testid="billing-copy-duplicate"]') as HTMLElement);
const purple = (el: HTMLElement) => expect(el).toHaveStyle({ color: BILLING_PURPLE });
/** The value beside a label in the right-hand block (เลขที่ / วันที่ / เครดิต / ครบกำหนด / ผู้ขาย). */
const detail = (scope: ReturnType<typeof within>, label: string) => (scope.getByText(label, { selector: "dt" }).nextElementSibling as HTMLElement).textContent;
/** A totals row's amount (without บาท). */
const total = (scope: ReturnType<typeof within>, label: string) => (scope.getByText(label).closest("[data-row]")!.querySelector("[data-amount]") as HTMLElement).textContent;

describe("one print root, both copies", () => {
  it("a single [data-print-root] holds the original (page 1) and the copy (page 2) — the shared stylesheet would stack two roots on top of each other", () => {
    const { container } = render(paper());
    const roots = container.querySelectorAll("[data-print-root]");
    expect(roots).toHaveLength(1);
    expect(roots[0].querySelector('[data-testid="billing-copy-original"]')).not.toBeNull();
    expect(roots[0].querySelector('[data-testid="billing-copy-duplicate"]')).not.toBeNull();
  });

  it("each copy is the whole paper: ใบวางบิล with ต้นฉบับ on the first, สำเนา on the second — and never the other's word", () => {
    render(paper());
    expect(original().getByText("ใบวางบิล")).toBeInTheDocument();
    expect(original().getByTestId("billing-copy-label")).toHaveTextContent("ต้นฉบับ");
    expect(duplicate().getByText("ใบวางบิล")).toBeInTheDocument();
    expect(duplicate().getByTestId("billing-copy-label")).toHaveTextContent("สำเนา");
    expect(document.querySelector('[data-testid="billing-copy-original"]')!.textContent).not.toContain("สำเนา");
    expect(document.querySelector('[data-testid="billing-copy-duplicate"]')!.textContent).not.toContain("ต้นฉบับ");
    // Everything below is on both.
    for (const copy of [original(), duplicate()]) {
      expect(copy.getByText("จำนวนเงินรวมทั้งสิ้น")).toBeInTheDocument();
      expect(copy.getByTestId("billing-signatures")).toBeInTheDocument();
      expect(copy.getByText("เครื่อง Thickness 0.001 ความละเอียด")).toBeInTheDocument();
    }
  });

  it("the corner triangle carries the page number: 1 on the original, 2 on the copy", () => {
    render(paper());
    expect(original().getByTestId("billing-corner")).toHaveTextContent("1");
    expect(duplicate().getByTestId("billing-corner")).toHaveTextContent("2");
    // A drawn triangle (printed even where backgrounds are not), in the paper's purple.
    const polygon = original().getByTestId("billing-corner").querySelector("polygon");
    expect(polygon).not.toBeNull();
    expect(polygon!.getAttribute("fill")).toBe(BILLING_PURPLE);
  });

  it("the copy is for the printer only (hidden on screen, a new page when printed); the original is the screen's paper", () => {
    expect(BILLING_PAPER_CSS).toMatch(/\.bn-copy-2\s*\{[^}]*display:\s*none/);
    expect(BILLING_PAPER_CSS).toMatch(/@media print\s*\{[\s\S]*\.bn-copy\s*\{[^}]*display:\s*flex/);
    expect(BILLING_PAPER_CSS).toMatch(/@media print\s*\{[\s\S]*\.bn-copy-2\s*\{[^}]*break-before:\s*page/);
    const { container } = render(paper());
    expect(container.querySelector('[data-testid="billing-copy-duplicate"]')!.className).toContain("bn-copy-2");
    expect(container.querySelector('[data-testid="billing-copy-original"]')!.className).not.toContain("bn-copy-2");
  });

  it("prints with the shared stylesheet, unchanged, plus this paper's own", () => {
    const { container } = render(paper());
    const styles = [...container.querySelectorAll("style")].map((s) => s.textContent);
    expect(styles[0]).toBe(PAPER_PRINT_CSS);
    expect(styles).toContain(BILLING_PAPER_CSS);
    // The invoice's and the receipt's printing is the shared stylesheet, byte for byte as it was.
    expect(PAPER_PRINT_CSS).toBe(`
@media print {
  @page { size: A4; margin: 0; }
  body * { visibility: hidden !important; }
  [data-print-root], [data-print-root] * { visibility: visible !important; }
  [data-print-root] { position: absolute; left: 0; top: 0; width: 100%; max-width: none; border: none !important; box-shadow: none !important; padding: 10mm !important; box-sizing: border-box; -webkit-box-decoration-break: clone; box-decoration-break: clone; }
}
`);
  });

  it("keeps the table's rows whole and its heading on every page, the totals and signatures together", () => {
    expect(BILLING_PAPER_CSS).toMatch(/@media print\s*\{[\s\S]*tr\s*\{[^}]*break-inside:\s*avoid/);
    expect(BILLING_PAPER_CSS).toMatch(/\.bn-keep\s*\{[^}]*break-inside:\s*avoid/);
    render(paper());
    expect(original().getByTestId("billing-paper-items").querySelector("thead")).not.toBeNull();
    expect(original().getByTestId("billing-keep")).toContainElement(original().getByTestId("billing-signatures"));
  });
});

describe("the heading: our company, and the right-hand block", () => {
  it("our name is followed by our branch — (สำนักงานใหญ่) — not left for the tax-ID line", () => {
    render(paper());
    expect(original().getByTestId("billing-seller-name").textContent).toBe(`${SELLER.name} (สำนักงานใหญ่)`);
    const taxLine = original().getByText(/เลขประจำตัวผู้เสียภาษี 0125569024424/);
    expect(taxLine.textContent).not.toContain("สำนักงานใหญ่");
  });

  it("a branch other than the head office reads (สาขาที่ 00001); none given, nothing in brackets", () => {
    render(paper({ seller: { ...SELLER, branchCode: "00001" } }));
    expect(original().getByTestId("billing-seller-name").textContent).toBe(`${SELLER.name} (สาขาที่ 00001)`);
    cleanup();
    render(paper({ seller: { ...SELLER, branchCode: "" } }));
    expect(original().getByTestId("billing-seller-name").textContent).toBe(SELLER.name);
  });

  it("tax IDs have no dashes — ours and the customer's", () => {
    const { container } = render(paper({ seller: { ...SELLER, taxId: "0-1255-69024-42-4" }, doc: { buyerTaxId: "0-1055-51132-07-1" } }));
    const text = container.textContent!;
    expect(text).toContain("เลขประจำตัวผู้เสียภาษี 0125569024424");
    expect(text).toContain("เลขประจำตัวผู้เสียภาษี 0105551132071");
    expect(text).not.toMatch(/\d-\d{4}-/);
  });

  it("the customer's tax ID is shown when it is there — and the line is left out when it is not", () => {
    render(paper({ doc: { buyerTaxId: "" } }));
    expect(original().getAllByText(/เลขประจำตัวผู้เสียภาษี/)).toHaveLength(1);
  });

  it("our phone with its dot, as the sample (โทร. 0620129895)", () => {
    render(paper());
    expect(original().getByText(/โทร\. 0620129895/)).toBeInTheDocument();
  });

  it("เลขที่ · วันที่ · เครดิต · ครบกำหนด · ผู้ขาย, in that order, labels in purple", () => {
    render(paper());
    const labels = [...document.querySelector('[data-testid="billing-copy-original"] dl')!.querySelectorAll("dt")];
    expect(labels.map((l) => l.textContent)).toEqual(["เลขที่", "วันที่", "เครดิต", "ครบกำหนด", "ผู้ขาย"]);
    labels.forEach((l) => purple(l as HTMLElement));
  });

  it("dates are DD/MM/YYYY with the Christian year — never 7 Dec 2026 or a Buddhist year", () => {
    const { container } = render(paper());
    expect(detail(original(), "วันที่")).toBe("07/12/2026");
    expect(detail(original(), "ครบกำหนด")).toBe("06/01/2027");
    expect(container.textContent).not.toMatch(/Dec|ธ\.ค\.|2569/);
  });

  it("เครดิต 30 วัน; ครบกำหนด is the issue date plus the credit", () => {
    render(paper());
    expect(detail(original(), "เครดิต")).toBe("30 วัน");
    expect(detail(original(), "เลขที่")).toBe("BN202612070001");
  });

  it("an OLD note (credit 0, a date typed as นัดชำระ): the days between, and that date", () => {
    render(paper({ doc: { issueDate: "2026-11-19", dueDate: "2026-11-30", creditDays: 0 } }));
    expect(detail(original(), "เครดิต")).toBe("11 วัน");
    expect(detail(original(), "ครบกำหนด")).toBe("30/11/2026");
  });

  it("neither a credit nor a date: —, not 'NaN' or a wrong day", () => {
    render(paper({ doc: { dueDate: null as unknown as string, creditDays: 0 } }));
    expect(detail(original(), "เครดิต")).toBe("—");
    expect(detail(original(), "ครบกำหนด")).toBe("—");
  });

  it("ผู้ขาย is the note's salesperson — a dash when there is none", () => {
    render(paper());
    expect(detail(original(), "ผู้ขาย")).toBe("Pumin Lomwong");
    cleanup();
    render(paper({ doc: { salespersonName: "" } }));
    expect(detail(original(), "ผู้ขาย")).toBe("—");
  });

  it("the title ใบวางบิล, the copy's word and ลูกค้า are purple", () => {
    render(paper());
    purple(original().getByText("ใบวางบิล"));
    purple(original().getByTestId("billing-copy-label"));
    purple(original().getByText("ลูกค้า"));
    purple(duplicate().getByText("ใบวางบิล"));
    purple(duplicate().getByTestId("billing-copy-label"));
  });

  it("the customer: name, address (spaced after each label word), tax ID", () => {
    render(paper());
    expect(original().getByTestId("billing-buyer-name").textContent).toBe("คุณสมใจ");
    expect(original().getByText(spaceAddressLabels(DOC.buyerAddress))).toBeInTheDocument();
    expect(spaceAddressLabels(DOC.buyerAddress)).not.toBe(DOC.buyerAddress);
  });

  it("the customer's branch, when given, follows its name in brackets like ours", () => {
    render(paper({ doc: { buyerName: "บริษัท เอ จำกัด", buyerBranch: "00000" } }));
    expect(original().getByTestId("billing-buyer-name").textContent).toBe("บริษัท เอ จำกัด (สำนักงานใหญ่)");
  });
});

describe("the items table", () => {
  it("the columns of the sample: # รายละเอียด จำนวน ราคาต่อหน่วย ส่วนลด ภาษี หัก ณ ที่จ่าย มูลค่า", () => {
    render(paper());
    const heads = [...original().getByTestId("billing-paper-items").querySelectorAll("thead th")].map((th) => th.textContent);
    expect(heads).toEqual(["#", "รายละเอียด", "จำนวน", "ราคาต่อหน่วย", "ส่วนลด", "ภาษี", "หัก ณ ที่จ่าย", "มูลค่า"]);
  });

  it("one invoice: its items, no sub-heading — it looks exactly like the sample", () => {
    render(paper());
    const table = within(original().getByTestId("billing-paper-items"));
    const cells = [...table.getByText("เครื่อง Thickness 0.001 ความละเอียด").closest("tr")!.querySelectorAll("td")].map((td) => td.textContent);
    expect(cells).toEqual(["1", "เครื่อง Thickness 0.001 ความละเอียด", "1 เครื่อง", "15,000.00", "", "7 %", "ไม่หัก", "15,000.00"]);
    expect(original().queryByText(/ใบแจ้งหนี้ INV/)).not.toBeInTheDocument();
  });

  it("several invoices: a small heading above each one's items — ใบแจ้งหนี้ {number} · {date} — the numbering running on", () => {
    const second: PaperInvoiceIn = {
      ...SAMPLE_INVOICE, id: "i2", docNo: "INV202612080002", issueDate: "2026-12-08", vatBaseSatang: 50_000, vatSatang: 3_500, totalSatang: 53_500, billedSatang: 53_500, serviceBaseSatang: 50_000,
      lines: [{ lineType: "service", name: "ติดตั้ง", qty: 1, unit: "งาน", unitPriceSatang: 50_000, discountSatang: 0 }, { lineType: "goods", name: "สายไฟ", qty: 2, unit: "เส้น", unitPriceSatang: 0, discountSatang: 0 }],
    };
    render(paper({ invoices: [SAMPLE_INVOICE, second], whtPercent: 3 }));
    const table = original().getByTestId("billing-paper-items");
    expect(within(table).getByText("ใบแจ้งหนี้ INV202612070001 · 07/12/2026")).toBeInTheDocument();
    expect(within(table).getByText("ใบแจ้งหนี้ INV202612080002 · 08/12/2026")).toBeInTheDocument();
    const order = [...table.querySelectorAll("tbody tr")].map((tr) => tr.textContent);
    expect(order[0]).toContain("INV202612070001");
    expect(order[1]).toContain("เครื่อง Thickness");
    expect(order[2]).toContain("INV202612080002");
    expect([order[1], order[3], order[4]].map((t) => t!.charAt(0))).toEqual(["1", "2", "3"]);
    // The service line says 3 %, the goods ไม่หัก.
    expect(within(table).getByText("ติดตั้ง").closest("tr")!.textContent).toContain("3 %");
    expect(within(table).getByText("สายไฟ").closest("tr")!.textContent).toContain("ไม่หัก");
  });

  it("the line's own discount is in the ส่วนลด column; a line without one leaves it empty", () => {
    const inv = { ...SAMPLE_INVOICE, vatBaseSatang: 1_450_000, vatSatang: 101_500, totalSatang: 1_551_500, billedSatang: 1_551_500, lines: [{ ...SAMPLE_INVOICE.lines[0], discountSatang: 50_000 }] };
    render(paper({ invoices: [inv] }));
    const row = original().getByText("เครื่อง Thickness 0.001 ความละเอียด").closest("tr")!;
    expect([...row.querySelectorAll("td")].map((td) => td.textContent).slice(3)).toEqual(["15,000.00", "500.00", "7 %", "ไม่หัก", "14,500.00"]);
  });

  it("a quantity like 1.5 prints as 1.5 (not 1.50, not 2)", () => {
    const inv = { ...SAMPLE_INVOICE, lines: [{ ...SAMPLE_INVOICE.lines[0], qty: 1.5, unit: "ชม." }] };
    render(paper({ invoices: [inv] }));
    expect(original().getByText("1.5 ชม.")).toBeInTheDocument();
  });

  it("an invoice with no VAT says - in the tax column", () => {
    const inv = { ...SAMPLE_INVOICE, vatRate: 0, vatBaseSatang: 1_500_000, vatSatang: 0, totalSatang: 1_500_000, billedSatang: 1_500_000 };
    render(paper({ invoices: [inv] }));
    expect(original().getByText("เครื่อง Thickness 0.001 ความละเอียด").closest("tr")!.textContent).toContain("-ไม่หัก");
  });
});

describe("the totals block", () => {
  it("the sample's rows, labels in purple, amounts then บาท", () => {
    render(paper());
    const totals = within(original().getByTestId("billing-paper-totals"));
    for (const label of ["รวมเป็นเงิน", "มูลค่าที่ไม่มี/ยกเว้นภาษี", "มูลค่าที่คำนวณภาษี", "ภาษีมูลค่าเพิ่ม", "จำนวนเงินรวมทั้งสิ้น", "หักภาษี ณ ที่จ่ายทั้งสิ้น", "ยอดจ่าย"]) {
      purple(totals.getByText(label));
    }
    expect(["รวมเป็นเงิน", "มูลค่าที่ไม่มี/ยกเว้นภาษี", "มูลค่าที่คำนวณภาษี", "ภาษีมูลค่าเพิ่ม", "จำนวนเงินรวมทั้งสิ้น", "หักภาษี ณ ที่จ่ายทั้งสิ้น", "ยอดจ่าย"].map((l) => total(totals, l))).toEqual([
      "15,000.00", "0.00", "15,000.00", "1,050.00", "16,050.00", "0.00", "16,050.00",
    ]);
    expect(totals.getByText("ยอดจ่าย").closest("[data-row]")!.textContent).toMatch(/16,050\.00\s*บาท$/);
    // No discount, deposit, credit or earlier payment: those rows are not there.
    for (const label of ["หักส่วนลด", "หักเงินมัดจำ", "หักลดหนี้", "หักรับชำระแล้ว"]) expect(totals.queryByText(label)).not.toBeInTheDocument();
  });

  it("the amount in words is that of จำนวนเงินรวมทั้งสิ้น, on the left, as the sample", () => {
    render(paper());
    expect(original().getByTestId("billing-baht-text")).toHaveTextContent("(หนึ่งหมื่นหกพันห้าสิบบาทถ้วน)");
  });

  it("withholding on a service: หักภาษี ณ ที่จ่ายทั้งสิ้น and a ยอดจ่าย that is less", () => {
    const inv: PaperInvoiceIn = {
      ...SAMPLE_INVOICE, vatBaseSatang: 1_000_000, vatSatang: 70_000, totalSatang: 1_070_000, billedSatang: 1_070_000, serviceBaseSatang: 1_000_000,
      lines: [{ lineType: "service", name: "ติดตั้ง", qty: 1, unit: "งาน", unitPriceSatang: 1_000_000, discountSatang: 0 }],
    };
    render(paper({ invoices: [inv], whtPercent: 3 }));
    const totals = within(original().getByTestId("billing-paper-totals"));
    expect(total(totals, "หักภาษี ณ ที่จ่ายทั้งสิ้น")).toBe("300.00");
    expect(total(totals, "จำนวนเงินรวมทั้งสิ้น")).toBe("10,700.00");
    expect(total(totals, "ยอดจ่าย")).toBe("10,400.00");
  });

  it("the extra rows appear when there is something to take off: discount, deposit, credit note, what was paid before", () => {
    const inv: PaperInvoiceIn = {
      ...SAMPLE_INVOICE, discountSatang: 50_000, depositSatang: 100_000, vatBaseSatang: 1_350_000, vatSatang: 94_500, totalSatang: 1_444_500,
      creditedSatang: 44_500, billedSatang: 1_444_500 - 44_500 - 400_000,
    };
    render(paper({ invoices: [inv] }));
    const totals = within(original().getByTestId("billing-paper-totals"));
    expect(total(totals, "หักส่วนลด")).toBe("500.00");
    expect(total(totals, "หักเงินมัดจำ")).toBe("1,000.00");
    expect(total(totals, "หักลดหนี้")).toBe("445.00");
    expect(total(totals, "หักรับชำระแล้ว")).toBe("4,000.00");
    expect(total(totals, "ยอดจ่าย")).toBe("10,000.00");
  });

  it("prices that include VAT: says so, as the invoice's paper does", () => {
    const inv: PaperInvoiceIn = { ...SAMPLE_INVOICE, priceMode: "inclusive", vatBaseSatang: 1_500_000, vatSatang: 105_000, totalSatang: 1_605_000, lines: [{ ...SAMPLE_INVOICE.lines[0], unitPriceSatang: 1_605_000 }] };
    render(paper({ invoices: [inv] }));
    expect(original().getByText("ราคาสินค้า/บริการรวมภาษีมูลค่าเพิ่มแล้ว")).toBeInTheDocument();
    expect(total(within(original().getByTestId("billing-paper-totals")), "รวมเป็นเงิน")).toBe("16,050.00");
  });

  it("a mix of inclusive and exclusive invoices tags the inclusive one's heading instead", () => {
    const inclusive: PaperInvoiceIn = { ...SAMPLE_INVOICE, id: "i2", docNo: "INV202612080002", priceMode: "inclusive", lines: [{ ...SAMPLE_INVOICE.lines[0], unitPriceSatang: 1_605_000 }] };
    render(paper({ invoices: [SAMPLE_INVOICE, inclusive] }));
    expect(original().queryByText("ราคาสินค้า/บริการรวมภาษีมูลค่าเพิ่มแล้ว")).not.toBeInTheDocument();
    expect(original().getByText(/ใบแจ้งหนี้ INV202612080002 · .* · ราคารวมภาษี/)).toBeInTheDocument();
  });
});

describe("หมายเหตุ", () => {
  it("a purple heading, the note under it", () => {
    render(paper());
    purple(original().getByText("หมายเหตุ"));
    expect(original().getByText("เดี๋ยวค่อยเก็บเงิน")).toBeInTheDocument();
  });

  it("keeps the note's line breaks, and is not there at all without a note", () => {
    render(paper({ doc: { note: "บรรทัดหนึ่ง\nบรรทัดสอง" } }));
    expect(original().getByText(/บรรทัดหนึ่ง/)).toHaveClass("whitespace-pre-line");
    cleanup();
    render(paper({ doc: { note: "" } }));
    expect(original().queryByText("หมายเหตุ")).not.toBeInTheDocument();
  });
});

describe("the signatures", () => {
  it("ในนาม {customer}: ผู้รับวางบิล + วันที่ | ในนาม {us}: ผู้วางบิล + วันที่ — and the old third box is gone", () => {
    const { container } = render(paper());
    const sig = within(original().getByTestId("billing-signatures"));
    const sides = original().getByTestId("billing-signatures").children;
    expect(sides).toHaveLength(2);
    expect(sides[0].textContent).toBe("ในนาม คุณสมใจผู้รับวางบิลวันที่");
    expect(sides[1].textContent).toBe("ในนาม บริษัท โปรฟิน แล็บสเกล จำกัดผู้วางบิลวันที่");
    expect(sig.getAllByText("วันที่")).toHaveLength(2);
    expect(container.textContent).not.toContain("นัดรับเช็ค");
    expect(container.textContent).not.toContain("นัดชำระ");
  });

  it("printed, they sit at the foot of the page, as the sample's — a copy fills at least one A4 page and the signatures take the space left", () => {
    render(paper());
    expect(original().getByTestId("billing-signatures").className).toContain("bn-sign");
    const print = BILLING_PAPER_CSS.slice(BILLING_PAPER_CSS.indexOf("@media print"));
    // Each copy is a column at least one page tall (less a hair, so it never spills a blank page) …
    expect(print).toMatch(/\.bn-copy\s*\{[^}]*display:\s*flex[^}]*flex-direction:\s*column[^}]*min-height:\s*calc\(297mm - 20mm - 2mm\)/);
    // … the totals/note/signatures block takes what is left, and the signatures drop to its foot,
    expect(print).toMatch(/\.bn-keep\s*\{[^}]*flex:\s*1 0 auto[^}]*display:\s*flex[^}]*flex-direction:\s*column/);
    // never closer than the screen's gap when the page is full.
    expect(print).toMatch(/\.bn-sign\s*\{[^}]*margin-top:\s*auto[^}]*padding-top:\s*3rem/);
    // The copy still starts on a new page (the rule for the copy no longer needs its own display).
    expect(print).toMatch(/\.bn-copy-2\s*\{[^}]*break-before:\s*page/);
  });

  it("nothing of the old paper is left: no ลำดับ / จำนวนเงิน table of invoice numbers, no 'รวม N ใบ'", () => {
    const { container } = render(paper());
    expect(container.textContent).not.toContain("เลขที่ใบแจ้งหนี้");
    expect(container.textContent).not.toMatch(/รวม \d+ ใบ/);
  });
});

describe("a cancelled note", () => {
  it("has ยกเลิก across it, on both copies", () => {
    render(paper({ doc: { status: "void" } }));
    expect(original().getByText("ยกเลิก")).toBeInTheDocument();
    expect(duplicate().getByText("ยกเลิก")).toBeInTheDocument();
  });
});

describe("the font — CS ChatThai, this paper only", () => {
  it("regular 400 and bold 700 from /fonts/cs-chatthai/, shown at once then swapped in (font-display: swap)", () => {
    expect(BILLING_PAPER_CSS).toMatch(/@font-face\s*\{[^}]*font-family:\s*"CS ChatThai"[^}]*src:\s*url\("\/fonts\/cs-chatthai\/CSChatThai\.otf"\)[^}]*font-weight:\s*400[^}]*font-display:\s*swap/);
    expect(BILLING_PAPER_CSS).toMatch(/@font-face\s*\{[^}]*font-family:\s*"CS ChatThai"[^}]*src:\s*url\("\/fonts\/cs-chatthai\/CSChatThai-Bold\.otf"\)[^}]*font-weight:\s*700[^}]*font-display:\s*swap/);
  });

  it("is used by the billing paper only — through its own class, never a selector that reaches the other papers or the page", () => {
    expect(BILLING_PAPER_CSS).toMatch(/\.billing-paper\s*\{[^}]*font-family:\s*"CS ChatThai"/);
    const rules = BILLING_PAPER_CSS.replace(/@font-face\s*\{[^}]*\}/g, "");
    for (const selector of rules.match(/[^{}@]+(?=\{)/g) ?? []) {
      const s = selector.trim();
      if (!s || /^media\b|^\d|^(from|to)$/.test(s)) continue;
      expect(s, `selector "${s}"`).toMatch(/\.(billing-paper|bn-)|\[data-print-root\]\.billing-paper/);
    }
    const { container } = render(paper());
    expect(container.querySelector("[data-print-root]")!.className).toContain("billing-paper");
  });

  it("the files are in the project with the attribution the licence (CC BY 4.0) asks for", () => {
    const dir = path.join(process.cwd(), "public", "fonts", "cs-chatthai");
    expect(fs.statSync(path.join(dir, "CSChatThai.otf")).size).toBeGreaterThan(10_000);
    expect(fs.statSync(path.join(dir, "CSChatThai-Bold.otf")).size).toBeGreaterThan(10_000);
    const credits = fs.readFileSync(path.join(dir, "CREDITS.txt"), "utf8");
    for (const needle of ["CS ChatThai", "Chanok Samiti", "BoonUni", "CC BY 4.0", "https://creativecommons.org/licenses/by/4.0/"]) expect(credits).toContain(needle);
  });
});

describe("the purple", () => {
  it("is one constant, close to the sample's (#7B4B9C)", () => {
    expect(BILLING_PURPLE).toBe("#7B4B9C");
  });
});
