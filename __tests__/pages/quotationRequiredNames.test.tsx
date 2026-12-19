/**
 * A quotation needs BOTH the customer's name and the company's name before it is
 * saved, printed or downloaded (the owner, 2026-12-10: "ถ้าลืมกรอกให้เด้งเตือนไปให้กรอกให้ครบก่อนเซฟหรือปริ๊น").
 *
 *  - with either name blank NOTHING is saved, printed or downloaded: a pop-up
 *    (PartyRequiredDialog) says what is missing and takes the admin to it. There
 *    is no "go on anyway". It replaces "บันทึก is never held back" for these two
 *    names ONLY — a price of 0 or no salesperson still only asks;
 *  - a tick "ไม่มีบริษัท" (an OPTIONAL `noCompany` key on the document, `true` or
 *    absent — never `false`) for a person with no company: then only the contact's
 *    name is required;
 *  - a saved quotation opened view-only prints and downloads as before; the
 *    browser's draft keeps unfinished work exactly as before;
 *  - plain Ctrl+P cannot be stopped: the paper then says "ยังพิมพ์ใบเสนอราคานี้ไม่ได้"
 *    instead of the sheet (a block with its own @media print rules, only then).
 *
 * (The rule itself is unit-tested in __tests__/lib/quoteChecks.test.ts. A browser
 * is the only real judge of the print layout — the checks here pin the markup and
 * the stylesheet's text.)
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
import { DRAFTS_STORAGE_KEY } from "@/app/quotation/quoteDraft";

// ── Fixtures ────────────────────────────────────────────────────────────────
const BASE = {
  docDate: "2026-11-03", validDays: 30,
  sellerName: "คุณสมศรี", sellerPhone: "", sellerEmail: "",
  companyPhone: "", companyEmail: "", companyTaxId: "",
  customerAddress: "", customerPhone: "", customerEmail: "",
  items: [{ id: "i1", name: "เครื่องชั่ง", description: "", imageUrl: "", imageUploaded: false, qty: 1, unit: "เครื่อง", unitPrice: 1000 }],
  discount: 0, discountType: "amount", vatEnabled: true, conditions: [], note: "",
};
/** Both names, as saved. */
const SAVED = {
  id: "qsaved",
  docNo: "QT031126-31",
  data: { ...BASE, docNo: "QT031126-31", customerContact: "คุณลูกค้า", customerCompany: "บริษัท ทดสอบ" },
};
/** Saved before this rule: a contact and NO company, and no `noCompany` key at all. */
const OLD = {
  id: "qold",
  docNo: "QT010126-22",
  data: { ...BASE, docNo: "QT010126-22", customerContact: "คุณสมชาย", customerCompany: "" },
};
/** Saved with the tick: a contact, no company, `noCompany: true`. */
const TICKED = {
  id: "qtick",
  docNo: "QT020126-23",
  data: { ...BASE, docNo: "QT020126-23", customerContact: "คุณสมหญิง", customerCompany: "", noCompany: true },
};
interface SavedRecord { id: string; docNo: string; data: Record<string, unknown> }
const RECORDS: Record<string, SavedRecord> = { qsaved: SAVED, qold: OLD, qtick: TICKED };

const COMPANIES = [
  {
    id: "k1", name: "บริษัท เอ จำกัด", addressNo: "99", moo: "", soi: "", road: "สุขุมวิท",
    subDistrict: "คลองเตย", district: "คลองเตย", province: "กรุงเทพมหานคร", postalCode: "10110", phone: "02-111-2222",
  },
  // Two contacts below: picking it makes the page ask which one (a company with exactly one has that contact filled in).
  {
    id: "k2", name: "บริษัท บี จำกัด", addressNo: "5", moo: "", soi: "", road: "มิตรภาพ",
    subDistrict: "ในเมือง", district: "เมือง", province: "ขอนแก่น", postalCode: "40000", phone: "043-222-3333",
  },
];
const ADDRESS_K1 = "99 ถ.สุขุมวิท ต.คลองเตย อ.คลองเตย จ.กรุงเทพมหานคร 10110";
const CUSTOMERS = [
  { id: "c1", name: "คุณสมชาย ใจดี", companyId: "k1", companyName: "บริษัท เอ จำกัด", phone: "081-234-5678", email: "" },
  // A person with no company at all.
  { id: "c3", name: "คุณอิสระ", companyId: "", companyName: "", phone: "090-000-0000", email: "" },
  { id: "c4", name: "คุณสมหญิง รักงาน", companyId: "k2", companyName: "บริษัท บี จำกัด", phone: "089-999-0000", email: "" },
  { id: "c5", name: "คุณกานดา แสนดี", companyId: "k2", companyName: "บริษัท บี จำกัด", phone: "", email: "" },
];

/** What happened, in order — "post" for a save, "print" for window.print(). */
let log: string[] = [];
let posts: { id: string; docNo: string; data: Record<string, unknown> }[] = [];

function installFetch() {
  posts = [];
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const json = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body });
    if (url === "/api/quotations" && init?.method === "POST") {
      log.push("post");
      posts.push(JSON.parse(String(init.body)));
      return json({ ok: true });
    }
    const rec = RECORDS[url.replace("/api/quotations/", "")];
    if (url.startsWith("/api/quotations/") && rec) return json(rec);
    if (url === "/api/customers?fields=list") return json(CUSTOMERS);
    if (url === "/api/companies") return json(COMPANIES);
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
const formLabel = (label: string) =>
  Array.from(document.querySelectorAll(".quote-form label")).find((l) => l.textContent?.trim() === label) as HTMLLabelElement;
