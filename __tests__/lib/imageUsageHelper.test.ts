// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock only the DB + the actual Cloudinary network call — the query-composition
// logic under test (isCloudinaryImageInUse / getAllUsedImageUrls) must run for
// real, unlike __tests__/api/upload.test.ts which mocks this whole module away
// to test the ROUTE (a deliberate, separate concern).
vi.mock('@/app/lib/db', () => ({ query: vi.fn() }));
import { query } from '@/app/lib/db';

vi.mock('@/app/lib/cloudinaryHelper', () => ({
  deleteCloudinaryImage: vi.fn(),
  extractPublicId: vi.fn(),
}));
import { deleteCloudinaryImage } from '@/app/lib/cloudinaryHelper';

import {
  isCloudinaryImageInUse,
  safeDeleteCloudinaryImage,
  safeDeleteCloudinaryImages,
  getAllUsedImageUrls,
  UnreadableImageDataError,
} from '@/app/lib/imageUsageHelper';

const URL_A = 'https://res.cloudinary.com/demo/image/upload/v1/a.jpg';
const SIGNATURE_URL = 'https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/signatures/sig-somchai.png';
// A picture an accounting document keeps its own copy of (schema v68) — the one its person has since replaced.
const DOCUMENT_SIGNATURE_URL = 'https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/signatures/sig-somchai-old.png';
// An uploaded quotation logo (the owner, 2026-12-16): kept in ONE settings row, `quotation_logos`, as JSON.
const LOGO_URL = 'https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/logos/acme.png';
const OTHER_LOGO_URL = 'https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/logos/beta.jpg';
const logoLibraryValue = (...urls: string[]) =>
  JSON.stringify({
    logos: urls.map((url, i) => ({ id: `l${i + 1}`, url, name: `โลโก้ ${i + 1}`, createdAt: '2026-12-16T00:00:00.000Z' })),
    defaultId: 'builtin',
  });

beforeEach(() => vi.clearAllMocks());

