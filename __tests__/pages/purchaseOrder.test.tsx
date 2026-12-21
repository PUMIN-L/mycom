/**
 * /purchase-order — the page, and the paper it prints (step D.2: the page hands its form to `PurchaseOrderPaper`, drawn on the shared
 * SheetPaper like the quotation and the job sheet, in place of its own hand-made sheet; the approver is picked from the salespeople).
 *
 * What the PAPER prints is guarded in purchaseOrderPaper.test.tsx (the component) and lib/poPaper.test.ts (the parts); the approver's rules in
 * lib/poApprover.test.ts. Here: what the PAGE does around the paper —
 *   • the paper follows the form, and is the print root;
 *   • our address and phone come from the company profile (with a fallback);
 *   • BOTH buttons that put the paper on paper (⬇️ ดาวน์โหลด PDF and 🖨️ พิมพ์) SAVE FIRST, through one gate, and a save that does not land makes
 *     no PDF and opens no print dialog;
 *   • the optional e-mail of the supplier's contact, and the ผู้อนุมัติ picker (a new PO starts with nobody — เซ็นมือ — unless a default approver is
 *     set, which is guarded in purchaseOrderJump.test.tsx).
 *
 * Step P.2 (purchaseOrderJump.test.tsx) made a save, a print and a PDF ASK first when something is missing, and HOLD BACK when the supplier's name or
 * the items are missing. So the tests here that save a PO fill it completely first (`completePo`) — they test what they always tested, not that.
 *
 * Step P.4: the list of saved POs left this page for /purchase-order/saved (pages/purchaseOrderSaved.test.tsx). Here: the toolbar button that leads
 * there, and that the old list under the paper — and the call that fed it — are gone.
 */
import { render, screen, fireEvent, waitFor, act, within, configure } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const pushMock = vi.fn();
const replaceMock = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock, replace: replaceMock, prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/purchase-order",
  useSearchParams: () => new URLSearchParams(),
}));

let auth = { isLoggedIn: true, isLoading: false };
vi.mock("@/app/context/AuthContext", () => ({
  useAuth: () => auth,
}));

/** What happened, in order: "post" for a new PO that reached the server, "supersede" for a replacement, "pdf" for paperToPdf, "save:<file>" for
 *  pdf.save and "print" for window.print(). */
const events = vi.hoisted(() => [] as string[]);
/** What paperToPdf was handed, looked at the moment it was called. */
const pdf = vi.hoisted(() => ({
  papers: [] as { testId: string | null; docNo: string }[],
  fail: false,
}));
vi.mock("@/app/quotation/paperPdf", () => ({
  paperToPdf: async (paper: HTMLElement) => {
    events.push("pdf");
    const dt = [...paper.querySelectorAll('[data-testid="po-copy-original"] dl.bn-details dt')].find((el) => el.textContent === "เลขที่");
    pdf.papers.push({ testId: paper.getAttribute("data-testid"), docNo: dt?.nextElementSibling?.textContent ?? "" });
    if (pdf.fail) throw new Error("the PDF could not be made");
    return { save: (name: string) => events.push(`save:${name}`) };
  },
}));

import PurchaseOrderPage from "@/app/purchase-order/page";
import { COMPANY } from "@/app/quotation/quoteCompany";
import { formatTaxId } from "@/app/lib/thaiTaxId";

// Under the full parallel run with coverage (the pre-push hook) a starved
// worker has missed testing-library's 1 s default wait, e.g. for a save that
// is still running. No test in this file waits for something to NOT appear
// through `waitFor`, so a longer ceiling costs the passing tests nothing. The
// test's own limit is raised with it: a test that chains several 5 s waits
// can outlast even the project's 15 s default.
configure({ asyncUtilTimeout: 5_000 });
vi.setConfig({ testTimeout: 30_000 });

const SIG_A = "https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/signatures/aaa111.png";
const SIG_B = "https://res.cloudinary.com/demo/image/upload/v2/samples/mycom/signatures/bbb222.png";

const SUPPLIERS = [
  { id: "s1", companyName: "บริษัท ก จำกัด", contactName: "คุณสมชาย", phone: "020000000", address: "ที่อยู่ ก", taxId: "0105500000000", createdAt: "2026-01-01" },
];

/** The salespeople the picker offers: two with a picture of ours, one without. */
const SALESPEOPLE = [
  { id: "p1", name: "คุณวิชัย ยอดขาย", signatureUrl: SIG_A },
  { id: "p2", name: "คุณสมศรี อนุมัติ", signatureUrl: SIG_B },
  { id: "p3", name: "คุณมานะ ไม่มีลายเซ็น", signatureUrl: null },
];

const PROFILE_FROM_SETTINGS = { phone: "062-000-0000", addressDisplay: "ที่อยู่จากการตั้งค่า" };
/** What the page prints until the company profile arrives, or when it cannot (the job-sheet page's fallback). */
const FALLBACK_ADDRESS = "93 ซอยงามวงศ์วาน 6 แยก 19 ถนนงามวงศ์วาน";
const FALLBACK_PHONE = "062-012-9895";

interface RouteOptions {
  supplierList?: unknown[];
  poById?: Record<string, unknown>;
  createResponses?: Array<{ status: number; body: unknown }>;
  cancelResponses?: Array<{ status: number; body: unknown }>;
  supersedeResponses?: Array<{ status: number; body: unknown }>;
  /** GET /api/salespeople: the list, or "fail" (an error answer), or "throw" (no connection). */
  salespeople?: unknown[] | "fail" | "throw";
  /** GET /api/settings/company-profile: the profile, or "fail" / "throw". */
  companyProfile?: Record<string, unknown> | "fail" | "throw";
  /** GET /api/salespeople/default-approver: the answer's body (no default set, unless given). */
  defaultApprover?: unknown;
  /** The numbers the ledger holds (read at each request, so a test may add one after the page has minted its own). */
  usedDocNos?: string[];
}

function stubFetch({
  supplierList = SUPPLIERS,
  poById = {},
  createResponses = [{ status: 200, body: { id: "created" } }],
  cancelResponses = [{ status: 200, body: { success: true } }],
  supersedeResponses = [{ status: 200, body: { id: "new-po" } }],
  salespeople = SALESPEOPLE,
  companyProfile = PROFILE_FROM_SETTINGS,
  defaultApprover = { salespersonId: null },
  usedDocNos = [],
}: RouteOptions = {}) {
  const createCalls: unknown[] = [];
  const supersedeCalls: { oldId: string; body: unknown }[] = [];
  const cancelCalls: string[] = [];

  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);

    if (url.startsWith("/api/suppliers")) {
      return { ok: true, status: 200, json: async () => supplierList } as unknown as Response;
    }
    if (url === "/api/salespeople") {
      if (salespeople === "throw") throw new Error("offline");
      if (salespeople === "fail") return { ok: false, status: 500, json: async () => ({ error: "x" }) } as unknown as Response;
      return { ok: true, status: 200, json: async () => salespeople } as unknown as Response;
    }
    if (url === "/api/salespeople/default-approver") {
      return { ok: true, status: 200, json: async () => defaultApprover } as unknown as Response;
    }
    if (url === "/api/settings/company-profile") {
      if (companyProfile === "throw") throw new Error("offline");
      if (companyProfile === "fail") return { ok: false, status: 500, json: async () => ({ error: "x" }) } as unknown as Response;
      return { ok: true, status: 200, json: async () => companyProfile } as unknown as Response;
    }
    if (url.startsWith("/api/purchase-orders/docnos")) {
      return { ok: true, status: 200, json: async () => usedDocNos.map((docNo) => ({ docNo })) } as unknown as Response;
    }
    const cancelMatch = url.match(/^\/api\/purchase-orders\/([^/]+)\/cancel$/);
    if (cancelMatch && init?.method === "POST") {
      cancelCalls.push(cancelMatch[1]);
      const next = cancelResponses.shift() ?? { status: 200, body: { success: true } };
      return { ok: next.status < 300, status: next.status, json: async () => next.body } as unknown as Response;
    }
    const supersedeMatch = url.match(/^\/api\/purchase-orders\/([^/]+)\/supersede$/);
    if (supersedeMatch && init?.method === "POST") {
      events.push("supersede");
      supersedeCalls.push({ oldId: supersedeMatch[1], body: JSON.parse(String(init.body)) });
      const next = supersedeResponses.shift() ?? { status: 200, body: { id: "new-po" } };
      return { ok: next.status < 300, status: next.status, json: async () => next.body } as unknown as Response;
    }
    const oneMatch = url.match(/^\/api\/purchase-orders\/([^/]+)$/);
    if (oneMatch && (!init || !init.method || init.method === "GET")) {
      const rec = poById[oneMatch[1]];
      return rec
        ? ({ ok: true, status: 200, json: async () => rec } as unknown as Response)
        : ({ ok: false, status: 404, json: async () => ({ error: "ไม่พบใบสั่งซื้อ" }) } as unknown as Response);
    }
    if (url === "/api/purchase-orders" && init?.method === "POST") {
      events.push("post");
      createCalls.push(JSON.parse(String(init.body)));
      const next = createResponses.shift() ?? { status: 200, body: { id: "created" } };
      return { ok: next.status < 300, status: next.status, json: async () => next.body } as unknown as Response;
    }
    // GET /api/purchase-orders (the list of saved POs) is not asked for on this page any more (step P.4) — it falls through to this empty answer, and a test
    // looks at the calls to be sure it is not made.
    return { ok: true, status: 200, json: async () => [] } as unknown as Response;
  });
  vi.stubGlobal("fetch", fetchMock);
  return { fetchMock, createCalls, supersedeCalls, cancelCalls };
}

// ── The paper, read off the page ─────────────────────────────────────────────

const paperEl = () => document.querySelector<HTMLElement>('[data-testid="po-paper"]')!;
/** The real sheet (the hidden measuring copy has no test ids). In jsdom nothing is measured, so there is exactly one. */
const sheetEl = () => document.querySelector<HTMLElement>('[data-testid="po-copy-original"] [data-testid="po-sheet"]')!;
/** The value cell of a row of the ruled box under the title, found by its label. */
const detailValue = (label: string) => {
  const dt = [...sheetEl().querySelectorAll("dl.bn-details dt")].find((el) => el.textContent === label);
  return dt!.nextElementSibling as HTMLElement;
};
/** The rows under the box (the supplier's contact, phone and e-mail) as [label, value]. */
const afterRows = () =>
  [...sheetEl().querySelectorAll("dl.bn-details-after dt")].map((dt) => [dt.textContent, dt.nextElementSibling?.textContent ?? ""]);
/** The value of one of those rows, or undefined when the row is not there. */
const afterValue = (label: string) => afterRows().find(([l]) => l === label)?.[1];
/** The approver's picture over the ผู้อนุมัติ line. */
const approverPicture = () => document.querySelector<HTMLImageElement>('[data-testid="po-signatures"] img[data-bn-signature]');
/** A literal string as a regex — a toast carries an icon beside its message, so its text is found by a match on part of it. */
const literal = (text: string) => new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
/** The text of the paper with every blank taken out: the paper puts a space between an address's words, so a fixed address is looked for without them. */
const compact = (text: string | null) => (text ?? "").replace(/\s+/g, "");
const poDocNo = () => detailValue("เลขที่").textContent ?? "";

