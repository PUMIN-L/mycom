/**
 * The groups /crm/alerts splits its feed into, by how soon each alert is due:
 *
 *   late    เลยกำหนด     already past (the red tone)
 *   today   วันนี้        due today (the amber tone)
 *   week    ภายใน 7 วัน  1..7 days ahead
 *   later   ภายหลัง      more than 7 days ahead, no date at all, or unknown
 *
 * Pure: the page works out the tone (alertStyles.alertTone) and the number of
 * days ahead; nothing here reads the clock. The list it groups is ALREADY in
 * urgency order (alertSort.sortAlertsByUrgency), so a group keeps the order
 * its items came in — grouping never re-sorts.
 */

export type AlertGroup = "late" | "today" | "week" | "later";

/** The look of a card: the same three words as alertStyles.AlertTone (not
 *  imported, so this file does not depend on a page folder). */
type GroupTone = "late" | "today" | "normal";

/** The groups, top to bottom. */
export const ALERT_GROUP_ORDER: readonly AlertGroup[] = ["late", "today", "week", "later"];

/** What the heading of each group says. */
export const ALERT_GROUP_LABEL: Record<AlertGroup, string> = {
  late: "เลยกำหนด",
  today: "วันนี้",
  week: "ภายใน 7 วัน",
  later: "ภายหลัง",
};

/** How many days ahead still counts as "this week" (inclusive). */
const WEEK_DAYS = 7;

/**
 * Which group one alert is in. The tone decides เลยกำหนด and วันนี้ (a late or a
 * today alert stays there whatever `daysAhead` says); for everything else
 * `daysAhead` — days from today to the alert's date, null when it has none —
 * picks ภายใน 7 วัน (1 to 7) or ภายหลัง (anything else: no date, 8 or more
 * days, or a number that is not a day count).
 */
export function alertGroupOf(tone: GroupTone, daysAhead: number | null): AlertGroup {
  if (tone === "late") return "late";
  if (tone === "today") return "today";
  if (
    typeof daysAhead === "number" &&
    Number.isInteger(daysAhead) &&
    daysAhead >= 1 &&
    daysAhead <= WEEK_DAYS
  ) {
    return "week";
  }
  return "later";
}

/**
 * Split `items` into the groups, in ALERT_GROUP_ORDER. A group with nothing in
 * it is left out (no empty heading), and inside a group the items keep the
 * order they came in.
 */
export function groupAlerts<T>(
  items: readonly T[],
  groupOf: (item: T) => AlertGroup
): { group: AlertGroup; items: T[] }[] {
  const buckets = new Map<AlertGroup, T[]>();
  for (const item of items) {
    const group = groupOf(item);
    const bucket = buckets.get(group);
    if (bucket) bucket.push(item);
    else buckets.set(group, [item]);
  }
  const result: { group: AlertGroup; items: T[] }[] = [];
  for (const group of ALERT_GROUP_ORDER) {
    const bucket = buckets.get(group);
    if (bucket) result.push({ group, items: bucket });
  }
  return result;
}
