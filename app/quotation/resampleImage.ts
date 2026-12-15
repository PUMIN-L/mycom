// Resamples a picture of the quotation's PDF clone before html2canvas draws it. html2canvas draws every <img> with ONE `drawImage` onto
// a canvas whose smoothing quality is the default ("low"), so a picture shrunk to its box — the signature pictures, thin pen
// strokes in a 180 px box — comes out jagged where the browser's own on-screen shrink is smooth (the owner, 2026-12-15). The fix
// is to hand html2canvas a picture that is already the size it will be drawn at: drawn in halving steps, at "high" quality,
// onto canvases that end at exactly the pixels the picture occupies on the sheet's canvas. Client-only (canvas, Image).

export interface PixelSize {
  width: number;
  height: number;
}

/**
 * How long a picture is waited for — the clone's, or the one fetched for the canvas — before it is given up: the same 5 s as the paper's
 * own wait for its pictures (`PICTURE_WAIT_MS` in SheetPaper).
 */
export const IMAGE_WAIT_MS = 5000;

/**
 * What `object-fit: contain` makes of a picture of `natural` size in a `box`: as large as fits, in the picture's own shape, so a
 * small picture is scaled UP and a large one down. 0 × 0 when any of the four numbers is not positive.
 */
export function containedSize(natural: PixelSize, box: PixelSize): PixelSize {
  if (!(natural.width > 0 && natural.height > 0 && box.width > 0 && box.height > 0)) return { width: 0, height: 0 };
  const k = Math.min(box.width / natural.width, box.height / natural.height);
  return { width: natural.width * k, height: natural.height * k };
}

/**
 * The sizes drawn on the way from `from` to `to`, the last one being `to` itself. A picture is halved while a halving would not go
 * under the target (in either direction), so no single step shrinks by more than a half — a bigger step is where thin lines alias —
 * and then one last draw brings it to the exact size (a step of more than a half, or the halving itself when it lands on the target).
 * A target as big as or bigger than the picture, or between a half and the whole of it, is one step. Both sizes must be at least
 * 1 × 1 (a 0 would never end).
 */
export function resampleSteps(from: PixelSize, to: PixelSize): PixelSize[] {
  if (!(from.width >= 1 && from.height >= 1 && to.width >= 1 && to.height >= 1)) {
    throw new RangeError("A picture can only be resampled between sizes of at least 1 × 1.");
  }
  const steps: PixelSize[] = [];
  let current = from;
  while (current.width / 2 >= to.width && current.height / 2 >= to.height) {
    current = { width: Math.round(current.width / 2), height: Math.round(current.height / 2) };
    steps.push(current);
  }
  const last = steps[steps.length - 1];
  if (!last || last.width !== to.width || last.height !== to.height) steps.push({ width: to.width, height: to.height });
  return steps;
}

/**
 * `image` drawn at `target` size in the steps of `resampleSteps(natural, target)`, each onto a canvas of its own with smoothing on at
 * "high" quality (a canvas's default is "low"), and the last canvas as a PNG data URL (PNG: a signature may have see-through paper).
 * Throws when a canvas gives no 2d context, or will not turn into a PNG (a tainted canvas) — the caller leaves the picture as it was.
 */
export function resampleToDataUrl(image: CanvasImageSource, natural: PixelSize, target: PixelSize): string {
  let source: CanvasImageSource = image;
  let canvas: HTMLCanvasElement | undefined;
  for (const step of resampleSteps(natural, target)) {
    canvas = document.createElement("canvas");
    canvas.width = step.width;
    canvas.height = step.height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("A canvas gave no 2d context to draw a picture on.");
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(source, 0, 0, step.width, step.height);
    source = canvas;
  }
  if (!canvas) throw new Error("A picture was resampled in no step.");
  return canvas.toDataURL("image/png");
}

/**
 * The picture at `src` fetched for a canvas: with CORS (`crossOrigin = "anonymous"`, set before the src, which is what html2canvas's
 * `useCORS` does too), so drawing it does not taint the canvas. Rejects when it fails to load or does not answer within `waitMs`.
 */
export function loadImageForCanvas(src: string, waitMs: number = IMAGE_WAIT_MS): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    const timer = setTimeout(() => reject(new Error("The picture did not load in time.")), waitMs);
    image.onload = () => {
      clearTimeout(timer);
      resolve(image);
    };
    image.onerror = () => {
      clearTimeout(timer);
      reject(new Error("The picture could not be loaded."));
    };
    image.crossOrigin = "anonymous";
    image.src = src;
  });
}

/** Whether `img` has its picture, waiting for `decode()` (where the browser has it) when it is still loading. Never throws. */
async function hasPicture(img: HTMLImageElement, waitMs: number): Promise<boolean> {
  const ready = () => img.complete && img.naturalWidth > 0;
  if (ready()) return true;
  if (typeof img.decode !== "function") return false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      img.decode(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("The picture did not load in time.")), waitMs);
      }),
    ]);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
  return ready();
}

/** The widest picture the PDF asks Cloudinary for (a signature's wider copy): plenty for a 180 px box at any scale, and a small file. */
const MAX_WIDER_WIDTH = 2000;

/** A Cloudinary segment as `cloudinaryResized` writes it: `f_auto,q_<quality>,c_limit,w_<width>`. */
const RESIZED_SEGMENT = /^f_auto,q_[^,/]+,c_limit,w_\d+$/;

