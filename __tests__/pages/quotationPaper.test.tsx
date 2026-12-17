/**
 * The quotation's paper (app/quotation/QuotationPaper.tsx) — laid out like the owner's orange FlowAccount quotation sample (2026-12-11),
 * but in the owner's own purple #462279 (2026-12-13, in place of the sample's #f49739), on the shared A4 SheetPaper: ONE paper (`single`, no ต้นฉบับ / สำเนา), no corner triangle (the owner took it off, 2026-12-13),
 * the title in the large size, everything in Thai (no "QUOTATION", no English company name), each item with its description and
 * its picture, the quotation's own arithmetic in the totals (VAT only at the end — no ภาษี / หัก ณ ที่จ่าย columns and no
 * มูลค่าที่ไม่มี/ยกเว้นภาษี, มูลค่าที่คำนวณภาษี or หักภาษี ณ ที่จ่ายทั้งสิ้น rows, the owner 2026-12-15), หมายเหตุ and the signatures.
 *
 * Built in step 4.2 and not yet on the page (step 4.3 puts it there), so it is rendered here directly. The sheet machinery itself
 * (measuring, pagination, the options) is guarded in accountingSheetPaper.test.tsx; the parts the paper is made of in quotePaper.test.ts.
 */
import fs from "node:fs";
import path from "node:path";
import { createRef, type Ref } from "react";
import { render, within, cleanup, fireEvent } from "@testing-library/react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import QuotationPaper, { QUOTATION_LOGO_SRC } from "@/app/quotation/QuotationPaper";
import { SELLER_LOGO_SRC } from "@/app/accounting/SellerLogo";
import type { SheetPaperHandle } from "@/app/accounting/SheetPaper";
import type { QuoteItem, QuoteState } from "@/app/quotation/quoteTypes";
import { measureBillingPaper } from "@/app/accounting/billing-notes/measureBillingPaper";
import { BILLING_PAPER_CSS, QUOTATION_PURPLE, INVOICE_BLUE, CREDIT_NOTE_NAVY, DEBIT_NOTE_NAVY, BILLING_PURPLE, RECEIPT_GREEN } from "@/app/accounting/billing-notes/billingPaperStyle";
import { PAPER_PRINT_CSS } from "@/app/accounting/paperPrint";
import { bahtText } from "@/app/lib/bahtText";
import { BUILTIN_LOGO_URL, LOGO_PRINT_HEIGHT_PX, LOGO_PRINT_MAX_WIDTH_PX } from "@/app/lib/quotationLogo";
import { cloudinaryResized } from "@/app/lib/cloudinaryUrl";

// jsdom has no layout: without a measure the paper is one sheet.
vi.mock("@/app/accounting/billing-notes/measureBillingPaper", () => ({ measureBillingPaper: vi.fn(() => null) }));
const measure = vi.mocked(measureBillingPaper);

const PURPLE = "#462279";
const PURPLE_RGB = "rgb(70, 34, 121)";
// The sample's orange, which the paper no longer prints anywhere.
const SAMPLE_ORANGE = "#f49739";
const SAMPLE_ORANGE_RGB = "rgb(244, 151, 57)";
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

