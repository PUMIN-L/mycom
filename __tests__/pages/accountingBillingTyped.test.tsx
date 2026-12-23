/**
 * A billing note of typed items (owner, 2026-12-08: "ใบวางบิลสร้างใหม่เองได้โดยที่ไม่ต้องมีใบแจ้งหนี้ค้างชำระ"), through the real pages:
 *  • making one: a switch at the top of the new page (the customer's open invoices / typed items), the invoice's
 *    editor in its billing mode — no tax-invoice tick, machine, PO no., project, deposit, preview — one button
 *    that issues the note; nothing is sent before it is complete;
 *  • editing one: the same editor, opened with the note's own items, saving with PUT and the page's updatedAt;
 *  • one note: the paper of its own items, a statement (แจ้งยอด) that cannot be paid — no invoices, no payments;
 *  • the list: "พิมพ์รายการเอง" where an invoice-based note says how many invoices.
 */
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const router = { push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() };
let params: Record<string, string> = {};
let search = new URLSearchParams();
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => "/accounting/billing-notes",
  useSearchParams: () => search,
  useParams: () => params,
}));

import BillingNoteListPage from "@/app/accounting/billing-notes/page";
import NewBillingNotePage from "@/app/accounting/billing-notes/new/page";
import BillingNotePage from "@/app/accounting/billing-notes/[id]/page";
import EditBillingNotePage from "@/app/accounting/billing-notes/[id]/edit/page";

const SELLER = { name: "บริษัท โปรฟิน แล็บ จำกัด", address: "93 นนทบุรี", taxId: "0107537000114", branchCode: "00000", phone: "", email: "" };
const SETTINGS = { seller: SELLER, sellerVersionId: "v1", vatRate: 7, creditDays: 30, bankAccounts: [] };
const PEOPLE = [{ id: "sp1", name: "Pumin Lomwong" }, { id: "sp2", name: "สมหญิง ขายเก่ง" }];
const COMPANIES = [{ id: "co1", name: "บริษัท เอ จำกัด", taxId: "0107537000114", branchCode: "00000" }];

/** The note as the API answers it: 2 × 1,000.00 of goods + 1 × 500.00 of service = 2,500.00 + VAT 175.00 = 2,675.00. */
const NOTE = {
  id: "bn2", docType: "BN", docNo: "BN2026120001", status: "issued", source: "internal", isTaxInvoice: false,
  issueDate: "2026-12-08", dueDate: "2027-01-07", creditDays: 30, companyId: "co1", customerId: "c1", salespersonId: "sp2",
  buyerName: "บริษัท เอ จำกัด", buyerAddress: "1 ถนนงามวงศ์วาน", buyerTaxId: "0107537000114", buyerBranch: "00000",
  priceMode: "exclusive", vatRate: 7, subtotalSatang: 250000, discountSatang: 0, depositSatang: 0, vatBaseSatang: 250000, vatSatang: 17500, totalSatang: 267500,
  paidSatang: 0, customerPoNo: "", projectName: "", note: "นัดรับเช็ควันศุกร์", voidReason: null, updatedAt: "2026-12-08T03:00:00.000Z",
  lines: [
    { id: "l1", sortOrder: 0, lineType: "goods", productId: "p1", name: "เครื่องชั่ง AND GR-200", qty: 2, unit: "เครื่อง", unitPriceSatang: 100000, discountSatang: 0, amountSatang: 200000, isMachine: false, serials: "", warrantyMonths: null, deliveredQty: 0, sourceLineId: "" },
    { id: "l2", sortOrder: 1, lineType: "service", productId: "", name: "ติดตั้ง", qty: 1, unit: "งาน", unitPriceSatang: 50000, discountSatang: 0, amountSatang: 50000, isMachine: false, serials: "", warrantyMonths: null, deliveredQty: 0, sourceLineId: "" },
  ],
};
const IMPACT = { status: "issued", docNo: "BN2026120001", isLatestNumber: true, livePayments: 0, dependentDocs: 0, sale: null, machines: { total: 0, withHistory: 0 }, blockedReason: null };
/** What the detail route answers for it: the note is ONE paper "invoice" of its own items. */
const DETAIL = {
  note: NOTE,
  kind: "items",
  own: {
    id: "bn2", docNo: null, issueDate: "2026-12-08", priceMode: "exclusive", vatRate: 7, discountSatang: 0, depositSatang: 0, vatBaseSatang: 250000, vatSatang: 17500,
    totalSatang: 267500, creditedSatang: 0, billedSatang: 267500, serviceBaseSatang: 50000,
    lines: [
      { lineType: "goods", name: "เครื่องชั่ง AND GR-200", qty: 2, unit: "เครื่อง", unitPriceSatang: 100000, discountSatang: 0 },
      { lineType: "service", name: "ติดตั้ง", qty: 1, unit: "งาน", unitPriceSatang: 50000, discountSatang: 0 },
    ],
  },
  salespersonName: "สมหญิง ขายเก่ง",
  billingStatus: "statement",
  invoices: [],
  outstandingSatang: 0,
  receivedSatang: 0,
  payments: [],
  defaultWhtPercent: 3,
  seller: SELLER,
  impact: IMPACT,
};

const json = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body });
let override: ((path: string, init?: RequestInit) => unknown) | null;
let fetchMock: ReturnType<typeof vi.fn>;
const calls = (path: string, method = "GET") =>
  fetchMock.mock.calls.filter(([u, i]) => new URL(String(u), "http://localhost").pathname === path && ((i as RequestInit | undefined)?.method ?? "GET") === method);
const bodyOf = (path: string, method: string) => JSON.parse(String((calls(path, method)[0][1] as RequestInit).body));
const NOTES = "/api/accounting/billing-notes";
const NOTE_PATH = "/api/accounting/billing-notes/bn2";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-19T03:00:00Z"));
  override = null;
  params = {};
  search = new URLSearchParams();
  router.push.mockClear();
  router.replace.mockClear();
  fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), "http://localhost");
    const custom = override?.(url.pathname, init);
    if (custom !== undefined) return custom;
    switch (url.pathname) {
      case "/api/accounting/status": return json({ twoFactorEnabled: true, username: "admin" });
      case "/api/accounting/settings": return json(SETTINGS);
      case NOTE_PATH: return init?.method === "PUT" ? json({ ...NOTE, updatedAt: "2026-12-08T04:00:00.000Z" }) : json(DETAIL);
      case NOTES: return init?.method === "POST" ? json({ ...NOTE, id: "bn2" }, 201) : json([]);
      case "/api/companies": return json(COMPANIES);
      case "/api/customers": return json([]);
      case "/api/salespeople": return json(PEOPLE);
      case "/api/products": return json([{ id: "p1", title_th: "เครื่องชั่ง AND GR-200" }]);
      default: return json([]);
    }
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const choose = (id: string, label: string | RegExp) => {
  fireEvent.click(document.getElementById(id)!);
  fireEvent.click(within(document.querySelector("[data-dropdown-panel]") as HTMLElement).getByText(label));
};
/**
 * The ยอดรวมสุทธิ figure of the editor's totals box — scoped to its row: the ยอดชำระ under it says the same while nothing is withheld
 * (the box always carries the withholding rows in this mode, as the paper always prints them).
 */
const grandTotal = () => within(screen.getByTestId("invoice-totals")).getByText("ยอดรวมสุทธิ").nextElementSibling;
const BANNER = "ใบวางบิลแบบพิมพ์รายการเอง — แจ้งยอดให้ลูกค้าเท่านั้น ยังไม่เป็นลูกหนี้และยังไม่นับเป็นยอดขาย (รับเงินผ่านใบแจ้งหนี้)";

// ── The new page: which kind of note ──────────────────────────────────────────
describe("the new billing-note page — which kind", () => {
  const FROM_INVOICES = "จากใบแจ้งหนี้ค้างชำระ";
  const TYPED = "พิมพ์รายการเอง";

  it("two buttons (not a select) at the top: the customer's open invoices is pressed by default, and its form is the page", async () => {
    render(<NewBillingNotePage />);
    expect(await screen.findByRole("button", { name: FROM_INVOICES })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: TYPED })).toHaveAttribute("aria-pressed", "false");
    expect(document.querySelector("main select")).toBeNull();
    // The form of invoices — not the editor of items.
    expect(await screen.findByText("เลือกลูกค้าก่อน")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "ออกใบวางบิล" })).toBeInTheDocument();
    expect(screen.queryByTestId("billing-banner")).not.toBeInTheDocument();
  });

  it("'พิมพ์รายการเอง' goes to ?kind=items", async () => {
    render(<NewBillingNotePage />);
    fireEvent.click(await screen.findByRole("button", { name: TYPED }));
    expect(router.replace).toHaveBeenCalledWith("/accounting/billing-notes/new?kind=items");
  });

  it("?kind=items shows the editor of items instead — the other button pressed — and 'จากใบแจ้งหนี้ค้างชำระ' goes back", async () => {
    search = new URLSearchParams("kind=items");
    render(<NewBillingNotePage />);
    expect(await screen.findByRole("button", { name: TYPED })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: FROM_INVOICES })).toHaveAttribute("aria-pressed", "false");
    expect(await screen.findByTestId("billing-banner")).toBeInTheDocument();
    expect(screen.queryByText("เลือกลูกค้าก่อน")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: FROM_INVOICES }));
    expect(router.replace).toHaveBeenCalledWith("/accounting/billing-notes/new");
  });

  it("going back to the invoices keeps the customer the page was opened for (companyId / buyerName)", async () => {
    search = new URLSearchParams("kind=items&companyId=co1");
    render(<NewBillingNotePage />);
    fireEvent.click(await screen.findByRole("button", { name: FROM_INVOICES }));
    expect(router.replace).toHaveBeenLastCalledWith("/accounting/billing-notes/new?companyId=co1");
    search = new URLSearchParams("buyerName=ร้าน บี&kind=items");
    render(<NewBillingNotePage />);
    await waitFor(() => expect(screen.getAllByRole("button", { name: FROM_INVOICES })).toHaveLength(2));
    fireEvent.click(screen.getAllByRole("button", { name: FROM_INVOICES })[1]);
    expect(router.replace).toHaveBeenLastCalledWith(`/accounting/billing-notes/new?buyerName=${encodeURIComponent("ร้าน บี")}`);
  });

  it("the invoices kind opened for a customer keeps working as before, and the items button leaves that customer out", async () => {
    search = new URLSearchParams("companyId=co1");
    override = (path) => (path === "/api/accounting/billing-notes/open-invoices" ? json([]) : undefined);
    render(<NewBillingNotePage />);
    await waitFor(() => expect(calls("/api/accounting/billing-notes/open-invoices")).toHaveLength(1));
    expect(String(calls("/api/accounting/billing-notes/open-invoices")[0][0])).toContain("companyId=co1");
    fireEvent.click(screen.getByRole("button", { name: TYPED }));
    expect(router.replace).toHaveBeenCalledWith("/accounting/billing-notes/new?kind=items");
  });
});

