/**
 * The quotation builder's layout on small screens, step E of the UX pass:
 *  - below xl, one of "แก้ไข" / "ดูตัวอย่าง" shows at a time (a tablist in the
 *    sticky toolbar) — by CSS classes only, so the paper is ALWAYS laid out;
 *  - each sheet of the paper is scaled to fit its column by a WRAPPER around it;
 *  - a click on a region of the paper (QuotationPaper, step 4.3) jumps to the
 *    field that makes it.
 *
 * The paper measures its own hidden copy to cut its sheets (SheetPaper), and
 * the image PDF is cut from CLONES of its sheets (paperPdf.ts), so the rules
 * pinned here are the ones that keep that working: the paper and its ancestors
 * are never display:none, and a sheet itself is never transformed. (The save
 * and PDF flow itself is quotationDownload.test.tsx.)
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
const html2canvas = vi.hoisted(() => vi.fn());
vi.mock("html2canvas-pro", () => ({ default: html2canvas }));
vi.mock("jspdf", () => ({
  jsPDF: class {
    internal = { pageSize: { getWidth: () => 210, getHeight: () => 297 } };
    addImage() {}
    addPage() {}
    save = pdfSave;
  },
}));

import QuotationPage from "@/app/quotation/page";

// ── Fixtures ────────────────────────────────────────────────────────────────
const CUSTOMERS = [
  { id: "c1", name: "คุณสมชาย ใจดี", companyId: "", companyName: "บริษัท เอ จำกัด", phone: "081-234-5678", email: "somchai@a.co.th" },
];
const SAVED = {
  id: "q1",
  docNo: "QT031126-30",
  data: {
    docNo: "QT031126-30", docDate: "2026-11-03", validDays: 30,
    sellerName: "คุณสมศรี เดิม", sellerPhone: "", sellerEmail: "",
    companyPhone: "", companyEmail: "", companyTaxId: "",
    customerContact: "คุณลูกค้า เดิม", customerCompany: "บริษัท เดิม", customerAddress: "", customerPhone: "", customerEmail: "",
    items: [{ id: "i1", name: "เครื่องชั่ง", description: "", imageUrl: "/images/profin-logo-3.png", imageUploaded: false, qty: 1, unit: "เครื่อง", unitPrice: 1000 }],
    discount: 0, discountType: "amount", vatEnabled: true, conditions: [], note: "",
  },
};

function installFetch() {
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const json = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body });
    if (url === "/api/quotations" && init?.method === "POST") return json({ ok: true });
    if (url === "/api/quotations/q1") return json(SAVED);
    if (url === "/api/customers?fields=list") return json(CUSTOMERS);
    if (url === "/api/quotations/company-defaults") return json({ error: "x" }, 500);
    if (url === "/api/product-specs") return json({ data: [] });
    return json([]);
  }));
}

/** Scoped to the FORM: the printed paper repeats some labels verbatim. */
function field(label: string): HTMLInputElement | HTMLTextAreaElement {
  const lab = Array.from(document.querySelectorAll(".quote-form label")).find((l) => l.textContent?.trim() === label);
  const el = lab?.parentElement?.querySelector("input, textarea");
  if (!el) throw new Error(`no field under ${label}`);
  return el as HTMLInputElement;
}
/** The quotation paper in the preview (it holds every text twice: its sheets and the hidden copy it measures). */
const sheet = () => document.querySelector<HTMLElement>('#quote-paper [data-testid="quotation-paper"]')!;
/** The sheets of its ORIGINAL — what is drawn and printed (the measuring copy is not one of them). */
const sheetsOfPaper = () => Array.from(sheet().querySelectorAll<HTMLElement>('[data-testid="quotation-copy-original"] [data-testid="quotation-sheet"]'));
const itemRows = () => Array.from(sheet().querySelectorAll<HTMLElement>("tr.bn-row[data-jump]"));
const formCol = () => document.querySelector<HTMLElement>(".quote-form")!;
const previewCol = () => document.getElementById("quote-preview-pane")!;
const tab = (name: string) => screen.getByRole("tab", { name });
const jumpEl = (value: string) => sheet().querySelector<HTMLElement>(`[data-jump="${value}"]`)!;
const nameInput = () => screen.getByPlaceholderText("ชื่อเครื่อง / รุ่น") as HTMLInputElement;

async function openNew() {
  window.history.replaceState(null, "", "/quotation?new=1");
  const utils = render(<QuotationPage />);
  await waitFor(() => expect((field("เลขที่ (No.)") as HTMLInputElement).value).not.toBe(""));
  return utils;
}
async function openViewOnly() {
  window.history.replaceState(null, "", "/quotation?id=q1&view=1");
  const utils = render(<QuotationPage />);
  await waitFor(() => expect(sheet().textContent).toContain(SAVED.docNo));
  return utils;
}
function fillComplete() {
  fireEvent.change(field("ชื่อผู้ติดต่อ"), { target: { value: "คุณลูกค้า" } });
  // A quotation is saved only with the contact's name AND the company's (or this tick).
  fireEvent.click(screen.getByRole("checkbox", { name: "ไม่มีบริษัท" }));
  fireEvent.change(nameInput(), { target: { value: "เครื่องชั่ง" } });
  fireEvent.change(field("ราคา/หน่วย (฿)"), { target: { value: "1000" } });
  fireEvent.change(field("ชื่อเซลล์"), { target: { value: "คุณวิชัย" } });
  // An empty หมายเหตุ is listed as a problem since 2026-12-19, and the PDF would ask before downloading.
  fireEvent.change(field("หมายเหตุเพิ่มเติม"), { target: { value: "ขอบคุณครับ" } });
}
const classes = (el: Element) => Array.from(el.classList);