const downloadButton = () => screen.getByRole("button", { name: /ดาวน์โหลด PDF|กำลังสร้าง/ }) as HTMLButtonElement;
const printButton = () => screen.getByRole("button", { name: /พิมพ์|กำลังเตรียมพิมพ์/ }) as HTMLButtonElement;

/** Give the page's own paints (two animation frames) and timers room to run. */
const settle = (ms = 100) => new Promise((r) => setTimeout(r, ms));

/** The font is still loading — so `prepareForPrint` has to WAIT for it, which is what lets a test see the order of the page's steps. */
function holdFont() {
  let loaded!: () => void;
  const ready = new Promise<void>((r) => {
    loaded = r;
  });
  const fonts = { status: "loading", ready };
  Object.defineProperty(document, "fonts", { configurable: true, value: fonts });
  return {
    load() {
      fonts.status = "loaded";
      loaded();
    },
  };
}

/** A fresh PO, ready: the number minted and the form on screen. Answers the number. */
async function freshPo(): Promise<string> {
  const docNoBox = (await screen.findByLabelText("เลขที่ใบสั่งซื้อ")) as HTMLInputElement;
  await waitFor(() => expect(docNoBox.value).toMatch(/^PO\d{6}-\d{2}$/));
  return docNoBox.value;
}

/** The ผู้อนุมัติ picker's closed button. */
const approverButton = () => document.getElementById("po-approver") as HTMLButtonElement | null;
/** Open the picker and click the row with this label (waits for the row — the salespeople may still be on their way). */
async function pickApprover(label: string) {
  fireEvent.click(approverButton()!);
  const panel = document.querySelector<HTMLElement>("[data-dropdown-panel]")!;
  fireEvent.click(await within(panel).findByText(label));
}
/** Fill the one item row so a fresh PO can be saved with a real item. */
function fillItem() {
  fireEvent.change(screen.getByLabelText("ชื่อรายการ 1"), { target: { value: "น็อตหกเหลี่ยม" } });
  fireEvent.change(screen.getByLabelText("จำนวน 1"), { target: { value: "10" } });
  fireEvent.change(screen.getByLabelText("ราคาต่อหน่วย 1"), { target: { value: "5" } });
}

/** Fill in every box the missing-list asks about that is still empty — the supplier's name, contact, phone, address and tax id (a supplier picked from the
 *  list has them already), the date wanted, the buyer, an item (its name, quantity and price), both terms and the approver's date — so a save, a print
 *  or a PDF asks nothing (step P.2) and these tests can go on to what they are about. Whatever a test has typed or picked is left as it is. */
function completePo() {
  const fillIfEmpty = (id: string, value: string) => {
    const el = document.getElementById(id) as HTMLInputElement | HTMLTextAreaElement | null;
    if (!el) throw new Error(`no box ${id} on the page`);
    if (el.value.trim() === "") fireEvent.change(el, { target: { value } });
  };
  fillIfEmpty("po-supplier-company", "บริษัท ทดสอบ จำกัด");
  fillIfEmpty("po-supplier-contact", "สมใจ");
  fillIfEmpty("po-supplier-phone", "0812345678");
  fillIfEmpty("po-supplier-address", "1 ถนนทดสอบ");
  fillIfEmpty("po-supplier-tax-id", "0105500000000");
  fillIfEmpty("po-delivery-date", "2026-12-30");
  fillIfEmpty("po-issued-by", "คุณวิชัย");
  fillIfEmpty("po-payment-terms", "เครดิต 30 วัน");
  fillIfEmpty("po-delivery-terms", "ส่งภายใน 7 วัน");
  fillIfEmpty("po-approved-date", "2026-12-17");
  if ((screen.getByLabelText("ชื่อรายการ 1") as HTMLInputElement).value.trim() === "") fillItem();
}

const PAGE_TITLE = "ใบสั่งซื้อ | Profin Lab";
/** document.title at the moment window.print() was called, one per call. */
let titleAtPrint: string[] = [];
let printSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  auth = { isLoggedIn: true, isLoading: false };
  events.length = 0;
  pdf.papers.length = 0;
  pdf.fail = false;
  titleAtPrint = [];
  document.title = PAGE_TITLE;
  // jsdom's window.print is a "not implemented" stub.
  printSpy = vi.spyOn(window, "print").mockImplementation(() => {
    events.push("print");
    titleAtPrint.push(document.title);
  });
});

afterEach(() => {
  printSpy.mockRestore();
  delete (document as unknown as { fonts?: unknown }).fonts;
  document.title = "";
  window.history.pushState({}, "", "/purchase-order");
  vi.unstubAllGlobals();
});

describe("/purchase-order — a fresh visit", () => {
  it("mints a PO number and shows an empty item row ready to fill", async () => {
    stubFetch();
    render(<PurchaseOrderPage />);
    const docNoInput = await screen.findByLabelText("เลขที่ใบสั่งซื้อ");
    await waitFor(() => expect((docNoInput as HTMLInputElement).value).toMatch(/^PO\d{6}-\d{2}$/));
    expect(screen.getByText("+ เพิ่มรายการ")).toBeInTheDocument();
  });

  it("creates a purchase order on save", async () => {
    const { createCalls } = stubFetch();
    render(<PurchaseOrderPage />);
    await screen.findByLabelText("เลขที่ใบสั่งซื้อ");

    fireEvent.change(screen.getByLabelText("ชื่อบริษัทซัพพลายเออร์"), {
      target: { value: "บริษัท ทดสอบ จำกัด" },
    });
    completePo();

    fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));

    await waitFor(() => expect(createCalls).toHaveLength(1));
    const saved = createCalls[0] as { data: { supplierCompany: string; items: unknown[]; totalsVersion?: number } };
    expect(saved.data.supplierCompany).toBe("บริษัท ทดสอบ จำกัด");
    expect(saved.data.items).toHaveLength(1);
    // A PO issued now is computed with the current arithmetic (lib/quotationTotals.ts).
    expect(saved.data.totalsVersion).toBe(2);
  });

  // The list of saved POs (search, status, dates, delete) moved to /purchase-order/saved in step P.4 — its tests are pages/purchaseOrderSaved.test.tsx.
  it("has no list of saved POs under the paper any more — and never asks the server for one", async () => {
    const { fetchMock } = stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();
    await settle();
    expect(screen.queryByText("📋 ใบสั่งซื้อล่าสุด")).not.toBeInTheDocument();
    expect(screen.queryByPlaceholderText("🔍 ค้นหาเลขที่/ผู้ขาย...")).not.toBeInTheDocument();
    expect(screen.queryByText("ยังไม่มีใบสั่งซื้อที่บันทึกไว้")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^ลบใบสั่งซื้อ/ })).not.toBeInTheDocument();
    // GET /api/purchase-orders is the saved page's call now: the builder asks only for the number ledger (`/docnos`) and the like.
    const listCalls = fetchMock.mock.calls.filter(([url, init]) => String(url) === "/api/purchase-orders" && !(init as RequestInit | undefined)?.method);
    expect(listCalls).toEqual([]);
  });

  it("saving does not reload that list either — it is not on this page", async () => {
    const { fetchMock, createCalls } = stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();
    completePo();
    fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
    await waitFor(() => expect(createCalls).toHaveLength(1));
    await settle();
    const listCalls = fetchMock.mock.calls.filter(([url, init]) => String(url) === "/api/purchase-orders" && !(init as RequestInit | undefined)?.method);
    expect(listCalls).toEqual([]);
  });

  it("📄 ใบสั่งซื้อที่บันทึกไว้ in the toolbar leads to /purchase-order/saved — before + สร้างใบใหม่, in the secondary style", async () => {
    stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();
    const saved = screen.getByRole("button", { name: "📄 ใบสั่งซื้อที่บันทึกไว้" });
    const create = screen.getByRole("button", { name: "+ สร้างใบใหม่" });
    // The order of the toolbar: the list first, then a new PO.
    expect(saved.compareDocumentPosition(create) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(saved.className).toContain("bg-white");
    expect(saved.className).toContain("border-gray-200");
    expect(saved.className).not.toContain("bg-orange-500");

    expect(pushMock).not.toHaveBeenCalled();
    fireEvent.click(saved);
    expect(pushMock).toHaveBeenCalledTimes(1);
    expect(pushMock).toHaveBeenCalledWith("/purchase-order/saved");
  });

  it("picking a supplier from the dropdown fills the address and tax id", async () => {
    stubFetch();
    render(<PurchaseOrderPage />);
    await screen.findByLabelText("เลขที่ใบสั่งซื้อ");

    fireEvent.click(screen.getByText("ค้นหาซัพพลายเออร์..."));
    fireEvent.click(await screen.findByText("บริษัท ก จำกัด"));

    await waitFor(() =>
      expect((screen.getByLabelText("ชื่อบริษัทซัพพลายเออร์") as HTMLInputElement).value).toBe(
        "บริษัท ก จำกัด"
      )
    );
    expect(screen.getByDisplayValue("0105500000000")).toBeInTheDocument();
  });

  it("uses no native <select> anywhere on the page (AGENTS.md) — the approver's picker is a SearchableDropdown", async () => {
    stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();
    expect(document.querySelectorAll("select").length).toBe(0);
    expect(approverButton()).not.toBeNull();
  });
});

// ── The paper on the page ────────────────────────────────────────────────────

