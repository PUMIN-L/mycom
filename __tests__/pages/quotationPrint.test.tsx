/**
 * The quotation builder's crisp print, step G of the UX pass: a toolbar button
 * "พิมพ์ / PDF คมชัด" that opens the browser's own print dialog (where "บันทึกเป็น
 * PDF" gives a PDF with real, selectable text — the image PDF of "ดาวน์โหลด PDF"
 * is a picture).
 *
 *  - editing: the front half of "บันทึก + ดาวน์โหลด PDF" — the same guards, the
 *    "ยังขาดข้อมูลบางอย่าง" question — then SAVE, and only a save that landed
 *    prints. No image PDF, and no keep-or-delete question (a print is not a
 *    throw-away download);
 *  - viewing a saved quotation: print at once, nothing saved;
 *  - the print stylesheet: only the sheet prints, and the layout of step E (the
 *    off-screen pane, the fit-to-width scale) is undone for the paper.
 *
 * (A browser is the only real judge of the stylesheet — the string checks below
 * pin what the headless-Chrome check of step G relied on.)
 */
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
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
const SAVED = {
  id: "qsaved",
  docNo: "QT031126-31",
  data: {
    docNo: "QT031126-31", docDate: "2026-11-03", validDays: 30,
    sellerName: "คุณสมศรี", sellerPhone: "", sellerEmail: "",
    companyPhone: "", companyEmail: "", companyTaxId: "",
    customerContact: "คุณลูกค้า", customerCompany: "บริษัท ทดสอบ", customerAddress: "", customerPhone: "", customerEmail: "",
    items: [{ id: "i1", name: "เครื่องชั่ง", description: "", imageUrl: "", imageUploaded: false, qty: 1, unit: "เครื่อง", unitPrice: 1000 }],
    discount: 0, discountType: "amount", vatEnabled: true, conditions: [], note: "",
  },
};

/** What happened, in order — "post" for a save, "print" for window.print(). */
let log: string[] = [];
let posts: unknown[] = [];
/** The status the next POST /api/quotations answers with. */
let postStatus = 200;
/** Numbers the server says are already taken (GET /api/quotations/docnos). */
let takenDocNos: string[] = [];

function installFetch() {
  posts = [];
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const json = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body });
    if (url === "/api/quotations" && init?.method === "POST") {
      log.push("post");
      posts.push(JSON.parse(String(init.body)));
      return json(postStatus === 409 ? { error: "เลขที่ซ้ำ" } : { ok: true }, postStatus);
    }
    if (url.startsWith("/api/quotations/docnos")) {
      return json(takenDocNos.map((docNo, i) => ({ docNo, quotationId: `other${i}` })));
    }
    if (url === "/api/quotations/qsaved") return json(SAVED);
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
const nameInput = () => screen.getByPlaceholderText("ชื่อเครื่อง / รุ่น") as HTMLInputElement;
const printButton = () => screen.getByRole("button", { name: "พิมพ์ / PDF คมชัด" }) as HTMLButtonElement;
const downloadButton = () => screen.getByRole("button", { name: "บันทึก + ดาวน์โหลด PDF" }) as HTMLButtonElement;
const drafts = () => JSON.parse(window.localStorage.getItem(DRAFTS_STORAGE_KEY) || "{}");
const TITLE = "พิมพ์ หรือเลือก «บันทึกเป็น PDF» ในหน้าต่างพิมพ์ — ตัวหนังสือคมชัด คัดลอกได้";

async function openNew() {
  window.history.replaceState(null, "", "/quotation?new=1");
  const utils = render(<QuotationPage />);
  await waitFor(() => expect((field("เลขที่ (No.)") as HTMLInputElement).value).not.toBe(""));
  return utils;
}
async function openViewOnly() {
  window.history.replaceState(null, "", "/quotation?id=qsaved&view=1");
  const utils = render(<QuotationPage />);
  await waitFor(() => expect(sheet().textContent).toContain(SAVED.docNo));
  return utils;
}
/** A quotation is saved or printed only with the contact's name AND the company's (or the
 *  "ไม่มีบริษัท" tick) — these tests are about everything else, so a contact with the tick is typed first. */
