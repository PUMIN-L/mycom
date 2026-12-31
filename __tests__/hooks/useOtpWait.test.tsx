/** useOtpWait and OtpWaitLine — the countdown before a code may be asked for again. */
import { render, renderHook, screen, act, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { useOtpWait } from "@/app/components/useOtpWait";
import OtpWaitLine from "@/app/components/OtpWaitLine";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const pass = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

describe("useOtpWait", () => {
  it("counts down each second to 0, and then holds no timer", async () => {
    const { result } = renderHook(() => useOtpWait());
    expect(result.current.secondsLeft).toBe(0);
    act(() => result.current.start(3));
    for (const left of [3, 2, 1]) {
      expect(result.current.secondsLeft).toBe(left);
      expect(result.current.startedWith).toBe(3);
      await pass(1000);
    }
    expect(result.current.secondsLeft).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("starts nothing without a number", () => {
    const { result } = renderHook(() => useOtpWait());
    act(() => result.current.start(undefined));
    expect(result.current.secondsLeft).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("works from the clock: right after time that passed with no tick", () => {
    const { result } = renderHook(() => useOtpWait());
    act(() => result.current.start(60));
    vi.setSystemTime(Date.now() + 45_000);
    act(() => {
      fireEvent(document, new Event("visibilitychange"));
    });
    expect(result.current.secondsLeft).toBe(15);
    vi.setSystemTime(Date.now() + 60_000);
    act(() => {
      fireEvent(document, new Event("visibilitychange"));
    });
    expect(result.current.secondsLeft).toBe(0);
  });

  it("clear() ends it at once; unmounting leaves no timer", () => {
    const { result, unmount } = renderHook(() => useOtpWait());
    act(() => result.current.start(30));
    act(() => result.current.clear());
    expect(result.current.secondsLeft).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
    act(() => result.current.start(30));
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("OtpWaitLine", () => {
  it("shows nothing when there is nothing to wait for", () => {
    const { container } = render(<OtpWaitLine wait={{ secondsLeft: 0, startedWith: 0 }} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("ticks on a line a screen reader skips; the alert keeps the first number", () => {
    const { container } = render(<OtpWaitLine wait={{ secondsLeft: 61, startedWith: 90 }} />);
    expect(screen.getByRole("alert")).toHaveTextContent("ขอรหัส OTP ถี่เกินไป กรุณารออีก 1 นาที 30 วินาที แล้วลองใหม่");
    const line = container.querySelector('p[aria-hidden="true"]')!;
    expect(line).toHaveTextContent("ขอรหัส OTP ถี่เกินไป กรุณารออีก 1 นาที 01 วินาที แล้วลองใหม่");
    expect(line.className).toContain("tabular-nums");
  });

  it("says another reason when given one", () => {
    const { container } = render(<OtpWaitLine wait={{ secondsLeft: 5, startedWith: 5 }} lead="มีการขอบ่อยเกินไป" />);
    expect(container.querySelector('p[aria-hidden="true"]')).toHaveTextContent("มีการขอบ่อยเกินไป กรุณารออีก 5 วินาที แล้วลองใหม่");
  });
});
