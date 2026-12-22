// Showing rich text (the RichTextEditor's HTML) the way the editor showed it.
// Pure, no dependencies beyond this folder — used by server and client pages.
//
// What the editor (Quill 2) does that a plain HTML render does not:
//   * SPACES. Its editing area is `white-space: pre-wrap`, so two spaces are
//     two spaces and a line may start with a space. getSemanticHTML (what
//     react-quill-new hands onChange) even writes EVERY space as &nbsp;. The
//     pages turned those into ordinary spaces so lines can wrap
//     (normalizeNbsp) — and then, rendered as normal HTML, every run of spaces
//     collapsed to one. Render with the `rich-text` class (globals.css), which
//     is pre-wrap again: ordinary spaces that are kept AND wrap.
//   * LINES. Enter makes a new paragraph with no gap before it; an empty line
//     is an empty paragraph. `rich-text` gives paragraphs no margin, as the
//     editor does, where the pages used to add one to every paragraph — or
//     laid them out inline, joining every line into one.
//   * SIZES. The size menu writes classes (ql-size-small/large/huge) that only
//     the editor's own stylesheet styled; `rich-text` styles them too.
//
// Stored HTML is already sanitised (sanitizeRichText); nothing here adds
// markup except <br> and list markers.

import { normalizeNbsp } from "./stripHtml";

const BLOCK_TAGS = "p|div|h[1-6]|blockquote|pre|ol|ul|li";
// Whitespace between two block tags. It is dropped — except when it is the
// whole content of one element ("<p>  </p>": an opening tag, then its closing
// one), which is a line of spaces the author typed.
const BETWEEN_BLOCKS = new RegExp(
  `(<(\\/?)(?:${BLOCK_TAGS})\\b[^>]*>)\\s+(?=<(\\/?)(?:${BLOCK_TAGS})\\b)`,
  "gi"
);
const dropBetweenBlocks = (html: string) =>
  html.replace(BETWEEN_BLOCKS, (match, tag: string, closeA: string, closeB: string) =>
    closeA === "" && closeB === "/" ? match : tag
  );

/**
 * Stored rich text, ready for `dangerouslySetInnerHTML` inside an element with
 * the `rich-text` class. Non-breaking spaces become ordinary ones (they wrap;
 * pre-wrap keeps every one). Whitespace between block tags is dropped — under
 * pre-wrap it would show as an extra line — and a raw line break in the source
 * reads as one space, as it does in HTML: the editor never writes one, and
 * loading such text into the editor shows it that way too.
 */
export function richTextHtml(html: string | null | undefined): string {
  if (!html) return "";
  const parts = normalizeNbsp(html)
    .replace(/&nbsp;|&#160;|&#xa0;/gi, " ")
    // A <pre> (only pasted content has one — the toolbar has no code block)
    // keeps its line breaks and spacing: that is what <pre> means.
    .split(/(<pre\b[\s\S]*?<\/pre>)/i);
  return parts
    .map((part, i) => {
      if (i % 2 === 1) return part;
      let out = dropBetweenBlocks(part)
        .replace(/[ \t]*[\r\n]+[ \t]*/g, " ")
        // A paragraph with nothing in it has no height; the editor shows it
        // as an empty line (its own empty lines carry a <br>).
        .replace(/<p(\b[^>]*)><\/p>/gi, "<p$1><br></p>");
      // Whitespace against a <pre> is between two blocks too.
      if (i > 0) out = out.replace(/^\s+(?=<|$)/, "");
      if (i < parts.length - 1) out = out.replace(/(^|>)\s+$/, "$1");
      return out;
    })
    .join("");
}

// ── Runs of empty lines ─────────────────────────────────────────────────────
//
// Text pasted from a supplier's site or a Word file brings runs of empty
// paragraphs, so the gaps between the lines of a block were uneven. A page shows
// a run of them as ONE — and none at the very start or end of a block. The same
// rule cleans a paste in the content editors (RichTextEditor `contentTools`, see
// collapseBlankLineOps below, which works on the Delta Quill made of the paste),
// which is why it lives here and exists once. Display only: nothing stored is
// rewritten.
//
// What it works on is HTML the editor wrote and the sanitizer cleaned (tags are
// closed, attribute values never hold a ">"), so a small scan of the tags is
// enough; markup that is not like that is left alone rather than guessed at.

/** Elements with no closing tag. */
const VOID_TAGS = new Set([
  "area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr",
]);
/** The elements that can be a "line": a paragraph, a heading or a div. A list item is
 *  never one (its bullet shows even when it is empty), and neither is anything in a <pre>. */
const LINE_ELEMENT = /^(?:p|div|h[1-6])$/;
/** If one of these is inside, the line shows something whatever text it holds. */
const SHOWS_SOMETHING =
  /<(?:img|iframe|video|audio|object|embed|svg|canvas|picture|hr|input|textarea|select|button|math|pre|table|ul|ol|li|blockquote)\b/i;
const INVISIBLE_ENTITIES: Record<string, string> = {
  nbsp: "\u00a0",
  ensp: "\u2002",
  emsp: "\u2003",
  thinsp: "\u2009",
  zwnj: "\u200c",
  zwj: "\u200d",
  lrm: "\u200e",
  rlm: "\u200f",
};
const ENTITY = /&(?:(nbsp|ensp|emsp|thinsp|zwnj|zwj|lrm|rlm)|#(\d+)|#x([0-9a-f]+));/gi;
/** Spaces (U+00A0 and the other unicode spaces are in \s) and the zero-width characters.
 *  What "a blank line" holds, for the stored HTML and for a paste's Delta alike. */
const NOTHING_TO_SEE = /^[\s\u200b-\u200f\u2060\ufeff]*$/;
const TAG_OR_COMMENT = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][a-zA-Z0-9-]*)\b[^>]*>/g;

