// An SVG logo, turned into a PNG in the BROWSER before it is uploaded (the owner, 2026-12-16: the quotation logo
// library takes ".jpg และ .svg ด้วย"). The SERVER never takes an SVG — an SVG file can carry scripts and external
// references, and it would be printed on a paper sent to customers — so the settings page draws the SVG as a
// picture (never as markup in the page: an <img> runs no script and loads nothing from outside), paints it on a
// canvas at a high resolution with a transparent background, and uploads the PNG that comes out. Only the
// settings page imports this; it needs a browser (DOMParser, Image, canvas, object URLs).

/** The biggest SVG file the page will read. */
export const MAX_SVG_BYTES = 5 * 1024 * 1024;

/** The PNG is drawn this many pixels high… */
export const SVG_TARGET_HEIGHT = 600;

/** …unless that would make it wider than this: then it is this wide and correspondingly less high. */
export const SVG_MAX_WIDTH = 3000;

const SVG_TOO_BIG_MESSAGE = "ไฟล์ SVG ใหญ่เกิน 5 MB";
const SVG_UNREADABLE_MESSAGE = "อ่านไฟล์ SVG ไม่ได้ ลองบันทึกเป็น PNG แล้วอัปโหลดอีกครั้ง";

/** Whether a chosen file is an SVG: by its type, or by its name (Windows sometimes sends no type for one). */
export function isSvgFile(file: { name: string; type: string }): boolean {
  return file.type.toLowerCase() === "image/svg+xml" || /\.svg$/i.test(file.name);
}

// A plain number, as an SVG attribute writes it: 12, -3, .5, 1.25, 1e3.
const NUMBER_SOURCE = "[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][+-]?\\d+)?";
const NUMBER = new RegExp(`^${NUMBER_SOURCE}$`);
// A width or height we can read: a plain number, or one in px. Anything else (%, em, mm, …) depends on where the
// SVG is placed, so it has no size of its own.
const PIXEL_LENGTH = new RegExp(`^\\s*(${NUMBER_SOURCE})\\s*(?:px)?\\s*$`, "i");

const SVG_NAMESPACE = "http://www.w3.org/2000/svg";
const XLINK_NAMESPACE = "http://www.w3.org/1999/xlink";

// What is in an XML text that is not an element: a comment, a processing instruction (the <?xml …?> prolog), CDATA
// and the doctype (which may hold a [ … ] subset). A "<svg" inside one of them is not the root.
const NOT_AN_ELEMENT = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>|<!DOCTYPE(?:[^>[]|\[[\s\S]*?\])*>/gi;
// Quoted attribute values, to look at a tag's attribute NAMES only.
const QUOTED_VALUE = /"[^"]*"|'[^']*'/g;

/**
 * The SVG text with the namespaces a browser needs, declared on its root. An SVG copied from a web page, or
 * written by some exporters, has no `xmlns="http://www.w3.org/2000/svg"` — a browser will not draw it as an image
 * — and one that uses `xlink:href` without `xmlns:xlink` is not well-formed XML. Both are added to the FIRST
 * `<svg …>` start tag when it lacks them (`xmlns:xlink` only when the text uses `xlink:`); a text with no such
 * tag, or whose tag never ends, comes back as it is. Done on the TEXT, before it is parsed: a namespace set on the
 * root afterwards would leave every child in no namespace, written back as `xmlns=""`, still not drawn.
 */
export function withSvgNamespaces(svgText: string): string {
  // The same text with the non-elements blanked out (same length), to find the start tag without being fooled by
  // a "<svg" in a comment. `<svg` must be followed by white space, `/` or `>`: not `<svgfoo`, not `<svg:svg`.
  const masked = svgText.replace(NOT_AN_ELEMENT, (part) => " ".repeat(part.length));
  const start = masked.search(/<svg(?=[\s/>])/);
  if (start < 0) return svgText;

  // The end of the start tag: the first `>` outside a quoted value.
  let quote = "";
  let end = -1;
  for (let i = start + 4; i < svgText.length; i++) {
    const char = svgText[i];
    if (quote) {
      if (char === quote) quote = "";
    } else if (char === '"' || char === "'") {
      quote = char;
    } else if (char === ">") {
      end = i;
      break;
    }
  }
  if (end < 0) return svgText;

  const attributeNames = svgText.slice(start, end + 1).replace(QUOTED_VALUE, '""');
  const missing: string[] = [];
  if (!/\sxmlns\s*=/.test(attributeNames)) missing.push(`xmlns="${SVG_NAMESPACE}"`);
  if (/xlink:/.test(svgText) && !/\sxmlns:xlink\s*=/.test(attributeNames)) missing.push(`xmlns:xlink="${XLINK_NAMESPACE}"`);
  if (missing.length === 0) return svgText;
  return `${svgText.slice(0, start + 4)} ${missing.join(" ")}${svgText.slice(start + 4)}`;
}

