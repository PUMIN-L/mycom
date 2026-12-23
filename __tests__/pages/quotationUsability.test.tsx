/**
 * The quotation builder made easier to use: one test group per change.
 * (Numbering, totals and downloads are pinned in quotationDocNo / quotationDownload.)
 */
import { render, screen, fireEvent, waitFor, within, cleanup, act } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const nav = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: nav.push, replace: nav.replace, prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/quotation",
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
const auth = vi.hoisted(() => ({
  isLoggedIn: true,
  isLoading: false,
  user: null as null | { userId: string; username: string },
}));
vi.mock("@/app/context/AuthContext", () => ({
  useAuth: () => ({ isLoggedIn: auth.isLoggedIn, isLoading: auth.isLoading, user: auth.user }),
}));
const pdfSave = vi.hoisted(() => vi.fn());
vi.mock("html2canvas-pro", () => ({ default: vi.fn(async () => ({ toDataURL: () => "data:image/jpeg;base64,AA==" })) }));
vi.mock("jspdf", () => ({
  jsPDF: class {
    internal = { pageSize: { getWidth: () => 210, getHeight: () => 297 } };
    addImage() {}
    addPage() {}
    save = pdfSave;
  },
}));

import QuotationPage from "@/app/quotation/page";
import { bahtText } from "@/app/lib/bahtText";
import { DRAFTS_STORAGE_KEY } from "@/app/quotation/quoteDraft";

// ── Fixtures ────────────────────────────────────────────────────────────────
const SAVED = {
  id: "q1",
  docNo: "QT031126-30",
  data: {
    docNo: "QT031126-30", docDate: "2026-11-03", validDays: 30,
    sellerName: "คุณสมศรี เดิม", sellerPhone: "", sellerEmail: "",
    companyPhone: "", companyEmail: "", companyTaxId: "",
    customerContact: "คุณลูกค้า เดิม", customerCompany: "บริษัท เดิม", customerAddress: "", customerPhone: "", customerEmail: "",
    items: [{ id: "i1", name: "เครื่องชั่ง", description: "", imageUrl: "", imageUploaded: false, qty: 1, unit: "เครื่อง", unitPrice: 1000 }],
    discount: 0, discountType: "amount", vatEnabled: true, conditions: [], note: "",
  },
};
let savedRecord: typeof SAVED = SAVED;
/** Saved before conditions existed: no `conditions` key at all. */
const LEGACY = { id: "qlegacy", docNo: "QT010125-22", data: { ...SAVED.data, conditions: undefined, docNo: "QT010125-22" } };
const DEFAULTS = { companyPhone: "062-012-9895", companyEmail: "sales@profinlab.co.th", companyTaxId: "0-1255-12345-67-8" };

type Answer = { ok: boolean; status: number; json: () => Promise<unknown> };
let posts: { body: { id: string; docNo: string; data: Record<string, unknown> } }[] = [];
let postStatus = 200;
let deletes: string[] = [];
let defaults: Record<string, string> | null = DEFAULTS;
/** When set, the company-defaults answer waits for this to be called. */
let holdDefaults: Promise<void> | null = null;
const IMG = "https://res.cloudinary.com/demo/image/upload/v1/q/line.jpg";
const SAVED_IMG = { ...SAVED, id: "qimg", data: { ...SAVED.data, items: [{ ...SAVED.data.items[0], imageUrl: IMG, imageUploaded: true }] } };

function installFetch() {
  posts = [];
  deletes = [];
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit): Promise<Answer> => {
    const url = String(input);
    const json = (body: unknown, status = 200): Answer => ({ ok: status < 400, status, json: async () => body });
    if (url === "/api/quotations" && init?.method === "POST") {
      posts.push({ body: JSON.parse(String(init.body)) });
      return json(postStatus < 400 ? { ok: true } : { error: "boom" }, postStatus);
    }
    if (url.startsWith("/api/quotations/") && init?.method === "DELETE") {
      deletes.push(url);
      return json({ success: true, orphanedImages: [] });
    }
    if (url === "/api/quotations/company-defaults") {
      if (holdDefaults) await holdDefaults;
      return defaults ? json(defaults) : json({ error: "x" }, 500);
    }
    if (url === "/api/quotations/qimg") return json(SAVED_IMG);
    if (url === "/api/quotations/q1") return json(savedRecord);
    if (url === "/api/quotations/qlegacy") return json(LEGACY);
    if (url === "/api/salespeople") return json([{ id: "s1", name: "คุณวิชัย ยอดขาย", phone: "086-111-1111", email: "wichai@profinlab.co.th" }]);
    if (url === "/api/product-specs") return json({ data: [] });
    return json([]);
  }));
}

function visit(search: string) {
  window.history.replaceState(null, "", `/quotation${search}`);
}

/** Open the folded "ผู้เสนอราคา" section (it is open by itself with no salesperson). */
function openSeller() {
  const t = screen.getByRole("button", { name: /ผู้เสนอราคา/ });
  if (t.getAttribute("aria-expanded") !== "true") fireEvent.click(t);
}

/** Scoped to the FORM: the printed paper repeats some labels verbatim. */
function field(label: string): HTMLInputElement | HTMLTextAreaElement {
  const lab = Array.from(document.querySelectorAll(".quote-form label")).find((l) => l.textContent?.trim() === label);
  const el = lab?.parentElement?.querySelector("input, textarea");
  if (!el) throw new Error(`no field under ${label}`);
  return el as HTMLInputElement;
}
const status = () => screen.getByTestId("quote-status").textContent;
/** The quotation paper in the preview (all its text is there twice: its sheets and the hidden copy it measures). */
const sheet = () => document.querySelector<HTMLElement>('#quote-paper [data-testid="quotation-paper"]')!;
/** The paper's ORIGINAL — one copy of everything, for counting. */
const original = () => sheet().querySelector<HTMLElement>('[data-testid="quotation-copy-original"]')!;
/** What the paper's ruled box says next to a label ("เครดิต" gives "45 วัน"), or null when there is no such row. */
const detail = (label: string) => {
  const dt = Array.from(original().querySelectorAll("dt")).find((el) => el.textContent?.trim() === label);
  return dt ? (dt.nextElementSibling?.textContent ?? null) : null;
};
const drafts = () => JSON.parse(window.localStorage.getItem(DRAFTS_STORAGE_KEY) || "{}");

async function openNew() {
  visit("?new=1");
  const utils = render(<QuotationPage />);
  await waitFor(() => expect((field("เลขที่ (No.)") as HTMLInputElement).value).not.toBe(""));
  return utils;
}
/** A quotation is saved, printed or downloaded only with the contact's name AND the company's
 *  (or the "ไม่มีบริษัท" tick) — see quotationRequiredNames. The tests here are about other things,
 *  so the customer is named first: a contact, and the tick for "no company". */
function nameTheCustomer() {
  fireEvent.change(field("ชื่อผู้ติดต่อ"), { target: { value: "คุณลูกค้า" } });
  fireEvent.click(screen.getByRole("checkbox", { name: "ไม่มีบริษัท" }));
}
/** Everything a quotation needs typed into the new one on screen (a customer,
 *  one named, priced line, a salesperson, a หมายเหตุ — an empty one is listed as a
 *  problem since 2026-12-19) — so "บันทึก + ดาวน์โหลด PDF" goes straight on
 *  instead of first asking about what is missing. */
function fillCompleteQuotation() {
  nameTheCustomer();
  fireEvent.change(screen.getByPlaceholderText("ชื่อเครื่อง / รุ่น"), { target: { value: "เครื่องชั่ง" } });
  fireEvent.change(field("ราคา/หน่วย (฿)"), { target: { value: "1000" } });
  fireEvent.change(field("ชื่อเซลล์"), { target: { value: "คุณวิชัย" } });
  fireEvent.change(field("หมายเหตุเพิ่มเติม"), { target: { value: "ขอบคุณครับ" } });
}
async function openSaved(search = "?id=q1") {
  visit(search);
  const utils = render(<QuotationPage />);
  await waitFor(() => expect(document.body.textContent).toContain("QT031126-30"));
  return utils;
}

