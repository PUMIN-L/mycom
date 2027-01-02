/**
 * What SheetPaper learned for the job sheet (ใบบันทึกงานบริการ, step C.1). The job sheet is a paper the technician fills in BY HAND, so the
 * shared paper machinery was taught four small optional things — each of which, when not given, leaves every other paper's markup byte for byte
 * what it was (the golden capture of the step compared the invoice, billing note, receipt, credit note, debit note and the quotation's shape):
 *
 *  1. `totals={false}` — no totals box on any real sheet (the measuring copy keeps an EMPTY `[data-bn-totals]`, so the paper still measures);
 *  2. `ruledNote={{ label, lines }}` — the note block becomes the label and N ruled lines to write on (real bordered elements, not a gradient);
 *  3. `SheetPaperRow.blank` — a blank value is drawn as a line to write on (the technician's name, when the office leaves it empty);
 *  4. a ONE-block signature foot — the sole signer's block (the job sheet's: the customer who received the service, who signs by hand), flush
 *     right in the place our block has on the two-block foot ("ในนาม …" over the role line + วันที่).
 *
 * …plus the stylesheet's rules for them and for the job sheet's machine table (`.bn-docs.bn-job`) — in their OWN constant,
 * `SHEET_HANDWRITING_CSS`, rendered in a second `<style>` only by a paper that uses one of the handwriting options, so `BILLING_PAPER_CSS` and
 * every other paper's markup stay exactly what they were. The sheet machinery itself is guarded in accountingSheetPaper.test.tsx.
 */
import crypto from "node:crypto";
import { render, within, cleanup } from "@testing-library/react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import SheetPaper, { type SheetPaperProps, type SheetPaperTable } from "@/app/accounting/SheetPaper";
import { measureBillingPaper } from "@/app/accounting/billing-notes/measureBillingPaper";
import { BILLING_LINE, BILLING_PAPER_CSS, SHEET_HANDWRITING_CSS } from "@/app/accounting/billing-notes/billingPaperStyle";
import { PAPER_PRINT_CSS } from "@/app/accounting/paperPrint";
import { billingPaperFigures, type PaperInvoiceIn } from "@/app/lib/accounting/billingPaperTotals";
import { RULED_FILL_SAFETY_PX, RULED_LINE_PX, billingBodyLimits } from "@/app/lib/accounting/billingPages";
import { cloudinaryResized } from "@/app/lib/cloudinaryUrl";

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
const SIG = "https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/signatures/seller1.png";
const LABEL = "รายละเอียดงานที่ทำ / หมายเหตุ";
const NOTE_TEXT = "ชำระภายใน 30 วัน";

const props = (over: Partial<SheetPaperProps> = {}): SheetPaperProps => ({
  idPrefix: "job",
  accent: ACCENT,
  title: "ใบบันทึกงานบริการ",
  copyWords: null,
  details: [
    { label: "เลขที่", value: "JOB161226-01" },
    { label: "วันที่", value: "16/12/2026" },
  ],
  seller: SELLER,
  buyer: { name: "คุณสมใจ", address: "157,159 ซอยเอกชัย 85 แขวงท่าข้าม เขตบางขุนเทียน กรุงเทพมหานคร 10150", taxId: "0105551132071", branch: "" },
  figures: billingPaperFigures([INVOICE], 3),
  note: NOTE_TEXT,
  signatures: [
    { party: "ในนาม คุณสมใจ", role: "ผู้รับสินค้า" },
    { party: "ในนาม บริษัท โปรฟิน แล็บสเกล จำกัด", role: "ผู้ส่งสินค้า" },
  ],
  voided: false,
  ...over,
});

beforeEach(() => measure.mockReturnValue(null));
afterEach(() => {
  vi.restoreAllMocks();
  cleanup();
});

const root = (copy: "original" | "duplicate") => document.querySelector(`[data-testid="job-copy-${copy}"]`) as HTMLElement;
const original = () => within(root("original"));
const duplicate = () => within(root("duplicate"));
const measurer = () => document.querySelector('[data-testid="job-measurer"]') as HTMLElement;
/** The paper's markup with its stylesheet text taken out (the stylesheet grows; the markup must not). */
const html = (p: SheetPaperProps) => {
  cleanup();
  return render(<SheetPaper {...p} />).container.innerHTML.replace(/<style>[\s\S]*?<\/style>/g, "");
};
/** The paper's whole markup, its `<style>` text KEPT. */
const rawHtml = (p: SheetPaperProps) => {
  cleanup();
  return render(<SheetPaper {...p} />).container.innerHTML;
};
/** The text of every `<style>` the paper brings, in order. */
const stylesOf = (p: SheetPaperProps) => {
  cleanup();
  return [...render(<SheetPaper {...p} />).container.querySelectorAll("style")].map((s) => s.textContent);
};

// ── 1. totals ───────────────────────────────────────────────────────────────