describe("the paper on the page (step D.2)", () => {
  it("is the new paper — PurchaseOrderPaper, the print root, ONE paper in Thai — and the old hand-made sheet is gone", async () => {
    stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();

    expect(paperEl()).toBeInTheDocument();
    // The print root: Ctrl+P and the พิมพ์ button print the paper and nothing else.
    expect(paperEl().hasAttribute("data-print-root")).toBe(true);
    expect(within(sheetEl()).getByText("ใบสั่งซื้อ")).toBeInTheDocument();
    // ONE paper — no copy.
    expect(document.querySelector('[data-testid="po-copy-duplicate"]')).toBeNull();
    // The second party is a ผู้จำหน่าย, and nothing is in English: the old sheet said "PURCHASE ORDER", "PROFIN LAB SCALE CO., LTD." and "(Supplier)".
    expect(sheetEl().textContent).toContain("ผู้จำหน่าย");
    expect(paperEl().textContent).not.toMatch(/PURCHASE ORDER/i);
    expect(paperEl().textContent).not.toMatch(/PROFIN LAB SCALE/i);
    expect(paperEl().textContent).not.toContain("(Supplier)");
    // The new logo above our name, no website logo beside it.
    expect(sheetEl().querySelectorAll("img.bn-logo-above")).toHaveLength(1);
    // None of the old sheet's pieces is left on the page.
    for (const id of ["po-sheet", "po-header", "po-supplier-info", "po-table", "po-tbody", "po-footer", "po-signatures"]) {
      expect(document.getElementById(id), id).toBeNull();
    }
  });

  it("follows the form: the number, the supplier, the buyer's name, an item and the total", async () => {
    stubFetch();
    render(<PurchaseOrderPage />);
    const docNo = await freshPo();
    expect(poDocNo()).toBe(docNo);

    fireEvent.change(screen.getByLabelText("เลขที่ใบสั่งซื้อ"), { target: { value: "PO-ทดสอบ-1" } });
    expect(poDocNo()).toBe("PO-ทดสอบ-1");

    fireEvent.change(screen.getByLabelText("ชื่อบริษัทซัพพลายเออร์"), { target: { value: "บริษัท ทดสอบ จำกัด" } });
    expect(screen.getByTestId("po-buyer-name").textContent).toBe("บริษัท ทดสอบ จำกัด");
    // The ผู้จำหน่าย block holds the company, and the signature foot names it.
    expect(screen.getByTestId("po-signatures").textContent).toContain("ในนาม บริษัท ทดสอบ จำกัด");

    fireEvent.change(screen.getByPlaceholderText("ชื่อผู้สั่งซื้อ"), { target: { value: "คุณวิชัย" } });
    expect(detailValue("ผู้สั่งซื้อ").textContent).toBe("คุณวิชัย");

    fillItem();
    expect(screen.getByTestId("po-paper-items").textContent).toContain("น็อตหกเหลี่ยม");
    // 10 × 5.00 = 50.00, VAT 7 % = 3.50.
    expect(screen.getByTestId("po-paper-totals").textContent).toContain("53.50");
  });

  it("our address and phone come from the company profile (the settings)", async () => {
    stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();

    expect(screen.getByTestId("po-seller-name").textContent).toContain("บริษัท โปรฟิน แล็บสเกล จำกัด");
    await waitFor(() => expect(screen.getByTestId("po-seller-address").textContent).toContain("ที่อยู่จากการตั้งค่า"));
    expect(sheetEl().textContent).toContain("โทร. 062-000-0000");
    expect(compact(sheetEl().textContent)).not.toContain(compact(FALLBACK_ADDRESS));
  });

  it("…and until the profile arrives — or when it cannot — the paper prints the fixed address and phone: an address either way", async () => {
    // Held back: the first paint already has an address.
    const held: { release: () => void } = { release: () => undefined };
    const gate = new Promise<void>((r) => (held.release = r));
    const { fetchMock } = stubFetch();
    const base = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) === "/api/settings/company-profile") await gate;
      return base(input, init);
    });
    const { unmount } = render(<PurchaseOrderPage />);
    await freshPo();
    expect(compact(screen.getByTestId("po-seller-address").textContent)).toContain(compact(FALLBACK_ADDRESS));
    expect(sheetEl().textContent).toContain(`โทร. ${FALLBACK_PHONE}`);
    held.release();
    await waitFor(() => expect(screen.getByTestId("po-seller-address").textContent).toContain("ที่อยู่จากการตั้งค่า"));
    unmount();

    // A failed answer, and no connection at all: the fixed ones stay.
    for (const companyProfile of ["fail", "throw"] as const) {
      stubFetch({ companyProfile });
      const again = render(<PurchaseOrderPage />);
      await freshPo();
      await settle();
      expect(compact(screen.getByTestId("po-seller-address").textContent)).toContain(compact(FALLBACK_ADDRESS));
      expect(sheetEl().textContent).toContain(`โทร. ${FALLBACK_PHONE}`);
      again.unmount();
    }
  });

  it("a profile with a blank address or phone keeps the fixed one for that part", async () => {
    stubFetch({ companyProfile: { addressDisplay: "", phone: "" } });
    render(<PurchaseOrderPage />);
    await freshPo();
    await settle();
    expect(compact(screen.getByTestId("po-seller-address").textContent)).toContain(compact(FALLBACK_ADDRESS));
    expect(sheetEl().textContent).toContain(`โทร. ${FALLBACK_PHONE}`);
  });

  it("asks for the company profile and the salespeople only once logged in", async () => {
    auth = { isLoggedIn: false, isLoading: false };
    const { fetchMock } = stubFetch();
    render(<PurchaseOrderPage />);
    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith("/loginlol"));
    await settle();
    const urls = fetchMock.mock.calls.map((c) => String(c[0]));
    expect(urls).not.toContain("/api/settings/company-profile");
    expect(urls).not.toContain("/api/salespeople");
    // Nothing of the form on screen, only the spinner.
    expect(screen.queryByLabelText("เลขที่ใบสั่งซื้อ")).not.toBeInTheDocument();
  });
});

// Our tax id is ONE fixed number on the paper (`COMPANY.taxId`, the same one the quotation prints — poPaper.ts); the PO's own `companyTaxId` is no
// longer read by it. So the form SHOWS the fixed number, as the quotation's form does (`quote-company-tax-id`), and has no box for it — a box that
// changes nothing on the paper would only mislead. The key itself stays in the PO (old ones have it): nothing that is stored or sent changes.
describe("เลขผู้เสียภาษี (บริษัทเรา) — our fixed tax id in the form", () => {
  const SHOWN = formatTaxId(COMPANY.taxId);

  it("is a read-only line with the fixed number grouped as the quotation shows it, a label and a hint — and no box to type one", async () => {
    stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();

    expect(SHOWN).toBe("0-1255-69024-42-4");
    const line = screen.getByTestId("po-company-tax-id");
    expect(line.textContent).toBe(SHOWN);
    // Not a box: neither the line nor anything in it takes typing, and no box on the page holds the number.
    expect(line.tagName).not.toBe("INPUT");
    expect(line.querySelector("input, textarea, select")).toBeNull();
    expect(screen.queryByDisplayValue(SHOWN)).toBeNull();
    expect(screen.queryByDisplayValue(COMPANY.taxId)).toBeNull();
    // The old box and its label are gone; the supplier's own tax-id box (the only one left with that placeholder) stays.
    expect(screen.queryByText("เลขประจำตัวผู้เสียภาษี (ผู้ซื้อ)")).toBeNull();
    expect(screen.getAllByPlaceholderText("0-0000-00000-00-0")).toHaveLength(1);
    expect(screen.getByText("เลขผู้เสียภาษี (บริษัทเรา)")).toBeInTheDocument();
    expect(screen.getByText("เลขนี้ใช้กับใบสั่งซื้อทุกใบ")).toBeInTheDocument();
  });

  it("is the very number the paper prints for our company", async () => {
    stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();

    expect(compact(sheetEl().textContent)).toContain(`เลขประจำตัวผู้เสียภาษี${COMPANY.taxId}`);
  });

  it("what is POSTed still carries the PO's own companyTaxId unchanged — empty for a new PO", async () => {
    const { createCalls } = stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();
    completePo();

    fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
    await waitFor(() => expect(createCalls).toHaveLength(1));
    const data = (createCalls[0] as { data: Record<string, unknown> }).data;
    expect("companyTaxId" in data).toBe(true);
    expect(data.companyTaxId).toBe("");
  });

  it("a replacement of an old PO that has its own companyTaxId sends that value back as it was (and the paper still prints the fixed number)", async () => {
    window.history.pushState({}, "", "/purchase-order?id=po1");
    const { supersedeCalls } = stubFetch({
      poById: {
        po1: {
          id: "po1",
          docNo: "PO150926-22",
          data: { docDate: "2026-09-15", supplierCompany: "บริษัท ก จำกัด", companyTaxId: "9-9999-99999-99-9", items: [{ id: "i1", name: "น็อต", qty: 1, unit: "ชิ้น", unitPrice: 100 }] },
          cancelledAt: null,
          supersededById: null,
        },
      },
    });
    render(<PurchaseOrderPage />);
    fireEvent.click(await screen.findByRole("button", { name: /ออกใบใหม่แทนใบนี้/ }));
    await screen.findByLabelText("ชื่อบริษัทซัพพลายเออร์");

    // The form shows the fixed number — not the old PO's own, which has no box any more.
    expect(screen.getByTestId("po-company-tax-id").textContent).toBe(SHOWN);
    expect(screen.queryByDisplayValue("9-9999-99999-99-9")).toBeNull();
    expect(compact(sheetEl().textContent)).not.toContain("9999999999999");

    completePo();
    fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
    await waitFor(() => expect(supersedeCalls).toHaveLength(1));
    expect((supersedeCalls[0].body as { data: { companyTaxId?: string } }).data.companyTaxId).toBe("9-9999-99999-99-9");
  });
});

