/**
 * /showcase/[id] in edit mode: the editors of the TEXT in a block (a `text` block
 * and a `text-image` block) get the content tools — the heading picker, the link
 * button, the cleaning of a paste. The title's editor does not (a title is a line
 * of text, and the product editors never had them).
 *
 * Also the room under the title in edit mode: the page is tighter under the
 * product badge, but the orange banner and the "add block" buttons must not touch
 * the header's title editor and product picker.
 */
import { screen, fireEvent, cleanup, configure } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

configure({ asyncUtilTimeout: 10_000 });
vi.setConfig({ testTimeout: 30_000 });

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/showcase/c1",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/app/context/AuthContext", () => ({
  useAuth: () => ({ isLoggedIn: true }),
}));
vi.mock("@/app/i18n/LanguageContext", () => ({
  useLanguage: () => ({ lang: "th", setLang: vi.fn() }),
  useT: () => (o: { th: string } | undefined) => o?.th ?? "",
}));
vi.mock("@/app/components/Navbar", () => ({ default: () => null }));
vi.mock("@/app/components/Footer", () => ({ default: () => null }));
// The editor (Quill) is not what is tested: an input that says whether it got the tools.
vi.mock("@/app/components/RichTextEditor", () => ({
  default: ({
    value,
    onChange,
    placeholder,
    contentTools,
  }: {
    value: string;
    onChange: (html: string) => void;
    placeholder?: string;
    contentTools?: boolean;
  }) => (
    <input
      data-testid={`rich:${placeholder}`}
      data-content-tools={contentTools ? "yes" : "no"}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  ),
}));

import { BLOCK_EDITOR, TITLE_EDITOR, enterEditMode, renderShowcaseEditor } from "../helpers/showcaseEditorPage";
import type { ContentBlock } from "@/app/lib/types";

const blocks = (): ContentBlock[] =>
  [
    { id: "t1", type: "text", content: "<h2>หนึ่ง</h2>", fontSize: "16" },
    { id: "i1", type: "image", imageUrl: "https://res.cloudinary.com/demo/image/upload/v1/mycom/a.jpg" },
    { id: "ti1", type: "text-image", imageUrl: "", content: "<p>สอง</p>", imagePosition: "right" },
    { id: "t2", type: "text", content: "<p>สาม</p>", fontSize: "16" },
  ] as ContentBlock[];

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("edit mode — which editors get the content tools", () => {
  it("every text editor of a block does, the title's does not", async () => {
    renderShowcaseEditor({ blocks: blocks() });
    await enterEditMode();

    const title = screen.getByTestId(TITLE_EDITOR);
    expect(title.getAttribute("data-content-tools")).toBe("no");

    const editors = screen.getAllByTestId(BLOCK_EDITOR);
    // a text block, a text-image block, a text block — the picture block has no text editor
    expect(editors).toHaveLength(3);
    for (const el of editors) expect(el.getAttribute("data-content-tools")).toBe("yes");
  });

  it("a text block and a text-image block added in the edit get them too", async () => {
    // one picture block to start from: the editor page waits for a block's buttons to be there
    renderShowcaseEditor({
      blocks: [{ id: "i1", type: "image", imageUrl: "https://res.cloudinary.com/demo/image/upload/v1/mycom/a.jpg" } as ContentBlock],
    });
    await enterEditMode();
    fireEvent.click(screen.getByText("📝 เพิ่มบล็อกข้อความ"));
    fireEvent.click(screen.getByText("📝🖼️ เพิ่มข้อความและรูปภาพ"));
    const editors = await screen.findAllByTestId(BLOCK_EDITOR);
    expect(editors).toHaveLength(2);
    for (const el of editors) expect(el.getAttribute("data-content-tools")).toBe("yes");
    expect(screen.getByTestId(TITLE_EDITOR).getAttribute("data-content-tools")).toBe("no");
  });
});

describe("edit mode — room between the header and the banner", () => {
  it("the blocks area starts lower than the view mode's, so the banner does not touch the title editor and the product picker", async () => {
    renderShowcaseEditor({ blocks: blocks() });
    const viewContainer = document.querySelector<HTMLElement>('[id^="block-"]')!.closest<HTMLElement>("div.max-w-4xl")!;
    expect(viewContainer.className).toMatch(/(?:^|\s)pt-3(?:\s|$)/);
    await enterEditMode();
    const editContainer = document.querySelector<HTMLElement>('[id^="block-"]')!.closest<HTMLElement>("div.max-w-4xl")!;
    // The padding it always had: 24px (40px from sm) above the banner, on top of the
    // header's own bottom padding — and a `py-` pair, not a `pb-` (the save bar's room
    // comes through <html>, see ShowcaseEditorLeave.test.tsx).
    expect(editContainer.className).toMatch(/(?:^|\s)py-6(?:\s|$)/);
    expect(editContainer.className).toMatch(/(?:^|\s)sm:py-10(?:\s|$)/);
    expect(editContainer.className).not.toMatch(/(?:^|\s)pt-3(?:\s|$)/);
    expect(editContainer.className).not.toMatch(/\bpb-/);
  });
});

describe("the header's actions area — only a logged-in admin has one, and the admin's layout is as it was", () => {
  const rowOf = (inside: HTMLElement) => inside.closest<HTMLElement>("div.flex-1")!.parentElement!;

  it("while reading: the title column, then the buttons' area with the admin's buttons in it", async () => {
    renderShowcaseEditor({ blocks: blocks() });
    const edit = await screen.findByRole("button", { name: /แก้ไข$/ });
    const actions = edit.parentElement!;
    const row = actions.parentElement!;
    expect(row.children).toHaveLength(2);
    expect(row.lastElementChild).toBe(actions);
    expect(actions.className).toContain("flex items-center gap-2");
    expect(row.className).toMatch(/(?:^|\s)gap-4(?:\s|$)/);
  });

  it("while editing: the area is still there, empty (the buttons live in the bar at the foot), as before", async () => {
    renderShowcaseEditor({ blocks: blocks() });
    await enterEditMode();
    const row = rowOf(screen.getByTestId(TITLE_EDITOR));
    expect(row.children).toHaveLength(2);
    expect(row.lastElementChild!.childElementCount).toBe(0);
    expect(row.lastElementChild!.className).toContain("flex items-center gap-2");
  });
});
