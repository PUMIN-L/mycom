import { NextRequest, NextResponse } from "next/server";
import { requireAuth, withRoute } from "../../../lib/apiHelpers";
import { createRateLimiter } from "../../../lib/rateLimit";
import { signUploadParams } from "../../../lib/cloudinaryHelper";
import { ALLOWED_IMAGE_FORMATS, uploadFolderFor } from "../../../lib/uploadLimits";

// POST /api/upload/sign — permission for the BROWSER to upload one file
// straight to Cloudinary (login required).
//
// Vercel refuses a request body over 4.5 MB before it reaches a function, so
// /api/upload can never receive a large catalog PDF or photo. Files over
// DIRECT_UPLOAD_THRESHOLD (lib/uploadLimits.ts) go to Cloudinary directly,
// with the signatures issued here. Cloudinary accepts an upload only with the
// exact parameters signed, so the browser gets no more than this route allows:
// our folder, an image type (or a PDF), a PDF's raw copy under a public id
// chosen here. Same shape of result as /api/upload once the browser is done
// (lib/uploadClient.ts), and the same two uploads for a PDF.
//
// Body: { kind: "image" | "document", purpose?: "signature" | "logo" }
// A purpose picks another folder (a salesperson's signature picture:
// samples/mycom/signatures; a quotation logo: samples/mycom/logos — both an
// image only). The folder is part of what is signed, so the browser cannot move
// the file anywhere else.
// → { cloudName, apiKey, uploads: [{ resourceType, params, signature }] }

// Per account, like /api/upload: signing is cheap, the uploads it permits are
// not.
const rateLimiter = createRateLimiter({
  limit: 60,
  windowMs: 60 * 1000,
});

export const POST = withRoute(
  "ขอสิทธิ์อัปโหลดไม่สำเร็จ",
  async (request: NextRequest) => {
    const session = await requireAuth();
    if (!rateLimiter.check(session.userId).allowed) {
      return NextResponse.json(
        { error: "อัปโหลดบ่อยเกินไป กรุณารอสักครู่ (Rate limit exceeded)" },
        { status: 429 }
      );
    }

    const body = await request.json().catch(() => null);
    const kind = (body as { kind?: unknown } | null)?.kind;
    if (kind !== "image" && kind !== "document") {
      return NextResponse.json({ error: "kind ต้องเป็น \"image\" หรือ \"document\"" }, { status: 400 });
    }

    // Where it goes — judged before anything is signed. An unknown purpose is
    // refused, never signed for the usual folder; a signature and a logo are
    // pictures.
    const purpose = (body as { purpose?: unknown } | null)?.purpose;
    const folder = uploadFolderFor(purpose);
    if (folder === null) {
      return NextResponse.json({ error: "ประเภทการอัปโหลดไม่ถูกต้อง" }, { status: 400 });
    }
    if (purpose === "signature" && kind === "document") {
      return NextResponse.json({ error: "ลายเซ็นต้องเป็นไฟล์รูปเท่านั้น" }, { status: 400 });
    }
    if (purpose === "logo" && kind === "document") {
      return NextResponse.json({ error: "โลโก้ต้องเป็นไฟล์รูปเท่านั้น" }, { status: 400 });
    }

    // Cloudinary rejects a signature older than an hour; the upload starts
    // right after this answer.
    const timestamp = Math.floor(Date.now() / 1000);
    const specs: Array<{ resourceType: "image" | "raw"; params: Record<string, string | number> }> =
      kind === "image"
        ? [{ resourceType: "image", params: { folder, timestamp, allowed_formats: ALLOWED_IMAGE_FORMATS } }]
        : [
            // The image copy makes the cover (…pdf → …jpg), as /api/upload does.
            { resourceType: "image", params: { folder, timestamp, allowed_formats: "pdf" } },
            // The raw copy is the document itself; its name is chosen here.
            {
              resourceType: "raw",
              params: {
                folder,
                timestamp,
                public_id: `doc_${Date.now()}_${Math.random().toString(36).slice(2)}.pdf`,
              },
            },
          ];

    const uploads = [];
    let cloud: { apiKey: string; cloudName: string } | null = null;
    for (const spec of specs) {
      const signed = signUploadParams(spec.params);
      if (!signed) {
        return NextResponse.json({ error: "ยังไม่ได้ตั้งค่า Cloudinary" }, { status: 500 });
      }
      cloud = { apiKey: signed.apiKey, cloudName: signed.cloudName };
      uploads.push({ resourceType: spec.resourceType, params: spec.params, signature: signed.signature });
    }

    return NextResponse.json({ cloudName: cloud!.cloudName, apiKey: cloud!.apiKey, uploads });
  }
);
