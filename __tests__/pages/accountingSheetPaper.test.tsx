/**
 * The shared A4 sheet paper (SheetPaper.tsx) — the machinery of the billing note's paper (fixed sheets,
 * measuring, pagination, ต้นฉบับ + สำเนา in one print root, the copy's corner), made reusable so the invoice
 * paper can stand on it in its own colour (blue) and words. Rendered here directly, as the invoice will use it:
 * `idPrefix="invoice"`, an accent colour, its own copy words, details rows and signatures.
 *
 * The billing note on top of it is guarded by its own tests (accountingBillingPaper / Pages / …), unchanged.
 */
import { createRef } from "react";
import { render, within, cleanup } from "@testing-library/react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import SheetPaper, { type SheetPaperHandle, type SheetPaperProps } from "@/app/accounting/SheetPaper";
import { measureBillingPaper } from "@/app/accounting/billing-notes/measureBillingPaper";
import { billingPaperFigures, type PaperInvoiceIn } from "@/app/lib/accounting/billingPaperTotals";
import { BILLING_PAPER_CSS } from "@/app/accounting/billing-notes/billingPaperStyle";
import { PAPER_PRINT_CSS } from "@/app/accounting/paperPrint";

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
