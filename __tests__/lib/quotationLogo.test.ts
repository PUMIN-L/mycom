// @vitest-environment node
/**
 * lib/quotationLogo.ts — the quotation logo library as the browser and the server both read it (the owner,
 * 2026-12-16). The built-in PROFINLAB logo is always in it and never stored; uploaded ones live in ONE settings row as
 * JSON. The reader is tolerant: a stored value that is empty, not JSON or the wrong shape never throws — it reads as
 * "no uploaded logos, the built-in is the default".
 */
import { describe, it, expect } from "vitest";
import {
  BUILTIN_LOGO_ID,
  BUILTIN_LOGO_NAME,
  BUILTIN_LOGO_URL,
  LOGO_PRINT_HEIGHT_PX,
  LOGO_PRINT_MAX_WIDTH_PX,
  MAX_LOGO_NAME_LENGTH,
  MAX_QUOTATION_LOGOS,
  QUOTATION_LOGOS_SETTING,
  defaultLogoUrl,
  logoChoices,
  logoLibraryAnswer,
  parseLogoLibrary,
  quotationLogoSrc,
  type QuotationLogoLibrary,
} from "@/app/lib/quotationLogo";

const CLD = "https://res.cloudinary.com/demo/image/upload/v1700000000/samples/mycom/logos";
const URL_A = `${CLD}/acme.png`;
const URL_B = `${CLD}/beta.jpg`;
const EMPTY: QuotationLogoLibrary = { logos: [], defaultId: "builtin" };

const logo = (id: string, url: string, name = "ชื่อ", createdAt = "2026-12-16T00:00:00.000Z") => ({ id, url, name, createdAt });

describe("the constants", () => {
  it("the built-in logo is the file the paper has always printed", () => {
    expect(BUILTIN_LOGO_ID).toBe("builtin");
    expect(BUILTIN_LOGO_URL).toBe("/images/profinlab-logo-wordmark.png");
    expect(BUILTIN_LOGO_NAME).toBe("PROFINLAB (โลโก้เดิม)");
  });

  it("20 uploaded logos at most, a name of 100 characters at most", () => {
    expect(MAX_QUOTATION_LOGOS).toBe(20);
    expect(MAX_LOGO_NAME_LENGTH).toBe(100);
  });

  it("the library lives in the settings row named quotation_logos", () => {
    expect(QUOTATION_LOGOS_SETTING).toBe("quotation_logos");
  });

  it("a logo prints 59.1 px high and at most 280 px wide (the settings page preview and the quotation paper share the numbers)", () => {
    expect(LOGO_PRINT_HEIGHT_PX).toBe(59.1);
    expect(LOGO_PRINT_MAX_WIDTH_PX).toBe(280);
  });
});

