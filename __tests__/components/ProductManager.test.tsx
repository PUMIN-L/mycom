/**
 * The admin's product list on /products (app/components/ProductManager.tsx):
 * every product (hidden ones too) and every category (empty ones too), loaded
 * from the authenticated API and shown by the same <Products> the home page
 * used to carry the tools in.
 *
 * A failed load must say so — never an empty list that looks like "no products".
 */
import { render, screen, fireEvent, waitFor, cleanup, act } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("@/app/context/AuthContext", () => ({
  useAuth: () => ({ isLoggedIn: true }),
}));

import ProductManager from "@/app/components/ProductManager";
import type { ProductCategory, ProductData } from "@/app/lib/types";

const product = (id: string, categoryId: number, extra: Partial<ProductData> = {}): ProductData => ({
  id,
  categoryId,
  image: "/img.png",
  title_th: `สินค้า ${id}`,
  title_en: "",
  title_zh: "",
  desc_th: "รายละเอียด",
  desc_en: "",
  desc_zh: "",
  createdAt: "2026-01-01",
  isPublished: true,
  ...extra,
});
const CATEGORIES: ProductCategory[] = [
  { id: 1, name_th: "เครื่องชั่ง", name_en: "Scales", name_zh: "秤", sortOrder: 0 },
  { id: 2, name_th: "หมวดว่าง", name_en: "Empty", name_zh: "空", sortOrder: 1 },
];
const PRODUCTS: ProductData[] = [
  product("p1", 1),
  product("p2", 1, { isPublished: false, title_th: "สินค้าที่ซ่อน" }),
];
const MAP = { p1: "c-1" };

const answer = (body: unknown, status = 200) =>
  ({ ok: status < 400, status, json: async () => body }) as unknown as Response;

type Deferred = { promise: Promise<Response>; resolve: (r: Response) => void; reject: (e: unknown) => void };
function deferred(): Deferred {
  let resolve!: (r: Response) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<Response>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

let urls: string[];
/** What each of the two lists answers, per call; the last one repeats. */
let productAnswers: Array<() => Promise<Response>>;
let categoryAnswers: Array<() => Promise<Response>>;

function next(list: Array<() => Promise<Response>>) {
  return (list.length > 1 ? list.shift()! : list[0])();
}

beforeEach(() => {
  urls = [];
  productAnswers = [async () => answer(PRODUCTS)];
  categoryAnswers = [async () => answer(CATEGORIES)];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      urls.push(url);
      if (url === "/api/products") return next(productAnswers);
      if (url === "/api/products/categories") return next(categoryAnswers);
      return answer({});
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const FAILED = "โหลดรายการสินค้าไม่สำเร็จ";
const cardHrefs = (container: HTMLElement) =>
  Array.from(container.querySelectorAll("a[href^='/showcase']")).map((a) => a.getAttribute("href"));

describe("ProductManager — loading", () => {
  it("asks for both lists together, and shows a light skeleton until they come", async () => {
    const products = deferred();
    const categories = deferred();
    productAnswers = [() => products.promise];
    categoryAnswers = [() => categories.promise];

    const { container } = render(<ProductManager contentIdByProduct={MAP} />);

    // Both requests are out before either has answered.
    expect(urls.slice(0, 2).sort()).toEqual(["/api/products", "/api/products/categories"]);
    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(screen.queryByText(FAILED)).toBeNull();
    // Not an empty list that reads as "no products".
    expect(screen.queryByText("More products arriving soon")).toBeNull();

    await act(async () => {
      products.resolve(answer(PRODUCTS));
      categories.resolve(answer(CATEGORIES));
    });
    expect(await screen.findByText("สินค้า p1")).toBeInTheDocument();
    expect(container.querySelector('[aria-busy="true"]')).toBeNull();
    // Categories are asked for once: the product list's own refresh of its
    // products is the only other request, and it is for /api/products.
    expect(urls.filter((u) => u === "/api/products/categories")).toHaveLength(1);
  });

  it("shows a hidden product and an empty category, which the public page never does", async () => {
    render(<ProductManager contentIdByProduct={MAP} />);

    expect(await screen.findByText("สินค้าที่ซ่อน")).toBeInTheDocument();
    expect(screen.getByText("หมวดว่าง")).toBeInTheDocument();
    // The tools are there: a hidden product offers to be published, a shown one to be hidden.
    expect(screen.getByRole("button", { name: "เผยแพร่สินค้า / ยกเลิกการลบ" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "ซ่อนสินค้า" })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "แก้ไขหมวดหมู่" }).length).toBeGreaterThan(0);
    expect(screen.getByRole("link", { name: /สร้าง Product ใหม่/ })).toHaveAttribute("href", "/create-product");
  });

  it("is the list without its own title or its link to /products — it is on that page", async () => {
    render(<ProductManager contentIdByProduct={MAP} />);
    await screen.findByText("สินค้า p1");
    expect(screen.queryByRole("heading", { level: 2 })).toBeNull();
    expect(screen.queryByRole("link", { name: /ดูสินค้าทั้งหมดแยกตามหมวดหมู่/ })).toBeNull();
  });

  it("links a card straight to its content page, the rest to the gateway", async () => {
    const { container } = render(<ProductManager contentIdByProduct={MAP} />);
    await screen.findByText("สินค้า p1");
    expect(cardHrefs(container)).toEqual(["/showcase/c-1", "/showcase/product/p2"]);
  });
});

describe("ProductManager — a load that goes wrong", () => {
  const BAD: Array<[string, () => void]> = [
    [
      "a request that fails",
      () => {
        productAnswers = [async () => Promise.reject(new TypeError("Failed to fetch"))];
      },
    ],
    [
      "an answer that is not OK (500) for the products",
      () => {
        productAnswers = [async () => answer({ error: "boom" }, 500)];
      },
    ],
    [
      "an answer that is not OK (500) for the categories",
      () => {
        categoryAnswers = [async () => answer({ error: "boom" }, 500)];
      },
    ],
    [
      "products that are not a list",
      () => {
        productAnswers = [async () => answer({ error: "no list here" })];
      },
    ],
    [
      "categories that are not a list",
      () => {
        categoryAnswers = [async () => answer(null)];
      },
    ],
  ];

  it.each(BAD)("%s says so in Thai, offers ลองใหม่, and a retry shows the list", async (_label, breakIt) => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const good = [async () => answer(PRODUCTS)];
    const goodCategories = [async () => answer(CATEGORIES)];
    breakIt();
    // The first answer of each list is the broken one (or fine); the retry's is fine.
    productAnswers = [...productAnswers, ...good];
    categoryAnswers = [...categoryAnswers, ...goodCategories];

    render(<ProductManager contentIdByProduct={MAP} />);

    expect(await screen.findByText(FAILED)).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(FAILED);
    // Never a list that looks like "no products".
    expect(screen.queryByText("More products arriving soon")).toBeNull();
    expect(screen.queryByText("สินค้า p1")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "ลองใหม่" }));
    expect(await screen.findByText("สินค้า p1")).toBeInTheDocument();
    expect(screen.queryByText(FAILED)).toBeNull();
    expect(screen.queryByRole("button", { name: "ลองใหม่" })).toBeNull();
  });

  it("a retry that fails again shows the message again, not a blank list", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    productAnswers = [async () => answer({}, 500)];

    render(<ProductManager contentIdByProduct={MAP} />);
    fireEvent.click(await screen.findByRole("button", { name: "ลองใหม่" }));
    await waitFor(() => expect(urls.filter((u) => u === "/api/products").length).toBeGreaterThanOrEqual(2));
    expect(await screen.findByText(FAILED)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "ลองใหม่" })).toBeInTheDocument();
  });
});

