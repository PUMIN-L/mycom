// @vitest-environment node
/**
 * Thai letters on EVERY page of the site are drawn in CS ChatThai — the font
 * of the accounting papers (owner, 2026-12-16). English letters and digits are
 * not touched: they keep what they were drawn in before.
 *
 * How it is built, and what these pin:
 *  - a family of its own, "CS ChatThai Site", NOT "CS ChatThai". A paper page
 *    also carries the papers' full-range "CS ChatThai" rule; if the site used
 *    the same name, that rule would pull the page's English text and digits
 *    into CS ChatThai as well. The site's rules carry `unicode-range` for the
 *    Thai block only, so a Thai character is drawn by it and every other
 *    character falls through to the next family in the stack.
 *  - the SAME two files as the papers (same URLs), so the browser downloads and
 *    caches one copy of each for both uses.
 *  - the face is FIRST in every site stack: body, h1–h6, the three Tailwind
 *    font utilities, the maintenance overlay.
 *  - the rest of each stack must NOT be a var(--font-sans / --font-serif /
 *    --font-thai): in globals.css those three are `:root { --font-x: var(--font-x) }`
 *    — a cycle, so the next/font variables are invalid on <html>, and ONE
 *    invalid var() in a font-family declaration voids the WHOLE declaration (the
 *    Thai face with it). Headless Chrome on the live CSS (2026-12-16): body,
 *    h1 and the three utilities all computed to the system stack, never to
 *    Inter / Cormorant / IBM Plex. The Latin part is therefore that system
 *    stack, kept in one variable.
 *  - `size-adjust: 135%` on both Site rules (CS ChatThai's Thai is ~1.37x smaller
 *    than the system Thai fonts at the same font-size); the papers' own face has none.
 *  - the Regular file is preloaded from the root layout; Bold is not.
 *  - the papers' own @font-face stays exactly as it was (full range).
 */
import { describe, it, expect } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";
import { PAPER_FONT_FACE_CSS } from "@/app/accounting/billing-notes/billingPaperStyle";

const root = path.resolve(__dirname, "../..");
const read = (rel: string) => fs.readFileSync(path.join(root, rel), "utf8");

const css = read("app/globals.css");
const layout = read("app/layout.tsx");
const overlay = read("app/components/MaintenanceOverlay.tsx");
const credits = read("public/fonts/cs-chatthai/CREDITS.txt");

const FACE = "CS ChatThai Site";
const REGULAR = "/fonts/cs-chatthai/CSChatThai.ttf";
const BOLD = "/fonts/cs-chatthai/CSChatThai-Bold.ttf";

/** Each @font-face of a stylesheet as { family, weight, url, range, display }. */
function faces(sheet: string) {
  return Array.from(sheet.matchAll(/@font-face\s*\{([^}]*)\}/g)).map(([, body]) => ({
    family: /font-family:\s*"([^"]+)"/.exec(body)?.[1],
    weight: /font-weight:\s*(\d+)/.exec(body)?.[1],
    url: /url\("([^"]+)"\)/.exec(body)?.[1],
    format: /format\("([^"]+)"\)/.exec(body)?.[1],
    range: /unicode-range:\s*([^;]+);/.exec(body)?.[1]?.trim(),
    display: /font-display:\s*([a-z]+)/.exec(body)?.[1],
    sizeAdjust: /size-adjust:\s*([^;]+);/.exec(body)?.[1]?.trim(),
  }));
}

/** The text between the braces of the first rule whose selector is exactly `selector` (outside @font-face). */
function ruleBody(sheet: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/,\s*/g, ",\\s*");
  const m = new RegExp(`(?:^|\\n)${escaped}\\s*\\{([^}]*)\\}`).exec(sheet);
  if (!m) throw new Error(`no rule for ${selector}`);
  return m[1];
}

/** The font-family declaration inside a block of declarations. */
const fontFamilyIn = (block: string) => /font-family:\s*([^;]+);/.exec(block)?.[1].trim();

/** The text between the braces of the @theme inline block. */
const theme = /@theme inline\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
const themeVar = (name: string) => new RegExp(`${name}:\\s*([^;]+);`).exec(theme)?.[1].trim();

const STARTS_WITH_FACE = new RegExp(`^"${FACE}",\\s*\\S`);

