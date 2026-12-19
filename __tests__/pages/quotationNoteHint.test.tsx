/**
 * "หมายเหตุ" is on the quotation paper from the start, while it is being made (the owner, 2026-12-19):
 *
 *   "ในใบเสนอราคาให้มีคำว่า หมายเหตุขึ้นไว้ก่อนด้วย ให้คลิ๊กกดไปใส่ได้ แต่ถ้าไม่ใส่ให้ขึ้นเตื่อนแต่ไม่บังคับต้องใส่
 *    และถ้าไม่ใส่ตอนเซฟก็ไม่ต้องมีในไฟล์ pdf"
 *
 *  - editing, with no condition that has text and a blank note: the paper draws หมายเหตุ with ONE muted line under it
 *    ("กดเพื่อใส่หมายเหตุ …"); a click on it takes the admin to the note's box (#quote-note), focused;
 *  - a note, or a condition with text, replaces it (a blank condition card does not) — and clearing brings it back;
 *  - it never goes OUT: not in the print (window.print), not in the image PDF, not when a saved quotation is only viewed — and it is
 *    back on screen afterwards, also when the PDF fails; the sheets are cut without it (the measuring copy too);
 *  - nothing of it is ever saved (`note` stays "");
 *  - the empty block is a warning, never an obstacle: the summary bar lists it (its entry goes to the note's box), the question before a
 *    print / PDF names it (and going on works), the plain save asks nothing, and the red mark goes as soon as something is typed.
 *
 * `paperToPdf` and `measureBillingPaper` are mocked: what is pinned is what the paper LOOKED LIKE at the moment each was called.
 */
import { render, screen, fireEvent, waitFor, cleanup, within } from "@testing-library/react";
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

/** What the paper looked like at one moment: whether a real sheet has the hint block, and the text of the real note block and of the measuring copy's. */
interface Seen {
  /** The hint block (`quotation-note-hint`) is on a real sheet. */
  hint: boolean;
  /** The text of the real sheets' `.bn-note`, or null when there is none. */
  noteText: string | null;
  /** The text of the measuring copy's `[data-bn-note]`, or null when there is none. */
  measuringNote: string | null;
}
function seenOn(paper: ParentNode): Seen {
  return {
    hint: paper.querySelector('[data-testid="quotation-copy-original"] [data-testid="quotation-note-hint"]') !== null,
    noteText: paper.querySelector('[data-testid="quotation-copy-original"] .bn-note')?.textContent ?? null,
    measuringNote: paper.querySelector('[data-testid="quotation-measurer"] [data-bn-note]')?.textContent ?? null,
  };
}
const pdf = vi.hoisted(() => ({ save: vi.fn(), seen: [] as unknown[], fail: false }));
vi.mock("@/app/quotation/paperPdf", () => ({
  paperToPdf: async (paper: HTMLElement) => {
    pdf.seen.push(seenOn(paper));
    if (pdf.fail) throw new Error("the PDF could not be made");
    return { save: pdf.save };
  },
}));
vi.mock("@/app/accounting/billing-notes/measureBillingPaper", () => ({ measureBillingPaper: () => null }));

import QuotationPage from "@/app/quotation/page";

const HINT_LINE = "กดเพื่อใส่หมายเหตุ (ไม่ใส่ก็ได้ จะไม่ขึ้นในใบที่พิมพ์)";
const FORM_HINT = "ไม่ใส่ก็ได้ ถ้าไม่มีทั้งเงื่อนไขและหมายเหตุ หัวข้อนี้จะไม่ขึ้นในใบที่พิมพ์";
const NOTE_PROBLEM = "ยังไม่ได้ใส่หมายเหตุ (ไม่บังคับ)";

