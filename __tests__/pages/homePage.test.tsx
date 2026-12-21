/**
 * The home page: the top as it was, then the site's categories with a search
 * box, then the recommended products, then the services — in place of the old
 * long product list (that list is the admin's, on /products only).
 *
 * The products reach the browser as plain text and nothing more: raw rich-text
 * products must never be serialized into the page (ARCHITECTURE "Page weight").
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { Children, Suspense, type ReactElement, type ReactNode } from "react";
import fs from "fs";
import path from "path";

vi.mock("@/app/lib/getProductsData", () => ({ getProductsData: vi.fn() }));
vi.mock("@/app/lib/companyInfo", () => ({
  getCompanyInfo: vi.fn(async () => ({ email: "a@b.co", phone: "02-123-4567", address: "x" })),
}));
vi.mock("@/app/lib/settingsStore", () => ({ isMaintenanceMode: vi.fn(async () => false) }));
vi.mock("@/app/components/Navbar", () => ({ default: () => null }));
vi.mock("@/app/components/Hero", () => ({ default: () => null }));
vi.mock("@/app/components/Services", () => ({ default: () => null }));
vi.mock("@/app/components/Footer", () => ({ default: () => null }));
vi.mock("@/app/components/ProductsJsonLd", () => ({ default: () => null }));
vi.mock("@/app/components/home/HomeCategories", () => ({ default: () => null }));
vi.mock("@/app/components/home/HomeRecommended", () => ({ default: () => null }));
vi.mock("@/app/components/home/HomeCatalogSkeleton", () => ({ default: () => null }));

import { getProductsData } from "@/app/lib/getProductsData";
import Home from "@/app/page";
import Navbar from "@/app/components/Navbar";
import Hero from "@/app/components/Hero";
import Services from "@/app/components/Services";
import Footer from "@/app/components/Footer";
import ProductsJsonLd from "@/app/components/ProductsJsonLd";
import HomeCatalog from "@/app/components/home/HomeCatalog";
import HomeCategories from "@/app/components/home/HomeCategories";
import HomeRecommended from "@/app/components/home/HomeRecommended";
import HomeCatalogSkeleton from "@/app/components/home/HomeCatalogSkeleton";
import { CONTENT_WIDTH } from "@/app/components/home/homeStyles";
import { translations } from "@/app/i18n/translations";

type Props = Record<string, unknown>;
const el = (n: ReactNode) => n as ReactElement<Props>;

const read = (file: string) => fs.readFileSync(path.resolve(__dirname, "../..", file), "utf8");

const product = (id: string, categoryId: number, over: Record<string, unknown> = {}) => ({
  id,
  categoryId,
  image: `/${id}.png`,
  title_th: `<p>OHAUS</p><p>เครื่องชั่ง &amp; ตู้ ${id}</p><p>PR Series ${id}</p>`,
  title_en: `<p>OHAUS PR Series ${id}</p>`,
  title_zh: "",
  desc_th: "<p>รายละเอียดที่ยาวมาก</p>",
  desc_en: "<p>A very long description</p>",
  desc_zh: "",
  createdAt: "2026-01-01",
  ...over,
});

const DATA = {
  categories: [
    { id: 1, name_th: "<p>เครื่องชั่ง</p>", name_en: "<p>Balances</p>", name_zh: "", sortOrder: 0 },
    { id: 2, name_th: "ว่าง", name_en: "Empty", name_zh: "", sortOrder: 1 },
    { id: 3, name_th: "ตู้อบ", name_en: "Ovens", name_zh: "", sortOrder: 2 },
  ],
  products: [product("b1", 1), product("o1", 3, { bestSellerRank: 1 }), product("b2", 1, { bestSellerRank: 2 })],
  contentIdByProduct: { b1: "c-b1", unrelated: "c-zzz" },
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getProductsData).mockResolvedValue(DATA as never);
});

describe("the home page — the order of the sections", () => {
  it("is the top as it was, then the catalog (streamed, with its skeleton), then the services", async () => {
    const tree = el(await Home());
    const top = Children.toArray(tree.props.children as ReactNode) as ReactElement<Props>[];
    expect(top.map((c) => c.type)).toEqual([Navbar, "main", Footer, Suspense]);

    const main = top[1];
    const sections = Children.toArray(main.props.children as ReactNode) as ReactElement<Props>[];
    expect(sections.map((c) => c.type)).toEqual([Hero, Suspense, Services]);

    const catalog = sections[1];
    expect(el(catalog.props.fallback as ReactNode).type).toBe(HomeCatalogSkeleton);
    expect(el(catalog.props.children as ReactNode).type).toBe(HomeCatalog);
  });

  it("keeps the structured data for search engines, and the maintenance and company info on the footer", async () => {
    const tree = el(await Home());
    const top = Children.toArray(tree.props.children as ReactNode) as ReactElement<Props>[];
    const jsonLd = top[3];
    expect(el(jsonLd.props.children as ReactNode).type).toBe(ProductsJsonLd);
    expect(top[2].props).toMatchObject({ email: "a@b.co", phone: "02-123-4567", address: "x", maintenanceOn: false });
    expect(top[0].props).toMatchObject({ isHomePage: true });
  });

  it("the page itself does not fetch the products or read a session: it stays ISR", () => {
    const src = read("app/page.tsx");
    expect(src).toMatch(/export const revalidate = 60;/);
    expect(src).not.toMatch(/getSession|cookies\(|headers\(|draftMode/);
    expect(src).not.toMatch(/getProductsData/);
    // the old list is not on the home page any more
    expect(src).not.toMatch(/components\/Products"/);
    expect(src).not.toMatch(/ProductsSkeleton/);
  });

  it("the catalog part reads no session either", () => {
    const src = read("app/components/home/HomeCatalog.tsx");
    expect(src).not.toMatch(/getSession|cookies\(|headers\(|draftMode/);
    expect(src).not.toMatch(/^"use client"/m); // a server component: it awaits the data
  });
});

describe("HomeCatalog — what reaches the two client parts", () => {
  async function parts() {
    const out = el(await HomeCatalog());
    const children = Children.toArray(out.props.children as ReactNode) as ReactElement<Props>[];
    return children;
  }

  it("is the categories and the recommended products, nothing else", async () => {
    const children = await parts();
    expect(children.map((c) => c.type)).toEqual([HomeCategories, HomeRecommended]);
  });

  it("gives the categories as plain text, only those with products, with the count of public products", async () => {
    const [categories] = await parts();
    const list = categories.props.categories as { id: number; path: string; name_th: string; image: string }[];
    expect(list.map((c) => [c.id, c.path, c.name_th, c.image])).toEqual([
      [1, "/products/1-balances", "เครื่องชั่ง", "/b1.png"],
      [3, "/products/3-ovens", "ตู้อบ", "/o1.png"],
    ]);
    expect(categories.props.productCount).toBe(3);
    expect(Object.keys(categories.props).sort()).toEqual(["categories", "productCount"]);
  });

  it("gives the recommended products as plain text: no raw product, no content map, no <p>", async () => {
    const [, recommended] = await parts();
    expect(Object.keys(recommended.props)).toEqual(["products"]);
    const list = recommended.props.products as { id: string; href: string; badge: boolean; brand: string | null; name_th: string; sub_th: string }[];
    // ranked ones, by rank
    expect(list.map((p) => p.id)).toEqual(["o1", "b2"]);
    expect(list[0]).toMatchObject({ brand: "OHAUS", name_th: "PR Series o1", sub_th: "เครื่องชั่ง & ตู้ o1", badge: true });
    expect(list[0].href).toBe("/showcase/product/o1");

    const sent = JSON.stringify([...(await parts()).map((c) => c.props)]);
    expect(sent).not.toMatch(/<\/?p>|&amp;/);
    expect(sent).not.toContain("c-zzz"); // the content map is not sent, only the hrefs
    expect(sent).not.toContain("contentIdByProduct");
    expect(sent).not.toContain("desc_th");
    expect(sent).not.toContain("รายละเอียดที่ยาวมาก");
    expect(sent).not.toContain("createdAt");
  });

  it("an empty catalog (the database could not be read) gives empty parts, never an error", async () => {
    vi.mocked(getProductsData).mockResolvedValue({ categories: [], products: [], contentIdByProduct: {} });
    const [categories, recommended] = await parts();
    expect(categories.props).toEqual({ categories: [], productCount: 0 });
    expect(recommended.props).toEqual({ products: [] });
  });
});

describe("the words and the colours", () => {
  it("every new word is in all three languages, with its placeholders", () => {
    const words = [
      ["home.categoriesTitle", translations.home.categoriesTitle, []],
      ["home.categoriesLead", translations.home.categoriesLead, ["{n}"]],
      ["home.allProducts", translations.home.allProducts, []],
      ["home.showAllCategories", translations.home.showAllCategories, ["{n}"]],
      ["home.recommended", translations.home.recommended, []],
      ["productPages.searchLabel", translations.productPages.searchLabel, []],
      ["productPages.searchPlaceholder", translations.productPages.searchPlaceholder, []],
      ["productPages.searchButton", translations.productPages.searchButton, []],
      ["productPages.resultsTitle", translations.productPages.resultsTitle, ["{q}"]],
      ["productPages.resultsCount", translations.productPages.resultsCount, ["{n}"]],
      ["productPages.noResults", translations.productPages.noResults, ["{q}"]],
      ["productPages.noResultsHint", translations.productPages.noResultsHint, []],
    ] as const;
    for (const [key, word, placeholders] of words) {
      for (const lang of ["th", "en", "zh"] as const) {
        expect(word[lang], `${key}.${lang}`).toBeTruthy();
        for (const p of placeholders) expect(word[lang], `${key}.${lang} has ${p}`).toContain(p);
      }
    }
    expect(translations.home.categoriesTitle.th).toBe("หมวดหมู่สินค้า");
    // The line under the title says how many products, and no longer how many brands.
    expect(translations.home.categoriesLead).toEqual({
      th: "เครื่องมือวัดและเครื่องทดสอบ {n} รายการ",
      en: "{n} measuring and testing instruments",
      zh: "{n} 款测量与测试仪器",
    });
    for (const lang of ["th", "en", "zh"] as const) {
      expect(translations.home.categoriesLead[lang], lang).not.toMatch(/แบรนด์|brand|品牌|\{b\}/i);
    }
    expect(translations.home.recommended.th).toBe("สินค้าแนะนำ");
    expect(translations.productPages.resultsTitle.th).toBe("ผลการค้นหา “{q}”");
    expect(translations.productPages.noResults.th).toBe("ไม่พบสินค้าที่ตรงกับ “{q}”");
  });

  it("the words of the old home list are gone, and สินค้าขายดี is nowhere in them", () => {
    expect("products" in translations).toBe(false);
    expect(JSON.stringify(translations)).not.toContain("สินค้าขายดี");
  });

  it("globals.css has the nine brand colours beside --brand-navy", () => {
    const css = read("app/globals.css");
    const root_ = /(?:^|\n):root\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
    const want: Record<string, string> = {
      "--brand-orange": "#ff6300",
      "--brand-orange-hover": "#e85a00",
      "--brand-orange-text": "#b84700",
      "--brand-orange-on-navy": "#ff8a3d",
      "--brand-tint": "#f5f5fa",
      "--brand-tint-strong": "#eeedf6",
      "--brand-line": "#dddbe8",
      "--brand-text": "#443f5c",
      "--brand-text-soft": "#615c78",
    };
    for (const [name, value] of Object.entries(want)) {
      const found = new RegExp(`${name}:\\s*([^;]+);`).exec(root_)?.[1].trim().toLowerCase();
      expect(found, name).toBe(value);
    }
    expect(root_).toContain("--brand-navy: #170d3e");
  });

  it("the home components use the variables, never the hex codes, and one width constant", () => {
    expect(CONTENT_WIDTH).toBe("mx-auto w-full max-w-[1440px] px-6 min-[760px]:px-10");
    for (const file of [
      "app/components/home/HomeCatalog.tsx",
      "app/components/home/HomeCategories.tsx",
      "app/components/home/HomeRecommended.tsx",
      "app/components/home/HomeCatalogSkeleton.tsx",
      "app/components/home/homeStyles.ts",
      "app/components/CatalogSearchForm.tsx",
      "app/components/ProductCatalogBrowser.tsx",
    ]) {
      const src = read(file);
      expect(src, file).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      expect(src, file).not.toContain("สินค้าขายดี");
      expect(src, file).not.toMatch(/598bhfvv/);
      expect(src, file).not.toMatch(/section-wrapper/);
    }
    for (const file of [
      "app/components/home/HomeCategories.tsx",
      "app/components/home/HomeRecommended.tsx",
      "app/components/home/HomeCatalogSkeleton.tsx",
    ]) {
      expect(read(file), file).toContain("CONTENT_WIDTH");
    }
  });

  it("the page never shows Clients or its figures", () => {
    // (a JSX comment that names it is not the page showing it)
    const src = read("app/page.tsx").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
    expect(src).not.toMatch(/<Clients\s*\/>/);
    for (const file of ["HomeCatalog", "HomeCategories", "HomeRecommended", "HomeCatalogSkeleton"]) {
      const code = read(`app/components/home/${file}.tsx`);
      expect(code).not.toMatch(/Clients/);
      expect(code).not.toMatch(/15\+|500\+/);
    }
  });
});