// ── The editor in its billing mode ───────────────────────────────────────────
describe("making a note of typed items", () => {
  beforeEach(() => {
    search = new URLSearchParams("kind=items");
  });
  async function loaded() {
    render(<NewBillingNotePage />);
    await screen.findByTestId("billing-banner");
  }
  /** A customer (with a tax id — a note without one is refused, v67), one item of 2 × 1,000.00 — enough to issue. */
  function fillIn() {
    fireEvent.change(screen.getByLabelText(/ชื่อลูกค้าที่พิมพ์ในเอกสาร/), { target: { value: "บริษัท เอ จำกัด" } });
    fireEvent.change(screen.getByLabelText("เลขประจำตัวผู้เสียภาษี"), { target: { value: "0107537000114" } });
    fireEvent.change(screen.getByLabelText("ชื่อรายการที่ 1"), { target: { value: "เครื่องชั่ง" } });
    fireEvent.change(screen.getByLabelText("จำนวน"), { target: { value: "2" } });
    fireEvent.change(screen.getByLabelText("หน่วย"), { target: { value: "เครื่อง" } });
    fireEvent.change(screen.getByLabelText("ราคา/หน่วย (บาท)"), { target: { value: "1,000" } });
  }
  const issue = () => fireEvent.click(screen.getByRole("button", { name: "ออกใบวางบิล" }));

  it("says what it is: a statement only — no receivable, no sale — money goes through an invoice", async () => {
    await loaded();
    expect(screen.getByTestId("billing-banner")).toHaveTextContent(BANNER);
  });

  it("is the invoice's editor with what belongs to an invoice left out: no tax-invoice tick, machine, PO no., project, deposit, preview, draft or delete", async () => {
    await loaded();
    expect(screen.queryByRole("checkbox", { name: /ออกใบกำกับภาษีพร้อมใบแจ้งหนี้นี้/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: /ลงทะเบียนเป็นเครื่องของลูกค้า/ })).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/เลขที่ PO ลูกค้า/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/ชื่อโปรเจค/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/หักเงินมัดจำ/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /ดูตัวอย่างเอกสาร/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "บันทึกร่าง" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /ออกเอกสาร/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /ลบร่าง|ลบ PO/ })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("เซลล์")).not.toBeInTheDocument();
    // …and nothing says the address is required (a tax invoice's rule).
    expect(screen.getByLabelText(/ที่อยู่ลูกค้าที่พิมพ์ในเอกสาร/).closest("div")!.querySelector("label .text-red-500")).toBeNull();
  });

  it("asks what a billing note asks: วันที่วางบิล, เครดิต (วัน) with the due date under it, ผู้ขาย, the items, หมายเหตุ — under the heading ใบวางบิล", async () => {
    await loaded();
    expect(screen.getByRole("heading", { level: 2, name: "ใบวางบิล" })).toBeInTheDocument();
    expect(screen.getByLabelText(/วันที่วางบิล/)).toHaveValue("2026-11-19");
    expect(screen.queryByLabelText(/วันที่ออกเอกสาร/)).not.toBeInTheDocument();
    // The accounting settings' credit (30 days): 19 พ.ย. 2026 + 30.
    expect(screen.getByLabelText("เครดิต (วัน)")).toHaveValue("30");
    expect(screen.getByText("ครบกำหนด 19 ธ.ค. 2026")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("เครดิต (วัน)"), { target: { value: "45" } });
    expect(screen.getByText("ครบกำหนด 3 ม.ค. 2027")).toBeInTheDocument();
    expect(screen.getByLabelText("ผู้ขาย")).toBeInTheDocument();
    expect(screen.getByLabelText("ชื่อรายการที่ 1")).toBeInTheDocument();
    expect(screen.getByLabelText("หมายเหตุ (พิมพ์ในเอกสาร)")).toBeInTheDocument();
  });

  it("the items are typed as an invoice's: goods or service, catalog product (optional), name, qty, unit, price, line discount, bill discount, price with or without VAT — the totals live", async () => {
    await loaded();
    fillIn();
    fireEvent.change(screen.getByLabelText("ส่วนลด (บาท)"), { target: { value: "100" } });
    const totals = within(screen.getByTestId("invoice-totals"));
    // 2,000.00 − 100.00 = 1,900.00; VAT 7 % = 133.00; 2,033.00
    expect(screen.getByTestId("line-total")).toHaveTextContent("1,900.00");
    expect(grandTotal()).toHaveTextContent("2,033.00");
    fireEvent.change(screen.getByLabelText("ส่วนลดท้ายบิล (บาท)"), { target: { value: "300" } });
    // 1,600.00 + 112.00
    expect(grandTotal()).toHaveTextContent("1,712.00");
    choose("inv-priceMode", "ราคารวม VAT แล้ว");
    // 1,600.00 with VAT in it.
    expect(totals.getAllByText("1,600.00").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "+ เพิ่มรายการ" }));
    expect(screen.getByLabelText("ชื่อรายการที่ 2")).toBeInTheDocument();
  });

  it("asks for what is missing before sending anything — the customer first", async () => {
    await loaded();
    issue();
    expect(await screen.findByText(/ยังบันทึกไม่ได้: กรุณาเลือกหรือกรอกชื่อลูกค้า/)).toBeInTheDocument();
    expect(calls(NOTES, "POST")).toHaveLength(0);
    fireEvent.change(screen.getByLabelText(/ชื่อลูกค้าที่พิมพ์ในเอกสาร/), { target: { value: "บริษัท เอ จำกัด" } });
    issue();
    // The customer's tax id (v67) — or the tick that says they have none — comes next.
    expect(await screen.findByText(/ยังบันทึกไม่ได้: กรุณาใส่เลขประจำตัวผู้เสียภาษีของลูกค้า/)).toBeInTheDocument();
    expect(calls(NOTES, "POST")).toHaveLength(0);
    fireEvent.change(screen.getByLabelText("เลขประจำตัวผู้เสียภาษี"), { target: { value: "0107537000114" } });
    issue();
    expect(await screen.findByText(/ยังบันทึกไม่ได้: กรุณากรอกชื่อรายการ/)).toBeInTheDocument();
    expect(calls(NOTES, "POST")).toHaveLength(0);
  });

  // v67, step 2 (the owner, 2026-12-15): the note is issued the moment it is made, so it needs the customer's tax id — or the
  // tick "ลูกค้าไม่มีเลขผู้เสียภาษี". Said under the box in red after an attempt (no yellow line here: there is no draft to save).
  describe("the customer's tax id — or the tick", () => {
    const TICK = "ลูกค้าไม่มีเลขผู้เสียภาษี";
    const NEEDED = 'กรุณาใส่เลขประจำตัวผู้เสียภาษีของลูกค้า หรือติ๊ก "ลูกค้าไม่มีเลขผู้เสียภาษี"';
    const taxBox = () => screen.getByLabelText("เลขประจำตัวผู้เสียภาษี") as HTMLInputElement;
    const tick = () => screen.getByRole("checkbox", { name: TICK }) as HTMLInputElement;
    /** The note without the tax id: a customer and one item. */
    const fillInWithoutTaxId = () => {
      fireEvent.change(screen.getByLabelText(/ชื่อลูกค้าที่พิมพ์ในเอกสาร/), { target: { value: "บริษัท เอ จำกัด" } });
      fireEvent.change(screen.getByLabelText("ชื่อรายการที่ 1"), { target: { value: "เครื่องชั่ง" } });
      fireEvent.change(screen.getByLabelText("ราคา/หน่วย (บาท)"), { target: { value: "1,000" } });
    };

    it("the tick shows under the tax id box, unticked — and no yellow line before an attempt", async () => {
      await loaded();
      expect(tick().checked).toBe(false);
      expect(taxBox().parentElement!.contains(tick())).toBe(true);
      expect(taxBox().compareDocumentPosition(tick()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(screen.getByText("(บุคคลธรรมดา / บริษัทต่างประเทศ)")).toBeInTheDocument();
      expect(screen.queryByText(/ยังไม่มีเลขผู้เสียภาษีของลูกค้า/)).toBeNull();
      expect(document.getElementById("inv-buyerTaxId-error")).toBeNull();
    });

    it("ticking empties the tax id box and disables it; unticking enables it again", async () => {
      await loaded();
      fireEvent.change(taxBox(), { target: { value: "0107537000114" } });
      fireEvent.click(tick());
      expect(taxBox().value).toBe("");
      expect(taxBox()).toBeDisabled();
      fireEvent.click(tick());
      expect(taxBox()).toBeEnabled();
    });

    it("saving with neither: the red problem under the box (aria-invalid, like the name beside it), the cursor in it — and nothing is sent", async () => {
      await loaded();
      fillInWithoutTaxId();
      issue();
      const problem = await screen.findByText(NEEDED, { selector: "[data-field-error]" });
      expect(problem.id).toBe("inv-buyerTaxId-error");
      expect(problem.className).toContain("text-red-600");
      expect(taxBox()).toHaveAttribute("aria-invalid", "true");
      await waitFor(() => expect(taxBox()).toHaveFocus());
      expect(calls(NOTES, "POST")).toHaveLength(0);
      // The same words head the page, as every problem does.
      expect(screen.getByText(`ยังบันทึกไม่ได้: ${NEEDED}`)).toBeInTheDocument();
      // A number puts it right: the problem goes, the note is made.
      fireEvent.change(taxBox(), { target: { value: "0107537000114" } });
      expect(screen.queryByText(NEEDED, { selector: "[data-field-error]" })).toBeNull();
      expect(taxBox()).not.toHaveAttribute("aria-invalid");
    });

    it("with the tick it is made: the POST carries buyerNoTaxId: true and an empty tax id", async () => {
      await loaded();
      fillInWithoutTaxId();
      fireEvent.click(tick());
      issue();
      await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/accounting/billing-notes/bn2"));
      expect(screen.queryByText(NEEDED, { selector: "[data-field-error]" })).toBeNull();
      expect(bodyOf(NOTES, "POST")).toMatchObject({ kind: "items", buyerTaxId: "", buyerNoTaxId: true });
    });

    it("with a number it is made with the tick off", async () => {
      await loaded();
      fillIn();
      issue();
      await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/accounting/billing-notes/bn2"));
      expect(bodyOf(NOTES, "POST")).toMatchObject({ buyerTaxId: "0107537000114", buyerNoTaxId: false });
    });

    it("picking a company clears the tick — its number comes in, the box opens", async () => {
      await loaded();
      await waitFor(() => expect(calls("/api/companies")).toHaveLength(1));
      fireEvent.click(tick());
      fireEvent.click(screen.getByLabelText(/บริษัทลูกค้า/));
      fireEvent.click(await screen.findByRole("button", { name: /บริษัท เอ จำกัด/ }));
      expect(tick().checked).toBe(false);
      expect(taxBox()).toBeEnabled();
      expect(taxBox().value).toBe("0107537000114");
    });
  });

  it("a total that is not above 0 baht is refused in the browser — nothing sent", async () => {
    await loaded();
    fillIn();
    fireEvent.change(screen.getByLabelText("ราคา/หน่วย (บาท)"), { target: { value: "0" } });
    issue();
    expect(await screen.findByRole("alert")).toHaveTextContent("ยอดรวมต้องมากกว่า 0 บาท");
    expect(calls(NOTES, "POST")).toHaveLength(0);
  });

  it("issues it: POST to the billing notes with kind 'items', an invoice's fields with everything a note does not carry off — then opens the note", async () => {
    await loaded();
    fillIn();
    fireEvent.change(screen.getByLabelText("หมายเหตุ (พิมพ์ในเอกสาร)"), { target: { value: "  นัดรับเช็ควันศุกร์ " } });
    issue();
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/accounting/billing-notes/bn2"));
    const sent = bodyOf(NOTES, "POST");
    expect(sent).toMatchObject({
      kind: "items", issueDate: "2026-11-19", creditDays: 30, companyId: "", customerId: "", salespersonId: "", buyerName: "บริษัท เอ จำกัด", priceMode: "exclusive",
      discountSatang: 0, isTaxInvoice: false, customerPoNo: "", projectName: "", salesOrderId: "", depositSatang: 0, note: "นัดรับเช็ควันศุกร์",
    });
    expect(sent.lines).toEqual([
      // Each line carries its own withholding rate (owner, 2026-12-08) — ไม่หัก (0) until one is chosen.
      { lineType: "goods", productId: "", name: "เครื่องชั่ง", description: "", qty: 2, unit: "เครื่อง", unitPriceSatang: 100000, discountSatang: 0, isMachine: false, serials: "", warrantyMonths: null, sourceLineId: "", whtPercent: 0 },
    ]);
    // It is made once: no invoice, no draft, no other kind of request.
    expect(calls(NOTES, "POST")).toHaveLength(1);
    expect(calls("/api/accounting/documents", "POST")).toHaveLength(0);
  });

  it("each item has its รายละเอียด box (v62) under the name — what is typed is sent with the line, trimmed at its ends", async () => {
    await loaded();
    fillIn();
    fireEvent.change(screen.getByLabelText("รายละเอียดรายการ 1"), { target: { value: " 0.001 ความละเอียด\nรุ่นพิเศษ " } });
    issue();
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/accounting/billing-notes/bn2"));
    expect(bodyOf(NOTES, "POST").lines[0]).toMatchObject({ name: "เครื่องชั่ง", description: "0.001 ความละเอียด\nรุ่นพิเศษ" });
  });

  it("a catalog product fills the name in — and does not make the line a machine to register", async () => {
    await loaded();
    fillIn();
    fireEvent.change(screen.getByLabelText("ชื่อรายการที่ 1"), { target: { value: "" } });
    choose("inv-line-0-productId", "เครื่องชั่ง AND GR-200");
    expect(screen.getByLabelText("ชื่อรายการที่ 1")).toHaveValue("เครื่องชั่ง AND GR-200");
    expect(screen.queryByRole("checkbox", { name: /ลงทะเบียนเป็นเครื่องของลูกค้า/ })).not.toBeInTheDocument();
    issue();
    await waitFor(() => expect(router.replace).toHaveBeenCalled());
    expect(bodyOf(NOTES, "POST").lines[0]).toMatchObject({ productId: "p1", name: "เครื่องชั่ง AND GR-200", isMachine: false, serials: "", warrantyMonths: null });
  });

  it("a customer from the list fills the name, address and tax ID in; the ผู้ขาย is chosen with the salesperson field", async () => {
    await loaded();
    await waitFor(() => expect(calls("/api/companies")).toHaveLength(1));
    await waitFor(() => expect(screen.getByLabelText("ผู้ขาย")).not.toHaveTextContent("กำลังโหลดรายชื่อ"));
    choose("inv-companyId", /บริษัท เอ จำกัด/);
    expect(screen.getByLabelText(/ชื่อลูกค้าที่พิมพ์ในเอกสาร/)).toHaveValue("บริษัท เอ จำกัด");
    expect(screen.getByLabelText("เลขประจำตัวผู้เสียภาษี")).toHaveValue("0107537000114");
    choose("inv-salespersonId", "สมหญิง ขายเก่ง");
    expect(screen.getByLabelText("ผู้ขาย")).toHaveTextContent("สมหญิง ขายเก่ง");
    fireEvent.change(screen.getByLabelText("ชื่อรายการที่ 1"), { target: { value: "เครื่องชั่ง" } });
    fireEvent.change(screen.getByLabelText("ราคา/หน่วย (บาท)"), { target: { value: "500" } });
    issue();
    await waitFor(() => expect(router.replace).toHaveBeenCalled());
    expect(bodyOf(NOTES, "POST")).toMatchObject({ companyId: "co1", buyerName: "บริษัท เอ จำกัด", buyerTaxId: "0107537000114", salespersonId: "sp2" });
  });

  it("says why when the server refuses, keeps what was typed, and stays — the button is back", async () => {
    override = (path, init) => (path === NOTES && init?.method === "POST" ? json({ error: "ยังไม่ได้ตั้งข้อมูลบริษัทสำหรับพิมพ์บนเอกสาร — ไปที่ ตั้งค่าบัญชี ก่อน" }, 409) : undefined);
    await loaded();
    fillIn();
    issue();
    expect(await screen.findByRole("alert")).toHaveTextContent("ยังไม่ได้ตั้งข้อมูลบริษัทสำหรับพิมพ์บนเอกสาร");
    expect(router.replace).not.toHaveBeenCalled();
    expect(screen.getByLabelText("ชื่อรายการที่ 1")).toHaveValue("เครื่องชั่ง");
    expect(screen.getByRole("button", { name: "ออกใบวางบิล" })).toBeEnabled();
  });

  it("a refusal with no words says 'ออกใบวางบิลไม่สำเร็จ'; a lost connection says to check it", async () => {
    override = (path, init) => (path === NOTES && init?.method === "POST" ? json({}, 500) : undefined);
    await loaded();
    fillIn();
    issue();
    expect(await screen.findByRole("alert")).toHaveTextContent("ออกใบวางบิลไม่สำเร็จ");
    override = (path, init) => {
      if (path === NOTES && init?.method === "POST") throw new TypeError("network");
      return undefined;
    };
    issue();
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("ออกใบวางบิลไม่สำเร็จ ตรวจสอบการเชื่อมต่อแล้วลองใหม่"));
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("a second press while it is being made sends nothing more", async () => {
    let release!: () => void;
    override = (path, init) =>
      path === NOTES && init?.method === "POST" ? new Promise((resolve) => { release = () => resolve(json({ ...NOTE, id: "bn2" }, 201)); }) : undefined;
    await loaded();
    fillIn();
    issue();
    await waitFor(() => expect(calls(NOTES, "POST")).toHaveLength(1));
    expect(screen.getByRole("button", { name: "ออกใบวางบิล" })).toBeDisabled();
    issue();
    expect(calls(NOTES, "POST")).toHaveLength(1);
    release();
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/accounting/billing-notes/bn2"));
  });

  it("our company not set up: the page says so with the way to the settings — the editor is still there (the server refuses)", async () => {
    override = (path) => (path === "/api/accounting/settings" ? json({ ...SETTINGS, sellerVersionId: null }) : undefined);
    await loaded();
    expect(screen.getByText(/ตั้งข้อมูลบริษัท/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "ไปตั้งค่าบัญชี" })).toHaveAttribute("href", "/accounting/settings");
  });

  it("the settings not loaded: the error with ลองใหม่, which reads them again", async () => {
    let first = true;
    override = (path) => {
      if (path !== "/api/accounting/settings") return undefined;
      if (first) {
        first = false;
        return json({ error: "โหลดการตั้งค่าบัญชีไม่สำเร็จ" }, 500);
      }
      return undefined;
    };
    render(<NewBillingNotePage />);
    expect(await screen.findByRole("alert")).toHaveTextContent("โหลดการตั้งค่าบัญชีไม่สำเร็จ");
    expect(screen.queryByTestId("billing-banner")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "ลองใหม่" }));
    expect(await screen.findByTestId("billing-banner")).toBeInTheDocument();
  });

  it("shows a spinner while the settings load — no editor yet", async () => {
    override = (path) => (path === "/api/accounting/settings" ? new Promise(() => {}) : undefined);
    render(<NewBillingNotePage />);
    await waitFor(() => expect(calls("/api/accounting/settings")).toHaveLength(1));
    expect(document.querySelector("main svg.animate-spin")).not.toBeNull();
    expect(screen.queryByTestId("billing-banner")).not.toBeInTheDocument();
  });
});