/** Every ancestor of the paper, from its parent up to <body>. */
function ancestorsOfSheet() {
  const out: HTMLElement[] = [];
  for (let el = sheet().parentElement; el && el !== document.body; el = el.parentElement) out.push(el);
  return out;
}

// ── jsdom has no layout: fake the sizes the fit reads, and a ResizeObserver ──
const sizes = { sheetW: 800, sheetH: 1000, columnW: 400 };
class MockResizeObserver {
  static instances: MockResizeObserver[] = [];
  targets: Element[] = [];
  disconnected = false;
  constructor(private cb: ResizeObserverCallback) {
    MockResizeObserver.instances.push(this);
  }
  observe(el: Element) { this.targets.push(el); }
  unobserve(el: Element) { this.targets = this.targets.filter((t) => t !== el); }
  disconnect() { this.targets = []; this.disconnected = true; }
  fire() { this.cb([], this as unknown as ResizeObserver); }
}
const fireResize = () => act(() => { MockResizeObserver.instances.filter((i) => !i.disconnected).forEach((i) => i.fire()); });
const probe = () => document.querySelector<HTMLElement>('[data-fit="probe"]')!;

const spies: { mockRestore: () => void }[] = [];
function fakeLayout() {
  spies.push(
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function (this: HTMLElement) {
      return this.classList.contains("bn-sheet") ? sizes.sheetW : 0;
    }),
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) {
      return this.classList.contains("bn-sheet") ? sizes.sheetH : 0;
    }),
    vi.spyOn(Element.prototype, "clientWidth", "get").mockImplementation(function (this: Element) {
      return this.getAttribute("data-fit") === "probe" ? sizes.columnW : 0;
    }),
  );
  vi.stubGlobal("ResizeObserver", MockResizeObserver);
}

const scrolled = vi.fn();
const realScrollIntoView = Element.prototype.scrollIntoView;
const scrollYDescriptor = Object.getOwnPropertyDescriptor(window, "scrollY");
const scrollToDescriptor = Object.getOwnPropertyDescriptor(window, "scrollTo");

beforeEach(() => {
  window.localStorage.clear();
  nav.push.mockClear();
  nav.replace.mockClear();
  pdfSave.mockClear();
  scrolled.mockClear();
  html2canvas.mockReset();
  html2canvas.mockImplementation(async () => ({ toDataURL: () => "data:image/jpeg;base64,AA==" }));
  MockResizeObserver.instances = [];
  sizes.sheetW = 800; sizes.sheetH = 1000; sizes.columnW = 400;
  // jsdom has no scrollIntoView.
  Element.prototype.scrollIntoView = scrolled as unknown as typeof Element.prototype.scrollIntoView;
  installFetch();
});
afterEach(() => {
  cleanup();
  spies.splice(0).forEach((s) => s.mockRestore());
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  Element.prototype.scrollIntoView = realScrollIntoView;
  if (scrollYDescriptor) Object.defineProperty(window, "scrollY", scrollYDescriptor);
  if (scrollToDescriptor) Object.defineProperty(window, "scrollTo", scrollToDescriptor);
  window.history.replaceState(null, "", "/");
});

