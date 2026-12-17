/**
 * What SheetPaper learned for the purchase order's click-to-jump (step P.1) — three additions to `SheetPaperJump`, each opt-in:
 *
 *  - `detailsAfter`: the rows UNDER the ruled box, by their place, on the label (`dt`) AND the value (`dd`), as `details` does for the box;
 *  - `signatures` now also applies to the ONE-block and TWO-block feet: the block's outer `div` carries the `data-jump` (it used to be the
 *    three-block foot only);
 *  - `signatureDates`: on the one- and two-block feet, the DATE box (the second `.bn-sig-box` of the block's pair) carries its own — so a click
 *    on the date box finds it first through `closest()`, and the rest of the block finds the block's own. The three-block foot ignores it.
 *
 * With no `jump` (every accounting paper) the markup is byte for byte what it was, and the measuring copy never carries a `data-jump`.
 * (The three-block foot's own jump is guarded in accountingSheetPaper.test.tsx.)
 */
import { render, cleanup } from "@testing-library/react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import SheetPaper, { type SheetPaperJump, type SheetPaperProps } from "@/app/accounting/SheetPaper";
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
const SIGNATURE = "https://res.cloudinary.com/demo/image/upload/v1700000000/samples/mycom/signatures/somsri.png";

const TWO: SheetPaperProps["signatures"] = [
  { party: "ในนาม บริษัท ซัพพลาย จำกัด", role: "ผู้ขาย" },
  { party: "ในนาม บริษัท โปรฟิน แล็บสเกล จำกัด", role: "ผู้อนุมัติ" },
];
const ONE: SheetPaperProps["signatures"] = [{ party: "ในนาม ลูกค้า", role: "ผู้รับบริการ" }];
const THREE: SheetPaperProps["signatures"] = [
  { party: "ในนาม ลูกค้า", role: "ผู้สั่งซื้อสินค้า" },
  { party: "", role: "ผู้เสนอราคา" },
  { party: "ในนาม บริษัท เรา", role: "ผู้อนุมัติ" },
];

const props = (over: Partial<SheetPaperProps> = {}): SheetPaperProps => ({
  idPrefix: "po",
  accent: "#E72168",
  title: "ใบสั่งซื้อ",
  copyWords: null,
  single: true,
  details: [
    { label: "เลขที่", value: "PO071226-22" },
    { label: "วันที่", value: "07/12/2026" },
  ],
  detailsAfter: [
    { label: "ผู้ติดต่อ", value: "คุณสมใจ" },
    { label: "เบอร์โทร", value: "081-234-5678" },
    { label: "อีเมล", value: "somjai@supply.co.th" },
  ],
  seller: SELLER,
  buyer: { name: "บริษัท ซัพพลาย จำกัด", address: "157,159 ซอยเอกชัย 85", taxId: "0105551132071", branch: "" },
  figures: billingPaperFigures([INVOICE], 0),
  note: "",
  signatures: TWO,
  voided: false,
  ...over,
});

beforeEach(() => measure.mockReturnValue(null));
afterEach(cleanup);

const sheet = () => document.querySelector('[data-testid="po-copy-original"] [data-testid="po-sheet"]') as HTMLElement;
const measurer = () => document.querySelector('[data-testid="po-measurer"]') as HTMLElement;
const foot = () => document.querySelector('[data-testid="po-signatures"]') as HTMLElement;
const blocks = () => [...foot().children] as HTMLElement[];
/** The two boxes of a block's pair: [sign box, date box]. */
const boxes = (block: HTMLElement) => [...block.querySelectorAll(".bn-sig-pair > .bn-sig-box")] as HTMLElement[];
const jumpOf = (el: Element) => el.getAttribute("data-jump");
const html = (p: SheetPaperProps) => {
  cleanup();
  return render(<SheetPaper {...p} />).container.innerHTML;
};