/** The quotation paper in the preview (all its text is there twice: its sheets and the hidden copy it measures). */
const sheet = () => document.querySelector<HTMLElement>('#quote-paper [data-testid="quotation-paper"]')!;
const status = () => screen.getByTestId("quote-status").textContent;
const nameInput = () => screen.getByPlaceholderText("ชื่อเครื่อง / รุ่น") as HTMLInputElement;
const saveButton = () => screen.getByRole("button", { name: "บันทึก" }) as HTMLButtonElement;
const printButton = () => screen.getByRole("button", { name: "พิมพ์ + บันทึก" }) as HTMLButtonElement;
const downloadButton = () => screen.getByRole("button", { name: "บันทึก + ดาวน์โหลด PDF" }) as HTMLButtonElement;
const tickBox = () => screen.getByRole("checkbox", { name: "ไม่มีบริษัท" }) as HTMLInputElement;
const drafts = () => JSON.parse(window.localStorage.getItem(DRAFTS_STORAGE_KEY) || "{}");
const popup = () => screen.queryByRole("alertdialog");
const TITLE = "กรอกชื่อลูกค้าให้ครบก่อน";
const CONTACT_LINE = "ชื่อลูกค้า (ผู้ติดต่อ)";
const COMPANY_LINE = "ชื่อบริษัทลูกค้า — ถ้าลูกค้าไม่มีบริษัท ให้ติ๊ก “ไม่มีบริษัท”";
/** The lines the pop-up lists. */
const listed = (dialog: HTMLElement) => within(dialog).getAllByRole("listitem").map((li) => li.textContent);
/** Give the page's own timers (toasts, the draft autosave) room to run. */
const settle = () => new Promise((r) => setTimeout(r, 60));
const ctrlS = () =>
  act(() => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "s", code: "KeyS", ctrlKey: true, cancelable: true }));
  });

async function openNew() {
  window.history.replaceState(null, "", "/quotation?new=1");
  const utils = render(<QuotationPage />);
  await waitFor(() => expect((field("เลขที่ (No.)") as HTMLInputElement).value).not.toBe(""));
  return utils;
}
async function openSaved(id: string, view = false) {
  window.history.replaceState(null, "", `/quotation?id=${id}${view ? "&view=1" : ""}`);
  const utils = render(<QuotationPage />);
  await waitFor(() => expect(sheet().textContent).toContain(RECORDS[id].docNo));
  return utils;
}
/** Everything but the two names: one named, priced line, a salesperson and a หมายเหตุ (an empty one is a problem of its own since 2026-12-19,
 *  so a print or a download would ask first — and these tests are about the two names, not about that question). */
function fillRest() {
  fireEvent.change(nameInput(), { target: { value: "เครื่องชั่ง" } });
  fireEvent.change(field("ราคา/หน่วย (฿)"), { target: { value: "1000" } });
  fireEvent.change(field("ชื่อเซลล์"), { target: { value: "คุณวิชัย" } });
  fireEvent.change(field("หมายเหตุเพิ่มเติม"), { target: { value: "ขอบคุณครับ" } });
}
const typeContact = (v: string) => fireEvent.change(field("ชื่อผู้ติดต่อ"), { target: { value: v } });
const typeCompany = (v: string) => fireEvent.change(field("บริษัทลูกค้า"), { target: { value: v } });

// The one customer search (the dropdown's panel is portaled to <body>).
const PLACEHOLDER = "ค้นหาลูกค้า บริษัท หรือเบอร์โทร…";
const panel = () => document.querySelector<HTMLElement>("[data-dropdown-panel]");
const rows = () =>
  Array.from(panel()?.querySelectorAll<HTMLButtonElement>("button") ?? []).map((b) => {
    const spans = b.querySelectorAll("span");
    return { button: b, label: spans[0]?.textContent ?? "", sub: spans[1]?.textContent ?? "" };
  });
async function pick(label: string, kind: "ผู้ติดต่อ" | "บริษัท") {
  fireEvent.click(screen.getByRole("button", { name: PLACEHOLDER }));
  await waitFor(() => expect(rows().length).toBeGreaterThan(0));
  const row = rows().find((r) => r.label === label && r.sub.startsWith(kind));
  if (!row) throw new Error(`no ${kind} row named ${label}`);
  fireEvent.click(row.button);
}
const pickContact = (name: string) => pick(name, "ผู้ติดต่อ");
const pickCompany = (name: string) => pick(name, "บริษัท");
const card = () => screen.getByTestId("customer-card");
const toFields = () => fireEvent.click(within(card()).getByRole("button", { name: "แก้ไขรายละเอียด" }));

