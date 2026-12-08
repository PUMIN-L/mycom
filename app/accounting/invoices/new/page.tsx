"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import AccountingFrame from "../../AccountingFrame";
import InvoiceEditor from "../InvoiceEditor";
import Spinner from "../../../components/Spinner";
import { useAccountingLookups } from "../../useAccountingLookups";
import { useAccountingSettings } from "../../useAccountingSettings";
import OrderClosedNotice from "../../sales-orders/OrderClosedNotice";
import { invoiceSeedFromBillingNote, type BillingNoteForInvoice, type InvoiceSeed } from "../../billing-notes/invoiceFromBilling";
import { errorMessageOf } from "../../../lib/apiErrorMessage";
import { deliveryOrderOf, orderClosedReason, useOrderDetail } from "../../sales-orders/orderClient";

export default function NewInvoicePage() {
  return (
    <AccountingFrame tab="invoices" title="สร้างใบแจ้งหนี้">
      {/* useSearchParams (?fromOrder=, ?fromBilling=) needs a Suspense boundary. */}
      <Suspense>
        <NewInvoice />
      </Suspense>
    </AccountingFrame>
  );
}

function Loading() {
  return (
    <div className="flex justify-center py-16">
      <Spinner className="h-6 w-6 text-sky-600" />
    </div>
  );
}

function Failed({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="bg-white rounded-2xl border border-red-100 p-6 text-center space-y-3">
      <p className="text-red-700">{message}</p>
      {onRetry && (
        <button type="button" onClick={onRetry} className="px-5 py-2.5 rounded-xl border border-gray-300 font-semibold hover:bg-gray-50">ลองใหม่</button>
      )}
    </div>
  );
}

/** The billing note an invoice is made from (?fromBilling=<id>): what the editor opens with, or why it cannot be made. */
type BillingSource =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error"; message: string }
  /** The note has its invoice already (a draft has no number). */
  | { status: "made"; noteId: string; made: { id: string; docNo: string | null } }
  | { status: "ok"; noteId: string; docNo: string | null; seed: InvoiceSeed };

/**
 * GET /api/accounting/billing-notes/[id] — `id` null loads nothing. Only a note of typed items that is not cancelled and has no
 * invoice yet gives a seed; any other says why not.
 */
