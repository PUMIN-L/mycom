/**
 * The credit note's paper (CreditNotePaper.tsx, ใบลดหนี้) in the owner's FlowAccount credit-note sample (2026-12-11) — navy
 * (#0b4792), on the shared A4 SheetPaper like the invoice's: the title "ใบลดหนี้/ใบกำกับภาษี" in the LARGE size, ต้นฉบับ then สำเนา,
 * the details box (เลขที่, วันที่, เครดิต, ครบกำหนด, ผู้ขาย, อ้างอิง) with ชื่องาน under it, the invoice's nine columns with each
 * line's description, the totals (the three values of the adjustment, an empty row, then the invoice's own rows), หมายเหตุ
 * ("สาเหตุ: …" + the remark) and the two signature pairs. The sample's data is used throughout (CN2026120001 against
 * INV2026120003, a 15,000.00 item off a 120,000.00 invoice).
 *
 * The sheet machinery itself (measuring, pagination, the options) is guarded in accountingSheetPaper.test.tsx.
 */
import { createRef } from "react";
import { render, within, cleanup } from "@testing-library/react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import CreditNotePaper, { CREDIT_NOTE_OUR_SIGN_ROLE, type CreditNotePaperHandle, type CreditPaperDocument } from "@/app/accounting/credit-notes/CreditNotePaper";
import { measureBillingPaper } from "@/app/accounting/billing-notes/measureBillingPaper";
import { BILLING_PAPER_CSS, CREDIT_NOTE_NAVY, INVOICE_BLUE } from "@/app/accounting/billing-notes/billingPaperStyle";
import { PAPER_PRINT_CSS } from "@/app/accounting/paperPrint";
import { BUILTIN_LOGO_URL } from "@/app/lib/quotationLogo";
import { describeOurSignature } from "../helpers/ourSignatureOnPaper";

// jsdom has no layout: without a measure the paper is one sheet per copy.
vi.mock("@/app/accounting/billing-notes/measureBillingPaper", () => ({ measureBillingPaper: vi.fn(() => null) }));
const measure = vi.mocked(measureBillingPaper);

const NAVY = "#0b4792";
const NAVY_RGB = "rgb(11, 71, 146)";

const SELLER = { name: "บริษัท โปรฟิน แล็บสเกล จำกัด", address: "93 ซอยงามวงศ์วาน 27 อำเภอเมืองนนทบุรี จังหวัดนนทบุรี 11000", taxId: "0125569024424", branchCode: "00000", phone: "0620129895", email: "" };
const REASON = "รับคืนสินค้า เนื่องจากชำรุดเสียหาย / ไม่ตรงตามตัวอย่างหรือคำพรรณนา";

const ITEM = {
  lineType: "goods" as const, productId: "", name: "เครื่อง Thickness", description: "0.001 ความละเอียด", qty: 1, unit: "เครื่อง",
  unitPriceSatang: 1_500_000, discountSatang: 0, isMachine: false, serials: "", warrantyMonths: null, amountSatang: 1_500_000,
};

/** The sample: a 15,000.00 item off an invoice of 120,000.00, 7 % VAT — 16,050.00 in all. */
const DOC: CreditPaperDocument = {
  docNo: "CN2026120001",
  status: "issued",
  isTaxInvoice: true,
  issueDate: "2026-12-10",
  buyerName: "บริษัท ทดสอบ จำกัด",
  buyerAddress: "157,159 ซอยเอกชัย 85 แขวงท่าข้าม เขตบางขุนเทียน กรุงเทพมหานคร 10150",
  buyerTaxId: "0105551132071",
  buyerBranch: "00000",
  projectName: "เทสโปรเจค",
  priceMode: "exclusive",
  vatRate: 7,
  refValueSatang: 12_000_000,
  discountSatang: 0,
  vatBaseSatang: 1_500_000,
  vatSatang: 105_000,
  totalSatang: 1_605_000,
  note: REASON,
  remark: "เทสหมายเหตุ",
  salespersonName: "Pumin Lomwong",
  lines: [ITEM],
};
/** The invoice it lowers: INV2026120003 of 2026-12-01, 30 days of credit. */
const INVOICE = { docNo: "INV2026120003", issueDate: "2026-12-01", creditDays: 30 };