describe("SheetPaper — `totals`", () => {
  it("by default (and with `totals` true) every real sheet has the totals box", () => {
    for (const over of [{}, { totals: true }]) {
      cleanup();
      const { container } = render(<SheetPaper {...props(over)} />);
      expect(container.querySelectorAll('[data-testid="job-paper-totals"]')).toHaveLength(2);
      expect(original().getByTestId("job-paper-totals")).toBeInTheDocument();
      expect(duplicate().getByTestId("job-paper-totals")).toBeInTheDocument();
      expect(original().getByTestId("job-baht-text")).toBeInTheDocument();
    }
  });

  it("`totals={false}`: no totals box on any sheet of the original or the copy — no row, no amount in words, no rule", () => {
    const { container } = render(<SheetPaper {...props({ totals: false })} />);
    expect(container.querySelectorAll('[data-testid="job-paper-totals"]')).toHaveLength(0);
    for (const id of ["job-baht-text", "job-totals-rule", "job-totals-rule-light"]) expect(container.querySelector(`[data-testid="${id}"]`), id).toBeNull();
    // Not even on the measuring copy: only the empty marker is there.
    expect(container.querySelector(".bn-totals")).toBeNull();
    expect(container.querySelector("[data-row]")).toBeNull();
    expect(container.querySelector("[data-amount]")).toBeNull();
    // The rest of the paper is still there.
    expect(original().getByTestId("job-paper-items")).toBeInTheDocument();
    expect(original().getByTestId("job-signatures")).toBeInTheDocument();
  });

  it("`totals={false}` on every sheet when the paper has several, and with the documents' table", () => {
    measure.mockReturnValue({ bodyTop: 300, tableHead: 30, units: [450, 450], totals: 0, note: 80 });
    const { container } = render(<SheetPaper {...props({ totals: false })} />);
    expect(container.querySelectorAll('[data-testid="job-sheet"]').length).toBeGreaterThan(2);
    expect(container.querySelectorAll('[data-testid="job-paper-totals"]')).toHaveLength(0);
    cleanup();
    measure.mockReturnValue(null);
    const table: SheetPaperTable = { className: "bn-docs bn-job", columns: [{ label: "#", width: 100, headAlign: "center", cellAlign: "center" }], rows: [{ key: "r1", cells: ["1"], ruleAfter: true }] };
    const withTable = render(<SheetPaper {...props({ totals: false, table })} />).container;
    expect(withTable.querySelector('[data-testid="job-paper-docs"]')).not.toBeNull();
    expect(withTable.querySelector('[data-testid="job-paper-totals"]')).toBeNull();
  });

  it("the measuring copy keeps an EMPTY `[data-bn-totals]` — a bare div, no children, no text — so the paper still measures", () => {
    render(<SheetPaper {...props({ totals: false })} />);
    const marks = measurer().querySelectorAll("[data-bn-totals]");
    expect(marks).toHaveLength(1);
    const mark = marks[0];
    expect(mark.tagName).toBe("DIV");
    expect(mark.childElementCount).toBe(0);
    expect(mark.textContent).toBe("");
    expect(mark.getAttributeNames()).toEqual(["data-bn-totals"]);
    // …and it is on the measuring copy only, never on a real sheet.
    expect(root("original").querySelector("[data-bn-totals]")).toBeNull();
    expect(root("duplicate").querySelector("[data-bn-totals]")).toBeNull();
  });

  it("by default the measuring copy's `[data-bn-totals]` holds the totals box, as it always did", () => {
    render(<SheetPaper {...props()} />);
    const mark = measurer().querySelector("[data-bn-totals]")!;
    expect(mark.querySelector(".bn-totals")).not.toBeNull();
    expect(mark.childElementCount).toBeGreaterThan(0);
  });

  it("the real measurer still gives a measure with `totals={false}` (it returns null WITHOUT a [data-bn-totals]) — and the totals take no room", async () => {
    const actual = await vi.importActual<typeof import("@/app/accounting/billing-notes/measureBillingPaper")>("@/app/accounting/billing-notes/measureBillingPaper");
    // jsdom has no layout, so the boxes are stood in for: the table runs 100 → 200, a totals marker that holds something ends 100 lower (an EMPTY
    // one right where the table ends), and the note ends at 400.
    const box = (top: number, bottom: number) => ({ top, bottom, left: 0, right: 800, width: 800, height: bottom - top, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      if (this.hasAttribute("data-bn-sheet")) return box(0, 1000);
      if (this.hasAttribute("data-bn-body")) return box(90, 1000);
      if (this.hasAttribute("data-bn-table")) return box(100, 200);
      if (this.hasAttribute("data-bn-unit")) return box(120, 160);
      if (this.hasAttribute("data-bn-totals")) return box(200, this.childElementCount > 0 ? 300 : 200);
      if (this.hasAttribute("data-bn-note")) return box(300, 400);
      return box(0, 0);
    });
    render(<SheetPaper {...props({ totals: false })} />);
    const got = actual.measureBillingPaper(measurer());
    expect(got).not.toBeNull();
    // The empty marker sits where the table ends: the totals are worth nothing.
    expect(got!.totals).toBe(0);
    // Without the marker the measurer would have nothing to read: that is why the empty div stays.
    measurer().querySelector("[data-bn-totals]")!.remove();
    expect(actual.measureBillingPaper(measurer())).toBeNull();
    // The default paper's totals do take room.
    cleanup();
    render(<SheetPaper {...props()} />);
    expect(actual.measureBillingPaper(measurer())!.totals).toBe(100);
  });

  it("is part of what is measured: switching it measures again", () => {
    const { rerender } = render(<SheetPaper {...props()} />);
    const before = measure.mock.calls.length;
    rerender(<SheetPaper {...props({ totals: false })} />);
    const afterOff = measure.mock.calls.length;
    expect(afterOff).toBeGreaterThan(before);
    rerender(<SheetPaper {...props({ totals: false })} />);
    expect(measure.mock.calls.length).toBe(afterOff);
    rerender(<SheetPaper {...props()} />);
    expect(measure.mock.calls.length).toBeGreaterThan(afterOff);
  });
});

// ── 2. ruledNote ────────────────────────────────────────────────────────────