beforeEach(() => {
  window.localStorage.clear();
  postStatus = 200;
  defaults = DEFAULTS;
  holdDefaults = null;
  auth.isLoggedIn = true;
  auth.isLoading = false;
  auth.user = null;
  savedRecord = SAVED;
  nav.push.mockClear();
  nav.replace.mockClear();
  pdfSave.mockClear();
  installFetch();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  window.history.replaceState(null, "", "/");
});

// ── 1 ─────────────────────────────────────────────────────────────────────
describe("1 · how long a saved quotation is kept", () => {
  it("says two years after a save, never 30 days", async () => {
    await openNew();
    nameTheCustomer();
    fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
    expect(await screen.findByText(/เก็บไว้ในระบบ 2 ปี/)).toBeInTheDocument();
    // ("ยืนราคา 30 วัน" on the sheet is the price validity, not this.)
    expect(document.body.textContent).not.toMatch(/เก็บไว้[^ย]{0,12}30 วัน|ครบ 30 วัน/);
  });

  it("says two years in the toast after a download (no keep-or-delete prompt any more), never 30 days", async () => {
    await openSaved("?id=q1&view=1");
    fireEvent.click(screen.getByRole("button", { name: /ดาวน์โหลด PDF/ }));
    expect(await screen.findByText(/ดาวน์โหลด PDF แล้ว — เก็บใบเสนอราคานี้ไว้ในระบบ 2 ปี/)).toBeInTheDocument();
    expect(screen.queryByText("ดาวน์โหลดเรียบร้อย ✅")).toBeNull();
    expect(screen.queryByRole("button", { name: /เก็บไว้ 2 ปี|ลบทันที/ })).toBeNull();
    // ("ยืนราคา 30 วัน" on the sheet is the price validity, not this.)
    expect(document.body.textContent).not.toMatch(/เก็บไว้[^ย]{0,12}30 วัน|ครบ 30 วัน/);
  });
});

// ── 2 ─────────────────────────────────────────────────────────────────────
describe("2 · the item card's discount and amount fit", () => {
  it("฿ / % is two buttons, and the line's money has its own row", async () => {
    await openNew();
    fireEvent.change(field("ราคา/หน่วย (฿)"), { target: { value: "1000" } });
    const group = screen.getByRole("group", { name: "ประเภทส่วนลดรายการที่ 1" });
    const baht = within(group).getByRole("button", { name: "บาท" });
    const pct = within(group).getByRole("button", { name: "เปอร์เซ็นต์" });
    expect(baht).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(pct);
    expect(pct).toHaveAttribute("aria-pressed", "true");
    fireEvent.change(field("ส่วนลดรายการนี้"), { target: { value: "10" } });
    fireEvent.blur(field("ส่วนลดรายการนี้"));
    const card = screen.getByTestId("quote-item");
    expect(within(card).getByText("เป็นเงิน").parentElement?.textContent).toContain("900.00");
    // The paper agrees: the line is worth 900.00 after its 100.00 discount.
    const row = original().querySelector("tr.bn-row")!;
    expect(row.textContent).toContain("100.00");
    expect(row.textContent).toContain("900.00");
    // No dropdown left to cut off.
    expect(within(card).queryByText(/เปอร์เซ็…|เปอร์เซ็นต์ \(%\)/)).toBeNull();
  });

  it("the bill discount uses the same buttons", async () => {
    await openNew();
    const group = screen.getByRole("group", { name: "ประเภทส่วนลดท้ายใบ" });
    fireEvent.click(within(group).getByRole("button", { name: "เปอร์เซ็นต์" }));
    expect(within(group).getByRole("button", { name: "เปอร์เซ็นต์" })).toHaveAttribute("aria-pressed", "true");
  });
});

// ── 3 ─────────────────────────────────────────────────────────────────────
describe("3 · the date", () => {
  it("is the shared date picker (yyyy-mm-dd), with the Thai date under it and the paper's date following", async () => {
    await openSaved();
    expect(document.querySelector('.quote-form input[type="date"]')).toBeNull();
    const date = field("วันที่ (Date)") as HTMLInputElement;
    expect(date.value).toBe("2026-11-03");
    expect(screen.getByTestId("quote-date-thai").textContent).toBe("3 พ.ย. 2026");
    fireEvent.change(date, { target: { value: "2026-12-25" } });
    await waitFor(() => expect(screen.getByTestId("quote-date-thai").textContent).toBe("25 ธ.ค. 2026"));
    expect(detail("วันที่")).toBe("25/12/2026");
  });
});

// ── 4 ─────────────────────────────────────────────────────────────────────
describe("4 · unsaved work is kept as a draft and offered back", () => {
  it("keeps an edited new quotation, and offers it back on the next visit", async () => {
    const { unmount } = await openNew();
    fireEvent.change(field("ชื่อผู้ติดต่อ"), { target: { value: "คุณร่าง ไม่หาย" } });
    await waitFor(() => expect(drafts().new?.state.customerContact).toBe("คุณร่าง ไม่หาย"), { timeout: 2000 });
    unmount();

    await openNew();
    const offer = screen.getByTestId("draft-offer");
    expect(offer.textContent).toContain("มีใบที่ยังไม่ได้บันทึกค้างอยู่");
    expect(field("ชื่อผู้ติดต่อ").value).toBe("");
    fireEvent.click(within(offer).getByRole("button", { name: "กู้คืน" }));
    expect(field("ชื่อผู้ติดต่อ").value).toBe("คุณร่าง ไม่หาย");
    expect(screen.queryByTestId("draft-offer")).toBeNull();
    // Still unsaved — leaving still asks.
    expect(status()).toBe("ยังไม่ได้บันทึก");
  });

  it("says when the draft was kept in the Christian year, in Bangkok time", async () => {
    // Only the clock is held still (a draft older than 14 days is dropped); timers keep running.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-18T05:00:00.000Z"));
    // 03:32 UTC is 10:32 in Bangkok, whatever timezone the machine is set to.
    window.localStorage.setItem(DRAFTS_STORAGE_KEY, JSON.stringify({
      new: { savedAt: "2026-12-17T03:32:00.000Z", state: { items: [], docNo: "QT171226-01", customerContact: "คุณร่าง" } },
    }));
    await openNew();
    const offer = screen.getByTestId("draft-offer");
    expect(offer.textContent).toContain("แก้ไขล่าสุด 17 ธ.ค. 2026 10:32");
    expect(offer.textContent).not.toMatch(/25[6-9]\d/);
  });

  it("ทิ้ง forgets it", async () => {
    const { unmount } = await openNew();
    fireEvent.change(field("ชื่อผู้ติดต่อ"), { target: { value: "ทิ้งได้" } });
    await waitFor(() => expect(drafts().new).toBeDefined(), { timeout: 2000 });
    unmount();
    await openNew();
    fireEvent.click(within(screen.getByTestId("draft-offer")).getByRole("button", { name: "ทิ้ง" }));
    expect(drafts().new).toBeUndefined();
    expect(field("ชื่อผู้ติดต่อ").value).toBe("");
  });

  it("does not keep an untouched new quotation (even after its number moved on)", async () => {
    await openNew();
    await new Promise((r) => setTimeout(r, 700));
    expect(drafts()).toEqual({});
    expect(status()).toBe("ใบใหม่");
  });

  it("drops the draft once the quotation is saved", async () => {
    await openNew();
    fireEvent.change(field("ชื่อผู้ติดต่อ"), { target: { value: "จะบันทึก" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "ไม่มีบริษัท" }));
    await waitFor(() => expect(drafts().new).toBeDefined(), { timeout: 2000 });
    fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
    await waitFor(() => expect(posts).toHaveLength(1));
    await waitFor(() => expect(drafts()).toEqual({}));
  });

  it("keeps an edit of a saved quotation under that quotation, apart from new ones", async () => {
    const { unmount } = await openSaved();
    fireEvent.change(field("ชื่อผู้ติดต่อ"), { target: { value: "แก้ใบเดิม" } });
    await waitFor(() => expect(drafts()["edit:q1"]?.state.customerContact).toBe("แก้ใบเดิม"), { timeout: 2000 });
    unmount();
    // A NEW quotation does not offer it…
    const fresh = await openNew();
    expect(screen.queryByTestId("draft-offer")).toBeNull();
    fresh.unmount();
    // …the same saved quotation does.
    await openSaved();
    fireEvent.click(within(screen.getByTestId("draft-offer")).getByRole("button", { name: "กู้คืน" }));
    expect(field("ชื่อผู้ติดต่อ").value).toBe("แก้ใบเดิม");
  });

  it("keeps nothing while only viewing", async () => {
    await openSaved("?id=q1&view=1");
    await new Promise((r) => setTimeout(r, 700));
    expect(drafts()).toEqual({});
  });

  it("writes the last keystrokes at once when the tab is hidden", async () => {
    await openNew();
    fireEvent.change(field("ชื่อผู้ติดต่อ"), { target: { value: "ก่อนปิดแท็บ" } });
    act(() => { window.dispatchEvent(new Event("pagehide")); });
    expect(drafts().new?.state.customerContact).toBe("ก่อนปิดแท็บ");
  });
});