describe("ProductManager — answers that arrive late", () => {
  it("unmounting before the answer arrives raises no error or warning", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const products = deferred();
    const categories = deferred();
    productAnswers = [() => products.promise];
    categoryAnswers = [() => categories.promise];

    const { unmount } = render(<ProductManager contentIdByProduct={MAP} />);
    unmount();

    // The answers arrive after the page has gone.
    await act(async () => {
      products.resolve(answer(PRODUCTS));
      categories.resolve(answer(CATEGORIES));
      await Promise.resolve();
    });
    // …and so does a failure.
    const lateFailure = deferred();
    productAnswers = [() => lateFailure.promise];
    const second = render(<ProductManager contentIdByProduct={MAP} />);
    second.unmount();
    await act(async () => {
      lateFailure.reject(new TypeError("Failed to fetch"));
      await Promise.resolve();
    });

    expect(error).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

  it("a slow answer to an earlier try never overwrites the newer list", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const slowProducts = deferred();
    // First try: the categories fail at once, the products are still on their way.
    productAnswers = [() => slowProducts.promise, async () => answer([product("new", 1, { title_th: "สินค้าใหม่" })])];
    categoryAnswers = [async () => Promise.reject(new TypeError("Failed to fetch")), async () => answer(CATEGORIES)];

    render(<ProductManager contentIdByProduct={MAP} />);
    fireEvent.click(await screen.findByRole("button", { name: "ลองใหม่" }));
    expect(await screen.findByText("สินค้าใหม่")).toBeInTheDocument();

    // The first try's products finally arrive, and are not the list on screen.
    await act(async () => {
      slowProducts.resolve(answer([product("old", 1, { title_th: "สินค้าเก่า" })]));
      await Promise.resolve();
    });
    expect(screen.getByText("สินค้าใหม่")).toBeInTheDocument();
    expect(screen.queryByText("สินค้าเก่า")).toBeNull();
  });
});
