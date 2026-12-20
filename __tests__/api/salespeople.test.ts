// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/app/lib/db', () => ({ query: vi.fn() }));
import { query } from '@/app/lib/db';

vi.mock('@/app/lib/salesStore', async (importOriginal) => ({
  // The real input check; the writes are fakes.
  salespersonInputError: (await importOriginal<typeof import('@/app/lib/salesStore')>()).salespersonInputError,
  getSalesperson: vi.fn(),
  updateSalesperson: vi.fn(),
  deleteSalesperson: vi.fn(),
  createSalesperson: vi.fn(async (data: unknown) => ({ id: 'sp-new', ...(data as object) })),
  getDefaultApproverId: vi.fn(),
  setDefaultApproverId: vi.fn(),
}));
import {
  deleteSalesperson,
  updateSalesperson,
  createSalesperson,
  getSalesperson,
  getDefaultApproverId,
  setDefaultApproverId,
} from '@/app/lib/salesStore';

vi.mock('@/app/lib/session', () => ({ getSession: vi.fn() }));
import { getSession } from '@/app/lib/session';

import { DELETE, PUT } from '@/app/api/salespeople/[id]/route';
import { POST } from '@/app/api/salespeople/route';
import { GET as getDefaultApprover, PUT as putDefaultApprover } from '@/app/api/salespeople/default-approver/route';

const admin = { userId: '1', username: 'admin', expiresAt: new Date() } as any;
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const req = (id: string) =>
  new NextRequest(`http://localhost:3000/api/salespeople/${id}`, {
    method: 'DELETE',
    headers: { origin: 'http://localhost:3000', host: 'localhost:3000' },
  });

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getSession).mockResolvedValue(admin);
});

describe('DELETE /api/salespeople/[id]', () => {
  // No answer left over from a test above: each one scripts exactly the queries the route makes.
  beforeEach(() => {
    vi.mocked(query).mockReset();
    vi.mocked(deleteSalesperson).mockReset();
  });

  it('rejects deletion when sales records still reference the salesperson', async () => {
    vi.mocked(query).mockResolvedValueOnce([[{ id: 'sale-1' }]] as any);
    const res = await DELETE(req('sp-1'), ctx('sp-1'));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: 'ลบพนักงานขายคนนี้ไม่ได้ เพราะยังมีรายการขายที่ผูกอยู่',
    });
    expect(deleteSalesperson).not.toHaveBeenCalled();
  });

  it('deletes the salesperson when no sales records or accounting documents reference them', async () => {
    vi.mocked(query).mockResolvedValue([[]] as never);
    vi.mocked(deleteSalesperson).mockResolvedValue(true);
    const res = await DELETE(req('sp-1'), ctx('sp-1'));
    expect(res.status).toBe(200);
    expect(deleteSalesperson).toHaveBeenCalledWith('sp-1');
  });

  it('checks sales_records filtered by this salesperson id', async () => {
    vi.mocked(query).mockResolvedValue([[]] as never);
    vi.mocked(deleteSalesperson).mockResolvedValue(true);
    await DELETE(req('sp-1'), ctx('sp-1'));
    const [sql, params] = vi.mocked(query).mock.calls[0];
    expect(sql).toContain('FROM sales_records');
    expect(sql).toContain('salespersonId');
    expect(params).toEqual(['sp-1']);
  });

  // The owner decided: a salesperson who still has an accounting document cannot be deleted — whatever the status, a
  // draft or a void one included. The document keeps its own copy of the signer's name and picture, so the signer
  // (signerId) is NOT counted; the salesperson of the document (salespersonId) is, because the ผู้ขาย is read live.
  describe('accounting documents', () => {
    it('refuses while an accounting document still names them, and deletes nothing', async () => {
      vi.mocked(query)
        .mockResolvedValueOnce([[]] as never) // no sales records
        .mockResolvedValueOnce([[{ id: 'inv-1' }]] as never); // an accounting document
      const res = await DELETE(req('sp-1'), ctx('sp-1'));
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'ลบพนักงานขายคนนี้ไม่ได้ เพราะยังมีเอกสารบัญชีที่ผูกอยู่' });
      expect(deleteSalesperson).not.toHaveBeenCalled();
    });

    it('asks for any document of this salesperson, whatever its status — and not for the ones they only signed', async () => {
      vi.mocked(query).mockResolvedValue([[]] as never);
      vi.mocked(deleteSalesperson).mockResolvedValue(true);
      await DELETE(req('sp-1'), ctx('sp-1'));
      expect(query).toHaveBeenCalledTimes(2);
      const [sql, params] = vi.mocked(query).mock.calls[1];
      expect(String(sql).replace(/\s+/g, ' ')).toBe('SELECT id FROM acc_documents WHERE salespersonId = ? LIMIT 1');
      expect(params).toEqual(['sp-1']);
    });
  });

  // A salesperson already gone (deleted in another tab) is "not found", like GET and PUT say — not a 500 that is logged
  // as an error.
  it('answers 404 in Thai for a salesperson who is already gone, logging no error', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      vi.mocked(query).mockResolvedValue([[]] as never);
      vi.mocked(deleteSalesperson).mockResolvedValue(false);
      const res = await DELETE(req('sp-gone'), ctx('sp-gone'));
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: 'ไม่พบพนักงานขายคนนี้' });
      expect(logged).not.toHaveBeenCalled();
    } finally {
      logged.mockRestore();
    }
  });
});

