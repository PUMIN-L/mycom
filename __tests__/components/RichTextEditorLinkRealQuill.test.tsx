/**
 * The link button of the content editors, with the REAL Quill in jsdom:
 *
 *  1. The box that opens under the selected text is kept inside the editor's own
 *     frame (Quill's `bounds`). The frame clips what sticks out of it
 *     (`overflow-hidden`), and Quill only kept the box inside the page's <body>, so
 *     on the first line of a block its left edge was cut off ("ใส่ลิงก์:" showed
 *     as "ลิงก์:").
 *  2. The box opens EMPTY. Quill filled it with the selected TEXT, and saving that
 *     unchanged made a link to a page that does not exist ("บล็อกแรก ข้อความ"). It
 *     is filled only when the selected text is itself a web or email address.
 *  3. What is typed gets its missing scheme: "www.example.com" is saved as
 *     https://www.example.com, not as a link relative to the page.
 *
 * jsdom has no layout, so the rectangles Quill measures are stubbed where a test
 * needs them (Range's for the caret, Element's for the tooltip).
 */
import { useState } from "react";
import { render, waitFor, cleanup, act, fireEvent } from "@testing-library/react";
import { describe, it, expect, afterEach, beforeEach, beforeAll, vi } from "vitest";
import { Quill } from "react-quill-new";

import RichTextEditor from "@/app/components/RichTextEditor";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

beforeAll(() => {
  const rect = { x: 0, y: 0, width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0, toJSON: () => ({}) } as DOMRect;
  Range.prototype.getBoundingClientRect = () => rect;
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
});

let seen: Array<[string, string | undefined]>;
beforeEach(() => {
  seen = [];
});

/** The tooltip as the snow theme builds it: the part of it these tests touch. */
interface Tooltip {
  root: HTMLElement;
  textbox: HTMLInputElement;
  boundsContainer: Element;
  position: (reference: { left: number; right: number; top: number; bottom: number; width: number; height: number }) => number;
}
const tooltipOf = (quill: Quill) => (quill.theme as unknown as { tooltip: Tooltip }).tooltip;
const quillIn = (container: Element) => Quill.find(container) as Quill;

function Page({ start, contentTools = true }: { start: string; contentTools?: boolean }) {
  const [html, setHtml] = useState(start);
  return (
    <RichTextEditor
      value={html}
      contentTools={contentTools}
      onChange={(h, source) => {
        seen.push([h, source]);
        setHtml(h);
      }}
    />
  );
}

async function waitForEditors(count: number) {
  await waitFor(() => expect(document.querySelectorAll(".ql-editor")).toHaveLength(count), { timeout: 10_000 });
  await waitFor(() => expect(document.querySelectorAll(".ql-container")).toHaveLength(count), { timeout: 10_000 });
}

/** One editor with `start` in it, ready to be used; what Quill announced while it mounted is forgotten. */
async function mount(start: string, contentTools = true) {
  await act(async () => {
    render(<Page start={start} contentTools={contentTools} />);
  });
  await waitForEditors(1);
  await waitFor(() => expect(document.querySelector(".ql-editor")!.innerHTML).not.toBe(""), { timeout: 10_000 });
  const instance = quillIn(document.querySelector(".ql-container")!);
  seen.length = 0;
  return { instance, tooltip: tooltipOf(instance), editor: document.querySelector<HTMLElement>(".ql-editor")! };
}

const linkButton = () => document.querySelector<HTMLButtonElement>(".ql-toolbar button.ql-link")!;
const boxIsOpen = (tooltip: Tooltip) => !tooltip.root.classList.contains("ql-hidden") && tooltip.root.classList.contains("ql-editing");

/** Selects `length` characters from `index` and presses the link button, as the admin does. */
function pressLink(instance: Quill, index: number, length: number) {
  act(() => {
    instance.setSelection(index, length, "user");
  });
  act(() => {
    fireEvent.click(linkButton());
  });
}

/** Types into the box and saves with Enter, as the admin does. */
function typeAndSave(tooltip: Tooltip, typed: string) {
  act(() => {
    tooltip.textbox.value = typed;
    fireEvent.keyDown(tooltip.textbox, { key: "Enter" });
  });
}

