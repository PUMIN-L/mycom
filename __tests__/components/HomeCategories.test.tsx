/**
 * The home page's category sheet (app/components/home/HomeCategories.tsx): the
 * site's own categories, a search box, and a navy cell to all the products.
 * Every link is in the HTML from the start; on a phone only the first eight are
 * shown until a button opens the rest.
 */
import { render, screen, fireEvent, cleanup, within } from "@testing-library/react";
import { describe, it, expect, vi, afterEach } from "vitest";
import fs from "fs";
import path from "path";

let currentLang: "th" | "en" | "zh" = "th";
let loggedIn = false;
vi.mock("@/app/i18n/LanguageContext", () => ({
  useLanguage: () => ({ lang: currentLang, setLang: vi.fn() }),
  useT: () => (o: Record<"th" | "en" | "zh", string> | undefined) => {
    if (!o) return "";
    if (currentLang === "zh") return o.zh || o.en || o.th;
    if (currentLang === "en") return o.en || o.th;
    return o.th || o.en || o.zh;
  },
}));
vi.mock("@/app/context/AuthContext", () => ({
  useAuth: () => ({ isLoggedIn: loggedIn }),
}));

import HomeCategories from "@/app/components/home/HomeCategories";
import type { HomeCategory } from "@/app/lib/homeCatalog";

afterEach(() => {
  cleanup();
  currentLang = "th";
  loggedIn = false;
});

const classesOf = (el: Element | null) => (el?.getAttribute("class") ?? "").split(/\s+/);

const category = (i: number, over: Partial<HomeCategory> = {}): HomeCategory => ({
  id: i,
  path: `/products/${i}-cat-${i}`,
  name_th: `หมวด ${i}`,
  name_en: `Category ${i}`,
  name_zh: `分类 ${i}`,
  image: `https://res.cloudinary.com/demo/image/upload/v1/c${i}.jpg`,
  ...over,
});
const many = (n: number) => Array.from({ length: n }, (_, i) => category(i + 1));

const section = (container: HTMLElement) => container.querySelector("section#products")!;
/** The category cells (links to /products/…), in page order. */
const cells = (container: HTMLElement) =>
  Array.from(container.querySelectorAll<HTMLAnchorElement>("a[href^='/products/']"));
const navy = (container: HTMLElement) => container.querySelector<HTMLAnchorElement>("a[href='/products']")!;
const showAll = (n: number) => screen.queryByRole("button", { name: `ดูครบทั้ง ${n} หมวด` });

