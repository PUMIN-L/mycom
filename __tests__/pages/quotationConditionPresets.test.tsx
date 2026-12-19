/**
 * Ready-made conditions on the quotation builder: a row of chips above the
 * condition cards — the three ready-made texts plus the conditions of quotations
 * this admin saved from this browser — each a click away from being added.
 * A NEW quotation starts with no condition (and, on its paper, no bullet: the หมายเหตุ block it
 * shows while being made is only the editor's hint for an empty note — quotationNoteHint.test.tsx);
 * an old saved one with no `conditions` list at all still opens with the three.
 * (The rules for what is remembered and offered: __tests__/lib/conditionPresets.test.ts.)
 */
import { render, screen, fireEvent, waitFor, cleanup, act } from "@testing-library/react";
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
import { DRAFTS_STORAGE_KEY } from "@/app/quotation/quoteDraft";

// ── Fixtures ────────────────────────────────────────────────────────────────
const PAYMENT = { label: "เงื่อนไขชำระเงิน", value: "ชำระเงิน 100% ก่อนส่งมอบสินค้า" };
const DELIVERY = { label: "กำหนดส่งมอบ", value: "30-45 วัน หลังยืนยันการสั่งซื้อ" };
const WARRANTY = { label: "การรับประกัน", value: "รับประกันสินค้า 1 ปี" };
const INSTALL = { label: "ติดตั้ง", value: "ติดตั้งฟรีในกรุงเทพฯ และปริมณฑล" };
const KEY = "quotation-condition-history-v1";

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

type Answer = { ok: boolean; status: number; json: () => Promise<unknown> };
let posts: { body: { id: string; docNo: string; data: { conditions: { label: string; value: string }[] } } }[] = [];
let postStatus = 200;
/** What GET /api/quotations/q1 answers: a test may swap in an older shape of the record. */
let savedRecord: { id: string; docNo: string; data: Record<string, unknown> } = SAVED;

function installFetch() {
  posts = [];
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit): Promise<Answer> => {
    const url = String(input);
    const json = (body: unknown, status = 200): Answer => ({ ok: status < 400, status, json: async () => body });
    if (url === "/api/quotations" && init?.method === "POST") {
      posts.push({ body: JSON.parse(String(init.body)) });
      return json(postStatus < 400 ? { ok: true } : { error: "boom" }, postStatus);
    }
    if (url === "/api/quotations/company-defaults") return json({});
    if (url === "/api/quotations/q1") return json(savedRecord);
    if (url === "/api/product-specs") return json({ data: [] });
    return json([]);
  }));
}

function visit(search: string) {
  window.history.replaceState(null, "", `/quotation${search}`);
}

/** Scoped to the FORM: the printed paper repeats some labels verbatim. */
function field(label: string): HTMLInputElement | HTMLTextAreaElement {
  const lab = Array.from(document.querySelectorAll(".quote-form label")).find((l) => l.textContent?.trim() === label);
  const el = lab?.parentElement?.querySelector("input, textarea");
  if (!el) throw new Error(`no field under ${label}`);
  return el as HTMLInputElement;
}

async function openNew() {
  visit("?new=1");
  const utils = render(<QuotationPage />);
  await waitFor(() => expect((field("เลขที่ (No.)") as HTMLInputElement).value).not.toBe(""));
  return utils;
}

const CAPTION = "เพิ่มเงื่อนไขสำเร็จรูป:";
const text = (c: { label: string; value: string }) => `${c.label}: ${c.value}`;
const THREE = [PAYMENT, DELIVERY, WARRANTY];
/** The chip for `c` (by its aria-label — the visible text may be cut short). */
const chip = (c: { label: string; value: string }) => screen.queryByRole("button", { name: `เพิ่มเงื่อนไข ${text(c)}` });
const chipCount = () =>
  screen.queryAllByRole("button").filter((b) => (b.getAttribute("aria-label") || "").startsWith("เพิ่มเงื่อนไข ")).length;
/** The condition cards in the form, as [label, value]. */
const cards = () =>
  Array.from(document.querySelectorAll<HTMLInputElement>('.quote-form input[placeholder="หัวข้อ (เช่น เงื่อนไขชำระเงิน)"]')).map((inp) => [
    inp.value,
    (inp.parentElement!.querySelector("textarea") as HTMLTextAreaElement).value,
  ]);