// ── 5 ─────────────────────────────────────────────────────────────────────
describe("5 · our company's lines on a new quotation", () => {
  it("are filled in from the latest quotation, and the paper prints them", async () => {
    await openNew();
    await waitFor(() => expect(sheet().textContent).toContain("โทร. 062-012-9895"));
    expect(sheet().textContent).toContain("sales@profinlab.co.th");
    // The tax id is NOT one of them any more (the owner, 2026-12-15): the paper prints the fixed 0125569024424 as plain digits,
    // never the number the latest quotation carried (DEFAULTS.companyTaxId, 0-1255-12345-67-8).
    expect(sheet().textContent).toContain("เลขประจำตัวผู้เสียภาษี 0125569024424");
    expect(sheet().textContent).not.toContain("0125512345678");
    // Filled in by the page: still a clean new quotation.
    expect(status()).toBe("ใบใหม่");
  });

  it("are left alone on a saved quotation", async () => {
    await openSaved();
    await new Promise((r) => setTimeout(r, 50));
    expect(sheet().textContent).not.toContain("062-012-9895");
  });

  it("never overwrites what was typed before they arrived", async () => {
    let release: () => void = () => {};
    holdDefaults = new Promise<void>((r) => { release = r; });
    await openNew();
    fireEvent.change(field("โทรบริษัท"), { target: { value: "02-999-9999" } });
    await act(async () => { release(); });
    await waitFor(() => expect(sheet().textContent).toContain("sales@profinlab.co.th"));
    expect(sheet().textContent).toContain("โทร. 02-999-9999");
    expect(sheet().textContent).not.toContain("062-012-9895");
  });

  it("a failed lookup leaves the boxes as they were", async () => {
    defaults = null;
    await openNew();
    await new Promise((r) => setTimeout(r, 50));
    expect(sheet().textContent).not.toContain("062-012-9895");
  });
});

// ── 5b ────────────────────────────────────────────────────────────────────
// The owner (2026-12-15): "0125569024424 เลขประจำตัวผู้เสียภาษีของบริษัทในใบเสนอราคาให้ใช้เลขนี้". Our tax id is ONE fixed number
// (COMPANY.taxId) on every quotation: the form shows it as text — no box to type it in — and the paper prints it whatever the
// quotation itself carries (the stored `companyTaxId` stays in old documents, it is simply no longer shown, edited or printed).
describe("5b · our tax id is fixed: 0125569024424", () => {
  const LABEL = "เลขผู้เสียภาษี (บริษัทเรา)";
  const SHOWN = "0-1255-69024-42-4"; // the number as the accounting settings page shows it (formatTaxId)
  const section = () => document.getElementById("quote-section-seller") as HTMLElement;

  it("the seller section shows the label, the number as read-only text and the hint — and no box to type it in", async () => {
    await openNew();
    openSeller();
    // The label is still there, under the same words — but it labels no field.
    const label = Array.from(section().querySelectorAll("p, label, span, div")).find((el) => el.children.length === 0 && el.textContent?.trim() === LABEL);
    expect(label, "the label").toBeDefined();
    expect(() => field(LABEL)).toThrow();
    expect(label!.closest("label")).toBeNull();
    // The number is text (not an input, not a textarea), grouped as the accounting settings page groups it.
    const value = screen.getByTestId("quote-company-tax-id");
    expect(value.tagName).not.toBe("INPUT");
    expect(value.tagName).not.toBe("TEXTAREA");
    expect(value.textContent).toBe(SHOWN);
    expect(value.closest("label")).toBeNull();
    expect(section().contains(value)).toBe(true);
    // The small gray hint.
    const hint = within(section()).getByText("เลขนี้ใช้กับใบเสนอราคาทุกใบ");
    expect(hint.className).toContain("text-gray-500");
    // Not one input in the section is for the tax id: the old box's placeholder is gone, and none holds the number.
    expect(section().querySelector('input[placeholder="0-0000-00000-00-0"]')).toBeNull();
    for (const el of section().querySelectorAll<HTMLInputElement>("input, textarea")) {
      expect(el.value.replace(/[\s-]/g, "")).not.toBe("0125569024424");
      expect(el.value.replace(/[\s-]/g, "")).not.toBe("0125512345678");
    }
  });

  it("it is the same number whatever the latest quotation carried (DEFAULTS has another one) — and typing elsewhere in the section does not change it", async () => {
    await openNew();
    openSeller();
    await waitFor(() => expect(sheet().textContent).toContain("โทร. 062-012-9895")); // the defaults have arrived
    expect(screen.getByTestId("quote-company-tax-id").textContent).toBe(SHOWN);
    expect(section().textContent).not.toContain("0-1255-12345-67-8");
    fireEvent.change(field("โทรบริษัท"), { target: { value: "02-999-9999" } });
    expect(screen.getByTestId("quote-company-tax-id").textContent).toBe(SHOWN);
  });

  it("the collapsed summary names the fixed number, from COMPANY and not from the quotation", async () => {
    window.localStorage.setItem("quotation-last-seller-v1", JSON.stringify({ sellerName: "คุณวิชัย ยอดขาย" }));
    await openNew();
    await waitFor(() => expect(screen.getByTestId("seller-summary").textContent).toContain("โทร 062-012-9895"));
    expect(screen.getByTestId("seller-summary").textContent).toBe(`คุณวิชัย ยอดขาย · โทร 062-012-9895 · เลขภาษี ${SHOWN}`);
    expect(screen.getByTestId("seller-summary").textContent).not.toContain("0-1255-12345-67-8");
  });

  it("…even when the lookup failed and nothing else is known (the number is always there)", async () => {
    defaults = null;
    window.localStorage.setItem("quotation-last-seller-v1", JSON.stringify({ sellerName: "คุณวิชัย ยอดขาย" }));
    await openNew();
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.getByTestId("seller-summary").textContent).toBe(`คุณวิชัย ยอดขาย · เลขภาษี ${SHOWN}`);
  });

  it("a SAVED quotation that carries another number: the form shows the fixed one and the paper prints it", async () => {
    savedRecord = { ...SAVED, data: { ...SAVED.data, companyTaxId: "0-1234-56789-01-2" } };
    await openSaved();
    openSeller();
    expect(screen.getByTestId("quote-company-tax-id").textContent).toBe(SHOWN);
    expect(section().textContent).not.toContain("0-1234-56789-01-2");
    expect(sheet().textContent).toContain("เลขประจำตัวผู้เสียภาษี 0125569024424");
    expect(sheet().textContent).not.toContain("0123456789012");
  });

  it("…and one whose own is blank prints it too (it used to print a dash)", async () => {
    await openSaved();
    expect(sheet().textContent).toContain("เลขประจำตัวผู้เสียภาษี 0125569024424");
    expect(sheet().textContent).not.toContain("เลขประจำตัวผู้เสียภาษี —");
  });
});

