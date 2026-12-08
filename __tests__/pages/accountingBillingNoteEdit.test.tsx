/**
 * Editing a billing note (owner, 2026-12-08: "แก้ได้ทุกอย่างจนกว่าจะรับเงิน"), through the real page:
 *  • it opens with the note's own figures — its invoices ticked (the others offered, not ticked),
 *    its credit, ผู้ขาย, date and หมายเหตุ — each invoice of it at what it was billed at;
 *  • saving sends PUT with the same body as making one, plus the page's updatedAt, and returns to the note;
 *  • once money was received: only ผู้ขาย and หมายเหตุ are editable — the rest sits in a disabled fieldset;
 *  • a cancelled note cannot be edited; the server's refusal is shown.
 */
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const router = { push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() };
let params: Record<string, string> = {};
let search = new URLSearchParams();
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => "/accounting/billing-notes/bn1/edit",
  useSearchParams: () => search,
  useParams: () => params,
}));

import EditBillingNotePage from "@/app/accounting/billing-notes/[id]/edit/page";

const SELLER = { name: "บริษัท โปรฟิน แล็บ จำกัด", address: "93 นนทบุรี", taxId: "0107537000114", branchCode: "00000", phone: "", email: "" };
const SETTINGS = { seller: SELLER, sellerVersionId: "v1", vatRate: 7, creditDays: 30, bankAccounts: [] };
const PEOPLE = [{ id: "sp1", name: "Pumin Lomwong" }, { id: "sp2", name: "สมหญิง ขายเก่ง" }];
const COMPANIES = [
  { id: "co1", name: "บริษัท เอ จำกัด", taxId: "0107537000114", branchCode: "00000" },
  { id: "co2", name: "บริษัท บี จำกัด", taxId: "0105551132071", branchCode: "00000" },
];

/**
 * The note: A (1,070.00 billed — 500.00 of it paid directly since) and D (530.00 billed — paid in full directly since),
 * in that order, as it was made; ผู้ขาย สมหญิง, credit 45 days, dated 10 Nov.
 */
const NOTE = {
  note: {
    id: "bn1", docNo: "BN2026110001", status: "issued", issueDate: "2026-11-10", dueDate: "2026-12-25", creditDays: 45, companyId: "co1", customerId: "c1",
    salespersonId: "sp2", buyerName: "บริษัท เอ จำกัด", buyerAddress: "1 ถนนงามวงศ์วาน", buyerTaxId: "0107537000114", buyerBranch: "00000", totalSatang: 160000,
    note: "นัดรับเช็ควันศุกร์", voidReason: null, updatedAt: "2026-11-10T03:00:00.000Z",
  },
  invoices: [{ id: "A", docNo: "INV2026110001", status: "issued" }, { id: "D", docNo: "INV2026100009", status: "issued" }],
  payments: [] as unknown[],
};
/** What the form lists for it: the oldest first. D owes nothing now; B is not on the note. */
const D = { id: "D", docNo: "INV2026100009", issueDate: "2026-10-09", dueDate: "2026-11-08", creditDays: 30, salespersonId: "sp2", totalSatang: 53000, paidSatang: 53000, outstandingSatang: 0, billedOn: [], billedOnThisNoteSatang: 53000 };
const A = { id: "A", docNo: "INV2026110001", issueDate: "2026-11-01", dueDate: "2026-12-01", creditDays: 30, salespersonId: "sp1", totalSatang: 107000, paidSatang: 50000, outstandingSatang: 57000, billedOn: [], billedOnThisNoteSatang: 107000 };
const B = { id: "B", docNo: "INV2026110002", issueDate: "2026-11-05", dueDate: "2026-11-20", creditDays: 15, salespersonId: "sp2", totalSatang: 53500, paidSatang: 0, outstandingSatang: 53500, billedOn: [{ id: "bn0", docNo: "BN2026100003" }] };
const LIST = [D, A, B];
/** Another customer's one open invoice. */
const X = { id: "X", docNo: "INV2026110009", issueDate: "2026-11-09", dueDate: "2026-11-24", creditDays: 15, salespersonId: "sp1", totalSatang: 20000, paidSatang: 0, outstandingSatang: 20000, billedOn: [] };
const LIVE_PAYMENT = { id: "p1", documentId: "A", amountSatang: 50000, voidedAt: null };
const VOIDED_PAYMENT = { id: "p2", documentId: "A", amountSatang: 50000, voidedAt: "2026-11-12T03:00:00.000Z" };