// ── Editing it ────────────────────────────────────────────────────────────────
describe("editing a note of typed items", () => {
  beforeEach(() => {
    params = { id: "bn2" };
  });
  async function opened() {
    render(<EditBillingNotePage />);
    await screen.findByTestId("billing-banner");
    // The salespeople the field picks from have come.
    await waitFor(() => expect(screen.getByLabelText("ผู้ขาย")).toHaveTextContent("สมหญิง ขายเก่ง"));
  }
  const SAVE = "บันทึกการแก้ไข";

  it("is titled with the number and opens with the note's own — customer, items, date, credit, ผู้ขาย, หมายเหตุ — in the billing editor, not the invoices' form", async () => {
    await opened();
    expect(await screen.findByRole("heading", { level: 1, name: "แก้ไขใบวางบิล BN2026120001" })).toBeInTheDocument();
    expect(calls(NOTE_PATH)).toHaveLength(1);
    expect(screen.queryByTestId("billing-candidates")).not.toBeInTheDocument();
    expect(calls("/api/accounting/billing-notes/open-invoices")).toHaveLength(0);
    expect(screen.getByLabelText(/ชื่อลูกค้าที่พิมพ์ในเอกสาร/)).toHaveValue("บริษัท เอ จำกัด");
    expect(screen.getByLabelText("ชื่อรายการที่ 1")).toHaveValue("เครื่องชั่ง AND GR-200");
    expect(screen.getByLabelText("ชื่อรายการที่ 2")).toHaveValue("ติดตั้ง");
    expect(screen.getAllByLabelText("จำนวน").map((e) => (e as HTMLInputElement).value)).toEqual(["2", "1"]);
    expect(screen.getAllByLabelText("ราคา/หน่วย (บาท)").map((e) => (e as HTMLInputElement).value)).toEqual(["1,000.00", "500.00"]);
    expect(screen.getByLabelText(/วันที่วางบิล/)).toHaveValue("2026-12-08");
    expect(screen.getByLabelText("เครดิต (วัน)")).toHaveValue("30");
    expect(screen.getByLabelText("หมายเหตุ (พิมพ์ในเอกสาร)")).toHaveValue("นัดรับเช็ควันศุกร์");
    expect(grandTotal()).toHaveTextContent("2,675.00");
  });

  it("the number is said not to change; ONE button, 'บันทึกการแก้ไข' — not 'ออกใบวางบิล'", async () => {
    await opened();
    expect(screen.getByText(/เลขที่ไม่เปลี่ยน/)).toHaveTextContent("BN2026120001");
    expect(screen.getByRole("button", { name: SAVE })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "ออกใบวางบิล" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "บันทึกร่าง" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /กลับไปใบวางบิล/ })).toHaveAttribute("href", "/accounting/billing-notes/bn2");
  });

  it("saves with PUT — the same body as making one, plus the page's updatedAt — and returns to the note", async () => {
    await opened();
    fireEvent.click(screen.getByRole("button", { name: SAVE }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/accounting/billing-notes/bn2"));
    const sent = bodyOf(NOTE_PATH, "PUT");
    expect(sent).toMatchObject({
      kind: "items", issueDate: "2026-12-08", creditDays: 30, companyId: "co1", customerId: "c1", salespersonId: "sp2", buyerName: "บริษัท เอ จำกัด", buyerTaxId: "0107537000114",
      priceMode: "exclusive", discountSatang: 0, isTaxInvoice: false, customerPoNo: "", projectName: "", salesOrderId: "", depositSatang: 0, note: "นัดรับเช็ควันศุกร์",
      expectedUpdatedAt: "2026-12-08T03:00:00.000Z",
    });
    expect(sent.lines.map((l: { name: string; qty: number; unitPriceSatang: number; isMachine: boolean }) => [l.name, l.qty, l.unitPriceSatang, l.isMachine])).toEqual([
      ["เครื่องชั่ง AND GR-200", 2, 100000, false],
      ["ติดตั้ง", 1, 50000, false],
    ]);
    expect(calls(NOTES, "POST")).toHaveLength(0);
  });

  it("what was changed goes: an item's quantity and price, an item added, the date, the credit, the ผู้ขาย, the text", async () => {
    await opened();
    fireEvent.change(screen.getAllByLabelText("จำนวน")[0], { target: { value: "3" } });
    fireEvent.change(screen.getAllByLabelText("ราคา/หน่วย (บาท)")[1], { target: { value: "600" } });
    fireEvent.click(screen.getByRole("button", { name: "+ เพิ่มรายการ" }));
    fireEvent.change(screen.getByLabelText("ชื่อรายการที่ 3"), { target: { value: "สายไฟ" } });
    fireEvent.change(screen.getAllByLabelText("ราคา/หน่วย (บาท)")[2], { target: { value: "50" } });
    fireEvent.change(screen.getByLabelText(/วันที่วางบิล/), { target: { value: "2026-12-10" } });
    fireEvent.change(screen.getByLabelText("เครดิต (วัน)"), { target: { value: "60" } });
    choose("inv-salespersonId", "Pumin Lomwong");
    fireEvent.change(screen.getByLabelText("หมายเหตุ (พิมพ์ในเอกสาร)"), { target: { value: "  เลื่อนนัด  " } });
    fireEvent.click(screen.getByRole("button", { name: SAVE }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/accounting/billing-notes/bn2"));
    const sent = bodyOf(NOTE_PATH, "PUT");
    expect(sent).toMatchObject({ issueDate: "2026-12-10", creditDays: 60, salespersonId: "sp1", note: "เลื่อนนัด", expectedUpdatedAt: "2026-12-08T03:00:00.000Z" });
    expect(sent.lines.map((l: { name: string; qty: number; unitPriceSatang: number }) => [l.name, l.qty, l.unitPriceSatang])).toEqual([
      ["เครื่องชั่ง AND GR-200", 3, 100000],
      ["ติดตั้ง", 1, 60000],
      ["สายไฟ", 1, 5000],
    ]);
  });

  it("opens with each item's stored description in its box (an item with none: empty) — and saving sends them, one changed ALONE included (v62)", async () => {
    override = (path, init) =>
      path === NOTE_PATH && !init?.method
        ? json({ ...DETAIL, note: { ...NOTE, lines: [{ ...NOTE.lines[0], description: "0.001 ความละเอียด\nรุ่นพิเศษ" }, { ...NOTE.lines[1], description: "" }] } })
        : undefined;
    await opened();
    expect(screen.getByLabelText("รายละเอียดรายการ 1")).toHaveValue("0.001 ความละเอียด\nรุ่นพิเศษ");
    expect(screen.getByLabelText("รายละเอียดรายการ 2")).toHaveValue("");
    fireEvent.change(screen.getByLabelText("รายละเอียดรายการ 2"), { target: { value: "รวมค่าเดินทาง" } });
    fireEvent.click(screen.getByRole("button", { name: SAVE }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/accounting/billing-notes/bn2"));
    expect(bodyOf(NOTE_PATH, "PUT").lines.map((l: { description: string }) => l.description)).toEqual(["0.001 ความละเอียด\nรุ่นพิเศษ", "รวมค่าเดินทาง"]);
  });

  it("an item taken off goes from the body; nothing left to bill is refused with nothing sent", async () => {
    await opened();
    fireEvent.click(screen.getByRole("button", { name: "ลบรายการที่ 2" }));
    expect(screen.queryByLabelText("ชื่อรายการที่ 2")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("ชื่อรายการที่ 1"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: SAVE }));
    expect(await screen.findByText(/ยังบันทึกไม่ได้: กรุณากรอกชื่อรายการ/)).toBeInTheDocument();
    expect(calls(NOTE_PATH, "PUT")).toHaveLength(0);
    fireEvent.change(screen.getByLabelText("ชื่อรายการที่ 1"), { target: { value: "เครื่องชั่ง" } });
    fireEvent.change(screen.getByLabelText("ราคา/หน่วย (บาท)"), { target: { value: "0" } });
    fireEvent.click(screen.getByRole("button", { name: SAVE }));
    expect(await screen.findByRole("alert")).toHaveTextContent("ยอดรวมต้องมากกว่า 0 บาท");
    expect(calls(NOTE_PATH, "PUT")).toHaveLength(0);
  });

  it("says why when the server refuses (the note changed since, or cancelled), keeps what was typed, and stays", async () => {
    override = (path, init) => (path === NOTE_PATH && init?.method === "PUT" ? json({ error: "ใบวางบิลนี้ถูกแก้ไขไปแล้ว — กรุณาเปิดหน้านี้ใหม่" }, 409) : undefined);
    await opened();
    fireEvent.change(screen.getByLabelText("หมายเหตุ (พิมพ์ในเอกสาร)"), { target: { value: "ใหม่" } });
    fireEvent.click(screen.getByRole("button", { name: SAVE }));
    expect(await screen.findByRole("alert")).toHaveTextContent("ใบวางบิลนี้ถูกแก้ไขไปแล้ว — กรุณาเปิดหน้านี้ใหม่");
    expect(router.replace).not.toHaveBeenCalled();
    expect(screen.getByLabelText("หมายเหตุ (พิมพ์ในเอกสาร)")).toHaveValue("ใหม่");
    expect(screen.getByRole("button", { name: SAVE })).toBeEnabled();
  });

  it("a refusal with no words says 'บันทึกการแก้ไขไม่สำเร็จ'; a lost connection says to check it", async () => {
    override = (path, init) => (path === NOTE_PATH && init?.method === "PUT" ? json({}, 500) : undefined);
    await opened();
    fireEvent.click(screen.getByRole("button", { name: SAVE }));
    expect(await screen.findByRole("alert")).toHaveTextContent("บันทึกการแก้ไขไม่สำเร็จ");
    override = (path, init) => {
      if (path === NOTE_PATH && init?.method === "PUT") throw new TypeError("network");
      return undefined;
    };
    fireEvent.click(screen.getByRole("button", { name: SAVE }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("บันทึกการแก้ไขไม่สำเร็จ ตรวจสอบการเชื่อมต่อแล้วลองใหม่"));
  });

  it("a cancelled note says so, with the way back — no editor", async () => {
    override = (path, init) =>
      path === NOTE_PATH && (init?.method ?? "GET") === "GET" ? json({ ...DETAIL, billingStatus: "cancelled", note: { ...NOTE, status: "void", voidReason: "ผิด" } }) : undefined;
    render(<EditBillingNotePage />);
    expect(await screen.findByText("ใบวางบิลนี้ถูกยกเลิกแล้ว — แก้ไขไม่ได้")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /กลับไปใบวางบิล/ })).toHaveAttribute("href", "/accounting/billing-notes/bn2");
    expect(screen.queryByTestId("billing-banner")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: SAVE })).not.toBeInTheDocument();
  });

  it("a note with no lines of its own (it bills invoices) still opens the invoices' form, as before", async () => {
    override = (path, init) =>
      path === NOTE_PATH && (init?.method ?? "GET") === "GET"
        ? json({ note: { ...NOTE, lines: [] }, invoices: [{ id: "A", docNo: "INV2026110001", status: "issued" }], payments: [] })
        : path === "/api/accounting/billing-notes/open-invoices"
          ? json([{ id: "A", docNo: "INV2026110001", issueDate: "2026-11-01", dueDate: "2026-12-01", creditDays: 30, salespersonId: "sp1", totalSatang: 107000, paidSatang: 0, outstandingSatang: 107000, billedOn: [], billedOnThisNoteSatang: 107000 }])
          : undefined;
    render(<EditBillingNotePage />);
    expect(await screen.findByTestId("billing-candidates")).toBeInTheDocument();
    expect(screen.queryByTestId("billing-banner")).not.toBeInTheDocument();
  });
});

