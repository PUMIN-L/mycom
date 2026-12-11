// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';
import { POST } from '@/app/api/upload/route';
import { DELETE } from '@/app/api/upload/delete/route';
import { CLOUDINARY_DELETE_BLOCKED } from '@/app/lib/cloudinaryDeleteGuard';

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
