/**
 * The billing note's paper cut into A4 sheets like FlowAccount's multi-page samples
 * (the owner, 2026-12-07, step 2). The paper measures its parts in the real layout
 * (measureBillingPaper.ts — mocked here, jsdom has no layout) and the pure paginator
 * (billingPages.ts, tested on its own) decides the sheets. These tests check what the
 * component does with the answer: the sheets, the heading on each, the table head and
 * the totals and the closing unit on the right ones, the page numbers, ONE print root,
 * the measurer that never prints, and when it measures.
 */
import { render, cleanup, within, act } from "@testing-library/react";
import { createRef, type Ref } from "react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import BillingNotePaper, { type BillingPaperHandle } from "@/app/accounting/billing-notes/BillingNotePaper";
import { BILLING_PAPER_CSS, BILLING_PURPLE, BILLING_SCREEN_MAX_SCALE } from "@/app/accounting/billing-notes/billingPaperStyle";
import { PAPER_PRINT_CSS } from "@/app/accounting/paperPrint";
import { BILLING_SHEET } from "@/app/lib/accounting/billingPages";
import { measureBillingPaper } from "@/app/accounting/billing-notes/measureBillingPaper";
import type { PaperInvoiceIn } from "@/app/lib/accounting/billingPaperTotals";

vi.mock("@/app/accounting/billing-notes/measureBillingPaper", () => ({ measureBillingPaper: vi.fn(() => null) }));
const measure = vi.mocked(measureBillingPaper);

const SELLER = { name: "บริษัท โปรฟิน แล็บสเกล จำกัด", address: "93 ซอย งามวงศ์วาน 6", taxId: "0125569024424", branchCode: "00000", phone: "0620129895", email: "" };
const DOC = {
  docNo: "BN202612070001", status: "issued", issueDate: "2026-12-07", dueDate: "2027-01-06", creditDays: 30,
  buyerName: "คุณสมใจ", buyerAddress: "157,159 ซอยเทียนทะเล 26", buyerTaxId: "0105551132071", buyerBranch: "",
  note: "เดี๋ยวค่อยเก็บเงิน", salespersonName: "Pumin Lomwong",
};
const lines = (n: number, prefix = "รายการ") =>
  Array.from({ length: n }, (_, i) => ({ lineType: "goods" as const, name: `${prefix} ${i + 1}`, qty: 1, unit: "เครื่อง", unitPriceSatang: 1_000_00, discountSatang: 0 }));
const invoice = (n: number, id = "i1", docNo = "INV202612070001", prefix = "รายการ"): PaperInvoiceIn => ({
  id, docNo, issueDate: "2026-12-07", priceMode: "exclusive", vatRate: 7, discountSatang: 0, depositSatang: 0,
  vatBaseSatang: n * 100_00, vatSatang: n * 7_00, totalSatang: n * 107_00, creditedSatang: 0, billedSatang: n * 107_00, serviceBaseSatang: 0, lines: lines(n, prefix),
});
/** What the real measurer would report: the sample's table 319.4 px down, a head of 24 px, two-line rows of 41.67 px. */
const metrics = (units: number | number[], over: Partial<{ bodyTop: number; tableHead: number; totals: number; note: number }> = {}) => ({
  bodyTop: 319.4, tableHead: 24, totals: 207, note: 52, ...over, units: typeof units === "number" ? Array<number>(units).fill(41.67) : units,
});
const paper = (invoices: PaperInvoiceIn[], doc: Partial<typeof DOC> = {}, ref?: Ref<BillingPaperHandle>) => (
  <BillingNotePaper ref={ref} seller={SELLER} doc={{ ...DOC, ...doc }} invoices={invoices} whtPercent={0} />
);
const sheets = (kind: "original" | "duplicate") =>
  [...document.querySelectorAll(`[data-testid="billing-copy-${kind}"] [data-testid="billing-sheet"]`)] as HTMLElement[];
const within$ = (el: HTMLElement) => within(el);
const paperRoot = () => document.querySelector<HTMLElement>('[data-testid="billing-paper"]')!;

beforeEach(() => {
  measure.mockReset();
  measure.mockReturnValue(null);
});
afterEach(() => {
  cleanup();
  delete (document as unknown as { fonts?: unknown }).fonts;
});