// ── 6 ─────────────────────────────────────────────────────────────────────
// (There used to be a "คืนค่าเริ่มต้น" button here that put the three default
// conditions back. A new quotation now starts with none, so there is nothing to
// go back to: the button is gone, on a new quotation and on a saved one.)
describe("6 · there is no คืนค่าเริ่มต้น button any more", () => {
  it("not on a new quotation — with no condition, with one added, or with one edited", async () => {
    await openNew();
    expect(screen.queryByRole("button", { name: /คืนค่าเริ่มต้น/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "เพิ่มเงื่อนไข" }));
    const first = document.querySelector('.quote-form input[placeholder="หัวข้อ (เช่น เงื่อนไขชำระเงิน)"]') as HTMLInputElement;
    fireEvent.change(first, { target: { value: "ชำระเป็นงวด" } });
    expect(screen.queryByRole("button", { name: /คืนค่าเริ่มต้น/ })).toBeNull();
    expect(screen.queryByText(/คืนค่าเริ่มต้น|คืนค่าเงื่อนไขเริ่มต้น/)).toBeNull();
  });

  it("not on a saved quotation either — even an old one that opens with the three ready-made conditions", async () => {
    await openSaved();
    expect(screen.queryByRole("button", { name: /คืนค่าเริ่มต้น/ })).toBeNull();
    cleanup();
    visit("?id=qlegacy");
    render(<QuotationPage />);
    await waitFor(() => expect(document.body.textContent).toContain("QT010125-22"));
    expect(document.querySelectorAll('.quote-form input[placeholder="หัวข้อ (เช่น เงื่อนไขชำระเงิน)"]')).toHaveLength(3);
    expect(screen.queryByRole("button", { name: /คืนค่าเริ่มต้น/ })).toBeNull();
  });
});

// ── 7 ─────────────────────────────────────────────────────────────────────
describe("7 · save and download in one step while editing", () => {
  it("saves, then makes the PDF, then says it is kept — one toast, no question", async () => {
    await openNew();
    fillCompleteQuotation();
    fireEvent.click(screen.getByRole("button", { name: "บันทึก + ดาวน์โหลด PDF" }));
    await waitFor(() => expect(pdfSave).toHaveBeenCalledTimes(1));
    expect(posts).toHaveLength(1);
    expect(await screen.findByText(/ดาวน์โหลด PDF แล้ว — เก็บใบเสนอราคานี้ไว้ในระบบ 2 ปี/)).toBeInTheDocument();
    expect(screen.queryByText("ดาวน์โหลดเรียบร้อย ✅")).toBeNull();
    expect(status()).toBe("บันทึกแล้ว");
  });

  it("makes no PDF when the save fails", async () => {
    postStatus = 500;
    await openNew();
    fillCompleteQuotation();
    fireEvent.click(screen.getByRole("button", { name: "บันทึก + ดาวน์โหลด PDF" }));
    expect(await screen.findByText(/บันทึกใบเสนอราคาไม่สำเร็จ จึงยังไม่ได้สร้าง PDF/)).toBeInTheDocument();
    expect(pdfSave).not.toHaveBeenCalled();
  });

  it("after the download the quotation STAYS: kept and saved, its own link, nothing deleted and no new quotation started", async () => {
    await openNew();
    fillCompleteQuotation();
    fireEvent.click(screen.getByRole("button", { name: "บันทึก + ดาวน์โหลด PDF" }));
    await screen.findByText(/ดาวน์โหลด PDF แล้ว/);
    const id = posts[0].body.id;
    // (The URL became the saved quotation's own when it was saved; it never goes back to ?new=1.)
    expect(nav.replace).toHaveBeenCalledWith(`/quotation?id=${encodeURIComponent(id)}`);
    expect(nav.replace).not.toHaveBeenCalledWith("/quotation?new=1");
    expect(deletes).toHaveLength(0);
    expect(status()).toBe("บันทึกแล้ว");
  });
});

// ── 8 ─────────────────────────────────────────────────────────────────────
describe("8 · after บันทึก the page stays", () => {
  it("stays, is saved, and the URL names the saved quotation", async () => {
    await openNew();
    fireEvent.change(field("ชื่อผู้ติดต่อ"), { target: { value: "คุณลูกค้า" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "ไม่มีบริษัท" }));
    expect(status()).toBe("ยังไม่ได้บันทึก");
    fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
    await waitFor(() => expect(status()).toBe("บันทึกแล้ว"));
    const id = posts[0].body.id;
    expect(nav.replace).toHaveBeenCalledWith(`/quotation?id=${encodeURIComponent(id)}`);
    expect(nav.push).not.toHaveBeenCalled();
    // Leaving now does not ask.
    fireEvent.click(screen.getByRole("button", { name: "ใบเสนอราคาที่บันทึกไว้" }));
    expect(nav.push).toHaveBeenCalledWith("/quotation/saved");
  });

  it("a failed save says so and stays unsaved", async () => {
    postStatus = 500;
    await openNew();
    fireEvent.change(field("ชื่อผู้ติดต่อ"), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "ไม่มีบริษัท" }));
    fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
    expect(await screen.findByText(/บันทึกไม่สำเร็จ/)).toBeInTheDocument();
    expect(status()).toBe("ยังไม่ได้บันทึก");
  });

  it("saving again updates the same quotation (same id)", async () => {
    await openNew();
    nameTheCustomer();
    fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
    await waitFor(() => expect(posts).toHaveLength(1));
    fireEvent.change(field("ชื่อผู้ติดต่อ"), { target: { value: "แก้ต่อ" } });
    fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
    await waitFor(() => expect(posts).toHaveLength(2));
    expect(posts[1].body.id).toBe(posts[0].body.id);
    expect(posts[1].body.docNo).toBe(posts[0].body.docNo);
  });
});

// ── 9 ─────────────────────────────────────────────────────────────────────
describe("9 · Ctrl+S saves", () => {
  it("Ctrl+S and ⌘S save — on a Thai keyboard too", async () => {
    await openNew();
    nameTheCustomer();
    const e1 = new KeyboardEvent("keydown", { key: "s", code: "KeyS", ctrlKey: true, cancelable: true });
    act(() => { window.dispatchEvent(e1); });
    expect(e1.defaultPrevented).toBe(true);
    await waitFor(() => expect(posts).toHaveLength(1));
    act(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "ห", code: "KeyS", metaKey: true })); });
    await waitFor(() => expect(posts).toHaveLength(2));
  });

  it("other keys, and Ctrl+Shift+S, do nothing", async () => {
    await openNew();
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "s", code: "KeyS" }));
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "S", code: "KeyS", ctrlKey: true, shiftKey: true }));
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "p", code: "KeyP", ctrlKey: true }));
    });
    await new Promise((r) => setTimeout(r, 50));
    expect(posts).toHaveLength(0);
  });

  it("does nothing while only viewing", async () => {
    await openSaved("?id=q1&view=1");
    const e = new KeyboardEvent("keydown", { key: "s", code: "KeyS", ctrlKey: true, cancelable: true });
    act(() => { window.dispatchEvent(e); });
    expect(e.defaultPrevented).toBe(false);
    await new Promise((r) => setTimeout(r, 50));
    expect(posts).toHaveLength(0);
  });

  it("held down, saves once", async () => {
    await openNew();
    nameTheCustomer();
    // Our company's lines first: arriving DURING the save they rightly make
    // the screen differ from what was saved.
    await waitFor(() => expect(sheet().textContent).toContain("062-012-9895"));
    act(() => {
      for (let i = 0; i < 5; i++) window.dispatchEvent(new KeyboardEvent("keydown", { key: "s", code: "KeyS", ctrlKey: true }));
    });
    await waitFor(() => expect(status()).toBe("บันทึกแล้ว"));
    expect(posts).toHaveLength(1);
  });
});