/**
 * The same Cloudinary picture as `src`, asked for `width` px wide (a whole number, at least 1 and at most 2000) at the best quality:
 * `src` with only its first segment after `/image/upload/` replaced by `f_auto,q_auto:best,c_limit,w_<width>`. `c_limit` never
 * enlarges, so a smaller original simply comes back at its own size. Null — and `src` is to be used as it is — unless `src` is an
 * `https://res.cloudinary.com/…/image/upload/<segment>/…` URL whose first segment is EXACTLY the shape `cloudinaryResized` writes
 * (`f_auto,q_…,c_limit,w_…`), when `width` is not a finite number, or when `src` is not a URL at all. Never throws. The host,
 * the rest of the path and the query are untouched. Why: the page's signature picture is only 480 px wide, so on a 540 px canvas
 * it would be enlarged; a wider copy is shrunk instead, which is what the resampling does well.
 */
export function widerCloudinarySrc(src: string, width: number): string | null {
  try {
    if (!Number.isFinite(width)) return null;
    const url = new URL(src);
    if (url.protocol !== "https:" || url.hostname !== "res.cloudinary.com") return null;
    const marker = "/image/upload/";
    const at = url.pathname.indexOf(marker);
    if (at < 0) return null;
    const head = url.pathname.slice(0, at + marker.length);
    const rest = url.pathname.slice(at + marker.length);
    const slash = rest.indexOf("/");
    if (slash < 0 || !RESIZED_SEGMENT.test(rest.slice(0, slash))) return null;
    const wide = Math.min(MAX_WIDER_WIDTH, Math.max(1, Math.round(width)));
    url.pathname = `${head}f_auto,q_auto:best,c_limit,w_${wide}${rest.slice(slash)}`;
    return url.toString();
  } catch {
    return null;
  }
}

/** The picture at `src` fetched for a canvas, or null when it cannot be (fails, is too slow, or comes back with no size). Never throws. */
async function fetchPicture(src: string): Promise<HTMLImageElement | null> {
  try {
    const image = await loadImageForCanvas(src);
    return image.naturalWidth > 0 && image.naturalHeight > 0 ? image : null;
  } catch {
    return null;
  }
}

/** `natural` shape contained in `box`, times `scale`, in whole pixels — or null when that is less than 1 × 1. */
function canvasSize(natural: PixelSize, box: PixelSize, scale: number): PixelSize | null {
  const contained = containedSize(natural, box);
  const target = { width: Math.round(contained.width * scale), height: Math.round(contained.height * scale) };
  return target.width >= 1 && target.height >= 1 ? target : null;
}

/**
 * Puts an `<img>` of the PDF's CLONE at the pixels it will occupy on the canvas html2canvas draws at `scale`: its laid-out box
 * (it must be in the document, so it has one) with `object-fit: contain` applied to its natural shape, times `scale`, rounded to
 * whole pixels. A WIDER copy of the picture is fetched first, twice that width (`widerCloudinarySrc`; a Cloudinary picture of the
 * shape `cloudinaryResized` writes only), so the picture is shrunk rather than enlarged; when there is no such copy, or it cannot
 * be fetched, the picture the clone shows is fetched instead. Either way it is fetched with CORS, the contained size and the target
 * are worked out AGAIN from the fetched picture's own natural size (the shape may differ by rounding), it is resampled with
 * `resampleToDataUrl`, and becomes the img's `src`; the img's CSS size becomes those pixels over `scale` (no cap, no object-fit:
 * html2canvas then draws it 1 : 1 and does no resampling of its own). Resolves true when it did; false — the img left exactly as
 * it was — when the picture is not loaded, has no box, cannot be fetched or drawn, or anything else goes wrong. It never throws:
 * a PDF must still come out.
 */
export async function resampleImgForCanvas(img: HTMLImageElement, scale: number): Promise<boolean> {
  try {
    if (!(await hasPicture(img, IMAGE_WAIT_MS))) return false;
    const src = img.currentSrc || img.src;
    if (!src) return false;
    const rect = img.getBoundingClientRect();
    if (!(rect.width > 0 && rect.height > 0)) return false;
    const box = { width: rect.width, height: rect.height };

    // What the clone's own picture (already loaded) would make of the box tells how wide a copy is worth fetching.
    const first = canvasSize({ width: img.naturalWidth, height: img.naturalHeight }, box, scale);
    const widerSrc = first ? widerCloudinarySrc(src, Math.min(MAX_WIDER_WIDTH, first.width * 2)) : null;
    const loaded = (widerSrc ? await fetchPicture(widerSrc) : null) ?? (await fetchPicture(src));
    if (!loaded) return false;
    const natural = { width: loaded.naturalWidth, height: loaded.naturalHeight };
    const target = canvasSize(natural, box, scale);
    if (!target) return false;
    const url = resampleToDataUrl(loaded, natural, target);

    // Everything is worked out: only now is the img changed, and none of this can throw.
    img.style.maxWidth = "none";
    img.style.maxHeight = "none";
    img.style.objectFit = "fill";
    img.style.width = `${target.width / scale}px`;
    img.style.height = `${target.height / scale}px`;
    img.src = url;
    return true;
  } catch {
    return false;
  }
}
