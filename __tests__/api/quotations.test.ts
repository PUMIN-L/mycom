// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';
import { GET as listGET, POST as savePOST } from '@/app/api/quotations/route';
import { GET as docnosGET } from '@/app/api/quotations/docnos/route';
import { GET as cleanupGET, maxDuration as cleanupMaxDuration } from '@/app/api/quotations/cleanup/route';

// Quotation persistence layer — fully mocked so no DB/Cloudinary is touched.
// DocNoConflictError is a real class in the mock so the route's `instanceof`
// check (→ 409) works against the same reference.
vi.mock('@/app/lib/quotationStore', () => ({
  listQuotations: vi.fn(),
  saveQuotationAtomic: vi.fn(),
  DocNoConflictError: class DocNoConflictError extends Error {
    constructor(public docNo: string) {
      super(`docNo ${docNo} conflict`);
      this.name = 'DocNoConflictError';
    }
  },
  listRecentDocNos: vi.fn(),
  listDocNosByBase: vi.fn(),
  purgeExpiredQuotations: vi.fn(),
  purgeOldDocNos: vi.fn(),
}));
import {
  listQuotations,
  saveQuotationAtomic,
  DocNoConflictError,
  listRecentDocNos,
  listDocNosByBase,
  purgeExpiredQuotations,
  purgeOldDocNos,
} from '@/app/lib/quotationStore';

// The nightly cron also purges expired alert snoozes. Mocked so no DB is
// touched; what it deletes is asserted in __tests__/lib/crmStore.test.ts.
vi.mock('@/app/lib/crmStore', () => ({ purgeExpiredAlertSnoozes: vi.fn() }));
import { purgeExpiredAlertSnoozes } from '@/app/lib/crmStore';

vi.mock('@/app/lib/poStore', () => ({ purgeExpiredPurchaseOrders: vi.fn() }));
import { purgeExpiredPurchaseOrders } from '@/app/lib/poStore';

// What it deletes is asserted in __tests__/lib/loginThrottle.test.ts.
vi.mock('@/app/lib/loginThrottle', () => ({ purgeExpiredLoginFailures: vi.fn() }));
import { purgeExpiredLoginFailures } from '@/app/lib/loginThrottle';

// The 30-day notice before accounting documents are deleted (Q7.2). What it reads, emails and writes is asserted in
// __tests__/lib/accountingRetentionNotice.test.ts; here only how the nightly route runs it.
vi.mock('@/app/lib/accounting/retentionNotice', () => ({ sendRetentionNotices: vi.fn() }));
import { sendRetentionNotices } from '@/app/lib/accounting/retentionNotice';

// The 6-year delete itself (Q7.3). What it reads, checks and deletes is asserted in
// __tests__/lib/accountingRetentionDelete.test.ts; here only how the nightly route runs it.
vi.mock('@/app/lib/accounting/retentionDelete', () => ({ runRetentionDeletes: vi.fn() }));
import { runRetentionDeletes } from '@/app/lib/accounting/retentionDelete';

// Drive the REAL requireAuth/withRoute by controlling getSession (null = anon).
vi.mock('@/app/lib/session', () => ({ getSession: vi.fn() }));
import { getSession } from '@/app/lib/session';

// The save route checks the signature pictures with salesStore (the REAL one,
// so the check under test is the production one); its two imports that reach
// the database / next/cache are faked so nothing is touched.
vi.mock('@/app/lib/db', () => ({ query: vi.fn(), withTransaction: vi.fn() }));
vi.mock('@/app/lib/settingsStore', () => ({ getSetting: vi.fn(), setSetting: vi.fn() }));

const adminSession = { userId: '1', username: 'admin', expiresAt: new Date() } as any;

// POST goes through the REAL withRoute same-origin guard → origin+host must match.
const postReq = (body: any) =>
  new NextRequest('http://localhost/api/quotations', {
    method: 'POST',
    headers: { origin: 'http://localhost', host: 'localhost' },
    body: JSON.stringify(body),
  });

