// The wait of a code asked too soon: the 429 of the OTP routes (otpIssueRefused in otpAttempts.ts) and of the
// per-network limiter carry it in Retry-After. Client-safe — useOtpWait counts it down on screen.

/** The seconds a 429 says to wait; undefined for any other answer, or without a whole positive number. */
export function retryAfterSecondsOf(res: Response): number | undefined {
  if (res.status !== 429) return undefined;
  const value = res.headers?.get("Retry-After");
  if (!value || !/^\d+$/.test(value)) return undefined;
  const seconds = Number(value);
  return seconds > 0 ? seconds : undefined;
}

/** "27 วินาที", or from a minute up "5 นาที 03 วินาที". */
export function waitText(seconds: number): string {
  if (seconds < 60) return `${seconds} วินาที`;
  return `${Math.floor(seconds / 60)} นาที ${String(seconds % 60).padStart(2, "0")} วินาที`;
}