// ── 10 ────────────────────────────────────────────────────────────────────
describe("10 · copy a line", () => {
  it("puts the same line right below it", async () => {
    await openSaved();
    fireEvent.click(screen.getByRole("button", { name: "ทำสำเนารายการ" }));
    const cards = screen.getAllByTestId("quote-item");
    expect(cards).toHaveLength(2);
    expect(cards.map((c) => c.querySelector("button span")?.textContent)).toEqual(["เครื่องชั่ง", "เครื่องชั่ง"]);
    expect(original().querySelectorAll("tr.bn-row")).toHaveLength(2);
  });

  it("lists a shared uploaded image once when saving, and the copy gets its own id", async () => {
    visit("?id=qimg");
    render(<QuotationPage />);
    await waitFor(() => expect(document.body.textContent).toContain("QT031126-30"));
    fireEvent.click(screen.getByRole("button", { name: "ทำสำเนารายการ" }));
    fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
    await waitFor(() => expect(posts).toHaveLength(1));
    const body = posts[0].body as unknown as { data: { items: { id: string; imageUrl: string }[] }; uploadedImages: string[] };
    expect(body.data.items.map((i) => i.imageUrl)).toEqual([IMG, IMG]);
    expect(new Set(body.data.items.map((i) => i.id)).size).toBe(2);
    expect(body.uploadedImages).toEqual([IMG]);
  });
});

// ── 11 ────────────────────────────────────────────────────────────────────
describe("11 · the detail box grows with the text", () => {
  it("2 rows empty, more with more lines, at most 12", async () => {
    await openNew();
    const box = document.querySelector('.quote-form textarea[placeholder="รายละเอียด / สเปค (ถ้ามี)"]') as HTMLTextAreaElement;
    expect(box).toHaveAttribute("rows", "2");
    fireEvent.change(box, { target: { value: "a\nb\nc\nd\ne" } });
    expect(box).toHaveAttribute("rows", "6");
    fireEvent.change(box, { target: { value: Array.from({ length: 30 }, () => "x").join("\n") } });
    expect(box).toHaveAttribute("rows", "12");
  });
});

// ── 12 ────────────────────────────────────────────────────────────────────
describe("12 · the last salesperson is remembered", () => {
  it("a new quotation starts with the one saved last from here", async () => {
    const first = await openNew();
    openSeller();
    fireEvent.change(field("ชื่อเซลล์"), { target: { value: "คุณวิชัย ยอดขาย" } });
    fireEvent.change(field("โทร (เซลล์)"), { target: { value: "086-111-1111" } });
    nameTheCustomer();
    fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
    await waitFor(() => expect(posts).toHaveLength(1));
    first.unmount();

    await openNew();
    expect(sheet().textContent).toContain("คุณวิชัย ยอดขาย");
    expect(sheet().textContent).toContain("086-111-1111");
    expect(status()).toBe("ใบใหม่");
  });

  it("not remembered when the save fails, and never put onto a saved quotation", async () => {
    postStatus = 500;
    const first = await openNew();
    openSeller();
    fireEvent.change(field("ชื่อเซลล์"), { target: { value: "คุณไม่ได้บันทึก" } });
    nameTheCustomer();
    fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
    await screen.findByText(/บันทึกไม่สำเร็จ/);
    first.unmount();
    window.localStorage.setItem("quotation-last-seller-v1", JSON.stringify({ sellerName: "คุณจำไว้" }));
    await openSaved();
    expect(sheet().textContent).toContain("คุณสมศรี เดิม");
    expect(sheet().textContent).not.toContain("คุณจำไว้");
    expect(sheet().textContent).not.toContain("คุณไม่ได้บันทึก");
  });
});

// ── 13 ────────────────────────────────────────────────────────────────────
describe("13 · the form in the order a quotation is written", () => {
  it("document, customer, items, terms, then who offers it", async () => {
    await openNew();
    const headings = Array.from(document.querySelectorAll(".quote-form section h2, .quote-form section > button span span:first-child")).map((h) => h.textContent);
    expect(headings).toEqual(["เอกสาร", "ลูกค้า", "รายการสินค้า (1)", "ส่วนลด / VAT / เงื่อนไข", "ผู้เสนอราคา (พนักงานขาย / บริษัทเรา)"]);
  });

  it("who offers it is folded to one line once there is a salesperson", async () => {
    window.localStorage.setItem("quotation-last-seller-v1", JSON.stringify({ sellerName: "คุณวิชัย ยอดขาย" }));
    await openNew();
    const toggle = screen.getByRole("button", { name: /ผู้เสนอราคา/ });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    await waitFor(() => expect(screen.getByTestId("seller-summary").textContent).toContain("คุณวิชัย ยอดขาย · โทร 062-012-9895"));
    expect(() => field("ชื่อเซลล์")).toThrow();
    fireEvent.click(toggle);
    expect(field("ชื่อเซลล์").value).toBe("คุณวิชัย ยอดขาย");
  });

  it("…and open while there is none", async () => {
    await openNew();
    expect(screen.getByRole("button", { name: /ผู้เสนอราคา/ })).toHaveAttribute("aria-expanded", "true");
  });

  it("stays open while a salesperson is typed into it (it used to fold on the first letter)", async () => {
    await openNew();
    fireEvent.change(field("ชื่อเซลล์"), { target: { value: "ค" } });
    expect(screen.getByRole("button", { name: /ผู้เสนอราคา/ })).toHaveAttribute("aria-expanded", "true");
    fireEvent.change(field("ชื่อเซลล์"), { target: { value: "คุณวิชัย" } });
    expect(field("ชื่อเซลล์").value).toBe("คุณวิชัย");
  });
});

// ── 14 ────────────────────────────────────────────────────────────────────
describe("14 · the total in Thai words", () => {
  it("is printed under the total, matching it", async () => {
    await openSaved();
    // 1,000 + 7% VAT.
    expect(sheet().textContent).toContain("1,070.00");
    expect(within(original()).getByTestId("quotation-baht-text").textContent).toBe(`(${bahtText(1070)})`);
    expect(within(original()).getByTestId("quotation-baht-text").textContent).toBe("(หนึ่งพันเจ็ดสิบบาทถ้วน)");
  });
});

// ── 15 ────────────────────────────────────────────────────────────────────
describe("15 · one way back", () => {
  it("one back button and a small link — no '← กลับ' or 🏠 button", async () => {
    await openNew();
    expect(screen.queryByRole("button", { name: "← กลับ" })).toBeNull();
    expect(screen.queryByRole("button", { name: /🏠/ })).toBeNull();
    expect(screen.getByRole("button", { name: "ใบเสนอราคาที่บันทึกไว้" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "กลับหน้าระบบจัดการ" })).toBeInTheDocument();
  });

  it("with unsaved edits it asks; บันทึกแล้วออก saves, then goes where the admin was going", async () => {
    await openNew();
    fireEvent.change(field("ชื่อผู้ติดต่อ"), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "ไม่มีบริษัท" }));
    fireEvent.click(screen.getByRole("link", { name: "กลับหน้าระบบจัดการ" }));
    expect(screen.getByText("มีการเปลี่ยนแปลงที่ยังไม่ได้บันทึก")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "บันทึกแล้วออก" }));
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith("/lol"));
    expect(posts).toHaveLength(1);
  });

  it("บันทึกแล้วออก stays put when the save fails", async () => {
    postStatus = 500;
    await openNew();
    fireEvent.change(field("ชื่อผู้ติดต่อ"), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "ไม่มีบริษัท" }));
    fireEvent.click(screen.getByRole("link", { name: "กลับหน้าระบบจัดการ" }));
    fireEvent.click(screen.getByRole("button", { name: "บันทึกแล้วออก" }));
    await screen.findByText(/บันทึกไม่สำเร็จ/);
    expect(nav.push).not.toHaveBeenCalled();
  });

  it("ออกโดยไม่บันทึก leaves, and drops the draft", async () => {
    await openNew();
    fireEvent.change(field("ชื่อผู้ติดต่อ"), { target: { value: "ไม่เอา" } });
    await waitFor(() => expect(drafts().new).toBeDefined(), { timeout: 2000 });
    fireEvent.click(screen.getByRole("button", { name: "ใบเสนอราคาที่บันทึกไว้" }));
    fireEvent.click(screen.getByRole("button", { name: /ออกโดยไม่บันทึก/ }));
    expect(nav.push).toHaveBeenCalledWith("/quotation/saved");
    expect(drafts().new).toBeUndefined();
  });
});

