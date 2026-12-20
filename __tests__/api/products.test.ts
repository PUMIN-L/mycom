// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { GET, POST } from '@/app/api/products/route';

// Product store
vi.mock('@/app/lib/productStore', () => {
  class BestSellerRankConflictError extends Error {
    constructor(public rank: number) {
      super(`Best seller rank ${rank} is already assigned to another product`);
      this.name = 'BestSellerRankConflictError';
    }
  }
  return {
    getAllProducts: vi.fn(),
    addProduct: vi.fn(),
    isProductPublic: (p: any) => p.isPublished !== false && !p.pendingDeleteAt,
    BestSellerRankConflictError,
  };
});
import { getAllProducts, addProduct, BestSellerRankConflictError } from '@/app/lib/productStore';

vi.mock('next/cache', () => ({ revalidateTag: vi.fn() }));
import { revalidateTag } from 'next/cache';

// Drive auth through the REAL requireAuth/withRoute by controlling getSession
// (null = anonymous, object = logged-in admin) instead of stubbing requireAuth.
// This exercises the true 401 contract and the published-only filtering.
vi.mock('@/app/lib/session', () => ({ getSession: vi.fn() }));
import { getSession } from '@/app/lib/session';

const adminSession = { userId: '1', username: 'admin', expiresAt: new Date() } as any;

