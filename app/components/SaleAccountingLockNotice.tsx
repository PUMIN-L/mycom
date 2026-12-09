"use client";
import Link from "next/link";
import type { SaleAccountingDoc } from "../lib/types";
import { LOCKED_SALE_NOTICE, accountingDocHref, accountingDocLabel, accountingDocName } from "../lib/saleAccountingLock";

/**
 * The banner over the form of a sale that an invoice (or credit note) made —
 * the /dashboard's edit window and the CRM's alike. It says where the sale came
 * from, what can no longer be changed here and what still can, and opens the
 * document. The fields it talks about are disabled by their own
 * `<fieldset disabled>` in each form.
 *
 * The link opens a new tab: whatever is typed into the form (a cost, a note) is
 * still there when the admin comes back.
 */
export default function SaleAccountingLockNotice({ doc }: { doc: SaleAccountingDoc }) {
  return (
    <div data-testid="sale-accounting-lock" className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-sm text-amber-900">
      <p className="font-bold">ยอดขายนี้มาจาก{accountingDocName(doc)}</p>
      <p className="mt-1 leading-relaxed">{LOCKED_SALE_NOTICE}</p>
      <Link
        href={accountingDocHref(doc)}
        target="_blank"
        rel="noreferrer"
        className="mt-2 inline-block font-semibold text-indigo-700 underline hover:text-indigo-900"
      >
        เปิด{accountingDocLabel(doc)}
      </Link>
    </div>
  );
}