describe("site-wide Thai face — the @font-face rules in app/globals.css", () => {
  it("two rules under a family of their own (regular 400, bold 700), never the papers' name", () => {
    expect(faces(css).map(({ family, weight, url }) => ({ family, weight, url }))).toEqual([
      { family: FACE, weight: "400", url: REGULAR },
      { family: FACE, weight: "700", url: BOLD },
    ]);
    // "CS ChatThai" alone is the papers' full-range family: the site must not declare, or use, it.
    expect(css).not.toMatch(/font-family:\s*"CS ChatThai"/);
    expect(css).not.toMatch(/"CS ChatThai"\s*,/);
  });

  it("serves the same two files as the papers, so one copy of each is downloaded and cached for both", () => {
    const paperUrls = faces(PAPER_FONT_FACE_CSS).map((f) => f.url);
    expect(paperUrls).toEqual([REGULAR, BOLD]);
    expect(faces(css).map((f) => f.url)).toEqual(paperUrls);
    expect(faces(css).map((f) => f.format)).toEqual(["truetype", "truetype"]);
  });

  it("covers the Thai block (U+0E00–0E7F, which holds ฿) only, so English letters and digits fall through to the next family", () => {
    expect(faces(css).map((f) => f.range)).toEqual(["U+0E00-0E7F", "U+0E00-0E7F"]);
  });

  it("is shown at once and swapped in when the file arrives (font-display: swap)", () => {
    expect(faces(css).map((f) => f.display)).toEqual(["swap", "swap"]);
  });

  // CS ChatThai draws Thai about 1.37x smaller than the system Thai fonts (Leelawadee UI, Tahoma) at the same font-size:
  // measured in headless Chrome, the same Thai string was 276.75 px wide in the system font and 201.05 px in CS ChatThai.
  // size-adjust scales the face's glyphs AND advances; 135% makes Thai match its old size and the Latin beside it. Line
  // heights do not move (the site's line-height is a number, 1.5 from Tailwind's preflight), so no metric overrides.
  it("both rules scale the face up with size-adjust: 135%, so Thai is as large as it was in the system font", () => {
    expect(faces(css).map((f) => f.sizeAdjust)).toEqual(["135%", "135%"]);
  });

  it("leaves the papers' own rules as they were: the same family name, the full character range, no size-adjust (printed documents must not change)", () => {
    expect(faces(PAPER_FONT_FACE_CSS)).toEqual([
      expect.objectContaining({ family: "CS ChatThai", weight: "400", range: undefined, sizeAdjust: undefined }),
      expect.objectContaining({ family: "CS ChatThai", weight: "700", range: undefined, sizeAdjust: undefined }),
    ]);
    expect(PAPER_FONT_FACE_CSS).not.toMatch(/size-adjust/);
  });

  it("both font files are in the project", () => {
    for (const url of [REGULAR, BOLD]) {
      expect(fs.statSync(path.join(root, "public", url)).size).toBeGreaterThan(10_000);
    }
  });
});

