// @vitest-environment node
/**
 * lib/quotationLogoStore.ts — the quotation logo library's server side (the owner, 2026-12-16). ONE row in `settings`
 * (name quotation_logos) holds { logos, defaultId } as JSON; every change reads, modifies and writes it inside ONE
 * transaction with the row locked, so two admins adding a logo at the same time cannot lose one of them.
 *
 * The database is a fake: `conn.query` answers the three statements the store may send from an in-memory value and
 * records them, so the ORDER of the SQL (INSERT IGNORE → SELECT … FOR UPDATE → UPDATE) is pinned as well as the result.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("@/app/lib/db", () => ({ query: vi.fn(), withTransaction: vi.fn() }));
vi.mock("@/app/lib/settingsStore", () => ({ getSetting: vi.fn() }));
vi.mock("@/app/lib/session", () => ({ getSession: vi.fn() }));
import { withTransaction } from "@/app/lib/db";
import { getSetting } from "@/app/lib/settingsStore";
import { ApiError } from "@/app/lib/apiHelpers";

import {
  QUOTATION_LOGOS_SETTING,
  addQuotationLogo,
  getQuotationLogoLibrary,
  isOurLogoUrl,
  removeQuotationLogo,
  renameQuotationLogo,
  setDefaultQuotationLogo,
} from "@/app/lib/quotationLogoStore";
import { MAX_LOGO_NAME_LENGTH, MAX_QUOTATION_LOGOS, parseLogoLibrary, type QuotationLogoLibrary } from "@/app/lib/quotationLogo";

const CLD = "https://res.cloudinary.com/demo/image/upload/v1700000000/samples/mycom/logos";
const URL_A = `${CLD}/acme.png`;
const URL_B = `${CLD}/beta.jpg`;
const OTHER_CLOUD = "https://res.cloudinary.com/someone-else/image/upload/v1700000000/samples/mycom/logos/acme.png";
const SIGNATURE_URL = "https://res.cloudinary.com/demo/image/upload/v1700000000/samples/mycom/signatures/somchai.png";

const logo = (id: string, url: string, name = "ชื่อ") => ({ id, url, name, createdAt: "2026-12-16T00:00:00.000Z" });

// ── the fake database ───────────────────────────────────────────────────────
/** The settings row's value; null = no row yet. */
let stored: string | null;
let sqlLog: { sql: string; params: unknown[] }[];

const conn = {
  query: vi.fn(async (sql: string, params: unknown[] = []) => {
    const text = sql.replace(/\s+/g, " ").trim();
    sqlLog.push({ sql: text, params });
    if (/^INSERT IGNORE INTO settings \(name, value\) VALUES \(\?, ''\)$/.test(text)) {
      if (stored === null) stored = "";
      return [{ affectedRows: 1 }];
    }
    if (text === "SELECT value FROM settings WHERE name = ? FOR UPDATE") {
      return [stored === null ? [] : [{ value: stored }]];
    }
    if (text === "UPDATE settings SET value = ? WHERE name = ?") {
      stored = params[0] as string;
      return [{ affectedRows: 1 }];
    }
    throw new Error(`Unhandled SQL in test: ${text}`);
  }),
};

function seed(lib: QuotationLogoLibrary | string | null) {
  stored = lib === null ? null : typeof lib === "string" ? lib : JSON.stringify(lib);
}
const storedLibrary = () => parseLogoLibrary(stored);
const writes = () => sqlLog.filter((q) => q.sql.startsWith("UPDATE"));

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("CLOUDINARY_CLOUD_NAME", "demo");
  stored = null;
  sqlLog = [];
  vi.mocked(withTransaction).mockImplementation((async (fn: (c: typeof conn) => Promise<unknown>) => fn(conn)) as never);
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe("QUOTATION_LOGOS_SETTING", () => {
  it("is the settings row named quotation_logos", () => {
    expect(QUOTATION_LOGOS_SETTING).toBe("quotation_logos");
  });
});

