"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import AccountingFrame from "../../../AccountingFrame";
import BillingNoteForm, { type BillingNoteEditView } from "../../BillingNoteForm";
import Spinner from "../../../../components/Spinner";
import { errorMessageOf } from "../../../../lib/apiErrorMessage";

export default function EditBillingNotePage() {
  const { id } = useParams<{ id: string }>();
  const [title, setTitle] = useState("แก้ไขใบวางบิล");
  return (
    <AccountingFrame tab="billing" title={title}>
      <EditBillingNote id={String(id)} onTitle={setTitle} />
    </AccountingFrame>
  );
}

type State =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "void" }
  | { status: "ok"; note: BillingNoteEditView; locked: boolean };

/**
 * Edits one billing note (owner, 2026-12-08: "แก้ได้ทุกอย่างจนกว่าจะรับเงิน"): reads
 * it, then hands the shared form what it says. A note money was received against
 * is `locked` — only its ผู้ขาย and หมายเหตุ may change; a cancelled one cannot be edited.
 */
function EditBillingNote({ id, onTitle }: { id: string; onTitle: (title: string) => void }) {
  const [state, setState] = useState<State>({ status: "loading" });
  const [reload, setReload] = useState(0);
  const again = useCallback(() => {
    setState({ status: "loading" });
    setReload((n) => n + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/accounting/billing-notes/${encodeURIComponent(id)}`, { cache: "no-store" });
        if (!res.ok) {
          const message = await errorMessageOf(res, "โหลดใบวางบิลไม่สำเร็จ");
          if (!cancelled) setState({ status: "error", message });
          return;
        }
        const body = (await res.json()) as {
          note?: Record<string, unknown>;
          invoices?: { id: string }[];
          payments?: { voidedAt?: string | null }[];
        } | null;
        if (cancelled) return;
        if (!body?.note || !Array.isArray(body.invoices) || !Array.isArray(body.payments)) {
          setState({ status: "error", message: "โหลดใบวางบิลไม่สำเร็จ" });
          return;
        }
        const n = body.note;
        const docNo = n.docNo ? String(n.docNo) : null;
        onTitle(`แก้ไขใบวางบิล ${docNo ?? ""}`.trim());
        if (n.status === "void") {
          setState({ status: "void" });
          return;
        }
        setState({
          status: "ok",
          // Money received (a payment not voided) is what locks the rest of the note.
          locked: body.payments.some((p) => !p.voidedAt),
          note: {
            id: String(n.id),
            docNo,
            companyId: n.companyId ? String(n.companyId) : "",
            buyerName: String(n.buyerName ?? ""),
            invoiceIds: body.invoices.map((i) => String(i.id)),
            issueDate: String(n.issueDate ?? ""),
            creditDays: Number(n.creditDays) || 0,
            salespersonId: n.salespersonId ? String(n.salespersonId) : "",
            note: String(n.note ?? ""),
            updatedAt: String(n.updatedAt ?? ""),
          },
        });
      } catch {
        if (!cancelled) setState({ status: "error", message: "โหลดใบวางบิลไม่สำเร็จ ตรวจสอบการเชื่อมต่อแล้วลองใหม่" });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [id, reload, onTitle]);

  if (state.status === "loading") {
    return (
      <div className="flex justify-center py-16">
        <Spinner className="h-6 w-6 text-sky-600" />
      </div>
    );
  }
  if (state.status === "error") {
    return (
      <div role="alert" className="bg-white rounded-2xl border border-red-100 p-6 text-center space-y-3">
        <p className="text-red-700">{state.message}</p>
        <div className="flex justify-center gap-3">
          <button type="button" onClick={again} className="px-5 py-2.5 rounded-xl border border-gray-300 font-semibold hover:bg-gray-50">ลองใหม่</button>
          <Link href="/accounting/billing-notes" className="px-5 py-2.5 rounded-xl border border-gray-300 font-semibold hover:bg-gray-50">กลับไปรายการ</Link>
        </div>
      </div>
    );
  }
  if (state.status === "void") {
    return (
      <div role="status" className="bg-white rounded-2xl border border-gray-200 p-6 text-center space-y-3">
        <p className="text-gray-700">ใบวางบิลนี้ถูกยกเลิกแล้ว — แก้ไขไม่ได้</p>
        <Link href={`/accounting/billing-notes/${encodeURIComponent(id)}`} className="inline-block px-5 py-2.5 rounded-xl border border-gray-300 font-semibold hover:bg-gray-50">
          กลับไปใบวางบิล
        </Link>
      </div>
    );
  }
  // The form reads useSearchParams (for a new note), which needs a Suspense boundary.
  return (
    <Suspense>
      <BillingNoteForm mode="edit" note={state.note} locked={state.locked} />
    </Suspense>
  );
}
