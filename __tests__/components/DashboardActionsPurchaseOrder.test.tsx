/**
 * The admin panel's purchase-order cards (step P.4): the builder's card says what the page really does — print or download a PDF, there is no Excel — and
 * the saved POs have a card of their own, right after it, as the quotation's saved list has (/quotation/saved).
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

describe("admin panel — the purchase-order cards", () => {
  it("the builder's card leads to /purchase-order and describes PDF and print — no Excel", () => {
    render(<DashboardActions />);
    const card = cardTo("/purchase-order");
    expect(card.textContent).toContain("ใบสั่งซื้อ (Purchase Order)");
    expect(card.textContent).toContain("ออกใบสั่งซื้อให้ซัพพลายเออร์ พิมพ์หรือดาวน์โหลด PDF");
    expect(card.textContent).not.toContain("Excel");
  });

  it("the saved POs have a card: ใบสั่งซื้อที่บันทึกไว้ → /purchase-order/saved, with its description and the 📋 icon", () => {
    render(<DashboardActions />);
    const card = cardTo("/purchase-order/saved");
    expect(card).toBeDefined();
    expect(card.querySelector("h4")?.textContent).toBe("ใบสั่งซื้อที่บันทึกไว้");
    expect(card.querySelector("p")?.textContent).toBe("ค้นหา เปิดดู และลบใบสั่งซื้อที่บันทึกไว้");
    expect(card.textContent).toContain("📋");
  });

  it("the saved card comes right after the builder's card, in its colour family", () => {
    render(<DashboardActions />);
    const links = screen.getAllByRole("link").map((a) => a.getAttribute("href"));
    expect(links.indexOf("/purchase-order/saved")).toBe(links.indexOf("/purchase-order") + 1);
    const builder = cardTo("/purchase-order");
    const saved = cardTo("/purchase-order/saved");
    expect(saved.className).toContain("text-orange-600");
    expect(saved.querySelector("div")?.className).toContain("bg-orange-50");
    expect(builder.className).toContain("text-orange-600");
  });

  it("the other cards are still there: no card is lost to the new one", () => {
    render(<DashboardActions />);
    for (const href of ["/quotation/saved", "/suppliers", "/settings", "/service-job/saved"]) {
      expect(cardTo(href)).toBeDefined();
    }
  });
});
