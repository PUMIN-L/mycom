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

/**
 * A paper built by hand: `original` sheets in `.bn-copy`, `measuring` in `.bn-measure` (which is not in a `.bn-copy`).
 * `extra` is markup put in every sheet after its label (the signature pictures' tests put their `<img>`s there).
 */
function buildPaper({ original = 2, duplicate = 0, measuring = 1, extra = "" } = {}) {
  const root = document.createElement("div");
  root.className = PAPER_CLASS;
  root.setAttribute("data-testid", "quotation-paper");
  const sheet = (label: string) =>
    `<section class="bn-sheet" style="box-shadow: 0 0 3px #000" data-label="${label}"><p>${label}</p>${extra}</section>`;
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

  it("html2canvas is asked for scale 3, CORS images, high-quality image smoothing and a white background", async () => {
    // Scale 3 (2381 px wide for the 210 mm sheet): thin strokes keep more pixels. Smoothing "high": a canvas's own default is "low",
    // which shrinks a picture in one aliased step.
    const root = buildPaper({ original: 1 });
    await paperToPdf(root);
    expect(seen[0].options).toEqual({ scale: 3, useCORS: true, backgroundColor: "#ffffff", imageSmoothingQuality: "high" });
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

/**
 * The signature pictures (`img[data-bn-signature]`, the quotation's foot) are drawn by html2canvas with ONE `drawImage` at a canvas's
 * default smoothing quality ("low"), so a 480 px picture shrunk into its 180 px box comes out with jagged strokes (the owner,
 * 2026-12-15). Before a sheet's CLONE is drawn, each signature picture of the clone is replaced by a copy already resampled — in
 * halving steps, at high quality — to the pixels it will occupy on the canvas. jsdom has no layout, no image loading and no canvas:
 * the pieces are stood in for, so what is pinned is WHAT is replaced, by WHAT, and that a failure leaves the picture alone.
 */
describe("paperToPdf — the signature pictures are resampled before their sheet is drawn", () => {
  const SIGNATURE_URL = "https://res.cloudinary.com/demo/image/upload/f_auto,q_auto,c_limit,w_480/samples/mycom/signatures/sig.png";
  const ITEM_URL = "https://res.cloudinary.com/demo/image/upload/f_auto,q_auto,c_limit,w_480/samples/mycom/items/a.jpg";
  const SIGNATURE = `<img data-bn-signature="" class="bn-sig-img" alt="ลายเซ็น" src="${SIGNATURE_URL}">`;
  const ITEM_PICTURE = `<img data-bn-picture="" alt="" src="${ITEM_URL}">`;

  /** `new Image()` as the helper uses it: it notes the crossOrigin it had WHEN src was set, then loads (or fails) on a microtask. */
  class FakeImage {
    static instances: FakeImage[] = [];
    static mode: "load" | "error" = "load";
    /** Per src: true makes that src fail to load (the wider picture and the original are different srcs). */
    static failWhen: ((src: string) => boolean) | null = null;
    crossOrigin: string | null = null;
    crossOriginWhenSrcWasSet: string | null | undefined;
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    naturalWidth = 480;
    naturalHeight = 160;
    private current = "";
    constructor() {
      FakeImage.instances.push(this);
    }
    get src() {
      return this.current;
    }
    set src(value: string) {
      this.current = value;
      this.crossOriginWhenSrcWasSet = this.crossOrigin;
      const fails = FakeImage.mode === "error" || (FakeImage.failWhen?.(value) ?? false);
      queueMicrotask(() => (fails ? this.onerror?.() : this.onload?.()));
    }
  }
  /** The signature's src as the paper writes it, and the wider one the PDF fetches first (twice the 540 px canvas width). */
  const WIDER_URL = "https://res.cloudinary.com/demo/image/upload/f_auto,q_auto:best,c_limit,w_1080/samples/mycom/signatures/sig.png";

  /** What the clone's pictures looked like at the moment html2canvas was handed the sheet. */
  interface AtDraw {
    label: string | null;
    signatureSrcs: Array<string | null>;
    signatureWidths: string[];
    signatureHeights: string[];
    itemSrc: string | null;
    itemStyle: string | null;
  }
  let atDraw: AtDraw[] = [];
  let measured: Array<{ el: Element; connected: boolean }> = [];
  let canvases: HTMLCanvasElement[] = [];

  const rect = (width: number, height: number) => ({ width, height, x: 0, y: 0, top: 0, left: 0, right: width, bottom: height, toJSON() {} }) as DOMRect;

  /** `loaded`: the clone's picture is loaded (480 × 160) when read. `context`: a canvas gives a 2d context. */
  function stubBrowser({ loaded = true, imageMode = "load", context = true }: { loaded?: boolean; imageMode?: "load" | "error"; context?: boolean } = {}) {
    FakeImage.instances = [];
    FakeImage.mode = imageMode;
    FakeImage.failWhen = null;
    vi.stubGlobal("Image", FakeImage);
    if (loaded) {
      vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(true);
      vi.spyOn(HTMLImageElement.prototype, "naturalWidth", "get").mockReturnValue(480);
      vi.spyOn(HTMLImageElement.prototype, "naturalHeight", "get").mockReturnValue(160);
    }
    // The signature's box on the clone: 180 × 60 CSS px (a 3 : 1 picture in the widest sign box).
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      measured.push({ el: this, connected: this.isConnected });
      return this.hasAttribute("data-bn-signature") ? rect(180, 60) : rect(0, 0);
    });
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) {
      if (!context) return null;
      canvases.push(this);
      return { imageSmoothingEnabled: false, imageSmoothingQuality: "low", drawImage() {} };
    } as unknown as HTMLCanvasElement["getContext"]);
    vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockImplementation(function (this: HTMLCanvasElement, type?: string) {
      return `data:${type};size=${this.width}x${this.height}`;
    });
  }

  beforeEach(() => {
    atDraw = [];
    measured = [];
    canvases = [];
    mocks.html2canvas.mockImplementation(async (el: HTMLElement) => {
      const signatures = [...el.querySelectorAll<HTMLImageElement>("img[data-bn-signature]")];
      const item = el.querySelector<HTMLImageElement>("img[data-bn-picture]");
      atDraw.push({
        label: labelOf(el),
        signatureSrcs: signatures.map((s) => s.getAttribute("src")),
        signatureWidths: signatures.map((s) => s.style.width),
        signatureHeights: signatures.map((s) => s.style.height),
        itemSrc: item?.getAttribute("src") ?? null,
        itemStyle: item?.getAttribute("style") ?? null,
      });
      return { toDataURL: (type: string, quality: number) => `data:${type};q=${quality}` };
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("the clone handed to html2canvas holds a PNG of exactly the pixels it will occupy: 180 × 60 CSS px at scale 3 is 540 × 180", async () => {
    stubBrowser();
    await paperToPdf(buildPaper({ original: 1, extra: SIGNATURE }));
    expect(atDraw).toHaveLength(1);
    expect(atDraw[0].signatureSrcs).toEqual(["data:image/png;size=540x180"]);
    expect(canvases.map((c) => [c.width, c.height])).toEqual([[540, 180]]);
    // Its CSS size is the canvas size over the scale — html2canvas draws it 1 : 1, with no resampling of its own.
    expect(atDraw[0].signatureWidths).toEqual(["180px"]);
    expect(atDraw[0].signatureHeights).toEqual(["60px"]);
  });

  it("a WIDER picture is fetched with CORS (crossOrigin anonymous): twice the 540 px canvas width, w_1080, best quality", async () => {
    stubBrowser();
    await paperToPdf(buildPaper({ original: 1, extra: SIGNATURE }));
    expect(FakeImage.instances).toHaveLength(1);
    expect(FakeImage.instances[0].src).toBe(WIDER_URL);
    expect(FakeImage.instances[0].crossOriginWhenSrcWasSet).toBe("anonymous");
  });

  it("when the wider picture cannot be fetched, the picture the clone shows is resampled instead — it is still the CSS size ÷ scale", async () => {
    stubBrowser();
    FakeImage.failWhen = (src) => src === WIDER_URL;
    await paperToPdf(buildPaper({ original: 1, extra: SIGNATURE }));
    expect(FakeImage.instances.map((i) => i.src)).toEqual([WIDER_URL, SIGNATURE_URL]);
    expect(atDraw[0].signatureSrcs).toEqual(["data:image/png;size=540x180"]);
    expect(atDraw[0].signatureWidths).toEqual(["180px"]);
    expect(atDraw[0].signatureHeights).toEqual(["60px"]);
  });

  it("a picture whose wider AND original fetches both fail is left exactly as it was, and the PDF is still made", async () => {
    stubBrowser();
    FakeImage.failWhen = () => true;
    await paperToPdf(buildPaper({ original: 1, extra: SIGNATURE }));
    expect(FakeImage.instances).toHaveLength(2);
    expect(atDraw[0].signatureSrcs).toEqual([SIGNATURE_URL]);
    expect(atDraw[0].signatureWidths).toEqual([""]);
    expect(mocks.addImage).toHaveBeenCalledTimes(1);
  });

  it("its box is read on the CLONE while it sits in the document (laid out) — never on the paper's own picture", async () => {
    stubBrowser();
    const root = buildPaper({ original: 1, extra: SIGNATURE });
    const original = root.querySelector("img[data-bn-signature]");
    await paperToPdf(root);
    const reads = measured.filter((m) => m.el.hasAttribute("data-bn-signature"));
    expect(reads).toHaveLength(1);
    expect(reads[0].el).not.toBe(original);
    expect(reads[0].connected).toBe(true);
  });

  it("the paper's own picture is never touched (the page keeps showing its 480 px picture)", async () => {
    stubBrowser();
    const root = buildPaper({ original: 2, extra: SIGNATURE });
    const html = root.innerHTML;
    await paperToPdf(root);
    expect(root.innerHTML).toBe(html);
    for (const img of root.querySelectorAll("img[data-bn-signature]")) {
      expect(img.getAttribute("src")).toBe(SIGNATURE_URL);
      expect(img.hasAttribute("style")).toBe(false);
    }
  });

  it("only the signature pictures: an item's picture goes to html2canvas exactly as it was", async () => {
    stubBrowser();
    await paperToPdf(buildPaper({ original: 1, extra: SIGNATURE + ITEM_PICTURE }));
    expect(atDraw[0].signatureSrcs).toEqual(["data:image/png;size=540x180"]);
    expect(atDraw[0].itemSrc).toBe(ITEM_URL);
    expect(atDraw[0].itemStyle).toBeNull();
    expect(FakeImage.instances).toHaveLength(1);
  });

  it("every sheet has its own signature pictures resampled, each before that sheet is drawn", async () => {
    stubBrowser();
    await paperToPdf(buildPaper({ original: 2, extra: SIGNATURE }));
    expect(atDraw.map((a) => a.label)).toEqual(["original-1", "original-2"]);
    for (const drawn of atDraw) expect(drawn.signatureSrcs).toEqual(["data:image/png;size=540x180"]);
    expect(FakeImage.instances).toHaveLength(2);
  });

  it("several signature pictures on one sheet are all resampled", async () => {
    stubBrowser();
    await paperToPdf(buildPaper({ original: 1, extra: SIGNATURE + SIGNATURE }));
    expect(atDraw[0].signatureSrcs).toEqual(["data:image/png;size=540x180", "data:image/png;size=540x180"]);
    expect(canvases).toHaveLength(2);
  });

  it("a sheet with no signature picture starts no fetch and draws no canvas", async () => {
    stubBrowser();
    await paperToPdf(buildPaper({ original: 2, extra: ITEM_PICTURE }));
    expect(FakeImage.instances).toHaveLength(0);
    expect(canvases).toHaveLength(0);
    expect(mocks.html2canvas).toHaveBeenCalledTimes(2);
  });

  it("a picture that cannot be fetched is left exactly as it was, and the PDF is still made", async () => {
    stubBrowser({ imageMode: "error" });
    const pdf = await paperToPdf(buildPaper({ original: 2, extra: SIGNATURE }));
    for (const drawn of atDraw) {
      expect(drawn.signatureSrcs).toEqual([SIGNATURE_URL]);
      expect(drawn.signatureWidths).toEqual([""]);
    }
    expect(mocks.addImage).toHaveBeenCalledTimes(2);
    expect(typeof pdf.addImage).toBe("function");
  });

  it("a canvas that gives no 2d context leaves the picture as it was, and the PDF is still made", async () => {
    stubBrowser({ context: false });
    await paperToPdf(buildPaper({ original: 1, extra: SIGNATURE }));
    expect(atDraw[0].signatureSrcs).toEqual([SIGNATURE_URL]);
    expect(atDraw[0].signatureWidths).toEqual([""]);
    expect(mocks.addImage).toHaveBeenCalledTimes(1);
  });

  it("a clone picture that is not loaded when it is read (nor can be waited for) is left as it was — at once, with no fetch", async () => {
    stubBrowser({ loaded: false });
    await paperToPdf(buildPaper({ original: 1, extra: SIGNATURE }));
    expect(atDraw[0].signatureSrcs).toEqual([SIGNATURE_URL]);
    expect(FakeImage.instances).toHaveLength(0);
    expect(mocks.addImage).toHaveBeenCalledTimes(1);
  });

  it("one picture failing does not stop the next: the second of two is still resampled", async () => {
    stubBrowser();
    let calls = 0;
    vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockImplementation(function (this: HTMLCanvasElement, type?: string) {
      calls++;
      if (calls === 1) throw new DOMException("tainted", "SecurityError");
      return `data:${type};size=${this.width}x${this.height}`;
    });
    await paperToPdf(buildPaper({ original: 1, extra: SIGNATURE + SIGNATURE }));
    expect(atDraw[0].signatureSrcs).toEqual([SIGNATURE_URL, "data:image/png;size=540x180"]);
    expect(mocks.addImage).toHaveBeenCalledTimes(1);
  });

  it("the off-screen container is still removed afterwards", async () => {
    stubBrowser();
    const root = buildPaper({ original: 1, extra: SIGNATURE });
    const before = document.body.children.length;
    await paperToPdf(root);
    expect(document.body.children.length).toBe(before);
  });

  it("html2canvas is asked for the same scale as the pictures were resampled for (3)", async () => {
    stubBrowser();
    await paperToPdf(buildPaper({ original: 1, extra: SIGNATURE }));
    expect(mocks.html2canvas).toHaveBeenCalledTimes(1);
    expect((mocks.html2canvas.mock.calls[0][1] as { scale: number }).scale).toBe(3);
    // 180 CSS px × 3 = 540: the canvas the picture was resampled onto.
    expect(canvases[0].width).toBe(540);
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
