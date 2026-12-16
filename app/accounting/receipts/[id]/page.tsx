"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import AccountingFrame from "../../AccountingFrame";
import StatusBadge from "../../StatusBadge";
import DocumentDeleteDialog, { type DeletionImpactView } from "../../DocumentDeleteDialog";
import BuyerTaxIdNotice from "../../BuyerTaxIdNotice";
import ReceiptPaper, { RECEIPT_OUR_SIGN_ROLE, type ReceiptPaperBilling, type ReceiptPaperDocument, type ReceiptPaperHandle } from "../ReceiptPaper";
import PaperSignaturePicker from "../../PaperSignaturePicker";
import type { PaperSignatureFields } from "../../paperSignature";
import { usePrintFileTitle } from "../../usePrintFileTitle";
import { VoidPaymentDialog, type PaymentView } from "../../payments/PaymentsPanel";
import Spinner from "../../../components/Spinner";
import { errorMessageOf } from "../../../lib/apiErrorMessage";
import { formatDisplayDate, formatDisplayDateTime } from "../../../lib/dateFormat";
import { formatSatang } from "../../../lib/accounting/money";
import { methodLabel, receiptTitle } from "../../../lib/accounting/paymentRules";
import { paperFileBase } from "../../../lib/accounting/billingFileName";
import type { ReceiptPaysRef } from "../../../lib/accounting/receiptPaperTotals";
import type { AuditEntry, SellerProfile } from "../../../lib/accounting/types";

interface LoadedReceipt {
  document: ReceiptPaperDocument &
    Partial<PaperSignatureFields> & {
      id: string;
      docType: string;
      relatedDocId: string | null;
      voidReason: string | null;
      /** The "no tax id" tick (v67) — absent from an older answer. */
      buyerNoTaxId?: boolean;
    };
  seller: SellerProfile | null;
  impact: DeletionImpactView;
  receipt?: {
    /** The receipt's payments added up — with the bank's name and the account number apart, for the paper's payment row. */
    payment: (PaymentView & { bankName?: string; accountNo?: string }) | null;
    /** What the side panel links to: the invoice it pays, or the customer PO of a deposit. */
    invoice: { id: string; docType: string; docNo: string | null; issueDate: string } | null;
    billing?: (ReceiptPaperBilling & { id: string; invoices: { id: string; docNo: string | null; issueDate: string; amountSatang: number }[] }) | null;
    /** The documents the receipt pays — the paper's table (absent in an older answer). */
    pays?: ReceiptPaysRef[];
  };
  /** ผู้ขาย for the paper (absent in an older answer). */
  paper?: { salespersonName?: string };
}

export default function ReceiptDocumentPage() {
  const { id } = useParams<{ id: string }>();
  const [title, setTitle] = useState("ใบเสร็จรับเงิน");
  return (
    <AccountingFrame tab="receipts" title={title} wide>
      <ReceiptDocument id={String(id)} onTitle={setTitle} />
    </AccountingFrame>
  );
}

