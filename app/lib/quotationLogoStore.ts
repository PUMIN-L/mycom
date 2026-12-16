import type { RowDataPacket } from "mysql2";
import { withTransaction } from "./db";
import { ApiError } from "./apiHelpers";
import { sanitizePlainText } from "./sanitizeHtml";
import { getSetting } from "./settingsStore";
import { isLogoUrl } from "./uploadLimits";
import {
  BUILTIN_LOGO_ID,
  MAX_LOGO_NAME_LENGTH,
  MAX_QUOTATION_LOGOS,
  QUOTATION_LOGOS_SETTING,
  parseLogoLibrary,
  type QuotationLogo,
  type QuotationLogoLibrary,
} from "./quotationLogo";

// The quotation logo library, server side (the owner, 2026-12-16). The library
// itself — the types, the tolerant reader, the picker list — is pure and lives in
// lib/quotationLogo.ts; this file reads and changes the ONE `settings` row that
// holds it. Every change is a read-modify-write inside ONE transaction with the
// row locked, so two admins adding a logo at the same moment cannot lose one of
// them.

/** The `settings` row that holds the library — defined beside the pure reader, re-exported here. */
export { QUOTATION_LOGOS_SETTING };

/**
 * Whether `url` is a quotation logo of OURS: the right shape (isLogoUrl —
 * Cloudinary's host with ANY cloud name, the logos folder, an image extension)
 * AND on our own Cloudinary cloud. The browser cannot know the cloud, the server
 * can: a quotation prints this address on a paper sent to customers, so a
 * picture on somebody else's cloud must not be accepted. Like
 * salesStore.isOurSignatureUrl, nothing is accepted when the cloud name is not
 * set — and it is read when asked, not when this file is loaded.
 */
export function isOurLogoUrl(url: unknown): url is string {
  const cloud = process.env.CLOUDINARY_CLOUD_NAME ?? "";
  return isLogoUrl(url) && cloud !== "" && (url as string).startsWith(`https://res.cloudinary.com/${cloud}/`);
}

const LOGO_NOT_FOUND = "ไม่พบโลโก้นี้";
const DEFAULT_LOGO_NAME = "โลโก้ใหม่";

/** The library as it is stored now: an empty one when there is no row, an empty value or rubbish. */
export async function getQuotationLogoLibrary(): Promise<QuotationLogoLibrary> {
  return parseLogoLibrary(await getSetting(QUOTATION_LOGOS_SETTING));
}

/**
 * Applies `change` (a PURE function of the library as it is, which may throw an
 * ApiError) to the stored library, in one transaction:
 *  1. INSERT IGNORE an empty row, so there is a row to lock the first time,
 *  2. SELECT it FOR UPDATE — a second change waits here for the first to commit,
 *     then works on what the first wrote,
 *  3. parse it (parseLogoLibrary — tolerant), apply `change`,
 *  4. UPDATE the row,
 * and returns the new library.
 *
 * withTransaction runs the WHOLE body again, after a rollback, on a transient
 * error or a deadlock — so the body must do the same thing twice. It does,
 * because it re-reads inside the transaction; and whatever a change adds (a new
 * id, a time) is made by the caller BEFORE this, so a retry adds the same thing.
 */
async function changeLibrary(
  change: (lib: QuotationLogoLibrary) => QuotationLogoLibrary
): Promise<QuotationLogoLibrary> {
  return withTransaction(async (conn) => {
    await conn.query("INSERT IGNORE INTO settings (name, value) VALUES (?, '')", [QUOTATION_LOGOS_SETTING]);
    const [rows] = await conn.query<RowDataPacket[]>(
      "SELECT value FROM settings WHERE name = ? FOR UPDATE",
      [QUOTATION_LOGOS_SETTING]
    );
    const current = parseLogoLibrary(rows.length > 0 ? String(rows[0].value) : null);
    const next = change(current);
    await conn.query("UPDATE settings SET value = ? WHERE name = ?", [JSON.stringify(next), QUOTATION_LOGOS_SETTING]);
    return next;
  });
}

/**
 * A logo's name as it will be stored: plain text (sanitizePlainText — no tags),
 * trimmed, at most MAX_LOGO_NAME_LENGTH. None (undefined / null) reads as "";
 * anything that is not text is refused. The caller decides what "" means.
 */