const PAGE_TITLE = "ใบเสนอราคา | Profin Lab";
let printSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  window.localStorage.clear();
  nav.push.mockClear();
  nav.replace.mockClear();
  pdfSave.mockClear();
  html2canvas.mockClear();
  log = [];
  document.title = PAGE_TITLE;
  printSpy = vi.spyOn(window, "print").mockImplementation(() => { log.push("print"); });
  installFetch();
});
afterEach(() => {
  cleanup();
  printSpy.mockRestore();
  document.title = "";
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

/** Nothing was saved, printed or downloaded. */
function expectNothingDone() {
  expect(posts).toHaveLength(0);
  expect(printSpy).not.toHaveBeenCalled();
  expect(pdfSave).not.toHaveBeenCalled();
  expect(html2canvas).not.toHaveBeenCalled();
  expect(log).toEqual([]);
}

// ── The four ways to save, print or download ────────────────────────────────
const ACTIONS: [string, () => void][] = [
  ["the บันทึก button", () => fireEvent.click(saveButton())],
  ["Ctrl+S", () => ctrlS()],
  ["บันทึก + ดาวน์โหลด PDF", () => fireEvent.click(downloadButton())],
  ["พิมพ์ + บันทึก", () => fireEvent.click(printButton())],
];
const CASES: { label: string; contact: string; company: string; missing: string[] }[] = [
  { label: "only the contact is typed", contact: "คุณลูกค้า", company: "", missing: [COMPANY_LINE] },
  { label: "only the company is typed", contact: "", company: "บริษัท เอ จำกัด", missing: [CONTACT_LINE] },
  { label: "neither is typed", contact: "", company: "", missing: [CONTACT_LINE, COMPANY_LINE] },
  { label: "both are only spaces", contact: "   ", company: "  ", missing: [CONTACT_LINE, COMPANY_LINE] },
];

describe("a name missing: nothing is saved, printed or downloaded — a pop-up says what is missing", () => {
  for (const c of CASES) {
    describe(c.label, () => {
      for (const [action, run] of ACTIONS) {
        it(`${action}: nothing happens but the pop-up, listing only what is missing`, async () => {
          await openNew();
          fillRest(); // everything else is fine, so the soft question could not come anyway
          if (c.contact) typeContact(c.contact);
          if (c.company) typeCompany(c.company);
          run();
          const dialog = screen.getByRole("alertdialog", { name: TITLE });
          expect(listed(dialog)).toEqual(c.missing);
          await settle();
          expectNothingDone();
          // The softer question ("ยังขาดข้อมูลบางอย่าง") is not stacked on top, here or later.
          expect(screen.queryByText("ยังขาดข้อมูลบางอย่าง")).toBeNull();
          expect(status()).toBe("ยังไม่ได้บันทึก");
          // …and nothing is stuck: the buttons are not left busy.
          expect(saveButton()).toBeEnabled();
          expect(printButton()).toBeEnabled();
          expect(downloadButton()).toBeEnabled();
        });
      }
    });
  }

  it("with other things lacking as well (nothing typed at all) the pop-up still comes alone — the soft question never lists a name", async () => {
    await openNew();
    for (const [, run] of ACTIONS) {
      run();
      expect(screen.getAllByRole("alertdialog")).toHaveLength(1);
      expect(screen.queryByText("ยังขาดข้อมูลบางอย่าง")).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "ปิด" }));
      expect(popup()).toBeNull();
    }
    await settle();
    expectNothingDone();
  });

  it("the pop-up says why, in the owner's words, and is a real alert dialog: modal, labelled, described, not printed", async () => {
    await openNew();
    fireEvent.click(saveButton());
    const dialog = screen.getByRole("alertdialog", { name: TITLE });
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(dialog).toHaveAccessibleDescription(/ก่อนบันทึกหรือพิมพ์ใบเสนอราคา ต้องมี/);
    expect(within(dialog).getByText("ก่อนบันทึกหรือพิมพ์ใบเสนอราคา ต้องมี")).toBeInTheDocument();
    // On paper it is never there (the toolbar and the other dialogs are .no-print too).
    expect(dialog.closest(".no-print")).not.toBeNull();
    // Orange primary, like the rest of the quotation page — ConfirmDialog's red is for deleting.
    const go = within(dialog).getByRole("button", { name: "ไปกรอก" });
    expect(go.className).toContain("bg-orange-500");
    expect(dialog.innerHTML).not.toContain("bg-red-");
    // The two choices, and no way to go on anyway.
    expect(within(dialog).getAllByRole("button").map((b) => b.textContent)).toEqual(["ปิด", "ไปกรอก"]);
  });

  it("focus starts on ไปกรอก", async () => {
    await openNew();
    fireEvent.click(saveButton());
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "ไปกรอก" }));
  });

  it("Ctrl+S held down, or pressed again, or the button pressed meanwhile, opens nothing twice", async () => {
    await openNew();
    ctrlS();
    ctrlS();
    ctrlS();
    expect(screen.getAllByRole("alertdialog")).toHaveLength(1);
    fireEvent.click(saveButton());
    fireEvent.click(downloadButton());
    expect(screen.getAllByRole("alertdialog")).toHaveLength(1);
    await settle();
    expectNothingDone();
  });

  it("Ctrl+Shift+S is not a save, so it opens nothing", async () => {
    await openNew();
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "s", code: "KeyS", ctrlKey: true, shiftKey: true, cancelable: true }));
    });
    expect(popup()).toBeNull();
  });
});

