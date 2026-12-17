// @vitest-environment node
/**
 * app/quotation/quoteLogo.ts — what the quotation does with its logo (step E.3, the owner, 2026-12-16). Pure, so the rule
 * "a key is written only when it holds something and REMOVED otherwise — never undefined / null / "" left behind" (the same
 * rule as `creditDays` and the signature keys) is pinned here rather than trusted to the page: a quotation saved before the
 * key existed must open with the same fingerprint, and "unsaved" must mean the admin's own edits.
 *
 *  - `withLogo`: the quotation's own logo — an address that passes isLogoUrl, or none (the built-in logo).
 *  - `parseLogoLibraryAnswer`: the browser's tolerant reader of GET /api/settings/quotation-logos.
 *  - `defaultLogoOf` / `withDefaultLogo`: what a NEW quotation snapshots.
 *  - `logoPickerChoices`: what the picker in section 1 lists, and which one is the quotation's.
 */
import { describe, it, expect } from "vitest";
import {
  QUOTATION_LOGOS_URL,
  defaultLogoOf,
  logoPickerChoices,
  parseLogoLibraryAnswer,
  withDefaultLogo,
  withLogo,
} from "@/app/quotation/quoteLogo";
import { BUILTIN_LOGO_ID, BUILTIN_LOGO_NAME, BUILTIN_LOGO_URL, type QuotationLogoChoice, type QuotationLogoLibraryAnswer } from "@/app/lib/quotationLogo";
import type { QuoteState } from "@/app/quotation/quoteTypes";

const CLD = "https://res.cloudinary.com/demo/image/upload/v1700000000/samples/mycom/logos";
const LOGO_A = `${CLD}/acme.png`;
const LOGO_B = `${CLD}/beta.jpg`;
const SIGNATURE = "https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/signatures/aaa111.png";

const quote = (over: Partial<QuoteState> = {}): QuoteState => ({
  id: "q1",
  docNo: "QT071226-22",
  docDate: "2026-12-07",
  validDays: 30,
  sellerName: "คุณวิชัย ยอดขาย",
  sellerPhone: "",
  sellerEmail: "",
  companyPhone: "",
  companyEmail: "",
  companyTaxId: "",
  customerContact: "คุณสมใจ",
  customerCompany: "",
  customerAddress: "",
  customerPhone: "",
  customerEmail: "",
  items: [],
  discount: 0,
  discountType: "amount",
  vatEnabled: true,
  conditions: [],
  note: "",
  ...over,
});

const builtin = (name = BUILTIN_LOGO_NAME): QuotationLogoChoice => ({ id: BUILTIN_LOGO_ID, url: BUILTIN_LOGO_URL, name, builtin: true });
const uploaded = (id: string, url: string, name = `โลโก้ ${id}`): QuotationLogoChoice => ({ id, url, name, builtin: false });
const answer = (logos: QuotationLogoChoice[], defaultId = BUILTIN_LOGO_ID): QuotationLogoLibraryAnswer => ({ logos, defaultId });

describe("QUOTATION_LOGOS_URL", () => {
  it("is the library route the settings page uses", () => {
    expect(QUOTATION_LOGOS_URL).toBe("/api/settings/quotation-logos");
  });
});

