/**
 * /purchase-order — step P.2: the page's own wiring of what step P.1 made (poChecks / poPaper / the paper's `jumps`), modelled on the quotation
 * builder (app/quotation/page.tsx):
 *   • a click on a part of the paper jumps to its box in the form (a viewed PO has no jumps at all);
 *   • the summary bar lists what is missing, each a jump, and the boxes that still lack something are drawn red once the admin was sent to one;
 *   • ONLY two things hold back a save, a print and a PDF — no supplier name, no items (a pop-up, nothing saved); anything else only ASKS first
 *     ("จะทำต่อเลย หรือกลับไปแก้") — the save button too, not only print and PDF — and the answer "go on" does not ask a second time;
 *   • วันที่อนุมัติ, a date box beside the approver's picker; a new PO has NO default terms; a new PO gets the DEFAULT APPROVER.
 *
 * What the paper prints is guarded in purchaseOrderPaper.test.tsx; the missing-list itself in lib/poChecks.test.ts; the rest of the page in
 * purchaseOrder.test.tsx.
 */
import { render, screen, fireEvent, waitFor, within, configure } from "@testing-library/react";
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
vi.mock("@/app/quotation/paperPdf", () => ({
  paperToPdf: async () => {
    events.push("pdf");
    return { save: (name: string) => events.push(`save:${name}`) };
  },
}));

import PurchaseOrderPage from "@/app/purchase-order/page";

// Under the full parallel run with coverage (the pre-push hook) a starved
// worker has missed testing-library's 1 s default wait, e.g. for a save that
// is still running. A few tests here wait for something to go away (a
// `queryBy...` to turn null); that wait ends the moment it is gone, and no
// test relies on a wait running out to prove something never appears, so a
// longer ceiling costs the passing tests nothing. The test's own limit is
// raised with it: a test that chains several 5 s waits can outlast even the
// project's 15 s default.
configure({ asyncUtilTimeout: 5_000 });
vi.setConfig({ testTimeout: 30_000 });

const SIG_A = "https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/signatures/aaa111.png";
const SIG_B = "https://res.cloudinary.com/demo/image/upload/v2/samples/mycom/signatures/bbb222.png";

const SUPPLIERS = [
  { id: "s1", companyName: "บริษัท ก จำกัด", contactName: "คุณสมชาย", phone: "020000000", address: "ที่อยู่ ก", taxId: "0105500000000", createdAt: "2026-01-01" },
];

const SALESPEOPLE = [
  { id: "p1", name: "คุณวิชัย ยอดขาย", signatureUrl: SIG_A },
  { id: "p2", name: "คุณสมศรี อนุมัติ", signatureUrl: SIG_B },
  { id: "p3", name: "คุณมานะ ไม่มีลายเซ็น", signatureUrl: null },
];

/** A saved PO (opened with ?id=po1): a supplier and one item, and nothing else — it lacks plenty, and is only looked at. */
const SAVED = {
  id: "po1",
  docNo: "PO150926-22",
  data: { docDate: "2026-09-15", supplierCompany: "บริษัท ก จำกัด", items: [{ id: "i1", name: "น็อต", qty: 1, unit: "ชิ้น", unitPrice: 100 }] },
  cancelledAt: null,
  supersededById: null,
};

interface RouteOptions {
  poById?: Record<string, unknown>;
  createResponses?: Array<{ status: number; body: unknown }>;
  supersedeResponses?: Array<{ status: number; body: unknown }>;
  /** GET /api/salespeople: the list, or "fail" / "throw". */
  salespeople?: unknown[] | "fail" | "throw";
  /** GET /api/salespeople/default-approver: the answer's body, or "fail" (an error answer) / "throw" (no connection). */
  defaultApprover?: unknown;
  /** The default-approver answer waits for this. */
  holdDefault?: Promise<void>;
  /** The salespeople's answer waits for this. */
  holdSalespeople?: Promise<void>;
}

function stubFetch({
  poById = {},
  createResponses = [{ status: 200, body: { id: "created" } }],
  supersedeResponses = [{ status: 200, body: { id: "new-po" } }],
  salespeople = SALESPEOPLE,
  defaultApprover = { salespersonId: null },
  holdDefault,
  holdSalespeople,
}: RouteOptions = {}) {
  const createCalls: { id: string; docNo: string; data: Record<string, unknown> }[] = [];
  const supersedeCalls: { oldId: string; body: { id: string; data: Record<string, unknown> } }[] = [];

  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);

    if (url.startsWith("/api/suppliers")) {
      return { ok: true, status: 200, json: async () => SUPPLIERS } as unknown as Response;
    }
    if (url === "/api/salespeople") {
      if (holdSalespeople) await holdSalespeople;
      if (salespeople === "throw") throw new Error("offline");
      if (salespeople === "fail") return { ok: false, status: 500, json: async () => ({ error: "x" }) } as unknown as Response;
      return { ok: true, status: 200, json: async () => salespeople } as unknown as Response;
    }
    if (url === "/api/salespeople/default-approver") {
      if (holdDefault) await holdDefault;
      if (defaultApprover === "throw") throw new Error("offline");
      if (defaultApprover === "fail") return { ok: false, status: 500, json: async () => ({ error: "x" }) } as unknown as Response;
      return { ok: true, status: 200, json: async () => defaultApprover } as unknown as Response;
    }
    if (url === "/api/settings/company-profile") {
      return { ok: true, status: 200, json: async () => ({ phone: "062-000-0000", addressDisplay: "ที่อยู่จากการตั้งค่า" }) } as unknown as Response;
    }
    if (url.startsWith("/api/purchase-orders/docnos")) {
      return { ok: true, status: 200, json: async () => [] } as unknown as Response;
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
    if (url === "/api/purchase-orders") {
      return { ok: true, status: 200, json: async () => [] } as unknown as Response;
    }
    return { ok: true, status: 200, json: async () => [] } as unknown as Response;
  });
  vi.stubGlobal("fetch", fetchMock);
  return { fetchMock, createCalls, supersedeCalls };
}

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => (resolve = r));
  return { promise, resolve };
}

// ── Reading the page ─────────────────────────────────────────────────────────

const settle = (ms = 100) => new Promise((r) => setTimeout(r, ms));
const box = (id: string) => document.getElementById(id) as HTMLInputElement;
const type = (id: string, value: string) => fireEvent.change(box(id), { target: { value } });
const focusedId = () => (document.activeElement as HTMLElement | null)?.id ?? "";
const sheetEl = () => document.querySelector<HTMLElement>('[data-testid="po-copy-original"] [data-testid="po-sheet"]')!;
/** The value cell of a row of the ruled box under the title, found by its label. */
const detailValue = (label: string) => [...sheetEl().querySelectorAll("dl.bn-details dt")].find((el) => el.textContent === label)!.nextElementSibling as HTMLElement;
/** The value cell of a row UNDER the box (the supplier's contact, phone, e-mail), found by its label. */
const afterValue = (label: string) =>
  [...sheetEl().querySelectorAll("dl.bn-details-after dt")].find((el) => el.textContent === label)!.nextElementSibling as HTMLElement;
const signatureBlocks = () => [...(document.querySelector('[data-testid="po-signatures"]') as HTMLElement).children] as HTMLElement[];
const approverPicture = () => document.querySelector<HTMLImageElement>('[data-testid="po-signatures"] img[data-bn-signature]');
const approverButton = () => document.getElementById("po-approver") as HTMLButtonElement | null;

const downloadButton = () => screen.getByRole("button", { name: /ดาวน์โหลด PDF|กำลังสร้าง/ }) as HTMLButtonElement;
const printButton = () => screen.getByRole("button", { name: /พิมพ์$|กำลังเตรียมพิมพ์/ }) as HTMLButtonElement;
const saveButton = () => screen.getByRole("button", { name: "บันทึก" }) as HTMLButtonElement;
/** The summary bar's "ยังขาด N อย่าง" button. */
const barButton = () => screen.getByRole("button", { name: /^ยังขาด \d+ อย่าง$/ });
const barText = () => screen.getByTestId("quote-summary-bar").textContent ?? "";

/** The id of the form's first item (the cards are `po-item-<id>`). */
function firstItemId(): string {
  const nameBox = document.querySelector('[id^="po-item-"][id$="-name"]') as HTMLElement;
  return nameBox.id.slice("po-item-".length, -"-name".length);
}

