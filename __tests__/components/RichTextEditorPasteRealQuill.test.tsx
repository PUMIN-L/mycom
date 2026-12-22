/**
 * The REAL Quill, in jsdom, given a real `paste` event: with `contentTools` the
 * empty lines of what was PASTED are cleaned before Quill puts it into the text
 * (a run of empty lines becomes one, none at the start or the end of the pasted
 * part), and Quill places the caret itself, right after the pasted text. The text
 * that was already there is not touched. Without `contentTools` a paste is as
 * Quill makes it. jsdom has no clipboard, so the event carries a `clipboardData`
 * with the two things Quill reads from it.
 *
 * Quill writes an empty line as <p></p> in the HTML it reports (and as
 * <p><br></p> in its own DOM), and every space as &nbsp;.
 */
import { useState } from "react";
import { render, screen, fireEvent, waitFor, cleanup, act } from "@testing-library/react";
import { describe, it, expect, afterEach, beforeEach, beforeAll } from "vitest";
import { Quill } from "react-quill-new";

import RichTextEditor from "@/app/components/RichTextEditor";

afterEach(() => cleanup());

// jsdom has no layout: Quill measures the caret's range after a paste, to scroll it into view.
beforeAll(() => {
  const rect = { x: 0, y: 0, width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0, toJSON: () => ({}) } as DOMRect;
  Range.prototype.getBoundingClientRect = () => rect;
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
});

let seen: Array<[string, string | undefined]>;
beforeEach(() => {
  seen = [];
});

function Page({ contentTools, start }: { contentTools?: boolean; start: string }) {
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

/** A page that gives the editor another value on a click, without the editor having said anything. */
function Reloadable({ later }: { later: string }) {
  const [html, setHtml] = useState("<p>first</p>");
  return (
    <>
      <button onClick={() => setHtml(later)}>reload</button>
      <RichTextEditor value={html} contentTools onChange={(h, source) => void seen.push([h, source])} />
    </>
  );
}

/** Mounts the editor with `start` in it and selects `length` characters from `at`, as a click or a drag would. */
async function mount(props: { contentTools?: boolean; start: string }, at = 0, length = 0) {
  await act(async () => {
    render(<Page {...props} />);
  });
  await waitFor(() => expect(document.querySelector(".ql-editor")).not.toBeNull(), { timeout: 10_000 });
  await waitFor(() => expect(document.querySelector(".ql-editor")!.innerHTML).not.toBe(""), { timeout: 10_000 });
  const editor = document.querySelector<HTMLElement>(".ql-editor")!;
  const instance = Quill.find(document.querySelector(".ql-container")!) as Quill;
  instance.setSelection(at, length, "user");
  // Quill announced what it made of the stored text as it mounted, and recorded it for undo;
  // only what the test does counts.
  seen.length = 0;
  instance.history.clear();
  return { editor, instance };
}

/** A paste event the way a browser sends it, with the clipboard's html and text. */
async function paste(target: HTMLElement, data: { html?: string; text?: string }) {
  const event = new Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "clipboardData", {
    value: {
      getData: (type: string) => (type === "text/html" ? (data.html ?? "") : type === "text/plain" ? (data.text ?? "") : ""),
      files: [],
      types: [],
    },
  });
  await act(async () => {
    target.dispatchEvent(event);
  });
  // let the page render with what the editor reported, and the editor with what the page gave it
  await new Promise((resolve) => setTimeout(resolve, 20));
}

/** Types `text` where the caret is, as the keyboard would. */
async function type(instance: Quill, text: string) {
  const range = instance.getSelection(true);
  await act(async () => {
    instance.insertText(range.index, text, "user");
  });
}

const html = (inner: string) => `<html><body>${inner}</body></html>`;
const lines = (editor: HTMLElement) => Array.from(editor.querySelectorAll("p, h1, h2, h3")).map((el) => el.textContent);
const caretIndex = (instance: Quill) => instance.getSelection()!.index;

const PASTED = "<p>Heading one</p><p><br></p><p><br></p><p><br></p><p>Second paragraph</p><p><br></p><p><br></p>";
const EMPTY_LINES = /<p><\/p><p><\/p>/;