// Every field is text. A number or an object used to reach .trim() or the
// sanitizer and come back as a bare 500.
describe('POST / PUT /api/salespeople — fields that are not text', () => {
  const send = (url: string, method: string, body: unknown) =>
    new NextRequest(url, {
      method,
      headers: { origin: 'http://localhost:3000', host: 'localhost:3000' },
      body: JSON.stringify(body),
    });
  const post = (body: unknown) => POST(send('http://localhost:3000/api/salespeople', 'POST', body));
  const put = (body: unknown) => PUT(send('http://localhost:3000/api/salespeople/sp-1', 'PUT', body), ctx('sp-1'));

  it('POST: 400, not 500, for a name or a field that is not text — nothing saved', async () => {
    for (const body of [{ name: 123 }, { name: ['x'] }, { name: 'สมชาย', phone: 812345678 }, { name: 'สมชาย', note: {} }, null, []]) {
      const res = await post(body);
      expect(res.status, JSON.stringify(body)).toBe(400);
    }
    expect((await (await post({ name: '   ' })).json()).error).toBe('กรุณากรอกชื่อ');
    expect((await (await post({ name: 'ก'.repeat(256) })).json()).error).toBe('ชื่อยาวเกิน 255 ตัวอักษร');
    expect(createSalesperson).not.toHaveBeenCalled();
  });

  it('POST: a good body is saved, with or without the optional fields', async () => {
    expect((await post({ name: 'สมชาย' })).status).toBe(201);
    expect((await post({ name: 'สมชาย', phone: '081', email: null, note: '' })).status).toBe(201);
    expect(createSalesperson).toHaveBeenCalledTimes(2);
  });

  it('PUT: the name may be left out but not blanked or sent as a number', async () => {
    vi.mocked(updateSalesperson).mockResolvedValue({ id: 'sp-1', name: 'สมชาย' } as never);
    expect((await put({ phone: '081' })).status).toBe(200);
    expect((await put({ name: 42 })).status).toBe(400);
    expect((await put({ name: '' })).status).toBe(400);
    expect((await put({ email: 5 })).status).toBe(400);
    expect(updateSalesperson).toHaveBeenCalledTimes(1);
  });
});

