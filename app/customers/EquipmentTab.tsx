"use client";
import { formatDisplayDate, toLocalDateString } from "../lib/dateFormat";
import { downloadExcel } from "../lib/xlsxExport";
import SearchBox from "../components/SearchBox";
import SortableTh from "../components/SortableTh";
import { nextSort } from "./listHelpers";
import {
  WARRANTY_FILTER_OPTIONS,
  WARRANTY_STATE_LABEL,
  matchesEquipmentSearch,
  matchesWarrantyFilter,
  sortEquipments,
  warrantyDaysLeft,
  warrantyLeftText,
  warrantyState,
  type EquipmentSort,
  type EquipmentSortKey,
} from "./equipmentHelpers";
import React, { useState, useEffect, useCallback, useRef, useMemo } from "react";
import Link from "next/link";
import SearchableDropdown from "../components/SearchableDropdown";
import Pagination from "../components/Pagination";
import EquipmentEditModal from "../components/modals/EquipmentEditModal";
import EquipmentDetailsModal from "../components/modals/EquipmentDetailsModal";
import type { SearchableDropdownOption } from "../components/SearchableDropdown";
import type {
  CustomerEquipment,
  ServiceSchedule,
} from "../lib/types";
import { displayText } from "../lib/stripHtml";
import { useMinWidth } from "../lib/useMinWidth";
import { CardFooter, CardList, CardSortSelect, ListCard } from "./ListCards";
import { CardSkeleton } from "./ListBoxes";
import { EQUIPMENT_SORTS, describeEquipmentSort, pickSort, sortOptions, sortValue } from "./cardSort";
import { useOtpWait } from "../components/useOtpWait";
import OtpWaitLine from "../components/OtpWaitLine";
import { retryAfterSecondsOf, waitText } from "../lib/otpWait";

/** Strip HTML tags from rich-text product titles for plain-text display. */
/** Only allow Cloudinary image URLs to prevent XSS/SSRF via img src */
function safeImageUrl(url: string | undefined | null): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (parsed.hostname === "res.cloudinary.com" && parsed.protocol === "https:") return url;
  } catch { /* invalid URL */ }
  return null;
}

function stripHtml(html: string | null | undefined): string {
  if (!html) return "";
  // Use the browser's DOMParser to safely extract text content.
  // This avoids regex pitfalls and handles nested tags / entities correctly.
  if (typeof DOMParser !== "undefined") {
    const doc = new DOMParser().parseFromString(html, "text/html");
    return doc.body.textContent?.trim() || "";
  }
  // Fallback: simple regex strip for SSR (shouldn't happen — component is "use client").
  return html.replace(/<[^>]*>/g, "").trim();
}

/** The same look as the other tabs' tables. */
const TH = "px-4 py-3 text-xs font-semibold";
/** The white button the other tabs use for ส่งออก Excel. */
const SECONDARY_BUTTON =
  "bg-white border border-gray-200 text-gray-700 hover:bg-gray-50 px-5 py-2.5 rounded-xl font-medium transition-all shadow-sm flex items-center gap-2 whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed";

/** Full Thai wording for the machine's origin — the raw DB value never reaches
 * a screen or an export file. Rows written before the column existed read back
 * as "sold_by_us" (the migration never guessed from salesRecordId). */
function ownershipLabel(source: CustomerEquipment["ownershipSource"]): string {
  return source === "customer_owned" ? "ลูกค้าซื้อมาเอง เราดูแลให้" : "เราขายเอง";
}

/** TINYINT(1) → 0/1 on read, and "never set" means ON. */
function warrantyAlertOn(eq: CustomerEquipment): boolean {
  return Boolean(eq.warrantyAlertEnabled ?? true);
}

/** Every label carries the "ที่มา:" prefix, including the chosen one: the
 * closed button sits beside the warranty filter, and a bare "เราขายเอง" there
 * would not say which of the two filters is narrowing the list. */
const OWNERSHIP_FILTER_OPTIONS: SearchableDropdownOption[] = [
  { value: "all", label: "ที่มาของเครื่อง: ทั้งหมด" },
  { value: "sold_by_us", label: "ที่มา: เราขายเอง" },
  { value: "customer_owned", label: "ที่มา: ลูกค้าซื้อมาเอง เราดูแลให้" },
];

/** The product's small picture, when it has one of ours (see safeImageUrl) —
 *  one place for the table's row and the card, so the two draw it alike. */
function ProductThumb({ url, className }: { url: string | undefined | null; className: string }) {
  const src = safeImageUrl(url);
  return src ? <img src={src} alt="" className={className} /> : null;
}

/** Why this machine never shows up in the warranty alert — visible from the
 *  list (the table and the cards), without opening the form. whitespace-nowrap:
 *  at 1,440 px the chip broke onto two lines in the table's narrow cell. */
function AlertOffChip() {
  return (
    <div
      className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded-full bg-slate-100 text-slate-500 border border-slate-200 whitespace-nowrap"
      title="ปิดการเตือนประกันใกล้หมดไว้ — เครื่องนี้จะไม่ขึ้นในหน้าแจ้งเตือน แต่วันประกันยังถูกเก็บไว้ครบ (การเตือนสอบเทียบ/ข้อมูลไม่ครบ ยังทำงานตามปกติ)"
    >
      🔕 ปิดเตือนประกัน
    </div>
  );
}

/** A machine list that never loaded: what failed, and a retry. The table puts
 *  it in a cell, the cards stand it on its own — the words are the same. */
function EquipmentLoadError({ isLoading, onRetry }: { isLoading: boolean; onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-center gap-3">
      <p className="text-gray-800 font-semibold">โหลดรายการอุปกรณ์ไม่สำเร็จ</p>
      <p className="text-sm text-gray-500">ตรวจสอบการเชื่อมต่อแล้วลองใหม่อีกครั้ง</p>
      <button
        type="button"
        onClick={onRetry}
        disabled={isLoading}
        className="px-5 py-2.5 bg-[var(--brand-orange)] hover:bg-[var(--brand-orange-hover)] text-[var(--brand-navy)] font-semibold rounded-xl transition-all shadow-sm disabled:opacity-60"
      >
        {isLoading ? "กำลังโหลด..." : "ลองใหม่"}
      </button>
    </div>
  );
}

