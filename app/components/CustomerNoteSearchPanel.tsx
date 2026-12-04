"use client";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import {
  NOTE_MATCH_SAMPLE_CAP,
  NOTE_REPLACEMENT_MAX_LENGTH,
  NOTE_SEARCH_TERM_MAX_LENGTH,
  buildMatcher,
  validateReplacement,
} from "../lib/noteSearch";
import type { NoteMatch } from "../lib/noteSearch";
import {
  isReplaceReport,
  isUndoReport,
  previewNoteChange,
  replacementNeedsWarning,
  rowSelectable,
  stripFromReplaceReport,
  stripFromUndoReport,
  totalsOf,
} from "../lib/noteChange";
import type { ChangeStrip, NoteChangePreview, RowChange } from "../lib/noteChange";
import ConfirmDialog from "./ConfirmDialog";
import NoteChangeRowCell from "./NoteChangeRowCell";
import NoteChangeStripView from "./NoteChangeStrip";

/**
 * ค้นหาในบันทึกลูกค้า — the search block on /customers, and the guided word
 * change that starts from its results.
 *
 * TWO BEATS, AND THE FIRST WRITES NOTHING.
 *
 *   1. SEARCH. You type a word and it lists every customer whose "บันทึกลูกค้า"
 *      contains it, with the text around each hit. Only GET requests to
 *      `/api/customers/note-search`. A note saved in the customer window opened
 *      from a result bumps `refreshKey` and the panel searches again, so the row
 *      shows the new note or drops off the list.
 *   2. CHANGE — only when "เปลี่ยนคำนี้…" is pressed. A bar appears
 *      ("เปลี่ยน “เวอร์” เป็น [ … ]"), every row that would change gets a
 *      checkbox and a live preview of its own text (old word struck through in
 *      red, new word in green), and "เปลี่ยน N ราย" asks one short question
 *      before POSTing to `/api/customers/note-replace`. Afterwards a strip says
 *      how many changed, names every customer that could not be, and offers
 *      "เลิกทำ" (POST `/api/customers/note-replace/undo`), which puts back
 *      every customer just changed EXCEPT one whose note was edited since.
 *
 * (An earlier version of this panel had a "แทนที่ด้วย" box open all the time and
 * a dialog full of before → after text; it was removed on 2026-12-04 and this is
 * its guided replacement: nothing to type or tick until the button is pressed,
 * the preview sits in the rows, and the change can be undone.)
 *
 * WHAT IT IS NOT: it is not the customer list's existing search. The box at the
 * top of that tab searches ชื่อลูกค้า / ชื่อบริษัท, it filters the list that is
 * already on screen, and this panel does not touch it — different control,
 * different columns, different data.
 *
 * THE RULES THAT SHAPE THIS FILE
 *
 * 1. THE RULES ABOUT WHAT MAY BE SEARCHED OR CHANGED ARE NOT REIMPLEMENTED HERE.
 *    `buildMatcher`, `validateReplacement` and (through `previewNoteChange`)
 *    `planReplace` from `app/lib/noteSearch.ts` are the very functions the
 *    routes call, in modules that import nothing server-only, so the screen can
 *    never state one rule while the server enforces another — and the new note
 *    the preview shows is the new note the server writes.
 *
 * 2. EVERYTHING FROM A NOTE IS RENDERED AS TEXT. A customer note is a years-long
 *    call log typed by hand; it may contain `<`, `>` or something that reads as a
 *    tag, and so may the new word typed into the bar.
 *    `dangerouslySetInnerHTML` appears NOWHERE in this file or in the pieces it
 *    draws with (NoteChangeRowCell, NoteChangeStrip). Highlighting slices the
 *    snippet at the offsets the server computed and puts the middle in a
 *    `<mark>` — React text children, escaped like any other text.
 *
 * 3. NOTHING COMPUTED IN RENDER MAY THROW. The preview is worked out for every
 *    row on every keystroke; `previewNoteChange` returns a Thai message instead
 *    of throwing, the bar shows it and the button stays disabled.
 *
 * 4. THE PROPS ARE HELD IN REFS so the debounce effect stays stable — see the
 *    comment above `onToastRef`.
 *
 * (There is no "ทั้งคำ" toggle, on purpose: JavaScript's `\b` is defined on the
 * edges of `[A-Za-z0-9_]`, Thai has no spaces and no Thai character is in that
 * set, so `\bเวอร์เนีย\b` can never match. The same fact is why an occurrence
 * already inside the new word is skipped — see `planReplace`. See the note at
 * the end of this file for the `Aa` and `.*` buttons.)
 */

