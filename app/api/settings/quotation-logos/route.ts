import { NextRequest, NextResponse } from "next/server";
import { ApiError, requireAuth, withRoute } from "../../../lib/apiHelpers";
import { logoLibraryAnswer } from "../../../lib/quotationLogo";
import { addQuotationLogo, getQuotationLogoLibrary } from "../../../lib/quotationLogoStore";

// The quotation logo library (the owner, 2026-12-16): the logos a quotation may
// print above our company's name, one of them the default for a new quotation.
// The built-in PROFINLAB logo is always the first and is never stored; the
// uploaded ones are the `quotation_logos` settings row (lib/quotationLogoStore.ts).
// The picture itself is uploaded first, like a salesperson's signature
// (/api/upload with purpose "logo"); this route then adds its address to the
// library. Every method needs a login, and every answer has the same shape —
// { logos: [built-in first, …], defaultId } (logoLibraryAnswer).

// GET — the library. Admin only.
export const GET = withRoute(
  "โหลดโลโก้ไม่สำเร็จ",
  async () => {
    await requireAuth();
    return NextResponse.json(logoLibraryAnswer(await getQuotationLogoLibrary()));
  }
);

// POST { url, name? } — add an uploaded logo: 201, the library and `addedId`.
// The store refuses (400) an address that is not one of ours, a name that is too
// long or not text, and a library that is already full; an address that is
// already there is not added twice.
export const POST = withRoute(
  "บันทึกโลโก้ไม่สำเร็จ",
  async (request: NextRequest) => {
    await requireAuth();
    const body: unknown = await request.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new ApiError(400, "ข้อมูลไม่ถูกต้อง");
    }
    const { url, name } = body as { url?: unknown; name?: unknown };
    const { library, addedId } = await addQuotationLogo({ url, name });
    return NextResponse.json({ ...logoLibraryAnswer(library), addedId }, { status: 201 });
  }
);
