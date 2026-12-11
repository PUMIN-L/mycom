"use client";

// The full-screen picture viewer, opened from a picture on a /showcase content
// page. A gallery picture there is shown in a box at most 512px high, so an A4
// page (text) was too small to read: this shows it at (nearly) its own size on a
// dark stage, with zoom, drag, pinch, double tap, and previous / next.
//
// THE PICTURE IS SIZED, NOT SCALED. Its `width` / `height` are the real pixels
// it is drawn at (fit × zoom) and it is moved with a translate. A CSS
// `transform: scale` (or `will-change`) makes the browser enlarge an
// already-drawn small copy, and text goes blurry — the whole point of this
// viewer is to read it. The maths is in lib/pictureZoom.ts.
//
// It is rendered through a portal to <body> and must be mounted OUTSIDE any
// element with a click handler of its own: React events bubble through a
// portal along the React tree, so a click in here would reach such a parent.
//
// Pointer Events only, one path for mouse, finger and pen. The double tap is
// detected here, from pointerup (iOS does not send `dblclick` reliably).

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type SyntheticEvent,
} from "react";
import { createPortal } from "react-dom";
import { useT } from "../i18n/LanguageContext";
import { translations } from "../i18n/translations";
import { browserSavesData } from "../lib/browserSavesData";
import { cloudinaryResized } from "../lib/cloudinaryUrl";
import { isTopmostModal } from "../lib/dialogLayer";
import { clampView, fitSize, pinchView, zoomAt, type Fitted, type Size, type View } from "../lib/pictureZoom";
import { useModalEscape } from "./useModalEscape";

interface Point {
  x: number;
  y: number;
}

const FIT: View = { zoom: 1, x: 0, y: 0 };
/** The widest the picture is asked for: Cloudinary's c_limit never enlarges, so this is "its own size". */
const VIEW_WIDTH = 4000;
const VIEW_QUALITY = "q_auto:best";
const ZOOM_STEP = 1.5;
const DOUBLE_TAP_ZOOM = 2.5;
/** Two taps within this many ms and px of each other are a double tap. */
const DOUBLE_TAP_MS = 300;
const DOUBLE_TAP_PX = 30;
/** A press that travels further than this is a drag, not a tap. */
const TAP_SLOP_PX = 10;
/** A sideways swipe at fit of more than this goes to the next / previous picture. */
const SWIPE_PX = 60;
/** "Zoomed": a little over 1, so rounding can never make fit look zoomed. */
const ZOOMED = 1.001;

/** The picture at (nearly) its own size; anything that is not a plain Cloudinary image: itself. */
const viewerSrc = (url: string) => cloudinaryResized(url, VIEW_WIDTH, VIEW_QUALITY) ?? url;

// A dark translucent button with a light edge: readable over ANY picture. The
// faint white one it was (bg-white/15) vanished over a white page — an A4
// document filling a phone's screen — and a phone has no Esc key to close with.
const BUTTON =
  "inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-full bg-black/55 text-white " +
  "ring-1 ring-white/30 shadow-md backdrop-blur-sm transition hover:bg-black/75 " +
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white " +
  "disabled:opacity-30 disabled:hover:bg-black/55";

const SAFE_TOP = "top-[max(0.75rem,env(safe-area-inset-top))]";
const SAFE_RIGHT = "right-[max(0.75rem,env(safe-area-inset-right))]";
const SAFE_LEFT = "left-[max(0.75rem,env(safe-area-inset-left))]";

interface Gesture {
  /** Where each finger / the mouse is now (client px). */
  pointers: Map<number, Point>;
  /** Where the first pointer went down. */
  start: (Point & { type: string }) | null;
  /** It travelled past the tap slop, or a second finger joined: not a tap. */
  moved: boolean;
  /** A second finger touched during this gesture. */
  multi: boolean;
  pinch: { dist: number; mid: Point; view: View } | null;
  lastTap: (Point & { time: number }) | null;
}

/** What the handlers need of the latest render — they must not see a stale one. */
interface Latest {
  fitted: Fitted | null;
  stage: Size;
  shown: View;
  index: number;
  count: number;
  ready: boolean;
}

