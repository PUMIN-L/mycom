"use client";

// The home page's brand row: one EQUAL cell per brand, in the order of BRANDS
// (lib/brands.ts), centred. A brand that has a logo (lib/brandLogos.ts) shows the
// logo, as the file is — never recoloured, cropped or redrawn; a brand without
// one shows its name. No link, no number of brands, no carousel, no grey-scale.
//
// 3 cells in a row on a phone (64px tall), 4 from 760px (88px tall), 6 from
// 1000px. A last row that is not full stays centred, which is why the list is a
// wrapping flex row and not a grid. The logos are shown `unoptimized`: the files
// are small and already sized, and an SVG is not resized anyway.

import Image from "next/image";
import { useT } from "../../i18n/LanguageContext";
import { translations } from "../../i18n/translations";
import { BRANDS } from "../../lib/brands";
import { BRAND_LOGOS } from "../../lib/brandLogos";
import { CONTENT_WIDTH } from "./homeStyles";

export default function HomeBrands() {
  const t = useT();

  return (
    <section className="bg-white pb-14 min-[760px]:pb-24">
      <div className={CONTENT_WIDTH}>
        <h2 className="text-center text-[19px] leading-[1.4] font-bold text-[var(--brand-text-soft)]">
          {t(translations.home.brandsTitle)}
        </h2>
        <ul className="mx-auto mt-6 flex max-w-[1200px] flex-wrap justify-center">
          {BRANDS.map((brand) => {
            const logo = BRAND_LOGOS[brand];
            return (
              <li
                key={brand}
                className="flex h-16 w-1/3 items-center justify-center px-1 min-[760px]:h-22 min-[760px]:w-1/4 min-[1000px]:w-1/6"
              >
                {logo ? (
                  <Image
                    src={logo.src}
                    alt={brand}
                    width={logo.width}
                    height={logo.height}
                    unoptimized
                    className="h-auto max-w-[86%]"
                  />
                ) : (
                  <span className="text-center text-base font-bold text-[var(--brand-navy)] min-[760px]:text-2xl">
                    {brand}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
