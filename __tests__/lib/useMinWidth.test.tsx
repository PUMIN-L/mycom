/**
 * useMinWidth (app/lib/useMinWidth.ts): whether the window is at least `px`
 * wide, read from matchMedia and kept up to date. Where it cannot be asked —
 * the server render, and jsdom, which has no matchMedia — it says "wide", so
 * the page renders its table and every test written before the cards existed
 * keeps seeing it.
 */
import { renderHook, act, cleanup } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { createElement } from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { useMinWidth } from "@/app/lib/useMinWidth";

type Listener = (event: { matches: boolean }) => void;

/** A matchMedia that answers `matches` for every query, and lets a test change it. */
function installMatchMedia(initial: boolean) {
  const state = { matches: initial, listeners: new Set<Listener>(), queries: [] as string[] };
  const add = vi.fn((type: string, fn: Listener) => {
    if (type === "change") state.listeners.add(fn);
  });
  const remove = vi.fn((type: string, fn: Listener) => {
    if (type === "change") state.listeners.delete(fn);
  });
  window.matchMedia = vi.fn((query: string) => {
    state.queries.push(query);
    return {
      get matches() {
        return state.matches;
      },
      media: query,
      addEventListener: add,
      removeEventListener: remove,
    };
  }) as unknown as typeof window.matchMedia;
  return {
    state,
    add,
    remove,
    set(next: boolean) {
      state.matches = next;
      act(() => state.listeners.forEach((fn) => fn({ matches: next })));
    },
  };
}

afterEach(() => {
  cleanup();
  // jsdom has no matchMedia of its own: remove whatever a test put there.
  delete (window as unknown as { matchMedia?: unknown }).matchMedia;
});

describe("useMinWidth", () => {
  it("says true where there is no matchMedia (jsdom): the table, not the cards", () => {
    expect(window.matchMedia).toBeUndefined();
    const { result } = renderHook(() => useMinWidth(1024));
    expect(result.current).toBe(true);
  });

  it("says true on the server", () => {
    function Probe() {
      return createElement("span", null, String(useMinWidth(1024)));
    }
    expect(renderToString(createElement(Probe))).toContain("true");
  });

  it("asks for a minimum width of the given pixels", () => {
    const media = installMatchMedia(true);
    renderHook(() => useMinWidth(1024));
    expect(media.state.queries.every((q) => q === "(min-width: 1024px)")).toBe(true);
    expect(media.state.queries.length).toBeGreaterThan(0);

    renderHook(() => useMinWidth(640));
    expect(media.state.queries).toContain("(min-width: 640px)");
  });

  it("is false when the window is narrower, true when it is wide enough", () => {
    installMatchMedia(false);
    expect(renderHook(() => useMinWidth(1024)).result.current).toBe(false);
    cleanup();
    installMatchMedia(true);
    expect(renderHook(() => useMinWidth(1024)).result.current).toBe(true);
  });

  it("follows the change event, both ways, without a remount", () => {
    const media = installMatchMedia(false);
    const { result } = renderHook(() => useMinWidth(1024));
    expect(result.current).toBe(false);

    media.set(true);
    expect(result.current).toBe(true);

    media.set(false);
    expect(result.current).toBe(false);
  });

  it("listens to `change` once, and stops when the component goes", () => {
    const media = installMatchMedia(true);
    const { unmount } = renderHook(() => useMinWidth(1024));
    expect(media.add).toHaveBeenCalledTimes(1);
    expect(media.add.mock.calls[0][0]).toBe("change");
    expect(media.state.listeners.size).toBe(1);

    unmount();
    expect(media.remove).toHaveBeenCalledTimes(1);
    expect(media.remove.mock.calls[0][1]).toBe(media.add.mock.calls[0][1]);
    expect(media.state.listeners.size).toBe(0);
  });

  it("does not subscribe again on every render", () => {
    const media = installMatchMedia(true);
    const { rerender } = renderHook(() => useMinWidth(1024));
    rerender();
    rerender();
    expect(media.add).toHaveBeenCalledTimes(1);
  });
});
