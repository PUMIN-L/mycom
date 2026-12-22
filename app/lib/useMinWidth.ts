import { useCallback, useSyncExternalStore } from "react";

/**
 * Whether the window is at least `px` wide, kept up to date as it is resized
 * (a phone turned sideways, a desktop window dragged narrower).
 *
 * Where the width cannot be asked it says TRUE — "wide enough". That is the
 * server render, and also jsdom, which has no `matchMedia`: the page then
 * renders its desktop layout, so what the server sends is what the first
 * client render shows (no mismatch), and every test written before a narrow
 * layout existed keeps seeing the layout it was written for. A phone is
 * corrected by the client the moment the page is up.
 *
 * `useSyncExternalStore` rather than an effect with `useState`: it reads the
 * real width on the first client render instead of flashing the wide layout
 * for a frame, and it re-reads it if the width changed between render and
 * subscribe.
 */
export function useMinWidth(px: number): boolean {
  const query = `(min-width: ${px}px)`;

  const subscribe = useCallback(
    (onChange: () => void) => {
      if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => {};
      const media = window.matchMedia(query);
      // Older Safari only has addListener / removeListener.
      if (typeof media.addEventListener === "function") {
        media.addEventListener("change", onChange);
        return () => media.removeEventListener("change", onChange);
      }
      media.addListener?.(onChange);
      return () => media.removeListener?.(onChange);
    },
    [query]
  );

  const getSnapshot = useCallback(
    () => (typeof window.matchMedia === "function" ? Boolean(window.matchMedia(query).matches) : true),
    [query]
  );

  return useSyncExternalStore(subscribe, getSnapshot, () => true);
}