function ReceiptDocument({ id, onTitle }: { id: string; onTitle: (title: string) => void }) {
  const router = useRouter();
  const [state, setState] = useState<{ status: "loading" } | { status: "error"; message: string } | ({ status: "ok" } & LoadedReceipt)>({ status: "loading" });
  const [reload, setReload] = useState(0);
  const [deleting, setDeleting] = useState(false);
  const [voiding, setVoiding] = useState(false);
  const [audit, setAudit] = useState<AuditEntry[] | null>(null);
  // The payment row of the paper is filled from the recorded payment — unless it is switched off, for a form to write on.
  // A choice for the print in hand: not stored, not sent anywhere.
  const [fillPayment, setFillPayment] = useState(true);
  const paperRef = useRef<ReceiptPaperHandle>(null);
  // The file "Save as PDF" suggests: {us}_{RE number}_{customer}_{ชื่องาน} — Chrome names it after document.title (see usePrintFileTitle).
  const fileBase =
    state.status === "ok"
      ? paperFileBase({ sellerName: state.seller?.name ?? "", docNo: state.document.docNo, buyerName: state.document.buyerName, projectName: state.document.projectName, fallback: "ใบเสร็จรับเงิน" })
      : "";
  const markPrintTitle = usePrintFileTitle(fileBase);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/accounting/documents/${encodeURIComponent(id)}`, { cache: "no-store" });
        if (!res.ok) {
          const message = await errorMessageOf(res, "โหลดใบเสร็จไม่สำเร็จ");
          if (!cancelled) setState({ status: "error", message });
          return;
        }
        const body: LoadedReceipt = await res.json();
        if (cancelled) return;
        if (body.document.docType !== "RE") {
          router.replace(`/accounting/invoices/${encodeURIComponent(id)}`);
          return;
        }
        setState({ status: "ok", ...body });
        onTitle(body.document.docNo ?? "ใบเสร็จรับเงิน");
        const auditRes = await fetch(`/api/accounting/audit?documentId=${encodeURIComponent(id)}`, { cache: "no-store" });
        const rows: AuditEntry[] = auditRes.ok ? await auditRes.json() : [];
        if (!cancelled) setAudit(rows);
      } catch {
        if (!cancelled) setState({ status: "error", message: "โหลดใบเสร็จไม่สำเร็จ ตรวจสอบการเชื่อมต่อแล้วลองใหม่" });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [id, reload, onTitle, router]);

  // Our side's signature or date was saved: the page holds the new fields (no fetch of the document again), and the history gained a line.
  const afterSignatureSaved = (fields: PaperSignatureFields) => {
    setState((prev) => (prev.status === "ok" ? { ...prev, document: { ...prev.document, ...fields } } : prev));
    void (async () => {
      try {
        const res = await fetch(`/api/accounting/audit?documentId=${encodeURIComponent(id)}`, { cache: "no-store" });
        if (res.ok) setAudit(await res.json());
      } catch {
        // The history as it was stays.
      }
    })();
  };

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
          <button type="button" onClick={() => { setState({ status: "loading" }); setReload((n) => n + 1); }}
            className="px-5 py-2.5 rounded-xl border border-gray-300 font-semibold hover:bg-gray-50">ลองใหม่</button>
          <Link href="/accounting/receipts" className="px-5 py-2.5 rounded-xl border border-gray-300 font-semibold hover:bg-gray-50">กลับไปรายการ</Link>
        </div>
      </div>
    );
  }

  const { document: doc, seller, impact } = state;
  const payment = state.receipt?.payment ?? null;
  const invoice = state.receipt?.invoice ?? null;
  const billing = state.receipt?.billing ?? null;
  const voided = doc.status === "void";
  const pays = state.receipt?.pays ?? [];
  const print = () => {
    markPrintTitle(); // some browsers read the title before `beforeprint` has run
    // The paper cuts itself into sheets from what it measured in the real font: make sure that is done
    // (usually it is, and this is synchronous) — if the font is still arriving, wait for it, then print.
    const ready = paperRef.current?.prepareForPrint();
    if (ready) void ready.then(() => window.print(), () => window.print());
    else window.print();
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-[1fr_20rem] gap-6 items-start">
      <div className="space-y-3 min-w-0">
        {voided && (
          <div role="status" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
            <p className="font-semibold">ใบเสร็จนี้ถูกยกเลิกแล้ว</p>
            {doc.voidReason && <p>เหตุผล: {doc.voidReason}</p>}
          </div>
        )}
        <ReceiptPaper
          ref={paperRef}
          doc={doc}
          seller={seller ?? { name: "", address: "", taxId: "", branchCode: "", phone: "", email: "" }}
          payment={payment}
          pays={pays}
          billing={billing}
          salespersonName={state.paper?.salespersonName ?? ""}
          fillPayment={fillPayment}
        />
      </div>

      <aside className="space-y-4 xl:sticky xl:top-6" aria-label="รายละเอียดใบเสร็จ">
        <div className="bg-white rounded-2xl border border-gray-200 p-5 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <span className="font-bold tabular-nums">{doc.docNo}</span>
            <StatusBadge status={voided ? "void" : "paid"} />
          </div>
          <p className="text-sm text-gray-600">{receiptTitle(doc.isTaxInvoice)}</p>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm tabular-nums">
            <dt className="text-gray-500">ยอดรับ</dt>
            <dd className="text-right font-semibold">{formatSatang(doc.totalSatang)}</dd>
            {payment && (
              <>
                <dt className="text-gray-500">วิธีรับเงิน</dt>
                <dd className="text-right">{methodLabel(payment.method)}</dd>
                {payment.whtSatang > 0 && (
                  <>
                    <dt className="text-gray-500">หัก ณ ที่จ่าย</dt>
                    <dd className="text-right">{formatSatang(payment.whtSatang)}</dd>
                  </>
                )}
                <dt className="text-gray-500">เงินเข้าจริง</dt>
                <dd className="text-right">{formatSatang(payment.netSatang)}</dd>
              </>
            )}
          </dl>
          {billing ? (
            <Link href={`/accounting/billing-notes/${billing.id}`} className="block text-sm font-semibold text-sky-700 hover:text-sky-800">
              ← ใบวางบิล {billing.docNo} ({billing.invoices.length} ใบแจ้งหนี้)
            </Link>
          ) : invoice && invoice.docType === "SO" ? (
            <Link href={`/accounting/sales-orders/${invoice.id}`} className="block text-sm font-semibold text-sky-700 hover:text-sky-800">
              ← มัดจำของ PO ลูกค้า {doc.customerPoNo} ({formatDisplayDate(invoice.issueDate)})
            </Link>
          ) : invoice ? (
            <Link href={`/accounting/invoices/${invoice.id}`} className="block text-sm font-semibold text-sky-700 hover:text-sky-800">
              ← ใบแจ้งหนี้ {invoice.docNo} ({formatDisplayDate(invoice.issueDate)})
            </Link>
          ) : null}
          <div className="space-y-2 pt-1">
            <BuyerTaxIdNotice buyerTaxId={doc.buyerTaxId} buyerNoTaxId={doc.buyerNoTaxId} />
            {!voided && (
              <PaperSignaturePicker
                documentId={doc.id}
                role={RECEIPT_OUR_SIGN_ROLE}
                issueDate={doc.issueDate}
                signerId={doc.signerId}
                signerName={doc.signerName}
                signDate={doc.signDate}
                onSaved={afterSignatureSaved}
              />
            )}
            <button type="button" onClick={print} title="ต้นฉบับ + สำเนา ในไฟล์เดียว" className="w-full px-3 py-2.5 rounded-xl bg-sky-600 text-white font-semibold hover:bg-sky-700">
              พิมพ์ / บันทึก PDF
            </button>
            <p className="text-xs text-gray-500">ได้ต้นฉบับ + สำเนาในไฟล์เดียว — เลือกเครื่องพิมพ์ «Save as PDF» เพื่อบันทึกเป็นไฟล์ PDF</p>
            {payment && (
              <div>
                <label className="flex items-center gap-2 text-sm font-medium text-gray-800">
                  <input type="checkbox" checked={fillPayment} onChange={(e) => setFillPayment(e.target.checked)} className="h-4 w-4 accent-sky-600" />
                  เติมวิธีชำระเงินที่บันทึกไว้ในใบเสร็จ
                </label>
                <p className="text-xs text-gray-500 pl-6">เอาออก = เว้นว่างไว้เขียนเอง</p>
              </div>
            )}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-gray-200 p-5">
          <h2 className="text-sm font-bold text-gray-900 mb-2">ประวัติเอกสาร</h2>
          {audit === null ? (
            <Spinner className="h-4 w-4 text-sky-600" />
          ) : audit.length === 0 ? (
            <p className="text-sm text-gray-500">—</p>
          ) : (
            <ul className="space-y-1.5 text-sm" data-testid="document-audit">
              {audit.map((a) => (
                <li key={a.id}>
                  <span className="text-gray-500 tabular-nums">{formatDisplayDateTime(a.at)}</span> · {a.detail || a.action}
                  <span className="text-gray-400"> ({a.username})</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        {!voided && payment && !payment.voidedAt && (
          <button type="button" onClick={() => setVoiding(true)} className="w-full px-4 py-2.5 rounded-xl border border-amber-300 text-amber-800 font-semibold hover:bg-amber-50">
            ยกเลิกใบเสร็จ
          </button>
        )}
        <button type="button" onClick={() => setDeleting(true)} className="w-full px-4 py-2.5 rounded-xl border border-red-200 text-red-600 font-semibold hover:bg-red-50">
          ลบเอกสาร
        </button>
      </aside>

      {voiding && payment && (
        <VoidPaymentDialog
          payment={payment}
          onCancel={() => setVoiding(false)}
          onDone={() => {
            setVoiding(false);
            setReload((n) => n + 1);
          }}
        />
      )}
      {deleting && (
        <DocumentDeleteDialog
          documentId={doc.id}
          label={doc.docNo ?? "ใบเสร็จ"}
          impact={impact}
          onCancel={() => setDeleting(false)}
          onDeleted={() =>
            router.push(
              billing
                ? `/accounting/billing-notes/${billing.id}`
                : invoice
                  ? invoice.docType === "SO"
                    ? `/accounting/sales-orders/${invoice.id}`
                    : `/accounting/invoices/${invoice.id}`
                  : "/accounting/receipts"
            )
          }
        />
      )}
    </div>
  );
}