describe("SheetPaper — the two-block foot's jump", () => {
  const JUMP: SheetPaperJump = { signatures: ["supplier", "approver"], signatureDates: [undefined, "approvedDate"] };

  it("`signatures` puts a data-jump on each block's outer div, by place (the supplier's left, ours right)", () => {
    render(<SheetPaper {...props({ jump: JUMP })} />);
    expect(blocks()).toHaveLength(2);
    expect(blocks().map(jumpOf)).toEqual(["supplier", "approver"]);
    // The row that holds the blocks is no region.
    expect(foot().hasAttribute("data-jump")).toBe(false);
  });

  it("`signatureDates` puts a data-jump on the DATE box (the second box of the pair) of the block it names — and only there", () => {
    render(<SheetPaper {...props({ jump: JUMP })} />);
    const [left, right] = blocks();
    expect(boxes(left)).toHaveLength(2);
    expect(boxes(left).map((b) => b.hasAttribute("data-jump"))).toEqual([false, false]);
    expect(boxes(right).map((b) => b.getAttribute("data-jump"))).toEqual([null, "approvedDate"]);
  });

  it("a click on the date box finds the date's value first through closest(); the rest of the block finds the block's", () => {
    render(<SheetPaper {...props({ jump: JUMP })} />);
    const [left, right] = blocks();
    const [signBox, dateBox] = boxes(right);
    expect(dateBox.closest("[data-jump]")?.getAttribute("data-jump")).toBe("approvedDate");
    expect(dateBox.querySelector(".bn-sig-line")?.closest("[data-jump]")?.getAttribute("data-jump")).toBe("approvedDate");
    expect(signBox.querySelector(".bn-sig-line")?.closest("[data-jump]")?.getAttribute("data-jump")).toBe("approver");
    expect(right.querySelector("p")?.closest("[data-jump]")?.getAttribute("data-jump")).toBe("approver");
    // The supplier's date box has no value of its own, so it falls back to its block's.
    expect(boxes(left)[1].closest("[data-jump]")?.getAttribute("data-jump")).toBe("supplier");
  });

  it("a signature picture and a written date on the block change nothing about where they lead", () => {
    render(
      <SheetPaper
        {...props({
          jump: JUMP,
          signatures: [TWO[0], { ...TWO[1], imageUrl: SIGNATURE, dateText: "17/12/2026" }],
        })}
      />,
    );
    const right = blocks()[1];
    expect(jumpOf(right)).toBe("approver");
    expect(right.querySelector("img[data-bn-signature]")?.closest("[data-jump]")).toBe(right);
    const date = boxes(right)[1];
    expect(jumpOf(date)).toBe("approvedDate");
    expect(date.classList.contains("bn-sig-signed")).toBe(true);
    expect(date.querySelector(".bn-sig-when")?.textContent).toBe("17/12/2026");
    expect(date.querySelector(".bn-sig-when")?.closest("[data-jump]")).toBe(date);
  });

  it("only `signatures` given: the blocks lead and the date boxes carry nothing", () => {
    render(<SheetPaper {...props({ jump: { signatures: ["supplier", "approver"] } })} />);
    expect(blocks().map(jumpOf)).toEqual(["supplier", "approver"]);
    expect(foot().querySelectorAll(".bn-sig-box[data-jump]")).toHaveLength(0);
  });

  it("only `signatureDates` given: the date box leads and the blocks carry nothing", () => {
    render(<SheetPaper {...props({ jump: { signatureDates: [undefined, "approvedDate"] } })} />);
    expect(blocks().map((b) => b.hasAttribute("data-jump"))).toEqual([false, false]);
    expect(foot().querySelectorAll("[data-jump]")).toHaveLength(1);
    expect(jumpOf(boxes(blocks()[1])[1])).toBe("approvedDate");
  });

  it("fewer entries than blocks: the blocks past the list carry none; an `undefined` entry carries none", () => {
    render(<SheetPaper {...props({ jump: { signatures: ["supplier"], signatureDates: [] } })} />);
    expect(blocks().map((b) => b.getAttribute("data-jump"))).toEqual(["supplier", null]);
    expect(foot().querySelectorAll(".bn-sig-box[data-jump]")).toHaveLength(0);
    cleanup();
    render(<SheetPaper {...props({ jump: { signatures: [undefined, "approver"], signatureDates: [undefined, undefined] } })} />);
    expect(blocks().map((b) => b.getAttribute("data-jump"))).toEqual([null, "approver"]);
  });

  it("with NO jump at all: no data-jump anywhere in the paper — the sheets and the measuring copy", () => {
    const { container } = render(<SheetPaper {...props()} />);
    expect(container.querySelectorAll("[data-jump]")).toHaveLength(0);
    expect(container.innerHTML).not.toContain("data-jump");
  });

  it("a jump that names nothing (empty, or `undefined` entries) leaves the markup byte for byte what it is without one", () => {
    const plain = html(props());
    expect(html(props({ jump: {} }))).toBe(plain);
    expect(html(props({ jump: { signatures: [undefined, undefined], signatureDates: [undefined, undefined] } }))).toBe(plain);
    expect(html(props({ jump: { signatures: [], signatureDates: [] } }))).toBe(plain);
  });

  it("the two-block foot's markup apart from the attributes is what it was: the jump adds data-jump and nothing else", () => {
    const withJump = html(props({ jump: JUMP }));
    const stripped = withJump.replace(/ data-jump="[^"]*"/g, "");
    expect(stripped).toBe(html(props()));
  });

  it("the jump is not part of what is measured: new targets do not measure again", () => {
    const { rerender } = render(<SheetPaper {...props({ jump: JUMP })} />);
    const before = measure.mock.calls.length;
    rerender(<SheetPaper {...props({ jump: { signatures: ["a", "b"], signatureDates: ["c", "d"] } })} />);
    expect(measure.mock.calls.length).toBe(before);
    expect(blocks().map(jumpOf)).toEqual(["a", "b"]);
    expect(boxes(blocks()[0])[1].getAttribute("data-jump")).toBe("c");
    expect(boxes(blocks()[1])[1].getAttribute("data-jump")).toBe("d");
  });
});

