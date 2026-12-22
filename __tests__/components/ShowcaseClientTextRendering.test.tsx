/**
 * Two related display bugs on the public showcase page, both only visible
 * once real (often pasted-from-Word) content is long enough to wrap or
 * multi-paragraph:
 *
 * 1. Content saved before normalizeNbsp existed can still hold literal
 *    U+00A0 characters. A browser never breaks a line at U+00A0, so a run of
 *    "words" joined only by nbsp reads as one unbreakable token and
 *    overflow-wrap:break-word (the only wrapping rule applied here) chops it
 *    mid-letter to avoid overflowing its column. Fixing this at save time
 *    (sanitizeHtml.test.ts) does nothing for rows saved before that landed —
 *    this file's block also normalizes at render time so already-published
 *    content is corrected immediately, without a data migration.
 *
 *    NOTE on how these tests check it: `container.innerHTML` re-serializes a
 *    U+00A0 text node back into the literal 6-character entity `&nbsp;` — so
 *    a regex for the raw codepoint against `.innerHTML` would pass whether or
 *    not the fix ran, catching nothing. `.textContent` returns the actual
 *    underlying characters, which is what these assertions check instead.
 *
 * 2. Quill emits one <p> per paragraph, and Tailwind's preflight resets EVERY
 *    element's margin to 0 — including <p> — the same reset that made
 *    "<ul>"/"<li>" need their own `[&_ul]:my-2`/`[&_li]:mb-1` rules in this
 *    same className. Paragraphs never got the equivalent rule, so distinct
 *    paragraphs rendered back to back with no visual gap between them, even
 *    though the admin's edit view (Quill's own CSS) showed one.
 */

import { render, cleanup } from "@testing-library/react";
import { describe, it, expect, vi, afterEach } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn() }),
  usePathname: () => "/showcase/c1",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/app/context/AuthContext", () => ({
  useAuth: () => ({ isLoggedIn: false }),
}));
vi.mock("@/app/i18n/LanguageContext", () => ({
  useLanguage: () => ({ lang: "th", setLang: vi.fn() }),
  useT: () => (o: { th: string } | undefined) => o?.th ?? "",
}));
vi.mock("@/app/components/Navbar", () => ({ default: () => null }));
vi.mock("@/app/components/Footer", () => ({ default: () => null }));

import ShowcaseClient from "@/app/showcase/[id]/ShowcaseClient";
import type { ProductItem } from "@/app/showcase/[id]/ShowcaseClient";
import type { ContentBlock } from "@/app/lib/types";

const NBSP = " ";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderView(
  blocks: ContentBlock[],
  title = "หัวข้อทดสอบ",
  productId: string | null = null,
  products: ProductItem[] = []
) {
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, json: async () => ({}) }) as unknown as Response));
  return render(
    <ShowcaseClient
      initialContent={{
        id: "c1",
        title,
        blocks,
        createdAt: "2026-09-01",
        productId,
      }}
      initialAllContents={[]}
      initialProducts={products}
      initialCategories={[]}
      companyInfo={{ email: "x@y.z", phone: "0", address: "ที่อยู่" }}
      maintenanceOn={false}
      adminView={false}
    />
  );
}

