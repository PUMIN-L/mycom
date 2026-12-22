"use client";
import dynamic from 'next/dynamic';
import { useCallback, useEffect, useId, useMemo, useRef } from 'react';
import type { Quill as QuillClass } from 'react-quill-new';
import type LinkBlot from 'quill/formats/link';
import type ClipboardModule from 'quill/modules/clipboard';
import 'react-quill-new/dist/quill.snow.css';
import { collapseBlankLineOps } from '../lib/richTextDisplay';
import { linkBoxPrefill, normalizeLinkHref } from '../lib/linkHref';

let linkRuleRegistered = false;
let pasteRuleRegistered = false;

/**
 * Makes the link format of Quill save "www.example.com" as https://www.example.com
 * (see lib/linkHref.ts), once, when the editor's module loads — before any editor
 * is built. Quill's Link format turns whatever it is given into the href through
 * `sanitize`, whether the address was typed in the link box, pasted, or read from
 * stored text, so that is the one place to do it.
 *
 * It holds for EVERY editor on the page, not only the content editors: that is fine,
 * because a link pasted from a browser, or stored by this editor, is already
 * absolute, and the rule leaves alone anything with a scheme (https:, mailto:,
 * tel:), a path starting with "/", and "#" or "?" starts. The product editors have no
 * link button anyway.
 */
function registerLinkRule(Quill: typeof QuillClass) {
  if (linkRuleRegistered) return;
  linkRuleRegistered = true;
  const Link = Quill.import('formats/link') as typeof LinkBlot;
  class LinkWithScheme extends Link {
    static sanitize(url: string): string {
      return super.sanitize(typeof url === 'string' ? normalizeLinkHref(url) : url);
    }
  }
  Quill.register('formats/link', LinkWithScheme, true);
}

/**
 * Makes the clipboard module of Quill clean what is PASTED, before it is put into
 * the text — in the editors whose modules say `clipboard: { collapseBlankLines: true }`
 * (the content editors, `contentTools`), and only while a paste is being handled.
 *
 * Quill's `onPaste` calls `convert` to turn the clipboard into a Delta, inserts that
 * with the source "user", and puts the caret at its end — so cleaning the Delta in
 * `convert` is all it takes: the text that was already there is not touched, Quill
 * places the caret itself, the change is ONE change of the user's, and one undo
 * takes the whole paste away. (The first design cleaned the whole block after the
 * paste and then had to put the caret back by hand: blank lines have no text to
 * count, and the caret landed in the wrong line.)
 *
 * `convert` is also what react-quill uses to load the stored text from `value`, and
 * what dangerouslyPasteHTML uses; those must stay as they are, which the `pasting`
 * flag, set only inside `onPaste`, takes care of.
 */
function registerPasteRule(Quill: typeof QuillClass) {
  if (pasteRuleRegistered) return;
  pasteRuleRegistered = true;
  const Clipboard = Quill.import('modules/clipboard') as typeof ClipboardModule;
  const Delta = Quill.import('delta');
  class CleanPasteClipboard extends Clipboard {
    private pasting = false;

    onPaste(...args: Parameters<ClipboardModule['onPaste']>) {
      this.pasting = true;
      try {
        super.onPaste(...args);
      } finally {
        this.pasting = false;
      }
    }

    convert(...args: Parameters<ClipboardModule['convert']>) {
      const delta = super.convert(...args);
      const options = this.options as { collapseBlankLines?: boolean };
      if (!this.pasting || !options.collapseBlankLines) return delta;
      return new Delta(collapseBlankLineOps(delta.ops));
    }
  }
  Quill.register('modules/clipboard', CleanPasteClipboard, true);
}

const ReactQuill = dynamic(
  async () => {
    const quillModule = await import('react-quill-new');
    // (A stand-in for the module, as the tests use, has no Quill in it.)
    if ('Quill' in quillModule) {
      registerLinkRule(quillModule.Quill);
      registerPasteRule(quillModule.Quill);
    }
    return quillModule;
  },
  {
    ssr: false,
    loading: () => <div className="h-48 bg-gray-50 animate-pulse rounded-lg border border-gray-200"></div>
  }
);

/**
 * What the toolbar's link handler needs of Quill's snow theme: the tooltip that is
 * the link box, opened with a mode and what to put in the box.
 */
interface LinkBox {
  edit(mode: string, preview?: string | null): void;
  /** The input of the box; `edit` copies its `data-link` into the placeholder. */
  textbox?: HTMLInputElement | null;
}

/** What the empty link box shows as an example: Quill's own is "https://quilljs.com". */
const LINK_PLACEHOLDER = 'https://www.example.com';

/**
 * The link button of the content editors (`this` is Quill's toolbar module). It is
 * Quill's own snow handler — the same calls, in the same order — except for what
 * the box starts with: Quill copied the selected TEXT into it, so a click on
 * "save" without typing made a link to a page that does not exist
 * (href="บล็อกแรก ข้อความ"). Here the box is empty unless the text is itself a web
 * or an email address (linkBoxPrefill).
 *  - Pressed on a link (the button is lit, `value` is false): the link comes off.
 *  - With nothing selected (only the caret): nothing happens.
 * The box's placeholder is our own example address (Quill's `edit` takes it from
 * the input's `data-link`). The shortcut Ctrl+K calls this same handler.
 */