// ── Withholding, chosen line by line (owner, 2026-12-08: "หักภาษี ณ ที่จ่าย — เลือก % ทีละรายการ") ──
describe("each line's withholding in the editor (billing mode)", () => {
  /** Customers with a usual rate: 3 %, 1.5 % (not one of the five), none. */
  const CUSTOMERS = [
    ...COMPANIES,
    { id: "co3", name: "บริษัท ซี จำกัด", taxId: "0105551132071", branchCode: "00000", whtPercent: "3.00" },
    { id: "co4", name: "บริษัท ดี จำกัด", taxId: "0105551132072", branchCode: "00000", whtPercent: "1.50" },
    { id: "co5", name: "บริษัท อี จำกัด", taxId: "0105551132073", branchCode: "00000", whtPercent: null },
  ];
  const WHT = "หัก ณ ที่จ่าย";
  /** What line i's หัก ณ ที่จ่าย button says. */
  const whtOf = (i: number) => document.getElementById(`inv-line-${i}-wht`)?.textContent;
  /** The choices line i offers: opens the list, reads it, closes it. */
  const choicesOf = (i: number) => {
    fireEvent.click(document.getElementById(`inv-line-${i}-wht`)!);
    const panel = document.querySelector("[data-dropdown-panel]") as HTMLElement;
    const choices = Array.from(panel.querySelectorAll("button")).map((b) => b.textContent);
    const searchBox = panel.querySelector("input");
    fireEvent.click(document.getElementById(`inv-line-${i}-wht`)!);
    return { choices, searchBox };
  };
  const totalsRow = (label: string) => within(screen.getByTestId("invoice-totals")).getByText(label).nextElementSibling;

  describe("making a note", () => {
    beforeEach(() => {
      search = new URLSearchParams("kind=items");
      override = (path) => (path === "/api/companies" ? json(CUSTOMERS) : undefined);
    });
    async function loaded() {
      render(<NewBillingNotePage />);
      await screen.findByTestId("billing-banner");
      // The customers the field picks from have come.
      await waitFor(() => expect(document.getElementById("inv-companyId")).not.toHaveTextContent("กำลังโหลดรายชื่อ"));
    }
    function fillIn() {
      fireEvent.change(screen.getByLabelText(/ชื่อลูกค้าที่พิมพ์ในเอกสาร/), { target: { value: "บริษัท เอ จำกัด" } });
      fireEvent.change(screen.getByLabelText("ชื่อรายการที่ 1"), { target: { value: "เครื่องชั่ง" } });
      fireEvent.change(screen.getByLabelText("จำนวน"), { target: { value: "2" } });
      fireEvent.change(screen.getByLabelText("ราคา/หน่วย (บาท)"), { target: { value: "1,000" } });
    }
    const issue = () => fireEvent.click(screen.getByRole("button", { name: "ออกใบวางบิล" }));

    it("every item asks หัก ณ ที่จ่าย — a dropdown, never a native select — ไม่หัก to start, offering ไม่หัก, 1%, 2%, 3%, 5% and nothing else (no VAT-exempt choice, no search box)", async () => {
      await loaded();
      const field = screen.getByLabelText(WHT);
      expect(field.tagName).toBe("BUTTON");
      expect(field).toHaveAttribute("id", "inv-line-0-wht");
      expect(field).toHaveTextContent("ไม่หัก");
      expect(document.querySelector("main select")).toBeNull();
      const { choices, searchBox } = choicesOf(0);
      expect(choices).toEqual(["ไม่หัก", "1%", "2%", "3%", "5%"]);
      expect(searchBox).toBeNull();
    });

    it("each item has its own — a second item adds a second dropdown, the first one left as it was", async () => {
      await loaded();
      choose("inv-line-0-wht", "3%");
      fireEvent.click(screen.getByRole("button", { name: "+ เพิ่มรายการ" }));
      expect(screen.getAllByLabelText(WHT)).toHaveLength(2);
      expect(whtOf(0)).toBe("3%");
      expect(whtOf(1)).toBe("ไม่หัก");
    });

    it("goods start ไม่หัก; a SERVICE starts at the customer's usual rate — the rule follows the customer picked and the type chosen, until a rate is picked by hand", async () => {
      await loaded();
      choose("inv-line-0-lineType", "บริการ");
      // A customer typed by hand has no usual rate.
      expect(whtOf(0)).toBe("ไม่หัก");
      choose("inv-companyId", /บริษัท ซี จำกัด/);
      expect(whtOf(0)).toBe("3%");
      // Goods are never withheld by default.
      choose("inv-line-0-lineType", "สินค้า");
      expect(whtOf(0)).toBe("ไม่หัก");
      choose("inv-line-0-lineType", "บริการ");
      expect(whtOf(0)).toBe("3%");
      // A customer with no rate, then none picked at all.
      choose("inv-companyId", /บริษัท อี จำกัด/);
      expect(whtOf(0)).toBe("ไม่หัก");
      choose("inv-companyId", /บริษัท ซี จำกัด/);
      expect(whtOf(0)).toBe("3%");
      choose("inv-companyId", "— ไม่เลือก (พิมพ์เอง) —");
      expect(whtOf(0)).toBe("ไม่หัก");
    });

    it("a customer's usual rate that is not one of the five (1.5 %) is what a service starts at — and is offered among the choices, in its place", async () => {
      await loaded();
      choose("inv-companyId", /บริษัท ดี จำกัด/);
      choose("inv-line-0-lineType", "บริการ");
      expect(whtOf(0)).toBe("1.5%");
      expect(choicesOf(0).choices).toEqual(["ไม่หัก", "1%", "1.5%", "2%", "3%", "5%"]);
      // A goods line of the same note offers the five only.
      fireEvent.click(screen.getByRole("button", { name: "+ เพิ่มรายการ" }));
      expect(choicesOf(1).choices).toEqual(["ไม่หัก", "1%", "2%", "3%", "5%"]);
    });

    it("a rate picked by hand stays — whatever happens to the item's type or the customer later; even ไม่หัก picked by hand is a pick", async () => {
      await loaded();
      choose("inv-companyId", /บริษัท ซี จำกัด/);
      choose("inv-line-0-lineType", "บริการ");
      expect(whtOf(0)).toBe("3%");
      choose("inv-line-0-wht", "5%");
      expect(whtOf(0)).toBe("5%");
      choose("inv-line-0-lineType", "สินค้า");
      expect(whtOf(0)).toBe("5%");
      choose("inv-companyId", /บริษัท อี จำกัด/);
      expect(whtOf(0)).toBe("5%");
      // ไม่หัก chosen on purpose on a service of a customer who withholds 3 %.
      fireEvent.click(screen.getByRole("button", { name: "+ เพิ่มรายการ" }));
      choose("inv-companyId", /บริษัท ซี จำกัด/);
      choose("inv-line-1-lineType", "บริการ");
      expect(whtOf(1)).toBe("3%");
      choose("inv-line-1-wht", "ไม่หัก");
      choose("inv-companyId", /บริษัท ดี จำกัด/);
      expect(whtOf(1)).toBe("ไม่หัก");
      // …and the first one, picked by hand too, is still as picked.
      expect(whtOf(0)).toBe("5%");
    });

    it("an item added later follows the rule too — a service takes the customer's rate, and the other items are not moved", async () => {
      await loaded();
      choose("inv-companyId", /บริษัท ซี จำกัด/);
      fireEvent.click(screen.getByRole("button", { name: "+ เพิ่มรายการ" }));
      expect(whtOf(1)).toBe("ไม่หัก");
      choose("inv-line-1-lineType", "บริการ");
      expect(whtOf(1)).toBe("3%");
      expect(whtOf(0)).toBe("ไม่หัก");
    });

    it("the totals box says what is withheld and what is to be paid, under ยอดรวมสุทธิ — nothing withheld: 0.00, and the amount to pay is the total", async () => {
      await loaded();
      fillIn();
      const totals = within(screen.getByTestId("invoice-totals"));
      const labels = Array.from(screen.getByTestId("invoice-totals").querySelectorAll("dt")).map((t) => t.textContent);
      expect(labels.slice(-3)).toEqual(["ยอดรวมสุทธิ", "หักภาษี ณ ที่จ่าย", "ยอดชำระ (หลังหัก ณ ที่จ่าย)"]);
      expect(totals.getByText("หักภาษี ณ ที่จ่าย")).toBeInTheDocument();
      // 2 × 1,000.00 + 7 % = 2,140.00
      expect(totalsRow("หักภาษี ณ ที่จ่าย")).toHaveTextContent("0.00");
      expect(totalsRow("ยอดชำระ (หลังหัก ณ ที่จ่าย)")).toHaveTextContent("2,140.00");
    });

    it("a rate chosen is taken off the item's share of the base — goods too — and the figures follow every change: 3 % of 2,000.00 = 60.00", async () => {
      await loaded();
      fillIn();
      choose("inv-line-0-wht", "3%");
      expect(totalsRow("หักภาษี ณ ที่จ่าย")).toHaveTextContent("60.00");
      expect(totalsRow("ยอดชำระ (หลังหัก ณ ที่จ่าย)")).toHaveTextContent("2,080.00");
      expect(totalsRow("ยอดรวมสุทธิ")).toHaveTextContent("2,140.00");
      choose("inv-line-0-wht", "ไม่หัก");
      expect(totalsRow("หักภาษี ณ ที่จ่าย")).toHaveTextContent("0.00");
    });

    it("several items with their own rates: 3 % of 2,000.00 + 5 % of 500.00 = 85.00 — and a bill discount shrinks each item's share of the base first", async () => {
      await loaded();
      fillIn();
      choose("inv-line-0-wht", "3%");
      fireEvent.click(screen.getByRole("button", { name: "+ เพิ่มรายการ" }));
      fireEvent.change(screen.getByLabelText("ชื่อรายการที่ 2"), { target: { value: "ติดตั้ง" } });
      fireEvent.change(screen.getAllByLabelText("ราคา/หน่วย (บาท)")[1], { target: { value: "500" } });
      choose("inv-line-1-lineType", "บริการ");
      choose("inv-line-1-wht", "5%");
      // 2,500.00 + 175.00 = 2,675.00; 60.00 + 25.00 = 85.00
      expect(totalsRow("ยอดรวมสุทธิ")).toHaveTextContent("2,675.00");
      expect(totalsRow("หักภาษี ณ ที่จ่าย")).toHaveTextContent("85.00");
      expect(totalsRow("ยอดชำระ (หลังหัก ณ ที่จ่าย)")).toHaveTextContent("2,590.00");
      // Bill discount 300.00 → base 2,200.00, shared 1,760.00 / 440.00: 52.80 + 22.00 = 74.80; total 2,354.00
      fireEvent.change(screen.getByLabelText("ส่วนลดท้ายบิล (บาท)"), { target: { value: "300" } });
      expect(totalsRow("ยอดรวมสุทธิ")).toHaveTextContent("2,354.00");
      expect(totalsRow("หักภาษี ณ ที่จ่าย")).toHaveTextContent("74.80");
      expect(totalsRow("ยอดชำระ (หลังหัก ณ ที่จ่าย)")).toHaveTextContent("2,279.20");
    });

    it("prices that include VAT: the rate is on the base with the VAT taken out — 3 % of 1,869.16 = 56.07", async () => {
      await loaded();
      fillIn();
      choose("inv-priceMode", "ราคารวม VAT แล้ว");
      choose("inv-line-0-wht", "3%");
      expect(totalsRow("ยอดรวมสุทธิ")).toHaveTextContent("2,000.00");
      expect(totalsRow("หักภาษี ณ ที่จ่าย")).toHaveTextContent("56.07");
      expect(totalsRow("ยอดชำระ (หลังหัก ณ ที่จ่าย)")).toHaveTextContent("1,943.93");
    });

    it("the request carries each item's rate as a number — what the rule gave, and what was picked", async () => {
      await loaded();
      choose("inv-companyId", /บริษัท ซี จำกัด/);
      fireEvent.change(screen.getByLabelText("ชื่อรายการที่ 1"), { target: { value: "ติดตั้ง" } });
      fireEvent.change(screen.getByLabelText("ราคา/หน่วย (บาท)"), { target: { value: "500" } });
      choose("inv-line-0-lineType", "บริการ");
      fireEvent.click(screen.getByRole("button", { name: "+ เพิ่มรายการ" }));
      fireEvent.change(screen.getByLabelText("ชื่อรายการที่ 2"), { target: { value: "เครื่องชั่ง" } });
      fireEvent.change(screen.getAllByLabelText("ราคา/หน่วย (บาท)")[1], { target: { value: "1000" } });
      choose("inv-line-1-wht", "5%");
      issue();
      await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/accounting/billing-notes/bn2"));
      const sent = bodyOf(NOTES, "POST");
      expect(sent.lines.map((l: { name: string; lineType: string; whtPercent: unknown }) => [l.name, l.lineType, l.whtPercent])).toEqual([
        ["ติดตั้ง", "service", 3],
        ["เครื่องชั่ง", "goods", 5],
      ]);
    });

    it("a rate such as 1.5 goes as 1.5", async () => {
      await loaded();
      choose("inv-companyId", /บริษัท ดี จำกัด/);
      fireEvent.change(screen.getByLabelText("ชื่อรายการที่ 1"), { target: { value: "ติดตั้ง" } });
      fireEvent.change(screen.getByLabelText("ราคา/หน่วย (บาท)"), { target: { value: "500" } });
      choose("inv-line-0-lineType", "บริการ");
      issue();
      await waitFor(() => expect(router.replace).toHaveBeenCalled());
      expect(bodyOf(NOTES, "POST").lines[0].whtPercent).toBe(1.5);
    });
  });

  describe("editing a note", () => {
    beforeEach(() => {
      params = { id: "bn2" };
    });
    /** The note as stored: the goods withheld at 3 % (chosen so), the service at none — against the customer's own 3 %. */
    const withRates = (rates: (number | null | undefined)[]) => ({
      ...DETAIL,
      note: { ...NOTE, lines: NOTE.lines.map((l, i) => ({ ...l, whtPercent: rates[i] })) },
    });
    const open = async (rates: (number | null | undefined)[]) => {
      override = (path, init) => {
        if (path === "/api/companies") return json([{ ...COMPANIES[0], whtPercent: "3.00" }]);
        if (path === NOTE_PATH && (init?.method ?? "GET") === "GET") return json(withRates(rates));
        return undefined;
      };
      render(<EditBillingNotePage />);
      await screen.findByTestId("billing-banner");
      await waitFor(() => expect(screen.getByLabelText("ผู้ขาย")).toHaveTextContent("สมหญิง ขายเก่ง"));
    };
    const SAVE = "บันทึกการแก้ไข";

    it("opens with every item's stored rate, as picked — nothing moves on its own: the customer's 3 % does not turn the service's ไม่หัก into 3 %, nor the goods' 3 % into ไม่หัก", async () => {
      await open([3, 0]);
      expect(whtOf(0)).toBe("3%");
      expect(whtOf(1)).toBe("ไม่หัก");
      // …and still so after the type of the service is changed back and forth.
      choose("inv-line-1-lineType", "สินค้า");
      choose("inv-line-1-lineType", "บริการ");
      expect(whtOf(1)).toBe("ไม่หัก");
      expect(whtOf(0)).toBe("3%");
    });

    it("a rate with decimals opens as it is (1.5%, offered among the choices); a note made before (no rate stored — null, or none) opens ไม่หัก", async () => {
      await open([1.5, null]);
      expect(whtOf(0)).toBe("1.5%");
      expect(choicesOf(0).choices).toEqual(["ไม่หัก", "1%", "1.5%", "2%", "3%", "5%"]);
      expect(whtOf(1)).toBe("ไม่หัก");
    });

    it("the totals box starts from the stored rates: 3 % of the goods' 2,000.00 = 60.00 withheld, 2,615.00 to pay", async () => {
      await open([3, 0]);
      expect(totalsRow("หักภาษี ณ ที่จ่าย")).toHaveTextContent("60.00");
      expect(totalsRow("ยอดชำระ (หลังหัก ณ ที่จ่าย)")).toHaveTextContent("2,615.00");
    });

    it("saves with PUT carrying each item's rate — as stored when untouched, as picked when changed", async () => {
      await open([3, 0]);
      fireEvent.click(screen.getByRole("button", { name: SAVE }));
      await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/accounting/billing-notes/bn2"));
      expect(bodyOf(NOTE_PATH, "PUT").lines.map((l: { whtPercent: unknown }) => l.whtPercent)).toEqual([3, 0]);
    });

    it("a rate changed alone is sent", async () => {
      await open([3, 0]);
      choose("inv-line-1-wht", "5%");
      fireEvent.click(screen.getByRole("button", { name: SAVE }));
      await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/accounting/billing-notes/bn2"));
      expect(bodyOf(NOTE_PATH, "PUT").lines.map((l: { whtPercent: unknown }) => l.whtPercent)).toEqual([3, 5]);
    });

    it("an item added while editing follows the rule (a service takes the customer's rate); the stored ones do not move", async () => {
      await open([3, 0]);
      fireEvent.click(screen.getByRole("button", { name: "+ เพิ่มรายการ" }));
      expect(whtOf(2)).toBe("ไม่หัก");
      choose("inv-line-2-lineType", "บริการ");
      expect(whtOf(2)).toBe("3%");
      expect([whtOf(0), whtOf(1)]).toEqual(["3%", "ไม่หัก"]);
    });
  });

  describe("the other editors have none of it", () => {
    it("a note of invoices' form has no withholding field", async () => {
      render(<NewBillingNotePage />);
      await screen.findByText("เลือกลูกค้าก่อน");
      expect(screen.queryByLabelText(WHT)).not.toBeInTheDocument();
    });
  });
});

