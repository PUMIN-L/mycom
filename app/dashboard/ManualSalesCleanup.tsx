"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { errorMessageOf } from "../lib/apiErrorMessage";
import { useModalEscape } from "../components/useModalEscape";
import Spinner from "../components/Spinner";
import { displayText } from "../lib/stripHtml";
import type { ManualSaleRow, ManualSalesList } from "../lib/manualSalesPurge";
import { fmtDec } from "./types";
import { formatDisplayDate } from "../lib/dateFormat";

const ENDPOINT = "/api/accounting/manual-sales";

interface PurgeAnswer {
  deleted: number;
  skipped: number;
}

/** Whether an answer is the list this screen reads — anything else is "nothing to show". */
function isManualSalesList(value: unknown): value is ManualSalesList {
  const v = value as Partial<ManualSalesList> | null;
  return !!v && Array.isArray(v.rows) && !!v.summary && typeof v.summary.count === "number";
}

/**
 * The owner's tool to delete the OLD hand-typed sales (ARCHITECTURE.md §8f, "Old
 * hand-typed sales"): typed in before the accounting module existed, no payment
 * data behind them. A notice bar says how many there are; the window shows
 * exactly what would go, and the delete needs "ลบ {n} รายการ" typed in full. It
 * cannot be undone and runs on the live database, so nothing happens by itself.
 *
 * Nothing at all is drawn when there is nothing to delete, or when the server
 * says no (401 / 403 without 2FA / 404 module off) or fails: a side section
 * must never take the dashboard down.
 */