describe("SheetPaper — `ruledNote`: the handwriting area", () => {
  const ruled = (lines = 5): Partial<SheetPaperProps> => ({ ruledNote: { label: LABEL, lines } });
  const linesIn = (scope: ParentNode) => scope.querySelectorAll(".bn-rule-line");

  it("the closing sheet's note block is the label and exactly N ruled lines — on the original and on the copy", () => {
    render(<SheetPaper {...props(ruled(5))} />);
    for (const [name, copy] of [["original", root("original")], ["duplicate", root("duplicate")]] as const) {
      const blocks = copy.querySelectorAll(".bn-note");
      expect(blocks, name).toHaveLength(1);
      const block = blocks[0] as HTMLElement;
      expect(block.className, name).toBe("bn-note bn-note-ruled");
      expect(linesIn(block), name).toHaveLength(5);
      expect(linesIn(copy), name).toHaveLength(5);
      // The block is [label p, the lines' wrapper]; each line is a bare div.
      expect([...block.children].map((c) => c.tagName + "." + c.className)).toEqual(["P.", "DIV.bn-rule-lines"]);
      expect(block.firstElementChild!.textContent).toBe(LABEL);
      for (const line of linesIn(block)) {
        expect(line.tagName).toBe("DIV");
        expect(line.className).toBe("bn-rule-line");
        expect(line.parentElement!.className).toBe("bn-rule-lines");
        expect(line.childElementCount).toBe(0);
        expect(line.textContent).toBe("");
        // A real element with a border (the stylesheet), never a painted background: no inline style at all.
        expect(line.hasAttribute("style")).toBe(false);
      }
    }
  });

  it("the label is in the accent colour", () => {
    render(<SheetPaper {...props(ruled(5))} />);
    expect(original().getByText(LABEL)).toHaveStyle({ color: ACCENT_RGB });
    expect(duplicate().getByText(LABEL)).toHaveStyle({ color: ACCENT_RGB });
    cleanup();
    render(<SheetPaper {...props({ ...ruled(5), accent: "#754595" })} />);
    expect(original().getByText(LABEL)).toHaveStyle({ color: "rgb(117, 69, 149)" });
  });

  it("the measuring copy carries `data-bn-note` on it (the paginator keeps its room on the closing sheet) and the same lines", () => {
    render(<SheetPaper {...props(ruled(5))} />);
    const marks = measurer().querySelectorAll("[data-bn-note]");
    expect(marks).toHaveLength(1);
    expect(marks[0].className).toBe("bn-note bn-note-ruled");
    expect(linesIn(marks[0])).toHaveLength(5);
    // A real sheet's block never carries the marker.
    expect(root("original").querySelector("[data-bn-note]")).toBeNull();
    expect(root("duplicate").querySelector("[data-bn-note]")).toBeNull();
  });

  it("the `note` text is not drawn, and neither is the plain หมายเหตุ block", () => {
    const { container } = render(<SheetPaper {...props(ruled(5))} />);
    expect(container.textContent).not.toContain(NOTE_TEXT);
    expect(container.querySelector(".whitespace-pre-line.bn-note, .bn-note p.whitespace-pre-line")).toBeNull();
    expect(original().queryByText("หมายเหตุ")).toBeNull();
  });

  it("with the label and lines given but NO note text, the block is drawn all the same (closing and (ruledNote or note))", () => {
    const { container } = render(<SheetPaper {...props({ ...ruled(3), note: "" })} />);
    expect(container.querySelectorAll(".bn-note-ruled")).toHaveLength(3); // original, copy, measuring copy
    expect(linesIn(root("original"))).toHaveLength(3);
  });

  it("on a paper of several sheets only the CLOSING sheet has it, once", () => {
    measure.mockReturnValue({ bodyTop: 300, tableHead: 30, units: [450, 450], totals: 200, note: 80 });
    render(<SheetPaper {...props(ruled(4))} />);
    const sheets = [...root("original").querySelectorAll<HTMLElement>('[data-testid="job-sheet"]')];
    expect(sheets.length).toBeGreaterThan(1);
    expect(root("original").querySelectorAll(".bn-note-ruled")).toHaveLength(1);
    expect(sheets.at(-1)!.querySelectorAll(".bn-note-ruled")).toHaveLength(1);
    expect(linesIn(sheets.at(-1)!)).toHaveLength(4);
    for (const earlier of sheets.slice(0, -1)) expect(earlier.querySelector(".bn-note-ruled")).toBeNull();
  });

  it("`lines` is an integer from 1 to 30: 0 gives 1, 99 gives 30, 4.6 gives a whole number, a negative or a NaN gives 1", () => {
    const count = (lines: number) => {
      cleanup();
      render(<SheetPaper {...props(ruled(lines))} />);
      return linesIn(root("original")).length;
    };
    expect(count(0)).toBe(1);
    expect(count(-3)).toBe(1);
    expect(count(Number.NaN)).toBe(1);
    expect(count(99)).toBe(30);
    expect(count(Number.POSITIVE_INFINITY)).toBe(30);
    expect(count(1)).toBe(1);
    expect(count(30)).toBe(30);
    expect(count(31)).toBe(30);
    expect(Number.isInteger(count(4.6))).toBe(true);
    expect(count(4.6)).toBe(5);
    expect(count(4.4)).toBe(4);
  });

  it("without `ruledNote` the note block is exactly what it was: หมายเหตุ over the text — and no block at all with no text", () => {
    render(<SheetPaper {...props()} />);
    const block = original().getByText(NOTE_TEXT).closest(".bn-note") as HTMLElement;
    expect(block.className).toBe("bn-note");
    expect([...block.children].map((c) => c.textContent)).toEqual(["หมายเหตุ", NOTE_TEXT]);
    expect(block.querySelector(".bn-rule-line")).toBeNull();
    cleanup();
    const { container } = render(<SheetPaper {...props({ note: "" })} />);
    expect(container.querySelector(".bn-note")).toBeNull();
  });

  it("is part of what is measured: another label or another number of lines measures again", () => {
    const { rerender } = render(<SheetPaper {...props(ruled(5))} />);
    const a = measure.mock.calls.length;
    rerender(<SheetPaper {...props(ruled(6))} />);
    const b = measure.mock.calls.length;
    expect(b).toBeGreaterThan(a);
    rerender(<SheetPaper {...props({ ruledNote: { label: "อื่น", lines: 6 } })} />);
    expect(measure.mock.calls.length).toBeGreaterThan(b);
  });

  it("keeps the click-to-jump of the note when the paper has one (a paper with no `jump` carries none)", () => {
    render(<SheetPaper {...props({ ...ruled(2), jump: { note: "note" } })} />);
    expect(root("original").querySelector(".bn-note-ruled")).toHaveAttribute("data-jump", "note");
    expect(measurer().querySelector(".bn-note-ruled")!.hasAttribute("data-jump")).toBe(false);
    cleanup();
    render(<SheetPaper {...props(ruled(2))} />);
    expect(document.querySelector("[data-jump]")).toBeNull();
  });
});

// ── 3. SheetPaperRow.blank ──────────────────────────────────────────────────

describe("SheetPaper — `SheetPaperRow.blank`: a blank value is a line to write on", () => {
  const TECH = "ช่างผู้ปฏิบัติงาน";
  const ddOf = (scope: ParentNode, label = TECH) => [...scope.querySelectorAll("dt")].find((dt) => dt.textContent === label)!.nextElementSibling as HTMLElement;
  const withDetails = (value: string, blank?: boolean, where: "details" | "detailsAfter" = "details"): Partial<SheetPaperProps> => {
    const row = blank === undefined ? { label: TECH, value } : { label: TECH, value, blank };
    return where === "details" ? { details: [{ label: "เลขที่", value: "JOB1" }, row] } : { detailsAfter: [row] };
  };

  for (const where of ["details", "detailsAfter"] as const) {
    describe(`in \`${where}\``, () => {
      it("`blank: true` and an empty value: the dd holds ONE `.bn-blank` span (hidden from reading) and no text", () => {
        render(<SheetPaper {...props(withDetails("", true, where))} />);
        for (const scope of [root("original"), root("duplicate"), measurer()]) {
          const dd = ddOf(scope);
          expect(dd.tagName).toBe("DD");
          expect(dd.children).toHaveLength(1);
          const span = dd.firstElementChild!;
          expect(span.tagName).toBe("SPAN");
          expect(span.className).toBe("bn-blank");
          expect(span.getAttribute("aria-hidden")).toBe("true");
          expect(span.childNodes).toHaveLength(0);
          expect(dd.textContent).toBe("");
        }
      });

      it("`blank: true` and a value of only spaces counts as empty", () => {
        render(<SheetPaper {...props(withDetails("   ", true, where))} />);
        expect(ddOf(root("original")).querySelector(".bn-blank")).not.toBeNull();
        expect(ddOf(root("original")).textContent).toBe("");
      });

      it("`blank: true` and a name: the name is printed, no `.bn-blank`", () => {
        render(<SheetPaper {...props(withDetails("สมชาย", true, where))} />);
        for (const scope of [root("original"), root("duplicate")]) {
          const dd = ddOf(scope);
          expect(dd.textContent).toBe("สมชาย");
          expect(dd.querySelector(".bn-blank")).toBeNull();
          expect(dd.children).toHaveLength(0);
        }
        expect(document.querySelector(".bn-blank")).toBeNull();
      });

      it("no `blank` (or `blank: false`) and an empty value: an empty dd, as it always was", () => {
        for (const blank of [undefined, false]) {
          cleanup();
          render(<SheetPaper {...props(withDetails("", blank, where))} />);
          const dd = ddOf(root("original"));
          expect(dd.innerHTML).toBe("");
          expect(document.querySelector(".bn-blank")).toBeNull();
        }
      });
    });
  }

  it("the other rows of the box are untouched by one row's `blank`", () => {
    render(<SheetPaper {...props(withDetails("", true))} />);
    const dl = ddOf(root("original"), "เลขที่").closest("dl")!;
    expect([...dl.querySelectorAll("dt")].map((dt) => [dt.textContent, dt.nextElementSibling!.textContent])).toEqual([
      ["เลขที่", "JOB1"],
      [TECH, ""],
    ]);
    expect(dl.querySelectorAll(".bn-blank")).toHaveLength(1);
  });

  it("is part of what is measured (it is a row of `details` / `detailsAfter`): another `blank` measures again", () => {
    const { rerender } = render(<SheetPaper {...props(withDetails("", true))} />);
    const before = measure.mock.calls.length;
    rerender(<SheetPaper {...props(withDetails("", false))} />);
    expect(measure.mock.calls.length).toBeGreaterThan(before);
  });
});