// ── One note ──────────────────────────────────────────────────────────────────
describe("one note of typed items", () => {
  beforeEach(() => {
    params = { id: "bn2" };
  });
  async function loaded() {
    render(<BillingNotePage />);
    await screen.findByTestId("billing-paper");
  }
  const aside = () => within(screen.getByLabelText("การทำรายการกับใบวางบิล"));

  it("prints its own items as the paper's table — no invoice sub-heading — with the totals of the note and the withholding on its services", async () => {
    await loaded();
    const paper = within(screen.getByTestId("billing-copy-original"));
    expect(paper.getByText("เครื่องชั่ง AND GR-200")).toBeInTheDocument();
    expect(paper.getByText("ติดตั้ง")).toBeInTheDocument();
    expect(paper.queryByText(/ใบแจ้งหนี้ INV/)).not.toBeInTheDocument();
    expect(paper.queryByText(/ใบแจ้งหนี้ ·/)).not.toBeInTheDocument();
    // 2,500.00 + 175.00 = 2,675.00; 3 % (the customer's usual) of the 500.00 of services = 15.00.
    const row = (label: string) => paper.getByText(label).closest("[data-row]")!.querySelector("[data-amount]")!.textContent;
    expect([row("จำนวนเงินรวมทั้งสิ้น"), row("หักภาษี ณ ที่จ่ายทั้งสิ้น"), row("ยอดจ่าย")]).toEqual(["2,675.00", "15.00", "2,660.00"]);
    expect(paper.getByText("ติดตั้ง").closest("tr")!.textContent).toContain("3 %");
    expect(paper.getByText("ผู้ขาย", { selector: "dt" }).nextElementSibling).toHaveTextContent("สมหญิง ขายเก่ง");
    expect(paper.getByText("นัดรับเช็ควันศุกร์")).toBeInTheDocument();
    // The paper's own number is the note's.
    expect(paper.getAllByText("BN2026120001").length).toBeGreaterThan(0);
  });

  it("an item's description (v62) is printed under its name on the paper — as the invoice's is", async () => {
    override = (path) =>
      path === NOTE_PATH
        ? json({ ...DETAIL, own: { ...DETAIL.own, lines: [{ ...DETAIL.own.lines[0], detailLines: ["0.001 ความละเอียด"] }, DETAIL.own.lines[1]] } })
        : undefined;
    await loaded();
    for (const id of ["billing-copy-original", "billing-copy-duplicate"]) {
      const rows = [...within(screen.getByTestId(id)).getByTestId("billing-paper-items").querySelectorAll("tbody tr.bn-row")];
      const first = rows[0].querySelector("td:nth-child(2)") as HTMLElement;
      expect(first.firstChild!.textContent).toBe("เครื่องชั่ง AND GR-200");
      expect(first.querySelector("span")!.textContent).toBe("0.001 ความละเอียด");
      expect((rows[1].querySelector("td:nth-child(2)") as HTMLElement).querySelector("span")).toBeNull();
    }
  });

  it("a note whose items carry their own rates (lineWht) prints each item's own — goods too — and the total is worked out from them; the customer's usual 3 % is not used", async () => {
    override = (path) =>
      path === NOTE_PATH
        ? json({ ...DETAIL, own: { ...DETAIL.own, lineWht: true, lines: [{ ...DETAIL.own.lines[0], whtPercent: 3 }, { ...DETAIL.own.lines[1], whtPercent: 0 }] } })
        : undefined;
    await loaded();
    const paper = within(screen.getByTestId("billing-copy-original"));
    // The goods are withheld at 3 % (60.00 of the 2,000.00); the service, chosen ไม่หัก, is not — whatever the customer's usual rate.
    expect(paper.getByText("เครื่องชั่ง AND GR-200").closest("tr")!.textContent).toContain("3 %");
    expect(paper.getByText("ติดตั้ง").closest("tr")!.textContent).toContain("ไม่หัก");
    expect(paper.getByText("ติดตั้ง").closest("tr")!.textContent).not.toContain("3 %");
    const row = (label: string) => paper.getByText(label).closest("[data-row]")!.querySelector("[data-amount]")!.textContent;
    expect([row("จำนวนเงินรวมทั้งสิ้น"), row("หักภาษี ณ ที่จ่ายทั้งสิ้น"), row("ยอดจ่าย")]).toEqual(["2,675.00", "60.00", "2,615.00"]);
  });

  it("says what it is — a statement, not receivable, not a sale, no money through it — instead of the invoices and payments sections", async () => {
    await loaded();
    expect(screen.getByTestId("billing-statement-note")).toHaveTextContent(
      "ใบวางบิลแบบพิมพ์รายการเอง — แจ้งยอดให้ลูกค้าเท่านั้น ยังไม่เป็นลูกหนี้และยังไม่นับเป็นยอดขาย · รับชำระที่ใบนี้ไม่ได้ (รับผ่านใบแจ้งหนี้)"
    );
    expect(screen.queryByTestId("billing-invoices")).not.toBeInTheDocument();
    expect(screen.queryByTestId("billing-payment-groups")).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "ใบแจ้งหนี้ในใบวางบิล ตอนนี้" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "การรับชำระตามใบวางบิล" })).not.toBeInTheDocument();
    expect(screen.queryByText("ยังไม่มีการรับชำระ")).not.toBeInTheDocument();
  });

  it("the aside: the number, the badge แจ้งยอด, the amount billed — no รับชำระแล้ว, no ยังค้าง, no way to receive money", async () => {
    await loaded();
    expect(aside().getByText("BN2026120001")).toBeInTheDocument();
    expect(aside().getByText("แจ้งยอด")).toBeInTheDocument();
    expect(aside().getByText("ยอดวางบิล").nextElementSibling).toHaveTextContent("2,675.00");
    expect(aside().queryByText("รับชำระแล้ว")).not.toBeInTheDocument();
    expect(aside().queryByText("ยังค้าง")).not.toBeInTheDocument();
    expect(screen.queryByTestId("billing-outstanding")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "รับชำระตามใบวางบิล" })).not.toBeInTheDocument();
  });

  it("what stays: print / PDF, แก้ไขใบวางบิล (to its own edit page), แก้หมายเหตุ, ยกเลิก and ลบ", async () => {
    await loaded();
    expect(screen.getByRole("button", { name: "พิมพ์ / บันทึก PDF" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "แก้ไขใบวางบิล" })).toHaveAttribute("href", "/accounting/billing-notes/bn2/edit");
    expect(screen.getByRole("button", { name: "แก้หมายเหตุ" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "ยกเลิกใบวางบิล" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "ลบใบวางบิล" })).toBeInTheDocument();
  });

  // v67, step 2: a note made before the rule has neither the customer's tax id nor the tick — it prints, with a warning on screen.
  it("a note with neither a tax id nor the tick has the warning above the print button; one made with the tick has the small grey line instead", async () => {
    override = (path, init) =>
      path === NOTE_PATH && (init?.method ?? "GET") === "GET" ? json({ ...DETAIL, note: { ...NOTE, buyerTaxId: "", buyerNoTaxId: false } }) : undefined;
    await loaded();
    const warning = screen.getByTestId("no-buyer-tax-id-warning");
    // The signature picker (2026-12-16) sits between the notice and the button: notice → picker → print button.
    expect(warning.nextElementSibling).toBe(screen.getByTestId("paper-signature-picker"));
    expect(screen.getByTestId("paper-signature-picker").nextElementSibling).toBe(screen.getByRole("button", { name: "พิมพ์ / บันทึก PDF" }));
    expect(screen.queryByTestId("buyer-no-tax-id-note")).not.toBeInTheDocument();
  });

  it("a note made with the tick: no warning, the grey line says it was ticked", async () => {
    override = (path, init) =>
      path === NOTE_PATH && (init?.method ?? "GET") === "GET" ? json({ ...DETAIL, note: { ...NOTE, buyerTaxId: "", buyerNoTaxId: true } }) : undefined;
    await loaded();
    expect(screen.queryByTestId("no-buyer-tax-id-warning")).not.toBeInTheDocument();
    expect(screen.getByTestId("buyer-no-tax-id-note")).toHaveTextContent("ลูกค้าไม่มีเลขผู้เสียภาษี (ติ๊กไว้ตอนออกเอกสาร)");
  });

  it("is cancelled with a reason — nothing was received against it, so nothing stops it", async () => {
    override = (path, init) => (path === `${NOTE_PATH}/void` && init?.method === "POST" ? json({ id: "bn2", status: "void" }) : undefined);
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: "ยกเลิกใบวางบิล" }));
    const dialog = screen.getByRole("dialog", { name: "ยกเลิกใบวางบิลนี้?" });
    fireEvent.change(within(dialog).getByLabelText(/เหตุผล/), { target: { value: "ลูกค้าขอแก้ราคา" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "ยืนยันยกเลิก" }));
    await waitFor(() => expect(calls(`${NOTE_PATH}/void`, "POST")).toHaveLength(1));
    expect(bodyOf(`${NOTE_PATH}/void`, "POST")).toEqual({ reason: "ลูกค้าขอแก้ราคา" });
  });

  it("its text can be edited on the page, as any note's", async () => {
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: "แก้หมายเหตุ" }));
    fireEvent.change(screen.getByLabelText("หมายเหตุ (พิมพ์ในใบวางบิล)"), { target: { value: "เดี๋ยวค่อยเก็บเงิน" } });
    fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
    await waitFor(() => expect(calls(NOTE_PATH, "PATCH")).toHaveLength(1));
    expect(bodyOf(NOTE_PATH, "PATCH")).toEqual({ note: "เดี๋ยวค่อยเก็บเงิน" });
  });

  it("a cancelled one says so and has no edit link — the badge is ยกเลิก", async () => {
    override = (path, init) =>
      path === NOTE_PATH && (init?.method ?? "GET") === "GET" ? json({ ...DETAIL, billingStatus: "cancelled", note: { ...NOTE, status: "void", voidReason: "ผิด" } }) : undefined;
    await loaded();
    expect(screen.getByText("ใบวางบิลนี้ถูกยกเลิกแล้ว")).toBeInTheDocument();
    expect(aside().getByText("ยกเลิก")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "แก้ไขใบวางบิล" })).not.toBeInTheDocument();
  });

  it("an answer without a kind (an older one) is a note of invoices: its sections stay", async () => {
    override = (path) =>
      path === NOTE_PATH
        ? json({
            ...DETAIL, kind: undefined, own: undefined, billingStatus: "open", note: { ...NOTE, lines: [] }, outstandingSatang: 107000,
            invoices: [{
              id: "A", docNo: "INV2026110001", status: "issued", issueDate: "2026-11-01", dueDate: "2026-12-01", billedSatang: 107000, totalSatang: 107000, vatSatang: 7000, paidSatang: 0,
              vatPaidSatang: 0, outstandingSatang: 107000, serviceBaseSatang: 0, receiptIsTaxInvoice: false,
              paper: { priceMode: "exclusive", vatRate: 7, discountSatang: 0, depositSatang: 0, vatBaseSatang: 100000, vatSatang: 7000, totalSatang: 107000, creditedSatang: 0, lines: [{ lineType: "goods", name: "เครื่อง Thickness", qty: 1, unit: "เครื่อง", unitPriceSatang: 100000, discountSatang: 0 }] },
            }],
          })
        : undefined;
    await loaded();
    expect(screen.getByTestId("billing-invoices")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "การรับชำระตามใบวางบิล" })).toBeInTheDocument();
    expect(screen.queryByTestId("billing-statement-note")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "รับชำระตามใบวางบิล" })).toBeInTheDocument();
  });
});

