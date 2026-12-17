/**
 * The purchase order's paper (app/purchase-order/PurchaseOrderPaper.tsx, step D.1) — the ใบสั่งซื้อ drawn on the shared A4 SheetPaper from the
 * owner's FlowAccount sample (2026-12-17): the PINK #E72168 title and labels, the new PROFINLAB logo ABOVE our name, no triangle, ONE paper
 * (no copy), the supplier's block labelled ผู้จำหน่าย, the eight columns of the accounting papers, and a foot of TWO blocks — the supplier's
 * (ผู้ขาย) and ours (ผู้อนุมัติ, with the approver's picture when one was picked).
 *
 * What is printed is `poPaperParts` (lib/poPaper.test.ts); the sheet machinery itself is guarded in accountingSheetPaper.test.tsx.
 */
import { createRef } from "react";
import { render, within, cleanup } from "@testing-library/react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import PurchaseOrderPaper, { type PurchaseOrderPaperHandle } from "@/app/purchase-order/PurchaseOrderPaper";
import type { PoItem, PoState } from "@/app/purchase-order/poTypes";
import { measureBillingPaper } from "@/app/accounting/billing-notes/measureBillingPaper";
import { PURCHASE_ORDER_PINK } from "@/app/accounting/billing-notes/billingPaperStyle";
import { BUILTIN_LOGO_URL } from "@/app/lib/quotationLogo";

// jsdom has no layout: without a measure the paper is one sheet.
vi.mock("@/app/accounting/billing-notes/measureBillingPaper", () => ({ measureBillingPaper: vi.fn(() => null) }));
const measure = vi.mocked(measureBillingPaper);

const PINK_RGB = "rgb(231, 33, 104)";
const SIGNATURE = "https://res.cloudinary.com/demo/image/upload/v1700000000/samples/mycom/signatures/somsri.png";

const item = (over: Partial<PoItem> = {}): PoItem => ({ id: "i1", name: "เครื่องชั่ง", description: "", qty: 1, unit: "เครื่อง", unitPrice: 1000, ...over });

const PO: PoState = {
  id: "po1",
  docNo: "PO071226-22",
  docDate: "2026-12-07",
  deliveryDate: "2026-12-20",
  issuedBy: "คุณวิชัย ยอดขาย",
  companyTaxId: "",
  supplierCompany: "บริษัท ซัพพลาย จำกัด",
  supplierContact: "สมใจ ใจดี",
  supplierPhone: "0812345678",
  supplierEmail: "somjai@supply.co.th",
  supplierAddress: "157,159 ซอยเอกชัย 85 แขวงท่าข้าม เขตบางขุนเทียน กรุงเทพมหานคร 10150",
  supplierTaxId: "0105551132071",
  items: [item(), item({ id: "i2", name: "ตุ้มน้ำหนัก", description: "ชุด 1 กก.", qty: 2, unitPrice: 500, discount: 50 })],
  discount: 0,
  discountType: "amount",
  vatEnabled: true,
  totalsVersion: 2,
  paymentTerms: "ชำระเงิน 100% ก่อนส่งมอบสินค้า",
  deliveryTerms: "30-45 วัน หลังยืนยันคำสั่งซื้อ",
  note: "ส่งของตอนเช้า",
  approverId: "s2",
  approverName: "คุณสมศรี ผู้อนุมัติ",
  approverSignatureUrl: SIGNATURE,
};
const PROFILE = { address: "93 ซอยงามวงศ์วาน 6 แยก 19 ถนนงามวงศ์วาน\nตำบลบางเขน อำเภอเมืองนนทบุรี จ.นนทบุรี 11000", phone: "0620129895" };

const paper = (over: Partial<PoState> = {}, props: { cancelled?: boolean; printable?: boolean } = {}) => (
  <PurchaseOrderPaper po={{ ...PO, ...over }} profile={PROFILE} {...props} />
);

beforeEach(() => measure.mockReturnValue(null));
afterEach(cleanup);

