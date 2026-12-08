"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import AccountingFrame from "../../AccountingFrame";
import BillingNoteForm from "../BillingNoteForm";
import TypedBillingEditor from "../TypedBillingEditor";

export default function NewBillingNotePage() {
  return (
    <AccountingFrame tab="billing" title="ออกใบวางบิล">
      {/* The page reads useSearchParams (?kind= / ?companyId= / ?buyerName=), which needs a Suspense boundary. */}
      <Suspense>
        <NewBillingNote />
      </Suspense>
    </AccountingFrame>
  );
}

const KIND_BUTTON = "px-4 py-2 rounded-xl border text-sm font-semibold transition-colors";

/**
 * Which note to make (owner, 2026-12-08: a ใบวางบิล needs no invoice): one for a customer's open
 * invoices — the form as ever, opened for ?companyId= / ?buyerName= — or one of typed items, the invoice's
 * editor in its billing mode (?kind=items). The switch is two buttons that move the address, so the
 * browser's back button and a reload keep the choice.
 */
function NewBillingNote() {
  const router = useRouter();
  const search = useSearchParams();
  const items = search.get("kind") === "items";
  const goInvoices = () => {
    // The customer the page was opened for stays with the invoices kind.
    const keep = [
      search.get("companyId") ? `companyId=${encodeURIComponent(search.get("companyId")!)}` : "",
      search.get("buyerName") ? `buyerName=${encodeURIComponent(search.get("buyerName")!)}` : "",
    ].filter(Boolean);
    router.replace(`/accounting/billing-notes/new${keep.length > 0 ? `?${keep.join("&")}` : ""}`);
  };
  const choose = (pressed: boolean) => `${KIND_BUTTON} ${pressed ? "border-sky-600 bg-sky-600 text-white" : "border-gray-300 text-gray-700 hover:bg-gray-50"}`;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2" role="group" aria-label="แบบของใบวางบิล">
        <button type="button" aria-pressed={!items} onClick={goInvoices} className={choose(!items)}>
          จากใบแจ้งหนี้ค้างชำระ
        </button>
        <button type="button" aria-pressed={items} onClick={() => router.replace("/accounting/billing-notes/new?kind=items")} className={choose(items)}>
          พิมพ์รายการเอง
        </button>
      </div>
      {items ? <TypedBillingEditor mode="new" /> : <BillingNoteForm mode="new" />}
    </div>
  );
}
