/**
 * The lines of a table cell's text as the browser wrapped them — for an item row taller than a whole sheet, which the
 * paper must go on with over the next sheet, line by line (billingPages.ts deals the lines, SheetPaper.tsx draws them).
 * Only a browser knows where a line ends, so the text is walked character by character and each character asked where
 * it sits (`Range.getClientRects`). jsdom has no layout: the tests stand in for the rects (see
 * __tests__/pages/accountingMeasureLines.test.tsx) and the real wrap is checked in Chrome.
 *
 * The cell holds a bare text node — the item's name — and then one block (a `<span class="block whitespace-pre-line">`)
 * for each detail line. A line begins where
 *  - a text node's nearest BLOCK is another than the one before it (the bare text of the cell is one block, every span
 *    its own; two text nodes of the same parent are the same block);
 *  - a character's `top` is more than half a `pitch` BELOW the line's top (the top of the line's first character that has
 *    a rect) — a mix of scripts sits a pixel or two apart, so a line is never told by an equality;
 *  - a "\n" ends the line, where the parent's `white-space` keeps breaks (`pre`, `pre-line`, `pre-wrap`, `break-spaces`).
 *    The "\n" is no part of any line's text, a trailing one adds no line, and "a\n\nb" is "a", "", "b". Elsewhere a "\n"
 *    is just a space.
 * A character with no rect of any width — a collapsed space, a Thai combining mark — belongs to the line it is on.
 *
 * By construction every character is on exactly one line, in order: the lines joined are the text, only the "\n"s that
 * kept a break left out. Nothing is cut in the middle of a surrogate pair (the walk steps by code point).
 */

/** `white-space` values that keep a "\n" as a line break. */
const KEEPS_BREAKS = /^(pre|pre-line|pre-wrap|break-spaces)$/;

/** The nearest ancestor box of `node` that is a block: `cell` itself, or an element whose display is not inline. */
function nearestBlock(node: Node, cell: HTMLElement): Element {
  let at: Element | null = node.parentElement;
  while (at && at !== cell) {
    const display = getComputedStyle(at).display;
    if (display !== "" && display !== "inline" && display !== "contents") return at;
    at = at.parentElement;
  }
  return cell;
}

/** The top of the character `data[start, end)`: the last rect that has a width (a collapsed space or a mark has none). */
function topOf(range: Range, node: Text, start: number, end: number): number | null {
  range.setStart(node, start);
  range.setEnd(node, end);
  const rects = range.getClientRects();
  for (let i = rects.length - 1; i >= 0; i--) {
    if (rects[i].width > 0) return rects[i].top;
  }
  return null;
}

/**
 * @param cell  the row's รายละเอียด cell, laid out in the page
 * @param pitch one line's height, px
 * @returns one entry per line ("" = an empty line), in order
 */
export function readLines(cell: HTMLElement, pitch: number): string[] {
  const lines: string[] = [];
  const range = cell.ownerDocument.createRange();
  const walker = cell.ownerDocument.createTreeWalker(cell, NodeFilter.SHOW_TEXT);

  /** The line being read; `started` once it has had a character (a "\n" alone does not start one). */
  let current = "";
  let started = false;
  /** The top of the first character of the current line that has a rect; null until there is one. */
  let lineTop: number | null = null;
  let previousBlock: Element | null = null;

  const endLine = () => {
    lines.push(current);
    current = "";
    started = false;
    lineTop = null;
  };

  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    const data = node.data;
    if (data.length === 0) continue;
    const block = nearestBlock(node, cell);
    if (previousBlock && block !== previousBlock) {
      if (started) endLine();
      // …and a "\n" that ended the last block's last line has already pushed it: nothing more is owed.
      current = "";
      started = false;
      lineTop = null;
    }
    previousBlock = block;
    const keepsBreaks = KEEPS_BREAKS.test(getComputedStyle(node.parentElement ?? cell).whiteSpace);

    for (let i = 0; i < data.length; ) {
      // A code point, never half of a surrogate pair.
      const code = data.codePointAt(i)!;
      const size = code > 0xffff ? 2 : 1;
      const ch = data.slice(i, i + size);
      const at = i;
      i += size;

      if (ch === "\n" && keepsBreaks) {
        // The line ends (an empty one when nothing was on it); the "\n" is part of no line's text.
        endLine();
        continue;
      }
      const top = topOf(range, node, at, at + size);
      if (top !== null) {
        if (lineTop === null) lineTop = top;
        else if (top > lineTop + pitch / 2) {
          endLine();
          lineTop = top;
        }
      }
      current += ch === "\n" ? " " : ch;
      started = true;
    }
  }
  if (started) endLine();
  return lines;
}