// ── 1 · the two views below xl ──────────────────────────────────────────────
describe("แก้ไข / ดูตัวอย่าง below xl", () => {
  it("edit mode has a tablist in the sticky toolbar, shown below xl only, with the two tabs", async () => {
    await openNew();
    const list = screen.getByRole("tablist", { name: "มุมมอง" });
    expect(list.closest(".sticky")).not.toBeNull(); // inside the toolbar: stays in view
    expect(list.closest(".xl\\:hidden")).not.toBeNull(); // gone at xl and up
    const tabs = within(list).getAllByRole("tab");
    expect(tabs.map((t) => t.textContent)).toEqual(["แก้ไข", "ดูตัวอย่าง"]);
    expect(tab("แก้ไข")).toHaveAttribute("aria-selected", "true");
    expect(tab("ดูตัวอย่าง")).toHaveAttribute("aria-selected", "false");
  });

  it("each tab controls the pane it shows", async () => {
    await openNew();
    expect(document.getElementById(tab("แก้ไข").getAttribute("aria-controls")!)).toBe(formCol());
    expect(document.getElementById(tab("ดูตัวอย่าง").getAttribute("aria-controls")!)).toBe(previewCol());
    expect(previewCol().contains(sheet())).toBe(true);
  });

  it("view-only has no tabs — it only ever shows the sheet", async () => {
    await openViewOnly();
    expect(screen.queryByRole("tablist")).toBeNull();
    expect(screen.queryByRole("tab")).toBeNull();
  });

  it("starts on แก้ไข: the form shows, the sheet is kept laid out but off-screen below xl", async () => {
    await openNew();
    expect(classes(formCol())).not.toContain("max-xl:hidden");
    const col = previewCol();
    expect(classes(col)).toEqual(expect.arrayContaining(["max-xl:fixed", "max-xl:-left-[10000px]", "max-xl:top-0", "max-xl:invisible"]));
    // Moved away and made invisible — never taken out of the layout.
    expect(classes(col)).not.toContain("hidden");
    expect(classes(col)).not.toContain("max-xl:hidden");
  });

  it("ดูตัวอย่าง hides the FORM below xl and brings the sheet on-screen", async () => {
    await openNew();
    fireEvent.click(tab("ดูตัวอย่าง"));
    expect(tab("ดูตัวอย่าง")).toHaveAttribute("aria-selected", "true");
    expect(tab("แก้ไข")).toHaveAttribute("aria-selected", "false");
    expect(classes(formCol())).toContain("max-xl:hidden");
    const col = previewCol();
    for (const c of ["max-xl:fixed", "max-xl:-left-[10000px]", "max-xl:invisible"]) expect(classes(col)).not.toContain(c);
    // Both are still in the DOM (CSS decides): at xl they sit side by side.
    expect(formCol().isConnected && col.isConnected).toBe(true);

    fireEvent.click(tab("แก้ไข"));
    expect(tab("แก้ไข")).toHaveAttribute("aria-selected", "true");
    expect(classes(formCol())).not.toContain("max-xl:hidden");
  });

  it("the arrow keys move between the tabs (and only the selected one is in the tab order)", async () => {
    await openNew();
    expect(tab("แก้ไข")).toHaveAttribute("tabindex", "0");
    expect(tab("ดูตัวอย่าง")).toHaveAttribute("tabindex", "-1");
    tab("แก้ไข").focus();
    fireEvent.keyDown(tab("แก้ไข"), { key: "ArrowRight" });
    expect(tab("ดูตัวอย่าง")).toHaveAttribute("aria-selected", "true");
    expect(document.activeElement).toBe(tab("ดูตัวอย่าง"));
    fireEvent.keyDown(tab("ดูตัวอย่าง"), { key: "ArrowLeft" });
    expect(tab("แก้ไข")).toHaveAttribute("aria-selected", "true");
    expect(document.activeElement).toBe(tab("แก้ไข"));
  });

  it("keeps the page's scroll position of each view when switching", async () => {
    await openNew();
    const scrollTo = vi.fn();
    Object.defineProperty(window, "scrollTo", { value: scrollTo, configurable: true, writable: true });
    Object.defineProperty(window, "scrollY", { value: 420, configurable: true, writable: true });
    fireEvent.click(tab("ดูตัวอย่าง"));
    expect(scrollTo).toHaveBeenLastCalledWith(0, 0); // the sheet from its top
    Object.defineProperty(window, "scrollY", { value: 0, configurable: true, writable: true });
    fireEvent.click(tab("แก้ไข"));
    expect(scrollTo).toHaveBeenLastCalledWith(0, 420); // the form where it was left
  });
});