function useBillingSource(id: string | null): BillingSource {
  const [loaded, setLoaded] = useState<{ id: string; source: BillingSource } | null>(null);
  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    const done = (source: BillingSource) => {
      if (!cancelled) setLoaded({ id, source });
    };
    (async () => {
      try {
        const res = await fetch(`/api/accounting/billing-notes/${encodeURIComponent(id)}`, { cache: "no-store" });
        if (!res.ok) return done({ status: "error", message: await errorMessageOf(res, "โหลดใบวางบิลไม่สำเร็จ") });
        const body = (await res.json()) as {
          note?: (BillingNoteForInvoice & { id?: string; docNo?: string | null; status?: string }) | null;
          kind?: string;
          madeInvoice?: { id: string; docNo: string | null } | null;
        } | null;
        if (!body?.note) return done({ status: "error", message: "โหลดใบวางบิลไม่สำเร็จ" });
        // Only a note of typed items has an invoice made from it (an answer without a kind is an older one: a note of invoices).
        if (body.kind !== "items") return done({ status: "error", message: "สร้างใบแจ้งหนี้ได้เฉพาะใบวางบิลแบบพิมพ์รายการเอง" });
        if (body.note.status === "void") return done({ status: "error", message: "ใบวางบิลนี้ถูกยกเลิกแล้ว — สร้างใบแจ้งหนี้จากใบนี้ไม่ได้" });
        if (body.madeInvoice) return done({ status: "made", noteId: id, made: { id: String(body.madeInvoice.id), docNo: body.madeInvoice.docNo ?? null } });
        if (!Array.isArray(body.note.lines)) return done({ status: "error", message: "โหลดใบวางบิลไม่สำเร็จ" });
        done({ status: "ok", noteId: id, docNo: body.note.docNo ?? null, seed: invoiceSeedFromBillingNote(body.note) });
      } catch {
        done({ status: "error", message: "โหลดใบวางบิลไม่สำเร็จ ตรวจสอบการเชื่อมต่อแล้วลองใหม่" });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [id]);
  if (!id) return { status: "idle" };
  // An answer for another note is not this one's.
  return loaded?.id === id ? loaded.source : { status: "loading" };
}

/** The note already has its invoice — one invoice a note: the way to it (or back to the note). */
function BillingAlreadyMade({ noteId, made }: { noteId: string; made: { id: string; docNo: string | null } }) {
  return (
    <div className="bg-white rounded-2xl border border-gray-200 p-6 text-center space-y-3">
      <p className="text-gray-800 font-semibold">ใบวางบิลนี้มีใบแจ้งหนี้แล้ว</p>
      <div className="flex flex-wrap justify-center gap-3">
        <Link href={`/accounting/invoices/${encodeURIComponent(made.id)}`} className="px-5 py-2.5 rounded-xl bg-sky-600 text-white font-semibold hover:bg-sky-700">
          เปิด {made.docNo ?? "ร่างใบแจ้งหนี้"}
        </Link>
        <Link href={`/accounting/billing-notes/${encodeURIComponent(noteId)}`} className="px-5 py-2.5 rounded-xl border border-gray-300 font-semibold hover:bg-gray-50">
          กลับไปใบวางบิล
        </Link>
      </div>
    </div>
  );
}

/**
 * A new invoice — or, with ?fromOrder=<customer PO>, a DELIVERY: it opens with
 * everything the PO still holds, each line bounded by what is left of it — or, with ?fromBilling=<billing note>
 * (a ใบวางบิล of typed items; ?fromOrder wins when both are given), the note's customer, items and terms to check and save.
 */
function NewInvoice() {
  const router = useRouter();
  const params = useSearchParams();
  const fromOrder = params.get("fromOrder");
  const fromBilling = params.get("fromBilling");
  const lookups = useAccountingLookups();
  const { state, retry } = useAccountingSettings();
  const order = useOrderDetail(fromOrder);
  const billing = useBillingSource(fromOrder ? null : fromBilling);

  if (state.status === "loading" || order.status === "loading" || billing.status === "loading") return <Loading />;
  if (state.status === "error") return <Failed message={state.message} onRetry={retry} />;
  if (order.status === "error") return <Failed message={order.message} />;
  if (billing.status === "error") return <Failed message={billing.message} />;
  if (billing.status === "made") return <BillingAlreadyMade noteId={billing.noteId} made={billing.made} />;
  const closed = order.status === "ok" ? orderClosedReason(order.detail) : null;
  if (order.status === "ok" && closed) {
    return <OrderClosedNotice reason={closed} orderId={order.detail.order.id} customerPoNo={order.detail.order.customerPoNo} />;
  }
  const { settings } = state;
  return (
    <div className="space-y-4">
      {!settings.sellerVersionId && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          บันทึกเป็นร่างได้ แต่ยังออกเอกสารไม่ได้จนกว่าจะตั้งข้อมูลบริษัท — <Link href="/accounting/settings" className="font-semibold underline">ไปตั้งค่าบัญชี</Link>
        </p>
      )}
      <InvoiceEditor
        key={order.status === "ok" ? order.detail.order.id : billing.status === "ok" ? `billing-${billing.noteId}` : "blank"}
        initial={null}
        order={order.status === "ok" ? deliveryOrderOf(order.detail) : null}
        seed={billing.status === "ok" ? billing.seed : null}
        fromBilling={billing.status === "ok" ? { id: billing.noteId, docNo: billing.docNo } : null}
        vatRate={settings.vatRate}
        defaultCreditDays={settings.creditDays}
        seller={settings.sellerVersionId ? settings.seller : null}
        lookups={lookups}
        onSaved={(doc) => router.replace(`/accounting/invoices/${doc.id}`)}
        onIssued={(doc) => router.replace(`/accounting/invoices/${doc.id}`)}
      />
    </div>
  );
}
