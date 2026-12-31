/**
 * The pure half of "เปลี่ยนคำนี้…" on /customers: what the screen works out from
 * the search rows (the live preview, who can be ticked, how many are going to
 * change) and what it makes of the server's answers (the result strip, the
 * undo). No DOM, no fetch — `CustomerNoteSearchPanel` draws, this decides.
 *
 * IMPORTS ONLY PURE MODULES (`noteSearch`, `htmlTags`), so it is safe in a
 * client bundle, and so the browser computes the new note with the SAME
 * `planReplace` the server writes with.
 *
 * `previewNoteChange` NEVER THROWS. It is called while the panel renders, for up
 * to 100 customers, on every keystroke of the new word. A spent time budget or a
 * bug in a pattern comes back as `{ ok: false, message }` — a Thai sentence the
 * bar can show — and not as an error that blanks the page.
 */
import { containsHtmlTag } from "./htmlTags";
import {
  NoteScanBudgetError,
  createScanBudget,
  noteLengthRefusal,
  planReplace,
} from "./noteSearch";
import type { NoteMatcher, NoteScanBudget, ReplacePlan } from "./noteSearch";

// ── The preview ──────────────────────────────────────────────────────────────

/** What the screen knows about one customer from the search. */
export interface ChangeRowInput {
  customerId: string;
  customerName: string;
  /** The note as the search read it — also what goes back as `expectedNote`. */
  note: string;
}

/**
 * What the change would do to one customer:
 *   • `change`   — at least one occurrence will be replaced, and the result fits;
 *   • `nothing`  — nothing to change (every occurrence is already part of the new
 *                  word, or the word is no longer in the note);
 *   • `too_long` — the new note would pass the note ceiling (`CUSTOMER_NOTE_MAX_LENGTH`);
 *   • `unsafe`   — too many occurrences, an over-long note: the system will not
 *                  change this one.
 */
export type RowChangeStatus = "change" | "nothing" | "too_long" | "unsafe";

export interface RowChange {
  customerId: string;
  status: RowChangeStatus;
  plan: ReplacePlan;
  /** Thai, for `too_long` and `unsafe`; null otherwise. */
  reason: string | null;
}

export type NoteChangePreview =
  | { ok: true; rows: RowChange[] }
  | { ok: false; message: string };

const UNSAFE_REASON =
  "ระบบไม่เปลี่ยนรายนี้ให้ (เจอคำนี้มากผิดปกติ หรือบันทึกยาวเกินกว่าจะทำอย่างปลอดภัย) " +
  "กรุณาเปิดแก้ในหน้าต่างลูกค้าเอง";

const PREVIEW_FAILED =
  "คำนวณตัวอย่างไม่สำเร็จ ระบบจึงยังไม่เปลี่ยนอะไรให้ กรุณาลองพิมพ์คำใหม่อีกครั้ง หรือค้นใหม่";

/**
 * The verdict for every row, in the order given, computed with `planReplace` and
 * ONE shared time budget for the whole pass (a hundred merely-slow notes are
 * caught by a shared budget and by nothing else).
 */
export function previewNoteChange(
  rows: readonly ChangeRowInput[],
  matcher: NoteMatcher,
  replacement: string,
  options?: { budget?: NoteScanBudget }
): NoteChangePreview {
  try {
    const budget = options?.budget ?? createScanBudget();
    const out: RowChange[] = [];
    for (const row of rows) {
      const plan = planReplace(row.note, matcher, replacement, {
        budget,
        label: row.customerName || null,
      });
      if (plan.next === null) {
        out.push({ customerId: row.customerId, status: "unsafe", plan, reason: UNSAFE_REASON });
      } else if (plan.changed === 0) {
        out.push({ customerId: row.customerId, status: "nothing", plan, reason: null });
      } else {
        const tooLong = noteLengthRefusal(plan.next);
        out.push({
          customerId: row.customerId,
          status: tooLong ? "too_long" : "change",
          plan,
          reason: tooLong,
        });
      }
    }
    return { ok: true, rows: out };
  } catch (error) {
    if (error instanceof NoteScanBudgetError) return { ok: false, message: error.message };
    return { ok: false, message: PREVIEW_FAILED };
  }
}

/** Can this row be ticked? With no verdict yet — the new word is still being
 *  typed — every row can. */
export function rowSelectable(change: RowChange | undefined): boolean {
  return !change || change.status === "change";
}

export interface ChangeTotals {
  /** Customers that will change: ticked, and with something to change. */
  customers: number;
  /** Occurrences that will be replaced in them. */
  occurrences: number;
  /** Occurrences in them that are left alone (already the new word). */
  skipped: number;
}

/** The numbers the confirm line states, for the ticked rows only. */
export function totalsOf(rows: readonly RowChange[], selected: ReadonlySet<string>): ChangeTotals {
  const totals: ChangeTotals = { customers: 0, occurrences: 0, skipped: 0 };
  for (const row of rows) {
    if (row.status !== "change" || !selected.has(row.customerId)) continue;
    totals.customers += 1;
    totals.occurrences += row.plan.changed;
    totals.skipped += row.plan.skipped;
  }
  return totals;
}