// ── 2 · the paper stays laid out, and a sheet is never transformed itself ───
describe("the paper is never hidden, and its sheets are never transformed themselves", () => {
  it.each([["แก้ไข"], ["ดูตัวอย่าง"]])("view %s: no ancestor of the paper is display:none", async (view) => {
    await openNew();
    fireEvent.click(tab(view));
    for (const el of ancestorsOfSheet()) {
      for (const c of ["hidden", "max-xl:hidden", "xl:hidden", "max-md:hidden", "sm:hidden", "md:hidden", "lg:hidden"]) {
        expect(classes(el), `${el.tagName}.${el.className}`).not.toContain(c);
      }
      expect(el.style.display, el.className).not.toBe("none");
    }
    expect(sheet().isConnected).toBe(true);
  });

  it.each([["แก้ไข"], ["ดูตัวอย่าง"]])("view %s: no sheet carries a transform / zoom / scale itself — the scaling is on the wrapper round it", async (view) => {
    fakeLayout();
    await openNew();
    fireEvent.click(tab(view));
    fireResize();
    const sheets = sheetsOfPaper();
    expect(sheets.length).toBeGreaterThanOrEqual(1);
    for (const el of sheets) {
      expect(el.getAttribute("style") ?? "").not.toMatch(/transform|zoom|scale/i);
      // …while the scaling really is on, one level up (FitToWidth's inner box).
      expect(el.parentElement).toHaveAttribute("data-fit", "inner");
      expect(el.parentElement!.getAttribute("style")).toContain("scale(");
    }
  });

  it("view-only: no ancestor is hidden either", async () => {
    await openViewOnly();
    for (const el of ancestorsOfSheet()) {
      expect(classes(el)).not.toContain("hidden");
      expect(classes(el)).not.toContain("max-xl:hidden");
      expect(el.style.display).not.toBe("none");
    }
  });

  it("the image PDF is cut from a CLONE of each sheet, in a <body> container outside the live wrapper — from the edit view too — and saves `{file name}.pdf`", async () => {
    fakeLayout();
    const seen: { inLive: boolean; onPage: boolean; style: string; parentWidth: string; parentIsBodyChild: boolean; parentClass: string }[] = [];
    html2canvas.mockImplementation(async (el: HTMLElement) => {
      seen.push({
        inLive: el.closest(".quote-preview-live") !== null,
        onPage: el.closest("#quote-paper") !== null,
        style: el.getAttribute("style") ?? "",
        parentWidth: el.parentElement?.style.width ?? "",
        parentIsBodyChild: el.parentElement?.parentElement === document.body,
        parentClass: el.parentElement?.className ?? "",
      });
      return { toDataURL: () => "data:image/jpeg;base64,AA==" };
    });
    await openNew();
    fillComplete();
    fireResize();
    const docNo = (field("เลขที่ (No.)") as HTMLInputElement).value;
    const sheetCount = sheetsOfPaper().length;
    fireEvent.click(screen.getByRole("button", { name: "บันทึก + ดาวน์โหลด PDF" }));
    await waitFor(() => expect(pdfSave).toHaveBeenCalledTimes(1));
    // One html2canvas call per sheet of the original (jsdom has no layout: one sheet) — never the measuring copy.
    expect(seen).toHaveLength(sheetCount);
    for (const s of seen) {
      expect(s.inLive).toBe(false);
      expect(s.onPage).toBe(false);
      expect(s.style).not.toMatch(/transform|scale/i);
      expect(s.parentWidth).toBe("210mm");
      expect(s.parentIsBodyChild).toBe(true);
      expect(s.parentClass).toContain("billing-paper");
    }
    expect(pdfSave.mock.calls[0][0]).toBe(`${docNo}_เครื่องชั่ง_คุณลูกค้า.pdf`);
    // Nothing is left behind in <body> (the container is taken off again).
    expect(document.body.querySelectorAll(":scope > div[style*='-10000px']")).toHaveLength(0);
  });

  it("a sheet that cannot be drawn shows the failure toast, makes no PDF and leaves nothing in <body>", async () => {
    html2canvas.mockImplementation(async () => {
      throw new Error("canvas is tainted");
    });
    await openNew();
    fillComplete();
    fireEvent.click(screen.getByRole("button", { name: "บันทึก + ดาวน์โหลด PDF" }));
    expect((await screen.findAllByText(/สร้าง PDF ไม่สำเร็จ กรุณาลองใหม่/)).length).toBeGreaterThan(0);
    expect(pdfSave).not.toHaveBeenCalled();
    expect(document.body.querySelectorAll(":scope > div[style*='-10000px']")).toHaveLength(0);
  });

  it("the paper is on the page once, in the preview pane, with at least one sheet — and none of the old sheet's ids", async () => {
    await openNew();
    expect(document.querySelectorAll('[data-testid="quotation-paper"]')).toHaveLength(1);
    expect(previewCol().contains(sheet())).toBe(true);
    expect(sheetsOfPaper().length).toBeGreaterThanOrEqual(1);
    for (const id of ["quote-sheet", "quote-tbody", "quote-header", "quote-customer-info", "quote-table", "quote-footer", "quote-signatures"]) {
      expect(document.getElementById(id), id).toBeNull();
    }
    // Nothing visible was added: only the paper's own text.
    expect(sheet().textContent).not.toMatch(/แก้ไข|ดูตัวอย่าง|ยังขาด/);
  });
});