describe("isOurLogoUrl — the shape AND our own Cloudinary cloud", () => {
  it("accepts a logo address on our cloud", () => {
    expect(isOurLogoUrl(URL_A)).toBe(true);
    expect(isOurLogoUrl(`https://res.cloudinary.com/demo/image/upload/samples/mycom/logos/a.webp`)).toBe(true);
  });

  it("refuses another cloud's address", () => {
    expect(isOurLogoUrl(OTHER_CLOUD)).toBe(false);
  });

  it("refuses an address that is not a logo address, even on our cloud: the signatures folder, a query string, the built-in path", () => {
    expect(isOurLogoUrl(SIGNATURE_URL)).toBe(false);
    expect(isOurLogoUrl(`${URL_A}?x=1`)).toBe(false);
    expect(isOurLogoUrl("/images/profinlab-logo-wordmark.png")).toBe(false);
  });

  it("refuses anything that is not text", () => {
    for (const value of [undefined, null, 5, true, {}, [URL_A]]) expect(isOurLogoUrl(value), String(value)).toBe(false);
  });

  it.each([
    ["empty", ""],
    ["unset", undefined],
  ])("accepts nothing when the cloud name is %s", (_label, value) => {
    vi.stubEnv("CLOUDINARY_CLOUD_NAME", value);
    expect(isOurLogoUrl(URL_A)).toBe(false);
  });

  it("reads the cloud name when asked, not when the file is loaded", () => {
    expect(isOurLogoUrl(URL_A)).toBe(true);
    vi.stubEnv("CLOUDINARY_CLOUD_NAME", "someone-else");
    expect(isOurLogoUrl(URL_A)).toBe(false);
    expect(isOurLogoUrl(OTHER_CLOUD)).toBe(true);
  });

  it("is a type guard for the address (compiles as a string afterwards)", () => {
    const value: unknown = URL_A;
    if (isOurLogoUrl(value)) expect(value.length).toBeGreaterThan(0);
  });
});

describe("getQuotationLogoLibrary", () => {
  it("reads the row through getSetting and parses it", async () => {
    vi.mocked(getSetting).mockResolvedValue(JSON.stringify({ logos: [logo("l1", URL_A, "Acme")], defaultId: "l1" }));
    expect(await getQuotationLogoLibrary()).toEqual({ logos: [logo("l1", URL_A, "Acme")], defaultId: "l1" });
    expect(getSetting).toHaveBeenCalledWith("quotation_logos");
  });

  it.each([
    ["no row", null],
    ["an empty value", ""],
    ["a value that is not JSON", "not json"],
  ])("%s reads as an empty library with the built-in as the default", async (_label, value) => {
    vi.mocked(getSetting).mockResolvedValue(value);
    expect(await getQuotationLogoLibrary()).toEqual({ logos: [], defaultId: "builtin" });
  });
});

