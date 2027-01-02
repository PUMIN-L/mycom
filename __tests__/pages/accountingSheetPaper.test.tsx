/**
 * The shared A4 sheet paper (SheetPaper.tsx) — the machinery of the billing note's paper (fixed sheets,
 * measuring, pagination, ต้นฉบับ + สำเนา in one print root, the copy's corner), made reusable so the invoice
 * paper can stand on it in its own colour (blue) and words. Rendered here directly, as the invoice will use it:
 * `idPrefix="invoice"`, an accent colour, its own copy words, details rows and signatures.
 *
 * The billing note on top of it is guarded by its own tests (accountingBillingPaper / Pages / …), unchanged.
 */
import crypto from "node:crypto";
import { createRef } from "react";
import { render, within, cleanup, fireEvent } from "@testing-library/react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import SheetPaper, { type SheetPaperHandle, type SheetPaperProps, type SheetPaperTable, type SheetPaperTableRow } from "@/app/accounting/SheetPaper";
import { measureBillingPaper, type BillingPaperMeasure } from "@/app/accounting/billing-notes/measureBillingPaper";
import { billingPaperFigures, type PaperInvoiceIn, type PaperRow } from "@/app/lib/accounting/billingPaperTotals";
import { BILLING_SHEET } from "@/app/lib/accounting/billingPages";
import { BILLING_PAPER_CSS } from "@/app/accounting/billing-notes/billingPaperStyle";
import { PAPER_PRINT_CSS } from "@/app/accounting/paperPrint";
import { cloudinaryResized } from "@/app/lib/cloudinaryUrl";
import { LOGO_PRINT_HEIGHT_PX, LOGO_PRINT_MAX_WIDTH_PX } from "@/app/lib/quotationLogo";

// jsdom has no layout: without a measure the paper is one sheet per copy.
vi.mock("@/app/accounting/billing-notes/measureBillingPaper", () => ({ measureBillingPaper: vi.fn(() => null) }));
const measure = vi.mocked(measureBillingPaper);

const ACCENT = "#2c97ce";
const ACCENT_RGB = "rgb(44, 151, 206)";
const SELLER = { name: "บริษัท โปรฟิน แล็บสเกล จำกัด", address: "93 ซอยงามวงศ์วาน 27 อำเภอเมืองนนทบุรี จังหวัดนนทบุรี 11000", taxId: "0125569024424", branchCode: "00000", phone: "0620129895", email: "" };
const INVOICE: PaperInvoiceIn = {
  id: "i1",
  docNo: "INV202612090001",
  issueDate: "2026-12-09",
  priceMode: "exclusive",
  vatRate: 7,
  discountSatang: 0,
  depositSatang: 0,
  vatBaseSatang: 2_000_000,
  vatSatang: 140_000,
  totalSatang: 2_140_000,
  creditedSatang: 0,
  billedSatang: 2_140_000,
  serviceBaseSatang: 500_000,
  lines: [
    { lineType: "goods", name: "เครื่องวัดความหนา", qty: 1, unit: "เครื่อง", unitPriceSatang: 1_500_000, discountSatang: 0 },
    { lineType: "service", name: "ค่าติดตั้ง", qty: 1, unit: "งาน", unitPriceSatang: 500_000, discountSatang: 0 },
  ],
};

const props = (over: Partial<SheetPaperProps> = {}): SheetPaperProps => ({
  idPrefix: "invoice",
  accent: ACCENT,
  title: "ใบแจ้งหนี้/ใบกำกับภาษี",
  copyWords: { original: "ต้นฉบับ (เอกสารออกเป็นชุด)", duplicate: "สำเนา (เอกสารออกเป็นชุด)" },
  details: [
    { label: "เลขที่", value: "INV202612090001" },
    { label: "วันที่", value: "09/12/2026" },
  ],
  seller: SELLER,
  buyer: { name: "คุณสมใจ", address: "157,159 ซอยเอกชัย 85 แขวงท่าข้าม เขตบางขุนเทียน กรุงเทพมหานคร 10150", taxId: "0105551132071", branch: "" },
  figures: billingPaperFigures([INVOICE], 3),
  note: "ชำระภายใน 30 วัน",
  signatures: [
    { party: "ในนาม คุณสมใจ", role: "ผู้รับสินค้า" },
    { party: "ในนาม บริษัท โปรฟิน แล็บสเกล จำกัด", role: "ผู้ส่งสินค้า" },
  ],
  voided: false,
  ...over,
});

beforeEach(() => measure.mockReturnValue(null));
afterEach(cleanup);

const original =() => within(document.querySelector('[data-testid="invoice-copy-original"]') as HTMLElement);
const duplicate = () => within(document.querySelector('[data-testid="invoice-copy-duplicate"]') as HTMLElement);