describe('Quotations API', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getSession).mockResolvedValue(null); // default: anonymous
  });

  describe('GET /api/quotations (list)', () => {
    it('rejects anonymous callers with 401', async () => {
      const res = await listGET();
      expect(res.status).toBe(401);
      expect((await res.json()).error).toBe('Unauthorized');
      expect(listQuotations).not.toHaveBeenCalled();
    });

    it('returns the summary list to a logged-in admin', async () => {
      vi.mocked(getSession).mockResolvedValue(adminSession);
      const rows = [
        { id: 'q1', docNo: 'D-1', createdAt: '2026-01-01', customer: 'ACME', total: 100 },
      ];
      vi.mocked(listQuotations).mockResolvedValue(rows as any);
      const res = await listGET();
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual(rows);
    });

    it('passes ?search / ?limit through to the store (2-year retention needs SQL-side filtering)', async () => {
      vi.mocked(getSession).mockResolvedValue(adminSession);
      vi.mocked(listQuotations).mockResolvedValue([] as any);
      const res = await listGET(
        new NextRequest('http://localhost/api/quotations?search=ACME&limit=25')
      );
      expect(res.status).toBe(200);
      expect(listQuotations).toHaveBeenCalledWith({ search: 'ACME', limit: 25 });
    });

    it('sends no filter when neither param is given, keeping the previous full list', async () => {
      vi.mocked(getSession).mockResolvedValue(adminSession);
      vi.mocked(listQuotations).mockResolvedValue([] as any);
      await listGET(new NextRequest('http://localhost/api/quotations'));
      expect(listQuotations).toHaveBeenCalledWith({ search: undefined, limit: undefined });
    });
  });

  describe('POST /api/quotations (save)', () => {
    it('rejects anonymous callers with 401, without saving', async () => {
      const res = await savePOST(postReq({ id: 'q1' }));
      expect(res.status).toBe(401);
      expect(saveQuotationAtomic).not.toHaveBeenCalled();
    });

    it('returns 400 when id is missing', async () => {
      vi.mocked(getSession).mockResolvedValue(adminSession);
      const res = await savePOST(postReq({ docNo: 'D-1' }));
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe('ต้องระบุ id ของเอกสาร');
      expect(saveQuotationAtomic).not.toHaveBeenCalled();
    });

    it('returns 400 and never saves when the line items compute a negative grand total', async () => {
      vi.mocked(getSession).mockResolvedValue(adminSession);
      const res = await savePOST(
        postReq({
          id: 'q1',
          docNo: 'D-1',
          data: { items: [{ qty: -5, unitPrice: 1000 }] },
        })
      );
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe(
        'ยอดรวมสุทธิต้องไม่ติดลบ กรุณาตรวจสอบรายการสินค้า'
      );
      expect(saveQuotationAtomic).not.toHaveBeenCalled();
    });

    it('returns 409 when the atomic save reports a docNo conflict', async () => {
      vi.mocked(getSession).mockResolvedValue(adminSession);
      vi.mocked(saveQuotationAtomic).mockRejectedValue(
        new (DocNoConflictError as any)('D-1')
      );
      const res = await savePOST(postReq({ id: 'q1', docNo: 'D-1' }));
      expect(res.status).toBe(409);
      expect((await res.json()).error).toBe(
        'เลขที่ใบเสนอราคานี้ถูกใช้ไปแล้ว กรุณาเปลี่ยนเลขที่'
      );
    });

    it('saves + reserves the docNo atomically on success', async () => {
      vi.mocked(getSession).mockResolvedValue(adminSession);
      vi.mocked(saveQuotationAtomic).mockResolvedValue(undefined);
      const res = await savePOST(postReq({ id: 'q1', docNo: 'D-1', data: { foo: 'bar' } }));
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ id: 'q1' });

      expect(saveQuotationAtomic).toHaveBeenCalledTimes(1);
      const saved = vi.mocked(saveQuotationAtomic).mock.calls[0][0];
      expect(saved.id).toBe('q1');
      expect(saved.docNo).toBe('D-1');
      expect(saved.data).toEqual({ foo: 'bar' });
      expect(saved.uploadedImages).toEqual([]); // no valid Cloudinary URLs supplied
      expect(typeof saved.createdAt).toBe('string');
    });

    // Step 5.2: a quotation carries the signature pictures it was saved with
    // (sellerSignatureUrl, approverSignatureUrl). They are printed on a paper
    // sent to a customer, so only a picture in OUR signatures folder on OUR
    // cloud may be stored; anything else is dropped from the data (the save
    // itself still succeeds).
    describe('signature pictures in the data (step 5.2)', () => {
      const OURS_SELLER = 'https://res.cloudinary.com/demo/image/upload/v1700000000/samples/mycom/signatures/wichai.png';
      const OURS_APPROVER = 'https://res.cloudinary.com/demo/image/upload/v1700000001/samples/mycom/signatures/somsri.jpg';

      beforeEach(() => {
        vi.stubEnv('CLOUDINARY_CLOUD_NAME', 'demo');
        vi.mocked(getSession).mockResolvedValue(adminSession);
        vi.mocked(saveQuotationAtomic).mockResolvedValue(undefined);
      });
      afterEach(() => {
        vi.unstubAllEnvs();
      });

      async function savedData(data: Record<string, unknown>) {
        const res = await savePOST(postReq({ id: 'q1', docNo: 'D-1', data }));
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ id: 'q1' });
        expect(saveQuotationAtomic).toHaveBeenCalledTimes(1);
        return vi.mocked(saveQuotationAtomic).mock.calls[0][0].data as Record<string, unknown>;
      }

      it('keeps both pictures when they are ours', async () => {
        const data = await savedData({
          sellerName: 'คุณวิชัย',
          sellerSignatureUrl: OURS_SELLER,
          approverId: 's2',
          approverName: 'คุณสมศรี',
          approverSignatureUrl: OURS_APPROVER,
        });
        expect(data.sellerSignatureUrl).toBe(OURS_SELLER);
        expect(data.approverSignatureUrl).toBe(OURS_APPROVER);
        expect(data.approverName).toBe('คุณสมศรี');
        expect(data.approverId).toBe('s2');
        expect(data.sellerName).toBe('คุณวิชัย');
      });

      it('drops a picture on somebody else\'s cloud, and still saves', async () => {
        const other = OURS_SELLER.replace('/demo/', '/someone-else/');
        const data = await savedData({
          sellerName: 'คุณวิชัย',
          sellerSignatureUrl: other,
          approverSignatureUrl: OURS_APPROVER,
        });
        expect(data).not.toHaveProperty('sellerSignatureUrl');
        expect(data.approverSignatureUrl).toBe(OURS_APPROVER); // the other one is not touched
        expect(data.sellerName).toBe('คุณวิชัย');
      });

      it.each([
        ['a foreign host', 'https://evil.example.com/samples/mycom/signatures/x.png'],
        ['a picture outside the signatures folder', 'https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/products/x.png'],
        ['a script address', 'javascript:alert(1)'],
        ['a data address', 'data:image/png;base64,AAAA'],
        ['a plain word', 'not-a-url'],
        ['an empty text', ''],
      ])('drops both pictures when each one is %s', async (_label, bad) => {
        const data = await savedData({
          sellerSignatureUrl: bad,
          approverSignatureUrl: bad,
          approverName: 'คุณสมศรี',
        });
        expect(data).not.toHaveProperty('sellerSignatureUrl');
        expect(data).not.toHaveProperty('approverSignatureUrl');
        expect(data.approverName).toBe('คุณสมศรี');
      });

      it.each([
        ['a number', 42],
        ['an object', { url: OURS_SELLER }],
        ['a list', [OURS_SELLER]],
        ['null', null],
        ['true', true],
      ])('drops a picture that is %s instead of text', async (_label, bad) => {
        const data = await savedData({ sellerSignatureUrl: bad, approverSignatureUrl: bad });
        expect(data).not.toHaveProperty('sellerSignatureUrl');
        expect(data).not.toHaveProperty('approverSignatureUrl');
      });

      it('accepts nothing when the cloud name is not set', async () => {
        vi.stubEnv('CLOUDINARY_CLOUD_NAME', '');
        const data = await savedData({
          sellerSignatureUrl: OURS_SELLER,
          approverSignatureUrl: OURS_APPROVER,
          sellerName: 'คุณวิชัย',
        });
        expect(data).not.toHaveProperty('sellerSignatureUrl');
        expect(data).not.toHaveProperty('approverSignatureUrl');
        expect(data.sellerName).toBe('คุณวิชัย');
      });

      it('leaves a quotation without signatures exactly as it came (no keys added, not copied)', async () => {
        const data = await savedData({ sellerName: 'คุณวิชัย', items: [] });
        expect(data).toStrictEqual({ sellerName: 'คุณวิชัย', items: [] });
      });

      it('never lists a signature picture in the images to delete with the quotation', async () => {
        const res = await savePOST(
          postReq({
            id: 'q1',
            docNo: 'D-1',
            data: { sellerSignatureUrl: OURS_SELLER, approverSignatureUrl: OURS_APPROVER },
          }),
        );
        expect(res.status).toBe(200);
        expect(vi.mocked(saveQuotationAtomic).mock.calls[0][0].uploadedImages).toEqual([]);
      });
    });

    // The quotation logo library (the owner, 2026-12-16): a quotation keeps the logo it was saved with as `logoUrl` in
    // its data — ONLY for an uploaded logo (none = the built-in one). It is printed on a paper sent to a customer, so
    // only an address in OUR logos folder on OUR cloud is stored; anything else is taken out and the save goes on.
    describe('logo in the data (the quotation logo library)', () => {
      const OURS_LOGO = 'https://res.cloudinary.com/demo/image/upload/v1700000000/samples/mycom/logos/acme.png';
      const OURS_SIGNATURE = 'https://res.cloudinary.com/demo/image/upload/v1700000000/samples/mycom/signatures/wichai.png';

      beforeEach(() => {
        vi.stubEnv('CLOUDINARY_CLOUD_NAME', 'demo');
        vi.mocked(getSession).mockResolvedValue(adminSession);
        vi.mocked(saveQuotationAtomic).mockResolvedValue(undefined);
      });
      afterEach(() => {
        vi.unstubAllEnvs();
      });

      async function savedData(data: Record<string, unknown>) {
        const res = await savePOST(postReq({ id: 'q1', docNo: 'D-1', data }));
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ id: 'q1' });
        expect(saveQuotationAtomic).toHaveBeenCalledTimes(1);
        return vi.mocked(saveQuotationAtomic).mock.calls[0][0].data as Record<string, unknown>;
      }

      it('keeps a logo that is ours, and everything else beside it', async () => {
        const data = await savedData({ logoUrl: OURS_LOGO, customerCompany: 'บริษัท ก', items: [] });
        expect(data.logoUrl).toBe(OURS_LOGO);
        expect(data.customerCompany).toBe('บริษัท ก');
        expect(data.items).toEqual([]);
      });

      it('drops a logo on somebody else\'s cloud, and still saves', async () => {
        const data = await savedData({ logoUrl: OURS_LOGO.replace('/demo/', '/someone-else/'), customerCompany: 'บริษัท ก' });
        expect(data).not.toHaveProperty('logoUrl');
        expect(data.customerCompany).toBe('บริษัท ก');
      });

      it.each([
        ['a signature picture (the signatures folder)', OURS_SIGNATURE],
        ['a picture in the plain upload folder', 'https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/x.png'],
        ['a foreign host', 'https://evil.example.com/samples/mycom/logos/x.png'],
        ['an address with a query string', `${OURS_LOGO}?x=1`],
        ['the built-in logo\'s own path (the built-in is never stored)', '/images/profinlab-logo-wordmark.png'],
        ['a script address', 'javascript:alert(1)'],
        ['a data address', 'data:image/png;base64,AAAA'],
        ['a plain word', 'not-a-url'],
        ['an empty text', ''],
      ])('drops a logo that is %s', async (_label, bad) => {
        const data = await savedData({ logoUrl: bad, customerCompany: 'บริษัท ก' });
        expect(data).not.toHaveProperty('logoUrl');
        expect(data.customerCompany).toBe('บริษัท ก');
      });

      it.each([
        ['a number', 42],
        ['an object', { url: OURS_LOGO }],
        ['a list', [OURS_LOGO]],
        ['null', null],
        ['true', true],
      ])('drops a logo that is %s instead of text', async (_label, bad) => {
        const data = await savedData({ logoUrl: bad });
        expect(data).not.toHaveProperty('logoUrl');
      });

      it('accepts nothing when the cloud name is not set', async () => {
        vi.stubEnv('CLOUDINARY_CLOUD_NAME', '');
        const data = await savedData({ logoUrl: OURS_LOGO, customerCompany: 'บริษัท ก' });
        expect(data).not.toHaveProperty('logoUrl');
        expect(data.customerCompany).toBe('บริษัท ก');
      });

      it('leaves a quotation without a logo exactly as it came (no key added, not copied)', async () => {
        const data = await savedData({ customerCompany: 'บริษัท ก', items: [] });
        expect(data).toStrictEqual({ customerCompany: 'บริษัท ก', items: [] });
      });

      it('the logo and the signatures are judged each on their own: a bad one never removes a good one', async () => {
        const data = await savedData({
          logoUrl: OURS_LOGO,
          sellerSignatureUrl: OURS_LOGO, // a logo is not a signature
          approverSignatureUrl: OURS_SIGNATURE,
        });
        expect(data.logoUrl).toBe(OURS_LOGO);
        expect(data).not.toHaveProperty('sellerSignatureUrl');
        expect(data.approverSignatureUrl).toBe(OURS_SIGNATURE);

        vi.clearAllMocks();
        vi.mocked(saveQuotationAtomic).mockResolvedValue(undefined);
        const swapped = await savedData({ logoUrl: OURS_SIGNATURE, sellerSignatureUrl: OURS_SIGNATURE });
        expect(swapped).not.toHaveProperty('logoUrl'); // a signature is not a logo
        expect(swapped.sellerSignatureUrl).toBe(OURS_SIGNATURE);
      });

      it('never lists a logo in the images to delete with the quotation', async () => {
        const res = await savePOST(postReq({ id: 'q1', docNo: 'D-1', data: { logoUrl: OURS_LOGO }, uploadedImages: [] }));
        expect(res.status).toBe(200);
        expect(vi.mocked(saveQuotationAtomic).mock.calls[0][0].uploadedImages).toEqual([]);
      });
    });
  });

  describe('GET /api/quotations/docnos (reserved-number ledger)', () => {
    it('rejects anonymous callers with 401', async () => {
      const res = await docnosGET();
      expect(res.status).toBe(401);
      expect(listRecentDocNos).not.toHaveBeenCalled();
    });

    it('returns the ledger to a logged-in admin', async () => {
      vi.mocked(getSession).mockResolvedValue(adminSession);
      const ledger = [{ docNo: 'D-1', quotationId: 'q1' }];
      vi.mocked(listRecentDocNos).mockResolvedValue(ledger as any);
      const res = await docnosGET();
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual(ledger);
    });

    // ?base= — what the version picker uses. The recent window is useless to
    // it: quotations are kept two years, so the document being cloned is
    // usually far older than 7 days and its v1 would be invisible.
    it('returns every number under ?base= instead of the recent window', async () => {
      vi.mocked(getSession).mockResolvedValue(adminSession);
      const versions = [
        { docNo: 'QT260719-23', quotationId: 'q1' },
        { docNo: 'QT260719-23v1', quotationId: 'q2' },
      ];
      vi.mocked(listDocNosByBase).mockResolvedValue(versions as any);
      const res = await docnosGET(
        new NextRequest('http://localhost/api/quotations/docnos?base=QT260719-23')
      );
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual(versions);
      expect(listDocNosByBase).toHaveBeenCalledWith('QT260719-23');
      expect(listRecentDocNos).not.toHaveBeenCalled();
    });

    it('falls back to the recent window for a blank ?base=', async () => {
      vi.mocked(getSession).mockResolvedValue(adminSession);
      vi.mocked(listRecentDocNos).mockResolvedValue([] as any);
      const res = await docnosGET(
        new NextRequest('http://localhost/api/quotations/docnos?base=%20%20')
      );
      expect(res.status).toBe(200);
      expect(listRecentDocNos).toHaveBeenCalled();
      expect(listDocNosByBase).not.toHaveBeenCalled();
    });

    // A day has TWO legitimate prefixes — the current DDMMYY shape and the
    // legacy YYMMDD one — and the MINT has to see both in one answer. Reading
    // only the first would leave the numbers issued under the other shape
    // invisible, which is the whole reason the mint stopped using the 7-day
    // window in the first place.
    it('merges every repeated ?base= into one de-duplicated answer', async () => {
      vi.mocked(getSession).mockResolvedValue(adminSession);
      vi.mocked(listDocNosByBase).mockImplementation(async (base) =>
        base === 'QT251026-'
          ? [{ docNo: 'QT251026-22', quotationId: 'q-2025' }]
          : [{ docNo: 'QT261025-40', quotationId: 'q-legacy' }]
      );
      const res = await docnosGET(
        new NextRequest(
          'http://localhost/api/quotations/docnos?base=QT251026-&base=QT261025-'
        )
      );
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual([
        { docNo: 'QT251026-22', quotationId: 'q-2025' },
        { docNo: 'QT261025-40', quotationId: 'q-legacy' },
      ]);
      expect(listDocNosByBase).toHaveBeenCalledTimes(2);
      expect(listDocNosByBase).toHaveBeenCalledWith('QT251026-');
      expect(listDocNosByBase).toHaveBeenCalledWith('QT261025-');
      expect(listRecentDocNos).not.toHaveBeenCalled();
    });

    // On the dates where DDMMYY == YYMMDD (26 Sep 2026 → "260926" both ways)
    // the caller sends the same base twice.
    it('asks once, and returns one row, for a base repeated verbatim', async () => {
      vi.mocked(getSession).mockResolvedValue(adminSession);
      vi.mocked(listDocNosByBase).mockResolvedValue([
        { docNo: 'QT260926-22', quotationId: 'q1' },
      ]);
      const res = await docnosGET(
        new NextRequest(
          'http://localhost/api/quotations/docnos?base=QT260926-&base=QT260926-'
        )
      );
      expect(await res.json()).toEqual([{ docNo: 'QT260926-22', quotationId: 'q1' }]);
      expect(listDocNosByBase).toHaveBeenCalledTimes(1);
    });

    it('drops blank repeats instead of falling back to the recent window', async () => {
      vi.mocked(getSession).mockResolvedValue(adminSession);
      vi.mocked(listDocNosByBase).mockResolvedValue([]);
      const res = await docnosGET(
        new NextRequest('http://localhost/api/quotations/docnos?base=%20%20&base=QT251026-')
      );
      expect(res.status).toBe(200);
      expect(listDocNosByBase).toHaveBeenCalledTimes(1);
      expect(listDocNosByBase).toHaveBeenCalledWith('QT251026-');
      expect(listRecentDocNos).not.toHaveBeenCalled();
    });

    // ── The fan-out bound ────────────────────────────────────────────────
    // Every distinct base is its own LIKE scan and they all run at once, so an
    // unbounded `base` list turns one authenticated request into as many
    // concurrent non-indexable scans against the shared TiDB instance as the
    // caller cares to name. Two is all any real caller needs.
    it('refuses a base list longer than the bound instead of scanning for all of it', async () => {
      vi.mocked(getSession).mockResolvedValue(adminSession);
      const many = Array.from({ length: 200 }, (_, i) => `base=QT2510${i}-`).join('&');
      const res = await docnosGET(
        new NextRequest(`http://localhost/api/quotations/docnos?${many}`)
      );
      expect(res.status).toBe(400);
      // Thai, like every other message this admin UI shows.
      expect((await res.json()).error).toMatch(/ขอเลขที่ได้สูงสุด 4 ชุดต่อหนึ่งคำขอ/);
      // Not one scan issued — refused before the fan-out, not trimmed to four.
      expect(listDocNosByBase).not.toHaveBeenCalled();
      // And NOT quietly answered from the 7-day window either: an answer about
      // a different question is exactly what the mint must never receive.
      expect(listRecentDocNos).not.toHaveBeenCalled();
    });

    // Five is a refusal even when they would de-duplicate down to one: the
    // bound is on what the request asked for, and no caller of this app asks
    // about five bases.
    it('refuses five bases, and answers four', async () => {
      vi.mocked(getSession).mockResolvedValue(adminSession);
      vi.mocked(listDocNosByBase).mockResolvedValue([]);
      const url = (n: number) =>
        `http://localhost/api/quotations/docnos?${Array.from(
          { length: n },
          (_, i) => `base=QT26010${i}-`
        ).join('&')}`;

      const five = await docnosGET(new NextRequest(url(5)));
      expect(five.status).toBe(400);
      expect(listDocNosByBase).not.toHaveBeenCalled();

      const four = await docnosGET(new NextRequest(url(4)));
      expect(four.status).toBe(200);
      expect(listDocNosByBase).toHaveBeenCalledTimes(4);
    });

    it('still rejects anonymous callers when a base is supplied', async () => {
      const res = await docnosGET(
        new NextRequest('http://localhost/api/quotations/docnos?base=QT260719-23')
      );
      expect(res.status).toBe(401);
      expect(listDocNosByBase).not.toHaveBeenCalled();
    });
  });

  describe('GET /api/quotations/cleanup (cron)', () => {
    const cleanupReq = (authHeader?: string) =>
      new NextRequest('http://localhost/api/quotations/cleanup', {
        method: 'GET',
        headers: authHeader ? { authorization: authHeader } : {},
      });

    // Nothing to delete tonight: the result of a run that found no set the owner had been told about.
    const NO_DELETES = { deletedSets: 0, deletedDocs: 0, machinesKept: 0, waiting: 0, skipped: [], failed: 0, more: false, paused: false };

    const ORIGINAL = process.env.CRON_SECRET;
    beforeEach(() => {
      process.env.CRON_SECRET = 'cron-test-secret';
      vi.mocked(sendRetentionNotices).mockReset();
      vi.mocked(sendRetentionNotices).mockResolvedValue({ status: 'none', sets: 0, documents: 0, deleteOn: null });
      vi.mocked(runRetentionDeletes).mockReset();
      vi.mocked(runRetentionDeletes).mockResolvedValue(NO_DELETES);
    });
    afterEach(() => {
      if (ORIGINAL === undefined) delete process.env.CRON_SECRET;
      else process.env.CRON_SECRET = ORIGINAL;
    });

    it('returns 401 when the Authorization header is missing', async () => {
      const res = await cleanupGET(cleanupReq());
      expect(res.status).toBe(401);
      expect(purgeExpiredQuotations).not.toHaveBeenCalled();
    });

    it('returns 401 when the Bearer secret is wrong', async () => {
      const res = await cleanupGET(cleanupReq('Bearer wrong-secret'));
      expect(res.status).toBe(401);
      expect(purgeExpiredQuotations).not.toHaveBeenCalled();
    });

    it('returns 401 when CRON_SECRET is not configured (fails closed)', async () => {
      delete process.env.CRON_SECRET;
      const res = await cleanupGET(cleanupReq('Bearer anything'));
      expect(res.status).toBe(401);
      expect(purgeExpiredQuotations).not.toHaveBeenCalled();
    });

    it('logs a distinct, greppable line when CRON_SECRET is unset (disabled cron)', async () => {
      delete process.env.CRON_SECRET;
      const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
      try {
        await cleanupGET(cleanupReq('Bearer anything'));
        const line = spy.mock.calls.map((c) => String(c[0])).join('\n');
        expect(line).toContain('[cron:quotations-cleanup]');
        expect(line).toContain('DISABLED');
        expect(line).toContain('CRON_SECRET');
      } finally {
        spy.mockRestore();
      }
    });

    it('does not log the disabled line when the secret IS set but the caller is wrong', async () => {
      const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
      try {
        await cleanupGET(cleanupReq('Bearer wrong-secret'));
        expect(spy).not.toHaveBeenCalled();
      } finally {
        spy.mockRestore();
      }
    });

    it('gives an unauthorised caller the SAME body whether or not the secret is configured', async () => {
      const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
      try {
        const configured = await cleanupGET(cleanupReq('Bearer wrong-secret'));
        delete process.env.CRON_SECRET;
        const unconfigured = await cleanupGET(cleanupReq('Bearer wrong-secret'));
        // The "cron is switched off" signal belongs in the log only — a prober
        // must not be able to tell the two states apart from the response.
        expect(configured.status).toBe(401);
        expect(configured.status).toBe(unconfigured.status);
        expect(await configured.clone().json()).toEqual(
          await unconfigured.clone().json()
        );
        // Headers too, not just the body: a differing content-type or length
        // would be just as good an oracle as a differing message.
        const headersOf = (r: Response) =>
          [...r.headers.entries()].sort(([a], [b]) => a.localeCompare(b));
        expect(headersOf(configured)).toEqual(headersOf(unconfigured));
        // And byte-for-byte, so a whitespace or key-order difference cannot
        // sneak past the structural JSON comparison above.
        expect(await configured.text()).toBe(await unconfigured.text());
      } finally {
        spy.mockRestore();
      }
    });

    it('purges quotations; on a night with nothing for the 6-year delete to do, billingDeleted is 0 and the delete says ok', async () => {
      vi.mocked(purgeExpiredQuotations).mockResolvedValue(3);
      vi.mocked(purgeExpiredAlertSnoozes).mockResolvedValue(2);
      vi.mocked(purgeExpiredPurchaseOrders).mockResolvedValue(0);
      vi.mocked(purgeExpiredLoginFailures).mockResolvedValue(4);
      const res = await cleanupGET(cleanupReq('Bearer cron-test-secret'));
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({
        ok: true, deleted: 3, billingDeleted: 0, docNosPurged: 0, snoozesPurged: 2, posPurged: 0,
        loginFailuresPurged: 4, retentionNotice: 'none', retentionSets: 0, retentionDocs: 0,
        retentionDelete: 'ok', retentionDeletedSets: 0, retentionWaiting: 0, retentionMore: false, retentionPaused: false,
      });
      // Retention widened 30 -> 730 days (2 years): this business's sales cycle
      // runs for months, so the old window purged quotations right when the
      // customer decided to buy.
      expect(purgeExpiredQuotations).toHaveBeenCalledWith(730);
    });

    // ── Expired alert snoozes ──────────────────────────────────────────────
    it('purges expired alert snoozes in the same nightly run', async () => {
      vi.mocked(purgeExpiredQuotations).mockResolvedValue(0);
      vi.mocked(purgeExpiredAlertSnoozes).mockResolvedValue(7);
      vi.mocked(purgeExpiredPurchaseOrders).mockResolvedValue(0);
      const res = await cleanupGET(cleanupReq('Bearer cron-test-secret'));
      expect(res.status).toBe(200);
      expect((await res.json()).snoozesPurged).toBe(7);
      // No argument: the store defaults to today in Bangkok, and the boundary
      // rule lives with the SQL rather than being restated by every caller.
      expect(purgeExpiredAlertSnoozes).toHaveBeenCalledWith();
    });

    it('does not purge snoozes for an unauthorised caller', async () => {
      const res = await cleanupGET(cleanupReq('Bearer wrong-secret'));
      expect(res.status).toBe(401);
      expect(purgeExpiredAlertSnoozes).not.toHaveBeenCalled();
      expect(purgeExpiredLoginFailures).not.toHaveBeenCalled();
    });

    // ── Ended login lockout windows ────────────────────────────────────────
    it('purges ended login lockout rows in the same run and logs the count', async () => {
      vi.mocked(purgeExpiredQuotations).mockResolvedValue(0);
      vi.mocked(purgeExpiredAlertSnoozes).mockResolvedValue(0);
      vi.mocked(purgeExpiredPurchaseOrders).mockResolvedValue(0);
      vi.mocked(purgeExpiredLoginFailures).mockResolvedValue(12);
      const spy = vi.spyOn(console, 'log').mockImplementation(() => {});
      try {
        const res = await cleanupGET(cleanupReq('Bearer cron-test-secret'));
        expect(res.status).toBe(200);
        expect((await res.json()).loginFailuresPurged).toBe(12);
        // No argument: "now" is the store's default.
        expect(purgeExpiredLoginFailures).toHaveBeenCalledWith();
        expect(String(spy.mock.calls.at(-1)![0])).toContain('loginFailuresPurged=12');
      } finally {
        spy.mockRestore();
      }
    });

    it('fails the whole run when the login-row purge throws', async () => {
      vi.mocked(purgeExpiredQuotations).mockResolvedValue(0);
      vi.mocked(purgeExpiredAlertSnoozes).mockResolvedValue(0);
      vi.mocked(purgeExpiredPurchaseOrders).mockResolvedValue(0);
      vi.mocked(purgeExpiredLoginFailures).mockRejectedValueOnce(new Error('db down'));
      const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
      try {
        expect((await cleanupGET(cleanupReq('Bearer cron-test-secret'))).status).toBe(500);
      } finally {
        spy.mockRestore();
      }
    });

    it('reports the snooze count on the greppable success line, in English like the rest', async () => {
      vi.mocked(purgeExpiredQuotations).mockResolvedValue(1);
      vi.mocked(purgeExpiredAlertSnoozes).mockResolvedValue(5);
      vi.mocked(purgeExpiredPurchaseOrders).mockResolvedValue(0);
      const spy = vi.spyOn(console, 'log').mockImplementation(() => {});
      try {
        await cleanupGET(cleanupReq('Bearer cron-test-secret'));
        const line = String(spy.mock.calls.at(-1)![0]);
        expect(line).toContain('[cron:quotations-cleanup] ok');
        expect(line).toContain('snoozesPurged=5');
      } finally {
        spy.mockRestore();
      }
    });

    it('fails the whole run when the snooze purge throws, instead of losing it silently', async () => {
      vi.mocked(purgeExpiredQuotations).mockResolvedValue(0);
      vi.mocked(purgeExpiredAlertSnoozes).mockRejectedValue(new Error('db down'));
      const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
      try {
        const res = await cleanupGET(cleanupReq('Bearer cron-test-secret'));
        // 500 → Vercel marks the cron run FAILED.
        expect(res.status).toBe(500);
        expect(spy.mock.calls.some((c) => String(c[0]).includes('[cron:quotations-cleanup] FAILED'))).toBe(true);
      } finally {
        spy.mockRestore();
      }
    });

    // ── The 30-day notice before accounting documents are deleted (Q7.2) ──
    it('runs the retention notice AFTER the purges, and reports it in the JSON and on the success line', async () => {
      const order: string[] = [];
      const ran = (name: string) => async () => {
        order.push(name);
        return 0;
      };
      vi.mocked(purgeExpiredQuotations).mockImplementation(ran('quotations'));
      vi.mocked(purgeExpiredAlertSnoozes).mockImplementation(ran('snoozes'));
      vi.mocked(purgeExpiredPurchaseOrders).mockImplementation(ran('pos'));
      vi.mocked(purgeExpiredLoginFailures).mockImplementation(ran('logins'));
      vi.mocked(sendRetentionNotices).mockImplementation(async () => {
        order.push('notice');
        return { status: 'sent', sets: 2, documents: 5, deleteOn: '2033-01-01' };
      });
      const spy = vi.spyOn(console, 'log').mockImplementation(() => {});
      try {
        const res = await cleanupGET(cleanupReq('Bearer cron-test-secret'));
        expect(res.status).toBe(200);
        expect(order).toEqual(['quotations', 'snoozes', 'pos', 'logins', 'notice']);
        expect(await res.json()).toMatchObject({ ok: true, billingDeleted: 0, retentionNotice: 'sent', retentionSets: 2, retentionDocs: 5 });
        expect(sendRetentionNotices).toHaveBeenCalledTimes(1);
        // No argument: "today" is the notice's own (Bangkok's).
        expect(sendRetentionNotices).toHaveBeenCalledWith();
        const line = String(spy.mock.calls.at(-1)![0]);
        expect(line).toContain('[cron:quotations-cleanup] ok');
        expect(line).toContain('retentionNotice=sent retentionSets=2 retentionDocs=5');
      } finally {
        spy.mockRestore();
      }
    });

    it.each(['none', 'mail-off', 'already', 'paused'] as const)('passes the notice status %s through as it is', async (status) => {
      vi.mocked(sendRetentionNotices).mockResolvedValue({ status, sets: 1, documents: 1, deleteOn: null });
      const res = await cleanupGET(cleanupReq('Bearer cron-test-secret'));
      expect(res.status).toBe(200);
      expect((await res.json()).retentionNotice).toBe(status);
    });

    it('a notice that throws is logged and does NOT fail the other cleanups: still 200, retentionNotice "failed"', async () => {
      vi.mocked(purgeExpiredQuotations).mockResolvedValue(3);
      vi.mocked(purgeExpiredAlertSnoozes).mockResolvedValue(2);
      vi.mocked(purgeExpiredPurchaseOrders).mockResolvedValue(0);
      vi.mocked(purgeExpiredLoginFailures).mockResolvedValue(4);
      vi.mocked(sendRetentionNotices).mockRejectedValue(new Error('smtp down'));
      const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
      const logs = vi.spyOn(console, 'log').mockImplementation(() => {});
      try {
        const res = await cleanupGET(cleanupReq('Bearer cron-test-secret'));
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({
          ok: true, deleted: 3, billingDeleted: 0, docNosPurged: 0, snoozesPurged: 2, posPurged: 0,
          loginFailuresPurged: 4, retentionNotice: 'failed', retentionSets: 0, retentionDocs: 0,
          retentionDelete: 'ok', retentionDeletedSets: 0, retentionWaiting: 0, retentionMore: false, retentionPaused: false,
        });
        expect(errors.mock.calls.some((c) => String(c[0]) === '[cron:quotations-cleanup] retention notice FAILED' && c[1] instanceof Error)).toBe(true);
        // The run itself did not fail, so there is no "FAILED" line for the whole run.
        expect(errors.mock.calls.some((c) => String(c[0]) === '[cron:quotations-cleanup] FAILED')).toBe(false);
        const line = String(logs.mock.calls.at(-1)![0]);
        expect(line).toContain('[cron:quotations-cleanup] ok');
        expect(line).toContain('retentionNotice=failed');
      } finally {
        errors.mockRestore();
        logs.mockRestore();
      }
    });

    it('does not run the notice (or the delete) for an unauthorised caller, or when the secret is not configured', async () => {
      expect((await cleanupGET(cleanupReq())).status).toBe(401);
      expect((await cleanupGET(cleanupReq('Bearer wrong-secret'))).status).toBe(401);
      const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
      try {
        delete process.env.CRON_SECRET;
        expect((await cleanupGET(cleanupReq('Bearer anything'))).status).toBe(401);
      } finally {
        spy.mockRestore();
      }
      expect(sendRetentionNotices).not.toHaveBeenCalled();
      expect(runRetentionDeletes).not.toHaveBeenCalled();
    });

    it('an earlier purge that fails still fails the run, and neither the notice nor the delete is tried', async () => {
      vi.mocked(purgeExpiredQuotations).mockRejectedValueOnce(new Error('db down'));
      const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
      try {
        expect((await cleanupGET(cleanupReq('Bearer cron-test-secret'))).status).toBe(500);
      } finally {
        spy.mockRestore();
      }
      expect(sendRetentionNotices).not.toHaveBeenCalled();
      expect(runRetentionDeletes).not.toHaveBeenCalled();
    });

    // ── The 6-year delete (Q7.3) ──
    it('exports maxDuration = 60, so the delete\'s 25-second budget fits inside the run', () => {
      expect(cleanupMaxDuration).toBe(60);
    });

    it('runs the 6-year delete AFTER the notice, with no argument; reports it in the JSON and on the success line; billingDeleted is the documents deleted', async () => {
      const order: string[] = [];
      const ran = (name: string) => async () => {
        order.push(name);
        return 0;
      };
      vi.mocked(purgeExpiredQuotations).mockImplementation(ran('quotations'));
      vi.mocked(purgeExpiredAlertSnoozes).mockImplementation(ran('snoozes'));
      vi.mocked(purgeExpiredPurchaseOrders).mockImplementation(ran('pos'));
      vi.mocked(purgeExpiredLoginFailures).mockImplementation(ran('logins'));
      vi.mocked(sendRetentionNotices).mockImplementation(async () => {
        order.push('notice');
        return { status: 'sent', sets: 2, documents: 5, deleteOn: '2033-01-01' };
      });
      vi.mocked(runRetentionDeletes).mockImplementation(async () => {
        order.push('delete');
        return { deletedSets: 3, deletedDocs: 7, machinesKept: 1, waiting: 4, skipped: [{ key: 'a1', reason: 'changed' }], failed: 1, more: true, paused: false };
      });
      const spy = vi.spyOn(console, 'log').mockImplementation(() => {});
      try {
        const res = await cleanupGET(cleanupReq('Bearer cron-test-secret'));
        expect(res.status).toBe(200);
        expect(order).toEqual(['quotations', 'snoozes', 'pos', 'logins', 'notice', 'delete']);
        expect(await res.json()).toMatchObject({
          ok: true, billingDeleted: 7, retentionNotice: 'sent', retentionSets: 2, retentionDocs: 5,
          retentionDelete: 'ok', retentionDeletedSets: 3, retentionWaiting: 4, retentionMore: true,
        });
        expect(runRetentionDeletes).toHaveBeenCalledTimes(1);
        // No argument: "today" and the limits are the delete's own (Bangkok's day, 100 sets, 25 s).
        expect(runRetentionDeletes).toHaveBeenCalledWith();
        const line = String(spy.mock.calls.at(-1)![0]);
        expect(line).toContain('[cron:quotations-cleanup] ok');
        expect(line).toContain('billingDeleted=7');
        expect(line).toContain('retentionDelete=ok retentionDeletedSets=3 retentionWaiting=4 retentionMore=true retentionPaused=false');
      } finally {
        spy.mockRestore();
      }
    });

    it('a delete that throws is logged and does NOT fail the run: still 200, retentionDelete "failed", nothing counted as deleted', async () => {
      vi.mocked(purgeExpiredQuotations).mockResolvedValue(3);
      vi.mocked(purgeExpiredAlertSnoozes).mockResolvedValue(2);
      vi.mocked(purgeExpiredPurchaseOrders).mockResolvedValue(0);
      vi.mocked(purgeExpiredLoginFailures).mockResolvedValue(4);
      vi.mocked(runRetentionDeletes).mockRejectedValue(new Error('db down'));
      const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
      const logs = vi.spyOn(console, 'log').mockImplementation(() => {});
      try {
        const res = await cleanupGET(cleanupReq('Bearer cron-test-secret'));
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({
          ok: true, deleted: 3, billingDeleted: 0, docNosPurged: 0, snoozesPurged: 2, posPurged: 0,
          loginFailuresPurged: 4, retentionNotice: 'none', retentionSets: 0, retentionDocs: 0,
          retentionDelete: 'failed', retentionDeletedSets: 0, retentionWaiting: 0, retentionMore: false, retentionPaused: false,
        });
        expect(errors.mock.calls.some((c) => String(c[0]) === '[cron:quotations-cleanup] retention delete FAILED' && c[1] instanceof Error)).toBe(true);
        expect(errors.mock.calls.some((c) => String(c[0]) === '[cron:quotations-cleanup] FAILED')).toBe(false);
        const line = String(logs.mock.calls.at(-1)![0]);
        expect(line).toContain('[cron:quotations-cleanup] ok');
        expect(line).toContain('retentionDelete=failed');
      } finally {
        errors.mockRestore();
        logs.mockRestore();
      }
    });

    // ── The pause switch (Q7.4a) ──
    it('a paused night: the notice says "paused", the delete says paused, and both are in the JSON and on the success line', async () => {
      vi.mocked(sendRetentionNotices).mockResolvedValue({ status: 'paused', sets: 0, documents: 0, deleteOn: null });
      vi.mocked(runRetentionDeletes).mockResolvedValue({ ...NO_DELETES, paused: true });
      const spy = vi.spyOn(console, 'log').mockImplementation(() => {});
      try {
        const res = await cleanupGET(cleanupReq('Bearer cron-test-secret'));
        expect(res.status).toBe(200);
        expect(await res.json()).toMatchObject({
          ok: true, billingDeleted: 0, retentionNotice: 'paused', retentionSets: 0, retentionDocs: 0,
          retentionDelete: 'ok', retentionDeletedSets: 0, retentionPaused: true,
        });
        const line = String(spy.mock.calls.at(-1)![0]);
        expect(line).toContain('retentionNotice=paused');
        expect(line).toContain('retentionPaused=true');
      } finally {
        spy.mockRestore();
      }
    });

    it('a run paused midway still reports what it deleted, with retentionPaused true and retentionMore true', async () => {
      vi.mocked(runRetentionDeletes).mockResolvedValue({ ...NO_DELETES, deletedSets: 1, deletedDocs: 2, more: true, paused: true });
      const res = await cleanupGET(cleanupReq('Bearer cron-test-secret'));
      expect(await res.json()).toMatchObject({ billingDeleted: 2, retentionDeletedSets: 1, retentionMore: true, retentionPaused: true });
    });

    it('retentionPaused is false when the delete failed (nothing is known about the switch then)', async () => {
      vi.mocked(runRetentionDeletes).mockRejectedValue(new Error('db down'));
      const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
      const logs = vi.spyOn(console, 'log').mockImplementation(() => {});
      try {
        const res = await cleanupGET(cleanupReq('Bearer cron-test-secret'));
        expect(res.status).toBe(200);
        expect(await res.json()).toMatchObject({ retentionDelete: 'failed', retentionPaused: false });
        expect(String(logs.mock.calls.at(-1)![0])).toContain('retentionPaused=false');
      } finally {
        errors.mockRestore();
        logs.mockRestore();
      }
    });

    it('a notice that throws does not stop the delete (it only deletes sets already told about), and a delete that throws does not undo the notice', async () => {
      vi.mocked(sendRetentionNotices).mockRejectedValue(new Error('smtp down'));
      const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
      try {
        const res = await cleanupGET(cleanupReq('Bearer cron-test-secret'));
        expect(res.status).toBe(200);
        expect(await res.json()).toMatchObject({ retentionNotice: 'failed', retentionDelete: 'ok' });
        expect(runRetentionDeletes).toHaveBeenCalledTimes(1);

        vi.mocked(sendRetentionNotices).mockResolvedValue({ status: 'sent', sets: 1, documents: 2, deleteOn: '2033-01-01' });
        vi.mocked(runRetentionDeletes).mockRejectedValue(new Error('db down'));
        const again = await cleanupGET(cleanupReq('Bearer cron-test-secret'));
        expect(again.status).toBe(200);
        expect(await again.json()).toMatchObject({ retentionNotice: 'sent', retentionSets: 1, retentionDocs: 2, retentionDelete: 'failed' });
      } finally {
        errors.mockRestore();
      }
    });
  });
});
