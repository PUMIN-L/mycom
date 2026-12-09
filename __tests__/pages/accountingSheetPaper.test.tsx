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
