/**
 * The public view of a /showcase content page, beyond its blocks:
 *  - "สินค้าที่เกี่ยวข้อง": crawlable links to other products' content pages,
 *    and to the product's category page;
 *  - the product's English name beside the Thai one in the badge;
 *  - image alt text that says what the page is about, not "Content".
 */
import { render, cleanup, screen } from "@testing-library/react";
import { describe, it, expect, vi, afterEach } from "vitest";

let isLoggedIn = false;
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn() }),
  usePathname: () => "/showcase/c1",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/app/context/AuthContext", () => ({
  useAuth: () => ({ isLoggedIn }),
}));
vi.mock("@/app/i18n/LanguageContext", () => ({
  useLanguage: () => ({ lang: "th", setLang: vi.fn() }),
  useT: () => (o: { th: string } | undefined) => o?.th ?? "",
}));
vi.mock("@/app/components/Navbar", () => ({ default: () => null }));
vi.mock("@/app/components/Footer", () => ({ default: () => null }));

import ShowcaseClient, { type RelatedItem } from "@/app/showcase/[id]/ShowcaseClient";
import type { ContentBlock } from "@/app/lib/types";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  isLoggedIn = false;
});

const related: RelatedItem[] = [
  {
    contentId: "c-2",
    image: "/images/a.png",
    title_th: "<p>เครื่องวัดสี</p>",
    title_en: "<p>Colorimeter</p>",
    title_zh: "",
  },
  { contentId: "c-3", image: "", title_th: "<p>ตู้อบ &amp; เตา</p>", title_en: "", title_zh: "" },
];

function renderPage({
  blocks = [] as ContentBlock[],
  relatedItems = related,
  withCategory = true,
} = {}) {
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, json: async () => ({}) }) as unknown as Response));
  return render(
    <ShowcaseClient
      initialContent={{ id: "c1", title: "<p>GM-4</p>", blocks, createdAt: "2026-09-01", productId: "p1" }}
      initialAllContents={[]}
      initialProducts={[
        { id: "p1", categoryId: 1, title_th: "<p>เครื่องวัดความเงา</p>", title_en: "<p>Gloss Meter</p>", title_zh: "" },
      ]}
      initialCategories={[]}
      relatedItems={relatedItems}
      relatedCategory={
        withCategory
          ? { path: "/products/1-gloss-meters", name_th: "<p>เครื่องวัดความเงา</p>", name_en: "Gloss Meters", name_zh: "" }
          : null
      }
      companyInfo={{ email: "x@y.z", phone: "0", address: "ที่อยู่" }}
      maintenanceOn={false}
      adminView={isLoggedIn}
    />
  );
}

describe("ShowcaseClient — related products", () => {
  it("links each related product to its content page, with its names as text", () => {
    renderPage();
    const section = screen.getByRole("region", { name: "สินค้าที่เกี่ยวข้อง" });
    const links = Array.from(section.querySelectorAll("a")).map((a) => [a.getAttribute("href"), a.textContent]);
    expect(links).toEqual([
      ["/showcase/c-2", "เครื่องวัดสีColorimeter"],
      ["/showcase/c-3", "ตู้อบ & เตา"],
      ["/products/1-gloss-meters", "ดูสินค้าทั้งหมดในหมวด เครื่องวัดความเงา →"],
    ]);
  });

  // text-gray-400 on white is 2.6:1; the soft text colour is 6.3:1 (the orange
  // colour change, 2026-12-21). Only the colour moved: size, spacing and the
  // one-line clamp stay.
  it("shows a product's English name in the soft text colour, not the pale grey", () => {
    renderPage();
    const english = screen.getByText("Colorimeter");
    const classes = Array.from(english.classList);
    expect(classes).toContain("text-[var(--brand-text-soft)]");
    expect(classes).not.toContain("text-gray-400");
    expect(classes).toEqual(expect.arrayContaining(["mt-0.5", "text-xs", "line-clamp-1"]));
  });

  it("renders no section when there is nothing to link", () => {
    renderPage({ relatedItems: [] });
    expect(screen.queryByRole("region", { name: "สินค้าที่เกี่ยวข้อง" })).toBeNull();
  });

  it("omits the category link when there is no category page", () => {
    renderPage({ withCategory: false });
    const section = screen.getByRole("region", { name: "สินค้าที่เกี่ยวข้อง" });
    expect(section.querySelector("a[href^='/products/']")).toBeNull();
  });
});

describe("ShowcaseClient — product badge", () => {
  it("shows the English name beside the Thai one", () => {
    const { container } = renderPage();
    expect(container.textContent).toContain("เครื่องวัดความเงา");
    expect(container.textContent).toContain("Gloss Meter");
  });
});