/** A fresh PO, ready: the number minted and the form on screen. Answers the number. */
async function freshPo(): Promise<string> {
  const docNoBox = (await screen.findByLabelText("เลขที่ใบสั่งซื้อ")) as HTMLInputElement;
  await waitFor(() => expect(docNoBox.value).toMatch(/^PO\d{6}-\d{2}$/));
  return docNoBox.value;
}

/** Open the approver's picker and click the row with this label (waits for the row — the salespeople may still be on their way). */
async function pickApprover(label: string) {
  fireEvent.click(approverButton()!);
  const panel = document.querySelector<HTMLElement>("[data-dropdown-panel]")!;
  fireEvent.click(await within(panel).findByText(label));
}

/** Fill the one item row. */
function fillItem() {
  fireEvent.change(screen.getByLabelText("ชื่อรายการ 1"), { target: { value: "น็อตหกเหลี่ยม" } });
  fireEvent.change(screen.getByLabelText("จำนวน 1"), { target: { value: "10" } });
  fireEvent.change(screen.getByLabelText("ราคาต่อหน่วย 1"), { target: { value: "5" } });
}

/** Everything the missing-list asks about is filled: nothing is missing, so a save, a print and a PDF ask nothing. `withApprovedDate: false` leaves
 *  the approver's date out (a new PO has none). */
function fillEverything({ withApprovedDate = true }: { withApprovedDate?: boolean } = {}) {
  type("po-delivery-date", "2026-12-30");
  type("po-issued-by", "คุณวิชัย");
  type("po-supplier-company", "บริษัท ทดสอบ จำกัด");
  type("po-supplier-contact", "สมใจ");
  type("po-supplier-phone", "0812345678");
  type("po-supplier-address", "1 ถนนทดสอบ");
  type("po-supplier-tax-id", "0105500000000");
  fillItem();
  type("po-payment-terms", "เครดิต 30 วัน");
  type("po-delivery-terms", "ส่งภายใน 7 วัน");
  if (withApprovedDate) type("po-approved-date", "2026-12-17");
}

/** The pop-up of the two blockers. */
const requiredDialog = () => screen.queryByRole("alertdialog", { name: "กรอกข้อมูลให้ครบก่อน" });
/** The question the warnings ask (a ConfirmDialog). */
const askTitle = () => screen.queryByText("ยังขาดข้อมูลบางอย่าง");

/** document.title at the moment window.print() was called. */
let printSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  auth = { isLoggedIn: true, isLoading: false };
  events.length = 0;
  printSpy = vi.spyOn(window, "print").mockImplementation(() => {
    events.push("print");
  });
});

afterEach(() => {
  printSpy.mockRestore();
  delete (document as unknown as { fonts?: unknown }).fonts;
  window.history.pushState({}, "", "/purchase-order");
  vi.unstubAllGlobals();
});

// ── The ids of the form ──────────────────────────────────────────────────────

describe("the form's sections and boxes have ids (the targets of every jump)", () => {
  it("every section and every box listed for the jumps is there on a fresh PO, item boxes included", async () => {
    stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();
    const itemId = firstItemId();

    for (const id of [
      "po-section-document", "po-section-supplier", "po-section-items", "po-section-totals", "po-section-terms", "po-section-approver",
      "po-doc-no", "po-doc-date", "po-delivery-date", "po-issued-by",
      "po-supplier-company", "po-supplier-contact", "po-supplier-phone", "po-supplier-email", "po-supplier-address", "po-supplier-tax-id",
      "po-add-item", "po-discount", "po-payment-terms", "po-delivery-terms", "po-note", "po-approver", "po-approved-date",
      `po-item-${itemId}`, `po-item-${itemId}-name`, `po-item-${itemId}-qty`, `po-item-${itemId}-price`,
    ]) {
      expect(document.getElementById(id), id).not.toBeNull();
    }
  });

  it("the ids are on the right elements — the same boxes the existing aria-labels name", async () => {
    stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();
    const itemId = firstItemId();

    expect(box("po-doc-no")).toBe(screen.getByLabelText("เลขที่ใบสั่งซื้อ"));
    expect(box("po-supplier-company")).toBe(screen.getByLabelText("ชื่อบริษัทซัพพลายเออร์"));
    expect(box("po-supplier-email")).toBe(screen.getByLabelText("อีเมลผู้ติดต่อ"));
    expect(box(`po-item-${itemId}-name`)).toBe(screen.getByLabelText("ชื่อรายการ 1"));
    expect(box(`po-item-${itemId}-qty`)).toBe(screen.getByLabelText("จำนวน 1"));
    expect(box(`po-item-${itemId}-price`)).toBe(screen.getByLabelText("ราคาต่อหน่วย 1"));
    expect(box("po-add-item").textContent).toBe("+ เพิ่มรายการ");
    expect(box("po-approver").tagName).toBe("BUTTON");
    expect(box("po-doc-date").type).toBe("date");
    expect(box("po-delivery-date").type).toBe("date");
    // Each box sits in its section.
    expect(document.getElementById("po-section-document")!.contains(box("po-doc-no"))).toBe(true);
    expect(document.getElementById("po-section-supplier")!.contains(box("po-supplier-tax-id"))).toBe(true);
    expect(document.getElementById("po-section-items")!.contains(box("po-add-item"))).toBe(true);
    expect(document.getElementById("po-section-items")!.contains(document.getElementById(`po-item-${itemId}`))).toBe(true);
    expect(document.getElementById(`po-item-${itemId}`)!.contains(box(`po-item-${itemId}-price`))).toBe(true);
    expect(document.getElementById("po-section-totals")!.contains(box("po-discount"))).toBe(true);
    expect(document.getElementById("po-section-terms")!.contains(box("po-note"))).toBe(true);
    expect(document.getElementById("po-section-approver")!.contains(box("po-approved-date"))).toBe(true);
  });

  it("an item added later has its own card and boxes", async () => {
    stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();
    fireEvent.click(box("po-add-item"));
    const ids = [...document.querySelectorAll('[id^="po-item-"][id$="-name"]')].map((el) => el.id.slice("po-item-".length, -"-name".length));
    expect(ids).toHaveLength(2);
    expect(ids[0]).not.toBe(ids[1]);
    for (const id of ids) {
      expect(document.getElementById(`po-item-${id}`)).not.toBeNull();
      expect(document.getElementById(`po-item-${id}-qty`)).not.toBeNull();
      expect(document.getElementById(`po-item-${id}-price`)).not.toBeNull();
    }
  });
});

// ── A click on the paper ─────────────────────────────────────────────────────

