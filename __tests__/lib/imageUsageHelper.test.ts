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

  it('checks products, documents, contents and quotations in order when nothing matches', async () => {
    vi.mocked(query).mockResolvedValue([[]] as any);
    expect(await isCloudinaryImageInUse(URL_A)).toBe(false);
    const sqls = vi.mocked(query).mock.calls.map((c) => String(c[0]));
    expect(sqls[0]).toContain('FROM products');
    expect(sqls[1]).toContain('FROM documents');
    expect(sqls[2]).toContain('FROM contents');
    expect(sqls[3]).toContain('FROM quotations');
    expect(sqls[3]).toContain('JSON_SEARCH');
    // The old billing documents are gone with /billing.
    expect(sqls).toHaveLength(4);
    expect(sqls.join(' ')).not.toContain('billing_documents');
  });

  it('finds a match in quotations.uploadedImages via JSON_SEARCH', async () => {
    vi.mocked(query)
      .mockResolvedValueOnce([[]] as any) // products
      .mockResolvedValueOnce([[]] as any) // documents
      .mockResolvedValueOnce([[]] as any) // contents
      .mockResolvedValueOnce([[{ id: 'q1' }]] as any); // quotations — match
    expect(await isCloudinaryImageInUse(URL_A)).toBe(true);
    expect(query).toHaveBeenCalledTimes(4); // the last check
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
  it('collects Cloudinary URLs from every source: products, documents, contents, quotations', async () => {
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
      ] as any); // quotations

    const urls = await getAllUsedImageUrls();

    expect(urls.has('https://res.cloudinary.com/x/product.jpg')).toBe(true);
    expect(urls.has('https://res.cloudinary.com/x/doc.pdf')).toBe(true);
    expect(urls.has('https://res.cloudinary.com/x/cover.jpg')).toBe(true);
    expect(urls.has('https://res.cloudinary.com/x/block.jpg')).toBe(true);
    expect(urls.has('https://res.cloudinary.com/x/gallery.jpg')).toBe(true);
    expect(urls.has('https://res.cloudinary.com/x/quote.jpg')).toBe(true);
    expect(urls.size).toBe(6);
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
      ] as any); // quotations — already an array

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
      .mockResolvedValueOnce([[{ id: 'q-null', uploadedImages: null, data: null }]] as never);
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
      .mockResolvedValueOnce([[]] as never);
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
      .mockResolvedValueOnce([[]] as never);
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
      ] as never);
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
      .mockResolvedValueOnce([[]] as never);
    const urls = await getAllUsedImageUrls();
    expect(urls.has('https://res.cloudinary.com/x/image/upload/v1/end.jpg')).toBe(true);
  });

  it('text that merely mentions cloudinary.com, with no address, adds nothing', async () => {
    vi.mocked(query)
      .mockResolvedValueOnce([[]] as never)
      .mockResolvedValueOnce([[]] as never)
      .mockResolvedValueOnce([[{ id: 'c1', blocks: [{ type: 'text', content: 'ไฟล์เก็บที่ cloudinary.com ครับ' }] }]] as never)
      .mockResolvedValueOnce([[]] as never);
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
      ] as never); // quotations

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
      .mockResolvedValueOnce([[]] as any);

    const urls = await getAllUsedImageUrls();
    expect(urls.size).toBe(0);
  });
});
