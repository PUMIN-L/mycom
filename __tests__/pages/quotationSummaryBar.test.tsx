/**
 * The quotation builder's bottom bar: the money as it stands, what the quotation
 * still lacks (each a jump to the field), the ask before downloading an
 * incomplete one, and when the draft was last kept.
 * (The pure rules are pinned in __tests__/lib/quoteChecks.test.ts.)
 */
import { render, screen, fireEvent, waitFor, within, cleanup, act } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const nav = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: nav.push, replace: nav.replace, prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/quotation",
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
vi.mock("@/app/context/AuthContext", () => ({
  useAuth: () => ({ isLoggedIn: true, isLoading: false, user: null }),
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
import { DRAFTS_STORAGE_KEY } from "@/app/quotation/quoteDraft";

// ── Fixtures ────────────────────────────────────────────────────────────────
/** Saved, but with nothing filled in — for the view-only case. */
const BARE = {
  id: "qbare",
  docNo: "QT031126-31",
  data: {
    docNo: "QT031126-31", docDate: "2026-11-03", validDays: 30,
    sellerName: "", sellerPhone: "", sellerEmail: "",
    companyPhone: "", companyEmail: "", companyTaxId: "",
    customerContact: "", customerCompany: "", customerAddress: "", customerPhone: "", customerEmail: "",
    items: [], discount: 0, discountType: "amount", vatEnabled: true, conditions: [], note: "",
  },
};

let posts: unknown[] = [];
function installFetch() {
  posts = [];
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const json = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body });
    if (url === "/api/quotations" && init?.method === "POST") {
      posts.push(JSON.parse(String(init.body)));
      return json({ ok: true });
    }
    if (url === "/api/quotations/qbare") return json(BARE);
    if (url === "/api/quotations/company-defaults") return json({ error: "x" }, 500);
    if (url === "/api/product-specs") return json({ data: [] });
    return json([]);
  }));
}

/** Scoped to the FORM: the printed sheet repeats some labels verbatim. */
function field(label: string): HTMLInputElement | HTMLTextAreaElement {
  const lab = Array.from(document.querySelectorAll(".quote-form label")).find((l) => l.textContent?.trim() === label);
  const el = lab?.parentElement?.querySelector("input, textarea");
  if (!el) throw new Error(`no field under ${label}`);
  return el as HTMLInputElement;
}
const bar = () => screen.getByTestId("quote-summary-bar");
/** The quotation paper in the preview (all its text is there twice: its sheets and the hidden copy it measures). */
const sheet = () => document.querySelector<HTMLElement>('#quote-paper [data-testid="quotation-paper"]')!;
const nameInput = () => screen.getByPlaceholderText("ชื่อเครื่อง / รุ่น") as HTMLInputElement;
const problemsButton = (n: number) => screen.getByRole("button", { name: `ยังขาด ${n} อย่าง` });
const drafts = () => JSON.parse(window.localStorage.getItem(DRAFTS_STORAGE_KEY) || "{}");

async function openNew() {
  window.history.replaceState(null, "", "/quotation?new=1");
  const utils = render(<QuotationPage />);
  await waitFor(() => expect((field("เลขที่ (No.)") as HTMLInputElement).value).not.toBe(""));
  return utils;
}

/** A quotation is saved, printed or downloaded only with the contact's name AND the company's
 *  (or the "ไม่มีบริษัท" tick) — see quotationRequiredNames. Tests about everything else name the
 *  customer first, so that only the rest is lacking. */
function nameTheCustomer() {
  fireEvent.change(field("ชื่อผู้ติดต่อ"), { target: { value: "คุณลูกค้า" } });
  fireEvent.click(screen.getByRole("checkbox", { name: "ไม่มีบริษัท" }));
}

/** Everything a quotation needs, typed into a new one — its หมายเหตุ too (an empty one is listed as a problem since 2026-12-19). */
function fillComplete() {
  nameTheCustomer();
  fireEvent.change(nameInput(), { target: { value: "เครื่องชั่ง" } });
  fireEvent.change(field("ราคา/หน่วย (฿)"), { target: { value: "1000" } });
  fireEvent.change(field("ชื่อเซลล์"), { target: { value: "คุณวิชัย" } });
  fireEvent.change(field("หมายเหตุเพิ่มเติม"), { target: { value: "ขอบคุณครับ" } });
}

