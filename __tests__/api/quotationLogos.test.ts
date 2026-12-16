// @vitest-environment node
/**
 * /api/settings/quotation-logos (GET, POST) and /api/settings/quotation-logos/[id] (PATCH, DELETE) — the quotation logo
 * library's routes (the owner, 2026-12-16). The store is faked (its rules are tested in lib/quotationLogoStore.test.ts);
 * the pure helpers (logoChoices …) and the real withRoute / requireAuth run, so what is checked here is the session
 * guard, the body checks, the status codes and the shape of the answer: { logos: [built-in first, …], defaultId }.
 */
import { describe, it, expect, vi, beforeEach, afterEach, type MockInstance } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/app/lib/quotationLogoStore", () => ({
  getQuotationLogoLibrary: vi.fn(),
  addQuotationLogo: vi.fn(),
  setDefaultQuotationLogo: vi.fn(),
  renameQuotationLogo: vi.fn(),
  removeQuotationLogo: vi.fn(),
}));
import {
  addQuotationLogo,
  getQuotationLogoLibrary,
  removeQuotationLogo,
  renameQuotationLogo,
  setDefaultQuotationLogo,
} from "@/app/lib/quotationLogoStore";

// Drive the REAL requireAuth by controlling getSession (null = anonymous).
vi.mock("@/app/lib/session", () => ({ getSession: vi.fn() }));
import { getSession } from "@/app/lib/session";

import { ApiError } from "@/app/lib/apiHelpers";
import { BUILTIN_LOGO_NAME, BUILTIN_LOGO_URL, type QuotationLogoLibrary } from "@/app/lib/quotationLogo";
import { GET, POST } from "@/app/api/settings/quotation-logos/route";
import { DELETE, PATCH } from "@/app/api/settings/quotation-logos/[id]/route";

const admin = { userId: "1", username: "admin", expiresAt: new Date() } as unknown as Awaited<ReturnType<typeof getSession>>;

const CLD = "https://res.cloudinary.com/demo/image/upload/v1700000000/samples/mycom/logos";
const logo = (id: string, name: string) => ({ id, url: `${CLD}/${id}.png`, name, createdAt: "2026-12-16T00:00:00.000Z" });
const LIBRARY: QuotationLogoLibrary = { logos: [logo("l1", "Acme"), logo("l2", "Beta")], defaultId: "l2" };
const BUILTIN_CHOICE = { id: "builtin", url: BUILTIN_LOGO_URL, name: BUILTIN_LOGO_NAME, builtin: true };
/** What every route answers for LIBRARY — the built-in first, no createdAt. */
const ANSWER = {
  logos: [
    BUILTIN_CHOICE,
    { id: "l1", url: `${CLD}/l1.png`, name: "Acme", builtin: false },
    { id: "l2", url: `${CLD}/l2.png`, name: "Beta", builtin: false },
  ],
  defaultId: "l2",
};

const ORIGIN = { origin: "http://localhost:3000", host: "localhost:3000" };
const LIST_URL = "http://localhost:3000/api/settings/quotation-logos";
const itemUrl = (id: string) => `${LIST_URL}/${id}`;
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

const postReq = (body: unknown, raw?: string) =>
  new NextRequest(LIST_URL, { method: "POST", headers: ORIGIN, body: raw ?? JSON.stringify(body) });
const patchReq = (id: string, body: unknown) =>
  new NextRequest(itemUrl(id), { method: "PATCH", headers: ORIGIN, body: JSON.stringify(body) });
const deleteReq = (id: string) => new NextRequest(itemUrl(id), { method: "DELETE", headers: ORIGIN });

let consoleError: MockInstance;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getSession).mockResolvedValue(admin);
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  vi.mocked(getQuotationLogoLibrary).mockResolvedValue(LIBRARY);
  vi.mocked(addQuotationLogo).mockResolvedValue({ library: LIBRARY, addedId: "l2" });
  vi.mocked(setDefaultQuotationLogo).mockResolvedValue(LIBRARY);
  vi.mocked(renameQuotationLogo).mockResolvedValue(LIBRARY);
  vi.mocked(removeQuotationLogo).mockResolvedValue(LIBRARY);
});
afterEach(() => {
  consoleError.mockRestore();
});

function nothingTouched() {
  expect(getQuotationLogoLibrary).not.toHaveBeenCalled();
  expect(addQuotationLogo).not.toHaveBeenCalled();
  expect(setDefaultQuotationLogo).not.toHaveBeenCalled();
  expect(renameQuotationLogo).not.toHaveBeenCalled();
  expect(removeQuotationLogo).not.toHaveBeenCalled();
}