const json = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body });
let override: ((path: string, init?: RequestInit) => unknown) | null;
let fetchMock: ReturnType<typeof vi.fn>;
const calls = (path: string, method = "GET") =>
  fetchMock.mock.calls.filter(([u, i]) => new URL(String(u), "http://localhost").pathname === path && ((i as RequestInit | undefined)?.method ?? "GET") === method);
const bodyOf = (path: string, method: string) => JSON.parse(String((calls(path, method)[0][1] as RequestInit).body));
const NOTE_PATH = "/api/accounting/billing-notes/bn1";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-19T03:00:00Z"));
  override = null;
  params = { id: "bn1" };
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
      case "/api/accounting/billing-notes/open-invoices": return json(url.searchParams.get("companyId") === "co2" ? [X] : LIST);
      case NOTE_PATH: return init?.method === "PUT" ? json({ id: "bn1" }) : json(NOTE);
      case "/api/companies": return json(COMPANIES);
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

const SAVE = "บันทึกการแก้ไข";
const LOCKED_BANNER = "ใบวางบิลนี้มีการรับชำระแล้ว — แก้ได้เฉพาะผู้ขายและหมายเหตุ";
async function opened() {
  render(<EditBillingNotePage />);
  await screen.findByTestId("billing-candidates");
  // The salespeople and companies the form picks from have come.
  await waitFor(() => expect(screen.getByLabelText("ผู้ขาย")).toHaveTextContent("สมหญิง ขายเก่ง"));
}
const field = () => screen.getByLabelText("ผู้ขาย");
async function choose(button: HTMLElement, label: string | RegExp) {
  fireEvent.click(button);
  fireEvent.click(within(document.querySelector("[data-dropdown-panel]") as HTMLElement).getByText(label));
}

