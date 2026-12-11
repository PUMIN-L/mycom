import { NextRequest, NextResponse } from "next/server";
import { safeDeleteCloudinaryImage } from "../../../lib/imageUsageHelper";
import { ApiError, requireAuth, withRoute } from "../../../lib/apiHelpers";
import { CLOUDINARY_DELETE_BLOCKED, cloudinaryDeletesAllowed } from "../../../lib/cloudinaryDeleteGuard";

/**
 * DELETE /api/upload/delete  (login required, the live site only)
 * Body: { imageUrl: string }
 *
 * Deletes a single image from Cloudinary. Used when removing one image block
 * without deleting the whole content. 403 anywhere but the live site: "still
 * in use?" is answered by whichever database the app is connected to, and a
 * test database does not know the live pages.
 */
export const DELETE = withRoute(
  "ลบรูปไม่สำเร็จ",
  async (request: NextRequest) => {
    await requireAuth();
    if (!cloudinaryDeletesAllowed()) throw new ApiError(403, CLOUDINARY_DELETE_BLOCKED);

    const { imageUrl, contentId } = await request.json();
    if (!imageUrl) {
      return NextResponse.json({ error: "ต้องระบุ imageUrl ของรูป" }, { status: 400 });
    }

    const excludeSource = contentId ? { type: "content" as const, id: contentId } : undefined;
    const ok = await safeDeleteCloudinaryImage(imageUrl, excludeSource);
    return NextResponse.json({ success: ok });
  }
);
