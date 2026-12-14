// @vitest-environment node
/**
 * Deleting many accounting documents with ONE emailed code (the owner, 2026-12-14, Q8) — the three routes:
 *   POST /api/accounting/documents/bulk-delete/preview  { ids }          → what would be deleted and what skipped
 *   POST /api/accounting/documents/bulk-delete/code     { ids }          → emails the code; says where and for how long
 *   POST /api/accounting/documents/bulk-delete          { ids, code? }   → deletes
 * All behind the module's gate; the lib's refusals pass through with their own status; 429 when codes are asked for
 * too often; every answer is no-store.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { ApiError } from "@/app/lib/apiHelpers";

vi.mock("@/app/lib/db", () => ({ query: vi.fn(), withTransaction: vi.fn() }));
vi.mock("@/app/lib/session", () => ({ getSession: vi.fn() }));
import { getSession } from "@/app/lib/session";
vi.mock("@/app/lib/twoFactor", () => ({ getTwoFactorUser: vi.fn() }));
import { getTwoFactorUser } from "@/app/lib/twoFactor";
vi.mock("@/app/lib/accounting/deleteCode", () => ({ DELETE_CODE_TTL_MINUTES: 10 }));
vi.mock("@/app/lib/accounting/bulkDelete", () => ({
  previewBulkDelete: vi.fn(),
  requestBulkDeleteCode: vi.fn(),
  bulkDelete: vi.fn(),
}));
import { bulkDelete, previewBulkDelete, requestBulkDeleteCode } from "@/app/lib/accounting/bulkDelete";

import { POST as remove } from "@/app/api/accounting/documents/bulk-delete/route";
import { POST as ask } from "@/app/api/accounting/documents/bulk-delete/code/route";
import { POST as preview } from "@/app/api/accounting/documents/bulk-delete/preview/route";
import * as removeModule from "@/app/api/accounting/documents/bulk-delete/route";
import * as previewModule from "@/app/api/accounting/documents/bulk-delete/preview/route";
import * as askModule from "@/app/api/accounting/documents/bulk-delete/code/route";

const admin = { userId: "admin-001", username: "admin", expiresAt: new Date() } as never;
const user = { id: "admin-001", username: "admin", passwordHash: "x", totpEnabled: true };
const ACTOR = { userId: "admin-001", username: "admin" };
const req = (path: string, body?: unknown, headers: Record<string, string> = {}) =>
  new NextRequest(`http://localhost:3000/api/accounting/documents/bulk-delete${path}`, {
    method: "POST",
    headers: { host: "localhost:3000", origin: "http://localhost:3000", "content-type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

const ITEM = { id: "d1", docType: "INV", docNo: "INV2026120001", customerPoNo: "", buyerName: "บริษัท เอ", totalSatang: 100, status: "issued" };
const PREVIEW = { deleted: [ITEM], skipped: [{ ...ITEM, id: "d2", reason: "ใบนี้มีรายการรับชำระแล้ว — ยกเลิกรายการรับชำระก่อนจึงจะลบได้" }], needsCode: true };

// What the lib's own validation does with ids that are not a list: 400 in Thai, before anything else happens.
const NO_IDS = "กรุณาเลือกเอกสารที่ต้องการลบ";
const needIds = (ids: unknown) => {
  if (!Array.isArray(ids)) throw new ApiError(400, NO_IDS);
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getSession).mockResolvedValue(admin);
  vi.mocked(getTwoFactorUser).mockResolvedValue(user as never);
  vi.mocked(previewBulkDelete).mockImplementation((async (ids: unknown) => {
    needIds(ids);
    return PREVIEW;
  }) as never);
  vi.mocked(requestBulkDeleteCode).mockImplementation((async (ids: unknown) => {
    needIds(ids);
    return { allowed: true, preview: PREVIEW };
  }) as never);
  vi.mocked(bulkDelete).mockImplementation((async (ids: unknown) => {
    needIds(ids);
    return { deleted: [ITEM], skipped: [] };
  }) as never);
});

describe("POST …/bulk-delete/preview", () => {
  it("passes the ids and the admin to the lib, and answers what would happen — never cached", async () => {
    const res = await preview(req("/preview", { ids: ["d1", "d2"] }));
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(previewBulkDelete).toHaveBeenCalledWith(["d1", "d2"], ACTOR);
    expect(await res.json()).toEqual(PREVIEW);
  });

  it("hands a body without ids to the lib to refuse (400), and an unreadable body is a 400 too", async () => {
    vi.mocked(previewBulkDelete).mockRejectedValueOnce(new ApiError(400, "กรุณาเลือกเอกสารที่ต้องการลบ"));
    const res = await preview(req("/preview", {}));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("กรุณาเลือกเอกสารที่ต้องการลบ");
    expect(previewBulkDelete).toHaveBeenCalledWith(undefined, ACTOR);
    const unreadable = new NextRequest("http://localhost:3000/api/accounting/documents/bulk-delete/preview", {
      method: "POST",
      headers: { host: "localhost:3000", origin: "http://localhost:3000", "content-type": "application/json" },
      body: "{not json",
    });
    expect((await preview(unreadable)).status).toBe(400);
  });
});

describe("POST …/bulk-delete/code", () => {
  it("asks for ONE code for the batch, as the admin — and says where it went (masked), for how long, and what it will delete", async () => {
    const res = await ask(req("/code", { ids: ["d1", "d2"] }));
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(requestBulkDeleteCode).toHaveBeenCalledWith(["d1", "d2"], ACTOR);
    expect(await res.json()).toEqual({ sent: true, email: "am****@gmail.com", minutes: 10, preview: PREVIEW });
  });

  it("asked too often: 429, how long to wait, never cached", async () => {
    vi.mocked(requestBulkDeleteCode).mockResolvedValueOnce({ allowed: false, retryAfterSeconds: 42 });
    const res = await ask(req("/code", { ids: ["d1"] }));
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("42");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect((await res.json()).error).toBe("ขอรหัส OTP ถี่เกินไป กรุณารออีก 42 วินาที แล้วลองใหม่");
  });

  it("the lib's refusals pass through with their own status and Thai message", async () => {
    const refusals: [number, string][] = [
      [400, "เลือกได้ครั้งละไม่เกิน 100 ใบ"],
      [409, "ไม่มีเอกสารที่ลบได้ในรายการที่เลือก"],
      [400, "ใบร่างลบได้ทันที ไม่ต้องใช้รหัสยืนยัน"],
      [503, "ระบบอีเมลยังไม่ได้ตั้งค่า จึงส่งรหัสยืนยันไม่ได้"],
      [502, "ส่งอีเมลรหัสยืนยันไม่สำเร็จ กรุณาลองใหม่"],
    ];
    for (const [status, message] of refusals) {
      vi.mocked(requestBulkDeleteCode).mockRejectedValueOnce(new ApiError(status, message));
      const res = await ask(req("/code", { ids: ["d1"] }));
      expect(res.status).toBe(status);
      expect((await res.json()).error).toBe(message);
    }
  });
});

describe("POST …/bulk-delete", () => {
  it("passes the ids and the typed code, as the admin, and answers what was deleted and what skipped — never cached", async () => {
    vi.mocked(bulkDelete).mockResolvedValueOnce({ deleted: [ITEM], skipped: PREVIEW.skipped } as never);
    const res = await remove(req("", { ids: ["d1", "d2"], code: "123456" }));
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(bulkDelete).toHaveBeenCalledWith(["d1", "d2"], "123456", ACTOR);
    expect(await res.json()).toEqual({ deleted: [ITEM], skipped: PREVIEW.skipped });
  });

  it("drafts need no code: it is passed on as it is, absent", async () => {
    await remove(req("", { ids: ["d1"] }));
    expect(bulkDelete).toHaveBeenCalledWith(["d1"], undefined, ACTOR);
  });

  it("the lib's refusals pass through (a wrong code, another selection, a used code, too many documents)", async () => {
    const refusals: [number, string][] = [
      [400, "รหัสยืนยันไม่ถูกต้อง"],
      [400, "ไม่มีคำขอลบเอกสารนี้ หรือรหัสหมดอายุแล้ว กรุณาขอรหัสใหม่"],
      [409, "รหัสนี้ถูกใช้ไปแล้ว กรุณาขอรหัสใหม่"],
      [400, "เลือกได้ครั้งละไม่เกิน 100 ใบ"],
    ];
    for (const [status, message] of refusals) {
      vi.mocked(bulkDelete).mockRejectedValueOnce(new ApiError(status, message));
      const res = await remove(req("", { ids: ["d1"], code: "123456" }));
      expect(res.status).toBe(status);
      expect((await res.json()).error).toBe(message);
    }
  });

  it("a real fault is a 500 with the route's own Thai message — nothing of the fault leaks", async () => {
    vi.mocked(bulkDelete).mockRejectedValueOnce(new Error("connection lost to 10.0.0.5"));
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await remove(req("", { ids: ["d1"], code: "123456" }));
    expect(res.status).toBe(500);
    expect((await res.json()).error).toBe("ลบเอกสารหลายใบไม่สำเร็จ");
    err.mockRestore();
  });
});

// A body of JSON `null` (or one that is not JSON at all) must reach the lib as "no ids" and come back as ITS 400 — never a
// TypeError from reading `.ids` of null.
describe("a body that is JSON null or unreadable", () => {
  const calls = (body: string) => {
    const make = (path: string) =>
      new NextRequest(`http://localhost:3000/api/accounting/documents/bulk-delete${path}`, {
        method: "POST",
        headers: { host: "localhost:3000", origin: "http://localhost:3000", "content-type": "application/json" },
        body,
      });
    return [
      ["preview", () => preview(make("/preview"))],
      ["code", () => ask(make("/code"))],
      ["delete", () => remove(make(""))],
    ] as const;
  };

  it.each(["null", "{not json", ""])("answers 400 with the Thai ids message on all three routes, and previews, sends and deletes nothing (body %j)", async (body) => {
    for (const [, call] of calls(body)) {
      const res = await call();
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe(NO_IDS);
    }
    // Each lib function was asked once, with no ids, and refused; none produced a result.
    for (const fn of [previewBulkDelete, requestBulkDeleteCode, bulkDelete]) {
      expect(fn).toHaveBeenCalledTimes(1);
      expect(vi.mocked(fn).mock.calls[0][0]).toBeUndefined();
      await expect(vi.mocked(fn).mock.results[0].value).rejects.toMatchObject({ status: 400, message: NO_IDS });
    }
  });
});

describe("the gate", () => {
  const calls = () => [
    () => preview(req("/preview", { ids: ["d1"] })),
    () => ask(req("/code", { ids: ["d1"] })),
    () => remove(req("", { ids: ["d1"], code: "123456" })),
  ];

  it("401s anonymous and 403s without two-factor login — nothing is previewed, asked for or deleted", async () => {
    vi.mocked(getSession).mockResolvedValue(null);
    for (const call of calls()) expect((await call()).status).toBe(401);
    vi.mocked(getSession).mockResolvedValue(admin);
    vi.mocked(getTwoFactorUser).mockResolvedValue({ ...user, totpEnabled: false } as never);
    for (const call of calls()) expect((await call()).status).toBe(403);
    expect(previewBulkDelete).not.toHaveBeenCalled();
    expect(requestBulkDeleteCode).not.toHaveBeenCalled();
    expect(bulkDelete).not.toHaveBeenCalled();
  });

  it("refuses a request from another origin (the site's CSRF guard) before anything is read", async () => {
    const foreign = { origin: "http://evil.example" };
    expect((await remove(req("", { ids: ["d1"], code: "123456" }, foreign))).status).toBe(403);
    expect((await ask(req("/code", { ids: ["d1"] }, foreign))).status).toBe(403);
    expect((await preview(req("/preview", { ids: ["d1"] }, foreign))).status).toBe(403);
    expect(bulkDelete).not.toHaveBeenCalled();
  });
});

// A batch of 100 documents is thousands of queries. The preview and the delete run it; so does the code route, which
// previews what it is about to email.
describe("every route that runs the batch allows it up to a minute", () => {
  it("maxDuration is 60", () => {
    expect(previewModule.maxDuration).toBe(60);
    expect(removeModule.maxDuration).toBe(60);
    expect(askModule.maxDuration).toBe(60);
  });
});
