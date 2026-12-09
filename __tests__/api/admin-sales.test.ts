// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

// The store is stubbed, EXCEPT for its refusal classes: the route matches them
// with `instanceof`, and a hand-rolled copy here could drift from the real
// message the admin is shown without a single test noticing.
vi.mock('@/app/lib/salesDashboardStore', async () => {
  const actual = await vi.importActual<typeof import('@/app/lib/salesDashboardStore')>(
    '@/app/lib/salesDashboardStore'
  );
  return {
    listSalesRecords: vi.fn(),
    countSalesRecords: vi.fn(),
    SALES_LIST_LIMIT: 1000,
    addSalesRecord: vi.fn(),
    createSaleWithLineItems: vi.fn(),
    getSalesRecord: vi.fn(),
    updateSalesRecord: vi.fn(),
    deleteSalesRecord: vi.fn(),
    accountingDocsOf: vi.fn(),
    SaleScalarsNotAttributableError: actual.SaleScalarsNotAttributableError,
    // REAL, not a stub. The route asks it whether a payload is an equipment
    // sale, and the whole point of sharing it with the store is that both
    // sides answer identically — a mock here could agree with the route
    // while production disagreed.
    normalizeSaleType: actual.normalizeSaleType,
  };
});
import {
  listSalesRecords,
  countSalesRecords,
  createSaleWithLineItems,
  getSalesRecord,
  updateSalesRecord,
  deleteSalesRecord,
  accountingDocsOf,
  SaleScalarsNotAttributableError,
} from '@/app/lib/salesDashboardStore';
import { ApiError } from '@/app/lib/apiHelpers';

// With the accounting module ON a sale is made by issuing an invoice, so the
// hand-typed POST is refused. Every create test below runs with it OFF (the
// live site before go-live); the one that pins the refusal turns it on.
vi.mock('@/app/lib/accounting/flags', () => ({ isAccountingEnabled: vi.fn(() => false) }));
import { isAccountingEnabled } from '@/app/lib/accounting/flags';

// The [id] route touches equipment sync/cleanup; stubbed so no DB work leaks
// out of these route tests.
vi.mock('@/app/lib/crmStore', () => ({
  syncEquipmentRowsForSalesRecord: vi.fn(),
  cleanupEquipmentsForSalesRecord: vi.fn(),
}));
import {
  syncEquipmentRowsForSalesRecord,
  cleanupEquipmentsForSalesRecord,
} from '@/app/lib/crmStore';

// POST re-reads the machines it just wrote through `query` to build its
// `createdEquipments` response field.
vi.mock('@/app/lib/db', () => ({ query: vi.fn(), withTransaction: vi.fn() }));
import { query } from '@/app/lib/db';

vi.mock('@/app/lib/session', () => ({ getSession: vi.fn() }));
import { getSession } from '@/app/lib/session';

const admin = { userId: '1', username: 'admin', expiresAt: new Date() } as any;

/** Every rejection this API emits must be readable by a Thai-speaking admin. */
const THAI = /[฀-๿]/;

import { GET as listSales, POST as createSale } from '@/app/api/admin/sales/route';
import {
  GET as getSale,
  PUT as updateSale,
  DELETE as deleteSale,
} from '@/app/api/admin/sales/[id]/route';

const postSale = (body: unknown) =>
  createSale(
    new NextRequest('http://localhost:3000/api/admin/sales', {
      method: 'POST',
      body: JSON.stringify(body),
    })
  );

/** Rejects with 400 + a Thai message, and writes nothing. */
async function expectRejected(body: unknown) {
  const res = await postSale(body);
  expect(res.status).toBe(400);
  const json = await res.json();
  expect(json.error).toMatch(THAI);
  expect(createSaleWithLineItems).not.toHaveBeenCalled();
  return json.error as string;
}