// ── Fixtures ────────────────────────────────────────────────────────────────
const LINE = { id: "i1", name: "เครื่องชั่ง", description: "", imageUrl: "", imageUploaded: false, qty: 1, unit: "เครื่อง", unitPrice: 1000 };
/** A saved quotation with nothing missing but its note (it has none, and no conditions). */
const SAVED = {
  id: "qsaved",
  docNo: "QT191226-7",
  data: {
    docNo: "QT191226-7", docDate: "2026-12-19", validDays: 30,
    sellerName: "คุณสมศรี", sellerPhone: "", sellerEmail: "",
    companyPhone: "", companyEmail: "", companyTaxId: "",
    customerContact: "คุณลูกค้า", customerCompany: "บริษัท ทดสอบ", customerAddress: "", customerPhone: "", customerEmail: "",
    items: [LINE],
    discount: 0, discountType: "amount", vatEnabled: true, conditions: [], note: "",
  },
};

interface Posted {
  id: string;
  docNo: string;
  data: { note: string; conditions: { label: string; value: string }[] };
}
let posts: Posted[] = [];
function installFetch() {
  posts = [];
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const json = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body });
    if (url === "/api/quotations" && init?.method === "POST") {
      posts.push(JSON.parse(String(init.body)));
      return json({ ok: true });
    }
    if (url === "/api/quotations/qsaved") return json(SAVED);
    if (url === "/api/quotations/company-defaults") return json({ error: "x" }, 500);
    if (url === "/api/product-specs") return json({ data: [] });
    return json([]);
  }));
}

// ── Reading the page ────────────────────────────────────────────────────────
/** Scoped to the FORM: the printed paper repeats some labels verbatim. */
function field(label: string): HTMLInputElement | HTMLTextAreaElement {
  const lab = Array.from(document.querySelectorAll(".quote-form label")).find((l) => l.textContent?.trim() === label);
  const el = lab?.parentElement?.querySelector("input, textarea");
  if (!el) throw new Error(`no field under ${label}`);
  return el as HTMLInputElement;
}
const noteBox = () => document.getElementById("quote-note") as HTMLTextAreaElement;
const sheet = () => document.querySelector<HTMLElement>('#quote-paper [data-testid="quotation-paper"]')!;
const realSheet = () => sheet().querySelector<HTMLElement>('[data-testid="quotation-copy-original"]')!;
const measuringCopy = () => sheet().querySelector<HTMLElement>('[data-testid="quotation-measurer"]')!;
const hintBlock = () => realSheet().querySelector<HTMLElement>('[data-testid="quotation-note-hint"]');
const noteBlock = () => realSheet().querySelector<HTMLElement>(".bn-note");
const nameInput = () => screen.getByPlaceholderText("ชื่อเครื่อง / รุ่น") as HTMLInputElement;
const downloadButton = () => screen.getByRole("button", { name: "บันทึก + ดาวน์โหลด PDF" });
const printButton = () => screen.getByRole("button", { name: "พิมพ์ + บันทึก" });
const saveButton = () => screen.getByRole("button", { name: "บันทึก" });
const problemsButton = (n: number) => screen.getByRole("button", { name: `ยังขาด ${n} อย่าง` });
const addConditionButton = () => screen.getByRole("button", { name: "เพิ่มเงื่อนไข" });
/** The red a box wears. */
const isRed = (el: HTMLElement) => /(^|\s)!?border-red-400(\s|$)/.test(el.className) && /ring-red-300/.test(el.className);
const redLineUnder = (el: HTMLElement) => el.parentElement!.querySelector<HTMLElement>("p.text-red-600");

