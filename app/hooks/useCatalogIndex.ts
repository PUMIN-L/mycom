"use client";

// The catalog the search holds in the browser (app/api/catalog-search): the text
// of each product's own pages, which /products itself does not carry. Nothing is
// requested until somebody calls load() — the search box getting the focus, or
// a page that arrives with ?q=… — so no page gets heavier.
//
// ONE copy per page load, at module level, shared by every component that uses
// the hook: going from the home page to /products does not fetch twice, and a
// component that mounts later has the copy at once. useSyncExternalStore over
// the tiny store below is how a component follows it.
//
//  - Two load() calls at the same time are one request.
//  - A copy younger than REFRESH_AFTER_MS is left alone. An older one is fetched
//    again in the background: it stays in use meanwhile, and if that fetch fails.
//  - `loading` is true only while there is no copy yet and a request is running,
//    which is when a search that found nothing by name has to wait.
//  - A request that fails — network, a status other than 200, a body that is not
//    the expected shape — leaves everything as it was, says nothing to the
//    visitor (the names still work), and the next load() tries again.
//  - A request that never answers (a phone that lost its connection) is given up
//    on after REQUEST_LIMIT_MS, headers and body together, and counts as a
//    failure: otherwise `loading` would stay true and "searching the details"
//    would be on screen for minutes, and no later load() could try again.

import { useSyncExternalStore } from "react";
import type { CatalogIndex } from "../lib/catalogIndex";

const CATALOG_SEARCH_PATH = "/api/catalog-search";
/** A copy this old (ms) is fetched again by the next load(). */
const REFRESH_AFTER_MS = 60_000;
/** A request not finished in this time (ms) is given up on — the same signal ends the body too. */
const REQUEST_LIMIT_MS = 20_000;

interface State {
  index: CatalogIndex | null;
  loading: boolean;
}

const NOTHING_YET: State = { index: null, loading: false };
let state: State = NOTHING_YET;
let loadedAt = 0;
let request: Promise<void> | null = null;
const listeners = new Set<() => void>();

function setState(next: State) {
  if (next.index === state.index && next.loading === state.loading) return;
  state = next;
  for (const listener of Array.from(listeners)) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const getSnapshot = () => state;
// The server has no copy and asks for none.
const getServerSnapshot = () => NOTHING_YET;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The body of /api/catalog-search: the sections, the content map and the texts (every text a string). */
function isCatalogIndex(body: unknown): body is CatalogIndex {
  return (
    isRecord(body) &&
    Array.isArray(body.sections) &&
    isRecord(body.contentIdByProduct) &&
    isRecord(body.texts) &&
    Object.values(body.texts).every((text) => typeof text === "string")
  );
}

async function fetchIndex(): Promise<CatalogIndex | null> {
  try {
    // An older browser without AbortSignal.timeout asks with no limit, as before it.
    const signal = typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(REQUEST_LIMIT_MS) : undefined;
    const response = await fetch(CATALOG_SEARCH_PATH, { signal });
    if (!response.ok) return null;
    const body: unknown = await response.json();
    return isCatalogIndex(body) ? body : null;
  } catch {
    return null;
  }
}

function load() {
  if (request) return;
  if (state.index && Date.now() - loadedAt < REFRESH_AFTER_MS) return;
  setState({ index: state.index, loading: state.index === null });
  request = fetchIndex().then((index) => {
    request = null;
    if (index) {
      loadedAt = Date.now();
      setState({ index, loading: false });
    } else {
      // A failure keeps the copy there is (if any) and is tried again by the next load().
      setState({ index: state.index, loading: false });
    }
  });
}

/**
 * The search's copy of the catalog (null until it has arrived, and for good when
 * the request fails), whether the first request is running, and load(), which asks
 * for it. load() is the same function on every render.
 */
export function useCatalogIndex(): { index: CatalogIndex | null; loading: boolean; load: () => void } {
  const { index, loading } = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  return { index, loading, load };
}
