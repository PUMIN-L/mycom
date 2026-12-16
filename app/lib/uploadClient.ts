// Upload a file the way /api/upload does, from the browser — whatever its size.
//
// A drop-in for `fetch("/api/upload", { method: "POST", body: formData })`:
// the same FormData in ("file", optional isDocument = "true", optional
// purpose = "signature" — a salesperson's signature picture — or "logo" — a
// quotation logo; each goes to its own Cloudinary folder), a Response of
// the same shape out ({ url } or { url, coverUrl }, or { error } with a status),
// so the callers' handling does not change.
//
// Small files still go through /api/upload and its server-side checks. Files
// over DIRECT_UPLOAD_THRESHOLD cannot: Vercel refuses a request body over
// 4.5 MB before it reaches the function (see lib/uploadLimits.ts). Those are
// checked here against the same limits, then uploaded straight to Cloudinary
// with signatures from /api/upload/sign (login required, folder and formats
// fixed by the signature).

import {
  ALLOWED_IMAGE_TYPES,
  DIRECT_UPLOAD_THRESHOLD,
  MAX_IMAGE_BYTES,
  MAX_PDF_BYTES,
  NOT_A_PDF_MESSAGE,
  fileTooLargeMessage,
  isPdfFile,
} from "./uploadLimits";

/** Cloudinary's refusal of a file over the plan's limit starts like this
 *  ("File size too large. Got 10929489. Maximum is 10485760."). */
const CLOUDINARY_TOO_LARGE = /^file size too large/i;

interface SignedUpload {
  resourceType: "image" | "raw";
  params: Record<string, string | number>;
  signature: string;
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

export async function uploadFormData(formData: FormData): Promise<Response> {
  const file = formData.get("file");
  const isDocument = formData.get("isDocument") === "true";
  // Said to the signing route too, which fixes the folder with its signature.
  // Empty is none; anything else goes along as it is, for the route to accept
  // or refuse — what it does not know is refused there, not decided here.
  const purpose = formData.get("purpose");

  if (!(file instanceof Blob) || file.size <= DIRECT_UPLOAD_THRESHOLD) {
    return fetch("/api/upload", { method: "POST", body: formData });
  }

  // The checks /api/upload makes, made here — the file never passes it.
  const maxBytes = isDocument ? MAX_PDF_BYTES : MAX_IMAGE_BYTES;
  if (file.size > maxBytes) {
    return jsonResponse(413, { error: fileTooLargeMessage(file.size, isDocument) });
  }
  const name = file instanceof File ? file.name : "";
  if (isDocument && !isPdfFile({ name, type: file.type })) {
    return jsonResponse(400, { error: NOT_A_PDF_MESSAGE });
  }
  if (!isDocument && !ALLOWED_IMAGE_TYPES.includes(file.type)) {
    return jsonResponse(400, { error: "ไม่รองรับไฟล์รูปประเภทนี้ (รองรับ JPEG, PNG, WebP, GIF)" });
  }

  const signRes = await fetch("/api/upload/sign", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      kind: isDocument ? "document" : "image",
      ...(purpose !== null && purpose !== "" ? { purpose } : {}),
    }),
  });
  if (!signRes.ok) return signRes; // 401, 429, … — as /api/upload would answer

  const signed = (await signRes.json().catch(() => null)) as {
    cloudName?: string;
    apiKey?: string;
    uploads?: SignedUpload[];
  } | null;
  if (!signed?.cloudName || !signed.apiKey || !Array.isArray(signed.uploads) || signed.uploads.length === 0) {
    return jsonResponse(502, { error: "ขอสิทธิ์อัปโหลดไม่สำเร็จ" });
  }

  // Both copies of a PDF at once, as /api/upload does.
  const results = await Promise.all(
    signed.uploads.map(async (upload): Promise<{ url?: string; error?: string; tooLarge?: true }> => {
      const body = new FormData();
      body.append("file", file);
      body.append("api_key", signed.apiKey!);
      body.append("signature", upload.signature);
      for (const [key, value] of Object.entries(upload.params)) body.append(key, String(value));
      try {
        const res = await fetch(
          `https://api.cloudinary.com/v1_1/${encodeURIComponent(signed.cloudName!)}/${upload.resourceType}/upload`,
          { method: "POST", body }
        );
        const data = (await res.json().catch(() => null)) as { secure_url?: unknown; error?: { message?: unknown } } | null;
        if (res.ok && typeof data?.secure_url === "string") return { url: data.secure_url };
        const reason = typeof data?.error?.message === "string" ? data.error.message : `HTTP ${res.status}`;
        return CLOUDINARY_TOO_LARGE.test(reason) ? { error: reason, tooLarge: true } : { error: reason };
      } catch {
        return { error: "เชื่อมต่อ Cloudinary ไม่ได้" };
      }
    })
  );

  // Cloudinary refused a file over the plan's limit even though ours let it
  // through: the same Thai words as our own check, not Cloudinary's English.
  if (results.some((r) => r.tooLarge)) {
    return jsonResponse(413, { error: fileTooLargeMessage(file.size, isDocument) });
  }
  const failed = results.find((r) => !r.url);
  if (failed) {
    return jsonResponse(502, { error: `อัปโหลดไป Cloudinary ไม่สำเร็จ: ${failed.error}` });
  }
  if (isDocument) {
    const [imageUrl, rawUrl] = results.map((r) => r.url!);
    return jsonResponse(200, { url: rawUrl, coverUrl: imageUrl.replace(/\.pdf$/i, ".jpg") });
  }
  return jsonResponse(200, { url: results[0].url });
}
