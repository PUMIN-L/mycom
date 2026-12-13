// What may be uploaded, and where it goes. Pure — shared by the upload route
// (app/api/upload), the signing route (app/api/upload/sign) and the browser
// helper that picks between them (lib/uploadClient.ts), so the three can never
// disagree about a limit.

/** The Cloudinary folder every upload lands in (the orphan scanner lists it). */
export const UPLOAD_FOLDER = "samples/mycom";

/**
 * Where a salesperson's signature picture goes. A SUBFOLDER of UPLOAD_FOLDER on
 * purpose: the unused-picture scan lists Cloudinary by the prefix
 * `samples/mycom` (listAllCloudinaryAssets), so signatures are listed with
 * everything else — which is why the scan must count salespeople.signatureUrl
 * as used (lib/imageUsageHelper.ts) — and the orphan delete's "inside our
 * folder" test (startsWith("samples/mycom/")) still holds for them.
 */
export const SIGNATURE_FOLDER = `${UPLOAD_FOLDER}/signatures`;

/** What an upload is FOR, when it is not the usual picture / catalog: sent as the
 *  `purpose` field of /api/upload and of /api/upload/sign. */
export type UploadPurpose = "signature";

/**
 * The Cloudinary folder for a `purpose` field read off a request: none
 * (undefined, null, "") is the usual folder, "signature" its own. Anything
 * else — another word, a number, a File — is null: the routes answer 400
 * instead of quietly uploading somewhere the caller did not ask for.
 */
export function uploadFolderFor(purpose: unknown): string | null {
  if (purpose === undefined || purpose === null || purpose === "") return UPLOAD_FOLDER;
  if (purpose === "signature") return SIGNATURE_FOLDER;
  return null;
}

const SIGNATURE_URL_PATTERN = new RegExp(
  "^https://res\\.cloudinary\\.com/[A-Za-z0-9_-]+/image/upload/(?:v\\d+/)?" +
    SIGNATURE_FOLDER.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&") +
    "/[A-Za-z0-9_-]+\\.(?:jpg|jpeg|png|webp|gif)$"
);

/**
 * Whether `url` has the SHAPE of what Cloudinary answers (`secure_url`) for an
 * image in the signatures folder — nothing more: Cloudinary's https host with
 * ANY cloud name, an image upload, an optional version, the folder, one plain
 * file name with an image extension. No query string, no `..`, no other host,
 * no other folder (`samples/mycom/x.png` is NOT a signature). Strict because
 * step 5.2 prints this address on a paper sent to customers. Pure, so it takes
 * any cloud: the browser cannot know ours and only uses it to sanity-check the
 * upload's answer. The SERVER also checks that the cloud is ours
 * (CLOUDINARY_CLOUD_NAME) before it saves an address — see salesStore.ts.
 */
export function isSignatureUrl(url: unknown): boolean {
  return typeof url === "string" && url.length <= 1000 && SIGNATURE_URL_PATTERN.test(url);
}

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_PDF_BYTES = 25 * 1024 * 1024; // 25 MB

export const ALLOWED_IMAGE_TYPES: readonly string[] = ["image/jpeg", "image/png", "image/webp", "image/gif"];

/** Cloudinary's names for the same image types, for a signed upload's
 *  `allowed_formats` — Cloudinary refuses anything else. */
export const ALLOWED_IMAGE_FORMATS = "jpg,jpeg,png,webp,gif";

/**
 * Files larger than this go from the browser STRAIGHT to Cloudinary (a signed
 * upload) instead of through /api/upload.
 *
 * Vercel refuses a request body over 4.5 MB before it reaches the function
 * (413 FUNCTION_PAYLOAD_TOO_LARGE), so through the route a 6 MB catalog PDF
 * could never arrive, whatever limit the route itself allowed. 4 MB leaves
 * room for the multipart envelope. Smaller files keep the route — and the
 * server-side checks it makes.
 */
export const DIRECT_UPLOAD_THRESHOLD = 4 * 1024 * 1024;

export function isPdfFile(file: { name: string; type: string }): boolean {
  return file.name.toLowerCase().endsWith(".pdf") && file.type === "application/pdf";
}