function cleanLogoName(name: unknown): string {
  if (name === undefined || name === null) return "";
  if (typeof name !== "string") throw new ApiError(400, "ข้อมูลไม่ถูกต้อง");
  const clean = sanitizePlainText(name).trim();
  if (clean.length > MAX_LOGO_NAME_LENGTH) {
    throw new ApiError(400, `ชื่อโลโก้ยาวเกิน ${MAX_LOGO_NAME_LENGTH} ตัวอักษร`);
  }
  return clean;
}

/**
 * Adds an uploaded logo (its Cloudinary address and a name) to the library; the
 * default stays as it was. The address must be one of OUR logo addresses
 * (isOurLogoUrl); a name left empty becomes "โลโก้ใหม่". An address already in
 * the library changes nothing and answers the logo that is there — a repeated
 * click or a retry never adds twice. Refused (400) when the library already
 * holds MAX_QUOTATION_LOGOS uploaded logos.
 */
export async function addQuotationLogo(input: {
  url: unknown;
  name?: unknown;
}): Promise<{ library: QuotationLogoLibrary; addedId: string }> {
  const { url } = input;
  if (!isOurLogoUrl(url)) throw new ApiError(400, "รูปโลโก้ไม่ถูกต้อง");
  const name = cleanLogoName(input.name) || DEFAULT_LOGO_NAME;

  // Made HERE, outside the transaction body: withTransaction may run the body
  // again after a rollback, and a retry must add the very same logo.
  const fresh: QuotationLogo = { id: crypto.randomUUID(), url, name, createdAt: new Date().toISOString() };

  const library = await changeLibrary((lib) => {
    if (lib.logos.some((logo) => logo.url === url)) return lib;
    if (lib.logos.length >= MAX_QUOTATION_LOGOS) {
      throw new ApiError(400, `เก็บโลโก้ได้สูงสุด ${MAX_QUOTATION_LOGOS} รูป กรุณาลบรูปที่ไม่ใช้ก่อน`);
    }
    return { ...lib, logos: [...lib.logos, fresh] };
  });
  // The logo with this address: the one just added, or the one that was already there.
  const added = library.logos.find((logo) => logo.url === url);
  if (!added) throw new Error("บันทึกโลโก้ไม่สำเร็จ: ไม่พบโลโก้ที่เพิ่งเพิ่ม");
  return { library, addedId: added.id };
}

/** Makes the built-in logo ("builtin") or an uploaded one the default for a NEW quotation. */
export async function setDefaultQuotationLogo(id: string): Promise<QuotationLogoLibrary> {
  return changeLibrary((lib) => {
    if (id !== BUILTIN_LOGO_ID && !lib.logos.some((logo) => logo.id === id)) {
      throw new ApiError(404, LOGO_NOT_FOUND);
    }
    return { ...lib, defaultId: id };
  });
}

/** Renames an uploaded logo. The built-in one cannot be renamed, and a name may not be empty. */
export async function renameQuotationLogo(id: string, name: unknown): Promise<QuotationLogoLibrary> {
  if (id === BUILTIN_LOGO_ID) throw new ApiError(400, "เปลี่ยนชื่อโลโก้เดิมไม่ได้");
  const clean = cleanLogoName(name);
  if (clean === "") throw new ApiError(400, "กรุณากรอกชื่อโลโก้");
  return changeLibrary((lib) => {
    if (!lib.logos.some((logo) => logo.id === id)) throw new ApiError(404, LOGO_NOT_FOUND);
    return { ...lib, logos: lib.logos.map((logo) => (logo.id === id ? { ...logo, name: clean } : logo)) };
  });
}

/**
 * Takes an uploaded logo out of the library; when it was the default, the
 * built-in logo is the default again. The built-in one cannot be removed.
 *
 * Only the row changes — the FILE on Cloudinary is NOT deleted. A quotation
 * saved with this logo keeps printing it (its own `logoUrl`), and the file may
 * still be wanted; the unused-picture cleanup on /settings deletes it later,
 * and only when nothing uses it any more (lib/imageUsageHelper.ts).
 */
export async function removeQuotationLogo(id: string): Promise<QuotationLogoLibrary> {
  if (id === BUILTIN_LOGO_ID) throw new ApiError(400, "ลบโลโก้เดิมไม่ได้");
  return changeLibrary((lib) => {
    if (!lib.logos.some((logo) => logo.id === id)) throw new ApiError(404, LOGO_NOT_FOUND);
    return {
      logos: lib.logos.filter((logo) => logo.id !== id),
      defaultId: lib.defaultId === id ? BUILTIN_LOGO_ID : lib.defaultId,
    };
  });
}
