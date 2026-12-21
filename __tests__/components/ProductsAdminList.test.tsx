/**
 * <Products> — the admin's own list on /products (loaded by ProductManager).
 * It used to be the home page's product list too; the home page now shows the
 * categories and the recommended products (components/home), so this list has
 * one user and one look: no section title above it, no link to the page it is
 * on, a small top padding because the page's heading sits right above it.
 */
import { render, screen, cleanup, act } from "@testing-library/react";
import { Suspense } from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import fs from "fs";
import path from "path";

let loggedIn = true;
vi.mock("@/app/context/AuthContext", () => ({
  useAuth: () => ({ isLoggedIn: loggedIn }),
}));

import Products from "@/app/components/Products";
import ProductsSkeleton from "@/app/components/ProductsSkeleton";
import type { ProductCategory, ProductData } from "@/app/lib/types";

const CATEGORIES: ProductCategory[] = [{ id: 1, name_th: "เครื่องชั่ง", name_en: "Scales", name_zh: "秤", sortOrder: 0 }];
const PRODUCT: ProductData = {
  id: "p1",
  categoryId: 1,
  image: "/img.png",
  title_th: "สินค้า p1",
  title_en: "",
  title_zh: "",
  desc_th: "",
  desc_en: "",
  desc_zh: "",
  createdAt: "2026-01-01",
  isPublished: true,
};

async function renderProducts(product: ProductData = PRODUCT) {
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, json: async () => [product] })));
  const dataPromise = Promise.resolve({ categories: CATEGORIES, products: [product] });
  let container!: HTMLElement;
  await act(async () => {
    ({ container } = render(
      <Suspense fallback={null}>
        <Products dataPromise={dataPromise} />
      </Suspense>,
    ));
    await dataPromise;
  });
  await screen.findAllByRole("heading", { level: 3 }); // the card's title
  return container;
}

const read = (file: string) => fs.readFileSync(path.resolve(__dirname, "../..", file), "utf8");
const classesOf = (el: Element | null) => (el?.getAttribute("class") ?? "").split(/\s+/);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  loggedIn = true;
});

describe("Products — the admin's list", () => {
  it("has no section title and no link to the page it is on", async () => {
    await renderProducts();
    expect(screen.queryByRole("heading", { level: 2 })).toBeNull();
    expect(screen.queryByText("สินค้าของเรา")).toBeNull();
    expect(screen.queryByRole("link", { name: /ดูสินค้าทั้งหมดแยกตามหมวดหมู่/ })).toBeNull();
    expect(screen.queryByRole("link", { name: /ดูสินค้าทั้งหมด/ })).toBeNull();
    // the only link to /products would be itself
    expect(document.querySelector("a[href='/products']")).toBeNull();
  });

  it("is no longer the target of /#products, but keeps the anchor its scroll code uses", async () => {
    const container = await renderProducts();
    expect(container.querySelector("#products")).toBeNull();
    expect(container.querySelector("#product-content")).not.toBeNull();
  });

  it("keeps the create button, on the left", async () => {
    await renderProducts();
    const create = screen.getByRole("link", { name: /สร้าง Product ใหม่/ });
    expect(create).toHaveAttribute("href", "/create-product");
    expect(create.parentElement!.className).toContain("justify-start");
    expect(create.parentElement!.className).not.toContain("justify-center");
    expect(create.parentElement!.className).not.toContain("text-center");
  });

  it("shows no create button to someone who is not logged in", async () => {
    loggedIn = false;
    await renderProducts();
    expect(screen.queryByRole("link", { name: /สร้าง Product ใหม่/ })).toBeNull();
  });

  it("starts close to what is above it — with real classes, not an inline style", async () => {
    const container = await renderProducts();
    const section = container.querySelector("section")!;
    expect(section.getAttribute("style")).toBeNull();
    expect(classesOf(section)).toEqual(expect.arrayContaining(["pt-6", "pb-16", "md:pb-32", "lg:pb-10"]));
    // no padding on top that the small one would have to fight
    expect(classesOf(section).filter((c) => /^(?:[a-z]+:)?(py|pt)-/.test(c))).toEqual(["pt-6"]);
  });

  it("keeps everything else: the search, the categories, the cards and their tools", async () => {
    await renderProducts();
    expect(screen.getByPlaceholderText("ค้นหาสินค้า...")).toBeInTheDocument();
    expect(screen.getByText("เครื่องชั่ง")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "ซ่อนสินค้า" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "แก้ไขหมวดหมู่" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Grid View" })).toBeInTheDocument();
  });

  it("has no `embedded` prop any more, and no translations of the home page's title", () => {
    expect(read("app/components/Products.tsx")).not.toMatch(/embedded/i);
    expect(read("app/components/ProductsSkeleton.tsx")).not.toMatch(/embedded/i);
    expect(read("app/components/ProductManager.tsx")).not.toMatch(/embedded/i);
    expect(read("app/components/Products.tsx")).not.toMatch(/translations\.products\b/);
  });
});

describe("Products — the English name and the picture's text join the lines with a space", () => {
  const TWO_PARAGRAPHS: ProductData = {
    ...PRODUCT,
    title_th: "<p>เครื่องวัดความหนา</p>",
    title_en: "<p>Mitutoyo</p><p>Thickness Gages</p>",
  };

  it("title attribute and visible text of the English line read 'Mitutoyo Thickness Gages', not 'MitutoyoThickness Gages'", async () => {
    await renderProducts(TWO_PARAGRAPHS);
    const english = await screen.findByText("Mitutoyo Thickness Gages");
    expect(english.getAttribute("title")).toBe("Mitutoyo Thickness Gages");
    expect(document.body.textContent).not.toContain("MitutoyoThickness");
  });

  it("the picture's alt is the title with a space where the lines were", async () => {
    const container = await renderProducts({ ...TWO_PARAGRAPHS, title_th: "<p>Mitutoyo</p><p>Thickness Gages</p>" });
    const img = container.querySelector("img")!;
    expect(img.getAttribute("alt")).toBe("Mitutoyo Thickness Gages");
  });

  it("an entity in a title is a character in the alt text and the English line", async () => {
    await renderProducts({ ...PRODUCT, title_th: "<p>ตู้อบ &amp; เตา</p>", title_en: "<p>Oven &amp; Furnace</p>" });
    expect(await screen.findByText("Oven & Furnace")).toBeInTheDocument();
  });
});

describe("ProductsSkeleton — the admin's list while it loads", () => {
  it("is the same box: no id, no title placeholder, the same small top padding, in classes", () => {
    const { container } = render(<ProductsSkeleton />);
    const section = container.querySelector("section")!;
    expect(section.getAttribute("aria-busy")).toBe("true");
    expect(section.id).toBe("");
    expect(section.getAttribute("style")).toBeNull();
    expect(section.querySelector(".w-64")).toBeNull();
    expect(classesOf(section)).toEqual(expect.arrayContaining(["pt-6", "pb-16", "md:pb-32", "lg:pb-10"]));
  });

  it("has the padding of the list, so nothing jumps when the list arrives", () => {
    const layout = (classes: string[]) => classes.filter((c) => /^(?:[a-z]+:)?(py|pt|pb)-/.test(c)).sort();
    const real = read("app/components/Products.tsx").match(/<section className="([^"]*)"/)![1].split(/\s+/);
    const { container } = render(<ProductsSkeleton />);
    expect(layout(classesOf(container.querySelector("section")))).toEqual(layout(real));
  });
});
