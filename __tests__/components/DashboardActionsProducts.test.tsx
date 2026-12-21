/**
 * The admin panel's "จัดการสินค้าหน้าเว็บ" card. The product tools (hide /
 * publish, reorder, rename a category, edit, delete) live on /products, so the
 * hub needs a way in: a card straight before "จัดการสเปคสินค้า" (which is a
 * different thing: the spec texts of a product, for the quotation).
 */
import { render, screen } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/adminpanel",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/app/context/AuthContext", () => ({
  useAuth: () => ({ isLoggedIn: true, isLoading: false, user: { username: "admin", userId: "u1" }, logout: vi.fn() }),
}));

import DashboardActions from "@/app/adminpanel/DashboardActions";

const cardTo = (href: string) => screen.getAllByRole("link").find((a) => a.getAttribute("href") === href)!;
const hrefs = () => screen.getAllByRole("link").map((a) => a.getAttribute("href"));

describe("admin panel — the web-page products card", () => {
  it("leads to /products and says what it is for", () => {
    render(<DashboardActions />);
    const card = cardTo("/products");
    expect(card).toBeDefined();
    expect(card.querySelector("h4")?.textContent).toBe("จัดการสินค้าหน้าเว็บ");
    expect(card.querySelector("p")?.textContent).toBe("เพิ่ม แก้ไข ซ่อน เรียงลำดับสินค้าและหมวดหมู่ที่ลูกค้าเห็น");
    expect(card.textContent).toContain("🛍️");
  });

  it("comes straight before จัดการสเปคสินค้า, which stays where it was", () => {
    render(<DashboardActions />);
    const list = hrefs();
    expect(list.indexOf("/product-specs")).toBe(list.indexOf("/products") + 1);
    expect(cardTo("/product-specs").querySelector("h4")?.textContent).toBe("จัดการสเปคสินค้า");
  });

  it("is rose, a tone no other card uses, in the same pattern as the rest", () => {
    render(<DashboardActions />);
    const card = cardTo("/products");
    expect(card.className).toContain("text-rose-600");
    expect(card.className).toContain("hover:border-rose-400");
    expect(card.className).toContain("hover:shadow-rose-100");
    expect(card.querySelector("div")?.className).toContain("bg-rose-50");
    const others = screen.getAllByRole("link").filter((a) => a !== card && a.querySelector("h4"));
    expect(others.length).toBeGreaterThan(5);
    for (const other of others) expect(other.className).not.toContain("rose");
  });

  it("takes no card away from its neighbours", () => {
    render(<DashboardActions />);
    for (const href of ["/dashboard", "/documents", "/customers", "/suppliers", "/settings", "/product-specs", "/purchase-order"]) {
      expect(hrefs(), href).toContain(href);
    }
  });
});
