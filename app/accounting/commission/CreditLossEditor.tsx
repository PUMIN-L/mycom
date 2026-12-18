"use client";

import { useMemo, useState } from "react";
import { errorMessageOf } from "../../lib/apiErrorMessage";
import { formatSatang, parseBahtToSatang } from "../../lib/accounting/money";
import { NOTHING_TO_SAVE } from "../../lib/accounting/costEditRules";
import { creditLossProblems, type CreditLossEditInput } from "../../lib/accounting/creditLossRules";
import type { DeliveryCosts, PoCosts } from "../../lib/accounting/commissionTypes";

// One credit note's "กำไรลดไปเท่าไหร่" edited right on the commission screen (ARCHITECTURE.md §8h, the owner, 2026-12-18):
// how much profit the credit really took, from 0 up to its own amount (ex VAT). Blank = the full amount comes off the
// profit, as before. Checked here with the server's own rules (creditLossProblems) as it is typed; saved in one go, then the
// PO's costs and the month are read again.

const FIELD = "w-full border border-gray-200 rounded-lg px-2.5 py-1.5 text-sm text-gray-900 outline-none focus:ring-2 focus:ring-sky-500";
const TYPE_A_FIGURE = "กรุณากรอกตัวเลข เช่น 1,500 หรือ 1500.50";

/** A figure as it starts in its box: "300.00" — a stored 0 is "0.00" (a real answer), blank is empty. */
const toText = (satang: number | null | undefined) => (satang === null || satang === undefined ? "" : formatSatang(satang));

/** What the box holds: blank, a figure (a minus sign kept, so "-5" is said to be negative), or text that is not one. */
type Typed = { kind: "blank" } | { kind: "figure"; satang: number } | { kind: "invalid" };
function parseTyped(text: string): Typed {
  const t = text.trim();
  if (t === "") return { kind: "blank" };
  const negative = t.startsWith("-");
  const satang = parseBahtToSatang(negative ? t.slice(1) : t);
  if (satang === null) return { kind: "invalid" };
  return { kind: "figure", satang: negative && satang > 0 ? -satang : satang };
}

export default function CreditLossEditor({
  poId,
  delivery,
  title,
  paid,
  onSaved,
  onCancel,
}: {
  poId: string;
  delivery: DeliveryCosts;
  /** "ใบลดหนี้". */
  title: string;
  /** The PO's commission is marked paid. */
  paid: boolean;
  onSaved: (costs: PoCosts) => void;
  onCancel: () => void;
}) {
  /** The loss as the sale stores it — what the editor opened with; null = blank. */
  const stored = delivery.creditLossSatang ?? null;
  /** The credit's amount, positive, ex VAT. */
  const creditSatang = -delivery.salesSatang;
  const [text, setText] = useState(() => toText(stored));
  const [busy, setBusy] = useState(false);
  /** What the server (or the network) said, until the box is typed in again. */
  const [refused, setRefused] = useState<string | null>(null);
  const [nothing, setNothing] = useState(false);

  const typed = useMemo(() => parseTyped(text), [text]);
  /** What is wrong with the box as it stands — saving is off while there is anything. */
  const problems = useMemo(() => {
    if (typed.kind === "invalid") return [TYPE_A_FIGURE];
    return creditLossProblems(typed.kind === "figure" ? typed.satang : null, creditSatang);
  }, [typed, creditSatang]);
  const shown = problems.length > 0 ? problems : refused ? [refused] : nothing ? [NOTHING_TO_SAVE] : [];

  const send = async (lossSatang: number | null) => {
    if (busy) return;
    setBusy(true);
    setRefused(null);
    setNothing(false);
    const edit: CreditLossEditInput = { saleId: delivery.saleId, expectedLossSatang: stored, lossSatang };
    try {
      const res = await fetch(`/api/accounting/commission/orders/${encodeURIComponent(poId)}/credit-loss`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(edit),
      });
      if (!res.ok) {
        setRefused(await errorMessageOf(res, "บันทึกกำไรที่ลดไม่สำเร็จ"));
        return;
      }
      const body = (await res.json().catch(() => null)) as PoCosts | null;
      if (!body || !Array.isArray(body.deliveries) || !body.totals) {
        setRefused("บันทึกแล้ว แต่โหลดต้นทุนใหม่ไม่สำเร็จ — กรุณาโหลดหน้านี้ใหม่");
        return;
      }
      onSaved(body);
    } catch {
      setRefused("บันทึกกำไรที่ลดไม่สำเร็จ ตรวจสอบการเชื่อมต่อแล้วลองใหม่");
    } finally {
      setBusy(false);
    }
  };

  const save = () => {
    if (problems.length > 0 || typed.kind === "invalid") return;
    const loss = typed.kind === "figure" ? typed.satang : null;
    // The same figure as stored: nothing to keep (the server says the same).
    if (loss === stored) {
      setNothing(true);
      return;
    }
    void send(loss);
  };

  const inputId = `credit-loss-${delivery.saleId}`;
  return (
    <section aria-label={`แก้กำไรที่ลด ${title}`} className="max-w-4xl space-y-3 rounded-xl border border-sky-200 bg-white p-3">
      <p className="font-semibold text-gray-900 tabular-nums">
        {`แก้กำไรที่ลด · ${title} · ${delivery.invoiceRef || "—"} · ยอดใบลดหนี้ ${formatSatang(creditSatang)}`}
      </p>
      {paid && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          PO นี้บันทึกจ่ายค่าคอมแล้ว — แก้กำไรที่ลดได้ แต่ยอดที่จ่ายไปจะไม่เปลี่ยน ส่วนที่ต่างจะขึ้นเป็น &quot;ส่วนต่างหลังจ่าย&quot;
        </p>
      )}
      <div className="space-y-1">
        <label htmlFor={inputId} className="block text-xs font-semibold text-gray-500">
          กำไรลดไปเท่าไหร่ (บาท ไม่รวม VAT)
        </label>
        <input
          id={inputId}
          inputMode="decimal"
          placeholder="เว้นว่าง = ลดเต็มจำนวน"
          className={`${FIELD} max-w-48 text-right tabular-nums`}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setRefused(null);
            setNothing(false);
          }}
        />
        <p className="text-xs text-gray-400">
          {`ยอดใบลดหนี้ (ไม่รวม VAT) ${formatSatang(creditSatang)} บาท — ถ้าได้สินค้าคืนมาและขายต่อได้ กำไรจะลดน้อยกว่ายอดนี้ · เว้นว่าง = ลดเต็มจำนวน`}
        </p>
      </div>
      {shown.length > 0 && (
        <div role="alert" className="space-y-0.5 text-sm text-red-600">
          {shown.map((p) => (
            <p key={p}>{p}</p>
          ))}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={save}
          disabled={busy || problems.length > 0}
          className="rounded-lg bg-sky-600 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-700 disabled:opacity-60"
        >
          {busy ? "กำลังบันทึก…" : "บันทึก"}
        </button>
        {stored !== null && (
          <button
            type="button"
            onClick={() => void send(null)}
            disabled={busy}
            className="rounded-lg border border-sky-300 px-4 py-2 text-sm font-semibold text-sky-800 hover:bg-sky-50 disabled:opacity-60"
          >
            ใช้เต็มจำนวน
          </button>
        )}
        <button type="button" onClick={onCancel} disabled={busy} className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-semibold hover:bg-gray-50 disabled:opacity-60">
          ยกเลิก
        </button>
      </div>
    </section>
  );
}