// A salesperson's signature picture (schema v65): an address on our Cloudinary
// in the signatures folder, or none. It is printed on quotations, so a body with
// any other address is refused before anything is saved.
describe('POST / PUT /api/salespeople — signatureUrl', () => {
  const SIGNATURE = 'https://res.cloudinary.com/demo/image/upload/v1700000000/samples/mycom/signatures/somchai.png';
  const OTHER_CLOUD_SIGNATURE = SIGNATURE.replace('/demo/', '/someone-else/');
  // Our cloud, as the server knows it: the addresses below are on "demo".
  beforeEach(() => {
    vi.stubEnv('CLOUDINARY_CLOUD_NAME', 'demo');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });
  const send = (url: string, method: string, body: unknown) =>
    new NextRequest(url, {
      method,
      headers: { origin: 'http://localhost:3000', host: 'localhost:3000' },
      body: JSON.stringify(body),
    });
  const post = (body: unknown) => POST(send('http://localhost:3000/api/salespeople', 'POST', body));
  const put = (body: unknown) => PUT(send('http://localhost:3000/api/salespeople/sp-1', 'PUT', body), ctx('sp-1'));

  it('POST: a valid signature address is saved as sent', async () => {
    const res = await post({ name: 'สมชาย', signatureUrl: SIGNATURE });
    expect(res.status).toBe(201);
    expect(vi.mocked(createSalesperson).mock.calls[0][0]).toMatchObject({ name: 'สมชาย', signatureUrl: SIGNATURE });
  });

  it('POST: none, null and empty are fine', async () => {
    for (const body of [{ name: 'สมชาย' }, { name: 'สมชาย', signatureUrl: null }, { name: 'สมชาย', signatureUrl: '' }]) {
      expect((await post(body)).status, JSON.stringify(body)).toBe(201);
    }
    expect(createSalesperson).toHaveBeenCalledTimes(3);
  });

  it('POST: an address that is not a signature picture is 400 "รูปลายเซ็นไม่ถูกต้อง" — nothing saved', async () => {
    for (const signatureUrl of ['hello', 'https://example.com/a.png', SIGNATURE + '?x=1', SIGNATURE.replace('signatures/', '')]) {
      const res = await post({ name: 'สมชาย', signatureUrl });
      expect(res.status, signatureUrl).toBe(400);
      expect((await res.json()).error).toBe('รูปลายเซ็นไม่ถูกต้อง');
    }
    expect(createSalesperson).not.toHaveBeenCalled();
  });

  it('POST: a signature that is not text is 400 "ข้อมูลไม่ถูกต้อง"', async () => {
    for (const signatureUrl of [5, true, {}, [SIGNATURE]]) {
      const res = await post({ name: 'สมชาย', signatureUrl });
      expect(res.status, JSON.stringify(signatureUrl)).toBe(400);
      expect((await res.json()).error).toBe('ข้อมูลไม่ถูกต้อง');
    }
    expect(createSalesperson).not.toHaveBeenCalled();
  });

  it('PUT: a valid address changes the picture; an empty one removes it; a body without it leaves it alone', async () => {
    vi.mocked(updateSalesperson).mockResolvedValue({ id: 'sp-1', name: 'สมชาย' } as never);
    expect((await put({ signatureUrl: SIGNATURE })).status).toBe(200);
    expect((await put({ signatureUrl: '' })).status).toBe(200);
    expect((await put({ phone: '081' })).status).toBe(200);
    expect(vi.mocked(updateSalesperson).mock.calls.map((c) => c[1])).toEqual([
      { signatureUrl: SIGNATURE },
      { signatureUrl: '' },
      { phone: '081' },
    ]);
  });

  it('PUT: an address that is not a signature picture is 400, a number too — nothing saved', async () => {
    const bad = await put({ signatureUrl: 'https://example.com/a.png' });
    expect(bad.status).toBe(400);
    expect((await bad.json()).error).toBe('รูปลายเซ็นไม่ถูกต้อง');
    const notText = await put({ signatureUrl: 5 });
    expect(notText.status).toBe(400);
    expect((await notText.json()).error).toBe('ข้อมูลไม่ถูกต้อง');
    expect(updateSalesperson).not.toHaveBeenCalled();
  });

  // The shape check takes any Cloudinary cloud (the browser cannot know ours);
  // the server knows it, so a picture on another cloud is refused.
  it("POST / PUT: another cloud's signature picture is 400 \"รูปลายเซ็นไม่ถูกต้อง\" — nothing saved", async () => {
    const created = await post({ name: 'สมชาย', signatureUrl: OTHER_CLOUD_SIGNATURE });
    expect(created.status).toBe(400);
    expect((await created.json()).error).toBe('รูปลายเซ็นไม่ถูกต้อง');
    const updated = await put({ signatureUrl: OTHER_CLOUD_SIGNATURE });
    expect(updated.status).toBe(400);
    expect((await updated.json()).error).toBe('รูปลายเซ็นไม่ถูกต้อง');
    expect(createSalesperson).not.toHaveBeenCalled();
    expect(updateSalesperson).not.toHaveBeenCalled();
  });

  it.each([['empty', ''], ['unset', undefined]])('POST / PUT: with the cloud name %s no address is accepted — nothing saved', async (_label, value) => {
    vi.stubEnv('CLOUDINARY_CLOUD_NAME', value);
    expect((await post({ name: 'สมชาย', signatureUrl: SIGNATURE })).status).toBe(400);
    expect((await put({ signatureUrl: SIGNATURE })).status).toBe(400);
    expect(createSalesperson).not.toHaveBeenCalled();
    expect(updateSalesperson).not.toHaveBeenCalled();
    // …but a salesperson with no picture, or one removed, is still fine.
    vi.mocked(updateSalesperson).mockResolvedValue({ id: 'sp-1', name: 'สมชาย' } as never);
    expect((await post({ name: 'สมชาย', signatureUrl: '' })).status).toBe(201);
    expect((await put({ signatureUrl: null })).status).toBe(200);
  });

  it('POST / PUT: a picture on our cloud is accepted', async () => {
    vi.mocked(updateSalesperson).mockResolvedValue({ id: 'sp-1', name: 'สมชาย' } as never);
    vi.stubEnv('CLOUDINARY_CLOUD_NAME', 'someone-else');
    expect((await post({ name: 'สมชาย', signatureUrl: OTHER_CLOUD_SIGNATURE })).status).toBe(201);
    expect((await put({ signatureUrl: OTHER_CLOUD_SIGNATURE })).status).toBe(200);
    expect(createSalesperson).toHaveBeenCalledTimes(1);
    expect(updateSalesperson).toHaveBeenCalledTimes(1);
  });
});