describe("HomeCategories — the top of the section", () => {
  it("is the section the menu links to (/#products), under the fixed bar", () => {
    const { container } = render(<HomeCategories categories={many(23)} productCount={75} />);
    expect(section(container)).not.toBeNull();
    expect(classesOf(section(container))).toEqual(expect.arrayContaining(["scroll-mt-20", "md:scroll-mt-24"]));
  });

  it("has the h2 and the line with the number of products — and no number of brands", () => {
    render(<HomeCategories categories={many(23)} productCount={75} />);
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("หมวดหมู่สินค้า");
    const lead = screen.getByText("เครื่องมือวัดและเครื่องทดสอบ 75 รายการ");
    expect(lead).toBeInTheDocument();
    expect(lead.textContent).not.toContain("แบรนด์");
    expect(lead.textContent).not.toMatch(/\b18\b/);
  });

  it("the line is balanced, so a phone does not leave one word alone on the second row", () => {
    render(<HomeCategories categories={many(23)} productCount={75} />);
    expect(classesOf(screen.getByText("เครื่องมือวัดและเครื่องทดสอบ 75 รายการ"))).toContain("text-balance");
  });

  it("the search box is level with the heading on a wide screen, not with the line under it", () => {
    const { container } = render(<HomeCategories categories={many(23)} productCount={75} />);
    // the form sits in the box that carries the list of products (HomeSearch), and that box in the row
    const top = screen.getByRole("search").parentElement!.parentElement!;
    expect(classesOf(top)).toEqual(expect.arrayContaining(["min-[1000px]:flex-row", "min-[1000px]:items-start"]));
    expect(classesOf(top)).not.toContain("min-[1000px]:items-end");
    expect(top.contains(screen.getByRole("heading", { level: 2 }))).toBe(true);
    expect(container.querySelector("section")!.contains(top)).toBe(true);
  });

  it("has the search box, which goes to /products", () => {
    render(<HomeCategories categories={many(23)} productCount={75} />);
    const search = screen.getByRole("search");
    expect(search).toHaveAttribute("action", "/products");
    expect(within(search).getByRole("searchbox")).toHaveAttribute("name", "q");
  });

  it("has ONE search form, in the box that opens the list of products under it, with the widths it always had", () => {
    render(<HomeCategories categories={many(23)} productCount={75} />);
    expect(screen.getAllByRole("search")).toHaveLength(1);
    const search = screen.getByRole("search");
    const carrier = search.parentElement!;
    expect(classesOf(carrier)).toEqual(
      expect.arrayContaining(["relative", "w-full", "max-w-[560px]", "min-[1000px]:w-[480px]", "min-[1000px]:shrink-0"])
    );
    expect(classesOf(search)).toContain("w-full");
    // nothing of the list is there before the box is used
    expect(carrier.querySelector("ul")).toBeNull();
    expect(within(carrier).queryAllByRole("link")).toEqual([]);
  });

  it("is in the reader's language", () => {
    currentLang = "en";
    render(<HomeCategories categories={many(23)} productCount={75} />);
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("Product categories");
    expect(screen.getByText("75 measuring and testing instruments")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Show all 23 categories" })).toBeInTheDocument();
    cleanup();

    currentLang = "zh";
    render(<HomeCategories categories={many(23)} productCount={75} />);
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("产品分类");
    expect(screen.getByText("75 款测量与测试仪器")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "显示全部 23 个分类" })).toBeInTheDocument();
  });

  it("never counts the brands, in any language", () => {
    for (const lang of ["th", "en", "zh"] as const) {
      currentLang = lang;
      const { container } = render(<HomeCategories categories={many(23)} productCount={75} />);
      expect(container.textContent).not.toMatch(/แบรนด์|brands?\b|品牌/i);
      cleanup();
    }
  });

  it("never says สินค้าขายดี, and never the LINE ID", () => {
    const { container } = render(<HomeCategories categories={many(23)} productCount={75} />);
    expect(container.textContent).not.toContain("สินค้าขายดี");
    expect(container.innerHTML).not.toMatch(/598bhfvv|@\w*line/i);
  });
});

describe("HomeCategories — the admin's way to the tools", () => {
  it("a visitor has no link to them", () => {
    render(<HomeCategories categories={many(5)} productCount={20} />);
    expect(screen.queryByRole("link", { name: "จัดการสินค้า" })).toBeNull();
  });

  it("a logged-in admin gets a quiet link to /products, beside the heading", () => {
    loggedIn = true;
    render(<HomeCategories categories={many(5)} productCount={20} />);
    const link = screen.getByRole("link", { name: "จัดการสินค้า" });
    expect(link).toHaveAttribute("href", "/products");
    const heading = screen.getByRole("heading", { level: 2 });
    expect(link.parentElement).toBe(heading.parentElement);
  });
});

