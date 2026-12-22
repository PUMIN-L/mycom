// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock the DB layer. query() resolves to a tuple [rows, fields] for reads and
// [{ affectedRows, insertId }] for writes — set per-test below.
// updateContent snapshots the previous value via revisionStore before writing;
// stub it so it doesn't add a query the call-order assertions don't expect.
vi.mock('@/app/lib/revisionStore', () => ({ saveRevision: vi.fn() }));
import { saveRevision } from '@/app/lib/revisionStore';

// addContent/updateContent's productId-conflict check runs inside
// withTransaction — a single shared `conn` whose queries are scripted
// per-test (no matching productId row = FOR UPDATE finds nothing = no conflict).
const conn = { query: vi.fn() };
vi.mock('@/app/lib/db', () => ({
  query: vi.fn(),
  withTransaction: vi.fn(async (fn: (c: typeof conn) => Promise<unknown>) => fn(conn)),
  getDbConnection: vi.fn(),
}));
import { query } from '@/app/lib/db';

// getAllContentsMeta is wrapped in next/cache's unstable_cache (see
// contentStore.ts). Make it pass-through so each call re-runs the real query
// against the mock above — otherwise the second call in a test would be served
// the first call's cached rows.
vi.mock('next/cache', () => ({ unstable_cache: (fn: any) => fn }));

// NOTE: sanitizeHtml is deliberately NOT mocked. It is `server-only` (mocked to
// {} in setup.ts) but otherwise pure JS (sanitize-html), so we let the REAL
// sanitizer run and assert it strips <script> from stored/returned block HTML.
import {
  addContent,
  getContent,
  getAllContents,
  getAllContentsMeta,
  getContentImageIndex,
  getContentTextIndex,
  getContentByProductId,
  getContentsByProductId,
  deleteContent,
  updateContent,
  ContentProductConflictError,
} from '@/app/lib/contentStore';
import type { ContentBlock, ContentData } from '@/app/lib/contentStore';

const mockedQuery = vi.mocked(query);

// Helper: last SQL + params passed to query on a given (0-based) call.
const callArgs = (i = 0) => mockedQuery.mock.calls[i] as [string, unknown[]];
// An ISO-8601 timestamp — what updateContent stamps into contents.updatedAt.
const ISO = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}[.][0-9]{3}Z$/;

// addContent always runs its productId-conflict check first (via conn.query)
// before the INSERT — stub that check to "no conflict" and route conn.query
// calls to the same assertable shape the old tests used against `query`.
function stubNoConflict(insertResult: unknown = [{ affectedRows: 1 }]) {
  conn.query.mockReset();
  conn.query.mockImplementation(async (sql: string) => {
    if (sql.includes('SELECT id FROM contents WHERE productId')) return [[]];
    return insertResult;
  });
}
const connInsertCall = () =>
  conn.query.mock.calls.find((c) => (c[0] as string).includes('INSERT INTO contents')) as [string, unknown[]];