// ── 4. a ONE-block signature foot ───────────────────────────────────────────

describe("SheetPaper — a ONE-block signature foot", () => {
  // The job sheet's one block is the CUSTOMER's (ผู้รับบริการ, who signs by hand) — drawn in the place our block has on the two-block foot.
  const ONE = { party: "ในนาม คุณสมใจ", role: "ผู้รับบริการ" };
  const foot = (copy: "original" | "duplicate" = "original") => root(copy).querySelector('[data-testid="job-signatures"]') as HTMLElement;
  const oneBlock = (extra: Partial<SheetPaperProps["signatures"][0]> = {}): Partial<SheetPaperProps> => ({ signatures: [{ ...ONE, ...extra }] });

  it("is ONE `.bn-sign` row (not the three-block one) holding ONE block, on the original and on the copy — and none on the measuring copy", () => {
    render(<SheetPaper {...props(oneBlock())} />);
    for (const copy of ["original", "duplicate"] as const) {
      const row = foot(copy);
      expect(row.className, copy).toBe("bn-sign");
      expect(row.children, copy).toHaveLength(1);
    }
    expect(document.querySelectorAll('[data-testid="job-signatures"]')).toHaveLength(2);
    expect(measurer().querySelector(".bn-sign")).toBeNull();
  });

  it("sits flush right, where our block sits on the two-block foot (`.bn-sig-right`): 'ในนาม …' over a sign line carrying the role and a วันที่ line", () => {
    render(<SheetPaper {...props(oneBlock())} />);
    const block = foot().firstElementChild as HTMLElement;
    expect(block.className).toBe("bn-sig-right ml-auto");
    expect(block.firstElementChild!.tagName).toBe("P");
    expect(block.firstElementChild!.textContent).toBe(ONE.party);
    expect(block.querySelectorAll(".bn-sig-pair")).toHaveLength(1);
    const boxes = [...block.querySelectorAll(".bn-sig-box")];
    expect(boxes).toHaveLength(2);
    expect(boxes.map((b) => b.querySelector("p")!.textContent)).toEqual([ONE.role, "วันที่"]);
    expect(boxes.map((b) => b.className)).toEqual(["bn-sig-box", "bn-sig-box"]);
    // One sign pair in all: no second block, no left-hand side.
    expect(foot().querySelectorAll(".bn-sig-pair")).toHaveLength(1);
    expect(within(foot()).getAllByText("วันที่")).toHaveLength(1);
    expect(foot().querySelector(".bn-sig-3")).toBeNull();
    expect(foot().querySelector("img")).toBeNull();
    expect(foot().querySelector(".bn-sig-when")).toBeNull();
  });

  it("is the very markup the two-block foot draws in OUR place (its second block) — byte for byte, plain and with a picture and a date", () => {
    for (const extra of [{}, { imageUrl: SIG, dateText: "16/12/2026" }]) {
      const one = html(props(oneBlock(extra)));
      const two = html(props({ signatures: [{ party: "ในนาม บริษัท โปรฟิน แล็บสเกล จำกัด", role: "ผู้ส่งสินค้า" }, { ...ONE, ...extra }] }));
      const blockOf = (markup: string, nth: number) => {
        const host = document.createElement("div");
        host.innerHTML = markup;
        return (host.querySelector('[data-testid="job-copy-original"] [data-testid="job-signatures"]')!.children[nth] as HTMLElement).outerHTML;
      };
      expect(blockOf(one, 0)).toBe(blockOf(two, 1));
    }
  });

  it("draws `imageUrl` on the sign line and `dateText` on the วันที่ line when given — on both copies", () => {
    render(<SheetPaper {...props(oneBlock({ imageUrl: SIG, dateText: "16/12/2026" }))} />);
    for (const copy of ["original", "duplicate"] as const) {
      const [sign, date] = [...foot(copy).querySelectorAll<HTMLElement>(".bn-sig-box")];
      const img = sign.querySelector<HTMLImageElement>("img[data-bn-signature]")!;
      expect(img, copy).not.toBeNull();
      expect(img.getAttribute("src")).toBe(cloudinaryResized(SIG, 480));
      expect(sign.className).toBe("bn-sig-box bn-sig-signed");
      expect(sign.querySelector(".bn-sig-over")).not.toBeNull();
      expect(date.querySelector(".bn-sig-when")!.textContent).toBe("16/12/2026");
      expect(date.className).toBe("bn-sig-box bn-sig-signed");
      // Under the lines: still the role and วันที่.
      expect(sign.querySelector("p")!.textContent).toBe(ONE.role);
      expect(date.querySelector("p")!.textContent).toBe("วันที่");
    }
  });

  it("a picture alone or a date alone stands by itself; nothing given draws neither", () => {
    render(<SheetPaper {...props(oneBlock({ imageUrl: SIG }))} />);
    expect(foot().querySelector("img[data-bn-signature]")).not.toBeNull();
    expect(foot().querySelector(".bn-sig-when")).toBeNull();
    cleanup();
    render(<SheetPaper {...props(oneBlock({ dateText: "16/12/2026" }))} />);
    expect(foot().querySelector("img")).toBeNull();
    expect(foot().querySelector(".bn-sig-when")!.textContent).toBe("16/12/2026");
  });

  it("the two-block foot is still two blocks: the customer's left, ours right", () => {
    render(<SheetPaper {...props()} />);
    const row = foot();
    expect(row.className).toBe("bn-sign");
    expect(row.children).toHaveLength(2);
    expect((row.children[0] as HTMLElement).className).toBe("");
    expect((row.children[1] as HTMLElement).className).toBe("bn-sig-right ml-auto");
  });

  it("is part of what is measured (`signatures` is in the data key): a block more or less measures again", () => {
    const { rerender } = render(<SheetPaper {...props(oneBlock())} />);
    const before = measure.mock.calls.length;
    rerender(<SheetPaper {...props(oneBlock({ role: "ช่าง" }))} />);
    expect(measure.mock.calls.length).toBeGreaterThan(before);
  });
});

// ── Nothing given: the markup is what it was ────────────────────────────────

