/**
 * The catalog pages' body: every product a crawlable link — straight to its
 * content page when it has one — and every category a link to its page.
 */
import { render, cleanup, screen, within } from "@testing-library/react";
import { describe, it, expect, vi, afterEach } from "vitest";

vi.mock("@/app/i18n/LanguageContext", () => ({
  useLanguage: () => ({ lang: "th", setLang: vi.fn() }),
  useT: () => (o: { th: string } | undefined) => o?.th ?? "",
}));

import ProductCatalogView from "@/app/components/ProductCatalogView";
import type { CatalogSection } from "@/app/lib/catalogPages";

afterEach(cleanup);

const section = (id: number, path: string, name_th: string, name_en: string, ids: string[]): CatalogSection => ({
  id,
  path,
  name_th,
  name_en,
  name_zh: "",
  products: ids.map((pid) => ({
    id: pid,
    image: `/${pid}.png`,
    title_th: `สินค้า ${pid}`,
    title_en: `Product ${pid}`,
    title_zh: "",
    desc_th: `รายละเอียด ${pid}`,
    desc_en: "",
    desc_zh: "",
  })),
});

const gloss = section(1, "/products/1-gloss-meters", "เครื่องวัดความเงา", "Gloss Meters", ["g1", "g2"]);
const balances = section(2, "/products/2-balances", "เครื่องชั่ง", "Balances", ["b1"]);

describe("ProductCatalogView — /products", () => {
  it("heads each category with a link to its page, and links every product", () => {
    render(<ProductCatalogView mode="all" sections={[gloss, balances]} contentIdByProduct={{ g1: "c-g1" }} />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("เครื่องมือวัดและเครื่องทดสอบทั้งหมด");
    const h2 = screen.getAllByRole("heading", { level: 2 }).map((h) => [h.textContent, h.querySelector("a")?.getAttribute("href")]);
    expect(h2).toEqual([
      ["เครื่องวัดความเงา", "/products/1-gloss-meters"],
      ["เครื่องชั่ง", "/products/2-balances"],
    ]);
    const productLinks = screen.getAllByRole("heading", { level: 3 }).map((h) => h.closest("a")?.getAttribute("href"));
    expect(productLinks).toEqual(["/showcase/c-g1", "/showcase/product/g2", "/showcase/product/b1"]);
  });

  it("shows each product's English name under the Thai one", () => {
    render(<ProductCatalogView mode="all" sections={[balances]} contentIdByProduct={{}} />);
    expect(screen.getByText("สินค้า b1")).toBeDefined();
    expect(screen.getByText("Product b1")).toBeDefined();
  });
});

describe("ProductCatalogView — a category page", () => {
  it("heads the page with the category, English name below, and links the other categories", () => {
    render(
      <ProductCatalogView
        mode="category"
        sections={[gloss]}
        otherCategories={[{ id: 2, path: "/products/2-balances", name_th: "เครื่องชั่ง", name_en: "Balances", name_zh: "" }]}
        contentIdByProduct={{}}
      />
    );
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("เครื่องวัดความเงา");
    expect(screen.getByText("Gloss Meters")).toBeDefined();
    // Product titles are the next level down under the page's h1.
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toContain("สินค้า g1");
    expect(screen.getByRole("link", { name: "เครื่องชั่ง" }).getAttribute("href")).toBe("/products/2-balances");
    const crumbs = screen.getByRole("navigation", { name: "Breadcrumb" });
    expect(crumbs.querySelector("a[href='/products']")).not.toBeNull();
  });

  it("has no search form: the category pages do not change", () => {
    render(<ProductCatalogView mode="category" sections={[gloss]} contentIdByProduct={{}} query="gloss" />);
    expect(screen.queryByRole("search")).toBeNull();
    // and a query is for /products only: the page is still the category's
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("เครื่องวัดความเงา");
  });
});

describe("ProductCatalogView — /products has the search form", () => {
  it("in its header, with nothing typed in it, and the page as it was otherwise", () => {
    render(<ProductCatalogView mode="all" sections={[gloss, balances]} contentIdByProduct={{}} />);
    const search = screen.getByRole("search");
    expect(search).toHaveAttribute("action", "/products");
    expect(within(search).getByRole("searchbox")).toHaveValue("");
    // the intro is still there without a query, and the header is the page's h1
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("เครื่องมือวัดและเครื่องทดสอบทั้งหมด");
    expect(screen.getByText(/รวมเครื่องมือวัดและเครื่องทดสอบทุกหมวด/)).toBeInTheDocument();
    expect(screen.getAllByRole("heading", { level: 2 })).toHaveLength(2);
    expect(search.closest("header")).not.toBeNull();
  });

  it("shows the query it was given, and starts again when the query changes (key)", () => {
    const { rerender } = render(
      <ProductCatalogView mode="all" sections={[gloss, balances]} contentIdByProduct={{}} query="เครื่องชั่ง" />
    );
    expect(screen.getByRole("searchbox")).toHaveValue("เครื่องชั่ง");
    const first = screen.getByRole("searchbox");
    rerender(<ProductCatalogView mode="all" sections={[gloss, balances]} contentIdByProduct={{}} query="gloss" />);
    expect(screen.getByRole("searchbox")).toHaveValue("gloss");
    expect(screen.getByRole("searchbox")).not.toBe(first); // a new form, not the old one with its value pushed in
  });
});

describe("ProductCatalogView — /products with a query", () => {
  const sections = [gloss, balances];

  it("heads the page with the query, counts what it found, and lists them in one grid of the same cards", () => {
    const { container } = render(
      <ProductCatalogView mode="all" sections={sections} contentIdByProduct={{ g1: "c-g1" }} query="gloss" />
    );
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("ผลการค้นหา “gloss”");
    expect(screen.getByText("พบ 2 รายการ")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "ดูสินค้าทั้งหมด" })).toHaveAttribute("href", "/products");
    // one grid, no category headings; the products' headings are h2 under the h1
    expect(container.querySelectorAll("ul")).toHaveLength(1);
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual(["สินค้า g1", "สินค้า g2"]);
    expect(screen.queryAllByRole("heading", { level: 3 })).toHaveLength(0);
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.closest("a")?.getAttribute("href"))).toEqual([
      "/showcase/c-g1",
      "/showcase/product/g2",
    ]);
    // the card's English name and blurb, as everywhere
    expect(screen.getByText("Product g1")).toBeInTheDocument();
    expect(screen.getByText("รายละเอียด g1")).toBeInTheDocument();
  });

  it("does not show the intro text, and keeps the search form, with the query in it", () => {
    render(<ProductCatalogView mode="all" sections={sections} contentIdByProduct={{}} query="gloss" />);
    expect(screen.queryByText(/รวมเครื่องมือวัดและเครื่องทดสอบทุกหมวด/)).toBeNull();
    expect(screen.getByRole("searchbox")).toHaveValue("gloss");
  });

  it("finds by the category's name too, in a language other than the one typed in the title", () => {
    render(<ProductCatalogView mode="all" sections={sections} contentIdByProduct={{}} query="balances" />);
    expect(screen.getByText("พบ 1 รายการ")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "สินค้า b1" })).toBeInTheDocument();
  });

  it("with no match says so, gives the hint, the way to all products and the contact block", () => {
    const { container } = render(<ProductCatalogView mode="all" sections={sections} contentIdByProduct={{}} query="zzzz" />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("ผลการค้นหา “zzzz”");
    expect(screen.getByText("ไม่พบสินค้าที่ตรงกับ “zzzz”")).toBeInTheDocument();
    expect(screen.getByText(/ลองใช้คำที่สั้นลง หรือติดต่อเรา/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "ดูสินค้าทั้งหมด" })).toHaveAttribute("href", "/products");
    expect(screen.getByText("สอบถามราคาและรายละเอียด")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "ติดต่อเรา" })).toHaveAttribute("href", "/contact");
    expect(screen.queryByText(/พบ \d+ รายการ/)).toBeNull();
    expect(container.querySelectorAll("ul")).toHaveLength(0); // no grid at all
  });

  it("a query with no letter or digit finds nothing", () => {
    render(<ProductCatalogView mode="all" sections={sections} contentIdByProduct={{}} query="---" />);
    expect(screen.getByText("ไม่พบสินค้าที่ตรงกับ “---”")).toBeInTheDocument();
  });

  it("puts the query in as text, even when it is a replacement pattern or markup", () => {
    const { container } = render(
      <ProductCatalogView mode="all" sections={sections} contentIdByProduct={{}} query={"<i>a</i> $& $'"} />
    );
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("ผลการค้นหา “<i>a</i> $& $'”");
    expect(screen.getByText("ไม่พบสินค้าที่ตรงกับ “<i>a</i> $& $'”")).toBeInTheDocument();
    expect(container.querySelector("h1 i")).toBeNull();
  });

  it("an empty query is no query", () => {
    render(<ProductCatalogView mode="all" sections={sections} contentIdByProduct={{}} query="" />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("เครื่องมือวัดและเครื่องทดสอบทั้งหมด");
    expect(screen.queryByText(/พบ \d+ รายการ/)).toBeNull();
  });
});