// ── 16 · 17 · 18 ──────────────────────────────────────────────────────────
describe("16–18 · one colour, plainer cards, the same look as the other pages", () => {
  it("no blue / green / purple / pink in the form; orange primary actions", async () => {
    await openSaved();
    const form = document.querySelector(".quote-form")!;
    expect(form.innerHTML).not.toMatch(/\b(?:bg|text|border)-(?:blue|green|emerald|purple|pink)-/);
    expect(screen.getByRole("button", { name: "บันทึก + ดาวน์โหลด PDF" }).className).toContain("bg-orange-500");
    expect(screen.getByRole("button", { name: "บันทึก" }).className).toContain("bg-white");
    expect(document.querySelector(".min-h-screen")!.className).toContain("bg-[#F8FAFC]");
  });

  it("an item card folds to one line, and ย่อทั้งหมด folds them all", async () => {
    await openSaved();
    const card = screen.getByTestId("quote-item");
    const header = within(card).getByRole("button", { expanded: true });
    expect(within(card).getByTestId("quote-item-total").textContent).toBe("1,000.00");
    fireEvent.click(header);
    expect(header).toHaveAttribute("aria-expanded", "false");
    expect(card.textContent).toContain("1 เครื่อง × 1,000.00");
    expect(within(card).queryByPlaceholderText("ชื่อเครื่อง / รุ่น")).toBeNull();
    fireEvent.click(header);

    fireEvent.click(screen.getByRole("button", { name: "ทำสำเนารายการ" }));
    fireEvent.click(screen.getByRole("button", { name: "ย่อทั้งหมด" }));
    expect(screen.getAllByTestId("quote-item").every((c) => !c.querySelector('input[placeholder="ชื่อเครื่อง / รุ่น"]'))).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "ขยายทั้งหมด" }));
    expect(document.querySelectorAll('.quote-form input[placeholder="ชื่อเครื่อง / รุ่น"]')).toHaveLength(2);
  });

  it("one short line explains the bill discount", async () => {
    await openNew();
    expect(document.body.textContent).not.toContain("ℹ️ ส่วนลดรายรายการจะถูกหักก่อน");
    expect(document.body.textContent).toContain("แล้วจึงคิด VAT");
  });

  it("the state is beside the title", async () => {
    await openSaved("?id=q1&view=1");
    expect(status()).toBe("ดูอย่างเดียว");
  });
});

// ── Found in the bug check ────────────────────────────────────────────────
describe("bug check · round 1", () => {
  it("a new version is never called saved", async () => {
    visit("?id=q1&action=clone");
    render(<QuotationPage />);
    await waitFor(() => expect(document.body.textContent).toContain("QT031126-30v1"));
    expect(status()).toBe("เวอร์ชันใหม่ · ยังไม่ได้บันทึก");
  });

  it("a link to a quotation that is gone opens a NEW one, and says so", async () => {
    visit("?id=gone");
    render(<QuotationPage />);
    expect(await screen.findByText(/ไม่พบใบเสนอราคานี้/)).toBeInTheDocument();
    await waitFor(() => expect(status()).toBe("ใบใหม่"));
  });

  it("while a draft is on offer the form is locked and nothing saves", async () => {
    const first = await openNew();
    fireEvent.change(field("ชื่อผู้ติดต่อ"), { target: { value: "ร่างเก่า" } });
    await waitFor(() => expect(drafts().new).toBeDefined(), { timeout: 2000 });
    first.unmount();

    await openNew();
    expect(field("ชื่อผู้ติดต่อ")).toBeDisabled();
    expect(screen.getByRole("button", { name: "บันทึก" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "บันทึก + ดาวน์โหลด PDF" })).toBeDisabled();
    act(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "s", code: "KeyS", ctrlKey: true })); });
    expect(await screen.findByText(/เลือก กู้คืน หรือ ทิ้ง/)).toBeInTheDocument();
    expect(posts).toHaveLength(0);
    expect(drafts().new?.state.customerContact).toBe("ร่างเก่า");

    fireEvent.click(within(screen.getByTestId("draft-offer")).getByRole("button", { name: "ทิ้ง" }));
    expect(field("ชื่อผู้ติดต่อ")).toBeEnabled();
    expect(screen.getByRole("button", { name: "บันทึก" })).toBeEnabled();
  });

  it("a second message is not cut short by the first one's timer", async () => {
    await openNew();
    nameTheCustomer();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
    await screen.findByText(/เก็บไว้ในระบบ 2 ปี/);
    await act(async () => { vi.advanceTimersByTime(2000); });
    act(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "s", code: "KeyS", ctrlKey: true })); });
    await waitFor(() => expect(posts).toHaveLength(2));
    // 3.5 s after the first message, 1.5 s after the second: still on screen.
    await act(async () => { vi.advanceTimersByTime(1500); });
    expect(screen.getByText(/เก็บไว้ในระบบ 2 ปี/)).toBeInTheDocument();
    await act(async () => { vi.advanceTimersByTime(1700); });
    expect(screen.queryByText(/เก็บไว้ในระบบ 2 ปี/)).toBeNull();
  });

  it("downloading a quotation while only viewing it does not change the remembered salesperson", async () => {
    window.localStorage.setItem("quotation-last-seller-v1", JSON.stringify({ sellerName: "คุณของฉัน" }));
    await openSaved("?id=q1&view=1");
    fireEvent.click(screen.getByRole("button", { name: /ดาวน์โหลด PDF/ }));
    await screen.findByText(/ดาวน์โหลด PDF แล้ว/);
    expect(JSON.parse(window.localStorage.getItem("quotation-last-seller-v1")!).sellerName).toBe("คุณของฉัน");
  });
});