describe("not measured (no layout yet, or none at all): one sheet with everything", () => {
  it("one sheet per copy — the heading, the table, the totals, the note and the signatures — and no page number", () => {
    render(paper([invoice(3)]));
    for (const kind of ["original", "duplicate"] as const) {
      const [only, ...rest] = sheets(kind);
      expect(rest).toHaveLength(0);
      const s = within$(only);
      expect(s.getByTestId("billing-seller-name")).toBeInTheDocument();
      expect(s.getByTestId("billing-paper-items")).toBeInTheDocument();
      expect(s.getByTestId("billing-paper-totals")).toBeInTheDocument();
      expect(s.getByText("หมายเหตุ")).toBeInTheDocument();
      expect(s.getByTestId("billing-signatures")).toBeInTheDocument();
    }
    expect(document.body.textContent).not.toContain("หน้าที่");
  });

  it("a measure that does not match the rows rendered (a stale answer) is not believed", () => {
    measure.mockReturnValue(metrics(99));
    render(paper([invoice(3)]));
    expect(sheets("original")).toHaveLength(1);
  });

  it("a measure with nothing in it (width 0 — the paper not on screen) is not believed either", () => {
    measure.mockReturnValue(null);
    render(paper([invoice(30)]));
    expect(sheets("original")).toHaveLength(1);
  });
});

describe("12 items (sample12): the totals fit page 1, the note + signatures get a page of their own", () => {
  beforeEach(() => measure.mockReturnValue(metrics(12)));

  it("two sheets per copy; EACH carries the whole heading", () => {
    render(paper([invoice(12)]));
    for (const kind of ["original", "duplicate"] as const) {
      const all = sheets(kind);
      expect(all).toHaveLength(2);
      for (const s of all) {
        const w = within$(s);
        expect(w.getByTestId("billing-seller-name")).toHaveTextContent(SELLER.name);
        expect(w.getByTestId("billing-buyer-name")).toHaveTextContent("คุณสมใจ");
        expect(w.getByText("ใบวางบิล")).toBeInTheDocument();
        expect(w.getByTestId("billing-copy-label")).toHaveTextContent(kind === "original" ? "ต้นฉบับ" : "สำเนา");
        expect(w.getByText("BN202612070001")).toBeInTheDocument();
        expect(w.getByText("ลูกค้า")).toBeInTheDocument();
        expect(s.querySelector("img")).not.toBeNull();
      }
    }
  });

  it("page 1: the head, the 12 rows and the totals; page 2: the note and the signatures — no table head, no totals", () => {
    render(paper([invoice(12)]));
    const [p1, p2] = sheets("original");
    const a = within$(p1);
    expect(a.getByTestId("billing-paper-items").querySelector("thead")).not.toBeNull();
    expect(p1.querySelectorAll("tbody tr.bn-row")).toHaveLength(12);
    expect(a.getByTestId("billing-paper-totals")).toBeInTheDocument();
    expect(a.queryByTestId("billing-signatures")).not.toBeInTheDocument();
    expect(a.queryByText("หมายเหตุ")).not.toBeInTheDocument();
    const b = within$(p2);
    expect(b.queryByTestId("billing-paper-items")).not.toBeInTheDocument();
    expect(b.queryByTestId("billing-paper-totals")).not.toBeInTheDocument();
    expect(b.getByText("หมายเหตุ")).toBeInTheDocument();
    expect(b.getByText("เดี๋ยวค่อยเก็บเงิน")).toBeInTheDocument();
    expect(b.getByTestId("billing-signatures")).toBeInTheDocument();
  });

  it("หน้าที่ 1/2 and หน้าที่ 2/2 on the original; the copy numbers its own pages from 1 again", () => {
    render(paper([invoice(12)]));
    const numbers = (kind: "original" | "duplicate") => sheets(kind).map((s) => within$(s).getByTestId("billing-page-number").textContent);
    expect(numbers("original")).toEqual(["หน้าที่ 1/2", "หน้าที่ 2/2"]);
    expect(numbers("duplicate")).toEqual(["หน้าที่ 1/2", "หน้าที่ 2/2"]);
  });

  it("the signatures, the totals and the note are on one sheet only, once per copy", () => {
    render(paper([invoice(12)]));
    for (const kind of ["original", "duplicate"] as const) {
      const copy = document.querySelector(`[data-testid="billing-copy-${kind}"]`)!;
      expect(copy.querySelectorAll('[data-testid="billing-signatures"]')).toHaveLength(1);
      expect(copy.querySelectorAll('[data-testid="billing-paper-totals"]')).toHaveLength(1);
      expect(copy.querySelectorAll(".bn-note")).toHaveLength(1);
    }
  });
});