const scrolled = vi.fn();
const realScrollIntoView = Element.prototype.scrollIntoView;

beforeEach(() => {
  window.localStorage.clear();
  nav.push.mockClear();
  nav.replace.mockClear();
  pdfSave.mockClear();
  scrolled.mockClear();
  // jsdom has no scrollIntoView.
  Element.prototype.scrollIntoView = scrolled as unknown as typeof Element.prototype.scrollIntoView;
  installFetch();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  Element.prototype.scrollIntoView = realScrollIntoView;
  window.history.replaceState(null, "", "/");
});

// ── The bar and the paper ───────────────────────────────────────────────────
describe("the bar sits in the form, never on the printed paper", () => {
  it("is in the form column, outside the paper, which is in the preview pane", async () => {
    await openNew();
    expect(document.querySelector(".quote-form")!.contains(bar())).toBe(true);
    expect(sheet().contains(bar())).toBe(false);
    expect(document.getElementById("quote-preview-pane")!.contains(sheet())).toBe(true);
    // Nothing of the bar leaks onto the paper.
    expect(sheet().textContent).not.toContain("ยังขาด");
    expect(sheet().textContent).not.toContain("สุทธิ");
  });

  it("is not inside the fieldset that locks the form (it is not a control to edit)", async () => {
    await openNew();
    expect(bar().closest("fieldset")).toBeNull();
  });

  it("the sections and each item card have ids to jump to", async () => {
    await openNew();
    for (const id of ["quote-section-document", "quote-section-customer", "quote-section-items", "quote-section-seller"]) {
      expect(document.getElementById(id), id).not.toBeNull();
    }
    const card = screen.getByTestId("quote-item");
    expect(card.id).toMatch(/^item-.+/);
    expect(document.querySelector(".quote-form")!.contains(card)).toBe(true);
  });
});

// ── 1 · the money ───────────────────────────────────────────────────────────
describe("the money in the bar", () => {
  it("shows the total, VAT and the net — and no discount while there is none", async () => {
    await openNew();
    fireEvent.change(field("ราคา/หน่วย (฿)"), { target: { value: "1000" } });
    const text = bar().textContent!;
    expect(text).toContain("รวม 1,000.00");
    expect(text).toContain("VAT 7% 70.00");
    expect(text).toContain("สุทธิ 1,070.00 บาท");
    expect(text).not.toContain("ส่วนลด");
  });

  it("adds the line discounts and the bill discount into ONE ส่วนลด figure", async () => {
    await openNew();
    fireEvent.change(field("จำนวน"), { target: { value: "2" } });
    fireEvent.change(field("ราคา/หน่วย (฿)"), { target: { value: "1000" } }); // 2,000.00
    fireEvent.change(field("ส่วนลดรายการนี้"), { target: { value: "100" } });
    fireEvent.blur(field("ส่วนลดรายการนี้"));
    fireEvent.change(field("ส่วนลดท้ายใบ"), { target: { value: "50" } });
    const text = bar().textContent!;
    expect(text).toContain("รวม 2,000.00");
    expect(text).toContain("ส่วนลด 150.00");
    // 2,000 − 100 − 50 = 1,850; VAT 7% = 129.50; net 1,979.50
    expect(text).toContain("VAT 7% 129.50");
    expect(text).toContain("สุทธิ 1,979.50 บาท");
    // The paper prints the same net.
    expect(sheet().textContent).toContain("1,979.50");
  });

  it("a bill discount alone shows up too", async () => {
    await openNew();
    fireEvent.change(field("ราคา/หน่วย (฿)"), { target: { value: "1000" } });
    fireEvent.change(field("ส่วนลดท้ายใบ"), { target: { value: "100" } });
    expect(bar().textContent).toContain("ส่วนลด 100.00");
    expect(bar().textContent).toContain("สุทธิ 963.00 บาท");
  });

  it("with VAT off there is no VAT figure and the net is the total after discounts", async () => {
    await openNew();
    fireEvent.change(field("ราคา/หน่วย (฿)"), { target: { value: "1000" } });
    fireEvent.click(screen.getByLabelText(/คิดภาษีมูลค่าเพิ่ม/));
    const text = bar().textContent!;
    expect(text).not.toContain("VAT");
    expect(text).toContain("รวม 1,000.00");
    expect(text).toContain("สุทธิ 1,000.00 บาท");
    fireEvent.click(screen.getByLabelText(/คิดภาษีมูลค่าเพิ่ม/));
    expect(bar().textContent).toContain("VAT 7% 70.00");
  });

  it("an empty new quotation reads zero", async () => {
    await openNew();
    expect(bar().textContent).toContain("สุทธิ 0.00 บาท");
  });
});

