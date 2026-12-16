/**
 * Billing notes, through the real pages:
 *  • making one: the customer's invoices still owing, all ticked, the total
 *    following the ticks — nothing sent until one is picked; the credit in days
 *    (starting from the invoices' own) with the due date worked out under it;
 *  • one note: the paper, its invoices as they stand now, money received
 *    against it — one dialog, one combined receipt (two when goods and
 *    services mix), the withholding worked out on each invoice's services;
 *  • printing: one button for original + copy, the PDF's name; editing the note's text;
 *  • cancelling it with a reason; the list; its receipt printed as one.
 */
import { render, screen, fireEvent, waitFor, within, act } from "@testing-library/react";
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
import ReceiptDocumentPage from "@/app/accounting/receipts/[id]/page";
import { describeSignatureOnPage } from "../helpers/signatureOnPage";

const SELLER = { name: "บริษัท โปรฟิน แล็บ จำกัด", address: "93 นนทบุรี", taxId: "0107537000114", branchCode: "00000", phone: "", email: "" };
const SETTINGS = { seller: SELLER, sellerVersionId: "v1", vatRate: 7, creditDays: 30, bankAccounts: [] };
const OPEN = [
  { id: "A", docNo: "INV2026110001", issueDate: "2026-11-01", dueDate: "2026-12-01", creditDays: 30, salespersonId: "sp1", totalSatang: 107000, paidSatang: 0, outstandingSatang: 107000, billedOn: [] },
  { id: "B", docNo: "INV2026110002", issueDate: "2026-11-05", dueDate: "2026-11-20", creditDays: 15, salespersonId: "sp2", totalSatang: 53500, paidSatang: 0, outstandingSatang: 53500, billedOn: [{ id: "bn0", docNo: "BN2026100003" }] },
];
/** A: goods 1,070.00 (the tax invoice already) · B: services 535.00 (500.00 before VAT). */
const NOTE = {
  note: {
    id: "bn1", docNo: "BN2026110001", status: "issued", issueDate: "2026-11-19", dueDate: "2026-12-19", creditDays: 30, buyerName: "บริษัท เอ จำกัด",
    buyerAddress: "1 ถนนงามวงศ์วาน", buyerTaxId: "0107537000114", buyerBranch: "00000", totalSatang: 160500, note: "นัดรับเช็ควันศุกร์", voidReason: null,
  },
  salespersonName: "Pumin Lomwong",
  billingStatus: "open",
  invoices: [
    { id: "A", docNo: "INV2026110001", status: "issued", issueDate: "2026-11-01", dueDate: "2026-12-01", billedSatang: 107000, totalSatang: 107000, vatSatang: 7000, paidSatang: 0, vatPaidSatang: 0, outstandingSatang: 107000, serviceBaseSatang: 0, receiptIsTaxInvoice: false,
      paper: { priceMode: "exclusive", vatRate: 7, discountSatang: 0, depositSatang: 0, vatBaseSatang: 100000, vatSatang: 7000, totalSatang: 107000, creditedSatang: 0, lines: [{ lineType: "goods", name: "เครื่อง Thickness", qty: 1, unit: "เครื่อง", unitPriceSatang: 100000, discountSatang: 0 }] } },
    { id: "B", docNo: "INV2026110002", status: "issued", issueDate: "2026-11-05", dueDate: "2026-12-05", billedSatang: 53500, totalSatang: 53500, vatSatang: 3500, paidSatang: 0, vatPaidSatang: 0, outstandingSatang: 53500, serviceBaseSatang: 50000, receiptIsTaxInvoice: true,
      paper: { priceMode: "exclusive", vatRate: 7, discountSatang: 0, depositSatang: 0, vatBaseSatang: 50000, vatSatang: 3500, totalSatang: 53500, creditedSatang: 0, lines: [{ lineType: "service", name: "ติดตั้ง", qty: 1, unit: "งาน", unitPriceSatang: 50000, discountSatang: 0 }] } },
  ],
  outstandingSatang: 160500,
  receivedSatang: 0,
  payments: [],
  defaultWhtPercent: 3,
  seller: SELLER,
  impact: { status: "issued", docNo: "BN2026110001", isLatestNumber: true, livePayments: 0, dependentDocs: 0, sale: null, machines: { total: 0, withHistory: 0 }, blockedReason: null },
};

/** The salespeople the form's ผู้ขาย picks from (A was sold by Pumin, B by สมหญิง). */
const PEOPLE = [{ id: "sp1", name: "Pumin Lomwong" }, { id: "sp2", name: "สมหญิง ขายเก่ง" }];

const json = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body });
let override: ((path: string, init?: RequestInit) => unknown) | null;
let fetchMock: ReturnType<typeof vi.fn>;
const calls = (path: string, method = "GET") =>
  fetchMock.mock.calls.filter(([u, i]) => new URL(String(u), "http://localhost").pathname === path && ((i as RequestInit | undefined)?.method ?? "GET") === method);
