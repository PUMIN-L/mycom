/**
 * <Products embedded> — the list as the admin's tool on /products, where the
 * page already has its own heading and is the page the "all products" link
 * would lead to. Without the prop the home page renders as it always has.
 */
import { render, screen, cleanup, act } from "@testing-library/react";
import { Suspense } from "react";
import { describe, it, expect, vi, afterEach } from "vitest";

let loggedIn = true;
vi.mock("@/app/context/AuthContext", () => ({
  useAuth: () => ({ isLoggedIn: loggedIn }),
}));

import Products from "@/app/components/Products";
import ProductsSkeleton from "@/app/components/ProductsSkeleton";
import { translations } from "@/app/i18n/translations";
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

async function renderProducts(embedded?: boolean) {
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, json: async () => [PRODUCT] })));
  const dataPromise = Promise.resolve({ categories: CATEGORIES, products: [PRODUCT] });
  let container!: HTMLElement;
  await act(async () => {
    ({ container } = render(
      <Suspense fallback={null}>
        {embedded === undefined ? <Products dataPromise={dataPromise} /> : <Products dataPromise={dataPromise} embedded={embedded} />}
      </Suspense>,
    ));
    await dataPromise;
  });
  await screen.findByText("สินค้า p1");
  return container;
}

const TITLE = translations.products.title.th;
const CATALOG_LINK = translations.productPages.browseByCategory.th;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  loggedIn = true;
});

describe("Products — as the home page has always had it (no prop)", () => {
  it("has its section title, the link to /products, and the create button under them", async () => {
    const container = await renderProducts();
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent(TITLE);
    const link = screen.getByRole("link", { name: new RegExp(CATALOG_LINK) });
    expect(link).toHaveAttribute("href", "/products");
    const create = screen.getByRole("link", { name: /สร้าง Product ใหม่/ });
    expect(create).toHaveAttribute("href", "/create-product");
    expect(create.parentElement!.className).toContain("justify-center");
    const section = container.querySelector("section#products")!;
    expect(section.className).toContain("py-16");
    expect(section.className).toContain("md:py-32");
  });

  it("`embedded={false}` is the same as no prop", async () => {
    await renderProducts(false);
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent(TITLE);
    expect(screen.getByRole("link", { name: new RegExp(CATALOG_LINK) })).toBeInTheDocument();
  });
});

describe("Products — embedded", () => {
  it("has no section title and no link to the page it is on", async () => {
    await renderProducts(true);
    expect(screen.queryByRole("heading", { level: 2 })).toBeNull();
    expect(screen.queryByText(TITLE)).toBeNull();
    expect(screen.queryByRole("link", { name: new RegExp(CATALOG_LINK) })).toBeNull();
    expect(screen.queryByText(new RegExp(CATALOG_LINK))).toBeNull();
  });

  it("keeps the create button, on the left", async () => {
    await renderProducts(true);
    const create = screen.getByRole("link", { name: /สร้าง Product ใหม่/ });
    expect(create).toHaveAttribute("href", "/create-product");
    expect(create.parentElement!.className).not.toContain("justify-center");
    expect(create.parentElement!.className).not.toContain("text-center");
  });

  it("starts close to what is above it, not a whole section's padding down", async () => {
    const container = await renderProducts(true);
    const section = container.querySelector<HTMLElement>("section#products")!;
    // An inline style wins over the section's py-* classes at every width;
    // the bottom padding is left to them.
    expect(section.style.paddingTop).toBe("1.5rem");
    expect(section.style.paddingBottom).toBe("");
  });

  it("the home page's section has no inline padding at all (the classes decide)", async () => {
    const container = await renderProducts();
    expect(container.querySelector<HTMLElement>("section#products")!.getAttribute("style")).toBeNull();
  });

  it("keeps everything else: the search, the categories, the cards and their tools", async () => {
    await renderProducts(true);
    expect(screen.getByPlaceholderText("ค้นหาสินค้า...")).toBeInTheDocument();
    expect(screen.getByText("เครื่องชั่ง")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "ซ่อนสินค้า" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "แก้ไขหมวดหมู่" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Grid View" })).toBeInTheDocument();
  });

  it("shows no create button to someone who is not logged in", async () => {
    loggedIn = false;
    await renderProducts(true);
    expect(screen.queryByRole("link", { name: /สร้าง Product ใหม่/ })).toBeNull();
  });
});

describe("ProductsSkeleton — embedded", () => {
  it("is the same skeleton without the title placeholder and the section's big padding", () => {
    // The home page's own skeleton, as it was: an id, the big padding, a title placeholder.
    const plain = render(<ProductsSkeleton />);
    const plainSection = plain.container.querySelector("section")!;
    expect(plainSection.id).toBe("products");
    expect(plainSection.className).toContain("md:py-32");
    expect(plainSection.querySelector(".w-64")).not.toBeNull();
    expect(plainSection.getAttribute("style")).toBeNull();
    plain.unmount();

    const { container } = render(<ProductsSkeleton embedded />);
    const section = container.querySelector("section")!;
    expect(section.getAttribute("aria-busy")).toBe("true");
    // The same top padding as <Products embedded>, so nothing jumps on the swap.
    expect(section.style.paddingTop).toBe("1.5rem");
    expect(section.id).toBe("");
    expect(section.querySelector(".w-64")).toBeNull();
  });
});