describe("SheetPaper — with none of the four options the markup is what it was", () => {
  it("every option left out, set to its default or to undefined gives the SAME markup", () => {
    const plain = html(props());
    expect(html(props({ totals: true }))).toBe(plain);
    expect(html(props({ ruledNote: undefined }))).toBe(plain);
    expect(html(props({ details: [{ label: "เลขที่", value: "JOB161226-01", blank: false }, { label: "วันที่", value: "16/12/2026", blank: undefined }] }))).toBe(plain);
    expect(html(props({ totals: true, ruledNote: undefined }))).toBe(plain);
  });

  it("…and none of the new classes or markers is in it (the plain paper, the quotation's shape and the table paper)", () => {
    const table: SheetPaperTable = { className: "bn-docs tabular-nums", columns: [{ label: "#", width: 100, headAlign: "center", cellAlign: "center" }], rows: [{ key: "r1", cells: ["1"], ruleAfter: true }] };
    const three: SheetPaperProps["signatures"] = [{ party: "ก", role: "ข" }, { party: "ค", role: "ง", dateBox: false }, { party: "จ", role: "ฉ", dateBox: false }];
    for (const over of [{}, { single: true, copyWords: null, signatures: three }, { table }, { details: [{ label: "ช่าง", value: "" }] }]) {
      const markup = html(props(over));
      for (const marker of ["bn-note-ruled", "bn-rule-line", "bn-rule-lines", "bn-blank", "bn-job"]) expect(markup, marker).not.toContain(marker);
      expect(markup).toContain('data-testid="job-paper-totals"');
    }
  });

  it("…and its `<style>` text is exactly what it was too: the print rules and BILLING_PAPER_CSS, nothing more — no handwriting rule anywhere in the markup", () => {
    const table: SheetPaperTable = { className: "bn-docs tabular-nums", columns: [{ label: "#", width: 100, headAlign: "center", cellAlign: "center" }], rows: [{ key: "r1", cells: ["1"], ruleAfter: true }] };
    const three: SheetPaperProps["signatures"] = [{ party: "ก", role: "ข" }, { party: "ค", role: "ง", dateBox: false }, { party: "จ", role: "ฉ", dateBox: false }];
    for (const over of [{}, { single: true, copyWords: null, signatures: three }, { table }, { details: [{ label: "ช่าง", value: "" }] }, { totals: false }, { signatures: [{ party: "ก", role: "ข" }] as const }]) {
      expect(stylesOf(props(over)), JSON.stringify(Object.keys(over))).toEqual([PAPER_PRINT_CSS, BILLING_PAPER_CSS]);
      expect(rawHtml(props(over))).not.toContain(".bn-blank");
    }
    // …and a paper that is only looked at (not printable) has the one.
    expect(stylesOf(props({ printable: false }))).toEqual([BILLING_PAPER_CSS]);
    // The whole markup, style included, is the same however the unused options are spelled.
    const plain = rawHtml(props());
    expect(rawHtml(props({ totals: true, ruledNote: undefined }))).toBe(plain);
    expect(rawHtml(props({ details: [{ label: "เลขที่", value: "JOB161226-01", blank: false }, { label: "วันที่", value: "16/12/2026", blank: undefined }] }))).toBe(plain);
  });
});

// ── The handwriting stylesheet is brought only by a paper that writes by hand ───

describe("SheetPaper — SHEET_HANDWRITING_CSS comes in a second `<style>`, only for a paper that uses a handwriting option", () => {
  const jobTable = (className: string): SheetPaperTable => ({
    className,
    columns: [{ label: "#", width: 100, headAlign: "center", cellAlign: "center" }],
    rows: [{ key: "r1", cells: ["1"], ruleAfter: true }],
  });
  const WITH = [PAPER_PRINT_CSS, BILLING_PAPER_CSS, SHEET_HANDWRITING_CSS];
  const PLAIN = [PAPER_PRINT_CSS, BILLING_PAPER_CSS];

  it("a plain paper — a two-block foot with a note — has no handwriting style at all", () => {
    expect(stylesOf(props())).toEqual(PLAIN);
    expect(rawHtml(props())).not.toContain(SHEET_HANDWRITING_CSS);
  });

  it("a `ruledNote` brings it: right after BILLING_PAPER_CSS, before the first sheet, once", () => {
    const { container } = render(<SheetPaper {...props({ ruledNote: { label: LABEL, lines: 2 } })} />);
    const styles = [...container.querySelectorAll("style")];
    expect(styles.map((s) => s.textContent)).toEqual(WITH);
    expect(styles[1].nextElementSibling).toBe(styles[2]);
    expect(styles[2].nextElementSibling).toBe(root("original"));
    expect(styles[2].parentElement).toBe(styles[1].parentElement);
  });

  it("a details row with `blank: true` brings it — in `details` or in `detailsAfter`, with an empty value or a name; `blank: false` or none does not", () => {
    expect(stylesOf(props({ details: [{ label: "ช่าง", value: "", blank: true }] }))).toEqual(WITH);
    expect(stylesOf(props({ details: [{ label: "เลขที่", value: "J1" }, { label: "ช่าง", value: "สมชาย", blank: true }] }))).toEqual(WITH);
    expect(stylesOf(props({ detailsAfter: [{ label: "ช่าง", value: "", blank: true }] }))).toEqual(WITH);
    expect(stylesOf(props({ details: [{ label: "ช่าง", value: "", blank: false }] }))).toEqual(PLAIN);
    expect(stylesOf(props({ details: [{ label: "ช่าง", value: "" }], detailsAfter: [{ label: "ชื่องาน", value: "" }] }))).toEqual(PLAIN);
    expect(stylesOf(props({ detailsAfter: [{ label: "ชื่องาน", value: "ก", blank: false }] }))).toEqual(PLAIN);
  });

  it("a table with the class `bn-job` brings it — a word match on `table.className`", () => {
    expect(stylesOf(props({ table: jobTable("bn-docs bn-job") }))).toEqual(WITH);
    expect(stylesOf(props({ table: jobTable("bn-job") }))).toEqual(WITH);
    expect(stylesOf(props({ table: jobTable("bn-docs  tabular-nums\tbn-job") }))).toEqual(WITH);
    // Not a word: another class that merely contains it, or a table without it.
    expect(stylesOf(props({ table: jobTable("bn-docs bn-jobs") }))).toEqual(PLAIN);
    expect(stylesOf(props({ table: jobTable("bn-docs xbn-job") }))).toEqual(PLAIN);
    expect(stylesOf(props({ table: jobTable("bn-docs tabular-nums") }))).toEqual(PLAIN);
    // The items' table (no `table`) never has it.
    expect(stylesOf(props())).toEqual(PLAIN);
  });

  it("the options that need no rule of their own do not bring it: `totals={false}` and a one-block foot", () => {
    expect(stylesOf(props({ totals: false }))).toEqual(PLAIN);
    expect(stylesOf(props({ signatures: [{ party: "ในนาม คุณสมใจ", role: "ผู้รับบริการ" }] }))).toEqual(PLAIN);
  });

  it("all of them at once still bring ONE copy; a paper only looked at (not printable) has it after its one style", () => {
    const all = props({ table: jobTable("bn-docs bn-job"), ruledNote: { label: LABEL, lines: 3 }, details: [{ label: "ช่าง", value: "", blank: true }] });
    expect(stylesOf(all)).toEqual(WITH);
    expect(stylesOf({ ...all, printable: false })).toEqual([BILLING_PAPER_CSS, SHEET_HANDWRITING_CSS]);
  });

  it("switching an option on adds the style and switching it off takes it away again", () => {
    const { container, rerender } = render(<SheetPaper {...props()} />);
    const styles = () => [...container.querySelectorAll("style")].map((s) => s.textContent);
    expect(styles()).toEqual(PLAIN);
    rerender(<SheetPaper {...props({ ruledNote: { label: LABEL, lines: 2 } })} />);
    expect(styles()).toEqual(WITH);
    rerender(<SheetPaper {...props()} />);
    expect(styles()).toEqual(PLAIN);
  });
});

