import { NextRequest, NextResponse } from "next/server";
import { ApiError, requireAuth, withRoute } from "../../../lib/apiHelpers";
import { destroyCloudinaryAsset } from "../../../lib/cloudinaryHelper";
import { CLOUDINARY_DELETE_BLOCKED, cloudinaryDeletesAllowed } from "../../../lib/cloudinaryDeleteGuard";
import { scanOrphans } from "../../../lib/orphanScan";
import { getSetting, setSetting } from "../../../lib/settingsStore";
import { takeOtpAttempt, clearOtpAttempts } from "../../../lib/otpAttempts";
import { ORPHAN_DELETE_MAX } from "../../../lib/orphanDelete";
import { UPLOAD_FOLDER } from "../../../lib/uploadLimits";

// Both handlers list every file in the site's Cloudinary folder and read every
// content page and quotation (a page of rows at a time), which on years of
// documents can outlast a function's default time limit.
export const maxDuration = 60;

/**
 * GET /api/cloudinary/orphans  (admin only, the live site only)
 *
 * Scans Cloudinary for all assets in the project folder and cross-references
 * them against the database (lib/orphanScan.ts). Returns the list of orphaned
 * (unused) assets — leaving out any uploaded less than 7 days ago, which are
 * only counted (`recentCount`; they are neither "in use" nor "unused").
 *
 * 403 anywhere but the live site: on a test database every live picture looks
 * unused. 409 when most of Cloudinary looks unused or a row of the database
 * cannot be read — the database, not the pictures, is then what is wrong.
 */
export const GET = withRoute(
  "ตรวจหารูปที่ไม่ได้ใช้บน Cloudinary ไม่สำเร็จ",
  async () => {
    await requireAuth();
    if (!cloudinaryDeletesAllowed()) throw new ApiError(403, CLOUDINARY_DELETE_BLOCKED);

    const { total, inUse, recentCount, orphans } = await scanOrphans();

    return NextResponse.json({
      total,
      inUse,
      recentCount,
      orphanCount: orphans.length,
      orphans,
    });
  }
);

/**
 * DELETE /api/cloudinary/orphans  (admin only, the live site only)
 *
 * Deletes selected orphaned assets from Cloudinary.
 * Body: { items: { publicId: string; resourceType: string }[], otp: string }
 *
 * Requires a valid 6-digit OTP sent via POST /api/cloudinary/orphans/otp.
 * Once the code is accepted the scan is run AGAIN, fresh, and each file is
 * checked against it: in use, or uploaded less than 7 days ago → skipped; among
 * the unused → destroyed, with the resource type Cloudinary itself lists (the
 * request's is ignored); no longer on Cloudinary → already gone, counted as
 * deleted without a call — but only an id inside the site's own folder, any
 * other is an error and nothing is sent.
 *
 * At most ORPHAN_DELETE_MAX items, refused (400) rather than cut short, and
 * the answer names what happened to each — `deletedIds`, `skippedIds` (in use
 * again, or too new) and `errors` — so the screen removes only what is really
 * gone.
 */
