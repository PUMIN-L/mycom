/**
 * /showcase/product/[productId] for a product with no content yet. Its title
 * is rich text and used to be printed as a string — "<p>…</p>", tags and all.
 * The productId fallback (a hidden product) comes from the URL, so it must stay
 * a text node, never HTML.
 */
import { render, cleanup } from "@testing-library/react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { LINE_URL, LINE_QR_IMAGE } from "@/app/lib/contact";

vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/app/lib/contentStore", () => ({ getContentByProductId: vi.fn(async () => null) }));
const getProduct = vi.fn();
vi.mock("@/app/lib/productStore", () => ({
  getProduct: (...args: unknown[]) => getProduct(...args),
  isProductPublic: (p: { isPublished?: boolean }) => p.isPublished !== false,
}));
const getSession = vi.fn();
vi.mock("@/app/lib/session", () => ({ getSession: () => getSession() }));

import ProductContentGateway from "@/app/showcase/product/[productId]/page";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

async function renderGateway(productId: string) {
  return render(await ProductContentGateway({ params: Promise.resolve({ productId }) }));
}

describe("product gateway — a visitor with no content to see gets the LINE Official Account", () => {
  it("offers its QR image and its add-friend link, and never the old personal LINE ID", async () => {
    getSession.mockResolvedValue(null);
    getProduct.mockResolvedValue({ id: "p1", title_th: "ตู้อบ", isPublished: true });
    const { container } = await renderGateway("p1");

    expect(container.textContent).toContain("สอบถามข้อมูลเพิ่มเติมได้ที่ LINE Official");

    const qr = container.querySelector("img[alt='LINE Official QR Code']") as HTMLImageElement;
    expect(qr.getAttribute("src")).toContain(LINE_QR_IMAGE);
    expect(qr.getAttribute("src")).not.toContain("/_next/image");

    // Both the QR and the text link go to the same place, in a new tab.
    const links = Array.from(container.querySelectorAll("a")).filter((a) => a.getAttribute("href") === LINE_URL);
    expect(links).toHaveLength(2);
    for (const a of links) {
      expect(a).toHaveAttribute("target", "_blank");
      expect(a.getAttribute("rel")).toContain("noopener");
    }
    expect(links[1].textContent).toContain("เพิ่มเพื่อน LINE Official");

    expect(container.innerHTML).not.toMatch(/puminkmutnb|line:\/\//);
  });
});

describe("product gateway — the way back", () => {
  // The home page no longer lists the products (it shows the categories and a
  // few recommended ones): "back to the products" is the catalog page.
  it.each([
    ["a visitor", null],
    ["an admin", { userId: "1", username: "admin" }],
  ])("%s: ← กลับไปหน้าสินค้า goes to /products, not to the home page's section", async (_who, session) => {
    getSession.mockResolvedValue(session);
    getProduct.mockResolvedValue({ id: "p1", title_th: "ตู้อบ", isPublished: true });
    const { container } = await renderGateway("p1");
    const back = Array.from(container.querySelectorAll("a")).find((a) => a.textContent?.includes("กลับไปหน้าสินค้า"))!;
    expect(back.getAttribute("href")).toBe("/products");
    expect(container.querySelector("a[href='/#products']")).toBeNull();
  });
});

describe("product gateway — the product's title", () => {
  it("shows a visible product's rich title as text, not as its tags", async () => {
    getSession.mockResolvedValue(null);
    getProduct.mockResolvedValue({ id: "p1", title_th: "<p>ตู้อบ &amp; เตา</p><p>รุ่น X</p>", isPublished: true });
    const { container } = await renderGateway("p1");
    const title = container.querySelector(".rich-text") as HTMLElement;
    expect(title.innerHTML).toBe("ตู้อบ &amp; เตา<br>รุ่น X");
    expect(container.textContent).not.toContain("<p>");
  });

  it("prints the productId from the URL as text — markup in it never becomes HTML", async () => {
    getSession.mockResolvedValue(null);
    getProduct.mockResolvedValue(undefined);
    const evil = '<img src=x onerror="alert(1)">';
    const { container } = await renderGateway(evil);
    expect(container.querySelector("img[src='x']")).toBeNull();
    expect(container.textContent).toContain(evil);
  });
});
