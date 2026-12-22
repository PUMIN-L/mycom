/**
 * /settings no longer shows "ประวัติการเข้าสู่ระบบ" (owner, 2026-12-22: "ไม่ได้ใช้").
 * The system still RECORDS every login (login_events, lib/loginEvents.ts) — the
 * new-device email's cap counts those rows — but the page neither shows a box
 * for them nor asks for them.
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

describe("/settings — no login-history box", () => {
  it("has no ประวัติการเข้าสู่ระบบ heading or text, and never asks for /api/auth/login-history", async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({}) }));
    vi.stubGlobal("fetch", fetchMock);
    render(<SettingsPage />);

    // The page has rendered (a box next to where the history sat is there)...
    expect(await screen.findByRole("button", { name: "ออกจากระบบอุปกรณ์อื่นทั้งหมด" })).toBeInTheDocument();
    // ...let the requests every section makes on mount go out.
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(screen.queryByRole("heading", { name: /ประวัติการเข้าสู่ระบบ/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/ประวัติการเข้าสู่ระบบ/)).not.toBeInTheDocument();
    expect(document.getElementById("login-history")).toBeNull();
    const asked = (fetchMock.mock.calls as unknown[][]).map(([url]) => String(url));
    expect(asked.some((url) => url.includes("login-history"))).toBe(false);
  });
});
