/**
 * app/quotation/resampleImage.ts — the quotation's image PDF draws each sheet with html2canvas, which shrinks a picture in ONE step
 * at the canvas's default (low) smoothing: the thin pen strokes of a signature come out jagged. The helper draws a picture in
 * halving steps, at "high" smoothing, onto canvases that end at exactly the pixels the picture will occupy, and hands back that
 * last canvas as a PNG data URL.
 *
 * jsdom draws nothing: the canvas's `getContext` / `toDataURL` and the global `Image` are stood in for, so what is pinned here is
 * the STEPS taken, the SMOOTHING set before every draw, the SIZES asked for and what happens when something fails.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import {
  containedSize,
  resampleSteps,
  resampleToDataUrl,
  loadImageForCanvas,
  resampleImgForCanvas,
  widerCloudinarySrc,
  IMAGE_WAIT_MS,
} from "@/app/quotation/resampleImage";
import { cloudinaryResized } from "@/app/lib/cloudinaryUrl";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  document.body.innerHTML = "";
});

const size = (width: number, height: number) => ({ width, height });

describe("containedSize — what object-fit: contain makes of a picture in a box", () => {
  it("a wide picture in a tall box is as wide as the box", () => {
    const out = containedSize(size(480, 160), size(100, 100));
    expect(out.width).toBeCloseTo(100, 10);
    expect(out.height).toBeCloseTo(100 / 3, 10);
  });

  it("a tall picture in a wide box is as tall as the box", () => {
    const out = containedSize(size(100, 300), size(180, 64));
    expect(out.height).toBeCloseTo(64, 10);
    expect(out.width).toBeCloseTo(64 / 3, 10);
  });

  it("a picture of the box's own shape fills it", () => {
    expect(containedSize(size(480, 160), size(180, 60))).toEqual({ width: 180, height: 60 });
  });

  it("a small picture is scaled UP to the box, as contain does", () => {
    expect(containedSize(size(50, 20), size(100, 100))).toEqual({ width: 100, height: 40 });
  });

  it("nothing to contain when a size is not positive: 0 × 0", () => {
    expect(containedSize(size(0, 160), size(100, 100))).toEqual({ width: 0, height: 0 });
    expect(containedSize(size(480, 160), size(0, 60))).toEqual({ width: 0, height: 0 });
    expect(containedSize(size(480, 160), size(100, -1))).toEqual({ width: 0, height: 0 });
  });
});

describe("resampleSteps — the sizes drawn on the way, the last one being the target", () => {
  it("480 × 160 down to 120 × 40: two halvings, the second one landing on the target", () => {
    expect(resampleSteps(size(480, 160), size(120, 40))).toEqual([size(240, 80), size(120, 40)]);
  });

  it("480 × 160 down to 100 × 33: two halvings, then one last draw that is less than a halving", () => {
    expect(resampleSteps(size(480, 160), size(100, 33))).toEqual([size(240, 80), size(120, 40), size(100, 33)]);
  });

  it("a target bigger than the picture is drawn once", () => {
    expect(resampleSteps(size(480, 160), size(540, 180))).toEqual([size(540, 180)]);
  });

  it("a target as big as the picture is drawn once, too", () => {
    expect(resampleSteps(size(480, 160), size(480, 160))).toEqual([size(480, 160)]);
  });

  it("a target between a half and the whole is drawn once (a step of less than a halving has nothing to alias)", () => {
    expect(resampleSteps(size(480, 160), size(360, 120))).toEqual([size(360, 120)]);
  });

  it("every step but the last is a halving, the last is more than a half of the step before, and none goes below the target", () => {
    const cases: Array<[ReturnType<typeof size>, ReturnType<typeof size>]> = [
      [size(4000, 1000), size(100, 25)],
      [size(1999, 777), size(123, 48)],
      [size(480, 160), size(37, 12)],
      [size(5000, 10), size(100, 1)],
      [size(1000, 1000), size(1, 1)],
    ];
    for (const [from, to] of cases) {
      const steps = resampleSteps(from, to);
      expect(steps[steps.length - 1]).toEqual(to);
      let before = from;
      steps.forEach((step, i) => {
        const half = size(Math.round(before.width / 2), Math.round(before.height / 2));
        expect(step.width).toBeGreaterThanOrEqual(to.width);
        expect(step.height).toBeGreaterThanOrEqual(to.height);
        if (i < steps.length - 1) {
          expect(step).toEqual(half);
        } else if (step.width !== half.width || step.height !== half.height) {
          // The last step is not a halving only because a halving would have gone under the target.
          expect(before.width / 2 < to.width || before.height / 2 < to.height).toBe(true);
        }
        before = step;
      });
    }
  });

  it("refuses a size that is not at least 1 × 1 (it would never end)", () => {
    expect(() => resampleSteps(size(480, 160), size(0, 40))).toThrow(RangeError);
    expect(() => resampleSteps(size(480, 160), size(120, 0))).toThrow(RangeError);
    expect(() => resampleSteps(size(0, 160), size(120, 40))).toThrow(RangeError);
  });
});

/** Stand in for the canvas's 2d context: every `drawImage` is written down with the smoothing the context had at that moment. */
interface Draw {
  canvas: HTMLCanvasElement;
  source: unknown;
  args: number[];
  enabled: boolean;
  quality: string;
}
function stubCanvas({ context = true }: { context?: boolean } = {}) {
  const canvases: HTMLCanvasElement[] = [];
  const draws: Draw[] = [];
  const makeContext = (canvas: HTMLCanvasElement) => {
    const ctx = {
      imageSmoothingEnabled: false,
      imageSmoothingQuality: "low",
      drawImage(source: unknown, ...args: number[]) {
        draws.push({ canvas, source, args, enabled: ctx.imageSmoothingEnabled, quality: ctx.imageSmoothingQuality });
      },
    };
    return ctx;
  };
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) {
    if (!context) return null;
    canvases.push(this);
    return makeContext(this);
  } as unknown as HTMLCanvasElement["getContext"]);
  const toDataURL = vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockImplementation(function (this: HTMLCanvasElement, type?: string) {
    return `data:${type};size=${this.width}x${this.height}`;
  });
  return { canvases, draws, toDataURL };
}

