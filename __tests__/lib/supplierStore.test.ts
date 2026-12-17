// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/app/lib/db', () => ({ query: vi.fn() }));
import { query } from '@/app/lib/db';

import {
  getAllSuppliers,
  getSupplier,
  createSupplier,
  updateSupplier,
  deleteSupplier,
} from '@/app/lib/supplierStore';

beforeEach(() => {
  vi.clearAllMocks();
});

/** What the mocked `query` answers in the v69 tests — the `[rows, …]` or `[result header]` mysql2 gives back, typed loosely without an `any`. */
const answer = (value: unknown) => value as never;

describe('supplierStore', () => {
  describe('createSupplier', () => {
    it('sanitizes and truncates fields to the DB column limits instead of erroring on oversized input', async () => {
      vi.mocked(query)
        .mockResolvedValueOnce([{ affectedRows: 1 }] as any) // INSERT
        .mockResolvedValueOnce([[{ id: 's1' }]] as any) // getSupplier: SELECT * FROM suppliers
        .mockResolvedValueOnce([[]] as any); // getSupplier: linked products

      const longName = 'A'.repeat(300);
      const longPhone = '1'.repeat(300);
      const longNote = 'x'.repeat(6000);

      await createSupplier({
        companyName: longName,
        contactName: '<b>Bob</b>',
        phone: longPhone,
        note: longNote,
      });

      const insertCall = vi.mocked(query).mock.calls[0];
      expect(insertCall[0]).toContain('INSERT INTO suppliers');
      const params = insertCall[1] as unknown[];
      // [id, companyName, contactName, phone, note, address, taxId, createdAt]
      expect((params[1] as string).length).toBe(255);
      expect(params[2]).toBe('Bob'); // HTML stripped
      expect((params[3] as string).length).toBe(255);
      expect((params[4] as string).length).toBe(5000);
    });

    it('saves address and taxId for a purchase-order-ready supplier', async () => {
      vi.mocked(query)
        .mockResolvedValueOnce([{ affectedRows: 1 }] as any)
        .mockResolvedValueOnce([[{ id: 's1' }]] as any)
        .mockResolvedValueOnce([[]] as any);

      await createSupplier({
        companyName: 'บริษัท เอบีซี จำกัด',
        address: '123 ถนนสุขุมวิท',
        taxId: '0105500000000',
      });

      const insertCall = vi.mocked(query).mock.calls[0];
      const params = insertCall[1] as unknown[];
      expect(params[5]).toBe('123 ถนนสุขุมวิท');
      expect(params[6]).toBe('0105500000000');
    });

    it('truncates an oversized address to the DB column limit', async () => {
      vi.mocked(query)
        .mockResolvedValueOnce([{ affectedRows: 1 }] as any)
        .mockResolvedValueOnce([[{ id: 's1' }]] as any)
        .mockResolvedValueOnce([[]] as any);

      await createSupplier({ companyName: 'A', address: 'x'.repeat(3000) });

      const params = vi.mocked(query).mock.calls[0][1] as unknown[];
      expect((params[5] as string).length).toBe(2000);
    });

    // v69: a supplier's e-mail (the purchase order's contact e-mail is filled from it).
    it('inserts the e-mail, as plain text, trimmed — and an empty text when none is given', async () => {
      vi.mocked(query)
        .mockResolvedValueOnce(answer([{ affectedRows: 1 }]))
        .mockResolvedValueOnce(answer([[{ id: 's1' }]]))
        .mockResolvedValueOnce(answer([[]]));

      await createSupplier({ companyName: 'A', email: '  <b>somjai@supply.co.th</b> ' });

      const [sql, params] = vi.mocked(query).mock.calls[0] as [string, unknown[]];
      expect(sql).toContain('INSERT INTO suppliers');
      expect(sql).toMatch(/\bemail\b/);
      // [id, companyName, contactName, phone, note, address, taxId, email, createdAt]
      expect(params).toHaveLength(9);
      expect(params[7]).toBe('somjai@supply.co.th'); // HTML stripped, spaces trimmed
      // The statement's columns and its values line up: one ? for each.
      expect((sql.match(/\?/g) ?? []).length).toBe(params.length);

      vi.clearAllMocks();
      vi.mocked(query)
        .mockResolvedValueOnce(answer([{ affectedRows: 1 }]))
        .mockResolvedValueOnce(answer([[{ id: 's2' }]]))
        .mockResolvedValueOnce(answer([[]]));
      await createSupplier({ companyName: 'B' });
      expect((vi.mocked(query).mock.calls[0][1] as unknown[])[7]).toBe('');
    });

    it('truncates an oversized e-mail to the DB column limit (255)', async () => {
      vi.mocked(query)
        .mockResolvedValueOnce(answer([{ affectedRows: 1 }]))
        .mockResolvedValueOnce(answer([[{ id: 's1' }]]))
        .mockResolvedValueOnce(answer([[]]));

      await createSupplier({ companyName: 'A', email: 'x'.repeat(300) + '@a.co' });

      const params = vi.mocked(query).mock.calls[0][1] as unknown[];
      expect((params[7] as string).length).toBe(255);
    });
  });

  describe('updateSupplier', () => {
    it('truncates an oversized field on update too', async () => {
      vi.mocked(query)
        .mockResolvedValueOnce([{ affectedRows: 1 }] as any) // UPDATE
        .mockResolvedValueOnce([[{ id: 's1' }]] as any) // getSupplier
        .mockResolvedValueOnce([[]] as any);

      await updateSupplier('s1', { companyName: 'B'.repeat(400) });

      const updateCall = vi.mocked(query).mock.calls[0];
      expect(updateCall[0]).toContain('UPDATE suppliers SET');
      const values = updateCall[1] as unknown[];
      expect((values[0] as string).length).toBe(255);
    });

    it('updates address/taxId only when they are actually part of the request', async () => {
      vi.mocked(query)
        .mockResolvedValueOnce([{ affectedRows: 1 }] as any)
        .mockResolvedValueOnce([[{ id: 's1' }]] as any)
        .mockResolvedValueOnce([[]] as any);

      await updateSupplier('s1', { taxId: '0105500000000' });

      const updateCall = vi.mocked(query).mock.calls[0];
      expect(updateCall[0]).toBe('UPDATE suppliers SET taxId = ? WHERE id = ?');
      expect(updateCall[1]).toEqual(['0105500000000', 's1']);
    });

    it('updates the e-mail only when it is part of the request — cleaned like the other text', async () => {
      vi.mocked(query)
        .mockResolvedValueOnce(answer([{ affectedRows: 1 }]))
        .mockResolvedValueOnce(answer([[{ id: 's1' }]]))
        .mockResolvedValueOnce(answer([[]]));

      await updateSupplier('s1', { email: ' <i>a@b.co</i> ' });

      const updateCall = vi.mocked(query).mock.calls[0];
      expect(updateCall[0]).toBe('UPDATE suppliers SET email = ? WHERE id = ?');
      expect(updateCall[1]).toEqual(['a@b.co', 's1']);

      // Not in the request: not touched (a PUT of only the name leaves the e-mail alone).
      vi.clearAllMocks();
      vi.mocked(query)
        .mockResolvedValueOnce(answer([{ affectedRows: 1 }]))
        .mockResolvedValueOnce(answer([[{ id: 's1' }]]))
        .mockResolvedValueOnce(answer([[]]));
      await updateSupplier('s1', { companyName: 'บริษัท เอ จำกัด' });
      expect(vi.mocked(query).mock.calls[0][0]).toBe('UPDATE suppliers SET companyName = ? WHERE id = ?');
    });

    it('an e-mail emptied on purpose is saved as empty (the form clears it)', async () => {
      vi.mocked(query)
        .mockResolvedValueOnce(answer([{ affectedRows: 1 }]))
        .mockResolvedValueOnce(answer([[{ id: 's1' }]]))
        .mockResolvedValueOnce(answer([[]]));
      await updateSupplier('s1', { email: '' });
      expect(vi.mocked(query).mock.calls[0][1]).toEqual(['', 's1']);
    });

    it('truncates an oversized e-mail on update too', async () => {
      vi.mocked(query)
        .mockResolvedValueOnce(answer([{ affectedRows: 1 }]))
        .mockResolvedValueOnce(answer([[{ id: 's1' }]]))
        .mockResolvedValueOnce(answer([[]]));
      await updateSupplier('s1', { email: 'y'.repeat(400) });
      expect(((vi.mocked(query).mock.calls[0][1] as unknown[])[0] as string).length).toBe(255);
    });
  });

  describe('getAllSuppliers / getSupplier / deleteSupplier', () => {
    it('getAllSuppliers attaches linked products per supplier', async () => {
      vi.mocked(query)
        .mockResolvedValueOnce([[{ id: 's1' }, { id: 's2' }]] as any)
        .mockResolvedValueOnce([[{ supplierId: 's1', id: 'p1', title_th: 'สินค้า', title_en: 'Product' }]] as any);

      const suppliers = await getAllSuppliers();
      expect(suppliers[0].linkedProducts).toEqual([{ id: 'p1', title_th: 'สินค้า', title_en: 'Product' }]);
      expect(suppliers[1].linkedProducts).toEqual([]);
    });

    it('getAllSuppliers skips the link query entirely when there are no suppliers', async () => {
      vi.mocked(query).mockResolvedValueOnce([[]] as any);
      const suppliers = await getAllSuppliers();
      expect(suppliers).toEqual([]);
      expect(query).toHaveBeenCalledTimes(1);
    });

    it('getSupplier returns null when not found', async () => {
      vi.mocked(query).mockResolvedValueOnce([[]] as any);
      expect(await getSupplier('missing')).toBeNull();
    });

    it('deleteSupplier reports success/failure by affected rows', async () => {
      vi.mocked(query).mockResolvedValue([{ affectedRows: 1 }] as any);
      expect(await deleteSupplier('s1')).toBe(true);
      vi.mocked(query).mockResolvedValue([{ affectedRows: 0 }] as any);
      expect(await deleteSupplier('missing')).toBe(false);
    });
  });
});
