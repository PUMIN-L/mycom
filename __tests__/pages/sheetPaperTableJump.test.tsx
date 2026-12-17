/**
 * What SheetPaper learned for the service job sheet's click-to-jump (step S.1) — two more additions to `SheetPaperJump`, each opt-in, for the
 * documents' CUSTOM TABLE (`table`, drawn by `DocsTable`: the job sheet's machine table, the receipt's list of documents):
 *
 *  - `tableHead`: a `data-jump` on the table's `<thead>`;
 *  - `tableRows`: a `data-jump` on each row's `<tr>`, looked up by `SheetPaperTableRow.key` — a document's row AND a detail row.
 *
 * Both are drawn on the REAL sheets only, never the measuring copy (as the items' `jump` is), and with no jump the markup is byte for byte what it
 * was. (The items' table has its own `items` / `rows`; they are guarded in accountingSheetPaper.test.tsx.)
 */
import { render, cleanup } from "@testing-library/react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import SheetPaper, { type SheetPaperJump, type SheetPaperProps, type SheetPaperTable } from "@/app/accounting/SheetPaper";
import { measureBillingPaper } from "@/app/accounting/billing-notes/measureBillingPaper";
import { billingPaperFigures, type PaperInvoiceIn } from "@/app/lib/accounting/billingPaperTotals";

// jsdom has no layout: without a measure the paper is one sheet.
vi.mock("@/app/accounting/billing-notes/measureBillingPaper", () => ({ measureBillingPaper: vi.fn(() => null) }));
const measure = vi.mocked(measureBillingPaper);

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

/** A table with two documents' rows and a detail row between them. */
const TABLE: SheetPaperTable = {
  className: "bn-docs",
  columns: [
    { label: "ลำดับ", width: 20, headAlign: "center", cellAlign: "center" },
    { label: "ชื่อเครื่อง", width: 50, headAlign: "left", cellAlign: "left" },
    { label: "หมายเลขเครื่อง", width: 30, headAlign: "center", cellAlign: "center" },
  ],
  rows: [
    { key: "m0", cells: ["1", "เครื่องชั่ง 1", "SN-1"], ruleAfter: false },
    { key: "d0", detail: "หมายเหตุของเครื่อง 1", ruleAfter: true },
    { key: "m1", cells: ["2", "เครื่องชั่ง 2", "SN-2"], ruleAfter: true },
  ],
};

const props = (over: Partial<SheetPaperProps> = {}): SheetPaperProps => ({
  idPrefix: "job",
  accent: "#462279",
  title: "ใบบันทึกงานบริการ",
  copyWords: null,
  single: true,
  details: [{ label: "เลขที่", value: "JOB171226-01" }],
  seller: SELLER,
  buyer: { name: "บริษัท ทดสอบ จำกัด", address: "", taxId: "", branch: "" },
  figures: billingPaperFigures([INVOICE], 0),
  table: TABLE,
  totals: false,
  note: "",
  signatures: [{ party: "ในนาม บริษัท ทดสอบ จำกัด", role: "ผู้รับบริการ" }],
  voided: false,
  ...over,
});

beforeEach(() => measure.mockReturnValue(null));
afterEach(cleanup);

const sheet = () => document.querySelector('[data-testid="job-copy-original"] [data-testid="job-sheet"]') as HTMLElement;
const measurer = () => document.querySelector('[data-testid="job-measurer"]') as HTMLElement;
const thead = (root: ParentNode = sheet()) => root.querySelector("thead") as HTMLElement;
const bodyRows = (root: ParentNode = sheet()) => [...root.querySelectorAll("tbody tr")] as HTMLElement[];
const jumpOf = (el: Element) => el.getAttribute("data-jump");
const html = (p: SheetPaperProps) => {
  cleanup();
  return render(<SheetPaper {...props(p)} />).container.innerHTML;
};

const JUMP: SheetPaperJump = { tableHead: "machines", tableRows: { m0: "machine:eq-1", d0: "machine:eq-1", m1: "machine:eq-2" } };

