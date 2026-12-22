"use client";

import { useCallback, useEffect, useState } from "react";
import { errorMessageOf } from "../lib/apiErrorMessage";

export interface BacklogRow {
  id: string;
  customerPoNo: string;
  buyerName: string;
  projectName: string;
  expectedDeliveryDate: string | null;
  backlogSatang: number;
  /** Deposits received against it, not yet deducted — ex VAT (absent from an older answer). */
  depositLeftSatang?: number;
  late: boolean;
}

export interface Backlog {
  rows: BacklogRow[];
  totals: { backlogSatang: number; count: number; lateSatang: number; lateCount: number; depositLeftSatang?: number };
}

export type BacklogState =
  | { status: "loading" }
  | { status: "hidden" }
  | { status: "error"; message: string }
  | { status: "ok"; data: Backlog };

const HIDDEN: BacklogState = { status: "hidden" };

/**
 * The backlog ("ยอดรอส่งของ") from `/api/accounting/sales-orders/backlog` — read
 * ONCE by the page, which hands it to the big card and to the section below it,
 * so the two can never disagree and the endpoint is asked once per load (and
 * once more per `retry`).
 *
 * `hidden` is "nothing to show": the accounting module is off (`enabled` false,
 * nothing is asked) or the server answered 404 for this deployment. A refusal,
 * an answer of the wrong shape and a failed connection are `error` with the Thai
 * line to say — a side figure must never take the dashboard down with it.
 */
export function useBacklog(enabled: boolean): { state: BacklogState; retry: () => void } {
  const [state, setState] = useState<BacklogState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/accounting/sales-orders/backlog", { cache: "no-store" });
        // The module switched off for this deployment: nothing to show.
        if (res.status === 404) {
          if (!cancelled) setState({ status: "hidden" });
          return;
        }
        if (!res.ok) {
          const message = await errorMessageOf(res, "โหลดยอดรอส่งของไม่สำเร็จ");
          if (!cancelled) setState({ status: "error", message });
          return;
        }
        const data = (await res.json()) as Partial<Backlog> | null;
        if (cancelled) return;
        if (!data || !Array.isArray(data.rows) || !data.totals || typeof data.totals.backlogSatang !== "number") {
          setState({ status: "error", message: "โหลดยอดรอส่งของไม่สำเร็จ" });
          return;
        }
        setState({ status: "ok", data: data as Backlog });
      } catch {
        if (!cancelled) setState({ status: "error", message: "โหลดยอดรอส่งของไม่สำเร็จ ตรวจสอบการเชื่อมต่อแล้วลองใหม่" });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [enabled, attempt]);

  const retry = useCallback(() => {
    setState({ status: "loading" });
    setAttempt((n) => n + 1);
  }, []);

  return { state: enabled ? state : HIDDEN, retry };
}
