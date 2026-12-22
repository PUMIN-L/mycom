/**
 * BlockStartPanel — what an editor shows while its page has no block yet: six large
 * buttons that say what each kind of block is for, in place of the old row of small
 * buttons over "ไม่มีบล็อกใดแล้ว". It adds nothing itself: each button calls the same
 * handler the AddBlockBar's does, and the picture button shows the same spinner.
 */
import { render, screen, fireEvent, cleanup, within } from "@testing-library/react";
import { describe, it, expect, vi, afterEach } from "vitest";

import BlockStartPanel from "@/app/components/contentBlocks/BlockStartPanel";
import AddBlockBar from "@/app/components/contentBlocks/AddBlockBar";

afterEach(() => {
  cleanup();
});

function handlers() {
  return {
    onAddText: vi.fn(),
    onAddImage: vi.fn(),
    onAddTextImage: vi.fn(),
    onAddGallery: vi.fn(),
    onAddYoutube: vi.fn(),
    onAddSpecTable: vi.fn(),
  };
}

function panel(addingImage = false) {
  const h = handlers();
  const view = render(<BlockStartPanel addingImage={addingImage} {...h} />);
  return { ...h, ...view };
}

/** [the handler it calls, the name (as in AddBlockBar), its one line] */
const KINDS = [
  ["onAddText", "เพิ่มบล็อกข้อความ", "ย่อหน้า หัวข้อ รายการ และลิงก์"],
  ["onAddImage", "เพิ่มรูปภาพ", "รูปเดียว เต็มความกว้างหรือย่อได้"],
  ["onAddTextImage", "เพิ่มข้อความและรูปภาพ", "ข้อความคู่กับรูป ไว้ซ้ายหรือขวา"],
  ["onAddGallery", "เพิ่มแกลลอรี่ (Gallery)", "หลายรูปในกรอบเดียว สูงสุด 10 รูป"],
  ["onAddYoutube", "เพิ่มลิงก์ YouTube", "วิดีโอจากลิงก์ YouTube"],
  ["onAddSpecTable", "เพิ่มตารางสเปก", "หัวข้อกับค่า 2 ช่อง วางจาก Excel ได้"],
] as const;

describe("BlockStartPanel — what it says", () => {
  it("has the heading เริ่มจากเลือกบล็อกแรก", () => {
    panel();
    expect(screen.getByRole("heading", { name: "เริ่มจากเลือกบล็อกแรก" })).toBeInTheDocument();
  });

  it("is six buttons, in the order of the add bar", () => {
    panel();
    expect(screen.getAllByRole("button")).toHaveLength(6);
  });

  it.each(KINDS)("%s: its name and its one line", (_handler, name, line) => {
    panel();
    const button = screen.getByRole("button", { name: new RegExp(name.replace(/[()]/g, "\\$&")) });
    expect(within(button).getByText(name)).toBeInTheDocument();
    expect(within(button).getByText(line)).toBeInTheDocument();
  });

  it("every button has its icon", () => {
    panel();
    const icons = screen.getAllByRole("button").map((b) => b.querySelector("[aria-hidden='true']")?.textContent);
    expect(icons).toEqual(["📝", "🖼️", "📝🖼️", "🖼️🖼️", "▶️", "📋"]);
  });

  it("the names are the AddBlockBar's own: the same words, so the two cannot drift", () => {
    const bar = render(<AddBlockBar addingImage={false} {...handlers()} />);
    const barLabels = screen.getAllByRole("button").map((b) => b.textContent ?? "");
    bar.unmount();
    panel();
    const panelButtons = screen.getAllByRole("button");
    expect(panelButtons).toHaveLength(barLabels.length);
    panelButtons.forEach((button, i) => {
      // "📝 เพิ่มบล็อกข้อความ" on the bar → "เพิ่มบล็อกข้อความ" in the panel.
      const name = barLabels[i].slice(barLabels[i].indexOf(" ") + 1);
      expect(button.textContent).toContain(name);
    });
  });
});

describe("BlockStartPanel — the buttons", () => {
  it.each(KINDS)("%s is called once, with nothing, by its own button only", (handler, name) => {
    const h = panel();
    fireEvent.click(screen.getByRole("button", { name: new RegExp(name.replace(/[()]/g, "\\$&")) }));
    expect(h[handler]).toHaveBeenCalledTimes(1);
    expect(h[handler]).toHaveBeenCalledWith();
    for (const other of KINDS.map((k) => k[0])) {
      if (other !== handler) expect(h[other]).not.toHaveBeenCalled();
    }
  });

  it.each(KINDS)("%s gets no place at all: the first block goes where the page puts it (the end)", (handler, name) => {
    const h = panel();
    fireEvent.click(screen.getByRole("button", { name: new RegExp(name.replace(/[()]/g, "\\$&")) }));
    // Neither an id nor the click event: the page's add handlers take an optional "before which block".
    expect(h[handler].mock.calls[0][0]).toBeUndefined();
    expect(h[handler].mock.calls[0]).toHaveLength(0);
  });

  it("is a grid: one column on a phone, two from sm, three from lg", () => {
    panel();
    const grid = screen.getAllByRole("button")[0].parentElement as HTMLElement;
    expect(grid.className).toMatch(/(?:^|\s)grid(?:\s|$)/);
    expect(grid.className).toMatch(/(?:^|\s)grid-cols-1(?:\s|$)/);
    expect(grid.className).toMatch(/(?:^|\s)sm:grid-cols-2(?:\s|$)/);
    expect(grid.className).toMatch(/(?:^|\s)lg:grid-cols-3(?:\s|$)/);
  });

  it("the buttons are not submit buttons (the panel may sit in a form)", () => {
    panel();
    for (const b of screen.getAllByRole("button")) expect(b.getAttribute("type")).toBe("button");
  });
});

describe("BlockStartPanel — while a picture uploads", () => {
  it("the picture button shows the spinner and กำลังอัปโหลด..., and is off", () => {
    const h = panel(true);
    const busy = screen.getByRole("button", { name: "กำลังอัปโหลด..." }) as HTMLButtonElement;
    expect(busy.disabled).toBe(true);
    expect(busy.querySelector("svg.animate-spin")).not.toBeNull();
    expect(screen.queryByText("เพิ่มรูปภาพ")).toBeNull();
    fireEvent.click(busy);
    expect(h.onAddImage).not.toHaveBeenCalled();
  });

  it("the other five stay on", () => {
    panel(true);
    const buttons = screen.getAllByRole("button") as HTMLButtonElement[];
    expect(buttons.filter((b) => b.disabled)).toHaveLength(1);
  });

  it("when nothing is uploading, no button is off and nothing spins", () => {
    const { container } = panel(false);
    for (const b of screen.getAllByRole("button") as HTMLButtonElement[]) expect(b.disabled).toBe(false);
    expect(container.querySelector(".animate-spin")).toBeNull();
  });
});
