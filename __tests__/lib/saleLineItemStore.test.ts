// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/app/lib/db', () => ({ query: vi.fn() }));
import { query } from '@/app/lib/db';
import { listLineItemsForSale, replaceLineItemsForSale } from '@/app/lib/saleLineItemStore';

beforeEach(() => {
  vi.clearAllMocks();
});

/** A stored line as mysql2 returns it: DECIMALs are strings. */
function row(over: Record<string, unknown> = {}) {
  return {
    id: 'li-1',
    salesRecordId: 'sale-1',
    productId: 'p-1',
    productName: 'Scale A',
    categoryId: 1,
    qty: 1,
    unitPrice: '500.00',
    totalAmount: '500.00',
    costAmount: '0.00',
    quotationItemId: null,
    sortOrder: 0,
    createdAt: '2026-08-22T00:00:00.000Z',
    ...over,
  };
}

async function readOne(over: Record<string, unknown>) {
  vi.mocked(query).mockResolvedValueOnce([[row(over)]] as never);
  const [item] = await listLineItemsForSale('sale-1');
  return item;
}

// A credit note's and a debit note's lines carry values no hand-typed line may
// hold (qty 0 or below, a negative amount). Reading must show what is stored.
describe('listLineItemsForSale — a line reads back as it was stored', () => {
  it('keeps a credit note\'s price cut: qty 0 and a negative amount', async () => {
    const item = await readOne({ qty: 0, unitPrice: '-500.00', totalAmount: '-500.00' });
    expect(item.qty).toBe(0);
    expect(item.unitPrice).toBe(-500);
    expect(item.totalAmount).toBe(-500);
  });

  it('keeps a credit note\'s returned goods: a negative qty and a negative total', async () => {
    const item = await readOne({ qty: -2, unitPrice: '300.00', totalAmount: '-600.00' });
    expect(item.qty).toBe(-2);
    expect(item.unitPrice).toBe(300);
    expect(item.totalAmount).toBe(-600);
  });

  it('keeps a debit note\'s value added: qty 0 and a positive amount', async () => {
    const item = await readOne({ qty: 0, unitPrice: '400.00', totalAmount: '400.00' });
    expect(item.qty).toBe(0);
    expect(item.unitPrice).toBe(400);
    expect(item.totalAmount).toBe(400);
  });

  it('leaves an ordinary line as it was', async () => {
    const item = await readOne({ qty: 2, unitPrice: '40000.00', totalAmount: '80000.00', costAmount: '55000.50' });
    expect(item).toMatchObject({
      id: 'li-1',
      salesRecordId: 'sale-1',
      productId: 'p-1',
      productName: 'Scale A',
      categoryId: 1,
      qty: 2,
      unitPrice: 40000,
      totalAmount: 80000,
      costAmount: 55000.5,
      quotationItemId: null,
      sortOrder: 0,
    });
  });

  it('reads a free line (฿0) as ฿0, not as anything else', async () => {
    const item = await readOne({ qty: 1, unitPrice: '5000.00', totalAmount: '0.00' });
    expect(item.totalAmount).toBe(0);
  });

  it('reads a missing value as qty 1 and money 0, as before', async () => {
    const item = await readOne({ qty: null, unitPrice: null, totalAmount: null, costAmount: null });
    expect(item.qty).toBe(1);
    expect(item.unitPrice).toBe(0);
    expect(item.totalAmount).toBe(0);
    expect(item.costAmount).toBe(0);
  });

  it('reads an unparseable or blank value as qty 1 and money 0', async () => {
    const item = await readOne({ qty: 'abc', unitPrice: 'n/a', totalAmount: '', costAmount: undefined });
    expect(item.qty).toBe(1);
    expect(item.unitPrice).toBe(0);
    expect(item.totalAmount).toBe(0);
    expect(item.costAmount).toBe(0);

    const blankQty = await readOne({ qty: '' });
    expect(blankQty.qty).toBe(1);
  });

  it('returns nothing for a sale with no id, and asks nothing', async () => {
    expect(await listLineItemsForSale('')).toEqual([]);
    expect(query).not.toHaveBeenCalled();
  });
});

// The WRITE side keeps its clamps: only a note's own writer (salesDashboardStore)
// may put a zero or a negative into a sale's lines.
describe('replaceLineItemsForSale — a write still clamps', () => {
  it('writes qty at least 1 and money at least 0', async () => {
    const conn = { query: vi.fn().mockResolvedValue([{}, []]) };
    await replaceLineItemsForSale(conn, 'sale-1', [
      { productId: 'p-1', productName: 'Scale A', qty: 0, unitPrice: -500, totalAmount: -500, costAmount: -10 },
      { productId: 'p-2', productName: 'Scale B', qty: -2, unitPrice: 300, totalAmount: -600 },
    ]);
    const inserts = conn.query.mock.calls.filter((c) => String(c[0]).includes('INSERT INTO sales_record_items'));
    expect(inserts).toHaveLength(2);
    // [id, salesRecordId, productId, productName, categoryId, qty, unitPrice, totalAmount, costAmount, ...]
    const values = inserts.map((c) => c[1] as unknown[]);
    expect(values.map((v) => [v[5], v[6], v[7], v[8]])).toEqual([
      [1, 0, 0, 0],
      [1, 300, 0, 0],
    ]);
  });
});
