/**
 * The catalog pages' body: every product a crawlable link — straight to its
 * content page when it has one — and every category a link to its page.
 */
import { render, cleanup, screen, within, fireEvent, act } from "@testing-library/react";
import { describe, it, expect, vi, afterEach } from "vitest";

vi.mock("@/app/i18n/LanguageContext", () => ({
  useLanguage: () => ({ lang: "th", setLang: vi.fn() }),
  useT: () => (o: { th: string } | undefined) => o?.th ?? "",
}));

import ProductCatalogView from "@/app/components/ProductCatalogView";
import { SEARCH_DELAY_MS } from "@/app/lib/catalogSearch";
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

  it("shows the query it was given, and keeps the same box when the query changes (no key)", () => {
    const { rerender } = render(
      <ProductCatalogView mode="all" sections={[gloss, balances]} contentIdByProduct={{}} query="เครื่องชั่ง" />
    );
    expect(screen.getByRole("searchbox")).toHaveValue("เครื่องชั่ง");
    const first = screen.getByRole("searchbox");
    first.focus();
    rerender(<ProductCatalogView mode="all" sections={[gloss, balances]} contentIdByProduct={{}} query="gloss" />);
    expect(screen.getByRole("searchbox")).toHaveValue("gloss");
    // the box is not made again: its element, and so its focus and caret, stay
    expect(screen.getByRole("searchbox")).toBe(first);
    expect(document.activeElement).toBe(first);
    rerender(<ProductCatalogView mode="all" sections={[gloss, balances]} contentIdByProduct={{}} query="" />);
    expect(screen.getByRole("searchbox")).toBe(first);
    expect(first).toHaveValue("");
  });

  // The heading and the line under it change length with a search (on a phone the
  // box once jumped 125 px), so the box is ABOVE them: it must not move under the
  // fingers of somebody who is typing.
  it("has the box at the top of the header, above the heading, with or without a query", () => {
    for (const query of ["", "gloss", "zzzz"]) {
      const { unmount } = render(
        <ProductCatalogView mode="all" sections={[gloss, balances]} contentIdByProduct={{}} query={query} />
      );
      const header = screen.getByRole("heading", { level: 1 }).closest("header")!;
      const search = screen.getByRole("search");
      expect(header.firstElementChild).toBe(search);
      expect(search.compareDocumentPosition(screen.getByRole("heading", { level: 1 })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      unmount();
    }
  });

  it("gives the box room under it, and no room above it", () => {
    render(<ProductCatalogView mode="all" sections={[gloss, balances]} contentIdByProduct={{}} />);
    const classes = Array.from(screen.getByRole("search").classList);
    expect(classes).toEqual(expect.arrayContaining(["mb-8", "max-w-[560px]"]));
    expect(classes).not.toContain("mt-6");
  });

  it("searches while the person types, and at once on Enter", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const onSearch = vi.fn();
      const { container } = render(
        <ProductCatalogView mode="all" sections={[gloss, balances]} contentIdByProduct={{}} onSearch={onSearch} />
      );
      const input = screen.getByRole("searchbox");
      fireEvent.change(input, { target: { value: "  gloss " } });
      act(() => {
        vi.advanceTimersByTime(SEARCH_DELAY_MS - 1);
      });
      expect(onSearch).not.toHaveBeenCalled();
      act(() => {
        vi.advanceTimersByTime(1);
      });
      expect(onSearch).toHaveBeenCalledTimes(1);
      expect(onSearch).toHaveBeenLastCalledWith("gloss");

      fireEvent.change(input, { target: { value: "balances" } });
      expect(fireEvent.submit(container.querySelector("form")!)).toBe(false);
      expect(onSearch).toHaveBeenCalledTimes(2);
      expect(onSearch).toHaveBeenLastCalledWith("balances");
    } finally {
      vi.useRealTimers();
    }
  });

  it("without onSearch the box is the plain form to /products (a view that is only shown)", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const { container } = render(
        <ProductCatalogView mode="all" sections={[gloss, balances]} contentIdByProduct={{}} />
      );
      // (the product pictures have timers of their own: count what typing adds)
      const before = vi.getTimerCount();
      fireEvent.change(screen.getByRole("searchbox"), { target: { value: "gloss" } });
      expect(vi.getTimerCount()).toBe(before);
      expect(fireEvent.submit(container.querySelector("form")!)).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});

