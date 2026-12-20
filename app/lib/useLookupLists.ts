"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { fetchLookupList } from "./fetchLookupList";

/** One list a dialog needs: where it comes from, and the key it sits under in an object answer. */
export interface LookupSpec<K extends string> {
  name: K;
  url: string;
  key?: string;
}

const NONE: unknown[] = [];

/**
 * The lookup lists of a dialog that may be opened with or without them
 * (customers, companies, products…). A list handed in by the caller when the
 * dialog opened is used as it is and never fetched; every other one is fetched
 * ON ITS OWN, so one that fails leaves the others in place.
 *
 * `failed` is true while any fetched list is still missing; `retry` asks again
 * for only those (a list that arrived is never fetched twice), and it only ever
 * sets lists — nothing the user typed lives here, so it can never be reset by it.
 * `waiting` is true until every fetched list has answered once, either way.
 */
export function useLookupLists<K extends string>(
  specs: readonly LookupSpec<K>[],
  provided: Partial<Record<K, readonly unknown[] | undefined>>
) {
  // What the caller had at the first render, as before: later props are ignored.
  const [given] = useState(provided);
  const [loaded, setLoaded] = useState<Partial<Record<K, unknown[]>>>({});
  const [failedNames, setFailedNames] = useState<K[]>([]);
  const [attempt, setAttempt] = useState(0);
  const doneRef = useRef(new Set<K>());
  const pendingRef = useRef(new Set<K>());

  useEffect(() => {
    for (const spec of specs) {
      const name = spec.name;
      if (given[name] || doneRef.current.has(name) || pendingRef.current.has(name)) continue;
      pendingRef.current.add(name);
      fetchLookupList(spec.url, spec.key).then(
        (list) => {
          pendingRef.current.delete(name);
          doneRef.current.add(name);
          setLoaded((prev) => ({ ...prev, [name]: list }));
          setFailedNames((prev) => prev.filter((n) => n !== name));
        },
        (err) => {
          pendingRef.current.delete(name);
          console.error(`Could not load ${name}:`, err);
          setFailedNames((prev) => (prev.includes(name) ? prev : [...prev, name]));
        }
      );
    }
  }, [attempt, specs, given]);

  const retry = useCallback(() => setAttempt((a) => a + 1), []);

  const lists = {} as Record<K, unknown[]>;
  for (const spec of specs) lists[spec.name] = (given[spec.name] ?? loaded[spec.name] ?? NONE) as unknown[];
  const waiting = specs.some((s) => !given[s.name] && !loaded[s.name] && !failedNames.includes(s.name));

  return { lists, failed: failedNames.length > 0, waiting, retry };
}
