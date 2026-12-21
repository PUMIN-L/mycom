"use client";

// /products with a search: the whole catalog, or — when the address has ?q=… —
// the results. The page itself (app/products/page.tsx) stays ISR and reads no
// searchParams, so ITS HTML always holds every product and every link, which is
// what search engines read.
//
// The query is read in the browser, by a tiny child inside its own <Suspense>:
// useSearchParams in a statically rendered page makes everything above the
// nearest <Suspense> client-side only, so the child is kept small and renders
// nothing. It hands the cleaned query up in a layout effect — before the
// browser paints — so a visitor who arrives from the home page's search box,
// or follows a link with ?q=, sees the results at once and never the full list
// for a moment first. On the server and in the first render the query is "",
// i.e. the whole catalog.
//
// Typing in the box on this page changes the address, not the page: every
// product is in the HTML already, so a search needs no request. It goes through
// the History API, which Next's router picks up (usePathname and
// useSearchParams follow it), so QueryReader above sees the new ?q= and the
// results are drawn from the products the page holds. The first search after the
// whole catalog is a pushState — Back gives the whole catalog again; a search
// that follows another, or clearing the box, is a replaceState — Back does not
// step through half-typed words.

import { Suspense, useLayoutEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import ProductCatalogView from "./ProductCatalogView";
import { PRODUCTS_PATH, productsSearchPath } from "../lib/catalogPaths";
import { cleanQuery } from "../lib/catalogSearch";
import type { CatalogSection } from "../lib/catalogPages";

function QueryReader({ onQuery }: { onQuery: (query: string) => void }) {
  const params = useSearchParams();
  const query = cleanQuery(params.get("q"));
  useLayoutEffect(() => {
    onQuery(query);
  }, [query, onQuery]);
  return null;
}

interface ProductCatalogBrowserProps {
  sections: CatalogSection[];
  contentIdByProduct: Record<string, string>;
}

export default function ProductCatalogBrowser({ sections, contentIdByProduct }: ProductCatalogBrowserProps) {
  const [query, setQuery] = useState("");

  const search = (next: string) => {
    if (next === query) return;
    const address = productsSearchPath(next);
    if (query === "") window.history.pushState(null, "", address);
    else window.history.replaceState(null, "", address);
  };
  const showAll = () => window.history.pushState(null, "", PRODUCTS_PATH);

  return (
    <>
      <Suspense fallback={null}>
        <QueryReader onQuery={setQuery} />
      </Suspense>
      <ProductCatalogView
        mode="all"
        sections={sections}
        contentIdByProduct={contentIdByProduct}
        query={query}
        onSearch={search}
        onShowAll={showAll}
      />
    </>
  );
}
