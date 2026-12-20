// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const CREDIT_NOTE_REFUSAL = 'รายการนี้มาจากใบลดหนี้ — แก้ไขหรือยกเลิกที่ระบบบัญชี (ใบลดหนี้) แทน';

vi.mock('@/app/lib/salesDashboardStore', async () => {
  const { isCreditNoteSale } = await import('@/app/lib/saleAccountingLock');
  const { ApiError } = await import('@/app/lib/apiHelpers');
  // The real one takes no argument and carries a fixed Thai message.
  class ProductCostNotAttributableError extends Error {
    constructor() {
      super('ใส่ต้นทุนที่แต่ละสินค้า');
    }
  }
  return {
    getSalesRecord: vi.fn(),
    getCostItems: vi.fn(),
    addCostItem: vi.fn(),
    updateCostItem: vi.fn(),
    deleteCostItem: vi.fn(),
    syncCostItems: vi.fn(),
    ProductCostNotAttributableError,
    // The same decision as the store's own helper (its own test is in salesDashboardStore.test.ts).
    refuseCreditNoteSale: vi.fn((record: Parameters<typeof isCreditNoteSale>[0]) => {
      if (isCreditNoteSale(record)) throw new ApiError(409, 'รายการนี้มาจากใบลดหนี้ — แก้ไขหรือยกเลิกที่ระบบบัญชี (ใบลดหนี้) แทน');
    }),
  };
});
import {
  getSalesRecord,
  getCostItems,
  addCostItem,
  updateCostItem,
  deleteCostItem,
  syncCostItems,
  refuseCreditNoteSale,
  ProductCostNotAttributableError,
} from '@/app/lib/salesDashboardStore';

vi.mock('@/app/lib/session', () => ({ getSession: vi.fn() }));
import { getSession } from '@/app/lib/session';

const admin = { userId: '1', username: 'admin', expiresAt: new Date() } as any;
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const costCtx = (id: string, costId: string) => ({ params: Promise.resolve({ id, costId }) });

const req = (url: string, method: string, body?: any) =>
  new NextRequest(url, {
    method,
    headers: { origin: 'http://localhost:3000', host: 'localhost:3000' },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

import { GET, POST } from '@/app/api/admin/sales/[id]/costs/route';
import { PUT, DELETE } from '@/app/api/admin/sales/[id]/costs/[costId]/route';
import { PUT as SYNC } from '@/app/api/admin/sales/[id]/costs/sync/route';

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getSession).mockResolvedValue(admin);
  vi.mocked(getSalesRecord).mockResolvedValue({ id: 'sale-1', costAmount: 100 } as any);
});

describe('POST /api/admin/sales/[id]/costs', () => {
  it('rejects anonymous callers with 401', async () => {
    vi.mocked(getSession).mockResolvedValue(null);
    const res = await POST(req('http://localhost:3000/api/admin/sales/sale-1/costs', 'POST', { amount: 100 }), ctx('sale-1'));
    expect(res.status).toBe(401);
  });

  it('rejects a zero/negative amount', async () => {
    const res = await POST(req('http://localhost:3000/api/admin/sales/sale-1/costs', 'POST', { amount: -1 }), ctx('sale-1'));
    expect(res.status).toBe(400);
    expect(addCostItem).not.toHaveBeenCalled();
  });

  it('rejects a non-numeric amount instead of silently treating it as 0', async () => {
    const res = await POST(req('http://localhost:3000/api/admin/sales/sale-1/costs', 'POST', { amount: 'abc' }), ctx('sale-1'));
    expect(res.status).toBe(400);
    expect(addCostItem).not.toHaveBeenCalled();
  });

  it('adds a cost item with a valid amount', async () => {
    vi.mocked(addCostItem).mockResolvedValue({ id: 'ci-1', amount: 100 } as any);
    const res = await POST(req('http://localhost:3000/api/admin/sales/sale-1/costs', 'POST', { amount: 100 }), ctx('sale-1'));
    expect(res.status).toBe(200);
    expect(addCostItem).toHaveBeenCalledWith('sale-1', { amount: 100 });
  });

  // 0.004 was "more than 0" and then a ฿0.00 cost row in DECIMAL(12,2).
  it('refuses an amount that is ฿0.00 once rounded, and stores the rounded amount', async () => {
    const tiny = await POST(req('http://localhost:3000/api/admin/sales/sale-1/costs', 'POST', { amount: 0.004 }), ctx('sale-1'));
    expect(tiny.status).toBe(400);
    expect(addCostItem).not.toHaveBeenCalled();

    vi.mocked(addCostItem).mockResolvedValue({ id: 'ci-1' } as never);
    await POST(req('http://localhost:3000/api/admin/sales/sale-1/costs', 'POST', { label: 'ค่ารถ', amount: 350.555 }), ctx('sale-1'));
    expect(addCostItem).toHaveBeenCalledWith('sale-1', { label: 'ค่ารถ', amount: 350.56 });
  });

  it('404s when the sale does not exist', async () => {
    vi.mocked(getSalesRecord).mockResolvedValue(null);
    const res = await POST(req('http://localhost:3000/api/admin/sales/missing/costs', 'POST', { amount: 100 }), ctx('missing'));
    expect(res.status).toBe(404);
  });
});

