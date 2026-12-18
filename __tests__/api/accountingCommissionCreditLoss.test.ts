// @vitest-environment node
/**
 * PUT /api/accounting/commission/orders/[id]/credit-loss — "กำไรลดไปเท่าไหร่" of one credit note, behind the module's gate
 * (the owner, 2026-12-18): saved as the admin who did it, never cached, a refusal said in Thai.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/app/lib/db", () => ({ query: vi.fn(), withTransaction: vi.fn() }));
vi.mock("@/app/lib/session", () => ({ getSession: vi.fn() }));
import { getSession } from "@/app/lib/session";
vi.mock("@/app/lib/twoFactor", () => ({ getTwoFactorUser: vi.fn() }));
import { getTwoFactorUser } from "@/app/lib/twoFactor";
vi.mock("@/app/lib/accounting/commissionCreditLoss", () => ({
  editCreditLoss: vi.fn(async (id: string) => ({ poId: id, deliveries: [] })),
}));
import { editCreditLoss } from "@/app/lib/accounting/commissionCreditLoss";
import { ApiError } from "@/app/lib/apiHelpers";

import * as route from "@/app/api/accounting/commission/orders/[id]/credit-loss/route";

const admin = { userId: "admin-001", username: "admin", expiresAt: new Date() } as never;
const user = { id: "admin-001", username: "admin", passwordHash: "x", totpEnabled: true };
const ACTOR = { userId: "admin-001", username: "admin" };
const PATH = "/api/accounting/commission/orders/so1/credit-loss";
const put = (body: unknown) =>
  new NextRequest(`http://localhost:3000${PATH}`, {
    method: "PUT",
    headers: { host: "localhost:3000", origin: "http://localhost:3000", "content-type": "application/json" },
    body: JSON.stringify(body),
  });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getSession).mockResolvedValue(admin);
  vi.mocked(getTwoFactorUser).mockResolvedValue(user as never);
});

describe("PUT /api/accounting/commission/orders/[id]/credit-loss", () => {
  it("one credit note's loss saved as the admin who did it — answers the PO's costs as they are now, never cached", async () => {
    const body = { saleId: "cn1", expectedLossSatang: null, lossSatang: 30_000 };
    const res = await route.PUT(put(body), ctx("so1"));
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(editCreditLoss).toHaveBeenCalledWith("so1", body, ACTOR);
    expect(await res.json()).toEqual({ poId: "so1", deliveries: [] });
  });

  it("a refusal comes back with its status and its Thai message", async () => {
    vi.mocked(editCreditLoss).mockRejectedValueOnce(new ApiError(409, "การส่งของครั้งนี้ไม่ใช่ใบลดหนี้"));
    const res = await route.PUT(put({ saleId: "x", expectedLossSatang: null, lossSatang: 1 }), ctx("so1"));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("การส่งของครั้งนี้ไม่ใช่ใบลดหนี้");
  });

  it("a failure nobody foresaw is said in the route's own Thai words", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(editCreditLoss).mockRejectedValueOnce(new Error("boom"));
    const res = await route.PUT(put({ saleId: "x", expectedLossSatang: null, lossSatang: 1 }), ctx("so1"));
    expect(res.status).toBe(500);
    expect((await res.json()).error).toBe("บันทึกกำไรที่ลดไม่สำเร็จ");
  });

  it("PUT only — nothing else is exported", () => {
    expect(Object.keys(route).sort()).toEqual(["PUT"]);
  });
});

describe("the gate", () => {
  it("401s anonymous and 403s without two-factor login", async () => {
    vi.mocked(getSession).mockResolvedValue(null);
    expect((await route.PUT(put({ saleId: "x" }), ctx("so1"))).status).toBe(401);
    vi.mocked(getSession).mockResolvedValue(admin);
    vi.mocked(getTwoFactorUser).mockResolvedValue({ ...user, totpEnabled: false } as never);
    expect((await route.PUT(put({ saleId: "x" }), ctx("so1"))).status).toBe(403);
    expect(editCreditLoss).not.toHaveBeenCalled();
  });
});