describe("addQuotationLogo", () => {
  it("adds a logo: an id, the address, the name and when — and leaves the default alone", async () => {
    const { library, addedId } = await addQuotationLogo({ url: URL_A, name: "Acme" });
    expect(library.logos).toHaveLength(1);
    expect(library.logos[0]).toEqual({ id: addedId, url: URL_A, name: "Acme", createdAt: expect.any(String) });
    expect(addedId).toMatch(/^[0-9a-f-]{36}$/);
    expect(Number.isNaN(Date.parse(library.logos[0].createdAt))).toBe(false);
    expect(library.defaultId).toBe("builtin");
    expect(storedLibrary()).toEqual(library);
  });

  it("appends after the logos already there, in order", async () => {
    seed({ logos: [logo("l1", URL_A, "Acme")], defaultId: "l1" });
    const { library, addedId } = await addQuotationLogo({ url: URL_B, name: "Beta" });
    expect(library.logos.map((l) => l.id)).toEqual(["l1", addedId]);
    expect(library.defaultId).toBe("l1");
  });

  it("sends INSERT IGNORE, then SELECT … FOR UPDATE, then UPDATE — in that order, on the quotation_logos row", async () => {
    await addQuotationLogo({ url: URL_A, name: "Acme" });
    expect(sqlLog.map((q) => q.sql)).toEqual([
      "INSERT IGNORE INTO settings (name, value) VALUES (?, '')",
      "SELECT value FROM settings WHERE name = ? FOR UPDATE",
      "UPDATE settings SET value = ? WHERE name = ?",
    ]);
    expect(sqlLog[0].params).toEqual(["quotation_logos"]);
    expect(sqlLog[1].params).toEqual(["quotation_logos"]);
    expect(sqlLog[2].params).toEqual([stored, "quotation_logos"]);
    expect(withTransaction).toHaveBeenCalledTimes(1);
  });

  it("works on a row that was only just created (an empty value) and on one that holds rubbish", async () => {
    seed("");
    expect((await addQuotationLogo({ url: URL_A })).library.logos).toHaveLength(1);
    seed("not json");
    const { library } = await addQuotationLogo({ url: URL_B });
    expect(library.logos.map((l) => l.url)).toEqual([URL_B]);
  });

  describe("the name", () => {
    it("is sanitised as plain text and trimmed", async () => {
      const { library } = await addQuotationLogo({ url: URL_A, name: "  <b>Acme</b> &amp; Co  " });
      expect(library.logos[0].name).toBe("Acme & Co");
    });

    it("a script in it is removed whole", async () => {
      const { library } = await addQuotationLogo({ url: URL_A, name: "Acme<script>alert(1)</script>" });
      expect(library.logos[0].name).toBe("Acme");
    });

    it.each([
      ["left out", undefined],
      ["null", null],
      ["empty", ""],
      ["only spaces", "   "],
      ["only a tag", "<b></b>"],
    ])("%s is stored as the default name โลโก้ใหม่", async (_label, name) => {
      const { library } = await addQuotationLogo({ url: URL_A, name });
      expect(library.logos[0].name).toBe("โลโก้ใหม่");
    });

    it("100 characters are accepted; 101 are refused 400 ชื่อโลโก้ยาวเกิน 100 ตัวอักษร and nothing is written", async () => {
      expect((await addQuotationLogo({ url: URL_A, name: "ก".repeat(MAX_LOGO_NAME_LENGTH) })).library.logos[0].name).toHaveLength(100);
      sqlLog = [];
      const error = await addQuotationLogo({ url: URL_B, name: "ก".repeat(MAX_LOGO_NAME_LENGTH + 1) }).catch((e) => e);
      expect(error).toBeInstanceOf(ApiError);
      expect(error).toMatchObject({ status: 400, message: "ชื่อโลโก้ยาวเกิน 100 ตัวอักษร" });
      expect(sqlLog).toEqual([]);
    });

    it("the length is judged after sanitising and trimming: spaces and tags around 100 characters do not count", async () => {
      const name = `  <i>${"ก".repeat(100)}</i>  `;
      expect((await addQuotationLogo({ url: URL_A, name })).library.logos[0].name).toHaveLength(100);
    });

    it.each([[5], [true], [{}], [["Acme"]]])("a name that is not text (%j) is 400 ข้อมูลไม่ถูกต้อง", async (name) => {
      const error = await addQuotationLogo({ url: URL_A, name }).catch((e) => e);
      expect(error).toBeInstanceOf(ApiError);
      expect(error).toMatchObject({ status: 400, message: "ข้อมูลไม่ถูกต้อง" });
      expect(sqlLog).toEqual([]);
    });
  });

  describe("the address", () => {
    it.each([
      ["another cloud's", OTHER_CLOUD],
      ["a signature's", SIGNATURE_URL],
      ["a plain word", "not-a-url"],
      ["empty", ""],
      ["the built-in logo's path", "/images/profinlab-logo-wordmark.png"],
      ["one with a query string", `${URL_A}?x=1`],
      ["a script", "javascript:alert(1)"],
    ])("%s is 400 รูปโลโก้ไม่ถูกต้อง — nothing is read or written", async (_label, url) => {
      const error = await addQuotationLogo({ url }).catch((e) => e);
      expect(error).toBeInstanceOf(ApiError);
      expect(error).toMatchObject({ status: 400, message: "รูปโลโก้ไม่ถูกต้อง" });
      expect(withTransaction).not.toHaveBeenCalled();
      expect(sqlLog).toEqual([]);
    });

    it.each([[5], [null], [undefined], [{ url: URL_A }], [[URL_A]]])("%j is 400 รูปโลโก้ไม่ถูกต้อง", async (url) => {
      await expect(addQuotationLogo({ url })).rejects.toMatchObject({ status: 400, message: "รูปโลโก้ไม่ถูกต้อง" });
    });

    it("with no cloud name set no address is accepted", async () => {
      vi.stubEnv("CLOUDINARY_CLOUD_NAME", "");
      await expect(addQuotationLogo({ url: URL_A })).rejects.toMatchObject({ status: 400, message: "รูปโลโก้ไม่ถูกต้อง" });
    });

    it("the address is judged first: a bad address with a bad name is the address's message", async () => {
      await expect(addQuotationLogo({ url: "nope", name: 5 })).rejects.toMatchObject({ message: "รูปโลโก้ไม่ถูกต้อง" });
    });
  });

  describe("the same address twice", () => {
    it("changes nothing and answers the logo that is already there (a repeated click, a retry)", async () => {
      const first = await addQuotationLogo({ url: URL_A, name: "Acme" });
      const second = await addQuotationLogo({ url: URL_A, name: "Acme again" });
      expect(second.addedId).toBe(first.addedId);
      expect(second.library.logos).toHaveLength(1);
      expect(second.library.logos[0].name).toBe("Acme"); // the first name stays
      expect(storedLibrary().logos).toHaveLength(1);
    });

    it("answers the id of a logo seeded earlier, by its address", async () => {
      seed({ logos: [logo("l1", URL_A, "Acme"), logo("l2", URL_B, "Beta")], defaultId: "l2" });
      const { library, addedId } = await addQuotationLogo({ url: URL_B });
      expect(addedId).toBe("l2");
      expect(library.logos.map((l) => l.id)).toEqual(["l1", "l2"]);
      expect(library.defaultId).toBe("l2");
    });
  });

  describe("the limit", () => {
    const full = (): QuotationLogoLibrary => ({
      logos: Array.from({ length: MAX_QUOTATION_LOGOS }, (_, i) => logo(`l${i}`, `${CLD}/logo${i}.png`, `โลโก้ ${i}`)),
      defaultId: "builtin",
    });

    it("the 20th is accepted", async () => {
      const lib = full();
      lib.logos.pop();
      seed(lib);
      const { library } = await addQuotationLogo({ url: URL_A });
      expect(library.logos).toHaveLength(20);
    });

    it("the 21st is 400 เก็บโลโก้ได้สูงสุด 20 รูป กรุณาลบรูปที่ไม่ใช้ก่อน and nothing is written", async () => {
      seed(full());
      const before = stored;
      const error = await addQuotationLogo({ url: URL_A }).catch((e) => e);
      expect(error).toBeInstanceOf(ApiError);
      expect(error).toMatchObject({ status: 400, message: "เก็บโลโก้ได้สูงสุด 20 รูป กรุณาลบรูปที่ไม่ใช้ก่อน" });
      expect(writes()).toEqual([]);
      expect(stored).toBe(before);
    });

    it("a logo that is already there is answered even when the library is full (no change, no refusal)", async () => {
      seed(full());
      const { addedId, library } = await addQuotationLogo({ url: `${CLD}/logo3.png` });
      expect(addedId).toBe("l3");
      expect(library.logos).toHaveLength(20);
    });
  });

  describe("a retry of the transaction body (a deadlock or a dropped connection)", () => {
    it("run twice with the state kept it adds ONE logo", async () => {
      vi.mocked(withTransaction).mockImplementation((async (fn: (c: typeof conn) => Promise<unknown>) => {
        await fn(conn);
        return fn(conn);
      }) as never);
      const { library, addedId } = await addQuotationLogo({ url: URL_A, name: "Acme" });
      expect(library.logos).toHaveLength(1);
      expect(library.logos[0].id).toBe(addedId);
      expect(storedLibrary().logos).toHaveLength(1);
    });

    it("run twice with the first attempt rolled back it adds the SAME logo — the id and the time are made outside the body", async () => {
      let afterFirst: string | null = null;
      vi.mocked(withTransaction).mockImplementation((async (fn: (c: typeof conn) => Promise<unknown>) => {
        const before = stored;
        await fn(conn);
        afterFirst = stored;
        stored = before; // the rollback
        return fn(conn);
      }) as never);
      const { library, addedId } = await addQuotationLogo({ url: URL_A, name: "Acme" });
      expect(stored).toBe(afterFirst); // byte for byte the same row: same id, same createdAt
      expect(library.logos).toHaveLength(1);
      expect(library.logos[0].id).toBe(addedId);
    });
  });

  it("a failure inside the transaction is not swallowed", async () => {
    vi.mocked(withTransaction).mockRejectedValue(new Error("db down") as never);
    await expect(addQuotationLogo({ url: URL_A })).rejects.toThrow("db down");
  });
});