// The owner, 2026-12-16: a contact's name printed on a paper always has คุณ in front. The PURCHASE ORDER prints the supplier's contact in the
// second group of its details box ("ผู้ติดต่อ", under the ruled box). Display only — the input, the saved data and the supplier's own record
// keep the name as typed.
describe("/purchase-order — คุณ before the supplier's contact on the printed sheet", () => {
  const PLAIN_SUPPLIER = {
    id: "s2",
    companyName: "บริษัท พาคุ จำกัด",
    contactName: "พาคุเยน ชังกุ",
    phone: "021111111",
    address: "ที่อยู่ พาคุ",
    taxId: "0105500000001",
    createdAt: "2026-01-01",
  };

  it("a contact with no title prints as คุณ… while the input and the saved data hold the bare name", async () => {
    const { createCalls } = stubFetch({ supplierList: [PLAIN_SUPPLIER] });
    render(<PurchaseOrderPage />);
    await screen.findByLabelText("เลขที่ใบสั่งซื้อ");

    fireEvent.click(screen.getByText("ค้นหาซัพพลายเออร์..."));
    fireEvent.click(await screen.findByText("บริษัท พาคุ จำกัด"));
    await waitFor(() => expect((screen.getByLabelText("ชื่อบริษัทซัพพลายเออร์") as HTMLInputElement).value).toBe("บริษัท พาคุ จำกัด"));

    // The paper.
    expect(afterValue("ผู้ติดต่อ")).toBe("คุณพาคุเยน ชังกุ");
    // The input is never touched: the bare name, and nowhere an input holding the คุณ form.
    expect(screen.getByDisplayValue("พาคุเยน ชังกุ")).toBeInTheDocument();
    expect(screen.queryByDisplayValue("คุณพาคุเยน ชังกุ")).not.toBeInTheDocument();

    // What is saved is the bare name too.
    completePo();
    fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
    await waitFor(() => expect(createCalls).toHaveLength(1));
    const saved = createCalls[0] as { data: { supplierContact: string } };
    expect(saved.data.supplierContact).toBe("พาคุเยน ชังกุ");
  });

  it("a contact that already starts with a title is not given a second one (คุณสมชาย stays คุณสมชาย)", async () => {
    stubFetch();
    render(<PurchaseOrderPage />);
    await screen.findByLabelText("เลขที่ใบสั่งซื้อ");

    fireEvent.click(screen.getByText("ค้นหาซัพพลายเออร์..."));
    fireEvent.click(await screen.findByText("บริษัท ก จำกัด"));
    await waitFor(() => expect((screen.getByLabelText("ชื่อบริษัทซัพพลายเออร์") as HTMLInputElement).value).toBe("บริษัท ก จำกัด"));

    expect(afterValue("ผู้ติดต่อ")).toBe("คุณสมชาย");
    expect(sheetEl().textContent).not.toContain("คุณคุณ");
  });

  it("an issued PO opened read-only prints the stored contact with คุณ too — the company's name is untouched", async () => {
    window.history.pushState({}, "", "/purchase-order?id=po9");
    stubFetch({
      poById: {
        po9: {
          id: "po9",
          docNo: "PO150926-29",
          data: {
            docDate: "2026-09-15",
            supplierCompany: "บริษัท พาคุ จำกัด",
            supplierContact: "นางสาวสมศรี",
            items: [{ id: "i1", name: "น็อต", qty: 1, unit: "ชิ้น", unitPrice: 100 }],
          },
          cancelledAt: null,
          supersededById: null,
        },
        po8: {
          id: "po8",
          docNo: "PO150926-28",
          data: { docDate: "2026-09-15", supplierCompany: "บริษัท พาคุ จำกัด", supplierContact: "พาคุเยน ชังกุ", items: [] },
          cancelledAt: null,
          supersededById: null,
        },
      },
    });
    const { unmount } = render(<PurchaseOrderPage />);
    await waitFor(() => expect(poDocNo()).toBe("PO150926-29"));
    // Already has a title: as it is.
    expect(afterValue("ผู้ติดต่อ")).toBe("นางสาวสมศรี");
    expect(sheetEl().textContent).not.toContain("คุณนางสาว");
    unmount();

    window.history.pushState({}, "", "/purchase-order?id=po8");
    render(<PurchaseOrderPage />);
    await waitFor(() => expect(poDocNo()).toBe("PO150926-28"));
    expect(afterValue("ผู้ติดต่อ")).toBe("คุณพาคุเยน ชังกุ");
    expect(screen.getByTestId("po-buyer-name").textContent).toBe("บริษัท พาคุ จำกัด");
    expect(sheetEl().textContent).not.toContain("คุณบริษัท");
  });

  it("no contact: no ผู้ติดต่อ line at all, and never a bare คุณ", async () => {
    window.history.pushState({}, "", "/purchase-order?id=po7");
    stubFetch({
      poById: {
        po7: {
          id: "po7",
          docNo: "PO150926-27",
          data: { docDate: "2026-09-15", supplierCompany: "บริษัท พาคุ จำกัด", supplierContact: "", items: [] },
          cancelledAt: null,
          supersededById: null,
        },
      },
    });
    render(<PurchaseOrderPage />);
    await waitFor(() => expect(poDocNo()).toBe("PO150926-27"));
    expect(afterValue("ผู้ติดต่อ")).toBeUndefined();
    expect(sheetEl().textContent).not.toContain("ผู้ติดต่อ");
    expect(sheetEl().textContent).not.toContain("คุณ");
  });
});

describe("/purchase-order?id=... — viewing an issued PO", () => {
  const REC = {
    id: "po1",
    docNo: "PO150926-22",
    data: { docDate: "2026-09-15", supplierCompany: "บริษัท ก จำกัด", items: [{ id: "i1", name: "น็อต", qty: 1, unit: "ชิ้น", unitPrice: 100 }] },
    cancelledAt: null,
    supersededById: null,
  };

  beforeEach(() => {
    window.history.pushState({}, "", "/purchase-order?id=po1");
  });

  it("loads read-only, with cancel and supersede actions available — and the paper shows what was saved", async () => {
    stubFetch({ poById: { po1: REC } });
    render(<PurchaseOrderPage />);
    await waitFor(() => expect(poDocNo()).toBe("PO150926-22"));
    expect(screen.getByRole("button", { name: /ยกเลิกใบนี้/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /ออกใบใหม่แทนใบนี้/ })).toBeInTheDocument();
    // View mode: no editable form fields, no "บันทึก" button.
    expect(screen.queryByLabelText("ชื่อบริษัทซัพพลายเออร์")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "บันทึก" })).not.toBeInTheDocument();
    expect(screen.getByTestId("po-buyer-name").textContent).toBe("บริษัท ก จำกัด");
    expect(screen.getByTestId("po-paper-items").textContent).toContain("น็อต");
  });

  it("📄 ใบสั่งซื้อที่บันทึกไว้ is in the toolbar of a PO that is only looked at, too — the way to the rest of them", async () => {
    stubFetch({ poById: { po1: REC } });
    render(<PurchaseOrderPage />);
    await waitFor(() => expect(poDocNo()).toBe("PO150926-22"));
    fireEvent.click(screen.getByRole("button", { name: "📄 ใบสั่งซื้อที่บันทึกไว้" }));
    expect(pushMock).toHaveBeenCalledWith("/purchase-order/saved");
  });

  it("cancels the PO and shows the cancelled banner — and the paper carries the ยกเลิก stamp", async () => {
    const { cancelCalls } = stubFetch({ poById: { po1: REC } });
    render(<PurchaseOrderPage />);
    await waitFor(() => expect(poDocNo()).toBe("PO150926-22"));
    // An active PO has no stamp.
    expect(screen.queryByTestId("po-void-mark")).toBeNull();

    fireEvent.click(await screen.findByRole("button", { name: /ยกเลิกใบนี้/ }));
    fireEvent.click(screen.getByRole("button", { name: "ยืนยันการยกเลิก" }));

    await waitFor(() => expect(cancelCalls).toEqual(["po1"]));
    expect(await screen.findByText(/ใบสั่งซื้อนี้ถูกยกเลิกแล้ว/)).toBeInTheDocument();
    expect(screen.getByTestId("po-void-mark").textContent).toBe("ยกเลิก");
  });

  it("does not offer cancel/supersede once the PO is already cancelled — the stamp is on its paper from the start", async () => {
    stubFetch({ poById: { po1: { ...REC, cancelledAt: "2026-09-16T00:00:00.000Z" } } });
    render(<PurchaseOrderPage />);
    await waitFor(() => expect(poDocNo()).toBe("PO150926-22"));
    expect(screen.getByText(/ใบสั่งซื้อนี้ถูกยกเลิกแล้ว/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /ยกเลิกใบนี้/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /ออกใบใหม่แทนใบนี้/ })).not.toBeInTheDocument();
    expect(screen.getByTestId("po-void-mark").textContent).toBe("ยกเลิก");
  });

  it("a superseded PO has its banner but no stamp on the paper", async () => {
    stubFetch({ poById: { po1: { ...REC, supersededById: "po2" } } });
    render(<PurchaseOrderPage />);
    await waitFor(() => expect(poDocNo()).toBe("PO150926-22"));
    expect(screen.getByText(/ใบสั่งซื้อนี้ถูกออกใบใหม่แทนไปแล้ว/)).toBeInTheDocument();
    expect(screen.queryByTestId("po-void-mark")).toBeNull();
  });

  it("starting a supersede opens an editable form pre-filled from the old PO, and saves to the supersede endpoint", async () => {
    const { supersedeCalls } = stubFetch({ poById: { po1: REC } });
    render(<PurchaseOrderPage />);
    fireEvent.click(await screen.findByRole("button", { name: /ออกใบใหม่แทนใบนี้/ }));

    const supplierInput = await screen.findByLabelText("ชื่อบริษัทซัพพลายเออร์");
    expect((supplierInput as HTMLInputElement).value).toBe("บริษัท ก จำกัด");

    completePo();
    fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));

    await waitFor(() => expect(supersedeCalls).toHaveLength(1));
    expect(supersedeCalls[0].oldId).toBe("po1");
    const body = supersedeCalls[0].body as { id: string; data: { supplierCompany: string; totalsVersion?: number } };
    expect(body.id).not.toBe("po1");
    expect(body.data.supplierCompany).toBe("บริษัท ก จำกัด");
    // The replacement continues the PO it replaces, in its arithmetic — that
    // one was saved before the change, so the original (no version).
    expect(body.data.totalsVersion).toBeUndefined();
  });
});

// /suppliers → a supplier's window → "สร้างใบสั่งซื้อ" opens a NEW PO with that
// supplier picked. seedFresh() replaces the whole PO, so the pick must land
// after it, whichever of it and the supplier list finishes last.
describe("/purchase-order?supplierId=... — started from a supplier's window", () => {
  function deferred() {
    let resolve!: () => void;
    const promise = new Promise<void>((r) => (resolve = r));
    return { promise, resolve };
  }
  /** stubFetch, with the supplier list or the PO-number ledger held back. */
  function stubHolding(hold: "suppliers" | "docnos", options: RouteOptions = {}) {
    const { fetchMock } = stubFetch(options);
    const base = fetchMock.getMockImplementation()!;
    const held = deferred();
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (hold === "suppliers" && url.startsWith("/api/suppliers")) await held.promise;
      if (hold === "docnos" && url.startsWith("/api/purchase-orders/docnos")) await held.promise;
      return base(input, init);
    });
    return held;
  }
  const companyBox = () => screen.getByLabelText("ชื่อบริษัทซัพพลายเออร์") as HTMLInputElement;
  const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

  it("picks the supplier when its list arrives after the new PO is ready", async () => {
    window.history.pushState({}, "", "/purchase-order?supplierId=s1");
    const held = stubHolding("suppliers");
    render(<PurchaseOrderPage />);
    const docNo = (await screen.findByLabelText("เลขที่ใบสั่งซื้อ")) as HTMLInputElement;
    await waitFor(() => expect(docNo.value).toMatch(/^PO\d{6}-\d{2}$/));
    expect(companyBox().value).toBe("");

    held.resolve();
    await waitFor(() => expect(companyBox().value).toBe("บริษัท ก จำกัด"));
    expect(screen.getByDisplayValue("ที่อยู่ ก")).toBeInTheDocument();
    expect(screen.getByDisplayValue("0105500000000")).toBeInTheDocument();
  });

  it("…and when the list is in before the new PO is ready — the new PO does not wipe it", async () => {
    window.history.pushState({}, "", "/purchase-order?supplierId=s1");
    const held = stubHolding("docnos");
    render(<PurchaseOrderPage />);
    await flush(); // the supplier list is in; the PO number is not
    held.resolve();
    const docNo = (await screen.findByLabelText("เลขที่ใบสั่งซื้อ")) as HTMLInputElement;
    await waitFor(() => expect(docNo.value).toMatch(/^PO\d{6}-\d{2}$/));
    await waitFor(() => expect(companyBox().value).toBe("บริษัท ก จำกัด"));
    expect(screen.getByDisplayValue("ที่อยู่ ก")).toBeInTheDocument();
  });

  it("never changes the supplier of an issued PO (?id=)", async () => {
    window.history.pushState({}, "", "/purchase-order?id=po1&supplierId=s1");
    stubFetch({
      poById: { po1: { id: "po1", docNo: "PO150926-22", data: { docDate: "2026-09-15", supplierCompany: "บริษัท ข จำกัด", items: [] }, cancelledAt: null, supersededById: null } },
    });
    render(<PurchaseOrderPage />);
    await waitFor(() => expect(poDocNo()).toBe("PO150926-22"));
    await flush();
    expect(screen.getByTestId("po-buyer-name").textContent).toBe("บริษัท ข จำกัด");
    expect(screen.queryByDisplayValue("ที่อยู่ ก")).not.toBeInTheDocument();
    expect(screen.queryByText("ที่อยู่ ก")).not.toBeInTheDocument();
    expect(screen.queryByText(/ไม่พบซัพพลายเออร์ที่เลือกมา/)).not.toBeInTheDocument();
  });

  it("says so when the supplier is not in the list (deleted meanwhile)", async () => {
    window.history.pushState({}, "", "/purchase-order?supplierId=gone");
    stubFetch();
    render(<PurchaseOrderPage />);
    expect(await screen.findByText(/ไม่พบซัพพลายเออร์ที่เลือกมา กรุณาเลือกจากรายการ/)).toBeInTheDocument();
    expect(companyBox().value).toBe("");
  });

  it("says the list failed to load — not that the supplier is gone", async () => {
    window.history.pushState({}, "", "/purchase-order?supplierId=s1");
    const { fetchMock } = stubFetch();
    const base = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) =>
      String(input).startsWith("/api/suppliers")
        ? ({ ok: false, status: 500, json: async () => ({ error: "x" }) } as unknown as Response)
        : base(input, init)
    );
    render(<PurchaseOrderPage />);
    expect(await screen.findByText(/โหลดรายชื่อซัพพลายเออร์ไม่สำเร็จ กรุณากรอกข้อมูลผู้ขายเอง/)).toBeInTheDocument();
    expect(screen.queryByText(/ไม่พบซัพพลายเออร์ที่เลือกมา/)).not.toBeInTheDocument();
  });
});

