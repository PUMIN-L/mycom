"use client";
import { useState, useEffect } from "react";
import { useAuth } from "../context/AuthContext";

/**
 * Persistent admin-only line at the bottom edge of the screen while maintenance
 * mode is ON. Regular visitors never see this — the MaintenanceOverlay covers
 * them instead. The banner is deliberately NOT dismissable so the admin always
 * knows the mode is active. One slim line under the bell, the bottom bars
 * (z-40) and every dialog, so it covers no control.
 *
 * Mounted once in app/layout.tsx alongside GlobalAdminBell.
 */
export default function MaintenanceBanner() {
  const { isLoggedIn, isLoading } = useAuth();
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    if (!isLoggedIn) {
      setEnabled(false);
      return;
    }

    let cancelled = false;

    async function check() {
      try {
        const res = await fetch("/api/settings/maintenance?t=" + Date.now());
        if (res.ok) {
          const data = await res.json();
          if (!cancelled) setEnabled(Boolean(data.enabled));
        }
      } catch {
        // Leave state unchanged on error.
      }
    }

    check();
    const interval = setInterval(check, 60_000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [isLoggedIn]);

  if (isLoading || !isLoggedIn || !enabled) return null;

  return (
    <div
      role="status"
      className="fixed bottom-1 left-1/2 -translate-x-1/2 z-30 whitespace-nowrap rounded-full border border-amber-300 bg-amber-50 px-3 text-xs font-semibold leading-[22px] text-amber-800 shadow pointer-events-none print:hidden"
    >
      ⚠️ โหมดปรับปรุงเว็บไซต์เปิดอยู่ · ผู้ใช้ทั่วไปไม่เห็นเว็บ
    </div>
  );
}
