/**
 * What SheetPaper learned for the quotation's editor (the owner, 2026-12-19: "ในใบเสนอราคาให้มีคำว่า หมายเหตุขึ้นไว้ก่อนด้วย ให้คลิ๊กกดไปใส่ได้ …
 * และถ้าไม่ใส่ตอนเซฟก็ไม่ต้องมีในไฟล์ pdf") — one small optional thing, `noteHint`:
 *
 *  - with a `noteHint`, no `note` text and no `ruledNote`, the closing sheet draws the หมายเหตุ block all the same: the label in the accent colour
 *    and ONE muted line (the hint) under it. It is a block of its own (`print:hidden`, `data-testid="{prefix}-note-hint"` on a real sheet) that is
 *    ALSO on the measuring copy (`data-bn-note` — its room is measured, so the sheets are cut with it) and carries the note's click-to-jump;
 *  - a filled `note` (or a `ruledNote`) wins: the hint is not drawn;
 *  - with the prop absent — every paper but the quotation's editor — the markup is byte for byte what it was.
 *
 * `measureBillingPaper` is mocked (jsdom has no layout): what is pinned is what is drawn, and when the paper is measured again.
 */
import { render, cleanup } from "@testing-library/react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import SheetPaper, { type SheetPaperProps } from "@/app/accounting/SheetPaper";
import { measureBillingPaper } from "@/app/accounting/billing-notes/measureBillingPaper";
import { billingPaperFigures, type PaperInvoiceIn } from "@/app/lib/accounting/billingPaperTotals";

vi.mock("@/app/accounting/billing-notes/measureBillingPaper", () => ({ measureBillingPaper: vi.fn(() => null) }));
const measure = vi.mocked(measureBillingPaper);

const ACCENT = "#462279";
const ACCENT_RGB = "rgb(70, 34, 121)";
const HINT = "กดเพื่อใส่หมายเหตุ (ไม่ใส่ก็ได้ จะไม่ขึ้นในใบที่พิมพ์)";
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

/** The quotation's own shape: one paper (no copy), three signature blocks. */
const props = (over: Partial<SheetPaperProps> = {}): SheetPaperProps => ({
  idPrefix: "qt",
  accent: ACCENT,
  title: "ใบเสนอราคา",
  copyWords: null,
  single: true,
  details: [{ label: "เลขที่", value: "QT191226-1" }],
  seller: SELLER,
  buyer: { name: "บริษัท ลูกค้า จำกัด", address: "กรุงเทพมหานคร", taxId: "", branch: "" },
  figures: billingPaperFigures([INVOICE], 0),
  note: "",
  signatures: [
    { party: "ในนาม ลูกค้า", role: "ผู้สั่งซื้อสินค้า", nameRow: true },
    { party: "", role: "ผู้เสนอราคา", dateBox: false },
    { party: "ในนาม บริษัท", role: "ผู้อนุมัติ", dateBox: false },
  ],
  voided: false,
  ...over,
});

beforeEach(() => measure.mockReturnValue(null));
afterEach(() => {
  vi.restoreAllMocks();
  cleanup();
});

const original = () => document.querySelector('[data-testid="qt-copy-original"]') as HTMLElement;
const measurer = () => document.querySelector('[data-testid="qt-measurer"]') as HTMLElement;
const hintBlock = () => document.querySelector<HTMLElement>('[data-testid="qt-note-hint"]');
/** The paper's markup with its stylesheet text taken out (the stylesheet is not what is compared). */
const html = (p: SheetPaperProps) => {
  cleanup();
  return render(<SheetPaper {...p} />).container.innerHTML.replace(/<style>[\s\S]*?<\/style>/g, "");
};

