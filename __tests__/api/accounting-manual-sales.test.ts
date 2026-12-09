// @vitest-environment node
/**
 * /api/accounting/manual-sales — the owner's tool to delete the OLD hand-typed
 * /dashboard sales. A bulk delete must not hang on a password alone: both
 * methods need the accounting user (module on + admin + two-factor login). The
 * POST asks for the confirmation typed EXACTLY — "ลบ {n} รายการ" — and for a
 * sane list of ids before anything is deleted.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/app/lib/db", () => ({ query: vi.fn(), withTransaction: vi.fn() }));
vi.mock("@/app/lib/session", () => ({ getSession: vi.fn() }));
import { getSession } from "@/app/lib/session";
vi.mock("@/app/lib/twoFactor", () => ({ getTwoFactorUser: vi.fn() }));
import { getTwoFactorUser } from "@/app/lib/twoFactor";

const LIST = {
  rows: [{ id: "s1", saleDate: "2026-01-05", productName: "X", customerName: "", companyName: "", totalAmount: 100, costAmount: 50, machines: 0 }],
  summary: { count: 1, totalAmount: 100, costAmount: 50, firstDate: "2026-01-05", lastDate: "2026-01-05", machines: 0 },
};
vi.mock("@/app/lib/manualSalesPurge", () => ({
  listManualSales: vi.fn(async () => LIST),
  purgeManualSales: vi.fn(async () => ({ deleted: 1, skipped: 0, machinesUnlinked: 0, totalAmount: 100 })),
}));
import { listManualSales, purgeManualSales } from "@/app/lib/manualSalesPurge";

import { GET, POST } from "@/app/api/accounting/manual-sales/route";

const admin = { userId: "admin-001", username: "admin", expiresAt: new Date() } as never;
const user = { id: "admin-001", username: "admin", passwordHash: "x", totpEnabled: true };
const actor = { userId: "admin-001", username: "admin" };

const req = (init: { method?: string; body?: unknown; raw?: string } = {}) =>
  new NextRequest("http://localhost:3000/api/accounting/manual-sales", {
    method: init.method ?? "GET",
    headers: { host: "localhost:3000", origin: "http://localhost:3000", "content-type": "application/json" },
    body: init.raw ?? (init.body === undefined ? undefined : JSON.stringify(init.body)),
  });
const post = (body?: unknown, raw?: string) => req({ method: "POST", body, raw });
const ids = (n: number) => Array.from({ length: n }, (_, i) => `id-${i}`);

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getSession).mockResolvedValue(admin);
  vi.mocked(getTwoFactorUser).mockResolvedValue(user);
});

describe("the gate", () => {
  it("401s anonymous, 403s without two-factor login — on both methods, nothing read or deleted", async () => {
    vi.mocked(getSession).mockResolvedValue(null);
    expect((await GET()).status).toBe(401);
    expect((await POST(post({ ids: ["a"], confirmText: "ลบ 1 รายการ" }))).status).toBe(401);
    vi.mocked(getSession).mockResolvedValue(admin);
    vi.mocked(getTwoFactorUser).mockResolvedValue({ ...user, totpEnabled: false });
    const get403 = await GET();
    expect(get403.status).toBe(403);
    expect((await POST(post({ ids: ["a"], confirmText: "ลบ 1 รายการ" }))).status).toBe(403);
    expect(listManualSales).not.toHaveBeenCalled();
    expect(purgeManualSales).not.toHaveBeenCalled();
  });
});

describe("GET /api/accounting/manual-sales", () => {
  it("answers what would go, never cached", async () => {
    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.json()).toEqual(LIST);
    expect(listManualSales).toHaveBeenCalledTimes(1);
  });
});

describe("POST /api/accounting/manual-sales", () => {
  it("deletes the listed ids when the confirmation is typed exactly — answers the result, never cached", async () => {
    const res = await POST(post({ ids: ["s1", "s2"], confirmText: "ลบ 2 รายการ" }));
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.json()).toEqual({ deleted: 1, skipped: 0, machinesUnlinked: 0, totalAmount: 100 });
    expect(purgeManualSales).toHaveBeenCalledWith(["s1", "s2"], actor);
  });

  it("a confirmation that is not exactly “ลบ {n} รายการ” is 400 and says what to type — nothing deleted", async () => {
    for (const confirmText of ["ลบ 3 รายการ", "ลบ 2 รายการ ", " ลบ 2 รายการ", "ลบ  2 รายการ", "ลบ 2 รายการ.", "delete", "", "ลบ 2 รายการx", undefined, 2]) {
      const res = await POST(post({ ids: ["s1", "s2"], confirmText }));
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe("กรุณาพิมพ์ “ลบ 2 รายการ” ให้ตรงเพื่อยืนยัน");
    }
    expect(purgeManualSales).not.toHaveBeenCalled();
  });

  it("400s ids that are missing, empty, not an array, not strings or blank — the confirmation cannot save them", async () => {
    for (const body of [
      {},
      { confirmText: "ลบ 0 รายการ" },
      { ids: [], confirmText: "ลบ 0 รายการ" },
      { ids: "s1", confirmText: "ลบ 1 รายการ" },
      { ids: [1, 2], confirmText: "ลบ 2 รายการ" },
      { ids: ["s1", ""], confirmText: "ลบ 2 รายการ" },
      { ids: ["s1", null], confirmText: "ลบ 2 รายการ" },
      { ids: [["s1"]], confirmText: "ลบ 1 รายการ" },
    ]) {
      const res = await POST(post(body));
      expect(res.status).toBe(400);
      expect(typeof (await res.json()).error).toBe("string");
    }
    expect(purgeManualSales).not.toHaveBeenCalled();
  });

  it("400s a body that is not JSON, or JSON null / an array", async () => {
    expect((await POST(post(undefined, "nope"))).status).toBe(400);
    expect((await POST(post(null))).status).toBe(400);
    expect((await POST(post([]))).status).toBe(400);
    expect(purgeManualSales).not.toHaveBeenCalled();
  });

  it("400s a repeated id", async () => {
    const res = await POST(post({ ids: ["s1", "s2", "s1"], confirmText: "ลบ 3 รายการ" }));
    expect(res.status).toBe(400);
    expect(purgeManualSales).not.toHaveBeenCalled();
  });

  it("takes up to 5,000 ids and 400s 5,001", async () => {
    const ok = await POST(post({ ids: ids(5000), confirmText: "ลบ 5000 รายการ" }));
    expect(ok.status).toBe(200);
    expect(vi.mocked(purgeManualSales).mock.calls[0][0]).toHaveLength(5000);
    vi.mocked(purgeManualSales).mockClear();
    const tooMany = await POST(post({ ids: ids(5001), confirmText: "ลบ 5001 รายการ" }));
    expect(tooMany.status).toBe(400);
    expect(purgeManualSales).not.toHaveBeenCalled();
  });

  it("the store's refusal or a failure comes back as the route's Thai error, not a crash", async () => {
    vi.mocked(purgeManualSales).mockRejectedValueOnce(new Error("db down"));
    const res = await POST(post({ ids: ["s1"], confirmText: "ลบ 1 รายการ" }));
    expect(res.status).toBe(500);
    expect((await res.json()).error).toMatch(/[฀-๿]/);
  });
});
