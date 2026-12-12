/**
 * The quotation builder's layout on small screens, step E of the UX pass:
 *  - below xl, one of "แก้ไข" / "ดูตัวอย่าง" shows at a time (a tablist in the
 *    sticky toolbar) — by CSS classes only, so the sheet is ALWAYS laid out;
 *  - the sheet is scaled to fit its column by a WRAPPER around it;
 *  - a click on a region of the sheet jumps to the field that makes it.
 *
 * The PDF is made by MEASURING `#quote-sheet` on screen (generatePdf), so the
 * rules pinned here are the ones that keep that working: the sheet and its
 * ancestors are never display:none, and the sheet itself is never transformed.
 * (The PDF flow itself is quotationDownload.test.tsx, untouched.)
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
    items: [{ id: "i1", name: "เครื่องชั่ง", description: "", imageUrl: "", imageUploaded: false, qty: 1, unit: "เครื่อง", unitPrice: 1000 }],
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

/** Scoped to the FORM: the printed sheet repeats some labels verbatim. */
function field(label: string): HTMLInputElement | HTMLTextAreaElement {
  const lab = Array.from(document.querySelectorAll(".quote-form label")).find((l) => l.textContent?.trim() === label);
  const el = lab?.parentElement?.querySelector("input, textarea");
  if (!el) throw new Error(`no field under ${label}`);
  return el as HTMLInputElement;
}
const sheet = () => document.getElementById("quote-sheet")!;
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
}
const classes = (el: Element) => Array.from(el.classList);

