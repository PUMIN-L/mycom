/**
 * Debit notes (ใบเพิ่มหนี้, step 3.3), through the real pages — the mirror of accountingCreditNotes.test.tsx:
 *  • writing one: the invoice's own lines picked (quantity 1) or a line typed, each with a type (สินค้า / บริการ),
 *    why (a case §86/9 allows), the values the paper will print, and the number it will get — nothing sent while
 *    something is wrong, and NO upper limit on what it adds;
 *  • one debit note: its paper (§86/9) with the one print button (step 3.4), voided with a reason and the password, deleted with the code emailed to the owner;
 *  • the list; the tab beside ใบลดหนี้;
 *  • the invoice a debit note was added to: เพิ่มหนี้แล้ว, its debit notes, the button, voiding held back.
 */
import { render, screen, fireEvent, waitFor, within, act } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const router = { push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() };
let params: Record<string, string> = {};
let search = new URLSearchParams();
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => "/accounting/debit-notes",
  useSearchParams: () => search,
  useParams: () => params,
}));

import NewDebitNotePage from "@/app/accounting/debit-notes/new/page";
import DebitNotePage from "@/app/accounting/debit-notes/[id]/page";
import DebitNoteListPage from "@/app/accounting/debit-notes/page";
import InvoiceDocumentPage from "@/app/accounting/invoices/[id]/page";
import { ACCOUNTING_TABS } from "@/app/accounting/AccountingFrame";
import { DEBIT_REASONS } from "@/app/lib/accounting/debitRules";
import { describeSignatureOnPage } from "../helpers/signatureOnPage";

const SELLER = { name: "บริษัท โปรฟิน แล็บ จำกัด", address: "93 นนทบุรี", taxId: "0107537000114", branchCode: "00000", phone: "", email: "" };
const BANK = { id: "b1", bankName: "กสิกรไทย", accountNo: "123-4-56789-0", accountName: "บจก. โปรฟิน แล็บ", isActive: true, sortOrder: 0 };
const SETTINGS = { seller: SELLER, sellerVersionId: "v1", vatRate: 7, creditDays: 30, bankAccounts: [BANK] };
const LINE = { lineType: "goods", productId: "p1", name: "เครื่องวัดความดัน", description: "", qty: 2, unit: "เครื่อง", unitPriceSatang: 100000, discountSatang: 0, amountSatang: 200000, isMachine: false, serials: "", warrantyMonths: null };
/** 2 machines at 1,000.00 + VAT 7% = 2,140.00 — the tax invoice, paid in full. */
const INVOICE = {
  id: "inv1", docType: "INV", docNo: "INV2026110001", status: "issued", source: "internal", externalNote: "", isTaxInvoice: true,
  issueDate: "2026-11-01", dueDate: "2026-12-01", creditDays: 30, companyId: "co1", customerId: "c1", salespersonId: "",
  buyerName: "บริษัท เอ จำกัด", buyerAddress: "1 ถนนงามวงศ์วาน", buyerTaxId: "0105555000001", buyerBranch: "00000",
  priceMode: "exclusive", vatRate: 7, subtotalSatang: 200000, discountSatang: 0, depositSatang: 0, vatBaseSatang: 200000,
  vatSatang: 14000, totalSatang: 214000, paidSatang: 214000, creditedSatang: 0, debitedSatang: 0, customerPoNo: "", projectName: "", note: "", salesRecordId: "sale-1",
  relatedDocId: null, issuedAt: "2026-11-01T03:00:00.000Z", issuedBy: "admin", createdBy: "admin", updatedAt: "t1", voidReason: null,
  lines: [LINE],
};
const DEBIT = { issueDate: "2026-11-01", isTaxInvoice: true, priceMode: "exclusive", vatRate: 7, totalSatang: 214000, vatSatang: 14000, vatBaseSatang: 200000, creditedSatang: 0, creditedBaseSatang: 0, debitedSatang: 0, debitedBaseSatang: 0, paidSatang: 214000 };
const IMPACT = { status: "issued", docNo: "INV2026110001", isLatestNumber: true, livePayments: 0, dependentDocs: 0, sale: null, machines: { total: 0, withHistory: 0 }, blockedReason: null };
const DESCRIBED = "เครื่อง Thickness\n0.001 ความละเอียด";
/** A debit note of two lines: 1,000.00 of goods and 500.00 − 100.00 of service — 1,400.00 + VAT 98.00 = 1,498.00, on an invoice of 2,000.00. */
const DN = {
  id: "dn1", docType: "DN", docNo: "DN2026110001", status: "issued", isTaxInvoice: true, issueDate: "2026-11-19", buyerName: "บริษัท เอ จำกัด",
  buyerAddress: "1 ถนนงามวงศ์วาน", buyerTaxId: "0105555000001", buyerBranch: "00000", priceMode: "exclusive", vatRate: 7, refValueSatang: 200000,
  discountSatang: 0, vatBaseSatang: 140000, vatSatang: 9800, totalSatang: 149800, projectName: "เทสโปรเจค", remark: "",
  note: `${DEBIT_REASONS[0]} — เครื่อง 1 เครื่อง`,
  relatedDocId: "inv1", voidReason: null, voidedAt: null,
  lines: [
    { ...LINE, qty: 1, amountSatang: 100000, description: DESCRIBED },
    { ...LINE, lineType: "service", name: "ค่าบริการติดตั้ง", description: "", qty: 1, unit: "งาน", unitPriceSatang: 50000, discountSatang: 10000, amountSatang: 40000 },
  ],
};
const DN_IMPACT = { ...IMPACT, docNo: "DN2026110001", sale: { id: "debit-sale-1", costSatang: 0, sharedWithOtherDocs: false } };
/** The invoice it adds to — what the page answers as `debitOf`. */
const DEBIT_OF = { id: "inv1", docNo: "INV2026110001", issueDate: "2026-11-01", isTaxInvoice: true, creditDays: 30 };
/** What its paper needs of the document: ผู้ขาย and the customer's usual withholding rate. */
const PAPER = { salespersonName: "Pumin Lomwong", whtPercent: 0 };
/** What the page answers for the debit note, with its paper's extras. */
const DN_ANSWER = { document: DN, seller: SELLER, impact: DN_IMPACT, paper: PAPER, debitOf: DEBIT_OF };
const CONTEXT = { outstandingSatang: 0, serviceBaseSatang: 0, defaultWhtPercent: 0, receiptIsTaxInvoice: false };
const NOTE_ROW = { id: "dn1", docNo: "DN2026110001", status: "issued", issueDate: "2026-11-19", totalSatang: 107000 };

const json = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body });
let override: ((path: string, init?: RequestInit) => unknown) | null;
let fetchMock: ReturnType<typeof vi.fn>;
const calls = (path: string, method = "GET") =>
  fetchMock.mock.calls.filter(([u, i]) => new URL(String(u), "http://localhost").pathname === path && ((i as RequestInit | undefined)?.method ?? "GET") === method);
const bodyOf = (path: string, method: string) => JSON.parse(String((calls(path, method)[0][1] as RequestInit).body));
const choose = (id: string, label: string) => {
  fireEvent.click(document.getElementById(id)!);
  fireEvent.click(within(document.querySelector("[data-dropdown-panel]") as HTMLElement).getByText(label));
};
/** A dropdown found by its (screen-reader) label — the line's type picker. */
const chooseByLabel = (label: string, option: string) => {
  fireEvent.click(screen.getByLabelText(label));
  fireEvent.click(within(document.querySelector("[data-dropdown-panel]") as HTMLElement).getByText(option));
};
/** The context the editor loads, with the invoice and its figures replaced. */
const withContext = (invoice: Record<string, unknown>, debit: Record<string, unknown> = {}, debitNotes: unknown[] = []) => {
  override = (path) => (path === "/api/accounting/debit-notes/context" ? json({ invoice, debit: { ...DEBIT, ...debit }, debitNotes }) : undefined);
};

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
      case "/api/accounting/debit-notes/context": return json({ invoice: INVOICE, debit: DEBIT, debitNotes: [] });
      case "/api/accounting/documents/next-number": return json({ docNo: "DN2026110001" });
      case "/api/accounting/debit-notes": return init?.method === "POST" ? json({ id: "dn1" }, 201) : json([]);
      case "/api/accounting/documents/dn1": return json(DN_ANSWER);
      case "/api/accounting/documents/inv1": return json({ document: INVOICE, seller: SELLER, impact: IMPACT });
      case "/api/accounting/documents/inv1/payments": return json({ payments: [], ...CONTEXT });
      default: return json([]);
    }
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the ใบเพิ่มหนี้ tab", () => {
  it("sits right after ใบลดหนี้ in the module's tabs, and leads to the list", () => {
    const keys = ACCOUNTING_TABS.map((t) => t.key);
    expect(keys[keys.indexOf("credits") + 1]).toBe("debits");
    expect(ACCOUNTING_TABS.find((t) => t.key === "debits")).toEqual({ key: "debits", href: "/accounting/debit-notes", label: "ใบเพิ่มหนี้" });
  });

  it("is in the menu the pages show, after ใบลดหนี้, and is the current one on the debit-note pages", async () => {
    render(<DebitNoteListPage />);
    const nav = await screen.findByRole("navigation", { name: "เมนูระบบบัญชี" });
    const links = within(nav).getAllByRole("link");
    const credits = links.findIndex((l) => l.textContent === "ใบลดหนี้");
    expect(credits).toBeGreaterThan(-1);
    expect(links[credits + 1]).toHaveTextContent("ใบเพิ่มหนี้");
    expect(links[credits + 1]).toHaveAttribute("href", "/accounting/debit-notes");
    expect(links[credits + 1]).toHaveAttribute("aria-current", "page");
    expect(links[credits]).not.toHaveAttribute("aria-current");
  });

  it("the editor and one debit note keep it current too", async () => {
    search = new URLSearchParams("invoice=inv1");
    const { unmount } = render(<NewDebitNotePage />);
    await screen.findByRole("button", { name: "+ เครื่องวัดความดัน" });
    expect(screen.getByRole("link", { name: "ใบเพิ่มหนี้" })).toHaveAttribute("aria-current", "page");
    unmount();
    params = { id: "dn1" };
    render(<DebitNotePage />);
    await screen.findByTestId("debit-copy-original");
    expect(screen.getByRole("link", { name: "ใบเพิ่มหนี้" })).toHaveAttribute("aria-current", "page");
  });
});

