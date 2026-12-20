/**
 * The PDF editor's store — how an edit becomes an undo step.
 *
 * `apply()` used to stamp its coalescing clock before it knew whether the edit
 * changed anything. A refused edit (the reducer hands the same model back)
 * followed, inside 600 ms, by a real edit with the same key was then folded into
 * the step BEFORE them, and one undo took both away. The newest history now sits
 * in a ref every writer goes through, so `apply` can look at the outcome first.
 */
import { renderHook, act, cleanup } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { useEditorStore } from "@/app/tools/pdf-editor/useEditorStore";
import { emptyModel, setFormValue, setFlattenForm } from "@/app/lib/pdfEditModel";
import type { EditModel } from "@/app/lib/pdfTypes";

const set = (field: string, value: string) => (m: EditModel) => setFormValue(m, field, value);
const fields = (m: EditModel) => Object.keys(m.formValues).sort();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-20T10:00:00Z"));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("useEditorStore — a refused edit is not the start of a gesture", () => {
  it("a no-change edit, then a real one with the same key, are two steps: one undo keeps the earlier one", () => {
    const { result } = renderHook(() => useEditorStore());
    act(() => result.current.apply(set("a", "1")));
    act(() => result.current.apply((m) => m, { coalesceKey: "drag" })); // changes nothing
    act(() => result.current.apply(set("b", "2"), { coalesceKey: "drag" }));
    expect(fields(result.current.model)).toEqual(["a", "b"]);

    act(() => result.current.undo());
    // The real edit is its own step: only it goes. (It used to be merged into
    // the step before, and the first undo took "a" away as well.)
    expect(fields(result.current.model)).toEqual(["a"]);
    act(() => result.current.undo());
    expect(fields(result.current.model)).toEqual([]);
  });

  it("a refused edit leaves no step, and the clock of a gesture running is not touched", () => {
    const { result } = renderHook(() => useEditorStore());
    act(() => result.current.apply(set("a", "1"), { coalesceKey: "drag" }));
    vi.setSystemTime(Date.now() + 300);
    act(() => result.current.apply((m) => m, { coalesceKey: "drag" })); // refused, 300 ms later
    expect(result.current.canUndo).toBe(true);
    vi.setSystemTime(Date.now() + 400); // 700 ms after the real edit, 400 after the refused one
    act(() => result.current.apply(set("a", "2"), { coalesceKey: "drag" }));
    // Past the window counted from the REAL edit: a step of its own.
    act(() => result.current.undo());
    expect(result.current.model.formValues).toEqual({ a: "1" });
  });

  it("the updater runs once per apply", () => {
    const { result } = renderHook(() => useEditorStore());
    const updater = vi.fn(set("a", "1"));
    act(() => result.current.apply(updater));
    expect(updater).toHaveBeenCalledTimes(1);
  });
});

describe("useEditorStore — a gesture is one step", () => {
  it("many edits with one key inside the window are one undo step", () => {
    const { result } = renderHook(() => useEditorStore());
    for (let i = 1; i <= 20; i += 1) {
      vi.setSystemTime(Date.now() + 16); // a mouse move
      act(() => result.current.apply(set("f", String(i)), { coalesceKey: "drag" }));
    }
    expect(result.current.model.formValues).toEqual({ f: "20" });
    act(() => result.current.undo());
    expect(result.current.model.formValues).toEqual({});
    expect(result.current.canUndo).toBe(false);
  });

  it("a pause of 600 ms or more ends the gesture", () => {
    const { result } = renderHook(() => useEditorStore());
    act(() => result.current.apply(set("f", "1"), { coalesceKey: "drag" }));
    vi.setSystemTime(Date.now() + 600);
    act(() => result.current.apply(set("f", "2"), { coalesceKey: "drag" }));
    act(() => result.current.undo());
    expect(result.current.model.formValues).toEqual({ f: "1" });
  });

  it("another key, or no key, is a step of its own", () => {
    const { result } = renderHook(() => useEditorStore());
    act(() => result.current.apply(set("a", "1"), { coalesceKey: "x" }));
    act(() => result.current.apply(set("b", "2"), { coalesceKey: "y" }));
    act(() => result.current.apply(set("c", "3")));
    act(() => result.current.undo());
    expect(fields(result.current.model)).toEqual(["a", "b"]);
    act(() => result.current.undo());
    expect(fields(result.current.model)).toEqual(["a"]);
  });

  it("undo ends a gesture: the next edit with the same key is a new step", () => {
    const { result } = renderHook(() => useEditorStore());
    act(() => result.current.apply(set("a", "1"), { coalesceKey: "k" }));
    act(() => result.current.apply(set("b", "2")));
    act(() => result.current.undo());
    act(() => result.current.apply(set("c", "3"), { coalesceKey: "k" }));
    act(() => result.current.undo());
    expect(fields(result.current.model)).toEqual(["a"]);
  });
});