describe("without a session — 401 for every method, nothing read, nothing stored", () => {
  beforeEach(() => {
    vi.mocked(getSession).mockResolvedValue(null);
  });

  it("GET", async () => {
    const res = await GET();
    expect(res.status).toBe(401);
    expect((await res.json()).error).toBe("Unauthorized");
    nothingTouched();
  });

  it("POST", async () => {
    expect((await POST(postReq({ url: `${CLD}/x.png` }))).status).toBe(401);
    nothingTouched();
  });

  it("PATCH", async () => {
    expect((await PATCH(patchReq("l1", { isDefault: true }), ctx("l1"))).status).toBe(401);
    expect((await PATCH(patchReq("l1", { name: "x" }), ctx("l1"))).status).toBe(401);
    nothingTouched();
  });

  it("DELETE", async () => {
    expect((await DELETE(deleteReq("l1"), ctx("l1"))).status).toBe(401);
    nothingTouched();
  });
});

describe("GET /api/settings/quotation-logos", () => {
  it("answers the library: the built-in first, then the uploaded ones in order, and the default's id", async () => {
    const res = await GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(ANSWER);
  });

  it("an empty library is just the built-in, and it is the default", async () => {
    vi.mocked(getQuotationLogoLibrary).mockResolvedValue({ logos: [], defaultId: "builtin" });
    expect(await (await GET()).json()).toEqual({ logos: [BUILTIN_CHOICE], defaultId: "builtin" });
  });

  it("does not leak createdAt", async () => {
    const body = await (await GET()).json();
    for (const choice of body.logos) expect(choice).not.toHaveProperty("createdAt");
  });

  it("a failure to read is a 500 with the Thai message", async () => {
    vi.mocked(getQuotationLogoLibrary).mockRejectedValue(new Error("db down"));
    const res = await GET();
    expect(res.status).toBe(500);
    expect((await res.json()).error).toBe("โหลดโลโก้ไม่สำเร็จ");
  });
});

describe("POST /api/settings/quotation-logos", () => {
  it("adds the logo: 201, the library answer and addedId", async () => {
    const res = await POST(postReq({ url: `${CLD}/l2.png`, name: "Beta" }));
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ ...ANSWER, addedId: "l2" });
    expect(addQuotationLogo).toHaveBeenCalledTimes(1);
    expect(addQuotationLogo).toHaveBeenCalledWith({ url: `${CLD}/l2.png`, name: "Beta" });
  });

  it("the name is optional", async () => {
    expect((await POST(postReq({ url: `${CLD}/l2.png` }))).status).toBe(201);
    expect(vi.mocked(addQuotationLogo).mock.calls[0][0]).toMatchObject({ url: `${CLD}/l2.png` });
    expect(vi.mocked(addQuotationLogo).mock.calls[0][0].name).toBeUndefined();
  });

  it("hands the store only the address and the name — nothing else from the body", async () => {
    await POST(postReq({ url: `${CLD}/l2.png`, name: "Beta", id: "evil", defaultId: "x", createdAt: "1970" }));
    expect(addQuotationLogo).toHaveBeenCalledWith({ url: `${CLD}/l2.png`, name: "Beta" });
  });

  it.each([
    ["a list", []],
    ["a string", "https://x"],
    ["a number", 5],
    ["true", true],
  ])("a body that is %s is 400 ข้อมูลไม่ถูกต้อง — the store is not called", async (_label, body) => {
    const res = await POST(postReq(body));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("ข้อมูลไม่ถูกต้อง");
    expect(addQuotationLogo).not.toHaveBeenCalled();
  });

  it.each([
    ["JSON null", "null"],
    ["text that is not JSON", "not json"],
    ["an empty body", ""],
  ])("%s is a 400 and the store is not called", async (_label, raw) => {
    const res = await POST(postReq(undefined, raw));
    expect(res.status).toBe(400);
    expect(addQuotationLogo).not.toHaveBeenCalled();
  });

  it("the store's refusal passes through with its own status and words (a bad address, a full library, a long name)", async () => {
    for (const [status, message] of [
      [400, "รูปโลโก้ไม่ถูกต้อง"],
      [400, "เก็บโลโก้ได้สูงสุด 20 รูป กรุณาลบรูปที่ไม่ใช้ก่อน"],
      [400, "ชื่อโลโก้ยาวเกิน 100 ตัวอักษร"],
    ] as const) {
      vi.mocked(addQuotationLogo).mockRejectedValueOnce(new ApiError(status, message));
      const res = await POST(postReq({ url: "x" }));
      expect(res.status).toBe(status);
      expect(await res.json()).toEqual({ error: message });
    }
    expect(consoleError).not.toHaveBeenCalled(); // an expected refusal is not logged as a crash
  });

  it("any other failure is a 500 with the Thai message", async () => {
    vi.mocked(addQuotationLogo).mockRejectedValue(new Error("db down"));
    const res = await POST(postReq({ url: `${CLD}/l2.png` }));
    expect(res.status).toBe(500);
    expect((await res.json()).error).toBe("บันทึกโลโก้ไม่สำเร็จ");
  });

  it("a request from another origin is refused, like every change — nothing stored", async () => {
    const res = await POST(
      new NextRequest(LIST_URL, {
        method: "POST",
        headers: { origin: "http://evil.example", host: "localhost:3000" },
        body: JSON.stringify({ url: `${CLD}/l2.png` }),
      })
    );
    expect(res.status).toBe(403);
    expect(addQuotationLogo).not.toHaveBeenCalled();
  });
});

