/**
 * The billing note's paper (ใบวางบิล) — made to look like the owner's FlowAccount
 * sample (2026-12-07): ONE print root holding both copies (page 1 ต้นฉบับ,
 * page 2 สำเนา), purple labels, DD/MM/YYYY dates, tax IDs without dashes, เครดิต /
 * ครบกำหนด / ผู้ขาย, our branch after our name, a table of the billed invoices'
 * ITEMS (a sub-heading per invoice when there are several), the totals
 * block, หมายเหตุ, and the signatures "ในนาม …".
 *
 * Round 2 (2026-12-07): the text, the rules and the signatures are made EXACTLY
 * like the sample's, measured off its PDF — one regular weight (nothing bold),
 * black 15 px with purple #754595 labels, a 28 px title and a 16 px copy word,
 * 1 px #d5d5d5 rules, a separate unit column, our signatures flush right — and
 * the corner (triangle + number) is gone.
 */
import { render, within, cleanup } from "@testing-library/react";
import { describe, it, expect, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import BillingNotePaper, { BILLING_OUR_SIGN_ROLE } from "@/app/accounting/billing-notes/BillingNotePaper";
import { BILLING_LINE, BILLING_PAPER_CSS, BILLING_PURPLE } from "@/app/accounting/billing-notes/billingPaperStyle";
import { PAPER_PRINT_CSS } from "@/app/accounting/paperPrint";
import { BILLING_SHEET } from "@/app/lib/accounting/billingPages";
import { breakAtDistrict } from "@/app/lib/accounting/billingAddress";
import { spaceAddressLabels } from "@/app/lib/thaiAddressSpacing";
import type { PaperInvoiceIn } from "@/app/lib/accounting/billingPaperTotals";
import { describeOurSignature } from "../helpers/ourSignatureOnPaper";

const SELLER = { name: "บริษัท โปรฟิน แล็บสเกล จำกัด", address: "93 ซอยงามวงศ์วาน 27 อำเภอเมืองนนทบุรี จังหวัดนนทบุรี 11000", taxId: "0125569024424", branchCode: "00000", phone: "0620129895", email: "" };
const DOC = {
  docNo: "BN202612070001",
  status: "issued",
  issueDate: "2026-12-07",
  dueDate: "2027-01-06",
  creditDays: 30,
  buyerName: "คุณสมใจ",
  buyerAddress: "157,159 ซอยเอกชัย 85 แขวงท่าข้าม เขตบางขุนเทียน กรุงเทพมหานคร 10150",
  buyerTaxId: "0105551132071",
  buyerBranch: "",
  note: "เดี๋ยวค่อยเก็บเงิน",
  salespersonName: "Pumin Lomwong",
};
/** The sample's invoice: 15,000.00 + 7 % = 16,050.00. */
const SAMPLE_INVOICE: PaperInvoiceIn = {
  id: "i1",
  docNo: "INV202612070001",
  issueDate: "2026-12-07",
  priceMode: "exclusive",
  vatRate: 7,
  discountSatang: 0,
  depositSatang: 0,
  vatBaseSatang: 1_500_000,
  vatSatang: 105_000,
  totalSatang: 1_605_000,
  creditedSatang: 0,
  billedSatang: 1_605_000,
  serviceBaseSatang: 0,
  lines: [{ lineType: "goods", name: "เครื่อง Thickness 0.001 ความละเอียด", qty: 1, unit: "เครื่อง", unitPriceSatang: 1_500_000, discountSatang: 0 }],
};
const paper = (over: { doc?: Partial<typeof DOC>; invoices?: PaperInvoiceIn[]; whtPercent?: number; seller?: typeof SELLER } = {}) => (
  <BillingNotePaper seller={over.seller ?? SELLER} doc={{ ...DOC, ...over.doc }} invoices={over.invoices ?? [SAMPLE_INVOICE]} whtPercent={over.whtPercent ?? 0} />
);

afterEach(cleanup);

const original = () => within(document.querySelector('[data-testid="billing-copy-original"]') as HTMLElement);
const duplicate = () => within(document.querySelector('[data-testid="billing-copy-duplicate"]') as HTMLElement);
const purple = (el: HTMLElement) => expect(el).toHaveStyle({ color: BILLING_PURPLE });
/** The value beside a label in the right-hand block (เลขที่ / วันที่ / เครดิต / ครบกำหนด / ผู้ขาย). */
const detail = (scope: ReturnType<typeof within>, label: string) => (scope.getByText(label, { selector: "dt" }).nextElementSibling as HTMLElement).textContent;
/** A totals row's amount (without บาท). */
const total = (scope: ReturnType<typeof within>, label: string) => (scope.getByText(label).closest("[data-row]")!.querySelector("[data-amount]") as HTMLElement).textContent;
/** The declarations of the first rule of the paper's stylesheet whose selector is exactly this one. */
function rule(selector: string, css: string = BILLING_PAPER_CSS): string {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const m = css.match(new RegExp(`(?:^|[}\\s])${esc}\\s*\\{([^}]*)\\}`, "m"));
  if (!m) throw new Error(`no rule for ${selector}`);
  return m[1];
}
const PRINT_CSS = BILLING_PAPER_CSS.slice(BILLING_PAPER_CSS.indexOf("@media print"));
/** Every element of a rendered paper, but the red "ยกเลิก" stamp of a cancelled note. */
const paperElements = (container: HTMLElement) =>
  [...container.querySelectorAll("*")].filter((el) => !el.closest('[aria-hidden="true"]') || el.tagName === "svg") as HTMLElement[];

describe("one print root, both copies", () => {
  it("a single [data-print-root] holds the original (page 1) and the copy (page 2) — the shared stylesheet would stack two roots on top of each other", () => {
    const { container } = render(paper());
    const roots = container.querySelectorAll("[data-print-root]");
    expect(roots).toHaveLength(1);
    expect(roots[0].querySelector('[data-testid="billing-copy-original"]')).not.toBeNull();
    expect(roots[0].querySelector('[data-testid="billing-copy-duplicate"]')).not.toBeNull();
  });

  it("each copy is the whole paper: ใบวางบิล with ต้นฉบับ on the first, สำเนา on the second — and never the other's word", () => {
    render(paper());
    expect(original().getByText("ใบวางบิล")).toBeInTheDocument();
    expect(original().getByTestId("billing-copy-label")).toHaveTextContent("ต้นฉบับ");
    expect(duplicate().getByText("ใบวางบิล")).toBeInTheDocument();
    expect(duplicate().getByTestId("billing-copy-label")).toHaveTextContent("สำเนา");
    expect(document.querySelector('[data-testid="billing-copy-original"]')!.textContent).not.toContain("สำเนา");
    expect(document.querySelector('[data-testid="billing-copy-duplicate"]')!.textContent).not.toContain("ต้นฉบับ");
    // Everything below is on both.
    for (const copy of [original(), duplicate()]) {
      expect(copy.getByText("จำนวนเงินรวมทั้งสิ้น")).toBeInTheDocument();
      expect(copy.getByTestId("billing-signatures")).toBeInTheDocument();
      expect(copy.getByText("เครื่อง Thickness 0.001 ความละเอียด")).toBeInTheDocument();
    }
  });

  it("no top-right corner: neither the purple triangle nor the copy's number — on either copy, and nothing of it left in the styles", () => {
    const { container } = render(paper());
    expect(container.querySelector('[data-testid="billing-corner"]')).toBeNull();
    expect(BILLING_PAPER_CSS).not.toMatch(/\.bn-corner\b|--bn-pad/);
    // The original carries no triangle at all. The copy carries ONE drawing per sheet — the small mark in its
    // BOTTOM-LEFT corner the owner asked for on 2026-12-08 (accountingBillingPages.test.tsx), not the old top-right one.
    expect(container.querySelector('[data-testid="billing-copy-original"] svg, [data-testid="billing-copy-original"] polygon')).toBeNull();
    const copySvgs = [...container.querySelectorAll('[data-testid="billing-copy-duplicate"] svg')];
    expect(copySvgs.length).toBeGreaterThan(0);
    for (const svg of copySvgs) {
      expect(svg.getAttribute("data-testid")).toBe("billing-copy-corner");
      expect(svg.textContent).toBe("");
    }
    // The only lone 1 / 2 on a copy are the table's own (the # column and the quantity) — never a number floating at the top.
    for (const kind of ["original", "duplicate"]) {
      const copy = container.querySelector(`[data-testid="billing-copy-${kind}"]`)!;
      const lone = [...copy.querySelectorAll("*")].filter((el) => el.children.length === 0 && /^[12]$/.test((el.textContent ?? "").trim()));
      expect(lone.length).toBeGreaterThan(0);
      for (const el of lone) expect(el.closest("td"), `a lone "${el.textContent}" outside the table`).not.toBeNull();
    }
  });

  it("the room the corner took on the seller's row is gone too (our logo + name use the whole width)", () => {
    const { container } = render(paper());
    const logo = container.querySelector("img")!;
    // The owner moved the logo ABOVE our name on 2026-12-18: it stands straight in the heading's left column (no row of its own, so no
    // room kept at the end of a row), and neither it nor the block with the name carries the old `pr-12`.
    expect(logo).toHaveClass("bn-logo-above");
    expect(logo.parentElement).toHaveClass("bn-head-left");
    expect(logo.parentElement!.className).not.toMatch(/pr-12/);
    expect(logo.nextElementSibling!.className).not.toMatch(/pr-12/);
  });

  it("the copy is for the printer only (hidden on screen, a new page when printed); the original is the screen's paper", () => {
    expect(BILLING_PAPER_CSS).toMatch(/\.bn-copy-2\s*\{[^}]*display:\s*none/);
    // Printed, the copy shows; each sheet ends its page, the copy's last one does not (no blank page at the end).
    expect(BILLING_PAPER_CSS).toMatch(/@media print\s*\{[\s\S]*\.bn-sheet\s*\{[^}]*break-after:\s*page/);
    expect(BILLING_PAPER_CSS).toMatch(/@media print\s*\{[\s\S]*\.bn-copy-2\s*\{[^}]*display:\s*block/);
    expect(BILLING_PAPER_CSS).toMatch(/@media print\s*\{[\s\S]*\.bn-copy-2 \.bn-sheet:last-child\s*\{[^}]*break-after:\s*auto/);
    const { container } = render(paper());
    expect(container.querySelector('[data-testid="billing-copy-duplicate"]')!.className).toContain("bn-copy-2");
    expect(container.querySelector('[data-testid="billing-copy-original"]')!.className).not.toContain("bn-copy-2");
  });

  it("prints with the shared stylesheet, unchanged, plus this paper's own", () => {
    const { container } = render(paper());
    const styles = [...container.querySelectorAll("style")].map((s) => s.textContent);
    expect(styles[0]).toBe(PAPER_PRINT_CSS);
    expect(styles).toContain(BILLING_PAPER_CSS);
    // The invoice's and the receipt's printing is the shared stylesheet, byte for byte as it was.
    expect(PAPER_PRINT_CSS).toBe(`
@media print {
  @page { size: A4; margin: 0; }
  body * { visibility: hidden !important; }
  [data-print-root], [data-print-root] * { visibility: visible !important; }
  [data-print-root] { position: absolute; left: 0; top: 0; width: 100%; max-width: none; border: none !important; box-shadow: none !important; padding: 10mm !important; box-sizing: border-box; -webkit-box-decoration-break: clone; box-decoration-break: clone; }
}
`);
  });

  it("the paper paginates itself into fixed sheets (rows whole, the head on every page that has rows); the totals, the note and the signatures sit on one sheet when nothing has been measured", () => {
    // No browser page break is left to chance: a sheet is a fixed A4 that clips, and ends its page.
    expect(BILLING_PAPER_CSS).toMatch(/\.bn-sheet\s*\{[^}]*height:\s*296mm[^}]*overflow:\s*hidden/);
    render(paper());
    expect(original().getByTestId("billing-paper-items").querySelector("thead")).not.toBeNull();
    const sheet = original().getByTestId("billing-sheet");
    expect(sheet).toContainElement(original().getByTestId("billing-paper-totals"));
    expect(sheet).toContainElement(original().getByTestId("billing-signatures"));
  });
});

describe("the heading: our company, and the right-hand block", () => {
  it("our name is followed by our branch — (สำนักงานใหญ่) — not left for the tax-ID line", () => {
    render(paper());
    expect(original().getByTestId("billing-seller-name").textContent).toBe(`${SELLER.name} (สำนักงานใหญ่)`);
    const taxLine = original().getByText(/เลขประจำตัวผู้เสียภาษี 0125569024424/);
    expect(taxLine.textContent).not.toContain("สำนักงานใหญ่");
  });

  it("a branch other than the head office reads (สาขาที่ 00001); none given, nothing in brackets", () => {
    render(paper({ seller: { ...SELLER, branchCode: "00001" } }));
    expect(original().getByTestId("billing-seller-name").textContent).toBe(`${SELLER.name} (สาขาที่ 00001)`);
    cleanup();
    render(paper({ seller: { ...SELLER, branchCode: "" } }));
    expect(original().getByTestId("billing-seller-name").textContent).toBe(SELLER.name);
  });

  it("tax IDs have no dashes — ours and the customer's", () => {
    const { container } = render(paper({ seller: { ...SELLER, taxId: "0-1255-69024-42-4" }, doc: { buyerTaxId: "0-1055-51132-07-1" } }));
    const text = container.textContent!;
    expect(text).toContain("เลขประจำตัวผู้เสียภาษี 0125569024424");
    expect(text).toContain("เลขประจำตัวผู้เสียภาษี 0105551132071");
    expect(text).not.toMatch(/\d-\d{4}-/);
  });

  it("the customer's tax ID is shown when it is there — and the line is left out when it is not", () => {
    render(paper({ doc: { buyerTaxId: "" } }));
    expect(original().getAllByText(/เลขประจำตัวผู้เสียภาษี/)).toHaveLength(1);
  });

  it("our phone with its dot, as the sample (โทร. 0620129895)", () => {
    render(paper());
    expect(original().getByText(/โทร\. 0620129895/)).toBeInTheDocument();
  });

  it("เลขที่ · วันที่ · เครดิต · ครบกำหนด · ผู้ขาย, in that order, labels in purple", () => {
    render(paper());
    const labels = [...document.querySelector('[data-testid="billing-copy-original"] dl')!.querySelectorAll("dt")];
    expect(labels.map((l) => l.textContent)).toEqual(["เลขที่", "วันที่", "เครดิต", "ครบกำหนด", "ผู้ขาย"]);
    labels.forEach((l) => purple(l as HTMLElement));
  });

  it("dates are DD/MM/YYYY with the Christian year — never 7 Dec 2026 or a Buddhist year", () => {
    const { container } = render(paper());
    expect(detail(original(), "วันที่")).toBe("07/12/2026");
    expect(detail(original(), "ครบกำหนด")).toBe("06/01/2027");
    expect(container.textContent).not.toMatch(/Dec|ธ\.ค\.|2569/);
  });

  it("เครดิต 30 วัน; ครบกำหนด is the issue date plus the credit", () => {
    render(paper());
    expect(detail(original(), "เครดิต")).toBe("30 วัน");
    expect(detail(original(), "เลขที่")).toBe("BN202612070001");
  });

  it("an OLD note (credit 0, a date typed as นัดชำระ): the days between, and that date", () => {
    render(paper({ doc: { issueDate: "2026-11-19", dueDate: "2026-11-30", creditDays: 0 } }));
    expect(detail(original(), "เครดิต")).toBe("11 วัน");
    expect(detail(original(), "ครบกำหนด")).toBe("30/11/2026");
  });

  it("neither a credit nor a date: —, not 'NaN' or a wrong day", () => {
    render(paper({ doc: { dueDate: null as unknown as string, creditDays: 0 } }));
    expect(detail(original(), "เครดิต")).toBe("—");
    expect(detail(original(), "ครบกำหนด")).toBe("—");
  });

  it("ผู้ขาย is the note's salesperson — a dash when there is none", () => {
    render(paper());
    expect(detail(original(), "ผู้ขาย")).toBe("Pumin Lomwong");
    cleanup();
    render(paper({ doc: { salespersonName: "" } }));
    expect(detail(original(), "ผู้ขาย")).toBe("—");
  });

  it("the title ใบวางบิล, the copy's word and ลูกค้า are purple", () => {
    render(paper());
    purple(original().getByText("ใบวางบิล"));
    purple(original().getByTestId("billing-copy-label"));
    purple(original().getByText("ลูกค้า"));
    purple(duplicate().getByText("ใบวางบิล"));
    purple(duplicate().getByTestId("billing-copy-label"));
  });

  it("round 3: the purple prints as #754595 whatever the print dialog's 'Background graphics' says — print-color-adjust: exact, on THIS paper only", () => {
    // Chrome, with 'Background graphics' off (its default) and print-color-adjust: economy, darkens a text colour it judges
    // too light for a white page: #754595 printed as #331e41 on the owner's real PDF. 'exact' keeps what we wrote.
    const paperRule = rule(".billing-paper");
    expect(paperRule).toMatch(/-webkit-print-color-adjust:\s*exact/);
    expect(paperRule).toMatch(/(?:^|[\s;])print-color-adjust:\s*exact/);
    // The property is inherited: the whole paper has it from its root, and no other paper's stylesheet changed.
    expect(PAPER_PRINT_CSS).not.toContain("print-color-adjust");
    expect(BILLING_PAPER_CSS.match(/print-color-adjust/g)!.length).toBe(2);
    const { container } = render(paper());
    expect(container.querySelector("[data-print-root]")!.className).toContain("billing-paper");
  });

  it("round 3: the seller block (logo, name, address, tax ID, phone) starts level with the top of the title, not at the sample's lower y — the customer follows it, the right block stays", () => {
    const px = (css: string, prop: string) => parseFloat(css.match(new RegExp(`(?:^|[\\s;])${prop}:\\s*(-?[\\d.]+)px`))![1]);
    const left = rule(".billing-paper .bn-head-left");
    // Level with the title (its line box starts 12.1 px down, its glyphs a hair above that): a few px, not the old 69.3 px.
    expect(left).not.toMatch(/69\.3px/);
    expect(px(left, "padding-top")).toBeGreaterThanOrEqual(0);
    expect(Math.abs(px(left, "padding-top") - px(rule(".billing-paper .bn-title"), "margin-top"))).toBeLessThanOrEqual(6);
    // The owner moved the logo ABOVE our name on 2026-12-18 (as on the quotation), so the block now OPENS with the picture: the left
    // column's first child is the `img.bn-logo-above`, and the name's lines follow it. (Round 3 nudged the beside-the-name logo up 4 px
    // with `.bn-head-left img`; that rule is still in the stylesheet, dormant, and the more specific `.bn-logo-above` rule, written after
    // it, wins over it.)
    const { container } = render(paper());
    const column = container.querySelector('[data-testid="billing-copy-original"] .bn-head-left') as HTMLElement;
    const logo = column.firstElementChild as HTMLElement;
    expect(logo.tagName).toBe("IMG");
    expect(logo).toHaveClass("bn-logo-above");
    expect(logo.nextElementSibling!.textContent).toContain(SELLER.name);
    // The picture is lifted by a negative top margin, which puts its top within 6 px of the heading's top edge — still level with the title,
    // not at the sample's lower y — and the 4 px nudge of the old rule is left as it was.
    const lift = px(rule(".billing-paper .bn-head-left .bn-logo-above"), "margin-top");
    expect(lift).toBeLessThan(0);
    expect(Math.abs(px(left, "padding-top") + lift)).toBeLessThanOrEqual(6);
    expect(px(rule(".billing-paper .bn-head-left img"), "margin-top")).toBe(-4);
    expect(BILLING_PAPER_CSS.indexOf(".billing-paper .bn-head-left .bn-logo-above {")).toBeGreaterThan(BILLING_PAPER_CSS.indexOf(".billing-paper .bn-head-left img {"));
    // The customer keeps its gap under the seller block; the right block does not move.
    expect(rule(".billing-paper .bn-customer")).toMatch(/margin-top:\s*13\.5px/);
    expect(rule(".billing-paper .bn-title")).toMatch(/margin-top:\s*12\.1px/);
    expect(rule(".billing-paper .bn-details")).toMatch(/margin-top:\s*9\.5px/);
  });

  it("no full-width rule under the heading — the table's top rule is the first one across the page", () => {
    const { container } = render(paper());
    const head = container.querySelector('[data-testid="billing-copy-original"] .bn-head') as HTMLElement;
    expect(head).not.toBeNull();
    expect(head.className).not.toMatch(/border/);
    expect(BILLING_PAPER_CSS).not.toMatch(/\.bn-head[^{]*\{[^}]*border/);
  });

  it("the customer: name, address (spaced after each label word), tax ID", () => {
    render(paper());
    expect(original().getByTestId("billing-buyer-name").textContent).toBe("คุณสมใจ");
    // Spaced after each label word, then broken at the district (a Bangkok address: before เขต).
    expect(original().getByTestId("billing-buyer-address").textContent).toBe(breakAtDistrict(spaceAddressLabels(DOC.buyerAddress)));
    expect(spaceAddressLabels(DOC.buyerAddress)).not.toBe(DOC.buyerAddress);
  });

  it("round 3: the seller's address breaks to a new line at อำเภอ, so the postcode is not left alone — on both copies", () => {
    const seller = { ...SELLER, address: "93 ถนนงามวงศ์วาน ตำบลบางเขน อำเภอเมืองนนทบุรี จ.นนทบุรี 11000" };
    render(paper({ seller }));
    for (const scope of [original(), duplicate()]) {
      const p = scope.getByTestId("billing-seller-address");
      expect(p.textContent).toBe("93 ถนน งามวงศ์วาน ตำบล บางเขน\nอำเภอ เมืองนนทบุรี จ. นนทบุรี 11000");
      // The break is a real line break in a pre-line paragraph.
      expect(p.className).toContain("whitespace-pre-line");
    }
  });

  it("round 3: a Bangkok customer's address breaks before เขต (as the sample's does); the break is made after the spacing", () => {
    render(paper());
    const p = original().getByTestId("billing-buyer-address");
    expect(p.textContent).toBe("157,159 ซอย เอกชัย 85 แขวง ท่าข้าม\nเขต บางขุนเทียน กรุงเทพมหานคร 10150");
    expect(p.className).toContain("whitespace-pre-line");
  });

  it("round 3: a customer outside Bangkok breaks before อำเภอ; one with no district is left as it was", () => {
    render(paper({ doc: { buyerAddress: "5 หมู่ 3 ต.ในเมือง อ.เมือง จ.ขอนแก่น 40000" } }));
    expect(original().getByTestId("billing-buyer-address").textContent).toBe("5 หมู่ 3 ต. ในเมือง\nอ. เมือง จ. ขอนแก่น 40000");
    cleanup();
    render(paper({ doc: { buyerAddress: "5 หมู่ 3 ต.ในเมือง จ.ขอนแก่น 40000" } }));
    expect(original().getByTestId("billing-buyer-address").textContent).toBe("5 หมู่ 3 ต. ในเมือง จ. ขอนแก่น 40000");
  });

  it("round 3: no customer address, no address line (as before)", () => {
    render(paper({ doc: { buyerAddress: "" } }));
    expect(original().queryByTestId("billing-buyer-address")).toBeNull();
  });

  it("the customer's branch, when given, follows its name in brackets like ours", () => {
    render(paper({ doc: { buyerName: "บริษัท เอ จำกัด", buyerBranch: "00000" } }));
    expect(original().getByTestId("billing-buyer-name").textContent).toBe("บริษัท เอ จำกัด (สำนักงานใหญ่)");
  });
});

describe("the items table", () => {
  it("the nine columns of the sample: # รายละเอียด จำนวน (unit, its heading empty) ราคาต่อหน่วย ส่วนลด ภาษี หัก ณ ที่จ่าย มูลค่า", () => {
    render(paper());
    const heads = [...original().getByTestId("billing-paper-items").querySelectorAll("thead th")].map((th) => th.textContent);
    expect(heads).toEqual(["#", "รายละเอียด", "จำนวน", "", "ราคาต่อหน่วย", "ส่วนลด", "ภาษี", "หัก ณ ที่จ่าย", "มูลค่า"]);
  });

  it("a fixed layout with the sample's column widths (% of the table), aligned as the sample's: # centred, รายละเอียด head centred and cells left, the unit left, the rest right", () => {
    render(paper());
    const table = original().getByTestId("billing-paper-items");
    expect(rule(".billing-paper .bn-items")).toMatch(/table-layout:\s*fixed/);
    const widths = [...table.querySelectorAll("colgroup col")].map((c) => parseFloat((c as HTMLElement).style.width));
    expect(widths).toEqual([6.31, 18.4, 9.75, 8.22, 12.99, 11.08, 9.17, 11.08, 12.99]);
    expect(widths.reduce((a, b) => a + b, 0)).toBeCloseTo(100, 1);
    const align = (cells: Element[]) => cells.map((c) => (c.className.match(/text-(left|right|center)/) ?? [])[1]);
    expect(align([...table.querySelectorAll("thead th")])).toEqual(["center", "center", "right", "left", "right", "right", "right", "right", "right"]);
    expect(align([...table.querySelectorAll("tbody tr td")])).toEqual(["center", "left", "right", "left", "right", "right", "right", "right", "right"]);
  });

  it("a rule ABOVE the heading, one BELOW it and one below EVERY item row — #d5d5d5, 1 px, no vertical lines", () => {
    const { container } = render(paper({ invoices: [SAMPLE_INVOICE, { ...SAMPLE_INVOICE, id: "i2", docNo: "INV202612080002" }] }));
    expect(BILLING_LINE).toBe("#d5d5d5");
    const head = rule(".billing-paper .bn-items thead tr");
    expect(head).toMatch(/border-top:\s*1px solid #d5d5d5/);
    expect(head).toMatch(/border-bottom:\s*1px solid #d5d5d5/);
    expect(rule(".billing-paper .bn-items .bn-row")).toMatch(/border-bottom:\s*1px solid #d5d5d5/);
    // The sub-heading of an invoice is a label, not a row of the sample: it draws no rule of its own.
    expect(BILLING_PAPER_CSS).not.toMatch(/\.bn-subhead[^{]*\{[^}]*border/);
    // No vertical line: no border-left/right and no per-cell borders.
    expect(BILLING_PAPER_CSS).not.toMatch(/border-(left|right)\s*:/);
    expect(BILLING_PAPER_CSS).not.toMatch(/\.bn-items\s+t[dh]\s*\{[^}]*border/);
    const table = container.querySelector('[data-testid="billing-copy-original"] [data-testid="billing-paper-items"]')!;
    const rows = [...table.querySelectorAll("tbody tr.bn-row")];
    expect(rows).toHaveLength(2);
    expect(table.querySelectorAll("tbody tr")).toHaveLength(4); // a sub-heading and an item row for each of the two invoices
  });

  it("one invoice: its items, no sub-heading — it looks exactly like the sample", () => {
    render(paper());
    const table = within(original().getByTestId("billing-paper-items"));
    const cells = [...table.getByText("เครื่อง Thickness 0.001 ความละเอียด").closest("tr")!.querySelectorAll("td")].map((td) => td.textContent);
    // The unit is NOT part of จำนวน: "1" there, "เครื่อง" in the column of its own.
    expect(cells).toEqual(["1", "เครื่อง Thickness 0.001 ความละเอียด", "1", "เครื่อง", "15,000.00", "", "7 %", "ไม่หัก", "15,000.00"]);
    expect(original().queryByText(/ใบแจ้งหนี้ INV/)).not.toBeInTheDocument();
  });

  it("several invoices: a small heading above each one's items — ใบแจ้งหนี้ {number} · {date} — the numbering running on", () => {
    const second: PaperInvoiceIn = {
      ...SAMPLE_INVOICE, id: "i2", docNo: "INV202612080002", issueDate: "2026-12-08", vatBaseSatang: 50_000, vatSatang: 3_500, totalSatang: 53_500, billedSatang: 53_500, serviceBaseSatang: 50_000,
      lines: [{ lineType: "service", name: "ติดตั้ง", qty: 1, unit: "งาน", unitPriceSatang: 50_000, discountSatang: 0 }, { lineType: "goods", name: "สายไฟ", qty: 2, unit: "เส้น", unitPriceSatang: 0, discountSatang: 0 }],
    };
    render(paper({ invoices: [SAMPLE_INVOICE, second], whtPercent: 3 }));
    const table = original().getByTestId("billing-paper-items");
    expect(within(table).getByText("ใบแจ้งหนี้ INV202612070001 · 07/12/2026")).toBeInTheDocument();
    expect(within(table).getByText("ใบแจ้งหนี้ INV202612080002 · 08/12/2026")).toBeInTheDocument();
    const order = [...table.querySelectorAll("tbody tr")].map((tr) => tr.textContent);
    expect(order[0]).toContain("INV202612070001");
    expect(order[1]).toContain("เครื่อง Thickness");
    expect(order[2]).toContain("INV202612080002");
    expect([order[1], order[3], order[4]].map((t) => t!.charAt(0))).toEqual(["1", "2", "3"]);
    // The service line says 3 %, the goods ไม่หัก.
    expect(within(table).getByText("ติดตั้ง").closest("tr")!.textContent).toContain("3 %");
    expect(within(table).getByText("สายไฟ").closest("tr")!.textContent).toContain("ไม่หัก");
  });

  it("a line with a description (v62) prints it under the name — as the invoice's paper does — on a line of its own; one without prints the name alone", () => {
    const inv = {
      ...SAMPLE_INVOICE,
      lines: [
        { ...SAMPLE_INVOICE.lines[0], name: "เครื่อง Thickness", detailLines: ["0.001 ความละเอียด\nรุ่นพิเศษ"] },
        { ...SAMPLE_INVOICE.lines[0], name: "สายไฟ" },
      ],
    };
    render(paper({ invoices: [inv] }));
    for (const scope of [original(), duplicate()]) {
      const rows = [...scope.getByTestId("billing-paper-items").querySelectorAll("tbody tr.bn-row")];
      const first = rows[0].querySelector("td:nth-child(2)") as HTMLElement;
      expect(first.firstChild!.textContent).toBe("เครื่อง Thickness");
      const detail = first.querySelector("span")!;
      expect(detail.textContent).toBe("0.001 ความละเอียด\nรุ่นพิเศษ");
      expect(detail.className).toContain("block");
      expect(detail.className).toContain("whitespace-pre-line");
      expect((rows[1].querySelector("td:nth-child(2)") as HTMLElement).querySelector("span")).toBeNull();
    }
  });

  it("the line's own discount is in the ส่วนลด column; a line without one leaves it empty", () => {
    const inv = { ...SAMPLE_INVOICE, vatBaseSatang: 1_450_000, vatSatang: 101_500, totalSatang: 1_551_500, billedSatang: 1_551_500, lines: [{ ...SAMPLE_INVOICE.lines[0], discountSatang: 50_000 }] };
    render(paper({ invoices: [inv] }));
    const row = original().getByText("เครื่อง Thickness 0.001 ความละเอียด").closest("tr")!;
    expect([...row.querySelectorAll("td")].map((td) => td.textContent).slice(4)).toEqual(["15,000.00", "500.00", "7 %", "ไม่หัก", "14,500.00"]);
  });

  it("a quantity like 1.5 prints as 1.5 (not 1.50, not 2)", () => {
    const inv = { ...SAMPLE_INVOICE, lines: [{ ...SAMPLE_INVOICE.lines[0], qty: 1.5, unit: "ชม." }] };
    render(paper({ invoices: [inv] }));
    const cells = [...original().getByText("เครื่อง Thickness 0.001 ความละเอียด").closest("tr")!.querySelectorAll("td")].map((td) => td.textContent);
    expect(cells.slice(2, 4)).toEqual(["1.5", "ชม."]);
  });

  it("an invoice with no VAT says - in the tax column", () => {
    const inv = { ...SAMPLE_INVOICE, vatRate: 0, vatBaseSatang: 1_500_000, vatSatang: 0, totalSatang: 1_500_000, billedSatang: 1_500_000 };
    render(paper({ invoices: [inv] }));
    expect(original().getByText("เครื่อง Thickness 0.001 ความละเอียด").closest("tr")!.textContent).toContain("-ไม่หัก");
  });

  it("a long item name wraps inside its column and leaves the rest of the row aligned to the top", () => {
    expect(rule(".billing-paper .bn-items td")).toMatch(/vertical-align:\s*top/);
  });

  it("the description cell keeps 4 pt on its left and 10 pt on its right, so a name wraps where the sample's does (เครื่อง Thickness / 0.001 ความละเอียด)", () => {
    // 5.7 px on top (step 2: the 12- and 16-item samples gave the real row pitch, 31.22 pt = 41.63 px
    // for a two-line name — 5.9 px made it 31.4 pt, a drift of 2 pt over 12 rows that tipped the totals
    // onto the next page).
    expect(rule(".billing-paper .bn-items td:nth-child(2)")).toMatch(/padding:\s*5\.7px 13\.33px 0 5\.33px/);
  });

  it("a name with no break in it (a part number, a link — up to 500 characters) wraps inside its cell instead of running over the figures beside it", () => {
    expect(rule(".billing-paper .bn-items td:nth-child(2)")).toMatch(/overflow-wrap:\s*anywhere/);
  });

  it("the # and รายละเอียด headings are centred in their cells, so neither carries the right-hand padding the figures' columns have", () => {
    expect(rule(".billing-paper .bn-items th:nth-child(-n+2)")).toMatch(/padding-right:\s*0/);
    expect(rule(".billing-paper .bn-items td:nth-child(1)")).toMatch(/padding-right:\s*0/);
  });

  it("a line with no unit leaves the unit cell empty, not a stray space after the quantity", () => {
    const inv = { ...SAMPLE_INVOICE, lines: [{ ...SAMPLE_INVOICE.lines[0], unit: "" }] };
    render(paper({ invoices: [inv] }));
    const cells = [...original().getByText("เครื่อง Thickness 0.001 ความละเอียด").closest("tr")!.querySelectorAll("td")].map((td) => td.textContent);
    expect(cells.slice(2, 4)).toEqual(["1", ""]);
  });
});

describe("the totals block", () => {
  it("the sample's rows, labels in purple, amounts then บาท", () => {
    render(paper());
    const totals = within(original().getByTestId("billing-paper-totals"));
    for (const label of ["รวมเป็นเงิน", "มูลค่าที่ไม่มี/ยกเว้นภาษี", "มูลค่าที่คำนวณภาษี", "ภาษีมูลค่าเพิ่ม", "จำนวนเงินรวมทั้งสิ้น", "หักภาษี ณ ที่จ่ายทั้งสิ้น", "ยอดจ่าย"]) {
      purple(totals.getByText(label));
    }
    expect(["รวมเป็นเงิน", "มูลค่าที่ไม่มี/ยกเว้นภาษี", "มูลค่าที่คำนวณภาษี", "ภาษีมูลค่าเพิ่ม", "จำนวนเงินรวมทั้งสิ้น", "หักภาษี ณ ที่จ่ายทั้งสิ้น", "ยอดจ่าย"].map((l) => total(totals, l))).toEqual([
      "15,000.00", "0.00", "15,000.00", "1,050.00", "16,050.00", "0.00", "16,050.00",
    ]);
    expect(totals.getByText("ยอดจ่าย").closest("[data-row]")!.textContent).toMatch(/16,050\.00\s*บาท$/);
    // No discount, deposit, credit or earlier payment: those rows are not there.
    for (const label of ["หักส่วนลด", "หักเงินมัดจำ", "หักลดหนี้", "หักรับชำระแล้ว"]) expect(totals.queryByText(label)).not.toBeInTheDocument();
  });

  it("the amount in words is that of จำนวนเงินรวมทั้งสิ้น, on the left, as the sample — 10 pt LOWER than that row, not centred on it", () => {
    render(paper());
    const words = original().getByTestId("billing-baht-text");
    expect(words).toHaveTextContent("(หนึ่งหมื่นหกพันห้าสิบบาทถ้วน)");
    expect(words.className).toContain("bn-baht");
    expect(words.className).not.toContain("self-center");
    expect(rule(".billing-paper .bn-baht")).toMatch(/position:\s*relative[^}]*top:\s*13\.33px/);
    expect(words.closest("[data-row]")!.getAttribute("data-row")).toBe("grand");
  });

  it("nothing in the totals is bold — the จำนวนเงินรวมทั้งสิ้น and ยอดจ่าย rows look like the others — and the amounts are black", () => {
    render(paper());
    const totals = original().getByTestId("billing-paper-totals");
    expect(totals.innerHTML).not.toMatch(/font-(bold|semibold|black|medium|extrabold)/);
    for (const amount of totals.querySelectorAll("[data-amount]")) expect((amount as HTMLElement).style.color).toBe("");
  });

  it("the grouping of the sample: รวมเป็นเงิน …, a gap, the three tax rows and the grand total at a looser pitch, a rule 230 pt wide on the right, then the rows that take off", () => {
    const inv: PaperInvoiceIn = { ...SAMPLE_INVOICE, discountSatang: 50_000, depositSatang: 100_000, vatBaseSatang: 1_350_000, vatSatang: 94_500, totalSatang: 1_444_500, creditedSatang: 44_500, billedSatang: 1_444_500 - 44_500 - 400_000 };
    render(paper({ invoices: [inv] }));
    const totals = original().getByTestId("billing-paper-totals");
    const rows = [...totals.children].map((c) => c.getAttribute("data-row") ?? (c.getAttribute("data-testid") === "billing-totals-rule" ? "RULE" : "?"));
    expect(rows).toEqual(["subtotal", "discount", "deposit", "exempt", "taxable", "vat", "grand", "RULE", "credited", "earlier", "wht", "payable"]);
    const rowClass = (key: string) => totals.querySelector(`[data-row="${key}"]`)!.className;
    expect(rowClass("exempt")).toContain("bn-trow-b1");
    for (const key of ["taxable", "vat", "grand"]) expect(rowClass(key)).toContain("bn-trow-b");
    for (const key of ["subtotal", "discount", "deposit", "credited", "earlier", "wht", "payable"]) expect(rowClass(key)).not.toMatch(/bn-trow-b/);
    const line = rule(".billing-paper .bn-trule");
    expect(line).toMatch(/border-top:\s*1px solid #d5d5d5/);
    expect(line).toMatch(/width:\s*306\.67px/); // 230 pt
    expect(line).toMatch(/margin-left:\s*auto/);
  });

  it("the totals' columns are the sample's: labels right-aligned in 129 pt, amounts right-aligned, บาท after them", () => {
    render(paper());
    const row = original().getByText("ยอดจ่าย").closest("[data-row]") as HTMLElement;
    expect(row.className).toContain("bn-trow");
    expect(rule(".billing-paper .bn-trow")).toMatch(/grid-template-columns:\s*1fr 172px 109\.07px 25\.6px/);
    expect([...row.children].map((c) => c.className.includes("text-right"))).toEqual([false, true, true, false]);
  });

  it("withholding on a service: หักภาษี ณ ที่จ่ายทั้งสิ้น and a ยอดจ่าย that is less", () => {
    const inv: PaperInvoiceIn = {
      ...SAMPLE_INVOICE, vatBaseSatang: 1_000_000, vatSatang: 70_000, totalSatang: 1_070_000, billedSatang: 1_070_000, serviceBaseSatang: 1_000_000,
      lines: [{ lineType: "service", name: "ติดตั้ง", qty: 1, unit: "งาน", unitPriceSatang: 1_000_000, discountSatang: 0 }],
    };
    render(paper({ invoices: [inv], whtPercent: 3 }));
    const totals = within(original().getByTestId("billing-paper-totals"));
    expect(total(totals, "หักภาษี ณ ที่จ่ายทั้งสิ้น")).toBe("300.00");
    expect(total(totals, "จำนวนเงินรวมทั้งสิ้น")).toBe("10,700.00");
    expect(total(totals, "ยอดจ่าย")).toBe("10,400.00");
  });

  it("the extra rows appear when there is something to take off: discount, deposit, credit note, what was paid before", () => {
    const inv: PaperInvoiceIn = {
      ...SAMPLE_INVOICE, discountSatang: 50_000, depositSatang: 100_000, vatBaseSatang: 1_350_000, vatSatang: 94_500, totalSatang: 1_444_500,
      creditedSatang: 44_500, billedSatang: 1_444_500 - 44_500 - 400_000,
    };
    render(paper({ invoices: [inv] }));
    const totals = within(original().getByTestId("billing-paper-totals"));
    expect(total(totals, "หักส่วนลด")).toBe("500.00");
    expect(total(totals, "หักเงินมัดจำ")).toBe("1,000.00");
    expect(total(totals, "หักลดหนี้")).toBe("445.00");
    expect(total(totals, "หักรับชำระแล้ว")).toBe("4,000.00");
    expect(total(totals, "ยอดจ่าย")).toBe("10,000.00");
  });

  it("prices that include VAT: says so, as the invoice's paper does", () => {
    const inv: PaperInvoiceIn = { ...SAMPLE_INVOICE, priceMode: "inclusive", vatBaseSatang: 1_500_000, vatSatang: 105_000, totalSatang: 1_605_000, lines: [{ ...SAMPLE_INVOICE.lines[0], unitPriceSatang: 1_605_000 }] };
    render(paper({ invoices: [inv] }));
    expect(original().getByText("ราคาสินค้า/บริการรวมภาษีมูลค่าเพิ่มแล้ว")).toBeInTheDocument();
    expect(total(within(original().getByTestId("billing-paper-totals")), "รวมเป็นเงิน")).toBe("16,050.00");
  });

  it("a mix of inclusive and exclusive invoices tags the inclusive one's heading instead", () => {
    const inclusive: PaperInvoiceIn = { ...SAMPLE_INVOICE, id: "i2", docNo: "INV202612080002", priceMode: "inclusive", lines: [{ ...SAMPLE_INVOICE.lines[0], unitPriceSatang: 1_605_000 }] };
    render(paper({ invoices: [SAMPLE_INVOICE, inclusive] }));
    expect(original().queryByText("ราคาสินค้า/บริการรวมภาษีมูลค่าเพิ่มแล้ว")).not.toBeInTheDocument();
    expect(original().getByText(/ใบแจ้งหนี้ INV202612080002 · .* · ราคารวมภาษี/)).toBeInTheDocument();
  });
});

describe("หมายเหตุ", () => {
  it("a purple heading, the note under it in black — neither bold", () => {
    render(paper());
    purple(original().getByText("หมายเหตุ"));
    expect(original().getByText("หมายเหตุ").className).not.toMatch(/font-/);
    expect(original().getByText("เดี๋ยวค่อยเก็บเงิน")).toBeInTheDocument();
    expect((original().getByText("เดี๋ยวค่อยเก็บเงิน") as HTMLElement).style.color).toBe("");
  });

  it("keeps the note's line breaks, and is not there at all without a note", () => {
    render(paper({ doc: { note: "บรรทัดหนึ่ง\nบรรทัดสอง" } }));
    expect(original().getByText(/บรรทัดหนึ่ง/)).toHaveClass("whitespace-pre-line");
    cleanup();
    render(paper({ doc: { note: "" } }));
    expect(original().queryByText("หมายเหตุ")).not.toBeInTheDocument();
  });
});

describe("the signatures", () => {
  it("ในนาม {customer}: ผู้รับวางบิล + วันที่ | ในนาม {us}: ผู้วางบิล + วันที่ — and the old third box is gone", () => {
    const { container } = render(paper());
    const sig = within(original().getByTestId("billing-signatures"));
    const sides = original().getByTestId("billing-signatures").children;
    expect(sides).toHaveLength(2);
    expect(sides[0].textContent).toBe("ในนาม คุณสมใจผู้รับวางบิลวันที่");
    expect(sides[1].textContent).toBe("ในนาม บริษัท โปรฟิน แล็บสเกล จำกัดผู้วางบิลวันที่");
    expect(sig.getAllByText("วันที่")).toHaveLength(2);
    expect(container.textContent).not.toContain("นัดรับเช็ค");
    expect(container.textContent).not.toContain("นัดชำระ");
  });

  it("our side is flush RIGHT, the customer's flush left, as the sample; each side is a pair of lines (ผู้… and วันที่) of 95 pt, 10 pt apart", () => {
    render(paper());
    const [theirs, ours] = [...original().getByTestId("billing-signatures").children] as HTMLElement[];
    expect(ours.className).toContain("ml-auto");
    expect(ours.className).toContain("bn-sig-right");
    expect(theirs.className).not.toContain("ml-auto");
    for (const side of [theirs, ours]) {
      expect(side.querySelectorAll(".bn-sig-line")).toHaveLength(2);
      expect(side.querySelectorAll(".bn-sig-box")).toHaveLength(2);
    }
    expect(rule(".billing-paper .bn-sig-line")).toMatch(/border-top:\s*1px solid #d5d5d5/);
    expect(rule(".billing-paper .bn-sig-box")).toMatch(/width:\s*126\.67px/); // 95 pt
    expect(rule(".billing-paper .bn-sig-pair")).toMatch(/gap:\s*13\.33px/); // 10 pt
    // The sample's own right pair is 95 + 90 pt, so its lines end 5 pt inside the margin.
    expect(rule(".billing-paper .bn-sig-right .bn-sig-box:last-child")).toMatch(/width:\s*120px/);
    expect(rule(".billing-paper .bn-sig-right")).toMatch(/padding-right:\s*6\.67px/);
    // "ในนาม {us}" itself ends at the right edge too — the side is a column whose items sit flush right.
    expect(rule(".billing-paper .bn-sig-right")).toMatch(/flex-direction:\s*column[^}]*align-items:\s*flex-end/);
    // Lines are not grey-500 any more.
    expect(original().getByTestId("billing-signatures").innerHTML).not.toMatch(/border-gray/);
  });

  it("they sit at the foot of the sheet, as the sample's: pinned from the sheet's top (not the flow), so the foot is the same on every sheet", () => {
    render(paper());
    expect(original().getByTestId("billing-signatures").className).toContain("bn-sign");
    expect(rule(".billing-paper .bn-sign")).toMatch(
      new RegExp(`position:\\s*absolute;\\s*top:\\s*${BILLING_SHEET.signTopPx}px`),
    );
    // The sheet is the positioning box.
    expect(rule(".billing-paper .bn-sheet")).toMatch(/position:\s*relative/);
  });

  it("the paper's margin is the sample's 12.7 mm each side, built into the sheet; the root's shared 10 mm print padding is taken off for THIS paper only", () => {
    expect(rule(".billing-paper .bn-sheet")).toMatch(/padding:\s*12\.7mm 12\.7mm 0/);
    expect(PRINT_CSS).toMatch(/\[data-print-root\]\.billing-paper\s*\{[^}]*padding:\s*0 !important/);
    // The shared stylesheet's 10 mm is not touched (it is also the invoice's, the receipt's and the credit note's).
    expect(PAPER_PRINT_CSS).toMatch(/padding:\s*10mm !important/);
  });

  it("nothing of the old paper is left: no ลำดับ / จำนวนเงิน table of invoice numbers, no 'รวม N ใบ'", () => {
    const { container } = render(paper());
    expect(container.textContent).not.toContain("เลขที่ใบแจ้งหนี้");
    expect(container.textContent).not.toMatch(/รวม \d+ ใบ/);
  });
});

describe("a cancelled note", () => {
  it("has ยกเลิก across it, on both copies", () => {
    render(paper({ doc: { status: "void" } }));
    expect(original().getByText("ยกเลิก")).toBeInTheDocument();
    expect(duplicate().getByText("ยกเลิก")).toBeInTheDocument();
  });
});

/** The sfnt header of a font file: its outline kind, table tags, and what decides the layout (em, glyph count, line metrics, advance widths). */
function readFont(file: string) {
  const b = fs.readFileSync(file);
  const tables: Record<string, number> = {};
  for (let i = 0; i < b.readUInt16BE(4); i++) tables[b.toString("latin1", 12 + 16 * i, 16 + 16 * i)] = b.readUInt32BE(12 + 16 * i + 8);
  const widths: number[] = [];
  for (let i = 0; i < b.readUInt16BE(tables.hhea + 34); i++) widths.push(b.readUInt16BE(tables.hmtx + 4 * i));
  return {
    version: b.readUInt32BE(0),
    tags: Object.keys(tables),
    unitsPerEm: b.readUInt16BE(tables.head + 18),
    glyphs: b.readUInt16BE(tables.maxp + 4),
    ascender: b.readInt16BE(tables.hhea + 4),
    descender: b.readInt16BE(tables.hhea + 6),
    widths: createHash("sha256").update(widths.join(",")).digest("hex").slice(0, 16),
  };
}

describe("the font — CS ChatThai, this paper only", () => {
  it("regular 400 and bold 700 from /fonts/cs-chatthai/ as TrueType files, shown at once then swapped in (font-display: swap)", () => {
    expect(BILLING_PAPER_CSS).toMatch(/@font-face\s*\{[^}]*font-family:\s*"CS ChatThai"[^}]*src:\s*url\("\/fonts\/cs-chatthai\/CSChatThai\.ttf"\)\s*format\("truetype"\)[^}]*font-weight:\s*400[^}]*font-display:\s*swap/);
    expect(BILLING_PAPER_CSS).toMatch(/@font-face\s*\{[^}]*font-family:\s*"CS ChatThai"[^}]*src:\s*url\("\/fonts\/cs-chatthai\/CSChatThai-Bold\.ttf"\)\s*format\("truetype"\)[^}]*font-weight:\s*700[^}]*font-display:\s*swap/);
    expect(BILLING_PAPER_CSS).not.toMatch(/\.otf|format\("opentype"\)/);
  });

  // The owner (2026-12-08): our PDF's text looked thinner and greyer than FlowAccount's on screen. The shapes were the same;
  // Chrome's print-to-PDF turns a font with CFF (PostScript) outlines — the published .otf — into Type3 glyphs (drawn
  // shapes), which PDF viewers draw softer than a real font. With TrueType outlines Chrome embeds the font itself
  // (CIDFontType2, as FlowAccount's PDF has it), drawn crisp and dark. The files are the published ones, converted.
  it.each([
    ["CSChatThai.ttf", "299e73e064174c4c"],
    ["CSChatThai-Bold.ttf", "a1ef50d62952c6f3"],
  ])("%s has TrueType outlines (no CFF), the Thai mark tables, and the published font's em, glyphs, line metrics and widths — so nothing on the paper moves", (file, widths) => {
    const font = readFont(path.join(process.cwd(), "public", "fonts", "cs-chatthai", file));
    expect(font.version).toBe(0x00010000);
    expect(font.tags).toEqual(expect.arrayContaining(["glyf", "loca", "GSUB", "GPOS", "GDEF", "cmap", "hmtx", "OS/2", "name"]));
    expect(font.tags).not.toContain("CFF ");
    // As measured off the CSChatThai 2.0 package's .otf (the widths: a hash of every advance width, in order).
    expect(font).toMatchObject({ unitsPerEm: 1000, glyphs: 199, ascender: 857, descender: -438, widths });
  });

  it("only the TrueType files are served — the .otf copies are gone", () => {
    const files = fs.readdirSync(path.join(process.cwd(), "public", "fonts", "cs-chatthai")).sort();
    expect(files).toEqual(["CREDITS.txt", "CSChatThai-Bold.ttf", "CSChatThai.ttf"]);
  });

  it("is used by the billing paper only — through its own class, never a selector that reaches the other papers or the page", () => {
    expect(BILLING_PAPER_CSS).toMatch(/\.billing-paper\s*\{[^}]*font-family:\s*"CS ChatThai"/);
    const rules = BILLING_PAPER_CSS.replace(/@font-face\s*\{[^}]*\}/g, "");
    for (const selector of rules.match(/[^{}@]+(?=\{)/g) ?? []) {
      const s = selector.trim();
      if (!s || /^media\b|^\d|^(from|to)$/.test(s)) continue;
      expect(s, `selector "${s}"`).toMatch(/\.(billing-paper|bn-)|\[data-print-root\]\.billing-paper/);
    }
    const { container } = render(paper());
    expect(container.querySelector("[data-print-root]")!.className).toContain("billing-paper");
  });

  it("the files are in the project with the attribution the licence (CC BY 4.0) asks for", () => {
    const dir = path.join(process.cwd(), "public", "fonts", "cs-chatthai");
    expect(fs.statSync(path.join(dir, "CSChatThai.ttf")).size).toBeGreaterThan(10_000);
    expect(fs.statSync(path.join(dir, "CSChatThai-Bold.ttf")).size).toBeGreaterThan(10_000);
    const credits = fs.readFileSync(path.join(dir, "CREDITS.txt"), "utf8");
    for (const needle of ["CS ChatThai", "Chanok Samiti", "BoonUni", "CC BY 4.0", "https://creativecommons.org/licenses/by/4.0/"]) expect(credits).toContain(needle);
    // CC BY 4.0 asks that a change be indicated: the files are converted to TrueType outlines, and the credit says so.
    expect(credits).toMatch(/CSChatThai\.ttf/);
    expect(credits).toMatch(/CSChatThai-Bold\.ttf/);
    expect(credits).toMatch(/converted/i);
    expect(credits).toMatch(/TrueType/);
    expect(credits).not.toMatch(/files are unmodified copies/);
  });
});

describe("the purple", () => {
  it("is one constant — the sample's own, measured off its PDF (#754595)", () => {
    expect(BILLING_PURPLE).toBe("#754595");
    expect(BILLING_PAPER_CSS).not.toMatch(/#7B4B9C/i);
  });
});

describe("the text exactly like the sample's: ONE weight (nothing bold), three sizes, black and purple", () => {
  it("every ordinary text is 15 px regular black; the title is 28 px, ต้นฉบับ / สำเนา 16 px — and no other size is set on the paper", () => {
    const base = rule(".billing-paper");
    expect(base).toMatch(/font-size:\s*15px/);
    expect(base).toMatch(/line-height:\s*1\.165/);
    expect(base).toMatch(/font-weight:\s*400/);
    expect(base).toMatch(/[^-]color:\s*#000000/);
    expect(rule(".billing-paper .bn-title")).toMatch(/font-size:\s*28px/);
    expect(rule(".billing-paper .bn-copy-word")).toMatch(/font-size:\s*16px/);
    // The one other size: the invoice's smaller title (17 pt = 22.67 px), set only on a paper that asks for it (`.bn-title-small`).
    expect(rule(".billing-paper .bn-title-small")).toMatch(/font-size:\s*22\.67px/);
    // …on a 24 px line: measured in Chrome against the sample, that puts the title, the copy word and the details box within 0.5 pt.
    expect(rule(".billing-paper .bn-title-small")).toMatch(/line-height:\s*24px/);
    const sizes = [...BILLING_PAPER_CSS.matchAll(/font-size:\s*([^;}]+)/g)].map((m) => m[1].trim());
    expect(sizes.sort()).toEqual(["15px", "16px", "22.67px", "28px"]);
  });

  it("the table's heading cells are regular too (a <th> is bold by default)", () => {
    expect(rule(".billing-paper .bn-items th")).toMatch(/font-weight:\s*400/);
  });

  it("no bold anywhere on the paper — no font-bold / semibold / black / medium class on any element but the red stamp of a cancelled note", () => {
    for (const status of ["issued", "void"]) {
      const { container } = render(paper({ doc: { status }, invoices: [SAMPLE_INVOICE, { ...SAMPLE_INVOICE, id: "i2", docNo: "INV202612080002" }], whtPercent: 3 }));
      for (const el of paperElements(container)) {
        expect(typeof el.className === "string" ? el.className : "", `<${el.tagName.toLowerCase()}> of the ${status} note`).not.toMatch(/\bfont-(bold|semibold|black|medium|extrabold)\b/);
      }
      expect(container.querySelector("strong, b")).toBeNull();
      cleanup();
    }
    // The stylesheet sets no weight but 400, except the bold @font-face (the stamp's face).
    const rules = BILLING_PAPER_CSS.replace(/@font-face\s*\{[^}]*\}/g, "");
    expect([...rules.matchAll(/font-weight:\s*([^;}]+)/g)].map((m) => m[1].trim()).every((w) => w === "400")).toBe(true);
  });

  it("no grey text and no size utility on the paper: names, addresses, the tax ID line and the sub-headings are plain black at 15 px", () => {
    const { container } = render(paper({ invoices: [SAMPLE_INVOICE, { ...SAMPLE_INVOICE, id: "i2", docNo: "INV202612080002", priceMode: "inclusive" }] }));
    for (const el of paperElements(container)) {
      const cls = typeof el.className === "string" ? el.className : "";
      expect(cls, `<${el.tagName.toLowerCase()} class="${cls}">`).not.toMatch(/\btext-(gray|slate|zinc|neutral|stone|red|sky|green)-\d+/);
      expect(cls, `<${el.tagName.toLowerCase()} class="${cls}">`).not.toMatch(/\btext-(xs|sm|base|lg|xl|\dxl|\[[^\]]+\])(?=\s|$)/);
    }
    // The root no longer carries the old 14 px / relaxed leading / grey-900 either.
    const root = container.querySelector("[data-print-root]")!.className;
    expect(root).not.toMatch(/text-\[14px\]|leading-relaxed|text-gray-900/);
  });

  it("the only coloured text is the purple — every colour set inline on the paper is #754595", () => {
    const { container } = render(paper({ invoices: [SAMPLE_INVOICE, { ...SAMPLE_INVOICE, id: "i2", docNo: "INV202612080002" }] }));
    const ref = document.createElement("i");
    ref.style.color = BILLING_PURPLE;
    const colours = paperElements(container).map((el) => el.style?.color).filter(Boolean);
    expect(colours.length).toBeGreaterThan(10);
    for (const c of colours) expect(c).toBe(ref.style.color);
  });

  it("the totals' labels, ลูกค้า and หมายเหตุ are purple; the values beside them black", () => {
    render(paper());
    purple(original().getByText("ลูกค้า"));
    purple(original().getByText("หมายเหตุ"));
    expect((original().getByTestId("billing-buyer-name") as HTMLElement).style.color).toBe("");
    expect((original().getByTestId("billing-seller-name") as HTMLElement).style.color).toBe("");
    expect(original().getByTestId("billing-seller-name").className).not.toMatch(/font-|text-/);
    expect(original().getByTestId("billing-buyer-name").className).not.toMatch(/font-|text-/);
  });

  it("the sub-heading of an invoice (when several are billed) is the same size, black, regular", () => {
    render(paper({ invoices: [SAMPLE_INVOICE, { ...SAMPLE_INVOICE, id: "i2", docNo: "INV202612080002" }] }));
    const cell = original().getByText("ใบแจ้งหนี้ INV202612070001 · 07/12/2026");
    expect(cell.className).not.toMatch(/text-|font-/);
  });

  it("every line on the paper is the sample's 1 px #d5d5d5 — nowhere another grey, no border-gray utility inside the sheet", () => {
    const colours = [...BILLING_PAPER_CSS.matchAll(/border[a-z-]*:\s*[^;}]*?(#[0-9a-fA-F]{3,8})/g)].map((m) => m[1].toLowerCase());
    expect(colours.length).toBeGreaterThan(5);
    expect(new Set(colours)).toEqual(new Set(["#d5d5d5"]));
    const { container } = render(paper());
    const inner = [...container.querySelectorAll('[data-testid^="billing-copy-"] *')] as HTMLElement[];
    for (const el of inner) expect(typeof el.className === "string" ? el.className : "").not.toMatch(/\bborder(-[a-z]+)?-(gray|slate|zinc)-\d+|\bborder-[btlr]\b|\bborder-y\b/);
  });
});

// ── Our side's signature picture and date (the owner, 2026-12-16) ──
describeOurSignature({
  paper: "the billing note's paper",
  prefix: "billing",
  role: "ผู้วางบิล",
  roleConstant: BILLING_OUR_SIGN_ROLE,
  draw: (fields) => <BillingNotePaper seller={SELLER} doc={{ ...DOC, ...fields }} invoices={[SAMPLE_INVOICE]} whtPercent={0} />,
});