// ── Adversarial review ────────────────────────────────────────────────────
describe("adversarial review", () => {
  const now = () => new Date().toISOString();
  const plant = (drafts: Record<string, unknown>) => window.localStorage.setItem(DRAFTS_STORAGE_KEY, JSON.stringify(drafts));

  it("one admin's draft is never offered to (or overwritten by) another on the same browser", async () => {
    auth.user = { userId: "u1", username: "a" };
    const first = await openNew();
    fireEvent.change(field("ชื่อผู้ติดต่อ"), { target: { value: "ของ u1" } });
    await waitFor(() => expect(drafts()["u1/new"]?.state.customerContact).toBe("ของ u1"), { timeout: 2000 });
    first.unmount();

    auth.user = { userId: "u2", username: "b" };
    const second = await openNew();
    expect(screen.queryByTestId("draft-offer")).toBeNull();
    fireEvent.change(field("ชื่อผู้ติดต่อ"), { target: { value: "ของ u2" } });
    await waitFor(() => expect(drafts()["u2/new"]?.state.customerContact).toBe("ของ u2"), { timeout: 2000 });
    expect(drafts()["u1/new"].state.customerContact).toBe("ของ u1");
    second.unmount();

    auth.user = { userId: "u1", username: "a" };
    await openNew();
    fireEvent.click(within(screen.getByTestId("draft-offer")).getByRole("button", { name: "กู้คืน" }));
    expect(field("ชื่อผู้ติดต่อ").value).toBe("ของ u1");
  });

  it("the remembered salesperson is per admin too", async () => {
    window.localStorage.setItem("quotation-last-seller-v1:u1", JSON.stringify({ sellerName: "คุณของ u1" }));
    auth.user = { userId: "u2", username: "b" };
    const other = await openNew();
    expect(sheet().textContent).not.toContain("คุณของ u1");
    other.unmount();
    auth.user = { userId: "u1", username: "a" };
    await openNew();
    expect(sheet().textContent).toContain("คุณของ u1");
  });

  it("a draft of a quotation someone has saved since says so before it is restored", async () => {
    const first = await openSaved();
    fireEvent.change(field("ชื่อผู้ติดต่อ"), { target: { value: "แก้ของฉัน" } });
    await waitFor(() => expect(drafts()["edit:q1"]?.base).toBeDefined(), { timeout: 2000 });
    first.unmount();
    savedRecord = { ...SAVED, data: { ...SAVED.data, note: "แก้โดยคนอื่น" } };
    await openSaved();
    expect(screen.getByTestId("draft-stale").textContent).toContain("ถูกบันทึกใหม่หลังจากร่างนี้");
  });

  it("…and says nothing when the saved quotation is as it was", async () => {
    const first = await openSaved();
    fireEvent.change(field("ชื่อผู้ติดต่อ"), { target: { value: "แก้ของฉัน" } });
    await waitFor(() => expect(drafts()["edit:q1"]?.base).toBeDefined(), { timeout: 2000 });
    first.unmount();
    await openSaved();
    expect(screen.getByTestId("draft-offer")).toBeInTheDocument();
    expect(screen.queryByTestId("draft-stale")).toBeNull();
  });

  it("a malformed draft is never offered, and the page still opens", async () => {
    plant({
      new: { savedAt: now(), state: { items: "oops" } },
      "edit:q1": { savedAt: now(), state: { items: [null] } },
    });
    const a = await openNew();
    expect(screen.queryByTestId("draft-offer")).toBeNull();
    expect(drafts().new).toBeUndefined();
    a.unmount();
    await openSaved();
    expect(screen.queryByTestId("draft-offer")).toBeNull();
    expect(field("ชื่อผู้ติดต่อ").value).toBe("คุณลูกค้า เดิม");
  });

  it("a draft kept with no conditions list at all comes back with the three ready-made conditions, as it always did", async () => {
    const state: Record<string, unknown> = { ...SAVED.data, id: "d1", docNo: "QT-DRAFT" };
    delete state.conditions;
    plant({ new: { savedAt: now(), state } });
    await openNew();
    fireEvent.click(within(screen.getByTestId("draft-offer")).getByRole("button", { name: "กู้คืน" }));
    expect(
      (original().querySelector(".bn-note p.whitespace-pre-line")?.textContent ?? "")
        .split("\n")
        .map((t) => t.trim())
        .filter((t) => t.startsWith("•"))
    ).toEqual([
      "• เงื่อนไขชำระเงิน: ชำระเงิน 100% ก่อนส่งมอบสินค้า",
      "• กำหนดส่งมอบ: 30-45 วัน หลังยืนยันการสั่งซื้อ",
      "• การรับประกัน: รับประกันสินค้า 1 ปี",
    ]);
  });

  it("a draft that says nothing new is dropped, not offered", async () => {
    plant({ "edit:q1": { savedAt: now(), state: { ...SAVED.data, id: "q1" } } });
    await openSaved();
    expect(screen.queryByTestId("draft-offer")).toBeNull();
    expect(drafts()["edit:q1"]).toBeUndefined();
  });

  it("…an old quotation's too, though its conditions get new ids on every load", async () => {
    const defaultsWithIds = [
      { id: "x1", label: "เงื่อนไขชำระเงิน", value: "ชำระเงิน 100% ก่อนส่งมอบสินค้า" },
      { id: "x2", label: "กำหนดส่งมอบ", value: "30-45 วัน หลังยืนยันการสั่งซื้อ" },
      { id: "x3", label: "การรับประกัน", value: "รับประกันสินค้า 1 ปี" },
    ];
    plant({ "edit:qlegacy": { savedAt: now(), state: { ...LEGACY.data, id: "qlegacy", conditions: defaultsWithIds } } });
    visit("?id=qlegacy");
    render(<QuotationPage />);
    await waitFor(() => expect(document.body.textContent).toContain("QT010125-22"));
    expect(screen.queryByTestId("draft-offer")).toBeNull();
  });

  it("opens the document only once the signed-in user is known", async () => {
    plant({ "u1/new": { savedAt: now(), state: { ...SAVED.data, id: "d1", docNo: "QT-DRAFT" } } });
    auth.isLoggedIn = false;
    auth.isLoading = true;
    visit("?new=1");
    const { rerender } = render(<QuotationPage />);
    expect(screen.queryByTestId("draft-offer")).toBeNull();
    auth.isLoggedIn = true;
    auth.isLoading = false;
    auth.user = { userId: "u1", username: "a" };
    rerender(<QuotationPage />);
    expect(await screen.findByTestId("draft-offer")).toBeInTheDocument();
    expect(screen.getByTestId("draft-offer").textContent).toContain("QT-DRAFT");
  });
});

