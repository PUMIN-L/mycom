"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import AccountingFrame from "../../AccountingFrame";
import DocumentDeleteDialog, { type DeletionImpactView } from "../../DocumentDeleteDialog";
import VoidDocumentDialog from "../../VoidDocumentDialog";
import Spinner from "../../../components/Spinner";
import { errorMessageOf } from "../../../lib/apiErrorMessage";
import { bangkokDateString, formatDisplayDate } from "../../../lib/dateFormat";
import { formatSatang, lineGrossSatang } from "../../../lib/accounting/money";
import { debitNoteKind } from "../../../lib/accounting/debitRules";
import type { DocLineInput } from "../../../lib/accounting/invoiceRules";

export default function DebitNotePage() {
  const { id } = useParams<{ id: string }>();
  const [title, setTitle] = useState("ใบเพิ่มหนี้");
  return (
    <AccountingFrame tab="debits" title={title} wide>
      <DebitNote id={String(id)} onTitle={setTitle} />
    </AccountingFrame>
  );
}

interface DebitDocument {
  id: string;
  docType: string;
  docNo: string | null;
  status: string;
  isTaxInvoice: boolean;
  issueDate: string;
  buyerName: string;
  vatRate: number;
  /** The value of the invoice it was added to, before VAT, as it stood — null on an older row. */
  refValueSatang: number | null;
  vatBaseSatang: number;
  vatSatang: number;
  totalSatang: number;
  /** The reason (why it was added). */
  note: string;
  /** The หมายเหตุ written under the reason — "" when none. */
  remark: string;
  voidReason: string | null;
  voidedAt: string | null;
  lines: (Pick<DocLineInput, "lineType" | "name" | "description" | "qty" | "unit" | "unitPriceSatang" | "discountSatang"> & { id?: string })[];
}

interface Loaded {
  document: DebitDocument;
  impact: DeletionImpactView;
  /** The invoice it was added to — absent from an older answer. */
  debitOf?: { id: string; docNo: string | null; issueDate: string; isTaxInvoice: boolean; creditDays: number | null };
}

type State = { status: "loading" } | { status: "error"; message: string } | ({ status: "ok" } & Loaded);

/**
 * One debit note, on screen: why it was made, its lines and the five values — and voiding or deleting it. Its printed
 * paper is the next step (like the credit note's), so there is no print button yet.
 */
function DebitNote({ id, onTitle }: { id: string; onTitle: (title: string) => void }) {
  const router = useRouter();
  const [state, setState] = useState<State>({ status: "loading" });
  const [reload, setReload] = useState(0);
  const [dialog, setDialog] = useState<"void" | "delete" | null>(null);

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

  const { document: doc, impact, debitOf } = state;
  const voided = doc.status === "void";
  const refValueSatang = doc.refValueSatang ?? 0;

  return (
    <div className="grid grid-cols-1 xl:grid-cols-[1fr_20rem] gap-6 items-start">
      <div className="min-w-0">
        <section className="bg-white rounded-2xl border border-gray-200 p-6 space-y-4 text-sm" data-testid="debit-details" aria-label="ข้อมูลใบเพิ่มหนี้">
          <div>
            <h2 className="text-lg font-bold text-gray-900">ใบเพิ่มหนี้</h2>
            <p className="text-xs text-gray-500">{debitNoteKind(doc.isTaxInvoice)}</p>
          </div>
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1">
            <dt className="text-gray-500">วันที่</dt>
            <dd className="tabular-nums">{formatDisplayDate(doc.issueDate)}</dd>
            <dt className="text-gray-500">ลูกค้า</dt>
            <dd>{doc.buyerName}</dd>
            <dt className="text-gray-500">อ้างอิง</dt>
            <dd className="tabular-nums">
              {debitOf ? (
                <Link href={`/accounting/invoices/${debitOf.id}`} className="font-semibold text-sky-700 hover:text-sky-800">{debitOf.docNo}</Link>
              ) : "—"}
            </dd>
            <dt className="text-gray-500">เหตุที่เพิ่มหนี้</dt>
            <dd>{doc.note}</dd>
            {doc.remark.trim() !== "" && (
              <>
                <dt className="text-gray-500">หมายเหตุ</dt>
                {/* Written with line breaks: kept as they were. */}
                <dd className="whitespace-pre-line">{doc.remark}</dd>
              </>
            )}
          </dl>

          <div className="overflow-x-auto">
            <table className="w-full tabular-nums">
              <thead>
                <tr className="text-gray-600 border-b border-gray-200">
                  <th className="py-2 pr-2 text-left font-semibold">รายการ</th>
                  <th className="py-2 pr-2 text-left font-semibold">ประเภท</th>
                  <th className="py-2 pr-2 text-right font-semibold">จำนวน</th>
                  <th className="py-2 pr-2 text-left font-semibold">หน่วย</th>
                  <th className="py-2 pr-2 text-right font-semibold">ราคา/หน่วย</th>
                  <th className="py-2 text-right font-semibold">จำนวนเงิน</th>
                </tr>
              </thead>
              <tbody>
                {doc.lines.map((l, i) => (
                  <tr key={l.id ?? i} className="border-b border-gray-100 align-top">
                    <td className="py-2 pr-2">
                      <span>{l.name}</span>
                      {l.description?.trim() && <p className="text-xs text-gray-500 whitespace-pre-line">{l.description}</p>}
                    </td>
                    <td className="py-2 pr-2">{l.lineType === "service" ? "บริการ" : "สินค้า"}</td>
                    <td className="py-2 pr-2 text-right">{l.qty}</td>
                    <td className="py-2 pr-2">{l.unit}</td>
                    <td className="py-2 pr-2 text-right">{formatSatang(l.unitPriceSatang)}</td>
                    <td className="py-2 text-right">{formatSatang(lineGrossSatang(l) - l.discountSatang)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-1 tabular-nums max-w-md ml-auto">
            <dt>มูลค่าตามเอกสารเดิม</dt>
            <dd className="text-right">{formatSatang(refValueSatang)}</dd>
            <dt>มูลค่าที่ถูกต้อง</dt>
            <dd className="text-right">{formatSatang(refValueSatang + doc.vatBaseSatang)}</dd>
            <dt>ผลต่าง</dt>
            <dd className="text-right">{formatSatang(doc.vatBaseSatang)}</dd>
            <dt>ภาษีมูลค่าเพิ่ม {doc.vatRate}%</dt>
            <dd className="text-right">{formatSatang(doc.vatSatang)}</dd>
            <dt className="font-bold border-t border-gray-200 pt-1">รวมเพิ่มหนี้ทั้งสิ้น</dt>
            <dd className="font-bold text-right border-t border-gray-200 pt-1">{formatSatang(doc.totalSatang)}</dd>
          </dl>
        </section>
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
