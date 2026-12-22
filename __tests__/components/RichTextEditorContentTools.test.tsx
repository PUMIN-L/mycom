/**
 * RichTextEditor `contentTools` — the extras of the CONTENT editors (the blocks of
 * /showcase/[id] in edit mode and of /create-content), not of the product editors:
 *
 *  - a heading picker (ข้อความ / หัวข้อ = H2 / หัวข้อย่อย = H3) as the FIRST control,
 *    and a link button before "clean";
 *  - a paste cleans the empty lines — switched on in the editor's modules
 *    (`clipboard: { collapseBlankLines: true }`); the cleaning itself is Quill's
 *    clipboard module, tested with the real Quill in RichTextEditorPasteRealQuill.
 *
 * Without the prop the toolbar is exactly what it has always been, and the modules
 * hold nothing but the toolbar.
 */
import type { ReactElement } from "react";
import { render, cleanup, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";

type QuillOnChange = (html: string, delta: unknown, source: string, editor: unknown) => void;
interface QuillProps {
  value: string;
  onChange: QuillOnChange;
  modules: { toolbar: unknown; clipboard?: unknown };
  bounds?: string;
}
const quill = vi.hoisted(() => ({ props: null as unknown as QuillProps | null }));

// The editor (Quill) is not what is tested: a stand-in that keeps the props it was given.
vi.mock("react-quill-new", () => ({
  default: (props: QuillProps) => {
    quill.props = props;
    return <div className="ql-editor" data-testid="editor" />;
  },
}));

import RichTextEditor from "@/app/components/RichTextEditor";

beforeEach(() => {
  quill.props = null;
});
afterEach(() => {
  cleanup();
});

/** Renders and waits until the (lazily loaded) editor is on the screen. */
async function mount(ui: ReactElement) {
  const result = render(ui);
  await waitFor(() => expect(result.queryByTestId("editor")).not.toBeNull());
  return result;
}
const current = () => quill.props!;

/** Today's toolbar, written out: the product editors rely on it staying exactly this. */
const TODAY = [
  [{ size: [] }],
  ["bold", "italic", "underline", "strike"],
  [{ color: [] }, { background: [] }],
  [{ align: [] }],
  [{ list: "ordered" }, { list: "bullet" }],
  ["clean"],
];

describe("toolbar", () => {
  it("is exactly today's without the prop", async () => {
    await mount(<RichTextEditor value="" onChange={() => {}} />);
    expect(current().modules.toolbar).toEqual(TODAY);
  });

  it("with the prop: a heading picker (normal, H2, H3) first, and a link button right before clean", async () => {
    await mount(<RichTextEditor value="" onChange={() => {}} contentTools />);
    // the object form: the controls under `container`, and the link button's own handler beside them
    const config = current().modules.toolbar as { container: unknown[][]; handlers: Record<string, unknown> };
    expect(Object.keys(config).sort()).toEqual(["container", "handlers"]);
    expect(Object.keys(config.handlers)).toEqual(["link"]);
    expect(typeof config.handlers.link).toBe("function");
    const toolbar = config.container;
    // the first control: normal text, then H2, then H3 — and no H1
    expect(toolbar[0]).toEqual([{ header: [false, 2, 3] }]);
    const flat = toolbar.flat();
    expect(JSON.stringify(flat[0])).toBe(JSON.stringify({ header: [false, 2, 3] }));
    // the link button is the one just before "clean", which is still last
    expect(flat[flat.length - 1]).toBe("clean");
    expect(flat[flat.length - 2]).toBe("link");
    // everything else is as it was
    const withoutExtras = toolbar
      .slice(1)
      .map((group) => group.filter((item) => item !== "link"))
      .filter((group) => group.length > 0);
    expect(withoutExtras).toEqual(TODAY);
  });

  it("without the prop there is no handler: the product editors' toolbar is a plain list, as it always was", async () => {
    await mount(<RichTextEditor value="" onChange={() => {}} />);
    expect(Array.isArray(current().modules.toolbar)).toBe(true);
  });

  it("is memoised: the same prop gives the same config object, so Quill is not rebuilt on every render", async () => {
    const withTools = await mount(<RichTextEditor value="" onChange={() => {}} contentTools />);
    const first = current().modules;
    withTools.rerender(<RichTextEditor value="<p>typed</p>" onChange={() => {}} contentTools />);
    expect(current().modules).toBe(first);
    cleanup();
    quill.props = null;
    // …and the product editors' too
    const plain = await mount(<RichTextEditor value="" onChange={() => {}} />);
    const plainFirst = current().modules;
    plain.rerender(<RichTextEditor value="x" onChange={() => {}} />);
    expect(current().modules).toBe(plainFirst);
  });

  it("with the prop the modules also switch the paste cleaning on; without it they hold the toolbar and nothing else", async () => {
    await mount(<RichTextEditor value="" onChange={() => {}} contentTools />);
    expect(current().modules.clipboard).toEqual({ collapseBlankLines: true });
    expect(Object.keys(current().modules).sort()).toEqual(["clipboard", "toolbar"]);
    cleanup();
    quill.props = null;
    await mount(<RichTextEditor value="" onChange={() => {}} />);
    expect(Object.keys(current().modules)).toEqual(["toolbar"]);
  });

  it("the wrapper says so, so the editor can show headings bold; the product editors' does not", async () => {
    const withTools = await mount(<RichTextEditor value="" onChange={() => {}} contentTools />);
    expect(withTools.container.querySelector(".rich-text-editor.rich-text-editor--content")).not.toBeNull();
    cleanup();
    const without = await mount(<RichTextEditor value="" onChange={() => {}} />);
    expect(without.container.querySelector(".rich-text-editor")).not.toBeNull();
    expect(without.container.querySelector(".rich-text-editor--content")).toBeNull();
  });
});

describe("what the editor hands Quill's onChange on", () => {
  it("is the html and the source, as Quill gave them, straight through (the delta and the editor are not passed on)", async () => {
    const seen: unknown[][] = [];
    await mount(<RichTextEditor value="" onChange={(...args) => void seen.push(args)} contentTools />);
    current().onChange("<p>x</p>", { ops: [] }, "user", {});
    current().onChange("<p>y</p>", { ops: [] }, "api", {});
    expect(seen).toEqual([
      ["<p>x</p>", "user"],
      ["<p>y</p>", "api"],
    ]);
  });

  it("is the same function on every render, and always calls the latest onChange", async () => {
    const calls: string[] = [];
    const view = await mount(<RichTextEditor value="" onChange={() => void calls.push("first")} contentTools />);
    const handler = current().onChange;
    view.rerender(<RichTextEditor value="<p>a</p>" onChange={() => void calls.push("second")} contentTools />);
    expect(current().onChange).toBe(handler);
    current().onChange("<p>a</p>", {}, "user", {});
    expect(calls).toEqual(["second"]);
  });
});

describe("bounds: the box of the link button stays inside this editor's own frame", () => {
  const boundsOf = () => current().bounds!;

  it("is a selector for an attribute on the editor's own wrapper, which Quill resolves when it builds the editor", async () => {
    const { container } = await mount(<RichTextEditor value="" onChange={() => {}} contentTools />);
    const selector = boundsOf();
    expect(selector).toMatch(/^\[data-rte-bounds="[^"]+"\]$/);
    const frame = container.querySelector(".rich-text-editor")!;
    // what document.querySelector(bounds) finds is the wrapper — and only it
    expect(document.querySelector(selector)).toBe(frame);
    expect(document.querySelectorAll(selector)).toHaveLength(1);
  });

  it("is the same string on every render (a different one would make react-quill build the editor anew)", async () => {
    const view = await mount(<RichTextEditor value="" onChange={() => {}} contentTools />);
    const first = boundsOf();
    for (const value of ["<p>a</p>", "<p>ab</p>", "<p>abc</p>"]) {
      view.rerender(<RichTextEditor value={value} onChange={() => {}} contentTools />);
      expect(boundsOf()).toBe(first);
    }
    // …also when the page passes a new function each time, and when the prop is the same
    view.rerender(<RichTextEditor value="<p>abc</p>" onChange={() => undefined} contentTools placeholder="x" />);
    expect(boundsOf()).toBe(first);
  });

  it("each editor of a page has its own, and so do the product editors (it is harmless where there is no link button)", async () => {
    const view = render(
      <div>
        <RichTextEditor value="" onChange={() => {}} contentTools />
        <RichTextEditor value="" onChange={() => {}} />
      </div>
    );
    await waitFor(() => expect(view.container.querySelectorAll(".ql-editor")).toHaveLength(2));
    const frames = view.container.querySelectorAll(".rich-text-editor");
    expect(frames).toHaveLength(2);
    const [a, b] = Array.from(frames).map((f) => f.getAttribute("data-rte-bounds"));
    expect(a).toBeTruthy();
    expect(b).toBeTruthy();
    expect(a).not.toBe(b);
    expect(document.querySelector(`[data-rte-bounds="${a}"]`)).toBe(frames[0]);
    expect(document.querySelector(`[data-rte-bounds="${b}"]`)).toBe(frames[1]);
  });
});
