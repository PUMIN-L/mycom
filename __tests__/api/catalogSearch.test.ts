// @vitest-environment node
/**
 * GET /api/catalog-search (app/api/catalog-search/route.ts): the one small file
 * the search on /products loads the first time somebody uses it — the catalog
 * plus the text of each product's own pages. Public, the same for everybody,
 * so the CDN keeps it.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

// The real getProductsData runs over mocked stores, so "public products only"
// is the real rule and not a restated copy of it.
vi.mock('@/app/lib/productStore', () => ({
  getAllCategories: vi.fn(),
  getAllProducts: vi.fn(),
  isProductPublic: (p: { isPublished?: boolean; pendingDeleteAt?: string | null }) =>
    p.isPublished !== false && !p.pendingDeleteAt,
}));
vi.mock('@/app/lib/contentStore', () => ({
  getAllContentsMeta: vi.fn(),
  getContentTextIndex: vi.fn(),
}));
import { getAllCategories, getAllProducts } from '@/app/lib/productStore';
import { getAllContentsMeta, getContentTextIndex } from '@/app/lib/contentStore';

// Pass-through caches, so every call runs the real logic over the mocks.
vi.mock('next/cache', () => ({ unstable_cache: (fn: unknown) => fn }));
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react')>();
  return { ...actual, cache: (fn: unknown) => fn };
});

// apiHelpers imports the session module; the route must never call it.
vi.mock('@/app/lib/session', () => ({ getSession: vi.fn() }));
import { getSession } from '@/app/lib/session';

import * as route from '@/app/api/catalog-search/route';

const category = { id: 1, name_th: 'เครื่องชั่ง', name_en: 'Balances', name_zh: '', sortOrder: 1 };
const product = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  categoryId: 1,
  image: '',
  title_th: `<p>สินค้า ${id}</p>`,
  title_en: `<p>Product ${id}</p>`,
  title_zh: '',
  desc_th: '',
  desc_en: '',
  desc_zh: '',
  createdAt: '2026-01-01',
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getAllCategories).mockResolvedValue([category] as never);
  vi.mocked(getAllProducts).mockResolvedValue([product('p1')] as never);
  vi.mocked(getAllContentsMeta).mockResolvedValue([]);
  vi.mocked(getContentTextIndex).mockResolvedValue({});
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

const call = async () => {
  const res = await (route.GET as unknown as () => Promise<Response>)();
  return { res, body: await res.json() };
};

// GET is called by Next with whatever it likes; the route must not care.
const callWith = (...args: unknown[]) => (route.GET as (...args: unknown[]) => Promise<Response>)(...args);

// What Next hands a force-static route in place of the request: a Proxy whose
// `get` calls Reflect.get(target, prop, receiver) with the proxy as the receiver.
// On the newer Node that Vercel runs, a Request keeps its data in private fields,
// so reading `method`, `headers`, `json`… through that receiver throws this
// TypeError. This stand-in throws it for ANY access, and records what was touched.
const PRIVATE_FIELD_ERROR = 'Cannot read private member #state from an object whose class did not declare it';
const unreadableRequest = () => {
  const touched: string[] = [];
  const refuse = (trap: string, prop: string | symbol): never => {
    touched.push(`${trap} ${String(prop)}`);
    throw new TypeError(PRIVATE_FIELD_ERROR);
  };
  const proxy = new Proxy({}, {
    get: (_target, prop) => refuse('get', prop),
    has: (_target, prop) => refuse('has', prop),
    set: (_target, prop) => refuse('set', prop),
    defineProperty: (_target, prop) => refuse('defineProperty', prop),
    deleteProperty: (_target, prop) => refuse('deleteProperty', prop),
    getOwnPropertyDescriptor: (_target, prop) => refuse('getOwnPropertyDescriptor', prop),
    ownKeys: () => refuse('ownKeys', ''),
  });
  return { proxy, touched };
};

describe('GET /api/catalog-search — the route config', () => {
  it('is static and revalidated every 60 seconds, like the /products page', () => {
    expect(route.dynamic).toBe('force-static');
    expect(route.revalidate).toBe(60);
  });

  it('exports only the handler and the route config', () => {
    expect(Object.keys(route).sort()).toEqual(['GET', 'dynamic', 'revalidate']);
  });

  it('reads no session, cookie or header: the answer is the same for everybody', () => {
    const src = fs.readFileSync(path.resolve(__dirname, '../../app/api/catalog-search/route.ts'), 'utf8');
    expect(src).not.toMatch(/from "[^"]*session"/);
    expect(src).not.toMatch(/next\/headers/);
    expect(src).not.toMatch(/requireAuth|cookies\(|headers\(|searchParams/);
    // and its failure message is Thai
    expect(src).toContain('โหลดข้อมูลสำหรับค้นหาไม่สำเร็จ');
  });
});

describe('GET /api/catalog-search — the answer', () => {
  it('is the catalog and the texts of the pages, as JSON', async () => {
    vi.mocked(getAllProducts).mockResolvedValue([product('p1'), product('p2')] as never);
    vi.mocked(getAllContentsMeta).mockResolvedValue([{ id: 'c-1', title: '', createdAt: '', productId: 'p1' }]);
    vi.mocked(getContentTextIndex).mockResolvedValue({ p1: 'Calibration  Certificate' });

    const { res, body } = await call();

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('application/json');
    expect(body.sections).toHaveLength(1);
    expect(body.sections[0].products.map((p: { id: string }) => p.id)).toEqual(['p1', 'p2']);
    expect(body.contentIdByProduct).toEqual({ p1: 'c-1' });
    // ready for the search: searchableText already applied
    expect(body.texts).toEqual({ p1: 'calibration certificate' });
  });

  it('calls no session', async () => {
    await call();
    expect(getSession).not.toHaveBeenCalled();
  });

  it('is the same answer whoever asks, even with a request that carries a cookie', async () => {
    const withCookie = new Request('http://localhost/api/catalog-search', { headers: { cookie: 'session=abc' } });
    const a = await (route.GET as unknown as (r?: Request) => Promise<Response>)(withCookie);
    const b = await (route.GET as unknown as (r?: Request) => Promise<Response>)();
    expect(await a.json()).toEqual(await b.json());
    expect(getSession).not.toHaveBeenCalled();
  });

  it("answers when Next hands it its request proxy, and reads nothing from it (a static route's request cannot be read on the newer Node)", async () => {
    vi.mocked(getAllProducts).mockResolvedValue([product('p1'), product('p2')] as never);
    const { proxy, touched } = unreadableRequest();

    const res = await callWith(proxy);
    const body = await res.json();

    expect(touched).toEqual([]);
    expect(res.status).toBe(200);
    expect(body.sections[0].products.map((p: { id: string }) => p.id)).toEqual(['p1', 'p2']);
    expect(getSession).not.toHaveBeenCalled();
  });

  it('answers the same for the proxy and for no argument at all', async () => {
    const { proxy } = unreadableRequest();
    const a = await callWith(proxy, { params: Promise.resolve({}) });
    const b = await callWith();
    expect(a.status).toBe(200);
    expect(await a.json()).toEqual(await b.json());
  });

  it('has nothing about a hidden product or one waiting to be deleted — not its id, not its text', async () => {
    vi.mocked(getAllProducts).mockResolvedValue([
      product('shown'),
      product('hidden-one', { isPublished: false, title_en: '<p>Secret machine</p>' }),
      product('doomed-one', { pendingDeleteAt: '2026-02-01', title_en: '<p>Doomed machine</p>' }),
    ] as never);
    vi.mocked(getAllContentsMeta).mockResolvedValue([
      { id: 'c-shown', title: '', createdAt: '', productId: 'shown' },
      { id: 'c-hidden', title: '', createdAt: '', productId: 'hidden-one' },
      { id: 'c-doomed', title: '', createdAt: '', productId: 'doomed-one' },
    ]);
    vi.mocked(getContentTextIndex).mockResolvedValue({
      shown: 'Visible words',
      'hidden-one': 'Confidential words of a hidden product',
      'doomed-one': 'Words of a product that is being deleted',
    });

    const { body } = await call();
    const json = JSON.stringify(body);

    expect(body.texts).toEqual({ shown: 'visible words' });
    expect(body.contentIdByProduct).toEqual({ shown: 'c-shown' });
    expect(json).not.toContain('hidden-one');
    expect(json).not.toContain('doomed-one');
    expect(json).not.toContain('c-hidden');
    expect(json).not.toContain('c-doomed');
    expect(json.toLowerCase()).not.toContain('confidential');
    expect(json.toLowerCase()).not.toContain('secret');
    expect(json.toLowerCase()).not.toContain('doomed machine');
    expect(json.toLowerCase()).not.toContain('being deleted');
  });

  it('keeps the names when the texts cannot be read: the failure is logged and the texts are empty', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(getContentTextIndex).mockRejectedValue(new Error('db down'));

    const { res, body } = await call();

    expect(res.status).toBe(200);
    expect(body.texts).toEqual({});
    expect(body.sections[0].products.map((p: { id: string }) => p.id)).toEqual(['p1']);
    expect(log).toHaveBeenCalled();
  });

  it('is an empty catalog, not an error, when the catalog itself cannot be read (getProductsData degrades)', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(getAllCategories).mockRejectedValue(new Error('db down'));

    const { res, body } = await call();

    expect(res.status).toBe(200);
    expect(body).toEqual({ sections: [], contentIdByProduct: {}, texts: {} });
    expect(log).toHaveBeenCalled();
  });

  it('answers a crash it does not swallow with a 500 and the Thai fallback message, and logs it', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    // A throw (not a rejected promise) is not caught by the `.catch` on the texts.
    vi.mocked(getContentTextIndex).mockImplementation(() => {
      throw new Error('store exploded');
    });

    const { res, body } = await call();

    expect(res.status).toBe(500);
    expect(body.error).toBe('โหลดข้อมูลสำหรับค้นหาไม่สำเร็จ');
    expect(log).toHaveBeenCalled();
  });

  it('gives a client nothing but the Thai fallback message in production', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubEnv('NODE_ENV', 'production');
    vi.mocked(getContentTextIndex).mockImplementation(() => {
      throw new Error('store exploded');
    });

    const { res, body } = await call();

    expect(res.status).toBe(500);
    expect(body).toEqual({ error: 'โหลดข้อมูลสำหรับค้นหาไม่สำเร็จ' });
  });

  it('reads the catalog and the texts at the same time, not one after the other', async () => {
    const order: string[] = [];
    vi.mocked(getAllCategories).mockImplementation(async () => {
      order.push('catalog:start');
      await Promise.resolve();
      order.push('catalog:end');
      return [category] as never;
    });
    vi.mocked(getContentTextIndex).mockImplementation(async () => {
      order.push('texts:start');
      await Promise.resolve();
      order.push('texts:end');
      return {};
    });
    await call();
    expect(order.indexOf('texts:start')).toBeLessThan(order.indexOf('catalog:end'));
  });
});
