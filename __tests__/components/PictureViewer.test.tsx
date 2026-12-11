/**
 * PictureViewer — a gallery picture on a content page is shown in a box at most
 * 512 px high, so an A4 page (text) is too small to read. This is the full-screen
 * viewer the "ขยายภาพ" button opens: the picture at (nearly) its own size on a
 * dark stage, with zoom, drag, pinch, double tap, and previous / next.
 *
 * jsdom does no layout, so the stage's size is stubbed (1000 x 800 below) and a
 * picture's own size is given with `loadImage`. The picture is sized in REAL
 * pixels (width / height) and moved with a translate — never `transform: scale`,
 * which makes a browser enlarge an already-drawn small copy and blur the text.
 */
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { MockInstance } from "vitest";
import PictureViewer from "@/app/components/PictureViewer";

const STAGE = { w: 1000, h: 800 };
const rectOf = (w: number, h: number) =>
  ({ x: 0, y: 0, left: 0, top: 0, right: w, bottom: h, width: w, height: h, toJSON: () => ({}) }) as DOMRect;

const BASE = "https://res.cloudinary.com/demo/image/upload";
const URLS = [`${BASE}/v1/mycom/one.jpg`, `${BASE}/v1/mycom/two.jpg`, `${BASE}/v1/mycom/three.jpg`, `${BASE}/v1/mycom/four.jpg`];
/** The picture "at its own size": Cloudinary's c_limit,w_4000 never enlarges. */
const nearOriginal = (url: string) => url.replace("/upload/", "/upload/f_auto,q_auto:best,c_limit,w_4000/");

let stageSize = STAGE;
let rectSpy: MockInstance;

beforeEach(() => {
  stageSize = STAGE;
  rectSpy = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    return this.getAttribute("data-testid") === "picture-viewer-stage" ? rectOf(stageSize.w, stageSize.h) : rectOf(0, 0);
  });
  document.body.style.overflow = "";
});

afterEach(() => {
  cleanup();
  rectSpy.mockRestore();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Object.defineProperty(navigator, "connection", { value: undefined, configurable: true });
  document.body.style.overflow = "";
});

function renderViewer(over: Partial<React.ComponentProps<typeof PictureViewer>> = {}) {
  const onClose = vi.fn();
  const utils = render(
    <PictureViewer images={URLS} startIndex={0} alt="เครื่องชั่ง PR224" onClose={onClose} {...over} />
  );
  return { onClose, ...utils };
}

const stage = () => screen.getByTestId("picture-viewer-stage");
const image = () => screen.getByTestId("picture-viewer-image") as HTMLImageElement;
const button = (name: string) => screen.getByRole("button", { name });

/** The browser's report of a loaded picture: its own pixel size, then `load`. */
function loadImage(w: number, h: number) {
  const img = image();
  Object.defineProperty(img, "naturalWidth", { value: w, configurable: true });
  Object.defineProperty(img, "naturalHeight", { value: h, configurable: true });
  fireEvent.load(img);
  return img;
}

/** What is on the screen: the picture's size, and how far its centre is from the stage's. */
function box() {
  const img = image();
  const w = parseFloat(img.style.width);
  const h = parseFloat(img.style.height);
  const m = /translate\(\s*(-?[\d.]+)px,\s*(-?[\d.]+)px\s*\)/.exec(img.style.transform);
  if (!m) throw new Error(`no translate in transform: "${img.style.transform}"`);
  return {
    w,
    h,
    x: Number(m[1]) + w / 2 - stageSize.w / 2,
    y: Number(m[2]) + h / 2 - stageSize.h / 2,
  };
}

/** The viewer sizes and places the picture in whole pixels, so readings are good to a pixel or so. */
const near = (actual: number, expected: number, tolerance = 1.5) =>
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(tolerance);

