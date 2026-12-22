// @vitest-environment node
/**
 * globals.css, two things for the content pages:
 *
 *  1. Headings (and links) in the blocks of a content page. The text came from a
 *     supplier's site, so its headings are <h2>/<h3>, but `.rich-text h1…h6` only gives them
 *     `margin: 0` and Tailwind's preflight makes every heading the size and weight
 *     of the body — "Advantages" read as a plain line. `.content-body` (on the text
 *     of `text` / `text-image` blocks only, next to `rich-text`) styles them.
 *
 *  2. The editor's labels in Thai. Quill's snow theme writes its picker labels and
 *     its link tooltip with CSS `content:` ("Normal", "Heading 2", "Enter link:"…),
 *     and its stylesheet is imported UNLAYERED, so a rule inside an @layer loses to
 *     it whatever its specificity: the Thai ones must be outside every layer.
 */
import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";

interface Rule {
  /** The selector list as written, whitespace collapsed. */
  selector: string;
  body: string;
  /** The at-rules around it, outermost first: ["@layer components", "@media (min-width: 640px)"]. */
  at: string[];
}

const raw = fs.readFileSync(path.resolve(__dirname, "../../app/globals.css"), "utf8");
// Comments first: a comment that names a selector must not count as the rule.
const css = raw.replace(/\/\*[\s\S]*?\*\//g, "");

function closeOf(src: string, open: number): number {
  let depth = 0;
  for (let i = open; i < src.length; i += 1) {
    if (src[i] === "{") depth += 1;
    else if (src[i] === "}") {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  throw new Error("unbalanced braces in globals.css");
}

function parse(src: string, at: string[] = []): Rule[] {
  const rules: Rule[] = [];
  let i = 0;
  let prelude = "";
  while (i < src.length) {
    const ch = src[i];
    if (ch === ";") {
      prelude = "";
      i += 1;
    } else if (ch === "{") {
      const end = closeOf(src, i);
      const inner = src.slice(i + 1, end);
      const head = prelude.replace(/\s+/g, " ").trim();
      if (inner.includes("{")) rules.push(...parse(inner, [...at, head]));
      else rules.push({ selector: head, body: inner, at });
      prelude = "";
      i = end + 1;
    } else {
      prelude += ch;
      i += 1;
    }
  }
  return rules;
}

const rules = parse(css);
const quote = (s: string) => s.replace(/'/g, '"');
const selectorsOf = (r: Rule) => r.selector.split(",").map((s) => quote(s.replace(/\s+/g, " ").trim()));
const inLayer = (r: Rule) => r.at.some((a) => a.startsWith("@layer"));
const inMedia = (r: Rule) => r.at.some((a) => a.startsWith("@media"));

/** The rules that have `selector` in their selector list (exact, after tidying). */
const rulesFor = (selector: string) => rules.filter((r) => selectorsOf(r).includes(selector));
/** The value of a declaration, from the rules for `selector` that are not inside a media query. */
function declared(selector: string, property: string): string {
  for (const r of rulesFor(selector).filter((x) => !inMedia(x))) {
    const m = new RegExp(`(?:^|[;\\s])${property}\\s*:\\s*([^;]+)`, "i").exec(r.body);
    if (m) return m[1].trim();
  }
  throw new Error(`${selector} does not declare ${property}`);
}
/** Same, from the rules for `selector` that sit in a min-width media query. */
function declaredInMedia(selector: string, property: string): string {
  for (const r of rulesFor(selector).filter(inMedia)) {
    const m = new RegExp(`(?:^|[;\\s])${property}\\s*:\\s*([^;]+)`, "i").exec(r.body);
    if (m) return m[1].trim();
  }
  throw new Error(`${selector} does not declare ${property} in a media query`);
}
const rem = (value: string) => {
  const m = /^([\d.]+)(rem|px)$/.exec(value);
  if (!m) throw new Error(`not a rem / px length: ${value}`);
  return m[2] === "rem" ? Number(m[1]) : Number(m[1]) / 16;
};

describe("headings in a content block (.content-body)", () => {
  it("h1 and h2 are about 1.5rem, bold, dark, with room above and a little below", () => {
    for (const h of ["h1", "h2"]) {
      const sel = `.content-body ${h}`;
      expect(rem(declaredInMedia(sel, "font-size"))).toBeCloseTo(1.5, 1);
      expect(declared(sel, "font-weight")).toMatch(/^(700|bold)$/);
      expect(declared(sel, "color")).toBe("#111827");
      expect(Number(declared(sel, "line-height"))).toBeCloseTo(1.35, 2);
      // top ~1.1em, bottom ~0.35em
      expect(declared(sel, "margin")).toMatch(/^1\.1em 0 0?\.35em$/);
    }
  });

  it("h1 and h2 are a little smaller below 640px", () => {
    const small = rem(declared(".content-body h2", "font-size"));
    const big = rem(declaredInMedia(".content-body h2", "font-size"));
    expect(small).toBeLessThan(big);
    expect(small).toBeGreaterThanOrEqual(1.25);
    expect(small).toBeLessThan(1.5);
    expect(rules.some((r) => inMedia(r) && r.at.some((a) => /min-width:\s*640px/.test(a)))).toBe(true);
  });

  it("h3 is about 1.25rem and bold; h4 about 1.125rem and semibold", () => {
    expect(rem(declared(".content-body h3", "font-size"))).toBeCloseTo(1.25, 2);
    expect(declared(".content-body h3", "font-weight")).toMatch(/^(700|bold)$/);
    expect(declared(".content-body h3", "margin")).toMatch(/^1em 0 0?\.3em$/);
    expect(declared(".content-body h3", "color")).toBe("#111827");
    expect(rem(declared(".content-body h4", "font-size"))).toBeCloseTo(1.125, 3);
    expect(declared(".content-body h4", "font-weight")).toBe("600");
    expect(declared(".content-body h4", "color")).toBe("#111827");
  });

  it("h5 and h6 are not left looking like body text either", () => {
    for (const h of ["h5", "h6"]) {
      expect(declared(`.content-body ${h}`, "font-weight")).toBe("600");
    }
  });

  it("a heading that is the first child has no top margin", () => {
    const firstChild = rules.filter((r) =>
      selectorsOf(r).some((s) => s.startsWith(".content-body") && s.includes(":first-child") && /\bh[1-6]\b/.test(s))
    );
    expect(firstChild.length).toBeGreaterThan(0);
    for (const r of firstChild) expect(r.body).toMatch(/margin-top:\s*0\b/);
    // …for every heading level that has a margin
    const covered = new Set(firstChild.flatMap((r) => selectorsOf(r).flatMap((s) => s.match(/\bh[1-6]\b/g) ?? [])));
    for (const h of ["h1", "h2", "h3", "h4"]) expect(covered.has(h), h).toBe(true);
  });

  it("links are the accent colour, underlined, and show a focus ring", () => {
    expect(declared(".content-body a", "color")).toBe("var(--accent)");
    expect(declared(".content-body a", "text-decoration")).toMatch(/underline/);
    const focus = rulesFor(".content-body a:focus-visible");
    expect(focus.length).toBe(1);
    expect(focus[0].body).toMatch(/outline:\s*[^;]*\S/);
    expect(focus[0].body).not.toMatch(/outline:\s*(none|0)\b/);
    // the accent exists in the site's variables
    expect(css).toMatch(/--accent:\s*var\(--brand-orange-text\)/);
  });

  it("every rule is scoped to .content-body: nothing else on the site changes", () => {
    const mine = rules.filter((r) => r.selector.includes("content-body"));
    expect(mine.length).toBeGreaterThan(8);
    for (const r of mine) {
      for (const s of selectorsOf(r)) expect(s.startsWith(".content-body"), s).toBe(true);
    }
    // `.rich-text` itself is as it was: headings still margin 0, no font rules
    const richHeadings = rules.find((r) => r.at.includes("@layer components") && selectorsOf(r).includes(".rich-text h2"));
    expect(richHeadings?.body.replace(/\s+/g, "")).toBe("margin:0;");
  });

  it("is outside every @layer: `.rich-text h1…{margin:0}` is in @layer components, and an unlayered rule beats a layered one whatever its specificity", () => {
    const mine = rules.filter((r) => r.selector.includes("content-body"));
    for (const r of mine) expect(inLayer(r), r.selector).toBe(false);
  });
});

describe("the editor's labels in Thai (Quill's snow theme)", () => {
  const EDITOR = ".rich-text-editor .ql-snow";
  const picker = (name: "header" | "size", part: "label" | "item", value?: string) =>
    `${EDITOR} .ql-picker.ql-${name} .ql-picker-${part}${value ? `[data-value="${value}"]` : ""}::before`;

  /** The `content` the rules for `selector` give — and that every one of them is outside every layer. */
  function contentFor(selector: string): string {
    const hits = rulesFor(selector);
    expect(hits.length, `no rule for ${selector}`).toBeGreaterThan(0);
    for (const r of hits) expect(inLayer(r), `${selector} is inside ${r.at.join(" ")}`).toBe(false);
    const m = /\bcontent\s*:\s*("[^"]*")/.exec(hits[0].body);
    expect(m, `${selector} has no content`).not.toBeNull();
    return m![1].slice(1, -1);
  }

  it("the heading picker says ข้อความ / หัวข้อ / หัวข้อย่อย, in its label and in its list", () => {
    for (const part of ["label", "item"] as const) {
      expect(contentFor(picker("header", part))).toBe("ข้อความ");
      expect(contentFor(picker("header", part, "2"))).toBe("หัวข้อ");
      expect(contentFor(picker("header", part, "3"))).toBe("หัวข้อย่อย");
    }
  });

  it("the size picker says ปกติ / เล็ก / ใหญ่ / ใหญ่มาก", () => {
    for (const part of ["label", "item"] as const) {
      expect(contentFor(picker("size", part))).toBe("ปกติ");
      expect(contentFor(picker("size", part, "small"))).toBe("เล็ก");
      expect(contentFor(picker("size", part, "large"))).toBe("ใหญ่");
      expect(contentFor(picker("size", part, "huge"))).toBe("ใหญ่มาก");
    }
  });

  it("the link tooltip: ใส่ลิงก์: while a link is typed, ลิงก์: while one is shown", () => {
    expect(contentFor(`${EDITOR} .ql-tooltip.ql-editing::before`)).toBe("ใส่ลิงก์:");
    expect(contentFor(`${EDITOR} .ql-tooltip:not(.ql-editing)::before`)).toBe("ลิงก์:");
  });

  it("the tooltip's actions: แก้ไข, บันทึก while editing, ลบลิงก์", () => {
    expect(contentFor(`${EDITOR} .ql-tooltip a.ql-action::after`)).toBe("แก้ไข");
    expect(contentFor(`${EDITOR} .ql-tooltip.ql-editing a.ql-action::after`)).toBe("บันทึก");
    expect(contentFor(`${EDITOR} .ql-tooltip a.ql-remove::before`)).toBe("ลบลิงก์");
  });

  it("the heading picker is wider than Quill's 98px, so the longest Thai label fits", () => {
    const width = declared(`${EDITOR} .ql-picker.ql-header`, "width");
    expect(rem(width)).toBeGreaterThan(98 / 16);
    expect(rulesFor(`${EDITOR} .ql-picker.ql-header`).every((r) => !inLayer(r))).toBe(true);
  });

  it("every override sits under .rich-text-editor .ql-snow (one class more than Quill's own selector, so it wins by specificity too) and outside every layer", () => {
    const labels = rules.filter((r) => /content\s*:\s*"[^"]*[\u0E00-\u0E7F]/.test(r.body) && r.selector.includes("ql-"));
    expect(labels.length).toBeGreaterThanOrEqual(10);
    for (const r of labels) {
      for (const s of selectorsOf(r)) expect(s.startsWith(`${EDITOR} `), s).toBe(true);
      expect(inLayer(r), r.selector).toBe(false);
    }
  });

  it("the selectors being overridden still exist in the Quill stylesheet the editor imports (a Quill update that renames them would leave English labels)", () => {
    const quill = fs
      .readFileSync(path.resolve(__dirname, "../../node_modules/react-quill-new/dist/quill.snow.css"), "utf8")
      .replace(/\s+/g, "");
    for (const needle of [
      '.ql-snow .ql-picker.ql-header .ql-picker-label[data-value="2"]::before',
      '.ql-snow .ql-picker.ql-header .ql-picker-item[data-value="3"]::before',
      ".ql-snow .ql-picker.ql-size .ql-picker-label[data-value=small]::before",
      ".ql-snow .ql-picker.ql-size .ql-picker-item[data-value=huge]::before",
      ".ql-snow .ql-tooltip::before",
      ".ql-snow .ql-tooltip a.ql-action::after",
      ".ql-snow .ql-tooltip a.ql-remove::before",
      ".ql-snow .ql-tooltip.ql-editing a.ql-action::after",
    ]) {
      expect(quill, needle).toContain(needle.replace(/\s+/g, ""));
    }
  });
});

describe("headings inside the content editors", () => {
  it("are bold in the editor too (preflight made them plain), only where the heading picker is", () => {
    const sel = ".rich-text-editor--content .ql-editor h2";
    expect(declared(sel, "font-weight")).toMatch(/^(700|bold)$/);
    expect(rulesFor(sel).every((r) => !inLayer(r))).toBe(true);
    for (const r of rules.filter((x) => x.selector.includes("rich-text-editor--content"))) {
      for (const s of selectorsOf(r)) expect(s.startsWith(".rich-text-editor--content "), s).toBe(true);
    }
  });
});