/** Whether what is inside a paragraph, heading or div shows nothing: no text but
 *  spaces, &nbsp; and zero-width characters, and no picture, frame or video. */
function isBlankInner(inner: string): boolean {
  if (SHOWS_SOMETHING.test(inner)) return false;
  const text = inner
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<\/?[a-zA-Z][^>]*>/g, "")
    .replace(ENTITY, (whole: string, name?: string, decimal?: string, hex?: string) => {
      if (name) return INVISIBLE_ENTITIES[name.toLowerCase()];
      const code = decimal !== undefined ? parseInt(decimal, 10) : parseInt(hex ?? "", 16);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    });
  return NOTHING_TO_SEE.test(text);
}

/** One top-level piece of the HTML: a blank line, whitespace between pieces, or anything else. */
interface Piece {
  start: number;
  end: number;
  kind: "blank" | "space" | "content";
}

/** The HTML cut into its top-level pieces. Together they cover every character, in order. */
function topLevelPieces(html: string): Piece[] {
  const pieces: Piece[] = [];
  // Everything before `cursor` is already in `pieces`.
  let cursor = 0;
  const open: { name: string; start: number; innerStart: number }[] = [];
  const textUpTo = (to: number) => {
    if (to <= cursor) return;
    pieces.push({ start: cursor, end: to, kind: /^\s*$/.test(html.slice(cursor, to)) ? "space" : "content" });
    cursor = to;
  };

  for (const m of html.matchAll(TAG_OR_COMMENT)) {
    const at = m.index ?? 0;
    const end = at + m[0].length;
    const name = m[2]?.toLowerCase();
    if (open.length === 0) textUpTo(at);

    if (name === undefined) {
      // A comment: content when it is at the top level.
      if (open.length === 0) {
        pieces.push({ start: at, end, kind: "content" });
        cursor = end;
      }
      continue;
    }
    if (m[1] !== "/") {
      const selfClosed = m[0].endsWith("/>") || VOID_TAGS.has(name);
      if (open.length === 0 && selfClosed) {
        pieces.push({ start: at, end, kind: "content" });
        cursor = end;
      } else if (!selfClosed) {
        open.push({ name, start: at, innerStart: end });
      }
      continue;
    }
    // A closing tag.
    if (open.length === 0) {
      pieces.push({ start: at, end, kind: "content" }); // a stray one: kept as it is
      cursor = end;
      continue;
    }
    let depth = open.length - 1;
    while (depth >= 0 && open[depth].name !== name) depth -= 1;
    if (depth < 0) continue; // closes nothing that is open
    if (depth > 0) {
      open.length = depth; // closes something inside the top-level element, which stays open
      continue;
    }
    const top = open[0];
    open.length = 0;
    const blank = LINE_ELEMENT.test(top.name) && isBlankInner(html.slice(top.innerStart, at));
    pieces.push({ start: top.start, end, kind: blank ? "blank" : "content" });
    cursor = end;
  }

  if (open.length > 0) {
    // Never closed: all of it is content, and left alone.
    pieces.push({ start: open[0].start, end: html.length, kind: "content" });
    cursor = html.length;
  } else {
    textUpTo(html.length);
  }
  return pieces;
}

