"use client";

// The home page's services: a picture of the lab and, beside it, one ROW per
// service. The WHOLE row is one link to the service's own page (app/services):
// that link is how people and crawlers find the pages. The arrow is decoration
// (aria-hidden); the heading and the description are the link's name.
//
// The menu links to /#services, so the id and the scroll margin stay: the
// margin is the fixed menu bar's height (h-20, md:h-24), so the jump does not
// land with the heading under the bar.
//
// One column on a phone (the picture on top), two from 760px (5fr / 7fr), the
// picture as tall as the rows. The colours are the variables in globals.css, the
// width is CONTENT_WIDTH.

import Image from "next/image";
import Link from "next/link";
import { useT } from "../i18n/LanguageContext";
import { translations } from "../i18n/translations";
import { serviceByIcon, servicePath } from "../lib/servicePages";
import Phrases from "./home/Phrases";
import { CONTENT_WIDTH } from "./home/homeStyles";

// The ring sits INSIDE the row, as in the category sheet: the rows run the full
// width of their column and a ring outside would be cut off by the page edge.
const FOCUS_RING =
  "focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-[var(--brand-orange)]";

export default function Services() {
  const t = useT();
  const items = translations.services.items;

  return (
    <section id="services" className="scroll-mt-20 md:scroll-mt-24 py-14 min-[760px]:py-24 bg-white">
      <div
        className={`${CONTENT_WIDTH} grid grid-cols-1 gap-7 min-[760px]:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] min-[760px]:gap-10 min-[1000px]:gap-18`}
      >
        <div className="relative aspect-[4/3] overflow-hidden rounded-[14px] bg-[var(--brand-tint-strong)] min-[760px]:aspect-auto min-[760px]:min-h-[560px]">
          <Image
            src="/images/service-calibration-new.png"
            alt={t(translations.services.photoAlt)}
            fill
            sizes="(min-width: 1440px) 540px, (min-width: 760px) 38vw, 100vw"
            className="object-cover object-[62%_50%]"
          />
        </div>

        <div className="min-[760px]:self-center">
          <h2 className="mb-5 text-balance text-[28px] font-bold leading-[1.3] text-[var(--brand-navy)] min-[760px]:text-[40px]">
            {/* Phrases: a phone breaks the heading between its phrases, "ดูแลครบ" / "ก่อนและหลังการขาย". */}
            <Phrases text={t(translations.services.title)} />
          </h2>

          <ul>
            {items.map((item, index) => {
              const page = serviceByIcon(item.icon);
              if (!page) return null;
              const last = index === items.length - 1;
              return (
                <li key={item.icon}>
                  <Link
                    href={servicePath(page.slug)}
                    className={`group relative block border-t border-[var(--brand-line)] pt-6 pb-5 min-[760px]:flex min-[760px]:items-center min-[760px]:gap-6 min-[760px]:py-[26px] ${last ? "border-b" : ""} ${FOCUS_RING}`}
                  >
                    <div className="min-w-0 flex-1">
                      <h3 className="text-[22px] leading-[1.35] font-bold text-[var(--brand-navy)] group-hover:text-[var(--brand-orange-text)]">
                        {t(item.title)}
                      </h3>
                      <p className="mt-1.5 text-pretty text-[17px] leading-[1.7] text-[var(--brand-text)]">
                        {t(item.desc)}
                      </p>
                      <span className="mt-0.5 flex min-h-12 items-center text-base font-bold text-[var(--brand-orange-text)] min-[760px]:mt-1.5 min-[760px]:block min-[760px]:min-h-0">
                        {t(translations.servicePages.learnMore)}
                      </span>
                    </div>
                    <span
                      aria-hidden="true"
                      className="absolute right-0 bottom-5 inline-flex size-12 shrink-0 items-center justify-center rounded-full border-[1.5px] border-[var(--brand-navy)] text-[var(--brand-navy)] transition-colors group-hover:border-[var(--brand-orange)] group-hover:bg-[var(--brand-orange)] min-[760px]:static"
                    >
                      <svg
                        viewBox="0 0 24 24"
                        width="20"
                        height="20"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <path d="M5 12h14M13 6l6 6-6 6" />
                      </svg>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </section>
  );
}
