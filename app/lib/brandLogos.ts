// The logos of the brands the shop carries, for the home page's brand row
// (components/home/HomeBrands.tsx). Pure: a table, nothing else.
//
// Where they came from: each file was taken from the brand's own website on
// 2026-12-21 — A&D weighing.andonline.com, Binder binder-world.com, CanNeed
// canneed.com, GBPI gbpitester.com, GESTER gester-instruments.com, IMADA
// forcegauge.net, LONROY lonroy.com, Memmert memmert.com, Mitutoyo
// mitutoyo.co.jp, SUMSPRING sumspring.com, YASUDA yasudaseiki.com.
//
// A logo is a trademark: show it as it is — never recoloured, cropped or
// redrawn. The files are trimmed and kept at their own proportions; nothing is
// re-encoded on the way to the page (the component shows them `unoptimized`).
//
// `width` and `height` are the size the logo is SHOWN at (CSS pixels), chosen so
// that every logo looks equally heavy: about the same area, 44px tall and 164px
// wide at most. They keep the file's own proportions (a test checks it).
//
// A brand without a row is shown as its name. Missing today: OHAUS and COMETECH
// (only a version for a dark ground was found), 3NH, NEXTECH, MI-TECH, Shounuo,
// Yuanyao. To add one: put the file in public/images/brands/ and add its row
// here (a test fails for a file without a row, and for a row without a file).
//
// Do NOT take a logo from nextech.co.th (a till-system company) or from
// mi-tech.co.jp (water treatment): same names, other companies.

import type { Brand } from "./brands";

export interface BrandLogo {
  /** The file under public/ (svg or webp, under 30 KB). */
  src: string;
  /** The width it is shown at, in CSS pixels. */
  width: number;
  /** The height it is shown at, in CSS pixels. */
  height: number;
}

export const BRAND_LOGOS: Partial<Record<Brand, BrandLogo>> = {
  "A&D": { src: "/images/brands/and.webp", width: 86, height: 44 },
  Mitutoyo: { src: "/images/brands/mitutoyo.svg", width: 127, height: 34 },
  IMADA: { src: "/images/brands/imada.svg", width: 116, height: 37 },
  Memmert: { src: "/images/brands/memmert.svg", width: 130, height: 33 },
  Binder: { src: "/images/brands/binder.svg", width: 129, height: 33 },
  YASUDA: { src: "/images/brands/yasuda.webp", width: 125, height: 34 },
  GBPI: { src: "/images/brands/gbpi.webp", width: 164, height: 18 },
  SUMSPRING: { src: "/images/brands/sumspring.webp", width: 139, height: 31 },
  GESTER: { src: "/images/brands/gester.webp", width: 135, height: 32 },
  LONROY: { src: "/images/brands/lonroy.webp", width: 113, height: 38 },
  CanNeed: { src: "/images/brands/canneed.webp", width: 115, height: 37 },
};
