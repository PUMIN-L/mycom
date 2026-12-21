"use client";

// The search box of the home page and of /products: a plain GET form to
// /products?q=… — it works without JavaScript, and next/form turns it into a
// client-side navigation when JavaScript is there. prefetch={false}: the box is
// on pages that do not need /products yet, and the results page is built from
// what the visitor types, so there is nothing worth fetching ahead.
//
// The result of the search is drawn by ProductCatalogView; the words are
// cleaned and matched by lib/catalogSearch.ts.

import { useId } from "react";
import Form from "next/form";
import { useT } from "../i18n/LanguageContext";
import { translations } from "../i18n/translations";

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
  /** What the box starts with (the query on the results page). */
  defaultQuery?: string;
  /** Where it sits: margin, width. */
  className?: string;
}

export default function CatalogSearchForm({ defaultQuery = "", className = "" }: CatalogSearchFormProps) {
  const t = useT();
  const inputId = useId();
  const label = t(translations.productPages.searchLabel);
  const buttonText = t(translations.productPages.searchButton);

  return (
    <Form
      action="/products"
      prefetch={false}
      role="search"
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
        defaultValue={defaultQuery}
        placeholder={t(translations.productPages.searchPlaceholder)}
        maxLength={100}
        className="h-11 min-w-0 flex-1 bg-transparent text-base text-[var(--brand-navy)] outline-none placeholder:text-[var(--brand-text-soft)] min-[760px]:text-[17px]"
      />
      <button
        type="submit"
        aria-label={buttonText}
        className="inline-flex h-11 w-[46px] shrink-0 cursor-pointer items-center justify-center rounded-full bg-[var(--brand-orange)] font-bold text-[var(--brand-navy)] hover:bg-[var(--brand-orange-hover)] min-[760px]:w-auto min-[760px]:px-6 min-[760px]:text-[17px]"
      >
        <span className="hidden min-[760px]:inline">{buttonText}</span>
        <MagnifierIcon className="min-[760px]:hidden" />
      </button>
    </Form>
  );
}