describe("a click on a part of the paper jumps to its box in the form", () => {
  /** A fresh PO with the contact, phone, e-mail and the terms typed, so every part of the paper is on it. */
  async function paperWithEverything() {
    stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();
    fillEverything();
    type("po-supplier-email", "somjai@supply.co.th");
  }

  it("the supplier's block → the supplier's company box, and so does the supplier's own signature block", async () => {
    await paperWithEverything();
    fireEvent.click(sheetEl().querySelector(".bn-customer") as HTMLElement);
    expect(focusedId()).toBe("po-supplier-company");

    box("po-issued-by").focus();
    fireEvent.click(signatureBlocks()[0].querySelector("p") as HTMLElement);
    expect(focusedId()).toBe("po-supplier-company");
  });

  it("each row of the ruled box → its box, on the label AND on the value", async () => {
    await paperWithEverything();
    for (const [label, id] of [
      ["เลขที่", "po-doc-no"],
      ["วันที่", "po-doc-date"],
      ["กำหนดรับสินค้า", "po-delivery-date"],
      ["ผู้สั่งซื้อ", "po-issued-by"],
    ]) {
      box("po-supplier-tax-id").focus();
      fireEvent.click(detailValue(label));
      expect(focusedId(), `${label} (value)`).toBe(id);

      box("po-supplier-tax-id").focus();
      fireEvent.click(detailValue(label).previousElementSibling as HTMLElement);
      expect(focusedId(), `${label} (label)`).toBe(id);
    }
  });

  it("the rows under the box → the supplier's contact, phone and e-mail", async () => {
    await paperWithEverything();
    for (const [label, id] of [
      ["ผู้ติดต่อ", "po-supplier-contact"],
      ["เบอร์โทร", "po-supplier-phone"],
      ["อีเมล", "po-supplier-email"],
    ]) {
      box("po-issued-by").focus();
      fireEvent.click(afterValue(label));
      expect(focusedId(), label).toBe(id);
    }
  });

  it("the items' table head → the + เพิ่มรายการ button; an item's row → that item's name box", async () => {
    await paperWithEverything();
    fireEvent.click(sheetEl().querySelector("table.bn-items thead") as HTMLElement);
    expect(focusedId()).toBe("po-add-item");

    fireEvent.click(box("po-add-item")); // a second item, empty
    const ids = [...document.querySelectorAll('[id^="po-item-"][id$="-name"]')].map((el) => el.id);
    expect(ids).toHaveLength(2);
    const rows = [...sheetEl().querySelectorAll("tr.bn-row")];
    expect(rows).toHaveLength(2);
    fireEvent.click(rows[0].querySelector("td") as HTMLElement);
    expect(focusedId()).toBe(ids[0]);
    fireEvent.click(rows[1].querySelector("td") as HTMLElement);
    expect(focusedId()).toBe(ids[1]);
  });

  it("the totals → the bill discount box", async () => {
    await paperWithEverything();
    fireEvent.click(screen.getByTestId("po-paper-totals"));
    expect(focusedId()).toBe("po-discount");
  });

  it("the หมายเหตุ block (it holds the terms and the note) → the payment terms box", async () => {
    await paperWithEverything();
    fireEvent.click(sheetEl().querySelector(".bn-note") as HTMLElement);
    expect(focusedId()).toBe("po-payment-terms");
  });

  it("our signature block → the approver's picker; its date box → the approved-date box", async () => {
    await paperWithEverything();
    fireEvent.click(signatureBlocks()[1].querySelector("p") as HTMLElement);
    expect(focusedId()).toBe("po-approver");

    box("po-issued-by").focus();
    fireEvent.click(document.querySelector('[data-jump="approvedDate"] .bn-sig-line') as HTMLElement);
    expect(focusedId()).toBe("po-approved-date");
    box("po-issued-by").focus();
    fireEvent.click(document.querySelector('[data-jump="approvedDate"]') as HTMLElement);
    expect(focusedId()).toBe("po-approved-date");
  });

  it("a click on the paper only goes to the box: no box turns red and no list of problems opens by itself", async () => {
    stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();
    fireEvent.click(sheetEl().querySelector(".bn-customer") as HTMLElement);
    expect(focusedId()).toBe("po-supplier-company");
    expect(document.querySelectorAll('[data-testid^="problem-"]')).toHaveLength(0);
    expect(box("po-supplier-company").className).not.toContain("border-red-400");
  });

  it("a click while text is selected (to copy it) goes nowhere", async () => {
    await paperWithEverything();
    box("po-issued-by").focus();
    const selection = vi.spyOn(window, "getSelection").mockReturnValue({ toString: () => "ข้อความที่เลือก" } as unknown as Selection);
    fireEvent.click(sheetEl().querySelector(".bn-customer") as HTMLElement);
    selection.mockRestore();
    expect(focusedId()).toBe("po-issued-by");
  });

  it("a click on a part that leads nowhere (the title) does nothing", async () => {
    await paperWithEverything();
    box("po-issued-by").focus();
    fireEvent.click(within(sheetEl()).getByText("ใบสั่งซื้อ"));
    expect(focusedId()).toBe("po-issued-by");
  });

  it("the paper's wrapper wears the hover hint — cursor and a dashed outline — only under `.po-preview-live`", async () => {
    stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();
    const wrapper = document.getElementById("po-paper-live")!;
    expect(wrapper.classList.contains("po-preview-live")).toBe(true);
    expect(wrapper.contains(document.querySelector('[data-testid="po-paper"]'))).toBe(true);
    const css = [...document.querySelectorAll("style")].map((s) => s.textContent ?? "").join("\n");
    expect(css).toMatch(/\.po-preview-live \[data-jump\]\s*\{[^}]*cursor:\s*pointer/);
    expect(css).toMatch(/\.po-preview-live \[data-jump\]:hover\s*\{[^}]*outline:\s*2px dashed/);
  });
});

describe("a PO that is only looked at (?id=) has no jumps", () => {
  it("no part of the paper carries a data-jump, the wrapper is not the live one, and a click does nothing", async () => {
    window.history.pushState({}, "", "/purchase-order?id=po1");
    stubFetch({ poById: { po1: SAVED } });
    render(<PurchaseOrderPage />);
    await waitFor(() => expect(detailValue("เลขที่").textContent).toBe("PO150926-22"));

    expect(document.querySelectorAll("[data-jump]")).toHaveLength(0);
    const wrapper = document.getElementById("po-paper-live")!;
    expect(wrapper.classList.contains("po-preview-live")).toBe(false);
    fireEvent.click(sheetEl().querySelector(".bn-customer") as HTMLElement);
    expect(document.activeElement).toBe(document.body);
    // …and no form, no summary bar.
    expect(screen.queryByTestId("quote-summary-bar")).toBeNull();
  });
});

// ── The summary bar ──────────────────────────────────────────────────────────