describe("site-wide Thai face — first in every site font stack", () => {
  it("body", () => {
    expect(fontFamilyIn(ruleBody(css, "body"))).toMatch(STARTS_WITH_FACE);
  });

  it("h1–h6", () => {
    expect(fontFamilyIn(ruleBody(css, "h1, h2, h3, h4, h5, h6"))).toMatch(STARTS_WITH_FACE);
  });

  it.each(["--font-sans", "--font-serif", "--font-thai"])("the Tailwind font utility behind %s (@theme inline)", (name) => {
    expect(themeVar(name)).toMatch(STARTS_WITH_FACE);
  });

  it("the maintenance overlay's inline style", () => {
    const style = /fontFamily:\s*(["'`])([^]*?)\1/.exec(overlay)?.[2];
    expect(style).toBeDefined();
    expect(style!.replace(/\\"/g, '"')).toMatch(STARTS_WITH_FACE);
  });
});

describe("site-wide Thai face — nothing after it may void the declaration", () => {
  // `font-family: "CS ChatThai Site", var(--font-sans), …` computes to NOTHING while --font-sans is invalid (it is: the
  // :root self-reference in globals.css), and the page then inherits instead — the Thai face would never apply.
  const DEAD = /var\(\s*--font-(sans|serif|thai)\b[^)]*\)/;

  it("body, h1–h6 and the three utilities name no next/font variable", () => {
    for (const decl of [
      fontFamilyIn(ruleBody(css, "body")),
      fontFamilyIn(ruleBody(css, "h1, h2, h3, h4, h5, h6")),
      themeVar("--font-sans"),
      themeVar("--font-serif"),
      themeVar("--font-thai"),
    ]) {
      expect(decl).toBeDefined();
      expect(decl).not.toMatch(DEAD);
    }
  });

  it("the maintenance overlay names none either", () => {
    const style = /fontFamily:\s*(["'`])([^]*?)\1/.exec(overlay)?.[2] ?? "";
    expect(style).not.toMatch(DEAD);
  });

  it("the Latin part is ONE variable on :root — the system stack the pages are really drawn in today, so English does not change", () => {
    const root_ = /(?:^|\n):root\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
    const stack = /--font-latin-stack:\s*([^;]+);/.exec(root_)?.[1].trim();
    expect(stack).toBe(
      '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", "Noto Sans", Arial, sans-serif, ' +
        '"Apple Color Emoji", "Segoe UI Emoji", "Segoe UI Symbol", "Noto Color Emoji"',
    );
    // Every stack that names the face continues into it.
    for (const decl of [fontFamilyIn(ruleBody(css, "body")), themeVar("--font-sans"), themeVar("--font-serif"), themeVar("--font-thai")]) {
      expect(decl).toBe(`"${FACE}", var(--font-latin-stack)`);
    }
    expect(overlay).toContain("var(--font-latin-stack)");
  });
});

describe("site-wide Thai face — preloaded from the root layout", () => {
  it("the Regular file, as a font, with the CORS mode a font request uses", () => {
    expect(layout).toMatch(/import\s*\{\s*preload\s*\}\s*from\s*"react-dom"/);
    expect(layout).toMatch(
      /preload\(\s*"\/fonts\/cs-chatthai\/CSChatThai\.ttf",\s*\{\s*as:\s*"font",\s*type:\s*"font\/ttf",\s*crossOrigin:\s*"anonymous",?\s*\}\s*\)/,
    );
  });

  it("not the Bold file — it is fetched only by the pages that show bold Thai", () => {
    expect(layout).not.toContain("CSChatThai-Bold");
  });
});

describe("site-wide Thai face — the credit", () => {
  it("CREDITS.txt names the site-wide use (app/globals.css, Thai letters only) as well as the papers", () => {
    expect(credits).toContain("app/globals.css");
    expect(credits).toMatch(/Thai letters/i);
    expect(credits).toContain("billingPaperStyle.ts");
    expect(credits).not.toMatch(/Nowhere else/);
  });
});

describe("site-wide Thai face — the compiled CSS (Tailwind v4 over app/globals.css)", () => {
  // Compiles the real stylesheet with the project's own PostCSS plugin, into an empty source folder (no class scan) with the
  // three font utilities forced in — so what is asserted is what a browser receives, not what the source looks like.
  async function compile() {
    const postcss = (await import("postcss")).default;
    const tailwind = (await import("@tailwindcss/postcss")).default;
    const base = fs.mkdtempSync(path.join(os.tmpdir(), "site-thai-font-"));
    try {
      const input = `${css}\n@source inline("font-sans font-serif font-thai");\n`;
      const result = await postcss([tailwind({ base })]).process(input, { from: path.join(root, "app/globals.css") });
      return { css: result.css, root: postcss.parse(result.css) };
    } finally {
      fs.rmSync(base, { recursive: true, force: true });
    }
  }

  /** The last font-family a rule with exactly this selector declares, at any depth (outside @font-face). */
  function compiledFontFamily(parsed: Awaited<ReturnType<typeof compile>>["root"], selector: string): string | undefined {
    let found: string | undefined;
    parsed.walkRules(selector, (rule) => {
      rule.walkDecls("font-family", (decl) => {
        found = decl.value;
      });
    });
    return found;
  }

  it("body, h1–h6 and the three utilities all compile to a stack that starts with the Thai face", async () => {
    const { root: parsed } = await compile();
    for (const selector of ["body", "h1, h2, h3, h4, h5, h6", ".font-sans", ".font-serif", ".font-thai"]) {
      const value = compiledFontFamily(parsed, selector);
      expect(value, selector).toBeDefined();
      expect(value, selector).toMatch(STARTS_WITH_FACE);
      expect(value, selector).not.toMatch(/var\(\s*--font-(sans|serif|thai)\b/);
    }
  });

  it("the two @font-face rules and the Latin stack variable reach the compiled sheet", async () => {
    const { css: compiled } = await compile();
    expect(faces(compiled).filter((f) => f.family === FACE)).toHaveLength(2);
    expect(compiled).toMatch(/--font-latin-stack:\s*-apple-system/);
  });

  it("both compiled @font-face rules of the Site face carry size-adjust: 135%, and no compiled rule of any other family does", async () => {
    const { css: compiled } = await compile();
    const all = faces(compiled);
    expect(all.filter((f) => f.family === FACE).map((f) => f.sizeAdjust)).toEqual(["135%", "135%"]);
    expect(all.filter((f) => f.family !== FACE && f.sizeAdjust !== undefined)).toEqual([]);
  });
});