describe("parseLogoLibrary — tolerant, never throws", () => {
  it.each([
    ["null", null],
    ["undefined", undefined],
    ["the empty string (a row that was only just created)", ""],
    ["text that is not JSON", "not json"],
    ["truncated JSON", '{"logos":[{"id":"a"'],
    ["a JSON array", "[]"],
    ["a JSON string", '"hello"'],
    ["a JSON number", "5"],
    ["JSON null", "null"],
    ["an object without logos", "{}"],
    ["logos that is not a list", '{"logos":"x","defaultId":"builtin"}'],
    ["logos that is an object", '{"logos":{"a":1}}'],
  ])("%s reads as no uploaded logos, the built-in as the default", (_label, raw) => {
    expect(parseLogoLibrary(raw as string | null | undefined)).toEqual(EMPTY);
  });

  it("reads a good library as it was stored", () => {
    const stored = { logos: [logo("l1", URL_A, "Acme"), logo("l2", URL_B, "Beta")], defaultId: "l2" };
    expect(parseLogoLibrary(JSON.stringify(stored))).toEqual(stored);
  });

  it("an entry with no createdAt (or one that is not text) keeps its place with createdAt ''", () => {
    const raw = JSON.stringify({
      logos: [{ id: "l1", url: URL_A, name: "Acme" }, { id: "l2", url: URL_B, name: "Beta", createdAt: 5 }],
      defaultId: "builtin",
    });
    expect(parseLogoLibrary(raw).logos).toEqual([
      { id: "l1", url: URL_A, name: "Acme", createdAt: "" },
      { id: "l2", url: URL_B, name: "Beta", createdAt: "" },
    ]);
  });

  it("an entry whose name is not text is dropped", () => {
    const raw = JSON.stringify({
      logos: [{ id: "l1", url: URL_A, name: 5, createdAt: "" }, { id: "l2", url: URL_B, name: null, createdAt: "" }, logo("l3", `${CLD}/c.png`, "")],
      defaultId: "builtin",
    });
    expect(parseLogoLibrary(raw).logos.map((l) => l.id)).toEqual(["l3"]);
  });

  it("an entry that is not an object, or has no usable id, is dropped", () => {
    const raw = JSON.stringify({
      logos: [null, 5, "x", [], { url: URL_A, name: "no id" }, { id: "", url: URL_A, name: "empty id" }, { id: 7, url: URL_A, name: "number id" }, logo("ok", URL_B)],
      defaultId: "builtin",
    });
    expect(parseLogoLibrary(raw).logos.map((l) => l.id)).toEqual(["ok"]);
  });

  it("an entry whose address is not one of our logo addresses is dropped: another host, the signatures folder, a bare path, a query string, not text", () => {
    const bad = [
      "https://example.com/demo/image/upload/v1/samples/mycom/logos/a.png",
      "https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/signatures/a.png",
      "https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/a.png",
      "/images/profinlab-logo-wordmark.png",
      `${URL_A}?x=1`,
      "javascript:alert(1)",
      "",
      5,
      null,
      { url: URL_A },
    ];
    const raw = JSON.stringify({ logos: [...bad.map((url, i) => ({ id: `bad${i}`, url, name: "x", createdAt: "" })), logo("ok", URL_B)], defaultId: "builtin" });
    expect(parseLogoLibrary(raw).logos.map((l) => l.id)).toEqual(["ok"]);
  });

  it('an entry whose id is "builtin" is dropped — the built-in is never stored', () => {
    const raw = JSON.stringify({ logos: [logo("builtin", URL_A, "sneaky"), logo("l2", URL_B)], defaultId: "builtin" });
    expect(parseLogoLibrary(raw).logos.map((l) => l.id)).toEqual(["l2"]);
  });

  it("a duplicate id is dropped — the first wins", () => {
    const raw = JSON.stringify({ logos: [logo("l1", URL_A, "first"), logo("l1", URL_B, "second")], defaultId: "builtin" });
    expect(parseLogoLibrary(raw).logos).toEqual([logo("l1", URL_A, "first")]);
  });

  it("a duplicate address is dropped — the first wins", () => {
    const raw = JSON.stringify({ logos: [logo("l1", URL_A, "first"), logo("l2", URL_A, "second"), logo("l3", URL_B)], defaultId: "builtin" });
    expect(parseLogoLibrary(raw).logos.map((l) => l.id)).toEqual(["l1", "l3"]);
  });

  it("keeps the stored order", () => {
    const raw = JSON.stringify({ logos: [logo("z", URL_B), logo("a", URL_A)], defaultId: "builtin" });
    expect(parseLogoLibrary(raw).logos.map((l) => l.id)).toEqual(["z", "a"]);
  });

  describe("defaultId", () => {
    const logos = [logo("l1", URL_A), logo("l2", URL_B)];

    it('"builtin" stays "builtin"; the id of a kept logo stays', () => {
      expect(parseLogoLibrary(JSON.stringify({ logos, defaultId: "builtin" })).defaultId).toBe("builtin");
      expect(parseLogoLibrary(JSON.stringify({ logos, defaultId: "l2" })).defaultId).toBe("l2");
    });

    it("falls back to builtin when it names no kept logo", () => {
      expect(parseLogoLibrary(JSON.stringify({ logos, defaultId: "gone" })).defaultId).toBe("builtin");
    });

    it("falls back to builtin when it names a logo that was dropped as bad", () => {
      const raw = JSON.stringify({ logos: [{ id: "bad", url: "https://example.com/x.png", name: "x", createdAt: "" }, ...logos], defaultId: "bad" });
      expect(parseLogoLibrary(raw).defaultId).toBe("builtin");
    });

    it("falls back to builtin when it is missing or not text", () => {
      expect(parseLogoLibrary(JSON.stringify({ logos })).defaultId).toBe("builtin");
      for (const defaultId of [5, null, true, {}, ["l1"]]) {
        expect(parseLogoLibrary(JSON.stringify({ logos, defaultId })).defaultId, JSON.stringify(defaultId)).toBe("builtin");
      }
    });
  });
});