describe("SheetPaper — `jump.tableHead`", () => {
  it("puts a data-jump on the custom table's <thead> — and on nothing inside it", () => {
    render(<SheetPaper {...props({ jump: JUMP })} />);
    expect(jumpOf(thead())).toBe("machines");
    expect(thead().querySelectorAll("[data-jump]")).toHaveLength(0);
    // The table itself is no region.
    expect(sheet().querySelector("table")!.hasAttribute("data-jump")).toBe(false);
  });

  it("a click on a heading cell finds the head's target through closest()", () => {
    render(<SheetPaper {...props({ jump: JUMP })} />);
    expect(thead().querySelector("th")!.closest("[data-jump]")?.getAttribute("data-jump")).toBe("machines");
  });

  it("`tableHead` alone: the head leads and the rows carry nothing", () => {
    render(<SheetPaper {...props({ jump: { tableHead: "machines" } })} />);
    expect(jumpOf(thead())).toBe("machines");
    expect(bodyRows().map((r) => r.hasAttribute("data-jump"))).toEqual([false, false, false]);
  });
});

describe("SheetPaper — `jump.tableRows`", () => {
  it("puts a data-jump on each row's <tr>, looked up by its key — a document's row AND a detail row", () => {
    render(<SheetPaper {...props({ jump: JUMP })} />);
    expect(bodyRows()).toHaveLength(3);
    expect(bodyRows().map(jumpOf)).toEqual(["machine:eq-1", "machine:eq-1", "machine:eq-2"]);
    // The document's rows are `bn-docrow`, the detail row `bn-detailrow`.
    expect(bodyRows().map((r) => r.className.split(" ")[0])).toEqual(["bn-docrow", "bn-detailrow", "bn-docrow"]);
  });

  it("a click on a cell of a row finds that row's target", () => {
    render(<SheetPaper {...props({ jump: JUMP })} />);
    expect(bodyRows()[2].querySelector("td")!.closest("[data-jump]")?.getAttribute("data-jump")).toBe("machine:eq-2");
  });

  it("a row whose key is not in the map carries none — and so does a key only the object's prototype has", () => {
    const table: SheetPaperTable = {
      ...TABLE,
      rows: [
        { key: "m0", cells: ["1", "เครื่องชั่ง 1", "SN-1"], ruleAfter: true },
        { key: "unlisted", cells: ["2", "เครื่องชั่ง 2", "SN-2"], ruleAfter: true },
        { key: "constructor", cells: ["3", "เครื่องชั่ง 3", "SN-3"], ruleAfter: true },
        { key: "toString", detail: "รายละเอียด", ruleAfter: true },
      ],
    };
    render(<SheetPaper {...props({ table, jump: { tableRows: { m0: "machine:eq-1" } } })} />);
    expect(bodyRows().map((r) => r.getAttribute("data-jump"))).toEqual(["machine:eq-1", null, null, null]);
  });

  it("`tableRows` alone: the rows lead and the head carries nothing", () => {
    render(<SheetPaper {...props({ jump: { tableRows: { m0: "a" } } })} />);
    expect(thead().hasAttribute("data-jump")).toBe(false);
    expect(bodyRows().map((r) => r.getAttribute("data-jump"))).toEqual(["a", null, null]);
  });

  it("an empty map carries none", () => {
    render(<SheetPaper {...props({ jump: { tableHead: "machines", tableRows: {} } })} />);
    expect(bodyRows().some((r) => r.hasAttribute("data-jump"))).toBe(false);
  });
});

