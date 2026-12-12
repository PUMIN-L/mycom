"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import AccountingFrame from "../../AccountingFrame";
import DatePicker from "../../../components/DatePicker";
import SearchableDropdown from "../../../components/SearchableDropdown";
import Spinner from "../../../components/Spinner";
import { useModalEscape } from "../../../components/useModalEscape";
import { errorMessageOf } from "../../../lib/apiErrorMessage";
import { bangkokDateString, formatDisplayDate, isValidDateString, toLocalDateString } from "../../../lib/dateFormat";
import { formatSatang, lineGrossSatang, parseBahtToSatang } from "../../../lib/accounting/money";
import { owedSatang } from "../../../lib/accounting/creditRules";
import {
  DEBIT_LIMITS,
  DEBIT_REASONS,
  debitNoteKind,
  debitNoteProblems,
  debitTotals,
  debitValues,
  type DebitInvoice,
  type DebitNoteInput,
} from "../../../lib/accounting/debitRules";
import type { DocLineInput } from "../../../lib/accounting/invoiceRules";

export default function NewDebitNotePage() {
  return (
    <AccountingFrame tab="debits" title="ออกใบเพิ่มหนี้">
      {/* useSearchParams (?invoice=) needs a Suspense boundary. */}
      <Suspense>
        <NewDebitNote />
      </Suspense>
    </AccountingFrame>
  );
}

interface InvoiceView {
  id: string;
  docNo: string | null;
  issueDate: string;
  buyerName: string;
  isTaxInvoice: boolean;
  discountSatang: number;
  depositSatang?: number;
  lines: DocLineInput[];
}

interface ContextView {
  invoice: InvoiceView;
  debit: DebitInvoice;
}

type Load = { status: "loading" } | { status: "error"; message: string } | ({ status: "ok" } & ContextView);

/**
 * A line being written: text as typed; `from` — the invoice line it came from (its discount follows the quantity).
 * `description` — the line printed under the name on the paper (v62): the invoice line's, copied, and editable; "" for a typed line.
 */
interface LineDraft {
  key: number;
  from: { qty: number; discountSatang: number } | null;
  lineType: DocLineInput["lineType"];
  productId: string;
  name: string;
  description: string;
  qty: string;
  unit: string;
  price: string;
}

const OTHER_REASON = "__other";
const FIELD = "w-full border border-gray-200 rounded-xl px-3 py-2 outline-none focus:ring-2 focus:ring-sky-500";
const LABEL = "block text-sm font-semibold text-gray-700 mb-1";
const LINE_TYPES = [
  { value: "goods", label: "สินค้า" },
  { value: "service", label: "บริการ" },
];

/** The line as the API takes it — an invoice line's discount shared by the quantity added. */
function lineOf(d: LineDraft): DocLineInput {
  const qty = Number(d.qty.replace(/,/g, ""));
  const unitPriceSatang = d.price.trim() === "" ? -1 : parseBahtToSatang(d.price) ?? -1;
  const discountSatang =
    d.from && d.from.discountSatang > 0 && Number.isFinite(qty) && qty > 0 && d.from.qty > 0
      ? Math.min(Math.round((d.from.discountSatang * Math.round(qty * 100)) / Math.round(d.from.qty * 100)), Math.max(0, lineGrossSatang({ qty, unitPriceSatang, discountSatang: 0 })))
      : 0;
  return {
    lineType: d.lineType,
    productId: d.productId,
    name: d.name.trim(),
    description: d.description.trim(),
    qty: Number.isFinite(qty) ? qty : -1,
    unit: d.unit.trim(),
    unitPriceSatang,
    discountSatang,
    isMachine: false,
    serials: "",
    warrantyMonths: null,
  };
}

/**
 * A debit note against an issued invoice: why (a case §86/9 allows), its date, and what is added — the invoice's own
 * lines picked (quantity 1, to be changed) or a line typed in, each marked as goods or a service. Shows the values the
 * paper will print and the number it will get before it is issued. It adds value, so there is no upper limit.
 */