// ── ⬇️ ดาวน์โหลด PDF ────────────────────────────────────────────────────────
//
// The PDF is `paperToPdf` of the paper (the quotation's exporter): there is no second, hand-made paginator on this page any more. The existing
// rule stays — a PO that has not been saved yet (or is being superseded) is saved first: a PDF is the copy a supplier keeps.

describe("ดาวน์โหลด PDF", () => {
  const SAVED = {
    id: "po1",
    docNo: "PO150926-22",
    data: { docDate: "2026-09-15", supplierCompany: "บริษัท ก จำกัด", items: [{ id: "i1", name: "น็อต", qty: 1, unit: "ชิ้น", unitPrice: 100 }] },
    cancelledAt: null,
    supersededById: null,
  };

  it("saves FIRST, then prepares the paper (waiting for the font), then makes the PDF of the paper and saves it as PO-<number>.pdf", async () => {
    const font = holdFont();
    stubFetch();
    render(<PurchaseOrderPage />);
    const docNo = await freshPo();
    completePo();

    fireEvent.click(downloadButton());
    await waitFor(() => expect(events).toEqual(["post"]));

    // The save is done; the paper is still being prepared (the font is not in), so no PDF yet — and both buttons are shut.
    await settle();
    expect(events).toEqual(["post"]);
    expect(downloadButton().disabled).toBe(true);
    expect(printButton().disabled).toBe(true);

    font.load();
    await waitFor(() => expect(events).toEqual(["post", "pdf", `save:PO-${docNo}.pdf`]));

    // What paperToPdf was handed: the paper itself, carrying the number.
    expect(pdf.papers).toEqual([{ testId: "po-paper", docNo }]);

    await waitFor(() => expect(downloadButton().disabled).toBe(false));
    expect(printButton().disabled).toBe(false);
  });

  it("a PO already saved and not being superseded is not saved again — the PDF is made straight away", async () => {
    window.history.pushState({}, "", "/purchase-order?id=po1");
    const { createCalls, supersedeCalls } = stubFetch({ poById: { po1: SAVED } });
    render(<PurchaseOrderPage />);
    await waitFor(() => expect(poDocNo()).toBe("PO150926-22"));

    fireEvent.click(downloadButton());
    await waitFor(() => expect(events).toEqual(["pdf", "save:PO-PO150926-22.pdf"]));
    expect(createCalls).toHaveLength(0);
    expect(supersedeCalls).toHaveLength(0);
  });

  it("a replacement being made (ออกใบใหม่แทนใบนี้) is saved to the supersede endpoint first, then the PDF is made under its new number", async () => {
    window.history.pushState({}, "", "/purchase-order?id=po1");
    stubFetch({ poById: { po1: SAVED } });
    render(<PurchaseOrderPage />);
    fireEvent.click(await screen.findByRole("button", { name: /ออกใบใหม่แทนใบนี้/ }));
    const newNo = await freshPoNumberOfSupersede();
    completePo();

    fireEvent.click(downloadButton());
    await waitFor(() => expect(events).toEqual(["supersede", "pdf", `save:PO-${newNo}.pdf`]));
  });

  it("the file name keeps the number safe for a file system", async () => {
    window.history.pushState({}, "", "/purchase-order?id=po1");
    stubFetch({ poById: { po1: { ...SAVED, docNo: "PO 12/09" } } });
    render(<PurchaseOrderPage />);
    await waitFor(() => expect(poDocNo()).toBe("PO 12/09"));

    fireEvent.click(downloadButton());
    await waitFor(() => expect(events).toEqual(["pdf", "save:PO-PO_12_09.pdf"]));
  });

  it("a save the server refuses makes no PDF — its message is shown and the button is free again", async () => {
    stubFetch({ createResponses: [{ status: 500, body: { error: "บันทึกไม่สำเร็จ" } }] });
    render(<PurchaseOrderPage />);
    await freshPo();
    completePo();

    fireEvent.click(downloadButton());
    expect(await screen.findByText(literal("บันทึกไม่สำเร็จ"))).toBeInTheDocument();
    await settle();
    expect(events).toEqual(["post"]);
    expect(pdf.papers).toHaveLength(0);
    await waitFor(() => expect(downloadButton().disabled).toBe(false));
  });

  it("a number that is already taken (409) makes no PDF — the toast says so and nothing is printed under that number", async () => {
    stubFetch({ createResponses: [{ status: 409, body: { error: "เลขที่ซ้ำ", code: "docno-taken" } }] });
    render(<PurchaseOrderPage />);
    await freshPo();
    completePo();

    fireEvent.click(downloadButton());
    expect(await screen.findByText(literal("เลขที่ซ้ำ"))).toBeInTheDocument();
    await settle();
    expect(events).toEqual(["post"]);
    expect(pdf.papers).toHaveLength(0);
  });

  it("a PO that is saved already as something else (409 po-exists) makes no PDF either — the server's message is shown", async () => {
    stubFetch({ createResponses: [{ status: 409, body: { error: "ใบสั่งซื้อนี้ถูกยกเลิกไปแล้ว บันทึกทับไม่ได้", code: "po-exists" } }] });
    render(<PurchaseOrderPage />);
    await freshPo();
    completePo();

    fireEvent.click(downloadButton());
    expect(await screen.findByText(literal("ใบสั่งซื้อนี้ถูกยกเลิกไปแล้ว บันทึกทับไม่ได้"))).toBeInTheDocument();
    await settle();
    expect(events).toEqual(["post"]);
    expect(pdf.papers).toHaveLength(0);
  });

  it("no connection while saving: nothing is made and the toast says so", async () => {
    const { fetchMock } = stubFetch();
    const base = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) === "/api/purchase-orders" && init?.method === "POST") throw new Error("offline");
      return base(input, init);
    });
    render(<PurchaseOrderPage />);
    await freshPo();
    completePo();

    fireEvent.click(downloadButton());
    expect(await screen.findByText(literal("เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ กรุณาลองใหม่"))).toBeInTheDocument();
    await settle();
    expect(events).toEqual([]);
  });

  it("a PO with no item is held back by the pop-up (step P.2: it replaces the old toast) and neither saved nor made into a PDF", async () => {
    stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();
    fireEvent.change(screen.getByLabelText("ชื่อบริษัทซัพพลายเออร์"), { target: { value: "บริษัท ทดสอบ จำกัด" } });
    fireEvent.click(screen.getByTitle("ลบรายการ"));

    fireEvent.click(downloadButton());
    const dialog = await screen.findByRole("alertdialog", { name: "กรอกข้อมูลให้ครบก่อน" });
    expect(within(dialog).getByText("ยังไม่มีรายการสินค้า")).toBeInTheDocument();
    expect(screen.queryByText(literal("กรุณาเพิ่มรายการสินค้าอย่างน้อย 1 รายการ"))).toBeNull();
    await settle();
    expect(events).toEqual([]);
  });

  it("a PDF that cannot be made says so, and the button is free again", async () => {
    pdf.fail = true;
    window.history.pushState({}, "", "/purchase-order?id=po1");
    stubFetch({ poById: { po1: SAVED } });
    render(<PurchaseOrderPage />);
    await waitFor(() => expect(poDocNo()).toBe("PO150926-22"));

    fireEvent.click(downloadButton());
    expect(await screen.findByText(literal("สร้าง PDF ไม่สำเร็จ กรุณาลองใหม่"))).toBeInTheDocument();
    expect(events).toEqual(["pdf"]);
    await waitFor(() => expect(downloadButton().disabled).toBe(false));
  });
});

// ── A save the server refuses with a 409 (step 4, B1) ────────────────────────
//
// Every 409 of the two save routes carries a `code`. ONLY "docno-taken" means "another PO has this number" — the page then moves to the next free
// number and asks for the save again. The other 409s ("po-exists": this PO is saved already as something else, or cancelled, or replaced;
// "po-finalized": the PO being replaced is cancelled or replaced) say nothing about the number: moving to another one and "press save again" is a
// wrong answer to them, so the page shows the server's message and stays exactly as it is — the number, the form, the draft.