describe("setDefaultQuotationLogo", () => {
  beforeEach(() => {
    seed({ logos: [logo("l1", URL_A, "Acme"), logo("l2", URL_B, "Beta")], defaultId: "builtin" });
  });

  it("makes an uploaded logo the default, and answers the new library", async () => {
    const library = await setDefaultQuotationLogo("l2");
    expect(library.defaultId).toBe("l2");
    expect(library.logos.map((l) => l.id)).toEqual(["l1", "l2"]);
    expect(storedLibrary().defaultId).toBe("l2");
  });

  it('"builtin" makes the built-in logo the default again', async () => {
    seed({ logos: [logo("l1", URL_A)], defaultId: "l1" });
    expect((await setDefaultQuotationLogo("builtin")).defaultId).toBe("builtin");
    expect(storedLibrary().defaultId).toBe("builtin");
  });

  it("an id that is not in the library is 404 ไม่พบโลโก้นี้ and nothing is written", async () => {
    const before = stored;
    const error = await setDefaultQuotationLogo("gone").catch((e) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 404, message: "ไม่พบโลโก้นี้" });
    expect(writes()).toEqual([]);
    expect(stored).toBe(before);
  });

  it("goes through the locked read-modify-write", async () => {
    await setDefaultQuotationLogo("l1");
    expect(sqlLog.map((q) => q.sql)).toEqual([
      "INSERT IGNORE INTO settings (name, value) VALUES (?, '')",
      "SELECT value FROM settings WHERE name = ? FOR UPDATE",
      "UPDATE settings SET value = ? WHERE name = ?",
    ]);
  });

  it("leaves every logo as it was", async () => {
    const before = storedLibrary().logos;
    await setDefaultQuotationLogo("l1");
    expect(storedLibrary().logos).toEqual(before);
  });
});