type PaperProps = Partial<Omit<Parameters<typeof CreditNotePaper>[0], "doc" | "invoice">> & { doc?: Partial<CreditPaperDocument>; invoice?: Parameters<typeof CreditNotePaper>[0]["invoice"] };
function paper({ doc, invoice = INVOICE, ...rest }: PaperProps = {}) {
  return <CreditNotePaper seller={SELLER} invoice={invoice} {...rest} doc={{ ...DOC, ...doc }} />;
}

beforeEach(() => measure.mockReturnValue(null));
afterEach(cleanup);

const copyEl = (kind: "original" | "duplicate") => document.querySelector(`[data-testid="credit-copy-${kind}"]`) as HTMLElement;
const original = () => within(copyEl("original"));
const duplicate = () => within(copyEl("duplicate"));
/** The labels and values of the ruled box of the original, in order. */
const detailsBox = (root: HTMLElement = copyEl("original")) => {
  const dl = root.querySelector(".bn-details") as HTMLElement;
  return {
    labels: [...dl.querySelectorAll("dt")].map((e) => e.textContent),
    values: [...dl.querySelectorAll("dd")].map((e) => e.textContent),
  };
};
const detail = (label: string) => original().getByText(label, { selector: "dt" }).nextElementSibling as HTMLElement;
const totalRows = (root: HTMLElement = copyEl("original")) => [...root.querySelectorAll<HTMLElement>('[data-testid="credit-paper-totals"] [data-row]')];
const rowOf = (key: string) => totalRows().find((r) => r.getAttribute("data-row") === key)!;
const amountOf = (key: string) => rowOf(key).querySelector("[data-amount]")?.textContent ?? null;
const noteText = () => (copyEl("original").querySelector(".bn-note p.whitespace-pre-line") as HTMLElement | null)?.textContent ?? null;

describe("the title", () => {
  it("a tax credit note: ใบลดหนี้/ใบกำกับภาษี (no spaces round the /) in the LARGE size — the billing note's 21 pt, not the invoice's small one", () => {
    render(paper());
    for (const copy of [original(), duplicate()]) {
      const title = copy.getByText("ใบลดหนี้/ใบกำกับภาษี");
      expect(title.className).toContain("bn-title");
      expect(title.className).not.toContain("bn-title-small");
    }
    expect(document.body.textContent).not.toContain("ใบลดหนี้ / ใบกำกับภาษี");
  });

  it("not a tax credit note: just ใบลดหนี้", () => {
    render(paper({ doc: { isTaxInvoice: false } }));
    const title = original().getByText("ใบลดหนี้", { selector: ".bn-title" });
    expect(title.className).not.toContain("bn-title-small");
    expect(original().queryByText(/ใบกำกับภาษี/)).toBeNull();
  });

  it("is navy, #0b4792 — one constant, and not the invoice's blue", () => {
    expect(CREDIT_NOTE_NAVY).toBe(NAVY);
    expect(CREDIT_NOTE_NAVY).not.toBe(INVOICE_BLUE);
    render(paper());
    for (const copy of [original(), duplicate()]) expect(copy.getByText("ใบลดหนี้/ใบกำกับภาษี")).toHaveStyle({ color: NAVY_RGB });
  });
});

