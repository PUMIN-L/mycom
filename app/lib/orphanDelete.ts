// Pure rules of the unused-picture scanner — shared by the server
// (lib/orphanScan.ts, the routes under /api/cloudinary/orphans) and the
// /settings screen, so it imports nothing.

/**
 * The most unused Cloudinary files one delete removes (DELETE
 * /api/cloudinary/orphans — one emailed code each, the files destroyed one by
 * one inside a single request). The route refuses a longer list rather than
 * cutting it short, and /settings never selects more than this.
 *
 * Cutting it short is what it used to do: "เลือกทั้งหมด" on 80 files deleted the
 * first 50, answered "ลบสำเร็จ 50 รูป", and the screen dropped all 80 from the
 * list — 30 files the admin had just "deleted" stayed on Cloudinary.
 */
export const ORPHAN_DELETE_MAX = 50;

/**
 * A file uploaded less than this many days ago is never "unused". A picture
 * uploaded on a form that is not saved yet is in no database, and would
 * otherwise look exactly like one nobody uses.
 */
export const ORPHAN_MIN_AGE_DAYS = 7;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Whether a Cloudinary file was uploaded less than ORPHAN_MIN_AGE_DAYS days
 * before `now` (epoch milliseconds). A missing or unreadable date counts as
 * recent: not knowing a file's age is no reason to offer it for deletion.
 */
export function isRecentUpload(createdAt: string | null | undefined, now: number = Date.now()): boolean {
  if (!createdAt) return true;
  const uploaded = Date.parse(createdAt);
  if (Number.isNaN(uploaded)) return true;
  return now - uploaded < ORPHAN_MIN_AGE_DAYS * DAY_MS;
}

/**
 * Whether so large a share of Cloudinary looks unused that the database,
 * not the pictures, is probably what is wrong: more than half. Exactly half is
 * fine; no files at all is not abnormal.
 */
export function tooManyUnused(total: number, unused: number): boolean {
  return unused * 2 > total;
}

/** The 409 answer for {@link tooManyUnused}. */
export function tooManyUnusedMessage(unused: number, total: number): string {
  return `พบว่ารูปส่วนใหญ่ไม่ได้ใช้งาน (${unused} จาก ${total} ไฟล์) ซึ่งผิดปกติ ระบบจึงไม่ให้ลบ — ฐานข้อมูลอาจไม่ครบ อย่าลบไฟล์เองใน Cloudinary`;
}

/** The 409 answer when a row that may hold pictures cannot be read (`place`, e.g. "contents c1"). */
export function unreadableImageDataMessage(place: string): string {
  return `อ่านข้อมูลรูปบางรายการในฐานข้อมูลไม่ได้ (${place}) ระบบจึงไม่ให้ลบรูป เพื่อความปลอดภัย`;
}