describe("the summary bar under the form", () => {
  it("shows the money as it stands, and how many things are still missing", async () => {
    stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();

    // A fresh PO: the supplier's name, the date wanted, the buyer, the supplier's contact / phone / address / tax id, the item's name and price,
    // the two terms and the approver's date — twelve.
    expect(barButton().textContent).toBe("ยังขาด 12 อย่าง");

    type("po-supplier-company", "บริษัท ทดสอบ จำกัด");
    expect(barButton().textContent).toBe("ยังขาด 11 อย่าง");
    fillItem();
    expect(barButton().textContent).toBe("ยังขาด 9 อย่าง");
    // 10 × 5.00 = 50.00, VAT 7 % = 3.50.
    expect(barText()).toContain("รวม 50.00");
    expect(barText()).toContain("VAT 7% 3.50");
    expect(barText()).toContain("สุทธิ 53.50 บาท");

    fireEvent.click(screen.getByRole("checkbox"));
    expect(barText()).not.toContain("VAT");
    expect(barText()).toContain("สุทธิ 50.00 บาท");
  });

  it("is sticky at the bottom of the form column, and has no problems button when nothing is missing", async () => {
    stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();
    const bar = screen.getByTestId("quote-summary-bar");
    expect(bar.className).toContain("sticky");
    // P.5: the sections sit in a <fieldset> (locked while a draft is on offer) and the bar is OUTSIDE it, at the bottom of the same form pane.
    expect(document.getElementById("po-edit-pane")!.contains(bar)).toBe(true);
    expect(box("po-section-approver").closest("fieldset")!.contains(bar)).toBe(false);
    fillEverything();
    expect(screen.queryByRole("button", { name: /^ยังขาด \d+ อย่าง$/ })).toBeNull();
    expect(barText()).toContain("สุทธิ 53.50 บาท");
  });

  it("the list: a problem is a jump to its box, which shows its red line", async () => {
    stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();

    fireEvent.click(barButton());
    fireEvent.click(screen.getByRole("button", { name: "ยังไม่ได้ใส่ชื่อผู้จำหน่าย" }));
    expect(focusedId()).toBe("po-supplier-company");
    expect(screen.getByTestId("problem-supplier").textContent).toBe("ยังไม่ได้ใส่ชื่อผู้จำหน่าย");
    expect(box("po-supplier-company").className).toContain("border-red-400");
    // Every other box that lacks something is red too, from now on.
    expect(screen.getByTestId("problem-deliveryDate")).toBeInTheDocument();
    expect(screen.getByTestId("problem-issuedBy")).toBeInTheDocument();
    expect(box("po-delivery-date").className).toContain("border-red-400");
    // …and the ones that lack nothing are not.
    expect(box("po-doc-no").className).not.toContain("border-red-400");
    expect(screen.queryByTestId("problem-document")).toBeNull();
  });

  it("each problem's jump lands in ITS box — the supplier's four, the dates, the buyer, the terms and the approver's date", async () => {
    stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();

    for (const [text, id] of [
      ["ยังไม่ได้ใส่ชื่อผู้ติดต่อของผู้จำหน่าย", "po-supplier-contact"],
      ["ยังไม่ได้ใส่เบอร์โทรผู้จำหน่าย", "po-supplier-phone"],
      ["ยังไม่ได้ใส่ที่อยู่ผู้จำหน่าย", "po-supplier-address"],
      ["ยังไม่ได้ใส่เลขผู้เสียภาษีของผู้จำหน่าย", "po-supplier-tax-id"],
      ["ยังไม่ได้ใส่วันที่ต้องการรับสินค้า", "po-delivery-date"],
      ["ยังไม่ได้ใส่ชื่อผู้สั่งซื้อ", "po-issued-by"],
      ["ยังไม่ได้ใส่เงื่อนไขการชำระเงิน", "po-payment-terms"],
      ["ยังไม่ได้ใส่เงื่อนไขการส่งมอบ", "po-delivery-terms"],
      ["ยังไม่ได้ใส่วันที่อนุมัติ", "po-approved-date"],
    ]) {
      box("po-doc-no").focus();
      fireEvent.click(barButton());
      fireEvent.click(screen.getByRole("button", { name: text }));
      expect(focusedId(), text).toBe(id);
    }
  });

  it("an item's problems jump to the item's own name, quantity and price boxes, each with its short red line", async () => {
    stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();
    const itemId = firstItemId();
    fireEvent.change(screen.getByLabelText("จำนวน 1"), { target: { value: "0" } });

    fireEvent.click(barButton());
    fireEvent.click(screen.getByRole("button", { name: "รายการที่ 1: ยังไม่มีชื่อ" }));
    expect(focusedId()).toBe(`po-item-${itemId}-name`);
    expect(screen.getByTestId(`problem-name:${itemId}`).textContent).toBe("ยังไม่มีชื่อ");
    expect(screen.getByTestId(`problem-qty:${itemId}`).textContent).toBe("จำนวนเป็น 0");
    expect(screen.getByTestId(`problem-price:${itemId}`).textContent).toBe("ราคาเป็น 0");
    expect(box(`po-item-${itemId}-qty`).className).toContain("border-red-400");

    fireEvent.click(barButton());
    fireEvent.click(screen.getByRole("button", { name: "รายการที่ 1: จำนวนเป็น 0" }));
    expect(focusedId()).toBe(`po-item-${itemId}-qty`);
    fireEvent.click(barButton());
    fireEvent.click(screen.getByRole("button", { name: "รายการที่ 1: ราคาเป็น 0" }));
    expect(focusedId()).toBe(`po-item-${itemId}-price`);
  });

  it("with no items the problem leads to the + เพิ่มรายการ button, which is marked", async () => {
    stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();
    type("po-supplier-company", "บริษัท ทดสอบ จำกัด");
    fireEvent.click(screen.getByTitle("ลบรายการ"));

    fireEvent.click(barButton());
    fireEvent.click(screen.getByRole("button", { name: "ยังไม่มีรายการสินค้า" }));
    expect(focusedId()).toBe("po-add-item");
    expect(screen.getByTestId("problem-items").textContent).toBe("ยังไม่มีรายการสินค้า");
    expect(box("po-add-item").className).toContain("border-red-400");
  });

  it("the document's number and date are marked only when THAT box is blank", async () => {
    stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();
    fireEvent.change(box("po-doc-no"), { target: { value: "" } });

    fireEvent.click(barButton());
    fireEvent.click(screen.getByRole("button", { name: "ยังไม่มีเลขที่หรือวันที่" }));
    // The number is blank: it is the box that is gone to, and the only one marked.
    expect(focusedId()).toBe("po-doc-no");
    const lines = screen.getAllByTestId("problem-document");
    expect(lines).toHaveLength(1);
    expect(box("po-doc-no").parentElement!.contains(lines[0])).toBe(true);
    expect(box("po-doc-no").className).toContain("border-red-400");
    expect(box("po-doc-date").className).not.toContain("border-red-400");

    // The number is typed, the date is blank: now it is the DATE that is gone to and marked.
    type("po-doc-no", "PO-1");
    type("po-doc-date", "");
    fireEvent.click(barButton());
    fireEvent.click(screen.getByRole("button", { name: "ยังไม่มีเลขที่หรือวันที่" }));
    expect(focusedId()).toBe("po-doc-date");
    expect(screen.getAllByTestId("problem-document")).toHaveLength(1);
    expect(box("po-doc-date").className).toContain("border-red-400");
    expect(box("po-doc-no").className).not.toContain("border-red-400");
  });

  it("a mark goes away the moment its box is filled; the others stay until theirs are", async () => {
    stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();
    fireEvent.click(barButton());
    fireEvent.click(screen.getByRole("button", { name: "ยังไม่ได้ใส่ชื่อผู้จำหน่าย" }));
    expect(screen.getByTestId("problem-supplier")).toBeInTheDocument();

    type("po-supplier-company", "บริษัท ทดสอบ จำกัด");
    expect(screen.queryByTestId("problem-supplier")).toBeNull();
    expect(box("po-supplier-company").className).not.toContain("border-red-400");
    expect(screen.getByTestId("problem-deliveryDate")).toBeInTheDocument();
  });

  it("the marking ends when nothing is missing any more — a lack that comes back later is not red until the admin is sent to it again", async () => {
    stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();
    fireEvent.click(barButton());
    fireEvent.click(screen.getByRole("button", { name: "ยังไม่ได้ใส่ชื่อผู้จำหน่าย" }));
    expect(document.querySelectorAll('[data-testid^="problem-"]').length).toBeGreaterThan(0);

    fillEverything();
    expect(document.querySelectorAll('[data-testid^="problem-"]')).toHaveLength(0);

    type("po-delivery-date", "");
    expect(barButton().textContent).toBe("ยังขาด 1 อย่าง");
    expect(document.querySelectorAll('[data-testid^="problem-"]')).toHaveLength(0);
    expect(box("po-delivery-date").className).not.toContain("border-red-400");
  });

  it("the marking ends with the PO on screen: + สร้างใบใหม่ starts a new one with no red boxes", async () => {
    stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();
    fireEvent.click(barButton());
    fireEvent.click(screen.getByRole("button", { name: "ยังไม่ได้ใส่ชื่อผู้จำหน่าย" }));
    expect(screen.getByTestId("problem-supplier")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "+ สร้างใบใหม่" }));
    await waitFor(() => expect(screen.queryByTestId("problem-supplier")).toBeNull());
    expect(document.querySelectorAll('[data-testid^="problem-"]')).toHaveLength(0);
  });
});

// ── The two blockers ─────────────────────────────────────────────────────────

