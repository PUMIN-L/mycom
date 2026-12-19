/**
 * The quotation paper's ส่วนลด column is cut from what goes OUT when no line has a discount (the owner, 2026-12-16):
 *
 *   "ถ้ามีใส่ส่วนลดท้ายใบ และในรายการแต่ละอันไม่มีส่วนลด ให้เอา ส่วนลดในตารางออก และถ้าไม่ใส่ส่วนลดเลยในแต่ละรายการสักรายการเดียว
 *    ก็ให้เอาส่วนลดออก ตอนทำให้โชว์ก่อนแต่พอตอนเซฟหรือตอนพิมพ์ ให้ตัดออก"
 *
 *  - while the quotation is being MADE (the editor) the column shows, whatever the lines hold;
 *  - the print (the button's window.print) and the image PDF (paperToPdf) are made WITHOUT it when every line's discount comes to 0 —
 *    the paper is switched to its output form for the time, the sheets cut again without the column, and switched back;
 *  - viewing a saved quotation shows the paper as it prints: without the column too;
 *  - one line WITH a discount anywhere keeps the column everywhere;
 *  - the bill discount (ส่วนลดท้ายใบ) has nothing to do with it: its "หักส่วนลด" row still prints.
 *
 * `paperToPdf` and `measureBillingPaper` are mocked: what is pinned is what the paper LOOKED LIKE at the moment each was called.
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

/** What the paper looked like at the moment it was handed to paperToPdf: the headings of its sheet and of its measuring copy, its totals rows. */
interface PaperSnapshot {
  heads: (string | null)[];
  measuringHeads: (string | null)[];
  totals: { key: string | null; text: string | null }[];
}
const pdf = vi.hoisted(() => ({ save: vi.fn(), seen: [] as unknown[], fail: false }));
vi.mock("@/app/quotation/paperPdf", () => ({
  paperToPdf: async (paper: HTMLElement) => {
    const headsIn = (scope: string) => [...(paper.querySelector(`${scope} table.bn-items`)?.querySelectorAll("thead th") ?? [])].map((th) => th.textContent);
    pdf.seen.push({
      heads: headsIn('[data-testid="quotation-copy-original"]'),
      measuringHeads: headsIn('[data-testid="quotation-measurer"]'),
      totals: [...paper.querySelectorAll('[data-testid="quotation-copy-original"] [data-testid="quotation-paper-totals"] [data-row]')].map((r) => ({
        key: r.getAttribute("data-row"),
        text: r.textContent,
      })),
    });
    if (pdf.fail) throw new Error("the PDF could not be made");
    return { save: pdf.save };
  },
}));

/** How many columns the measuring copy had each time the paper was measured (the sheets are cut from that measure). */
const measured = vi.hoisted(() => ({ columns: [] as number[] }));
vi.mock("@/app/accounting/billing-notes/measureBillingPaper", () => ({
  measureBillingPaper: (root?: HTMLElement) => {
    if (root) measured.columns.push(root.querySelector("table.bn-items thead tr")?.children.length ?? 0);
    return null;
  },
}));

import QuotationPage from "@/app/quotation/page";

// ── Fixtures ────────────────────────────────────────────────────────────────
const LINE = { id: "i1", name: "เครื่องชั่ง", description: "", imageUrl: "", imageUploaded: false, qty: 1, unit: "เครื่อง", unitPrice: 1000 };
/** A complete quotation (nothing is asked before a save, a print or a download) whose lines and bill discount `over` sets. Its note is filled:
 *  an empty หมายเหตุ is listed as a problem since 2026-12-19, and the print / PDF would ask first. */
