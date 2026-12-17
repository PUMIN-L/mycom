/**
 * /contact now reads the product catalog, to decorate the page with product
 * photos (pickContactPhotos): cached like /products (revalidate = 60), and
 * when the catalog cannot be read the photos simply do not appear.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { Children, isValidElement, type ReactElement, type ReactNode } from "react";
import fs from "fs";
import path from "path";

vi.mock("@/app/lib/getProductsData", () => ({ getProductsData: vi.fn() }));
vi.mock("@/app/lib/companyInfo", () => ({
  getCompanyInfo: vi.fn(async () => ({ email: "info@example.com", phone: "02-000-0000", address: "นนทบุรี" })),
}));
vi.mock("@/app/lib/settingsStore", () => ({ isMaintenanceMode: vi.fn(async () => false) }));

import ContactPage, { revalidate } from "@/app/contact/page";
import Contact from "@/app/components/Contact";
import { getProductsData } from "@/app/lib/getProductsData";
import type { ProductData } from "@/app/lib/types";

const source = fs.readFileSync(path.resolve(__dirname, "../../app/contact/page.tsx"), "utf8");

const product = (id: string, over: Partial<ProductData> = {}): ProductData => ({
  id,
  categoryId: 1,
  image: `https://res.cloudinary.com/demo/image/upload/v1/${id}.jpg`,
  title_th: `<p>เครื่อง ${id}</p>`,
  title_en: "",
  title_zh: "",
  desc_th: "",
  desc_en: "",
  desc_zh: "",
  createdAt: "2026-01-01",
  ...over,
});

/** The first element of `type` anywhere under `node`. */
function findElement(node: ReactNode, type: unknown): ReactElement<Record<string, unknown>> | null {
  if (!isValidElement(node)) return null;
  const element = node as ReactElement<Record<string, unknown>>;
  if (element.type === type) return element;
  for (const child of Children.toArray(element.props.children as ReactNode)) {
    const found = findElement(child, type);
    if (found) return found;
  }
  return null;
}

beforeEach(() => {
  vi.mocked(getProductsData).mockReset();
});

describe("the /contact page passes product photos to the Contact section", () => {
  it("is cached like /products: revalidate = 60", () => {
    expect(revalidate).toBe(60);
    expect(source).toMatch(/export const revalidate = 60;/);
  });

  it("reads the catalog with getProductsData and picks with pickContactPhotos (source)", () => {
    expect(source).toMatch(/import \{[^}]*\bgetProductsData\b[^}]*\} from ["'][^"']*getProductsData["']/);
    expect(source).toMatch(/import \{[^}]*\bpickContactPhotos\b[^}]*\} from ["'][^"']*contactShowcase["']/);
    expect(source).toMatch(/photos=\{/);
  });

  it("hands the Contact section the best-seller-first photos, linked to their pages", async () => {
    vi.mocked(getProductsData).mockResolvedValue({
      categories: [],
      products: [
        product("a"),
        product("b", { bestSellerRank: 1 }),
        product("c"),
        product("d"),
      ],
      contentIdByProduct: { b: "content-b" },
    });
    const page = await ContactPage();
    const contact = findElement(page, Contact);
    expect(contact).not.toBeNull();
    const photos = contact!.props.photos as { id: string; href: string }[];
    expect(photos.map((p) => p.id)).toEqual(["b", "a", "c"]); // a row of three of the four
    expect(photos[0].href).toBe("/showcase/content-b");
    expect(photos[1].href).toBe("/showcase/product/a");
  });

  it("still passes the company's email, phone and address", async () => {
    vi.mocked(getProductsData).mockResolvedValue({ categories: [], products: [], contentIdByProduct: {} });
    const contact = findElement(await ContactPage(), Contact)!;
    expect(contact.props.email).toBe("info@example.com");
    expect(contact.props.phone).toBe("02-000-0000");
    expect(contact.props.address).toBe("นนทบุรี");
  });

  it("passes no photos when the catalog is empty (getProductsData's answer to a database failure)", async () => {
    vi.mocked(getProductsData).mockResolvedValue({ categories: [], products: [], contentIdByProduct: {} });
    const contact = findElement(await ContactPage(), Contact)!;
    expect(contact.props.photos).toEqual([]);
  });

  it("keeps the breadcrumb JSON-LD and the metadata", () => {
    expect(source).toContain('"@type": "BreadcrumbList"');
    expect(source).toContain('path: "/contact"');
  });
});
