"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Spinner from "../components/Spinner";
import { useModalEscape } from "../components/useModalEscape";
import { useOtpWait } from "../components/useOtpWait";
import OtpWaitLine from "../components/OtpWaitLine";
import { waitText } from "../lib/otpWait";

/** Where the code went (the email is masked by the server) and how long it lasts. */
export type CodeAsked = { email: string; minutes: number };
/** An ask that sent nothing: what to say, and — asked too soon (429) — how long until it may be asked again. */
export type CodeRefused = { error: string; retryAfterSeconds?: number };

const CONNECTION_MESSAGE = "ส่งข้อมูลไม่สำเร็จ ตรวจสอบการเชื่อมต่อแล้วลองใหม่";

/**
 * "Type the 6-digit code we emailed the owner" before something that cannot
 * be undone — deleting an issued accounting document (Q6, the owner
 * 2026-12-13). The sibling of PasswordConfirmDialog, with the code in place of
 * the password (voiding still takes the password).
 *
 * It opens on what is about to happen and ONE button, "ส่งรหัสไปที่อีเมล":
 * nothing is emailed by merely opening it — a window opened only to read what
 * a delete would do must not mail anyone. `onRequestCode` sends the code and
 * answers where it went, or `{ error }` to show; then the 6-digit field
 * appears (and "ขอรหัสใหม่" asks again — only the newest code counts).
 * With `retryAfterSeconds` the answer's sentence gives way to a countdown
 * (useOtpWait) and the asking button is off until it ends; the code already
 * sent can still be typed and submitted meanwhile.
 *
 * `onSubmit` sends the request with the code and answers the error to show (a
 * wrong code, a refusal), or null when it went through — the window then
 * closes itself through `onDone`. A failed delete empties the field and puts
 * the cursor back in it; the window stays on the code stage.
 */
