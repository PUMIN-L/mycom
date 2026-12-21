"use client";

// The home page's "สินค้าแนะนำ": a few product cards — the best sellers the
// admin ranked, by rank (lib/homeCatalog.ts picks them). 4 in a row from
// 900px, 2 below. The words arrive as plain text already split into brand,
// name and sub line; nothing is cut or guessed here.
//
// The card's picture is decorative (alt=""): the brand, name and sub line sit
// beside it and are read as the link's name, so the picture is not read twice.

import Link from "next/link";
import SkeletonImage from "../SkeletonImage";
import { useLanguage, useT } from "../../i18n/LanguageContext";
import { translations } from "../../i18n/translations";
import { PRODUCTS_PATH } from "../../lib/catalogPaths";
import type { HomeRecommendedProduct } from "../../lib/homeCatalog";
import { localize } from "../../lib/localize";
import { CONTENT_WIDTH } from "./homeStyles";

export default function HomeRecommended({ products }: { products: HomeRecommendedProduct[] }) {
  const t = useT();
  const { lang } = useLanguage();

  if (products.length === 0) return null;

  return (
    <section className="py-14 min-[760px]:py-22 bg-[var(--brand-tint)]">
      <div className={CONTENT_WIDTH}>
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1">
          <h2 className="text-[28px] font-bold leading-[1.3] text-[var(--brand-navy)] min-[760px]:text-[40px]">
            {t(translations.home.recommended)}
          </h2>
          <Link
            href={PRODUCTS_PATH}
            className="inline-flex min-h-11 items-center gap-1 text-[17px] font-bold text-[var(--brand-orange-text)] hover:underline focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand-orange)]"
          >
            {t(translations.home.allProducts)}
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              width="18"
              height="18"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M9 5l7 7-7 7" />
            </svg>
          </Link>
        </div>

        <ul className="mt-8 grid grid-cols-2 gap-3 min-[900px]:grid-cols-4 min-[900px]:gap-5 min-[760px]:mt-10">
          {products.map((product) => {
            const name = localize(product, "name", lang);
            const sub = localize(product, "sub", lang);
            return (
              <li key={product.id} className="min-w-0">
                <Link
                  href={product.href}
                  className="group flex h-full flex-col overflow-hidden rounded-xl border border-[var(--brand-line)] bg-white hover:border-[var(--brand-navy)] focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand-orange)]"
                >
                  <div className="relative aspect-square bg-white">
                    {product.image !== "" && (
                      <SkeletonImage
                        src={product.image}
                        alt=""
                        fill
                        // The section is 1440px wide at most (CONTENT_WIDTH), so a card is never wider than 325px:
                        // (1360 - 3 gaps of 20) / 4. Past 1440px, 25vw would ask for a bigger file than is drawn.
                        sizes="(min-width: 1440px) 325px, (min-width: 900px) 25vw, 50vw"
                        trim
                        className="object-contain mix-blend-multiply p-4 min-[760px]:p-6"
                      />
                    )}
                    {product.badge && (
                      <span className="absolute left-3 top-3 rounded-full bg-[var(--brand-orange)] px-3 py-1 text-sm font-bold text-[var(--brand-navy)]">
                        Best Seller 🌟
                      </span>
                    )}
                  </div>
                  <div className="flex-1 border-t border-[var(--brand-tint-strong)] px-3.5 pt-3 pb-4 min-[760px]:px-4.5 min-[760px]:pt-3.5 min-[760px]:pb-5">
                    {product.brand && (
                      <div className="text-[15px] font-bold text-[var(--brand-orange-text)] wrap-break-word">
                        {product.brand}
                      </div>
                    )}
                    <h3 className="mt-0.5 line-clamp-2 text-balance text-[18px] leading-[1.35] font-bold text-[var(--brand-navy)] wrap-break-word">
                      {name}
                    </h3>
                    <div className="mt-1 line-clamp-2 text-base leading-normal text-[var(--brand-text-soft)] wrap-break-word">
                      {sub}
                    </div>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