/** The quotation paper in the preview (it holds every text twice: its sheets and the hidden copy it measures). */
const paper = () => document.querySelector<HTMLElement>('#quote-paper [data-testid="quotation-paper"]')!;
/** หมายเหตุ on the paper's original — there when a condition or the note has something to say, and nothing else. */
const noteBlock = () => paper().querySelector<HTMLElement>('[data-testid="quotation-copy-original"] .bn-note');
/** What the printed paper lists under หมายเหตุ: the conditions, one "• label: value" a line, before the note. */
const sheetConditions = () =>
  (noteBlock()?.querySelector("p.whitespace-pre-line")?.textContent ?? "")
    .split("\n")
    .map((t) => t.trim())
    .filter((t) => t.startsWith("•"));
const stored = (owner = "") => JSON.parse(window.localStorage.getItem(owner ? `${KEY}:${owner}` : KEY) || "null");
/** The aria-labels of the chips on offer, in the order they are shown. */
const chipNames = () =>
  screen
    .queryAllByRole("button")
    .map((b) => b.getAttribute("aria-label") || "")
    .filter((n) => n.startsWith("เพิ่มเงื่อนไข "));
/** The headings of the paper's note block: ["หมายเหตุ"], or none. (There is no "เงื่อนไข" heading any more — the conditions are bullets under หมายเหตุ.) */
const sheetHeadings = () => (noteBlock() ? [noteBlock()!.querySelector("p")?.textContent?.trim() ?? ""] : []);
/** The block is the editor's hint for an EMPTY หมายเหตุ (drawn while the quotation is being made, never printed) — not a note with something in it. */
const noteBlockIsOnlyTheHint = () => noteBlock()?.getAttribute("data-testid") === "quotation-note-hint" && noteBlock()!.classList.contains("print:hidden");

/** A new quotation that starts with no condition, then the three ready-made texts
 *  added the way a salesperson does — one click on each chip. For the tests that
 *  are about what happens to conditions on the quotation, not about how it starts. */
async function openNewWithThree() {
  const utils = await openNew();
  for (const d of THREE) fireEvent.click(chip(d)!);
  expect(cards()).toHaveLength(3);
  return utils;
}

/** Types `c` into the condition card at `index`. */
function typeCondition(index: number, c: { label: string; value: string }) {
  const inputs = document.querySelectorAll<HTMLInputElement>('.quote-form input[placeholder="หัวข้อ (เช่น เงื่อนไขชำระเงิน)"]');
  fireEvent.change(inputs[index], { target: { value: c.label } });
  fireEvent.change(inputs[index].parentElement!.querySelector("textarea")!, { target: { value: c.value } });
}
/** A quotation is saved only with the customer's name and the company's (or the
 *  "ไม่มีบริษัท" tick): these tests are about the conditions, so what is missing is filled first. */
function nameTheCustomer() {
  const contact = field("ชื่อผู้ติดต่อ");
  if (contact.value === "") fireEvent.change(contact, { target: { value: "คุณลูกค้า" } });
  const tick = screen.getByRole("checkbox", { name: "ไม่มีบริษัท" }) as HTMLInputElement;
  if (field("บริษัทลูกค้า").value === "" && !tick.checked) fireEvent.click(tick);
}
async function save() {
  const before = posts.length;
  nameTheCustomer();
  fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
  await waitFor(() => expect(posts.length).toBe(before + 1));
}