function nameTheCustomer() {
  fireEvent.change(field("ชื่อผู้ติดต่อ"), { target: { value: "คุณลูกค้า" } });
  fireEvent.click(screen.getByRole("checkbox", { name: "ไม่มีบริษัท" }));
}
/** Everything a quotation needs, typed into a new one. */
function fillComplete() {
  nameTheCustomer();
  fireEvent.change(nameInput(), { target: { value: "เครื่องชั่ง" } });
  fireEvent.change(field("ราคา/หน่วย (฿)"), { target: { value: "1000" } });
  fireEvent.change(field("ชื่อเซลล์"), { target: { value: "คุณวิชัย" } });
}
/** Give the page's own timers (toasts, the draft autosave) room to run. */
const settle = () => new Promise((r) => setTimeout(r, 60));

const PAGE_TITLE = "ใบเสนอราคา | Profin Lab";
/** document.title at the moment window.print() was called, one per call. */
let titleAtPrint: string[] = [];
let printSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  window.localStorage.clear();
  nav.push.mockClear();
  nav.replace.mockClear();
  pdfSave.mockClear();
  html2canvas.mockClear();
  log = [];
  titleAtPrint = [];
  postStatus = 200;
  takenDocNos = [];
  document.title = PAGE_TITLE;
  // jsdom's window.print is a "not implemented" stub.
  printSpy = vi.spyOn(window, "print").mockImplementation(() => { log.push("print"); titleAtPrint.push(document.title); });
  installFetch();
});
afterEach(() => {
  cleanup();
  printSpy.mockRestore();
  document.title = "";
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

// ── The button ──────────────────────────────────────────────────────────────
describe("the toolbar button พิมพ์ / PDF คมชัด", () => {
  it("is there while editing, next to บันทึก + ดาวน์โหลด PDF, with its hint", async () => {
    await openNew();
    expect(printButton().title).toBe(TITLE);
    expect(printButton().parentElement).toBe(downloadButton().parentElement);
    expect(printButton().querySelector("svg")).not.toBeNull();
  });

  it("is there while viewing a saved quotation, next to ดาวน์โหลด PDF", async () => {
    await openViewOnly();
    expect(printButton().title).toBe(TITLE);
    const download = screen.getByRole("button", { name: /^ดาวน์โหลด PDF/ });
    expect(printButton().parentElement).toBe(download.parentElement);
  });

  it("is a secondary button — the orange one stays the download", async () => {
    await openNew();
    expect(printButton().className).toContain("bg-white");
    expect(printButton().className).not.toContain("bg-orange-500");
    expect(downloadButton().className).toContain("bg-orange-500");
  });
});

// ── Editing: save first, then print ─────────────────────────────────────────
describe("พิมพ์ / PDF คมชัด while editing", () => {
  it("a complete quotation: one save, THEN the print dialog — no image PDF, no keep-or-delete question", async () => {
    await openNew();
    fillComplete();
    fireEvent.click(printButton());
    await waitFor(() => expect(printSpy).toHaveBeenCalledTimes(1));
    expect(posts).toHaveLength(1);
    expect(log).toEqual(["post", "print"]);
    expect(screen.queryByText("ยังขาดข้อมูลบางอย่าง")).toBeNull();
    expect(html2canvas).not.toHaveBeenCalled();
    expect(pdfSave).not.toHaveBeenCalled();
    expect(screen.queryByText("ดาวน์โหลดเรียบร้อย ✅")).toBeNull();
    expect(screen.queryByRole("button", { name: /ลบทันที/ })).toBeNull();
    // It really is saved now: the status says so.
    expect(screen.getByTestId("quote-status").textContent).toBe("บันทึกแล้ว");
  });

  it("a second press while the first is saving does not save (or print) twice", async () => {
    await openNew();
    fillComplete();
    fireEvent.click(printButton());
    fireEvent.click(printButton());
    await waitFor(() => expect(printSpy).toHaveBeenCalledTimes(1));
    await settle();
    expect(posts).toHaveLength(1);
    expect(printSpy).toHaveBeenCalledTimes(1);
  });

  it("something lacking: asks first, with พิมพ์ต่อ (not ดาวน์โหลดต่อ), and saves and prints nothing yet", async () => {
    await openNew();
    nameTheCustomer(); // (a missing customer name is not asked about: it stops the print, see quotationRequiredNames)
    fireEvent.click(printButton());
    expect(screen.getByText("ยังขาดข้อมูลบางอย่าง")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "พิมพ์ต่อ" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "ดาวน์โหลดต่อ" })).toBeNull();
    expect(screen.getByRole("button", { name: "กลับไปแก้" })).toBeInTheDocument();
    const message = screen.getByText(/ยังไม่ได้ใส่ชื่อพนักงานขาย/).textContent!;
    expect(message).toContain("จะพิมพ์ต่อเลยก็ได้");
    expect(message).not.toContain("ดาวน์โหลด");
    expect(posts).toHaveLength(0);
    expect(printSpy).not.toHaveBeenCalled();
  });

  it("กลับไปแก้: nothing saved, nothing printed — and asking again works", async () => {
    await openNew();
    nameTheCustomer();
    fireEvent.click(printButton());
    fireEvent.click(screen.getByRole("button", { name: "กลับไปแก้" }));
    expect(screen.queryByText("ยังขาดข้อมูลบางอย่าง")).toBeNull();
    await settle();
    expect(posts).toHaveLength(0);
    expect(printSpy).not.toHaveBeenCalled();
    // Still not saved (the customer was typed, so no longer "ใบใหม่" — an untouched new one).
    expect(screen.getByTestId("quote-status").textContent).toBe("ยังไม่ได้บันทึก");
    fireEvent.click(printButton());
    expect(screen.getByText("ยังขาดข้อมูลบางอย่าง")).toBeInTheDocument();
  });

  it("พิมพ์ต่อ: saves, then prints — still no image PDF and no keep-or-delete question", async () => {
    await openNew();
    nameTheCustomer();
    fireEvent.click(printButton());
    fireEvent.click(screen.getByRole("button", { name: "พิมพ์ต่อ" }));
    await waitFor(() => expect(printSpy).toHaveBeenCalledTimes(1));
    expect(log).toEqual(["post", "print"]);
    expect(screen.queryByText("ยังขาดข้อมูลบางอย่าง")).toBeNull();
    expect(html2canvas).not.toHaveBeenCalled();
    expect(pdfSave).not.toHaveBeenCalled();
    expect(screen.queryByText("ดาวน์โหลดเรียบร้อย ✅")).toBeNull();
  });

  it("the download's own question is unchanged: still ดาวน์โหลดต่อ, still the image PDF", async () => {
    await openNew();
    nameTheCustomer();
    fireEvent.click(downloadButton());
    expect(screen.getByRole("button", { name: "ดาวน์โหลดต่อ" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "พิมพ์ต่อ" })).toBeNull();
    expect(screen.getByText(/จะดาวน์โหลดต่อเลยก็ได้/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "ดาวน์โหลดต่อ" }));
    await waitFor(() => expect(pdfSave).toHaveBeenCalledTimes(1));
    expect(printSpy).not.toHaveBeenCalled();
  });

  it("a save that fails (500) does not print — the admin is told", async () => {
    postStatus = 500;
    await openNew();
    fillComplete();
    fireEvent.click(printButton());
    expect(await screen.findByText(/บันทึกใบเสนอราคาไม่สำเร็จ จึงยังไม่ได้พิมพ์/)).toBeInTheDocument();
    expect(posts).toHaveLength(1);
    expect(printSpy).not.toHaveBeenCalled();
    expect(screen.getByTestId("quote-status").textContent).toBe("ยังไม่ได้บันทึก");
    // Nothing is stuck: the button works again.
    expect(printButton()).toBeEnabled();
  });

  it("a number the server refuses (409) does not print either", async () => {
    postStatus = 409;
    await openNew();
    fillComplete();
    fireEvent.click(printButton());
    expect(await screen.findByText(/ถูกใช้ไปแล้ว/)).toBeInTheDocument();
    expect(printSpy).not.toHaveBeenCalled();
  });

  it("a save that never reaches the server does not print", async () => {
    await openNew();
    fillComplete();
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    fireEvent.click(printButton());
    expect(await screen.findByText(/บันทึกใบเสนอราคาไม่สำเร็จ จึงยังไม่ได้พิมพ์/)).toBeInTheDocument();
    expect(printSpy).not.toHaveBeenCalled();
  });

  it("while a draft waits for กู้คืน / ทิ้ง the button is off and nothing saves or prints", async () => {
    const first = await openNew();
    fireEvent.change(field("ชื่อผู้ติดต่อ"), { target: { value: "ร่างเก่า" } });
    await waitFor(() => expect(drafts().new).toBeDefined(), { timeout: 2000 });
    first.unmount();

    await openNew();
    expect(screen.getByTestId("draft-offer")).toBeInTheDocument();
    expect(printButton()).toBeDisabled();
    fireEvent.click(printButton());
    await settle();
    expect(posts).toHaveLength(0);
    expect(printSpy).not.toHaveBeenCalled();
  });

  it("with a number that is already taken the button is off and nothing saves or prints", async () => {
    takenDocNos = ["QT-TAKEN-1"];
    await openNew();
    fillComplete();
    fireEvent.change(field("เลขที่ (No.)"), { target: { value: "QT-TAKEN-1" } });
    await waitFor(() => expect(screen.getByText(/เลขที่นี้ซ้ำกับใบที่บันทึกไว้/)).toBeInTheDocument());
    expect(printButton()).toBeDisabled();
    expect(downloadButton()).toBeDisabled();
    fireEvent.click(printButton());
    await settle();
    expect(posts).toHaveLength(0);
    expect(printSpy).not.toHaveBeenCalled();
  });
});