/**
 * Stored rich text with every run of empty lines shown as ONE, and no empty line
 * at the very start or end. A "blank line" is a top-level <p>, <div> or <h1>–<h6>
 * that shows nothing (see isBlankInner); whitespace between the lines of a run
 * does not break it, a list or any text does. The first line of a run is the one
 * kept, as it was written. Everything that is not a blank line comes out byte for
 * byte as it went in, and a list item or anything in a <pre> is never one.
 *
 * Run BEFORE richTextHtml (richTextBlockHtml does): it reads the &nbsp; and the
 * empty <p></p> as they are stored, and richTextHtml then gives the line it kept
 * its <br>.
 */
export function collapseBlankLines(html: string | null | undefined): string {
  if (!html) return "";
  const pieces = topLevelPieces(html);
  if (!pieces.some((p) => p.kind === "blank")) return html;

  // Blank lines (and whitespace) at the start and at the end go, even a single one.
  let first = 0;
  let sawBlank = false;
  while (first < pieces.length && pieces[first].kind !== "content") {
    if (pieces[first].kind === "blank") sawBlank = true;
    first += 1;
  }
  if (!sawBlank) first = 0;
  let last = pieces.length;
  sawBlank = false;
  while (last > first && pieces[last - 1].kind !== "content") {
    if (pieces[last - 1].kind === "blank") sawBlank = true;
    last -= 1;
  }
  if (!sawBlank) last = pieces.length;

  let out = "";
  for (let i = first; i < last; i += 1) {
    out += html.slice(pieces[i].start, pieces[i].end);
    if (pieces[i].kind !== "blank") continue;
    // The rest of this run: more blank lines, and the whitespace between them.
    let lastBlank = i;
    for (let j = i + 1; j < last && pieces[j].kind !== "content"; j += 1) {
      if (pieces[j].kind === "blank") lastBlank = j;
    }
    i = lastBlank;
  }
  return out;
}

/** What a content page puts in a text block: runs of empty lines shown as one
 *  (collapseBlankLines), then the usual display rules (richTextHtml). Render it
 *  inside `rich-text content-body`. */
export function richTextBlockHtml(html: string | null | undefined): string {
  return richTextHtml(collapseBlankLines(html));
}

// ── The same rule, for a paste ───────────────────────────────────────────────
//
// The content editors clean what is PASTED, before Quill puts it into the text
// (RichTextEditor `contentTools`, a subclass of Quill's clipboard module): the
// text that was already there is left alone — the page shows its runs as one
// anyway — and Quill itself places the caret after the pasted text. What it is
// given is the Delta Quill made of the clipboard, so this works on its ops.

/** The part of a Quill Delta op a paste needs: an insert is a string (text and newlines) or an embed (a picture). */
export interface DeltaInsertOp {
  insert?: string | Record<string, unknown>;
  attributes?: Record<string, unknown>;
}

/** A newline with one of these is a list item, a code line or a quote: empty, it still shows. */
const LINE_KINDS_THAT_SHOW = ["list", "code-block", "blockquote"];

interface DeltaLine {
  /** What is before the newline: text pieces and embeds. */
  content: DeltaInsertOp[];
  /** The newline that ends the line, with the attributes that format it; none for a last line the paste ends in the middle of. */
  newline: DeltaInsertOp | null;
  blank: boolean;
}

function hasAttributes(attributes: Record<string, unknown> | undefined): boolean {
  return !!attributes && Object.keys(attributes).length > 0;
}

function sameAttributes(a: Record<string, unknown> | undefined, b: Record<string, unknown> | undefined): boolean {
  const left = a ?? {};
  const right = b ?? {};
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length && keys.every((key) => key in right && JSON.stringify(left[key]) === JSON.stringify(right[key]));
}

