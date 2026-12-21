// @vitest-environment node
/**
 * The public pages' old bronze / gold became the home page's orange (owner,
 * 2026-12-21). Colours only: no size, shape, spacing, wording or layout moved.
 *
 * What this pins:
 *  - no gold hex is left anywhere under app/ (the admin dashboard keeps its own
 *    gold in its title, and is left out on purpose);
 *  - globals.css points --accent at the orange that reads as TEXT on a light
 *    ground, and the unused gold (gradients, premium classes) is gone;
 *  - no class string puts white words on an orange or accent fill: white on
 *    --brand-orange is only 2.98:1, so a filled button has navy words;
 *  - the contrast of every pairing the pages now use is at least 4.5:1, worked
 *    out here from the hex codes in globals.css (so a later change to a colour
 *    cannot quietly drop one under the line);
 *  - the share picture, the web manifest and the last-resort error page, none of
 *    which can read a CSS variable, carry the same colours as the variables.
 */
import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";
import manifest from "@/app/manifest";

const root = path.resolve(__dirname, "../..");
const read = (file: string) => fs.readFileSync(path.join(root, file), "utf8");
const css = read("app/globals.css");

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return walk(full);
    return /\.(tsx?|css)$/.test(entry.name) ? [full] : [];
  });
}
const rel = (file: string) => path.relative(root, file).replace(/\\/g, "/");
const appFiles = walk(path.join(root, "app"));

// ── globals.css variables ───────────────────────────────────────────────────

// The comments out, so a sentence that mentions `--accent:` is not read as the variable.
const rootBlock = /:root\s*\{([\s\S]*?)\n\}/.exec(css)![1].replace(/\/\*[\s\S]*?\*\//g, "");
/** The value written after `--name:` in :root, comments and spaces off. */
function rawVar(name: string): string {
  const m = new RegExp(`(?:^|[\\s;{])--${name}:\\s*([^;]+);`).exec(rootBlock);
  if (!m) throw new Error(`no --${name} in :root`);
  return m[1].trim();
}
/** The hex code a variable ends up as, following var(--other) links. */
function hexVar(name: string): string {
  const value = rawVar(name);
  const link = /^var\(--([\w-]+)\)$/.exec(value);
  if (link) return hexVar(link[1]);
  if (!/^#[0-9a-f]{6}$/i.test(value)) throw new Error(`--${name} is not one hex code: ${value}`);
  return value.toLowerCase();
}

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

describe("globals.css — --accent is the orange that reads as text", () => {
  it("--accent, --accent-light and --bg-secondary point at the brand colours", () => {
    expect(rawVar("accent")).toBe("var(--brand-orange-text)");
    expect(rawVar("accent-light")).toBe("var(--brand-orange-on-navy)");
    expect(rawVar("accent-dark")).toBe("#8f3700");
    expect(rawVar("bg-secondary")).toBe("var(--brand-tint)");
  });

  it("explains that a filled button is orange with navy words, not white", () => {
    const line = css.split("\n").find((l) => l.includes("--accent:"))!;
    expect(line).not.toMatch(/Bronze|Gold/i);
    expect(css).toMatch(/filled button/i);
    expect(css).toContain("2.98:1");
  });

  it("no longer has the gold gradients, the gold border or the unused premium classes", () => {
    for (const gone of [
      "--accent-gradient",
      "--border-color-hover",
      ".premium-glass",
      ".premium-card",
      ".gradient-text",
    ]) {
      expect(css, gone).not.toContain(gone);
    }
  });

  it("the scrollbar's hover still has a colour to take from --accent-dark", () => {
    expect(css).toMatch(/::-webkit-scrollbar-thumb:hover\s*\{[^}]*var\(--accent-dark\)/);
  });
});

describe("no gold is left under app/", () => {
  const GOLD = /#87704d|#a68d6a|#6e5b3f|rgba\(\s*135\s*,\s*112\s*,\s*77|#f9f7f4/i;

  it("finds the files it is meant to check", () => {
    expect(appFiles.length).toBeGreaterThan(100);
    expect(appFiles.map(rel)).toContain("app/globals.css");
  });

  it("no file has a gold hex, except the dashboard's title", () => {
    const offenders = appFiles
      .filter((file) => rel(file) !== "app/dashboard/page.tsx")
      .filter((file) => GOLD.test(fs.readFileSync(file, "utf8")))
      .map(rel);
    expect(offenders).toEqual([]);
  });
});

// ── white words on an orange fill ───────────────────────────────────────────

/** The code with /* … *\/ and // comments taken out (the plain ones, not a URL's //). */
const stripComments = (src: string) =>
  src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\w])\/\/.*$/gm, "$1");

/**
 * Every string in the code. A template literal gives its fixed text, and each
 * ${…} inside it is scanned on its own, so a ternary's two branches are two
 * strings, not one that has both.
 */
function stringsIn(src: string): string[] {
  const out: string[] = [];
  const re = /"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)'|`/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    if (m[0] !== "`") {
      out.push(m[1] ?? m[2]);
      continue;
    }
    let i = re.lastIndex;
    let fixed = "";
    while (i < src.length && src[i] !== "`") {
      if (src[i] === "\\") {
        fixed += src[i + 1] ?? "";
        i += 2;
      } else if (src[i] === "$" && src[i + 1] === "{") {
        let depth = 1;
        let j = i + 2;
        while (j < src.length && depth > 0) {
          if (src[j] === "{") depth++;
          else if (src[j] === "}") depth--;
          j++;
        }
        out.push(...stringsIn(src.slice(i + 2, j - 1)));
        fixed += " ";
        i = j;
      } else {
        fixed += src[i++];
      }
    }
    out.push(fixed);
    re.lastIndex = i + 1;
  }
  return out;
}

