/**
 * The REAL Quill, in jsdom, given the two headings of the product-page template (editor step 4.2).
 *
 * The template's text blocks hold `<h2>…</h2>`. That must be what the editor's own heading picker writes
 * (the content editors' toolbar has `header: [false, 2, 3]`), and a block holding exactly that HTML, loaded
 * into the editor and left alone, must settle at once: whatever Quill rewrites it to is reported ONCE (with a
 * source that is not "user", so a page that guards unsaved changes does not take it for typing) and then never
 * again — it must not keep changing the page by itself.
 *
 * What Quill does with the template's first block: it drops the empty paragraph after the heading
 * (`<h2>…</h2><p><br></p>` becomes `<h2>…</h2>`), reported once with the source "api".
 */
import { useState } from "react";
import { render, waitFor, cleanup, act, fireEvent } from "@testing-library/react";
import { describe, it, expect, afterEach, beforeEach, beforeAll } from "vitest";
import { Quill } from "react-quill-new";

import RichTextEditor from "@/app/components/RichTextEditor";
import { productPageTemplate } from "@/app/components/contentBlocks/newBlocks";

afterEach(() => cleanup());

// jsdom has no layout: Quill measures the caret's range when the selection moves.
beforeAll(() => {
  const rect = { x: 0, y: 0, width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0, toJSON: () => ({}) } as DOMRect;
  Range.prototype.getBoundingClientRect = () => rect;
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
});

let seen: Array<[string, string | undefined]>;
beforeEach(() => {
  seen = [];
});

/** A page that keeps what the editor reports and gives it back, as the content editors' pages do. */
function Page({ start }: { start: string }) {
  const [html, setHtml] = useState(start);
  return (
    <RichTextEditor
      value={html}
      contentTools
      onChange={(h, source) => {
        seen.push([h, source]);
        setHtml(h);
      }}
    />
  );
}

async function mount(start: string) {
  await act(async () => {
    render(<Page start={start} />);
  });
  await waitFor(() => expect(document.querySelector(".ql-editor")).not.toBeNull(), { timeout: 10_000 });
  // Let Quill finish loading the text and say what it made of it.
  await act(async () => new Promise((resolve) => setTimeout(resolve, 300)));
  const instance = Quill.find(document.querySelector(".ql-container")!) as Quill;
  return { instance, editor: document.querySelector<HTMLElement>(".ql-editor")! };
}

const templateText = () => productPageTemplate().filter((b) => b.type === "text").map((b) => b.content ?? "");

describe("the template's headings in the real editor", () => {
  it("the template has two text blocks, and both are <h2> headings", () => {
    const [first, second] = templateText();
    expect(first).toBe("<h2>จุดเด่นของสินค้า</h2><p><br></p>");
    expect(second).toBe("<h2>ข้อมูลทางเทคนิค</h2>");
  });

  it("the heading picker writes <h2> (the same tag as the template's)", async () => {
    const { instance, editor } = await mount("<p>จุดเด่น</p>");
    seen.length = 0;
    instance.setSelection(0, 0, "user");
    const level2 = document.querySelector<HTMLElement>('.ql-header .ql-picker-item[data-value="2"]');
    expect(level2).not.toBeNull();
    fireEvent.click(level2!);
    await waitFor(() => expect(editor.innerHTML).toBe("<h2>จุดเด่น</h2>"));
    expect(seen.at(-1)?.[0]).toBe("<h2>จุดเด่น</h2>");
    expect(seen.at(-1)?.[1]).toBe("user");
  });

  it("'ข้อมูลทางเทคนิค' (a heading alone) is loaded as it is: Quill reports nothing", async () => {
    const { editor } = await mount(templateText()[1]);
    expect(editor.innerHTML).toBe("<h2>ข้อมูลทางเทคนิค</h2>");
    expect(seen).toEqual([]);
  });

  it("'จุดเด่นของสินค้า' + an empty paragraph: Quill drops the empty paragraph, says so ONCE as its own doing, and then rests", async () => {
    const { editor } = await mount(templateText()[0]);
    expect(editor.innerHTML).toBe("<h2>จุดเด่นของสินค้า</h2>");
    expect(seen).toEqual([["<h2>จุดเด่นของสินค้า</h2>", "api"]]);
    // Nothing the admin did: no "user" report, and what it reported is not changed again.
    expect(seen.some(([, source]) => source === "user")).toBe(false);
    await act(async () => new Promise((resolve) => setTimeout(resolve, 300)));
    expect(seen).toHaveLength(1);
  });

  it("what Quill reported, given back to a new editor, is taken as it is: nothing more is reported", async () => {
    await mount("<h2>จุดเด่นของสินค้า</h2>");
    expect(seen).toEqual([]);
  });
});