// ── Viewing: print what is on screen ────────────────────────────────────────
describe("พิมพ์ / PDF คมชัด while viewing a saved quotation", () => {
  it("prints at once and saves nothing — whatever it lacks, nothing is asked", async () => {
    await openViewOnly();
    fireEvent.click(printButton());
    expect(printSpy).toHaveBeenCalledTimes(1);
    expect(posts).toHaveLength(0);
    expect(screen.queryByText("ยังขาดข้อมูลบางอย่าง")).toBeNull();
    expect(html2canvas).not.toHaveBeenCalled();
    expect(pdfSave).not.toHaveBeenCalled();
    expect(screen.queryByText("ดาวน์โหลดเรียบร้อย ✅")).toBeNull();
  });
});

// ── The name "Save as PDF" suggests ─────────────────────────────────────────
// Chrome names the file after document.title, so the title reads {number}_{item}_{company}
// (what the image download names its file, minus .pdf) for the time of the print. The
// expected names below are written out from what each test types or loads.
describe("the file name Save as PDF suggests", () => {
  const docNo = () => (field("เลขที่ (No.)") as HTMLInputElement).value;
  const company = () => field("บริษัทลูกค้า");
  const fire = (type: "beforeprint" | "afterprint") => window.dispatchEvent(new Event(type));
  /** The document title as a print would see it: beforeprint, read, afterprint. */
  function titleDuringPrint(): string {
    fire("beforeprint");
    const title = document.title;
    fire("afterprint");
    return title;
  }
  /** The saved quotation's name, written out: its number, its one item, its company. */
  const SAVED_FILE = "QT031126-31_เครื่องชั่ง_บริษัท ทดสอบ";

  it("editing: the title is {number}_{item}_{contact} while print() runs, and is put back at afterprint", async () => {
    await openNew();
    fillComplete(); // contact คุณลูกค้า, item เครื่องชั่ง, no company
    const no = docNo();
    fireEvent.click(printButton());
    await waitFor(() => expect(printSpy).toHaveBeenCalledTimes(1));
    expect(titleAtPrint).toEqual([`${no}_เครื่องชั่ง_คุณลูกค้า`]);
    window.dispatchEvent(new Event("afterprint"));
    expect(document.title).toBe(PAGE_TITLE);
  });

  it("viewing a saved quotation: the same, with its company", async () => {
    await openViewOnly();
    fireEvent.click(printButton());
    expect(titleAtPrint).toEqual([SAVED_FILE]);
    window.dispatchEvent(new Event("afterprint"));
    expect(document.title).toBe(PAGE_TITLE);
  });

  it("the number is made file-safe: a slash becomes a space", async () => {
    await openNew();
    fillComplete();
    fireEvent.change(field("เลขที่ (No.)"), { target: { value: "QT 12/3" } });
    fireEvent.click(printButton());
    await waitFor(() => expect(printSpy).toHaveBeenCalledTimes(1));
    expect(titleAtPrint).toEqual(["QT 12 3_เครื่องชั่ง_คุณลูกค้า"]);
  });

  it("plain Ctrl+P (no button): beforeprint sets the title, afterprint puts it back — editing and viewing", async () => {
    const edit = await openNew();
    const no = docNo();
    expect(document.title).toBe(PAGE_TITLE);
    window.dispatchEvent(new Event("beforeprint"));
    // A new quotation with nothing typed yet: only its number.
    expect(document.title).toBe(no);
    window.dispatchEvent(new Event("afterprint"));
    expect(document.title).toBe(PAGE_TITLE);
    edit.unmount();

    await openViewOnly();
    window.dispatchEvent(new Event("beforeprint"));
    expect(document.title).toBe(SAVED_FILE);
    window.dispatchEvent(new Event("afterprint"));
    expect(document.title).toBe(PAGE_TITLE);
  });

  it("the button AND the browser's own beforeprint: the first title is the one remembered", async () => {
    await openViewOnly();
    fireEvent.click(printButton());
    window.dispatchEvent(new Event("beforeprint"));
    window.dispatchEvent(new Event("afterprint"));
    expect(document.title).toBe(PAGE_TITLE);
  });

  it("follows the number as it is typed", async () => {
    await openNew();
    fireEvent.change(field("เลขที่ (No.)"), { target: { value: "QT-AAA-1" } });
    window.dispatchEvent(new Event("beforeprint"));
    expect(document.title).toBe("QT-AAA-1");
    window.dispatchEvent(new Event("afterprint"));
    fireEvent.change(field("เลขที่ (No.)"), { target: { value: "QT-BBB-2" } });
    window.dispatchEvent(new Event("beforeprint"));
    expect(document.title).toBe("QT-BBB-2");
  });

  it("follows the item's name and the company as they are typed — the company wins over the contact, a cleared one gives way to it", async () => {
    await openNew();
    fireEvent.change(field("เลขที่ (No.)"), { target: { value: "QT101226-1" } });
    expect(titleDuringPrint()).toBe("QT101226-1");

    fireEvent.change(nameInput(), { target: { value: "เครื่องวัดความหนา" } });
    expect(titleDuringPrint()).toBe("QT101226-1_เครื่องวัดความหนา");

    fireEvent.change(field("ชื่อผู้ติดต่อ"), { target: { value: "คุณสมชาย" } });
    expect(titleDuringPrint()).toBe("QT101226-1_เครื่องวัดความหนา_คุณสมชาย");

    fireEvent.change(company(), { target: { value: "บริษัท เอ จำกัด" } });
    expect(titleDuringPrint()).toBe("QT101226-1_เครื่องวัดความหนา_บริษัท เอ จำกัด");

    // Retyped item: the name follows.
    fireEvent.change(nameInput(), { target: { value: "เครื่องชั่ง" } });
    expect(titleDuringPrint()).toBe("QT101226-1_เครื่องชั่ง_บริษัท เอ จำกัด");

    fireEvent.change(company(), { target: { value: "" } });
    expect(titleDuringPrint()).toBe("QT101226-1_เครื่องชั่ง_คุณสมชาย");
    expect(document.title).toBe(PAGE_TITLE);
  });

  it("several items: the first named one and how many more, and a blank line is not counted", async () => {
    await openNew();
    fireEvent.change(field("เลขที่ (No.)"), { target: { value: "QT101226-1" } });
    fireEvent.change(company(), { target: { value: "บริษัท เอ จำกัด" } });
    fireEvent.change(nameInput(), { target: { value: "เครื่องวัดความหนา" } });
    expect(titleDuringPrint()).toBe("QT101226-1_เครื่องวัดความหนา_บริษัท เอ จำกัด");

    const add = () => fireEvent.click(document.getElementById("quote-add-item")!);
    const names = () => screen.getAllByPlaceholderText("ชื่อเครื่อง / รุ่น") as HTMLInputElement[];

    add(); // a second line, still blank
    expect(names()).toHaveLength(2);
    expect(titleDuringPrint()).toBe("QT101226-1_เครื่องวัดความหนา_บริษัท เอ จำกัด");

    fireEvent.change(names()[1], { target: { value: "เครื่องชั่ง" } });
    expect(titleDuringPrint()).toBe("QT101226-1_เครื่องวัดความหนา และอีก 1 รายการ_บริษัท เอ จำกัด");

    add();
    add(); // a third and a fourth; only the third gets a name
    fireEvent.change(names()[2], { target: { value: "ตุ้มน้ำหนัก" } });
    expect(names()).toHaveLength(4);
    expect(titleDuringPrint()).toBe("QT101226-1_เครื่องวัดความหนา และอีก 2 รายการ_บริษัท เอ จำกัด");
  });

  it("a beforeprint fired right after the page appeared already finds the name (no waiting for anything to settle)", async () => {
    window.history.replaceState(null, "", "/quotation?id=qsaved&view=1");
    render(<QuotationPage />);
    await waitFor(() => expect(sheet().textContent).toContain(SAVED.docNo));
    // No settle(), no extra render: the print comes the moment the paper is there.
    window.dispatchEvent(new Event("beforeprint"));
    expect(document.title).toBe(SAVED_FILE);
    window.dispatchEvent(new Event("afterprint"));
    expect(document.title).toBe(PAGE_TITLE);
  });

  it("typing while nothing prints leaves the page's own title alone; a print that is under way while typing is given back whole", async () => {
    await openNew();
    fireEvent.change(field("เลขที่ (No.)"), { target: { value: "QT-AAA-1" } });
    expect(document.title).toBe(PAGE_TITLE);
    fireEvent.change(nameInput(), { target: { value: "เครื่องชั่ง" } });
    expect(document.title).toBe(PAGE_TITLE);
    fireEvent.change(company(), { target: { value: "บริษัท เอ" } });
    expect(document.title).toBe(PAGE_TITLE);

    window.dispatchEvent(new Event("beforeprint"));
    expect(document.title).toBe("QT-AAA-1_เครื่องชั่ง_บริษัท เอ");
    // Typing during the print must not make the changed title the one given back.
    fireEvent.change(company(), { target: { value: "บริษัท บี" } });
    window.dispatchEvent(new Event("afterprint"));
    expect(document.title).toBe(PAGE_TITLE);
  });

  it("leaving the page during a print gives the old title back, and the listeners go", async () => {
    const utils = await openViewOnly();
    window.dispatchEvent(new Event("beforeprint"));
    expect(document.title).toBe(SAVED_FILE);
    utils.unmount();
    expect(document.title).toBe(PAGE_TITLE);
    window.dispatchEvent(new Event("beforeprint"));
    expect(document.title).toBe(PAGE_TITLE);
  });

  it("nothing is touched until a print: the title is the page's own while editing", async () => {
    await openNew();
    fillComplete();
    expect(document.title).toBe(PAGE_TITLE);
  });

  it("the image download names its file the same — {number}_{item}_{company}.pdf — viewing a saved quotation", async () => {
    await openViewOnly();
    fireEvent.click(screen.getByRole("button", { name: /^ดาวน์โหลด PDF/ }));
    await waitFor(() => expect(pdfSave).toHaveBeenCalledTimes(1));
    expect(pdfSave.mock.calls[0][0]).toBe("QT031126-31_เครื่องชั่ง_บริษัท ทดสอบ.pdf");
    // …and that download does not touch the title.
    expect(document.title).toBe(PAGE_TITLE);
  });

  it("…and editing: บันทึก + ดาวน์โหลด PDF saves the file under the same name as the print would", async () => {
    await openNew();
    fillComplete();
    fireEvent.change(company(), { target: { value: "บริษัท เอ จำกัด" } });
    const no = docNo();
    fireEvent.click(downloadButton());
    await waitFor(() => expect(pdfSave).toHaveBeenCalledTimes(1));
    expect(pdfSave.mock.calls[0][0]).toBe(`${no}_เครื่องชั่ง_บริษัท เอ จำกัด.pdf`);
    expect(titleDuringPrint()).toBe(`${no}_เครื่องชั่ง_บริษัท เอ จำกัด`);
  });
});

