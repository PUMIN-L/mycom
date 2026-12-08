"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import Spinner from "../../components/Spinner";
import InvoiceEditor, { type EditorDocument } from "../invoices/InvoiceEditor";
import { useAccountingLookups } from "../useAccountingLookups";
import { useAccountingSettings } from "../useAccountingSettings";

/**
 * A ใบวางบิล of typed items (owner, 2026-12-08: no invoice needed) — the invoice's editor in its
 * billing mode, with the accounting settings (the VAT rate, the usual credit, whether our company is
 * set up) and the lists it picks from. New: opens blank and ONE button makes the note. Edit: opens on
 * the note's own items, and saves with the page's updatedAt. Either way it opens the note afterwards.
 * `lockedBy` (edit): the invoice made from the note (its number; null while a draft) — then only the ผู้ขาย and the
 * หมายเหตุ are open (the editor's `billingLocked`).
 */
export default function TypedBillingEditor(props: { mode: "new" } | { mode: "edit"; note: EditorDocument; lockedBy?: { invoiceNo: string | null } | null }) {
  const router = useRouter();
  const lookups = useAccountingLookups();
  const { state, retry } = useAccountingSettings();
  const note = props.mode === "edit" ? props.note : null;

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
        <button type="button" onClick={retry} className="px-5 py-2.5 rounded-xl border border-gray-300 font-semibold hover:bg-gray-50">ลองใหม่</button>
      </div>
    );
  }
  const { settings } = state;
  const open = (doc: EditorDocument) => router.replace(`/accounting/billing-notes/${doc.id}`);
  return (
    <div className="space-y-4">
      {note && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-gray-600">
            ใบวางบิล <span className="font-semibold tabular-nums">{note.docNo}</span> — เลขที่ไม่เปลี่ยน แม้แก้วันที่เป็นเดือนอื่น · การแก้ไขทุกครั้งถูกบันทึกไว้ในประวัติ
          </p>
          <Link href={`/accounting/billing-notes/${encodeURIComponent(note.id)}`} className="px-4 py-2 rounded-xl border border-gray-300 text-sm font-semibold hover:bg-gray-50">
            ← กลับไปใบวางบิล
          </Link>
        </div>
      )}
      {!note && !settings.sellerVersionId && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          ยังออกใบวางบิลไม่ได้จนกว่าจะตั้งข้อมูลบริษัท — <Link href="/accounting/settings" className="font-semibold underline">ไปตั้งค่าบัญชี</Link>
        </p>
      )}
      <InvoiceEditor
        mode="billing"
        initial={note}
        billingLocked={props.mode === "edit" ? props.lockedBy ?? null : null}
        vatRate={settings.vatRate}
        defaultCreditDays={settings.creditDays}
        seller={settings.sellerVersionId ? settings.seller : null}
        lookups={lookups}
        onSaved={open}
        onIssued={open}
      />
    </div>
  );
}