describe("16 items (sample16): the rows fill page 1, the totals go to page 2 under a repeated head", () => {
  beforeEach(() => measure.mockReturnValue(metrics(16)));

  it("page 2 has the table head with NO rows, then the totals, the note and the signatures", () => {
    render(paper([invoice(16)]));
    const [p1, p2] = sheets("original");
    expect(p1.querySelectorAll("tbody tr.bn-row")).toHaveLength(16);
    expect(within$(p1).queryByTestId("billing-paper-totals")).not.toBeInTheDocument();
    expect(within$(p1).queryByTestId("billing-signatures")).not.toBeInTheDocument();
    const items = within$(p2).getByTestId("billing-paper-items");
    expect([...items.querySelectorAll("thead th")].map((th) => th.textContent)).toEqual(["#", "รายละเอียด", "จำนวน", "", "ราคาต่อหน่วย", "ส่วนลด", "ภาษี", "หัก ณ ที่จ่าย", "มูลค่า"]);
    expect(items.querySelectorAll("tbody tr")).toHaveLength(0);
    expect(within$(p2).getByTestId("billing-paper-totals")).toBeInTheDocument();
    expect(within$(p2).getByText("หมายเหตุ")).toBeInTheDocument();
    expect(within$(p2).getByTestId("billing-signatures")).toBeInTheDocument();
  });

  it("the head keeps every column on the second page (FlowAccount's loses หัก ณ ที่จ่าย there — a glitch we do not copy)", () => {
    render(paper([invoice(16)]));
    const heads = (s: HTMLElement) => [...s.querySelectorAll("thead th")].map((th) => th.textContent);
    const [p1, p2] = sheets("original");
    expect(heads(p2)).toEqual(heads(p1));
    expect(heads(p2)).toContain("หัก ณ ที่จ่าย");
  });
});

describe("a note's rows across sheets", () => {
  it("rows run on in order, numbered on, and each exactly once", () => {
    measure.mockReturnValue(metrics(40));
    render(paper([invoice(40)]));
    const all = sheets("original");
    expect(all.length).toBeGreaterThan(2);
    const numbers = all.flatMap((s) => [...s.querySelectorAll("tbody tr.bn-row td:first-child")].map((td) => Number(td.textContent)));
    expect(numbers).toEqual(Array.from({ length: 40 }, (_, i) => i + 1));
    // Every sheet that has rows starts with the head.
    for (const s of all) if (s.querySelector("tbody tr.bn-row")) expect(s.querySelector("thead")).not.toBeNull();
  });

  it("an invoice's sub-heading never ends a sheet: when its first row does not fit, the heading moves with it", () => {
    // Invoice A has 16 rows (they fit page 1); B's sub-heading + first row would end at 756 > 731.6.
    const units = [...Array<number>(16).fill(41.67), 24 + 41.67, ...Array<number>(3).fill(41.67)];
    measure.mockReturnValue(metrics(units));
    render(paper([invoice(16, "a", "INV-A"), invoice(4, "b", "INV-B")]));
    const [p1, p2] = sheets("original");
    expect(within$(p1).getByText(/ใบแจ้งหนี้ INV-A/)).toBeInTheDocument();
    expect(within$(p1).queryByText(/ใบแจ้งหนี้ INV-B/)).not.toBeInTheDocument();
    expect(p1.querySelectorAll("tbody tr.bn-row")).toHaveLength(16);
    // Page 2 opens with B's sub-heading, straight over its first row.
    const first = p2.querySelector("tbody tr")!;
    expect(first.textContent).toContain("ใบแจ้งหนี้ INV-B");
    expect(first.nextElementSibling!.classList.contains("bn-row")).toBe(true);
    expect(p2.querySelectorAll("tbody tr.bn-row")).toHaveLength(4);
  });
});