/** No machine to show: none yet (offer the first), or none that passes the
 *  filters (offer to clear them). Table and cards alike. */
function EquipmentEmpty({ isFiltered, onClearFilters, onAdd }: { isFiltered: boolean; onClearFilters: () => void; onAdd: () => void }) {
  return (
    <div className="flex flex-col items-center gap-3">
      <div className="text-6xl">📦</div>
      {isFiltered ? (
        <>
          <p className="text-gray-400 text-lg">ไม่พบอุปกรณ์ที่ตรงกับตัวกรอง</p>
          <button
            onClick={onClearFilters}
            className="mt-2 px-4 py-2 bg-gray-100 text-gray-700 rounded-xl hover:bg-gray-200 transition-all text-sm font-semibold"
          >
            ล้างตัวกรองทั้งหมด
          </button>
        </>
      ) : (
        <>
          <p className="text-gray-400 text-lg">ยังไม่มีอุปกรณ์ที่บันทึกไว้</p>
          <button
            onClick={onAdd}
            className="mt-2 px-4 py-2 bg-[var(--brand-orange)] text-[var(--brand-navy)] rounded-xl hover:bg-[var(--brand-orange-hover)] transition-all text-sm font-semibold"
          >
            + เพิ่มอุปกรณ์ตัวแรก
          </button>
        </>
      )}
    </div>
  );
}

// ── Interfaces for lookups ───────────────────────────────────────────────────

interface Company {
  id: string;
  name: string;
}

interface Customer {
  id: string;
  companyId: string;
  companyName?: string;
  name: string;
}

interface Product {
  id: string;
  title_th: string;
  title_en: string;
}

interface EquipmentTabProps {
  showToast: (message: string, type: "success" | "error") => void;
  /** Called with the length of this tab's list each time the list changes (it
   *  loaded, a machine was added, a machine was deleted) — the page shows it as
   *  the tab's count. Not called before the first successful load. */
  onCountChange?: (count: number) => void;
  /** The search box's FIRST value — "ดูในแท็บอุปกรณ์ที่ขาย" in a customer's or a
   *  company's window lands here with that name already typed. Only the first
   *  value: mount the tab with a `key` that changes with it so a second jump
   *  applies too (a later change of the prop alone is not read). */
  initialSearch?: string;
}

// ── Component ────────────────────────────────────────────────────────────────

