// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const conn = { query: vi.fn() };
vi.mock('@/app/lib/db', () => ({
  query: vi.fn(),
  withTransaction: vi.fn(async (fn: (c: typeof conn) => Promise<unknown>) => fn(conn)),
}));
import { query, withTransaction } from '@/app/lib/db';
import {
  addSalesRecord,
  getSalesRecord,
  updateSalesRecord,
  deleteSalesRecord,
  listSalesRecords,
  getDashboardOverview,
  getPeriodDateRange,
  getRevenueByMonth,
  getRevenueByDay,
  getRevenueByQuarter,
  getRevenueByCategory,
  getTopProducts,
  getTopCustomers,
  getSalespersonLeaderboard,
  getSmartInsights,
  recalcCostAmount,
  getCostItems,
  addCostItem,
  updateCostItem,
  deleteCostItem,
  createSaleWithLineItems,
  insertCreditSaleTx,
  insertDebitSaleTx,
  countSalesRecords,
  SALES_LIST_LIMIT,
  syncCostItems,
  ProductCostIsPerLineError,
  ProductCostNotAttributableError,
  SaleScalarsNotAttributableError,
  accountingDocsOf,
  refuseCreditNoteSale,
} from '@/app/lib/salesDashboardStore';

beforeEach(() => {
  vi.clearAllMocks();
  conn.query.mockReset();
});