export default function EmailCodeConfirmDialog({
  title,
  children,
  confirmText,
  danger = false,
  onRequestCode,
  onSubmit,
  onCancel,
  onDone,
}: {
  title: string;
  /** What is about to happen, above the code field. */
  children?: ReactNode;
  confirmText: string;
  /** Red confirm button (delete). */
  danger?: boolean;
  onRequestCode: () => Promise<CodeAsked | CodeRefused>;
  onSubmit: (code: string) => Promise<string | null>;
  onCancel: () => void;
  onDone: () => void;
}) {
  const [asked, setAsked] = useState<CodeAsked | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState<"sending" | "deleting" | null>(null);
  /** Bumped when the cursor should go (back) into the field — it can only once the field is enabled again. */
  const [focusTick, setFocusTick] = useState(0);
  const dialogRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  /** The button that asks for a code: "ส่งรหัสไปที่อีเมล", or "ขอรหัสใหม่" on the code stage. */
  const sendRef = useRef<HTMLButtonElement>(null);
  const wait = useOtpWait();
  const waiting = wait.secondsLeft > 0;
  const wasWaiting = useRef(false);

  useModalEscape(dialogRef, () => {
    if (!busy) onCancel();
  });
  useEffect(() => {
    sendRef.current?.focus();
  }, []);
  useEffect(() => {
    if (focusTick > 0) inputRef.current?.focus();
  }, [focusTick]);
  // The focus falls to the page when the button that had it is disabled: give it back when the wait ends.
  useEffect(() => {
    if (wasWaiting.current && !waiting && document.activeElement === document.body) sendRef.current?.focus();
    wasWaiting.current = waiting;
  }, [waiting]);

  const ready = /^\d{6}$/.test(code);

  const ask = async (again: boolean) => {
    if (busy || waiting) return;
    setBusy("sending");
    setError(null);
    setInfo(null);
    let answer: CodeAsked | CodeRefused;
    try {
      answer = await onRequestCode();
    } catch {
      answer = { error: CONNECTION_MESSAGE };
    }
    setBusy(null);
    if ("error" in answer) {
      // A refused ask leaves the window where it was: on the send button, or on the code that was already sent.
      if (answer.retryAfterSeconds) wait.start(answer.retryAfterSeconds);
      else setError(answer.error);
      return;
    }
    setAsked(answer);
    setCode("");
    if (again) setInfo("ส่งรหัสใหม่แล้ว — ใช้รหัสล่าสุดเท่านั้น");
    setFocusTick((n) => n + 1);
  };

  const submit = async () => {
    if (busy || !asked || !ready) return;
    setBusy("deleting");
    setError(null);
    setInfo(null);
    let problem: string | null;
    try {
      problem = await onSubmit(code);
    } catch {
      problem = CONNECTION_MESSAGE;
    }
    setBusy(null);
    if (problem) {
      setError(problem);
      setCode("");
      setFocusTick((n) => n + 1);
      return;
    }
    onDone();
  };

  const outlineButton = "px-4 py-2.5 rounded-xl border border-gray-300 text-gray-700 font-semibold hover:bg-gray-50 disabled:opacity-60";
  const mainButton = "flex-1 px-4 py-2.5 rounded-xl text-white font-semibold flex justify-center items-center gap-2 disabled:opacity-60";

  return (
    <div className="fixed inset-0 z-110 flex items-center justify-center p-4">
      <div
        className="absolute inset-0 bg-black/50 backdrop-blur-sm"
        data-testid="email-code-backdrop"
        onClick={() => !busy && onCancel()}
      ></div>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="email-code-title"
        className="relative bg-white rounded-2xl shadow-2xl p-6 w-full max-w-md max-h-[90vh] overflow-y-auto"
      >
        <h2 id="email-code-title" className="text-lg font-bold text-gray-900 mb-3">{title}</h2>
        {children && <div className="text-sm text-gray-700 mb-4 space-y-2">{children}</div>}
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (asked) void submit();
            else void ask(false);
          }}
        >
          {asked ? (
            <>
              <p className="text-sm text-gray-700 mb-3">
                ส่งรหัส 6 หลักไปที่ {asked.email} แล้ว ใช้ได้ {asked.minutes} นาที
              </p>
              <label htmlFor="email-code-input" className="block text-sm font-semibold text-gray-700 mb-1.5">
                รหัส 6 หลักจากอีเมล
              </label>
              <input
                ref={inputRef}
                id="email-code-input"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                disabled={busy !== null}
                aria-invalid={!!error || undefined}
                aria-describedby={error ? "email-code-error" : undefined}
                className={`w-full border rounded-xl px-3 py-2 text-center text-xl tracking-[0.4em] tabular-nums outline-none focus:ring-2 ${
                  error ? "border-red-500 bg-red-50 focus:ring-red-500" : "border-gray-200 bg-gray-50 focus:ring-sky-500"
                }`}
              />
            </>
          ) : (
            <p className="text-sm text-gray-700">การลบเอกสารที่ออกแล้วต้องใช้รหัสยืนยัน 6 หลักที่ส่งไปทางอีเมลของเจ้าของ</p>
          )}
          {info && (
            <p role="status" className="mt-1.5 text-sm text-green-700">{info}</p>
          )}
          {error && (
            <p id="email-code-error" role="alert" className="mt-1.5 text-sm text-red-600">{error}</p>
          )}
          <OtpWaitLine wait={wait} className="mt-1.5 text-sm text-red-600" />
          <div className="flex flex-wrap gap-3 mt-6">
            {asked ? (
              <>
                <button
                  key="again"
                  ref={sendRef}
                  type="button"
                  onClick={() => void ask(true)}
                  disabled={busy !== null || waiting}
                  className={`${outlineButton} tabular-nums`}
                >
                  {busy === "sending" ? "กำลังส่งรหัส…" : waiting ? `ขอรหัสใหม่ (${waitText(wait.secondsLeft)})` : "ขอรหัสใหม่"}
                </button>
                <button key="cancel" type="button" onClick={onCancel} disabled={busy !== null} className={outlineButton}>
                  ยกเลิก
                </button>
                <button
                  key="confirm"
                  type="submit"
                  disabled={!ready || busy !== null}
                  className={`${mainButton} ${danger ? "bg-red-600 hover:bg-red-700" : "bg-sky-600 hover:bg-sky-700"}`}
                >
                  {busy === "deleting" && <Spinner className="h-4 w-4 text-white" />}
                  {busy === "deleting" ? "กำลังลบ…" : confirmText}
                </button>
              </>
            ) : (
              <>
                <button key="cancel" type="button" onClick={onCancel} disabled={busy !== null} className={`flex-1 ${outlineButton}`}>
                  ยกเลิก
                </button>
                <button
                  key="send"
                  ref={sendRef}
                  type="submit"
                  disabled={busy !== null || waiting}
                  className={`${mainButton} bg-sky-600 hover:bg-sky-700 tabular-nums`}
                >
                  {busy === "sending" && <Spinner className="h-4 w-4 text-white" />}
                  {busy === "sending" ? "กำลังส่งรหัส…" : waiting ? `ส่งรหัสได้ในอีก ${waitText(wait.secondsLeft)}` : "ส่งรหัสไปที่อีเมล"}
                </button>
              </>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
