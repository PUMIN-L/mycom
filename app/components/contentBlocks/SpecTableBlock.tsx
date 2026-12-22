"use client";
import { useEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent } from "react";
import type { ContentBlock, SpecRow } from "../../lib/types";
import {
  SPEC_LABEL_LIMIT,
  SPEC_ROWS_LIMIT,
  SPEC_VALUE_LIMIT,
  emptySpecHeading,
  emptySpecRow,
  insertSpecRowAfter,
  moveSpecRow,
  parseSpecPaste,
  pasteSpecRows,
  removeSpecRow,
  shownSpecRows,
  updateSpecRow,
} from "./specTable";

export interface SpecTableBlockProps {
  block: ContentBlock;
  /** Edit mode: an input pair per row and the buttons. Off = the table a visitor sees. */
  editing: boolean;
  /** A change (edit mode): merge `updates` — `{ specRows }` — into the block with this id. The page does it. */
  onUpdateBlock: (id: string, updates: Partial<ContentBlock>) => void;
}

/**
 * The "ตารางสเปก" block (editor step 4.1): a product's specifications as a two-column table, หัวข้อ and ค่า,
 * with optional group-heading rows. It keeps no data of its own — the rows are the block's `specRows`, and every
 * change goes out as `onUpdateBlock(block.id, { specRows })`.
 *
 * Edit mode is an input pair per row (a heading row is one wide input), ▲ ▼ ✕ on every row, two add buttons, Enter to
 * move on, and a paste of several rows from Excel or a web page that becomes several rows. View mode — a visitor,
 * the admin's own view and the editors' preview — is the table, or nothing when nothing is filled in.
 */
export default function SpecTableBlock({ block, editing, onUpdateBlock }: SpecTableBlockProps) {
  return editing ? (
    <SpecTableEditor block={block} onUpdateBlock={onUpdateBlock} />
  ) : (
    <SpecTableView rows={block.specRows} />
  );
}

// ─── what a visitor sees ─────────────────────────────────────────────────────

const ROW_CLASS = "border-b border-gray-100 last:border-b-0";
const CELL_CLASS = "px-4 py-2.5 align-top text-gray-900 wrap-break-word";

/** The table. The texts are React text (escaped) — never HTML. The stripes count from the top of each group, so they
 *  start again after a heading. */
function SpecTableView({ rows }: { rows: SpecRow[] | undefined }) {
  const shown = shownSpecRows(rows);
  if (shown.length === 0) return null;

  const striped: boolean[] = [];
  let sinceHeading = 0;
  for (const row of shown) {
    sinceHeading = row.heading ? 0 : sinceHeading + 1;
    striped.push(!row.heading && sinceHeading % 2 === 0);
  }

  return (
    <div className="overflow-x-auto rounded-xl border border-gray-200">
      <table className="w-full border-collapse text-left text-sm sm:text-base">
        <tbody>
          {shown.map((row, i) =>
            row.heading ? (
              <tr key={i}>
                <th scope="colgroup" colSpan={2} className="bg-orange-50 px-4 py-2 text-left font-bold text-orange-800">
                  {row.label}
                </th>
              </tr>
            ) : (
              <tr key={i} className={striped[i] ? `${ROW_CLASS} bg-gray-50` : ROW_CLASS}>
                {row.label.trim() === "" ? (
                  <td colSpan={2} className={CELL_CLASS}>
                    {row.value}
                  </td>
                ) : (
                  <>
                    <th scope="row" className="w-2/5 sm:w-1/3 px-4 py-2.5 align-top font-semibold text-gray-700 wrap-break-word">
                      {row.label}
                    </th>
                    <td className={CELL_CLASS}>{row.value}</td>
                  </>
                )}
              </tr>
            )
          )}
        </tbody>
      </table>
    </div>
  );
}

// ─── what the admin edits ────────────────────────────────────────────────────

const INPUT_CLASS =
  "block w-full min-w-0 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:outline-none focus:border-orange-400";
const HEADING_INPUT_CLASS =
  "block w-full min-w-0 rounded-lg border border-orange-200 bg-orange-50 px-3 py-2 text-sm font-semibold text-orange-800 placeholder:font-normal focus:outline-none focus:border-orange-400";
