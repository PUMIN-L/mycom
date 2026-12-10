/**
 * usePrintFileTitle — Chrome names the "Save as PDF" file after document.title, so for the time of a print the title
 * reads the file's name (`{our company}_{number}_{customer}…`) and `afterprint` gives it back. Shared by the billing
 * note's page and the invoice's.
 *
 * The listeners are registered ONCE, when the page mounts, in a LAYOUT effect (committed with the DOM, not after it),
 * and read the latest name from a ref another layout effect keeps current — so a `beforeprint` fired right after the
 * paper appeared (before any passive effect has run) still finds a listener and the name.
 */
import { useLayoutEffect } from "react";
import { render, renderHook, cleanup } from "@testing-library/react";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { usePrintFileTitle } from "@/app/accounting/usePrintFileTitle";

const PAGE_TITLE = "หน้าใบแจ้งหนี้";
const FILE = "บริษัท โปรฟิน แล็บสเกล จำกัด_INV202612080001_คุณสมใจ";

const fire = (type: "beforeprint" | "afterprint") => window.dispatchEvent(new Event(type));

beforeEach(() => {
  document.title = PAGE_TITLE;
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("usePrintFileTitle", () => {
  it("leaves the title alone until a print", () => {
    renderHook(() => usePrintFileTitle(FILE));
    expect(document.title).toBe(PAGE_TITLE);
  });

  it("beforeprint (Ctrl+P too) names the file, afterprint gives the title back", () => {
    renderHook(() => usePrintFileTitle(FILE));
    fire("beforeprint");
    expect(document.title).toBe(FILE);
    fire("afterprint");
    expect(document.title).toBe(PAGE_TITLE);
  });

  it("returns markPrintTitle — the button's call, for the browsers that read the title before beforeprint", () => {
    const { result } = renderHook(() => usePrintFileTitle(FILE));
    expect(typeof result.current).toBe("function");
    result.current();
    expect(document.title).toBe(FILE);
    fire("afterprint");
    expect(document.title).toBe(PAGE_TITLE);
  });

  it("the button AND beforeprint keep the FIRST title — setting it twice cannot make the file name the 'old' title", () => {
    const { result } = renderHook(() => usePrintFileTitle(FILE));
    result.current();
    fire("beforeprint");
    expect(document.title).toBe(FILE);
    fire("afterprint");
    expect(document.title).toBe(PAGE_TITLE);
    // …and a second round is the same.
    fire("beforeprint");
    fire("afterprint");
    expect(document.title).toBe(PAGE_TITLE);
  });

  it("no name (the page has not loaded): nothing changes, nothing to give back", () => {
    const { result } = renderHook(() => usePrintFileTitle(""));
    result.current();
    fire("beforeprint");
    expect(document.title).toBe(PAGE_TITLE);
    fire("afterprint");
    expect(document.title).toBe(PAGE_TITLE);
  });

  it("registers its two listeners ONCE — a changing name does not register them again", () => {
    const add = vi.spyOn(window, "addEventListener");
    const remove = vi.spyOn(window, "removeEventListener");
    const { rerender } = renderHook(({ name }) => usePrintFileTitle(name), { initialProps: { name: "" } });
    const print = (spy: typeof add, type: string) => spy.mock.calls.filter(([t]) => t === type).length;
    expect(print(add, "beforeprint")).toBe(1);
    expect(print(add, "afterprint")).toBe(1);
    rerender({ name: "ก_INV1_ข" });
    rerender({ name: "ก_INV2_ข" });
    rerender({ name: FILE });
    expect(print(add, "beforeprint")).toBe(1);
    expect(print(add, "afterprint")).toBe(1);
    expect(print(remove, "beforeprint")).toBe(0);
    expect(print(remove, "afterprint")).toBe(0);
    // …and the one listener uses the latest name.
    fire("beforeprint");
    expect(document.title).toBe(FILE);
  });

  it("a name that arrives after the page mounted (the data loaded later) is the one printed", () => {
    const { rerender } = renderHook(({ name }) => usePrintFileTitle(name), { initialProps: { name: "" } });
    fire("beforeprint");
    expect(document.title).toBe(PAGE_TITLE);
    fire("afterprint");
    rerender({ name: FILE });
    fire("beforeprint");
    expect(document.title).toBe(FILE);
  });

  it("the name changing mid-print (the page reloads its data) is used by the next beforeprint, and the title still comes back", () => {
    const { rerender } = renderHook(({ name }) => usePrintFileTitle(name), { initialProps: { name: FILE } });
    fire("beforeprint");
    rerender({ name: "ชื่อใหม่_INV2" });
    fire("afterprint");
    expect(document.title).toBe(PAGE_TITLE);
    fire("beforeprint");
    expect(document.title).toBe("ชื่อใหม่_INV2");
    fire("afterprint");
    expect(document.title).toBe(PAGE_TITLE);
  });

  it("is listening as soon as the page is committed — a beforeprint fired from the same commit (a parent's layout effect, which runs after the child's) already finds the name", () => {
    // The invoice's page mounts the hook in the very commit the paper appears in; a browser can fire beforeprint straight
    // after it, before any passive effect has run. A parent's layout effect runs after its children's and before every
    // passive effect: what it sees is what such a beforeprint would meet.
    let titleAtThatPoint = "";
    function Child() {
      usePrintFileTitle(FILE);
      return null;
    }
    function Parent() {
      useLayoutEffect(() => {
        fire("beforeprint");
        titleAtThatPoint = document.title;
      }, []);
      return <Child />;
    }
    render(<Parent />);
    expect(titleAtThatPoint).toBe(FILE);
    fire("afterprint");
    expect(document.title).toBe(PAGE_TITLE);
  });

  it("leaving the page during a print gives the title back, and the listeners go", () => {
    const remove = vi.spyOn(window, "removeEventListener");
    const { unmount } = renderHook(() => usePrintFileTitle(FILE));
    fire("beforeprint");
    expect(document.title).toBe(FILE);
    unmount();
    expect(document.title).toBe(PAGE_TITLE);
    expect(remove.mock.calls.filter(([t]) => t === "beforeprint" || t === "afterprint")).toHaveLength(2);
    fire("beforeprint");
    expect(document.title).toBe(PAGE_TITLE);
  });

  it("leaving the page when no print is under way leaves the title as it is", () => {
    const { unmount } = renderHook(() => usePrintFileTitle(FILE));
    document.title = "ไปหน้าอื่นแล้ว";
    unmount();
    expect(document.title).toBe("ไปหน้าอื่นแล้ว");
  });
});
