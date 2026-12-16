import { NextRequest, NextResponse } from "next/server";
import { ApiError, requireAuth, withRoute } from "../../../../lib/apiHelpers";
import { logoLibraryAnswer, type QuotationLogoLibrary } from "../../../../lib/quotationLogo";
import {
  removeQuotationLogo,
  renameQuotationLogo,
  setDefaultQuotationLogo,
} from "../../../../lib/quotationLogoStore";

// One logo of the quotation logo library (the owner, 2026-12-16) — see
// ../route.ts. `id` is "builtin" for the built-in PROFINLAB logo or the id of an
// uploaded one. Every method answers the whole library: { logos: [built-in
// first, …], defaultId }.

type Ctx = { params: Promise<{ id: string }> };

// PATCH { name?: string, isDefault?: true } — rename and/or make it the default
// for a new quotation (at least one of the two; both in one call are applied
// rename first, then default). `isDefault: false` is refused, not "un-default":
// another logo becomes the default by being picked. The store refuses (400) the
// built-in logo's name, an empty or too long name, and (404) an id it does not
// hold.
export const PATCH = withRoute(
  "บันทึกโลโก้ไม่สำเร็จ",
  async (request: NextRequest, { params }: Ctx) => {
    await requireAuth();
    const { id } = await params;
    const body: unknown = await request.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new ApiError(400, "ข้อมูลไม่ถูกต้อง");
    }
    const { name, isDefault } = body as { name?: unknown; isDefault?: unknown };
    if (name !== undefined && typeof name !== "string") throw new ApiError(400, "ข้อมูลไม่ถูกต้อง");
    if (isDefault !== undefined && isDefault !== true) throw new ApiError(400, "ข้อมูลไม่ถูกต้อง");
    if (name === undefined && isDefault === undefined) throw new ApiError(400, "ข้อมูลไม่ถูกต้อง");

    let library: QuotationLogoLibrary | null = null;
    if (name !== undefined) library = await renameQuotationLogo(id, name);
    if (isDefault === true) library = await setDefaultQuotationLogo(id);
    if (!library) throw new ApiError(400, "ข้อมูลไม่ถูกต้อง"); // cannot happen: one of the two was sent
    return NextResponse.json(logoLibraryAnswer(library));
  }
);

// DELETE — take the logo out of the library (the built-in one cannot be). Its
// FILE stays on Cloudinary: quotations saved with it keep printing it, and the
// unused-picture cleanup deletes it later only when nothing uses it.
export const DELETE = withRoute(
  "ลบโลโก้ไม่สำเร็จ",
  async (_request: NextRequest, { params }: Ctx) => {
    await requireAuth();
    const { id } = await params;
    return NextResponse.json(logoLibraryAnswer(await removeQuotationLogo(id)));
  }
);
