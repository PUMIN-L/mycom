/**
 * addBlockButtons — the ONE list of the ways to add a block (the add bar, the start panel and every
 * "+ เพิ่มตรงนี้" row read it) and the type label in each block's header.
 */
import { describe, it, expect } from "vitest";

import { ADD_BLOCK_BUTTONS, BLOCK_TYPE_LABELS } from "@/app/components/contentBlocks/addBlockButtons";

describe("ADD_BLOCK_BUTTONS", () => {
  it("is six buttons, the spec table LAST", () => {
    expect(ADD_BLOCK_BUTTONS.map((b) => b.handler)).toEqual([
      "onAddText",
      "onAddImage",
      "onAddTextImage",
      "onAddGallery",
      "onAddYoutube",
      "onAddSpecTable",
    ]);
    expect(ADD_BLOCK_BUTTONS).toHaveLength(6);
  });

  it("the spec table button: its icon, name and one line", () => {
    const last = ADD_BLOCK_BUTTONS[ADD_BLOCK_BUTTONS.length - 1];
    expect(last).toEqual({
      handler: "onAddSpecTable",
      icon: "📋",
      name: "เพิ่มตารางสเปก",
      hint: "หัวข้อกับค่า 2 ช่อง วางจาก Excel ได้",
    });
    expect(last.uploads).toBeUndefined();
  });

  it("only the picture button uploads", () => {
    expect(ADD_BLOCK_BUTTONS.filter((b) => b.uploads).map((b) => b.handler)).toEqual(["onAddImage"]);
  });

  it("every icon and every name is its own (the buttons cannot be told apart otherwise)", () => {
    expect(new Set(ADD_BLOCK_BUTTONS.map((b) => b.icon)).size).toBe(ADD_BLOCK_BUTTONS.length);
    expect(new Set(ADD_BLOCK_BUTTONS.map((b) => b.name)).size).toBe(ADD_BLOCK_BUTTONS.length);
  });

  it("the icon of the spec table is the clipboard, with no variation selector in it", () => {
    expect(ADD_BLOCK_BUTTONS[5].icon).toBe("\u{1F4CB}");
    expect(ADD_BLOCK_BUTTONS[5].icon).not.toMatch(/[\uFE0E\uFE0F]/);
  });
});

describe("BLOCK_TYPE_LABELS", () => {
  it("names the spec table with the add button's own icon", () => {
    expect(BLOCK_TYPE_LABELS["spec-table"]).toEqual({ icon: "📋", name: "ตารางสเปก" });
    expect(BLOCK_TYPE_LABELS["spec-table"].icon).toBe(ADD_BLOCK_BUTTONS[5].icon);
  });

  it("has a label for every kind of block", () => {
    expect(Object.keys(BLOCK_TYPE_LABELS).sort()).toEqual(["gallery", "image", "spec-table", "text", "text-image", "youtube"]);
  });
});