describe('contentStore', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('addContent', () => {
    const base: ContentData = {
      id: 'c-1',
      title: 'Hello',
      blocks: [{ id: 'b-1', type: 'text', content: '<p>ok</p>' }],
      createdAt: '2026-01-01T00:00:00Z',
      productId: 'p-9',
    };

    it('inserts with the correct SQL and params and returns sanitized content', async () => {
      stubNoConflict();

      const result = await addContent(base);

      const [sql, params] = connInsertCall();
      expect(sql).toContain('INSERT INTO contents');
      // Positional params: id, title, JSON(blocks), createdAt, productId.
      expect(params[0]).toBe('c-1');
      expect(params[1]).toBe('Hello');
      expect(typeof params[2]).toBe('string'); // blocks are JSON-stringified
      expect(params[3]).toBe('2026-01-01T00:00:00Z');
      expect(params[4]).toBe('p-9');

      // Returns the content with (sanitized) blocks.
      expect(result.id).toBe('c-1');
      expect(result.blocks[0].content).toContain('<p>ok</p>');
    });

    it('sanitizes rich-text HTML (strips <script>) before storing and returning', async () => {
      stubNoConflict();

      const result = await addContent({
        ...base,
        blocks: [
          { id: 'b-1', type: 'text', content: '<p>safe</p><script>alert(1)</script>' },
        ],
      });

      const storedJson = connInsertCall()[1][2] as string;
      expect(storedJson).not.toContain('<script>');
      expect(storedJson).not.toContain('alert(1)');
      expect(storedJson).toContain('<p>safe</p>');

      // Returned blocks are the same sanitized ones.
      expect(result.blocks[0].content).not.toContain('script');
      expect(result.blocks[0].content).toContain('<p>safe</p>');
    });

    it('leaves blocks without a `content` field untouched and defaults productId to null', async () => {
      stubNoConflict();

      const imageBlock = { id: 'img', type: 'image' as const, imageUrl: 'https://x/y.png' };
      const result = await addContent({
        id: 'c-2',
        title: 'NoProduct',
        blocks: [imageBlock],
        createdAt: '2026-02-02',
        // productId intentionally omitted
      });

      expect(connInsertCall()[1][4]).toBeNull(); // productId ?? null
      expect(result.blocks[0]).toEqual(imageBlock); // image block passes through unchanged
    });

    it('sanitizes and truncates a youtube block\'s URL instead of storing it raw', async () => {
      stubNoConflict();

      const result = await addContent({
        ...base,
        blocks: [
          { id: 'yt-1', type: 'youtube', youtubeUrl: '<b>https://youtu.be/dQw4w9WgXcQ</b>' + 'x'.repeat(600) },
        ],
      });

      const storedBlocks = JSON.parse(connInsertCall()[1][2] as string);
      expect(storedBlocks[0].youtubeUrl).not.toContain('<b>');
      expect(storedBlocks[0].youtubeUrl.length).toBe(500);
      expect(result.blocks[0].youtubeUrl).not.toContain('<b>');
    });

    it('leaves a youtube block with no youtubeUrl field untouched', async () => {
      stubNoConflict();

      const result = await addContent({
        ...base,
        blocks: [{ id: 'yt-1', type: 'youtube' }],
      });

      expect(result.blocks[0]).toEqual({ id: 'yt-1', type: 'youtube' });
    });

    // A picture's description (editor step 3.4): `imageAlt` on an image / text-image block, `imageAlts` (one per
    // picture, parallel to imageUrls) on a gallery. They become the pictures' alt text on the public page, so they
    // are plain text a client controls: tags stripped, trimmed, 200 characters at most, and anything that is not
    // the right shape is dropped rather than stored.
    describe('picture descriptions', () => {
      const PIC = 'https://res.cloudinary.com/demo/image/upload/v1/mycom/a.jpg';
      /** Saves one block; what the INSERT stored, and what addContent returned, for it. */
      async function save(block: ContentBlock) {
        stubNoConflict();
        const result = await addContent({ ...base, blocks: [block] });
        const stored = JSON.parse(connInsertCall()[1][2] as string)[0] as Record<string, unknown>;
        return { stored, returned: result.blocks[0] as unknown as Record<string, unknown> };
      }
      const asBlock = (b: Record<string, unknown>) => b as unknown as ContentBlock;

      it('imageAlt: tags are stripped and the text is trimmed', async () => {
        const { stored, returned } = await save({
          id: 'i', type: 'image', imageUrl: PIC,
          imageAlt: '  <b>เครื่องชั่ง</b> <script>alert(1)</script>  ',
        });
        expect(stored.imageAlt).toBe('เครื่องชั่ง');
        expect(returned.imageAlt).toBe('เครื่องชั่ง');
      });

      it('imageAlt: cut to 200 characters', async () => {
        const { stored } = await save({ id: 'i', type: 'image', imageUrl: PIC, imageAlt: 'ก'.repeat(300) });
        expect(stored.imageAlt).toBe('ก'.repeat(200));
      });

      it('imageAlt: a text-image block has it too, and "&" stays "&" (it is shown as text)', async () => {
        const { stored } = await save({ id: 'ti', type: 'text-image', imageUrl: PIC, imageAlt: 'A&B Co.' });
        expect(stored.imageAlt).toBe('A&B Co.');
      });

      it('imageAlt: an empty one stays an empty string', async () => {
        const { stored } = await save({ id: 'i', type: 'image', imageUrl: PIC, imageAlt: '   ' });
        expect(stored.imageAlt).toBe('');
      });

      it.each([[5], [null], [true], [{ a: 1 }], [['x']]])('imageAlt: %j is not text — the field is removed', async (value) => {
        const { stored, returned } = await save(asBlock({ id: 'i', type: 'image', imageUrl: PIC, imageAlt: value }));
        expect(stored).not.toHaveProperty('imageAlt');
        expect(returned).not.toHaveProperty('imageAlt');
        expect(stored.imageUrl).toBe(PIC); // the rest of the block is untouched
      });

      it('imageAlts: every description is cleaned the same way', async () => {
        const { stored, returned } = await save({
          id: 'g', type: 'gallery', imageUrls: [PIC, PIC, PIC], selectedImageIndex: 1,
          imageAlts: [' <i>ด้านหน้า</i> ', 'y'.repeat(250), '<script>evil()</script>'],
        });
        expect(stored.imageAlts).toEqual(['ด้านหน้า', 'y'.repeat(200), '']);
        expect(returned.imageAlts).toEqual(['ด้านหน้า', 'y'.repeat(200), '']);
        // The rest of the gallery is as it came.
        expect(stored.imageUrls).toEqual([PIC, PIC, PIC]);
        expect(stored.selectedImageIndex).toBe(1);
      });

      it('imageAlts: an element that is not text becomes an empty description (the places stay lined up)', async () => {
        const { stored } = await save(
          asBlock({ id: 'g', type: 'gallery', imageUrls: [PIC, PIC, PIC, PIC, PIC], imageAlts: ['a', 5, null, { x: 1 }, ['b']] })
        );
        expect(stored.imageAlts).toEqual(['a', '', '', '', '']);
      });

      it('imageAlts: at most 50 are kept', async () => {
        const { stored } = await save({
          id: 'g', type: 'gallery', imageUrls: [PIC],
          imageAlts: Array.from({ length: 60 }, (_, i) => `รูป ${i}`),
        });
        expect(stored.imageAlts).toHaveLength(50);
        expect((stored.imageAlts as string[])[49]).toBe('รูป 49');
      });

      it('imageAlts: an empty array stays an empty array', async () => {
        const { stored } = await save({ id: 'g', type: 'gallery', imageUrls: [PIC], imageAlts: [] });
        expect(stored.imageAlts).toEqual([]);
      });

      it.each([['text'], [5], [null], [{ 0: 'a' }], [true]])('imageAlts: %j is not an array — the field is removed', async (value) => {
        const { stored, returned } = await save(asBlock({ id: 'g', type: 'gallery', imageUrls: [PIC], imageAlts: value }));
        expect(stored).not.toHaveProperty('imageAlts');
        expect(returned).not.toHaveProperty('imageAlts');
        expect(stored.imageUrls).toEqual([PIC]);
      });

      it('a block with neither field is stored without them', async () => {
        const { stored } = await save({ id: 'g', type: 'gallery', imageUrls: [PIC] });
        expect(stored).not.toHaveProperty('imageAlt');
        expect(stored).not.toHaveProperty('imageAlts');
      });
    });

    // A spec table (editor step 4.1): `specRows` on a "spec-table" block — the rows of a two-column table, shown as
    // TEXT on the public page. Plain text a client controls: tags stripped, trimmed, a label cut to 200 characters, a
    // value to 500, at most 200 rows, and anything of the wrong shape is cleaned to an empty row or dropped.
    describe('spec tables', () => {
      const asBlock = (b: Record<string, unknown>) => b as unknown as ContentBlock;
      /** Saves one spec table; what the INSERT stored, and what addContent returned, for it. */
      async function save(specRows: unknown, extra: Record<string, unknown> = {}) {
        stubNoConflict();
        const result = await addContent({ ...base, blocks: [asBlock({ id: 'sp', type: 'spec-table', specRows, ...extra })] });
        const stored = JSON.parse(connInsertCall()[1][2] as string)[0] as Record<string, unknown>;
        return { stored, returned: result.blocks[0] as unknown as Record<string, unknown> };
      }

      it('rows of { label, value } are stored as they are, a heading with heading: true', async () => {
        const rows = [
          { label: 'ข้อมูลทั่วไป', value: '', heading: true },
          { label: 'พิกัดน้ำหนัก', value: '220 g' },
          { label: 'ความละเอียด', value: '0.001 g' },
        ];
        const { stored, returned } = await save(rows, { spacingBelow: 24 });
        expect(stored.specRows).toEqual(rows);
        expect(returned.specRows).toEqual(rows);
        // The rest of the block is as it came.
        expect(stored).toMatchObject({ id: 'sp', type: 'spec-table', spacingBelow: 24 });
      });

      it('tags are stripped and the texts are trimmed', async () => {
        const { stored, returned } = await save([
          { label: '  <b>พิกัด</b> ', value: ' <i>220</i> g <script>alert(1)</script> ' },
          { label: '<script>evil()</script>', value: '<img src=x onerror=alert(1)>' },
        ]);
        expect(stored.specRows).toEqual([
          { label: 'พิกัด', value: '220 g' },
          { label: '', value: '' },
        ]);
        expect(returned.specRows).toEqual(stored.specRows);
        expect(JSON.stringify(stored)).not.toContain('<script');
        expect(JSON.stringify(stored)).not.toContain('onerror');
      });

      it('characters that look like markup stay characters: "A&D <5 g>" is kept', async () => {
        const { stored } = await save([{ label: 'A&D', value: '<5 g> & 2 < 3' }]);
        expect(stored.specRows).toEqual([{ label: 'A&D', value: '<5 g> & 2 < 3' }]);
      });

      it('a label is cut to 200 characters and a value to 500', async () => {
        const { stored } = await save([{ label: 'ก'.repeat(300), value: 'ข'.repeat(700) }]);
        expect(stored.specRows).toEqual([{ label: 'ก'.repeat(200), value: 'ข'.repeat(500) }]);
      });

      it('at most 200 rows are kept', async () => {
        const many = Array.from({ length: 250 }, (_, i) => ({ label: `ข้อ ${i}`, value: `ค่า ${i}` }));
        const { stored } = await save(many);
        expect(stored.specRows).toHaveLength(200);
        expect((stored.specRows as Array<{ label: string }>)[199].label).toBe('ข้อ 199');
      });

      it('heading is kept only when it is exactly true, and a heading\'s value is emptied', async () => {
        const { stored } = await save([
          { label: 'a', value: 'v', heading: true },
          { label: 'b', value: 'v', heading: 'true' },
          { label: 'c', value: 'v', heading: 1 },
          { label: 'd', value: 'v', heading: false },
          { label: 'e', value: 'v', heading: null },
          { label: 'f', value: 'v' },
        ]);
        expect(stored.specRows).toEqual([
          { label: 'a', value: '', heading: true },
          { label: 'b', value: 'v' },
          { label: 'c', value: 'v' },
          { label: 'd', value: 'v' },
          { label: 'e', value: 'v' },
          { label: 'f', value: 'v' },
        ]);
        expect(stored.specRows).not.toContainEqual(expect.objectContaining({ heading: false }));
      });

      it('a row that is not an object becomes an empty row (the places stay lined up)', async () => {
        const { stored } = await save([5, null, 'text', ['a', 'b'], undefined, true, { label: 'k', value: 'v' }]);
        expect(stored.specRows).toEqual([
          { label: '', value: '' },
          { label: '', value: '' },
          { label: '', value: '' },
          { label: '', value: '' },
          { label: '', value: '' },
          { label: '', value: '' },
          { label: 'k', value: 'v' },
        ]);
      });

      it('a label or a value that is not text becomes empty', async () => {
        const { stored } = await save([
          { label: 5, value: { a: 1 } },
          { label: null, value: ['x'] },
          { label: 'only label' },
          { value: 'only value' },
          {},
        ]);
        expect(stored.specRows).toEqual([
          { label: '', value: '' },
          { label: '', value: '' },
          { label: 'only label', value: '' },
          { label: '', value: 'only value' },
          { label: '', value: '' },
        ]);
      });

      it('an empty list stays an empty list', async () => {
        const { stored } = await save([]);
        expect(stored.specRows).toEqual([]);
      });

      it.each([['text'], [5], [null], [{ 0: { label: 'a', value: 'b' } }], [true]])(
        'specRows: %j is not an array — the field is removed',
        async (value) => {
          const { stored, returned } = await save(value);
          expect(stored).not.toHaveProperty('specRows');
          expect(returned).not.toHaveProperty('specRows');
          expect(stored).toMatchObject({ id: 'sp', type: 'spec-table' });
        }
      );

      it('a block without specRows is stored without them', async () => {
        stubNoConflict();
        await addContent({ ...base, blocks: [{ id: 'sp', type: 'spec-table' }] });
        const stored = JSON.parse(connInsertCall()[1][2] as string)[0] as Record<string, unknown>;
        expect(stored).not.toHaveProperty('specRows');
      });

      it('the rows the caller passed in are not changed', async () => {
        const rows = [{ label: ' <b>a</b> ', value: ' b ' }];
        await save(rows);
        expect(rows).toEqual([{ label: ' <b>a</b> ', value: ' b ' }]);
      });
    });

    it('rejects when the product already has a DIFFERENT content linked (race-safe check)', async () => {
      conn.query.mockReset();
      conn.query.mockImplementation(async (sql: string) => {
        if (sql.includes('SELECT id FROM contents WHERE productId')) return [[{ id: 'other-content' }]];
        return [{ affectedRows: 1 }];
      });

      await expect(addContent(base)).rejects.toThrow(ContentProductConflictError);
      expect(conn.query.mock.calls.some((c) => (c[0] as string).includes('INSERT INTO contents'))).toBe(false);
    });

    it('skips the conflict check entirely when no productId is given', async () => {
      stubNoConflict();
      await addContent({ ...base, productId: undefined });
      expect(
        conn.query.mock.calls.some((c) => (c[0] as string).includes('SELECT id FROM contents WHERE productId'))
      ).toBe(false);
    });
  });

  describe('getContent', () => {
    it('returns the mapped content, parsing blocks from a JSON string', async () => {
      const row = {
        id: 'c-1',
        title: 'T',
        blocks: JSON.stringify([{ id: 'b', type: 'text', content: '<p>hi</p>' }]),
        createdAt: '2026-01-01',
        productId: 'p-1',
      };
      mockedQuery.mockResolvedValue([[row]] as any);

      const result = await getContent('c-1');

      expect(callArgs(0)[0]).toContain('SELECT * FROM contents WHERE id = ?');
      expect(callArgs(0)[1]).toEqual(['c-1']);
      expect(result).toEqual({
        id: 'c-1',
        title: 'T',
        blocks: [{ id: 'b', type: 'text', content: '<p>hi</p>' }],
        createdAt: '2026-01-01',
        productId: 'p-1',
        updatedAt: null, // not edited since the column existed (v43)
      });
    });

    it('parses blocks when the driver returns an already-parsed object', async () => {
      const row = {
        id: 'c-1',
        title: 'T',
        blocks: [{ id: 'b', type: 'image', imageUrl: 'u' }], // already an array/object
        createdAt: '2026-01-01',
        productId: null,
      };
      mockedQuery.mockResolvedValue([[row]] as any);

      const result = await getContent('c-1');
      expect(result?.blocks).toEqual([{ id: 'b', type: 'image', imageUrl: 'u' }]);
      expect(result?.productId).toBeNull(); // productId ?? null
    });

    it('treats a falsy blocks column as an empty array', async () => {
      mockedQuery.mockResolvedValue([[{ id: 'c', title: 'x', blocks: null, createdAt: 'd' }]] as any);
      const result = await getContent('c');
      expect(result?.blocks).toEqual([]);
      expect(result?.productId).toBeNull(); // missing productId -> null
    });

    it('degrades a CORRUPT blocks JSON to an empty list instead of throwing (one bad row must not 500 the page)', async () => {
      const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      mockedQuery.mockResolvedValue([
        [{ id: 'c1', title: 'T', blocks: 'not-valid-json{', createdAt: 't', productId: null }],
      ] as any);
      const result = await getContent('c1');
      expect(result?.blocks).toEqual([]);
      expect(errSpy).toHaveBeenCalled();
      errSpy.mockRestore();
    });

    it('degrades a non-array parsed blocks value to an empty list', async () => {
      mockedQuery.mockResolvedValue([
        [{ id: 'c1', title: 'T', blocks: '{"not":"an array"}', createdAt: 't', productId: null }],
      ] as any);
      const result = await getContent('c1');
      expect(result?.blocks).toEqual([]);
    });

    it('returns undefined when no row matches', async () => {
      mockedQuery.mockResolvedValue([[]] as any);
      expect(await getContent('missing')).toBeUndefined();
    });
  });

  describe('getAllContents', () => {
    it('maps every row (ordered by createdAt DESC)', async () => {
      const rows = [
        { id: 'a', title: 'A', blocks: JSON.stringify([{ id: '1', type: 'text' }]), createdAt: '2', productId: null },
        { id: 'b', title: 'B', blocks: [{ id: '2', type: 'image' }], createdAt: '1', productId: 'p' },
      ];
      mockedQuery.mockResolvedValue([rows] as any);

      const result = await getAllContents();
      expect(callArgs(0)[0]).toContain('ORDER BY createdAt DESC');
      expect(result).toHaveLength(2);
      expect(result[0].id).toBe('a');
      expect(result[0].blocks).toEqual([{ id: '1', type: 'text' }]);
      expect(result[1].blocks).toEqual([{ id: '2', type: 'image' }]);
    });

    it('returns an empty array when there are no rows', async () => {
      mockedQuery.mockResolvedValue([[]] as any);
      expect(await getAllContents()).toEqual([]);
    });
  });

  describe('getAllContentsMeta', () => {
    it('returns lightweight meta and never reads the heavy blocks column', async () => {
      const rows = [
        { id: 'c-1', title: 'T', createdAt: '2026-01-01', productId: 'p-1' },
      ];
      mockedQuery.mockResolvedValue([rows] as any);

      const result = await getAllContentsMeta();

      // The blocks column must stay out of the projection: this query runs on
      // every public /showcase/[id] view and every sitemap fetch, so selecting
      // it means a full-table blob scan per pageview.
      expect(callArgs(0)[0]).toContain('SELECT id, title, createdAt, productId, updatedAt');
      expect(callArgs(0)[0]).not.toContain('blocks');
      expect(callArgs(0)[0]).toContain('ORDER BY createdAt DESC');

      expect(result[0]).toEqual({
        id: 'c-1',
        title: 'T',
        createdAt: '2026-01-01',
        productId: 'p-1',
        updatedAt: null,
      });
      expect(result[0]).not.toHaveProperty('blocks');
    });

    it('normalises a missing productId to null', async () => {
      mockedQuery.mockResolvedValue([
        [{ id: 'c-2', title: 'X', createdAt: '2026-01-02', productId: null }],
      ] as any);

      const [meta] = await getAllContentsMeta();
      expect(meta.productId).toBeNull();
    });
  });

  describe('getContentByProductId', () => {
    it('returns the mapped content for a product', async () => {
      const row = { id: 'c', title: 't', blocks: '[]', createdAt: 'd', productId: 'p-1' };
      mockedQuery.mockResolvedValue([[row]] as any);

      const result = await getContentByProductId('p-1');
      expect(callArgs(0)[0]).toContain('WHERE productId = ?');
      expect(callArgs(0)[0]).toContain('LIMIT 1');
      expect(callArgs(0)[1]).toEqual(['p-1']);
      expect(result?.id).toBe('c');
      expect(result?.blocks).toEqual([]);
    });

    it('returns undefined when the product has no content', async () => {
      mockedQuery.mockResolvedValue([[]] as any);
      expect(await getContentByProductId('none')).toBeUndefined();
    });
  });

  describe('getContentsByProductId', () => {
    it('filters in SQL on productId instead of reading the whole table', async () => {
      // hardDeleteProduct used to load every content row — bodies included —
      // just to keep the few matching this product. The WHERE is what makes
      // idx_contents_productId usable; losing it silently restores the old
      // full-table read.
      const row = { id: 'c', title: 't', blocks: '[]', createdAt: 'd', productId: 'p-1' };
      mockedQuery.mockResolvedValue([[row]] as any);

      const result = await getContentsByProductId('p-1');
      expect(callArgs(0)[0]).toContain('WHERE productId = ?');
      expect(callArgs(0)[1]).toEqual(['p-1']);
      expect(result).toHaveLength(1);
      expect(result[0].blocks).toEqual([]);
    });

    it('has no LIMIT, so a violated one-content-per-product invariant still cleans up fully', async () => {
      const rows = [
        { id: 'c-1', title: 't', blocks: '[]', createdAt: 'd', productId: 'p-1' },
        { id: 'c-2', title: 't', blocks: '[]', createdAt: 'd', productId: 'p-1' },
      ];
      mockedQuery.mockResolvedValue([rows] as any);

      const result = await getContentsByProductId('p-1');
      expect(callArgs(0)[0]).not.toContain('LIMIT');
      expect(result.map((c) => c.id)).toEqual(['c-1', 'c-2']);
    });

    it('returns an empty list when the product has no content', async () => {
      mockedQuery.mockResolvedValue([[]] as any);
      expect(await getContentsByProductId('none')).toEqual([]);
    });
  });

  describe('deleteContent', () => {
    it('returns true when a row was deleted', async () => {
      mockedQuery.mockResolvedValue([{ affectedRows: 1 }] as any);
      const ok = await deleteContent('c-1');
      expect(callArgs(0)[0]).toContain('DELETE FROM contents WHERE id = ?');
      expect(callArgs(0)[1]).toEqual(['c-1']);
      expect(ok).toBe(true);
    });

    it('returns false when nothing matched', async () => {
      mockedQuery.mockResolvedValue([{ affectedRows: 0 }] as any);
      expect(await deleteContent('missing')).toBe(false);
    });
  });

  describe('updateContent', () => {
    const existingRow = {
      id: 'c-1',
      title: 'Old',
      blocks: JSON.stringify([{ id: 'b', type: 'text', content: '<p>old</p>' }]),
      createdAt: '2026-01-01',
      productId: 'p-old',
    };

    it('returns undefined and issues no UPDATE when the content is missing', async () => {
      mockedQuery.mockResolvedValue([[]] as any); // getContent -> not found

      const result = await updateContent('nope', { title: 'X' });
      expect(result).toBeUndefined();
      // Only the SELECT from getContent ran; no UPDATE.
      expect(mockedQuery).toHaveBeenCalledTimes(1);
    });

    it('updates only the supplied columns and returns the merged content', async () => {
      mockedQuery
        .mockResolvedValueOnce([[existingRow]] as any) // getContent SELECT
        .mockResolvedValueOnce([{ affectedRows: 1 }] as any); // UPDATE

      const result = await updateContent('c-1', { title: 'New Title' });

      // 2nd call is the UPDATE, touching ONLY the title column — plus the
      // updatedAt stamp, since the title really changed.
      const [sql, params] = callArgs(1);
      expect(sql).toContain('UPDATE contents SET title = ?, updatedAt = ? WHERE id = ?');
      expect(sql).not.toContain('blocks =');
      expect(params).toEqual(['New Title', expect.stringMatching(ISO), 'c-1']);

      expect(result).toEqual({
        id: 'c-1',
        title: 'New Title',
        blocks: [{ id: 'b', type: 'text', content: '<p>old</p>' }], // kept + re-sanitized
        createdAt: '2026-01-01',
        productId: 'p-old',
        updatedAt: params[1],
      });
    });

    it('sanitizes updated block HTML (strips <script>) in both the UPDATE and the return value', async () => {
      mockedQuery
        .mockResolvedValueOnce([[existingRow]] as any)
        .mockResolvedValueOnce([{ affectedRows: 1 }] as any);

      const result = await updateContent('c-1', {
        blocks: [{ id: 'b', type: 'text', content: '<p>keep</p><script>evil()</script>' }],
      });

      const storedJson = callArgs(1)[1][0] as string; // first SET value = blocks JSON
      expect(callArgs(1)[0]).toContain('blocks = ?');
      expect(storedJson).not.toContain('script');
      expect(storedJson).not.toContain('evil()');
      expect(result?.blocks[0].content).toContain('<p>keep</p>');
      expect(result?.blocks[0].content).not.toContain('script');
    });

    it('unlinks the product when productId is explicitly null', async () => {
      mockedQuery
        .mockResolvedValueOnce([[existingRow]] as any)
        .mockResolvedValueOnce([{ affectedRows: 1 }] as any);

      const result = await updateContent('c-1', { productId: null });
      const [sql, params] = callArgs(1);
      expect(sql).toContain('productId = ?');
      expect(params).toEqual([null, expect.stringMatching(ISO), 'c-1']);
      expect(result?.productId).toBeNull();
    });

    it('rejects re-linking to a product another content already owns (race-safe check)', async () => {
      mockedQuery.mockResolvedValueOnce([[existingRow]] as any); // getContent
      conn.query.mockReset();
      conn.query.mockImplementation(async (sql: string) => {
        if (sql.includes('SELECT id FROM contents WHERE productId')) return [[{ id: 'other-content' }]];
        return [{ affectedRows: 1 }];
      });

      await expect(updateContent('c-1', { productId: 'p-taken' })).rejects.toThrow(
        ContentProductConflictError
      );
      expect(conn.query.mock.calls.some((c) => (c[0] as string).startsWith('UPDATE contents'))).toBe(false);
      // No UPDATE ran at all (plain query() path is only used for the
      // non-conflicting case) — the plain mockedQuery only saw the SELECT.
      expect(mockedQuery).toHaveBeenCalledTimes(1);
    });

    it('allows re-linking to a product nothing else has claimed', async () => {
      mockedQuery.mockResolvedValueOnce([[existingRow]] as any); // getContent
      conn.query.mockReset();
      conn.query.mockImplementation(async (sql: string) => {
        if (sql.includes('SELECT id FROM contents WHERE productId')) return [[]];
        return [{ affectedRows: 1 }];
      });

      const result = await updateContent('c-1', { productId: 'p-free' });
      expect(result?.productId).toBe('p-free');
      const updateCall = conn.query.mock.calls.find((c) => (c[0] as string).startsWith('UPDATE contents'));
      expect(updateCall).toBeDefined();
      // Snapshot runs through the transaction's own connection, not the
      // pool-level query — a retried attempt (withTransaction retries the
      // whole callback on a transient error) can't leave a duplicate behind.
      expect(saveRevision).toHaveBeenCalledWith('content', 'c-1', expect.anything(), conn);
    });

    it('issues no UPDATE when the partial is empty but still returns existing values', async () => {
      mockedQuery.mockResolvedValueOnce([[existingRow]] as any); // getContent only

      const result = await updateContent('c-1', {});
      expect(mockedQuery).toHaveBeenCalledTimes(1); // no UPDATE query
      expect(result).toEqual({
        id: 'c-1',
        title: 'Old',
        blocks: [{ id: 'b', type: 'text', content: '<p>old</p>' }],
        createdAt: '2026-01-01',
        productId: 'p-old',
        updatedAt: null,
      });
    });

    // contents.updatedAt (v43) is the sitemap's <lastmod> and the page's
    // dateModified: it must move when the content changes, and ONLY then.
    it('does not stamp updatedAt when a save changes nothing', async () => {
      const stamped = { ...existingRow, updatedAt: '2026-03-01T00:00:00.000Z' };
      mockedQuery
        .mockResolvedValueOnce([[stamped]] as never)
        .mockResolvedValueOnce([{ affectedRows: 1 }] as never);

      // The same title the row already holds — what the edit form sends when
      // someone opens a content and presses save.
      const result = await updateContent('c-1', { title: 'Old' });

      expect(callArgs(1)[0]).not.toContain('updatedAt');
      expect(result?.updatedAt).toBe('2026-03-01T00:00:00.000Z');
    });

    it('stamps updatedAt when the blocks change', async () => {
      mockedQuery
        .mockResolvedValueOnce([[existingRow]] as never)
        .mockResolvedValueOnce([{ affectedRows: 1 }] as never);

      const before = Date.now();
      const result = await updateContent('c-1', {
        blocks: [{ id: 'b', type: 'text', content: '<p>new</p>' }],
      });

      expect(callArgs(1)[0]).toContain('updatedAt = ?');
      expect(Date.parse(result!.updatedAt!)).toBeGreaterThanOrEqual(before);
    });
  });

  // A revision is only worth writing when the value it snapshots differs from
  // the value about to be written over it. The edit form posts EVERY field on
  // every save, so "which fields were supplied" said "all of them" even for a
  // save that changed nothing — and `contents.blocks` is the biggest thing in
  // `revisions`, with only REVISION_KEEP.content = 5 slots per content before
  // the genuinely older versions are trimmed away.
  describe('updateContent — no change, no snapshot', () => {
    const existingRow = {
      id: 'c-1',
      title: 'Old',
      blocks: JSON.stringify([{ id: 'b', type: 'text', content: '<p>old</p>' }]),
      createdAt: '2026-01-01',
      productId: 'p-old',
    };

    // What "opened the content and pressed save without touching it" posts.
    const unchangedPayload: Partial<ContentData> = {
      title: 'Old',
      blocks: [{ id: 'b', type: 'text', content: '<p>old</p>' }],
      createdAt: '2026-01-01',
      productId: 'p-old',
    };

    const stubUpdate = () => {
      mockedQuery
        .mockResolvedValueOnce([[existingRow]] as any) // getContent SELECT
        .mockResolvedValueOnce([{ affectedRows: 1 }] as any); // UPDATE
    };

    it('writes NO revision when every posted field already matches the row', async () => {
      stubUpdate();

      const result = await updateContent('c-1', unchangedPayload);

      expect(saveRevision).not.toHaveBeenCalled();
      // Only history is skipped — the UPDATE is built exactly as before.
      const [sql, params] = callArgs(1);
      expect(sql).toBe('UPDATE contents SET title = ?, blocks = ?, createdAt = ?, productId = ? WHERE id = ?');
      expect(params[0]).toBe('Old');
      expect(params[3]).toBe('p-old');
      // Same product as before, so no re-link transaction was opened either.
      expect(conn.query).not.toHaveBeenCalled();
      expect(result?.title).toBe('Old');
    });

    const realChanges: Array<[string, Partial<ContentData>]> = [
      ['title', { title: 'New title' }],
      ['blocks', { blocks: [{ id: 'b', type: 'text', content: '<p>rewritten</p>' }] }],
      ['a block added to the end', {
        blocks: [
          { id: 'b', type: 'text', content: '<p>old</p>' },
          { id: 'b2', type: 'image', imageUrl: 'https://x/y.png' },
        ],
      }],
      ['createdAt', { createdAt: '2026-05-05' }],
      ['productId (unlinked)', { productId: null }],
    ];

    it.each(realChanges)(
      'writes exactly ONE revision when %s genuinely changes',
      async (_label, patch) => {
        stubUpdate();

        await updateContent('c-1', { ...unchangedPayload, ...patch });

        expect(saveRevision).toHaveBeenCalledTimes(1);
        // The snapshot is of the PREVIOUS value, so it can restore it.
        expect(saveRevision).toHaveBeenCalledWith(
          'content',
          'c-1',
          expect.objectContaining({ title: 'Old', createdAt: '2026-01-01' })
        );
      }
    );

    it('writes NO revision when the blocks are rebuilt as new objects with the same values', async () => {
      stubUpdate();

      await updateContent('c-1', {
        ...unchangedPayload,
        // Same block, freshly constructed, keys in a different order — what a
        // round-trip through the editor's state produces. Object identity and
        // key order are both meaningless here; the value is what matters.
        blocks: [{ content: '<p>old</p>', type: 'text', id: 'b' } as ContentBlock],
      });

      expect(saveRevision).not.toHaveBeenCalled();
      expect(callArgs(1)[0]).toContain('blocks = ?');
    });

    it('writes NO revision when the only difference is markup the sanitizer strips', async () => {
      stubUpdate();

      await updateContent('c-1', {
        ...unchangedPayload,
        title: 'Old<script>evil()</script>',
        blocks: [{ id: 'b', type: 'text', content: '<p>old</p><script>evil()</script>' }],
      });

      // The value the UPDATE writes is identical to the stored one, so a
      // snapshot of it could restore nothing.
      expect(saveRevision).not.toHaveBeenCalled();
      const params = callArgs(1)[1];
      expect(params[0]).toBe('Old');
      expect(params[1]).toBe(JSON.stringify([{ id: 'b', type: 'text', content: '<p>old</p>' }]));
    });

    // A picture's description is part of the page: adding one is an edit (a revision, a new lastmod), and sending
    // back the one that is already stored — in whatever way the sanitizer reads the same — is not.
    describe('a picture description', () => {
      const PIC = 'https://res.cloudinary.com/demo/image/upload/v1/mycom/a.jpg';
      const rowWith = (block: ContentBlock) => ({ ...existingRow, blocks: JSON.stringify([block]) });
      const stub = (block: ContentBlock) => {
        mockedQuery
          .mockResolvedValueOnce([[rowWith(block)]] as never)
          .mockResolvedValueOnce([{ affectedRows: 1 }] as never);
      };

      it('adding imageAlt to a picture is a real change: one revision', async () => {
        stub({ id: 'i', type: 'image', imageUrl: PIC });
        await updateContent('c-1', { blocks: [{ id: 'i', type: 'image', imageUrl: PIC, imageAlt: 'เครื่องชั่ง' }] });
        expect(saveRevision).toHaveBeenCalledTimes(1);
      });

      it('changing a gallery description (imageAlts) is a real change: one revision', async () => {
        stub({ id: 'g', type: 'gallery', imageUrls: [PIC, PIC], imageAlts: ['หนึ่ง', 'สอง'] });
        await updateContent('c-1', { blocks: [{ id: 'g', type: 'gallery', imageUrls: [PIC, PIC], imageAlts: ['หนึ่ง', 'สาม'] }] });
        expect(saveRevision).toHaveBeenCalledTimes(1);
      });

      it('changing the order of a gallery is a real change too', async () => {
        const other = 'https://res.cloudinary.com/demo/image/upload/v1/mycom/b.jpg';
        stub({ id: 'g', type: 'gallery', imageUrls: [PIC, other], selectedImageIndex: 0 });
        await updateContent('c-1', { blocks: [{ id: 'g', type: 'gallery', imageUrls: [other, PIC], selectedImageIndex: 0 }] });
        expect(saveRevision).toHaveBeenCalledTimes(1);
      });

      it('the same descriptions sent again — spaces or tags round them — change nothing: no revision', async () => {
        stub({ id: 'g', type: 'gallery', imageUrls: [PIC, PIC], imageAlts: ['หนึ่ง', 'สอง'] });
        await updateContent('c-1', {
          blocks: [{ id: 'g', type: 'gallery', imageUrls: [PIC, PIC], imageAlts: ['  หนึ่ง ', '<b>สอง</b>'] }],
        });
        expect(saveRevision).not.toHaveBeenCalled();
      });

      it('the same imageAlt sent again changes nothing', async () => {
        stub({ id: 'i', type: 'image', imageUrl: PIC, imageAlt: 'เครื่องชั่ง' });
        await updateContent('c-1', { blocks: [{ id: 'i', type: 'image', imageUrl: PIC, imageAlt: ' เครื่องชั่ง ' }] });
        expect(saveRevision).not.toHaveBeenCalled();
      });
    });

    // A spec table is part of the page too: a changed cell, a moved row or a new heading is an edit (a revision, a new
    // lastmod); sending the stored rows back — in whatever key order, with spaces or tags round them — is not.
    describe('a spec table', () => {
      const stored: ContentBlock = {
        id: 'sp',
        type: 'spec-table',
        specRows: [
          { label: 'ข้อมูลทั่วไป', value: '', heading: true },
          { label: 'รุ่น', value: 'PR224' },
          { label: 'พิกัด', value: '220 g' },
        ],
      };
      const rowWith = (block: ContentBlock) => ({ ...existingRow, blocks: JSON.stringify([block]) });
      const stub = () => {
        mockedQuery
          .mockResolvedValueOnce([[rowWith(stored)]] as never)
          .mockResolvedValueOnce([{ affectedRows: 1 }] as never);
      };
      const asBlock = (b: Record<string, unknown>) => b as unknown as ContentBlock;

      it('the same rows with their keys in another order change nothing: no revision, and no new updatedAt', async () => {
        stub();
        await updateContent('c-1', {
          blocks: [
            asBlock({
              type: 'spec-table',
              id: 'sp',
              specRows: [
                { heading: true, value: '', label: 'ข้อมูลทั่วไป' },
                { value: 'PR224', label: 'รุ่น' },
                { value: '220 g', label: 'พิกัด' },
              ],
            }),
          ],
        });
        expect(saveRevision).not.toHaveBeenCalled();
        expect(callArgs(1)[0]).not.toContain('updatedAt');
      });

      it('the same rows with spaces and tags round them change nothing either', async () => {
        stub();
        await updateContent('c-1', {
          blocks: [
            asBlock({
              id: 'sp',
              type: 'spec-table',
              specRows: [
                { label: ' <b>ข้อมูลทั่วไป</b> ', value: 'ignored for a heading', heading: true },
                { label: 'รุ่น ', value: ' PR224' },
                { label: 'พิกัด', value: '<i>220</i> g' },
              ],
            }),
          ],
        });
        expect(saveRevision).not.toHaveBeenCalled();
      });

      const changes: Array<[string, unknown[]]> = [
        ['a value is changed', [
          { label: 'ข้อมูลทั่วไป', value: '', heading: true },
          { label: 'รุ่น', value: 'PR224' },
          { label: 'พิกัด', value: '320 g' },
        ]],
        ['a label is changed', [
          { label: 'ข้อมูลทั่วไป', value: '', heading: true },
          { label: 'โมเดล', value: 'PR224' },
          { label: 'พิกัด', value: '220 g' },
        ]],
        ['two rows swap places', [
          { label: 'ข้อมูลทั่วไป', value: '', heading: true },
          { label: 'พิกัด', value: '220 g' },
          { label: 'รุ่น', value: 'PR224' },
        ]],
        ['a heading becomes a normal row', [
          { label: 'ข้อมูลทั่วไป', value: '' },
          { label: 'รุ่น', value: 'PR224' },
          { label: 'พิกัด', value: '220 g' },
        ]],
        ['a row is added', [
          { label: 'ข้อมูลทั่วไป', value: '', heading: true },
          { label: 'รุ่น', value: 'PR224' },
          { label: 'พิกัด', value: '220 g' },
          { label: '', value: '' },
        ]],
        ['a row is removed', [
          { label: 'ข้อมูลทั่วไป', value: '', heading: true },
          { label: 'รุ่น', value: 'PR224' },
        ]],
      ];

      it.each(changes)('%s: a real change — exactly one revision, and the new rows are written', async (_label, specRows) => {
        stub();
        await updateContent('c-1', { blocks: [asBlock({ id: 'sp', type: 'spec-table', specRows })] });
        expect(saveRevision).toHaveBeenCalledTimes(1);
        expect(callArgs(1)[0]).toContain('updatedAt = ?');
        const written = JSON.parse(callArgs(1)[1][0] as string)[0] as { specRows: unknown[] };
        expect(written.specRows).toHaveLength(specRows.length);
      });
    });

    it('still snapshots a genuine re-link, and only after the FOR UPDATE conflict check has passed', async () => {
      mockedQuery.mockResolvedValueOnce([[existingRow]] as any); // getContent
      conn.query.mockReset();
      conn.query.mockImplementation(async (sql: string) => {
        if (sql.includes('SELECT id FROM contents WHERE productId')) return [[]];
        return [{ affectedRows: 1 }];
      });

      // Everything else identical — only the product link moves.
      await updateContent('c-1', { ...unchangedPayload, productId: 'p-free' });

      expect(conn.query.mock.calls[0][0]).toContain('FOR UPDATE');
      expect(saveRevision).toHaveBeenCalledTimes(1);
      // Through the transaction's own connection, as before.
      expect(saveRevision).toHaveBeenCalledWith('content', 'c-1', expect.anything(), conn);
      // Conflict check FIRST, then the snapshot — the dirty check must not
      // have reordered them.
      expect(conn.query.mock.invocationCallOrder[0]).toBeLessThan(
        vi.mocked(saveRevision).mock.invocationCallOrder[0]
      );
      expect(conn.query.mock.calls.some((c) => (c[0] as string).startsWith('UPDATE contents'))).toBe(true);
    });

    it('still rejects a re-link to a product another content owns, even when nothing else changed', async () => {
      mockedQuery.mockResolvedValueOnce([[existingRow]] as any); // getContent
      conn.query.mockReset();
      conn.query.mockImplementation(async (sql: string) => {
        if (sql.includes('SELECT id FROM contents WHERE productId')) return [[{ id: 'other-content' }]];
        return [{ affectedRows: 1 }];
      });

      await expect(
        updateContent('c-1', { ...unchangedPayload, productId: 'p-taken' })
      ).rejects.toThrow(ContentProductConflictError);

      expect(saveRevision).not.toHaveBeenCalled();
      expect(conn.query.mock.calls.some((c) => (c[0] as string).startsWith('UPDATE contents'))).toBe(false);
    });
  });
});