describe("resampleToDataUrl — halving steps, high quality, the last canvas as a PNG", () => {
  it("480 × 160 down to 120 × 40: a canvas of 240 × 80 drawn from the picture, then one of 120 × 40 drawn from that canvas", () => {
    const { canvases, draws } = stubCanvas();
    const picture = document.createElement("img");
    resampleToDataUrl(picture, size(480, 160), size(120, 40));
    expect(canvases.map((c) => [c.width, c.height])).toEqual([[240, 80], [120, 40]]);
    expect(draws).toHaveLength(2);
    expect(draws[0].source).toBe(picture);
    expect(draws[0].args).toEqual([0, 0, 240, 80]);
    expect(draws[1].source).toBe(canvases[0]);
    expect(draws[1].args).toEqual([0, 0, 120, 40]);
  });

  it("returns the LAST canvas as a PNG data URL (and asks for PNG: a signature may have see-through paper)", () => {
    const { toDataURL } = stubCanvas();
    const url = resampleToDataUrl(document.createElement("img"), size(480, 160), size(120, 40));
    expect(url).toBe("data:image/png;size=120x40");
    expect(toDataURL).toHaveBeenCalledTimes(1);
    expect(toDataURL).toHaveBeenCalledWith("image/png");
  });

  it("every draw has smoothing on, at HIGH quality, set before the draw (a canvas's default is low)", () => {
    const { draws } = stubCanvas();
    resampleToDataUrl(document.createElement("img"), size(480, 160), size(100, 33));
    expect(draws).toHaveLength(3);
    for (const draw of draws) {
      expect(draw.enabled).toBe(true);
      expect(draw.quality).toBe("high");
    }
  });

  it("a target bigger than the picture draws once, straight from the picture", () => {
    const { canvases, draws } = stubCanvas();
    const picture = document.createElement("img");
    const url = resampleToDataUrl(picture, size(480, 160), size(540, 180));
    expect(canvases).toHaveLength(1);
    expect(draws[0].source).toBe(picture);
    expect(draws[0].args).toEqual([0, 0, 540, 180]);
    expect(url).toBe("data:image/png;size=540x180");
  });

  it("throws when a canvas gives no 2d context (the caller then leaves the picture as it was)", () => {
    stubCanvas({ context: false });
    expect(() => resampleToDataUrl(document.createElement("img"), size(480, 160), size(120, 40))).toThrow();
  });
});