type PointerName = "pointerDown" | "pointerMove" | "pointerUp" | "pointerCancel";
function pointer(name: PointerName, x: number, y: number, o: { id?: number; type?: "mouse" | "touch" } = {}) {
  const id = o.id ?? 1;
  return fireEvent[name](stage(), {
    pointerId: id,
    pointerType: o.type ?? "mouse",
    isPrimary: id === 1,
    button: 0,
    clientX: x,
    clientY: y,
  });
}
const tap = (x: number, y: number, type: "mouse" | "touch" = "mouse") => {
  pointer("pointerDown", x, y, { type });
  pointer("pointerUp", x, y, { type });
};

/** A 2000 x 1000 picture on the 1000 x 800 stage: fit is exactly 1000 x 500. */
function openWide() {
  const utils = renderViewer();
  loadImage(2000, 1000);
  return utils;
}

describe("PictureViewer — opening", () => {
  it("is a modal dialog on document.body, named after the picture, covering the screen", () => {
    renderViewer();
    const dialog = screen.getByRole("dialog", { name: "เครื่องชั่ง PR224" });
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(dialog.getAttribute("data-testid")).toBe("picture-viewer");
    expect(dialog.parentElement).toBe(document.body);
    expect(dialog.className).toMatch(/\bfixed\b/);
    expect(dialog.className).toMatch(/\binset-0\b/);
    expect(dialog.className).toContain("z-[200]");
    expect(dialog.className).toContain("bg-black/90");
    expect(dialog.className).toContain("overscroll-contain");
  });

  it("stops the browser handling a touch on the stage, so a pinch zooms the picture, not the page", () => {
    renderViewer();
    expect(stage().className).toContain("touch-none");
  });

  it("shows the picture at the chosen index, at (nearly) its own size — Cloudinary never enlarges", () => {
    renderViewer({ startIndex: 2 });
    expect(image().getAttribute("src")).toBe(nearOriginal(URLS[2]));
  });

  it("uses a picture that is not on Cloudinary as it is", () => {
    renderViewer({ images: ["/images/local.jpg"] });
    expect(image().getAttribute("src")).toBe("/images/local.jpg");
  });

  it("gives the picture an alt, with its place when there are several", () => {
    renderViewer({ startIndex: 1 });
    expect(image().getAttribute("alt")).toBe("เครื่องชั่ง PR224 (2/4)");
    cleanup();
    renderViewer({ images: [URLS[0]] });
    expect(image().getAttribute("alt")).toBe("เครื่องชั่ง PR224");
  });

  it("shows a spinner and 'กำลังโหลดภาพ...' until the picture has loaded", () => {
    renderViewer();
    expect(screen.getByText("กำลังโหลดภาพ...")).toBeInTheDocument();
    loadImage(2000, 1000);
    expect(screen.queryByText("กำลังโหลดภาพ...")).toBeNull();
  });

  it("measures a picture the browser already had (complete before the viewer mounted)", () => {
    const proto = HTMLImageElement.prototype;
    const saved = (["complete", "naturalWidth", "naturalHeight"] as const).map((key) => ({
      key,
      original: Object.getOwnPropertyDescriptor(proto, key),
    }));
    const values = { complete: true, naturalWidth: 2000, naturalHeight: 1000 };
    for (const { key } of saved) Object.defineProperty(proto, key, { configurable: true, get: () => values[key] });
    try {
      renderViewer();
      expect(screen.queryByText("กำลังโหลดภาพ...")).toBeNull();
      expect(box().w).toBe(1000);
    } finally {
      for (const { key, original } of saved) {
        if (original) Object.defineProperty(proto, key, original);
        else delete (proto as never as Record<string, unknown>)[key];
      }
    }
  });
});