describe("ShowcaseClient — public view rendering of text blocks", () => {
  it("strips non-breaking spaces from already-saved content before it reaches the DOM", () => {
    const blocks: ContentBlock[] = [
      {
        id: "b1",
        type: "text",
        content: `<p>Your${NBSP}Workplace${NBSP}uses${NBSP}RS232</p>`,
        fontSize: "16",
      } as ContentBlock,
    ];
    const { container } = renderView(blocks);
    expect(container.textContent).not.toContain(NBSP);
    expect(container.textContent).toContain("Your Workplace uses RS232");
  });

  it("strips non-breaking spaces in a text-image block too", () => {
    const blocks: ContentBlock[] = [
      {
        id: "b1",
        type: "text-image",
        content: `<p>competitive${NBSP}performance</p>`,
        fontSize: "16",
        imageUrl: "",
      } as ContentBlock,
    ];
    const { container } = renderView(blocks);
    expect(container.textContent).not.toContain(NBSP);
    expect(container.textContent).toContain("competitive performance");
  });

  // Shown as the editor showed it (the `rich-text` class, globals.css): each
  // paragraph its own line with no gap the editor never had — it used to get
  // a 12px bottom margin — and runs of spaces kept.
  it("renders each paragraph as its own line, the way the editor laid it out", () => {
    const blocks: ContentBlock[] = [
      {
        id: "b1",
        type: "text",
        content: "<p>Paragraph one.</p><p><br></p><p>Paragraph   two.</p>",
        fontSize: "16",
      } as ContentBlock,
    ];
    const { container } = renderView(blocks);
    // The block, not the title (which is rich text too).
    const html = Array.from(container.querySelectorAll(".rich-text")).find((el) =>
      el.textContent?.includes("Paragraph one.")
    );
    expect(html).toBeDefined();
    expect(html!.className).not.toContain("[&_p]:mb-3");
    const paragraphs = html!.querySelectorAll("p");
    expect(paragraphs).toHaveLength(3); // the empty line too
    expect(paragraphs[2].textContent).toBe("Paragraph   two.");
  });
});

describe("ShowcaseClient — the content title", () => {
  // It used to be one truncated line, its paragraphs run together.
  it("shows every line of the title, centring and spaces as typed", () => {
    const { container } = renderView(
      [],
      '<p class="ql-align-center">เครื่องชั่ง&nbsp;&nbsp;รุ่นใหม่</p><p class="ql-align-center">ปี 2026</p>'
    );
    const h1 = container.querySelector("h1") as HTMLElement;
    expect(h1.className).toContain("rich-text");
    expect(h1.className).not.toContain("truncate");
    const lines = h1.querySelectorAll("p");
    expect(lines).toHaveLength(2);
    expect(lines[0].textContent).toBe("เครื่องชั่ง  รุ่นใหม่");
    expect(lines[0].className).toBe("ql-align-center");
  });
});

describe("ShowcaseClient — the linked product's badge", () => {
  // No product behind the id (deleted): the id is shown as text, never markup.
  it("shows an id with no product as text", () => {
    const id = '<img src=x onerror="alert(1)">';
    const { container } = renderView([], "หัวข้อ", id);
    expect(container.querySelector("img[src='x']")).toBeNull();
    expect(container.textContent).toContain(id);
  });
});