// ── The wire shapes ──────────────────────────────────────────────────────────
//
// Mirrors of what `app/lib/customerNoteSearchStore.ts` returns, declared here
// rather than imported: that module is `server-only`, and this file is a client
// component. Same reason `app/lib/taskBoard.ts` exists. `NoteMatch` itself IS
// imported, from the pure `noteSearch.ts`, because the snippet offsets are the
// part a mismatch would actually break. (The replace / undo answers are
// mirrored in `app/lib/noteChange.ts`.)

export interface CustomerNoteSearchRow {
  customerId: string;
  customerName: string;
  companyName: string;
  /** The whole note as the server read it. The table shows the snippets; the
   *  word change previews on it and sends it back as `expectedNote`, the note
   *  the admin was actually looking at. */
  note: string;
  matchCount: number;
  countCapped: boolean;
  matches: NoteMatch[];
}

export interface CustomerNoteSearchResponse {
  /** The term the route actually searched with, echoed back byte for byte. It
   *  is NOT reshaped on the way through: the route does not run the term
   *  through `sanitizePlainText`, which deletes tag-like substrings. */
  term: string;
  matchCase: boolean;
  useRegex: boolean;
  rows: CustomerNoteSearchRow[];
  total: number;
  /** Matching customers NOT in `rows`. Never hidden from the admin. */
  hidden: number;
  cap: number;
  totalMatches: number;
  /** Notes too long to scan safely, therefore NOT searched — reported, because
   *  an unsearched customer must not look like one with no matches. */
  skippedOversize: number;
}

/** Snippets shown per row in the results table. The server sends up to
 *  `NOTE_MATCH_SAMPLE_CAP`; the table shows the first two and says how many
 *  more there are, because a table cell that grows to five paragraphs stops
 *  being a table. */
export const ROW_SNIPPET_LIMIT = 2;

// ── Props ────────────────────────────────────────────────────────────────────

interface CustomerNoteSearchPanelProps {
  /** The page's shared toast. */
  onToast: (message: string, type: "success" | "error") => void;
  /** The way into a customer: the page opens its detail view, where the note
   *  is edited. */
  onOpenCustomer: (customerId: string) => void;
  onUnauthorized: () => void;
  /** Put the cursor in the search field on mount — /customers opens this
   *  block from a button, to search right away. */
  autoFocus?: boolean;
  /**
   * A counter the page bumps whenever what the results describe may have
   * changed behind the panel's back — a note saved in the customer window
   * opened from a result, a customer deleted. Each change searches the box's
   * term again, so the snippet updates or the row drops off.
   *
   * It re-searches ONLY what is already being searched: with an empty box (or a
   * term the matcher refuses) a bump sends no request, and a bump is one
   * search, never a loop — nothing in the panel changes it.
   */
  refreshKey?: number;
  /**
   * Called after a word change — or its undo — wrote at least one note. The page
   * re-reads its customer list with it: the customer window opened from the list
   * (and its edit form) would otherwise show the OLD note, and saving that form
   * would write the old note back over the change.
   */
  onNotesChanged?: () => void;
}

/** The state of "เปลี่ยนคำนี้…" while it is open; `null` = it is not. One object
 *  so that leaving change mode is one `setDraft(null)` from anywhere. */
interface ChangeDraft {
  /** The search term the change was started for. A result for another term (or
   *  none) closes the change instead of silently re-pointing it. */
  forTerm: string;
  /** The new word, as typed. */
  replacement: string;
  /** Rows the admin took the tick off. A row is ticked unless it is in here —
   *  so the choice survives a re-search and every edit of the new word. */
  unticked: ReadonlySet<string>;
  /** The "เปลี่ยน N ราย" question is open. */
  confirming: boolean;
}

