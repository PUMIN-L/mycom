// @vitest-environment node
/**
 * PATCH /api/accounting/documents/[id]/signature — { signerId: string | null, signDate: "YYYY-MM-DD" | null }:
 * whose signature picture prints over OUR sign line, and the date beside it (schema v68, the owner 2026-12-16).
 * Behind the module's gate like its other routes; BOTH keys must be sent (the whole wanted state — a missing key is
 * never "leave it"); what the browser sends is cleaned before the store sees it.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { ApiError } from "@/app/lib/apiHelpers";

vi.mock("@/app/lib/db", () => ({ query: vi.fn(), withTransaction: vi.fn() }));
vi.mock("@/app/lib/session", () => ({ getSession: vi.fn() }));
import { getSession } from "@/app/lib/session";
vi.mock("@/app/lib/twoFactor", () => ({ getTwoFactorUser: vi.fn() }));
import { getTwoFactorUser } from "@/app/lib/twoFactor";
vi.mock("@/app/lib/accounting/documents", () => ({
  setDocumentSignature: vi.fn(async (id: string, wanted: { signerId: string | null; signDate: string | null }) => ({ id, ...wanted })),
}));
import { setDocumentSignature } from "@/app/lib/accounting/documents";

import { PATCH } from "@/app/api/accounting/documents/[id]/signature/route";

const admin = { userId: "admin-001", username: "admin", expiresAt: new Date() } as never;
const user = { id: "admin-001", username: "admin", passwordHash: "x", totpEnabled: true };
const ctx = { params: Promise.resolve({ id: "d3" }) };
const patch = (body: unknown, raw?: string) =>
  new NextRequest("http://localhost:3000/api/accounting/documents/d3/signature", {
    method: "PATCH",
    headers: { host: "localhost:3000", origin: "http://localhost:3000", "content-type": "application/json" },
    body: raw ?? JSON.stringify(body),
  });

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getSession).mockResolvedValue(admin);
  vi.mocked(getTwoFactorUser).mockResolvedValue(user as never);
});

describe("PATCH /api/accounting/documents/[id]/signature", () => {
  it("saves the person and the day, as the admin who did it, never cached — and answers the document as it is", async () => {
    const res = await PATCH(patch({ signerId: "sp1", signDate: "2026-12-16" }), ctx);
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(setDocumentSignature).toHaveBeenCalledWith("d3", { signerId: "sp1", signDate: "2026-12-16" }, { userId: "admin-001", username: "admin" });
    // The document itself, as the billing-date route answers — not wrapped.
    expect(await res.json()).toEqual({ id: "d3", signerId: "sp1", signDate: "2026-12-16" });
  });

  it("trims both, and an empty text means none", async () => {
    await PATCH(patch({ signerId: " sp1 ", signDate: " 2026-12-16 " }), ctx);
    await PATCH(patch({ signerId: "", signDate: "" }), ctx);
    await PATCH(patch({ signerId: "   ", signDate: "  " }), ctx);
    expect(vi.mocked(setDocumentSignature).mock.calls.map((c) => c[1])).toEqual([
      { signerId: "sp1", signDate: "2026-12-16" },
      { signerId: null, signDate: null },
      { signerId: null, signDate: null },
    ]);
  });

  it("takes null for none — a person without a date, a date without a person, neither", async () => {
    await PATCH(patch({ signerId: "sp1", signDate: null }), ctx);
    await PATCH(patch({ signerId: null, signDate: "2026-12-16" }), ctx);
    await PATCH(patch({ signerId: null, signDate: null }), ctx);
    expect(vi.mocked(setDocumentSignature).mock.calls.map((c) => c[1])).toEqual([
      { signerId: "sp1", signDate: null },
      { signerId: null, signDate: "2026-12-16" },
      { signerId: null, signDate: null },
    ]);
  });

  it("refuses a body that leaves a key out — it is the whole wanted state — in Thai", async () => {
    for (const body of [{}, { signerId: "sp1" }, { signDate: "2026-12-16" }, { signerId: undefined, signDate: null }]) {
      const res = await PATCH(patch(body), ctx);
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect((await res.json()).error).toBe("ข้อมูลไม่ถูกต้อง");
    }
    expect(setDocumentSignature).not.toHaveBeenCalled();
  });

  it("refuses anything but a text or null in either key", async () => {
    for (const body of [
      { signerId: 5, signDate: null },
      { signerId: true, signDate: null },
      { signerId: ["sp1"], signDate: null },
      { signerId: { id: "sp1" }, signDate: null },
      { signerId: null, signDate: 20261216 },
      { signerId: null, signDate: ["2026-12-16"] },
      { signerId: null, signDate: false },
    ]) {
      const res = await PATCH(patch(body), ctx);
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect((await res.json()).error).toBe("ข้อมูลไม่ถูกต้อง");
    }
    expect(setDocumentSignature).not.toHaveBeenCalled();
  });

  it("refuses a body that is not an object — a list, null, text, not JSON at all", async () => {
    for (const request of [patch([]), patch(null), patch("sp1"), patch(undefined, "not json {"), patch(undefined, "")]) {
      const res = await PATCH(request, ctx);
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe("ข้อมูลไม่ถูกต้อง");
    }
    expect(setDocumentSignature).not.toHaveBeenCalled();
  });

  it("what the store refuses comes back with its own status and Thai message", async () => {
    vi.mocked(setDocumentSignature).mockRejectedValueOnce(new ApiError(400, "พนักงานขายคนนี้ยังไม่มีรูปลายเซ็น"));
    let res = await PATCH(patch({ signerId: "sp9", signDate: null }), ctx);
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("พนักงานขายคนนี้ยังไม่มีรูปลายเซ็น");
    vi.mocked(setDocumentSignature).mockRejectedValueOnce(new ApiError(409, "เอกสารนี้ยกเลิกแล้ว"));
    res = await PATCH(patch({ signerId: null, signDate: "2026-12-16" }), ctx);
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("เอกสารนี้ยกเลิกแล้ว");
  });

  it("401s anonymous and 403s without two-factor login — nothing is saved", async () => {
    vi.mocked(getSession).mockResolvedValue(null);
    expect((await PATCH(patch({ signerId: "sp1", signDate: null }), ctx)).status).toBe(401);
    vi.mocked(getSession).mockResolvedValue(admin);
    vi.mocked(getTwoFactorUser).mockResolvedValue({ ...user, totpEnabled: false } as never);
    expect((await PATCH(patch({ signerId: "sp1", signDate: null }), ctx)).status).toBe(403);
    expect(setDocumentSignature).not.toHaveBeenCalled();
  });
});