describe("the box is kept inside the editor's own frame", () => {
  it("each editor's tooltip is bound to that editor's own wrapper, not to <body>", async () => {
    await act(async () => {
      render(
        <>
          <div data-testid="first">
            <Page start="<p>one</p>" />
          </div>
          <div data-testid="second">
            <Page start="<p>two</p>" contentTools={false} />
          </div>
        </>
      );
    });
    await waitForEditors(2);
    const frames = Array.from(document.querySelectorAll<HTMLElement>(".rich-text-editor"));
    expect(frames).toHaveLength(2);
    const [a, b] = frames.map((frame) => tooltipOf(quillIn(frame.querySelector(".ql-container")!)));
    expect(a.boundsContainer).toBe(frames[0]);
    expect(b.boundsContainer).toBe(frames[1]);
    expect(a.boundsContainer).not.toBe(b.boundsContainer);
    expect(a.boundsContainer).not.toBe(document.body);
  });

  it("the bounds do not change when the page renders again: the editor is not built anew", async () => {
    const { instance, tooltip, editor } = await mount("<p>one</p>");
    const before = tooltip.boundsContainer;
    const toolbar = document.querySelector(".ql-toolbar");
    // typing makes the page render again with a new value
    await act(async () => {
      editor.focus();
      instance.insertText(3, "!", "user");
    });
    await waitFor(() => expect(seen.length).toBeGreaterThan(0));
    expect(quillIn(document.querySelector(".ql-container")!)).toBe(instance);
    expect(document.querySelector(".ql-toolbar")).toBe(toolbar);
    expect(tooltipOf(instance).boundsContainer).toBe(before);
    expect(before).toBe(document.querySelector(".rich-text-editor"));
  });

  it("a box that would stick out on the left is moved inside the frame (it was cut off at 29px)", async () => {
    const { tooltip } = await mount("<p>one</p>");
    const frame = document.querySelector<HTMLElement>(".rich-text-editor")!;
    // The frame is 500 wide, 100 from the left of the page; the box's own left edge
    // follows the `left` that is set on it. <body> is as wide as the window.
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      const make = (left: number, width: number, top = 0, height = 300) =>
        ({ x: left, y: top, left, right: left + width, top, bottom: top + height, width, height, toJSON: () => ({}) }) as DOMRect;
      if (this === frame) return make(100, 500);
      if (this === tooltip.root) return make(100 + (parseFloat(tooltip.root.style.left) || 0), 200, 10, 40);
      if (this === document.body) return make(0, 1440, 0, 2000);
      return make(0, 0, 0, 0);
    });
    // 29px of the box would be left of the frame's edge
    const shift = tooltip.position({ left: -29, right: -29, top: 0, bottom: 20, width: 0, height: 20 });
    expect(shift).toBe(29);
    expect(tooltip.root.style.left).toBe("0px");
  });

  it("a box that would go past the bottom of the frame is flipped above the line", async () => {
    const { tooltip } = await mount("<p>one</p>");
    const frame = document.querySelector<HTMLElement>(".rich-text-editor")!;
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      const make = (left: number, top: number, width: number, height: number) =>
        ({ x: left, y: top, left, right: left + width, top, bottom: top + height, width, height, toJSON: () => ({}) }) as DOMRect;
      if (this === frame) return make(0, 0, 500, 300);
      // the box hangs from the line (its top is the `top` it was given) and is 40 high
      if (this === tooltip.root) return make(0, parseFloat(tooltip.root.style.top) || 0, 200, 40);
      if (this === document.body) return make(0, 0, 1440, 4000);
      return make(0, 0, 0, 0);
    });
    tooltip.position({ left: 10, right: 60, top: 260, bottom: 280, width: 50, height: 20 });
    expect(tooltip.root.classList.contains("ql-flip")).toBe(true);
  });
});

describe("pressing the link button opens the box EMPTY", () => {
  it("on selected words it does not copy them into the box", async () => {
    const { instance, tooltip } = await mount("<p>บล็อกแรก ข้อความ</p>");
    pressLink(instance, 0, 16);
    expect(boxIsOpen(tooltip)).toBe(true);
    expect(tooltip.textbox.value).toBe("");
  });

  it("its placeholder shows our example address, not Quill's own (https://quilljs.com)", async () => {
    const { instance, tooltip } = await mount("<p>บล็อกแรก ข้อความ</p>");
    pressLink(instance, 0, 8);
    expect(boxIsOpen(tooltip)).toBe(true);
    expect(tooltip.textbox.value).toBe("");
    const placeholder = tooltip.textbox.getAttribute("placeholder") ?? "";
    expect(placeholder).toBe("https://www.example.com");
    expect(placeholder).not.toContain("quilljs");
    // it stays so on every press
    typeAndSave(tooltip, "https://example.com");
    pressLink(instance, 9, 4);
    expect(tooltip.textbox.getAttribute("placeholder")).toBe("https://www.example.com");
  });

  it("it forgets what an earlier link was: a second press is empty too", async () => {
    const { instance, tooltip } = await mount("<p>one two three</p>");
    pressLink(instance, 0, 3);
    typeAndSave(tooltip, "https://example.com");
    expect(document.querySelector(".ql-editor a")).not.toBeNull();
    pressLink(instance, 8, 5);
    expect(boxIsOpen(tooltip)).toBe(true);
    expect(tooltip.textbox.value).toBe("");
  });

  it.each([
    ["a web address", "https://example.com/a", "https://example.com/a"],
    ["a web address without its scheme", "www.example.com", "www.example.com"],
    ["a bare email address", "name@example.com", "mailto:name@example.com"],
  ])("when the selected text is %s, it is in the box (as Quill did)", async (_label, text, expected) => {
    const { instance, tooltip } = await mount(`<p>${text}</p>`);
    pressLink(instance, 0, text.length);
    expect(boxIsOpen(tooltip)).toBe(true);
    expect(tooltip.textbox.value).toBe(expected);
  });

  it("with nothing selected (only the caret) it does nothing, as Quill's own button does", async () => {
    const { instance, tooltip } = await mount("<p>one two</p>");
    pressLink(instance, 2, 0);
    expect(boxIsOpen(tooltip)).toBe(false);
    expect(tooltip.root.classList.contains("ql-hidden")).toBe(true);
  });

  it("on a link it takes the link off (the button is lit there), as Quill's own button does", async () => {
    const { instance } = await mount('<p><a href="https://example.com">link text</a> after</p>');
    expect(document.querySelector(".ql-editor a")).not.toBeNull();
    // the whole link ("link text" is 9 characters): the button takes the link off what is selected
    act(() => {
      instance.setSelection(0, 9, "user");
    });
    expect(linkButton().classList.contains("ql-active")).toBe(true);
    act(() => {
      fireEvent.click(linkButton());
    });
    expect(document.querySelector(".ql-editor a")).toBeNull();
    expect(seen.some(([, source]) => source === "user")).toBe(true);
  });

  it("the keyboard shortcut (Ctrl+K) opens it empty as well", async () => {
    const { instance, tooltip, editor } = await mount("<p>บล็อกแรก ข้อความ</p>");
    act(() => {
      instance.setSelection(0, 8, "user");
    });
    act(() => {
      fireEvent.keyDown(editor, { key: "k", ctrlKey: true });
    });
    expect(boxIsOpen(tooltip)).toBe(true);
    expect(tooltip.textbox.value).toBe("");
  });
});

