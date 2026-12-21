/**
 * /products with a search (app/components/ProductCatalogBrowser.tsx). The page
 * stays ISR and reads no searchParams, so the whole catalog is in its HTML for
 * crawlers; the browser reads ?q= in a tiny child inside its own Suspense and
 * shows the results at once.
 */
import { render, screen, cleanup, within } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import fs from "fs";
import path from "path";

let search = "";
const useSearchParams = vi.fn(() => new URLSearchParams(search));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/products",
  useSearchParams: () => useSearchParams(),
}));
vi.mock("@/app/i18n/LanguageContext", () => ({
  useLanguage: () => ({ lang: "th", setLang: vi.fn() }),
  useT: () => (o: { th: string } | undefined) => o?.th ?? "",
}));

import ProductCatalogBrowser from "@/app/components/ProductCatalogBrowser";
import type { CatalogSection } from "@/app/lib/catalogPages";

beforeEach(() => {
  search = "";
  useSearchParams.mockClear();
});
afterEach(cleanup);

const sections: CatalogSection[] = [
  {
    id: 1,
    path: "/products/1-balances",
    name_th: "เครื่องชั่ง",
    name_en: "Balances",
    name_zh: "",
    products: [
      { id: "pr", image: "", title_th: "OHAUS PR Series", title_en: "", title_zh: "", desc_th: "", desc_en: "", desc_zh: "" },
      { id: "ek", image: "", title_th: "A&D EK-i Series", title_en: "", title_zh: "", desc_th: "", desc_en: "", desc_zh: "" },
    ],
  },
  {
    id: 2,
    path: "/products/2-torque",
    name_th: "เครื่องวัดแรงบิด",
    name_en: "Torque Testers",
    name_zh: "",
    products: [
      { id: "dls", image: "", title_th: "DLS-07 Torque Gauge", title_en: "", title_zh: "", desc_th: "", desc_en: "", desc_zh: "" },
    ],
  },
];

const view = () => <ProductCatalogBrowser sections={sections} contentIdByProduct={{ dls: "c-dls" }} />;
const h1 = () => screen.getByRole("heading", { level: 1 });
const productLinks = () =>
  Array.from(document.querySelectorAll<HTMLAnchorElement>("a[href^='/showcase/']")).map((a) => a.getAttribute("href"));

describe("ProductCatalogBrowser — no query", () => {
  it("is the whole catalog, as /products always was, with the search form in its header", () => {
    const { container } = render(view());
    expect(h1()).toHaveTextContent("เครื่องมือวัดและเครื่องทดสอบทั้งหมด");
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual(["เครื่องชั่ง", "เครื่องวัดแรงบิด"]);
    expect(productLinks()).toEqual(["/showcase/product/pr", "/showcase/product/ek", "/showcase/c-dls"]);
    expect(screen.getByRole("search")).toBeInTheDocument();
    expect(screen.getByRole("searchbox")).toHaveValue("");
    // The query reader draws nothing of its own.
    expect(container.firstElementChild!.tagName).toBe("DIV");
  });

  it("a blank ?q= is no query", () => {
    search = "q=";
    render(view());
    expect(h1()).toHaveTextContent("เครื่องมือวัดและเครื่องทดสอบทั้งหมด");
    search = "q=%20%20%20";
    cleanup();
    render(view());
    expect(h1()).toHaveTextContent("เครื่องมือวัดและเครื่องทดสอบทั้งหมด");
  });

  it("another parameter is no query either", () => {
    search = "utm_source=line&page=2";
    render(view());
    expect(h1()).toHaveTextContent("เครื่องมือวัดและเครื่องทดสอบทั้งหมด");
  });
});