// The row's ▲ ▼ ✕: 28 px (as the gallery's), never shrinking, so the three stay in one row on a phone.
const ROW_BUTTON_CLASS = "flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold transition";
const MOVE_BUTTON_CLASS = `${ROW_BUTTON_CLASS} border border-gray-200 bg-white text-gray-500 hover:bg-orange-50 hover:text-orange-600 disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-white disabled:hover:text-gray-500`;
const REMOVE_BUTTON_CLASS = `${ROW_BUTTON_CLASS} bg-red-100 text-red-500 hover:bg-red-500 hover:text-white`;
const ADD_BUTTON_CLASS =
  "rounded-lg border-2 border-dashed border-gray-300 px-3 py-1.5 text-sm font-semibold text-gray-600 transition hover:border-orange-400 hover:bg-orange-50 hover:text-orange-600 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-gray-300 disabled:hover:bg-transparent disabled:hover:text-gray-600";

// The placeholders say what an empty box is — the column heads are hidden on a phone, so every row has them. The FIRST
// row shows examples; any other row names its box.
const FIRST_ROW_LABEL_HINT = "เช่น พิกัดน้ำหนัก";
const FIRST_ROW_VALUE_HINT = "เช่น 220 g";
const FIRST_HEADING_HINT = "เช่น ข้อมูลทั่วไป";
const LABEL_HINT = "หัวข้อ";
const VALUE_HINT = "ค่า";
const HEADING_HINT = "หัวข้อกลุ่ม";
// Each row is one unit on a phone (the inputs of a pair stack, so without a rule the rows blur into one column of
// identical boxes): a thin divider under it and more room between rows (the list's gap-3) than inside a pair (gap-1.5).
// The divider and the padding are for below sm only — from sm the rows sit side by side as they always did — and not
// for the last row, which has the add buttons under it.
const ROW_BOX_CLASS = "flex items-center gap-2 border-b border-gray-200 pb-3 last:border-b-0 last:pb-0 sm:border-b-0 sm:pb-0";
const PASTE_HINT = "คัดลอกหลายแถวจาก Excel หรือเว็บ แล้ววางในช่องไหนก็ได้ ระบบจะแยกเป็นแถวให้";
const FULL_TITLE = `ครบ ${SPEC_ROWS_LIMIT} แถวแล้ว`;

/** A control of a row the cursor can be sent to. A heading's one input is its "label". */
type Control = "label" | "value" | "up" | "down" | "remove";
interface FocusTarget {
  index: number;
  control: Control;
}

// Rows have no id of their own, so the editor gives each a local key: a row moved with ▲ ▼ takes its inputs with
// it (the cursor and what is typed stay with the row), where an index key would leave them on the place.
let lastRowKey = 0;
const newRowKey = (): string => `spec-row-${(lastRowKey += 1)}`;

/** The control with this data attribute pair inside `root`. */
function findControl(root: HTMLElement | null, index: number, control: Control): HTMLElement | null {
  return root?.querySelector<HTMLElement>(`[data-spec-row="${index}"][data-spec-control="${control}"]`) ?? null;
}