// What a screen reader hears while somebody types: the new count, or that nothing
// was found. One region that is always in the page (a live region that is added
// together with its words is often not read), empty when there is no search.
describe("ProductCatalogView — the status region", () => {
  const sections = [gloss, balances];

  it("is in the page without a query, and empty", () => {
    render(<ProductCatalogView mode="all" sections={sections} contentIdByProduct={{}} />);
    const status = screen.getByRole("status");
    expect(status).toBeEmptyDOMElement();
    // the intro is not in it: only the count and the nothing-found words are
    expect(status).not.toContainElement(screen.getByText(/รวมเครื่องมือวัดและเครื่องทดสอบทุกหมวด/));
  });

  it("is the same element when the search starts and ends, so a reader hears the change", () => {
    const { rerender } = render(<ProductCatalogView mode="all" sections={sections} contentIdByProduct={{}} />);
    const status = screen.getByRole("status");
    rerender(<ProductCatalogView mode="all" sections={sections} contentIdByProduct={{}} query="gloss" />);
    expect(screen.getByRole("status")).toBe(status);
    expect(status).toHaveTextContent("พบ 2 รายการ");
    rerender(<ProductCatalogView mode="all" sections={sections} contentIdByProduct={{}} query="zzzz" />);
    expect(screen.getByRole("status")).toBe(status);
    rerender(<ProductCatalogView mode="all" sections={sections} contentIdByProduct={{}} />);
    expect(screen.getByRole("status")).toBe(status);
    expect(status).toBeEmptyDOMElement();
  });

  it("holds the count, in the same paragraph as before", () => {
    render(<ProductCatalogView mode="all" sections={sections} contentIdByProduct={{}} query="gloss" />);
    const status = screen.getByRole("status");
    const count = within(status).getByText("พบ 2 รายการ");
    expect(count.tagName).toBe("P");
    expect(Array.from(count.classList)).toEqual(["text-lg", "leading-relaxed", "text-gray-600"]);
    expect(status.children).toHaveLength(1);
  });

  it("holds both nothing-found lines, with their own classes", () => {
    render(<ProductCatalogView mode="all" sections={sections} contentIdByProduct={{}} query="zzzz" />);
    const status = screen.getByRole("status");
    const none = within(status).getByText("ไม่พบสินค้าที่ตรงกับ “zzzz”");
    const hint = within(status).getByText(/ลองใช้คำที่สั้นลง หรือติดต่อเรา/);
    expect(Array.from(none.classList)).toEqual(
      ["text-lg", "font-semibold", "leading-relaxed", "text-[var(--brand-navy)]"]
    );
    expect(Array.from(hint.classList)).toEqual(["mt-2", "text-lg", "leading-relaxed", "text-gray-600"]);
    expect(status.children).toHaveLength(2);
  });

  it("is only one, and is in the header after the heading", () => {
    render(<ProductCatalogView mode="all" sections={sections} contentIdByProduct={{}} query="gloss" />);
    expect(screen.getAllByRole("status")).toHaveLength(1);
    const h1 = screen.getByRole("heading", { level: 1 });
    expect(h1.compareDocumentPosition(screen.getByRole("status")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole("status").closest("header")).toBe(h1.closest("header"));
  });

  it("a category page has none (and no search box)", () => {
    render(<ProductCatalogView mode="category" sections={[gloss]} contentIdByProduct={{}} query="gloss" />);
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByRole("search")).toBeNull();
  });
});

