// The colours the dashboard's charts are drawn in — the only place they are
// written out. Every chart imports them, so a colour cannot drift into two
// different ones (the tests read this file's source and every other file's).
//
// Validated with a colour-blindness checker, and picked to sit with the site's
// brand orange and violet-navy: money is orange; cost and expense are two
// violets of clearly different depth.

/**
 * The one colour for money coming in, in BOTH bar charts and the orders chart:
 * ยอดขาย (top chart: `revenue`, the invoices issued, by issue date), รายรับ
 * (bottom chart: `received`, the money collected, by the day it was paid) and
 * ยอดตาม PO — different figures, one meaning, so they must never be able to
 * drift into two different colours. Also the category bars and the team's share
 * bars. It is the brand's hover orange, which is dark enough to read on white.
 */
export const MONEY_IN_COLOR = "#e85a00";

/**
 * ต้นทุนสินค้า (top chart) — a light violet. Deliberately NOT the deep violet of
 * the expense below: they mean different things (see §8b of ARCHITECTURE.md and
 * the permanent note under the charts).
 */
export const COST_COLOR = "#8b7be0";

/** รายจ่าย (bottom chart) — a deep violet: cost of goods plus the company's own expenses. */
export const EXPENSE_COLOR = "#5b45c4";

/** The marker under today's label on the charts' x-axis — the brand's orange for text on white. */
export const CURRENT_MARK_COLOR = "#b84700";