describe("no supplier name, or no items: a pop-up, and NOTHING is saved, printed or made", () => {
  it("บันทึก with no supplier name opens the pop-up (an alert dialog) listing it — no POST — and ไปกรอก closes it and goes to the supplier's box", async () => {
    const { createCalls } = stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();
    fillItem();

    fireEvent.click(saveButton());
    const dialog = await screen.findByRole("alertdialog", { name: "กรอกข้อมูลให้ครบก่อน" });
    expect(within(dialog).getByText("ยังไม่ได้ใส่ชื่อผู้จำหน่าย")).toBeInTheDocument();
    // The focus starts on ไปกรอก; the question about warnings is NOT stacked on it.
    expect(document.activeElement).toBe(within(dialog).getByRole("button", { name: "ไปกรอก" }));
    expect(askTitle()).toBeNull();
    await settle();
    expect(createCalls).toHaveLength(0);
    expect(events).toEqual([]);

    fireEvent.click(within(dialog).getByRole("button", { name: "ไปกรอก" }));
    expect(requiredDialog()).toBeNull();
    await waitFor(() => expect(focusedId()).toBe("po-supplier-company"));
    // The red marks are on, as after กลับไปแก้.
    expect(screen.getByTestId("problem-supplier")).toBeInTheDocument();
    expect(createCalls).toHaveLength(0);
  });

  it("บันทึก with no items opens it too, and ไปกรอก goes to the + เพิ่มรายการ button — the old toast is gone", async () => {
    const { createCalls } = stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();
    type("po-supplier-company", "บริษัท ทดสอบ จำกัด");
    fireEvent.click(screen.getByTitle("ลบรายการ"));

    fireEvent.click(saveButton());
    const dialog = await screen.findByRole("alertdialog", { name: "กรอกข้อมูลให้ครบก่อน" });
    expect(within(dialog).getByText("ยังไม่มีรายการสินค้า")).toBeInTheDocument();
    expect(within(dialog).queryByText("ยังไม่ได้ใส่ชื่อผู้จำหน่าย")).toBeNull();
    expect(screen.queryByText(/กรุณาเพิ่มรายการสินค้าอย่างน้อย 1 รายการ/)).toBeNull();

    fireEvent.click(within(dialog).getByRole("button", { name: "ไปกรอก" }));
    await waitFor(() => expect(focusedId()).toBe("po-add-item"));
    await settle();
    expect(createCalls).toHaveLength(0);
  });

  it("both missing: both are listed, and ไปกรอก goes to the FIRST (the supplier's name)", async () => {
    stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();
    fireEvent.click(screen.getByTitle("ลบรายการ"));

    fireEvent.click(saveButton());
    const dialog = await screen.findByRole("alertdialog", { name: "กรอกข้อมูลให้ครบก่อน" });
    expect([...dialog.querySelectorAll("li")].map((li) => li.textContent)).toEqual(["ยังไม่ได้ใส่ชื่อผู้จำหน่าย", "ยังไม่มีรายการสินค้า"]);
    fireEvent.click(within(dialog).getByRole("button", { name: "ไปกรอก" }));
    await waitFor(() => expect(focusedId()).toBe("po-supplier-company"));
  });

  it("ปิด only closes it — nothing is saved and no box is gone to; Esc closes it too", async () => {
    const { createCalls } = stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();
    fillItem();

    fireEvent.click(saveButton());
    const dialog = await screen.findByRole("alertdialog", { name: "กรอกข้อมูลให้ครบก่อน" });
    fireEvent.click(within(dialog).getByRole("button", { name: "ปิด" }));
    expect(requiredDialog()).toBeNull();
    expect(focusedId()).not.toBe("po-supplier-company");
    expect(document.querySelectorAll('[data-testid^="problem-"]')).toHaveLength(0);

    fireEvent.click(saveButton());
    await screen.findByRole("alertdialog", { name: "กรอกข้อมูลให้ครบก่อน" });
    fireEvent.keyDown(document, { key: "Escape" });
    expect(requiredDialog()).toBeNull();
    await settle();
    expect(createCalls).toHaveLength(0);
  });

  it("a name of only blanks counts as no name", async () => {
    stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();
    fillItem();
    type("po-supplier-company", "   ");
    fireEvent.click(saveButton());
    expect(await screen.findByRole("alertdialog", { name: "กรอกข้อมูลให้ครบก่อน" })).toBeInTheDocument();
  });

  it("🖨️ พิมพ์ with a blocker opens the pop-up — nothing is saved and the print dialog does not open", async () => {
    const { createCalls } = stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();
    fillItem();

    fireEvent.click(printButton());
    expect(await screen.findByRole("alertdialog", { name: "กรอกข้อมูลให้ครบก่อน" })).toBeInTheDocument();
    await settle();
    expect(createCalls).toHaveLength(0);
    expect(events).toEqual([]);
    expect(printSpy).not.toHaveBeenCalled();
    // The button is free again.
    expect(printButton().disabled).toBe(false);
  });

  it("⬇️ ดาวน์โหลด PDF with a blocker opens the pop-up — nothing is saved and no PDF is made", async () => {
    const { createCalls } = stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();
    type("po-supplier-company", "บริษัท ทดสอบ จำกัด");
    fireEvent.click(screen.getByTitle("ลบรายการ"));

    fireEvent.click(downloadButton());
    expect(await screen.findByRole("alertdialog", { name: "กรอกข้อมูลให้ครบก่อน" })).toBeInTheDocument();
    await settle();
    expect(createCalls).toHaveLength(0);
    expect(events).toEqual([]);
    expect(downloadButton().disabled).toBe(false);
  });

  it("a replacement being made (ออกใบใหม่แทนใบนี้) is held back the same way", async () => {
    window.history.pushState({}, "", "/purchase-order?id=po1");
    const { supersedeCalls } = stubFetch({ poById: { po1: SAVED } });
    render(<PurchaseOrderPage />);
    fireEvent.click(await screen.findByRole("button", { name: /ออกใบใหม่แทนใบนี้/ }));
    await screen.findByLabelText("ชื่อบริษัทซัพพลายเออร์");
    type("po-supplier-company", "");

    fireEvent.click(saveButton());
    expect(await screen.findByRole("alertdialog", { name: "กรอกข้อมูลให้ครบก่อน" })).toBeInTheDocument();
    await settle();
    expect(supersedeCalls).toHaveLength(0);
  });
});

// ── The warnings ─────────────────────────────────────────────────────────────