beforeEach(() => {
  window.localStorage.clear();
  postStatus = 200;
  savedRecord = SAVED;
  auth.isLoggedIn = true;
  auth.isLoading = false;
  auth.user = null;
  nav.push.mockClear();
  nav.replace.mockClear();
  pdfSave.mockClear();
  installFetch();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

describe("a new quotation starts with no condition", () => {
  it("has no condition card, and the paper says nothing about conditions — no bullet; its หมายเหตุ is only the editor's hint for an empty one", async () => {
    await openNew();
    expect(cards()).toHaveLength(0);
    expect(document.querySelectorAll("#quote-conditions .rounded-xl.bg-gray-50")).toHaveLength(0);
    expect(sheetConditions()).toEqual([]);
    expect(sheetHeadings()).toEqual(["หมายเหตุ"]);
    expect(noteBlockIsOnlyTheHint()).toBe(true);
    expect(paper().textContent).not.toContain("เงื่อนไข");
    // The area itself is still there, with "เพิ่มเงื่อนไข" to write one.
    expect(document.getElementById("quote-conditions")).not.toBeNull();
    expect(screen.getByRole("button", { name: "เพิ่มเงื่อนไข" })).toBeInTheDocument();
  });

  it("has no คืนค่าเริ่มต้น button — there is no default set to go back to", async () => {
    await openNew();
    expect(screen.queryByRole("button", { name: /คืนค่าเริ่มต้น/ })).toBeNull();
    expect(screen.queryByText(/คืนค่าเริ่มต้น/)).toBeNull();
  });

  it("still offers the three ready-made texts as chips — first, in this order", async () => {
    await openNew();
    expect(screen.getByText(CAPTION)).toBeInTheDocument();
    expect(chipNames()).toEqual(THREE.map((d) => `เพิ่มเงื่อนไข ${text(d)}`));
    expect(chip(PAYMENT)).toHaveAttribute("title", text(PAYMENT));
  });

  it("a click on a chip adds ONE condition: one card, and the paper gets หมายเหตุ with the bullet", async () => {
    await openNew();
    fireEvent.click(chip(PAYMENT)!);
    expect(cards()).toEqual([[PAYMENT.label, PAYMENT.value]]);
    expect(sheetHeadings()).toEqual(["หมายเหตุ"]);
    expect(noteBlockIsOnlyTheHint()).toBe(false); // a real หมายเหตุ now, with the bullet
    expect(sheetConditions()).toEqual([`• ${text(PAYMENT)}`]);
    // It is on the quotation now, so it is off the offer; the other two stay, in order.
    expect(chipNames()).toEqual([DELIVERY, WARRANTY].map((d) => `เพิ่มเงื่อนไข ${text(d)}`));
    expect(screen.getByTestId("quote-status").textContent).toBe("ยังไม่ได้บันทึก");
  });

  it("taking its only condition away takes its bullet off the paper again: หมายเหตุ is only the editor's hint once more", async () => {
    await openNew();
    fireEvent.click(chip(WARRANTY)!);
    expect(sheetHeadings()).toEqual(["หมายเหตุ"]);
    expect(noteBlockIsOnlyTheHint()).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: `ลบเงื่อนไข ${WARRANTY.label}` }));
    expect(cards()).toHaveLength(0);
    expect(sheetConditions()).toEqual([]);
    expect(noteBlockIsOnlyTheHint()).toBe(true);
    expect(paper().textContent).not.toContain("เงื่อนไข");
  });

  it("a blank card added by hand prints nothing either (no bare heading, no bullet — only the editor's hint)", async () => {
    await openNew();
    fireEvent.click(screen.getByRole("button", { name: "เพิ่มเงื่อนไข" }));
    expect(cards()).toEqual([["", ""]]);
    expect(sheetConditions()).toEqual([]);
    expect(noteBlockIsOnlyTheHint()).toBe(true);
  });

  it("an untouched new quotation is still a new, unsaved-free one: no draft, status ใบใหม่", async () => {
    await openNew();
    await new Promise((r) => setTimeout(r, 700));
    expect(screen.getByTestId("quote-status").textContent).toBe("ใบใหม่");
    expect(JSON.parse(window.localStorage.getItem(DRAFTS_STORAGE_KEY) || "{}")).toEqual({});
  });
});