function NewDebitNote() {
  const router = useRouter();
  const search = useSearchParams();
  const invoiceId = search.get("invoice") ?? "";
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [reasonCase, setReasonCase] = useState<string>(DEBIT_REASONS[0]);
  const [detail, setDetail] = useState("");
  const [remark, setRemark] = useState("");
  const [issueDate, setIssueDate] = useState(bangkokDateString(new Date()));
  const [lines, setLines] = useState<LineDraft[]>([]);
  const [nextKey, setNextKey] = useState(1);
  const [attempted, setAttempted] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!invoiceId) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/accounting/debit-notes/context?invoice=${encodeURIComponent(invoiceId)}`, { cache: "no-store" });
        if (!res.ok) {
          const message = await errorMessageOf(res, "โหลดใบแจ้งหนี้ไม่สำเร็จ");
          if (!cancelled) setLoad({ status: "error", message });
          return;
        }
        const body = (await res.json()) as ContextView;
        if (cancelled) return;
        if (!body?.invoice || !Array.isArray(body.invoice.lines) || !body.debit) {
          setLoad({ status: "error", message: "โหลดใบแจ้งหนี้ไม่สำเร็จ" });
          return;
        }
        setLoad({ status: "ok", ...body });
      } catch {
        if (!cancelled) setLoad({ status: "error", message: "โหลดใบแจ้งหนี้ไม่สำเร็จ ตรวจสอบการเชื่อมต่อแล้วลองใหม่" });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [invoiceId]);

  // No invoice named: nothing to load.
  const shownLoad: Load = invoiceId ? load : { status: "error", message: "ไม่ได้ระบุใบแจ้งหนี้ — เปิดใบแจ้งหนี้ที่จะเพิ่มหนี้ แล้วกด «ออกใบเพิ่มหนี้»" };
  if (shownLoad.status === "loading") return <Spinner className="h-6 w-6 text-sky-600" />;
  if (shownLoad.status === "error") {
    return (
      <div className="space-y-3">
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{shownLoad.message}</p>
        <Link href="/accounting/invoices" className="text-sm font-semibold text-sky-700">← ใบแจ้งหนี้ทั้งหมด</Link>
      </div>
    );
  }
  const { invoice, debit } = shownLoad;

  const reason = reasonCase === OTHER_REASON ? detail.trim() : detail.trim() ? `${reasonCase} — ${detail.trim()}` : reasonCase;
  const input: DebitNoteInput = { invoiceId: invoice.id, issueDate, reason, remark: remark.trim(), lines: lines.map(lineOf) };
  const problems = debitNoteProblems(input, debit);
  const shown = attempted ? problems : { fields: {}, lines: {}, first: null };
  const totals = debitTotals(input, debit);
  const values = debitValues(debit, totals.vatBaseSatang);

  const addFromInvoice = (index: number) => {
    const l = invoice.lines[index];
    if (!l) return;
    setLines((ls) => [
      ...ls,
      {
        key: nextKey,
        from: { qty: l.qty, discountSatang: l.discountSatang },
        lineType: l.lineType,
        productId: l.productId,
        name: l.name,
        description: l.description ?? "",
        // One to start with — what is added is usually a few more, not the invoice's whole quantity; the admin changes it.
        qty: "1",
        unit: l.unit,
        price: formatSatang(l.unitPriceSatang),
      },
    ]);
    setNextKey((k) => k + 1);
  };
  // A typed line's type follows the case chosen: a service beyond the terms is a service, goods beyond the quantity are goods;
  // for the other cases (a price worked out too low, or a reason typed by hand) it follows the invoice — a service when every line of it is.
  const typedLineType = (): DocLineInput["lineType"] =>
    reasonCase === DEBIT_REASONS[1] ? "service" : reasonCase === DEBIT_REASONS[0] ? "goods" : invoice.lines.every((l) => l.lineType === "service") ? "service" : "goods";
  const addFree = () => {
    setLines((ls) => [...ls, { key: nextKey, from: null, lineType: typedLineType(), productId: "", name: "", description: "", qty: "1", unit: "", price: "" }]);
    setNextKey((k) => k + 1);
  };
  const change = (key: number, patch: Partial<LineDraft>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const review = () => {
    setAttempted(true);
    setError(null);
    if (problems.first) return;
    setConfirming(true);
  };
  const issue = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/accounting/debit-notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      if (!res.ok) {
        setConfirming(false);
        setError(await errorMessageOf(res, "ออกใบเพิ่มหนี้ไม่สำเร็จ"));
        return;
      }
      const doc: { id: string } = await res.json();
      router.replace(`/accounting/debit-notes/${doc.id}`);
    } catch {
      setConfirming(false);
      setError("ออกใบเพิ่มหนี้ไม่สำเร็จ ตรวจสอบการเชื่อมต่อแล้วลองใหม่");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4 max-w-5xl">
      <section className="bg-white rounded-2xl border border-gray-200 p-5 space-y-1 text-sm" aria-label="ใบแจ้งหนี้ที่เพิ่มหนี้">
        <p>
          เพิ่มหนี้ของ{invoice.isTaxInvoice ? "ใบแจ้งหนี้/ใบกำกับภาษี" : "ใบแจ้งหนี้"}{" "}
          <Link href={`/accounting/invoices/${invoice.id}`} className="font-semibold text-sky-700 hover:text-sky-800 tabular-nums">{invoice.docNo}</Link>
          {" · "}
          {formatDisplayDate(invoice.issueDate)} · {invoice.buyerName}
        </p>
        <p className="tabular-nums text-gray-700">
          ยอดรวม {formatSatang(debit.totalSatang)} บาท
          {debit.creditedSatang > 0 && <> · ลดหนี้ไปแล้ว {formatSatang(debit.creditedSatang)}</>}
          {debit.debitedSatang > 0 && <> · เพิ่มหนี้แล้ว {formatSatang(debit.debitedSatang)}</>} · รับชำระแล้ว {formatSatang(debit.paidSatang)} · ค้าง {formatSatang(owedSatang(debit))}
        </p>
        <p className="text-xs text-gray-500">{debitNoteKind(invoice.isTaxInvoice)}</p>
        {((invoice.discountSatang ?? 0) > 0 || (invoice.depositSatang ?? 0) > 0) && (
          <p className="text-xs text-amber-700">ใบแจ้งหนี้นี้มีส่วนลดท้ายบิลหรือหักเงินมัดจำ — ปรับราคาต่อหน่วยให้ตรงกับมูลค่าที่ลูกค้าจ่ายจริง</p>
        )}
      </section>

      <section className="bg-white rounded-2xl border border-gray-200 p-5 grid grid-cols-1 md:grid-cols-2 gap-4" aria-label="เหตุที่เพิ่มหนี้และวันที่">
        <div>
          <label htmlFor="debit-reasonCase" className={LABEL}>เหตุที่เพิ่มหนี้</label>
          <SearchableDropdown
            id="debit-reasonCase"
            value={reasonCase}
            onChange={setReasonCase}
            options={[...DEBIT_REASONS.map((r) => ({ value: r, label: r })), { value: OTHER_REASON, label: "อื่น ๆ (ระบุเอง)" }]}
            searchable={false}
          />
        </div>
        <div>
          <label htmlFor="debit-issueDate" className={LABEL}>วันที่ใบเพิ่มหนี้</label>
          <DatePicker id="debit-issueDate" selected={issueDate ? new Date(`${issueDate}T00:00:00`) : null}
            onChange={(d) => setIssueDate(d ? toLocalDateString(d) : "")} className={FIELD} />
          {shown.fields.issueDate && <p className="mt-1 text-sm text-red-600">{shown.fields.issueDate}</p>}
        </div>
        <div className="md:col-span-2">
          <label htmlFor="debit-detail" className={LABEL}>{reasonCase === OTHER_REASON ? "ระบุเหตุที่เพิ่มหนี้" : "รายละเอียดเพิ่ม (ไม่บังคับ)"}</label>
          <input id="debit-detail" className={FIELD} maxLength={DEBIT_LIMITS.reason - 120} value={detail} onChange={(e) => setDetail(e.target.value)}
            placeholder="เช่น ส่งสินค้าเพิ่ม 2 ชิ้น ตามใบส่งของเลขที่ …" aria-invalid={shown.fields.reason ? true : undefined} />
          {shown.fields.reason && <p className="mt-1 text-sm text-red-600">{shown.fields.reason}</p>}
          <p className="mt-1 text-xs text-gray-500">พิมพ์บนใบเพิ่มหนี้ว่า: {reason || "—"}</p>
        </div>
        <div className="md:col-span-2">
          <label htmlFor="debit-remark" className={LABEL}>หมายเหตุ (ไม่บังคับ)</label>
          <textarea id="debit-remark" className={FIELD} rows={3} maxLength={DEBIT_LIMITS.remark} value={remark} onChange={(e) => setRemark(e.target.value)}
            aria-invalid={shown.fields.remark ? true : undefined} />
          {shown.fields.remark && <p className="mt-1 text-sm text-red-600">{shown.fields.remark}</p>}
          <p className="mt-1 text-xs text-gray-500">พิมพ์ใต้สาเหตุในใบเพิ่มหนี้</p>
        </div>
      </section>

      <section className="bg-white rounded-2xl border border-gray-200 p-5 space-y-3" aria-labelledby="debit-lines">
        <h2 id="debit-lines" className="text-base font-bold text-gray-900">รายการที่เพิ่มหนี้</h2>
        <div className="flex flex-wrap gap-2">
          {invoice.lines.map((l, i) => (
            <button key={i} type="button" onClick={() => addFromInvoice(i)} className="px-3 py-1.5 rounded-lg border border-indigo-200 text-indigo-700 text-sm font-semibold hover:bg-indigo-50">
              + {l.name}
            </button>
          ))}
          <button type="button" onClick={addFree} className="px-3 py-1.5 rounded-lg border border-gray-300 text-gray-700 text-sm font-semibold hover:bg-gray-50">
            + พิมพ์รายการเอง
          </button>
        </div>
        {lines.length === 0 ? (
          <p className="text-sm text-gray-500">เลือกรายการจากใบแจ้งหนี้ที่ส่งเพิ่ม หรือพิมพ์รายการเอง (ค่าบริการเพิ่ม ราคาที่คิดต่ำไป)</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm tabular-nums" data-testid="debit-lines-table">
              <thead>
                <tr className="text-gray-600 border-b border-gray-200">
                  <th className="py-2 pr-2 text-left font-semibold">รายการ</th>
                  <th className="py-2 pr-2 text-left font-semibold w-32">ประเภท</th>
                  <th className="py-2 pr-2 text-right font-semibold w-24">จำนวน</th>
                  <th className="py-2 pr-2 text-left font-semibold w-24">หน่วย</th>
                  <th className="py-2 pr-2 text-right font-semibold w-36">ราคา/หน่วย</th>
                  <th className="py-2 pr-2 text-right font-semibold w-32">จำนวนเงิน</th>
                  <th className="w-10"><span className="sr-only">ลบ</span></th>
                </tr>
              </thead>
              <tbody>
                {lines.map((d, i) => {
                  const line = lineOf(d);
                  const p = shown.lines[i] ?? {};
                  const amount = line.qty > 0 && line.unitPriceSatang >= 0 ? lineGrossSatang(line) - line.discountSatang : null;
                  return (
                    <tr key={d.key} className="border-b border-gray-100 align-top">
                      <td className="py-2 pr-2">
                        <input aria-label={`ชื่อรายการที่ ${i + 1}`} className={FIELD} value={d.name} onChange={(e) => change(d.key, { name: e.target.value })} aria-invalid={p.name ? true : undefined} />
                        {p.name && <p className="mt-1 text-xs text-red-600">{p.name}</p>}
                        {/* A textarea, not a one-line input: the invoice's description keeps its line breaks (an input would strip them). */}
                        <textarea aria-label={`คำอธิบายรายการที่ ${i + 1}`} rows={2} maxLength={1000} className={`${FIELD} mt-1 text-xs`} value={d.description}
                          onChange={(e) => change(d.key, { description: e.target.value })} placeholder="คำอธิบาย (บรรทัดใต้ชื่อ — ไม่บังคับ)" />
                        {d.from && d.from.discountSatang > 0 && <p className="mt-1 text-xs text-gray-500">หักส่วนลดของรายการตามสัดส่วนจำนวน</p>}
                      </td>
                      <td className="py-2 pr-2">
                        {/* Every line says whether it is goods or a service: the withholding tax counts a debit note's services, so a service typed on an invoice of goods must be markable. */}
                        <label htmlFor={`debit-line-${d.key}-type`} className="sr-only">{`ประเภทรายการที่ ${i + 1}`}</label>
                        <SearchableDropdown
                          id={`debit-line-${d.key}-type`}
                          value={d.lineType}
                          onChange={(v) => change(d.key, { lineType: v === "service" ? "service" : "goods" })}
                          options={LINE_TYPES}
                          searchable={false}
                          buttonClassName="h-[42px] rounded-xl !border-gray-200"
                        />
                      </td>
                      <td className="py-2 pr-2">
                        <input aria-label={`จำนวนรายการที่ ${i + 1}`} inputMode="decimal" className={`${FIELD} text-right`} value={d.qty} onChange={(e) => change(d.key, { qty: e.target.value })} aria-invalid={p.qty ? true : undefined} />
                        {p.qty && <p className="mt-1 text-xs text-red-600">{p.qty}</p>}
                      </td>
                      <td className="py-2 pr-2">
                        <input aria-label={`หน่วยรายการที่ ${i + 1}`} className={FIELD} value={d.unit} onChange={(e) => change(d.key, { unit: e.target.value })} />
                      </td>
                      <td className="py-2 pr-2">
                        <input aria-label={`ราคาต่อหน่วยรายการที่ ${i + 1}`} inputMode="decimal" className={`${FIELD} text-right`} value={d.price} onChange={(e) => change(d.key, { price: e.target.value })} aria-invalid={p.unitPriceSatang ? true : undefined} />
                        {(p.unitPriceSatang || p.discountSatang) && <p className="mt-1 text-xs text-red-600">{p.unitPriceSatang || p.discountSatang}</p>}
                      </td>
                      <td className="py-2 pr-2 text-right pt-4">{amount === null ? "—" : formatSatang(amount)}</td>
                      <td className="py-2 text-center pt-3">
                        <button type="button" onClick={() => setLines((ls) => ls.filter((l) => l.key !== d.key))} aria-label={`ลบรายการที่ ${i + 1}`} className="text-gray-400 hover:text-red-600 text-lg leading-none">
                          ×
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {shown.fields.lines && <p className="text-sm text-red-600">{shown.fields.lines}</p>}
      </section>

      <section className="bg-white rounded-2xl border border-gray-200 p-5" aria-label="มูลค่าบนใบเพิ่มหนี้">
        <dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-1 text-sm tabular-nums max-w-md ml-auto" data-testid="debit-values">
          <dt>มูลค่าตาม{invoice.isTaxInvoice ? "ใบกำกับภาษี" : "ใบแจ้งหนี้"}เดิม{(debit.creditedBaseSatang > 0 || debit.debitedBaseSatang > 0) && " (รวมที่ปรับครั้งก่อน)"}</dt>
          <dd className="text-right">{formatSatang(values.originalSatang)}</dd>
          <dt>มูลค่าที่ถูกต้อง</dt>
          <dd className="text-right">{formatSatang(values.correctSatang)}</dd>
          <dt>ผลต่าง</dt>
          <dd className="text-right">{formatSatang(values.differenceSatang)}</dd>
          <dt>ภาษีมูลค่าเพิ่ม {debit.vatRate}%</dt>
          <dd className="text-right">{formatSatang(totals.vatSatang)}</dd>
          <dt className="font-bold border-t border-gray-200 pt-1">รวมเพิ่มหนี้ทั้งสิ้น</dt>
          <dd className="font-bold text-right border-t border-gray-200 pt-1">{formatSatang(totals.totalSatang)}</dd>
        </dl>
        {shown.fields.total && <p className="text-sm text-red-600 text-right mt-1">{shown.fields.total}</p>}
      </section>

      {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      <div className="flex flex-wrap gap-3 justify-end">
        <Link href={`/accounting/invoices/${invoice.id}`} className="px-5 py-2.5 rounded-xl border border-gray-300 font-semibold hover:bg-gray-50">ยกเลิก</Link>
        <button type="button" onClick={review} disabled={busy} className="px-5 py-2.5 rounded-xl bg-indigo-600 text-white font-semibold hover:bg-indigo-700 disabled:opacity-60">
          ออกใบเพิ่มหนี้
        </button>
      </div>
      {confirming && (
        <IssueDebitDialog
          issueDate={issueDate}
          totalSatang={totals.totalSatang}
          invoiceNo={invoice.docNo}
          busy={busy}
          onCancel={() => setConfirming(false)}
          onConfirm={() => void issue()}
        />
      )}
    </div>
  );
}

/** Says the number it will get, and that it cannot be edited once issued. */
function IssueDebitDialog({
  issueDate,
  totalSatang,
  invoiceNo,
  busy,
  onCancel,
  onConfirm,
}: {
  issueDate: string;
  totalSatang: number;
  invoiceNo: string | null;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [nextNo, setNextNo] = useState<string | null>(null);
  useModalEscape(ref, () => {
    if (!busy) onCancel();
  });
  useEffect(() => {
    if (!isValidDateString(issueDate)) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/accounting/documents/next-number?type=DN&date=${encodeURIComponent(issueDate)}`, { cache: "no-store" });
        const body = res.ok ? await res.json() : null;
        if (!cancelled && typeof body?.docNo === "string") setNextNo(body.docNo);
      } catch {
        /* the preview is a nicety — the number is handed out on issue either way */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [issueDate]);
  return (
    <div className="fixed inset-0 z-110 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => !busy && onCancel()}></div>
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby="debit-confirm-title" className="relative bg-white rounded-2xl shadow-2xl w-full max-w-md p-6 space-y-3">
        <h2 id="debit-confirm-title" className="text-lg font-bold text-gray-900">ออกใบเพิ่มหนี้?</h2>
        <ul className="list-disc pl-5 text-sm text-gray-700 space-y-1">
          <li className="tabular-nums">
            เพิ่มหนี้ {formatSatang(totalSatang)} บาท ของใบแจ้งหนี้ {invoiceNo}
            {nextNo && <> — จะได้เลขที่ <span className="font-semibold">{nextNo}</span></>}
          </li>
          <li>ออกแล้วแก้ไม่ได้ ถ้าผิดให้ยกเลิก (เลขที่ยังอยู่ในทะเบียน) แล้วออกใบใหม่</li>
          <li>ยอดนี้เพิ่มเข้าใบแจ้งหนี้ {invoiceNo} — รับชำระ ออกใบเสร็จ และวางบิลผ่านใบแจ้งหนี้นั้น</li>
          <li>ยอดขายใน dashboard จะเพิ่มขึ้นในเดือนของใบเพิ่มหนี้ (ในดีลเดียวกับใบแจ้งหนี้)</li>
        </ul>
        <div className="flex gap-3 pt-2">
          <button type="button" onClick={onCancel} disabled={busy} className="flex-1 px-4 py-2.5 rounded-xl border border-gray-300 font-semibold hover:bg-gray-50 disabled:opacity-60">
            กลับไปแก้
          </button>
          <button type="button" onClick={onConfirm} disabled={busy} className="flex-1 px-4 py-2.5 rounded-xl bg-indigo-600 text-white font-semibold hover:bg-indigo-700 disabled:opacity-60">
            {busy ? "กำลังออก…" : "ยืนยันออกใบเพิ่มหนี้"}
          </button>
        </div>
      </div>
    </div>
  );
}