// ── 3 · fit to width — each sheet of the paper in its own wrapper ────────────
describe("fit to width", () => {
  const firstSheet = () => sheetsOfPaper()[0];
  const inner = () => firstSheet().parentElement!;
  const outer = () => inner().parentElement!;

  it("the page has no wrapper of its own round the paper: each sheet sits in its own [data-fit=inner] inside the pane", async () => {
    await openNew();
    const wrapper = document.getElementById("quote-paper")!;
    expect(wrapper.parentElement).toBe(previewCol());
    expect(wrapper.hasAttribute("data-fit")).toBe(false);
    for (const el of sheetsOfPaper()) {
      expect(el.parentElement).toHaveAttribute("data-fit", "inner");
      expect(el.parentElement!.parentElement).toHaveAttribute("data-fit", "outer");
      expect(previewCol().contains(el)).toBe(true);
    }
    // The sheet carries no transform of its own (FitToWidth.test.tsx covers the scaling itself).
    expect(firstSheet().getAttribute("style") ?? "").not.toMatch(/transform|scale/);
  });

  it("scales a wrapper around the sheet: transform on the inner one, the scaled size on the outer one", async () => {
    fakeLayout(); // sheet 800 × 1000, column 400 → ½
    await openNew();
    expect(inner().getAttribute("style")).toContain("scale(0.5)");
    expect(inner().getAttribute("style")).toContain("transform-origin: top left");
    expect(outer().style.height).toBe("500px");
    expect(outer().style.width).toBe("400px");
    expect(inner()).not.toBe(firstSheet());
    // The wrapper that carries the click is the page's own, one level up — never the scaled box.
    expect(outer()).not.toHaveClass("quote-preview-live");
    expect(outer().closest(".quote-preview-live")).toBe(document.getElementById("quote-paper"));
  });

  it("works in view-only too", async () => {
    fakeLayout();
    await openViewOnly();
    expect(inner().getAttribute("style")).toContain("scale(0.5)");
    expect(outer().style.height).toBe("500px");
    expect(outer()).toHaveClass("mx-auto");
  });

  it("watches the column's width through the probe in the wrapper, and the sheet's height", async () => {
    fakeLayout();
    await openNew();
    const watched = MockResizeObserver.instances.flatMap((i) => i.targets);
    expect(watched).toContain(probe()); // the column's width
    expect(watched).toContain(firstSheet()); // the sheet's own height
  });

  it("stops watching when the page goes", async () => {
    fakeLayout();
    const { unmount } = await openNew();
    expect(MockResizeObserver.instances.filter((i) => i.targets.length > 0).length).toBeGreaterThan(0);
    unmount();
    expect(MockResizeObserver.instances.every((i) => i.disconnected)).toBe(true);
  });

  it("without a ResizeObserver nothing breaks and nothing is scaled", async () => {
    fakeLayout();
    vi.stubGlobal("ResizeObserver", undefined);
    await openNew();
    expect(typeof ResizeObserver).toBe("undefined");
    expect(sheet()).toBeInTheDocument();
    expect(inner().getAttribute("style") ?? "").not.toMatch(/transform|scale/);
    expect(outer().getAttribute("style") ?? "").not.toMatch(/width|height/);
    fireEvent.click(tab("ดูตัวอย่าง")); // the rest of the page still works
    expect(tab("ดูตัวอย่าง")).toHaveAttribute("aria-selected", "true");
  });
});

// ── 4 · regions of the paper to click ───────────────────────────────────────
describe("data-jump on the paper's regions", () => {
  const detailPairs = () =>
    Array.from(sheet().querySelectorAll('[data-testid="quotation-copy-original"] .bn-details dt')).map((dt) => [dt.textContent, dt.getAttribute("data-jump"), dt.nextElementSibling!.getAttribute("data-jump")]);

  it("names the customer block, the details rows, the items' head, every line, the totals and หมายเหตุ", async () => {
    await openNew();
    fireEvent.change(field("หมายเหตุเพิ่มเติม"), { target: { value: "ส่งภายใน 7 วัน" } });
    const customer = jumpEl("customer");
    expect(customer).toHaveClass("bn-customer");
    expect(customer.textContent).toContain("ลูกค้า");

    // Each row of the ruled box, on its label AND its value: the number, date, credit and validity → the document; the salesperson → the seller.
    expect(detailPairs()).toEqual([
      ["เลขที่", "document", "document"],
      ["วันที่", "document", "document"],
      ["เครดิต", "document", "document"],
      ["ยืนราคา", "document", "document"],
      ["ผู้ขาย", "seller", "seller"],
    ]);

    expect(jumpEl("items").tagName).toBe("THEAD");
    const rows = itemRows();
    expect(rows.length).toBeGreaterThan(0);
    const cardId = screen.getByTestId("quote-item").id; // item-<id>
    expect(rows[0].getAttribute("data-jump")).toBe(`item:${cardId.slice("item-".length)}`);

    expect(jumpEl("totals").textContent).toContain("จำนวนเงินรวมทั้งสิ้น");
    expect(jumpEl("totals").getAttribute("data-testid")).toBe("quotation-paper-totals");

    // A new quotation starts with no condition, so หมายเหตุ holds the note alone…
    const note = jumpEl("conditions");
    expect(note).toHaveClass("bn-note");
    expect(note.textContent).toBe("หมายเหตุส่งภายใน 7 วัน");
    // …until a condition is added (one click on a ready-made chip): then the conditions come first, as bullets.
    fireEvent.click(screen.getByRole("button", { name: /^เพิ่มเงื่อนไข เงื่อนไขชำระเงิน:/ }));
    expect(jumpEl("conditions").textContent).toMatch(/^หมายเหตุ• เงื่อนไขชำระเงิน: [\s\S]*ส่งภายใน 7 วัน$/);
    expect(sheet().querySelectorAll('[data-jump="conditions"]')).toHaveLength(1);
  });

  it("the salesperson's phone and e-mail rows, once filled, lead to the seller too", async () => {
    await openNew();
    fireEvent.change(field("โทร (เซลล์)"), { target: { value: "0861111111" } });
    expect(detailPairs().slice(4)).toEqual([
      ["ผู้ขาย", "seller", "seller"],
      ["โทร.", "seller", "seller"],
    ]);
  });

  it("one per line, among several", async () => {
    await openNew();
    fillComplete();
    fireEvent.click(screen.getByRole("button", { name: "ทำสำเนารายการ" }));
    const cardIds = screen.getAllByTestId("quote-item").map((c) => c.id.slice("item-".length));
    expect(cardIds).toHaveLength(2);
    expect(itemRows().map((r) => r.getAttribute("data-jump"))).toEqual(cardIds.map((id) => `item:${id}`));
  });

  it("an item's picture row leads to the same line as its row", async () => {
    window.history.replaceState(null, "", "/quotation?id=q1");
    render(<QuotationPage />);
    await waitFor(() => expect(sheet().textContent).toContain(SAVED.docNo));
    const pics = Array.from(sheet().querySelectorAll<HTMLElement>("tr.bn-pic[data-jump]"));
    expect(pics.map((tr) => tr.getAttribute("data-jump"))).toEqual(["item:i1"]);
    expect(itemRows().map((tr) => tr.getAttribute("data-jump"))).toEqual(["item:i1"]);
  });

  it("our company's block, the title and the signatures are not regions", async () => {
    await openNew();
    for (const el of [
      screen.getAllByTestId("quotation-seller-name")[0],
      screen.getAllByTestId("quotation-seller-address")[0],
      sheet().querySelector<HTMLElement>('[data-testid="quotation-copy-original"] .bn-title')!,
      screen.getByTestId("quotation-signatures"),
    ]) {
      expect(el.closest("[data-jump]"), el.outerHTML.slice(0, 60)).toBeNull();
    }
  });

  // The logo used to be quiet too; since step E.3 (the owner, 2026-12-16) it is a region of its own: it leads to the logo picker.
  it("the logo is a region of its own (`logo`) — the picture itself, with nothing around it that is another region", async () => {
    await openNew();
    const logo = sheet().querySelector<HTMLElement>('[data-testid="quotation-copy-original"] img[alt="โลโก้บริษัท"]')!;
    expect(logo.getAttribute("data-jump")).toBe("logo");
    expect(logo.closest("[data-jump]")).toBe(logo);
    expect(logo.parentElement!.closest("[data-jump]")).toBeNull();
  });

  it("nothing in the paper's hidden measuring copy is a region", async () => {
    await openNew();
    expect(sheet().querySelector('[data-testid="quotation-measurer"]')!.querySelectorAll("[data-jump]")).toHaveLength(0);
  });

  it("the form has the ids the clicks land on", async () => {
    await openNew();
    expect(document.getElementById("quote-section-terms")).not.toBeNull();
    expect(document.getElementById("quote-section-terms")!.contains(document.getElementById("quote-discount"))).toBe(true);
    expect(document.getElementById("quote-section-terms")!.contains(document.getElementById("quote-conditions"))).toBe(true);
    expect(formCol().querySelector("fieldset")!.contains(document.getElementById("quote-discount"))).toBe(true);
    // The bill discount is still found by its label, label and box siblings.
    expect(field("ส่วนลดท้ายใบ")).toBe(document.getElementById("quote-discount"));
  });
});