describe("a saved quotation keeps the conditions it was saved with", () => {
  /** A record exactly as an old save left it: the `conditions` key is not there at all. */
  const withoutTheKey = () => {
    const data: Record<string, unknown> = { ...SAVED.data };
    delete data.conditions;
    return { ...SAVED, data };
  };

  it.each([
    ["no `conditions` key at all", () => withoutTheKey()],
    ["`conditions` undefined", () => ({ ...SAVED, data: { ...SAVED.data, conditions: undefined } })],
  ])("an old one with %s still opens with the three ready-made conditions", async (_name, make) => {
    savedRecord = make();
    visit("?id=q1");
    render(<QuotationPage />);
    await waitFor(() => expect(document.body.textContent).toContain("QT031126-30"));
    expect(cards()).toEqual(THREE.map((d) => [d.label, d.value]));
    expect(sheetHeadings()).toEqual(["หมายเหตุ"]);
    expect(sheetConditions()).toEqual(THREE.map((d) => `• ${text(d)}`));
    // Nothing is left to offer; and a quotation nobody touched is not "unsaved".
    expect(chipCount()).toBe(0);
    expect(screen.getByTestId("quote-status").textContent).toBe("บันทึกแล้ว");
  });

  it("an old one with no list but the old payment / delivery / warranty fields is read the way it always was", async () => {
    const data: Record<string, unknown> = { ...SAVED.data, paymentTerms: "เครดิต 30 วัน" };
    delete data.conditions;
    savedRecord = { ...SAVED, data };
    visit("?id=q1&view=1");
    render(<QuotationPage />);
    await waitFor(() => expect(document.body.textContent).toContain("QT031126-30"));
    // The three ready-made texts, as before (the old field was never read here).
    expect(sheetConditions()).toEqual(THREE.map((d) => `• ${text(d)}`));
  });

  it("one saved with `conditions: []` opens with none", async () => {
    savedRecord = { ...SAVED, data: { ...SAVED.data, conditions: [] } };
    visit("?id=q1");
    render(<QuotationPage />);
    await waitFor(() => expect(document.body.textContent).toContain("QT031126-30"));
    expect(cards()).toHaveLength(0);
    expect(sheetConditions()).toEqual([]);
    expect(chipNames()).toEqual(THREE.map((d) => `เพิ่มเงื่อนไข ${text(d)}`));
  });

  it("one saved with its own conditions opens with exactly those", async () => {
    savedRecord = { ...SAVED, data: { ...SAVED.data, conditions: [{ id: "k1", ...INSTALL }] } };
    visit("?id=q1");
    render(<QuotationPage />);
    await waitFor(() => expect(document.body.textContent).toContain("QT031126-30"));
    expect(cards()).toEqual([[INSTALL.label, INSTALL.value]]);
    expect(sheetConditions()).toEqual([`• ${text(INSTALL)}`]);
  });
});

describe("the ready-made conditions row", () => {
  it("deleting a ready-made one offers it as a chip, and a click brings it back", async () => {
    await openNewWithThree();
    fireEvent.click(screen.getByRole("button", { name: `ลบเงื่อนไข ${DELIVERY.label}` }));
    expect(cards()).toHaveLength(2);
    expect(sheetConditions()).toHaveLength(2);

    expect(screen.getByText(CAPTION)).toBeInTheDocument();
    const c = chip(DELIVERY)!;
    expect(c).toBeInTheDocument();
    expect(chipCount()).toBe(1);
    expect(c.textContent).toContain(text(DELIVERY));
    expect(c).toHaveAttribute("title", text(DELIVERY));
    expect(c).toHaveAttribute("type", "button");

    fireEvent.click(c);
    expect(cards()).toHaveLength(3);
    expect(cards()[2]).toEqual([DELIVERY.label, DELIVERY.value]);
    expect(sheetConditions()).toHaveLength(3);
    expect(sheetConditions()).toContain(`• ${text(DELIVERY)}`);
    // It is on the quotation now, so it is no longer on offer.
    expect(chip(DELIVERY)).toBeNull();
    expect(screen.queryByText(CAPTION)).toBeNull();
  });

  it("adding a chip is an edit: the quotation turns unsaved, and the new card is a plain editable one", async () => {
    await openNewWithThree();
    fireEvent.click(screen.getByRole("button", { name: `ลบเงื่อนไข ${WARRANTY.label}` }));
    fireEvent.click(chip(WARRANTY)!);
    expect(screen.getByTestId("quote-status").textContent).toBe("ยังไม่ได้บันทึก");
    typeCondition(2, { label: "การรับประกัน", value: "รับประกัน 2 ปี" });
    expect(cards()[2]).toEqual(["การรับประกัน", "รับประกัน 2 ปี"]);
    // The default is on offer again, since the card now says something else.
    expect(chip(WARRANTY)).not.toBeNull();
  });

  it("every chip has a name the screen reader can say and a title with the whole text", async () => {
    visit("?id=q1");
    render(<QuotationPage />);
    await waitFor(() => expect(document.body.textContent).toContain("QT031126-30"));
    // A saved quotation with no conditions: all three defaults are on offer, in order.
    expect(chipCount()).toBe(3);
    const names = screen
      .getAllByRole("button")
      .map((b) => b.getAttribute("aria-label") || "")
      .filter((n) => n.startsWith("เพิ่มเงื่อนไข "));
    expect(names).toEqual([PAYMENT, DELIVERY, WARRANTY].map((d) => `เพิ่มเงื่อนไข ${text(d)}`));
    expect(chip(PAYMENT)).toHaveAttribute("title", text(PAYMENT));
  });

  it("a long condition is cut to one line on the chip (full text in the title)", async () => {
    const long = { label: "หมายเหตุ", value: "ราคานี้ยังไม่รวมค่าขนส่งและค่าติดตั้ง ".repeat(8).trim() };
    window.localStorage.setItem(KEY, JSON.stringify([long]));
    await openNew();
    const c = chip(long)!;
    expect(c).toHaveAttribute("title", text(long));
    expect(c.className).toMatch(/max-w-/);
    expect(c.querySelector(".truncate") || c.classList.contains("truncate")).toBeTruthy();
  });
});

