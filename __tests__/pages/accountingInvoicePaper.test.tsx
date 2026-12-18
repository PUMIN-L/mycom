/**
 * The invoice / tax invoice paper (InvoicePaper.tsx) in the owner's FlowAccount style — blue, on the shared A4 SheetPaper:
 * the title "ใบส่งสินค้า/ใบแจ้งหนี้/ใบกำกับภาษี" (the sample's, no spaces round the "/"), one print = ต้นฉบับ then สำเนา
 * (the copy's small triangle at the bottom right, in the blue), the details box (เลขที่, วันที่, เครดิต, ครบกำหนด, ผู้ขาย)
 * with ชื่องาน under it (the customer's PO number is NOT on the paper — the owner, 2026-12-10), the nine columns, the totals
 * with the customer's usual withholding, the amount in words and the two signature pairs. The sample's data is used
 * throughout (INV202612080001, คุณสมใจ, "เครื่อง Thickness" ×2).
 *
 * The sheet machinery itself (measuring, pagination, the options) is guarded in accountingSheetPaper.test.tsx.
 */
import { createRef } from "react";
import { render, within, cleanup } from "@testing-library/react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import InvoicePaper, { INVOICE_OUR_SIGN_ROLE, type PaperDocument } from "@/app/accounting/invoices/InvoicePaper";
import type { SheetPaperHandle } from "@/app/accounting/SheetPaper";
import { measureBillingPaper } from "@/app/accounting/billing-notes/measureBillingPaper";
import { BILLING_PAPER_CSS, INVOICE_BLUE } from "@/app/accounting/billing-notes/billingPaperStyle";
import { PAPER_PRINT_CSS } from "@/app/accounting/paperPrint";
import { BUILTIN_LOGO_URL } from "@/app/lib/quotationLogo";
import { describeOurSignature } from "../helpers/ourSignatureOnPaper";

// jsdom has no layout: without a measure the paper is one sheet per copy.
vi.mock("@/app/accounting/billing-notes/measureBillingPaper", () => ({ measureBillingPaper: vi.fn(() => null) }));
const measure = vi.mocked(measureBillingPaper);

const BLUE = "#2c97ce";
const BLUE_RGB = "rgb(44, 151, 206)";

const SELLER = { name: "บริษัท โปรฟิน แล็บสเกล จำกัด", address: "93 ซอยงามวงศ์วาน 27 อำเภอเมืองนนทบุรี จังหวัดนนทบุรี 11000", taxId: "0125569024424", branchCode: "00000", phone: "0620129895", email: "" };

const GOODS = { lineType: "goods" as const, productId: "", name: "เครื่อง Thickness", qty: 1, unit: "เครื่อง", unitPriceSatang: 1_500_000, discountSatang: 0, isMachine: false, serials: "", warrantyMonths: null, amountSatang: 1_500_000 };
const SERVICE = { ...GOODS, lineType: "service" as const, name: "ค่าติดตั้ง", unit: "งาน" };

/** The sample: 2 × 15,000.00 + 7% VAT, 30 days credit. */
const DOC: PaperDocument = {
  docNo: "INV202612080001",
  isTaxInvoice: true,
  issueDate: "2026-12-08",
  dueDate: "2027-01-07",
  creditDays: 30,
  buyerName: "คุณสมใจ",
  buyerAddress: "157,159 ซอยเอกชัย 85 แขวงท่าข้าม เขตบางขุนเทียน กรุงเทพมหานคร 10150",
  buyerTaxId: "0105551132071",
  buyerBranch: "",
  projectName: "เทสโปรเจค (เทสรายละเอียด )",
  note: "เทสหมายเหตุ",
  priceMode: "exclusive",
  vatRate: 7,
  subtotalSatang: 3_000_000,
  discountSatang: 0,
  depositSatang: 0,
  vatBaseSatang: 3_000_000,
  vatSatang: 210_000,
  totalSatang: 3_210_000,
  salespersonName: "Pumin Lomwong",
  lines: [GOODS, GOODS],
};

type PaperProps = Partial<Omit<Parameters<typeof InvoicePaper>[0], "doc">> & { doc?: Partial<PaperDocument> };
function paper({ doc, ...rest }: PaperProps = {}) {
  return <InvoicePaper printable seller={SELLER} {...rest} doc={{ ...DOC, ...doc }} />;
}

beforeEach(() => measure.mockReturnValue(null));
afterEach(cleanup);

