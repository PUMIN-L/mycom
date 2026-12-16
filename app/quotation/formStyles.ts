/**
 * The look of the quotation FORM (never of the paper, `#quote-paper`: that is what
 * the PDF and the print are made from). One place, so the five section cards, their
 * labels, boxes, buttons and chips cannot drift apart, and so the components
 * beside the page (CustomerCard, QuoteSummaryBar) wear the same classes.
 *
 * Orange is the quotation's colour. Three kinds of button, three heights:
 *   - the toolbar's (primary / secondary / the way back)  40 px  min-h-10
 *   - small buttons inside a card                         32 px  h-8
 *   - chips                                               28 px  h-7
 * and every control has the same `focus-visible:` orange ring.
 */

/** The ring a keyboard user sees on any input, textarea or button. A box
 *  outline would be clipped by a scrolling card, a ring is not drawn outside
 *  what it can show; `outline-none` is only ever taken away WITH this in place. */
export const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 focus-visible:ring-offset-1";

// ── cards, headings, labels ─────────────────────────────────────────────────
/** One of the five section cards: the same padding and the same gap inside. */
export const SECTION = "bg-white rounded-2xl border border-gray-100 shadow-sm p-5 space-y-3";
/** A card inside a section card — a line of the quotation, a condition. */
export const SUBCARD = "rounded-xl border border-gray-200";
/** A section's heading (beside its number badge). */
export const SECTION_HEADING = "text-base font-bold text-gray-900";
/** A heading inside a section ("เงื่อนไขอื่นๆ"). */
export const SUBHEADING = "text-sm font-bold text-gray-800";
/** The label over a field. */
export const LABEL = "block text-xs font-semibold text-gray-600 mb-1";
/** A red " *" after a label for a field that cannot be left empty. A CSS
 *  `::after`, not a character in the label: the label's text stays exactly its
 *  words (its accessible name, and what the tests find it by). */
export const REQUIRED_STAR = "after:ml-0.5 after:text-red-500 after:content-['*']";
/** A line of small print under or beside a field. */
export const HINT = "text-xs text-gray-500";
/** A box (or card) that still lacks something once the admin has been sent back to it — กลับไปแก้, or a
 *  problem picked in the summary bar's list. The red the duplicate number already wears, with `!` on the
 *  border so it wins over a box's own grey one (INPUT, PICKER, DATE_INPUT, SUBCARD, SECTION). */
export const PROBLEM_BOX = "!border-red-400 ring-1 ring-red-300";
/** The short red line under such a box, saying what is wrong. */
export const PROBLEM_TEXT = "mt-1 text-xs font-semibold text-red-600";

// ── fields ──────────────────────────────────────────────────────────────────
/** Every text box and text area: 38 px at one line, the same border and radius. */
export const INPUT = `w-full min-h-[38px] px-3 py-2 bg-white border border-gray-200 rounded-lg text-sm ${FOCUS_RING}`;
/** The shared SearchableDropdown's button (passed as its `buttonClassName`). */
export const PICKER = `!px-3 !py-2 !rounded-lg !bg-white !border-gray-200 !shadow-none !text-sm h-[38px] ${FOCUS_RING}`;
/** The shared DatePicker's box (passed as its `className`): its own classes
 *  are brought to INPUT's look, and its indigo ring to ours. */
export const DATE_INPUT = `!px-3 !py-2 !rounded-lg !bg-white focus:!ring-orange-500 ${FOCUS_RING}`;

// ── buttons ─────────────────────────────────────────────────────────────────
const big = (extra: string) =>
  `inline-flex min-h-10 items-center justify-center rounded-xl text-sm font-semibold transition disabled:opacity-50 disabled:cursor-not-allowed ${FOCUS_RING} ${extra}`;
const small = (extra: string) =>
  `inline-flex h-8 items-center justify-center gap-1.5 rounded-lg text-sm font-semibold transition disabled:opacity-50 disabled:cursor-not-allowed ${FOCUS_RING} ${extra}`;
const chip = (extra: string) =>
  `h-7 rounded-full border px-2.5 text-xs font-medium transition-colors ${FOCUS_RING} ${extra}`;

/** The toolbar's main action. */
export const PRIMARY_BUTTON = big("gap-2 px-4 bg-orange-500 hover:bg-orange-600 text-white shadow-sm");
/** The toolbar's other actions — the same face as the admin's NavButton beside them. */
export const SECONDARY_BUTTON = big(
  "gap-2 px-4 bg-white border border-gray-300 text-gray-800 shadow-sm hover:border-orange-300 hover:bg-orange-50 hover:text-orange-700"
);
/** The way back, in the toolbar ("← ใบเสนอราคาที่บันทึกไว้"): a soft orange pill so it stands out (the owner, 2026-12-16), in the
 *  page's orange but light — orange-50 with an orange-300 line — so it is not mistaken for the solid orange main action. */
export const NAV_BUTTON = big("gap-1.5 px-3 bg-orange-50 text-orange-700 border border-orange-300 hover:bg-orange-100 hover:text-orange-800");

export const SMALL_PRIMARY_BUTTON = small("px-3 bg-orange-500 hover:bg-orange-600 text-white shadow-sm");
export const SMALL_SECONDARY_BUTTON = small("px-3 bg-white border border-gray-200 text-gray-700 hover:bg-gray-50");
/** "ยังขาด n อย่าง", the retry of a number check: something to look at. */
export const SMALL_WARNING_BUTTON = small("px-3 bg-amber-50 border border-amber-200 text-amber-700 hover:bg-amber-100");
/** …on the orange strip of a new version ("แก้ไขใบเดิม … แทน"). */
export const SMALL_ORANGE_BUTTON = small("px-3 bg-white border border-orange-200 text-orange-700 hover:bg-orange-100");
/** A button that is only words ("ย่อทั้งหมด", "เอารูปออก"). */
export const SMALL_TEXT_BUTTON = small("px-2 text-gray-600 hover:text-gray-900 hover:bg-gray-100");
/** …that takes something away ("เอารูปออก"). */
export const SMALL_DANGER_TEXT_BUTTON = small("px-2 text-gray-600 hover:text-red-600 hover:bg-red-50");
/** …in orange ("เพิ่มเงื่อนไข"). */
export const SMALL_ACCENT_TEXT_BUTTON = small("px-2 text-orange-600 hover:text-orange-700 hover:bg-orange-50");

/** A chip that is not on (the usual units, the ready-made conditions). */
export const CHIP_BUTTON = chip("bg-white border-gray-200 text-gray-600 hover:border-orange-300 hover:bg-orange-50 hover:text-orange-700");
/** The same chip when it is the one chosen. */
export const CHIP_BUTTON_ON = chip("bg-orange-50 border-orange-300 text-orange-700");