// ── The list ──────────────────────────────────────────────────────────────────
describe("the billing-note list", () => {
  it("a note of typed items says 'พิมพ์รายการเอง' where one of invoices says how many — แจ้งยอด, owing nothing", async () => {
    override = (path) =>
      path === NOTES
        ? json([
            { id: "bn1", docNo: "BN2026110001", kind: "invoices", lineCount: 0, billingStatus: "partial", issueDate: "2026-11-19", dueDate: "2026-11-30", buyerName: "บริษัท เอ จำกัด", totalSatang: 160500, outstandingSatang: 53500, invoiceCount: 2 },
            { id: "bn2", docNo: "BN2026120001", kind: "items", lineCount: 2, billingStatus: "statement", issueDate: "2026-12-08", dueDate: "2027-01-07", buyerName: "บริษัท บี จำกัด", totalSatang: 267500, outstandingSatang: 0, invoiceCount: 0 },
          ])
        : undefined;
    render(<BillingNoteListPage />);
    const table = within(await screen.findByTestId("billing-table"));
    const typed = table.getByRole("link", { name: "BN2026120001" }).closest("tr")!;
    expect(typed).toHaveTextContent("บริษัท บี จำกัด · พิมพ์รายการเอง");
    expect(typed.textContent).not.toMatch(/0 ใบ/);
    expect(within(typed).getByText("แจ้งยอด")).toBeInTheDocument();
    expect(within(typed).getByText("2,675.00")).toBeInTheDocument();
    // ยังค้าง: none.
    const cells = typed.querySelectorAll("td");
    expect(cells[6]).toHaveTextContent("—"); // cells[0] is the tick box (Q8.2)
    expect(within(typed).getByRole("link", { name: "BN2026120001" })).toHaveAttribute("href", "/accounting/billing-notes/bn2");
    // The note of invoices is as it was.
    const bills = table.getByRole("link", { name: "BN2026110001" }).closest("tr")!;
    expect(bills).toHaveTextContent("บริษัท เอ จำกัด · 2 ใบ");
    expect(bills).not.toHaveTextContent("พิมพ์รายการเอง");
    expect(within(bills).getByText("ชำระบางส่วน")).toBeInTheDocument();
    expect(within(bills).getByText("535.00")).toBeInTheDocument();
  });

  it("an answer without a kind (an older one) reads as a note of invoices", async () => {
    override = (path) =>
      path === NOTES
        ? json([{ id: "bn1", docNo: "BN2026110001", billingStatus: "open", issueDate: "2026-11-19", dueDate: "2026-11-30", buyerName: "บริษัท เอ จำกัด", totalSatang: 160500, outstandingSatang: 160500, invoiceCount: 2 }])
        : undefined;
    render(<BillingNoteListPage />);
    const table = within(await screen.findByTestId("billing-table"));
    expect(table.getByText(/· 2 ใบ/)).toBeInTheDocument();
    expect(table.queryByText(/พิมพ์รายการเอง/)).not.toBeInTheDocument();
  });
});
