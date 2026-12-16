// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';
import { POST } from '@/app/api/upload/route';
import { DELETE } from '@/app/api/upload/delete/route';
import { CLOUDINARY_DELETE_BLOCKED } from '@/app/lib/cloudinaryDeleteGuard';
import {
  CLOUDINARY_MAX_FILE_BYTES,
  LOGO_FOLDER,
  MAX_IMAGE_BYTES,
  MAX_PDF_BYTES,
  SIGNATURE_FOLDER,
  UPLOAD_FOLDER,
  fileTooLargeMessage,
} from '@/app/lib/uploadLimits';

// Both routes go through cloudinaryHelper — keep Cloudinary inert.
vi.mock('@/app/lib/cloudinaryHelper', () => ({
  uploadImage: vi.fn(),
}));
vi.mock('@/app/lib/imageUsageHelper', () => ({
  safeDeleteCloudinaryImage: vi.fn(),
}));
import { uploadImage } from '@/app/lib/cloudinaryHelper';
import { safeDeleteCloudinaryImage } from '@/app/lib/imageUsageHelper';

// Drive the REAL requireAuth by controlling getSession (null = anonymous).
vi.mock('@/app/lib/session', () => ({ getSession: vi.fn() }));
import { getSession } from '@/app/lib/session';

const adminSession = { userId: '1', username: 'admin', expiresAt: new Date() } as any;

// State-changing requests exercise the real withRoute same-origin guard:
// matching origin + host headers so the CSRF check passes.
const uploadRequest = (formData: FormData) =>
  new NextRequest('http://localhost:3000/api/upload', {
    method: 'POST',
    headers: { origin: 'http://localhost:3000', host: 'localhost:3000' },
    body: formData,
  });

const deleteRequest = (body: any) =>
  new NextRequest('http://localhost:3000/api/upload/delete', {
    method: 'DELETE',
    headers: { origin: 'http://localhost:3000', host: 'localhost:3000' },
    body: JSON.stringify(body),
  });

const imageFile = (type = 'image/png', name = 'pic.png') =>
  new File([new Uint8Array([1, 2, 3, 4])], name, { type });

