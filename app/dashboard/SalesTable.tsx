"use client";
import React, { useState, useEffect, useCallback, useMemo } from "react";
import Link from "next/link";
import type { SalesRecord } from "../lib/types";
import { accountingDocHref, accountingDocLabel, isCreditNoteSale } from "../lib/saleAccountingLock";
import SearchableDropdown from "../components/SearchableDropdown";
import Spinner from "../components/Spinner";
import SearchBox from "../components/SearchBox";
import SortableTh from "../components/SortableTh";
import { fmtDec, safeImageUrl } from "./types";
import { formatDisplayDate } from "../lib/dateFormat";
import { displayText } from "../lib/stripHtml";
import type { SalesFocus } from "./salesFilters";
import {
  DEFAULT_SALES_SORT,
  nextSalesSort,
  saleMarginPercent,
  saleProfit,
  sortSalesRecords,
  type SalesSort,
  type SalesSortKey,
} from "./salesSort";

/** Which sales the table lists: the period picked at the top of the page, or every sale. */
export type RecordScope = "period" | "all";

/** The bill's other products, beside the one its own columns name — so a bill
 * listed for a product on its second line shows why it is there. */
function otherProductsOf(r: SalesRecord): string[] {
  const main = displayText(r.productName).toLowerCase();
  const names = (r.lineItems ?? []).map((line) => displayText(line.productName)).filter(Boolean);
  const skip = names.findIndex((name) => name.toLowerCase() === main);
  return skip === -1 ? (names.length > 1 ? names : []) : names.filter((_, i) => i !== skip);
}

// ── Expandable row: what is actually inside one bill ────────────────────────
// Shapes mirror GET /api/admin/sales/[id]/items exactly (line items from
// `sales_record_items` + the machines from `customer_equipments`). Everything
// is optional/loose because the row is display-only: a field the API stops
// sending must degrade to "—", never blank out the table.

interface DetailLineItem {
  id?: string;
  productName?: string;
  qty?: number;
  unitPrice?: number;
  totalAmount?: number;
  costAmount?: number;
}

interface DetailEquipment {
  id?: string;
  productName?: string;
  serialNumber?: string;
  warrantyType?: string;
  warrantyStartDate?: string | null;
  warrantyEndDate?: string | null;
  status?: string;
}

/**
 * Whether the source quotation is still reachable.
 *
 * `sales_records.quotationId` is a SOFT link — quotations are purged on their
 * own 2-year retention schedule — so a non-null id is no promise that the
 * document still exists. We probe `GET /api/quotations/[id]` once, when the
 * row is expanded, and let the answer decide the button:
 *   none    — no quotationId at all (typed-in sale): no button, just a note
 *   ok      — probe returned 200: real link
 *   missing — probe returned 404: purged, button disabled ("ใบเสนอราคาถูกลบแล้ว")
 *   unknown — probe failed for any other reason (offline, 500): still disabled,
 *             but labelled as a failed check instead of claiming a deletion
 * The user is never navigated into an error page in any of these states.
 */
type QuotationLinkState = "none" | "ok" | "missing" | "unknown";

interface SaleDetail {
  items: DetailLineItem[];
  equipments: DetailEquipment[];
  quotationId: string | null;
  quotationRef: string;
  quotationLink: QuotationLinkState;
}

type DetailEntry =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; data: SaleDetail };

/** DATE-ish values are stored as VARCHAR(10); trim anything longer defensively. */
const fmtDate = (v: string | null | undefined): string =>
  v ? String(v).substring(0, 10) : "—";

const dash = (v: string | null | undefined): string => (v && String(v).trim()) || "—";

/**
 * The "open the source quotation" affordance.
 *
 * Never renders an enabled link to a quotation we have not just confirmed
 * exists: a purged one (2-year retention) gets a disabled button and a reason,
 * so the admin is never dropped onto an error page.
 */