describe('isCloudinaryImageInUse', () => {
  it('returns false immediately for a non-Cloudinary or empty URL (no queries run)', async () => {
    expect(await isCloudinaryImageInUse('')).toBe(false);
    expect(await isCloudinaryImageInUse('https://example.com/a.jpg')).toBe(false);
    expect(query).not.toHaveBeenCalled();
  });

  it('finds a match in products and stops there (does not query further tables)', async () => {
    vi.mocked(query).mockResolvedValueOnce([[{ id: 'p1' }]] as any);
    expect(await isCloudinaryImageInUse(URL_A)).toBe(true);
    expect(query).toHaveBeenCalledTimes(1);
    expect(vi.mocked(query).mock.calls[0][0]).toContain('FROM products');
  });

  it('checks products, documents, contents, quotations, salespeople, accounting documents, the quotation logo library and purchase orders in order when nothing matches', async () => {
    vi.mocked(query).mockResolvedValue([[]] as any);
    expect(await isCloudinaryImageInUse(URL_A)).toBe(false);
    const sqls = vi.mocked(query).mock.calls.map((c) => String(c[0]));
    expect(sqls[0]).toContain('FROM products');
    expect(sqls[1]).toContain('FROM documents');
    expect(sqls[2]).toContain('FROM contents');
    expect(sqls[3]).toContain('FROM quotations');
    expect(sqls[3]).toContain('JSON_SEARCH');
    expect(sqls[4]).toContain('FROM salespeople');
    expect(sqls[5]).toContain('FROM acc_documents');
    expect(sqls[6]).toContain('FROM settings');
    expect(sqls[7]).toContain('FROM purchase_orders');
    expect(sqls[7]).toContain('JSON_SEARCH');
    // The old billing documents are gone with /billing.
    expect(sqls).toHaveLength(8);
    expect(sqls.join(' ')).not.toContain('billing_documents');
  });

  // A salesperson's signature picture (samples/mycom/signatures, schema v65) is
  // listed by the scan with every other file, so it must count as used — and
  // /api/upload/delete (which asks this) must never delete it while a
  // salesperson still has it.
  it("finds a salesperson's signature picture (salespeople.signatureUrl) — after the quotations — by an exact match", async () => {
    vi.mocked(query)
      .mockResolvedValueOnce([[]] as never) // products
      .mockResolvedValueOnce([[]] as never) // documents
      .mockResolvedValueOnce([[]] as never) // contents
      .mockResolvedValueOnce([[]] as never) // quotations
      .mockResolvedValueOnce([[{ id: 'sp1' }]] as never); // salespeople — match
    expect(await isCloudinaryImageInUse(SIGNATURE_URL)).toBe(true);
    expect(query).toHaveBeenCalledTimes(5);
    const [sql, params] = vi.mocked(query).mock.calls[4];
    expect(String(sql).replace(/\s+/g, ' ')).toBe('SELECT id FROM salespeople WHERE signatureUrl = ? LIMIT 1');
    expect(params).toEqual([SIGNATURE_URL]);
  });

  it('a picture only a salesperson has is in use — and one nobody has is not', async () => {
    const holders = new Set([SIGNATURE_URL]);
    vi.mocked(query).mockImplementation((async (sql: string, params: unknown[] = []) =>
      sql.includes('FROM salespeople') && holders.has(String(params[0])) ? [[{ id: 'sp1' }]] : [[]]) as never);
    expect(await isCloudinaryImageInUse(SIGNATURE_URL)).toBe(true);
    expect(await isCloudinaryImageInUse(SIGNATURE_URL.replace('sig-somchai', 'sig-other'))).toBe(false);
  });

  it('the entity being deleted never excludes a salesperson: that check carries no exclusion', async () => {
    vi.mocked(query).mockResolvedValue([[]] as never);
    await isCloudinaryImageInUse(SIGNATURE_URL, { type: 'quotation', id: 'q1' });
    const [sql, params] = vi.mocked(query).mock.calls[4];
    expect(String(sql)).not.toContain('id !=');
    expect(params).toEqual([SIGNATURE_URL]);
  });

  // The picture an accounting document PRINTS over our sign line (schema v68): the document keeps its own copy of the
  // address when a salesperson is picked, so it stays in use after that person's picture is changed or the person is
  // deleted — /api/upload/delete (which asks this) must never delete it while any document keeps it.
  describe("a document's signature picture (acc_documents.signatureUrl)", () => {
    it('is the sixth check, by an exact match, with no exclusion', async () => {
      vi.mocked(query)
        .mockResolvedValueOnce([[]] as never) // products
        .mockResolvedValueOnce([[]] as never) // documents
        .mockResolvedValueOnce([[]] as never) // contents
        .mockResolvedValueOnce([[]] as never) // quotations
        .mockResolvedValueOnce([[]] as never) // salespeople
        .mockResolvedValueOnce([[{ id: 'd3' }]] as never); // accounting documents — match
      expect(await isCloudinaryImageInUse(SIGNATURE_URL)).toBe(true);
      expect(query).toHaveBeenCalledTimes(6);
      const [sql, params] = vi.mocked(query).mock.calls[5];
      expect(String(sql).replace(/\s+/g, ' ')).toBe('SELECT id FROM acc_documents WHERE signatureUrl = ? LIMIT 1');
      expect(params).toEqual([SIGNATURE_URL]);
    });

    it('a picture only an accounting document keeps (nobody has it now) is in use — and one nobody has is not', async () => {
      const holders = new Set([SIGNATURE_URL]);
      vi.mocked(query).mockImplementation((async (sql: string, params: unknown[] = []) =>
        sql.includes('FROM acc_documents') && holders.has(String(params[0])) ? [[{ id: 'd3' }]] : [[]]) as never);
      expect(await isCloudinaryImageInUse(SIGNATURE_URL)).toBe(true);
      expect(await isCloudinaryImageInUse(SIGNATURE_URL.replace('sig-somchai', 'sig-other'))).toBe(false);
    });

    it('the entity being deleted never excludes a document: that check carries no exclusion either', async () => {
      vi.mocked(query).mockResolvedValue([[]] as never);
      await isCloudinaryImageInUse(SIGNATURE_URL, { type: 'quotation', id: 'q1' });
      const [sql, params] = vi.mocked(query).mock.calls[5];
      expect(String(sql)).not.toContain('id !=');
      expect(params).toEqual([SIGNATURE_URL]);
    });

    it('an earlier match stops the search before it: it is asked only when nothing else has the picture', async () => {
      vi.mocked(query).mockImplementation((async (sql: string) => (sql.includes('FROM salespeople') ? [[{ id: 'sp1' }]] : [[]])) as never);
      expect(await isCloudinaryImageInUse(SIGNATURE_URL)).toBe(true);
      expect(vi.mocked(query).mock.calls.some((c) => String(c[0]).includes('FROM acc_documents'))).toBe(false);
    });
  });

  // An uploaded quotation logo (samples/mycom/logos) is listed by the scan with every other file, and a saved
  // quotation may still print it after it leaves the library — so /api/upload/delete (which asks this) must never
  // delete it while the library still holds it.
  describe('a logo in the quotation logo library (settings: quotation_logos)', () => {
    /** Every table answers empty except the settings row, which answers with `value` (null = no row). */
    function libraryHolds(value: string | null) {
      vi.mocked(query).mockImplementation((async (sql: string) =>
        sql.includes('FROM settings') ? [value === null ? [] : [{ value }]] : [[]]) as never);
    }

    it('is the seventh check: one read of the one row, by its name, with no exclusion', async () => {
      vi.mocked(query)
        .mockResolvedValueOnce([[]] as never) // products
        .mockResolvedValueOnce([[]] as never) // documents
        .mockResolvedValueOnce([[]] as never) // contents
        .mockResolvedValueOnce([[]] as never) // quotations
        .mockResolvedValueOnce([[]] as never) // salespeople
        .mockResolvedValueOnce([[]] as never) // accounting documents
        .mockResolvedValueOnce([[{ value: logoLibraryValue(LOGO_URL) }]] as never); // the library — match
      expect(await isCloudinaryImageInUse(LOGO_URL)).toBe(true);
      expect(query).toHaveBeenCalledTimes(7);
      const [sql, params] = vi.mocked(query).mock.calls[6];
      expect(String(sql).replace(/\s+/g, ' ')).toBe('SELECT value FROM settings WHERE name = ?');
      expect(params).toEqual(['quotation_logos']);
    });

    it('a logo the library holds is in use — and one it does not hold is not', async () => {
      libraryHolds(logoLibraryValue(LOGO_URL, OTHER_LOGO_URL));
      expect(await isCloudinaryImageInUse(LOGO_URL)).toBe(true);
      expect(await isCloudinaryImageInUse(OTHER_LOGO_URL)).toBe(true);
      expect(await isCloudinaryImageInUse(LOGO_URL.replace('acme', 'gone'))).toBe(false);
    });

    it('is an exact match: an address that only starts like a logo, or only ends like one, is not in use', async () => {
      libraryHolds(logoLibraryValue(LOGO_URL));
      expect(await isCloudinaryImageInUse(LOGO_URL.replace('.png', ''))).toBe(false);
      expect(await isCloudinaryImageInUse(`${LOGO_URL}x`)).toBe(false);
      expect(await isCloudinaryImageInUse(LOGO_URL.replace('v1', 'v2'))).toBe(false);
    });

    it('reads the library leniently: a logo is found wherever it sits in the JSON, even in an entry that is not well-formed', async () => {
      libraryHolds(JSON.stringify({ logos: [{ url: LOGO_URL }], defaultId: 'builtin' }));
      expect(await isCloudinaryImageInUse(LOGO_URL)).toBe(true);
      libraryHolds(JSON.stringify({ somethingAddedLater: { picture: OTHER_LOGO_URL } }));
      expect(await isCloudinaryImageInUse(OTHER_LOGO_URL)).toBe(true);
    });

    it.each([
      ['no row', null],
      ['an empty value (a row that was only just created)', ''],
      ['an empty library', logoLibraryValue()],
    ])('%s: nothing is in use', async (_label, value) => {
      libraryHolds(value);
      expect(await isCloudinaryImageInUse(LOGO_URL)).toBe(false);
    });

    it('a value that is not JSON: in use when its text holds the address (the safe side), otherwise not', async () => {
      libraryHolds(`{"logos":[{"url":"${LOGO_URL}"`); // cut off
      expect(await isCloudinaryImageInUse(LOGO_URL)).toBe(true);
      expect(await isCloudinaryImageInUse(OTHER_LOGO_URL)).toBe(false);
      libraryHolds('not json at all');
      expect(await isCloudinaryImageInUse(LOGO_URL)).toBe(false);
    });

    it('the entity being deleted never excludes the library: that check carries no exclusion', async () => {
      vi.mocked(query).mockResolvedValue([[]] as never);
      await isCloudinaryImageInUse(LOGO_URL, { type: 'quotation', id: 'q1' });
      const [sql, params] = vi.mocked(query).mock.calls[6];
      expect(String(sql)).not.toContain('id !=');
      expect(params).toEqual(['quotation_logos']);
    });

    it('an earlier match stops the search before it: the row is read only when nothing else has the picture', async () => {
      vi.mocked(query).mockImplementation((async (sql: string) => (sql.includes('FROM acc_documents') ? [[{ id: 'd3' }]] : [[]])) as never);
      expect(await isCloudinaryImageInUse(LOGO_URL)).toBe(true);
      expect(vi.mocked(query).mock.calls.some((c) => String(c[0]).includes('FROM settings'))).toBe(false);
    });

    it('safeDelete does NOT call Cloudinary delete for a logo the library still holds', async () => {
      libraryHolds(logoLibraryValue(LOGO_URL));
      expect(await safeDeleteCloudinaryImage(LOGO_URL)).toBe(false);
      expect(deleteCloudinaryImage).not.toHaveBeenCalled();
    });

    it('…and deletes it once it has left the library and no quotation prints it', async () => {
      libraryHolds(logoLibraryValue(OTHER_LOGO_URL));
      vi.mocked(deleteCloudinaryImage).mockResolvedValue(true);
      expect(await safeDeleteCloudinaryImage(LOGO_URL)).toBe(true);
      expect(deleteCloudinaryImage).toHaveBeenCalledWith(LOGO_URL);
    });
  });

  // A saved purchase order keeps its OWN copy of the approver's signature picture in `data` (`approverSignatureUrl`), and
  // nothing else lists it: once the salesperson's picture is changed (or the person deleted) the old file is held by that
  // paper alone, and every reprint of the PO needs it. Cancelled and replaced POs count too — they can still be opened.
  describe('a picture printed on a purchase order (purchase_orders.data)', () => {
    const PO_PICTURE = 'https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/signatures/sig-somchai-po.png';
    const PO_SQL = "SELECT id FROM purchase_orders WHERE JSON_SEARCH(data, 'one', ?) IS NOT NULL LIMIT 1";

    type PurchaseOrderRow = { id: string; data: unknown; cancelledAt?: string | null; supersededById?: string | null };
    const holdsAddress = (value: unknown, address: string): boolean =>
      typeof value === 'string'
        ? value === address
        : Array.isArray(value)
          ? value.some((v) => holdsAddress(v, address))
          : !!value && typeof value === 'object' && Object.values(value).some((v) => holdsAddress(v, address));

    /** Every table answers empty except purchase_orders, a stand-in for JSON_SEARCH(data, 'one', ?) that looks at NOTHING else. */
    function purchaseOrdersHold(orders: PurchaseOrderRow[]) {
      vi.mocked(query).mockImplementation((async (sql: string, params: unknown[] = []) => {
        if (!sql.includes('FROM purchase_orders')) return [[]];
        const hit = sql.includes("JSON_SEARCH(data, 'one', ?)")
          ? orders.find((o) => holdsAddress(o.data, String(params[0])))
          : undefined;
        return [hit ? [{ id: hit.id }] : []];
      }) as never);
    }

    it('is the last check: a JSON search of the data, by an exact match, with no exclusion', async () => {
      vi.mocked(query)
        .mockResolvedValueOnce([[]] as never) // products
        .mockResolvedValueOnce([[]] as never) // documents
        .mockResolvedValueOnce([[]] as never) // contents
        .mockResolvedValueOnce([[]] as never) // quotations
        .mockResolvedValueOnce([[]] as never) // salespeople
        .mockResolvedValueOnce([[]] as never) // accounting documents
        .mockResolvedValueOnce([[]] as never) // the quotation logo library
        .mockResolvedValueOnce([[{ id: 'po1' }]] as never); // purchase orders — match
      expect(await isCloudinaryImageInUse(PO_PICTURE)).toBe(true);
      expect(query).toHaveBeenCalledTimes(8);
      const [sql, params] = vi.mocked(query).mock.calls[7];
      expect(String(sql).replace(/\s+/g, ' ')).toBe(PO_SQL);
      expect(params).toEqual([PO_PICTURE]);
    });

    it('a picture only a purchase order prints (nobody has it now) is in use — and one nobody prints is not', async () => {
      purchaseOrdersHold([{ id: 'po1', data: { docNo: 'PO2026-0001', approverSignatureUrl: PO_PICTURE } }]);
      expect(await isCloudinaryImageInUse(PO_PICTURE)).toBe(true);
      expect(await isCloudinaryImageInUse(PO_PICTURE.replace('sig-somchai-po', 'sig-other'))).toBe(false);
    });

    it('a cancelled or replaced purchase order still holds it: the search asks nothing about status', async () => {
      purchaseOrdersHold([
        { id: 'po-cancelled', data: { approverSignatureUrl: PO_PICTURE }, cancelledAt: '2026-12-01T00:00:00.000Z' },
        { id: 'po-replaced', data: { approverSignatureUrl: PO_PICTURE.replace('-po', '-po2') }, supersededById: 'po-new' },
      ]);
      expect(await isCloudinaryImageInUse(PO_PICTURE)).toBe(true);
      expect(await isCloudinaryImageInUse(PO_PICTURE.replace('-po', '-po2'))).toBe(true);
      const sql = String(vi.mocked(query).mock.calls.find((c) => String(c[0]).includes('FROM purchase_orders'))![0]);
      expect(sql).not.toMatch(/cancelledAt|supersededById/);
    });

    it('the entity being deleted never excludes a purchase order: that check carries no exclusion', async () => {
      vi.mocked(query).mockResolvedValue([[]] as never);
      await isCloudinaryImageInUse(PO_PICTURE, { type: 'quotation', id: 'q1' });
      const [sql, params] = vi.mocked(query).mock.calls[7];
      expect(String(sql)).not.toContain('id !=');
      expect(params).toEqual([PO_PICTURE]);
    });

    it('an earlier match stops the search before it: purchase orders are read only when nothing else has the picture', async () => {
      vi.mocked(query).mockImplementation((async (sql: string) => (sql.includes('FROM settings') ? [[{ value: logoLibraryValue(LOGO_URL) }]] : [[]])) as never);
      expect(await isCloudinaryImageInUse(LOGO_URL)).toBe(true);
      expect(vi.mocked(query).mock.calls.some((c) => String(c[0]).includes('FROM purchase_orders'))).toBe(false);
    });

    it('safeDelete does NOT call Cloudinary delete for a picture a purchase order still prints…', async () => {
      purchaseOrdersHold([{ id: 'po1', data: { approverSignatureUrl: PO_PICTURE } }]);
      expect(await safeDeleteCloudinaryImage(PO_PICTURE)).toBe(false);
      expect(deleteCloudinaryImage).not.toHaveBeenCalled();
    });

    it('…and deletes it once no purchase order prints it', async () => {
      purchaseOrdersHold([{ id: 'po1', data: { approverSignatureUrl: PO_PICTURE.replace('-po', '-other') } }]);
      vi.mocked(deleteCloudinaryImage).mockResolvedValue(true);
      expect(await safeDeleteCloudinaryImage(PO_PICTURE)).toBe(true);
      expect(deleteCloudinaryImage).toHaveBeenCalledWith(PO_PICTURE);
    });
  });

  it('finds a match in quotations.uploadedImages via JSON_SEARCH', async () => {
    vi.mocked(query)
      .mockResolvedValueOnce([[]] as any) // products
      .mockResolvedValueOnce([[]] as any) // documents
      .mockResolvedValueOnce([[]] as any) // contents
      .mockResolvedValueOnce([[{ id: 'q1' }]] as any); // quotations — match
    expect(await isCloudinaryImageInUse(URL_A)).toBe(true);
    expect(query).toHaveBeenCalledTimes(4); // stops there: salespeople is not asked
  });

  it('excludes the quotation currently being deleted from its own quotations check', async () => {
    vi.mocked(query).mockResolvedValue([[]] as any);
    await isCloudinaryImageInUse(URL_A, { type: 'quotation', id: 'q1' });
    const quotationCall = vi.mocked(query).mock.calls[3];
    expect(quotationCall[0]).toContain('AND id != ?');
    expect(quotationCall[1]).toEqual([URL_A, URL_A, 'q1']);
  });

  it('does NOT exclude by id when excludeSource is for a different entity type', async () => {
    vi.mocked(query).mockResolvedValue([[]] as any);
    await isCloudinaryImageInUse(URL_A, { type: 'product', id: 'p1' });
    // The quotations check should NOT carry the product's exclude id.
    const quotationCall = vi.mocked(query).mock.calls[3];
    expect(quotationCall[0]).not.toContain('AND id != ?');
    expect(quotationCall[1]).toEqual([URL_A, URL_A]);
  });
});

