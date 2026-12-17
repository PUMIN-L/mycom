/**
 * What SheetPaper learned for the purchase order (step D.1): `buyerLabel`, the word over the second party's block. Every paper so far says
 * ลูกค้า there; the purchase order's second party is its SUPPLIER, so it says ผู้จำหน่าย. Left out, the label is ลูกค้า in the accent colour and
 * the markup is byte for byte what it was.
 */
import { render, cleanup } from "@testing-library/react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import SheetPaper, { type SheetPaperProps } from "@/app/accounting/SheetPaper";
import { measureBillingPaper } from "@/app/accounting/billing-notes/measureBillingPaper";
import { billingPaperFigures, type PaperInvoiceIn } from "@/app/lib/accounting/billingPaperTotals";

// jsdom has no layout: without a measure the paper is one sheet per copy.
vi.mock("@/app/accounting/billing-notes/measureBillingPaper", () => ({ measureBillingPaper: vi.fn(() => null) }));
const measure = vi.mocked(measureBillingPaper);

const ACCENT = "#0b4792";
const ACCENT_RGB = "rgb(11, 71, 146)";
const SELLER = { name: "บริษัท โปรฟิน แล็บสเกล จำกัด", address: "93 ซอยงามวงศ์วาน 27 อำเภอเมืองนนทบุรี จังหวัดนนทบุรี 11000", taxId: "0125569024424", branchCode: "00000", phone: "0620129895", email: "" };
const INVOICE: PaperInvoiceIn = {
  id: "i1",
  docNo: "INV202612090001",
  issueDate: "2026-12-09",
  priceMode: "exclusive",
  vatRate: 7,
  discountSatang: 0,
  depositSatang: 0,
  vatBaseSatang: 1_000_000,
  vatSatang: 70_000,
  totalSatang: 1_070_000,
  creditedSatang: 0,
  billedSatang: 1_070_000,
  serviceBaseSatang: 0,
  lines: [{ lineType: "goods", name: "เครื่องวัดความหนา", qty: 1, unit: "เครื่อง", unitPriceSatang: 1_000_000, discountSatang: 0 }],
};

const props = (over: Partial<SheetPaperProps> = {}): SheetPaperProps => ({
  idPrefix: "po",
  accent: ACCENT,
  title: "ใบสั่งซื้อ",
  copyWords: { original: "ต้นฉบับ", duplicate: "สำเนา" },
  details: [{ label: "เลขที่", value: "PO071226-22" }],
  seller: SELLER,
  buyer: { name: "บริษัท ซัพพลาย จำกัด", address: "157,159 ซอยเอกชัย 85", taxId: "0105551132071", branch: "" },
  figures: billingPaperFigures([INVOICE], 0),
  note: "",
  signatures: [
    { party: "ในนาม บริษัท ซัพพลาย จำกัด", role: "ผู้ขาย" },
    { party: "ในนาม บริษัท โปรฟิน แล็บสเกล จำกัด", role: "ผู้อนุมัติ" },
  ],
  voided: false,
  ...over,
});

beforeEach(() => measure.mockReturnValue(null));
afterEach(cleanup);

/** The first line of every customer / supplier block on the page: both copies and the measuring copy. */
const labels = (container: HTMLElement) => [...container.querySelectorAll(".bn-customer > p:first-child")] as HTMLElement[];
const html = (p: SheetPaperProps) => {
  cleanup();
  return render(<SheetPaper {...p} />).container.innerHTML;
};

describe("SheetPaper — `buyerLabel`", () => {
  it("left out, every block says ลูกค้า, in the accent colour (as it always did)", () => {
    const { container } = render(<SheetPaper {...props()} />);
    const found = labels(container);
    // The original, the copy and the measuring copy.
    expect(found.length).toBeGreaterThanOrEqual(2);
    for (const label of found) {
      expect(label.textContent).toBe("ลูกค้า");
      expect(label.style.color).toBe(ACCENT_RGB);
    }
  });

  it('`buyerLabel="ผู้จำหน่าย"` says that on every block — still in the accent colour — and ลูกค้า is nowhere on the paper', () => {
    const { container } = render(<SheetPaper {...props({ buyerLabel: "ผู้จำหน่าย" })} />);
    const found = labels(container);
    expect(found.length).toBeGreaterThanOrEqual(2);
    for (const label of found) {
      expect(label.textContent).toBe("ผู้จำหน่าย");
      expect(label.style.color).toBe(ACCENT_RGB);
    }
    expect(container.textContent).not.toContain("ลูกค้า");
  });

  it("only the word changes: the paper with the label is the default paper's markup with ลูกค้า swapped for ผู้จำหน่าย", () => {
    const before = html(props());
    const after = html(props({ buyerLabel: "ผู้จำหน่าย" }));
    expect(after).not.toBe(before);
    expect(after).toBe(before.replaceAll("ลูกค้า", "ผู้จำหน่าย"));
  });

  it("saying ลูกค้า out loud is the same paper as leaving it out", () => {
    expect(html(props({ buyerLabel: "ลูกค้า" }))).toBe(html(props()));
  });

  it("works on a single paper with the logo above, as the purchase order uses it", () => {
    const { container } = render(<SheetPaper {...props({ copyWords: null, single: true, logoAbove: "/images/logo.png", buyerLabel: "ผู้จำหน่าย" })} />);
    expect(container.querySelector('[data-testid="po-sheet"] .bn-customer > p:first-child')?.textContent).toBe("ผู้จำหน่าย");
  });
});