describe("renameQuotationLogo", () => {
  beforeEach(() => {
    seed({ logos: [logo("l1", URL_A, "Acme"), logo("l2", URL_B, "Beta")], defaultId: "l1" });
  });

  it("renames an uploaded logo — sanitised and trimmed — and answers the new library", async () => {
    const library = await renameQuotationLogo("l2", "  <b>Beta</b> สาขา 2  ");
    expect(library.logos.map((l) => l.name)).toEqual(["Acme", "Beta สาขา 2"]);
    expect(storedLibrary().logos[1].name).toBe("Beta สาขา 2");
    expect(library.defaultId).toBe("l1");
  });

  it("keeps the address, the id, the time and the order", async () => {
    const before = storedLibrary().logos;
    await renameQuotationLogo("l1", "ใหม่");
    const after = storedLibrary().logos;
    const withoutName = ({ id, url, createdAt }: { id: string; url: string; createdAt: string }) => ({ id, url, createdAt });
    expect(after.map(withoutName)).toEqual(before.map(withoutName));
    expect(after.map((l) => l.name)).toEqual(["ใหม่", "Beta"]);
  });

  it('the built-in logo cannot be renamed: 400 เปลี่ยนชื่อโลโก้เดิมไม่ได้, nothing is written', async () => {
    const error = await renameQuotationLogo("builtin", "ชื่อใหม่").catch((e) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 400, message: "เปลี่ยนชื่อโลโก้เดิมไม่ได้" });
    expect(sqlLog).toEqual([]);
  });

  it("an id that is not in the library is 404 ไม่พบโลโก้นี้ and nothing is written", async () => {
    const error = await renameQuotationLogo("gone", "ชื่อใหม่").catch((e) => e);
    expect(error).toMatchObject({ status: 404, message: "ไม่พบโลโก้นี้" });
    expect(writes()).toEqual([]);
  });

  it.each([
    ["empty", ""],
    ["only spaces", "   "],
    ["only a tag", "<b></b>"],
    ["left out", undefined],
    ["null", null],
  ])("a name that is %s is 400 กรุณากรอกชื่อโลโก้ — unlike adding, no default name is made up", async (_label, name) => {
    const before = stored;
    const error = await renameQuotationLogo("l1", name).catch((e) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 400, message: "กรุณากรอกชื่อโลโก้" });
    expect(stored).toBe(before);
  });

  it.each([[5], [true], [{}], [["Acme"]]])("a name that is not text (%j) is 400 ข้อมูลไม่ถูกต้อง", async (name) => {
    await expect(renameQuotationLogo("l1", name)).rejects.toMatchObject({ status: 400, message: "ข้อมูลไม่ถูกต้อง" });
  });

  it("101 characters are 400 ชื่อโลโก้ยาวเกิน 100 ตัวอักษร; 100 are accepted", async () => {
    await expect(renameQuotationLogo("l1", "ก".repeat(101))).rejects.toMatchObject({ status: 400, message: "ชื่อโลโก้ยาวเกิน 100 ตัวอักษร" });
    expect((await renameQuotationLogo("l1", "ก".repeat(100))).logos[0].name).toHaveLength(100);
  });
});