// The title is limited by its TEXT — what the form counts — and refused when
// over, never cut by length of HTML (lib/richTextLimits.ts).
describe('contentStore — the title is refused when too long, never cut', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const formatted = (text: string) =>
    `<p><strong><span class="ql-size-huge" style="color: rgb(230, 0, 0);">${text}</span></strong></p>`;
  const base: ContentData = {
    id: 'c-rt',
    title: 'x',
    blocks: [],
    createdAt: '2026-10-02T00:00:00Z',
    productId: null,
  };

  it('addContent stores a formatted title whose HTML is over 255 WHOLE', async () => {
    stubNoConflict();
    const title = formatted('ก'.repeat(230));
    const result = await addContent({ ...base, title });
    const [, params] = connInsertCall();
    expect(String(params[1]).length).toBeGreaterThan(255);
    expect(params[1]).toMatch(/<\/span><\/strong><\/p>$/);
    expect(result.title).toBe(params[1]);
  });

  it('addContent refuses a title over 255 characters of text (400), and inserts nothing', async () => {
    stubNoConflict();
    await expect(addContent({ ...base, title: formatted('ก'.repeat(256)) })).rejects.toMatchObject({
      status: 400,
      message: expect.stringContaining('หัวข้อคอนเทนต์'),
    });
    expect(connInsertCall()).toBeUndefined();
  });

  it('updateContent refuses a title over 255 characters of text, and updates nothing', async () => {
    mockedQuery.mockResolvedValueOnce([[{ id: 'c-1', title: 'Old', blocks: '[]', createdAt: '2026-01-01', productId: null }]] as never);
    await expect(updateContent('c-1', { title: 'x'.repeat(256) })).rejects.toMatchObject({ status: 400 });
    expect(mockedQuery.mock.calls.some(([sql]) => String(sql).startsWith('UPDATE'))).toBe(false);
  });
});