describe("a save the server refuses with a 409 — only a taken number moves the page to another", () => {
  const saveButton = () => screen.getByRole("button", { name: "บันทึก" });
  const numberBox = () => screen.getByLabelText("เลขที่ใบสั่งซื้อ") as HTMLInputElement;

  it("docno-taken: the page moves to the next free number and says so — it does not save again by itself", async () => {
    const used: string[] = [];
    const { createCalls } = stubFetch({
      usedDocNos: used,
      createResponses: [{ status: 409, body: { error: "เลขที่ใบสั่งซื้อนี้ถูกใช้ไปแล้ว กรุณาเปลี่ยนเลขที่", code: "docno-taken" } }],
    });
    render(<PurchaseOrderPage />);
    const first = await freshPo();
    used.push(first); // someone else took it in the meantime
    completePo();

    fireEvent.click(saveButton());
    await waitFor(() => expect(createCalls).toHaveLength(1));
    await waitFor(() => expect(numberBox().value).not.toBe(first));
    const next = numberBox().value;
    expect(next).toMatch(/^PO\d{6}-\d{2}$/);
    expect(await screen.findByText(literal(`เลขที่ ${first} ถูกใช้ไปแล้ว ระบบเปลี่ยนเป็น ${next} ให้อัตโนมัติ — กรุณากดบันทึกอีกครั้ง`))).toBeInTheDocument();
    await settle();
    expect(createCalls).toHaveLength(1);
  });

  it.each([
    ["it is saved already with other content", "ใบสั่งซื้อเลขที่ PO150926-22 บันทึกไว้แล้วก่อนหน้านี้ และข้อมูลไม่ตรงกับที่กำลังบันทึก"],
    ["it was cancelled", "ใบสั่งซื้อนี้ถูกยกเลิกไปแล้ว บันทึกทับไม่ได้"],
    ["it was replaced", "ใบสั่งซื้อนี้ถูกออกใบใหม่แทนไปแล้ว บันทึกทับไม่ได้"],
  ])("po-exists (%s): the server's message is shown, and the number is NOT changed", async (_why, message) => {
    const used: string[] = [];
    const { createCalls } = stubFetch({ usedDocNos: used, createResponses: [{ status: 409, body: { error: message, code: "po-exists" } }] });
    render(<PurchaseOrderPage />);
    const first = await freshPo();
    used.push(first); // had the page moved on, the next free number would be another one
    completePo();

    fireEvent.click(saveButton());
    await waitFor(() => expect(createCalls).toHaveLength(1));
    expect(await screen.findByText(literal(message))).toBeInTheDocument();
    await settle();
    expect(numberBox().value).toBe(first);
    expect(screen.queryByText(literal("ระบบเปลี่ยนเป็น"))).not.toBeInTheDocument();
    expect(screen.queryByText(literal("กรุณากดบันทึกอีกครั้ง"))).not.toBeInTheDocument();
    expect(createCalls).toHaveLength(1);
    // The form is still there to be looked at and saved again — nothing was thrown away.
    expect((screen.getByLabelText("ชื่อบริษัทซัพพลายเออร์") as HTMLInputElement).value).toBe("บริษัท ทดสอบ จำกัด");
  });

  it("a 409 with no code at all (an older answer) is shown as it is as well — never taken for a taken number", async () => {
    const used: string[] = [];
    const { createCalls } = stubFetch({ usedDocNos: used, createResponses: [{ status: 409, body: { error: "ชนกับของเดิม" } }] });
    render(<PurchaseOrderPage />);
    const first = await freshPo();
    used.push(first);
    completePo();

    fireEvent.click(saveButton());
    await waitFor(() => expect(createCalls).toHaveLength(1));
    expect(await screen.findByText(literal("ชนกับของเดิม"))).toBeInTheDocument();
    expect(numberBox().value).toBe(first);
  });

  it("a 409 whose body is not JSON gets the plain refusal text, and the number stays", async () => {
    const used: string[] = [];
    const { fetchMock, createCalls } = stubFetch({ usedDocNos: used });
    const base = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) === "/api/purchase-orders" && init?.method === "POST") {
        createCalls.push({});
        return { ok: false, status: 409, json: async () => { throw new Error("not json"); } } as unknown as Response;
      }
      return base(input, init);
    });
    render(<PurchaseOrderPage />);
    const first = await freshPo();
    used.push(first);
    completePo();

    fireEvent.click(saveButton());
    expect(await screen.findByText(literal("บันทึกใบสั่งซื้อไม่สำเร็จ"))).toBeInTheDocument();
    expect(numberBox().value).toBe(first);
  });

  it("po-finalized on a replacement: the message is shown, the replacement keeps its number and stays open", async () => {
    window.history.pushState({}, "", "/purchase-order?id=po1");
    const used: string[] = [];
    const REC = {
      id: "po1",
      docNo: "PO150926-22",
      data: { docDate: "2026-09-15", supplierCompany: "บริษัท ก จำกัด", items: [{ id: "i1", name: "น็อต", qty: 1, unit: "ชิ้น", unitPrice: 100 }] },
      cancelledAt: null,
      supersededById: null,
    };
    const message = "ใบสั่งซื้อเดิมถูกยกเลิกไปแล้ว ไม่สามารถออกใบใหม่แทนได้";
    const { supersedeCalls } = stubFetch({ poById: { po1: REC }, usedDocNos: used, supersedeResponses: [{ status: 409, body: { error: message, code: "po-finalized" } }] });
    render(<PurchaseOrderPage />);
    fireEvent.click(await screen.findByRole("button", { name: /ออกใบใหม่แทนใบนี้/ }));
    await screen.findByLabelText("ชื่อบริษัทซัพพลายเออร์");
    const first = await freshPoNumberOfSupersede();
    used.push(first);
    completePo();

    fireEvent.click(saveButton());
    await waitFor(() => expect(supersedeCalls).toHaveLength(1));
    expect(await screen.findByText(literal(message))).toBeInTheDocument();
    await settle();
    expect(numberBox().value).toBe(first);
    expect(screen.queryByText(literal("ระบบเปลี่ยนเป็น"))).not.toBeInTheDocument();
  });

  it("docno-taken on a replacement moves its number the same way", async () => {
    window.history.pushState({}, "", "/purchase-order?id=po1");
    const used: string[] = [];
    const REC = {
      id: "po1",
      docNo: "PO150926-22",
      data: { docDate: "2026-09-15", supplierCompany: "บริษัท ก จำกัด", items: [{ id: "i1", name: "น็อต", qty: 1, unit: "ชิ้น", unitPrice: 100 }] },
      cancelledAt: null,
      supersededById: null,
    };
    const { supersedeCalls } = stubFetch({
      poById: { po1: REC },
      usedDocNos: used,
      supersedeResponses: [{ status: 409, body: { error: "เลขที่ใบสั่งซื้อนี้ถูกใช้ไปแล้ว กรุณาเปลี่ยนเลขที่", code: "docno-taken" } }],
    });
    render(<PurchaseOrderPage />);
    fireEvent.click(await screen.findByRole("button", { name: /ออกใบใหม่แทนใบนี้/ }));
    await screen.findByLabelText("ชื่อบริษัทซัพพลายเออร์");
    const first = await freshPoNumberOfSupersede();
    used.push(first);
    completePo();

    fireEvent.click(saveButton());
    await waitFor(() => expect(supersedeCalls).toHaveLength(1));
    await waitFor(() => expect(numberBox().value).not.toBe(first));
    expect(await screen.findByText(literal(`เลขที่ ${first} ถูกใช้ไปแล้ว ระบบเปลี่ยนเป็น ${numberBox().value}`))).toBeInTheDocument();
  });
});

/** In a supersede the form holds the NEW number the page minted — read it from the form. */
async function freshPoNumberOfSupersede(): Promise<string> {
  const box = (await screen.findByLabelText("เลขที่ใบสั่งซื้อ")) as HTMLInputElement;
  await waitFor(() => expect(box.value).toMatch(/^PO\d{6}-\d{2}$/));
  return box.value;
}

// ── 🖨️ พิมพ์ ─────────────────────────────────────────────────────────────────
//
// The paper prints itself (it is the print root), so this button only gets it ready: it goes through the SAME save-first gate as the download,
// and the page's title reads PO-<number> for the time of the print, so "Save as PDF" suggests the file name the PDF has.

describe("พิมพ์", () => {
  const SAVED = {
    id: "po1",
    docNo: "PO150926-22",
    data: { docDate: "2026-09-15", supplierCompany: "บริษัท ก จำกัด", items: [{ id: "i1", name: "น็อต", qty: 1, unit: "ชิ้น", unitPrice: 100 }] },
    cancelledAt: null,
    supersededById: null,
  };

  it("is a button beside ดาวน์โหลด PDF — white with an orange border, while the download stays the orange one", async () => {
    stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();

    expect(printButton().parentElement).toBe(downloadButton().parentElement);
    expect(printButton().className).toContain("bg-white");
    expect(printButton().className).toContain("border-orange-500");
    expect(printButton().className).not.toContain("bg-orange-500");
    expect(downloadButton().className).toContain("bg-orange-500");
    expect(printButton().textContent).toContain("🖨️");
  });

  it("saves FIRST, then prepares the paper, then opens the print dialog — with PO-<number> as the title", async () => {
    const font = holdFont();
    stubFetch();
    render(<PurchaseOrderPage />);
    const docNo = await freshPo();
    completePo();

    fireEvent.click(printButton());
    await waitFor(() => expect(events).toEqual(["post"]));

    // Saved, but the paper is not ready (the font is not in): the dialog is not open yet, and both buttons are shut.
    await settle();
    expect(events).toEqual(["post"]);
    expect(printButton().disabled).toBe(true);
    expect(downloadButton().disabled).toBe(true);

    font.load();
    await waitFor(() => expect(events).toEqual(["post", "print"]));
    // "Save as PDF" in the print dialog suggests the same name as the download.
    expect(titleAtPrint).toEqual([`PO-${docNo}`]);
    // The paper that goes to the printer carries the number; no PDF was made.
    expect(poDocNo()).toBe(docNo);
    expect(pdf.papers).toHaveLength(0);

    await waitFor(() => expect(printButton().disabled).toBe(false));
    expect(downloadButton().disabled).toBe(false);
  });

  it("a PO already saved and not touched is printed without saving again", async () => {
    window.history.pushState({}, "", "/purchase-order?id=po1");
    const { createCalls } = stubFetch({ poById: { po1: SAVED } });
    render(<PurchaseOrderPage />);
    await waitFor(() => expect(poDocNo()).toBe("PO150926-22"));

    fireEvent.click(printButton());
    await waitFor(() => expect(events).toEqual(["print"]));
    expect(titleAtPrint).toEqual(["PO-PO150926-22"]);
    expect(createCalls).toHaveLength(0);
  });

  it("a replacement being made is saved to the supersede endpoint first, then printed", async () => {
    window.history.pushState({}, "", "/purchase-order?id=po1");
    stubFetch({ poById: { po1: SAVED } });
    render(<PurchaseOrderPage />);
    fireEvent.click(await screen.findByRole("button", { name: /ออกใบใหม่แทนใบนี้/ }));
    const newNo = await freshPoNumberOfSupersede();
    completePo();

    fireEvent.click(printButton());
    await waitFor(() => expect(events).toEqual(["supersede", "print"]));
    expect(titleAtPrint).toEqual([`PO-${newNo}`]);
  });

  it("a save that fails prints nothing — and the title is left alone", async () => {
    stubFetch({ createResponses: [{ status: 500, body: { error: "บันทึกไม่สำเร็จ" } }] });
    render(<PurchaseOrderPage />);
    await freshPo();
    completePo();

    fireEvent.click(printButton());
    expect(await screen.findByText(literal("บันทึกไม่สำเร็จ"))).toBeInTheDocument();
    await settle();
    expect(events).toEqual(["post"]);
    expect(printSpy).not.toHaveBeenCalled();
    expect(document.title).toBe(PAGE_TITLE);
    await waitFor(() => expect(printButton().disabled).toBe(false));
  });

  it("a PO with no item is held back by the pop-up and prints nothing — as for the download", async () => {
    stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();
    fireEvent.change(screen.getByLabelText("ชื่อบริษัทซัพพลายเออร์"), { target: { value: "บริษัท ทดสอบ จำกัด" } });
    fireEvent.click(screen.getByTitle("ลบรายการ"));

    fireEvent.click(printButton());
    const dialog = await screen.findByRole("alertdialog", { name: "กรอกข้อมูลให้ครบก่อน" });
    expect(within(dialog).getByText("ยังไม่มีรายการสินค้า")).toBeInTheDocument();
    expect(screen.queryByText(literal("กรุณาเพิ่มรายการสินค้าอย่างน้อย 1 รายการ"))).toBeNull();
    await settle();
    expect(events).toEqual([]);
    expect(printSpy).not.toHaveBeenCalled();
  });
});