const bodyOf = (path: string, method: string) => JSON.parse(String((calls(path, method)[0][1] as RequestInit).body));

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
      case "/api/accounting/billing-notes/open-invoices": return json(OPEN);
      case "/api/accounting/billing-notes/bn1": return json(NOTE);
      case "/api/accounting/documents/next-number": return json({ docNo: "RE2026110007" });
      case "/api/companies": return json([{ id: "co1", name: "บริษัท เอ จำกัด", taxId: "0107537000114", branchCode: "00000" }]);
      case "/api/customers": return json([]);
      case "/api/salespeople": return json(PEOPLE);
      case "/api/products": return json([]);
      default: return json([]);
    }
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("making a billing note", () => {
  beforeEach(() => {
    search = new URLSearchParams("companyId=co1");
  });
  async function loaded() {
    render(<NewBillingNotePage />);
    await screen.findByTestId("billing-candidates");
  }

  it("the module's usual width (only one note's own page is wider)", async () => {
    await loaded();
    expect(document.querySelector("main .max-w-7xl")).not.toBeNull();
    expect(document.querySelector('main [class~="max-w-[100rem]"]')).toBeNull();
  });

  it("lists the customer's invoices still owing, all ticked — says one is on another note — the total following the ticks", async () => {
    await loaded();
    expect(calls("/api/accounting/billing-notes/open-invoices")[0][0]).toContain("companyId=co1");
    expect(screen.getByTestId("billing-total")).toHaveTextContent("รวม 2 ใบ · 1,605.00 บาท");
    expect(screen.getByText(/อยู่ในใบวางบิล BN2026100003 แล้ว/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox", { name: "วางบิล INV2026110002" }));
    expect(screen.getByTestId("billing-total")).toHaveTextContent("รวม 1 ใบ · 1,070.00 บาท");
  });

  it("asks for an invoice before sending anything, then makes it and opens it", async () => {
    override = (path, init) => (path === "/api/accounting/billing-notes" && init?.method === "POST" ? json({ id: "bn1" }, 201) : undefined);
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: "ไม่เลือกทั้งหมด" }));
    fireEvent.click(screen.getByRole("button", { name: "ออกใบวางบิล" }));
    expect(await screen.findByText("กรุณาเลือกใบแจ้งหนี้อย่างน้อย 1 ใบ")).toBeInTheDocument();
    expect(calls("/api/accounting/billing-notes", "POST")).toHaveLength(0);

    fireEvent.click(screen.getByRole("button", { name: "เลือกทั้งหมด" }));
    fireEvent.change(screen.getByLabelText("หมายเหตุ (พิมพ์ในใบวางบิล)"), { target: { value: "นัดรับเช็ควันศุกร์" } });
    fireEvent.click(screen.getByRole("button", { name: "ออกใบวางบิล" }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/accounting/billing-notes/bn1"));
    // The credit starts from the invoices' own (30 and 15 days: a tie in count goes to the larger).
    expect(bodyOf("/api/accounting/billing-notes", "POST")).toEqual({
      companyId: "co1", buyerName: "", invoiceIds: ["A", "B"], issueDate: "2026-11-19", creditDays: 30, note: "นัดรับเช็ควันศุกร์",
      // ผู้ขาย: the latest invoice's (B, sold by สมหญิง).
      salespersonId: "sp2",
    });
  });

  it("asks for the CREDIT in days — not a date agreed to pay — starting from the invoices', with the due date worked out live under it (DD/MM/YYYY)", async () => {
    await loaded();
    expect(screen.queryByLabelText(/นัดชำระ|นัดรับเช็ค/)).not.toBeInTheDocument();
    const credit = screen.getByLabelText("เครดิต (วัน)");
    expect(credit).toHaveValue("30");
    // 19 Nov 2026 + 30 days
    expect(screen.getByTestId("billing-due")).toHaveTextContent("ครบกำหนด 19/12/2026");
    fireEvent.change(credit, { target: { value: "45" } });
    expect(screen.getByTestId("billing-due")).toHaveTextContent("ครบกำหนด 03/01/2027");
    fireEvent.change(credit, { target: { value: "0" } });
    expect(screen.getByTestId("billing-due")).toHaveTextContent("ครบกำหนด 19/11/2026");
  });

  it("follows the invoices ticked until the credit is typed — then it stays as typed", async () => {
    await loaded();
    const credit = screen.getByLabelText("เครดิต (วัน)");
    // Only B (15 days).
    fireEvent.click(screen.getByRole("checkbox", { name: "วางบิล INV2026110001" }));
    expect(credit).toHaveValue("15");
    expect(screen.getByTestId("billing-due")).toHaveTextContent("ครบกำหนด 04/12/2026");
    // Nothing ticked: 0.
    fireEvent.click(screen.getByRole("checkbox", { name: "วางบิล INV2026110002" }));
    expect(credit).toHaveValue("0");
    fireEvent.click(screen.getByRole("checkbox", { name: "วางบิล INV2026110001" }));
    expect(credit).toHaveValue("30");
    // Typed: it is the admin's now.
    fireEvent.change(credit, { target: { value: "7" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "วางบิล INV2026110002" }));
    expect(credit).toHaveValue("7");
  });

  it("sends the credit typed; a credit that is not 0–365 whole days is refused with nothing sent", async () => {
    override = (path, init) => (path === "/api/accounting/billing-notes" && init?.method === "POST" ? json({ id: "bn1" }, 201) : undefined);
    await loaded();
    const credit = screen.getByLabelText("เครดิต (วัน)");
    for (const bad of ["366", "-1", "abc", "1.5"]) {
      fireEvent.change(credit, { target: { value: bad } });
      fireEvent.click(screen.getByRole("button", { name: "ออกใบวางบิล" }));
      expect(await screen.findByText("เครดิตต้องอยู่ระหว่าง 0–365 วัน")).toBeInTheDocument();
      expect(screen.queryByTestId("billing-due")).not.toBeInTheDocument();
    }
    expect(calls("/api/accounting/billing-notes", "POST")).toHaveLength(0);
    fireEvent.change(credit, { target: { value: " 60 " } });
    fireEvent.click(screen.getByRole("button", { name: "ออกใบวางบิล" }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/accounting/billing-notes/bn1"));
    expect(bodyOf("/api/accounting/billing-notes", "POST")).toMatchObject({ creditDays: 60 });
    expect(bodyOf("/api/accounting/billing-notes", "POST")).not.toHaveProperty("dueDate");
  });

  // ── The owner, 2026-12-08: "เพิ่มผู้ขายได้" ──
  describe("ผู้ขาย — chosen from the salespeople, or a new one added right there", () => {
    const POSTED = (path: string, init?: RequestInit) =>
      path === "/api/accounting/billing-notes" && init?.method === "POST" ? json({ id: "bn1" }, 201) : undefined;
    const field = () => screen.getByLabelText("ผู้ขาย");
    async function choose(label: string | RegExp) {
      fireEvent.click(field());
      const panel = document.querySelector("[data-dropdown-panel]") as HTMLElement;
      fireEvent.click(within(panel).getByText(label));
    }
    async function typeInList(text: string) {
      fireEvent.click(field());
      fireEvent.change(within(document.querySelector("[data-dropdown-panel]") as HTMLElement).getByPlaceholderText("ค้นหา..."), { target: { value: text } });
    }

    it("starts as the latest ticked invoice's salesperson — following the ticks until one is chosen", async () => {
      await loaded();
      await waitFor(() => expect(field()).toHaveTextContent("สมหญิง ขายเก่ง"));
      // Only A ticked: A's (Pumin).
      fireEvent.click(screen.getByRole("checkbox", { name: "วางบิล INV2026110002" }));
      expect(field()).toHaveTextContent("Pumin Lomwong");
      // Chosen: it is the admin's now.
      await choose("— ไม่ระบุ —");
      expect(field()).toHaveTextContent("— ไม่ระบุ —");
      fireEvent.click(screen.getByRole("checkbox", { name: "วางบิล INV2026110002" }));
      expect(field()).toHaveTextContent("— ไม่ระบุ —");
    });

    it("sends the one chosen — '' for none", async () => {
      override = POSTED;
      await loaded();
      await choose("Pumin Lomwong");
      fireEvent.click(screen.getByRole("button", { name: "ออกใบวางบิล" }));
      await waitFor(() => expect(calls("/api/accounting/billing-notes", "POST")).toHaveLength(1));
      expect(bodyOf("/api/accounting/billing-notes", "POST")).toMatchObject({ salespersonId: "sp1" });
    });

    it("an invoice's salesperson no longer in the list (deleted) starts as none", async () => {
      override = (path, init) =>
        path === "/api/accounting/billing-notes/open-invoices" ? json(OPEN.map((o) => ({ ...o, salespersonId: "gone" }))) : POSTED(path, init);
      await loaded();
      await waitFor(() => expect(field()).toHaveTextContent("— ไม่ระบุ —"));
      fireEvent.click(screen.getByRole("button", { name: "ออกใบวางบิล" }));
      await waitFor(() => expect(calls("/api/accounting/billing-notes", "POST")).toHaveLength(1));
      expect(bodyOf("/api/accounting/billing-notes", "POST")).toMatchObject({ salespersonId: "" });
    });

    it("a name not in the list: '+ เพิ่มเซลล์ใหม่ “…”' adds it to the salespeople and picks it", async () => {
      override = (path, init) =>
        path === "/api/salespeople" && init?.method === "POST" ? json({ id: "sp9", name: "คุณใหม่ ใจดี" }, 201) : POSTED(path, init);
      await loaded();
      await typeInList("  คุณใหม่ ใจดี ");
      fireEvent.click(within(document.querySelector("[data-dropdown-panel]") as HTMLElement).getByText("+ เพิ่มเซลล์ใหม่ “คุณใหม่ ใจดี”"));
      await waitFor(() => expect(field()).toHaveTextContent("คุณใหม่ ใจดี"));
      expect(bodyOf("/api/salespeople", "POST")).toEqual({ name: "คุณใหม่ ใจดี" });
      // It is in the list from now on.
      fireEvent.click(field());
      expect(within(document.querySelector("[data-dropdown-panel]") as HTMLElement).getByText("คุณใหม่ ใจดี")).toBeInTheDocument();
      fireEvent.click(field());
      fireEvent.click(screen.getByRole("button", { name: "ออกใบวางบิล" }));
      await waitFor(() => expect(calls("/api/accounting/billing-notes", "POST")).toHaveLength(1));
      expect(bodyOf("/api/accounting/billing-notes", "POST")).toMatchObject({ salespersonId: "sp9" });
    });

    it("the salespeople list not read: the invoice's salesperson is still sent — and the field says one is set, not 'none'", async () => {
      override = (path, init) => (path === "/api/salespeople" && (init?.method ?? "GET") === "GET" ? json({ error: "x" }, 500) : POSTED(path, init));
      await loaded();
      await waitFor(() => expect(field()).toHaveTextContent("เซลล์ที่ตั้งไว้ (โหลดรายชื่อไม่ได้)"));
      fireEvent.click(screen.getByRole("button", { name: "ออกใบวางบิล" }));
      await waitFor(() => expect(calls("/api/accounting/billing-notes", "POST")).toHaveLength(1));
      expect(bodyOf("/api/accounting/billing-notes", "POST")).toMatchObject({ salespersonId: "sp2" });
    });

    it("no add for a name already in the list (any case or spacing) — and none for an empty search", async () => {
      await loaded();
      await typeInList(" pumin  lomwong ");
      expect(screen.queryByText(/\+ เพิ่มเซลล์ใหม่/)).not.toBeInTheDocument();
      fireEvent.click(field());
      fireEvent.click(field());
      expect(screen.queryByText(/\+ เพิ่มเซลล์ใหม่/)).not.toBeInTheDocument();
    });

    it("says why when adding fails, and keeps the choice as it was", async () => {
      override = (path, init) =>
        path === "/api/salespeople" && init?.method === "POST" ? json({ error: "เพิ่มพนักงานขายไม่สำเร็จ" }, 500) : undefined;
      await loaded();
      await waitFor(() => expect(field()).toHaveTextContent("สมหญิง ขายเก่ง"));
      await typeInList("คุณใหม่");
      fireEvent.click(within(document.querySelector("[data-dropdown-panel]") as HTMLElement).getByText("+ เพิ่มเซลล์ใหม่ “คุณใหม่”"));
      expect(await screen.findByText("เพิ่มพนักงานขายไม่สำเร็จ")).toBeInTheDocument();
      expect(field()).toHaveTextContent("สมหญิง ขายเก่ง");
    });
  });

  it("an empty credit is 0 days", async () => {
    override = (path, init) => (path === "/api/accounting/billing-notes" && init?.method === "POST" ? json({ id: "bn1" }, 201) : undefined);
    await loaded();
    fireEvent.change(screen.getByLabelText("เครดิต (วัน)"), { target: { value: "" } });
    expect(screen.getByTestId("billing-due")).toHaveTextContent("ครบกำหนด 19/11/2026");
    fireEvent.click(screen.getByRole("button", { name: "ออกใบวางบิล" }));
    await waitFor(() => expect(calls("/api/accounting/billing-notes", "POST")).toHaveLength(1));
    expect(bodyOf("/api/accounting/billing-notes", "POST")).toMatchObject({ creditDays: 0 });
  });
});

describe("one billing note", () => {
  beforeEach(() => {
    params = { id: "bn1" };
  });
  async function loaded() {
    render(<BillingNotePage />);
    await screen.findByTestId("billing-paper");
  }

  it("the page is wider than the module's others, so the paper has room to grow on screen (owner, 2026-12-08: bigger letters to read)", async () => {
    await loaded();
    const main = document.querySelector("main")!;
    expect(main.querySelector('[class~="max-w-[100rem]"]')).not.toBeNull();
    expect(main.querySelector(".max-w-7xl")).toBeNull();
  });

  it("prints its invoices' ITEMS, the totals the note billed, the credit and the salesperson — and says what they owe now", async () => {
    await loaded();
    const paper = within(screen.getByTestId("billing-copy-original"));
    // Two invoices: a sub-heading above each one's items.
    expect(paper.getByText("ใบแจ้งหนี้ INV2026110001 · 01/11/2026")).toBeInTheDocument();
    expect(paper.getByText("ใบแจ้งหนี้ INV2026110002 · 05/11/2026")).toBeInTheDocument();
    expect(paper.getByText("เครื่อง Thickness")).toBeInTheDocument();
    expect(paper.getByText("ติดตั้ง")).toBeInTheDocument();
    // 1,070.00 + 535.00 = 1,605.00; 3 % (the customer's usual) of B's 500.00 of services = 15.00.
    const row = (label: string) => paper.getByText(label).closest("[data-row]")!.querySelector("[data-amount]")!.textContent;
    expect([row("จำนวนเงินรวมทั้งสิ้น"), row("หักภาษี ณ ที่จ่ายทั้งสิ้น"), row("ยอดจ่าย")]).toEqual(["1,605.00", "15.00", "1,590.00"]);
    expect(paper.getByText("ติดตั้ง").closest("tr")!.textContent).toContain("3 %");
    // The right-hand block: the credit and the salesperson.
    expect(paper.getByText("เครดิต", { selector: "dt" }).nextElementSibling).toHaveTextContent("30 วัน");
    expect(paper.getByText("ครบกำหนด", { selector: "dt" }).nextElementSibling).toHaveTextContent("19/12/2026");
    expect(paper.getByText("ผู้ขาย", { selector: "dt" }).nextElementSibling).toHaveTextContent("Pumin Lomwong");
    expect(paper.getByText("นัดรับเช็ควันศุกร์")).toBeInTheDocument();
    expect(screen.getByTestId("billing-outstanding")).toHaveTextContent("1,605.00");
    expect(screen.getByText("รอชำระ")).toBeInTheDocument();
  });

  // Step 3.2b: a debit note issued after the note was made leaves the paper showing less debit than the invoice has now, so the
  // server scales the paper's services to its own net (`paper.serviceBaseSatang`) — the paper's withholding is worked on that,
  // while the payment dialog (the invoice as it stands now) keeps the invoice's own services.
  it("the paper's withholding is worked on the services the paper carries (paper.serviceBaseSatang), not the invoice's own — the dialog still uses the invoice's own", async () => {
    // B now has 550.00 of services (a debit note of services) — the paper, made before it, shows 500.00 of them.
    const [a, b] = NOTE.invoices;
    override = (path) =>
      path === "/api/accounting/billing-notes/bn1"
        ? json({ ...NOTE, invoices: [a, { ...b, serviceBaseSatang: 55000, paper: { ...b.paper, serviceBaseSatang: 25000 } }] })
        : undefined;
    await loaded();
    const paper = within(screen.getByTestId("billing-copy-original"));
    const row = (label: string) => paper.getByText(label).closest("[data-row]")!.querySelector("[data-amount]")!.textContent;
    // 3 % of the paper's 250.00 = 7.50 (not 3 % of the invoice's own 550.00 = 16.50).
    expect([row("จำนวนเงินรวมทั้งสิ้น"), row("หักภาษี ณ ที่จ่ายทั้งสิ้น"), row("ยอดจ่าย")]).toEqual(["1,605.00", "7.50", "1,597.50"]);
    fireEvent.click(screen.getByRole("button", { name: "รับชำระตามใบวางบิล" }));
    const dialog = screen.getByRole("dialog", { name: "รับชำระตามใบวางบิล" });
    // The dialog works on the invoice as it stands now: 3 % of 550.00 over its 535.00, paying 1,605.00 of 1,605.00.
    expect(within(dialog).getByLabelText("ยอดที่ถูกหัก (บาท)")).toHaveValue("16.50");
  });

  it("receives against it: one dialog, the withholding on the services, one receipt per kind — then links them", async () => {
    override = (path, init) =>
      path === "/api/accounting/billing-notes/bn1/payments" && init?.method === "POST"
        ? json({ receipts: [{ id: "re7", docNo: "RE2026110007", title: "ใบเสร็จรับเงิน" }, { id: "re8", docNo: "RE2026110008", title: "ใบเสร็จรับเงิน/ใบกำกับภาษี" }], groupId: "g1" }, 201)
        : undefined;
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: "รับชำระตามใบวางบิล" }));
    const dialog = screen.getByRole("dialog", { name: "รับชำระตามใบวางบิล" });
    expect(within(dialog).getByLabelText("ยอดที่ลูกค้าชำระ (บาท)")).toHaveValue("1,605.00");
    // 3% (the customer's usual) of B's 500.00 of services — A is goods.
    expect(within(dialog).getByLabelText("ยอดที่ถูกหัก (บาท)")).toHaveValue("15.00");
    expect(within(dialog).getByText(/ออกใบเสร็จรวมจากระบบ 2 ใบ/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "บันทึกรับชำระ" }));
    expect(await screen.findByRole("link", { name: "ใบเสร็จรับเงิน RE2026110007" })).toHaveAttribute("href", "/accounting/receipts/re7");
    expect(screen.getByRole("link", { name: "ใบเสร็จรับเงิน/ใบกำกับภาษี RE2026110008" })).toBeInTheDocument();
    expect(bodyOf("/api/accounting/billing-notes/bn1/payments", "POST")).toMatchObject({ amountSatang: 160500, whtSatang: 1500, whtPercent: 3 });
  });

  it("shows money received as one payment over its invoices, voided whole", async () => {
    const share = (id: string, documentId: string, amountSatang: number, receiptId: string, receiptNo: string) => ({
      id, documentId, documentNo: null, groupId: "g1", receiptId, receiptNo, receiptStatus: "issued", paidDate: "2026-11-19", method: "cheque", bankLabel: "",
      amountSatang, whtPercent: 0, whtSatang: 0, feeSatang: 0, netSatang: amountSatang, cert50Received: false, cert50Note: "", externalReceiptNo: "", note: "", voidedAt: null, voidReason: null,
    });
    override = (path) =>
      path === "/api/accounting/billing-notes/bn1"
        ? json({ ...NOTE, receivedSatang: 160500, outstandingSatang: 0, billingStatus: "paid", payments: [share("p1", "A", 107000, "re7", "RE2026110007"), share("p2", "B", 53500, "re8", "RE2026110008")] })
        : undefined;
    await loaded();
    const groups = within(screen.getByTestId("billing-payment-groups"));
    expect(groups.getAllByRole("listitem")).toHaveLength(1);
    expect(groups.getByText(/2 ใบแจ้งหนี้/)).toBeInTheDocument();
    expect(groups.getByRole("link", { name: "ใบเสร็จ RE2026110007" })).toBeInTheDocument();
    expect(groups.getByRole("link", { name: "ใบเสร็จ RE2026110008" })).toBeInTheDocument();
    expect(groups.getByRole("button", { name: "ยกเลิกรายการ (ทุกใบแจ้งหนี้)" })).toBeInTheDocument();
    // Money came in: no cancelling the note, nothing more to receive.
    expect(screen.queryByRole("button", { name: "ยกเลิกใบวางบิล" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "รับชำระตามใบวางบิล" })).not.toBeInTheDocument();
  });

  it("is cancelled with a reason", async () => {
    override = (path, init) => (path === "/api/accounting/billing-notes/bn1/void" && init?.method === "POST" ? json({ id: "bn1", status: "void" }) : undefined);
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: "ยกเลิกใบวางบิล" }));
    const dialog = screen.getByRole("dialog", { name: "ยกเลิกใบวางบิลนี้?" });
    fireEvent.click(within(dialog).getByRole("button", { name: "ยืนยันยกเลิก" }));
    expect(within(dialog).getByRole("alert")).toHaveTextContent("กรุณาบอกเหตุผลที่ยกเลิก");
    fireEvent.change(within(dialog).getByLabelText(/เหตุผล/), { target: { value: "ลูกค้าขอวางบิลใหม่" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "ยืนยันยกเลิก" }));
    await waitFor(() => expect(calls("/api/accounting/billing-notes/bn1/void", "POST")).toHaveLength(1));
    expect(bodyOf("/api/accounting/billing-notes/bn1/void", "POST")).toEqual({ reason: "ลูกค้าขอวางบิลใหม่" });
  });

  it("says it could not load, instead of breaking, on an answer that is not a billing note", async () => {
    override = (path) => (path === "/api/accounting/billing-notes/bn1" ? json({ note: { id: "bn1" } }) : undefined);
    render(<BillingNotePage />);
    expect(await screen.findByText("โหลดใบวางบิลไม่สำเร็จ")).toBeInTheDocument();
  });

  // ── Printing: ONE button, both copies in one file, named {us}_{number}_{customer} ──
  describe("printing", () => {
    const PAGE_TITLE = "หน้าใบวางบิล";
    const FILE = "บริษัท โปรฟิน แล็บ จำกัด_BN2026110001_บริษัท เอ จำกัด";
    let titleAtPrint: string[];
    let printSpy: ReturnType<typeof vi.spyOn>;
    beforeEach(() => {
      document.title = PAGE_TITLE;
      titleAtPrint = [];
      printSpy = vi.spyOn(window, "print").mockImplementation(() => { titleAtPrint.push(document.title); });
    });
    afterEach(() => {
      printSpy.mockRestore();
    });
    const printButton = () => screen.getByRole("button", { name: "พิมพ์ / บันทึก PDF" });

    it("one button — พิมพ์ / บันทึก PDF, saying ต้นฉบับ + สำเนา come in one file — replaces the two (พิมพ์ต้นฉบับ / พิมพ์สำเนา)", async () => {
      await loaded();
      expect(printButton()).toHaveAttribute("title", "ต้นฉบับ + สำเนา ในไฟล์เดียว");
      expect(screen.queryByRole("button", { name: "พิมพ์ต้นฉบับ" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "พิมพ์สำเนา" })).not.toBeInTheDocument();
    });

    it("prints once, with nothing to choose; the file is named {our company}_{number}_{customer} while print() runs, and put back at afterprint", async () => {
      await loaded();
      fireEvent.click(printButton());
      expect(printSpy).toHaveBeenCalledTimes(1);
      expect(titleAtPrint).toEqual([FILE]);
      window.dispatchEvent(new Event("afterprint"));
      expect(document.title).toBe(PAGE_TITLE);
    });

    it("the paper's font still arriving: the button waits for it (the sheets are cut from the real font), THEN prints — once, the file already named", async () => {
      await loaded();
      let arrive!: () => void;
      const ready = new Promise<void>((resolve) => { arrive = resolve; });
      Object.defineProperty(document, "fonts", { configurable: true, value: { status: "loading", ready, addEventListener: () => {}, removeEventListener: () => {} } });
      try {
        fireEvent.click(printButton());
        // Not yet — but the file name is already set (some browsers read it before anything else runs).
        expect(printSpy).not.toHaveBeenCalled();
        expect(document.title).toBe(FILE);
        arrive();
        await act(async () => { await ready; });
        await waitFor(() => expect(printSpy).toHaveBeenCalledTimes(1));
        expect(titleAtPrint).toEqual([FILE]);
      } finally {
        delete (document as unknown as { fonts?: unknown }).fonts;
      }
    });

    it("plain Ctrl+P (no button): beforeprint sets the name, afterprint gives the title back; the button AND beforeprint keep the first title", async () => {
      await loaded();
      expect(document.title).toBe(PAGE_TITLE);
      window.dispatchEvent(new Event("beforeprint"));
      expect(document.title).toBe(FILE);
      window.dispatchEvent(new Event("afterprint"));
      expect(document.title).toBe(PAGE_TITLE);
      fireEvent.click(printButton());
      window.dispatchEvent(new Event("beforeprint"));
      window.dispatchEvent(new Event("afterprint"));
      expect(document.title).toBe(PAGE_TITLE);
    });

    it("leaving the page during a print gives the title back, and the listeners go", async () => {
      const { unmount } = render(<BillingNotePage />);
      await screen.findByTestId("billing-paper");
      window.dispatchEvent(new Event("beforeprint"));
      expect(document.title).toBe(FILE);
      unmount();
      expect(document.title).toBe(PAGE_TITLE);
      window.dispatchEvent(new Event("beforeprint"));
      expect(document.title).toBe(PAGE_TITLE);
    });

    it("a name with characters a file may not hold (/ : ? …) comes out clean", async () => {
      override = (path) =>
        path === "/api/accounting/billing-notes/bn1" ? json({ ...NOTE, seller: { ...SELLER, name: "A/B: Lab?" }, note: { ...NOTE.note, buyerName: 'ร้าน "ใหม่"' } }) : undefined;
      await loaded();
      window.dispatchEvent(new Event("beforeprint"));
      expect(document.title).toBe("A B Lab_BN2026110001_ร้าน ใหม่");
    });
  });

  // ── v67, step 2 (the owner, 2026-12-15): a note made before the rule has neither the customer's tax id nor the tick ──
  describe("the customer's tax id — a warning near the print button when there is none", () => {
    const WARNING = "เอกสารนี้ไม่มีเลขประจำตัวผู้เสียภาษีของลูกค้า — ยังพิมพ์ได้ แต่ควรตรวจก่อนส่งให้ลูกค้า";
    const NOTE_OF_TAX_ID = "ลูกค้าไม่มีเลขผู้เสียภาษี (ติ๊กไว้ตอนออกเอกสาร)";
    let printSpy: ReturnType<typeof vi.spyOn>;
    beforeEach(() => {
      printSpy = vi.spyOn(window, "print").mockImplementation(() => {});
    });
    afterEach(() => {
      printSpy.mockRestore();
    });
    const serve = (note: Record<string, unknown>) => {
      override = (path) => (path === "/api/accounting/billing-notes/bn1" ? json({ ...NOTE, note: { ...NOTE.note, ...note } }) : undefined);
    };
    const printButton = () => screen.getByRole("button", { name: "พิมพ์ / บันทึก PDF" });

    it("neither: an amber box right above the print button, in the panel — and printing still works", async () => {
      serve({ buyerTaxId: "" });
      await loaded();
      const warning = screen.getByTestId("no-buyer-tax-id-warning");
      expect(warning).toHaveTextContent(WARNING);
      expect(warning.className).toContain("border-amber-200");
      expect(warning.className).toContain("bg-amber-50");
      // The signature picker (2026-12-16) sits between the notice and the button: notice → picker → print button.
      expect(warning.nextElementSibling).toBe(screen.getByTestId("paper-signature-picker"));
      expect(screen.getByTestId("paper-signature-picker").nextElementSibling).toBe(printButton());
      expect(screen.getByRole("complementary", { name: "การทำรายการกับใบวางบิล" }).contains(warning)).toBe(true);
      expect(screen.queryByTestId("buyer-no-tax-id-note")).toBeNull();
      fireEvent.click(printButton());
      expect(printSpy).toHaveBeenCalledTimes(1);
    });

    it("a tax id: none of it", async () => {
      await loaded();
      expect(screen.queryByTestId("no-buyer-tax-id-warning")).toBeNull();
      expect(screen.queryByTestId("buyer-no-tax-id-note")).toBeNull();
    });

    it("the tick: no warning — a small grey line says it was ticked; printing works", async () => {
      serve({ buyerTaxId: "", buyerNoTaxId: true });
      await loaded();
      expect(screen.queryByTestId("no-buyer-tax-id-warning")).toBeNull();
      const note = screen.getByTestId("buyer-no-tax-id-note");
      expect(note).toHaveTextContent(NOTE_OF_TAX_ID);
      expect(note.className).toContain("text-gray-500");
      expect(screen.getByRole("complementary", { name: "การทำรายการกับใบวางบิล" }).contains(note)).toBe(true);
      fireEvent.click(printButton());
      expect(printSpy).toHaveBeenCalledTimes(1);
    });

    it("an older answer without buyerNoTaxId counts as false; a cancelled note can be printed too — so it has the warning", async () => {
      serve({ buyerTaxId: "  ", status: "void", voidReason: "ผิด" });
      await loaded();
      expect(screen.getByTestId("no-buyer-tax-id-warning")).toBeInTheDocument();
      expect(printButton()).toBeInTheDocument();
    });
  });

  // ── The whole note can be edited until money is received (owner, 2026-12-08) ──
  describe("แก้ไขใบวางบิล", () => {
    it("a link to the edit page — beside แก้หมายเหตุ, which stays", async () => {
      await loaded();
      const link = screen.getByRole("link", { name: "แก้ไขใบวางบิล" });
      expect(link).toHaveAttribute("href", "/accounting/billing-notes/bn1/edit");
      expect(screen.getByRole("button", { name: "แก้หมายเหตุ" })).toBeInTheDocument();
      // The same look as แก้หมายเหตุ (a link needs `block` and a centred label to fill the width as a button does).
      expect(link.className).toContain("w-full px-3 py-2.5 rounded-xl border border-sky-200 text-sky-700 font-semibold hover:bg-sky-50");
      expect(screen.getByRole("button", { name: "แก้หมายเหตุ" }).className).toContain("w-full px-3 py-2.5 rounded-xl border border-sky-200 text-sky-700 font-semibold hover:bg-sky-50");
    });

    it("none on a cancelled note", async () => {
      override = (path) => (path === "/api/accounting/billing-notes/bn1" ? json({ ...NOTE, billingStatus: "cancelled", note: { ...NOTE.note, status: "void", voidReason: "ผิด" } }) : undefined);
      await loaded();
      expect(screen.queryByRole("link", { name: "แก้ไขใบวางบิล" })).not.toBeInTheDocument();
    });
  });

  // ── The note's text: typed when making it, edited here ──────────────────────
  describe("แก้หมายเหตุ", () => {
    const editor = () => screen.getByLabelText("หมายเหตุ (พิมพ์ในใบวางบิล)") as HTMLTextAreaElement;

    it("opens the note in a textarea (not above 1,000 characters), saves it with PATCH { note }, and the paper shows the new one", async () => {
      let note = "นัดรับเช็ควันศุกร์";
      override = (path, init) => {
        if (path === "/api/accounting/billing-notes/bn1" && init?.method === "PATCH") {
          note = JSON.parse(String(init.body)).note;
          return json({ id: "bn1", note });
        }
        if (path === "/api/accounting/billing-notes/bn1" && (init?.method ?? "GET") === "GET") return json({ ...NOTE, note: { ...NOTE.note, note } });
        return undefined;
      };
      await loaded();
      expect(screen.queryByLabelText("หมายเหตุ (พิมพ์ในใบวางบิล)")).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "แก้หมายเหตุ" }));
      expect(editor()).toHaveValue("นัดรับเช็ควันศุกร์");
      expect(editor()).toHaveAttribute("maxlength", "1000");
      fireEvent.change(editor(), { target: { value: "เดี๋ยวค่อยเก็บเงิน" } });
      fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
      await waitFor(() => expect(within(screen.getByTestId("billing-copy-original")).getByText("เดี๋ยวค่อยเก็บเงิน")).toBeInTheDocument());
      expect(bodyOf("/api/accounting/billing-notes/bn1", "PATCH")).toEqual({ note: "เดี๋ยวค่อยเก็บเงิน" });
      // Closed again, the copy has it too.
      expect(screen.queryByLabelText("หมายเหตุ (พิมพ์ในใบวางบิล)")).not.toBeInTheDocument();
      expect(within(screen.getByTestId("billing-copy-duplicate")).getByText("เดี๋ยวค่อยเก็บเงิน")).toBeInTheDocument();
    });

    it("a note emptied takes the หมายเหตุ off the paper", async () => {
      let note = "นัดรับเช็ควันศุกร์";
      override = (path, init) => {
        if (path === "/api/accounting/billing-notes/bn1" && init?.method === "PATCH") {
          note = JSON.parse(String(init.body)).note;
          return json({ id: "bn1", note });
        }
        if (path === "/api/accounting/billing-notes/bn1" && (init?.method ?? "GET") === "GET") return json({ ...NOTE, note: { ...NOTE.note, note } });
        return undefined;
      };
      await loaded();
      fireEvent.click(screen.getByRole("button", { name: "แก้หมายเหตุ" }));
      fireEvent.change(editor(), { target: { value: "" } });
      fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
      await waitFor(() => expect(within(screen.getByTestId("billing-copy-original")).queryByText("หมายเหตุ")).not.toBeInTheDocument());
      expect(bodyOf("/api/accounting/billing-notes/bn1", "PATCH")).toEqual({ note: "" });
    });

    it("says why when the server refuses, and keeps what was typed", async () => {
      override = (path, init) => (path === "/api/accounting/billing-notes/bn1" && init?.method === "PATCH" ? json({ error: "ใบวางบิลนี้ถูกยกเลิกแล้ว — แก้หมายเหตุไม่ได้" }, 409) : undefined);
      await loaded();
      fireEvent.click(screen.getByRole("button", { name: "แก้หมายเหตุ" }));
      fireEvent.change(editor(), { target: { value: "ใหม่" } });
      fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
      expect(await screen.findByRole("alert")).toHaveTextContent("แก้หมายเหตุไม่ได้");
      expect(editor()).toHaveValue("ใหม่");
    });

    it("ยกเลิก closes it with nothing sent", async () => {
      await loaded();
      fireEvent.click(screen.getByRole("button", { name: "แก้หมายเหตุ" }));
      fireEvent.change(editor(), { target: { value: "ไม่เอา" } });
      fireEvent.click(screen.getByRole("button", { name: "ยกเลิก" }));
      expect(screen.queryByLabelText("หมายเหตุ (พิมพ์ในใบวางบิล)")).not.toBeInTheDocument();
      expect(calls("/api/accounting/billing-notes/bn1", "PATCH")).toHaveLength(0);
      // Opened again, it starts from what is saved — not from what was typed and dropped.
      fireEvent.click(screen.getByRole("button", { name: "แก้หมายเหตุ" }));
      expect(editor()).toHaveValue("นัดรับเช็ควันศุกร์");
    });

    it("a cancelled note's text cannot be edited — no button", async () => {
      override = (path) => (path === "/api/accounting/billing-notes/bn1" ? json({ ...NOTE, billingStatus: "cancelled", note: { ...NOTE.note, status: "void", voidReason: "ผิด" } }) : undefined);
      await loaded();
      expect(screen.queryByRole("button", { name: "แก้หมายเหตุ" })).not.toBeInTheDocument();
    });
  });
});