describe("ProductCatalogView — the way back to everything", () => {
  it("is still a real link to /products", () => {
    render(<ProductCatalogView mode="all" sections={[gloss]} contentIdByProduct={{}} query="gloss" onShowAll={vi.fn()} />);
    expect(screen.getByRole("link", { name: "ดูสินค้าทั้งหมด" })).toHaveAttribute("href", "/products");
  });

  it("is only there while there is a search", () => {
    render(<ProductCatalogView mode="all" sections={[gloss]} contentIdByProduct={{}} onShowAll={vi.fn()} />);
    expect(screen.queryByRole("link", { name: "ดูสินค้าทั้งหมด" })).toBeNull();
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

// The text of each product's own pages (lib/catalogSearch.ts, the fourth tier) is
// handed in as `texts` once the browser has it; until then, and when it never
// comes, the view searches the names as it always did.
describe("ProductCatalogView — the text of the pages", () => {
  const sections = [gloss, balances];
  const texts = { g2: "measured to astm d523 at 60 degrees", b1: "weighs to astm d882 and iso 9001" };
  const countClasses = ["text-lg", "leading-relaxed", "text-gray-600"];
  const productHeadings = () => screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);

  it("finds a product by a word that is only in its pages", () => {
    render(<ProductCatalogView mode="all" sections={sections} contentIdByProduct={{}} query="astm" texts={texts} />);
    expect(screen.getByText("พบ 2 รายการ")).toBeInTheDocument();
    expect(productHeadings()).toEqual(["สินค้า g2", "สินค้า b1"]);
  });

  it("shows the ones found by name first, and the ones found only in the pages after them", () => {
    // "gloss" is in the category's name of g1 and g2; b1 has it only in its pages
    render(
      <ProductCatalogView
        mode="all"
        sections={sections}
        contentIdByProduct={{}}
        query="gloss"
        texts={{ b1: "reads gloss and haze" }}
      />
    );
    expect(productHeadings()).toEqual(["สินค้า g1", "สินค้า g2", "สินค้า b1"]);
    expect(screen.getByText("พบ 3 รายการ")).toBeInTheDocument();
  });

  it("without texts it is the search it was: nothing is found in the pages", () => {
    render(<ProductCatalogView mode="all" sections={sections} contentIdByProduct={{}} query="astm" />);
    expect(screen.getByText("ไม่พบสินค้าที่ตรงกับ “astm”")).toBeInTheDocument();
    expect(screen.getByText(/ลองใช้คำที่สั้นลง หรือติดต่อเรา/)).toBeInTheDocument();
  });

  it("the texts do nothing while there is no search", () => {
    render(<ProductCatalogView mode="all" sections={sections} contentIdByProduct={{}} texts={texts} />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("เครื่องมือวัดและเครื่องทดสอบทั้งหมด");
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  describe("while the texts are on their way", () => {
    it("with nothing found by name, says it is looking — in place of 'nothing found' and its hint", () => {
      render(<ProductCatalogView mode="all" sections={sections} contentIdByProduct={{}} query="astm" textsLoading />);
      const status = screen.getByRole("status");
      const waiting = within(status).getByText("กำลังค้นหาในรายละเอียดสินค้า…");
      expect(waiting.tagName).toBe("P");
      // the same paragraph as the count
      expect(Array.from(waiting.classList)).toEqual(countClasses);
      expect(status.children).toHaveLength(1);
      expect(screen.queryByText(/ไม่พบสินค้า/)).toBeNull();
      expect(screen.queryByText(/ลองใช้คำที่สั้นลง/)).toBeNull();
      expect(screen.queryByText(/พบ \d+ รายการ/)).toBeNull();
    });

    it("with some found by name, shows them at once with their count — and no waiting line", () => {
      render(<ProductCatalogView mode="all" sections={sections} contentIdByProduct={{}} query="gloss" textsLoading />);
      expect(screen.getByText("พบ 2 รายการ")).toBeInTheDocument();
      expect(productHeadings()).toEqual(["สินค้า g1", "สินค้า g2"]);
      expect(screen.queryByText("กำลังค้นหาในรายละเอียดสินค้า…")).toBeNull();
    });

    it("when the texts arrive, the others are added after them, and the count follows", () => {
      const { rerender } = render(
        <ProductCatalogView mode="all" sections={sections} contentIdByProduct={{}} query="gloss" textsLoading />
      );
      expect(productHeadings()).toEqual(["สินค้า g1", "สินค้า g2"]);
      rerender(
        <ProductCatalogView
          mode="all"
          sections={sections}
          contentIdByProduct={{}}
          query="gloss"
          texts={{ b1: "reads gloss" }}
          textsLoading={false}
        />
      );
      expect(productHeadings()).toEqual(["สินค้า g1", "สินค้า g2", "สินค้า b1"]);
      expect(screen.getByText("พบ 3 รายการ")).toBeInTheDocument();
    });

    it("when the texts arrive and find something, the waiting line becomes the count", () => {
      const { rerender } = render(
        <ProductCatalogView mode="all" sections={sections} contentIdByProduct={{}} query="astm" textsLoading />
      );
      const status = screen.getByRole("status");
      rerender(
        <ProductCatalogView mode="all" sections={sections} contentIdByProduct={{}} query="astm" texts={texts} textsLoading={false} />
      );
      expect(screen.getByRole("status")).toBe(status); // the same region: a reader hears the change
      expect(status).toHaveTextContent("พบ 2 รายการ");
      expect(screen.queryByText("กำลังค้นหาในรายละเอียดสินค้า…")).toBeNull();
    });

    it("when they arrive and find nothing, it says nothing was found", () => {
      const { rerender } = render(
        <ProductCatalogView mode="all" sections={sections} contentIdByProduct={{}} query="zzzz" textsLoading />
      );
      rerender(
        <ProductCatalogView mode="all" sections={sections} contentIdByProduct={{}} query="zzzz" texts={texts} textsLoading={false} />
      );
      expect(screen.getByText("ไม่พบสินค้าที่ตรงกับ “zzzz”")).toBeInTheDocument();
      expect(screen.getByText(/ลองใช้คำที่สั้นลง หรือติดต่อเรา/)).toBeInTheDocument();
    });

    it("when the request failed (loading over, no texts), it says nothing was found", () => {
      render(<ProductCatalogView mode="all" sections={sections} contentIdByProduct={{}} query="astm" textsLoading={false} />);
      expect(screen.getByText("ไม่พบสินค้าที่ตรงกับ “astm”")).toBeInTheDocument();
      expect(screen.queryByText("กำลังค้นหาในรายละเอียดสินค้า…")).toBeNull();
    });

    it("a query with no letter or digit is 'nothing found' at once, loading or not: there is nothing to look for", () => {
      render(<ProductCatalogView mode="all" sections={sections} contentIdByProduct={{}} query="---" textsLoading />);
      expect(screen.getByText("ไม่พบสินค้าที่ตรงกับ “---”")).toBeInTheDocument();
      expect(screen.queryByText("กำลังค้นหาในรายละเอียดสินค้า…")).toBeNull();
    });

    it("says nothing while there is no search, and on a category page", () => {
      const { unmount } = render(<ProductCatalogView mode="all" sections={sections} contentIdByProduct={{}} textsLoading />);
      expect(screen.getByRole("status")).toBeEmptyDOMElement();
      unmount();
      render(<ProductCatalogView mode="category" sections={[gloss]} contentIdByProduct={{}} query="astm" textsLoading />);
      expect(screen.queryByRole("status")).toBeNull();
      expect(screen.queryByText("กำลังค้นหาในรายละเอียดสินค้า…")).toBeNull();
    });
  });

  it("has the words in all three languages", async () => {
    const { translations } = await import("@/app/i18n/translations");
    expect(translations.productPages.searchingDetails).toEqual({
      th: "กำลังค้นหาในรายละเอียดสินค้า…",
      en: "Searching the product details…",
      zh: "正在搜索产品详情…",
    });
  });
});

describe("ProductCatalogView — the box gets the focus", () => {
  it("tells whoever asked, when the search box does", () => {
    const onSearchFocus = vi.fn();
    render(<ProductCatalogView mode="all" sections={[gloss]} contentIdByProduct={{}} onSearchFocus={onSearchFocus} />);
    fireEvent.focus(screen.getByRole("searchbox"));
    expect(onSearchFocus).toHaveBeenCalledTimes(1);
  });

  it("is fine without it", () => {
    render(<ProductCatalogView mode="all" sections={[gloss]} contentIdByProduct={{}} />);
    expect(() => fireEvent.focus(screen.getByRole("searchbox"))).not.toThrow();
  });
});