describe("HomeCategories — the cells", () => {
  it("is one link per category, to its page, in the order given, with every one in the HTML", () => {
    const { container } = render(<HomeCategories categories={many(23)} productCount={75} />);
    expect(cells(container).map((a) => a.getAttribute("href"))).toEqual(many(23).map((c) => c.path));
  });

  it("shows the name in the reader's language, and the English name under it when it differs", () => {
    const { container } = render(
      <HomeCategories categories={[category(1, { name_th: "เครื่องชั่ง", name_en: "Balances" })]} productCount={3} />
    );
    const [cell] = cells(container);
    expect(cell).toHaveTextContent("เครื่องชั่ง");
    expect(cell).toHaveTextContent("Balances");
  });

  it("no English line when the reader reads English, or when the two names are the same", () => {
    currentLang = "en";
    const { container } = render(
      <HomeCategories categories={[category(1, { name_th: "เครื่องชั่ง", name_en: "Balances" })]} productCount={3} />
    );
    expect(cells(container)[0].textContent).toBe("Balances");
    cleanup();

    currentLang = "th";
    const same = render(
      <HomeCategories categories={[category(1, { name_th: "Colorimeter", name_en: "colorimeter" })]} productCount={3} />
    );
    expect(cells(same.container)[0].textContent).toBe("Colorimeter");
    cleanup();

    // A Thai name that is missing falls back to the English one, which is then not said twice.
    const fallback = render(
      <HomeCategories categories={[category(1, { name_th: "", name_en: "Balances" })]} productCount={3} />
    );
    expect(cells(fallback.container)[0].textContent).toBe("Balances");
  });

  it("the picture is trimmed, decorative (the name is beside it), and left out when there is none", () => {
    const { container } = render(
      <HomeCategories categories={[category(1), category(2, { image: "" })]} productCount={3} />
    );
    const [withPicture, without] = cells(container);
    const img = withPicture.querySelector("img")!;
    expect(img.getAttribute("alt")).toBe("");
    expect(img.getAttribute("src")).toContain("/e_trim/");
    expect(classesOf(img)).toEqual(expect.arrayContaining(["object-contain", "mix-blend-multiply"]));
    expect(without.querySelector("img")).toBeNull();
  });

  it("the picture box is 60px on a phone and 84px from 760px", () => {
    const { container } = render(<HomeCategories categories={[category(1)]} productCount={3} />);
    const box = cells(container)[0].querySelector("img")!.parentElement!;
    expect(classesOf(box)).toEqual(
      expect.arrayContaining(["h-[60px]", "w-[60px]", "min-[760px]:h-[84px]", "min-[760px]:w-[84px]"])
    );
  });

  it("a long name cannot push the page sideways at 360px", () => {
    const long = "เครื่องทดสอบความทนทานต่อการเปลี่ยนแปลงอุณหภูมิและความชื้นอย่างรวดเร็วสำหรับวัสดุบรรจุภัณฑ์";
    const { container } = render(
      <HomeCategories
        categories={[category(1, { name_th: long, name_en: "Rapid-Temperature-Change-Humidity-Chamber-For-Packaging-Materials-ABCDEFGHIJKLMNOPQRSTUVWXYZ" })]}
        productCount={3}
      />
    );
    const cell = cells(container)[0];
    expect(classesOf(cell)).toContain("min-w-0");
    const textBox = cell.querySelector("img")!.parentElement!.nextElementSibling!;
    expect(classesOf(textBox)).toContain("min-w-0");
    for (const line of Array.from(textBox.children)) expect(classesOf(line)).toContain("wrap-break-word");
  });

  it("is a bordered panel of cells divided by thin lines, all rows one height", () => {
    const { container } = render(<HomeCategories categories={many(23)} productCount={75} />);
    const grid = cells(container)[0].parentElement!;
    expect(classesOf(grid)).toEqual(
      expect.arrayContaining([
        "grid",
        "auto-rows-fr",
        "gap-px",
        "overflow-hidden",
        "rounded-[14px]",
        "border",
        "border-[var(--brand-line)]",
        "bg-[var(--brand-line)]",
        "grid-cols-1",
        "min-[760px]:grid-cols-2",
        "min-[900px]:grid-cols-3",
        "min-[1160px]:grid-cols-4",
      ])
    );
    expect(grid.contains(navy(container))).toBe(true);
    expect(classesOf(cells(container)[0])).toContain("bg-white");
  });
});

describe("HomeCategories — the navy cell", () => {
  it("is the last cell, a link to /products with the words, the count and the arrow", () => {
    const { container } = render(<HomeCategories categories={many(23)} productCount={75} />);
    const cell = navy(container);
    expect(cell.parentElement!.lastElementChild).toBe(cell);
    expect(cell).toHaveTextContent("ดูสินค้าทั้งหมด");
    expect(cell).toHaveTextContent("75 รายการ");
    expect(cell.querySelector("svg")).not.toBeNull();
    expect(classesOf(cell)).toContain("bg-[var(--brand-navy)]");
  });

  it.each([
    [23, [1, 1, 1]],
    [24, [2, 3, 4]],
    [22, [2, 2, 2]],
    [20, [2, 1, 4]],
  ])("with %i categories it spans %j of 2, 3 and 4 columns, so it fills the row", (count, [two, three, four]) => {
    const { container } = render(<HomeCategories categories={many(count)} productCount={75} />);
    expect(classesOf(navy(container))).toEqual(
      expect.arrayContaining([
        `min-[760px]:col-span-${two}`,
        `min-[900px]:col-span-${three}`,
        `min-[1160px]:col-span-${four}`,
      ])
    );
    // one column on a phone: no span of its own
    expect(classesOf(navy(container)).filter((c) => /^col-span-/.test(c))).toEqual([]);
  });
});