describe("a printable paper: ต้นฉบับ then สำเนา, in the navy", () => {
  it("is the print root, with an original and a copy and the print stylesheet; every test id is credit-…", () => {
    const { container } = render(paper());
    const root = container.querySelector('[data-testid="credit-paper"]')!;
    expect(root.hasAttribute("data-print-root")).toBe(true);
    expect(container.querySelector('[data-testid="credit-copy-original"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="credit-copy-duplicate"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="credit-sheet"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="credit-measurer"]')).not.toBeNull();
    expect(container.querySelector('[data-testid^="invoice-"], [data-testid^="billing-"]')).toBeNull();
    expect([...container.querySelectorAll("style")].map((s) => s.textContent)).toEqual([PAPER_PRINT_CSS, BILLING_PAPER_CSS]);
  });

  it("the copy words are 'ต้นฉบับ (เอกสารออกเป็นชุด)' on the original and 'สำเนา (เอกสารออกเป็นชุด)' on the copy, never the other way", () => {
    render(paper());
    expect(original().getByTestId("credit-copy-label")).toHaveTextContent("ต้นฉบับ (เอกสารออกเป็นชุด)");
    expect(duplicate().getByTestId("credit-copy-label")).toHaveTextContent("สำเนา (เอกสารออกเป็นชุด)");
    expect(copyEl("original").textContent).not.toContain("สำเนา");
    expect(copyEl("duplicate").textContent).not.toContain("ต้นฉบับ");
  });

  it("the copy's triangle is on the copy only, filled with the navy", () => {
    const { container } = render(paper());
    const corners = container.querySelectorAll('[data-testid="credit-copy-corner"]');
    expect(corners).toHaveLength(1);
    expect(copyEl("duplicate").contains(corners[0])).toBe(true);
    expect(corners[0].querySelector("polygon")!.getAttribute("fill")).toBe(NAVY);
  });

  it("every label — title, copy word, the details, ลูกค้า, the totals, หมายเหตุ — is the navy; nothing is the invoice's blue or the billing note's purple", () => {
    const { container } = render(paper());
    for (const copy of [original(), duplicate()]) {
      for (const label of ["เลขที่", "วันที่", "เครดิต", "ครบกำหนด", "ผู้ขาย", "อ้างอิง", "ชื่องาน"]) {
        expect(copy.getByText(label, { selector: "dt" }), label).toHaveStyle({ color: NAVY_RGB });
      }
      expect(copy.getByText("ลูกค้า")).toHaveStyle({ color: NAVY_RGB });
      expect(copy.getByText("หมายเหตุ")).toHaveStyle({ color: NAVY_RGB });
      for (const label of ["มูลค่าตามเอกสารเดิม", "มูลค่าที่ถูกต้อง", "ผลต่าง", "รวมเป็นเงิน", "มูลค่าที่ไม่มี/ยกเว้นภาษี", "มูลค่าที่คำนวณภาษี", "ภาษีมูลค่าเพิ่ม", "จำนวนเงินรวมทั้งสิ้น", "หักภาษี ณ ที่จ่ายทั้งสิ้น", "ยอดจ่าย"]) {
        expect(copy.getByText(label), label).toHaveStyle({ color: NAVY_RGB });
      }
    }
    for (const label of container.querySelectorAll('[data-testid="credit-copy-label"]')) expect(label).toHaveStyle({ color: NAVY_RGB });
    expect(container.innerHTML).not.toMatch(/#754595|rgb\(117, 69, 149\)|#2c97ce|rgb\(44, 151, 206\)/i);
  });

  // The owner moved it on 2026-12-18 (it was the website's small logo BESIDE our name on every accounting paper): the new PROFINLAB
  // logo ABOVE the name, as on the quotation. The rule is guarded for all five papers in accountingPaperLogo.test.tsx.
  it("the logo is ABOVE our name, as on the quotation: the built-in PROFINLAB logo, before the name, not beside it", () => {
    render(paper());
    const logo = original().getByRole("img", { name: "โลโก้บริษัท" });
    const name = original().getByTestId("credit-seller-name");
    expect(logo).toHaveClass("bn-logo-above");
    expect(logo).toHaveAttribute("src", BUILTIN_LOGO_URL);
    expect(logo.compareDocumentPosition(name) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(logo.parentElement).toHaveClass("bn-head-left");
    expect(logo.closest(".flex")).toBeNull();
    expect(name).toHaveTextContent("บริษัท โปรฟิน แล็บสเกล จำกัด (สำนักงานใหญ่)");
  });

  it("the customer is the document's: name, tax ID without dashes", () => {
    render(paper());
    expect(original().getByTestId("credit-buyer-name")).toHaveTextContent("บริษัท ทดสอบ จำกัด (สำนักงานใหญ่)");
    expect(copyEl("original").textContent).toContain("เลขประจำตัวผู้เสียภาษี 0105551132071");
  });

  it("a paper that is only looked at (printable false): the original's sheet alone — no copy, no copy word, not the print root", () => {
    const { container } = render(paper({ printable: false }));
    expect(container.querySelector('[data-testid="credit-copy-duplicate"]')).toBeNull();
    expect(container.querySelector('[data-testid="credit-copy-label"]')).toBeNull();
    expect(container.querySelector('[data-testid="credit-paper"]')!.hasAttribute("data-print-root")).toBe(false);
    expect([...container.querySelectorAll("style")].map((s) => s.textContent)).toEqual([BILLING_PAPER_CSS]);
  });
});

describe("the details box", () => {
  it("the six rows, in this order: เลขที่ · วันที่ · เครดิต · ครบกำหนด · ผู้ขาย · อ้างอิง", () => {
    render(paper());
    const { labels, values } = detailsBox();
    expect(labels).toEqual(["เลขที่", "วันที่", "เครดิต", "ครบกำหนด", "ผู้ขาย", "อ้างอิง"]);
    expect(values).toEqual(["CN2026120001", "10/12/2026", "30 วัน", "09/01/2027", "Pumin Lomwong", "INV2026120003 (01/12/2026)"]);
  });

  it("the copy has the same box", () => {
    render(paper());
    expect(detailsBox(copyEl("duplicate"))).toEqual(detailsBox(copyEl("original")));
  });

  it("เครดิต is the INVOICE's credit days counted from the CREDIT NOTE's date (not the invoice's own due date)", () => {
    // Invoice of 1 Dec with 7 days of credit; the credit note is of 10 Dec → 7 days from 10 Dec = 17/12/2026.
    render(paper({ invoice: { ...INVOICE, creditDays: 7 } }));
    expect(detail("เครดิต")).toHaveTextContent("7 วัน");
    expect(detail("ครบกำหนด")).toHaveTextContent("17/12/2026");
  });

  it("with no credit days on the invoice (null, or 0): — and —", () => {
    for (const creditDays of [null, 0]) {
      cleanup();
      render(paper({ invoice: { ...INVOICE, creditDays } }));
      expect(detail("เครดิต").textContent).toBe("—");
      expect(detail("ครบกำหนด").textContent).toBe("—");
    }
  });

  it("ผู้ขาย is the salesperson's name — and — when there is none", () => {
    render(paper({ doc: { salespersonName: "" } }));
    expect(detail("ผู้ขาย").textContent).toBe("—");
    cleanup();
    render(paper({ doc: { salespersonName: undefined } }));
    expect(detail("ผู้ขาย").textContent).toBe("—");
  });

  it("อ้างอิง is just the invoice's number when it has no date; — when there is no invoice (or it has no number)", () => {
    render(paper({ invoice: { ...INVOICE, issueDate: "" } }));
    expect(detail("อ้างอิง").textContent).toBe("INV2026120003");
    cleanup();
    render(paper({ invoice: null }));
    expect(detail("อ้างอิง").textContent).toBe("—");
    expect(detail("เครดิต").textContent).toBe("—");
    cleanup();
    render(paper({ invoice: { ...INVOICE, docNo: null } }));
    expect(detail("อ้างอิง").textContent).toBe("—");
  });

  it("a credit note with no number yet says so (a draft being written)", () => {
    render(paper({ doc: { docNo: null } }));
    expect(detail("เลขที่").textContent).toBe("(ได้เลขตอนออกเอกสาร)");
  });

  it("ชื่องาน is UNDER the ruled box, in the details-after block — not in the box — and only when filled", () => {
    render(paper());
    const after = copyEl("original").querySelector(".bn-details-after") as HTMLElement;
    expect(after.querySelector("dt")!.textContent).toBe("ชื่องาน");
    expect(after.querySelector("dd")!.textContent).toBe("เทสโปรเจค");
    expect(detailsBox().labels).not.toContain("ชื่องาน");
    cleanup();
    render(paper({ doc: { projectName: "   " } }));
    expect(copyEl("original").querySelector(".bn-details-after")).toBeNull();
  });
});

describe("the items", () => {
  it("the invoice's nine columns, in its words", () => {
    render(paper());
    const heads = [...original().getByTestId("credit-paper-items").querySelectorAll("thead th")].map((th) => th.textContent);
    expect(heads).toEqual(["#", "รายละเอียด", "จำนวน", "", "ราคาต่อหน่วย", "ส่วนลด", "ภาษี", "หัก ณ ที่จ่าย", "มูลค่า"]);
  });

  it("the credit note's line: its name, its description UNDER the name, then quantity, unit, price, VAT and value", () => {
    render(paper());
    const rows = [...original().getByTestId("credit-paper-items").querySelectorAll("tbody tr.bn-row")];
    expect(rows).toHaveLength(1);
    const cells = [...rows[0].querySelectorAll("td")];
    expect(cells.map((c) => c.textContent)).toEqual(["1", "เครื่อง Thickness0.001 ความละเอียด", "1", "เครื่อง", "15,000.00", "", "7 %", "ไม่หัก", "15,000.00"]);
    // The name first, then the description on a line of its own (a block, its line breaks kept).
    expect(cells[1].firstChild!.textContent).toBe("เครื่อง Thickness");
    const under = cells[1].querySelector("span.block") as HTMLElement;
    expect(under.textContent).toBe("0.001 ความละเอียด");
    expect(under.className).toContain("whitespace-pre-line");
  });

  it("a machine's serial numbers follow the description (S/N: …) — the lines are laid out as the invoice's are", () => {
    render(paper({ doc: { lines: [{ ...ITEM, isMachine: true, serials: "A1, A2" }] } }));
    const under = [...original().getByTestId("credit-paper-items").querySelectorAll("tbody tr.bn-row td:nth-child(2) span.block")].map((e) => e.textContent);
    expect(under).toEqual(["0.001 ความละเอียด", "S/N: A1, A2"]);
  });

  it("a line with no description has only its name", () => {
    render(paper({ doc: { lines: [{ ...ITEM, description: "" }] } }));
    const cell = original().getByTestId("credit-paper-items").querySelector("tbody tr.bn-row td:nth-child(2)") as HTMLElement;
    expect(cell.textContent).toBe("เครื่อง Thickness");
    expect(cell.querySelector("span.block")).toBeNull();
  });

  it("a line with no amountSatang of its own (a credit note being written) still prints its value", () => {
    const { amountSatang, ...bare } = ITEM;
    expect(amountSatang).toBe(1_500_000);
    render(paper({ doc: { lines: [bare] } }));
    expect(original().getByTestId("credit-paper-items").querySelector("tbody tr.bn-row td:last-child")!.textContent).toBe("15,000.00");
  });
});

describe("the totals", () => {
  it("the rows, in the sample's order: the three values, the empty row, then the invoice's own", () => {
    render(paper());
    expect(totalRows().map((r) => r.getAttribute("data-row"))).toEqual(["original", "correct", "difference", "gap", "subtotal", "exempt", "taxable", "vat", "grand", "wht", "payable"]);
  });

  it("the amounts: 120,000.00 · 105,000.00 · 15,000.00 · (none) · 15,000.00 · 0.00 · 15,000.00 · 1,050.00 · 16,050.00 · 0.00 · 16,050.00", () => {
    render(paper());
    expect(totalRows().map((r) => r.querySelector("[data-amount]")?.textContent ?? null)).toEqual([
      "120,000.00", "105,000.00", "15,000.00", null, "15,000.00", "0.00", "15,000.00", "1,050.00", "16,050.00", "0.00", "16,050.00",
    ]);
  });

  it("the labels are the sample's, in the navy; every amount is followed by บาท — except the empty row", () => {
    render(paper());
    const labels = totalRows().map((r) => r.querySelector(".bn-tl")?.textContent ?? null);
    expect(labels).toEqual([
      "มูลค่าตามเอกสารเดิม", "มูลค่าที่ถูกต้อง", "ผลต่าง", null, "รวมเป็นเงิน", "มูลค่าที่ไม่มี/ยกเว้นภาษี", "มูลค่าที่คำนวณภาษี", "ภาษีมูลค่าเพิ่ม", "จำนวนเงินรวมทั้งสิ้น", "หักภาษี ณ ที่จ่ายทั้งสิ้น", "ยอดจ่าย",
    ]);
    for (const r of totalRows()) {
      if (r.getAttribute("data-row") === "gap") continue;
      expect(r.textContent, r.getAttribute("data-row") ?? "").toContain("บาท");
    }
  });

  it("the empty row draws an empty line: no amount, no บาท, no label — just a non-breaking space that keeps a text line's height", () => {
    render(paper());
    const gap = rowOf("gap");
    expect(gap.querySelector("[data-amount]")).toBeNull();
    expect(gap.textContent).not.toContain("บาท");
    expect(gap.textContent).toBe("\u00a0");
    expect(gap.querySelector(".bn-tb")).toBeNull();
  });

  it("the spacing: bn-trow-b on correct, difference, the empty row and the รวมเป็นเงิน after it — NOT on the first (มูลค่าตามเอกสารเดิม)", () => {
    render(paper());
    const has = (key: string, cls: string) => rowOf(key).className.split(/\s+/).includes(cls);
    expect(rowOf("original").className.trim()).toBe("bn-trow");
    for (const key of ["correct", "difference", "gap", "subtotal"]) expect(has(key, "bn-trow-b"), key).toBe(true);
    // The rest are the invoice's own: the exempt row's bigger gap, the tax rows' smaller one.
    expect(has("exempt", "bn-trow-b1")).toBe(true);
    for (const key of ["taxable", "vat", "grand"]) expect(has(key, "bn-trow-b"), key).toBe(true);
    for (const key of ["wht", "payable"]) expect(rowOf(key).className.trim(), key).toBe("bn-trow");
  });

  it("the amount in words sits on the grand total's row, with the rule under it, as on the invoice", () => {
    const { container } = render(paper());
    expect(within(rowOf("grand")).getByTestId("credit-baht-text")).toHaveTextContent("(หนึ่งหมื่นหกพันห้าสิบบาทถ้วน)");
    expect(container.querySelectorAll('[data-testid="credit-totals-rule"]').length).toBeGreaterThan(0);
  });

  it("a credit note of an OLD sort (its original value never kept): the original is its own difference, so the correct value is 0.00", () => {
    render(paper({ doc: { refValueSatang: null } }));
    expect(amountOf("original")).toBe("15,000.00");
    expect(amountOf("correct")).toBe("0.00");
    expect(amountOf("difference")).toBe("15,000.00");
  });

  it("services: the customer's usual rate is withheld on them — 3 % of 15,000.00 is 450.00, ยอดจ่าย 15,600.00 — and the row says 3 %", () => {
    render(paper({ whtPercent: 3, doc: { lines: [{ ...ITEM, lineType: "service", unit: "งาน" }] } }));
    expect(amountOf("wht")).toBe("450.00");
    expect(amountOf("payable")).toBe("15,600.00");
    expect(original().getByTestId("credit-paper-items").querySelector("tbody tr.bn-row td:nth-child(8)")!.textContent).toBe("3 %");
  });

  it("goods are never withheld, whatever the customer's rate", () => {
    render(paper({ whtPercent: 3 }));
    expect(amountOf("wht")).toBe("0.00");
    expect(amountOf("payable")).toBe("16,050.00");
  });

  it("no rate given: nothing withheld, even on services", () => {
    render(paper({ doc: { lines: [{ ...ITEM, lineType: "service" }] } }));
    expect(amountOf("wht")).toBe("0.00");
  });

  it("an inclusive-price credit note says 'ราคาสินค้า/บริการรวมภาษีมูลค่าเพิ่มแล้ว', as the invoice does", () => {
    render(paper({ doc: { priceMode: "inclusive", lines: [{ ...ITEM, unitPriceSatang: 1_605_000, amountSatang: 1_605_000 }] } }));
    expect(copyEl("original").textContent).toContain("ราคาสินค้า/บริการรวมภาษีมูลค่าเพิ่มแล้ว");
    cleanup();
    render(paper());
    expect(copyEl("original").textContent).not.toContain("ราคาสินค้า/บริการรวมภาษีมูลค่าเพิ่มแล้ว");
  });

  it("a bill-level discount keeps its หักส่วนลด row after the empty one", () => {
    render(paper({ doc: { discountSatang: 100_000, vatBaseSatang: 1_400_000, vatSatang: 98_000, totalSatang: 1_498_000 } }));
    expect(totalRows().map((r) => r.getAttribute("data-row")).slice(3, 6)).toEqual(["gap", "subtotal", "discount"]);
  });
});

describe("หมายเหตุ", () => {
  it("is 'สาเหตุ: {the reason}', then an EMPTY line, then the remark", () => {
    render(paper());
    expect(noteText()).toBe(`สาเหตุ: ${REASON}\n\nเทสหมายเหตุ`);
    expect(copyEl("original").querySelector(".bn-note p.whitespace-pre-line")!.className).toContain("whitespace-pre-line");
  });

  it("a blank remark ('' or only spaces) adds nothing — just the reason", () => {
    for (const remark of ["", "   ", "\n \n"]) {
      cleanup();
      render(paper({ doc: { remark } }));
      expect(noteText(), JSON.stringify(remark)).toBe(`สาเหตุ: ${REASON}`);
    }
  });

  it("the remark is trimmed, and its own line breaks are kept", () => {
    render(paper({ doc: { remark: "  บรรทัดแรก\nบรรทัดสอง  " } }));
    expect(noteText()).toBe(`สาเหตุ: ${REASON}\n\nบรรทัดแรก\nบรรทัดสอง`);
  });

  it("is on the closing sheet's note box under the หมายเหตุ label; the copy has it too", () => {
    render(paper());
    expect(duplicate().getByText("หมายเหตุ")).toBeInTheDocument();
    expect((copyEl("duplicate").querySelector(".bn-note p.whitespace-pre-line") as HTMLElement).textContent).toBe(`สาเหตุ: ${REASON}\n\nเทสหมายเหตุ`);
  });

  it("a credit note with no reason on record says —, not a bare label", () => {
    render(paper({ doc: { note: "", remark: "" } }));
    expect(noteText()).toBe("สาเหตุ: —");
  });
});

describe("the signatures", () => {
  const sign = (root: HTMLElement) => {
    const box = root.querySelector('[data-testid="credit-signatures"]') as HTMLElement;
    return [...box.children].map((side) => ({
      party: side.children[0].textContent,
      roles: [...side.querySelectorAll(".bn-sig-box p")].map((p) => p.textContent),
    }));
  };

  it("the customer's: ในนาม {customer} over ผู้ส่งสินค้าคืน/ผู้รับบริการ; ours: ในนาม {us} over ผู้อนุมัติ/ผู้รับสินค้าคืน — no spaces round the /", () => {
    render(paper());
    for (const kind of ["original", "duplicate"] as const) {
      expect(sign(copyEl(kind))).toEqual([
        { party: "ในนาม บริษัท ทดสอบ จำกัด", roles: ["ผู้ส่งสินค้าคืน/ผู้รับบริการ", "วันที่"] },
        { party: "ในนาม บริษัท โปรฟิน แล็บสเกล จำกัด", roles: ["ผู้อนุมัติ/ผู้รับสินค้าคืน", "วันที่"] },
      ]);
    }
  });

  it("a missing name is —", () => {
    render(paper({ seller: { ...SELLER, name: "" }, doc: { buyerName: "" } }));
    expect(sign(copyEl("original")).map((s) => s.party)).toEqual(["ในนาม —", "ในนาม —"]);
  });
});

describe("a cancelled credit note", () => {
  it("is stamped ยกเลิก on every sheet — the original's and the copy's", () => {
    render(paper({ doc: { status: "void" } }));
    const marks = document.querySelectorAll('[data-testid="credit-void-mark"]');
    expect(marks).toHaveLength(2);
    for (const mark of marks) expect(mark).toHaveTextContent("ยกเลิก");
  });

  it("an issued one has no stamp", () => {
    render(paper({ doc: { status: "issued" } }));
    expect(document.querySelector('[data-testid="credit-void-mark"]')).toBeNull();
  });

  it("there is no numbered tab in the corner and no draft stamp (this paper has neither)", () => {
    render(paper());
    expect(document.querySelector('[data-testid="credit-draft-mark"]')).toBeNull();
  });
});

describe("the handle for the page's print button", () => {
  it("is SheetPaper's: prepareForPrint() is there and does not throw", async () => {
    const ref = createRef<CreditNotePaperHandle>();
    render(paper({ ref }));
    expect(typeof ref.current?.prepareForPrint).toBe("function");
    await expect(Promise.resolve(ref.current!.prepareForPrint())).resolves.toBeUndefined();
  });
});

// ── Our side's signature picture and date (the owner, 2026-12-16) ──
describeOurSignature({
  paper: "the credit note's paper",
  prefix: "credit",
  role: "ผู้อนุมัติ/ผู้รับสินค้าคืน",
  roleConstant: CREDIT_NOTE_OUR_SIGN_ROLE,
  draw: (fields) => paper({ doc: fields }),
});
