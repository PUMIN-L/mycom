/**
 * "กลับไปแก้" takes the admin to what is missing and marks it red (the owner,
 * 2026-12-15: "ถ้ากดกลับไปแก้ ให้เด้งไปที่ให้แก้ด้วย แล้วขึ้นช่องสีแดงว่าตรงไหน").
 *
 *  - the question "ยังขาดข้อมูลบางอย่าง" (a download or a print with something
 *    lacking): กลับไปแก้ closes it AND jumps to the first problem;
 *  - from then on every box that has a problem is drawn red — the red the
 *    duplicate number already wears — with a short red line under it. It is read
 *    live from `quoteProblems`, so a box goes back to normal the moment its
 *    problem is gone; all fixed, and nothing is marked any more;
 *  - the summary bar's list does the same when a problem is picked (one
 *    behaviour, not two);
 *  - what blocks a save is unchanged, and so are the dialog's texts.
 * (The pure rules are pinned in __tests__/lib/quoteChecks.test.ts.)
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
const pdfSave = vi.hoisted(() => vi.fn());
const html2canvas = vi.hoisted(() => vi.fn(async () => ({ toDataURL: () => "data:image/jpeg;base64,AA==" })));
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
const nameInput = () => screen.getByPlaceholderText("ชื่อเครื่อง / รุ่น") as HTMLInputElement;
const priceInput = () => field("ราคา/หน่วย (฿)");
const downloadButton = () => screen.getByRole("button", { name: "บันทึก + ดาวน์โหลด PDF" });
const printButton = () => screen.getByRole("button", { name: "พิมพ์ + บันทึก" });
const backToFix = () => fireEvent.click(screen.getByRole("button", { name: "กลับไปแก้" }));
const problemsButton = (n: number) => screen.getByRole("button", { name: `ยังขาด ${n} อย่าง` });

/** The red a box wears (the duplicate number's red). */
const isRed = (el: HTMLElement) => /(^|\s)!?border-red-400(\s|$)/.test(el.className) && /ring-red-300/.test(el.className);
/** The short red line under a box: it is in the box's own block. */
const redLineUnder = (el: HTMLElement) => el.parentElement!.querySelector<HTMLElement>("p.text-red-600");

async function openNew() {
  window.history.replaceState(null, "", "/quotation?new=1");
  const utils = render(<QuotationPage />);
  await waitFor(() => expect((field("เลขที่ (No.)") as HTMLInputElement).value).not.toBe(""));
  return utils;
}
/** A contact with the "ไม่มีบริษัท" tick — so that only the rest is lacking (the two names stop a download). */
function nameTheCustomer() {
  fireEvent.change(field("ชื่อผู้ติดต่อ"), { target: { value: "คุณลูกค้า" } });
  fireEvent.click(screen.getByRole("checkbox", { name: "ไม่มีบริษัท" }));
}
/** Everything a quotation needs — its หมายเหตุ too (an empty one is a problem of its own since 2026-12-19: quotationNoteHint.test.tsx). */
function fillComplete() {
  nameTheCustomer();
  fireEvent.change(nameInput(), { target: { value: "เครื่องชั่ง" } });
  fireEvent.change(priceInput(), { target: { value: "1000" } });
  fireEvent.change(field("ชื่อเซลล์"), { target: { value: "คุณวิชัย" } });
  fireEvent.change(field("หมายเหตุเพิ่มเติม"), { target: { value: "ขอบคุณครับ" } });
}
/** Press the download with something lacking and answer กลับไปแก้. */
function askAndGoBack(button: () => HTMLElement = downloadButton) {
  fireEvent.click(button());
  expect(screen.getByText("ยังขาดข้อมูลบางอย่าง")).toBeInTheDocument();
  backToFix();
}

const scrolled = vi.fn();
const realScrollIntoView = Element.prototype.scrollIntoView;

beforeEach(() => {
  window.localStorage.clear();
  nav.push.mockClear();
  nav.replace.mockClear();
  pdfSave.mockClear();
  html2canvas.mockClear();
  scrolled.mockClear();
  // jsdom has no scrollIntoView.
  Element.prototype.scrollIntoView = scrolled as unknown as typeof Element.prototype.scrollIntoView;
  installFetch();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  Element.prototype.scrollIntoView = realScrollIntoView;
  window.history.replaceState(null, "", "/");
});

