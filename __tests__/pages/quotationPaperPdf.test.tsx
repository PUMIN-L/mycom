/**
 * `paperToPdf` (app/quotation/paperPdf.ts) — "บันทึก + ดาวน์โหลด PDF": the quotation paper as an image PDF, ONE A4 page per sheet
 * of the original, cut exactly where the paper cuts itself (no hand-made pagination any more). Each sheet is cloned into an
 * off-screen container that carries the paper's classes — so its stylesheet applies and the screen's scale does not — rasterised
 * with html2canvas-pro and placed with jsPDF.
 *
 * html2canvas-pro and jspdf are mocked, as the page's tests do: what is pinned here is WHICH elements are rasterised, in WHAT
 * surroundings, and WHERE each image lands — not the pixels.
 */
import { render, cleanup } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const mocks = vi.hoisted(() => ({
  html2canvas: vi.fn(),
  addImage: vi.fn(),
  addPage: vi.fn(),
  construct: vi.fn(),
}));

vi.mock("html2canvas-pro", () => ({ default: (...args: unknown[]) => mocks.html2canvas(...args) }));
vi.mock("jspdf", () => ({
  jsPDF: class {
    internal = { pageSize: { getWidth: () => 210, getHeight: () => 297 } };
    constructor(options: unknown) {
      mocks.construct(options);
    }
    addImage(...args: unknown[]) {
      mocks.addImage(...args);
    }
    addPage() {
      mocks.addPage();
    }
  },
}));
vi.mock("@/app/accounting/billing-notes/measureBillingPaper", () => ({ measureBillingPaper: vi.fn(() => null) }));

import { paperToPdf } from "@/app/quotation/paperPdf";
import QuotationPaper from "@/app/quotation/QuotationPaper";
import { BILLING_SHEET } from "@/app/lib/accounting/billingPages";
import type { QuoteState } from "@/app/quotation/quoteTypes";

/** What was true of each element at the moment html2canvas was handed it (the clone is taken off the page again after). */
interface Seen {
  el: HTMLElement;
  parentIsInBody: boolean;
  parentClass: string;
  parentWidth: string;
  parentPosition: string;
  parentLeft: string;
  boxShadow: string;
  onPage: boolean;
  options: unknown;
}
let seen: Seen[] = [];

const PAPER_CLASS = "billing-paper relative mx-auto w-full bn-single";

/** A paper built by hand: `original` sheets in `.bn-copy`, `measuring` in `.bn-measure` (which is not in a `.bn-copy`). */
function buildPaper({ original = 2, duplicate = 0, measuring = 1 } = {}) {
  const root = document.createElement("div");
  root.className = PAPER_CLASS;
  root.setAttribute("data-testid", "quotation-paper");
  const sheet = (label: string) =>
    `<section class="bn-sheet" style="box-shadow: 0 0 3px #000" data-label="${label}"><p>${label}</p></section>`;
  root.innerHTML =
    `<section class="bn-copy">${Array.from({ length: original }, (_, i) => sheet(`original-${i + 1}`)).join("")}</section>` +
    (duplicate > 0 ? `<section class="bn-copy bn-copy-2">${Array.from({ length: duplicate }, (_, i) => sheet(`copy-${i + 1}`)).join("")}</section>` : "") +
    `<div class="bn-measure">${Array.from({ length: measuring }, (_, i) => sheet(`measuring-${i + 1}`)).join("")}</div>`;
  document.body.appendChild(root);
  return root;
}

const labelOf = (el: HTMLElement) => el.getAttribute("data-label");

beforeEach(() => {
  seen = [];
  mocks.html2canvas.mockReset();
  mocks.addImage.mockReset();
  mocks.addPage.mockReset();
  mocks.construct.mockReset();
  mocks.html2canvas.mockImplementation(async (el: HTMLElement, options: unknown) => {
    const parent = el.parentElement;
    seen.push({
      el,
      parentIsInBody: parent?.parentElement === document.body,
      parentClass: parent?.className ?? "",
      parentWidth: parent?.style.width ?? "",
      parentPosition: parent?.style.position ?? "",
      parentLeft: parent?.style.left ?? "",
      boxShadow: el.style.boxShadow,
      onPage: !!el.closest("[data-testid='quotation-paper']"),
      options,
    });
    return { toDataURL: (type: string, quality: number) => `data:${type};q=${quality}` };
  });
});
afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