describe("SheetPaper — with no table jump the markup is what it was", () => {
  it("no jump at all: no data-jump anywhere in the paper", () => {
    const { container } = render(<SheetPaper {...props()} />);
    expect(container.querySelectorAll("[data-jump]")).toHaveLength(0);
    expect(container.innerHTML).not.toContain("data-jump");
  });

  it("a jump that names nothing of the table leaves the markup byte for byte what it is without one", () => {
    const plain = html(props());
    expect(html(props({ jump: {} }))).toBe(plain);
    expect(html(props({ jump: { tableRows: {} } }))).toBe(plain);
    expect(html(props({ jump: { tableHead: undefined, tableRows: { unknown: "x" } } }))).toBe(plain);
    // A jump for other parts (the customer's block) is not about the table.
    expect(html(props({ jump: { buyer: "customer" } })).replace(/ data-jump="[^"]*"/g, "")).toBe(plain);
  });

  it("the table jump adds data-jump and nothing else", () => {
    const withJump = html(props({ jump: JUMP }));
    expect(withJump).toContain('data-jump="machines"');
    expect(withJump.replace(/ data-jump="[^"]*"/g, "")).toBe(html(props()));
  });

  it("the items' table (no `table`) ignores `tableHead` and `tableRows`: only `items` and `rows` lead it", () => {
    render(<SheetPaper {...props({ table: undefined, jump: { items: "items", tableHead: "machines", tableRows: { m0: "x" } } })} />);
    expect(jumpOf(thead())).toBe("items");
    expect(bodyRows().some((r) => r.getAttribute("data-jump") === "x")).toBe(false);
  });
});

describe("SheetPaper — the measuring copy never carries a table jump", () => {
  it("nothing in the measuring copy has a data-jump, while the sheet's head and rows do", () => {
    render(<SheetPaper {...props({ jump: JUMP })} />);
    expect(measurer()).not.toBeNull();
    expect(measurer().querySelectorAll("[data-jump]")).toHaveLength(0);
    expect(measurer().innerHTML).not.toContain("data-jump");
    // The copy still has the head and the rows themselves (that is what it measures).
    expect(thead(measurer())).not.toBeNull();
    expect(bodyRows(measurer())).toHaveLength(3);
    expect(sheet().querySelectorAll("[data-jump]").length).toBe(4);
  });
});

describe("SheetPaper — a table split over sheets", () => {
  // What the real measurer would report for 18 rows: a sheet holds nine, so the paper is dealt over several sheets, the heading repeated.
  const many: SheetPaperTable = {
    ...TABLE,
    rows: Array.from({ length: 18 }, (_, i) => ({ key: `m${i}`, cells: [String(i + 1), `เครื่อง ${i + 1}`, `SN-${i + 1}`], ruleAfter: true })),
  };
  const tableRows: Record<string, string> = Object.fromEntries(many.rows.map((r, i) => [r.key, `machine:eq-${i + 1}`]));

  it("the head repeats on every sheet with its jump, and each row keeps its own", () => {
    measure.mockReturnValue({ bodyTop: 319.4, tableHead: 24, units: Array<number>(18).fill(75), totals: 0, note: 130 });
    render(<SheetPaper {...props({ table: many, ruledNote: { label: "รายละเอียด", lines: 3 }, closingWithLastRow: true, jump: { tableHead: "machines", tableRows } })} />);
    const sheets = [...document.querySelectorAll<HTMLElement>('[data-testid="job-copy-original"] [data-testid="job-sheet"]')];
    expect(sheets.length).toBeGreaterThan(1);
    for (const s of sheets) expect(jumpOf(thead(s))).toBe("machines");
    const all = sheets.flatMap((s) => bodyRows(s).map(jumpOf));
    expect(all).toEqual(Array.from({ length: 18 }, (_, i) => `machine:eq-${i + 1}`));
  });
});

describe("SheetPaper — the table jump is not part of what is measured", () => {
  it("new targets do not measure again", () => {
    const { rerender } = render(<SheetPaper {...props({ jump: JUMP })} />);
    const before = measure.mock.calls.length;
    rerender(<SheetPaper {...props({ jump: { tableHead: "other", tableRows: { m0: "a", d0: "b", m1: "c" } } })} />);
    expect(measure.mock.calls.length).toBe(before);
    expect(jumpOf(thead())).toBe("other");
    expect(bodyRows().map(jumpOf)).toEqual(["a", "b", "c"]);
  });
});