describe('PUT /api/admin/sales/[id]/costs/[costId]', () => {
  it('rejects a zero/negative amount', async () => {
    const res = await PUT(
      req('http://localhost:3000/api/admin/sales/sale-1/costs/ci-1', 'PUT', { amount: -5 }),
      costCtx('sale-1', 'ci-1')
    );
    expect(res.status).toBe(400);
    expect(updateCostItem).not.toHaveBeenCalled();
  });

  it('rejects a non-numeric amount instead of silently zeroing it', async () => {
    const res = await PUT(
      req('http://localhost:3000/api/admin/sales/sale-1/costs/ci-1', 'PUT', { amount: 'abc' }),
      costCtx('sale-1', 'ci-1')
    );
    expect(res.status).toBe(400);
    expect(updateCostItem).not.toHaveBeenCalled();
  });

  it('allows updating fields other than amount without requiring it', async () => {
    vi.mocked(updateCostItem).mockResolvedValue({ id: 'ci-1', label: 'ใหม่' } as any);
    const res = await PUT(
      req('http://localhost:3000/api/admin/sales/sale-1/costs/ci-1', 'PUT', { label: 'ใหม่' }),
      costCtx('sale-1', 'ci-1')
    );
    expect(res.status).toBe(200);
    expect(updateCostItem).toHaveBeenCalledWith('sale-1', 'ci-1', { label: 'ใหม่' });
  });

  it('updates with a valid amount', async () => {
    vi.mocked(updateCostItem).mockResolvedValue({ id: 'ci-1', amount: 200 } as any);
    const res = await PUT(
      req('http://localhost:3000/api/admin/sales/sale-1/costs/ci-1', 'PUT', { amount: 200 }),
      costCtx('sale-1', 'ci-1')
    );
    expect(res.status).toBe(200);
  });

  it('refuses an amount that is ฿0.00 once rounded, and stores the rounded amount', async () => {
    const tiny = await PUT(
      req('http://localhost:3000/api/admin/sales/sale-1/costs/ci-1', 'PUT', { amount: '0.001' }),
      costCtx('sale-1', 'ci-1')
    );
    expect(tiny.status).toBe(400);
    expect(updateCostItem).not.toHaveBeenCalled();

    vi.mocked(updateCostItem).mockResolvedValue({ id: 'ci-1' } as never);
    await PUT(req('http://localhost:3000/api/admin/sales/sale-1/costs/ci-1', 'PUT', { amount: 1.005 }), costCtx('sale-1', 'ci-1'));
    expect(updateCostItem).toHaveBeenCalledWith('sale-1', 'ci-1', { amount: 1.01 });
  });

  it('404s when the cost item does not exist', async () => {
    vi.mocked(updateCostItem).mockResolvedValue(null);
    const res = await PUT(
      req('http://localhost:3000/api/admin/sales/sale-1/costs/missing', 'PUT', { amount: 10 }),
      costCtx('sale-1', 'missing')
    );
    expect(res.status).toBe(404);
  });
});

describe('DELETE /api/admin/sales/[id]/costs/[costId]', () => {
  it('deletes a cost item — of the sale the URL names', async () => {
    vi.mocked(deleteCostItem).mockResolvedValue(true);
    const res = await DELETE(
      req('http://localhost:3000/api/admin/sales/sale-1/costs/ci-1', 'DELETE'),
      costCtx('sale-1', 'ci-1')
    );
    expect(res.status).toBe(200);
    expect(deleteCostItem).toHaveBeenCalledWith('sale-1', 'ci-1');
  });

  it('404s when nothing was deleted', async () => {
    vi.mocked(deleteCostItem).mockResolvedValue(false);
    const res = await DELETE(
      req('http://localhost:3000/api/admin/sales/sale-1/costs/missing', 'DELETE'),
      costCtx('sale-1', 'missing')
    );
    expect(res.status).toBe(404);
  });
});