const root = () => document.querySelector('[data-testid="po-paper"]') as HTMLElement;
const original = () => within(document.querySelector('[data-testid="po-copy-original"]') as HTMLElement);
const sheet = () => document.querySelector('[data-testid="po-copy-original"] [data-testid="po-sheet"]') as HTMLElement;
const detailsBox = () => sheet().querySelector("dl.bn-details") as HTMLElement;
const afterBox = () => sheet().querySelector("dl.bn-details-after") as HTMLElement | null;
const signatures = () => document.querySelector('[data-testid="po-signatures"]') as HTMLElement;
/** The value cell of a row of a details list, found by its label. */
const valueOf = (box: HTMLElement, label: string) => {
  const dt = [...box.querySelectorAll("dt")].find((el) => el.textContent === label) as HTMLElement;
  return dt.nextElementSibling as HTMLElement;
};

describe("PurchaseOrderPaper — one paper in the owner's FlowAccount look", () => {
  it("the pink is #E72168", () => {
    expect(PURCHASE_ORDER_PINK).toBe("#E72168");
  });

  it("is ONE paper: the root is `bn-single`, there is no copy section, no copy word, no ต้นฉบับ / สำเนา", () => {
    render(paper());
    expect(root().classList.contains("bn-single")).toBe(true);
    expect(document.querySelector('[data-testid="po-copy-duplicate"]')).toBeNull();
    expect(document.querySelector('[data-testid="po-copy-label"]')).toBeNull();
    expect(root().textContent).not.toContain("ต้นฉบับ");
    expect(root().textContent).not.toContain("สำเนา");
  });

  it("has NO triangle at the top right (nor the copy's corner)", () => {
    render(paper());
    expect(document.querySelector('[data-testid="po-copy-corner"]')).toBeNull();
    expect(sheet().querySelector("svg")).toBeNull();
    expect(sheet().querySelector("polygon")).toBeNull();
  });

  it("is the print root by default — and a paper that is only looked at is not", () => {
    render(paper());
    expect(root().hasAttribute("data-print-root")).toBe(true);
    cleanup();
    render(paper({}, { printable: false }));
    expect(root().hasAttribute("data-print-root")).toBe(false);
  });

  it("has the title ใบสั่งซื้อ, large, in the pink — and nothing in English", () => {
    render(paper());
    const title = original().getByText("ใบสั่งซื้อ");
    expect(title.className).toContain("bn-title");
    expect(title.className).not.toContain("bn-title-small");
    expect(title.style.color).toBe(PINK_RGB);
    expect(root().textContent).not.toMatch(/PURCHASE ORDER/i);
    expect(root().textContent).not.toMatch(/PROFIN LAB SCALE/i);
  });

  it("draws the new PROFINLAB logo ABOVE our name, on the sheet — and not the website's logo beside it", () => {
    render(paper());
    const logos = sheet().querySelectorAll("img.bn-logo-above");
    expect(logos).toHaveLength(1);
    expect(logos[0].getAttribute("src")).toBe(BUILTIN_LOGO_URL);
    expect(sheet().querySelector("img:not(.bn-logo-above):not([data-bn-signature])")).toBeNull();
  });

  it("every label is pink: the details, the supplier's, the second group, the totals and หมายเหตุ", () => {
    render(paper());
    for (const dt of detailsBox().querySelectorAll("dt")) expect((dt as HTMLElement).style.color).toBe(PINK_RGB);
    for (const dt of (afterBox() as HTMLElement).querySelectorAll("dt")) expect((dt as HTMLElement).style.color).toBe(PINK_RGB);
    expect((original().getByText("ผู้จำหน่าย") as HTMLElement).style.color).toBe(PINK_RGB);
    expect((original().getByText("หมายเหตุ") as HTMLElement).style.color).toBe(PINK_RGB);
    const totals = original().getByTestId("po-paper-totals");
    const labels = [...totals.querySelectorAll(".bn-tl")] as HTMLElement[];
    expect(labels.length).toBeGreaterThan(0);
    for (const label of labels) expect(label.style.color).toBe(PINK_RGB);
  });

  it("the supplier's block says ผู้จำหน่าย — and the word ลูกค้า is nowhere on the paper", () => {
    render(paper());
    expect(original().getByText("ผู้จำหน่าย")).toBeTruthy();
    expect(root().textContent).not.toContain("ลูกค้า");
  });
});