describe("the billing-note list", () => {
  it("shows each note with where it stands and what is still owed", async () => {
    override = (path) =>
      path === "/api/accounting/billing-notes"
        ? json([{ id: "bn1", docNo: "BN2026110001", billingStatus: "partial", issueDate: "2026-11-19", dueDate: "2026-11-30", buyerName: "บริษัท เอ จำกัด", totalSatang: 160500, outstandingSatang: 53500, invoiceCount: 2 }])
        : undefined;
    render(<BillingNoteListPage />);
    const table = within(await screen.findByTestId("billing-table"));
    expect(table.getByRole("link", { name: "BN2026110001" })).toHaveAttribute("href", "/accounting/billing-notes/bn1");
    expect(table.getByText("ชำระบางส่วน")).toBeInTheDocument();
    expect(table.getByText("535.00")).toBeInTheDocument();
  });
});

describe("a billing note's receipt", () => {
  it("prints every invoice it pays, and leads back to the note", async () => {
    params = { id: "re7" };
    override = (path) =>
      path === "/api/accounting/documents/re7"
        ? json({
            document: {
              id: "re7", docType: "RE", docNo: "RE2026110007", status: "issued", isTaxInvoice: false, issueDate: "2026-11-19", relatedDocId: "bn1", voidReason: null,
              buyerName: "บริษัท เอ จำกัด", buyerAddress: "", buyerTaxId: "", buyerBranch: "", customerPoNo: "", projectName: "", vatRate: 7, vatBaseSatang: 100000, vatSatang: 7000, totalSatang: 107000,
            },
            seller: SELLER,
            impact: { status: "issued", docNo: "RE2026110007", isLatestNumber: true, livePayments: 0, dependentDocs: 0, sale: null, machines: { total: 0, withHistory: 0 } },
            receipt: {
              payment: { id: "p1", paidDate: "2026-11-19", method: "cheque", bankLabel: "", amountSatang: 107000, whtPercent: 0, whtSatang: 0, feeSatang: 0, netSatang: 107000, note: "" },
              invoice: null,
              billing: { id: "bn1", docNo: "BN2026110001", issueDate: "2026-11-19", invoices: [{ id: "A", docNo: "INV2026110001", issueDate: "2026-11-01", amountSatang: 107000 }] },
              // The receipt's paper (the owner's FlowAccount receipt sample, 2026-12-10) lists the documents it pays in a table.
              pays: [{ id: "A", docType: "INV", docNo: "INV2026110001", customerPoNo: "", issueDate: "2026-11-01", dueDate: "2026-12-01", vatRate: 7, totalSatang: 107000, amountSatang: 107000, whtSatang: 0, lines: [] }],
            },
          })
        : undefined;
    render(<ReceiptDocumentPage />);
    const original = within(await screen.findByTestId("receipt-copy-original"));
    const rows = [...original.getByTestId("receipt-paper-docs").querySelectorAll("tbody tr")];
    expect([...rows[0].querySelectorAll("td")].map((td) => td.textContent)).toEqual(["1", "INV2026110001", "01/11/2026", "01/12/2026", "1,070.00", "0.00", "1,070.00"]);
    expect(original.getByText("ตามใบวางบิล เลขที่ BN2026110001 ลงวันที่ 19/11/2026")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /ใบวางบิล BN2026110001/ })).toHaveAttribute("href", "/accounting/billing-notes/bn1");
  });
});

