"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import AccountingFrame from "../../AccountingFrame";
import DebitNotePaper, { DEBIT_NOTE_OUR_SIGN_ROLE, type DebitNotePaperHandle, type DebitPaperDocument } from "../DebitNotePaper";
import PaperSignaturePicker from "../../PaperSignaturePicker";
import type { PaperSignatureFields } from "../../paperSignature";
import DocumentDeleteDialog, { type DeletionImpactView } from "../../DocumentDeleteDialog";
import VoidDocumentDialog from "../../VoidDocumentDialog";
import BuyerTaxIdNotice from "../../BuyerTaxIdNotice";
import { usePrintFileTitle } from "../../usePrintFileTitle";
import Spinner from "../../../components/Spinner";
import { errorMessageOf } from "../../../lib/apiErrorMessage";
import { bangkokDateString, formatDisplayDate } from "../../../lib/dateFormat";
import { paperFileBase } from "../../../lib/accounting/billingFileName";
import { formatSatang } from "../../../lib/accounting/money";
import type { SellerProfile } from "../../../lib/accounting/types";

export default function DebitNotePage() {
  const { id } = useParams<{ id: string }>();
  const [title, setTitle] = useState("ใบเพิ่มหนี้");
  return (
    <AccountingFrame tab="debits" title={title} wide>
      <DebitNote id={String(id)} onTitle={setTitle} />
    </AccountingFrame>
  );
}

interface Loaded {
  document: DebitPaperDocument &
    Partial<PaperSignatureFields> & {
      id: string;
      docType: string;
      voidReason: string | null;
      voidedAt: string | null;
      /** The "no tax id" tick (v67) — absent from an older answer. */
      buyerNoTaxId?: boolean;
    };
  seller: SellerProfile | null;
  impact: DeletionImpactView;
  /** ผู้ขาย and the customer's usual withholding rate — what the paper prints and works its withholding from. */
  paper?: { salespersonName: string; whtPercent: number } | null;
  /** The invoice it was added to; `creditDays` is that invoice's เครดิต (null: none), the paper counts it from the debit note's date. Absent from an older answer. */
  debitOf?: { id: string; docNo: string | null; issueDate: string; isTaxInvoice: boolean; creditDays: number | null };
}

type State = { status: "loading" } | { status: "error"; message: string } | ({ status: "ok" } & Loaded);

const EMPTY_SELLER: SellerProfile = { name: "", address: "", taxId: "", branchCode: "", phone: "", email: "" };