describe("HomeCategories — a phone shows eight, the rest open on a button", () => {
  it("hides the ninth category on, and everything after it, with a class — the links stay in the HTML", () => {
    const { container } = render(<HomeCategories categories={many(23)} productCount={75} />);
    const all = cells(container);
    expect(all).toHaveLength(23);
    for (const cell of all.slice(0, 8)) expect(classesOf(cell)).not.toContain("hidden");
    for (const cell of all.slice(8)) {
      expect(classesOf(cell)).toContain("hidden");
      expect(classesOf(cell)).toContain("min-[760px]:flex"); // wider screens get them all
    }
  });

  it("hides the navy cell on a phone too, until the rest are open", () => {
    const { container } = render(<HomeCategories categories={many(23)} productCount={75} />);
    expect(classesOf(navy(container))).toEqual(expect.arrayContaining(["hidden", "min-[760px]:flex"]));
  });

  it("has the button, only on a phone, closed", () => {
    render(<HomeCategories categories={many(23)} productCount={75} />);
    const button = showAll(23)!;
    expect(button).toHaveAttribute("aria-expanded", "false");
    expect(classesOf(button)).toContain("min-[760px]:hidden");
    expect(classesOf(button)).toContain("min-h-[52px]");
  });

  it("opens the rest in place, the button goes away, the navy cell shows, and focus lands on the ninth link", () => {
    const { container } = render(<HomeCategories categories={many(23)} productCount={75} />);
    fireEvent.click(showAll(23)!);

    expect(showAll(23)).toBeNull();
    const all = cells(container);
    for (const cell of all) expect(classesOf(cell)).not.toContain("hidden");
    expect(classesOf(navy(container))).not.toContain("hidden");
    expect(document.activeElement).toBe(all[8]);
  });

  it("the button's state is exposed while it is there (aria-expanded) and it is a real button", () => {
    render(<HomeCategories categories={many(9)} productCount={10} />);
    const button = screen.getByRole("button", { name: "ดูครบทั้ง 9 หมวด" });
    expect(button.tagName).toBe("BUTTON");
    expect(button).toHaveAttribute("type", "button");
    expect(button).toHaveAttribute("aria-expanded", "false");
  });

  it.each([1, 5, 8])("with %i categories there is no button and nothing is hidden", (count) => {
    const { container } = render(<HomeCategories categories={many(count)} productCount={10} />);
    expect(screen.queryByRole("button", { name: /ดูครบทั้ง/ })).toBeNull(); // the search box has its own button
    for (const cell of cells(container)) expect(classesOf(cell)).not.toContain("hidden");
    expect(classesOf(navy(container))).not.toContain("hidden");
  });
});

describe("HomeCategories — no categories (the database could not be read)", () => {
  it("shows the heading, the search and one full-width navy cell with no count", () => {
    const { container } = render(<HomeCategories categories={[]} productCount={0} />);
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("หมวดหมู่สินค้า");
    expect(screen.getByRole("search")).toBeInTheDocument();
    expect(cells(container)).toEqual([]);
    const cell = navy(container);
    expect(cell).toHaveTextContent("ดูสินค้าทั้งหมด");
    expect(classesOf(cell)).toContain("col-span-full");
    expect(classesOf(cell).filter((c) => /col-span-\d/.test(c))).toEqual([]);
    expect(classesOf(cell)).not.toContain("hidden");
    expect(container.textContent).not.toMatch(/\b0\s*รายการ/);
    expect(container.textContent).not.toContain("0 รายการ");
    expect(screen.queryByRole("button", { name: /ดูครบทั้ง/ })).toBeNull(); // the search box has its own button
  });
});

describe("HomeCategories — how it is built", () => {
  const src = fs.readFileSync(path.resolve(__dirname, "../../app/components/home/HomeCategories.tsx"), "utf8");

  it("the section tag reads the way MobileLayout's check reads it, with no comment text next to it", () => {
    const tag = src.match(/<section id="products" className="([^"]*)"/);
    expect(tag).not.toBeNull();
    expect(tag![1].split(/\s+/)).toEqual(expect.arrayContaining(["scroll-mt-20", "md:scroll-mt-24"]));
  });

  it("does not count the brands: no BRANDS import, no {b} placeholder", () => {
    expect(src).not.toMatch(/BRANDS|lib\/brands/);
    expect(src).not.toMatch(/\{b\}/);
  });

  it("uses HomeSearch for the box (the form with its list), not the bare form", () => {
    expect(src).toMatch(/import HomeSearch from "\.\/HomeSearch"/);
    expect(src).toMatch(/<HomeSearch\b/);
    expect(src).not.toMatch(/CatalogSearchForm/);
  });

  it("uses the one content-width constant, not .section-wrapper, and the colour variables, not hex codes", () => {
    expect(src).toMatch(/CONTENT_WIDTH/);
    expect(src).not.toMatch(/section-wrapper/);
    expect(src).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });
});
