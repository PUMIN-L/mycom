"use client";
import React, { useState, useRef, useEffect, useCallback } from "react";
import { createPortal } from "react-dom";

// The panel previously always opened downward with a fixed max-height,
// regardless of how close the trigger sat to the bottom of its scroll
// container (e.g. a modal) — it would spill past that boundary instead of
// shrinking to fit or flipping upward. Measuring space against the window
// alone wasn't enough either: a modal box with `overflow-hidden` clips the
// panel at the modal's own edge even when the window has plenty of room
// past it, since the panel was a normal absolutely-positioned descendant of
// that modal. Portaling the panel to <body> with `position: fixed` (see
// render below) sidesteps that entirely — it's no longer inside any
// ancestor that could clip it. These bound how tall the panel is allowed to
// get, and how little space below counts as "not enough".
const MAX_PANEL_HEIGHT = 288; // matches the previous fixed max-h-72
const MIN_USABLE_HEIGHT = 150;
const VIEWPORT_MARGIN = 8;

export interface SearchableDropdownOption {
  value: string;
  label: string;
  subLabel?: string;
  disabled?: boolean;
  /** Optional: a small picture shown before the label in the open list (a
   *  product's photo). A row without one is drawn exactly as it always was. */
  imageUrl?: string;
}

interface SearchableDropdownProps {
  options: SearchableDropdownOption[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
  buttonClassName?: string;
  searchable?: boolean;
  /**
   * Optional: called with the in-panel search text whenever it changes,
   * including the reset to "" that opening the panel already performs. Lets a
   * caller answer the same box with a server-side query instead of adding a
   * second search field of its own. Omitting it leaves behaviour unchanged.
   */
  onSearchChange?: (search: string) => void;
  /** Optional: a button under "ไม่พบข้อมูลที่ค้นหา". Pressing it closes the list,
   *  then calls `onClick` with the search text. */
  noResultsAction?: { label: string; onClick: (search: string) => void };
  /**
   * Optional: set to `false` when the caller already narrowed `options` for the
   * current search text (see `onSearchChange`) — the panel then renders them as
   * given instead of filtering again locally, which would otherwise hide
   * server-matched rows and blank the list while the next page is in flight.
   * Defaults to `true`, i.e. the historic local filtering.
   */
  filterOptions?: boolean;
  /** Optional: the trigger button's id, so a `<label htmlFor>` names it and a
   *  form can put the cursor on it. */
  id?: string;
  /** Optional: the id of the text that says what is wrong with the choice
   *  (a required one not made) — read out with the trigger. */
  describedBy?: string;
}

export default function SearchableDropdown({
  options,
  value,
  onChange,
  placeholder = "Select...",
  className = "",
  buttonClassName = "",
  searchable = true,
  onSearchChange,
  noResultsAction,
  filterOptions = true,
  id,
  describedBy,
}: SearchableDropdownProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [panel, setPanel] = useState<{
    direction: "down" | "up";
    maxHeight: number;
    left: number;
    width: number;
    top: number; // used when direction === "down" (distance from viewport top)
    bottom: number; // used when direction === "up" (distance from viewport bottom)
  }>({ direction: "down", maxHeight: MAX_PANEL_HEIGHT, left: 0, width: 0, top: 0, bottom: 0 });
  const dropdownRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const selectedOption = options.find((opt) => opt.value === value);

  // Single writer for the search text, so a caller listening in (optional) sees
  // every change the panel makes to it — the typing and the reset on open.
  const updateSearch = useCallback(
    (next: string) => {
      setSearch(next);
      onSearchChange?.(next);
    },
    [onSearchChange]
  );

  // Measures space around the trigger (in viewport coordinates, since the
  // panel is portaled and fixed-positioned — see render below) and picks a
  // direction/height/position that keeps it inside the viewport instead of
  // spilling past the bottom edge.
  const recalcPanelPosition = useCallback(() => {
    const el = dropdownRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom - VIEWPORT_MARGIN;
    const spaceAbove = rect.top - VIEWPORT_MARGIN;

    if (spaceBelow < MIN_USABLE_HEIGHT && spaceAbove > spaceBelow) {
      setPanel({
        direction: "up",
        maxHeight: Math.min(MAX_PANEL_HEIGHT, Math.max(spaceAbove, 100)),
        left: rect.left,
        width: rect.width,
        top: 0,
        bottom: window.innerHeight - rect.top + 4,
      });
    } else {
      setPanel({
        direction: "down",
        maxHeight: Math.min(MAX_PANEL_HEIGHT, Math.max(spaceBelow, 100)),
        left: rect.left,
        width: rect.width,
        top: rect.bottom + 4,
        bottom: 0,
      });
    }
  }, []);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      const target = event.target as Node;
      const insideTrigger = dropdownRef.current?.contains(target);
      const insidePanel = panelRef.current?.contains(target);
      if (!insideTrigger && !insidePanel) {
        setIsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Esc closes the open list. The list is marked `data-dropdown-panel`
  // (lib/dialogLayer.ts), so a window that closes on Esc leaves this press to
  // the list: one Esc closes the list, the next one the window.
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [isOpen]);

  // Re-measure on resize, and on scroll anywhere (capture phase catches a
  // scrollable modal body too, not just the window) while the panel is open.
  useEffect(() => {
    if (!isOpen) return;
    window.addEventListener("resize", recalcPanelPosition);
    window.addEventListener("scroll", recalcPanelPosition, true);
    return () => {
      window.removeEventListener("resize", recalcPanelPosition);
      window.removeEventListener("scroll", recalcPanelPosition, true);
    };
  }, [isOpen, recalcPanelPosition]);

  const filteredOptions = filterOptions
    ? options.filter(
        (opt) =>
          opt.label.toLowerCase().includes(search.toLowerCase()) ||
          opt.subLabel?.toLowerCase().includes(search.toLowerCase())
      )
    : options;

  // A row's text: the label, and the sub-line under it when there is one.
  const optionText = (opt: SearchableDropdownOption) => (
    <>
      <span className="font-semibold">{opt.label}</span>
      {opt.subLabel && (
        <span className={`text-xs mt-0.5 ${opt.disabled ? "text-gray-400" : selectedOption?.value === opt.value ? "text-orange-600/80" : "text-gray-500"}`}>
          {opt.subLabel}
        </span>
      )}
    </>
  );

  return (
    <div className={`relative ${className}`} ref={dropdownRef}>
      <button
        type="button"
        id={id}
        aria-expanded={isOpen}
        aria-describedby={describedBy}
        className={`w-full bg-white border border-gray-300 rounded-lg px-3 py-1.5 text-left text-sm text-gray-700 flex justify-between items-center shadow-sm hover:bg-gray-50 transition ${buttonClassName}`}
        onClick={() => {
          // Measure before the panel first renders (same event handler, so
          // React batches this with the isOpen update) — avoids a flash of
          // the wrong direction/height on open.
          if (!isOpen) recalcPanelPosition();
          setIsOpen(!isOpen);
          updateSearch("");
        }}
      >
        <span className="truncate font-medium">
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        <svg
          className={`w-4 h-4 text-gray-400 transition-transform ${
            isOpen ? "rotate-180" : ""
          } ml-2 shrink-0`}
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="2"
            d="M19 9l-7 7-7-7"
          />
        </svg>
      </button>

      {isOpen && typeof document !== "undefined" && createPortal(
        <div
          ref={panelRef}
          data-dropdown-panel=""
          className="fixed z-9999 bg-white border border-gray-200 rounded-xl shadow-xl flex flex-col"
          style={{
            maxHeight: panel.maxHeight,
            left: panel.left,
            width: panel.width,
            ...(panel.direction === "up" ? { bottom: panel.bottom } : { top: panel.top }),
          }}
        >
          {searchable && (
            <div className="p-2 border-b border-gray-100 bg-gray-50/50 rounded-t-xl shrink-0">
              <div className="relative">
                <svg className="w-4 h-4 text-gray-400 absolute left-3 top-2.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                </svg>
                <input
                  type="text"
                  // text-base below sm: iOS Safari zooms the page into any
                  // field under 16px (the /assets and /stock pages are used on phones).
                  className="w-full bg-white border border-gray-200 rounded-lg pl-9 pr-3 py-2 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-orange-500 transition-shadow"
                  placeholder="ค้นหา..."
                  value={search}
                  onChange={(e) => updateSearch(e.target.value)}
                  autoFocus
                />
              </div>
            </div>
          )}
          <div className="overflow-y-auto flex-1 p-1.5 min-h-[50px] custom-scrollbar">
            {filteredOptions.length > 0 ? (
              filteredOptions.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  disabled={opt.disabled}
                  className={`w-full text-left px-3 py-2 text-sm rounded-lg transition flex flex-col ${
                    opt.disabled ? "opacity-50 cursor-not-allowed bg-gray-50" :
                    selectedOption?.value === opt.value
                      ? "bg-orange-50 text-orange-700"
                      : "hover:bg-gray-50 text-gray-700"
                  }`}
                  onClick={() => {
                    if (opt.disabled) return;
                    onChange(opt.value);
                    setIsOpen(false);
                  }}
                >
                  {opt.imageUrl ? (
                    <span className="flex items-center gap-2.5">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={opt.imageUrl}
                        alt=""
                        loading="lazy"
                        className="w-7 h-7 shrink-0 object-contain rounded border border-gray-200 bg-white"
                      />
                      <span className="flex flex-col min-w-0">{optionText(opt)}</span>
                    </span>
                  ) : (
                    optionText(opt)
                  )}
                </button>
              ))
            ) : (
              <div className="px-3 py-6 text-center text-sm text-gray-500 flex flex-col items-center gap-2">
                <svg className="w-6 h-6 text-gray-300" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9.172 16.172a4 4 0 015.656 0M9 10h.01M15 10h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"></path></svg>
                ไม่พบข้อมูลที่ค้นหา
                {noResultsAction && (
                  <button
                    type="button"
                    className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm font-semibold text-gray-700 hover:bg-gray-50"
                    onClick={() => {
                      setIsOpen(false);
                      noResultsAction.onClick(search);
                    }}
                  >
                    {noResultsAction.label}
                  </button>
                )}
              </div>
            )}
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