// ── กลับไปแก้ ────────────────────────────────────────────────────────────────
describe("กลับไปแก้ jumps to the problem and marks it red", () => {
  it("a price of 0: the dialog closes, the price box has the cursor, is red, and says why", async () => {
    await openNew();
    fillComplete();
    fireEvent.change(priceInput(), { target: { value: "0" } });
    // Nothing is red before the admin is sent back.
    expect(isRed(priceInput())).toBe(false);
    expect(document.querySelector(".quote-form p.text-red-600")).toBeNull();

    askAndGoBack();
    expect(screen.queryByText("ยังขาดข้อมูลบางอย่าง")).toBeNull();
    expect(document.activeElement).toBe(priceInput());
    expect(scrolled).toHaveBeenCalled();
    expect(isRed(priceInput())).toBe(true);
    expect(redLineUnder(priceInput())?.textContent).toBe("ราคาเป็น 0");
    // Nothing else is red: nothing else is lacking.
    expect(document.querySelectorAll(".quote-form p.text-red-600")).toHaveLength(1);
    expect(isRed(nameInput())).toBe(false);
    // Still nothing saved, nothing downloaded.
    await new Promise((r) => setTimeout(r, 30));
    expect(posts).toHaveLength(0);
    expect(pdfSave).not.toHaveBeenCalled();
  });

  it("typing a price takes the red away at once — the mark is read live, never a stale copy", async () => {
    await openNew();
    fillComplete();
    fireEvent.change(priceInput(), { target: { value: "0" } });
    askAndGoBack();
    expect(isRed(priceInput())).toBe(true);
    fireEvent.change(priceInput(), { target: { value: "1000" } });
    expect(isRed(priceInput())).toBe(false);
    expect(redLineUnder(priceInput())).toBeNull();
    // (All was fixed, so the marking is over: typing the 0 back is not red — see "how long the red stays".)
    fireEvent.change(priceInput(), { target: { value: "0" } });
    expect(isRed(priceInput())).toBe(false);
  });

  it("several problems: the first is jumped to, every one is red, and each goes as it is fixed", async () => {
    await openNew();
    nameTheCustomer(); // lacking: the line's name, its price, the salesperson
    askAndGoBack();
    expect(document.activeElement).toBe(nameInput());
    expect(isRed(nameInput())).toBe(true);
    expect(redLineUnder(nameInput())?.textContent).toBe("ยังไม่มีชื่อ");
    expect(isRed(priceInput())).toBe(true);
    expect(redLineUnder(priceInput())?.textContent).toBe("ราคาเป็น 0");
    expect(isRed(field("ชื่อเซลล์"))).toBe(true);
    expect(redLineUnder(field("ชื่อเซลล์"))?.textContent).toBe("ยังไม่ได้ใส่ชื่อพนักงานขาย");

    fireEvent.change(nameInput(), { target: { value: "เครื่องชั่ง" } });
    expect(isRed(nameInput())).toBe(false);
    expect(redLineUnder(nameInput())).toBeNull();
    expect(isRed(priceInput())).toBe(true);
    expect(isRed(field("ชื่อเซลล์"))).toBe(true);

    fireEvent.change(field("ชื่อเซลล์"), { target: { value: "คุณวิชัย" } });
    expect(isRed(field("ชื่อเซลล์"))).toBe(false);
    expect(isRed(priceInput())).toBe(true);
  });

  it("a quantity of 0 is marked in the quantity's box", async () => {
    await openNew();
    fillComplete();
    fireEvent.change(field("จำนวน"), { target: { value: "0" } });
    askAndGoBack();
    expect(document.activeElement).toBe(field("จำนวน"));
    expect(isRed(field("จำนวน"))).toBe(true);
    expect(redLineUnder(field("จำนวน"))?.textContent).toBe("จำนวนเป็น 0");
    expect(isRed(priceInput())).toBe(false);
  });

  it("a blank number and a blank salesperson are both marked", async () => {
    await openNew();
    fillComplete();
    fireEvent.change(field("เลขที่ (No.)"), { target: { value: "" } });
    fireEvent.change(field("ชื่อเซลล์"), { target: { value: "" } });
    askAndGoBack();
    // The salesperson comes first in the order the problems are listed.
    expect(document.activeElement).toBe(field("ชื่อเซลล์"));
    expect(isRed(field("ชื่อเซลล์"))).toBe(true);
    expect(isRed(field("เลขที่ (No.)"))).toBe(true);
    expect(redLineUnder(field("เลขที่ (No.)"))?.textContent).toBe("ยังไม่มีเลขที่");

    fireEvent.change(field("เลขที่ (No.)"), { target: { value: "QT-1" } });
    expect(isRed(field("เลขที่ (No.)"))).toBe(false);
    expect(redLineUnder(field("เลขที่ (No.)"))).toBeNull();
    expect(isRed(field("ชื่อเซลล์"))).toBe(true);
  });

  it("no lines at all: the add-line area is marked, with what is missing", async () => {
    await openNew();
    fillComplete();
    fireEvent.click(screen.getByRole("button", { name: "ลบรายการ" }));
    askAndGoBack();
    expect(document.activeElement).toBe(document.getElementById("quote-add-item"));
    const note = screen.getByText("ยังไม่มีรายการสินค้า", { selector: "p" });
    expect(note.className).toContain("text-red-600");
    expect(document.getElementById("quote-section-items")!.contains(note)).toBe(true);
    // A line comes back: the mark goes.
    fireEvent.click(document.getElementById("quote-add-item")!);
    expect(screen.queryByText("ยังไม่มีรายการสินค้า", { selector: "p" })).toBeNull();
  });

  it("the print button's question works the same", async () => {
    await openNew();
    fillComplete();
    fireEvent.change(priceInput(), { target: { value: "0" } });
    askAndGoBack(printButton);
    expect(screen.queryByText("ยังขาดข้อมูลบางอย่าง")).toBeNull();
    expect(document.activeElement).toBe(priceInput());
    expect(isRed(priceInput())).toBe(true);
    expect(redLineUnder(priceInput())?.textContent).toBe("ราคาเป็น 0");
  });

  it("the dialog's other button is as before: ดาวน์โหลดต่อ downloads, and nothing is red", async () => {
    await openNew();
    fillComplete();
    fireEvent.change(priceInput(), { target: { value: "0" } });
    fireEvent.click(downloadButton());
    expect(screen.getByText("ยังขาดข้อมูลบางอย่าง")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "กลับไปแก้" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "ดาวน์โหลดต่อ" }));
    await waitFor(() => expect(pdfSave).toHaveBeenCalledTimes(1));
    expect(posts).toHaveLength(1);
    expect(isRed(priceInput())).toBe(false);
    expect(document.querySelector(".quote-form p.text-red-600")).toBeNull();
  });

  it("the dialog's texts are unchanged", async () => {
    await openNew();
    fillComplete();
    fireEvent.change(priceInput(), { target: { value: "0" } });
    fireEvent.click(downloadButton());
    const message = screen.getByText(/ใบเสนอราคานี้ยังขาด 1 อย่าง/).textContent!;
    expect(message).toContain("รายการที่ 1: ราคาเป็น 0");
    expect(message).toContain("จะดาวน์โหลดต่อเลยก็ได้ หรือกลับไปแก้ก่อน");
  });

  it("asking again after กลับไปแก้ still works, and goes back to the first problem again", async () => {
    await openNew();
    fillComplete();
    fireEvent.change(priceInput(), { target: { value: "0" } });
    askAndGoBack();
    fireEvent.change(field("ชื่อเซลล์"), { target: { value: "" } }); // a second problem, while the first stands
    expect(isRed(field("ชื่อเซลล์"))).toBe(true); // marking is on: a new lack shows red at once
    (document.activeElement as HTMLElement).blur();
    askAndGoBack();
    expect(document.activeElement).toBe(priceInput());
  });
});

