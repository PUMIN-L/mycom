"use client";

import { Suspense } from "react";
import AccountingFrame from "../../AccountingFrame";
import BillingNoteForm from "../BillingNoteForm";

export default function NewBillingNotePage() {
  return (
    <AccountingFrame tab="billing" title="ออกใบวางบิล">
      {/* The form reads useSearchParams (?companyId= / ?buyerName=), which needs a Suspense boundary. */}
      <Suspense>
        <BillingNoteForm mode="new" />
      </Suspense>
    </AccountingFrame>
  );
}