describe("what is remembered", () => {
  it("after a save, a new quotation offers the conditions that were saved — after the three ready-made ones", async () => {
    const first = await openNewWithThree();
    typeCondition(0, INSTALL);
    await save();
    // Only what was written: the two defaults left on the quotation are not kept.
    expect(stored()).toEqual([INSTALL]);
    first.unmount();

    await openNew();
    // The new quotation holds nothing; the three ready-made texts are on offer, then the saved custom one.
    expect(cards()).toHaveLength(0);
    expect(screen.getByText(CAPTION)).toBeInTheDocument();
    expect(chipNames()).toEqual([...THREE, INSTALL].map((d) => `เพิ่มเงื่อนไข ${text(d)}`));
    fireEvent.click(chip(INSTALL)!);
    expect(cards()).toEqual([[INSTALL.label, INSTALL.value]]);
    expect(sheetConditions()).toEqual([`• ${text(INSTALL)}`]);
    expect(chip(INSTALL)).toBeNull();
    expect(chipCount()).toBe(3);
  });

  it("the chips update at once after a save — no reload needed", async () => {
    await openNewWithThree();
    typeCondition(0, INSTALL);
    expect(chip(INSTALL)).toBeNull(); // typed, not saved: nothing remembered yet
    await save();
    // Take the saved condition off the quotation: it is on offer straight away.
    fireEvent.click(screen.getByRole("button", { name: `ลบเงื่อนไข ${INSTALL.label}` }));
    expect(chip(INSTALL)).not.toBeNull();
  });

  it("is written only from what was saved: a half-typed or blank condition is skipped, text is trimmed", async () => {
    await openNewWithThree();
    typeCondition(0, { label: "  ติดตั้ง ", value: " ฟรี \n" });
    typeCondition(1, { label: "มีแต่หัวข้อ", value: "" });
    typeCondition(2, { label: "", value: "" });
    await save();
    expect(stored()).toEqual([{ label: "ติดตั้ง", value: "ฟรี" }]);
  });

  it("the three defaults are never kept: the defaults plus one written condition store exactly that one", async () => {
    await openNewWithThree();
    fireEvent.click(screen.getByRole("button", { name: "เพิ่มเงื่อนไข" }));
    expect(cards()).toHaveLength(4);
    typeCondition(3, INSTALL);
    await save();
    expect(stored()).toEqual([INSTALL]);
    expect(stored()).toHaveLength(1);
  });

  it("saving only the defaults remembers nothing — and writes nothing", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    try {
      await openNewWithThree();
      await save();
      expect(window.localStorage.getItem(KEY)).toBeNull();
      expect(setItem.mock.calls.some(([k]) => String(k).startsWith(KEY))).toBe(false);
      // A default with stray spaces is still the default.
      typeCondition(1, { label: ` ${DELIVERY.label} `, value: `${DELIVERY.value}\n` });
      await save();
      expect(window.localStorage.getItem(KEY)).toBeNull();
      expect(setItem.mock.calls.some(([k]) => String(k).startsWith(KEY))).toBe(false);
    } finally {
      setItem.mockRestore();
    }
  });

  it("saving again with what is already remembered writes nothing new", async () => {
    await openNewWithThree();
    typeCondition(0, INSTALL);
    await save();
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    try {
      fireEvent.change(field("ชื่อผู้ติดต่อ"), { target: { value: "คุณลูกค้า" } });
      await save();
      expect(stored()).toEqual([INSTALL]);
      expect(setItem.mock.calls.some(([k]) => String(k).startsWith(KEY))).toBe(false);
    } finally {
      setItem.mockRestore();
    }
  });

  it("a default whose value was edited is remembered — it is not the default any more", async () => {
    await openNewWithThree();
    typeCondition(2, { label: WARRANTY.label, value: "รับประกันสินค้า 2 ปี" });
    await save();
    expect(stored()).toEqual([{ label: WARRANTY.label, value: "รับประกันสินค้า 2 ปี" }]);
    // The original default is on offer on this quotation (it was edited away) —
    // and the edited one is not offered while it is on the quotation.
    expect(chip(WARRANTY)).not.toBeNull();
    expect(chip({ label: WARRANTY.label, value: "รับประกันสินค้า 2 ปี" })).toBeNull();
  });

  it("a newer save moves its conditions to the front, without repeats", async () => {
    window.localStorage.setItem(KEY, JSON.stringify([{ label: "เก่า", value: "x" }, INSTALL]));
    await openNewWithThree();
    typeCondition(0, INSTALL);
    await save();
    expect(stored()).toEqual([INSTALL, { label: "เก่า", value: "x" }]);
  });

  it("a save made in another tab shows up here without a reload, and is not overwritten by this tab's save", async () => {
    await openNewWithThree();
    expect(chip(INSTALL)).toBeNull();
    window.localStorage.setItem(KEY, JSON.stringify([INSTALL]));
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key: KEY }));
    });
    expect(chip(INSTALL)).not.toBeNull();

    // This tab never saw the next one (no event): its own save still builds on what is stored.
    const other = { label: "ราคา", value: "ยืนราคา 15 วัน" };
    window.localStorage.setItem(KEY, JSON.stringify([other, INSTALL]));
    typeCondition(0, { label: "การจัดส่ง", value: "ส่งฟรีทั่วประเทศ" });
    await save();
    expect(stored()).toEqual([{ label: "การจัดส่ง", value: "ส่งฟรีทั่วประเทศ" }, other, INSTALL]);
  });

  it("บันทึก + ดาวน์โหลด PDF remembers them too", async () => {
    await openNewWithThree();
    nameTheCustomer();
    fireEvent.change(screen.getByPlaceholderText("ชื่อเครื่อง / รุ่น"), { target: { value: "เครื่องชั่ง" } });
    fireEvent.change(field("ราคา/หน่วย (฿)"), { target: { value: "1000" } });
    fireEvent.change(field("ชื่อเซลล์"), { target: { value: "คุณวิชัย" } });
    typeCondition(0, INSTALL);
    fireEvent.click(screen.getByRole("button", { name: "บันทึก + ดาวน์โหลด PDF" }));
    await waitFor(() => expect(pdfSave).toHaveBeenCalledTimes(1));
    expect(stored()?.[0]).toEqual(INSTALL);
  });

  it("a failed save remembers nothing", async () => {
    postStatus = 500;
    const first = await openNewWithThree();
    typeCondition(0, INSTALL);
    nameTheCustomer();
    fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
    expect(await screen.findByText(/บันทึกไม่สำเร็จ/)).toBeInTheDocument();
    expect(window.localStorage.getItem(KEY)).toBeNull();
    first.unmount();

    postStatus = 200;
    await openNew();
    expect(chip(INSTALL)).toBeNull();
    // Only the three ready-made texts are on offer — nothing was remembered.
    expect(chipNames()).toEqual(THREE.map((d) => `เพิ่มเงื่อนไข ${text(d)}`));
  });

  it("the paper that is printed lists the conditions as bullets under หมายเหตุ", async () => {
    window.localStorage.setItem(KEY, JSON.stringify([INSTALL]));
    await openNewWithThree();
    expect(sheetConditions()).toEqual([`• ${text(PAYMENT)}`, `• ${text(DELIVERY)}`, `• ${text(WARRANTY)}`]);
    expect(paper().textContent).not.toContain(CAPTION);
    expect(paper().textContent).not.toContain(text(INSTALL)); // on offer is not on the quotation
  });
});