// ── 2 · what is missing ─────────────────────────────────────────────────────
describe("ยังขาด n อย่าง", () => {
  it("a new quotation lacks its customer's two names, its line's price and name, the salesperson — and, last, a หมายเหตุ", async () => {
    await openNew();
    const btn = problemsButton(6);
    expect(btn).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("list")).toBeNull();
    fireEvent.click(btn);
    expect(btn).toHaveAttribute("aria-expanded", "true");
    const list = within(bar()).getByRole("list");
    expect(within(list).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "ยังไม่ได้ใส่ชื่อลูกค้า (ผู้ติดต่อ)",
      "ยังไม่ได้ใส่ชื่อบริษัทลูกค้า",
      "รายการที่ 1: ยังไม่มีชื่อ",
      "รายการที่ 1: ราคาเป็น 0",
      "ยังไม่ได้ใส่ชื่อพนักงานขาย",
      "ยังไม่ได้ใส่หมายเหตุ (ไม่บังคับ)",
    ]);
    fireEvent.click(btn);
    expect(btn).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("shrinks as things are filled in, and goes when nothing is lacking", async () => {
    await openNew();
    fireEvent.change(field("ชื่อผู้ติดต่อ"), { target: { value: "คุณลูกค้า" } });
    problemsButton(5);
    fireEvent.change(field("บริษัทลูกค้า"), { target: { value: "บริษัท ทดสอบ" } });
    problemsButton(4);
    fireEvent.change(nameInput(), { target: { value: "เครื่องชั่ง" } });
    problemsButton(3);
    fireEvent.change(field("ราคา/หน่วย (฿)"), { target: { value: "1000" } });
    fireEvent.change(field("ชื่อเซลล์"), { target: { value: "คุณวิชัย" } });
    // Only the soft one is left: the empty หมายเหตุ.
    problemsButton(1);
    fireEvent.change(field("หมายเหตุเพิ่มเติม"), { target: { value: "ขอบคุณครับ" } });
    expect(within(bar()).queryByRole("button")).toBeNull();
    expect(bar().textContent).not.toContain("ยังขาด");
  });

  it("an open list closes by itself once nothing is lacking, and stays shut when something is lacking again", async () => {
    await openNew();
    fillComplete();
    fireEvent.change(field("ชื่อผู้ติดต่อ"), { target: { value: "" } });
    fireEvent.click(problemsButton(1));
    expect(within(bar()).getByRole("list")).toBeInTheDocument();
    fireEvent.change(field("ชื่อผู้ติดต่อ"), { target: { value: "คุณลูกค้า" } });
    expect(screen.queryByRole("list")).toBeNull();
    fireEvent.change(field("ชื่อผู้ติดต่อ"), { target: { value: "" } });
    expect(problemsButton(1)).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("a problem scrolls to its field and focuses it (the customer)", async () => {
    await openNew();
    fireEvent.click(problemsButton(6));
    fireEvent.click(screen.getByRole("button", { name: "ยังไม่ได้ใส่ชื่อลูกค้า (ผู้ติดต่อ)" }));
    expect(document.activeElement).toBe(field("ชื่อผู้ติดต่อ"));
    expect(scrolled).toHaveBeenCalled();
    expect(scrolled.mock.contexts.at(-1)).toBe(field("ชื่อผู้ติดต่อ"));
    // The list gets out of the way of the field.
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("…a line's name, and its price", async () => {
    await openNew();
    fireEvent.click(problemsButton(6));
    fireEvent.click(screen.getByRole("button", { name: "รายการที่ 1: ราคาเป็น 0" }));
    expect(document.activeElement).toBe(field("ราคา/หน่วย (฿)"));
    fireEvent.click(problemsButton(6));
    fireEvent.click(screen.getByRole("button", { name: "รายการที่ 1: ยังไม่มีชื่อ" }));
    expect(document.activeElement).toBe(nameInput());
  });

  it("…the empty หมายเหตุ: the note's own box, with the cursor in it", async () => {
    await openNew();
    fillComplete();
    fireEvent.change(field("หมายเหตุเพิ่มเติม"), { target: { value: "" } });
    fireEvent.click(problemsButton(1));
    fireEvent.click(screen.getByRole("button", { name: "ยังไม่ได้ใส่หมายเหตุ (ไม่บังคับ)" }));
    expect(document.activeElement).toBe(field("หมายเหตุเพิ่มเติม"));
    expect(document.activeElement).toBe(document.getElementById("quote-note"));
    expect(scrolled.mock.contexts.at(-1)).toBe(field("หมายเหตุเพิ่มเติม"));
  });

  it("…a quantity of 0", async () => {
    await openNew();
    fillComplete();
    fireEvent.change(field("จำนวน"), { target: { value: "0" } });
    fireEvent.click(problemsButton(1));
    fireEvent.click(screen.getByRole("button", { name: "รายการที่ 1: จำนวนเป็น 0" }));
    expect(document.activeElement).toBe(field("จำนวน"));
  });

  it("expands a folded line first", async () => {
    await openNew();
    fillComplete();
    fireEvent.change(field("ราคา/หน่วย (฿)"), { target: { value: "0" } });
    const card = screen.getByTestId("quote-item");
    const header = within(card).getByRole("button", { expanded: true });
    fireEvent.click(header);
    expect(header).toHaveAttribute("aria-expanded", "false");
    expect(within(card).queryByPlaceholderText("0.00")).toBeNull();

    fireEvent.click(problemsButton(1));
    fireEvent.click(screen.getByRole("button", { name: "รายการที่ 1: ราคาเป็น 0" }));
    expect(within(card).getByRole("button", { name: /เครื่องชั่ง/ })).toHaveAttribute("aria-expanded", "true");
    expect(document.activeElement).toBe(field("ราคา/หน่วย (฿)"));
    expect(scrolled).toHaveBeenCalled();
  });

  it("goes to the right line among several", async () => {
    await openNew();
    fillComplete();
    fireEvent.click(screen.getByRole("button", { name: "ทำสำเนารายการ" }));
    // The copy (#2) loses its name.
    const names = screen.getAllByPlaceholderText("ชื่อเครื่อง / รุ่น") as HTMLInputElement[];
    fireEvent.change(names[1], { target: { value: "" } });
    fireEvent.click(problemsButton(1));
    fireEvent.click(screen.getByRole("button", { name: "รายการที่ 2: ยังไม่มีชื่อ" }));
    expect(document.activeElement).toBe((screen.getAllByPlaceholderText("ชื่อเครื่อง / รุ่น") as HTMLInputElement[])[1]);
  });

  it("no lines at all: jumps to the add-line button", async () => {
    await openNew();
    fillComplete();
    fireEvent.click(screen.getByRole("button", { name: "ลบรายการ" }));
    fireEvent.click(problemsButton(1));
    fireEvent.click(screen.getByRole("button", { name: "ยังไม่มีรายการสินค้า" }));
    // The add-line button in the items header (id quote-add-item) — renamed
    // "+ รายการพิมพ์เอง", and repeated under the list, hence the id.
    const addLine = document.getElementById("quote-add-item")!;
    expect(addLine).toHaveTextContent("+ รายการพิมพ์เอง");
    expect(document.activeElement).toBe(addLine);
  });

  it("opens the folded salesperson section first", async () => {
    await openNew();
    fillComplete();
    fireEvent.change(field("ชื่อเซลล์"), { target: { value: "" } });
    const toggle = screen.getByRole("button", { name: /ผู้เสนอราคา/ });
    fireEvent.click(toggle); // fold it by hand
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(() => field("ชื่อเซลล์")).toThrow();

    fireEvent.click(problemsButton(1));
    fireEvent.click(screen.getByRole("button", { name: "ยังไม่ได้ใส่ชื่อพนักงานขาย" }));
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(document.activeElement).toBe(field("ชื่อเซลล์"));
  });

  it("a blank number goes to the number; a blank date to the date", async () => {
    await openNew();
    fillComplete();
    fireEvent.change(field("เลขที่ (No.)"), { target: { value: "" } });
    fireEvent.click(problemsButton(1));
    fireEvent.click(screen.getByRole("button", { name: "ยังไม่มีเลขที่หรือวันที่" }));
    expect(document.activeElement).toBe(field("เลขที่ (No.)"));
  });

  it("is not offered while a draft waits for กู้คืน / ทิ้ง (the form is locked then), but the money still shows", async () => {
    const first = await openNew();
    fireEvent.change(field("ราคา/หน่วย (฿)"), { target: { value: "500" } });
    await waitFor(() => expect(drafts().new).toBeDefined(), { timeout: 2000 });
    first.unmount();

    await openNew();
    expect(screen.getByTestId("draft-offer")).toBeInTheDocument();
    expect(bar().textContent).toContain("สุทธิ 0.00 บาท");
    expect(bar().textContent).not.toContain("ยังขาด");
  });
});

// ── 3 · download asks first when something is lacking ───────────────────────
describe("บันทึก + ดาวน์โหลด PDF with something lacking", () => {
  const downloadButton = () => screen.getByRole("button", { name: "บันทึก + ดาวน์โหลด PDF" });

  it("asks first — listing what is lacking — and saves nothing yet", async () => {
    await openNew();
    // (A missing customer name is not asked about — it stops the download: quotationRequiredNames.)
    nameTheCustomer();
    fireEvent.click(downloadButton());
    expect(screen.getByText("ยังขาดข้อมูลบางอย่าง")).toBeInTheDocument();
    const message = screen.getByText(/ยังไม่ได้ใส่ชื่อพนักงานขาย/).textContent!;
    expect(message).not.toContain("ชื่อลูกค้า");
    expect(message).not.toContain("ชื่อบริษัท");
    for (const t of [
      "รายการที่ 1: ยังไม่มีชื่อ",
      "รายการที่ 1: ราคาเป็น 0",
      "ยังไม่ได้ใส่ชื่อพนักงานขาย",
      "ยังไม่ได้ใส่หมายเหตุ (ไม่บังคับ)",
    ]) {
      expect(message).toContain(t);
    }
    expect(screen.getByRole("button", { name: "ดาวน์โหลดต่อ" })).toBeInTheDocument();
    expect(posts).toHaveLength(0);
    expect(pdfSave).not.toHaveBeenCalled();
  });

  it("กลับไปแก้ closes it: nothing saved, no PDF — and asking again works", async () => {
    await openNew();
    nameTheCustomer();
    fireEvent.click(downloadButton());
    fireEvent.click(screen.getByRole("button", { name: "กลับไปแก้" }));
    expect(screen.queryByText("ยังขาดข้อมูลบางอย่าง")).toBeNull();
    await new Promise((r) => setTimeout(r, 50));
    expect(posts).toHaveLength(0);
    expect(pdfSave).not.toHaveBeenCalled();
    // Still not saved (the customer was typed, so no longer "ใบใหม่" — an untouched new one).
    expect(screen.getByTestId("quote-status").textContent).toBe("ยังไม่ได้บันทึก");

    fireEvent.click(downloadButton());
    expect(screen.getByText("ยังขาดข้อมูลบางอย่าง")).toBeInTheDocument();
  });

  it("ดาวน์โหลดต่อ goes on exactly as before: saves, makes the PDF, says the quotation is kept (no question)", async () => {
    await openNew();
    nameTheCustomer();
    fireEvent.click(downloadButton());
    fireEvent.click(screen.getByRole("button", { name: "ดาวน์โหลดต่อ" }));
    await waitFor(() => expect(pdfSave).toHaveBeenCalledTimes(1));
    expect(posts).toHaveLength(1);
    expect(screen.queryByText("ยังขาดข้อมูลบางอย่าง")).toBeNull();
    expect(await screen.findByText(/ดาวน์โหลด PDF แล้ว — เก็บใบเสนอราคานี้ไว้ในระบบ 2 ปี/)).toBeInTheDocument();
    expect(screen.queryByText("ดาวน์โหลดเรียบร้อย ✅")).toBeNull();
    expect(screen.queryByRole("button", { name: /ลบทันที/ })).toBeNull();
    expect(screen.getByTestId("quote-status").textContent).toBe("บันทึกแล้ว");
  });

  it("a long list is cut at eight, with how many more", async () => {
    await openNew();
    fillComplete();
    for (let i = 0; i < 5; i++) fireEvent.click(screen.getAllByRole("button", { name: "ทำสำเนารายการ" })[0]);
    // 6 lines; blank every name and price → 12 problems.
    for (const input of screen.getAllByPlaceholderText("ชื่อเครื่อง / รุ่น")) fireEvent.change(input, { target: { value: "" } });
    for (const input of document.querySelectorAll<HTMLInputElement>('.quote-form input[placeholder="0.00"]')) {
      fireEvent.change(input, { target: { value: "0" } });
    }
    problemsButton(12);
    fireEvent.click(downloadButton());
    const message = screen.getByText(/และอีก/).textContent!;
    expect(message).toContain("และอีก 4 อย่าง");
    expect(message).toContain("รายการที่ 1: ยังไม่มีชื่อ");
    expect(message).not.toContain("รายการที่ 6: ราคาเป็น 0");
  });

  it("บันทึก is never held back by it (only a missing customer name holds it — quotationRequiredNames)", async () => {
    await openNew();
    nameTheCustomer();
    fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(screen.queryByText("ยังขาดข้อมูลบางอย่าง")).toBeNull();
    expect(pdfSave).not.toHaveBeenCalled();
  });

  it("Ctrl+S is never held back either", async () => {
    await openNew();
    nameTheCustomer();
    act(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "s", code: "KeyS", ctrlKey: true })); });
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(screen.queryByText("ยังขาดข้อมูลบางอย่าง")).toBeNull();
  });

  it("a complete quotation downloads with no question at all", async () => {
    await openNew();
    fillComplete();
    fireEvent.click(downloadButton());
    expect(screen.queryByText("ยังขาดข้อมูลบางอย่าง")).toBeNull();
    await waitFor(() => expect(pdfSave).toHaveBeenCalledTimes(1));
    expect(posts).toHaveLength(1);
  });

  it("viewing a saved quotation: ดาวน์โหลด PDF asks nothing, whatever it lacks", async () => {
    window.history.replaceState(null, "", "/quotation?id=qbare&view=1");
    render(<QuotationPage />);
    await waitFor(() => expect(document.body.textContent).toContain("QT031126-31"));
    fireEvent.click(screen.getByRole("button", { name: /ดาวน์โหลด PDF/ }));
    expect(screen.queryByText("ยังขาดข้อมูลบางอย่าง")).toBeNull();
    await waitFor(() => expect(pdfSave).toHaveBeenCalledTimes(1));
  });
});