// The salesperson a new quotation names as its ผู้อนุมัติ unless changed: ONE at
// a time (a setting row), or none.
describe('/api/salespeople/default-approver', () => {
  const url = 'http://localhost:3000/api/salespeople/default-approver';
  const putReq = (body: unknown) =>
    new NextRequest(url, {
      method: 'PUT',
      headers: { origin: 'http://localhost:3000', host: 'localhost:3000' },
      body: JSON.stringify(body),
    });

  it('401 for GET and PUT without a session — nothing read, nothing stored', async () => {
    vi.mocked(getSession).mockResolvedValue(null);
    expect((await getDefaultApprover()).status).toBe(401);
    expect((await putDefaultApprover(putReq({ salespersonId: 'sp-1' }))).status).toBe(401);
    expect(getDefaultApproverId).not.toHaveBeenCalled();
    expect(setDefaultApproverId).not.toHaveBeenCalled();
  });

  it('GET answers the stored id', async () => {
    vi.mocked(getDefaultApproverId).mockResolvedValue('sp-1');
    const res = await getDefaultApprover();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ salespersonId: 'sp-1' });
  });

  it('GET answers null when there is none', async () => {
    vi.mocked(getDefaultApproverId).mockResolvedValue(null);
    expect(await (await getDefaultApprover()).json()).toEqual({ salespersonId: null });
  });

  it('PUT stores a salesperson that exists, and answers it', async () => {
    vi.mocked(getSalesperson).mockResolvedValue({ id: 'sp-1', name: 'สมชาย' } as never);
    const res = await putDefaultApprover(putReq({ salespersonId: 'sp-1' }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ salespersonId: 'sp-1' });
    expect(getSalesperson).toHaveBeenCalledWith('sp-1');
    expect(setDefaultApproverId).toHaveBeenCalledTimes(1);
    expect(setDefaultApproverId).toHaveBeenCalledWith('sp-1');
  });

  it.each([['null', null], ['empty text', '']])('PUT with %s clears it — no salesperson is looked up', async (_label, value) => {
    const res = await putDefaultApprover(putReq({ salespersonId: value }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ salespersonId: null });
    expect(getSalesperson).not.toHaveBeenCalled();
    expect(setDefaultApproverId).toHaveBeenCalledTimes(1);
    expect(setDefaultApproverId).toHaveBeenCalledWith(null);
  });

  it('PUT with an id that names nobody is 400 "ไม่พบพนักงานขายคนนี้" — nothing stored', async () => {
    vi.mocked(getSalesperson).mockResolvedValue(null);
    const res = await putDefaultApprover(putReq({ salespersonId: 'sp-gone' }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('ไม่พบพนักงานขายคนนี้');
    expect(setDefaultApproverId).not.toHaveBeenCalled();
  });

  it('PUT with something that is not text — a number, an object, a list, or no field at all — is 400 "ข้อมูลไม่ถูกต้อง"', async () => {
    for (const body of [{ salespersonId: 5 }, { salespersonId: true }, { salespersonId: {} }, { salespersonId: ['sp-1'] }, {}, [], 'sp-1', 7]) {
      const res = await putDefaultApprover(putReq(body));
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect((await res.json()).error).toBe('ข้อมูลไม่ถูกต้อง');
    }
    expect(getSalesperson).not.toHaveBeenCalled();
    expect(setDefaultApproverId).not.toHaveBeenCalled();
  });

  it('PUT from another origin is refused, like every change', async () => {
    const res = await putDefaultApprover(
      new NextRequest(url, {
        method: 'PUT',
        headers: { origin: 'http://evil.example', host: 'localhost:3000' },
        body: JSON.stringify({ salespersonId: 'sp-1' }),
      })
    );
    expect(res.status).toBe(403);
    expect(setDefaultApproverId).not.toHaveBeenCalled();
  });
});