export default function ManualSalesCleanup({
  showToast,
  onPurged,
}: {
  showToast: (message: string, type: "success" | "error") => void;
  /** The page's refresh: its figures and its sales list. */
  onPurged: () => void;
}) {
  const [list, setList] = useState<ManualSalesList | null>(null);
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Bumped after a delete: the list is read again (some may be left — skipped ones).
  const [reads, setReads] = useState(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      let next: ManualSalesList | null = null;
      try {
        const res = await fetch(ENDPOINT, { cache: "no-store" });
        if (res.ok) {
          const body: unknown = await res.json();
          if (isManualSalesList(body) && body.summary.count > 0 && body.rows.length > 0) next = body;
        }
      } catch {
        // Nothing drawn: a side section must never take the dashboard down.
      }
      if (!cancelled) setList(next);
    })();
    return () => {
      cancelled = true;
    };
  }, [reads]);

  const close = useCallback(() => {
    setOpen(false);
    setTyped("");
    setError(null);
  }, []);

  const ref = useRef<HTMLDivElement>(null);
  useModalEscape(ref, () => {
    if (!sending) close();
  }, open);

  if (!list) return null;

  const { rows, summary } = list;
  const n = rows.length;
  const confirmText = `ลบ ${n} รายการ`;
  // A space before or after (easy to type in Thai) is not a mistake worth a silently
  // dead button; what is SENT is always the canonical text, so the server's exact check holds.
  const confirmed = typed.trim() === confirmText;

  async function purge() {
    if (sending || !confirmed) return;
    setSending(true);
    setError(null);
    try {
      const res = await fetch(ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: rows.map((r) => r.id), confirmText }),
      });
      if (!res.ok) {
        setError(await errorMessageOf(res, "ลบยอดขายเก่าไม่สำเร็จ"));
        return;
      }
      const answer = (await res.json()) as Partial<PurgeAnswer> | null;
      const deleted = Number(answer?.deleted) || 0;
      const skipped = Number(answer?.skipped) || 0;
      showToast(`ลบยอดขายเก่าแล้ว ${deleted} รายการ${skipped > 0 ? ` · ข้าม ${skipped} รายการ` : ""}`, "success");
      close();
      onPurged();
      setReads((n) => n + 1);
    } catch {
      setError("ลบยอดขายเก่าไม่สำเร็จ ตรวจสอบการเชื่อมต่อแล้วลองใหม่");
    } finally {
      setSending(false);
    }
  }

  return (
    <>
      <section
        data-testid="manual-sales-bar"
        className="mb-6 flex flex-col gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
      >
        <p className="text-sm text-amber-900">
          มียอดขายที่กรอกเองบน Dashboard (ไม่ได้มาจากใบแจ้งหนี้) {n} รายการ รวม ฿{fmtDec(summary.totalAmount)}
        </p>
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="shrink-0 rounded-xl border border-amber-300 bg-white px-4 py-2 text-sm font-semibold text-amber-800 shadow-sm hover:bg-amber-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
        >
          ดูและลบยอดขายเก่า
        </button>
      </section>

      {open && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm"
          onClick={() => {
            if (!sending) close();
          }}
        >
          <div
            ref={ref}
            role="dialog"
            aria-modal="true"
            aria-labelledby="manual-sales-title"
            className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-gray-100 p-6">
              <h3 id="manual-sales-title" className="text-xl font-bold text-gray-800">
                ลบยอดขายเก่าที่กรอกเองบน Dashboard
              </h3>
              <button
                type="button"
                onClick={close}
                disabled={sending}
                aria-label="ปิด"
                className="rounded-lg p-2 text-gray-400 hover:bg-gray-100 hover:text-gray-600 disabled:opacity-50"
              >
                <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            <div className="space-y-4 overflow-y-auto p-6">
              <p data-testid="manual-sales-summary" className="text-sm font-semibold text-gray-700">
                จำนวน {n} รายการ · ยอดขายรวม ฿{fmtDec(summary.totalAmount)} · ต้นทุนรวม ฿{fmtDec(summary.costAmount)} · วันที่{" "}
                {formatDisplayDate(summary.firstDate)} – {formatDisplayDate(summary.lastDate)}
              </p>

              <div className="max-h-64 overflow-auto rounded-xl border border-gray-200">
                <table className="w-full text-left text-sm">
                  <thead className="sticky top-0 bg-gray-50 text-xs text-gray-500">
                    <tr>
                      <th className="px-3 py-2 font-semibold whitespace-nowrap">วันที่ขาย</th>
                      <th className="px-3 py-2 font-semibold">สินค้า</th>
                      <th className="px-3 py-2 font-semibold">ลูกค้า / บริษัท</th>
                      <th className="px-3 py-2 text-right font-semibold">ยอดขาย</th>
                      <th className="px-3 py-2 text-right font-semibold">ต้นทุน</th>
                      <th className="px-3 py-2 text-right font-semibold">เครื่อง</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.id} className="border-t border-gray-100">
                        <td className="px-3 py-2 whitespace-nowrap text-gray-700">{formatDisplayDate(r.saleDate)}</td>
                        <td className="px-3 py-2 text-gray-800">{displayText(r.productName)}</td>
                        <td className="px-3 py-2 text-gray-700">{partiesOf(r)}</td>
                        <td className="px-3 py-2 text-right tabular-nums text-gray-800">{fmtDec(r.totalAmount)}</td>
                        <td className="px-3 py-2 text-right tabular-nums text-gray-600">{fmtDec(r.costAmount)}</td>
                        <td className="px-3 py-2 text-right tabular-nums text-gray-600">{r.machines}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div data-testid="manual-sales-warnings" className="rounded-xl border-2 border-red-300 bg-red-50 p-4">
                <ul className="list-disc space-y-1 pl-5 text-sm text-red-800">
                  <li>ลบแล้วกู้คืนไม่ได้ — ควรสำรองข้อมูล (backup) ฐานข้อมูลก่อนกดลบ</li>
                  <li>ยอดขายและต้นทุนของรายการเหล่านี้จะหายจากกราฟ รายงาน และหน้ารายจ่าย (ส่วน “ต้นทุนขาย”) ตัวเลขเดือนเก่าจะลดลง</li>
                  <li>เครื่องของลูกค้า {summary.machines} เครื่องยังอยู่ครบ พร้อมประกันและประวัติบริการ — แค่ไม่ผูกกับยอดขายแล้ว</li>
                  <li>ไม่กระทบใบแจ้งหนี้ ใบเสร็จ ค่าคอมมิชชั่น และรายจ่ายบริษัท</li>
                </ul>
              </div>

              <div>
                <label htmlFor="manual-sales-confirm" className="mb-1 block text-sm font-semibold text-gray-700">
                  พิมพ์ “{confirmText}” เพื่อยืนยัน
                </label>
                <input
                  id="manual-sales-confirm"
                  type="text"
                  value={typed}
                  onChange={(e) => setTyped(e.target.value)}
                  disabled={sending}
                  autoComplete="off"
                  className="w-full rounded-xl border border-gray-300 px-4 py-2.5 text-sm focus:border-red-400 focus:outline-none focus:ring-2 focus:ring-red-200 disabled:bg-gray-50"
                />
              </div>

              {error && (
                <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                  {error}
                </p>
              )}
            </div>

            <div className="flex justify-end gap-3 border-t border-gray-100 bg-gray-50/50 p-6">
              <button
                type="button"
                onClick={close}
                disabled={sending}
                className="rounded-xl border border-gray-200 bg-white px-5 py-2.5 text-sm font-semibold text-gray-700 shadow-sm hover:bg-gray-50 disabled:opacity-60"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                onClick={() => void purge()}
                disabled={!confirmed || sending}
                className="flex items-center gap-2 rounded-xl bg-red-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {sending && <Spinner className="h-4 w-4 text-white" />}
                {sending ? "กำลังลบ…" : confirmText}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

/** "ลูกค้า / บริษัท" — both when there are two, the one there is, a dash for none. */
function partiesOf(r: Pick<ManualSaleRow, "customerName" | "companyName">): string {
  return [r.customerName, r.companyName].filter(Boolean).join(" / ") || "—";
}
