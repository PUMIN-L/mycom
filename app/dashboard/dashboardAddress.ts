// What /dashboard keeps in its address, so a reload (or a link sent to someone)
// opens the same period on the same tab: `?period=<month|quarter|year>&value=<value>`
// and, when the tab is not ภาพรวม, `&tab=<ranking|records>`. Pure: the page reads
// the address once on arrival (readDashboardAddress) and writes it with
// replaceState on every change (dashboardSearch).
import {
  comparePeriods,
  currentPeriodValue,
  earliestPeriodValue,
  formatPeriodValue,
  parsePeriod,
  type PeriodNow,
  type PeriodType,
} from "../lib/dashboardPeriod";

/** The three parts of the page, in the order of its tabs. */
export type DashTab = "overview" | "ranking" | "records";

/** What an address says; a part it does not say — or says wrongly — is left out. */
export interface DashboardAddress {
  periodType?: PeriodType;
  periodValue?: string;
  tab?: DashTab;
}

const PERIOD_TYPES: readonly PeriodType[] = ["month", "quarter", "year"];

/**
 * Whether `value` is a period of `type` the page offers: it reads back as
 * itself (`parsePeriod` turns a malformed value into the current one, so
 * "2026-13" or "2026-5" comes back different), it is not in the future, and it
 * is not older than the pickers reach (the same rule as ◀ and the year list).
 */
function isOfferedPeriod(type: PeriodType, value: string, now: PeriodNow): boolean {
  if (formatPeriodValue(type, parsePeriod(type, value, now)) !== value) return false;
  if (comparePeriods(type, value, currentPeriodValue(type, now), now) > 0) return false;
  return comparePeriods(type, value, earliestPeriodValue(type, now), now) >= 0;
}

/**
 * The period and the tab an address (`window.location.search`) asks for — and
 * only what is right: anything else is ignored, so the page falls back to its
 * default for that part, with no error. A `value` with no valid `period` is
 * ignored; a valid `period` with no valid `value` opens that type's current
 * period; a `tab` other than ranking / records (ภาพรวม is the default) is ignored.
 */
export function readDashboardAddress(search: string, now: PeriodNow): DashboardAddress {
  const params = new URLSearchParams(search);
  const address: DashboardAddress = {};

  const type = params.get("period");
  const periodType = PERIOD_TYPES.find((t) => t === type);
  if (periodType) {
    const value = params.get("value");
    address.periodType = periodType;
    address.periodValue = value !== null && isOfferedPeriod(periodType, value, now) ? value : currentPeriodValue(periodType, now);
  }

  const tab = params.get("tab");
  if (tab === "ranking" || tab === "records") address.tab = tab;
  return address;
}

/**
 * The search string for what is on screen, built from the address as it is now
 * so every other parameter (`?edit=` opens a sale) stays: only `period`, `value`
 * and `tab` are set, and `tab` is taken out for ภาพรวม. "" or "?…".
 */
export function dashboardSearch(
  currentSearch: string,
  view: { periodType: PeriodType; periodValue: string; tab: DashTab }
): string {
  const params = new URLSearchParams(currentSearch);
  params.set("period", view.periodType);
  params.set("value", view.periodValue);
  if (view.tab === "overview") params.delete("tab");
  else params.set("tab", view.tab);
  const text = params.toString();
  return text ? `?${text}` : "";
}
