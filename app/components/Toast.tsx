"use client";
// Shared corner toast for success / error / warning feedback — the box, the
// times it stays, and the hook that keeps its timer. Every page uses these, so
// no page types a time of its own (see ARCHITECTURE.md, "Shared UI components").

import { useCallback, useEffect, useRef, useState } from "react";

export type ToastType = "success" | "error" | "warning";
export type ToastData = { message: string; type: ToastType };

/** How long an error or a warning stays: a reason is a sentence to read. */
export const TOAST_LONG_MS = 8000;
/** How long a success stays when its page does not say otherwise. */
export const TOAST_SUCCESS_MS = 3000;

/** The time a toast of this type stays. A success keeps the time its page gives
 *  it; an error and a warning always stay `TOAST_LONG_MS`. */
export function toastDuration(type: ToastType, successMs: number = TOAST_SUCCESS_MS): number {
  return type === "success" ? successMs : TOAST_LONG_MS;
}

/**
 * The current toast and the one timer behind it, for a page.
 *
 * - `show(message, type)` puts a toast up (a success unless told otherwise). A new
 *   toast replaces the old one and restarts the clock: the old timer can never
 *   take the new toast away early.
 * - `close()` hides it at once and stops its timer (the ✕ button).
 * - Both keep their identity from one render to the next, so they may sit in a
 *   dependency array or be handed down as props.
 * - The timer is cleared when the page unmounts.
 */
export function useToastMessage(successMs: number = TOAST_SUCCESS_MS) {
  const [toast, setToast] = useState<ToastData | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const stopTimer = useCallback(() => {
    if (timer.current !== null) {
      clearTimeout(timer.current);
      timer.current = null;
    }
  }, []);

  useEffect(() => stopTimer, [stopTimer]);

  const show = useCallback(
    (message: string, type: ToastType = "success") => {
      stopTimer();
      setToast({ message, type });
      timer.current = setTimeout(() => {
        timer.current = null;
        setToast(null);
      }, toastDuration(type, successMs));
    },
    [stopTimer, successMs]
  );

  const close = useCallback(() => {
    stopTimer();
    setToast(null);
  }, [stopTimer]);

  return { toast, show, close };
}

const STYLES = {
  success: { background: "bg-green-500", icon: "✅" },
  error: { background: "bg-red-500", icon: "❌" },
  // Amber-600, not -500: white text on amber-500 is hard to read, and a warning
  // stays on screen long enough to be read.
  warning: { background: "bg-amber-600", icon: "⚠️" },
} as const;

const PLACEMENTS = {
  // The shared look: bottom right.
  bottom: "fixed bottom-6 right-6 z-[110] animate-slideUp",
  // /dashboard and /expenses draw theirs at the top right, with a plain fade.
  top: "fixed top-6 right-6 z-[110] animate-fade-in",
} as const;

export default function Toast({
  message,
  type,
  onClose,
  placement = "bottom",
}: {
  message: string;
  type: ToastType;
  /** Given: a ✕ button at the right end of the box calls it. */
  onClose?: () => void;
  /** "bottom" (default), or "top" for the two pages that sit at the top right:
   *  their green is emerald and their words carry no icon. */
  placement?: "bottom" | "top";
}) {
  const top = placement === "top";
  const { background, icon } = STYLES[type];
  const color = top && type === "success" ? "bg-emerald-500" : background;
  return (
    <div
      className={`${PLACEMENTS[placement]} px-5 py-3 rounded-xl shadow-lg font-semibold text-white flex items-center gap-2 ${color}`}
    >
      {/* The message has its own element, so its text is never mixed with the button. */}
      <span>{top ? message : `${icon} ${message}`}</span>
      {onClose && (
        <button
          type="button"
          onClick={onClose}
          aria-label="ปิดข้อความ"
          className="-mr-2 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-white hover:bg-white/25 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
        >
          {/* Drawn, not typed: the box's text stays exactly the message. */}
          <svg
            aria-hidden="true"
            focusable="false"
            viewBox="0 0 12 12"
            className="h-3 w-3"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          >
            <path d="M2 2l8 8M10 2l-8 8" />
          </svg>
        </button>
      )}
    </div>
  );
}
