// @vitest-environment node
/**
 * POST /api/accounting/documents/[id]/delete-code — email the owner a 6-digit code for deleting ONE issued (or voided)
 * accounting document (the owner, 2026-12-13, Q6). Behind the module's gate; answers where it went (masked) and how
 * long it lasts; 429 when codes are asked for too often; the lib's refusals (404, 400 draft, 409 blocked, 503) pass through.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { ApiError } from "@/app/lib/apiHelpers";

vi.mock("@/app/lib/db", () => ({ query: vi.fn(), withTransaction: vi.fn() }));
vi.mock("@/app/lib/session", () => ({ getSession: vi.fn() }));
import { getSession } from "@/app/lib/session";
vi.mock("@/app/lib/twoFactor", () => ({ getTwoFactorUser: vi.fn() }));
import { getTwoFactorUser } from "@/app/lib/twoFactor";
vi.mock("@/app/lib/accounting/deleteCode", () => ({
  requestDeleteCode: vi.fn(async () => ({ allowed: true })),
  DELETE_CODE_TTL_MINUTES: 10,
}));
import { requestDeleteCode } from "@/app/lib/accounting/deleteCode";

import { POST } from "@/app/api/accounting/documents/[id]/delete-code/route";

const admin = { userId: "admin-001", username: "admin", expiresAt: new Date() } as never;
const user = { id: "admin-001", username: "admin", passwordHash: "x", totpEnabled: true };
const ACTOR = { userId: "admin-001", username: "admin" };
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const req = (id: string) =>
  new NextRequest(`http://localhost:3000/api/accounting/documents/${id}/delete-code`, {
    method: "POST",
    headers: { host: "localhost:3000", origin: "http://localhost:3000" },
  });

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getSession).mockResolvedValue(admin);
  vi.mocked(getTwoFactorUser).mockResolvedValue(user as never);
  vi.mocked(requestDeleteCode).mockResolvedValue({ allowed: true });
});

describe("POST /api/accounting/documents/[id]/delete-code", () => {
  it("asks for a code for THIS document, as the admin asking — and says where it went, masked, and for how long", async () => {
    const res = await POST(req("d1"), ctx("d1"));
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(requestDeleteCode).toHaveBeenCalledWith("d1", ACTOR);
    expect(await res.json()).toEqual({ sent: true, email: "am****@gmail.com", minutes: 10 });
  });

  it("asked too often: 429, how long to wait, never cached", async () => {
    vi.mocked(requestDeleteCode).mockResolvedValueOnce({ allowed: false, retryAfterSeconds: 42 });
    const res = await POST(req("d1"), ctx("d1"));
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("42");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect((await res.json()).error).toBe("ขอรหัส OTP ถี่เกินไป กรุณารออีก 42 วินาที แล้วลองใหม่");
  });

  it("the lib's refusals pass through with their own status and Thai message", async () => {
    const refusals: [number, string][] = [
      [404, "ไม่พบเอกสารนี้"],
      [400, "ใบร่างลบได้ทันที ไม่ต้องใช้รหัสยืนยัน"],
      [409, "ลูกค้าชำระยอดของใบเพิ่มหนี้นี้แล้ว — ยกเลิกรายการรับชำระก่อนจึงจะลบใบเพิ่มหนี้ได้"],
      [503, "ระบบอีเมลยังไม่ได้ตั้งค่า จึงส่งรหัสยืนยันไม่ได้"],
      [502, "ส่งอีเมลรหัสยืนยันไม่สำเร็จ กรุณาลองใหม่"],
    ];
    for (const [status, message] of refusals) {
      vi.mocked(requestDeleteCode).mockRejectedValueOnce(new ApiError(status, message));
      const res = await POST(req("d1"), ctx("d1"));
      expect(res.status).toBe(status);
      expect((await res.json()).error).toBe(message);
    }
  });
});

describe("the gate", () => {
  it("401s anonymous and 403s without two-factor login — no code is asked for", async () => {
    vi.mocked(getSession).mockResolvedValue(null);
    expect((await POST(req("d1"), ctx("d1"))).status).toBe(401);
    vi.mocked(getSession).mockResolvedValue(admin);
    vi.mocked(getTwoFactorUser).mockResolvedValue({ ...user, totpEnabled: false } as never);
    expect((await POST(req("d1"), ctx("d1"))).status).toBe(403);
    expect(requestDeleteCode).not.toHaveBeenCalled();
  });
});