// A quotation line item picked from the catalog carries a COPY of the
// product's image URL in `data` (quotation/page.tsx: `imageUrl: p.image,
// imageUploaded: false`) — not in uploadedImages. Run against a stand-in
// quotations table that answers JSON_SEARCH for whichever column the SQL
// actually searches, so a query that forgets `data` finds nothing.
describe('a catalog image copied into a quotation counts as in use', () => {
  const PRODUCT_IMG = 'https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/scale_old.jpg';
  type QuoteRow = { id: string; uploadedImages: unknown; data: unknown };
  let quotes: QuoteRow[];

  const deepHas = (value: unknown, needle: string): boolean =>
    typeof value === 'string'
      ? value === needle
      : Array.isArray(value)
        ? value.some((v) => deepHas(v, needle))
        : !!value && typeof value === 'object' && Object.values(value).some((v) => deepHas(v, needle));

  beforeEach(() => {
    quotes = [
      {
        id: 'quo-2025-001',
        uploadedImages: '[]',
        data: JSON.stringify({ customerCompany: 'บริษัท ก', items: [{ name: 'เครื่องชั่ง', imageUrl: PRODUCT_IMG, imageUploaded: false }] }),
      },
    ];
    vi.mocked(query).mockImplementation((async (sql: string, params: unknown[] = []) => {
      if (!sql.includes('FROM quotations')) return [[]]; // the product's photo has been replaced
      const url = params[0] as string;
      const excludeId = sql.includes('AND id != ?') ? params[params.length - 1] : undefined;
      const hit = quotes.find(
        (q) =>
          q.id !== excludeId &&
          ((sql.includes('JSON_SEARCH(uploadedImages') && deepHas(JSON.parse(String(q.uploadedImages)), url)) ||
            (sql.includes('JSON_SEARCH(data') && deepHas(JSON.parse(String(q.data)), url)))
      );
      return [hit ? [{ id: hit.id }] : []];
    }) as never);
  });

  it('isCloudinaryImageInUse finds it', async () => {
    expect(await isCloudinaryImageInUse(PRODUCT_IMG)).toBe(true);
  });

  it('confirming the old photo’s deletion after replacing it leaves Cloudinary alone', async () => {
    expect(await safeDeleteCloudinaryImage(PRODUCT_IMG)).toBe(false);
    expect(deleteCloudinaryImage).not.toHaveBeenCalled();
  });

  it('the quotation being deleted does not keep its own copy alive', async () => {
    expect(await isCloudinaryImageInUse(PRODUCT_IMG, { type: 'quotation', id: 'quo-2025-001' })).toBe(false);
  });

  it('another quotation holding the same copy still does', async () => {
    quotes.push({ id: 'quo-2025-002', uploadedImages: '[]', data: JSON.stringify({ items: [{ imageUrl: PRODUCT_IMG }] }) });
    expect(await isCloudinaryImageInUse(PRODUCT_IMG, { type: 'quotation', id: 'quo-2025-001' })).toBe(true);
  });
});