describe("PurchaseOrderPaper — the heading", () => {
  it("prints our company with (สำนักงานใหญ่), the profile's address, the FIXED tax id and the phone", () => {
    render(paper({ companyTaxId: "999" }));
    expect(original().getByTestId("po-seller-name").textContent).toContain("บริษัท โปรฟิน แล็บสเกล จำกัด");
    expect(original().getByTestId("po-seller-name").textContent).toContain("สำนักงานใหญ่");
    const address = original().getByTestId("po-seller-address");
    expect(address.textContent).toContain("93 ซอย");
    expect(address.textContent).toContain("ตำบล บางเขน");
    expect(sheet().textContent).toContain("0125569024424");
    expect(sheet().textContent).not.toContain("999");
    expect(sheet().textContent).toContain("โทร. 062-012-9895");
  });

  it("prints the supplier's company, address and tax id — and NOT the contact in that block", () => {
    render(paper());
    expect(original().getByTestId("po-buyer-name").textContent).toBe("บริษัท ซัพพลาย จำกัด");
    expect(original().getByTestId("po-buyer-address").textContent).toContain("157,159");
    const block = sheet().querySelector(".bn-customer") as HTMLElement;
    expect(block.textContent).toContain("0105551132071");
    expect(block.textContent).not.toContain("สมใจ");
    expect(block.textContent).not.toContain("081-234-5678");
  });

  it("the ruled box: เลขที่, วันที่, กำหนดรับสินค้า, ผู้สั่งซื้อ — the dates as dd/mm/yyyy", () => {
    render(paper());
    expect([...detailsBox().querySelectorAll("dt")].map((el) => el.textContent)).toEqual(["เลขที่", "วันที่", "กำหนดรับสินค้า", "ผู้สั่งซื้อ"]);
    expect(valueOf(detailsBox(), "เลขที่").textContent).toBe("PO071226-22");
    expect(valueOf(detailsBox(), "วันที่").textContent).toBe("07/12/2026");
    expect(valueOf(detailsBox(), "กำหนดรับสินค้า").textContent).toBe("20/12/2026");
    expect(valueOf(detailsBox(), "ผู้สั่งซื้อ").textContent).toBe("คุณวิชัย ยอดขาย");
  });

  it("the second group under the box: ผู้ติดต่อ (with คุณ), เบอร์โทร, อีเมล of the supplier", () => {
    render(paper());
    const box = afterBox() as HTMLElement;
    expect([...box.querySelectorAll("dt")].map((el) => el.textContent)).toEqual(["ผู้ติดต่อ", "เบอร์โทร", "อีเมล"]);
    expect(valueOf(box, "ผู้ติดต่อ").textContent).toBe("คุณสมใจ ใจดี");
    expect(valueOf(box, "เบอร์โทร").textContent).toBe("081-234-5678");
    expect(valueOf(box, "อีเมล").textContent).toBe("somjai@supply.co.th");
  });

  it("with no contact, phone or e-mail there is no second group at all", () => {
    render(paper({ supplierContact: "", supplierPhone: "", supplierEmail: "" }));
    expect(afterBox()).toBeNull();
  });
});