const record = (id: string, docNo: string, over: Record<string, unknown>) => ({
  id,
  docNo,
  data: {
    docNo, docDate: "2026-11-03", validDays: 30,
    sellerName: "คุณสมศรี", sellerPhone: "", sellerEmail: "",
    companyPhone: "", companyEmail: "", companyTaxId: "",
    customerContact: "คุณลูกค้า", customerCompany: "บริษัท ทดสอบ", customerAddress: "", customerPhone: "", customerEmail: "",
    items: [LINE],
    discount: 0, discountType: "amount", vatEnabled: true, conditions: [], note: "ขอบคุณครับ",
    ...over,
  },
});
const RECORDS: Record<string, ReturnType<typeof record>> = {
  qplain: record("qplain", "QT161226-1", {}),
  // A line with a discount of 100.00.
  qline: record("qline", "QT161226-2", { items: [{ ...LINE, discount: 100, discountType: "amount" }, { ...LINE, id: "i2", name: "ตุ้มน้ำหนัก" }] }),
  // A bill discount of 50.00 and no line discount.
  qbill: record("qbill", "QT161226-3", { discount: 50, discountType: "amount" }),
  // A discount typed on the line that comes to nothing: 0 %.
  qzero: record("qzero", "QT161226-4", { items: [{ ...LINE, discount: 0, discountType: "percent" }] }),
};

function installFetch() {
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const json = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body });
    if (url === "/api/quotations" && init?.method === "POST") return json({ ok: true });
    const id = url.replace("/api/quotations/", "");
    if (url.startsWith("/api/quotations/") && RECORDS[id]) return json(RECORDS[id]);
    if (url === "/api/quotations/company-defaults") return json({ error: "x" }, 500);
    if (url === "/api/product-specs") return json({ data: [] });
    return json([]);
  }));
}

// ── Reading the page ────────────────────────────────────────────────────────
const paperEl = () => document.querySelector<HTMLElement>('#quote-paper [data-testid="quotation-paper"]')!;
const headsIn = (scope: string) => [...(paperEl().querySelector(`${scope} table.bn-items`)?.querySelectorAll("thead th") ?? [])].map((th) => th.textContent);
/** The headings of the paper's sheet on screen. */
const heads = () => headsIn('[data-testid="quotation-copy-original"]');
const measuringHeads = () => headsIn('[data-testid="quotation-measurer"]');
const SEVEN = ["#", "รายละเอียด", "จำนวน", "", "ราคาต่อหน่วย", "ส่วนลด", "มูลค่า"];
const SIX = ["#", "รายละเอียด", "จำนวน", "", "ราคาต่อหน่วย", "มูลค่า"];
const totalRows = () => [...paperEl().querySelectorAll('[data-testid="quotation-copy-original"] [data-testid="quotation-paper-totals"] [data-row]')].map((r) => r.getAttribute("data-row"));
// The print button, whatever its label says (the labels have their own tests, in quotationPrint).
const printButton = () => screen.getByRole("button", { name: /^พิมพ์/ }) as HTMLButtonElement;
const downloadButton = () => screen.getByRole("button", { name: /ดาวน์โหลด PDF/ }) as HTMLButtonElement;

async function open(id: string, view = false) {
  window.history.replaceState(null, "", `/quotation?id=${id}${view ? "&view=1" : ""}`);
  const utils = render(<QuotationPage />);
  await waitFor(() => expect(paperEl().textContent).toContain(RECORDS[id].docNo));
  return utils;
}
const openEditing = (id: string) => open(id);
const openViewing = (id: string) => open(id, true);

/** What the paper looked like when window.print() was called, one per call. */
let atPrint: PaperSnapshot[] = [];
let printSpy: ReturnType<typeof vi.spyOn>;
/** What window.print() does besides noting the paper — the tests set it (fire `afterprint` as a browser does, change the paper…). */
let duringPrint: () => void = () => {};
function snapshot(): PaperSnapshot {
  return {
    heads: heads(),
    measuringHeads: measuringHeads(),
    totals: [...paperEl().querySelectorAll('[data-testid="quotation-copy-original"] [data-testid="quotation-paper-totals"] [data-row]')].map((r) => ({
      key: r.getAttribute("data-row"),
      text: r.textContent,
    })),
  };
}
const seenByPdf = () => pdf.seen as PaperSnapshot[];