describe("writing a debit note", () => {
  beforeEach(() => {
    search = new URLSearchParams("invoice=inv1");
  });
  async function loaded() {
    render(<NewDebitNotePage />);
    return screen.findByRole("button", { name: "+ เครื่องวัดความดัน" });
  }
  const issueButton = () => screen.getByRole("button", { name: "ออกใบเพิ่มหนี้" });
  const dialog = () => screen.getByRole("dialog", { name: "ออกใบเพิ่มหนี้?" });

  it("loads the invoice named, under the title ออกใบเพิ่มหนี้, with one '+ name' button for each of its lines", async () => {
    await loaded();
    expect(calls("/api/accounting/debit-notes/context")[0][0]).toContain("invoice=inv1");
    expect(screen.getByRole("heading", { level: 1, name: "ออกใบเพิ่มหนี้" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "INV2026110001" })).toHaveAttribute("href", "/accounting/invoices/inv1");
    expect(screen.getByRole("heading", { name: "รายการที่เพิ่มหนี้" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "+ พิมพ์รายการเอง" })).toBeInTheDocument();
    // No native select anywhere — every dropdown is the shared one.
    expect(document.querySelector("select")).toBeNull();
  });

  describe("the invoice's summary", () => {
    const summary = () => screen.getByRole("region", { name: "ใบแจ้งหนี้ที่เพิ่มหนี้" });

    it("names the invoice, its date and customer, and what is owed — and that it is a tax document", async () => {
      await loaded();
      expect(summary()).toHaveTextContent("เพิ่มหนี้ของใบแจ้งหนี้/ใบกำกับภาษี INV2026110001 · 1 พ.ย. 2026 · บริษัท เอ จำกัด");
      expect(summary()).toHaveTextContent("ยอดรวม 2,140.00 บาท · รับชำระแล้ว 2,140.00 · ค้าง 0.00");
      expect(summary()).not.toHaveTextContent("ลดหนี้ไปแล้ว");
      expect(summary()).not.toHaveTextContent("เพิ่มหนี้แล้ว");
      expect(summary()).toHaveTextContent("เอกสารทางภาษี ตามมาตรา 86/9 แห่งประมวลรัษฎากร");
    });

    it("says what its credit notes took off and its debit notes added, and what is owed counts both: 2,140.00 − 535.00 + 1,070.00 − 2,140.00 = 535.00", async () => {
      withContext(INVOICE, { creditedSatang: 53500, creditedBaseSatang: 50000, debitedSatang: 107000, debitedBaseSatang: 100000 });
      await loaded();
      expect(summary()).toHaveTextContent("ยอดรวม 2,140.00 บาท · ลดหนี้ไปแล้ว 535.00 · เพิ่มหนี้แล้ว 1,070.00 · รับชำระแล้ว 2,140.00 · ค้าง 535.00");
    });

    it("an invoice that is not the tax invoice: a plain one, not a tax document", async () => {
      withContext({ ...INVOICE, isTaxInvoice: false }, { isTaxInvoice: false });
      await loaded();
      expect(summary()).toHaveTextContent("เพิ่มหนี้ของใบแจ้งหนี้ INV2026110001");
      expect(summary()).not.toHaveTextContent("ใบแจ้งหนี้/ใบกำกับภาษี");
      expect(summary()).toHaveTextContent("ไม่ใช่เอกสารทางภาษี — เพิ่มยอดที่ต้องชำระ");
    });

    it("says nothing of a bill discount or a deposit when the invoice has none", async () => {
      await loaded();
      expect(screen.queryByText(/ส่วนลดท้ายบิลหรือหักเงินมัดจำ/)).not.toBeInTheDocument();
    });

    it("the warning shows for a bill discount", async () => {
      withContext({ ...INVOICE, discountSatang: 10000 });
      await loaded();
      expect(screen.getByText(/ส่วนลดท้ายบิลหรือหักเงินมัดจำ/)).toBeInTheDocument();
    });

    it("the warning shows for a deposit", async () => {
      withContext({ ...INVOICE, depositSatang: 50000 });
      await loaded();
      expect(screen.getByText(/ส่วนลดท้ายบิลหรือหักเงินมัดจำ/)).toBeInTheDocument();
    });
  });

  describe("the lines", () => {
    it("'+ name' adds that line with quantity 1 and the invoice's price, unit, type and product", async () => {
      fireEvent.click(await loaded());
      expect(screen.getByLabelText("ชื่อรายการที่ 1")).toHaveValue("เครื่องวัดความดัน");
      expect(screen.getByLabelText("จำนวนรายการที่ 1")).toHaveValue("1");
      expect(screen.getByLabelText("หน่วยรายการที่ 1")).toHaveValue("เครื่อง");
      expect(screen.getByLabelText("ราคาต่อหน่วยรายการที่ 1")).toHaveValue("1,000.00");
      expect(screen.getByLabelText("ประเภทรายการที่ 1")).toHaveTextContent("สินค้า");
      const row = screen.getByTestId("debit-lines-table").querySelectorAll("tbody tr")[0];
      expect(row).toHaveTextContent("1,000.00");
    });

    it("the same invoice line can be added again — another line, each its own", async () => {
      fireEvent.click(await loaded());
      fireEvent.click(screen.getByRole("button", { name: "+ เครื่องวัดความดัน" }));
      expect(screen.getByLabelText("ชื่อรายการที่ 2")).toHaveValue("เครื่องวัดความดัน");
      fireEvent.click(screen.getByRole("button", { name: "ลบรายการที่ 1" }));
      expect(screen.queryByLabelText("ชื่อรายการที่ 2")).not.toBeInTheDocument();
      expect(screen.getByLabelText("ชื่อรายการที่ 1")).toBeInTheDocument();
    });

    it("the table has a ประเภท column, right after the item", async () => {
      fireEvent.click(await loaded());
      const heads = within(screen.getByTestId("debit-lines-table")).getAllByRole("columnheader").map((h) => h.textContent);
      expect(heads).toEqual(["รายการ", "ประเภท", "จำนวน", "หน่วย", "ราคา/หน่วย", "จำนวนเงิน", "ลบ"]);
    });

    it("every line has a type picker offering สินค้า and บริการ — the shared dropdown, with no search box", async () => {
      fireEvent.click(await loaded());
      fireEvent.click(screen.getByLabelText("ประเภทรายการที่ 1"));
      const panel = within(document.querySelector("[data-dropdown-panel]") as HTMLElement);
      expect(panel.getAllByRole("button").map((b) => b.textContent)).toEqual(["สินค้า", "บริการ"]);
      expect(document.querySelector("[data-dropdown-panel] input")).toBeNull();
    });

    it("the type picker changes the line's type — and it is what is sent", async () => {
      fireEvent.click(await loaded());
      chooseByLabel("ประเภทรายการที่ 1", "บริการ");
      expect(screen.getByLabelText("ประเภทรายการที่ 1")).toHaveTextContent("บริการ");
      fireEvent.click(issueButton());
      fireEvent.click(within(dialog()).getByRole("button", { name: "ยืนยันออกใบเพิ่มหนี้" }));
      await waitFor(() => expect(router.replace).toHaveBeenCalled());
      expect(bodyOf("/api/accounting/debit-notes", "POST").lines[0].lineType).toBe("service");
    });

    it("each line's picker is its own: changing the second leaves the first", async () => {
      fireEvent.click(await loaded());
      fireEvent.click(screen.getByRole("button", { name: "+ เครื่องวัดความดัน" }));
      chooseByLabel("ประเภทรายการที่ 2", "บริการ");
      expect(screen.getByLabelText("ประเภทรายการที่ 1")).toHaveTextContent("สินค้า");
      expect(screen.getByLabelText("ประเภทรายการที่ 2")).toHaveTextContent("บริการ");
    });

    describe("a line typed in (+ พิมพ์รายการเอง) starts with quantity 1 and a type that follows the reason", () => {
      const addTyped = async () => {
        await loaded();
        fireEvent.click(screen.getByRole("button", { name: "+ พิมพ์รายการเอง" }));
      };

      it("is empty, with quantity 1", async () => {
        await addTyped();
        expect(screen.getByLabelText("ชื่อรายการที่ 1")).toHaveValue("");
        expect(screen.getByLabelText("จำนวนรายการที่ 1")).toHaveValue("1");
        expect(screen.getByLabelText("ราคาต่อหน่วยรายการที่ 1")).toHaveValue("");
        expect(screen.getByLabelText("คำอธิบายรายการที่ 1")).toHaveValue("");
      });

      it("the first reason (goods beyond the quantity agreed): สินค้า", async () => {
        await addTyped();
        expect(screen.getByLabelText("ประเภทรายการที่ 1")).toHaveTextContent("สินค้า");
      });

      it("the second reason (a service beyond the terms): บริการ — even on an invoice of goods", async () => {
        await loaded();
        choose("debit-reasonCase", DEBIT_REASONS[1]);
        fireEvent.click(screen.getByRole("button", { name: "+ พิมพ์รายการเอง" }));
        expect(screen.getByLabelText("ประเภทรายการที่ 1")).toHaveTextContent("บริการ");
      });

      it("the third reason (a price worked out too low), on an invoice of goods: สินค้า", async () => {
        await loaded();
        choose("debit-reasonCase", DEBIT_REASONS[2]);
        fireEvent.click(screen.getByRole("button", { name: "+ พิมพ์รายการเอง" }));
        expect(screen.getByLabelText("ประเภทรายการที่ 1")).toHaveTextContent("สินค้า");
      });

      it("the third reason on an invoice of services only: บริการ", async () => {
        withContext({ ...INVOICE, lines: [{ ...LINE, lineType: "service", name: "ค่าบริการรายเดือน" }] });
        render(<NewDebitNotePage />);
        await screen.findByRole("button", { name: "+ ค่าบริการรายเดือน" });
        choose("debit-reasonCase", DEBIT_REASONS[2]);
        fireEvent.click(screen.getByRole("button", { name: "+ พิมพ์รายการเอง" }));
        expect(screen.getByLabelText("ประเภทรายการที่ 1")).toHaveTextContent("บริการ");
      });

      it("a reason typed by hand, on an invoice of services only: บริการ; with one goods line among them: สินค้า", async () => {
        withContext({ ...INVOICE, lines: [{ ...LINE, lineType: "service", name: "ค่าบริการรายเดือน" }] });
        const first = render(<NewDebitNotePage />);
        await screen.findByRole("button", { name: "+ ค่าบริการรายเดือน" });
        choose("debit-reasonCase", "อื่น ๆ (ระบุเอง)");
        fireEvent.click(screen.getByRole("button", { name: "+ พิมพ์รายการเอง" }));
        expect(screen.getByLabelText("ประเภทรายการที่ 1")).toHaveTextContent("บริการ");
        first.unmount();
        withContext({ ...INVOICE, lines: [{ ...LINE, lineType: "service", name: "ค่าบริการรายเดือน" }, LINE] });
        render(<NewDebitNotePage />);
        await screen.findByRole("button", { name: "+ ค่าบริการรายเดือน" });
        choose("debit-reasonCase", "อื่น ๆ (ระบุเอง)");
        fireEvent.click(screen.getByRole("button", { name: "+ พิมพ์รายการเอง" }));
        expect(screen.getByLabelText("ประเภทรายการที่ 1")).toHaveTextContent("สินค้า");
      });

      it("the first reason, on an invoice of services only: still สินค้า — the reason it was chosen for wins", async () => {
        withContext({ ...INVOICE, lines: [{ ...LINE, lineType: "service", name: "ค่าบริการรายเดือน" }] });
        render(<NewDebitNotePage />);
        await screen.findByRole("button", { name: "+ ค่าบริการรายเดือน" });
        fireEvent.click(screen.getByRole("button", { name: "+ พิมพ์รายการเอง" }));
        expect(screen.getByLabelText("ประเภทรายการที่ 1")).toHaveTextContent("สินค้า");
      });

      it("a line already added keeps its type when the reason is changed afterwards", async () => {
        await addTyped();
        choose("debit-reasonCase", DEBIT_REASONS[1]);
        expect(screen.getByLabelText("ประเภทรายการที่ 1")).toHaveTextContent("สินค้า");
      });

      it("is sent with the type it has, the price typed, and quantity 1", async () => {
        await loaded();
        choose("debit-reasonCase", DEBIT_REASONS[1]);
        fireEvent.click(screen.getByRole("button", { name: "+ พิมพ์รายการเอง" }));
        fireEvent.change(screen.getByLabelText("ชื่อรายการที่ 1"), { target: { value: "  ค่าติดตั้งเพิ่ม  " } });
        fireEvent.change(screen.getByLabelText("ราคาต่อหน่วยรายการที่ 1"), { target: { value: "500" } });
        fireEvent.click(issueButton());
        fireEvent.click(within(dialog()).getByRole("button", { name: "ยืนยันออกใบเพิ่มหนี้" }));
        await waitFor(() => expect(router.replace).toHaveBeenCalled());
        expect(bodyOf("/api/accounting/debit-notes", "POST")).toEqual({
          invoiceId: "inv1",
          issueDate: "2026-11-19",
          reason: DEBIT_REASONS[1],
          remark: "",
          lines: [{ lineType: "service", productId: "", name: "ค่าติดตั้งเพิ่ม", description: "", qty: 1, unit: "", unitPriceSatang: 50000, discountSatang: 0, isMachine: false, serials: "", warrantyMonths: null }],
        });
      });
    });

    describe("the description under each item", () => {
      const withDescribedInvoice = () => withContext({ ...INVOICE, lines: [{ ...LINE, description: DESCRIBED }] });

      it("a line taken from the invoice starts with that line's description, line break and all, and it is a box that holds up to 1,000", async () => {
        withDescribedInvoice();
        fireEvent.click(await loaded());
        const box = screen.getByLabelText("คำอธิบายรายการที่ 1");
        expect(box.tagName).toBe("TEXTAREA");
        expect(box).toHaveValue(DESCRIBED);
        expect(box).toHaveAttribute("maxlength", "1000");
        expect(box).toHaveAttribute("placeholder", "คำอธิบาย (บรรทัดใต้ชื่อ — ไม่บังคับ)");
      });

      it("an invoice line with none starts with an empty one", async () => {
        fireEvent.click(await loaded());
        expect(screen.getByLabelText("คำอธิบายรายการที่ 1")).toHaveValue("");
      });

      it("is sent as edited (trimmed), or as it came when left alone", async () => {
        withDescribedInvoice();
        fireEvent.click(await loaded());
        fireEvent.click(screen.getByRole("button", { name: "+ เครื่องวัดความดัน" }));
        fireEvent.change(screen.getByLabelText("คำอธิบายรายการที่ 2"), { target: { value: "  เครื่อง Thickness รุ่นใหม่  " } });
        fireEvent.click(issueButton());
        fireEvent.click(within(dialog()).getByRole("button", { name: "ยืนยันออกใบเพิ่มหนี้" }));
        await waitFor(() => expect(router.replace).toHaveBeenCalled());
        const lines = bodyOf("/api/accounting/debit-notes", "POST").lines;
        expect(lines[0].description).toBe(DESCRIBED);
        expect(lines[1].description).toBe("เครื่อง Thickness รุ่นใหม่");
      });
    });

    describe("the invoice line's own discount follows the quantity added", () => {
      const withDiscountedInvoice = () => withContext({ ...INVOICE, lines: [{ ...LINE, discountSatang: 20000, amountSatang: 180000 }] });

      it("quantity 1 of a line that took 200.00 off for 2 carries 100.00 off; quantity 2 carries all 200.00", async () => {
        withDiscountedInvoice();
        fireEvent.click(await loaded());
        expect(screen.getByText("หักส่วนลดของรายการตามสัดส่วนจำนวน")).toBeInTheDocument();
        // 1,000.00 − 100.00 on the line, VAT 63.00 → 963.00 on the paper.
        expect(screen.getByTestId("debit-values")).toHaveTextContent("ผลต่าง900.00");
        fireEvent.click(issueButton());
        fireEvent.click(within(dialog()).getByRole("button", { name: "ยืนยันออกใบเพิ่มหนี้" }));
        await waitFor(() => expect(router.replace).toHaveBeenCalled());
        expect(bodyOf("/api/accounting/debit-notes", "POST").lines[0].discountSatang).toBe(10000);
      });

      it("changing the quantity changes the discount with it", async () => {
        withDiscountedInvoice();
        fireEvent.click(await loaded());
        fireEvent.change(screen.getByLabelText("จำนวนรายการที่ 1"), { target: { value: "2" } });
        expect(screen.getByTestId("debit-values")).toHaveTextContent("ผลต่าง1,800.00");
      });

      it("a typed line has none", async () => {
        withDiscountedInvoice();
        await loaded();
        fireEvent.click(screen.getByRole("button", { name: "+ พิมพ์รายการเอง" }));
        expect(screen.queryByText("หักส่วนลดของรายการตามสัดส่วนจำนวน")).not.toBeInTheDocument();
      });
    });
  });

  describe("the reason, the หมายเหตุ and the date", () => {
    it("the reason is one of the three §86/9 cases or 'อื่น ๆ (ระบุเอง)' — the shared dropdown without a search box, starting on the first", async () => {
      await loaded();
      const trigger = document.getElementById("debit-reasonCase") as HTMLElement;
      expect(screen.getByText("เหตุที่เพิ่มหนี้", { selector: "label" })).toHaveAttribute("for", "debit-reasonCase");
      expect(trigger).toHaveTextContent(DEBIT_REASONS[0]);
      fireEvent.click(trigger);
      const panel = within(document.querySelector("[data-dropdown-panel]") as HTMLElement);
      expect(panel.getAllByRole("button").map((b) => b.textContent)).toEqual([...DEBIT_REASONS, "อื่น ๆ (ระบุเอง)"]);
      expect(document.querySelector("[data-dropdown-panel] input")).toBeNull();
    });

    it("says what will be printed: the case alone, or the case — then what was added", async () => {
      await loaded();
      expect(screen.getByText(`พิมพ์บนใบเพิ่มหนี้ว่า: ${DEBIT_REASONS[0]}`)).toBeInTheDocument();
      const detail = screen.getByLabelText("รายละเอียดเพิ่ม (ไม่บังคับ)");
      expect(detail).toHaveAttribute("placeholder", "เช่น ส่งสินค้าเพิ่ม 2 ชิ้น ตามใบส่งของเลขที่ …");
      fireEvent.change(detail, { target: { value: "  เครื่อง 2 เครื่อง  " } });
      expect(screen.getByText(`พิมพ์บนใบเพิ่มหนี้ว่า: ${DEBIT_REASONS[0]} — เครื่อง 2 เครื่อง`)).toBeInTheDocument();
    });

    it("a reason typed by hand is the whole reason", async () => {
      fireEvent.click(await loaded());
      choose("debit-reasonCase", "อื่น ๆ (ระบุเอง)");
      fireEvent.change(screen.getByLabelText("ระบุเหตุที่เพิ่มหนี้"), { target: { value: "ค่าขนส่งที่ลืมคิด" } });
      expect(screen.getByText("พิมพ์บนใบเพิ่มหนี้ว่า: ค่าขนส่งที่ลืมคิด")).toBeInTheDocument();
      fireEvent.click(issueButton());
      fireEvent.click(within(dialog()).getByRole("button", { name: "ยืนยันออกใบเพิ่มหนี้" }));
      await waitFor(() => expect(router.replace).toHaveBeenCalled());
      expect(bodyOf("/api/accounting/debit-notes", "POST").reason).toBe("ค่าขนส่งที่ลืมคิด");
    });

    it("the หมายเหตุ box sits after the reason's own, says where it prints, holds up to 1,000 — and is sent trimmed, apart from the reason", async () => {
      fireEvent.click(await loaded());
      const box = screen.getByLabelText("หมายเหตุ (ไม่บังคับ)");
      expect(box.id).toBe("debit-remark");
      expect(box.tagName).toBe("TEXTAREA");
      expect(box).toHaveAttribute("maxlength", "1000");
      expect(screen.getByText("พิมพ์ใต้สาเหตุในใบเพิ่มหนี้")).toBeInTheDocument();
      expect(screen.getByLabelText("รายละเอียดเพิ่ม (ไม่บังคับ)").compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      fireEvent.change(box, { target: { value: "  ตามใบส่งของเลขที่ 123  " } });
      fireEvent.click(issueButton());
      fireEvent.click(within(dialog()).getByRole("button", { name: "ยืนยันออกใบเพิ่มหนี้" }));
      await waitFor(() => expect(router.replace).toHaveBeenCalled());
      const body = bodyOf("/api/accounting/debit-notes", "POST");
      expect(body.remark).toBe("ตามใบส่งของเลขที่ 123");
      expect(body.reason).toBe(DEBIT_REASONS[0]);
    });

    it("a หมายเหตุ that is too long stops it, and says so under the box", async () => {
      fireEvent.click(await loaded());
      fireEvent.change(screen.getByLabelText("หมายเหตุ (ไม่บังคับ)"), { target: { value: "ก".repeat(1001) } });
      fireEvent.click(issueButton());
      expect(screen.getByText("หมายเหตุยาวเกิน 1000 ตัวอักษร")).toBeInTheDocument();
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(calls("/api/accounting/debit-notes", "POST")).toHaveLength(0);
    });

    it("the date is called วันที่ใบเพิ่มหนี้ and starts on today", async () => {
      await loaded();
      expect(screen.getByText("วันที่ใบเพิ่มหนี้", { selector: "label" })).toHaveAttribute("for", "debit-issueDate");
      expect(screen.getByLabelText("วันที่ใบเพิ่มหนี้")).toBeInTheDocument();
    });
  });

  describe("the values the paper will print", () => {
    const values = () => screen.getByTestId("debit-values");

    it("before any line, nothing is added: the invoice's own value, 0.00 more", async () => {
      await loaded();
      expect(values()).toHaveTextContent("มูลค่าตามใบกำกับภาษีเดิม2,000.00");
      expect(values()).toHaveTextContent("มูลค่าที่ถูกต้อง2,000.00");
      expect(values()).toHaveTextContent("ผลต่าง0.00");
      expect(values()).toHaveTextContent("รวมเพิ่มหนี้ทั้งสิ้น0.00");
    });

    it("a line of the invoice's own, quantity 1: 2,000.00 → 3,000.00, difference 1,000.00, VAT 70.00, 1,070.00 in all", async () => {
      fireEvent.click(await loaded());
      expect(values()).toHaveTextContent("มูลค่าตามใบกำกับภาษีเดิม2,000.00");
      expect(values()).toHaveTextContent("มูลค่าที่ถูกต้อง3,000.00");
      expect(values()).toHaveTextContent("ผลต่าง1,000.00");
      expect(values()).toHaveTextContent("ภาษีมูลค่าเพิ่ม 7%70.00");
      expect(values()).toHaveTextContent("รวมเพิ่มหนี้ทั้งสิ้น1,070.00");
    });

    it("a worked case: an invoice of 1,000.00, a line of 100.00 → original 1,000.00, correct 1,100.00, difference 100.00, VAT 7.00, total 107.00", async () => {
      withContext({ ...INVOICE, lines: [{ ...LINE, qty: 1, amountSatang: 100000 }], vatBaseSatang: 100000, vatSatang: 7000, totalSatang: 107000 }, { vatBaseSatang: 100000, vatSatang: 7000, totalSatang: 107000, paidSatang: 0 });
      await loaded();
      fireEvent.click(screen.getByRole("button", { name: "+ พิมพ์รายการเอง" }));
      fireEvent.change(screen.getByLabelText("ชื่อรายการที่ 1"), { target: { value: "ค่าขนส่ง" } });
      fireEvent.change(screen.getByLabelText("ราคาต่อหน่วยรายการที่ 1"), { target: { value: "100" } });
      expect(values()).toHaveTextContent("มูลค่าตามใบกำกับภาษีเดิม1,000.00");
      expect(values()).toHaveTextContent("มูลค่าที่ถูกต้อง1,100.00");
      expect(values()).toHaveTextContent("ผลต่าง100.00");
      expect(values()).toHaveTextContent("ภาษีมูลค่าเพิ่ม 7%7.00");
      expect(values()).toHaveTextContent("รวมเพิ่มหนี้ทั้งสิ้น107.00");
    });

    it("an earlier credit note (base 200.00) and debit note (base 50.00): the original is 1,000.00 − 200.00 + 50.00 = 850.00, and the label says it counts them", async () => {
      withContext(
        { ...INVOICE, vatBaseSatang: 100000, vatSatang: 7000, totalSatang: 107000 },
        { vatBaseSatang: 100000, vatSatang: 7000, totalSatang: 107000, creditedSatang: 21400, creditedBaseSatang: 20000, debitedSatang: 5350, debitedBaseSatang: 5000, paidSatang: 0 }
      );
      await loaded();
      fireEvent.click(screen.getByRole("button", { name: "+ พิมพ์รายการเอง" }));
      fireEvent.change(screen.getByLabelText("ชื่อรายการที่ 1"), { target: { value: "ค่าขนส่ง" } });
      fireEvent.change(screen.getByLabelText("ราคาต่อหน่วยรายการที่ 1"), { target: { value: "100" } });
      expect(values()).toHaveTextContent("มูลค่าตามใบกำกับภาษีเดิม (รวมที่ปรับครั้งก่อน)850.00");
      expect(values()).toHaveTextContent("มูลค่าที่ถูกต้อง950.00");
      expect(values()).toHaveTextContent("ผลต่าง100.00");
    });

    it("only a debit note before: the label says so too", async () => {
      withContext(INVOICE, { debitedSatang: 107000, debitedBaseSatang: 100000 });
      await loaded();
      expect(values()).toHaveTextContent("มูลค่าตามใบกำกับภาษีเดิม (รวมที่ปรับครั้งก่อน)3,000.00");
    });

    it("nothing earlier: the label has no such note, and an invoice that is not the tax invoice says ใบแจ้งหนี้", async () => {
      withContext({ ...INVOICE, isTaxInvoice: false }, { isTaxInvoice: false });
      await loaded();
      expect(values()).toHaveTextContent("มูลค่าตามใบแจ้งหนี้เดิม2,000.00");
      expect(values()).not.toHaveTextContent("รวมที่ปรับครั้งก่อน");
    });

    it("has no upper limit: no 'ลดได้ไม่เกิน' line, and a quantity of a hundred thousand is not refused", async () => {
      fireEvent.click(await loaded());
      fireEvent.change(screen.getByLabelText("จำนวนรายการที่ 1"), { target: { value: "100000" } });
      expect(screen.queryByText(/ลดได้ไม่เกิน/)).not.toBeInTheDocument();
      expect(screen.queryByText(/ลดเกิน/)).not.toBeInTheDocument();
      expect(values()).toHaveTextContent("ผลต่าง100,000,000.00");
      fireEvent.click(issueButton());
      expect(dialog()).toBeInTheDocument();
    });

    it("an invoice paid in full is no hindrance: it just comes to be owed again — no warning, the button works", async () => {
      fireEvent.click(await loaded());
      expect(screen.queryByText(/จ่ายเกิน/)).not.toBeInTheDocument();
      expect(screen.queryByText(/ยอดที่ยังค้าง/)).not.toBeInTheDocument();
      fireEvent.click(issueButton());
      expect(dialog()).toBeInTheDocument();
    });
  });

  describe("nothing is sent while something is wrong", () => {
    it("with no line: says so under the lines, opens no dialog, sends nothing", async () => {
      await loaded();
      fireEvent.click(issueButton());
      expect(screen.getByText("กรุณาเพิ่มรายการที่เพิ่มหนี้อย่างน้อย 1 รายการ")).toBeInTheDocument();
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(calls("/api/accounting/debit-notes", "POST")).toHaveLength(0);
    });

    it("nothing is said before the first attempt", async () => {
      await loaded();
      expect(screen.queryByText("กรุณาเพิ่มรายการที่เพิ่มหนี้อย่างน้อย 1 รายการ")).not.toBeInTheDocument();
    });

    it("with a reason typed by hand left empty", async () => {
      fireEvent.click(await loaded());
      choose("debit-reasonCase", "อื่น ๆ (ระบุเอง)");
      fireEvent.click(issueButton());
      expect(screen.getByText("กรุณาระบุเหตุที่เพิ่มหนี้")).toBeInTheDocument();
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(calls("/api/accounting/debit-notes", "POST")).toHaveLength(0);
    });

    it("with a typed line that has no name or price: each says what is missing", async () => {
      await loaded();
      fireEvent.click(screen.getByRole("button", { name: "+ พิมพ์รายการเอง" }));
      fireEvent.click(issueButton());
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(calls("/api/accounting/debit-notes", "POST")).toHaveLength(0);
      expect(screen.getAllByText(/กรุณา/).length).toBeGreaterThan(0);
    });

    it("with a quantity of 0", async () => {
      fireEvent.click(await loaded());
      fireEvent.change(screen.getByLabelText("จำนวนรายการที่ 1"), { target: { value: "0" } });
      fireEvent.click(issueButton());
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(calls("/api/accounting/debit-notes", "POST")).toHaveLength(0);
    });
  });

  describe("issuing", () => {
    const toDialog = async () => {
      fireEvent.click(await loaded());
      fireEvent.click(issueButton());
      return dialog();
    };

    it("says the number it will get (asking for type DN on the date), and the four things that follow", async () => {
      const box = await toDialog();
      expect(await within(box).findByText("DN2026110001")).toBeInTheDocument();
      const asked = calls("/api/accounting/documents/next-number")[0][0] as string;
      expect(asked).toContain("type=DN");
      expect(asked).toContain("date=2026-11-19");
      expect(within(box).getByText(/เพิ่มหนี้ 1,070.00 บาท ของใบแจ้งหนี้ INV2026110001/)).toBeInTheDocument();
      expect(within(box).getByText(/จะได้เลขที่/)).toBeInTheDocument();
      expect(within(box).getByText("ออกแล้วแก้ไม่ได้ ถ้าผิดให้ยกเลิก (เลขที่ยังอยู่ในทะเบียน) แล้วออกใบใหม่")).toBeInTheDocument();
      expect(within(box).getByText("ยอดนี้เพิ่มเข้าใบแจ้งหนี้ INV2026110001 — รับชำระ ออกใบเสร็จ และวางบิลผ่านใบแจ้งหนี้นั้น")).toBeInTheDocument();
      expect(within(box).getByText("ยอดขายใน dashboard จะเพิ่มขึ้นในเดือนของใบเพิ่มหนี้ (ในดีลเดียวกับใบแจ้งหนี้)")).toBeInTheDocument();
    });

    it("sends nothing until it is confirmed; 'กลับไปแก้' closes it", async () => {
      const box = await toDialog();
      expect(calls("/api/accounting/debit-notes", "POST")).toHaveLength(0);
      fireEvent.click(within(box).getByRole("button", { name: "กลับไปแก้" }));
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(calls("/api/accounting/debit-notes", "POST")).toHaveLength(0);
    });

    it("does not break when the number cannot be previewed — it is handed out on issue either way", async () => {
      override = (path) => (path === "/api/accounting/documents/next-number" ? json({ error: "x" }, 500) : undefined);
      const box = await toDialog();
      await waitFor(() => expect(calls("/api/accounting/documents/next-number")).toHaveLength(1));
      expect(within(box).queryByText(/จะได้เลขที่/)).not.toBeInTheDocument();
      expect(within(box).getByRole("button", { name: "ยืนยันออกใบเพิ่มหนี้" })).toBeEnabled();
    });

    it("issues it with the right body — then opens it", async () => {
      fireEvent.click(await loaded());
      fireEvent.change(screen.getByLabelText(/รายละเอียดเพิ่ม/), { target: { value: "เครื่อง 1 เครื่อง" } });
      fireEvent.click(issueButton());
      fireEvent.click(within(dialog()).getByRole("button", { name: "ยืนยันออกใบเพิ่มหนี้" }));
      await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/accounting/debit-notes/dn1"));
      expect(bodyOf("/api/accounting/debit-notes", "POST")).toEqual({
        invoiceId: "inv1",
        issueDate: "2026-11-19",
        reason: `${DEBIT_REASONS[0]} — เครื่อง 1 เครื่อง`,
        remark: "",
        lines: [{ lineType: "goods", productId: "p1", name: "เครื่องวัดความดัน", description: "", qty: 1, unit: "เครื่อง", unitPriceSatang: 100000, discountSatang: 0, isMachine: false, serials: "", warrantyMonths: null }],
      });
    });

    it("while it is sent the button says กำลังออก… and cannot be pressed twice", async () => {
      let release!: () => void;
      const gate = new Promise<void>((resolve) => { release = resolve; });
      override = (path, init) => (path === "/api/accounting/debit-notes" && init?.method === "POST" ? gate.then(() => json({ id: "dn1" }, 201)) : undefined);
      const box = await toDialog();
      fireEvent.click(within(box).getByRole("button", { name: "ยืนยันออกใบเพิ่มหนี้" }));
      expect(await within(box).findByRole("button", { name: "กำลังออก…" })).toBeDisabled();
      fireEvent.click(within(box).getByRole("button", { name: "กำลังออก…" }));
      release();
      await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/accounting/debit-notes/dn1"));
      expect(calls("/api/accounting/debit-notes", "POST")).toHaveLength(1);
    });

    it("says what the server refused, closes the dialog, and stays on the form", async () => {
      override = (path, init) => (path === "/api/accounting/debit-notes" && init?.method === "POST" ? json({ error: "ใบแจ้งหนี้นี้เปลี่ยนไปแล้ว — กรุณาเปิดหน้านี้ใหม่" }, 409) : undefined);
      const box = await toDialog();
      fireEvent.click(within(box).getByRole("button", { name: "ยืนยันออกใบเพิ่มหนี้" }));
      expect(await screen.findByRole("alert")).toHaveTextContent("ใบแจ้งหนี้นี้เปลี่ยนไปแล้ว — กรุณาเปิดหน้านี้ใหม่");
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(router.replace).not.toHaveBeenCalled();
      expect(screen.getByLabelText("ชื่อรายการที่ 1")).toBeInTheDocument();
    });

    it("a refusal with no words of its own falls back to ออกใบเพิ่มหนี้ไม่สำเร็จ", async () => {
      override = (path, init) => (path === "/api/accounting/debit-notes" && init?.method === "POST" ? json({}, 500) : undefined);
      const box = await toDialog();
      fireEvent.click(within(box).getByRole("button", { name: "ยืนยันออกใบเพิ่มหนี้" }));
      expect(await screen.findByRole("alert")).toHaveTextContent("ออกใบเพิ่มหนี้ไม่สำเร็จ");
      expect(router.replace).not.toHaveBeenCalled();
    });

    it("a lost connection says so, and stays on the form", async () => {
      override = (path, init) => {
        if (path === "/api/accounting/debit-notes" && init?.method === "POST") throw new Error("offline");
        return undefined;
      };
      const box = await toDialog();
      fireEvent.click(within(box).getByRole("button", { name: "ยืนยันออกใบเพิ่มหนี้" }));
      expect(await screen.findByRole("alert")).toHaveTextContent("ออกใบเพิ่มหนี้ไม่สำเร็จ ตรวจสอบการเชื่อมต่อแล้วลองใหม่");
      expect(router.replace).not.toHaveBeenCalled();
    });
  });

  describe("the buttons", () => {
    it("ยกเลิก goes back to the invoice; ออกใบเพิ่มหนี้ is indigo, not the credit note's amber", async () => {
      await loaded();
      expect(screen.getByRole("link", { name: "ยกเลิก" })).toHaveAttribute("href", "/accounting/invoices/inv1");
      expect(issueButton().className).toContain("bg-indigo-600");
      expect(issueButton().className).toContain("hover:bg-indigo-700");
      expect(issueButton().className).not.toContain("amber");
    });
  });

  describe("when the invoice cannot be loaded", () => {
    it("asks for an invoice when none was named, loading nothing", async () => {
      search = new URLSearchParams();
      render(<NewDebitNotePage />);
      expect(await screen.findByRole("alert")).toHaveTextContent("ไม่ได้ระบุใบแจ้งหนี้ — เปิดใบแจ้งหนี้ที่จะเพิ่มหนี้ แล้วกด «ออกใบเพิ่มหนี้»");
      expect(calls("/api/accounting/debit-notes/context")).toHaveLength(0);
      expect(screen.getByRole("link", { name: "← ใบแจ้งหนี้ทั้งหมด" })).toHaveAttribute("href", "/accounting/invoices");
    });

    it("says what the server said when it is not an issued invoice", async () => {
      override = (path) => (path === "/api/accounting/debit-notes/context" ? json({ error: "ไม่พบใบแจ้งหนี้ที่ออกแล้วนี้" }, 404) : undefined);
      render(<NewDebitNotePage />);
      expect(await screen.findByRole("alert")).toHaveTextContent("ไม่พบใบแจ้งหนี้ที่ออกแล้วนี้");
    });

    it("an answer without the invoice's lines, or without the debit figures, is an error — not a blank form", async () => {
      override = (path) => (path === "/api/accounting/debit-notes/context" ? json({ invoice: { ...INVOICE, lines: undefined }, debit: DEBIT, debitNotes: [] }) : undefined);
      const first = render(<NewDebitNotePage />);
      expect(await screen.findByRole("alert")).toHaveTextContent("โหลดใบแจ้งหนี้ไม่สำเร็จ");
      first.unmount();
      override = (path) => (path === "/api/accounting/debit-notes/context" ? json({ invoice: INVOICE, debitNotes: [] }) : undefined);
      render(<NewDebitNotePage />);
      expect(await screen.findByRole("alert")).toHaveTextContent("โหลดใบแจ้งหนี้ไม่สำเร็จ");
    });

    it("a lost connection says so", async () => {
      override = (path) => {
        if (path === "/api/accounting/debit-notes/context") throw new Error("offline");
        return undefined;
      };
      render(<NewDebitNotePage />);
      expect(await screen.findByRole("alert")).toHaveTextContent("โหลดใบแจ้งหนี้ไม่สำเร็จ ตรวจสอบการเชื่อมต่อแล้วลองใหม่");
    });
  });
});

describe("one debit note", () => {
  beforeEach(() => {
    params = { id: "dn1" };
  });
  const aside = () => screen.getByRole("complementary", { name: "รายละเอียดใบเพิ่มหนี้" });
  /** Waits for the paper: its original's copy. */
  const open = async () => {
    render(<DebitNotePage />);
    return screen.findByTestId("debit-copy-original");
  };
  /** The totals' amounts of the paper's original copy, by row. */
  const totalsOf = (root: HTMLElement) =>
    Object.fromEntries([...root.querySelectorAll<HTMLElement>('[data-testid="debit-paper-totals"] [data-row]')].map((r) => [r.getAttribute("data-row"), r.querySelector("[data-amount]")?.textContent ?? null]));
  /** The answer for the debit note, with the document (or the rest) changed. */
  const answer = (over: Record<string, unknown> = {}, document: Record<string, unknown> = {}) => {
    override = (path) => (path === "/api/accounting/documents/dn1" ? json({ ...DN_ANSWER, ...over, document: { ...DN, ...document } }) : undefined);
  };

  it("is titled ใบเพิ่มหนี้ and its number, loads the document, and is a wide page like the credit note's", async () => {
    const { container } = render(<DebitNotePage />);
    await screen.findByTestId("debit-copy-original");
    expect(screen.getByRole("heading", { level: 1, name: "ใบเพิ่มหนี้ DN2026110001" })).toBeInTheDocument();
    expect(calls("/api/accounting/documents/dn1")).toHaveLength(1);
    expect(container.querySelector('[class*="max-w-[100rem]"]')).not.toBeNull();
  });

  describe("the paper", () => {
    it("prints what §86/9 asks, on the paper: the invoice it was added to, the original, correct and difference values, the VAT on it, and why", async () => {
      const original = await open();
      // A tax debit note: the title says so.
      expect(within(original).getByText("ใบเพิ่มหนี้/ใบกำกับภาษี")).toBeInTheDocument();
      expect(totalsOf(original)).toEqual({
        original: "2,000.00", correct: "3,400.00", difference: "1,400.00", gap: null,
        subtotal: "1,400.00", exempt: "0.00", taxable: "1,400.00", vat: "98.00", grand: "1,498.00", wht: "0.00", payable: "1,498.00",
      });
      expect(original).toHaveTextContent(`สาเหตุ: ${DEBIT_REASONS[0]} — เครื่อง 1 เครื่อง`);
      // The invoice it was added to — its number and date — in the details box; the aside still links to it.
      expect(within(original).getByText("อ้างอิง", { selector: "dt" }).nextElementSibling).toHaveTextContent("INV2026110001 (01/11/2026)");
      expect(within(aside()).getByRole("link", { name: "INV2026110001" })).toHaveAttribute("href", "/accounting/invoices/inv1");
    });

    it("the temporary on-screen details card is gone — the paper is the page's left column", async () => {
      await open();
      expect(screen.queryByTestId("debit-details")).not.toBeInTheDocument();
      expect(screen.queryByText("เหตุที่เพิ่มหนี้")).not.toBeInTheDocument();
    });

    it("one that is not a tax document is titled just ใบเพิ่มหนี้", async () => {
      answer({ debitOf: { ...DEBIT_OF, isTaxInvoice: false } }, { isTaxInvoice: false });
      const original = within(await open());
      expect(original.getByText("ใบเพิ่มหนี้", { selector: ".bn-title" })).toBeInTheDocument();
      expect(original.queryByText(/ใบกำกับภาษี/)).not.toBeInTheDocument();
    });

    it("takes ผู้ขาย from the answer's paper, and เครดิต / ครบกำหนด from the invoice's credit days counted from the debit note's own date", async () => {
      const original = within(await open());
      const detail = (label: string) => original.getByText(label, { selector: "dt" }).nextElementSibling;
      expect(detail("ผู้ขาย")).toHaveTextContent("Pumin Lomwong");
      expect(detail("เครดิต")).toHaveTextContent("30 วัน");
      // 30 days from 19 พ.ย. 2026 (the debit note's date), not from the invoice's 1 Nov.
      expect(detail("ครบกำหนด")).toHaveTextContent("19/12/2026");
      expect(detail("เลขที่")).toHaveTextContent("DN2026110001");
      expect(detail("วันที่")).toHaveTextContent("19/11/2026");
      expect(detail("ชื่องาน")).toHaveTextContent("เทสโปรเจค");
    });

    it("the lines: each name with its description under it, then quantity, unit, price, VAT and value after its own discount", async () => {
      const original = within(await open());
      const rows = [...original.getByTestId("debit-paper-items").querySelectorAll("tbody tr.bn-row")];
      expect(rows).toHaveLength(2);
      const cells = (row: Element) => [...row.querySelectorAll("td")].map((c) => c.textContent);
      expect(cells(rows[0])).toEqual(["1", "เครื่องวัดความดันเครื่อง Thickness\n0.001 ความละเอียด", "1", "เครื่อง", "1,000.00", "", "7 %", "ไม่หัก", "1,000.00"]);
      // 500.00 less its own 100.00.
      expect(cells(rows[1])[1]).toBe("ค่าบริการติดตั้ง");
      expect(cells(rows[1]).slice(2)).toEqual(["1", "งาน", "500.00", "100.00", "7 %", "ไม่หัก", "400.00"]);
    });

    it("the customer's usual withholding rate (the answer's paper) comes off the SERVICES' share: 3 % of 400.00 is 12.00", async () => {
      answer({ paper: { ...PAPER, whtPercent: 3 } });
      const totals = totalsOf(await open());
      expect(totals.wht).toBe("12.00");
      expect(totals.payable).toBe("1,486.00");
    });

    it("an older document with no value it was set against: the original is 0.00 and the correct value is the difference", async () => {
      answer({}, { refValueSatang: null });
      const totals = totalsOf(await open());
      expect(totals.original).toBe("0.00");
      expect(totals.correct).toBe("1,400.00");
      expect(totals.difference).toBe("1,400.00");
    });

    it("an older answer with no paper and no invoice: ผู้ขาย —, อ้างอิง —, เครดิต — — and nothing withheld", async () => {
      override = (path) => (path === "/api/accounting/documents/dn1" ? json({ document: DN, seller: SELLER, impact: DN_IMPACT }) : undefined);
      const original = await open();
      for (const label of ["ผู้ขาย", "อ้างอิง", "เครดิต", "ครบกำหนด"]) expect(within(original).getByText(label, { selector: "dt" }).nextElementSibling!.textContent, label).toBe("—");
      expect(totalsOf(original).wht).toBe("0.00");
    });

    it("the หมายเหตุ the debit note was written with prints under the reason, after an empty line — keeping its own lines", async () => {
      answer({}, { remark: "ส่งของวันที่ 5\nรับของโดยคุณสมชาย" });
      const original = await open();
      expect(original.querySelector(".bn-note p.whitespace-pre-line")!.textContent).toBe(`สาเหตุ: ${DN.note}\n\nส่งของวันที่ 5\nรับของโดยคุณสมชาย`);
    });

    it("with no หมายเหตุ the note is just the reason", async () => {
      const original = await open();
      expect(original.querySelector(".bn-note p.whitespace-pre-line")!.textContent).toBe(`สาเหตุ: ${DN.note}`);
    });

    it("the signatures: ผู้รับสินค้า/ผู้รับบริการ for the customer and ผู้อนุมัติ for us", async () => {
      const original = within(await open());
      expect(original.getByText("ในนาม บริษัท เอ จำกัด")).toBeInTheDocument();
      expect(original.getByText("ผู้รับสินค้า/ผู้รับบริการ")).toBeInTheDocument();
      expect(original.getByText("ในนาม บริษัท โปรฟิน แล็บ จำกัด")).toBeInTheDocument();
      expect(original.getByText("ผู้อนุมัติ")).toBeInTheDocument();
    });
  });

  describe("printing — ONE button, both copies in one file, named {our company}_{number}_{customer}_{ชื่องาน}", () => {
    const PAGE_TITLE = "หน้าใบเพิ่มหนี้";
    const FILE = "บริษัท โปรฟิน แล็บ จำกัด_DN2026110001_บริษัท เอ จำกัด_เทสโปรเจค";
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
    const printButton = () => screen.findByRole("button", { name: "พิมพ์ / บันทึก PDF" });

    it("ONE button — พิมพ์ / บันทึก PDF, saying ต้นฉบับ + สำเนา come in one file — in the aside, as on the credit note's page", async () => {
      render(<DebitNotePage />);
      const button = await printButton();
      expect(button).toHaveAttribute("title", "ต้นฉบับ + สำเนา ในไฟล์เดียว");
      expect(button.className).toContain("w-full");
      expect(button.className).toContain("bg-sky-600");
      expect(aside()).toContainElement(button);
      expect(screen.getAllByRole("button", { name: /พิมพ์/ })).toHaveLength(1);
      expect(screen.queryByRole("button", { name: "พิมพ์ต้นฉบับ" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "พิมพ์สำเนา" })).not.toBeInTheDocument();
      const hint = screen.getByText("ได้ต้นฉบับ + สำเนาในไฟล์เดียว — เลือกเครื่องพิมพ์ «Save as PDF» เพื่อบันทึกเป็นไฟล์ PDF");
      expect(hint.className).toContain("text-xs");
    });

    it("sits after the voided box and before ยกเลิกใบเพิ่มหนี้", async () => {
      render(<DebitNotePage />);
      const button = await printButton();
      const cancel = screen.getByRole("button", { name: "ยกเลิกใบเพิ่มหนี้" });
      expect(button.compareDocumentPosition(cancel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it("prints once; the file is named while print() runs, and the page's title is put back at afterprint", async () => {
      render(<DebitNotePage />);
      fireEvent.click(await printButton());
      expect(printSpy).toHaveBeenCalledTimes(1);
      expect(titleAtPrint).toEqual([FILE]);
      window.dispatchEvent(new Event("afterprint"));
      expect(document.title).toBe(PAGE_TITLE);
    });

    it("a blank ชื่องาน is left out of the name", async () => {
      answer({}, { projectName: "" });
      render(<DebitNotePage />);
      fireEvent.click(await printButton());
      expect(titleAtPrint).toEqual(["บริษัท โปรฟิน แล็บ จำกัด_DN2026110001_บริษัท เอ จำกัด"]);
    });

    it("the paper's font still arriving: the button waits for it (the sheets are cut from the real font), THEN prints — once, the file already named", async () => {
      render(<DebitNotePage />);
      const button = await printButton();
      let arrive!: () => void;
      const ready = new Promise<void>((resolve) => { arrive = resolve; });
      Object.defineProperty(document, "fonts", { configurable: true, value: { status: "loading", ready, addEventListener: () => {}, removeEventListener: () => {} } });
      try {
        fireEvent.click(button);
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

    it("plain Ctrl+P (no button): beforeprint sets the name, afterprint gives the title back", async () => {
      render(<DebitNotePage />);
      await printButton();
      expect(document.title).toBe(PAGE_TITLE);
      window.dispatchEvent(new Event("beforeprint"));
      expect(document.title).toBe(FILE);
      window.dispatchEvent(new Event("afterprint"));
      expect(document.title).toBe(PAGE_TITLE);
    });

    it("leaving the page during a print gives the title back, and the listeners go", async () => {
      const { unmount } = render(<DebitNotePage />);
      await printButton();
      window.dispatchEvent(new Event("beforeprint"));
      expect(document.title).toBe(FILE);
      unmount();
      expect(document.title).toBe(PAGE_TITLE);
      window.dispatchEvent(new Event("beforeprint"));
      expect(document.title).toBe(PAGE_TITLE);
    });

    it("a voided debit note still prints — stamped ยกเลิก on both copies", async () => {
      answer({}, { status: "void", voidReason: "ออกผิดใบ", voidedAt: "2026-11-19T05:00:00.000Z" });
      render(<DebitNotePage />);
      fireEvent.click(await printButton());
      expect(printSpy).toHaveBeenCalledTimes(1);
      expect(screen.getAllByTestId("debit-void-mark")).toHaveLength(2);
    });
  });

  describe("the side panel", () => {
    it("the number, an indigo ออกแล้ว badge, the amount added and the invoice it was added to", async () => {
      await open();
      expect(within(aside()).getByText("DN2026110001")).toBeInTheDocument();
      const badge = within(aside()).getByText("ออกแล้ว");
      expect(badge.className).toContain("bg-indigo-100");
      expect(within(aside()).getByText("ยอดเพิ่มหนี้", { selector: "dt" }).nextElementSibling).toHaveTextContent("1,498.00");
      expect(within(within(aside()).getByText("ของใบแจ้งหนี้", { selector: "dt" }).nextElementSibling as HTMLElement).getByRole("link", { name: "INV2026110001" })).toHaveAttribute("href", "/accounting/invoices/inv1");
    });

    it("an older answer with no invoice says — there too", async () => {
      override = (path) => (path === "/api/accounting/documents/dn1" ? json({ document: DN, seller: SELLER, impact: DN_IMPACT }) : undefined);
      await open();
      expect(within(aside()).getByText("ของใบแจ้งหนี้", { selector: "dt" }).nextElementSibling!.textContent).toBe("—");
    });
  });

  // v67, step 2 (the owner, 2026-12-15): a debit note made before the rule has neither the customer's tax id nor the tick.
  describe("the customer's tax id — a warning near the print button when there is none", () => {
    const WARNING = "เอกสารนี้ไม่มีเลขประจำตัวผู้เสียภาษีของลูกค้า — ยังพิมพ์ได้ แต่ควรตรวจก่อนส่งให้ลูกค้า";
    let printSpy: ReturnType<typeof vi.spyOn>;
    beforeEach(() => {
      printSpy = vi.spyOn(window, "print").mockImplementation(() => {});
    });
    afterEach(() => {
      printSpy.mockRestore();
    });
    const printButton = () => screen.findByRole("button", { name: "พิมพ์ / บันทึก PDF" });

    it("neither: an amber box right above the print button — and printing still works", async () => {
      answer({}, { buyerTaxId: "" });
      render(<DebitNotePage />);
      const button = await printButton();
      const warning = screen.getByTestId("no-buyer-tax-id-warning");
      expect(warning).toHaveTextContent(WARNING);
      expect(warning.className).toContain("border-amber-200");
      expect(warning.className).toContain("bg-amber-50");
      // The signature picker (2026-12-16) sits between the notice and the button: notice → picker → print button.
      expect(warning.nextElementSibling).toBe(screen.getByTestId("paper-signature-picker"));
      expect(screen.getByTestId("paper-signature-picker").nextElementSibling).toBe(button);
      expect(aside()).toContainElement(warning);
      expect(screen.queryByTestId("buyer-no-tax-id-note")).toBeNull();
      fireEvent.click(button);
      expect(printSpy).toHaveBeenCalledTimes(1);
    });

    it("a tax id: none of it", async () => {
      render(<DebitNotePage />);
      await printButton();
      expect(screen.queryByTestId("no-buyer-tax-id-warning")).toBeNull();
      expect(screen.queryByTestId("buyer-no-tax-id-note")).toBeNull();
    });

    it("the tick: no warning — a small grey line says it was ticked; printing works", async () => {
      answer({}, { buyerTaxId: "", buyerNoTaxId: true });
      render(<DebitNotePage />);
      const button = await printButton();
      expect(screen.queryByTestId("no-buyer-tax-id-warning")).toBeNull();
      const note = screen.getByTestId("buyer-no-tax-id-note");
      expect(note).toHaveTextContent("ลูกค้าไม่มีเลขผู้เสียภาษี (ติ๊กไว้ตอนออกเอกสาร)");
      expect(note.className).toContain("text-gray-500");
      expect(aside()).toContainElement(note);
      fireEvent.click(button);
      expect(printSpy).toHaveBeenCalledTimes(1);
    });

    it("a voided debit note can be printed — so it has the warning too (an older answer without the tick counts as no tick)", async () => {
      answer({}, { buyerTaxId: " ", status: "void", voidReason: "ออกผิดใบ", voidedAt: "2026-11-19T05:00:00.000Z" });
      render(<DebitNotePage />);
      await printButton();
      expect(screen.getByTestId("no-buyer-tax-id-warning")).toBeInTheDocument();
    });
  });

  describe("voiding", () => {
    it("is voided with a reason and the password — saying what goes with it", async () => {
      await open();
      fireEvent.click(screen.getByRole("button", { name: "ยกเลิกใบเพิ่มหนี้" }));
      const box = screen.getByRole("dialog", { name: "ยกเลิกใบเพิ่มหนี้ DN2026110001?" });
      expect(within(box).getByText("เลขที่ยังอยู่ในทะเบียน ทำเครื่องหมาย ยกเลิก พร้อมเหตุผล")).toBeInTheDocument();
      expect(within(box).getByText("ยอด 1,498.00 บาท ออกจากยอดของใบแจ้งหนี้ INV2026110001")).toBeInTheDocument();
      expect(within(box).getByText("ยอดขายใน dashboard ของใบนี้จะถูกลบ (รวมต้นทุนที่กรอกไว้)")).toBeInTheDocument();
      expect(within(box).getByText("ถ้าลูกค้าชำระยอดของใบนี้แล้ว จะยกเลิกไม่ได้ — ยกเลิกรายการรับชำระก่อน")).toBeInTheDocument();
      fireEvent.change(within(box).getByLabelText(/รหัสผ่าน/), { target: { value: "pw" } });
      fireEvent.click(within(box).getByRole("button", { name: "ยกเลิกเอกสาร" }));
      expect(await within(box).findByText("กรุณาบอกเหตุผลที่ยกเลิก")).toBeInTheDocument();
      expect(calls("/api/accounting/debit-notes/dn1/void", "POST")).toHaveLength(0);
      fireEvent.change(within(box).getByLabelText(/เหตุผลที่ยกเลิก/), { target: { value: "ออกผิดใบ" } });
      fireEvent.change(within(box).getByLabelText(/รหัสผ่าน/), { target: { value: "pw" } });
      fireEvent.click(within(box).getByRole("button", { name: "ยกเลิกเอกสาร" }));
      await waitFor(() => expect(calls("/api/accounting/debit-notes/dn1/void", "POST")).toHaveLength(1));
      expect(bodyOf("/api/accounting/debit-notes/dn1/void", "POST")).toEqual({ reason: "ออกผิดใบ", password: "pw" });
    });

    it("once voided the page is loaded again", async () => {
      await open();
      fireEvent.click(screen.getByRole("button", { name: "ยกเลิกใบเพิ่มหนี้" }));
      const box = screen.getByRole("dialog", { name: "ยกเลิกใบเพิ่มหนี้ DN2026110001?" });
      fireEvent.change(within(box).getByLabelText(/เหตุผลที่ยกเลิก/), { target: { value: "ออกผิดใบ" } });
      fireEvent.change(within(box).getByLabelText(/รหัสผ่าน/), { target: { value: "pw" } });
      fireEvent.click(within(box).getByRole("button", { name: "ยกเลิกเอกสาร" }));
      await waitFor(() => expect(calls("/api/accounting/documents/dn1")).toHaveLength(2));
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    it("the server's refusal (the customer has paid into it) is shown in the dialog", async () => {
      override = (path, init) =>
        path === "/api/accounting/debit-notes/dn1/void" && init?.method === "POST"
          ? json({ error: "ลูกค้าชำระยอดของใบเพิ่มหนี้นี้แล้ว — ยกเลิกรายการรับชำระก่อนจึงจะยกเลิกใบเพิ่มหนี้ได้" }, 409)
          : undefined;
      await open();
      fireEvent.click(screen.getByRole("button", { name: "ยกเลิกใบเพิ่มหนี้" }));
      const box = screen.getByRole("dialog", { name: "ยกเลิกใบเพิ่มหนี้ DN2026110001?" });
      fireEvent.change(within(box).getByLabelText(/เหตุผลที่ยกเลิก/), { target: { value: "ออกผิดใบ" } });
      fireEvent.change(within(box).getByLabelText(/รหัสผ่าน/), { target: { value: "pw" } });
      fireEvent.click(within(box).getByRole("button", { name: "ยกเลิกเอกสาร" }));
      expect(await within(box).findByText(/ลูกค้าชำระยอดของใบเพิ่มหนี้นี้แล้ว/)).toBeInTheDocument();
    });

    it("a voided one says so, with its date and reason, wears a grey ยกเลิก badge, and cannot be voided again", async () => {
      override = (path) =>
        path === "/api/accounting/documents/dn1"
          ? json({ document: { ...DN, status: "void", voidReason: "ออกผิดใบ", voidedAt: "2026-11-19T05:00:00.000Z" }, seller: SELLER, impact: DN_IMPACT, debitOf: DEBIT_OF })
          : undefined;
      await open();
      const note = within(aside()).getByRole("status");
      expect(note).toHaveTextContent("ยกเลิกแล้ว · 19 พ.ย. 2026");
      expect(note).toHaveTextContent("เหตุผล: ออกผิดใบ");
      const badge = within(aside()).getByText("ยกเลิก", { selector: "span" });
      expect(badge.className).toContain("line-through");
      expect(badge.className).not.toContain("indigo");
      expect(screen.queryByRole("button", { name: "ยกเลิกใบเพิ่มหนี้" })).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "ลบเอกสาร" })).toBeInTheDocument();
    });
  });

  describe("deleting", () => {
    it("says the invoice loses the amount — and that voiding is the way once the customer has it — and not the general note", async () => {
      await open();
      fireEvent.click(screen.getByRole("button", { name: "ลบเอกสาร" }));
      const box = screen.getByRole("dialog", { name: "ลบ DN2026110001?" });
      expect(within(box).getByText("ยอดที่ใบนี้เพิ่มหนี้ไว้จะออกจากยอดของใบแจ้งหนี้")).toBeInTheDocument();
      expect(within(box).getByText("ถ้าส่งใบเพิ่มหนี้นี้ให้ลูกค้าไปแล้ว ไม่ควรลบ — ให้กด ยกเลิกใบเพิ่มหนี้ แทน (เลขที่ยังอยู่ในทะเบียน พร้อมเหตุผล)")).toBeInTheDocument();
      expect(within(box).queryByText(/ทำใบลดหนี้แทน/)).not.toBeInTheDocument();
      // A credit note's own lines are not said of a debit note.
      expect(within(box).queryByText("ยอดที่ใบนี้ลดหนี้ไว้จะกลับเป็นยอดของใบแจ้งหนี้")).not.toBeInTheDocument();
      // The sale goes with it.
      expect(within(box).getByText(/รายการขายใน dashboard ที่สร้างจากใบนี้จะถูกลบด้วย/)).toBeInTheDocument();
    });

    /** The delete-code route's answer: the code went to the owner's (masked) email. */
    const CODE_SENT = { sent: true, email: "a***@gmail.com", minutes: 10 };
    const answerCode = (path: string, init?: RequestInit) =>
      path === "/api/accounting/documents/dn1/delete-code" && init?.method === "POST" ? json(CODE_SENT) : undefined;

    it("opening the window sends no code and asks for no password", async () => {
      override = answerCode;
      await open();
      fireEvent.click(screen.getByRole("button", { name: "ลบเอกสาร" }));
      const box = screen.getByRole("dialog", { name: "ลบ DN2026110001?" });
      expect(within(box).getByText("การลบเอกสารที่ออกแล้วต้องใช้รหัสยืนยัน 6 หลักที่ส่งไปทางอีเมลของเจ้าของ")).toBeInTheDocument();
      expect(within(box).getByRole("button", { name: "ส่งรหัสไปที่อีเมล" })).toBeInTheDocument();
      expect(within(box).queryByLabelText(/รหัสผ่าน/)).not.toBeInTheDocument();
      expect(calls("/api/accounting/documents/dn1/delete-code", "POST")).toHaveLength(0);
      expect(calls("/api/accounting/documents/dn1", "DELETE")).toHaveLength(0);
      // Closing it again emails nobody either.
      fireEvent.click(within(box).getByRole("button", { name: "ยกเลิก" }));
      expect(screen.queryByRole("dialog", { name: "ลบ DN2026110001?" })).not.toBeInTheDocument();
      expect(calls("/api/accounting/documents/dn1/delete-code", "POST")).toHaveLength(0);
    });

    it("with the emailed code it is deleted, and the page goes back to the invoice", async () => {
      override = answerCode;
      await open();
      fireEvent.click(screen.getByRole("button", { name: "ลบเอกสาร" }));
      const box = screen.getByRole("dialog", { name: "ลบ DN2026110001?" });
      fireEvent.click(within(box).getByRole("button", { name: "ส่งรหัสไปที่อีเมล" }));
      await waitFor(() => expect(calls("/api/accounting/documents/dn1/delete-code", "POST")).toHaveLength(1));
      expect(await within(box).findByText("ส่งรหัส 6 หลักไปที่ a***@gmail.com แล้ว ใช้ได้ 10 นาที")).toBeInTheDocument();
      fireEvent.change(within(box).getByLabelText("รหัส 6 หลักจากอีเมล"), { target: { value: "123456" } });
      fireEvent.click(within(box).getByRole("button", { name: "ลบเอกสาร" }));
      await waitFor(() => expect(calls("/api/accounting/documents/dn1", "DELETE")).toHaveLength(1));
      expect(bodyOf("/api/accounting/documents/dn1", "DELETE")).toEqual({ code: "123456" });
      await waitFor(() => expect(router.push).toHaveBeenCalledWith("/accounting/invoices/inv1"));
    });

    it("a wrong code says so in the window and the document stays", async () => {
      override = (path, init) => {
        if (path === "/api/accounting/documents/dn1" && init?.method === "DELETE") return json({ error: "รหัสไม่ถูกต้อง (ผิดได้อีก 4 ครั้ง)" }, 400);
        return answerCode(path, init);
      };
      await open();
      fireEvent.click(screen.getByRole("button", { name: "ลบเอกสาร" }));
      const box = screen.getByRole("dialog", { name: "ลบ DN2026110001?" });
      fireEvent.click(within(box).getByRole("button", { name: "ส่งรหัสไปที่อีเมล" }));
      fireEvent.change(await within(box).findByLabelText("รหัส 6 หลักจากอีเมล"), { target: { value: "000000" } });
      fireEvent.click(within(box).getByRole("button", { name: "ลบเอกสาร" }));
      expect(await within(box).findByRole("alert")).toHaveTextContent("รหัสไม่ถูกต้อง (ผิดได้อีก 4 ครั้ง)");
      expect(within(box).getByLabelText("รหัส 6 หลักจากอีเมล")).toHaveValue("");
      expect(router.push).not.toHaveBeenCalled();
    });

    it("a refused ask (too often) shows the server's words and no code field", async () => {
      override = (path, init) =>
        path === "/api/accounting/documents/dn1/delete-code" && init?.method === "POST"
          ? json({ error: "ขอรหัส OTP ถี่เกินไป กรุณารออีก 45 วินาที แล้วลองใหม่" }, 429)
          : undefined;
      await open();
      fireEvent.click(screen.getByRole("button", { name: "ลบเอกสาร" }));
      const box = screen.getByRole("dialog", { name: "ลบ DN2026110001?" });
      fireEvent.click(within(box).getByRole("button", { name: "ส่งรหัสไปที่อีเมล" }));
      expect(await within(box).findByRole("alert")).toHaveTextContent("ขอรหัส OTP ถี่เกินไป กรุณารออีก 45 วินาที แล้วลองใหม่");
      expect(within(box).queryByLabelText("รหัส 6 หลักจากอีเมล")).not.toBeInTheDocument();
      expect(within(box).getByRole("button", { name: "ส่งรหัสไปที่อีเมล" })).toBeEnabled();
      expect(calls("/api/accounting/documents/dn1", "DELETE")).toHaveLength(0);
    });

    it("an ask the server times (Retry-After) counts down, and the button waits", async () => {
      override = (path, init) =>
        path === "/api/accounting/documents/dn1/delete-code" && init?.method === "POST"
          ? { ...json({ error: "ขอรหัส OTP ถี่เกินไป กรุณารออีก 45 วินาที แล้วลองใหม่" }, 429), headers: new Headers({ "Retry-After": "45" }) }
          : undefined;
      await open();
      fireEvent.click(screen.getByRole("button", { name: "ลบเอกสาร" }));
      const box = screen.getByRole("dialog", { name: "ลบ DN2026110001?" });
      fireEvent.click(within(box).getByRole("button", { name: "ส่งรหัสไปที่อีเมล" }));
      expect(await within(box).findByRole("button", { name: /^ส่งรหัสได้ในอีก \d+ วินาที$/ })).toBeDisabled();
    });

    it("with no invoice known it goes back to the list", async () => {
      override = (path, init) => (path === "/api/accounting/documents/dn1" && !init?.method ? json({ document: DN, seller: SELLER, impact: DN_IMPACT }) : answerCode(path, init));
      await open();
      fireEvent.click(screen.getByRole("button", { name: "ลบเอกสาร" }));
      const box = screen.getByRole("dialog", { name: "ลบ DN2026110001?" });
      fireEvent.click(within(box).getByRole("button", { name: "ส่งรหัสไปที่อีเมล" }));
      fireEvent.change(await within(box).findByLabelText("รหัส 6 หลักจากอีเมล"), { target: { value: "123456" } });
      fireEvent.click(within(box).getByRole("button", { name: "ลบเอกสาร" }));
      await waitFor(() => expect(router.push).toHaveBeenCalledWith("/accounting/debit-notes"));
    });

    it("when the customer has paid into it, the server's reason is shown instead of a delete button", async () => {
      override = (path) =>
        path === "/api/accounting/documents/dn1"
          ? json({ document: DN, seller: SELLER, impact: { ...DN_IMPACT, blockedReason: "ลูกค้าชำระยอดของใบเพิ่มหนี้นี้แล้ว — ยกเลิกรายการรับชำระก่อนจึงจะลบใบเพิ่มหนี้ได้" }, debitOf: DEBIT_OF })
          : undefined;
      await open();
      fireEvent.click(screen.getByRole("button", { name: "ลบเอกสาร" }));
      expect(screen.getByText("ลบเอกสารนี้ไม่ได้")).toBeInTheDocument();
      expect(screen.getByText(/DN2026110001: ลูกค้าชำระยอดของใบเพิ่มหนี้นี้แล้ว/)).toBeInTheDocument();
      expect(screen.queryByLabelText(/รหัสผ่าน/)).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "ส่งรหัสไปที่อีเมล" })).not.toBeInTheDocument();
    });
  });

  describe("what is not a debit note, or cannot be loaded", () => {
    it("a credit note opened at this address says so, instead of breaking", async () => {
      override = (path) => (path === "/api/accounting/documents/dn1" ? json({ document: { ...DN, docType: "CN" }, seller: SELLER, impact: DN_IMPACT }) : undefined);
      render(<DebitNotePage />);
      expect(await screen.findByRole("alert")).toHaveTextContent("เอกสารนี้ไม่ใช่ใบเพิ่มหนี้");
      expect(screen.queryByTestId("debit-copy-original")).not.toBeInTheDocument();
    });

    it("an invoice opened at this address says so too", async () => {
      override = (path) => (path === "/api/accounting/documents/dn1" ? json({ document: INVOICE, seller: SELLER, impact: IMPACT }) : undefined);
      render(<DebitNotePage />);
      expect(await screen.findByRole("alert")).toHaveTextContent("เอกสารนี้ไม่ใช่ใบเพิ่มหนี้");
    });

    it("an error is shown with a way to try again and a way back to the list", async () => {
      override = (path) => (path === "/api/accounting/documents/dn1" ? json({ error: "ไม่พบเอกสารนี้" }, 404) : undefined);
      render(<DebitNotePage />);
      expect(await screen.findByRole("alert")).toHaveTextContent("ไม่พบเอกสารนี้");
      expect(screen.getByRole("button", { name: "ลองใหม่" })).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "กลับไปรายการ" })).toHaveAttribute("href", "/accounting/debit-notes");
    });

    it("a lost connection says so", async () => {
      override = (path) => {
        if (path === "/api/accounting/documents/dn1") throw new Error("offline");
        return undefined;
      };
      render(<DebitNotePage />);
      expect(await screen.findByRole("alert")).toHaveTextContent("โหลดใบเพิ่มหนี้ไม่สำเร็จ ตรวจสอบการเชื่อมต่อแล้วลองใหม่");
    });
  });
});

describe("the debit-note list", () => {
  const ROWS = [
    { id: "dn1", docNo: "DN2026110001", status: "issued", issueDate: "2026-11-19", buyerName: "บริษัท เอ จำกัด", totalSatang: 107000, invoiceId: "inv1", invoiceNo: "INV2026110001", reason: "ส่งสินค้าเพิ่ม" },
    { id: "dn2", docNo: "DN2026110002", status: "void", issueDate: "2026-11-18", buyerName: "ร้าน บี", totalSatang: 5000, invoiceId: "inv2", invoiceNo: "INV2026110002", reason: "คำนวณราคาผิด" },
  ];
  const withRows = (rows: unknown) => {
    override = (path, init) => (path === "/api/accounting/debit-notes" && !init?.method ? json(rows) : undefined);
  };

  it("shows each with the invoice it was added to and why — a voided one marked, its amount struck through", async () => {
    withRows(ROWS);
    render(<DebitNoteListPage />);
    const table = await screen.findByTestId("debit-table");
    expect(within(table).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["", "วันที่", "เลขที่", "ลูกค้า", "ของใบแจ้งหนี้", "เหตุที่เพิ่มหนี้", "ยอดเพิ่มหนี้"]); // "" = the tick-box column (Q8.2)
    const rows = within(table).getAllByRole("row");
    expect(rows).toHaveLength(3);
    expect(rows[1]).toHaveTextContent("19 พ.ย. 2026");
    expect(within(rows[1]).getByRole("link", { name: "DN2026110001" })).toHaveAttribute("href", "/accounting/debit-notes/dn1");
    expect(within(rows[1]).getByRole("link", { name: "INV2026110001" })).toHaveAttribute("href", "/accounting/invoices/inv1");
    expect(rows[1]).toHaveTextContent("บริษัท เอ จำกัด");
    expect(rows[1]).toHaveTextContent("ส่งสินค้าเพิ่ม");
    expect(rows[1]).toHaveTextContent("1,070.00");
    expect(rows[1]).not.toHaveTextContent("ยกเลิก");
    expect(rows[2]).toHaveTextContent("ยกเลิก");
    expect(rows[2].className).toContain("text-gray-400");
    expect(within(rows[2]).getByRole("link", { name: "DN2026110002" })).toHaveClass("line-through");
    expect(within(rows[2]).getByText("50.00")).toHaveClass("line-through");
  });

  it("a debit note whose invoice is not known shows — for it", async () => {
    withRows([{ ...ROWS[0], invoiceId: null, invoiceNo: null }]);
    render(<DebitNoteListPage />);
    const rows = within(await screen.findByTestId("debit-table")).getAllByRole("row");
    expect(within(rows[1]).queryByRole("link", { name: /INV/ })).not.toBeInTheDocument();
    expect(rows[1]).toHaveTextContent("—");
  });

  it("clicking a row opens that debit note", async () => {
    withRows(ROWS);
    render(<DebitNoteListPage />);
    const rows = within(await screen.findByTestId("debit-table")).getAllByRole("row");
    fireEvent.click(rows[1]);
    expect(router.push).toHaveBeenCalledWith("/accounting/debit-notes/dn1");
  });

  it("is titled ใบเพิ่มหนี้, and says where debit notes are made from", async () => {
    withRows(ROWS);
    render(<DebitNoteListPage />);
    await screen.findByTestId("debit-table");
    expect(screen.getByRole("heading", { level: 1, name: "ใบเพิ่มหนี้" })).toBeInTheDocument();
    expect(screen.getByText("ออกใบเพิ่มหนี้ได้จากหน้าใบแจ้งหนี้ที่ออกแล้ว — ปุ่ม «ออกใบเพิ่มหนี้»")).toBeInTheDocument();
  });

  it("asks for this year at first, and the range dropdown asks again for the range chosen", async () => {
    withRows(ROWS);
    render(<DebitNoteListPage />);
    await screen.findByTestId("debit-table");
    expect(calls("/api/accounting/debit-notes")[0][0]).toContain("from=2026-01-01");
    expect(calls("/api/accounting/debit-notes")[0][0]).toContain("to=2027-01-01");
    const trigger = document.getElementById("debit-range") as HTMLElement;
    expect(trigger).toHaveTextContent("ปีนี้");
    choose("debit-range", "เดือนนี้");
    await waitFor(() => expect(calls("/api/accounting/debit-notes")).toHaveLength(2));
    expect(calls("/api/accounting/debit-notes")[1][0]).toContain("from=2026-11-01");
    expect(calls("/api/accounting/debit-notes")[1][0]).toContain("to=2026-12-01");
  });

  it("'ทั้งหมด' asks with no bounds", async () => {
    withRows(ROWS);
    render(<DebitNoteListPage />);
    await screen.findByTestId("debit-table");
    choose("debit-range", "ทั้งหมด");
    await waitFor(() => expect(calls("/api/accounting/debit-notes")).toHaveLength(2));
    expect(calls("/api/accounting/debit-notes")[1][0]).not.toContain("from=");
  });

  it("the search narrows by number, customer or invoice, and says when nothing matches", async () => {
    withRows(ROWS);
    render(<DebitNoteListPage />);
    await screen.findByTestId("debit-table");
    const box = screen.getByLabelText("ค้นหาใบเพิ่มหนี้");
    fireEvent.change(box, { target: { value: "ร้าน บี" } });
    let rows = within(screen.getByTestId("debit-table")).getAllByRole("row");
    expect(rows).toHaveLength(2);
    expect(rows[1]).toHaveTextContent("DN2026110002");
    fireEvent.change(box, { target: { value: "inv2026110001" } });
    rows = within(screen.getByTestId("debit-table")).getAllByRole("row");
    expect(rows).toHaveLength(2);
    expect(rows[1]).toHaveTextContent("DN2026110001");
    fireEvent.change(box, { target: { value: "DN2026110002" } });
    expect(within(screen.getByTestId("debit-table")).getAllByRole("row")[1]).toHaveTextContent("DN2026110002");
    fireEvent.change(box, { target: { value: "ไม่มีแบบนี้" } });
    expect(screen.getByText("ไม่พบใบเพิ่มหนี้ที่ตรงกับคำค้น")).toBeInTheDocument();
    expect(screen.queryByTestId("debit-table")).not.toBeInTheDocument();
  });

  it("with none in the range: ยังไม่มีใบเพิ่มหนี้ในช่วงนี้", async () => {
    withRows([]);
    render(<DebitNoteListPage />);
    expect(await screen.findByText("ยังไม่มีใบเพิ่มหนี้ในช่วงนี้")).toBeInTheDocument();
  });

  it("a list that could not be loaded says so, and can be tried again", async () => {
    override = (path) => (path === "/api/accounting/debit-notes" ? json({}, 500) : undefined);
    render(<DebitNoteListPage />);
    expect(await screen.findByRole("alert")).toHaveTextContent("โหลดรายการใบเพิ่มหนี้ไม่สำเร็จ");
    withRows(ROWS);
    fireEvent.click(screen.getByRole("button", { name: "ลองใหม่" }));
    expect(await screen.findByTestId("debit-table")).toBeInTheDocument();
  });

  it("an answer that is not a list is an error too", async () => {
    withRows({ not: "a list" });
    render(<DebitNoteListPage />);
    expect(await screen.findByRole("alert")).toHaveTextContent("โหลดรายการใบเพิ่มหนี้ไม่สำเร็จ");
  });

  it("a lost connection says so", async () => {
    override = (path) => {
      if (path === "/api/accounting/debit-notes") throw new Error("offline");
      return undefined;
    };
    render(<DebitNoteListPage />);
    expect(await screen.findByRole("alert")).toHaveTextContent("โหลดรายการใบเพิ่มหนี้ไม่สำเร็จ ตรวจสอบการเชื่อมต่อแล้วลองใหม่");
  });
});

// The invoice's own page: what a debit note added, its debit notes, the button to make one, voiding held back.
describe("the invoice a debit note was added to", () => {
  beforeEach(() => {
    params = { id: "inv1" };
  });
  const withInvoice = (document: Record<string, unknown>, extra: Record<string, unknown> = {}, impact: Record<string, unknown> = IMPACT) => {
    override = (path, init) => (path === "/api/accounting/documents/inv1" && !init?.method ? json({ document, seller: SELLER, impact, ...extra }) : undefined);
  };
  const panel = () => screen.getByTestId("invoice-credit");

  it("shows 'เพิ่มหนี้แล้ว' with what was added — after 'ลดหนี้แล้ว' — and what is owed counts it", async () => {
    withInvoice({ ...INVOICE, creditedSatang: 53500, debitedSatang: 107000, debitedVatSatang: 7000, paidSatang: 200000 }, { credit: { creditNotes: [], refundDueSatang: 0 }, debit: { debitNotes: [NOTE_ROW] } });
    render(<InvoiceDocumentPage />);
    const debited = await screen.findByTestId("invoice-debited");
    expect(debited).toHaveTextContent("1,070.00");
    expect(debited.tagName).toBe("DD");
    expect(debited.previousElementSibling).toHaveTextContent("เพิ่มหนี้แล้ว");
    const credited = screen.getByText("ลดหนี้แล้ว");
    expect(credited.compareDocumentPosition(debited) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // 2,140.00 − 535.00 + 1,070.00 − 2,000.00 = 675.00.
    expect(screen.getByTestId("invoice-owed")).toHaveTextContent("675.00");
  });

  it("with no debit note there is no such row — the invoice is as it was", async () => {
    render(<InvoiceDocumentPage />);
    await screen.findByTestId("invoice-owed");
    expect(screen.queryByTestId("invoice-debited")).not.toBeInTheDocument();
    expect(screen.queryByText("เพิ่มหนี้แล้ว")).not.toBeInTheDocument();
    expect(within(panel()).queryByRole("link", { name: /^ใบเพิ่มหนี้ / })).not.toBeInTheDocument();
  });

  it("an older answer with no `debit` at all still opens — with the button and no list", async () => {
    render(<InvoiceDocumentPage />);
    expect(await screen.findByRole("link", { name: "ออกใบเพิ่มหนี้" })).toHaveAttribute("href", "/accounting/debit-notes/new?invoice=inv1");
  });

  it("lists its debit notes under its credit notes — linked, the amount at the right, a voided one struck through and grey", async () => {
    withInvoice(
      { ...INVOICE, creditedSatang: 107000, debitedSatang: 107000 },
      {
        credit: { creditNotes: [{ id: "cn1", docNo: "CN2026110001", status: "issued", issueDate: "2026-11-19", totalSatang: 107000 }], refundDueSatang: 0 },
        debit: { debitNotes: [NOTE_ROW, { id: "dn2", docNo: "DN2026110002", status: "void", issueDate: "2026-11-20", totalSatang: 5000 }] },
      }
    );
    render(<InvoiceDocumentPage />);
    const link = await screen.findByRole("link", { name: "ใบเพิ่มหนี้ DN2026110001" });
    expect(link).toHaveAttribute("href", "/accounting/debit-notes/dn1");
    expect(link.className).toContain("text-sky-700");
    expect(link.parentElement).toHaveTextContent("1,070.00");
    const voided = screen.getByRole("link", { name: "ใบเพิ่มหนี้ DN2026110002" });
    expect(voided).toHaveAttribute("href", "/accounting/debit-notes/dn2");
    expect(voided.className).toContain("line-through");
    expect(voided.className).toContain("text-gray-400");
    expect(voided.parentElement).toHaveTextContent("50.00");
    // Under the credit note.
    const credit = screen.getByRole("link", { name: "ใบลดหนี้ CN2026110001" });
    expect(credit.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(panel()).toContainElement(link);
  });

  it("offers ออกใบเพิ่มหนี้ on every issued invoice — even one paid in full with nothing credited — in indigo, after ออกใบลดหนี้", async () => {
    withInvoice(INVOICE, { credit: { creditNotes: [], refundDueSatang: 0 } });
    render(<InvoiceDocumentPage />);
    const debit = await screen.findByRole("link", { name: "ออกใบเพิ่มหนี้" });
    expect(debit).toHaveAttribute("href", "/accounting/debit-notes/new?invoice=inv1");
    expect(debit.className).toContain("border-indigo-300");
    expect(debit.className).toContain("text-indigo-800");
    expect(debit.className).toContain("hover:bg-indigo-50");
    expect(debit.className).not.toContain("amber");
    const credit = screen.getByRole("link", { name: "ออกใบลดหนี้" });
    expect(credit.className).toContain("amber");
    expect(credit.compareDocumentPosition(debit) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(panel()).toContainElement(debit);
  });

  it("is offered when nothing is left to credit — a debit note has no upper limit", async () => {
    withInvoice({ ...INVOICE, creditedSatang: 214000 }, { credit: { creditNotes: [], refundDueSatang: 214000 } });
    render(<InvoiceDocumentPage />);
    await screen.findByTestId("invoice-refund-due");
    expect(screen.queryByRole("link", { name: "ออกใบลดหนี้" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "ออกใบเพิ่มหนี้" })).toBeInTheDocument();
  });

  it("is not offered on a voided invoice", async () => {
    withInvoice({ ...INVOICE, status: "void", voidReason: "ออกผิดลูกค้า" });
    render(<InvoiceDocumentPage />);
    await screen.findByText("ใบแจ้งหนี้นี้ถูกยกเลิกแล้ว");
    expect(screen.queryByRole("link", { name: "ออกใบเพิ่มหนี้" })).not.toBeInTheDocument();
  });

  describe("voiding the invoice", () => {
    const BLOCKED_TEXT = "ยกเลิกใบแจ้งหนี้ได้เมื่อไม่มีรายการรับชำระ ใบลดหนี้ ใบเพิ่มหนี้ หรือใบวางบิลที่ยังเปิดอยู่";

    it("is held back while a debit note stands, and says why — in words that name it", async () => {
      withInvoice({ ...INVOICE, debitedSatang: 107000 }, { debit: { debitNotes: [NOTE_ROW] } });
      render(<InvoiceDocumentPage />);
      const why = await screen.findByTestId("invoice-void-blocked");
      expect(why).toHaveTextContent(BLOCKED_TEXT);
      expect(screen.queryByRole("button", { name: "ยกเลิกใบแจ้งหนี้" })).not.toBeInTheDocument();
    });

    it("is not held back by a debit note that was voided", async () => {
      withInvoice(INVOICE, { debit: { debitNotes: [{ ...NOTE_ROW, status: "void" }] } });
      render(<InvoiceDocumentPage />);
      expect(await screen.findByRole("button", { name: "ยกเลิกใบแจ้งหนี้" })).toBeInTheDocument();
      expect(screen.queryByTestId("invoice-void-blocked")).not.toBeInTheDocument();
    });

    it("with no debit note at all it can still be voided, as before", async () => {
      render(<InvoiceDocumentPage />);
      expect(await screen.findByRole("button", { name: "ยกเลิกใบแจ้งหนี้" })).toBeInTheDocument();
    });

    it("the same words come when a credit note holds it back", async () => {
      withInvoice(INVOICE, { credit: { creditNotes: [{ id: "cn1", docNo: "CN2026110001", status: "issued", issueDate: "2026-11-19", totalSatang: 107000 }], refundDueSatang: 0 } });
      render(<InvoiceDocumentPage />);
      expect(await screen.findByTestId("invoice-void-blocked")).toHaveTextContent(BLOCKED_TEXT);
    });
  });

  it("a debit note's link opened as an invoice goes to the debit note's own page", async () => {
    params = { id: "dn1" };
    render(<InvoiceDocumentPage />);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/accounting/debit-notes/dn1"));
  });

  it("deleting an invoice other documents point at says the debit notes are among them", async () => {
    withInvoice(INVOICE, {}, { ...IMPACT, dependentDocs: 1 });
    render(<InvoiceDocumentPage />);
    fireEvent.click(await screen.findByRole("button", { name: "ลบเอกสาร" }));
    expect(screen.getByText("ลบเอกสารนี้ไม่ได้")).toBeInTheDocument();
    expect(screen.getByText(/\(ใบเสร็จ \/ ใบลดหนี้ \/ ใบเพิ่มหนี้\)/)).toBeInTheDocument();
  });
});

// ── Our side's signature picture and date (the owner, 2026-12-16) ──
describeSignatureOnPage({
  name: "one debit note",
  prefix: "debit",
  role: "ผู้อนุมัติ",
  issueDate: "2026-11-19",
  issueDateText: "19/11/2026",
  docPath: "/api/accounting/documents/dn1",
  answer: (change) => ({ ...DN_ANSWER, document: { ...DN, ...change } }),
  voided: { status: "void", voidReason: "ออกผิดใบ", voidedAt: "2026-11-19T05:00:00.000Z" },
  use: (fn) => {
    override = fn;
  },
  calls: (path, method) => calls(path, method),
  open: async () => {
    params = { id: "dn1" };
    render(<DebitNotePage />);
    await screen.findByRole("button", { name: "พิมพ์ / บันทึก PDF" });
  },
});
