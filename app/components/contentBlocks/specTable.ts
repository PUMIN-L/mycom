// The rules of the "ตารางสเปก" block (a product's specifications as a two-column table, editor step 4.1) —
// all of them pure, so they are tested without a screen: what a paste from Excel or a web page becomes,
// where pasted rows go, the row operations behind ▲ ▼ ✕ and Enter, and what a visitor sees.
//
// No "use client" and no React in here ON PURPOSE: the server (contentStore.ts) imports the three limits
// from this file, so they are written once. Every function returns a NEW array and never changes the
// one it was given (a state updater must not mutate its `prev`).

import type { SpecRow } from "../../lib/types";

/** The longest label (left cell, or a group heading) — the server cuts at the same number. */
export const SPEC_LABEL_LIMIT = 200;
/** The longest value (right cell). */
export const SPEC_VALUE_LIMIT = 500;
/** The most rows one table holds. */
export const SPEC_ROWS_LIMIT = 200;

/** A new normal row: both cells empty. */
export function emptySpecRow(): SpecRow {
  return { label: "", value: "" };
}

/** A new group-heading row: one empty wide cell. */
export function emptySpecHeading(): SpecRow {
  return { label: "", value: "", heading: true };
}

/** Text from the data: anything that is not a string counts as empty (it came from outside the editor). */
const text = (value: unknown): string => (typeof value === "string" ? value : "");

/** Only an object is a row (an array is not). */
const isRowObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isBlank = (value: string): boolean => value.trim() === "";

/** A normal row (not a heading) with a label and a value cut to their limits. */
function pastedRow(label: string, value: string): SpecRow {
  return { label: label.substring(0, SPEC_LABEL_LIMIT), value: value.substring(0, SPEC_VALUE_LIMIT) };
}

/**
 * What a paste becomes — `null` when the browser should paste it as it always does into the one input.
 *
 * That is any paste that is ONE cell: no line break and no tab ("220 g"), and one that only carries a trailing
 * line break because Excel puts one after a single copied cell ("220 g\r\n", "พิกัด: 220 g\n"), and one that has
 * no text at all. Anything else is rows:
 *
 *  - split on \r\n, \n or \r; a line with nothing but spaces or tabs is dropped;
 *  - a line with a TAB (a row copied from Excel or a web table): the cells are split on the tab and trimmed, the
 *    first is the label, the other cells that are not empty are the value, joined with a space;
 *  - else a line with a ":" — the text before the FIRST ":" is the label, the text after it the value;
 *  - else the whole line is the label and the value is "".
 *
 * A label is cut to SPEC_LABEL_LIMIT, a value to SPEC_VALUE_LIMIT, and at most SPEC_ROWS_LIMIT rows are made. A pasted
 * row is never a heading.
 */
export function parseSpecPaste(pasted: string): SpecRow[] | null {
  if (!/[\r\n\t]/.test(pasted)) return null;
  const lines = pasted.split(/\r\n|\n|\r/).filter((line) => !isBlank(line));
  // One line without a tab is one cell with a line break after it: the input takes it as typed.
  if (lines.length === 0 || (lines.length === 1 && !lines[0].includes("\t"))) return null;

  const rows: SpecRow[] = [];
  for (const line of lines) {
    if (rows.length >= SPEC_ROWS_LIMIT) break;
    if (line.includes("\t")) {
      const [label, ...rest] = line.split("\t").map((cell) => cell.trim());
      rows.push(pastedRow(label, rest.filter((cell) => cell !== "").join(" ")));
    } else if (line.includes(":")) {
      const colon = line.indexOf(":");
      rows.push(pastedRow(line.slice(0, colon).trim(), line.slice(colon + 1).trim()));
    } else {
      rows.push(pastedRow(line.trim(), ""));
    }
  }
  return rows;
}

/**
 * The rows with `pasted` put in at `index`: they REPLACE the row there when it is empty (nothing in either
 * cell — a heading with text is not empty), otherwise they go right AFTER it. An index that is not a row
 * appends. The table never passes SPEC_ROWS_LIMIT: pasted rows that do not fit are left out, the rows that
 * were already there are never cut.
 */
export function pasteSpecRows(rows: readonly SpecRow[], index: number, pasted: readonly SpecRow[]): SpecRow[] {
  const target = rows[index];
  const replaces = target !== undefined && isBlank(text(target.label)) && isBlank(text(target.value));
  const keptBefore = target === undefined ? rows.length : replaces ? index : index + 1;
  const keptAfter = target === undefined ? rows.length : index + 1;
  const room = Math.max(0, SPEC_ROWS_LIMIT - (rows.length - (replaces ? 1 : 0)));
  return [...rows.slice(0, keptBefore), ...pasted.slice(0, room).map((row) => ({ ...row })), ...rows.slice(keptAfter)];
}

/** The rows with the one at `index` moved by `delta` places (-1 = up, 1 = down). Past either end, or a row that is not there: nothing moves. */
export function moveSpecRow(rows: readonly SpecRow[], index: number, delta: number): SpecRow[] {
  const next = [...rows];
  const to = index + delta;
  if (index < 0 || index >= next.length || to < 0 || to >= next.length) return next;
  const [moved] = next.splice(index, 1);
  next.splice(to, 0, moved);
  return next;
}

/** The rows without the one at `index`. A table is never left with no row: removing the last one leaves ONE empty row. */
export function removeSpecRow(rows: readonly SpecRow[], index: number): SpecRow[] {
  const next = rows.filter((_, i) => i !== index);
  return next.length === 0 ? [emptySpecRow()] : next;
}

/** The rows with `row` put right after the one at `index` (at the end for an index past it, at the start for one before it). */
export function insertSpecRowAfter(rows: readonly SpecRow[], index: number, row: SpecRow): SpecRow[] {
  const at = Math.min(Math.max(index + 1, 0), rows.length);
  return [...rows.slice(0, at), row, ...rows.slice(at)];
}

/** The rows with the one at `index` changed by `patch` (the other rows are the same objects). A row that is not there: nothing changes. */
export function updateSpecRow(rows: readonly SpecRow[], index: number, patch: Partial<SpecRow>): SpecRow[] {
  return rows.map((row, i) => (i === index ? { ...row, ...patch } : row));
}

/**
 * What a VISITOR sees of the table: a row with nothing in either cell is dropped, and so is a heading with no
 * text (its value does not count). Data from outside is tolerated, never thrown at: what is not a row is
 * dropped, and a cell that is not text is empty.
 */
export function shownSpecRows(rows: readonly SpecRow[] | undefined): SpecRow[] {
  if (!Array.isArray(rows)) return [];
  const shown: SpecRow[] = [];
  for (const row of rows as readonly unknown[]) {
    if (!isRowObject(row)) continue;
    const label = text(row.label);
    const value = text(row.value);
    if (row.heading === true) {
      if (!isBlank(label)) shown.push({ label, value, heading: true });
    } else if (!isBlank(label) || !isBlank(value)) {
      shown.push({ label, value });
    }
  }
  return shown;
}

/** How many rows have something in them — the rows a visitor would see (the number the delete question gives). */
export function specRowsWithContent(rows: readonly SpecRow[] | undefined): number {
  return shownSpecRows(rows).length;
}