async function openNew() {
  window.history.replaceState(null, "", "/quotation?new=1");
  const utils = render(<QuotationPage />);
  await waitFor(() => expect((field("เลขที่ (No.)") as HTMLInputElement).value).not.toBe(""));
  return utils;
}
async function openSaved(view: boolean) {
  window.history.replaceState(null, "", `/quotation?id=qsaved${view ? "&view=1" : ""}`);
  const utils = render(<QuotationPage />);
  await waitFor(() => expect(sheet().textContent).toContain(SAVED.docNo));
  return utils;
}
/** Everything a quotation needs — except the note. */
function fillAllButTheNote() {
  fireEvent.change(field("ชื่อผู้ติดต่อ"), { target: { value: "คุณลูกค้า" } });
  fireEvent.click(screen.getByRole("checkbox", { name: "ไม่มีบริษัท" }));
  fireEvent.change(nameInput(), { target: { value: "เครื่องชั่ง" } });
  fireEvent.change(field("ราคา/หน่วย (฿)"), { target: { value: "1000" } });
  fireEvent.change(field("ชื่อเซลล์"), { target: { value: "คุณวิชัย" } });
}
/** Press a button that asks the question ("ยังขาดข้อมูลบางอย่าง") and answer with `answer`. */
async function askAndAnswer(button: () => HTMLElement, answer: string) {
  fireEvent.click(button());
  expect(await screen.findByText("ยังขาดข้อมูลบางอย่าง")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: answer }));
}

let atPrint: Seen[] = [];
let printSpy: ReturnType<typeof vi.spyOn>;
/** What window.print() does besides noting the paper — the tests set it (fire `afterprint` as a browser does…). */
let duringPrint: () => void = () => {};
const seenByPdf = () => pdf.seen as Seen[];
const scrolled = vi.fn();
const realScrollIntoView = Element.prototype.scrollIntoView;

beforeEach(() => {
  window.localStorage.clear();
  nav.push.mockClear();
  nav.replace.mockClear();
  pdf.save.mockClear();
  pdf.seen = [];
  pdf.fail = false;
  scrolled.mockClear();
  atPrint = [];
  duringPrint = () => {};
  // jsdom has no scrollIntoView.
  Element.prototype.scrollIntoView = scrolled as unknown as typeof Element.prototype.scrollIntoView;
  printSpy = vi.spyOn(window, "print").mockImplementation(() => {
    atPrint.push(seenOn(sheet()));
    duringPrint();
  });
  installFetch();
});
afterEach(() => {
  cleanup();
  printSpy.mockRestore();
  vi.unstubAllGlobals();
  Element.prototype.scrollIntoView = realScrollIntoView;
  window.history.replaceState(null, "", "/");
});

