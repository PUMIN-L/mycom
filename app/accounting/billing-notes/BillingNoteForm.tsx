"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import DatePicker from "../../components/DatePicker";
import SearchableDropdown from "../../components/SearchableDropdown";
import Spinner from "../../components/Spinner";
import { errorMessageOf } from "../../lib/apiErrorMessage";
import { bangkokDateString, formatDisplayDate, formatSlashDate, toLocalDateString } from "../../lib/dateFormat";
import { formatSatang } from "../../lib/accounting/money";
import { BILLING_LIMITS, billingNoteProblems, defaultBillingCreditDays, defaultBillingSalespersonId, firstBillingProblem } from "../../lib/accounting/billingRules";
import { dueDateOf } from "../../lib/accounting/invoiceRules";
import SalespersonPicker from "../SalespersonPicker";
import { useAccountingLookups } from "../useAccountingLookups";

/** The note an edit starts from — what the edit page read of it. */
export interface BillingNoteEditView {
  id: string;
  docNo: string | null;
  companyId: string;
  buyerName: string;
  /** In the note's own order. */
  invoiceIds: string[];
  issueDate: string;
  creditDays: number;
  /** "" for none. */
  salespersonId: string;
  note: string;
  /** What the page opened — sent back so a note edited since is refused rather than overwritten. */
  updatedAt: string;
}

export type BillingNoteFormProps =
  | { mode: "new" }
  | {
      mode: "edit";
      note: BillingNoteEditView;
      /** Money was received against it: only the ผู้ขาย and the หมายเหตุ may change. */
      locked: boolean;
    };

interface OpenInvoiceView {
  id: string;
  docNo: string | null;
  issueDate: string;
  dueDate: string | null;
  /** Its credit in days — the note's credit starts from the invoices picked. */
  creditDays: number;
  /** Its salesperson ("" none) — the note's ผู้ขาย starts from the latest picked. */
  salespersonId?: string;
  totalSatang: number;
  outstandingSatang: number;
  billedOn: { id: string; docNo: string | null }[];
  /** Editing: what the invoice is billed at on the note — what it stays at when kept. */
  billedOnThisNoteSatang?: number;
}

type Load = { status: "idle" } | { status: "loading" } | { status: "error"; message: string } | { status: "ok"; invoices: OpenInvoiceView[] };

const FIELD = "w-full border border-gray-200 rounded-xl px-3 py-2 outline-none focus:ring-2 focus:ring-sky-500";
const LABEL = "block text-sm font-semibold text-gray-700 mb-1";

/** The customer a list is read for, or one typed by hand (known by name, in any case). */
type Customer = { companyId: string; buyerName: string };
const sameCustomer = (a: Customer, b: Customer) =>
  a.companyId || b.companyId ? a.companyId === b.companyId : a.buyerName.trim().toLowerCase() === b.buyerName.trim().toLowerCase();
/** The note's own customer: the record when it has one, else the name printed on it. */
const customerOf = (n: BillingNoteEditView): Customer => ({ companyId: n.companyId, buyerName: n.companyId ? "" : n.buyerName });

/**
 * A billing note for one customer — new, or being edited: their invoices still
 * owing (all ticked when new; the note's own when editing), the date it is handed
 * over and the credit in days (starting from the invoices' own; the due date is
 * worked out under it), the ผู้ขาย and the text. A new note is numbered when made.
 *
 * Editing (owner, 2026-12-08: "แก้ได้ทุกอย่างจนกว่าจะรับเงิน"): everything starts as
 * the note has it, and `locked` — money was received — leaves only the ผู้ขาย and
 * the หมายเหตุ open (the rest sits in a disabled fieldset).
 */