describe("SheetPaper — `noteHint` with no note: the หมายเหตุ block is drawn with a hint under it", () => {
  it("the closing sheet has ONE `.bn-note` block: the label in the accent colour, then the hint as a muted line", () => {
    render(<SheetPaper {...props({ noteHint: HINT })} />);
    const blocks = original().querySelectorAll(".bn-note");
    expect(blocks).toHaveLength(1);
    const block = blocks[0] as HTMLElement;
    expect(block).toBe(hintBlock());
    expect([...block.children].map((c) => c.tagName)).toEqual(["P", "P"]);
    expect(block.children[0].textContent).toBe("หมายเหตุ");
    expect(block.children[0]).toHaveStyle({ color: ACCENT_RGB });
    expect(block.children[1].textContent).toBe(HINT);
    // A gray the papers' own text can be told from.
    expect((block.children[1] as HTMLElement).className).toContain("text-gray-400");
    expect((block.children[1] as HTMLElement).hasAttribute("style")).toBe(false);
  });

  it("it carries `print:hidden` (a plain Ctrl+P must not print it) next to `bn-note`", () => {
    render(<SheetPaper {...props({ noteHint: HINT })} />);
    const block = hintBlock()!;
    expect(block.classList.contains("bn-note")).toBe(true);
    expect(block.classList.contains("print:hidden")).toBe(true);
  });

  it("it carries the note's click-to-jump when the paper has one — and none when it has none", () => {
    render(<SheetPaper {...props({ noteHint: HINT, jump: { note: "note" } })} />);
    expect(hintBlock()).toHaveAttribute("data-jump", "note");
    cleanup();
    render(<SheetPaper {...props({ noteHint: HINT })} />);
    expect(hintBlock()!.hasAttribute("data-jump")).toBe(false);
    expect(document.querySelector("[data-jump]")).toBeNull();
  });

  it("the MEASURING copy has it too — `data-bn-note`, the label and the hint, no test id, no jump — because its room is measured", () => {
    render(<SheetPaper {...props({ noteHint: HINT, jump: { note: "note" } })} />);
    const marks = measurer().querySelectorAll("[data-bn-note]");
    expect(marks).toHaveLength(1);
    const mark = marks[0] as HTMLElement;
    expect(mark.className).toBe("bn-note print:hidden");
    expect([...mark.children].map((c) => c.textContent)).toEqual(["หมายเหตุ", HINT]);
    expect(mark.hasAttribute("data-testid")).toBe(false);
    expect(mark.hasAttribute("data-jump")).toBe(false);
    // A real sheet's block never carries the marker.
    expect(original().querySelector("[data-bn-note]")).toBeNull();
    // Exactly one block with the test id on the page: the real sheet's.
    expect(document.querySelectorAll('[data-testid="qt-note-hint"]')).toHaveLength(1);
  });

  it("the real measurer reads the hint block's room: it is the note's", async () => {
    const actual = await vi.importActual<typeof import("@/app/accounting/billing-notes/measureBillingPaper")>("@/app/accounting/billing-notes/measureBillingPaper");
    const box = (top: number, bottom: number) => ({ top, bottom, left: 0, right: 800, width: 800, height: bottom - top, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      if (this.hasAttribute("data-bn-sheet")) return box(0, 1000);
      if (this.hasAttribute("data-bn-body")) return box(90, 1000);
      if (this.hasAttribute("data-bn-table")) return box(100, 200);
      if (this.hasAttribute("data-bn-unit")) return box(120, 160);
      if (this.hasAttribute("data-bn-totals")) return box(200, 300);
      if (this.hasAttribute("data-bn-note")) return box(300, 360);
      return box(0, 0);
    });
    render(<SheetPaper {...props({ noteHint: HINT })} />);
    expect(actual.measureBillingPaper(measurer())!.note).toBe(60);
    // Without the hint (and no note) there is no block to read: no room.
    cleanup();
    render(<SheetPaper {...props()} />);
    expect(actual.measureBillingPaper(measurer())!.note).toBe(0);
  });

  it("on a paper of several sheets only the CLOSING sheet has it, once", () => {
    measure.mockReturnValue({ bodyTop: 300, tableHead: 30, units: [450, 450], totals: 200, note: 80 });
    render(<SheetPaper {...props({ noteHint: HINT })} />);
    const sheets = [...original().querySelectorAll<HTMLElement>('[data-testid="qt-sheet"]')];
    expect(sheets.length).toBeGreaterThan(1);
    expect(original().querySelectorAll('[data-testid="qt-note-hint"]')).toHaveLength(1);
    expect(sheets.at(-1)!.querySelector('[data-testid="qt-note-hint"]')).not.toBeNull();
    for (const earlier of sheets.slice(0, -1)) expect(earlier.querySelector(".bn-note")).toBeNull();
  });

  it("with a copy too (a paper that is not `single`): the copy's closing sheet has the block as well", () => {
    render(<SheetPaper {...props({ single: false, copyWords: { original: "ต้นฉบับ", duplicate: "สำเนา" }, noteHint: HINT })} />);
    const copy = document.querySelector('[data-testid="qt-copy-duplicate"]') as HTMLElement;
    expect(copy.querySelectorAll(".bn-note")).toHaveLength(1);
    expect(copy.querySelector(".bn-note")!.textContent).toContain(HINT);
  });
});

