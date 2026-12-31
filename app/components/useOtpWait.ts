"use client";

import { useCallback, useEffect, useState } from "react";

/**
 * The countdown before a code may be asked for again. `start(seconds)` sets a deadline; the seconds left are worked
 * out from the clock on every tick and when the tab comes back, so a throttled background tab is never behind.
 * `secondsLeft` is 0 when there is nothing to wait for; `startedWith` is what the count began at (it does not tick).
 */
export function useOtpWait() {
  const [wait, setWait] = useState<{ until: number; startedWith: number; secondsLeft: number } | null>(null);
  const until = wait?.until;

  useEffect(() => {
    if (until === undefined) return;
    const tick = () => {
      const secondsLeft = Math.ceil((until - Date.now()) / 1000);
      setWait((w) => {
        if (!w || secondsLeft <= 0) return null;
        return w.secondsLeft === secondsLeft ? w : { ...w, secondsLeft };
      });
    };
    // Four ticks a second: a timer that fires a little early or late never skips or holds a number.
    const timer = setInterval(tick, 250);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [until]);

  /** Nothing happens without a number — a failure that names no wait. */
  const start = useCallback((seconds: number | undefined) => {
    if (seconds) setWait({ until: Date.now() + seconds * 1000, startedWith: seconds, secondsLeft: seconds });
  }, []);
  const clear = useCallback(() => setWait(null), []);

  return { secondsLeft: wait?.secondsLeft ?? 0, startedWith: wait?.startedWith ?? 0, start, clear };
}
