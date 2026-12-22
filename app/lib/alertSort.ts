/**
 * The order of the cards on /crm/alerts, by how urgent each one is.
 *
 * It lived inline in the page and put only OVERDUE visits and calls first, so a
 * call booked for TODAY sat below the missing documents and the expired
 * warranties. The tiers (lower comes first):
 *   0  schedule / customer_call that is overdue
 *   1  schedule / customer_call whose date is today
 *   2  missing_doc; billing_due whose billing day has come
 *   3  warranty / calibration with 0 or fewer days left
 *   4  everything else
 * Inside a tier the order the server sent is kept, except tiers 0 and 1, which
 * hold only dated items and go oldest first. (Tier 4 is not date-sorted: a
 * comparator that sorts only SOME pairs of a tier is not a consistent order,
 * and the server already sends visits and calls by date.)
 *
 * Pure: the page passes "today" (Bangkok's calendar day) and the days-left
 * numbers in, so nothing here reads the clock.
 */

/** The fields this file reads. `data` is only checked at runtime — each card
 *  type has a different row shape and none of them is imported here. */
export interface SortableAlert {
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

const isDated = (alert: SortableAlert) => alert.type === "schedule" || alert.type === "customer_call";

/**
 * Which tier a card is in. `daysLeft` is read for warranty and calibration
 * only (days until the warranty end / the calibration due day, null when there
 * is no date); pass null for any other type.
 */
export function alertUrgencyRank(alert: SortableAlert, today: string, daysLeft: number | null): number {
  const data = alert.data as Fields;
  if (isDated(alert)) {
    if (data.overdue === true) return 0;
    return dayPart(data.scheduledDate) === today ? 1 : 4;
  }
  if (alert.type === "missing_doc") return 2;
  if (alert.type === "billing_due") {
    const billingDate = dayPart(data.billingDate);
    return billingDate !== "" && billingDate <= today ? 2 : 4;
  }
  if (alert.type === "warranty" || alert.type === "calibration") {
    return daysLeft !== null && daysLeft <= 0 ? 3 : 4;
  }
  return 4;
}

interface Ranked<T extends SortableAlert> {
  alert: T;
  rank: number;
}

function compareRanked<T extends SortableAlert>(a: Ranked<T>, b: Ranked<T>): number {
  if (a.rank !== b.rank) return a.rank - b.rank;
  // Only tiers 0 and 1 are dated; equal days fall through to 0 (input order).
  if (a.rank <= 1) {
    const dayA = dayPart((a.alert.data as Fields).scheduledDate);
    const dayB = dayPart((b.alert.data as Fields).scheduledDate);
    if (dayA < dayB) return -1;
    if (dayA > dayB) return 1;
  }
  return 0;
}

/** Negative when `a` is more urgent than `b`, positive when `b` is, else 0. */
export function compareAlertsByUrgency<T extends SortableAlert>(
  a: T,
  b: T,
  today: string,
  daysLeftOf: (alert: T) => number | null
): number {
  return compareRanked(
    { alert: a, rank: alertUrgencyRank(a, today, daysLeftOf(a)) },
    { alert: b, rank: alertUrgencyRank(b, today, daysLeftOf(b)) }
  );
}

/** A new list, most urgent first. Array.prototype.sort is stable, so equal
 *  cards keep the order they came in. Each card's tier is worked out once. */
export function sortAlertsByUrgency<T extends SortableAlert>(
  alerts: readonly T[],
  today: string,
  daysLeftOf: (alert: T) => number | null
): T[] {
  return alerts
    .map((alert) => ({ alert, rank: alertUrgencyRank(alert, today, daysLeftOf(alert)) }))
    .sort(compareRanked)
    .map((ranked) => ranked.alert);
}
