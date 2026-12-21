"use client";

// The home page's search box with a short list of products under it.
//
// The box is CatalogSearchForm. A person types, stops for SEARCH_DELAY_MS, and up
// to five products appear in a panel under the box, each a link to its page; the
// link under them goes to all the results on /products?q=…, and so do Enter and the
// button (the router, inside a transition, so the button can say it is searching
// until the page has arrived). Nothing jumps to another page while somebody types.
// Without JavaScript the box is still the plain GET form.
//
// The home page stays ISR: this reads no session and no search params, and nothing
// of the catalog is in its HTML. The catalog the list is searched in
// (useCatalogIndex) is asked for only when the box gets the focus or a search
// starts — never on a page load.
//
// The list opens only for a person who is IN the box. The words searched by the
// pause are always remembered, but the catalog is requested and the panel opened
// only when the focus is inside this component: a browser may put old words back
// into the box on a reload or on Back (Firefox does), and the box then searches
// half a second after the mount with nobody there — and a person may click away
// within that half second. The focus coming to the box later opens it with the
// words it has. Words typed before React had started still work: the box is
// document.activeElement even though React heard no focus event. Enter remembers
// its words too, so the box, pressed again while the page is on its way, lists
// what was submitted and not the words searched before.
//
// Opened near the bottom of the window, or above a phone's keyboard, the panel
// would be out of sight and nothing would seem to happen: an effect measures it
// against the visible part of the page (window.visualViewport) and scrolls the
// page by the hidden part — never so far that the box goes under the fixed bar,
// and not at all when the panel is in sight.
//
// The panel is a list of ordinary links, not an ARIA listbox: Tab and Ctrl-click
// work as on any link. The arrow keys are a shortcut on top of that. Escape closes
// it (and keeps the words, which Chrome would otherwise empty); a press outside
// does too, and so does the focus going to something outside. A press on a link
// does NOT focus it in Safari, so the box's blur has no related target then:
// closing on that would remove the link before the click lands — only a blur that
// goes to an element OUTSIDE closes.
//
// One live region (the sr-only status line) says what the panel says, so a
// screen reader hears the count while the person types and nothing is spoken twice.

