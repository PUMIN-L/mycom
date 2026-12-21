"use client";

// The home page's category sheet: the site's own categories, each with the
// picture of one of its products, a search box (HomeSearch: it opens a short list
// of products under itself while somebody types), and a navy cell to all the
// products. It is the section the menu's "สินค้า" links to (/#products).
//
// EVERY category link is in the HTML from the start. On a phone only the first
// eight are shown (a CSS class, not a missing element), and a button opens the
// rest — so a search engine and a screen reader still get all of them.
//
// The words arrive as plain text (lib/homeCatalog.ts); the colours are the
// variables in globals.css; the width is CONTENT_WIDTH.

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import SkeletonImage from "../SkeletonImage";
import HomeSearch from "./HomeSearch";
import { useAuth } from "../../context/AuthContext";
import { useLanguage, useT } from "../../i18n/LanguageContext";
import { translations } from "../../i18n/translations";
import { PRODUCTS_PATH } from "../../lib/catalogPaths";
import { closingCellSpan, type HomeCategory } from "../../lib/homeCatalog";
import { localize } from "../../lib/localize";
import { CONTENT_WIDTH } from "./homeStyles";

/** How many categories a phone shows before the button. */
const PHONE_COUNT = 8;

// The navy cell fills the last row, so it spans a different number of columns
// at each width. Tailwind reads whole class names from this file: they are
// written out, never built from the number.
const SPAN_AT_760 = ["", "min-[760px]:col-span-1", "min-[760px]:col-span-2"];
const SPAN_AT_900 = ["", "min-[900px]:col-span-1", "min-[900px]:col-span-2", "min-[900px]:col-span-3"];
const SPAN_AT_1160 = [
  "",
  "min-[1160px]:col-span-1",
  "min-[1160px]:col-span-2",
  "min-[1160px]:col-span-3",
  "min-[1160px]:col-span-4",
];

const FOCUS_RING =
  "focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-[var(--brand-orange)]";

interface HomeCategoriesProps {
  categories: HomeCategory[];
  /** The public products, all categories together. */
  productCount: number;
}

export default function HomeCategories({ categories, productCount }: HomeCategoriesProps) {
  const t = useT();
  const { lang } = useLanguage();
  const { isLoggedIn } = useAuth();
  const [expanded, setExpanded] = useState(false);
  const ninthLink = useRef<HTMLAnchorElement>(null);

  // The button takes itself away when it is pressed: keep the keyboard where it was.
  useEffect(() => {
    if (expanded) ninthLink.current?.focus();
  }, [expanded]);

  const hasCategories = categories.length > 0;
  const collapsible = categories.length > PHONE_COUNT;
  const folded = collapsible && !expanded;
  const hiddenOnPhone = "hidden min-[760px]:flex";

  const lead = t(translations.home.categoriesLead).replace("{n}", () => String(productCount));

  const navySpan = hasCategories
    ? [
        SPAN_AT_760[closingCellSpan(categories.length, 2)],
        SPAN_AT_900[closingCellSpan(categories.length, 3)],
        SPAN_AT_1160[closingCellSpan(categories.length, 4)],
      ].join(" ")
    : "col-span-full";

  return (
    <section id="products" className="scroll-mt-20 md:scroll-mt-24 py-14 min-[760px]:py-24 bg-white">
      <div className={CONTENT_WIDTH}>
        <div className="flex flex-col gap-6 min-[1000px]:flex-row min-[1000px]:items-start min-[1000px]:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
              <h2 className="text-[28px] font-bold leading-[1.3] text-[var(--brand-navy)] min-[760px]:text-[40px]">
                {t(translations.home.categoriesTitle)}
              </h2>
              {isLoggedIn && (
                <Link
                  href={PRODUCTS_PATH}
                  className="inline-flex min-h-11 items-center text-base text-[var(--brand-text-soft)] underline hover:text-[var(--brand-orange-text)]"
                >
                  จัดการสินค้า
                </Link>
              )}
            </div>
            {hasCategories && (
              <p className="mt-3 text-balance text-base text-[var(--brand-text-soft)] min-[760px]:text-lg">{lead}</p>
            )}
          </div>
          <HomeSearch className="w-full max-w-[560px] min-[1000px]:w-[480px] min-[1000px]:shrink-0" />
        </div>

        <div className="mt-8 grid auto-rows-fr grid-cols-1 gap-px overflow-hidden rounded-[14px] border border-[var(--brand-line)] bg-[var(--brand-line)] min-[760px]:mt-12 min-[760px]:grid-cols-2 min-[900px]:grid-cols-3 min-[1160px]:grid-cols-4">
          {categories.map((category, index) => {
            const name = localize(category, "name", lang);
            const english = lang === "en" ? "" : category.name_en.trim();
            const showEnglish = english !== "" && english.toLowerCase() !== name.trim().toLowerCase();
            const cellClasses = folded && index >= PHONE_COUNT ? hiddenOnPhone : "flex";
            return (
              <Link
                key={category.id}
                ref={index === PHONE_COUNT ? ninthLink : undefined}
                href={category.path}
                className={`group ${cellClasses} min-w-0 items-center gap-3.5 bg-white px-4 py-3 hover:bg-[var(--brand-tint)] min-[760px]:py-5 min-[760px]:pr-3.5 min-[760px]:pl-[18px] ${FOCUS_RING}`}
              >
                <div className="relative h-[60px] w-[60px] shrink-0 min-[760px]:h-[84px] min-[760px]:w-[84px]">
                  {category.image !== "" && (
                    <SkeletonImage
                      src={category.image}
                      alt=""
                      fill
                      sizes="(min-width: 760px) 84px, 60px"
                      trim
                      className="object-contain mix-blend-multiply"
                    />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="text-balance text-base leading-[1.4] font-bold text-[var(--brand-navy)] wrap-break-word group-hover:text-[var(--brand-orange-text)] min-[760px]:text-[17px]">
                    {name}
                  </div>
                  {showEnglish && (
                    <div className="mt-0.5 text-sm text-[var(--brand-text-soft)] wrap-break-word">{english}</div>
                  )}
                </div>
              </Link>
            );
          })}

          <Link
            href={PRODUCTS_PATH}
            className={`group ${folded ? hiddenOnPhone : "flex"} min-w-0 items-center justify-between gap-4 bg-[var(--brand-navy)] px-7 py-5 ${navySpan} ${FOCUS_RING}`}
          >
            <span className="min-w-0">
              <span className="block text-[19px] font-bold text-white wrap-break-word">
                {t(translations.home.allProducts)}
              </span>
              {hasCategories && (
                <span className="mt-1 block text-base text-white/80">
                  {t(translations.productPages.itemCount).replace("{n}", () => String(productCount))}
                </span>
              )}
            </span>
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              width="32"
              height="32"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="shrink-0 text-[var(--brand-orange-on-navy)] transition-transform group-hover:translate-x-[3px]"
            >
              <path d="M5 12h14M13 6l6 6-6 6" />
            </svg>
          </Link>
        </div>

        {folded && (
          <button
            type="button"
            aria-expanded="false"
            onClick={() => setExpanded(true)}
            className="mt-4 inline-flex min-h-[52px] w-full cursor-pointer items-center justify-center rounded-[10px] border-2 border-[var(--brand-navy)] bg-white text-[17px] font-bold text-[var(--brand-navy)] hover:bg-[var(--brand-tint)] focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand-orange)] min-[760px]:hidden"
          >
            {t(translations.home.showAllCategories).replace("{n}", () => String(categories.length))}
          </button>
        )}
      </div>
    </section>
  );
}