// ── The job sheet, all four together, and its machine table ─────────────────

describe("SheetPaper — the job sheet's shape: all four options and the `bn-docs bn-job` table", () => {
  const table: SheetPaperTable = {
    className: "bn-docs bn-job",
    columns: [
      { label: "#", width: 6, headAlign: "center", cellAlign: "center" },
      { label: "เครื่อง", width: 40, headAlign: "left", cellAlign: "left" },
      { label: "S/N", width: 20, headAlign: "left", cellAlign: "left" },
      { label: "งานที่ทำ", width: 34, headAlign: "left", cellAlign: "left" },
    ],
    rows: [{ key: "m1", cells: ["1", "เครื่องชั่ง", "SN-001", ""], ruleAfter: true }],
  };
  const jobProps = (): SheetPaperProps =>
    props({
      table,
      totals: false,
      ruledNote: { label: LABEL, lines: 6 },
      details: [{ label: "เลขที่", value: "JOB161226-01" }, { label: "ช่างผู้ปฏิบัติงาน", value: "", blank: true }],
      signatures: [{ party: "ในนาม คุณสมใจ", role: "ผู้รับบริการ" }],
    });

  it("draws the machine table under its own classes, no totals, the ruled area, the blank technician line and the one-block foot", () => {
    const { container } = render(<SheetPaper {...jobProps()} />);
    expect(original().getByTestId("job-paper-docs").className).toBe("bn-docs bn-job");
    expect(container.querySelector('[data-testid="job-paper-totals"]')).toBeNull();
    expect(root("original").querySelectorAll(".bn-rule-line")).toHaveLength(6);
    expect(root("original").querySelectorAll(".bn-blank")).toHaveLength(1);
    expect(root("original").querySelectorAll(".bn-sig-pair")).toHaveLength(1);
    // The write-on column's cell is empty (the technician fills it in by hand).
    const row = root("original").querySelector<HTMLElement>("tr.bn-docrow")!;
    expect(row.lastElementChild!.textContent).toBe("");
    expect(row.lastElementChild!.tagName).toBe("TD");
  });

  it("the measuring copy has the table's unit, the empty totals marker and the ruled note — everything the measure reads", () => {
    render(<SheetPaper {...jobProps()} />);
    const m = measurer();
    expect(m.querySelector("[data-bn-sheet]")).not.toBeNull();
    expect(m.querySelector("[data-bn-body]")).not.toBeNull();
    expect(m.querySelector("table[data-bn-table].bn-job")).not.toBeNull();
    expect(m.querySelectorAll("tr[data-bn-unit]")).toHaveLength(1);
    expect(m.querySelector("[data-bn-totals]")!.childElementCount).toBe(0);
    expect(m.querySelector("[data-bn-note].bn-note-ruled")).not.toBeNull();
  });
});

// ── The stylesheet ──────────────────────────────────────────────────────────

