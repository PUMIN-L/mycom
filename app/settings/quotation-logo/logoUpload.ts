// The upload half of the logo page: which files it takes, the name a logo gets from its file, and the trip of one
// file to Cloudinary (an SVG is turned into a PNG first — the server never takes an SVG, lib/svgToPng.ts).
// Adding the uploaded picture to the library is logoClient.addLogo.

import { SESSION_EXPIRED_MESSAGE } from "../../lib/apiErrorMessage";
import { MAX_LOGO_NAME_LENGTH } from "../../lib/quotationLogo";
import { isSvgFile, svgFileToPng } from "../../lib/svgToPng";
import { uploadFormData } from "../../lib/uploadClient";
import { ALLOWED_IMAGE_TYPES, isLogoUrl } from "../../lib/uploadLimits";

export const UPLOAD_FAILED = "อัปโหลดโลโก้ไม่สำเร็จ";
export const NOT_SUPPORTED = "ไม่รองรับไฟล์ประเภทนี้ (รองรับ JPG, PNG, WebP, GIF และ SVG)";
const BAD_ADDRESS = "ที่อยู่ไฟล์ที่ได้กลับมาไม่ถูกต้อง";

/** What the file picker offers: the server's four image types, plus SVG (converted here first). */
export const LOGO_FILE_ACCEPT =
  ".jpg,.jpeg,.png,.webp,.gif,.svg,image/jpeg,image/png,image/webp,image/gif,image/svg+xml";

/** The sentence that goes in front of a reason: "อัปโหลดโลโก้ไม่สำเร็จ: …" (just the sentence when there is no reason). */
export function uploadFailedWith(reason: string): string {
  return reason ? `${UPLOAD_FAILED}: ${reason}` : UPLOAD_FAILED;
}

/** Why a chosen file cannot be uploaded as a logo, or null when it can (a picture of an allowed type, or an SVG). */
export function logoFileProblem(file: { name: string; type: string }): string | null {
  return isSvgFile(file) || ALLOWED_IMAGE_TYPES.includes(file.type) ? null : NOT_SUPPORTED;
}

/**
 * The name a new logo is given: its file's name without the extension, trimmed, cut to MAX_LOGO_NAME_LENGTH (and
 * not cut through the middle of an emoji, nor left ending in a space). "" when nothing is left — the server then
 * names it "โลโก้ใหม่".
 */
export function logoNameOf(fileName: string): string {
  let name = fileName.replace(/\.[^./\\]*$/, "").trim().slice(0, MAX_LOGO_NAME_LENGTH);
  // A cut between the two halves of a pair would leave half an emoji.
  if (/[\uD800-\uDBFF]$/.test(name)) name = name.slice(0, -1);
  return name.trim();
}

/**
 * Upload one logo file to Cloudinary (folder samples/mycom/logos, purpose "logo") and answer its address. An SVG
 * is converted to a PNG first. Rejects with an Error whose message is the whole sentence to show.
 */
export async function uploadLogoImage(file: File): Promise<string> {
  // Its failures already say what to do, in Thai ("ไฟล์ SVG ใหญ่เกิน 5 MB", "อ่านไฟล์ SVG ไม่ได้ …").
  const toUpload = isSvgFile(file) ? await svgFileToPng(file) : file;

  const formData = new FormData();
  formData.append("file", toUpload);
  formData.append("purpose", "logo");
  let res: Response;
  try {
    res = await uploadFormData(formData);
  } catch {
    throw new Error(UPLOAD_FAILED);
  }
  const body = (await res.json().catch(() => null)) as { url?: unknown; error?: unknown } | null;
  if (res.ok && isLogoUrl(body?.url)) return body!.url as string;

  // A 401's own text is the English code "Unauthorized": it reads as an expired session, as everywhere else.
  let reason = "";
  if (res.ok) reason = BAD_ADDRESS;
  else if (res.status === 401) reason = SESSION_EXPIRED_MESSAGE;
  else if (typeof body?.error === "string") reason = body.error.trim();
  throw new Error(uploadFailedWith(reason));
}
