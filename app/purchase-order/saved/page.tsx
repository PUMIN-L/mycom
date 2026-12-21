"use client";
import { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import AdminHomeButton from "../../components/AdminHomeButton";
import { useAuth } from "../../context/AuthContext";
import ConfirmDialog from "../../components/ConfirmDialog";
import Toast, { useToastMessage } from "../../components/Toast";
import SearchBox from "../../components/SearchBox";
import SearchableDropdown from "../../components/SearchableDropdown";
import DatePicker from "../../components/DatePicker";
import { BULK_DELETE_MAX_ITEMS, isImpossibleRange } from "../../lib/savedDocFilter";
import { addDaysToDateString, bangkokDateString, formatDisplayDate, isValidDateString, toLocalDateString } from "../../lib/dateFormat";
import {
  PO_STATUS_LABEL,
  filterSavedPos,
  poRowDate,
  poSelectAllPlan,
  poStatusOf,
  poStatusOptions,
  poThaiDate,
  statusCounts,
  summarisePoStatuses,
  toSavedPos,
  visiblePoSelection,
  type PoStatus,
  type PoStatusFilter,
  type SavedPo,
} from "../poSavedFilter";
import { LOGIN_PATH } from "../../lib/loginPath";

// ── ใบสั่งซื้อที่บันทึกไว้ ───────────────────────────────────────────────────
//
// The list of saved purchase orders: find one, open it, delete one or many. It used to be a small table under the paper on /purchase-order ("ใบสั่งซื้อล่าสุด",
// step P.4 moved it here, to a page of its own as the quotation has — app/quotation/saved/page.tsx, which this follows). Besides the search and the date range
// it has a STATUS filter: a PO is in use, cancelled, or replaced by a newer one.
//
// The rules a mistaken bulk delete would hang on — which rows a date range covers (the date PRINTED on the PO), what เลือกทั้งหมด ticks, that only rows ON
// SCREEN are ever deleted — are poSavedFilter.ts's, unit-tested there. A PO is never purged by itself (unlike a quotation), so there is no countdown here.

/** One PO a bulk delete could not remove, named with the server's reason. */
interface BulkFailure {
  id: string;
  docNo: string;
  reason: string;
}

const fmt = (n: number) => n.toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** A "YYYY-MM-DD" string as the Date react-datepicker wants, or null. */
const parseDateValue = (value: string): Date | null => (isValidDateString(value) ? new Date(`${value}T00:00:00`) : null);

/** What a PO is called in a question, a toast and the report. */
const labelOf = (row: SavedPo) => row.docNo || "(ไม่มีเลขที่)";

/** The status chip's colours — the ones the old list under the paper used. */
const STATUS_CHIP: Record<PoStatus, string> = {
  cancelled: "bg-red-50 text-red-600 border-red-100",
  superseded: "bg-amber-50 text-amber-600 border-amber-100",
  active: "bg-emerald-50 text-emerald-600 border-emerald-100",
};

export default function SavedPurchaseOrdersPage() {
  const router = useRouter();
  const { isLoggedIn, isLoading } = useAuth();
  const [items, setItems] = useState<SavedPo[]>([]);
  const [loadState, setLoadState] = useState<"loading" | "ok" | "error">("loading");
  /** Bumped by ลองใหม่ to load the list again. */
  const [reload, setReload] = useState(0);
  const [searchQuery, setSearchQuery] = useState("");
  /** The date range, as calendar days. Empty = that end is open. */
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [statusFilter, setStatusFilter] = useState<PoStatusFilter>("all");
  const [pendingDelete, setPendingDelete] = useState<SavedPo | null>(null);
  const [deleting, setDeleting] = useState(false);
  const { toast, show: showToast, close: closeToast } = useToastMessage();
  /** Ticked ids. Kept across filter changes, but only the rows still on screen are ever deleted — see `selectedVisible`. */
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkConfirmOpen, setBulkConfirmOpen] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  /** Progress while the loop runs: "กำลังลบ 7 / 24". */
  const [bulkProgress, setBulkProgress] = useState<{ done: number; total: number } | null>(null);
  /** The POs a bulk delete could NOT remove, each with its reason. */
  const [bulkFailures, setBulkFailures] = useState<BulkFailure[]>([]);

  useEffect(() => {
    if (!isLoading && !isLoggedIn) router.replace(LOGIN_PATH);
  }, [isLoggedIn, isLoading, router]);

  // The list, in the order the server gives it (newest saved first). State changes only once the answer is in, and an answer that arrives after the page has
  // moved on (a newer load, leaving) is dropped.
  useEffect(() => {
    if (!isLoggedIn) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/purchase-orders", { cache: "no-store" });
        if (!res.ok) throw new Error();
        // Anything but a list is a failed load — never an empty one.
        const rows = toSavedPos(await res.json());
        if (rows === null) throw new Error();
        if (cancelled) return;
        setItems(rows);
        setLoadState("ok");
      } catch {
        if (!cancelled) setLoadState("error");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isLoggedIn, reload]);

  const retry = () => {
    setLoadState("loading");
    setReload((n) => n + 1);
  };

  /** The server's own Thai reason for a refused delete, or ours. */
  async function refusal(res: Response): Promise<string> {
    const data = await res.json().catch(() => null);
    if (typeof data?.error === "string" && data.error) return data.error;
    return res.status === 404 ? "ไม่พบใบสั่งซื้อนี้แล้ว (อาจถูกลบไปก่อนหน้านี้)" : "ลบไม่สำเร็จ";
  }

  async function handleDelete() {
    const target = pendingDelete;
    if (!target) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/purchase-orders/${encodeURIComponent(target.id)}`, { method: "DELETE" });
      if (res.ok) {
        setItems((prev) => prev.filter((x) => x.id !== target.id));
        setSelected((prev) => new Set([...prev].filter((id) => id !== target.id)));
        showToast(`ลบใบสั่งซื้อ ${labelOf(target)} แล้ว`, "success");
      } else {
        showToast(await refusal(res), "error");
      }
    } catch {
      showToast("เชื่อมต่อไม่สำเร็จ ลองใหม่อีกครั้ง", "error");
    } finally {
      setDeleting(false);
      setPendingDelete(null);
    }
  }

  /** What the search and the date range leave, whatever the status. The status filter's counts are counted over THIS, so each number is what choosing it shows. */
  const inScope = useMemo(
    () => filterSavedPos(items, { search: searchQuery, from: dateFrom, to: dateTo }),
    [items, searchQuery, dateFrom, dateTo]
  );
  const counts = useMemo(() => statusCounts(inScope), [inScope]);
  const statusOptions = useMemo(() => poStatusOptions(counts), [counts]);
  const filtered = useMemo(() => filterSavedPos(inScope, { status: statusFilter }), [inScope, statusFilter]);

  /** A range whose start is after its end covers nothing, which on screen is indistinguishable from "no POs" — so it is said out loud. */
  const badRange = isImpossibleRange(dateFrom, dateTo);
  const hasDateFilter = isValidDateString(dateFrom) || isValidDateString(dateTo);

  /** What ลบที่เลือก will delete: the ticked rows that are STILL on screen. */
  const selectedVisible = useMemo(() => visiblePoSelection(filtered, selected), [filtered, selected]);
  const plan = useMemo(() => poSelectAllPlan(filtered), [filtered]);

  const toggleRow = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const handleSelectAll = () => {
    setSelected(new Set(plan.ids));
    if (plan.cappedOut > 0) {
      showToast(
        `เลือกได้ครั้งละไม่เกิน ${BULK_DELETE_MAX_ITEMS} ใบ จึงเลือกให้ ${plan.selectedCount} ใบ (เหลืออีก ${plan.cappedOut} ใบ ลบรอบนี้เสร็จแล้วกดเลือกทั้งหมดอีกครั้ง)`,
        "success"
      );
    }
  };

  /**
   * Delete every ticked PO still on screen, ONE AT A TIME: each delete is its own request (there is no bulk endpoint) and a refusal has to come back attached
   * to the PO it refers to. The ones that went leave the table; the rest are named in a report that stays on screen.
   */
  async function handleBulkDelete() {
    const targets = selectedVisible;
    if (targets.length === 0) return;
    setBulkConfirmOpen(false);
    setBulkDeleting(true);
    setBulkFailures([]);
    setBulkProgress({ done: 0, total: targets.length });

    const deletedIds: string[] = [];
    const failures: BulkFailure[] = [];

    for (const [index, item] of targets.entries()) {
      try {
        const res = await fetch(`/api/purchase-orders/${encodeURIComponent(item.id)}`, { method: "DELETE" });
        if (res.ok) deletedIds.push(item.id);
        else failures.push({ id: item.id, docNo: labelOf(item), reason: await refusal(res) });
      } catch {
        failures.push({ id: item.id, docNo: labelOf(item), reason: "เชื่อมต่อไม่สำเร็จ" });
      }
      setBulkProgress({ done: index + 1, total: targets.length });
    }

    const deletedSet = new Set(deletedIds);
    setItems((prev) => prev.filter((x) => !deletedSet.has(x.id)));
    // Un-tick what is gone; a refused one stays ticked, to deal with it without finding it again.
    setSelected((prev) => new Set([...prev].filter((id) => !deletedSet.has(id))));
    setBulkFailures(failures);
    setBulkDeleting(false);
    setBulkProgress(null);

    const parts: string[] = [];
    if (deletedIds.length > 0) parts.push(`ลบแล้ว ${deletedIds.length} ใบ`);
    if (failures.length > 0) parts.push(`ลบไม่ได้ ${failures.length} ใบ (ดูเหตุผลด้านล่าง)`);
    showToast(parts.join(" · ") || "ไม่มีใบสั่งซื้อถูกลบ", failures.length > 0 && deletedIds.length === 0 ? "error" : "success");
  }

  const openPo = (item: SavedPo) => router.push(`/purchase-order?id=${encodeURIComponent(item.id)}`);

  if (isLoading || !isLoggedIn) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="animate-spin h-8 w-8 border-4 border-orange-400 border-t-transparent rounded-full" />
      </div>
    );
  }

  const today = bangkokDateString(new Date());
  const presets: { label: string; from: string; to: string }[] = [
    { label: "วันนี้", from: today, to: today },
    { label: "7 วันที่ผ่านมา", from: addDaysToDateString(today, -6), to: today },
    { label: "30 วันที่ผ่านมา", from: addDaysToDateString(today, -29), to: today },
    { label: "เดือนนี้", from: `${today.slice(0, 8)}01`, to: today },
  ];
  return (
    <div className="min-h-screen bg-gray-50">
      {toast && <Toast message={toast.message} type={toast.type} onClose={closeToast} />}

      <div className="sticky top-0 z-20 bg-white border-b border-gray-200 shadow-sm">
        <div className="max-w-5xl mx-auto px-4 py-3 flex items-center justify-between gap-3 flex-wrap">
          <h1 className="text-xl font-bold text-gray-900">📄 ใบสั่งซื้อที่บันทึกไว้</h1>
          <div className="flex items-center gap-2 flex-wrap">
            <AdminHomeButton />
            <Link href="/purchase-order" className="px-4 py-2 rounded-lg bg-orange-500 text-white text-sm font-bold hover:bg-orange-600 transition">
              + สร้างใบสั่งซื้อใหม่
            </Link>
          </div>
        </div>
      </div>

      <div className="max-w-5xl mx-auto px-4 py-6">
        <SearchBox
          value={searchQuery}
          onChange={setSearchQuery}
          label="ค้นหาใบสั่งซื้อ"
          placeholder="ค้นหาเลขที่ หรือ ชื่อผู้จำหน่าย..."
          className="mb-4"
        />

        {/* Date range and status. The range is read on the date PRINTED on the PO (a PO saved without one: the day it was saved); both ends are inclusive and
            either can be left empty. */}
        <div className="mb-4 bg-white rounded-xl border border-gray-200 shadow-sm p-4">
          <div className="flex flex-wrap items-end gap-3">
            <div className="w-full sm:w-44">
              <label htmlFor="po-saved-date-from" className="block text-xs font-semibold text-gray-500 mb-1.5 uppercase tracking-wider">
                ตั้งแต่วันที่
              </label>
              <DatePicker
                id="po-saved-date-from"
                selected={parseDateValue(dateFrom)}
                onChange={(date) => {
                  const next = date ? toLocalDateString(date) : "";
                  setDateFrom(next);
                  // Never leave a range that reads forwards but runs backwards.
                  if (next && isValidDateString(dateTo) && dateTo < next) setDateTo(next);
                }}
                placeholderText="วันที่เริ่มต้น"
                isClearable
              />
            </div>
            <div className="w-full sm:w-44">
              <label htmlFor="po-saved-date-to" className="block text-xs font-semibold text-gray-500 mb-1.5 uppercase tracking-wider">
                ถึงวันที่
              </label>
              <DatePicker
                id="po-saved-date-to"
                selected={parseDateValue(dateTo)}
                onChange={(date) => setDateTo(date ? toLocalDateString(date) : "")}
                placeholderText="วันที่สิ้นสุด"
                isClearable
              />
            </div>
            <div className="w-full sm:w-56">
              <label htmlFor="po-saved-status" className="block text-xs font-semibold text-gray-500 mb-1.5 uppercase tracking-wider">
                สถานะ
              </label>
              <SearchableDropdown
                id="po-saved-status"
                options={statusOptions}
                value={statusFilter}
                onChange={(value) => setStatusFilter(value as PoStatusFilter)}
                searchable={false}
                buttonClassName="py-2.5"
              />
            </div>
            {hasDateFilter && (
              <button
                type="button"
                onClick={() => {
                  setDateFrom("");
                  setDateTo("");
                }}
                className="px-4 py-2.5 rounded-xl border border-gray-300 text-gray-700 text-sm font-semibold hover:bg-gray-50 transition"
              >
                ล้างช่วงวันที่
              </button>
            )}
          </div>

          <p className="mt-3 text-xs text-gray-400">
            ช่วงวันที่นี้ดูตามวันที่ของใบสั่งซื้อ (วันที่ที่พิมพ์บนใบ) — ใบที่ไม่ได้ใส่วันที่ ดูตามวันที่บันทึกแทน
          </p>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="text-xs text-gray-400">ทางลัด:</span>
            {presets.map((preset) => (
              <button
                type="button"
                key={preset.label}
                onClick={() => {
                  setDateFrom(preset.from);
                  setDateTo(preset.to);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
                  dateFrom === preset.from && dateTo === preset.to
                    ? "bg-orange-500 text-white border-orange-500"
                    : "bg-white border-gray-300 text-gray-600 hover:bg-gray-50"
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>

          {badRange ? (
            <p className="mt-3 text-xs font-semibold text-red-600">
              ⚠ วันเริ่มต้น ({formatDisplayDate(dateFrom)}) อยู่หลังวันสิ้นสุด ({formatDisplayDate(dateTo)}) — ช่วงนี้จึงไม่มีใบสั่งซื้อใดเลย
            </p>
          ) : hasDateFilter ? (
            <p className="mt-3 text-xs font-semibold text-gray-600">
              กำลังดูใบสั่งซื้อลงวันที่{" "}
              {isValidDateString(dateFrom) && isValidDateString(dateTo)
                ? `${formatDisplayDate(dateFrom)} ถึง ${formatDisplayDate(dateTo)}`
                : isValidDateString(dateFrom)
                  ? `ตั้งแต่ ${formatDisplayDate(dateFrom)} เป็นต้นมา`
                  : `ก่อนหรือตรงกับ ${formatDisplayDate(dateTo)}`}
            </p>
          ) : null}
        </div>

        {loadState === "ok" && items.length > 0 && (
          <p className="mb-3 text-sm font-semibold text-gray-600" data-testid="po-saved-count">
            พบ {filtered.length} ใบ
          </p>
        )}

        {/* Bulk selection — scoped to the rows on screen, so the search, the date range and the status genuinely narrow what ลบที่เลือก can reach. */}
        {loadState === "ok" && filtered.length > 0 && (
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleSelectAll}
              disabled={bulkDeleting}
              className="px-4 py-2 rounded-xl bg-gray-800 text-white text-sm font-semibold hover:bg-gray-900 transition disabled:opacity-50"
            >
              ☑️ เลือกทั้งหมด
            </button>
            {selected.size > 0 && (
              <button
                type="button"
                onClick={() => setSelected(new Set())}
                disabled={bulkDeleting}
                className="px-4 py-2 rounded-xl bg-white border border-gray-300 text-gray-700 text-sm font-semibold hover:bg-gray-50 transition disabled:opacity-50"
              >
                ล้างการเลือก
              </button>
            )}
            {selectedVisible.length > 0 && (
              <button
                type="button"
                onClick={() => setBulkConfirmOpen(true)}
                disabled={bulkDeleting}
                className="px-4 py-2 rounded-xl bg-red-600 text-white text-sm font-bold hover:bg-red-700 transition disabled:opacity-50"
              >
                {bulkDeleting
                  ? bulkProgress
                    ? `กำลังลบ ${bulkProgress.done} / ${bulkProgress.total}`
                    : "กำลังลบ..."
                  : `🗑️ ลบที่เลือก (${selectedVisible.length})`}
              </button>
            )}
            <span className="text-xs text-gray-500">
              เลือกไว้ {selectedVisible.length} จาก {plan.scopeCount} ใบที่เห็นอยู่
              {plan.cappedOut > 0 && ` · เลือกทั้งหมดได้ครั้งละ ${BULK_DELETE_MAX_ITEMS} ใบ`}
              {selected.size > selectedVisible.length &&
                ` · อีก ${selected.size - selectedVisible.length} ใบที่ติ๊กไว้ถูกตัวกรองซ่อนอยู่ จะไม่ถูกลบ`}
            </span>
          </div>
        )}

        {/* Which POs a bulk delete could not remove, and why. */}
        {bulkFailures.length > 0 && (
          <div role="alert" className="mb-4 rounded-xl border border-amber-300 bg-amber-50 p-4">
            <div className="flex items-start justify-between gap-3">
              <h3 className="text-sm font-bold text-amber-900">ลบไม่ได้ {bulkFailures.length} ใบ</h3>
              <button
                type="button"
                onClick={() => setBulkFailures([])}
                className="text-xs font-semibold text-amber-700 hover:text-amber-900 shrink-0"
              >
                ปิด
              </button>
            </div>
            <ul className="mt-2 space-y-1">
              {bulkFailures.map((failure) => (
                <li key={failure.id} className="text-xs text-amber-900">
                  <span className="font-mono font-bold">{failure.docNo}</span> — {failure.reason}
                </li>
              ))}
            </ul>
          </div>
        )}

        {loadState === "loading" ? (
          <div className="bg-white rounded-xl shadow-sm overflow-hidden" aria-busy="true">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="flex gap-4 border-b px-4 py-4">
                <div className="h-4 w-4 bg-gray-200 rounded animate-pulse" />
                <div className="h-4 bg-gray-200 rounded animate-pulse w-32" />
                <div className="h-4 bg-gray-200 rounded animate-pulse w-40" />
                <div className="h-4 bg-gray-200 rounded animate-pulse w-24 ml-auto" />
              </div>
            ))}
          </div>
        ) : loadState === "error" ? (
          <div role="alert" className="text-center py-16">
            <p className="text-red-500 mb-3">โหลดรายการใบสั่งซื้อไม่สำเร็จ</p>
            <button
              type="button"
              onClick={retry}
              className="px-4 py-2 rounded-lg bg-orange-500 text-white font-semibold hover:bg-orange-600 transition"
            >
              ลองใหม่
            </button>
          </div>
        ) : items.length === 0 ? (
          <div className="text-center py-16 text-gray-400">
            <p className="text-4xl mb-3">📭</p>
            <p className="text-lg font-semibold">ยังไม่มีใบสั่งซื้อที่บันทึกไว้</p>
            <Link href="/purchase-order" className="inline-block mt-3 px-4 py-2 rounded-lg bg-orange-500 text-white font-semibold hover:bg-orange-600 transition">
              สร้างใบสั่งซื้อใหม่
            </Link>
          </div>
        ) : filtered.length === 0 ? (
          <div className="text-center py-16 text-gray-500">
            {/* Only a search, a date range or a status can hide every one of them. */}
            <p className="text-lg font-semibold">ไม่พบใบสั่งซื้อที่ตรงกับการค้นหา ช่วงวันที่ หรือสถานะที่เลือก</p>
          </div>
        ) : (
          <div className="bg-white rounded-xl shadow-sm overflow-x-auto">
            <table className="w-full" data-testid="po-saved-table">
              <thead>
                <tr className="bg-gray-50 border-b">
                  <th className="px-4 py-3 w-10">
                    <input
                      type="checkbox"
                      aria-label="เลือกทั้งหมดที่เห็นอยู่"
                      checked={filtered.length > 0 && selectedVisible.length === filtered.length}
                      onChange={(e) => (e.target.checked ? handleSelectAll() : setSelected(new Set()))}
                      className="w-4 h-4 rounded border-gray-300 text-red-600 focus:ring-red-500 cursor-pointer"
                    />
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500">เลขที่</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500">ผู้จำหน่าย</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500">วันที่</th>
                  <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500">ยอดรวม</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500">สถานะ</th>
                  <th className="px-4 py-3 w-10" />
                </tr>
              </thead>
              <tbody>
                {filtered.map((item) => {
                  const poStatus = poStatusOf(item);
                  return (
                    <tr
                      key={item.id}
                      className={`border-b hover:bg-gray-50/50 cursor-pointer transition ${selected.has(item.id) ? "bg-red-50/60" : ""}`}
                      onClick={() => openPo(item)}
                    >
                      {/* stopPropagation: ticking a row must not also open it. */}
                      <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          aria-label={`เลือก ${labelOf(item)}`}
                          checked={selected.has(item.id)}
                          onChange={() => toggleRow(item.id)}
                          className="w-4 h-4 rounded border-gray-300 text-red-600 focus:ring-red-500 cursor-pointer"
                        />
                      </td>
                      <td className="px-4 py-3 font-mono text-sm font-semibold text-gray-800">
                        {/* A real link, so the row can be opened from the keyboard too. */}
                        <Link
                          href={`/purchase-order?id=${encodeURIComponent(item.id)}`}
                          onClick={(e) => e.stopPropagation()}
                          className="hover:underline"
                        >
                          {item.docNo || "-"}
                        </Link>
                      </td>
                      <td className="px-4 py-3 text-sm text-gray-700">{item.supplier || "-"}</td>
                      <td className="px-4 py-3 text-sm text-gray-600 whitespace-nowrap">{poThaiDate(poRowDate(item))}</td>
                      <td className="px-4 py-3 text-sm text-right font-semibold text-gray-800 whitespace-nowrap">{fmt(item.total)}</td>
                      <td className="px-4 py-3">
                        <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border whitespace-nowrap ${STATUS_CHIP[poStatus]}`}>
                          {PO_STATUS_LABEL[poStatus]}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          aria-label={`ลบใบสั่งซื้อ ${labelOf(item)}`}
                          title="ลบใบสั่งซื้อ"
                          onClick={(e) => {
                            e.stopPropagation();
                            setPendingDelete(item);
                          }}
                          className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 transition-colors"
                        >
                          <svg xmlns="http://www.w3.org/2000/svg" aria-hidden="true" className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor">
                            <path
                              fillRule="evenodd"
                              d="M9 2a1 1 0 00-.894.553L7.382 4H4a1 1 0 000 2v10a2 2 0 002 2h8a2 2 0 002-2V6a1 1 0 100-2h-3.382l-.724-1.447A1 1 0 0011 2H9zM7 8a1 1 0 012 0v6a1 1 0 11-2 0V8zm5-1a1 1 0 00-1 1v6a1 1 0 102 0V8a1 1 0 00-1-1z"
                              clipRule="evenodd"
                            />
                          </svg>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Bulk delete confirmation — the count, WHAT is about to go (a PO still in use is the one to notice) and the date range: the lines that give away a bulk
          delete aimed at the wrong month. */}
      {bulkConfirmOpen && selectedVisible.length > 0 && (
        <ConfirmDialog
          title={`ลบใบสั่งซื้อ ${selectedVisible.length} ใบ`}
          message={
            `กำลังจะลบใบสั่งซื้อ ${selectedVisible.length} ใบ` +
            `\n${summarisePoStatuses(selectedVisible)}` +
            (hasDateFilter
              ? `\n\nช่วงวันที่: ${isValidDateString(dateFrom) ? formatDisplayDate(dateFrom) : "ไม่กำหนด"} ถึง ${isValidDateString(dateTo) ? formatDisplayDate(dateTo) : "ไม่กำหนด"}`
              : "") +
            `\n\nลบแล้วกู้คืนไม่ได้`
          }
          confirmText={`ลบ ${selectedVisible.length} ใบ`}
          loadingText="กำลังลบ..."
          cancelText="ยกเลิก"
          onConfirm={handleBulkDelete}
          onCancel={() => setBulkConfirmOpen(false)}
          loading={bulkDeleting}
        />
      )}

      {pendingDelete && (
        <ConfirmDialog
          title="ลบใบสั่งซื้อ"
          message={`ต้องการลบใบสั่งซื้อ "${labelOf(pendingDelete)}" ออกจากระบบถาวรใช่หรือไม่? การกระทำนี้ไม่สามารถย้อนกลับได้`}
          confirmText="ลบถาวร"
          loadingText="กำลังลบ..."
          cancelText="ยกเลิก"
          onConfirm={handleDelete}
          onCancel={() => setPendingDelete(null)}
          loading={deleting}
        />
      )}
    </div>
  );
}
