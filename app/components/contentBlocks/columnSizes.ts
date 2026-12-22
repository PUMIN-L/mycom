// ── The content column, and image `sizes` worked from it ───────────────────
// The page (ShowcaseClient.tsx) used to be one max-w-4xl column (864px of content) on every screen,
// which left a large monitor mostly empty. It now widens with the screen, up
// to the 1280px the rest of the site uses (.section-wrapper):
//   lg  max-w-5xl  1024 − 2×64 padding =  896px
//   xl  max-w-6xl  1152 − 128          = 1024px
//   2xl max-w-7xl  1280 − 128          = 1152px
// Every image `sizes` on the page comes from these, so the browser asks Cloudinary
// for a photo as wide as it is shown. Fixed widths from the old column would
// have fetched one too small, and blurred it. Change the page's container and you
// must change these with it.
const COLUMN_PX = { lg: 1024 - 128, xl: 1152 - 128, xxl: 1280 - 128 } as const;

/** `sizes` for an image: `small` below lg, then `px(column)` at each width. */
export function columnSizes(small: string, px: (column: number) => number): string {
  const at = (column: number) => `${Math.round(px(column))}px`;
  return `${small}, (max-width: 1279px) ${at(COLUMN_PX.lg)}, (max-width: 1535px) ${at(COLUMN_PX.xl)}, ${at(COLUMN_PX.xxl)}`;
}