// The image sitemap's source: the URLs each content's blocks show.
describe('getContentImageIndex', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('pulls only the image URLs out of the blocks — never the bodies', async () => {
    mockedQuery.mockResolvedValue([[]] as never);
    await getContentImageIndex();
    const sql = String(callArgs(0)[0]);
    expect(sql).toContain("JSON_EXTRACT(blocks, '$[*].imageUrl')");
    expect(sql).toContain("JSON_EXTRACT(blocks, '$[*].imageUrls')");
    expect(sql).not.toMatch(/SELECT \*|SELECT id, blocks/);
  });

  it('merges image blocks and galleries per content, de-duplicated; parsed or string JSON alike', async () => {
    mockedQuery.mockResolvedValue([[
      // As mysql2 parses a JSON column…
      { id: 'c1', imageUrl: ['https://x/a.jpg', 'https://x/b.jpg'], imageUrls: [['https://x/b.jpg', 'https://x/c.jpg']] },
      // …or as a driver hands it over as text.
      { id: 'c2', imageUrl: '["https://x/d.jpg"]', imageUrls: null },
      // Text blocks only: JSON_EXTRACT finds nothing.
      { id: 'c3', imageUrl: null, imageUrls: null },
      // Junk never becomes a URL.
      { id: 'c4', imageUrl: 'not json', imageUrls: [[1, '', null]] },
    ]] as never);
    expect(await getContentImageIndex()).toEqual({
      c1: ['https://x/a.jpg', 'https://x/b.jpg', 'https://x/c.jpg'],
      c2: ['https://x/d.jpg'],
    });
  });
});

