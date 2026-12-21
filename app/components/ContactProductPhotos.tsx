"use client";

// The product photos that decorate the header of /contact: a grid of
// instruments "we supply and service", each a link to its product page. The
// photos are chosen by lib/contactShowcase.ts (public products with a picture,
// best sellers first, no photo twice, a whole number of rows — or none at all).
//
// Every photo sits in the same white, rounded, square frame with the picture
// CONTAINED (object-contain), so product shots on a white, grey or coloured
// background look even side by side.
//
// Only `import type` from contactShowcase: that file reads the product store
// (and so the database), which must not be bundled into the browser.

import Link from "next/link";
import SkeletonImage from "./SkeletonImage";
import { useLanguage, useT } from "../i18n/LanguageContext";
import { translations } from "../i18n/translations";
import { localize } from "../lib/localize";
import type { ContactProductPhoto } from "../lib/contactShowcase";

/** CONTACT_PHOTO_ROW (lib/contactShowcase.ts), the number of columns: the grid below is `grid-cols-3`. */
const COLUMNS = 3;

export default function ContactProductPhotos({ photos }: { photos: ContactProductPhoto[] }) {
  const t = useT();
  const { lang } = useLanguage();

  if (photos.length === 0) return null;

  return (
    <div>
      <div className="grid grid-cols-3 gap-3 sm:gap-4">
        {photos.map((photo, i) => {
          const name = localize(photo, "title", lang);
          // Past the first row, hidden on a phone: one row of three keeps the
          // contact channels close to the top of a small screen.
          const visibility = i >= COLUMNS ? "hidden sm:block" : "block";
          // From lg the middle column steps down a little, so the grid is not a
          // flat wall. Hover never moves a frame — only its shadow and the picture.
          const stagger = i % COLUMNS === 1 ? " lg:translate-y-6" : "";
          return (
            <Link
              key={photo.id}
              href={photo.href}
              aria-label={name}
              title={name}
              className={`group relative ${visibility} aspect-square overflow-hidden rounded-2xl border border-[var(--border-color)] bg-white shadow-[var(--shadow-premium)] transition-shadow hover:shadow-lg${stagger}`}
            >
              <SkeletonImage
                src={photo.image}
                alt={name}
                fill
                sizes="(min-width: 1024px) 200px, 30vw"
                className="object-contain p-3 sm:p-4 transition-transform duration-500 group-hover:scale-105"
              />
            </Link>
          );
        })}
      </div>

      {/* mt-4 on a phone; from lg the staggered middle column hangs 24px lower, so it clears it */}
      <div className="mt-4 flex items-center justify-between gap-4 lg:mt-10">
        <p className="text-sm text-[var(--brand-text-soft)]">{t(translations.contact.photosCaption)}</p>
        <Link
          href="/products"
          className="shrink-0 text-sm font-semibold text-[var(--accent)] transition-colors hover:text-[var(--accent-dark)]"
        >
          {t(translations.contact.photosAll)} <span aria-hidden="true">→</span>
        </Link>
      </div>
    </div>
  );
}
