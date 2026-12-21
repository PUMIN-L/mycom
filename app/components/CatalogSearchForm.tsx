"use client";

// The search box of the home page and of /products: a plain GET form to
// /products?q=… — it works without JavaScript, and next/form turns it into a
// client-side navigation when JavaScript is there. prefetch={false}: the form
// itself has nothing worth fetching ahead (the results page is built from what
// the visitor types; on the home page the list's own "see all" link is the one
// Next loads ahead).
//
// With callbacks it searches while the person types: SEARCH_DELAY_MS after the
// last key it calls onSearch with the cleaned words, and Enter or the button call
// onSubmitSearch at once, in place of the navigation. /products gives them (it
// changes its own address) and so does the home page (HomeSearch: a short list of
// products under the box, and the router for Enter and the button). Without them
// it is only the form above.
//
// The page can also hear when the box gets the focus (onFocus): both ask for
// the text of the product pages then, so it is in by the time the first word is typed.
//
// `busy` is for a page that is on its way (the home page after Enter): the button
// says it is searching, and stays pressable.
//
// The input is UNCONTROLLED (a ref, never value=): words typed before React has
// started are not wiped when the page hydrates, and the box is never rewritten
// under the fingers of somebody who is typing — no trimming, nothing. It is
// written once, when the `query` the page shows changes from outside (Back, a
// link). A keyboard that is composing a word is not waited for either: Android
// composes every Thai word, so a search that held back then would never run.
//
// The result of the search is drawn by ProductCatalogView; the words are
// cleaned and matched by lib/catalogSearch.ts.

import { useCallback, useEffect, useId, useLayoutEffect, useRef, type FormEvent } from "react";
import Form from "next/form";
import { useT } from "../i18n/LanguageContext";
import { translations } from "../i18n/translations";
import { cleanQuery, SEARCH_DELAY_MS } from "../lib/catalogSearch";

// The magnifier of the design: at the left inside the box (on every width) and
// on the phone's button. Written once; `className` is where it sits.
function MagnifierIcon({ className }: { className: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      width="22"
      height="22"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      className={className}
    >
      <circle cx="11" cy="11" r="7" />
      <path d="M20 20l-4-4" />
    </svg>
  );
}

interface CatalogSearchFormProps {
  /** The search the page is showing, "" for none: what the box starts with, and what it goes back to when the address changes without it (Back, a link). */
  query?: string;
  /** Called with the cleaned words SEARCH_DELAY_MS after the last key, when they are not the ones asked for already. */
  onSearch?: (query: string) => void;
  /** Called with the cleaned words on Enter or the button, always, instead of the navigation to /products?q=… */
  onSubmitSearch?: (query: string) => void;
  /** Called when the input gets the focus (not the button). The pages ask for the text of the product pages then. */
  onFocus?: () => void;
  /** The page the search goes to is on its way: the button says so (and its magnifier pulses on a phone). It stays pressable. */
  busy?: boolean;
  /** Where it sits: margin, width. */
  className?: string;
}

export default function CatalogSearchForm({
  query = "",
  onSearch,
  onSubmitSearch,
  onFocus,
  busy = false,
  className = "",
}: CatalogSearchFormProps) {
  const t = useT();
  const inputId = useId();
  const label = t(translations.productPages.searchLabel);
  const buttonText = t(busy ? translations.productPages.searching : translations.productPages.searchButton);

  const inputRef = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The words last asked for: by the timer, by Enter, or by the page itself.
  const asked = useRef(query);
  // A wait that is running calls the newest callbacks, whatever they were when it
  // started, and a parent that makes new functions on every render neither
  // restarts nor cancels it.
  const latest = useRef({ onSearch });
  useEffect(() => {
    latest.current = { onSearch };
  });

  const stopWaiting = useCallback(() => {
    if (timer.current !== null) {
      clearTimeout(timer.current);
      timer.current = null;
    }
  }, []);

  const startWaiting = useCallback(() => {
    stopWaiting();
    timer.current = setTimeout(() => {
      timer.current = null;
      const words = cleanQuery(inputRef.current?.value);
      if (words === asked.current) return;
      asked.current = words;
      latest.current.onSearch?.(words);
    }, SEARCH_DELAY_MS);
  }, [stopWaiting]);

  // Once, after mount: words typed before React started are in the box (hydration
  // leaves an uncontrolled box alone) and nobody has asked for them. And the wait
  // is called off when the box goes away.
  useEffect(() => {
    if (latest.current.onSearch && cleanQuery(inputRef.current?.value) !== asked.current) startWaiting();
    return stopWaiting;
  }, [startWaiting, stopWaiting]);

  // The page's query changed. When it is the one that was asked for, it is the
  // answer to the person's own typing: the box is left alone, they may be typing
  // more already. Anything else came from outside: show it, and drop a wait.
  useLayoutEffect(() => {
    if (query === asked.current) return;
    stopWaiting();
    asked.current = query;
    if (inputRef.current) inputRef.current.value = query;
  }, [query, stopWaiting]);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    stopWaiting();
    // No callback: nothing of ours, next/form goes to /products?q=… as it always did.
    if (!onSubmitSearch) return;
    event.preventDefault();
    const input = inputRef.current;
    const words = cleanQuery(input?.value);
    asked.current = words;
    // The phone's keyboard closes, and the results are in view.
    input?.blur();
    onSubmitSearch(words);
  };

  return (
    <Form
      action="/products"
      prefetch={false}
      role="search"
      onSubmit={handleSubmit}
      className={`flex h-14 items-center rounded-full border border-[var(--brand-line)] bg-[var(--brand-tint)] pl-[18px] pr-[5px] min-[760px]:pl-[22px] min-[760px]:pr-[6px] focus-within:outline-3 focus-within:outline-offset-2 focus-within:outline-[var(--brand-orange)] ${className}`.trim()}
    >
      <MagnifierIcon className="mr-2.5 shrink-0 text-[var(--brand-text-soft)]" />
      <label htmlFor={inputId} className="sr-only">
        {label}
      </label>
      <input
        id={inputId}
        type="search"
        name="q"
        ref={inputRef}
        defaultValue={query}
        onChange={onSearch ? startWaiting : undefined}
        onFocus={onFocus ? () => onFocus() : undefined}
        placeholder={t(translations.productPages.searchPlaceholder)}
        maxLength={100}
        // Chrome keeps what was typed in a field called q and offers it in a list of
        // its own, which takes the arrow keys and would cover the page's own list.
        autoComplete="off"
        // The little X the browser draws inside a search box once something is
        // typed is hidden: it is not part of the design.
        className="h-11 min-w-0 flex-1 bg-transparent text-base text-[var(--brand-navy)] outline-none placeholder:text-[var(--brand-text-soft)] min-[760px]:text-[17px] [&::-webkit-search-cancel-button]:hidden"
      />
      <button
        type="submit"
        aria-label={buttonText}
        aria-busy={busy ? "true" : undefined}
        className="inline-flex h-11 w-[46px] shrink-0 cursor-pointer items-center justify-center rounded-full bg-[var(--brand-orange)] font-bold text-[var(--brand-navy)] hover:bg-[var(--brand-orange-hover)] min-[760px]:w-auto min-[760px]:px-6 min-[760px]:text-[17px]"
      >
        <span className="hidden min-[760px]:inline">{buttonText}</span>
        <MagnifierIcon className={busy ? "motion-safe:animate-pulse min-[760px]:hidden" : "min-[760px]:hidden"} />
      </button>
    </Form>
  );
}
