/**
 * The quotation's paper (app/quotation/QuotationPaper.tsx) — the owner's ORANGE FlowAccount quotation sample (2026-12-11,
 * accent #f49739) on the shared A4 SheetPaper: ONE paper (`single`, no ต้นฉบับ / สำเนา), the accent triangle at the top right,
 * the title in the large size, everything in Thai (no "QUOTATION", no English company name), each item with its description and
 * its picture, the quotation's own arithmetic in the totals, "ไม่หัก" in every withholding cell, หมายเหตุ and the two signatures.
 *
 * Built in step 4.2 and not yet on the page (step 4.3 puts it there), so it is rendered here directly. The sheet machinery itself
 * (measuring, pagination, the options) is guarded in accountingSheetPaper.test.tsx; the parts the paper is made of in quotePaper.test.ts.
 */
import { createRef, type Ref } from "react";
import { render, within, cleanup } from "@testing-library/react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import QuotationPaper from "@/app/quotation/QuotationPaper";
import type { SheetPaperHandle } from "@/app/accounting/SheetPaper";
import type { QuoteItem, QuoteState } from "@/app/quotation/quoteTypes";
import { measureBillingPaper } from "@/app/accounting/billing-notes/measureBillingPaper";
import { BILLING_PAPER_CSS, QUOTATION_ORANGE, INVOICE_BLUE, CREDIT_NOTE_NAVY, BILLING_PURPLE, RECEIPT_GREEN } from "@/app/accounting/billing-notes/billingPaperStyle";
import { PAPER_PRINT_CSS } from "@/app/accounting/paperPrint";
import { bahtText } from "@/app/lib/bahtText";

// jsdom has no layout: without a measure the paper is one sheet.
vi.mock("@/app/accounting/billing-notes/measureBillingPaper", () => ({ measureBillingPaper: vi.fn(() => null) }));
const measure = vi.mocked(measureBillingPaper);

const ORANGE = "#f49739";
const ORANGE_RGB = "rgb(244, 151, 57)";
const PIC = "https://res.cloudinary.com/demo/image/upload/v1/q/line.jpg";

const item = (over: Partial<QuoteItem> = {}): QuoteItem => ({
  id: "i1",
  name: "เครื่องชั่ง",
  description: "",
  imageUrl: "",
  imageUploaded: false,
  qty: 1,
  unit: "เครื่อง",
  unitPrice: 1000,
  ...over,
});

/** 2,950.00 over two lines (one with a description and a picture, one with a line discount), 10 % off the bill, 7 % VAT: 2,840.85 in all. */
const QUOTE: QuoteState = {
  id: "q1",
  docNo: "QT071226-22",
  docDate: "2026-12-07",
  validDays: 30,
  creditDays: 15,
  sellerName: "คุณวิชัย ยอดขาย",
  sellerPhone: "0861111111",
  sellerEmail: "wichai@profinlab.co.th",
  companyPhone: "062-012-9895",
  companyEmail: "sales@profinlab.co.th",
  companyTaxId: "0-1255-69024-42-4",
  customerContact: "คุณสมใจ ใจดี",
  customerCompany: "บริษัท ทดสอบ จำกัด",
  customerAddress: "99/9 อาคารเอ ชั้น 5",
  customerPhone: "0812345678",
  customerEmail: "somjai@test.co.th",
  items: [
    item({ id: "a", name: "เครื่อง Thickness", description: "ความละเอียด 0.001\nแบตเตอรี่ในตัว", imageUrl: PIC, qty: 1, unitPrice: 2000 }),
    item({ id: "b", name: "ชุดอุปกรณ์", qty: 2, unitPrice: 500, discount: 50 }),
  ],
  discount: 10,
  discountType: "percent",
  vatEnabled: true,
  totalsVersion: 2,
  conditions: [{ id: "c1", label: "เงื่อนไขชำระเงิน", value: "ชำระเงิน 100% ก่อนส่งมอบสินค้า" }],
  note: "ราคานี้ไม่รวมค่าขนส่ง",
};