// ── The pop-up's two buttons, and Esc ───────────────────────────────────────
describe("the pop-up's buttons", () => {
  it("ปิด just closes it — nothing saved, the form as it was", async () => {
    await openNew();
    typeContact("คุณลูกค้า");
    fireEvent.click(saveButton());
    fireEvent.click(screen.getByRole("button", { name: "ปิด" }));
    expect(popup()).toBeNull();
    await settle();
    expectNothingDone();
    expect(field("ชื่อผู้ติดต่อ").value).toBe("คุณลูกค้า");
    // It can be asked again.
    fireEvent.click(saveButton());
    expect(popup()).not.toBeNull();
  });

  it("Esc just closes it", async () => {
    await openNew();
    fireEvent.click(saveButton());
    expect(popup()).not.toBeNull();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(popup()).toBeNull();
    await settle();
    expectNothingDone();
  });

  it("ไปกรอก closes it and puts the cursor in the first empty box: the contact first when both are empty", async () => {
    await openNew();
    fireEvent.click(saveButton());
    fireEvent.click(screen.getByRole("button", { name: "ไปกรอก" }));
    expect(popup()).toBeNull();
    expect(document.activeElement).toBe(field("ชื่อผู้ติดต่อ"));
    expect(document.activeElement!.id).toBe("quote-customer-contact");
    await settle();
    expectNothingDone();
  });

  it("ไปกรอก with only the company missing goes to the company's box", async () => {
    await openNew();
    typeContact("คุณลูกค้า");
    fireEvent.click(printButton());
    fireEvent.click(screen.getByRole("button", { name: "ไปกรอก" }));
    expect(document.activeElement).toBe(field("บริษัทลูกค้า"));
    expect(document.activeElement!.id).toBe("quote-customer-company");
  });

  it("ไปกรอก with only the contact missing goes to the contact's box", async () => {
    await openNew();
    typeCompany("บริษัท เอ จำกัด");
    fireEvent.click(downloadButton());
    fireEvent.click(screen.getByRole("button", { name: "ไปกรอก" }));
    expect(document.activeElement).toBe(field("ชื่อผู้ติดต่อ"));
  });

  it("ไปกรอก also works from the customer CARD (a company with two contacts picked, none chosen yet): the five fields come back and the contact's box has the cursor", async () => {
    await openNew();
    await pickCompany("บริษัท บี จำกัด");
    expect(card()).toBeInTheDocument();
    fireEvent.click(saveButton());
    expect(listed(screen.getByRole("alertdialog"))).toEqual([CONTACT_LINE]);
    fireEvent.click(screen.getByRole("button", { name: "ไปกรอก" }));
    expect(screen.queryByTestId("customer-card")).toBeNull();
    expect(document.activeElement).toBe(field("ชื่อผู้ติดต่อ"));
    expect(field("บริษัทลูกค้า").value).toBe("บริษัท บี จำกัด");
  });

  it("a contact picked who has no company: from the card the pop-up says the company, and ไปกรอก reaches its box", async () => {
    await openNew();
    await pickContact("คุณอิสระ");
    fireEvent.click(saveButton());
    expect(listed(screen.getByRole("alertdialog"))).toEqual([COMPANY_LINE]);
    fireEvent.click(screen.getByRole("button", { name: "ไปกรอก" }));
    expect(document.activeElement).toBe(field("บริษัทลูกค้า"));
  });

  it("the summary bar's problem list jumps to the same two boxes", async () => {
    await openNew();
    fireEvent.click(screen.getByRole("button", { name: /ยังขาด \d+ อย่าง/ }));
    fireEvent.click(screen.getByRole("button", { name: "ยังไม่ได้ใส่ชื่อบริษัทลูกค้า" }));
    expect(document.activeElement).toBe(field("บริษัทลูกค้า"));
    // (The list closes when a problem is picked.)
    fireEvent.click(screen.getByRole("button", { name: /ยังขาด \d+ อย่าง/ }));
    fireEvent.click(screen.getByRole("button", { name: "ยังไม่ได้ใส่ชื่อลูกค้า (ผู้ติดต่อ)" }));
    expect(document.activeElement).toBe(field("ชื่อผู้ติดต่อ"));
  });
});

// ── The leave dialog ────────────────────────────────────────────────────────
describe("บันทึกแล้วออก with a name missing", () => {
  it("stays on the page: the leave question is gone, the pop-up is there, nothing saved, nowhere gone to", async () => {
    await openNew();
    typeCompany("บริษัท เอ จำกัด"); // dirty, and the contact is missing
    fireEvent.click(screen.getByRole("link", { name: "กลับหน้าระบบจัดการ" }));
    expect(screen.getByText("มีการเปลี่ยนแปลงที่ยังไม่ได้บันทึก")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "บันทึกแล้วออก" }));
    expect(screen.queryByText("มีการเปลี่ยนแปลงที่ยังไม่ได้บันทึก")).toBeNull();
    expect(screen.getByRole("alertdialog", { name: TITLE })).toBeInTheDocument();
    await settle();
    expect(nav.push).not.toHaveBeenCalled();
    expectNothingDone();
  });

  it("with both names it saves and goes where the admin was going, as before", async () => {
    await openNew();
    typeContact("คุณลูกค้า");
    typeCompany("บริษัท เอ จำกัด");
    fireEvent.click(screen.getByRole("link", { name: "กลับหน้าระบบจัดการ" }));
    fireEvent.click(screen.getByRole("button", { name: "บันทึกแล้วออก" }));
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith("/adminpanel"));
    expect(posts).toHaveLength(1);
    expect(popup()).toBeNull();
  });
});