type ImageMode = "load" | "error" | "hang";

/**
 * A stand-in for `new Image()`: it records the crossOrigin it had WHEN src was set, and loads (or fails, or hangs) on a microtask.
 * `modeFor` / `naturalFor` decide per src (the wider picture and the original are different srcs); otherwise `mode` / `natural` do.
 */
class FakeImage {
  static instances: FakeImage[] = [];
  static mode: ImageMode = "load";
  static modeFor: ((src: string) => ImageMode) | null = null;
  static natural = { width: 480, height: 160 };
  static naturalFor: ((src: string) => { width: number; height: number }) | null = null;
  crossOrigin: string | null = null;
  crossOriginWhenSrcWasSet: string | null | undefined;
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  naturalWidth = 0;
  naturalHeight = 0;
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
    const natural = FakeImage.naturalFor?.(value) ?? FakeImage.natural;
    this.naturalWidth = natural.width;
    this.naturalHeight = natural.height;
    const mode = FakeImage.modeFor?.(value) ?? FakeImage.mode;
    queueMicrotask(() => {
      if (mode === "load") this.onload?.();
      else if (mode === "error") this.onerror?.();
    });
  }
}
function stubImage(mode: ImageMode = "load", natural = { width: 480, height: 160 }) {
  FakeImage.instances = [];
  FakeImage.mode = mode;
  FakeImage.modeFor = null;
  FakeImage.natural = natural;
  FakeImage.naturalFor = null;
  vi.stubGlobal("Image", FakeImage);
}

describe("loadImageForCanvas — the picture fetched with CORS, so drawing it does not taint the canvas", () => {
  it("sets crossOrigin to anonymous BEFORE the src, and resolves with the loaded image", async () => {
    stubImage("load");
    const image = await loadImageForCanvas("https://res.cloudinary.com/demo/image/upload/a.png");
    expect(FakeImage.instances).toHaveLength(1);
    expect(image).toBe(FakeImage.instances[0]);
    expect(FakeImage.instances[0].src).toBe("https://res.cloudinary.com/demo/image/upload/a.png");
    expect(FakeImage.instances[0].crossOriginWhenSrcWasSet).toBe("anonymous");
  });

  it("rejects when the picture fails to load", async () => {
    stubImage("error");
    await expect(loadImageForCanvas("https://res.cloudinary.com/demo/image/upload/a.png")).rejects.toThrow();
  });

  it("rejects when the picture does not answer in time — and not before", async () => {
    stubImage("hang");
    vi.useFakeTimers();
    const outcome = vi.fn();
    const promise = loadImageForCanvas("https://res.cloudinary.com/demo/image/upload/a.png", 1000).catch(outcome);
    await vi.advanceTimersByTimeAsync(999);
    expect(outcome).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await promise;
    expect(outcome).toHaveBeenCalledTimes(1);
  });

  it("waits IMAGE_WAIT_MS (5 s) by default — the same patience as the paper's own wait for its pictures", async () => {
    expect(IMAGE_WAIT_MS).toBe(5000);
    stubImage("hang");
    vi.useFakeTimers();
    const outcome = vi.fn();
    const promise = loadImageForCanvas("https://res.cloudinary.com/demo/image/upload/a.png").catch(outcome);
    await vi.advanceTimersByTimeAsync(4999);
    expect(outcome).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await promise;
    expect(outcome).toHaveBeenCalledTimes(1);
  });
});

const SIGNATURE_URL = "https://res.cloudinary.com/demo/image/upload/f_auto,q_auto,c_limit,w_480/samples/mycom/signatures/sig.png";
/** The same picture asked for at 1080 px wide and best quality — what a 540 px canvas picture is fetched as (twice its width). */
const WIDER_URL = "https://res.cloudinary.com/demo/image/upload/f_auto,q_auto:best,c_limit,w_1080/samples/mycom/signatures/sig.png";