describe("withLogo — the quotation's own logo", () => {
  it("sets the key to an address of an uploaded logo", () => {
    const next = withLogo(quote(), LOGO_A);
    expect(next.logoUrl).toBe(LOGO_A);
    expect(Object.keys(next)).toContain("logoUrl");
  });

  it("changes it to another uploaded logo", () => {
    expect(withLogo(quote({ logoUrl: LOGO_A }), LOGO_B).logoUrl).toBe(LOGO_B);
  });

  it("hands back the very SAME object when it already holds that address (the dirty check never moves for nothing)", () => {
    const q = quote({ logoUrl: LOGO_A });
    expect(withLogo(q, LOGO_A)).toBe(q);
  });

  it("hands back the very SAME object when there is no key and none is asked for", () => {
    const q = quote();
    expect(withLogo(q, undefined)).toBe(q);
  });

  it("undefined REMOVES the key — it is not left behind as undefined", () => {
    const next = withLogo(quote({ logoUrl: LOGO_A }), undefined);
    expect("logoUrl" in next).toBe(false);
    expect(Object.keys(next)).not.toContain("logoUrl");
    expect(JSON.stringify(next)).not.toContain("logoUrl");
  });

  it("…and gives back the document it was before the logo was set, byte for byte (a pick and an undo change nothing)", () => {
    const before = quote();
    const after = withLogo(withLogo(before, LOGO_A), undefined);
    expect(JSON.stringify(after)).toBe(JSON.stringify(before));
  });

  it("does not touch the object it was given", () => {
    const q = quote({ logoUrl: LOGO_A });
    withLogo(q, undefined);
    expect(q.logoUrl).toBe(LOGO_A);
    const r = quote();
    withLogo(r, LOGO_A);
    expect("logoUrl" in r).toBe(false);
  });

  it.each([
    ["a signature address", SIGNATURE],
    ["the built-in logo's path", BUILTIN_LOGO_URL],
    ["another site's picture", "https://example.com/samples/mycom/logos/acme.png"],
    ["an address with a query string", `${LOGO_A}?x=1`],
    ["an empty string", ""],
  ])("%s is not a logo: the key is removed, never written", (_what, url) => {
    expect("logoUrl" in withLogo(quote(), url)).toBe(false);
    expect("logoUrl" in withLogo(quote({ logoUrl: LOGO_A }), url)).toBe(false);
  });

  it.each([
    ["null", null],
    ["a number", 5],
    ["an object", { url: LOGO_A }],
    ["true", true],
  ])("%s is not text: the key is removed, never written", (_what, value) => {
    expect("logoUrl" in withLogo(quote(), value as unknown as string)).toBe(false);
    expect("logoUrl" in withLogo(quote({ logoUrl: LOGO_A }), value as unknown as string)).toBe(false);
  });

  it("an unusable value on a document that has none is the same object (nothing to remove)", () => {
    const q = quote();
    expect(withLogo(q, SIGNATURE)).toBe(q);
  });
});

