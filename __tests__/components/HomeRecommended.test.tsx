/**
 * The home page's recommended products (app/components/home/HomeRecommended.tsx):
 * a few cards, 4 in a row from 900px and 2 below that. The words arrive as plain
 * text already split into brand, name and sub line (lib/homeCatalog.ts).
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

import HomeRecommended from "@/app/components/home/HomeRecommended";
import type { HomeRecommendedProduct } from "@/app/lib/homeCatalog";

afterEach(() => {
  cleanup();
  currentLang = "th";
});

const classesOf = (el: Element | null) => (el?.getAttribute("class") ?? "").split(/\s+/);

const item = (id: string, over: Partial<HomeRecommendedProduct> = {}): HomeRecommendedProduct => ({
  id,
  href: `/showcase/c-${id}`,
  image: `https://res.cloudinary.com/demo/image/upload/v1/${id}.jpg`,
  badge: false,
  brand: "OHAUS",
  name_th: `รุ่น ${id}`,
  name_en: `Model ${id}`,
  name_zh: `型号 ${id}`,
  sub_th: "เครื่องชั่งวิเคราะห์",
  sub_en: "Analytical balance",
  sub_zh: "分析天平",
  ...over,
});

describe("HomeRecommended", () => {
  it("renders nothing at all when there are no products", () => {
    const { container } = render(<HomeRecommended products={[]} />);
    expect(container.innerHTML).toBe("");
  });

  it("has a tint-ground section, the h2 สินค้าแนะนำ, and the link to /products on the right", () => {
    const { container } = render(<HomeRecommended products={[item("a")]} />);
    const section = container.querySelector("section")!;
    expect(classesOf(section)).toContain("bg-[var(--brand-tint)]");
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("สินค้าแนะนำ");
    const link = screen.getByRole("link", { name: /ดูสินค้าทั้งหมด/ });
    expect(link).toHaveAttribute("href", "/products");
    expect(classesOf(link)).toContain("min-h-11"); // 44px
    expect(link.parentElement).toBe(screen.getByRole("heading", { level: 2 }).parentElement);
  });

  it("is in the reader's language", () => {
    currentLang = "en";
    render(<HomeRecommended products={[item("a")]} />);
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("Recommended products");
    expect(screen.getByRole("link", { name: /View all products/ })).toHaveAttribute("href", "/products");
    cleanup();
    currentLang = "zh";
    render(<HomeRecommended products={[item("a")]} />);
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("推荐产品");
  });

  it("is a grid of 2 on a phone and 4 from 900px", () => {
    const { container } = render(<HomeRecommended products={[item("a"), item("b")]} />);
    const grid = container.querySelector("ul")!;
    expect(classesOf(grid)).toEqual(expect.arrayContaining(["grid", "grid-cols-2", "min-[900px]:grid-cols-4"]));
    // no other column count in between: 2, then 4
    expect(classesOf(grid).filter((c) => /grid-cols-/.test(c))).toEqual(["grid-cols-2", "min-[900px]:grid-cols-4"]);
  });

  it("every card is one link to its page, with the brand, the name and the sub line", () => {
    const { container } = render(<HomeRecommended products={[item("a"), item("b", { brand: "Mitutoyo" })]} />);
    const cards = container.querySelectorAll("li > a");
    expect(cards).toHaveLength(2);
    expect(cards[0]).toHaveAttribute("href", "/showcase/c-a");
    expect(cards[0]).toHaveTextContent("OHAUS");
    expect(cards[0]).toHaveTextContent("รุ่น a");
    expect(cards[0]).toHaveTextContent("เครื่องชั่งวิเคราะห์");
    expect(cards[1]).toHaveTextContent("Mitutoyo");
  });

  it("the name is an h3, under the section's h2", () => {
    render(<HomeRecommended products={[item("a"), item("b")]} />);
    expect(screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["รุ่น a", "รุ่น b"]);
  });

  it("takes the name and the sub line in the reader's language, falling back as localize() does", () => {
    currentLang = "en";
    const { container } = render(
      <HomeRecommended products={[item("a"), item("b", { name_en: "", sub_en: "" })]} />
    );
    const [one, two] = Array.from(container.querySelectorAll("li > a"));
    expect(one).toHaveTextContent("Model a");
    expect(one).toHaveTextContent("Analytical balance");
    // English is empty for this product: its Thai words, not blanks
    expect(two).toHaveTextContent("รุ่น b");
    expect(two).toHaveTextContent("เครื่องชั่งวิเคราะห์");
  });

  it("a product with no brand shows no brand line", () => {
    const { container } = render(<HomeRecommended products={[item("a", { brand: null })]} />);
    expect(container.querySelector("li > a")!.textContent).toBe("รุ่น aเครื่องชั่งวิเคราะห์");
  });

  it("the brand is orange text, the name navy, the sub line soft — from the colour variables", () => {
    render(<HomeRecommended products={[item("a")]} />);
    const brand = screen.getByText("OHAUS");
    expect(classesOf(brand)).toEqual(expect.arrayContaining(["text-[15px]", "font-bold", "text-[var(--brand-orange-text)]"]));
    const name = screen.getByRole("heading", { level: 3 });
    expect(classesOf(name)).toEqual(expect.arrayContaining(["text-[18px]", "font-bold", "text-[var(--brand-navy)]", "line-clamp-2"]));
    const sub = screen.getByText("เครื่องชั่งวิเคราะห์");
    expect(classesOf(sub)).toEqual(expect.arrayContaining(["text-base", "text-[var(--brand-text-soft)]", "line-clamp-2"]));
  });

  it("the name and the sub line break inside a narrow card instead of pushing the page sideways", () => {
    render(<HomeRecommended products={[item("a")]} />);
    expect(classesOf(screen.getByRole("heading", { level: 3 }))).toContain("wrap-break-word");
    expect(classesOf(screen.getByText("เครื่องชั่งวิเคราะห์"))).toContain("wrap-break-word");
    expect(classesOf(screen.getByText("OHAUS"))).toContain("wrap-break-word");
    expect(classesOf(screen.getByRole("heading", { level: 3 }).closest("li"))).toContain("min-w-0");
  });

  // "Defender™ 3000 Washdown - i-D33" broke inside the model name ("… - i-" / "D33"). text-balance
  // makes the two lines even, so the break lands between words; the two-line limit and the
  // break-anywhere rule for a very long word stay.
  it("the name breaks into two even lines (text-balance), keeping its two-line limit", () => {
    render(<HomeRecommended products={[item("a", { name_th: "Defender™ 3000 Washdown - i-D33" })]} />);
    expect(classesOf(screen.getByRole("heading", { level: 3 }))).toEqual(
      expect.arrayContaining(["text-balance", "line-clamp-2", "wrap-break-word"])
    );
  });
});

describe("HomeRecommended — the picture and the badge", () => {
  it("is a square, trimmed picture that sits inside its box (padding, object-contain)", () => {
    const { container } = render(<HomeRecommended products={[item("a")]} />);
    const img = container.querySelector("img")!;
    expect(img.getAttribute("src")).toContain("/e_trim/");
    expect(classesOf(img)).toEqual(expect.arrayContaining(["object-contain", "mix-blend-multiply"]));
    expect(classesOf(img).some((c) => /^(min-\[\d+px\]:)?p-\d/.test(c))).toBe(true);
    expect(classesOf(img.parentElement)).toEqual(expect.arrayContaining(["relative", "aspect-square"]));
  });

  // The section is 1440px wide at most (CONTENT_WIDTH), so a card is never wider than 325px:
  // (1360 - 3 gaps of 20) / 4. 25vw would say 480px on a 1920px screen.
  it("tells the browser the card's real width: 325px from 1440px, 25vw from 900px, 50vw below", () => {
    const { container } = render(<HomeRecommended products={[item("a")]} />);
    expect(container.querySelector("img")!.getAttribute("sizes")).toBe("(min-width: 1440px) 325px, (min-width: 900px) 25vw, 50vw");
  });

  it("the picture's name is read beside it, so it is not read twice", () => {
    const { container } = render(<HomeRecommended products={[item("a")]} />);
    expect(container.querySelector("img")!.getAttribute("alt")).toBe("");
  });

  it("a product with no picture has an empty square, not a broken image", () => {
    const { container } = render(<HomeRecommended products={[item("a", { image: "" })]} />);
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("li > a")).toBeInTheDocument();
  });

  it("puts Best Seller 🌟 top left over the picture when the product has the badge, as an orange pill with navy words", () => {
    const { container } = render(<HomeRecommended products={[item("a", { badge: true }), item("b")]} />);
    const badges = screen.getAllByText("Best Seller 🌟");
    expect(badges).toHaveLength(1);
    const [badge] = badges;
    expect(classesOf(badge)).toEqual(
      expect.arrayContaining(["absolute", "left-3", "top-3", "rounded-full", "bg-[var(--brand-orange)]", "font-bold", "text-[var(--brand-navy)]"])
    );
    const first = container.querySelectorAll("li")[0];
    expect(within(first as HTMLElement).queryByText("Best Seller 🌟")).toBe(badge);
    // inside the picture's box
    expect(badge.parentElement!.querySelector("img")).not.toBeNull();
    expect(container.textContent).not.toContain("สินค้าขายดี");
  });

  it("no badge for a product without one", () => {
    render(<HomeRecommended products={[item("a"), item("b")]} />);
    expect(screen.queryByText("Best Seller 🌟")).toBeNull();
  });
});

describe("HomeRecommended — how it is built", () => {
  const src = fs.readFileSync(path.resolve(__dirname, "../../app/components/home/HomeRecommended.tsx"), "utf8");

  it("uses the one content-width constant, not .section-wrapper, and the colour variables, not hex codes", () => {
    expect(src).toMatch(/CONTENT_WIDTH/);
    expect(src).not.toMatch(/section-wrapper/);
    expect(src).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });
});