const paper = (over: Partial<QuoteState> = {}, props: { printable?: boolean; ref?: Ref<SheetPaperHandle> } = {}) => (
  <QuotationPaper quote={{ ...QUOTE, ...over }} {...props} />
);

beforeEach(() => measure.mockReturnValue(null));
afterEach(cleanup);

const root = () => document.querySelector('[data-testid="quotation-paper"]') as HTMLElement;
const original = () => within(document.querySelector('[data-testid="quotation-copy-original"]') as HTMLElement);
const sheet = () => document.querySelector('[data-testid="quotation-copy-original"] [data-testid="quotation-sheet"]') as HTMLElement;
const detailsBox = () => {
  const dl = sheet().querySelector(".bn-details") as HTMLElement;
  return [...dl.querySelectorAll("dt")].map((dt) => [dt.textContent, dt.nextElementSibling!.textContent]);
};
const totalRows = () => [...sheet().querySelectorAll<HTMLElement>('[data-testid="quotation-paper-totals"] [data-row]')];
const amountOf = (key: string) => totalRows().find((r) => r.getAttribute("data-row") === key)?.querySelector("[data-amount]")?.textContent ?? null;

describe("one paper in the orange", () => {
  it("is the print root, ONE paper: bn-single, an original and no copy at all; every test id is quotation-…", () => {
    const { container } = render(paper());
    expect(root().hasAttribute("data-print-root")).toBe(true);
    expect(root().classList.contains("bn-single")).toBe(true);
    expect(container.querySelector('[data-testid="quotation-copy-original"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="quotation-copy-duplicate"]')).toBeNull();
    expect(container.querySelector(".bn-copy-2")).toBeNull();
    expect(container.querySelector('[data-testid="quotation-copy-corner"]')).toBeNull();
    expect(container.querySelector('[data-testid="quotation-measurer"]')).not.toBeNull();
    expect(container.querySelectorAll('[data-testid="quotation-sheet"]')).toHaveLength(1);
    expect(container.querySelector('[data-testid^="invoice-"], [data-testid^="billing-"], [data-testid^="credit-"]')).toBeNull();
    // The print root keeps both stylesheets, so the page's print button prints just the paper.
    expect([...container.querySelectorAll("style")].map((s) => s.textContent)).toEqual([PAPER_PRINT_CSS, BILLING_PAPER_CSS]);
  });

  it("has no word under the title (no ต้นฉบับ / สำเนา)", () => {
    const { container } = render(paper());
    expect(container.querySelector('[data-testid="quotation-copy-label"]')).toBeNull();
    expect(container.textContent).not.toMatch(/ต้นฉบับ|สำเนา/);
  });

  it("the colour is the sample's #f49739 — one constant, none of the other papers'", () => {
    expect(QUOTATION_ORANGE).toBe(ORANGE);
    for (const other of [INVOICE_BLUE, CREDIT_NOTE_NAVY, BILLING_PURPLE, RECEIPT_GREEN]) expect(QUOTATION_ORANGE).not.toBe(other);
  });

  it("the title ใบเสนอราคา is in the LARGE size and in the orange", () => {
    render(paper());
    const title = original().getByText("ใบเสนอราคา", { selector: ".bn-title" });
    expect(title.className).not.toContain("bn-title-small");
    expect(title).toHaveStyle({ color: ORANGE_RGB });
  });

  it("the top corner is filled with the orange (and there is exactly one on the one sheet)", () => {
    const { container } = render(paper());
    const corners = container.querySelectorAll('[data-testid="quotation-top-corner"]');
    expect(corners).toHaveLength(1);
    expect(sheet().contains(corners[0])).toBe(true);
    expect(corners[0].querySelector("polygon")!.getAttribute("fill")).toBe(ORANGE);
  });

  it("every label — the details, ลูกค้า, the totals, หมายเหตุ — is the orange; nothing is another paper's colour", () => {
    const { container } = render(paper());
    for (const label of ["เลขที่", "วันที่", "เครดิต", "ยืนราคา", "ผู้ขาย", "โทร.", "อีเมล"]) {
      expect(original().getByText(label, { selector: "dt" }), label).toHaveStyle({ color: ORANGE_RGB });
    }
    expect(original().getByText("ลูกค้า")).toHaveStyle({ color: ORANGE_RGB });
    expect(original().getByText("หมายเหตุ")).toHaveStyle({ color: ORANGE_RGB });
    for (const label of ["รวมเป็นเงิน", "หักส่วนลด 10%", "มูลค่าที่ไม่มี/ยกเว้นภาษี", "มูลค่าที่คำนวณภาษี", "ภาษีมูลค่าเพิ่ม", "จำนวนเงินรวมทั้งสิ้น", "หักภาษี ณ ที่จ่ายทั้งสิ้น", "ยอดจ่าย"]) {
      expect(original().getByText(label), label).toHaveStyle({ color: ORANGE_RGB });
    }
    expect(container.innerHTML).not.toMatch(/#754595|rgb\(117, 69, 149\)|#2c97ce|rgb\(44, 151, 206\)|#0b4792|rgb\(11, 71, 146\)|#56af31|rgb\(86, 175, 49\)/i);
  });

  it("a paper that is only looked at (printable false): still one paper with its triangle, but not the print root and no print stylesheet", () => {
    const { container } = render(paper({}, { printable: false }));
    expect(container.querySelector("[data-print-root]")).toBeNull();
    expect(container.querySelector('[data-testid="quotation-copy-duplicate"]')).toBeNull();
    expect(container.querySelector('[data-testid="quotation-top-corner"]')).not.toBeNull();
    expect([...container.querySelectorAll("style")].map((s) => s.textContent)).toEqual([BILLING_PAPER_CSS]);
  });
});

describe("no English on the paper", () => {
  it("no 'QUOTATION' and no English company name anywhere in it", () => {
    const { container } = render(paper());
    expect(container.textContent).not.toMatch(/QUOTATION|PROFIN LAB SCALE|CO\., LTD/i);
    expect(container.innerHTML).not.toMatch(/QUOTATION|PROFIN LAB SCALE/);
  });
});

describe("our block and the customer's", () => {
  it("our name with its branch, the address on two lines (broken at the district), tax id without dashes, phone · e-mail", () => {
    render(paper());
    expect(original().getByTestId("quotation-seller-name")).toHaveTextContent("บริษัท โปรฟิน แล็บสเกล จำกัด (สำนักงานใหญ่)");
    const address = original().getByTestId("quotation-seller-address").textContent!;
    expect(address.split("\n")).toHaveLength(2);
    expect(address.split("\n")[1]).toMatch(/^อำเภอ/);
    expect(address).toContain("11000");
    const block = original().getByTestId("quotation-seller-name").parentElement!;
    expect(block.textContent).toContain("เลขประจำตัวผู้เสียภาษี 0125569024424");
    expect(block.textContent).toContain("โทร. 062-012-9895 · sales@profinlab.co.th");
  });

  it("the customer's block, in order: ลูกค้า, the company, ผู้ติดต่อ …, the address, โทร. … · e-mail", () => {
    render(paper());
    const lines = [...sheet().querySelectorAll(".bn-customer > p")].map((p) => p.textContent);
    expect(lines).toEqual(["ลูกค้า", "บริษัท ทดสอบ จำกัด", "ผู้ติดต่อ คุณสมใจ ใจดี", "99/9 อาคารเอ ชั้น 5", "โทร. 081-234-5678 · somjai@test.co.th"]);
    // A quotation keeps no customer tax id: no tax id line, no branch.
    expect(sheet().querySelector(".bn-customer")!.textContent).not.toContain("เลขประจำตัวผู้เสียภาษี");
    expect(original().getByTestId("quotation-buyer-name").textContent).toBe("บริษัท ทดสอบ จำกัด");
  });

  it("no company: the contact is the name and there is no ผู้ติดต่อ line", () => {
    render(paper({ customerCompany: "" }));
    const lines = [...sheet().querySelectorAll(".bn-customer > p")].map((p) => p.textContent);
    expect(lines).toEqual(["ลูกค้า", "คุณสมใจ ใจดี", "99/9 อาคารเอ ชั้น 5", "โทร. 081-234-5678 · somjai@test.co.th"]);
  });

  it("nothing but a name: just ลูกค้า and the name", () => {
    render(paper({ customerAddress: "", customerPhone: "", customerEmail: "", customerContact: "" }));
    const lines = [...sheet().querySelectorAll(".bn-customer > p")].map((p) => p.textContent);
    expect(lines).toEqual(["ลูกค้า", "บริษัท ทดสอบ จำกัด"]);
  });
});

describe("the details box", () => {
  it("เลขที่ · วันที่ · เครดิต · ยืนราคา · ผู้ขาย · โทร. · อีเมล, in this order, with their values", () => {
    render(paper());
    expect(detailsBox()).toEqual([
      ["เลขที่", "QT071226-22"],
      ["วันที่", "07/12/2026"],
      ["เครดิต", "15 วัน"],
      ["ยืนราคา", "30 วัน"],
      ["ผู้ขาย", "คุณวิชัย ยอดขาย"],
      ["โทร.", "086-111-1111"],
      ["อีเมล", "wichai@profinlab.co.th"],
    ]);
  });

  it("a quotation with no เครดิต says —, and no seller phone / e-mail leaves out those two rows", () => {
    const old = { ...QUOTE } as Partial<QuoteState>;
    delete old.creditDays;
    render(<QuotationPaper quote={{ ...(old as QuoteState), sellerPhone: "", sellerEmail: "" }} />);
    expect(detailsBox()).toEqual([
      ["เลขที่", "QT071226-22"],
      ["วันที่", "07/12/2026"],
      ["เครดิต", "—"],
      ["ยืนราคา", "30 วัน"],
      ["ผู้ขาย", "คุณวิชัย ยอดขาย"],
    ]);
  });
});

describe("the items", () => {
  it("the nine columns of the accounting papers", () => {
    render(paper());
    const heads = [...original().getByTestId("quotation-paper-items").querySelectorAll("thead th")].map((th) => th.textContent);
    expect(heads).toEqual(["#", "รายละเอียด", "จำนวน", "", "ราคาต่อหน่วย", "ส่วนลด", "ภาษี", "หัก ณ ที่จ่าย", "มูลค่า"]);
  });

  it("an item: its name, its description on a line of its own under it, then quantity, unit, price, VAT and value", () => {
    render(paper());
    const rows = [...original().getByTestId("quotation-paper-items").querySelectorAll<HTMLElement>("tbody tr.bn-row")];
    expect(rows).toHaveLength(2);
    const cells = (tr: HTMLElement) => [...tr.children].map((td) => td.textContent);
    expect(cells(rows[0])).toEqual(["1", "เครื่อง Thicknessความละเอียด 0.001\nแบตเตอรี่ในตัว", "1", "เครื่อง", "2,000.00", "", "7 %", "ไม่หัก", "2,000.00"]);
    const lines = [...rows[0].children[1].querySelectorAll("span")];
    expect(lines.map((s) => s.textContent)).toEqual(["ความละเอียด 0.001\nแบตเตอรี่ในตัว"]);
    expect(lines[0].className).toContain("whitespace-pre-line");
    // The second item: a line discount, no description, no picture.
    expect(cells(rows[1])).toEqual(["2", "ชุดอุปกรณ์", "2", "เครื่อง", "500.00", "50.00", "7 %", "ไม่หัก", "950.00"]);
    expect(rows[1].children[1].querySelector("span")).toBeNull();
  });

  it("an item's picture is a row of its own right under it — and only that item has one", () => {
    render(paper());
    const table = original().getByTestId("quotation-paper-items");
    const pics = [...table.querySelectorAll<HTMLElement>("tbody tr.bn-pic")];
    expect(pics).toHaveLength(1);
    const first = table.querySelector("tbody tr.bn-row")!;
    expect(first.nextElementSibling).toBe(pics[0]);
    const img = pics[0].querySelector("img")!;
    expect(img.getAttribute("src")).toBe(PIC);
    expect(img.hasAttribute("data-bn-picture")).toBe(true);
  });

  it("the withholding cell says ไม่หัก in EVERY row — never a rate", () => {
    render(paper());
    const rows = [...original().getByTestId("quotation-paper-items").querySelectorAll<HTMLElement>("tbody tr.bn-row")];
    expect(rows.map((tr) => tr.children[7].textContent)).toEqual(["ไม่หัก", "ไม่หัก"]);
  });

  it("with VAT off the ภาษี column says -", () => {
    render(paper({ vatEnabled: false }));
    const rows = [...original().getByTestId("quotation-paper-items").querySelectorAll<HTMLElement>("tbody tr.bn-row")];
    expect(rows.map((tr) => tr.children[6].textContent)).toEqual(["-", "-"]);
  });
});

describe("the totals", () => {
  it("the rows, in the sample's order, with the quotation's own arithmetic: 2,950.00 − 295.00 = 2,655.00, VAT 185.85, 2,840.85", () => {
    render(paper());
    expect(totalRows().map((r) => r.getAttribute("data-row"))).toEqual(["subtotal", "discount", "exempt", "taxable", "vat", "grand", "wht", "payable"]);
    expect(["subtotal", "discount", "exempt", "taxable", "vat", "grand", "wht", "payable"].map(amountOf)).toEqual([
      "2,950.00",
      "295.00",
      "0.00",
      "2,655.00",
      "185.85",
      "2,840.85",
      "0.00",
      "2,840.85",
    ]);
    // Every amount is followed by บาท.
    for (const r of totalRows()) expect(r.textContent!.endsWith("บาท")).toBe(true);
  });

  it("the amount in words sits on the grand total's row", () => {
    render(paper());
    expect(original().getByTestId("quotation-baht-text")).toHaveTextContent(`(${bahtText(2840.85)})`);
  });

  it("the discount's row names a percent; a baht discount is just หักส่วนลด; none, no row", () => {
    render(paper({ discount: 295, discountType: "amount" }));
    expect(totalRows().find((r) => r.getAttribute("data-row") === "discount")!.textContent).toContain("หักส่วนลด");
    expect(totalRows().find((r) => r.getAttribute("data-row") === "discount")!.textContent).not.toContain("%");
    cleanup();
    render(paper({ discount: 0 }));
    expect(totalRows().some((r) => r.getAttribute("data-row") === "discount")).toBe(false);
  });

  it("VAT off: the base is in มูลค่าที่ไม่มี/ยกเว้นภาษี, and the VAT and the taxable value are 0.00", () => {
    render(paper({ vatEnabled: false }));
    expect(amountOf("exempt")).toBe("2,655.00");
    expect(amountOf("taxable")).toBe("0.00");
    expect(amountOf("vat")).toBe("0.00");
    expect(amountOf("grand")).toBe("2,655.00");
  });
});

describe("หมายเหตุ and the signatures", () => {
  it("หมายเหตุ holds the conditions, an empty line, then the note", () => {
    render(paper());
    const note = sheet().querySelector(".bn-note p.whitespace-pre-line")!;
    expect(note.textContent).toBe("• เงื่อนไขชำระเงิน: ชำระเงิน 100% ก่อนส่งมอบสินค้า\n\nราคานี้ไม่รวมค่าขนส่ง");
  });

  it("with no condition and no note there is no หมายเหตุ at all", () => {
    render(paper({ conditions: [], note: "" }));
    expect(sheet().querySelector(".bn-note")).toBeNull();
    expect(original().queryByText("หมายเหตุ")).toBeNull();
  });

  it("both signatures: the customer's ผู้สั่งซื้อสินค้า, ours ผู้อนุมัติ — each with its วันที่ line", () => {
    render(paper());
    const sign = original().getByTestId("quotation-signatures");
    expect(sign.textContent).toContain("ในนาม บริษัท ทดสอบ จำกัด");
    expect(sign.textContent).toContain("ผู้สั่งซื้อสินค้า");
    expect(sign.textContent).toContain("ในนาม บริษัท โปรฟิน แล็บสเกล จำกัด");
    expect(sign.textContent).toContain("ผู้อนุมัติ");
    expect(sign.textContent!.split("วันที่").length - 1).toBe(2);
    // The customer's side first (left), ours second (right).
    expect(sign.textContent!.indexOf("ผู้สั่งซื้อสินค้า")).toBeLessThan(sign.textContent!.indexOf("ผู้อนุมัติ"));
  });
});

describe("the print button's handle", () => {
  it("the ref gives prepareForPrint", () => {
    const ref = createRef<SheetPaperHandle>();
    render(paper({}, { ref }));
    expect(typeof ref.current?.prepareForPrint).toBe("function");
  });

  it("it is not cancelled or drafted: no stamp on the sheet", () => {
    const { container } = render(paper());
    expect(container.querySelector('[data-testid="quotation-void-mark"]')).toBeNull();
    expect(container.querySelector('[data-testid="quotation-draft-mark"]')).toBeNull();
  });
});

// ── jumps: the editor's click-to-jump regions (step 4.3) ───────────────────────────────────────────────────────────
// With `jumps` the paper marks its parts with `data-jump` (the page's click handler reads them); without it — the default, and a
// saved quotation that is only looked at — nothing does. The attribute never sits on the measuring copy.

describe("jumps — click-to-jump regions", () => {
  const jumpers = (root: ParentNode) => [...root.querySelectorAll("[data-jump]")];
  const jumpsOf = (name: string) => jumpers(sheet()).filter((el) => el.getAttribute("data-jump") === name);

  it("by default (jumps false) no element of the paper has a data-jump — not in the sheet and not in the measuring copy", () => {
    const { container } = render(paper());
    expect(jumpers(container)).toEqual([]);
    expect(container.innerHTML).not.toContain("data-jump");
  });

  it("jumps false, said out loud, is the same as left out", () => {
    const html = (jumps: boolean | undefined) => {
      cleanup();
      return render(<QuotationPaper quote={QUOTE} jumps={jumps} />).container.innerHTML;
    };
    expect(html(false)).toBe(html(undefined));
  });

  it("the customer's block is `customer`", () => {
    render(<QuotationPaper quote={QUOTE} jumps />);
    const block = sheet().querySelector(".bn-customer")!;
    expect(block.getAttribute("data-jump")).toBe("customer");
    expect(jumpsOf("customer")).toEqual([block]);
  });

  it("the details: เลขที่ · วันที่ · เครดิต · ยืนราคา are `document` (label and value), ผู้ขาย · โทร. · อีเมล are `seller`", () => {
    render(<QuotationPaper quote={QUOTE} jumps />);
    const dl = sheet().querySelector(".bn-details") as HTMLElement;
    const pairs = [...dl.querySelectorAll("dt")].map((dt) => [dt.textContent, dt.getAttribute("data-jump"), dt.nextElementSibling!.getAttribute("data-jump")]);
    expect(pairs).toEqual([
      ["เลขที่", "document", "document"],
      ["วันที่", "document", "document"],
      ["เครดิต", "document", "document"],
      ["ยืนราคา", "document", "document"],
      ["ผู้ขาย", "seller", "seller"],
      ["โทร.", "seller", "seller"],
      ["อีเมล", "seller", "seller"],
    ]);
  });

  it("without the salesperson's phone and e-mail the two rows are not there to jump from", () => {
    render(<QuotationPaper quote={{ ...QUOTE, sellerPhone: "", sellerEmail: "" }} jumps />);
    expect(jumpsOf("seller")).toHaveLength(2); // ผู้ขาย: its dt and its dd
    expect(jumpsOf("document")).toHaveLength(8);
  });

  it("the items' table head is `items`", () => {
    render(<QuotationPaper quote={QUOTE} jumps />);
    expect(original().getByTestId("quotation-paper-items").querySelector("thead")!.getAttribute("data-jump")).toBe("items");
  });

  it("each item's row is `item:<id>`, and so is its picture's row", () => {
    render(<QuotationPaper quote={QUOTE} jumps />);
    const table = original().getByTestId("quotation-paper-items");
    expect([...table.querySelectorAll("tbody tr.bn-row")].map((tr) => tr.getAttribute("data-jump"))).toEqual(["item:a", "item:b"]);
    expect([...table.querySelectorAll("tbody tr.bn-pic")].map((tr) => tr.getAttribute("data-jump"))).toEqual(["item:a"]);
  });

  it("the totals are `totals`; หมายเหตุ is `conditions`", () => {
    render(<QuotationPaper quote={QUOTE} jumps />);
    expect(original().getByTestId("quotation-paper-totals").getAttribute("data-jump")).toBe("totals");
    expect(sheet().querySelector(".bn-note")!.getAttribute("data-jump")).toBe("conditions");
  });

  it("our company's block, the logo, the title, the signatures and the page's corner do nothing", () => {
    render(<QuotationPaper quote={QUOTE} jumps />);
    const quiet = [
      original().getByTestId("quotation-seller-name"),
      original().getByTestId("quotation-seller-address"),
      sheet().querySelector(".bn-title")!,
      original().getByTestId("quotation-signatures"),
      original().getByTestId("quotation-top-corner"),
    ];
    for (const el of quiet) {
      expect(el.closest("[data-jump]")).toBeNull();
      expect(jumpers(el)).toEqual([]);
    }
  });

  it("nothing in the measuring copy carries one", () => {
    const { container } = render(<QuotationPaper quote={QUOTE} jumps />);
    const measurer = container.querySelector('[data-testid="quotation-measurer"]') as HTMLElement;
    expect(measurer).not.toBeNull();
    expect(jumpers(measurer)).toEqual([]);
    expect(jumpers(sheet()).length).toBeGreaterThan(10);
  });

  it("a quotation with no items: just the table head to click (it is the only thing that is the items)", () => {
    render(<QuotationPaper quote={{ ...QUOTE, items: [] }} jumps />);
    expect(jumpsOf("items")).toHaveLength(1);
    expect(jumpers(sheet()).filter((el) => (el.getAttribute("data-jump") ?? "").startsWith("item:"))).toEqual([]);
  });

  it("a click on a cell of an item's row reaches the row's value through closest() — as the page's handler reads it", () => {
    render(<QuotationPaper quote={QUOTE} jumps />);
    const cell = original().getByTestId("quotation-paper-items").querySelectorAll("tbody tr.bn-row")[1].children[1];
    expect(cell.closest("[data-jump]")!.getAttribute("data-jump")).toBe("item:b");
  });

  it("an old quotation whose items are not a list does not break the paper, with or without jumps", () => {
    const odd = { ...QUOTE, items: "nothing" } as unknown as QuoteState;
    expect(() => render(<QuotationPaper quote={odd} jumps />)).not.toThrow();
  });
});