/** Adds `op` to `ops`, joining it to the last one when both are text with the same attributes (as Delta does). */
function pushOp(ops: DeltaInsertOp[], op: DeltaInsertOp): void {
  const last = ops[ops.length - 1];
  if (last && typeof last.insert === "string" && typeof op.insert === "string" && sameAttributes(last.attributes, op.attributes)) {
    ops[ops.length - 1] = { ...last, insert: last.insert + op.insert };
  } else {
    ops.push(op);
  }
}

/** The ops cut into lines at each "\n" — one string insert can hold several. */
function splitIntoLines(ops: DeltaInsertOp[]): DeltaLine[] {
  const lines: DeltaLine[] = [];
  let content: DeltaInsertOp[] = [];
  for (const op of ops) {
    if (typeof op.insert !== "string") {
      content.push(op);
      continue;
    }
    const attributes = op.attributes ? { attributes: op.attributes } : {};
    op.insert.split("\n").forEach((part, i) => {
      if (i > 0) {
        lines.push({ content, newline: { insert: "\n", ...attributes }, blank: false });
        content = [];
      }
      if (part !== "") content.push({ insert: part, ...attributes });
    });
  }
  if (content.length > 0) lines.push({ content, newline: null, blank: false });
  return lines;
}

function isBlankLine(line: DeltaLine): boolean {
  const { newline } = line;
  if (newline === null) return false;
  if (LINE_KINDS_THAT_SHOW.some((kind) => newline.attributes?.[kind])) return false;
  return line.content.every((op) => typeof op.insert === "string" && NOTHING_TO_SEE.test(op.insert));
}

/**
 * The ops of a paste with its empty lines cleaned:
 *  - a run of two or more blank lines becomes the FIRST of them;
 *  - blank lines at the start and at the end of what was pasted go;
 *  - then, if it ends with an unformatted "\n", that is dropped — as Quill's own
 *    convert does — so the caret lands right after the last pasted text instead of
 *    on a new line;
 *  - a last line with no newline (a paste that ends in the middle of a line) is
 *    never blank, and stays;
 *  - every other op comes out as it was, attributes and all (text with the same
 *    attributes next to each other is joined, as a Delta does).
 * A line is blank when it holds only spaces, U+00A0 or zero-width characters — and
 * no picture — and its newline is not a list item, a code line or a quote; a
 * header or an alignment alone does not stop it. The very same array comes back
 * when there is nothing to clean.
 */
export function collapseBlankLineOps(ops: DeltaInsertOp[]): DeltaInsertOp[] {
  const lines = splitIntoLines(ops);
  for (const line of lines) line.blank = isBlankLine(line);
  const first = lines.findIndex((line) => !line.blank);
  let last = lines.length - 1;
  while (last >= 0 && lines[last].blank) last -= 1;

  const kept: DeltaLine[] = [];
  if (first >= 0) {
    for (let i = first; i <= last; i += 1) {
      if (lines[i].blank && lines[i - 1].blank) continue; // the rest of a run
      kept.push(lines[i]);
    }
  }
  const changed = kept.length !== lines.length;

  let result: DeltaInsertOp[];
  if (changed) {
    result = [];
    for (const line of kept) {
      line.content.forEach((op) => pushOp(result, op));
      if (line.newline) pushOp(result, line.newline);
    }
  } else {
    result = ops.slice();
  }

  const lastOp = result[result.length - 1];
  const dropsNewline =
    lastOp !== undefined && typeof lastOp.insert === "string" && lastOp.insert.endsWith("\n") && !hasAttributes(lastOp.attributes);
  if (dropsNewline) {
    const rest = (lastOp.insert as string).slice(0, -1);
    if (rest === "") result.pop();
    else result[result.length - 1] = { ...lastOp, insert: rest };
  }
  return changed || dropsNewline ? result : ops;
}

/** Plain text made safe to place where rich text's HTML goes — for a fallback
 *  (an id, a placeholder) shown in the same dangerouslySetInnerHTML slot. */
