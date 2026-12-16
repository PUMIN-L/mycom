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

/**
 * Where an uploaded quotation logo goes (the quotation logo library, the owner,
 * 2026-12-16). A SUBFOLDER of UPLOAD_FOLDER on purpose, like SIGNATURE_FOLDER:
 * the unused-picture scan lists Cloudinary by the prefix `samples/mycom`
 * (listAllCloudinaryAssets), so logos are listed with everything else — which is
 * why the scan must count the library (the `quotation_logos` settings row) as
 * used (lib/imageUsageHelper.ts) — and the orphan delete's "inside our folder"
 * test (startsWith("samples/mycom/")) still holds for them.
 */
export const LOGO_FOLDER = `${UPLOAD_FOLDER}/logos`;

/** What an upload is FOR, when it is not the usual picture / catalog: sent as the
 *  `purpose` field of /api/upload and of /api/upload/sign. */
export type UploadPurpose = "signature" | "logo";

/**
 * The Cloudinary folder for a `purpose` field read off a request: none
 * (undefined, null, "") is the usual folder, "signature" and "logo" each their
 * own. Anything else — another word, a number, a File — is null: the routes
 * answer 400 instead of quietly uploading somewhere the caller did not ask for.
 */
export function uploadFolderFor(purpose: unknown): string | null {
  if (purpose === undefined || purpose === null || purpose === "") return UPLOAD_FOLDER;
  if (purpose === "signature") return SIGNATURE_FOLDER;
  if (purpose === "logo") return LOGO_FOLDER;
  return null;
}

/** The pattern of what Cloudinary answers (`secure_url`) for an image in `folder` — see isSignatureUrl. */
function imageUrlPatternIn(folder: string): RegExp {
  return new RegExp(
    "^https://res\\.cloudinary\\.com/[A-Za-z0-9_-]+/image/upload/(?:v\\d+/)?" +
      folder.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&") +
      "/[A-Za-z0-9_-]+\\.(?:jpg|jpeg|png|webp|gif)$"
  );
}

const SIGNATURE_URL_PATTERN = imageUrlPatternIn(SIGNATURE_FOLDER);
const LOGO_URL_PATTERN = imageUrlPatternIn(LOGO_FOLDER);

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

/**
 * The same check as isSignatureUrl, for the LOGOS folder: whether `url` has the
 * shape of what Cloudinary answers for an image uploaded as a quotation logo
 * (purpose "logo"). A quotation prints it above our company's name on a paper
 * sent to customers, so it is just as strict — and a signature address is NOT a
 * logo, nor a logo address a signature. Pure (any cloud name); the SERVER also
 * checks the cloud is ours — see quotationLogoStore.ts isOurLogoUrl.
 */
export function isLogoUrl(url: unknown): boolean {
  return typeof url === "string" && url.length <= 1000 && LOGO_URL_PATTERN.test(url);
}

/**
 * The biggest single file Cloudinary takes — 10 MB, the per-file limit of this
 * account's plan. It applies to image AND raw uploads alike, and a PDF is
 * uploaded twice (an image copy for the cover, a raw copy to download), each
 * copy as big as the file itself, so each is refused above it: Cloudinary
 * answers 400 "File size too large. Got …. Maximum is 10485760." Raise this
 * only if the plan changes (the number is the plan's, not ours to choose);
 * everything below follows it.
 */
export const CLOUDINARY_MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB

/** What our own checks allow: exactly what Cloudinary accepts — a larger file
 *  would only pass our check to be refused after a long upload. (The in-browser
 *  PDF editor's 50 MB, lib/pdfValidate.ts, is a different thing: nothing is
 *  uploaded there.) */
export const MAX_IMAGE_BYTES = CLOUDINARY_MAX_FILE_BYTES;
export const MAX_PDF_BYTES = CLOUDINARY_MAX_FILE_BYTES;

const MEGABYTE = 1024 * 1024;

/** A limit as the admin reads it: "10" for a whole number of megabytes,
 *  otherwise one decimal ("5.5"). The caller adds " MB". */
export function megabytesText(bytes: number): string {
  const mb = bytes / MEGABYTE;
  return Number.isInteger(mb) ? String(mb) : mb.toFixed(1);
}

/**
 * The one sentence for a file that is too big — the upload route, the browser
 * helper (whether it refuses the file itself or Cloudinary does) and the
 * documents page all say it with these words, so the admin reads the same thing
 * whichever way the file travelled. It names the file's own size (one decimal)
 * and the limit, and says what to do; for a PDF it adds how to make one smaller.
 * "MB" is 1024 × 1024 bytes.
 */
export function fileTooLargeMessage(bytes: number, isDocument: boolean): string {
  const limit = isDocument ? MAX_PDF_BYTES : MAX_IMAGE_BYTES;
  const mb = bytes / MEGABYTE;
  // Rounded to the nearest tenth — but a file over the limit must never read as
  // "10.0 MB" against a limit of 10 MB, so those round up instead.
  let shown = Math.round(mb * 10) / 10;
  if (bytes > limit && shown <= limit / MEGABYTE) shown = Math.ceil(mb * 10) / 10;
  const text =
    `ไฟล์ขนาด ${shown.toFixed(1)} MB ใหญ่เกินไป — ระบบรับไฟล์ได้ไม่เกิน ${megabytesText(limit)} MB ต่อไฟล์ ` +
    "กรุณาลดขนาดไฟล์ก่อนแล้วลองใหม่";
  return isDocument ? `${text} เช่น บันทึก PDF แบบลดขนาด (Reduced Size PDF) หรือลดความละเอียดรูปในไฟล์` : text;
}

/** The sentence for a file that is not a PDF where a PDF is needed. */
export const NOT_A_PDF_MESSAGE = "เอกสารต้องเป็นไฟล์ PDF เท่านั้น";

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

/**
 * Why a file chosen for a document upload cannot be used — in the words the
 * server would answer — or null when it can. The documents page asks the moment
 * a file is chosen, so the admin learns it before pressing save, not after a long
 * upload. The type is judged first: a 30 MB video is not a PDF however small it
 * is made.
 */
export function pdfFileProblem(file: { name: string; type: string; size: number }): string | null {
  if (!isPdfFile(file)) return NOT_A_PDF_MESSAGE;
  if (file.size > MAX_PDF_BYTES) return fileTooLargeMessage(file.size, true);
  return null;
}
