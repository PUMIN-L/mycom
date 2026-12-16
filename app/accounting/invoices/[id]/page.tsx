"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useModalEscape } from "../../../components/useModalEscape";
import AccountingFrame from "../../AccountingFrame";
import StatusBadge from "../../StatusBadge";
import DocumentDeleteDialog, { type DeletionImpactView } from "../../DocumentDeleteDialog";
import InvoiceEditor, { type EditorDocument } from "../InvoiceEditor";
import InvoicePaper, { INVOICE_OUR_SIGN_ROLE, type InvoicePaperHandle, type PaperDocument } from "../InvoicePaper";
import PaperSignaturePicker from "../../PaperSignaturePicker";
import type { PaperSignatureFields } from "../../paperSignature";
import Spinner from "../../../components/Spinner";
import { errorMessageOf } from "../../../lib/apiErrorMessage";
import { bangkokDateString, formatDisplayDate, formatDisplayDateTime, isValidDateString, toLocalDateString } from "../../../lib/dateFormat";
import { BILLING_REMINDER_LEAD_DAYS } from "../../../lib/alertThresholds";
import DatePicker from "../../../components/DatePicker";
import { formatSatang } from "../../../lib/accounting/money";
import { paperFileBase } from "../../../lib/accounting/billingFileName";
import { displayStatusOf } from "../../../lib/accounting/invoiceRules";
import type { AccountingSettings, AuditEntry, BankAccount, SellerProfile } from "../../../lib/accounting/types";
import { deliveryOrderOf, useOrderDetail } from "../../sales-orders/orderClient";
import { useAccountingLookups } from "../../useAccountingLookups";
import { useAccountingSettings } from "../../useAccountingSettings";
import { usePrintFileTitle } from "../../usePrintFileTitle";
import PaymentDialog, { type RecordedPaymentView } from "../../payments/PaymentDialog";
import PaymentsPanel, { useInvoicePayments } from "../../payments/PaymentsPanel";
import VoidDocumentDialog from "../../VoidDocumentDialog";
import BuyerTaxIdNotice from "../../BuyerTaxIdNotice";
import RefundDialog from "../../payments/RefundDialog";
import { owedSatang } from "../../../lib/accounting/creditRules";

type LoadedDocument = EditorDocument &
  PaperDocument &
  Partial<PaperSignatureFields> & {
    docType: string;
    paidSatang: number;
    /** What its issued credit notes took off it (step 8). */
    creditedSatang?: number;
    /** What its issued debit notes added to it, VAT included and its VAT (v64) — absent from an older answer = 0. */
    debitedSatang?: number;
    debitedVatSatang?: number;
    voidReason?: string | null;
    salesRecordId: string | null;
    issuedAt: string | null;
    issuedBy: string | null;
    createdBy: string;
    source: "internal" | "external";
    externalNote: string;
    /** วันวางบิล (v56) — absent from an older answer. */
    billingDate?: string | null;
  };

interface Loaded {
  document: LoadedDocument;
  seller: SellerProfile | null;
  impact: DeletionImpactView;
  /** What the paper prints that the document does not hold: ผู้ขาย's name and the customer's usual withholding rate. */
  paper?: { salespersonName: string; whtPercent: number };
  /** The billing notes it is on (step 7). */
  billingNotes?: { id: string; docNo: string | null; issueDate: string }[];
  /** The ใบวางบิล of typed items it was made from (its relatedDocId) — absent when it was not. */
  fromBillingNote?: { id: string; docNo: string | null };
  /** Its credit notes, and money due back to the customer (step 8). */
  credit?: { creditNotes: { id: string; docNo: string | null; status: string; issueDate: string; totalSatang: number }[]; refundDueSatang: number };
  /** Its debit notes (v64) — absent from an older answer. */
  debit?: { debitNotes: { id: string; docNo: string | null; status: string; issueDate: string; totalSatang: number }[] };
}

export default function InvoiceDocumentPage() {
  const { id } = useParams<{ id: string }>();
  const [title, setTitle] = useState("ใบแจ้งหนี้");
  return (
    <AccountingFrame tab="invoices" title={title} wide>
      <InvoiceDocument id={String(id)} onTitle={setTitle} />
    </AccountingFrame>
  );
}