describe("widerCloudinarySrc — the same Cloudinary picture, asked for wider and at best quality", () => {
  const STORED = "https://res.cloudinary.com/demo/image/upload/v1700000000/samples/mycom/signatures/sig.png";

  it("rewrites exactly the segment cloudinaryResized(url, 480) writes — the real thing, not a copy of its shape", () => {
    const resized = cloudinaryResized(STORED, 480);
    expect(resized).toBe("https://res.cloudinary.com/demo/image/upload/f_auto,q_auto,c_limit,w_480/v1700000000/samples/mycom/signatures/sig.png");
    expect(widerCloudinarySrc(resized as string, 1080)).toBe(
      "https://res.cloudinary.com/demo/image/upload/f_auto,q_auto:best,c_limit,w_1080/v1700000000/samples/mycom/signatures/sig.png",
    );
  });

  it("accepts whatever quality the segment has (q_80, q_auto:best) and any width, and writes q_auto:best", () => {
    const base = "https://res.cloudinary.com/demo/image/upload";
    expect(widerCloudinarySrc(`${base}/f_auto,q_80,c_limit,w_300/a.png`, 900)).toBe(`${base}/f_auto,q_auto:best,c_limit,w_900/a.png`);
    expect(widerCloudinarySrc(`${base}/f_auto,q_auto:best,c_limit,w_1200/a.png`, 900)).toBe(`${base}/f_auto,q_auto:best,c_limit,w_900/a.png`);
  });

  it("the width is a whole number of at least 1 and at most 2000", () => {
    const at = (width: number) => widerCloudinarySrc(SIGNATURE_URL, width);
    expect(at(1080.4)).toContain(",w_1080/");
    expect(at(1080.5)).toContain(",w_1081/");
    expect(at(2000)).toContain(",w_2000/");
    expect(at(2001)).toContain(",w_2000/");
    expect(at(99999)).toContain(",w_2000/");
    expect(at(Infinity)).toBeNull();
    expect(at(1)).toContain(",w_1/");
    expect(at(0.4)).toContain(",w_1/");
    expect(at(0)).toContain(",w_1/");
    expect(at(-50)).toContain(",w_1/");
    expect(at(NaN)).toBeNull();
  });

  it("keeps everything else: the host, the rest of the path, the query", () => {
    expect(widerCloudinarySrc(`${SIGNATURE_URL}?x=1&y=two`, 1080)).toBe(
      "https://res.cloudinary.com/demo/image/upload/f_auto,q_auto:best,c_limit,w_1080/samples/mycom/signatures/sig.png?x=1&y=two",
    );
    expect(widerCloudinarySrc("https://res.cloudinary.com/demo/image/upload/f_auto,q_auto,c_limit,w_480/v12/a%20b/c.png", 1080)).toBe(
      "https://res.cloudinary.com/demo/image/upload/f_auto,q_auto:best,c_limit,w_1080/v12/a%20b/c.png",
    );
  });

  it("null for a URL that is not an image on res.cloudinary.com over https", () => {
    expect(widerCloudinarySrc("https://example.com/image/upload/f_auto,q_auto,c_limit,w_480/a.png", 1080)).toBeNull();
    expect(widerCloudinarySrc("http://res.cloudinary.com/demo/image/upload/f_auto,q_auto,c_limit,w_480/a.png", 1080)).toBeNull();
    expect(widerCloudinarySrc("https://res.cloudinary.com.evil.test/demo/image/upload/f_auto,q_auto,c_limit,w_480/a.png", 1080)).toBeNull();
    expect(widerCloudinarySrc("https://res.cloudinary.com/demo/video/upload/f_auto,q_auto,c_limit,w_480/a.mp4", 1080)).toBeNull();
    expect(widerCloudinarySrc("data:image/png;base64,AAAA", 1080)).toBeNull();
    expect(widerCloudinarySrc("blob:https://example.com/1234", 1080)).toBeNull();
  });

  it("null when the FIRST segment after /image/upload/ is not exactly the shape cloudinaryResized writes", () => {
    const base = "https://res.cloudinary.com/demo/image/upload";
    // No transformation at all: the stored picture itself.
    expect(widerCloudinarySrc(`${base}/v1700000000/samples/a.png`, 1080)).toBeNull();
    // Another transformation.
    expect(widerCloudinarySrc(`${base}/w_800,f_jpg/a.png`, 1080)).toBeNull();
    expect(widerCloudinarySrc(`${base}/c_limit,w_480/a.png`, 1080)).toBeNull();
    expect(widerCloudinarySrc(`${base}/f_auto,q_auto,w_480/a.png`, 1080)).toBeNull();
    expect(widerCloudinarySrc(`${base}/f_auto,q_auto,c_limit,w_480,e_sharpen/a.png`, 1080)).toBeNull();
    expect(widerCloudinarySrc(`${base}/e_sharpen,f_auto,q_auto,c_limit,w_480/a.png`, 1080)).toBeNull();
    expect(widerCloudinarySrc(`${base}/f_auto,q_auto,c_limit,w_/a.png`, 1080)).toBeNull();
    expect(widerCloudinarySrc(`${base}/f_auto,q_auto,c_limit,w_48a/a.png`, 1080)).toBeNull();
    expect(widerCloudinarySrc(`${base}/f_auto,q_,c_limit,w_480/a.png`, 1080)).toBeNull();
    // The shape is there, but not FIRST.
    expect(widerCloudinarySrc(`${base}/v12/f_auto,q_auto,c_limit,w_480/a.png`, 1080)).toBeNull();
    // Nothing after the segment: it is the public id, not a transformation.
    expect(widerCloudinarySrc(`${base}/f_auto,q_auto,c_limit,w_480`, 1080)).toBeNull();
  });

  it("never throws: null for a string that is not a URL", () => {
    expect(widerCloudinarySrc("", 1080)).toBeNull();
    expect(widerCloudinarySrc("not a url", 1080)).toBeNull();
    expect(widerCloudinarySrc("/image/upload/f_auto,q_auto,c_limit,w_480/a.png", 1080)).toBeNull();
    expect(widerCloudinarySrc("https://", 1080)).toBeNull();
  });
});

