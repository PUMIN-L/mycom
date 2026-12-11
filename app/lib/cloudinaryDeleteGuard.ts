// Only the live site deletes from Cloudinary.
//
// Whether a Cloudinary file is "unused" is judged against whichever database
// the app is connected to — and a test site (a Vercel preview, a local run)
// that has a test database but the SAME Cloudinary keys sees every live picture
// as unused. So anything that deletes from Cloudinary, or lists "unused" files
// to be deleted, is refused anywhere but production. Pure — no imports; the one
// place that sends a delete (lib/cloudinaryHelper.ts `destroyCloudinaryAsset`)
// and the routes that lead to it all ask this.

/** What a refused request says (a 403's `error`, and the reason in the log). */
export const CLOUDINARY_DELETE_BLOCKED = "ลบไฟล์บน Cloudinary ได้จากเว็บจริงเท่านั้น";

/**
 * Whether this deployment may delete from Cloudinary: the live site only
 * (`VERCEL_ENV === "production"`). A preview, a local run, a test and an unset
 * variable all answer false. Read at the moment of asking, not at import.
 */
export function cloudinaryDeletesAllowed(): boolean {
  return process.env.VERCEL_ENV === "production";
}