// ── 5 · click to jump ───────────────────────────────────────────────────────
describe("a click on the paper jumps to the field", () => {
  const rowOfFirstLine = () => itemRows()[0];

  it("a line: focuses its name (and the cell clicked may be any child of the row)", async () => {
    await openNew();
    const id = screen.getByTestId("quote-item").id.slice("item-".length);
    fireEvent.click(rowOfFirstLine().children[1]); // the "-" of the empty name
    expect(document.activeElement).toBe(document.getElementById(`item-${id}-name`));
    expect(scrolled).toHaveBeenCalled();
    expect(scrolled.mock.contexts.at(-1)).toBe(document.getElementById(`item-${id}-name`));
  });

  it("a line: unfolds a folded card first", async () => {
    await openNew();
    fillComplete();
    const card = screen.getByTestId("quote-item");
    const header = within(card).getByRole("button", { expanded: true });
    fireEvent.click(header);
    expect(header).toHaveAttribute("aria-expanded", "false");
    expect(within(card).queryByPlaceholderText("ชื่อเครื่อง / รุ่น")).toBeNull();

    fireEvent.click(rowOfFirstLine().querySelector("td")!);
    expect(within(card).getByRole("button", { name: /เครื่องชั่ง/ })).toHaveAttribute("aria-expanded", "true");
    expect(document.activeElement).toBe(nameInput());
  });

  it("the right line among several", async () => {
    await openNew();
    fillComplete();
    fireEvent.click(screen.getByRole("button", { name: "ทำสำเนารายการ" }));
    fireEvent.click(itemRows()[1].querySelector("td")!);
    expect(document.activeElement).toBe((screen.getAllByPlaceholderText("ชื่อเครื่อง / รุ่น") as HTMLInputElement[])[1]);
  });

  it("an item's picture row focuses the same line's name", async () => {
    window.history.replaceState(null, "", "/quotation?id=q1");
    render(<QuotationPage />);
    await waitFor(() => expect(sheet().textContent).toContain(SAVED.docNo));
    fireEvent.click(sheet().querySelector("tr.bn-pic[data-jump] img")!);
    expect(document.activeElement).toBe(document.getElementById("item-i1-name"));
  });

  it("the customer block: focuses the contact box", async () => {
    await openNew();
    fireEvent.click(within(jumpEl("customer")).getByText("ลูกค้า"));
    expect(document.activeElement).toBe(field("ชื่อผู้ติดต่อ"));
  });

  it("the customer block, when a picked customer shows as a card: opens the fields first", async () => {
    await openNew();
    fireEvent.click(screen.getByRole("button", { name: "ค้นหาลูกค้า บริษัท หรือเบอร์โทร…" }));
    await waitFor(() => expect(document.querySelector("[data-dropdown-panel] button")).not.toBeNull());
    const row = Array.from(document.querySelectorAll<HTMLButtonElement>("[data-dropdown-panel] button")).find((b) => b.textContent?.includes("คุณสมชาย ใจดี"))!;
    fireEvent.click(row);
    expect(screen.getByTestId("customer-card")).toBeInTheDocument();
    expect(() => field("ชื่อผู้ติดต่อ")).toThrow();

    fireEvent.click(within(jumpEl("customer")).getByText("ลูกค้า"));
    expect(screen.queryByTestId("customer-card")).toBeNull();
    expect(document.activeElement).toBe(field("ชื่อผู้ติดต่อ"));
  });

  it("the number, date, credit and validity rows — label or value — focus the document number", async () => {
    await openNew();
    const regions = Array.from(sheet().querySelectorAll<HTMLElement>('[data-jump="document"]'));
    expect(regions).toHaveLength(8); // four rows: a label and a value each
    for (const region of regions) {
      (document.activeElement as HTMLElement | null)?.blur();
      fireEvent.click(region);
      expect(document.activeElement, region.textContent ?? "").toBe(field("เลขที่ (No.)"));
    }
  });

  it("the ผู้ขาย row: opens the folded seller section and focuses its name", async () => {
    await openNew();
    fillComplete();
    const toggle = screen.getByRole("button", { name: /ผู้เสนอราคา/ });
    fireEvent.click(toggle); // fold it by hand
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(() => field("ชื่อเซลล์")).toThrow();

    const value = Array.from(sheet().querySelectorAll<HTMLElement>('[data-jump="seller"]')).find((el) => el.textContent === "คุณวิชัย")!;
    fireEvent.click(value);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(document.activeElement).toBe(field("ชื่อเซลล์"));
  });

  it("the totals: focus the bill discount, in the ส่วนลด / VAT / เงื่อนไข section", async () => {
    await openNew();
    fireEvent.click(within(jumpEl("totals")).getByText("จำนวนเงินรวมทั้งสิ้น"));
    expect(document.activeElement).toBe(document.getElementById("quote-discount"));
    expect(document.getElementById("quote-section-terms")!.contains(document.activeElement)).toBe(true);
  });

  it("หมายเหตุ with a condition in it: scrolls to the conditions area", async () => {
    await openNew();
    // A new quotation has no condition and no note: its หมายเหตุ is only the editor's hint, which leads to the note's box ("note"), not to the
    // conditions — until a condition is added.
    expect(sheet().querySelector('[data-jump="conditions"]')).toBeNull();
    expect(sheet().querySelector('[data-jump="note"]')).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^เพิ่มเงื่อนไข เงื่อนไขชำระเงิน:/ }));
    expect(sheet().querySelector('[data-jump="note"]')).toBeNull();
    fireEvent.click(within(jumpEl("conditions")).getByText(/^• เงื่อนไขชำระเงิน:/));
    expect(scrolled).toHaveBeenCalled();
    expect(scrolled.mock.contexts.at(-1)).toBe(document.getElementById("quote-conditions"));
  });

  it("an EMPTY หมายเหตุ (the editor's hint) leads to the note's box and focuses it", async () => {
    await openNew();
    const hint = jumpEl("note");
    expect(hint.textContent).toBe("หมายเหตุกดเพื่อใส่หมายเหตุ (ไม่ใส่ก็ได้ จะไม่ขึ้นในใบที่พิมพ์)");
    fireEvent.click(within(hint).getByText("หมายเหตุ"));
    expect(document.activeElement).toBe(document.getElementById("quote-note"));
    expect(scrolled.mock.contexts.at(-1)).toBe(document.getElementById("quote-note"));
  });

  it("หมายเหตุ with the note in it does the same", async () => {
    await openNew();
    fireEvent.change(field("หมายเหตุเพิ่มเติม"), { target: { value: "ส่งภายใน 7 วัน" } });
    fireEvent.click(within(jumpEl("conditions")).getByText("ส่งภายใน 7 วัน"));
    expect(scrolled.mock.contexts.at(-1)).toBe(document.getElementById("quote-conditions"));
  });

  it("with no lines the table head goes to the add-line button", async () => {
    await openNew();
    fireEvent.click(screen.getByRole("button", { name: "ลบรายการ" }));
    expect(itemRows()).toHaveLength(0);
    const head = jumpEl("items");
    expect(head.tagName).toBe("THEAD");
    fireEvent.click(head.querySelector("th")!);
    expect(document.activeElement).toBe(document.getElementById("quote-add-item"));
  });

  it("a click on the logo focuses the logo picker's first choice (#quote-logo, in section 1)", async () => {
    await openNew();
    fireEvent.click(sheet().querySelector('[data-testid="quotation-copy-original"] img[alt="โลโก้บริษัท"]')!);
    expect(document.activeElement).toBe(document.getElementById("quote-logo"));
    expect(document.getElementById("quote-section-document")!.contains(document.activeElement)).toBe(true);
  });

  it("a click outside every region does nothing: our company's block, the title, the signatures", async () => {
    await openNew();
    const before = document.activeElement;
    fireEvent.click(screen.getByTestId("quotation-seller-name"));
    fireEvent.click(sheet().querySelector('[data-testid="quotation-copy-original"] .bn-title')!);
    fireEvent.click(screen.getByTestId("quotation-signatures"));
    expect(document.activeElement).toBe(before);
    expect(scrolled).not.toHaveBeenCalled();
  });

  it("selecting text on the paper (to copy it) is not a click to jump", async () => {
    await openNew();
    vi.spyOn(window, "getSelection").mockReturnValue({ toString: () => "ลูกค้า" } as unknown as Selection);
    fireEvent.click(jumpEl("document"));
    expect(document.activeElement).not.toBe(field("เลขที่ (No.)"));
    expect(scrolled).not.toHaveBeenCalled();
  });

  it("from the ดูตัวอย่าง view it switches back to แก้ไข first, then focuses the field", async () => {
    await openNew();
    fireEvent.click(tab("ดูตัวอย่าง"));
    expect(classes(formCol())).toContain("max-xl:hidden");

    fireEvent.click(jumpEl("document"));
    expect(tab("แก้ไข")).toHaveAttribute("aria-selected", "true");
    expect(classes(formCol())).not.toContain("max-xl:hidden");
    expect(document.activeElement).toBe(field("เลขที่ (No.)"));
  });

  it("the summary bar's problem list still jumps (the shared helper)", async () => {
    await openNew();
    fireEvent.click(screen.getByRole("button", { name: /ยังขาด \d+ อย่าง/ }));
    fireEvent.click(screen.getByRole("button", { name: "รายการที่ 1: ราคาเป็น 0" }));
    expect(document.activeElement).toBe(field("ราคา/หน่วย (฿)"));
    fireEvent.click(screen.getByRole("button", { name: /ยังขาด \d+ อย่าง/ }));
    fireEvent.click(screen.getByRole("button", { name: "ยังไม่ได้ใส่ชื่อลูกค้า (ผู้ติดต่อ)" }));
    expect(document.activeElement).toBe(field("ชื่อผู้ติดต่อ"));
  });
});