describe("what is typed in the box", () => {
  it("'www.example.com' becomes https://www.example.com", async () => {
    const { instance, tooltip } = await mount("<p>บล็อกแรก ข้อความ</p>");
    pressLink(instance, 0, 8);
    typeAndSave(tooltip, "www.example.com");
    const link = document.querySelector<HTMLAnchorElement>(".ql-editor a")!;
    expect(link.getAttribute("href")).toBe("https://www.example.com");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    // and that is what the page is given
    const last = seen[seen.length - 1];
    expect(last[0]).toContain('href="https://www.example.com"');
    expect(last[1]).toBe("user");
  });

  it.each([
    ["example.co.th/contact", "https://example.co.th/contact"],
    ["https://example.com/a?b=1", "https://example.com/a?b=1"],
    ["http://example.com", "http://example.com"],
    ["name@example.com", "mailto:name@example.com"],
    ["mailto:name@example.com", "mailto:name@example.com"],
    ["tel:+6621234567", "tel:+6621234567"],
    ["/showcase/abc", "/showcase/abc"],
    ["#top", "#top"],
    ["  www.example.com  ", "https://www.example.com"],
  ])("%j is saved as %j", async (typed, href) => {
    const { instance, tooltip } = await mount("<p>some words here</p>");
    pressLink(instance, 0, 4);
    typeAndSave(tooltip, typed);
    expect(document.querySelector(".ql-editor a")!.getAttribute("href")).toBe(href);
  });

  it("an address the browser would run as code is still turned away (the sanitizer is Quill's own)", async () => {
    const { instance, tooltip } = await mount("<p>some words here</p>");
    pressLink(instance, 0, 4);
    typeAndSave(tooltip, "javascript:alert(1)");
    expect(document.querySelector(".ql-editor a")!.getAttribute("href")).toBe("about:blank");
  });

  it("an empty box saved changes nothing: no link, no change reported", async () => {
    const { instance, tooltip } = await mount("<p>บล็อกแรก ข้อความ</p>");
    pressLink(instance, 0, 8);
    expect(boxIsOpen(tooltip)).toBe(true);
    typeAndSave(tooltip, "");
    expect(document.querySelector(".ql-editor a")).toBeNull();
    expect(seen).toEqual([]);
    expect(tooltip.root.classList.contains("ql-hidden")).toBe(true);
  });

  it("a stored link is shown as it was stored: absolute and in-site links are left alone", async () => {
    await mount(
      '<p><a href="https://www.example.com/a?b=1#c">one</a> <a href="/showcase/abc">two</a> <a href="mailto:a@b.co">three</a> <a href="#top">four</a></p>'
    );
    const hrefs = Array.from(document.querySelectorAll(".ql-editor a")).map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual(["https://www.example.com/a?b=1#c", "/showcase/abc", "mailto:a@b.co", "#top"]);
  });

  it("the rule is registered once: the link format normalises an address, and a second editor does not stack another", async () => {
    await act(async () => {
      render(
        <>
          <Page start="<p>one</p>" />
          <Page start="<p>two</p>" />
        </>
      );
    });
    await waitForEditors(2);
    const Link = Quill.import("formats/link") as { sanitize: (url: string) => string };
    expect(Link.sanitize("www.example.com")).toBe("https://www.example.com");
    expect(Link.sanitize("https://example.com")).toBe("https://example.com");
    expect(Link.sanitize("javascript:alert(1)")).toBe("about:blank");
  });
});
