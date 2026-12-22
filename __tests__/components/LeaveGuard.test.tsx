/**
 * useLeaveGuard — the baseline the page is compared with.
 *
 * The baseline used to sit in a ref, so `setSnapshot()` did not re-render: the
 * page stayed "unsaved" (and the browser's `beforeunload` warning stayed on)
 * after a save until something else happened to render. It is state now, and
 * `patchSnapshot` moves only some keys of it, for a change the admin did not make.
 */
import { useState } from "react";
import { renderHook, act, cleanup } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// ONE router object, as in Next.
const nav = vi.hoisted(() => ({
  router: { push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() },
}));
vi.mock("next/navigation", () => ({
  useRouter: () => nav.router,
  usePathname: () => "/test",
  useSearchParams: () => new URLSearchParams(),
}));

import { useLeaveGuard } from "@/app/components/LeaveGuard";

type Form = { title: string; note: string; rank: number };
const START: Form = { title: "a", note: "n", rank: 1 };

/** A small page: a form in state, and the guard watching it. */
function usePage() {
  const [form, setForm] = useState<Form>(START);
  const guard = useLeaveGuard(form);
  return { setForm, guard };
}

/** What the browser does when the tab is closed: does the page object? */
const leave = () => {
  const e = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(e);
  return e.defaultPrevented;
};

function mount() {
  const { result } = renderHook(usePage);
  /** The admin changes one field. */
  const change = (patch: Partial<Form>) => act(() => result.current.setForm((f) => ({ ...f, ...patch })));
  return { result, change };
}

beforeEach(() => {
  nav.router.push.mockReset();
});
afterEach(() => cleanup());

describe("useLeaveGuard — dirty or clean", () => {
  it("is clean at first and the browser is not warned", () => {
    const { result } = mount();
    expect(result.current.guard.isDirty).toBe(false);
    expect(leave()).toBe(false);
  });

  it("a change makes it dirty and prevents beforeunload", () => {
    const { result, change } = mount();
    change({ title: "b" });
    expect(result.current.guard.isDirty).toBe(true);
    expect(leave()).toBe(true);
  });

  it("setSnapshot() alone makes it clean at once and takes the warning off", () => {
    const { result, change } = mount();
    change({ title: "b" });
    expect(result.current.guard.isDirty).toBe(true);
    // Nothing else changes: no state of the page, no props. The old ref-based
    // baseline stayed "dirty" until something else happened to render.
    act(() => result.current.guard.setSnapshot());
    expect(result.current.guard.isDirty).toBe(false);
    expect(leave()).toBe(false);
  });

  it("setSnapshot(d) sets the baseline to d, not to the form", () => {
    const { result, change } = mount();
    act(() => result.current.guard.setSnapshot({ ...START, title: "other" }));
    expect(result.current.guard.isDirty).toBe(true); // the form still says "a"
    change({ title: "other" });
    expect(result.current.guard.isDirty).toBe(false);
  });

  it("a change after a save is dirty again", () => {
    const { result, change } = mount();
    change({ title: "b" });
    act(() => result.current.guard.setSnapshot());
    expect(leave()).toBe(false);
    change({ title: "c" });
    expect(result.current.guard.isDirty).toBe(true);
    expect(leave()).toBe(true);
  });
});

describe("useLeaveGuard — patchSnapshot", () => {
  it("moves only its keys: a change the admin made stays dirty", () => {
    const { result, change } = mount();
    // The admin typed a title; the page also filled in `note` by itself.
    change({ title: "b", note: "filled" });
    act(() => result.current.guard.patchSnapshot({ note: "filled" }));
    expect(result.current.guard.isDirty).toBe(true); // the title is still the admin's change
    expect(leave()).toBe(true);
    // The baseline's title is still "a": putting it back makes the page clean.
    change({ title: "a" });
    expect(result.current.guard.isDirty).toBe(false);
  });

  it("a value the page filled in is not a change", () => {
    const { result } = mount();
    act(() => {
      result.current.setForm((f) => ({ ...f, rank: 9 }));
      result.current.guard.patchSnapshot({ rank: 9 });
    });
    expect(result.current.guard.isDirty).toBe(false);
    expect(leave()).toBe(false);
  });

  it("two patches in one tick both count, in any order", () => {
    const { result } = mount();
    act(() => {
      result.current.setForm((f) => ({ ...f, title: "b", note: "x" }));
      // Note first, title second: the baseline keeps the form's key order
      // (title, note, rank), so the two strings still match.
      result.current.guard.patchSnapshot({ note: "x" });
      result.current.guard.patchSnapshot({ title: "b" });
    });
    expect(result.current.guard.isDirty).toBe(false);
  });

  it("a patch does not undo an earlier setSnapshot", () => {
    const { result, change } = mount();
    change({ title: "b" });
    act(() => result.current.guard.setSnapshot());
    act(() => {
      result.current.setForm((f) => ({ ...f, rank: 2 }));
      result.current.guard.patchSnapshot({ rank: 2 });
    });
    expect(result.current.guard.isDirty).toBe(false);
  });

  it("a patch can be worked out from the baseline it moves (one entry of a list, say)", () => {
    const { result } = mount();
    act(() => {
      result.current.setForm((f) => ({ ...f, rank: f.rank + 5 }));
      // The page cannot see the baseline, only the hook can: it hands it over.
      result.current.guard.patchSnapshot((baseline) => ({ rank: baseline.rank + 5 }));
    });
    expect(result.current.guard.isDirty).toBe(false);
    // Only that key moved: the title is still what it was.
    act(() => result.current.setForm((f) => ({ ...f, title: "b" })));
    expect(result.current.guard.isDirty).toBe(true);
  });

  it("two worked-out patches in one tick build on each other", () => {
    const { result } = mount();
    act(() => {
      result.current.setForm((f) => ({ ...f, rank: f.rank + 2 }));
      result.current.guard.patchSnapshot((baseline) => ({ rank: baseline.rank + 1 }));
      result.current.guard.patchSnapshot((baseline) => ({ rank: baseline.rank + 1 }));
    });
    expect(result.current.guard.isDirty).toBe(false);
  });
});

