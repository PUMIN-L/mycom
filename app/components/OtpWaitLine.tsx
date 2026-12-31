import { waitText } from "../lib/otpWait";

/**
 * The line of a running useOtpWait, ticking — nothing when there is no wait. A screen reader hears it once: the
 * alert keeps the number the count began at, and the line that changes is hidden from it.
 */
export default function OtpWaitLine({
  wait,
  lead = "ขอรหัส OTP ถี่เกินไป",
  className = "text-sm text-red-600",
}: {
  wait: { secondsLeft: number; startedWith: number };
  /** Why one has to wait, before "กรุณารออีก …". */
  lead?: string;
  className?: string;
}) {
  if (!wait.secondsLeft) return null;
  const sentence = (seconds: number) => `${lead} กรุณารออีก ${waitText(seconds)} แล้วลองใหม่`;
  return (
    <>
      <p role="alert" className="sr-only">{sentence(wait.startedWith)}</p>
      <p aria-hidden="true" className={`tabular-nums ${className}`}>{sentence(wait.secondsLeft)}</p>
    </>
  );
}