const original = () => within(document.querySelector('[data-testid="invoice-copy-original"]') as HTMLElement);
const duplicate = () => within(document.querySelector('[data-testid="invoice-copy-duplicate"]') as HTMLElement);
/** The dd of a row of the ruled box (or of the rows under it) of the original. */
const detail = (label: string) => original().getByText(label, { selector: "dt" }).nextElementSibling as HTMLElement;
const totalOf = (label: string) => (original().getByText(label).closest("[data-row]")!.querySelector("[data-amount]") as HTMLElement).textContent;

describe("the title", () => {
  it("goods + tax invoice: ใบส่งสินค้า/ใบแจ้งหนี้/ใบกำกับภาษี — the sample's, no spaces round the / — in the small size", () => {
    render(paper());
    for (const copy of [original(), duplicate()]) {
      const title = copy.getByText("ใบส่งสินค้า/ใบแจ้งหนี้/ใบกำกับภาษี");
      expect(title.className).toContain("bn-title");
      expect(title.className).toContain("bn-title-small");
    }
    expect(document.body.textContent).not.toContain("ใบส่งสินค้า / ใบแจ้งหนี้");
  });

  it("services only, not a tax invoice: just ใบแจ้งหนี้ — in the large size", () => {
    render(paper({ doc: { isTaxInvoice: false, lines: [SERVICE] } }));
    const title = original().getByText("ใบแจ้งหนี้", { selector: ".bn-title" });
    expect(title.className).not.toContain("bn-title-small");
    expect(original().queryByText(/ใบกำกับภาษี/)).toBeNull();
    expect(original().queryByText(/ใบส่งสินค้า/)).toBeNull();
  });

  it("services only + tax invoice: ใบแจ้งหนี้/ใบกำกับภาษี (it has a /, so small)", () => {
    render(paper({ doc: { isTaxInvoice: true, lines: [SERVICE] } }));
    expect(original().getByText("ใบแจ้งหนี้/ใบกำกับภาษี").className).toContain("bn-title-small");
  });
});