// ── Ctrl+P ───────────────────────────────────────────────────────────────────
//
// The paper is the print root, so Ctrl+P prints only the paper, as it is on screen. The name "Save as PDF" suggests is still the number's.

describe("Ctrl+P", () => {
  it("the print dialog suggests PO-<number>, and the page title comes back afterwards", async () => {
    window.history.pushState({}, "", "/purchase-order?id=po1");
    stubFetch({
      poById: { po1: { id: "po1", docNo: "PO150926-22", data: { docDate: "2026-09-15", supplierCompany: "บริษัท ก จำกัด", items: [] }, cancelledAt: null, supersededById: null } },
    });
    render(<PurchaseOrderPage />);
    await waitFor(() => expect(poDocNo()).toBe("PO150926-22"));

    act(() => {
      window.dispatchEvent(new Event("beforeprint"));
    });
    expect(document.title).toBe("PO-PO150926-22");
    act(() => {
      window.dispatchEvent(new Event("afterprint"));
    });
    expect(document.title).toBe(PAGE_TITLE);
  });

  it("with no number at all the title is left alone — never a bare \"PO-\"", async () => {
    // A PO whose number was cleared out of the form has no file name.
    stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();
    fireEvent.change(screen.getByLabelText("เลขที่ใบสั่งซื้อ"), { target: { value: "" } });

    act(() => {
      window.dispatchEvent(new Event("beforeprint"));
    });
    expect(document.title).toBe(PAGE_TITLE);
  });
});

// ── อีเมลผู้ติดต่อ ───────────────────────────────────────────────────────────

describe("อีเมลผู้ติดต่อ — the supplier contact's e-mail", () => {
  const emailBox = () => screen.getByLabelText("อีเมลผู้ติดต่อ") as HTMLInputElement;

  it("is an optional text box in the supplier's section, empty on a new PO, and the paper has no อีเมล row", async () => {
    stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();

    expect(emailBox().value).toBe("");
    expect(emailBox().tagName).toBe("INPUT");
    expect(afterValue("อีเมล")).toBeUndefined();
  });

  it("typed: the paper prints it in the rows under the details box, and it is saved with the PO", async () => {
    const { createCalls } = stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();

    fireEvent.change(emailBox(), { target: { value: "somjai@supply.co.th" } });
    expect(afterValue("อีเมล")).toBe("somjai@supply.co.th");

    completePo();
    fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
    await waitFor(() => expect(createCalls).toHaveLength(1));
    expect((createCalls[0] as { data: { supplierEmail?: string } }).data.supplierEmail).toBe("somjai@supply.co.th");
  });

  it("emptied again: the row is gone and NO key is saved — never an empty string left behind", async () => {
    const { createCalls } = stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();

    fireEvent.change(emailBox(), { target: { value: "somjai@supply.co.th" } });
    expect(afterValue("อีเมล")).toBe("somjai@supply.co.th");
    fireEvent.change(emailBox(), { target: { value: "" } });
    expect(afterValue("อีเมล")).toBeUndefined();

    completePo();
    fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
    await waitFor(() => expect(createCalls).toHaveLength(1));
    const data = (createCalls[0] as { data: Record<string, unknown> }).data;
    expect("supplierEmail" in data).toBe(false);
  });

  it("a box with only blanks in it counts as empty: no row, no key", async () => {
    const { createCalls } = stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();

    fireEvent.change(emailBox(), { target: { value: "   " } });
    expect(afterValue("อีเมล")).toBeUndefined();

    completePo();
    fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
    await waitFor(() => expect(createCalls).toHaveLength(1));
    expect("supplierEmail" in (createCalls[0] as { data: Record<string, unknown> }).data).toBe(false);
  });

  it("picking a supplier FILLS the e-mail from the supplier's own (step P.3 — suppliers keep one now), over one already typed", async () => {
    stubFetch({ supplierList: [{ ...SUPPLIERS[0], email: "sales@supplier-a.co.th" }] });
    render(<PurchaseOrderPage />);
    await freshPo();

    fireEvent.change(emailBox(), { target: { value: "somjai@supply.co.th" } });
    fireEvent.click(screen.getByText("ค้นหาซัพพลายเออร์..."));
    fireEvent.click(await screen.findByText("บริษัท ก จำกัด"));
    await waitFor(() => expect((screen.getByLabelText("ชื่อบริษัทซัพพลายเออร์") as HTMLInputElement).value).toBe("บริษัท ก จำกัด"));

    expect(emailBox().value).toBe("sales@supplier-a.co.th");
    expect(afterValue("อีเมล")).toBe("sales@supplier-a.co.th");
    // …printed with the contact and phone the supplier keeps.
    expect(afterValue("ผู้ติดต่อ")).toBe("คุณสมชาย");
  });

  it("picking a supplier with NO e-mail removes the one typed, as every other supplier field is replaced — the key goes, not an empty text", async () => {
    const { createCalls } = stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();

    fireEvent.change(emailBox(), { target: { value: "somjai@supply.co.th" } });
    fireEvent.click(screen.getByText("ค้นหาซัพพลายเออร์..."));
    fireEvent.click(await screen.findByText("บริษัท ก จำกัด"));
    await waitFor(() => expect((screen.getByLabelText("ชื่อบริษัทซัพพลายเออร์") as HTMLInputElement).value).toBe("บริษัท ก จำกัด"));

    expect(emailBox().value).toBe("");
    expect(afterValue("อีเมล")).toBeUndefined();

    completePo();
    fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
    await waitFor(() => expect(createCalls).toHaveLength(1));
    expect("supplierEmail" in (createCalls[0] as { data: Record<string, unknown> }).data).toBe(false);
  });

  it("picking a supplier with no e-mail typed leaves the box empty and no อีเมล row", async () => {
    stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();

    fireEvent.click(screen.getByText("ค้นหาซัพพลายเออร์..."));
    fireEvent.click(await screen.findByText("บริษัท ก จำกัด"));
    await waitFor(() => expect((screen.getByLabelText("ชื่อบริษัทซัพพลายเออร์") as HTMLInputElement).value).toBe("บริษัท ก จำกัด"));

    expect(emailBox().value).toBe("");
    expect(afterValue("อีเมล")).toBeUndefined();
  });

  it("a saved PO shows the e-mail it was saved with on its paper (read-only: no box)", async () => {
    window.history.pushState({}, "", "/purchase-order?id=po1");
    stubFetch({
      poById: {
        po1: { id: "po1", docNo: "PO150926-22", data: { docDate: "2026-09-15", supplierCompany: "บริษัท ก จำกัด", supplierEmail: "saved@supply.co.th", items: [] }, cancelledAt: null, supersededById: null },
      },
    });
    render(<PurchaseOrderPage />);
    await waitFor(() => expect(poDocNo()).toBe("PO150926-22"));
    expect(afterValue("อีเมล")).toBe("saved@supply.co.th");
    expect(screen.queryByLabelText("อีเมลผู้ติดต่อ")).not.toBeInTheDocument();
  });
});

// ── ผู้อนุมัติ ───────────────────────────────────────────────────────────────
//
// The owner, 2026-12-17: "ผู้อนุมัติให้สามารถเลือกลายเซ็นมาจากรายชื่อเซลล์ได้ด้วย" — the approver is picked from the salespeople, as on the
// quotation; nobody picked = a blank line to sign by hand. A NEW PO starts with nobody unless a default approver is set (step P.2 — it is the quotation's
// default-approver setting, guarded in purchaseOrderJump.test.tsx; these tests have none set).