describe("useLeaveGuard — leaving", () => {
  it("guardedNavigate goes straight away when clean", () => {
    const { result } = mount();
    act(() => result.current.guard.guardedNavigate("/next"));
    expect(nav.router.push).toHaveBeenCalledWith("/next");
    expect(result.current.guard.showModal).toBe(false);
  });

  it("guardedNavigate asks when dirty and does not go", () => {
    const { result, change } = mount();
    change({ title: "b" });
    act(() => result.current.guard.guardedNavigate("/next"));
    expect(nav.router.push).not.toHaveBeenCalled();
    expect(result.current.guard.showModal).toBe(true);
  });

  it("cancelLeave stays and closes the question", () => {
    const { result, change } = mount();
    change({ title: "b" });
    act(() => result.current.guard.guardedNavigate("/next"));
    act(() => result.current.guard.cancelLeave());
    expect(result.current.guard.showModal).toBe(false);
    expect(nav.router.push).not.toHaveBeenCalled();
    expect(result.current.guard.isDirty).toBe(true);
  });

  it("confirmLeave goes and the page is clean", () => {
    const { result, change } = mount();
    change({ title: "b" });
    act(() => result.current.guard.guardedNavigate("/next"));
    act(() => result.current.guard.confirmLeave());
    expect(nav.router.push).toHaveBeenCalledWith("/next");
    expect(result.current.guard.showModal).toBe(false);
    expect(result.current.guard.isDirty).toBe(false);
    expect(leave()).toBe(false);
  });

  it("pendingHref is where the admin was going while the question is open (for 'save, then go')", () => {
    const { result, change } = mount();
    expect(result.current.guard.pendingHref).toBeNull();
    change({ title: "b" });
    act(() => result.current.guard.guardedNavigate("/next"));
    expect(result.current.guard.pendingHref).toBe("/next");
    act(() => result.current.guard.cancelLeave());
    expect(result.current.guard.pendingHref).toBeNull();
    act(() => result.current.guard.guardedNavigate("/other"));
    act(() => result.current.guard.confirmLeave());
    expect(result.current.guard.pendingHref).toBeNull();
  });
});

describe("useLeaveGuard — what service-job and the PDF editor rely on", () => {
  it("setSnapshot changes identity with the data and not more often", () => {
    const { result, change } = mount();
    const first = result.current.guard.setSnapshot;
    // The baseline moving re-renders with the SAME data: same function.
    act(() => result.current.guard.patchSnapshot({ note: "z" }));
    expect(result.current.guard.setSnapshot).toBe(first);
    act(() => result.current.guard.setSnapshot());
    expect(result.current.guard.setSnapshot).toBe(first);
    // New data, new function.
    change({ title: "b" });
    expect(result.current.guard.setSnapshot).not.toBe(first);
  });

  it("a string as data works (the PDF editor watches a key string)", () => {
    const { result } = renderHook(() => {
      const [key, setKey] = useState("one");
      return { setKey, guard: useLeaveGuard(key) };
    });
    expect(result.current.guard.isDirty).toBe(false);
    act(() => result.current.setKey("two"));
    expect(result.current.guard.isDirty).toBe(true);
    act(() => result.current.guard.setSnapshot("two"));
    expect(result.current.guard.isDirty).toBe(false);
  });
});