describe("parseLogoLibraryAnswer — the browser's tolerant reader", () => {
  it("reads a good answer as it is: the built-in first, the uploaded logos in order, the default", () => {
    const body = { logos: [builtin(), uploaded("a", LOGO_A), uploaded("b", LOGO_B)], defaultId: "b" };
    expect(parseLogoLibraryAnswer(body)).toEqual({ logos: [builtin(), uploaded("a", LOGO_A), uploaded("b", LOGO_B)], defaultId: "b" });
  });

  it.each([
    ["null", null],
    ["undefined", undefined],
    ["a string", "x"],
    ["a number", 3],
    ["an array", []],
    ["an empty object", {}],
    ["logos that is not a list", { logos: "x", defaultId: "builtin" }],
    ["logos that is an object", { logos: {}, defaultId: "builtin" }],
    ["no defaultId", { logos: [builtin()] }],
    ["a defaultId that is not text", { logos: [builtin()], defaultId: 5 }],
    ["a defaultId that is null", { logos: [builtin()], defaultId: null }],
  ])("%s → null", (_what, body) => {
    expect(parseLogoLibraryAnswer(body)).toBeNull();
  });

  it("an empty list is a good answer: just the built-in (added), the default the built-in", () => {
    expect(parseLogoLibraryAnswer({ logos: [], defaultId: "builtin" })).toEqual({ logos: [builtin()], defaultId: "builtin" });
  });

  it("the built-in entry is ADDED, first, when the answer lacks it", () => {
    const got = parseLogoLibraryAnswer({ logos: [uploaded("a", LOGO_A)], defaultId: "a" })!;
    expect(got.logos.map((l) => l.id)).toEqual([BUILTIN_LOGO_ID, "a"]);
    expect(got.logos[0]).toEqual(builtin());
    expect(got.defaultId).toBe("a");
  });

  it("the built-in entry is moved to the FIRST place when the answer has it elsewhere", () => {
    const got = parseLogoLibraryAnswer({ logos: [uploaded("a", LOGO_A), builtin(), uploaded("b", LOGO_B)], defaultId: "builtin" })!;
    expect(got.logos.map((l) => l.id)).toEqual([BUILTIN_LOGO_ID, "a", "b"]);
  });

  it("keeps the built-in entry's own name", () => {
    const got = parseLogoLibraryAnswer({ logos: [builtin("โลโก้เดิมของบริษัท")], defaultId: "builtin" })!;
    expect(got.logos[0].name).toBe("โลโก้เดิมของบริษัท");
  });

  it("an uploaded entry whose address is not one of our logo addresses is DROPPED (a foreign picture, a signature, a query string)", () => {
    const body = {
      logos: [
        builtin(),
        uploaded("ok", LOGO_A),
        uploaded("foreign", "https://example.com/logo.png"),
        uploaded("sig", SIGNATURE),
        uploaded("query", `${LOGO_B}?x=1`),
        uploaded("path", BUILTIN_LOGO_URL),
      ],
      defaultId: "builtin",
    };
    expect(parseLogoLibraryAnswer(body)!.logos.map((l) => l.id)).toEqual([BUILTIN_LOGO_ID, "ok"]);
  });

  it("an entry with an id, url or name that is not text, or a `builtin` that is not true / false, is dropped", () => {
    const body = {
      logos: [
        builtin(),
        { id: 1, url: LOGO_A, name: "x", builtin: false },
        { id: "u", url: 5, name: "x", builtin: false },
        { id: "n", url: LOGO_B, name: null, builtin: false },
        { id: "b", url: LOGO_B, name: "x", builtin: "no" },
        { id: "m", url: LOGO_B, name: "x" },
        null,
        "text",
        7,
        [],
        uploaded("good", LOGO_A),
      ],
      defaultId: "builtin",
    };
    expect(parseLogoLibraryAnswer(body)!.logos.map((l) => l.id)).toEqual([BUILTIN_LOGO_ID, "good"]);
  });

  it("an entry that says it is the built-in but is not (another id or another address) is dropped, and the real built-in stands", () => {
    const body = {
      logos: [
        { id: "other", url: BUILTIN_LOGO_URL, name: "x", builtin: true },
        { id: BUILTIN_LOGO_ID, url: LOGO_A, name: "x", builtin: true },
        uploaded("a", LOGO_A),
      ],
      defaultId: "builtin",
    };
    const got = parseLogoLibraryAnswer(body)!;
    expect(got.logos).toEqual([builtin(), uploaded("a", LOGO_A)]);
  });

  it("an UPLOADED entry that borrows the id \"builtin\" is dropped", () => {
    const got = parseLogoLibraryAnswer({ logos: [builtin(), uploaded(BUILTIN_LOGO_ID, LOGO_A)], defaultId: "builtin" })!;
    expect(got.logos).toEqual([builtin()]);
  });

  it("an entry that repeats an id or an address already kept is dropped (the first wins)", () => {
    const body = {
      logos: [builtin(), uploaded("a", LOGO_A, "first"), uploaded("a", LOGO_B, "same id"), uploaded("c", LOGO_A, "same address"), uploaded("d", LOGO_B, "kept")],
      defaultId: "builtin",
    };
    const got = parseLogoLibraryAnswer(body)!;
    expect(got.logos.map((l) => [l.id, l.name])).toEqual([[BUILTIN_LOGO_ID, BUILTIN_LOGO_NAME], ["a", "first"], ["d", "kept"]]);
  });

  it("defaultId falls back to \"builtin\" when it names no kept entry (dropped, unknown, empty)", () => {
    const logos = [builtin(), uploaded("a", LOGO_A), uploaded("bad", "https://example.com/x.png")];
    expect(parseLogoLibraryAnswer({ logos, defaultId: "bad" })!.defaultId).toBe("builtin");
    expect(parseLogoLibraryAnswer({ logos, defaultId: "nobody" })!.defaultId).toBe("builtin");
    expect(parseLogoLibraryAnswer({ logos, defaultId: "" })!.defaultId).toBe("builtin");
    expect(parseLogoLibraryAnswer({ logos, defaultId: "a" })!.defaultId).toBe("a");
  });

  it("extra keys on the answer and on its entries are ignored (an entry comes back as exactly four keys)", () => {
    const got = parseLogoLibraryAnswer({ logos: [builtin(), { ...uploaded("a", LOGO_A), createdAt: "2026-12-16", extra: 1 }], defaultId: "a", more: true })!;
    expect(got).toEqual({ logos: [builtin(), uploaded("a", LOGO_A)], defaultId: "a" });
    expect(Object.keys(got.logos[1]).sort()).toEqual(["builtin", "id", "name", "url"]);
  });

  it("does not change what it was given", () => {
    const body = { logos: [uploaded("a", LOGO_A)], defaultId: "a" };
    const copy = JSON.parse(JSON.stringify(body));
    parseLogoLibraryAnswer(body);
    expect(body).toEqual(copy);
  });
});

describe("defaultLogoOf — what a NEW quotation snapshots", () => {
  it("the default's address when it is an uploaded logo", () => {
    expect(defaultLogoOf(answer([builtin(), uploaded("a", LOGO_A), uploaded("b", LOGO_B)], "b"))).toBe(LOGO_B);
  });

  it("undefined when the default is the built-in (a quotation stores nothing for it)", () => {
    expect(defaultLogoOf(answer([builtin(), uploaded("a", LOGO_A)], "builtin"))).toBeUndefined();
  });

  it("undefined when the default names no entry", () => {
    expect(defaultLogoOf(answer([builtin(), uploaded("a", LOGO_A)], "gone"))).toBeUndefined();
  });

  it("undefined when the default's address is not one of our logo addresses (never snapshots something that cannot print)", () => {
    expect(defaultLogoOf(answer([builtin(), uploaded("a", "https://example.com/x.png")], "a"))).toBeUndefined();
  });
});