describe("PurchaseOrderPaper — the items and the totals", () => {
  it("the table has the accounting papers' eight columns, as the sample has them", () => {
    render(paper());
    const heads = [...sheet().querySelectorAll("table.bn-items thead th")].map((th) => th.textContent ?? "");
    // The unit has a column of its own, its heading empty.
    expect(heads.filter((text) => text !== "")).toEqual(["#", "รายละเอียด", "จำนวน", "ราคาต่อหน่วย", "ส่วนลด", "ภาษี", "หัก ณ ที่จ่าย", "มูลค่า"]);
    expect(heads).toHaveLength(9);
  });

  it("is ONE group: no sub-heading above the items", () => {
    render(paper());
    expect(sheet().querySelector("tr.bn-subhead")).toBeNull();
  });

  it("one row per item: the name with its description under it, the discount, 7 %, ไม่หัก and the net value", () => {
    render(paper());
    const rows = sheet().querySelectorAll("tr.bn-row");
    expect(rows).toHaveLength(2);
    expect(rows[1].textContent).toContain("ตุ้มน้ำหนัก");
    expect(rows[1].textContent).toContain("ชุด 1 กก.");
    expect(rows[1].textContent).toContain("50.00");
    expect(rows[1].textContent).toContain("7 %");
    expect(rows[1].textContent).toContain("ไม่หัก");
    expect(rows[1].textContent).toContain("950.00");
  });

  it("the totals: the accounting papers' rows, the amount in Thai words from the total, and ยอดจ่าย", () => {
    render(paper());
    // 1,000.00 + 950.00 = 1,950.00; VAT 136.50; 2,086.50
    const totals = original().getByTestId("po-paper-totals");
    expect([...totals.querySelectorAll("[data-row]")].map((el) => el.getAttribute("data-row"))).toEqual(["subtotal", "exempt", "taxable", "vat", "grand", "wht", "payable"]);
    expect(totals.textContent).toContain("2,086.50");
    expect(original().getByTestId("po-baht-text").textContent).toMatch(/^\(.+\)$/);
  });

  it("หมายเหตุ is the PO's note — and the payment / delivery terms are never printed", () => {
    render(paper());
    const note = sheet().querySelector(".bn-note") as HTMLElement;
    expect(note.textContent).toContain("ส่งของตอนเช้า");
    expect(root().textContent).not.toContain("ก่อนส่งมอบสินค้า");
    expect(root().textContent).not.toContain("30-45");
  });

  it("no note: no หมายเหตุ block", () => {
    render(paper({ note: "" }));
    expect(sheet().querySelector(".bn-note")).toBeNull();
  });
});

describe("PurchaseOrderPaper — the foot: two signature blocks", () => {
  it("the supplier's (ในนาม … / ผู้ขาย) on the left and ours (ในนาม our company / ผู้อนุมัติ) on the right, each with its วันที่ line", () => {
    render(paper());
    const [left, right] = [...signatures().children] as HTMLElement[];
    expect(signatures().children).toHaveLength(2);
    expect(left.textContent).toContain("ในนาม บริษัท ซัพพลาย จำกัด");
    expect(left.textContent).toContain("ผู้ขาย");
    expect(left.textContent).toContain("วันที่");
    expect(right.classList.contains("bn-sig-right")).toBe(true);
    expect(right.textContent).toContain("ในนาม บริษัท โปรฟิน แล็บสเกล จำกัด");
    expect(right.textContent).toContain("ผู้อนุมัติ");
    expect(right.textContent).toContain("วันที่");
  });

  it("prints no name under either block (the two-block foot has none)", () => {
    render(paper());
    expect(signatures().textContent).not.toContain("คุณสมศรี");
  });

  it("the approver's picture stands on OUR block's line — and the supplier's block has none", () => {
    render(paper());
    const [left, right] = [...signatures().children] as HTMLElement[];
    const pictures = right.querySelectorAll("img[data-bn-signature]");
    expect(pictures).toHaveLength(1);
    expect(pictures[0].getAttribute("src")).toContain("samples/mycom/signatures/somsri.png");
    expect(left.querySelector("img")).toBeNull();
  });

  it("no picture is printed with no approver name, or with an address that is no signature picture", () => {
    render(paper({ approverName: "" }));
    expect(signatures().querySelector("img")).toBeNull();
    cleanup();
    render(paper({ approverSignatureUrl: "https://evil.example.com/samples/mycom/signatures/x.png" }));
    expect(signatures().querySelector("img")).toBeNull();
    cleanup();
    render(paper({ approverName: undefined, approverSignatureUrl: undefined }));
    expect(signatures().querySelector("img")).toBeNull();
  });
});

describe("PurchaseOrderPaper — cancelled, and the handle", () => {
  it("a cancelled PO carries the ยกเลิก stamp; a live one does not", () => {
    render(paper());
    expect(document.querySelector('[data-testid="po-void-mark"]')).toBeNull();
    cleanup();
    render(paper({}, { cancelled: true }));
    expect(document.querySelector('[data-testid="po-void-mark"]')?.textContent).toBe("ยกเลิก");
  });

  it("gives the page the paper's handle for the print button", () => {
    const ref = createRef<PurchaseOrderPaperHandle>();
    render(<PurchaseOrderPaper po={PO} profile={PROFILE} ref={ref} />);
    expect(typeof ref.current?.prepareForPrint).toBe("function");
  });
});