describe("PictureViewer — fitting the picture to the screen", () => {
  it("sizes the picture in real pixels and centres it — no transform: scale, no will-change", () => {
    openWide();
    expect(box()).toEqual({ w: 1000, h: 500, x: 0, y: 0 });
    const img = image();
    expect(img.style.transform).not.toMatch(/scale/);
    expect(img.style.willChange).toBe("");
    expect(img.draggable).toBe(false);
  });

  it("fits an A4 page (595 x 842) by its height", () => {
    renderViewer();
    loadImage(595, 842);
    const b = box();
    expect(b.h).toBe(800);
    expect(b.w).toBe(Math.round(595 * (800 / 842)));
    near(b.x, 0);
    near(b.y, 0);
  });

  it("enlarges a tiny picture at most 2x", () => {
    renderViewer();
    loadImage(100, 50);
    expect(box()).toEqual({ w: 200, h: 100, x: 0, y: 0 });
  });

  it("fits again when the window is resized or the phone is turned", () => {
    openWide();
    stageSize = { w: 500, h: 400 };
    fireEvent(window, new Event("resize"));
    expect(box()).toEqual({ w: 500, h: 250, x: 0, y: 0 });
  });

  it("does not let the page's img { max-width: 100% } cut a zoomed picture down", () => {
    openWide();
    expect(image().className).toContain("max-w-none");
  });
});

describe("PictureViewer — zoom", () => {
  it("+ and − zoom by 1.5 (÷1.5), and 'พอดีจอ' goes back to fit", () => {
    openWide();
    fireEvent.click(button("ซูมเข้า"));
    near(box().w, 1500);
    fireEvent.click(button("ซูมเข้า"));
    near(box().w, 2250);
    fireEvent.click(button("ซูมออก"));
    near(box().w, 1500);
    fireEvent.click(button("พอดีจอ"));
    expect(box()).toEqual({ w: 1000, h: 500, x: 0, y: 0 });
  });

  it("never zooms out past fit, or in past the limit (4x fit here, 2x the picture's own pixels)", () => {
    openWide();
    fireEvent.click(button("ซูมออก"));
    expect(box().w).toBe(1000);
    for (let i = 0; i < 12; i++) fireEvent.click(button("ซูมเข้า"));
    expect(box().w).toBe(4000);
  });

  it("zooms with + = − and 0, and leaves Ctrl / Cmd combinations to the browser's own zoom", () => {
    openWide();
    fireEvent.keyDown(document, { key: "+" });
    near(box().w, 1500);
    fireEvent.keyDown(document, { key: "=" });
    near(box().w, 2250);
    fireEvent.keyDown(document, { key: "-" });
    near(box().w, 1500);
    fireEvent.keyDown(document, { key: "+", ctrlKey: true });
    fireEvent.keyDown(document, { key: "-", metaKey: true });
    near(box().w, 1500);
    fireEvent.keyDown(document, { key: "0" });
    expect(box()).toEqual({ w: 1000, h: 500, x: 0, y: 0 });
  });

  it("the mouse wheel zooms about the pointer, and the page itself does not zoom or scroll", () => {
    openWide();
    // Pointer at (700, 400): 200 right of the stage's centre.
    const notPrevented = fireEvent.wheel(stage(), { deltaY: -100, clientX: 700, clientY: 400 });
    expect(notPrevented).toBe(false); // preventDefault was called — Ctrl+wheel cannot zoom the page
    const b = box();
    const zoom = b.w / 1000;
    expect(zoom).toBeGreaterThan(1);
    // The spot that was under the pointer is still under it.
    near((200 - b.x) / zoom, 200);
    // A wide picture still fits the screen's height at this zoom: it stays centred up and down.
    near(b.y, 0);
  });

  it("about the pointer up and down too, for a tall picture", () => {
    renderViewer();
    loadImage(1000, 2000); // fit 400 x 800
    // Pointer at (500, 300): 100 above the stage's centre.
    fireEvent.wheel(stage(), { deltaY: -100, clientX: 500, clientY: 300 });
    const b = box();
    const zoom = b.h / 800;
    expect(zoom).toBeGreaterThan(1);
    near((-100 - b.y) / zoom, -100);
    near(b.x, 0); // still narrower than the screen
  });

  it("the wheel the other way zooms out, down to fit and no further", () => {
    openWide();
    fireEvent.wheel(stage(), { deltaY: -300, clientX: 500, clientY: 400 });
    const zoomedIn = box().w;
    expect(zoomedIn).toBeGreaterThan(1000);
    fireEvent.wheel(stage(), { deltaY: 100, clientX: 500, clientY: 400 });
    expect(box().w).toBeLessThan(zoomedIn);
    fireEvent.wheel(stage(), { deltaY: 100000, clientX: 500, clientY: 400 });
    expect(box()).toEqual({ w: 1000, h: 500, x: 0, y: 0 });
  });
});