beforeEach(() => {
  window.localStorage.clear();
  nav.push.mockClear();
  nav.replace.mockClear();
  pdf.save.mockClear();
  pdf.seen = [];
  pdf.fail = false;
  measured.columns = [];
  atPrint = [];
  duringPrint = () => {};
  printSpy = vi.spyOn(window, "print").mockImplementation(() => {
    atPrint.push(snapshot());
    duringPrint();
  });
  installFetch();
});
afterEach(() => {
  cleanup();
  printSpy.mockRestore();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

// ── While the quotation is being made ───────────────────────────────────────
describe("editing: the column shows, whatever the lines hold", () => {
  it("no line has a discount: ส่วนลด is still on the paper on screen (the sheet and the measuring copy)", async () => {
    await openEditing("qplain");
    expect(heads()).toEqual(SEVEN);
    expect(measuringHeads()).toEqual(SEVEN);
  });

  it("a bill discount and no line discount: still shown", async () => {
    await openEditing("qbill");
    expect(heads()).toContain("ส่วนลด");
  });

  it("a line with a discount: shown", async () => {
    await openEditing("qline");
    expect(heads()).toEqual(SEVEN);
  });

  it("the editor's own discount boxes are untouched — the line's ส่วนลดรายการนี้ is still in the form", async () => {
    await openEditing("qplain");
    expect(document.querySelector(".quote-form")!.textContent).toContain("ส่วนลดรายการนี้");
  });
});

// ── Viewing a saved quotation: the paper as it prints ───────────────────────
describe("viewing a saved quotation shows the paper as it prints", () => {
  it("no line has a discount: no ส่วนลด column on screen — the sheet and the measuring copy have six columns", async () => {
    await openViewing("qplain");
    expect(heads()).toEqual(SIX);
    expect(measuringHeads()).toEqual(SIX);
  });

  it("a line that holds a discount worth 0 counts as none", async () => {
    await openViewing("qzero");
    expect(heads()).toEqual(SIX);
  });

  it("a bill discount and no line discount: no column, and the หักส่วนลด row is there", async () => {
    await openViewing("qbill");
    expect(heads()).toEqual(SIX);
    expect(totalRows()).toContain("discount");
  });

  it("a line with a discount: the column stays", async () => {
    await openViewing("qline");
    expect(heads()).toEqual(SEVEN);
  });
});

// ── The image PDF ───────────────────────────────────────────────────────────
describe("บันทึก + ดาวน์โหลด PDF: the paper is cut without the column for the PDF, and the column comes back", () => {
  it("no line discount: at the moment paperToPdf is called the paper has NO ส่วนลด — then the column is back on screen", async () => {
    await openEditing("qplain");
    expect(heads()).toEqual(SEVEN);
    fireEvent.click(downloadButton());
    await waitFor(() => expect(pdf.save).toHaveBeenCalledTimes(1));
    expect(seenByPdf()).toHaveLength(1);
    expect(seenByPdf()[0].heads).toEqual(SIX);
    expect(seenByPdf()[0].measuringHeads).toEqual(SIX);
    await waitFor(() => expect(heads()).toEqual(SEVEN));
    expect(measuringHeads()).toEqual(SEVEN);
  });

  it("the sheets are MEASURED without the column too (the PDF is cut where that measure cuts) — and with it again after", async () => {
    await openEditing("qplain");
    expect(measured.columns.at(-1)).toBe(7);
    fireEvent.click(downloadButton());
    await waitFor(() => expect(pdf.save).toHaveBeenCalledTimes(1));
    // Somewhere between the click and the PDF the paper was measured with six columns…
    expect(measured.columns).toContain(6);
    // …and once the column is back, with seven again.
    await waitFor(() => expect(measured.columns.at(-1)).toBe(7));
  });

  it("a bill discount and no line discount: the column goes, the หักส่วนลด row still prints", async () => {
    await openEditing("qbill");
    fireEvent.click(downloadButton());
    await waitFor(() => expect(pdf.save).toHaveBeenCalledTimes(1));
    const seen = seenByPdf()[0];
    expect(seen.heads).toEqual(SIX);
    const discount = seen.totals.find((r) => r.key === "discount");
    expect(discount?.text).toContain("หักส่วนลด");
    expect(discount?.text).toContain("50.00");
    expect(seen.totals.map((r) => r.key)).toEqual(["subtotal", "discount", "vat", "grand", "payable"]);
    await waitFor(() => expect(heads()).toEqual(SEVEN));
  });

  it("a line with a discount: the column stays in the PDF and on screen", async () => {
    await openEditing("qline");
    fireEvent.click(downloadButton());
    await waitFor(() => expect(pdf.save).toHaveBeenCalledTimes(1));
    expect(seenByPdf()[0].heads).toEqual(SEVEN);
    expect(heads()).toEqual(SEVEN);
  });

  it("a line whose discount comes to 0 counts as none: no column in the PDF", async () => {
    await openEditing("qzero");
    fireEvent.click(downloadButton());
    await waitFor(() => expect(pdf.save).toHaveBeenCalledTimes(1));
    expect(seenByPdf()[0].heads).toEqual(SIX);
  });

  it("viewing a saved quotation: the PDF has no column either, and the paper on screen never had it", async () => {
    await openViewing("qplain");
    fireEvent.click(downloadButton());
    await waitFor(() => expect(pdf.save).toHaveBeenCalledTimes(1));
    expect(seenByPdf()[0].heads).toEqual(SIX);
    expect(heads()).toEqual(SIX);
  });

  it("a PDF that fails still gives the column back (and the admin is told)", async () => {
    pdf.fail = true;
    await openEditing("qplain");
    fireEvent.click(downloadButton());
    expect(await screen.findByText(/สร้าง PDF ไม่สำเร็จ/)).toBeInTheDocument();
    expect(seenByPdf()[0].heads).toEqual(SIX);
    expect(pdf.save).not.toHaveBeenCalled();
    await waitFor(() => expect(heads()).toEqual(SEVEN));
  });

  it("a save that does not land makes no PDF — and the column was never taken off", async () => {
    await openEditing("qplain");
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 500, json: async () => ({ error: "boom" }) })));
    fireEvent.click(downloadButton());
    expect(await screen.findByText(/บันทึกใบเสนอราคาไม่สำเร็จ จึงยังไม่ได้สร้าง PDF/)).toBeInTheDocument();
    expect(seenByPdf()).toHaveLength(0);
    expect(heads()).toEqual(SEVEN);
  });
});

