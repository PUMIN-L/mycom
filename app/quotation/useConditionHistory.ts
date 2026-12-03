import { useCallback, useMemo, useSyncExternalStore } from "react";
import {
  MAX_REMEMBERED_CONDITIONS,
  conditionHistoryKey,
  parseConditionHistory,
  rememberConditions,
  type Condition,
} from "./conditionPresets";

// The conditions of the quotations this admin saved from this browser, kept in
// localStorage (conditionPresets.ts decides what is kept; this file is the
// storage). Per signed-in user, like the remembered salesperson. Every read and
// write is inside try/catch: a browser that will not give or take it just means
// no history.
//
// An external-store subscription rather than state filled in by an effect: the
// history lives outside React, and this way the chips follow a save made here
// (notify) or in another tab ("storage" event) without any setState in an effect.

const listeners = new Set<() => void>();
const notify = () => {
  for (const listener of [...listeners]) listener();
};

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  window.addEventListener("storage", onChange);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener("storage", onChange);
  };
}

function readRaw(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** What localStorage held, as a clean history: missing, unparsable or of the
 *  wrong shape is simply no history. */
function parseStored(raw: string | null): Condition[] {
  try {
    return parseConditionHistory(JSON.parse(raw || "null"));
  } catch {
    return [];
  }
}

/**
 * `history` — the remembered conditions, newest first, for `owner` (read on
 * load; the server and the first client render see none). `remember(conds)` —
 * call it once a quotation has been SAVED: adds its conditions to the history,
 * stores it, and updates `history`. `defaults` are never remembered (the chips
 * offer them anyway; keep the array stable, e.g. memoised). It reads the
 * storage again first, so a save made in another tab is not overwritten; when
 * the history would not change nothing is written; a failed write is ignored.
 */
export function useConditionHistory(
  owner: string,
  defaults: readonly Condition[]
): {
  history: Condition[];
  remember: (conds: { label: string; value: string }[]) => void;
} {
  const key = conditionHistoryKey(owner);
  const raw = useSyncExternalStore(
    subscribe,
    () => readRaw(key),
    () => null
  );
  const history = useMemo(() => parseStored(raw), [raw]);
  const remember = useCallback(
    (conds: { label: string; value: string }[]) => {
      const stored = readRaw(key);
      const next = rememberConditions(parseStored(stored), conds, MAX_REMEMBERED_CONDITIONS, defaults);
      const json = JSON.stringify(next);
      // Nothing stored and nothing to store, or exactly what is stored: leave it.
      if (stored === null ? next.length === 0 : json === stored) return;
      try {
        window.localStorage.setItem(key, json);
      } catch {
        // A browser that will not store it just offers fewer chips next time.
      }
      notify();
    },
    [key, defaults]
  );
  return { history, remember };
}