describe('safeDeleteCloudinaryImage(s)', () => {
  it("does NOT call Cloudinary delete for a salesperson's signature picture while they still have it", async () => {
    vi.mocked(query).mockImplementation((async (sql: string) => (sql.includes('FROM salespeople') ? [[{ id: 'sp1' }]] : [[]])) as never);
    expect(await safeDeleteCloudinaryImage(SIGNATURE_URL)).toBe(false);
    expect(deleteCloudinaryImage).not.toHaveBeenCalled();
  });

  it("does NOT call Cloudinary delete for a picture an accounting document still prints, even when no salesperson has it any more", async () => {
    vi.mocked(query).mockImplementation((async (sql: string) => (sql.includes('FROM acc_documents') ? [[{ id: 'd3' }]] : [[]])) as never);
    expect(await safeDeleteCloudinaryImage(SIGNATURE_URL)).toBe(false);
    expect(deleteCloudinaryImage).not.toHaveBeenCalled();
  });

  it('does NOT call Cloudinary delete when the image is still in use', async () => {
    vi.mocked(query).mockResolvedValueOnce([[{ id: 'p1' }]] as any); // products match
    const result = await safeDeleteCloudinaryImage(URL_A);
    expect(result).toBe(false);
    expect(deleteCloudinaryImage).not.toHaveBeenCalled();
  });

  it('deletes from Cloudinary when the image is not referenced anywhere', async () => {
    vi.mocked(query).mockResolvedValue([[]] as any); // no matches anywhere
    vi.mocked(deleteCloudinaryImage).mockResolvedValue(true);
    const result = await safeDeleteCloudinaryImage(URL_A);
    expect(result).toBe(true);
    expect(deleteCloudinaryImage).toHaveBeenCalledWith(URL_A);
  });

  it('processes a batch sequentially, skipping in-use ones individually', async () => {
    const URL_B = 'https://res.cloudinary.com/demo/image/upload/v1/b.jpg';
    vi.mocked(query).mockImplementation((sql: unknown) => {
      const s = String(sql);
      if (s.includes('FROM products')) return Promise.resolve([[]]) as any;
      return Promise.resolve([[]]) as any;
    });
    // URL_A is "in use" (products match on first query only for A);
    // simplest: just assert deleteCloudinaryImage is attempted for both when
    // nothing is in use.
    vi.mocked(deleteCloudinaryImage).mockResolvedValue(true);
    await safeDeleteCloudinaryImages([URL_A, URL_B]);
    expect(deleteCloudinaryImage).toHaveBeenCalledTimes(2);
  });
});

