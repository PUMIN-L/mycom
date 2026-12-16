/**
 * lib/svgToPng.ts — an SVG logo is turned into a high-resolution transparent PNG IN THE BROWSER before it is
 * uploaded: the server never stores an SVG (an SVG file can carry scripts). The size maths and the file test are pure
 * (DOMParser exists in jsdom); the conversion itself needs an image, a canvas and object URLs, which jsdom does not
 * draw, so they are stubbed here.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MAX_SVG_BYTES,
  SVG_MAX_WIDTH,
  SVG_TARGET_HEIGHT,
  isSvgFile,
  svgFileToPng,
  svgRasterSize,
  withSvgNamespaces,
} from "@/app/lib/svgToPng";

const NS = 'xmlns="http://www.w3.org/2000/svg"';
const XLINK_NS = 'xmlns:xlink="http://www.w3.org/1999/xlink"';
const SVG_NAMESPACE = "http://www.w3.org/2000/svg";
const XLINK_NAMESPACE = "http://www.w3.org/1999/xlink";
const svg = (attrs: string, inner = '<rect width="10" height="10"/>') => `<svg ${NS} ${attrs}>${inner}</svg>`;

describe("the constants", () => {
  it("5 MB at most, rendered 600 px high, never wider than 3000 px", () => {
    expect(MAX_SVG_BYTES).toBe(5 * 1024 * 1024);
    expect(SVG_TARGET_HEIGHT).toBe(600);
    expect(SVG_MAX_WIDTH).toBe(3000);
  });
});

describe("isSvgFile", () => {
  it("is true for the SVG type", () => {
    expect(isSvgFile({ name: "logo", type: "image/svg+xml" })).toBe(true);
  });

  it("is true for a .svg name in any case, whatever the type (Windows sometimes sends none)", () => {
    expect(isSvgFile({ name: "logo.svg", type: "" })).toBe(true);
    expect(isSvgFile({ name: "LOGO.SVG", type: "" })).toBe(true);
    expect(isSvgFile({ name: "Logo.Svg", type: "application/octet-stream" })).toBe(true);
  });

  it("is false for other pictures and for a name that only contains 'svg'", () => {
    expect(isSvgFile({ name: "logo.png", type: "image/png" })).toBe(false);
    expect(isSvgFile({ name: "logo.jpg", type: "image/jpeg" })).toBe(false);
    expect(isSvgFile({ name: "svg.png", type: "image/png" })).toBe(false);
    expect(isSvgFile({ name: "logo.svg.png", type: "" })).toBe(false);
    expect(isSvgFile({ name: "", type: "" })).toBe(false);
  });
});

// An SVG copied from a web page, or written by some exporters, has no xmlns on its root — and xlink:href is
// often used without xmlns:xlink (a parse error). A browser will not draw the first, and the parser refuses the
// second. The fix is made on the TEXT, before it is parsed: set on the parsed root afterwards, the children
// would already be in no namespace and be written back with xmlns="".
describe("withSvgNamespaces", () => {
  it("adds the SVG namespace to the root when it has none — once", () => {
    const out = withSvgNamespaces('<svg viewBox="0 0 10 10"><rect width="1" height="1"/></svg>');
    expect(out).toBe(`<svg ${NS} viewBox="0 0 10 10"><rect width="1" height="1"/></svg>`);
    expect(out.match(/xmlns=/g)).toHaveLength(1);
  });

  it("adds it to a root with no attributes, and to a self-closing one", () => {
    expect(withSvgNamespaces("<svg><rect/></svg>")).toBe(`<svg ${NS}><rect/></svg>`);
    expect(withSvgNamespaces("<svg/>")).toBe(`<svg ${NS}/>`);
    expect(withSvgNamespaces("<svg\n  viewBox=\"0 0 1 1\">\n</svg>")).toBe(`<svg ${NS}\n  viewBox="0 0 1 1">\n</svg>`);
  });

  it("leaves a root that has it alone — double quotes, single quotes, or after other attributes", () => {
    for (const text of [
      `<svg ${NS} viewBox="0 0 10 10"/>`,
      `<svg xmlns='http://www.w3.org/2000/svg' viewBox="0 0 10 10"/>`,
      `<svg viewBox="0 0 10 10" ${NS}><rect/></svg>`,
      `<svg  xmlns = "http://www.w3.org/2000/svg" viewBox="0 0 10 10"/>`,
    ]) {
      expect(withSvgNamespaces(text)).toBe(text);
    }
  });

  it("declares xlink when the text uses xlink: and the root does not declare it", () => {
    const out = withSvgNamespaces(`<svg ${NS} viewBox="0 0 10 10"><use xlink:href="#a"/></svg>`);
    expect(out).toBe(`<svg ${XLINK_NS} ${NS} viewBox="0 0 10 10"><use xlink:href="#a"/></svg>`);
    expect(out.match(/xmlns:xlink=/g)).toHaveLength(1);
    expect(out.match(/ xmlns=/g)).toHaveLength(1);
  });

  it("adds both when the root has neither", () => {
    const out = withSvgNamespaces('<svg viewBox="0 0 10 10"><image xlink:href="data:image/png;base64,AA=="/></svg>');
    expect(out).toBe(`<svg ${NS} ${XLINK_NS} viewBox="0 0 10 10"><image xlink:href="data:image/png;base64,AA=="/></svg>`);
  });

  it("leaves xlink alone when the root declares it, or when the text never uses it", () => {
    const declared = `<svg ${NS} ${XLINK_NS} viewBox="0 0 10 10"><use xlink:href="#a"/></svg>`;
    expect(withSvgNamespaces(declared)).toBe(declared);
    const declaredFirst = `<svg ${XLINK_NS} ${NS}><use xlink:href="#a"/></svg>`;
    expect(withSvgNamespaces(declaredFirst)).toBe(declaredFirst);
    // Declared and not used: the declaration itself is not a use.
    const unused = `<svg ${NS} ${XLINK_NS}><rect/></svg>`;
    expect(withSvgNamespaces(unused)).toBe(unused);
    // Not declared and not used: nothing to add.
    const plain = `<svg ${NS} viewBox="0 0 10 10"><rect/></svg>`;
    expect(withSvgNamespaces(plain)).toBe(plain);
  });

  it("still works after an XML prolog, a comment, a doctype and white space", () => {
    const prolog =
      '<?xml version="1.0" encoding="UTF-8"?>\n<!-- made by an exporter -->\n' +
      '<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">\n';
    expect(withSvgNamespaces(`${prolog}<svg viewBox="0 0 10 10"/>`)).toBe(`${prolog}<svg ${NS} viewBox="0 0 10 10"/>`);
    expect(withSvgNamespaces(`\n  <svg viewBox="0 0 10 10"/>`)).toBe(`\n  <svg ${NS} viewBox="0 0 10 10"/>`);
  });

  it("does not take a '<svg' inside a comment for the root", () => {
    const text = '<!-- <svg viewBox="0 0 1 1"> --><svg viewBox="0 0 10 10"/>';
    expect(withSvgNamespaces(text)).toBe(`<!-- <svg viewBox="0 0 1 1"> --><svg ${NS} viewBox="0 0 10 10"/>`);
  });

  it("only touches the first <svg>: a nested one is left as it is", () => {
    const out = withSvgNamespaces('<svg viewBox="0 0 10 10"><svg x="1"/></svg>');
    expect(out).toBe(`<svg ${NS} viewBox="0 0 10 10"><svg x="1"/></svg>`);
  });

  it("reads the tag's attributes, not what is inside their values", () => {
    // 'xmlns=' in a value is not a declaration…
    expect(withSvgNamespaces('<svg title="a xmlns=b" viewBox="0 0 10 10"/>')).toBe(
      `<svg ${NS} title="a xmlns=b" viewBox="0 0 10 10"/>`
    );
    // …and a '>' in a value does not end the tag.
    expect(withSvgNamespaces('<svg title="a>b" viewBox="0 0 10 10"><rect/></svg>')).toBe(
      `<svg ${NS} title="a>b" viewBox="0 0 10 10"><rect/></svg>`
    );
    expect(withSvgNamespaces(`<svg title='x>y' ${NS}/>`)).toBe(`<svg title='x>y' ${NS}/>`);
  });

  it("does not take xmlns:xlink for xmlns, nor a prefixed or longer name for <svg>", () => {
    expect(withSvgNamespaces(`<svg ${XLINK_NS}/>`)).toBe(`<svg ${NS} ${XLINK_NS}/>`);
    const prefixed = '<svg:svg xmlns:svg="http://www.w3.org/2000/svg" viewBox="0 0 10 10"/>';
    expect(withSvgNamespaces(prefixed)).toBe(prefixed);
    expect(withSvgNamespaces("<svgfoo/>")).toBe("<svgfoo/>");
  });

  it("leaves a text with no <svg> start tag unchanged", () => {
    for (const text of ["", "not xml at all", "<html><body/></html>", "<div>svg</div>", "<!-- <svg> -->"]) {
      expect(withSvgNamespaces(text)).toBe(text);
    }
  });

  it("leaves a start tag that never ends unchanged (the parser will refuse it)", () => {
    expect(withSvgNamespaces('<svg viewBox="0 0 10 10"')).toBe('<svg viewBox="0 0 10 10"');
    expect(withSvgNamespaces("<svg")).toBe("<svg");
  });
});

describe("svgRasterSize", () => {
  it("reads the viewBox and scales it to 600 px high", () => {
    expect(svgRasterSize(svg('viewBox="0 0 200 100"'))).toEqual({ width: 1200, height: 600 });
    expect(svgRasterSize(svg('viewBox="0 0 100 100"'))).toEqual({ width: 600, height: 600 });
    expect(svgRasterSize(svg('viewBox="0 0 50 200"'))).toEqual({ width: 150, height: 600 });
  });

  it("reads a viewBox that does not start at 0,0 and one separated by commas", () => {
    expect(svgRasterSize(svg('viewBox="10 20 200 100"'))).toEqual({ width: 1200, height: 600 });
    expect(svgRasterSize(svg('viewBox="0,0,300,100"'))).toEqual({ width: 1800, height: 600 });
  });

  it("falls back to width and height as plain numbers", () => {
    expect(svgRasterSize(svg('width="400" height="100"'))).toEqual({ width: 2400, height: 600 });
  });

  it("accepts width and height in px (and decimals)", () => {
    expect(svgRasterSize(svg('width="400px" height="200px"'))).toEqual({ width: 1200, height: 600 });
    expect(svgRasterSize(svg('width="150.5" height="100.5"'))).toEqual({ width: 899, height: 600 });
  });

  it("the viewBox wins over width and height", () => {
    expect(svgRasterSize(svg('width="10" height="10" viewBox="0 0 200 100"'))).toEqual({ width: 1200, height: 600 });
  });

  it("uses width and height when the viewBox is not four usable numbers", () => {
    expect(svgRasterSize(svg('width="200" height="100" viewBox="0 0 200"'))).toEqual({ width: 1200, height: 600 });
    expect(svgRasterSize(svg('width="200" height="100" viewBox="0 0 0 100"'))).toEqual({ width: 1200, height: 600 });
    expect(svgRasterSize(svg('width="200" height="100" viewBox="a b c d"'))).toEqual({ width: 1200, height: 600 });
  });

  it("caps the width at 3000 px and scales the height down with it", () => {
    // 10:1 would be 6000 x 600.
    expect(svgRasterSize(svg('viewBox="0 0 1000 100"'))).toEqual({ width: 3000, height: 300 });
    // Exactly 5:1 is 3000 x 600, not over the cap.
    expect(svgRasterSize(svg('viewBox="0 0 500 100"'))).toEqual({ width: 3000, height: 600 });
  });

  it("rounds to whole pixels and never goes below 1", () => {
    expect(svgRasterSize(svg('viewBox="0 0 100 300"'))).toEqual({ width: 200, height: 600 });
    expect(svgRasterSize(svg('viewBox="0 0 1 10000"'))).toEqual({ width: 1, height: 600 });
    // 2 : 3 → 400 x 600; 1 : 7 → 85.71 → 86.
    expect(svgRasterSize(svg('viewBox="0 0 1 7"'))).toEqual({ width: 86, height: 600 });
    // A sliver, wider than the cap, still has at least one pixel of height.
    expect(svgRasterSize(svg('viewBox="0 0 100000 1"'))).toEqual({ width: 3000, height: 1 });
  });

  it("is null for sizes in %, em or other units when there is no viewBox", () => {
    expect(svgRasterSize(svg('width="100%" height="100%"'))).toBeNull();
    expect(svgRasterSize(svg('width="10em" height="5em"'))).toBeNull();
    expect(svgRasterSize(svg('width="10mm" height="5mm"'))).toBeNull();
    expect(svgRasterSize(svg('width="100" height="50%"'))).toBeNull();
  });

  it("is null when there is no size at all, or a size of zero", () => {
    expect(svgRasterSize(svg(""))).toBeNull();
    expect(svgRasterSize(svg('width="100"'))).toBeNull();
    expect(svgRasterSize(svg('width="0" height="100"'))).toBeNull();
    expect(svgRasterSize(svg('width="-5" height="100"'))).toBeNull();
  });

  it("is null for XML that does not parse", () => {
    expect(svgRasterSize("<svg")).toBeNull();
    expect(svgRasterSize(`<svg ${NS} viewBox="0 0 10 10"><rect></svg>`)).toBeNull();
    expect(svgRasterSize("not xml at all")).toBeNull();
    expect(svgRasterSize("")).toBeNull();
  });

  it("is null when the root is not <svg>", () => {
    expect(svgRasterSize('<html xmlns="http://www.w3.org/1999/xhtml"><body width="10" height="10"/></html>')).toBeNull();
    expect(svgRasterSize('<div viewBox="0 0 10 10"/>')).toBeNull();
  });

  it("is still null when an <svg> is only INSIDE another root (the namespace fix does not make it the root)", () => {
    expect(svgRasterSize('<div><svg viewBox="0 0 200 100"/></div>')).toBeNull();
    expect(svgRasterSize('<html><body><svg viewBox="0 0 200 100"/></body></html>')).toBeNull();
  });

  it("reads an SVG that has no xmlns on its root", () => {
    expect(svgRasterSize('<svg viewBox="0 0 200 100"><rect width="10" height="10"/></svg>')).toEqual({ width: 1200, height: 600 });
    expect(svgRasterSize('<svg width="400" height="100"/>')).toEqual({ width: 2400, height: 600 });
  });

  it("reads an SVG that uses xlink:href without declaring xmlns:xlink", () => {
    expect(svgRasterSize(`<svg ${NS} viewBox="0 0 200 100"><use xlink:href="#a"/></svg>`)).toEqual({ width: 1200, height: 600 });
    expect(svgRasterSize('<svg viewBox="0 0 200 100"><image xlink:href="x.png"/></svg>')).toEqual({ width: 1200, height: 600 });
  });

  it("reads an SVG that starts with an XML prolog and a comment", () => {
    const text = '<?xml version="1.0" encoding="UTF-8"?>\n<!-- Generator: an exporter -->\n<svg viewBox="0 0 200 100"/>';
    expect(svgRasterSize(text)).toEqual({ width: 1200, height: 600 });
  });
});

describe("svgFileToPng", () => {
  const OBJECT_URL = "blob:http://localhost/logo-1";
  let createObjectURL: ReturnType<typeof vi.fn>;
  let revokeObjectURL: ReturnType<typeof vi.fn>;
  let imageFails: boolean;
  let blobFromCanvas: boolean;
  let drawn: { width: number; height: number; drawImageArgs: unknown[] }[];
  let sentBlobs: Blob[];
  const urlStatics = URL as unknown as Record<string, unknown>;

  beforeEach(() => {
    imageFails = false;
    blobFromCanvas = true;
    drawn = [];
    sentBlobs = [];
    createObjectURL = vi.fn((blob: Blob) => {
      sentBlobs.push(blob);
      return OBJECT_URL;
    });
    revokeObjectURL = vi.fn();
    // jsdom has neither; set on the real URL class and put back afterwards.
    urlStatics.createObjectURL = createObjectURL;
    urlStatics.revokeObjectURL = revokeObjectURL;

    // An image that "loads" (or fails) as soon as its src is set.
    class FakeImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_value: string) {
        queueMicrotask(() => (imageFails ? this.onerror?.() : this.onload?.()));
      }
    }
    vi.stubGlobal("Image", FakeImage);

    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) {
      return {
        drawImage: (...args: unknown[]) => drawn.push({ width: this.width, height: this.height, drawImageArgs: args }),
        fillRect: vi.fn(),
      } as unknown as CanvasRenderingContext2D;
    });
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(function (
      this: HTMLCanvasElement,
      callback: BlobCallback,
      type?: string
    ) {
      callback(blobFromCanvas ? new Blob([`png ${this.width}x${this.height}`], { type }) : null);
    });
  });

  afterEach(() => {
    delete urlStatics.createObjectURL;
    delete urlStatics.revokeObjectURL;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const svgFile = (text: string, name = "logo.svg", type = "image/svg+xml") => new File([text], name, { type });

  it("answers a PNG file named like the SVG, drawn on a canvas of the computed size", async () => {
    const png = await svgFileToPng(svgFile(svg('viewBox="0 0 200 100"'), "acme.svg"));
    expect(png).toBeInstanceOf(File);
    expect(png.name).toBe("acme.png");
    expect(png.type).toBe("image/png");
    expect(await png.text()).toBe("png 1200x600");
    // Drawn once, the whole canvas, from the top left — nothing is filled first, so the background stays transparent.
    expect(drawn).toHaveLength(1);
    expect(drawn[0].width).toBe(1200);
    expect(drawn[0].height).toBe(600);
    expect(drawn[0].drawImageArgs.slice(1)).toEqual([0, 0, 1200, 600]);
  });

  it("never fills the canvas (a transparent background)", async () => {
    const fillRect = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
      () => ({ drawImage: vi.fn(), fillRect, fill: fillRect }) as unknown as CanvasRenderingContext2D
    );
    await svgFileToPng(svgFile(svg('viewBox="0 0 200 100"')));
    expect(fillRect).not.toHaveBeenCalled();
  });

  it("replaces .svg in any case with .png, and gives a name without it a .png", async () => {
    expect((await svgFileToPng(svgFile(svg('viewBox="0 0 10 10"'), "Logo.SVG", ""))).name).toBe("Logo.png");
    expect((await svgFileToPng(svgFile(svg('viewBox="0 0 10 10"'), "a.b.svg"))).name).toBe("a.b.png");
    expect((await svgFileToPng(svgFile(svg('viewBox="0 0 10 10"'), "noext", "image/svg+xml"))).name).toBe("noext.png");
  });

  it("gives the image explicit width and height and keeps the viewBox", async () => {
    await svgFileToPng(svgFile(svg('width="10" height="10" viewBox="0 0 200 100"')));
    const sent = await sentBlobs[0].text();
    expect(sentBlobs[0].type).toMatch(/^image\/svg\+xml/);
    const root = new DOMParser().parseFromString(sent, "image/svg+xml").documentElement;
    expect(root.getAttribute("width")).toBe("1200");
    expect(root.getAttribute("height")).toBe("600");
    expect(root.getAttribute("viewBox")).toBe("0 0 200 100");
    // The drawing itself is kept.
    expect(root.getElementsByTagName("rect")).toHaveLength(1);
  });

  it("adds a viewBox from the original width and height when there was none, so the drawing scales", async () => {
    await svgFileToPng(svgFile(svg('width="400px" height="100px"')));
    const root = new DOMParser().parseFromString(await sentBlobs[0].text(), "image/svg+xml").documentElement;
    expect(root.getAttribute("viewBox")).toBe("0 0 400 100");
    expect(root.getAttribute("width")).toBe("2400");
    expect(root.getAttribute("height")).toBe("600");
  });

  it("draws an SVG with no xmlns: the root AND its children are written in the SVG namespace (no xmlns=\"\")", async () => {
    await svgFileToPng(svgFile('<svg viewBox="0 0 200 100"><g><rect width="10" height="10"/></g></svg>'));
    const sent = await sentBlobs[0].text();
    expect(sent).not.toContain('xmlns=""');
    const root = new DOMParser().parseFromString(sent, "image/svg+xml").documentElement;
    expect(root.namespaceURI).toBe(SVG_NAMESPACE);
    expect(root.getElementsByTagName("rect")[0].namespaceURI).toBe(SVG_NAMESPACE);
    expect(root.getAttribute("width")).toBe("1200");
  });

  it("draws an SVG that uses xlink:href without declaring it", async () => {
    await svgFileToPng(svgFile('<svg viewBox="0 0 200 100"><use xlink:href="#a"/></svg>'));
    const root = new DOMParser().parseFromString(await sentBlobs[0].text(), "image/svg+xml").documentElement;
    expect(root.getElementsByTagName("use")[0].getAttributeNS(XLINK_NAMESPACE, "href")).toBe("#a");
  });

  it("draws an SVG with a prolog and a comment before it", async () => {
    const text = '<?xml version="1.0"?>\n<!-- <svg> not this one -->\n<svg viewBox="0 0 200 100"/>';
    await expect(svgFileToPng(svgFile(text))).resolves.toBeInstanceOf(File);
  });

  it("still refuses a root that is not <svg>, even with an <svg> inside it", async () => {
    await expect(svgFileToPng(svgFile('<div><svg viewBox="0 0 200 100"/></div>'))).rejects.toThrow(
      "อ่านไฟล์ SVG ไม่ได้ ลองบันทึกเป็น PNG แล้วอัปโหลดอีกครั้ง"
    );
    expect(createObjectURL).not.toHaveBeenCalled();
  });

  it("replaces a viewBox that was not usable when width and height are", async () => {
    await svgFileToPng(svgFile(svg('width="400" height="100" viewBox="0 0 400"')));
    const root = new DOMParser().parseFromString(await sentBlobs[0].text(), "image/svg+xml").documentElement;
    expect(root.getAttribute("viewBox")).toBe("0 0 400 100");
  });

  it("revokes the object URL after a success", async () => {
    await svgFileToPng(svgFile(svg('viewBox="0 0 200 100"')));
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith(OBJECT_URL);
  });

  const UNREADABLE = "อ่านไฟล์ SVG ไม่ได้ ลองบันทึกเป็น PNG แล้วอัปโหลดอีกครั้ง";

  it("says it cannot read the file when the image does not load, and still revokes the URL", async () => {
    imageFails = true;
    await expect(svgFileToPng(svgFile(svg('viewBox="0 0 200 100"')))).rejects.toThrow(UNREADABLE);
    expect(revokeObjectURL).toHaveBeenCalledWith(OBJECT_URL);
  });

  it("says it cannot read the file when the canvas gives no PNG, and still revokes the URL", async () => {
    blobFromCanvas = false;
    await expect(svgFileToPng(svgFile(svg('viewBox="0 0 200 100"')))).rejects.toThrow(UNREADABLE);
    expect(revokeObjectURL).toHaveBeenCalledWith(OBJECT_URL);
  });

  it("says it cannot read the file when the canvas is tainted (toBlob throws SecurityError)", async () => {
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(() => {
      throw new DOMException("Tainted canvases may not be exported.", "SecurityError");
    });
    await expect(svgFileToPng(svgFile(svg('viewBox="0 0 200 100"')))).rejects.toThrow(UNREADABLE);
    expect(revokeObjectURL).toHaveBeenCalledWith(OBJECT_URL);
  });

  it("says it cannot read the file when there is no 2D canvas", async () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(() => null);
    await expect(svgFileToPng(svgFile(svg('viewBox="0 0 200 100"')))).rejects.toThrow(UNREADABLE);
    expect(revokeObjectURL).toHaveBeenCalledWith(OBJECT_URL);
  });

  it("says it cannot read the file for XML that does not parse, an HTML root or a size in % — before any image is made", async () => {
    await expect(svgFileToPng(svgFile("<svg"))).rejects.toThrow(UNREADABLE);
    await expect(svgFileToPng(svgFile('<html xmlns="http://www.w3.org/1999/xhtml"/>'))).rejects.toThrow(UNREADABLE);
    await expect(svgFileToPng(svgFile(svg('width="100%" height="100%"')))).rejects.toThrow(UNREADABLE);
    expect(createObjectURL).not.toHaveBeenCalled();
  });

  it("refuses a file over 5 MB with its own message, without reading it", async () => {
    const big = svgFile(svg('viewBox="0 0 200 100"'));
    Object.defineProperty(big, "size", { value: MAX_SVG_BYTES + 1 });
    await expect(svgFileToPng(big)).rejects.toThrow("ไฟล์ SVG ใหญ่เกิน 5 MB");
    expect(createObjectURL).not.toHaveBeenCalled();
  });

  it("takes a file of exactly 5 MB", async () => {
    const edge = svgFile(svg('viewBox="0 0 200 100"'));
    Object.defineProperty(edge, "size", { value: MAX_SVG_BYTES });
    await expect(svgFileToPng(edge)).resolves.toBeInstanceOf(File);
  });

  it("rejects with an Error (not a bare string)", async () => {
    imageFails = true;
    await expect(svgFileToPng(svgFile(svg('viewBox="0 0 200 100"')))).rejects.toBeInstanceOf(Error);
  });
});