// ── On the paper while editing ──────────────────────────────────────────────
describe("a new quotation: the paper has หมายเหตุ with a hint, from the start", () => {
  it("one block on the sheet: the label, then the muted line — and the block is not for the printer (`print:hidden`)", async () => {
    await openNew();
    const block = hintBlock();
    expect(block).not.toBeNull();
    expect(realSheet().querySelectorAll(".bn-note")).toHaveLength(1);
    expect([...block!.children].map((c) => c.textContent)).toEqual(["หมายเหตุ", HINT_LINE]);
    expect(block!.classList.contains("print:hidden")).toBe(true);
    expect((block!.children[1] as HTMLElement).className).toContain("text-gray-400");
  });

  it("the measuring copy has it too, so the sheets are cut with its room", async () => {
    await openNew();
    expect(measuringCopy().querySelectorAll("[data-bn-note]")).toHaveLength(1);
    expect(measuringCopy().querySelector("[data-bn-note]")!.textContent).toBe(`หมายเหตุ${HINT_LINE}`);
  });

  it("the block is a click-to-jump region that leads to the note's box", async () => {
    await openNew();
    expect(hintBlock()).toHaveAttribute("data-jump", "note");
  });

  it("the form's note box is #quote-note, its label points at it, and a gray line under it says what happens when it is left empty", async () => {
    await openNew();
    expect(noteBox().tagName).toBe("TEXTAREA");
    expect(screen.getByLabelText("หมายเหตุเพิ่มเติม")).toBe(noteBox());
    const hint = within(noteBox().parentElement!).getByText(FORM_HINT);
    expect(hint.tagName).toBe("P");
    expect(hint.className).toContain("text-gray-500");
    // Under the box, not above it.
    expect(noteBox().compareDocumentPosition(hint) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe("a click on the hint takes the admin to the note's box", () => {
  it("anywhere on the block — the label, the muted line, the block itself — #quote-note has the cursor", async () => {
    await openNew();
    const block = hintBlock()!;
    for (const target of [block, block.children[0], block.children[1]]) {
      (document.activeElement as HTMLElement | null)?.blur();
      scrolled.mockClear();
      fireEvent.click(target);
      expect(document.activeElement, target.textContent ?? "").toBe(noteBox());
      expect(scrolled).toHaveBeenCalled();
      expect(scrolled.mock.contexts.at(-1)).toBe(noteBox());
    }
  });

  it("the note's box is in the ส่วนลด / VAT / เงื่อนไข section", async () => {
    await openNew();
    fireEvent.click(hintBlock()!);
    expect(document.getElementById("quote-section-terms")!.contains(document.activeElement)).toBe(true);
  });

  it("clicking it makes no change to the quotation (nothing typed, nothing marked)", async () => {
    await openNew();
    fireEvent.click(hintBlock()!);
    expect(noteBox().value).toBe("");
    expect(hintBlock()).not.toBeNull();
    expect(document.querySelector(".quote-form p.text-red-600")).toBeNull();
  });
});

describe("what replaces the hint", () => {
  it("typing a note: the hint is gone, the paper's หมายเหตุ is the note; clearing the box brings the hint back", async () => {
    await openNew();
    fireEvent.change(noteBox(), { target: { value: "ส่งภายใน 7 วัน" } });
    expect(hintBlock()).toBeNull();
    expect(realSheet().textContent).not.toContain(HINT_LINE);
    expect(measuringCopy().textContent).not.toContain(HINT_LINE);
    expect([...noteBlock()!.children].map((c) => c.textContent)).toEqual(["หมายเหตุ", "ส่งภายใน 7 วัน"]);
    // …and a click on it now leads to the conditions area, as it always did.
    expect(noteBlock()).toHaveAttribute("data-jump", "conditions");
    fireEvent.change(noteBox(), { target: { value: "" } });
    expect(hintBlock()).not.toBeNull();
    expect(realSheet().textContent).toContain(HINT_LINE);
    expect(hintBlock()).toHaveAttribute("data-jump", "note");
  });

  it("a note of spaces only is blank: the hint stays", async () => {
    await openNew();
    fireEvent.change(noteBox(), { target: { value: "   " } });
    expect(hintBlock()).not.toBeNull();
    expect(realSheet().textContent).toContain(HINT_LINE);
  });

  it("a ready-made condition (it has text): the hint is gone and the paper shows the bullet", async () => {
    await openNew();
    fireEvent.click(screen.getByRole("button", { name: /^เพิ่มเงื่อนไข เงื่อนไขชำระเงิน:/ }));
    expect(hintBlock()).toBeNull();
    expect(realSheet().textContent).not.toContain(HINT_LINE);
    expect(noteBlock()!.textContent).toContain("• เงื่อนไขชำระเงิน:");
    expect(noteBlock()).toHaveAttribute("data-jump", "conditions");
  });

  it("a condition typed by hand: one box with text is enough; removing the card brings the hint back", async () => {
    await openNew();
    fireEvent.click(addConditionButton());
    const label = screen.getByPlaceholderText("หัวข้อ (เช่น เงื่อนไขชำระเงิน)");
    fireEvent.change(label, { target: { value: "การรับประกัน" } });
    expect(hintBlock()).toBeNull();
    expect(noteBlock()!.textContent).toContain("• การรับประกัน");
    fireEvent.click(screen.getByRole("button", { name: "ลบเงื่อนไข การรับประกัน" }));
    expect(hintBlock()).not.toBeNull();
  });

  it("a BLANK condition card (just added, or only spaces) does not replace it", async () => {
    await openNew();
    fireEvent.click(addConditionButton());
    expect(hintBlock()).not.toBeNull();
    fireEvent.change(screen.getByPlaceholderText("หัวข้อ (เช่น เงื่อนไขชำระเงิน)"), { target: { value: "  " } });
    fireEvent.change(screen.getByPlaceholderText("รายละเอียด"), { target: { value: " \n " } });
    expect(hintBlock()).not.toBeNull();
    expect(realSheet().textContent).toContain(HINT_LINE);
  });
});

// ── The image PDF ───────────────────────────────────────────────────────────
describe("บันทึก + ดาวน์โหลด PDF: the PDF is made WITHOUT the hint, and the hint comes back", () => {
  it("with no note: at the moment paperToPdf is called there is no หมายเหตุ at all (sheet and measuring copy) — then the hint is back on screen", async () => {
    await openNew();
    fillAllButTheNote();
    expect(hintBlock()).not.toBeNull();
    await askAndAnswer(downloadButton, "ดาวน์โหลดต่อ");
    await waitFor(() => expect(pdf.save).toHaveBeenCalledTimes(1));
    expect(seenByPdf()).toEqual([{ hint: false, noteText: null, measuringNote: null }]);
    await waitFor(() => expect(hintBlock()).not.toBeNull());
    expect(measuringCopy().querySelector("[data-bn-note]")).not.toBeNull();
  });

  it("a PDF that fails still gives the hint back (and the admin is told)", async () => {
    pdf.fail = true;
    await openNew();
    fillAllButTheNote();
    await askAndAnswer(downloadButton, "ดาวน์โหลดต่อ");
    expect(await screen.findByText(/สร้าง PDF ไม่สำเร็จ/)).toBeInTheDocument();
    expect(seenByPdf()).toEqual([{ hint: false, noteText: null, measuringNote: null }]);
    expect(pdf.save).not.toHaveBeenCalled();
    await waitFor(() => expect(hintBlock()).not.toBeNull());
  });

  it("with a note the PDF has it — and no question is asked, nothing else being lacking", async () => {
    await openNew();
    fillAllButTheNote();
    fireEvent.change(noteBox(), { target: { value: "ส่งภายใน 7 วัน" } });
    fireEvent.click(downloadButton());
    await waitFor(() => expect(pdf.save).toHaveBeenCalledTimes(1));
    expect(screen.queryByText("ยังขาดข้อมูลบางอย่าง")).toBeNull();
    expect(seenByPdf()).toHaveLength(1);
    expect(seenByPdf()[0].hint).toBe(false);
    expect(seenByPdf()[0].noteText).toBe("หมายเหตุส่งภายใน 7 วัน");
    expect(seenByPdf()[0].measuringNote).toBe("หมายเหตุส่งภายใน 7 วัน");
  });

  it("with a condition that has text the PDF has the bullet (and no question either)", async () => {
    await openNew();
    fillAllButTheNote();
    fireEvent.click(screen.getByRole("button", { name: /^เพิ่มเงื่อนไข เงื่อนไขชำระเงิน:/ }));
    fireEvent.click(downloadButton());
    await waitFor(() => expect(pdf.save).toHaveBeenCalledTimes(1));
    expect(screen.queryByText("ยังขาดข้อมูลบางอย่าง")).toBeNull();
    expect(seenByPdf()[0].noteText).toContain("• เงื่อนไขชำระเงิน:");
  });

  it("a save that does not land makes no PDF — and the hint was never taken off", async () => {
    await openNew();
    fillAllButTheNote();
    fireEvent.click(downloadButton());
    expect(await screen.findByText("ยังขาดข้อมูลบางอย่าง")).toBeInTheDocument();
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 500, json: async () => ({ error: "boom" }) })));
    fireEvent.click(screen.getByRole("button", { name: "ดาวน์โหลดต่อ" }));
    expect(await screen.findByText(/บันทึกใบเสนอราคาไม่สำเร็จ จึงยังไม่ได้สร้าง PDF/)).toBeInTheDocument();
    expect(seenByPdf()).toHaveLength(0);
    expect(hintBlock()).not.toBeNull();
  });
});

// ── The print ───────────────────────────────────────────────────────────────
describe("พิมพ์ + บันทึก: the print is made WITHOUT the hint, and the hint comes back", () => {
  it("at the moment window.print() runs there is no หมายเหตุ (sheet and measuring copy) — and it is back after `afterprint`", async () => {
    await openNew();
    fillAllButTheNote();
    duringPrint = () => window.dispatchEvent(new Event("afterprint"));
    await askAndAnswer(printButton, "พิมพ์ต่อ");
    await waitFor(() => expect(printSpy).toHaveBeenCalledTimes(1));
    expect(atPrint).toEqual([{ hint: false, noteText: null, measuringNote: null }]);
    await waitFor(() => expect(hintBlock()).not.toBeNull());
    expect(measuringCopy().querySelector("[data-bn-note]")).not.toBeNull();
  });

  it("a browser whose window.print() returns with no afterprint at all: the hint comes back all the same", async () => {
    await openNew();
    fillAllButTheNote();
    await askAndAnswer(printButton, "พิมพ์ต่อ");
    await waitFor(() => expect(printSpy).toHaveBeenCalledTimes(1));
    expect(atPrint[0].hint).toBe(false);
    expect(atPrint[0].measuringNote).toBeNull();
    await waitFor(() => expect(hintBlock()).not.toBeNull());
  });

  it("with a note the print has it", async () => {
    await openNew();
    fillAllButTheNote();
    fireEvent.change(noteBox(), { target: { value: "ส่งภายใน 7 วัน" } });
    fireEvent.click(printButton());
    await waitFor(() => expect(printSpy).toHaveBeenCalledTimes(1));
    expect(screen.queryByText("ยังขาดข้อมูลบางอย่าง")).toBeNull();
    expect(atPrint[0]).toEqual({ hint: false, noteText: "หมายเหตุส่งภายใน 7 วัน", measuringNote: "หมายเหตุส่งภายใน 7 วัน" });
  });

  it("a save that fails prints nothing — and the hint was never taken off", async () => {
    await openNew();
    fillAllButTheNote();
    fireEvent.click(printButton());
    expect(await screen.findByText("ยังขาดข้อมูลบางอย่าง")).toBeInTheDocument();
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 500, json: async () => ({ error: "boom" }) })));
    fireEvent.click(screen.getByRole("button", { name: "พิมพ์ต่อ" }));
    expect(await screen.findByText(/บันทึกใบเสนอราคาไม่สำเร็จ จึงยังไม่ได้พิมพ์/)).toBeInTheDocument();
    expect(printSpy).not.toHaveBeenCalled();
    expect(hintBlock()).not.toBeNull();
  });
});