describe("ผู้อนุมัติ — the approver picked from the salespeople", () => {
  it("a NEW PO with no default approver set starts with NO approver: the picker says เซ็นมือ, the paper has no picture, and nothing of the three keys is saved", async () => {
    const { createCalls, fetchMock } = stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();

    expect(approverButton()!.textContent).toBe("ไม่ใส่ลายเซ็น (เซ็นมือ)");
    expect(approverPicture()).toBeNull();
    // The quotation's default approver IS asked for (step P.2, once) — and with none set, nobody is applied.
    await settle();
    expect(fetchMock.mock.calls.filter((c) => String(c[0]) === "/api/salespeople/default-approver")).toHaveLength(1);
    expect(approverButton()!.textContent).toBe("ไม่ใส่ลายเซ็น (เซ็นมือ)");

    completePo();
    fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
    await waitFor(() => expect(createCalls).toHaveLength(1));
    const data = (createCalls[0] as { data: Record<string, unknown> }).data;
    expect(Object.keys(data).filter((k) => /approver/i.test(k))).toEqual([]);
  });

  it("asks for the salespeople once logged in, and has a label and a hint that explain it", async () => {
    const { fetchMock } = stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();

    await waitFor(() => expect(fetchMock.mock.calls.map((c) => String(c[0]))).toContain("/api/salespeople"));
    expect(fetchMock.mock.calls.filter((c) => String(c[0]) === "/api/salespeople")).toHaveLength(1);
    // The picker sits in a section of its own, "ผู้อนุมัติ", and a label names it.
    expect(screen.getByRole("heading", { name: "ผู้อนุมัติ" })).toBeInTheDocument();
    const label = document.querySelector('label[for="po-approver"]');
    expect(label?.textContent).toBe("เลือกจากรายชื่อพนักงานขาย");
    expect(screen.getByText(/ลายเซ็นจะพิมพ์บนใบสั่งซื้อเหนือเส้นผู้อนุมัติ/)).toBeInTheDocument();
    expect(screen.getByText(/เลือก "ไม่ใส่ลายเซ็น" เพื่อเซ็นด้วยมือ/)).toBeInTheDocument();
  });

  it("offers ไม่ใส่ลายเซ็น (เซ็นมือ) first and then every salesperson, ก to ฮ, saying whether there is a picture", async () => {
    stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();

    fireEvent.click(approverButton()!);
    const panel = document.querySelector<HTMLElement>("[data-dropdown-panel]")!;
    await within(panel).findByText("คุณวิชัย ยอดขาย");
    const rows = [...panel.querySelectorAll("button")].map((b) => b.textContent ?? "");
    expect(rows).toHaveLength(4);
    expect(rows[0]).toBe("ไม่ใส่ลายเซ็น (เซ็นมือ)");
    expect(rows[1]).toContain("คุณมานะ ไม่มีลายเซ็น");
    expect(rows[1]).toContain("ยังไม่มีรูปลายเซ็น");
    expect(rows[2]).toContain("คุณวิชัย ยอดขาย");
    expect(rows[2]).toContain("มีรูปลายเซ็น");
    expect(rows[3]).toContain("คุณสมศรี อนุมัติ");
  });

  it("picking a person with a picture: the picture stands over the ผู้อนุมัติ line, and the three keys are saved", async () => {
    const { createCalls } = stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();

    await pickApprover("คุณสมศรี อนุมัติ");
    expect(approverButton()!.textContent).toBe("คุณสมศรี อนุมัติ");
    expect(approverPicture()).not.toBeNull();
    expect(approverPicture()!.getAttribute("src")).toContain("bbb222");
    // It is on OUR block of the foot — the right-hand one, where the ผู้อนุมัติ line is — never the supplier's.
    const blocks = screen.getByTestId("po-signatures").querySelectorAll(":scope > div");
    expect(blocks[0].querySelector("img")).toBeNull();
    expect(blocks[1].querySelector("img")).toBe(approverPicture());

    completePo();
    fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
    await waitFor(() => expect(createCalls).toHaveLength(1));
    const data = (createCalls[0] as { data: Record<string, unknown> }).data;
    expect(data.approverId).toBe("p2");
    expect(data.approverName).toBe("คุณสมศรี อนุมัติ");
    expect(data.approverSignatureUrl).toBe(SIG_B);
  });

  it("picking ไม่ใส่ลายเซ็น (เซ็นมือ) after a person takes the picture off, and NONE of the three keys is saved", async () => {
    const { createCalls } = stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();

    await pickApprover("คุณวิชัย ยอดขาย");
    expect(approverPicture()).not.toBeNull();

    await pickApprover("ไม่ใส่ลายเซ็น (เซ็นมือ)");
    expect(approverPicture()).toBeNull();
    expect(approverButton()!.textContent).toBe("ไม่ใส่ลายเซ็น (เซ็นมือ)");

    completePo();
    fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
    await waitFor(() => expect(createCalls).toHaveLength(1));
    const data = (createCalls[0] as { data: Record<string, unknown> }).data;
    expect(Object.keys(data).filter((k) => /approver/i.test(k))).toEqual([]);
    expect(JSON.stringify(data)).not.toContain("approver");
  });

  it("a person with NO picture: id and name only — the paper has no picture (a line to sign on)", async () => {
    const { createCalls } = stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();

    await pickApprover("คุณมานะ ไม่มีลายเซ็น");
    expect(approverButton()!.textContent).toBe("คุณมานะ ไม่มีลายเซ็น");
    expect(approverPicture()).toBeNull();

    completePo();
    fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
    await waitFor(() => expect(createCalls).toHaveLength(1));
    const data = (createCalls[0] as { data: Record<string, unknown> }).data;
    expect(data.approverId).toBe("p3");
    expect(data.approverName).toBe("คุณมานะ ไม่มีลายเซ็น");
    expect("approverSignatureUrl" in data).toBe(false);
  });

  it("changing from one person to a person with no picture leaves no old picture behind", async () => {
    stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();

    await pickApprover("คุณวิชัย ยอดขาย");
    expect(approverPicture()).not.toBeNull();
    await pickApprover("คุณมานะ ไม่มีลายเซ็น");
    expect(approverPicture()).toBeNull();
  });

  it("a list that cannot be loaded (an error answer, or no connection): just the เซ็นมือ row — and the page still works", async () => {
    for (const salespeople of ["fail", "throw"] as const) {
      const { createCalls } = stubFetch({ salespeople });
      const { unmount } = render(<PurchaseOrderPage />);
      await freshPo();
      await settle();

      fireEvent.click(approverButton()!);
      const panel = document.querySelector<HTMLElement>("[data-dropdown-panel]")!;
      expect([...panel.querySelectorAll("button")].map((b) => b.textContent)).toEqual(["ไม่ใส่ลายเซ็น (เซ็นมือ)"]);
      fireEvent.click(within(panel).getByText("ไม่ใส่ลายเซ็น (เซ็นมือ)"));

      completePo();
      fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
      await waitFor(() => expect(createCalls).toHaveLength(1));
      unmount();
    }
  });

  it("a PO that is only looked at (read-only) has NO picker — the paper shows the approver it was saved with", async () => {
    window.history.pushState({}, "", "/purchase-order?id=po1");
    stubFetch({
      poById: {
        po1: {
          id: "po1",
          docNo: "PO150926-22",
          data: {
            docDate: "2026-09-15",
            supplierCompany: "บริษัท ก จำกัด",
            items: [],
            approverId: "p1",
            approverName: "คุณวิชัย ยอดขาย",
            approverSignatureUrl: SIG_A,
          },
          cancelledAt: null,
          supersededById: null,
        },
      },
    });
    render(<PurchaseOrderPage />);
    await waitFor(() => expect(poDocNo()).toBe("PO150926-22"));

    expect(approverButton()).toBeNull();
    expect(document.querySelector('label[for="po-approver"]')).toBeNull();
    expect(approverPicture()).not.toBeNull();
    expect(approverPicture()!.getAttribute("src")).toContain("aaa111");
  });

  it("a PO saved with no approver reads as เซ็นมือ — no picture on its paper", async () => {
    window.history.pushState({}, "", "/purchase-order?id=po1");
    stubFetch({
      poById: {
        po1: { id: "po1", docNo: "PO150926-22", data: { docDate: "2026-09-15", supplierCompany: "บริษัท ก จำกัด", items: [] }, cancelledAt: null, supersededById: null },
      },
    });
    render(<PurchaseOrderPage />);
    await waitFor(() => expect(poDocNo()).toBe("PO150926-22"));
    expect(approverPicture()).toBeNull();
  });

  describe("a replacement (ออกใบใหม่แทนใบนี้) starts from the old PO", () => {
    const WITH_APPROVER = {
      id: "po1",
      docNo: "PO150926-22",
      data: {
        docDate: "2026-09-15",
        supplierCompany: "บริษัท ก จำกัด",
        supplierEmail: "somjai@supply.co.th",
        items: [{ id: "i1", name: "น็อต", qty: 1, unit: "ชิ้น", unitPrice: 100 }],
        approverId: "p2",
        approverName: "คุณสมศรี อนุมัติ",
        approverSignatureUrl: SIG_B,
      },
      cancelledAt: null,
      supersededById: null,
    };

    beforeEach(() => {
      window.history.pushState({}, "", "/purchase-order?id=po1");
    });

    it("keeps its approver and e-mail like every other field — shown in the form and sent to the supersede endpoint", async () => {
      const { supersedeCalls } = stubFetch({ poById: { po1: WITH_APPROVER } });
      render(<PurchaseOrderPage />);
      fireEvent.click(await screen.findByRole("button", { name: /ออกใบใหม่แทนใบนี้/ }));
      await screen.findByLabelText("ชื่อบริษัทซัพพลายเออร์");

      expect(approverButton()!.textContent).toBe("คุณสมศรี อนุมัติ");
      expect((screen.getByLabelText("อีเมลผู้ติดต่อ") as HTMLInputElement).value).toBe("somjai@supply.co.th");
      expect(approverPicture()).not.toBeNull();

      completePo();
      fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
      await waitFor(() => expect(supersedeCalls).toHaveLength(1));
      const data = (supersedeCalls[0].body as { data: Record<string, unknown> }).data;
      expect(data.approverId).toBe("p2");
      expect(data.approverName).toBe("คุณสมศรี อนุมัติ");
      expect(data.approverSignatureUrl).toBe(SIG_B);
      expect(data.supplierEmail).toBe("somjai@supply.co.th");
    });

    it("the approver can be changed on the replacement, and the old one is not sent", async () => {
      const { supersedeCalls } = stubFetch({ poById: { po1: WITH_APPROVER } });
      render(<PurchaseOrderPage />);
      fireEvent.click(await screen.findByRole("button", { name: /ออกใบใหม่แทนใบนี้/ }));
      await screen.findByLabelText("ชื่อบริษัทซัพพลายเออร์");

      await pickApprover("คุณวิชัย ยอดขาย");
      completePo();
      fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
      await waitFor(() => expect(supersedeCalls).toHaveLength(1));
      const data = (supersedeCalls[0].body as { data: Record<string, unknown> }).data;
      expect(data.approverId).toBe("p1");
      expect(data.approverSignatureUrl).toBe(SIG_A);
    });

    it("an approver who has left the list is still SHOWN, by the name saved — never as blank — and choosing it again changes nothing", async () => {
      const gone = { ...WITH_APPROVER, data: { ...WITH_APPROVER.data, approverId: "gone", approverName: "คุณอดีต ลาออก" } };
      const { supersedeCalls } = stubFetch({ poById: { po1: gone } });
      render(<PurchaseOrderPage />);
      fireEvent.click(await screen.findByRole("button", { name: /ออกใบใหม่แทนใบนี้/ }));
      await screen.findByLabelText("ชื่อบริษัทซัพพลายเออร์");
      await waitFor(() => expect(approverButton()!.textContent).toBe("คุณอดีต ลาออก"));

      // The stored row says so, and picking it again is not a change.
      fireEvent.click(approverButton()!);
      const panel = document.querySelector<HTMLElement>("[data-dropdown-panel]")!;
      expect(within(panel).getByText("ไม่อยู่ในรายชื่อพนักงานขายแล้ว")).toBeInTheDocument();
      fireEvent.click(within(panel).getByText("คุณอดีต ลาออก"));

      completePo();
      fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
      await waitFor(() => expect(supersedeCalls).toHaveLength(1));
      const data = (supersedeCalls[0].body as { data: Record<string, unknown> }).data;
      expect(data.approverId).toBe("gone");
      expect(data.approverName).toBe("คุณอดีต ลาออก");
      expect(data.approverSignatureUrl).toBe(SIG_B);
    });
  });

  it("+ สร้างใบใหม่ starts again with nobody: the approver and the e-mail of the PO before are not carried over", async () => {
    stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();
    await pickApprover("คุณวิชัย ยอดขาย");
    fireEvent.change(screen.getByLabelText("อีเมลผู้ติดต่อ"), { target: { value: "somjai@supply.co.th" } });
    expect(approverPicture()).not.toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "+ สร้างใบใหม่" }));
    // P.5: the PO in the form has unsaved work, so the leave guard asks before it is thrown away.
    fireEvent.click(await screen.findByRole("button", { name: /ออกโดยไม่บันทึก/ }));
    await waitFor(() => expect(approverButton()!.textContent).toBe("ไม่ใส่ลายเซ็น (เซ็นมือ)"));
    expect(approverPicture()).toBeNull();
    expect((screen.getByLabelText("อีเมลผู้ติดต่อ") as HTMLInputElement).value).toBe("");
  });
});
