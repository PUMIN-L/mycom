"use client";
import { useLayoutEffect, useRef, type MouseEventHandler, type ReactNode } from "react";

/**
 * Shrinks its one child — an A4 sheet of the accounting papers and of the quotation's orange paper (SheetPaper wraps each
 * sheet of the original in one) — to the width of the column it sits in, so a phone shows the whole page instead of a
 * horizontal scroll.
 *
 * The PDF of the quotation is made from CLONES of the sheets (paperPdf.ts), taken into an off-screen container in <body>: they
 * leave this wrapper, and its scale, behind. So the scale is never put on the sheet: it goes on a WRAPPER around it
 * (`offsetWidth` / `offsetHeight` ignore an ancestor's transform), and the outer box is sized to what the scaled sheet takes
 * up — otherwise the full-size box would keep its empty space and its scrollbar.
 *
 *   probe   a 0-height block as wide as the column: what the ResizeObserver
 *           watches for width. Our own writes (below) never change its size, so
 *           they cannot set the observer off again.
 *   outer   `className` / `onClick` go here; sized to sheet × scale.
 *   inner   `transform: scale(s)` from its top-left corner.
 *
 * All three carry `data-fit` (probe / outer / inner): the paper's print stylesheet (BILLING_PAPER_CSS) names them to take
 * the scale off again — a printed sheet is never scaled.
 *
 * The styles are written straight onto the elements (React never owns them), in
 * the observer's own callback — a re-render would paint one frame with the old
 * scale, a flash when a tab brings the sheet on-screen.
 *
 * s = min(maxScale, column ÷ sheet). At 1 nothing is written at all, so a wide
 * screen gets exactly the unwrapped sheet; with no ResizeObserver, or a layout
 * that cannot be measured (a width of 0), likewise. `maxScale` is 1 by default
 * (shrink only); the papers pass more (BILLING_SCREEN_MAX_SCALE), so on a wide
 * screen a sheet also GROWS to the column (owner, 2026-12-08: bigger letters to
 * read) — the print stylesheet takes the scale off again, so the PDF is the
 * same either way.
 */
export default function FitToWidth({
  children,
  className = "",
  onClick,
  maxScale = 1,
}: {
  /** The sheet: ONE element — it is read as the wrapper's first child. */
  children: ReactNode;
  className?: string;
  onClick?: MouseEventHandler<HTMLDivElement>;
  /** The most it may GROW the sheet to fill a wide column; 1 (the default) = shrink only. */
  maxScale?: number;
}) {
  const probeRef = useRef<HTMLDivElement>(null);
  const outerRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (typeof ResizeObserver === "undefined") return;
    const probe = probeRef.current;
    const outer = outerRef.current;
    const inner = innerRef.current;
    const sheet = inner?.firstElementChild as HTMLElement | null | undefined;
    if (!probe || !outer || !inner || !sheet) return;

    const fit = () => {
      const sheetW = sheet.offsetWidth;
      const sheetH = sheet.offsetHeight;
      const room = probe.clientWidth;
      const s = sheetW > 0 && room > 0 ? Math.min(Math.max(1, maxScale), Math.floor((room / sheetW) * 10000) / 10000) : 1;
      if (s === 1) {
        inner.style.transform = "";
        inner.style.transformOrigin = "";
        inner.style.width = "";
        outer.style.width = "";
        outer.style.height = "";
        return;
      }
      const px = (n: number) => `${Number(n.toFixed(2))}px`;
      inner.style.transform = `scale(${s})`;
      inner.style.transformOrigin = "top left";
      inner.style.width = px(sheetW);
      outer.style.width = px(sheetW * s);
      outer.style.height = px(sheetH * s);
    };

    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(probe); // the column's width (a phone turning, a tab opening)
    observer.observe(sheet); // the sheet's height (a line added, a condition typed)
    return () => observer.disconnect();
  }, [maxScale]);

  return (
    <>
      <div ref={probeRef} data-fit="probe" aria-hidden="true" className="h-0" />
      <div ref={outerRef} data-fit="outer" className={`mx-auto ${className}`} onClick={onClick}>
        <div ref={innerRef} data-fit="inner">{children}</div>
      </div>
    </>
  );
}