describe("paperToPdf — which sheets, and from what", () => {
  it("rasterises once per sheet of the ORIGINAL (2) — never the measuring copy, never a duplicate", async () => {
    const root = buildPaper({ original: 2, duplicate: 1, measuring: 1 });
    await paperToPdf(root);
    expect(mocks.html2canvas).toHaveBeenCalledTimes(2);
    expect(seen.map((s) => labelOf(s.el))).toEqual(["original-1", "original-2"]);
  });

  it("each element is a CLONE of a sheet, not the sheet on the page — and the on-page sheet is left as it was", async () => {
    const root = buildPaper({ original: 2 });
    const originals = [...root.querySelectorAll<HTMLElement>(".bn-copy:not(.bn-copy-2) .bn-sheet")];
    await paperToPdf(root);
    expect(seen).toHaveLength(2);
    seen.forEach((s, i) => {
      expect(s.el).not.toBe(originals[i]);
      expect(s.onPage).toBe(false);
      expect(s.el.textContent).toBe(originals[i].textContent);
    });
    // The page's own sheets keep their shadow (only the clones lose it).
    for (const sheet of originals) expect(sheet.style.boxShadow).not.toBe("none");
    expect(root.querySelectorAll(".bn-sheet")).toHaveLength(3);
  });

  it("each clone has no box-shadow, and sits in a container that is a child of <body> with the paper's classes, 210 mm wide, off-screen", async () => {
    const root = buildPaper({ original: 2 });
    await paperToPdf(root);
    for (const s of seen) {
      expect(s.boxShadow).toBe("none");
      expect(s.parentIsInBody).toBe(true);
      expect(s.parentClass).toBe(PAPER_CLASS);
      expect(s.parentWidth).toBe("210mm");
      expect(s.parentPosition).toBe("absolute");
      expect(s.parentLeft).toBe("-10000px");
    }
  });

  it("html2canvas is asked for scale 2, CORS images and a white background", async () => {
    const root = buildPaper({ original: 1 });
    await paperToPdf(root);
    expect(seen[0].options).toEqual({ scale: 2, useCORS: true, backgroundColor: "#ffffff" });
  });

  it("the container never gets the paper's data-print-root or test id — only its classes", async () => {
    const root = buildPaper({ original: 1 });
    root.setAttribute("data-print-root", "");
    let container: HTMLElement | null = null;
    mocks.html2canvas.mockImplementationOnce(async (el: HTMLElement) => {
      container = el.parentElement;
      return { toDataURL: () => "x" };
    });
    await paperToPdf(root);
    expect(container).not.toBeNull();
    expect((container as unknown as HTMLElement).hasAttribute("data-print-root")).toBe(false);
    expect((container as unknown as HTMLElement).hasAttribute("data-testid")).toBe(false);
  });
});

describe("paperToPdf — the pages", () => {
  it("a jsPDF in millimetres, A4, portrait", async () => {
    await paperToPdf(buildPaper({ original: 1 }));
    expect(mocks.construct).toHaveBeenCalledWith({ unit: "mm", format: "a4", orientation: "portrait" });
  });

  it("every image is a JPEG at (0, 0), 210 mm wide and 296 mm tall — the sheet's own height, not stretched to 297", async () => {
    expect(BILLING_SHEET.heightMm).toBe(296);
    await paperToPdf(buildPaper({ original: 2 }));
    expect(mocks.addImage).toHaveBeenCalledTimes(2);
    for (const call of mocks.addImage.mock.calls) {
      expect(call.slice(1)).toEqual(["JPEG", 0, 0, 210, 296]);
      expect(call[0]).toBe("data:image/jpeg;q=0.95");
    }
  });

  it("a page is added before every image but the first: once for two sheets, never for one, twice for three", async () => {
    await paperToPdf(buildPaper({ original: 2 }));
    expect(mocks.addPage).toHaveBeenCalledTimes(1);
    mocks.addPage.mockClear();
    await paperToPdf(buildPaper({ original: 1 }));
    expect(mocks.addPage).not.toHaveBeenCalled();
    await paperToPdf(buildPaper({ original: 3 }));
    expect(mocks.addPage).toHaveBeenCalledTimes(2);
  });

  it("a page is added before every image but the first: image, page, image, page, image", async () => {
    const order: string[] = [];
    mocks.addPage.mockImplementation(() => order.push("page"));
    mocks.addImage.mockImplementation(() => order.push("image"));
    await paperToPdf(buildPaper({ original: 3 }));
    expect(order).toEqual(["image", "page", "image", "page", "image"]);
  });

  it("resolves to the jsPDF it made, so the caller saves it", async () => {
    const pdf = await paperToPdf(buildPaper({ original: 1 }));
    expect(typeof pdf.addImage).toBe("function");
    expect(pdf.internal.pageSize.getWidth()).toBe(210);
  });

  it("the sheets are rasterised one after another, in order (a later sheet is not started before the one before it is done)", async () => {
    const log: string[] = [];
    mocks.html2canvas.mockImplementation(async (el: HTMLElement) => {
      log.push(`start ${labelOf(el)}`);
      await Promise.resolve();
      log.push(`end ${labelOf(el)}`);
      return { toDataURL: () => "x" };
    });
    await paperToPdf(buildPaper({ original: 2 }));
    expect(log).toEqual(["start original-1", "end original-1", "start original-2", "end original-2"]);
  });
});