// ── เครดิต (วัน) — the fourth box of ① เอกสาร (step 4.2) ──────────────────────────────────────────────
// `creditDays` is OPTIONAL on the saved blob, like `customerId` / `noCompany`: written only when a number is typed, REMOVED when
// the box is emptied, so a quotation saved before it existed opens, compares and saves exactly as it was.
describe("เครดิต (วัน)", () => {
  const credit = () => field("เครดิต (วัน)") as HTMLInputElement;
  const type = (value: string) => fireEvent.change(credit(), { target: { value } });
  const saveNow = async () => {
    const before = posts.length;
    fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
    await waitFor(() => expect(posts).toHaveLength(before + 1));
    return posts[before].body.data;
  };
  const WITH_CREDIT = { ...SAVED, data: { ...SAVED.data, creditDays: 45 } };

  it("is the fourth box of ① เอกสาร, after ยืนราคา (วัน): a text input for digits, starting at 30 on a new quotation", async () => {
    await openNew();
    const box = credit();
    expect(box.id).toBe("quote-credit-days");
    expect(box.type).toBe("text");
    expect(box.getAttribute("inputmode")).toBe("numeric");
    // The owner (2026-12-15): "เครดิตในใบเสนอราคาให้ค่าเริ่มต้นเป็น 30 วัน" — a NEW quotation starts with 30 in the box.
    expect(box.value).toBe("30");
    // The labels of the section, in order (the grid is the box's parent's parent).
    const grid = box.parentElement!.parentElement!;
    expect([...grid.querySelectorAll("label")].map((l) => l.textContent?.trim())).toEqual(["เลขที่ (No.)", "วันที่ (Date)", "ยืนราคา (วัน)", "เครดิต (วัน)"]);
    expect(grid.className).toContain("xl:grid-cols-2");
    expect(grid.className).not.toContain("76px");
  });

  it("typing 30 and saving sends creditDays: 30 — a NUMBER — in the saved data", async () => {
    await openNew();
    nameTheCustomer();
    type("30");
    expect(credit().value).toBe("30");
    expect((await saveNow()).creditDays).toBe(30);
  });

  it("anything but digits is ignored", async () => {
    await openNew();
    nameTheCustomer();
    type("3");
    type("3a");
    expect(credit().value).toBe("3");
    type("abc");
    expect(credit().value).toBe("");
    type("2 5");
    expect(credit().value).toBe("25");
    expect((await saveNow()).creditDays).toBe(25);
  });

  it("at most three digits are kept", async () => {
    await openNew();
    nameTheCustomer();
    type("123456");
    expect(credit().value).toBe("123");
    expect((await saveNow()).creditDays).toBe(123);
  });

  it("0 is kept as 0 (pay at once), not mistaken for an empty box", async () => {
    await openNew();
    nameTheCustomer();
    type("0");
    expect(credit().value).toBe("0");
    expect((await saveNow()).creditDays).toBe(0);
  });

  it("emptying the box REMOVES the key from the saved data — never null, never NaN", async () => {
    await openNew();
    nameTheCustomer();
    type("30");
    type("");
    expect(credit().value).toBe("");
    const data = await saveNow();
    expect("creditDays" in data).toBe(false);
  });

  it("a quotation nobody typed a เครดิต into saves with the starting 30 — a NUMBER, not a string", async () => {
    await openNew();
    nameTheCustomer();
    expect((await saveNow()).creditDays).toBe(30);
  });

  // The owner (2026-12-15): "เครดิตในใบเสนอราคาให้ค่าเริ่มต้นเป็น 30 วัน". Only a BRAND-NEW quotation gets the 30: it is put on by the page's
  // `freshState` (a new document: the first one, and "เริ่มใหม่"), NOT in `emptyState()` — every saved quotation, kept draft and new
  // version is spread over `emptyState()`, so a 30 there would open an old quotation (which has no creditDays key) with 30 in it.
  describe("the starting 30 belongs to a brand-new quotation only", () => {
    const OLD_DRAFT_OF_NEW = (extra: Record<string, unknown> = {}) => ({
      savedAt: new Date().toISOString(),
      autoDocNo: true,
      state: { ...SAVED.data, id: "dn1", docNo: "QT-DRAFT", customerContact: "คุณร่าง", ...extra },
    });

    it("a new quotation shows 30 in the box and holds creditDays: 30 — and is still a clean 'ใบใหม่', kept as no draft", async () => {
      await openNew();
      expect(credit().value).toBe("30");
      expect(status()).toBe("ใบใหม่");
      // Untouched: the 30 alone is not an edit, so nothing is written as a draft.
      await new Promise((r) => setTimeout(r, 700));
      expect(drafts()).toEqual({});
    });

    it("typing another number or emptying the box still works on a new quotation; emptying REMOVES the key", async () => {
      await openNew();
      type("45");
      expect(credit().value).toBe("45");
      expect(status()).toBe("ยังไม่ได้บันทึก");
      type("");
      expect(credit().value).toBe("");
      nameTheCustomer();
      expect("creditDays" in (await saveNow())).toBe(false);
    });

    it("the paper of a new quotation says เครดิต 30 วัน", async () => {
      await openNew();
      expect(detail("เครดิต")).toBe("30 วัน");
    });

    it("every way of starting a new quotation gives 30 — a second visit to ?new=1 after the first was changed and left starts at 30 again", async () => {
      const first = await openNew();
      type("90");
      expect(credit().value).toBe("90");
      first.unmount();
      window.localStorage.clear(); // (the unsaved 90 would otherwise be offered back as a draft)
      await openNew();
      expect(credit().value).toBe("30");
      expect(status()).toBe("ใบใหม่");
    });

    it("an OLD saved quotation (no creditDays key) opens with the box EMPTY — the 30 is never put on it — and has no such key when saved", async () => {
      await openSaved();
      expect(credit().value).toBe("");
      expect(status()).toBe("บันทึกแล้ว");
      expect(detail("เครดิต")).toBe("—");
      expect("creditDays" in (await saveNow())).toBe(false);
    });

    it("viewing an old saved quotation (?view=1) shows no 30 either", async () => {
      await openSaved("?id=q1&view=1");
      expect(detail("เครดิต")).toBe("—");
      expect(document.body.textContent).not.toMatch(/เครดิต\s*30 วัน/);
    });

    it("a new version (New Ver.) of an old quotation keeps what its source has — no key, an empty box — not 30", async () => {
      visit("?id=q1&action=clone");
      render(<QuotationPage />);
      await waitFor(() => expect(document.body.textContent).toContain("QT031126-30v1"));
      expect(credit().value).toBe("");
      expect(detail("เครดิต")).toBe("—");
      nameTheCustomer();
      expect("creditDays" in (await saveNow())).toBe(false);
    });

    it("a new version made from the open quotation (แก้ไข New Ver.) keeps its source's value too — 45 stays 45, none stays none", async () => {
      savedRecord = WITH_CREDIT;
      await openSaved("?id=q1&view=1");
      fireEvent.click(screen.getByRole("button", { name: /New Ver/ }));
      await waitFor(() => expect(document.body.textContent).toContain("QT031126-30v1"));
      expect(credit().value).toBe("45");
      cleanup();
      savedRecord = SAVED;
      await openSaved("?id=q1&view=1");
      fireEvent.click(screen.getByRole("button", { name: /New Ver/ }));
      await waitFor(() => expect(document.body.textContent).toContain("QT031126-30v1"));
      expect(credit().value).toBe("");
    });

    it("restoring a draft keeps what the draft holds: one made before there was a 30 (no key) opens EMPTY, one with 45 opens with 45", async () => {
      window.localStorage.setItem(DRAFTS_STORAGE_KEY, JSON.stringify({ "new": OLD_DRAFT_OF_NEW() }));
      await openNew();
      fireEvent.click(within(await screen.findByTestId("draft-offer")).getByRole("button", { name: "กู้คืน" }));
      expect(credit().value).toBe("");
      cleanup();
      window.localStorage.clear();
      window.localStorage.setItem(DRAFTS_STORAGE_KEY, JSON.stringify({ "new": OLD_DRAFT_OF_NEW({ creditDays: 45 }) }));
      await openNew();
      fireEvent.click(within(await screen.findByTestId("draft-offer")).getByRole("button", { name: "กู้คืน" }));
      expect(credit().value).toBe("45");
    });
  });

  it("an OLD saved quotation (no creditDays) opens with the box empty and is NOT unsaved — and saved again it still has no such key", async () => {
    await openSaved();
    expect(credit().value).toBe("");
    expect(status()).toBe("บันทึกแล้ว");
    // Clicking into the box and out again changes nothing.
    fireEvent.focus(credit());
    fireEvent.blur(credit());
    expect(status()).toBe("บันทึกแล้ว");
    expect("creditDays" in (await saveNow())).toBe(false);
  });

  it("a saved เครดิต opens in the box, clean, and is saved back as it was", async () => {
    savedRecord = WITH_CREDIT;
    await openSaved();
    expect(credit().value).toBe("45");
    expect(status()).toBe("บันทึกแล้ว");
    expect((await saveNow()).creditDays).toBe(45);
  });

  it("changing it makes the document unsaved; changing it back to what it was makes it clean again", async () => {
    savedRecord = WITH_CREDIT;
    await openSaved();
    type("60");
    expect(status()).toBe("ยังไม่ได้บันทึก");
    type("45");
    expect(status()).toBe("บันทึกแล้ว");
  });

  it("it is kept in the browser draft with the rest of the document", async () => {
    await openNew();
    // (A new quotation already holds 30, so typing 30 would change nothing — 45 is an edit.)
    type("45");
    await waitFor(() => expect(drafts().new?.state.creditDays).toBe(45), { timeout: 2000 });
  });

  it("แก้ไข (New Ver.) carries it into the new version", async () => {
    savedRecord = WITH_CREDIT;
    visit("?id=q1&action=clone");
    render(<QuotationPage />);
    await waitFor(() => expect(document.body.textContent).toContain("QT031126-30v1"));
    expect(credit().value).toBe("45");
  });

  it("is printed on the paper beside ยืนราคา — and as a dash when nobody typed one", async () => {
    savedRecord = WITH_CREDIT;
    await openSaved();
    expect(detail("เครดิต")).toBe("45 วัน");
    // (วันที่ 2026-11-03 + 30 days — the owner, 2026-12-15: ยืนราคา says the day it runs to.)
    expect(detail("ยืนราคา")).toBe("30 วัน (ถึงวันที่ 03/12/2026)");
    cleanup();
    savedRecord = SAVED;
    await openSaved();
    expect(detail("เครดิต")).toBe("—");
    expect(detail("ยืนราคา")).toBe("30 วัน (ถึงวันที่ 03/12/2026)");
  });
});

// ── ยืนราคา — the day it runs to (the owner, 2026-12-15) ───────────────────────────────────────────────
describe("ยืนราคา on the paper says the day it runs to", () => {
  it("follows the box on the page: วันที่ 2026-11-03 + 45 days is 18/12/2026; emptying the box (0) is the day itself", async () => {
    await openSaved();
    expect(detail("ยืนราคา")).toBe("30 วัน (ถึงวันที่ 03/12/2026)");
    fireEvent.change(field("ยืนราคา (วัน)"), { target: { value: "45" } });
    expect(detail("ยืนราคา")).toBe("45 วัน (ถึงวันที่ 18/12/2026)");
    fireEvent.change(field("ยืนราคา (วัน)"), { target: { value: "0" } });
    expect(detail("ยืนราคา")).toBe("0 วัน (ถึงวันที่ 03/11/2026)");
  });

  it("a new quotation is dated today, so it already says the day it runs to", async () => {
    await openNew();
    expect(detail("ยืนราคา")).toMatch(/^30 วัน \(ถึงวันที่ \d{2}\/\d{2}\/\d{4}\)$/);
  });
});
