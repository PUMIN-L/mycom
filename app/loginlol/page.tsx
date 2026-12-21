"use client";
import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "../context/AuthContext";
import { loginDestination } from "../lib/loginDestination";

/** The page proxy.ts sent this browser away from (?next=), when it is one of
 *  ours — e.g. the piece a sticker's QR opens — else the admin panel. Read
 *  from the address bar when needed, so the page needs no Suspense boundary
 *  for useSearchParams. */
function afterLogin(): string {
  return loginDestination(new URLSearchParams(window.location.search).get("next"));
}

export default function LoginPage() {
  const { login, verifyTwoFactor, isLoggedIn, isLoading, refresh } = useAuth();
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [showPass, setShowPass] = useState(false);
  // Two-factor accounts: after a correct password the form becomes the code
  // form. No session exists until the code is accepted.
  const [step, setStep] = useState<"password" | "code">("password");
  const [code, setCode] = useState("");
  const [useBackupCode, setUseBackupCode] = useState(false);
  // True while this page is signing the admin in itself, and for good once it
  // has (the handler navigates away). A login sets the user, which wakes the
  // effect below; its re-check would then replace() the handler's own
  // destination (e.g. /settings#two-factor after a backup code) with
  // the admin hub. A ref, not state: the effect must see it in the same tick.
  const signingIn = useRef(false);

  // `isLoggedIn` was read when the app loaded. A tab whose session was revoked
  // since ("log out other devices") is sent here by a 401 — trusting the stale
  // flag would bounce it straight back to the admin hub, never showing the form.
  useEffect(() => {
    if (isLoading || !isLoggedIn || signingIn.current) return;
    let cancelled = false;
    refresh().then((stillIn) => {
      if (!cancelled && !signingIn.current && stillIn) router.replace(afterLogin());
    });
    return () => {
      cancelled = true;
    };
  }, [isLoggedIn, isLoading, refresh]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    signingIn.current = true;
    const result = await login(username, password);
    setSubmitting(false);
    if (result.success) {
      router.push(afterLogin());
    } else if (result.twoFactorRequired) {
      signingIn.current = false;
      // The password has done its job; don't keep it in memory for step two.
      setPassword("");
      setCode("");
      setUseBackupCode(false);
      setStep("code");
    } else {
      signingIn.current = false;
      setError(result.error ?? "เกิดข้อผิดพลาด");
    }
  }

  async function handleCodeSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    signingIn.current = true;
    const result = await verifyTwoFactor(code);
    setSubmitting(false);
    if (result.success) {
      // A spent backup code usually means the phone is gone: straight to the
      // 2FA settings, where the remaining count and "new codes" are.
      router.push(result.backupCodesRemaining !== undefined ? "/settings#two-factor" : afterLogin());
      return;
    }
    signingIn.current = false;
    if (result.restart) {
      setStep("password");
      setCode("");
    }
    setError(result.error ?? "เกิดข้อผิดพลาด");
  }

  function backToPassword() {
    setStep("password");
    setCode("");
    setError("");
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-gray-900 via-gray-800 to-gray-900 flex items-center justify-center px-4">
      {/* Background decoration */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        <div className="absolute top-1/4 left-1/4 w-96 h-96 bg-orange-500/10 rounded-full blur-3xl" />
        <div className="absolute bottom-1/4 right-1/4 w-80 h-80 bg-orange-400/5 rounded-full blur-3xl" />
      </div>

      <div className="relative w-full max-w-md">
        {/* Card */}
        <div className="bg-white/5 backdrop-blur-xl border border-white/10 rounded-3xl shadow-2xl p-10">
          {/* Logo / Brand */}
          <div className="text-center mb-10">
            <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-orange-500/20 border border-orange-500/30 mb-4">
              <svg className="w-8 h-8 text-orange-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
              </svg>
            </div>
            <h1 className="text-2xl font-bold text-white font-serif">Admin Login</h1>
            <p className="text-gray-400 text-sm mt-1">PROFIN Content Management</p>
          </div>

          {/* Form */}
          {step === "password" ? (
          <form onSubmit={handleSubmit} className="space-y-5">
            {/* Username */}
            <div>
              <label className="block text-sm font-medium text-gray-300 mb-2">Username</label>
              <div className="relative">
                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-500">
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                  </svg>
                </span>
                <input
                  id="username"
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  required
                  autoComplete="username"
                  placeholder="admin"
                  className="w-full pl-11 pr-4 py-3 bg-white/5 border border-white/10 rounded-xl text-white placeholder-gray-600 focus:outline-none focus:border-orange-500/50 focus:bg-white/8 transition"
                />
              </div>
            </div>

            {/* Password */}
            <div>
              <label className="block text-sm font-medium text-gray-300 mb-2">Password</label>
              <div className="relative">
                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-500">
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                  </svg>
                </span>
                <input
                  id="password"
                  type={showPass ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  autoComplete="current-password"
                  placeholder="••••••••"
                  className="w-full pl-11 pr-12 py-3 bg-white/5 border border-white/10 rounded-xl text-white placeholder-gray-600 focus:outline-none focus:border-orange-500/50 transition"
                />
                <button
                  type="button"
                  onClick={() => setShowPass(!showPass)}
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-300 transition"
                >
                  {showPass ? (
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.59 3.59m0 0A9.953 9.953 0 0112 5c4.478 0 8.268 2.943 9.543 7a10.025 10.025 0 01-4.132 5.411m0 0L21 21" />
                    </svg>
                  ) : (
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                    </svg>
                  )}
                </button>
              </div>
            </div>

            {/* Error */}
            {error && (
              <div className="flex items-center gap-2 bg-red-500/10 border border-red-500/20 text-red-400 text-sm px-4 py-3 rounded-xl animate-fadeIn">
                <span>❌</span> {error}
              </div>
            )}

            {/* Submit */}
            <button
              id="login-submit"
              type="submit"
              disabled={submitting}
              className="w-full py-3.5 bg-orange-500 hover:bg-orange-600 text-white font-bold rounded-xl transition duration-200 shadow-lg shadow-orange-500/20 disabled:opacity-60 flex items-center justify-center gap-2 mt-2"
            >
              {submitting ? (
                <>
                  <svg className="animate-spin h-5 w-5" viewBox="0 0 24 24" fill="none">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                  </svg>
                  กำลังเข้าสู่ระบบ...
                </>
              ) : (
                "เข้าสู่ระบบ"
              )}
            </button>

            <p className="text-center text-sm">
              <a href="/forgot-password" className="text-orange-400 hover:text-orange-300 transition">
                ลืมรหัสผ่าน?
              </a>
            </p>
          </form>
          ) : (
          <form onSubmit={handleCodeSubmit} className="space-y-5" aria-label="ยืนยันตัวตน 2 ขั้น">
            <div className="text-center">
              <p className="text-white font-semibold">ยืนยันตัวตน 2 ขั้น</p>
              <p className="text-gray-400 text-sm mt-1">
                {useBackupCode
                  ? "กรอกรหัสสำรองที่จดเก็บไว้ (ใช้ได้รหัสละครั้งเดียว)"
                  : "เปิดแอป Google Authenticator แล้วกรอกรหัส 6 หลักของบัญชีนี้"}
              </p>
            </div>

            <div>
              <label htmlFor="two-factor-code" className="block text-sm font-medium text-gray-300 mb-2">
                {useBackupCode ? "รหัสสำรอง" : "รหัส 6 หลัก"}
              </label>
              <input
                id="two-factor-code"
                key={useBackupCode ? "backup" : "totp"}
                type="text"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                required
                autoFocus
                // One-time codes: let the phone offer the code from the app,
                // and never let the browser save it.
                autoComplete={useBackupCode ? "off" : "one-time-code"}
                inputMode={useBackupCode ? "text" : "numeric"}
                autoCapitalize={useBackupCode ? "characters" : "off"}
                // The same length in both modes: the server takes either kind
                // in either mode, and a backup code pasted without switching
                // first must not be cut to 7 characters — that is a wrong
                // answer, counted toward the lockout.
                maxLength={12}
                placeholder={useBackupCode ? "ABCD-EFGH" : "123456"}
                className="w-full px-4 py-3 bg-white/5 border border-white/10 rounded-xl text-white text-center text-2xl tracking-[0.3em] font-mono placeholder-gray-600 focus:outline-none focus:border-orange-500/50 transition"
              />
            </div>

            {error && (
              <div className="flex items-center gap-2 bg-red-500/10 border border-red-500/20 text-red-400 text-sm px-4 py-3 rounded-xl animate-fadeIn">
                <span>❌</span> {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3.5 bg-orange-500 hover:bg-orange-600 text-white font-bold rounded-xl transition duration-200 shadow-lg shadow-orange-500/20 disabled:opacity-60 flex items-center justify-center gap-2"
            >
              {submitting ? "กำลังตรวจสอบ..." : "ยืนยัน"}
            </button>

            <div className="flex items-center justify-between text-sm">
              <button
                type="button"
                onClick={backToPassword}
                className="text-gray-500 hover:text-gray-300 transition"
              >
                ← กลับไปใส่รหัสผ่าน
              </button>
              <button
                type="button"
                onClick={() => {
                  setUseBackupCode((v) => !v);
                  setCode("");
                  setError("");
                }}
                className="text-orange-400 hover:text-orange-300 transition"
              >
                {useBackupCode ? "ใช้รหัสจากแอปแทน" : "ไม่มีมือถือ? ใช้รหัสสำรองแทน"}
              </button>
            </div>
          </form>
          )}

          {/* Back link */}
          <p className="text-center text-gray-600 text-sm mt-6">
            <a href="/" className="hover:text-gray-400 transition">← กลับหน้าหลัก</a>
          </p>
        </div>
      </div>

      <style>{`
        @keyframes fadeIn { from { opacity: 0; transform: translateY(-4px); } to { opacity: 1; transform: translateY(0); } }
        .animate-fadeIn { animation: fadeIn 0.2s ease-out; }
      `}</style>
    </div>
  );
}