describe("a note taller than the room above the signatures", () => {
  it("the closing sheet's body stops where the signatures' room ends — a long note is clipped there, never printed over them; other sheets are not limited", () => {
    measure.mockReturnValue(metrics(1, { note: 5000 }));
    render(paper([invoice(1)], { note: "บรรทัด\n".repeat(400) }));
    const [p1, p2] = sheets("original");
    const room = BILLING_SHEET.signTopPx - BILLING_SHEET.signGapPx - 319.4;
    const body = (s: HTMLElement) => s.querySelector<HTMLElement>(".bn-body")!;
    // The note could not sit under the table: it has the second sheet to itself, and is limited to the room.
    expect(p1.querySelector(".bn-note")).toBeNull();
    expect(body(p1).style.maxHeight).toBe("");
    expect(parseFloat(body(p2).style.maxHeight)).toBeCloseTo(room, 3);
    expect(body(p2).style.overflow).toBe("hidden");
  });

  it("not measured yet: the one flowing sheet is not limited (it has no measure to limit by)", () => {
    render(paper([invoice(1)]));
    expect(document.querySelector<HTMLElement>('[data-testid="billing-sheet"] .bn-body')!.style.maxHeight).toBe("");
  });
});

describe("a cancelled note", () => {
  it("shows its ยกเลิก stamp on EVERY sheet — both copies", () => {
    measure.mockReturnValue(metrics(12));
    render(paper([invoice(12)], { status: "void" }));
    const all = [...sheets("original"), ...sheets("duplicate")];
    expect(all).toHaveLength(4);
    for (const s of all) expect(within$(s).getByText("ยกเลิก")).toBeInTheDocument();
  });
});

describe("one print root, and a measurer that never prints", () => {
  it("ONE [data-print-root]; the sheets of both copies are inside it", () => {
    measure.mockReturnValue(metrics(16));
    const { container } = render(paper([invoice(16)]));
    const roots = container.querySelectorAll("[data-print-root]");
    expect(roots).toHaveLength(1);
    expect(roots[0].querySelectorAll('[data-testid="billing-sheet"]')).toHaveLength(4);
    // The shared stylesheet first and untouched, then this paper's own.
    const styles = [...container.querySelectorAll("style")].map((s) => s.textContent);
    expect(styles).toEqual([PAPER_PRINT_CSS, BILLING_PAPER_CSS]);
  });

  it("the measurer is hidden and out of both copies; it holds ALL the rows once and carries no test ids a test could mistake for the paper's", () => {
    render(paper([invoice(5)]));
    const m = document.querySelector('[data-testid="billing-measurer"]') as HTMLElement;
    expect(m).not.toBeNull();
    expect(m.getAttribute("aria-hidden")).toBe("true");
    expect(m.className).toContain("bn-measure");
    expect(m.closest('[data-testid^="billing-copy-"]')).toBeNull();
    expect(m.querySelectorAll("tbody tr.bn-row")).toHaveLength(5);
    expect(m.querySelectorAll("[data-testid]")).toHaveLength(0);
    expect(m.querySelector(".bn-sign")).toBeNull();
    // It is the last thing in the root, so the paper's own first sheet is the first in the document.
    expect(m.parentElement!.lastElementChild).toBe(m);
  });

  it("while it measures, the measurer takes no room and prints nothing: no height on screen, display: none in print", () => {
    expect(BILLING_PAPER_CSS).toMatch(/\.billing-paper \.bn-measure\s*\{[^}]*position:\s*absolute[^}]*height:\s*0[^}]*overflow:\s*hidden[^}]*visibility:\s*hidden/);
    const print = BILLING_PAPER_CSS.slice(BILLING_PAPER_CSS.indexOf("@media print"));
    expect(print).toMatch(/\.billing-paper \.bn-measure\s*\{[^}]*display:\s*none\s*!important/);
  });
});