export default function CustomerNoteSearchPanel({
  onToast,
  onOpenCustomer,
  onUnauthorized,
  autoFocus = false,
  refreshKey = 0,
  onNotesChanged,
}: CustomerNoteSearchPanelProps) {
  // ── The search control ────────────────────────────────────────────────────
  const [term, setTerm] = useState("");
  // `Aa` and `.*` are still wired end to end — through `buildMatcher`, the
  // route, the store and the response — but the two toggle buttons that set
  // them were taken off this screen in cd25fa9 ("Simplify customer note search
  // panel by removing header and buttons"), so from here they are read-only and
  // both stay off. Kept as state rather than folded into constants so restoring
  // the buttons is putting two `<ToggleButton>`s back, not re-threading the
  // flags. See the note at the end of this file.
  const [matchCase] = useState(false);
  const [useRegex] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // ── Results ───────────────────────────────────────────────────────────────
  const [result, setResult] = useState<CustomerNoteSearchResponse | null>(null);
  const [isSearching, setIsSearching] = useState(false);

  // ── The word change ───────────────────────────────────────────────────────
  const [draft, setDraft] = useState<ChangeDraft | null>(null);
  const [isChanging, setIsChanging] = useState(false);
  // The strip under the search box. Its own state, NOT part of `result` or
  // `draft`: it must outlive both — the list is searched again right after a
  // change, and "เลิกทำ" has to still be there afterwards.
  const [strip, setStrip] = useState<ChangeStrip | null>(null);
  const [isUndoing, setIsUndoing] = useState(false);
  // Bumped to search the box's term again (after a change, or its undo). Rides
  // the same debounce effect as `refreshKey`, so it is ONE request and a search
  // still in flight is aborted by it.
  const [searchTick, setSearchTick] = useState(0);
  const replacementInputId = useId();

  // ── Search ────────────────────────────────────────────────────────────────

  // THE PROPS ARE HELD IN REFS, AND THE REASON IS THE DEBOUNCE EFFECT BELOW.
  // `app/customers/page.tsx` passes `onToast={showToast}` — a plain function
  // re-declared on every render — and `onUnauthorized={() => …}`, an inline
  // arrow. With those in `runSearch`'s dependency list, `runSearch` was a new
  // function after ANY parent re-render, the auto-search effect tore itself
  // down and re-ran, and a search that was still in flight was aborted: the
  // parent's 3-second toast dismissal could cancel a request the admin was
  // waiting on.
  //
  // The refs are updated in an effect with no dependency array, so they are
  // current for every later call while `runSearch` itself stays stable for the
  // life of the component. A ref, not `useEffectEvent`: these are called from
  // an async function after an await, which is outside a render pass.
  const onToastRef = useRef(onToast);
  const onUnauthorizedRef = useRef(onUnauthorized);
  const onNotesChangedRef = useRef(onNotesChanged);
  useEffect(() => {
    onToastRef.current = onToast;
    onUnauthorizedRef.current = onUnauthorized;
    onNotesChangedRef.current = onNotesChanged;
  });

  const runSearch = useCallback(
    async (
      searchTerm: string,
      wantCase: boolean,
      wantRegex: boolean,
      options?: { signal?: AbortSignal }
    ) => {
      // The SAME validator the route runs. A refused pattern issues NO request
      // at all — and an empty term never falls through to an empty result set,
      // which would read as "this word appears in nobody's notes" instead of
      // "you have not searched yet".
      const built = buildMatcher({
        term: searchTerm,
        matchCase: wantCase,
        useRegex: wantRegex,
      });
      if (!built.ok) {
        setFormError(built.reason);
        setResult(null);
        setDraft(null);
        return;
      }
      setFormError(null);
      setIsSearching(true);
      try {
        const params = new URLSearchParams({ term: searchTerm });
        if (wantCase) params.set("matchCase", "1");
        if (wantRegex) params.set("useRegex", "1");
        // GET. There is no write on this path, in this component or behind it.
        const res = await fetch(`/api/customers/note-search?${params.toString()}`, {
          signal: options?.signal,
        });
        if (res.status === 401) {
          onUnauthorizedRef.current();
          return;
        }
        const data = await res.json().catch(() => null);
        if (!res.ok) {
          throw new Error(
            (data && typeof data.error === "string" && data.error) ||
              "ค้นหาคำในบันทึกลูกค้าไม่สำเร็จ"
          );
        }
        const response = data as CustomerNoteSearchResponse;
        setResult(response);
        // A change that is open survives a search of the SAME term (a note was
        // saved behind it — the preview is recomputed from the new rows) and
        // closes when there is nothing left to change or the term is another.
        setDraft((current) =>
          current && current.forTerm === response.term && response.rows.length > 0
            ? current
            : null
        );
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") return;
        const message =
          err instanceof Error ? err.message : "ค้นหาคำในบันทึกลูกค้าไม่สำเร็จ";
        setFormError(message);
        setResult(null);
        setDraft(null);
        onToastRef.current(message, "error");
      } finally {
        setIsSearching(false);
      }
    },
    // EMPTY ON PURPOSE, and it must stay that way: the only values this
    // closure took from props are read through refs. A prop added back into
    // this list re-creates `runSearch`, which re-fires the debounce effect on
    // every parent render — see the comment above the refs.
    []
  );

  /** Cancels the auto-search the debounce below has scheduled, if any. */
  const cancelPendingAutoSearchRef = useRef<(() => void) | null>(null);

  const handleSubmitSearch = (event: React.FormEvent) => {
    event.preventDefault();
    if (isSearching) return;
    // Typing started a 200 ms auto-search for this same term. Searching now
    // makes it a duplicate, so its timer is cancelled.
    cancelPendingAutoSearchRef.current?.();
    runSearch(term, matchCase, useRegex);
  };

  // ── Auto-search with 200ms debounce ──────────────────────────────────────
  //
  // Fires the search automatically after the user stops typing for 200ms,
  // so pressing the button is no longer required. The timer is cancelled on
  // every keystroke and on unmount, and skipped when the term is empty or
  // whitespace-only (an empty search is refused by buildMatcher anyway).
  //
  // `refreshKey` AND `searchTick` ARE IN THE DEPENDENCY LIST ON PURPOSE. They
  // are how the page ("a note behind these results was saved") and this panel
  // ("I just changed notes / undid that") say "search again": the effect runs
  // again and searches the box's term again. That is exactly one request, for
  // three reasons:
  //   • an empty box clears the results and sends nothing — a bump with nothing
  //     searched yet is free;
  //   • the cleanup aborts a search still in flight, which can only be
  //     describing the notes as they were BEFORE the save, and the new run
  //     replaces it;
  //   • nothing in this component changes `refreshKey`, and `searchTick` is
  //     bumped only from the end of a change or an undo, so neither can loop.
  useEffect(() => {
    const controller = new AbortController();

    if (term.trim() === "") {
      setResult(null);
      setFormError(null);
      setDraft(null);
      return;
    }

    const timeoutId = setTimeout(() => {
      cancelPendingAutoSearchRef.current = null;
      runSearch(term, matchCase, useRegex, { signal: controller.signal });
    }, 200);
    // Only the timer: once it has fired, the search is under way and is
    // aborted by the cleanup below, not by a press of Enter.
    cancelPendingAutoSearchRef.current = () => {
      clearTimeout(timeoutId);
      cancelPendingAutoSearchRef.current = null;
    };

    return () => {
      clearTimeout(timeoutId);
      controller.abort();
      cancelPendingAutoSearchRef.current = null;
    };
  }, [term, matchCase, useRegex, runSearch, refreshKey, searchTick]);

  // ── The change: what the screen works out ─────────────────────────────────

  const rows = useMemo(() => result?.rows ?? [], [result]);
  const changeOpen = draft !== null && result !== null && rows.length > 0;
  const replacement = draft?.replacement ?? "";

  // "" is a hint (type something — or delete by hand), not an error to shout
  // about; anything else the server would refuse is shown as one.
  const replacementProblem =
    changeOpen && result
      ? validateReplacement(replacement, result.term, {
          matchCase: result.matchCase,
          useRegex: result.useRegex,
        })
      : null;
  const wordHint = replacement === "" ? replacementProblem : null;
  const wordError = replacement === "" ? null : replacementProblem;

  // The new note for every row, computed with the SAME `planReplace` the server
  // writes with. Only for a valid word; `previewNoteChange` never throws.
  const preview = useMemo<NoteChangePreview | null>(() => {
    if (!changeOpen || result === null || replacementProblem !== null) return null;
    const built = buildMatcher({
      term: result.term,
      matchCase: result.matchCase,
      useRegex: result.useRegex,
    });
    if (!built.ok) return { ok: false, message: built.reason };
    return previewNoteChange(
      result.rows.map((row) => ({
        customerId: row.customerId,
        customerName: row.customerName,
        note: row.note,
      })),
      built.matcher,
      replacement
    );
  }, [changeOpen, result, replacement, replacementProblem]);

  const changeById = useMemo(() => {
    const map = new Map<string, RowChange>();
    if (preview?.ok) for (const change of preview.rows) map.set(change.customerId, change);
    return map;
  }, [preview]);

  const unticked = draft?.unticked;
  const selectableRows = rows.filter((row) => rowSelectable(changeById.get(row.customerId)));
  const tickedRows = changeOpen
    ? selectableRows.filter((row) => !unticked?.has(row.customerId))
    : [];
  const allTicked = selectableRows.length > 0 && tickedRows.length === selectableRows.length;
  const totals = preview?.ok
    ? totalsOf(preview.rows, new Set(tickedRows.map((row) => row.customerId)))
    : null;
  const canChange =
    changeOpen && replacementProblem === null && preview?.ok === true && tickedRows.length > 0;

  const nameOf = (customerId: string) =>
    rows.find((row) => row.customerId === customerId)?.customerName ?? "";

  const toggleRow = (customerId: string) =>
    setDraft((current) => {
      if (!current) return current;
      const next = new Set(current.unticked);
      if (next.has(customerId)) next.delete(customerId);
      else next.add(customerId);
      return { ...current, unticked: next };
    });

  const toggleAll = () =>
    setDraft((current) => {
      if (!current) return current;
      const next = new Set(current.unticked);
      for (const row of selectableRows) {
        if (allTicked) next.add(row.customerId);
        else next.delete(row.customerId);
      }
      return { ...current, unticked: next };
    });

  // ── The change: what it sends ─────────────────────────────────────────────

  const submitChange = async () => {
    if (!result || !draft || !canChange || isChanging) return;
    setIsChanging(true);
    try {
      const res = await fetch("/api/customers/note-replace", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          // The term the SERVER echoed, byte for byte, and the new word as
          // typed. `expectedNote` is the note the admin was looking at: the
          // server writes only where it is still exactly that.
          term: result.term,
          matchCase: result.matchCase,
          useRegex: result.useRegex,
          replacement: draft.replacement,
          items: tickedRows.map((row) => ({ customerId: row.customerId, expectedNote: row.note })),
        }),
      });
      if (res.status === 401) {
        onUnauthorizedRef.current();
        return;
      }
      const data = await res.json().catch(() => null);
      // A report — also on a 400, when EVERY customer was refused: the reasons
      // are the answer, and a bare error toast would hide which ones and why.
      if (isReplaceReport(data)) {
        const next = stripFromReplaceReport(data, nameOf);
        setStrip(next);
        setDraft(null);
        setSearchTick((tick) => tick + 1);
        if (next.count > 0) {
          onToastRef.current(
            `เปลี่ยนคำในบันทึกแล้ว ${next.count} ราย` +
              (next.refused.length > 0
                ? ` · ทำไม่ได้ ${next.refused.length} ราย (ดูรายชื่อใต้ช่องค้นหา)`
                : ""),
            "success"
          );
          onNotesChangedRef.current?.();
        } else {
          onToastRef.current("ไม่ได้เปลี่ยนรายใดเลย — ดูเหตุผลใต้ช่องค้นหา", "error");
        }
        return;
      }
      throw new Error(
        (data && typeof data.error === "string" && data.error) ||
          "แทนที่คำในบันทึกลูกค้าไม่สำเร็จ"
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : "แทนที่คำในบันทึกลูกค้าไม่สำเร็จ";
      onToastRef.current(message, "error");
      // Still in change mode with everything the admin set up, so a retry is
      // one click; only the question is closed.
      setDraft((current) => (current ? { ...current, confirming: false } : current));
    } finally {
      setIsChanging(false);
    }
  };

  const undoChange = async () => {
    if (!strip || strip.undo.length === 0 || isUndoing) return;
    setIsUndoing(true);
    try {
      const res = await fetch("/api/customers/note-replace/undo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: strip.undo }),
      });
      if (res.status === 401) {
        onUnauthorizedRef.current();
        return;
      }
      const data = await res.json().catch(() => null);
      if (isUndoReport(data)) {
        const next = stripFromUndoReport(data, nameOf);
        setStrip(next);
        setSearchTick((tick) => tick + 1);
        if (next.count > 0) {
          onToastRef.current(`เลิกทำแล้ว ${next.count} ราย`, "success");
          onNotesChangedRef.current?.();
        } else {
          onToastRef.current("ไม่ได้เลิกทำรายใดเลย — ดูเหตุผลใต้ช่องค้นหา", "error");
        }
        return;
      }
      throw new Error(
        (data && typeof data.error === "string" && data.error) ||
          "เลิกทำการเปลี่ยนคำในบันทึกไม่สำเร็จ"
      );
    } catch (err) {
      // The strip (and its เลิกทำ) stays: nothing was undone, so it can be tried again.
      const message =
        err instanceof Error ? err.message : "เลิกทำการเปลี่ยนคำในบันทึกไม่สำเร็จ";
      onToastRef.current(message, "error");
    } finally {
      setIsUndoing(false);
    }
  };

  // ── Render ────────────────────────────────────────────────────────────────

  const confirmMessage =
    result && totals
      ? `เปลี่ยน “${result.term}” เป็น “${replacement}” ใน ${totals.customers} ราย (${totals.occurrences} จุด)` +
        (totals.skipped > 0 ? ` — ข้าม ${totals.skipped} จุดที่เป็นคำใหม่อยู่แล้ว` : "")
      : "";

  return (
    <section
      className="mb-6 rounded-2xl border border-gray-200 bg-white shadow-sm"
      aria-label="ค้นหาคำในบันทึกลูกค้า"
    >

      <div className="px-6 py-5">
        <form onSubmit={handleSubmitSearch} className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={term}
            onChange={(e) => {
              setTerm(e.target.value);
              // Starting another search ends the change that was open on the
              // old one.
              setDraft(null);
            }}
            maxLength={NOTE_SEARCH_TERM_MAX_LENGTH}
            aria-label="คำที่ต้องการค้นในบันทึกลูกค้า"
            autoFocus={autoFocus}
            placeholder="พิมพ์คำที่ต้องการหาในบันทึกลูกค้า เช่น เวอร์เนีย"
            className="flex-1 min-w-[16rem] bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 focus:bg-white focus:ring-2 focus:ring-orange-500 outline-none transition-all"
          />
        </form>

        {formError && (
          <p
            role="alert"
            className="mt-3 text-sm text-red-700 bg-red-50 border border-red-100 rounded-xl px-4 py-3 whitespace-pre-wrap"
          >
            {formError}
          </p>
        )}

        {strip && (
          <NoteChangeStripView
            strip={strip}
            onUndo={undoChange}
            onDismiss={() => setStrip(null)}
            isUndoing={isUndoing}
          />
        )}
      </div>

      {result && (
        <div className="px-6 pb-6">
          {/* ── The count, and what is NOT on the screen ──────────────────── */}
          <div className="mb-4 flex flex-wrap items-start justify-between gap-3 text-sm text-gray-700">
            <div className="min-w-0">
              {result.total === 0 ? (
                <p className="text-gray-500">
                  ไม่พบคำว่า “{result.term}” ในบันทึกของลูกค้ารายใดเลย
                </p>
              ) : (
                <p>
                  พบใน <b>{result.total}</b> ราย รวม <b>{result.totalMatches}</b> จุด
                  {result.hidden > 0 && (
                    <span className="ml-1 text-amber-700 font-semibold">
                      · แสดงได้ {rows.length} ราย ยังมีอีก {result.hidden} ราย ที่ไม่ได้แสดง —
                      กรุณาระบุคำค้นให้แคบลงแล้วค้นอีกครั้ง
                    </span>
                  )}
                </p>
              )}
              {result.skippedOversize > 0 && (
                <p className="mt-1 text-amber-700">
                  มีบันทึกของ {result.skippedOversize} ราย ที่ยาวเกินกว่าจะค้นได้อย่างปลอดภัย ระบบจึง{" "}
                  <b>ไม่ได้ค้น</b> รายเหล่านั้น (ไม่ใช่ว่าไม่เจอ) กรุณาเปิดดูเองเป็นรายๆ
                </p>
              )}
            </div>

            {/* The second beat starts here, and only here: an outlined button,
                not a red one — nothing is touched until it is pressed, and
                nothing is written until the question after it is answered. */}
            {rows.length > 0 && !changeOpen && (
              <button
                type="button"
                onClick={() =>
                  setDraft({
                    forTerm: result.term,
                    replacement: "",
                    unticked: new Set(),
                    confirming: false,
                  })
                }
                className="shrink-0 rounded-xl border border-orange-400 bg-white px-4 py-2 text-sm font-semibold text-orange-600 transition hover:bg-orange-50"
              >
                เปลี่ยนคำนี้…
              </button>
            )}
          </div>

          {/* ── The bar: เปลี่ยน “เวอร์” เป็น [ … ] ───────────────────────── */}
          {changeOpen && (
            <div className="mb-4 rounded-xl border border-orange-200 bg-orange-50/40 px-4 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <label
                  htmlFor={replacementInputId}
                  className="text-sm font-semibold text-gray-800 break-words"
                >
                  เปลี่ยน “{result.term}” เป็น
                </label>
                <input
                  id={replacementInputId}
                  type="text"
                  value={replacement}
                  onChange={(e) => {
                    const value = e.target.value;
                    setDraft((current) => (current ? { ...current, replacement: value } : current));
                  }}
                  maxLength={NOTE_REPLACEMENT_MAX_LENGTH}
                  autoFocus
                  aria-invalid={wordError !== null}
                  placeholder="พิมพ์คำใหม่"
                  className="flex-1 min-w-[14rem] bg-white border border-gray-200 rounded-xl px-4 py-2 focus:ring-2 focus:ring-orange-500 outline-none transition-all"
                />
              </div>

              {wordHint && <p className="mt-2 text-xs text-gray-500">{wordHint}</p>}
              {wordError && (
                <p role="alert" className="mt-2 text-sm text-red-700">
                  {wordError}
                </p>
              )}
              {!wordError && preview && !preview.ok && (
                <p role="alert" className="mt-2 text-sm text-red-700 whitespace-pre-wrap">
                  {preview.message}
                </p>
              )}
              {replacementNeedsWarning(replacement) && (
                <p className="mt-2 text-xs text-amber-700">
                  คำใหม่นี้มีส่วนที่ดูเหมือนแท็ก HTML หรือรหัสอักขระ (เช่น {"&amp; หรือ &#60;"}) —
                  ระบบจะลบหรือแปลงส่วนนั้นก่อนบันทึก ผลจริงจึงอาจต่างจากตัวอย่างที่เห็น
                </p>
              )}
              {result.hidden > 0 && (
                <p className="mt-2 text-xs text-amber-700">
                  {`จะเปลี่ยนเฉพาะ ${rows.length} รายที่เห็นบนจอนี้ — อีก ${result.hidden} รายที่ไม่ได้แสดงจะไม่ถูกแตะ`}
                </p>
              )}
            </div>
          )}

          {rows.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead>
                  <tr className="bg-gray-50/50 text-gray-500 text-xs uppercase tracking-wider">
                    {changeOpen && (
                      <th className="px-4 py-3 rounded-l-xl">
                        <input
                          type="checkbox"
                          aria-label="เลือกทั้งหมด"
                          checked={allTicked}
                          disabled={selectableRows.length === 0}
                          onChange={toggleAll}
                          className="h-4 w-4 accent-orange-500"
                        />
                      </th>
                    )}
                    <th
                      className={`px-4 py-3 font-semibold whitespace-nowrap ${changeOpen ? "" : "rounded-l-xl"}`}
                    >
                      ชื่อลูกค้า
                    </th>
                    <th className="px-4 py-3 font-semibold whitespace-nowrap">บริษัท</th>
                    <th className="px-4 py-3 font-semibold whitespace-nowrap">จำนวนที่เจอ</th>
                    <th className="px-4 py-3 font-semibold">ข้อความรอบๆ คำที่เจอ</th>
                    <th className="px-4 py-3 font-semibold text-right rounded-r-xl whitespace-nowrap">
                      จัดการ
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {rows.map((row) => {
                    const change = changeOpen ? changeById.get(row.customerId) : undefined;
                    const selectable = rowSelectable(change);
                    const name = row.customerName || "(ไม่มีชื่อ)";
                    return (
                      <tr key={row.customerId} className="align-top hover:bg-gray-50/50 transition-colors">
                        {changeOpen && (
                          <td className="px-4 py-4">
                            <input
                              type="checkbox"
                              aria-label={`เลือก ${name}`}
                              checked={selectable && !unticked?.has(row.customerId)}
                              disabled={!selectable}
                              onChange={() => toggleRow(row.customerId)}
                              className="h-4 w-4 accent-orange-500"
                            />
                          </td>
                        )}
                        <td className="px-4 py-4 font-semibold text-gray-900 whitespace-nowrap">
                          {name}
                        </td>
                        <td className="px-4 py-4 text-gray-700 whitespace-nowrap">
                          {row.companyName || "-"}
                        </td>
                        <td className="px-4 py-4 whitespace-nowrap">
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-orange-100 text-orange-700 text-xs font-bold">
                            {row.matchCount}
                            {row.countCapped ? "+" : ""} ครั้ง
                          </span>
                        </td>
                        <td className="px-4 py-4 text-sm text-gray-700 min-w-[22rem]">
                          {change ? (
                            <NoteChangeRowCell note={row.note} change={change} replacement={replacement} />
                          ) : (
                            <>
                              {row.matches.slice(0, ROW_SNIPPET_LIMIT).map((match, index) => (
                                <Snippet key={`${row.customerId}-${match.start}-${index}`} match={match} />
                              ))}
                              {row.matches.length > ROW_SNIPPET_LIMIT && (
                                <p className="mt-1 text-xs text-gray-400">
                                  …และอีก {row.matchCount - ROW_SNIPPET_LIMIT} จุดในบันทึกของรายนี้
                                  {row.matchCount > NOTE_MATCH_SAMPLE_CAP &&
                                    " (ระบบแสดงตัวอย่างได้สูงสุด " + NOTE_MATCH_SAMPLE_CAP + " จุด)"}
                                </p>
                              )}
                            </>
                          )}
                        </td>
                        <td className="px-4 py-4 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onOpenCustomer(row.customerId)}
                            className="text-blue-600 hover:text-blue-800 font-semibold text-sm transition-colors"
                          >
                            เปิดดูลูกค้า
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* ── The footer: ยกเลิก / เปลี่ยน N ราย ───────────────────────────── */}
          {changeOpen && (
            <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDraft(null)}
                className="rounded-xl border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-gray-700 transition hover:bg-gray-50"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                disabled={!canChange}
                onClick={() =>
                  setDraft((current) => (current ? { ...current, confirming: true } : current))
                }
                className="rounded-xl bg-orange-500 px-4 py-2 text-sm font-semibold text-white transition hover:bg-orange-600 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {`เปลี่ยน ${tickedRows.length} ราย`}
              </button>
            </div>
          )}
        </div>
      )}

      {/* ── The one short question ─────────────────────────────────────────── */}
      {changeOpen && draft?.confirming && canChange && totals && (
        <ConfirmDialog
          title="เปลี่ยนคำในบันทึกลูกค้า"
          message={confirmMessage}
          confirmText={`เปลี่ยน ${totals.customers} ราย`}
          loadingText="กำลังเปลี่ยน..."
          onConfirm={submitChange}
          onCancel={() =>
            setDraft((current) => (current ? { ...current, confirming: false } : current))
          }
          loading={isChanging}
        />
      )}
    </section>
  );
}

// ── Small pieces ─────────────────────────────────────────────────────────────

/*
 * THE `Aa` AND `.*` BUTTONS ARE NOT ON THIS SCREEN, AND THAT IS A DECISION
 * SOMEBODY MADE, NOT A THING THAT ROTTED AWAY. The spec for this change
 * (openspec/changes/add-customer-note-search) describes both, and the
 * `ToggleButton` that drew them lived here until commit cd25fa9, "UI: Simplify
 * customer note search panel by removing header and buttons", which took them
 * — and the ค้นหา submit button, and the header — off the panel by hand. Its
 * dead remains are removed rather than left to be read as a feature that fell
 * out by accident.
 *
 * NOTHING BEHIND THE BUTTONS WAS REMOVED. `matchCase` and `useRegex` are still
 * carried by `buildMatcher`, by the route, by the store and by the response
 * this screen reads; they are simply always false from here. Bringing the
 * buttons back is re-adding two `<ToggleButton>`s next to the input and
 * restoring the two `useState` setters — no other file needs to change.
 */

/**
 * One context window, as TEXT.
 *
 * The three pieces are React text children, so React escapes them: a note
 * containing `<script>alert(1)</script>` shows up on screen as those very
 * characters and never becomes an element. The offsets come from the server
 * (`snippetMatchStart` / `snippetMatchEnd`), so the highlight lands on the
 * occurrence that was actually found rather than on the first one a fresh
 * search of the snippet would stumble over.
 */
function Snippet({ match }: { match: NoteMatch }) {
  const before = match.snippet.slice(0, match.snippetMatchStart);
  const hit = match.snippet.slice(match.snippetMatchStart, match.snippetMatchEnd);
  const after = match.snippet.slice(match.snippetMatchEnd);
  return (
    <p className="mb-1 last:mb-0 whitespace-pre-wrap break-words leading-relaxed">
      {match.prefixTruncated && <span className="text-gray-400">…</span>}
      {before}
      <mark className="bg-yellow-200 text-gray-900 font-bold rounded px-0.5">{hit}</mark>
      {after}
      {match.suffixTruncated && <span className="text-gray-400">…</span>}
    </p>
  );
}