// ── Viewing a saved quotation ───────────────────────────────────────────────
describe("a saved quotation that is only viewed has no หมายเหตุ at all when it has none", () => {
  it("no hint, no label, no click region — on the sheets and on the measuring copy", async () => {
    await openSaved(true);
    expect(hintBlock()).toBeNull();
    expect(sheet().textContent).not.toContain("หมายเหตุ");
    expect(sheet().querySelector(".bn-note")).toBeNull();
    expect(sheet().querySelector("[data-bn-note]")).toBeNull();
    expect(sheet().querySelector("[data-jump]")).toBeNull();
  });

  it("nothing is lacking there: no summary bar, no question — the print goes straight to the dialog, without the hint", async () => {
    await openSaved(true);
    expect(screen.queryByRole("button", { name: /^ยังขาด/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^พิมพ์/ }));
    expect(screen.queryByText("ยังขาดข้อมูลบางอย่าง")).toBeNull();
    expect(printSpy).toHaveBeenCalledTimes(1);
    expect(atPrint[0]).toEqual({ hint: false, noteText: null, measuringNote: null });
  });

  it("the PDF of a viewed one has none either", async () => {
    await openSaved(true);
    fireEvent.click(screen.getByRole("button", { name: /ดาวน์โหลด PDF/ }));
    await waitFor(() => expect(pdf.save).toHaveBeenCalledTimes(1));
    expect(seenByPdf()[0]).toEqual({ hint: false, noteText: null, measuringNote: null });
  });

  it("the same quotation opened for EDITING does show the hint", async () => {
    await openSaved(false);
    expect(hintBlock()).not.toBeNull();
    expect(hintBlock()).toHaveAttribute("data-jump", "note");
  });
});

