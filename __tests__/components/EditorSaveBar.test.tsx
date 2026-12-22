/**
 * EditorSaveBar — the bar fixed to the bottom of the screen on the two content
 * editors (/showcase/[id] in edit mode, /create-content): what state the page is
 * in, and the buttons that save or leave.
 */
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { describe, it, expect, vi, afterEach } from "vitest";

import EditorSaveBar, { EDITOR_SAVE_BAR_ATTRIBUTE, EDITOR_SAVE_BAR_HEIGHT_VARIABLE } from "@/app/components/EditorSaveBar";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  delete (HTMLElement.prototype as { offsetHeight?: number }).offsetHeight;
});

const status = () => screen.getByRole("status");
const save = () => screen.getByRole("button", { name: /^(บันทึก|กำลังบันทึก\.\.\.|เผยแพร่เนื้อหา|กำลังอัปโหลด\.\.\.)$/ }) as HTMLButtonElement;

function bar(props: Partial<React.ComponentProps<typeof EditorSaveBar>> = {}) {
  const onSave = vi.fn();
  const onCancel = vi.fn();
  render(<EditorSaveBar dirty={false} onSave={onSave} saveLabel="บันทึก" onCancel={onCancel} {...props} />);
  return { onSave, onCancel };
}

describe("EditorSaveBar — the state on the left", () => {
  it("clean: ยังไม่มีการแก้ไข, and no amber dot", () => {
    bar();
    expect(status().textContent).toBe("ยังไม่มีการแก้ไข");
    expect(document.querySelector(".bg-amber-500")).toBeNull();
  });

  it("dirty: an amber dot and มีการแก้ไขที่ยังไม่ได้บันทึก", () => {
    bar({ dirty: true });
    expect(status().textContent).toBe("มีการแก้ไขที่ยังไม่ได้บันทึก");
    expect(document.querySelector(".bg-amber-500")).not.toBeNull();
  });

  it("uploading: กำลังอัปโหลดรูป… — even when the page is also dirty", () => {
    bar({ dirty: true, uploading: true });
    expect(status().textContent).toBe("กำลังอัปโหลดรูป…");
    expect(document.querySelector(".bg-amber-500")).toBeNull();
  });

  it("the state is announced politely to a screen reader", () => {
    bar();
    expect(status().getAttribute("aria-live")).toBe("polite");
  });
});