describe("SHEET_HANDWRITING_CSS — the job sheet's rules, in a constant of their own", () => {
  const rulesOf = (needle: string) => SHEET_HANDWRITING_CSS.split("\n").filter((line) => line.includes(needle));

  it("`.bn-rule-line` is a real box: 8.5 mm tall with a bottom rule in the paper's one rule colour (the owner prints with Background graphics off)", () => {
    expect(rulesOf(".bn-rule-line")).toEqual([`.billing-paper .bn-note-ruled .bn-rule-line { height: 8.5mm; border-bottom: 1px solid ${BILLING_LINE}; }`]);
  });

  it("`.bn-blank` is an inline line to write on: 140 px wide at the most the cell holds, a line high, ruled at the bottom", () => {
    expect(rulesOf(".bn-blank")).toEqual([
      `.billing-paper .bn-blank { display: inline-block; width: 140px; max-width: 100%; height: 1.15em; border-bottom: 1px solid ${BILLING_LINE}; vertical-align: bottom; }`,
    ]);
  });

  it("the machine table: a row 17 mm tall (two handwriting lines in the งานที่ทำ column) and a rule left of the last column — scoped to `.bn-job`", () => {
    expect(rulesOf(".bn-job")).toEqual([
      // pre-line (v73): a "งานที่ทำ" typed by the office keeps its line breaks.
      ".billing-paper .bn-docs.bn-job .bn-docrow td { height: 17mm; white-space: pre-line; }",
      `.billing-paper .bn-docs.bn-job th:last-child, .billing-paper .bn-docs.bn-job td:last-child { border-left: 1px solid ${BILLING_LINE}; }`,
    ]);
  });

  it("it is these four rules and nothing else — each scoped to the paper, none painting a background or a gradient (they vanish with Background graphics off)", () => {
    const rules = SHEET_HANDWRITING_CSS.split("\n").filter((line) => line.trim() !== "");
    expect(rules).toHaveLength(4);
    for (const rule of rules) expect(rule, rule).toMatch(/^\.billing-paper /);
    for (const rule of rules) expect(rule, rule).not.toMatch(/background|gradient/i);
    expect(SHEET_HANDWRITING_CSS).not.toMatch(/gradient/i);
    // One rule colour — the paper's.
    for (const colour of SHEET_HANDWRITING_CSS.match(/#[0-9a-fA-F]{3,8}\b/g) ?? []) expect(colour.toLowerCase()).toBe(BILLING_LINE);
  });
});

describe("BILLING_PAPER_CSS — untouched by the job sheet", () => {
  it("has none of the four handwriting rules, nor any class of them", () => {
    for (const needle of [".bn-blank", ".bn-rule-line", ".bn-rule-lines", ".bn-note-ruled", ".bn-job", "17mm", "8.5mm"]) expect(BILLING_PAPER_CSS, needle).not.toContain(needle);
    // …and so no vertical rule (billing-note paper's own guard) and no gradient either.
    expect(BILLING_PAPER_CSS).not.toMatch(/border-(left|right)\s*:/);
    expect(BILLING_PAPER_CSS).not.toMatch(/gradient/i);
  });

  it("is what it was, byte for byte: take the lines the other guards leave out away and the stylesheet's old rules hash as they always did", () => {
    // The very filter of accountingSheetPaper.test.tsx's guard (that file's own, at HEAD — this step adds nothing to what it leaves out).
    const old = BILLING_PAPER_CSS.split("\n")
      .filter((line) => !/\.bn-(docs|trow-text|trule-light|closing|pay-|pic|row-pic|single|top-corner|sheet-last|sig-signed|sig-over|sig-when|logo-above)/.test(line))
      .join("\n");
    expect(crypto.createHash("sha256").update(old, "utf8").digest("hex")).toBe("ce2af1fe86992313125546ba8051c99baa40644c81562aa9be3a206d0ea6240a");
  });

  it("the two stylesheets share no line: nothing of the new constant is also in the old one", () => {
    const old = new Set(BILLING_PAPER_CSS.split("\n"));
    for (const line of SHEET_HANDWRITING_CSS.split("\n").filter((l) => l.trim() !== "")) expect(old.has(line), line).toBe(false);
  });
});

// ── 5. closingWithLastRow — the closing part never stands alone on a sheet with no row ───────────────────────────────

describe("SheetPaper — `closingWithLastRow` (the job sheet's signatures must belong to a listed machine)", () => {
  /** A machine table of `n` rows (the งานที่ทำ cell empty, as the job sheet's). */
  const machines = (n: number): SheetPaperTable => ({
    className: "bn-docs bn-job",
    columns: [
      { label: "#", width: 10, headAlign: "center", cellAlign: "center" },
      { label: "เครื่อง", width: 50, headAlign: "left", cellAlign: "left" },
      { label: "งานที่ทำ", width: 40, headAlign: "left", cellAlign: "left" },
    ],
    rows: Array.from({ length: n }, (_, i) => ({ key: `m${i}`, cells: [String(i + 1), `เครื่อง ${i + 1}`, ""], ruleAfter: true })),
  });
  const jobProps = (n: number, over: Partial<SheetPaperProps> = {}): SheetPaperProps =>
    props({
      table: machines(n),
      totals: false,
      single: true,
      copyWords: null,
      ruledNote: { label: LABEL, lines: 3 },
      signatures: [{ party: "ในนาม คุณสมใจ", role: "ผู้รับบริการ" }],
      ...over,
    });
  /** What the real measurer would report for `n` rows of 100 px: a sheet holds seven (24 + 7 × 100 ≤ 731.3), the closing room is 577.1 px. */
  const measureRows = (n: number) => measure.mockReturnValue({ bodyTop: 319.4, tableHead: 24, units: Array<number>(n).fill(100), totals: 0, note: 200 });
  const sheetsOf = (container: HTMLElement) => [...container.querySelectorAll<HTMLElement>('[data-testid="job-copy-original"] [data-testid="job-sheet"]')];
  const rowsOn = (sheet: HTMLElement) => sheet.querySelectorAll("tr.bn-docrow").length;
  const hasClosing = (sheet: HTMLElement) => sheet.querySelector('[data-testid="job-signatures"]') !== null;

  it("14 rows without it: the closing part is alone on a third sheet that has no row (as today)", () => {
    measureRows(14);
    const sheets = sheetsOf(render(<SheetPaper {...jobProps(14)} />).container);
    expect(sheets.map(rowsOn)).toEqual([7, 7, 0]);
    expect(sheets.map(hasClosing)).toEqual([false, false, true]);
    expect(sheets[2].querySelectorAll(".bn-rule-line")).toHaveLength(3);
    // `closingWithLastRow={false}` is the same as leaving it out.
    cleanup();
    measureRows(14);
    expect(sheetsOf(render(<SheetPaper {...jobProps(14, { closingWithLastRow: false })} />).container).map(rowsOn)).toEqual([7, 7, 0]);
  });

  it("14 rows with it: the last row goes down with the ruled area and the signatures — no sheet without a row", () => {
    measureRows(14);
    const sheets = sheetsOf(render(<SheetPaper {...jobProps(14, { closingWithLastRow: true })} />).container);
    expect(sheets.map(rowsOn)).toEqual([7, 6, 1]);
    expect(sheets.map(hasClosing)).toEqual([false, false, true]);
    // The last sheet carries machine 14, the table head, the handwriting area and the one signature block.
    expect(sheets[2].querySelector("tr.bn-docrow")!.textContent).toContain("เครื่อง 14");
    expect(sheets[2].querySelector("thead")).not.toBeNull();
    expect(sheets[2].querySelectorAll(".bn-rule-line")).toHaveLength(3);
    expect(sheets[1].querySelectorAll(".bn-rule-line")).toHaveLength(0);
    // Every machine is printed once, in order.
    const printed = sheets.flatMap((s) => [...s.querySelectorAll("tr.bn-docrow")].map((tr) => tr.children[0].textContent));
    expect(printed).toEqual(Array.from({ length: 14 }, (_, i) => String(i + 1)));
  });

  it("it changes nothing when the closing part already fits (a short list), and nothing for a single machine", () => {
    for (const n of [1, 2, 3]) {
      cleanup();
      measureRows(n);
      const without = sheetsOf(render(<SheetPaper {...jobProps(n)} />).container).map((s) => [rowsOn(s), hasClosing(s)]);
      cleanup();
      measureRows(n);
      const withIt = sheetsOf(render(<SheetPaper {...jobProps(n, { closingWithLastRow: true })} />).container).map((s) => [rowsOn(s), hasClosing(s)]);
      expect(withIt, `${n} rows`).toEqual(without);
      expect(withIt).toEqual([[n, true]]);
    }
  });

  it("the paginator is given the flag only when the prop is set: a paper without it is dealt as always (14 rows → 7 + 7 + a closing-only sheet), switching it on and off deals again", () => {
    measureRows(14);
    const { container, rerender } = render(<SheetPaper {...jobProps(14)} />);
    expect(sheetsOf(container).map(rowsOn)).toEqual([7, 7, 0]);
    rerender(<SheetPaper {...jobProps(14, { closingWithLastRow: true })} />);
    expect(sheetsOf(container).map(rowsOn)).toEqual([7, 6, 1]);
    rerender(<SheetPaper {...jobProps(14)} />);
    expect(sheetsOf(container).map(rowsOn)).toEqual([7, 7, 0]);
  });

  it("a paper with the items' table (every accounting paper) is untouched by it being absent — and the markup of the one sheet is the same with or without the prop when nothing needs moving", () => {
    measure.mockReturnValue(null);
    const plain = html(props());
    const flagged = html(props({ closingWithLastRow: true }));
    expect(flagged).toBe(plain);
  });
});

// ── 6. ruledNote.fillTo — the handwriting area grows into the room left above the signatures ──────────────────────────

describe("SheetPaper — `ruledNote.fillTo`: on the CLOSING sheet the ruled lines take back the room the rest of the sheet does not use", () => {
  const BODY_TOP = 319.4;
  const CLOSING_LIMIT = billingBodyLimits(BODY_TOP).closingLimit;
  const machines = (n: number): SheetPaperTable => ({
    className: "bn-docs bn-job",
    columns: [
      { label: "#", width: 10, headAlign: "center", cellAlign: "center" },
      { label: "เครื่อง", width: 50, headAlign: "left", cellAlign: "left" },
      { label: "งานที่ทำ", width: 40, headAlign: "left", cellAlign: "left" },
    ],
    rows: Array.from({ length: n }, (_, i) => ({ key: `m${i}`, cells: [String(i + 1), `เครื่อง ${i + 1}`, ""], ruleAfter: true })),
  });
  const jobProps = (n: number, ruledNote: { label: string; lines: number; fillTo?: number }, over: Partial<SheetPaperProps> = {}): SheetPaperProps =>
    props({ table: machines(n), totals: false, single: true, copyWords: null, ruledNote, signatures: [{ party: "ในนาม คุณสมใจ", role: "ผู้รับบริการ" }], ...over });
  /** ONE sheet: a head of 24 px and one row of 100 px, with a note (the ruled area at its base lines) that leaves room for EXACTLY `extra` more ruled lines and a hair. */
  const measureRoom = (extra: number) =>
    measure.mockReturnValue({ bodyTop: BODY_TOP, tableHead: 24, units: [100], totals: 0, note: CLOSING_LIMIT - 24 - 100 - RULED_FILL_SAFETY_PX - extra * RULED_LINE_PX - 1 });
  const linesIn = (scope: ParentNode) => scope.querySelectorAll(".bn-rule-line").length;
  const originalSheets = (container: HTMLElement) => [...container.querySelectorAll<HTMLElement>('[data-testid="job-copy-original"] [data-testid="job-sheet"]')];

  it("room for k more lines: the closing sheet draws base + k of them", () => {
    for (const k of [0, 1, 4, 9]) {
      cleanup();
      measureRoom(k);
      const { container } = render(<SheetPaper {...jobProps(1, { label: LABEL, lines: 3, fillTo: 30 })} />);
      expect(linesIn(root("original")), `${k} more`).toBe(3 + k);
      expect(originalSheets(container)).toHaveLength(1);
    }
  });

  it("is capped at fillTo, however much room there is — and never below the base (a fillTo under it, or no room)", () => {
    measureRoom(9);
    render(<SheetPaper {...jobProps(1, { label: LABEL, lines: 3, fillTo: 6 })} />);
    expect(linesIn(root("original"))).toBe(6);
    cleanup();
    measureRoom(9);
    render(<SheetPaper {...jobProps(1, { label: LABEL, lines: 5, fillTo: 2 })} />);
    expect(linesIn(root("original"))).toBe(5);
    cleanup();
    measureRoom(0);
    render(<SheetPaper {...jobProps(1, { label: LABEL, lines: 5, fillTo: 12 })} />);
    expect(linesIn(root("original"))).toBe(5);
  });

  it("the same clamp (1 to 30) holds for both numbers: a base of 0 is one line, and the room still limits a huge fillTo", () => {
    measureRoom(2);
    render(<SheetPaper {...jobProps(1, { label: LABEL, lines: 0, fillTo: 99 })} />);
    expect(linesIn(root("original"))).toBe(1 + 2);
    cleanup();
    measureRoom(9);
    render(<SheetPaper {...jobProps(1, { label: LABEL, lines: 3, fillTo: 99 })} />);
    expect(linesIn(root("original"))).toBe(3 + 9);
  });

  it("no fillTo: the base lines, however much room there is — exactly as before", () => {
    measureRoom(9);
    render(<SheetPaper {...jobProps(1, { label: LABEL, lines: 3 })} />);
    expect(linesIn(root("original"))).toBe(3);
  });

  it("the MEASURING copy always draws the base lines, so the measure never depends on the fill", () => {
    measureRoom(9);
    render(<SheetPaper {...jobProps(1, { label: LABEL, lines: 3, fillTo: 12 })} />);
    expect(linesIn(root("original"))).toBe(12);
    expect(linesIn(measurer())).toBe(3);
    expect(measurer().querySelector("[data-bn-note].bn-note-ruled")).not.toBeNull();
  });

  it("not measured yet (the one sheet that grows to hold everything): the base lines", () => {
    measure.mockReturnValue(null);
    render(<SheetPaper {...jobProps(1, { label: LABEL, lines: 3, fillTo: 12 })} />);
    expect(linesIn(root("original"))).toBe(3);
  });

  it("a measure that does not match the rows on the page (data just changed) is not believed: the base lines", () => {
    measure.mockReturnValue({ bodyTop: BODY_TOP, tableHead: 24, units: [100, 100, 100], totals: 0, note: 100 });
    render(<SheetPaper {...jobProps(1, { label: LABEL, lines: 3, fillTo: 12 })} />);
    expect(linesIn(root("original"))).toBe(3);
  });

  it("only the closing sheet has a ruled area: a sheet before it draws none, and a closing sheet with no row (the note alone) takes the room too", () => {
    // 14 rows of 100 px (seven to a sheet) and a note of 200 px: without `closingWithLastRow` the closing part is alone on a third sheet,
    // with 577.1 − 200 − 2 = 375.1 px above its signatures — eleven more ruled lines.
    measure.mockReturnValue({ bodyTop: BODY_TOP, tableHead: 24, units: Array<number>(14).fill(100), totals: 0, note: 200 });
    const { container } = render(<SheetPaper {...jobProps(14, { label: LABEL, lines: 3, fillTo: 12 })} />);
    const sheets = originalSheets(container);
    expect(sheets.map((s) => linesIn(s))).toEqual([0, 0, 12]);
    cleanup();
    measure.mockReturnValue({ bodyTop: BODY_TOP, tableHead: 24, units: Array<number>(14).fill(100), totals: 0, note: 200 });
    expect(originalSheets(render(<SheetPaper {...jobProps(14, { label: LABEL, lines: 3, fillTo: 7 })} />).container).map((s) => linesIn(s))).toEqual([0, 0, 7]);
  });

  it("with the last row going down with the closing part, the fill counts that row's room: the sheet takes its ACTUAL rows into account", () => {
    // 14 rows, `closingWithLastRow`: the last sheet holds one row (100 px) + the head (24) + the note (200): 577.1 − 324 − 2 = 251.1 px → seven more lines.
    measure.mockReturnValue({ bodyTop: BODY_TOP, tableHead: 24, units: Array<number>(14).fill(100), totals: 0, note: 200 });
    const { container } = render(<SheetPaper {...jobProps(14, { label: LABEL, lines: 3, fillTo: 30 }, { closingWithLastRow: true })} />);
    expect(originalSheets(container).map((s) => linesIn(s))).toEqual([0, 0, 3 + 7]);
  });

  it("a closing sheet that begins with the rest of a split row keeps the base lines (its height is not the sum of its rows)", () => {
    // The items' table: one row of 3000 px in 30 lines of 100 px is dealt over sheets, then a row of 100 px. Its last sheet is the closing one and
    // begins with the end of the split row (fromLine) — there is room for one more ruled line there, which is NOT drawn.
    const tall = { 0: { lines: Array.from({ length: 30 }, (_, i) => `บรรทัด ${i + 1}`), pitch: 100, pad: 0 } };
    measure.mockReturnValue({ bodyTop: BODY_TOP, tableHead: 24, units: [3000, 100], totals: 0, note: 200, tall });
    const items = { ...props({ totals: false, single: true, copyWords: null, ruledNote: { label: LABEL, lines: 3, fillTo: 12 } }) };
    const { container } = render(<SheetPaper {...items} />);
    const sheets = originalSheets(container);
    expect(sheets.length).toBeGreaterThan(2);
    expect(sheets.map((s) => linesIn(s)).slice(0, -1).every((n) => n === 0)).toBe(true);
    expect(linesIn(sheets[sheets.length - 1])).toBe(3);
  });
});
