"use client";

// The body of /products (every category) and /products/[slug] (one). The
// server pages hand it plain-text data (lib/catalogPages.ts); this renders it
// in the visitor's language. Server-rendered in Thai, like every public page.
//
// Every product links straight to its content page when it has one
// (lib/productLinks.ts) — these pages exist so that every product page is one
// crawlable link away from the site's navigation.
//
// /products has the search box in its header. With a `query` (what the visitor
// typed, already cleaned — see ProductCatalogBrowser) the page becomes the
// results: one grid of the products found, in place of the categories. Without
// one it is the whole catalog, as it always was. A category page has neither
// the box nor the results.
//
// The search also looks in the text of each product's own pages, once the browser
// has it (`texts`, see lib/catalogIndex.ts): the products found by name come
// first, the ones found only there after them. While it is on its way
// (`textsLoading`) and nothing is found by name, the status region says the
// details are being searched — "nothing found" is only said when it is true.
//
// The box is the FIRST thing in the header, above the heading: the heading and
// the line under it change length with a search (on a phone the box once jumped
// 125 px), and the box must not move under the fingers of somebody who types.
// It is one box all along (no key): its element, its focus and its caret stay
// while the results change. The count and the "nothing found" words are in one
// status region that is always in the page, so a screen reader hears the new
// count while the person types.

import { useMemo } from "react";
import SkeletonImage from "./SkeletonImage";
import CatalogSearchForm from "./CatalogSearchForm";
import Link from "next/link";
import { useLanguage, useT } from "../i18n/LanguageContext";
import { translations, type Language } from "../i18n/translations";
import { localize } from "../lib/localize";
import { productHref } from "../lib/productLinks";
import { PRODUCTS_PATH } from "../lib/catalogPaths";
import { isSearchable, searchCatalog } from "../lib/catalogSearch";
import type { CatalogCategory, CatalogProduct, CatalogSection } from "../lib/catalogPages";

interface ProductCatalogViewProps {
  /** "all" = /products, "category" = one category page (sections has one). */
  mode: "all" | "category";
  sections: CatalogSection[];
  /** The rest of the catalog, linked from a category page. */
  otherCategories?: CatalogCategory[];
  contentIdByProduct: Record<string, string>;
  /** What was searched for (cleanQuery has been through it). "" or left out: no search. /products only. */
  query?: string;
  /** The box searched (after a pause, or on Enter / the button): the cleaned words, "" for none. /products only; left out, the box is the plain form to /products?q=… */
  onSearch?: (query: string) => void;
  /** The link to every product was pressed: show them at once. /products only; left out, it is a plain link. */
  onShowAll?: () => void;
  /** What the products' own pages say, by product id (lib/catalogIndex.ts), once the browser has it. /products only; left out, the search looks in the names only. */
  texts?: Readonly<Record<string, string>>;
  /** The texts are being fetched and there are none yet. /products only. */
  textsLoading?: boolean;
  /** The search box got the focus. /products only. */
  onSearchFocus?: () => void;
}