function InvoiceDocument({ id, onTitle }: { id: string; onTitle: (title: string) => void }) {
  const router = useRouter();
  const lookups = useAccountingLookups();
  const settings = useAccountingSettings();
  const [state, setState] = useState<{ status: "loading" } | { status: "error"; message: string } | ({ status: "ok" } & Loaded)>({ status: "loading" });
  // Bumping this fetches the document again; the page stays on screen meanwhile.
  const [reload, setReload] = useState(0);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/accounting/documents/${encodeURIComponent(id)}`, { cache: "no-store" });
        if (!res.ok) {
          const message = await errorMessageOf(res, "โหลดเอกสารไม่สำเร็จ");
          if (!cancelled) setState({ status: "error", message });
          return;
        }
        const body: Loaded = await res.json();
        if (cancelled) return;
        // A receipt's link opened here by hand — its own page prints it; a customer PO has its own page too.
        if (body.document.docType === "RE") {
          router.replace(`/accounting/receipts/${encodeURIComponent(id)}`);
          return;
        }
        if (body.document.docType === "SO") {
          router.replace(`/accounting/sales-orders/${encodeURIComponent(id)}`);
          return;
        }
        if (body.document.docType === "CN") {
          router.replace(`/accounting/credit-notes/${encodeURIComponent(id)}`);
          return;
        }
        if (body.document.docType === "DN") {
          router.replace(`/accounting/debit-notes/${encodeURIComponent(id)}`);
          return;
        }
        setState({ status: "ok", ...body });
        onTitle(body.document.status === "draft" ? "แก้ไขร่างใบแจ้งหนี้" : body.document.docNo ?? "ใบแจ้งหนี้");
      } catch {
        if (!cancelled) setState({ status: "error", message: "โหลดเอกสารไม่สำเร็จ ตรวจสอบการเชื่อมต่อแล้วลองใหม่" });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [id, reload, onTitle, router]);

  if (state.status === "loading" || settings.state.status === "loading") {
    return (
      <div className="flex justify-center py-16">
        <Spinner className="h-6 w-6 text-sky-600" />
      </div>
    );
  }
  if (state.status === "error" || settings.state.status === "error") {
    const message = state.status === "error" ? state.message : settings.state.status === "error" ? settings.state.message : "";
    return (
      <div role="alert" className="bg-white rounded-2xl border border-red-100 p-6 text-center space-y-3">
        <p className="text-red-700">{message}</p>
        <div className="flex justify-center gap-3">
          <button type="button" onClick={() => { setState({ status: "loading" }); setReload((n) => n + 1); settings.retry(); }}
            className="px-5 py-2.5 rounded-xl border border-gray-300 font-semibold hover:bg-gray-50">ลองใหม่</button>
          <Link href="/accounting/invoices" className="px-5 py-2.5 rounded-xl border border-gray-300 font-semibold hover:bg-gray-50">กลับไปรายการ</Link>
        </div>
      </div>
    );
  }

  const { document: doc, seller, impact, paper, billingNotes = [], credit, debit, fromBillingNote } = state;
  const { settings: accSettings } = settings.state;
  const label = doc.docNo ?? "ร่างใบแจ้งหนี้";
  const deleteDialog = deleting && (
    <DocumentDeleteDialog
      documentId={doc.id}
      label={label}
      impact={impact}
      onCancel={() => setDeleting(false)}
      onDeleted={() => router.push("/accounting/invoices")}
    />
  );

  if (doc.status === "draft") {
    return (
      <>
        <DraftInvoice
          doc={doc}
          fromBillingNote={fromBillingNote}
          settings={accSettings}
          lookups={lookups}
          onIssued={() => {
            setState({ status: "loading" });
            setReload((n) => n + 1);
          }}
          onDeleteDraft={() => setDeleting(true)}
        />
        {deleteDialog}
      </>
    );
  }

  return (
    <>
      <IssuedView
        doc={doc}
        seller={seller}
        paper={paper}
        billingNotes={billingNotes}
        fromBillingNote={fromBillingNote}
        credit={credit ?? { creditNotes: [], refundDueSatang: 0 }}
        debit={debit ?? { debitNotes: [] }}
        bankAccounts={accSettings.bankAccounts}
        onDelete={() => setDeleting(true)}
        onChanged={() => setReload((n) => n + 1)}
        onSignatureSaved={(fields) => setState((prev) => (prev.status === "ok" ? { ...prev, document: { ...prev.document, ...fields } } : prev))}
      />
      {deleteDialog}
    </>
  );
}

/**
 * วันวางบิล — the day the bill is handed to the customer (the owner,
 * 2026-11-23): set here, changed or cleared any time before the invoice is
 * cancelled. Internal, never printed; the CRM alert "วางบิล" opens
 * BILLING_REMINDER_LEAD_DAYS before it — said beside it, with a star.
 */
function BillingDateField({ doc, onSaved }: { doc: LoadedDocument; onSaved: () => void }) {
  const current = doc.billingDate ?? null;
  const editable = doc.status === "issued";
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(next: string | null) {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/accounting/documents/${encodeURIComponent(doc.id)}/billing-date`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ billingDate: next }),
      });
      if (!res.ok) {
        setError(await errorMessageOf(res, "บันทึกวันวางบิลไม่สำเร็จ"));
        return;
      }
      setEditing(false);
      onSaved();
    } catch {
      setError("บันทึกวันวางบิลไม่สำเร็จ ตรวจสอบการเชื่อมต่อแล้วลองใหม่");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div data-testid="invoice-billing-date" className="border-t border-gray-100 pt-3 space-y-2 text-sm">
      <div className="flex items-center justify-between gap-3">
        <span className="text-gray-500">วันวางบิล</span>
        {!editing && (
          <span className={current ? "font-semibold tabular-nums" : "text-gray-400"}>{current ? formatDisplayDate(current) : "ยังไม่ได้กำหนด"}</span>
        )}
      </div>
      {editing ? (
        <div className="space-y-2">
          <label htmlFor="invoice-billing-date-input" className="sr-only">
            วันวางบิล
          </label>
          <DatePicker
            id="invoice-billing-date-input"
            selected={isValidDateString(value) ? new Date(`${value}T00:00:00`) : null}
            onChange={(date) => setValue(date ? toLocalDateString(date) : "")}
            placeholderText="เลือกวันวางบิล"
          />
          <div className="flex gap-2">
            <button
              type="button"
              aria-label="บันทึกวันวางบิล"
              onClick={() => save(value)}
              disabled={saving || !isValidDateString(value)}
              className="flex-1 px-3 py-2 rounded-xl bg-sky-600 text-white font-semibold hover:bg-sky-700 disabled:opacity-60"
            >
              {saving ? "กำลังบันทึก..." : "บันทึก"}
            </button>
            <button
              type="button"
              onClick={() => {
                setEditing(false);
                setError(null);
              }}
              disabled={saving}
              className="px-3 py-2 rounded-xl border border-gray-300 font-semibold hover:bg-gray-50 disabled:opacity-60"
            >
              ยกเลิก
            </button>
          </div>
        </div>
      ) : (
        editable && (
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => {
                setValue(current ?? "");
                setError(null);
                setEditing(true);
              }}
              className="font-semibold text-sky-700 hover:text-sky-800"
            >
              {current ? "เปลี่ยนวันวางบิล" : "กำหนดวันวางบิล"}
            </button>
            {current && (
              <button type="button" onClick={() => save(null)} disabled={saving} className="font-semibold text-gray-500 hover:text-gray-700 disabled:opacity-60">
                ล้างวันวางบิล
              </button>
            )}
          </div>
        )
      )}
      <p className="text-xs text-gray-500">* ระบบจะแจ้งเตือนก่อนถึงวันวางบิล {BILLING_REMINDER_LEAD_DAYS} วัน</p>
      {error && (
        <p role="alert" className="text-xs text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}

/** A draft in the editor — a delivery's with its customer PO, so each line stays within what is left of it. */
function DraftInvoice({
  doc,
  fromBillingNote,
  settings,
  lookups,
  onIssued,
  onDeleteDraft,
}: {
  doc: LoadedDocument;
  fromBillingNote?: { id: string; docNo: string | null };
  settings: AccountingSettings;
  lookups: ReturnType<typeof useAccountingLookups>;
  onIssued: () => void;
  onDeleteDraft: () => void;
}) {
  const order = useOrderDetail(doc.salesOrderId || null);
  if (order.status === "loading") {
    return (
      <div className="flex justify-center py-16">
        <Spinner className="h-6 w-6 text-sky-600" />
      </div>
    );
  }
  return (
    <div className="space-y-4">
      {fromBillingNote && (
        <div className="bg-white rounded-2xl border border-gray-200 px-5 py-3 text-sm">
          <FromBillingNoteLink note={fromBillingNote} />
        </div>
      )}
      {order.status === "error" && (
        <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          โหลด PO ลูกค้าของใบนี้ไม่สำเร็จ — ระบบจะตรวจจำนวนที่ส่งอีกครั้งตอนออกเอกสาร ({order.message})
        </p>
      )}
      <InvoiceEditor
        key={doc.updatedAt}
        initial={doc}
        order={order.status === "ok" ? deliveryOrderOf(order.detail) : null}
        // The rate a save will use (the server takes the current setting),
        // so the totals on screen are the totals that get stored.
        vatRate={settings.vatRate}
        defaultCreditDays={settings.creditDays}
        seller={settings.sellerVersionId ? settings.seller : null}
        lookups={lookups}
        onSaved={() => {}}
        onIssued={onIssued}
        onDeleteDraft={onDeleteDraft}
      />
    </div>
  );
}

/** "สร้างจากใบวางบิล BN… →" — an invoice made from a ใบวางบิล of typed items links back to it. */
function FromBillingNoteLink({ note }: { note: { id: string; docNo: string | null } }) {
  return (
    <Link href={`/accounting/billing-notes/${encodeURIComponent(note.id)}`} data-testid="invoice-from-billing" className="font-semibold text-sky-700 hover:text-sky-800 tabular-nums">
      {`สร้างจากใบวางบิล ${note.docNo ?? ""} →`}
    </Link>
  );
}

function IssuedView({
  doc,
  seller,
  paper,
  billingNotes,
  fromBillingNote,
  credit,
  debit,
  bankAccounts,
  onDelete,
  onChanged,
  onSignatureSaved,
}: {
  doc: LoadedDocument;
  seller: SellerProfile | null;
  /** ผู้ขาย's name and the customer's usual withholding rate — absent from an older answer. */
  paper?: { salespersonName: string; whtPercent: number };
  billingNotes: { id: string; docNo: string | null; issueDate: string }[];
  fromBillingNote?: { id: string; docNo: string | null };
  credit: { creditNotes: { id: string; docNo: string | null; status: string; issueDate: string; totalSatang: number }[]; refundDueSatang: number };
  debit: { debitNotes: { id: string; docNo: string | null; status: string; issueDate: string; totalSatang: number }[] };
  bankAccounts: BankAccount[];
  onDelete: () => void;
  /** Something changed it (a payment, a corrected number): fetch it again. */
  onChanged: () => void;
  /** Our side's signature picture or date was saved (step 2 of 2, 2026-12-16): the page holds the new fields — no fetch again. */
  onSignatureSaved: (fields: PaperSignatureFields) => void;
}) {
  const external = doc.source === "external";
  // The customer's PO number is on this page only — never on the paper (the owner, 2026-12-10).
  const customerPoNo = (doc.customerPoNo || "").trim();
  const [editingReference, setEditingReference] = useState(false);
  const paperRef = useRef<InvoicePaperHandle>(null);
  const [audit, setAudit] = useState<AuditEntry[] | null>(null);
  const [paying, setPaying] = useState(false);
  const [recorded, setRecorded] = useState<RecordedPaymentView | null>(null);
  // Bumped by every payment change — each one adds lines to the history.
  const [auditKey, setAuditKey] = useState(0);
  const payments = useInvoicePayments(doc.id);
  const status = displayStatusOf(doc, bangkokDateString(new Date()));
  // What it owes now: its credit notes taken off (step 8), its debit notes added (v64).
  const outstanding = owedSatang(doc);
  const credited = doc.creditedSatang ?? 0;
  const debited = doc.debitedSatang ?? 0;
  const [dialog, setDialog] = useState<"void" | "refund" | null>(null);
  // Offered only when the server would allow it: voiding needs no live payment,
  // credit note, debit note or open billing note; crediting needs value left (and, when it
  // is not the tax invoice, something still owed). What is left to credit is total − credited + debited — a debit note's
  // value can be credited too. A debit note, on the other hand, has no limit: it is offered on every issued invoice.
  const livePayments = payments.state.status === "ok" ? payments.state.payments.some((p) => !p.voidedAt) : true;
  const voidBlocked =
    livePayments || credit.creditNotes.some((c) => c.status === "issued") || debit.debitNotes.some((d) => d.status === "issued") || billingNotes.length > 0;
  const canCredit = doc.totalSatang - credited + debited > 0 && (doc.isTaxInvoice || outstanding > 0);

  // The history again whenever the document or its payments change.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/accounting/audit?documentId=${encodeURIComponent(doc.id)}`, { cache: "no-store" });
        const rows: AuditEntry[] = res.ok ? await res.json() : [];
        if (!cancelled) setAudit(rows);
      } catch {
        if (!cancelled) setAudit([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [doc.id, doc.docNo, doc.externalNote, auditKey]);

  const afterPaymentChange = () => {
    payments.reload();
    setAuditKey((n) => n + 1);
    onChanged();
  };

  // ── Printing: one button, ต้นฉบับ + สำเนา in one file, named {us}_{number}_{customer}_{ชื่องาน} ──
  // Chrome names the PDF after document.title (see usePrintFileTitle). An outside document prints nothing here.
  const fileBase = external
    ? ""
    : paperFileBase({ sellerName: seller?.name ?? "", docNo: doc.docNo, buyerName: doc.buyerName, projectName: doc.projectName, fallback: "ใบแจ้งหนี้" });
  const markPrintTitle = usePrintFileTitle(fileBase);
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
        {external && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900" data-testid="external-banner">
            <p className="font-semibold">เอกสารนี้ออกจากที่อื่น — ข้อมูลด้านล่างคือที่บันทึกไว้ ไม่ใช่ต้นฉบับ</p>
            <p>ต้นฉบับเก็บไว้ที่: {doc.externalNote}</p>
          </div>
        )}
        <InvoicePaper
          ref={paperRef}
          doc={{ ...doc, salespersonName: paper?.salespersonName ?? "" }}
          seller={seller ?? { name: "", address: "", taxId: "", branchCode: "", phone: "", email: "" }}
          whtPercent={paper?.whtPercent ?? 0}
          printable={!external}
          voided={doc.status === "void"}
        />
      </div>

      <aside className="space-y-4 xl:sticky xl:top-6" aria-label="รายละเอียดเอกสาร">
        <div className="bg-white rounded-2xl border border-gray-200 p-5 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <span className="font-bold tabular-nums">{doc.docNo}</span>
            <StatusBadge status={status} />
          </div>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm tabular-nums">
            <dt className="text-gray-500">ยอดรวมสุทธิ</dt>
            <dd className="text-right font-semibold">{formatSatang(doc.totalSatang)}</dd>
            <dt className="text-gray-500">รับชำระแล้ว</dt>
            <dd className="text-right">{formatSatang(doc.paidSatang)}</dd>
            {credited > 0 && (
              <>
                <dt className="text-gray-500">ลดหนี้แล้ว</dt>
                <dd className="text-right">{formatSatang(credited)}</dd>
              </>
            )}
            {debited > 0 && (
              <>
                <dt className="text-gray-500">เพิ่มหนี้แล้ว</dt>
                <dd className="text-right" data-testid="invoice-debited">{formatSatang(debited)}</dd>
              </>
            )}
            <dt className="text-gray-500">ค้างชำระ</dt>
            <dd className="text-right font-semibold" data-testid="invoice-owed">{formatSatang(outstanding)}</dd>
            {credit.refundDueSatang > 0 && (
              <>
                <dt className="text-red-600 font-semibold">ต้องคืนเงินลูกค้า</dt>
                <dd className="text-right font-semibold text-red-600" data-testid="invoice-refund-due">{formatSatang(credit.refundDueSatang)}</dd>
              </>
            )}
            {doc.dueDate && (
              <>
                <dt className="text-gray-500">ครบกำหนด</dt>
                <dd className={`text-right ${status === "overdue" ? "text-red-600 font-semibold" : ""}`}>{formatDisplayDate(doc.dueDate)}</dd>
              </>
            )}
            {customerPoNo && (
              <>
                <dt className="text-gray-500">PO ลูกค้า</dt>
                <dd className="text-right wrap-anywhere" data-testid="invoice-customer-po">
                  {customerPoNo}
                  {/* An outside document: we do not know what its original says, so only its own papers are said not to print it. */}
                  {!external && <span className="block text-xs text-gray-500">(ไม่แสดงในเอกสาร)</span>}
                </dd>
              </>
            )}
          </dl>
          <BillingDateField
            doc={doc}
            onSaved={() => {
              setAuditKey((n) => n + 1);
              onChanged();
            }}
          />
          {doc.status === "issued" && outstanding > 0 && (
            <button
              type="button"
              onClick={() => {
                setRecorded(null);
                setPaying(true);
              }}
              disabled={payments.state.status !== "ok"}
              className="w-full px-3 py-2.5 rounded-xl bg-green-600 text-white font-semibold hover:bg-green-700 disabled:opacity-60"
            >
              รับชำระเงิน
            </button>
          )}
          {recorded && (
            <div role="status" className="rounded-xl border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-800 space-y-1">
              <p>บันทึกรับชำระแล้ว{recorded.receipt && <> — ออก{recorded.receipt.title} <span className="tabular-nums font-semibold">{recorded.receipt.docNo}</span></>}</p>
              {recorded.receipt && (
                <Link href={`/accounting/receipts/${recorded.receipt.id}`} className="font-semibold text-green-800 underline">
                  เปิด / พิมพ์ใบเสร็จ
                </Link>
              )}
            </div>
          )}
          {external ? (
            <button type="button" onClick={() => setEditingReference(true)} className="w-full px-3 py-2.5 rounded-xl border border-amber-300 text-amber-800 font-semibold hover:bg-amber-50">
              แก้เลขที่ / ที่เก็บต้นฉบับ
            </button>
          ) : (
            <>
              <BuyerTaxIdNotice buyerTaxId={doc.buyerTaxId} buyerNoTaxId={doc.buyerNoTaxId} />
              {doc.status !== "void" && (
                <PaperSignaturePicker
                  documentId={doc.id}
                  role={INVOICE_OUR_SIGN_ROLE}
                  issueDate={doc.issueDate}
                  signerId={doc.signerId}
                  signerName={doc.signerName}
                  signDate={doc.signDate}
                  onSaved={(fields) => {
                    onSignatureSaved(fields);
                    // The history gained a line (who signs, the date beside it).
                    setAuditKey((n) => n + 1);
                  }}
                />
              )}
              <button type="button" onClick={print} title="ต้นฉบับ + สำเนา ในไฟล์เดียว" className="w-full px-3 py-2.5 rounded-xl bg-sky-600 text-white font-semibold hover:bg-sky-700">
                พิมพ์ / บันทึก PDF
              </button>
              <p className="text-xs text-gray-500">ได้ต้นฉบับ + สำเนาในไฟล์เดียว — เลือกเครื่องพิมพ์ «Save as PDF» เพื่อบันทึกเป็นไฟล์ PDF</p>
            </>
          )}
        </div>

        <PaymentsPanel
          state={payments.state}
          onChanged={() => {
            // A void or a 50 ทวิ change makes "just recorded …" old news.
            setRecorded(null);
            afterPaymentChange();
          }}
          onRetry={payments.reload}
        />

        {doc.status === "issued" && (
          <div className="bg-white rounded-2xl border border-gray-200 p-5 space-y-2 text-sm" data-testid="invoice-credit">
            {credit.creditNotes.length > 0 && (
              <ul className="space-y-1">
                {credit.creditNotes.map((c) => (
                  <li key={c.id} className="flex justify-between gap-2 tabular-nums">
                    <Link href={`/accounting/credit-notes/${c.id}`} className={`font-semibold ${c.status === "void" ? "text-gray-400 line-through" : "text-sky-700 hover:text-sky-800"}`}>
                      ใบลดหนี้ {c.docNo}
                    </Link>
                    <span className={c.status === "void" ? "text-gray-400" : "text-gray-700"}>{formatSatang(c.totalSatang)}</span>
                  </li>
                ))}
              </ul>
            )}
            {debit.debitNotes.length > 0 && (
              <ul className="space-y-1">
                {debit.debitNotes.map((d) => (
                  <li key={d.id} className="flex justify-between gap-2 tabular-nums">
                    <Link href={`/accounting/debit-notes/${d.id}`} className={`font-semibold ${d.status === "void" ? "text-gray-400 line-through" : "text-sky-700 hover:text-sky-800"}`}>
                      ใบเพิ่มหนี้ {d.docNo}
                    </Link>
                    <span className={d.status === "void" ? "text-gray-400" : "text-gray-700"}>{formatSatang(d.totalSatang)}</span>
                  </li>
                ))}
              </ul>
            )}
            {credit.refundDueSatang > 0 && (
              <button type="button" onClick={() => setDialog("refund")} className="w-full px-3 py-2 rounded-xl border border-red-200 text-red-700 font-semibold hover:bg-red-50">
                บันทึกคืนเงินลูกค้า
              </button>
            )}
            {canCredit && (
              <Link href={`/accounting/credit-notes/new?invoice=${encodeURIComponent(doc.id)}`} className="block text-center px-3 py-2 rounded-xl border border-amber-300 text-amber-800 font-semibold hover:bg-amber-50">
                ออกใบลดหนี้
              </Link>
            )}
            {/* Indigo, to be told from the amber credit button: a debit note adds value, so it has no upper limit and is offered on every issued invoice. */}
            <Link href={`/accounting/debit-notes/new?invoice=${encodeURIComponent(doc.id)}`} className="block text-center px-3 py-2 rounded-xl border border-indigo-300 text-indigo-800 font-semibold hover:bg-indigo-50">
              ออกใบเพิ่มหนี้
            </Link>
            {voidBlocked ? (
              <p className="text-xs text-gray-500" data-testid="invoice-void-blocked">ยกเลิกใบแจ้งหนี้ได้เมื่อไม่มีรายการรับชำระ ใบลดหนี้ ใบเพิ่มหนี้ หรือใบวางบิลที่ยังเปิดอยู่</p>
            ) : (
              <button type="button" onClick={() => setDialog("void")} className="w-full px-3 py-2 rounded-xl border border-gray-300 text-gray-700 font-semibold hover:bg-gray-50">
                ยกเลิกใบแจ้งหนี้
              </button>
            )}
          </div>
        )}
        {doc.status === "void" && (
          <div role="status" className="rounded-xl border border-gray-300 bg-gray-50 px-4 py-3 text-sm text-gray-700">
            <p className="font-semibold">ใบแจ้งหนี้นี้ถูกยกเลิกแล้ว</p>
            {doc.voidReason && <p>เหตุผล: {doc.voidReason}</p>}
          </div>
        )}
        {dialog === "void" && (
          <VoidDocumentDialog
            url={`/api/accounting/documents/${encodeURIComponent(doc.id)}/void`}
            title={`ยกเลิกใบแจ้งหนี้ ${doc.docNo ?? ""}?`}
            effects={[
              "เลขที่ยังอยู่ในทะเบียน ทำเครื่องหมาย ยกเลิก พร้อมเหตุผล — ใช้เมื่อส่งเอกสารให้ลูกค้าไปแล้ว (เอกสารทดสอบให้ลบแทน)",
              "รายการขายใน dashboard ที่สร้างจากใบนี้จะถูกลบ (รวมต้นทุนที่กรอกไว้)",
              "เครื่องที่ลงทะเบียนจากใบนี้ที่ยังไม่มีประวัติบริการจะถูกลบ",
              ...(doc.salesOrderId ? ["จำนวนที่ส่งในใบนี้จะกลับไปค้างใน PO ลูกค้า"] : []),
            ]}
            onCancel={() => setDialog(null)}
            onDone={() => {
              setDialog(null);
              onChanged();
            }}
          />
        )}
        {dialog === "refund" && (
          <RefundDialog
            invoice={{ id: doc.id, docNo: doc.docNo, issueDate: doc.issueDate }}
            refundDueSatang={credit.refundDueSatang}
            bankAccounts={bankAccounts}
            onCancel={() => setDialog(null)}
            onDone={() => {
              setDialog(null);
              afterPaymentChange();
            }}
          />
        )}

        {billingNotes.length > 0 && (
          <div className="bg-white rounded-2xl border border-gray-200 p-5 text-sm space-y-1" data-testid="invoice-billing-notes">
            <p className="text-gray-700">อยู่ในใบวางบิล</p>
            {billingNotes.map((b) => (
              <Link key={b.id} href={`/accounting/billing-notes/${b.id}`} className="block font-semibold text-sky-700 hover:text-sky-800 tabular-nums">
                {b.docNo} ({formatDisplayDate(b.issueDate)}) →
              </Link>
            ))}
          </div>
        )}

        {fromBillingNote && (
          <div className="bg-white rounded-2xl border border-gray-200 p-5 text-sm">
            <FromBillingNoteLink note={fromBillingNote} />
          </div>
        )}

        {doc.salesOrderId && (
          <div className="bg-white rounded-2xl border border-gray-200 p-5 text-sm">
            <Link href={`/accounting/sales-orders/${encodeURIComponent(doc.salesOrderId)}`} className="font-semibold text-sky-700 hover:text-sky-800">
              ส่งของจาก PO ลูกค้า {doc.customerPoNo || ""} →
            </Link>
          </div>
        )}

        {doc.salesRecordId && (
          <div className="bg-white rounded-2xl border border-gray-200 p-5 text-sm space-y-2">
            <p className="text-gray-700">ระบบบันทึกยอดขายใบนี้ใน dashboard แล้ว — กรอกต้นทุนได้ที่รายการขาย</p>
            <Link href={`/dashboard?edit=${encodeURIComponent(doc.salesRecordId)}`} className="font-semibold text-sky-700 hover:text-sky-800">
              เปิดรายการขายใน dashboard →
            </Link>
          </div>
        )}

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

        <button type="button" onClick={onDelete} className="w-full px-4 py-2.5 rounded-xl border border-red-200 text-red-600 font-semibold hover:bg-red-50">
          ลบเอกสาร
        </button>
      </aside>
      {editingReference && (
        <ReferenceDialog
          doc={doc}
          onCancel={() => setEditingReference(false)}
          onSaved={() => {
            setEditingReference(false);
            onChanged();
          }}
        />
      )}
      {paying && payments.state.status === "ok" && (
        <PaymentDialog
          invoice={{ id: doc.id, docNo: doc.docNo, issueDate: doc.issueDate, totalSatang: doc.totalSatang }}
          context={payments.state.context}
          bankAccounts={bankAccounts}
          onCancel={() => setPaying(false)}
          onRecorded={(result) => {
            setPaying(false);
            setRecorded(result);
            afterPaymentChange();
          }}
        />
      )}
    </div>
  );
}

/** Fixing a typo in an outside document's number or storage note — the reason goes in the audit log. */
function ReferenceDialog({ doc, onCancel, onSaved }: { doc: LoadedDocument; onCancel: () => void; onSaved: () => void }) {
  const [docNo, setDocNo] = useState(doc.docNo ?? "");
  const [externalNote, setExternalNote] = useState(doc.externalNote);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useModalEscape(ref, () => {
    if (!busy) onCancel();
  });

  const save = async () => {
    if (busy) return;
    if (!reason.trim()) {
      setError("กรุณาบอกเหตุผลที่แก้");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/accounting/documents/${encodeURIComponent(doc.id)}/external`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ docNo, externalNote, reason }),
      });
      if (!res.ok) {
        setError(await errorMessageOf(res, "แก้ไขไม่สำเร็จ"));
        return;
      }
      onSaved();
    } catch {
      setError("แก้ไขไม่สำเร็จ ตรวจสอบการเชื่อมต่อแล้วลองใหม่");
    } finally {
      setBusy(false);
    }
  };

  const field = "w-full border border-gray-200 rounded-xl px-3 py-2 outline-none focus:ring-2 focus:ring-sky-500";
  return (
    <div className="fixed inset-0 z-110 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => !busy && onCancel()}></div>
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby="reference-title" className="relative bg-white rounded-2xl shadow-2xl p-6 w-full max-w-md space-y-3">
        <h2 id="reference-title" className="text-lg font-bold text-gray-900">แก้เลขที่ / ที่เก็บต้นฉบับ</h2>
        <p className="text-sm text-gray-600">สำหรับแก้ที่พิมพ์ผิดเท่านั้น — ถ้ายอดเงินหรือรายการผิด ให้ลบแล้วบันทึกใหม่</p>
        <div>
          <label htmlFor="ref-docNo" className="block text-sm font-semibold text-gray-700 mb-1">เลขที่ตามเอกสารจริง</label>
          <input id="ref-docNo" className={field} value={docNo} onChange={(e) => setDocNo(e.target.value)} />
        </div>
        <div>
          <label htmlFor="ref-note" className="block text-sm font-semibold text-gray-700 mb-1">เก็บต้นฉบับไว้ที่</label>
          <input id="ref-note" className={field} value={externalNote} onChange={(e) => setExternalNote(e.target.value)} />
        </div>
        <div>
          <label htmlFor="ref-reason" className="block text-sm font-semibold text-gray-700 mb-1">เหตุผลที่แก้ <span className="text-red-500">*</span></label>
          <input id="ref-reason" className={field} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="เช่น พิมพ์เลขที่ผิด" />
        </div>
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        <div className="flex gap-3 pt-2">
          <button type="button" onClick={onCancel} disabled={busy} className="flex-1 px-4 py-2.5 rounded-xl border border-gray-300 font-semibold hover:bg-gray-50 disabled:opacity-60">ยกเลิก</button>
          <button type="button" onClick={() => void save()} disabled={busy} className="flex-1 px-4 py-2.5 rounded-xl bg-sky-600 text-white font-semibold hover:bg-sky-700 disabled:opacity-60">
            {busy ? "กำลังบันทึก…" : "บันทึก"}
          </button>
        </div>
      </div>
    </div>
  );
}