describe("the real editor with contentTools", () => {
  it("at the end of the text: the pasted empty lines are cleaned, the text after is the text before", async () => {
    const { editor, instance } = await mount({ contentTools: true, start: "<p>Start</p>" }, 5);
    await paste(editor, { html: html(PASTED) });

    expect(lines(editor)).toEqual(["StartHeading one", "", "Second paragraph"]);
    // and the caret is right after what was pasted
    expect(caretIndex(instance)).toBe("StartHeading one\n\nSecond paragraph".length);
  });

  it("in the MIDDLE of a line: what is typed afterwards lands right after the pasted text, and the next paragraph is unchanged", async () => {
    // The Chrome run: the caret at the end of "1) ข้อแรก หนา", three empty lines and "2) ข้อสอง" after it.
    const start =
      "<h3>Advantages</h3><p>1) ข้อแรก <strong>หนา</strong></p><p><br></p><p><br></p><p><br></p><p>2) ข้อสอง</p>";
    const { editor, instance } = await mount({ contentTools: true, start }, 0);
    const at = instance.getText().indexOf("หนา") + "หนา".length;
    act(() => {
      instance.setSelection(at, 0, "user");
    });
    seen.length = 0;

    await paste(editor, {
      html: html("<p>วางหนึ่ง</p><p><br></p><p><br></p><p><br></p><p>วางสอง</p><p><br></p><p><br></p>"),
    });
    // one change, and the caret is right after "วางสอง"
    expect(seen).toHaveLength(1);
    expect(caretIndex(instance)).toBe(at + "วางหนึ่ง\n\nวางสอง".length);

    await type(instance, "ต่อท้าย");
    expect(lines(editor)).toEqual([
      "Advantages",
      "1) ข้อแรก หนาวางหนึ่ง",
      "",
      "วางสองต่อท้าย",
      // the three empty lines that were there before the paste are not touched (the page shows them as one)
      "",
      "",
      "",
      "2) ข้อสอง",
    ]);
  });

  it("with the caret on an empty line", async () => {
    const { editor, instance } = await mount({ contentTools: true, start: "<p>One</p><p><br></p><p>Two</p>" }, 4);
    await paste(editor, { html: html("<p>วางหนึ่ง</p><p><br></p><p><br></p><p>วางสอง</p><p><br></p>") });
    expect(lines(editor)).toEqual(["One", "วางหนึ่ง", "", "วางสอง", "Two"]);
    await type(instance, "!");
    expect(lines(editor)).toEqual(["One", "วางหนึ่ง", "", "วางสอง!", "Two"]);
  });

  it("over a selection: the selected text is replaced, and the caret is after the pasted text", async () => {
    const { editor, instance } = await mount({ contentTools: true, start: "<p>Keep SELECTED part</p>" }, 5, 8);
    expect(instance.getSelection()!.length).toBe(8);
    await paste(editor, { html: html("<p>A</p><p><br></p><p><br></p><p>B</p>") });
    expect(lines(editor)).toEqual(["Keep A", "", "B part"]);
    await type(instance, "X");
    expect(lines(editor)).toEqual(["Keep A", "", "BX part"]);
  });

  it("a plain-text paste with \\n\\n\\n\\n is cleaned the same way", async () => {
    const { editor, instance } = await mount({ contentTools: true, start: "<p>Start</p>" }, 5);
    await paste(editor, { text: "One\n\n\n\nTwo\n\n\n" });
    expect(seen).toHaveLength(1);
    expect(seen[0][0]).toBe("<p>StartOne</p><p></p><p>Two</p>");
    expect(seen[0][1]).toBe("user");
    expect(caretIndex(instance)).toBe("StartOne\n\nTwo".length);
  });

  it("an empty run in the middle of what was pasted becomes one line; the text after the caret stays", async () => {
    const { editor } = await mount({ contentTools: true, start: "<p>Start</p><p>Tail</p>" }, 5);
    await paste(editor, { html: html(PASTED) });
    expect(lines(editor)).toEqual(["StartHeading one", "", "Second paragraph", "Tail"]);
  });

  it("typing Enter twice still gives two empty lines", async () => {
    const { instance } = await mount({ contentTools: true, start: "<p>Start</p>" }, 5);
    await act(async () => {
      instance.insertText(5, "\n\n", "user");
    });
    expect(seen[seen.length - 1][0]).toMatch(EMPTY_LINES);
  });

  it("ONE change reaches the page per paste, and it is the user's", async () => {
    const { editor } = await mount({ contentTools: true, start: "<p>Start</p>" }, 5);
    await paste(editor, { html: html(PASTED) });
    expect(seen).toHaveLength(1);
    expect(seen[0][1]).toBe("user");
    expect(seen[0][0]).toBe("<p>StartHeading&nbsp;one</p><p></p><p>Second&nbsp;paragraph</p>");
  });

  it("one undo takes the whole paste away", async () => {
    const { editor, instance } = await mount({ contentTools: true, start: "<p>Start</p>" }, 5);
    await paste(editor, { html: html(PASTED) });
    expect(lines(editor)).toEqual(["StartHeading one", "", "Second paragraph"]);
    await act(async () => {
      instance.history.undo();
    });
    expect(lines(editor)).toEqual(["Start"]);
  });

  it("a paste with nothing to clean is made as Quill makes it", async () => {
    const { editor } = await mount({ contentTools: true, start: "<p>Start</p>" }, 5);
    await paste(editor, { html: html("<h2>Advantages</h2><p>Fast</p>") });
    expect(seen).toHaveLength(1);
    // (a heading pasted at the end of a line makes that line a heading: Quill's doing)
    expect(seen[0][0]).toBe("<h2>StartAdvantages</h2><p>Fast</p>");
  });

  it("stored text with runs of empty lines, given as the value, is NOT cleaned: the editor shows it as stored", async () => {
    const stored = "<p>A</p><p><br></p><p><br></p><p><br></p><p>B</p><p><br></p><p><br></p>";
    const { editor } = await mount({ contentTools: true, start: stored });
    // (Quill's own loading drops the last newline: of two empty lines at the end one is left)
    expect(lines(editor)).toEqual(["A", "", "", "", "B", ""]);
    // …and nothing was reported as the admin's doing
    expect(seen).toEqual([]);
  });

  it("…and neither is a value the page gives it later (a stored block that is opened, or reloaded)", async () => {
    const later = "<p>A</p><p><br></p><p><br></p><p><br></p><p>B</p>";
    await act(async () => {
      render(<Reloadable later={later} />);
    });
    await waitFor(() => expect(document.querySelector(".ql-editor")!.innerHTML).not.toBe(""), { timeout: 10_000 });
    const editor = document.querySelector<HTMLElement>(".ql-editor")!;
    expect(lines(editor)).toEqual(["first"]);
    await act(async () => {
      fireEvent.click(screen.getByText("reload"));
    });
    await waitFor(() => expect(lines(editor)).toEqual(["A", "", "", "", "B"]));
  });
});

