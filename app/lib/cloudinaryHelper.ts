import { v2 as cloudinary } from "cloudinary";
import type { ContentData } from "./types";
import { CLOUDINARY_DELETE_BLOCKED, cloudinaryDeletesAllowed } from "./cloudinaryDeleteGuard";
import { UPLOAD_FOLDER } from "./uploadLimits";

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

/**
 * Upload an image buffer to Cloudinary and return its secure URL.
 * Centralizes the upload-stream dance so route handlers don't re-implement it.
 */
export function uploadImage(
  buffer: Buffer,
  folder = UPLOAD_FOLDER,
  resourceType: "auto" | "image" | "raw" | "video" = "auto",
  publicId?: string
): Promise<string> {
  return new Promise((resolve, reject) => {
    const options: any = { folder, resource_type: resourceType };
    if (publicId) options.public_id = publicId;

    const stream = cloudinary.uploader.upload_stream(
      options,
      (error, result) => {
        if (error || !result) {
          reject(error ?? new Error("Cloudinary upload returned no result"));
        } else {
          resolve(result.secure_url);
        }
      }
    );
    stream.end(buffer);
  });
}

/**
 * Sign the parameters of an upload the BROWSER will send straight to
 * Cloudinary (files too big to pass through a Vercel function — see
 * lib/uploadLimits.ts). Cloudinary accepts the upload only with exactly these
 * parameters, so what is signed here — the folder, the public id, the allowed
 * formats — is what the browser can do. The API secret never leaves the
 * server. Null when Cloudinary is not configured.
 */
export function signUploadParams(
  params: Record<string, string | number>
): { signature: string; apiKey: string; cloudName: string } | null {
  const secret = process.env.CLOUDINARY_API_SECRET;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  if (!secret || !apiKey || !cloudName) return null;
  return {
    signature: cloudinary.utils.api_sign_request(params, secret),
    apiKey,
    cloudName,
  };
}

/** Infer the Cloudinary resource_type from a delivery URL. */
function detectResourceType(url: string): "image" | "raw" | "video" {
  if (url.includes("/raw/upload/")) return "raw";
  if (url.includes("/video/upload/")) return "video";
  return "image";
}

/**
 * Extract the Cloudinary public_id from a secure URL.
 * e.g. https://res.cloudinary.com/demo/image/upload/v1234567/samples/mycom/abc.jpg
 *      → samples/mycom/abc
 * Handles optional transformation segments and a query string, and (for raw
 * assets like PDFs, whose public_id includes the extension) can keep it.
 */
export function extractPublicId(imageUrl: string, keepExtension = false): string | null {
  try {
    const noQuery = imageUrl.split("?")[0];
    const uploadIndex = noQuery.indexOf("/upload/");
    if (uploadIndex === -1) return null;
    const afterUpload = noQuery.slice(uploadIndex + "/upload/".length);
    // Drop any transformation segment(s) and the version, keeping only the
    // path after "v<digits>/" (or the whole remainder if there is no version).
    const segments = afterUpload.split("/");
    const versionIdx = segments.findIndex((s) => /^v\d+$/.test(s));
    let path = (versionIdx !== -1 ? segments.slice(versionIdx + 1) : segments).join("/");
    if (!keepExtension) {
      const dotIndex = path.lastIndexOf(".");
      if (dotIndex !== -1) path = path.slice(0, dotIndex);
    }
    return path || null;
  } catch {
    return null;
  }
}

/**
 * Whether an image this site uploaded is GONE from Cloudinary — asked of the
 * Admin API, which knows, rather than of the CDN, which can keep serving a
 * deleted image from its cache for a while.
 *
 * Only a definite "not found" answers true. A URL that is not ours, missing
 * credentials, a network error, a rate limit — all answer false: unknown is
 * not missing, and a revision restore is held back only by an image known to
 * be gone (app/api/revisions/[id]/restore).
 */
export async function isCloudinaryImageMissing(imageUrl: unknown): Promise<boolean> {
  const cloud = process.env.CLOUDINARY_CLOUD_NAME;
  if (!cloud || typeof imageUrl !== "string") return false;
  if (!imageUrl.startsWith(`https://res.cloudinary.com/${cloud}/image/upload/`)) return false;
  const publicId = extractPublicId(imageUrl);
  if (!publicId) return false;
  try {
    await cloudinary.api.resource(publicId, { resource_type: "image" });
    return false;
  } catch (error) {
    const e = error as { http_code?: number; error?: { http_code?: number } } | null;
    return (e?.error?.http_code ?? e?.http_code) === 404;
  }
}

/** The images among `imageUrls` that are known to be gone (see above). */
export async function missingCloudinaryImages(imageUrls: string[]): Promise<string[]> {
  const unique = [...new Set(imageUrls)];
  const missing = await Promise.all(unique.map((url) => isCloudinaryImageMissing(url)));
  return unique.filter((_, i) => missing[i]);
}