describe('Admin Sales API', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getSession).mockResolvedValue(null);
    vi.mocked(query).mockResolvedValue([[]] as any);
    vi.mocked(createSaleWithLineItems).mockResolvedValue({ id: 'rec-1' } as any);
    vi.mocked(isAccountingEnabled).mockReturnValue(false);
    vi.mocked(accountingDocsOf).mockResolvedValue(new Map());
  });

  describe('GET /api/admin/sales', () => {
    it('returns 401 if unauthenticated', async () => {
      const res = await listSales(new NextRequest('http://localhost:3000/api/admin/sales'));
      expect(res.status).toBe(401);
    });

    it('returns list of sales records for authenticated user', async () => {
      vi.mocked(getSession).mockResolvedValue(admin);
      const records = [{ id: '1', totalAmount: 5000 }];
      vi.mocked(listSalesRecords).mockResolvedValue(records as any);

      const res = await listSales(new NextRequest('http://localhost:3000/api/admin/sales'));
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual(records);
      // Not cut: the total is what came, and nothing is counted.
      expect(res.headers.get('X-Total-Count')).toBe('1');
      expect(countSalesRecords).not.toHaveBeenCalled();
    });

    it('says how many sales there really are when the list was cut at its limit', async () => {
      vi.mocked(getSession).mockResolvedValue(admin);
      vi.mocked(listSalesRecords).mockResolvedValue(Array.from({ length: 1000 }, (_, i) => ({ id: String(i) })) as never);
      vi.mocked(countSalesRecords).mockResolvedValue(1500);

      const res = await listSales(new NextRequest('http://localhost:3000/api/admin/sales?salespersonId=sp-1'));
      expect(res.headers.get('X-Total-Count')).toBe('1500');
      expect(countSalesRecords).toHaveBeenCalledWith(expect.objectContaining({ salespersonId: 'sp-1' }));
      expect((await res.json()).length).toBe(1000);
    });
  });

  describe('POST /api/admin/sales — auth', () => {
    it('returns 401 if unauthenticated', async () => {
      const res = await postSale({});
      expect(res.status).toBe(401);
      expect(createSaleWithLineItems).not.toHaveBeenCalled();
    });
  });

  describe('POST /api/admin/sales — the accounting module is on', () => {
    const body = { saleDate: '2026-08-22', productName: 'Scale A', qty: 1, unitPrice: 1000 };

    it('refuses a hand-typed sale with 409 — a sale is made by issuing an invoice', async () => {
      vi.mocked(getSession).mockResolvedValue(admin);
      vi.mocked(isAccountingEnabled).mockReturnValue(true);
      const res = await postSale(body);
      expect(res.status).toBe(409);
      expect((await res.json()).error).toBe('บันทึกยอดขายได้จากการออกใบแจ้งหนี้ในระบบบัญชีเท่านั้น (เมนู บัญชี › ใบแจ้งหนี้ › สร้างใบใหม่)');
      expect(createSaleWithLineItems).not.toHaveBeenCalled();
    });

    it('says so before it looks at the body, but after it knows who asks', async () => {
      vi.mocked(isAccountingEnabled).mockReturnValue(true);
      expect((await postSale({})).status).toBe(401);
      vi.mocked(getSession).mockResolvedValue(admin);
      expect((await postSale({})).status).toBe(409);
    });

    it('still saves one with the module off', async () => {
      vi.mocked(getSession).mockResolvedValue(admin);
      expect((await postSale(body)).status).toBe(201);
      expect(createSaleWithLineItems).toHaveBeenCalledTimes(1);
    });
  });

  describe('POST /api/admin/sales — validation (task 7.2)', () => {
    beforeEach(() => {
      vi.mocked(getSession).mockResolvedValue(admin);
    });

    it('rejects a missing or malformed saleDate', async () => {
      await expectRejected({ productName: 'Scale' });
      await expectRejected({ saleDate: '22-08-2026', productName: 'Scale' });
    });

    it('rejects a calendar-impossible saleDate that still matches the pattern', async () => {
      await expectRejected({ saleDate: '2026-13-45', productName: 'Scale' });
      // new Date() rolls 31 Feb over into March instead of failing, and the
      // DATE column would refuse it — a 400 here, not a 500 from the INSERT.
      await expectRejected({ saleDate: '2026-02-31', productName: 'Scale' });
      await expectRejected({ saleDate: '2027-02-29', productName: 'Scale' });
    });

    it('rejects a delivery reference with no invoice reference', async () => {
      await expectRejected({
        saleDate: '2026-08-22',
        productName: 'Scale',
        deliveryRef: 'DN-1',
      });
    });

    it('rejects an empty items[] — a sale needs at least one line', async () => {
      const error = await expectRejected({ saleDate: '2026-08-22', items: [] });
      expect(error).toContain('อย่างน้อย 1 รายการ');
    });

    it('rejects a non-array items[]', async () => {
      await expectRejected({ saleDate: '2026-08-22', items: 'Scale A' });
    });

    it('rejects qty below 1, naming the offending line', async () => {
      const error = await expectRejected({
        saleDate: '2026-08-22',
        items: [
          { productName: 'Scale A', qty: 1, unitPrice: 100 },
          { productName: 'Scale B', qty: 0, unitPrice: 100 },
        ],
      });
      expect(error).toContain('รายการที่ 2');
      expect(error).toContain('qty');
    });

    it('rejects a non-numeric qty instead of silently treating it as 1', async () => {
      await expectRejected({
        saleDate: '2026-08-22',
        items: [{ productName: 'Scale A', qty: 'สอง', unitPrice: 100 }],
      });
    });

    it('rejects a negative unitPrice', async () => {
      const error = await expectRejected({
        saleDate: '2026-08-22',
        items: [{ productName: 'Scale A', qty: 1, unitPrice: -1 }],
      });
      expect(error).toContain('ราคาต่อหน่วย');
    });

    it('rejects a negative costAmount', async () => {
      const error = await expectRejected({
        saleDate: '2026-08-22',
        items: [{ productName: 'Scale A', qty: 1, unitPrice: 100, costAmount: -5 }],
      });
      expect(error).toContain('ต้นทุนสินค้า');
    });

    it('rejects a negative totalAmount', async () => {
      // Since the sale records the price AFTER the discount, the store stores a
      // submitted total verbatim — ฿0 included. A negative one can therefore no
      // longer be quietly turned back into qty × unitPrice, so it has to be
      // refused here or it lands in the revenue reports looking like real money.
      const error = await expectRejected({
        saleDate: '2026-08-22',
        items: [{ productName: 'Scale A', qty: 1, unitPrice: 100, totalAmount: -100 }],
      });
      expect(error).toContain('ยอดรวมรายการ');
    });

    it('ACCEPTS totalAmount 0 — a machine given away is a real, recordable sale', async () => {
      const res = await postSale({
        saleDate: '2026-08-22',
        items: [{ productName: 'Scale A', qty: 1, unitPrice: 5000, totalAmount: 0, costAmount: 3000 }],
      });
      expect(res.status).toBe(201);
      expect(vi.mocked(createSaleWithLineItems).mock.calls[0][0].items[0].totalAmount).toBe(0);
    });

    it('accepts an omitted unitPrice/costAmount (the store defaults them to 0)', async () => {
      const res = await postSale({
        saleDate: '2026-08-22',
        items: [{ productName: 'Scale A', qty: 1 }],
      });
      expect(res.status).toBe(201);
    });

    // Report 7 REVERSED the rule this used to pin ("ทุกเครื่องต้องมี serial
    // ก่อนบันทึก"). The owner hit the real bill the old rule assumed away — the
    // machine is sold and has to be recorded before the serial is in hand — so a
    // blank serial now SAVES and the machine is chased afterwards by the
    // «ข้อมูลไม่ครบ» alert category. The route must not resurrect the blocker.
    it('saves a machine whose serial is not in hand yet (report 7)', async () => {
      const res = await postSale({
        saleDate: '2026-08-22',
        items: [{ productName: 'Scale A', qty: 2, unitPrice: 100 }],
        equipments: [{ serialNumber: 'SN-1' }, { serialNumber: '   ' }],
      });
      expect(res.status).toBe(201);
      // BOTH machines are written — the blank one is a physical unit the alert
      // feed has to be able to chase, so dropping it would lose it silently.
      expect(vi.mocked(createSaleWithLineItems).mock.calls[0][0].equipments).toEqual([
        { serialNumber: 'SN-1' },
        { serialNumber: '   ' },
      ]);
    });

    it('saves a machine with the serialNumber key left out entirely', async () => {
      const res = await postSale({
        saleDate: '2026-08-22',
        items: [{ productName: 'Scale A', qty: 1, unitPrice: 100 }],
        equipments: [{ productId: 'p-1' }],
      });
      expect(res.status).toBe(201);
    });

    // Shape is still enforced: a non-string serial is a malformed request, not
    // a machine whose serial is unknown — it would land in the column as
    // "[object Object]".
    it('still rejects a serialNumber that is not a string at all', async () => {
      const error = await expectRejected({
        saleDate: '2026-08-22',
        items: [{ productName: 'Scale A', qty: 2, unitPrice: 100 }],
        equipments: [{ serialNumber: 'SN-1' }, { serialNumber: { oops: true } }],
      });
      expect(error).toContain('เครื่องที่ 2');
      expect(error).toContain('Serial');
    });

    it('rejects a non-array equipments[]', async () => {
      await expectRejected({
        saleDate: '2026-08-22',
        items: [{ productName: 'Scale A', qty: 1, unitPrice: 100 }],
        equipments: { serialNumber: 'SN-1' },
      });
    });

    it('rejects more than 50 machines on one bill rather than truncating silently', async () => {
      const error = await expectRejected({
        saleDate: '2026-08-22',
        items: [{ productName: 'Scale A', qty: 51, unitPrice: 100 }],
        equipments: Array.from({ length: 51 }, (_, i) => ({ serialNumber: `SN-${i}` })),
      });
      expect(error).toContain('50');
    });

    it('rejects a legacy payload with no product at all', async () => {
      const error = await expectRejected({ saleDate: '2026-08-22' });
      expect(error).toContain('สินค้า');
    });

    it('rejects a legacy equipment sale whose serialNumbers is not an array', async () => {
      await expectRejected({
        saleDate: '2026-08-22',
        saleType: 'equipment',
        productName: 'Scale A',
        qty: 1,
        serialNumbers: 'SN-1',
      });
    });

    // Report 7 — the legacy flat form is the plain "เพิ่มรายการขาย" form, and it
    // lost the per-machine "ขาดชิ้นที่ N" blocker for the same reason as above.
    // Only the SHAPE survives (see the serialNumbers-is-not-an-array test).
    it('saves a legacy equipment sale with a serial left blank (report 7)', async () => {
      const res = await postSale({
        saleDate: '2026-08-22',
        saleType: 'equipment',
        productName: 'Scale A',
        qty: 2,
        serialNumbers: ['SN-1', '  '],
      });
      expect(res.status).toBe(201);
      expect(vi.mocked(createSaleWithLineItems).mock.calls[0][0].equipments).toEqual([
        { serialNumber: 'SN-1' },
        { serialNumber: '' },
      ]);
    });

    // The list is PADDED to one row per machine sold. "3 machines, no serial
    // typed" has to become THREE rows, not zero — each is a unit the
    // «ข้อมูลไม่ครบ» alert must be able to chase.
    it('pads a short serial list to one machine row per qty', async () => {
      const res = await postSale({
        saleDate: '2026-08-22',
        saleType: 'equipment',
        productName: 'Scale A',
        qty: 3,
        serialNumbers: [],
      });
      expect(res.status).toBe(201);
      expect(vi.mocked(createSaleWithLineItems).mock.calls[0][0].equipments).toEqual([
        { serialNumber: '' },
        { serialNumber: '' },
        { serialNumber: '' },
      ]);
    });
  });

  describe('POST /api/admin/sales — multi-line save (task 7.1)', () => {
    beforeEach(() => {
      vi.mocked(getSession).mockResolvedValue(admin);
    });

    it('saves several product lines and their machines in one call', async () => {
      const created = { id: 'rec-9', totalAmount: 4500, saleDate: '2026-08-22' };
      vi.mocked(createSaleWithLineItems).mockResolvedValue(created as any);
      const machines = [
        { id: 'eq-1', serialNumber: 'SN-1' },
        { id: 'eq-2', serialNumber: 'SN-2' },
        { id: 'eq-3', serialNumber: 'SN-3' },
      ];
      vi.mocked(query).mockResolvedValue([machines] as any);

      const items = [
        { productId: 'p-1', productName: 'Scale A', categoryId: 3, qty: 2, unitPrice: 1000, totalAmount: 2000, costAmount: 1200, quotationItemId: 'qi-1', sortOrder: 0 },
        { productId: 'p-2', productName: 'Scale B', categoryId: 4, qty: 1, unitPrice: 2000, totalAmount: 2000, costAmount: 900, quotationItemId: 'qi-2', sortOrder: 1 },
        { productId: '', productName: 'ค่าติดตั้ง', categoryId: null, qty: 1, unitPrice: 500, totalAmount: 500, costAmount: 0, quotationItemId: null, sortOrder: 2 },
      ];
      const equipments = [
        { serialNumber: 'SN-1', productId: 'p-1', warrantyStartDate: '2026-08-22', warrantyEndDate: '2027-08-22' },
        { serialNumber: 'SN-2', productId: 'p-1', warrantyStartDate: '2026-08-22', warrantyEndDate: '2027-08-22' },
        { serialNumber: 'SN-3', productId: 'p-2', warrantyStartDate: '2026-09-01', warrantyEndDate: '2028-09-01' },
      ];

      const res = await postSale({
        saleDate: '2026-08-22',
        saleType: 'equipment',
        customerId: 'cus-1',
        quotationId: 'quo-1',
        quotationRef: 'QT-2026-001',
        items,
        equipments,
      });

      expect(res.status).toBe(201);
      expect(createSaleWithLineItems).toHaveBeenCalledTimes(1);
      const arg = vi.mocked(createSaleWithLineItems).mock.calls[0][0];
      expect(arg.items).toEqual(items);
      expect(arg.equipments).toEqual(equipments);
      // Task 7.7 — both the hard link and the printed reference ride along.
      expect(arg.sale).toMatchObject({ quotationId: 'quo-1', quotationRef: 'QT-2026-001' });

      const body = await res.json();
      expect(body.record).toEqual(created);
      expect(body.createdEquipments).toEqual(machines);
      // Atomic write → no 207 partial-success shape any more (task 3.6).
      expect(body).not.toHaveProperty('warning');
    });

    it('accepts a hand-typed quotationRef with no quotationId (task 7.7)', async () => {
      await postSale({
        saleDate: '2026-08-22',
        quotationRef: 'พิมพ์เอง-001',
        items: [{ productName: 'Scale A', qty: 1, unitPrice: 100 }],
      });
      const arg = vi.mocked(createSaleWithLineItems).mock.calls[0][0];
      expect(arg.sale).toMatchObject({ quotationRef: 'พิมพ์เอง-001' });
      expect(arg.sale.quotationId).toBeUndefined();
    });

    it('accepts items[] with no equipments[] (a service sale has no machines)', async () => {
      const res = await postSale({
        saleDate: '2026-08-22',
        saleType: 'service',
        items: [{ productName: 'ค่าสอบเทียบ', qty: 1, unitPrice: 3000 }],
      });
      expect(res.status).toBe(201);
      expect(vi.mocked(createSaleWithLineItems).mock.calls[0][0].equipments).toEqual([]);
    });

    // D12: duplicate serials are legal (a machine legitimately comes back on a
    // new bill). The route must warn-not-block — the duplicate check lives in
    // GET /api/admin/equipments/serial-check and only feeds a confirm dialog.
    it('saves a serial that already exists on another machine instead of rejecting it', async () => {
      const res = await postSale({
        saleDate: '2026-08-22',
        saleType: 'equipment',
        items: [{ productName: 'Scale A', qty: 2, unitPrice: 100 }],
        equipments: [{ serialNumber: 'SN-ALREADY-USED' }, { serialNumber: 'sn-already-used' }],
      });
      expect(res.status).toBe(201);
      expect(vi.mocked(createSaleWithLineItems).mock.calls[0][0].equipments).toEqual([
        { serialNumber: 'SN-ALREADY-USED' },
        { serialNumber: 'sn-already-used' },
      ]);
    });
  });

  describe('POST /api/admin/sales — legacy single-product payload (task 7.1)', () => {
    beforeEach(() => {
      vi.mocked(getSession).mockResolvedValue(admin);
    });

    // ── The payload that lost its machines ────────────────────────────────
    // The route asked `saleType === "equipment"` while the store defaulted
    // everything that was not exactly "service" IN. A payload that simply
    // omitted the field therefore answered "not an equipment sale" here — no
    // machine rows built — and was then written to the column as an equipment
    // sale for `qty` machines. Three machines sold, zero rows, and the
    // «ข้อมูลไม่ครบ» alert had nothing to chase because nothing existed to be
    // incomplete.
    //
    // This bites: restore `body.saleType !== "equipment"` in `legacyEquipments`
    // and `equipments` comes back `[]`.
    it('a payload with NO saleType is an equipment sale, and its machines are recorded', async () => {
      vi.mocked(createSaleWithLineItems).mockResolvedValue({ id: 'rec-9' } as any);

      const res = await postSale({
        saleDate: '2026-08-22',
        productName: 'Scale A',
        qty: 3,
        unitPrice: 500,
      });

      expect(res.status).toBe(201);
      const sent = vi.mocked(createSaleWithLineItems).mock.calls[0][0];
      // One row per machine, blank serials to be filled in later — never zero.
      expect(sent.equipments).toEqual([
        { serialNumber: '' },
        { serialNumber: '' },
        { serialNumber: '' },
      ]);
    });

    it('an explicit service sale still records no machines', async () => {
      vi.mocked(createSaleWithLineItems).mockResolvedValue({ id: 'rec-10' } as any);

      const res = await postSale({
        saleDate: '2026-08-22',
        saleType: 'service',
        productName: 'Calibration',
        qty: 3,
        unitPrice: 500,
      });

      expect(res.status).toBe(201);
      expect(vi.mocked(createSaleWithLineItems).mock.calls[0][0].equipments).toEqual([]);
    });

    it('creates sale record on valid payload', async () => {
      const created = { id: 'rec-1', totalAmount: 1000, saleDate: '2026-08-22' };
      vi.mocked(createSaleWithLineItems).mockResolvedValue(created as any);

      const res = await postSale({
        saleDate: '2026-08-22',
        productName: 'Scale A',
        qty: 2,
        unitPrice: 500,
      });
      const body = await res.json();
      expect(res.status).toBe(201);
      expect(body.record).toEqual(created);
      expect(body.createdEquipments).toEqual([]);
    });

    // SalesRecordEditModal still POSTs exactly this flat shape. It must keep
    // working untouched, and must be normalized into ONE line item — a legacy
    // sale with no `sales_record_items` row would vanish from the product and
    // category reports, which now read line items only.
    it('normalizes the modal payload into one line item and its machines', async () => {
      const res = await postSale({
        saleDate: '2026-08-22',
        saleType: 'equipment',
        productId: 'p-1',
        productName: 'Scale A',
        categoryId: 3,
        qty: 2,
        unitPrice: 500,
        totalAmount: 1000,
        costAmount: 600,
        poRef: 'PO-1',
        customerId: 'cus-1',
        warrantyStartDate: '2026-08-22',
        warrantyEndDate: '2027-08-22',
        serialNumbers: ['SN-1', 'SN-2'],
      });

      expect(res.status).toBe(201);
      const arg = vi.mocked(createSaleWithLineItems).mock.calls[0][0];
      expect(arg.items).toEqual([
        {
          productId: 'p-1',
          productName: 'Scale A',
          categoryId: 3,
          qty: 2,
          unitPrice: 500,
          totalAmount: 1000,
          costAmount: 600,
          quotationItemId: null,
          sortOrder: 0,
        },
      ]);
      expect(arg.equipments).toEqual([
        { serialNumber: 'SN-1' },
        { serialNumber: 'SN-2' },
      ]);
      // The flat sale fields are forwarded to the store unchanged.
      expect(arg.sale).toMatchObject({ poRef: 'PO-1', customerId: 'cus-1', qty: 2 });
    });

    it('creates no machines for a legacy service sale', async () => {
      const res = await postSale({
        saleDate: '2026-08-22',
        saleType: 'service',
        productName: 'ค่าสอบเทียบ',
        qty: 1,
        unitPrice: 3000,
        serialNumbers: ['SN-STALE'],
      });
      expect(res.status).toBe(201);
      expect(vi.mocked(createSaleWithLineItems).mock.calls[0][0].equipments).toEqual([]);
    });

    it('ignores stale serials sent beyond qty, as the old route did', async () => {
      await postSale({
        saleDate: '2026-08-22',
        saleType: 'equipment',
        productName: 'Scale A',
        qty: 1,
        unitPrice: 500,
        serialNumbers: ['SN-1', 'SN-STALE'],
      });
      expect(vi.mocked(createSaleWithLineItems).mock.calls[0][0].equipments).toEqual([
        { serialNumber: 'SN-1' },
      ]);
    });

    it('keeps working when only productId is given (no productName)', async () => {
      const res = await postSale({
        saleDate: '2026-08-22',
        productId: 'p-1',
        qty: 1,
        unitPrice: 500,
      });
      expect(res.status).toBe(201);
      expect(vi.mocked(createSaleWithLineItems).mock.calls[0][0].items[0]).toMatchObject({
        productId: 'p-1',
        productName: '',
      });
    });
  });

  describe('GET /api/admin/sales/[id]', () => {
    it('returns 404 when not found', async () => {
      vi.mocked(getSession).mockResolvedValue(admin);
      vi.mocked(getSalesRecord).mockResolvedValue(null);

      const res = await getSale(
        new NextRequest('http://localhost:3000/api/admin/sales/999'),
        { params: Promise.resolve({ id: '999' }) }
      );
      expect(res.status).toBe(404);
    });
  });

  describe('PUT /api/admin/sales/[id]', () => {
    // The store turns anything it cannot read into ฿0 (or a quantity of 1)
    // and saves it without a word; the create route refused those, and now the
    // edit route does too (lib/saleInput.ts).
    it.each([
      [{ qty: 'abc' }, 'จำนวน (qty)'],
      [{ qty: 0 }, 'จำนวน (qty)'],
      [{ unitPrice: 'abc' }, 'ราคาต่อหน่วย'],
      [{ totalAmount: -5 }, 'ยอดรวมรายการ'],
      [{ costAmount: 'x' }, 'ต้นทุนสินค้า'],
    ])('refuses %j with 400, naming the field — nothing written', async (body, field) => {
      vi.mocked(getSession).mockResolvedValue(admin);
      const res = await updateSale(
        new NextRequest('http://localhost:3000/api/admin/sales/1', { method: 'PUT', body: JSON.stringify(body) }),
        { params: Promise.resolve({ id: '1' }) }
      );
      expect(res.status).toBe(400);
      expect((await res.json()).error).toContain(field);
      expect(updateSalesRecord).not.toHaveBeenCalled();
    });

    it('lets an edit leave the quantity and money out, or send them blank', async () => {
      vi.mocked(getSession).mockResolvedValue(admin);
      vi.mocked(updateSalesRecord).mockResolvedValue({ id: '1' } as never);
      for (const body of [{ customerName: 'x' }, { costAmount: '' }, { qty: 2, unitPrice: '1500.50', totalAmount: 3001 }]) {
        const res = await updateSale(
          new NextRequest('http://localhost:3000/api/admin/sales/1', { method: 'PUT', body: JSON.stringify(body) }),
          { params: Promise.resolve({ id: '1' }) }
        );
        expect(res.status, JSON.stringify(body)).not.toBe(400);
      }
      expect(updateSalesRecord).toHaveBeenCalledTimes(3);
    });

    it('validates invalid saleDate format if provided', async () => {
      vi.mocked(getSession).mockResolvedValue(admin);

      const res = await updateSale(
        new NextRequest('http://localhost:3000/api/admin/sales/1', {
          method: 'PUT',
          body: JSON.stringify({ saleDate: 'invalid-date' }),
        }),
        { params: Promise.resolve({ id: '1' }) }
      );
      expect(res.status).toBe(400);
    });

    it('refuses a day that does not exist (31 Feb) before writing anything', async () => {
      vi.mocked(getSession).mockResolvedValue(admin);

      const res = await updateSale(
        new NextRequest('http://localhost:3000/api/admin/sales/1', {
          method: 'PUT',
          body: JSON.stringify({ saleDate: '2026-02-31' }),
        }),
        { params: Promise.resolve({ id: '1' }) }
      );
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe('วันที่ไม่ถูกต้อง');
      expect(updateSalesRecord).not.toHaveBeenCalled();
    });

    it('updates sale record successfully', async () => {
      vi.mocked(getSession).mockResolvedValue(admin);
      const updated = { id: '1', qty: 5 };
      vi.mocked(updateSalesRecord).mockResolvedValue(updated as any);

      const res = await updateSale(
        new NextRequest('http://localhost:3000/api/admin/sales/1', {
          method: 'PUT',
          body: JSON.stringify({ qty: 5 }),
        }),
        { params: Promise.resolve({ id: '1' }) }
      );
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual(updated);
    });

    /**
     * A bill with several line items cannot be described by this payload (one
     * qty, one unitPrice, one totalAmount), so the store refuses the edit
     * rather than leaving the sale total and SUM(line items) disagreeing
     * forever. The route has to surface that as a client error carrying the
     * store's own Thai text — a 500 with "แก้ไขรายการขายไม่สำเร็จ" would tell
     * the admin nothing about what to do instead.
     */
    it('turns the multi-line refusal into a 400 with its Thai message, and syncs nothing', async () => {
      vi.mocked(getSession).mockResolvedValue(admin);
      vi.mocked(updateSalesRecord).mockRejectedValueOnce(
        new SaleScalarsNotAttributableError(2, ['จำนวน', 'ยอดรวม'])
      );

      const res = await updateSale(
        new NextRequest('http://localhost:3000/api/admin/sales/1', {
          method: 'PUT',
          body: JSON.stringify({
            saleType: 'equipment',
            qty: 3,
            unitPrice: 50000,
            totalAmount: 150000,
            invoiceRef: 'INV-1',
            serialNumbers: ['SN-1'],
          }),
        }),
        { params: Promise.resolve({ id: '1' }) }
      );

      expect(res.status).toBe(400);
      const json = await res.json();
      expect(json.error).toMatch(THAI);
      expect(json.error).toContain('มีสินค้า 2 รายการ');
      expect(json.error).toContain('จำนวน / ยอดรวม');
      // Nothing was written, so nothing downstream may run either.
      expect(syncEquipmentRowsForSalesRecord).not.toHaveBeenCalled();
      expect(cleanupEquipmentsForSalesRecord).not.toHaveBeenCalled();
    });

    // A sale an invoice made: the store refuses a change of what the document
    // owns (409). The machines must not be touched either — the route syncs them
    // by the BODY's saleType, which for a refused edit is exactly the wrong thing.
    it('answers an accounting-owned refusal with 409 and its Thai message, and touches no machine', async () => {
      vi.mocked(getSession).mockResolvedValue(admin);
      const message = 'ยอดขายนี้มาจากใบแจ้งหนี้ INV-1 — แก้ ลูกค้า จาก Dashboard ไม่ได้ ต้องแก้ที่ระบบบัญชี';

      for (const saleType of ['equipment', 'service']) {
        vi.mocked(updateSalesRecord).mockRejectedValueOnce(new ApiError(409, message));
        const res = await updateSale(
          new NextRequest('http://localhost:3000/api/admin/sales/1', {
            method: 'PUT',
            body: JSON.stringify({ saleType, customerId: 'c-2', serialNumbers: ['SN-1'] }),
          }),
          { params: Promise.resolve({ id: '1' }) }
        );
        expect(res.status).toBe(409);
        expect((await res.json()).error).toBe(message);
      }
      expect(syncEquipmentRowsForSalesRecord).not.toHaveBeenCalled();
      expect(cleanupEquipmentsForSalesRecord).not.toHaveBeenCalled();
    });

    /**
     * The edit form is the ONE place a sale that already owns machines is
     * re-synced, so this is where the row ids have to survive the trip.
     */
    describe('equipment sync', () => {
      const putSale = (body: unknown, id = '1') =>
        updateSale(
          new NextRequest(`http://localhost:3000/api/admin/sales/${id}`, {
            method: 'PUT',
            body: JSON.stringify(body),
          }),
          { params: Promise.resolve({ id }) }
        );

      beforeEach(() => {
        vi.mocked(getSession).mockResolvedValue(admin);
        vi.mocked(updateSalesRecord).mockResolvedValue({
          id: '1',
          qty: 2,
          customerId: 'cus-1',
          productId: 'p-1',
        } as any);
        vi.mocked(getSalesRecord).mockResolvedValue({ id: '1' } as any);
      });

      it('forwards each machine’s row id alongside its serial', async () => {
        await putSale({
          saleType: 'equipment',
          qty: 2,
          serialNumbers: ['SN-1', 'SN-2'],
          equipments: [
            { id: 'eq-1', serialNumber: 'SN-1' },
            { id: 'eq-2', serialNumber: 'SN-2' },
          ],
        });

        expect(vi.mocked(syncEquipmentRowsForSalesRecord).mock.calls[0][1]).toEqual([
          { id: 'eq-1', serialNumber: 'SN-1' },
          { id: 'eq-2', serialNumber: 'SN-2' },
        ]);
      });

      it('cuts ids and serials as ONE list when qty shrinks (never two separate slices)', async () => {
        await putSale({
          saleType: 'equipment',
          qty: 1,
          serialNumbers: ['SN-1', 'SN-STALE'],
          equipments: [
            { id: 'eq-1', serialNumber: 'SN-1' },
            { id: 'eq-2', serialNumber: 'SN-STALE' },
          ],
        });

        // eq-1 keeps ITS serial. A pair split across two slices is exactly how
        // machine #1 would inherit machine #2's serial and history.
        expect(vi.mocked(syncEquipmentRowsForSalesRecord).mock.calls[0][1]).toEqual([
          { id: 'eq-1', serialNumber: 'SN-1' },
        ]);
      });

      it('still accepts a serial-only payload, with no id on any row', async () => {
        await putSale({ saleType: 'equipment', qty: 2, serialNumbers: ['SN-1', ''] });

        expect(vi.mocked(syncEquipmentRowsForSalesRecord).mock.calls[0][1]).toEqual([
          { serialNumber: 'SN-1' },
          { serialNumber: '' },
        ]);
      });

      it('drops a non-string id instead of forwarding it', async () => {
        await putSale({
          saleType: 'equipment',
          qty: 2,
          equipments: [{ id: { $ne: null }, serialNumber: 'SN-1' }, 'nonsense'],
        });

        expect(vi.mocked(syncEquipmentRowsForSalesRecord).mock.calls[0][1]).toEqual([
          { serialNumber: 'SN-1' },
          { serialNumber: '' },
        ]);
      });

      it('syncs nothing when the body carries neither machines nor serials', async () => {
        await putSale({ saleType: 'equipment', qty: 2 });
        expect(syncEquipmentRowsForSalesRecord).not.toHaveBeenCalled();
        expect(cleanupEquipmentsForSalesRecord).not.toHaveBeenCalled();
      });

      it('an EMPTY equipments[] does not outrank the serials and unlink every machine', async () => {
        // An equipment sale always has qty >= 1, so an empty machine list is
        // never an instruction to detach the bill's machines — taking it at
        // face value would unlink every row and orphan its service history.
        await putSale({
          saleType: 'equipment',
          qty: 2,
          equipments: [],
          serialNumbers: ['SN-1', 'SN-2'],
        });

        expect(vi.mocked(syncEquipmentRowsForSalesRecord).mock.calls[0][1]).toEqual([
          { serialNumber: 'SN-1' },
          { serialNumber: 'SN-2' },
        ]);
      });

      // A sale an invoice made owns its product: its "main" line can be a
      // service, and the sale-level template (which the sync stamps on machines
      // that inherit it) would then put the SERVICE's product on every machine.
      // The route tells the sync to keep the machines' models for such a sale.
      it('tells the sync to keep the machines\' models when an accounting document made the sale', async () => {
        vi.mocked(updateSalesRecord).mockResolvedValue({
          id: '1',
          qty: 2,
          customerId: 'cus-1',
          productId: 'SERVICE-9',
          accountingDoc: { id: 'doc-1', docType: 'INV', docNo: 'INV-2026-0007' },
        } as never);

        await putSale({ saleType: 'equipment', qty: 2, serialNumbers: ['SN-1', 'SN-2'] });

        expect(syncEquipmentRowsForSalesRecord).toHaveBeenCalledTimes(1);
        const call = vi.mocked(syncEquipmentRowsForSalesRecord).mock.calls[0];
        expect(call[4]).toEqual({ keepModels: true });
        // The route never opens a transaction of its own for it.
        expect(call[3]).toBeUndefined();
      });

      it('a credit note\'s sale keeps the machines\' models too', async () => {
        vi.mocked(updateSalesRecord).mockResolvedValue({
          id: '1',
          qty: 1,
          customerId: 'cus-1',
          accountingDoc: { id: 'cn-1', docType: 'CN', docNo: null },
        } as never);

        await putSale({ saleType: 'equipment', qty: 1, serialNumbers: ['SN-1'] });

        expect(vi.mocked(syncEquipmentRowsForSalesRecord).mock.calls[0][4]).toEqual({ keepModels: true });
      });

      it('a hand-typed sale does not keep them — today\'s behaviour', async () => {
        // accountingDoc absent, then null: both mean "no document made this".
        for (const accountingDoc of [undefined, null]) {
          vi.mocked(syncEquipmentRowsForSalesRecord).mockClear();
          vi.mocked(updateSalesRecord).mockResolvedValue({
            id: '1',
            qty: 2,
            customerId: 'cus-1',
            productId: 'p-1',
            ...(accountingDoc === undefined ? {} : { accountingDoc }),
          } as never);

          await putSale({ saleType: 'equipment', qty: 2, serialNumbers: ['SN-1', 'SN-2'] });

          const opts = vi.mocked(syncEquipmentRowsForSalesRecord).mock.calls[0][4];
          expect(opts?.keepModels ?? false).toBe(false);
        }
      });
    });
  });

  describe('DELETE /api/admin/sales/[id]', () => {
    it('deletes record successfully', async () => {
      vi.mocked(getSession).mockResolvedValue(admin);
      vi.mocked(deleteSalesRecord).mockResolvedValue(true);

      const res = await deleteSale(
        new NextRequest('http://localhost:3000/api/admin/sales/1', {
          method: 'DELETE',
        }),
        { params: Promise.resolve({ id: '1' }) }
      );
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ success: true });
      // The machines are unlinked FIRST — and the sale is only then deleted.
      expect(cleanupEquipmentsForSalesRecord).toHaveBeenCalledWith('1');
      expect(vi.mocked(cleanupEquipmentsForSalesRecord).mock.invocationCallOrder[0]).toBeLessThan(
        vi.mocked(deleteSalesRecord).mock.invocationCallOrder[0]
      );
    });

    it('refuses a sale an invoice made with 409 — BEFORE its machines are unlinked, and deletes nothing', async () => {
      vi.mocked(getSession).mockResolvedValue(admin);
      vi.mocked(accountingDocsOf).mockResolvedValue(new Map([['1', { id: 'doc-1', docType: 'INV', docNo: 'INV-2026-0007' }]]));

      const res = await deleteSale(
        new NextRequest('http://localhost:3000/api/admin/sales/1', { method: 'DELETE' }),
        { params: Promise.resolve({ id: '1' }) }
      );
      expect(res.status).toBe(409);
      expect((await res.json()).error).toBe(
        'ยอดขายนี้มาจากใบแจ้งหนี้ INV-2026-0007 — ลบจาก Dashboard ไม่ได้ ถ้าต้องการยกเลิก ให้ยกเลิกใบแจ้งหนี้ที่ระบบบัญชี'
      );
      expect(accountingDocsOf).toHaveBeenCalledWith(['1']);
      expect(cleanupEquipmentsForSalesRecord).not.toHaveBeenCalled();
      expect(deleteSalesRecord).not.toHaveBeenCalled();
    });

    it('names a credit note as such', async () => {
      vi.mocked(getSession).mockResolvedValue(admin);
      vi.mocked(accountingDocsOf).mockResolvedValue(new Map([['1', { id: 'cn-1', docType: 'CN', docNo: null }]]));
      const res = await deleteSale(
        new NextRequest('http://localhost:3000/api/admin/sales/1', { method: 'DELETE' }),
        { params: Promise.resolve({ id: '1' }) }
      );
      expect(res.status).toBe(409);
      expect((await res.json()).error).toBe('ยอดขายนี้มาจากใบลดหนี้ — ลบจาก Dashboard ไม่ได้ ถ้าต้องการยกเลิก ให้ยกเลิกใบลดหนี้ที่ระบบบัญชี');
    });

    it('is refused for a stranger before anything is read', async () => {
      const res = await deleteSale(
        new NextRequest('http://localhost:3000/api/admin/sales/1', { method: 'DELETE' }),
        { params: Promise.resolve({ id: '1' }) }
      );
      expect(res.status).toBe(401);
      expect(accountingDocsOf).not.toHaveBeenCalled();
    });
  });
});