// The search on /products looks in the text of a product's own pages too
// (app/api/catalog-search): what each linked content says, as plain text.
describe('getContentTextIndex', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('asks only for the linked contents, and for the text bodies — never SELECT *', async () => {
    mockedQuery.mockResolvedValue([[]] as never);
    await getContentTextIndex();
    const sql = String(callArgs(0)[0]);
    expect(sql).toContain("JSON_EXTRACT(blocks, '$[*].content')");
    expect(sql).toContain('productId IS NOT NULL');
    expect(sql).toContain('title');
    expect(sql).not.toMatch(/SELECT \*/);
  });

  it('is the title and every body as plain text — tags and entities gone — joined with a space, by product', async () => {
    mockedQuery.mockResolvedValue([[
      // As mysql2 parses a JSON column…
      { productId: 'p1', title: '<p>Gloss &amp; Meter</p>', bodies: ['<p>First</p>', '<p>Second <b>bold</b></p><p>Third</p>'] },
      // …or as a driver hands it over as text.
      { productId: 'p2', title: 'Plain title', bodies: '["<p>Only &lt;one&gt;</p>"]' },
    ]] as never);
    expect(await getContentTextIndex()).toEqual({
      p1: 'Gloss & Meter First Second bold Third',
      p2: 'Plain title Only <one>',
    });
  });

  it('skips junk, never throws: not JSON, bodies that are not text, no bodies at all', async () => {
    mockedQuery.mockResolvedValue([[
      { productId: 'p1', title: 'Title one', bodies: 'not json' },
      { productId: 'p2', title: 'Title two', bodies: [1, null, {}, ['x'], '<p>kept</p>', ''] },
      { productId: 'p3', title: 'Title three', bodies: null },
      { productId: 'p4', title: 'Title four', bodies: '{"a": 1}' },
    ]] as never);
    expect(await getContentTextIndex()).toEqual({
      p1: 'Title one',
      p2: 'Title two kept',
      p3: 'Title three',
      p4: 'Title four',
    });
  });

  it('a content with no text at all has no entry', async () => {
    mockedQuery.mockResolvedValue([[
      { productId: 'p1', title: '', bodies: null },
      { productId: 'p2', title: '<p> </p>', bodies: ['<p></p>', '<br>'] },
      { productId: 'p3', title: null, bodies: ['<p>text</p>'] },
    ]] as never);
    expect(await getContentTextIndex()).toEqual({ p3: 'text' });
  });

  it('two contents of one product are one text, in the order they came', async () => {
    mockedQuery.mockResolvedValue([[
      { productId: 'p1', title: 'One', bodies: ['<p>a</p>'] },
      { productId: 'p1', title: 'Two', bodies: ['<p>b</p>'] },
    ]] as never);
    expect(await getContentTextIndex()).toEqual({ p1: 'One a Two b' });
  });

  it('a product id like __proto__ is a key of its own, never the prototype', async () => {
    mockedQuery.mockResolvedValue([[
      { productId: '__proto__', title: 'Own key', bodies: ['<p>text</p>'] },
      { productId: 'constructor', title: 'Another', bodies: null },
    ]] as never);
    const index = await getContentTextIndex();
    expect(Object.getPrototypeOf(index)).toBe(Object.prototype);
    expect(Object.hasOwn(index, '__proto__')).toBe(true);
    expect(index['__proto__']).toBe('Own key text');
    expect(Object.hasOwn(index, 'constructor')).toBe(true);
    expect(({} as Record<string, string>).title).toBeUndefined();
  });

  // The rows of a spec table (editor step 4.1) are searchable too: the label and the value of every row, as text,
  // after the page's bodies.
  describe('spec table rows', () => {
    it('the query also reads the spec rows, beside the bodies', async () => {
      mockedQuery.mockResolvedValue([[]] as never);
      await getContentTextIndex();
      const sql = String(callArgs(0)[0]);
      expect(sql).toContain("JSON_EXTRACT(blocks, '$[*].content') AS bodies");
      expect(sql).toContain("JSON_EXTRACT(blocks, '$[*].specRows') AS specs");
      expect(sql).toContain('productId IS NOT NULL');
      expect(sql).not.toMatch(/SELECT \*/);
    });

    it('every row\'s label and value are in the text, after the title and the bodies, in order', async () => {
      mockedQuery.mockResolvedValue([[
        {
          productId: 'p1',
          title: 'Balance PR224',
          bodies: ['<p>Intro</p>'],
          // one array of rows per spec table block
          specs: [
            [{ label: 'ข้อมูลทั่วไป', value: '', heading: true }, { label: 'พิกัดน้ำหนัก', value: '220 g' }],
            [{ label: 'ความละเอียด', value: '0.001 g' }],
          ],
        },
      ]] as never);
      expect(await getContentTextIndex()).toEqual({
        p1: 'Balance PR224 Intro ข้อมูลทั่วไป พิกัดน้ำหนัก 220 g ความละเอียด 0.001 g',
      });
    });

    it('is the same when the driver hands the JSON over as text', async () => {
      mockedQuery.mockResolvedValue([[
        { productId: 'p1', title: 'T', bodies: null, specs: '[[{"label":"รุ่น","value":"PR224"}]]' },
      ]] as never);
      expect(await getContentTextIndex()).toEqual({ p1: 'T รุ่น PR224' });
    });

    it('a page with spec rows and nothing else still has an entry', async () => {
      mockedQuery.mockResolvedValue([[
        { productId: 'p1', title: '', bodies: null, specs: [[{ label: 'รุ่น', value: 'PR224' }]] },
      ]] as never);
      expect(await getContentTextIndex()).toEqual({ p1: 'รุ่น PR224' });
    });

    it('texts that look like markup are searched as they are written, not decoded as HTML', async () => {
      mockedQuery.mockResolvedValue([[
        { productId: 'p1', title: 'T', bodies: null, specs: [[{ label: 'A&D', value: '<5 g> &amp; x' }]] },
      ]] as never);
      expect(await getContentTextIndex()).toEqual({ p1: 'T A&D <5 g> &amp; x' });
    });

    it('only strings that are not empty are used, trimmed', async () => {
      mockedQuery.mockResolvedValue([[
        {
          productId: 'p1',
          title: 'T',
          bodies: null,
          specs: [[{ label: '  รุ่น  ', value: '' }, { label: '', value: '   ' }, { label: 5, value: null }, { value: ' PR224 ' }]],
        },
      ]] as never);
      expect(await getContentTextIndex()).toEqual({ p1: 'T รุ่น PR224' });
    });

    it('skips junk, never throws: not JSON, not an array, rows that are not objects, tables that are not arrays', async () => {
      mockedQuery.mockResolvedValue([[
        { productId: 'p1', title: 'One', bodies: null, specs: 'not json' },
        { productId: 'p2', title: 'Two', bodies: null, specs: '{"a": 1}' },
        { productId: 'p3', title: 'Three', bodies: null, specs: null },
        { productId: 'p4', title: 'Four', bodies: null, specs: [5, null, 'x', {}, [5, null, 'x', ['y'], { label: 'ok', value: 'v' }]] },
        { productId: 'p5', title: 'Five', bodies: ['<p>b</p>'], specs: 12 },
      ]] as never);
      expect(await getContentTextIndex()).toEqual({
        p1: 'One',
        p2: 'Two',
        p3: 'Three',
        p4: 'Four ok v',
        p5: 'Five b',
      });
    });

    it('two contents of one product: each one\'s rows come with its own text, in the order they came', async () => {
      mockedQuery.mockResolvedValue([[
        { productId: 'p1', title: 'One', bodies: ['<p>a</p>'], specs: [[{ label: 'x', value: '1' }]] },
        { productId: 'p1', title: 'Two', bodies: null, specs: [[{ label: 'y', value: '2' }]] },
      ]] as never);
      expect(await getContentTextIndex()).toEqual({ p1: 'One a x 1 Two y 2' });
    });
  });

  it('is empty for no contents', async () => {
    mockedQuery.mockResolvedValue([[]] as never);
    expect(await getContentTextIndex()).toEqual({});
  });
});