export default function BillingNoteForm(props: BillingNoteFormProps) {
  const router = useRouter();
  const search = useSearchParams();
  const lookups = useAccountingLookups();
  const edit = props.mode === "edit" ? props.note : null;
  const locked = props.mode === "edit" && props.locked;
  // The note as it was opened — read inside the effect below without making it re-run.
  const editRef = useRef(edit);
  const start: Customer = edit ? customerOf(edit) : { companyId: search.get("companyId") ?? "", buyerName: search.get("buyerName") ?? "" };

  const [companyId, setCompanyId] = useState(start.companyId);
  const [buyerName, setBuyerName] = useState(start.buyerName);
  // The customer the list was loaded for — a name is looked up when asked, not on every key.
  const [customer, setCustomer] = useState<Customer>(start);
  const [load, setLoad] = useState<Load>({ status: "idle" });
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [issueDate, setIssueDate] = useState(edit ? edit.issueDate : bangkokDateString(new Date()));
  // null: follows the invoices picked; text once the admin has typed one (an edit starts from the note's own).
  const [creditText, setCreditText] = useState<string | null>(edit ? String(edit.creditDays) : null);
  // null: follows the invoices picked (the latest one's salesperson); an id ("" none) once chosen (an edit starts from the note's own).
  const [salespersonChoice, setSalespersonChoice] = useState<string | null>(edit ? edit.salespersonId : null);
  const [note, setNote] = useState(edit ? edit.note : "");
  const [attempted, setAttempted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!customer.companyId && !customer.buyerName.trim()) return;
    let cancelled = false;
    (async () => {
      setLoad({ status: "loading" });
      try {
        const params = new URLSearchParams(customer.companyId ? { companyId: customer.companyId } : { buyerName: customer.buyerName.trim() });
        const own = editRef.current;
        // Editing: the note named, so its own invoices come with what they are billed at (and those paid since stay listed).
        if (own) params.set("forNote", own.id);
        const res = await fetch(`/api/accounting/billing-notes/open-invoices?${params}`, { cache: "no-store" });
        if (!res.ok) {
          const message = await errorMessageOf(res, "โหลดใบแจ้งหนี้ค้างชำระไม่สำเร็จ");
          if (!cancelled) setLoad({ status: "error", message });
          return;
        }
        const rows: unknown = await res.json();
        if (cancelled) return;
        if (!Array.isArray(rows)) {
          setLoad({ status: "error", message: "โหลดใบแจ้งหนี้ค้างชำระไม่สำเร็จ" });
          return;
        }
        const invoices = rows as OpenInvoiceView[];
        setLoad({ status: "ok", invoices });
        // All ticked — but for the note's own customer, an edit ticks the note's own invoices only.
        const ticked = own && sameCustomer(customerOf(own), customer) ? invoices.filter((i) => own.invoiceIds.includes(i.id)) : invoices;
        setPicked(new Set(ticked.map((i) => i.id)));
      } catch {
        if (!cancelled) setLoad({ status: "error", message: "โหลดใบแจ้งหนี้ค้างชำระไม่สำเร็จ ตรวจสอบการเชื่อมต่อแล้วลองใหม่" });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [customer]);

  /** What an invoice counts for on this note: what it is billed at when it is on it already, else what it owes. */
  const amountOf = (i: OpenInvoiceView) => i.billedOnThisNoteSatang ?? i.outstandingSatang;
  const invoices = load.status === "ok" ? load.invoices : [];
  const chosen = invoices.filter((i) => picked.has(i.id));
  const total = chosen.reduce((s, i) => s + amountOf(i), 0);
  const creditShown = creditText ?? String(defaultBillingCreditDays(chosen));
  const creditDays = creditShown.trim() === "" ? 0 : Number.isInteger(Number(creditShown)) ? Number(creditShown) : -1;
  // The latest invoice's salesperson — none when the list was read and they are no longer in it.
  const followed = defaultBillingSalespersonId(chosen);
  const salespersonId =
    salespersonChoice ?? (followed && lookups.salespeopleRead && !lookups.salespeople.some((p) => p.id === followed) ? "" : followed);
  const chosenIds = chosen.map((i) => i.id);
  // The same invoices stay in the note's own order; money is spread in the order of the note. Locked: exactly the note's
  // (the list may no longer offer one of them — an invoice cancelled since — and a different set would be refused).
  const sameInvoices = edit !== null && chosenIds.length === edit.invoiceIds.length && edit.invoiceIds.every((id) => chosenIds.includes(id));
  const invoiceIds = edit && (locked || sameInvoices) ? edit.invoiceIds : chosenIds;
  const input = {
    companyId: customer.companyId,
    buyerName: customer.buyerName.trim(),
    invoiceIds,
    issueDate,
    creditDays,
    note: note.trim(),
    salespersonId,
  };
  const problems = billingNoteProblems(input);
  const dueDate = problems.creditDays ? null : dueDateOf(issueDate, creditDays);
  const shown = attempted ? problems : {};
  const company = lookups.companies.find((c) => c.id === customer.companyId);

  const toggle = (id: string) =>
    setPicked((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  /**
   * Looks up another customer's invoices. Editing: a customer who is not the one
   * the list is for starts afresh — the credit and the ผู้ขาย follow the new
   * customer's invoices as for a new note, or are the note's own again when it is the
   * note's own customer. (The same customer asked for again changes neither.)
   */
  const lookUpCustomer = (next: Customer) => {
    if (edit && !sameCustomer(customer, next)) {
      const own = sameCustomer(next, customerOf(edit));
      setCreditText(own ? String(edit.creditDays) : null);
      setSalespersonChoice(own ? edit.salespersonId : null);
    }
    setCustomer(next);
  };

  const save = async () => {
    if (busy) return;
    setAttempted(true);
    setError(null);
    if (firstBillingProblem(problems)) return;
    setBusy(true);
    try {
      const res = edit
        ? await fetch(`/api/accounting/billing-notes/${encodeURIComponent(edit.id)}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ...input, expectedUpdatedAt: edit.updatedAt }),
          })
        : await fetch("/api/accounting/billing-notes", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(input),
          });
      if (!res.ok) {
        setError(await errorMessageOf(res, edit ? "บันทึกการแก้ไขไม่สำเร็จ" : "ออกใบวางบิลไม่สำเร็จ"));
        return;
      }
      if (edit) {
        router.replace(`/accounting/billing-notes/${edit.id}`);
        return;
      }
      const doc: { id: string } = await res.json();
      router.replace(`/accounting/billing-notes/${doc.id}`);
    } catch {
      setError(edit ? "บันทึกการแก้ไขไม่สำเร็จ ตรวจสอบการเชื่อมต่อแล้วลองใหม่" : "ออกใบวางบิลไม่สำเร็จ ตรวจสอบการเชื่อมต่อแล้วลองใหม่");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4 max-w-4xl">
      {edit && (
        <p className="text-sm text-gray-600">
          ใบวางบิล <span className="font-semibold tabular-nums">{edit.docNo}</span> — เลขที่ไม่เปลี่ยน แม้แก้วันที่เป็นเดือนอื่น · การแก้ไขทุกครั้งถูกบันทึกไว้ในประวัติ
        </p>
      )}
      {locked && (
        <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          ใบวางบิลนี้มีการรับชำระแล้ว — แก้ได้เฉพาะผู้ขายและหมายเหตุ
        </div>
      )}

      <section className="bg-white rounded-2xl border border-gray-200 p-5" aria-labelledby="billing-customer">
        <fieldset disabled={locked} className="min-w-0 space-y-3">
          <h2 id="billing-customer" className="text-base font-bold text-gray-900">ลูกค้า</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="billing-company" className={LABEL}>บริษัทลูกค้า</label>
              <SearchableDropdown
                id="billing-company"
                value={companyId}
                onChange={(id) => {
                  setCompanyId(id);
                  setBuyerName("");
                  lookUpCustomer({ companyId: id, buyerName: "" });
                }}
                placeholder={lookups.status === "loading" ? "กำลังโหลดรายชื่อ…" : "เลือกบริษัท"}
                options={[{ value: "", label: "— ลูกค้าที่ไม่ได้อยู่ในรายชื่อ (พิมพ์ชื่อ) —" }, ...lookups.companies.map((c) => ({ value: c.id, label: c.name, subLabel: c.taxId || undefined }))]}
                buttonClassName="h-[42px] rounded-xl !border-gray-200"
              />
            </div>
            {!companyId && (
              <div>
                <label htmlFor="billing-buyerName" className={LABEL}>ชื่อลูกค้าตามใบแจ้งหนี้</label>
                <div className="flex gap-2">
                  <input id="billing-buyerName" className={FIELD} value={buyerName} onChange={(e) => setBuyerName(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && lookUpCustomer({ companyId: "", buyerName })} />
                  <button type="button" onClick={() => lookUpCustomer({ companyId: "", buyerName })}
                    className="px-4 py-2 rounded-xl border border-sky-200 text-sky-700 font-semibold hover:bg-sky-50 whitespace-nowrap">
                    ค้นหา
                  </button>
                </div>
              </div>
            )}
          </div>
          {shown.buyerName && <p className="text-sm text-red-600">{shown.buyerName}</p>}
        </fieldset>
      </section>

      <section className="bg-white rounded-2xl border border-gray-200 p-5" aria-labelledby="billing-invoices">
        <fieldset disabled={locked} className="min-w-0 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h2 id="billing-invoices" className="text-base font-bold text-gray-900">
              ใบแจ้งหนี้ค้างชำระ{company ? ` · ${company.name}` : customer.buyerName ? ` · ${customer.buyerName}` : ""}
            </h2>
            {invoices.length > 1 && (
              <button type="button" onClick={() => setPicked(picked.size === invoices.length ? new Set() : new Set(invoices.map((i) => i.id)))}
                className="text-sm font-semibold text-sky-700 hover:text-sky-800 disabled:text-gray-400">
                {picked.size === invoices.length ? "ไม่เลือกทั้งหมด" : "เลือกทั้งหมด"}
              </button>
            )}
          </div>
          {load.status === "idle" && <p className="text-sm text-gray-500">เลือกลูกค้าก่อน</p>}
          {load.status === "loading" && <Spinner className="h-5 w-5 text-sky-600" />}
          {load.status === "error" && <p role="alert" className="text-sm text-red-600">{load.message}</p>}
          {load.status === "ok" && invoices.length === 0 && <p className="text-sm text-gray-500">ลูกค้ารายนี้ไม่มีใบแจ้งหนี้ค้างชำระ</p>}
          {invoices.length > 0 && (
            <ul className="divide-y divide-gray-100 text-sm" data-testid="billing-candidates">
              {invoices.map((inv) => (
                <li key={inv.id} className="py-2.5">
                  <label className="flex items-start gap-3 cursor-pointer">
                    <input type="checkbox" className="mt-1 h-4 w-4 accent-sky-600" checked={picked.has(inv.id)} onChange={() => toggle(inv.id)} aria-label={`วางบิล ${inv.docNo}`} />
                    <span className="flex-1 min-w-0 tabular-nums">
                      <span className="font-semibold text-gray-900">{inv.docNo}</span>
                      <span className="text-gray-500"> · {formatDisplayDate(inv.issueDate)}{inv.dueDate && ` · ครบ ${formatDisplayDate(inv.dueDate)}`}</span>
                      {inv.billedOn.length > 0 && (
                        <span className="block text-xs text-amber-700">อยู่ในใบวางบิล {inv.billedOn.map((b) => b.docNo).join(", ")} แล้ว — วางบิลซ้ำได้ถ้าใบเดิมหาย</span>
                      )}
                      {inv.billedOnThisNoteSatang !== undefined && inv.outstandingSatang <= 0 && (
                        <span className="block text-xs text-green-700">ชำระครบแล้ว — คงไว้ในใบวางบิลได้</span>
                      )}
                    </span>
                    <span className="font-semibold tabular-nums">{formatSatang(amountOf(inv))}</span>
                  </label>
                </li>
              ))}
            </ul>
          )}
          {shown.invoiceIds && <p className="text-sm text-red-600">{shown.invoiceIds}</p>}
          <p className="text-right font-bold tabular-nums" data-testid="billing-total">รวม {chosen.length} ใบ · {formatSatang(total)} บาท</p>
        </fieldset>
      </section>

      <section className="bg-white rounded-2xl border border-gray-200 p-5 grid grid-cols-1 md:grid-cols-2 gap-4" aria-label="วันที่และหมายเหตุ">
        <fieldset disabled={locked} className="contents">
          <div>
            <label htmlFor="billing-issueDate" className={LABEL}>วันที่วางบิล</label>
            <DatePicker id="billing-issueDate" selected={issueDate ? new Date(`${issueDate}T00:00:00`) : null}
              onChange={(d) => setIssueDate(d ? toLocalDateString(d) : "")} className={FIELD} />
            {shown.issueDate && <p className="mt-1 text-sm text-red-600">{shown.issueDate}</p>}
          </div>
          <div>
            <label htmlFor="billing-creditDays" className={LABEL}>เครดิต (วัน)</label>
            <input id="billing-creditDays" inputMode="numeric" className={FIELD} aria-invalid={!!shown.creditDays || undefined}
              value={creditShown} onChange={(e) => setCreditText(e.target.value)} />
            {shown.creditDays && <p className="mt-1 text-sm text-red-600">{shown.creditDays}</p>}
            {dueDate && <p data-testid="billing-due" className="mt-1 text-xs text-gray-500">ครบกำหนด {formatSlashDate(dueDate)}</p>}
          </div>
        </fieldset>
        <div>
          <label htmlFor="billing-salespersonId" className={LABEL}>ผู้ขาย</label>
          <SalespersonPicker
            id="billing-salespersonId"
            value={salespersonId}
            onChange={setSalespersonChoice}
            people={lookups.salespeople}
            loading={lookups.status === "loading"}
            buttonClassName="h-[42px] rounded-xl !border-gray-200"
          />
          <p className="mt-1 text-xs text-gray-500">
            {edit ? "" : "ตั้งต้นจากเซลล์ในใบแจ้งหนี้ล่าสุด · "}พิมพ์ชื่อที่ยังไม่มีเพื่อเพิ่มเซลล์ใหม่
          </p>
        </div>
        <div className="md:col-span-2">
          <label htmlFor="billing-note" className={LABEL}>หมายเหตุ (พิมพ์ในใบวางบิล)</label>
          <textarea id="billing-note" rows={2} className={`${FIELD} resize-none`} maxLength={BILLING_LIMITS.note} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
      </section>

      {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      <div className="flex flex-wrap gap-3 justify-end">
        <Link href={edit ? `/accounting/billing-notes/${edit.id}` : "/accounting/billing-notes"} className="px-5 py-2.5 rounded-xl border border-gray-300 font-semibold hover:bg-gray-50">ยกเลิก</Link>
        <button type="button" onClick={() => void save()} disabled={busy} className="px-5 py-2.5 rounded-xl bg-green-600 text-white font-semibold hover:bg-green-700 disabled:opacity-60">
          {edit ? (busy ? "กำลังบันทึก…" : "บันทึกการแก้ไข") : busy ? "กำลังออก…" : "ออกใบวางบิล"}
        </button>
      </div>
    </div>
  );
}