describe("removeQuotationLogo", () => {
  beforeEach(() => {
    seed({ logos: [logo("l1", URL_A, "Acme"), logo("l2", URL_B, "Beta")], defaultId: "l1" });
  });

  it("removes an uploaded logo and answers the new library", async () => {
    const library = await removeQuotationLogo("l2");
    expect(library.logos.map((l) => l.id)).toEqual(["l1"]);
    expect(storedLibrary().logos.map((l) => l.id)).toEqual(["l1"]);
    expect(library.defaultId).toBe("l1"); // the default was another logo: it stays
  });

  it("removing the DEFAULT logo sets the default back to the built-in", async () => {
    const library = await removeQuotationLogo("l1");
    expect(library.logos.map((l) => l.id)).toEqual(["l2"]);
    expect(library.defaultId).toBe("builtin");
    expect(storedLibrary().defaultId).toBe("builtin");
  });

  it("the built-in logo cannot be removed: 400 ลบโลโก้เดิมไม่ได้, nothing is written", async () => {
    const error = await removeQuotationLogo("builtin").catch((e) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 400, message: "ลบโลโก้เดิมไม่ได้" });
    expect(sqlLog).toEqual([]);
  });

  it("an id that is not in the library is 404 ไม่พบโลโก้นี้ and nothing is written", async () => {
    const before = stored;
    const error = await removeQuotationLogo("gone").catch((e) => e);
    expect(error).toMatchObject({ status: 404, message: "ไม่พบโลโก้นี้" });
    expect(writes()).toEqual([]);
    expect(stored).toBe(before);
  });

  it("removing the same logo twice: the second is 404, the first already did its work", async () => {
    await removeQuotationLogo("l2");
    await expect(removeQuotationLogo("l2")).rejects.toMatchObject({ status: 404 });
    expect(storedLibrary().logos.map((l) => l.id)).toEqual(["l1"]);
  });

  it("only the row is changed — the file on Cloudinary is left (a saved quotation may still print it)", async () => {
    await removeQuotationLogo("l1");
    expect(sqlLog.map((q) => q.sql)).toEqual([
      "INSERT IGNORE INTO settings (name, value) VALUES (?, '')",
      "SELECT value FROM settings WHERE name = ? FOR UPDATE",
      "UPDATE settings SET value = ? WHERE name = ?",
    ]);
  });
});