// ── 6 · view-only: look, don't touch ────────────────────────────────────────
describe("view-only", () => {
  it("has no live wrapper and no jump: nothing on the paper carries data-jump, and a click on it changes nothing", async () => {
    await openViewOnly();
    expect(document.querySelector(".quote-preview-live")).toBeNull();
    expect(sheet().querySelectorAll("[data-jump]")).toHaveLength(0);
    expect(sheet().innerHTML).not.toContain("data-jump");
    const before = document.activeElement;
    fireEvent.click(within(sheet().querySelector<HTMLElement>(".bn-details")!).getByText("เลขที่"));
    fireEvent.click(sheet().querySelector("tr.bn-row td")!);
    expect(document.activeElement).toBe(before);
    expect(scrolled).not.toHaveBeenCalled();
  });
});

// ── 7 · the hover hint is scoped to the live wrapper ────────────────────────
describe("the hover hint", () => {
  const pageCss = () => {
    const css = Array.from(document.querySelectorAll("style")).map((s) => s.textContent ?? "").find((t) => t.includes(".quote-form"));
    if (!css) throw new Error("no page <style>");
    return css.replace(/\/\*[\s\S]*?\*\//g, "");
  };

  it("is a pointer and a dashed outline on [data-jump], only under .quote-preview-live", async () => {
    await openNew();
    const rules = pageCss().split("}").map((r) => r.trim()).filter((r) => r.includes("data-jump"));
    expect(rules.length).toBeGreaterThanOrEqual(2);
    for (const rule of rules) {
      const selector = rule.slice(0, rule.indexOf("{"));
      for (const part of selector.split(",")) expect(part.trim().startsWith(".quote-preview-live ")).toBe(true);
    }
    const all = rules.join("\n");
    expect(all).toMatch(/cursor:\s*pointer/);
    expect(all).toMatch(/:hover/);
    expect(all).toMatch(/outline:\s*2px dashed/);
  });

  it("never reaches the PDF's clones (they live in <body>, outside the live wrapper) and names no sheet of the old page", async () => {
    await openNew();
    // The screen's rules (everything outside @media print) never name the old sheet or the scale wrappers.
    const screenCss = pageCss().replace(/@media print\s*\{[\s\S]*\}\s*$/, "");
    expect(screenCss).not.toContain("@media print");
    expect(screenCss).not.toContain("#quote-sheet");
    expect(screenCss).not.toContain("data-fit");
    // The live wrapper holds the paper in the page, so a clone taken to <body> has no ancestor with the class.
    const clone = sheetsOfPaper()[0].cloneNode(true) as HTMLElement;
    document.body.appendChild(clone);
    expect(clone.closest(".quote-preview-live")).toBeNull();
    clone.remove();
  });
});