describe("whose history it is", () => {
  it("is per signed-in user: another admin on the same browser sees none of it", async () => {
    auth.user = { userId: "u1", username: "a" };
    const first = await openNewWithThree();
    typeCondition(0, INSTALL);
    await save();
    expect(stored("u1")?.[0]).toEqual(INSTALL);
    expect(window.localStorage.getItem(KEY)).toBeNull();
    first.unmount();

    auth.user = { userId: "u2", username: "b" };
    const second = await openNew();
    expect(chip(INSTALL)).toBeNull();
    expect(chipNames()).toEqual(THREE.map((d) => `เพิ่มเงื่อนไข ${text(d)}`)); // only the three ready-made ones
    second.unmount();

    auth.user = { userId: "u1", username: "a" };
    await openNew();
    expect(chip(INSTALL)).not.toBeNull();
  });

  it("another admin's own save does not touch it", async () => {
    window.localStorage.setItem(`${KEY}:u1`, JSON.stringify([INSTALL]));
    auth.user = { userId: "u2", username: "b" };
    await openNewWithThree();
    typeCondition(0, { label: "ราคา", value: "ยืนราคา 15 วัน" });
    await save();
    expect(stored("u1")).toEqual([INSTALL]);
    expect(stored("u2")?.[0]).toEqual({ label: "ราคา", value: "ยืนราคา 15 วัน" });
  });
});

