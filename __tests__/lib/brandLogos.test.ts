// @vitest-environment node
/**
 * The brand logos of the home page (lib/brandLogos.ts + public/images/brands/).
 *
 * A logo is a trademark: the files are shown as they are. These tests check the
 * table against the files themselves (they exist, are small, and the size the
 * table shows each one at has the file's own proportions), and that no SVG can
 * run anything or fetch anything from outside.
 */
import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";
import sharp from "sharp";
import { BRANDS } from "@/app/lib/brands";
import { BRAND_LOGOS } from "@/app/lib/brandLogos";

const root = path.resolve(__dirname, "../..");
const publicDir = path.join(root, "public");
const brandsDir = path.join(publicDir, "images", "brands");

const rows = Object.entries(BRAND_LOGOS) as [string, { src: string; width: number; height: number }][];

describe("BRAND_LOGOS — the table", () => {
  it("has a row for the brands that have a logo, and only for brands the shop carries", () => {
    expect(rows.length).toBeGreaterThan(0);
    for (const [brand] of rows) {
      expect((BRANDS as readonly string[]).includes(brand), `${brand} is not in BRANDS`).toBe(true);
    }
  });

  it("has exactly the eleven brands whose own site gave a logo (2026-12-21)", () => {
    expect(rows.map(([brand]) => brand).sort()).toEqual(
      ["A&D", "Binder", "CanNeed", "GBPI", "GESTER", "IMADA", "LONROY", "Memmert", "Mitutoyo", "SUMSPRING", "YASUDA"].sort()
    );
  });

  it("has no row for the brands whose logo has not been found (shown as their names)", () => {
    for (const brand of ["OHAUS", "COMETECH", "3NH", "NEXTECH", "MI-TECH", "Shounuo", "Yuanyao"]) {
      expect(brand in BRAND_LOGOS, brand).toBe(false);
    }
  });

  it("points every row at a file under /images/brands/ that exists", () => {
    for (const [brand, logo] of rows) {
      expect(logo.src, brand).toMatch(/^\/images\/brands\/[a-z0-9-]+\.(svg|webp)$/);
      expect(fs.existsSync(path.join(publicDir, logo.src)), `${brand}: ${logo.src}`).toBe(true);
    }
  });

  it("uses a file once: no two brands share one", () => {
    const sources = rows.map(([, logo]) => logo.src);
    expect(new Set(sources).size).toBe(sources.length);
  });

  it("keeps every file small: under 30 KB", () => {
    for (const [brand, logo] of rows) {
      const bytes = fs.statSync(path.join(publicDir, logo.src)).size;
      expect(bytes, `${brand}: ${logo.src}`).toBeLessThan(30 * 1024);
    }
  });

  it("shows every logo at most 44px tall and 164px wide, in whole pixels", () => {
    for (const [brand, logo] of rows) {
      expect(Number.isInteger(logo.width), `${brand} width`).toBe(true);
      expect(Number.isInteger(logo.height), `${brand} height`).toBe(true);
      expect(logo.width, `${brand} width`).toBeGreaterThan(0);
      expect(logo.height, `${brand} height`).toBeGreaterThan(0);
      expect(logo.height, `${brand} height`).toBeLessThanOrEqual(44);
      expect(logo.width, `${brand} width`).toBeLessThanOrEqual(164);
    }
  });

  it("shows every logo in the proportions of its own file, within 4%", async () => {
    for (const [brand, logo] of rows) {
      const meta = await sharp(path.join(publicDir, logo.src)).metadata();
      expect(meta.width, `${brand} file width`).toBeGreaterThan(0);
      expect(meta.height, `${brand} file height`).toBeGreaterThan(0);
      const fileRatio = (meta.width ?? 1) / (meta.height ?? 1);
      const shownRatio = logo.width / logo.height;
      expect(Math.abs(shownRatio / fileRatio - 1), `${brand}: shown ${shownRatio.toFixed(3)} vs file ${fileRatio.toFixed(3)}`).toBeLessThanOrEqual(0.04);
    }
  });
});