describe("one paper in the owner's purple", () => {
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

  it("the colour is the owner's #462279 (2026-12-13) — one constant, none of the other papers' (the billing note's purple is #754595, another one)", () => {
    expect(QUOTATION_PURPLE).toBe(PURPLE);
    for (const other of [INVOICE_BLUE, CREDIT_NOTE_NAVY, DEBIT_NOTE_NAVY, BILLING_PURPLE, RECEIPT_GREEN]) expect(QUOTATION_PURPLE).not.toBe(other);
    expect(BILLING_PURPLE).toBe("#754595");
  });

  it("the sample's orange #f49739 is nowhere on the paper — not in its markup, not in its styles", () => {
    const { container } = render(paper());
    for (const orange of [SAMPLE_ORANGE, SAMPLE_ORANGE_RGB]) {
      expect(container.innerHTML.toLowerCase()).not.toContain(orange);
    }
    expect(BILLING_PAPER_CSS.toLowerCase()).not.toContain(SAMPLE_ORANGE);
  });

  it("the title ใบเสนอราคา is in the LARGE size and in the purple", () => {
    render(paper());
    const title = original().getByText("ใบเสนอราคา", { selector: ".bn-title" });
    expect(title.className).not.toContain("bn-title-small");
    expect(title).toHaveStyle({ color: PURPLE_RGB });
  });

  it("there is no triangle at the top right (the owner took it off, 2026-12-13) — and no drawing of any kind on the sheet", () => {
    const { container } = render(paper());
    expect(container.querySelector('[data-testid$="-top-corner"]')).toBeNull();
    expect(container.querySelector('[data-testid="quotation-top-corner"]')).toBeNull();
    expect(container.querySelector(".bn-top-corner")).toBeNull();
    expect(container.querySelector("svg")).toBeNull();
    expect(container.querySelector("polygon")).toBeNull();
  });

  it("every label — the details, ลูกค้า, the totals, หมายเหตุ — is the purple; nothing is another paper's colour", () => {
    const { container } = render(paper());
    for (const label of ["เลขที่", "วันที่", "เครดิต", "ยืนราคา", "ผู้ขาย", "โทร.", "อีเมล"]) {
      expect(original().getByText(label, { selector: "dt" }), label).toHaveStyle({ color: PURPLE_RGB });
    }
    expect(original().getByText("ลูกค้า")).toHaveStyle({ color: PURPLE_RGB });
    expect(original().getByText("หมายเหตุ")).toHaveStyle({ color: PURPLE_RGB });
    for (const label of ["รวมเป็นเงิน", "หักส่วนลด 10%", "ภาษีมูลค่าเพิ่ม 7%", "จำนวนเงินรวมทั้งสิ้น", "ยอดจ่าย"]) {
      expect(original().getByText(label), label).toHaveStyle({ color: PURPLE_RGB });
    }
    expect(container.innerHTML).not.toMatch(/#754595|rgb\(117, 69, 149\)|#2c97ce|rgb\(44, 151, 206\)|#0b4792|rgb\(11, 71, 146\)|#56af31|rgb\(86, 175, 49\)/i);
  });

  it("a paper that is only looked at (printable false): still one paper, still without a triangle, but not the print root and no print stylesheet", () => {
    const { container } = render(paper({}, { printable: false }));
    expect(container.querySelector("[data-print-root]")).toBeNull();
    expect(container.querySelector('[data-testid="quotation-copy-duplicate"]')).toBeNull();
    expect(container.querySelector('[data-testid="quotation-top-corner"]')).toBeNull();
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
  it("our name with its branch, the address on two lines (broken before ตำบล — the owner, 2026-12-15), tax id without dashes, phone · e-mail", () => {
    render(paper());
    expect(original().getByTestId("quotation-seller-name")).toHaveTextContent("บริษัท โปรฟิน แล็บสเกล จำกัด (สำนักงานใหญ่)");
    const address = original().getByTestId("quotation-seller-address").textContent!;
    expect(address.split("\n")).toEqual([
      "93 ซอย งามวงศ์วาน 6 แยก 19 ถนน งามวงศ์วาน",
      "ตำบล บางเขน อำเภอ เมืองนนทบุรี จ. นนทบุรี 11000",
    ]);
    const block = original().getByTestId("quotation-seller-name").parentElement!;
    expect(block.textContent).toContain("เลขประจำตัวผู้เสียภาษี 0125569024424");
    expect(block.textContent).toContain("โทร. 062-012-9895 · sales@profinlab.co.th");
  });

  // The owner (2026-12-15): "0125569024424 เลขประจำตัวผู้เสียภาษีของบริษัทในใบเสนอราคาให้ใช้เลขนี้". Our tax id is the fixed
  // COMPANY.taxId on every quotation; the quotation's own `companyTaxId` — blank on a new one, anything on an old one — is not printed.
  it.each([
    ["blank", ""],
    ["only blanks", "   "],
    ["a different number", "0-1234-56789-01-2"],
    ["the right number, with dashes", "0-1255-69024-42-4"],
  ])("our tax id is 0125569024424 on a quotation whose own is %s — never a dash, never the other number", (_name, companyTaxId) => {
    render(paper({ companyTaxId }));
    const block = original().getByTestId("quotation-seller-name").parentElement!;
    expect(block.textContent).toContain("เลขประจำตัวผู้เสียภาษี 0125569024424");
    expect(block.textContent).not.toContain("เลขประจำตัวผู้เสียภาษี —");
    expect(block.textContent).not.toContain("0123456789012");
    expect(block.textContent).not.toContain("0-1234-56789-01-2");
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

  // The owner, 2026-12-16: a contact's name always has คุณ in front, written with no space; a title already typed is left as it is.
  it("a contact typed without a title prints with คุณ in front — the ผู้ติดต่อ line", () => {
    render(paper({ customerContact: "พาคุเยน ชังกุ" }));
    const lines = [...sheet().querySelectorAll(".bn-customer > p")].map((p) => p.textContent);
    expect(lines).toEqual(["ลูกค้า", "บริษัท ทดสอบ จำกัด", "ผู้ติดต่อ คุณพาคุเยน ชังกุ", "99/9 อาคารเอ ชั้น 5", "โทร. 081-234-5678 · somjai@test.co.th"]);
  });

  it("no company: the name line and the ในนาม line of the first signature both carry คุณ", () => {
    render(paper({ customerCompany: "", customerContact: "พาคุเยน ชังกุ" }));
    const lines = [...sheet().querySelectorAll(".bn-customer > p")].map((p) => p.textContent);
    expect(lines).toEqual(["ลูกค้า", "คุณพาคุเยน ชังกุ", "99/9 อาคารเอ ชั้น 5", "โทร. 081-234-5678 · somjai@test.co.th"]);
    expect(original().getByTestId("quotation-buyer-name").textContent).toBe("คุณพาคุเยน ชังกุ");
    expect(original().getByTestId("quotation-signatures").querySelector(".bn-sig-party")!.textContent).toBe("ในนาม คุณพาคุเยน ชังกุ");
  });

  it("a contact typed with a title of its own is not given a second one — นายสมชาย stays นายสมชาย", () => {
    render(paper({ customerContact: "นายสมชาย" }));
    const lines = [...sheet().querySelectorAll(".bn-customer > p")].map((p) => p.textContent);
    expect(lines[2]).toBe("ผู้ติดต่อ นายสมชาย");
    expect(sheet().querySelector(".bn-customer")!.textContent).not.toContain("คุณนาย");
  });

  it("the company's name and the salesperson's name are printed exactly as typed", () => {
    render(paper({ customerContact: "พาคุเยน ชังกุ", sellerName: "วิชัย ยอดขาย" }));
    expect(original().getByTestId("quotation-buyer-name").textContent).toBe("บริษัท ทดสอบ จำกัด");
    expect(detailsBox().find(([label]) => label === "ผู้ขาย")![1]).toBe("วิชัย ยอดขาย");
    expect(original().getByTestId("quotation-signatures").querySelector(".bn-sig-party")!.textContent).toBe("ในนาม บริษัท ทดสอบ จำกัด");
  });
});

// The owner (2026-12-16) sent a new company logo — an orange penguin and the word PROFINLAB — and wants it on the quotation paper ONLY,
// ABOVE our company's name as on the owner's FlowAccount sample, in place of the small website logo that sits beside the name on every paper.
describe("the logo (the owner, 2026-12-16): the new PROFINLAB picture ABOVE our name", () => {
  const logos = (root: ParentNode) => [...root.querySelectorAll<HTMLImageElement>('img[alt="โลโก้บริษัท"]')];
  const logo = () => logos(sheet())[0];

  it("the sheet's heading has exactly one logo: the new picture, in the class `bn-logo-above`", () => {
    render(paper());
    expect(logos(sheet())).toHaveLength(1);
    expect(original().getAllByRole("img", { name: "โลโก้บริษัท" })).toHaveLength(1);
    expect(QUOTATION_LOGO_SRC).toBe("/images/profinlab-logo-wordmark.png");
    expect(logo()).toHaveAttribute("src", QUOTATION_LOGO_SRC);
    expect(logo().className).toBe("bn-logo-above");
    expect(logo().closest(".bn-head")).not.toBeNull();
  });

  it("the website's own logo (the one beside the name on every accounting paper) is nowhere in the paper's markup", () => {
    const { container } = render(paper());
    expect(SELLER_LOGO_SRC).toBe("/images/profin-logo-3.png");
    expect(container.querySelector(`img[src="${SELLER_LOGO_SRC}"]`)).toBeNull();
    expect(container.innerHTML).not.toContain(SELLER_LOGO_SRC);
    expect(container.innerHTML).not.toContain("profin-logo-3");
  });

  it("it is STACKED over our name, not beside it: before the name in the document, the column's own child, no flex row around it", () => {
    render(paper());
    const name = original().getByTestId("quotation-seller-name");
    // DOCUMENT_POSITION_FOLLOWING: the name comes after the logo.
    expect(logo().compareDocumentPosition(name) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // The picture sits straight in the left column, and the block with the name is the very next element: one under the other.
    expect(logo().parentElement!.classList.contains("bn-head-left")).toBe(true);
    expect(logo().nextElementSibling!.contains(name)).toBe(true);
    // The accounting papers' logo shares a `flex` row with the name block: here there is no such row around either of them.
    expect(logo().closest(".flex")).toBeNull();
    expect(name.closest(".flex")).toBeNull();
    expect(sheet().querySelector(".bn-head-left .flex")).toBeNull();
    // Our company's lines are all still under it, in their order.
    const block = logo().nextElementSibling as HTMLElement;
    expect([...block.children].map((el) => el.tagName)).toEqual(["P", "P", "P", "P"]);
    expect(block.textContent).toContain("บริษัท โปรฟิน แล็บสเกล จำกัด (สำนักงานใหญ่)");
    expect(block.textContent).toContain("เลขประจำตัวผู้เสียภาษี 0125569024424");
  });

  it("the measuring copy has it too — the heading's height is measured with the picture in it", () => {
    const { container } = render(paper());
    const measurer = container.querySelector('[data-testid="quotation-measurer"]') as HTMLElement;
    const inMeasurer = measurer.querySelectorAll("img.bn-logo-above");
    expect(inMeasurer).toHaveLength(1);
    expect(inMeasurer[0]).toHaveAttribute("src", QUOTATION_LOGO_SRC);
    expect(container.querySelectorAll("img.bn-logo-above")).toHaveLength(2);
  });

  it("with jumps OFF it is not a click-to-jump region and is not inside one; with jumps ON it is a region of its own (data-jump=\"logo\", step E.3) and not inside another", () => {
    render(<QuotationPaper quote={QUOTE} jumps={false} />);
    expect(logo().hasAttribute("data-jump")).toBe(false);
    expect(logo().closest("[data-jump]")).toBeNull();
    expect(logo().parentElement!.hasAttribute("data-jump")).toBe(false);
    cleanup();
    render(<QuotationPaper quote={QUOTE} jumps />);
    expect(logo()).toHaveAttribute("data-jump", "logo");
    // It is the region itself, not a piece of a bigger one: no other part of the paper wraps it.
    expect(logo().closest("[data-jump]")).toBe(logo());
    expect(logo().parentElement!.hasAttribute("data-jump")).toBe(false);
  });

  it("it is not an item's picture: no data-bn-picture, so the print never waits for it", () => {
    const { container } = render(paper());
    expect(logo().hasAttribute("data-bn-picture")).toBe(false);
    expect(logo().hasAttribute("data-bn-signature")).toBe(false);
    expect([...container.querySelectorAll("img[data-bn-picture]")].includes(logo())).toBe(false);
  });

  it("the file is in public/images and is a PNG, wider than tall", () => {
    const file = path.join(process.cwd(), "public/images/profinlab-logo-wordmark.png");
    expect(fs.existsSync(file)).toBe(true);
    const bytes = fs.readFileSync(file);
    expect([...bytes.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    // IHDR, the first chunk: width at byte 16, height at 20 — the picture is cropped to the logo.
    expect(bytes.readUInt32BE(16)).toBeGreaterThan(bytes.readUInt32BE(20));
  });

  it("the stylesheet gives it a FIXED height (59.1 px), so the heading measures the same before the picture has loaded", () => {
    const m = BILLING_PAPER_CSS.match(/^\.billing-paper \.bn-head-left \.bn-logo-above \{([^}]*)\}/m);
    expect(m, "no rule for .billing-paper .bn-head-left .bn-logo-above").not.toBeNull();
    const css = m![1];
    expect(css).toMatch(/(?:^|[\s;])height:\s*59\.1px/);
    expect(css).toMatch(/display:\s*block/);
    expect(css).toMatch(/width:\s*auto/);
    expect(css).toMatch(/margin-top:\s*-18\.85px/);
    expect(css).toMatch(/margin-bottom:\s*16\.95px/);
    // An uploaded logo of any shape stays in its proportions inside a box at most 280 px wide and exactly 59.1 px tall, kept at the left
    // (the very numbers the settings page's preview draws it with — lib/quotationLogo.ts).
    expect(css).toMatch(/max-width:\s*280px/);
    expect(css).toMatch(/object-fit:\s*contain/);
    expect(css).toMatch(/object-position:\s*left center/);
    expect(LOGO_PRINT_HEIGHT_PX).toBe(59.1);
    expect(LOGO_PRINT_MAX_WIDTH_PX).toBe(280);
    // The accounting papers' nudge for the old logo is untouched.
    expect(BILLING_PAPER_CSS).toContain(".billing-paper .bn-head-left img { margin-top: -4px; }");
  });
});

// Step E.3 (the owner, 2026-12-16): the quotation prints ITS OWN logo — the one it was saved with (`logoUrl`, an uploaded logo of the
// library, a snapshot) — and the built-in PROFINLAB logo when it has none. Old quotations have no `logoUrl` and print exactly as before.
describe("the quotation's own logo (`logoUrl`, step E.3)", () => {
  const LOGO = "https://res.cloudinary.com/demo/image/upload/v1700000000/samples/mycom/logos/acme.png";
  const SIGNATURE = "https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/signatures/aaa111.png";
  const logos = (root: ParentNode) => [...root.querySelectorAll<HTMLImageElement>('img[alt="โลโก้บริษัท"]')];
  const logo = () => logos(sheet())[0];

  it("QUOTATION_LOGO_SRC is the library's built-in logo — one source of truth", () => {
    expect(QUOTATION_LOGO_SRC).toBe(BUILTIN_LOGO_URL);
    expect(QUOTATION_LOGO_SRC).toBe("/images/profinlab-logo-wordmark.png");
  });

  it("no `logoUrl` (every quotation saved before) → the built-in logo's plain site path, as it always was", () => {
    expect("logoUrl" in QUOTE).toBe(false);
    render(paper());
    expect(logos(sheet())).toHaveLength(1);
    expect(logo()).toHaveAttribute("src", "/images/profinlab-logo-wordmark.png");
    expect(logo().className).toBe("bn-logo-above");
  });

  it("an uploaded logo → that picture, at Cloudinary's resized address (at most 1000 px wide), in the same `.bn-logo-above`", () => {
    render(paper({ logoUrl: LOGO }));
    const resized = cloudinaryResized(LOGO, 1000);
    expect(resized).not.toBeNull();
    expect(resized).toContain("w_1000");
    expect(logos(sheet())).toHaveLength(1);
    expect(logo()).toHaveAttribute("src", resized!);
    expect(logo().className).toBe("bn-logo-above");
    expect(logo().getAttribute("src")).not.toBe(LOGO);
    // Still ONE logo, stacked over our name — the website's own logo is nowhere.
    expect(original().getAllByRole("img", { name: "โลโก้บริษัท" })).toHaveLength(1);
    expect(document.body.innerHTML).not.toContain(SELLER_LOGO_SRC);
  });

  it("the measuring copy prints the same picture (the heading is measured with it in)", () => {
    const { container } = render(paper({ logoUrl: LOGO }));
    const measurer = container.querySelector('[data-testid="quotation-measurer"]') as HTMLElement;
    const inMeasurer = measurer.querySelectorAll("img.bn-logo-above");
    expect(inMeasurer).toHaveLength(1);
    expect(inMeasurer[0]).toHaveAttribute("src", cloudinaryResized(LOGO, 1000)!);
  });

  it.each([
    ["a signature address", SIGNATURE],
    ["another site's picture", "https://example.com/samples/mycom/logos/acme.png"],
    ["the built-in's own path", "/images/profinlab-logo-wordmark.png"],
    ["an address with a query string", `${LOGO}?x=1`],
    ["an empty string", ""],
  ])("%s as `logoUrl` is not one of our logos → the built-in logo prints, never that address", (_what, url) => {
    const { container } = render(paper({ logoUrl: url }));
    expect(logos(sheet())).toHaveLength(1);
    expect(logo()).toHaveAttribute("src", "/images/profinlab-logo-wordmark.png");
    if (url && url !== "/images/profinlab-logo-wordmark.png") expect(container.innerHTML).not.toContain(url);
  });

  it("a `logoUrl` that is not even text prints the built-in (a hand-edited document never breaks the paper)", () => {
    for (const odd of [null, 5, {}, true]) {
      cleanup();
      render(paper({ logoUrl: odd as unknown as string }));
      expect(logo()).toHaveAttribute("src", "/images/profinlab-logo-wordmark.png");
    }
  });

  it("with `jumps` the logo carries data-jump=\"logo\" — built-in or uploaded — and without them nothing on the paper carries one", () => {
    for (const logoUrl of [undefined, LOGO]) {
      cleanup();
      render(<QuotationPaper quote={{ ...QUOTE, logoUrl }} jumps />);
      expect(logo(), String(logoUrl)).toHaveAttribute("data-jump", "logo");
      // The measuring copy never carries one.
      const measurer = document.querySelector('[data-testid="quotation-measurer"]') as HTMLElement;
      expect(measurer.querySelector("[data-jump]")).toBeNull();
      cleanup();
      render(<QuotationPaper quote={{ ...QUOTE, logoUrl }} />);
      expect(logo(), String(logoUrl)).not.toHaveAttribute("data-jump");
      expect(root().querySelector("[data-jump]")).toBeNull();
    }
  });

  it("the other jump regions are unchanged: the logo is not inside any of them and none is inside it", () => {
    render(<QuotationPaper quote={QUOTE} jumps />);
    expect(logo().querySelector("[data-jump]")).toBeNull();
    const regions = [...sheet().querySelectorAll("[data-jump]")].map((el) => el.getAttribute("data-jump"));
    expect(regions.filter((r) => r === "logo")).toHaveLength(1);
    expect(regions).toContain("customer");
    expect(regions).toContain("items");
  });

  it("changing the logo changes only that picture: the rest of the sheet's markup is the same", () => {
    const strip = (html: string) => html.replace(/<style>[\s\S]*?<\/style>/g, "").replace(/<img[^>]*bn-logo-above[^>]*>/g, "<LOGO/>");
    const { container } = render(paper());
    const plain = strip(container.innerHTML);
    cleanup();
    const { container: other } = render(paper({ logoUrl: LOGO }));
    expect(strip(other.innerHTML)).toBe(plain);
  });
});

describe("the details box", () => {
  it("เลขที่ · วันที่ · เครดิต · ยืนราคา · ผู้ขาย · โทร. · อีเมล, in this order, with their values", () => {
    render(paper());
    expect(detailsBox()).toEqual([
      ["เลขที่", "QT071226-22"],
      ["วันที่", "07/12/2026"],
      ["เครดิต", "15 วัน"],
      ["ยืนราคา", "30 วัน (ถึงวันที่ 06/01/2027)"],
      ["ผู้ขาย", "คุณวิชัย ยอดขาย"],
      ["โทร.", "086-111-1111"],
      ["อีเมล", "wichai@profinlab.co.th"],
    ]);
  });

  // The owner (2026-12-15): the ยืนราคา row says the day it runs to — docDate + validDays (2026-12-07 + 30 = 06/01/2027).
  it("ยืนราคา reads 'N วัน (ถึงวันที่ dd/mm/yyyy)' on the paper — on one line, with the label still ยืนราคา — and เครดิต stays plain", () => {
    render(paper({ docDate: "2026-12-15", validDays: 30 }));
    const dd = original().getByText("ยืนราคา", { selector: "dt" }).nextElementSibling as HTMLElement;
    expect(dd.tagName).toBe("DD");
    expect(dd.textContent).toBe("30 วัน (ถึงวันที่ 14/01/2027)");
    expect(dd.querySelector("br")).toBeNull();
    expect(dd.textContent).not.toMatch(/[\r\n]/);
    expect(original().getByText("เครดิต", { selector: "dt" }).nextElementSibling!.textContent).toBe("15 วัน");
    expect(original().getByText("วันที่", { selector: "dt" }).nextElementSibling!.textContent).toBe("15/12/2026");
  });

  it("…the same text in the copy the paginator measures (the measure must see the same height)", () => {
    const { container } = render(paper({ docDate: "2026-12-15", validDays: 30 }));
    const measurer = container.querySelector('[data-testid="quotation-measurer"]') as HTMLElement;
    const dts = [...measurer.querySelectorAll(".bn-details dt")];
    const row = dts.find((dt) => dt.textContent === "ยืนราคา")!;
    expect(row.nextElementSibling!.textContent).toBe("30 วัน (ถึงวันที่ 14/01/2027)");
  });

  it("no date on the quotation (or none that is real): the plain 'N วัน', no brackets", () => {
    for (const docDate of ["", "2026-02-30"]) {
      cleanup();
      render(paper({ docDate, validDays: 30 }));
      const dd = original().getByText("ยืนราคา", { selector: "dt" }).nextElementSibling as HTMLElement;
      expect(dd.textContent, `docDate "${docDate}"`).toBe("30 วัน");
    }
  });

  it("a quotation with no เครดิต says —, and no seller phone / e-mail leaves out those two rows", () => {
    const old = { ...QUOTE } as Partial<QuoteState>;
    delete old.creditDays;
    render(<QuotationPaper quote={{ ...(old as QuoteState), sellerPhone: "", sellerEmail: "" }} />);
    expect(detailsBox()).toEqual([
      ["เลขที่", "QT071226-22"],
      ["วันที่", "07/12/2026"],
      ["เครดิต", "—"],
      ["ยืนราคา", "30 วัน (ถึงวันที่ 06/01/2027)"],
      ["ผู้ขาย", "คุณวิชัย ยอดขาย"],
    ]);
  });
});

describe("the items", () => {
  const SEVEN = ["#", "รายละเอียด", "จำนวน", "", "ราคาต่อหน่วย", "ส่วนลด", "มูลค่า"];
  const widthsOf = (table: Element) => [...table.querySelectorAll<HTMLElement>("colgroup > col")].map((col) => parseFloat(col.style.width));
  const sum = (xs: number[]) => Math.round(xs.reduce((a, b) => a + b, 0) * 100) / 100;

  it("seven columns: no ภาษี and no หัก ณ ที่จ่าย (the owner, 2026-12-15) — the accounting papers keep their nine", () => {
    render(paper());
    const heads = [...original().getByTestId("quotation-paper-items").querySelectorAll("thead th")].map((th) => th.textContent);
    expect(heads).toEqual(SEVEN);
  });

  it("an item: its name, its description on a line of its own under it, then quantity, unit, price and value — no VAT cell, no withholding cell", () => {
    render(paper());
    const rows = [...original().getByTestId("quotation-paper-items").querySelectorAll<HTMLElement>("tbody tr.bn-row")];
    expect(rows).toHaveLength(2);
    const cells = (tr: HTMLElement) => [...tr.children].map((td) => td.textContent);
    expect(cells(rows[0])).toEqual(["1", "เครื่อง Thicknessความละเอียด 0.001\nแบตเตอรี่ในตัว", "1", "เครื่อง", "2,000.00", "", "2,000.00"]);
    const lines = [...rows[0].children[1].querySelectorAll("span")];
    expect(lines.map((s) => s.textContent)).toEqual(["ความละเอียด 0.001\nแบตเตอรี่ในตัว"]);
    expect(lines[0].className).toContain("whitespace-pre-line");
    // The second item: a line discount, no description, no picture.
    expect(cells(rows[1])).toEqual(["2", "ชุดอุปกรณ์", "2", "เครื่อง", "500.00", "50.00", "950.00"]);
    expect(rows[1].children[1].querySelector("span")).toBeNull();
    for (const tr of rows) {
      expect(tr.children).toHaveLength(7);
      expect(tr.textContent).not.toContain("7 %");
      expect(tr.textContent).not.toContain("ไม่หัก");
    }
  });

  it("the table says neither ภาษี, หัก ณ ที่จ่าย, '7 %' nor ไม่หัก anywhere — with VAT on or off", () => {
    for (const vatEnabled of [true, false]) {
      cleanup();
      render(paper({ vatEnabled }));
      const table = original().getByTestId("quotation-paper-items");
      for (const word of ["ภาษี", "หัก ณ ที่จ่าย", "7 %", "ไม่หัก"]) expect(table.textContent, `${word} (VAT ${vatEnabled})`).not.toContain(word);
      expect([...table.querySelectorAll("tbody tr.bn-row")].map((tr) => tr.children.length)).toEqual([7, 7]);
    }
  });

  it("the <colgroup> has 7 columns that add up to what the nine did; the two tax columns' width (9.17 + 11.08 = 20.25 %) went to รายละเอียด", () => {
    render(paper());
    const widths = widthsOf(original().getByTestId("quotation-paper-items"));
    expect(widths).toHaveLength(7);
    // The sample's nine: 6.31 | 18.4 | 9.75 | 8.22 | 12.99 | 11.08 | 9.17 | 11.08 | 12.99 = 99.99.
    expect(sum(widths)).toBe(99.99);
    expect(widths).toEqual([6.31, 38.65, 9.75, 8.22, 12.99, 11.08, 12.99]);
    expect(widths[1]).toBeCloseTo(18.4 + 20.25, 2);
  });

  it("discountColumn={false} leaves ส่วนลด out: six columns, six cells a row, the 11.08 % goes to รายละเอียด — and the default still draws it", () => {
    const { rerender } = render(<QuotationPaper quote={QUOTE} discountColumn={false} />);
    let table = original().getByTestId("quotation-paper-items");
    expect([...table.querySelectorAll("thead th")].map((th) => th.textContent)).toEqual(["#", "รายละเอียด", "จำนวน", "", "ราคาต่อหน่วย", "มูลค่า"]);
    expect([...table.querySelectorAll("tbody tr.bn-row")].map((tr) => tr.children.length)).toEqual([6, 6]);
    const widths = widthsOf(table);
    expect(widths).toEqual([6.31, 49.73, 9.75, 8.22, 12.99, 12.99]);
    expect(sum(widths)).toBe(99.99);
    // The line that has a discount keeps its price and its value; only the column goes.
    const second = [...table.querySelectorAll<HTMLElement>("tbody tr.bn-row")][1];
    expect([...second.children].map((td) => td.textContent)).toEqual(["2", "ชุดอุปกรณ์", "2", "เครื่อง", "500.00", "950.00"]);

    rerender(<QuotationPaper quote={QUOTE} />);
    table = original().getByTestId("quotation-paper-items");
    expect([...table.querySelectorAll("thead th")].map((th) => th.textContent)).toEqual(SEVEN);
  });

  it("the measuring copy — the one the paginator reads the row heights from — has the same seven columns, heading, cells and widths", () => {
    const { container } = render(paper());
    const measurer = container.querySelector('[data-testid="quotation-measurer"]') as HTMLElement;
    const table = measurer.querySelector("table.bn-items") as HTMLElement;
    expect([...table.querySelectorAll("thead th")].map((th) => th.textContent)).toEqual(SEVEN);
    expect([...table.querySelectorAll("tbody tr.bn-row")].map((tr) => tr.children.length)).toEqual([7, 7]);
    expect(widthsOf(table)).toEqual(widthsOf(original().getByTestId("quotation-paper-items")));
    expect(widthsOf(table)).toHaveLength(7);
  });

  it("the picture's cell spans the six columns after the number (it was eight with nine columns)", () => {
    render(paper());
    const pic = original().getByTestId("quotation-paper-items").querySelector("tbody tr.bn-pic") as HTMLElement;
    expect([...pic.children].map((c) => c.getAttribute("colspan"))).toEqual([null, "6"]);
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

  it("the value is the LAST cell of a row (the seventh), the description the second — nothing sits between the discount and the value", () => {
    render(paper());
    const rows = [...original().getByTestId("quotation-paper-items").querySelectorAll<HTMLElement>("tbody tr.bn-row")];
    expect(rows.map((tr) => tr.children[6].textContent)).toEqual(["2,000.00", "950.00"]);
    expect(rows.map((tr) => tr.children[5].textContent)).toEqual(["", "50.00"]);
  });
});

describe("the totals", () => {
  it("the rows: รวมเป็นเงิน, หักส่วนลด, VAT, the total, ยอดจ่าย — 2,950.00 − 295.00 = 2,655.00, VAT 185.85, 2,840.85 (VAT is worked out only here, at the end)", () => {
    render(paper());
    expect(totalRows().map((r) => r.getAttribute("data-row"))).toEqual(["subtotal", "discount", "vat", "grand", "payable"]);
    expect(["subtotal", "discount", "vat", "grand", "payable"].map(amountOf)).toEqual(["2,950.00", "295.00", "185.85", "2,840.85", "2,840.85"]);
    // Every amount is followed by บาท.
    for (const r of totalRows()) expect(r.textContent!.endsWith("บาท")).toBe(true);
  });

  it("no มูลค่าที่ไม่มี/ยกเว้นภาษี, no มูลค่าที่คำนวณภาษี and no หักภาษี ณ ที่จ่ายทั้งสิ้น — as a row, a label or a word anywhere in the totals — with VAT on or off", () => {
    for (const vatEnabled of [true, false]) {
      cleanup();
      render(paper({ vatEnabled }));
      const box = original().getByTestId("quotation-paper-totals");
      for (const label of ["มูลค่าที่ไม่มี/ยกเว้นภาษี", "มูลค่าที่คำนวณภาษี", "หักภาษี ณ ที่จ่ายทั้งสิ้น"]) {
        expect(box.textContent, `${label} (VAT ${vatEnabled})`).not.toContain(label);
      }
      for (const key of ["exempt", "taxable", "wht"]) expect(box.querySelector(`[data-row="${key}"]`), key).toBeNull();
    }
  });

  it("the first row of the tax group that is there — the VAT row — has the gap the tax group always began with (bn-trow-b1); the rows after it are bn-trow-b", () => {
    render(paper());
    const rowOf = (key: string) => totalRows().find((r) => r.getAttribute("data-row") === key)!;
    expect(rowOf("subtotal").className).toBe("bn-trow");
    expect(rowOf("discount").className).toBe("bn-trow");
    expect(rowOf("vat").className).toBe("bn-trow bn-trow-b1");
    expect(rowOf("grand").className).toBe("bn-trow bn-trow-b");
    expect(rowOf("payable").className).toBe("bn-trow");
    // Exactly one row begins the group.
    expect(totalRows().filter((r) => r.classList.contains("bn-trow-b1"))).toHaveLength(1);
  });

  it("…the same with no bill discount: the VAT row still begins the group, right under รวมเป็นเงิน", () => {
    render(paper({ discount: 0 }));
    expect(totalRows().map((r) => r.getAttribute("data-row"))).toEqual(["subtotal", "vat", "grand", "payable"]);
    expect(totalRows().find((r) => r.getAttribute("data-row") === "vat")!.className).toBe("bn-trow bn-trow-b1");
  });

  it("the heavy rule after the total is still there, once, right before ยอดจ่าย", () => {
    render(paper());
    const grand = totalRows().find((r) => r.getAttribute("data-row") === "grand")!;
    expect(grand.nextElementSibling!.getAttribute("data-testid")).toBe("quotation-totals-rule");
    expect(grand.nextElementSibling!.nextElementSibling).toBe(totalRows().find((r) => r.getAttribute("data-row") === "payable"));
  });

  it("the measuring copy's totals are the same rows (the measure must see the same height)", () => {
    const { container } = render(paper());
    const measurer = container.querySelector('[data-testid="quotation-measurer"]') as HTMLElement;
    expect([...measurer.querySelectorAll("[data-row]")].map((r) => r.getAttribute("data-row"))).toEqual(["subtotal", "discount", "vat", "grand", "payable"]);
    expect([...measurer.querySelectorAll(".bn-trow-b1")]).toHaveLength(1);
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

  // The owner (2026-12-15): the VAT row names its rate — "ภาษีมูลค่าเพิ่ม 7%" (built from VAT_RATE in quotePaper.ts).
  it("the VAT row reads 'ภาษีมูลค่าเพิ่ม 7%' — on the paper and in the measuring copy; the other rows keep their labels", () => {
    const { container } = render(paper());
    const labelOf = (key: string) => totalRows().find((r) => r.getAttribute("data-row") === key)!.querySelector(".bn-tl")!.textContent;
    expect(["subtotal", "discount", "vat", "grand", "payable"].map(labelOf)).toEqual([
      "รวมเป็นเงิน",
      "หักส่วนลด 10%",
      "ภาษีมูลค่าเพิ่ม 7%",
      "จำนวนเงินรวมทั้งสิ้น",
      "ยอดจ่าย",
    ]);
    const measurer = container.querySelector('[data-testid="quotation-measurer"]') as HTMLElement;
    expect(measurer.querySelector('[data-row="vat"] .bn-tl')!.textContent).toBe("ภาษีมูลค่าเพิ่ม 7%");
    expect(original().getByTestId("quotation-paper-totals").textContent).toContain("ภาษีมูลค่าเพิ่ม 7%185.85");
  });

  it("VAT off: the row is the plain 'ภาษีมูลค่าเพิ่ม' (no rate is charged) with 0.00 — no 7% anywhere in the totals", () => {
    render(paper({ vatEnabled: false }));
    const box = original().getByTestId("quotation-paper-totals");
    expect(totalRows().find((r) => r.getAttribute("data-row") === "vat")!.querySelector(".bn-tl")!.textContent).toBe("ภาษีมูลค่าเพิ่ม");
    expect(box.textContent).not.toContain("7%");
  });

  it("VAT off: the VAT row says 0.00 and the total is the base — the rows are the same ones", () => {
    render(paper({ vatEnabled: false }));
    expect(totalRows().map((r) => r.getAttribute("data-row"))).toEqual(["subtotal", "discount", "vat", "grand", "payable"]);
    expect(["subtotal", "discount", "vat", "grand", "payable"].map(amountOf)).toEqual(["2,950.00", "295.00", "0.00", "2,655.00", "2,655.00"]);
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

  it("three signatures in one row: the customer's ผู้สั่งซื้อสินค้า, our salesperson's ผู้เสนอราคา, ours ผู้อนุมัติ — and a วันที่ line for the customer's block only", () => {
    render(paper());
    const sign = original().getByTestId("quotation-signatures");
    expect(sign.textContent).toContain("ในนาม บริษัท ทดสอบ จำกัด");
    expect(sign.textContent).toContain("ผู้สั่งซื้อสินค้า");
    expect(sign.textContent).toContain("ในนาม บริษัท โปรฟิน แล็บสเกล จำกัด");
    expect(sign.textContent).toContain("ผู้เสนอราคา");
    expect(sign.textContent).toContain("ผู้อนุมัติ");
    // The date box is the customer's alone (the owner, 2026-12-13): one วันที่ on the whole row, in the first block.
    expect(sign.textContent!.split("วันที่").length - 1).toBe(1);
    expect(sign.querySelector(":scope > .bn-sig-3")!.textContent).toContain("วันที่");
    expect(sign.classList.contains("bn-sign-3")).toBe(true);
    expect(sign.querySelectorAll(":scope > .bn-sig-3")).toHaveLength(3);
    // Left to right: the customer, then the salesperson, then the approver.
    const at = (word: string) => sign.textContent!.indexOf(word);
    expect(at("ผู้สั่งซื้อสินค้า")).toBeLessThan(at("ผู้เสนอราคา"));
    expect(at("ผู้เสนอราคา")).toBeLessThan(at("ผู้อนุมัติ"));
  });
});

// ── The signatures (step 5.2): the salesperson's and the approver's picture and name — no date, no date box ─────────
describe("the signatures — pictures and names", () => {
  const SIG_SELLER = "https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/signatures/seller1.png";
  const SIG_APPROVER = "https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/signatures/approver1.png";
  const SIGNED: Partial<QuoteState> = {
    sellerSignatureUrl: SIG_SELLER,
    approverId: "s2",
    approverName: "คุณสมศรี อนุมัติ",
    approverSignatureUrl: SIG_APPROVER,
  };
  const blocks = () => [...original().getByTestId("quotation-signatures").querySelectorAll<HTMLElement>(":scope > .bn-sig-3")];
  const nameRows = () => blocks().map((b) => b.querySelector(".bn-sig-name")?.textContent ?? null);
  /** How many boxes each block has: the customer's two (sign, date), the others' one. */
  const boxCounts = () => blocks().map((b) => b.querySelectorAll(".bn-sig-box").length);
  const pictures = () => blocks().map((b) => b.querySelector("img")?.getAttribute("alt") ?? null);
  /** A blank name row (the owner, 2026-12-15): dots to write the name over, no brackets — at least 20 of them. */
  const DOTS = /^\.{20,}$/;
  const BRACKETS = /[()（）]/;

  it("the picture over the line, the name under it WITHOUT brackets — for both signers; the customer's row is dots to write in", () => {
    render(paper(SIGNED));
    expect(pictures()).toEqual([null, "ลายเซ็น คุณวิชัย ยอดขาย", "ลายเซ็น คุณสมศรี อนุมัติ"]);
    const names = nameRows();
    expect(names[0]).toMatch(DOTS);
    expect(names.slice(1)).toEqual(["คุณวิชัย ยอดขาย", "คุณสมศรี อนุมัติ"]);
    for (const name of names) expect(name).not.toMatch(BRACKETS);
  });

  it("block 1 (ผู้สั่งซื้อสินค้า): the blank name row has no ( or ), is made of dots only, and has at least 20 of them", () => {
    render(paper());
    const row = nameRows()[0]!;
    expect(row).not.toContain("(");
    expect(row).not.toContain(")");
    expect(row).toMatch(DOTS);
    expect(row.length).toBeGreaterThanOrEqual(20);
    // …and it cannot wrap: the one paragraph is nowrap in the stylesheet (see the spacing test below).
    expect(blocks()[0].querySelectorAll(".bn-sig-name")).toHaveLength(1);
  });

  it("a named salesperson prints the bare name — 'ภูมินทร์ ล้อมวงศ์', not '(ภูมินทร์ ล้อมวงศ์)' — and so does a named approver", () => {
    render(paper({ sellerName: "ภูมินทร์ ล้อมวงศ์", approverName: "คุณสมศรี อนุมัติ" }));
    expect(nameRows()[1]).toBe("ภูมินทร์ ล้อมวงศ์");
    expect(nameRows()[2]).toBe("คุณสมศรี อนุมัติ");
    // Nothing on the whole foot is in brackets (the picture's alt aside, which has none either).
    expect(original().getByTestId("quotation-signatures").textContent).not.toMatch(BRACKETS);
    expect(blocks().map((b) => b.querySelector("img")?.getAttribute("alt") ?? "")).not.toContainEqual(expect.stringMatching(BRACKETS));
  });

  it("the three name rows look alike: the same element, the same class, one paragraph each, right under the line and before the role", () => {
    render(paper(SIGNED));
    for (const block of blocks()) {
      const box = block.querySelector(".bn-sig-box")!;
      expect([...box.children].map((c) => c.className)).toEqual(["bn-sig-room", "bn-sig-line", "bn-sig-name", ""]);
    }
    expect(blocks().map((b) => b.querySelector(".bn-sig-name")!.tagName)).toEqual(["P", "P", "P"]);
  });

  describe("the 3-block foot's spacing — more room to write the name (the owner, 2026-12-15)", () => {
    const css = () => [...document.querySelectorAll("style")].map((s) => s.textContent ?? "").find((t) => t.includes(".bn-sign-3"))!;
    const rules = () => css().split("\n");
    const nameRule = () => rules().find((l) => l.startsWith(".billing-paper.bn-single .bn-sign-3 ") && l.includes("p.bn-sig-name {"))!;
    const roleRule = () => rules().find((l) => l.startsWith(".billing-paper.bn-single .bn-sign-3 ") && l.includes("p.bn-sig-name + p"))!;

    it("the paper injects the stylesheet that has them", () => {
      render(paper());
      expect(css()).toBe(BILLING_PAPER_CSS);
    });

    it("the name row — blank or named, it is the same paragraph — sits 12 px under the sign line (it was 4.7 px)", () => {
      render(paper());
      expect(nameRule()).toBeDefined();
      expect(nameRule()).toContain("margin-top: 12px");
      expect(nameRule()).toContain("white-space: nowrap");
    });

    it("the role under it sits 8 px below (it was 4.7 px)", () => {
      render(paper());
      expect(roleRule()).toBeDefined();
      expect(roleRule()).toContain("margin-top: 8px");
    });

    it("both rules are the 3-block foot's alone: scoped to a single paper's .bn-sign-3, and weightier than the base `p` margin they override", () => {
      render(paper());
      for (const rule of [nameRule(), roleRule()]) expect(rule).toMatch(/^\.billing-paper\.bn-single \.bn-sign-3 /);
      // The base rule (the accounting papers' two-block foot) keeps its 4.7 px.
      expect(rules()).toContain(".billing-paper .bn-sig-box p { margin-top: 4.7px; text-align: center; }");
    });

    it("the customer's date label is on the same row as the dots beside it (12 px as well), and no other paragraph is moved", () => {
      render(paper());
      const dateRule = rules().find((l) => l.startsWith(".billing-paper.bn-single .bn-sign-3 ") && l.includes("margin-top: 12px") && !l.includes("p.bn-sig-name {"));
      expect(dateRule).toBeDefined();
      expect(dateRule).toContain(":last-child p");
      expect(dateRule).toContain(":not(.bn-sig-solo)");
    });
  });

  it("the salesperson's and the approver's blocks are ONE sign box each — no date box, no วันที่, no date text; the customer's keeps its date box", () => {
    render(paper(SIGNED));
    expect(boxCounts()).toEqual([2, 1, 1]);
    for (const block of [blocks()[1], blocks()[2]]) {
      expect(block.textContent).not.toContain("วันที่");
      expect(block.textContent).not.toMatch(/\d{2}\/\d{2}\/\d{4}/);
      expect(block.querySelector(".bn-sig-date")).toBeNull();
    }
    expect(blocks()[0].querySelectorAll(".bn-sig-box")[1].lastElementChild!.textContent).toBe("วันที่");
    // The quotation's date is in the ruled box, as before.
    expect(detailsBox().find(([label]) => label === "วันที่")![1]).toBe("07/12/2026");
  });

  it("whatever the quotation's date, no signature block prints it", () => {
    render(paper({ ...SIGNED, docDate: "2026-01-05" }));
    expect(detailsBox().find(([label]) => label === "วันที่")![1]).toBe("05/01/2026");
    expect(original().getByTestId("quotation-signatures").textContent).not.toContain("05/01/2026");
  });

  it("the customer's block holds the empty row to write a name in, and no picture, no printed date", () => {
    render(paper(SIGNED));
    expect(blocks()[0].querySelector("img")).toBeNull();
    expect(blocks()[0].querySelector(".bn-sig-date")).toBeNull();
    expect(blocks()[0].textContent).not.toMatch(/\d{2}\/\d{2}\/\d{4}/);
    expect(blocks()[0].querySelector(".bn-sig-party")!.textContent).toBe("ในนาม บริษัท ทดสอบ จำกัด");
  });

  it("the middle party line is empty; ours says ในนาม and the company", () => {
    render(paper(SIGNED));
    expect(blocks().map((b) => b.querySelector(".bn-sig-party")!.textContent)).toEqual(["ในนาม บริษัท ทดสอบ จำกัด", "\u00a0", "ในนาม บริษัท โปรฟิน แล็บสเกล จำกัด"]);
  });

  it("the tick: the salesperson's picture is left off, the name stays", () => {
    render(paper({ ...SIGNED, hideSellerSignature: true }));
    expect(pictures()).toEqual([null, null, "ลายเซ็น คุณสมศรี อนุมัติ"]);
    expect(nameRows()[1]).toBe("คุณวิชัย ยอดขาย");
  });

  it("no picture on the salesperson: the name, an empty line above to sign by hand — one line, no date line", () => {
    render(paper({ ...SIGNED, sellerSignatureUrl: undefined }));
    expect(pictures()).toEqual([null, null, "ลายเซ็น คุณสมศรี อนุมัติ"]);
    expect(nameRows()[1]).toBe("คุณวิชัย ยอดขาย");
    expect(blocks()[1].querySelectorAll(".bn-sig-line")).toHaveLength(1);
  });

  it("no approver: the block is blank — the row of dots (no brackets) and the line to sign by hand", () => {
    render(paper({ sellerSignatureUrl: SIG_SELLER }));
    const names = nameRows();
    expect(names[0]).toMatch(DOTS);
    expect(names[1]).toBe("คุณวิชัย ยอดขาย");
    expect(names[2]).toMatch(DOTS);
    expect(blocks()[2].querySelector("img")).toBeNull();
    expect(boxCounts()).toEqual([2, 1, 1]);
  });

  it("no salesperson name: the block holds the same row of dots (no brackets), so the three blocks stay alike", () => {
    render(paper({ sellerName: "" }));
    expect(nameRows()[1]).toMatch(DOTS);
    expect(nameRows()[1]).toBe(nameRows()[0]);
  });

  it("an OLD quotation (none of the new keys): the salesperson's name, no pictures, the approver blank", () => {
    render(paper());
    expect(pictures()).toEqual([null, null, null]);
    const names = nameRows();
    expect(names[0]).toMatch(DOTS);
    expect(names[1]).toBe("คุณวิชัย ยอดขาย");
    expect(names[2]).toMatch(DOTS);
    expect(boxCounts()).toEqual([2, 1, 1]);
  });

  it("an address that is not a signature picture is not printed", () => {
    render(paper({ sellerSignatureUrl: "https://example.com/evil.png", approverSignatureUrl: "https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/line.jpg", approverName: "คุณสมศรี อนุมัติ" }));
    expect(original().getByTestId("quotation-signatures").querySelectorAll("img")).toHaveLength(0);
  });

  it("the pictures are in the print root only through the original's sheet (no copy)", () => {
    const { container } = render(paper(SIGNED));
    expect(container.querySelectorAll("img[data-bn-signature]")).toHaveLength(2);
    expect(container.querySelector('[data-testid="quotation-measurer"] img[data-bn-signature]')).toBeNull();
  });

  it("the print button's handle waits for a signature picture still on its way", async () => {
    const ref = createRef<SheetPaperHandle>();
    render(paper(SIGNED, { ref }));
    for (const img of document.querySelectorAll<HTMLImageElement>("img[data-bn-signature]")) {
      Object.defineProperty(img, "complete", { configurable: true, get: () => false });
    }
    const result = ref.current!.prepareForPrint();
    expect(typeof (result as Promise<void>).then).toBe("function");
    for (const img of document.querySelectorAll<HTMLImageElement>("img[data-bn-signature]")) fireEvent.load(img);
    await result;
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
    // ผู้ขาย: its dt and its dd — and the two signature blocks (ผู้เสนอราคา, ผู้อนุมัติ), which lead to the seller's section too.
    expect(jumpsOf("seller").filter((el) => el.closest(".bn-details"))).toHaveLength(2);
    expect(jumpsOf("seller")).toHaveLength(2 + 2);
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

  // The logo used to be quiet too; since step E.3 (the owner, 2026-12-16) it leads to the quotation's logo picker — its own region, `logo`.
  it("the logo leads to the logo picker (`logo`) and nothing is inside it", () => {
    render(<QuotationPaper quote={QUOTE} jumps />);
    const logo = sheet().querySelector<HTMLElement>('img[alt="โลโก้บริษัท"]')!;
    expect(logo.getAttribute("data-jump")).toBe("logo");
    expect(logo.closest("[data-jump]")).toBe(logo);
    expect(jumpsOf("logo")).toEqual([logo]);
  });

  it("our company's block, the title and the signature ROW do nothing", () => {
    render(<QuotationPaper quote={QUOTE} jumps />);
    const quiet = [
      original().getByTestId("quotation-seller-name"),
      original().getByTestId("quotation-seller-address"),
      sheet().querySelector(".bn-title")!,
    ];
    for (const el of quiet) {
      expect(el.closest("[data-jump]")).toBeNull();
      expect(jumpers(el)).toEqual([]);
    }
    // The row itself leads nowhere (only two of its three blocks do — below).
    expect(original().getByTestId("quotation-signatures").closest("[data-jump]")).toBeNull();
    expect(original().getByTestId("quotation-signatures").hasAttribute("data-jump")).toBe(false);
  });

  it("the signatures: ผู้เสนอราคา and ผู้อนุมัติ are `seller` (a click on a picture, a name or a line reaches it); the customer's block, signed by hand, is nothing", () => {
    render(<QuotationPaper quote={{ ...QUOTE, sellerSignatureUrl: "https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/signatures/s.png" }} jumps />);
    const blocks = [...original().getByTestId("quotation-signatures").querySelectorAll<HTMLElement>(":scope > .bn-sig-3")];
    expect(blocks.map((b) => b.getAttribute("data-jump"))).toEqual([null, "seller", "seller"]);
    expect(jumpsOf("seller").filter((el) => el.classList.contains("bn-sig-3"))).toEqual([blocks[1], blocks[2]]);
    expect(blocks[1].querySelector("img")!.closest("[data-jump]")!.getAttribute("data-jump")).toBe("seller");
    expect(blocks[2].querySelector(".bn-sig-line")!.closest("[data-jump]")!.getAttribute("data-jump")).toBe("seller");
    expect(blocks[0].querySelector(".bn-sig-line")!.closest("[data-jump]")).toBeNull();
  });

  it("without jumps no signature block carries one", () => {
    const { container } = render(<QuotationPaper quote={QUOTE} />);
    expect(container.querySelectorAll(".bn-sig-3 [data-jump], .bn-sig-3[data-jump]")).toHaveLength(0);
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