// ── The print stylesheet ────────────────────────────────────────────────────
/** All the <style> text on the page. */
const styleText = () => Array.from(document.querySelectorAll("style")).map((s) => s.textContent || "").join("\n");
/** What is inside `@media print { … }` (brace-balanced), comments left out. */
function printCss(): string {
  const css = styleText();
  const start = css.indexOf("@media print");
  expect(start, "no @media print in the page's <style>").toBeGreaterThanOrEqual(0);
  const open = css.indexOf("{", start);
  let depth = 0;
  for (let i = open; i < css.length; i++) {
    if (css[i] === "{") depth++;
    else if (css[i] === "}" && --depth === 0) return css.slice(open + 1, i).replace(/\/\*[\s\S]*?\*\//g, "");
  }
  throw new Error("@media print is not closed");
}
/** The declarations of the first rule in the print CSS whose selector contains `selector`. */
function ruleFor(selector: string): string {
  const css = printCss();
  let from = 0;
  for (;;) {
    const at = css.indexOf(selector, from);
    if (at < 0) throw new Error(`no print rule for ${selector}`);
    const open = css.indexOf("{", at);
    const close = css.indexOf("}", open);
    // The selector must be what precedes this block, not text inside another one.
    if (!css.slice(at, open).includes(";") && !css.slice(at, open).includes("}")) return css.slice(open + 1, close);
    from = at + selector.length;
  }
}

describe("the print stylesheet", () => {
  it("is inside @media print only — the screen's rules for the sheet and its pane are not touched", async () => {
    await openNew();
    // With a customer's name missing the page adds its own print rules (the paper then says it cannot
    // be printed — quotationRequiredNames); this is about the sheet's stylesheet, so the customer is named.
    nameTheCustomer();
    const css = styleText();
    const outside = css.slice(0, css.indexOf("@media print"));
    expect(outside).not.toContain("#quote-sheet");
    expect(outside).not.toContain("#quote-preview-pane");
    expect(outside).not.toContain("data-fit");
    // Nothing after the print block either (it is the last thing in the style).
    expect(css.replace(printCssWithWrapper(), "").includes("#quote-sheet")).toBe(false);
  });

  it("A4 with no page margin, as the accounting papers do", async () => {
    await openNew();
    expect(printCss()).toMatch(/@page\s*\{\s*size:\s*A4;\s*margin:\s*0;?\s*\}/);
  });

  it("hides everything but the sheet by visibility, and nothing fixed or sticky is left over it", async () => {
    await openNew();
    const css = printCss();
    expect(css).toMatch(/body \*\s*\{[^}]*visibility:\s*hidden\s*!important/);
    expect(css).toMatch(/#quote-sheet,\s*#quote-sheet \*\s*\{[^}]*visibility:\s*visible\s*!important/);
    // The toolbar (.no-print: sticky), the summary bar (sticky) and the form take no room on the paper.
    expect(css).toMatch(/\.no-print[^{]*\{[^}]*display:\s*none\s*!important/);
    expect(css).toMatch(/#quote-edit-pane[^{]*\{[^}]*display:\s*none\s*!important/);
  });

  it("puts the sheet at the page's corner, 210 mm wide, with no shadow, border or rounding", async () => {
    await openNew();
    const rule = ruleFor("#quote-sheet {");
    expect(rule).toMatch(/position:\s*absolute\s*!important/);
    expect(rule).toMatch(/left:\s*0/);
    expect(rule).toMatch(/top:\s*0/);
    expect(rule).toMatch(/width:\s*210mm\s*!important/);
    expect(rule).toMatch(/box-shadow:\s*none\s*!important/);
    expect(rule).toMatch(/border-radius:\s*0\s*!important/);
    expect(rule).toMatch(/border-color:\s*transparent\s*!important/);
    expect(rule).toMatch(/box-decoration-break:\s*clone/);
    // The sheet is a screen-size box (min-height 297mm): on paper that would push a
    // one-page quotation onto a blank second page.
    expect(rule).toMatch(/min-height:\s*0\s*!important/);
  });

  it("undoes step E's layout: the off-screen pane comes back, the fit-to-width scale goes", async () => {
    await openNew();
    const pane = ruleFor("#quote-preview-pane {");
    for (const d of [/position:\s*static/, /left:\s*auto/, /top:\s*auto/, /width:\s*auto/, /max-height:\s*none/, /overflow:\s*visible/]) {
      expect(pane).toMatch(d);
    }
    expect(pane.match(/!important/g)?.length).toBeGreaterThanOrEqual(6);
    const fit = ruleFor('[data-fit="inner"]');
    expect(fit).toMatch(/transform:\s*none\s*!important/);
    expect(fit).toMatch(/width:\s*auto\s*!important/);
    const outer = ruleFor('[data-fit="outer"]');
    expect(outer).toMatch(/width:\s*auto\s*!important/);
    expect(outer).toMatch(/height:\s*auto\s*!important/);
  });

  it("repeats the table header on every page and keeps a row, the signatures and the totals whole", async () => {
    await openNew();
    const css = printCss();
    expect(css).toMatch(/#quote-sheet thead\s*\{[^}]*display:\s*table-header-group/);
    expect(css).toMatch(/#quote-tbody tr[^{]*\{[^}]*break-inside:\s*avoid/);
    expect(css).toMatch(/#quote-signatures[^{]*\{[^}]*break-inside:\s*avoid/);
    expect(css).toMatch(/#quote-footer[^{]*\{[^}]*break-inside:\s*avoid/);
    // The signatures stay with the totals …
    expect(ruleFor("#quote-footer { break-after")).toMatch(/break-after:\s*avoid/);
    // … but NOT "avoid" on the table: with it Chrome split the totals block in two
    // (headless print, step G) — the table's end is left to break freely.
    expect(css).not.toMatch(/#quote-table[^{]*\{[^}]*break-after/);
  });

  it("FitToWidth marks its two wrappers, and the sheet sits inside both", async () => {
    await openNew();
    const inner = sheet().parentElement!;
    const outer = inner.parentElement!;
    expect(inner.getAttribute("data-fit")).toBe("inner");
    expect(outer.getAttribute("data-fit")).toBe("outer");
    expect(document.getElementById("quote-preview-pane")!.contains(outer)).toBe(true);
    // The probe keeps its own mark.
    expect(document.querySelector('[data-fit="probe"]')).not.toBeNull();
  });

  it("the sheet itself got no new class, style or content (the PDF clones it and measures it)", async () => {
    await openNew();
    expect(sheet().className).toBe("bg-white shadow-lg border border-gray-200 rounded-sm mx-auto text-gray-900");
    for (const id of ["quote-sheet", "quote-tbody", "quote-header", "quote-customer-info", "quote-table", "quote-footer", "quote-signatures"]) {
      expect(document.getElementById(id), id).not.toBeNull();
    }
    expect(sheet().textContent).not.toContain("พิมพ์");
  });
});

/** The whole `@media print { … }` text, for cutting it out of the style. */
function printCssWithWrapper(): string {
  const css = styleText();
  const start = css.indexOf("@media print");
  return css.slice(start, css.indexOf("{", start) + 1 + printCss().length + 1);
}