describe("SheetPaper — `noteHint` yields to a real note or a handwriting area", () => {
  it("a filled `note`: the plain block with the note, and no hint anywhere (not on the sheet, not on the measuring copy)", () => {
    const { container } = render(<SheetPaper {...props({ note: "ส่งภายใน 7 วัน", noteHint: HINT })} />);
    expect(hintBlock()).toBeNull();
    expect(container.textContent).not.toContain(HINT);
    const block = original().querySelector(".bn-note") as HTMLElement;
    expect(block.className).toBe("bn-note");
    expect([...block.children].map((c) => c.textContent)).toEqual(["หมายเหตุ", "ส่งภายใน 7 วัน"]);
    expect(measurer().querySelector("[data-bn-note]")!.className).toBe("bn-note");
  });

  it("with a note the markup is the same whether or not a hint was offered", () => {
    expect(html(props({ note: "ส่งภายใน 7 วัน", noteHint: HINT }))).toBe(html(props({ note: "ส่งภายใน 7 วัน" })));
  });

  it("a `ruledNote`: the handwriting area, not the hint", () => {
    const { container } = render(<SheetPaper {...props({ ruledNote: { label: "รายละเอียดงาน", lines: 3 }, noteHint: HINT })} />);
    expect(hintBlock()).toBeNull();
    expect(container.textContent).not.toContain(HINT);
    expect(original().querySelectorAll(".bn-note-ruled")).toHaveLength(1);
    expect(original().querySelectorAll(".bn-rule-line")).toHaveLength(3);
  });
});

describe("SheetPaper — without `noteHint` the markup is exactly what it was", () => {
  it("no hint and no note: no หมายเหตุ block at all, on the sheets and on the measuring copy", () => {
    const { container } = render(<SheetPaper {...props()} />);
    expect(container.querySelector(".bn-note")).toBeNull();
    expect(container.querySelector("[data-bn-note]")).toBeNull();
    expect(container.textContent).not.toContain("หมายเหตุ");
  });

  it("the prop left out, undefined or an empty string give the SAME markup", () => {
    const plain = html(props());
    expect(html(props({ noteHint: undefined }))).toBe(plain);
    expect(html(props({ noteHint: "" }))).toBe(plain);
    expect(plain).not.toContain("print:hidden");
    expect(plain).not.toContain("note-hint");
    expect(plain).not.toContain("text-gray-400");
  });

  it("…with a note too: the plain note block is byte for byte what it was, hint prop or not", () => {
    const plain = html(props({ note: "ขอบคุณครับ" }));
    expect(html(props({ note: "ขอบคุณครับ", noteHint: undefined }))).toBe(plain);
    expect(plain).not.toContain("print:hidden");
  });
});

describe("SheetPaper — `noteHint` is part of what is measured", () => {
  it("switching it off (the note staying empty) measures again — and on again, and another text does not need to", () => {
    const { rerender } = render(<SheetPaper {...props({ noteHint: HINT })} />);
    const withHint = measure.mock.calls.length;
    rerender(<SheetPaper {...props()} />);
    const afterOff = measure.mock.calls.length;
    expect(afterOff).toBeGreaterThan(withHint);
    // The same props again: nothing is measured.
    rerender(<SheetPaper {...props()} />);
    expect(measure.mock.calls.length).toBe(afterOff);
    rerender(<SheetPaper {...props({ noteHint: HINT })} />);
    const afterOn = measure.mock.calls.length;
    expect(afterOn).toBeGreaterThan(afterOff);
    // Another text is another block (it may wrap differently): measured again.
    rerender(<SheetPaper {...props({ noteHint: `${HINT} — ต่อ` })} />);
    expect(measure.mock.calls.length).toBeGreaterThan(afterOn);
  });
});