export interface PictureViewerProps {
  images: string[];
  startIndex: number;
  /** What the pictures are of — the dialog's name and the pictures' alt text. */
  alt: string;
  /** Closing (✕ or Esc), with the index of the picture last looked at. */
  onClose: (lastIndex: number) => void;
}

function Icon({ d }: { d: string }) {
  return (
    <svg aria-hidden="true" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" d={d} />
    </svg>
  );
}

export default function PictureViewer({ images, startIndex, alt, onClose }: PictureViewerProps) {
  const t = useT();
  const count = images.length;
  const dialogRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);

  const [index, setIndex] = useState(() => Math.min(Math.max(Math.trunc(startIndex) || 0, 0), Math.max(count - 1, 0)));
  const [view, setView] = useState<View>(FIT);
  const [stage, setStage] = useState<Size>({ w: 0, h: 0 });
  // Keyed by the picture they are about, so a new picture starts over without a reset.
  const [loaded, setLoaded] = useState<{ index: number; w: number; h: number } | null>(null);
  const [fallback, setFallback] = useState<{ index: number; phase: "original" | "failed" } | null>(null);
  const [dragging, setDragging] = useState(false);

  const url = images[index] ?? "";
  const resized = viewerSrc(url);
  const phase = !url ? "failed" : fallback?.index === index ? fallback.phase : "resized";
  const src = phase === "resized" ? resized : url;
  const natural = loaded?.index === index ? { w: loaded.w, h: loaded.h } : null;
  const fitted = natural ? fitSize(natural, stage) : null;
  const ready = fitted !== null && fitted.w > 0 && fitted.h > 0;
  const shown = ready ? clampView(view, fitted, stage) : FIT;

  const latest = useRef<Latest>({ fitted, stage, shown, index, count, ready });
  useLayoutEffect(() => {
    latest.current = { fitted, stage, shown, index, count, ready };
  });

  const gesture = useRef<Gesture>({
    pointers: new Map(),
    start: null,
    moved: false,
    multi: false,
    pinch: null,
    lastTap: null,
  });

  useModalEscape(dialogRef, () => onClose(index));

  // ── The stage's size: measured now and whenever it changes (a window resize, a phone turned) ──
  useLayoutEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      setStage((s) => (s.w === rect.width && s.h === rect.height ? s : { w: rect.width, h: rect.height }));
    };
    measure();
    if (typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver(measure);
      observer.observe(el);
      return () => observer.disconnect();
    }
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);

  // ── The page behind does not scroll (the pattern in Navbar.tsx) ──
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  // ── Focus: on ✕ when it opens, back to what had it when it closes ──
  useEffect(() => {
    const opener = document.activeElement;
    closeRef.current?.focus();
    return () => {
      if (opener instanceof HTMLElement && opener !== document.body && opener.isConnected) opener.focus();
    };
  }, []);

  // ── A picture the browser already had finishes before onLoad can be heard ──
  useEffect(() => {
    const img = imgRef.current;
    if (!img || !img.complete || img.naturalWidth <= 0) return;
    const w = img.naturalWidth;
    const h = img.naturalHeight;
    setLoaded((prev) => (prev && prev.index === index && prev.w === w && prev.h === h ? prev : { index, w, h }));
  }, [index, src]);

  // ── Once this picture has loaded, fetch its neighbours quietly (not with Save-Data) ──
  const warmed = useRef<HTMLImageElement[]>([]);
  const hasLoaded = natural !== null;
  const previousUrl = images[index - 1];
  const nextUrl = images[index + 1];
  useEffect(() => {
    if (!hasLoaded || browserSavesData()) return;
    warmed.current = [previousUrl, nextUrl]
      .filter((neighbour): neighbour is string => typeof neighbour === "string" && neighbour !== "")
      .map((neighbour) => {
        const img = new Image();
        img.src = viewerSrc(neighbour);
        return img;
      });
  }, [hasLoaded, previousUrl, nextUrl]);

  // ── Moving through the view ──
  /** `fn` applied to the clamped current view — never to one the stage has since outgrown. */
  const update = useCallback((fn: (base: View, fitted: Fitted, stage: Size) => View) => {
    setView((current) => {
      const { fitted: f, stage: s, ready: ok } = latest.current;
      if (!ok || !f) return current;
      return fn(clampView(current, f, s), f, s);
    });
  }, []);

  const zoomBy = useCallback(
    (factor: number, point: Point = { x: 0, y: 0 }) =>
      update((base, f, s) => zoomAt(base, base.zoom * factor, point, f, s)),
    [update]
  );
  const fit = useCallback(() => setView(FIT), []);

  /** A point on the screen, relative to the stage's centre. */
  const stagePoint = useCallback((clientX: number, clientY: number): Point => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return { x: clientX - (rect.left + rect.width / 2), y: clientY - (rect.top + rect.height / 2) };
  }, []);

  const go = useCallback((delta: number) => {
    const { index: current, count: total } = latest.current;
    const next = current + delta;
    if (next < 0 || next >= total) return;
    gesture.current.lastTap = null;
    setIndex(next);
    setView(FIT);
  }, []);

  // ── Keys: + = − 0 ← →, and Tab kept inside ──
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const dialog = dialogRef.current;
      if (event.defaultPrevented || !isTopmostModal(dialog)) return;
      if (event.key === "Tab" && dialog) {
        trapTab(event, dialog);
        return;
      }
      if (event.ctrlKey || event.metaKey || event.altKey) return; // the browser's own zoom
      switch (event.key) {
        case "+":
        case "=":
          event.preventDefault();
          zoomBy(ZOOM_STEP);
          break;
        case "-":
        case "_":
          event.preventDefault();
          zoomBy(1 / ZOOM_STEP);
          break;
        case "0":
          event.preventDefault();
          fit();
          break;
        case "ArrowRight":
          event.preventDefault();
          go(1);
          break;
        case "ArrowLeft":
          event.preventDefault();
          go(-1);
          break;
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [zoomBy, fit, go]);

  // ── The mouse wheel: non-passive, so preventDefault stops Ctrl+wheel zooming the PAGE ──
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      if (!latest.current.ready) return;
      // Pixels, lines (Firefox) or pages; a trackpad pinch arrives as Ctrl+wheel in small steps.
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? latest.current.stage.h : 1;
      zoomBy(Math.exp(-event.deltaY * unit * (event.ctrlKey ? 0.01 : 0.002)), stagePoint(event.clientX, event.clientY));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [zoomBy, stagePoint]);

  // ── Pointers: drag, pinch, double tap, swipe ──
  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const g = gesture.current;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    g.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (g.pointers.size === 1) {
      g.start = { x: event.clientX, y: event.clientY, type: event.pointerType };
      g.moved = false;
      g.multi = false;
      g.pinch = null;
    } else if (g.pointers.size === 2) {
      // A second finger: this is a pinch, never a tap or a swipe.
      g.multi = true;
      g.moved = true;
      g.lastTap = null;
      const [a, b] = Array.from(g.pointers.values());
      g.pinch = {
        dist: Math.hypot(a.x - b.x, a.y - b.y) || 1,
        mid: stagePoint((a.x + b.x) / 2, (a.y + b.y) / 2),
        view: latest.current.shown,
      };
    }
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const g = gesture.current;
    const before = g.pointers.get(event.pointerId);
    if (!before) return;
    const now = { x: event.clientX, y: event.clientY };
    g.pointers.set(event.pointerId, now);

    if (g.pinch && g.pointers.size >= 2) {
      const [a, b] = Array.from(g.pointers.values());
      const pinch = g.pinch;
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const mid = stagePoint((a.x + b.x) / 2, (a.y + b.y) / 2);
      update((_base, f, s) => pinchView(pinch.view, pinch.view.zoom * (dist / pinch.dist), pinch.mid, mid, f, s));
      return;
    }

    if (g.start && !g.moved && Math.hypot(now.x - g.start.x, now.y - g.start.y) > TAP_SLOP_PX) g.moved = true;
    // One pointer moves the picture only when it is zoomed; at fit there is nowhere to move it.
    if (g.moved && latest.current.shown.zoom > ZOOMED) {
      setDragging(true);
      const dx = now.x - before.x;
      const dy = now.y - before.y;
      update((base, f, s) => clampView({ ...base, x: base.x + dx, y: base.y + dy }, f, s));
    }
  };

  const endGesture = () => {
    const g = gesture.current;
    g.start = null;
    g.moved = false;
    g.multi = false;
    g.pinch = null;
    setDragging(false);
  };

  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const g = gesture.current;
    if (!g.pointers.delete(event.pointerId)) return;
    if (g.pointers.size > 0) {
      // One finger of a pinch lifted: the other carries on as a drag.
      g.pinch = null;
      return;
    }
    const { start, moved, multi } = g;
    endGesture();
    if (!start || multi) {
      g.lastTap = null;
      return;
    }

    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (start.type === "touch" && latest.current.shown.zoom <= ZOOMED && Math.abs(dx) > SWIPE_PX && Math.abs(dx) > Math.abs(dy)) {
      go(dx < 0 ? 1 : -1);
      return;
    }
    if (moved || Math.hypot(dx, dy) > TAP_SLOP_PX) {
      g.lastTap = null;
      return;
    }

    const time = Date.now();
    const previous = g.lastTap;
    if (previous && time - previous.time < DOUBLE_TAP_MS && Math.hypot(event.clientX - previous.x, event.clientY - previous.y) < DOUBLE_TAP_PX) {
      g.lastTap = null;
      const point = stagePoint(event.clientX, event.clientY);
      // 2.5x at that spot — or, already zoomed, back to fit.
      update((base, f, s) => (base.zoom > ZOOMED ? FIT : zoomAt(base, DOUBLE_TAP_ZOOM, point, f, s)));
    } else {
      g.lastTap = { x: event.clientX, y: event.clientY, time };
    }
  };

  const onPointerGone = (event: ReactPointerEvent<HTMLDivElement>) => {
    const g = gesture.current;
    g.pointers.delete(event.pointerId);
    g.pinch = null;
    if (g.pointers.size === 0) endGesture();
  };

  // ── The picture ──
  const onImageLoad = (event: SyntheticEvent<HTMLImageElement>) => {
    const img = event.currentTarget;
    if (img.naturalWidth > 0) setLoaded({ index, w: img.naturalWidth, h: img.naturalHeight });
  };
  // The resized copy failed (an account with strict transformations): the original, then give up.
  const onImageError = () =>
    setFallback({ index, phase: phase === "resized" && resized !== url ? "original" : "failed" });

  let imageStyle: CSSProperties = { width: 1, height: 1, opacity: 0 }; // loading: measured, not shown
  if (ready) {
    const w = Math.round(fitted.w * shown.zoom);
    const h = Math.round(fitted.h * shown.zoom);
    const tx = Math.round(stage.w / 2 + shown.x - w / 2);
    const ty = Math.round(stage.h / 2 + shown.y - h / 2);
    imageStyle = { width: w, height: h, transform: `translate(${tx}px, ${ty}px)` };
  }

  const zoomed = shown.zoom > ZOOMED;
  // At fit a single click does nothing (only a double click zooms), so the
  // ordinary cursor — no promise of a zoom.
  const stageCursor = zoomed ? (dragging ? "cursor-grabbing" : "cursor-grab") : "cursor-default";
  const label = {
    close: t(translations.pictureViewer.close),
    zoomIn: t(translations.pictureViewer.zoomIn),
    zoomOut: t(translations.pictureViewer.zoomOut),
    fit: t(translations.pictureViewer.fit),
    previous: t(translations.pictureViewer.previous),
    next: t(translations.pictureViewer.next),
  };

  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={alt}
      data-testid="picture-viewer"
      className="fixed inset-0 z-[200] select-none overscroll-contain bg-black/90"
    >
      {/* The stage stops above the zoom buttons, so they never cover the picture. */}
      <div
        ref={stageRef}
        data-testid="picture-viewer-stage"
        className={`absolute inset-x-0 top-0 touch-none overflow-hidden overscroll-contain ${stageCursor}`}
        style={{ bottom: "calc(4.5rem + env(safe-area-inset-bottom, 0px))" }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerGone}
        onLostPointerCapture={onPointerGone}
      >
        {phase === "failed" ? (
          <p role="alert" className="absolute inset-0 flex items-center justify-center px-6 text-center text-white">
            {t(translations.pictureViewer.failed)}
          </p>
        ) : (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element -- drawn at real pixel sizes, moved by hand; not a next/image job */}
            <img
              key={`${index}-${phase}`}
              ref={imgRef}
              data-testid="picture-viewer-image"
              src={src}
              alt={count > 1 ? `${alt} (${index + 1}/${count})` : alt}
              draggable={false}
              decoding="async"
              className="absolute left-0 top-0 max-w-none select-none"
              style={imageStyle}
              onLoad={onImageLoad}
              onError={onImageError}
            />
            {!ready && (
              <div role="status" className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-white">
                <div className="h-8 w-8 animate-spin rounded-full border-4 border-white/40 border-t-white" />
                <span className="text-sm">{t(translations.pictureViewer.loading)}</span>
              </div>
            )}
          </>
        )}
      </div>

      <button
        ref={closeRef}
        type="button"
        aria-label={label.close}
        title={label.close}
        onClick={() => onClose(index)}
        className={`absolute z-10 ${SAFE_TOP} ${SAFE_RIGHT} ${BUTTON}`}
      >
        <Icon d="M6 18L18 6M6 6l12 12" />
      </button>

      {count > 1 && (
        <>
          <div
            data-testid="picture-viewer-counter"
            aria-live="polite"
            className={`absolute z-10 ${SAFE_TOP} ${SAFE_LEFT} flex min-h-11 items-center rounded-full bg-black/50 px-4 text-sm font-semibold text-white`}
          >
            {index + 1} / {count}
          </div>
          <button
            type="button"
            aria-label={label.previous}
            title={label.previous}
            disabled={index <= 0}
            onClick={() => go(-1)}
            className={`absolute left-[max(0.5rem,env(safe-area-inset-left))] top-1/2 z-10 -translate-y-1/2 ${BUTTON}`}
          >
            <Icon d="M15 19l-7-7 7-7" />
          </button>
          <button
            type="button"
            aria-label={label.next}
            title={label.next}
            disabled={index >= count - 1}
            onClick={() => go(1)}
            className={`absolute right-[max(0.5rem,env(safe-area-inset-right))] top-1/2 z-10 -translate-y-1/2 ${BUTTON}`}
          >
            <Icon d="M9 5l7 7-7 7" />
          </button>
        </>
      )}

      <div
        className="absolute inset-x-0 bottom-0 z-10 flex items-center justify-center gap-2 px-3 pt-2"
        style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom, 0px))" }}
      >
        <button type="button" aria-label={label.zoomOut} title={label.zoomOut} onClick={() => zoomBy(1 / ZOOM_STEP)} className={BUTTON}>
          <Icon d="M20 12H4" />
        </button>
        <button type="button" aria-label={label.zoomIn} title={label.zoomIn} onClick={() => zoomBy(ZOOM_STEP)} className={BUTTON}>
          <Icon d="M12 4v16m8-8H4" />
        </button>
        <button type="button" aria-label={label.fit} title={label.fit} onClick={fit} className={`${BUTTON} px-4 text-sm font-semibold`}>
          {label.fit}
        </button>
      </div>
    </div>,
    document.body
  );
}

/** Tab and Shift+Tab stay on the viewer's own buttons; focus that strayed outside comes back in. */
function trapTab(event: KeyboardEvent, dialog: HTMLElement) {
  const focusable = Array.from(dialog.querySelectorAll<HTMLElement>("button:not([disabled])"));
  if (focusable.length === 0) {
    event.preventDefault();
    return;
  }
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  const active = document.activeElement;
  if (!(active instanceof HTMLElement) || !dialog.contains(active)) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
  } else if (event.shiftKey && active === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && active === last) {
    event.preventDefault();
    first.focus();
  }
}