/**
 * `sanitizePlainText` runs on the server before the new word is written. It
 * keeps `&`, `<` and `>` as typed but REMOVES a real HTML tag ("<b>…</b>",
 * "<img …>" — the rule is `containsHtmlTag` in lib/htmlTags.ts, the very one the
 * server saves by), which would make the stored text differ from what the screen
 * previewed, so that case is announced rather than discovered afterwards. An
 * HTML character reference typed literally ("&amp;", "&#60;") is also read as
 * the character it names. Anything else — "5 < 10", "A&B", a model "PS<B-200" —
 * is stored exactly as typed and needs no warning.
 */
export function replacementNeedsWarning(replacement: string): boolean {
  return (
    containsHtmlTag(replacement) ||
    /&(#[0-9]+|#x[0-9a-f]+|[a-z][a-z0-9]*);/i.test(replacement)
  );
}

// ── What the server answered ─────────────────────────────────────────────────
//
// Mirrors of `NoteReplaceReport` / `NoteUndoReport` in the `server-only` store,
// declared here for the same reason `CustomerNoteSearchRow` is declared in the
// panel: a client component cannot import that module.

export interface ReplaceResultWire {
  customerId: string;
  customerName: string;
  status: "replaced" | "unchanged" | "refused";
  matchCount: number;
  resultLength: number;
  code: string | null;
  reason: string;
  revisionId: string | null;
  note: string | null;
}

export interface ReplaceReportWire {
  replacedCount: number;
  unchangedCount: number;
  refusedCount: number;
  results: ReplaceResultWire[];
}

export interface UndoResultWire {
  customerId: string;
  customerName: string;
  status: "restored" | "refused";
  code: string | null;
  reason: string;
}

export interface UndoReportWire {
  restoredCount: number;
  refusedCount: number;
  results: UndoResultWire[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** A report, as opposed to an error body — the route answers a 400 with the
 *  SAME shape when every customer was refused. */
export function isReplaceReport(data: unknown): data is ReplaceReportWire {
  return isRecord(data) && Array.isArray(data.results) && typeof data.replacedCount === "number";
}

export function isUndoReport(data: unknown): data is UndoReportWire {
  return isRecord(data) && Array.isArray(data.results) && typeof data.restoredCount === "number";
}

// ── The result strip ─────────────────────────────────────────────────────────

/** What "เลิกทำ" sends for one customer. */
export interface UndoItem {
  customerId: string;
  revisionId: string;
  /** The note the change wrote. */
  expectedNote: string;
}

export interface RefusedLine {
  customerId: string;
  name: string;
  reason: string;
}

/** The line under the search box after a change, or after its undo. */
export interface ChangeStrip {
  kind: "changed" | "undone";
  /** Customers changed (kind "changed") or put back (kind "undone"). */
  count: number;
  /** Customers where there was nothing to change. */
  unchanged: number;
  /** Every refused customer, by name, with the reason. */
  refused: RefusedLine[];
  /** What "เลิกทำ" would send — only the customers that were changed, and only
   *  those the server gave a snapshot for. Empty once undone. */
  undo: UndoItem[];
}

function refusedLines(
  results: ReadonlyArray<{ customerId: string; customerName: string; status: string; reason: string }>,
  nameOf: (customerId: string) => string
): RefusedLine[] {
  return results
    .filter((r) => r.status === "refused")
    .map((r) => ({
      customerId: r.customerId,
      name: r.customerName || nameOf(r.customerId) || "(ไม่ทราบชื่อ)",
      reason: r.reason,
    }));
}

/** `nameOf` is the name the SCREEN has for a customer — the server leaves it
 *  empty for a customer it could not find. */
export function stripFromReplaceReport(
  report: ReplaceReportWire,
  nameOf: (customerId: string) => string
): ChangeStrip {
  const undo: UndoItem[] = [];
  let count = 0;
  let unchanged = 0;
  for (const r of report.results) {
    if (r.status === "unchanged") unchanged += 1;
    if (r.status !== "replaced") continue;
    count += 1;
    if (typeof r.revisionId === "string" && r.revisionId !== "" && typeof r.note === "string") {
      undo.push({ customerId: r.customerId, revisionId: r.revisionId, expectedNote: r.note });
    }
  }
  return { kind: "changed", count, unchanged, refused: refusedLines(report.results, nameOf), undo };
}

export function stripFromUndoReport(
  report: UndoReportWire,
  nameOf: (customerId: string) => string
): ChangeStrip {
  return {
    kind: "undone",
    count: report.results.filter((r) => r.status === "restored").length,
    unchanged: 0,
    refused: refusedLines(report.results, nameOf),
    undo: [],
  };
}