describe("SheetPaper — test ids carry the prefix", () => {
  it("every id is `invoice-…` and nothing carries a `billing-` id", () => {
    const { container } = render(<SheetPaper {...props()} />);
    expect(container.querySelector('[data-testid="invoice-paper"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="invoice-copy-original"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="invoice-copy-duplicate"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="invoice-measurer"]')).not.toBeNull();
    // One page each in jsdom (no layout): the original's sheet and the copy's.
    expect(container.querySelectorAll('[data-testid="invoice-sheet"]')).toHaveLength(2);
    for (const id of ["invoice-seller-name", "invoice-seller-address", "invoice-buyer-name", "invoice-buyer-address", "invoice-paper-items", "invoice-paper-totals", "invoice-baht-text", "invoice-signatures"]) {
      expect(container.querySelectorAll(`[data-testid="${id}"]`), id).toHaveLength(2);
    }
    expect(container.querySelectorAll('[data-testid="invoice-copy-label"]')).toHaveLength(2);
    expect(container.querySelectorAll('[data-testid="invoice-totals-rule"]').length).toBeGreaterThan(0);
    const ids = [...container.querySelectorAll("[data-testid]")].map((el) => el.getAttribute("data-testid")!);
    expect(ids.filter((id) => id.startsWith("billing-"))).toEqual([]);
  });

  it("the copy label says the copy words — the original's on the original, the copy's on the copy", () => {
    render(<SheetPaper {...props()} />);
    expect(original().getByTestId("invoice-copy-label")).toHaveTextContent("ต้นฉบับ (เอกสารออกเป็นชุด)");
    expect(duplicate().getByTestId("invoice-copy-label")).toHaveTextContent("สำเนา (เอกสารออกเป็นชุด)");
    expect(document.querySelector('[data-testid="invoice-copy-original"]')!.textContent).not.toContain("สำเนา");
    expect(document.querySelector('[data-testid="invoice-copy-duplicate"]')!.textContent).not.toContain("ต้นฉบับ");
  });

  it("the copy's corner is drawn on the copy's sheet only, filled with the accent", () => {
    const { container } = render(<SheetPaper {...props()} />);
    const corners = container.querySelectorAll('[data-testid="invoice-copy-corner"]');
    expect(corners).toHaveLength(1);
    expect(document.querySelector('[data-testid="invoice-copy-duplicate"]')!.contains(corners[0])).toBe(true);
    expect(corners[0].querySelector("polygon")!.getAttribute("fill")).toBe(ACCENT);
  });

  it("with more than one sheet, each says หน้าที่ n/N under the prefixed id", () => {
    // jsdom has no layout, so the measure is stood in for: two rows, each taller than half a sheet.
    measure.mockReturnValue({ bodyTop: 300, tableHead: 30, units: [450, 450], totals: 200, note: 80 });
    const { container } = render(<SheetPaper {...props()} />);
    const numbers = [...container.querySelectorAll('[data-testid="invoice-page-number"]')].map((el) => el.textContent);
    expect(numbers.length).toBeGreaterThan(2);
    expect(numbers.length % 2).toBe(0);
    expect(numbers[0]).toMatch(/^หน้าที่ 1\//);
    expect(container.querySelector('[data-testid="billing-page-number"]')).toBeNull();
  });
});

describe("SheetPaper — the accent colours every label", () => {
  it("the title, the copy word, each details label, ลูกค้า, every totals label and หมายเหตุ", () => {
    const { container } = render(<SheetPaper {...props()} />);
    for (const copy of [original(), duplicate()]) {
      expect(copy.getByText("ใบแจ้งหนี้/ใบกำกับภาษี")).toHaveStyle({ color: ACCENT_RGB });
      expect(copy.getByText("เลขที่", { selector: "dt" })).toHaveStyle({ color: ACCENT_RGB });
      expect(copy.getByText("วันที่", { selector: "dt" })).toHaveStyle({ color: ACCENT_RGB });
      expect(copy.getByText("ลูกค้า")).toHaveStyle({ color: ACCENT_RGB });
      expect(copy.getByText("หมายเหตุ")).toHaveStyle({ color: ACCENT_RGB });
      for (const label of ["รวมเป็นเงิน", "มูลค่าที่คำนวณภาษี", "ภาษีมูลค่าเพิ่ม", "จำนวนเงินรวมทั้งสิ้น", "หักภาษี ณ ที่จ่ายทั้งสิ้น", "ยอดจ่าย"]) {
        expect(copy.getByText(label), label).toHaveStyle({ color: ACCENT_RGB });
      }
    }
    for (const label of container.querySelectorAll('[data-testid="invoice-copy-label"]')) expect(label).toHaveStyle({ color: ACCENT_RGB });
    // Nothing is painted in the billing note's purple.
    expect(container.innerHTML).not.toMatch(/#754595|rgb\(117, 69, 149\)/i);
  });
});

describe("SheetPaper — what it prints", () => {
  it("the details rows, in order, each with its value", () => {
    render(<SheetPaper {...props({ details: [{ label: "เลขที่", value: "INV1" }, { label: "วันที่", value: "09/12/2026" }, { label: "ครบกำหนด", value: "08/01/2027" }] })} />);
    const dl = original().getByText("เลขที่", { selector: "dt" }).closest("dl")!;
    const pairs = [...dl.querySelectorAll("dt")].map((dt) => [dt.textContent, (dt.nextElementSibling as HTMLElement).tagName, dt.nextElementSibling!.textContent]);
    expect(pairs).toEqual([
      ["เลขที่", "DD", "INV1"],
      ["วันที่", "DD", "09/12/2026"],
      ["ครบกำหนด", "DD", "08/01/2027"],
    ]);
    expect(dl.children).toHaveLength(6);
  });

  it("both signature parties and roles, each with วันที่, on both copies", () => {
    render(<SheetPaper {...props()} />);
    for (const copy of [original(), duplicate()]) {
      const sign = copy.getByTestId("invoice-signatures");
      expect(within(sign).getByText("ในนาม คุณสมใจ")).toBeInTheDocument();
      expect(within(sign).getByText("ผู้รับสินค้า")).toBeInTheDocument();
      expect(within(sign).getByText("ในนาม บริษัท โปรฟิน แล็บสเกล จำกัด")).toBeInTheDocument();
      expect(within(sign).getByText("ผู้ส่งสินค้า")).toBeInTheDocument();
      expect(within(sign).getAllByText("วันที่")).toHaveLength(2);
    }
  });

  it("the totals rows with their amounts and the baht text", () => {
    render(<SheetPaper {...props()} />);
    const totals = (label: string) => (original().getByText(label).closest("[data-row]")!.querySelector("[data-amount]") as HTMLElement).textContent;
    expect(totals("รวมเป็นเงิน")).toBe("20,000.00");
    expect(totals("มูลค่าที่คำนวณภาษี")).toBe("20,000.00");
    expect(totals("ภาษีมูลค่าเพิ่ม")).toBe("1,400.00");
    expect(totals("จำนวนเงินรวมทั้งสิ้น")).toBe("21,400.00");
    expect(totals("หักภาษี ณ ที่จ่ายทั้งสิ้น")).toBe("150.00");
    expect(totals("ยอดจ่าย")).toBe("21,250.00");
    expect(original().getByTestId("invoice-baht-text")).toHaveTextContent("สองหมื่นหนึ่งพันสี่ร้อยบาทถ้วน");
  });

  it("the items table, the seller, the buyer and the note", () => {
    render(<SheetPaper {...props()} />);
    expect(original().getByTestId("invoice-paper-items")).toHaveTextContent("เครื่องวัดความหนา");
    expect(original().getByTestId("invoice-paper-items")).toHaveTextContent("ค่าติดตั้ง");
    expect(original().getByTestId("invoice-seller-name")).toHaveTextContent("บริษัท โปรฟิน แล็บสเกล จำกัด");
    expect(original().getByTestId("invoice-buyer-name")).toHaveTextContent("คุณสมใจ");
    expect(original().getByTestId("invoice-buyer-address")).toBeInTheDocument();
    expect(original().getByText("ชำระภายใน 30 วัน")).toBeInTheDocument();
  });

  it("a cancelled document wears the red ยกเลิก stamp; a live one does not", () => {
    const { rerender } = render(<SheetPaper {...props({ voided: true })} />);
    expect(original().getByText("ยกเลิก")).toBeInTheDocument();
    rerender(<SheetPaper {...props({ voided: false })} />);
    expect(document.body.textContent).not.toContain("ยกเลิก");
  });
});

describe("SheetPaper — the handle", () => {
  it("prepareForPrint exists and does not throw", async () => {
    const ref = createRef<SheetPaperHandle>();
    render(<SheetPaper {...props()} ref={ref} />);
    expect(typeof ref.current?.prepareForPrint).toBe("function");
    await expect(Promise.resolve(ref.current!.prepareForPrint())).resolves.toBeUndefined();
  });
});

// ── What the invoice's paper asked of it (the owner's FlowAccount invoice sample) ────────────────────────

describe("SheetPaper — printable", () => {
  it("is the default: the root is the print root, the print stylesheet rides in it, and there is a copy", () => {
    const { container } = render(<SheetPaper {...props()} />);
    expect(container.querySelector('[data-testid="invoice-paper"]')!.hasAttribute("data-print-root")).toBe(true);
    expect([...container.querySelectorAll("style")].map((s) => s.textContent)).toEqual([PAPER_PRINT_CSS, BILLING_PAPER_CSS]);
    expect(container.querySelector('[data-testid="invoice-copy-duplicate"]')).not.toBeNull();
  });

  it("false: no print root, no print stylesheet, no copy and no copy's corner — Ctrl+P prints the page as it is, not a blank sheet", () => {
    const { container } = render(<SheetPaper {...props({ printable: false })} />);
    expect(container.querySelector("[data-print-root]")).toBeNull();
    // The sheet's own look is still there (without it the paper is unstyled); the rule that hides the rest of the page is not.
    expect([...container.querySelectorAll("style")].map((s) => s.textContent)).toEqual([BILLING_PAPER_CSS]);
    expect(container.querySelector('[data-testid="invoice-copy-duplicate"]')).toBeNull();
    expect(container.querySelector('[data-testid="invoice-copy-corner"]')).toBeNull();
    // The original is all there is: one sheet in jsdom, with everything on it.
    expect(container.querySelectorAll('[data-testid="invoice-sheet"]')).toHaveLength(1);
    expect(container.querySelector('[data-testid="invoice-copy-original"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="invoice-measurer"]')).not.toBeNull();
    expect(container.querySelectorAll('[data-testid="invoice-signatures"]')).toHaveLength(1);
    expect(container.querySelectorAll('[data-testid="invoice-paper-totals"]')).toHaveLength(1);
  });

  it("false and paginated: every page of the original is there, and still no copy", () => {
    measure.mockReturnValue({ bodyTop: 300, tableHead: 30, units: [450, 450], totals: 200, note: 80 });
    const { container } = render(<SheetPaper {...props({ printable: false })} />);
    const sheets = container.querySelectorAll('[data-testid="invoice-sheet"]');
    expect(sheets.length).toBeGreaterThan(1);
    expect(container.querySelector('[data-testid="invoice-copy-duplicate"]')).toBeNull();
    expect(sheets).toHaveLength(container.querySelectorAll('[data-testid="invoice-copy-original"] [data-testid="invoice-sheet"]').length);
  });
});

describe("SheetPaper — copyWords", () => {
  it("null: no word under the title on any sheet", () => {
    const { container } = render(<SheetPaper {...props({ copyWords: null })} />);
    expect(container.querySelector('[data-testid="invoice-copy-label"]')).toBeNull();
    expect(container.textContent).not.toContain("ต้นฉบับ");
    expect(container.textContent).not.toContain("สำเนา");
    expect(container.querySelector(".bn-copy-word")).toBeNull();
    // The rest of the heading is still there.
    expect(original().getByText("ใบแจ้งหนี้/ใบกำกับภาษี")).toBeInTheDocument();
    expect(original().getByText("เลขที่", { selector: "dt" })).toBeInTheDocument();
  });
});

describe("SheetPaper — draft", () => {
  it("every sheet — the original's and the copy's — shows a grey ร่าง stamp; the measuring copy none", () => {
    const { container } = render(<SheetPaper {...props({ draft: true })} />);
    for (const copy of [original(), duplicate()]) {
      const mark = copy.getByTestId("invoice-draft-mark");
      expect(mark).toHaveTextContent("ร่าง");
      expect(mark.querySelector("span")!.className).toContain("text-gray-200/70");
      expect(mark.querySelector("span")!.className).not.toContain("text-red");
      expect(mark.getAttribute("aria-hidden")).toBe("true");
    }
    expect(container.querySelectorAll('[data-testid="invoice-draft-mark"]')).toHaveLength(2);
    expect(within(container.querySelector('[data-testid="invoice-measurer"]') as HTMLElement).queryByText("ร่าง")).toBeNull();
  });

  it("not asked for: no stamp", () => {
    const { container } = render(<SheetPaper {...props()} />);
    expect(container.querySelector('[data-testid="invoice-draft-mark"]')).toBeNull();
    expect(container.textContent).not.toContain("ร่าง");
  });

  it("a draft that is not printable shows it on its one sheet", () => {
    const { container } = render(<SheetPaper {...props({ draft: true, printable: false })} />);
    expect(container.querySelectorAll('[data-testid="invoice-draft-mark"]')).toHaveLength(1);
  });
});

describe("SheetPaper — the void stamp's test id", () => {
  it("is `{prefix}-void-mark`, on every sheet and not on the measuring copy", () => {
    const { container } = render(<SheetPaper {...props({ voided: true })} />);
    expect(container.querySelectorAll('[data-testid="invoice-void-mark"]')).toHaveLength(2);
    expect(original().getByTestId("invoice-void-mark")).toHaveTextContent("ยกเลิก");
    expect(duplicate().getByTestId("invoice-void-mark")).toHaveTextContent("ยกเลิก");
    expect(within(container.querySelector('[data-testid="invoice-measurer"]') as HTMLElement).queryByText("ยกเลิก")).toBeNull();
    expect(container.querySelector('[data-testid="invoice-draft-mark"]')).toBeNull();
  });

  it("with the billing note's prefix it is billing-void-mark", () => {
    const { container } = render(<SheetPaper {...props({ idPrefix: "billing", voided: true })} />);
    expect(container.querySelectorAll('[data-testid="billing-void-mark"]')).toHaveLength(2);
    expect(container.querySelector('[data-testid="invoice-void-mark"]')).toBeNull();
  });

  it("a live document has none", () => {
    const { container } = render(<SheetPaper {...props()} />);
    expect(container.querySelector('[data-testid="invoice-void-mark"]')).toBeNull();
  });
});

describe("SheetPaper — titleSize", () => {
  it("large is the default: no bn-title-small class", () => {
    const { container } = render(<SheetPaper {...props()} />);
    const titles = container.querySelectorAll(".bn-title");
    expect(titles.length).toBeGreaterThan(0);
    for (const t of titles) expect(t.classList.contains("bn-title-small")).toBe(false);
  });

  it("small puts bn-title-small on the title of every sheet (the measuring copy too — it must measure the same heading)", () => {
    const { container } = render(<SheetPaper {...props({ titleSize: "small" })} />);
    const titles = container.querySelectorAll(".bn-title");
    expect(titles).toHaveLength(3);
    for (const t of titles) expect(t.classList.contains("bn-title-small")).toBe(true);
    for (const t of container.querySelectorAll(".bn-title-small")) expect(t.classList.contains("bn-title")).toBe(true);
  });

  it("its stylesheet rule is 17 pt (22.67 px) on a 24 px line, after the title's own, so it wins", () => {
    expect(BILLING_PAPER_CSS).toContain(".billing-paper .bn-title-small { font-size: 22.67px; line-height: 24px; }");
    expect(BILLING_PAPER_CSS.indexOf(".bn-title-small")).toBeGreaterThan(BILLING_PAPER_CSS.indexOf(".billing-paper .bn-title {"));
    expect(BILLING_PAPER_CSS).toContain(".billing-paper .bn-title { font-size: 28px;");
  });
});

describe("SheetPaper — detailsAfter", () => {
  it("rows under the ruled box, label in the accent and value in black, in order", () => {
    render(<SheetPaper {...props({ detailsAfter: [{ label: "ชื่องาน", value: "เทสโปรเจค (เทสรายละเอียด )" }, { label: "PO ลูกค้า", value: "PO-6611" }] })} />);
    for (const copy of [original(), duplicate()]) {
      const box = copy.getByText("เลขที่", { selector: "dt" }).closest("dl")!;
      const after = copy.getByText("ชื่องาน", { selector: "dt" }).closest("dl")!;
      expect(after).not.toBe(box);
      expect(after.className).toContain("bn-details-after");
      expect(after.className).toContain("tabular-nums");
      // Right under the box, in the same column.
      expect(box.nextElementSibling).toBe(after);
      expect(box.parentElement).toBe(after.parentElement);
      expect([...after.querySelectorAll("dt")].map((dt) => [dt.textContent, dt.nextElementSibling!.tagName, dt.nextElementSibling!.textContent])).toEqual([
        ["ชื่องาน", "DD", "เทสโปรเจค (เทสรายละเอียด )"],
        ["PO ลูกค้า", "DD", "PO-6611"],
      ]);
      expect(copy.getByText("ชื่องาน", { selector: "dt" })).toHaveStyle({ color: ACCENT_RGB });
      expect(copy.getByText("PO ลูกค้า", { selector: "dt" })).toHaveStyle({ color: ACCENT_RGB });
      // The values are in the ink of the page, not the accent.
      expect(within(after as HTMLElement).getByText("PO-6611")).not.toHaveStyle({ color: ACCENT_RGB });
      // The box itself has none of them.
      expect(box.textContent).not.toContain("ชื่องาน");
    }
  });

  it("an empty list or none at all renders nothing", () => {
    const { container, rerender } = render(<SheetPaper {...props({ detailsAfter: [] })} />);
    expect(container.querySelector(".bn-details-after")).toBeNull();
    rerender(<SheetPaper {...props()} />);
    expect(container.querySelector(".bn-details-after")).toBeNull();
  });

  it("its stylesheet rule: the label / value columns of the box, no rules, the first baseline 17.1 pt under the box", () => {
    expect(BILLING_PAPER_CSS).toContain(".billing-paper .bn-details-after { display: grid; grid-template-columns: 113.33px 1fr; padding: 10.3px 0 0 6.67px; }");
  });

  it("is part of what is measured: the measuring copy carries it too", () => {
    const { container } = render(<SheetPaper {...props({ detailsAfter: [{ label: "ชื่องาน", value: "งาน A" }] })} />);
    expect(container.querySelectorAll(".bn-details-after")).toHaveLength(3);
    expect(container.querySelector('[data-testid="invoice-measurer"] .bn-details-after')).not.toBeNull();
  });
});

describe("SheetPaper — an item's detail lines", () => {
  const withDetail = (detailLines?: string[]): SheetPaperProps["figures"] =>
    billingPaperFigures([{ ...INVOICE, lines: [{ lineType: "goods", name: "เครื่อง Thickness", qty: 1, unit: "เครื่อง", unitPriceSatang: 1_500_000, discountSatang: 0, ...(detailLines ? { detailLines } : {}) }] }], 0);
  const cell = () => original().getByTestId("invoice-paper-items").querySelector("tbody tr.bn-row td:nth-child(2)") as HTMLElement;

  it("the name, then each detail line on a line of its own, in the same ink and size", () => {
    render(<SheetPaper {...props({ figures: withDetail(["S/N: A1, A2", "รับประกัน 12 เดือน"]) })} />);
    const spans = [...cell().querySelectorAll("span")];
    expect(spans.map((s) => s.textContent)).toEqual(["S/N: A1, A2", "รับประกัน 12 เดือน"]);
    for (const s of spans) {
      expect(s.className).toContain("block");
      expect(s.className).toContain("whitespace-pre-line");
      // Plain: no size, weight or colour of its own.
      expect(s.className).not.toMatch(/text-|font-/);
    }
    expect(cell().firstChild!.textContent).toBe("เครื่อง Thickness");
    expect(cell().textContent).toBe("เครื่อง ThicknessS/N: A1, A2รับประกัน 12 เดือน");
  });

  it("with none, the cell is exactly the name alone — no element in it", () => {
    for (const figures of [withDetail(), withDetail([])]) {
      cleanup();
      render(<SheetPaper {...props({ figures })} />);
      expect(cell().children).toHaveLength(0);
      expect(cell().innerHTML).toBe("เครื่อง Thickness");
    }
  });

  it("a line break inside a detail line is kept", () => {
    render(<SheetPaper {...props({ figures: withDetail(["บรรทัดหนึ่ง\nบรรทัดสอง"]) })} />);
    expect(cell().querySelector("span")!.textContent).toBe("บรรทัดหนึ่ง\nบรรทัดสอง");
  });
});

// ── An item row taller than a whole sheet goes on over the next sheet(s) — step 3b ───────────────────────────
// `measureBillingPaper` is mocked here, so the measure it would read in a browser is handed over: for a unit taller
// than an empty sheet it carries `tall` — the lines of the row's text as the browser wrapped them. The sheets draw
// those lines, a piece on each, and the figures once, on the first piece.

describe("SheetPaper — a row taller than a sheet goes on over the next sheet", () => {
  const PITCH = 17.475;
  const PAD = 6.7;
  const lineTexts = (n: number, word = "บรรทัด") => Array.from({ length: n }, (_, i) => `${word} ${i + 1}`);
  const rowHeight = (lines: number, extra = 0) => lines * PITCH + PAD + extra;

  /** One item, qty 3 at 15,000.00 (value 45,000.00), its name and then `detail` lines under it. */
  const tallInvoice = (detail: string[], over: Partial<PaperInvoiceIn> = {}): PaperInvoiceIn => ({
    ...INVOICE,
    lines: [{ lineType: "goods", name: "เครื่องวัดความหนา", qty: 3, unit: "เครื่อง", unitPriceSatang: 1_500_000, discountSatang: 0, detailLines: detail }],
    ...over,
  });
  const figuresOf = (...invoices: PaperInvoiceIn[]) => billingPaperFigures(invoices, 0);

  /** The measure of ONE unit that is `lines.length` lines tall: bodyTop 300 leaves 750.7 px; 40 lines fit under the head. */
  const tallMeasure = (lines: string[], over: Partial<BillingPaperMeasure> = {}): BillingPaperMeasure => ({
    bodyTop: 300,
    tableHead: 30,
    units: [rowHeight(lines.length)],
    totals: 200,
    note: 80,
    tall: { 0: { lines, pitch: PITCH, pad: PAD } },
    ...over,
  });

  type Copy = "original" | "duplicate";
  const sheetsOf = (copy: Copy) => [...document.querySelectorAll<HTMLElement>(`[data-testid="invoice-copy-${copy}"] [data-testid="invoice-sheet"]`)];
  const itemRows = (root: ParentNode) => [...root.querySelectorAll<HTMLElement>('[data-testid="invoice-paper-items"] tr.bn-row')];
  const cellTexts = (tr: HTMLElement) => [...tr.querySelectorAll("td")].map((td) => td.textContent);
  /** The text of the lines drawn on a sheet, in order — an empty line is a non-breaking space, turned back into "". */
  const linesOn = (sheet: HTMLElement) =>
    itemRows(sheet).flatMap((tr) => [...tr.querySelectorAll("td:nth-child(2) span.whitespace-nowrap")].map((s) => s.textContent!.replace(/\u00a0/g, "")));
  const copyText = (copy: Copy) => document.querySelector(`[data-testid="invoice-copy-${copy}"]`)!.textContent!;

  it("on the original every line is on exactly one sheet, in order — nothing lost, nothing twice", () => {
    const lines = lineTexts(60);
    measure.mockReturnValue(tallMeasure(lines));
    render(<SheetPaper {...props({ figures: figuresOf(tallInvoice(lines)) })} />);
    const sheets = sheetsOf("original");
    expect(sheets.length).toBeGreaterThan(1);
    expect(sheets.flatMap(linesOn)).toEqual(lines);
    // 40 lines fit the first sheet's room (750.7 − 30 − 6.7 = 714 px), the other 20 the second's.
    expect(linesOn(sheets[0])).toHaveLength(40);
    expect(linesOn(sheets[1])).toHaveLength(20);
    // Each sheet has its table head, and each line is its own block that the browser cannot wrap again.
    for (const sheet of sheets.slice(0, 2)) {
      expect(within(sheet).getByText("รายละเอียด")).toBeInTheDocument();
      for (const span of sheet.querySelectorAll("td:nth-child(2) span")) {
        expect(span.className).toContain("block");
        expect(span.className).toContain("whitespace-nowrap");
      }
    }
  });

  it("the number, the quantity, the unit, the price, the VAT, the withholding and the value are on the first piece only; the other cells of a continued piece are empty", () => {
    const lines = lineTexts(60);
    measure.mockReturnValue(tallMeasure(lines));
    render(<SheetPaper {...props({ figures: figuresOf(tallInvoice(lines)) })} />);
    const rows = sheetsOf("original").flatMap(itemRows);
    expect(rows).toHaveLength(2);
    const figuresOnly = (tr: HTMLElement) => cellTexts(tr).filter((_, i) => i !== 1);
    expect(figuresOnly(rows[0])).toEqual(["1", "3", "เครื่อง", "15,000.00", "", "7 %", "ไม่หัก", "45,000.00"]);
    expect(figuresOnly(rows[1])).toEqual(["", "", "", "", "", "", "", ""]);
    // …a continued piece still has all nine cells (the rule under it, the columns where they are).
    expect(cellTexts(rows[1])).toHaveLength(9);
    // Once on the paper: the value is in the first sheet's table and in no other.
    const valueIn = (sheet: HTMLElement) => sheet.querySelector('[data-testid="invoice-paper-items"]')!.textContent!.split("45,000.00").length - 1;
    expect(sheetsOf("original").slice(0, 2).map(valueIn)).toEqual([1, 0]);
  });

  it("the copy has the same sheets, the same pieces and the same lines", () => {
    const lines = lineTexts(60);
    measure.mockReturnValue(tallMeasure(lines));
    render(<SheetPaper {...props({ figures: figuresOf(tallInvoice(lines)) })} />);
    const original = sheetsOf("original");
    const copy = sheetsOf("duplicate");
    expect(copy).toHaveLength(original.length);
    expect(copy.map(linesOn)).toEqual(original.map(linesOn));
    expect(copy.map((s) => itemRows(s).map(cellTexts))).toEqual(original.map((s) => itemRows(s).map(cellTexts)));
  });

  it("a row of three sheets: the middle sheet carries a middle piece, and the lines still join up", () => {
    const lines = lineTexts(100);
    measure.mockReturnValue(tallMeasure(lines));
    render(<SheetPaper {...props({ figures: figuresOf(tallInvoice(lines)) })} />);
    const sheets = sheetsOf("original");
    expect(sheets.map((s) => linesOn(s).length).slice(0, 3)).toEqual([40, 40, 20]);
    expect(sheets.flatMap(linesOn)).toEqual(lines);
  });

  it("the invoice's sub-heading (two invoices) is drawn once — on the first piece, not repeated over the others", () => {
    const lines = lineTexts(60);
    const first = { ...INVOICE, id: "i1", docNo: "INV-A", lines: [INVOICE.lines[0]] };
    const second = tallInvoice(lines, { id: "i2", docNo: "INV-B" });
    // Unit 0: the first invoice's sub-heading + its row (65.67); unit 1: the second's sub-heading (24) + the tall row.
    measure.mockReturnValue(tallMeasure(lines, { units: [65.67, rowHeight(60, 24)], tall: { 1: { lines, pitch: PITCH, pad: PAD } } }));
    render(<SheetPaper {...props({ figures: figuresOf(first, second) })} />);
    const sheets = sheetsOf("original");
    expect(sheets.length).toBeGreaterThan(1);
    const originalCopy = within(document.querySelector('[data-testid="invoice-copy-original"]') as HTMLElement);
    expect(originalCopy.getAllByText(/ใบแจ้งหนี้ INV-B/)).toHaveLength(1);
    expect(originalCopy.getAllByText(/ใบแจ้งหนี้ INV-A/)).toHaveLength(1);
    // The sub-heading is on the sheet where the row begins; the rest of the row follows on the next, with none.
    expect(within(sheets[0]).getAllByText(/ใบแจ้งหนี้ INV-B/)).toHaveLength(1);
    expect(sheets[1].querySelector(".bn-subhead")).toBeNull();
    expect(sheets.flatMap(linesOn)).toEqual(lines);
    // The lead (the sub-heading and the padding) took two lines off the first sheet.
    expect(linesOn(sheets[0]).length).toBeLessThan(40);
  });

  it("an empty line keeps its height: it is drawn as a non-breaking space", () => {
    const lines = lineTexts(60);
    lines[5] = "";
    lines[44] = "";
    measure.mockReturnValue(tallMeasure(lines));
    render(<SheetPaper {...props({ figures: figuresOf(tallInvoice(lines)) })} />);
    const sheets = sheetsOf("original");
    const spans = (sheet: HTMLElement) => [...sheet.querySelectorAll("td:nth-child(2) span.whitespace-nowrap")];
    expect(spans(sheets[0])[5].textContent).toBe("\u00a0");
    expect(spans(sheets[1])[4].textContent).toBe("\u00a0");
    expect(sheets.flatMap(linesOn)).toEqual(lines);
  });

  it("the same heights with other words: the new words are drawn, not the old", () => {
    // The data changed (so the paper measures again) to another description of the same number of lines. Here
    // the figures stay as they were and only the measure carries the new words — the drawn lines are the measure's.
    const before = lineTexts(60, "เก่า");
    const after = lineTexts(60, "ใหม่");
    measure.mockReturnValue(tallMeasure(before));
    const figures = figuresOf(tallInvoice(before));
    const { rerender } = render(<SheetPaper {...props({ figures })} />);
    expect(sheetsOf("original").flatMap(linesOn)).toEqual(before);
    measure.mockReturnValue(tallMeasure(after));
    rerender(<SheetPaper {...props({ figures, note: "ชำระภายใน 31 วัน" })} />);
    expect(sheetsOf("original").flatMap(linesOn)).toEqual(after);
    expect(sheetsOf("duplicate").flatMap(linesOn)).toEqual(after);
    expect(copyText("original")).not.toContain("เก่า");
    expect(copyText("duplicate")).not.toContain("เก่า");
  });

  it("the measuring copy always draws the whole row — every cell, the lines as the figures have them, no piece", () => {
    const lines = lineTexts(60);
    measure.mockReturnValue(tallMeasure(lines));
    const { container } = render(<SheetPaper {...props({ figures: figuresOf(tallInvoice(lines)) })} />);
    const measurer = container.querySelector('[data-testid="invoice-measurer"]') as HTMLElement;
    expect(measurer.querySelectorAll(".whitespace-nowrap")).toHaveLength(0);
    const rows = [...measurer.querySelectorAll<HTMLElement>("tr.bn-row")];
    expect(rows).toHaveLength(1);
    expect(cellTexts(rows[0]).filter((_, i) => i !== 1)).toEqual(["1", "3", "เครื่อง", "15,000.00", "", "7 %", "ไม่หัก", "45,000.00"]);
    expect(rows[0].querySelectorAll("td:nth-child(2) span.whitespace-pre-line")).toHaveLength(60);
  });

  it("without `tall` the items table is exactly what it was: the figures' rows, no nowrap line, no empty cells", () => {
    // Two rows, each taller than half a sheet: two sheets, but nothing is split.
    measure.mockReturnValue({ bodyTop: 300, tableHead: 30, units: [450, 450], totals: 200, note: 80 });
    const { container } = render(<SheetPaper {...props()} />);
    expect(sheetsOf("original").length).toBeGreaterThan(1);
    expect(container.querySelector(".whitespace-nowrap")).toBeNull();
    // Each row is drawn as the measuring copy draws it (whole), markers aside.
    const measurerRows = [...container.querySelectorAll('[data-testid="invoice-measurer"] tbody tr')].map((tr) => tr.outerHTML.replace(/ data-bn-unit=""/g, ""));
    const sheetRows = sheetsOf("original").flatMap((s) => [...s.querySelectorAll("tbody tr")].map((tr) => tr.outerHTML));
    expect(measurerRows).toHaveLength(2);
    expect(sheetRows).toEqual(measurerRows);
  });

  it("a row with a description, never split, keeps today's markup: the name, then a block span per detail line", () => {
    const lines = lineTexts(3);
    measure.mockReturnValue(tallMeasure(lines, { units: [90], tall: undefined }));
    const { container } = render(<SheetPaper {...props({ figures: figuresOf(tallInvoice(lines)) })} />);
    expect(container.querySelector(".whitespace-nowrap")).toBeNull();
    const td = original().getByTestId("invoice-paper-items").querySelector("tbody tr.bn-row td:nth-child(2)") as HTMLElement;
    expect([...td.querySelectorAll("span")].map((s) => s.className)).toEqual(["block whitespace-pre-line", "block whitespace-pre-line", "block whitespace-pre-line"]);
    expect(td.firstChild!.textContent).toBe("เครื่องวัดความหนา");
  });

  it("a `tall` entry that goes with no unit, or whose lines are empty, is ignored: the whole row is drawn and nothing crashes", () => {
    const lines = lineTexts(60);
    const unusable: NonNullable<BillingPaperMeasure["tall"]>[] = [{ 5: { lines, pitch: PITCH, pad: PAD } }, { 0: { lines: [], pitch: PITCH, pad: PAD } }, { 0: { lines, pitch: 0, pad: PAD } }, {}];
    for (const tall of unusable) {
      cleanup();
      measure.mockReturnValue(tallMeasure(lines, { tall }));
      const { container } = render(<SheetPaper {...props({ figures: figuresOf(tallInvoice(lines)) })} />);
      expect(container.querySelector(".whitespace-nowrap")).toBeNull();
      const rows = sheetsOf("original").flatMap(itemRows);
      expect(rows).toHaveLength(1);
      expect(cellTexts(rows[0]).filter((_, i) => i !== 1)).toEqual(["1", "3", "เครื่อง", "15,000.00", "", "7 %", "ไม่หัก", "45,000.00"]);
    }
  });
});

// ══ The receipt's paper (the owner's FlowAccount receipt sample, 2026-12-10) asked for THREE small openings ══════════
//  1. `table` — another table than the items' one: the documents a receipt pays (+ detail lines under each);
//  2. totals rows that carry a TEXT instead of an amount, and a light rule before a row;
//  3. `closingBlock` — something pinned above the signatures, on the closing sheet only.
// Without them the sheets are exactly what they were: the billing note's and the invoice's HTML is byte for byte.

describe("SheetPaper — without the three new options the sheets are byte for byte what they were", () => {
  // The fixtures of the baseline taken from the code BEFORE the openings were made: a sha-256 of the paper's whole MARKUP (both
  // copies and the measuring copy — the stylesheet text aside, which the new classes extend: it is guarded below), so any byte
  // that moves in the billing note's or the invoice's markup fails here.
  const sha = (html: string) => crypto.createHash("sha256").update(html.replace(/<style>[\s\S]*?<\/style>/g, ""), "utf8").digest("hex");
  const inv1: PaperInvoiceIn = {
    id: "i1", docNo: "INV202612090001", issueDate: "2026-12-09", priceMode: "exclusive", vatRate: 7, discountSatang: 0, depositSatang: 0,
    vatBaseSatang: 2_000_000, vatSatang: 140_000, totalSatang: 2_140_000, creditedSatang: 0, billedSatang: 2_140_000, serviceBaseSatang: 500_000,
    lines: [
      { lineType: "goods", name: "เครื่องวัดความหนา", qty: 1, unit: "เครื่อง", unitPriceSatang: 1_500_000, discountSatang: 0 },
      { lineType: "service", name: "ค่าติดตั้ง", qty: 1, unit: "งาน", unitPriceSatang: 500_000, discountSatang: 0, detailLines: ["S/N: A1"] },
    ],
  };
  const inv2: PaperInvoiceIn = {
    ...inv1, id: "i2", docNo: "INV202612090002", priceMode: "inclusive", discountSatang: 10_000, depositSatang: 30_000, creditedSatang: 5_000, billedSatang: 1_000_000,
    vatBaseSatang: 900_000, vatSatang: 63_000, totalSatang: 963_000,
  };
  const baseline = (over: Partial<SheetPaperProps> = {}): SheetPaperProps => ({
    idPrefix: "invoice", accent: "#2c97ce", title: "ใบแจ้งหนี้/ใบกำกับภาษี", titleSize: "small",
    copyWords: { original: "ต้นฉบับ", duplicate: "สำเนา" },
    details: [{ label: "เลขที่", value: "INV202612090001" }, { label: "วันที่", value: "09/12/2026" }], detailsAfter: [{ label: "ชื่องาน", value: "งาน A" }],
    seller: SELLER, buyer: { name: "คุณสมใจ", address: "157,159 ซอยเอกชัย 85", taxId: "0105551132071", branch: "" },
    figures: billingPaperFigures([inv1], 3), note: "ชำระภายใน 30 วัน",
    signatures: [{ party: "ในนาม คุณสมใจ", role: "ผู้รับสินค้า" }, { party: "ในนาม บริษัท", role: "ผู้ส่งสินค้า" }], voided: false,
    ...over,
  });

  it("an invoice paper: both copies and the measuring copy", () => {
    const { container } = render(<SheetPaper {...baseline()} />);
    expect(sha(container.innerHTML)).toBe("82880c6ec6d7dd3cf70ab1f46c79513be3f2d04e6a51bd60ec19d372b310ba7d");
  });

  it("a billing note paper: two invoices (a sub-heading each, a discount, a deposit, a credit, an earlier payment), cancelled", () => {
    const { container } = render(<SheetPaper {...baseline({ idPrefix: "billing", figures: billingPaperFigures([inv1, inv2], 3), voided: true })} />);
    expect(sha(container.innerHTML)).toBe("c2a88d0825ba4d0f8c3df2d838d01e5c1849d24f48eae09dbcbdbf1813aa660e");
  });

  it("a paper only looked at: a draft, no copy word, no note", () => {
    const { container } = render(<SheetPaper {...baseline({ printable: false, draft: true, copyWords: null, figures: billingPaperFigures([inv2], 0), note: "" })} />);
    expect(sha(container.innerHTML)).toBe("fd203f27e7b20f8bf02388acb8f2cf475d341b64895d3ef0edf1d6d43a7f1630");
  });

  it("none of the new elements, classes or ids are there when the options are not used", () => {
    const { container } = render(<SheetPaper {...baseline()} />);
    const markup = container.innerHTML.replace(/<style>[\s\S]*?<\/style>/g, "");
    // …and the quotation's three (a picture row, `single`) — see the describes at the end of this file.
    for (const marker of [
      "bn-docs", "bn-docrow", "bn-detailrow", "bn-ruled", "bn-trow-text", "bn-trule-light", "bn-ttext", "bn-closing", "-closing-block", "-paper-docs", "-totals-rule-light",
      "bn-pic", "bn-row-pic", "data-bn-picture", "bn-single", "-top-corner", "bn-sheet-last",
      // …and the quotation's own logo above our name (`logoAbove`, 2026-12-16).
      "bn-logo-above",
    ]) {
      expect(markup, marker).not.toContain(marker);
    }
  });

  it("the stylesheet's EXISTING rules are untouched: take the new classes' lines out and what is left is the old stylesheet, byte for byte", () => {
    // …and the two-block foot's picture / date over OUR lines (2026-12-16): `.bn-sig-signed`, `.bn-sig-over`, `.bn-sig-when` — each new rule names one of them.
    // …and the quotation's logo above our name (`.bn-logo-above`, 2026-12-16).
    const old = BILLING_PAPER_CSS.split("\n").filter((line) => !/\.bn-(docs|trow-text|trule-light|closing|pay-|pic|row-pic|single|top-corner|sheet-last|sig-signed|sig-over|sig-when|logo-above)/.test(line)).join("\n");
    expect(crypto.createHash("sha256").update(old, "utf8").digest("hex")).toBe("ce2af1fe86992313125546ba8051c99baa40644c81562aa9be3a206d0ea6240a");
  });
});

describe("SheetPaper — `table`: another table than the items' (the receipt's documents)", () => {
  const COLUMNS: SheetPaperTable["columns"] = [
    { label: "#", width: 6.3, headAlign: "center", cellAlign: "center" },
    { label: "เลขที่เอกสาร", width: 19, headAlign: "center", cellAlign: "left" },
    { label: "เอกสารวันที่", width: 14, headAlign: "left", cellAlign: "left" },
    { label: "วันครบกำหนด", width: 14, headAlign: "left", cellAlign: "left" },
    { label: "ยอดก่อนหัก ณ ที่จ่าย", width: 18.7, headAlign: "right", cellAlign: "right" },
    { label: "หัก ณ ที่จ่าย", width: 9.3, headAlign: "right", cellAlign: "right" },
    { label: "ยอดชำระ", width: 18.7, headAlign: "right", cellAlign: "right" },
  ];
  const docRow = (n: number, ruleAfter = true): SheetPaperTableRow => ({ key: `d${n}`, cells: [String(n), `INV${n}`, "08/12/2026", "07/01/2027", "32,100.00", "0.00", "32,100.00"], ruleAfter });
  const detailRow = (key: string, detail: string, ruleAfter: boolean): SheetPaperTableRow => ({ key, detail, ruleAfter });
  const tableOf = (rows: SheetPaperTableRow[]): SheetPaperTable => ({ className: "bn-docs tabular-nums", columns: COLUMNS, rows });
  const tableProps = (rows: SheetPaperTableRow[], over: Partial<SheetPaperProps> = {}) => props({ table: tableOf(rows), ...over });

  type Copy = "original" | "duplicate";
  const sheetsOf = (copy: Copy) => [...document.querySelectorAll<HTMLElement>(`[data-testid="invoice-copy-${copy}"] [data-testid="invoice-sheet"]`)];
  const trsOf = (root: ParentNode) => [...root.querySelectorAll<HTMLElement>('[data-testid="invoice-paper-docs"] tbody tr')];
  const tableEl = () => original().getByTestId("invoice-paper-docs");

  it("is drawn in place of the items' table: its own test id, its own class, no item row, no items table", () => {
    render(<SheetPaper {...tableProps([docRow(1)])} />);
    expect(tableEl().tagName).toBe("TABLE");
    expect(tableEl().className).toBe("bn-docs tabular-nums");
    expect(document.querySelector('[data-testid="invoice-paper-items"]')).toBeNull();
    expect(document.querySelector(".bn-items")).toBeNull();
    // `figures.groups` is NOT used: the invoice's items (กำหนดไว้ใน figures) are nowhere on the paper.
    expect(document.body.textContent).not.toContain("เครื่องวัดความหนา");
    expect(document.body.textContent).not.toContain("ค่าติดตั้ง");
  });

  it("its head: one heading per column, aligned as the column says, over a <colgroup> of the given widths (in %)", () => {
    render(<SheetPaper {...tableProps([docRow(1)])} />);
    const ths = [...tableEl().querySelectorAll("thead th")];
    expect(ths.map((th) => th.textContent)).toEqual(COLUMNS.map((c) => c.label));
    expect(ths.map((th) => th.className)).toEqual(["text-center", "text-center", "text-left", "text-left", "text-right", "text-right", "text-right"]);
    expect([...tableEl().querySelectorAll("col")].map((c) => (c as HTMLElement).style.width)).toEqual(["6.3%", "19%", "14%", "14%", "18.7%", "9.3%", "18.7%"]);
  });

  it("a document's row: one cell per column, aligned as the column says", () => {
    render(<SheetPaper {...tableProps([docRow(1)])} />);
    const [tr] = trsOf(original().getByTestId("invoice-sheet"));
    const tds = [...tr.querySelectorAll("td")];
    expect(tds.map((td) => td.textContent)).toEqual(["1", "INV1", "08/12/2026", "07/01/2027", "32,100.00", "0.00", "32,100.00"]);
    expect(tds.map((td) => td.className)).toEqual(["text-center", "text-left", "text-left", "text-left", "text-right", "text-right", "text-right"]);
    expect(tr.className).toContain("bn-docrow");
  });

  it("a detail line: its first cell empty, the text in ONE cell that spans from the second column to the end", () => {
    render(<SheetPaper {...tableProps([docRow(1, false), detailRow("d1-0", "ชำระบางส่วน จากยอด 100.00 บาท", true)])} />);
    const rows = trsOf(original().getByTestId("invoice-sheet"));
    const tds = [...rows[1].querySelectorAll("td")];
    expect(tds).toHaveLength(2);
    expect(tds[0].textContent).toBe("");
    expect(tds[1].textContent).toBe("ชำระบางส่วน จากยอด 100.00 บาท");
    expect(tds[1].getAttribute("colspan")).toBe("6");
    expect(tds[1].className).toContain("text-left");
    expect(rows[1].className).toContain("bn-detailrow");
  });

  it("the rule is drawn only under the LAST row of a document — a document and its details read as one block", () => {
    render(<SheetPaper {...tableProps([docRow(1, false), detailRow("a", "บรรทัดแรก", false), detailRow("b", "บรรทัดสอง", true), docRow(2, true)])} />);
    const rows = trsOf(original().getByTestId("invoice-sheet"));
    expect(rows.map((r) => r.classList.contains("bn-ruled"))).toEqual([false, false, true, true]);
  });

  it("the copy has the same table as the original", () => {
    render(<SheetPaper {...tableProps([docRow(1, false), detailRow("a", "บรรทัดแรก", true), docRow(2)])} />);
    const textOf = (copy: Copy) => trsOf(document.querySelector(`[data-testid="invoice-copy-${copy}"]`)!).map((r) => r.outerHTML);
    expect(textOf("duplicate")).toEqual(textOf("original"));
    expect(textOf("original")).toHaveLength(3);
  });

  it("the measuring copy marks the table and EVERY row — a document's and each detail line — as a unit of its own", () => {
    const { container } = render(<SheetPaper {...tableProps([docRow(1, false), detailRow("a", "บรรทัดแรก", false), detailRow("b", "บรรทัดสอง", true), docRow(2)])} />);
    const measurer = container.querySelector('[data-testid="invoice-measurer"]') as HTMLElement;
    const table = measurer.querySelector("table")!;
    expect(table.hasAttribute("data-bn-table")).toBe(true);
    const trs = [...table.querySelectorAll("tbody tr")];
    expect(trs).toHaveLength(4);
    for (const tr of trs) expect(tr.hasAttribute("data-bn-unit"), tr.textContent!).toBe(true);
    // …and only the measuring copy does: the printed sheets carry no marker.
    expect(document.querySelector('[data-testid="invoice-sheet"] [data-bn-unit]')).toBeNull();
    expect(document.querySelector('[data-testid="invoice-sheet"] [data-bn-table]')).toBeNull();
  });

  it("the totals box carries the table's modifier class (the receipt's first line sits a little lower)", () => {
    render(<SheetPaper {...tableProps([docRow(1)])} />);
    expect(original().getByTestId("invoice-paper-totals").className).toBe("bn-totals tabular-nums bn-docs-totals");
  });

  describe("paginated: each row — a document's, each detail line — is ONE unit of the paginator", () => {
    // bodyTop 300 leaves 750.7 px; the head takes 24, so 30 rows of 24.15 fit (724.5) and a 31st does not.
    const ROW_H = 24.15;
    const manyRows = (n: number): SheetPaperTableRow[] => Array.from({ length: n }, (_, i) => docRow(i + 1));
    const measureOf = (units: number[], over: Partial<BillingPaperMeasure> = {}): BillingPaperMeasure => ({ bodyTop: 300, tableHead: 24, units, totals: 200, note: 0, ...over });

    it("40 rows: 30 on the first sheet, 10 on the second, the head repeated, the totals on the last — in both copies", () => {
      measure.mockReturnValue(measureOf(Array(40).fill(ROW_H)));
      render(<SheetPaper {...tableProps(manyRows(40))} />);
      for (const copy of ["original", "duplicate"] as const) {
        const sheets = sheetsOf(copy);
        expect(sheets, copy).toHaveLength(2);
        expect(sheets.map((s) => trsOf(s).length)).toEqual([30, 10]);
        expect(sheets.map((s) => s.querySelector("thead th")!.textContent)).toEqual(["#", "#"]);
        expect(sheets.map((s) => !!s.querySelector('[data-testid="invoice-paper-totals"]'))).toEqual([false, true]);
        // In order, nothing lost, nothing twice.
        expect(sheets.flatMap((s) => trsOf(s).map((r) => r.querySelector("td")!.textContent))).toEqual(Array.from({ length: 40 }, (_, i) => String(i + 1)));
      }
      expect(original().getAllByTestId("invoice-page-number").map((p) => p.textContent)).toEqual(["หน้าที่ 1/2", "หน้าที่ 2/2"]);
    });

    it("a document and its detail lines are ONE block: when they do not fit what is left of the sheet they begin the next one — row and lines together", () => {
      // 28 documents of one row each, then document 29 with ten detail lines: 11 rows — the first two fit the sheet, the other nine do not,
      // and the whole block fits an empty sheet (24 + 11 × 24.15), so it moves to sheet 2 instead of being cut.
      const rows: SheetPaperTableRow[] = [...manyRows(28), docRow(29, false), ...Array.from({ length: 10 }, (_, i) => detailRow(`x${i}`, `รายการที่ ${i + 1}`, i === 9))];
      measure.mockReturnValue(measureOf(Array(rows.length).fill(ROW_H)));
      render(<SheetPaper {...tableProps(rows)} />);
      for (const copy of ["original", "duplicate"] as const) {
        const sheets = sheetsOf(copy);
        expect(sheets, copy).toHaveLength(2);
        expect(sheets.map((s) => trsOf(s).length), copy).toEqual([28, 11]);
        // Sheet 1 ends with document 28; sheet 2 begins with document 29 itself, under the repeated head, then its ten lines.
        expect(trsOf(sheets[0]).at(-1)!.querySelector("td")!.textContent, copy).toBe("28");
        expect(trsOf(sheets[1])[0].querySelector("td")!.textContent, copy).toBe("29");
        expect(trsOf(sheets[1])[1].textContent, copy).toBe("รายการที่ 1");
        expect(trsOf(sheets[1]).map((r) => r.classList.contains("bn-ruled")), copy).toEqual([...Array(10).fill(false), true]);
        expect(sheets.map((s) => s.querySelector("thead th")!.textContent), copy).toEqual(["#", "#"]);
      }
    });

    it("a block taller than an empty sheet still flows by itself: it begins under the rows before it and is broken between its rows", () => {
      // 28 documents, then document 29 with 40 detail lines: 41 rows (990 px) — more than an empty sheet holds (30 rows).
      const rows: SheetPaperTableRow[] = [...manyRows(28), docRow(29, false), ...Array.from({ length: 40 }, (_, i) => detailRow(`x${i}`, `รายการที่ ${i + 1}`, i === 39))];
      measure.mockReturnValue(measureOf(Array(rows.length).fill(ROW_H)));
      render(<SheetPaper {...tableProps(rows)} />);
      const sheets = sheetsOf("original");
      expect(sheets.map((s) => trsOf(s).length)).toEqual([30, 30, 9]);
      // The document's row and its first line end sheet 1; the lines that did not fit begin sheet 2 — under the repeated head.
      expect(trsOf(sheets[0]).at(-2)!.querySelector("td")!.textContent).toBe("29");
      expect(trsOf(sheets[1])[0].textContent).toBe("รายการที่ 2");
      expect(trsOf(sheets[2]).map((r) => r.classList.contains("bn-ruled"))).toEqual([...Array(8).fill(false), true]);
      expect(sheets.flatMap((s) => trsOf(s)).filter((r) => r.classList.contains("bn-detailrow"))).toHaveLength(40);
    });

    it("the measure of a different number of rows is not believed: one sheet holds everything", () => {
      measure.mockReturnValue(measureOf(Array(2).fill(ROW_H)));
      render(<SheetPaper {...tableProps(manyRows(40))} />);
      expect(sheetsOf("original")).toHaveLength(1);
      expect(trsOf(sheetsOf("original")[0])).toHaveLength(40);
    });

    it("`tall` (a row taller than a sheet) is not given to the paginator for this table: no row is split, no nowrap line", () => {
      measure.mockReturnValue(measureOf([ROW_H, 900], { tall: { 1: { lines: Array.from({ length: 60 }, (_, i) => `บรรทัด ${i + 1}`), pitch: 17.475, pad: 6.7 } } }));
      const { container } = render(<SheetPaper {...tableProps([docRow(1), docRow(2)])} />);
      expect(container.querySelector(".whitespace-nowrap")).toBeNull();
      // The second row is whole on a sheet (the first sheet's room, then the next) — and drawn once per copy.
      const all = sheetsOf("original").flatMap(trsOf);
      expect(all).toHaveLength(2);
      expect(all.map((r) => r.querySelectorAll("td").length)).toEqual([7, 7]);
    });

    it("no row at all: the head alone, and the totals", () => {
      measure.mockReturnValue(measureOf([]));
      render(<SheetPaper {...tableProps([])} />);
      expect(sheetsOf("original")).toHaveLength(1);
      expect(tableEl().querySelectorAll("tbody tr")).toHaveLength(0);
      expect(original().getByTestId("invoice-paper-totals")).toBeInTheDocument();
    });
  });
});

describe("SheetPaper — totals: a row with a TEXT instead of an amount, and a light rule before a row", () => {
  const base = billingPaperFigures([INVOICE], 0);
  const figuresWith = (rows: SheetPaperProps["figures"]["rows"]): SheetPaperProps["figures"] => ({ ...base, rows });
  const withText = figuresWith([
    { key: "count", label: "จำนวนรวม", amountSatang: 0, text: "1 รายการ" },
    { key: "subtotal", label: "รวมเป็นเงิน", amountSatang: 2_000_000 },
    { key: "exempt", label: "มูลค่าที่ไม่มี/ยกเว้นภาษี", amountSatang: 0, ruleBefore: true },
    { key: "taxable", label: "มูลค่าที่คำนวณภาษี", amountSatang: 2_000_000 },
    { key: "vat", label: "ภาษีมูลค่าเพิ่ม 7%", amountSatang: 140_000 },
    { key: "grand", label: "จำนวนเงินรวมทั้งสิ้น", amountSatang: 2_140_000 },
    { key: "wht", label: "หักภาษี ณ ที่จ่ายทั้งสิ้น", amountSatang: 0 },
    { key: "payable", label: "ยอดชำระ", amountSatang: 2_140_000 },
  ]);
  const rowOf = (key: string) => original().getByTestId("invoice-paper-totals").querySelector(`[data-row="${key}"]`) as HTMLElement;

  it("the text row: the label, then the text — in the amount's place, spanning the amount and บาท columns — and no บาท of its own", () => {
    render(<SheetPaper {...props({ figures: withText })} />);
    const count = rowOf("count");
    expect(count.className).toBe("bn-trow bn-trow-text");
    const spans = [...count.children];
    expect(spans.map((s) => s.textContent)).toEqual(["", "จำนวนรวม", "1 รายการ"]);
    expect(spans[1].className).toContain("bn-tl");
    expect(spans[2].hasAttribute("data-amount")).toBe(true);
    expect(spans[2].className).toContain("bn-ttext");
    expect(spans[2].className).toContain("text-right");
    expect(count.textContent).not.toContain("บาท");
  });

  it("an ordinary row is as ever: label, amount, บาท", () => {
    render(<SheetPaper {...props({ figures: withText })} />);
    expect(rowOf("subtotal").className).toBe("bn-trow");
    expect([...rowOf("subtotal").children].map((s) => s.textContent)).toEqual(["", "รวมเป็นเงิน", "20,000.00", "บาท"]);
  });

  it("the light rule stands right before the row that asks for it — and that row has no looser gap of its own (the rule's margins are the whole gap)", () => {
    render(<SheetPaper {...props({ figures: withText })} />);
    const exempt = rowOf("exempt");
    const rule = exempt.previousElementSibling as HTMLElement;
    expect(rule.className).toBe("bn-trule-light");
    expect(rule.getAttribute("aria-hidden")).toBe("true");
    expect(rule.getAttribute("data-testid")).toBe("invoice-totals-rule-light");
    expect(exempt.className).toBe("bn-trow");
    // The rows after it are the usual tax group.
    expect(rowOf("taxable").className).toBe("bn-trow bn-trow-b");
    // Exactly one light rule, and the heavy one after the grand total is still there, once.
    expect(document.querySelectorAll('[data-testid="invoice-copy-original"] .bn-trule-light')).toHaveLength(1);
    expect(document.querySelectorAll('[data-testid="invoice-copy-original"] .bn-trule')).toHaveLength(1);
    expect(rowOf("grand").nextElementSibling!.className).toBe("bn-trule");
  });

  it("the copy and the measuring copy have them too (the measure must see the same height)", () => {
    const { container } = render(<SheetPaper {...props({ figures: withText })} />);
    expect(container.querySelectorAll(".bn-trule-light")).toHaveLength(3);
    expect(container.querySelectorAll(".bn-trow-text")).toHaveLength(3);
  });

  it("the baht text is still under the grand total's row, on the left", () => {
    render(<SheetPaper {...props({ figures: withText })} />);
    expect(rowOf("grand").firstElementChild).toHaveAttribute("data-testid", "invoice-baht-text");
    expect(original().getByTestId("invoice-baht-text")).toHaveTextContent("สองหมื่นหนึ่งพันสี่ร้อยบาทถ้วน");
  });
});

describe("SheetPaper — closingBlock: something pinned above the signatures, on the closing sheet only", () => {
  const block = (topPx = 877.6) => ({ topPx, content: <p data-testid="the-block">การชำระเงิน</p> });
  const sheetsOf = (copy: "original" | "duplicate") => [...document.querySelectorAll<HTMLElement>(`[data-testid="invoice-copy-${copy}"] [data-testid="invoice-sheet"]`)];

  it("is drawn on the closing sheet of each copy, pinned from the sheet's top at the asked place", () => {
    render(<SheetPaper {...props({ closingBlock: block() })} />);
    for (const copy of ["original", "duplicate"] as const) {
      const el = within(document.querySelector(`[data-testid="invoice-copy-${copy}"]`) as HTMLElement).getByTestId("invoice-closing-block");
      expect(el.className).toBe("bn-closing");
      expect(el.style.top).toBe("877.6px");
      expect(within(el).getByTestId("the-block")).toHaveTextContent("การชำระเงิน");
    }
  });

  it("is on the LAST sheet only, with the signatures", () => {
    // Two rows, each taller than half a sheet: the totals and the closing unit end up on the second sheet.
    measure.mockReturnValue({ bodyTop: 300, tableHead: 30, units: [450, 450], totals: 200, note: 0 });
    render(<SheetPaper {...props({ closingBlock: block() })} />);
    const sheets = sheetsOf("original");
    expect(sheets.length).toBeGreaterThan(1);
    const has = (s: HTMLElement) => !!s.querySelector('[data-testid="invoice-closing-block"]');
    expect(sheets.map(has)).toEqual([...Array(sheets.length - 1).fill(false), true]);
    expect(sheets.map((s) => !!s.querySelector('[data-testid="invoice-signatures"]'))).toEqual(sheets.map(has));
    expect(document.querySelectorAll('[data-testid="the-block"]')).toHaveLength(2);
  });

  it("is not on the measuring copy", () => {
    const { container } = render(<SheetPaper {...props({ closingBlock: block() })} />);
    expect(container.querySelector('[data-testid="invoice-measurer"] [data-testid="the-block"]')).toBeNull();
    expect(container.querySelector('[data-testid="invoice-measurer"] .bn-closing')).toBeNull();
  });

  it("moves the closing room up: a note that fits above the signatures but not above the block gets its closing sheet to itself", () => {
    // used = 30 + 100 + 100 + 150 = 380; + a 160 px note = 540. Above the signatures the room is 944.5 − 48 − 300 = 596.5; above the block 877.6 − 48 − 300 = 529.6.
    measure.mockReturnValue({ bodyTop: 300, tableHead: 30, units: [100, 100], totals: 150, note: 160 });
    const { rerender } = render(<SheetPaper {...props()} />);
    expect(sheetsOf("original")).toHaveLength(1);
    rerender(<SheetPaper {...props({ closingBlock: block() })} />);
    const sheets = sheetsOf("original");
    expect(sheets).toHaveLength(2);
    // The second sheet is the closing unit alone: no table, no totals; the block and the signatures are on it.
    expect(sheets[1].querySelector('[data-testid="invoice-paper-items"]')).toBeNull();
    expect(sheets[1].querySelector('[data-testid="invoice-closing-block"]')).not.toBeNull();
    expect(sheets[1].querySelector('[data-testid="invoice-signatures"]')).not.toBeNull();
    expect(sheets[0].querySelector('[data-testid="invoice-closing-block"]')).toBeNull();
  });

  it("the closing sheet's body is clipped at the block, not at the signatures (a long note never prints over the block)", () => {
    measure.mockReturnValue({ bodyTop: 300, tableHead: 30, units: [100, 100], totals: 150, note: 60 });
    const { rerender } = render(<SheetPaper {...props()} />);
    const clip = () => parseFloat((sheetsOf("original").at(-1)!.querySelector(".bn-body") as HTMLElement).style.maxHeight);
    expect(clip()).toBeCloseTo(944.5 - 48 - 300, 5);
    rerender(<SheetPaper {...props({ closingBlock: block() })} />);
    expect(clip()).toBeCloseTo(877.6 - 48 - 300, 5);
  });

  it("sits in the DOM after the body and before the signatures", () => {
    render(<SheetPaper {...props({ closingBlock: block() })} />);
    const sheet = sheetsOf("original")[0];
    const kids = [...sheet.children].map((c) => c.getAttribute("data-testid") ?? c.className);
    expect(kids.indexOf("bn-body")).toBeLessThan(kids.indexOf("invoice-closing-block"));
    expect(kids.indexOf("invoice-closing-block")).toBeLessThan(kids.indexOf("invoice-signatures"));
  });
});

describe("BILLING_PAPER_CSS — the new classes are styled, inside the rules the whole stylesheet keeps", () => {
  const rulesOf = (cls: string) => BILLING_PAPER_CSS.split("\n").filter((line) => line.includes(`.${cls}`));

  it.each(["bn-docs", "bn-docrow", "bn-detailrow", "bn-ruled", "bn-docs-totals", "bn-trow-text", "bn-ttext", "bn-trule-light", "bn-closing"])("`.%s` has a rule, scoped to the paper", (cls) => {
    const rules = rulesOf(cls);
    expect(rules.length, cls).toBeGreaterThan(0);
    for (const rule of rules) expect(rule, rule).toMatch(/\.billing-paper|\.bn-/);
  });

  it("the documents' table uses the same one rule colour — #d5d5d5 — and only rules above or below, never beside", () => {
    const rules = ["bn-docs", "bn-docrow", "bn-detailrow", "bn-ruled", "bn-trule-light"].flatMap(rulesOf).join("\n");
    const colours = rules.match(/#[0-9a-fA-F]{3,8}\b/g) ?? [];
    expect(colours.length).toBeGreaterThan(0);
    for (const c of colours) expect(c.toLowerCase()).toBe("#d5d5d5");
    expect(rules).not.toMatch(/border-(left|right)/);
  });

  it("the new rules add no font size, no weight but 400 and no further print-color-adjust", () => {
    const rules = ["bn-docs", "bn-docrow", "bn-detailrow", "bn-ruled", "bn-docs-totals", "bn-trow-text", "bn-ttext", "bn-trule-light", "bn-closing"].flatMap(rulesOf).join("\n");
    expect(rules).not.toContain("font-size");
    expect(rules).not.toContain("print-color-adjust");
    for (const w of rules.match(/font-weight:\s*\d+/g) ?? []) expect(w).toMatch(/400$/);
  });

  // Measured in Chrome against the owner's receipt sample (2026-12-11): the first totals line sat 2 px low, and "N รายการ" ended 2.1 pt past the figures under it.
  it("the totals sit 17.4 px under the documents' table, and the text row's words end 2.67 px in from the right edge — the figures' own inset", () => {
    expect(rulesOf("bn-docs-totals")).toEqual([".billing-paper .bn-docs-totals { margin-top: 17.4px; }"]);
    expect(rulesOf("bn-ttext").filter((l) => l.includes(".bn-trow-text .bn-ttext"))).toEqual([".billing-paper .bn-trow-text .bn-ttext { grid-column: span 2; padding-right: 2.67px; }"]);
  });

  it("the closing block is pinned from the sheet's top, like the signatures", () => {
    const rule = rulesOf("bn-closing").find((l) => l.includes("position: absolute"));
    expect(rule).toBeDefined();
    expect(rule).toContain("left:");
    expect(rule).toContain("right:");
  });
});

// ══ The quotation's paper (the owner's ORANGE FlowAccount quotation sample, 2026-12-12) asks THREE things of the sheet ══
//  1. an item's picture — a row of its own right under the item, kept with it, waited for before printing;
//  2. `single` — one paper, no copy: the details box moves up, no blank last page (no corner triangle: the owner took it off, 2026-12-13);
//  3. (the ARCHITECTURE.md note — not testable here).
// None of them is used by the five accounting papers: their markup and stylesheet stay byte for byte (the hashes above).

const PIC = "https://res.cloudinary.com/demo/image/upload/a.jpg";

/** The invoice's items, a picture on those that have an address (by index; undefined = none). */
const withPictures = (urls: (string | undefined)[], invoice: PaperInvoiceIn = INVOICE): SheetPaperProps["figures"] =>
  billingPaperFigures([{ ...invoice, lines: invoice.lines.map((l, i) => (urls[i] ? { ...l, imageUrl: urls[i] } : l)) }], 3);
const sheetsOfCopy = (copy: "original" | "duplicate") => [...document.querySelectorAll<HTMLElement>(`[data-testid="invoice-copy-${copy}"] [data-testid="invoice-sheet"]`)];
const itemTrs = (root: ParentNode) => [...root.querySelectorAll<HTMLElement>("tbody tr.bn-row")];
const pictureTrs = (root: ParentNode) => [...root.querySelectorAll<HTMLElement>("tbody tr.bn-pic")];
const nameOfRow = (tr: HTMLElement) => tr.querySelector("td:nth-child(2)")!.textContent;
const pictureImgs = () => [...document.querySelectorAll<HTMLImageElement>("img[data-bn-picture]")];
/** jsdom never loads an image (and, with no canvas, calls every image with an address "not complete"): say what the browser would. */
const setComplete = (img: HTMLImageElement, value: boolean) => Object.defineProperty(img, "complete", { configurable: true, get: () => value });
const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("SheetPaper — an item's picture: a row of its own right under the item", () => {
  it("in the original, the copy and the measuring copy: tr.bn-pic comes right after its item row — an empty first cell, then ONE cell over the other eight holding the picture", () => {
    const { container } = render(<SheetPaper {...props({ figures: withPictures([undefined, PIC]) })} />);
    const roots: [string, ParentNode][] = [
      ["original", document.querySelector('[data-testid="invoice-copy-original"]')!],
      ["copy", document.querySelector('[data-testid="invoice-copy-duplicate"]')!],
      ["measuring copy", container.querySelector('[data-testid="invoice-measurer"]')!],
    ];
    for (const [name, root] of roots) {
      const rows = itemTrs(root);
      const pics = pictureTrs(root);
      expect(rows, name).toHaveLength(2);
      expect(pics, name).toHaveLength(1);
      // The order of the table: row 1, row 2, the picture of row 2.
      expect(rows[0].nextElementSibling, name).toBe(rows[1]);
      expect(rows[1].nextElementSibling, name).toBe(pics[0]);
      const cells = [...pics[0].children];
      expect(cells.map((c) => c.tagName), name).toEqual(["TD", "TD"]);
      expect(cells[0].textContent, name).toBe("");
      expect(cells[1].getAttribute("colspan"), name).toBe("8");
      const imgs = cells[1].querySelectorAll("img");
      expect(imgs, name).toHaveLength(1);
      expect(imgs[0].getAttribute("src"), name).toBe(PIC);
      expect(imgs[0].getAttribute("alt"), name).toBe("");
      expect(imgs[0].hasAttribute("data-bn-picture"), name).toBe(true);
      expect(imgs[0].className, name).toBe("bn-pic-img");
      // The row above it gives up its rule (the picture's row carries it); a row with no picture keeps its own.
      expect(rows[0].className, name).toBe("bn-row");
      expect(rows[1].className, name).toBe("bn-row bn-row-pic");
    }
  });

  it("the picture row is a unit of the measuring copy (and only there): the units are the rows and the pictures", () => {
    const { container } = render(<SheetPaper {...props({ figures: withPictures([PIC, PIC]) })} />);
    const measurer = container.querySelector('[data-testid="invoice-measurer"]') as HTMLElement;
    const trs = [...measurer.querySelectorAll("tbody tr")];
    // row 1, picture 1, row 2, picture 2 — every one a unit.
    expect(trs.map((tr) => tr.className)).toEqual(["bn-row bn-row-pic", "bn-pic", "bn-row bn-row-pic", "bn-pic"]);
    expect(trs.every((tr) => tr.hasAttribute("data-bn-unit"))).toBe(true);
    expect(measurer.querySelectorAll("tr[data-bn-unit]")).toHaveLength(2 + 2);
    // The printed sheets carry no marker.
    expect(document.querySelector('[data-testid="invoice-sheet"] [data-bn-unit]')).toBeNull();
    // Only the measuring copy's picture row is marked when there is one picture too.
    cleanup();
    const second = render(<SheetPaper {...props({ figures: withPictures([undefined, PIC]) })} />);
    const marked = [...second.container.querySelectorAll("tr[data-bn-unit]")];
    expect(marked).toHaveLength(3);
    expect(marked.filter((tr) => tr.classList.contains("bn-pic"))).toHaveLength(1);
    expect(second.container.querySelector('[data-testid="invoice-measurer"] tr.bn-pic')!.hasAttribute("data-bn-unit")).toBe(true);
  });

  it("under an invoice's sub-heading: the sub-heading and its row are one unit, the picture the next — and the row still loses its rule", () => {
    const second: PaperInvoiceIn = { ...INVOICE, id: "i2", docNo: "INV-B", lines: [{ ...INVOICE.lines[0], imageUrl: PIC }] };
    const { container } = render(<SheetPaper {...props({ figures: billingPaperFigures([INVOICE, second], 3) })} />);
    const measurer = container.querySelector('[data-testid="invoice-measurer"]') as HTMLElement;
    const trs = [...measurer.querySelectorAll("tbody tr")];
    expect(trs.map((tr) => tr.className)).toEqual(["bn-subhead", "bn-row", "bn-row", "bn-subhead", "bn-row bn-row-pic", "bn-pic"]);
    // Units: [heading + row], [row], [heading + row], [picture] — the row under a heading is not marked itself.
    expect(trs.map((tr) => tr.hasAttribute("data-bn-unit"))).toEqual([true, false, true, true, false, true]);
  });

  it("with no picture the table is exactly what it was: no picture row, no extra class, no marker, no image", () => {
    const { container } = render(<SheetPaper {...props()} />);
    expect(container.querySelector(".bn-pic")).toBeNull();
    expect(container.querySelector(".bn-row-pic")).toBeNull();
    expect(container.querySelector("[data-bn-picture]")).toBeNull();
    expect([...container.querySelectorAll("tr.bn-row")].map((tr) => tr.className)).toEqual(Array(6).fill("bn-row"));
  });

  it("an address that is only blanks (or empty) in the figures makes no picture row", () => {
    const figures = withPictures([undefined, undefined]);
    figures.groups[0].rows[0].imageUrl = "   ";
    figures.groups[0].rows[1].imageUrl = "";
    const { container } = render(<SheetPaper {...props({ figures })} />);
    expect(container.querySelector(".bn-pic")).toBeNull();
    expect(container.querySelector("img[data-bn-picture]")).toBeNull();
  });
});

describe("SheetPaper — a picture is kept with the row above it (keepWithPrevious)", () => {
  // bodyTop 300 leaves 750.73 px under the heading; the head takes 30.
  it("the row fits what is left of sheet 1 but row + picture do not, while both fit an empty sheet: both begin sheet 2, and the row loses its rule there", () => {
    // Row 1: 600 → 630 used. Row 2: 100 → 730 (fits). Its picture: 120 → 850 (does not). Without the keep the picture would be alone on sheet 2.
    measure.mockReturnValue({ bodyTop: 300, tableHead: 30, units: [600, 100, 120], totals: 200, note: 80 });
    render(<SheetPaper {...props({ figures: withPictures([undefined, PIC]) })} />);
    for (const copy of ["original", "duplicate"] as const) {
      const sheets = sheetsOfCopy(copy);
      expect(sheets, copy).toHaveLength(2);
      expect(itemTrs(sheets[0]).map(nameOfRow), copy).toEqual(["เครื่องวัดความหนา"]);
      expect(pictureTrs(sheets[0]), copy).toHaveLength(0);
      expect(itemTrs(sheets[1]).map(nameOfRow), copy).toEqual(["ค่าติดตั้ง"]);
      expect(pictureTrs(sheets[1]), copy).toHaveLength(1);
      expect(itemTrs(sheets[1])[0].nextElementSibling, copy).toBe(pictureTrs(sheets[1])[0]);
      expect(itemTrs(sheets[1])[0].className, copy).toBe("bn-row bn-row-pic");
      expect(itemTrs(sheets[0])[0].className, copy).toBe("bn-row");
    }
  });

  it("when row + picture fit what is left of the sheet, they stay on it, the row without its rule", () => {
    measure.mockReturnValue({ bodyTop: 300, tableHead: 30, units: [300, 100, 30], totals: 50, note: 40 });
    render(<SheetPaper {...props({ figures: withPictures([undefined, PIC]) })} />);
    const sheets = sheetsOfCopy("original");
    expect(sheets).toHaveLength(1);
    expect(itemTrs(sheets[0])).toHaveLength(2);
    expect(pictureTrs(sheets[0])).toHaveLength(1);
    expect(itemTrs(sheets[0])[1].className).toBe("bn-row bn-row-pic");
  });

  it("a picture on EVERY row: each row and its picture stay together across the sheets (never a picture at the top of a sheet with its row left behind)", () => {
    // 4 pairs of (200 + 100): 30 + 3 × 300 = 930 > 750 — the third pair does not fit sheet 1 (30 + 600 = 630; 630 + 200 fits the row, not the picture).
    const four: PaperInvoiceIn = { ...INVOICE, lines: Array.from({ length: 4 }, (_, i) => ({ ...INVOICE.lines[0], name: `รายการ ${i + 1}`, imageUrl: PIC })) };
    measure.mockReturnValue({ bodyTop: 300, tableHead: 30, units: [200, 100, 200, 100, 200, 100, 200, 100], totals: 100, note: 0 });
    render(<SheetPaper {...props({ figures: billingPaperFigures([four], 3) })} />);
    const sheets = sheetsOfCopy("original");
    expect(sheets.length).toBeGreaterThan(1);
    for (const sheet of sheets) {
      const rows = itemTrs(sheet);
      const pics = pictureTrs(sheet);
      expect(pics.length, "a picture per row on its sheet").toBe(rows.length);
      for (const row of rows) expect(row.nextElementSibling!.classList.contains("bn-pic")).toBe(true);
    }
    expect(sheets.flatMap(itemTrs).map(nameOfRow)).toEqual(["รายการ 1", "รายการ 2", "รายการ 3", "รายการ 4"]);
  });

  it("a measure whose units do not count the pictures is not believed: one sheet, as with no measure at all", () => {
    // Two rows and a picture are three units; this measure has two (it was taken before the picture came) — and two rows of 450 would make two sheets.
    measure.mockReturnValue({ bodyTop: 300, tableHead: 30, units: [450, 450], totals: 200, note: 80 });
    render(<SheetPaper {...props({ figures: withPictures([undefined, PIC]) })} />);
    for (const copy of ["original", "duplicate"] as const) {
      const sheets = sheetsOfCopy(copy);
      expect(sheets, copy).toHaveLength(1);
      expect(itemTrs(sheets[0]), copy).toHaveLength(2);
      expect(pictureTrs(sheets[0]), copy).toHaveLength(1);
    }
  });

  it("with no picture the measure is dealt exactly as before (two rows of 450: two sheets)", () => {
    measure.mockReturnValue({ bodyTop: 300, tableHead: 30, units: [450, 450], totals: 200, note: 80 });
    render(<SheetPaper {...props()} />);
    expect(sheetsOfCopy("original").length).toBeGreaterThan(1);
  });
});

describe("SheetPaper — a picture under a row that is split over sheets", () => {
  const PITCH = 17.475;
  const PAD = 6.7;
  const lineTexts = (n: number) => Array.from({ length: n }, (_, i) => `บรรทัด ${i + 1}`);
  const rowHeight = (lines: number) => lines * PITCH + PAD;
  const tallInvoice = (detail: string[]): PaperInvoiceIn => ({
    ...INVOICE,
    lines: [{ lineType: "goods", name: "เครื่องวัดความหนา", qty: 3, unit: "เครื่อง", unitPriceSatang: 1_500_000, discountSatang: 0, detailLines: detail, imageUrl: PIC }],
  });
  const linesOn = (sheet: HTMLElement) => itemTrs(sheet).flatMap((tr) => [...tr.querySelectorAll("td:nth-child(2) span.whitespace-nowrap")].map((s) => s.textContent!.replace(/\u00a0/g, "")));

  it("the picture is drawn once per copy, after the row's LAST piece, on the sheet that piece is on — and every line still appears once", () => {
    const lines = lineTexts(60);
    // The row is 60 lines (40 on sheet 1, 20 on sheet 2); its picture follows the last piece. Sheet 2 then holds 30 + 6.7 + 349.5 + 120 = 506.2 px,
    // the totals (50) fit under it and there is no note — so there are two sheets and no closing sheet of its own.
    measure.mockReturnValue({ bodyTop: 300, tableHead: 30, units: [rowHeight(60), 120], totals: 50, note: 0, tall: { 0: { lines, pitch: PITCH, pad: PAD } } });
    render(<SheetPaper {...props({ figures: billingPaperFigures([tallInvoice(lines)], 0) })} />);
    for (const copy of ["original", "duplicate"] as const) {
      const sheets = sheetsOfCopy(copy);
      expect(sheets, copy).toHaveLength(2);
      expect(sheets.flatMap(linesOn), copy).toEqual(lines);
      expect(sheets.flatMap(pictureTrs), copy).toHaveLength(1);
      expect(pictureTrs(sheets[0]), copy).toHaveLength(0);
      expect(pictureTrs(sheets[1]), copy).toHaveLength(1);
      // After the last piece, which is the only row of sheet 2 — and that piece (not the first) has lost its rule.
      expect(itemTrs(sheets[1])).toHaveLength(1);
      expect(itemTrs(sheets[1])[0].nextElementSibling, copy).toBe(pictureTrs(sheets[1])[0]);
      expect(itemTrs(sheets[1])[0].className, copy).toBe("bn-row bn-row-pic");
      // The first piece's picture is not on its sheet, so it keeps its rule.
      expect(itemTrs(sheets[0])[0].className, copy).toBe("bn-row");
    }
  });

  it("the picture alone on a sheet of its own (the last piece filled the sheet before): drawn once, the piece before it keeps its rule", () => {
    const lines = lineTexts(80);
    // 40 lines on sheet 1, 40 on sheet 2 — which is full — so the 120 px picture begins sheet 3.
    measure.mockReturnValue({ bodyTop: 300, tableHead: 30, units: [rowHeight(80), 120], totals: 200, note: 80, tall: { 0: { lines, pitch: PITCH, pad: PAD } } });
    render(<SheetPaper {...props({ figures: billingPaperFigures([tallInvoice(lines)], 0) })} />);
    for (const copy of ["original", "duplicate"] as const) {
      const sheets = sheetsOfCopy(copy);
      expect(sheets, copy).toHaveLength(3);
      expect(sheets.flatMap(linesOn), copy).toEqual(lines);
      expect(sheets.flatMap(pictureTrs), copy).toHaveLength(1);
      expect(pictureTrs(sheets[2]), copy).toHaveLength(1);
      expect(itemTrs(sheets[2]), copy).toHaveLength(0);
      // The rows on sheets 1 and 2 have no picture under them on their sheet: they keep their rule.
      expect(itemTrs(sheets[0])[0].className, copy).toBe("bn-row");
      expect(itemTrs(sheets[1])[0].className, copy).toBe("bn-row");
    }
  });
});

describe("SheetPaper — a picture changes its row's height once it has loaded: measure again", () => {
  const measurerPicture = (container: HTMLElement) => container.querySelector('[data-testid="invoice-measurer"] img[data-bn-picture]') as HTMLImageElement;

  it("a load on the measuring copy's picture measures again; so does an error (a dead picture is gone from the row — its height changes too)", () => {
    const { container } = render(<SheetPaper {...props({ figures: withPictures([undefined, PIC]) })} />);
    const img = measurerPicture(container);
    expect(img).not.toBeNull();
    const before = measure.mock.calls.length;
    fireEvent.load(img);
    expect(measure.mock.calls.length).toBe(before + 1);
    fireEvent.error(img);
    expect(measure.mock.calls.length).toBe(before + 2);
  });

  it("after the paper is gone a late load does not measure", () => {
    const { container, unmount } = render(<SheetPaper {...props({ figures: withPictures([undefined, PIC]) })} />);
    const img = measurerPicture(container);
    unmount();
    const before = measure.mock.calls.length;
    fireEvent.load(img);
    fireEvent.error(img);
    expect(measure.mock.calls.length).toBe(before);
  });
});

describe("SheetPaper — prepareForPrint waits for the item pictures, never for the logo", () => {
  afterEach(() => {
    vi.useRealTimers();
    Reflect.deleteProperty(document, "fonts");
  });
  /** Every item picture looks loaded but the original's: the one the promise has to wait for. */
  const holdOnePicture = () => {
    for (const img of pictureImgs()) setComplete(img, true);
    const waiting = document.querySelector('[data-testid="invoice-copy-original"] img[data-bn-picture]') as HTMLImageElement;
    setComplete(waiting, false);
    return waiting;
  };
  const stubFonts = (status: string) => {
    let release!: () => void;
    const ready = new Promise<void>((resolve) => {
      release = resolve;
    });
    Object.defineProperty(document, "fonts", { configurable: true, value: { status, ready, addEventListener() {}, removeEventListener() {} } });
    return release;
  };
  const renderWith = (figures: SheetPaperProps["figures"]) => {
    const ref = createRef<SheetPaperHandle>();
    render(<SheetPaper {...props({ figures })} ref={ref} />);
    return ref;
  };

  it("with no item picture it is exactly as before: it measures at once and returns nothing", () => {
    const ref = renderWith(withPictures([undefined, undefined]));
    const before = measure.mock.calls.length;
    expect(ref.current!.prepareForPrint()).toBeUndefined();
    expect(measure.mock.calls.length).toBeGreaterThan(before);
  });

  it("with no item picture and the fonts still loading it waits for the fonts only, as before", async () => {
    const ref = renderWith(withPictures([undefined, undefined]));
    const release = stubFonts("loading");
    const before = measure.mock.calls.length;
    const result = ref.current!.prepareForPrint() as Promise<void>;
    expect(typeof result.then).toBe("function");
    await flush();
    expect(measure.mock.calls.length).toBe(before);
    release();
    await result;
    expect(measure.mock.calls.length).toBeGreaterThan(before);
  });

  it("the company logo alone never makes it wait, however loaded it looks", () => {
    const ref = renderWith(withPictures([undefined, undefined]));
    const logos = [...document.querySelectorAll<HTMLImageElement>('img[alt="โลโก้บริษัท"]')];
    expect(logos.length).toBeGreaterThan(0);
    for (const logo of logos) setComplete(logo, false);
    expect(pictureImgs()).toHaveLength(0);
    const before = measure.mock.calls.length;
    expect(ref.current!.prepareForPrint()).toBeUndefined();
    expect(measure.mock.calls.length).toBeGreaterThan(before);
  });

  it("item pictures that have all loaded already do not make it wait either", () => {
    const ref = renderWith(withPictures([PIC, PIC]));
    for (const img of pictureImgs()) setComplete(img, true);
    const before = measure.mock.calls.length;
    expect(ref.current!.prepareForPrint()).toBeUndefined();
    expect(measure.mock.calls.length).toBeGreaterThan(before);
  });

  it("a picture still loading: a promise that has NOT measured before the picture's load, and has after it", async () => {
    const ref = renderWith(withPictures([undefined, PIC]));
    const waiting = holdOnePicture();
    const before = measure.mock.calls.length;
    const result = ref.current!.prepareForPrint();
    expect(typeof (result as Promise<void>).then).toBe("function");
    await flush();
    expect(measure.mock.calls.length).toBe(before);
    fireEvent.load(waiting);
    await result;
    expect(measure.mock.calls.length).toBeGreaterThan(before);
  });

  it("…and an error counts as arrived too (a dead picture is no reason to hold the print)", async () => {
    const ref = renderWith(withPictures([undefined, PIC]));
    const waiting = holdOnePicture();
    const before = measure.mock.calls.length;
    const result = ref.current!.prepareForPrint() as Promise<void>;
    await flush();
    expect(measure.mock.calls.length).toBe(before);
    fireEvent.error(waiting);
    await result;
    expect(measure.mock.calls.length).toBeGreaterThan(before);
  });

  it("it waits for EVERY picture that is still loading, not just the first", async () => {
    const ref = renderWith(withPictures([PIC, PIC]));
    const pictures = pictureImgs();
    expect(pictures).toHaveLength(6); // two items with a picture each: in the original, in the copy and in the measuring copy
    for (const img of pictures) setComplete(img, false);
    const before = measure.mock.calls.length;
    let settled = false;
    const result = (ref.current!.prepareForPrint() as Promise<void>).then(() => {
      settled = true;
    });
    // All but the last one arrive: it is still waiting. (The last in the page's order is one of the measuring copy's; those measure
    // on their own account when they load, so only whether the promise has settled is looked at here.)
    for (const img of pictures.slice(0, -1)) fireEvent.load(img);
    await flush();
    expect(settled).toBe(false);
    fireEvent.load(pictures[pictures.length - 1]);
    await result;
    expect(settled).toBe(true);
    expect(measure.mock.calls.length).toBeGreaterThan(before);
  });

  it("the fonts AND the picture: it waits for both", async () => {
    const ref = renderWith(withPictures([undefined, PIC]));
    const waiting = holdOnePicture();
    const release = stubFonts("loading");
    const before = measure.mock.calls.length;
    const result = ref.current!.prepareForPrint() as Promise<void>;
    fireEvent.load(waiting);
    await flush();
    expect(measure.mock.calls.length, "the picture is in, the fonts are not").toBe(before);
    release();
    await result;
    expect(measure.mock.calls.length).toBeGreaterThan(before);
  });

  it("never longer than 5 s: a picture that never arrives is given up on, and the paper is measured", async () => {
    const ref = renderWith(withPictures([undefined, PIC]));
    holdOnePicture();
    const before = measure.mock.calls.length;
    vi.useFakeTimers();
    const result = ref.current!.prepareForPrint() as Promise<void>;
    await vi.advanceTimersByTimeAsync(4999);
    expect(measure.mock.calls.length).toBe(before);
    await vi.advanceTimersByTimeAsync(1);
    await result;
    expect(measure.mock.calls.length).toBeGreaterThan(before);
  });

  it("a picture that arrives in time does not leave the 5 s wait running behind it", async () => {
    const ref = renderWith(withPictures([undefined, PIC]));
    const waiting = holdOnePicture();
    vi.useFakeTimers();
    const result = ref.current!.prepareForPrint() as Promise<void>;
    fireEvent.load(waiting);
    await result;
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("SheetPaper — single: one paper, no copy", () => {
  // The owner took the quotation's orange triangle at the top right off (2026-12-13): a single paper has no top corner at all.
  const topCorners = (root: ParentNode) => [...root.querySelectorAll('[data-testid$="-top-corner"], .bn-top-corner')];
  const twoSheets = () => measure.mockReturnValue({ bodyTop: 300, tableHead: 30, units: [450, 450], totals: 200, note: 80 });

  it("no copy: there is no duplicate section and no copy's corner — yet the root is still the print root, with both stylesheets", () => {
    const { container } = render(<SheetPaper {...props({ single: true, copyWords: null })} />);
    expect(container.querySelector('[data-testid="invoice-copy-duplicate"]')).toBeNull();
    expect(container.querySelector('[data-testid="invoice-copy-corner"]')).toBeNull();
    expect(container.querySelector(".bn-copy-2")).toBeNull();
    const root = container.querySelector('[data-testid="invoice-paper"]')!;
    expect(root.hasAttribute("data-print-root")).toBe(true);
    expect(root.classList.contains("bn-single")).toBe(true);
    expect([...container.querySelectorAll("style")].map((s) => s.textContent)).toEqual([PAPER_PRINT_CSS, BILLING_PAPER_CSS]);
    // The one paper is all there is: its sheet, the measuring copy.
    expect(container.querySelectorAll('[data-testid="invoice-sheet"]')).toHaveLength(1);
    expect(container.querySelector('[data-testid="invoice-measurer"]')).not.toBeNull();
    expect(container.querySelectorAll('[data-testid="invoice-signatures"]')).toHaveLength(1);
  });

  it("still no copy when the paper has copy words (single is its own switch)", () => {
    const { container } = render(<SheetPaper {...props({ single: true })} />);
    expect(container.querySelector('[data-testid="invoice-copy-duplicate"]')).toBeNull();
    expect(container.querySelectorAll('[data-testid="invoice-copy-label"]')).toHaveLength(1); // the original's only (the measuring copy has no test ids)
    expect(original().getByTestId("invoice-copy-label")).toHaveTextContent("ต้นฉบับ (เอกสารออกเป็นชุด)");
    expect(container.textContent).not.toContain("สำเนา");
  });

  it("no sheet of the original has a triangle at the top right — nor does the measuring copy (the owner took it off, 2026-12-13)", () => {
    twoSheets();
    const { container } = render(<SheetPaper {...props({ single: true, copyWords: null })} />);
    const sheets = sheetsOfCopy("original");
    expect(sheets.length).toBeGreaterThan(1);
    for (const sheet of sheets) {
      expect(topCorners(sheet)).toHaveLength(0);
      expect(sheet.querySelector("svg")).toBeNull();
    }
    expect(topCorners(container)).toHaveLength(0);
    expect(container.querySelector("svg")).toBeNull();
    expect(container.querySelector('[data-testid="invoice-copy-corner"]')).toBeNull();
  });

  it("only the LAST sheet of the original is bn-sheet-last (nothing to start a new page for after it)", () => {
    twoSheets();
    const { container } = render(<SheetPaper {...props({ single: true, copyWords: null })} />);
    const sheets = sheetsOfCopy("original");
    expect(sheets.length).toBeGreaterThan(1);
    expect(sheets.map((s) => s.classList.contains("bn-sheet-last"))).toEqual([...Array(sheets.length - 1).fill(false), true]);
    // The measuring copy is never printed and is not "last" of anything.
    expect(container.querySelector('[data-testid="invoice-measurer"] .bn-sheet-last')).toBeNull();
  });

  it("one sheet: that sheet is the last", () => {
    render(<SheetPaper {...props({ single: true, copyWords: null })} />);
    const sheets = sheetsOfCopy("original");
    expect(sheets).toHaveLength(1);
    expect(sheets[0].classList.contains("bn-sheet-last")).toBe(true);
  });

  it("with printable false: still no copy, still bn-single, still no top corner (bn-sheet-last is harmless there)", () => {
    const { container } = render(<SheetPaper {...props({ single: true, printable: false, copyWords: null })} />);
    expect(container.querySelector('[data-testid="invoice-copy-duplicate"]')).toBeNull();
    expect(container.querySelector("[data-print-root]")).toBeNull();
    expect([...container.querySelectorAll("style")].map((s) => s.textContent)).toEqual([BILLING_PAPER_CSS]);
    expect(container.querySelector('[data-testid="invoice-paper"]')!.classList.contains("bn-single")).toBe(true);
    expect(topCorners(container)).toHaveLength(0);
  });

  it("not asked for (the default): no bn-single, no triangle, no bn-sheet-last — even on a paper that is not printable, where it has no copy anyway", () => {
    twoSheets();
    for (const printable of [true, false]) {
      cleanup();
      const { container } = render(<SheetPaper {...props({ printable })} />);
      expect(container.querySelector('[data-testid="invoice-paper"]')!.className).toBe("billing-paper relative mx-auto w-full");
      expect(container.querySelector(".bn-single")).toBeNull();
      expect(container.querySelector(".bn-sheet-last")).toBeNull();
      expect(topCorners(container)).toHaveLength(0);
    }
  });

  it("is part of what is measured: switching it measures again, and a repeat with the same props does not", () => {
    const { rerender } = render(<SheetPaper {...props({ copyWords: null })} />);
    const afterFirst = measure.mock.calls.length;
    rerender(<SheetPaper {...props({ copyWords: null })} />);
    expect(measure.mock.calls.length).toBe(afterFirst);
    rerender(<SheetPaper {...props({ copyWords: null, single: true })} />);
    expect(measure.mock.calls.length).toBeGreaterThan(afterFirst);
  });
});

describe("BILLING_PAPER_CSS — what the quotation's sheet added (a picture row, single)", () => {
  const lines = BILLING_PAPER_CSS.split("\n");
  const at = (line: string) => lines.indexOf(line);
  const print = BILLING_PAPER_CSS.slice(BILLING_PAPER_CSS.indexOf("@media print"));

  it("the print stylesheet gives the last sheet of a single paper no page break after it — inside @media print, after the rule that gives every sheet one", () => {
    const rule = ".billing-paper .bn-sheet-last { break-after: auto; }";
    expect(print).toContain(rule);
    expect(BILLING_PAPER_CSS.slice(0, BILLING_PAPER_CSS.indexOf("@media print"))).not.toContain("bn-sheet-last");
    const every = print.indexOf(".billing-paper .bn-sheet { box-shadow: none; break-after: page; }");
    expect(every).toBeGreaterThanOrEqual(0);
    expect(print.indexOf(rule)).toBeGreaterThan(every);
    // Same weight as the rule it undoes (two classes), and AFTER it — so it wins.
    expect(rule.startsWith(".billing-paper .bn-sheet")).toBe(true);
  });

  it("a single paper has no copy word: its details box rises 2.73 px under the title (the sample's box sits 18.67 px higher than the credit note's) — and only there", () => {
    const rule = ".billing-paper.bn-single .bn-title + .bn-details { margin-top: 2.73px; }";
    expect(lines).toContain(rule);
    // The old rule — 9.5 px under the copy word — is untouched, and the new one is written after it.
    const old = ".billing-paper .bn-details { display: grid;";
    expect(lines.find((l) => l.startsWith(old))).toContain("margin-top: 9.5px");
    expect(at(rule)).toBeGreaterThan(lines.findIndex((l) => l.startsWith(old)));
    // Scoped to .bn-single (so the invoice's preview and an invoice issued elsewhere — copyWords null, not single — do not move).
    for (const line of lines.filter((l) => l.includes(".bn-title + .bn-details"))) expect(line).toContain(".bn-single");
    // 21.4 px (the copy word and its gap) − 18.67 px (14.0 pt) = 2.73 px.
    expect(Math.round((11.9 + 9.5 - (14 * 4) / 3) * 100) / 100).toBe(2.73);
  });

  it("the quotation's top-right triangle is gone: no .bn-top-corner rule in the stylesheet and no topCorner in BILLING_SHEET (the copy's bottom-right corner stays)", () => {
    expect(lines.filter((l) => l.includes("top-corner"))).toEqual([]);
    expect(BILLING_PAPER_CSS).not.toContain("bn-top-corner");
    expect("topCorner" in BILLING_SHEET).toBe(false);
    // The copy's mark is still there, and so is its rule.
    expect("copyCorner" in BILLING_SHEET).toBe(true);
    expect(lines.some((l) => l.includes(".bn-copy-corner"))).toBe(true);
  });

  it("the picture row: the item row above gives up its rule, the picture row has it, the picture's cell starts where the description does", () => {
    const rowRule = `.billing-paper .bn-items .bn-row { border-bottom: 1px solid #d5d5d5; }`;
    const noRule = ".billing-paper .bn-items .bn-row-pic { border-bottom: 0; }";
    const picRule = ".billing-paper .bn-items .bn-pic { border-bottom: 1px solid #d5d5d5; }";
    expect(lines).toContain(rowRule);
    expect(lines).toContain(noRule);
    expect(lines).toContain(picRule);
    // After `.bn-row`, so it wins at the same weight.
    expect(at(noRule)).toBeGreaterThan(at(rowRule));
    // The cell's padding: 4 px above, 5.7 px below, 5.33 px in from the left — AFTER the description column's padding, and the heavier selector.
    const cell = lines.find((l) => l.includes(".bn-pic td") && l.includes("padding"));
    expect(cell).toBeDefined();
    expect(cell).toContain("padding: 4px 0 5.7px 5.33px");
    const descriptionColumn = lines.findIndex((l) => l.startsWith(".billing-paper .bn-items td:nth-child(2) {"));
    expect(descriptionColumn).toBeGreaterThanOrEqual(0);
    expect(lines.indexOf(cell!)).toBeGreaterThan(descriptionColumn);
    expect(cell).toContain("td:nth-child(2)");
  });

  it("the picture keeps its own shape: at most 40 mm × 32 mm, no object-fit (html2canvas ignores it)", () => {
    const rules = lines.filter((l) => l.includes(".bn-pic-img"));
    expect(rules).toEqual([".billing-paper .bn-pic-img { display: block; width: auto; height: auto; max-width: 40mm; max-height: 32mm; }"]);
    expect(rules[0]).not.toContain("object-fit");
  });

  it("every new rule is scoped to the paper", () => {
    for (const line of lines.filter((l) => /\.bn-(pic|row-pic|single|sheet-last)/.test(l))) expect(line.trimStart(), line).toMatch(/^\.billing-paper/);
  });

  it("the new rules add no font size, no weight and no print-color-adjust, and use only the one rule colour", () => {
    const rules = lines.filter((l) => /\.bn-(pic|row-pic|single|sheet-last)/.test(l)).join("\n");
    expect(rules).not.toContain("font-size");
    expect(rules).not.toContain("font-weight");
    expect(rules).not.toContain("print-color-adjust");
    for (const c of rules.match(/#[0-9a-fA-F]{3,8}\b/g) ?? []) expect(c.toLowerCase()).toBe("#d5d5d5");
  });

  it("the print stylesheet (paperPrint.ts) is untouched, byte for byte", () => {
    expect(crypto.createHash("sha256").update(PAPER_PRINT_CSS, "utf8").digest("hex")).toBe("b1dbcb9bc8237c62b6a88aeb72e1f4e6a90ebc88bd2e1f870dc4f0d13939d601");
  });
});

// ── The customer's block: two optional lines (the quotation's paper) ───────────────────────────────────────────
// `buyer.linesAfterName` — each its own <p> right under the customer's name (the quotation's "ผู้ติดต่อ …"); `buyer.linesAtEnd` —
// each its own <p> after the tax ID line (its "โทร. … · …"). Empty strings are skipped; absent (every accounting paper) the markup is
// what it always was — the hashes above pin that.

describe("SheetPaper — the customer's block: linesAfterName and linesAtEnd", () => {
  const BUYER = { name: "บริษัท ทดสอบ จำกัด", address: "99/9 อาคารเอ ชั้น 5", taxId: "0105551132071", branch: "" };
  /** The text of every <p> of the customer's block, in order. */
  const linesOf = (root: ParentNode) => [...root.querySelectorAll(".bn-customer > p")].map((p) => p.textContent);
  const withBuyer = (extra: { linesAfterName?: string[]; linesAtEnd?: string[] }) => props({ buyer: { ...BUYER, ...extra } });

  it("the lines after the name come right under it, before the address; the lines at the end come after the tax ID — in order", () => {
    render(<SheetPaper {...withBuyer({ linesAfterName: ["ผู้ติดต่อ คุณสมใจ", "แผนกจัดซื้อ"], linesAtEnd: ["โทร. 081-234-5678 · a@b.co", "แฟกซ์ 02-123-4567"] })} />);
    const expected = [
      "ลูกค้า",
      "บริษัท ทดสอบ จำกัด",
      "ผู้ติดต่อ คุณสมใจ",
      "แผนกจัดซื้อ",
      "99/9 อาคารเอ ชั้น 5",
      "เลขประจำตัวผู้เสียภาษี 0105551132071",
      "โทร. 081-234-5678 · a@b.co",
      "แฟกซ์ 02-123-4567",
    ];
    expect(linesOf(document.querySelector('[data-testid="invoice-copy-original"]')!)).toEqual(expected);
    expect(linesOf(document.querySelector('[data-testid="invoice-copy-duplicate"]')!)).toEqual(expected);
  });

  it("each line is a <p> of its own, in the block's ink (no class, no style)", () => {
    render(<SheetPaper {...withBuyer({ linesAfterName: ["ผู้ติดต่อ คุณสมใจ"], linesAtEnd: ["โทร. 081-234-5678"] })} />);
    const block = document.querySelector('[data-testid="invoice-copy-original"] .bn-customer') as HTMLElement;
    for (const text of ["ผู้ติดต่อ คุณสมใจ", "โทร. 081-234-5678"]) {
      const p = [...block.querySelectorAll("p")].find((el) => el.textContent === text)!;
      expect(p.parentElement).toBe(block);
      expect(p.getAttribute("style")).toBeNull();
      expect(p.className).not.toMatch(/text-|font-/);
    }
  });

  it("with no address and no tax ID the lines still come in order: name, lines after, lines at the end", () => {
    render(<SheetPaper {...props({ buyer: { name: "คุณสมใจ", address: "", taxId: "", branch: "", linesAfterName: ["ผู้ติดต่อ ก"], linesAtEnd: ["โทร. 081"] } })} />);
    expect(linesOf(document.querySelector('[data-testid="invoice-copy-original"]')!)).toEqual(["ลูกค้า", "คุณสมใจ", "ผู้ติดต่อ ก", "โทร. 081"]);
  });

  it("empty strings (and blanks only) are skipped", () => {
    render(<SheetPaper {...withBuyer({ linesAfterName: ["", "ผู้ติดต่อ คุณสมใจ", "   "], linesAtEnd: ["", ""] })} />);
    expect(linesOf(document.querySelector('[data-testid="invoice-copy-original"]')!)).toEqual([
      "ลูกค้า",
      "บริษัท ทดสอบ จำกัด",
      "ผู้ติดต่อ คุณสมใจ",
      "99/9 อาคารเอ ชั้น 5",
      "เลขประจำตัวผู้เสียภาษี 0105551132071",
    ]);
  });

  it("is part of what is measured: the measuring copy carries the lines too", () => {
    const { container } = render(<SheetPaper {...withBuyer({ linesAfterName: ["ผู้ติดต่อ คุณสมใจ"], linesAtEnd: ["โทร. 081-234-5678"] })} />);
    const measurer = container.querySelector('[data-testid="invoice-measurer"]')!;
    expect(linesOf(measurer)).toEqual([
      "ลูกค้า",
      "บริษัท ทดสอบ จำกัด",
      "ผู้ติดต่อ คุณสมใจ",
      "99/9 อาคารเอ ชั้น 5",
      "เลขประจำตัวผู้เสียภาษี 0105551132071",
      "โทร. 081-234-5678",
    ]);
  });

  it("changing a line measures again, and the same lines in new arrays do not", () => {
    const { rerender } = render(<SheetPaper {...withBuyer({ linesAfterName: ["ผู้ติดต่อ ก"] })} />);
    const afterFirst = measure.mock.calls.length;
    rerender(<SheetPaper {...withBuyer({ linesAfterName: ["ผู้ติดต่อ ก"] })} />);
    expect(measure.mock.calls.length).toBe(afterFirst);
    rerender(<SheetPaper {...withBuyer({ linesAfterName: ["ผู้ติดต่อ ข"] })} />);
    expect(measure.mock.calls.length).toBeGreaterThan(afterFirst);
  });

  it("none, or empty lists, is byte for byte the markup without them (what every accounting paper has)", () => {
    const html = (extra: { linesAfterName?: string[]; linesAtEnd?: string[] }) => {
      cleanup();
      return render(<SheetPaper {...withBuyer(extra)} />).container.innerHTML;
    };
    const plain = html({});
    expect(html({ linesAfterName: [], linesAtEnd: [] })).toBe(plain);
    expect(html({ linesAfterName: ["", " "], linesAtEnd: [""] })).toBe(plain);
    expect(html({ linesAfterName: ["ผู้ติดต่อ คุณสมใจ"] })).not.toBe(plain);
  });
});

// ── jump: where a click on each part of the paper leads (the quotation's editor) ──────────────────────────────
// `jump` puts `data-jump` on the parts it names — on the real sheets only, never on the measuring copy. Absent (every
// accounting paper) nothing carries the attribute, so the markup is what it was (the hashes above pin that too).

describe("SheetPaper — jump: click-to-jump regions", () => {
  const JUMP = {
    buyer: "customer",
    details: ["document", undefined, "seller"],
    items: "items",
    rows: { 1: "item:a", 2: "item:b" },
    totals: "totals",
    note: "conditions",
  };
  const three = [
    { label: "เลขที่", value: "INV1" },
    { label: "วันที่", value: "09/12/2026" },
    { label: "ผู้ขาย", value: "คุณสมศรี" },
  ];
  /** Every element under `root` that carries a `data-jump`. */
  const jumpers = (root: ParentNode) => [...root.querySelectorAll("[data-jump]")];
  const measurer = () => document.querySelector('[data-testid="invoice-measurer"]') as HTMLElement;

  it("with no jump, no element of the paper has a data-jump attribute — in the sheets or in the measuring copy", () => {
    const { container } = render(<SheetPaper {...props({ figures: withPictures([PIC, undefined]) })} />);
    expect(jumpers(container)).toEqual([]);
    expect(container.innerHTML).not.toContain("data-jump");
  });

  it("an empty jump object names nothing: nothing carries the attribute", () => {
    const { container } = render(<SheetPaper {...props({ jump: {} })} />);
    expect(jumpers(container)).toEqual([]);
  });

  it("the customer's block (.bn-customer) carries `buyer`, on every sheet of the original and of the copy", () => {
    render(<SheetPaper {...props({ jump: JUMP })} />);
    const blocks = [...document.querySelectorAll(".bn-customer")].filter((el) => !measurer().contains(el));
    expect(blocks).toHaveLength(2); // the original's and the copy's one sheet each
    for (const block of blocks) expect(block.getAttribute("data-jump")).toBe("customer");
  });

  it("each row of the ruled box carries its value on the label (dt) AND on the value (dd); an undefined entry carries none", () => {
    render(<SheetPaper {...props({ details: three, jump: JUMP })} />);
    const dl = original().getByText("เลขที่", { selector: "dt" }).closest("dl") as HTMLElement;
    const pairs = [...dl.querySelectorAll("dt")].map((dt) => [dt.getAttribute("data-jump"), dt.nextElementSibling!.getAttribute("data-jump")]);
    expect(pairs).toEqual([
      ["document", "document"],
      [null, null],
      ["seller", "seller"],
    ]);
    // Only the rows of the box: the `dl` itself and the rest of the heading carry nothing.
    expect(dl.hasAttribute("data-jump")).toBe(false);
  });

  it("fewer entries than rows: the rows past the list carry none", () => {
    render(<SheetPaper {...props({ details: three, jump: { details: ["document"] } })} />);
    const dl = original().getByText("เลขที่", { selector: "dt" }).closest("dl") as HTMLElement;
    expect([...dl.querySelectorAll("dt, dd")].map((el) => el.getAttribute("data-jump"))).toEqual(["document", "document", null, null, null, null]);
  });

  it("the rows under the box (detailsAfter) never carry one, whatever the list says", () => {
    render(<SheetPaper {...props({ details: three, detailsAfter: [{ label: "ชื่องาน", value: "งาน A" }, { label: "อื่น ๆ", value: "x" }], jump: { details: ["a", "b", "c", "d", "e"] } })} />);
    const after = original().getByText("ชื่องาน", { selector: "dt" }).closest("dl") as HTMLElement;
    expect(after.className).toContain("bn-details-after");
    expect(jumpers(after)).toEqual([]);
  });

  it("the items' table head (thead) carries `items`; the table itself and its rows do not", () => {
    render(<SheetPaper {...props({ jump: { items: "items" } })} />);
    const table = original().getByTestId("invoice-paper-items");
    expect(table.querySelector("thead")!.getAttribute("data-jump")).toBe("items");
    expect(table.hasAttribute("data-jump")).toBe(false);
    expect(jumpers(table.querySelector("tbody")!)).toEqual([]);
  });

  it("each item's row (tr.bn-row) carries rows[number]; a row the map does not name carries none", () => {
    render(<SheetPaper {...props({ jump: { rows: { 2: "item:b" } } })} />);
    const rows = itemTrs(document.querySelector('[data-testid="invoice-copy-original"]')!);
    expect(rows.map((tr) => tr.getAttribute("data-jump"))).toEqual([null, "item:b"]);
  });

  it("an item's picture row (tr.bn-pic) carries the same value as its item's row", () => {
    render(<SheetPaper {...props({ figures: withPictures([PIC, PIC]), jump: JUMP })} />);
    const root = document.querySelector('[data-testid="invoice-copy-original"]')!;
    expect(itemTrs(root).map((tr) => tr.getAttribute("data-jump"))).toEqual(["item:a", "item:b"]);
    expect(pictureTrs(root).map((tr) => tr.getAttribute("data-jump"))).toEqual(["item:a", "item:b"]);
    // Each picture row sits right under its own item's row.
    const [r1, r2] = itemTrs(root);
    const [p1, p2] = pictureTrs(root);
    expect(r1.nextElementSibling).toBe(p1);
    expect(r2.nextElementSibling).toBe(p2);
  });

  it("the totals box (.bn-totals) carries `totals`", () => {
    render(<SheetPaper {...props({ jump: JUMP })} />);
    const box = original().getByTestId("invoice-paper-totals");
    expect(box.classList.contains("bn-totals")).toBe(true);
    expect(box.getAttribute("data-jump")).toBe("totals");
    // Nothing inside the box is a region of its own: no outline lights two at once.
    expect(jumpers(box)).toEqual([]);
  });

  it("หมายเหตุ (.bn-note) carries `note`", () => {
    render(<SheetPaper {...props({ jump: JUMP })} />);
    const note = document.querySelector('[data-testid="invoice-copy-original"] .bn-note') as HTMLElement;
    expect(note.getAttribute("data-jump")).toBe("conditions");
    expect(jumpers(note)).toEqual([]);
  });

  it("nothing inside the measuring copy carries a data-jump — every part is named, every one of them is clean there", () => {
    const { container } = render(<SheetPaper {...props({ figures: withPictures([PIC, PIC]), details: three, jump: JUMP })} />);
    expect(container.querySelector('[data-testid="invoice-measurer"]')).not.toBeNull();
    expect(jumpers(measurer())).toEqual([]);
    expect(measurer().innerHTML).not.toContain("data-jump");
    // …while the sheets have plenty.
    expect(jumpers(document.querySelector('[data-testid="invoice-copy-original"]')!).length).toBeGreaterThan(8);
  });

  it("no region lies inside another: a hover outline never lights two at once", () => {
    render(<SheetPaper {...props({ figures: withPictures([PIC, PIC]), details: three, jump: JUMP })} />);
    for (const el of jumpers(document.querySelector('[data-testid="invoice-copy-original"]')!)) {
      expect(el.parentElement?.closest("[data-jump]")).toBeNull();
    }
  });

  it("a row split over sheets carries the item's value on every piece of it", () => {
    // jsdom has no layout: stand the measure in for it — one item of 60 detail lines, taller than an empty sheet, goes on over the next one.
    const PITCH = 17.475;
    const PAD = 6.7;
    const lines = Array.from({ length: 60 }, (_, i) => `บรรทัด ${i + 1}`);
    const tallOne: PaperInvoiceIn = { ...INVOICE, lines: [{ ...INVOICE.lines[0], detailLines: lines }] };
    measure.mockReturnValue({ bodyTop: 300, tableHead: 30, units: [lines.length * PITCH + PAD], totals: 200, note: 80, tall: { 0: { lines, pitch: PITCH, pad: PAD } } });
    render(<SheetPaper {...props({ figures: billingPaperFigures([tallOne], 0), jump: { rows: { 1: "item:a" } } })} />);
    const sheets = sheetsOfCopy("original");
    expect(sheets.length).toBeGreaterThan(1);
    const pieces = sheets.flatMap((sheet) => itemTrs(sheet));
    expect(pieces).toHaveLength(2);
    expect(pieces.map((tr) => tr.getAttribute("data-jump"))).toEqual(["item:a", "item:a"]);
  });

  it("the jump is not part of what is measured: new jump values do not measure again, and the same markup is made for the same figures", () => {
    const { rerender } = render(<SheetPaper {...props({ jump: JUMP })} />);
    const afterFirst = measure.mock.calls.length;
    rerender(<SheetPaper {...props({ jump: { ...JUMP, buyer: "somewhere-else", rows: { 1: "x", 2: "y" } } })} />);
    expect(measure.mock.calls.length).toBe(afterFirst);
    // …and the new value is on the page all the same.
    expect(document.querySelector('[data-testid="invoice-copy-original"] .bn-customer')!.getAttribute("data-jump")).toBe("somewhere-else");
  });

  it("with `jump` left out the accounting markup is byte for byte what a paper with an empty jump has", () => {
    const html = (extra: Partial<SheetPaperProps>) => {
      cleanup();
      return render(<SheetPaper {...props(extra)} />).container.innerHTML;
    };
    expect(html({ jump: {} })).toBe(html({}));
    expect(html({ jump: { buyer: undefined, items: undefined, totals: undefined, note: undefined, rows: {}, details: [] } })).toBe(html({}));
  });
});

// ══ taxColumns — the quotation's paper leaves out ภาษี and หัก ณ ที่จ่าย (the owner, 2026-12-15) ═══════════════════
// `taxColumns` (default true = the sample's nine columns, as every accounting paper has them) false drops the two tax columns from the
// heading, the <colgroup>, every row's cells and every colSpan, and gives their width to รายละเอียด — on the real sheets AND on the
// measuring copy (the paginator reads the row heights there). The totals' first tax-group row (and not always "exempt") has the gap.

describe("SheetPaper — taxColumns: the items table without ภาษี and หัก ณ ที่จ่าย", () => {
  const NINE = ["#", "รายละเอียด", "จำนวน", "", "ราคาต่อหน่วย", "ส่วนลด", "ภาษี", "หัก ณ ที่จ่าย", "มูลค่า"];
  const SEVEN = ["#", "รายละเอียด", "จำนวน", "", "ราคาต่อหน่วย", "ส่วนลด", "มูลค่า"];
  const NINE_WIDTHS = [6.31, 18.4, 9.75, 8.22, 12.99, 11.08, 9.17, 11.08, 12.99];
  const SEVEN_WIDTHS = [6.31, 38.65, 9.75, 8.22, 12.99, 11.08, 12.99];
  const sum = (xs: number[]) => Math.round(xs.reduce((a, b) => a + b, 0) * 100) / 100;
  const tablesOf = (container: HTMLElement): [string, HTMLElement][] => [
    ["original", container.querySelector('[data-testid="invoice-copy-original"] table.bn-items') as HTMLElement],
    ["copy", container.querySelector('[data-testid="invoice-copy-duplicate"] table.bn-items') as HTMLElement],
    ["measuring copy", container.querySelector('[data-testid="invoice-measurer"] table.bn-items') as HTMLElement],
  ];
  const heads = (table: HTMLElement) => [...table.querySelectorAll("thead th")].map((th) => th.textContent);
  const widths = (table: HTMLElement) => [...table.querySelectorAll<HTMLElement>("colgroup > col")].map((col) => parseFloat(col.style.width));
  const cellsOf = (tr: Element) => [...tr.children].map((td) => td.textContent);
  const html = (extra: Partial<SheetPaperProps>) => {
    cleanup();
    return render(<SheetPaper {...props(extra)} />).container.innerHTML;
  };

  it("left out (or true) it is the sample's nine columns, as ever — heading, widths, the 7 % and ไม่หัก cells, in the original, the copy and the measuring copy", () => {
    for (const extra of [{}, { taxColumns: true }]) {
      cleanup();
      const { container } = render(<SheetPaper {...props(extra)} />);
      for (const [name, table] of tablesOf(container)) {
        expect(heads(table), name).toEqual(NINE);
        expect(widths(table), name).toEqual(NINE_WIDTHS);
        const rows = [...table.querySelectorAll("tbody tr.bn-row")];
        expect(rows, name).toHaveLength(2);
        for (const tr of rows) expect(tr.children, name).toHaveLength(9);
        expect(cellsOf(rows[0]).slice(6, 8), name).toEqual(["7 %", "ไม่หัก"]);
      }
    }
  });

  it("`taxColumns: true` said out loud is the same markup as left out, byte for byte", () => {
    expect(html({ taxColumns: true })).toBe(html({}));
    expect(html({ taxColumns: undefined })).toBe(html({}));
  });

  it("false: seven columns in the heading, the <colgroup> and every row — on the original, the copy AND the measuring copy", () => {
    const { container } = render(<SheetPaper {...props({ taxColumns: false })} />);
    for (const [name, table] of tablesOf(container)) {
      expect(heads(table), name).toEqual(SEVEN);
      expect(table.querySelectorAll("colgroup > col"), name).toHaveLength(7);
      const rows = [...table.querySelectorAll("tbody tr.bn-row")];
      expect(rows, name).toHaveLength(2);
      for (const tr of rows) {
        expect(tr.children, name).toHaveLength(7);
        expect(tr.textContent, name).not.toContain("7 %");
        expect(tr.textContent, name).not.toContain("ไม่หัก");
      }
      // The value is the last cell.
      expect(cellsOf(rows[0]).pop(), name).toBe("15,000.00");
      expect(cellsOf(rows[1]).pop(), name).toBe("5,000.00");
    }
  });

  it("false: the columns still add up to what the nine did (99.99 %) — the two tax columns' 9.17 + 11.08 went to รายละเอียด", () => {
    expect(sum(NINE_WIDTHS)).toBe(99.99);
    const { container } = render(<SheetPaper {...props({ taxColumns: false })} />);
    for (const [name, table] of tablesOf(container)) {
      expect(widths(table), name).toEqual(SEVEN_WIDTHS);
      expect(sum(widths(table)), name).toBe(sum(NINE_WIDTHS));
      expect(widths(table)[1], name).toBeCloseTo(18.4 + 9.17 + 11.08, 2);
    }
  });

  it("false: each cell keeps its own alignment (the description and the unit left, the figures right) — the alignment follows the column, not the place", () => {
    const { container } = render(<SheetPaper {...props({ taxColumns: false })} />);
    for (const [name, table] of tablesOf(container)) {
      const row = table.querySelector("tbody tr.bn-row")!;
      expect([...row.children].map((td) => td.className), name).toEqual(["text-center", "text-left", "text-right", "text-left", "text-right", "text-right", "text-right"]);
      expect([...table.querySelectorAll("thead th")].map((th) => th.className), name).toEqual(["text-center", "text-center", "text-right", "text-left", "text-right", "text-right", "text-right"]);
    }
  });

  it("a invoice's sub-heading spans the seven columns (nine by default), a picture's cell the six after the number (eight by default)", () => {
    const second: PaperInvoiceIn = { ...INVOICE, id: "i2", docNo: "INV-B", lines: [{ ...INVOICE.lines[0], imageUrl: PIC }] };
    const figures = billingPaperFigures([INVOICE, second], 3);
    const spans = (container: HTMLElement) => ({
      sub: [...container.querySelectorAll('[data-testid="invoice-copy-original"] tr.bn-subhead td')].map((td) => td.getAttribute("colspan")),
      pic: [...container.querySelectorAll('[data-testid="invoice-copy-original"] tr.bn-pic td')].map((td) => td.getAttribute("colspan")),
    });
    expect(spans(render(<SheetPaper {...props({ figures })} />).container)).toEqual({ sub: ["9", "9"], pic: [null, "8"] });
    cleanup();
    expect(spans(render(<SheetPaper {...props({ figures, taxColumns: false })} />).container)).toEqual({ sub: ["7", "7"], pic: [null, "6"] });
  });

  it("a row split over sheets: every piece still has all seven cells (the figures on the first piece only)", () => {
    const PITCH = 17.475;
    const PAD = 6.7;
    const lines = Array.from({ length: 60 }, (_, i) => `บรรทัด ${i + 1}`);
    const tall: PaperInvoiceIn = { ...INVOICE, lines: [{ lineType: "goods", name: "เครื่องวัดความหนา", qty: 3, unit: "เครื่อง", unitPriceSatang: 1_500_000, discountSatang: 0, detailLines: lines }] };
    measure.mockReturnValue({ bodyTop: 300, tableHead: 30, units: [lines.length * PITCH + PAD], totals: 200, note: 80, tall: { 0: { lines, pitch: PITCH, pad: PAD } } });
    render(<SheetPaper {...props({ figures: billingPaperFigures([tall], 0), taxColumns: false })} />);
    const rows = sheetsOfCopy("original").flatMap((s) => itemTrs(s));
    expect(rows).toHaveLength(2);
    expect(rows.map((tr) => tr.children.length)).toEqual([7, 7]);
    expect(cellsOf(rows[0]).filter((_, i) => i !== 1)).toEqual(["1", "3", "เครื่อง", "15,000.00", "", "45,000.00"]);
    expect(cellsOf(rows[1]).filter((_, i) => i !== 1)).toEqual(["", "", "", "", "", ""]);
  });

  it("it is part of what is measured: switching it measures again, and a repeat with the same value does not", () => {
    const { rerender } = render(<SheetPaper {...props({ taxColumns: false })} />);
    const afterFirst = measure.mock.calls.length;
    rerender(<SheetPaper {...props({ taxColumns: false })} />);
    expect(measure.mock.calls.length).toBe(afterFirst);
    rerender(<SheetPaper {...props({ taxColumns: true })} />);
    expect(measure.mock.calls.length).toBeGreaterThan(afterFirst);
  });

  it("the documents' table (the receipt's) is its own columns: taxColumns changes nothing there", () => {
    const columns: SheetPaperTable["columns"] = [
      { label: "#", width: 20, headAlign: "center", cellAlign: "center" },
      { label: "เลขที่เอกสาร", width: 40, headAlign: "left", cellAlign: "left" },
      { label: "ยอดชำระ", width: 40, headAlign: "right", cellAlign: "right" },
    ];
    const table: SheetPaperTable = { className: "bn-docs tabular-nums", columns, rows: [{ key: "d1", cells: ["1", "INV1", "10.00"], ruleAfter: true }] };
    expect(html({ table, taxColumns: false })).toBe(html({ table }));
  });
});

// ══ discountColumn — the quotation's paper leaves out ส่วนลด when nothing goes out with it (the owner, 2026-12-16) ═════════════
// `discountColumn` (default true = the sample's nine columns, as every accounting paper has them) false drops the ส่วนลด column (the sixth)
// from the heading, the <colgroup>, every row's cells and every colSpan, and gives its width to รายละเอียด — on the real sheets AND on
// the measuring copy, alone or together with `taxColumns: false` (the quotation's seven become six). The totals are not its business.

describe("SheetPaper — discountColumn: the items table without ส่วนลด", () => {
  const NINE = ["#", "รายละเอียด", "จำนวน", "", "ราคาต่อหน่วย", "ส่วนลด", "ภาษี", "หัก ณ ที่จ่าย", "มูลค่า"];
  const EIGHT = ["#", "รายละเอียด", "จำนวน", "", "ราคาต่อหน่วย", "ภาษี", "หัก ณ ที่จ่าย", "มูลค่า"];
  const SEVEN = ["#", "รายละเอียด", "จำนวน", "", "ราคาต่อหน่วย", "ส่วนลด", "มูลค่า"];
  const SIX = ["#", "รายละเอียด", "จำนวน", "", "ราคาต่อหน่วย", "มูลค่า"];
  const NINE_WIDTHS = [6.31, 18.4, 9.75, 8.22, 12.99, 11.08, 9.17, 11.08, 12.99];
  const EIGHT_WIDTHS = [6.31, 29.48, 9.75, 8.22, 12.99, 9.17, 11.08, 12.99];
  const SEVEN_WIDTHS = [6.31, 38.65, 9.75, 8.22, 12.99, 11.08, 12.99];
  const SIX_WIDTHS = [6.31, 49.73, 9.75, 8.22, 12.99, 12.99];
  const sum = (xs: number[]) => Math.round(xs.reduce((a, b) => a + b, 0) * 100) / 100;
  const tablesOf = (container: HTMLElement): [string, HTMLElement][] => [
    ["original", container.querySelector('[data-testid="invoice-copy-original"] table.bn-items') as HTMLElement],
    ["copy", container.querySelector('[data-testid="invoice-copy-duplicate"] table.bn-items') as HTMLElement],
    ["measuring copy", container.querySelector('[data-testid="invoice-measurer"] table.bn-items') as HTMLElement],
  ];
  const heads = (table: HTMLElement) => [...table.querySelectorAll("thead th")].map((th) => th.textContent);
  const widths = (table: HTMLElement) => [...table.querySelectorAll<HTMLElement>("colgroup > col")].map((col) => parseFloat(col.style.width));
  const cellsOf = (tr: Element) => [...tr.children].map((td) => td.textContent);
  const html = (extra: Partial<SheetPaperProps>) => {
    cleanup();
    return render(<SheetPaper {...props(extra)} />).container.innerHTML;
  };
  /** The invoice with a discount of 1,000.00 on its first line, so the sixth cell of that row says something. */
  const DISCOUNTED: PaperInvoiceIn = { ...INVOICE, lines: [{ ...INVOICE.lines[0], discountSatang: 100_000 }, INVOICE.lines[1]] };

  it("left out (or true) it is the sample's nine columns, as ever — in the original, the copy and the measuring copy", () => {
    for (const extra of [{}, { discountColumn: true }]) {
      cleanup();
      const { container } = render(<SheetPaper {...props(extra)} />);
      for (const [name, table] of tablesOf(container)) {
        expect(heads(table), name).toEqual(NINE);
        expect(widths(table), name).toEqual(NINE_WIDTHS);
        for (const tr of table.querySelectorAll("tbody tr.bn-row")) expect(tr.children, name).toHaveLength(9);
      }
    }
  });

  it("`discountColumn: true` said out loud is the same markup as left out, byte for byte — and with the tax columns off too", () => {
    expect(html({ discountColumn: true })).toBe(html({}));
    expect(html({ discountColumn: undefined })).toBe(html({}));
    expect(html({ discountColumn: true, taxColumns: false })).toBe(html({ taxColumns: false }));
  });

  it("false: no ส่วนลด in the heading, eight columns in the heading, the <colgroup> and every row — on the original, the copy AND the measuring copy", () => {
    const { container } = render(<SheetPaper {...props({ discountColumn: false })} />);
    for (const [name, table] of tablesOf(container)) {
      expect(heads(table), name).toEqual(EIGHT);
      expect(heads(table), name).not.toContain("ส่วนลด");
      expect(table.querySelectorAll("colgroup > col"), name).toHaveLength(8);
      const rows = [...table.querySelectorAll("tbody tr.bn-row")];
      expect(rows, name).toHaveLength(2);
      for (const tr of rows) expect(tr.children, name).toHaveLength(8);
    }
  });

  it("false: the columns still add up to what the nine did (99.99 %) — the ส่วนลด 11.08 went to รายละเอียด", () => {
    expect(sum(NINE_WIDTHS)).toBe(99.99);
    const { container } = render(<SheetPaper {...props({ discountColumn: false })} />);
    for (const [name, table] of tablesOf(container)) {
      expect(widths(table), name).toEqual(EIGHT_WIDTHS);
      expect(sum(widths(table)), name).toBe(sum(NINE_WIDTHS));
      expect(widths(table)[1] - NINE_WIDTHS[1], name).toBeCloseTo(11.08, 2);
    }
  });

  it("false: a row is the nine's row without its sixth cell — even when the line HAS a discount (the prop is how the paper is drawn, not what it says)", () => {
    for (const invoice of [INVOICE, DISCOUNTED]) {
      cleanup();
      const full = render(<SheetPaper {...props({ figures: billingPaperFigures([invoice], 3) })} />).container;
      const fullRows = [...tablesOf(full)[0][1].querySelectorAll("tbody tr.bn-row")].map(cellsOf);
      cleanup();
      const less = render(<SheetPaper {...props({ figures: billingPaperFigures([invoice], 3), discountColumn: false })} />).container;
      const lessRows = [...tablesOf(less)[0][1].querySelectorAll("tbody tr.bn-row")].map(cellsOf);
      expect(lessRows).toHaveLength(2);
      lessRows.forEach((cells, i) => expect(cells).toEqual(fullRows[i].filter((_, at) => at !== 5)));
    }
    // The line with a discount really did say something in the sixth place, and that figure is gone from the row.
    cleanup();
    const full = render(<SheetPaper {...props({ figures: billingPaperFigures([DISCOUNTED], 3) })} />).container;
    expect(cellsOf(tablesOf(full)[0][1].querySelector("tbody tr.bn-row")!)[5]).toBe("1,000.00");
  });

  it("false: each cell keeps its own alignment — the alignment follows the column, not the place", () => {
    const { container } = render(<SheetPaper {...props({ discountColumn: false })} />);
    for (const [name, table] of tablesOf(container)) {
      const row = table.querySelector("tbody tr.bn-row")!;
      expect([...row.children].map((td) => td.className), name).toEqual(["text-center", "text-left", "text-right", "text-left", "text-right", "text-right", "text-right", "text-right"]);
      expect([...table.querySelectorAll("thead th")].map((th) => th.className), name).toEqual(["text-center", "text-center", "text-right", "text-left", "text-right", "text-right", "text-right", "text-right"]);
    }
  });

  it("with taxColumns: false too the table is SIX columns — #, รายละเอียด, จำนวน, the unit, ราคาต่อหน่วย, มูลค่า — and still adds up to 99.99 %", () => {
    const { container } = render(<SheetPaper {...props({ discountColumn: false, taxColumns: false })} />);
    for (const [name, table] of tablesOf(container)) {
      expect(heads(table), name).toEqual(SIX);
      expect(widths(table), name).toEqual(SIX_WIDTHS);
      expect(sum(widths(table)), name).toBe(sum(NINE_WIDTHS));
      // รายละเอียด has everything the three left out: 18.4 + 9.17 + 11.08 + 11.08.
      expect(widths(table)[1], name).toBeCloseTo(18.4 + 9.17 + 11.08 + 11.08, 2);
      const rows = [...table.querySelectorAll("tbody tr.bn-row")];
      expect(rows, name).toHaveLength(2);
      for (const tr of rows) expect(tr.children, name).toHaveLength(6);
      // The value is the last cell.
      expect(cellsOf(rows[0]).pop(), name).toBe("15,000.00");
      expect(cellsOf(rows[1]).pop(), name).toBe("5,000.00");
      expect([...rows[0].children].map((td) => td.className), name).toEqual(["text-center", "text-left", "text-right", "text-left", "text-right", "text-right"]);
      expect([...table.querySelectorAll("thead th")].map((th) => th.className), name).toEqual(["text-center", "text-center", "text-right", "text-left", "text-right", "text-right"]);
    }
  });

  it("every one of the four sets works: nine, eight (no discount), seven (no tax) and six (neither)", () => {
    const sets: [Partial<SheetPaperProps>, string[], number[]][] = [
      [{}, NINE, NINE_WIDTHS],
      [{ discountColumn: false }, EIGHT, EIGHT_WIDTHS],
      [{ taxColumns: false }, SEVEN, SEVEN_WIDTHS],
      [{ taxColumns: false, discountColumn: false }, SIX, SIX_WIDTHS],
    ];
    for (const [extra, labels, columnWidths] of sets) {
      cleanup();
      const { container } = render(<SheetPaper {...props(extra)} />);
      for (const [name, table] of tablesOf(container)) {
        expect(heads(table), name).toEqual(labels);
        expect(widths(table), name).toEqual(columnWidths);
        expect(sum(columnWidths), name).toBe(99.99);
        for (const tr of table.querySelectorAll("tbody tr.bn-row")) expect(tr.children, name).toHaveLength(labels.length);
      }
    }
  });

  it("a invoice's sub-heading spans every column, a picture's cell all but the number: 8 and 7 without ส่วนลด, 6 and 5 without it and the tax", () => {
    const second: PaperInvoiceIn = { ...INVOICE, id: "i2", docNo: "INV-B", lines: [{ ...INVOICE.lines[0], imageUrl: PIC }] };
    const figures = billingPaperFigures([INVOICE, second], 3);
    const spans = (container: HTMLElement) => ({
      sub: [...container.querySelectorAll('[data-testid="invoice-copy-original"] tr.bn-subhead td')].map((td) => td.getAttribute("colspan")),
      pic: [...container.querySelectorAll('[data-testid="invoice-copy-original"] tr.bn-pic td')].map((td) => td.getAttribute("colspan")),
    });
    expect(spans(render(<SheetPaper {...props({ figures })} />).container)).toEqual({ sub: ["9", "9"], pic: [null, "8"] });
    cleanup();
    expect(spans(render(<SheetPaper {...props({ figures, discountColumn: false })} />).container)).toEqual({ sub: ["8", "8"], pic: [null, "7"] });
    cleanup();
    expect(spans(render(<SheetPaper {...props({ figures, taxColumns: false, discountColumn: false })} />).container)).toEqual({ sub: ["6", "6"], pic: [null, "5"] });
  });

  it("a row split over sheets: every piece still has all eight cells (the figures on the first piece only)", () => {
    const PITCH = 17.475;
    const PAD = 6.7;
    const lines = Array.from({ length: 60 }, (_, i) => `บรรทัด ${i + 1}`);
    const tall: PaperInvoiceIn = { ...INVOICE, lines: [{ lineType: "goods", name: "เครื่องวัดความหนา", qty: 3, unit: "เครื่อง", unitPriceSatang: 1_500_000, discountSatang: 0, detailLines: lines }] };
    measure.mockReturnValue({ bodyTop: 300, tableHead: 30, units: [lines.length * PITCH + PAD], totals: 200, note: 80, tall: { 0: { lines, pitch: PITCH, pad: PAD } } });
    render(<SheetPaper {...props({ figures: billingPaperFigures([tall], 0), discountColumn: false })} />);
    const rows = sheetsOfCopy("original").flatMap((s) => itemTrs(s));
    expect(rows).toHaveLength(2);
    expect(rows.map((tr) => tr.children.length)).toEqual([8, 8]);
    expect(cellsOf(rows[0]).filter((_, i) => i !== 1)).toEqual(["1", "3", "เครื่อง", "15,000.00", "7 %", "ไม่หัก", "45,000.00"]);
    expect(cellsOf(rows[1]).filter((_, i) => i !== 1)).toEqual(["", "", "", "", "", "", ""]);
  });

  it("it is part of what is measured: switching it measures again, and a repeat with the same value does not", () => {
    const { rerender } = render(<SheetPaper {...props({ discountColumn: false })} />);
    const afterFirst = measure.mock.calls.length;
    rerender(<SheetPaper {...props({ discountColumn: false })} />);
    expect(measure.mock.calls.length).toBe(afterFirst);
    rerender(<SheetPaper {...props({ discountColumn: true })} />);
    expect(measure.mock.calls.length).toBeGreaterThan(afterFirst);
    const afterBack = measure.mock.calls.length;
    rerender(<SheetPaper {...props({ discountColumn: false })} />);
    expect(measure.mock.calls.length).toBeGreaterThan(afterBack);
  });

  it("the measuring copy has the same columns as the sheets WHEN it is measured (the row heights are read off this table)", () => {
    const seen: number[] = [];
    // (The file's `beforeEach` returns the mock, which vitest then calls after the test as a clean-up — with no element: skip that call.)
    measure.mockImplementation((el) => {
      if (el) seen.push(el.querySelector("table.bn-items thead tr")!.children.length);
      return null;
    });
    const { rerender } = render(<SheetPaper {...props({ discountColumn: false })} />);
    expect(seen.at(-1)).toBe(8);
    rerender(<SheetPaper {...props({ discountColumn: true })} />);
    expect(seen.at(-1)).toBe(9);
    rerender(<SheetPaper {...props({ discountColumn: false, taxColumns: false })} />);
    expect(seen.at(-1)).toBe(6);
  });

  it("the sixth cell keeps the right padding of the cell it was in the nine (the stylesheet pads the 6th cell 5.33px and the 7th and later 9.33px)", () => {
    const sixthStyle = (extra: Partial<SheetPaperProps>) => {
      cleanup();
      const { container } = render(<SheetPaper {...props(extra)} />);
      return [...tablesOf(container)[0][1].querySelectorAll("tbody tr.bn-row")].map((tr) => (tr.children[5] as HTMLElement).getAttribute("style"));
    };
    // Nine, and seven without the tax columns: the sixth cell is the discount's, as the stylesheet expects — nothing is written.
    expect(sixthStyle({})).toEqual([null, null]);
    expect(sixthStyle({ taxColumns: false })).toEqual([null, null]);
    // Without the discount the sixth cell is ภาษี (eight) or มูลค่า (six): each was past the sixth place before.
    expect(sixthStyle({ discountColumn: false })).toEqual(["padding-right: 9.33px;", "padding-right: 9.33px;"]);
    expect(sixthStyle({ discountColumn: false, taxColumns: false })).toEqual(["padding-right: 9.33px;", "padding-right: 9.33px;"]);
    // …and no other cell, in no set, carries a style.
    cleanup();
    const { container } = render(<SheetPaper {...props({ discountColumn: false, taxColumns: false })} />);
    const row = tablesOf(container)[0][1].querySelector("tbody tr.bn-row")!;
    expect([...row.children].map((td) => td.hasAttribute("style"))).toEqual([false, false, false, false, false, true]);
    expect(tablesOf(container)[0][1].querySelector("thead [style]")).toBeNull();
  });

  it("the totals are not its business: the same totals block with and without the column", () => {
    const totals = (extra: Partial<SheetPaperProps>) => {
      cleanup();
      return render(<SheetPaper {...props(extra)} />).container.querySelector('[data-testid="invoice-copy-original"] [data-testid="invoice-paper-totals"]')!.innerHTML;
    };
    expect(totals({ discountColumn: false })).toBe(totals({}));
    expect(totals({ discountColumn: false, taxColumns: false })).toBe(totals({ taxColumns: false }));
  });

  it("the documents' table (the receipt's) is its own columns: discountColumn changes nothing there", () => {
    const columns: SheetPaperTable["columns"] = [
      { label: "#", width: 20, headAlign: "center", cellAlign: "center" },
      { label: "เลขที่เอกสาร", width: 40, headAlign: "left", cellAlign: "left" },
      { label: "ยอดชำระ", width: 40, headAlign: "right", cellAlign: "right" },
    ];
    const table: SheetPaperTable = { className: "bn-docs tabular-nums", columns, rows: [{ key: "d1", cells: ["1", "INV1", "10.00"], ruleAfter: true }] };
    expect(html({ table, discountColumn: false })).toBe(html({ table }));
  });
});

// ══ logoAbove — the quotation's own logo, ABOVE our company's name (the owner, 2026-12-16) ════════════════════════════════════════
// `logoAbove` (an address; absent = every accounting paper) puts a plain `<img class="bn-logo-above">` straight in the heading's left column,
// over our company's lines, in place of the website logo that sits beside them. The lines themselves are the same either way.

describe("SheetPaper — logoAbove: a logo above our company's name instead of the website's beside it", () => {
  const SITE_LOGO = "/images/profin-logo-3.png";
  const ABOVE = "/x.png";
  const html = (extra: Partial<SheetPaperProps>) => {
    cleanup();
    return render(<SheetPaper {...props(extra)} />).container.innerHTML;
  };
  const copies = () => [
    ["original", document.querySelector('[data-testid="invoice-copy-original"]') as HTMLElement],
    ["copy", document.querySelector('[data-testid="invoice-copy-duplicate"]') as HTMLElement],
    ["measuring copy", document.querySelector('[data-testid="invoice-measurer"]') as HTMLElement],
  ] as const;
  /** Our company's name line in a copy (the measuring copy carries no test ids, so it is found by its words). */
  const sellerNameIn = (copy: HTMLElement) => [...copy.querySelectorAll<HTMLElement>(".bn-head-left p")].find((p) => p.textContent!.includes(SELLER.name))!;

  it("without it, every sheet has the website's logo BESIDE the name (in a flex row with it) and no `.bn-logo-above`", () => {
    const { container } = render(<SheetPaper {...props()} />);
    for (const [name, copy] of copies()) {
      const logos = copy.querySelectorAll<HTMLImageElement>('img[alt="โลโก้บริษัท"]');
      expect(logos, name).toHaveLength(1);
      expect(logos[0], name).toHaveAttribute("src", SITE_LOGO);
      expect(logos[0].closest(".flex")!.contains(sellerNameIn(copy)), name).toBe(true);
      expect(copy.querySelector(".bn-logo-above"), name).toBeNull();
    }
    // (The stylesheet, which names the class, is not the markup.)
    expect(container.innerHTML.replace(/<style>[\s\S]*?<\/style>/g, "")).not.toContain("bn-logo-above");
  });

  it("with it, every sheet — the original's, the copy's and the measuring copy's — has ONE `img.bn-logo-above` with that address and no website logo", () => {
    const { container } = render(<SheetPaper {...props({ logoAbove: ABOVE })} />);
    for (const [name, copy] of copies()) {
      const logos = copy.querySelectorAll<HTMLImageElement>('img[alt="โลโก้บริษัท"]');
      expect(logos, name).toHaveLength(1);
      expect(logos[0], name).toHaveAttribute("src", ABOVE);
      expect(logos[0], name).toHaveClass("bn-logo-above");
      expect(copy.querySelectorAll("img.bn-logo-above"), name).toHaveLength(1);
      expect(copy.querySelector(`img[src="${SITE_LOGO}"]`), name).toBeNull();
    }
    expect(container.innerHTML).not.toContain(SITE_LOGO);
  });

  it("it is straight in the left column, before our company's lines — no flex row around it, nothing with a data-jump or a picture mark", () => {
    render(<SheetPaper {...props({ logoAbove: ABOVE })} />);
    for (const [name, copy] of copies()) {
      const logo = copy.querySelector<HTMLImageElement>("img.bn-logo-above")!;
      const sellerName = sellerNameIn(copy);
      expect(sellerName, name).toBeDefined();
      expect(logo.parentElement, name).toHaveClass("bn-head-left");
      expect(logo.nextElementSibling!.contains(sellerName), name).toBe(true);
      expect(logo.compareDocumentPosition(sellerName) & Node.DOCUMENT_POSITION_FOLLOWING, name).toBeTruthy();
      expect(copy.querySelector(".bn-head-left .flex"), name).toBeNull();
      expect(logo.hasAttribute("data-jump"), name).toBe(false);
      expect(logo.closest("[data-jump]"), name).toBeNull();
      expect(logo.hasAttribute("data-bn-picture"), name).toBe(false);
      expect(logo.hasAttribute("data-bn-signature"), name).toBe(false);
    }
  });

  it("our company's lines are the same either way: the name, address, tax id and contact, byte for byte", () => {
    const lines = (extra: Partial<SheetPaperProps>) => {
      cleanup();
      render(<SheetPaper {...props(extra)} />);
      return original().getByTestId("invoice-seller-name").parentElement!.innerHTML;
    };
    expect(lines({ logoAbove: ABOVE })).toBe(lines({}));
  });

  it("`logoAbove` left out, undefined or an empty string is the same markup as before, byte for byte", () => {
    expect(html({ logoAbove: undefined })).toBe(html({}));
    expect(html({ logoAbove: "" })).toBe(html({}));
  });

  it("it is part of what is measured: switching it measures again, and a repeat with the same address does not", () => {
    const { rerender } = render(<SheetPaper {...props({ logoAbove: ABOVE })} />);
    const afterFirst = measure.mock.calls.length;
    rerender(<SheetPaper {...props({ logoAbove: ABOVE })} />);
    expect(measure.mock.calls.length).toBe(afterFirst);
    rerender(<SheetPaper {...props({})} />);
    expect(measure.mock.calls.length).toBeGreaterThan(afterFirst);
    const afterOff = measure.mock.calls.length;
    rerender(<SheetPaper {...props({ logoAbove: ABOVE })} />);
    expect(measure.mock.calls.length).toBeGreaterThan(afterOff);
    const afterOn = measure.mock.calls.length;
    rerender(<SheetPaper {...props({ logoAbove: "/y.png" })} />);
    expect(measure.mock.calls.length).toBeGreaterThan(afterOn);
  });

  // Step E.3 (the owner, 2026-12-16): the quotation's logo leads to the logo choice when clicked — `jump.logo`.
  it("`jump.logo` puts a data-jump on the logo img — on the sheets, never on the measuring copy — and nothing else changes in the logo's markup", () => {
    render(<SheetPaper {...props({ logoAbove: ABOVE, jump: { logo: "logo" } })} />);
    for (const [name, copy] of copies()) {
      const logo = copy.querySelector<HTMLImageElement>("img.bn-logo-above")!;
      if (name === "measuring copy") {
        expect(logo.hasAttribute("data-jump"), name).toBe(false);
        expect(copy.querySelector("[data-jump]"), name).toBeNull();
      } else {
        expect(logo, name).toHaveAttribute("data-jump", "logo");
        // It is the region itself: nothing around it is another region, and it is not an item's or a signature's picture.
        expect(logo.closest("[data-jump]"), name).toBe(logo);
        expect(logo.parentElement!.closest("[data-jump]"), name).toBeNull();
        expect(logo.hasAttribute("data-bn-picture"), name).toBe(false);
        expect(logo.hasAttribute("data-bn-signature"), name).toBe(false);
      }
      expect(logo, name).toHaveAttribute("src", ABOVE);
      expect(logo, name).toHaveAttribute("alt", "โลโก้บริษัท");
      expect(logo.className, name).toBe("bn-logo-above");
    }
  });

  it("with `logoAbove` but no `jump.logo` (an empty jump, or other parts only) the logo carries no data-jump", () => {
    for (const jump of [{}, { buyer: "customer" }]) {
      cleanup();
      render(<SheetPaper {...props({ logoAbove: ABOVE, jump })} />);
      for (const [name, copy] of copies()) expect(copy.querySelector("img.bn-logo-above")!.hasAttribute("data-jump"), name).toBe(false);
    }
  });

  it("without `logoAbove` there is NO logo img of the quotation's kind even when `jump.logo` is given — and the website's logo carries no data-jump either", () => {
    const { container } = render(<SheetPaper {...props({ jump: { logo: "logo" } })} />);
    expect(container.querySelector("img.bn-logo-above")).toBeNull();
    for (const [name, copy] of copies()) {
      const logos = copy.querySelectorAll<HTMLImageElement>('img[alt="โลโก้บริษัท"]');
      expect(logos, name).toHaveLength(1);
      expect(logos[0], name).toHaveAttribute("src", SITE_LOGO);
      expect(logos[0].hasAttribute("data-jump"), name).toBe(false);
    }
    expect(container.innerHTML).not.toContain('data-jump="logo"');
  });

  it("an accounting paper's markup is the same whether or not a `jump.logo` is handed to it (it never has the logo img to carry it)", () => {
    expect(html({ jump: { logo: "logo" } })).toBe(html({}));
  });

  it("the `.bn-logo-above` rule holds the box: exactly 59.1 px tall, at most 280 px wide, the picture contained and kept at the left (E.3)", () => {
    const m = BILLING_PAPER_CSS.match(/^\.billing-paper \.bn-head-left \.bn-logo-above \{([^}]*)\}/m);
    expect(m, "no rule for .billing-paper .bn-head-left .bn-logo-above").not.toBeNull();
    const css = m![1];
    expect(css).toMatch(/(?:^|[\s;])height:\s*59\.1px\s*;/);
    expect(css).toMatch(/max-width:\s*280px\s*;/);
    expect(css).toMatch(/object-fit:\s*contain\s*;/);
    expect(css).toMatch(/object-position:\s*left center\s*;/);
    expect(css).toMatch(/width:\s*auto\s*;/);
    // …and the rule is ONE line, which is how the CSS-hash test above leaves it out.
    expect(BILLING_PAPER_CSS.split("\n").filter((line) => line.includes(".bn-logo-above"))).toHaveLength(1);
  });

  it("the rule's two numbers are the ones lib/quotationLogo.ts exports (the settings page's preview uses them too)", () => {
    expect(LOGO_PRINT_HEIGHT_PX).toBe(59.1);
    expect(LOGO_PRINT_MAX_WIDTH_PX).toBe(280);
    expect(BILLING_PAPER_CSS).toContain(`height: ${LOGO_PRINT_HEIGHT_PX}px`);
    expect(BILLING_PAPER_CSS).toContain(`max-width: ${LOGO_PRINT_MAX_WIDTH_PX}px`);
  });

  it("the print never waits for it, however loaded it looks", () => {
    const ref = createRef<SheetPaperHandle>();
    render(<SheetPaper {...props({ logoAbove: ABOVE })} ref={ref} />);
    const logos = [...document.querySelectorAll<HTMLImageElement>("img.bn-logo-above")];
    expect(logos.length).toBeGreaterThan(0);
    for (const logo of logos) setComplete(logo, false);
    expect(pictureImgs()).toHaveLength(0);
    const before = measure.mock.calls.length;
    expect(ref.current!.prepareForPrint()).toBeUndefined();
    expect(measure.mock.calls.length).toBeGreaterThan(before);
  });
});

describe("SheetPaper — the totals' first tax-group row has the gap (bn-trow-b1), whichever row it is", () => {
  const rowOf = (key: string) => original().getByTestId("invoice-paper-totals").querySelector(`[data-row="${key}"]`) as HTMLElement;
  const without = (...keys: string[]): SheetPaperProps["figures"] => {
    const figures = billingPaperFigures([INVOICE], 3);
    return { ...figures, rows: figures.rows.filter((r) => !keys.includes(r.key)) };
  };

  it("an accounting paper has exempt first: it has bn-trow-b1, the rest of the group bn-trow-b, and the wht row is there — nothing changed", () => {
    render(<SheetPaper {...props()} />);
    expect(rowOf("exempt").className).toBe("bn-trow bn-trow-b1");
    expect(rowOf("taxable").className).toBe("bn-trow bn-trow-b");
    expect(rowOf("vat").className).toBe("bn-trow bn-trow-b");
    expect(rowOf("grand").className).toBe("bn-trow bn-trow-b");
    expect(rowOf("wht")).not.toBeNull();
    expect(document.querySelectorAll('[data-testid="invoice-copy-original"] .bn-trow-b1')).toHaveLength(1);
  });

  it("with no exempt row the first of the group that IS there begins it: taxable", () => {
    render(<SheetPaper {...props({ figures: without("exempt") })} />);
    expect(rowOf("taxable").className).toBe("bn-trow bn-trow-b1");
    expect(rowOf("vat").className).toBe("bn-trow bn-trow-b");
    expect(document.querySelectorAll('[data-testid="invoice-copy-original"] .bn-trow-b1')).toHaveLength(1);
  });

  it("with no exempt and no taxable row it is vat (the quotation's) — one row, not two", () => {
    render(<SheetPaper {...props({ figures: without("exempt", "taxable", "wht") })} />);
    expect(rowOf("vat").className).toBe("bn-trow bn-trow-b1");
    expect(rowOf("grand").className).toBe("bn-trow bn-trow-b");
    expect(document.querySelectorAll('[data-testid="invoice-copy-original"] .bn-trow-b1')).toHaveLength(1);
    // The rows before the group and the one after the heavy rule are as they were.
    expect(rowOf("subtotal").className).toBe("bn-trow");
    expect(rowOf("payable").className).toBe("bn-trow");
  });
});

// ══ Three signature blocks (the quotation's, step 5.2) ═══════════════════════════════════════════════════════════
// `signatures` is two blocks (every accounting paper: the markup is what it always was — the hashes above pin that) OR three: ONE row
// across the content width, each block a pair [sign box | date box]. The quotation's three are ผู้สั่งซื้อสินค้า (signed by hand),
// ผู้เสนอราคา and ผู้อนุมัติ. The first has a sign box AND a date box; the last two (`dateBox: false`, the owner 2026-12-13) are ONE sign box
// each — their signature picture over the line, their name under it, then the role — with no date box, no วันที่ and no date text.

describe("SheetPaper — three signature blocks", () => {
  const SIG = "https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/signatures/seller1.png";
  const SIG2 = "https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/signatures/approver1.png";
  const THREE: SheetPaperProps["signatures"] = [
    { party: "ในนาม บริษัท ลูกค้า จำกัด", role: "ผู้สั่งซื้อสินค้า", nameRow: true },
    { party: "", role: "ผู้เสนอราคา", name: "คุณวิชัย ยอดขาย", imageUrl: SIG, dateBox: false },
    { party: "ในนาม บริษัท โปรฟิน แล็บสเกล จำกัด", role: "ผู้อนุมัติ", name: "คุณสมศรี อนุมัติ", imageUrl: SIG2, dateBox: false },
  ];
  const three = (over: Partial<SheetPaperProps> = {}) => props({ signatures: THREE, single: true, copyWords: null, ...over });
  const row = () => document.querySelector('[data-testid="invoice-copy-original"] [data-testid="invoice-signatures"]') as HTMLElement;
  const blocks = () => [...row().querySelectorAll<HTMLElement>(":scope > .bn-sig-3")];
  const signImages = () => [...document.querySelectorAll<HTMLImageElement>("img[data-bn-signature]")];
  const texts = (root: ParentNode, selector: string) => [...root.querySelectorAll(selector)].map((el) => el.textContent);

  it("ONE .bn-sign row (also .bn-sign-3) holding three blocks, left to right: ผู้สั่งซื้อสินค้า, ผู้เสนอราคา, ผู้อนุมัติ", () => {
    render(<SheetPaper {...three()} />);
    expect(document.querySelectorAll('[data-testid="invoice-copy-original"] [data-testid="invoice-signatures"]')).toHaveLength(1);
    expect(row().classList.contains("bn-sign")).toBe(true);
    expect(row().classList.contains("bn-sign-3")).toBe(true);
    expect(blocks()).toHaveLength(3);
    expect(row().children).toHaveLength(3);
    // The role of each block is the last text of its sign box.
    expect(blocks().map((b) => b.querySelector(".bn-sig-box")!.lastElementChild!.textContent)).toEqual(["ผู้สั่งซื้อสินค้า", "ผู้เสนอราคา", "ผู้อนุมัติ"]);
  });

  it("each block is a party line over a pair of boxes; every box has a room above its line — the FIRST block has [sign | date] (the date's box saying วันที่), the other two ONLY the sign box", () => {
    render(<SheetPaper {...three()} />);
    const boxesOf = (block: HTMLElement) => [...block.querySelectorAll(":scope > .bn-sig-pair > .bn-sig-box")];
    expect(blocks().map((b) => boxesOf(b).length)).toEqual([2, 1, 1]);
    for (const block of blocks()) {
      expect(block.firstElementChild!.tagName).toBe("P");
      expect(block.firstElementChild!.classList.contains("bn-sig-party")).toBe(true);
      expect(block.querySelectorAll(":scope > .bn-sig-pair")).toHaveLength(1);
      for (const box of boxesOf(block)) {
        expect(box.querySelectorAll(":scope > .bn-sig-room")).toHaveLength(1);
        expect(box.querySelectorAll(":scope > .bn-sig-line")).toHaveLength(1);
        // The room is ABOVE the line.
        expect(box.firstElementChild!.classList.contains("bn-sig-room")).toBe(true);
        expect(box.children[1].classList.contains("bn-sig-line")).toBe(true);
      }
    }
    expect(boxesOf(blocks()[0])[1].lastElementChild!.textContent).toBe("วันที่");
  });

  it("a block without a date box is marked as a solo one (bn-sig-solo) — the stylesheet's hook for its width — and the customer's is not", () => {
    render(<SheetPaper {...three()} />);
    expect(blocks().map((b) => b.classList.contains("bn-sig-solo"))).toEqual([false, true, true]);
    expect(blocks().every((b) => b.classList.contains("bn-sig-3"))).toBe(true);
  });

  it("`dateBox` left out (or true) is a date box; only false takes it off", () => {
    render(<SheetPaper {...three({ signatures: [THREE[0], { ...THREE[1], dateBox: true }, { ...THREE[2], dateBox: undefined }] })} />);
    expect(blocks().map((b) => b.querySelectorAll(".bn-sig-box").length)).toEqual([2, 2, 2]);
    expect(blocks().map((b) => b.classList.contains("bn-sig-solo"))).toEqual([false, false, false]);
  });

  it("NO วันที่ and no date text in the blocks without a date box — the word is printed once on the whole row, under the customer's line", () => {
    render(<SheetPaper {...three()} />);
    expect(row().textContent!.split("วันที่")).toHaveLength(2);
    expect(blocks()[0].textContent).toContain("วันที่");
    for (const block of [blocks()[1], blocks()[2]]) {
      expect(block.textContent).not.toContain("วันที่");
      expect(block.textContent).not.toMatch(/\d{2}\/\d{2}\/\d{4}/);
      expect(block.querySelector(".bn-sig-date")).toBeNull();
    }
  });

  it("the customer's date box is blank — a line to write on, nothing in the room above it", () => {
    render(<SheetPaper {...three()} />);
    const dateBox = blocks()[0].querySelectorAll(".bn-sig-box")[1];
    expect([...dateBox.children].map((c) => c.className)).toEqual(["bn-sig-room", "bn-sig-line", ""]);
    expect(dateBox.querySelector(".bn-sig-room")!.childElementCount).toBe(0);
    expect(dateBox.querySelector(".bn-sig-room")!.textContent).toBe("");
  });

  it("the party lines: the customer's and ours as given; the middle one is empty but holds its line's height (a non-breaking space)", () => {
    render(<SheetPaper {...three()} />);
    expect(blocks().map((b) => b.querySelector(".bn-sig-party")!.textContent)).toEqual(["ในนาม บริษัท ลูกค้า จำกัด", "\u00a0", "ในนาม บริษัท โปรฟิน แล็บสเกล จำกัด"]);
  });

  it("the name rows are under the line, before the role, WITHOUT brackets (the owner, 2026-12-15); the customer's is an empty row of dots to write in", () => {
    render(<SheetPaper {...three()} />);
    const names = blocks().map((b) => b.querySelector(".bn-sig-name")?.textContent);
    expect(names[0]).toMatch(/^\.{20,}$/);
    expect(names.slice(1)).toEqual(["คุณวิชัย ยอดขาย", "คุณสมศรี อนุมัติ"]);
    for (const name of names) expect(name).not.toMatch(/[()]/);
    for (const block of blocks()) {
      const box = block.querySelector(".bn-sig-box")!;
      // line, name row, role.
      expect([...box.children].map((c) => c.className)).toEqual(["bn-sig-room", "bn-sig-line", "bn-sig-name", ""]);
    }
  });

  it("a block with no name and no nameRow has no name row at all", () => {
    render(<SheetPaper {...three({ signatures: [THREE[0], { party: "", role: "ผู้เสนอราคา", dateBox: false }, THREE[2]] })} />);
    expect(blocks()[1].querySelector(".bn-sig-name")).toBeNull();
    expect(texts(blocks()[1], ".bn-sig-box > p")).toEqual(["ผู้เสนอราคา"]);
  });

  it("…and with a date box (the default) its second box says วันที่", () => {
    render(<SheetPaper {...three({ signatures: [THREE[0], { party: "", role: "ผู้เสนอราคา" }, THREE[2]] })} />);
    expect(texts(blocks()[1], ".bn-sig-box > p")).toEqual(["ผู้เสนอราคา", "วันที่"]);
  });

  it("nameRow with a name prints the name (nameRow only asks for the row to be there)", () => {
    render(<SheetPaper {...three({ signatures: [{ ...THREE[0], name: "คุณลูกค้า" }, THREE[1], THREE[2]] })} />);
    expect(blocks()[0].querySelector(".bn-sig-name")!.textContent).toBe("คุณลูกค้า");
  });

  it("the picture is over the sign line, with an alt naming the signer — and nowhere for a block with no picture", () => {
    render(<SheetPaper {...three({ signatures: [THREE[0], THREE[1], { ...THREE[2], imageUrl: undefined }] })} />);
    const imgs = [...row().querySelectorAll<HTMLImageElement>("img")];
    expect(imgs).toHaveLength(1);
    expect(imgs[0].getAttribute("alt")).toBe("ลายเซ็น คุณวิชัย ยอดขาย");
    expect(imgs[0].hasAttribute("data-bn-signature")).toBe(true);
    expect(imgs[0].classList.contains("bn-sig-img")).toBe(true);
    expect(imgs[0].parentElement!.classList.contains("bn-sig-room")).toBe(true);
    expect(imgs[0].closest(".bn-sig-box")!.firstElementChild).toBe(imgs[0].parentElement);
    expect(blocks()[0].querySelector("img")).toBeNull();
    expect(blocks()[2].querySelector("img")).toBeNull();
    // It is not an ITEM picture.
    expect(imgs[0].hasAttribute("data-bn-picture")).toBe(false);
  });

  it("a Cloudinary picture goes through the resizer (480 px wide, the best format); the address is not changed otherwise", () => {
    render(<SheetPaper {...three()} />);
    const src = signImages()[0].getAttribute("src")!;
    expect(src).toBe(cloudinaryResized(SIG, 480));
    expect(src).toContain("w_480");
    expect(src).toContain("/samples/mycom/signatures/seller1.png");
  });

  it("a picture the resizer does not take (not on Cloudinary) is shown as it is", () => {
    const other = "https://example.com/sig.png";
    render(<SheetPaper {...three({ signatures: [THREE[0], { ...THREE[1], imageUrl: other }, THREE[2]] })} />);
    expect(signImages()[0].getAttribute("src")).toBe(other);
  });

  it("a picture with no name still has an alt", () => {
    render(<SheetPaper {...three({ signatures: [THREE[0], { party: "", role: "ผู้เสนอราคา", imageUrl: SIG }, THREE[2]] })} />);
    expect(signImages()[0].getAttribute("alt")).toBe("ลายเซ็น");
  });

  it("no picture anywhere: no <img> at all (the logo aside) — the lines, names and dates are all still there", () => {
    render(<SheetPaper {...three({ signatures: [THREE[0], { ...THREE[1], imageUrl: undefined }, { ...THREE[2], imageUrl: undefined }] })} />);
    expect(row().querySelectorAll("img")).toHaveLength(0);
    // The customer's two lines (sign, date) and one for each of the others.
    expect(row().querySelectorAll(".bn-sig-line")).toHaveLength(4);
    const names = texts(row(), ".bn-sig-name");
    expect(names[0]).toMatch(/^\.{20,}$/);
    expect(names.slice(1)).toEqual(["คุณวิชัย ยอดขาย", "คุณสมศรี อนุมัติ"]);
  });

  it("on the sheet only: the measuring copy has no signatures at all (so no picture can feed the measuring)", () => {
    const { container } = render(<SheetPaper {...three()} />);
    const measurer = container.querySelector('[data-testid="invoice-measurer"]')!;
    expect(measurer.querySelector(".bn-sign")).toBeNull();
    expect(measurer.querySelector("img[data-bn-signature]")).toBeNull();
  });

  it("on the closing sheet only, like the two blocks: a paper of several sheets has the row on the last one", () => {
    measure.mockReturnValue({ bodyTop: 300, tableHead: 30, units: [450, 450], totals: 200, note: 80 });
    render(<SheetPaper {...three()} />);
    const sheets = sheetsOfCopy("original");
    expect(sheets.length).toBeGreaterThan(1);
    expect(sheets.map((s) => s.querySelectorAll(".bn-sign-3").length)).toEqual([...Array(sheets.length - 1).fill(0), 1]);
  });

  it("the copy (a printable, not single paper) carries the three blocks too", () => {
    render(<SheetPaper {...props({ signatures: THREE })} />);
    expect(duplicate().getByTestId("invoice-signatures").classList.contains("bn-sign-3")).toBe(true);
    expect(duplicate().getByTestId("invoice-signatures").querySelectorAll(".bn-sig-3")).toHaveLength(3);
  });

  it("two blocks are what they were: the three-block-only fields of a block (name, nameRow, dateBox) are ignored and the markup is byte for byte the same", () => {
    // `imageUrl` is NOT among them any more — since 2026-12-16 the two-block foot draws it (and `dateText`), see "two blocks: our signature picture and date".
    const plain: SheetPaperProps["signatures"] = [
      { party: "ในนาม คุณสมใจ", role: "ผู้รับสินค้า" },
      { party: "ในนาม บริษัท", role: "ผู้ส่งสินค้า" },
    ];
    const decorated: SheetPaperProps["signatures"] = [
      { party: "ในนาม คุณสมใจ", role: "ผู้รับสินค้า", nameRow: true, name: "x", dateBox: false },
      { party: "ในนาม บริษัท", role: "ผู้ส่งสินค้า", name: "y", dateBox: false },
    ];
    const html = (signatures: SheetPaperProps["signatures"]) => {
      cleanup();
      return render(<SheetPaper {...props({ signatures })} />).container.innerHTML;
    };
    // `signatures` is part of what is measured, not of the markup — the sheets are the same.
    const strip = (s: string) => s.replace(/<style>[\s\S]*?<\/style>/g, "");
    expect(strip(html(decorated))).toBe(strip(html(plain)));
    cleanup();
    const two = strip(render(<SheetPaper {...props({ signatures: plain })} />).container.innerHTML);
    for (const marker of ["bn-sign-3", "bn-sig-3", "bn-sig-solo", "bn-sig-room", "bn-sig-img", "bn-sig-name", "bn-sig-date", "bn-sig-party", "data-bn-signature"]) {
      expect(two, marker).not.toContain(marker);
    }
  });

  it("is part of what is measured: switching the blocks measures again, and a repeat with the same blocks does not", () => {
    const { rerender } = render(<SheetPaper {...three()} />);
    const afterFirst = measure.mock.calls.length;
    rerender(<SheetPaper {...three({ signatures: [...THREE] as unknown as SheetPaperProps["signatures"] })} />);
    expect(measure.mock.calls.length).toBe(afterFirst);
    rerender(<SheetPaper {...three({ signatures: [THREE[0], { ...THREE[1], name: "คนอื่น" }, THREE[2]] })} />);
    expect(measure.mock.calls.length).toBeGreaterThan(afterFirst);
  });

  it("a signature picture's load or error does not measure again — it is not in the measuring copy and changes no row", () => {
    render(<SheetPaper {...three()} />);
    const before = measure.mock.calls.length;
    for (const img of signImages()) {
      fireEvent.load(img);
      fireEvent.error(img);
    }
    expect(measure.mock.calls.length).toBe(before);
  });

  describe("jump on the blocks", () => {
    it("`signatures` names the blocks by place: only those named carry a data-jump (the row itself and the parts inside never do)", () => {
      render(<SheetPaper {...three({ jump: { signatures: [undefined, "seller", "seller"] } })} />);
      expect(blocks().map((b) => b.getAttribute("data-jump"))).toEqual([null, "seller", "seller"]);
      expect(row().hasAttribute("data-jump")).toBe(false);
      expect(row().querySelectorAll(".bn-sig-3 [data-jump]")).toHaveLength(0);
    });

    it("a click on a picture, a name or a line of a block reaches the block's value through closest()", () => {
      render(<SheetPaper {...three({ jump: { signatures: [undefined, "seller", "other"] } })} />);
      expect(signImages()[0].closest("[data-jump]")!.getAttribute("data-jump")).toBe("seller");
      expect(blocks()[2].querySelector(".bn-sig-name")!.closest("[data-jump]")!.getAttribute("data-jump")).toBe("other");
      expect(blocks()[0].querySelector(".bn-sig-line")!.closest("[data-jump]")).toBeNull();
    });

    it("fewer entries than blocks: the rest carry none", () => {
      render(<SheetPaper {...three({ jump: { signatures: ["customer"] } })} />);
      expect(blocks().map((b) => b.getAttribute("data-jump"))).toEqual(["customer", null, null]);
    });

    it("never on the measuring copy, and nothing without `signatures` in the jump", () => {
      const { container } = render(<SheetPaper {...three({ jump: { signatures: [undefined, "seller", "seller"] } })} />);
      expect(container.querySelector('[data-testid="invoice-measurer"]')!.innerHTML).not.toContain("data-jump");
      cleanup();
      render(<SheetPaper {...three({ jump: { buyer: "customer" } })} />);
      expect(row().querySelectorAll("[data-jump]")).toHaveLength(0);
    });

    // Step P.1 changed this: the `signatures` jump now applies on the one- and two-block feet too (the purchase order's editor), so a
    // two-block foot carries one only when the jump names it — the accounting papers never pass a jump, so theirs carry none.
    // The one- and two-block feet's jump is guarded in sheetPaperFootJump.test.tsx.
    it("two blocks carry none when the jump names none of them (the accounting papers pass no jump at all)", () => {
      render(<SheetPaper {...props({ jump: { buyer: "customer" } })} />);
      expect(row().querySelectorAll("[data-jump]")).toHaveLength(0);
      expect(row().innerHTML).not.toContain("data-jump");
      cleanup();
      render(<SheetPaper {...props()} />);
      expect(row().querySelectorAll("[data-jump]")).toHaveLength(0);
    });

    it("the jump is not part of what is measured", () => {
      const { rerender } = render(<SheetPaper {...three({ jump: { signatures: [undefined, "seller", "seller"] } })} />);
      const afterFirst = measure.mock.calls.length;
      rerender(<SheetPaper {...three({ jump: { signatures: [undefined, "elsewhere", "elsewhere"] } })} />);
      expect(measure.mock.calls.length).toBe(afterFirst);
      expect(blocks()[1].getAttribute("data-jump")).toBe("elsewhere");
    });
  });
});

describe("SheetPaper — prepareForPrint also waits for the signature pictures", () => {
  const SIG = "https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/signatures/seller1.png";
  const withSignature: SheetPaperProps["signatures"] = [
    { party: "ในนาม บริษัท ลูกค้า จำกัด", role: "ผู้สั่งซื้อสินค้า", nameRow: true },
    { party: "", role: "ผู้เสนอราคา", name: "คุณวิชัย ยอดขาย", imageUrl: SIG, dateBox: false },
    { party: "ในนาม บริษัท เรา", role: "ผู้อนุมัติ", nameRow: true, dateBox: false },
  ];
  const signImages = () => [...document.querySelectorAll<HTMLImageElement>("img[data-bn-signature]")];
  const renderIt = (over: Partial<SheetPaperProps> = {}) => {
    const ref = createRef<SheetPaperHandle>();
    render(<SheetPaper {...props({ signatures: withSignature, single: true, copyWords: null, ...over })} ref={ref} />);
    return ref;
  };
  afterEach(() => {
    vi.useRealTimers();
    Reflect.deleteProperty(document, "fonts");
  });

  it("a signature picture already loaded: it measures at once and returns nothing, as before", () => {
    const ref = renderIt();
    for (const img of signImages()) setComplete(img, true);
    const before = measure.mock.calls.length;
    expect(ref.current!.prepareForPrint()).toBeUndefined();
    expect(measure.mock.calls.length).toBeGreaterThan(before);
  });

  it("a signature picture still loading: a promise that has NOT measured before its load, and has after it", async () => {
    const ref = renderIt();
    expect(signImages()).toHaveLength(1);
    setComplete(signImages()[0], false);
    const before = measure.mock.calls.length;
    const result = ref.current!.prepareForPrint();
    expect(typeof (result as Promise<void>).then).toBe("function");
    await flush();
    expect(measure.mock.calls.length).toBe(before);
    fireEvent.load(signImages()[0]);
    await result;
    expect(measure.mock.calls.length).toBeGreaterThan(before);
  });

  it("…and an error counts as arrived too", async () => {
    const ref = renderIt();
    setComplete(signImages()[0], false);
    const before = measure.mock.calls.length;
    const result = ref.current!.prepareForPrint() as Promise<void>;
    await flush();
    expect(measure.mock.calls.length).toBe(before);
    fireEvent.error(signImages()[0]);
    await result;
    expect(measure.mock.calls.length).toBeGreaterThan(before);
  });

  it("an item picture AND a signature picture: it waits for both", async () => {
    const ref = renderIt({ figures: withPictures([undefined, "https://res.cloudinary.com/demo/image/upload/a.jpg"]) });
    for (const img of pictureImgs()) setComplete(img, true);
    const itemPicture = document.querySelector('[data-testid="invoice-copy-original"] img[data-bn-picture]') as HTMLImageElement;
    setComplete(itemPicture, false);
    setComplete(signImages()[0], false);
    let settled = false;
    const result = (ref.current!.prepareForPrint() as Promise<void>).then(() => {
      settled = true;
    });
    fireEvent.load(itemPicture);
    await flush();
    expect(settled, "the signature is still on its way").toBe(false);
    fireEvent.load(signImages()[0]);
    await result;
    expect(settled).toBe(true);
  });

  it("never longer than 5 s: a signature that never arrives is given up on, and the paper is measured", async () => {
    const ref = renderIt();
    setComplete(signImages()[0], false);
    const before = measure.mock.calls.length;
    vi.useFakeTimers();
    const result = ref.current!.prepareForPrint() as Promise<void>;
    await vi.advanceTimersByTimeAsync(4999);
    expect(measure.mock.calls.length).toBe(before);
    await vi.advanceTimersByTimeAsync(1);
    await result;
    expect(measure.mock.calls.length).toBeGreaterThan(before);
  });

  it("one that arrives in time does not leave the 5 s wait running behind it", async () => {
    const ref = renderIt();
    setComplete(signImages()[0], false);
    vi.useFakeTimers();
    const result = ref.current!.prepareForPrint() as Promise<void>;
    fireEvent.load(signImages()[0]);
    await result;
    expect(vi.getTimerCount()).toBe(0);
  });

  it("with the fonts still loading it waits for them too", async () => {
    const ref = renderIt();
    setComplete(signImages()[0], false);
    let release!: () => void;
    const ready = new Promise<void>((resolve) => {
      release = resolve;
    });
    Object.defineProperty(document, "fonts", { configurable: true, value: { status: "loading", ready, addEventListener() {}, removeEventListener() {} } });
    const before = measure.mock.calls.length;
    const result = ref.current!.prepareForPrint() as Promise<void>;
    fireEvent.load(signImages()[0]);
    await flush();
    expect(measure.mock.calls.length, "the picture is in, the fonts are not").toBe(before);
    release();
    await result;
    expect(measure.mock.calls.length).toBeGreaterThan(before);
  });

  it("a paper with two blocks has nothing to wait for (the company logo never counts)", () => {
    const ref = renderIt({ signatures: [{ party: "ในนาม ก", role: "ผู้รับ" }, { party: "ในนาม ข", role: "ผู้ส่ง" }] });
    for (const logo of document.querySelectorAll<HTMLImageElement>('img[alt="โลโก้บริษัท"]')) setComplete(logo, false);
    expect(signImages()).toHaveLength(0);
    expect(ref.current!.prepareForPrint()).toBeUndefined();
  });
});

describe("BILLING_PAPER_CSS — the three signature blocks' rules", () => {
  const lines = BILLING_PAPER_CSS.split("\n");
  const rules = lines.filter((l) => /\.bn-sign-3|\.bn-sig-3|\.bn-sig-solo|\.bn-sig-room|\.bn-sig-img|\.bn-sig-name|\.bn-sig-date|\.bn-sig-party/.test(l));
  const rule = (needle: string) => rules.find((l) => l.includes(needle));

  it("there are rules for the row, the block, the solo block, the party line, the room, the picture and the name — and none for a date text any more", () => {
    for (const cls of [".bn-sign-3", ".bn-sig-3", ".bn-sig-solo", ".bn-sig-party", ".bn-sig-room", ".bn-sig-img", ".bn-sig-name"]) {
      expect(rules.some((l) => l.includes(cls)), cls).toBe(true);
    }
    expect(BILLING_PAPER_CSS).not.toContain("bn-sig-date");
  });

  it("every one is scoped to the paper AND to a single paper — `.billing-paper.bn-single .bn-sign-3 …` — so no accounting paper can be touched", () => {
    expect(rules.length).toBeGreaterThan(5);
    for (const line of rules) expect(line.trimStart(), line).toMatch(/^\.billing-paper\.bn-single \.bn-sign-3 /);
  });

  it("none of them is in the print stylesheet (paperPrint.ts) and none is a print-only rule", () => {
    for (const cls of ["bn-sign-3", "bn-sig-3", "bn-sig-solo", "bn-sig-room", "bn-sig-img", "bn-sig-name", "bn-sig-date"]) expect(PAPER_PRINT_CSS).not.toContain(cls);
    expect(BILLING_PAPER_CSS.slice(BILLING_PAPER_CSS.indexOf("@media print"))).not.toMatch(/bn-sig-(3|solo|room|img|name|date|party)|bn-sign-3/);
  });

  it("sizes: the customer's block 220 px (sign box 128 px, 8 px, date box 84 px); the other two ONE sign box of 180 px each — the gaps are what is left", () => {
    expect(rule(".bn-sig-box {")).toContain("width: 128px");
    expect(rule(".bn-sig-box:last-child")).toContain("width: 84px");
    expect(rule(".bn-sig-pair")).toContain("gap: 8px");
    expect(rule(".bn-sig-3 {")).toContain("width: 220px");
    // A solo block (no date box): its block and its one box are 180 px — the box rule is the more specific, so it beats :last-child's 84 px.
    expect(rule(".bn-sig-solo {")).toContain("width: 180px");
    const soloBox = rule(".bn-sig-solo .bn-sig-box")!;
    expect(soloBox).toContain("width: 180px");
    expect(soloBox).toContain(":only-child");
    expect(rules.indexOf(soloBox)).toBeGreaterThan(rules.indexOf(rule(".bn-sig-box:last-child")!));
    // The content width: A4 210 mm less the two 12.7 mm margins = 697.7 px. The row is space-between: the two gaps are what the blocks leave.
    const contentPx = ((210 - 2 * BILLING_SHEET.sideMarginMm) / 25.4) * 96;
    expect(contentPx).toBeCloseTo(697.7, 1);
    expect(220 + 180 + 180).toBeLessThan(contentPx);
    expect((contentPx - (220 + 180 + 180)) / 2).toBeCloseTo(58.85, 1);
  });

  it("the customer's party line may run on over the salesperson's empty one (up to 440 px, which stays inside block 1 + gap + block 2); the others stop at their block", () => {
    const first = rule(".bn-sig-3:first-child .bn-sig-party")!;
    expect(first).toContain("max-width: 440px");
    const contentPx = ((210 - 2 * BILLING_SHEET.sideMarginMm) / 25.4) * 96;
    const gap = (contentPx - 580) / 2;
    expect(440).toBeLessThanOrEqual(220 + gap + 180);
    expect(rule(".bn-sig-party")).toContain("overflow: hidden");
    expect(rule(".bn-sig-party")).toContain("text-overflow: ellipsis");
  });

  it("the room above the line is 64.7 px (it was the sample's 75.3 px — the owner's 12 px / 8 px under the line took 10.6 px of it, 2026-12-15); the old pair's margin is switched off in this row", () => {
    expect(rule(".bn-sig-room {")).toContain("height: 64.7px");
    expect(rule(".bn-sig-pair")).toContain("margin-top: 0");
    // The two-block rule is still there, untouched: 75.3 px above the lines, 4.7 px under them (the accounting papers).
    expect(lines).toContain(".billing-paper .bn-sig-pair { display: flex; gap: 13.33px; margin-top: 75.3px; }");
    expect(BILLING_PAPER_CSS.split("\n")).toContain(".billing-paper .bn-sig-box p { margin-top: 4.7px; text-align: center; }");
  });

  it("the name row sits 12 px under the sign line and the role 8 px under the name (the base `p` margin is 4.7 px): both rules are the 3-block foot's alone and heavier than it", () => {
    const name = rules.find((l) => l.includes("p.bn-sig-name {"))!;
    const role = rules.find((l) => l.includes("p.bn-sig-name + p"))!;
    expect(name).toContain("margin-top: 12px");
    expect(role).toContain("margin-top: 8px");
    // The name row's own rule is still the first one that names it (it also has the nowrap rules).
    expect(rule(".bn-sig-name")).toBe(name);
    for (const line of [name, role]) expect(line.trimStart()).toMatch(/^\.billing-paper\.bn-single \.bn-sign-3 \.bn-sig-box p\.bn-sig-name/);
    // The customer's date label sits on the row of the dots beside it, so the first block reads as one line of lines.
    const date = rules.find((l) => l.includes(":not(.bn-sig-solo) .bn-sig-box:last-child p"))!;
    expect(date).toContain("margin-top: 12px");
    // …and nothing in the accounting papers' two-block foot is touched: the only `p` margin outside this row is the old 4.7 px.
    const outside = lines.filter((l) => /\.bn-sig-box p\b/.test(l) && !/\.bn-sign-3/.test(l));
    expect(outside).toEqual([".billing-paper .bn-sig-box p { margin-top: 4.7px; text-align: center; }"]);
  });

  it("the picture is at most 64 px tall and as wide as the box, in its own proportions", () => {
    const img = rule(".bn-sig-img")!;
    expect(img).toContain("max-height: 64px");
    expect(img).toContain("max-width: 100%");
    expect(img).toContain("width: auto");
    expect(img).toContain("height: auto");
  });

  it("the party line and the name row never wrap (a wrapped line would push the lines out of line with each other)", () => {
    expect(rule(".bn-sig-party")).toContain("white-space: nowrap");
    expect(rule(".bn-sig-name")).toContain("white-space: nowrap");
  });

  it("nothing reaches the page number: the row's top 944.5 px + party line + room 64.7 + line + (12 + name row) + (8 + role) < 1089.8 px — with the clearance it had before the owner's spacing (7.2 px)", () => {
    const line = 15 * 1.165;
    const bottom = BILLING_SHEET.signTopPx + line + 64.7 + 1 + (12 + line) + (8 + line);
    expect(bottom).toBeLessThan(BILLING_SHEET.pageNumberTopPx);
    expect(bottom).toBeCloseTo(1082.625, 2);
    // The room was taken from above the line, not from the page number: the old foot (75.3 room, 4.7 + 4.7) ended at the very same place.
    const before = BILLING_SHEET.signTopPx + line + 75.3 + 1 + (4.7 + line) + (4.7 + line);
    expect(bottom).toBeCloseTo(before, 2);
    expect(BILLING_SHEET.pageNumberTopPx - bottom).toBeGreaterThan(7);
    // The tallest picture still fits its room.
    expect(64).toBeLessThanOrEqual(64.7);
    // …and the sheet's foot.
    expect(bottom).toBeLessThan(BILLING_SHEET.heightMm * (96 / 25.4));
  });
});

// ══ Two signature blocks: OUR block's picture and date (the owner, 2026-12-16) ═══════════════════════════════════════
// On the five accounting papers OUR sign line may carry a salesperson's signature PICTURE (`imageUrl`) and OUR วันที่ line a date (`dateText`,
// already formatted dd/mm/yyyy). Both are drawn ABSOLUTELY, in the room that is already above the lines, so nothing on the sheet moves, and only
// when given: an unsigned paper's markup is byte for byte what it was (the hash tests above). No name is ever printed.

describe("SheetPaper — two blocks: our signature picture and date", () => {
  const SIG = "https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/signatures/seller1.png";
  const two = (ours: Partial<SheetPaperProps["signatures"][1]> = {}, customer: Partial<SheetPaperProps["signatures"][0]> = {}): SheetPaperProps["signatures"] => [
    { party: "ในนาม คุณสมใจ", role: "ผู้รับสินค้า", ...customer },
    { party: "ในนาม บริษัท โปรฟิน แล็บสเกล จำกัด", role: "ผู้อนุมัติ", ...ours },
  ];
  const foot = (copy: "original" | "duplicate" = "original") =>
    document.querySelector(`[data-testid="invoice-copy-${copy}"] [data-testid="invoice-signatures"]`) as HTMLElement;
  /** The four boxes of the foot, left to right: the customer's sign box and date box, then ours. */
  const boxes = (copy: "original" | "duplicate" = "original") => [...foot(copy).querySelectorAll<HTMLElement>(".bn-sig-box")];
  const signImages = () => [...document.querySelectorAll<HTMLImageElement>("img[data-bn-signature]")];
  const strip = (html: string) => html.replace(/<style>[\s\S]*?<\/style>/g, "");
  const html = (extra: Partial<SheetPaperProps>) => {
    cleanup();
    return strip(render(<SheetPaper {...props(extra)} />).container.innerHTML);
  };

  it("an imageUrl on OUR block: the picture stands in OUR sign box (the third), above its line — on the original AND the copy", () => {
    render(<SheetPaper {...props({ signatures: two({ imageUrl: SIG }) })} />);
    for (const copy of ["original", "duplicate"] as const) {
      const [customerSign, customerDate, oursSign, oursDate] = boxes(copy);
      const img = oursSign.querySelector<HTMLImageElement>("img[data-bn-signature]")!;
      expect(img, copy).not.toBeNull();
      expect(img.getAttribute("alt")).toBe("ลายเซ็น");
      // The picture sits in a holder that is the box's FIRST child, right before the line, and the role is under the line as ever.
      expect(img.parentElement!.classList.contains("bn-sig-over")).toBe(true);
      expect(oursSign.firstElementChild).toBe(img.parentElement);
      expect(oursSign.children[1].classList.contains("bn-sig-line")).toBe(true);
      expect(oursSign.querySelector("p")!.textContent).toBe("ผู้อนุมัติ");
      // Only the box that holds a picture is marked; the other three are plain boxes.
      expect(oursSign.className).toBe("bn-sig-box bn-sig-signed");
      expect([customerSign.className, customerDate.className, oursDate.className]).toEqual(["bn-sig-box", "bn-sig-box", "bn-sig-box"]);
      expect(customerSign.querySelector("img")).toBeNull();
      expect(customerDate.querySelector("img")).toBeNull();
      expect(oursDate.querySelector("img")).toBeNull();
    }
    expect(signImages()).toHaveLength(2); // one on each copy
  });

  it("a Cloudinary picture goes through the resizer (480 px wide), as the quotation's does; an address the resizer does not take is shown as it is", () => {
    render(<SheetPaper {...props({ signatures: two({ imageUrl: SIG }) })} />);
    const src = signImages()[0].getAttribute("src")!;
    expect(src).toBe(cloudinaryResized(SIG, 480));
    expect(src).toContain("w_480");
    expect(src).toContain("/samples/mycom/signatures/seller1.png");
    cleanup();
    render(<SheetPaper {...props({ signatures: two({ imageUrl: "https://example.com/sig.png" }) })} />);
    expect(signImages()[0].getAttribute("src")).toBe("https://example.com/sig.png");
  });

  it("the picture is not an item picture, and the three-block foot's classes are not used for it", () => {
    render(<SheetPaper {...props({ signatures: two({ imageUrl: SIG }) })} />);
    const img = signImages()[0];
    expect(img.hasAttribute("data-bn-picture")).toBe(false);
    expect(img.className).toBe("");
    expect(foot().className).toBe("bn-sign");
    for (const marker of ["bn-sign-3", "bn-sig-3", "bn-sig-solo", "bn-sig-room", "bn-sig-img", "bn-sig-name", "bn-sig-party"]) expect(foot().innerHTML, marker).not.toContain(marker);
  });

  it("a dateText on OUR block: the date stands in OUR date box (the fourth), above its line, with the วันที่ label under it as ever", () => {
    render(<SheetPaper {...props({ signatures: two({ dateText: "16/12/2026" }) })} />);
    for (const copy of ["original", "duplicate"] as const) {
      const [customerSign, customerDate, oursSign, oursDate] = boxes(copy);
      const when = oursDate.querySelector(".bn-sig-when") as HTMLElement;
      expect(when, copy).not.toBeNull();
      expect(when.textContent).toBe("16/12/2026");
      // It is the box's first child, before the line; the box is marked; the label is still the last child.
      expect(oursDate.firstElementChild).toBe(when);
      expect(oursDate.children[1].classList.contains("bn-sig-line")).toBe(true);
      expect(oursDate.querySelector("p")!.textContent).toBe("วันที่");
      expect(oursDate.className).toBe("bn-sig-box bn-sig-signed");
      // The date is plain text in a block that is not a <p> (the box's `p` rule would put a margin on it).
      expect(when.tagName).toBe("DIV");
      expect(when.children).toHaveLength(0);
      expect([customerSign.className, customerDate.className, oursSign.className]).toEqual(["bn-sig-box", "bn-sig-box", "bn-sig-box"]);
      expect(customerDate.querySelector(".bn-sig-when")).toBeNull();
    }
  });

  it("both together, each in its own box; either one alone marks only its own box", () => {
    render(<SheetPaper {...props({ signatures: two({ imageUrl: SIG, dateText: "01/02/2027" }) })} />);
    const [, , oursSign, oursDate] = boxes();
    expect(oursSign.className).toBe("bn-sig-box bn-sig-signed");
    expect(oursDate.className).toBe("bn-sig-box bn-sig-signed");
    expect(oursSign.querySelector(".bn-sig-when")).toBeNull();
    expect(oursDate.querySelector("img")).toBeNull();
    cleanup();
    render(<SheetPaper {...props({ signatures: two({ imageUrl: SIG }) })} />);
    expect(boxes().map((b) => b.className)).toEqual(["bn-sig-box", "bn-sig-box", "bn-sig-box bn-sig-signed", "bn-sig-box"]);
    cleanup();
    render(<SheetPaper {...props({ signatures: two({ dateText: "01/02/2027" }) })} />);
    expect(boxes().map((b) => b.className)).toEqual(["bn-sig-box", "bn-sig-box", "bn-sig-box", "bn-sig-box bn-sig-signed"]);
  });

  it("the customer's block has neither unless it is GIVEN them — the two blocks are drawn the same way, the papers only ever give them to ours", () => {
    render(<SheetPaper {...props({ signatures: two({ imageUrl: SIG, dateText: "16/12/2026" }) })} />);
    const [customerSign, customerDate] = boxes();
    expect(customerSign.querySelector("img")).toBeNull();
    expect(customerDate.querySelector(".bn-sig-when")).toBeNull();
    cleanup();
    render(<SheetPaper {...props({ signatures: two({}, { imageUrl: SIG, dateText: "05/05/2026" }) })} />);
    const [c1, c2, o1, o2] = boxes();
    expect(c1.querySelector("img[data-bn-signature]")).not.toBeNull();
    expect(c2.querySelector(".bn-sig-when")!.textContent).toBe("05/05/2026");
    expect(o1.querySelector("img")).toBeNull();
    expect(o2.querySelector(".bn-sig-when")).toBeNull();
  });

  it("no name is ever printed: a name on the block is ignored by the two-block foot, picture or not", () => {
    render(<SheetPaper {...props({ signatures: two({ imageUrl: SIG, name: "คุณวิชัย ยอดขาย", nameRow: true }) })} />);
    expect(foot().textContent).not.toContain("คุณวิชัย");
    expect(foot().querySelector(".bn-sig-name")).toBeNull();
    expect(signImages()[0].getAttribute("alt")).toBe("ลายเซ็น");
  });

  it("nothing given (or empty strings): the markup is byte for byte the plain two blocks' — no new class, attribute or element", () => {
    const plain = html({ signatures: two() });
    expect(html({ signatures: two({ imageUrl: undefined, dateText: undefined }) })).toBe(plain);
    expect(html({ signatures: two({ imageUrl: "", dateText: "" }) })).toBe(plain);
    for (const marker of ["bn-sig-signed", "bn-sig-over", "bn-sig-when", "data-bn-signature", "<img src=\"https://res"]) expect(plain, marker).not.toContain(marker);
    expect(html({ signatures: two({ imageUrl: SIG }) })).not.toBe(plain);
    expect(html({ signatures: two({ dateText: "16/12/2026" }) })).not.toBe(plain);
  });

  it("on the sheets only: the measuring copy has no signatures at all, so neither the picture nor the date can feed a measure", () => {
    const { container } = render(<SheetPaper {...props({ signatures: two({ imageUrl: SIG, dateText: "16/12/2026" }) })} />);
    const measurer = container.querySelector('[data-testid="invoice-measurer"]')!;
    expect(measurer.querySelector(".bn-sign")).toBeNull();
    expect(measurer.querySelector("img[data-bn-signature]")).toBeNull();
    expect(measurer.querySelector(".bn-sig-when")).toBeNull();
    expect(measurer.querySelector(".bn-sig-over")).toBeNull();
  });

  it("on the closing sheet only: a paper of several sheets has them on the last one", () => {
    measure.mockReturnValue({ bodyTop: 300, tableHead: 30, units: [450, 450], totals: 200, note: 80 });
    render(<SheetPaper {...props({ signatures: two({ imageUrl: SIG, dateText: "16/12/2026" }) })} />);
    const sheets = sheetsOfCopy("original");
    expect(sheets.length).toBeGreaterThan(1);
    expect(sheets.map((s) => s.querySelectorAll("img[data-bn-signature]").length)).toEqual([...Array(sheets.length - 1).fill(0), 1]);
    expect(sheets.map((s) => s.querySelectorAll(".bn-sig-when").length)).toEqual([...Array(sheets.length - 1).fill(0), 1]);
  });

  it("is part of what is measured as `signatures` ever was: a new picture or date measures again, the same ones in new objects do not", () => {
    const { rerender } = render(<SheetPaper {...props({ signatures: two({ imageUrl: SIG, dateText: "16/12/2026" }) })} />);
    const afterFirst = measure.mock.calls.length;
    rerender(<SheetPaper {...props({ signatures: two({ imageUrl: SIG, dateText: "16/12/2026" }) })} />);
    expect(measure.mock.calls.length).toBe(afterFirst);
    rerender(<SheetPaper {...props({ signatures: two({ imageUrl: SIG, dateText: "17/12/2026" }) })} />);
    expect(measure.mock.calls.length).toBeGreaterThan(afterFirst);
  });

  it("the picture's load or error does not measure again — it is not in the measuring copy and changes no row", () => {
    render(<SheetPaper {...props({ signatures: two({ imageUrl: SIG }) })} />);
    const before = measure.mock.calls.length;
    for (const img of signImages()) {
      fireEvent.load(img);
      fireEvent.error(img);
    }
    expect(measure.mock.calls.length).toBe(before);
  });
});

describe("SheetPaper — prepareForPrint waits for the picture on our two-block foot", () => {
  const SIG = "https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/signatures/seller1.png";
  const signed: SheetPaperProps["signatures"] = [
    { party: "ในนาม คุณสมใจ", role: "ผู้รับสินค้า" },
    { party: "ในนาม บริษัท โปรฟิน แล็บสเกล จำกัด", role: "ผู้อนุมัติ", imageUrl: SIG, dateText: "16/12/2026" },
  ];
  const signImages = () => [...document.querySelectorAll<HTMLImageElement>("img[data-bn-signature]")];
  const renderIt = () => {
    const ref = createRef<SheetPaperHandle>();
    render(<SheetPaper {...props({ signatures: signed })} ref={ref} />);
    return ref;
  };
  afterEach(() => {
    vi.useRealTimers();
    Reflect.deleteProperty(document, "fonts");
  });

  it("a picture already loaded: it measures at once and returns nothing, as before", () => {
    const ref = renderIt();
    for (const img of signImages()) setComplete(img, true);
    const before = measure.mock.calls.length;
    expect(ref.current!.prepareForPrint()).toBeUndefined();
    expect(measure.mock.calls.length).toBeGreaterThan(before);
  });

  it("a picture still loading: a promise that has NOT measured before its load, and has after it (an error counts as arrived too)", async () => {
    for (const arrive of [fireEvent.load, fireEvent.error]) {
      cleanup();
      const ref = renderIt();
      expect(signImages()).toHaveLength(2); // the original's and the copy's
      for (const img of signImages()) setComplete(img, true);
      setComplete(signImages()[0], false);
      const before = measure.mock.calls.length;
      const result = ref.current!.prepareForPrint();
      expect(typeof (result as Promise<void>).then).toBe("function");
      await flush();
      expect(measure.mock.calls.length).toBe(before);
      arrive(signImages()[0]);
      await result;
      expect(measure.mock.calls.length).toBeGreaterThan(before);
    }
  });

  it("never longer than 5 s: a picture that never arrives is given up on, and the paper is measured", async () => {
    const ref = renderIt();
    setComplete(signImages()[0], false);
    const before = measure.mock.calls.length;
    vi.useFakeTimers();
    const result = ref.current!.prepareForPrint() as Promise<void>;
    await vi.advanceTimersByTimeAsync(4999);
    expect(measure.mock.calls.length).toBe(before);
    await vi.advanceTimersByTimeAsync(1);
    await result;
    expect(measure.mock.calls.length).toBeGreaterThan(before);
  });
});

describe("BILLING_PAPER_CSS — the picture and the date over OUR two lines", () => {
  const lines = BILLING_PAPER_CSS.split("\n");
  const NEW = /\.bn-sig-(signed|over|when)\b/;
  const added = lines.filter((l) => NEW.test(l));
  const rule = (needle: string) => added.find((l) => l.includes(needle));

  it("each new rule is a line of its own that names one of the new classes — and there are rules for the marked box, the picture's holder, the picture and the date", () => {
    expect(added.length).toBeGreaterThanOrEqual(4);
    for (const cls of [".bn-sig-signed", ".bn-sig-over", ".bn-sig-over img", ".bn-sig-when"]) expect(added.some((l) => l.includes(cls)), cls).toBe(true);
  });

  it("every one is scoped to the paper", () => {
    for (const line of added) expect(line.trimStart(), line).toMatch(/^\.billing-paper /);
  });

  it("nothing else moves: the marked box is the only thing made `position: relative`, and the holder and the date are taken out of the flow", () => {
    expect(rule(".bn-sig-signed {")).toContain("position: relative");
    expect(rule(".bn-sig-over {")).toContain("position: absolute");
    expect(rule(".bn-sig-when {")).toContain("position: absolute");
    // No new rule gives anything a width, height, margin or padding in the flow of the foot (no `.bn-sig-box`'s own rule, no pair, no line is touched).
    expect(rule(".bn-sig-signed {")).not.toMatch(/width|height|margin|padding|display/);
  });

  it("the picture stands on the sign line: its holder's bottom edge is the box's top (`bottom: 100%`), lifted 1 px; at most 64 px tall (< the 75.3 px room), no wider than the box, in its own proportions", () => {
    const over = rule(".bn-sig-over {")!;
    expect(over).toContain("bottom: 100%");
    expect(over).toContain("left: 0");
    expect(over).toContain("right: 0");
    expect(over).toContain("padding-bottom: 1px");
    expect(over).toContain("justify-content: center");
    const img = rule(".bn-sig-over img")!;
    expect(img).toContain("max-height: 64px");
    expect(img).toContain("max-width: 100%");
    expect(img).toContain("width: auto");
    expect(img).toContain("height: auto");
    expect(img).toContain("object-fit: contain");
    expect(img).toContain("display: block");
    // 64 + 1 px fits inside the room the pair already has above its lines (75.3 px), clear of the "ในนาม …" line above.
    expect(64 + 1).toBeLessThan(75.3);
    expect(lines).toContain(".billing-paper .bn-sig-pair { display: flex; gap: 13.33px; margin-top: 75.3px; }");
  });

  it("the date sits on its วันที่ line, centred, on one line, in the paper's own font (no size, weight or colour of its own)", () => {
    const when = rule(".bn-sig-when {")!;
    expect(when).toContain("bottom: 100%");
    expect(when).toContain("left: 0");
    expect(when).toContain("right: 0");
    expect(when).toContain("text-align: center");
    expect(when).toContain("white-space: nowrap");
    for (const line of added) expect(line, line).not.toMatch(/font-size|font-weight|font-family|color:|print-color-adjust/);
  });

  it("no rule touches the box's `p` (the date is not a <p>): the only `.bn-sig-box p` rule outside the three-block foot is still the old 4.7 px one", () => {
    for (const line of added) expect(line, line).not.toMatch(/\.bn-sig-box p\b/);
    const outside = lines.filter((l) => /\.bn-sig-box p\b/.test(l) && !/\.bn-sign-3/.test(l));
    expect(outside).toEqual([".billing-paper .bn-sig-box p { margin-top: 4.7px; text-align: center; }"]);
  });

  it("none of them uses the three-block foot's class names, and none is in the print stylesheet or after `@media print`", () => {
    for (const line of added) expect(line, line).not.toMatch(/\.bn-sig-(3|solo|room|img|name|date|party)|\.bn-sign-3|\.bn-single/);
    expect(BILLING_PAPER_CSS).not.toContain("bn-sig-date");
    for (const cls of ["bn-sig-signed", "bn-sig-over", "bn-sig-when"]) expect(PAPER_PRINT_CSS).not.toContain(cls);
    expect(BILLING_PAPER_CSS.slice(BILLING_PAPER_CSS.indexOf("@media print"))).not.toMatch(/bn-sig-(signed|over|when)/);
  });
});

// ══ The picture inside the row: right of the spec, or under the name (the owner's choice per item, 2027-01) ══
describe("SheetPaper — an item's picture right of the spec or under its name", () => {
  /** The figures with one pictured, detailed line (the second of the invoice) laid out as asked. */
  const figuresWith = (over: Partial<PaperRow>, detail: string[] = ["S/N: A1"]) => {
    const figures = withPictures([undefined, PIC], { ...INVOICE, lines: INVOICE.lines.map((l, i) => (i === 1 ? { ...l, detailLines: detail } : l)) });
    Object.assign(figures.groups[0].rows[1], over);
    return figures;
  };
  const roots = (container: HTMLElement): [string, ParentNode][] => [
    ["original", document.querySelector('[data-testid="invoice-copy-original"]')!],
    ["copy", document.querySelector('[data-testid="invoice-copy-duplicate"]')!],
    ["measuring copy", container.querySelector('[data-testid="invoice-measurer"]')!],
  ];

  it("right: the picture comes first in the row's description cell — no picture row, and the row keeps its rule", () => {
    const { container } = render(<SheetPaper {...props({ figures: figuresWith({ imagePosition: "right", imageSize: "medium" }) })} />);
    for (const [name, root] of roots(container)) {
      expect(pictureTrs(root), name).toHaveLength(0);
      const row = itemTrs(root)[1];
      expect(row.className, name).toBe("bn-row");
      const cell = row.children[1] as HTMLElement;
      const img = cell.firstElementChild as HTMLImageElement;
      expect(img.tagName, name).toBe("IMG");
      expect(img.className, name).toBe("bn-pic-img bn-pic-right bn-pic-m");
      expect(img.getAttribute("alt"), name).toBe("");
      expect(img.getAttribute("src"), name).toBe(PIC);
      expect(img.hasAttribute("data-bn-picture"), name).toBe(true);
      expect(cell.textContent, name).toBe("ค่าติดตั้งS/N: A1");
      expect(cell.querySelectorAll("img"), name).toHaveLength(1);
    }
    // The measuring copy's units are the rows alone.
    expect(container.querySelectorAll('[data-testid="invoice-measurer"] tr[data-bn-unit]')).toHaveLength(2);
  });

  it("name: the name in a block of its own, the picture, then the detail lines", () => {
    const { container } = render(<SheetPaper {...props({ figures: figuresWith({ imagePosition: "name", imageSize: "small" }) })} />);
    for (const [name, root] of roots(container)) {
      expect(pictureTrs(root), name).toHaveLength(0);
      const kids = [...itemTrs(root)[1].children[1].children] as HTMLElement[];
      expect(kids.map((k) => k.tagName), name).toEqual(["SPAN", "IMG", "SPAN"]);
      expect(kids[0].hasAttribute("data-bn-name"), name).toBe(true);
      expect(kids[0].className, name).toBe("block");
      expect(kids[0].textContent, name).toBe("ค่าติดตั้ง");
      expect(kids[1].className, name).toBe("bn-pic-img bn-pic-name bn-pic-s");
      expect(kids[2].textContent, name).toBe("S/N: A1");
    }
  });

  it("name with no detail lines: the name, then the picture", () => {
    render(<SheetPaper {...props({ figures: figuresWith({ imagePosition: "name" }, []) })} />);
    const kids = [...itemTrs(document.querySelector('[data-testid="invoice-copy-original"]')!)[1].children[1].children];
    expect(kids.map((k) => k.tagName)).toEqual(["SPAN", "IMG"]);
    expect(kids[1].className).toBe("bn-pic-img bn-pic-name");
  });

  it.each([
    ["small", "bn-pic-img bn-pic-s"],
    ["medium", "bn-pic-img bn-pic-m"],
  ] as const)("under the spec, size %s: the picture row as ever, with the size class", (imageSize, cls) => {
    render(<SheetPaper {...props({ figures: figuresWith({ imageSize }) })} />);
    const original = document.querySelector('[data-testid="invoice-copy-original"]')!;
    expect(pictureTrs(original)[0].querySelector("img")!.className).toBe(cls);
  });

  it("the stylesheet: sizes, the float, the margins and the first piece's place — one line each, after the picture's own rule", () => {
    const lines = BILLING_PAPER_CSS.split("\n");
    const own = lines.findIndex((l) => l.startsWith(".billing-paper .bn-pic-img {"));
    for (const rule of [
      ".billing-paper .bn-pic-s { max-width: 20mm; max-height: 16mm; }",
      ".billing-paper .bn-pic-m { max-width: 30mm; max-height: 24mm; }",
      ".billing-paper .bn-pic-right { float: right; margin: 2px 0 4px 8px; }",
      ".billing-paper .bn-pic-name { margin: 4px 0; }",
      ".billing-paper .bn-items td.bn-pic-cell { position: relative; }",
      ".billing-paper .bn-pic-cell .bn-pic-right { position: absolute; top: 7.7px; right: 13.33px; float: none; margin: 0; }",
    ]) {
      expect(lines, rule).toContain(rule);
      expect(lines.indexOf(rule), rule).toBeGreaterThan(own);
    }
  });

  describe("on a row split over sheets", () => {
    const PITCH = 17.475;
    const PAD = 6.7;
    const detail = Array.from({ length: 59 }, (_, i) => `บรรทัด ${i + 1}`);
    const lines = ["ค่าติดตั้ง", ...detail];
    const split = (over: Partial<PaperRow>, tall: object, height: number) => {
      measure.mockReturnValue({
        bodyTop: 300, tableHead: 30, units: [40, height], totals: 50, note: 0,
        tall: { 1: { lines, pitch: PITCH, pad: PAD, ...tall } },
      });
      render(<SheetPaper {...props({ figures: figuresWith(over, detail) })} />);
    };
    const pieceCells = (copy: "original" | "duplicate") => sheetsOfCopy(copy).flatMap((s) => itemTrs(s).slice(-1).map((tr) => tr.children[1] as HTMLElement));
    const drawn = (cell: HTMLElement) => [...cell.children].map((c) => (c.tagName === "IMG" ? "IMG" : c.textContent));

    it("right: on the first piece only, first, placed by the cell's class", () => {
      split({ imagePosition: "right", imageSize: "medium" }, { firstLines: 6 }, 60 * PITCH + PAD);
      for (const copy of ["original", "duplicate"] as const) {
        const [first, ...rest] = pieceCells(copy);
        expect(rest.length, copy).toBeGreaterThan(0);
        expect(first.classList.contains("bn-pic-cell"), copy).toBe(true);
        expect(drawn(first)[0], copy).toBe("IMG");
        expect(first.querySelectorAll("img"), copy).toHaveLength(1);
        for (const cell of rest) {
          expect(cell.querySelector("img"), copy).toBeNull();
          expect(cell.classList.contains("bn-pic-cell"), copy).toBe(false);
        }
        expect([first, ...rest].flatMap((c) => drawn(c).filter((t) => t !== "IMG")), copy).toEqual(lines);
      }
    });

    it("name: after the name's lines on the first piece, none on a continued piece", () => {
      split({ imagePosition: "name", imageSize: "medium" }, { nameLines: 1, firstLines: 2 }, 60 * PITCH + PAD + 100);
      for (const copy of ["original", "duplicate"] as const) {
        const [first, ...rest] = pieceCells(copy);
        expect(drawn(first).slice(0, 3), copy).toEqual(["ค่าติดตั้ง", "IMG", "บรรทัด 1"]);
        for (const cell of rest) expect(cell.querySelector("img"), copy).toBeNull();
        expect([first, ...rest].flatMap((c) => drawn(c).filter((t) => t !== "IMG")), copy).toEqual(lines);
      }
    });

    it("too little room for the picture's lines on the sheet begun: the row starts the next one", () => {
      // 750.7 px: head 30 + a row of 600 leaves room for 6 lines; the picture asks for 8.
      measure.mockReturnValue({
        bodyTop: 300, tableHead: 30, units: [600, 60 * PITCH + PAD], totals: 50, note: 0,
        tall: { 1: { lines, pitch: PITCH, pad: PAD, firstLines: 8 } },
      });
      render(<SheetPaper {...props({ figures: figuresWith({ imagePosition: "right" }, detail) })} />);
      const sheets = sheetsOfCopy("original");
      expect(itemTrs(sheets[0])).toHaveLength(1);
      expect(itemTrs(sheets[1])[0].querySelector("img")).not.toBeNull();
    });
  });
});