// The gold of these pages became the home page's orange (2026-12-21): colours
// only, so every size, shape and spacing class below must still be there.
describe("ProductCatalogView — the orange", () => {
  const classes = (el: Element) => Array.from(el.classList);

  it("the contact button is orange with navy words, like the home page's", () => {
    render(<ProductCatalogView mode="all" sections={[balances]} contentIdByProduct={{}} />);
    const button = classes(screen.getByRole("link", { name: "ติดต่อเรา" }));
    expect(button).toEqual(
      expect.arrayContaining([
        "bg-[var(--brand-orange)]",
        "text-[var(--brand-navy)]",
        "hover:bg-[var(--brand-orange-hover)]",
        "px-8",
        "py-3",
        "font-bold",
        "transition",
      ])
    );
    // white on this orange is only 2.98:1; the gold's fade-on-hover is gone too
    expect(button).not.toContain("text-white");
    expect(button).not.toContain("bg-[var(--accent)]");
    expect(button).not.toContain("hover:opacity-90");
  });

  it("a product's English name is in the soft text colour, not the pale grey (2.6:1)", () => {
    render(<ProductCatalogView mode="all" sections={[balances]} contentIdByProduct={{}} />);
    const english = classes(screen.getByText("Product b1"));
    expect(english).toContain("text-[var(--brand-text-soft)]");
    expect(english).not.toContain("text-gray-400");
    expect(english).toEqual(expect.arrayContaining(["mt-0.5", "line-clamp-1", "text-xs"]));
  });

  it("the English name under a category page's heading is too", () => {
    render(<ProductCatalogView mode="category" sections={[gloss]} contentIdByProduct={{}} />);
    const english = classes(screen.getByText("Gloss Meters"));
    expect(english).toContain("text-[var(--brand-text-soft)]");
    expect(english).not.toContain("text-gray-400");
    expect(english).toEqual(expect.arrayContaining(["mb-6", "text-lg", "font-medium"]));
  });
});