// ── Both names filled: as before ────────────────────────────────────────────
describe("both names filled: all four work as before", () => {
  async function filled() {
    await openNew();
    fillRest();
    typeContact("คุณลูกค้า");
    typeCompany("บริษัท เอ จำกัด");
  }

  it("บันทึก saves", async () => {
    await filled();
    fireEvent.click(saveButton());
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(popup()).toBeNull();
    await waitFor(() => expect(status()).toBe("บันทึกแล้ว"));
  });

  it("Ctrl+S saves", async () => {
    await filled();
    ctrlS();
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(popup()).toBeNull();
  });

  it("บันทึก + ดาวน์โหลด PDF saves and downloads, with no question", async () => {
    await filled();
    fireEvent.click(downloadButton());
    await waitFor(() => expect(pdfSave).toHaveBeenCalledTimes(1));
    expect(posts).toHaveLength(1);
    expect(popup()).toBeNull();
    expect(screen.queryByText("ยังขาดข้อมูลบางอย่าง")).toBeNull();
  });

  it("พิมพ์ + บันทึก saves, then prints", async () => {
    await filled();
    fireEvent.click(printButton());
    await waitFor(() => expect(printSpy).toHaveBeenCalledTimes(1));
    expect(log).toEqual(["post", "print"]);
    expect(popup()).toBeNull();
  });

  it("a price of 0 still only ASKS (บันทึก is never held back for it) — and the question names no customer", async () => {
    await openNew();
    typeContact("คุณลูกค้า");
    typeCompany("บริษัท เอ จำกัด");
    fireEvent.change(nameInput(), { target: { value: "เครื่องชั่ง" } });
    fireEvent.change(field("ชื่อเซลล์"), { target: { value: "คุณวิชัย" } });
    // บันทึก goes straight through.
    fireEvent.click(saveButton());
    await waitFor(() => expect(posts).toHaveLength(1));
    // The download asks first.
    fireEvent.click(downloadButton());
    expect(popup()).toBeNull();
    const message = screen.getByText(/ใบเสนอราคานี้ยังขาด/).textContent!;
    expect(screen.getByText("ยังขาดข้อมูลบางอย่าง")).toBeInTheDocument();
    expect(message).toContain("ราคาเป็น 0");
    expect(message).not.toContain("ชื่อลูกค้า");
    expect(message).not.toContain("ชื่อบริษัท");
    fireEvent.click(screen.getByRole("button", { name: "ดาวน์โหลดต่อ" }));
    await waitFor(() => expect(pdfSave).toHaveBeenCalledTimes(1));
  });
});