describe("useEditorStore — several writes in one tick add up", () => {
  it("two applies in one tick both land, as two steps", () => {
    const { result } = renderHook(() => useEditorStore());
    act(() => {
      result.current.apply(set("a", "1"));
      result.current.apply(set("b", "2"));
    });
    expect(fields(result.current.model)).toEqual(["a", "b"]);
    act(() => result.current.undo());
    expect(fields(result.current.model)).toEqual(["a"]);
  });

  it("an apply after an undo in one tick builds on the undone state", () => {
    const { result } = renderHook(() => useEditorStore());
    act(() => result.current.apply(set("a", "1")));
    act(() => result.current.apply(set("b", "2")));
    act(() => {
      result.current.undo();
      result.current.apply(set("c", "3"));
    });
    expect(fields(result.current.model)).toEqual(["a", "c"]);
    expect(result.current.canRedo).toBe(false);
  });

  it("two refused edits and one real one in a tick leave one step", () => {
    const { result } = renderHook(() => useEditorStore());
    act(() => {
      result.current.apply((m) => m);
      result.current.apply(set("a", "1"));
      result.current.apply((m) => m);
    });
    act(() => result.current.undo());
    expect(result.current.model.formValues).toEqual({});
    expect(result.current.canUndo).toBe(false);
  });
});

describe("useEditorStore — undo, redo and what comes after", () => {
  it("undo, then redo, then a new edit", () => {
    const { result } = renderHook(() => useEditorStore());
    act(() => result.current.apply(set("a", "1")));
    act(() => result.current.apply(set("b", "2")));
    act(() => result.current.undo());
    expect(fields(result.current.model)).toEqual(["a"]);
    expect(result.current.canRedo).toBe(true);
    act(() => result.current.redo());
    expect(fields(result.current.model)).toEqual(["a", "b"]);
    expect(result.current.canRedo).toBe(false);
    act(() => result.current.apply(set("c", "3")));
    expect(fields(result.current.model)).toEqual(["a", "b", "c"]);
    act(() => result.current.undo());
    expect(fields(result.current.model)).toEqual(["a", "b"]);
  });

  it("a real edit after an undo clears the redo branch", () => {
    const { result } = renderHook(() => useEditorStore());
    act(() => result.current.apply(set("a", "1")));
    act(() => result.current.undo());
    expect(result.current.canRedo).toBe(true);
    act(() => result.current.apply(set("z", "9")));
    expect(result.current.canRedo).toBe(false);
  });

  it("a no-change edit does not clear the redo branch", () => {
    const { result } = renderHook(() => useEditorStore());
    act(() => result.current.apply(set("a", "1")));
    act(() => result.current.apply(set("b", "2")));
    act(() => result.current.undo());
    act(() => result.current.apply((m) => m, { coalesceKey: "k" }));
    act(() => result.current.apply((m) => setFlattenForm(m, false)));
    expect(result.current.canRedo).toBe(true);
    act(() => result.current.redo());
    expect(fields(result.current.model)).toEqual(["a", "b"]);
  });

  it("a gesture that went on after an undo clears the redo branch too", () => {
    const { result } = renderHook(() => useEditorStore());
    act(() => result.current.apply(set("a", "1"), { coalesceKey: "k" }));
    act(() => result.current.apply(set("b", "2"), { coalesceKey: "k" })); // merged into the step above
    act(() => result.current.apply(set("c", "3")));
    act(() => result.current.undo());
    expect(result.current.canRedo).toBe(true);
    act(() => result.current.apply(set("d", "4")));
    expect(result.current.canRedo).toBe(false);
  });
});

describe("useEditorStore — a new document starts afresh", () => {
  const loaded: EditModel = { ...emptyModel(), formValues: { loaded: "yes" } };

  it("loadDocument drops the history and the running gesture", () => {
    const { result } = renderHook(() => useEditorStore());
    act(() => result.current.apply(set("a", "1"), { coalesceKey: "k" }));
    act(() => result.current.apply(set("b", "2")));
    act(() => result.current.undo());
    act(() => result.current.loadDocument("src-1" as never, new Uint8Array([1, 2, 3]), loaded));
    expect(result.current.model).toBe(loaded);
    expect(result.current.canUndo).toBe(false);
    expect(result.current.canRedo).toBe(false);

    // The first edit after it, with the key the old gesture had, is a step of
    // its own: it can be undone.
    act(() => result.current.apply(set("c", "3"), { coalesceKey: "k" }));
    expect(result.current.canUndo).toBe(true);
    act(() => result.current.undo());
    expect(result.current.model).toBe(loaded);
  });

  it("reset goes back to a blank editor with no history", () => {
    const { result } = renderHook(() => useEditorStore());
    act(() => result.current.apply(set("a", "1"), { coalesceKey: "k" }));
    act(() => result.current.undo());
    act(() => result.current.apply(set("b", "2"), { coalesceKey: "k" }));
    act(() => result.current.reset());
    expect(result.current.model).toEqual(emptyModel());
    expect(result.current.canUndo).toBe(false);
    expect(result.current.canRedo).toBe(false);
    act(() => result.current.apply(set("c", "3"), { coalesceKey: "k" }));
    expect(result.current.canUndo).toBe(true);
  });

  it("loadDocument and an edit in one tick: the edit builds on the new document", () => {
    const { result } = renderHook(() => useEditorStore());
    act(() => result.current.apply(set("a", "1")));
    act(() => {
      result.current.loadDocument("src-1" as never, new Uint8Array([1]), loaded);
      result.current.apply(set("c", "3"));
    });
    expect(fields(result.current.model)).toEqual(["c", "loaded"]);
    act(() => result.current.undo());
    expect(result.current.model).toBe(loaded);
  });
});