// ── The print ───────────────────────────────────────────────────────────────
describe("the print: the paper is cut without the column when window.print() is called, and the column comes back after", () => {
  it("editing, no line discount: no ส่วนลด at the moment window.print() runs (sheet and measuring copy) — and it is back after afterprint", async () => {
    await openEditing("qplain");
    expect(heads()).toEqual(SEVEN);
    // A browser fires afterprint when the dialog is closed.
    duringPrint = () => window.dispatchEvent(new Event("afterprint"));
    fireEvent.click(printButton());
    await waitFor(() => expect(printSpy).toHaveBeenCalledTimes(1));
    expect(atPrint[0].heads).toEqual(SIX);
    expect(atPrint[0].measuringHeads).toEqual(SIX);
    await waitFor(() => expect(heads()).toEqual(SEVEN));
    expect(measuringHeads()).toEqual(SEVEN);
  });

  it("a browser whose window.print() returns with no afterprint at all: the column comes back all the same", async () => {
    await openEditing("qplain");
    fireEvent.click(printButton());
    await waitFor(() => expect(printSpy).toHaveBeenCalledTimes(1));
    expect(atPrint[0].heads).toEqual(SIX);
    await waitFor(() => expect(heads()).toEqual(SEVEN));
  });

  it("switching back twice is harmless: an afterprint that comes AFTER the paper is already back changes nothing", async () => {
    await openEditing("qplain");
    fireEvent.click(printButton());
    await waitFor(() => expect(printSpy).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(heads()).toEqual(SEVEN));
    const columnsBefore = measured.columns.length;
    window.dispatchEvent(new Event("afterprint"));
    window.dispatchEvent(new Event("afterprint"));
    expect(heads()).toEqual(SEVEN);
    // Nothing was switched, so the paper was not measured again.
    expect(measured.columns.length).toBe(columnsBefore);
  });

  it("the browser's own beforeprint, fired when the dialog opens, measures the paper WITHOUT the column (it comes after the switch)", async () => {
    await openEditing("qplain");
    // What a browser does when it opens the dialog: fire beforeprint (the paper measures itself again), THEN take the page as it is.
    let measuredAgain = false;
    let lastMeasureInsidePrint = 0;
    duringPrint = () => {
      const before = measured.columns.length;
      window.dispatchEvent(new Event("beforeprint"));
      measuredAgain = measured.columns.length > before;
      lastMeasureInsidePrint = measured.columns.at(-1) ?? 0;
    };
    fireEvent.click(printButton());
    await waitFor(() => expect(printSpy).toHaveBeenCalledTimes(1));
    // It really did measure again, and with the columns of the output.
    expect(measuredAgain).toBe(true);
    expect(lastMeasureInsidePrint).toBe(6);
    await waitFor(() => expect(heads()).toEqual(SEVEN));
  });

  it("with the font still arriving the paper is already cut without the column when the dialog finally opens", async () => {
    const realFonts = Object.getOwnPropertyDescriptor(document, "fonts");
    let resolveFonts: () => void = () => {};
    const ready = new Promise<void>((resolve) => {
      resolveFonts = resolve;
    });
    Object.defineProperty(document, "fonts", { configurable: true, value: { status: "loading", ready, addEventListener() {}, removeEventListener() {} } });
    try {
      await openEditing("qplain");
      fireEvent.click(printButton());
      await waitFor(() => expect(heads()).toEqual(SIX));
      expect(printSpy).not.toHaveBeenCalled();
      resolveFonts();
      await waitFor(() => expect(printSpy).toHaveBeenCalledTimes(1));
      expect(atPrint[0].heads).toEqual(SIX);
      await waitFor(() => expect(heads()).toEqual(SEVEN));
    } finally {
      if (realFonts) Object.defineProperty(document, "fonts", realFonts);
      else delete (document as unknown as { fonts?: unknown }).fonts;
    }
  });

  it("a bill discount and no line discount: the column goes, the หักส่วนลด row still prints", async () => {
    await openEditing("qbill");
    fireEvent.click(printButton());
    await waitFor(() => expect(printSpy).toHaveBeenCalledTimes(1));
    expect(atPrint[0].heads).toEqual(SIX);
    expect(atPrint[0].totals.map((r) => r.key)).toEqual(["subtotal", "discount", "vat", "grand", "payable"]);
    expect(atPrint[0].totals.find((r) => r.key === "discount")?.text).toContain("หักส่วนลด");
    await waitFor(() => expect(heads()).toEqual(SEVEN));
  });

  it("a line with a discount: the column stays at print, and on screen after", async () => {
    await openEditing("qline");
    fireEvent.click(printButton());
    await waitFor(() => expect(printSpy).toHaveBeenCalledTimes(1));
    expect(atPrint[0].heads).toEqual(SEVEN);
    expect(heads()).toEqual(SEVEN);
  });

  it("viewing, no line discount: the paper on screen has no column and prints without it", async () => {
    await openViewing("qplain");
    expect(heads()).toEqual(SIX);
    fireEvent.click(printButton());
    expect(printSpy).toHaveBeenCalledTimes(1);
    expect(atPrint[0].heads).toEqual(SIX);
    expect(heads()).toEqual(SIX);
  });

  it("viewing, a line with a discount: the column stays at print", async () => {
    await openViewing("qline");
    fireEvent.click(printButton());
    expect(printSpy).toHaveBeenCalledTimes(1);
    expect(atPrint[0].heads).toEqual(SEVEN);
  });

  it("a save that fails prints nothing — and the column was never taken off", async () => {
    await openEditing("qplain");
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 500, json: async () => ({ error: "boom" }) })));
    fireEvent.click(printButton());
    expect(await screen.findByText(/บันทึกใบเสนอราคาไม่สำเร็จ จึงยังไม่ได้พิมพ์/)).toBeInTheDocument();
    expect(printSpy).not.toHaveBeenCalled();
    expect(heads()).toEqual(SEVEN);
  });

  it("the column is never part of what is saved: the saved document is the quotation as it was", async () => {
    await openEditing("qplain");
    fireEvent.click(printButton());
    await waitFor(() => expect(printSpy).toHaveBeenCalledTimes(1));
    const posts = vi.mocked(fetch).mock.calls.filter(([url, init]) => url === "/api/quotations" && init?.method === "POST");
    expect(posts).toHaveLength(1);
    expect(String(posts[0][1]!.body)).not.toMatch(/forOutput|discountColumn/);
  });
});