describe('Upload API Route', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getSession).mockResolvedValue(null); // default: anonymous
  });

  describe('POST /api/upload', () => {
    it('rejects anonymous callers with 401 (real requireAuth path)', async () => {
      vi.mocked(getSession).mockResolvedValue(null);
      const fd = new FormData();
      fd.set('file', imageFile());

      const res = await POST(uploadRequest(fd));
      expect(res.status).toBe(401);
      expect((await res.json()).error).toBe('Unauthorized');
      expect(uploadImage).not.toHaveBeenCalled();
    });

    it('400s when no file is present', async () => {
      vi.mocked(getSession).mockResolvedValue(adminSession);
      const fd = new FormData(); // no "file"

      const res = await POST(uploadRequest(fd));
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe('ไม่พบไฟล์ที่อัปโหลด');
      expect(uploadImage).not.toHaveBeenCalled();
    });

    it('400s for an unsupported image type', async () => {
      vi.mocked(getSession).mockResolvedValue(adminSession);
      const fd = new FormData();
      fd.set('file', imageFile('text/plain', 'note.txt'));

      const res = await POST(uploadRequest(fd));
      expect(res.status).toBe(400);
      expect((await res.json()).error).toContain('ไม่รองรับไฟล์รูปประเภทนี้');
      expect(uploadImage).not.toHaveBeenCalled();
    });

    it('uploads an image and returns its secure_url', async () => {
      vi.mocked(getSession).mockResolvedValue(adminSession);
      const secureUrl = 'https://res.cloudinary.com/demo/image/upload/v1/pic.png';
      vi.mocked(uploadImage).mockResolvedValue(secureUrl);

      const fd = new FormData();
      fd.set('file', imageFile('image/png'));

      const res = await POST(uploadRequest(fd));
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ url: secureUrl });
      // resource_type is pinned to "image", never "auto".
      expect(uploadImage).toHaveBeenCalledWith(expect.any(Buffer), 'samples/mycom', 'image');
    });

    it('400s when a document upload is not a PDF', async () => {
      vi.mocked(getSession).mockResolvedValue(adminSession);
      const fd = new FormData();
      fd.set('file', imageFile('text/plain', 'note.txt'));
      fd.set('isDocument', 'true');

      const res = await POST(uploadRequest(fd));
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe('เอกสารต้องเป็นไฟล์ PDF เท่านั้น');
      expect(uploadImage).not.toHaveBeenCalled();
    });

    it('uploads a PDF twice (raw + cover) and returns url + coverUrl', async () => {
      vi.mocked(getSession).mockResolvedValue(adminSession);
      const rawUrl = 'https://res.cloudinary.com/demo/raw/upload/v1/doc_x.pdf';
      const imageUrl = 'https://res.cloudinary.com/demo/image/upload/v1/doc_x.pdf';
      // The route fires both uploads in parallel; distinguish by resource_type.
      vi.mocked(uploadImage).mockImplementation((_buf, _folder, type) =>
        Promise.resolve(type === 'raw' ? rawUrl : imageUrl)
      );

      const fd = new FormData();
      fd.set('file', new File([new Uint8Array([37, 80, 68, 70])], 'doc.pdf', { type: 'application/pdf' }));
      fd.set('isDocument', 'true');

      const res = await POST(uploadRequest(fd));
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({
        url: rawUrl,
        coverUrl: imageUrl.replace(/\.pdf$/i, '.jpg'),
      });
      expect(uploadImage).toHaveBeenCalledTimes(2);
    });

    // Cloudinary's plan refuses a file over 10 MB, so the route's limit is 10 MB
    // too, in the same Thai words the browser helper uses for a file that skips it.
    describe('size limit', () => {
      const OVER = CLOUDINARY_MAX_FILE_BYTES + 1;
      const bigFile = (bytes: number, name: string, type: string) =>
        new File([new Uint8Array(bytes)], name, { type });

      it('a PDF over 10 MB is 413 with the shared message (size and limit in it), and nothing is uploaded', async () => {
        vi.mocked(getSession).mockResolvedValue(adminSession);
        const fd = new FormData();
        fd.set('file', bigFile(10_929_489, 'catalogue.pdf', 'application/pdf'));
        fd.set('isDocument', 'true');

        const res = await POST(uploadRequest(fd));
        expect(res.status).toBe(413);
        const { error } = await res.json();
        expect(error).toBe(fileTooLargeMessage(10_929_489, true));
        expect(error).toContain('ไฟล์ขนาด 10.4 MB ใหญ่เกินไป');
        expect(error).toContain('ไม่เกิน 10 MB ต่อไฟล์');
        expect(uploadImage).not.toHaveBeenCalled();
      });

      it('an image over 10 MB is 413 with the same words, without the PDF hint', async () => {
        vi.mocked(getSession).mockResolvedValue(adminSession);
        const fd = new FormData();
        fd.set('file', bigFile(OVER, 'huge.png', 'image/png'));

        const res = await POST(uploadRequest(fd));
        expect(res.status).toBe(413);
        expect((await res.json()).error).toBe(fileTooLargeMessage(OVER, false));
        expect(uploadImage).not.toHaveBeenCalled();
      });

      it('a PDF no longer gets 25 MB: 11 MB is refused, and the limit is the same number as for an image', async () => {
        vi.mocked(getSession).mockResolvedValue(adminSession);
        const fd = new FormData();
        fd.set('file', bigFile(11 * 1024 * 1024, 'doc.pdf', 'application/pdf'));
        fd.set('isDocument', 'true');

        expect((await POST(uploadRequest(fd))).status).toBe(413);
        expect(uploadImage).not.toHaveBeenCalled();
        expect(MAX_PDF_BYTES).toBe(MAX_IMAGE_BYTES);
      });

      it('exactly 10 MB is still accepted', async () => {
        vi.mocked(getSession).mockResolvedValue(adminSession);
        vi.mocked(uploadImage).mockResolvedValue('https://res.cloudinary.com/demo/image/upload/v1/pic.png');
        const fd = new FormData();
        fd.set('file', bigFile(CLOUDINARY_MAX_FILE_BYTES, 'edge.png', 'image/png'));

        expect((await POST(uploadRequest(fd))).status).toBe(200);
        expect(uploadImage).toHaveBeenCalledTimes(1);
      });
    });

    // A salesperson's signature picture goes to its own subfolder
    // (samples/mycom/signatures), picked by a `purpose` field. Without one,
    // everything is as it always was.
    describe('purpose', () => {
      const secureUrl = 'https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/signatures/sig.png';

      it('"signature" + an image uploads into the signatures folder, pinned to image', async () => {
        vi.mocked(getSession).mockResolvedValue(adminSession);
        vi.mocked(uploadImage).mockResolvedValue(secureUrl);
        const fd = new FormData();
        fd.set('file', imageFile('image/png'));
        fd.set('purpose', 'signature');

        const res = await POST(uploadRequest(fd));
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ url: secureUrl });
        expect(uploadImage).toHaveBeenCalledTimes(1);
        expect(uploadImage).toHaveBeenCalledWith(expect.any(Buffer), SIGNATURE_FOLDER, 'image');
        expect(SIGNATURE_FOLDER).toBe('samples/mycom/signatures');
      });

      it.each([undefined, ''])('no purpose (%j) still uploads into samples/mycom', async (purpose) => {
        vi.mocked(getSession).mockResolvedValue(adminSession);
        vi.mocked(uploadImage).mockResolvedValue('https://res.cloudinary.com/demo/image/upload/v1/pic.png');
        const fd = new FormData();
        fd.set('file', imageFile('image/png'));
        if (purpose !== undefined) fd.set('purpose', purpose);

        expect((await POST(uploadRequest(fd))).status).toBe(200);
        expect(uploadImage).toHaveBeenCalledWith(expect.any(Buffer), UPLOAD_FOLDER, 'image');
      });

      it('a signature must be a picture: with isDocument=true it is 400 and nothing is uploaded', async () => {
        vi.mocked(getSession).mockResolvedValue(adminSession);
        const fd = new FormData();
        fd.set('file', new File([new Uint8Array([37, 80, 68, 70])], 'doc.pdf', { type: 'application/pdf' }));
        fd.set('isDocument', 'true');
        fd.set('purpose', 'signature');

        const res = await POST(uploadRequest(fd));
        expect(res.status).toBe(400);
        expect((await res.json()).error).toBe('ลายเซ็นต้องเป็นไฟล์รูปเท่านั้น');
        expect(uploadImage).not.toHaveBeenCalled();
      });

      it('a signature that is not an image type is refused like any other picture, and nothing is uploaded', async () => {
        vi.mocked(getSession).mockResolvedValue(adminSession);
        const fd = new FormData();
        fd.set('file', imageFile('application/pdf', 'sig.pdf'));
        fd.set('purpose', 'signature');

        const res = await POST(uploadRequest(fd));
        expect(res.status).toBe(400);
        expect((await res.json()).error).toContain('ไม่รองรับไฟล์รูปประเภทนี้');
        expect(uploadImage).not.toHaveBeenCalled();
      });

      it.each(['banner', 'Signature', 'Logo', 'logos', 'documents'])('an unknown purpose (%s) is 400 and nothing is uploaded', async (purpose) => {
        vi.mocked(getSession).mockResolvedValue(adminSession);
        const fd = new FormData();
        fd.set('file', imageFile('image/png'));
        fd.set('purpose', purpose);

        const res = await POST(uploadRequest(fd));
        expect(res.status).toBe(400);
        expect((await res.json()).error).toBe('ประเภทการอัปโหลดไม่ถูกต้อง');
        expect(uploadImage).not.toHaveBeenCalled();
      });

      it('an unknown purpose on a PDF upload is refused too — it does not fall back to the usual folder', async () => {
        vi.mocked(getSession).mockResolvedValue(adminSession);
        const fd = new FormData();
        fd.set('file', new File([new Uint8Array([37, 80, 68, 70])], 'doc.pdf', { type: 'application/pdf' }));
        fd.set('isDocument', 'true');
        fd.set('purpose', 'banner');

        const res = await POST(uploadRequest(fd));
        expect(res.status).toBe(400);
        expect((await res.json()).error).toBe('ประเภทการอัปโหลดไม่ถูกต้อง');
        expect(uploadImage).not.toHaveBeenCalled();
      });

      it('a purpose that is a file, not text, is refused', async () => {
        vi.mocked(getSession).mockResolvedValue(adminSession);
        const fd = new FormData();
        fd.set('file', imageFile('image/png'));
        fd.set('purpose', imageFile('image/png', 'purpose.png'));

        expect((await POST(uploadRequest(fd))).status).toBe(400);
        expect(uploadImage).not.toHaveBeenCalled();
      });

      it('the purpose is judged before the file is looked at: an oversized file with an unknown purpose is 400, not 413', async () => {
        vi.mocked(getSession).mockResolvedValue(adminSession);
        const fd = new FormData();
        fd.set('file', new File([new Uint8Array(MAX_IMAGE_BYTES + 1)], 'big.png', { type: 'image/png' }));
        fd.set('purpose', 'banner');

        expect((await POST(uploadRequest(fd))).status).toBe(400);
        expect(uploadImage).not.toHaveBeenCalled();
      });

      it('an anonymous caller is still 401, purpose or not', async () => {
        vi.mocked(getSession).mockResolvedValue(null);
        const fd = new FormData();
        fd.set('file', imageFile('image/png'));
        fd.set('purpose', 'signature');

        expect((await POST(uploadRequest(fd))).status).toBe(401);
        expect(uploadImage).not.toHaveBeenCalled();
      });

      // The quotation logo library (the owner, 2026-12-16): an uploaded logo goes to its own subfolder, samples/mycom/logos.
      describe('"logo"', () => {
        const logoUrl = 'https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/logos/acme.png';

        it('"logo" + an image uploads into the logos folder, pinned to image', async () => {
          vi.mocked(getSession).mockResolvedValue(adminSession);
          vi.mocked(uploadImage).mockResolvedValue(logoUrl);
          const fd = new FormData();
          fd.set('file', imageFile('image/png'));
          fd.set('purpose', 'logo');

          const res = await POST(uploadRequest(fd));
          expect(res.status).toBe(200);
          expect(await res.json()).toEqual({ url: logoUrl });
          expect(uploadImage).toHaveBeenCalledTimes(1);
          expect(uploadImage).toHaveBeenCalledWith(expect.any(Buffer), LOGO_FOLDER, 'image');
          expect(LOGO_FOLDER).toBe('samples/mycom/logos');
        });

        it('a logo must be a picture: with isDocument=true it is 400 with the logo message, and nothing is uploaded', async () => {
          vi.mocked(getSession).mockResolvedValue(adminSession);
          const fd = new FormData();
          fd.set('file', new File([new Uint8Array([37, 80, 68, 70])], 'doc.pdf', { type: 'application/pdf' }));
          fd.set('isDocument', 'true');
          fd.set('purpose', 'logo');

          const res = await POST(uploadRequest(fd));
          expect(res.status).toBe(400);
          expect((await res.json()).error).toBe('โลโก้ต้องเป็นไฟล์รูปเท่านั้น');
          expect(uploadImage).not.toHaveBeenCalled();
        });

        it('that is judged before the file is looked at: no file at all, or an oversized one, is still the logo message', async () => {
          vi.mocked(getSession).mockResolvedValue(adminSession);
          const noFile = new FormData();
          noFile.set('isDocument', 'true');
          noFile.set('purpose', 'logo');
          const noFileRes = await POST(uploadRequest(noFile));
          expect(noFileRes.status).toBe(400);
          expect((await noFileRes.json()).error).toBe('โลโก้ต้องเป็นไฟล์รูปเท่านั้น');

          const big = new FormData();
          big.set('file', new File([new Uint8Array(MAX_PDF_BYTES + 1)], 'big.pdf', { type: 'application/pdf' }));
          big.set('isDocument', 'true');
          big.set('purpose', 'logo');
          const bigRes = await POST(uploadRequest(big));
          expect(bigRes.status).toBe(400);
          expect((await bigRes.json()).error).toBe('โลโก้ต้องเป็นไฟล์รูปเท่านั้น');
          expect(uploadImage).not.toHaveBeenCalled();
        });

        it('a logo that is not an image type is refused like any other picture, and nothing is uploaded', async () => {
          vi.mocked(getSession).mockResolvedValue(adminSession);
          const fd = new FormData();
          fd.set('file', imageFile('application/pdf', 'logo.pdf'));
          fd.set('purpose', 'logo');

          const res = await POST(uploadRequest(fd));
          expect(res.status).toBe(400);
          expect((await res.json()).error).toContain('ไม่รองรับไฟล์รูปประเภทนี้');
          expect(uploadImage).not.toHaveBeenCalled();
        });

        it('an anonymous caller is still 401', async () => {
          vi.mocked(getSession).mockResolvedValue(null);
          const fd = new FormData();
          fd.set('file', imageFile('image/png'));
          fd.set('purpose', 'logo');

          expect((await POST(uploadRequest(fd))).status).toBe(401);
          expect(uploadImage).not.toHaveBeenCalled();
        });
      });
    });
  });

  describe('DELETE /api/upload/delete', () => {
    // Only the live site deletes from Cloudinary (lib/cloudinaryDeleteGuard.ts).
    beforeEach(() => {
      vi.stubEnv('VERCEL_ENV', 'production');
    });
    afterEach(() => {
      vi.unstubAllEnvs();
    });

    describe('guard 1 — not on the live site', () => {
      it.each(['preview', 'development', '', undefined])(
        '403 with the Thai reason, and nothing is checked or deleted (VERCEL_ENV=%j)',
        async (env) => {
          vi.stubEnv('VERCEL_ENV', env);
          vi.mocked(getSession).mockResolvedValue(adminSession);
          vi.mocked(safeDeleteCloudinaryImage).mockResolvedValue(true);

          const res = await DELETE(deleteRequest({ imageUrl: 'https://res.cloudinary.com/demo/image/upload/v1/pic.png' }));
          expect(res.status).toBe(403);
          expect((await res.json()).error).toBe(CLOUDINARY_DELETE_BLOCKED);
          expect(safeDeleteCloudinaryImage).not.toHaveBeenCalled();
        }
      );

      it('comes before the body is read: even a request with no imageUrl is 403, not 400', async () => {
        vi.stubEnv('VERCEL_ENV', 'preview');
        vi.mocked(getSession).mockResolvedValue(adminSession);
        expect((await DELETE(deleteRequest({}))).status).toBe(403);
      });

      it('a visitor who is not logged in is told 401, not 403', async () => {
        vi.stubEnv('VERCEL_ENV', 'preview');
        vi.mocked(getSession).mockResolvedValue(null);
        const res = await DELETE(deleteRequest({ imageUrl: 'https://res.cloudinary.com/x.png' }));
        expect(res.status).toBe(401);
        expect((await res.json()).error).toBe('Unauthorized');
      });
    });

    it('rejects anonymous callers with 401 (real requireAuth path)', async () => {
      vi.mocked(getSession).mockResolvedValue(null);

      const res = await DELETE(deleteRequest({ imageUrl: 'https://res.cloudinary.com/x.png' }));
      expect(res.status).toBe(401);
      expect((await res.json()).error).toBe('Unauthorized');
      expect(safeDeleteCloudinaryImage).not.toHaveBeenCalled();
    });

    it('400s when imageUrl is missing', async () => {
      vi.mocked(getSession).mockResolvedValue(adminSession);

      const res = await DELETE(deleteRequest({}));
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe('ต้องระบุ imageUrl ของรูป');
      expect(safeDeleteCloudinaryImage).not.toHaveBeenCalled();
    });

    it('deletes the asset and returns success:true', async () => {
      vi.mocked(getSession).mockResolvedValue(adminSession);
      vi.mocked(safeDeleteCloudinaryImage).mockResolvedValue(true);
      const imageUrl = 'https://res.cloudinary.com/demo/image/upload/v1/pic.png';

      const res = await DELETE(deleteRequest({ imageUrl }));
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ success: true });
      expect(safeDeleteCloudinaryImage).toHaveBeenCalledWith(imageUrl, undefined);
    });

    it('returns success:false when the url is not a deletable Cloudinary asset', async () => {
      vi.mocked(getSession).mockResolvedValue(adminSession);
      vi.mocked(safeDeleteCloudinaryImage).mockResolvedValue(false); // e.g. unparseable url

      const res = await DELETE(deleteRequest({ imageUrl: 'https://example.com/not-cloudinary.png' }));
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ success: false });
    });
  });
});