/**
 * The ONE place that sends a delete to Cloudinary — every other deleter (a
 * showcase page, a product, a quotation, the unused-picture scanner) comes
 * through here, so the guard below cannot be walked round.
 * __tests__/cloudinaryDeleteSource.test.ts fails when a second one appears.
 *
 * It THROWS, sending nothing, when this deployment may not delete from
 * Cloudinary (anything but the live site — lib/cloudinaryDeleteGuard.ts). On
 * success it answers Cloudinary's own result word: "ok", "not found", …
 */
export async function destroyCloudinaryAsset(publicId: string, resourceType: string): Promise<string> {
  if (!cloudinaryDeletesAllowed()) throw new Error(CLOUDINARY_DELETE_BLOCKED);
  const result = await cloudinary.uploader.destroy(publicId, { resource_type: resourceType });
  return String(result?.result ?? "unknown");
}

/**
 * Delete a single asset from Cloudinary by its URL.
 * Returns true if deleted (or already gone), false otherwise — and false, with
 * nothing sent, anywhere but the live site.
 */
export async function deleteCloudinaryImage(imageUrl: string): Promise<boolean> {
  const resourceType = detectResourceType(imageUrl);
  // Raw assets (e.g. PDFs) store the extension as part of the public_id, so it
  // must be preserved; images store the public_id without an extension. The
  // delete call must also target the correct resource_type, otherwise the
  // asset is never actually removed.
  const publicId = extractPublicId(imageUrl, resourceType === "raw");
  if (!publicId) return false;
  if (!cloudinaryDeletesAllowed()) {
    console.warn(`Cloudinary delete skipped (${publicId}): ${CLOUDINARY_DELETE_BLOCKED}`);
    return false;
  }
  try {
    const result = await destroyCloudinaryAsset(publicId, resourceType);
    return result === "ok" || result === "not found";
  } catch (err) {
    console.error("Cloudinary delete error:", err);
    return false;
  }
}

/**
 * Delete multiple images from Cloudinary by their URLs.
 */
export async function deleteCloudinaryImages(imageUrls: string[]): Promise<void> {
  await Promise.all(imageUrls.map(deleteCloudinaryImage));
}

/**
 * Collect every Cloudinary image URL referenced by a content's blocks.
 *
 * A block can carry a single `imageUrl` (`image`/`text-image` blocks) AND/OR an
 * `imageUrls[]` array (`gallery` blocks), so we collect BOTH rather than keying
 * off the block type — otherwise gallery images (or any block that only fills
 * `imageUrls`) would be orphaned on Cloudinary when their content/product is
 * deleted. Returns a de-duplicated list.
 */
export function collectContentImageUrls(content: ContentData): string[] {
  const urls = new Set<string>();
  for (const b of content.blocks) {
    if (typeof b.imageUrl === "string" && b.imageUrl) urls.add(b.imageUrl);
    if (Array.isArray(b.imageUrls)) {
      for (const u of b.imageUrls) if (typeof u === "string" && u) urls.add(u);
    }
  }
  return [...urls];
}

/**
 * Automatically generate a cover image URL from a Cloudinary PDF URL.
 * It changes the extension to .jpg and can append page number params.
 */
export function getPdfCoverUrl(pdfUrl: string): string {
  // e.g. https://res.cloudinary.com/.../upload/v123/file.pdf
  // -> https://res.cloudinary.com/.../upload/w_800,f_jpg,pg_1/v123/file.pdf
  // Or simply changing the extension to .jpg:
  return pdfUrl.replace(/\.pdf$/i, ".jpg");
}

// ── Orphan scanning ──────────────────────────────────────────────────────────

export interface CloudinaryAsset {
  publicId: string;
  secureUrl: string;
  format: string;
  bytes: number;
  resourceType: string;
  createdAt: string;
}

/**
 * List ALL assets in a Cloudinary folder by paginating through the Admin API.
 * Scans both `image` and `raw` resource types so PDFs are included.
 */
export async function listAllCloudinaryAssets(
  folder = UPLOAD_FOLDER
): Promise<CloudinaryAsset[]> {
  const assets: CloudinaryAsset[] = [];

  for (const resourceType of ["image", "raw"] as const) {
    let nextCursor: string | undefined;
    do {
      const result: any = await cloudinary.api.resources({
        type: "upload",
        prefix: folder,
        resource_type: resourceType,
        max_results: 500,
        ...(nextCursor ? { next_cursor: nextCursor } : {}),
      });

      for (const r of result.resources ?? []) {
        assets.push({
          publicId: r.public_id,
          secureUrl: r.secure_url,
          format: r.format ?? "",
          bytes: r.bytes ?? 0,
          resourceType: r.resource_type ?? resourceType,
          createdAt: r.created_at ?? "",
        });
      }

      nextCursor = result.next_cursor;
    } while (nextCursor);
  }

  return assets;
}
