"use client";

import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";

const MENU_WIDTH = 208; // w-52: the longest label, its icon and the count fit on one line
const MENU_ITEM_HEIGHT = 40; // one item: py-2.5 + a line of text-sm
const MENU_GAP = 4;
const SCREEN_MARGIN = 8;
const ITEM_COUNT = 3;

const ITEM_CLASS =
  "flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-sm text-gray-800 hover:bg-orange-50 focus:outline-none focus-visible:bg-orange-50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-orange-400";

function ItemIcon({ path }: { path: string }) {
  return (
    <svg aria-hidden="true" className="h-4 w-4 shrink-0 text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d={path} />
    </svg>
  );
}

/**
 * The "หน้าอื่น" button in the /dashboard header and its short menu: the two
 * other pages that used to be pills on the row (อุปกรณ์ที่ขาย, บันทึกรายจ่าย),
 * and the jump down to the sales table (with the table's own count).
 *
 * The list is drawn on <body>, `fixed`, placed from the button's box on screen
 * — under it, right edges level, or above it when there is no room below, and
 * always kept 8px inside the screen — the way the row menus of the accounting
 * pages are. It follows the button while the page scrolls or the window is
 * resized, and is marked `data-dropdown-panel` so a window under it leaves Esc
 * to the menu.
 *
 * Keys: opening puts the focus on the first item; ArrowDown / ArrowUp move
 * (wrapping round), Home / End go to the ends, Esc closes and gives the focus
 * back to the button, Tab closes and lets the next Tab go on from the button.
 */
export default function DashboardMoreMenu({
  recordsCount,
  onScrollToRecords,
}: {
  recordsCount: number;
  onScrollToRecords: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<{ left: number; top?: number; bottom?: number }>({ left: SCREEN_MARGIN, top: 0 });
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLUListElement>(null);
  const menuId = useId();

  const reposition = useCallback(() => {
    const rect = buttonRef.current?.getBoundingClientRect();
    if (!rect) return;
    const height = ITEM_COUNT * MENU_ITEM_HEIGHT + 8;
    const left = Math.min(
      Math.max(SCREEN_MARGIN, rect.right - MENU_WIDTH),
      Math.max(SCREEN_MARGIN, window.innerWidth - MENU_WIDTH - SCREEN_MARGIN)
    );
    const spaceBelow = window.innerHeight - rect.bottom - SCREEN_MARGIN;
    const spaceAbove = rect.top - SCREEN_MARGIN;
    setPlace(
      spaceBelow < height && spaceAbove > spaceBelow
        ? { left, bottom: window.innerHeight - rect.top + MENU_GAP }
        : { left, top: rect.bottom + MENU_GAP }
    );
  }, []);

  const menuItems = () => Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);

  useEffect(() => {
    if (!open) return;
    reposition();
    menuItems()[0]?.focus({ preventScroll: true });
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (!buttonRef.current?.contains(target) && !menuRef.current?.contains(target)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus({ preventScroll: true });
      } else if (e.key === "Tab") {
        // No preventDefault: with the focus back on the button, the browser's own
        // Tab goes on from there to the next control of the row.
        setOpen(false);
        buttonRef.current?.focus({ preventScroll: true });
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    // Scroll anywhere (capture: a scrolling box, not just the window) or a resize moves the button.
    window.addEventListener("resize", reposition);
    window.addEventListener("scroll", reposition, true);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", reposition);
      window.removeEventListener("scroll", reposition, true);
    };
  }, [open, reposition]);

  const onMenuKeyDown = (e: ReactKeyboardEvent<HTMLUListElement>) => {
    const list = menuItems();
    if (list.length === 0) return;
    const at = list.indexOf(document.activeElement as HTMLElement);
    let next = -1;
    if (e.key === "ArrowDown") next = at < 0 ? 0 : (at + 1) % list.length;
    else if (e.key === "ArrowUp") next = at < 0 ? list.length - 1 : (at - 1 + list.length) % list.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = list.length - 1;
    if (next < 0) return;
    e.preventDefault();
    list[next].focus({ preventScroll: true });
  };

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((v) => !v)}
        className="h-[40px] px-4 rounded-full border border-gray-200 bg-white text-sm font-semibold text-gray-700 hover:bg-gray-50 transition-all flex items-center gap-2 whitespace-nowrap shrink-0"
      >
        หน้าอื่น
        <svg aria-hidden="true" className={`h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" />
        </svg>
      </button>
      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <ul
            ref={menuRef}
            id={menuId}
            role="menu"
            aria-label="หน้าอื่น"
            data-dropdown-panel=""
            onKeyDown={onMenuKeyDown}
            style={{ left: place.left, top: place.top, bottom: place.bottom, width: MENU_WIDTH }}
            className="fixed z-9999 bg-white border border-gray-200 rounded-xl shadow-lg py-1"
          >
            <li role="none">
              <Link href="/customers?tab=equipment" role="menuitem" onClick={() => setOpen(false)} className={ITEM_CLASS}>
                <ItemIcon path="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                อุปกรณ์ที่ขาย
              </Link>
            </li>
            <li role="none">
              <Link href="/expenses" role="menuitem" onClick={() => setOpen(false)} className={ITEM_CLASS}>
                <ItemIcon path="M9 14l6-6m-5.5.5h.01m4.99 5h.01M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16l3.5-2 3.5 2 3.5-2 3.5 2z" />
                บันทึกรายจ่าย
              </Link>
            </li>
            <li role="none">
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  buttonRef.current?.focus({ preventScroll: true });
                  onScrollToRecords();
                }}
                className={ITEM_CLASS}
              >
                <ItemIcon path="M4 6h16M4 10h16M4 14h16M4 18h16" />
                รายการขาย
                {recordsCount > 0 && (
                  <span data-records-count className="ml-auto rounded-full bg-gray-100 px-2 py-0.5 text-xs font-bold text-gray-600">
                    {recordsCount}
                  </span>
                )}
              </button>
            </li>
          </ul>,
          document.body
        )}
    </>
  );
}
