// The slices of the dashboard's สัดส่วนตามหมวดหมู่ chart. Pure — the chart
// draws them, the tests pin them.
import type { TopItem } from "./types";
import { MONEY_IN_COLOR } from "./chartColours";

/**
 * How many categories are named before the rest fold into one "อื่นๆ" row, so
 * the list stays short. Every named category is the same orange (MONEY_IN_COLOR):
 * the bars are labelled with their names, so colour does not have to tell them
 * apart.
 */
export const MAX_NAMED_CATEGORIES = 8;

/** "ไม่ระบุหมวด" and the folded remainder are not categories: neutrals. */
export const UNCATEGORISED_COLOR = "#898781";
export const OTHER_COLOR = "#c3c2b7";

/**
 * How the store marks sales lines without a live category. A line with NO
 * category comes back with id "unknown"; a line whose category was DELETED
 * keeps that category's id but gets the fallback name — so one chart could show
 * several "ไม่ระบุหมวด" rows in different colours. Either mark puts a row in
 * the one grey uncategorised slice.
 */
const UNCATEGORISED_ID = "unknown";
const UNCATEGORISED_NAME = "ไม่ระบุหมวด";
const isUncategorised = (item: TopItem) => item.id === UNCATEGORISED_ID || item.name === UNCATEGORISED_NAME;

export interface CategorySlice {
  key: string;
  name: string;
  revenue: number;
  percentage: number;
  color: string;
}

const percentageOf = (value: number, total: number) =>
  total > 0 ? Math.round((value / total) * 10000) / 100 : 0;

/**
 * Categories with sales, largest first (the order the store returns), each in
 * the one orange. Past the eighth (MAX_NAMED_CATEGORIES), the rest fold into
 * one "อื่นๆ (n หมวด)" slice; everything uncategorised is ONE grey
 * "ไม่ระบุหมวด" slice. Both neutrals come last. Percentages are of the total of
 * every slice.
 */
export function categorySlices(items: readonly TopItem[]): CategorySlice[] {
  const sold = items.filter((item) => item.revenue > 0);
  const total = sold.reduce((sum, item) => sum + item.revenue, 0);
  const named = sold.filter((item) => !isUncategorised(item));
  const shown = named.slice(0, MAX_NAMED_CATEGORIES);
  const rest = named.slice(MAX_NAMED_CATEGORIES);
  const uncategorisedRevenue = sold.filter(isUncategorised).reduce((sum, item) => sum + item.revenue, 0);

  // Keys are namespaced: a category whose id happened to be "other" must not
  // collide with the folded slice.
  const slices: CategorySlice[] = shown.map((item) => ({
    key: `category:${item.id}`,
    name: item.name,
    revenue: item.revenue,
    percentage: percentageOf(item.revenue, total),
    color: MONEY_IN_COLOR,
  }));
  if (rest.length > 0) {
    const revenue = rest.reduce((sum, item) => sum + item.revenue, 0);
    slices.push({
      key: "other-categories",
      name: `อื่นๆ (${rest.length} หมวด)`,
      revenue,
      percentage: percentageOf(revenue, total),
      color: OTHER_COLOR,
    });
  }
  if (uncategorisedRevenue > 0) {
    slices.push({
      key: "uncategorised",
      name: UNCATEGORISED_NAME,
      revenue: uncategorisedRevenue,
      percentage: percentageOf(uncategorisedRevenue, total),
      color: UNCATEGORISED_COLOR,
    });
  }
  return slices;
}