export const DELETE = withRoute(
  "ลบรูปที่ไม่ได้ใช้ไม่สำเร็จ",
  async (request: NextRequest) => {
    await requireAuth();
    if (!cloudinaryDeletesAllowed()) throw new ApiError(403, CLOUDINARY_DELETE_BLOCKED);

    const { items, otp } = await request.json();

    // ── OTP Verification ──────────────────────────────────────────────────
    if (!otp || typeof otp !== "string" || otp.length !== 6) {
      return NextResponse.json(
        { error: "กรุณากรอกรหัสยืนยัน 6 หลัก" },
        { status: 400 }
      );
    }

    // The list is checked BEFORE the code is compared or used up, so a request
    // this route refuses never costs the admin the emailed code.
    if (!Array.isArray(items) || items.length === 0) {
      return NextResponse.json(
        { error: "ต้องระบุรายการรูป (items)" },
        { status: 400 }
      );
    }
    if (items.length > ORPHAN_DELETE_MAX) {
      return NextResponse.json(
        { error: `ลบได้ครั้งละไม่เกิน ${ORPHAN_DELETE_MAX} รูป` },
        { status: 400 }
      );
    }

    const savedOtp = await getSetting("orphan_delete_otp");
    const expiresAtStr = await getSetting("orphan_delete_otp_expires");
    const expiresAt = expiresAtStr ? parseInt(expiresAtStr, 10) : 0;

    if (!savedOtp) {
      // No code issued: nothing to guess at, so nothing is counted.
      return NextResponse.json({ error: "รหัสยืนยันไม่ถูกต้อง" }, { status: 403 });
    }
    // The guess is taken BEFORE comparing (takeOtpAttempt), so a burst of
    // parallel guesses gets five comparisons, not one each.
    const attempt = await takeOtpAttempt("orphan_delete_otp");
    const wrong = otp !== savedOtp;
    if (!attempt.allowed || (wrong && attempt.last)) {
      await setSetting("orphan_delete_otp", "");
      await setSetting("orphan_delete_otp_expires", "0");
      return NextResponse.json(
        { error: "กรอกรหัสยืนยันผิดเกินจำนวนที่กำหนด กรุณาขอรหัสใหม่" },
        { status: 403 }
      );
    }
    if (wrong) {
      return NextResponse.json({ error: "รหัสยืนยันไม่ถูกต้อง" }, { status: 403 });
    }

    if (Date.now() > expiresAt) {
      // Clear expired OTP
      await setSetting("orphan_delete_otp", "");
      await setSetting("orphan_delete_otp_expires", "0");
      return NextResponse.json(
        { error: "รหัสยืนยันหมดอายุแล้ว กรุณาขอรหัสใหม่" },
        { status: 403 }
      );
    }

    // OTP is valid — clear it so it can't be reused
    await setSetting("orphan_delete_otp", "");
    await setSetting("orphan_delete_otp_expires", "0");
    await clearOtpAttempts("orphan_delete_otp");

    // ── Deletion ──────────────────────────────────────────────────────────
    const deletedIds: string[] = [];
    const skippedIds: string[] = [];
    const errors: string[] = [];

    // A fresh scan for the safety check: a file used (or uploaded) since the
    // list was shown is not deleted. A refusal (409) deletes nothing.
    const scan = await scanOrphans();
    const listed = new Map(scan.assets.map((asset) => [asset.publicId, asset]));
    const unused = new Set(scan.orphans.map((asset) => asset.publicId));
    const siteFolder = `${UPLOAD_FOLDER}/`;
    const seen = new Set<string>();

    for (const item of items) {
      const { publicId } = item ?? {};
      if (typeof publicId !== "string" || !publicId) continue;
      if (seen.has(publicId)) continue; // the same file twice is one file
      seen.add(publicId);

      const asset = listed.get(publicId);
      if (!asset) {
        // Not on Cloudinary any more. Already gone — but only for an id that
        // is inside this site's folder; anything else is not ours to answer for.
        if (publicId.startsWith(siteFolder)) deletedIds.push(publicId);
        else errors.push(`${publicId}: ไม่ใช่ไฟล์ของเว็บนี้`);
        continue;
      }

      // In use now, or uploaded less than 7 days ago: not an orphan.
      if (!unused.has(publicId)) {
        skippedIds.push(publicId);
        continue;
      }

      try {
        // The resource type is Cloudinary's own, from its listing.
        const result = await destroyCloudinaryAsset(publicId, asset.resourceType);
        if (result === "ok" || result === "not found") {
          deletedIds.push(publicId);
        } else {
          errors.push(`${publicId}: ${result}`);
        }
      } catch (err) {
        errors.push(`${publicId}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    return NextResponse.json({
      deleted: deletedIds.length,
      skipped: skippedIds.length,
      failed: errors.length,
      deletedIds,
      skippedIds,
      errors: errors.length > 0 ? errors : undefined,
    });
  }
);