// ── The summary bar's list ──────────────────────────────────────────────────
describe("the summary bar's list marks the same way", () => {
  it("picking a problem jumps to it and marks every box that lacks something", async () => {
    await openNew();
    nameTheCustomer();
    expect(isRed(priceInput())).toBe(false);
    fireEvent.click(problemsButton(4)); // the line's name and price, the salesperson — and the empty หมายเหตุ
    fireEvent.click(screen.getByRole("button", { name: "รายการที่ 1: ราคาเป็น 0" }));
    expect(document.activeElement).toBe(priceInput());
    expect(isRed(priceInput())).toBe(true);
    expect(redLineUnder(priceInput())?.textContent).toBe("ราคาเป็น 0");
    expect(isRed(nameInput())).toBe(true);
    expect(isRed(field("ชื่อเซลล์"))).toBe(true);
    // The note's box lacks something too (softly: "ไม่บังคับ") and is marked with the rest.
    expect(isRed(field("หมายเหตุเพิ่มเติม"))).toBe(true);
    expect(redLineUnder(field("หมายเหตุเพิ่มเติม"))?.textContent).toBe("ยังไม่ได้ใส่หมายเหตุ (ไม่บังคับ)");
  });

  it("the customer's names: both boxes red, with their own lines", async () => {
    await openNew();
    fireEvent.click(problemsButton(6)); // the two names, the line's name and price, the salesperson, the empty หมายเหตุ
    fireEvent.click(screen.getByRole("button", { name: "ยังไม่ได้ใส่ชื่อลูกค้า (ผู้ติดต่อ)" }));
    expect(document.activeElement).toBe(field("ชื่อผู้ติดต่อ"));
    expect(isRed(field("ชื่อผู้ติดต่อ"))).toBe(true);
    expect(redLineUnder(field("ชื่อผู้ติดต่อ"))?.textContent).toBe("ยังไม่ได้ใส่ชื่อลูกค้า (ผู้ติดต่อ)");
    expect(isRed(field("บริษัทลูกค้า"))).toBe(true);
    expect(redLineUnder(field("บริษัทลูกค้า"))?.textContent).toBe("ยังไม่ได้ใส่ชื่อบริษัทลูกค้า");
    // Typing the contact's name takes its red away; the company's stays.
    fireEvent.change(field("ชื่อผู้ติดต่อ"), { target: { value: "คุณลูกค้า" } });
    expect(isRed(field("ชื่อผู้ติดต่อ"))).toBe(false);
    expect(isRed(field("บริษัทลูกค้า"))).toBe(true);
  });

  it("nothing is red until a problem is picked (or กลับไปแก้ is pressed)", async () => {
    await openNew();
    expect(document.querySelector(".quote-form p.text-red-600")).toBeNull();
    fireEvent.click(problemsButton(6)); // only opens the list
    expect(document.querySelector(".quote-form p.text-red-600")).toBeNull();
  });
});