const FILLS = ["bg-[var(--accent)]", "bg-[var(--brand-orange)]"];
const fillWithWhiteWords = (s: string) => {
  const tokens = s.split(/\s+/);
  return FILLS.some((f) => tokens.includes(f)) && tokens.includes("text-white");
};

describe("no white words on an orange or accent fill", () => {
  it("the scanner reads comments, plain strings and both branches of a template's ternary", () => {
    const src = [
      "// a bg-[var(--accent)] text-white in a line comment",
      '/* "bg-[var(--accent)] text-white" in a block comment */',
      'const a = "bg-[var(--accent)] text-white";',
      "const b = `x ${on ? \"bg-[var(--brand-orange)] text-[var(--brand-navy)]\" : \"text-white\"} y`;",
      'const c = "https://example.com/a";',
    ].join("\n");
    const strings = stringsIn(stripComments(src));
    expect(strings.filter(fillWithWhiteWords)).toEqual(["bg-[var(--accent)] text-white"]);
    expect(strings).toContain("bg-[var(--brand-orange)] text-[var(--brand-navy)]");
    expect(strings).toContain("https://example.com/a");
  });

  it("sees the home page's own orange buttons, so a finding of none means something", () => {
    const all = appFiles
      .filter((f) => f.endsWith(".tsx"))
      .flatMap((f) => stringsIn(stripComments(fs.readFileSync(f, "utf8"))));
    expect(all.filter((s) => s.split(/\s+/).includes("bg-[var(--brand-orange)]")).length).toBeGreaterThanOrEqual(3);
  });

  it("no class string under app/ has a --accent or --brand-orange ground with text-white", () => {
    const offenders = appFiles
      .filter((f) => f.endsWith(".tsx"))
      .flatMap((f) =>
        stringsIn(stripComments(fs.readFileSync(f, "utf8")))
          .filter(fillWithWhiteWords)
          .map((s) => `${rel(f)}: ${s}`)
      );
    expect(offenders).toEqual([]);
  });
});

// ── contrast, worked out from globals.css ───────────────────────────────────

describe("contrast of the pairings the pages use (at least 4.5:1)", () => {
  const white = () => hexVar("bg-primary");
  it.each([
    ["the accent text on white", () => hexVar("accent"), white],
    ["the accent text on --brand-tint (the contact header band)", () => hexVar("accent"), () => hexVar("brand-tint")],
    ["the accent text on --brand-peach (the round grounds of an icon or a number)", () => hexVar("accent"), () => hexVar("brand-peach")],
    ["the accent's hover (--accent-dark) on white", () => hexVar("accent-dark"), white],
    ["navy words on --brand-orange (a filled button)", () => hexVar("brand-navy"), () => hexVar("brand-orange")],
    ["navy words on --brand-orange-hover (its hover)", () => hexVar("brand-navy"), () => hexVar("brand-orange-hover")],
    ["--brand-orange-on-navy on navy (the menu's hover over the photo, the accent on navy)", () => hexVar("brand-orange-on-navy"), () => hexVar("brand-navy")],
    ["the soft text on white (an English name under a product)", () => hexVar("brand-text-soft"), white],
    ["the soft text on --brand-tint (the caption on the contact header band)", () => hexVar("brand-text-soft"), () => hexVar("brand-tint")],
  ])("%s", (_name, fg, bg) => {
    expect(contrast(fg(), bg())).toBeGreaterThanOrEqual(4.5);
  });

  it("white on --brand-orange is under the line, which is why a filled button has navy words", () => {
    expect(contrast("#ffffff", hexVar("brand-orange"))).toBeLessThan(3);
  });
});

// ── what cannot read a CSS variable ─────────────────────────────────────────

describe("the share picture, the manifest and the last-resort error page", () => {
  const orange = hexVar("brand-orange");
  const navy = hexVar("brand-navy");

  it("the web manifest's theme colour is the brand orange", () => {
    expect(manifest().theme_color).toBe(orange);
    expect(orange).toBe("#ff6300");
  });

  it("the picture LINE and Facebook show is navy and orange, and still says the same words", () => {
    const src = read("app/opengraph-image.tsx");
    expect(src).toContain(`background: "${orange}"`); // the bar
    expect(src).toContain(`color: "${hexVar("brand-orange-on-navy")}"`); // the second line
    expect(src).toContain(`linear-gradient(135deg, ${navy} 0%, ${hexVar("brand-navy-line")} 100%)`);
    expect(src).toContain(`color: "${hexVar("brand-on-navy-soft")}"`); // the third line
    expect(src).toMatch(/--brand-/); // a comment names the variables these copy
    expect(src).not.toMatch(/#1c1917|#2c2620|#d6d3d1/i);
    expect(src).toContain("Testing Instruments &amp; Laboratory Solutions");
    expect(src).toContain("Sales · Repair · Calibration · Lab Construction — Nonthaburi, Thailand");
  });

  it("global-error's button is orange with navy words, written inline (no stylesheet there)", () => {
    const src = read("app/global-error.tsx");
    const button = /<button[\s\S]*?<\/button>/.exec(src)![0];
    expect(button).toContain(`background: "${orange}"`);
    expect(button).toContain(`color: "${navy}"`);
    expect(button).not.toMatch(/"#fff(fff)?"/i);
    expect(src).toMatch(/--brand-orange/); // a short comment names the variables the hex codes copy
  });
});
