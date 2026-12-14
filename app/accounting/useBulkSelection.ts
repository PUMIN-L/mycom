"use client";

import { useState } from "react";

/** What a list page gets from `useBulkSelection` (Q8.2). */
export interface BulkSelection {
  isSelected: (id: string) => boolean;
  /** Ticks or unticks one row. An id that is not shown is ignored. */
  toggle: (id: string) => void;
  /** At least one row is shown and every one of them is ticked. */
  allShownSelected: boolean;
  /** SOME but not all of the shown rows are ticked — the header box's half-ticked state. */
  someShownSelected: boolean;
  /** Ticks every shown row; when they are all ticked already, unticks them. */
  toggleAllShown: () => void;
  clear: () => void;
  /** The ticked rows, in the order the page SHOWS them. */
  selectedIds: string[];
  count: number;
}

/**
 * The tick boxes of an accounting list (Q8.2) — over the rows the page SHOWS right now, in the order it shows them.
 *
 * A row the page stops showing (a filter, a search, a reload that no longer sends it) drops out of the selection in
 * the very render the rows change, and does not come back ticked when it is shown again — so the ids the page
 * hands to "ลบที่เลือก" are always rows the owner can see ticked, and nothing hidden can be deleted.
 *
 * `shownIds` may be a new array every render; only its contents matter.
 */
export function useBulkSelection(shownIds: readonly string[]): BulkSelection {
  const shownKey = JSON.stringify(shownIds);
  const [state, setState] = useState<{ key: string; picked: ReadonlySet<string> }>({ key: shownKey, picked: new Set() });

  // The shown rows changed: keep only the ticks that are still shown. This is state that follows a prop, adjusted while
  // rendering (react.dev, "You Might Not Need an Effect") — there is no render in which a hidden row is still ticked.
  let picked = state.picked;
  if (state.key !== shownKey) {
    const kept = shownIds.filter((id) => picked.has(id));
    picked = kept.length === picked.size ? picked : new Set(kept);
    setState({ key: shownKey, picked });
  }

  const shown = new Set(shownIds);
  const selectedIds = shownIds.filter((id) => picked.has(id));
  const allShownSelected = shownIds.length > 0 && selectedIds.length === shownIds.length;

  return {
    isSelected: (id) => picked.has(id),
    toggle: (id) => {
      if (!shown.has(id)) return;
      setState((s) => {
        const next = new Set(s.picked);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return { key: s.key, picked: next };
      });
    },
    allShownSelected,
    someShownSelected: selectedIds.length > 0 && !allShownSelected,
    toggleAllShown: () => setState((s) => ({ key: s.key, picked: allShownSelected ? new Set() : new Set(shownIds) })),
    clear: () => setState((s) => ({ key: s.key, picked: new Set() })),
    selectedIds,
    count: selectedIds.length,
  };
}