/** The SVG text as an XML document, or null when it is not well-formed XML or its root is not <svg>. */
function parseSvg(svgText: string): Document | null {
  let doc: Document;
  try {
    doc = new DOMParser().parseFromString(withSvgNamespaces(svgText), "image/svg+xml");
  } catch {
    return null;
  }
  // Browsers report a parse error as a <parsererror> element — as the whole document (Firefox) or inside it (Chrome).
  if (doc.getElementsByTagName("parsererror").length > 0) return null;
  const root = doc.documentElement;
  if (!root || root.localName !== "svg") return null;
  return doc;
}

interface IntrinsicSize {
  width: number;
  height: number;
  /** True when the size came from a usable viewBox (so the drawing already scales). */
  fromViewBox: boolean;
}

/** The SVG's own size: its viewBox (four numbers, a width and height above 0), else numeric width and height. */
function intrinsicSize(root: Element): IntrinsicSize | null {
  const viewBox = root.getAttribute("viewBox");
  if (viewBox !== null) {
    const parts = viewBox.trim().split(/[\s,]+/);
    if (parts.length === 4 && parts.every((part) => NUMBER.test(part))) {
      const width = Number(parts[2]);
      const height = Number(parts[3]);
      if (width > 0 && height > 0) return { width, height, fromViewBox: true };
    }
  }
  const width = lengthInPixels(root.getAttribute("width"));
  const height = lengthInPixels(root.getAttribute("height"));
  if (width !== null && height !== null && width > 0 && height > 0) return { width, height, fromViewBox: false };
  return null;
}

function lengthInPixels(value: string | null): number | null {
  if (value === null) return null;
  const match = PIXEL_LENGTH.exec(value);
  return match ? Number(match[1]) : null;
}

/** The size to draw a drawing of this shape: SVG_TARGET_HEIGHT high, no wider than SVG_MAX_WIDTH, whole pixels, at least 1. */
function fitSize(width: number, height: number): { width: number; height: number } {
  let drawnWidth = (width / height) * SVG_TARGET_HEIGHT;
  let drawnHeight = SVG_TARGET_HEIGHT;
  if (drawnWidth > SVG_MAX_WIDTH) {
    drawnWidth = SVG_MAX_WIDTH;
    drawnHeight = (height / width) * SVG_MAX_WIDTH;
  }
  return { width: Math.max(1, Math.round(drawnWidth)), height: Math.max(1, Math.round(drawnHeight)) };
}

/**
 * The size, in pixels, the PNG of this SVG will have — or null when the text is not a readable SVG (not
 * well-formed XML, a root that is not <svg>, or no size of its own: no viewBox and a width or height that is
 * missing or in %, em, …). Pure but for DOMParser, which the browser and jsdom both have.
 */
export function svgRasterSize(svgText: string): { width: number; height: number } | null {
  const root = parseSvg(svgText)?.documentElement;
  const size = root ? intrinsicSize(root) : null;
  return size ? fitSize(size.width, size.height) : null;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(SVG_UNREADABLE_MESSAGE));
    image.src = src;
  });
}

function canvasToPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    // A canvas the SVG tainted (a <foreignObject> does it in some browsers) throws SecurityError right here.
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error(SVG_UNREADABLE_MESSAGE))), "image/png");
  });
}

/**
 * The SVG file as a PNG file — the SVG drawn at svgRasterSize on a transparent canvas — named like the SVG with
 * .svg replaced by .png. The root gets explicit width and height (a browser draws an SVG without them at no
 * useful size) and the viewBox is kept; when there was none (or none usable) one is made from the original width
 * and height, so the drawing scales to the new size. The temporary object URL is always revoked.
 *
 * Rejects with an Error whose message is Thai and ready to show: too big, or — for every other failure (not
 * XML, no size, the image would not load, a tainted canvas, no PNG came out) — "cannot read this file".
 */
export async function svgFileToPng(file: File): Promise<File> {
  if (file.size > MAX_SVG_BYTES) throw new Error(SVG_TOO_BIG_MESSAGE);

  let objectUrl: string | null = null;
  try {
    const doc = parseSvg(await file.text());
    const root = doc?.documentElement;
    const intrinsic = root ? intrinsicSize(root) : null;
    if (!root || !intrinsic) throw new Error(SVG_UNREADABLE_MESSAGE);

    const { width, height } = fitSize(intrinsic.width, intrinsic.height);
    if (!intrinsic.fromViewBox) root.setAttribute("viewBox", `0 0 ${intrinsic.width} ${intrinsic.height}`);
    root.setAttribute("width", String(width));
    root.setAttribute("height", String(height));

    const markup = new XMLSerializer().serializeToString(root);
    objectUrl = URL.createObjectURL(new Blob([markup], { type: "image/svg+xml;charset=utf-8" }));
    const image = await loadImage(objectUrl);

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error(SVG_UNREADABLE_MESSAGE);
    // Nothing is filled first: the PNG's background stays transparent.
    context.drawImage(image, 0, 0, width, height);

    const png = await canvasToPng(canvas);
    return new File([png], `${file.name.replace(/\.svg$/i, "") || "logo"}.png`, { type: "image/png" });
  } catch {
    throw new Error(SVG_UNREADABLE_MESSAGE);
  } finally {
    if (objectUrl !== null) URL.revokeObjectURL(objectUrl);
  }
}