// ── The tick ────────────────────────────────────────────────────────────────
describe("the tick ไม่มีบริษัท", () => {
  it("is a real checkbox with a real label, under the company's box, off to begin with", async () => {
    await openNew();
    const box = tickBox();
    expect(box.id).toBe("quote-no-company");
    expect(box.checked).toBe(false);
    expect(box.closest("label")!.textContent!.trim()).toBe("ไม่มีบริษัท");
    expect(field("บริษัทลูกค้า").id).toBe("quote-customer-company");
    // In the same column as the company's input, after it.
    const column = field("บริษัทลูกค้า").parentElement!;
    expect(column.contains(box)).toBe(true);
    expect(field("บริษัทลูกค้า").compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("a red * follows ชื่อผู้ติดต่อ and บริษัทลูกค้า (the latter not while ticked); the labels' words are unchanged", async () => {
    await openNew();
    const star = "after:text-red-500";
    expect(formLabel("ชื่อผู้ติดต่อ").className).toContain(star);
    expect(formLabel("ชื่อผู้ติดต่อ").className).toContain("after:content-['*']");
    expect(formLabel("บริษัทลูกค้า").className).toContain(star);
    // The address, phone and e-mail are not required.
    expect(formLabel("ที่อยู่บริษัทลูกค้า").className).not.toContain(star);
    expect(formLabel("โทร").className).not.toContain(star);
    fireEvent.click(tickBox());
    expect(formLabel("บริษัทลูกค้า").className).not.toContain(star);
    expect(formLabel("ชื่อผู้ติดต่อ").className).toContain(star);
    // The labels name their boxes.
    expect(formLabel("ชื่อผู้ติดต่อ").htmlFor).toBe("quote-customer-contact");
    expect(formLabel("บริษัทลูกค้า").htmlFor).toBe("quote-customer-company");
  });

  it("a contact and the tick: saved with noCompany: true and an empty company — nothing is asked", async () => {
    await openNew();
    fillRest();
    typeContact("คุณอิสระ");
    fireEvent.click(tickBox());
    expect(tickBox().checked).toBe(true);
    fireEvent.click(saveButton());
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(popup()).toBeNull();
    expect(posts[0].data).toMatchObject({ customerContact: "คุณอิสระ", customerCompany: "", noCompany: true });
    expect(status()).toBe("บันทึกแล้ว");
  });

  it("with the tick all four ways work (print and download too)", async () => {
    await openNew();
    fillRest();
    typeContact("คุณอิสระ");
    fireEvent.click(tickBox());
    fireEvent.click(printButton());
    await waitFor(() => expect(printSpy).toHaveBeenCalledTimes(1));
    fireEvent.click(downloadButton());
    await waitFor(() => expect(pdfSave).toHaveBeenCalledTimes(1));
    // The download is over: the page says so (a toast — no keep-or-delete question) and is free again for the next save.
    expect(await screen.findByText(/ดาวน์โหลด PDF แล้ว/)).toBeInTheDocument();
    expect(screen.queryByText("ดาวน์โหลดเรียบร้อย ✅")).toBeNull();
    ctrlS();
    await waitFor(() => expect(posts).toHaveLength(3));
    expect(popup()).toBeNull();
  });

  it("the tick does NOT excuse a missing contact: the pop-up lists only the contact", async () => {
    await openNew();
    fillRest();
    fireEvent.click(tickBox());
    fireEvent.click(saveButton());
    expect(listed(screen.getByRole("alertdialog"))).toEqual([CONTACT_LINE]);
    await settle();
    expectNothingDone();
  });

  it("the sheet and the saved-list name need nothing: the file name falls back to the contact", async () => {
    await openNew();
    fillRest();
    fireEvent.change(field("เลขที่ (No.)"), { target: { value: "QT101226-1" } });
    typeContact("คุณอิสระ");
    fireEvent.click(tickBox());
    window.dispatchEvent(new Event("beforeprint"));
    expect(document.title).toBe("QT101226-1_เครื่องชั่ง_คุณอิสระ");
    window.dispatchEvent(new Event("afterprint"));
  });

  it("ticking empties a PICKED company's name and its id, and leaves the address, phone and e-mail", async () => {
    await openNew();
    fillRest();
    await pickContact("คุณสมชาย ใจดี"); // of บริษัท เอ จำกัด (k1)
    toFields();
    expect(field("บริษัทลูกค้า").value).toBe("บริษัท เอ จำกัด");
    fireEvent.click(tickBox());
    expect(field("บริษัทลูกค้า").value).toBe("");
    expect(field("ที่อยู่บริษัทลูกค้า").value).toBe(ADDRESS_K1);
    expect(field("โทร").value).toBe("081-234-5678");
    fireEvent.click(saveButton());
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0].data).toMatchObject({
      customerContact: "คุณสมชาย ใจดี",
      customerId: "c1",
      customerCompany: "",
      companyId: "",
      noCompany: true,
      customerAddress: ADDRESS_K1,
      customerPhone: "081-234-5678",
    });
  });

  it("ticking empties a TYPED company too", async () => {
    await openNew();
    typeContact("คุณสมชาย");
    typeCompany("บริษัท พิมพ์เอง");
    fireEvent.click(tickBox());
    expect(field("บริษัทลูกค้า").value).toBe("");
    expect(sheet().textContent).not.toContain("บริษัท พิมพ์เอง");
  });

  it("typing a name in the company's box takes the tick off, and the saved document has no noCompany key", async () => {
    await openNew();
    fillRest();
    typeContact("คุณสมชาย");
    fireEvent.click(tickBox());
    expect(tickBox().checked).toBe(true);
    typeCompany("บริษัท ใหม่ จำกัด");
    expect(tickBox().checked).toBe(false);
    fireEvent.click(saveButton());
    await waitFor(() => expect(posts).toHaveLength(1));
    expect("noCompany" in posts[0].data).toBe(false);
    expect(posts[0].data.customerCompany).toBe("บริษัท ใหม่ จำกัด");
    expect(JSON.stringify(posts[0])).not.toContain("noCompany");
  });

  it("spaces typed in the company's box do not take it off (that is not a name)", async () => {
    await openNew();
    fireEvent.click(tickBox());
    typeCompany("   ");
    expect(tickBox().checked).toBe(true);
  });

  it("picking a company takes the tick off", async () => {
    await openNew();
    fireEvent.click(tickBox());
    await pickCompany("บริษัท เอ จำกัด");
    toFields();
    expect(tickBox().checked).toBe(false);
    expect(field("บริษัทลูกค้า").value).toBe("บริษัท เอ จำกัด");
  });

  it("picking a contact who brings a company takes the tick off", async () => {
    await openNew();
    fireEvent.click(tickBox());
    await pickContact("คุณสมชาย ใจดี");
    toFields();
    expect(tickBox().checked).toBe(false);
    expect(field("บริษัทลูกค้า").value).toBe("บริษัท เอ จำกัด");
  });

  it("picking a contact WITHOUT a company leaves the tick as it is — and the card says ไม่มีบริษัท", async () => {
    await openNew();
    fireEvent.click(tickBox());
    await pickContact("คุณอิสระ");
    expect(card().textContent).toContain("คุณอิสระ");
    const line = within(card()).getByText("ไม่มีบริษัท");
    expect(line.className).toContain("text-gray-");
    // (It stands where the company's line would, right under the name.)
    expect(card().querySelector("p.font-bold")!.nextElementSibling).toBe(line);
    toFields();
    expect(tickBox().checked).toBe(true);
    expect(field("บริษัทลูกค้า").value).toBe("");
  });

  it("the card of a contact without the tick has no ไม่มีบริษัท line — and saving it is held back for the company", async () => {
    await openNew();
    await pickContact("คุณอิสระ");
    expect(within(card()).queryByText("ไม่มีบริษัท")).toBeNull();
    fireEvent.click(saveButton());
    expect(listed(screen.getByRole("alertdialog"))).toEqual([COMPANY_LINE]);
  });

  it("เปลี่ยนลูกค้า takes the tick off", async () => {
    await openNew();
    fireEvent.click(tickBox());
    await pickContact("คุณอิสระ");
    fireEvent.click(within(card()).getByRole("button", { name: "เปลี่ยนลูกค้า" }));
    expect(tickBox().checked).toBe(false);
  });

  it("unticking gives back a document with no noCompany key, and the status goes back to what it was", async () => {
    await openNew();
    expect(status()).toBe("ใบใหม่");
    fireEvent.click(tickBox());
    expect(status()).toBe("ยังไม่ได้บันทึก");
    fireEvent.click(tickBox());
    expect(tickBox().checked).toBe(false);
    // The fingerprint is the untouched document's again: nothing to save, nothing "changed".
    expect(status()).toBe("ใบใหม่");
  });

  it("…the same for an old saved quotation: opening it, ticking and unticking leaves it 'saved' (never `false` written)", async () => {
    await openSaved("qold");
    expect(status()).toBe("บันทึกแล้ว");
    expect(tickBox().checked).toBe(false);
    fireEvent.click(tickBox());
    expect(status()).toBe("ยังไม่ได้บันทึก");
    fireEvent.click(tickBox());
    expect(status()).toBe("บันทึกแล้ว");
  });

  it("a fresh quotation's saved document has no noCompany key at all", async () => {
    await openNew();
    fillRest();
    typeContact("คุณลูกค้า");
    typeCompany("บริษัท เอ จำกัด");
    fireEvent.click(saveButton());
    await waitFor(() => expect(posts).toHaveLength(1));
    expect("noCompany" in posts[0].data).toBe(false);
  });

  it("a saved one with the tick opens ticked (and reads as saved)", async () => {
    await openSaved("qtick");
    expect(tickBox().checked).toBe(true);
    expect(status()).toBe("บันทึกแล้ว");
    expect(field("บริษัทลูกค้า").value).toBe("");
    // …and saving it goes through: the tick is on the document.
    fireEvent.change(field("ชื่อผู้ติดต่อ"), { target: { value: "คุณสมหญิง แก้" } });
    fireEvent.click(saveButton());
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0].data).toMatchObject({ customerContact: "คุณสมหญิง แก้", noCompany: true });
  });

  it("a new version of it carries the tick, and so does แก้ไขใบเดิม", async () => {
    await openSaved("qtick", true);
    fireEvent.click(screen.getByRole("button", { name: /แก้ไข \(New Ver\.\)/ }));
    await waitFor(() => expect(tickBox()).toBeInTheDocument());
    expect(tickBox().checked).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: /แก้ไขใบเดิม/ }));
    await waitFor(() => expect(screen.getByText(/กำลังแก้ไขใบเดิม/)).toBeInTheDocument());
    expect(tickBox().checked).toBe(true);
  });

  it("a restored draft carries the tick", async () => {
    const first = await openNew();
    typeContact("คุณอิสระ");
    fireEvent.click(tickBox());
    await waitFor(() => expect(drafts().new?.state.noCompany).toBe(true), { timeout: 2000 });
    first.unmount();

    await openNew();
    fireEvent.click(screen.getByRole("button", { name: "กู้คืน" }));
    expect(tickBox().checked).toBe(true);
    expect(field("ชื่อผู้ติดต่อ").value).toBe("คุณอิสระ");
  });
});