describe("ProductCatalogBrowser — a query", () => {
  it("shows the results at once, on the first render, with no flash of the full list", () => {
    search = "q=dls07";
    render(view());
    // render() has flushed the layout effect: the very first thing on screen is the results.
    expect(h1()).toHaveTextContent("ผลการค้นหา “dls07”");
    expect(productLinks()).toEqual(["/showcase/c-dls"]);
    expect(screen.queryByText("OHAUS PR Series")).toBeNull();
  });

  it("says how many it found, and links back to every product", () => {
    search = "q=series";
    render(view());
    expect(screen.getByText("พบ 2 รายการ")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "ดูสินค้าทั้งหมด" })).toHaveAttribute("href", "/products");
    expect(productLinks()).toEqual(["/showcase/product/pr", "/showcase/product/ek"]);
  });

  it("cleans the query before it uses it: spaces, width forms", () => {
    search = "q=%20%20ＯＨＡＵＳ%20%20pr%20";
    render(view());
    expect(h1()).toHaveTextContent("ผลการค้นหา “OHAUS pr”");
    expect(productLinks()).toEqual(["/showcase/product/pr"]);
  });

  it("puts the query into the form, so it can be changed", () => {
    search = "q=torque";
    render(view());
    expect(screen.getByRole("searchbox")).toHaveValue("torque");
  });

  it("follows the address when it changes: a new search, and the way back to everything", () => {
    search = "q=ohaus";
    const { rerender } = render(view());
    expect(productLinks()).toEqual(["/showcase/product/pr"]);

    search = "q=torque";
    rerender(view());
    expect(h1()).toHaveTextContent("ผลการค้นหา “torque”");
    expect(productLinks()).toEqual(["/showcase/c-dls"]);
    expect(screen.getByRole("searchbox")).toHaveValue("torque");

    search = "";
    rerender(view());
    expect(h1()).toHaveTextContent("เครื่องมือวัดและเครื่องทดสอบทั้งหมด");
    expect(screen.getByRole("searchbox")).toHaveValue("");
  });

  it("has nothing found: says so, and still has the way out and the contact block", () => {
    search = "q=zzzzz";
    render(view());
    expect(screen.getByText("ไม่พบสินค้าที่ตรงกับ “zzzzz”")).toBeInTheDocument();
    expect(screen.getByText(/ลองใช้คำที่สั้นลง/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "ดูสินค้าทั้งหมด" })).toHaveAttribute("href", "/products");
    expect(screen.getByRole("link", { name: "ติดต่อเรา" })).toHaveAttribute("href", "/contact");
    expect(productLinks()).toEqual([]);
  });

  it("shows what was typed as text, whatever it is: markup and replacement patterns included", () => {
    search = `q=${encodeURIComponent("<b>x</b> $& $1 $$")}`;
    const { container } = render(view());
    expect(h1().textContent).toBe("ผลการค้นหา “<b>x</b> $& $1 $$”");
    expect(container.querySelector("h1 b")).toBeNull();
  });
});

describe("ProductCatalogBrowser — what the crawler gets", () => {
  it("the server render holds the whole catalog, even when the address has a query: the reader is left out of it", () => {
    search = "q=dls07";
    const html = renderToString(view());
    // Every product, so every product page is a crawlable link from /products.
    expect(html).toContain("OHAUS PR Series");
    expect(html).toContain("A&amp;D EK-i Series");
    expect(html).toContain("DLS-07 Torque Gauge");
    expect(html).not.toContain("ผลการค้นหา");
  });

  it("reads the query only in a child of its own, inside its own Suspense", () => {
    const src = fs.readFileSync(path.resolve(__dirname, "../../app/components/ProductCatalogBrowser.tsx"), "utf8");
    expect(src).toMatch(/<Suspense fallback=\{null\}>/);
    expect(src).toMatch(/useLayoutEffect/);
    expect(src).toMatch(/useSearchParams/);
    // the one place it is called: not in the exported component itself
    expect(src.match(/useSearchParams\(\)/g)).toHaveLength(1);
  });

  it("the /products page does not read searchParams and stays ISR", () => {
    const page = fs.readFileSync(path.resolve(__dirname, "../../app/products/page.tsx"), "utf8");
    expect(page).toMatch(/export const revalidate = 60;/);
    expect(page).not.toMatch(/searchParams/);
  });
});

// Nothing in the results view may call itself a "best seller" list or print the LINE ID.
describe("ProductCatalogBrowser — words", () => {
  it("has neither สินค้าขายดี nor the LINE ID", () => {
    search = "q=series";
    const { container } = render(view());
    expect(within(container).queryByText(/สินค้าขายดี/)).toBeNull();
    expect(container.innerHTML).not.toMatch(/598bhfvv/);
  });
});