describe("the edit page opens with the note's own figures", () => {
  it("is titled with the number, loads the note and the customer's list WITH the note named (so its own invoices are in it)", async () => {
    await opened();
    expect(await screen.findByRole("heading", { level: 1, name: "แก้ไขใบวางบิล BN2026110001" })).toBeInTheDocument();
    expect(calls(NOTE_PATH)).toHaveLength(1);
    const asked = String(calls("/api/accounting/billing-notes/open-invoices")[0][0]);
    expect(asked).toContain("companyId=co1");
    expect(asked).toContain("forNote=bn1");
    expect(screen.queryByText(LOCKED_BANNER)).not.toBeInTheDocument();
  });

  it("ticks only the note's own invoices — the others are offered, not ticked — and the total counts those", async () => {
    await opened();
    expect(screen.getByRole("checkbox", { name: "วางบิล INV2026110001" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "วางบิล INV2026100009" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "วางบิล INV2026110002" })).not.toBeChecked();
    // 530.00 + 1,070.00
    expect(screen.getByTestId("billing-total")).toHaveTextContent("รวม 2 ใบ · 1,600.00 บาท");
    fireEvent.click(screen.getByRole("checkbox", { name: "วางบิล INV2026110002" }));
    expect(screen.getByTestId("billing-total")).toHaveTextContent("รวม 3 ใบ · 2,135.00 บาท");
  });

  it("shows each of the note's invoices at what it stays billed at — one that owes nothing now says it may stay", async () => {
    await opened();
    const rows = within(screen.getByTestId("billing-candidates")).getAllByRole("listitem");
    // Oldest first: D, A, B.
    expect(rows.map((r) => r.textContent)).toEqual([
      expect.stringContaining("INV2026100009"),
      expect.stringContaining("INV2026110001"),
      expect.stringContaining("INV2026110002"),
    ]);
    // D: 530.00 billed, nothing owing now.
    expect(within(rows[0]).getByText("530.00")).toBeInTheDocument();
    expect(within(rows[0]).getByText("ชำระครบแล้ว — คงไว้ในใบวางบิลได้")).toBeInTheDocument();
    // A: still billed at 1,070.00 although only 570.00 is owing now.
    expect(within(rows[1]).getByText("1,070.00")).toBeInTheDocument();
    expect(within(rows[1]).queryByText(/ชำระครบแล้ว/)).not.toBeInTheDocument();
    // B: not on the note — what it owes, and the other note it is on.
    expect(within(rows[2]).getByText("535.00")).toBeInTheDocument();
    expect(within(rows[2]).getByText(/อยู่ในใบวางบิล BN2026100003 แล้ว/)).toBeInTheDocument();
  });

  it("starts the credit, ผู้ขาย, date and หมายเหตุ from the note — the credit as if typed, the ผู้ขาย as if chosen (not following the ticks)", async () => {
    await opened();
    // The invoices ticked would say 30 days and สมหญิง's… A's Pumin: the note's own choice stands.
    expect(screen.getByLabelText("เครดิต (วัน)")).toHaveValue("45");
    // 10 Nov 2026 + 45 days
    expect(screen.getByTestId("billing-due")).toHaveTextContent("ครบกำหนด 25/12/2026");
    expect(field()).toHaveTextContent("สมหญิง ขายเก่ง");
    expect(screen.getByLabelText("วันที่วางบิล")).toHaveValue("2026-11-10");
    expect(screen.getByLabelText("หมายเหตุ (พิมพ์ในใบวางบิล)")).toHaveValue("นัดรับเช็ควันศุกร์");
    // Ticking another invoice does not move them.
    fireEvent.click(screen.getByRole("checkbox", { name: "วางบิล INV2026110001" }));
    expect(screen.getByLabelText("เครดิต (วัน)")).toHaveValue("45");
    expect(field()).toHaveTextContent("สมหญิง ขายเก่ง");
  });

  it("the number is said not to change; the way back leads to the note", async () => {
    await opened();
    const said = screen.getByText(/เลขที่ไม่เปลี่ยน/);
    expect(said).toHaveTextContent("BN2026110001");
    expect(screen.getByRole("link", { name: "ยกเลิก" })).toHaveAttribute("href", "/accounting/billing-notes/bn1");
    expect(screen.queryByRole("button", { name: "ออกใบวางบิล" })).not.toBeInTheDocument();
  });
});