// A credit note's sale is the credit note's (updateSalesRecord refuses its edit form too): none of the four
// cost writes may touch it. Reading its costs stays open, and a debit note's and an invoice's costs stay editable.
describe('a credit note\'s sale — its costs are not written', () => {
  const CREDIT_SALE = { id: 'sale-cn', totalAmount: '-500.00', costAmount: 0, accountingDoc: { id: 'cn-1', docType: 'CN', docNo: 'CN-1' } };
  const DEBIT_SALE = { id: 'sale-dn', totalAmount: '1000.00', costAmount: 0, accountingDoc: { id: 'dn-1', docType: 'DN', docNo: 'DN-1' } };
  const INVOICE_SALE = { id: 'sale-inv', totalAmount: '80000.00', costAmount: 0, accountingDoc: { id: 'inv-1', docType: 'INV', docNo: 'INV-1' } };

  const writes = () => [addCostItem, updateCostItem, deleteCostItem, syncCostItems];

  beforeEach(() => {
    vi.mocked(getSalesRecord).mockResolvedValue(CREDIT_SALE as never);
  });

  it('POST answers 409 in the credit note\'s words and adds nothing', async () => {
    const res = await POST(req('http://localhost:3000/api/admin/sales/sale-cn/costs', 'POST', { amount: 100 }), ctx('sale-cn'));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe(CREDIT_NOTE_REFUSAL);
    expect(refuseCreditNoteSale).toHaveBeenCalledWith(CREDIT_SALE);
    for (const write of writes()) expect(write).not.toHaveBeenCalled();
  });

  it('PUT (one cost item) answers 409 and changes nothing', async () => {
    const res = await PUT(req('http://localhost:3000/api/admin/sales/sale-cn/costs/ci-1', 'PUT', { amount: 200 }), costCtx('sale-cn', 'ci-1'));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe(CREDIT_NOTE_REFUSAL);
    for (const write of writes()) expect(write).not.toHaveBeenCalled();
  });

  it('DELETE answers 409 and deletes nothing', async () => {
    const res = await DELETE(req('http://localhost:3000/api/admin/sales/sale-cn/costs/ci-1', 'DELETE'), costCtx('sale-cn', 'ci-1'));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe(CREDIT_NOTE_REFUSAL);
    for (const write of writes()) expect(write).not.toHaveBeenCalled();
  });

  it('PUT costs/sync answers 409 and syncs nothing', async () => {
    const res = await SYNC(req('http://localhost:3000/api/admin/sales/sale-cn/costs/sync', 'PUT', [{ costType: 'transport', amount: 100 }]), ctx('sale-cn'));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe(CREDIT_NOTE_REFUSAL);
    for (const write of writes()) expect(write).not.toHaveBeenCalled();
  });

  it('refuses a sale with a negative total even when no credit note is linked', async () => {
    vi.mocked(getSalesRecord).mockResolvedValue({ id: 'sale-x', totalAmount: -1, costAmount: 0 } as never);
    const res = await POST(req('http://localhost:3000/api/admin/sales/sale-x/costs', 'POST', { amount: 100 }), ctx('sale-x'));
    expect(res.status).toBe(409);
    expect(addCostItem).not.toHaveBeenCalled();
  });

  it('a missing sale is still 404 — before the credit note check — on every write', async () => {
    vi.mocked(getSalesRecord).mockResolvedValue(null);
    const gone = [
      await POST(req('http://localhost:3000/api/admin/sales/missing/costs', 'POST', { amount: 100 }), ctx('missing')),
      await PUT(req('http://localhost:3000/api/admin/sales/missing/costs/ci-1', 'PUT', { amount: 100 }), costCtx('missing', 'ci-1')),
      await DELETE(req('http://localhost:3000/api/admin/sales/missing/costs/ci-1', 'DELETE'), costCtx('missing', 'ci-1')),
      await SYNC(req('http://localhost:3000/api/admin/sales/missing/costs/sync', 'PUT', []), ctx('missing')),
    ];
    expect(gone.map((r) => r.status)).toEqual([404, 404, 404, 404]);
    expect(refuseCreditNoteSale).not.toHaveBeenCalled();
    for (const write of writes()) expect(write).not.toHaveBeenCalled();
  });

  it('GET still lists the costs of a credit note\'s sale', async () => {
    vi.mocked(getCostItems).mockResolvedValue([{ id: 'ci-1', amount: 50 }] as never);
    const res = await GET(req('http://localhost:3000/api/admin/sales/sale-cn/costs', 'GET'), ctx('sale-cn'));
    expect(res.status).toBe(200);
    expect(refuseCreditNoteSale).not.toHaveBeenCalled();
    expect((await res.json()).items).toEqual([{ id: 'ci-1', amount: 50 }]);
  });

  it.each([
    ['a debit note\'s', DEBIT_SALE],
    ['an invoice\'s', INVOICE_SALE],
  ])('%s sale\'s costs are still saved, on all four writes', async (_what, sale) => {
    vi.mocked(getSalesRecord).mockResolvedValue(sale as never);
    vi.mocked(addCostItem).mockResolvedValue({ id: 'ci-new' } as never);
    vi.mocked(updateCostItem).mockResolvedValue({ id: 'ci-1' } as never);
    vi.mocked(deleteCostItem).mockResolvedValue(true);
    vi.mocked(syncCostItems).mockResolvedValue([] as never);

    const sid = sale.id;
    const statuses = [
      (await POST(req(`http://localhost:3000/api/admin/sales/${sid}/costs`, 'POST', { amount: 100 }), ctx(sid))).status,
      (await PUT(req(`http://localhost:3000/api/admin/sales/${sid}/costs/ci-1`, 'PUT', { amount: 200 }), costCtx(sid, 'ci-1'))).status,
      (await DELETE(req(`http://localhost:3000/api/admin/sales/${sid}/costs/ci-1`, 'DELETE'), costCtx(sid, 'ci-1'))).status,
      (await SYNC(req(`http://localhost:3000/api/admin/sales/${sid}/costs/sync`, 'PUT', [{ costType: 'transport', amount: 100 }]), ctx(sid))).status,
    ];
    expect(statuses).toEqual([200, 200, 200, 200]);
    expect(addCostItem).toHaveBeenCalledWith(sid, { amount: 100 });
    expect(updateCostItem).toHaveBeenCalledWith(sid, 'ci-1', { amount: 200 });
    expect(deleteCostItem).toHaveBeenCalledWith(sid, 'ci-1');
    expect(syncCostItems).toHaveBeenCalledWith(sid, [{ costType: 'transport', amount: 100 }]);
  });
});