describe('salesDashboardStore', () => {
  describe('CRUD Operations', () => {
    it('addSalesRecord inserts sanitized record and computes totalAmount if not provided', async () => {
      vi.mocked(query)
        .mockResolvedValueOnce([{ affectedRows: 1 }] as any) // INSERT
        .mockResolvedValueOnce([
          [
            {
              id: 'rec-1',
              salespersonId: 'sp-1',
              customerId: 'c-1',
              companyId: 'co-1',
              productId: 'p-1',
              productName: 'Scale A',
              categoryId: 1,
              qty: 2,
              unitPrice: 500,
              totalAmount: 1000,
              saleDate: '2026-08-22',
              quotationRef: 'QT-001',
              equipmentId: null,
              note: 'test note',
              createdAt: '2026-08-22T00:00:00.000Z',
            },
          ],
        ] as any); // getSalesRecord

      const res = await addSalesRecord({
        salespersonId: 'sp-1',
        customerId: 'c-1',
        companyId: 'co-1',
        productId: 'p-1',
        productName: '<b>Scale A</b>',
        categoryId: 1,
        qty: 2,
        unitPrice: 500,
        saleDate: '2026-08-22',
        quotationRef: 'QT-001',
        note: 'test note',
      });

      expect(res.id).toBe('rec-1');
      const insertCall = vi.mocked(query).mock.calls[0];
      expect(insertCall[0]).toContain('INSERT INTO sales_records');
      // productName should be sanitized
      expect(insertCall[1]![5]).toBe('Scale A');
      // totalAmount should be 2 * 500 = 1000
      expect(insertCall[1]![9]).toBe(1000);
    });

    it('getSalesRecord returns null when not found', async () => {
      vi.mocked(query).mockResolvedValueOnce([[]] as any);
      const res = await getSalesRecord('non-existent');
      expect(res).toBeNull();
    });

    it('updateSalesRecord updates and returns updated record', async () => {
      vi.mocked(query)
        .mockResolvedValueOnce([
          [
            {
              id: 'rec-1',
              salespersonId: 'sp-1',
              customerId: 'c-1',
              companyId: 'co-1',
              productId: 'p-1',
              productName: 'Scale A',
              categoryId: 1,
              qty: 1,
              unitPrice: 500,
              totalAmount: 500,
              saleDate: '2026-08-22',
              quotationRef: '',
              equipmentId: null,
              note: '',
              createdAt: '2026-08-22T00:00:00.000Z',
            },
          ],
        ] as any) // existing record check
        .mockResolvedValueOnce([[]] as any) // equipments check
        .mockResolvedValueOnce([[]] as never) // accounting document: none
        // The UPDATE itself now runs on the transaction connection (it has to
        // carry the edit down to the sale's line item atomically), so it is no
        // longer one of the module-level `query` calls.
        .mockResolvedValueOnce([
          [
            {
              id: 'rec-1',
              salespersonId: 'sp-1',
              customerId: 'c-1',
              companyId: 'co-1',
              productId: 'p-1',
              productName: 'Scale A Updated',
              categoryId: 1,
              qty: 3,
              unitPrice: 500,
              totalAmount: 1500,
              saleDate: '2026-08-22',
              quotationRef: '',
              equipmentId: null,
              note: '',
              createdAt: '2026-08-22T00:00:00.000Z',
            },
          ],
        ] as any) // reload
        .mockResolvedValueOnce([[]] as never) // its equipments
        .mockResolvedValueOnce([[]] as never); // its accounting document
      conn.query.mockImplementation(async (sql: string) =>
        sql.includes('FROM sales_record_items') ? [[{ id: 'sri-1' }]] : [[]]
      );

      const updated = await updateSalesRecord('rec-1', {
        productName: 'Scale A Updated',
        qty: 3,
      });

      expect(updated?.productName).toBe('Scale A Updated');
      expect(updated?.totalAmount).toBe(1500);
    });

    it('carries a scalar edit down to the sale\'s single line item, in the same transaction', async () => {
      const existing = {
        id: 'rec-1', salespersonId: 'sp-1', customerId: 'c-1', companyId: 'co-1',
        productId: 'p-1', productName: 'Scale A', categoryId: 1, qty: 1,
        unitPrice: 500, totalAmount: 500, costAmount: 0, saleDate: '2026-08-22',
        quotationRef: '', equipmentId: null, note: '', createdAt: '2026-08-22T00:00:00.000Z',
      };
      vi.mocked(query)
        .mockResolvedValueOnce([[existing]] as any) // existing record
        .mockResolvedValueOnce([[]] as any) // equipments
        .mockResolvedValueOnce([[]] as never) // accounting document: none
        .mockResolvedValueOnce([[{ ...existing, qty: 3, totalAmount: 1500 }]] as any) // reload
        .mockResolvedValueOnce([[]] as any);
      conn.query.mockImplementation(async (sql: string) =>
        sql.includes('FROM sales_record_items') ? [[{ id: 'sri-1' }]] : [[]]
      );

      await updateSalesRecord('rec-1', {
        productName: 'Scale A Updated',
        qty: 3,
        totalAmount: 1500,
      });

      const sqls = conn.query.mock.calls.map((c) => String(c[0]));
      expect(sqls.some((s) => s.includes('FOR UPDATE'))).toBe(true);
      // Without this the reports (which read line items since v33) would keep
      // showing the OLD product and amount forever while the sale row shows
      // the new one — SUM(items.totalAmount) must stay equal to the sale total.
      const lineUpdate = conn.query.mock.calls.find(
        (c) => String(c[0]).includes('UPDATE sales_record_items')
      );
      expect(lineUpdate).toBeDefined();
      expect(lineUpdate![1]).toEqual(['p-1', 'Scale A Updated', 1, 3, 500, 1500, 'sri-1']);
    });

    /**
     * The quotation-driven bill from the report: 2 lines (฿30,000 + ฿50,000),
     * so the sale row carries qty 2 / unitPrice 50,000 (the MAIN line) and
     * totalAmount 80,000 — a row whose own qty × unitPrice has never equalled
     * its total, because the scalar columns only ever restated the lines.
     */
    const MULTI_LINE_SALE = {
      id: 'rec-multi', salespersonId: 'sp-1', customerId: 'c-1', companyId: 'co-1',
      productId: 'p-b', productName: 'Scale B', categoryId: 1, qty: 2,
      unitPrice: 50000, totalAmount: 80000, costAmount: 0, saleDate: '2026-08-22',
      quotationRef: 'QT-9', poRef: 'PO-9', invoiceRef: '', equipmentId: null, note: '',
      createdAt: '2026-08-22T00:00:00.000Z',
    };

    /** Two line ids, then whatever `recalcSaleTotalsTx` asks for. */
    function installMultiLineConn(lineSum = 80000, lineQty = 2) {
      conn.query.mockImplementation(async (sql: string) => {
        const text = String(sql);
        if (text.includes('SELECT id FROM sales_record_items')) {
          return [[{ id: 'sri-1' }, { id: 'sri-2' }]];
        }
        if (text.includes('COUNT(*) AS lineCount')) {
          return [[{ lineCount: 2, totalAmount: lineSum, qty: lineQty }]];
        }
        if (text.includes('AS total')) return [[{ total: 0 }]];
        return [[]];
      });
    }

    it('REFUSES a scalar money edit on a MULTI-line bill, and writes nothing', async () => {
      // The exact scenario from the report: the admin opens the 2-line bill to
      // add the invoice number and "corrects" จำนวน 2 → 3, so the form recomputes
      // totalAmount = 3 × 50,000 = 150,000. Accepting that used to leave the
      // overview cards on ฿150,000 and the product/category reports on ฿80,000
      // for the same sale, permanently.
      vi.mocked(query)
        .mockResolvedValueOnce([[MULTI_LINE_SALE]] as any) // existing record
        .mockResolvedValueOnce([[]] as any); // equipments
      installMultiLineConn();

      await expect(
        updateSalesRecord('rec-multi', { qty: 3, totalAmount: 150000, invoiceRef: 'INV-1' })
      ).rejects.toThrow(SaleScalarsNotAttributableError);

      const sqls = conn.query.mock.calls.map((c) => String(c[0]));
      // Nothing at all was written — not the row, not the lines.
      expect(sqls.some((s) => s.includes('UPDATE sales_records'))).toBe(false);
      expect(sqls.some((s) => s.includes('UPDATE sales_record_items'))).toBe(false);
      expect(sqls.some((s) => s.includes('INSERT INTO sales_record_items'))).toBe(false);
      expect(sqls.some((s) => s.includes('DELETE'))).toBe(false);
    });

    it('names the refused fields, the line count and where to go — in Thai', async () => {
      vi.mocked(query)
        .mockResolvedValueOnce([[MULTI_LINE_SALE]] as any)
        .mockResolvedValueOnce([[]] as any);
      installMultiLineConn();

      let caught: unknown;
      try {
        await updateSalesRecord('rec-multi', { qty: 3, totalAmount: 150000 });
      } catch (e) {
        caught = e;
      }

      expect(caught).toBeInstanceOf(SaleScalarsNotAttributableError);
      const err = caught as SaleScalarsNotAttributableError;
      expect(err.lineCount).toBe(2);
      expect(err.fields).toEqual(['จำนวน', 'ยอดรวม']);
      expect(err.message).toContain('มีสินค้า 2 รายการ');
      expect(err.message).toContain('จำนวน / ยอดรวม');
      // A refusal the admin cannot act on is barely better than a wrong number.
      expect(err.message).toContain('รายการขาย');
      expect(err.message).toContain('ใบเสนอราคา');
      // Thai prose throughout — the only Latin left is the document names the
      // admin reads on the form itself (PO / Invoice).
      expect(err.message.replace(/PO|Invoice/g, '')).not.toMatch(/[a-z]{3}/i);
    });

    it('ALLOWS a non-money edit on a MULTI-line bill and re-derives the totals from the lines', async () => {
      // The same bill, already DRIFTED by the old behaviour: the row says
      // ฿150,000 while its two lines still add up to ฿80,000. Adding the invoice
      // number touches nothing the lines own, so it is allowed — and the repair
      // rides along, because nothing else in the app ever re-derives this row.
      const drifted = { ...MULTI_LINE_SALE, qty: 3, totalAmount: 150000 };
      vi.mocked(query)
        .mockResolvedValueOnce([[drifted]] as any) // existing record
        .mockResolvedValueOnce([[]] as any) // equipments
        .mockResolvedValueOnce([[]] as never) // accounting document: none
        .mockResolvedValueOnce([[{ ...drifted, invoiceRef: 'INV-1' }]] as any) // reload
        .mockResolvedValueOnce([[]] as any);
      installMultiLineConn();

      await updateSalesRecord('rec-multi', { invoiceRef: 'INV-1' });

      const sqls = conn.query.mock.calls.map((c) => String(c[0]));
      // The lines are authoritative: a scalar edit never rewrites them.
      expect(sqls.some((s) => s.includes('UPDATE sales_record_items'))).toBe(false);
      expect(sqls.some((s) => s.includes('INSERT INTO sales_record_items'))).toBe(false);
      // ...and the cached scalars are pulled back onto SUM(line items).
      const recalc = conn.query.mock.calls.find((c) =>
        String(c[0]).includes('UPDATE sales_records SET totalAmount = ?, qty = ?, costAmount = ?')
      );
      expect(recalc).toBeDefined();
      expect(recalc![1]).toEqual([80000, 2, 0, 'rec-multi']);
    });

    it('a re-save of a fully discounted sale keeps ฿0 — it is not healed back to qty × unitPrice', async () => {
      // The sale a 100% discount produces: the unit price is still the list
      // price the customer signed, and the money actually charged is ฿0. The
      // old `totalAmount > 0 ? totalAmount : qty * unitPrice` read that 0 as
      // "the caller sent nothing" and restored ฿5,000 — silently, on every
      // re-save, to the row AND to its line item.
      const existing = {
        id: 'rec-free', salespersonId: 'sp-1', customerId: 'c-1', companyId: '',
        productId: 'p-1', productName: 'Scale A', categoryId: 1, qty: 1,
        unitPrice: 5000, totalAmount: 0, costAmount: 0, saleDate: '2026-09-06',
        quotationRef: '', equipmentId: null, note: '', createdAt: '2026-09-06T00:00:00.000Z',
      };
      vi.mocked(query)
        .mockResolvedValueOnce([[existing]] as any) // existing record
        .mockResolvedValueOnce([[]] as any) // equipments
        .mockResolvedValueOnce([[]] as never) // accounting document: none
        .mockResolvedValueOnce([[{ ...existing, note: 'แถมเครื่อง' }]] as any) // reload
        .mockResolvedValueOnce([[]] as any);
      conn.query.mockImplementation(async (sql: string) =>
        sql.includes('FROM sales_record_items') ? [[{ id: 'sri-free' }]] : [[]]
      );

      await updateSalesRecord('rec-free', { note: 'แถมเครื่อง' });

      const rowUpdate = conn.query.mock.calls.find((c) =>
        String(c[0]).includes('UPDATE sales_records SET')
      );
      expect(rowUpdate![1]![8]).toBe(0); // totalAmount, not 5000
      const lineUpdate = conn.query.mock.calls.find((c) =>
        String(c[0]).includes('UPDATE sales_record_items')
      );
      expect(lineUpdate![1]).toEqual(['p-1', 'Scale A', 1, 1, 5000, 0, 'sri-free']);
    });

    it('updateSalesRecord returns null if record does not exist', async () => {
      vi.mocked(query).mockResolvedValueOnce([[]] as any);
      const res = await updateSalesRecord('non-existent', { qty: 2 });
      expect(res).toBeNull();
    });

    it('deleteSalesRecord deletes row and returns true on success', async () => {
      vi.mocked(query)
        .mockResolvedValueOnce([[]] as never) // no accounting document made this sale
        .mockResolvedValueOnce([{ affectedRows: 1 }] as never);
      const res = await deleteSalesRecord('rec-1');
      expect(res).toBe(true);
    });

    it('listSalesRecords applies filters properly', async () => {
      vi.mocked(query)
        .mockResolvedValueOnce([[{ id: 'rec-1', totalAmount: 1000 }]] as any)
        .mockResolvedValueOnce([[]] as any); // its line items

      const rows = await listSalesRecords({
        salespersonId: 'sp-1',
        customerId: 'c-1',
        categoryId: 2,
        dateFrom: '2026-01-01',
        dateTo: '2026-12-31',
      });

      expect(rows.length).toBe(1);
      const sqlCall = vi.mocked(query).mock.calls[0];
      expect(sqlCall[0]).toContain('WHERE sr.salespersonId = ? AND sr.customerId = ? AND sr.categoryId = ? AND sr.saleDate >= ? AND sr.saleDate <= ?');
      expect(sqlCall[1]).toEqual(['sp-1', 'c-1', 2, '2026-01-01', '2026-12-31']);
    });

    // The dashboard's Top 10 สินค้า counts line items, so its table must find a
    // bill by any product on it — the list carries them.
    it('listSalesRecords attaches every bill its products, in one query, in line order', async () => {
      vi.mocked(query)
        .mockResolvedValueOnce([[{ id: 'rec-1' }, { id: 'rec-2' }, { id: 'rec-3' }]] as any)
        .mockResolvedValueOnce([
          [
            { salesRecordId: 'rec-1', productId: 'p-a', productName: 'Scale A' },
            { salesRecordId: 'rec-2', productId: '', productName: 'ค่าติดตั้ง' },
            { salesRecordId: 'rec-1', productId: 'p-b', productName: 'Scale B' },
          ],
        ] as never)
        .mockResolvedValueOnce([[]] as never); // the accounting documents of those sales

      const rows = await listSalesRecords();

      expect(rows.map((r) => r.lineItems)).toEqual([
        [{ productId: 'p-a', productName: 'Scale A' }, { productId: 'p-b', productName: 'Scale B' }],
        [{ productId: '', productName: 'ค่าติดตั้ง' }],
        [],
      ]);
      expect(vi.mocked(query)).toHaveBeenCalledTimes(3);
      const [sql, params] = vi.mocked(query).mock.calls[1];
      expect(sql).toContain('FROM sales_record_items');
      expect(sql).toContain('WHERE salesRecordId IN (?, ?, ?)');
      expect(sql).toContain('ORDER BY sortOrder ASC');
      expect(params).toEqual(['rec-1', 'rec-2', 'rec-3']);
    });

    it('listSalesRecords asks for no line items when there are no sales', async () => {
      vi.mocked(query).mockResolvedValueOnce([[]] as any);
      expect(await listSalesRecords()).toEqual([]);
      expect(vi.mocked(query)).toHaveBeenCalledTimes(1);
    });
  });

  describe('getPeriodDateRange', () => {
    it('defaults to the Bangkok calendar month, not the server-local one, near a UTC day/month boundary', () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      try {
        // 2026-01-31T20:00:00Z is already 2026-02-01 03:00 in Bangkok.
        vi.setSystemTime(new Date('2026-01-31T20:00:00Z'));
        const range = getPeriodDateRange('month');
        expect(range.curStart).toBe('2026-02-01');
      } finally {
        vi.useRealTimers();
      }
    });

    it('defaults to the Bangkok calendar year near a UTC year boundary', () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      try {
        // 2025-12-31T20:00:00Z is already 2026-01-01 03:00 in Bangkok.
        vi.setSystemTime(new Date('2025-12-31T20:00:00Z'));
        const range = getPeriodDateRange('year');
        expect(range.curStart).toBe('2026-01-01');
      } finally {
        vi.useRealTimers();
      }
    });

    it('respects an explicit periodValue regardless of the current date', () => {
      const range = getPeriodDateRange('month', '2026-03');
      expect(range).toMatchObject({ curStart: '2026-03-01', curEnd: '2026-04-01', prevStart: '2026-02-01' });
    });

    // Round 2, step 3 — the trend's six months and the same period last year.
    describe('the trend and last-year ranges', () => {
      const at = (iso: string, fn: () => void) => {
        vi.useFakeTimers({ toFake: ['Date'] });
        try {
          vi.setSystemTime(new Date(iso));
          fn();
        } finally {
          vi.useRealTimers();
        }
      };

      it('a month: six months ending at it, and the same month a year earlier', () => {
        at('2026-12-10T05:00:00Z', () => {
          expect(getPeriodDateRange('month', '2026-11')).toMatchObject({
            trendStart: '2026-06-01', trendEnd: '2026-12-01', lastYearStart: '2025-11-01', lastYearEnd: '2025-12-01',
          });
        });
      });

      it('a quarter: six months ending at its last month, and the same quarter a year earlier', () => {
        at('2026-12-10T05:00:00Z', () => {
          expect(getPeriodDateRange('quarter', '2026-Q3')).toMatchObject({
            trendStart: '2026-04-01', trendEnd: '2026-10-01', lastYearStart: '2025-07-01', lastYearEnd: '2025-10-01',
          });
        });
      });

      it('a year: six months ending in December — and no last-year range (its previous period already is last year)', () => {
        at('2026-12-10T05:00:00Z', () => {
          expect(getPeriodDateRange('year', '2025')).toMatchObject({
            trendStart: '2025-07-01', trendEnd: '2026-01-01', lastYearStart: null, lastYearEnd: null,
          });
        });
      });

      it('this year\'s trend ends at the current month — never in empty future months', () => {
        at('2026-12-10T05:00:00Z', () => {
          expect(getPeriodDateRange('year', '2026')).toMatchObject({ trendStart: '2026-07-01', trendEnd: '2027-01-01' });
        });
        at('2026-08-10T05:00:00Z', () => {
          expect(getPeriodDateRange('year', '2026')).toMatchObject({ trendStart: '2026-03-01', trendEnd: '2026-09-01' });
          expect(getPeriodDateRange('quarter', '2026-Q3')).toMatchObject({ trendStart: '2026-03-01', trendEnd: '2026-09-01' });
        });
      });

      it('reads "now" in Bangkok, like the rest of the range: 31 Jan 20:00 UTC is already February there', () => {
        at('2026-01-31T20:00:00Z', () => {
          expect(getPeriodDateRange('month')).toMatchObject({ curStart: '2026-02-01', trendStart: '2025-09-01', trendEnd: '2026-03-01' });
        });
      });

      it('crosses the year: January 2026 → 2025-08 … 2026-01', () => {
        at('2026-12-10T05:00:00Z', () => {
          expect(getPeriodDateRange('month', '2026-01')).toMatchObject({ trendStart: '2025-08-01', trendEnd: '2026-02-01', lastYearStart: '2025-01-01', lastYearEnd: '2025-02-01' });
        });
      });
    });

    it('names the period in the Christian year, like every other date in the system', () => {
      expect(getPeriodDateRange('year', '2026').periodLabel).toBe('ปี 2026');
      expect(getPeriodDateRange('quarter', '2026-Q4').periodLabel).toBe('ไตรมาส 4 ปี 2026');
      expect(getPeriodDateRange('month', '2026-10').periodLabel).toBe('เดือน ต.ค. 2026');
    });

    it('spans a year and a quarter, with the period before it, across year boundaries', () => {
      expect(getPeriodDateRange('year', '2026')).toMatchObject({
        curStart: '2026-01-01', curEnd: '2027-01-01', prevStart: '2025-01-01', prevEnd: '2026-01-01',
      });
      expect(getPeriodDateRange('quarter', '2026-Q1')).toMatchObject({
        curStart: '2026-01-01', curEnd: '2026-04-01', prevStart: '2025-10-01', prevEnd: '2026-01-01',
      });
      expect(getPeriodDateRange('quarter', '2025-Q4')).toMatchObject({
        curStart: '2025-10-01', curEnd: '2026-01-01', prevStart: '2025-07-01',
      });
      expect(getPeriodDateRange('month', '2026-01')).toMatchObject({
        curStart: '2026-01-01', curEnd: '2026-02-01', prevStart: '2025-12-01',
      });
      expect(getPeriodDateRange('month', '2025-12')).toMatchObject({
        curStart: '2025-12-01', curEnd: '2026-01-01', prevStart: '2025-11-01',
      });
    });

    it('never builds a NaN date from a malformed value — the bad part becomes the current one', () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      try {
        vi.setSystemTime(new Date('2026-10-19T05:00:00Z'));
        expect(getPeriodDateRange('quarter', '2025-Q9')).toMatchObject({ curStart: '2025-10-01', curEnd: '2026-01-01' });
        expect(getPeriodDateRange('month', '2025-13')).toMatchObject({ curStart: '2025-10-01', curEnd: '2025-11-01' });
        expect(getPeriodDateRange('bogus', 'x')).toMatchObject({ curStart: '2026-10-01', periodLabel: 'เดือน ต.ค. 2026' });
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe('getDashboardOverview', () => {
    // The figures of ONE period come from one helper (periodFigures), which asks
    // for its four numbers together: sales, expenses, new customers, quotations.
    // So the queries go: the current period's four, the previous period's four,
    // [the same period last year's four, when asked for], then the warranty count.
    type Figures = { revenue?: number; deals?: number; cost?: number; exp?: number; cust?: number; quot?: number };
    const mockPeriod = (f: Figures = {}) => {
      vi.mocked(query)
        .mockResolvedValueOnce([[{ revenue: f.revenue ?? 0, deals: f.deals ?? 0, cost: f.cost ?? 0 }]] as any)
        .mockResolvedValueOnce([[{ expenses: f.exp ?? 0 }]] as any)
        .mockResolvedValueOnce([[{ cnt: f.cust ?? 0 }]] as any)
        .mockResolvedValueOnce([[{ cnt: f.quot ?? 0 }]] as any);
    };
    const mockAllQueries = (overrides: Partial<Record<string, any>> = {}) => {
      mockPeriod({ revenue: overrides.curRevenue, deals: overrides.curDeals, cost: overrides.curCost, exp: overrides.curExp, cust: overrides.curCust, quot: overrides.curQuot });
      mockPeriod({ revenue: overrides.prevRevenue, deals: overrides.prevDeals, cost: overrides.prevCost, exp: overrides.prevExp, cust: overrides.prevCust, quot: overrides.prevQuot });
      if (overrides.lastYear) mockPeriod(overrides.lastYear);
      vi.mocked(query).mockResolvedValueOnce([[{ cnt: overrides.expiring ?? 0 }]] as any);
    };

    it('computes revenue/cost/profit and new-customer counts for both periods', async () => {
      mockAllQueries({ curRevenue: 100000, curCost: 20000, curExp: 5000, curDeals: 10, curCust: 3, curQuot: 8, expiring: 2 });

      const result = await getDashboardOverview('2026-08-01', '2026-09-01', '2026-07-01', '2026-08-01');

      expect(result.currentPeriod).toEqual({
        revenue: 100000, deals: 10, newCustomers: 3, quotations: 8, cost: 25000, profit: 75000,
      });
      expect(result.expiringWarranties).toBe(2);
    });

    it('counts DEALS — every delivery of one customer PO (dealId, v51) is one deal, in both periods', async () => {
      mockAllQueries();
      await getDashboardOverview('2026-08-01', '2026-09-01', '2026-07-01', '2026-08-01');
      const dealCalls = vi.mocked(query).mock.calls.filter(([sql]) => String(sql).includes(' AS deals'));
      expect(dealCalls).toHaveLength(2);
      for (const [sql] of dealCalls) expect(sql).toContain('COUNT(DISTINCT CASE WHEN totalAmount >= 0 THEN COALESCE(dealId, id) END) AS deals');
    });

    it('counts ONLY quotation docNos (QT prefix), not invoices/billing notes/receipts sharing the same ledger', async () => {
      mockAllQueries();

      await getDashboardOverview('2026-08-01', '2026-09-01', '2026-07-01', '2026-08-01');

      const quotCalls = vi.mocked(query).mock.calls.filter(([sql]) => String(sql).includes('used_docnos'));
      expect(quotCalls).toHaveLength(2); // current + previous period
      for (const [sql] of quotCalls) {
        expect(sql).toContain("docNo LIKE 'QT%'");
      }
    });

    // customers.createdAt and used_docnos.createdAt are UTC ISO strings. A plain "2026-08-01" bound is
    // 07:00 Thai time on the 1st, so a customer added between 00:00 and 07:00 there counted in the month before.
    it('bounds new customers and quotations by Bangkok midnight (UTC ISO), for both periods', async () => {
      mockAllQueries();

      await getDashboardOverview('2026-08-01', '2026-09-01', '2026-07-01', '2026-08-01');

      const calls = vi.mocked(query).mock.calls;
      const customerCalls = calls.filter(([sql]) => String(sql).includes('FROM customers'));
      const quotationCalls = calls.filter(([sql]) => String(sql).includes('used_docnos'));
      // current period first, then the previous one
      expect(customerCalls.map(([, params]) => params)).toEqual([
        ['2026-07-31T17:00:00.000Z', '2026-08-31T17:00:00.000Z'],
        ['2026-06-30T17:00:00.000Z', '2026-07-31T17:00:00.000Z'],
      ]);
      expect(quotationCalls.map(([, params]) => params)).toEqual([
        ['2026-07-31T17:00:00.000Z', '2026-08-31T17:00:00.000Z'],
        ['2026-06-30T17:00:00.000Z', '2026-07-31T17:00:00.000Z'],
      ]);
    });

    it('keeps plain dates for the sales, expenses and warranty queries', async () => {
      mockAllQueries();

      await getDashboardOverview('2026-08-01', '2026-09-01', '2026-07-01', '2026-08-01');

      const calls = vi.mocked(query).mock.calls;
      const paramsOf = (needle: string) => calls.filter(([sql]) => String(sql).includes(needle)).map(([, params]) => params);
      expect(paramsOf('FROM sales_records')).toEqual([
        ['2026-08-01', '2026-09-01'],
        ['2026-07-01', '2026-08-01'],
      ]);
      expect(paramsOf('FROM expenses')).toEqual([
        ['2026-08-01', '2026-09-01'],
        ['2026-07-01', '2026-08-01'],
      ]);
      for (const [sql, params] of calls) {
        if (String(sql).includes('FROM customer_equipments')) {
          // the Bangkok calendar day of "now" — a plain date, never an ISO instant
          for (const p of params as string[]) expect(p).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        }
      }
    });

    it('uses the Bangkok calendar date for the warranty-expiry window, not the server-local one', async () => {
      // 2026-01-01T20:00:00Z is already 2026-01-02 03:00 in Bangkok (UTC+7).
      vi.useFakeTimers({ toFake: ['Date'] });
      try {
        vi.setSystemTime(new Date('2026-01-01T20:00:00Z'));
        mockAllQueries();

        await getDashboardOverview('2026-08-01', '2026-09-01', '2026-07-01', '2026-08-01');

        const warrantyCall = vi.mocked(query).mock.calls.find(([sql]) => String(sql).includes('customer_equipments'));
        expect(warrantyCall?.[1]).toEqual(['2026-01-02', '2026-02-01']);
      } finally {
        vi.useRealTimers();
      }
    });

    // Round 2, step 3 — the same period one year earlier, for the second change line.
    describe('the same period last year (sameLastYear)', () => {
      const LAST_YEAR = { start: '2025-08-01', end: '2025-09-01' };

      it('is null when no last-year range is asked for (a year\'s own previous period already IS last year), and the existing answers are unchanged', async () => {
        mockAllQueries({ curRevenue: 100000, curCost: 20000, curExp: 5000, curDeals: 10, curCust: 3, curQuot: 8, prevRevenue: 80000, prevCost: 10000, prevExp: 2000, prevDeals: 6, prevCust: 1, prevQuot: 4, expiring: 2 });

        const result = await getDashboardOverview('2026-08-01', '2026-09-01', '2026-07-01', '2026-08-01');

        expect(result.sameLastYear).toBeNull();
        expect(result.currentPeriod).toEqual({ revenue: 100000, deals: 10, newCustomers: 3, quotations: 8, cost: 25000, profit: 75000 });
        expect(result.previousPeriod).toEqual({ revenue: 80000, deals: 6, newCustomers: 1, quotations: 4, cost: 12000, profit: 68000 });
        expect(result.expiringWarranties).toBe(2);
        // Nothing extra is asked of the database: the 9 queries it always was.
        expect(vi.mocked(query)).toHaveBeenCalledTimes(9);
      });

      it('is null for an explicit null range too', async () => {
        mockAllQueries();
        const result = await getDashboardOverview('2026-08-01', '2026-09-01', '2026-07-01', '2026-08-01', null);
        expect(result.sameLastYear).toBeNull();
        expect(vi.mocked(query)).toHaveBeenCalledTimes(9);
      });

      it('holds the SAME six figures as currentPeriod, worked out the same way, over the range asked for', async () => {
        mockAllQueries({
          curRevenue: 100000, curCost: 20000, curExp: 5000, curDeals: 10, curCust: 3, curQuot: 8, expiring: 2,
          lastYear: { revenue: 90000, deals: 7, cost: 30000, exp: 6000, cust: 4, quot: 9 },
        });

        const result = await getDashboardOverview('2026-08-01', '2026-09-01', '2026-07-01', '2026-08-01', LAST_YEAR);

        // cost = costAmount + expenses, profit = revenue - cost: exactly as currentPeriod's.
        expect(result.sameLastYear).toEqual({ revenue: 90000, deals: 7, newCustomers: 4, quotations: 9, cost: 36000, profit: 54000 });
        expect(Object.keys(result.sameLastYear!).sort()).toEqual(Object.keys(result.currentPeriod).sort());
        expect(result.currentPeriod).toEqual({ revenue: 100000, deals: 10, newCustomers: 3, quotations: 8, cost: 25000, profit: 75000 });
      });

      it('reads the range as the other two periods are read: plain dates for sales and expenses, Bangkok midnight (UTC) for customers and quotations', async () => {
        mockAllQueries({ lastYear: {} });

        await getDashboardOverview('2026-08-01', '2026-09-01', '2026-07-01', '2026-08-01', LAST_YEAR);

        const calls = vi.mocked(query).mock.calls;
        const paramsOf = (needle: string) => calls.filter(([sql]) => String(sql).includes(needle)).map(([, params]) => params);
        expect(paramsOf('FROM sales_records')).toEqual([
          ['2026-08-01', '2026-09-01'],
          ['2026-07-01', '2026-08-01'],
          ['2025-08-01', '2025-09-01'],
        ]);
        expect(paramsOf('FROM expenses')).toEqual([
          ['2026-08-01', '2026-09-01'],
          ['2026-07-01', '2026-08-01'],
          ['2025-08-01', '2025-09-01'],
        ]);
        expect(paramsOf('FROM customers')[2]).toEqual(['2025-07-31T17:00:00.000Z', '2025-08-31T17:00:00.000Z']);
        expect(paramsOf('used_docnos')[2]).toEqual(['2025-07-31T17:00:00.000Z', '2025-08-31T17:00:00.000Z']);
        // …and counts deals and quotations by the same rules as the other two.
        const dealCalls = calls.filter(([sql]) => String(sql).includes(' AS deals'));
        expect(dealCalls).toHaveLength(3);
        for (const [sql] of dealCalls) expect(sql).toContain('COUNT(DISTINCT CASE WHEN totalAmount >= 0 THEN COALESCE(dealId, id) END) AS deals');
        for (const [sql] of calls.filter(([s]) => String(s).includes('used_docnos'))) expect(sql).toContain("docNo LIKE 'QT%'");
      });

      it('asks the warranty question ONCE, with or without a last-year range', async () => {
        mockAllQueries({ lastYear: {} });
        await getDashboardOverview('2026-08-01', '2026-09-01', '2026-07-01', '2026-08-01', LAST_YEAR);
        const warrantyCalls = (): number => vi.mocked(query).mock.calls.filter(([sql]) => String(sql).includes('customer_equipments')).length;
        expect(warrantyCalls()).toBe(1);
        expect(vi.mocked(query)).toHaveBeenCalledTimes(13);

        vi.mocked(query).mockReset();
        mockAllQueries();
        await getDashboardOverview('2026-08-01', '2026-09-01', '2026-07-01', '2026-08-01');
        expect(warrantyCalls()).toBe(1);
      });
    });
  });

  describe('Cost Items', () => {
    // recalcCostAmount locks the sale row (SELECT ... FOR UPDATE) before
    // summing+writing costAmount, so two concurrent cost-item edits on the
    // SAME sale can't interleave their read-modify-write and leave
    // costAmount out of sync with the true sum of sale_cost_items.
    it('recalcCostAmount locks the sale row, sums the items, and writes costAmount atomically', async () => {
      conn.query
        .mockResolvedValueOnce([[{ id: 'sale-1' }]]) // SELECT ... FOR UPDATE
        .mockResolvedValueOnce([[{ total: '300.00' }]]) // SELECT SUM
        .mockResolvedValueOnce([{ affectedRows: 1 }]); // UPDATE costAmount

      const total = await recalcCostAmount('sale-1');

      expect(total).toBe(300);
      expect(withTransaction).toHaveBeenCalledTimes(1);
      expect(conn.query.mock.calls[0][0]).toContain('FOR UPDATE');
      expect(conn.query.mock.calls[1][0]).toContain('SUM(amount)');
      expect(conn.query.mock.calls[2][0]).toContain('UPDATE sales_records');
      expect(conn.query.mock.calls[2][1]).toEqual([300, 'sale-1']);
    });

    it('recalcCostAmount treats no cost items as a total of 0', async () => {
      conn.query
        .mockResolvedValueOnce([[{ id: 'sale-1' }]])
        .mockResolvedValueOnce([[{ total: '0.00' }]])
        .mockResolvedValueOnce([{ affectedRows: 1 }]);

      expect(await recalcCostAmount('sale-1')).toBe(0);
    });

    it('addCostItem inserts a sanitized item and recalculates costAmount', async () => {
      vi.mocked(query)
        .mockResolvedValueOnce([{ affectedRows: 1 }] as any) // INSERT sale_cost_items
        .mockResolvedValueOnce([[{ id: 'ci-1', salesRecordId: 'sale-1', costType: 'transport', label: 'ค่ารถ', amount: 100, note: '' }]] as any); // final SELECT
      conn.query
        .mockResolvedValueOnce([[{ id: 'sale-1' }]])
        .mockResolvedValueOnce([[{ total: '100.00' }]])
        .mockResolvedValueOnce([{ affectedRows: 1 }]);

      const item = await addCostItem('sale-1', { costType: 'transport', label: '<b>ค่ารถ</b>', amount: 100 });

      expect(item.id).toBe('ci-1');
      const insertCall = vi.mocked(query).mock.calls[0];
      expect(insertCall[0]).toContain('INSERT INTO sale_cost_items');
      expect(insertCall[1]![2]).toBe('transport');
      expect(insertCall[1]![3]).toBe('ค่ารถ'); // HTML stripped
      expect(withTransaction).toHaveBeenCalledTimes(1); // recalc ran exactly once
    });

    it('addCostItem falls back to "other" for an invalid costType', async () => {
      vi.mocked(query)
        .mockResolvedValueOnce([{ affectedRows: 1 }] as any)
        .mockResolvedValueOnce([[{ id: 'ci-1' }]] as any);
      conn.query
        .mockResolvedValueOnce([[{ id: 'sale-1' }]])
        .mockResolvedValueOnce([[{ total: '0.00' }]])
        .mockResolvedValueOnce([{ affectedRows: 1 }]);

      await addCostItem('sale-1', { costType: 'not-a-real-type' as any, amount: 1 });
      expect(vi.mocked(query).mock.calls[0][1]![2]).toBe('other');
    });

    it('updateCostItem merges onto the existing item and recalculates costAmount', async () => {
      vi.mocked(query)
        .mockResolvedValueOnce([[{ id: 'ci-1', salesRecordId: 'sale-1', costType: 'other', label: 'x', amount: 50, note: '' }]] as any) // existing
        .mockResolvedValueOnce([{ affectedRows: 1 }] as any) // UPDATE
        .mockResolvedValueOnce([[{ id: 'ci-1', amount: 75 }]] as any); // final SELECT
      conn.query
        .mockResolvedValueOnce([[{ id: 'sale-1' }]])
        .mockResolvedValueOnce([[{ total: '75.00' }]])
        .mockResolvedValueOnce([{ affectedRows: 1 }]);

      const item = await updateCostItem('sale-1', 'ci-1', { amount: 75 });
      expect(item?.amount).toBe(75);
      expect(withTransaction).toHaveBeenCalledTimes(1);
      // Read and written only as an item OF THIS SALE.
      const calls = vi.mocked(query).mock.calls;
      expect(String(calls[0][0])).toContain('WHERE id = ? AND salesRecordId = ?');
      expect(calls[0][1]).toEqual(['ci-1', 'sale-1']);
      expect(String(calls[1][0])).toContain('WHERE id = ? AND salesRecordId = ?');
      expect(calls[1][1]!.slice(-2)).toEqual(['ci-1', 'sale-1']);
    });

    it('updateCostItem returns null for a missing item without recalculating', async () => {
      vi.mocked(query).mockResolvedValueOnce([[]] as any);
      const result = await updateCostItem('sale-1', 'missing', { amount: 1 });
      expect(result).toBeNull();
      expect(withTransaction).not.toHaveBeenCalled();
    });

    it("an item of ANOTHER sale is not found through this sale's URL — nothing written", async () => {
      // The lookup is scoped to the sale, so B's item reads as absent from A.
      vi.mocked(query).mockResolvedValueOnce([[]] as never);
      expect(await updateCostItem('sale-A', 'ci-of-B', { amount: 1 })).toBeNull();
      expect(vi.mocked(query).mock.calls[0][1]).toEqual(['ci-of-B', 'sale-A']);

      vi.mocked(query).mockClear();
      vi.mocked(query)
        .mockResolvedValueOnce([[]] as never)
        .mockResolvedValueOnce([{ affectedRows: 0 }] as never);
      expect(await deleteCostItem('sale-A', 'ci-of-B')).toBe(false);
      expect(String(vi.mocked(query).mock.calls[1][0])).toContain('DELETE FROM sale_cost_items WHERE id = ? AND salesRecordId = ?');
      expect(vi.mocked(query).mock.calls[1][1]).toEqual(['ci-of-B', 'sale-A']);

      // B's ต้นทุนสินค้า bucket, addressed through A: refused before any query.
      vi.mocked(query).mockClear();
      expect(await updateCostItem('sale-A', 'product-cost:sale-B', { amount: 1 })).toBeNull();
      expect(await deleteCostItem('sale-A', 'product-cost:sale-B')).toBe(false);
      expect(query).not.toHaveBeenCalled();
      expect(withTransaction).not.toHaveBeenCalled();
    });

    it('deleteCostItem removes the item and recalculates costAmount for its sale', async () => {
      vi.mocked(query)
        .mockResolvedValueOnce([[{ salesRecordId: 'sale-1' }]] as any) // existing lookup
        .mockResolvedValueOnce([{ affectedRows: 1 }] as any); // DELETE
      conn.query
        .mockResolvedValueOnce([[{ id: 'sale-1' }]])
        .mockResolvedValueOnce([[{ total: '0.00' }]])
        .mockResolvedValueOnce([{ affectedRows: 1 }]);

      const result = await deleteCostItem('sale-1', 'ci-1');
      expect(result).toBe(true);
      expect(withTransaction).toHaveBeenCalledTimes(1);
    });

    it('deleteCostItem does not recalculate when nothing was deleted', async () => {
      vi.mocked(query)
        .mockResolvedValueOnce([[]] as any) // existing lookup finds nothing
        .mockResolvedValueOnce([{ affectedRows: 0 }] as any); // DELETE affects nothing

      const result = await deleteCostItem('sale-1', 'missing');
      expect(result).toBe(false);
      expect(withTransaction).not.toHaveBeenCalled();
    });

    it('getCostItems returns the bill-level items ordered by createdAt', async () => {
      vi.mocked(query)
        .mockResolvedValueOnce([[{ id: 'ci-1' }, { id: 'ci-2' }]] as any)
        .mockResolvedValueOnce([[{ productCost: 0, createdAt: null }]] as any);
      const items = await getCostItems('sale-1');
      expect(items).toHaveLength(2);
      // The SELECT hides legacy product_cost rows: their money is on the line
      // item, so showing them would let a form re-submit a stale number.
      expect(String(vi.mocked(query).mock.calls[0][0])).toContain("costType <> 'product_cost'");
    });

    it('getCostItems reports the per-line product cost as ONE ต้นทุนสินค้า entry', async () => {
      vi.mocked(query)
        .mockResolvedValueOnce([[{ id: 'ci-1', costType: 'transport', amount: 3000 }]] as any)
        .mockResolvedValueOnce([[{ productCost: '12000.00', createdAt: '2026-03-10T00:00:00.000Z' }]] as any);

      const items = await getCostItems('sale-1');

      // What the cost calculator shows is exactly what costAmount counts.
      expect(items[0]).toMatchObject({
        salesRecordId: 'sale-1',
        costType: 'product_cost',
        label: 'ต้นทุนสินค้า',
        amount: 12000,
      });
      expect(items.map((i) => i.costType)).toEqual(['product_cost', 'transport']);
    });

    it('addCostItem refuses a bill-level product_cost and writes nothing', async () => {
      await expect(
        addCostItem('sale-1', { costType: 'product_cost', amount: 12000 })
      ).rejects.toThrow(ProductCostIsPerLineError);
      expect(query).not.toHaveBeenCalled();
      expect(withTransaction).not.toHaveBeenCalled();
    });
  });

  describe('Aggregations & Insights', () => {
    it('getRevenueByMonth returns 12 months with filled zero for missing months', async () => {
      vi.mocked(query)
        .mockResolvedValueOnce([
          [{ period: '2026-01', revenue: 50000, cost: 0, deals: 5 }],
        ] as any)
        .mockResolvedValueOnce([
          [{ period: '2026-01', expenses: 0 }],
        ] as any)
        .mockResolvedValueOnce([[]] as never); // no payments

      const months = await getRevenueByMonth('2026-01-01', '2027-01-01');
      expect(months.length).toBe(12);
      expect(months[0]).toEqual({ period: '2026-01', revenue: 50000, received: 0, deals: 5, cost: 0, expense: 0, profit: 50000, margin: 100 });
      expect(months[1]).toEqual({ period: '2026-02', revenue: 0, received: 0, deals: 0, cost: 0, expense: 0, profit: 0, margin: 0 });
    });

    it('getRevenueByMonth computes profit/margin correctly with non-zero cost AND expense', async () => {
      vi.mocked(query)
        .mockResolvedValueOnce([
          [{ period: '2026-01', revenue: 50000, cost: 10000, deals: 5 }],
        ] as any)
        .mockResolvedValueOnce([
          [{ period: '2026-01', expenses: 5000 }],
        ] as any)
        .mockResolvedValueOnce([[]] as never); // no payments

      const months = await getRevenueByMonth('2026-01-01', '2026-02-01');
      // profit = revenue - cost - rawExpense = 50000 - 10000 - 5000 = 35000
      // margin = round(35000 / 50000 * 10000) / 100 = 70
      // the "expense" field combines cost + rawExpense (10000 + 5000 = 15000)
      // so the dashboard chart's "รายจ่าย" series reads as total company
      // outflow, matching the overview card and the Expenses page total.
      expect(months[0]).toEqual({ period: '2026-01', revenue: 50000, received: 0, deals: 5, cost: 10000, expense: 15000, profit: 35000, margin: 70 });
    });

    // Round 2, step 3 — the 6-month trend line of the big cards: the SAME
    // getRevenueByMonth over six months, which fills an empty month with a zero row.
    it('getRevenueByMonth over the trend range gives exactly six months, the empty ones as zero rows', async () => {
      vi.mocked(query)
        .mockResolvedValueOnce([[
          { period: '2026-06', revenue: 10000, cost: 4000, deals: 2 },
          { period: '2026-11', revenue: 30000, cost: 5000, deals: 3 },
        ]] as any)
        .mockResolvedValueOnce([[{ period: '2026-11', expenses: 1000 }]] as any)
        .mockResolvedValueOnce([[]] as never); // no payments

      // 2026-11's trend range, as getPeriodDateRange gives it (pinned in its own tests above)
      const rows = await getRevenueByMonth('2026-06-01', '2026-12-01');

      expect(rows.map((r) => r.period)).toEqual(['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11']);
      expect(rows[0]).toMatchObject({ revenue: 10000, profit: 6000 });
      expect(rows[1]).toEqual({ period: '2026-07', revenue: 0, received: 0, deals: 0, cost: 0, expense: 0, profit: 0, margin: 0 });
      expect(rows[5]).toMatchObject({ revenue: 30000, profit: 24000 });
    });

    it('getRevenueByMonth queries with a %Y-%m period format', async () => {
      vi.mocked(query).mockResolvedValue([[]] as any);
      await getRevenueByMonth('2026-01-01', '2026-02-01');
      const salesSql = vi.mocked(query).mock.calls[0][0] as string;
      expect(salesSql).toContain("DATE_FORMAT(saleDate, '%Y-%m')");
      expect(salesSql).not.toContain('%Y-%m-%d');
    });

    it('getRevenueByDay returns one row per calendar day with correct profit/margin', async () => {
      vi.mocked(query)
        .mockResolvedValueOnce([
          [{ period: '2026-08-01', revenue: 1000, cost: 200, deals: 1 }],
        ] as any)
        .mockResolvedValueOnce([
          [{ period: '2026-08-01', expenses: 100 }],
        ] as any)
        .mockResolvedValueOnce([[]] as never); // no payments

      const days = await getRevenueByDay('2026-08-01', '2026-08-03');
      expect(days.length).toBe(2);
      // expense field = cost + rawExpense = 200 + 100 = 300 (combined total)
      expect(days[0]).toEqual({ period: '2026-08-01', revenue: 1000, received: 0, deals: 1, cost: 200, expense: 300, profit: 700, margin: 70 });
      expect(days[1]).toEqual({ period: '2026-08-02', revenue: 0, received: 0, deals: 0, cost: 0, expense: 0, profit: 0, margin: 0 });
    });

    it('getRevenueByDay queries with a %Y-%m-%d period format', async () => {
      vi.mocked(query).mockResolvedValue([[]] as any);
      await getRevenueByDay('2026-08-01', '2026-08-02');
      const salesSql = vi.mocked(query).mock.calls[0][0] as string;
      expect(salesSql).toContain("DATE_FORMAT(saleDate, '%Y-%m-%d')");
    });

    it('getRevenueByQuarter returns 4 quarters with no duplicate period labels', async () => {
      vi.mocked(query)
        .mockResolvedValueOnce([
          [{ period: '2026-Q1', revenue: 150000, cost: 0, deals: 12 }],
        ] as any)
        .mockResolvedValueOnce([
          [{ period: '2026-Q1', expenses: 0 }],
        ] as any)
        .mockResolvedValueOnce([[]] as never); // no payments

      const quarters = await getRevenueByQuarter('2026-01-01', '2027-01-01');
      expect(quarters.length).toBe(4);
      expect(quarters[0]).toEqual({ period: '2026-Q1', revenue: 150000, received: 0, deals: 12, cost: 0, expense: 0, profit: 150000, margin: 100 });
      expect(quarters[1]).toEqual({ period: '2026-Q2', revenue: 0, received: 0, deals: 0, cost: 0, expense: 0, profit: 0, margin: 0 });
      expect(new Set(quarters.map((q) => q.period)).size).toBe(quarters.length);
    });

    it('getRevenueByQuarter queries with a YEAR/QUARTER period format', async () => {
      vi.mocked(query).mockResolvedValue([[]] as any);
      await getRevenueByQuarter('2026-01-01', '2026-04-01');
      const salesSql = vi.mocked(query).mock.calls[0][0] as string;
      expect(salesSql).toContain("CONCAT(YEAR(saleDate), '-Q', QUARTER(saleDate))");
    });

    // ── รายรับ (`received`) — money actually collected, by the day it was paid ──
    // The third query of every period read: live acc_payments by paidDate, each
    // joined to its document, summed ex VAT (receivedRules.ts) and bucketed in JS
    // by the same keys as the sales rows. ยอดขาย (revenue) stays the invoices
    // by their issue date.
    describe('received (รายรับ — cash collected, ex VAT, by paidDate)', () => {
      /** A payment row as the SQL hands it back — BIGINT as numbers, the DECIMAL VAT rate as text. */
      const pay = (over: Record<string, unknown> = {}) => ({
        paidDate: '2026-01-15',
        amountSatang: 10_700_000,
        vatSatang: 700_000,
        receiptVatSatang: null,
        docType: 'INV',
        docTotalSatang: 10_700_000,
        docVatSatang: 700_000,
        docVatRate: '7.00',
        ...over,
      });
      /** Answers the three reads in the order the store makes them: sales, company expenses, payments. */
      const mockReads = (sales: unknown[], expenses: unknown[], payments: unknown[]) =>
        vi.mocked(query)
          .mockResolvedValueOnce([sales] as never)
          .mockResolvedValueOnce([expenses] as never)
          .mockResolvedValueOnce([payments] as never);

      it('sums each month\'s payments ex VAT, on the month they were PAID — a part payment per installment', async () => {
        mockReads([], [], [
          pay({ paidDate: '2026-01-15' }), // 107,000.00 incl. VAT -> 100,000.00
          pay({ paidDate: '2026-01-28', amountSatang: 5_350_000, vatSatang: 350_000 }), // 53,500.00 -> 50,000.00
          pay({ paidDate: '2026-02-03', amountSatang: 5_350_000, vatSatang: 350_000 }), // 50,000.00
        ]);

        const months = await getRevenueByMonth('2026-01-01', '2027-01-01');

        expect(months[0].received).toBe(150000);
        expect(months[1].received).toBe(50000);
        expect(months[2].received).toBe(0);
      });

      it('a month with no payment reads 0 — every period row carries `received`', async () => {
        mockReads([], [], [pay({ paidDate: '2026-04-10' })]);

        const months = await getRevenueByMonth('2026-01-01', '2027-01-01');

        expect(months).toHaveLength(12);
        expect(months.map((m) => m.received)).toEqual([0, 0, 0, 100000, 0, 0, 0, 0, 0, 0, 0, 0]);
      });

      it('leaves ยอดขาย, ต้นทุน, รายจ่าย and กำไร as they were — only `received` follows the payments', async () => {
        // An invoice issued in January and paid in March: the sale is January's, the money March's.
        mockReads(
          [{ period: '2026-01', revenue: 100000, cost: 40000, deals: 1 }],
          [{ period: '2026-01', expenses: 10000 }],
          [pay({ paidDate: '2026-03-05' })]
        );

        const [jan, , mar] = await getRevenueByMonth('2026-01-01', '2026-04-01');

        expect(jan).toEqual({ period: '2026-01', revenue: 100000, received: 0, deals: 1, cost: 40000, expense: 50000, profit: 50000, margin: 50 });
        expect(mar).toEqual({ period: '2026-03', revenue: 0, received: 100000, deals: 0, cost: 0, expense: 0, profit: 0, margin: 0 });
      });

      it('takes a refund off the month it was paid back — a negative row, minus its VAT share', async () => {
        mockReads([], [], [
          pay({ paidDate: '2026-02-03', amountSatang: 5_350_000, vatSatang: 350_000 }), // +50,000.00
          // 10,700.00 back to the customer on the 107,000.00 / 7,000.00 invoice (the row stores a VAT of 0)
          pay({ paidDate: '2026-02-20', amountSatang: -1_070_000, vatSatang: 0 }), // -10,000.00
        ]);

        const [, feb] = await getRevenueByMonth('2026-01-01', '2026-03-01');

        expect(feb.received).toBe(40000);
      });

      it('a month holding only a refund goes below zero (the money went out)', async () => {
        mockReads([], [], [pay({ paidDate: '2026-05-02', amountSatang: -1_070_000, vatSatang: 0 })]);

        const months = await getRevenueByMonth('2026-05-01', '2026-06-01');

        expect(months[0].received).toBe(-10000);
      });

      it('counts a deposit on a customer PO the day it came in — the VAT inside it taken out at the PO\'s rate', async () => {
        mockReads([], [], [
          pay({ paidDate: '2026-03-12', amountSatang: 5_350_000, vatSatang: null, docType: 'SO', docTotalSatang: 21_400_000, docVatSatang: 1_400_000, docVatRate: '7.00' }),
        ]);

        const months = await getRevenueByMonth('2026-03-01', '2026-04-01');

        expect(months[0].received).toBe(50000);
      });

      it('an older payment with no VAT of its own takes its receipt\'s VAT', async () => {
        mockReads([], [], [
          pay({ paidDate: '2026-06-09', amountSatang: 5_350_001, vatSatang: null, receiptVatSatang: 350_001 }),
        ]);

        const months = await getRevenueByMonth('2026-06-01', '2026-07-01');

        expect(months[0].received).toBe(50000);
      });

      it('an older payment with neither takes its share of the invoice\'s VAT', async () => {
        mockReads([], [], [pay({ paidDate: '2026-06-09', amountSatang: 5_350_000, vatSatang: null, receiptVatSatang: null })]);

        const months = await getRevenueByMonth('2026-06-01', '2026-07-01');

        expect(months[0].received).toBe(50000);
      });

      it('reads BIGINT that arrives as text, and sums in satang before it makes baht (no 0.1 + 0.2 drift)', async () => {
        mockReads([], [], [
          pay({ paidDate: '2026-07-01', amountSatang: '1000001', vatSatang: '65421' }), // 9,345.80
          pay({ paidDate: '2026-07-02', amountSatang: '1000001', vatSatang: '65421' }), // 9,345.80
        ]);

        const months = await getRevenueByMonth('2026-07-01', '2026-08-01');

        expect(months[0].received).toBe(18691.6);
      });

      it('asks only for LIVE payments in the window, by paidDate, each with its document and its receipt', async () => {
        vi.mocked(query).mockResolvedValue([[]] as never);

        await getRevenueByMonth('2026-01-01', '2027-01-01');

        const [sql, params] = vi.mocked(query).mock.calls[2] as [string, unknown[]];
        expect(sql).toContain('FROM acc_payments p');
        // A voided payment is a mistake that was recorded again — it is not money.
        expect(sql).toContain('p.voidedAt IS NULL');
        expect(sql).toContain('p.paidDate >= ?');
        expect(sql).toContain('p.paidDate < ?');
        expect(sql).not.toContain('<= ?');
        expect(sql).toMatch(/JOIN acc_documents d ON d\.id = p\.documentId/);
        expect(sql).toMatch(/LEFT JOIN acc_documents r ON r\.id = p\.receiptId/);
        expect(sql).toContain('AS receiptVatSatang');
        expect(params).toEqual(['2026-01-01', '2027-01-01']);
      });

      it('makes exactly three reads — sales, expenses, payments', async () => {
        vi.mocked(query).mockResolvedValue([[]] as never);

        await getRevenueByMonth('2026-01-01', '2026-02-01');

        expect(query).toHaveBeenCalledTimes(3);
      });

      it('ignores a payment dated outside the periods it is drawing, and a malformed date', async () => {
        mockReads([], [], [
          pay({ paidDate: '2027-01-05' }),
          pay({ paidDate: '2025-12-31' }),
          pay({ paidDate: 'not-a-date' }),
          pay({ paidDate: '2026-01-10' }),
        ]);

        const months = await getRevenueByMonth('2026-01-01', '2027-01-01');

        expect(months.map((m) => m.received)).toEqual([100000, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
      });

      it('by day: two payments on one day add up, and each day keeps its own', async () => {
        mockReads([], [], [
          pay({ paidDate: '2026-08-01' }),
          pay({ paidDate: '2026-08-01', amountSatang: 5_350_000, vatSatang: 350_000 }),
          pay({ paidDate: '2026-08-02', amountSatang: 5_350_000, vatSatang: 350_000 }),
        ]);

        const days = await getRevenueByDay('2026-08-01', '2026-08-04');

        expect(days.map((d) => [d.period, d.received])).toEqual([
          ['2026-08-01', 150000],
          ['2026-08-02', 50000],
          ['2026-08-03', 0],
        ]);
      });

      it('by quarter: January and March are Q1, April Q2, October and December Q4 — keyed "YYYY-Qn"', async () => {
        mockReads([], [], [
          pay({ paidDate: '2026-01-15' }),
          pay({ paidDate: '2026-03-31' }),
          pay({ paidDate: '2026-04-01' }),
          pay({ paidDate: '2026-10-01' }),
          pay({ paidDate: '2026-12-31' }),
        ]);

        const quarters = await getRevenueByQuarter('2026-01-01', '2027-01-01');

        expect(quarters.map((q) => [q.period, q.received])).toEqual([
          ['2026-Q1', 200000],
          ['2026-Q2', 100000],
          ['2026-Q3', 0],
          ['2026-Q4', 200000],
        ]);
      });

      it('a payment on the last day of a period is that period\'s — no timezone shifts it into the next', async () => {
        mockReads([], [], [pay({ paidDate: '2026-01-31' }), pay({ paidDate: '2026-02-01' })]);

        const months = await getRevenueByMonth('2026-01-01', '2026-03-01');

        expect(months.map((m) => [m.period, m.received])).toEqual([['2026-01', 100000], ['2026-02', 100000]]);
      });
    });

    it('getRevenueByCategory computes percentages and applies date filters', async () => {
      vi.mocked(query).mockResolvedValueOnce([
        [
          { id: 1, name: 'เครื่องชั่ง', revenue: 80000, qty: 10, deals: 4 },
          { id: 2, name: 'อะไหล่', revenue: 20000, qty: 5, deals: 2 },
        ],
      ] as any);

      const categories = await getRevenueByCategory('2026-01-01', '2026-12-31');
      expect(categories[0]).toMatchObject({ id: '1', revenue: 80000, percentage: 80 });
      expect(categories[1]).toMatchObject({ id: '2', revenue: 20000, percentage: 20 });

      const [sql, params] = vi.mocked(query).mock.calls[0];
      expect(sql).toContain('sr.saleDate >= ?');
      // HALF-OPEN, like the ยอดขายรวม card: `<` on the caller's exclusive end,
      // never `<=`, or a sale on the boundary day lands in two periods at once.
      expect(sql).toContain('sr.saleDate < ?');
      expect(sql).not.toContain('sr.saleDate <= ?');
      expect(params).toEqual(['2026-01-01', '2026-12-31']);
    });

    it('getRevenueByCategory returns 0% for every row when total revenue is 0', async () => {
      vi.mocked(query).mockResolvedValueOnce([
        [{ id: 1, name: 'ไม่ระบุหมวด', revenue: 0, qty: 0, deals: 0 }],
      ] as any);
      const categories = await getRevenueByCategory();
      expect(categories[0].percentage).toBe(0);
    });

    it('getTopProducts clamps the limit and groups from line items with no date filter', async () => {
      vi.mocked(query).mockResolvedValueOnce([
        [{ id: 'p-1', name: 'Scale A', revenue: 100000, qty: 20, deals: 8 }],
      ] as any);

      const products = await getTopProducts(0); // 0 -> clamped to 1... but limit only affects SQL LIMIT param
      expect(products[0]).toMatchObject({ id: 'p-1', name: 'Scale A', percentage: 100 });

      const [sql, params] = vi.mocked(query).mock.calls[0] as [string, unknown[]];
      expect(sql).not.toContain('sr.saleDate'); // no range passed -> no WHERE clause
      expect(sql).toContain('FROM sales_record_items sri');
      expect(params[params.length - 1]).toBe(10); // limit=0 is falsy -> Number(0)||10 default
    });

    it('getTopProducts clamps an over-large limit to 100', async () => {
      vi.mocked(query).mockResolvedValueOnce([[]] as any);
      await getTopProducts(99999);
      const params = vi.mocked(query).mock.calls[0][1] as unknown[];
      expect(params[params.length - 1]).toBe(100);
    });

    it('getTopProducts falls back to placeholder id/name when missing', async () => {
      vi.mocked(query).mockResolvedValueOnce([
        [{ id: null, name: null, revenue: 500, qty: 1, deals: 1 }],
      ] as any);
      const products = await getTopProducts();
      expect(products[0].id).toBe('unspecified');
      expect(products[0].name).toBe('ไม่ระบุสินค้า');
    });

    it('getTopCustomers computes percentages using the sr.-aliased date column', async () => {
      vi.mocked(query).mockResolvedValueOnce([
        [
          { id: 'co-1', name: 'บริษัท เอ', revenue: 60000, qty: 6, deals: 3 },
          { id: 'co-2', name: 'บริษัท บี', revenue: 40000, qty: 4, deals: 2 },
        ],
      ] as any);

      const customers = await getTopCustomers(5, '2026-01-01', '2026-12-31');
      expect(customers[0]).toMatchObject({ id: 'co-1', percentage: 60 });
      expect(customers[1]).toMatchObject({ id: 'co-2', percentage: 40 });

      const [sql] = vi.mocked(query).mock.calls[0];
      expect(sql).toContain('sr.saleDate >= ?');
      // A credit note lowers the customer's revenue but is no deal of its own.
      expect(sql).toContain('COUNT(DISTINCT CASE WHEN sr.totalAmount >= 0 THEN COALESCE(sr.dealId, sr.id) END) AS deals');
    });

    it('getTopCustomers falls back to a placeholder name when missing', async () => {
      vi.mocked(query).mockResolvedValueOnce([
        [{ id: null, name: null, revenue: 100, qty: 1, deals: 1 }],
      ] as any);
      const customers = await getTopCustomers();
      expect(customers[0].name).toBe('ไม่ระบุ');
    });

    it('getSalespersonLeaderboard calculates percentage and avgDealSize', async () => {
      vi.mocked(query).mockResolvedValueOnce([
        [
          { id: 'sp-1', name: 'Alice', revenue: 80000, deals: 4 },
          { id: 'sp-2', name: 'Bob', revenue: 20000, deals: 2 },
        ],
      ] as any);

      const leaderboard = await getSalespersonLeaderboard();
      expect(leaderboard.length).toBe(2);
      expect(leaderboard[0].percentage).toBe(80);
      expect(leaderboard[0].avgDealSize).toBe(20000);
      expect(leaderboard[1].percentage).toBe(20);
      expect(leaderboard[1].avgDealSize).toBe(10000);
    });

    it('getSmartInsights generates rule-based suggestions', async () => {
      vi.mocked(query)
        .mockResolvedValueOnce([[{ rev: 100000 }]] as any) // current month rev
        .mockResolvedValueOnce([[{ rev: 80000 }]] as any)  // prev month rev
        .mockResolvedValueOnce([[{ cnt: 3 }]] as any)       // dormant customers
        .mockResolvedValueOnce([[{ name: 'เครื่องชั่ง', rev: 60000 }]] as any) // top cat
        .mockResolvedValueOnce([[{ total: 10, repeaters: 4 }]] as any) // repeat rate
        .mockResolvedValueOnce([[{ cnt: 2 }]] as any);     // expiring warranties

      const insights = await getSmartInsights('2026-08-01', '2026-09-01', '2026-07-01', '2026-08-01', 'เดือนนี้');
      expect(insights.some((i) => i.title.includes('เพิ่มขึ้น 25%'))).toBe(true);
      expect(insights.some((i) => i.title.includes('3 ลูกค้าไม่ได้ซื้อ'))).toBe(true);
      expect(insights.some((i) => i.title.includes('เครื่องชั่ง'))).toBe(true);
      expect(insights.some((i) => i.title.includes('Repeat Customer Rate: 40%'))).toBe(true);
      expect(insights.some((i) => i.title.includes('2 เครื่องประกันจะหมด'))).toBe(true);
      // A customer PO delivered in parts is one purchase, not a repeat.
      const repeatSql = vi.mocked(query).mock.calls.map(([sql]) => String(sql)).find((s) => s.includes('repeaters'))!;
      expect(repeatSql).toContain('COUNT(DISTINCT CASE WHEN totalAmount >= 0 THEN COALESCE(dealId, id) END) AS cnt');
    });

    it('uses the Bangkok calendar month for the dormant-customer 6-month cutoff, not the server-local one', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      try {
        // 2026-01-31T20:00:00Z is already 2026-02-01 in Bangkok, one calendar
        // month later than the server's own UTC date at that instant.
        vi.setSystemTime(new Date('2026-01-31T20:00:00Z'));
        vi.mocked(query)
          .mockResolvedValueOnce([[{ rev: 0 }]] as any)
          .mockResolvedValueOnce([[{ rev: 0 }]] as any)
          .mockResolvedValueOnce([[{ cnt: 0 }]] as any)
          .mockResolvedValueOnce([[{}]] as any)
          .mockResolvedValueOnce([[{ total: 0, repeaters: 0 }]] as any)
          .mockResolvedValueOnce([[{ cnt: 0 }]] as any);

        await getSmartInsights('2026-08-01', '2026-09-01', '2026-07-01', '2026-08-01', 'เดือนนี้');

        const dormantCall = vi.mocked(query).mock.calls.find(([sql]) => String(sql).includes('sales_records') && String(sql).includes('NOT IN'));
        // 6 months before Bangkok's 2026-02-01 is 2025-08-01, not 2025-07-01
        // (which is what the server's own UTC date at that instant would give).
        expect(dormantCall?.[1]).toEqual(['2025-08-01']);
        // A credit note in those months (a negative sale) is no purchase — the customer may still be dormant.
        expect(String(dormantCall?.[0])).toContain('WHERE saleDate >= ? AND totalAmount >= 0');
      } finally {
        vi.useRealTimers();
      }
    });
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// schema v33: line items — reports, atomicity and the cost definition
// (tasks 9.4, 9.5, 9.6, 9.7, 9.14, 9.15)
//
// The DB is mocked, so these suites stand in a small simulator for the two
// pieces of behaviour the real server owns: the GROUP BY semantics of the two
// report queries, and transaction rollback/retry. The simulator is driven by
// the SQL text the store actually emits (LEFT JOIN vs INNER JOIN, the
// `costType <> 'product_cost'` filter, the date column), so a store change that
// drops one of those makes these tests fail rather than pass vacuously.
// ─────────────────────────────────────────────────────────────────────────────

/** A historical sale as it exists BEFORE v33: product/category on the sale row. */
interface FakeSale {
  id: string;
  saleDate: string;
  productId: string;
  productName: string;
  categoryId: number | null;
  qty: number;
  totalAmount: number;
}

/** A `sales_record_items` row joined to its parent sale's saleDate. */
interface FakeLine {
  salesRecordId: string;
  saleDate: string;
  productId: string;
  productName: string;
  categoryId: number | null;
  qty: number;
  totalAmount: number;
}

const CATEGORY_NAMES: Record<number, string> = {
  1: 'เครื่องชั่ง',
  2: 'เครื่องมือวิทยาศาสตร์',
  3: 'อะไหล่',
};

/**
 * The v33 bootstrap backfill: exactly ONE line item per historical sale,
 * copying that sale's own scalar columns. Mirrors the
 * `INSERT ... SELECT ... WHERE NOT EXISTS` in db.ts.
 */
function backfillLineItems(sales: FakeSale[]): FakeLine[] {
  return sales.map((s) => ({
    salesRecordId: s.id,
    saleDate: s.saleDate,
    productId: s.productId,
    productName: s.productName,
    categoryId: s.categoryId,
    qty: s.qty,
    totalAmount: s.totalAmount,
  }));
}

interface AggRow { id: unknown; name: unknown; revenue: number; qty: number; deals: number }

/** GROUP BY over line items: deals = COUNT(DISTINCT salesRecordId). */
function aggregateLines(
  lines: FakeLine[],
  keyOf: (l: FakeLine) => string,
  idOf: (l: FakeLine) => unknown,
  nameOf: (l: FakeLine) => unknown
): AggRow[] {
  const groups = new Map<string, { id: unknown; name: unknown; revenue: number; qty: number; deals: Set<string> }>();
  for (const l of lines) {
    const key = keyOf(l);
    const g = groups.get(key) ?? { id: idOf(l), name: nameOf(l), revenue: 0, qty: 0, deals: new Set<string>() };
    g.revenue += l.totalAmount;
    g.qty += l.qty;
    g.deals.add(l.salesRecordId);
    groups.set(key, g);
  }
  return [...groups.values()]
    .map((g) => ({ id: g.id, name: g.name, revenue: g.revenue, qty: g.qty, deals: g.deals.size }))
    .sort((a, b) => b.revenue - a.revenue);
}

/** GROUP BY over sales rows — the PRE-v33 query, where deals = COUNT(*). */
function aggregateSales(
  sales: FakeSale[],
  keyOf: (s: FakeSale) => string,
  idOf: (s: FakeSale) => unknown,
  nameOf: (s: FakeSale) => unknown
): AggRow[] {
  const groups = new Map<string, AggRow>();
  for (const s of sales) {
    const key = keyOf(s);
    const g = groups.get(key) ?? { id: idOf(s), name: nameOf(s), revenue: 0, qty: 0, deals: 0 };
    g.revenue += s.totalAmount;
    g.qty += s.qty;
    g.deals += 1;
    groups.set(key, g);
  }
  return [...groups.values()].sort((a, b) => b.revenue - a.revenue);
}

const categoryNameOf = (categoryId: number | null) =>
  (categoryId !== null && CATEGORY_NAMES[categoryId]) || 'ไม่ระบุหมวด';

/** The TopItem mapping the dashboard has always applied — unchanged by v33. */
function toTopItems(rows: AggRow[], fallback: { id: string; name: string }) {
  const total = rows.reduce((s, r) => s + r.revenue, 0);
  return rows.map((r) => ({
    id: String(r.id ?? fallback.id) || fallback.id,
    name: (r.name as string) || fallback.name,
    revenue: r.revenue,
    qty: r.qty,
    deals: r.deals,
    percentage: total > 0 ? Math.round((r.revenue / total) * 10000) / 100 : 0,
  }));
}

const PRODUCT_FALLBACK = { id: 'unspecified', name: 'ไม่ระบุสินค้า' };
const CATEGORY_FALLBACK = { id: 'unknown', name: 'ไม่ระบุหมวด' };

/**
 * Answer `getTopProducts` / `getRevenueByCategory` from an in-memory set of
 * line items, applying the date range from the SQL the store built.
 */
function installReportQueries(lines: FakeLine[]) {
  vi.mocked(query).mockImplementation((async (sql: unknown, params: unknown[] = []) => {
    const text = String(sql);
    if (!text.includes('FROM sales_record_items sri')) {
      throw new Error(`report query must read line items, got: ${text}`);
    }
    let rows = lines;
    let p = 0;
    if (text.includes('sr.saleDate >= ?')) {
      const from = String(params[p++]);
      rows = rows.filter((l) => l.saleDate >= from);
    }
    if (text.includes('sr.saleDate < ?')) {
      // EXCLUSIVE: `curEnd` is the 1st of the next period, so a sale dated on
      // it belongs to that next period and to that one only.
      const toExclusive = String(params[p++]);
      rows = rows.filter((l) => l.saleDate < toExclusive);
    }
    if (text.includes('sri.productId AS id')) {
      const limit = Number(params[params.length - 1]);
      const agg = aggregateLines(
        rows,
        (l) => `${l.productId}\u0000${l.productName}`,
        (l) => l.productId,
        (l) => l.productName
      );
      return [agg.slice(0, limit)];
    }
    return [
      aggregateLines(
        rows,
        (l) => String(l.categoryId ?? ''),
        (l) => l.categoryId,
        (l) => categoryNameOf(l.categoryId)
      ),
    ];
  }) as never);
}

// ── Fake transactional DB (atomicity + cost suites) ──────────────────────────

interface FakeTables {
  sales_records: Record<string, any>[];
  sales_record_items: Record<string, any>[];
  customer_equipments: Record<string, any>[];
  sale_cost_items: Record<string, any>[];
}

const SALES_RECORD_COLS = [
  'id', 'salespersonId', 'customerId', 'companyId', 'productId', 'productName',
  'categoryId', 'qty', 'unitPrice', 'totalAmount', 'costAmount', 'saleType',
  'saleDate', 'quotationRef', 'poRef', 'deliveryRef', 'invoiceRef', 'receiptRef',
  'warrantyStartDate', 'warrantyEndDate', 'equipmentId', 'note', 'createdAt', 'quotationId',
];
const LINE_ITEM_COLS = [
  'id', 'salesRecordId', 'productId', 'productName', 'categoryId', 'qty',
  'unitPrice', 'totalAmount', 'costAmount', 'quotationItemId', 'sortOrder', 'createdAt',
];
const EQUIPMENT_COLS = [
  'id', 'salesRecordId', 'customerId', 'productId', 'productName', 'serialNumber',
  'quotationNumber', 'warrantyCertNumber', 'warrantyType', 'warrantyStartDate',
  'warrantyEndDate', 'status', 'createdAt',
];
const COST_ITEM_COLS = ['id', 'salesRecordId', 'costType', 'label', 'amount', 'note', 'createdAt'];

function rowFrom(cols: string[], params: unknown[]): Record<string, any> {
  const row: Record<string, any> = {};
  cols.forEach((c, i) => { row[c] = params[i]; });
  return row;
}

function createFakeDb(seed: Partial<FakeTables> = {}) {
  const tables: FakeTables = {
    sales_records: [],
    sales_record_items: [],
    customer_equipments: [],
    sale_cost_items: [],
    ...JSON.parse(JSON.stringify(seed)),
  };
  /** Every id ever written, INCLUDING rolled-back attempts. */
  const allInsertedIds: string[] = [];
  /** Index into allInsertedIds where each transaction attempt began. */
  const attemptMarks: number[] = [];
  let equipmentInserts = 0;
  let failure: { at: number; error: unknown } | null = null;

  const sum = (rows: Record<string, any>[], field: string) =>
    rows.reduce((s, r) => s + Number(r[field] || 0), 0);

  async function run(sql: string, params: unknown[] = []): Promise<unknown> {
    const text = String(sql);
    const p = params as any[];

    if (text.includes('INSERT INTO sales_record_items')) {
      // syncSingleLineItemToScalars binds quotationItemId/sortOrder as SQL
      // literals, so its 10 params cover the 12 columns minus those two.
      const row = text.includes('NULL, 0, ?')
        ? { ...rowFrom(LINE_ITEM_COLS.slice(0, 9), p), quotationItemId: null, sortOrder: 0, createdAt: p[9] }
        : rowFrom(LINE_ITEM_COLS, p);
      tables.sales_record_items.push(row);
      allInsertedIds.push(row.id);
      return [{ affectedRows: 1 }];
    }
    if (text.includes('INSERT INTO sales_records')) {
      const row = rowFrom(SALES_RECORD_COLS, p);
      tables.sales_records.push(row);
      allInsertedIds.push(row.id);
      return [{ affectedRows: 1 }];
    }
    if (text.includes('INSERT INTO customer_equipments')) {
      equipmentInserts += 1;
      if (failure && failure.at === equipmentInserts) {
        const err = failure.error;
        failure = null; // fail once, so a retry can get through
        throw err;
      }
      const row = rowFrom(EQUIPMENT_COLS, p);
      tables.customer_equipments.push(row);
      allInsertedIds.push(row.id);
      return [{ affectedRows: 1 }];
    }
    if (text.includes('INSERT INTO sale_cost_items')) {
      const row = rowFrom(COST_ITEM_COLS, p);
      tables.sale_cost_items.push(row);
      allInsertedIds.push(row.id);
      return [{ affectedRows: 1 }];
    }
    if (text.includes('UPDATE sales_record_items SET costAmount')) {
      const row = tables.sales_record_items.find((r) => r.id === p[1]);
      if (row) row.costAmount = p[0];
      return [{ affectedRows: row ? 1 : 0 }];
    }
    if (text.includes('UPDATE sales_record_items')) {
      const row = tables.sales_record_items.find((r) => r.id === p[6]);
      if (row) {
        Object.assign(row, {
          productId: p[0], productName: p[1], categoryId: p[2],
          qty: p[3], unitPrice: p[4], totalAmount: p[5],
        });
      }
      return [{ affectedRows: row ? 1 : 0 }];
    }
    if (text.includes('FROM sales_record_items') && text.includes('SELECT id')) {
      // Both the `SELECT id` of syncSingleLineItemToScalars and the
      // `SELECT id, costAmount` of resolveProductCostLine.
      return [
        tables.sales_record_items
          .filter((r) => r.salesRecordId === p[0])
          .map((r) => ({ id: r.id, costAmount: r.costAmount })),
      ];
    }
    if (text.includes('AS other')) {
      return [
        [
          {
            other: sum(
              tables.sale_cost_items.filter(
                (r) => r.salesRecordId === p[0] && r.costType !== 'product_cost'
              ),
              'amount'
            ),
          },
        ],
      ];
    }
    if (text.includes('DELETE FROM sales_record_items')) {
      tables.sales_record_items = tables.sales_record_items.filter((r) => r.salesRecordId !== p[0]);
      return [{ affectedRows: 1 }];
    }
    if (text.includes('DELETE FROM sale_cost_items')) {
      const keepsLegacy = text.includes("costType <> 'product_cost'");
      tables.sale_cost_items = tables.sale_cost_items.filter(
        (r) => r.salesRecordId !== p[0] || (keepsLegacy && r.costType === 'product_cost')
      );
      return [{ affectedRows: 1 }];
    }
    if (text.includes('FOR UPDATE')) {
      return [tables.sales_records.filter((r) => r.id === p[0]).map((r) => ({ id: r.id }))];
    }
    if (text.includes('AS lineCount')) {
      const mine = tables.sales_record_items.filter((r) => r.salesRecordId === p[0]);
      return [[{ lineCount: mine.length, totalAmount: sum(mine, 'totalAmount'), qty: sum(mine, 'qty') }]];
    }
    if (text.includes('AS total')) {
      const excludesLegacy = text.includes("costType <> 'product_cost'");
      const lineCost = sum(
        tables.sales_record_items.filter((r) => r.salesRecordId === p[0]),
        'costAmount'
      );
      const billCost = sum(
        tables.sale_cost_items.filter(
          (r) => r.salesRecordId === p[1] && (!excludesLegacy || r.costType !== 'product_cost')
        ),
        'amount'
      );
      return [[{ total: (lineCost + billCost).toFixed(2) }]]; // DECIMAL comes back as a string
    }
    if (text.includes('UPDATE sales_records SET totalAmount')) {
      const row = tables.sales_records.find((r) => r.id === p[3]);
      if (row) Object.assign(row, { totalAmount: p[0], qty: p[1], costAmount: p[2] });
      return [{ affectedRows: row ? 1 : 0 }];
    }
    if (text.includes('UPDATE sales_records SET costAmount')) {
      const row = tables.sales_records.find((r) => r.id === p[1]);
      if (row) row.costAmount = p[0];
      return [{ affectedRows: row ? 1 : 0 }];
    }
    if (text.includes("UPDATE customer_equipments SET salesRecordId = ''")) {
      const row = tables.customer_equipments.find((r) => r.id === p[0]);
      if (row) row.salesRecordId = '';
      return [{ affectedRows: row ? 1 : 0 }];
    }
    if (text.includes('UPDATE customer_equipments SET')) {
      // The sync's UPDATE binds the row id LAST (status is no longer written by
      // a sale save, so the id moved from p[10] to p[9]).
      const row = tables.customer_equipments.find((r) => r.id === p.at(-1));
      if (row) Object.assign(row, { customerId: p[0], productId: p[1], productName: p[2], serialNumber: p[3] });
      return [{ affectedRows: row ? 1 : 0 }];
    }
    if (text.includes('SELECT id, serialNumber FROM customer_equipments')) {
      return [
        tables.customer_equipments
          .filter((r) => r.salesRecordId === p[0])
          .map((r) => ({ id: r.id, serialNumber: r.serialNumber })),
      ];
    }
    if (text.includes('SELECT id, productId FROM customer_equipments')) {
      return [
        tables.customer_equipments
          .filter((r) => r.salesRecordId === p[0])
          .map((r) => ({ id: r.id, productId: r.productId })),
      ];
    }
    throw new Error(`fake DB: unhandled SQL: ${text}`);
  }

  return {
    tables,
    allInsertedIds,
    attemptMarks,
    conn: { query: (sql: string, params?: unknown[]) => run(sql, params) },
    run,
    /** Make the Nth equipment INSERT of the whole run throw, exactly once. */
    failEquipmentInsertAt(at: number, error: unknown) {
      failure = { at, error };
    },
    snapshot: () => JSON.stringify(tables),
    restore(snap: string) {
      Object.assign(tables, JSON.parse(snap));
    },
    liveIds: () => [
      ...tables.sales_records.map((r) => r.id),
      ...tables.sales_record_items.map((r) => r.id),
      ...tables.customer_equipments.map((r) => r.id),
    ],
  };
}

type FakeDb = ReturnType<typeof createFakeDb>;

/**
 * Stand-in for the real `withTransaction`: rolls the whole snapshot back on
 * failure and retries a TRANSIENT error up to 3 attempts, exactly like db.ts.
 */
function installFakeTransaction(db: FakeDb) {
  vi.mocked(withTransaction).mockImplementation((async (fn: (c: unknown) => Promise<unknown>) => {
    const MAX_ATTEMPTS = 3;
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      const snapshot = db.snapshot();
      db.attemptMarks.push(db.allInsertedIds.length);
      try {
        return await fn(db.conn);
      } catch (error) {
        db.restore(snapshot); // ROLLBACK
        const transient = (error as { code?: string })?.code === 'PROTOCOL_CONNECTION_LOST';
        if (!transient || attempt === MAX_ATTEMPTS) throw error;
      }
    }
    throw new Error('unreachable');
  }) as never);
}

/** Non-transactional reads (`getSalesRecord`, catalog lookups) off the same tables. */
function installFakeQuery(db: FakeDb) {
  vi.mocked(query).mockImplementation((async (sql: unknown, params: unknown[] = []) => {
    const text = String(sql);
    const p = params as any[];
    if (text.includes('SELECT title_th')) return [[]];
    if (text.includes('WHERE sr.id = ?')) {
      return [db.tables.sales_records.filter((r) => r.id === p[0])];
    }
    // getSalesRecord also asks which accounting document made the sale: none here.
    if (text.includes('FROM acc_documents')) return [[]];
    // getSalesRecord now reads the row ID and model of each machine too, so the
    // edit form can send those ids back and keep every serial box bound to the
    // machine it was loaded from.
    if (text.includes('SELECT id, serialNumber, productId, productName FROM customer_equipments')) {
      return [
        db.tables.customer_equipments
          .filter((r) => r.salesRecordId === p[0])
          .map((r) => ({
            id: r.id,
            serialNumber: r.serialNumber,
            productId: r.productId,
            productName: (r as { productName?: string }).productName ?? '',
          })),
      ];
    }
    if (text.includes('AS productCost')) {
      const mine = db.tables.sales_record_items.filter((r) => r.salesRecordId === p[0]);
      return [[{
        productCost: mine.reduce((s, r) => s + Number(r.costAmount || 0), 0),
        createdAt: mine.map((r) => r.createdAt).sort()[0] ?? null,
      }]];
    }
    if (text.includes('FROM sale_cost_items')) {
      const hidesLegacy = text.includes("costType <> 'product_cost'");
      return [
        db.tables.sale_cost_items.filter(
          (r) => r.salesRecordId === p[0] && (!hidesLegacy || r.costType !== 'product_cost')
        ),
      ];
    }
    throw new Error(`fake DB (query): unhandled SQL: ${text}`);
  }) as never);
}

describe('salesDashboardStore — schema v33 line items', () => {
  afterEach(() => {
    // These suites replace the module mocks' implementations; put the file's
    // defaults back so the suites above keep their queued-value behaviour.
    vi.mocked(query).mockReset();
    vi.mocked(withTransaction).mockImplementation((async (fn: (c: typeof conn) => Promise<unknown>) =>
      fn(conn)) as never);
  });

  describe('9.4 backfill regression — historical charts must not move by one baht', () => {
    // Deliberately mixed: the same product sold on two separate bills, two
    // categories, and a service sale with no product/category at all.
    const HISTORICAL: FakeSale[] = [
      { id: 'sale-1', saleDate: '2026-03-02', productId: 'p-1', productName: 'เครื่องชั่ง XA-220', categoryId: 1, qty: 1, totalAmount: 120000 },
      { id: 'sale-2', saleDate: '2026-03-10', productId: 'p-2', productName: 'เครื่องชั่ง PS-1000', categoryId: 1, qty: 2, totalAmount: 90000 },
      { id: 'sale-3', saleDate: '2026-03-18', productId: 'p-1', productName: 'เครื่องชั่ง XA-220', categoryId: 1, qty: 1, totalAmount: 120000 },
      { id: 'sale-4', saleDate: '2026-03-22', productId: 'p-3', productName: 'ตู้อบ OV-50', categoryId: 2, qty: 1, totalAmount: 90000 },
      { id: 'sale-5', saleDate: '2026-03-28', productId: '', productName: '', categoryId: null, qty: 1, totalAmount: 50000 },
      { id: 'sale-6', saleDate: '2026-02-11', productId: 'p-1', productName: 'เครื่องชั่ง XA-220', categoryId: 1, qty: 1, totalAmount: 120000 },
    ];

    /** What the PRE-v33 sale-level `getTopProducts` returned for this data. */
    function legacyTopProducts(sales: FakeSale[]) {
      return toTopItems(
        aggregateSales(sales, (s) => `${s.productId}\u0000${s.productName}`, (s) => s.productId, (s) => s.productName),
        PRODUCT_FALLBACK
      );
    }
    /** What the PRE-v33 sale-level `getRevenueByCategory` returned. */
    function legacyRevenueByCategory(sales: FakeSale[]) {
      return toTopItems(
        aggregateSales(sales, (s) => String(s.categoryId ?? ''), (s) => s.categoryId, (s) => categoryNameOf(s.categoryId)),
        CATEGORY_FALLBACK
      );
    }

    const inMarch = (s: FakeSale) => s.saleDate >= '2026-03-01' && s.saleDate < '2026-04-01';

    it('getTopProducts over backfilled line items equals the old sale-level numbers', async () => {
      installReportQueries(backfillLineItems(HISTORICAL));

      const after = await getTopProducts(10, '2026-03-01', '2026-04-01');

      expect(after).toEqual(legacyTopProducts(HISTORICAL.filter(inMarch)));
      // Spot-check the actual figures so a bug in BOTH sides can't cancel out.
      expect(after.map((r) => [r.id, r.revenue, r.qty, r.deals])).toEqual([
        ['p-1', 240000, 2, 2], // one product, two separate bills -> 2 deals, as COUNT(*) gave
        ['p-2', 90000, 2, 1],
        ['p-3', 90000, 1, 1],
        ['unspecified', 50000, 1, 1],
      ]);
    });

    it('getRevenueByCategory over backfilled line items equals the old sale-level numbers', async () => {
      installReportQueries(backfillLineItems(HISTORICAL));

      const after = await getRevenueByCategory('2026-03-01', '2026-04-01');

      expect(after).toEqual(legacyRevenueByCategory(HISTORICAL.filter(inMarch)));
      expect(after.map((r) => [r.id, r.name, r.revenue, r.deals])).toEqual([
        ['1', 'เครื่องชั่ง', 330000, 3],
        ['2', 'เครื่องมือวิทยาศาสตร์', 90000, 1],
        ['unknown', 'ไม่ระบุหมวด', 50000, 1],
      ]);
    });

    it('still filters on the PARENT sale saleDate, so February stays out of March', async () => {
      installReportQueries(backfillLineItems(HISTORICAL));

      const march = await getTopProducts(10, '2026-03-01', '2026-04-01');
      const marchRevenue = march.reduce((s, r) => s + r.revenue, 0);
      expect(marchRevenue).toBe(
        HISTORICAL.filter(inMarch).reduce((s, r) => s + r.totalAmount, 0)
      );

      const [sql, params] = vi.mocked(query).mock.calls[0] as [string, unknown[]];
      expect(sql).toContain('LEFT JOIN sales_records sr ON sri.salesRecordId = sr.id');
      expect(sql).toContain('sr.saleDate >= ?');
      expect(params.slice(0, 2)).toEqual(['2026-03-01', '2026-04-01']);
    });
  });

  describe('9.5 one bill, three products in three categories', () => {
    const BILL: FakeLine[] = [
      { salesRecordId: 'sale-multi', saleDate: '2026-03-10', productId: 'p-1', productName: 'เครื่องชั่ง XA-220', categoryId: 1, qty: 1, totalAmount: 120000 },
      { salesRecordId: 'sale-multi', saleDate: '2026-03-10', productId: 'p-3', productName: 'ตู้อบ OV-50', categoryId: 2, qty: 1, totalAmount: 90000 },
      { salesRecordId: 'sale-multi', saleDate: '2026-03-10', productId: 'p-9', productName: 'ชุดอะไหล่ K-12', categoryId: 3, qty: 2, totalAmount: 90000 },
    ];
    const BILL_TOTAL = 300000;

    it('credits every category its own share instead of the first one taking the bill', async () => {
      installReportQueries(BILL);

      const categories = await getRevenueByCategory('2026-03-01', '2026-04-01');

      expect(categories).toHaveLength(3);
      expect(categories.map((c) => [c.id, c.revenue])).toEqual([
        ['1', 120000],
        ['2', 90000],
        ['3', 90000],
      ]);
      // One bill = one deal for each of its categories, never three deals.
      expect(categories.every((c) => c.deals === 1)).toBe(true);
      expect(categories.reduce((s, c) => s + c.revenue, 0)).toBe(BILL_TOTAL);
      expect(categories.reduce((s, c) => s + c.percentage, 0)).toBe(100);

      const sql = String(vi.mocked(query).mock.calls[0][0]);
      expect(sql).toContain('COUNT(DISTINCT CASE WHEN COALESCE(sr.totalAmount, 0) >= 0 THEN COALESCE(sr.dealId, sri.salesRecordId) END) AS deals');
      expect(sql).toContain('GROUP BY sri.categoryId');
    });

    it('credits every product its own share, with the right qty', async () => {
      installReportQueries(BILL);

      const products = await getTopProducts(10, '2026-03-01', '2026-04-01');

      expect(products.map((p) => [p.id, p.revenue, p.qty, p.deals])).toEqual([
        ['p-1', 120000, 1, 1],
        ['p-3', 90000, 1, 1],
        ['p-9', 90000, 2, 1],
      ]);
      expect(products.reduce((s, p) => s + p.revenue, 0)).toBe(BILL_TOTAL);

      const sql = String(vi.mocked(query).mock.calls[0][0]);
      expect(sql).toContain('COUNT(DISTINCT CASE WHEN COALESCE(sr.totalAmount, 0) >= 0 THEN COALESCE(sr.dealId, sri.salesRecordId) END) AS deals');
      expect(sql).toContain('GROUP BY sri.productId, sri.productName');
    });
  });

  describe('9.14 lines with no product / no category', () => {
    const LINES: FakeLine[] = [
      { salesRecordId: 'sale-a', saleDate: '2026-03-04', productId: 'p-1', productName: 'เครื่องชั่ง XA-220', categoryId: 1, qty: 1, totalAmount: 120000 },
      // typed-in product: no catalog link and no category at all
      { salesRecordId: 'sale-a', saleDate: '2026-03-04', productId: '', productName: '', categoryId: null, qty: 1, totalAmount: 50000 },
      // linked product whose category was deleted from the catalog later
      { salesRecordId: 'sale-b', saleDate: '2026-03-20', productId: 'p-7', productName: 'ปั๊มสุญญากาศ VP-9', categoryId: null, qty: 1, totalAmount: 30000 },
    ];
    /** SUM(sales_records.totalAmount) for the same window. */
    const PERIOD_REVENUE = 200000;

    it('keeps them in the "ไม่ระบุสินค้า" bucket and the report total still equals period revenue', async () => {
      installReportQueries(LINES);

      const products = await getTopProducts(10, '2026-03-01', '2026-04-01');

      const unspecified = products.find((p) => p.id === 'unspecified');
      expect(unspecified).toMatchObject({ name: 'ไม่ระบุสินค้า', revenue: 50000, qty: 1, deals: 1 });
      // A line with no category but a real product keeps its own name/row.
      expect(products.find((p) => p.id === 'p-7')?.revenue).toBe(30000);
      expect(products.reduce((s, p) => s + p.revenue, 0)).toBe(PERIOD_REVENUE);
    });

    it('keeps them in the "ไม่ระบุหมวด" bucket and the report total still equals period revenue', async () => {
      installReportQueries(LINES);

      const categories = await getRevenueByCategory('2026-03-01', '2026-04-01');

      const unknown = categories.find((c) => c.id === 'unknown');
      // Both uncategorised lines land here — 50,000 + 30,000 across two bills.
      expect(unknown).toMatchObject({ name: 'ไม่ระบุหมวด', revenue: 80000, qty: 2, deals: 2 });
      expect(categories.reduce((s, c) => s + c.revenue, 0)).toBe(PERIOD_REVENUE);
      expect(categories.reduce((s, c) => s + c.percentage, 0)).toBe(100);
    });

    it('uses LEFT JOINs only — no INNER JOIN or productId filter that would drop revenue', async () => {
      installReportQueries(LINES);

      await getTopProducts(10);
      await getRevenueByCategory();

      for (const [sql] of vi.mocked(query).mock.calls) {
        const text = String(sql);
        expect(text).not.toMatch(/INNER JOIN/i);
        expect(text).not.toContain("productId <> ''");
        expect(text).toContain('LEFT JOIN sales_records sr');
      }
      const categorySql = String(vi.mocked(query).mock.calls[1][0]);
      expect(categorySql).toContain('LEFT JOIN product_categories pc');
      expect(categorySql).toContain("COALESCE(pc.name_th, 'ไม่ระบุหมวด')");
    });
  });

  describe('9.6 / 9.7 createSaleWithLineItems is all-or-nothing', () => {
    const INPUT = {
      sale: { salespersonId: 'sp-1', customerId: 'c-1', companyId: 'co-1', saleDate: '2026-03-10' },
      items: [
        { productId: 'p-1', productName: 'เครื่องชั่ง XA-220', categoryId: 1, qty: 1, unitPrice: 120000, costAmount: 80000 },
        { productId: 'p-2', productName: 'เครื่องชั่ง PS-1000', categoryId: 1, qty: 1, unitPrice: 45000, costAmount: 30000 },
      ],
      equipments: [{ serialNumber: 'SN-A' }, { serialNumber: 'SN-B' }],
    };

    it('9.6 leaves NOTHING behind when the second equipment insert fails', async () => {
      const db = createFakeDb();
      installFakeTransaction(db);
      installFakeQuery(db);
      const boom = new Error('Data too long for column serialNumber');
      db.failEquipmentInsertAt(2, boom);

      await expect(createSaleWithLineItems(INPUT)).rejects.toThrow(boom);

      // Rolled back: not a sale row, not a line item, not even the FIRST machine
      // that had already been inserted before the failure.
      expect(db.tables.sales_records).toEqual([]);
      expect(db.tables.sales_record_items).toEqual([]);
      expect(db.tables.customer_equipments).toEqual([]);
      // A non-transient error is not retried — the admin retries by hand.
      expect(db.attemptMarks).toHaveLength(1);
    });

    it('9.7 a retry after a transient connection loss writes no duplicate ids or rows', async () => {
      const db = createFakeDb();
      installFakeTransaction(db);
      installFakeQuery(db);
      const transient = Object.assign(new Error('Connection lost'), { code: 'PROTOCOL_CONNECTION_LOST' });
      db.failEquipmentInsertAt(2, transient); // first attempt only

      const sale = await createSaleWithLineItems(INPUT);

      expect(db.attemptMarks).toHaveLength(2); // rolled back once, then succeeded
      expect(db.tables.sales_records).toHaveLength(1);
      expect(db.tables.sales_record_items).toHaveLength(2);
      expect(db.tables.customer_equipments).toHaveLength(2);

      const live = db.liveIds();
      expect(new Set(live).size).toBe(live.length);
      // Every UUID is minted INSIDE the callback, so the abandoned attempt's ids
      // are gone for good rather than replayed onto the committed rows.
      const abandoned = db.allInsertedIds.slice(db.attemptMarks[0], db.attemptMarks[1]);
      expect(abandoned.length).toBeGreaterThan(0);
      for (const id of live) expect(abandoned).not.toContain(id);

      // The committed sale's cached scalars are the sums over its line items.
      expect(sale).toMatchObject({ id: db.tables.sales_records[0].id, totalAmount: 165000, qty: 2, costAmount: 110000 });
    });
  });

  describe('9.15 costAmount counts product cost exactly once', () => {
    // An older sale carrying BOTH: line items from the v33 backfill and the
    // legacy `product_cost` row that same money came from, plus real bill-level
    // costs (ค่ารถ / ค่าคอม).
    const seedDb = () =>
      createFakeDb({
        sales_records: [
          { id: 'sale-1', saleDate: '2026-03-10', qty: 4, totalAmount: 300000, costAmount: 0 },
        ],
        sales_record_items: [
          { id: 'li-1', salesRecordId: 'sale-1', qty: 1, totalAmount: 120000, costAmount: 80000 },
          { id: 'li-2', salesRecordId: 'sale-1', qty: 2, totalAmount: 90000, costAmount: 60000 },
          { id: 'li-3', salesRecordId: 'sale-1', qty: 1, totalAmount: 90000, costAmount: 55000 },
        ],
        sale_cost_items: [
          { id: 'ci-legacy', salesRecordId: 'sale-1', costType: 'product_cost', label: 'ต้นทุนสินค้า', amount: 195000 },
          { id: 'ci-1', salesRecordId: 'sale-1', costType: 'transport', label: 'ค่ารถ', amount: 3000 },
          { id: 'ci-2', salesRecordId: 'sale-1', costType: 'commission', label: 'ค่าคอมมิชชั่น', amount: 9000 },
        ],
      });

    // 195,000 product cost (line items) + 12,000 bill-level — the legacy
    // product_cost row is NOT added on top, or the sale would report 402,000.
    const EXPECTED_COST = 207000;

    it('recalcCostAmount sums line items + non-product_cost bill items only', async () => {
      const db = seedDb();
      installFakeTransaction(db);
      installFakeQuery(db);

      const total = await recalcCostAmount('sale-1');

      expect(total).toBe(EXPECTED_COST);
      expect(db.tables.sales_records[0].costAmount).toBe(EXPECTED_COST);
      // Never deleted, just not summed.
      expect(db.tables.sale_cost_items.filter((r) => r.costType === 'product_cost')).toHaveLength(1);
    });

    it('syncCostItems keeps the legacy product_cost row and refuses to write a new one', async () => {
      const db = seedDb();
      installFakeTransaction(db);
      installFakeQuery(db);

      const written = await syncCostItems('sale-1', [
        { costType: 'transport', label: 'ค่ารถ', amount: 3000 },
        { costType: 'commission', label: 'ค่าคอมมิชชั่น', amount: 9000 },
        { costType: 'product_cost', label: 'ต้นทุนสินค้า', amount: 195000 },
      ]);

      expect(written.map((i) => i.costType)).toEqual(['transport', 'commission']);
      expect(db.tables.sale_cost_items.filter((r) => r.costType === 'product_cost')).toEqual([
        expect.objectContaining({ id: 'ci-legacy', amount: 195000 }),
      ]);
      expect(db.tables.sales_records[0].costAmount).toBe(EXPECTED_COST);
    });

    it('RevenueByPeriod.cost for that month is the same 207,000', async () => {
      const db = seedDb();
      installFakeTransaction(db);
      installFakeQuery(db);
      await recalcCostAmount('sale-1');
      const persisted = db.tables.sales_records[0];

      // getRevenueByMonth reads SUM(costAmount) at the SALE level (never joining
      // line items, which would multiply revenue by the number of lines).
      vi.mocked(query).mockReset();
      vi.mocked(query)
        .mockResolvedValueOnce([[{ period: '2026-03', revenue: persisted.totalAmount, cost: persisted.costAmount, deals: 1 }]] as never)
        .mockResolvedValueOnce([[]] as never)
        .mockResolvedValueOnce([[]] as never); // no payments

      const [march] = await getRevenueByMonth('2026-03-01', '2026-04-01');

      expect(march).toEqual({
        period: '2026-03',
        revenue: 300000,
        received: 0,
        deals: 1,
        cost: EXPECTED_COST,
        expense: EXPECTED_COST, // cost + 0 company expenses
        profit: 93000,
        margin: 31,
      });
    });
  });

  // ── 9.16 ────────────────────────────────────────────────────────────────
  // The Phase 2 per-line "ต้นทุนสินค้า" UI does not exist yet: the sale form in
  // production still creates cost rows whose costType defaults to
  // `product_cost` and PUTs them all to /costs/sync. That money is what the
  // owner means by "ทุกค่าใช้จ่ายที่ใส่ตอนบันทึกการขาย เอามารวมเป็นต้นทุนสินค้าทั้งหมด" —
  // it must land on the sale's line item, counted exactly once, never dropped.
  describe('9.16 a bill-level product_cost submission is bridged onto the line item', () => {
    /** The legacy shape: one sale, one line item, nothing typed yet. */
    const oneLineDb = () =>
      createFakeDb({
        sales_records: [
          { id: 'sale-1', saleDate: '2026-03-10', productId: 'p-1', productName: 'เครื่องชั่ง XA-220', categoryId: 1, qty: 1, unitPrice: 50000, totalAmount: 50000, costAmount: 0 },
        ],
        sales_record_items: [
          { id: 'li-1', salesRecordId: 'sale-1', productId: 'p-1', productName: 'เครื่องชั่ง XA-220', categoryId: 1, qty: 1, unitPrice: 50000, totalAmount: 50000, costAmount: 0, quotationItemId: null, sortOrder: 0, createdAt: '2026-03-10T00:00:00.000Z' },
        ],
        sale_cost_items: [],
      });

    /** Exactly what app/dashboard/page.tsx PUTs today. */
    const FORM_PAYLOAD = [
      { costType: 'product_cost', label: 'ต้นทุนสินค้า', amount: 12000 },
      { costType: 'transport', label: 'ค่ารถ', amount: 3000 },
    ];

    /** Record every statement the transaction runs, then run it for real. */
    function recordSql(db: FakeDb): string[] {
      const seen: string[] = [];
      const inner = db.conn.query;
      db.conn.query = (sql: string, params?: unknown[]) => {
        seen.push(String(sql));
        return inner(sql, params);
      };
      return seen;
    }

    it('sums the product_cost rows onto the single line item — 12,000 + 3,000 = 15,000, nothing dropped', async () => {
      const db = oneLineDb();
      installFakeTransaction(db);
      installFakeQuery(db);

      const written = await syncCostItems('sale-1', FORM_PAYLOAD);

      // The 12,000 the user typed now lives where the new model keeps product
      // cost, and the 3,000 stays a bill-level row.
      expect(db.tables.sales_record_items[0].costAmount).toBe(12000);
      expect(written.map((i) => [i.costType, i.amount])).toEqual([['transport', 3000]]);
      expect(db.tables.sale_cost_items.map((r) => r.costType)).toEqual(['transport']);
      // ...and the cached total is the sum of both, not 3,000.
      expect(db.tables.sales_records[0].costAmount).toBe(15000);
    });

    it('is idempotent — saving the same cost sheet twice leaves 15,000, not 27,000', async () => {
      const db = oneLineDb();
      installFakeTransaction(db);
      installFakeQuery(db);

      await syncCostItems('sale-1', FORM_PAYLOAD);
      await syncCostItems('sale-1', FORM_PAYLOAD);

      expect(db.tables.sales_record_items[0].costAmount).toBe(12000);
      expect(db.tables.sales_record_items).toHaveLength(1);
      expect(db.tables.sale_cost_items).toHaveLength(1); // no pile-up of ค่ารถ
      expect(db.tables.sales_records[0].costAmount).toBe(15000);
    });

    // 0.004 was "more than 0", so it was written — as a ฿0.00 row in
    // DECIMAL(12,2). It is an empty row, and is dropped like one.
    it('drops a row that is ฿0.00 once rounded, and stores the others to the satang', async () => {
      const db = oneLineDb();
      installFakeTransaction(db);
      installFakeQuery(db);

      const written = await syncCostItems('sale-1', [
        { costType: 'transport', label: 'ค่ารถ', amount: 3000.005 },
        { costType: 'commission', label: 'ค่าคอม', amount: 0.004 },
        { costType: 'product_cost', label: 'ต้นทุนสินค้า', amount: 1.005 },
      ]);

      expect(written.map((i) => [i.costType, i.amount])).toEqual([['transport', 3000.01]]);
      expect(db.tables.sale_cost_items.map((r) => [r.costType, r.amount])).toEqual([['transport', 3000.01]]);
      expect(db.tables.sales_record_items[0].costAmount).toBe(1.01);
    });

    it('round-trips: the sheet getCostItems reports re-saves to the same numbers', async () => {
      const db = oneLineDb();
      installFakeTransaction(db);
      installFakeQuery(db);

      await syncCostItems('sale-1', FORM_PAYLOAD);

      // What the edit form reloads — the write-READ-write the UI does on every
      // edit, which is where a stale read silently reverts a correction.
      const reloaded = await getCostItems('sale-1');
      expect(reloaded.map((i) => [i.costType, i.amount])).toEqual([
        ['product_cost', 12000],
        ['transport', 3000],
      ]);

      // The operator changes ONLY ค่ารถ and saves the sheet back.
      await syncCostItems('sale-1', [
        ...reloaded.filter((i) => i.costType !== 'transport'),
        { costType: 'transport', label: 'ค่ารถ', amount: 4000 },
      ]);

      expect(db.tables.sales_record_items[0].costAmount).toBe(12000);
      expect(db.tables.sales_records[0].costAmount).toBe(16000);
    });

    it('a correction to ต้นทุนสินค้า sticks — it is not reverted by the next save', async () => {
      const db = oneLineDb();
      installFakeTransaction(db);
      installFakeQuery(db);

      await syncCostItems('sale-1', FORM_PAYLOAD);
      // 12,000 was wrong; the real product cost is 8,000.
      await syncCostItems('sale-1', [
        { costType: 'product_cost', label: 'ต้นทุนสินค้า', amount: 8000 },
        { costType: 'transport', label: 'ค่ารถ', amount: 3000 },
      ]);
      expect(db.tables.sales_records[0].costAmount).toBe(11000);

      // Reopen later and save an unrelated edit: the reloaded sheet carries the
      // CORRECTED 8,000, not the number it was first saved with.
      const reloaded = await getCostItems('sale-1');
      expect(reloaded.find((i) => i.costType === 'product_cost')?.amount).toBe(8000);
      await syncCostItems('sale-1', reloaded);

      expect(db.tables.sales_record_items[0].costAmount).toBe(8000);
      expect(db.tables.sales_records[0].costAmount).toBe(11000);
    });

    it('a sheet with no ต้นทุนสินค้า clears it to 0 — the amount is not a one-way ratchet', async () => {
      const db = oneLineDb();
      installFakeTransaction(db);
      installFakeQuery(db);

      await syncCostItems('sale-1', FORM_PAYLOAD);
      // The goods turn out to be consignment: the operator removes the
      // ต้นทุนสินค้า row from the calculator and saves.
      await syncCostItems('sale-1', [{ costType: 'transport', label: 'ค่ารถ', amount: 3000 }]);

      expect(db.tables.sales_record_items[0].costAmount).toBe(0);
      expect(db.tables.sales_records[0].costAmount).toBe(3000);
      expect(await getCostItems('sale-1')).toHaveLength(1); // ค่ารถ only
    });

    it('maps the alerts-modal costType "product" onto product_cost instead of the counted "other" bucket', async () => {
      const db = oneLineDb();
      installFakeTransaction(db);
      installFakeQuery(db);

      // SalesRecordEditModal's dropdown value for 📦 ต้นทุนค่าสินค้า.
      await syncCostItems('sale-1', [
        { costType: 'product', label: 'ต้นทุนสินค้า', amount: 12000 },
        { costType: 'transport', label: 'ค่ารถ', amount: 3000 },
      ]);

      // On the line, not stored as a bill-level "other" row that would be
      // counted a SECOND time on top of it.
      expect(db.tables.sales_record_items[0].costAmount).toBe(12000);
      expect(db.tables.sale_cost_items.map((r) => r.costType)).toEqual(['transport']);
      expect(db.tables.sales_records[0].costAmount).toBe(15000);
    });

    it('self-heals a sale with ZERO line items (legacy addSalesRecord / pre-backfill) and still totals correctly', async () => {
      const db = createFakeDb({
        sales_records: [
          { id: 'sale-legacy', saleDate: '2026-03-10', productId: 'p-1', productName: 'เครื่องชั่ง XA-220', categoryId: 1, qty: 1, unitPrice: 50000, totalAmount: 50000, costAmount: 0 },
        ],
        sales_record_items: [],
        sale_cost_items: [],
      });
      installFakeTransaction(db);
      installFakeQuery(db);

      await syncCostItems('sale-legacy', FORM_PAYLOAD);

      // One line mirroring the sale's scalars, carrying the product cost.
      expect(db.tables.sales_record_items).toHaveLength(1);
      expect(db.tables.sales_record_items[0]).toMatchObject({
        salesRecordId: 'sale-legacy',
        productId: 'p-1',
        productName: 'เครื่องชั่ง XA-220',
        totalAmount: 50000,
        costAmount: 12000,
      });
      expect(db.tables.sales_records[0].costAmount).toBe(15000);
    });

    const multiLineDb = () =>
      createFakeDb({
        sales_records: [
          { id: 'sale-multi', saleDate: '2026-03-10', qty: 2, totalAmount: 210000, costAmount: 143000 },
        ],
        sales_record_items: [
          { id: 'li-1', salesRecordId: 'sale-multi', qty: 1, totalAmount: 120000, costAmount: 80000, sortOrder: 0 },
          { id: 'li-2', salesRecordId: 'sale-multi', qty: 1, totalAmount: 90000, costAmount: 60000, sortOrder: 1 },
        ],
        sale_cost_items: [
          { id: 'ci-1', salesRecordId: 'sale-multi', costType: 'transport', label: 'ค่ารถ', amount: 3000 },
        ],
      });

    it('REFUSES a bill-level ต้นทุนสินค้า on a MULTI-line bill rather than dropping or splitting it', async () => {
      const db = multiLineDb();
      installFakeTransaction(db);
      installFakeQuery(db);

      // 12,000 cannot be attributed to li-1 or li-2 without inventing a split,
      // and silently ignoring it would throw the user's money away.
      await expect(syncCostItems('sale-multi', FORM_PAYLOAD)).rejects.toThrow(
        ProductCostNotAttributableError
      );

      // Rolled back: per-line costs, the cost sheet and the total are untouched.
      expect(db.tables.sales_record_items.map((r) => r.costAmount)).toEqual([80000, 60000]);
      expect(db.tables.sale_cost_items.map((r) => r.id)).toEqual(['ci-1']);
      expect(db.tables.sales_records[0].costAmount).toBe(143000);
    });

    it('a MULTI-line bill can still save its bill-level costs — the unchanged product cost round-trips', async () => {
      const db = multiLineDb();
      installFakeTransaction(db);
      installFakeQuery(db);
      const sqls = recordSql(db);

      // The sheet the edit form loaded reports the per-line total as one entry;
      // re-submitting it unchanged is a no-op, so ค่ารถ can still be edited.
      const reloaded = await getCostItems('sale-multi');
      expect(reloaded.find((i) => i.costType === 'product_cost')?.amount).toBe(140000);
      await syncCostItems('sale-multi', [
        ...reloaded.filter((i) => i.costType !== 'transport'),
        { costType: 'transport', label: 'ค่ารถ', amount: 5000 },
      ]);

      expect(db.tables.sales_record_items.map((r) => r.costAmount)).toEqual([80000, 60000]);
      expect(sqls.some((s) => s.includes('UPDATE sales_record_items'))).toBe(false);
      expect(sqls.some((s) => s.includes('INSERT INTO sales_record_items'))).toBe(false);
      expect(db.tables.sales_records[0].costAmount).toBe(145000);
    });

    it('never DELETEs a legacy product_cost row and never counts its money twice', async () => {
      const db = createFakeDb({
        sales_records: [
          { id: 'sale-1', saleDate: '2026-03-10', productId: 'p-1', productName: 'เครื่องชั่ง XA-220', categoryId: 1, qty: 1, unitPrice: 50000, totalAmount: 50000, costAmount: 15000 },
        ],
        // The v33 backfill already copied the legacy row's 12,000 onto the line.
        sales_record_items: [
          { id: 'li-1', salesRecordId: 'sale-1', productId: 'p-1', productName: 'เครื่องชั่ง XA-220', categoryId: 1, qty: 1, unitPrice: 50000, totalAmount: 50000, costAmount: 12000, quotationItemId: null, sortOrder: 0, createdAt: '2026-03-10T00:00:00.000Z' },
        ],
        sale_cost_items: [
          { id: 'ci-legacy', salesRecordId: 'sale-1', costType: 'product_cost', label: 'ต้นทุนสินค้า', amount: 12000 },
          { id: 'ci-1', salesRecordId: 'sale-1', costType: 'transport', label: 'ค่ารถ', amount: 3000 },
        ],
      });
      installFakeTransaction(db);
      installFakeQuery(db);

      // The legacy row is history: it is NOT what the edit form loads, because
      // re-submitting it would pin the sale to its pre-Phase-1 number forever.
      // What the form loads is the amount actually counted — from the line.
      const loaded = await getCostItems('sale-1');
      expect(loaded.map((i) => [i.id, i.costType, i.amount])).toEqual([
        ['product-cost:sale-1', 'product_cost', 12000],
        ['ci-1', 'transport', 3000],
      ]);

      // The operator corrects ต้นทุนสินค้า to 20,000 and saves.
      await syncCostItems('sale-1', [
        { costType: 'product_cost', label: 'ต้นทุนสินค้า', amount: 20000 },
        { costType: 'transport', label: 'ค่ารถ', amount: 3000 },
      ]);

      // Kept as history, exactly once, with its amount intact — and never
      // summed, so it cannot double-count or revert the correction.
      expect(db.tables.sale_cost_items.filter((r) => r.costType === 'product_cost')).toEqual([
        expect.objectContaining({ id: 'ci-legacy', amount: 12000 }),
      ]);
      expect(db.tables.sales_record_items[0].costAmount).toBe(20000);
      expect(db.tables.sales_records[0].costAmount).toBe(23000);

      // Reopening shows 20,000, not the stale 12,000, so the next save keeps it.
      const reloaded = await getCostItems('sale-1');
      expect(reloaded.find((i) => i.costType === 'product_cost')?.amount).toBe(20000);
      await syncCostItems('sale-1', reloaded);
      expect(db.tables.sales_records[0].costAmount).toBe(23000);
    });

    it('addCostItem: a bill-level product_cost is refused, not stored-and-uncounted', async () => {
      const db = oneLineDb();
      installFakeTransaction(db);
      installFakeQuery(db);

      // A sale has ONE product-cost bucket and it is not a sale_cost_items row.
      // "Add 12,000 to it" also has no safe retry, so it is refused outright
      // rather than written somewhere the sum does not read.
      await expect(
        addCostItem('sale-1', { costType: 'product_cost', label: 'ต้นทุนสินค้า', amount: 12000 })
      ).rejects.toThrow(ProductCostIsPerLineError);

      expect(db.tables.sale_cost_items).toHaveLength(0);
      expect(db.tables.sales_record_items[0].costAmount).toBe(0);
    });

    it('updateCostItem on the ต้นทุนสินค้า entry SETs the line cost absolutely', async () => {
      const db = oneLineDb();
      installFakeTransaction(db);
      installFakeQuery(db);

      await syncCostItems('sale-1', FORM_PAYLOAD);
      const updated = await updateCostItem('sale-1', 'product-cost:sale-1', { amount: 9000 });

      // SET, not add: applying the same request twice leaves 9,000, so a
      // withTransaction retry (or a second tab) cannot stack the amounts.
      expect(updated?.amount).toBe(9000);
      await updateCostItem('sale-1', 'product-cost:sale-1', { amount: 9000 });
      expect(db.tables.sales_record_items[0].costAmount).toBe(9000);
      expect(db.tables.sales_records[0].costAmount).toBe(12000);
    });

    it('deleteCostItem on the ต้นทุนสินค้า entry clears the line cost to 0', async () => {
      const db = oneLineDb();
      installFakeTransaction(db);
      installFakeQuery(db);

      await syncCostItems('sale-1', FORM_PAYLOAD);
      expect(await deleteCostItem('sale-1', 'product-cost:sale-1')).toBe(true);

      expect(db.tables.sales_record_items[0].costAmount).toBe(0);
      expect(db.tables.sales_records[0].costAmount).toBe(3000); // ค่ารถ only
    });

    it('deleteCostItem: dropping a LEGACY product_cost row does not move the total', async () => {
      const db = createFakeDb({
        sales_records: [
          { id: 'sale-1', saleDate: '2026-03-10', productId: 'p-1', productName: 'x', categoryId: 1, qty: 1, unitPrice: 50000, totalAmount: 50000, costAmount: 23000 },
        ],
        // The operator already corrected the product cost to 20,000; the legacy
        // row still reads 12,000 and is counted by nothing.
        sales_record_items: [
          { id: 'li-1', salesRecordId: 'sale-1', qty: 1, totalAmount: 50000, costAmount: 20000, sortOrder: 0 },
        ],
        sale_cost_items: [
          { id: 'ci-legacy', salesRecordId: 'sale-1', costType: 'product_cost', label: 'ต้นทุนสินค้า', amount: 12000 },
          { id: 'ci-1', salesRecordId: 'sale-1', costType: 'transport', label: 'ค่ารถ', amount: 3000 },
        ],
      });
      installFakeTransaction(db);
      vi.mocked(query).mockImplementation((async (sql: unknown, params: unknown[] = []) => {
        const text = String(sql);
        const p = params as any[];
        if (text.includes('SELECT salesRecordId, costType, amount')) {
          return [db.tables.sale_cost_items.filter((r) => r.id === p[0] && r.salesRecordId === p[1])];
        }
        if (text.includes('DELETE FROM sale_cost_items WHERE id = ? AND salesRecordId = ?')) {
          const before = db.tables.sale_cost_items.length;
          db.tables.sale_cost_items = db.tables.sale_cost_items.filter((r) => !(r.id === p[0] && r.salesRecordId === p[1]));
          return [{ affectedRows: before - db.tables.sale_cost_items.length }];
        }
        throw new Error(`unhandled SQL: ${text}`);
      }) as never);

      expect(await deleteCostItem('sale-1', 'ci-legacy')).toBe(true);

      // A row that summed to 0 must move the total by 0 — the 20,000 belongs to
      // the line, not to the row that was deleted.
      expect(db.tables.sales_record_items[0].costAmount).toBe(20000);
      expect(db.tables.sales_records[0].costAmount).toBe(23000);
    });
  });

  describe('9.17 the sale records the price AFTER the discount — ฿0 is a real total', () => {
    /**
     * The owner's rule ("ให้บันทึกยอดขายเป็นราคาหลังหักส่วนลด") makes a line
     * worth ฿0 an ordinary thing: a 100% ส่วนลด, or a discount as large as the
     * line, records the free machine at zero. The store used to treat a
     * submitted 0 as "no total was sent" and put the GROSS qty × unitPrice back
     * — so the giveaway reappeared in สินค้าขายดี / รายได้ตามหมวดหมู่ at full
     * list price and the margin above it was wrong with nothing to show why.
     */
    const SALE = { salespersonId: 'sp-1', customerId: 'c-1', companyId: 'co-1', saleDate: '2026-09-06' };

    it('stores a 100%-discounted line at ฿0 and leaves the paid line alone', async () => {
      const db = createFakeDb();
      installFakeTransaction(db);
      installFakeQuery(db);

      const sale = await createSaleWithLineItems({
        sale: SALE,
        items: [
          // ฿120,000 with ฿12,000 off.
          { productId: 'p-1', productName: 'เครื่องชั่ง XA-220', categoryId: 1, qty: 1, unitPrice: 120000, totalAmount: 108000, costAmount: 80000 },
          // Thrown in free — the unit price stays on the row, the revenue is 0.
          { productId: 'p-2', productName: 'เครื่องชั่ง PS-1000', categoryId: 1, qty: 1, unitPrice: 45000, totalAmount: 0, costAmount: 30000 },
        ],
        equipments: [],
      });

      expect(db.tables.sales_record_items.map((r) => r.totalAmount)).toEqual([108000, 0]);
      // The gross price survives where it belongs, so the discount stays
      // recoverable as qty × unitPrice − totalAmount.
      expect(db.tables.sales_record_items.map((r) => r.unitPrice)).toEqual([120000, 45000]);
      // Σ items.totalAmount — the invariant every report reads.
      expect(sale.totalAmount).toBe(108000);
      expect(db.tables.sales_records[0].totalAmount).toBe(108000);
      // COST DID NOT MOVE: a discount reduces revenue only.
      expect(db.tables.sales_record_items.map((r) => r.costAmount)).toEqual([80000, 30000]);
      expect(sale.costAmount).toBe(110000);
    });

    it('a whole bill given away records ฿0 revenue and its real cost', async () => {
      const db = createFakeDb();
      installFakeTransaction(db);
      installFakeQuery(db);

      const sale = await createSaleWithLineItems({
        sale: SALE,
        items: [
          { productId: 'p-1', productName: 'เครื่องชั่ง XA-220', categoryId: 1, qty: 1, unitPrice: 120000, totalAmount: 0, costAmount: 80000 },
          { productId: 'p-2', productName: 'เครื่องชั่ง PS-1000', categoryId: 1, qty: 2, unitPrice: 45000, totalAmount: 0, costAmount: 30000 },
        ],
        equipments: [],
      });

      expect(db.tables.sales_record_items.map((r) => r.totalAmount)).toEqual([0, 0]);
      expect(sale.totalAmount).toBe(0);
      expect(db.tables.sales_records[0].totalAmount).toBe(0);
      expect(sale.costAmount).toBe(110000); // the machines still cost what they cost
    });

    it('still computes qty × unitPrice for a caller that sends NO total at all', async () => {
      // The legacy flat payload, and any API client that omits the field: the
      // fallback is intact, it just no longer fires on an explicit 0.
      const db = createFakeDb();
      installFakeTransaction(db);
      installFakeQuery(db);

      const sale = await createSaleWithLineItems({
        sale: SALE,
        items: [
          { productId: 'p-1', productName: 'เครื่องชั่ง XA-220', categoryId: 1, qty: 2, unitPrice: 500, costAmount: 100 },
          { productId: 'p-2', productName: 'เครื่องชั่ง PS-1000', categoryId: 1, qty: 3, unitPrice: 1000, totalAmount: undefined, costAmount: 100 },
        ],
        equipments: [],
      });

      expect(db.tables.sales_record_items.map((r) => r.totalAmount)).toEqual([1000, 3000]);
      expect(sale.totalAmount).toBe(4000);
    });

    it('a discounted bill stores exactly what the quotation charges, to the satang', async () => {
      // The worked example: 2 × ฿3,000 with ฿500 off, 3 × ฿1,000 with 10% off,
      // and ฿1,000 ส่วนลดท้ายใบ prorated 670.73 / 329.27.
      //   line 1: 6,000 − (500 + 670.73) = 4,829.27
      //   line 2: 3,000 − (300 + 329.27) = 2,370.73
      //   Σ = 7,200.00 = the quotation's pre-VAT total after both discounts.
      const db = createFakeDb();
      installFakeTransaction(db);
      installFakeQuery(db);

      const sale = await createSaleWithLineItems({
        sale: SALE,
        items: [
          { productId: 'p-1', productName: 'A', categoryId: 1, qty: 2, unitPrice: 3000, totalAmount: 4829.27, costAmount: 1000 },
          { productId: 'p-2', productName: 'B', categoryId: 1, qty: 3, unitPrice: 1000, totalAmount: 2370.73, costAmount: 900 },
        ],
        equipments: [],
      });

      expect(db.tables.sales_record_items.map((r) => r.totalAmount)).toEqual([4829.27, 2370.73]);
      expect(sale.totalAmount).toBe(7200);
      expect(sale.costAmount).toBe(1900);
    });
  });
});


/**
 * ONE MONTH, FIVE NUMBERS THAT MUST AGREE.
 *
 * `getDashboardOverview` reads `saleDate >= curStart AND saleDate < curEnd`.
 * The four breakdowns go through `buildSaleDateRangeWhere`, which used to emit
 * `<= curEnd` — and `curEnd` is the FIRST DAY OF THE NEXT PERIOD, so a sale
 * dated exactly on it was counted in September AND in October by every
 * breakdown, while the ยอดขายรวม card counted it once. The two disagreed by
 * that sale's amount and nothing on the screen said so.
 */
describe('period boundaries — the card and the breakdowns must agree', () => {
  interface BoundarySale {
    id: string;
    saleDate: string;
    companyId: string;
    companyName: string;
    salespersonId: string;
    salespersonName: string;
    qty: number;
    totalAmount: number;
    costAmount: number;
    lines: { productId: string; productName: string; categoryId: number | null; qty: number; totalAmount: number }[];
  }

  const SALES: BoundarySale[] = [
    {
      id: 'sale-sep-a', saleDate: '2026-09-05', companyId: 'co-1', companyName: 'บริษัท เอ',
      salespersonId: 'sp-1', salespersonName: 'Alice', qty: 1, totalAmount: 120000, costAmount: 0,
      lines: [{ productId: 'p-1', productName: 'เครื่องชั่ง XA-220', categoryId: 1, qty: 1, totalAmount: 120000 }],
    },
    {
      // A real two-line bill, so the line-item reports and the sale-level ones
      // are genuinely computing different things over the same window.
      id: 'sale-sep-b', saleDate: '2026-09-20', companyId: 'co-2', companyName: 'บริษัท บี',
      salespersonId: 'sp-2', salespersonName: 'Bob', qty: 2, totalAmount: 80000, costAmount: 0,
      lines: [
        { productId: 'p-2', productName: 'ชุดอะไหล่ K-12', categoryId: 1, qty: 1, totalAmount: 30000 },
        { productId: 'p-3', productName: 'ตู้อบ OV-50', categoryId: 2, qty: 1, totalAmount: 50000 },
      ],
    },
    {
      // THE BOUNDARY SALE: 1 October, i.e. exactly `curEnd` for September.
      id: 'sale-oct-boundary', saleDate: '2026-10-01', companyId: 'co-1', companyName: 'บริษัท เอ',
      salespersonId: 'sp-1', salespersonName: 'Alice', qty: 1, totalAmount: 100000, costAmount: 0,
      lines: [{ productId: 'p-1', productName: 'เครื่องชั่ง XA-220', categoryId: 1, qty: 1, totalAmount: 100000 }],
    },
  ];

  const SEPTEMBER_REVENUE = 200000;
  const OCTOBER_REVENUE = 100000;

  function group<T>(items: T[], keyOf: (t: T) => string, idOf: (t: T) => unknown, nameOf: (t: T) => unknown, revenueOf: (t: T) => number, qtyOf: (t: T) => number, dealOf: (t: T) => string) {
    const groups = new Map<string, { id: unknown; name: unknown; revenue: number; qty: number; deals: Set<string> }>();
    for (const item of items) {
      const key = keyOf(item);
      const g = groups.get(key) ?? { id: idOf(item), name: nameOf(item), revenue: 0, qty: 0, deals: new Set<string>() };
      g.revenue += revenueOf(item);
      g.qty += qtyOf(item);
      g.deals.add(dealOf(item));
      groups.set(key, g);
    }
    return [...groups.values()]
      .map((g) => ({ id: g.id, name: g.name, revenue: g.revenue, qty: g.qty, deals: g.deals.size }))
      .sort((a, b) => b.revenue - a.revenue);
  }

  /** Answers the overview's queries AND all four breakdowns from one dataset. */
  function installPeriodQueries(sales: BoundarySale[]) {
    vi.mocked(query).mockImplementation((async (sql: unknown, params: unknown[] = []) => {
      const text = String(sql);

      // ── getDashboardOverview: half-open by construction ──
      if (text.includes('FROM sales_records WHERE saleDate >= ? AND saleDate < ?')) {
        const [from, to] = [String(params[0]), String(params[1])];
        const rows = sales.filter((s) => s.saleDate >= from && s.saleDate < to);
        return [[
          {
            revenue: rows.reduce((t, s) => t + s.totalAmount, 0),
            deals: rows.length,
            cost: rows.reduce((t, s) => t + s.costAmount, 0),
          },
        ]];
      }
      if (text.includes('FROM expenses')) return [[{ expenses: 0 }]];
      if (text.includes('FROM customers')) return [[{ cnt: 0 }]];
      if (text.includes('FROM used_docnos')) return [[{ cnt: 0 }]];
      if (text.includes('FROM customer_equipments')) return [[{ cnt: 0 }]];

      // ── the four breakdowns, all through `buildSaleDateRangeWhere` ──
      let p = 0;
      let from: string | null = null;
      let toExclusive: string | null = null;
      if (text.includes('sr.saleDate >= ?')) from = String(params[p++]);
      if (text.includes('sr.saleDate <= ?')) {
        throw new Error('a breakdown used an INCLUSIVE end — that double-counts the boundary day');
      }
      if (text.includes('sr.saleDate < ?')) toExclusive = String(params[p++]);
      const rows = sales.filter(
        (s) => (!from || s.saleDate >= from) && (!toExclusive || s.saleDate < toExclusive)
      );
      const lines = rows.flatMap((s) => s.lines.map((l) => ({ ...l, salesRecordId: s.id })));

      if (text.includes('sri.categoryId AS id')) {
        return [group(lines, (l) => String(l.categoryId ?? ''), (l) => l.categoryId, () => 'หมวด', (l) => l.totalAmount, (l) => l.qty, (l) => l.salesRecordId)];
      }
      if (text.includes('sri.productId AS id')) {
        const limit = Number(params[params.length - 1]);
        return [group(lines, (l) => l.productId, (l) => l.productId, (l) => l.productName, (l) => l.totalAmount, (l) => l.qty, (l) => l.salesRecordId).slice(0, limit)];
      }
      if (text.includes('sr.companyId AS id')) {
        const limit = Number(params[params.length - 1]);
        return [group(rows, (s) => s.companyId, (s) => s.companyId, (s) => s.companyName, (s) => s.totalAmount, (s) => s.qty, (s) => s.id).slice(0, limit)];
      }
      if (text.includes('sr.salespersonId AS id')) {
        return [group(rows, (s) => s.salespersonId, (s) => s.salespersonId, (s) => s.salespersonName, (s) => s.totalAmount, (s) => s.qty, (s) => s.id)];
      }
      throw new Error(`period test: unhandled SQL: ${text}`);
    }) as never);
  }

  const sum = (rows: { revenue: number }[]) => rows.reduce((t, r) => t + r.revenue, 0);

  /** Exactly what `GET /api/admin/dashboard` asks the store for one month. */
  async function reportsFor(periodValue: string) {
    const { curStart, curEnd, prevStart, prevEnd } = getPeriodDateRange('month', periodValue);
    const overview = await getDashboardOverview(curStart, curEnd, prevStart, prevEnd);
    return {
      overview,
      categories: await getRevenueByCategory(curStart, curEnd),
      products: await getTopProducts(10, curStart, curEnd),
      customers: await getTopCustomers(10, curStart, curEnd),
      sellers: await getSalespersonLeaderboard(curStart, curEnd),
    };
  }

  afterEach(() => {
    vi.mocked(query).mockReset();
  });

  it('counts a sale dated on the boundary day in exactly ONE period', async () => {
    installPeriodQueries(SALES);

    const september = await reportsFor('2026-09');
    const october = await reportsFor('2026-10');

    // ฿100,000 dated 2026-10-01 belongs to October and to October only.
    expect(sum(september.products)).toBe(SEPTEMBER_REVENUE);
    expect(sum(october.products)).toBe(OCTOBER_REVENUE);
    expect(september.products.find((r) => r.id === 'p-1')?.revenue).toBe(120000);
    expect(october.products.find((r) => r.id === 'p-1')?.revenue).toBe(100000);
    // Nothing is counted twice and nothing is lost: the two months add up to
    // every baht in the dataset.
    expect(sum(september.products) + sum(october.products)).toBe(
      SALES.reduce((t, s) => t + s.totalAmount, 0)
    );
  });

  it('overview ยอดขายรวม equals all FOUR breakdown totals, for both months', async () => {
    installPeriodQueries(SALES);

    for (const [periodValue, expected] of [
      ['2026-09', SEPTEMBER_REVENUE],
      ['2026-10', OCTOBER_REVENUE],
    ] as const) {
      const r = await reportsFor(periodValue);
      expect(r.overview.currentPeriod.revenue).toBe(expected);
      expect(sum(r.categories)).toBe(expected);
      expect(sum(r.products)).toBe(expected);
      expect(sum(r.customers)).toBe(expected);
      expect(sum(r.sellers)).toBe(expected);
    }
  });

  it('the boundary sale is in the NEXT period for the card too, not just the breakdowns', async () => {
    installPeriodQueries(SALES);

    const september = await reportsFor('2026-09');
    const october = await reportsFor('2026-10');

    expect(september.overview.currentPeriod.deals).toBe(2);
    expect(october.overview.currentPeriod.deals).toBe(1);
    // October's "previous period" is September — the same two deals, counted
    // from the same half-open window.
    expect(october.overview.previousPeriod.revenue).toBe(SEPTEMBER_REVENUE);
  });
});

// Vercel runs on UTC: at 02:00 on the 25th in Bangkok, the UTC date is still
// the 24th. A date the caller left out (or sent broken) means the business's
// day — Bangkok's — whatever the server clock says.
describe('addSalesRecord — the saleDate it falls back to', () => {
  const realTZ = process.env.TZ;
  beforeEach(() => {
    process.env.TZ = 'UTC';
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-09-24T19:00:00Z')); // 02:00, 25 Sep in Bangkok
  });
  afterEach(() => {
    vi.useRealTimers();
    if (realTZ === undefined) delete process.env.TZ;
    else process.env.TZ = realTZ;
  });

  it.each(['', 'not-a-date', '2026-02-31'])("is Bangkok's today for saleDate %j", async (saleDate) => {
    vi.mocked(query)
      .mockResolvedValueOnce([{ affectedRows: 1 }] as never) // INSERT
      .mockResolvedValueOnce([[{ id: 'rec-1' }]] as never); // getSalesRecord
    await addSalesRecord({ productName: 'Scale', qty: 1, unitPrice: 1, saleDate });
    const insert = vi.mocked(query).mock.calls[0];
    expect(insert[0]).toContain('INSERT INTO sales_records');
    expect(insert[1]![12]).toBe('2026-09-25'); // saleDate
  });
});

// warrantyStartDate / warrantyEndDate are DATE columns: a day that does not
// exist would be refused by the INSERT (a 500). It is dropped like a
// malformed date instead; a real one is kept.
describe('addSalesRecord — warranty dates', () => {
  it('drops a warranty date that does not exist, keeps a real one', async () => {
    vi.mocked(query)
      .mockResolvedValueOnce([{ affectedRows: 1 }] as never) // INSERT
      .mockResolvedValueOnce([[{ id: 'rec-1' }]] as never); // getSalesRecord
    await addSalesRecord({
      productName: 'Scale', qty: 1, unitPrice: 1, saleDate: '2026-02-10',
      warrantyStartDate: '2026-02-31', warrantyEndDate: '2028-02-29',
    });
    const params = vi.mocked(query).mock.calls[0][1] as unknown[];
    expect(params[18]).toBeNull(); // warrantyStartDate
    expect(params[19]).toBe('2028-02-29'); // warrantyEndDate
  });
});

// Step 8 — a credit note's sale: negative amounts, the same deal, in its own month.
describe('insertCreditSaleTx', () => {
  const CREDIT = {
    saleDate: '2026-11-19',
    dealId: 'sale-1',
    salespersonId: 'sp1',
    customerId: 'c1',
    companyId: 'co1',
    saleType: 'equipment',
    poRef: 'PO-77',
    invoiceRef: 'CN2026110001',
    note: 'ใบลดหนี้ CN2026110001 ของใบแจ้งหนี้ INV2026110001',
    lines: [
      // Two machines taken back; the installation's price cut takes no quantity.
      { productId: 'p1', productName: 'เครื่องวัดความดัน', categoryId: 4, qty: -2, totalAmount: -600 },
      { productId: '', productName: 'ค่าติดตั้ง', categoryId: null, qty: 0, totalAmount: -400 },
    ],
  };

  it('writes the sale and its lines with negative amounts, in the deal of the invoice it lowers', async () => {
    conn.query.mockResolvedValue([{}, []]);
    const id = await insertCreditSaleTx(conn as never, CREDIT);
    const [saleSql, sale] = conn.query.mock.calls[0];
    expect(String(saleSql)).toContain('INSERT INTO sales_records');
    expect(String(saleSql)).toContain('dealId');
    const values = sale as unknown[];
    expect(values[0]).toBe(id);
    // The line taking the most off names the sale; the total is every line's.
    expect(values.slice(4, 10)).toEqual(['p1', 'เครื่องวัดความดัน', 4, -2, 300, -1000]);
    expect(values[10]).toBe(0); // no cost
    expect(values[12]).toBe('2026-11-19');
    expect(values[16]).toBe('CN2026110001');
    expect(values[values.length - 1]).toBe('sale-1');
    const items = conn.query.mock.calls.slice(1);
    expect(items).toHaveLength(2);
    expect(items.map(([, v]) => [(v as unknown[])[3], (v as unknown[])[5], (v as unknown[])[6], (v as unknown[])[7]])).toEqual([
      ['เครื่องวัดความดัน', -2, 300, -600],
      ['ค่าติดตั้ง', 0, -400, -400],
    ]);
  });

  it('never writes a positive amount or quantity from it, and refuses no lines at all', async () => {
    conn.query.mockResolvedValue([{}, []]);
    await insertCreditSaleTx(conn as never, { ...CREDIT, lines: [{ ...CREDIT.lines[0], qty: 3, totalAmount: 250 }] });
    expect((conn.query.mock.calls[0][1] as unknown[])[9]).toBe(0);
    expect((conn.query.mock.calls[0][1] as unknown[])[7]).toBe(0);
    await expect(insertCreditSaleTx(conn as never, { ...CREDIT, lines: [] })).rejects.toThrow();
  });

  // Step 3.2a shares a private writer between the two: the credit note's own behaviour must stay exactly as it was.
  it('keeps its own words for no lines, and its quantity and amount never above 0', async () => {
    conn.query.mockResolvedValue([{}, []]);
    await expect(insertCreditSaleTx(conn as never, { ...CREDIT, lines: [] })).rejects.toThrow('ใบลดหนี้ต้องมีรายการอย่างน้อย 1 รายการ');
    expect(conn.query).not.toHaveBeenCalled();
    await insertCreditSaleTx(conn as never, { ...CREDIT, lines: [{ productId: 'p1', productName: 'x', categoryId: null, qty: 2, totalAmount: 100 }] });
    const items = conn.query.mock.calls.slice(1).map(([, v]) => [(v as unknown[])[5], (v as unknown[])[7]]);
    expect(items).toEqual([[0, 0]]);
  });
});

// Step 3.2a — a debit note's sale: POSITIVE amounts, the same deal, in its own month, cost 0 (the owner types it later).
describe('insertDebitSaleTx', () => {
  const DEBIT = {
    saleDate: '2026-11-19',
    dealId: 'sale-1',
    salespersonId: 'sp1',
    customerId: 'c1',
    companyId: 'co1',
    saleType: 'equipment',
    poRef: 'PO-77',
    invoiceRef: 'DN2026110001',
    note: 'ใบเพิ่มหนี้ DN2026110001 ของใบแจ้งหนี้ INV2026110001',
    lines: [
      // Two machines beyond the quantity agreed; the installation adds value, no units.
      { productId: 'p1', productName: 'เครื่องวัดความดัน', categoryId: 4, qty: 2, totalAmount: 600 },
      { productId: '', productName: 'ค่าติดตั้ง', categoryId: null, qty: 0, totalAmount: 400 },
    ],
  };

  it('writes the sale and its lines with positive amounts and no cost, in the deal of the invoice it raises', async () => {
    conn.query.mockResolvedValue([{}, []]);
    const id = await insertDebitSaleTx(conn as never, DEBIT);
    const [saleSql, sale] = conn.query.mock.calls[0];
    expect(String(saleSql)).toContain('INSERT INTO sales_records');
    expect(String(saleSql)).toContain('dealId');
    const values = sale as unknown[];
    expect(values[0]).toBe(id);
    expect(values.slice(1, 4)).toEqual(['sp1', 'c1', 'co1']);
    // The line adding the most names the sale; the total is every line's, the quantity every line's.
    expect(values.slice(4, 10)).toEqual(['p1', 'เครื่องวัดความดัน', 4, 2, 300, 1000]);
    expect(values[10]).toBe(0); // no cost — typed later on the commission screen
    expect(values[11]).toBe('equipment');
    expect(values[12]).toBe('2026-11-19');
    expect(values[14]).toBe('PO-77');
    expect(values[16]).toBe('DN2026110001');
    expect(values[21]).toBe('ใบเพิ่มหนี้ DN2026110001 ของใบแจ้งหนี้ INV2026110001');
    expect(values[values.length - 1]).toBe('sale-1');
    const items = conn.query.mock.calls.slice(1);
    expect(items).toHaveLength(2);
    expect(items.map(([, v]) => [(v as unknown[])[3], (v as unknown[])[5], (v as unknown[])[6], (v as unknown[])[7], (v as unknown[])[8]])).toEqual([
      ['เครื่องวัดความดัน', 2, 300, 600, 0],
      ['ค่าติดตั้ง', 0, 400, 400, 0],
    ]);
    expect(items.map(([, v]) => (v as unknown[])[10])).toEqual([0, 1]); // line order
  });

  it('a value added with no units has the amount itself as its unit price', async () => {
    conn.query.mockResolvedValue([{}, []]);
    await insertDebitSaleTx(conn as never, { ...DEBIT, lines: [DEBIT.lines[1]] });
    const values = conn.query.mock.calls[0][1] as unknown[];
    expect(values.slice(4, 10)).toEqual(['', 'ค่าติดตั้ง', null, 0, 400, 400]);
  });

  it('never writes a negative amount or quantity from it, and refuses no lines at all in its own words', async () => {
    conn.query.mockResolvedValue([{}, []]);
    await insertDebitSaleTx(conn as never, { ...DEBIT, lines: [{ productId: 'p1', productName: 'x', categoryId: null, qty: -3, totalAmount: -250 }] });
    expect((conn.query.mock.calls[0][1] as unknown[])[7]).toBe(0); // qty
    expect((conn.query.mock.calls[0][1] as unknown[])[9]).toBe(0); // totalAmount
    const [, item] = conn.query.mock.calls[1];
    expect([(item as unknown[])[5], (item as unknown[])[7]]).toEqual([0, 0]);
    conn.query.mockClear();
    await expect(insertDebitSaleTx(conn as never, { ...DEBIT, lines: [] })).rejects.toThrow('ใบเพิ่มหนี้ต้องมีรายการอย่างน้อย 1 รายการ');
    expect(conn.query).not.toHaveBeenCalled();
  });

  it('rounds the quantity to a whole number and the money to the satang, as the credit sale does', async () => {
    conn.query.mockResolvedValue([{}, []]);
    await insertDebitSaleTx(conn as never, { ...DEBIT, lines: [{ productId: 'p1', productName: 'x', categoryId: null, qty: 1.6, totalAmount: 100.456 }] });
    const values = conn.query.mock.calls[0][1] as unknown[];
    expect([values[7], values[9]]).toEqual([2, 100.46]);
  });
});

describe('a credit note sale on the dashboard form', () => {
  it('cannot be edited there — the form would clamp it to ฿0 and lose the reduction', async () => {
    vi.mocked(query)
      .mockResolvedValueOnce([[{ id: 'credit-sale-1', totalAmount: '-1000.00', qty: 1 }]] as never)
      .mockResolvedValueOnce([[]] as never);
    await expect(updateSalesRecord('credit-sale-1', { qty: 1, totalAmount: 0 })).rejects.toMatchObject({
      status: 409,
      message: 'รายการนี้มาจากใบลดหนี้ — แก้ไขหรือยกเลิกที่ระบบบัญชี (ใบลดหนี้) แทน',
    });
    expect(conn.query).not.toHaveBeenCalled();
  });
});

// The one refusal behind the edit form AND the cost endpoints: a credit note's sale is the credit note's.
describe('refuseCreditNoteSale', () => {
  const MESSAGE = 'รายการนี้มาจากใบลดหนี้ — แก้ไขหรือยกเลิกที่ระบบบัญชี (ใบลดหนี้) แทน';
  // A sale as the database gives it: the money is a DECIMAL string.
  const refuse = (sale: Record<string, unknown>) => refuseCreditNoteSale(sale as never);

  it('refuses a sale a credit note made, with 409 and the credit note\'s words', () => {
    const sale = { totalAmount: '-500.00', accountingDoc: { id: 'cn-1', docType: 'CN', docNo: 'CN-1' } };
    expect(() => refuse(sale)).toThrow(expect.objectContaining({ status: 409, message: MESSAGE }));
  });

  it('refuses a sale with a negative total even when no document is linked', () => {
    expect(() => refuse({ totalAmount: -1 })).toThrow(expect.objectContaining({ status: 409, message: MESSAGE }));
  });

  it('lets an invoice\'s, a debit note\'s and a hand-typed sale through', () => {
    expect(() => refuse({ totalAmount: '80000.00', accountingDoc: { id: 'i', docType: 'INV', docNo: 'INV-1' } })).not.toThrow();
    expect(() => refuse({ totalAmount: '1000.00', accountingDoc: { id: 'd', docType: 'DN', docNo: 'DN-1' } })).not.toThrow();
    expect(() => refuse({ totalAmount: '0.00', accountingDoc: null })).not.toThrow();
    expect(() => refuse({ totalAmount: 500 })).not.toThrow();
  });
});

// The sales list is cut at its limit — countSalesRecords says how many there really are.
describe('countSalesRecords / SALES_LIST_LIMIT', () => {
  it('the list is cut at 1000, newest first', async () => {
    expect(SALES_LIST_LIMIT).toBe(1000);
    vi.mocked(query).mockResolvedValueOnce([[]] as never);
    await listSalesRecords();
    expect(String(vi.mocked(query).mock.calls[0][0])).toContain('ORDER BY sr.saleDate DESC LIMIT 1000');
  });

  it('counts the sales the SAME filters match — the DECIMAL-style string answer read as a number', async () => {
    vi.mocked(query).mockResolvedValueOnce([[{ n: '1500' }]] as never);
    expect(await countSalesRecords({ salespersonId: 'sp-1', dateFrom: '2026-01-01' })).toBe(1500);
    const [sql, params] = vi.mocked(query).mock.calls[0];
    expect(String(sql)).toBe('SELECT COUNT(*) AS n FROM sales_records sr WHERE sr.salespersonId = ? AND sr.saleDate >= ?');
    expect(params).toEqual(['sp-1', '2026-01-01']);
  });

  it('counts every sale when nothing narrows it', async () => {
    vi.mocked(query).mockResolvedValueOnce([[{ n: 7 }]] as never);
    expect(await countSalesRecords()).toBe(7);
    expect(String(vi.mocked(query).mock.calls[0][0])).toBe('SELECT COUNT(*) AS n FROM sales_records sr');
  });
});

// ── Sales that an accounting document made (/dashboard may not change them) ──────────────
// A sale an invoice (or a credit note) created is the DOCUMENT's: changing its
// amount or its customer here moved the dashboard and left the invoice as it
// was, and deleting it here left an issued invoice with no sale. The dashboard
// keeps what the accounting module does not own: costs, note, delivery note,
// warranty, serials.
describe('sales made by an accounting document', () => {
  /** A sale as mysql2 returns it: money as DECIMAL strings. */
  const LINKED = {
    id: 'rec-inv', salespersonId: 'sp-1', customerId: 'c-1', companyId: 'co-1',
    productId: 'p-1', productName: 'Scale A', categoryId: 1, qty: 2,
    unitPrice: '40000.00', totalAmount: '80000.00', costAmount: '0.00', saleType: 'equipment',
    saleDate: '2026-08-22', quotationRef: '', poRef: 'PO-5', deliveryRef: '',
    invoiceRef: 'INV-2026-0007', receiptRef: 'RC-1', quotationId: 'q-1',
    warrantyStartDate: null, warrantyEndDate: null, equipmentId: null, note: '',
    createdAt: '2026-08-22T00:00:00.000Z',
  };
  const INV_DOC = { id: 'doc-1', docType: 'INV', docNo: 'INV-2026-0007', salesRecordId: 'rec-inv' };

  /** Answers by SQL, so the order of the store's reads does not matter. */
  function installDb(opts: { sale?: Record<string, unknown> | null; docs?: unknown[]; lines?: unknown[] } = {}) {
    const state = { sale: 'sale' in opts ? opts.sale : LINKED, docs: opts.docs ?? [INV_DOC] };
    vi.mocked(query).mockImplementation((async (sql: string) => {
      const text = String(sql);
      if (text.includes('FROM acc_documents')) return [state.docs];
      if (text.includes('FROM customer_equipments')) return [[]];
      if (text.includes('FROM sales_records sr')) return [state.sale ? [state.sale] : []];
      if (text.includes('FROM sales_record_items')) return [opts.lines ?? []];
      if (text.includes('DELETE FROM sales_records')) return [{ affectedRows: 1 }];
      return [[]];
    }) as never);
    conn.query.mockImplementation(async (sql: string) =>
      String(sql).includes('FROM sales_record_items') ? [[{ id: 'sri-1' }]] : [[]]
    );
    return state;
  }
  afterEach(() => {
    vi.mocked(query).mockReset();
  });

  const rowUpdate = () => conn.query.mock.calls.find((c) => String(c[0]).includes('UPDATE sales_records SET'));
  const nothingWritten = () => {
    expect(vi.mocked(withTransaction)).not.toHaveBeenCalled();
    expect(conn.query).not.toHaveBeenCalled();
  };

  describe('accountingDocsOf', () => {
    it('asks nothing for no sales', async () => {
      expect((await accountingDocsOf([])).size).toBe(0);
      expect(vi.mocked(query)).not.toHaveBeenCalled();
    });

    it('reads the documents of all the sales in ONE query', async () => {
      vi.mocked(query).mockResolvedValueOnce([[{ id: 'd1', docType: 'INV', docNo: 'INV-1', salesRecordId: 'a' }]] as never);
      const docs = await accountingDocsOf(['a', 'b', 'c']);
      expect(vi.mocked(query)).toHaveBeenCalledTimes(1);
      const [sql, params] = vi.mocked(query).mock.calls[0];
      expect(String(sql)).toContain('FROM acc_documents');
      expect(String(sql)).toContain('salesRecordId IN (?, ?, ?)');
      expect(params).toEqual(['a', 'b', 'c']);
      expect(docs.get('a')).toEqual({ id: 'd1', docType: 'INV', docNo: 'INV-1' });
      expect(docs.has('b')).toBe(false);
    });

    it('prefers the invoice, then the credit note, then the first one found', async () => {
      vi.mocked(query).mockResolvedValueOnce([[
        { id: 'cn-a', docType: 'CN', docNo: 'CN-1', salesRecordId: 'a' },
        { id: 'inv-a', docType: 'INV', docNo: 'INV-1', salesRecordId: 'a' },
        { id: 'bn-b', docType: 'BN', docNo: 'BN-1', salesRecordId: 'b' },
        { id: 'cn-b', docType: 'CN', docNo: 'CN-2', salesRecordId: 'b' },
        { id: 'x-c', docType: 'BN', docNo: 'BN-9', salesRecordId: 'c' },
        { id: 'y-c', docType: 'SO', docNo: null, salesRecordId: 'c' },
      ]] as never);
      const docs = await accountingDocsOf(['a', 'b', 'c']);
      expect(docs.get('a')!.id).toBe('inv-a');
      expect(docs.get('b')!.id).toBe('cn-b');
      expect(docs.get('c')).toEqual({ id: 'x-c', docType: 'BN', docNo: 'BN-9' });
    });

    // Step 3.2a — a debit note's sale ranks like a credit note's: after the invoice, before any other document.
    it('ranks a debit note like a credit note — after the invoice, before a billing note or a PO', async () => {
      vi.mocked(query).mockResolvedValueOnce([[
        { id: 'bn-a', docType: 'BN', docNo: 'BN-1', salesRecordId: 'a' },
        { id: 'dn-a', docType: 'DN', docNo: 'DN-1', salesRecordId: 'a' },
        { id: 'dn-b', docType: 'DN', docNo: 'DN-2', salesRecordId: 'b' },
        { id: 'inv-b', docType: 'INV', docNo: 'INV-2', salesRecordId: 'b' },
        { id: 'dn-c', docType: 'DN', docNo: 'DN-3', salesRecordId: 'c' },
        { id: 'cn-c', docType: 'CN', docNo: 'CN-3', salesRecordId: 'c' },
        { id: 'cn-d', docType: 'CN', docNo: 'CN-4', salesRecordId: 'd' },
        { id: 'dn-d', docType: 'DN', docNo: 'DN-4', salesRecordId: 'd' },
      ]] as never);
      const docs = await accountingDocsOf(['a', 'b', 'c', 'd']);
      expect(docs.get('a')).toEqual({ id: 'dn-a', docType: 'DN', docNo: 'DN-1' });
      expect(docs.get('b')!.id).toBe('inv-b');
      // Equal rank: whichever came first is kept.
      expect(docs.get('c')!.id).toBe('dn-c');
      expect(docs.get('d')!.id).toBe('cn-d');
    });

    it('says null for a document with no number yet', async () => {
      vi.mocked(query).mockResolvedValueOnce([[{ id: 'd1', docType: 'INV', docNo: '', salesRecordId: 'a' }]] as never);
      expect((await accountingDocsOf(['a'])).get('a')!.docNo).toBeNull();
    });
  });

  describe('reading', () => {
    it('getSalesRecord carries the document the sale came from — or null', async () => {
      installDb();
      expect((await getSalesRecord('rec-inv'))!.accountingDoc).toEqual({ id: 'doc-1', docType: 'INV', docNo: 'INV-2026-0007' });
      installDb({ docs: [] });
      expect((await getSalesRecord('rec-inv'))!.accountingDoc).toBeNull();
    });

    it('listSalesRecords carries it on every sale, from one extra query', async () => {
      vi.mocked(query)
        .mockResolvedValueOnce([[{ id: 'rec-1' }, { id: 'rec-2' }]] as never) // sales
        .mockResolvedValueOnce([[]] as never) // lines
        .mockResolvedValueOnce([[{ id: 'd2', docType: 'CN', docNo: 'CN-1', salesRecordId: 'rec-2' }]] as never); // documents
      const rows = await listSalesRecords();
      expect(rows.map((r) => r.accountingDoc)).toEqual([null, { id: 'd2', docType: 'CN', docNo: 'CN-1' }]);
      expect(vi.mocked(query)).toHaveBeenCalledTimes(3);
      expect(vi.mocked(query).mock.calls[2][1]).toEqual(['rec-1', 'rec-2']);
    });
  });

  describe('delete', () => {
    it('refuses a sale an invoice made, and deletes nothing', async () => {
      installDb();
      await expect(deleteSalesRecord('rec-inv')).rejects.toMatchObject({
        status: 409,
        message: 'ยอดขายนี้มาจากใบแจ้งหนี้ INV-2026-0007 — ลบจาก Dashboard ไม่ได้ ถ้าต้องการยกเลิก ให้ยกเลิกใบแจ้งหนี้ที่ระบบบัญชี',
      });
      expect(vi.mocked(query).mock.calls.some((c) => String(c[0]).includes('DELETE FROM sales_records'))).toBe(false);
    });

    it('refuses a credit note\'s sale in its own words', async () => {
      installDb({ docs: [{ id: 'cn-1', docType: 'CN', docNo: 'CN-2026-0002', salesRecordId: 'rec-inv' }] });
      await expect(deleteSalesRecord('rec-inv')).rejects.toMatchObject({ status: 409, message: expect.stringContaining('ให้ยกเลิกใบลดหนี้ที่ระบบบัญชี') });
    });

    it('refuses a debit note\'s sale in its own words — cancel the debit note instead', async () => {
      installDb({ docs: [{ id: 'dn-1', docType: 'DN', docNo: 'DN2026110001', salesRecordId: 'rec-inv' }] });
      await expect(deleteSalesRecord('rec-inv')).rejects.toMatchObject({
        status: 409,
        message: 'ยอดขายนี้มาจากใบเพิ่มหนี้ DN2026110001 — ลบจาก Dashboard ไม่ได้ ถ้าต้องการยกเลิก ให้ยกเลิกใบเพิ่มหนี้ที่ระบบบัญชี',
      });
      expect(vi.mocked(query).mock.calls.some((c) => String(c[0]).includes('DELETE FROM sales_records'))).toBe(false);
    });

    it('still deletes a sale no document made', async () => {
      installDb({ docs: [] });
      expect(await deleteSalesRecord('rec-inv')).toBe(true);
      expect(vi.mocked(query).mock.calls.some((c) => String(c[0]).includes('DELETE FROM sales_records'))).toBe(true);
    });
  });

  describe('edit — what the document owns is refused, nothing written', () => {
    it.each([
      ['the total', { qty: 3, unitPrice: 40000, totalAmount: 120000 }, 'จำนวน / ยอดรวม'],
      ['the total alone', { totalAmount: 90000 }, 'ยอดรวม'],
      ['the customer', { customerId: 'c-2' }, 'ลูกค้า'],
      ['the date', { saleDate: '2026-08-23' }, 'วันที่ขาย'],
      ['the sale type', { saleType: 'service' }, 'ประเภทการขาย'],
      ['the salesperson, company, product and PO', { salespersonId: 'sp-2', companyId: 'co-2', productId: 'p-2', productName: 'Scale Z', poRef: 'PO-6' }, 'เซลล์ / บริษัท / สินค้าจากระบบ / ชื่อสินค้า / เลขที่ PO'],
      ['the category, unit price and quotation', { categoryId: 4, unitPrice: 41000, totalAmount: 80000, quotationId: 'q-2' }, 'หมวดหมู่สินค้า / ราคาต่อหน่วย / ใบเสนอราคา'],
    ])('refuses a change of %s', async (_what, body, fieldsInThai) => {
      installDb();
      await expect(updateSalesRecord('rec-inv', body)).rejects.toMatchObject({
        status: 409,
        message:
          `ยอดขายนี้มาจากใบแจ้งหนี้ INV-2026-0007 — แก้ ${fieldsInThai} จาก Dashboard ไม่ได้ ต้องแก้ที่ระบบบัญชี ` +
          '(ต้นทุน หมายเหตุ เลขใบส่งของ การรับประกัน และ Serial ยังแก้ที่นี่ได้)',
      });
      nothingWritten();
    });

    it('leaves the document number out of the message when it has none (no double space)', async () => {
      installDb({ docs: [{ ...INV_DOC, docNo: null }] });
      await expect(updateSalesRecord('rec-inv', { customerId: 'c-2' })).rejects.toMatchObject({
        message: expect.stringMatching(/^ยอดขายนี้มาจากใบแจ้งหนี้ — แก้ ลูกค้า จาก/),
      });
    });

    it('does not read an unchanged DECIMAL string as a change — a re-post of the record as it was loaded goes through', async () => {
      installDb();
      const loaded = (await getSalesRecord('rec-inv'))!;
      await expect(updateSalesRecord('rec-inv', { ...loaded })).resolves.toBeTruthy();
      expect(rowUpdate()).toBeDefined();
      // The money is what it was.
      expect(rowUpdate()![1]![6]).toBe(2); // qty
      expect(rowUpdate()![1]![7]).toBe(40000); // unitPrice
      expect(rowUpdate()![1]![8]).toBe(80000); // totalAmount
      expect(rowUpdate()![1]![11]).toBe('2026-08-22'); // saleDate
    });

    it('allows what the accounting module does not own: note, delivery note, quotation ref, warranty, cost', async () => {
      installDb();
      await updateSalesRecord('rec-inv', {
        note: 'ส่งของแล้ว', deliveryRef: 'DO-77', quotationRef: 'QT-5',
        warrantyStartDate: '2026-08-22', warrantyEndDate: '2027-08-21', costAmount: 55000,
        // re-posted exactly as stored
        customerId: 'c-1', totalAmount: '80000.00', saleDate: '2026-08-22',
      } as never);
      const params = rowUpdate()![1] as unknown[];
      expect(params[20]).toBe('ส่งของแล้ว'); // note
      expect(params[14]).toBe('DO-77'); // deliveryRef
      expect(params[12]).toBe('QT-5'); // quotationRef
      expect(params[17]).toBe('2026-08-22'); // warrantyStartDate
      expect(params[18]).toBe('2027-08-21'); // warrantyEndDate
      expect(params[9]).toBe(55000); // costAmount, as today
    });

    it('keeps the stored invoice and receipt numbers whatever the body says — they are the accounting module\'s', async () => {
      installDb();
      // A form opened before a payment was recorded re-posts a stale receipt number: neither a failure nor an overwrite.
      await updateSalesRecord('rec-inv', { invoiceRef: 'OLD-INV', receiptRef: '', note: 'x' });
      let params = rowUpdate()![1] as unknown[];
      expect(params[15]).toBe('INV-2026-0007');
      expect(params[16]).toBe('RC-1');

      conn.query.mockClear();
      await updateSalesRecord('rec-inv', { invoiceRef: '', receiptRef: 'RC-STALE' });
      params = rowUpdate()![1] as unknown[];
      expect(params[15]).toBe('INV-2026-0007');
      expect(params[16]).toBe('RC-1');
    });

    it('a credit note\'s negative sale is still refused first, with its own message', async () => {
      installDb({ sale: { ...LINKED, totalAmount: '-1000.00' }, docs: [{ id: 'cn-1', docType: 'CN', docNo: 'CN-1', salesRecordId: 'rec-inv' }] });
      await expect(updateSalesRecord('rec-inv', { note: 'x' })).rejects.toMatchObject({
        status: 409,
        message: 'รายการนี้มาจากใบลดหนี้ — แก้ไขหรือยกเลิกที่ระบบบัญชี (ใบลดหนี้) แทน',
      });
    });

    // Step 3.2a — a debit note's sale is POSITIVE: not a credit note's reduction, so the cost and the note stay editable
    // from the dashboard like an invoice's; its amounts are the debit note's and are refused like an invoice's.
    describe('a debit note\'s sale', () => {
      const DN_SALE = { ...LINKED, id: 'rec-dn', qty: 0, unitPrice: '1000.00', totalAmount: '1000.00', costAmount: '0.00', invoiceRef: 'DN2026110001', receiptRef: '' };
      const DN_DOC = { id: 'dn-1', docType: 'DN', docNo: 'DN2026110001', salesRecordId: 'rec-dn' };

      it('is not refused as a credit note — its cost and note are written', async () => {
        installDb({ sale: DN_SALE, docs: [DN_DOC] });
        await expect(updateSalesRecord('rec-dn', { note: 'ต้นทุนเพิ่ม', costAmount: 300 })).resolves.toBeTruthy();
        const params = rowUpdate()![1] as unknown[];
        expect(params[20]).toBe('ต้นทุนเพิ่ม'); // note
        expect(params[9]).toBe(300); // costAmount
        expect(params[8]).toBe(1000); // totalAmount untouched
        expect(params[15]).toBe('DN2026110001'); // the debit note's number kept
      });

      it('its amounts belong to the debit note: a change of the total names it', async () => {
        installDb({ sale: DN_SALE, docs: [DN_DOC] });
        await expect(updateSalesRecord('rec-dn', { totalAmount: 2000 })).rejects.toMatchObject({
          status: 409,
          message: expect.stringContaining('ยอดขายนี้มาจากใบเพิ่มหนี้ DN2026110001 — แก้ ยอดรวม จาก Dashboard ไม่ได้'),
        });
        nothingWritten();
      });

      // The sale's quantity is 0 when the debit note added value, not units. cleanInput lifts a quantity to 1, which
      // used to be WRITTEN back — to the sale and to its line — by a save of only a note or a cost.
      const lineUpdate = () => conn.query.mock.calls.find((c) => String(c[0]).includes('UPDATE sales_record_items'));
      const lineInsert = () => conn.query.mock.calls.find((c) => String(c[0]).includes('INSERT INTO sales_record_items'));

      it('keeps its quantity 0 on the sale and on its single line when only a note and a cost are saved', async () => {
        installDb({ sale: DN_SALE, docs: [DN_DOC] });
        await updateSalesRecord('rec-dn', { note: 'ต้นทุนเพิ่ม', costAmount: 300 });
        expect((rowUpdate()![1] as unknown[])[6]).toBe(0); // qty of the sale
        // [productId, productName, categoryId, qty, unitPrice, totalAmount, id]
        expect(lineUpdate()![1]).toEqual(['p-1', 'Scale A', 1, 0, 1000, 1000, 'sri-1']);
      });

      it('keeps quantity 0 when an old tab posts quantity 1 for it', async () => {
        installDb({ sale: DN_SALE, docs: [DN_DOC] });
        await expect(updateSalesRecord('rec-dn', { qty: 1, note: 'x' })).resolves.toBeTruthy();
        expect((rowUpdate()![1] as unknown[])[6]).toBe(0);
        expect((lineUpdate()![1] as unknown[])[3]).toBe(0);
      });

      it('still refuses a real change of the quantity (2), and writes nothing', async () => {
        installDb({ sale: DN_SALE, docs: [DN_DOC] });
        await expect(updateSalesRecord('rec-dn', { qty: 2 })).rejects.toMatchObject({
          status: 409,
          message: expect.stringContaining('แก้ จำนวน จาก Dashboard ไม่ได้'),
        });
        nothingWritten();
      });

      it('keeps a quantity above 0 as stored', async () => {
        installDb({ sale: { ...DN_SALE, qty: 3 }, docs: [DN_DOC] });
        await updateSalesRecord('rec-dn', { note: 'x' });
        expect((rowUpdate()![1] as unknown[])[6]).toBe(3);
        expect((lineUpdate()![1] as unknown[])[3]).toBe(3);
      });

      it('keeps quantity 0 on the line a sale gets when it has none', async () => {
        installDb({ sale: DN_SALE, docs: [DN_DOC] });
        conn.query.mockImplementation(async (sql: string) => {
          const text = String(sql);
          if (text.includes('SELECT id FROM sales_record_items')) return [[]];
          if (text.includes('AS other')) return [[{ other: 0 }]];
          return [[]];
        });
        await updateSalesRecord('rec-dn', { note: 'x' });
        expect(lineUpdate()).toBeUndefined();
        // [id, salesRecordId, productId, productName, categoryId, qty, unitPrice, totalAmount, lineCost, createdAt]
        expect((lineInsert()![1] as unknown[])[5]).toBe(0);
        expect((rowUpdate()![1] as unknown[])[6]).toBe(0);
      });

      it('a multi-line debit note whose lines all have quantity 0 stays at 0 — it is not lifted to 1', async () => {
        installDb({ sale: DN_SALE, docs: [DN_DOC] });
        conn.query.mockImplementation(async (sql: string) => {
          const text = String(sql);
          if (text.includes('SELECT id FROM sales_record_items')) return [[{ id: 'sri-1' }, { id: 'sri-2' }]];
          if (text.includes('COUNT(*) AS lineCount')) return [[{ lineCount: 2, totalAmount: '1000.00', qty: '0' }]];
          if (text.includes('AS total')) return [[{ total: 0 }]];
          return [[]];
        });
        await expect(updateSalesRecord('rec-dn', { note: 'x', costAmount: 300 })).resolves.toBeTruthy();
        // Not refused as a change of the quantity, the row keeps 0 ...
        expect((rowUpdate()![1] as unknown[])[6]).toBe(0);
        // ... and the totals re-derived from the lines say 0, not 1.
        const recalc = conn.query.mock.calls.find((c) => String(c[0]).includes('UPDATE sales_records SET totalAmount = ?, qty = ?, costAmount = ?'));
        expect(recalc![1]).toEqual([1000, 0, 0, 'rec-dn']);
        expect(lineUpdate()).toBeUndefined();
      });
    });

    it('an invoice\'s sale keeps its quantity on the row and on its line, as before', async () => {
      installDb();
      await updateSalesRecord('rec-inv', { note: 'x' });
      expect((rowUpdate()![1] as unknown[])[6]).toBe(2);
      const line = conn.query.mock.calls.find((c) => String(c[0]).includes('UPDATE sales_record_items'));
      expect(line![1]).toEqual(['p-1', 'Scale A', 1, 2, 40000, 80000, 'sri-1']);
    });

    it('a hand-typed sale still writes a quantity of at least 1', async () => {
      installDb({ docs: [] });
      await updateSalesRecord('rec-inv', { qty: 0, totalAmount: 90000 });
      expect((rowUpdate()![1] as unknown[])[6]).toBe(1);
      const line = conn.query.mock.calls.find((c) => String(c[0]).includes('UPDATE sales_record_items'));
      expect((line![1] as unknown[])[3]).toBe(1);
    });

    it('leaves a sale no document made exactly as it was: every field editable, the body\'s invoice number written', async () => {
      installDb({ docs: [] });
      await updateSalesRecord('rec-inv', { customerId: 'c-2', totalAmount: 90000, invoiceRef: 'MY-INV', receiptRef: 'MY-RC' });
      const params = rowUpdate()![1] as unknown[];
      expect(params[1]).toBe('c-2');
      expect(params[8]).toBe(90000);
      expect(params[15]).toBe('MY-INV');
      expect(params[16]).toBe('MY-RC');
    });
  });
});
