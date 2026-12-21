// The width of the home page's catalog part — the categories, the recommended
// products and the skeleton that stands in for them — in ONE place, so the
// three never drift apart. 1440px at most, 24px each side on a phone, 40px
// from 760px.
//
// Not the site's older shared wrapper class: its padding is written outside
// any layer, so it beats Tailwind's on the same element and the padding could
// never be changed here.
export const CONTENT_WIDTH = "mx-auto w-full max-w-[1440px] px-6 min-[760px]:px-10";