export default function ProductCatalogView({
  mode,
  sections,
  otherCategories = [],
  contentIdByProduct,
  query = "",
  onSearch,
  onShowAll,
  texts,
  textsLoading = false,
  onSearchFocus,
}: ProductCatalogViewProps) {
  const t = useT();
  const { lang } = useLanguage();
  const name = (c: CatalogCategory) => localize(c, "name", lang);

  const single = mode === "category" ? sections[0] : undefined;
  const searching = mode === "all" && query !== "";
  const found = useMemo(() => (searching ? searchCatalog(sections, query, texts) : []), [searching, sections, query, texts]);
  // Nothing by name, and the texts that may still have it are on their way.
  const lookingInDetails = searching && found.length === 0 && textsLoading && isSearchable(query);
  // The query goes in as text: a function replacer, so "$&" in it is not a pattern.
  const heading = single
    ? name(single)
    : searching
      ? t(translations.productPages.resultsTitle).replace("{q}", () => query)
      : t(translations.productPages.allTitle);
  // The English name under a Thai/Chinese heading: it is what buyers search.
  const subheading =
    single && lang !== "en" && single.name_en && single.name_en.toLowerCase() !== heading.toLowerCase()
      ? single.name_en
      : null;
  const intro = single
    ? t(translations.productPages.categoryIntro).replace("{name}", heading)
    : t(translations.productPages.allIntro);

  return (
    <div className="pt-32 pb-24">
      <div className="section-wrapper">
        <nav aria-label="Breadcrumb" className="mb-8 text-sm text-gray-500">
          <ol className="flex flex-wrap items-center gap-2">
            <li>
              <Link href="/" className="hover:text-[var(--accent)]">
                {t(translations.nav.home)}
              </Link>
            </li>
            <li aria-hidden="true">›</li>
            {single ? (
              <>
                <li>
                  <Link href={PRODUCTS_PATH} className="hover:text-[var(--accent)]">
                    {t(translations.productPages.allProducts)}
                  </Link>
                </li>
                <li aria-hidden="true">›</li>
                <li aria-current="page" className="text-gray-700">
                  {heading}
                </li>
              </>
            ) : (
              <li aria-current="page" className="text-gray-700">
                {t(translations.productPages.allProducts)}
              </li>
            )}
          </ol>
        </nav>

        <header className="mb-14 max-w-4xl">
          {mode === "all" && (
            <CatalogSearchForm
              query={query}
              onSearch={onSearch}
              onSubmitSearch={onSearch}
              onFocus={onSearchFocus}
              className="mb-8 max-w-[560px]"
            />
          )}
          <h1 className="mb-4 text-3xl font-bold leading-tight text-[var(--brand-navy)] md:text-5xl">
            {heading}
          </h1>
          {subheading && <p className="mb-6 text-lg font-medium text-[var(--brand-text-soft)]">{subheading}</p>}
          {!searching && <p className="text-lg leading-relaxed text-gray-600">{intro}</p>}
          {mode === "all" && (
            <div role="status">
              {searching && found.length > 0 && (
                <p className="text-lg leading-relaxed text-gray-600">
                  {t(translations.productPages.resultsCount).replace("{n}", () => String(found.length))}
                </p>
              )}
              {lookingInDetails && (
                <p className="text-lg leading-relaxed text-gray-600">{t(translations.productPages.searchingDetails)}</p>
              )}
              {searching && found.length === 0 && !lookingInDetails && (
                <>
                  <p className="text-lg font-semibold leading-relaxed text-[var(--brand-navy)]">
                    {t(translations.productPages.noResults).replace("{q}", () => query)}
                  </p>
                  <p className="mt-2 text-lg leading-relaxed text-gray-600">
                    {t(translations.productPages.noResultsHint)}
                  </p>
                </>
              )}
            </div>
          )}
          {searching && (
            <Link
              href={PRODUCTS_PATH}
              // A plain click shows the whole catalog from the page's own copy, at
              // once; a Ctrl/Cmd or middle click is not a navigation of this page
              // (Link does not call onNavigate for it) and still opens a tab.
              onNavigate={
                onShowAll
                  ? (event) => {
                      event.preventDefault();
                      onShowAll();
                    }
                  : undefined
              }
              className="mt-4 inline-flex min-h-11 items-center text-[17px] font-bold text-[var(--brand-orange-text)] hover:underline"
            >
              {t(translations.home.allProducts)}
            </Link>
          )}
        </header>

        {searching && found.length > 0 && (
          <section aria-label={heading} className="mb-16">
            <ul className="grid grid-cols-2 gap-5 md:grid-cols-3 lg:grid-cols-4">
              {found.map((product) => (
                <ProductCard
                  key={product.id}
                  product={product}
                  href={productHref(product.id, contentIdByProduct)}
                  lang={lang}
                  // The results have no category headings: h2 under the page's h1.
                  headingLevel={2}
                />
              ))}
            </ul>
          </section>
        )}

        {!searching && sections.map((section) => (
          <section
            key={section.id}
            aria-labelledby={single ? undefined : `category-${section.id}`}
            aria-label={single ? heading : undefined}
            className="mb-16"
          >
            {!single && (
              <div className="mb-6 flex items-baseline justify-between gap-4 border-b border-gray-100 pb-3">
                <h2 id={`category-${section.id}`} className="text-2xl font-bold text-[var(--brand-navy)]">
                  <Link href={section.path} className="hover:text-[var(--accent)]">
                    {name(section)}
                  </Link>
                </h2>
                <Link
                  href={section.path}
                  className="whitespace-nowrap text-sm font-semibold text-[var(--accent)] hover:underline"
                >
                  {t(translations.productPages.viewCategory)} (
                  {t(translations.productPages.itemCount).replace("{n}", String(section.products.length))}) →
                </Link>
              </div>
            )}
            <ul className="grid grid-cols-2 gap-5 md:grid-cols-3 lg:grid-cols-4">
              {section.products.map((product) => (
                <ProductCard
                  key={product.id}
                  product={product}
                  href={productHref(product.id, contentIdByProduct)}
                  lang={lang}
                  // One heading level below the page's: h2 under a category
                  // page's h1, h3 under /products' category h2s.
                  headingLevel={single ? 2 : 3}
                />
              ))}
            </ul>
          </section>
        ))}

        {otherCategories.length > 0 && (
          <section aria-labelledby="other-categories" className="mb-16">
            {/* rounded-2xl, not rounded-full: a long category name wraps on a
                phone, and a full pill bent two lines into a blob. */}
            <h2 id="other-categories" className="mb-5 text-xl font-bold text-[var(--brand-navy)]">
              {t(translations.productPages.otherCategories)}
            </h2>
            <ul className="flex flex-wrap gap-3">
              {otherCategories.map((c) => (
                <li key={c.id}>
                  <Link
                    href={c.path}
                    className="inline-block rounded-2xl border border-gray-200 px-4 py-2 text-sm text-gray-700 transition hover:border-[var(--accent)] hover:text-[var(--accent)]"
                  >
                    {name(c)}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        <div className="flex flex-col items-start justify-between gap-4 rounded-2xl bg-gray-50 p-8 md:flex-row md:items-center">
          <p className="text-lg font-semibold text-[var(--brand-navy)]">
            {t(translations.productPages.askQuote)}
          </p>
          <Link
            href="/contact"
            className="bg-[var(--brand-orange)] px-8 py-3 font-bold text-[var(--brand-navy)] transition hover:bg-[var(--brand-orange-hover)]"
          >
            {t(translations.nav.contact)}
          </Link>
        </div>
      </div>
    </div>
  );
}

function ProductCard({
  product,
  href,
  lang,
  headingLevel,
}: {
  product: CatalogProduct;
  href: string;
  lang: Language;
  headingLevel: 2 | 3;
}) {
  const title = localize(product, "title", lang);
  const en = product.title_en;
  const desc = localize(product, "desc", lang);
  const Heading = headingLevel === 2 ? "h2" : "h3";
  return (
    <li>
      <Link
        href={href}
        className="group flex h-full flex-col overflow-hidden rounded-xl border border-gray-100 bg-white transition hover:border-gray-200 hover:shadow-lg"
      >
        <div className="relative aspect-square bg-white">
          {product.image && (
            <SkeletonImage
              src={product.image}
              alt={title}
              fill
              sizes="(max-width: 768px) 50vw, (max-width: 1024px) 33vw, 25vw"
              className="object-contain p-5"
            />
          )}
        </div>
        <div className="flex flex-1 flex-col p-4">
          <Heading className="line-clamp-2 whitespace-pre-wrap text-base font-bold text-gray-900 group-hover:text-[var(--accent)]">
            {title}
          </Heading>
          {lang !== "en" && en && en.toLowerCase() !== title.toLowerCase() && (
            <p className="mt-0.5 line-clamp-1 text-xs text-[var(--brand-text-soft)]">{en}</p>
          )}
          {desc && <p className="mt-2 line-clamp-2 whitespace-pre-wrap text-sm text-gray-500">{desc}</p>}
        </div>
      </Link>
    </li>
  );
}