describe("storage that cannot be trusted", () => {
  it.each([
    ["is not JSON", "{not json"],
    ["is not an array", JSON.stringify({ label: "ก", value: "1" })],
    ["is the wrong kind of array", JSON.stringify([1, "x", null, { label: 3 }])],
    ["is JSON null", "null"],
  ])("a history that %s means no chips of its own and no crash — and the next save replaces it", async (_name, raw) => {
    window.localStorage.setItem(KEY, raw);
    await openNew();
    // Only the three ready-made texts are on offer; nothing came from the bad history.
    expect(chipNames()).toEqual(THREE.map((d) => `เพิ่มเงื่อนไข ${text(d)}`));
    expect(cards()).toHaveLength(0);
    for (const d of THREE) fireEvent.click(chip(d)!);
    expect(cards()).toHaveLength(3);
    expect(chipCount()).toBe(0);

    typeCondition(0, INSTALL);
    await save();
    expect(stored()).toEqual([INSTALL]);
  });

  it("a browser that refuses to read or write the history still saves and still shows the defaults", async () => {
    // Only the history key is refused — the draft storage keeps working.
    const realGet = Storage.prototype.getItem;
    const realSet = Storage.prototype.setItem;
    const getItem = vi.spyOn(Storage.prototype, "getItem").mockImplementation(function (this: Storage, k: string) {
      if (k.startsWith(KEY)) throw new Error("blocked");
      return realGet.call(this, k);
    });
    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, k: string, v: string) {
      if (k.startsWith(KEY)) throw new Error("blocked");
      realSet.call(this, k, v);
    });
    try {
      await openNewWithThree();
      fireEvent.click(screen.getByRole("button", { name: `ลบเงื่อนไข ${PAYMENT.label}` }));
      expect(chip(PAYMENT)).not.toBeNull();
      typeCondition(0, INSTALL);
      await save();
      await waitFor(() => expect(screen.getByTestId("quote-status").textContent).toBe("บันทึกแล้ว"));
      expect(setItem.mock.calls.some(([k]) => String(k).startsWith(KEY))).toBe(true); // it did try
    } finally {
      getItem.mockRestore();
      setItem.mockRestore();
    }
  });
});
