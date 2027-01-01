/**
 * The admin's reminder that maintenance mode is on. It was a box at the top
 * right that covered real buttons; it is now one slim line at the bottom edge.
 */
import { render, screen, cleanup } from "@testing-library/react";
import { act } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const auth = { isLoggedIn: true, isLoading: false };
vi.mock("@/app/context/AuthContext", () => ({ useAuth: () => auth }));

import MaintenanceBanner from "@/app/components/MaintenanceBanner";

const WORDS = "⚠️ โหมดปรับปรุงเว็บไซต์เปิดอยู่ · ผู้ใช้ทั่วไปไม่เห็นเว็บ";

let fetchMock: ReturnType<typeof vi.fn>;
function stubFetch(enabled: boolean) {
  fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({ enabled }) }) as unknown as Response);
  vi.stubGlobal("fetch", fetchMock);
}
// Lets the fetch and the state update after it settle.
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

beforeEach(() => {
  auth.isLoggedIn = true;
  auth.isLoading = false;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("MaintenanceBanner", () => {
  it("shows a logged-in admin one line with the words, as a status", async () => {
    stubFetch(true);
    render(<MaintenanceBanner />);
    await settle();
    const banner = screen.getByRole("status");
    expect(banner.textContent).toBe(WORDS);
  });

  it("sits slim at the bottom centre, under the bars and dialogs, and is not clickable or printed", async () => {
    stubFetch(true);
    render(<MaintenanceBanner />);
    await settle();
    const banner = screen.getByRole("status");
    const classes = banner.className.split(/\s+/);
    for (const name of [
      "fixed", "bottom-1", "left-1/2", "-translate-x-1/2", "z-30", "whitespace-nowrap",
      "pointer-events-none", "print:hidden", "text-xs", "bg-amber-50",
    ]) {
      expect(classes).toContain(name);
    }
    expect(banner.className).not.toMatch(/top-|right-|opacity-|z-\[100\]/);
    // Not dismissable.
    expect(banner.querySelector("button")).toBeNull();
  });

  it("shows nothing while the mode is off", async () => {
    stubFetch(false);
    const { container } = render(<MaintenanceBanner />);
    await settle();
    expect(fetchMock).toHaveBeenCalled();
    expect(container).toBeEmptyDOMElement();
  });

  it("shows a visitor nothing and asks nothing", async () => {
    auth.isLoggedIn = false;
    stubFetch(true);
    const { container } = render(<MaintenanceBanner />);
    await settle();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(container).toBeEmptyDOMElement();
  });

  it("shows nothing while the login check is still running", async () => {
    auth.isLoading = true;
    stubFetch(true);
    const { container } = render(<MaintenanceBanner />);
    await settle();
    expect(container).toBeEmptyDOMElement();
  });
});