describe("the screen: the original's sheets, each scaled to the column; the copy only prints", () => {
  it("every sheet of the original sits in a FitToWidth wrapper; the copy's sheets do not", () => {
    measure.mockReturnValue(metrics(12));
    render(paper([invoice(12)]));
    const fitted = (kind: "original" | "duplicate") => document.querySelectorAll(`[data-testid="billing-copy-${kind}"] [data-fit="outer"]`).length;
    expect(fitted("original")).toBe(2);
    expect(fitted("duplicate")).toBe(0);
    expect(BILLING_PAPER_CSS).toMatch(/\.bn-copy-2\s*\{[^}]*display:\s*none/);
  });

  it("printing takes the scale off again — a sheet is never printed scaled — for this paper only", () => {
    const print = BILLING_PAPER_CSS.slice(BILLING_PAPER_CSS.indexOf("@media print"));
    expect(print).toMatch(/\.billing-paper \[data-fit\][^{]*\{[^}]*transform:\s*none\s*!important/);
    expect(print).toMatch(/\.billing-paper \[data-fit\][^{]*\{[^}]*width:\s*auto\s*!important/);
    expect(print).toMatch(/\.billing-paper \[data-fit\][^{]*\{[^}]*height:\s*auto\s*!important/);
  });
});

describe("when it measures", () => {
  it("on mount (with the measurer), again when the data changes — and not when the parent merely renders again with the same data", () => {
    measure.mockReturnValue(metrics(2));
    const { rerender } = render(paper([invoice(2)]));
    expect(measure).toHaveBeenCalledTimes(1);
    expect(measure.mock.calls[0][0]).toBe(document.querySelector('[data-testid="billing-measurer"]'));
    rerender(paper([invoice(2)])); // new objects, same content
    expect(measure).toHaveBeenCalledTimes(1);
    measure.mockReturnValue(metrics(3));
    rerender(paper([invoice(3)]));
    expect(measure).toHaveBeenCalledTimes(2);
    expect(sheets("original")).toHaveLength(1);
  });

  it("a change in the data re-cuts the sheets: 12 rows → 2 sheets, 1 row → 1", () => {
    measure.mockReturnValue(metrics(12));
    const { rerender } = render(paper([invoice(12)]));
    expect(sheets("original")).toHaveLength(2);
    measure.mockReturnValue(metrics(1));
    rerender(paper([invoice(1)]));
    expect(sheets("original")).toHaveLength(1);
    expect(document.body.textContent).not.toContain("หน้าที่");
  });

  it("the browser's own print (Ctrl+P): `beforeprint` measures again, and stops listening when the paper goes", () => {
    measure.mockReturnValue(metrics(12));
    const { unmount } = render(paper([invoice(12)]));
    const before = measure.mock.calls.length;
    act(() => {
      window.dispatchEvent(new Event("beforeprint"));
    });
    expect(measure.mock.calls.length).toBe(before + 1);
    unmount();
    window.dispatchEvent(new Event("beforeprint"));
    expect(measure.mock.calls.length).toBe(before + 1);
  });
});

describe("prepareForPrint — what the print button calls before window.print()", () => {
  it("with the font already in (or no font API at all): measures at once, synchronously, and returns nothing to wait for", () => {
    const ref = createRef<BillingPaperHandle>();
    measure.mockReturnValue(metrics(12));
    render(paper([invoice(12)], {}, ref));
    const before = measure.mock.calls.length;
    const result = ref.current!.prepareForPrint();
    expect(result).toBeUndefined();
    expect(measure.mock.calls.length).toBe(before + 1);
  });

  it("with the font still loading: waits for it, THEN measures and commits the sheets, and only then resolves", async () => {
    let loaded!: () => void;
    const ready = new Promise<void>((r) => {
      loaded = r;
    });
    Object.defineProperty(document, "fonts", { configurable: true, value: { status: "loading", ready } });
    const ref = createRef<BillingPaperHandle>();
    render(paper([invoice(12)], {}, ref));
    expect(sheets("original")).toHaveLength(1);
    const before = measure.mock.calls.length;
    measure.mockReturnValue(metrics(12));
    let done = false;
    const pending = ref.current!.prepareForPrint();
    expect(pending).toBeInstanceOf(Promise);
    void (pending as Promise<void>).then(() => {
      done = true;
    });
    await Promise.resolve();
    expect(done).toBe(false);
    expect(measure.mock.calls.length).toBe(before); // not yet: the font is not in
    await act(async () => {
      (document as unknown as { fonts: { status: string } }).fonts.status = "loaded";
      loaded();
      await pending;
    });
    expect(done).toBe(true);
    expect(measure.mock.calls.length).toBeGreaterThan(before);
    expect(sheets("original")).toHaveLength(2); // the sheets are in the document by the time print() runs
  });

  it("measures again when the font arrives on its own (loadingdone): the sheets follow the real font", () => {
    const listeners: Record<string, () => void> = {};
    Object.defineProperty(document, "fonts", {
      configurable: true,
      value: {
        status: "loading",
        ready: new Promise(() => {}),
        addEventListener: (type: string, fn: () => void) => {
          listeners[type] = fn;
        },
        removeEventListener: (type: string) => {
          delete listeners[type];
        },
      },
    });
    render(paper([invoice(12)]));
    expect(sheets("original")).toHaveLength(1);
    measure.mockReturnValue(metrics(12));
    act(() => listeners.loadingdone?.());
    expect(sheets("original")).toHaveLength(2);
  });
});

describe("the sheet model's stylesheet", () => {
  const rule = (selector: string, css: string = BILLING_PAPER_CSS): string => {
    const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const m = css.match(new RegExp(`(?:^|[}\\s])${esc}\\s*\\{([^}]*)\\}`, "m"));
    if (!m) throw new Error(`no rule for ${selector}`);
    return m[1];
  };
  const print = BILLING_PAPER_CSS.slice(BILLING_PAPER_CSS.indexOf("@media print"));

  it("a sheet is 210 mm wide and a hair under 297 mm tall, clips what overflows (so it can never spill a blank page) and keeps the sample's 12.7 mm margin", () => {
    const s = rule(".billing-paper .bn-sheet");
    expect(s).toMatch(/position:\s*relative/);
    expect(s).toMatch(/width:\s*210mm/);
    expect(s).toMatch(new RegExp(`height:\\s*${BILLING_SHEET.heightMm}mm`));
    expect(s).toMatch(/overflow:\s*hidden/);
    expect(s).toMatch(/box-sizing:\s*border-box/);
    expect(s).toMatch(/padding:\s*12\.7mm 12\.7mm 0/);
  });

  it("the measuring copy of a sheet is as wide but as tall as its content (that is what is measured)", () => {
    expect(rule(".billing-paper .bn-measure .bn-sheet")).toMatch(/height:\s*auto/);
  });

  it("printed: each sheet ends its page, the very last one does not (no blank page after it); the copy is shown", () => {
    expect(rule(".billing-paper .bn-sheet", print)).toMatch(/break-after:\s*page/);
    expect(rule(".billing-paper .bn-copy-2 .bn-sheet:last-child", print)).toMatch(/break-after:\s*auto/);
    expect(rule(".billing-paper .bn-copy-2", print)).toMatch(/display:\s*block/);
    expect(rule(".billing-paper .bn-sheet", print)).toMatch(/box-shadow:\s*none/);
  });

  it("printed, the shared 10 mm padding of the print root is taken off for THIS paper only — the sheets are the page", () => {
    expect(print).toMatch(/\[data-print-root\]\.billing-paper\s*\{[^}]*padding:\s*0\s*!important/);
    expect(PAPER_PRINT_CSS).toMatch(/padding:\s*10mm !important/);
    expect(BILLING_PAPER_CSS).not.toContain(PAPER_PRINT_CSS.trim());
  });

  it("the signatures and the page number are pinned: from the sheet's top, at the sample's foot — the same on every sheet", () => {
    const sign = rule(".billing-paper .bn-sign");
    expect(sign).toMatch(/position:\s*absolute/);
    expect(sign).toMatch(new RegExp(`top:\\s*${BILLING_SHEET.signTopPx}px`));
    expect(sign).toMatch(/left:\s*12\.7mm/);
    expect(sign).toMatch(/right:\s*12\.7mm/);
    const no = rule(".billing-paper .bn-pageno");
    expect(no).toMatch(/position:\s*absolute/);
    expect(no).toMatch(new RegExp(`top:\\s*${BILLING_SHEET.pageNumberTopPx}px`));
    expect(no).toMatch(/left:\s*12\.7mm/);
  });

  it("the heading has no media query any more: a sheet is always the A4 layout (a phone scales it)", () => {
    expect(BILLING_PAPER_CSS).not.toMatch(/@media\s*\((min|max)-width/);
  });

  it("the stylesheet never says anything but the sheets' own about page boxes (the shared one has the @page)", () => {
    expect(BILLING_PAPER_CSS).not.toMatch(/@page/);
  });
});

// ── The owner, 2026-12-08: "ในเว็ปให้ขยายใบวางบิลให้ตัวใหญ่ขึ้นเพื่ออ่านง่ายๆหน่อย แต่ใน pdf เหมือนเดิม" ──
describe("on screen the paper grows to its column (bigger letters); printed, nothing changes", () => {
  const sizes = { sheetW: 800, sheetH: 1120, columnW: 1000 };
  class FakeResizeObserver {
    static all: FakeResizeObserver[] = [];
    constructor(private cb: ResizeObserverCallback) {
      FakeResizeObserver.all.push(this);
    }
    observe() {}
    unobserve() {}
    disconnect() {}
    fire() {
      this.cb([], this as unknown as ResizeObserver);
    }
  }
  const spies: { mockRestore: () => void }[] = [];
  beforeEach(() => {
    FakeResizeObserver.all = [];
    spies.push(
      vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function (this: HTMLElement) {
        return this.dataset.testid === "billing-sheet" ? sizes.sheetW : 0;
      }),
      vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) {
        return this.dataset.testid === "billing-sheet" ? sizes.sheetH : 0;
      }),
      vi.spyOn(Element.prototype, "clientWidth", "get").mockImplementation(function (this: Element) {
        return this.getAttribute("data-fit") === "probe" ? sizes.columnW : 0;
      }),
    );
    vi.stubGlobal("ResizeObserver", FakeResizeObserver);
  });
  afterEach(() => {
    spies.splice(0).forEach((s) => s.mockRestore());
    vi.unstubAllGlobals();
  });
  const inners = (kind: "original" | "duplicate") =>
    [...document.querySelectorAll<HTMLElement>(`[data-testid="billing-copy-${kind}"] [data-fit="inner"]`)];

  it("the paper is as wide as its column — no 210 mm cap — so its sheets have room to grow", () => {
    render(paper([invoice(1)]));
    expect(paperRoot().className).not.toMatch(/max-w-\[210mm\]/);
    expect(paperRoot().className).toMatch(/\bw-full\b/);
  });

  it(`each sheet of the original grows with the column, up to ${BILLING_SCREEN_MAX_SCALE}× — and still shrinks on a phone`, () => {
    expect(BILLING_SCREEN_MAX_SCALE).toBe(1.5);
    measure.mockReturnValue(metrics(16));
    sizes.columnW = 1000;
    render(paper([invoice(16)]));
    expect(inners("original")).toHaveLength(2);
    for (const el of inners("original")) expect(el.style.transform).toBe("scale(1.25)");
    sizes.columnW = 3000;
    act(() => FakeResizeObserver.all.forEach((o) => o.fire()));
    for (const el of inners("original")) expect(el.style.transform).toBe("scale(1.5)");
    sizes.columnW = 400;
    act(() => FakeResizeObserver.all.forEach((o) => o.fire()));
    for (const el of inners("original")) expect(el.style.transform).toBe("scale(0.5)");
    // The copy is for the printer alone: never wrapped, never scaled.
    expect(inners("duplicate")).toHaveLength(0);
  });

  it("printed, the paper is exactly as before: every scale and size the screen wrote is taken off, and the print root is the page's width", () => {
    const print = BILLING_PAPER_CSS.slice(BILLING_PAPER_CSS.indexOf("@media print"));
    expect(print).toMatch(/\.billing-paper \[data-fit\][^{]*\{[^}]*transform:\s*none\s*!important[^}]*width:\s*auto\s*!important[^}]*height:\s*auto\s*!important/);
    expect(PAPER_PRINT_CSS).toMatch(/\[data-print-root\]\s*\{[^}]*width:\s*100%[^}]*max-width:\s*none/);
  });
});