/** Every ancestor of the sheet, from its parent up to <body>. */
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
      return this.id === "quote-sheet" ? sizes.sheetW : 0;
    }),
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) {
      return this.id === "quote-sheet" ? sizes.sheetH : 0;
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

// ── 2 · the sheet stays what the PDF measures ───────────────────────────────
describe("the sheet is never hidden or transformed (the PDF measures it)", () => {
  it.each([["แก้ไข"], ["ดูตัวอย่าง"]])("view %s: no ancestor of #quote-sheet is display:none", async (view) => {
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

  it.each([["แก้ไข"], ["ดูตัวอย่าง"]])("view %s: the sheet itself carries no transform / zoom / scale, and keeps its width", async (view) => {
    fakeLayout();
    await openNew();
    fireEvent.click(tab(view));
    fireResize();
    const style = sheet().getAttribute("style") ?? "";
    expect(style).not.toMatch(/transform|zoom|scale/i);
    expect(sheet().style.width).toBe("210mm"); // generatePdf copies it onto its off-screen container
    expect(sheet().style.minHeight).toBe("297mm");
    // …while the scaling really is on, one level up.
    expect(sheet().parentElement!.getAttribute("style")).toContain("scale(");
  });

  it("view-only: no ancestor is hidden either", async () => {
    await openViewOnly();
    for (const el of ancestorsOfSheet()) {
      expect(classes(el)).not.toContain("hidden");
      expect(classes(el)).not.toContain("max-xl:hidden");
      expect(el.style.display).not.toBe("none");
    }
  });

  it("the PDF is cut from a clone in <body>, outside the scaled wrapper, from the edit view too", async () => {
    fakeLayout();
    const seen: { inLive: boolean; style: string; parentWidth: string; parentIsBodyChild: boolean }[] = [];
    html2canvas.mockImplementation(async (el: HTMLElement) => {
      seen.push({
        inLive: el.closest(".quote-preview-live") !== null,
        style: el.getAttribute("style") ?? "",
        parentWidth: el.parentElement?.style.width ?? "",
        parentIsBodyChild: el.parentElement?.parentElement === document.body,
      });
      return { toDataURL: () => "data:image/jpeg;base64,AA==" };
    });
    await openNew();
    fillComplete();
    fireResize();
    fireEvent.click(screen.getByRole("button", { name: "บันทึก + ดาวน์โหลด PDF" }));
    await waitFor(() => expect(pdfSave).toHaveBeenCalledTimes(1));
    expect(seen.length).toBeGreaterThan(0);
    for (const s of seen) {
      expect(s.inLive).toBe(false);
      expect(s.style).not.toMatch(/transform|scale/i);
      expect(s.parentWidth).toBe("210mm");
      expect(s.parentIsBodyChild).toBe(true);
    }
  });

  it("the ids and the text-right shrink-0 spot the PDF reads are all still there, once", async () => {
    await openNew();
    for (const id of ["quote-sheet", "quote-tbody", "quote-header", "quote-customer-info", "quote-table", "quote-footer", "quote-signatures"]) {
      expect(document.querySelectorAll(`#${id}`), id).toHaveLength(1);
    }
    expect(sheet().querySelectorAll(".text-right.shrink-0")).toHaveLength(1);
    // Nothing visible was added: only the page's own text.
    expect(sheet().textContent).not.toMatch(/แก้ไข|ดูตัวอย่าง|ยังขาด/);
  });
});

// ── 3 · fit to width ────────────────────────────────────────────────────────
describe("fit to width", () => {
  const inner = () => sheet().parentElement!;
  const outer = () => inner().parentElement!;

  it("scales a wrapper around the sheet: transform on the inner one, the scaled size on the outer one", async () => {
    fakeLayout(); // sheet 800 × 1000, column 400 → ½
    await openNew();
    expect(inner().getAttribute("style")).toContain("scale(0.5)");
    expect(inner().getAttribute("style")).toContain("transform-origin: top left");
    expect(outer().style.height).toBe("500px");
    expect(outer().style.width).toBe("400px");
    // The sheet is the wrapper's child, not the wrapper.
    expect(inner()).not.toBe(sheet());
    expect(outer()).toHaveClass("quote-preview-live");
  });

  it("follows the column and the sheet as they change, through the ResizeObserver", async () => {
    fakeLayout();
    await openNew();
    expect(MockResizeObserver.instances.length).toBeGreaterThan(0);
    const watched = MockResizeObserver.instances.flatMap((i) => i.targets);
    expect(watched).toContain(probe()); // the column's width
    expect(watched).toContain(sheet()); // the sheet's height

    sizes.columnW = 600; // → 0.75
    fireResize();
    expect(inner().getAttribute("style")).toContain("scale(0.75)");
    expect(outer().style.width).toBe("600px");
    expect(outer().style.height).toBe("750px");

    sizes.sheetH = 1600; // a longer sheet (more lines)
    fireResize();
    expect(outer().style.height).toBe("1200px");
  });

  it("s = 1 leaves no transform and no sizes at all", async () => {
    fakeLayout();
    sizes.columnW = 1000; // wider than the sheet
    await openNew();
    expect(inner().getAttribute("style") ?? "").not.toMatch(/transform|scale/);
    expect(outer().getAttribute("style") ?? "").not.toMatch(/width|height/);

    // …and going from scaled back to fitting clears what was set.
    sizes.columnW = 400;
    fireResize();
    expect(inner().getAttribute("style")).toContain("scale(0.5)");
    sizes.columnW = 1000;
    fireResize();
    expect(inner().getAttribute("style") ?? "").not.toMatch(/transform|scale/);
    expect(outer().getAttribute("style") ?? "").not.toMatch(/width|height/);
  });

  it("never scales up past 1, and ignores a layout it cannot measure (a zero width)", async () => {
    fakeLayout();
    sizes.columnW = 0;
    await openNew();
    expect(inner().getAttribute("style") ?? "").not.toMatch(/scale/);
    sizes.columnW = 5000;
    fireResize();
    expect(inner().getAttribute("style") ?? "").not.toMatch(/scale/);
  });

  it("works in view-only too (and the sheet is centred by the wrapper's auto margins)", async () => {
    fakeLayout();
    await openViewOnly();
    expect(inner().getAttribute("style")).toContain("scale(0.5)");
    expect(outer().style.height).toBe("500px");
    expect(outer()).toHaveClass("mx-auto");
  });

  it("stops watching when the page goes", async () => {
    fakeLayout();
    const { unmount } = await openNew();
    const live = MockResizeObserver.instances.filter((i) => i.targets.length > 0);
    expect(live.length).toBeGreaterThan(0);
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

// ── 4 · regions of the sheet to click ───────────────────────────────────────
describe("data-jump on the sheet's regions", () => {
  it("names the customer block, the number / date / validity rows, the seller row, every line, the totals and the conditions", async () => {
    await openNew();
    fireEvent.change(field("หมายเหตุเพิ่มเติม"), { target: { value: "ส่งภายใน 7 วัน" } });
    const customer = jumpEl("customer");
    expect(customer.textContent).toContain("เรียน (To)");
    expect(customer.closest("#quote-customer-info")).not.toBeNull();

    const docRows = Array.from(sheet().querySelectorAll<HTMLElement>('tr[data-jump="document"]'));
    expect(docRows.map((r) => r.textContent)).toEqual([
      expect.stringContaining("เลขที่ (No.)"),
      expect.stringContaining("วันที่ (Date)"),
      expect.stringContaining("ยืนราคา (Valid)"),
    ]);
    expect(jumpEl("seller").textContent).toContain("พนักงานขาย");

    const rows = Array.from(sheet().querySelectorAll<HTMLElement>("#quote-tbody tr"));
    expect(rows.length).toBeGreaterThan(0);
    const cardId = screen.getByTestId("quote-item").id; // item-<id>
    expect(rows[0].getAttribute("data-jump")).toBe(`item:${cardId.slice("item-".length)}`);

    expect(jumpEl("totals").textContent).toContain("จำนวนเงินรวมทั้งสิ้น");
    expect(jumpEl("totals").closest("#quote-footer")).not.toBeNull();

    // A new quotation starts with no condition, so only the หมายเหตุ block is there to click…
    expect(Array.from(sheet().querySelectorAll<HTMLElement>('[data-jump="conditions"]')).map((b) => b.querySelector("div")!.textContent)).toEqual(["หมายเหตุ"]);
    // …until a condition is added (one click on a ready-made chip). Then the เงื่อนไข
    // block and the หมายเหตุ block both go to the conditions.
    fireEvent.click(screen.getByRole("button", { name: /^เพิ่มเงื่อนไข เงื่อนไขชำระเงิน:/ }));
    const condBlocks = Array.from(sheet().querySelectorAll<HTMLElement>('[data-jump="conditions"]'));
    expect(condBlocks.map((b) => b.querySelector("div")!.textContent)).toEqual(["เงื่อนไข", "หมายเหตุ"]);
  });

  it("one per line, among several", async () => {
    await openNew();
    fillComplete();
    fireEvent.click(screen.getByRole("button", { name: "ทำสำเนารายการ" }));
    const cardIds = screen.getAllByTestId("quote-item").map((c) => c.id.slice("item-".length));
    const rowIds = Array.from(sheet().querySelectorAll("#quote-tbody tr")).map((r) => r.getAttribute("data-jump"));
    expect(cardIds).toHaveLength(2);
    expect(rowIds).toEqual(cardIds.map((id) => `item:${id}`));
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
describe("a click on the sheet jumps to the field", () => {
  const rowOfFirstLine = () => sheet().querySelector<HTMLElement>("#quote-tbody tr")!;

  it("a line: focuses its name (and the cell clicked may be any child of the row)", async () => {
    await openNew();
    const id = screen.getByTestId("quote-item").id.slice("item-".length);
    fireEvent.click(within(rowOfFirstLine()).getByText("-", { selector: "div" })); // the "-" of the empty name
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
    const rows = sheet().querySelectorAll<HTMLElement>("#quote-tbody tr");
    fireEvent.click(rows[1].querySelector("td")!);
    expect(document.activeElement).toBe((screen.getAllByPlaceholderText("ชื่อเครื่อง / รุ่น") as HTMLInputElement[])[1]);
  });

  it("the customer block: focuses the contact box", async () => {
    await openNew();
    fireEvent.click(within(jumpEl("customer")).getByText("เรียน (To)"));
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

    fireEvent.click(within(jumpEl("customer")).getByText("เรียน (To)"));
    expect(screen.queryByTestId("customer-card")).toBeNull();
    expect(document.activeElement).toBe(field("ชื่อผู้ติดต่อ"));
  });

  it("the number, date and validity rows: focus the document number", async () => {
    await openNew();
    for (const row of Array.from(sheet().querySelectorAll<HTMLElement>('tr[data-jump="document"]'))) {
      (document.activeElement as HTMLElement | null)?.blur();
      fireEvent.click(row.querySelector("td")!);
      expect(document.activeElement).toBe(field("เลขที่ (No.)"));
    }
  });

  it("the พนักงานขาย row: opens the folded seller section and focuses its name", async () => {
    await openNew();
    fillComplete();
    const toggle = screen.getByRole("button", { name: /ผู้เสนอราคา/ });
    fireEvent.click(toggle); // fold it by hand
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(() => field("ชื่อเซลล์")).toThrow();

    fireEvent.click(within(jumpEl("seller")).getByText("คุณวิชัย"));
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(document.activeElement).toBe(field("ชื่อเซลล์"));
  });

  it("the totals: focus the bill discount, in the ส่วนลด / VAT / เงื่อนไข section", async () => {
    await openNew();
    fireEvent.click(within(jumpEl("totals")).getByText("จำนวนเงินรวมทั้งสิ้น"));
    expect(document.activeElement).toBe(document.getElementById("quote-discount"));
    expect(document.getElementById("quote-section-terms")!.contains(document.activeElement)).toBe(true);
  });

  it("the เงื่อนไข block: scrolls to the conditions area", async () => {
    await openNew();
    // A new quotation has no condition yet, so the block is not on the sheet until one is added.
    expect(sheet().querySelector('[data-jump="conditions"]')).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^เพิ่มเงื่อนไข เงื่อนไขชำระเงิน:/ }));
    fireEvent.click(within(jumpEl("conditions")).getByText("เงื่อนไข"));
    expect(scrolled).toHaveBeenCalled();
    expect(scrolled.mock.contexts.at(-1)).toBe(document.getElementById("quote-conditions"));
  });

  it("the หมายเหตุ block does the same", async () => {
    await openNew();
    fireEvent.change(field("หมายเหตุเพิ่มเติม"), { target: { value: "ส่งภายใน 7 วัน" } });
    const note = Array.from(sheet().querySelectorAll<HTMLElement>('[data-jump="conditions"]')).find((b) => b.textContent?.includes("หมายเหตุ"))!;
    fireEvent.click(within(note).getByText("ส่งภายใน 7 วัน"));
    expect(scrolled.mock.contexts.at(-1)).toBe(document.getElementById("quote-conditions"));
  });

  it("with no lines the empty row goes to the add-line button", async () => {
    await openNew();
    fireEvent.click(screen.getByRole("button", { name: "ลบรายการ" }));
    const empty = sheet().querySelector<HTMLElement>('#quote-tbody tr[data-jump="items"]')!;
    expect(empty).not.toBeNull();
    fireEvent.click(empty.querySelector("td")!);
    expect(document.activeElement).toBe(document.getElementById("quote-add-item"));
  });

  it("a click outside every region does nothing", async () => {
    await openNew();
    const before = document.activeElement;
    fireEvent.click(sheet().querySelector("#quote-header img")!);
    fireEvent.click(sheet().querySelector("#quote-signatures")!);
    expect(document.activeElement).toBe(before);
    expect(scrolled).not.toHaveBeenCalled();
  });

  it("selecting text on the sheet (to copy it) is not a click to jump", async () => {
    await openNew();
    vi.spyOn(window, "getSelection").mockReturnValue({ toString: () => "ลูกค้า" } as unknown as Selection);
    fireEvent.click(jumpEl("document").querySelector("td")!);
    expect(document.activeElement).not.toBe(field("เลขที่ (No.)"));
    expect(scrolled).not.toHaveBeenCalled();
  });

  it("from the ดูตัวอย่าง view it switches back to แก้ไข first, then focuses the field", async () => {
    await openNew();
    fireEvent.click(tab("ดูตัวอย่าง"));
    expect(classes(formCol())).toContain("max-xl:hidden");

    fireEvent.click(jumpEl("document").querySelector("td")!);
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
  it("has no live wrapper and no jump: a click on the sheet changes nothing", async () => {
    await openViewOnly();
    expect(document.querySelector(".quote-preview-live")).toBeNull();
    const before = document.activeElement;
    fireEvent.click(jumpEl("document").querySelector("td")!);
    fireEvent.click(sheet().querySelector("#quote-tbody tr td")!);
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

  it("is never written for the sheet itself, which the PDF clones (nothing on #quote-sheet outside @media print)", async () => {
    await openNew();
    // Step G's print stylesheet names the sheet — it is the last thing in the
    // <style> and applies to paper only (pinned in quotationPrint.test.tsx).
    const screenCss = pageCss().replace(/@media print\s*\{[\s\S]*\}\s*$/, "");
    expect(screenCss).not.toContain("@media print");
    expect(screenCss).not.toContain("#quote-sheet");
  });
});
