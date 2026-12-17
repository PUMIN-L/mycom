/**
 * Step F of the quotation UX pass: the FORM's look.
 *  - the five sections carry a numbered orange badge (aria-hidden) before the
 *    words they always had, so every heading's accessible name is unchanged;
 *  - the sections, labels, inputs, buttons and chips share class constants
 *    (app/quotation/formStyles.ts), and every control has ONE orange
 *    `focus-visible:` ring;
 *  - the toolbar is three groups: navigation, the document's state, actions;
 *  - the preview is the quotation paper (QuotationPaper, step 4.3) — the hand-built
 *    sheet and its golden copy are gone — and the form's look is nowhere in it.
 * Layout itself (wrapping at 390 px, heights in pixels) is checked in a real
 * browser — jsdom has no layout — so what is pinned here are the classes.
 */
import { render, screen, fireEvent, waitFor, within, cleanup } from "@testing-library/react";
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
vi.mock("html2canvas-pro", () => ({ default: vi.fn(async () => ({ toDataURL: () => "data:image/jpeg;base64,AA==" })) }));
vi.mock("jspdf", () => ({
  jsPDF: class {
    internal = { pageSize: { getWidth: () => 210, getHeight: () => 297 } };
    addImage() {}
    addPage() {}
    save() {}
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
    sellerName: "คุณวิชัย ยอดขาย", sellerPhone: "062-012-9895", sellerEmail: "wichai@profin.co.th",
    companyPhone: "02-123-4567", companyEmail: "sales@profin.co.th", companyTaxId: "0-1055-12345-67-8",
    customerContact: "คุณสมชาย ใจดี", customerCompany: "บริษัท เอ จำกัด",
    customerAddress: "99/9 ถนนพระราม 9 แขวงห้วยขวาง เขตห้วยขวาง กรุงเทพฯ 10310", customerPhone: "081-234-5678", customerEmail: "somchai@a.co.th",
    items: [
      { id: "i1", name: "เครื่องชั่งดิจิตอล 3 กก. ละเอียด 0.1 กรัม", description: "รองรับน้ำหนัก 3 กก.\nจอ LCD", imageUrl: "/images/profin-logo-3.png", imageUploaded: false, qty: 2, unit: "เครื่อง", unitPrice: 4500, productId: "p1" },
      { id: "i2", name: "ตุ้มน้ำหนักมาตรฐาน 1 กก.", description: "", imageUrl: "", imageUploaded: false, qty: 1, unit: "ชุด", unitPrice: 3200 },
      { id: "i3", name: "บริการสอบเทียบ", description: "", imageUrl: "", imageUploaded: false, qty: 1, unit: "งาน", unitPrice: 1500, discount: 10, discountType: "percent" },
    ],
    discount: 500, discountType: "amount", vatEnabled: true,
    conditions: [
      { id: "k1", label: "เงื่อนไขชำระเงิน", value: "ชำระเงิน 100% ก่อนส่งมอบสินค้า" },
      { id: "k2", label: "กำหนดส่งมอบ", value: "30-45 วัน หลังยืนยันการสั่งซื้อ" },
      { id: "k3", label: "การรับประกัน", value: "รับประกันสินค้า 1 ปี" },
    ],
    note: "ราคานี้รวมค่าขนส่งในเขตกรุงเทพฯ",
  },
};

function installFetch() {
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    const json = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body });
    if (url === "/api/quotations/q1") return json(SAVED);
    if (url === "/api/customers?fields=list") return json(CUSTOMERS);
    if (url === "/api/products") return json([{ id: "p1", title_th: "เครื่องชั่ง", title_en: "", image: "/images/profin-logo-3.png" }]);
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
/** The quotation paper in the preview (it holds every text twice: its sheets and the hidden copy it measures). */
const sheet = () => document.querySelector<HTMLElement>('#quote-paper [data-testid="quotation-paper"]')!;
const form = () => document.querySelector<HTMLElement>(".quote-form")!;
const sections = () => Array.from(document.querySelectorAll<HTMLElement>(".quote-form section"));
const SECTION_IDS = ["quote-section-document", "quote-section-customer", "quote-section-items", "quote-section-terms", "quote-section-seller"];
const classes = (el: Element) => Array.from(el.classList);
const cls = (el: Element) => el.getAttribute("class") ?? "";

async function openSaved() {
  window.history.replaceState(null, "", "/quotation?id=q1");
  const utils = render(<QuotationPage />);
  await waitFor(() => expect(sheet().textContent).toContain(SAVED.docNo));
  return utils;
}
async function openViewOnly() {
  window.history.replaceState(null, "", "/quotation?id=q1&view=1");
  const utils = render(<QuotationPage />);
  await waitFor(() => expect(sheet().textContent).toContain(SAVED.docNo));
  return utils;
}
async function openNew() {
  window.history.replaceState(null, "", "/quotation?new=1");
  const utils = render(<QuotationPage />);
  await waitFor(() => expect((field("เลขที่ (No.)") as HTMLInputElement).value).not.toBe(""));
  return utils;
}

const scrolled = vi.fn();
const realScrollIntoView = Element.prototype.scrollIntoView;
beforeEach(() => {
  window.localStorage.clear();
  nav.push.mockClear();
  nav.replace.mockClear();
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

// ── (a) numbered section headings ───────────────────────────────────────────
describe("the five sections are numbered 1–5", () => {
  it("each section has ONE round orange badge, aria-hidden, numbered in reading order", async () => {
    await openSaved();
    expect(sections().map((s) => s.id)).toEqual(SECTION_IDS);
    sections().forEach((section, i) => {
      const badges = section.querySelectorAll<HTMLElement>('[data-testid="section-badge"]');
      expect(badges, section.id).toHaveLength(1);
      const badge = badges[0];
      expect(badge.textContent).toBe(String(i + 1));
      expect(badge).toHaveAttribute("aria-hidden", "true");
      expect(classes(badge)).toEqual(expect.arrayContaining(["rounded-full", "bg-orange-500", "text-white"]));
    });
    expect(Array.from(document.querySelectorAll('[data-testid="section-badge"]')).map((b) => b.textContent)).toEqual(["1", "2", "3", "4", "5"]);
  });

  it("the badge comes BEFORE the heading words, and the badges are the form's only ones", async () => {
    await openSaved();
    for (const section of sections().slice(0, 4)) {
      const badge = section.querySelector('[data-testid="section-badge"]')!;
      const heading = section.querySelector("h2")!;
      expect(badge.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING, section.id).toBeTruthy();
    }
    const seller = document.getElementById("quote-section-seller")!;
    const toggle = seller.querySelector("button")!;
    expect(toggle.firstElementChild).toBe(seller.querySelector('[data-testid="section-badge"]'));
    expect(sheet().querySelector('[data-testid="section-badge"]')).toBeNull();
  });

  it("every heading still has exactly the name it had (the badge is not read out)", async () => {
    await openSaved();
    expect(screen.getByRole("heading", { name: "เอกสาร" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "ลูกค้า" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "รายการสินค้า (3)" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "ส่วนลด / VAT / เงื่อนไข" })).toBeInTheDocument();
    // ผู้เสนอราคา is a disclosure button, not an <h2> (as before): its name is the title.
    // (Its text content does start with the badge's "5"; its accessible name, which skips an aria-hidden node, does not.)
    expect(screen.getByRole("button", { name: /ผู้เสนอราคา/ })).toHaveAccessibleName(/^ผู้เสนอราคา \(พนักงานขาย \/ บริษัทเรา\)/);
    // …and no heading's name begins with a digit.
    for (const h of screen.getAllByRole("heading")) expect(h).not.toHaveAccessibleName(/^\s*\d/);
  });

  it("the section headings look alike: one class for the four <h2>, the same one on the seller's title; one class for the five cards", async () => {
    await openSaved();
    const h2s = sections().slice(0, 4).map((s) => cls(s.querySelector("h2")!));
    expect(new Set(h2s).size).toBe(1);
    expect(h2s[0]).toMatch(/text-base/);
    expect(h2s[0]).toMatch(/font-bold/);
    const sellerTitle = document.querySelector<HTMLElement>("#quote-section-seller button span span")!;
    expect(cls(sellerTitle)).toContain(h2s[0]);
    expect(new Set(sections().map((s) => cls(s))).size).toBe(1);
  });

  it("the items heading still counts the lines", async () => {
    await openSaved();
    fireEvent.click(screen.getAllByRole("button", { name: "ทำสำเนารายการ" })[0]);
    expect(screen.getByRole("heading", { name: "รายการสินค้า (4)" })).toBeInTheDocument();
  });

  it("the ⑤ heading keeps its parenthetical on ONE line (a nowrap <small>), and its name is exactly what it was", async () => {
    await openNew(); // no salesperson yet, so the section is open and the button's name is the title alone
    const toggle = screen.getByRole("button", { name: /ผู้เสนอราคา/ });
    expect(toggle).toHaveAccessibleName("ผู้เสนอราคา (พนักงานขาย / บริษัทเรา)");
    const paren = toggle.querySelector("small")!;
    expect(paren).not.toBeNull();
    expect(paren.textContent).toBe("(พนักงานขาย / บริษัทเรา)");
    expect(classes(paren)).toEqual(expect.arrayContaining(["whitespace-nowrap", "text-sm", "font-medium", "text-gray-500"]));
    // The main words stay the section heading's style, ahead of it.
    const title = paren.parentElement!;
    expect(cls(title)).toMatch(/text-base/);
    expect(cls(title)).toMatch(/font-bold/);
    expect(title.firstChild!.textContent).toBe("ผู้เสนอราคา");
    // It is a <small>, not a <span>: the heading-order selector of quotationUsability reads spans.
    expect(paren.tagName).toBe("SMALL");
  });
});

// ── (c) the toolbar in three groups ─────────────────────────────────────────
describe("the toolbar is three groups", () => {
  const nameOf = (el: Element) => (el.getAttribute("aria-label") || el.textContent || "").replace(/\s+/g, " ").trim();
  const items = (group: HTMLElement) => Array.from(group.querySelectorAll("a, button")).map(nameOf);

  it("navigation · the document's state · actions, in that order, each a labelled group", async () => {
    await openSaved();
    const navGroup = screen.getByRole("group", { name: "การนำทาง" });
    const stateGroup = screen.getByRole("group", { name: "สถานะเอกสาร" });
    const actionGroup = screen.getByRole("group", { name: "การทำงานกับเอกสาร" });
    expect(navGroup.compareDocumentPosition(stateGroup) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(stateGroup.compareDocumentPosition(actionGroup) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // They are the toolbar's, which is sticky and not in the sheet.
    for (const g of [navGroup, stateGroup, actionGroup]) {
      expect(g.closest(".sticky")).not.toBeNull();
      expect(g.closest(".no-print")).not.toBeNull();
      expect(sheet().contains(g)).toBe(false);
    }
  });

  it("navigation holds the way back; the state holds the title, the status and the draft time; nothing else", async () => {
    await openSaved();
    const navGroup = screen.getByRole("group", { name: "การนำทาง" });
    expect(items(navGroup)).toEqual(["ใบเสนอราคาที่บันทึกไว้"]);

    const stateGroup = screen.getByRole("group", { name: "สถานะเอกสาร" });
    expect(within(stateGroup).getByRole("heading", { level: 1, name: "ใบเสนอราคา" })).toBeInTheDocument();
    expect(within(stateGroup).getByTestId("quote-status")).toHaveTextContent("บันทึกแล้ว");
    expect(stateGroup.querySelectorAll("a, button")).toHaveLength(0);

    // The autosave time joins the state once there are unsaved edits (it needs the real 500 ms).
    fireEvent.change(field("หมายเหตุเพิ่มเติม"), { target: { value: "ส่งภายใน 7 วัน" } });
    await waitFor(() => expect(within(stateGroup).getByTestId("draft-saved-at")).toHaveTextContent(/^เก็บร่างอัตโนมัติ \d{2}:\d{2}$/), { timeout: 4000 });
    expect(within(stateGroup).getByTestId("quote-status")).toHaveTextContent("ยังไม่ได้บันทึก");
  });

  it("actions keep every button, its text and its order (editing)", async () => {
    await openSaved();
    const actionGroup = screen.getByRole("group", { name: "การทำงานกับเอกสาร" });
    expect(items(actionGroup)).toEqual(["Dashboard", "กลับหน้าระบบจัดการ", "บันทึก", "พิมพ์ + บันทึก", "บันทึก + ดาวน์โหลด PDF"]);
    expect(within(actionGroup).getByRole("button", { name: "บันทึก" })).toHaveAttribute("title", "บันทึก (Ctrl+S)");
    // Printing saves first, and the button and its hint say so (the owner, 2026-12-16).
    expect(within(actionGroup).getByRole("button", { name: "พิมพ์ + บันทึก" })).toHaveAttribute(
      "title",
      "บันทึกใบนี้ก่อน แล้วเปิดหน้าต่างพิมพ์ — เลือก «บันทึกเป็น PDF» ได้ ตัวหนังสือคมชัด คัดลอกได้",
    );
  });

  it("actions keep every button, its text and its order (viewing a saved one)", async () => {
    await openViewOnly();
    const actionGroup = screen.getByRole("group", { name: "การทำงานกับเอกสาร" });
    // Viewing saves nothing, so the print button is just "พิมพ์" and its hint does not say the quotation is saved first.
    expect(items(actionGroup)).toEqual(["Dashboard", "กลับหน้าระบบจัดการ", "แก้ไข (New Ver.)", "พิมพ์", "ดาวน์โหลด PDF"]);
    expect(within(actionGroup).getByRole("button", { name: "พิมพ์" })).toHaveAttribute(
      "title",
      "พิมพ์ หรือเลือก «บันทึกเป็น PDF» ในหน้าต่างพิมพ์ — ตัวหนังสือคมชัด คัดลอกได้",
    );
    expect(screen.getByRole("group", { name: "การนำทาง" })).toBeInTheDocument();
    expect(within(screen.getByRole("group", { name: "สถานะเอกสาร" })).getByTestId("quote-status")).toHaveTextContent("ดูอย่างเดียว");
  });

  it("every control of the toolbar's first row sits in a group", async () => {
    await openSaved();
    const row = screen.getByRole("group", { name: "การนำทาง" }).closest(".sticky")!;
    const groups = screen.getAllByRole("group").filter((g) => row.contains(g) && ["การนำทาง", "สถานะเอกสาร", "การทำงานกับเอกสาร"].includes(g.getAttribute("aria-label") ?? ""));
    expect(groups).toHaveLength(3);
    const loose = Array.from(row.querySelectorAll("a, button")).filter((el) => !groups.some((g) => g.contains(el)) && el.getAttribute("role") !== "tab");
    // What is left is the "แก้ไขใบเดิม" button of a clone, which is not shown on a saved quotation.
    expect(loose.map(nameOf)).toEqual([]);
  });

  it("the actions wrap (no horizontal scroll at 390 px) and the แก้ไข | ดูตัวอย่าง tabs stay in the sticky toolbar, outside the groups", async () => {
    await openSaved();
    const actionGroup = screen.getByRole("group", { name: "การทำงานกับเอกสาร" });
    expect(classes(actionGroup)).toContain("flex-wrap");
    const left = screen.getByRole("group", { name: "การนำทาง" }).parentElement!;
    expect(classes(left)).toContain("flex-wrap");
    const tablist = screen.getByRole("tablist", { name: "มุมมอง" });
    expect(tablist.closest(".sticky")).not.toBeNull();
    for (const name of ["การนำทาง", "สถานะเอกสาร", "การทำงานกับเอกสาร"]) {
      expect(screen.getByRole("group", { name }).contains(tablist)).toBe(false);
    }
    expect(within(tablist).getAllByRole("tab").map((t) => t.textContent)).toEqual(["แก้ไข", "ดูตัวอย่าง"]);
  });

  it("the buttons are one height: the way back and the three actions share min-h-10, the status chip is the chip height", async () => {
    await openSaved();
    const navGroup = screen.getByRole("group", { name: "การนำทาง" });
    const actionGroup = screen.getByRole("group", { name: "การทำงานกับเอกสาร" });
    const own = [...navGroup.querySelectorAll("button"), ...Array.from(actionGroup.querySelectorAll("button"))];
    expect(own.length).toBe(4);
    for (const b of own) expect(classes(b), nameOf(b)).toContain("min-h-10");
    expect(classes(screen.getByTestId("quote-status"))).toContain("h-7");
  });

  it("the way back (← ใบเสนอราคาที่บันทึกไว้) stands out: a soft orange pill, not the grey text button it was (the owner, 2026-12-16)", async () => {
    await openSaved();
    const back = within(screen.getByRole("group", { name: "การนำทาง" })).getByRole("button", { name: "ใบเสนอราคาที่บันทึกไว้" });
    expect(classes(back)).toEqual(expect.arrayContaining(["bg-orange-50", "text-orange-700", "border", "border-orange-300", "hover:bg-orange-100", "hover:text-orange-800"]));
    // Not the old grey one.
    for (const old of ["text-gray-600", "hover:text-gray-900", "hover:bg-gray-100"]) expect(classes(back)).not.toContain(old);
    // It keeps the toolbar button's height and focus ring, and its words and arrow.
    expect(classes(back)).toContain("min-h-10");
    expect(cls(back)).toContain("focus-visible:ring-orange-500");
    expect(back.textContent!.trim()).toBe("ใบเสนอราคาที่บันทึกไว้");
    expect(back.querySelector("svg")).not.toBeNull();
  });

  it("…and it is a different orange from the main button: soft (50 / 300), not the solid orange-500 of บันทึก + ดาวน์โหลด PDF", async () => {
    await openSaved();
    const back = screen.getByRole("button", { name: "ใบเสนอราคาที่บันทึกไว้" });
    const download = screen.getByRole("button", { name: "บันทึก + ดาวน์โหลด PDF" });
    expect(classes(download)).toContain("bg-orange-500");
    expect(classes(back)).not.toContain("bg-orange-500");
    expect(classes(back)).not.toContain("text-white");
  });
});

// ── (c) on a phone only the tabs stay pinned ────────────────────────────────
describe("below sm only the แก้ไข | ดูตัวอย่าง tabs are pinned (pure CSS)", () => {
  const wrapper = () => screen.getByRole("group", { name: "การนำทาง" }).closest(".sticky") as HTMLElement;
  const toolbarRow = () => wrapper().firstElementChild as HTMLElement;
  const tabsStrip = () => screen.getByRole("tablist", { name: "มุมมอง" }).closest(".xl\\:hidden") as HTMLElement;

  it("the sticky wrapper disappears below sm (display: contents) and is unchanged from sm up", async () => {
    await openSaved();
    expect(classes(wrapper())).toEqual(expect.arrayContaining(["sticky", "top-0", "z-20", "bg-white/95", "border-b", "shadow-sm", "no-print", "max-sm:contents"]));
  });

  it("the tabs strip is pinned below sm on its own, with its own white background, border and shadow; from sm up it is inside the wrapper as before", async () => {
    await openSaved();
    expect(tabsStrip().parentElement).toBe(wrapper());
    expect(classes(tabsStrip())).toEqual(
      expect.arrayContaining(["xl:hidden", "border-t", "max-sm:sticky", "max-sm:top-0", "max-sm:z-20", "max-sm:bg-white/95", "max-sm:border-b", "max-sm:border-gray-200", "max-sm:shadow-sm"])
    );
    // The tabs are still in the sticky toolbar for sm and up (the step E test reads exactly this).
    expect(screen.getByRole("tablist", { name: "มุมมอง" }).closest(".sticky")).toBe(wrapper());
  });

  it("the toolbar row, which scrolls away below sm, brings its own white background (edit mode: the tabs strip draws the line under it)", async () => {
    await openSaved();
    expect(classes(toolbarRow())).toContain("max-sm:bg-white");
    expect(classes(toolbarRow())).not.toContain("max-sm:border-b");
  });

  it("the pinned strip can stick to the whole page: the wrapper's parent is the page container holding the form, and nothing above clips or scrolls", async () => {
    await openSaved();
    const page = wrapper().parentElement!;
    expect(classes(page)).toContain("min-h-screen");
    expect(page.contains(form())).toBe(true);
    expect(page.contains(sheet())).toBe(true);
    for (let el: HTMLElement | null = page; el && el !== document.documentElement; el = el.parentElement) {
      expect(cls(el), el.tagName).not.toMatch(/overflow-(hidden|auto|scroll|clip)/);
    }
    // The tabs strip is the wrapper's direct child, so the wrapper's box disappearing makes it the page's.
    expect(tabsStrip().parentElement).toBe(wrapper());
  });

  it("a new version's orange strip scrolls with the row (static) and draws its own line below sm", async () => {
    window.history.replaceState(null, "", "/quotation?id=q1&action=clone");
    render(<QuotationPage />);
    const strip = (await screen.findByRole("button", { name: /แก้ไขใบเดิม/ })).closest(".bg-orange-50") as HTMLElement;
    expect(strip.parentElement).toBe(wrapper());
    expect(classes(strip)).toEqual(expect.arrayContaining(["border-t", "max-sm:border-b", "max-sm:border-orange-100"]));
    expect(classes(strip)).not.toContain("max-sm:sticky");
  });

  it("view-only is the same shape but has no tabs, so nothing is pinned: the row itself draws the line and the shadow below sm", async () => {
    await openViewOnly();
    expect(screen.queryByRole("tablist")).toBeNull();
    expect(classes(wrapper())).toEqual(expect.arrayContaining(["sticky", "max-sm:contents"]));
    expect(wrapper().querySelector(".max-sm\\:sticky")).toBeNull();
    expect(classes(toolbarRow())).toEqual(expect.arrayContaining(["max-sm:bg-white", "max-sm:border-b", "max-sm:border-gray-200", "max-sm:shadow-sm"]));
  });
});

// ── (b) one look across the form ────────────────────────────────────────────
describe("one orange focus ring", () => {
  const RING = /focus-visible:!?ring-orange-500/;
  const controls = (root: ParentNode) => Array.from(root.querySelectorAll<HTMLElement>("input, textarea, button, select, a"));

  it("every input, textarea and button of the form has it (and a focus-visible ring-2)", async () => {
    await openSaved();
    const all = controls(form());
    expect(all.length).toBeGreaterThan(40);
    const missing = all.filter((el) => !RING.test(cls(el)) || !/focus-visible:ring-2/.test(cls(el)));
    expect(missing.map((el) => `${el.tagName} ${el.getAttribute("aria-label") ?? el.textContent?.slice(0, 20) ?? ""} ${cls(el).slice(0, 60)}`)).toEqual([]);
  });

  it("…also the dropdown triggers and the date box, which are other components' elements", async () => {
    await openSaved();
    const dropdownTriggers = Array.from(form().querySelectorAll<HTMLElement>("button")).filter((b) => /h-\[38px\]/.test(cls(b)));
    expect(dropdownTriggers.length).toBeGreaterThanOrEqual(5);
    for (const b of dropdownTriggers) expect(cls(b)).toMatch(RING);
    expect(cls(document.getElementById("quote-date")!)).toMatch(RING);
  });

  it("the toolbar's buttons and the view tabs have it too", async () => {
    await openSaved();
    const row = screen.getByRole("group", { name: "การนำทาง" }).closest(".sticky")!;
    const own = Array.from(row.querySelectorAll<HTMLElement>("button")); // the <a> links are NavButton's own, which has its own orange ring
    expect(own.length).toBeGreaterThanOrEqual(6);
    for (const el of own) expect(cls(el), el.textContent ?? "").toMatch(RING);
  });

  it("a pending draft's buttons, the customer card's and the summary bar's have it", async () => {
    // A customer card
    await openNew();
    fireEvent.click(screen.getByRole("button", { name: "ค้นหาลูกค้า บริษัท หรือเบอร์โทร…" }));
    await waitFor(() => expect(document.querySelector("[data-dropdown-panel] button")).not.toBeNull());
    const row = Array.from(document.querySelectorAll<HTMLButtonElement>("[data-dropdown-panel] button")).find((b) => b.textContent?.includes("คุณสมชาย ใจดี"))!;
    fireEvent.click(row);
    const card = screen.getByTestId("customer-card");
    for (const b of Array.from(card.querySelectorAll("button"))) expect(cls(b)).toMatch(RING);
    // The bar's "ยังขาด" and the list it opens
    fireEvent.click(screen.getByRole("button", { name: /ยังขาด \d+ อย่าง/ }));
    const bar = screen.getByTestId("quote-summary-bar");
    const barButtons = Array.from(bar.querySelectorAll("button"));
    expect(barButtons.length).toBeGreaterThan(1);
    for (const b of barButtons) expect(cls(b)).toMatch(RING);
  });

  it("no control loses its outline without a ring in its place", async () => {
    await openSaved();
    const row = screen.getByRole("group", { name: "การนำทาง" }).closest(".sticky")!;
    for (const el of [...controls(form()), ...controls(row)]) {
      if (/(^|\s)(focus:|focus-visible:)?outline-none/.test(cls(el))) expect(cls(el), el.outerHTML.slice(0, 80)).toMatch(/focus-visible:!?ring-/);
    }
  });
});

describe("the same look for the same thing", () => {
  it("every field label has the one label class (the VAT tick-box's line and the logo picker's thumbnails are not field labels)", async () => {
    await openSaved();
    // A tick-box's line, and a logo thumbnail's label (a radio in a picture — the picker's own title is a `p` with the label class).
    const labels = Array.from(form().querySelectorAll("label")).filter((l) => !l.querySelector('input[type="checkbox"], input[type="radio"]'));
    expect(labels.length).toBeGreaterThan(20);
    // The one label class — plus the red star (a CSS ::after) on the two names a quotation cannot go without.
    const base = "block text-xs font-semibold text-gray-600 mb-1";
    const star = "after:ml-0.5 after:text-red-500 after:content-['*']";
    const required = ["ชื่อผู้ติดต่อ", "บริษัทลูกค้า"];
    for (const l of labels) {
      expect(cls(l), l.textContent ?? "").toBe(required.includes(l.textContent?.trim() ?? "") ? `${base} ${star}` : base);
    }
  });

  it("every text box and text area has the one input class: 38 px high, rounded-lg, the same border and padding", async () => {
    await openSaved();
    const boxes = Array.from(form().querySelectorAll<HTMLElement>("input, textarea")).filter(
      (el) => !["checkbox", "radio", "hidden", "file"].includes((el as HTMLInputElement).type) && el.id !== "quote-date"
    );
    expect(boxes.length).toBeGreaterThan(20);
    for (const el of boxes) {
      for (const token of ["w-full", "min-h-[38px]", "px-3", "py-2", "bg-white", "border", "border-gray-200", "rounded-lg", "text-sm"]) {
        expect(classes(el), `${token} on ${el.getAttribute("placeholder") ?? el.id ?? el.tagName}`).toContain(token);
      }
    }
    // The date box is another component's input, brought to the same look.
    const date = document.getElementById("quote-date")!;
    for (const token of ["!px-3", "!py-2", "!rounded-lg", "!bg-white"]) expect(classes(date)).toContain(token);
  });

  it("the pickers are one class: 38 px, rounded-lg, light border", async () => {
    await openSaved();
    const pickers = Array.from(form().querySelectorAll<HTMLElement>("button")).filter((b) => /h-\[38px\]/.test(cls(b)));
    expect(pickers.length).toBeGreaterThanOrEqual(5);
    for (const p of pickers) for (const token of ["!rounded-lg", "!border-gray-200", "!bg-white", "h-[38px]"]) expect(classes(p)).toContain(token);
  });

  it("the unit chips and the ready-made-condition chips are one chip: h-7, rounded-full", async () => {
    await openSaved();
    const unitChips = Array.from(screen.getByRole("group", { name: "หน่วยที่ใช้บ่อย รายการที่ 1" }).querySelectorAll("button"));
    expect(unitChips).toHaveLength(7);
    for (const c of unitChips) expect(classes(c)).toEqual(expect.arrayContaining(["h-7", "rounded-full", "text-xs"]));
    // Take a default away and its chip appears.
    fireEvent.click(screen.getByRole("button", { name: "ลบเงื่อนไข เงื่อนไขชำระเงิน" }));
    const presets = screen.getByRole("group", { name: "เพิ่มเงื่อนไขสำเร็จรูป:" });
    const chips = Array.from(presets.querySelectorAll("button"));
    expect(chips.length).toBeGreaterThan(0);
    for (const c of chips) expect(classes(c)).toEqual(expect.arrayContaining(["h-7", "rounded-full", "text-xs", "truncate"]));
  });

  it("small buttons are one height (h-8) and the big ones another (min-h-10)", async () => {
    await openNew();
    // The header's "+ รายการพิมพ์เอง" is small and orange; the one under the list sits beside
    // a 38 px picker and is the big secondary button, as it was.
    const adds = screen.getAllByRole("button", { name: "+ รายการพิมพ์เอง" });
    expect(adds).toHaveLength(2);
    expect(classes(adds[0])).toContain("h-8");
    expect(classes(adds[0])).toContain("bg-orange-500");
    expect(classes(adds[1])).toContain("min-h-10");
    expect(classes(screen.getByRole("button", { name: "อัปโหลดรูป" }))).toContain("h-8");
    for (const name of ["บันทึก", "พิมพ์ + บันทึก", "บันทึก + ดาวน์โหลด PDF"]) expect(classes(screen.getByRole("button", { name }))).toContain("min-h-10");
  });

  it("the two sub-cards (a line, a condition) have the same radius and border", async () => {
    await openSaved();
    const line = screen.getAllByTestId("quote-item")[0];
    const condition = document.querySelector<HTMLElement>("#quote-conditions .rounded-xl.bg-gray-50")!;
    expect(condition).not.toBeNull();
    for (const el of [line, condition]) expect(classes(el)).toEqual(expect.arrayContaining(["rounded-xl", "border", "border-gray-200"]));
  });

  it("the document's number and date boxes show their whole value: two by two in the 420 px column (they were cut off at 95 px)", async () => {
    await openSaved();
    const box = document.getElementById("quote-doc-no")!.parentElement!;
    const grid = box.parentElement!;
    // The four boxes (number, date, ยืนราคา, เครดิต) are two by two on a phone and in the 420 px column (xl), four in a row between
    // (md up to below xl, where the form has the whole page width). No 76 px column, and the number keeps no row of its own.
    expect(classes(grid)).toEqual(expect.arrayContaining(["grid", "grid-cols-2", "md:grid-cols-4", "xl:grid-cols-2"]));
    expect(grid.className).not.toContain("76px");
    expect(grid.className).not.toContain("sm:grid-cols");
    expect(classes(box)).not.toContain("col-span-2");
    expect(classes(box)).not.toContain("sm:col-span-1");
    expect(grid.contains(document.getElementById("quote-credit-days"))).toBe(true);
  });

  it("the date box fills its cell: the date picker's input and its wrapper are both full width", async () => {
    await openSaved();
    const date = document.getElementById("quote-date")!;
    expect(classes(date)).toContain("w-full");
    // react-datepicker wraps the input in two inline-blocks; the shared stylesheet makes the outer one 100% wide.
    expect(date.closest(".react-datepicker-wrapper")).not.toBeNull();
    expect(date.closest(".react-datepicker__input-container")).not.toBeNull();
  });

  it("the label + box sibling structure `field(label)` relies on is intact", async () => {
    await openSaved();
    expect(field("เลขที่ (No.)")).toBe(document.getElementById("quote-doc-no"));
    expect(field("ส่วนลดท้ายใบ")).toBe(document.getElementById("quote-discount"));
    expect(field("ชื่อผู้ติดต่อ").value).toBe("คุณสมชาย ใจดี");
    expect(field("ราคา/หน่วย (฿)")).toBeInstanceOf(HTMLInputElement);
    fireEvent.click(screen.getByRole("button", { name: /ผู้เสนอราคา/ })); // a salesperson is on the quotation, so it opens folded
    expect(field("ชื่อเซลล์").value).toBe("คุณวิชัย ยอดขาย");
  });
});

// ── (d) the preview is the quotation paper ─────────────────────────────────────
describe("the preview is the quotation paper", () => {
  it("one quotation paper — single, with the title ใบเสนอราคา — stands in the preview pane", async () => {
    await openSaved();
    expect(document.querySelectorAll('[data-testid="quotation-paper"]')).toHaveLength(1);
    expect(document.getElementById("quote-preview-pane")!.contains(sheet())).toBe(true);
    expect(sheet().classList.contains("bn-single")).toBe(true);
    expect(sheet().querySelector('[data-testid="quotation-copy-original"] .bn-title')).toHaveTextContent("ใบเสนอราคา");
    expect(sheet().querySelectorAll('[data-testid="quotation-sheet"]').length).toBeGreaterThanOrEqual(1);
    // The old hand-built sheet is gone, and so is every id its pagination read.
    for (const id of ["quote-sheet", "quote-tbody", "quote-header", "quote-customer-info", "quote-table", "quote-footer", "quote-signatures"]) {
      expect(document.getElementById(id), id).toBeNull();
    }
  });

  it("nothing of the form's look is in it (no badge, no ring, none of the new button / chip classes)", async () => {
    await openSaved();
    const html = sheet().outerHTML;
    for (const marker of ["section-badge", "focus-visible", "min-h-10", "h-8", "h-7", "min-h-[38px]"]) expect(html, marker).not.toContain(marker);
  });

  it("the print stylesheet is still in the page — the page's own layout; the paper brings the rest", async () => {
    await openSaved();
    const css = Array.from(document.querySelectorAll("style")).map((s) => s.textContent ?? "").find((t) => t.includes(".quote-form"))!;
    expect(css).toContain("@media print");
    expect(css).toContain("@page { size: A4; margin: 0; }");
    expect(css).not.toContain("#quote-sheet");
  });

  it("the form has no native <select>", async () => {
    await openSaved();
    expect(document.querySelectorAll("select")).toHaveLength(0);
  });
});
