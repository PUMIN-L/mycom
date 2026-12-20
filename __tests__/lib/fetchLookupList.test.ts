// @vitest-environment node
import { describe, it, expect, vi, afterEach } from 'vitest';
import { fetchLookupList } from '@/app/lib/fetchLookupList';

/** Answers every fetch with this response. */
function answer(res: { ok: boolean; status?: number; body?: unknown } | Error) {
  const fetchMock = vi.fn(async () => {
    if (res instanceof Error) throw res;
    return { ok: res.ok, status: res.status ?? (res.ok ? 200 : 500), json: async () => res.body } as Response;
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('fetchLookupList', () => {
  it('returns a bare array as it is, and asks for the url it was given', async () => {
    const fetchMock = answer({ ok: true, body: [{ id: 'c-1' }, { id: 'c-2' }] });
    await expect(fetchLookupList('/api/customers?fields=list')).resolves.toEqual([{ id: 'c-1' }, { id: 'c-2' }]);
    expect(fetchMock).toHaveBeenCalledWith('/api/customers?fields=list');
  });

  it('returns the array under the key when the answer is an object', async () => {
    answer({ ok: true, body: { products: [{ id: 'p-1' }] } });
    await expect(fetchLookupList('/api/products', 'products')).resolves.toEqual([{ id: 'p-1' }]);
  });

  it('takes a bare array even when a key is given (products answer either way)', async () => {
    answer({ ok: true, body: [{ id: 'p-1' }] });
    await expect(fetchLookupList('/api/products', 'products')).resolves.toEqual([{ id: 'p-1' }]);
  });

  it('returns an empty list as a list — nothing there is not a failure', async () => {
    answer({ ok: true, body: [] });
    await expect(fetchLookupList('/api/companies')).resolves.toEqual([]);
    answer({ ok: true, body: { salespeople: [] } });
    await expect(fetchLookupList('/api/salespeople', 'salespeople')).resolves.toEqual([]);
  });

  it('throws when the answer is not ok, even if the body would pass as a list', async () => {
    answer({ ok: false, status: 500, body: { error: 'boom' } });
    await expect(fetchLookupList('/api/companies')).rejects.toThrow();
    answer({ ok: false, status: 401, body: [] });
    await expect(fetchLookupList('/api/companies')).rejects.toThrow();
  });

  it('throws when the answer holds no list: an error body, a missing key, null, a string', async () => {
    answer({ ok: true, body: { error: 'Unauthorized' } });
    await expect(fetchLookupList('/api/customers?fields=list')).rejects.toThrow();
    answer({ ok: true, body: { error: 'x' } });
    await expect(fetchLookupList('/api/products', 'products')).rejects.toThrow();
    answer({ ok: true, body: { products: 'not a list' } });
    await expect(fetchLookupList('/api/products', 'products')).rejects.toThrow();
    answer({ ok: true, body: null });
    await expect(fetchLookupList('/api/companies')).rejects.toThrow();
    answer({ ok: true, body: 'oops' });
    await expect(fetchLookupList('/api/companies')).rejects.toThrow();
  });

  it('passes on a network failure and an unreadable body', async () => {
    answer(new TypeError('Failed to fetch'));
    await expect(fetchLookupList('/api/companies')).rejects.toThrow('Failed to fetch');

    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError('bad json'); } }) as unknown as Response));
    await expect(fetchLookupList('/api/companies')).rejects.toThrow('bad json');
  });
});
