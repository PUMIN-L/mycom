// The words and icons of the editors' preview ("ดูตัวอย่าง"): the save bar's button and the banner's
// button both read them, so the two cannot drift. The icons are written as escapes — no emoji and
// no variation selector (U+FE0F) typed into the source, where it cannot be seen.

/** The eye: the preview's icon. */
export const PREVIEW_ICON = "\u{1F441}";
/** The pencil (with its emoji selector): the icon of the way back to the editors. */
export const EDIT_ICON = "\u270F\uFE0F";
/** The button that shows the page as a visitor will see it. */
export const PREVIEW_LABEL = "ดูตัวอย่าง";
/** The button that goes back to the editors. */
export const BACK_TO_EDIT_LABEL = "กลับไปแก้ไข";