describe("public/images/brands/ — the files", () => {
  const files = fs.existsSync(brandsDir) ? fs.readdirSync(brandsDir) : [];

  it("has a file for every row, and no file without a row", () => {
    const wanted = rows.map(([, logo]) => path.basename(logo.src)).sort();
    expect(files.slice().sort()).toEqual(wanted);
  });

  it("holds only svg and webp files", () => {
    for (const file of files) expect(file, file).toMatch(/\.(svg|webp)$/);
  });

  it("has no SVG that runs a script, has an event handler, or reaches outside", () => {
    const svgs = files.filter((f) => f.endsWith(".svg"));
    expect(svgs.length).toBeGreaterThan(0);
    for (const file of svgs) {
      const svg = fs.readFileSync(path.join(brandsDir, file), "utf8");
      expect(svg, `${file} <script`).not.toMatch(/<script/i);
      expect(svg, `${file} <foreignObject`).not.toMatch(/<foreignObject/i);
      expect(svg, `${file} <image`).not.toMatch(/<image\b/i);
      expect(svg, `${file} javascript:`).not.toMatch(/javascript:/i);
      expect(svg, `${file} on…= handler`).not.toMatch(/\son[a-z]+\s*=/i);
      // A link to another place: an address, or an href / url() that is not an id of this file.
      // (xmlns declarations name a namespace, not a place the browser fetches.)
      const withoutNamespaces = svg.replace(/xmlns(:[a-z]+)?\s*=\s*"[^"]*"/gi, "");
      expect(withoutNamespaces, `${file} address`).not.toMatch(/https?:\/\//i);
      expect(withoutNamespaces, `${file} // address`).not.toMatch(/\/\/[a-z0-9.-]+\.[a-z]{2,}/i);
      for (const href of withoutNamespaces.matchAll(/href\s*=\s*"([^"]*)"/gi)) {
        expect(href[1], `${file} href`).toMatch(/^#/);
      }
      for (const ref of withoutNamespaces.matchAll(/url\(\s*['"]?([^)'"]*)/gi)) {
        expect(ref[1], `${file} url()`).toMatch(/^#/);
      }
      expect(withoutNamespaces, `${file} @import`).not.toMatch(/@import/i);
    }
  });
});

describe("the comment at the top of lib/brandLogos.ts", () => {
  const source = fs.readFileSync(path.join(root, "app/lib/brandLogos.ts"), "utf8");
  // the comment as one run of words: a line break inside a sentence is not a difference
  // (and neither is the kind of line break: a Windows checkout has CRLF, not LF)
  const commentOf = (text: string) => {
    const lf = text.replace(/\r\n/g, "\n");
    return lf.slice(0, lf.indexOf("export")).replace(/\n\/\/ ?/g, " ");
  };
  const comment = commentOf(source);

  it("reads the same whether the file has LF or CRLF line endings (a fresh Windows checkout has CRLF)", () => {
    const crlf = source.replace(/\r?\n/g, "\r\n");
    expect(crlf).toContain("\r\n");
    expect(commentOf(crlf)).toBe(comment);
    expect(commentOf(crlf)).toMatch(/never recoloured, cropped or redrawn/);
  });

  it("names the site each logo came from, and the date", () => {
    for (const site of [
      "weighing.andonline.com",
      "binder-world.com",
      "canneed.com",
      "gbpitester.com",
      "gester-instruments.com",
      "forcegauge.net",
      "lonroy.com",
      "memmert.com",
      "mitutoyo.co.jp",
      "sumspring.com",
      "yasudaseiki.com",
    ]) {
      expect(comment, site).toContain(site);
    }
    expect(comment).toContain("2026-12-21");
  });

  it("says a logo is a trademark and is shown as it is", () => {
    expect(comment).toMatch(/trademark/i);
    expect(comment).toMatch(/never recoloured, cropped or redrawn/);
  });

  it("says which brands have no logo yet, how to add one, and which sites are the wrong companies", () => {
    for (const brand of ["OHAUS", "COMETECH", "3NH", "NEXTECH", "MI-TECH", "Shounuo", "Yuanyao"]) {
      expect(comment, brand).toContain(brand);
    }
    expect(comment).toContain("public/images/brands/");
    expect(comment).toContain("nextech.co.th");
    expect(comment).toContain("mi-tech.co.jp");
  });

  it("is pure: it imports only a type", () => {
    const imports = source.match(/^import .*$/gm) ?? [];
    expect(imports.every((line) => line.startsWith("import type "))).toBe(true);
  });
});
