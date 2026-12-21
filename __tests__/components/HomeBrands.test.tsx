/**
 * The home page's brands (app/components/home/HomeBrands.tsx): one equal cell
 * per brand in BRANDS, in that order. A brand with a logo shows the logo (the
 * file as it is); a brand without one shows its name. No link, no count, no
 * carousel, no grey-scale effect.
 */
import { render, screen, cleanup, within } from "@testing-library/react";
import { describe, it, expect, vi, afterEach } from "vitest";
import fs from "fs";
import path from "path";

let currentLang: "th" | "en" | "zh" = "th";
vi.mock("@/app/i18n/LanguageContext", () => ({
  useLanguage: () => ({ lang: currentLang, setLang: vi.fn() }),
  useT: () => (o: Record<"th" | "en" | "zh", string> | undefined) => {
    if (!o) return "";
    if (currentLang === "zh") return o.zh || o.en || o.th;
    if (currentLang === "en") return o.en || o.th;
    return o.th || o.en || o.zh;
  },
}));

import HomeBrands from "@/app/components/home/HomeBrands";
import { BRANDS } from "@/app/lib/brands";
import { BRAND_LOGOS } from "@/app/lib/brandLogos";
import { CONTENT_WIDTH } from "@/app/components/home/homeStyles";

afterEach(() => {
  cleanup();
  currentLang = "th";
});

const classesOf = (el: Element | null) => (el?.getAttribute("class") ?? "").split(/\s+/);

describe("HomeBrands", () => {
  it("is a white section with a bottom padding only, and the home width inside", () => {
    const { container } = render(<HomeBrands />);
    const section = container.querySelector("section")!;
    const classes = classesOf(section);
    expect(classes).toEqual(expect.arrayContaining(["bg-white", "pb-14", "min-[760px]:pb-24"]));
    expect(classes.filter((c) => /^(py|pt)-/.test(c) || /^min-\[\d+px\]:(py|pt)-/.test(c))).toEqual([]);
    for (const c of CONTENT_WIDTH.split(" ")) expect(classesOf(section.firstElementChild)).toContain(c);
  });

  it("has a small centred h2 in the quiet text colour, with no number in it", () => {
    render(<HomeBrands />);
    const h2 = screen.getByRole("heading", { level: 2 });
    expect(h2).toHaveTextContent("แบรนด์ที่เราจำหน่าย");
    expect(classesOf(h2)).toEqual(
      expect.arrayContaining(["text-center", "text-[19px]", "font-bold", "text-[var(--brand-text-soft)]"])
    );
    expect(h2.textContent).not.toMatch(/\d/);
  });

  it("is one list item per brand, in the order of BRANDS", () => {
    render(<HomeBrands />);
    const list = screen.getByRole("list");
    expect(list.tagName).toBe("UL");
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(BRANDS.length);
    items.forEach((li, i) => {
      const brand = BRANDS[i];
      const img = li.querySelector("img");
      if (BRAND_LOGOS[brand]) {
        expect(img, `${brand} has a logo`).not.toBeNull();
        expect(img).toHaveAttribute("alt", brand);
      } else {
        expect(img, `${brand} has no logo`).toBeNull();
        expect(li.textContent).toBe(brand);
      }
    });
  });

  it("shows a logo as the file itself: unoptimized, its own width and height, the brand's name as alt", () => {
    render(<HomeBrands />);
    for (const [brand, logo] of Object.entries(BRAND_LOGOS)) {
      const img = screen.getByRole("img", { name: brand });
      // unoptimized: the file path itself, never /_next/image
      expect(img.getAttribute("src")).toBe(logo!.src);
      expect(img.getAttribute("width")).toBe(String(logo!.width));
      expect(img.getAttribute("height")).toBe(String(logo!.height));
      expect(classesOf(img)).toEqual(expect.arrayContaining(["h-auto", "max-w-[86%]"]));
    }
    // every logo of the table is on the page, and only those
    expect(screen.getAllByRole("img")).toHaveLength(Object.keys(BRAND_LOGOS).length);
  });

  it("shows a brand without a logo as its name: system font, bold, navy, 16px on a phone and 24px from 760px", () => {
    render(<HomeBrands />);
    const withoutLogo = BRANDS.filter((b) => !BRAND_LOGOS[b]);
    expect(withoutLogo.length).toBeGreaterThan(0);
    for (const brand of withoutLogo) {
      const name = screen.getByText(brand);
      expect(classesOf(name)).toEqual(
        expect.arrayContaining(["font-bold", "text-[var(--brand-navy)]", "text-base", "min-[760px]:text-2xl"])
      );
      expect(name.closest("li")).not.toBeNull();
    }
    // COMETECH, the widest name, is in this group (it must fit a cell on a 360px screen)
    expect(withoutLogo).toContain("COMETECH");
  });

  it("makes equal cells: 3 in a row on a phone (64px tall), 4 from 760px (88px tall), 6 from 1000px; the last row stays centred", () => {
    render(<HomeBrands />);
    const list = screen.getByRole("list");
    expect(classesOf(list)).toEqual(
      expect.arrayContaining(["flex", "flex-wrap", "justify-center", "mx-auto", "max-w-[1200px]"])
    );
    expect(classesOf(list)).not.toContain("grid");
    for (const li of screen.getAllByRole("listitem")) {
      expect(classesOf(li)).toEqual(
        expect.arrayContaining([
          "flex",
          "items-center",
          "justify-center",
          "h-16",
          "w-1/3",
          "min-[760px]:h-22",
          "min-[760px]:w-1/4",
          "min-[1000px]:w-1/6",
        ])
      );
    }
  });

  it("has no link, no count, no carousel and no grey-scale effect", () => {
    const { container } = render(<HomeBrands />);
    expect(screen.queryAllByRole("link")).toHaveLength(0);
    expect(container.querySelectorAll("a, button")).toHaveLength(0);
    expect(container.innerHTML).not.toMatch(/grayscale|opacity-|animate-|overflow-x|snap-|carousel/i);
    const text = container.textContent ?? "";
    expect(text).not.toMatch(/\d+\s*(แบรนด์|brands?|品牌)/i);
    expect(text).not.toMatch(/\{\w+\}/);
  });

  it("is in all three languages", () => {
    currentLang = "en";
    render(<HomeBrands />);
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("Brands we carry");
    cleanup();
    currentLang = "zh";
    render(<HomeBrands />);
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("我们经营的品牌");
  });

  it("has no hex colour, no old wrapper class and no Clients in its source", () => {
    const src = fs.readFileSync(path.resolve(__dirname, "../../app/components/home/HomeBrands.tsx"), "utf8");
    expect(src).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(src).not.toMatch(/section-wrapper|Clients|15\+|500\+/);
    expect(src).toContain("CONTENT_WIDTH");
    expect(src).toContain("unoptimized");
  });
});