/** An `<img>` as the clone holds it: in the document, laid out at `box` CSS px, loaded (or not) at `natural` px. */
function cloneImg({
  complete = true,
  natural = size(480, 160),
  box = size(180, 60),
  src = SIGNATURE_URL,
}: { complete?: boolean; natural?: ReturnType<typeof size>; box?: ReturnType<typeof size>; src?: string | null } = {}) {
  const img = document.createElement("img");
  if (src !== null) img.setAttribute("src", src);
  Object.defineProperty(img, "complete", { value: complete, configurable: true });
  Object.defineProperty(img, "naturalWidth", { value: complete ? natural.width : 0, configurable: true });
  Object.defineProperty(img, "naturalHeight", { value: complete ? natural.height : 0, configurable: true });
  img.getBoundingClientRect = () => ({ width: box.width, height: box.height, x: 0, y: 0, top: 0, left: 0, right: box.width, bottom: box.height, toJSON() {} }) as DOMRect;
  document.body.appendChild(img);
  return img;
}

describe("resampleImgForCanvas — an <img> of the clone, put at the pixels it will occupy on the canvas", () => {
  it("replaces its src with the PNG, sets its CSS size to the contained size, and says so (480 × 160 in a 180 × 60 box, scale 3)", async () => {
    stubImage("load");
    const { canvases } = stubCanvas();
    const img = cloneImg();
    const done = await resampleImgForCanvas(img, 3);
    expect(done).toBe(true);
    // 180 × 60 CSS px at scale 3 is 540 × 180 canvas px — a bigger picture than the 480 × 160 one, so one draw.
    expect(canvases.map((c) => [c.width, c.height])).toEqual([[540, 180]]);
    expect(img.getAttribute("src")).toBe("data:image/png;size=540x180");
    expect(img.style.width).toBe("180px");
    expect(img.style.height).toBe("60px");
    // The stylesheet's caps and object-fit must not shrink or letterbox a picture that is already the right size.
    expect(img.style.maxWidth).toBe("none");
    expect(img.style.maxHeight).toBe("none");
    expect(img.style.objectFit).toBe("fill");
  });

  it("fetches a WIDER picture first, with CORS: twice the canvas width (540 px at scale 3 → w_1080), best quality", async () => {
    stubImage("load");
    stubCanvas();
    await resampleImgForCanvas(cloneImg(), 3);
    expect(FakeImage.instances).toHaveLength(1);
    expect(FakeImage.instances[0].src).toBe(WIDER_URL);
    expect(FakeImage.instances[0].crossOriginWhenSrcWasSet).toBe("anonymous");
  });

  it("the wider picture is asked for at twice the canvas width, at most 2000: scale 2 → 360 px → w_720; a 1500 px canvas → w_2000", async () => {
    stubImage("load");
    stubCanvas();
    await resampleImgForCanvas(cloneImg(), 2);
    expect(FakeImage.instances[0].src).toContain(",w_720/");
    FakeImage.instances = [];
    await resampleImgForCanvas(cloneImg({ natural: size(2000, 1000), box: size(500, 250) }), 3);
    expect(FakeImage.instances[0].src).toContain(",c_limit,w_2000/");
  });

  it("resamples the WIDER picture: a 1080 × 360 picture goes to 540 × 180 in one halving, and the img's CSS size is still target ÷ scale", async () => {
    stubImage("load");
    FakeImage.naturalFor = (src) => (src === WIDER_URL ? size(1080, 360) : size(480, 160));
    const { canvases, draws } = stubCanvas();
    const img = cloneImg();
    expect(await resampleImgForCanvas(img, 3)).toBe(true);
    expect(canvases.map((c) => [c.width, c.height])).toEqual([[540, 180]]);
    expect(draws).toHaveLength(1);
    expect(draws[0].source).toBe(FakeImage.instances[0]);
    expect(FakeImage.instances[0].src).toBe(WIDER_URL);
    expect(img.getAttribute("src")).toBe("data:image/png;size=540x180");
    expect(img.style.width).toBe("180px");
    expect(img.style.height).toBe("60px");
  });

  it("a wider picture much bigger than the target is halved on the way: 2000 × 667 down to 540 × 180 takes 1000 × 334, then 540 × 180", async () => {
    stubImage("load");
    FakeImage.naturalFor = (src) => (src === WIDER_URL ? size(2000, 667) : size(480, 160));
    const { canvases } = stubCanvas();
    const img = cloneImg();
    await resampleImgForCanvas(img, 3);
    // In the 180 × 60 box a 2000 × 667 picture is 179.94 × 60 (its height binds): 539.8 × 180 canvas px, so 540 × 180.
    expect(canvases.map((c) => [c.width, c.height])).toEqual([[1000, 334], [540, 180]]);
  });

  it("recomputes the contained size and the target from the WIDER picture's natural size: the shape may differ by rounding", async () => {
    stubImage("load");
    // 1080 × 361 is a hair taller than 3 : 1, so in a 180 × 60 box its height binds: 179.50 × 60 → 538.504 × 180 → 539 × 180.
    FakeImage.naturalFor = (src) => (src === WIDER_URL ? size(1080, 361) : size(480, 160));
    const { canvases } = stubCanvas();
    const img = cloneImg();
    expect(await resampleImgForCanvas(img, 3)).toBe(true);
    // 1080 × 361 halves to 540 × 181 (180.5 rounds up), which is still over the target, and then the last draw lands on 539 × 180.
    expect(canvases.map((c) => [c.width, c.height])).toEqual([[540, 181], [539, 180]]);
    expect(img.getAttribute("src")).toBe("data:image/png;size=539x180");
    // The CSS size is still the canvas size over the scale: 539 / 3 and 180 / 3.
    expect(parseFloat(img.style.width)).toBeCloseTo(539 / 3, 6);
    expect(parseFloat(img.style.height)).toBeCloseTo(60, 6);
  });

  it("falls back to the picture the clone shows when the wider one cannot be fetched", async () => {
    stubImage("load");
    FakeImage.modeFor = (src) => (src === WIDER_URL ? "error" : "load");
    const { canvases } = stubCanvas();
    const img = cloneImg();
    expect(await resampleImgForCanvas(img, 3)).toBe(true);
    expect(FakeImage.instances.map((i) => i.src)).toEqual([WIDER_URL, SIGNATURE_URL]);
    expect(FakeImage.instances[1].crossOriginWhenSrcWasSet).toBe("anonymous");
    expect(canvases.map((c) => [c.width, c.height])).toEqual([[540, 180]]);
    expect(img.getAttribute("src")).toBe("data:image/png;size=540x180");
    expect(img.style.width).toBe("180px");
    expect(img.style.height).toBe("60px");
  });

  it("falls back to the picture the clone shows when the wider one does not answer in time", async () => {
    stubImage("load");
    FakeImage.modeFor = (src) => (src === WIDER_URL ? "hang" : "load");
    stubCanvas();
    vi.useFakeTimers();
    const img = cloneImg();
    const done = resampleImgForCanvas(img, 3);
    await vi.advanceTimersByTimeAsync(IMAGE_WAIT_MS);
    expect(await done).toBe(true);
    expect(FakeImage.instances.map((i) => i.src)).toEqual([WIDER_URL, SIGNATURE_URL]);
    expect(img.getAttribute("src")).toBe("data:image/png;size=540x180");
  });

  it("a src that is not the shape cloudinaryResized writes is fetched as it is, with no second try", async () => {
    stubImage("load");
    stubCanvas();
    const other = "https://example.com/uploads/sig.png";
    const img = cloneImg({ src: other });
    expect(await resampleImgForCanvas(img, 3)).toBe(true);
    expect(FakeImage.instances.map((i) => i.src)).toEqual([other]);
    expect(img.getAttribute("src")).toBe("data:image/png;size=540x180");
  });

  it("a small original comes back at its own size (c_limit never enlarges): 200 × 67 for a 540 × 180 target is drawn once, up", async () => {
    stubImage("load");
    FakeImage.naturalFor = (src) => (src === WIDER_URL ? size(200, 67) : size(480, 160));
    const { canvases } = stubCanvas();
    const img = cloneImg();
    expect(await resampleImgForCanvas(img, 3)).toBe(true);
    expect(canvases).toHaveLength(1);
    expect(img.getAttribute("src")).toMatch(/^data:image\/png;size=\d+x\d+$/);
    expect(img.style.maxWidth).toBe("none");
  });

  it("scale 2 makes the canvas 360 × 120: a shrink of 480 × 160, so a draw from the picture (a step of 0.75 needs no halving)", async () => {
    stubImage("load");
    const { canvases, draws } = stubCanvas();
    const img = cloneImg();
    await resampleImgForCanvas(img, 2);
    expect(canvases.map((c) => [c.width, c.height])).toEqual([[360, 120]]);
    expect(draws[0].source).toBe(FakeImage.instances[0]);
    expect(img.getAttribute("src")).toBe("data:image/png;size=360x120");
    expect(img.style.width).toBe("180px");
  });

  it("a big shrink goes by halvings: a 2000 × 1000 picture in a 100 × 50 box at scale 3 is drawn at 1000 × 500, then 500 × 250, then 300 × 150", async () => {
    stubImage("load", { width: 2000, height: 1000 });
    const { canvases } = stubCanvas();
    const img = cloneImg({ natural: size(2000, 1000), box: size(100, 50) });
    expect(await resampleImgForCanvas(img, 3)).toBe(true);
    expect(canvases.map((c) => [c.width, c.height])).toEqual([[1000, 500], [500, 250], [300, 150]]);
    expect(img.getAttribute("src")).toBe("data:image/png;size=300x150");
  });

  it("measures the picture's box as it is laid out (object-fit: contain of its natural shape in that box), not the box itself", async () => {
    stubImage("load", { width: 480, height: 160 });
    const { canvases } = stubCanvas();
    // A 100 × 100 box round a 3 : 1 picture: contain makes it 100 × 33.33.
    const img = cloneImg({ box: size(100, 100) });
    await resampleImgForCanvas(img, 3);
    expect(canvases.map((c) => [c.width, c.height])).toEqual([[300, 100]]);
    expect(parseFloat(img.style.width)).toBeCloseTo(100, 6);
    // Its CSS size is the canvas size over the scale, so html2canvas draws it 1 : 1 with no resampling of its own.
    expect(parseFloat(img.style.height) * 3).toBeCloseTo(100, 6);
  });

  it("leaves the picture as it was, and says so, when it is not loaded and cannot be waited for (no decode())", async () => {
    stubImage("load");
    stubCanvas();
    const img = cloneImg({ complete: false });
    expect(await resampleImgForCanvas(img, 3)).toBe(false);
    expect(img.getAttribute("src")).toBe(SIGNATURE_URL);
    expect(img.getAttribute("style")).toBeNull();
    // Not even a second fetch was started: nothing was waited for.
    expect(FakeImage.instances).toHaveLength(0);
  });

  it("waits for decode() when the picture is still loading, and goes on once it has loaded", async () => {
    stubImage("load");
    stubCanvas();
    const img = cloneImg({ complete: false });
    Object.defineProperty(img, "decode", {
      configurable: true,
      value: () => {
        Object.defineProperty(img, "complete", { value: true, configurable: true });
        Object.defineProperty(img, "naturalWidth", { value: 480, configurable: true });
        Object.defineProperty(img, "naturalHeight", { value: 160, configurable: true });
        return Promise.resolve();
      },
    });
    expect(await resampleImgForCanvas(img, 3)).toBe(true);
    expect(img.getAttribute("src")).toBe("data:image/png;size=540x180");
  });

  it("leaves the picture as it was when decode() rejects (a broken picture)", async () => {
    stubImage("load");
    stubCanvas();
    const img = cloneImg({ complete: false });
    Object.defineProperty(img, "decode", { configurable: true, value: () => Promise.reject(new Error("broken")) });
    expect(await resampleImgForCanvas(img, 3)).toBe(false);
    expect(img.getAttribute("src")).toBe(SIGNATURE_URL);
    expect(img.getAttribute("style")).toBeNull();
  });

  it("leaves the picture as it was when it has no box (not laid out: 0 × 0)", async () => {
    stubImage("load");
    stubCanvas();
    const img = cloneImg({ box: size(0, 0) });
    expect(await resampleImgForCanvas(img, 3)).toBe(false);
    expect(img.getAttribute("src")).toBe(SIGNATURE_URL);
    expect(FakeImage.instances).toHaveLength(0);
  });

  it("leaves the picture as it was when it has no src", async () => {
    stubImage("load");
    stubCanvas();
    const img = cloneImg({ src: null });
    expect(await resampleImgForCanvas(img, 3)).toBe(false);
    expect(img.hasAttribute("src")).toBe(false);
    expect(FakeImage.instances).toHaveLength(0);
  });

  it("leaves the picture as it was when the CORS fetch fails — the wider one AND the original (the canvas would be tainted, or the picture is gone)", async () => {
    stubImage("error");
    stubCanvas();
    const img = cloneImg();
    expect(await resampleImgForCanvas(img, 3)).toBe(false);
    expect(FakeImage.instances.map((i) => i.src)).toEqual([WIDER_URL, SIGNATURE_URL]);
    expect(img.getAttribute("src")).toBe(SIGNATURE_URL);
    expect(img.getAttribute("style")).toBeNull();
  });

  it("leaves the picture as it was when the canvas gives no 2d context", async () => {
    stubImage("load");
    stubCanvas({ context: false });
    const img = cloneImg();
    expect(await resampleImgForCanvas(img, 3)).toBe(false);
    expect(img.getAttribute("src")).toBe(SIGNATURE_URL);
    expect(img.getAttribute("style")).toBeNull();
  });

  it("leaves the picture as it was when the canvas will not turn into a PNG (a tainted canvas throws a SecurityError)", async () => {
    stubImage("load");
    const { toDataURL } = stubCanvas();
    toDataURL.mockImplementation(() => {
      throw new DOMException("tainted", "SecurityError");
    });
    const img = cloneImg();
    expect(await resampleImgForCanvas(img, 3)).toBe(false);
    expect(img.getAttribute("src")).toBe(SIGNATURE_URL);
    expect(img.getAttribute("style")).toBeNull();
  });

  it("never throws, whatever goes wrong: a picture whose natural size comes back as 0 × 0 is left as it was", async () => {
    stubImage("load", { width: 0, height: 0 });
    stubCanvas();
    const img = cloneImg();
    await expect(resampleImgForCanvas(img, 3)).resolves.toBe(false);
    expect(img.getAttribute("src")).toBe(SIGNATURE_URL);
  });
});