describe("withDefaultLogo", () => {
  it("gives the quotation the default uploaded logo", () => {
    expect(withDefaultLogo(quote(), answer([builtin(), uploaded("a", LOGO_A)], "a")).logoUrl).toBe(LOGO_A);
  });

  it("follows the default when it changes: another logo, then the built-in (the key goes)", () => {
    const lib = [builtin(), uploaded("a", LOGO_A), uploaded("b", LOGO_B)];
    const first = withDefaultLogo(quote(), answer(lib, "a"));
    const second = withDefaultLogo(first, answer(lib, "b"));
    expect(second.logoUrl).toBe(LOGO_B);
    const third = withDefaultLogo(second, answer(lib, "builtin"));
    expect("logoUrl" in third).toBe(false);
  });

  it("is the SAME object when the quotation already has it, and when the default is the built-in and there is no key", () => {
    const q = quote({ logoUrl: LOGO_A });
    expect(withDefaultLogo(q, answer([builtin(), uploaded("a", LOGO_A)], "a"))).toBe(q);
    const plain = quote();
    expect(withDefaultLogo(plain, answer([builtin()], "builtin"))).toBe(plain);
  });
});

describe("logoPickerChoices — the picker in section 1", () => {
  it("with no answer (not loaded, or it failed): just the built-in, selected", () => {
    expect(logoPickerChoices(null, undefined)).toEqual({ choices: [builtin()], selectedId: BUILTIN_LOGO_ID });
  });

  it("lists the answer's entries in its order; no own logo → the built-in is selected", () => {
    const lib = answer([builtin(), uploaded("a", LOGO_A), uploaded("b", LOGO_B)], "a");
    const got = logoPickerChoices(lib, undefined);
    expect(got.choices.map((c) => c.id)).toEqual([BUILTIN_LOGO_ID, "a", "b"]);
    expect(got.selectedId).toBe(BUILTIN_LOGO_ID);
  });

  it("the entry whose address is the quotation's own logo is the selected one", () => {
    const lib = answer([builtin(), uploaded("a", LOGO_A), uploaded("b", LOGO_B)], "a");
    expect(logoPickerChoices(lib, LOGO_B).selectedId).toBe("b");
    expect(logoPickerChoices(lib, LOGO_A).selectedId).toBe("a");
    expect(logoPickerChoices(lib, LOGO_B).choices).toHaveLength(3);
  });

  it("a logo that is no longer in the library gets an extra entry at the END, selected, so the quotation's own logo is never lost from view", () => {
    const lib = answer([builtin(), uploaded("a", LOGO_A)], "a");
    const got = logoPickerChoices(lib, LOGO_B);
    expect(got.choices).toHaveLength(3);
    expect(got.choices[2]).toEqual({ id: "current", url: LOGO_B, name: "โลโก้ที่ใช้อยู่ (ลบออกจากคลังแล้ว)", builtin: false });
    expect(got.selectedId).toBe("current");
    expect(got.choices.slice(0, 2)).toEqual(lib.logos);
  });

  it("…also when there is no answer at all (the library did not load): the built-in and the quotation's own logo", () => {
    const got = logoPickerChoices(null, LOGO_A);
    expect(got.choices.map((c) => c.id)).toEqual([BUILTIN_LOGO_ID, "current"]);
    expect(got.selectedId).toBe("current");
  });

  it("a stored value that is not one of our logo addresses reads as 'no own logo' — the paper prints the built-in for it, so the picker selects it", () => {
    const lib = answer([builtin(), uploaded("a", LOGO_A)], "a");
    for (const odd of [SIGNATURE, BUILTIN_LOGO_URL, "https://example.com/x.png", "", 5, null] as unknown[]) {
      const got = logoPickerChoices(lib, odd as string);
      expect(got.choices, String(odd)).toHaveLength(2);
      expect(got.selectedId, String(odd)).toBe(BUILTIN_LOGO_ID);
    }
  });

  it("does not change the answer it was given", () => {
    const lib = answer([builtin(), uploaded("a", LOGO_A)], "a");
    const copy = JSON.parse(JSON.stringify(lib));
    logoPickerChoices(lib, LOGO_B);
    expect(lib).toEqual(copy);
  });
});