// ── Nothing of it is saved ──────────────────────────────────────────────────
describe("the hint is only drawing: nothing of it is saved", () => {
  it("what is POSTed has `note: \"\"` and no hint text anywhere, and the conditions are as they were", async () => {
    await openNew();
    fillAllButTheNote();
    await askAndAnswer(downloadButton, "ดาวน์โหลดต่อ");
    await waitFor(() => expect(pdf.save).toHaveBeenCalledTimes(1));
    expect(posts).toHaveLength(1);
    expect(posts[0].data.note).toBe("");
    expect(posts[0].data.conditions).toEqual([]);
    expect(JSON.stringify(posts[0])).not.toContain("กดเพื่อใส่หมายเหตุ");
    expect(JSON.stringify(posts[0])).not.toMatch(/noteHint/);
  });

  it("the plain save is the same: `note: \"\"`", async () => {
    await openNew();
    fillAllButTheNote();
    fireEvent.click(saveButton());
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0].data.note).toBe("");
  });
});

// ── The warning ─────────────────────────────────────────────────────────────
describe("an empty หมายเหตุ is a warning, never an obstacle", () => {
  it("the summary bar lists it — last — and counts it: nothing else lacking, so ONE", async () => {
    await openNew();
    fillAllButTheNote();
    fireEvent.click(problemsButton(1));
    const list = document.getElementById("quote-problems-list")!;
    expect([...list.querySelectorAll("button")].map((b) => b.textContent)).toEqual([NOTE_PROBLEM]);
  });

  it("it comes after everything else in the bar's list", async () => {
    await openNew();
    fireEvent.click(problemsButton(6)); // the two names, the line's name and price, the salesperson — and the note
    const items = [...document.querySelectorAll("#quote-problems-list button")].map((b) => b.textContent);
    expect(items).toHaveLength(6);
    expect(items.at(-1)).toBe(NOTE_PROBLEM);
  });

  it("the bar's entry takes the admin to the note's box, marked red with a short line under it", async () => {
    await openNew();
    fillAllButTheNote();
    expect(isRed(noteBox())).toBe(false);
    fireEvent.click(problemsButton(1));
    fireEvent.click(screen.getByRole("button", { name: NOTE_PROBLEM }));
    expect(document.activeElement).toBe(noteBox());
    expect(scrolled).toHaveBeenCalled();
    expect(isRed(noteBox())).toBe(true);
    expect(redLineUnder(noteBox())?.textContent).toBe(NOTE_PROBLEM);
    expect(screen.getByTestId("problem-note")).toBeInTheDocument();
  });

  it("the red mark goes as soon as a note is typed — and the bar has nothing to list", async () => {
    await openNew();
    fillAllButTheNote();
    fireEvent.click(problemsButton(1));
    fireEvent.click(screen.getByRole("button", { name: NOTE_PROBLEM }));
    expect(isRed(noteBox())).toBe(true);
    fireEvent.change(noteBox(), { target: { value: "ส่งภายใน 7 วัน" } });
    expect(isRed(noteBox())).toBe(false);
    expect(redLineUnder(noteBox())).toBeNull();
    expect(screen.queryByTestId("problem-note")).toBeNull();
    expect(screen.queryByRole("button", { name: /^ยังขาด/ })).toBeNull();
  });

  it("…and as soon as a condition with text is added instead", async () => {
    await openNew();
    fillAllButTheNote();
    fireEvent.click(problemsButton(1));
    fireEvent.click(screen.getByRole("button", { name: NOTE_PROBLEM }));
    expect(isRed(noteBox())).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: /^เพิ่มเงื่อนไข เงื่อนไขชำระเงิน:/ }));
    expect(isRed(noteBox())).toBe(false);
    expect(screen.queryByTestId("problem-note")).toBeNull();
  });

  it("nothing is red on a box that was never marked: an empty note alone paints nothing", async () => {
    await openNew();
    fillAllButTheNote();
    expect(isRed(noteBox())).toBe(false);
    expect(screen.queryByTestId("problem-note")).toBeNull();
  });
});

