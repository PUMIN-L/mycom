// The maths behind the full-screen picture viewer (components/PictureViewer.tsx).
// Pure — everything is in CSS pixels.
//
// A view is `{ zoom, x, y }`: zoom is relative to "fit" (1 = the whole picture
// on the stage), and `x`, `y` are how far the picture's CENTRE is from the
// stage's centre. The picture is drawn at `fitted × zoom` real pixels (never a
// CSS scale — see the viewer) and moved by `x`, `y`.

export interface Size {
  w: number;
  h: number;
}

/** A picture sized to the stage; `scale` is on-screen px per picture px. */
export interface Fitted extends Size {
  scale: number;
}

export interface View {
  zoom: number;
  x: number;
  y: number;
}

/** A tiny picture is enlarged to fit at most this much. */
const MAX_FIT_SCALE = 2;
/** The least the zoom can always reach, relative to fit. */
const MIN_MAX_ZOOM = 4;

const positive = (n: number) => Number.isFinite(n) && n > 0;
const finiteOr = (n: number, fallback: number) => (Number.isFinite(n) ? n : fallback);

/**
 * The whole picture on the stage: `scale = min(stage.w / w, stage.h / h, 2)`.
 * A zero / NaN / negative size (the picture has not loaded, the stage has not
 * been measured) gives a safe `{ w: 0, h: 0, scale: 1 }`.
 */
export function fitSize(natural: Size, stage: Size): Fitted {
  if (!positive(natural.w) || !positive(natural.h) || !positive(stage.w) || !positive(stage.h)) {
    return { w: 0, h: 0, scale: 1 };
  }
  const scale = Math.min(stage.w / natural.w, stage.h / natural.h, MAX_FIT_SCALE);
  return { w: natural.w * scale, h: natural.h * scale, scale };
}

/**
 * The most the view can zoom in, relative to fit. At least 4, and enough for
 * any picture to reach twice its own pixels (a 4000-wide photo shown at 0.36
 * needs 2 / 0.36 = 5.6).
 */
export function maxZoom(fitScale: number): number {
  return positive(fitScale) ? Math.max(MIN_MAX_ZOOM, 2 / fitScale) : MIN_MAX_ZOOM;
}

/** One axis: a side that fits on the stage is centred, otherwise it stays within its edges. */
function clampAxis(offset: number, shown: number, stage: number): number {
  if (shown <= stage) return 0;
  const limit = (shown - stage) / 2;
  return Math.min(limit, Math.max(-limit, finiteOr(offset, 0)));
}

/**
 * Zoom within 1 … maxZoom, and the picture kept where it can be: a side that
 * fits on the stage is centred (0), otherwise x / y are within
 * ±(size · zoom − stage) / 2 — the picture's edge never leaves a gap.
 */
export function clampView(view: View, fitted: Fitted, stage: Size): View {
  if (!positive(fitted.w) || !positive(fitted.h)) return { zoom: 1, x: 0, y: 0 };
  const zoom = Math.min(maxZoom(fitted.scale), Math.max(1, finiteOr(view.zoom, 1)));
  return {
    zoom,
    x: clampAxis(view.x, fitted.w * zoom, stage.w),
    y: clampAxis(view.y, fitted.h * zoom, stage.h),
  };
}

/**
 * The view after the spot under `startPoint` has been carried to `point` at
 * `nextZoom` — a pinch (the middle of the fingers moves while they spread), or,
 * with the two points the same, a zoom about one point. Points are relative to
 * the stage's centre. `x' = p − (s − x) · z' / z`, then clamped.
 */
export function pinchView(
  view: View,
  nextZoom: number,
  startPoint: { x: number; y: number },
  point: { x: number; y: number },
  fitted: Fitted,
  stage: Size
): View {
  const zoom = Math.min(maxZoom(fitted.scale), Math.max(1, finiteOr(nextZoom, view.zoom)));
  const from = positive(view.zoom) ? view.zoom : 1;
  const ratio = zoom / from;
  return clampView(
    {
      zoom,
      x: point.x - (startPoint.x - view.x) * ratio,
      y: point.y - (startPoint.y - view.y) * ratio,
    },
    fitted,
    stage
  );
}

/**
 * Zoom to `nextZoom` keeping the spot under `point` (relative to the stage's
 * centre) under it: `x' = p − (p − x) · z' / z`, then clamped. `fitted.scale`
 * sets the zoom limits.
 */
export function zoomAt(
  view: View,
  nextZoom: number,
  point: { x: number; y: number },
  fitted: Fitted,
  stage: Size
): View {
  return pinchView(view, nextZoom, point, point, fitted, stage);
}