describe("the real editor without contentTools", () => {
  it("leaves a paste as Quill made it", async () => {
    const { editor } = await mount({ start: "<p>Start</p>" }, 5);
    await paste(editor, { html: html(PASTED) });
    expect(seen).toHaveLength(1);
    expect(seen[0][0]).toMatch(EMPTY_LINES);
    expect(lines(editor)).toEqual(["StartHeading one", "", "", "", "Second paragraph", "", ""]);
  });

  it("…a plain-text paste too", async () => {
    const { editor } = await mount({ start: "<p>Start</p>" }, 5);
    await paste(editor, { text: "One\n\n\n\nTwo" });
    expect(lines(editor)).toEqual(["StartOne", "", "", "", "Two"]);
  });
});

describe("the real editor's toolbar", () => {
  it("with contentTools has the heading picker and the link button; without, neither", async () => {
    await act(async () => {
      render(<Page contentTools start="<p>x</p>" />);
    });
    await waitFor(() => expect(document.querySelector(".ql-toolbar")).not.toBeNull(), { timeout: 10_000 });
    const toolbar = document.querySelector(".ql-toolbar")!;
    const picker = toolbar.querySelector(".ql-picker.ql-header");
    expect(picker).not.toBeNull();
    // normal text, H2, H3 — in that order, no H1
    expect(Array.from(picker!.querySelectorAll(".ql-picker-item")).map((item) => item.getAttribute("data-value"))).toEqual([
      null,
      "2",
      "3",
    ]);
    // the heading picker is the first control, the link button is right before "clean"
    const controls = Array.from(toolbar.querySelectorAll(".ql-formats")).flatMap((g) => Array.from(g.children));
    expect(controls[0]).toBe(picker);
    const names = controls.map((c) => (c as HTMLElement).className.split(" ").find((n) => n.startsWith("ql-") && n !== "ql-picker") ?? "");
    expect(names.indexOf("ql-link")).toBeGreaterThan(-1);
    expect(names.indexOf("ql-link")).toBe(names.indexOf("ql-clean") - 1);
    cleanup();

    await act(async () => {
      render(<Page start="<p>x</p>" />);
    });
    await waitFor(() => expect(document.querySelector(".ql-toolbar")).not.toBeNull(), { timeout: 10_000 });
    expect(document.querySelector(".ql-picker.ql-header")).toBeNull();
    expect(document.querySelector(".ql-link")).toBeNull();
  });

  it("an H2 chosen from the picker is written as <h2>, and a link as <a href>", async () => {
    const { instance } = await mount({ contentTools: true, start: "<p>Advantages</p>" }, 0);
    await act(async () => {
      instance.formatLine(0, 1, "header", 2, "user");
      instance.formatText(0, 10, "link", "https://example.com/spec", "user");
    });
    const written = seen[seen.length - 1][0];
    expect(written).toMatch(/^<h2>/);
    expect(written).toContain('<a href="https://example.com/spec"');
    expect(written).toContain('target="_blank"');
    expect(written).toContain('rel="noopener noreferrer"');
  });
});