describe("ShowcaseClient — image alt text", () => {
  it("describes the page (title + product) instead of 'Content'", () => {
    const { container } = renderPage({
      blocks: [{ id: "b1", type: "image", imageUrl: "https://res.cloudinary.com/demo/image/upload/v1/x.jpg" } as ContentBlock],
    });
    const img = container.querySelector("img[src*='x.jpg']");
    expect(img?.getAttribute("alt")).toBe("GM-4 – เครื่องวัดความเงา (Gloss Meter)");
    expect(container.querySelector("img[alt='Content']")).toBeNull();
  });
});

// A product title is often several lines (brand / type / model). In a
// rounded-full pill those bent into a blob, with the English name stuck at
// the top line beside it.
describe("ShowcaseClient — a multi-line product title in the badge", () => {
  const renderWith = (title_th: string, blocks: ContentBlock[] = []) => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, json: async () => ({}) }) as unknown as Response));
    return render(
      <ShowcaseClient
        initialContent={{ id: "c1", title: "<p>PR Series Analytical</p>", blocks, createdAt: "2026-09-01", productId: "p1" }}
        initialAllContents={[]}
        initialProducts={[{ id: "p1", categoryId: 1, title_th, title_en: "<p>OHUAS PR Series Analytical</p>", title_zh: "" }]}
        initialCategories={[]}
        companyInfo={{ email: "x@y.z", phone: "0", address: "ที่อยู่" }}
        maintenanceOn={false}
        adminView={isLoggedIn}
      />
    );
  };
  const THREE_LINES =
    '<p><span style="color: rgb(255, 153, 0);">OHUAS</span></p><p><strong>เครื่องชั่งวิเคราะห์</strong></p><p>PR Series Analytical</p>';

  it("keeps every line, in order, in a box that is not a pill", () => {
    const { container } = renderWith(THREE_LINES);
    const lines = Array.from(container.querySelectorAll("span.rich-text")).find((el) =>
      el.textContent?.includes("เครื่องชั่งวิเคราะห์")
    )!;
    expect(lines.querySelectorAll("br")).toHaveLength(2);
    expect(lines.textContent).toBe("OHUASเครื่องชั่งวิเคราะห์PR Series Analytical");
    const box = lines.closest("span.rounded-xl")!;
    expect(box).not.toBeNull();
    expect(box.closest(".rounded-full")).toBeNull();
    // The admin's colour on a line survives (no tinted background to fight it).
    expect(lines.innerHTML).toContain("color: rgb(255, 153, 0)");
  });

  it("puts the English name beside the box, not inside it", () => {
    const { container } = renderWith(THREE_LINES);
    const en = screen.getByText("OHUAS PR Series Analytical");
    expect(en.closest("span.rounded-xl")).toBeNull();
    expect(en.parentElement).toBe(container.querySelector("span.rounded-xl")!.parentElement);
  });
});

// The page widened from one 864px column (max-w-4xl on every screen) to the
// site's own widths. An image must be fetched as wide as it is now shown.
describe("ShowcaseClient — the content column widens on large screens", () => {
  const PHOTO = "https://res.cloudinary.com/demo/image/upload/v1/x.jpg";
  const renderBlocks = (blocks: ContentBlock[]) => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, json: async () => ({}) }) as unknown as Response));
    return render(
      <ShowcaseClient
        initialContent={{ id: "c1", title: "<p>T</p>", blocks, createdAt: "2026-09-01", productId: null }}
        initialAllContents={[]}
        initialProducts={[]}
        initialCategories={[]}
        companyInfo={{ email: "x@y.z", phone: "0", address: "ที่อยู่" }}
        maintenanceOn={false}
        adminView={isLoggedIn}
      />
    );
  };

  it("an image block asks for its share of the column at every width — 896 / 1024 / 1152px", () => {
    const { container } = renderBlocks([{ id: "b1", type: "image", imageUrl: PHOTO, imageWidth: 50 } as ContentBlock]);
    expect(container.querySelector("img")!.getAttribute("sizes")).toBe(
      "(max-width: 1023px) 50vw, (max-width: 1279px) 448px, (max-width: 1535px) 512px, 576px"
    );
  });

  it("a text-and-image block asks for half the column, less the gap", () => {
    const { container } = renderBlocks([
      { id: "b1", type: "text-image", imageUrl: PHOTO, content: "<p>x</p>", imagePosition: "right" } as ContentBlock,
    ]);
    expect(container.querySelector("img")!.getAttribute("sizes")).toBe(
      "(max-width: 767px) 100vw, (max-width: 1023px) 50vw, (max-width: 1279px) 432px, (max-width: 1535px) 496px, 560px"
    );
  });

  it("the header and the blocks share one container that grows to the site's 1280px", () => {
    const { container } = renderBlocks([]);
    const wide = Array.from(container.querySelectorAll("div")).filter(
      (el) => el.classList.contains("xl:max-w-6xl") && el.classList.contains("2xl:max-w-7xl")
    );
    expect(wide).toHaveLength(2);
  });
});