// ── A quotation already saved ───────────────────────────────────────────────
describe("an old saved quotation with a contact and no company", () => {
  it("viewing it: พิมพ์ prints at once, whatever it lacks — no pop-up, nothing saved", async () => {
    await openSaved("qold", true);
    // Viewing saves nothing, so there the button is just "พิมพ์" (while editing it is "พิมพ์ + บันทึก").
    fireEvent.click(screen.getByRole("button", { name: "พิมพ์" }));
    expect(printSpy).toHaveBeenCalledTimes(1);
    expect(popup()).toBeNull();
    expect(posts).toHaveLength(0);
  });

  it("viewing it: ดาวน์โหลด PDF downloads as before (it goes through the save, which asks nothing new)", async () => {
    await openSaved("qold", true);
    fireEvent.click(screen.getByRole("button", { name: /^ดาวน์โหลด PDF/ }));
    await waitFor(() => expect(pdfSave).toHaveBeenCalledTimes(1));
    expect(popup()).toBeNull();
    expect(posts).toHaveLength(1);
  });

  it("opened to edit, its save, print and download are held back — the pop-up asks for the company only", async () => {
    await openSaved("qold");
    for (const [, run] of ACTIONS) {
      run();
      expect(listed(screen.getByRole("alertdialog", { name: TITLE }))).toEqual([COMPANY_LINE]);
      fireEvent.click(screen.getByRole("button", { name: "ปิด" }));
    }
    await settle();
    expectNothingDone();
    expect(status()).toBe("บันทึกแล้ว");
  });

  it("opened to edit and given the tick, it saves", async () => {
    await openSaved("qold");
    fireEvent.click(tickBox());
    fireEvent.click(saveButton());
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0].data).toMatchObject({ customerContact: "คุณสมชาย", customerCompany: "", noCompany: true });
  });
});

// ── The draft ───────────────────────────────────────────────────────────────
describe("the browser's draft keeps unfinished work exactly as before", () => {
  it("with a name missing the draft is still autosaved", async () => {
    await openNew();
    typeContact("คุณยังไม่จบ");
    await waitFor(() => expect(drafts().new?.state.customerContact).toBe("คุณยังไม่จบ"), { timeout: 2000 });
    expect(drafts().new.state.customerCompany).toBe("");
    expect(popup()).toBeNull();
  });
});

// ── The print warning ───────────────────────────────────────────────────────
const blocked = () => screen.queryByTestId("quote-print-blocked");
/** The <style> that belongs to the warning. */
const blockedStyles = () =>
  Array.from(document.querySelectorAll("style")).filter((s) => (s.textContent || "").includes("quote-print-blocked"));
