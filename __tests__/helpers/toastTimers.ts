/**
 * Helpers for the page tests that watch how long a corner toast stays.
 *
 * Install the fake clock AFTER the page has loaded, and fake only the two
 * functions a toast timer uses:
 *
 *   vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
 *
 * Then do NOT use waitFor / findBy: Testing Library's own wait waits on a real
 * timer, which a fake clock never fires. `settle` below lets the pending
 * promises of a page finish WITHOUT moving the clock, so a toast shown by an
 * answer arrives at fake time 0 and "7.9 s later" really is 7.9 s.
 */
import { act } from "@testing-library/react";
import { vi } from "vitest";

/** Let promises settle (without moving the clock) until `until` is true. */
export async function settle(until: () => boolean, tries = 60): Promise<void> {
  for (let i = 0; i < tries && !until(); i += 1) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
  }
  if (!until()) throw new Error("settle: the condition never became true");
}

/** Move the fake clock forward by `ms`, with React updates flushed. */
export async function advance(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

/** The ✕ button every toast carries. */
export function closeButton(root: ParentNode = document): HTMLButtonElement | null {
  return root.querySelector<HTMLButtonElement>('button[aria-label="ปิดข้อความ"]');
}