describe("logoChoices — what a picker lists", () => {
  it("is just the built-in logo for an empty library", () => {
    expect(logoChoices(EMPTY)).toEqual([{ id: "builtin", url: BUILTIN_LOGO_URL, name: BUILTIN_LOGO_NAME, builtin: true }]);
  });

  it("lists the built-in first, then the uploaded ones in stored order", () => {
    const lib: QuotationLogoLibrary = { logos: [logo("z", URL_B, "Beta"), logo("a", URL_A, "Acme")], defaultId: "a" };
    expect(logoChoices(lib)).toEqual([
      { id: "builtin", url: BUILTIN_LOGO_URL, name: BUILTIN_LOGO_NAME, builtin: true },
      { id: "z", url: URL_B, name: "Beta", builtin: false },
      { id: "a", url: URL_A, name: "Acme", builtin: false },
    ]);
  });

  it("does not leak the createdAt of an uploaded logo into a choice", () => {
    const [, uploaded] = logoChoices({ logos: [logo("a", URL_A)], defaultId: "builtin" });
    expect(Object.keys(uploaded).sort()).toEqual(["builtin", "id", "name", "url"]);
  });
});

describe("logoLibraryAnswer — what every logo route answers", () => {
  it("is the choices (the built-in first) and the default's id, nothing else", () => {
    const lib: QuotationLogoLibrary = { logos: [logo("a", URL_A, "Acme")], defaultId: "a" };
    expect(logoLibraryAnswer(lib)).toEqual({ logos: logoChoices(lib), defaultId: "a" });
    expect(Object.keys(logoLibraryAnswer(lib)).sort()).toEqual(["defaultId", "logos"]);
  });

  it("an empty library answers the built-in alone, as the default", () => {
    expect(logoLibraryAnswer(EMPTY)).toEqual({
      logos: [{ id: "builtin", url: BUILTIN_LOGO_URL, name: BUILTIN_LOGO_NAME, builtin: true }],
      defaultId: "builtin",
    });
  });
});

describe("defaultLogoUrl — what a NEW quotation snapshots", () => {
  it("is undefined when the default is the built-in (a quotation then stores nothing)", () => {
    expect(defaultLogoUrl(EMPTY)).toBeUndefined();
    expect(defaultLogoUrl({ logos: [logo("a", URL_A)], defaultId: "builtin" })).toBeUndefined();
  });

  it("is the default logo's address when an uploaded one is the default", () => {
    expect(defaultLogoUrl({ logos: [logo("a", URL_A), logo("b", URL_B)], defaultId: "b" })).toBe(URL_B);
  });

  it("is undefined when the default names no logo (a hand-built value that parseLogoLibrary would have repaired)", () => {
    expect(defaultLogoUrl({ logos: [logo("a", URL_A)], defaultId: "gone" })).toBeUndefined();
  });
});

describe("quotationLogoSrc — what the paper prints", () => {
  it("is the address itself when it is one of our logo addresses", () => {
    expect(quotationLogoSrc(URL_A)).toBe(URL_A);
  });

  it("is the built-in logo for none (an old quotation, or one that uses the built-in)", () => {
    expect(quotationLogoSrc(undefined)).toBe(BUILTIN_LOGO_URL);
    expect(quotationLogoSrc(null)).toBe(BUILTIN_LOGO_URL);
    expect(quotationLogoSrc("")).toBe(BUILTIN_LOGO_URL);
  });

  it("is the built-in logo for anything that is not a logo address — never printed as it came", () => {
    for (const value of [
      "https://example.com/logo.png",
      "https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/signatures/a.png",
      "javascript:alert(1)",
      "data:image/png;base64,AAAA",
      `${URL_A}?x=1`,
      "/images/profinlab-logo-wordmark.png",
      5,
      true,
      {},
      [URL_A],
    ]) {
      expect(quotationLogoSrc(value), String(value)).toBe(BUILTIN_LOGO_URL);
    }
  });
});