describe("something else is missing: it ASKS first — กลับไปแก้, or go on — and never asks twice", () => {
  /** Only warnings: a supplier name and an item, and nothing else — nine things are missing. */
  async function warnedPo() {
    const stub = stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();
    type("po-supplier-company", "บริษัท ทดสอบ จำกัด");
    fillItem();
    return stub;
  }

  const NINE_LINES =
    "ใบสั่งซื้อนี้ยังขาด 9 อย่าง\n" +
    "• ยังไม่ได้ใส่วันที่ต้องการรับสินค้า\n" +
    "• ยังไม่ได้ใส่ชื่อผู้สั่งซื้อ\n" +
    "• ยังไม่ได้ใส่ชื่อผู้ติดต่อของผู้จำหน่าย\n" +
    "• ยังไม่ได้ใส่เบอร์โทรผู้จำหน่าย\n" +
    "• ยังไม่ได้ใส่ที่อยู่ผู้จำหน่าย\n" +
    "• ยังไม่ได้ใส่เลขผู้เสียภาษีของผู้จำหน่าย\n" +
    "• ยังไม่ได้ใส่เงื่อนไขการชำระเงิน\n" +
    "• ยังไม่ได้ใส่เงื่อนไขการส่งมอบ\n" +
    "…และอีก 1 อย่าง\n\n";

  it("บันทึก asks first: the title, how many are missing, the first eight, the rest counted, and the choice — and nothing is saved yet", async () => {
    const { createCalls } = await warnedPo();
    fireEvent.click(saveButton());
    expect(await screen.findByText("ยังขาดข้อมูลบางอย่าง")).toBeInTheDocument();
    // The first eight as bullets, the rest counted — "9 missing" is 8 lines and "…และอีก 1 อย่าง".
    expect(screen.getByText(/ใบสั่งซื้อนี้ยังขาด 9 อย่าง/).textContent).toBe(`${NINE_LINES}จะบันทึกต่อเลยก็ได้ หรือกลับไปแก้ก่อน`);
    expect(screen.getByRole("button", { name: "บันทึกต่อ" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "กลับไปแก้" })).toBeInTheDocument();
    expect(requiredDialog()).toBeNull();
    await settle();
    expect(createCalls).toHaveLength(0);
  });

  it("a short list has no 'and more' line", async () => {
    const { createCalls } = stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();
    fillEverything();
    type("po-issued-by", "");
    type("po-delivery-terms", "");
    fireEvent.click(saveButton());
    const message = (await screen.findByText(/ใบสั่งซื้อนี้ยังขาด 2 อย่าง/)).textContent;
    expect(message).toBe(
      "ใบสั่งซื้อนี้ยังขาด 2 อย่าง\n• ยังไม่ได้ใส่ชื่อผู้สั่งซื้อ\n• ยังไม่ได้ใส่เงื่อนไขการส่งมอบ\n\nจะบันทึกต่อเลยก็ได้ หรือกลับไปแก้ก่อน"
    );
    expect(createCalls).toHaveLength(0);
  });

  it("กลับไปแก้ saves nothing, goes to the FIRST problem's box and marks every box that lacks something", async () => {
    const { createCalls } = await warnedPo();
    fireEvent.click(saveButton());
    fireEvent.click(await screen.findByRole("button", { name: "กลับไปแก้" }));

    expect(askTitle()).toBeNull();
    await waitFor(() => expect(focusedId()).toBe("po-delivery-date"));
    expect(screen.getByTestId("problem-deliveryDate").textContent).toBe("ยังไม่ได้ใส่วันที่ต้องการรับสินค้า");
    expect(screen.getByTestId("problem-approvedDate")).toBeInTheDocument();
    await settle();
    expect(createCalls).toHaveLength(0);
    expect(events).toEqual([]);
  });

  it("บันทึกต่อ saves — exactly ONE POST — and does not ask again", async () => {
    const { createCalls } = await warnedPo();
    fireEvent.click(saveButton());
    fireEvent.click(await screen.findByRole("button", { name: "บันทึกต่อ" }));

    await waitFor(() => expect(createCalls).toHaveLength(1));
    await settle();
    expect(createCalls).toHaveLength(1);
    expect(events).toEqual(["post"]);
    expect(askTitle()).toBeNull();
    expect(createCalls[0].data.supplierCompany).toBe("บริษัท ทดสอบ จำกัด");
  });

  it("🖨️ พิมพ์ asks first; พิมพ์ต่อ saves ONCE and then prints, with no second question", async () => {
    const { createCalls } = await warnedPo();
    fireEvent.click(printButton());
    expect(await screen.findByText("ยังขาดข้อมูลบางอย่าง")).toBeInTheDocument();
    expect(screen.getByText(/ใบสั่งซื้อนี้ยังขาด 9 อย่าง/).textContent).toContain("จะพิมพ์ต่อเลยก็ได้ หรือกลับไปแก้ก่อน");
    await settle();
    expect(events).toEqual([]);
    expect(createCalls).toHaveLength(0);

    fireEvent.click(screen.getByRole("button", { name: "พิมพ์ต่อ" }));
    await waitFor(() => expect(events).toEqual(["post", "print"]));
    await settle();
    expect(createCalls).toHaveLength(1);
    expect(events).toEqual(["post", "print"]);
    expect(askTitle()).toBeNull();
  });

  it("🖨️ พิมพ์ → กลับไปแก้: nothing is saved or printed, and the first problem's box is gone to", async () => {
    const { createCalls } = await warnedPo();
    fireEvent.click(printButton());
    fireEvent.click(await screen.findByRole("button", { name: "กลับไปแก้" }));
    await waitFor(() => expect(focusedId()).toBe("po-delivery-date"));
    await settle();
    expect(createCalls).toHaveLength(0);
    expect(events).toEqual([]);
    expect(printSpy).not.toHaveBeenCalled();
    expect(printButton().disabled).toBe(false);
  });

  it("⬇️ ดาวน์โหลด PDF asks first; ดาวน์โหลดต่อ saves ONCE and then makes the PDF, with no second question", async () => {
    const { createCalls } = await warnedPo();
    fireEvent.click(downloadButton());
    expect(await screen.findByText("ยังขาดข้อมูลบางอย่าง")).toBeInTheDocument();
    expect(screen.getByText(/ใบสั่งซื้อนี้ยังขาด 9 อย่าง/).textContent).toContain("จะดาวน์โหลดต่อเลยก็ได้ หรือกลับไปแก้ก่อน");
    expect(events).toEqual([]);

    fireEvent.click(screen.getByRole("button", { name: "ดาวน์โหลดต่อ" }));
    await waitFor(() => expect(events.filter((e) => e !== "post")).toHaveLength(2));
    await settle();
    expect(createCalls).toHaveLength(1);
    expect(events[0]).toBe("post");
    expect(events[1]).toBe("pdf");
    expect(events[2]).toMatch(/^save:PO-PO\d{6}-\d{2}\.pdf$/);
    expect(askTitle()).toBeNull();
  });

  it("⬇️ ดาวน์โหลด PDF → กลับไปแก้: nothing is saved and no PDF is made", async () => {
    const { createCalls } = await warnedPo();
    fireEvent.click(downloadButton());
    fireEvent.click(await screen.findByRole("button", { name: "กลับไปแก้" }));
    await waitFor(() => expect(focusedId()).toBe("po-delivery-date"));
    await settle();
    expect(createCalls).toHaveLength(0);
    expect(events).toEqual([]);
  });

  it("the terms are never compulsory: a PO with both blank is saved as it is, once the admin goes on", async () => {
    const { createCalls } = stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();
    fillEverything();
    type("po-payment-terms", "");
    type("po-delivery-terms", "");

    fireEvent.click(saveButton());
    fireEvent.click(await screen.findByRole("button", { name: "บันทึกต่อ" }));
    await waitFor(() => expect(createCalls).toHaveLength(1));
    expect(createCalls[0].data.paymentTerms).toBe("");
    expect(createCalls[0].data.deliveryTerms).toBe("");
  });

  it("a PO with nothing missing asks NOTHING: a POST straight away (บันทึก), and print / PDF go straight on", async () => {
    const { createCalls } = stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();
    fillEverything();

    fireEvent.click(saveButton());
    await waitFor(() => expect(createCalls).toHaveLength(1));
    expect(askTitle()).toBeNull();
    expect(requiredDialog()).toBeNull();
  });

  it("…print: a POST, then the print dialog, with no question", async () => {
    const { createCalls } = stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();
    fillEverything();

    fireEvent.click(printButton());
    await waitFor(() => expect(events).toEqual(["post", "print"]));
    expect(createCalls).toHaveLength(1);
    expect(askTitle()).toBeNull();
  });

  it("…PDF: a POST, then the PDF, with no question", async () => {
    const { createCalls } = stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();
    fillEverything();

    fireEvent.click(downloadButton());
    await waitFor(() => expect(events).toHaveLength(3));
    expect(events.slice(0, 2)).toEqual(["post", "pdf"]);
    expect(createCalls).toHaveLength(1);
    expect(askTitle()).toBeNull();
  });

  it("a replacement being made asks too — and บันทึกต่อ sends it to the supersede endpoint once", async () => {
    window.history.pushState({}, "", "/purchase-order?id=po1");
    const { supersedeCalls, createCalls } = stubFetch({ poById: { po1: SAVED } });
    render(<PurchaseOrderPage />);
    fireEvent.click(await screen.findByRole("button", { name: /ออกใบใหม่แทนใบนี้/ }));
    await screen.findByLabelText("ชื่อบริษัทซัพพลายเออร์");

    fireEvent.click(saveButton());
    expect(await screen.findByText("ยังขาดข้อมูลบางอย่าง")).toBeInTheDocument();
    await settle();
    expect(supersedeCalls).toHaveLength(0);

    fireEvent.click(screen.getByRole("button", { name: "บันทึกต่อ" }));
    await waitFor(() => expect(supersedeCalls).toHaveLength(1));
    await settle();
    expect(supersedeCalls).toHaveLength(1);
    expect(createCalls).toHaveLength(0);
  });

  it("a PO that is only looked at is printed and downloaded as before — never asked, whatever it lacks", async () => {
    window.history.pushState({}, "", "/purchase-order?id=po1");
    const { createCalls } = stubFetch({ poById: { po1: SAVED } });
    render(<PurchaseOrderPage />);
    await waitFor(() => expect(detailValue("เลขที่").textContent).toBe("PO150926-22"));

    fireEvent.click(printButton());
    await waitFor(() => expect(events).toEqual(["print"]));
    expect(askTitle()).toBeNull();
    expect(requiredDialog()).toBeNull();

    fireEvent.click(downloadButton());
    await waitFor(() => expect(events).toEqual(["print", "pdf", "save:PO-PO150926-22.pdf"]));
    expect(askTitle()).toBeNull();
    expect(createCalls).toHaveLength(0);
  });
});

// ── วันที่อนุมัติ ────────────────────────────────────────────────────────────