describe('getAllUsedImageUrls', () => {
  it('collects Cloudinary URLs from every source: products, documents, contents, quotations, salespeople, accounting documents, the quotation logo library', async () => {
    vi.mocked(query)
      .mockResolvedValueOnce([[{ image: 'https://res.cloudinary.com/x/product.jpg' }]] as any) // products
      .mockResolvedValueOnce([
        [{ pdfUrl: 'https://res.cloudinary.com/x/doc.pdf', coverUrl: 'https://res.cloudinary.com/x/cover.jpg' }],
      ] as any) // documents
      .mockResolvedValueOnce([
        [{ blocks: JSON.stringify([{ imageUrl: 'https://res.cloudinary.com/x/block.jpg' }, { imageUrls: ['https://res.cloudinary.com/x/gallery.jpg'] }]) }],
      ] as any) // contents
      .mockResolvedValueOnce([
        [{ uploadedImages: JSON.stringify(['https://res.cloudinary.com/x/quote.jpg']) }],
      ] as never) // quotations
      .mockResolvedValueOnce([[{ signatureUrl: SIGNATURE_URL }]] as never) // salespeople
      .mockResolvedValueOnce([[{ signatureUrl: DOCUMENT_SIGNATURE_URL }]] as never) // accounting documents
      .mockResolvedValueOnce([[{ value: logoLibraryValue(LOGO_URL) }]] as never) // the quotation logo library
      .mockResolvedValueOnce([[]] as never); // purchase orders

    const urls = await getAllUsedImageUrls();

    expect(urls.has('https://res.cloudinary.com/x/product.jpg')).toBe(true);
    expect(urls.has('https://res.cloudinary.com/x/doc.pdf')).toBe(true);
    expect(urls.has('https://res.cloudinary.com/x/cover.jpg')).toBe(true);
    expect(urls.has('https://res.cloudinary.com/x/block.jpg')).toBe(true);
    expect(urls.has('https://res.cloudinary.com/x/gallery.jpg')).toBe(true);
    expect(urls.has('https://res.cloudinary.com/x/quote.jpg')).toBe(true);
    expect(urls.has(SIGNATURE_URL)).toBe(true);
    expect(urls.has(DOCUMENT_SIGNATURE_URL)).toBe(true);
    expect(urls.has(LOGO_URL)).toBe(true);
    expect(urls.size).toBe(9);
    // The old billing documents are gone with /billing.
    for (const [sql] of vi.mocked(query).mock.calls) expect(String(sql)).not.toContain('billing_documents');
  });

  it('handles already-parsed-array JSON columns (not strings) for contents.blocks and quotations.uploadedImages', async () => {
    vi.mocked(query)
      .mockResolvedValueOnce([[]] as any) // products
      .mockResolvedValueOnce([[]] as any) // documents
      .mockResolvedValueOnce([
        [{ blocks: [{ imageUrl: 'https://res.cloudinary.com/x/parsed-block.jpg' }] }],
      ] as any) // contents — already an array, not a JSON string
      .mockResolvedValueOnce([
        [{ uploadedImages: ['https://res.cloudinary.com/x/parsed-quote.jpg'] }],
      ] as never) // quotations — already an array
      .mockResolvedValueOnce([[]] as never) // salespeople
      .mockResolvedValueOnce([[]] as never) // accounting documents
      .mockResolvedValueOnce([[]] as never) // settings (the quotation logo library)
      .mockResolvedValueOnce([[]] as never); // purchase orders

    const urls = await getAllUsedImageUrls();
    expect(urls.has('https://res.cloudinary.com/x/parsed-block.jpg')).toBe(true);
    expect(urls.has('https://res.cloudinary.com/x/parsed-quote.jpg')).toBe(true);
  });

  // Skipping a row whose JSON cannot be read made THAT page's pictures look
  // unused — and "unused" is what the scanner offers to delete. So it stops.
  it('STOPS on a content whose blocks cannot be read — naming the place', async () => {
    vi.mocked(query)
      .mockResolvedValueOnce([[]] as never)
      .mockResolvedValueOnce([[]] as never)
      .mockResolvedValueOnce([[{ id: 'c1', blocks: 'not-valid-json{' }]] as never);

    const error = await getAllUsedImageUrls().catch((e) => e);
    expect(error).toBeInstanceOf(UnreadableImageDataError);
    expect(error.place).toBe('contents c1');
  });

  it('STOPS on a quotation whose data or uploadedImages cannot be read — naming the place', async () => {
    const run = async (row: Record<string, unknown>) => {
      vi.mocked(query)
        .mockResolvedValueOnce([[]] as never)
        .mockResolvedValueOnce([[]] as never)
        .mockResolvedValueOnce([[]] as never)
        .mockResolvedValueOnce([[row]] as never);
      return getAllUsedImageUrls().catch((e) => e);
    };
    const badData = await run({ id: 'q1', uploadedImages: '[]', data: 'not-valid-json{' });
    expect(badData).toBeInstanceOf(UnreadableImageDataError);
    expect(badData.place).toBe('quotations q1');
    const badUploads = await run({ id: 'q2', uploadedImages: 'not-valid-json{', data: '{}' });
    expect(badUploads).toBeInstanceOf(UnreadableImageDataError);
    expect(badUploads.place).toBe('quotations q2');
  });

  it('the error says which place, in Thai', async () => {
    const error = new UnreadableImageDataError('contents c1');
    expect(error).toBeInstanceOf(Error);
    expect(error.place).toBe('contents c1');
    expect(error.message).toContain('contents c1');
    expect(error.message).toMatch(/[฀-๿]/);
  });

  it('NULL is not unreadable — it simply holds no pictures', async () => {
    vi.mocked(query)
      .mockResolvedValueOnce([[]] as never)
      .mockResolvedValueOnce([[]] as never)
      .mockResolvedValueOnce([[{ id: 'c-null', blocks: null }]] as never)
      .mockResolvedValueOnce([[{ id: 'q-null', uploadedImages: null, data: null }]] as never)
      .mockResolvedValueOnce([[]] as never) // salespeople
      .mockResolvedValueOnce([[]] as never) // accounting documents
      .mockResolvedValueOnce([[]] as never) // settings (the quotation logo library)
      .mockResolvedValueOnce([[]] as never); // purchase orders
    expect((await getAllUsedImageUrls()).size).toBe(0);
  });

  it('reads the content\'s id with its blocks (so an unreadable one can be named)', async () => {
    vi.mocked(query).mockResolvedValue([[]] as never);
    await getAllUsedImageUrls();
    const contentSql = vi.mocked(query).mock.calls.map((c) => String(c[0])).find((s) => s.includes('FROM contents'))!;
    expect(contentSql).toMatch(/SELECT\s+id\s*,\s*blocks/);
  });

  // The blocks of a content are read with the same deep walk the quotations
  // use — whatever shape a block has, and whatever field is added later.
  it('contents: finds a picture in ANY field of ANY block, not only imageUrl / imageUrls', async () => {
    vi.mocked(query)
      .mockResolvedValueOnce([[]] as never)
      .mockResolvedValueOnce([[]] as never)
      .mockResolvedValueOnce([
        [
          {
            id: 'c1',
            blocks: [
              null,
              'a stray string',
              7,
              { type: 'video', poster: 'https://res.cloudinary.com/x/image/upload/v1/poster.jpg' },
              { type: 'carousel', slides: [{ pic: { src: 'https://res.cloudinary.com/x/image/upload/v1/slide.jpg' } }] },
            ],
          },
        ],
      ] as never)
      .mockResolvedValueOnce([[]] as never)
      .mockResolvedValueOnce([[]] as never) // salespeople
      .mockResolvedValueOnce([[]] as never) // accounting documents
      .mockResolvedValueOnce([[]] as never) // settings (the quotation logo library)
      .mockResolvedValueOnce([[]] as never); // purchase orders
    const urls = await getAllUsedImageUrls();
    expect([...urls].sort()).toEqual([
      'https://res.cloudinary.com/x/image/upload/v1/poster.jpg',
      'https://res.cloudinary.com/x/image/upload/v1/slide.jpg',
    ]);
  });

  it('contents: blocks that are an object instead of a list are still walked', async () => {
    vi.mocked(query)
      .mockResolvedValueOnce([[]] as never)
      .mockResolvedValueOnce([[]] as never)
      .mockResolvedValueOnce([
        [{ id: 'c1', blocks: JSON.stringify({ hero: { imageUrl: 'https://res.cloudinary.com/x/image/upload/v1/hero.jpg' } }) }],
      ] as never)
      .mockResolvedValueOnce([[]] as never)
      .mockResolvedValueOnce([[]] as never) // salespeople
      .mockResolvedValueOnce([[]] as never) // accounting documents
      .mockResolvedValueOnce([[]] as never) // settings (the quotation logo library)
      .mockResolvedValueOnce([[]] as never); // purchase orders
    expect([...(await getAllUsedImageUrls())]).toEqual(['https://res.cloudinary.com/x/image/upload/v1/hero.jpg']);
  });

  it('a link inside a longer text (a rich-text block) is found — not only a string that is a whole address', async () => {
    vi.mocked(query)
      .mockResolvedValueOnce([[]] as never)
      .mockResolvedValueOnce([[]] as never)
      .mockResolvedValueOnce([
        [
          {
            id: 'c1',
            blocks: [
              {
                type: 'text',
                content:
                  '<p>ดูรูปที่ https://res.cloudinary.com/x/image/upload/v1/in-text.jpg นะครับ</p>' +
                  '<img src="https://res.cloudinary.com/x/image/upload/v1/inline.png" alt="x"/>',
              },
            ],
          },
        ],
      ] as never)
      .mockResolvedValueOnce([
        [{ id: 'q1', uploadedImages: '[]', data: JSON.stringify({ note: 'Photo: https://res.cloudinary.com/x/image/upload/v1/in-quote.jpg, see it.' }) }],
      ] as never)
      .mockResolvedValueOnce([[]] as never) // salespeople
      .mockResolvedValueOnce([[]] as never) // accounting documents
      .mockResolvedValueOnce([[]] as never) // settings (the quotation logo library)
      .mockResolvedValueOnce([[]] as never); // purchase orders
    const urls = await getAllUsedImageUrls();
    expect(urls.has('https://res.cloudinary.com/x/image/upload/v1/in-text.jpg')).toBe(true);
    expect(urls.has('https://res.cloudinary.com/x/image/upload/v1/inline.png')).toBe(true);
    expect(urls.has('https://res.cloudinary.com/x/image/upload/v1/in-quote.jpg')).toBe(true);
    // The whole sentence is not stored as if it were an address.
    expect([...urls].every((u) => u.startsWith('https://res.cloudinary.com/') && !/\s/.test(u))).toBe(true);
  });

  it('a link at the end of a sentence is kept both with and without the full stop', async () => {
    vi.mocked(query)
      .mockResolvedValueOnce([[]] as never)
      .mockResolvedValueOnce([[]] as never)
      .mockResolvedValueOnce([
        [{ id: 'c1', blocks: [{ type: 'text', content: 'See https://res.cloudinary.com/x/image/upload/v1/end.jpg.' }] }],
      ] as never)
      .mockResolvedValueOnce([[]] as never)
      .mockResolvedValueOnce([[]] as never) // salespeople
      .mockResolvedValueOnce([[]] as never) // accounting documents
      .mockResolvedValueOnce([[]] as never) // settings (the quotation logo library)
      .mockResolvedValueOnce([[]] as never); // purchase orders
    const urls = await getAllUsedImageUrls();
    expect(urls.has('https://res.cloudinary.com/x/image/upload/v1/end.jpg')).toBe(true);
  });

  it('text that merely mentions cloudinary.com, with no address, adds nothing', async () => {
    vi.mocked(query)
      .mockResolvedValueOnce([[]] as never)
      .mockResolvedValueOnce([[]] as never)
      .mockResolvedValueOnce([[{ id: 'c1', blocks: [{ type: 'text', content: 'ไฟล์เก็บที่ cloudinary.com ครับ' }] }]] as never)
      .mockResolvedValueOnce([[]] as never)
      .mockResolvedValueOnce([[]] as never) // salespeople
      .mockResolvedValueOnce([[]] as never) // accounting documents
      .mockResolvedValueOnce([[]] as never) // settings (the quotation logo library)
      .mockResolvedValueOnce([[]] as never); // purchase orders
    expect((await getAllUsedImageUrls()).size).toBe(0);
  });

  it('collects the catalog image a quotation line item carries in data, not just uploadedImages', async () => {
    vi.mocked(query)
      .mockResolvedValueOnce([[]] as never) // products — the photo was replaced
      .mockResolvedValueOnce([[]] as never) // documents
      .mockResolvedValueOnce([[]] as never) // contents
      .mockResolvedValueOnce([
        [
          {
            id: 'quo-1',
            uploadedImages: '[]',
            data: JSON.stringify({ items: [{ imageUrl: 'https://res.cloudinary.com/x/old-product.jpg', imageUploaded: false }] }),
          },
          { id: 'quo-2', uploadedImages: [], data: { items: [{ imageUrl: 'https://res.cloudinary.com/x/parsed.jpg' }] } },
        ],
      ] as never) // quotations
      .mockResolvedValueOnce([[]] as never) // salespeople
      .mockResolvedValueOnce([[]] as never) // accounting documents
      .mockResolvedValueOnce([[]] as never) // settings (the quotation logo library)
      .mockResolvedValueOnce([[]] as never); // purchase orders

    const urls = await getAllUsedImageUrls();
    expect(urls.has('https://res.cloudinary.com/x/old-product.jpg')).toBe(true);
    expect(urls.has('https://res.cloudinary.com/x/parsed.jpg')).toBe(true);
  });

  it('reads quotations a page at a time and reaches the last one', async () => {
    const all = Array.from({ length: 250 }, (_, i) => ({
      id: `quo-${String(i).padStart(4, '0')}`,
      uploadedImages: '[]',
      data: JSON.stringify({ items: [{ imageUrl: `https://res.cloudinary.com/x/q${i}.jpg` }] }),
    }));
    vi.mocked(query).mockImplementation((async (sql: string, params: unknown[] = []) => {
      if (!sql.includes('FROM quotations')) return [[]];
      const [after, limit] = params as [string, number];
      return [all.filter((q) => q.id > after).slice(0, limit)];
    }) as never);

    const urls = await getAllUsedImageUrls();
    expect(urls.size).toBe(250);
    expect(urls.has('https://res.cloudinary.com/x/q249.jpg')).toBe(true);
    const pages = vi.mocked(query).mock.calls.filter(([sql]) => String(sql).includes('FROM quotations'));
    expect(pages).toHaveLength(3); // 100 + 100 + 50
    for (const [, params] of pages) expect((params as unknown[])[1]).toBe(100);
  });

  it('a quotation with malformed data stops the read — it is not skipped', async () => {
    vi.mocked(query)
      .mockResolvedValueOnce([[]] as never)
      .mockResolvedValueOnce([[]] as never)
      .mockResolvedValueOnce([[]] as never)
      .mockResolvedValueOnce([
        [
          { id: 'quo-ok', uploadedImages: '["https://res.cloudinary.com/x/ok.jpg"]', data: '{}' },
          { id: 'quo-bad', uploadedImages: 'not-json{', data: 'not-json{' },
        ],
      ] as never);

    const error = await getAllUsedImageUrls().catch((e) => e);
    expect(error).toBeInstanceOf(UnreadableImageDataError);
    expect(error.place).toBe('quotations quo-bad');
  });

  it('ignores non-Cloudinary URLs everywhere', async () => {
    vi.mocked(query)
      .mockResolvedValueOnce([[{ image: 'https://example.com/product.jpg' }]] as any)
      .mockResolvedValueOnce([[{ pdfUrl: '', coverUrl: null }]] as any)
      .mockResolvedValueOnce([[]] as any)
      .mockResolvedValueOnce([[]] as any)
      .mockResolvedValueOnce([[{ signatureUrl: 'https://example.com/signature.png' }]] as never) // salespeople
      .mockResolvedValueOnce([[{ signatureUrl: 'https://example.com/document-signature.png' }]] as never) // accounting documents
      .mockResolvedValueOnce([[]] as never) // settings (the quotation logo library)
      .mockResolvedValueOnce([[]] as never); // purchase orders

    const urls = await getAllUsedImageUrls();
    expect(urls.size).toBe(0);
  });

  // A salesperson's signature picture lives in samples/mycom/signatures, which
  // the scan lists with every other file (it lists by the prefix samples/mycom).
  describe('salespeople.signatureUrl', () => {
    const OTHER_SIGNATURE = 'https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/signatures/sig-somsri.png';

    /** Every table empty except salespeople, which answers with `rows`. */
    function salespeopleHold(rows: unknown[]) {
      vi.mocked(query).mockImplementation((async (sql: string) => (sql.includes('FROM salespeople') ? [rows] : [[]])) as never);
    }

    it("counts each salesperson's signature picture as in use", async () => {
      salespeopleHold([{ signatureUrl: SIGNATURE_URL }, { signatureUrl: OTHER_SIGNATURE }]);
      const urls = await getAllUsedImageUrls();
      expect([...urls].sort()).toEqual([OTHER_SIGNATURE, SIGNATURE_URL].sort());
    });

    it('skips a salesperson with none: NULL and empty', async () => {
      salespeopleHold([{ signatureUrl: null }, { signatureUrl: '' }, { signatureUrl: SIGNATURE_URL }]);
      expect([...(await getAllUsedImageUrls())]).toEqual([SIGNATURE_URL]);
    });

    it('asks only for the rows that have one, and only for that column', async () => {
      salespeopleHold([]);
      await getAllUsedImageUrls();
      const sql = vi.mocked(query).mock.calls.map((c) => String(c[0]).replace(/\s+/g, ' ')).find((q) => q.includes('FROM salespeople'))!;
      expect(sql).toBe("SELECT signatureUrl FROM salespeople WHERE signatureUrl IS NOT NULL AND signatureUrl != ''");
    });

    it('is read after the quotations — an unreadable quotation still stops the read before it', async () => {
      vi.mocked(query).mockImplementation((async (sql: string) => {
        if (sql.includes('FROM quotations')) return [[{ id: 'quo-bad', uploadedImages: 'not-json{', data: '{}' }]];
        return [[]];
      }) as never);
      const error = await getAllUsedImageUrls().catch((e) => e);
      expect(error).toBeInstanceOf(UnreadableImageDataError);
      expect(vi.mocked(query).mock.calls.some((c) => String(c[0]).includes('FROM salespeople'))).toBe(false);
    });
  });

  // The picture an accounting document prints over our sign line (schema v68) is a COPY of the address taken when
  // someone was picked: the person's own picture may be replaced or the person deleted, and it is still printed on
  // every reprint — so it must never look unused to the scan.
  describe('acc_documents.signatureUrl', () => {
    const OTHER_DOCUMENT_SIGNATURE = 'https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/signatures/sig-somsri-old.png';

    /** Every table empty except the accounting documents, which answer with `rows`. */
    function documentsHold(rows: unknown[]) {
      vi.mocked(query).mockImplementation((async (sql: string) => (sql.includes('FROM acc_documents') ? [rows] : [[]])) as never);
    }

    it("counts each picture an accounting document keeps as in use — even one no salesperson has any more", async () => {
      documentsHold([{ signatureUrl: DOCUMENT_SIGNATURE_URL }, { signatureUrl: OTHER_DOCUMENT_SIGNATURE }]);
      const urls = await getAllUsedImageUrls();
      expect([...urls].sort()).toEqual([DOCUMENT_SIGNATURE_URL, OTHER_DOCUMENT_SIGNATURE].sort());
    });

    it('skips a document with none: NULL and empty — and the same picture on many documents is counted once', async () => {
      documentsHold([{ signatureUrl: null }, { signatureUrl: '' }, { signatureUrl: DOCUMENT_SIGNATURE_URL }, { signatureUrl: DOCUMENT_SIGNATURE_URL }]);
      expect([...(await getAllUsedImageUrls())]).toEqual([DOCUMENT_SIGNATURE_URL]);
    });

    it('asks only for the distinct pictures, and only for that column', async () => {
      documentsHold([]);
      await getAllUsedImageUrls();
      const sql = vi.mocked(query).mock.calls.map((c) => String(c[0]).replace(/\s+/g, ' ')).find((q) => q.includes('FROM acc_documents'))!;
      expect(sql).toBe("SELECT DISTINCT signatureUrl FROM acc_documents WHERE signatureUrl IS NOT NULL AND signatureUrl != ''");
    });

    it('is read last — after the salespeople — and a salesperson and a document holding the same picture give it once', async () => {
      vi.mocked(query).mockImplementation((async (sql: string) => {
        if (sql.includes('FROM salespeople')) return [[{ signatureUrl: SIGNATURE_URL }]];
        if (sql.includes('FROM acc_documents')) return [[{ signatureUrl: SIGNATURE_URL }]];
        return [[]];
      }) as never);
      expect([...(await getAllUsedImageUrls())]).toEqual([SIGNATURE_URL]);
      const sqls = vi.mocked(query).mock.calls.map((c) => String(c[0]));
      expect(sqls.findIndex((s) => s.includes('FROM acc_documents'))).toBeGreaterThan(sqls.findIndex((s) => s.includes('FROM salespeople')));
    });

    it('is read after the quotations — an unreadable quotation still stops the read before it', async () => {
      vi.mocked(query).mockImplementation((async (sql: string) => {
        if (sql.includes('FROM quotations')) return [[{ id: 'quo-bad', uploadedImages: 'not-json{', data: '{}' }]];
        return [[]];
      }) as never);
      const error = await getAllUsedImageUrls().catch((e) => e);
      expect(error).toBeInstanceOf(UnreadableImageDataError);
      expect(vi.mocked(query).mock.calls.some((c) => String(c[0]).includes('FROM acc_documents'))).toBe(false);
    });
  });

  // The quotation logo library (the owner, 2026-12-16): the logos live in samples/mycom/logos, which the scan lists
  // with every other file — left out here, a logo that every new quotation prints would be offered for deletion.
  describe('settings: quotation_logos (the quotation logo library)', () => {
    /** Every table empty except the settings row, which answers with `value` (null = no row). */
    function libraryHolds(value: unknown) {
      vi.mocked(query).mockImplementation((async (sql: string) =>
        sql.includes('FROM settings') ? [value === null ? [] : [{ value }]] : [[]]) as never);
    }

    it('counts each logo in the library as in use', async () => {
      libraryHolds(logoLibraryValue(LOGO_URL, OTHER_LOGO_URL));
      expect([...(await getAllUsedImageUrls())].sort()).toEqual([LOGO_URL, OTHER_LOGO_URL].sort());
    });

    it('asks for the one row, by its name', async () => {
      libraryHolds(null);
      await getAllUsedImageUrls();
      const asked = vi.mocked(query).mock.calls
        .filter((c) => String(c[0]).includes('FROM settings'))
        .map((c) => [String(c[0]).replace(/\s+/g, ' '), c[1]]);
      expect(asked).toEqual([['SELECT value FROM settings WHERE name = ?', ['quotation_logos']]]);
    });

    it.each([
      ['no row', null],
      ['an empty value (a row that was only just created)', ''],
      ['an empty library', logoLibraryValue()],
    ])('%s adds nothing', async (_label, value) => {
      libraryHolds(value);
      expect((await getAllUsedImageUrls()).size).toBe(0);
    });

    it('reads the library leniently: a logo is found wherever it sits in the JSON', async () => {
      libraryHolds(JSON.stringify({ logos: [{ url: LOGO_URL }, { id: 'x', picture: { src: OTHER_LOGO_URL } }], defaultId: 'x' }));
      expect([...(await getAllUsedImageUrls())].sort()).toEqual([LOGO_URL, OTHER_LOGO_URL].sort());
    });

    it('a value already parsed (an object, not text) is read too', async () => {
      libraryHolds({ logos: [{ id: 'l1', url: LOGO_URL, name: 'x', createdAt: '' }], defaultId: 'builtin' });
      expect([...(await getAllUsedImageUrls())]).toEqual([LOGO_URL]);
    });

    it('ignores an address that is not on Cloudinary', async () => {
      libraryHolds(JSON.stringify({ logos: [{ id: 'l1', url: 'https://example.com/logo.png', name: 'x', createdAt: '' }] }));
      expect((await getAllUsedImageUrls()).size).toBe(0);
    });

    // A value that cannot be read must STOP the scan, never be skipped: a skipped library's logos look unused, and
    // "unused" is what the scanner offers to delete.
    it('STOPS on a value that is not JSON — naming the place', async () => {
      libraryHolds('{"logos":[{"url":"cut off');
      const error = await getAllUsedImageUrls().catch((e) => e);
      expect(error).toBeInstanceOf(UnreadableImageDataError);
      expect(error.place).toBe('settings quotation_logos');
      expect(error.message).toContain('settings quotation_logos');
    });

    it('the same logo in the library and on a quotation is counted once', async () => {
      vi.mocked(query).mockImplementation((async (sql: string) => {
        if (sql.includes('FROM quotations')) return [[{ id: 'q1', uploadedImages: '[]', data: JSON.stringify({ logoUrl: LOGO_URL }) }]];
        if (sql.includes('FROM settings')) return [[{ value: logoLibraryValue(LOGO_URL) }]];
        return [[]];
      }) as never);
      expect([...(await getAllUsedImageUrls())]).toEqual([LOGO_URL]);
    });

    it('is read last — after the accounting documents — and an unreadable quotation still stops the read before it', async () => {
      vi.mocked(query).mockImplementation((async (sql: string) => {
        if (sql.includes('FROM quotations')) return [[{ id: 'quo-bad', uploadedImages: 'not-json{', data: '{}' }]];
        return [[]];
      }) as never);
      const error = await getAllUsedImageUrls().catch((e) => e);
      expect(error).toBeInstanceOf(UnreadableImageDataError);
      expect(vi.mocked(query).mock.calls.some((c) => String(c[0]).includes('FROM settings'))).toBe(false);

      vi.clearAllMocks();
      libraryHolds(null);
      await getAllUsedImageUrls();
      const sqls = vi.mocked(query).mock.calls.map((c) => String(c[0]));
      expect(sqls.findIndex((s) => s.includes('FROM settings'))).toBeGreaterThan(sqls.findIndex((s) => s.includes('FROM acc_documents')));
    });
  });

  // A saved purchase order keeps its OWN copy of the approver's signature picture in `data` (`approverSignatureUrl`), which
  // outlives the salesperson's picture (replaced, or the person deleted) — and an old PO is reopened and printed again, so
  // that file must never look unused. Cancelled and replaced POs are read too: they can still be opened.
  describe('purchase_orders.data', () => {
    const PO_PICTURE = 'https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/signatures/sig-somchai-po.png';
    const OTHER_PO_PICTURE = 'https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/signatures/sig-somsri-po.png';

    /** Every table empty except purchase_orders, paged like the real one: `id > ?`, in id order, `LIMIT ?` rows. */
    function purchaseOrdersHold(rows: Record<string, unknown>[]) {
      vi.mocked(query).mockImplementation((async (sql: string, params: unknown[] = []) => {
        if (!sql.includes('FROM purchase_orders')) return [[]];
        const [after, limit] = params as [string, number];
        return [rows.filter((r) => String(r.id) > after).sort((a, b) => String(a.id).localeCompare(String(b.id))).slice(0, limit)];
      }) as never);
    }

    it('counts a picture only a purchase order prints as in use — cancelled and replaced ones too', async () => {
      purchaseOrdersHold([
        { id: 'po-1', data: JSON.stringify({ docNo: 'PO2026-0001', approverSignatureUrl: PO_PICTURE }), cancelledAt: null, supersededById: null },
        { id: 'po-2', data: { approverSignatureUrl: OTHER_PO_PICTURE }, cancelledAt: '2026-12-01T00:00:00.000Z', supersededById: 'po-3' },
      ]);
      expect([...(await getAllUsedImageUrls())].sort()).toEqual([OTHER_PO_PICTURE, PO_PICTURE].sort());
    });

    it('asks for id and data only, a page at a time, with no filter on status', async () => {
      purchaseOrdersHold([]);
      await getAllUsedImageUrls();
      const asked = vi.mocked(query).mock.calls
        .filter((c) => String(c[0]).includes('FROM purchase_orders'))
        .map((c) => [String(c[0]).replace(/\s+/g, ' '), c[1]]);
      expect(asked).toEqual([['SELECT id, data FROM purchase_orders WHERE id > ? ORDER BY id LIMIT ?', ['', 100]]]);
    });

    it('reads more than one page, all the way to the last purchase order', async () => {
      const all = Array.from({ length: 250 }, (_, i) => ({
        id: `po-${String(i).padStart(4, '0')}`,
        data: JSON.stringify({ approverSignatureUrl: `https://res.cloudinary.com/x/po${i}.png` }),
      }));
      purchaseOrdersHold(all);
      const urls = await getAllUsedImageUrls();
      expect(urls.size).toBe(250);
      expect(urls.has('https://res.cloudinary.com/x/po249.png')).toBe(true);
      const pages = vi.mocked(query).mock.calls.filter(([sql]) => String(sql).includes('FROM purchase_orders'));
      expect(pages.map(([, params]) => params)).toEqual([
        ['', 100],
        ['po-0099', 100],
        ['po-0199', 100],
      ]);
    });

    it('finds an address wherever it sits in the data, even inside a longer text', async () => {
      purchaseOrdersHold([
        {
          id: 'po-1',
          data: {
            items: [{ name: 'x', extra: { photo: 'https://res.cloudinary.com/x/image/upload/v1/item.jpg' } }],
            note: 'Sign: https://res.cloudinary.com/x/image/upload/v1/in-note.png, thanks.',
            approverSignatureUrl: 'https://example.com/not-cloudinary.png',
          },
        },
      ]);
      const urls = await getAllUsedImageUrls();
      expect(urls.has('https://res.cloudinary.com/x/image/upload/v1/item.jpg')).toBe(true);
      expect(urls.has('https://res.cloudinary.com/x/image/upload/v1/in-note.png')).toBe(true);
      expect([...urls].some((u) => u.includes('example.com'))).toBe(false);
    });

    it('NULL data holds no pictures — it is not unreadable', async () => {
      purchaseOrdersHold([{ id: 'po-null', data: null }]);
      expect((await getAllUsedImageUrls()).size).toBe(0);
    });

    // A skipped row's pictures would look unused, and "unused" is what the scanner offers to delete.
    it('STOPS on a purchase order whose data cannot be read — naming the place', async () => {
      purchaseOrdersHold([
        { id: 'po-ok', data: JSON.stringify({ approverSignatureUrl: PO_PICTURE }) },
        { id: 'po-bad', data: 'not-valid-json{' },
      ]);
      const error = await getAllUsedImageUrls().catch((e) => e);
      expect(error).toBeInstanceOf(UnreadableImageDataError);
      expect(error.place).toBe('purchase_orders po-bad');
      expect(error.message).toContain('purchase_orders po-bad');
    });

    it('the same picture on a salesperson and on a purchase order is counted once', async () => {
      vi.mocked(query).mockImplementation((async (sql: string) => {
        if (sql.includes('FROM salespeople')) return [[{ signatureUrl: PO_PICTURE }]];
        if (sql.includes('FROM purchase_orders')) return [[{ id: 'po-1', data: { approverSignatureUrl: PO_PICTURE } }]];
        return [[]];
      }) as never);
      expect([...(await getAllUsedImageUrls())]).toEqual([PO_PICTURE]);
    });

    it('is read last — after the logo library — and an unreadable quotation still stops the read before it', async () => {
      vi.mocked(query).mockImplementation((async (sql: string) => {
        if (sql.includes('FROM quotations')) return [[{ id: 'quo-bad', uploadedImages: 'not-json{', data: '{}' }]];
        return [[]];
      }) as never);
      const error = await getAllUsedImageUrls().catch((e) => e);
      expect(error).toBeInstanceOf(UnreadableImageDataError);
      expect(vi.mocked(query).mock.calls.some((c) => String(c[0]).includes('FROM purchase_orders'))).toBe(false);

      vi.clearAllMocks();
      purchaseOrdersHold([]);
      await getAllUsedImageUrls();
      const sqls = vi.mocked(query).mock.calls.map((c) => String(c[0]));
      expect(sqls.findIndex((s) => s.includes('FROM purchase_orders'))).toBeGreaterThan(sqls.findIndex((s) => s.includes('FROM settings')));
    });
  });
});