describe("PictureViewer — the cursor", () => {
  it("is the ordinary one at fit — a single click does nothing there, so it must not promise a zoom", () => {
    openWide();
    expect(stage().className).toContain("cursor-default");
    expect(stage().className).not.toContain("cursor-zoom-in");
  });

  it("is a hand when zoomed, a closed hand while dragging, and back to the ordinary one at fit", () => {
    openWide();
    fireEvent.click(button("ซูมเข้า"));
    expect(stage().className).toContain("cursor-grab");
    expect(stage().className).not.toContain("cursor-grabbing");
    expect(stage().className).not.toContain("cursor-default");
    pointer("pointerDown", 500, 400);
    pointer("pointerMove", 560, 400);
    expect(stage().className).toContain("cursor-grabbing");
    pointer("pointerUp", 560, 400);
    expect(stage().className).not.toContain("cursor-grabbing");
    expect(stage().className).toContain("cursor-grab");
    fireEvent.click(button("พอดีจอ"));
    expect(stage().className).toContain("cursor-default");
    expect(stage().className).not.toContain("cursor-grab");
  });
});

describe("PictureViewer — moving a zoomed picture", () => {
  const zoomTwice = () => {
    fireEvent.click(button("ซูมเข้า"));
    fireEvent.click(button("ซูมเข้า")); // 2250 x 1125 on 1000 x 800: x limit 625, y limit 162.5
  };

  it("a drag at fit moves nothing", () => {
    openWide();
    pointer("pointerDown", 500, 400);
    pointer("pointerMove", 650, 450);
    pointer("pointerUp", 650, 450);
    expect(box()).toEqual({ w: 1000, h: 500, x: 0, y: 0 });
  });

  it("a drag when zoomed moves the picture with the pointer", () => {
    openWide();
    zoomTwice();
    pointer("pointerDown", 500, 400);
    pointer("pointerMove", 600, 450);
    const b = box();
    near(b.x, 100);
    near(b.y, 50);
    pointer("pointerMove", 620, 440);
    near(box().x, 120);
    near(box().y, 40);
    pointer("pointerUp", 620, 440);
  });

  it("stops at the picture's edges", () => {
    openWide();
    zoomTwice();
    pointer("pointerDown", 100, 100);
    pointer("pointerMove", 2100, 2100);
    pointer("pointerUp", 2100, 2100);
    near(box().x, 625);
    near(box().y, 162.5);
    pointer("pointerDown", 2100, 2100);
    pointer("pointerMove", -3000, -3000);
    pointer("pointerUp", -3000, -3000);
    near(box().x, -625);
    near(box().y, -162.5);
  });

  it("a side that still fits the screen stays centred", () => {
    openWide();
    fireEvent.click(button("ซูมเข้า")); // 1500 x 750: wider than the stage, shorter than it
    pointer("pointerDown", 500, 400);
    pointer("pointerMove", 600, 600);
    pointer("pointerUp", 600, 600);
    near(box().x, 100);
    expect(box().y).toBe(0);
  });

  it("a click on the dark background does not close the viewer (a drag ending there would)", () => {
    const { onClose } = openWide();
    fireEvent.click(screen.getByTestId("picture-viewer"));
    fireEvent.click(stage());
    tap(10, 10);
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe("PictureViewer — double tap (one path for mouse and touch)", () => {
  it("zooms to 2.5x at the spot, and a second double tap goes back to fit", () => {
    openWide();
    tap(700, 300);
    tap(700, 300);
    const b = box();
    near(b.w, 2500);
    // The spot under the tap — 200 right of / 100 above the centre — stays under it.
    near(b.x, -300);
    near(b.y, 150);
    tap(300, 300);
    tap(300, 300);
    expect(box()).toEqual({ w: 1000, h: 500, x: 0, y: 0 });
  });

  it("works with a finger too", () => {
    openWide();
    tap(700, 300, "touch");
    tap(700, 300, "touch");
    near(box().w, 2500);
  });

  it("two taps too far apart in time are not a double tap", () => {
    openWide();
    const now = vi.spyOn(Date, "now");
    now.mockReturnValue(1_000);
    tap(700, 300);
    now.mockReturnValue(1_400);
    tap(700, 300);
    expect(box().w).toBe(1000);
  });

  it("two taps too far apart in space are not a double tap", () => {
    openWide();
    tap(300, 300);
    tap(500, 500);
    expect(box().w).toBe(1000);
  });

  it("a drag is not a tap", () => {
    openWide();
    fireEvent.click(button("ซูมเข้า"));
    pointer("pointerDown", 500, 400);
    pointer("pointerMove", 560, 400);
    pointer("pointerUp", 560, 400);
    tap(560, 400);
    near(box().w, 1500); // not changed to 2.5x, not reset to fit
  });

  it("the browser's own dblclick is not used: iOS does not send it reliably", () => {
    openWide();
    fireEvent.doubleClick(stage(), { clientX: 700, clientY: 300 });
    expect(box().w).toBe(1000);
  });
});

describe("PictureViewer — pinch", () => {
  it("two fingers zoom about the middle of the fingers, and moving them moves the picture", () => {
    openWide();
    pointer("pointerDown", 400, 400, { id: 1, type: "touch" });
    pointer("pointerDown", 600, 400, { id: 2, type: "touch" });
    pointer("pointerMove", 600, 400, { id: 2, type: "touch" }); // no change yet
    near(box().w, 1000);
    pointer("pointerMove", 800, 400, { id: 2, type: "touch" }); // 200 apart -> 400 apart: x2
    const b = box();
    near(b.w, 2000);
    // The middle moved from the centre to 100 right of it; the spot that was under
    // the middle goes with it.
    near(b.x, 100);
    near(b.y, 0);
    pointer("pointerUp", 800, 400, { id: 2, type: "touch" });
    pointer("pointerUp", 400, 400, { id: 1, type: "touch" });
  });

  it("lifting the fingers does not count as a tap, or a swipe", () => {
    openWide();
    pointer("pointerDown", 400, 400, { id: 1, type: "touch" });
    pointer("pointerDown", 600, 400, { id: 2, type: "touch" });
    pointer("pointerUp", 600, 400, { id: 2, type: "touch" });
    pointer("pointerUp", 400, 400, { id: 1, type: "touch" });
    tap(500, 400, "touch");
    expect(box().w).toBe(1000); // would be 2500 if the pinch's last finger counted as the first tap
  });

  it("a cancelled pointer is forgotten: the next single finger drags, it does not pinch", () => {
    openWide();
    fireEvent.click(button("ซูมเข้า"));
    pointer("pointerDown", 400, 400, { id: 1, type: "touch" });
    pointer("pointerDown", 600, 400, { id: 2, type: "touch" });
    pointer("pointerCancel", 400, 400, { id: 1, type: "touch" });
    pointer("pointerCancel", 600, 400, { id: 2, type: "touch" });
    const before = box();
    pointer("pointerDown", 500, 400, { id: 3, type: "touch" });
    pointer("pointerMove", 550, 400, { id: 3, type: "touch" });
    const after = box();
    near(after.w, before.w);
    near(after.x, before.x + 50);
    pointer("pointerUp", 550, 400, { id: 3, type: "touch" });
  });
});

describe("PictureViewer — several pictures", () => {
  it("shows the counter and the previous / next buttons only when there are several", () => {
    renderViewer({ startIndex: 1 });
    expect(screen.getByTestId("picture-viewer-counter").textContent).toBe("2 / 4");
    expect(button("ภาพก่อนหน้า")).toBeInTheDocument();
    expect(button("ภาพถัดไป")).toBeInTheDocument();
    cleanup();
    renderViewer({ images: [URLS[0]] });
    expect(screen.queryByTestId("picture-viewer-counter")).toBeNull();
    expect(screen.queryByRole("button", { name: "ภาพก่อนหน้า" })).toBeNull();
    expect(screen.queryByRole("button", { name: "ภาพถัดไป" })).toBeNull();
  });

  it("goes to the next / previous picture with the buttons and with ← →", () => {
    renderViewer({ startIndex: 1 });
    fireEvent.click(button("ภาพถัดไป"));
    expect(image().getAttribute("src")).toBe(nearOriginal(URLS[2]));
    expect(screen.getByTestId("picture-viewer-counter").textContent).toBe("3 / 4");
    fireEvent.click(button("ภาพก่อนหน้า"));
    fireEvent.click(button("ภาพก่อนหน้า"));
    expect(image().getAttribute("src")).toBe(nearOriginal(URLS[0]));
    fireEvent.keyDown(document, { key: "ArrowRight" });
    expect(image().getAttribute("src")).toBe(nearOriginal(URLS[1]));
    fireEvent.keyDown(document, { key: "ArrowLeft" });
    expect(image().getAttribute("src")).toBe(nearOriginal(URLS[0]));
  });

  it("does not wrap round: the first has no previous, the last no next", () => {
    renderViewer({ startIndex: 0 });
    expect(button("ภาพก่อนหน้า")).toBeDisabled();
    expect(button("ภาพถัดไป")).not.toBeDisabled();
    fireEvent.keyDown(document, { key: "ArrowLeft" });
    expect(screen.getByTestId("picture-viewer-counter").textContent).toBe("1 / 4");
    cleanup();

    renderViewer({ startIndex: 3 });
    expect(button("ภาพถัดไป")).toBeDisabled();
    expect(button("ภาพก่อนหน้า")).not.toBeDisabled();
    fireEvent.keyDown(document, { key: "ArrowRight" });
    expect(screen.getByTestId("picture-viewer-counter").textContent).toBe("4 / 4");
  });

  it("a new picture starts at fit, and the one before it does too when you come back", () => {
    renderViewer();
    loadImage(2000, 1000);
    fireEvent.click(button("ซูมเข้า"));
    fireEvent.click(button("ซูมเข้า"));
    expect(box().w).toBeGreaterThan(2000);
    fireEvent.click(button("ภาพถัดไป"));
    loadImage(2000, 1000);
    expect(box()).toEqual({ w: 1000, h: 500, x: 0, y: 0 });
    fireEvent.click(button("ภาพก่อนหน้า"));
    loadImage(2000, 1000);
    expect(box()).toEqual({ w: 1000, h: 500, x: 0, y: 0 });
  });

  it("a picture is its own size: the next one is fitted by ITS size, not the last one's", () => {
    renderViewer();
    loadImage(2000, 1000);
    fireEvent.click(button("ภาพถัดไป"));
    loadImage(595, 842);
    expect(box().h).toBe(800);
  });

  it("a touch swipe at fit — sideways, over 60 px — goes to the next / previous picture", () => {
    renderViewer({ startIndex: 1 });
    loadImage(2000, 1000);
    pointer("pointerDown", 600, 400, { type: "touch" });
    pointer("pointerMove", 500, 405, { type: "touch" });
    pointer("pointerUp", 500, 405, { type: "touch" });
    expect(screen.getByTestId("picture-viewer-counter").textContent).toBe("3 / 4"); // swipe left: next
    loadImage(2000, 1000);
    pointer("pointerDown", 400, 400, { type: "touch" });
    pointer("pointerMove", 520, 400, { type: "touch" });
    pointer("pointerUp", 520, 400, { type: "touch" });
    expect(screen.getByTestId("picture-viewer-counter").textContent).toBe("2 / 4"); // swipe right: previous
  });

  it("does not change picture for a short swipe, a mostly-vertical one, or a mouse drag", () => {
    renderViewer({ startIndex: 1 });
    loadImage(2000, 1000);
    pointer("pointerDown", 600, 400, { type: "touch" });
    pointer("pointerUp", 550, 400, { type: "touch" }); // 50 px
    pointer("pointerDown", 600, 400, { type: "touch" });
    pointer("pointerUp", 520, 600, { type: "touch" }); // 80 sideways, 200 down
    pointer("pointerDown", 600, 400, { type: "mouse" });
    pointer("pointerUp", 300, 400, { type: "mouse" });
    expect(screen.getByTestId("picture-viewer-counter").textContent).toBe("2 / 4");
  });

  it("when zoomed, a swipe moves the picture instead", () => {
    renderViewer({ startIndex: 1 });
    loadImage(2000, 1000);
    fireEvent.click(button("ซูมเข้า"));
    pointer("pointerDown", 600, 400, { type: "touch" });
    pointer("pointerMove", 500, 400, { type: "touch" });
    pointer("pointerUp", 500, 400, { type: "touch" });
    expect(screen.getByTestId("picture-viewer-counter").textContent).toBe("2 / 4");
    near(box().x, -100);
  });
});

describe("PictureViewer — warming up the neighbours", () => {
  function stubImage() {
    const loaded: string[] = [];
    class FakeImage {
      set src(value: string) {
        loaded.push(value);
      }
    }
    vi.stubGlobal("Image", FakeImage);
    return loaded;
  }

  it("fetches the next and the previous picture once the current one has loaded — not before", () => {
    const loaded = stubImage();
    renderViewer({ startIndex: 1 });
    expect(loaded).toEqual([]);
    loadImage(2000, 1000);
    expect(loaded.sort()).toEqual([nearOriginal(URLS[0]), nearOriginal(URLS[2])].sort());
  });

  it("has no previous to fetch at the first picture, and no next at the last", () => {
    const loaded = stubImage();
    renderViewer({ startIndex: 0 });
    loadImage(2000, 1000);
    expect(loaded).toEqual([nearOriginal(URLS[1])]);
  });

  it("fetches nothing in the background when the browser asks to save data", () => {
    const loaded = stubImage();
    Object.defineProperty(navigator, "connection", { value: { saveData: true }, configurable: true });
    renderViewer({ startIndex: 1 });
    loadImage(2000, 1000);
    expect(loaded).toEqual([]);
  });
});

describe("PictureViewer — a picture that will not load", () => {
  it("falls back to the original URL, then says it could not load it", () => {
    renderViewer({ images: [URLS[0]] });
    expect(image().getAttribute("src")).toBe(nearOriginal(URLS[0]));
    fireEvent.error(image());
    expect(image().getAttribute("src")).toBe(URLS[0]);
    fireEvent.error(image());
    expect(screen.queryByTestId("picture-viewer-image")).toBeNull();
    expect(screen.getByText("โหลดภาพไม่สำเร็จ")).toBeInTheDocument();
    expect(screen.queryByText("กำลังโหลดภาพ...")).toBeNull();
  });

  it("a picture that is not on Cloudinary has no second try", () => {
    renderViewer({ images: ["/images/local.jpg"] });
    fireEvent.error(image());
    expect(screen.queryByTestId("picture-viewer-image")).toBeNull();
    expect(screen.getByText("โหลดภาพไม่สำเร็จ")).toBeInTheDocument();
  });

  it("starts over for the next picture", () => {
    renderViewer();
    fireEvent.error(image());
    fireEvent.error(image());
    expect(screen.getByText("โหลดภาพไม่สำเร็จ")).toBeInTheDocument();
    fireEvent.click(button("ภาพถัดไป"));
    expect(screen.queryByText("โหลดภาพไม่สำเร็จ")).toBeNull();
    expect(image().getAttribute("src")).toBe(nearOriginal(URLS[1]));
  });
});

describe("PictureViewer — closing", () => {
  it("✕ closes, telling the page which picture was last looked at", () => {
    const { onClose } = renderViewer({ startIndex: 1 });
    fireEvent.click(button("ภาพถัดไป"));
    fireEvent.click(button("ปิด"));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledWith(2);
  });

  it("Esc closes the same way", () => {
    const { onClose } = renderViewer({ startIndex: 0 });
    fireEvent.click(button("ภาพถัดไป"));
    fireEvent.click(button("ภาพถัดไป"));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledWith(2);
  });

  it("Esc, and the other keys, do nothing while another window is on top of it", () => {
    const { onClose } = renderViewer();
    const other = document.createElement("div");
    other.setAttribute("aria-modal", "true");
    document.body.appendChild(other);
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.keyDown(document, { key: "ArrowRight" });
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByTestId("picture-viewer-counter").textContent).toBe("1 / 4");
    other.remove();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledWith(0);
  });

  it("locks the page behind from scrolling, and puts the old value back", () => {
    document.body.style.overflow = "scroll";
    const { unmount } = renderViewer();
    expect(document.body.style.overflow).toBe("hidden");
    unmount();
    expect(document.body.style.overflow).toBe("scroll");
  });
});

describe("PictureViewer — focus and buttons", () => {
  it("puts focus on ✕ when it opens, and gives it back to what had it when it closes", () => {
    const opener = document.createElement("button");
    document.body.appendChild(opener);
    opener.focus();
    const { unmount } = renderViewer();
    expect(document.activeElement).toBe(button("ปิด"));
    unmount();
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });

  it("keeps Tab and Shift+Tab inside the viewer", () => {
    renderViewer({ startIndex: 1 });
    const dialog = screen.getByTestId("picture-viewer");
    const enabled = () => Array.from(dialog.querySelectorAll<HTMLElement>("button:not([disabled])"));
    const first = enabled()[0];
    const last = enabled()[enabled().length - 1];
    expect(first).toBe(button("ปิด"));

    last.focus();
    const forward = fireEvent.keyDown(last, { key: "Tab" });
    expect(forward).toBe(false); // the browser's own move is cancelled
    expect(document.activeElement).toBe(first);

    first.focus();
    const backward = fireEvent.keyDown(first, { key: "Tab", shiftKey: true });
    expect(backward).toBe(false);
    expect(document.activeElement).toBe(last);
  });

  it("brings focus back in when it has strayed outside the viewer", () => {
    renderViewer();
    const outside = document.createElement("button");
    document.body.appendChild(outside);
    outside.focus();
    fireEvent.keyDown(outside, { key: "Tab" });
    expect(screen.getByTestId("picture-viewer").contains(document.activeElement)).toBe(true);
    outside.remove();
  });

  it("every overlay button is readable on ANY picture: a dark background, never the faint white one", () => {
    // Over a white picture (an A4 page filling a phone's screen) bg-white/15 + white text
    // vanished — the ✕ could not be seen, and a phone has no Esc key.
    renderViewer({ startIndex: 1 });
    const buttons = Array.from(screen.getByTestId("picture-viewer").querySelectorAll("button"));
    expect(buttons.length).toBe(6); // ✕, previous, next, −, +, fit
    for (const b of buttons) {
      expect(b.className).toMatch(/(^|\s)bg-black\/\d+/);
      expect(b.className).not.toContain("bg-white/15");
      expect(b.className).toMatch(/\bring-1\b/);
      expect(b.className).toMatch(/\bring-white\/\d+/);
      expect(b.className).toContain("text-white");
      expect(b.className).toMatch(/\bdisabled:opacity-30\b/);
      // a disabled button must not light up on hover either
      expect(b.className).not.toContain("disabled:hover:bg-white");
      expect(b.className).toMatch(/\bdisabled:hover:bg-black\/\d+/);
    }
  });

  it("every button is labelled, titled and at least 44 x 44 px", () => {
    renderViewer({ startIndex: 1 });
    const buttons = Array.from(screen.getByTestId("picture-viewer").querySelectorAll("button"));
    expect(buttons.length).toBe(6); // ✕, previous, next, − , +, fit
    for (const b of buttons) {
      expect(b.getAttribute("aria-label")).toBeTruthy();
      expect(b.getAttribute("title")).toBeTruthy();
      expect(b.className).toMatch(/\bmin-h-11\b/);
      expect(b.className).toMatch(/\bmin-w-11\b/);
    }
  });
});