/** One debit note: the paper to print (§86/9), and voiding or deleting it. */
function DebitNote({ id, onTitle }: { id: string; onTitle: (title: string) => void }) {
  const router = useRouter();
  const [state, setState] = useState<State>({ status: "loading" });
  const [reload, setReload] = useState(0);
  const [dialog, setDialog] = useState<"void" | "delete" | null>(null);
  const paperRef = useRef<DebitNotePaperHandle>(null);

  // ── Printing: one button, ต้นฉบับ + สำเนา in one file, named {us}_{number}_{customer}_{ชื่องาน} ──
  // Chrome names the PDF after document.title (see usePrintFileTitle). The hook is called before the early returns below; until
  // the debit note has loaded the name is empty and the title is left alone.
  const fileBase =
    state.status === "ok"
      ? paperFileBase({ sellerName: state.seller?.name ?? "", docNo: state.document.docNo, buyerName: state.document.buyerName, projectName: state.document.projectName, fallback: "ใบเพิ่มหนี้" })
      : "";
  const markPrintTitle = usePrintFileTitle(fileBase);
  const print = () => {
    markPrintTitle(); // some browsers read the title before `beforeprint` has run
    // The paper cuts itself into sheets from what it measured in the real font: make sure that is done
    // (usually it is, and this is synchronous) — if the font is still arriving, wait for it, then print.
    const ready = paperRef.current?.prepareForPrint();
    if (ready) void ready.then(() => window.print(), () => window.print());
    else window.print();
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/accounting/documents/${encodeURIComponent(id)}`, { cache: "no-store" });
        if (!res.ok) {
          const message = await errorMessageOf(res, "โหลดใบเพิ่มหนี้ไม่สำเร็จ");
          if (!cancelled) setState({ status: "error", message });
          return;
        }
        const body: Loaded = await res.json();
        if (cancelled) return;
        if (body.document?.docType !== "DN") {
          setState({ status: "error", message: "เอกสารนี้ไม่ใช่ใบเพิ่มหนี้" });
          return;
        }
        setState({ status: "ok", ...body });
        onTitle(body.document.docNo ? `ใบเพิ่มหนี้ ${body.document.docNo}` : "ใบเพิ่มหนี้");
      } catch {
        if (!cancelled) setState({ status: "error", message: "โหลดใบเพิ่มหนี้ไม่สำเร็จ ตรวจสอบการเชื่อมต่อแล้วลองใหม่" });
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
          <button type="button" onClick={() => { setState({ status: "loading" }); setReload((n) => n + 1); }}
            className="px-5 py-2.5 rounded-xl border border-gray-300 font-semibold hover:bg-gray-50">ลองใหม่</button>
          <Link href="/accounting/debit-notes" className="px-5 py-2.5 rounded-xl border border-gray-300 font-semibold hover:bg-gray-50">กลับไปรายการ</Link>
        </div>
      </div>
    );
  }

  const { document: doc, seller, impact, paper, debitOf } = state;
  const voided = doc.status === "void";

  return (
    <div className="grid grid-cols-1 xl:grid-cols-[1fr_20rem] gap-6 items-start">
      <div className="min-w-0">
        <DebitNotePaper
          ref={paperRef}
          doc={{ ...doc, salespersonName: paper?.salespersonName ?? "" }}
          invoice={debitOf ?? null}
          seller={seller ?? EMPTY_SELLER}
          whtPercent={paper?.whtPercent ?? 0}
        />
      </div>
      <aside className="space-y-4 xl:sticky xl:top-6" aria-label="รายละเอียดใบเพิ่มหนี้">
        <div className="bg-white rounded-2xl border border-gray-200 p-5 space-y-3 text-sm">
          <div className="flex items-center justify-between gap-3">
            <span className="font-bold tabular-nums">{doc.docNo}</span>
            <span className={`inline-block px-3 py-1 rounded-md font-semibold ${voided ? "bg-gray-100 text-gray-400 line-through" : "bg-indigo-100 text-indigo-800"}`}>
              {voided ? "ยกเลิก" : "ออกแล้ว"}
            </span>
          </div>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 tabular-nums">
            <dt className="text-gray-500">ยอดเพิ่มหนี้</dt>
            <dd className="text-right font-semibold">{formatSatang(doc.totalSatang)}</dd>
            <dt className="text-gray-500">ของใบแจ้งหนี้</dt>
            <dd className="text-right">
              {debitOf ? (
                <Link href={`/accounting/invoices/${debitOf.id}`} className="font-semibold text-sky-700 hover:text-sky-800">{debitOf.docNo}</Link>
              ) : "—"}
            </dd>
          </dl>
          {voided && (
            <div role="status" className="rounded-xl border border-gray-300 bg-gray-50 px-3 py-2 text-gray-700">
              <p className="font-semibold">ยกเลิกแล้ว{doc.voidedAt && ` · ${formatDisplayDate(bangkokDateString(new Date(doc.voidedAt)))}`}</p>
              {doc.voidReason && <p>เหตุผล: {doc.voidReason}</p>}
            </div>
          )}
          <BuyerTaxIdNotice buyerTaxId={doc.buyerTaxId} buyerNoTaxId={doc.buyerNoTaxId} />
          {!voided && (
            <PaperSignaturePicker
              documentId={doc.id}
              role={DEBIT_NOTE_OUR_SIGN_ROLE}
              issueDate={doc.issueDate}
              signerId={doc.signerId}
              signerName={doc.signerName}
              signDate={doc.signDate}
              onSaved={(fields) => setState((prev) => (prev.status === "ok" ? { ...prev, document: { ...prev.document, ...fields } } : prev))}
            />
          )}
          <button type="button" onClick={print} title="ต้นฉบับ + สำเนา ในไฟล์เดียว" className="w-full px-3 py-2.5 rounded-xl bg-sky-600 text-white font-semibold hover:bg-sky-700">
            พิมพ์ / บันทึก PDF
          </button>
          <p className="text-xs text-gray-500">ได้ต้นฉบับ + สำเนาในไฟล์เดียว — เลือกเครื่องพิมพ์ «Save as PDF» เพื่อบันทึกเป็นไฟล์ PDF</p>
          {!voided && (
            <button type="button" onClick={() => setDialog("void")} className="w-full px-3 py-2.5 rounded-xl border border-gray-300 text-gray-700 font-semibold hover:bg-gray-50">
              ยกเลิกใบเพิ่มหนี้
            </button>
          )}
          <button type="button" onClick={() => setDialog("delete")} className="w-full px-3 py-2 rounded-xl text-red-600 font-semibold hover:bg-red-50">
            ลบเอกสาร
          </button>
        </div>
      </aside>
      {dialog === "void" && (
        <VoidDocumentDialog
          url={`/api/accounting/debit-notes/${encodeURIComponent(doc.id)}/void`}
          title={`ยกเลิกใบเพิ่มหนี้ ${doc.docNo ?? ""}?`}
          effects={[
            "เลขที่ยังอยู่ในทะเบียน ทำเครื่องหมาย ยกเลิก พร้อมเหตุผล",
            `ยอด ${formatSatang(doc.totalSatang)} บาท ออกจากยอดของใบแจ้งหนี้ ${debitOf?.docNo ?? ""}`,
            "ยอดขายใน dashboard ของใบนี้จะถูกลบ (รวมต้นทุนที่กรอกไว้)",
            "ถ้าลูกค้าชำระยอดของใบนี้แล้ว จะยกเลิกไม่ได้ — ยกเลิกรายการรับชำระก่อน",
          ]}
          onCancel={() => setDialog(null)}
          onDone={() => {
            setDialog(null);
            setReload((n) => n + 1);
          }}
        />
      )}
      {dialog === "delete" && (
        <DocumentDeleteDialog
          documentId={doc.id}
          label={doc.docNo ?? "ใบเพิ่มหนี้"}
          impact={impact}
          docType="DN"
          onCancel={() => setDialog(null)}
          onDeleted={() => router.push(debitOf ? `/accounting/invoices/${debitOf.id}` : "/accounting/debit-notes")}
        />
      )}
    </div>
  );
}