describe("SheetPaper — the one-block foot's jump", () => {
  it("`signatures[0]` puts a data-jump on the sole block's outer div (flush right, `bn-sig-right`)", () => {
    render(<SheetPaper {...props({ signatures: ONE, jump: { signatures: ["customer"] } })} />);
    expect(blocks()).toHaveLength(1);
    expect(blocks()[0].classList.contains("bn-sig-right")).toBe(true);
    expect(jumpOf(blocks()[0])).toBe("customer");
  });

  it("`signatureDates[0]` puts a data-jump on that block's date box", () => {
    render(<SheetPaper {...props({ signatures: ONE, jump: { signatures: ["customer"], signatureDates: ["when"] } })} />);
    const [signBox, dateBox] = boxes(blocks()[0]);
    expect(signBox.hasAttribute("data-jump")).toBe(false);
    expect(jumpOf(dateBox)).toBe("when");
    expect(dateBox.querySelector(".bn-sig-line")?.closest("[data-jump]")).toBe(dateBox);
    expect(signBox.querySelector(".bn-sig-line")?.closest("[data-jump]")).toBe(blocks()[0]);
  });

  it("an entry past the first has no block to land on: nothing else carries it", () => {
    render(<SheetPaper {...props({ signatures: ONE, jump: { signatures: [undefined, "second"], signatureDates: [undefined, "second"] } })} />);
    expect(foot().querySelectorAll("[data-jump]")).toHaveLength(0);
  });

  it("with no jump the one-block foot has no data-jump, and an empty jump is the same markup", () => {
    const plain = html(props({ signatures: ONE }));
    expect(plain).not.toContain("data-jump");
    expect(html(props({ signatures: ONE, jump: {} }))).toBe(plain);
  });

  it("the jump adds data-jump and nothing else to the one-block foot", () => {
    const withJump = html(props({ signatures: ONE, jump: { signatures: ["customer"], signatureDates: ["when"] } }));
    expect(withJump.replace(/ data-jump="[^"]*"/g, "")).toBe(html(props({ signatures: ONE })));
  });
});

describe("SheetPaper — the three-block foot and `signatureDates`", () => {
  it("the three-block foot ignores `signatureDates`: the date boxes never carry one, the blocks still lead", () => {
    render(<SheetPaper {...props({ signatures: THREE, jump: { signatures: ["customer", "seller", "seller"], signatureDates: ["a", "b", "c"] } })} />);
    expect(blocks().map(jumpOf)).toEqual(["customer", "seller", "seller"]);
    expect(foot().querySelectorAll(".bn-sig-box[data-jump]")).toHaveLength(0);
    expect(foot().querySelectorAll("[data-jump]")).toHaveLength(3);
  });

  it("with `signatureDates` alone, the three-block foot carries nothing at all", () => {
    render(<SheetPaper {...props({ signatures: THREE, jump: { signatureDates: ["a", "b", "c"] } })} />);
    expect(foot().querySelectorAll("[data-jump]")).toHaveLength(0);
  });
});

describe("SheetPaper — `jump.detailsAfter`: the rows under the ruled box", () => {
  /** The rows of the dl under the box: [dt's jump, dd's jump] each. */
  const afterPairs = () => {
    const dl = sheet().querySelector("dl.bn-details-after") as HTMLElement;
    return [...dl.querySelectorAll("dt")].map((dt) => [jumpOf(dt), jumpOf(dt.nextElementSibling as Element)]);
  };

  it("each row carries its target on the label (dt) AND on the value (dd), by its place", () => {
    render(<SheetPaper {...props({ jump: { detailsAfter: ["supplierContact", "supplierPhone", "supplierEmail"] } })} />);
    expect(afterPairs()).toEqual([
      ["supplierContact", "supplierContact"],
      ["supplierPhone", "supplierPhone"],
      ["supplierEmail", "supplierEmail"],
    ]);
  });

  it("an `undefined` entry carries none; the entries past the rows are ignored; fewer entries than rows leave the rest without", () => {
    render(<SheetPaper {...props({ jump: { detailsAfter: [undefined, "supplierPhone"] } })} />);
    expect(afterPairs()).toEqual([
      [null, null],
      ["supplierPhone", "supplierPhone"],
      [null, null],
    ]);
    cleanup();
    render(<SheetPaper {...props({ detailsAfter: [{ label: "ผู้ติดต่อ", value: "คุณสมใจ" }], jump: { detailsAfter: ["a", "b", "c", "d"] } })} />);
    expect(afterPairs()).toEqual([["a", "a"]]);
  });

  it("the dl itself carries nothing, and the box above is not touched by it", () => {
    render(<SheetPaper {...props({ jump: { detailsAfter: ["x", "y", "z"] } })} />);
    const after = sheet().querySelector("dl.bn-details-after") as HTMLElement;
    expect(after.hasAttribute("data-jump")).toBe(false);
    expect((sheet().querySelector("dl.bn-details") as HTMLElement).querySelectorAll("[data-jump]")).toHaveLength(0);
  });

  it("`details` and `detailsAfter` work side by side, each on its own box", () => {
    render(<SheetPaper {...props({ jump: { details: ["docNo", "docDate"], detailsAfter: ["supplierContact", "supplierPhone", "supplierEmail"] } })} />);
    const box = sheet().querySelector("dl.bn-details") as HTMLElement;
    expect([...box.querySelectorAll("dt, dd")].map(jumpOf)).toEqual(["docNo", "docNo", "docDate", "docDate"]);
    expect(afterPairs().map((p) => p[0])).toEqual(["supplierContact", "supplierPhone", "supplierEmail"]);
  });

  it("with no `detailsAfter` in the jump the rows under the box carry nothing (whatever `details` says)", () => {
    render(<SheetPaper {...props({ jump: { details: ["a", "b", "c", "d", "e"] } })} />);
    expect(afterPairs()).toEqual([
      [null, null],
      [null, null],
      [null, null],
    ]);
  });

  it("a paper with no rows under the box has no second dl, jump or not", () => {
    render(<SheetPaper {...props({ detailsAfter: [], jump: { detailsAfter: ["a"] } })} />);
    expect(sheet().querySelector("dl.bn-details-after")).toBeNull();
  });

  it("a jump with no `detailsAfter` leaves the markup of the rows exactly what it was", () => {
    const plain = html(props());
    expect(html(props({ jump: { detailsAfter: [] } }))).toBe(plain);
    expect(html(props({ jump: { detailsAfter: [undefined, undefined, undefined] } }))).toBe(plain);
  });
});

describe("SheetPaper — the measuring copy never carries a jump", () => {
  it("every part named, on every foot: nothing in the measuring copy has a data-jump (while the sheets have)", () => {
    const FULL: SheetPaperJump = {
      buyer: "supplier",
      details: ["docNo", "docDate"],
      detailsAfter: ["supplierContact", "supplierPhone", "supplierEmail"],
      items: "items",
      rows: { 1: "item:a" },
      totals: "totals",
      note: "note",
      signatures: ["supplier", "approver", "third"],
      signatureDates: [undefined, "approvedDate", "third-date"],
    };
    for (const signatures of [ONE, TWO, THREE]) {
      cleanup();
      const { container } = render(<SheetPaper {...props({ signatures, note: "ส่งของตอนเช้า", jump: FULL })} />);
      expect(measurer(), `${signatures.length} blocks`).not.toBeNull();
      expect(measurer().querySelectorAll("[data-jump]"), `${signatures.length} blocks`).toHaveLength(0);
      expect(measurer().innerHTML).not.toContain("data-jump");
      expect(sheet().querySelectorAll("[data-jump]").length).toBeGreaterThan(8);
      expect(container.querySelector('[data-testid="po-signatures"] [data-jump]')).not.toBeNull();
    }
  });
});