/** What is inside the style's `@media print { … }` (brace-balanced) and what is left over after it. */
function splitPrintBlock(css: string): { before: string; inside: string; after: string } {
  const start = css.indexOf("@media print");
  expect(start, "no @media print in the warning's style").toBeGreaterThanOrEqual(0);
  const open = css.indexOf("{", start);
  let depth = 0;
  for (let i = open; i < css.length; i++) {
    if (css[i] === "{") depth++;
    else if (css[i] === "}" && --depth === 0) {
      return { before: css.slice(0, start), inside: css.slice(open + 1, i), after: css.slice(i + 1) };
    }
  }
  throw new Error("@media print is not closed");
}

describe("plain Ctrl+P with a name missing: the paper says it cannot be printed", () => {
  it("is on the page, hidden on screen, with the owner's words — a new quotation has no names yet", async () => {
    await openNew();
    const b = blocked()!;
    expect(b).not.toBeNull();
    expect(b.className.split(/\s+/)).toContain("hidden");
    expect(b.textContent).toContain("ยังพิมพ์ใบเสนอราคานี้ไม่ได้");
    expect(b.textContent).toContain(
      "กรอกชื่อลูกค้าและชื่อบริษัทให้ครบก่อน (ถ้าลูกค้าไม่มีบริษัท ให้ติ๊ก “ไม่มีบริษัท”) แล้วพิมพ์ใหม่"
    );
  });

  it("stands outside the paper, the form and everything .no-print — it is the one thing the paper shows", async () => {
    await openNew();
    const b = blocked()!;
    expect(sheet().contains(b)).toBe(false);
    expect(b.contains(sheet())).toBe(false);
    expect(document.getElementById("quote-edit-pane")!.contains(b)).toBe(false);
    expect(b.closest(".no-print")).toBeNull();
    expect(b.closest("#quote-preview-pane")).toBeNull();
  });

  it("has its own style of @media print rules: the preview pane (the paper with it) is display:none, the warning shows, on paper only", async () => {
    await openNew();
    const styles = blockedStyles();
    expect(styles).toHaveLength(1);
    const { before, inside, after } = splitPrintBlock(styles[0].textContent || "");
    // Nothing outside @media print: on screen the pane is never hidden (the paper measures its own copy there).
    expect(before.trim()).toBe("");
    expect(after.trim()).toBe("");
    expect(inside).toMatch(/#quote-preview-pane\s*\{[^}]*display:\s*none\s*!important/);
    expect(inside).toMatch(/#quote-print-blocked\s*\{[^}]*display:\s*block\s*!important/);
    expect(inside).toMatch(/#quote-print-blocked\s*\{[^}]*margin:/);
    expect(inside).toMatch(/#quote-print-blocked,\s*#quote-print-blocked \*\s*\{[^}]*visibility:\s*visible\s*!important/);
    expect(blocked()!.id).toBe("quote-print-blocked");
  });

  it("on SCREEN the paper is not touched: no inline display on it or its pane, no hiding class, and it is laid out", async () => {
    await openNew();
    const pane = document.getElementById("quote-preview-pane")!;
    expect(sheet().style.display).toBe("");
    expect(pane.style.display).toBe("");
    expect(sheet().className).not.toMatch(/\bhidden\b/);
    expect(pane.className.split(/\s+/)).not.toContain("hidden");
    expect(sheet().closest("[hidden]")).toBeNull();
  });

  it("the main print stylesheet comes first and is the one the other tests read — the warning's style is a separate, later one", async () => {
    await openNew();
    const all = Array.from(document.querySelectorAll("style"));
    const main = all.findIndex((s) => (s.textContent || "").includes("#quote-preview-pane"));
    const extra = all.findIndex((s) => (s.textContent || "").includes("quote-print-blocked"));
    expect(main).toBeGreaterThanOrEqual(0);
    expect(extra).toBeGreaterThan(main);
  });

  it("goes the moment both names are there", async () => {
    await openNew();
    typeContact("คุณลูกค้า");
    expect(blocked()).not.toBeNull(); // the company is still missing
    typeCompany("บริษัท เอ จำกัด");
    expect(blocked()).toBeNull();
    expect(blockedStyles()).toHaveLength(0);
    // and back again when one is emptied
    typeContact("");
    expect(blocked()).not.toBeNull();
    expect(blockedStyles()).toHaveLength(1);
  });

  it("goes with the tick (contact + ไม่มีบริษัท)", async () => {
    await openNew();
    typeContact("คุณอิสระ");
    expect(blocked()).not.toBeNull();
    fireEvent.click(tickBox());
    expect(blocked()).toBeNull();
    expect(blockedStyles()).toHaveLength(0);
  });

  it("is absent from a saved quotation with both names", async () => {
    await openSaved("qsaved");
    expect(blocked()).toBeNull();
    expect(blockedStyles()).toHaveLength(0);
  });

  it("is absent while VIEWING — even a saved quotation that lacks the company (it prints as before)", async () => {
    await openSaved("qold", true);
    expect(blocked()).toBeNull();
    expect(blockedStyles()).toHaveLength(0);
  });

  it("is there when the same old quotation is opened to edit", async () => {
    await openSaved("qold");
    expect(blocked()).not.toBeNull();
  });
});