// The text of a block is shown with `rich-text content-body`: `content-body`
// (globals.css) makes the headings pasted from a supplier's site look like
// headings, and `collapseBlankLines` shows a run of empty lines as one. Only the
// text of text / text-image blocks — not the title, not the product badge.
describe("ShowcaseClient — the text of a content block", () => {
  const BLANKS = "<p><br></p><p><br></p><p></p><p>&nbsp;</p>";
  const textBlock = (content: string): ContentBlock => ({ id: "b1", type: "text", content, fontSize: "16" }) as ContentBlock;
  const textImageBlock = (content: string): ContentBlock =>
    ({ id: "b2", type: "text-image", content, fontSize: "16", imageUrl: "" }) as ContentBlock;
  const bodyOf = (container: HTMLElement, text: string) =>
    Array.from(container.querySelectorAll<HTMLElement>(".content-body")).find((el) => el.textContent?.includes(text));

  it("a text block shows a run of empty lines as one", () => {
    const { container } = renderView([textBlock(`<p>Before</p>${BLANKS}<p>After</p>`)]);
    const body = bodyOf(container, "Before")!;
    expect(body.innerHTML).toBe("<p>Before</p><p><br></p><p>After</p>");
    expect(body.querySelectorAll("p")).toHaveLength(3);
  });

  it("a text-image block shows a run of empty lines as one", () => {
    const { container } = renderView([textImageBlock(`<p>Left</p>${BLANKS}${BLANKS}<p>Right</p>`)]);
    const body = bodyOf(container, "Left")!;
    expect(body.innerHTML).toBe("<p>Left</p><p><br></p><p>Right</p>");
  });

  it("empty lines at the start and the end of a block are not shown", () => {
    const { container } = renderView([textBlock(`<p><br></p><p><br></p><p>Only</p><p><br></p>`)]);
    expect(bodyOf(container, "Only")!.innerHTML).toBe("<p>Only</p>");
  });

  it("a single empty line between two paragraphs stays, and so does text in order", () => {
    const { container } = renderView([textBlock("<p>One</p><p><br></p><p>Two</p>")]);
    expect(bodyOf(container, "One")!.innerHTML).toBe("<p>One</p><p><br></p><p>Two</p>");
  });

  it("headings stay headings: the page does not turn them into paragraphs", () => {
    const { container } = renderView([textBlock("<h2>Advantages</h2><p>Fast</p><h3>Technical Parameter</h3><p>Model X</p>")]);
    const body = bodyOf(container, "Advantages")!;
    expect(body.querySelector("h2")?.textContent).toBe("Advantages");
    expect(body.querySelector("h3")?.textContent).toBe("Technical Parameter");
  });

  it("`content-body` is on the text of both kinds of block, beside `rich-text`", () => {
    const { container } = renderView([textBlock("<p>Plain block</p>"), textImageBlock("<p>Picture block</p>")]);
    const plain = bodyOf(container, "Plain block")!;
    const withPicture = bodyOf(container, "Picture block")!;
    for (const el of [plain, withPicture]) {
      expect(el.classList.contains("rich-text")).toBe(true);
      expect(el.classList.contains("content-body")).toBe(true);
    }
    expect(container.querySelectorAll(".content-body")).toHaveLength(2);
  });

  it("the title and the product badge do NOT get it", () => {
    const products: ProductItem[] = [{ id: "p1", categoryId: 1, title_th: "เครื่องชั่ง A", title_en: "Scale A", title_zh: "" }];
    const { container } = renderView([textBlock("<p>Body text</p>")], "<p>ชื่อเรื่อง</p>", "p1", products);
    const h1 = container.querySelector("h1")!;
    expect(h1.classList.contains("rich-text")).toBe(true);
    expect(h1.classList.contains("content-body")).toBe(false);
    const badge = Array.from(container.querySelectorAll<HTMLElement>(".rich-text")).find((el) =>
      el.textContent?.includes("เครื่องชั่ง A")
    )!;
    expect(badge).toBeDefined();
    expect(badge.classList.contains("content-body")).toBe(false);
    // …and no ancestor of either carries it either, or the rule would reach them
    expect(h1.closest(".content-body")).toBeNull();
    expect(badge.closest(".content-body")).toBeNull();
    // the one `content-body` on the page is the block's own
    expect(container.querySelectorAll(".content-body")).toHaveLength(1);
  });

  it("the title keeps every empty line it was typed with (the rule is for blocks)", () => {
    const { container } = renderView([], "<p>Line 1</p><p><br></p><p><br></p><p>Line 2</p>");
    expect(container.querySelector("h1")!.querySelectorAll("p")).toHaveLength(4);
  });

  it("an image block and a gallery have no text to give it to", () => {
    const { container } = renderView([{ id: "i1", type: "image", imageUrl: "" } as ContentBlock]);
    expect(container.querySelector(".content-body")).toBeNull();
  });
});