describe("paperToPdf — the off-screen container", () => {
  const bodyKids = () => document.body.children.length;

  it("is gone afterwards: <body> holds what it held before, plus the paper that was built", async () => {
    const root = buildPaper({ original: 2 });
    const before = bodyKids();
    await paperToPdf(root);
    expect(bodyKids()).toBe(before);
  });

  it("is gone also when html2canvas rejects — and the failure reaches the caller", async () => {
    const root = buildPaper({ original: 2 });
    const before = bodyKids();
    mocks.html2canvas.mockReset();
    mocks.html2canvas.mockRejectedValue(new Error("canvas is tainted"));
    await expect(paperToPdf(root)).rejects.toThrow("canvas is tainted");
    expect(bodyKids()).toBe(before);
    // Nothing was put in a PDF.
    expect(mocks.addImage).not.toHaveBeenCalled();
  });

  it("a later sheet that fails stops the rest, and the container is still gone", async () => {
    const root = buildPaper({ original: 3 });
    const before = bodyKids();
    mocks.html2canvas.mockReset();
    mocks.html2canvas.mockResolvedValueOnce({ toDataURL: () => "x" }).mockRejectedValueOnce(new Error("boom"));
    await expect(paperToPdf(root)).rejects.toThrow("boom");
    expect(mocks.html2canvas).toHaveBeenCalledTimes(2);
    expect(bodyKids()).toBe(before);
  });

  it("does not leave a clone in the paper (nothing is added to, or taken out of, the paper itself)", async () => {
    const root = buildPaper({ original: 2 });
    const html = root.innerHTML;
    await paperToPdf(root);
    expect(root.innerHTML).toBe(html);
  });
});

describe("paperToPdf — a paper with no sheet", () => {
  it("rejects with an Error, and never calls html2canvas", async () => {
    const empty = document.createElement("div");
    empty.className = PAPER_CLASS;
    document.body.appendChild(empty);
    const before = document.body.children.length;
    await expect(paperToPdf(empty)).rejects.toBeInstanceOf(Error);
    expect(mocks.html2canvas).not.toHaveBeenCalled();
    expect(mocks.construct).not.toHaveBeenCalled();
    expect(document.body.children.length).toBe(before);
  });

  it("a paper whose only sheets are the measuring copy's counts as none", async () => {
    const root = buildPaper({ original: 0, measuring: 2 });
    await expect(paperToPdf(root)).rejects.toBeInstanceOf(Error);
    expect(mocks.html2canvas).not.toHaveBeenCalled();
  });

  it("a paper whose only sheets are a copy's counts as none (the quotation has none, but the rule is the original's sheets)", async () => {
    const root = document.createElement("div");
    root.innerHTML = `<section class="bn-copy bn-copy-2"><section class="bn-sheet"></section></section>`;
    document.body.appendChild(root);
    await expect(paperToPdf(root)).rejects.toBeInstanceOf(Error);
    expect(mocks.html2canvas).not.toHaveBeenCalled();
  });
});

describe("paperToPdf — on the real QuotationPaper", () => {
  const QUOTE: QuoteState = {
    id: "q1",
    docNo: "QT071226-22",
    docDate: "2026-12-07",
    validDays: 30,
    sellerName: "คุณวิชัย",
    sellerPhone: "",
    sellerEmail: "",
    companyPhone: "",
    companyEmail: "",
    companyTaxId: "",
    customerContact: "คุณสมใจ",
    customerCompany: "บริษัท ทดสอบ จำกัด",
    customerAddress: "",
    customerPhone: "",
    customerEmail: "",
    items: [{ id: "a", name: "เครื่องชั่ง", description: "", imageUrl: "", imageUploaded: false, qty: 1, unit: "เครื่อง", unitPrice: 1000 }],
    discount: 0,
    discountType: "amount",
    vatEnabled: true,
    totalsVersion: 2,
    conditions: [],
    note: "",
  };

  it("in jsdom (no layout: one sheet) it makes a one-page PDF from a clone of the paper's one sheet", async () => {
    const { container } = render(<QuotationPaper quote={QUOTE} />);
    const paper = container.querySelector<HTMLElement>('[data-testid="quotation-paper"]')!;
    const originalSheet = paper.querySelector<HTMLElement>('[data-testid="quotation-copy-original"] [data-testid="quotation-sheet"]')!;
    await paperToPdf(paper);
    expect(mocks.html2canvas).toHaveBeenCalledTimes(1);
    expect(seen[0].el).not.toBe(originalSheet);
    expect(seen[0].el.textContent).toBe(originalSheet.textContent);
    expect(seen[0].parentClass).toBe(paper.className);
    expect(mocks.addPage).not.toHaveBeenCalled();
    expect(mocks.addImage).toHaveBeenCalledTimes(1);
    // The measuring copy repeats every text, yet only the original's sheet was asked for.
    expect(paper.querySelectorAll('[data-testid="quotation-measurer"] .bn-sheet')).toHaveLength(1);
  });
});