import { useEffect, useMemo, useRef, useState, useTransition, type FocusEvent, type KeyboardEvent, type MouseEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import SkeletonImage from "../SkeletonImage";
import CatalogSearchForm from "../CatalogSearchForm";
import { useCatalogIndex } from "../../hooks/useCatalogIndex";
import { useLanguage, useT } from "../../i18n/LanguageContext";
import { translations } from "../../i18n/translations";
import { productsSearchPath } from "../../lib/catalogPaths";
import { isSearchable, searchCatalog } from "../../lib/catalogSearch";
import { localize } from "../../lib/localize";
import { productHref } from "../../lib/productLinks";

/** How many products the panel lists; the link under them goes to all of them. */
const SHOWN = 5;

/** The fixed bar and a little air (px): the page is never scrolled so far that the box goes above this. */
const TOP_CLEARANCE = 112;
/** Air kept under the panel when it is brought into sight (px). */
const BOTTOM_AIR = 16;

const FOCUS_RING =
  "focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-[var(--brand-orange)]";

/** A title is cut to ONE line by the box (an ellipsis): its own line breaks are spaces. */
const oneLine = (text: string) => text.replace(/\s*[\r\n]+\s*/g, " ").trim();

interface HomeSearchProps {
  /** Where it sits: width, margin. */
  className?: string;
}

export default function HomeSearch({ className = "" }: HomeSearchProps) {
  const t = useT();
  const { lang } = useLanguage();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const { index, loading, load } = useCatalogIndex();

  // The words last searched for (after the pause), and whether the panel is open.
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const showPanel = open && query !== "";

  const searchable = isSearchable(query);
  const found = useMemo(
    () => (index !== null && searchable ? searchCatalog(index.sections, query, index.texts) : []),
    [index, searchable, query]
  );

  // What the panel says: the copy of the catalog is on its way, it could not be
  // loaded (the results page can still search), nothing is found, or the list.
  const view: "searching" | "failed" | "none" | "found" = !searchable
    ? "none"
    : index === null
      ? loading
        ? "searching"
        : "failed"
      : found.length > 0
        ? "found"
        : "none";

  // The query goes in as text: a function replacer, so "$&" in it is not a pattern.
  const searchingText = t(translations.productPages.searching);
  const noResultsText = t(translations.productPages.noResults).replace("{q}", () => query);
  const allHref = productsSearchPath(query);
  const statusText = !showPanel
    ? ""
    : view === "searching"
      ? searchingText
      : view === "found"
        ? t(translations.productPages.resultsCount).replace("{n}", () => String(found.length))
        : view === "none"
          ? noResultsText
          : "";

  // A press outside closes the panel. Listened for only while it is open.
  useEffect(() => {
    if (!showPanel) return;
    const onPress = (event: Event) => {
      if (event.target instanceof Node && wrapperRef.current?.contains(event.target)) return;
      setOpen(false);
    };
    document.addEventListener("pointerdown", onPress);
    return () => document.removeEventListener("pointerdown", onPress);
  }, [showPanel]);

  // Once the panel is open, and again when what it shows changes (the "searching…"
  // line becomes the list, new words), bring it into sight: scroll by the part that
  // is below the visible page, but no more than the box may move up. No `behavior`:
  // globals.css makes page scrolling smooth, and a person's own setting is left alone.
  useEffect(() => {
    const panel = panelRef.current;
    const wrapper = wrapperRef.current;
    if (!showPanel || !panel || !wrapper) return;
    const viewport = window.visualViewport;
    const visibleTop = viewport ? viewport.offsetTop : 0;
    const visibleBottom = viewport ? viewport.offsetTop + viewport.height : window.innerHeight;
    const hidden = panel.getBoundingClientRect().bottom + BOTTOM_AIR - visibleBottom;
    const room = wrapper.getBoundingClientRect().top - (visibleTop + TOP_CLEARANCE);
    const by = Math.min(hidden, room);
    if (by > 0) window.scrollBy(0, by);
  }, [showPanel, view, query]);

  const handleSearch = (words: string) => {
    // The words are always remembered; only a person who is in the box gets the list.
    const inside = wrapperRef.current?.contains(document.activeElement) ?? false;
    // The catalog first, so it is "on its way" in the same render that shows the words.
    if (words !== "" && inside) load();
    setQuery(words);
    setOpen(words !== "" && inside);
  };

  const handleInputFocus = () => {
    load();
    if (query !== "") setOpen(true);
  };

  // The box is clicked while it has the focus already (the panel was closed with Escape).
  const handleClick = (event: MouseEvent<HTMLDivElement>) => {
    if (query !== "" && event.target instanceof HTMLInputElement) setOpen(true);
  };

  const handleBlur = (event: FocusEvent<HTMLDivElement>) => {
    const next = event.relatedTarget;
    if (next !== null && !event.currentTarget.contains(next)) setOpen(false);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // A keyboard that is composing a word uses these keys itself.
    if (!showPanel || event.nativeEvent.isComposing) return;
    const input = wrapperRef.current?.querySelector<HTMLInputElement>("input[type='search']") ?? null;

    if (event.key === "Escape") {
      // Chrome empties a search box on Escape: the words stay. A second Escape is the browser's.
      event.preventDefault();
      // The focus first: a link that has it is about to go. (The box's focus handler
      // may open the panel again; the close below comes after it.)
      if (event.target !== input) input?.focus();
      setOpen(false);
      return;
    }

    if ((event.key !== "ArrowDown" && event.key !== "ArrowUp") || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
      return;
    }
    const items = Array.from(panelRef.current?.querySelectorAll<HTMLAnchorElement>("a[href]") ?? []);
    const fromInput = event.target === input;
    const at = items.findIndex((item) => item === event.target);
    // Only from the box or from a link of the panel (not the button).
    if (items.length === 0 || (!fromInput && at === -1)) return;
    if (event.key === "ArrowDown") {
      event.preventDefault(); // the page does not scroll
      items[Math.min(at + 1, items.length - 1)].focus();
    } else if (!fromInput) {
      // ArrowUp in the box is the caret's own.
      event.preventDefault();
      if (at === 0) input?.focus();
      else items[at - 1].focus();
    }
  };

  // Enter or the button: all the results, on /products. The transition is what
  // makes `pending` true until that page has arrived.
  const handleSubmit = (words: string) => {
    // These are the words now: the box, pressed again, lists them and not an older search.
    setQuery(words);
    setOpen(false);
    startTransition(() => {
      router.push(productsSearchPath(words));
    });
  };

  const close = () => setOpen(false);

  return (
    <div
      ref={wrapperRef}
      className={`relative ${className}`.trim()}
      onClick={handleClick}
      onBlur={handleBlur}
      onKeyDown={handleKeyDown}
    >
      <CatalogSearchForm
        onSearch={handleSearch}
        onSubmitSearch={handleSubmit}
        onFocus={handleInputFocus}
        busy={pending}
        className="w-full"
      />
      <div role="status" className="sr-only">
        {statusText}
      </div>
      {showPanel && (
        <div
          ref={panelRef}
          className="absolute left-0 right-0 top-full z-20 mt-2 overflow-hidden rounded-[14px] border border-[var(--brand-line)] bg-white shadow-lg"
        >
          {view === "searching" && <p className="px-5 py-4 text-base text-[var(--brand-text-soft)]">{searchingText}</p>}

          {view === "none" && (
            <div className="px-5 py-4">
              <p className="text-base font-bold text-[var(--brand-navy)] wrap-break-word">{noResultsText}</p>
              <p className="mt-1 text-base text-[var(--brand-text-soft)]">{t(translations.productPages.noResultsHint)}</p>
            </div>
          )}

          {view === "failed" && (
            <Link
              href={allHref}
              onClick={close}
              className={`flex min-h-14 items-center px-5 py-2 text-base font-bold text-[var(--brand-orange-text)] wrap-break-word hover:bg-[var(--brand-tint)] hover:underline ${FOCUS_RING}`}
            >
              {t(translations.productPages.resultsTitle).replace("{q}", () => query)}
            </Link>
          )}

          {view === "found" && index !== null && (
            <>
              <ul>
                {found.slice(0, SHOWN).map((product) => {
                  const section = index.sections.find((s) => s.products.some((p) => p.id === product.id));
                  return (
                    <li key={product.id} className="border-t border-[var(--brand-line)] first:border-t-0">
                      <Link
                        href={productHref(product.id, index.contentIdByProduct)}
                        // Five pages for nothing on every pause: only the one that is pressed is loaded.
                        prefetch={false}
                        onClick={close}
                        className={`group flex min-h-14 items-center gap-3 px-4 py-2 hover:bg-[var(--brand-tint)] ${FOCUS_RING}`}
                      >
                        <span className="relative h-12 w-12 shrink-0">
                          {product.image !== "" && (
                            <SkeletonImage
                              src={product.image}
                              alt=""
                              fill
                              sizes="48px"
                              trim
                              className="object-contain"
                            />
                          )}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-base font-bold leading-[1.4] text-[var(--brand-navy)] group-hover:text-[var(--brand-orange-text)]">
                            {oneLine(localize(product, "title", lang))}
                          </span>
                          {section && (
                            <span className="block truncate text-sm text-[var(--brand-text-soft)]">
                              {oneLine(localize(section, "name", lang))}
                            </span>
                          )}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
              {/* On screen, so Next loads the results page ahead by itself: Enter is quick. */}
              <Link
                href={allHref}
                onClick={close}
                className={`flex min-h-11 items-center border-t border-[var(--brand-line)] px-5 text-base font-bold text-[var(--brand-orange-text)] hover:bg-[var(--brand-tint)] hover:underline ${FOCUS_RING}`}
              >
                {t(translations.productPages.seeAllResults).replace("{n}", () => String(found.length))}
              </Link>
            </>
          )}
        </div>
      )}
    </div>
  );
}