// ── 4 · when the draft was last kept ────────────────────────────────────────
describe("เก็บร่างอัตโนมัติ", () => {
  const savedAt = () => screen.queryByTestId("draft-saved-at");

  it("appears once the half-second timer has kept the draft, in Bangkok time, 24 hours", async () => {
    await openNew();
    expect(savedAt()).toBeNull();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2026-12-03T03:32:10Z")); // 10:32 in Bangkok
    fireEvent.change(field("ชื่อผู้ติดต่อ"), { target: { value: "คุณร่าง" } });
    // Typed, but the draft is not kept yet.
    expect(screen.getByTestId("quote-status").textContent).toBe("ยังไม่ได้บันทึก");
    expect(savedAt()).toBeNull();
    await act(async () => { vi.advanceTimersByTime(600); });
    expect(drafts().new?.state.customerContact).toBe("คุณร่าง");
    expect(savedAt()?.textContent).toBe("เก็บร่างอัตโนมัติ 10:32");
  });

  it("moves on to the new time at the next keeping", async () => {
    await openNew();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2026-12-03T03:32:10Z"));
    fireEvent.change(field("ชื่อผู้ติดต่อ"), { target: { value: "ก" } });
    await act(async () => { vi.advanceTimersByTime(600); });
    expect(savedAt()?.textContent).toBe("เก็บร่างอัตโนมัติ 10:32");
    vi.setSystemTime(new Date("2026-12-03T03:45:00Z"));
    fireEvent.change(field("ชื่อผู้ติดต่อ"), { target: { value: "กข" } });
    // Still the last keeping until the timer fires.
    expect(savedAt()?.textContent).toBe("เก็บร่างอัตโนมัติ 10:32");
    await act(async () => { vi.advanceTimersByTime(600); });
    expect(savedAt()?.textContent).toBe("เก็บร่างอัตโนมัติ 10:45");
  });

  it("reads 00:05, not 24:05, just after midnight in Bangkok", async () => {
    await openNew();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2026-12-03T17:05:00Z")); // 00:05 on the 4th in Bangkok
    fireEvent.change(field("ชื่อผู้ติดต่อ"), { target: { value: "ดึก" } });
    await act(async () => { vi.advanceTimersByTime(600); });
    expect(savedAt()?.textContent).toBe("เก็บร่างอัตโนมัติ 00:05");
  });

  it("the write when the tab is hidden counts as a keeping too", async () => {
    await openNew();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2026-12-03T03:32:10Z"));
    fireEvent.change(field("ชื่อผู้ติดต่อ"), { target: { value: "ปิดแท็บ" } });
    expect(savedAt()).toBeNull();
    act(() => { window.dispatchEvent(new Event("pagehide")); });
    expect(drafts().new?.state.customerContact).toBe("ปิดแท็บ");
    expect(savedAt()?.textContent).toBe("เก็บร่างอัตโนมัติ 10:32");
  });

  it("sits next to the status chip, in grey", async () => {
    await openNew();
    fireEvent.change(field("ชื่อผู้ติดต่อ"), { target: { value: "ข้างป้าย" } });
    await waitFor(() => expect(savedAt()).not.toBeNull(), { timeout: 2000 });
    const chip = screen.getByTestId("quote-status");
    expect(chip.parentElement!.contains(savedAt())).toBe(true);
    expect(savedAt()!.className).toContain("text-gray-");
  });

  it("is not claimed when the browser would not keep the draft (storage full or blocked)", async () => {
    await openNew();
    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceededError");
    });
    try {
      fireEvent.change(field("ชื่อผู้ติดต่อ"), { target: { value: "เต็ม" } });
      await new Promise((r) => setTimeout(r, 800));
      expect(setItem).toHaveBeenCalled(); // it did try
      expect(savedAt()).toBeNull();
    } finally {
      setItem.mockRestore();
    }
  });

  it("is hidden on an untouched new quotation", async () => {
    await openNew();
    await new Promise((r) => setTimeout(r, 700));
    expect(savedAt()).toBeNull();
  });

  it("goes when the quotation is saved (it is clean)", async () => {
    await openNew();
    fireEvent.change(field("ชื่อผู้ติดต่อ"), { target: { value: "จะบันทึก" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "ไม่มีบริษัท" }));
    await waitFor(() => expect(savedAt()).not.toBeNull(), { timeout: 2000 });
    fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
    await waitFor(() => expect(screen.getByTestId("quote-status").textContent).toBe("บันทึกแล้ว"));
    expect(savedAt()).toBeNull();
  });

  it("an older keeping is not shown again when the document turns dirty after being clean", async () => {
    await openNew();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2026-12-03T03:32:10Z"));
    fireEvent.change(field("โทร"), { target: { value: "0" } });
    await act(async () => { vi.advanceTimersByTime(600); });
    expect(savedAt()).not.toBeNull();
    // Typed back to how it was: clean again (and its draft dropped).
    fireEvent.change(field("โทร"), { target: { value: "" } });
    expect(screen.getByTestId("quote-status").textContent).toBe("ใบใหม่");
    expect(savedAt()).toBeNull();
    // Dirty again: nothing is kept yet, so nothing is claimed.
    fireEvent.change(field("โทร"), { target: { value: "02" } });
    expect(screen.getByTestId("quote-status").textContent).toBe("ยังไม่ได้บันทึก");
    expect(savedAt()).toBeNull();
    await act(async () => { vi.advanceTimersByTime(600); });
    expect(savedAt()).not.toBeNull();
  });

  it("is never shown while only viewing", async () => {
    window.history.replaceState(null, "", "/quotation?id=qbare&view=1");
    render(<QuotationPage />);
    await waitFor(() => expect(document.body.textContent).toContain("QT031126-31"));
    await new Promise((r) => setTimeout(r, 700));
    expect(savedAt()).toBeNull();
    expect(screen.queryByTestId("quote-summary-bar")).toBeNull();
  });
});