export function escapeHtmlText(text: string | null | undefined): string {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const TAG = /^<(\/?)([a-zA-Z][a-zA-Z0-9]*)\b[^>]*>$/;
const LINE_BLOCKS = /^(p|div|h[1-6]|blockquote|pre)$/;

/**
 * Stored rich text for a COMPACT place — a product card, a category in a
 * list, a chip — where the text runs inline (so the card can clamp it to a
 * line or two) yet each line the author typed must still start a new line.
 * Paragraphs become <br>s (an empty paragraph one empty line), list items a
 * "• " or "1. " line, and blank lines at the very start or end are dropped;
 * inline formatting (bold, colour, size…) is kept. Render inside `rich-text`.
 */
export function richTextInline(html: string | null | undefined): string {
  const h = richTextHtml(html).replace(/<p(\b[^>]*)>\s*<br\s*\/?>\s*<\/p>/gi, "<p$1></p>");
  let out = "";
  let started = false;
  const lists: { ordered: boolean; n: number }[] = [];
  // A new line: a break after real content; before any, drop what came first
  // (only whitespace and empty formatting), so a blank first line is no line.
  const lineBreak = () => {
    if (started) out += "<br>";
    else out = "";
  };

  for (const part of h.split(/(<[^>]*>)/)) {
    if (!part) continue;
    const m = TAG.exec(part);
    if (!m) {
      out += part;
      if (part.trim() !== "") started = true;
      continue;
    }
    const closing = m[1] === "/";
    const name = m[2].toLowerCase();
    if (name === "ul" || name === "ol") {
      if (closing) lists.pop();
      else lists.push({ ordered: name === "ol", n: 0 });
    } else if (name === "li") {
      if (!closing) {
        lineBreak();
        const list = lists[lists.length - 1];
        const depth = Math.max(0, lists.length - 1);
        const marker = list?.ordered ? `${++list.n}. ` : "• ";
        out += "  ".repeat(depth) + marker;
        started = true;
      }
    } else if (LINE_BLOCKS.test(name)) {
      if (!closing) lineBreak();
    } else if (name === "br") {
      out += "<br>";
      started = true;
    } else {
      out += part; // inline formatting: span, strong, em, u, s, a, sub, sup…
    }
  }
  // Blank lines at the end — empty, or holding only spaces — are no lines.
  return out.replace(/(?:<br>\s*)+$/, "");
}

/**
 * The alignment the editor's align menu gave EVERY line of `html` —
 * "center", "right" or "justify" — or undefined (left, or lines aligned
 * differently). For compact places: richTextInline drops the paragraphs and
 * with them their ql-align-* classes, so the container takes this instead.
 * Empty lines do not count.
 */
export function richTextAlign(html: string | null | undefined): "center" | "right" | "justify" | undefined {
  const h = richTextHtml(html).replace(/<p\b[^>]*>\s*(?:<br\s*\/?>)?\s*<\/p>/gi, "");
  const aligns = new Set<string>();
  for (const m of h.matchAll(/<(?:p|div|h[1-6]|li|blockquote|pre)\b([^>]*)>/gi)) {
    aligns.add(/\bql-align-(center|right|justify)\b/.exec(m[1])?.[1] ?? "left");
  }
  const [only] = aligns;
  return aligns.size === 1 && only !== "left" ? (only as "center" | "right" | "justify") : undefined;
}

/**
 * Rich text as PLAIN TEXT that keeps its lines and spaces — for text-only
 * places (the catalog cards, which ship text to stay light) rendered with
 * `white-space: pre-wrap`. Like htmlToText, but a paragraph or <br> is a
 * newline and a run of spaces stays a run. Blank lines at the start or end
 * are dropped. For <title>, meta or JSON-LD use htmlToText (one line).
 */
export function htmlToTextLines(html: string | null | undefined): string {
  if (!html) return "";
  const text = richTextInline(html)
    .replace(/<br>/g, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&(#x[0-9a-f]{1,6}|#[0-9]{1,7}|amp|lt|gt|quot|apos);/gi, (entity, body: string) => {
      const lower = body.toLowerCase();
      if (lower.startsWith("#")) {
        const code = lower.startsWith("#x") ? parseInt(lower.slice(2), 16) : parseInt(lower.slice(1), 10);
        return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : entity;
      }
      return ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" } as Record<string, string>)[lower] ?? entity;
    });
  return text.replace(/^\s*\n/, "").replace(/\n\s*$/, "").replace(/\s+$/, "");
}