describe("saving", () => {
  it("sends PUT with the same body as making one plus the page's updatedAt — the note's own invoice ORDER kept when the same invoices stay — and returns to the note", async () => {
    await opened();
    fireEvent.click(screen.getByRole("button", { name: SAVE }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/accounting/billing-notes/bn1"));
    expect(bodyOf(NOTE_PATH, "PUT")).toEqual({
      companyId: "co1", buyerName: "", invoiceIds: ["A", "D"], issueDate: "2026-11-10", creditDays: 45, note: "นัดรับเช็ควันศุกร์", salespersonId: "sp2",
      expectedUpdatedAt: "2026-11-10T03:00:00.000Z",
    });
    expect(calls("/api/accounting/billing-notes", "POST")).toHaveLength(0);
  });

  it("what was changed goes: another invoice ticked (the list's order, oldest first), the date, the credit, the ผู้ขาย and the text", async () => {
    await opened();
    fireEvent.click(screen.getByRole("checkbox", { name: "วางบิล INV2026110002" }));
    fireEvent.change(screen.getByLabelText("วันที่วางบิล"), { target: { value: "2026-11-25" } });
    fireEvent.change(screen.getByLabelText("เครดิต (วัน)"), { target: { value: "60" } });
    await choose(field(), "Pumin Lomwong");
    fireEvent.change(screen.getByLabelText("หมายเหตุ (พิมพ์ในใบวางบิล)"), { target: { value: "  เลื่อนนัด  " } });
    fireEvent.click(screen.getByRole("button", { name: SAVE }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/accounting/billing-notes/bn1"));
    expect(bodyOf(NOTE_PATH, "PUT")).toEqual({
      companyId: "co1", buyerName: "", invoiceIds: ["D", "A", "B"], issueDate: "2026-11-25", creditDays: 60, note: "เลื่อนนัด", salespersonId: "sp1",
      expectedUpdatedAt: "2026-11-10T03:00:00.000Z",
    });
  });

  it("an invoice taken off goes from the body; nothing ticked is refused with nothing sent; a credit that is not 0–365 days too", async () => {
    await opened();
    fireEvent.click(screen.getByRole("checkbox", { name: "วางบิล INV2026110001" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "วางบิล INV2026100009" }));
    fireEvent.click(screen.getByRole("button", { name: SAVE }));
    expect(await screen.findByText("กรุณาเลือกใบแจ้งหนี้อย่างน้อย 1 ใบ")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox", { name: "วางบิล INV2026110001" }));
    fireEvent.change(screen.getByLabelText("เครดิต (วัน)"), { target: { value: "366" } });
    fireEvent.click(screen.getByRole("button", { name: SAVE }));
    expect(await screen.findByText("เครดิตต้องอยู่ระหว่าง 0–365 วัน")).toBeInTheDocument();
    expect(calls(NOTE_PATH, "PUT")).toHaveLength(0);
    fireEvent.change(screen.getByLabelText("เครดิต (วัน)"), { target: { value: "45" } });
    fireEvent.click(screen.getByRole("button", { name: SAVE }));
    await waitFor(() => expect(router.replace).toHaveBeenCalled());
    expect(bodyOf(NOTE_PATH, "PUT")).toMatchObject({ invoiceIds: ["A"] });
  });

  it("says why when the server refuses (the note changed since, or money came in), keeps what was typed, and stays", async () => {
    override = (path, init) => (path === NOTE_PATH && init?.method === "PUT" ? json({ error: "ใบวางบิลนี้ถูกแก้ไขไปแล้ว — กรุณาเปิดหน้านี้ใหม่" }, 409) : undefined);
    await opened();
    fireEvent.change(screen.getByLabelText("หมายเหตุ (พิมพ์ในใบวางบิล)"), { target: { value: "ใหม่" } });
    fireEvent.click(screen.getByRole("button", { name: SAVE }));
    expect(await screen.findByRole("alert")).toHaveTextContent("ใบวางบิลนี้ถูกแก้ไขไปแล้ว — กรุณาเปิดหน้านี้ใหม่");
    expect(router.replace).not.toHaveBeenCalled();
    expect(screen.getByLabelText("หมายเหตุ (พิมพ์ในใบวางบิล)")).toHaveValue("ใหม่");
    // The button is back, to try again.
    expect(screen.getByRole("button", { name: SAVE })).toBeEnabled();
  });

  it("says so when the connection fails", async () => {
    override = (path, init) => {
      if (path === NOTE_PATH && init?.method === "PUT") throw new TypeError("network");
      return undefined;
    };
    await opened();
    fireEvent.click(screen.getByRole("button", { name: SAVE }));
    expect(await screen.findByRole("alert")).toHaveTextContent("บันทึกการแก้ไขไม่สำเร็จ ตรวจสอบการเชื่อมต่อแล้วลองใหม่");
  });
});

describe("changing the customer", () => {
  it("lists the new customer's invoices — all ticked, as when making one — with the credit and ผู้ขาย following them again; the note is still named", async () => {
    await opened();
    await waitFor(() => expect(screen.getByLabelText("บริษัทลูกค้า")).toHaveTextContent("บริษัท เอ จำกัด"));
    await choose(screen.getByLabelText("บริษัทลูกค้า"), "บริษัท บี จำกัด");
    await waitFor(() => expect(screen.getByTestId("billing-total")).toHaveTextContent("รวม 1 ใบ · 200.00 บาท"));
    const asked = calls("/api/accounting/billing-notes/open-invoices").map(([u]) => String(u));
    expect(asked.at(-1)).toContain("companyId=co2");
    expect(asked.at(-1)).toContain("forNote=bn1");
    expect(screen.getByRole("checkbox", { name: "วางบิล INV2026110009" })).toBeChecked();
    expect(screen.getByLabelText("เครดิต (วัน)")).toHaveValue("15");
    expect(field()).toHaveTextContent("Pumin Lomwong");
    fireEvent.click(screen.getByRole("button", { name: SAVE }));
    await waitFor(() => expect(router.replace).toHaveBeenCalled());
    expect(bodyOf(NOTE_PATH, "PUT")).toMatchObject({ companyId: "co2", invoiceIds: ["X"], creditDays: 15, salespersonId: "sp1" });
  });

  it("back to the note's own customer: its own invoices ticked, its own credit and ผู้ขาย again", async () => {
    await opened();
    await waitFor(() => expect(screen.getByLabelText("บริษัทลูกค้า")).toHaveTextContent("บริษัท เอ จำกัด"));
    await choose(screen.getByLabelText("บริษัทลูกค้า"), "บริษัท บี จำกัด");
    await waitFor(() => expect(screen.getByTestId("billing-total")).toHaveTextContent("รวม 1 ใบ · 200.00 บาท"));
    await choose(screen.getByLabelText("บริษัทลูกค้า"), "บริษัท เอ จำกัด");
    await waitFor(() => expect(screen.getByTestId("billing-total")).toHaveTextContent("รวม 2 ใบ · 1,600.00 บาท"));
    expect(screen.getByRole("checkbox", { name: "วางบิล INV2026110002" })).not.toBeChecked();
    expect(screen.getByLabelText("เครดิต (วัน)")).toHaveValue("45");
    expect(field()).toHaveTextContent("สมหญิง ขายเก่ง");
  });
});

describe("once money was received against the note", () => {
  const lockedNote = (payments: unknown[] = [LIVE_PAYMENT]) => {
    override = (path, init) => (path === NOTE_PATH && (init?.method ?? "GET") === "GET" ? json({ ...NOTE, payments }) : undefined);
  };

  it("says only ผู้ขาย and หมายเหตุ can change, and the rest — customer, invoices, date, credit — is disabled", async () => {
    lockedNote();
    await opened();
    expect(screen.getByText(LOCKED_BANNER)).toBeInTheDocument();
    expect(screen.getByLabelText("บริษัทลูกค้า")).toBeDisabled();
    for (const name of ["วางบิล INV2026110001", "วางบิล INV2026100009", "วางบิล INV2026110002"]) expect(screen.getByRole("checkbox", { name })).toBeDisabled();
    // Two of the three are ticked: the button offers เลือกทั้งหมด — disabled too.
    expect(screen.getByRole("button", { name: "เลือกทั้งหมด" })).toBeDisabled();
    expect(screen.getByLabelText("วันที่วางบิล")).toBeDisabled();
    expect(screen.getByLabelText("เครดิต (วัน)")).toBeDisabled();
    // Inside a disabled fieldset — that is what disables them (the dropdown has no disabled prop of its own).
    expect(screen.getByLabelText("เครดิต (วัน)").closest("fieldset")).toBeDisabled();
    expect(screen.getByLabelText("บริษัทลูกค้า").closest("fieldset")).toBeDisabled();
    // These two stay open.
    expect(field().closest("fieldset[disabled]")).toBeNull();
    expect(screen.getByLabelText("หมายเหตุ (พิมพ์ในใบวางบิล)")).toBeEnabled();
    expect(screen.getByLabelText("หมายเหตุ (พิมพ์ในใบวางบิล)").closest("fieldset[disabled]")).toBeNull();
  });

  it("a note whose only payment was voided is not locked", async () => {
    lockedNote([VOIDED_PAYMENT]);
    await opened();
    expect(screen.queryByText(LOCKED_BANNER)).not.toBeInTheDocument();
    expect(screen.getByLabelText("เครดิต (วัน)")).toBeEnabled();
    expect(screen.getByRole("checkbox", { name: "วางบิล INV2026110002" })).toBeEnabled();
  });

  it("saves the ผู้ขาย and the text — everything else sent exactly as the note has it", async () => {
    lockedNote();
    await opened();
    await choose(field(), "Pumin Lomwong");
    fireEvent.change(screen.getByLabelText("หมายเหตุ (พิมพ์ในใบวางบิล)"), { target: { value: "รับเช็คแล้ว" } });
    fireEvent.click(screen.getByRole("button", { name: SAVE }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/accounting/billing-notes/bn1"));
    expect(bodyOf(NOTE_PATH, "PUT")).toEqual({
      companyId: "co1", buyerName: "", invoiceIds: ["A", "D"], issueDate: "2026-11-10", creditDays: 45, note: "รับเช็คแล้ว", salespersonId: "sp1",
      expectedUpdatedAt: "2026-11-10T03:00:00.000Z",
    });
  });

  it("the invoices sent are the note's own, even when the list no longer offers one of them (cancelled since) — the server would take a different set for an edit it refuses", async () => {
    override = (path, init) => {
      if (path === NOTE_PATH && (init?.method ?? "GET") === "GET") return json({ ...NOTE, payments: [LIVE_PAYMENT] });
      if (path === "/api/accounting/billing-notes/open-invoices") return json([A, B]);
      return undefined;
    };
    await opened();
    fireEvent.change(screen.getByLabelText("หมายเหตุ (พิมพ์ในใบวางบิล)"), { target: { value: "ใหม่" } });
    fireEvent.click(screen.getByRole("button", { name: SAVE }));
    await waitFor(() => expect(router.replace).toHaveBeenCalled());
    expect(bodyOf(NOTE_PATH, "PUT")).toMatchObject({ invoiceIds: ["A", "D"], note: "ใหม่" });
  });
});

describe("a note that cannot be edited, or not loaded", () => {
  it("a cancelled note says so, with the way back — no form, no list read", async () => {
    override = (path, init) =>
      path === NOTE_PATH && (init?.method ?? "GET") === "GET" ? json({ ...NOTE, note: { ...NOTE.note, status: "void", voidReason: "ผิด" } }) : undefined;
    render(<EditBillingNotePage />);
    expect(await screen.findByText("ใบวางบิลนี้ถูกยกเลิกแล้ว — แก้ไขไม่ได้")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /กลับไปใบวางบิล/ })).toHaveAttribute("href", "/accounting/billing-notes/bn1");
    expect(screen.queryByRole("button", { name: SAVE })).not.toBeInTheDocument();
    expect(calls("/api/accounting/billing-notes/open-invoices")).toHaveLength(0);
  });

  it("a note that is not there, or an answer that is not a note: the error, with ลองใหม่ — which reads it again", async () => {
    let first = true;
    override = (path, init) => {
      if (path === NOTE_PATH && (init?.method ?? "GET") === "GET") {
        if (first) {
          first = false;
          return json({ error: "ไม่พบใบวางบิลนี้" }, 404);
        }
        return json(NOTE);
      }
      return undefined;
    };
    render(<EditBillingNotePage />);
    expect(await screen.findByRole("alert")).toHaveTextContent("ไม่พบใบวางบิลนี้");
    fireEvent.click(screen.getByRole("button", { name: "ลองใหม่" }));
    await screen.findByTestId("billing-candidates");
    expect(calls(NOTE_PATH)).toHaveLength(2);
  });

  it("an answer that is not a billing note says it could not load, instead of breaking", async () => {
    override = (path) => (path === NOTE_PATH ? json({ note: { id: "bn1" } }) : undefined);
    render(<EditBillingNotePage />);
    expect(await screen.findByText("โหลดใบวางบิลไม่สำเร็จ")).toBeInTheDocument();
  });

  it("shows a spinner while the note loads — no form yet", async () => {
    override = (path, init) => (path === NOTE_PATH && (init?.method ?? "GET") === "GET" ? new Promise(() => {}) : undefined);
    render(<EditBillingNotePage />);
    // The note is asked for only once the module's gate has let the page in: the spinner is then the page's own.
    await waitFor(() => expect(calls(NOTE_PATH)).toHaveLength(1));
    expect(document.querySelector("main svg.animate-spin")).not.toBeNull();
    expect(screen.queryByTestId("billing-candidates")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: SAVE })).not.toBeInTheDocument();
  });
});
