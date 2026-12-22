import { NextRequest, NextResponse } from "next/server";
import { withRoute, requireAuth } from "../../../lib/apiHelpers";
import {
  getDashboardOverview,
  getRevenueByMonth,
  getRevenueByDay,
  getRevenueByQuarter,
  getRevenueByCategory,
  getTopProducts,
  getTopCustomers,
  getSalespersonLeaderboard,
  getPeriodDateRange
} from "../../../lib/salesDashboardStore";

// GET /api/admin/dashboard — aggregated stats for the dashboard page.
// Returns overview cards, chart data and rankings in one call to minimize
// round-trips from the client. No "smart insights": the page stopped showing
// them (2073ab9), and they cost about six more queries on every load and
// every ◀ ▶ (dashboard item 12) — getSmartInsights stays in the store, unused.
//
// Round 2, step 3 adds two things, both from the SAME store functions over other
// date ranges (no figure is worked out a second way): `trend` — the six months
// the big cards draw their line from (getRevenueByMonth, which fills an empty
// month with a zero row) — and `overview.sameLastYear` — the period's six
// figures one year earlier, for a month and a quarter (null for a year).
export const GET = withRoute(
  "โหลดข้อมูล Dashboard ไม่สำเร็จ",
  async (request: NextRequest) => {
    await requireAuth();

    const url = request.nextUrl;
    const periodType = url.searchParams.get("periodType") || "month";
    const periodValue = url.searchParams.get("periodValue") || undefined;
    
    const { curStart, curEnd, prevStart, prevEnd, trendStart, trendEnd, lastYearStart, lastYearEnd, periodLabel } =
      getPeriodDateRange(periodType, periodValue);
    const lastYear = lastYearStart !== null && lastYearEnd !== null ? { start: lastYearStart, end: lastYearEnd } : null;

    const [
      overviewData,
      revenueMonthly,
      trend,
      revenueQuarterly,
      revenueByCategory,
      topProducts,
      topCustomers,
      salespersonLeaderboard,
    ] = await Promise.all([
      getDashboardOverview(curStart, curEnd, prevStart, prevEnd, lastYear),
      periodType === "month" ? getRevenueByDay(curStart, curEnd) : getRevenueByMonth(curStart, curEnd),
      getRevenueByMonth(trendStart, trendEnd),
      getRevenueByQuarter(curStart, curEnd),
      getRevenueByCategory(curStart, curEnd),
      getTopProducts(10, curStart, curEnd),
      getTopCustomers(10, curStart, curEnd),
      getSalespersonLeaderboard(curStart, curEnd),
    ]);

    const overview = {
      ...overviewData,
      periodLabel
    };

    return NextResponse.json({
      overview,
      revenueMonthly,
      trend,
      revenueQuarterly,
      revenueByCategory,
      topProducts,
      topCustomers,
      salespersonLeaderboard,
    });
  }
);