function QuotationLink({
  quotationId,
  quotationRef,
  state,
}: {
  quotationId: string | null;
  quotationRef: string;
  state: QuotationLinkState;
}) {
  if (!quotationId || state === "none") {
    return (
      <span className="text-xs text-gray-400">ใบขายนี้ไม่ได้มาจากใบเสนอราคาในระบบ</span>
    );
  }

  if (state === "ok") {
    return (
      <a
        href={`/quotation?id=${encodeURIComponent(quotationId)}&view=1`}
        target="_blank"
        rel="noopener noreferrer"
        className="px-3 py-1.5 text-xs font-semibold bg-orange-50 text-[var(--brand-orange-text)] hover:bg-orange-100 rounded-lg transition-colors inline-flex items-center gap-1.5"
        title={quotationRef ? `ใบเสนอราคา ${quotationRef}` : "เปิดใบเสนอราคาต้นทาง"}
      >
        <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" /></svg>
        เปิดใบเสนอราคาต้นทาง
        {quotationRef && <span className="font-normal">({quotationRef})</span>}
      </a>
    );
  }

  const reason = state === "missing" ? "ใบเสนอราคาถูกลบแล้ว" : "ตรวจสอบใบเสนอราคาไม่สำเร็จ";
  const hint =
    state === "missing"
      ? "ใบเสนอราคาต้นทางถูกลบตามอายุการเก็บข้อมูล (2 ปี) จึงเปิดไม่ได้"
      : "ยังตรวจสอบใบเสนอราคาต้นทางไม่ได้ในตอนนี้ จึงยังเปิดไม่ได้";
  return (
    <span className="inline-flex items-center gap-2" title={hint}>
      <button
        type="button"
        disabled
        className="px-3 py-1.5 text-xs font-semibold bg-gray-100 text-gray-400 rounded-lg cursor-not-allowed"
      >
        เปิดใบเสนอราคาต้นทาง
      </button>
      <span className="text-xs text-amber-600 bg-amber-50 px-2 py-0.5 rounded">{reason}</span>
    </span>
  );
}

/**
 * Body of one expanded row. Every failure mode lives inside this box — a broken
 * detail fetch shows a retry here and leaves the table (and the sale row above
 * it) untouched.
 */