// ── The owner, 2026-12-08: "เพิ่มมุมล่างซ้ายของสำเนาเล็กน้อยเป็นสามเหลี่ยมสีม่วงของใบสำเนา" ──
describe("the copy's corner: a small purple triangle at the bottom left of every สำเนา sheet", () => {
  const corners = (el: ParentNode) => el.querySelectorAll('[data-testid="billing-copy-corner"]');
  const rule = (selector: string): string => {
    const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const m = BILLING_PAPER_CSS.match(new RegExp(`(?:^|[}\\s])${esc}\\s*\\{([^}]*)\\}`, "m"));
    if (!m) throw new Error(`no rule for ${selector}`);
    return m[1];
  };

  it("one on every sheet of the copy; none on the original, none in the measurer", () => {
    measure.mockReturnValue(metrics(16));
    render(paper([invoice(16)]));
    expect(sheets("duplicate")).toHaveLength(2);
    for (const s of sheets("duplicate")) expect(corners(s)).toHaveLength(1);
    for (const s of sheets("original")) expect(corners(s)).toHaveLength(0);
    expect(corners(document.querySelector('[data-testid="billing-measurer"]')!)).toHaveLength(0);
    expect(corners(document.querySelector('[data-testid="billing-copy-original"]')!)).toHaveLength(0);
  });

  it("a one-sheet copy has it too", () => {
    measure.mockReturnValue(metrics(1));
    render(paper([invoice(1)]));
    expect(sheets("duplicate")).toHaveLength(1);
    expect(corners(sheets("duplicate")[0])).toHaveLength(1);
  });

  it("is a right-angled triangle in the purple, the right angle in the corner — a mark, hidden from screen readers", () => {
    measure.mockReturnValue(metrics(1));
    render(paper([invoice(1)]));
    const svg = corners(sheets("duplicate")[0])[0] as SVGElement;
    expect(svg.tagName.toLowerCase()).toBe("svg");
    expect(svg.getAttribute("aria-hidden")).toBe("true");
    expect(svg.getAttribute("viewBox")).toBe("0 0 100 100");
    const poly = svg.querySelector("polygon")!;
    // (0,0) top left, (0,100) the corner — bottom left, (100,100) bottom right.
    expect(poly.getAttribute("points")).toBe("0,0 0,100 100,100");
    expect(poly.getAttribute("fill")).toBe(BILLING_PURPLE);
  });

  it("6 mm a side, 4 mm in from the paper's left and bottom edges (a printer prints it whole), inside the sheet, clear of 'หน้าที่ n/N'", () => {
    const { insetMm, sizeMm } = BILLING_SHEET.copyCorner;
    expect(insetMm).toBe(4);
    expect(sizeMm).toBe(6);
    const r = rule(".billing-paper .bn-copy-corner");
    expect(r).toMatch(/position:\s*absolute/);
    expect(r).toMatch(new RegExp(`left:\\s*${insetMm}mm`));
    const top = 297 - insetMm - sizeMm; // A4 is 297 mm; the sheet starts at the paper's top
    expect(r).toMatch(new RegExp(`top:\\s*${top}mm`));
    expect(r).toMatch(new RegExp(`width:\\s*${sizeMm}mm`));
    expect(r).toMatch(new RegExp(`height:\\s*${sizeMm}mm`));
    expect(top + sizeMm).toBeLessThanOrEqual(BILLING_SHEET.heightMm); // inside the sheet, which clips
    // The page number's line: from its top, one line of 15 px × 1.165, starting at the 12.7 mm margin.
    const mm = (px: number) => (px * 25.4) / 96;
    const lineTop = mm(BILLING_SHEET.pageNumberTopPx);
    const lineBottom = lineTop + mm(15 * 1.165);
    // The triangle's slanted side: x = inset + (y − top). Over the page number's line it stays left of the margin, with room.
    const reach = (y: number) => insetMm + Math.max(0, Math.min(sizeMm, y - top));
    expect(reach(lineBottom)).toBeLessThan(BILLING_SHEET.sideMarginMm - 0.5);
    expect(reach(lineTop)).toBeLessThan(BILLING_SHEET.sideMarginMm - 3);
    // Not crowding it either: the whole triangle ends a clear 2.5 mm before the margin
    // (8 mm a side ended 0.7 mm from "หน้าที่" — it read as touching the text).
    expect(insetMm + sizeMm).toBeLessThanOrEqual(BILLING_SHEET.sideMarginMm - 2.5);
    // And below everything the rows and the signatures may reach.
    expect(top).toBeGreaterThan(mm(BILLING_SHEET.bodyBottomPx));
  });
});
