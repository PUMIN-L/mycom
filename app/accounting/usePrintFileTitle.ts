"use client";

import { useCallback, useLayoutEffect, useRef } from "react";

/**
 * The file name "Save as PDF" suggests, for a page that prints one paper
 * (the billing note's, the invoice's, the quotation's). Chrome names that file
 * after document.title, so for the time of a print the title reads `fileBase`
 * (billingFileName.ts, quoteFileName.ts) and `afterprint` puts it back — plain
 * Ctrl+P included.
 * The FIRST title seen is the one kept, so setting it twice (the button, then
 * the browser's own `beforeprint`) cannot make the changed one the "old" one.
 *
 * Returns `markPrintTitle`: the page's print button calls it before
 * `window.print()`, because some browsers read the title before `beforeprint`
 * has run. An empty `fileBase` (the page has not loaded) changes nothing.
 *
 * The two listeners are registered ONCE, when the page mounts, and read the
 * latest name from a ref that a layout effect keeps current. BOTH are layout
 * effects — committed with the DOM, not after it — so a `beforeprint` that fires
 * right after the paper appeared meets a listener and a name. (A passive effect
 * is not enough: a page that mounts this hook in the very commit its paper
 * appears in — the invoice's — can be printed before the passive effects have
 * run; registering them in a passive effect each time the name changed left the
 * same gap, and a test failed on it.) Leaving the page mid-print gives the
 * title back.
 */
export function usePrintFileTitle(fileBase: string): () => void {
  const fileBaseRef = useRef(fileBase);
  const titleBeforePrintRef = useRef<string | null>(null);

  useLayoutEffect(() => {
    fileBaseRef.current = fileBase;
  }, [fileBase]);

  const markPrintTitle = useCallback(() => {
    const name = fileBaseRef.current;
    if (!name) return;
    if (titleBeforePrintRef.current === null) titleBeforePrintRef.current = document.title;
    document.title = name;
  }, []);
  const restorePrintTitle = useCallback(() => {
    if (titleBeforePrintRef.current === null) return;
    document.title = titleBeforePrintRef.current;
    titleBeforePrintRef.current = null;
  }, []);

  // After the effect above (effects of one component run in order), so the name is in the ref before any print can reach us.
  useLayoutEffect(() => {
    window.addEventListener("beforeprint", markPrintTitle);
    window.addEventListener("afterprint", restorePrintTitle);
    return () => {
      window.removeEventListener("beforeprint", markPrintTitle);
      window.removeEventListener("afterprint", restorePrintTitle);
      restorePrintTitle(); // leaving mid-print: the next page keeps its own title
    };
  }, [markPrintTitle, restorePrintTitle]);

  return markPrintTitle;
}