describe("the question before a PDF or a print names it, and going on works", () => {
  it("the download's question lists it as the one thing lacking, in its usual words", async () => {
    await openNew();
    fillAllButTheNote();
    fireEvent.click(downloadButton());
    const message = (await screen.findByText(/ใบเสนอราคานี้ยังขาด 1 อย่าง/)).textContent!;
    expect(message).toContain(`• ${NOTE_PROBLEM}`);
    expect(message).toContain("จะดาวน์โหลดต่อเลยก็ได้ หรือกลับไปแก้ก่อน");
    // Nothing is saved or downloaded until the admin answers.
    expect(posts).toHaveLength(0);
    expect(pdf.save).not.toHaveBeenCalled();
  });

  it("the print's question names it the same way", async () => {
    await openNew();
    fillAllButTheNote();
    fireEvent.click(printButton());
    const message = (await screen.findByText(/ใบเสนอราคานี้ยังขาด 1 อย่าง/)).textContent!;
    expect(message).toContain(`• ${NOTE_PROBLEM}`);
    expect(message).toContain("จะพิมพ์ต่อเลยก็ได้ หรือกลับไปแก้ก่อน");
  });

  it("ดาวน์โหลดต่อ: it saves and makes the PDF — the empty note held nothing back", async () => {
    await openNew();
    fillAllButTheNote();
    await askAndAnswer(downloadButton, "ดาวน์โหลดต่อ");
    await waitFor(() => expect(pdf.save).toHaveBeenCalledTimes(1));
    expect(posts).toHaveLength(1);
  });

  it("พิมพ์ต่อ: it saves and opens the print dialog", async () => {
    await openNew();
    fillAllButTheNote();
    await askAndAnswer(printButton, "พิมพ์ต่อ");
    await waitFor(() => expect(printSpy).toHaveBeenCalledTimes(1));
    expect(posts).toHaveLength(1);
  });

  it("กลับไปแก้: nothing is saved, and the cursor is in the note's box, red", async () => {
    await openNew();
    fillAllButTheNote();
    await askAndAnswer(downloadButton, "กลับไปแก้");
    expect(screen.queryByText("ยังขาดข้อมูลบางอย่าง")).toBeNull();
    expect(document.activeElement).toBe(noteBox());
    expect(isRed(noteBox())).toBe(true);
    expect(redLineUnder(noteBox())?.textContent).toBe(NOTE_PROBLEM);
    await new Promise((r) => setTimeout(r, 30));
    expect(posts).toHaveLength(0);
    expect(pdf.save).not.toHaveBeenCalled();
  });

  it("with something else lacking too, the note comes last in the question", async () => {
    await openNew();
    fillAllButTheNote();
    fireEvent.change(field("ราคา/หน่วย (฿)"), { target: { value: "0" } });
    fireEvent.click(downloadButton());
    const message = (await screen.findByText(/ใบเสนอราคานี้ยังขาด 2 อย่าง/)).textContent!;
    expect(message.indexOf("รายการที่ 1: ราคาเป็น 0")).toBeGreaterThan(-1);
    expect(message.indexOf(NOTE_PROBLEM)).toBeGreaterThan(message.indexOf("รายการที่ 1: ราคาเป็น 0"));
  });
});

describe("the plain save asks nothing", () => {
  it("บันทึก with an empty note: saved at once, no question", async () => {
    await openNew();
    fillAllButTheNote();
    fireEvent.click(saveButton());
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(screen.queryByText("ยังขาดข้อมูลบางอย่าง")).toBeNull();
    expect(pdf.save).not.toHaveBeenCalled();
    expect(printSpy).not.toHaveBeenCalled();
  });
});
