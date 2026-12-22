/**
 * AddBlockBar — the row of buttons that add a block to a content page: text, picture,
 * text with a picture, gallery, YouTube link, spec table. It adds nothing itself; each button
 * calls its handler and the page does the adding.
 */
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { describe, it, expect, vi, afterEach } from "vitest";

import AddBlockBar from "@/app/components/contentBlocks/AddBlockBar";

afterEach(() => {
  cleanup();
});

function bar(addingImage = false, beforeId?: string) {
  const handlers = {
    onAddText: vi.fn(),
    onAddImage: vi.fn(),
    onAddTextImage: vi.fn(),
    onAddGallery: vi.fn(),
    onAddYoutube: vi.fn(),
    onAddSpecTable: vi.fn(),
  };
  const view = render(<AddBlockBar addingImage={addingImage} beforeId={beforeId} {...handlers} />);
  return { ...handlers, ...view };
}

const HANDLERS = ["onAddText", "onAddImage", "onAddTextImage", "onAddGallery", "onAddYoutube", "onAddSpecTable"] as const;

const LABELS = [
  "📝 เพิ่มบล็อกข้อความ",
  "🖼️ เพิ่มรูปภาพ",
  "📝🖼️ เพิ่มข้อความและรูปภาพ",
  "🖼️🖼️ เพิ่มแกลลอรี่ (Gallery)",
  "▶️ เพิ่มลิงก์ YouTube",
  "📋 เพิ่มตารางสเปก",
];

describe("AddBlockBar", () => {
  it("is six buttons, in this order — the spec table last", () => {
    bar();
    const buttons = screen.getAllByRole("button");
    expect(buttons.map((b) => b.textContent)).toEqual(LABELS);
  });

  it("is one wrapping row of dashed buttons", () => {
    const { container } = bar();
    const row = container.firstElementChild as HTMLElement;
    expect(row.className).toBe("flex flex-wrap gap-3");
    for (const button of screen.getAllByRole("button")) {
      expect(button.className).toContain("border-dashed");
      expect(button.className).toContain("hover:border-orange-400");
    }
  });

  it.each([
    ["onAddText", LABELS[0]],
    ["onAddImage", LABELS[1]],
    ["onAddTextImage", LABELS[2]],
    ["onAddGallery", LABELS[3]],
    ["onAddYoutube", LABELS[4]],
    ["onAddSpecTable", LABELS[5]],
  ] as const)("%s is called once, with no place (undefined), by its own button only", (name, label) => {
    const h = bar();
    fireEvent.click(screen.getByRole("button", { name: label }));
    expect(h[name]).toHaveBeenCalledTimes(1);
    // The end of the page: undefined — never the click event the button was pressed with.
    expect(h[name]).toHaveBeenCalledWith(undefined);
    expect(h[name].mock.calls[0]).toHaveLength(1);
    for (const other of HANDLERS) {
      if (other !== name) expect(h[other]).not.toHaveBeenCalled();
    }
  });

  it.each([
    ["onAddText", LABELS[0]],
    ["onAddImage", LABELS[1]],
    ["onAddTextImage", LABELS[2]],
    ["onAddGallery", LABELS[3]],
    ["onAddYoutube", LABELS[4]],
    ["onAddSpecTable", LABELS[5]],
  ] as const)("with beforeId, %s is called once with that id (a string, not an event), by its own button only", (name, label) => {
    const h = bar(false, "b2");
    fireEvent.click(screen.getByRole("button", { name: label }));
    expect(h[name]).toHaveBeenCalledTimes(1);
    expect(h[name]).toHaveBeenCalledWith("b2");
    expect(typeof h[name].mock.calls[0][0]).toBe("string");
    for (const other of HANDLERS) {
      if (other !== name) expect(h[other]).not.toHaveBeenCalled();
    }
  });

  it("every button is a type=button (it may sit in a form)", () => {
    bar();
    for (const button of screen.getAllByRole("button")) expect(button.getAttribute("type")).toBe("button");
  });

  it("while a picture is uploading, its button shows the spinner and กำลังอัปโหลด..., and is off", () => {
    const h = bar(true);
    const busy = screen.getByRole("button", { name: "กำลังอัปโหลด..." }) as HTMLButtonElement;
    expect(busy.disabled).toBe(true);
    expect(busy.querySelector("svg.animate-spin")).not.toBeNull();
    expect(screen.queryByText("🖼️ เพิ่มรูปภาพ")).toBeNull();
    fireEvent.click(busy);
    expect(h.onAddImage).not.toHaveBeenCalled();
  });

  it("with beforeId too, the picture button spins and is off while a picture uploads", () => {
    const h = bar(true, "b2");
    const busy = screen.getByRole("button", { name: "กำลังอัปโหลด..." }) as HTMLButtonElement;
    expect(busy.disabled).toBe(true);
    expect(busy.querySelector("svg.animate-spin")).not.toBeNull();
    fireEvent.click(busy);
    expect(h.onAddImage).not.toHaveBeenCalled();
    // The others still go to the place they were asked for.
    fireEvent.click(screen.getByRole("button", { name: LABELS[0] }));
    expect(h.onAddText).toHaveBeenCalledWith("b2");
  });

  it("the other five stay on while a picture is uploading", () => {
    bar(true);
    for (const label of [LABELS[0], LABELS[2], LABELS[3], LABELS[4], LABELS[5]]) {
      expect((screen.getByRole("button", { name: label }) as HTMLButtonElement).disabled).toBe(false);
    }
  });

  it("when nothing is uploading, the picture button is on and has no spinner", () => {
    const { container } = bar(false);
    expect((screen.getByRole("button", { name: LABELS[1] }) as HTMLButtonElement).disabled).toBe(false);
    expect(container.querySelector(".animate-spin")).toBeNull();
  });
});