describe('Products API Route', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getSession).mockResolvedValue(null); // default: anonymous
  });

  describe('GET /api/products', () => {
    const products = [
      { id: '1', title_en: 'Visible', isPublished: true },
      { id: '2', title_en: 'Hidden', isPublished: false },
    ];

    it('returns only published products to anonymous callers', async () => {
      vi.mocked(getAllProducts).mockResolvedValue(products as any);
      const res = await GET();
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual([products[0]]);
    });

    it('returns all products (incl. unpublished) to a logged-in admin', async () => {
      vi.mocked(getSession).mockResolvedValue(adminSession);
      vi.mocked(getAllProducts).mockResolvedValue(products as any);
      const res = await GET();
      expect(await res.json()).toEqual(products);
    });
  });

  describe('POST /api/products', () => {
    const mockRequest = (body: any) =>
      new NextRequest('http://localhost', { method: 'POST', body: JSON.stringify(body) });

    const validProduct = {
      id: 'p-1',
      categoryId: 0,
      image: 'https://res.cloudinary.com/x/image/upload/v1/a.png',
      title_th: 'ชื่อ',
      title_en: 'Name',
      title_zh: '名',
      desc_th: '',
      desc_en: '',
      desc_zh: '',
    };

    it('rejects anonymous callers with 401 (real requireAuth path)', async () => {
      vi.mocked(getSession).mockResolvedValue(null);
      const res = await POST(mockRequest(validProduct));
      expect(res.status).toBe(401);
      expect((await res.json()).error).toBe('Unauthorized');
      expect(addProduct).not.toHaveBeenCalled();
    });

    it('rejects an authenticated request missing required fields with 400', async () => {
      vi.mocked(getSession).mockResolvedValue(adminSession);
      const res = await POST(mockRequest({ title_en: 'Only English' }));
      expect(res.status).toBe(400);
      expect(addProduct).not.toHaveBeenCalled();
    });

    it('creates a product, revalidates cache, and returns 201', async () => {
      vi.mocked(getSession).mockResolvedValue(adminSession);
      const created = { ...validProduct, createdAt: '2026-01-01', isPublished: true };
      vi.mocked(addProduct).mockResolvedValue(created as any);

      const res = await POST(mockRequest(validProduct));
      expect(res.status).toBe(201);
      expect(await res.json()).toEqual(created);
      expect(revalidateTag).toHaveBeenCalledWith('products', { expire: 0 });
      // createdAt must be assigned server-side, not taken from the client.
      const passed = vi.mocked(addProduct).mock.calls[0][0];
      expect(typeof passed.createdAt).toBe('string');
    });

    it('returns 409 when the requested bestSellerRank is already taken', async () => {
      vi.mocked(getSession).mockResolvedValue(adminSession);
      vi.mocked(addProduct).mockRejectedValue(new BestSellerRankConflictError(1));

      const res = await POST(mockRequest({ ...validProduct, bestSellerRank: 1 }));
      expect(res.status).toBe(409);
    });

    // The store refuses a title over 255 characters of text (it used to cut
    // it mid-tag). The admin must see WHICH field, not a bare 500.
    it('passes the store\'s "too long" refusal through as a 400 naming the field, revalidating nothing', async () => {
      vi.mocked(getSession).mockResolvedValue(adminSession);
      const { RichTextTooLongError } = await import('@/app/lib/richTextLimits');
      vi.mocked(addProduct).mockRejectedValue(
        new RichTextTooLongError('ชื่อสินค้า (ภาษาไทย) ต้องมีความยาวไม่เกิน 255 ตัวอักษร')
      );

      const res = await POST(mockRequest(validProduct));
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe('ชื่อสินค้า (ภาษาไทย) ต้องมีความยาวไม่เกิน 255 ตัวอักษร');
      expect(revalidateTag).not.toHaveBeenCalled();
    });

    // /create-product sends `supplierIds` (the suppliers picked on the form) and addProduct writes them to
    // product_suppliers — but the route used to build its own object and leave them out, so a new product lost them.
    describe('the suppliers picked on the form', () => {
      beforeEach(() => {
        vi.mocked(getSession).mockResolvedValue(adminSession);
        vi.mocked(addProduct).mockReset();
        vi.mocked(addProduct).mockImplementation(async (p) => ({ ...p }) as never);
      });
      const idsPassed = () => vi.mocked(addProduct).mock.calls[0][0].supplierIds;

      it('reach addProduct, in the order picked', async () => {
        const res = await POST(mockRequest({ ...validProduct, supplierIds: ['sup-b', 'sup-a'] }));
        expect(res.status).toBe(201);
        expect(idsPassed()).toEqual(['sup-b', 'sup-a']);
      });

      it('keep only non-empty strings, each once — a duplicate would break the primary key', async () => {
        await POST(mockRequest({ ...validProduct, supplierIds: ['sup-a', '', 5, null, 'sup-b', 'sup-a', { id: 'x' }, ['sup-c'], 'sup-b'] }));
        expect(idsPassed()).toEqual(['sup-a', 'sup-b']);
      });

      it.each([
        ['absent', undefined],
        ['a string', 'sup-a'],
        ['an object', { 0: 'sup-a' }],
        ['a number', 5],
        ['null', null],
      ])('are none when what was sent is %s', async (_label, value) => {
        await POST(mockRequest({ ...validProduct, supplierIds: value }));
        expect(idsPassed()).toEqual([]);
      });

      // A supplier deleted in another tab between picking and saving: the INSERT into product_suppliers fails on the
      // foreign key. addProduct runs in one transaction, so nothing is half saved — the admin just picks again.
      const MISSING_SUPPLIER = 'ผู้ขายที่เลือกไว้ถูกลบไปแล้ว กรุณาเลือกผู้ขายใหม่';
      const foreignKeyError = (code: string, text: string) =>
        Object.assign(new Error(text), { code, sqlMessage: text, errno: 1452 });

      it.each([
        ['ER_NO_REFERENCED_ROW_2', 'Cannot add or update a child row: a foreign key constraint fails (`db`.`product_suppliers`, CONSTRAINT `fk_ps_supplier` FOREIGN KEY (`supplierId`) REFERENCES `suppliers` (`id`) ON DELETE CASCADE)'],
        ['ER_NO_REFERENCED_ROW', 'Cannot add or update a child row: a foreign key constraint fails (`db`.`product_suppliers`, CONSTRAINT `fk_ps_supplier` FOREIGN KEY (`supplierId`) REFERENCES `suppliers` (`id`))'],
      ])('a supplier deleted meanwhile (%s) is a 400 that says so, revalidating nothing', async (code, text) => {
        vi.mocked(addProduct).mockRejectedValue(foreignKeyError(code, text));
        const res = await POST(mockRequest({ ...validProduct, supplierIds: ['sup-gone'] }));
        expect(res.status).toBe(400);
        expect((await res.json()).error).toBe(MISSING_SUPPLIER);
        expect(revalidateTag).not.toHaveBeenCalled();
      });

      it('the driver\'s message alone (no sqlMessage) naming the table is enough', async () => {
        const error = Object.assign(new Error('Cannot add or update a child row (`product_suppliers`)'), { code: 'ER_NO_REFERENCED_ROW_2' });
        vi.mocked(addProduct).mockRejectedValue(error);
        const res = await POST(mockRequest({ ...validProduct, supplierIds: ['sup-gone'] }));
        expect(res.status).toBe(400);
        expect((await res.json()).error).toBe(MISSING_SUPPLIER);
      });

      // products.categoryId has a foreign key too (fk_product_category): that failure is not about the suppliers and must
      // not be reported as if it were.
      it('a foreign-key failure on the category (or one that names no table) is NOT called a deleted supplier', async () => {
        const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
        try {
          for (const text of [
            'Cannot add or update a child row: a foreign key constraint fails (`db`.`products`, CONSTRAINT `fk_product_category` FOREIGN KEY (`categoryId`) REFERENCES `product_categories` (`id`) ON DELETE RESTRICT)',
            'Cannot add or update a child row: a foreign key constraint fails',
          ]) {
            vi.mocked(addProduct).mockRejectedValue(foreignKeyError('ER_NO_REFERENCED_ROW_2', text));
            const res = await POST(mockRequest({ ...validProduct, supplierIds: ['sup-a'] }));
            expect(res.status).toBe(500);
            expect((await res.json()).error).not.toBe(MISSING_SUPPLIER);
          }
        } finally {
          logged.mockRestore();
        }
        expect(revalidateTag).not.toHaveBeenCalled();
      });

      it('another database error is still a 500', async () => {
        const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
        try {
          vi.mocked(addProduct).mockRejectedValue(Object.assign(new Error('product_suppliers is gone'), { code: 'ER_NO_SUCH_TABLE' }));
          const res = await POST(mockRequest({ ...validProduct, supplierIds: ['sup-a'] }));
          expect(res.status).toBe(500);
        } finally {
          logged.mockRestore();
        }
      });
    });
  });
});