describe("a printable paper: ต้นฉบับ then สำเนา, in the blue", () => {
  it("is the print root, with an original and a copy and the print stylesheet", () => {
    const { container } = render(paper());
    const root = container.querySelector('[data-testid="invoice-paper"]')!;
    expect(root.hasAttribute("data-print-root")).toBe(true);
    expect(container.querySelector('[data-testid="invoice-copy-original"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="invoice-copy-duplicate"]')).not.toBeNull();
    expect([...container.querySelectorAll("style")].map((s) => s.textContent)).toEqual([PAPER_PRINT_CSS, BILLING_PAPER_CSS]);
  });

  it("the copy words are 'ต้นฉบับ (เอกสารออกเป็นชุด)' on the original and 'สำเนา (เอกสารออกเป็นชุด)' on the copy, never the other way", () => {
    render(paper());
    expect(original().getByTestId("invoice-copy-label")).toHaveTextContent("ต้นฉบับ (เอกสารออกเป็นชุด)");
    expect(duplicate().getByTestId("invoice-copy-label")).toHaveTextContent("สำเนา (เอกสารออกเป็นชุด)");
    expect(document.querySelector('[data-testid="invoice-copy-original"]')!.textContent).not.toContain("สำเนา");
    expect(document.querySelector('[data-testid="invoice-copy-duplicate"]')!.textContent).not.toContain("ต้นฉบับ");
  });

  it("the blue is the sample's #2c97ce — one constant", () => {
    expect(INVOICE_BLUE).toBe(BLUE);
  });

  it("the copy's triangle (bottom right) is on the copy only, filled with the blue", () => {
    const { container } = render(paper());
    const corners = container.querySelectorAll('[data-testid="invoice-copy-corner"]');
    expect(corners).toHaveLength(1);
    expect(document.querySelector('[data-testid="invoice-copy-duplicate"]')!.contains(corners[0])).toBe(true);
    expect(corners[0].querySelector("polygon")!.getAttribute("fill")).toBe(BLUE);
    // The bottom-right one — the points have the right angle in the corner (the billing note's own triangle).
    expect(corners[0].querySelector("polygon")!.getAttribute("points")).toBe("100,0 100,100 0,100");
  });

  it("every label — title, copy word, the details, ลูกค้า, the totals, หมายเหตุ — is the blue; nothing is the billing note's purple", () => {
    const { container } = render(paper());
    for (const copy of [original(), duplicate()]) {
      expect(copy.getByText("ใบส่งสินค้า/ใบแจ้งหนี้/ใบกำกับภาษี")).toHaveStyle({ color: BLUE_RGB });
      for (const label of ["เลขที่", "วันที่", "เครดิต", "ครบกำหนด", "ผู้ขาย", "ชื่องาน"]) {
        expect(copy.getByText(label, { selector: "dt" }), label).toHaveStyle({ color: BLUE_RGB });
      }
      expect(copy.getByText("ลูกค้า")).toHaveStyle({ color: BLUE_RGB });
      expect(copy.getByText("หมายเหตุ")).toHaveStyle({ color: BLUE_RGB });
      for (const label of ["รวมเป็นเงิน", "มูลค่าที่ไม่มี/ยกเว้นภาษี", "มูลค่าที่คำนวณภาษี", "ภาษีมูลค่าเพิ่ม", "จำนวนเงินรวมทั้งสิ้น", "หักภาษี ณ ที่จ่ายทั้งสิ้น", "ยอดจ่าย"]) {
        expect(copy.getByText(label), label).toHaveStyle({ color: BLUE_RGB });
      }
    }
    for (const label of container.querySelectorAll('[data-testid="invoice-copy-label"]')) expect(label).toHaveStyle({ color: BLUE_RGB });
    expect(container.innerHTML).not.toMatch(/#754595|rgb\(117, 69, 149\)/i);
  });

  // The owner moved it on 2026-12-18 (it was the website's small logo BESIDE our name on every accounting paper): the new PROFINLAB
  // logo ABOVE the name, as on the quotation. The rule is guarded for all five papers in accountingPaperLogo.test.tsx.
  it("the logo is ABOVE our name, as on the quotation: the built-in PROFINLAB logo, before the name, not beside it", () => {
    render(paper());
    const logo = within(document.querySelector('[data-testid="invoice-copy-original"]') as HTMLElement).getByRole("img", { name: "โลโก้บริษัท" });
    const name = original().getByTestId("invoice-seller-name");
    expect(logo).toHaveClass("bn-logo-above");
    expect(logo).toHaveAttribute("src", BUILTIN_LOGO_URL);
    expect(logo.compareDocumentPosition(name) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(logo.parentElement).toHaveClass("bn-head-left");
    expect(logo.closest(".flex")).toBeNull();
    expect(name).toHaveTextContent("บริษัท โปรฟิน แล็บสเกล จำกัด (สำนักงานใหญ่)");
  });
});

describe("a paper that is only looked at (not printable)", () => {
  it("has no print root, no print stylesheet, no copy and no copy word — Ctrl+P prints the page as it is", () => {
    const { container } = render(paper({ printable: false }));
    expect(container.querySelector("[data-print-root]")).toBeNull();
    expect([...container.querySelectorAll("style")].map((s) => s.textContent)).toEqual([BILLING_PAPER_CSS]);
    expect(container.querySelector('[data-testid="invoice-copy-duplicate"]')).toBeNull();
    expect(container.querySelector('[data-testid="invoice-copy-corner"]')).toBeNull();
    expect(container.querySelector('[data-testid="invoice-copy-label"]')).toBeNull();
    expect(container.textContent).not.toContain("ต้นฉบับ");
    expect(container.textContent).not.toContain("สำเนา");
    expect(container.querySelectorAll('[data-testid="invoice-sheet"]')).toHaveLength(1);
    // …but it is the whole paper.
    expect(original().getByText("ใบส่งสินค้า/ใบแจ้งหนี้/ใบกำกับภาษี")).toBeInTheDocument();
    expect(original().getByTestId("invoice-signatures")).toBeInTheDocument();
  });

  it("is not printable unless it is asked to be (as the old paper)", () => {
    const { container } = render(<InvoicePaper seller={SELLER} doc={DOC} />);
    expect(container.querySelector("[data-print-root]")).toBeNull();
    expect(container.querySelector('[data-testid="invoice-copy-duplicate"]')).toBeNull();
  });
});

describe("the details", () => {
  it("เลขที่, วันที่ (DD/MM/YYYY), เครดิต, ครบกำหนด and ผู้ขาย — in that order, in the box", () => {
    render(paper());
    const box = original().getByText("เลขที่", { selector: "dt" }).closest("dl")!;
    expect([...box.querySelectorAll("dt")].map((dt) => [dt.textContent, dt.nextElementSibling!.textContent])).toEqual([
      ["เลขที่", "INV202612080001"],
      ["วันที่", "08/12/2026"],
      ["เครดิต", "30 วัน"],
      ["ครบกำหนด", "07/01/2027"],
      ["ผู้ขาย", "Pumin Lomwong"],
    ]);
    expect(box.className).toContain("bn-details");
    expect(box.className).not.toContain("bn-details-after");
  });

  it("ผู้ขาย is — when the document has no salesperson (missing or blank)", () => {
    for (const salespersonName of [undefined, ""]) {
      cleanup();
      render(paper({ doc: { salespersonName } }));
      expect(detail("ผู้ขาย")).toHaveTextContent("—");
    }
  });

  it("no credit and no due date: เครดิต — and ครบกำหนด —", () => {
    render(paper({ doc: { dueDate: null, creditDays: 0 } }));
    expect(detail("เครดิต")).toHaveTextContent("—");
    expect(detail("ครบกำหนด")).toHaveTextContent("—");
  });

  it("a credit worked out from a due date alone (an old document)", () => {
    render(paper({ doc: { dueDate: "2026-12-18", creditDays: 0 } }));
    expect(detail("เครดิต")).toHaveTextContent("10 วัน");
    expect(detail("ครบกำหนด")).toHaveTextContent("18/12/2026");
  });

  it("ชื่องาน is under the box — not in it", () => {
    render(paper());
    const after = original().getByText("ชื่องาน", { selector: "dt" }).closest("dl")!;
    expect(after.className).toContain("bn-details-after");
    expect(after.textContent).toBe("ชื่องานเทสโปรเจค (เทสรายละเอียด )");
    expect(original().getByText("เลขที่", { selector: "dt" }).closest("dl")!.textContent).not.toContain("ชื่องาน");
    expect(original().queryByText("PO ลูกค้า")).toBeNull();
  });

  // The page hands the paper the WHOLE document, which still carries the customer's PO number (an extra key the paper's own
  // type no longer has) — so the paper is fed such an object, the way the page does, and must not print it (the owner, 2026-12-10).
  it("the customer's PO number is NOT on the paper — not in the original, the copy or the measuring copy — though the document carries it", () => {
    const withPo = { ...DOC, customerPoNo: "PO-6611" };
    const { container } = render(<InvoicePaper printable seller={SELLER} doc={withPo} />);
    for (const copy of [original(), duplicate()]) {
      expect(copy.queryByText("PO ลูกค้า")).toBeNull();
      expect(copy.queryByText(/PO-6611/)).toBeNull();
    }
    expect(container.textContent).not.toContain("PO ลูกค้า");
    expect(container.textContent).not.toContain("PO-6611");
    expect(container.innerHTML).not.toContain("PO-6611");
    // ชื่องาน is the one row under the box.
    const after = original().getByText("ชื่องาน", { selector: "dt" }).closest("dl")!;
    expect([...after.querySelectorAll("dt")].map((dt) => [dt.textContent, dt.nextElementSibling!.textContent])).toEqual([
      ["ชื่องาน", "เทสโปรเจค (เทสรายละเอียด )"],
    ]);
  });

  it("a PO number and no project (blank or only spaces): no block under the box at all — nowhere on the paper", () => {
    for (const projectName of ["", "  "]) {
      cleanup();
      const withPo = { ...DOC, projectName, customerPoNo: "PO-6611" };
      const { container } = render(<InvoicePaper printable seller={SELLER} doc={withPo} />);
      expect(container.querySelector(".bn-details-after")).toBeNull();
      expect(container.textContent).not.toContain("PO-6611");
      expect(container.textContent).not.toContain("PO ลูกค้า");
    }
  });

  it("no ชื่องาน row when it is blank (or only spaces) — no empty block under the box", () => {
    const { container } = render(paper({ doc: { projectName: "  " } }));
    expect(original().queryByText("ชื่องาน")).toBeNull();
    expect(container.querySelector(".bn-details-after")).toBeNull();
  });

  it("the old paper's โปรเจค label is gone", () => {
    render(paper());
    expect(original().queryByText("โปรเจค")).toBeNull();
  });
});

describe("a draft and a cancelled document", () => {
  it("a draft: (ได้เลขตอนออกเอกสาร) for the number, and the grey ร่าง stamp", () => {
    render(paper({ draft: true, doc: { docNo: null } }));
    expect(detail("เลขที่")).toHaveTextContent("(ได้เลขตอนออกเอกสาร)");
    expect(original().getByTestId("invoice-draft-mark")).toHaveTextContent("ร่าง");
    expect(original().getByTestId("invoice-draft-mark").querySelector("span")!.className).toContain("text-gray-200/70");
    expect(document.querySelector('[data-testid="invoice-void-mark"]')).toBeNull();
  });

  it("a live document has no stamp at all", () => {
    render(paper());
    expect(document.querySelector('[data-testid="invoice-draft-mark"]')).toBeNull();
    expect(document.querySelector('[data-testid="invoice-void-mark"]')).toBeNull();
  });

  it("voided: the red ยกเลิก stamp (invoice-void-mark) on every sheet", () => {
    render(paper({ voided: true }));
    expect(original().getByTestId("invoice-void-mark")).toHaveTextContent("ยกเลิก");
    expect(duplicate().getByTestId("invoice-void-mark")).toHaveTextContent("ยกเลิก");
    expect(original().getByTestId("invoice-void-mark").querySelector("span")!.className).toContain("text-red-200/80");
  });
});

describe("the buyer", () => {
  it("name, the address spaced after its label words and broken at the district, the tax ID without dashes", () => {
    render(paper({ doc: { buyerAddress: "เลขที่ 88 หมู่ 8 ซอย8 ถนนวงเวียนกลาง ตำบลบนบก อำเภอมีไก่ จังหวัดนอนมา 88888", buyerBranch: "00000" } }));
    expect(original().getByTestId("invoice-buyer-name")).toHaveTextContent("คุณสมใจ (สำนักงานใหญ่)");
    expect(original().getByTestId("invoice-buyer-address").textContent).toBe("เลขที่ 88 หมู่ 8 ซอย 8 ถนน วงเวียนกลาง ตำบล บนบก\nอำเภอ มีไก่ จังหวัด นอนมา 88888");
    expect(original().getByText("เลขประจำตัวผู้เสียภาษี 0105551132071")).toBeInTheDocument();
  });

  it("ours: name, branch, tax ID and phone", () => {
    render(paper());
    expect(original().getByText("เลขประจำตัวผู้เสียภาษี 0125569024424")).toBeInTheDocument();
    expect(original().getByText("โทร. 0620129895")).toBeInTheDocument();
  });
});

describe("the items", () => {
  it("the nine columns, the sample's headings, the unit's empty", () => {
    render(paper());
    const heads = [...original().getByTestId("invoice-paper-items").querySelectorAll("thead th")].map((th) => th.textContent);
    expect(heads).toEqual(["#", "รายละเอียด", "จำนวน", "", "ราคาต่อหน่วย", "ส่วนลด", "ภาษี", "หัก ณ ที่จ่าย", "มูลค่า"]);
  });

  it("each row: number, name, qty, unit, price, discount, 7 %, ไม่หัก, value", () => {
    render(paper());
    const rows = [...original().getByTestId("invoice-paper-items").querySelectorAll("tbody tr.bn-row")];
    expect(rows).toHaveLength(2);
    expect([...rows[0].querySelectorAll("td")].map((td) => td.textContent)).toEqual(["1", "เครื่อง Thickness", "1", "เครื่อง", "15,000.00", "", "7 %", "ไม่หัก", "15,000.00"]);
    expect([...rows[1].querySelectorAll("td")].map((td) => td.textContent)[0]).toBe("2");
  });

  it("no lines at all (a form with nothing in it yet) still draws — the table empty, the totals 0.00, even with a customer that withholds", () => {
    render(paper({ whtPercent: 3, doc: { lines: [], subtotalSatang: 0, vatBaseSatang: 0, vatSatang: 0, totalSatang: 0 } }));
    expect(original().getByTestId("invoice-paper-items").querySelectorAll("tbody tr")).toHaveLength(0);
    expect(totalOf("จำนวนเงินรวมทั้งสิ้น")).toBe("0.00");
    expect(totalOf("หักภาษี ณ ที่จ่ายทั้งสิ้น")).toBe("0.00");
    expect(totalOf("ยอดจ่าย")).toBe("0.00");
  });

  it("lines of no value (nothing typed yet), a service among them, with a customer that withholds — no break, nothing withheld", () => {
    const blank = { ...SERVICE, qty: 0, unitPriceSatang: 0, amountSatang: 0 };
    render(paper({ whtPercent: 3, doc: { lines: [blank, { ...GOODS, qty: 0, unitPriceSatang: 0, amountSatang: 0 }], subtotalSatang: 0, vatBaseSatang: 0, vatSatang: 0, totalSatang: 0 } }));
    expect(original().getByTestId("invoice-paper-items").querySelectorAll("tbody tr.bn-row")).toHaveLength(2);
    expect(totalOf("หักภาษี ณ ที่จ่ายทั้งสิ้น")).toBe("0.00");
    expect(totalOf("ยอดจ่าย")).toBe("0.00");
  });

  it("a discount bigger than the bill (a negative base while it is being typed) still draws", () => {
    render(paper({ whtPercent: 3, doc: { lines: [SERVICE], discountSatang: 2_000_000, vatBaseSatang: -500_000, vatSatang: -35_000, totalSatang: -535_000 } }));
    expect(original().getByTestId("invoice-paper-items")).toBeInTheDocument();
    expect(totalOf("หักภาษี ณ ที่จ่ายทั้งสิ้น")).toBe("0.00");
  });

  it("a line's discount is in its column and comes off its value", () => {
    render(paper({ doc: { lines: [{ ...GOODS, discountSatang: 100_000, amountSatang: 1_400_000 }] } }));
    const tds = [...original().getByTestId("invoice-paper-items").querySelectorAll("tbody tr.bn-row td")].map((td) => td.textContent);
    expect(tds[5]).toBe("1,000.00");
    expect(tds[8]).toBe("14,000.00");
  });

  it("a machine line with serials prints 'S/N: A1, A2' under its name, on a line of its own", () => {
    render(paper({ doc: { lines: [{ ...GOODS, isMachine: true, serials: "A1\nA2" }] } }));
    const cell = original().getByTestId("invoice-paper-items").querySelector("tbody tr.bn-row td:nth-child(2)") as HTMLElement;
    expect(cell.firstChild!.textContent).toBe("เครื่อง Thickness");
    const detailLine = cell.querySelector("span")!;
    expect(detailLine.textContent).toBe("S/N: A1, A2");
    expect(detailLine.className).toContain("block");
    // Both copies print it.
    expect(duplicate().getByText("S/N: A1, A2")).toBeInTheDocument();
  });

  describe("a line's description (v62 — the owner's sample: 'เครื่อง Thickness' then '0.001 ความละเอียด')", () => {
    const nameCell = (scope = original()) => scope.getByTestId("invoice-paper-items").querySelector("tbody tr.bn-row td:nth-child(2)") as HTMLElement;

    it("prints under the name, on a line of its own — and in both copies", () => {
      render(paper({ doc: { lines: [{ ...GOODS, description: "0.001 ความละเอียด" }] } }));
      const cell = nameCell();
      expect(cell.firstChild!.textContent).toBe("เครื่อง Thickness");
      const spans = [...cell.querySelectorAll("span")];
      expect(spans.map((s) => s.textContent)).toEqual(["0.001 ความละเอียด"]);
      expect(spans[0].className).toContain("block");
      expect(spans[0].className).toContain("whitespace-pre-line");
      expect(duplicate().getByText("0.001 ความละเอียด")).toBeInTheDocument();
    });

    it("keeps its line breaks (it is plain text printed pre-line)", () => {
      render(paper({ doc: { lines: [{ ...GOODS, description: "บรรทัดแรก\nบรรทัดสอง" }] } }));
      expect(nameCell().querySelector("span")!.textContent).toBe("บรรทัดแรก\nบรรทัดสอง");
    });

    it("comes BEFORE the S/N line of a machine", () => {
      render(paper({ doc: { lines: [{ ...GOODS, isMachine: true, serials: "A1\nA2", description: "0.001 ความละเอียด" }] } }));
      expect([...nameCell().querySelectorAll("span")].map((s) => s.textContent)).toEqual(["0.001 ความละเอียด", "S/N: A1, A2"]);
    });

    it("a blank one (empty, spaces only, or none at all) prints nothing extra — no empty line under the name", () => {
      render(paper({ doc: { lines: [{ ...GOODS, description: "" }, { ...GOODS, description: "   " }, GOODS] } }));
      const cells = [...original().getByTestId("invoice-paper-items").querySelectorAll("tbody tr.bn-row td:nth-child(2)")];
      expect(cells).toHaveLength(3);
      for (const c of cells) expect(c.querySelector("span")).toBeNull();
    });

    it("a machine without serials, with a description: just the description", () => {
      render(paper({ doc: { lines: [{ ...GOODS, isMachine: true, serials: "", description: "รุ่นพิเศษ" }] } }));
      expect([...nameCell().querySelectorAll("span")].map((s) => s.textContent)).toEqual(["รุ่นพิเศษ"]);
    });
  });

  it("a line without serials is its name alone", () => {
    render(paper({ doc: { lines: [{ ...GOODS, isMachine: true, serials: " , " }, { ...GOODS, name: "ปากกา" }] } }));
    const cells = [...original().getByTestId("invoice-paper-items").querySelectorAll("tbody tr.bn-row td:nth-child(2)")];
    for (const c of cells) expect(c.querySelector("span")).toBeNull();
    expect(original().queryByText(/S\/N/)).toBeNull();
  });
});

describe("the totals — the sample's figures", () => {
  it("รวมเป็นเงิน … ยอดจ่าย, the amount in words, and no deduction rows the sample does not have", () => {
    render(paper());
    expect(totalOf("รวมเป็นเงิน")).toBe("30,000.00");
    expect(totalOf("มูลค่าที่ไม่มี/ยกเว้นภาษี")).toBe("0.00");
    expect(totalOf("มูลค่าที่คำนวณภาษี")).toBe("30,000.00");
    expect(totalOf("ภาษีมูลค่าเพิ่ม")).toBe("2,100.00");
    expect(totalOf("จำนวนเงินรวมทั้งสิ้น")).toBe("32,100.00");
    expect(original().getByTestId("invoice-baht-text")).toHaveTextContent("(สามหมื่นสองพันหนึ่งร้อยบาทถ้วน)");
    expect(totalOf("หักภาษี ณ ที่จ่ายทั้งสิ้น")).toBe("0.00");
    expect(totalOf("ยอดจ่าย")).toBe("32,100.00");
    expect(original().queryByText("หักส่วนลด")).toBeNull();
    expect(original().queryByText(/หักเงินมัดจำ/)).toBeNull();
    expect(original().queryByText("หักลดหนี้")).toBeNull();
    expect(original().queryByText("หักรับชำระแล้ว")).toBeNull();
    expect(original().getByTestId("invoice-totals-rule")).toBeInTheDocument();
  });

  it("the old layout's words are gone", () => {
    render(paper());
    for (const gone of ["ผู้ส่งสินค้า", "ผู้มีอำนาจลงนาม", "มูลค่าก่อนภาษีมูลค่าเพิ่ม", "ลำดับ", "จำนวนเงิน"]) {
      expect(original().queryByText(gone), gone).toBeNull();
    }
  });

  it("with a service and the customer withholding 3 %: that row 3 %, the goods row ไม่หัก, 3 % of the service base off, ยอดจ่าย = total − it", () => {
    render(paper({ whtPercent: 3, doc: { lines: [GOODS, SERVICE] } }));
    const rows = [...original().getByTestId("invoice-paper-items").querySelectorAll("tbody tr.bn-row")];
    const wht = (r: Element) => r.querySelectorAll("td")[7].textContent;
    expect(wht(rows[0])).toBe("ไม่หัก");
    expect(wht(rows[1])).toBe("3 %");
    expect(totalOf("จำนวนเงินรวมทั้งสิ้น")).toBe("32,100.00");
    // 3 % of the 15,000.00 of services (the VAT base is shared by the lines' amounts).
    expect(totalOf("หักภาษี ณ ที่จ่ายทั้งสิ้น")).toBe("450.00");
    expect(totalOf("ยอดจ่าย")).toBe("31,650.00");
  });

  it("the rate without a service line: nothing withheld, every row ไม่หัก", () => {
    render(paper({ whtPercent: 3 }));
    for (const r of original().getByTestId("invoice-paper-items").querySelectorAll("tbody tr.bn-row")) expect(r.querySelectorAll("td")[7].textContent).toBe("ไม่หัก");
    expect(totalOf("หักภาษี ณ ที่จ่ายทั้งสิ้น")).toBe("0.00");
  });

  it("no rate given: a service row says ไม่หัก too (the default is 0)", () => {
    render(paper({ doc: { lines: [SERVICE] } }));
    expect(original().getByTestId("invoice-paper-items").querySelector("tbody tr.bn-row td:nth-child(8)")!.textContent).toBe("ไม่หัก");
  });

  it("no VAT: the rows say - and the VAT is 0.00", () => {
    render(paper({ doc: { vatRate: 0, vatSatang: 0, totalSatang: 3_000_000, isTaxInvoice: false } }));
    expect(original().getByTestId("invoice-paper-items").querySelector("tbody tr.bn-row td:nth-child(7)")!.textContent).toBe("-");
    expect(totalOf("ภาษีมูลค่าเพิ่ม")).toBe("0.00");
    expect(totalOf("มูลค่าที่ไม่มี/ยกเว้นภาษี")).toBe("30,000.00");
    expect(totalOf("มูลค่าที่คำนวณภาษี")).toBe("0.00");
  });

  it("a bill discount and a deposit: their rows; an inclusive deposit comes off with its VAT", () => {
    // 1,070.00 with VAT, less a deposit of 300.00 before VAT (321.00 with it) → 749.00
    render(paper({
      doc: {
        priceMode: "inclusive", discountSatang: 0, depositSatang: 30_000, vatBaseSatang: 70_000, vatSatang: 4_900, totalSatang: 74_900, subtotalSatang: 107_000,
        lines: [{ ...GOODS, name: "ปั๊มน้ำ", unitPriceSatang: 107_000, amountSatang: 107_000 }],
      },
    }));
    expect(totalOf("หักเงินมัดจำ (รวม VAT)")).toBe("321.00");
    expect(totalOf("จำนวนเงินรวมทั้งสิ้น")).toBe("749.00");
    expect(original().getByText("ราคาสินค้า/บริการรวมภาษีมูลค่าเพิ่มแล้ว")).toBeInTheDocument();
  });

  it("a bill discount has its row", () => {
    render(paper({ doc: { discountSatang: 100_000, vatBaseSatang: 2_900_000, vatSatang: 203_000, totalSatang: 3_103_000 } }));
    expect(totalOf("หักส่วนลด")).toBe("1,000.00");
    expect(totalOf("จำนวนเงินรวมทั้งสิ้น")).toBe("31,030.00");
  });
});

describe("the note and the signatures", () => {
  it("the note under หมายเหตุ", () => {
    render(paper());
    expect(original().getByText("หมายเหตุ")).toBeInTheDocument();
    expect(original().getByText("เทสหมายเหตุ")).toBeInTheDocument();
  });

  it("no note: no หมายเหตุ", () => {
    render(paper({ doc: { note: "" } }));
    expect(original().queryByText("หมายเหตุ")).toBeNull();
  });

  it("'ในนาม {customer}' + ผู้รับสินค้า / บริการ, 'ในนาม {us}' + ผู้อนุมัติ — each with a วันที่ line — on both copies", () => {
    render(paper());
    for (const copy of [original(), duplicate()]) {
      const sign = within(copy.getByTestId("invoice-signatures"));
      expect(sign.getByText("ในนาม คุณสมใจ")).toBeInTheDocument();
      expect(sign.getByText("ผู้รับสินค้า / บริการ")).toBeInTheDocument();
      expect(sign.getByText("ในนาม บริษัท โปรฟิน แล็บสเกล จำกัด")).toBeInTheDocument();
      expect(sign.getByText("ผู้อนุมัติ")).toBeInTheDocument();
      expect(sign.getAllByText("วันที่")).toHaveLength(2);
    }
  });

  it("the customer's pair is on the left, ours on the right", () => {
    render(paper());
    const sign = original().getByTestId("invoice-signatures");
    const names = [...sign.querySelectorAll(":scope > div > p")].map((p) => p.textContent);
    expect(names).toEqual(["ในนาม คุณสมใจ", "ในนาม บริษัท โปรฟิน แล็บสเกล จำกัด"]);
  });

  it("a missing name is —", () => {
    render(paper({ seller: { ...SELLER, name: "" }, doc: { buyerName: "" } }));
    const sign = within(original().getByTestId("invoice-signatures"));
    expect(sign.getAllByText("ในนาม —")).toHaveLength(2);
  });
});

describe("what is never on the paper", () => {
  it("nothing names FlowAccount — no footer, no credit — in any case", () => {
    const { container } = render(paper({ voided: false }));
    expect(container.innerHTML).not.toMatch(/flowaccount/i);
    expect(container.textContent).not.toMatch(/flowaccount/i);
    expect(container.textContent).not.toContain("เราใช้");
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
  paper: "the invoice's paper",
  prefix: "invoice",
  role: "ผู้อนุมัติ",
  roleConstant: INVOICE_OUR_SIGN_ROLE,
  draw: (fields) => paper({ doc: fields }),
});