export default function EquipmentTab({ showToast, onCountChange, initialSearch }: EquipmentTabProps) {
  // Data
  const [equipments, setEquipments] = useState<CustomerEquipment[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  // Whether the machines have ever arrived. Skeleton rows only before then: a
  // reload after a save keeps the rows on screen (they used to flash to grey
  // bars and back). And a list that never arrived is an error with ลองใหม่ —
  // not "ยังไม่มีอุปกรณ์ที่บันทึกไว้", which said every machine was gone.
  const [hasLoaded, setHasLoaded] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const loadSeqRef = useRef(0);
  // null: the API's order (newest first) until a header is clicked.
  const [sort, setSort] = useState<EquipmentSort | null>(null);
  // Below 1,024 px the machines are cards, not a table with eight columns.
  // Only one of the two is rendered (the same serial numbers twice would break
  // every test and every screen reader that reads the list); without a way to
  // ask the width (the server, jsdom) it is the table.
  const wide = useMinWidth(1024);
  // The tab's top: a page change from the pager under the table goes back to it.
  const topRef = useRef<HTMLDivElement>(null);

  // Equipment Modal
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editing, setEditing] = useState<Partial<CustomerEquipment> | null>(null);
  const [submitAttempted, setSubmitAttempted] = useState(false);

  // Detail view — EquipmentDetailsModal owns all schedule/log state and
  // fetching itself; this tab only tracks WHICH equipment is being viewed.
  const [viewingEquipment, setViewingEquipment] = useState<CustomerEquipment | null>(null);

  // Delete confirm (equipment row delete — see the confirm dialog in the render
  // section below). Deleting equipment with a completed schedule attached
  // requires an emailed OTP (same control as deleting a completed schedule
  // directly) — deleteNeedsOtp switches the same dialog into OTP-entry mode.
  const [deleteConfirm, setDeleteConfirm] = useState<CustomerEquipment | null>(null);
  const [deleteNeedsOtp, setDeleteNeedsOtp] = useState(false);
  const [deleteOtpCode, setDeleteOtpCode] = useState("");
  const [deleteOtpEmail, setDeleteOtpEmail] = useState<string | null>(null);
  const [isSendingDeleteOtp, setIsSendingDeleteOtp] = useState(false);
  /** After a code was sent: a minute before it may be sent again. */
  const deleteOtpCooldown = useOtpWait();
  /** Asked too soon (429): the server's own wait, said on the button and under it. */
  const deleteOtpWait = useOtpWait();

  // Search and Filter
  const [searchText, setSearchText] = useState(initialSearch ?? "");
  const [filterType, setFilterType] = useState("all");
  // "ที่มาของเครื่อง" — ANDs with the search box and the warranty filter above,
  // it does not replace either (spec: equipment-ownership).
  const [filterSource, setFilterSource] = useState("all");

  // Pagination
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 10;

  // A new search or filter starts from page 1. A reloaded list does not:
  // saving a machine on page 4 refetches it, and that used to throw the view
  // back to page 1 — the page is clamped below instead.
  useEffect(() => {
    setCurrentPage(1);
  }, [searchText, filterType, filterSource]);

  // Double-submit guard
  const [isSaving, setIsSaving] = useState(false);
  const [isExporting, setIsExporting] = useState(false);

  // ── Excel Export ───────────────────────────────────────────────────────────

  const exportToExcel = async () => {
    if (isExporting) return;
    setIsExporting(true);
    try {
      // Exports WHAT IS ON SCREEN: the rows matching the search box, the
      // warranty filter and the ownership filter as they currently stand — the
      // ownership filter exists precisely so its result can be counted and
      // worked from, which means the file has to be that same result.
      const exportRows = filtered;
      const exportIds = new Set(exportRows.map((eq) => eq.id));

      // Fetch all schedules for a complete backup. This sheet is equipment
      // data specifically — customer-scoped call schedules (no equipmentId)
      // aren't equipment history, so they're excluded here. Narrowed to the
      // exported machines too, so the two sheets describe the same set.
      const schedRes = await fetch("/api/admin/schedules");
      const rawSchedules: ServiceSchedule[] = schedRes.ok ? await schedRes.json() : [];
      const allSchedules = rawSchedules.filter(
        (s): s is ServiceSchedule & { equipmentId: string } =>
          !!s.equipmentId && exportIds.has(s.equipmentId)
      );

      // Group schedules by equipmentId
      const schedulesByEq = new Map<string, ServiceSchedule[]>();
      allSchedules.forEach((s) => {
        const arr = schedulesByEq.get(s.equipmentId) || [];
        arr.push(s);
        schedulesByEq.set(s.equipmentId, arr);
      });

      // Sheet 1: Equipment
      const eqData = exportRows.map((eq) => {
        const eqSchedules = schedulesByEq.get(eq.id) || [];
        // Sort schedules by date descending (newest first)
        eqSchedules.sort((a, b) => new Date(b.scheduledDate).getTime() - new Date(a.scheduledDate).getTime());
        
        const scheduleText = eqSchedules.map(s => {
          const type = s.scheduleType === "service" ? "Service" : "โทรติดตาม";
          const status = s.status === "pending" ? "รอดำเนินการ" : s.status === "completed" ? "เสร็จแล้ว" : "ยกเลิก";
          return `${s.scheduledDate}: ${type} (${status})`;
        }).join(", ");

        return {
          "ลูกค้า": eq.customerName || "",
          "บริษัท": eq.companyName || "",
          "สินค้า": displayText(eq.productName) || eq.productId,
          "Serial Number": eq.serialNumber,
          // Full Thai wording, never the raw "sold_by_us"/"customer_owned" —
          // this column is meant to be counted and read by a human.
          "ที่มาของเครื่อง": ownershipLabel(eq.ownershipSource),
          "เตือนประกันใกล้หมด": warrantyAlertOn(eq) ? "เปิด" : "ปิด",
          "เลขที่ใบเสนอราคา": eq.quotationNumber,
          "เลขที่ใบรับประกัน": eq.warrantyCertNumber,
          "ประเภทประกัน": eq.warrantyType,
          "เริ่มประกัน": eq.warrantyStartDate || "",
          "หมดประกัน": eq.warrantyEndDate || "",
          "วันที่สอบเทียบล่าสุด": eq.calibrationDate || "",
          "สถานะ": WARRANTY_STATE_LABEL[warrantyState(eq)],
          "หมายเหตุ": eq.note || "",
          "ประวัตินัดหมาย/ติดตาม": scheduleText || "-",
          "วันที่บันทึก": eq.createdAt,
        };
      });

      // Sheet 2: Schedules (with equipment serial for reference)
      const eqMap = new Map(equipments.map((eq) => [eq.id, eq]));
      const schedData = allSchedules.map((s) => {
        const eq = eqMap.get(s.equipmentId);
        return {
          "Serial Number อุปกรณ์": eq?.serialNumber || s.equipmentId,
          "ลูกค้า": eq?.customerName || "",
          "ประเภท": s.scheduleType === "service" ? "Service" : "โทรติดตาม",
          "วันนัดหมาย": s.scheduledDate,
          "สถานะ": s.status === "pending" ? "รอดำเนินการ" : s.status === "completed" ? "เสร็จแล้ว" : "ยกเลิก",
          "หมายเหตุ": s.notes || "",
          "วันที่สร้าง": s.createdAt,
        };
      });

      const dateStr = toLocalDateString(new Date());
      await downloadExcel(`CRM_Equipment_Backup_${dateStr}.xlsx`, [
        { name: "อุปกรณ์", rows: eqData, autoSizeColumns: true },
        { name: "นัดหมาย", rows: schedData, autoSizeColumns: true },
      ]);
      showToast("ส่งออกไฟล์อุปกรณ์สำเร็จ", "success");
    } catch (err) {
      console.error(err);
      showToast("ส่งออกไฟล์อุปกรณ์ไม่สำเร็จ", "error");
    } finally {
      setIsExporting(false);
    }
  };

  // ── Data fetching ──────────────────────────────────────────────────────────

  // Stable ref so fetchEquipments doesn't re-create on every parent render.
  const showToastRef = useRef(showToast);
  showToastRef.current = showToast;

  const fetchEquipments = useCallback(async () => {
    // Only the latest load is applied (a save then a quick delete start two).
    const seq = ++loadSeqRef.current;
    setIsLoading(true);
    try {
      const [eqRes, custRes, compRes, prodRes] = await Promise.all([
        fetch("/api/admin/equipments"),
        fetch("/api/customers?fields=list"),
        fetch("/api/companies"),
        fetch("/api/products"),
      ]);
      if (seq !== loadSeqRef.current) return;
      if (eqRes.ok) {
        const rows = await eqRes.json();
        if (seq !== loadSeqRef.current) return;
        if (Array.isArray(rows)) {
          setEquipments(rows);
          setHasLoaded(true);
        } else {
          setLoadFailed(true);
        }
      } else {
        setLoadFailed(true);
      }
      if (custRes.ok) setCustomers(await custRes.json());
      if (compRes.ok) setCompanies(await compRes.json());
      if (prodRes.ok) {
        const data = await prodRes.json();
        setProducts(Array.isArray(data) ? data : data.products || []);
      }
      if (!eqRes.ok || !custRes.ok || !compRes.ok || !prodRes.ok) {
        showToastRef.current("โหลดข้อมูลบางส่วนไม่สำเร็จ กรุณาลองใหม่", "error");
      }
    } catch (err) {
      if (seq !== loadSeqRef.current) return;
      console.error(err);
      setLoadFailed(true);
      showToastRef.current("โหลดข้อมูลอุปกรณ์ไม่สำเร็จ", "error");
    } finally {
      if (seq === loadSeqRef.current) setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchEquipments();
  }, [fetchEquipments]);

  // Tell the page how many machines there are, so its tab can show the number.
  // Add and delete both reload the list, so the new length arrives through here.
  // (The page hands over a state setter, which never changes; a parent with a
  // new function each render would only repeat the same number.)
  useEffect(() => {
    if (hasLoaded) onCountChange?.(equipments.length);
  }, [equipments, hasLoaded, onCountChange]);

  useEffect(() => {
    if (typeof window !== "undefined" && equipments.length > 0 && !isModalOpen && !viewingEquipment) {
      const params = new URLSearchParams(window.location.search);
      const editEqId = params.get("edit_eq");
      const action = params.get("action");
      if (editEqId) {
        const eq = equipments.find((e) => e.id === editEqId);
        if (eq) {
          if (action === "view") {
            setViewingEquipment(eq);
          } else {
            setEditing({ ...eq, productId: eq.productId || "_custom" });
            setSubmitAttempted(false);
            setIsModalOpen(true);
          }
          
          // Remove param from URL
          const newUrl = window.location.pathname + "?tab=equipment";
          window.history.replaceState({}, "", newUrl);
        }
      }
    }
  }, [equipments, isModalOpen, viewingEquipment]);


  // ── Dropdown options ───────────────────────────────────────────────────────

  // O(1) lookup instead of O(n) .find() per customer on every render.
  const companyMap = useMemo(
    () => new Map(companies.map((co) => [co.id, co.name])),
    [companies]
  );

  const customerOptions: SearchableDropdownOption[] = customers.map((c) => ({
    value: c.id,
    label: c.name,
    subLabel: c.companyName || companyMap.get(c.companyId),
  }));

  const productOptions: SearchableDropdownOption[] = products.map((p) => ({
    value: p.id,
    label: stripHtml(p.title_th),
    subLabel: stripHtml(p.title_en),
  }));

  if (editing && editing.id && !productOptions.some(o => o.value === editing.productId)) {
    productOptions.unshift({
      value: editing.productId || "_custom",
      label: displayText(editing.productName) || "(สินค้าที่ระบุเอง)",
      subLabel: "กำหนดชื่อเอง",
    });
  }

  // ── Filtered list ──────────────────────────────────────────────────────────

  const filtered = sortEquipments(
    equipments.filter((eq) => {
      if (!matchesEquipmentSearch(eq, searchText)) return false;
      if (!matchesWarrantyFilter(eq, filterType)) return false;
      // AND, never OR: "which machines do we service that we did NOT sell" is
      // still answerable while a search term and a warranty window are active.
      if (filterSource !== "all") {
        const source = eq.ownershipSource === "customer_owned" ? "customer_owned" : "sold_by_us";
        if (source !== filterSource) return false;
      }
      return true;
    }),
    sort
  );
  const sortBy = (key: EquipmentSortKey) => {
    setSort((s) => nextSort(s, key));
    setCurrentPage(1);
  };
  const dirOf = (key: EquipmentSortKey) => (sort?.key === key ? sort.dir : null);
  /** The cards' "เรียงตาม": sets the sort a header sets, and starts from page 1 like a header click. */
  const chooseSort = (value: string) => {
    const picked = pickSort(EQUIPMENT_SORTS, value);
    if (picked === undefined) return; // not one on offer (the sort a header set, shown as it is)
    setSort(picked);
    setCurrentPage(1);
  };
  const goToPage = (page: number) => {
    setCurrentPage(page);
    const top = topRef.current;
    if (top && top.getBoundingClientRect().top < 0) top.scrollIntoView?.({ block: "start" });
  };

  const isFiltered = !!searchText.trim() || filterType !== "all" || filterSource !== "all";

  const totalPages = Math.max(1, Math.ceil(filtered.length / itemsPerPage));
  // Derived, not stored, so a list that shrank (a delete) lands on its new
  // last page rather than an empty one.
  const safePage = Math.min(currentPage, totalPages);
  const paginatedEquipments = filtered.slice(
    (safePage - 1) * itemsPerPage,
    safePage * itemsPerPage
  );

  // ── Equipment CRUD handlers ────────────────────────────────────────────────

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    setSubmitAttempted(true);
    if (!editing?.customerId || !editing?.productId) {
      showToast("กรุณาเลือกลูกค้าและสินค้า", "error");
      return;
    }
    setIsSaving(true);
    try {
      const method = editing.id ? "PUT" : "POST";
      const url = editing.id
        ? `/api/admin/equipments/${editing.id}`
        : "/api/admin/equipments";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(editing),
      });
      if (!res.ok) throw new Error("Failed to save");
      showToast(editing.id ? "อัปเดตอุปกรณ์สำเร็จ" : "เพิ่มอุปกรณ์สำเร็จ", "success");
      setIsModalOpen(false);
      setEditing(null);
      setSubmitAttempted(false);
      fetchEquipments();
    } catch (err) {
      console.error(err);
      showToast("เกิดข้อผิดพลาดในการบันทึก", "error");
    } finally {
      setIsSaving(false);
    }
  };

  const closeDeleteDialog = () => {
    setDeleteConfirm(null);
    setDeleteNeedsOtp(false);
    setDeleteOtpCode("");
    setDeleteOtpEmail(null);
    deleteOtpCooldown.clear();
    deleteOtpWait.clear();
  };

  const handleSendDeleteOtp = async () => {
    if (!deleteConfirm || isSendingDeleteOtp || deleteOtpCooldown.secondsLeft || deleteOtpWait.secondsLeft) return;
    setIsSendingDeleteOtp(true);
    try {
      const res = await fetch(`/api/admin/equipments/${deleteConfirm.id}/delete-otp`, { method: "POST" });
      const data = await res.json().catch(() => null);
      const seconds = retryAfterSecondsOf(res);
      if (seconds) {
        deleteOtpWait.start(seconds);
        return;
      }
      if (!res.ok) throw new Error(data?.error || "ไม่สามารถส่งรหัส OTP ได้");
      setDeleteOtpEmail(data.email || "อีเมลผู้ดูแลระบบ");
      deleteOtpCooldown.start(60);
      showToast(data.message || "ส่งรหัส OTP เรียบร้อยแล้ว", "success");
    } catch (err: any) {
      showToast(err.message || "ไม่สามารถส่งรหัส OTP ได้", "error");
    } finally {
      setIsSendingDeleteOtp(false);
    }
  };

  const executeDelete = async () => {
    if (!deleteConfirm || isSaving) return;
    setIsSaving(true);
    try {
      const res = await fetch(`/api/admin/equipments/${deleteConfirm.id}`, {
        method: "DELETE",
        ...(deleteNeedsOtp
          ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ otp: deleteOtpCode }) }
          : {}),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        if (data?.needOtp) {
          setDeleteNeedsOtp(true);
          if (deleteNeedsOtp) showToast(data.error || "รหัส OTP ไม่ถูกต้อง", "error");
          return;
        }
        throw new Error(data?.error || "Failed to delete");
      }
      showToast("ลบอุปกรณ์สำเร็จ", "success");
      if (viewingEquipment?.id === deleteConfirm.id) setViewingEquipment(null);
      closeDeleteDialog();
      fetchEquipments();
    } catch (err: any) {
      console.error(err);
      showToast(err.message || "ลบอุปกรณ์ไม่สำเร็จ", "error");
    } finally {
      setIsSaving(false);
    }
  };


  // ── Helpers ────────────────────────────────────────────────────────────────

  const statusBadge = (eq: CustomerEquipment) => {
    const state = warrantyState(eq);
    const tone =
      state === "expired" ? "bg-red-100 text-red-700" : state === "active" ? "bg-green-100 text-green-700" : "bg-gray-100 text-gray-500";
    return (
      <span data-testid="warranty-status" className={`px-2.5 py-1 text-xs font-semibold rounded-full whitespace-nowrap ${tone}`}>
        {WARRANTY_STATE_LABEL[state]}
      </span>
    );
  };

  // Two visibly different colours, not two shades of one: "we sold it" and "the
  // customer bought it elsewhere" have to be tellable apart at a glance while
  // scanning the list, since they change what the document columns even mean.
  const ownershipBadge = (eq: CustomerEquipment) => {
    if (eq.ownershipSource === "customer_owned")
      return (
        <span className="inline-block px-2.5 py-1 text-xs font-semibold rounded-full bg-violet-100 text-violet-700">
          🤝 {ownershipLabel("customer_owned")}
        </span>
      );
    return (
      <span className="inline-block px-2.5 py-1 text-xs font-semibold rounded-full bg-teal-100 text-teal-700 whitespace-nowrap">
        🏷️ {ownershipLabel("sold_by_us")}
      </span>
    );
  };

  const scheduleTypeBadge = (type: string) => {
    if (type === "service")
      return <span className="px-2.5 py-1 text-xs font-semibold rounded-full bg-blue-100 text-blue-700">🔧 Service</span>;
    return <span className="px-2.5 py-1 text-xs font-semibold rounded-full bg-purple-100 text-purple-700">📞 โทรติดตาม</span>;
  };

  const scheduleStatusBadge = (status: string, date: string) => {
    const isOverdue = status === "pending" && date < toLocalDateString(new Date());
    if (status === "completed")
      return <span className="px-2.5 py-1 text-xs font-semibold rounded-full bg-green-100 text-green-700">✅ เสร็จแล้ว</span>;
    if (status === "cancelled")
      return <span className="px-2.5 py-1 text-xs font-semibold rounded-full bg-gray-100 text-gray-500">ยกเลิก</span>;
    if (isOverdue)
      return <span className="px-2.5 py-1 text-xs font-semibold rounded-full bg-red-100 text-red-700">⚠️ เกินกำหนด</span>;
    return <span className="px-2.5 py-1 text-xs font-semibold rounded-full bg-yellow-100 text-yellow-700">รอดำเนินการ</span>;
  };

  // The three buttons of a machine — ใบ Job, edit, delete — for a table row
  // ("row": small, delete shown on hover) and for a card ("card": 40 px, delete
  // always shown: a phone has no hover; the dialog still asks before it deletes).
  // None of them opens the machine's details.
  //
  // ใบ Job (v38). Opens the sheet builder already pointed at THIS machine, so
  // its serial number is carried across from the registry rather than typed
  // again — a retyped serial binds the visit to the wrong unit. The machine's
  // existing sheets are listed in the details view (click the row): that is
  // where a per-machine history belongs, and fetching a count for every row
  // here would be one request per row.
  const jobLink = (eq: CustomerEquipment, size: "row" | "card") => (
    <Link
      href={`/service-job?equipmentId=${encodeURIComponent(eq.id)}`}
      onClick={(e) => e.stopPropagation()}
      className={
        size === "card"
          ? "inline-flex items-center justify-center gap-1.5 min-h-10 px-3 rounded-xl border border-orange-200 bg-orange-50 text-orange-700 hover:bg-orange-100 text-sm font-semibold whitespace-nowrap transition-colors"
          : "p-1.5 text-gray-400 hover:text-orange-600 transition-colors rounded-lg hover:bg-orange-50"
      }
      title="ออกใบ Job ให้เครื่องนี้"
    >
      <svg className={size === "card" ? "w-5 h-5" : "w-4 h-4"} fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"></path></svg>
      {size === "card" && "ใบ Job"}
    </Link>
  );
  const editButton = (eq: CustomerEquipment, size: "row" | "card") => (
    <button
      onClick={(e) => { e.stopPropagation(); setEditing({ ...eq, productId: eq.productId || "_custom" }); setSubmitAttempted(false); setIsModalOpen(true); }}
      className={`${size === "card" ? "p-2.5" : "p-1.5"} text-gray-400 hover:text-orange-600 transition-colors rounded-lg hover:bg-orange-50`}
      title="แก้ไขอุปกรณ์"
      aria-label="แก้ไขอุปกรณ์"
    >
      <svg className={size === "card" ? "w-5 h-5" : "w-4 h-4"} fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z"></path></svg>
    </button>
  );
  const deleteButton = (eq: CustomerEquipment, size: "row" | "card") => (
    <button
      onClick={(e) => { e.stopPropagation(); setDeleteConfirm(eq); }}
      className={`${size === "card" ? "p-2.5" : "p-1.5"} text-gray-400 hover:text-red-500 transition-all rounded-lg hover:bg-red-50${size === "card" ? "" : " opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100"}`}
      title="ลบอุปกรณ์"
      aria-label="ลบอุปกรณ์"
    >
      <svg className={size === "card" ? "w-5 h-5" : "w-4 h-4"} fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"></path></svg>
    </button>
  );

  // Both the table's empty cell and the cards' empty box.
  const emptyBox = (
    <EquipmentEmpty
      isFiltered={isFiltered}
      onClearFilters={() => { setSearchText(""); setFilterType("all"); setFilterSource("all"); }}
      onAdd={() => { setEditing({}); setSubmitAttempted(false); setIsModalOpen(true); }}
    />
  );
  const loadErrorBox = <EquipmentLoadError isLoading={isLoading} onRetry={() => fetchEquipments()} />;

  // ── Render ─────────────────────────────────────────────────────────────────

  return (
    <div ref={topRef} className="p-6 scroll-mt-4">
      {/* Header — the same look as the other tabs on /customers: one primary
          orange button, the rest plain white. */}
      <div className="flex flex-wrap justify-between items-center gap-3 mb-5">
        <div className="flex items-center gap-3">
          <div className="bg-orange-100 text-orange-600 p-2.5 rounded-xl">
            <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 3v2m6-2v2M9 19v2m6-2v2M5 9H3m2 6H3m18-6h-2m2 6h-2M7 19h10a2 2 0 002-2V7a2 2 0 00-2-2H7a2 2 0 00-2 2v10a2 2 0 002 2zM9 9h6v6H9V9z"></path></svg>
          </div>
          <h2 className="text-xl font-bold text-gray-800">อุปกรณ์ที่ขาย <span className="text-gray-400 text-base font-normal">({filtered.length})</span></h2>
        </div>
        {/* wrap: on a phone the three buttons go onto a second row — squeezed
            side by side each one broke its words onto three lines. */}
        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          <button
            type="button"
            onClick={exportToExcel}
            disabled={isExporting || !hasLoaded}
            className={SECONDARY_BUTTON}
          >
            {isExporting ? (
              <div className="w-5 h-5 border-2 border-gray-500 border-t-transparent rounded-full animate-spin"></div>
            ) : (
              <svg aria-hidden="true" className="w-5 h-5 text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"></path></svg>
            )}
            {isExporting ? "กำลังส่งออก..." : "ส่งออก Excel"}
          </button>
          <Link
            href="/crm/alerts"
            className="px-5 py-2.5 bg-white border border-gray-200 text-gray-700 font-medium rounded-xl hover:bg-gray-50 transition-all shadow-sm flex items-center gap-2 whitespace-nowrap"
          >
            🔔 แจ้งเตือน
          </Link>
          <button
            onClick={() => { setEditing({}); setSubmitAttempted(false); setIsModalOpen(true); }}
            className="px-5 py-2.5 bg-[var(--brand-orange)] hover:bg-[var(--brand-orange-hover)] text-[var(--brand-navy)] font-semibold rounded-xl transition-all shadow-sm hover:shadow-md flex items-center gap-2 whitespace-nowrap"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 4v16m8-8H4"></path></svg>
            เพิ่มอุปกรณ์
          </button>
        </div>
      </div>

      {/* Search and Filters */}
      <div className="mb-5 flex flex-col sm:flex-row gap-3">
        <SearchBox
          className="w-full sm:w-96 shrink-0"
          label="ค้นหาอุปกรณ์"
          placeholder="ค้นหาลูกค้า บริษัท สินค้า หรือ S/N..."
          value={searchText}
          onChange={setSearchText}
        />
        <div className="w-full sm:w-72 shrink-0 relative z-[5]">
          <SearchableDropdown
            options={WARRANTY_FILTER_OPTIONS}
            value={filterType}
            onChange={setFilterType}
            searchable={false}
            buttonClassName="h-full min-h-[46px] border-gray-200 bg-white"
          />
        </div>
        <div className="w-full sm:w-72 shrink-0 relative z-[5]">
          <SearchableDropdown
            options={OWNERSHIP_FILTER_OPTIONS}
            value={filterSource}
            onChange={setFilterSource}
            searchable={false}
            buttonClassName="h-full min-h-[46px] border-gray-200 bg-white"
          />
        </div>
      </div>

      {/* The count the ownership filter exists to produce ("how many machines
          do we look after that we didn't sell?") — shown against the total so
          a narrow result never reads as missing data. */}
      {hasLoaded && isFiltered && (
        <div className="-mt-3 mb-5 text-sm text-gray-500">
          พบ <strong className="text-gray-700">{filtered.length}</strong> รายการที่ตรงกับตัวกรอง จากทั้งหมด {equipments.length} รายการ
          {filterSource !== "all" && (
            <span className="text-gray-400"> · ที่มา: {ownershipLabel(filterSource as CustomerEquipment["ownershipSource"])}</span>
          )}
        </div>
      )}

      {!wide && (
        <>
          {hasLoaded && filtered.length > 0 && (
            <CardSortSelect
              id="equipment-sort"
              options={sortOptions(EQUIPMENT_SORTS, sort, describeEquipmentSort)}
              value={sortValue(sort)}
              onChange={chooseSort}
            />
          )}
          {loadFailed && !hasLoaded ? (
            <div className="py-14 text-center">{loadErrorBox}</div>
          ) : !hasLoaded ? (
            <CardSkeleton />
          ) : filtered.length === 0 ? (
            <div className="py-16 text-center">{emptyBox}</div>
          ) : (
            <CardList label="รายการอุปกรณ์ที่ขาย">
              {paginatedEquipments.map((eq) => {
                const left = warrantyLeftText(warrantyDaysLeft(eq.warrantyEndDate));
                return (
                  <ListCard
                    key={eq.id}
                    label={`ดูข้อมูล ${displayText(eq.productName) || eq.productId} ${eq.serialNumber || ""}`.trim()}
                    onOpen={() => setViewingEquipment(eq)}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-2">
                        <ProductThumb url={eq.productImage} className="w-10 h-10 rounded object-cover border border-gray-100 bg-gray-50 shrink-0" />
                        <p className="font-bold text-gray-900 break-words">{displayText(eq.productName) || eq.productId}</p>
                      </div>
                      {statusBadge(eq)}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm text-gray-500">
                        S/N <span className="font-mono text-gray-700 break-all">{eq.serialNumber || "—"}</span>
                      </p>
                      <p className="font-medium text-gray-700 break-words">{eq.customerName || "—"}</p>
                      {eq.companyName && <p className="text-sm text-gray-500 break-words">{eq.companyName}</p>}
                    </div>
                    <div>{ownershipBadge(eq)}</div>
                    <div className="text-sm text-gray-600">
                      <p>ประกัน {eq.warrantyType || "—"}</p>
                      <p>
                        หมดประกัน{" "}
                        {eq.warrantyEndDate ? (
                          <span className="tabular-nums text-gray-700">{formatDisplayDate(eq.warrantyEndDate)}</span>
                        ) : (
                          <span className="text-gray-300">—</span>
                        )}
                      </p>
                      {/* "Expired" is said once, by the badge on top: no second
                          "หมดแล้ว" under the date. Today and days left stay. */}
                      {eq.warrantyEndDate && left && left.tone !== "expired" && (
                        <p
                          data-testid="warranty-left"
                          className={`text-xs mt-0.5 ${left.tone === "soon" ? "text-amber-600 font-semibold" : "text-gray-400"}`}
                        >
                          {left.text}
                        </p>
                      )}
                      {!warrantyAlertOn(eq) && <AlertOffChip />}
                    </div>
                    <CardFooter
                      actions={
                        <div className="flex items-center gap-1">
                          {editButton(eq, "card")}
                          {deleteButton(eq, "card")}
                        </div>
                      }
                    >
                      {jobLink(eq, "card")}
                    </CardFooter>
                  </ListCard>
                );
              })}
            </CardList>
          )}
        </>
      )}

      {/* The table, from 1,024 px up (below it, the cards above). `relative`
          is not decoration: the จัดการ header holds an `sr-only` span, which
          is position: absolute. With no positioned ancestor inside this scroll
          box its containing block is OUTSIDE it — the span sat where that
          column is in the unscrolled table and widened a 390 px phone's page
          to 772 px. */}
      {wide && (
      <div className="relative overflow-x-auto">
        <table className="w-full text-left">
          <thead>
            <tr className="bg-gray-50 text-gray-600 uppercase tracking-wider">
              <SortableTh className={`${TH} rounded-l-xl`} dir={dirOf("customer")} onSort={() => sortBy("customer")}>ลูกค้า / บริษัท</SortableTh>
              <SortableTh className={TH} dir={dirOf("product")} onSort={() => sortBy("product")}>สินค้า</SortableTh>
              <SortableTh className={TH} dir={dirOf("serial")} onSort={() => sortBy("serial")}>S/N</SortableTh>
              <th className={TH}>ที่มาของเครื่อง</th>
              <th className={TH}>ประกัน</th>
              <SortableTh className={TH} dir={dirOf("warrantyEnd")} onSort={() => sortBy("warrantyEnd")}>หมดประกัน</SortableTh>
              <th className="px-4 py-3 text-xs font-semibold">สถานะ</th>
              <th className="px-4 py-3 text-xs font-semibold rounded-r-xl"><span className="sr-only">จัดการ</span></th>
            </tr>
          </thead>
          <tbody>
            {loadFailed && !hasLoaded ? (
              <tr>
                <td colSpan={8} className="py-14 text-center">
                  {loadErrorBox}
                </td>
              </tr>
            ) : !hasLoaded ? (
              Array.from({ length: 5 }).map((_, i) => (
                <tr key={i} className="border-b border-gray-50 animate-pulse">
                  <td className="px-4 py-3"><div className="h-4 bg-gray-200 rounded w-36"></div><div className="h-3 bg-gray-100 rounded w-24 mt-1"></div></td>
                  <td className="px-4 py-3"><div className="h-4 bg-gray-200 rounded w-40"></div></td>
                  <td className="px-4 py-3"><div className="h-4 bg-gray-200 rounded w-20"></div></td>
                  <td className="px-4 py-3"><div className="h-4 bg-gray-200 rounded w-24"></div></td>
                  <td className="px-4 py-3"><div className="h-4 bg-gray-200 rounded w-16"></div></td>
                  <td className="px-4 py-3"><div className="h-4 bg-gray-200 rounded w-24"></div></td>
                  <td className="px-4 py-3"><div className="h-4 bg-gray-200 rounded w-16"></div></td>
                  <td className="px-4 py-3"><div className="h-4 bg-gray-200 rounded w-8"></div></td>
                </tr>
              ))
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={8} className="py-16 text-center">
                  {emptyBox}
                </td>
              </tr>
            ) : (
              paginatedEquipments.map((eq) => {
                const left = warrantyLeftText(warrantyDaysLeft(eq.warrantyEndDate));
                return (
                  <tr
                    key={eq.id}
                    tabIndex={0}
                    aria-label={`ดูข้อมูล ${displayText(eq.productName) || eq.productId} ${eq.serialNumber || ""}`.trim()}
                    className="group border-b border-gray-50 cursor-pointer hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-orange-300 transition-colors"
                    onClick={() => setViewingEquipment(eq)}
                    onKeyDown={(e) => {
                      // Enter / Space on the focused row opens it; a key on a
                      // button inside the row is that button's.
                      if (e.target !== e.currentTarget) return;
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setViewingEquipment(eq);
                      }
                    }}
                  >
                    <td className="px-4 py-3">
                      <div className="font-semibold text-gray-800">{eq.customerName || "—"}</div>
                      <div className="text-xs text-gray-400">{eq.companyName || ""}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <ProductThumb url={eq.productImage} className="w-8 h-8 rounded object-cover border border-gray-100 bg-gray-50 shrink-0" />
                        <span className="text-sm text-gray-700">{displayText(eq.productName) || eq.productId}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-sm text-gray-600 font-mono">{eq.serialNumber || "—"}</td>
                    <td className="px-4 py-3">{ownershipBadge(eq)}</td>
                    <td className="px-4 py-3 text-sm text-gray-600">{eq.warrantyType || "—"}</td>
                    <td className="px-4 py-3">
                      {eq.warrantyEndDate ? (
                        <div>
                          <div className="text-sm text-gray-700 whitespace-nowrap tabular-nums">{formatDisplayDate(eq.warrantyEndDate)}</div>
                          {/* "Expired" is said once, by the สถานะ badge: no second
                              "หมดแล้ว" under the date. Today and days left stay. */}
                          {left && left.tone !== "expired" && (
                            <div
                              data-testid="warranty-left"
                              className={`text-xs mt-0.5 ${left.tone === "soon" ? "text-amber-600 font-semibold" : "text-gray-400"}`}
                            >
                              {left.text}
                            </div>
                          )}
                        </div>
                      ) : <span className="text-gray-300">—</span>}
                      {!warrantyAlertOn(eq) && <AlertOffChip />}
                    </td>
                    <td className="px-4 py-3">{statusBadge(eq)}</td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1">
                        {jobLink(eq, "row")}
                        {editButton(eq, "row")}
                        {deleteButton(eq, "row")}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      )}
      {hasLoaded && (
        <Pagination
          page={safePage}
          totalPages={totalPages}
          totalItems={filtered.length}
          perPage={itemsPerPage}
          onPageChange={goToPage}
          testId="equipment-pagination"
        />
      )}

      {/* ── Extracted Modals ──────────────────────────────────────────── */}
      {isModalOpen && (
        <EquipmentEditModal
          initialData={editing || {}}
          onClose={() => setIsModalOpen(false)}
          onSaveSuccess={() => {
            setIsModalOpen(false);
            fetchEquipments();
            showToast("บันทึกข้อมูลสำเร็จ", "success");
          }}
          customers={customers}
          companies={companies}
          products={products}
        />
      )}

      {viewingEquipment && (
        <EquipmentDetailsModal
          equipment={viewingEquipment}
          onClose={() => {
            setViewingEquipment(null);
            fetchEquipments();
          }}
          onEditEquipment={(eq) => {
            setViewingEquipment(null);
            setEditing(eq);
            setIsModalOpen(true);
          }}
        />
      )}

      {/* Delete Equipment Confirmation Modal — the row trash button only sets
          deleteConfirm; the actual DELETE only happens if this is confirmed
          (this dialog was lost in an earlier refactor, see
          openspec/changes/fix-crm-data-integrity). */}
      {deleteConfirm && (
        // z-100: over the admin bell (z-90), which floated on top of it.
        <div className="fixed inset-0 z-100 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-gray-900/40 backdrop-blur-sm" onClick={() => { if (!isSaving && !isSendingDeleteOtp) closeDeleteDialog(); }}></div>
          <div className="relative bg-white rounded-3xl shadow-2xl max-w-sm w-full p-6 text-center transform transition-all scale-100 opacity-100">
            <div className="w-16 h-16 bg-red-100 text-red-500 rounded-full flex items-center justify-center mx-auto mb-4">
              <svg className="w-8 h-8" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"></path></svg>
            </div>
            <h3 className="text-xl font-bold text-gray-900 mb-2">ยืนยันการลบอุปกรณ์</h3>
            <p className="text-gray-500 mb-6">
              คุณแน่ใจหรือไม่ที่จะลบอุปกรณ์ <strong>{displayText(deleteConfirm.productName) || deleteConfirm.productId}</strong>
              {deleteConfirm.serialNumber ? <> (S/N: <strong>{deleteConfirm.serialNumber}</strong>)</> : null}?
              ประวัตินัดหมาย/บันทึกผลงานของอุปกรณ์นี้จะถูกลบไปด้วย และไม่สามารถกู้คืนได้
            </p>

            {deleteNeedsOtp && (
              <div className="mb-6 text-left">
                <p className="text-sm text-red-600 font-semibold mb-3 text-center">
                  ⚠️ อุปกรณ์นี้มีประวัตินัดหมายที่เสร็จสิ้นแล้ว การลบจึงต้องยืนยันด้วยรหัส OTP 6 หลักที่ส่งไปยังอีเมลผู้ดูแลระบบ
                </p>
                <button
                  type="button"
                  onClick={handleSendDeleteOtp}
                  disabled={isSendingDeleteOtp || deleteOtpCooldown.secondsLeft > 0 || deleteOtpWait.secondsLeft > 0}
                  className="w-full mb-3 px-4 py-2.5 bg-orange-100 text-orange-700 font-semibold rounded-xl tabular-nums hover:bg-orange-200 transition disabled:opacity-50"
                >
                  {isSendingDeleteOtp
                    ? "กำลังส่งรหัส OTP..."
                    : deleteOtpWait.secondsLeft
                      ? `ส่งรหัสได้ในอีก ${waitText(deleteOtpWait.secondsLeft)}`
                      : deleteOtpCooldown.secondsLeft
                      ? `ส่งอีกครั้ง (${deleteOtpCooldown.secondsLeft}s)`
                      : deleteOtpEmail
                        ? "📩 ส่งรหัสอีกครั้ง"
                        : "📩 ส่งรหัส OTP"}
                </button>
                <OtpWaitLine wait={deleteOtpWait} className="mb-3 text-center text-sm text-red-600" />
                {deleteOtpEmail && (
                  <p className="text-xs text-emerald-600 mb-3 text-center">✅ ส่งรหัส 6 หลักไปที่ {deleteOtpEmail} แล้ว</p>
                )}
                <input
                  type="text"
                  inputMode="numeric"
                  value={deleteOtpCode}
                  onChange={(e) => setDeleteOtpCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  placeholder="กรอกรหัส OTP 6 หลัก"
                  className="w-full px-4 py-2.5 text-center tracking-widest border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-orange-500"
                />
              </div>
            )}

            <div className="flex gap-3 justify-center">
              <button onClick={closeDeleteDialog} disabled={isSaving || isSendingDeleteOtp} className="px-5 py-2.5 bg-gray-100 hover:bg-gray-200 text-gray-800 font-semibold rounded-xl transition-colors flex-1 disabled:opacity-50">ยกเลิก</button>
              <button
                onClick={executeDelete}
                disabled={isSaving || (deleteNeedsOtp && deleteOtpCode.length !== 6)}
                className="px-5 py-2.5 bg-red-500 hover:bg-red-600 text-white font-semibold rounded-xl transition-colors shadow-sm hover:shadow-md flex-1 disabled:opacity-50"
              >
                {isSaving ? "กำลังลบ..." : deleteNeedsOtp ? "ยืนยันและลบ" : "ลบข้อมูล"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ── Helper component ─────────────────────────────────────────────────────────

function Info({ label, value }: { label: string; value?: string | null }) {
  return (
    <div>
      <div className="text-xs font-semibold text-gray-400 uppercase tracking-wider">{label}</div>
      <div className="text-sm text-gray-800 mt-0.5">{value || "—"}</div>
    </div>
  );
}
