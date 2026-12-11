// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';
import * as orphansRoute from '@/app/api/cloudinary/orphans/route';
import { GET, DELETE } from '@/app/api/cloudinary/orphans/route';
import { POST as otpPOST } from '@/app/api/cloudinary/orphans/otp/route';

vi.mock('@/app/lib/session', () => ({ getSession: vi.fn() }));
import { getSession } from '@/app/lib/session';

// Only the call to Cloudinary's listing is faked: the matching (extractPublicId)
// and the one delete call (destroyCloudinaryAsset → the mocked `cloudinary`
// package below) are the REAL ones, so "nothing was sent" is checked where it
// would actually be sent.
vi.mock('@/app/lib/cloudinaryHelper', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/app/lib/cloudinaryHelper')>()),
  listAllCloudinaryAssets: vi.fn(),
}));
import { listAllCloudinaryAssets, type CloudinaryAsset } from '@/app/lib/cloudinaryHelper';
import { ORPHAN_DELETE_MAX } from '@/app/lib/orphanDelete';
import { CLOUDINARY_DELETE_BLOCKED } from '@/app/lib/cloudinaryDeleteGuard';

vi.mock('@/app/lib/imageUsageHelper', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/app/lib/imageUsageHelper')>()),
  getAllUsedImageUrls: vi.fn(),
}));
import { getAllUsedImageUrls, UnreadableImageDataError } from '@/app/lib/imageUsageHelper';

vi.mock('@/app/lib/settingsStore', () => ({
  getSetting: vi.fn(),
  setSetting: vi.fn(),
  getContactEmail: vi.fn().mockResolvedValue('admin@example.com'),
}));
import { getSetting, setSetting } from '@/app/lib/settingsStore';

// otpAttempts.ts's failure counter reads/writes through a locked db.ts
// transaction (see otpAttempts.ts) — shares state with the getSetting/
// setSetting mock above via the module-level `sharedState` used below.
let sharedState = new Map<string, string>();
const conn = {
  query: vi.fn(async (sql: string, params: unknown[] = []) => {
    if (sql.includes('SELECT value FROM settings')) {
      const [key] = params as [string];
      const v = sharedState.get(key);
      return [v !== undefined ? [{ value: v }] : []];
    }
    if (sql.includes('UPDATE settings SET value = ? WHERE name = ?')) {
      const [value, key] = params as [string, string];
      sharedState.set(key, value);
      return [{ affectedRows: 1 }];
    }
    // takeOtpAttempt / claimOtpIssue: create the row with its literal default
    // if missing — never overwrite an existing one.
    if (sql.includes('ON DUPLICATE KEY UPDATE name = name')) {
      const [key] = params as [string];
      const literal = sql.includes("VALUES (?, '0')") ? '0' : '';
      if (!sharedState.has(key)) sharedState.set(key, literal);
      return [{ affectedRows: 1 }];
    }
    if (sql.includes('INSERT INTO settings')) {
      const [key, value] = params as [string, string];
      sharedState.set(key, value);
      return [{ affectedRows: 1 }];
    }
    throw new Error(`Unhandled SQL in test: ${sql}`);
  }),
};
vi.mock('@/app/lib/db', () => ({
  query: vi.fn(),
  withTransaction: vi.fn(async (fn: (c: typeof conn) => Promise<unknown>) => fn(conn)),
}));

vi.mock('@/app/lib/mailer', () => ({
  isMailConfigured: vi.fn().mockReturnValue(true),
  sendOrphanDeleteOtpEmail: vi.fn().mockResolvedValue(undefined),
}));
import { sendOrphanDeleteOtpEmail, isMailConfigured } from '@/app/lib/mailer';

vi.mock('cloudinary', () => ({
  v2: {
    config: vi.fn(),
    api: { resources: vi.fn() },
    utils: {},
    uploader: { destroy: vi.fn().mockResolvedValue({ result: 'ok' }), upload_stream: vi.fn() },
  },
}));
import { v2 as cloudinary } from 'cloudinary';

const admin = { userId: '1', username: 'admin', expiresAt: new Date() } as never;