// About 40px between the product badge and the first block on a 1440px screen,
// about 32px on a phone: the header's bottom padding + the blocks container's top
// padding + the first block's own py-2. It was 64px / 96px.
describe("ShowcaseClient — the space under the title", () => {
  /** Tailwind spacing steps to px (1 step = 4px): "pb-3" → 12. Only the form the page uses. */
  const px = (classes: string, prefix: "pb" | "pt", at: "base" | "sm") => {
    const wanted = at === "sm" ? new RegExp(`(?:^|\\s)sm:${prefix}-(\\d+)(?:\\s|$)`) : new RegExp(`(?:^|\\s)${prefix}-(\\d+)(?:\\s|$)`);
    const m = wanted.exec(classes);
    if (!m) throw new Error(`no ${at === "sm" ? "sm:" : ""}${prefix}-N in "${classes}"`);
    return Number(m[1]) * 4;
  };

  function containers() {
    const { container } = renderView([{ id: "b1", type: "text", content: "<p>x</p>", fontSize: "16" } as ContentBlock], "หัวข้อ", "p1", [
      { id: "p1", categoryId: 1, title_th: "สินค้า", title_en: "Product", title_zh: "" },
    ]);
    const header = container.querySelector("h1")!.closest<HTMLElement>("div.max-w-4xl")!;
    const blocks = container.querySelector<HTMLElement>('[id^="block-"]')!.closest<HTMLElement>("div.max-w-4xl")!;
    const firstBlock = container.querySelector<HTMLElement>('[id^="block-"]')!;
    return { header, blocks, firstBlock };
  }

  it("is 32px on a phone and 40px from the sm breakpoint up", () => {
    const { header, blocks, firstBlock } = containers();
    expect(firstBlock.className).toMatch(/(?:^|\s)py-2(?:\s|$)/); // 8px above the first block
    const gap = (at: "base" | "sm") => px(header.className, "pb", at) + px(blocks.className, "pt", at) + 8;
    expect(gap("base")).toBe(32);
    expect(gap("sm")).toBe(40);
  });

  // The header's row is a flex column on a phone with `gap-4`: a second child in it,
  // even an empty one, puts 16px between the badge and the end of the header, and
  // the gap was 48px, not 32. The buttons only a logged-in admin sees used to be
  // there as an empty <div> for a visitor.
  it("for a visitor the header's row holds only the title column: no empty actions <div> adds a gap-4 under the badge", () => {
    const { container } = renderView([{ id: "b1", type: "text", content: "<p>x</p>", fontSize: "16" } as ContentBlock], "หัวข้อ", "p1", [
      { id: "p1", categoryId: 1, title_th: "สินค้า", title_en: "Product", title_zh: "" },
    ]);
    const titleColumn = container.querySelector("h1")!.closest<HTMLElement>("div.flex-1")!;
    const row = titleColumn.parentElement!;
    expect(row.className).toMatch(/(?:^|\s)flex-col(?:\s|$)/);
    expect(row.className).toMatch(/(?:^|\s)gap-4(?:\s|$)/);
    expect(row.children).toHaveLength(1);
    expect(row.lastElementChild).toBe(titleColumn);
    // and the badge is the last thing in the title column: nothing of the page's own sits under it
    expect(titleColumn.lastElementChild!.textContent).toContain("สินค้า");
  });

  it("keeps the column widths and the side paddings", () => {
    const { header, blocks } = containers();
    for (const el of [header, blocks]) {
      expect(el.className).toContain("max-w-4xl lg:max-w-5xl xl:max-w-6xl 2xl:max-w-7xl mx-auto");
      expect(el.className).toContain("px-6 sm:px-10 lg:px-16");
    }
  });

  it("leaves the room above the title and below the last block as it was", () => {
    const { header, blocks } = containers();
    expect(header.className).toMatch(/(?:^|\s)pt-8(?:\s|$)/);
    expect(header.className).toMatch(/(?:^|\s)sm:pt-12(?:\s|$)/);
    expect(blocks.className).toMatch(/(?:^|\s)pb-6(?:\s|$)/);
    expect(blocks.className).toMatch(/(?:^|\s)sm:pb-10(?:\s|$)/);
  });
});
