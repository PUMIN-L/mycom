/**
 * EditorPreviewBanner — the orange box at the top of an editor's preview: it says this is a preview
 * (not saved yet) and has the button that goes back to the editors.
 */
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { describe, it, expect, vi, afterEach } from "vitest";

import EditorPreviewBanner from "@/app/components/contentBlocks/EditorPreviewBanner";
import { BACK_TO_EDIT_LABEL, EDIT_ICON, PREVIEW_ICON, PREVIEW_LABEL } from "@/app/components/contentBlocks/previewLabels";

afterEach(cleanup);

describe("previewLabels", () => {
  it("the words and icons of the two buttons, written as escapes (no invisible character in the source)", () => {
    expect(PREVIEW_LABEL).toBe("ดูตัวอย่าง");
    expect(BACK_TO_EDIT_LABEL).toBe("กลับไปแก้ไข");
    expect([...PREVIEW_ICON].map((c) => c.codePointAt(0))).toEqual([0x1f441]);
    expect([...EDIT_ICON].map((c) => c.codePointAt(0))).toEqual([0x270f, 0xfe0f]);
  });
});

describe("EditorPreviewBanner", () => {
  it("says it is a preview, how a customer will see it, and what is not done yet", () => {
    render(<EditorPreviewBanner note="ยังไม่ได้บันทึก" onBack={vi.fn()} />);
    const banner = screen.getByTestId("editor-preview-banner");
    expect(banner.textContent).toContain("ตัวอย่าง — หน้าตาแบบที่ลูกค้าจะเห็น ยังไม่ได้บันทึก");
    expect(banner.textContent?.startsWith(PREVIEW_ICON)).toBe(true);
  });

  it("the create page's note is its own", () => {
    render(<EditorPreviewBanner note="ยังไม่ได้เผยแพร่" onBack={vi.fn()} />);
    expect(screen.getByTestId("editor-preview-banner").textContent).toContain("ตัวอย่าง — หน้าตาแบบที่ลูกค้าจะเห็น ยังไม่ได้เผยแพร่");
  });

  it("an orange-tinted box", () => {
    render(<EditorPreviewBanner note="x" onBack={vi.fn()} />);
    const cls = screen.getByTestId("editor-preview-banner").className;
    expect(cls).toContain("bg-orange-50");
    expect(cls).toContain("border-orange-200");
  });

  it("a real button, กลับไปแก้ไข, type=button, that calls onBack once", () => {
    const onBack = vi.fn();
    render(<EditorPreviewBanner note="x" onBack={onBack} />);
    const back = screen.getByRole("button", { name: "กลับไปแก้ไข" });
    expect(back.tagName).toBe("BUTTON");
    expect(back.getAttribute("type")).toBe("button");
    expect(back.textContent).toContain(EDIT_ICON);
    fireEvent.click(back);
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("it has no role of its own: the save bar's role=status stays the only one on the page", () => {
    render(<EditorPreviewBanner note="x" onBack={vi.fn()} />);
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
