// How /crm/alerts looks, in one place (a Next page may export nothing but its
// page component, so what the page needs lives here — like customers/listStyles.ts).
//
// Every row takes its look from ONE word, its tone, the same for every type:
// red means "this is late", amber means "this is due today", everything else is
// calm gray. The per-type colours (blue visits, violet calls, cyan
// calibrations, …) are gone — the type is said by the chip's emoji and words.

import type { AlertGroup } from "../../lib/alertGroups";

export type AlertTone = "late" | "today" | "normal";

/** The fields this file reads. `data` is only checked at runtime — each card
 *  type has a different row shape and none of them is imported here. */
interface ToneAlert {
  type: string;
  data: object;
}

interface Fields {
  overdue?: unknown;
  scheduledDate?: unknown;
  billingDate?: unknown;
}

/** First 10 characters ("YYYY-MM-DD") of a date or datetime string, else "". */
function dayPart(value: unknown): string {
  return typeof value === "string" ? value.slice(0, 10) : "";
}

/**
 * Which tone a card has. Pure: `today` is Bangkok's calendar day and
 * `daysLeft` the days-left number the page already computed for a warranty or
 * a calibration (negative once past, null when it has no date) — pass null for
 * any other type. Nothing here reads the clock.
 *
 *   late    a visit/call the server flagged `overdue`; a warranty/calibration
 *           with days left < 0; a bill whose billing day has passed; every
 *           missing-document card ("ค้าง" by definition)
 *   today   a visit/call dated today (and not overdue); a warranty/calibration
 *           with 0 days left; a bill whose billing day is today
 *   normal  everything else (an incomplete card is always normal)
 */
export function alertTone(alert: ToneAlert, today: string, daysLeft: number | null): AlertTone {
  const data = alert.data as Fields;
  switch (alert.type) {
    case "schedule":
    case "customer_call":
      if (data.overdue === true) return "late";
      return dayPart(data.scheduledDate) === today ? "today" : "normal";
    case "warranty":
    case "calibration":
      if (daysLeft === null) return "normal";
      return daysLeft < 0 ? "late" : daysLeft === 0 ? "today" : "normal";
    case "billing_due": {
      const billingDate = dayPart(data.billingDate);
      if (billingDate === "") return "normal";
      return billingDate < today ? "late" : billingDate === today ? "today" : "normal";
    }
    case "missing_doc":
      return "late";
    default:
      return "normal";
  }
}

/** What every row shares; the tone adds its colours (TONE_CARD). A row is ONE
 *  alert in a thin band, not a tall card: tight padding (`pl-5` leaves room for
 *  the TONE_BAR). On a phone it is a 3-column GRID (AlertRow places the pieces
 *  on three short lines); from md it is one `flex` row. */
export const ROW_BASE =
  "rounded-2xl pl-5 pr-4 py-2 md:py-3 border transition-all cursor-pointer group relative overflow-hidden grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1.5 md:flex md:gap-4";

/** The thin bar down the left side of a row. */
export const TONE_BAR: Record<AlertTone, string> = {
  late: "bg-red-500",
  today: "bg-amber-400",
  normal: "bg-gray-200",
};

/** The little dot before a group's heading (เลยกำหนด / วันนี้ / ภายใน 7 วัน /
 *  ภายหลัง): the tone's own red and amber for the first two, plain gray after. */
export const GROUP_DOT: Record<AlertGroup, string> = {
  late: TONE_BAR.late,
  today: TONE_BAR.today,
  week: "bg-gray-400",
  later: "bg-gray-300",
};

/** The row itself. One hover for every type — no per-type hover border. */
export const TONE_CARD: Record<AlertTone, string> = {
  late: "bg-white border-red-200 hover:shadow-md",
  today: "bg-amber-50/60 border-amber-200 hover:shadow-md",
  normal: "bg-white border-gray-100 hover:shadow-md",
};

/** The type chip (top left): red only when late. */
export const TONE_CHIP: Record<AlertTone, string> = {
  late: "bg-red-50 text-red-700",
  today: "bg-gray-100 text-gray-700",
  normal: "bg-gray-100 text-gray-700",
};

/** The date / days pill (top right). Normal has no background on purpose. */
export const TONE_PILL: Record<AlertTone, string> = {
  late: "text-red-700 bg-red-50",
  today: "text-amber-800 bg-amber-100",
  normal: "text-gray-500",
};

// Buttons. The primary one is the brand orange with NAVY words — white on that
// orange is too faint (the dashboard's main button is the model). Sizes and
// padding are added where each button is used.
export const PRIMARY_BUTTON =
  "bg-[var(--brand-orange)] hover:bg-[var(--brand-orange-hover)] text-[var(--brand-navy)] font-semibold rounded-xl";
export const SECONDARY_BUTTON =
  "bg-white border border-gray-200 text-gray-700 hover:bg-gray-50 font-semibold rounded-xl";

/** Size and layout of a button in a row's actions (colours: the two above).
 *  `whitespace-nowrap` + `px-2.5`: three buttons share a row, and "เสร็จแล้ว"
 *  used to break into two lines when they were squeezed into a ~272px card. */
export const CARD_BUTTON =
  "px-2.5 py-2 text-sm whitespace-nowrap transition-colors flex items-center justify-center gap-1.5";