function SpecTableEditor({ block, onUpdateBlock }: Pick<SpecTableBlockProps, "block" | "onUpdateBlock">) {
  // A block with no rows still shows ONE empty row — nothing is written until the admin types in it.
  const rows: SpecRow[] = Array.isArray(block.specRows) && block.specRows.length > 0 ? block.specRows : [emptySpecRow()];
  const full = rows.length >= SPEC_ROWS_LIMIT;

  const [keys, setKeys] = useState<string[]>(() => rows.map(newRowKey));
  // The page handed over a different number of rows than the editor made keys for (a block loaded, a table swapped):
  // all the keys are made again (state adjusted while rendering, as ContentBlockList does — no effect).
  let rowKeys = keys;
  if (keys.length !== rows.length) {
    rowKeys = rows.map(newRowKey);
    setKeys(rowKeys);
  }

  const rootRef = useRef<HTMLDivElement>(null);
  // Where the cursor goes once the page has drawn the rows the next change makes (a new row does not exist yet).
  const focusAfter = useRef<FocusTarget | null>(null);
  useEffect(() => {
    const target = focusAfter.current;
    if (!target) return;
    focusAfter.current = null;
    let element = findControl(rootRef.current, target.index, target.control);
    // An arrow that cannot move any more (the row is now first or last) hands the cursor to the other one.
    if (element instanceof HTMLButtonElement && element.disabled) {
      element = findControl(rootRef.current, target.index, target.control === "up" ? "down" : "up");
    }
    element?.focus();
  });

  /** Hand the new rows (and the keys that go with them) to the page; `focus` is where the cursor goes after. */
  const commit = (next: SpecRow[], nextKeys: string[] = rowKeys, focus: FocusTarget | null = null) => {
    focusAfter.current = focus;
    if (nextKeys !== rowKeys) setKeys(nextKeys);
    onUpdateBlock(block.id, { specRows: next });
  };

  /** A new row right after row `index`, the cursor in its first input. At 200 rows nothing is added. */
  const addAfter = (index: number, row: SpecRow) => {
    if (full) return;
    const at = index + 1;
    commit(
      insertSpecRowAfter(rows, index, row),
      [...rowKeys.slice(0, at), newRowKey(), ...rowKeys.slice(at)],
      { index: at, control: "label" }
    );
  };

  const move = (index: number, delta: -1 | 1, control: "up" | "down", button: HTMLButtonElement) => {
    const to = index + delta;
    if (to < 0 || to >= rows.length) return;
    const nextKeys = [...rowKeys];
    [nextKeys[index], nextKeys[to]] = [nextKeys[to], nextKeys[index]];
    // The cursor follows the button that was pressed, to where its row is now. (Moving the row's inputs may drop it;
    // and a button pressed without the cursor on it — Safari does not focus a clicked button — is not given it.)
    const hadCursor = document.activeElement === button;
    commit(moveSpecRow(rows, index, delta), nextKeys, hadCursor ? { index: to, control } : null);
  };

  const remove = (index: number, button: HTMLButtonElement) => {
    const next = removeSpecRow(rows, index);
    const nextKeys = rows.length === 1 ? [newRowKey()] : rowKeys.filter((_, i) => i !== index);
    // The pressed ✕ goes with its row: the cursor goes to the label of the row that took its place (or the last one).
    const hadCursor = document.activeElement === button;
    commit(next, nextKeys, hadCursor ? { index: Math.min(index, next.length - 1), control: "label" } : null);
  };

  const paste = (event: ClipboardEvent<HTMLInputElement>, index: number) => {
    const parsed = parseSpecPaste(event.clipboardData?.getData("text/plain") ?? "");
    if (parsed === null) return; // one cell, or no text: the browser pastes it into this input as usual
    event.preventDefault();
    const next = pasteSpecRows(rows, index, parsed);
    // The row pasted into keeps its key (it was replaced, or it stays above); the rows that are new get new ones.
    const added = Math.max(0, next.length - rows.length);
    const nextKeys = [
      ...rowKeys.slice(0, index + 1),
      ...Array.from({ length: added }, newRowKey),
      ...rowKeys.slice(index + 1),
    ];
    commit(next, nextKeys);
  };

  /** Enter moves on and never submits anything: from a label to its value; from a value (or a heading) to a new row. */
  const keyDown = (event: KeyboardEvent<HTMLInputElement>, index: number, isLabelOfPair: boolean) => {
    // Enter that only confirms a word of an input method (Thai, Chinese, Japanese) is the method's own.
    if (event.key !== "Enter" || event.nativeEvent.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    if (isLabelOfPair) {
      findControl(rootRef.current, index, "value")?.focus();
      return;
    }
    addAfter(index, emptySpecRow());
  };

  return (
    <div ref={rootRef} className="flex flex-col gap-2">
      {/* The column heads. Below sm the two inputs of a row stack, so there is no column to head. */}
      <div className="hidden gap-2 sm:flex" aria-hidden="true">
        <div className="flex min-w-0 flex-1 gap-2">
          <span className="w-2/5 shrink-0 text-xs font-semibold text-gray-500">หัวข้อ</span>
          <span className="min-w-0 flex-1 text-xs font-semibold text-gray-500">ค่า</span>
        </div>
        <div className="w-23 shrink-0" />
      </div>

      {/* The rows are the ONLY children of this list, so the rules of a row's box cannot reach the column heads or the add
          buttons that sit beside it in the root. */}
      <div data-testid="spec-rows" className="flex flex-col gap-3 sm:gap-2">
        {rows.map((row, i) => {
          const n = i + 1;
          return (
            <div key={rowKeys[i]} data-testid="spec-row" className={ROW_BOX_CLASS}>
              {row.heading ? (
                <div className="min-w-0 flex-1">
                  <input
                    type="text"
                    value={row.label}
                    maxLength={SPEC_LABEL_LIMIT}
                    data-spec-row={i}
                    data-spec-control="label"
                    aria-label={`หัวข้อกลุ่มแถวที่ ${n}`}
                    placeholder={i === 0 ? FIRST_HEADING_HINT : HEADING_HINT}
                    autoComplete="off"
                    onChange={(e) => commit(updateSpecRow(rows, i, { label: e.target.value }))}
                    onKeyDown={(e) => keyDown(e, i, false)}
                    onPaste={(e) => paste(e, i)}
                    className={HEADING_INPUT_CLASS}
                  />
                </div>
              ) : (
                <div className="flex min-w-0 flex-1 flex-col gap-1.5 sm:flex-row sm:gap-2">
                  <input
                    type="text"
                    value={row.label}
                    maxLength={SPEC_LABEL_LIMIT}
                    data-spec-row={i}
                    data-spec-control="label"
                    aria-label={`หัวข้อแถวที่ ${n}`}
                    placeholder={i === 0 ? FIRST_ROW_LABEL_HINT : LABEL_HINT}
                    autoComplete="off"
                    onChange={(e) => commit(updateSpecRow(rows, i, { label: e.target.value }))}
                    onKeyDown={(e) => keyDown(e, i, true)}
                    onPaste={(e) => paste(e, i)}
                    className={`${INPUT_CLASS} sm:w-2/5 sm:shrink-0`}
                  />
                  <input
                    type="text"
                    value={row.value}
                    maxLength={SPEC_VALUE_LIMIT}
                    data-spec-row={i}
                    data-spec-control="value"
                    aria-label={`ค่าแถวที่ ${n}`}
                    placeholder={i === 0 ? FIRST_ROW_VALUE_HINT : VALUE_HINT}
                    autoComplete="off"
                    onChange={(e) => commit(updateSpecRow(rows, i, { value: e.target.value }))}
                    onKeyDown={(e) => keyDown(e, i, false)}
                    onPaste={(e) => paste(e, i)}
                    className={`${INPUT_CLASS} sm:flex-1`}
                  />
                </div>
              )}
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  data-spec-row={i}
                  data-spec-control="up"
                  onClick={(e) => move(i, -1, "up", e.currentTarget)}
                  disabled={i === 0}
                  title={`เลื่อนแถวที่ ${n} ขึ้น`}
                  aria-label={`เลื่อนแถวที่ ${n} ขึ้น`}
                  className={MOVE_BUTTON_CLASS}
                >
                  ▲
                </button>
                <button
                  type="button"
                  data-spec-row={i}
                  data-spec-control="down"
                  onClick={(e) => move(i, 1, "down", e.currentTarget)}
                  disabled={i === rows.length - 1}
                  title={`เลื่อนแถวที่ ${n} ลง`}
                  aria-label={`เลื่อนแถวที่ ${n} ลง`}
                  className={MOVE_BUTTON_CLASS}
                >
                  ▼
                </button>
                <button
                  type="button"
                  data-spec-row={i}
                  data-spec-control="remove"
                  onClick={(e) => remove(i, e.currentTarget)}
                  title={`ลบแถวที่ ${n}`}
                  aria-label={`ลบแถวที่ ${n}`}
                  className={REMOVE_BUTTON_CLASS}
                >
                  ✕
                </button>
              </div>
            </div>
          );
        })}
      </div>

      <div className="mt-1 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => addAfter(rows.length - 1, emptySpecRow())}
          disabled={full}
          title={full ? FULL_TITLE : undefined}
          className={ADD_BUTTON_CLASS}
        >
          + เพิ่มแถว
        </button>
        <button
          type="button"
          onClick={() => addAfter(rows.length - 1, emptySpecHeading())}
          disabled={full}
          title={full ? FULL_TITLE : undefined}
          className={ADD_BUTTON_CLASS}
        >
          + เพิ่มหัวข้อกลุ่ม
        </button>
      </div>
      <p className="text-xs text-gray-500">{PASTE_HINT}</p>
    </div>
  );
}