function SaleDetailPanel({
  entry,
  onRetry,
}: {
  entry: DetailEntry | undefined;
  onRetry: () => void;
}) {
  if (!entry || entry.status === "loading") {
    return (
      <div className="bg-white border border-gray-100 rounded-xl p-4 flex items-center gap-2 text-sm text-gray-500">
        <Spinner className="h-4 w-4 text-[var(--brand-orange-text)]" />
        กำลังโหลดรายการในบิล...
      </div>
    );
  }

  if (entry.status === "error") {
    return (
      <div className="bg-white border border-red-100 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <span className="text-sm text-red-600">โหลดรายการสินค้าในใบขายไม่สำเร็จ</span>
        <button
          type="button"
          onClick={onRetry}
          className="px-3 py-1.5 text-xs font-semibold bg-white border border-gray-200 text-gray-600 rounded-lg hover:bg-gray-50"
        >
          ลองอีกครั้ง
        </button>
      </div>
    );
  }

  const { items, equipments, quotationId, quotationRef, quotationLink } = entry.data;

  return (
    <div className="bg-white border border-gray-100 rounded-xl p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-xs font-bold text-gray-500 uppercase tracking-wider">
          รายการสินค้าในบิล ({items.length})
        </h4>
        <QuotationLink quotationId={quotationId} quotationRef={quotationRef} state={quotationLink} />
      </div>

      {items.length > 0 ? (
        <div className="overflow-x-auto">
          <table className="w-full min-w-140">
            <thead>
              <tr className="text-left text-[11px] font-medium text-gray-400 uppercase tracking-wider">
                <th className="pb-2 pr-3">สินค้า</th>
                <th className="pb-2 pr-3 text-right">จำนวน</th>
                <th className="pb-2 pr-3 text-right">ราคา/หน่วย</th>
                {/* ราคา/หน่วย is the GROSS price the quotation quoted, ยอดรวม is
                    what was actually charged, and since a sale records the price
                    after the discount the two no longer multiply out. The gap
                    between them IS the discount, so it is printed rather than
                    left to look like a broken row. */}
                <th className="pb-2 pr-3 text-right">ส่วนลด</th>
                <th className="pb-2 pr-3 text-right">ยอดรวม</th>
                <th className="pb-2 text-right">ต้นทุนสินค้า</th>
              </tr>
            </thead>
            <tbody>
              {items.map((it, idx) => {
                // Recovered, not stored: `qty × unitPrice − totalAmount`, the
                // same identity the converter documents. Negative (a total ABOVE
                // the gross, which nothing in this app writes) shows as "—"
                // rather than as a discount that was never given. The identity
                // holds only for a line that sold something: a credit note's
                // price cut (qty 0, a negative total) or returned goods would
                // come out as a false discount, so those show "—" as well.
                const qty = Number(it.qty || 0);
                const total = Number(it.totalAmount || 0);
                const gross = qty * Number(it.unitPrice || 0);
                const discount = qty <= 0 || total < 0 ? 0 : Math.round((gross - total) * 100) / 100;
                return (
                <tr key={it.id || idx} className="border-t border-gray-50">
                  <td className="py-2 pr-3 text-sm text-gray-800">
                    {displayText(it.productName) || "ไม่ระบุสินค้า"}
                  </td>
                  <td className="py-2 pr-3 text-sm text-right text-gray-600">{Number(it.qty || 0)}</td>
                  <td className="py-2 pr-3 text-sm text-right text-gray-600">฿{fmtDec(it.unitPrice)}</td>
                  <td className="py-2 pr-3 text-sm text-right text-gray-500">
                    {discount > 0 ? `−฿${fmtDec(discount)}` : "—"}
                  </td>
                  <td className="py-2 pr-3 text-sm text-right font-semibold text-gray-800">฿{fmtDec(it.totalAmount)}</td>
                  <td className="py-2 text-sm text-right text-gray-600">฿{fmtDec(it.costAmount)}</td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-sm text-gray-400">ใบขายนี้ยังไม่มีรายการสินค้าย่อยที่บันทึกไว้</p>
      )}

      <div className="pt-3 border-t border-gray-100">
        <h4 className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-2">
          เครื่องในบิลนี้ ({equipments.length})
        </h4>
        {equipments.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-140">
              <thead>
                <tr className="text-left text-[11px] font-medium text-gray-400 uppercase tracking-wider">
                  <th className="pb-2 pr-3">สินค้า</th>
                  <th className="pb-2 pr-3">หมายเลขซีเรียล</th>
                  <th className="pb-2 pr-3">ประเภทประกัน</th>
                  <th className="pb-2 pr-3">เริ่มประกัน</th>
                  <th className="pb-2">หมดประกัน</th>
                </tr>
              </thead>
              <tbody>
                {equipments.map((eq, idx) => (
                  <tr key={eq.id || idx} className="border-t border-gray-50">
                    <td className="py-2 pr-3 text-sm text-gray-800">{dash(displayText(eq.productName))}</td>
                    <td className="py-2 pr-3 text-sm font-mono text-gray-700">{dash(eq.serialNumber)}</td>
                    <td className="py-2 pr-3 text-sm text-gray-600">{dash(eq.warrantyType)}</td>
                    <td className="py-2 pr-3 text-sm text-gray-600">{fmtDate(eq.warrantyStartDate)}</td>
                    <td className="py-2 text-sm text-gray-600">{fmtDate(eq.warrantyEndDate)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-gray-400">ไม่มีเครื่อง/หมายเลขซีเรียลที่ผูกกับใบขายนี้</p>
        )}
      </div>
    </div>
  );
}

interface SalesTableProps {
  /** The list was cut at its limit and what is on screen may be missing older sales — said above the table. */
  cutOff?: { shown: number; total: number } | null;
  /** The sale being fetched to view or edit — its row says so, and no other opens meanwhile. */
  openingId?: string | null;
  /** Where the list's own load stands — a failure is said, never "ยังไม่มีรายการขาย". */
  load?: { status: "loading" | "ok" } | { status: "error"; message: string };
  onRetry?: () => void;
  /** The sales to list — already kept to the scope, the focus and the search
   * (dashboard/salesFilters.ts), the same list the page exports. */
  records: SalesRecord[];
  /** The period picked at the top of the page, e.g. "ปี 2026". */
  periodLabel: string;
  scope: RecordScope;
  onScopeChange: (scope: RecordScope) => void;
  /** A Top 10 row the list is narrowed to. */
  focus: SalesFocus | null;
  onClearFocus: () => void;
  recordSearch: string;
  setRecordSearch: (v: string) => void;
  onView: (r: SalesRecord) => void;
  onEdit: (r: SalesRecord) => void;
  onDelete: (id: string) => void;
}

export default function SalesTable({
  cutOff = null,
  openingId = null,
  load = { status: "ok" },
  onRetry,
  records,
  periodLabel,
  scope,
  onScopeChange,
  focus,
  onClearFocus,
  recordSearch,
  setRecordSearch,
  onView,
  onEdit,
  onDelete,
}: SalesTableProps) {
  // The columns วันที่, ยอดรวม, กำไร and อัตรากำไร sort when their header is clicked.
  // It starts newest first — what the list has always been (the API sends it that
  // way) — and sorts the WHOLE list, not the page shown. It is kept here, not in
  // the address, and the Excel export (which the page builds from `records`) is
  // not touched by it.
  const [sort, setSort] = useState<SalesSort>(DEFAULT_SALES_SORT);
  const filtered = useMemo(() => sortSalesRecords(records, sort), [records, sort]);
  const scopeText = scope === "period" ? periodLabel : "ทุกช่วงเวลา";
  const focusText = focus ? `${focus.kind === "product" ? "สินค้า" : focus.kind === "company" ? "บริษัท" : "เซลล์"} «${displayText(focus.name)}»` : "";

  /** What an empty list means, in words. */
  const emptyText = focus
    ? `ไม่มีรายการขายของ${focusText} ใน${scopeText}`
    : recordSearch.trim()
      ? `ไม่พบรายการขายที่ตรงกับ «${recordSearch.trim()}» ใน${scopeText}`
      : scope === "period"
        ? `ยังไม่มีรายการขายใน${periodLabel}`
        : "ยังไม่มีรายการขาย";

  // Pagination
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 10;
  const totalPages = Math.max(1, Math.ceil(filtered.length / itemsPerPage));

  // Back to the first page whenever the list changes (any filter does that:
  // the page hands in a new list).
  useEffect(() => {
    setCurrentPage(1);
  }, [records]);

  /** A click on a sortable header: a new column starts biggest / newest first, the same one flips; back to page 1. */
  const sortBy = (key: SalesSortKey) => {
    setSort((current) => nextSalesSort(current, key));
    setCurrentPage(1);
  };
  const dirOf = (key: SalesSortKey) => (sort.key === key ? sort.dir : null);

  const paginatedRecords = filtered.slice(
    (currentPage - 1) * itemsPerPage,
    currentPage * itemsPerPage
  );

  // ── Expandable rows ───────────────────────────────────────────────────────
  // `details` doubles as the per-row cache: a row that has an entry never
  // refetches, so expanding/collapsing repeatedly costs one request. Nothing is
  // fetched until a chevron is actually clicked — loading the page with 50 rows
  // fires zero requests.
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [details, setDetails] = useState<Record<string, DetailEntry>>({});
  // Ids already requested — guards against a second fetch from a fast
  // expand/collapse/expand (and from StrictMode's double render).
  const requestedRef = React.useRef<Set<string>>(new Set());

  // A refreshed `records` array can carry edited amounts/line items, so drop the
  // cache and collapse rather than keep showing a stale bill. A new period,
  // focus or search hands in a new list too, which then starts folded.
  useEffect(() => {
    setExpandedIds(new Set());
    setDetails({});
    requestedRef.current = new Set();
  }, [records]);

  const loadDetail = useCallback(async (id: string) => {
    setDetails((prev) => ({ ...prev, [id]: { status: "loading" } }));
    try {
      const res = await fetch(`/api/admin/sales/${encodeURIComponent(id)}/items`);
      if (!res.ok) throw new Error("load failed");
      const body = await res.json();

      const quotationId =
        typeof body?.quotationId === "string" && body.quotationId ? body.quotationId : null;

      // Cheap existence probe, only for rows that claim a source quotation.
      let quotationLink: QuotationLinkState = "none";
      if (quotationId) {
        try {
          const probe = await fetch(`/api/quotations/${encodeURIComponent(quotationId)}`);
          quotationLink = probe.ok ? "ok" : probe.status === 404 ? "missing" : "unknown";
        } catch {
          quotationLink = "unknown";
        }
      }

      setDetails((prev) => ({
        ...prev,
        [id]: {
          status: "ready",
          data: {
            items: Array.isArray(body?.items) ? body.items : [],
            equipments: Array.isArray(body?.equipments) ? body.equipments : [],
            quotationId,
            quotationRef: typeof body?.quotationRef === "string" ? body.quotationRef : "",
            quotationLink,
          },
        },
      }));
    } catch {
      // Contained to this row — the table and every other row keep working.
      setDetails((prev) => ({ ...prev, [id]: { status: "error" } }));
    }
  }, []);

  const toggleExpanded = useCallback(
    (id: string) => {
      setExpandedIds((prev) => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      });
      if (!requestedRef.current.has(id)) {
        requestedRef.current.add(id);
        void loadDetail(id);
      }
    },
    [loadDetail]
  );

  /** Manual retry after a failed detail fetch — the only path that refetches. */
  const retryDetail = useCallback(
    (id: string) => {
      requestedRef.current.add(id);
      void loadDetail(id);
    },
    [loadDetail]
  );

  return (
    <div id="sales-records-section" className="bg-white rounded-2xl p-6 shadow-sm border border-gray-100 mb-8 scroll-mt-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-4">
        <div>
          <h2 className="text-lg font-bold text-gray-800">รายการขาย {scopeText} ({filtered.length})</h2>
          <p className="text-xs text-gray-500">คลิกแถว (หรือกด Enter) เพื่อดูรายละเอียด · กด &quot;แก้ไข&quot; เพื่อแก้ยอดขายหรือกรอกต้นทุน · กดลูกศร ▸ หน้าแถวเพื่อดูรายการสินค้าและเครื่องในบิล</p>
        </div>
        <div className="flex flex-wrap gap-2 w-full sm:w-auto items-center">
          {/* The period comes from the picker at the top of the page — the
              figures above are counted over it — and the heading names it.
              "ทุกช่วงเวลา" is the way to look further back without changing
              them. Not labelled with the period itself: a second "ปี 2026"
              button beside the picker's own read as the same control. */}
          <SearchableDropdown
            value={scope}
            onChange={(v) => onScopeChange(v === "all" ? "all" : "period")}
            options={[
              { value: "period", label: "ตามช่วงด้านบน" },
              { value: "all", label: "ทุกช่วงเวลา" },
            ]}
            searchable={false}
            className="w-40 shrink-0"
          />
          {/* The shared search field (its own ✕ to clear) — it wraps under
              the scope picker on a phone instead of running off the page. */}
          <SearchBox
            value={recordSearch}
            onChange={setRecordSearch}
            label="ค้นหารายการขาย"
            placeholder="ค้นหาสินค้า ลูกค้า บริษัท เซลล์ PO ใบแจ้งหนี้"
            className="w-full sm:w-72 text-sm"
          />
        </div>
      </div>
      {focus && (
        <div className="mb-4 flex flex-wrap items-center gap-2 text-sm" data-sales-focus>
          <span className="inline-flex items-center gap-2 rounded-full border border-orange-200 bg-orange-50 px-3 py-1 text-[var(--brand-orange-text)]">
            <span>เฉพาะ{focusText}</span>
            <button
              type="button"
              onClick={onClearFocus}
              aria-label={`เลิกกรองเฉพาะ${focusText}`}
              className="rounded-full px-1 text-[var(--brand-orange-text)] hover:bg-orange-100"
            >
              ✕
            </button>
          </span>
        </div>
      )}
      {cutOff && (
        <p role="note" data-testid="sales-cut-off" className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          ตารางนี้มีเฉพาะ {cutOff.shown.toLocaleString("th-TH")} รายการล่าสุดจากทั้งหมด {cutOff.total.toLocaleString("th-TH")} รายการ — ยอดขายที่เก่ากว่านั้นไม่อยู่ในตาราง (และไม่อยู่ในไฟล์ Excel ที่ส่งออกจากตารางนี้) ส่วนตัวเลขด้านบนนับครบทุกรายการ
        </p>
      )}
      {load.status === "loading" ? (
        <div className="py-8 text-center text-sm text-gray-400" role="status">กำลังโหลดรายการขาย…</div>
      ) : load.status === "error" ? (
        <div role="alert" data-testid="sales-load-error" className="py-8 text-center space-y-3">
          <p className="text-sm text-red-700 font-semibold">{load.message}</p>
          {onRetry && (
            <button type="button" onClick={onRetry} className="px-4 py-2 rounded-xl border border-gray-300 text-sm font-semibold text-gray-700 hover:bg-gray-50">
              ลองใหม่
            </button>
          )}
        </div>
      ) : filtered.length > 0 ? (
        <>
          <div className="overflow-x-auto max-h-[600px] overflow-y-auto">
          {/* A minimum width: on a phone the table scrolls sideways in the box
              around it, instead of squeezing a salesperson's name letter by letter. */}
          <table className="w-full min-w-[56rem]">
            <thead>
              <tr className="text-left text-xs font-medium text-gray-400 uppercase tracking-wider sticky top-0 bg-white shadow-xs">
                <th className="pb-3 pr-1 w-8"><span className="sr-only">ดูรายละเอียดบิล</span></th>
                <SortableTh className="pb-3 pr-3" dir={dirOf("date")} onSort={() => sortBy("date")}>วันที่</SortableTh>
                <th className="pb-3 pr-3">สินค้า</th>
                <th className="pb-3 pr-3">ลูกค้า/บริษัท</th>
                <th className="pb-3 pr-3">เซลล์</th>
                <th className="pb-3 pr-3 text-right">จำนวน</th>
                <SortableTh className="pb-3 pr-3 text-right" dir={dirOf("total")} onSort={() => sortBy("total")}>ยอดรวม</SortableTh>
                <SortableTh className="pb-3 pr-3 text-right" dir={dirOf("profit")} onSort={() => sortBy("profit")}>กำไร</SortableTh>
                <SortableTh className="pb-3 pr-3 text-right" dir={dirOf("margin")} onSort={() => sortBy("margin")}>อัตรากำไร</SortableTh>
                <th className="pb-3 text-right pr-2">การจัดการ</th>
              </tr>
            </thead>
            <tbody>
              {paginatedRecords.map((r) => {
                const isExpanded = expandedIds.has(r.id);
                return (
                <React.Fragment key={r.id}>
                <tr
                  aria-busy={openingId === r.id || undefined}
                  aria-label={`ดูรายการขาย ${displayText(r.productName) || "ไม่ระบุสินค้า"} วันที่ ${formatDisplayDate(r.saleDate)}`}
                  tabIndex={0}
                  className={`border-t border-gray-50 hover:bg-orange-50/60 cursor-pointer transition-colors group outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-orange-400 ${openingId === r.id ? "bg-orange-50" : ""}`}
                  onClick={() => onView(r)}
                  onKeyDown={(e) => {
                    // The row itself, from the keyboard — not a key pressed on a button inside it.
                    if (e.target !== e.currentTarget || (e.key !== "Enter" && e.key !== " ")) return;
                    e.preventDefault();
                    onView(r);
                  }}
                >
                  <td className="py-3 pr-1 align-middle">
                    {/* Separate affordance: expanding must not hijack the row
                        click that opens the view modal. */}
                    <button
                      onClick={(e) => { e.stopPropagation(); toggleExpanded(r.id); }}
                      aria-expanded={isExpanded}
                      className={`p-1 rounded-lg transition-colors ${isExpanded ? "text-[var(--brand-orange-text)] bg-orange-50" : "text-gray-300 hover:text-[var(--brand-orange-text)] hover:bg-orange-50"}`}
                      title={isExpanded ? "ซ่อนรายการในบิล" : "ดูรายการสินค้าในบิล"}
                    >
                      <span className="sr-only">{isExpanded ? "ซ่อนรายการในบิล" : "ดูรายการสินค้าในบิล"}</span>
                      <svg className={`w-4 h-4 transition-transform ${isExpanded ? "rotate-90" : ""}`} fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5l7 7-7 7" /></svg>
                    </button>
                  </td>
                  <td className="py-3 pr-3 text-sm text-gray-600 whitespace-nowrap">{formatDisplayDate(r.saleDate)}</td>
                  <td className="py-3 pr-3 text-sm font-medium text-gray-800">
                    {displayText(r.productName)}
                    {safeImageUrl(r.productImage) && (
                      <img src={safeImageUrl(r.productImage)!} alt="" className="inline-block ml-2 w-6 h-6 rounded object-cover border border-gray-100 bg-gray-50" />
                    )}
                    {(() => {
                      const others = otherProductsOf(r);
                      return others.length > 0 ? (
                        <div className="text-xs font-normal text-gray-400" data-other-products>
                          + {others.join(", ")}
                        </div>
                      ) : null;
                    })()}
                  </td>
                  <td className="py-3 pr-3">
                    <div className="text-sm text-gray-800">{r.customerName || "—"}</div>
                    <div className="text-xs text-gray-400">{r.companyName || ""}</div>
                  </td>
                  <td className="py-3 pr-3 text-sm text-gray-600 whitespace-nowrap">
                    {r.salespersonName ? (
                      <span className="font-medium text-gray-700">{r.salespersonName}</span>
                    ) : (
                      <span className="text-amber-600 bg-amber-50 px-2 py-0.5 rounded text-xs">ไม่ระบุเซลล์</span>
                    )}
                  </td>
                  <td className="py-3 pr-3 text-sm text-right text-gray-600">{r.qty}</td>
                  <td className="py-3 pr-3 text-sm text-right font-semibold text-gray-800">฿{fmtDec(r.totalAmount)}</td>
                  <td className="py-3 pr-3 text-sm text-right">
                    {/* A loss reads as one — it used to be as green as a profit. */}
                    <span className={`font-semibold ${saleProfit(r) < 0 ? "text-red-600" : "text-emerald-700"}`}>฿{fmtDec(saleProfit(r))}</span>
                  </td>
                  <td className="py-3 pr-3 text-right">
                    {(() => {
                      const margin = saleMarginPercent(r);
                      // No cost typed yet — a sale an invoice created (§8g) starts
                      // that way. "100%" there read as a real margin. (null: the
                      // sort counts such a sale as the lowest margin.)
                      if (margin === null) {
                        return (
                          <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-amber-50 text-amber-700 whitespace-nowrap" data-testid="no-cost-badge">
                            ยังไม่กรอกต้นทุน
                          </span>
                        );
                      }
                      // Sold at a loss stands apart from a thin margin (0–9%).
                      const color =
                        margin < 0 ? "bg-red-600 text-white" : margin >= 20 ? "bg-emerald-100 text-emerald-700" : margin >= 10 ? "bg-amber-100 text-amber-700" : "bg-red-100 text-red-700";
                      return <span className={`px-2 py-0.5 rounded-full text-xs font-bold ${color}`}>{margin}%</span>;
                    })()}
                  </td>
                  <td className="py-3 text-right pr-2">
                    <div className="flex items-center justify-end gap-1.5">
                      {/* A credit note's sale is never edited here (the server
                          refuses it — the reduction belongs to the credit note). */}
                      {!isCreditNoteSale(r) && (
                        <button
                          onClick={(e) => { e.stopPropagation(); onEdit(r); }}
                          disabled={openingId !== null}
                          className="px-2.5 py-1 text-xs font-semibold bg-orange-50 text-[var(--brand-orange-text)] hover:bg-orange-100 rounded-lg transition-colors disabled:opacity-50 disabled:cursor-wait"
                          title="แก้ไขยอดขาย"
                        >
                          แก้ไข
                        </button>
                      )}
                      {r.accountingDoc ? (
                        // A sale an invoice / credit note made is cancelled with
                        // that document, never deleted here: a link to it instead.
                        <Link
                          href={accountingDocHref(r.accountingDoc)}
                          onClick={(e) => e.stopPropagation()}
                          title="ดูเอกสารในระบบบัญชี"
                          className="px-2 py-1 text-xs font-semibold text-[var(--brand-orange-text)] bg-orange-50 hover:bg-orange-100 rounded-lg transition-colors whitespace-nowrap"
                        >
                          {r.accountingDoc.docNo || accountingDocLabel(r.accountingDoc)}
                        </Link>
                      ) : (
                        <button
                          onClick={(e) => { e.stopPropagation(); onDelete(r.id); }}
                          className="p-1.5 text-gray-400 hover:text-red-600 transition-colors rounded-lg hover:bg-red-50"
                          title="ลบรายการ"
                        >
                          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" /></svg>
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
                {isExpanded && (
                  <tr className="bg-orange-50/30">
                    <td colSpan={10} className="px-2 pb-4 pt-0">
                      <SaleDetailPanel
                        entry={details[r.id]}
                        onRetry={() => retryDetail(r.id)}
                      />
                    </td>
                  </tr>
                )}
                </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
        {totalPages > 1 && (
          <div className="flex justify-between items-center mt-6 border-t border-gray-100 pt-4">
            <div className="text-sm text-gray-500">
              แสดง {((currentPage - 1) * itemsPerPage) + 1} ถึง {Math.min(currentPage * itemsPerPage, filtered.length)} จาก {filtered.length} รายการ
            </div>
            <div className="flex items-center gap-1">
              <button
                disabled={currentPage === 1}
                onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                className="px-3 py-1.5 text-sm bg-white border border-gray-200 text-gray-600 rounded-lg hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                ก่อนหน้า
              </button>
              <div className="px-4 text-sm font-medium text-gray-700">
                หน้า {currentPage} / {totalPages}
              </div>
              <button
                disabled={currentPage === totalPages}
                onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                className="px-3 py-1.5 text-sm bg-white border border-gray-200 text-gray-600 rounded-lg hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                ถัดไป
              </button>
            </div>
          </div>
        )}
        </>
      ) : (
        <div className="text-center text-gray-400 py-8 text-sm">{emptyText}</div>
      )}
    </div>
  );
}