describe('PUT /api/admin/sales/[id]/costs/sync', () => {
  const url = 'http://localhost:3000/api/admin/sales/sale-1/costs/sync';

  it('rejects anonymous callers with 401', async () => {
    vi.mocked(getSession).mockResolvedValue(null);
    const res = await SYNC(req(url, 'PUT', []), ctx('sale-1'));
    expect(res.status).toBe(401);
    expect(syncCostItems).not.toHaveBeenCalled();
  });

  it('404s when the sale does not exist, instead of answering success with an empty list', async () => {
    vi.mocked(getSalesRecord).mockResolvedValue(null);
    const res = await SYNC(req(url, 'PUT', [{ costType: 'transport', amount: 100 }]), ctx('sale-1'));
    expect(res.status).toBe(404);
    expect((await res.json()).error).toBe('ไม่พบรายการขาย');
    expect(syncCostItems).not.toHaveBeenCalled();
  });

  it('keeps the 400 for a body that is not an array', async () => {
    const res = await SYNC(req(url, 'PUT', { amount: 100 }), ctx('sale-1'));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('รูปแบบข้อมูลไม่ถูกต้อง');
    expect(syncCostItems).not.toHaveBeenCalled();
  });

  it('syncs the sheet of an existing sale and answers the items written', async () => {
    vi.mocked(syncCostItems).mockResolvedValue([{ id: 'ci-1', amount: 100 }] as never);
    const res = await SYNC(req(url, 'PUT', [{ costType: 'transport', amount: 100 }]), ctx('sale-1'));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, items: [{ id: 'ci-1', amount: 100 }] });
    expect(syncCostItems).toHaveBeenCalledWith('sale-1', [{ costType: 'transport', amount: 100 }]);
  });

  it('answers 400 with the store\'s words when a bill-level product cost cannot be attributed', async () => {
    vi.mocked(syncCostItems).mockRejectedValue(new ProductCostNotAttributableError());
    const res = await SYNC(req(url, 'PUT', [{ costType: 'product_cost', amount: 100 }]), ctx('sale-1'));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('ใส่ต้นทุนที่แต่ละสินค้า');
  });
});
