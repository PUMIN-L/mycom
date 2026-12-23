"use client";

import { useEffect, useRef, useState } from "react";
import type { CustomerEquipment } from "../lib/types";
import { formatDisplayDate } from "../lib/dateFormat";
import { displayText } from "../lib/stripHtml";
import { WARRANTY_STATE_LABEL, warrantyDaysLeft, warrantyLeftText, warrantyState } from "./equipmentHelpers";

// The machines a customer (or a company) has bought, as one section of a
// window on /customers: the customer window and the company window both show
// it, from the same file, so the two cannot drift apart. It asks for its own
// list when it is shown — the equipment tab's list is loaded only while that
// tab is open, and a window opened from another tab has nothing to read.

type Machine = Pick<CustomerEquipment, "id" | "productName" | "serialNumber" | "warrantyEndDate" | "status">;

/** What the badge's colour says: the same three the equipment tab uses. */
const STATE_TONE = {
  active: "bg-green-100 text-green-700",
  expired: "bg-red-100 text-red-700",
  unknown: "bg-gray-100 text-gray-500",
} as const;

/** One request's result, keyed by the request so a new URL (or a retry) reads as "loading" without setting state from an effect. */
interface Result {
  key: string;
  /** null: the load failed. */
  machines: Machine[] | null;
}

export default function MachineList({
  url,
  onShowAll,
  onUnauthorized,
}: {
  /** `/api/admin/equipments?customerId=…` or `?companyId=…`. */
  url: string;
  /** "ดูในแท็บอุปกรณ์ที่ขาย": the page closes the window and opens that tab. */
  onShowAll: () => void;
  /** The session ended (HTTP 401): the page sends the admin to the login page. */
  onUnauthorized?: () => void;
}) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const requestKey = `${attempt}|${url}`;
  const loading = result?.key !== requestKey;

  // The callback through a ref: a new function on each render of the window
  // must not ask for the list again.
  const onUnauthorizedRef = useRef(onUnauthorized);
  useEffect(() => {
    onUnauthorizedRef.current = onUnauthorized;
  });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      let machines: Machine[] | null = null;
      try {
        const res = await fetch(url);
        if (res.status === 401) {
          if (!cancelled) onUnauthorizedRef.current?.();
        } else if (res.ok) {
          const body = await res.json();
          machines = Array.isArray(body) ? body : null;
        }
      } catch {
        // No connection, or an answer that was not JSON: a failed load.
      }
      if (!cancelled) setResult({ key: requestKey, machines });
    })();
    return () => {
      cancelled = true;
    };
  }, [url, requestKey]);

  const machines = loading ? null : result?.machines ?? null;
  const failed = !loading && machines === null;

  return (
    <section className="rounded-2xl border border-gray-100 p-5" data-testid="machine-list">
      <h3 className="text-sm font-semibold text-gray-400 uppercase tracking-wider mb-3">
        {/* No number while loading or after a failure: a "0" there would say there are none. */}
        เครื่องที่ซื้อไป{machines ? <span className="text-gray-500 normal-case"> ({machines.length.toLocaleString("th-TH")})</span> : null}
      </h3>

      {loading ? (
        <p role="status" className="text-sm text-gray-400">กำลังโหลด…</p>
      ) : failed ? (
        <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <span className="text-red-600">โหลดรายการเครื่องไม่สำเร็จ</span>
          <button
            type="button"
            onClick={() => setAttempt((n) => n + 1)}
            className="font-semibold text-orange-600 hover:text-orange-700"
          >
            ลองใหม่
          </button>
        </div>
      ) : machines && machines.length === 0 ? (
        <p className="text-sm text-gray-400">ยังไม่มีเครื่อง</p>
      ) : (
        // Scrolls inside the window, like the people list of a company window.
        <ul role="list" aria-label="เครื่องที่ซื้อไป" className="max-h-56 overflow-y-auto divide-y divide-gray-50 -mx-2">
          {machines?.map((m) => {
            const state = warrantyState(m);
            const left = warrantyLeftText(warrantyDaysLeft(m.warrantyEndDate));
            return (
              <li key={m.id} data-testid="machine-row" className="flex items-start justify-between gap-3 px-2 py-2">
                <div className="min-w-0">
                  <p className="font-medium text-gray-900 break-words">{displayText(m.productName) || "-"}</p>
                  <p className="text-xs text-gray-500">
                    S/N <span className="font-mono text-gray-700 break-all">{m.serialNumber || "—"}</span>
                  </p>
                  {m.warrantyEndDate && (
                    <p className="text-xs text-gray-500 tabular-nums">ประกันถึง {formatDisplayDate(m.warrantyEndDate)}</p>
                  )}
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  <span
                    data-testid="machine-state"
                    className={`px-2.5 py-1 text-xs font-semibold rounded-full whitespace-nowrap ${STATE_TONE[state]}`}
                  >
                    {WARRANTY_STATE_LABEL[state]}
                  </span>
                  {/* Still in warranty, but about to end: the days left, in amber.
                      "Expired" is said once, by the badge. */}
                  {state === "active" && left && left.tone === "soon" && (
                    <span data-testid="machine-soon" className="px-2 py-0.5 text-xs font-semibold rounded-full whitespace-nowrap bg-amber-100 text-amber-700 tabular-nums">
                      {left.text}
                    </span>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <button
        type="button"
        onClick={onShowAll}
        className="mt-3 text-sm font-semibold text-orange-600 hover:text-orange-700"
      >
        ดูในแท็บอุปกรณ์ที่ขาย
      </button>
    </section>
  );
}
