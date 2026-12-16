/**
 * /expenses — the corner message box.
 *
 * It sits at the TOP right (not the bottom, like the shared toast on other
 * pages), an error stays 8 seconds so a reason can be read, and every one has a
 * ✕ that closes it at once.
 */
import { render, cleanup, fireEvent, screen } from "@testing-library/react";
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";

import { settle, advance } from "../helpers/toastTimers";

vi.mock("recharts", () => {
  const Box = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>;
  return {
    PieChart: Box, Pie: Box, Cell: () => null, Tooltip: () => null, Legend: () => null, ResponsiveContainer: Box,
  };
});

import ExpensesPage from "@/app/expenses/page";

/** The page's one corner message box. */
const toast = () => document.querySelector<HTMLElement>(".fixed.top-6.right-6");

beforeEach(() => {
  // Every request fails: the page says so in a red toast as soon as it opens.
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok: false, status: 500, json: async () => ({}) }))
  );
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("/expenses — the red toast", () => {
  it("is at the top right, red, and carries a ✕", async () => {
    render(<ExpensesPage />);
    await settle(() => toast() !== null);
    const box = toast()!;
    expect(box).toHaveClass("bg-red-500", "animate-fade-in");
    expect(box).not.toHaveClass("bottom-6");
    // Two requests fail on opening (the list, the repeating ones): the later one's words win.
    expect(box.textContent).toMatch(/ดึงข้อมูลรายจ่าย(ประจำ)?ไม่สำเร็จ/);
    expect(screen.getByRole("button", { name: "ปิดข้อความ" })).toHaveAttribute("type", "button");
  });

  it("stays 8 seconds: still there at 7.9, gone at 8.1", async () => {
    render(<ExpensesPage />);
    await settle(() => toast() !== null);
    await advance(7900);
    expect(toast()).not.toBeNull();
    await advance(200);
    expect(toast()).toBeNull();
  });

  it("the ✕ removes it at once", async () => {
    render(<ExpensesPage />);
    await settle(() => toast() !== null);
    fireEvent.click(screen.getByRole("button", { name: "ปิดข้อความ" }));
    expect(toast()).toBeNull();
  });
});