describe("PATCH /api/settings/quotation-logos/[id]", () => {
  it("renames: the id from the address and the name from the body — 200 and the library answer", async () => {
    const res = await PATCH(patchReq("l1", { name: "Acme สาขา 2" }), ctx("l1"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(ANSWER);
    expect(renameQuotationLogo).toHaveBeenCalledTimes(1);
    expect(renameQuotationLogo).toHaveBeenCalledWith("l1", "Acme สาขา 2");
    expect(setDefaultQuotationLogo).not.toHaveBeenCalled();
  });

  it("makes it the default with isDefault: true — and does not touch the name", async () => {
    const res = await PATCH(patchReq("l1", { isDefault: true }), ctx("l1"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(ANSWER);
    expect(setDefaultQuotationLogo).toHaveBeenCalledTimes(1);
    expect(setDefaultQuotationLogo).toHaveBeenCalledWith("l1");
    expect(renameQuotationLogo).not.toHaveBeenCalled();
  });

  it("the built-in logo can be made the default (its id is builtin)", async () => {
    expect((await PATCH(patchReq("builtin", { isDefault: true }), ctx("builtin"))).status).toBe(200);
    expect(setDefaultQuotationLogo).toHaveBeenCalledWith("builtin");
  });

  it("both in one call: the rename is applied first, then the default, and the answer is the last library", async () => {
    const afterRename: QuotationLogoLibrary = { logos: [logo("l1", "ใหม่")], defaultId: "builtin" };
    const afterDefault: QuotationLogoLibrary = { logos: [logo("l1", "ใหม่")], defaultId: "l1" };
    vi.mocked(renameQuotationLogo).mockResolvedValue(afterRename);
    vi.mocked(setDefaultQuotationLogo).mockResolvedValue(afterDefault);
    const res = await PATCH(patchReq("l1", { name: "ใหม่", isDefault: true }), ctx("l1"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      logos: [BUILTIN_CHOICE, { id: "l1", url: `${CLD}/l1.png`, name: "ใหม่", builtin: false }],
      defaultId: "l1",
    });
    expect(renameQuotationLogo).toHaveBeenCalledWith("l1", "ใหม่");
    expect(setDefaultQuotationLogo).toHaveBeenCalledWith("l1");
    expect(vi.mocked(renameQuotationLogo).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(setDefaultQuotationLogo).mock.invocationCallOrder[0]
    );
  });

  it("a failed rename stops before the default is changed", async () => {
    vi.mocked(renameQuotationLogo).mockRejectedValue(new ApiError(400, "กรุณากรอกชื่อโลโก้"));
    const res = await PATCH(patchReq("l1", { name: "", isDefault: true }), ctx("l1"));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("กรุณากรอกชื่อโลโก้");
    expect(setDefaultQuotationLogo).not.toHaveBeenCalled();
  });

  it("an empty name reaches the store (which says กรุณากรอกชื่อโลโก้) — the route does not decide it", async () => {
    await PATCH(patchReq("l1", { name: "" }), ctx("l1"));
    expect(renameQuotationLogo).toHaveBeenCalledWith("l1", "");
  });

  it.each([
    ["no field at all", {}],
    ["only fields it does not know", { foo: 1 }],
    ["isDefault: false", { isDefault: false }],
    ["isDefault as text", { isDefault: "true" }],
    ["isDefault as a number", { isDefault: 1 }],
    ["isDefault: null", { isDefault: null }],
    ["a name that is a number", { name: 5 }],
    ["a name that is a list", { name: ["x"] }],
    ["a name that is null", { name: null }],
    ["a good name and a wrong isDefault", { name: "ok", isDefault: false }],
    ["a good isDefault and a wrong name", { name: 7, isDefault: true }],
    ["a list", []],
    ["a string", "x"],
    ["a number", 5],
  ])("%s is 400 ข้อมูลไม่ถูกต้อง — nothing is changed", async (_label, body) => {
    const res = await PATCH(patchReq("l1", body), ctx("l1"));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("ข้อมูลไม่ถูกต้อง");
    expect(renameQuotationLogo).not.toHaveBeenCalled();
    expect(setDefaultQuotationLogo).not.toHaveBeenCalled();
  });

  it("the store's refusals pass through: 404 for an unknown id, 400 for the built-in's name", async () => {
    vi.mocked(renameQuotationLogo).mockRejectedValueOnce(new ApiError(404, "ไม่พบโลโก้นี้"));
    const missing = await PATCH(patchReq("gone", { name: "x" }), ctx("gone"));
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ error: "ไม่พบโลโก้นี้" });

    vi.mocked(renameQuotationLogo).mockRejectedValueOnce(new ApiError(400, "เปลี่ยนชื่อโลโก้เดิมไม่ได้"));
    const builtin = await PATCH(patchReq("builtin", { name: "x" }), ctx("builtin"));
    expect(builtin.status).toBe(400);
    expect(await builtin.json()).toEqual({ error: "เปลี่ยนชื่อโลโก้เดิมไม่ได้" });

    vi.mocked(setDefaultQuotationLogo).mockRejectedValueOnce(new ApiError(404, "ไม่พบโลโก้นี้"));
    expect((await PATCH(patchReq("gone", { isDefault: true }), ctx("gone"))).status).toBe(404);
  });

  it("any other failure is a 500 with the Thai message", async () => {
    vi.mocked(setDefaultQuotationLogo).mockRejectedValue(new Error("db down"));
    const res = await PATCH(patchReq("l1", { isDefault: true }), ctx("l1"));
    expect(res.status).toBe(500);
    expect((await res.json()).error).toBe("บันทึกโลโก้ไม่สำเร็จ");
  });
});

describe("DELETE /api/settings/quotation-logos/[id]", () => {
  it("removes the logo: 200 and the library answer", async () => {
    const res = await DELETE(deleteReq("l1"), ctx("l1"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(ANSWER);
    expect(removeQuotationLogo).toHaveBeenCalledTimes(1);
    expect(removeQuotationLogo).toHaveBeenCalledWith("l1");
  });

  it("the store's refusals pass through: the built-in cannot be removed (400), an unknown id is 404", async () => {
    vi.mocked(removeQuotationLogo).mockRejectedValueOnce(new ApiError(400, "ลบโลโก้เดิมไม่ได้"));
    const builtin = await DELETE(deleteReq("builtin"), ctx("builtin"));
    expect(builtin.status).toBe(400);
    expect(await builtin.json()).toEqual({ error: "ลบโลโก้เดิมไม่ได้" });

    vi.mocked(removeQuotationLogo).mockRejectedValueOnce(new ApiError(404, "ไม่พบโลโก้นี้"));
    const missing = await DELETE(deleteReq("gone"), ctx("gone"));
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ error: "ไม่พบโลโก้นี้" });
  });

  it("any other failure is a 500 with the Thai message", async () => {
    vi.mocked(removeQuotationLogo).mockRejectedValue(new Error("db down"));
    const res = await DELETE(deleteReq("l1"), ctx("l1"));
    expect(res.status).toBe(500);
    expect((await res.json()).error).toBe("ลบโลโก้ไม่สำเร็จ");
  });

  it("a request from another origin is refused — nothing removed", async () => {
    const res = await DELETE(
      new NextRequest(itemUrl("l1"), { method: "DELETE", headers: { origin: "http://evil.example", host: "localhost:3000" } }),
      ctx("l1")
    );
    expect(res.status).toBe(403);
    expect(removeQuotationLogo).not.toHaveBeenCalled();
  });
});
