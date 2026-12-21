"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { useT } from "../i18n/LanguageContext";
import { translations } from "../i18n/translations";

/** The invisible focus target at the very top of <body> (app/layout.tsx). */
export const PAGE_TOP_ID = "page-top";
/** What the site footer (app/components/Footer.tsx) carries, so the layout's button gives way to its own. */
const SITE_FOOTER_SELECTOR = "[data-site-footer]";
/** The layout's copy sits below the page — on a grey admin page it would be a stray white strip, so it is a deliberate
 *  footer bar: white, full width, a thin line on top. The footer's copy stays on the page's own background. */
const BAR = "bg-white border-t border-gray-200";

/**
 * "กลับขึ้นด้านบน" — the button at the foot of a page longer than one screen that takes you back to the top
 * (owner, 2026-12-15, for every page). In the page's flow, centred: nothing floats, so it never lands on the admin bell
 * (fixed, bottom-left) or the "opening a sale" pill (fixed, bottom-centre). Never printed.
 *
 *  - Its words: the site footer's copy reads the visitor's language (footer.backToTop: Thai, English, Chinese). The
 *    layout's copy (`yieldToSiteFooter`) is Thai whatever language is saved — it is drawn under the admin pages, which
 *    are Thai only.
 *  - Drawn only while the page is taller than the window. It measures after mount (so the server's HTML and the first
 *    client render agree: nothing), again on a window resize, when the page changes size (a ResizeObserver on <body> —
 *    pages such as /dashboard load their data after mount), and when the route changes. Its own height is taken off
 *    the page's, so a page that is only "tall" because of the button loses it instead of holding itself up.
 *  - `yieldToSiteFooter`: the root layout's copy draws nothing while the site footer is on the page — that footer
 *    carries its own, just above itself (a button after the page would land below it). It is also what makes the
 *    layout's copy a white bar with a top border (BAR); the footer's copy has neither. The bar's border is part of its
 *    offsetHeight, so the own-height subtraction below still holds.
 *  - A click scrolls to the top — smoothly, or at once for someone who asked their system for less motion — then
 *    puts keyboard focus on `targetId` (default #page-top) with `preventScroll`, so there is no second jump.
 */
export default function BackToTopButton({
  targetId = PAGE_TOP_ID,
  yieldToSiteFooter = false,
  className = "",
}: {
  targetId?: string;
  yieldToSiteFooter?: boolean;
  className?: string;
}) {
  const pathname = usePathname();
  const t = useT();
  const boxRef = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  // The layout's copy sits under the admin pages, which are Thai only: it stays Thai whatever language is saved.
  const words = yieldToSiteFooter ? translations.footer.backToTop.th : t(translations.footer.backToTop);

  useEffect(() => {
    const measure = () => {
      if (yieldToSiteFooter && document.querySelector(SITE_FOOTER_SELECTOR)) {
        setVisible(false);
        return;
      }
      const own = boxRef.current?.offsetHeight ?? 0;
      setVisible(document.documentElement.scrollHeight - own > window.innerHeight + 1);
    };
    measure();
    window.addEventListener("resize", measure);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(document.body);
    return () => {
      window.removeEventListener("resize", measure);
      observer?.disconnect();
    };
    // pathname: a new route is a new page — measure it even if its size happens to be the same.
  }, [yieldToSiteFooter, pathname]);

  if (!visible) return null;

  const toTop = () => {
    const reduceMotion = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: reduceMotion ? "auto" : "smooth" });
    document.getElementById(targetId)?.focus({ preventScroll: true });
  };

  return (
    <div ref={boxRef} data-back-to-top className={`flex justify-center py-6 print:hidden ${yieldToSiteFooter ? BAR : ""} ${className}`.trim().replace(/\s+/g, " ")}>
      <button
        type="button"
        onClick={toTop}
        className="h-[40px] px-4 rounded-full border border-gray-200 bg-white text-sm font-semibold text-gray-700 shadow-sm hover:bg-gray-50 transition-all flex items-center gap-2 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-1 focus-visible:ring-gray-400"
      >
        <svg aria-hidden="true" className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 15l7-7 7 7" />
        </svg>
        {words}
      </button>
    </div>
  );
}