describe("วันที่อนุมัติ — the date beside the approver's signature", () => {
  it("is a date box under the approver's picker, with a label, an aria-label and a hint", async () => {
    stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();

    const date = box("po-approved-date");
    expect(date.tagName).toBe("INPUT");
    expect(date.type).toBe("date");
    expect(date.getAttribute("aria-label")).toBe("วันที่อนุมัติ");
    expect(date.value).toBe("");
    expect(document.querySelector('label[for="po-approved-date"]')?.textContent).toBe("วันที่อนุมัติ");
    expect(screen.getByText("พิมพ์บนเส้นวันที่ข้างลายเซ็นผู้อนุมัติ")).toBeInTheDocument();
    // After the picker, in the same section.
    const section = document.getElementById("po-section-approver")!;
    expect(section.contains(date)).toBe(true);
    expect(box("po-approver").compareDocumentPosition(date) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("typed: the date is printed as dd/mm/yyyy on the approver's date line, and approvedDate is saved with the PO", async () => {
    const { createCalls } = stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();
    fillEverything();
    type("po-approved-date", "2026-12-17");

    expect(signatureBlocks()[1].querySelector(".bn-sig-when")?.textContent).toBe("17/12/2026");
    expect(signatureBlocks()[0].querySelector(".bn-sig-when")).toBeNull();

    fireEvent.click(saveButton());
    await waitFor(() => expect(createCalls).toHaveLength(1));
    expect(createCalls[0].data.approvedDate).toBe("2026-12-17");
  });

  it("emptied again: the date is gone from the paper and the KEY is not saved — never an empty string left behind", async () => {
    const { createCalls } = stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();
    fillEverything();
    type("po-approved-date", "2026-12-17");
    expect(document.querySelector(".bn-sig-when")).not.toBeNull();
    type("po-approved-date", "");
    expect(document.querySelector(".bn-sig-when")).toBeNull();

    fireEvent.click(saveButton());
    fireEvent.click(await screen.findByRole("button", { name: "บันทึกต่อ" }));
    await waitFor(() => expect(createCalls).toHaveLength(1));
    expect("approvedDate" in createCalls[0].data).toBe(false);
  });

  it("a NEW PO has no approvedDate key at all", async () => {
    const { createCalls } = stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();
    fillEverything({ withApprovedDate: false });

    fireEvent.click(saveButton());
    fireEvent.click(await screen.findByRole("button", { name: "บันทึกต่อ" }));
    await waitFor(() => expect(createCalls).toHaveLength(1));
    expect("approvedDate" in createCalls[0].data).toBe(false);
  });

  it("it is only a warning in the list, never a blocker", async () => {
    stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();
    fillEverything();
    type("po-approved-date", "");
    expect(barButton().textContent).toBe("ยังขาด 1 อย่าง");
    fireEvent.click(barButton());
    fireEvent.click(screen.getByRole("button", { name: "ยังไม่ได้ใส่วันที่อนุมัติ" }));
    expect(focusedId()).toBe("po-approved-date");
    expect(screen.getByTestId("problem-approvedDate")).toBeInTheDocument();
  });
});

// ── No default terms ─────────────────────────────────────────────────────────

describe("the payment and delivery terms have no default text any more", () => {
  it("a NEW PO starts with both boxes empty — and no หมายเหตุ block on the paper", async () => {
    stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();
    expect(box("po-payment-terms").value).toBe("");
    expect(box("po-delivery-terms").value).toBe("");
    expect(box("po-note").value).toBe("");
    expect(sheetEl().querySelector(".bn-note")).toBeNull();
    expect(document.body.textContent).not.toContain("ชำระเงิน 100% ก่อนส่งมอบสินค้า");
  });

  it("+ สร้างใบใหม่ starts with them empty too", async () => {
    stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();
    type("po-payment-terms", "เครดิต 30 วัน");
    fireEvent.click(screen.getByRole("button", { name: "+ สร้างใบใหม่" }));
    // P.5: the PO in the form has unsaved work, so the leave guard asks before it is thrown away.
    fireEvent.click(await screen.findByRole("button", { name: /ออกโดยไม่บันทึก/ }));
    await waitFor(() => expect(box("po-payment-terms").value).toBe(""));
    expect(box("po-delivery-terms").value).toBe("");
  });

  it("a saved PO keeps its OWN terms: its replacement starts from them", async () => {
    window.history.pushState({}, "", "/purchase-order?id=po1");
    stubFetch({
      poById: { po1: { ...SAVED, data: { ...SAVED.data, paymentTerms: "ชำระเงิน 100% ก่อนส่งมอบสินค้า", deliveryTerms: "30-45 วัน หลังยืนยันคำสั่งซื้อ" } } },
    });
    render(<PurchaseOrderPage />);
    fireEvent.click(await screen.findByRole("button", { name: /ออกใบใหม่แทนใบนี้/ }));
    await screen.findByLabelText("ชื่อบริษัทซัพพลายเออร์");
    expect(box("po-payment-terms").value).toBe("ชำระเงิน 100% ก่อนส่งมอบสินค้า");
    expect(box("po-delivery-terms").value).toBe("30-45 วัน หลังยืนยันคำสั่งซื้อ");
  });
});

// ── The default approver ─────────────────────────────────────────────────────

describe("the default approver of a NEW PO (the same one the quotation uses)", () => {
  const DEFAULT_URL = "/api/salespeople/default-approver";
  const defaultCalls = (fetchMock: ReturnType<typeof stubFetch>["fetchMock"]) => fetchMock.mock.calls.filter((c) => String(c[0]) === DEFAULT_URL);

  it("is applied: the picker shows the person, the paper has their picture, and the POST has the three keys", async () => {
    const { createCalls } = stubFetch({ defaultApprover: { salespersonId: "p2" } });
    render(<PurchaseOrderPage />);
    await freshPo();

    await waitFor(() => expect(approverButton()!.textContent).toBe("คุณสมศรี อนุมัติ"));
    expect(approverPicture()!.getAttribute("src")).toContain("bbb222");

    fillEverything();
    fireEvent.click(saveButton());
    await waitFor(() => expect(createCalls).toHaveLength(1));
    expect(createCalls[0].data.approverId).toBe("p2");
    expect(createCalls[0].data.approverName).toBe("คุณสมศรี อนุมัติ");
    expect(createCalls[0].data.approverSignatureUrl).toBe(SIG_B);
  });

  it("is asked for once, and only once logged in", async () => {
    auth = { isLoggedIn: false, isLoading: false };
    const first = stubFetch({ defaultApprover: { salespersonId: "p2" } });
    const { unmount } = render(<PurchaseOrderPage />);
    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith("/loginlol"));
    await settle();
    expect(defaultCalls(first.fetchMock)).toHaveLength(0);
    unmount();

    auth = { isLoggedIn: true, isLoading: false };
    const second = stubFetch({ defaultApprover: { salespersonId: "p2" } });
    render(<PurchaseOrderPage />);
    await freshPo();
    await waitFor(() => expect(approverButton()!.textContent).toBe("คุณสมศรี อนุมัติ"));
    expect(defaultCalls(second.fetchMock)).toHaveLength(1);
  });

  it("no default set (or a default with no picture): nobody — or the person's name with no picture", async () => {
    stubFetch({ defaultApprover: { salespersonId: null } });
    const { unmount } = render(<PurchaseOrderPage />);
    await freshPo();
    await settle();
    expect(approverButton()!.textContent).toBe("ไม่ใส่ลายเซ็น (เซ็นมือ)");
    unmount();

    stubFetch({ defaultApprover: { salespersonId: "p3" } });
    render(<PurchaseOrderPage />);
    await freshPo();
    await waitFor(() => expect(approverButton()!.textContent).toBe("คุณมานะ ไม่มีลายเซ็น"));
    expect(approverPicture()).toBeNull();
  });

  it("an error answer, no connection or an answer that is not a person leaves เซ็นมือ — silently, and the page still works", async () => {
    for (const defaultApprover of ["fail", "throw", [], "text", { salespersonId: 5 }, { salespersonId: "" }, { salespersonId: "gone" }] as unknown[]) {
      const { createCalls } = stubFetch({ defaultApprover });
      const { unmount } = render(<PurchaseOrderPage />);
      await freshPo();
      await settle();
      expect(approverButton()!.textContent, JSON.stringify(defaultApprover)).toBe("ไม่ใส่ลายเซ็น (เซ็นมือ)");
      expect(screen.queryByText(/ไม่สำเร็จ/)).toBeNull();

      fillEverything();
      fireEvent.click(saveButton());
      await waitFor(() => expect(createCalls).toHaveLength(1));
      expect(Object.keys(createCalls[0].data).filter((k) => /approver/i.test(k))).toEqual([]);
      unmount();
    }
  });

  it("a default that the salespeople's list does not have (deleted since) is not applied", async () => {
    stubFetch({ defaultApprover: { salespersonId: "p2" }, salespeople: [SALESPEOPLE[0]] });
    render(<PurchaseOrderPage />);
    await freshPo();
    await settle();
    expect(approverButton()!.textContent).toBe("ไม่ใส่ลายเซ็น (เซ็นมือ)");
  });

  it("is applied only once BOTH have arrived — the default last, or the salespeople last", async () => {
    // The default arrives last.
    const lateDefault = deferred();
    stubFetch({ defaultApprover: { salespersonId: "p2" }, holdDefault: lateDefault.promise });
    const first = render(<PurchaseOrderPage />);
    await freshPo();
    await settle();
    expect(approverButton()!.textContent).toBe("ไม่ใส่ลายเซ็น (เซ็นมือ)");
    lateDefault.resolve();
    await waitFor(() => expect(approverButton()!.textContent).toBe("คุณสมศรี อนุมัติ"));
    first.unmount();

    // The salespeople arrive last.
    const latePeople = deferred();
    stubFetch({ defaultApprover: { salespersonId: "p2" }, holdSalespeople: latePeople.promise });
    render(<PurchaseOrderPage />);
    await freshPo();
    await settle();
    expect(approverButton()!.textContent).toBe("ไม่ใส่ลายเซ็น (เซ็นมือ)");
    latePeople.resolve();
    await waitFor(() => expect(approverButton()!.textContent).toBe("คุณสมศรี อนุมัติ"));
  });

  it("never over the admin's own pick: a person picked BEFORE the default arrives stays", async () => {
    const lateDefault = deferred();
    const { fetchMock } = stubFetch({ defaultApprover: { salespersonId: "p2" }, holdDefault: lateDefault.promise });
    render(<PurchaseOrderPage />);
    await freshPo();
    await pickApprover("คุณวิชัย ยอดขาย");
    expect(approverButton()!.textContent).toBe("คุณวิชัย ยอดขาย");

    lateDefault.resolve();
    await settle();
    expect(defaultCalls(fetchMock)).toHaveLength(1);
    expect(approverButton()!.textContent).toBe("คุณวิชัย ยอดขาย");
    expect(approverPicture()!.getAttribute("src")).toContain("aaa111");
  });

  it("…and ไม่ใส่ลายเซ็น (เซ็นมือ) picked BEFORE the default arrives stays เซ็นมือ", async () => {
    const lateDefault = deferred();
    stubFetch({ defaultApprover: { salespersonId: "p2" }, holdDefault: lateDefault.promise });
    render(<PurchaseOrderPage />);
    await freshPo();
    await pickApprover("ไม่ใส่ลายเซ็น (เซ็นมือ)");

    lateDefault.resolve();
    await settle();
    expect(approverButton()!.textContent).toBe("ไม่ใส่ลายเซ็น (เซ็นมือ)");
    expect(approverPicture()).toBeNull();
  });

  it("picking ไม่ใส่ลายเซ็น (เซ็นมือ) AFTER the default was applied stays เซ็นมือ — and none of the three keys is saved", async () => {
    const { createCalls } = stubFetch({ defaultApprover: { salespersonId: "p2" } });
    render(<PurchaseOrderPage />);
    await freshPo();
    await waitFor(() => expect(approverButton()!.textContent).toBe("คุณสมศรี อนุมัติ"));

    await pickApprover("ไม่ใส่ลายเซ็น (เซ็นมือ)");
    await settle();
    expect(approverButton()!.textContent).toBe("ไม่ใส่ลายเซ็น (เซ็นมือ)");
    expect(approverPicture()).toBeNull();
    // Typing elsewhere does not bring it back either.
    type("po-issued-by", "คุณวิชัย");
    expect(approverButton()!.textContent).toBe("ไม่ใส่ลายเซ็น (เซ็นมือ)");

    fillEverything();
    fireEvent.click(saveButton());
    await waitFor(() => expect(createCalls).toHaveLength(1));
    expect(Object.keys(createCalls[0].data).filter((k) => /approver/i.test(k))).toEqual([]);
  });

  it("picking another person after the default replaces it", async () => {
    stubFetch({ defaultApprover: { salespersonId: "p2" } });
    render(<PurchaseOrderPage />);
    await freshPo();
    await waitFor(() => expect(approverButton()!.textContent).toBe("คุณสมศรี อนุมัติ"));
    await pickApprover("คุณวิชัย ยอดขาย");
    await settle();
    expect(approverButton()!.textContent).toBe("คุณวิชัย ยอดขาย");
  });

  it("+ สร้างใบใหม่ gives the NEW PO the default — even after the admin chose เซ็นมือ on the one before", async () => {
    stubFetch({ defaultApprover: { salespersonId: "p2" } });
    render(<PurchaseOrderPage />);
    await freshPo();
    await waitFor(() => expect(approverButton()!.textContent).toBe("คุณสมศรี อนุมัติ"));
    await pickApprover("ไม่ใส่ลายเซ็น (เซ็นมือ)");
    expect(approverButton()!.textContent).toBe("ไม่ใส่ลายเซ็น (เซ็นมือ)");

    fireEvent.click(screen.getByRole("button", { name: "+ สร้างใบใหม่" }));
    // P.5: the PO in the form has unsaved work, so the leave guard asks before it is thrown away.
    fireEvent.click(await screen.findByRole("button", { name: /ออกโดยไม่บันทึก/ }));
    await waitFor(() => expect(approverButton()!.textContent).toBe("คุณสมศรี อนุมัติ"));
  });

  it("a PO saved BEFORE the default arrives is never given it afterwards — it is only looked at now, and its paper must show what was saved", async () => {
    const late = deferred();
    const { createCalls } = stubFetch({ defaultApprover: { salespersonId: "p2" }, holdDefault: late.promise });
    render(<PurchaseOrderPage />);
    await freshPo();
    fillEverything();
    fireEvent.click(saveButton());
    await waitFor(() => expect(createCalls).toHaveLength(1));
    await waitFor(() => expect(screen.queryByRole("button", { name: "บันทึก" })).toBeNull());

    late.resolve();
    await settle();
    expect(approverPicture()).toBeNull();
    expect(document.querySelector('[data-testid="po-signatures"]')!.querySelector("img")).toBeNull();
    expect(Object.keys(createCalls[0].data).filter((k) => /approver/i.test(k))).toEqual([]);
  });

  it("a PO that is only looked at is never given the default", async () => {
    window.history.pushState({}, "", "/purchase-order?id=po1");
    stubFetch({ poById: { po1: SAVED }, defaultApprover: { salespersonId: "p2" } });
    render(<PurchaseOrderPage />);
    await waitFor(() => expect(detailValue("เลขที่").textContent).toBe("PO150926-22"));
    await settle();
    expect(approverPicture()).toBeNull();
    expect(document.querySelector('[data-testid="po-signatures"]')!.querySelector("img")).toBeNull();
  });

  it("a replacement keeps the OLD PO's approver — and one with none stays without, however late the default arrives", async () => {
    // The old PO has an approver: the replacement keeps it.
    window.history.pushState({}, "", "/purchase-order?id=po1");
    const withApprover = { ...SAVED, data: { ...SAVED.data, approverId: "p1", approverName: "คุณวิชัย ยอดขาย", approverSignatureUrl: SIG_A } };
    stubFetch({ poById: { po1: withApprover }, defaultApprover: { salespersonId: "p2" } });
    const first = render(<PurchaseOrderPage />);
    fireEvent.click(await screen.findByRole("button", { name: /ออกใบใหม่แทนใบนี้/ }));
    await screen.findByLabelText("ชื่อบริษัทซัพพลายเออร์");
    await settle();
    expect(approverButton()!.textContent).toBe("คุณวิชัย ยอดขาย");
    first.unmount();

    // The old PO has none: the replacement has none, even though the default is known and the people are in.
    const { supersedeCalls } = stubFetch({ poById: { po1: SAVED }, defaultApprover: { salespersonId: "p2" } });
    render(<PurchaseOrderPage />);
    fireEvent.click(await screen.findByRole("button", { name: /ออกใบใหม่แทนใบนี้/ }));
    await screen.findByLabelText("ชื่อบริษัทซัพพลายเออร์");
    await settle();
    expect(approverButton()!.textContent).toBe("ไม่ใส่ลายเซ็น (เซ็นมือ)");
    expect(approverPicture()).toBeNull();

    fireEvent.click(saveButton());
    fireEvent.click(await screen.findByRole("button", { name: "บันทึกต่อ" }));
    await waitFor(() => expect(supersedeCalls).toHaveLength(1));
    expect(Object.keys(supersedeCalls[0].body.data).filter((k) => /approver/i.test(k))).toEqual([]);
  });
});
