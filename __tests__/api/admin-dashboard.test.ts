// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock("@/app/lib/salesDashboardStore", () => {
  return {
    getDashboardOverview: vi.fn().mockResolvedValue({ currentMonth: {}, previousMonth: {}, expiringWarranties: 0 }),
    getRevenueByMonth: vi.fn().mockResolvedValue([]),
    getRevenueByDay: vi.fn().mockResolvedValue([]),
    getRevenueByQuarter: vi.fn().mockResolvedValue([]),
    getRevenueByCategory: vi.fn().mockResolvedValue([]),
    getTopProducts: vi.fn().mockResolvedValue([]),
    getTopCustomers: vi.fn().mockResolvedValue([]),
    getSalespersonLeaderboard: vi.fn().mockResolvedValue([]),
    getSmartInsights: vi.fn().mockResolvedValue([]),
    getPeriodDateRange: vi.fn().mockReturnValue({
      curStart: '2026-08-01', curEnd: '2026-09-01', prevStart: '2026-07-01', prevEnd: '2026-08-01',
      // the six months of the cards' trend line, and the same month a year earlier (round 2, step 3)
      trendStart: '2026-03-01', trendEnd: '2026-09-01', lastYearStart: '2025-08-01', lastYearEnd: '2025-09-01',
      periodLabel: 'เดือน ส.ค. 2026',
    }),
  };
});
import {
  getDashboardOverview,
  getRevenueByMonth,
  getRevenueByDay,
  getPeriodDateRange,
} from '@/app/lib/salesDashboardStore';

vi.mock('@/app/lib/session', () => ({ getSession: vi.fn() }));
import { getSession } from '@/app/lib/session';

const admin = { userId: '1', username: 'admin', expiresAt: new Date() } as any;

import { GET } from '@/app/api/admin/dashboard/route';

describe('Admin Dashboard API', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getSession).mockResolvedValue(null);
  });

  it('returns 401 if unauthenticated', async () => {
    const res = await GET(new NextRequest('http://localhost:3000/api/admin/dashboard'));
    expect(res.status).toBe(401);
  });

  it('returns dashboard aggregated data for authenticated user', async () => {
    vi.mocked(getSession).mockResolvedValue(admin);

    const res = await GET(new NextRequest('http://localhost:3000/api/admin/dashboard?year=2026'));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json).toHaveProperty('overview');
    expect(json).toHaveProperty('revenueMonthly');
    expect(json).toHaveProperty('revenueQuarterly');
    expect(json).toHaveProperty('revenueByCategory');
    expect(json).toHaveProperty('topProducts');
    expect(json).toHaveProperty('topCustomers');
    expect(json).toHaveProperty('salespersonLeaderboard');
    // Item 12: the insights are no longer worked out — nothing on the page shows them.
    expect(json).not.toHaveProperty('insights');
    expect(getRevenueByDay).toHaveBeenCalledWith('2026-08-01', '2026-09-01');
  });

  // ── Round 2, step 3: the 6-month trend and the same period last year ──────

  const TREND_ROWS = ['2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08'].map((period, i) => ({
    period, revenue: 1000 * (i + 1), received: 500, deals: 1, cost: 100, expense: 200, profit: 700, margin: 70,
  }));
  const YEAR_ROWS = [{ period: '2026-01', revenue: 1, received: 1, deals: 1, cost: 0, expense: 0, profit: 1, margin: 100 }];
  const askFor = (query: string) => GET(new NextRequest(`http://localhost:3000/api/admin/dashboard${query}`));

  it('adds `trend`: the SAME getRevenueByMonth over the six months getPeriodDateRange gives', async () => {
    vi.mocked(getSession).mockResolvedValue(admin);
    vi.mocked(getRevenueByMonth).mockResolvedValue(TREND_ROWS);

    const res = await askFor('?periodType=month&periodValue=2026-08');
    const json = await res.json();

    expect(getRevenueByMonth).toHaveBeenCalledWith('2026-03-01', '2026-09-01');
    expect(json.trend).toHaveLength(6);
    expect(json.trend).toEqual(TREND_ROWS);
  });

  it('keeps the chart\'s own revenueMonthly separate from `trend` for a year (both are monthly)', async () => {
    vi.mocked(getSession).mockResolvedValue(admin);
    vi.mocked(getRevenueByMonth).mockImplementation(async (from: string) => (from === '2026-03-01' ? TREND_ROWS : YEAR_ROWS));

    const json = await (await askFor('?periodType=year&periodValue=2026')).json();

    expect(getRevenueByMonth).toHaveBeenCalledTimes(2);
    expect(getRevenueByMonth).toHaveBeenCalledWith('2026-08-01', '2026-09-01'); // the chart: the period itself
    expect(getRevenueByMonth).toHaveBeenCalledWith('2026-03-01', '2026-09-01'); // the trend
    expect(json.revenueMonthly).toEqual(YEAR_ROWS);
    expect(json.trend).toEqual(TREND_ROWS);
  });

  it('asks for the same month last year with the overview — in one call, so the warranty question is not asked twice', async () => {
    vi.mocked(getSession).mockResolvedValue(admin);
    vi.mocked(getDashboardOverview).mockResolvedValueOnce({
      currentPeriod: { revenue: 5 }, previousPeriod: { revenue: 4 }, sameLastYear: { revenue: 3 }, expiringWarranties: 0,
    } as never);

    const json = await (await askFor('?periodType=month&periodValue=2026-08')).json();

    expect(getDashboardOverview).toHaveBeenCalledTimes(1);
    expect(getDashboardOverview).toHaveBeenCalledWith('2026-08-01', '2026-09-01', '2026-07-01', '2026-08-01', { start: '2025-08-01', end: '2025-09-01' });
    expect(json.overview.sameLastYear).toEqual({ revenue: 3 });
    expect(json.overview.periodLabel).toBe('เดือน ส.ค. 2026');
  });

  it('asks for no last-year range for a year, and says sameLastYear is null', async () => {
    vi.mocked(getSession).mockResolvedValue(admin);
    vi.mocked(getPeriodDateRange).mockReturnValueOnce({
      curStart: '2025-01-01', curEnd: '2026-01-01', prevStart: '2024-01-01', prevEnd: '2025-01-01',
      trendStart: '2025-07-01', trendEnd: '2026-01-01', lastYearStart: null, lastYearEnd: null, periodLabel: 'ปี 2025',
    });
    vi.mocked(getDashboardOverview).mockResolvedValueOnce({ currentPeriod: {}, previousPeriod: {}, sameLastYear: null, expiringWarranties: 0 } as never);

    const json = await (await askFor('?periodType=year&periodValue=2025')).json();

    expect(getDashboardOverview).toHaveBeenCalledWith('2025-01-01', '2026-01-01', '2024-01-01', '2025-01-01', null);
    expect(getRevenueByMonth).toHaveBeenCalledWith('2025-07-01', '2026-01-01');
    expect(json.overview.sameLastYear).toBeNull();
  });
});
