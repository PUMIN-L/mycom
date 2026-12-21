"use client";

// The home page's "four easy steps": a navy panel with an ORDERED list. The big
// numbers are decoration (aria-hidden): the <ol> already says the order, and a
// screen reader would otherwise read "1" and then the heading.
//
// Three layouts. A phone: one column, the number at the left of the words, a
// line above each step. 760 to 999px: two columns, a line above each step, the
// number above the words. From 1000px: four columns with a line at the left of
// the 2nd to 4th, and the headings of the four steps share ONE row and the texts
// another, whatever the language — a subgrid (each <li> spans three rows of the
// list and the wrapper round the words disappears), not a fixed height.
//
// Each step's text is drawn with Phrases, so a narrow screen breaks it between
// phrases ("ซ่อมบำรุงและสอบเทียบ / หลังการขาย"), never inside one.
//
// The numbers are in the site's own font stack (digits are not in the Thai-only
// font), the colours are the variables in globals.css, the width is CONTENT_WIDTH.

import { useT } from "../../i18n/LanguageContext";
import { translations } from "../../i18n/translations";
import Phrases from "./Phrases";
import { CONTENT_WIDTH } from "./homeStyles";

export default function HomeSteps() {
  const t = useT();

  return (
    <section className="bg-white pb-14 min-[760px]:pb-24">
      <div className={CONTENT_WIDTH}>
        <div className="rounded-[14px] bg-[var(--brand-navy)] px-[22px] pt-9 pb-[22px] min-[760px]:px-[52px] min-[760px]:pt-14 min-[760px]:pb-[52px]">
          <h2 className="text-balance text-[28px] font-bold leading-[1.3] text-white min-[760px]:text-[40px]">
            {t(translations.home.stepsTitle)}
          </h2>

          {/* role="list": Safari and VoiceOver drop the list meaning of a list whose bullets are
              taken away, and the order is what the hidden numbers leave to the list. */}
          <ol
            role="list"
            className="mt-9 grid grid-cols-1 min-[760px]:grid-cols-2 min-[760px]:gap-x-12 min-[1000px]:grid-cols-4 min-[1000px]:gap-x-0"
          >
            {translations.home.steps.map((step, index) => (
              <li
                key={step.title.th}
                className="flex gap-[18px] border-t border-[var(--brand-navy-line)] py-5 min-[760px]:block min-[760px]:pt-[22px] min-[760px]:pb-[18px] min-[1000px]:row-span-3 min-[1000px]:grid min-[1000px]:grid-rows-subgrid min-[1000px]:gap-y-0 min-[1000px]:border-t-0 min-[1000px]:border-l min-[1000px]:px-7 min-[1000px]:pt-1 min-[1000px]:pb-0 min-[1000px]:first:border-l-0 min-[1000px]:first:pl-0 min-[1400px]:pr-3"
              >
                <div
                  aria-hidden="true"
                  className="min-w-[38px] shrink-0 text-[34px] leading-none font-bold text-[var(--brand-orange-on-navy)] min-[760px]:mb-3 min-[760px]:text-[44px] min-[1000px]:mb-[18px]"
                >
                  {index + 1}
                </div>
                <div className="min-w-0 min-[1000px]:contents">
                  <h3 className="text-balance text-[21px] leading-[1.35] font-bold text-white">{t(step.title)}</h3>
                  <p className="mt-2 text-pretty text-[16.5px] leading-[1.7] text-[var(--brand-on-navy-soft)]">
                    <Phrases text={t(step.text)} />
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}