describe("EditorSaveBar — the buttons on the right", () => {
  it("a secondary and the primary, both real buttons", () => {
    const { onSave, onCancel } = bar();
    const cancel = screen.getByRole("button", { name: "ยกเลิก" });
    expect(cancel.tagName).toBe("BUTTON");
    expect(save().tagName).toBe("BUTTON");
    expect(save().getAttribute("type")).toBe("button");
    fireEvent.click(cancel);
    fireEvent.click(save());
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it("the primary is orange", () => {
    bar();
    expect(save().className).toContain("bg-orange-500");
  });

  it("no cancel callback: no cancel button (the create page)", () => {
    bar({ onCancel: undefined, saveLabel: "เผยแพร่เนื้อหา" });
    expect(screen.queryByRole("button", { name: "ยกเลิก" })).toBeNull();
    expect(screen.getAllByRole("button")).toHaveLength(1);
    expect(save().textContent).toBe("เผยแพร่เนื้อหา");
  });

  it("a cancel label of its own", () => {
    bar({ cancelLabel: "ปิด" });
    expect(screen.getByRole("button", { name: "ปิด" })).toBeInTheDocument();
  });

  it("saving: กำลังบันทึก... with a spinner, the primary and the cancel are off", () => {
    const { onSave, onCancel } = bar({ dirty: true, saving: true });
    expect(save().textContent).toBe("กำลังบันทึก...");
    expect(save().querySelector("svg.animate-spin")).not.toBeNull();
    expect(save().disabled).toBe(true);
    expect((screen.getByRole("button", { name: "ยกเลิก" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(save());
    fireEvent.click(screen.getByRole("button", { name: "ยกเลิก" }));
    expect(onSave).not.toHaveBeenCalled();
    expect(onCancel).not.toHaveBeenCalled();
  });

  it("uploading: the primary is off but keeps its words; the cancel stays on", () => {
    const { onSave } = bar({ dirty: true, uploading: true });
    expect(save().textContent).toBe("บันทึก");
    expect(save().disabled).toBe(true);
    expect((screen.getByRole("button", { name: "ยกเลิก" }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(save());
    expect(onSave).not.toHaveBeenCalled();
  });

  it("uploading, with words of its own for the primary (the create page: กำลังอัปโหลด...)", () => {
    bar({ onCancel: undefined, saveLabel: "เผยแพร่เนื้อหา", uploadingSaveLabel: "กำลังอัปโหลด...", uploading: true });
    expect(save().textContent).toBe("กำลังอัปโหลด...");
    expect(save().disabled).toBe(true);
  });

  it("saving wins over uploading for the primary's words", () => {
    bar({ onCancel: undefined, saveLabel: "เผยแพร่เนื้อหา", uploadingSaveLabel: "กำลังอัปโหลด...", uploading: true, saving: true });
    expect(save().textContent).toBe("กำลังบันทึก...");
  });

  it("idle: the primary is on, even when the page is clean", () => {
    bar();
    expect(save().disabled).toBe(false);
  });
});

describe("EditorSaveBar — where it sits", () => {
  const root = () => status().closest("div.fixed") as HTMLElement;

  it("fixed to the bottom, full width, white, a top border and a shadow", () => {
    bar();
    const cls = root().className;
    for (const token of ["fixed", "bottom-0", "inset-x-0", "bg-white", "border-t", "shadow-"]) {
      expect(cls).toContain(token);
    }
  });

  it("under every dialog (ErrorModal z-50, ConfirmDialog z-[100], the leave dialog z-[9999]) and the dropdown panel", () => {
    bar();
    const z = Number(/\bz-(\d+)\b/.exec(root().className)?.[1]);
    expect(z).toBeGreaterThan(0);
    expect(z).toBeLessThan(50);
  });

  it("its content is centred in the width the page gives it", () => {
    bar({ containerClassName: "max-w-5xl px-6" });
    const inner = status().closest("div.mx-auto") as HTMLElement;
    expect(inner.className).toContain("max-w-5xl");
    expect(inner.className).toContain("px-6");
  });
});

describe("EditorSaveBar — room for it at the foot of the document", () => {
  // The bar is fixed, so it takes no space of its own. The page cannot leave that room
  // (the layout's "back to top" button and the site footer come AFTER the page), so
  // while a bar is mounted it tells the document, through <html>: the CSS in
  // globals.css pads <body> by the bar's height and lifts the admin bell above it.
  const html = document.documentElement;
  const marker = () => html.getAttribute(EDITOR_SAVE_BAR_ATTRIBUTE);
  const height = () => html.style.getPropertyValue(EDITOR_SAVE_BAR_HEIGHT_VARIABLE);

  /** jsdom has no layout: give the bar a height to measure. */
  function barHeight(px: number) {
    Object.defineProperty(HTMLElement.prototype, "offsetHeight", { configurable: true, get: () => px });
  }
  function resizeObserverStub() {
    const callbacks: Array<() => void> = [];
    const disconnected = vi.fn();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(cb: () => void) {
          callbacks.push(cb);
        }
        observe() {}
        disconnect() {
          disconnected();
        }
      }
    );
    return { fire: () => callbacks.forEach((cb) => cb()), disconnected };
  }

  it("marks <html> while the bar is on the page, and only then", () => {
    expect(marker()).toBeNull();
    const view = render(<EditorSaveBar dirty={false} onSave={vi.fn()} saveLabel="บันทึก" />);
    expect(marker()).not.toBeNull();
    view.unmount();
    expect(marker()).toBeNull();
  });

  it("counts the bars: two at once, and one leaving does not clear the mark", () => {
    const a = render(<EditorSaveBar dirty={false} onSave={vi.fn()} saveLabel="บันทึก" />);
    const b = render(<EditorSaveBar dirty={false} onSave={vi.fn()} saveLabel="บันทึก" />);
    expect(marker()).toBe("2");
    a.unmount();
    expect(marker()).toBe("1");
    b.unmount();
    expect(marker()).toBeNull();
  });

  it("a remount (the page redrawing the bar) leaves the mark on", () => {
    const first = render(<EditorSaveBar dirty={false} onSave={vi.fn()} saveLabel="บันทึก" />);
    first.unmount();
    const second = render(<EditorSaveBar dirty={false} onSave={vi.fn()} saveLabel="บันทึก" />);
    expect(marker()).toBe("1");
    second.unmount();
    expect(marker()).toBeNull();
  });

  it("publishes the bar's own height, measured, for the CSS to use", () => {
    barHeight(72);
    const view = render(<EditorSaveBar dirty={false} onSave={vi.fn()} saveLabel="บันทึก" />);
    expect(height()).toBe("72px");
    view.unmount();
    expect(height()).toBe("");
  });

  it("follows the bar when it changes height (a narrow screen wrapping its buttons)", () => {
    barHeight(72);
    const observer = resizeObserverStub();
    const view = render(<EditorSaveBar dirty={false} onSave={vi.fn()} saveLabel="บันทึก" />);
    barHeight(116);
    observer.fire();
    expect(height()).toBe("116px");
    view.unmount();
    expect(observer.disconnected).toHaveBeenCalled();
  });

  it("a bar with no height yet (no layout) publishes nothing: the CSS has its own fallback", () => {
    const view = render(<EditorSaveBar dirty={false} onSave={vi.fn()} saveLabel="บันทึก" />);
    expect(height()).toBe("");
    view.unmount();
  });
});