// ── Until everything is fixed ───────────────────────────────────────────────
describe("how long the red stays", () => {
  it("all fixed: nothing is marked any more — a problem that comes back later is not red until the admin is sent back again", async () => {
    await openNew();
    fillComplete();
    fireEvent.change(priceInput(), { target: { value: "0" } });
    askAndGoBack();
    fireEvent.change(priceInput(), { target: { value: "500" } });
    expect(document.querySelector(".quote-form p.text-red-600")).toBeNull();
    fireEvent.change(priceInput(), { target: { value: "0" } });
    expect(isRed(priceInput())).toBe(false);
    expect(document.querySelector(".quote-form p.text-red-600")).toBeNull();
    // Asked again, it is marked again.
    askAndGoBack();
    expect(isRed(priceInput())).toBe(true);
  });

  it("nothing is red on a quotation that was never marked, whatever it lacks", async () => {
    await openNew();
    expect(document.querySelector(".quote-form [class*='border-red-400']")).toBeNull();
  });
});

// ── A line or the section that is folded must not hide its problem ──────────
describe("a folded line or section still shows what is wrong in it", () => {
  it("a line folded after the marking has its header red, saying what is wrong", async () => {
    await openNew();
    fillComplete();
    fireEvent.change(priceInput(), { target: { value: "0" } });
    askAndGoBack();
    const card = screen.getByTestId("quote-item");
    expect(isRed(card)).toBe(false); // open: the boxes inside show it
    fireEvent.click(within(card).getByRole("button", { expanded: true }));
    expect(within(card).queryByPlaceholderText("0.00")).toBeNull(); // the boxes are folded away…
    expect(isRed(card)).toBe(true); // …so the card itself says it
    const header = within(card).getByRole("button", { expanded: false });
    expect(header.textContent).toContain("ราคาเป็น 0");
  });

  it("another line that is already folded when the admin is sent back: its header is red", async () => {
    await openNew();
    fillComplete();
    fireEvent.click(screen.getByRole("button", { name: "ทำสำเนารายการ" }));
    const cards = () => screen.getAllByTestId("quote-item");
    // Line 2 (the copy) loses its price, and is folded.
    fireEvent.change(document.querySelectorAll<HTMLInputElement>('.quote-form input[placeholder="0.00"]')[1], { target: { value: "0" } });
    fireEvent.click(within(cards()[1]).getByRole("button", { expanded: true }));
    // Line 1 loses its name: that is the FIRST problem, so the jump goes there, and line 2 stays folded.
    fireEvent.change(screen.getAllByPlaceholderText("ชื่อเครื่อง / รุ่น")[0], { target: { value: "" } });
    askAndGoBack();
    expect(document.activeElement).toBe(screen.getAllByPlaceholderText("ชื่อเครื่อง / รุ่น")[0]);
    expect(isRed(cards()[1])).toBe(true);
    expect(within(cards()[1]).getByRole("button", { expanded: false }).textContent).toContain("ราคาเป็น 0");
    expect(isRed(cards()[0])).toBe(false);
  });

  it("the folded salesperson section says so in its heading — and the jump unfolds it", async () => {
    await openNew();
    fillComplete();
    fireEvent.change(field("ชื่อเซลล์"), { target: { value: "" } });
    askAndGoBack();
    // The jump opened it (the first problem is the salesperson).
    const toggle = screen.getByRole("button", { name: /ผู้เสนอราคา/ });
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(isRed(field("ชื่อเซลล์"))).toBe(true);
    // Folded again by hand: the section itself is red and says what is wrong.
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    const section = document.getElementById("quote-section-seller")!;
    expect(isRed(section)).toBe(true);
    expect(within(section).getByText("ยังไม่ได้ใส่ชื่อพนักงานขาย").className).toContain("text-red-600");
    // Fixed: it goes.
    fireEvent.click(toggle);
    fireEvent.change(field("ชื่อเซลล์"), { target: { value: "คุณวิชัย" } });
    expect(isRed(section)).toBe(false);
  });
});