const req = (url: string, method: string, body?: unknown) =>
  new NextRequest(url, {
    method,
    headers: { origin: 'http://localhost:3000', host: 'localhost:3000' },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

// A fresh, mutable settings-table simulation per test so the persistent
// attempt counter behaves the way it would across real requests.
function mockSettingsState(initial: Record<string, string> = {}) {
  sharedState = new Map(Object.entries(initial));
  vi.mocked(getSetting).mockImplementation(async (key: string) => sharedState.get(key) ?? null);
  vi.mocked(setSetting).mockImplementation(async (key: string, value: string) => {
    sharedState.set(key, value);
  });
  return sharedState;
}

const DAY = 24 * 60 * 60 * 1000;
const OLD = new Date(Date.now() - 30 * DAY).toISOString();
const FRESH = new Date(Date.now() - 1 * DAY).toISOString();

const asset = (id: string, createdAt: string = OLD, resourceType = 'image'): CloudinaryAsset => ({
  publicId: id,
  secureUrl: `https://res.cloudinary.com/demo/${resourceType}/upload/v1/${id}.jpg`,
  format: 'jpg',
  bytes: 1000,
  resourceType,
  createdAt,
});
const mine = (name: string, createdAt: string = OLD, resourceType = 'image') => asset(`samples/mycom/${name}`, createdAt, resourceType);

/**
 * What Cloudinary holds and what the database uses. `unused` files are listed
 * but not used; `used` are listed and used (they give the "most of it looks
 * unused" guard its room — a Cloudinary that is all unused is refused).
 */
function cloud(opts: { unused?: CloudinaryAsset[]; used?: CloudinaryAsset[] } = {}) {
  const used = opts.used ?? Array.from({ length: 80 }, (_, i) => mine(`used-${i}`));
  vi.mocked(listAllCloudinaryAssets).mockResolvedValue([...(opts.unused ?? []), ...used]);
  vi.mocked(getAllUsedImageUrls).mockResolvedValue(new Set(used.map((a) => a.secureUrl)));
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('VERCEL_ENV', 'production'); // the live site — the only place that deletes
  vi.mocked(getSession).mockResolvedValue(admin);
  vi.mocked(isMailConfigured).mockReturnValue(true);
  vi.mocked(listAllCloudinaryAssets).mockResolvedValue([]);
  vi.mocked(getAllUsedImageUrls).mockResolvedValue(new Set());
  vi.mocked(cloudinary.uploader.destroy).mockResolvedValue({ result: 'ok' });
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('GET /api/cloudinary/orphans', () => {
  it('rejects anonymous callers with 401', async () => {
    vi.mocked(getSession).mockResolvedValue(null);
    const res = await GET();
    expect(res.status).toBe(401);
  });

  it('reports orphaned assets not referenced anywhere in the DB', async () => {
    cloud({ unused: [mine('orphan-a')] });
    const res = await GET();
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.orphanCount).toBe(1);
    expect(json.orphans.map((o: CloudinaryAsset) => o.publicId)).toEqual(['samples/mycom/orphan-a']);
    expect(json.total).toBe(81);
    expect(json.inUse).toBe(80);
    expect(json.recentCount).toBe(0);
  });

  it('a file uploaded less than 7 days ago is not listed; it is counted, and is not "in use"', async () => {
    cloud({ unused: [mine('old-orphan'), mine('fresh', FRESH)] });
    const json = await (await GET()).json();
    expect(json.orphans.map((o: CloudinaryAsset) => o.publicId)).toEqual(['samples/mycom/old-orphan']);
    expect(json.orphanCount).toBe(1);
    expect(json.recentCount).toBe(1);
    expect(json.total).toBe(82);
    expect(json.inUse).toBe(80); // total − unused (the old one and the recent one)
  });

  describe('guard 1 — only the live site', () => {
    it.each(['preview', 'development', undefined])('403 with the Thai reason, and neither Cloudinary nor the database is read (VERCEL_ENV=%j)', async (env) => {
      vi.stubEnv('VERCEL_ENV', env);
      const res = await GET();
      expect(res.status).toBe(403);
      expect((await res.json()).error).toBe(CLOUDINARY_DELETE_BLOCKED);
      expect(listAllCloudinaryAssets).not.toHaveBeenCalled();
      expect(getAllUsedImageUrls).not.toHaveBeenCalled();
    });

    it('a visitor who is not logged in is told 401, not 403', async () => {
      vi.stubEnv('VERCEL_ENV', 'preview');
      vi.mocked(getSession).mockResolvedValue(null);
      expect((await GET()).status).toBe(401);
    });
  });

  it('guard 2 — most files look unused: 409 and no list', async () => {
    cloud({ unused: [mine('a'), mine('b'), mine('c')], used: [mine('u1')] });
    const res = await GET();
    expect(res.status).toBe(409);
    const json = await res.json();
    expect(json.error).toBe(
      'พบว่ารูปส่วนใหญ่ไม่ได้ใช้งาน (3 จาก 4 ไฟล์) ซึ่งผิดปกติ ระบบจึงไม่ให้ลบ — ฐานข้อมูลอาจไม่ครบ อย่าลบไฟล์เองใน Cloudinary'
    );
    expect(json.orphans).toBeUndefined();
  });

  it('guard 2 — exactly half unused is still answered', async () => {
    cloud({ unused: [mine('a'), mine('b')], used: [mine('u1'), mine('u2')] });
    const res = await GET();
    expect(res.status).toBe(200);
    expect((await res.json()).orphanCount).toBe(2);
  });

  it('guard 3 — a row of the database that cannot be read: 409 naming it', async () => {
    vi.mocked(listAllCloudinaryAssets).mockResolvedValue([mine('a')]);
    vi.mocked(getAllUsedImageUrls).mockRejectedValue(new UnreadableImageDataError('contents c1'));
    const res = await GET();
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe(
      'อ่านข้อมูลรูปบางรายการในฐานข้อมูลไม่ได้ (contents c1) ระบบจึงไม่ให้ลบรูป เพื่อความปลอดภัย'
    );
  });

  it('lists Cloudinary first, then reads the database', async () => {
    const order: string[] = [];
    vi.mocked(listAllCloudinaryAssets).mockImplementation(async () => {
      order.push('cloudinary');
      return [];
    });
    vi.mocked(getAllUsedImageUrls).mockImplementation(async () => {
      order.push('database');
      return new Set<string>();
    });
    await GET();
    expect(order).toEqual(['cloudinary', 'database']);
  });
});

describe('POST /api/cloudinary/orphans/otp', () => {
  it('resets the failed-attempt counter for the freshly issued OTP', async () => {
    mockSettingsState();
    const res = await otpPOST(req('http://localhost:3000/api/cloudinary/orphans/otp', 'POST', { imageCount: 3 }));
    expect(res.status).toBe(200);
    expect(setSetting).toHaveBeenCalledWith('orphan_delete_otp_attempts', '0');
  });

  // Same strength as every other OTP in the app; it was 5 digits.
  it('issues a 6-digit code — the one it emails', async () => {
    const state = mockSettingsState();
    await otpPOST(req('http://localhost:3000/api/cloudinary/orphans/otp', 'POST', { imageCount: 3 }));
    const code = state.get('orphan_delete_otp')!;
    expect(code).toMatch(/^\d{6}$/);
    expect(vi.mocked(sendOrphanDeleteOtpEmail).mock.calls[0][1]).toBe(code);
  });

  // Each new code resets the guess count, so unlimited re-issuing was
  // unlimited guessing (and an email every time).
  it('refuses a second code within a minute: no email, the first code stays', async () => {
    const state = mockSettingsState();
    await otpPOST(req('http://localhost:3000/api/cloudinary/orphans/otp', 'POST', { imageCount: 3 }));
    const first = state.get('orphan_delete_otp');
    state.set('orphan_delete_otp_attempts', '3');
    vi.mocked(sendOrphanDeleteOtpEmail).mockClear();

    const res = await otpPOST(req('http://localhost:3000/api/cloudinary/orphans/otp', 'POST', { imageCount: 3 }));
    expect(res.status).toBe(429);
    expect(Number(res.headers.get('Retry-After'))).toBeGreaterThan(0);
    expect(sendOrphanDeleteOtpEmail).not.toHaveBeenCalled();
    expect(state.get('orphan_delete_otp')).toBe(first);
    expect(state.get('orphan_delete_otp_attempts')).toBe('3'); // not reset
  });

  it('an invalid request does not use up the allowance', async () => {
    mockSettingsState();
    expect((await otpPOST(req('http://localhost:3000/api/cloudinary/orphans/otp', 'POST', { imageCount: 0 }))).status).toBe(400);
    expect((await otpPOST(req('http://localhost:3000/api/cloudinary/orphans/otp', 'POST', { imageCount: 3 }))).status).toBe(200);
  });

  describe('guard 1 — only the live site', () => {
    it.each(['preview', 'development', undefined])('403 with the Thai reason: no code is made, none is emailed (VERCEL_ENV=%j)', async (env) => {
      vi.stubEnv('VERCEL_ENV', env);
      const state = mockSettingsState();
      const res = await otpPOST(req('http://localhost:3000/api/cloudinary/orphans/otp', 'POST', { imageCount: 3 }));
      expect(res.status).toBe(403);
      expect((await res.json()).error).toBe(CLOUDINARY_DELETE_BLOCKED);
      expect(sendOrphanDeleteOtpEmail).not.toHaveBeenCalled();
      expect(state.has('orphan_delete_otp')).toBe(false);
    });

    it('is checked before the mail setup and the body', async () => {
      vi.stubEnv('VERCEL_ENV', 'preview');
      vi.mocked(isMailConfigured).mockReturnValue(false);
      const res = await otpPOST(req('http://localhost:3000/api/cloudinary/orphans/otp', 'POST', { imageCount: 0 }));
      expect(res.status).toBe(403);
    });

    it('a visitor who is not logged in is told 401', async () => {
      vi.stubEnv('VERCEL_ENV', 'preview');
      vi.mocked(getSession).mockResolvedValue(null);
      const res = await otpPOST(req('http://localhost:3000/api/cloudinary/orphans/otp', 'POST', { imageCount: 3 }));
      expect(res.status).toBe(401);
    });
  });
});

const ONE = [{ publicId: 'samples/mycom/orphan-1', resourceType: 'image' }];
const validOtp = () => ({
  orphan_delete_otp: '123456',
  orphan_delete_otp_expires: String(Date.now() + 100000),
});

describe('DELETE /api/cloudinary/orphans', () => {
  beforeEach(() => cloud({ unused: [mine('orphan-1')] }));

  it('has a minute to work in (it lists Cloudinary and reads every quotation)', () => {
    expect(orphansRoute.maxDuration).toBe(60);
  });

  it('rejects a malformed (wrong-length) OTP without touching the counter', async () => {
    mockSettingsState();
    const res = await DELETE(
      req('http://localhost:3000/api/cloudinary/orphans', 'DELETE', { items: [], otp: '1' })
    );
    expect(res.status).toBe(400);
  });

  it('rejects an old-style 5-digit code as malformed', async () => {
    mockSettingsState(validOtp());
    const res = await DELETE(
      req('http://localhost:3000/api/cloudinary/orphans', 'DELETE', { items: [], otp: '12345' })
    );
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('กรุณากรอกรหัสยืนยัน 6 หลัก');
  });

  it('rejects a wrong OTP (403) while attempts remain', async () => {
    mockSettingsState(validOtp());
    const res = await DELETE(
      req('http://localhost:3000/api/cloudinary/orphans', 'DELETE', { items: ONE, otp: '999999' })
    );
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe('รหัสยืนยันไม่ถูกต้อง');
  });

  it('locks out the OTP after 5 wrong attempts, even for the right code afterward', async () => {
    mockSettingsState(validOtp());

    let lastRes;
    for (let i = 0; i < 5; i++) {
      lastRes = await DELETE(
        req('http://localhost:3000/api/cloudinary/orphans', 'DELETE', { items: ONE, otp: '000000' })
      );
    }
    expect(lastRes!.status).toBe(403);
    expect((await lastRes!.json()).error).toContain('เกินจำนวนที่กำหนด');

    const afterLockout = await DELETE(
      req('http://localhost:3000/api/cloudinary/orphans', 'DELETE', { items: ONE, otp: '123456' })
    );
    expect(afterLockout.status).toBe(403);
  });

  // A burst of parallel guesses: the five guesses are taken but the code is
  // not wiped yet. The right code arriving then must still be refused.
  it('refuses even the right code once five guesses are taken, before the code is wiped', async () => {
    const state = mockSettingsState({ ...validOtp(), orphan_delete_otp_attempts: '5' });
    const res = await DELETE(
      req('http://localhost:3000/api/cloudinary/orphans', 'DELETE', { items: ONE, otp: '123456' })
    );
    expect(res.status).toBe(403);
    expect((await res.json()).error).toContain('เกินจำนวนที่กำหนด');
    expect(state.get('orphan_delete_otp')).toBe('');
  });

  it('deletes orphaned assets with a correct, unexpired OTP', async () => {
    mockSettingsState(validOtp());
    const res = await DELETE(
      req('http://localhost:3000/api/cloudinary/orphans', 'DELETE', { items: ONE, otp: '123456' })
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.deleted).toBe(1);
    expect(cloudinary.uploader.destroy).toHaveBeenCalledWith('samples/mycom/orphan-1', { resource_type: 'image' });
  });

  describe('guard 1 — only the live site', () => {
    it.each(['preview', 'development', undefined])(
      '403 with the Thai reason before the code is looked at: the code is not used up, nothing is sent (VERCEL_ENV=%j)',
      async (env) => {
        vi.stubEnv('VERCEL_ENV', env);
        const state = mockSettingsState(validOtp());
        const res = await DELETE(
          req('http://localhost:3000/api/cloudinary/orphans', 'DELETE', { items: ONE, otp: '123456' })
        );
        expect(res.status).toBe(403);
        expect((await res.json()).error).toBe(CLOUDINARY_DELETE_BLOCKED);
        expect(state.get('orphan_delete_otp')).toBe('123456');
        expect(state.has('orphan_delete_otp_attempts')).toBe(false);
        expect(listAllCloudinaryAssets).not.toHaveBeenCalled();
        expect(cloudinary.uploader.destroy).not.toHaveBeenCalled();
      }
    );

    it('a visitor who is not logged in is told 401', async () => {
      vi.stubEnv('VERCEL_ENV', 'preview');
      vi.mocked(getSession).mockResolvedValue(null);
      const res = await DELETE(
        req('http://localhost:3000/api/cloudinary/orphans', 'DELETE', { items: ONE, otp: '123456' })
      );
      expect(res.status).toBe(401);
    });
  });
});

// One delete takes at most ORPHAN_DELETE_MAX files. It used to take the first
// 50 of a longer list and answer "deleted 50"; the screen then dropped every
// selected file from its list, and the rest stayed on Cloudinary unseen.
describe('DELETE /api/cloudinary/orphans — the list, and what became of each file', () => {
  const validCode = () => mockSettingsState(validOtp());
  const ids = (n: number) => Array.from({ length: n }, (_, i) => `samples/mycom/orphan-${i}`);
  const items = (n: number) => ids(n).map((publicId) => ({ publicId, resourceType: 'image' }));
  const send = (body: unknown) => DELETE(req('http://localhost:3000/api/cloudinary/orphans', 'DELETE', body));

  it('refuses more than 50 files (400) — without comparing or using up the code, and deletes nothing', async () => {
    expect(ORPHAN_DELETE_MAX).toBe(50);
    const state = validCode();
    const res = await send({ items: items(51), otp: '123456' });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('ลบได้ครั้งละไม่เกิน 50 รูป');
    expect(state.get('orphan_delete_otp')).toBe('123456');
    expect(state.has('orphan_delete_otp_attempts')).toBe(false);
    expect(cloudinary.uploader.destroy).not.toHaveBeenCalled();
  });

  it('refuses an empty list without using up the code', async () => {
    const state = validCode();
    const res = await send({ items: [], otp: '123456' });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('ต้องระบุรายการรูป (items)');
    expect(state.get('orphan_delete_otp')).toBe('123456');
    expect(state.has('orphan_delete_otp_attempts')).toBe(false);
  });

  it('deletes all of exactly 50', async () => {
    cloud({ unused: ids(50).map((id) => asset(id)), used: Array.from({ length: 60 }, (_, i) => mine(`used-${i}`)) });
    validCode();
    const res = await send({ items: items(50), otp: '123456' });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.deleted).toBe(50);
    expect(json.deletedIds).toEqual(ids(50));
    expect(cloudinary.uploader.destroy).toHaveBeenCalledTimes(50);
  });

  it('names each file: deleted, skipped because it is in use again, or failed', async () => {
    cloud({ unused: [mine('gone'), mine('stuck')], used: [mine('in-use'), ...Array.from({ length: 5 }, (_, i) => mine(`u${i}`))] });
    validCode();
    vi.mocked(cloudinary.uploader.destroy)
      .mockResolvedValueOnce({ result: 'ok' })
      .mockResolvedValueOnce({ result: 'error' });

    const res = await send({
      items: [
        { publicId: 'samples/mycom/gone', resourceType: 'image' },
        { publicId: 'samples/mycom/in-use', resourceType: 'image' },
        { publicId: 'samples/mycom/stuck', resourceType: 'image' },
        null,
      ],
      otp: '123456',
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      deleted: 1,
      skipped: 1,
      failed: 1,
      deletedIds: ['samples/mycom/gone'],
      skippedIds: ['samples/mycom/in-use'],
      errors: ['samples/mycom/stuck: error'],
    });
  });

  it('a failure of the destroy call itself is an error for that file, and the others carry on', async () => {
    cloud({ unused: [mine('a'), mine('b')] });
    validCode();
    vi.mocked(cloudinary.uploader.destroy)
      .mockRejectedValueOnce(new Error('network down'))
      .mockResolvedValueOnce({ result: 'ok' });
    const json = await (await send({ items: [{ publicId: 'samples/mycom/a' }, { publicId: 'samples/mycom/b' }], otp: '123456' })).json();
    expect(json.errors).toEqual(['samples/mycom/a: network down']);
    expect(json.deletedIds).toEqual(['samples/mycom/b']);
  });

  it('a file uploaded less than 7 days ago is skipped, never destroyed, even if the screen asks', async () => {
    cloud({ unused: [mine('old'), mine('fresh', FRESH)] });
    validCode();
    const json = await (
      await send({ items: [{ publicId: 'samples/mycom/fresh' }, { publicId: 'samples/mycom/old' }], otp: '123456' })
    ).json();
    expect(json.skippedIds).toEqual(['samples/mycom/fresh']);
    expect(json.deletedIds).toEqual(['samples/mycom/old']);
    expect(cloudinary.uploader.destroy).toHaveBeenCalledTimes(1);
    expect(cloudinary.uploader.destroy).toHaveBeenCalledWith('samples/mycom/old', { resource_type: 'image' });
  });

  it('the resource type is Cloudinary\'s own, not what the request says', async () => {
    cloud({
      unused: [
        { ...mine('doc.pdf', OLD, 'raw'), publicId: 'samples/mycom/doc.pdf', format: 'pdf' },
        mine('pic'),
      ],
    });
    validCode();
    await send({
      items: [
        { publicId: 'samples/mycom/doc.pdf', resourceType: 'image' }, // wrong on purpose
        { publicId: 'samples/mycom/pic', resourceType: 'raw' }, // wrong on purpose
      ],
      otp: '123456',
    });
    expect(cloudinary.uploader.destroy).toHaveBeenCalledWith('samples/mycom/doc.pdf', { resource_type: 'raw' });
    expect(cloudinary.uploader.destroy).toHaveBeenCalledWith('samples/mycom/pic', { resource_type: 'image' });
  });

  it('a file no longer on Cloudinary, inside the site\'s folder, counts as deleted — without a call', async () => {
    cloud({ unused: [mine('here')] });
    validCode();
    const json = await (
      await send({ items: [{ publicId: 'samples/mycom/already-gone' }, { publicId: 'samples/mycom/here' }], otp: '123456' })
    ).json();
    expect(json.deletedIds).toEqual(['samples/mycom/already-gone', 'samples/mycom/here']);
    expect(json.deleted).toBe(2);
    expect(cloudinary.uploader.destroy).toHaveBeenCalledTimes(1);
    expect(cloudinary.uploader.destroy).toHaveBeenCalledWith('samples/mycom/here', { resource_type: 'image' });
  });

  it.each(['other-site/pic', 'samples/mycom', 'samples/mycomx/pic', 'samples/other/pic', '../samples/mycom/pic', 'pic'])(
    'an id outside the site\'s folder (%s) is an error "ไม่ใช่ไฟล์ของเว็บนี้" and nothing is sent',
    async (publicId) => {
      validCode();
      const json = await (await send({ items: [{ publicId, resourceType: 'image' }], otp: '123456' })).json();
      expect(json.errors).toEqual([`${publicId}: ไม่ใช่ไฟล์ของเว็บนี้`]);
      expect(json.deletedIds).toEqual([]);
      expect(json.failed).toBe(1);
      expect(cloudinary.uploader.destroy).not.toHaveBeenCalled();
    }
  );

  it('a file that is in use is skipped; it is never sent to Cloudinary', async () => {
    cloud({ unused: [mine('orphan')], used: [mine('used-1'), mine('used-2')] });
    validCode();
    const json = await (await send({ items: [{ publicId: 'samples/mycom/used-1' }], otp: '123456' })).json();
    expect(json.skippedIds).toEqual(['samples/mycom/used-1']);
    expect(cloudinary.uploader.destroy).not.toHaveBeenCalled();
  });

  it('the same file twice in one request is destroyed once', async () => {
    cloud({ unused: [mine('a')] });
    validCode();
    const json = await (await send({ items: [{ publicId: 'samples/mycom/a' }, { publicId: 'samples/mycom/a' }], otp: '123456' })).json();
    expect(json.deletedIds).toEqual(['samples/mycom/a']);
    expect(cloudinary.uploader.destroy).toHaveBeenCalledTimes(1);
  });

  describe('the fresh scan, after the code is accepted', () => {
    it('most files look unused: 409 and nothing is destroyed', async () => {
      cloud({ unused: [mine('a'), mine('b'), mine('c')], used: [mine('u1')] });
      validCode();
      const res = await send({ items: [{ publicId: 'samples/mycom/a' }], otp: '123456' });
      expect(res.status).toBe(409);
      expect((await res.json()).error).toBe(
        'พบว่ารูปส่วนใหญ่ไม่ได้ใช้งาน (3 จาก 4 ไฟล์) ซึ่งผิดปกติ ระบบจึงไม่ให้ลบ — ฐานข้อมูลอาจไม่ครบ อย่าลบไฟล์เองใน Cloudinary'
      );
      expect(cloudinary.uploader.destroy).not.toHaveBeenCalled();
    });

    it('a row of the database cannot be read: 409 naming it, nothing is destroyed', async () => {
      vi.mocked(listAllCloudinaryAssets).mockResolvedValue([mine('a')]);
      vi.mocked(getAllUsedImageUrls).mockRejectedValue(new UnreadableImageDataError('quotations q1'));
      validCode();
      const res = await send({ items: [{ publicId: 'samples/mycom/a' }], otp: '123456' });
      expect(res.status).toBe(409);
      expect((await res.json()).error).toBe(
        'อ่านข้อมูลรูปบางรายการในฐานข้อมูลไม่ได้ (quotations q1) ระบบจึงไม่ให้ลบรูป เพื่อความปลอดภัย'
      );
      expect(cloudinary.uploader.destroy).not.toHaveBeenCalled();
    });

    it('the code is checked as before: a wrong code never reaches the scan', async () => {
      validCode();
      const res = await send({ items: [{ publicId: 'samples/mycom/a' }], otp: '000000' });
      expect(res.status).toBe(403);
      expect(listAllCloudinaryAssets).not.toHaveBeenCalled();
    });
  });
});