describe("a billing note's payment, on one of its invoices", () => {
  it("says it came through the note — and that voiding it voids the whole of it", async () => {
    const { default: PaymentsPanel } = await import("@/app/accounting/payments/PaymentsPanel");
    const row = {
      id: "p1", receiptId: "re7", receiptNo: "RE2026110007", receiptStatus: "issued", paidDate: "2026-11-19", method: "cheque", bankLabel: "",
      amountSatang: 107000, whtPercent: 0, whtSatang: 0, feeSatang: 0, netSatang: 107000, cert50Received: false, cert50Note: "", externalReceiptNo: "", note: "",
      voidedAt: null, voidReason: null, billingNoteId: "bn1", groupId: "g1",
    };
    render(<PaymentsPanel state={{ status: "ok", payments: [row], context: { outstandingSatang: 0, serviceBaseSatang: 0, defaultWhtPercent: 0, receiptIsTaxInvoice: false } }} onChanged={() => {}} onRetry={() => {}} />);
    expect(screen.getByRole("link", { name: "ดูใบวางบิล" })).toHaveAttribute("href", "/accounting/billing-notes/bn1");
    expect(screen.getByText(/ยกเลิกการรับชำระทั้งใบวางบิล/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "ยกเลิกรายการ" }));
    expect(await screen.findByText(/ทุกใบแจ้งหนี้ที่รับชำระครั้งนี้ และใบเสร็จรวม จะถูกยกเลิกด้วยกัน/)).toBeInTheDocument();
  });
});

// ── Our side's signature picture and date (the owner, 2026-12-16) ──
describeSignatureOnPage({
  name: "one billing note",
  prefix: "billing",
  role: "ผู้วางบิล",
  issueDate: "2026-11-19",
  issueDateText: "19/11/2026",
  docPath: "/api/accounting/billing-notes/bn1",
  patchPath: "/api/accounting/documents/bn1/signature",
  answer: (change) => ({ ...NOTE, note: { ...NOTE.note, ...change } }),
  voided: { status: "void", voidReason: "ผิด" },
  use: (fn) => {
    override = fn;
  },
  calls: (path, method) => calls(path, method),
  open: async () => {
    params = { id: "bn1" };
    render(<BillingNotePage />);
    await screen.findByRole("button", { name: "พิมพ์ / บันทึก PDF" });
  },
});