function openLinkBox(this: { quill: QuillClass }, value: unknown) {
  if (!value) {
    this.quill.format('link', false, 'user');
    return;
  }
  const range = this.quill.getSelection();
  if (range == null || range.length === 0) return;
  const { tooltip } = this.quill.theme as unknown as { tooltip: LinkBox };
  tooltip.textbox?.setAttribute('data-link', LINK_PLACEHOLDER);
  tooltip.edit('link', linkBoxPrefill(this.quill.getText(range.index, range.length)));
}

/**
 * Who changed the text, as Quill reports it: "user" is the admin typing or
 * using the toolbar; "api" is the editor itself or the page setting the value
 * (when Quill opens stored HTML it may rewrite it — plain text gets a <p>,
 * spaces and &nbsp; are normalised — and says so with "api"); "silent" is a
 * change Quill does not announce to listeners.
 */
export type RichTextChangeSource = "user" | "api" | "silent";

interface RichTextEditorProps {
  value: string;
  /** `source` lets a page that guards unsaved changes tell a rewrite from an edit. A caller that only wants the text can pass a state setter: the extra argument is a string, which React ignores. */
  onChange: (content: string, source?: RichTextChangeSource) => void;
  placeholder?: string;
  /**
   * The extras of the CONTENT editors (the text of a block on /showcase/[id] and
   * /create-content), left off the product editors and the titles:
   *  - a heading picker (normal text, หัวข้อ = H2, หัวข้อย่อย = H3) as the first
   *    control, and a link button before "clean";
   *  - a paste is cleaned before it goes into the text: runs of empty lines in what
   *    was pasted become one and none are left at its start or end (the clipboard
   *    module, registerPasteRule; the rule the page shows them by is the same).
   * Without it the toolbar is exactly what it has always been.
   */
  contentTools?: boolean;
  /**
   * A short editor for a line or two of text — the title of a content page. The editing
   * area is about 56px tall at least instead of 150px (a title in a box as tall as a
   * content block looked like an empty block). Nothing else changes; left off, the
   * editor is exactly what it has always been.
   */
  compact?: boolean;
}

export default function RichTextEditor({ value, onChange, placeholder, contentTools = false, compact = false }: RichTextEditorProps) {
  // Quill keeps the box of the link button (its tooltip) inside `bounds`, which is the
  // whole page unless told otherwise — and this editor's frame cuts off whatever
  // sticks out of it (`overflow-hidden`, below), so on the first line of a text the
  // box lost its left edge ("ใส่ลิงก์:" showed as "ลิงก์:"). Bound to the frame, Quill
  // moves the box sideways to stay in, and flips it above the line at the bottom.
  // react-quill builds the editor anew whenever `bounds` changes, and resolves a string
  // with document.querySelector as it builds it: so a string that never changes, naming
  // the frame by an attribute of its own (an element kept in state would change).
  const boundsId = useId();
  const bounds = `[data-rte-bounds="${boundsId}"]`;

  // The handler Quill is given never changes, whatever the page passes: a page
  // that hands in a fresh function on every render (to say which field it is)
  // would otherwise make every editor on it re-render on every keystroke. It
  // always calls the latest `onChange`.
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  });

  const handleChange = useCallback(
    (html: string, _delta: unknown, source: RichTextChangeSource) => {
      onChangeRef.current(html, source);
    },
    []
  );

  const modules = useMemo(() => {
    const toolbar = [
      [{ 'size': [] }],
      ['bold', 'italic', 'underline', 'strike'],
      [{ 'color': [] }, { 'background': [] }],
      // Left / centre / right / justify. Written as a ql-align-* class on the
      // paragraph, which the pages style through `rich-text` (globals.css).
      [{ 'align': [] }],
      [{ 'list': 'ordered'}, { 'list': 'bullet' }],
      ['clean']
    ];
    // The content editors: normal text, H2 and H3 first (a page has its own H1 —
    // its title), and a link button before "clean" with its own handler (an empty
    // box, see openLinkBox). The pickers' labels are in Thai (globals.css,
    // `.rich-text-editor`). The product editors' toolbar is the plain list above.
    if (!contentTools) return { toolbar };
    return {
      toolbar: {
        container: [[{ 'header': [false, 2, 3] }], ...toolbar.slice(0, -1), ['link', 'clean']],
        handlers: { link: openLinkBox },
      },
      // Cleans a PASTE before it goes into the text (registerPasteRule).
      clipboard: { collapseBlankLines: true },
    };
  }, [contentTools]);

  return (
    <div
      data-rte-bounds={boundsId}
      className={`rich-text-editor${contentTools ? " rich-text-editor--content" : ""} rounded-lg overflow-hidden border border-gray-300 focus-within:border-orange-500 focus-within:ring-1 focus-within:ring-orange-500 transition-colors [&_.ql-toolbar]:border-none [&_.ql-toolbar]:border-b [&_.ql-toolbar]:border-gray-300 [&_.ql-toolbar]:bg-gray-50 [&_.ql-container]:border-none ${compact ? "[&_.ql-editor]:min-h-[56px]" : "[&_.ql-editor]:min-h-[150px]"} [&_.ql-editor]:text-base`}
    >
      <ReactQuill
        theme="snow"
        value={value}
        onChange={handleChange}
        modules={modules}
        bounds={bounds}
        placeholder={placeholder}
      />
    </div>
  );
}
