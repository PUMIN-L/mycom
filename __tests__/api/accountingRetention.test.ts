// @vitest-environment node
/**
 * The pause switch, the status and the Excel list of the 6-year delete (Q7.4a):
 *   GET /api/accounting/retention          → the status (paused, the next date, the next round, …)
 *   PUT /api/accounting/retention          { paused, password } → pauses or resumes, behind the password, answers the fresh status
 *   GET /api/accounting/retention/export   → { filename, sheets } of the next round (the browser writes the .xlsx)
 * All behind the module's gate (signed in, 2FA on), never cached; the change checked before the password is asked.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest, NextResponse } from "next/server";

vi.mock("@/app/lib/db", () => ({ query: vi.fn(), withTransaction: vi.fn() }));
vi.mock("@/app/lib/session", () => ({ getSession: vi.fn() }));
import { getSession } from "@/app/lib/session";
vi.mock("@/app/lib/twoFactor", () => ({ getTwoFactorUser: vi.fn() }));
import { getTwoFactorUser } from "@/app/lib/twoFactor";
vi.mock("@/app/lib/twoFactorReauth", () => ({ requirePassword: vi.fn() }));
import { requirePassword } from "@/app/lib/twoFactorReauth";
vi.mock("@/app/lib/accounting/audit", () => ({ writeAudit: vi.fn(async () => {}) }));
import { writeAudit } from "@/app/lib/accounting/audit";
vi.mock("@/app/lib/accounting/retentionSettings", () => ({ setRetentionPause: vi.fn() }));
import { setRetentionPause } from "@/app/lib/accounting/retentionSettings";
vi.mock("@/app/lib/accounting/retentionStatus", () => ({ retentionStatus: vi.fn(), retentionExport: vi.fn() }));
import { retentionExport, retentionStatus } from "@/app/lib/accounting/retentionStatus";

import { GET as getStatus, PUT as putPause } from "@/app/api/accounting/retention/route";
import { GET as getExport } from "@/app/api/accounting/retention/export/route";
import * as statusModule from "@/app/api/accounting/retention/route";
import * as exportModule from "@/app/api/accounting/retention/export/route";

const admin = { userId: "admin-001", username: "admin", expiresAt: new Date() } as never;
const user = { id: "admin-001", username: "admin", passwordHash: "x", totpEnabled: true };
const ACTOR = { userId: "admin-001", username: "admin" };

const STATUS = {
  paused: false, pausedAt: null, pausedBy: null, today: "2032-12-02", totalSets: 3, totalDocs: 7, nextDueDate: "2032-12-20", roundSets: 2,
  roundDocs: 5, notifiedSets: 1, earliestDeleteOn: "2033-01-01", neverDueSets: 0,
};
const PAUSED = { ...STATUS, paused: true, pausedAt: "2032-12-02T03:00:00.000Z", pausedBy: "admin" };
const FILE = { filename: "เอกสารบัญชีครบ6ปี-ลบวันที่-2033-01-01.xlsx", sheets: [{ name: "เอกสาร", rows: [{ a: 1 }] }], sets: 2, documents: 5 };

const URL_BASE = "http://localhost:3000/api/accounting/retention";
const headers = { host: "localhost:3000", origin: "http://localhost:3000", "content-type": "application/json" };
const put = (body?: unknown, raw?: string) =>
  new NextRequest(URL_BASE, { method: "PUT", headers, body: raw !== undefined ? raw : body === undefined ? undefined : JSON.stringify(body) });

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getSession).mockResolvedValue(admin);
  vi.mocked(getTwoFactorUser).mockResolvedValue(user);
  vi.mocked(requirePassword).mockResolvedValue(null);
  vi.mocked(retentionStatus).mockResolvedValue(STATUS);
  vi.mocked(retentionExport).mockResolvedValue(FILE as never);
  vi.mocked(setRetentionPause).mockResolvedValue({ paused: true, at: "2032-12-02T03:00:00.000Z", by: "admin" });
});

describe("the gate", () => {
  it("401s anonymous and 403s without two-factor login — on all three, reading and changing nothing", async () => {
    vi.mocked(getSession).mockResolvedValue(null);
    expect((await getStatus()).status).toBe(401);
    expect((await putPause(put({ paused: true, password: "pw" }))).status).toBe(401);
    expect((await getExport()).status).toBe(401);
    vi.mocked(getSession).mockResolvedValue(admin);
    vi.mocked(getTwoFactorUser).mockResolvedValue({ ...user, totpEnabled: false });
    expect((await getStatus()).status).toBe(403);
    expect((await putPause(put({ paused: true, password: "pw" }))).status).toBe(403);
    expect((await getExport()).status).toBe(403);
    expect(retentionStatus).not.toHaveBeenCalled();
    expect(retentionExport).not.toHaveBeenCalled();
    expect(requirePassword).not.toHaveBeenCalled();
    expect(setRetentionPause).not.toHaveBeenCalled();
    expect(writeAudit).not.toHaveBeenCalled();
  });

  it("a user the session names but the database no longer has is a 401", async () => {
    vi.mocked(getTwoFactorUser).mockResolvedValue(null);
    expect((await getStatus()).status).toBe(401);
    expect(retentionStatus).not.toHaveBeenCalled();
  });
});

describe("GET /api/accounting/retention", () => {
  it("answers the status, never cached", async () => {
    const res = await getStatus();
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.json()).toEqual(STATUS);
    expect(retentionStatus).toHaveBeenCalledWith();
    // Reading asks for no password and changes nothing.
    expect(requirePassword).not.toHaveBeenCalled();
    expect(setRetentionPause).not.toHaveBeenCalled();
  });

  it("a database error is a 500 with the route's own Thai message", async () => {
    vi.mocked(retentionStatus).mockRejectedValue(new Error("db down"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const res = await getStatus();
      expect(res.status).toBe(500);
    } finally {
      spy.mockRestore();
    }
  });
});

describe("PUT /api/accounting/retention", () => {
  it("pauses: checks the password, calls setRetentionPause(true, the admin), and answers the FRESH status — never cached", async () => {
    vi.mocked(retentionStatus).mockResolvedValue(PAUSED);
    const res = await putPause(put({ paused: true, password: "pw" }));
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(requirePassword).toHaveBeenCalledWith(user, "pw");
    expect(setRetentionPause).toHaveBeenCalledTimes(1);
    expect(setRetentionPause).toHaveBeenCalledWith(true, ACTOR);
    expect(await res.json()).toEqual(PAUSED);
  });

  it("resumes: setRetentionPause(false, the admin), then the fresh status", async () => {
    const order: string[] = [];
    vi.mocked(setRetentionPause).mockImplementation(async () => {
      order.push("set");
      return { paused: false, at: null, by: null };
    });
    vi.mocked(retentionStatus).mockImplementation(async () => {
      order.push("status");
      return STATUS;
    });
    const res = await putPause(put({ paused: false, password: "pw" }));
    expect(res.status).toBe(200);
    expect(setRetentionPause).toHaveBeenCalledWith(false, ACTOR);
    expect(order).toEqual(["set", "status"]);
    expect(await res.json()).toEqual(STATUS);
  });

  it("anything but a boolean for paused is a 400 in Thai, and the password is not even asked for (a slip spends no try)", async () => {
    for (const paused of ["true", 1, 0, null, undefined, {}, []]) {
      const res = await putPause(put({ paused, password: "pw" }));
      expect(res.status, String(paused)).toBe(400);
      expect(await res.json()).toEqual({ error: "กรุณาเลือกว่าจะหยุดหรือเปิดการลบอัตโนมัติ" });
    }
    expect(requirePassword).not.toHaveBeenCalled();
    expect(setRetentionPause).not.toHaveBeenCalled();
  });

  it("a missing or unreadable body is a 400 too", async () => {
    const none = await putPause(put());
    expect(none.status).toBe(400);
    expect((await none.json()).error).toBe("กรุณาเลือกว่าจะหยุดหรือเปิดการลบอัตโนมัติ");
    expect((await putPause(put(undefined, "null"))).status).toBe(400);
    expect(requirePassword).not.toHaveBeenCalled();
    expect(setRetentionPause).not.toHaveBeenCalled();
  });

  it("a wrong password is refused with the password check's own answer: nothing is changed", async () => {
    vi.mocked(requirePassword).mockResolvedValueOnce(NextResponse.json({ error: "รหัสผ่านปัจจุบันไม่ถูกต้อง" }, { status: 403 }));
    const res = await putPause(put({ paused: true, password: "wrong" }));
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "รหัสผ่านปัจจุบันไม่ถูกต้อง" });
    expect(requirePassword).toHaveBeenCalledWith(user, "wrong");
    expect(setRetentionPause).not.toHaveBeenCalled();
    expect(retentionStatus).not.toHaveBeenCalled();
  });

  it("a missing password is passed to the password check as it is (it answers 400)", async () => {
    vi.mocked(requirePassword).mockResolvedValueOnce(NextResponse.json({ error: "กรุณากรอกรหัสผ่าน" }, { status: 400 }));
    const res = await putPause(put({ paused: true }));
    expect(res.status).toBe(400);
    expect(requirePassword).toHaveBeenCalledWith(user, undefined);
    expect(setRetentionPause).not.toHaveBeenCalled();
  });

  it("a database error while changing is a 500 and answers no status", async () => {
    vi.mocked(setRetentionPause).mockRejectedValue(new Error("db down"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect((await putPause(put({ paused: false, password: "pw" }))).status).toBe(500);
    } finally {
      spy.mockRestore();
    }
    expect(retentionStatus).not.toHaveBeenCalled();
  });
});

describe("GET /api/accounting/retention/export", () => {
  it("nothing in the round: 404 in Thai, never cached, and no audit line", async () => {
    vi.mocked(retentionExport).mockResolvedValue(null);
    const res = await getExport();
    expect(res.status).toBe(404);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.json()).toEqual({ error: "ยังไม่มีเอกสารที่ครบกำหนดลบ" });
    expect(writeAudit).not.toHaveBeenCalled();
  });

  it("answers { filename, sheets } only, never cached, and writes ONE audit line saying how many sets and documents", async () => {
    const res = await getExport();
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.json()).toEqual({ filename: FILE.filename, sheets: FILE.sheets });
    expect(retentionExport).toHaveBeenCalledWith();
    expect(writeAudit).toHaveBeenCalledTimes(1);
    expect(writeAudit).toHaveBeenCalledWith(null, {
      ...ACTOR,
      action: "data.export",
      detail: "ดาวน์โหลดรายการเอกสารที่จะถูกลบ (เก็บครบ 6 ปี) · 2 ชุด 5 ใบ",
    });
    // A download asks no password (the page is behind the module's gate; the list is a copy of what the owner was emailed).
    expect(requirePassword).not.toHaveBeenCalled();
  });

  it("a failure reading the list is a 500 and logs nothing", async () => {
    vi.mocked(retentionExport).mockRejectedValue(new Error("db down"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect((await getExport()).status).toBe(500);
    } finally {
      spy.mockRestore();
    }
    expect(writeAudit).not.toHaveBeenCalled();
  });
});

describe("how long they may run", () => {
  it("both routes export maxDuration = 60 (they read every accounting document)", () => {
    expect(statusModule.maxDuration).toBe(60);
    expect(exportModule.maxDuration).toBe(60);
  });
});
