/**
 * /settings — a card near the top links to the quotation logo library (/settings/quotation-logo): after the page's
 * intro line, before the first form.
 */
import { render, screen } from "@testing-library/react";
import { describe, it, expect, vi, afterEach } from "vitest";
import SettingsPage from "@/app/settings/page";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/settings",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/app/context/AuthContext", () => ({
  useAuth: () => ({ isLoggedIn: true, isLoading: false }),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("/settings — the quotation logo card", () => {
  it("links to /settings/quotation-logo with its title and a line of explanation", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, json: async () => ({}) })));
    render(<SettingsPage />);

    const link = await screen.findByRole("link", { name: /โลโก้ใบเสนอราคา/ });
    expect(link).toHaveAttribute("href", "/settings/quotation-logo");
    expect(link).toHaveTextContent("โลโก้ใบเสนอราคา");
    expect(link).toHaveTextContent("อัปโหลดโลโก้ เลือกโลโก้ค่าเริ่มต้นของใบเสนอราคาใหม่");
  });

  it("sits after the intro line and before the first form", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, json: async () => ({}) })));
    render(<SettingsPage />);

    const link = await screen.findByRole("link", { name: /โลโก้ใบเสนอราคา/ });
    const intro = screen.getByText("การตั้งค่านี้เห็นได้เฉพาะผู้ดูแลระบบที่ login แล้วเท่านั้น");
    const firstForm = document.querySelector("form")!;
    expect(firstForm).not.toBeNull();
    // compareDocumentPosition(other) has the FOLLOWING bit when `other` comes after the node.
    expect(intro.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(link.compareDocumentPosition(firstForm) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
