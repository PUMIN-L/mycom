"use client";
import React, { useState, useEffect, useCallback, useMemo, useRef, useSyncExternalStore, Suspense } from "react";
import AdminHomeButton from "../components/AdminHomeButton";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import DatePicker from "../components/DatePicker";
import { toLocalDateString } from "../lib/dateFormat";
import { downloadExcel } from "../lib/xlsxExport";
import { errorMessageOf } from "../lib/apiErrorMessage";
import Spinner from "../components/Spinner";
import Toast, { useToastMessage } from "../components/Toast";
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, ReferenceLine,
  Legend,
} from "recharts";
import CategoryShareChart from "./CategoryShareChart";
import DashboardMoreMenu from "./DashboardMoreMenu";
import Sparkline from "./Sparkline";
import { dashboardSearch, readDashboardAddress, type DashTab } from "./dashboardAddress";
import { MONEY_IN_COLOR, COST_COLOR, EXPENSE_COLOR, CURRENT_MARK_COLOR } from "./chartColours";
import { SeriesSwatch, TooltipRow, legendLabel } from "./chartLegend";
import SearchableDropdown from "../components/SearchableDropdown";
import type { SearchableDropdownOption } from "../components/SearchableDropdown";
import FormattedNumberInput from "../components/FormattedNumberInput";
import ConfirmDialog from "../components/ConfirmDialog";
import type { SalesRecord, CustomerEquipment, SaleAccountingDoc } from "../lib/types";
import SaleAccountingLockNotice from "../components/SaleAccountingLockNotice";
import QuotationPickerSection from "../components/QuotationPickerSection";
import type { QuotationSelection } from "../components/QuotationPickerSection";
import QuotationLineItemsEditor from "../components/QuotationLineItemsEditor";
import type { LineEditorReport } from "../components/QuotationLineItemsEditor";
import {
  buildLineDrafts,
  buildSalePayload,
  collectSerials,
  findDuplicateSerialsInForm,
  findMissingCosts,
  findOverQuotedLines,
  normalizeSerial,
  summarizeBillLevelCosts,
  validateLineDrafts,
} from "../lib/quotationToSale";
import type { SaleLineDraft } from "../lib/quotationToSale";
import ViewRecordModal from "./ViewRecordModal";
import SalesTable from "./SalesTable";
import SaleFormShell from "./SaleFormShell";
import { isAccountingEnabled } from "../lib/accounting/flags";
import BacklogSection from "./BacklogSection";
import { useBacklog } from "./useBacklog";
import ManualSalesCleanup from "./ManualSalesCleanup";
import OrdersChartSection from "./OrdersChartSection";
import { saleFormProblems, saleFormSnapshot, storedQty } from "./saleFormHelpers";
import { filterSalesRecords, salesExportFileName, type SalesFocus } from "./salesFilters";
import type { RecordScope } from "./SalesTable";
import {
  type DashboardData, type TopItem, type SalespersonStat, type ChartPeriod,
  type CostItemLocal, type Product, type Customer, type Company, type Salesperson,
  type LoadedEquipment, type SalesFormData,
  isMixedModelBill,
  COST_TYPE_LABELS, COST_TYPE_OPTIONS,
  fmt, fmtDec, MONTHS_TH,
  pctChange, pointChange, stripHtml, safeImageUrl, emptyForm,
  type Change,
} from "./types";
import { displayText } from "../lib/stripHtml";
import { bangkokParts } from "../lib/dateFormat";
import {
  buddhistYear,
  comparePeriods,
  currentPeriodName,
  currentPeriodValue,
  earliestPeriodValue,
  PERIOD_YEARS_BACK,
  periodDateRange,
  periodLabel,
  previousPeriodPhrase,
  sameLastYearPhrase,
  shiftPeriod,
  type PeriodType,
} from "../lib/dashboardPeriod";

// emptyForm imported from ./types

/** Deadline for the advisory duplicate-serial lookup. It only feeds a warning,
 * so waiting on it forever would turn an optional check into the one thing that
 * can stop a save — the exact failure mode this phase forbids. */
const SERIAL_CHECK_TIMEOUT_MS = 8000;

// The charts' colours live in ./chartColours: money in (ยอดขาย in the top
// chart, `revenue`; รายรับ in the bottom one, `received`) is ONE orange in both;
// ต้นทุนสินค้า and รายจ่าย are two violets of different depth, because they mean
// different things (§8b of ARCHITECTURE.md, and the note under the charts). The
// words of a chart are never painted in those colours — see ./chartLegend.

/** Today's calendar year and month — Bangkok's, as the server reads "now". */
const bangkokNow = () => bangkokParts(new Date());

/**
 * The browser's address, as the page reads it ONCE on arrival (round 2, step 3).
 * Nothing subscribes — the address is not read again, the page only WRITES it —
 * and the server (which prerenders the page, and the first render of a hydration)
 * has none: null, so what it renders is the page's default and the real address is
 * applied right after. That is why this is not a `useState` initializer: its first
 * client render would differ from the server's HTML.
 *
 * It is null on any other path too. After a client navigation (a next/link from
 * another page) the page's FIRST render runs before Next has written the new URL —
 * the router calls pushState/replaceState in an insertion effect, i.e. during
 * commit — so `window.location` is still the OLD page's address then, and reading
 * it would lock the page onto the wrong one. While it is null the page waits; the
 * check React adds after mounting a store (it runs after the insertion effects) sees
 * the new address and re-renders at once, and the first request is still the right one.
 */
const subscribeToNothing = () => () => {};
const browserSearch = (): string | null => {
  const { pathname, search } = window.location;
  return pathname === "/dashboard" || pathname.startsWith("/dashboard/") ? search : null;
};
const noAddressOnServer = (): string | null => null;

/** The three parts of the page, in the order of its tabs. */
const DASH_TABS: ReadonlyArray<{ key: DashTab; label: string }> = [
  { key: "overview", label: "ภาพรวม" },
  { key: "ranking", label: "อันดับ" },
  { key: "records", label: "รายการขาย" },
];
const tabIdOf = (tab: DashTab) => `dash-tab-${tab}`;
const panelIdOf = (tab: DashTab) => `dash-panel-${tab}`;

/** The space left between the pinned period bar and whatever is scrolled up to it (px). */
const BAR_GAP = 8;

/** One small overview card: what it is (and, when it is a ratio, what it is worked out from), its figure, and how that moved. Not clickable. */
function OverviewCard({ label, value, change, versus, hint }: { label: string; value: string; change: Change; versus: string; hint?: string }) {
  return (
    <div className="rounded-2xl p-4 shadow-sm border border-gray-100 bg-white flex flex-col justify-between">
      <div>
        <div className="text-[13px] font-semibold text-gray-500 mb-1">{label}</div>
        {hint && <div className="text-xs text-gray-500 mb-1">{hint}</div>}
        <div className="text-xl font-black tracking-tight text-gray-900 tabular-nums">{value}</div>
      </div>
      {change.label !== "—" && (
        <div className="text-xs mt-2">
          <span className={`font-bold ${change.color}`}>{change.label}</span>{" "}
          <span className="text-gray-400">{versus}</span>
        </div>
      )}
    </div>
  );
}

/**
 * One big overview card: the whole card is a button that leads to where the
 * figure lives, and a short gray line at its foot says where. `value` and `sub`
 * are nodes so the backlog card can show a skeleton or a failure in their place.
 * `lastYear` is a second change line, against the same period one year earlier
 * (month and quarter only), and `trend` the six-month line above the foot. The
 * figure and the change lines stay at the top; the trend and the foot are ONE block
 * pushed to the bottom (`mt-auto`) rather than the card's spare height being spread
 * between every child (`justify-between`) — that would put a card's line higher
 * just because it has fewer change lines, so the lines of a row of cards line up.
 */
function BigCard({ id, label, value, sub, change, versus, lastYear, trend, foot, onClick }: {
  id: string;
  label: string;
  value: React.ReactNode;
  sub?: React.ReactNode;
  change?: Change;
  versus?: string;
  lastYear?: { change: Change; versus: string };
  trend?: React.ReactNode;
  foot: string;
  onClick: () => void;
}) {
  const showChange = !!change && change.label !== "—";
  const showLastYear = !!lastYear && lastYear.change.label !== "—";
  return (
    <button
      type="button"
      data-big-card={id}
      onClick={onClick}
      className="group w-full min-w-0 text-left rounded-2xl p-4 sm:p-5 shadow-sm border border-gray-100 bg-white flex flex-col transition-colors hover:border-orange-200 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400"
    >
      <span className="block">
        <span className="block text-[13px] font-semibold text-gray-500 mb-1">{label}</span>
        <span className="block text-xl sm:text-3xl font-black tracking-tight text-gray-900 tabular-nums">{value}</span>
        {sub && <span className="block text-xs text-gray-500 mt-1">{sub}</span>}
      </span>
      {showChange && (
        <span data-change="previous" className="block text-xs mt-2">
          <span className={`font-bold ${change.color}`}>{change.label}</span>{" "}
          <span className="text-gray-400">{versus}</span>
        </span>
      )}
      {showLastYear && (
        <span data-change="last-year" className={`block text-xs ${showChange ? "mt-1" : "mt-2"}`}>
          <span className={`font-bold ${lastYear.change.color}`}>{lastYear.change.label}</span>{" "}
          <span className="text-gray-400">{lastYear.versus}</span>
        </span>
      )}
      <span className="block mt-auto pt-3">
        {trend && <span className="block mb-3">{trend}</span>}
        <span className="block text-xs text-gray-400 group-hover:text-[var(--brand-orange-text)]">{foot}</span>
      </span>
    </button>
  );
}

/** What the money chart's tooltips are handed; `payload[0].payload` is the period's row. */
interface MoneyTooltipProps {
  active?: boolean;
  payload?: ReadonlyArray<{ payload?: Partial<ChartPeriod> }>;
  label?: string | number;
}

/** The tooltip of the ยอดขาย & ต้นทุน view. */
function SalesTooltip({ active, payload, label }: MoneyTooltipProps) {
  if (!active || !payload?.length) return null;
  const d = payload[0]?.payload;
  return (
    <div className="bg-white rounded-[16px] border border-gray-100 p-4 shadow-[0_4px_20px_-4px_rgba(0,0,0,0.1)] text-sm">
      <div className="font-semibold text-gray-900 mb-2">{label}</div>
      <TooltipRow color={MONEY_IN_COLOR}>ยอดขาย: ฿{fmtDec(d?.revenue || 0)}</TooltipRow>
      <TooltipRow color={COST_COLOR}>ต้นทุนสินค้า: ฿{fmtDec(d?.cost || 0)}</TooltipRow>
    </div>
  );
}

/** The tooltip of the รายรับ & รายจ่าย view. */
function CashTooltip({ active, payload, label }: MoneyTooltipProps) {
  if (!active || !payload?.length) return null;
  const d = payload[0]?.payload;
  return (
    <div className="bg-white rounded-[16px] border border-gray-100 p-4 shadow-[0_4px_20px_-4px_rgba(0,0,0,0.1)] text-sm">
      <div className="font-semibold text-gray-900 mb-2">{label}</div>
      <TooltipRow color={MONEY_IN_COLOR}>รายรับ: ฿{fmtDec(d?.received || 0)}</TooltipRow>
      <TooltipRow color={EXPENSE_COLOR}>รายจ่าย: ฿{fmtDec(d?.expense || 0)}</TooltipRow>
    </div>
  );
}

/** An x-axis label of the sales charts; today's is bold, with a marker under it. */
function PeriodTick({ x, y, payload, current }: {
  x?: number; y?: number; payload?: { value: string }; current: { name: string; marker: string } | null;
}) {
  const isCurrent = current !== null && payload?.value === current.name;
  return (
    <g transform={`translate(${x ?? 0},${y ?? 0})`}>
      <text dy={12} textAnchor="middle" fontSize={12} fill={isCurrent ? "#111827" : "#6b7280"} fontWeight={isCurrent ? 700 : 400}>
        {payload?.value}
      </text>
      {isCurrent && (
        <text dy={26} textAnchor="middle" fontSize={10} fill={CURRENT_MARK_COLOR}>{current.marker}</text>
      )}
    </g>
  );
}

/** A section whose figures did not load — never "ยังไม่มีข้อมูล" (the error box above says why). */
function LoadFailed({ tall = false }: { tall?: boolean }) {
  return <div className={`${tall ? "h-64 flex items-center justify-center" : "py-8 text-center"} text-sm text-red-600`}>โหลดไม่สำเร็จ</div>;
}

// ── Main Component ───────────────────────────────────────────────────────────

export default function DashboardPage() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  // Why the figures did not load — said on the page until a retry lands, so
  // a failure never reads as a period with no sales (item 3).
  const [loadError, setLoadError] = useState<string | null>(null);
  const [periodType, setPeriodType] = useState<PeriodType>("year");
  const [periodValue, setPeriodValue] = useState<string>(() => currentPeriodValue("year", bangkokNow()));
  const [chartMode, setChartMode] = useState<"monthly" | "quarterly">("monthly");
  // The money chart shows one of two views at a time: ยอดขาย & ต้นทุน (the
  // invoices issued, and what they cost) or รายรับ & รายจ่าย (the money that came
  // in, and what went out). The permanent note under it explains both.
  const [moneyView, setMoneyView] = useState<"sales" | "cash">("sales");
  // The page's three tabs. All three panels stay mounted (the inactive ones are
  // `hidden`), so the sales table keeps its search, page and open rows, and the
  // charts measure themselves again when shown.
  const [activeTab, setActiveTab] = useState<DashTab>("overview");
  // The address (round 2, step 3): `?period=&value=&tab=` name the period and the
  // tab the page opens on, so a reload (or a link sent to someone) comes back to the
  // same view. It is read ONCE, the first time the browser's address is there
  // (null while prerendering / hydrating, and while it is still another page's —
  // see browserSearch) and applied while rendering — React re-renders at once,
  // before anything is on screen — so the first request is already for the
  // address's period: `addressRead` holds the fetch back until then.
  // Anything wrong in it is ignored (readDashboardAddress): the default stays.
  const addressSearch = useSyncExternalStore(subscribeToNothing, browserSearch, noAddressOnServer);
  const [addressRead, setAddressRead] = useState(false);
  if (!addressRead && addressSearch !== null) {
    setAddressRead(true);
    const address = readDashboardAddress(addressSearch, bangkokNow());
    if (address.periodType && address.periodValue) {
      setPeriodType(address.periodType);
      setPeriodValue(address.periodValue);
    }
    if (address.tab) setActiveTab(address.tab);
  }
  // The backlog is read here, once, for the big card AND the section below it.
  const accountingOn = isAccountingEnabled();
  const backlog = useBacklog(accountingOn);
  const showBacklogCard = accountingOn && backlog.state.status !== "hidden";
  // What is pinned under the top of the screen while the page scrolls: from sm up
  // the whole period bar; on a phone only its strip (the bar has no box there).
  const barRef = useRef<HTMLDivElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const panelsRef = useRef<HTMLDivElement>(null);
  // A scroll asked for by a click, done once the render that follows it is on
  // screen — the panel it leads to is un-hidden by then, so what is measured is
  // where the page now is. A fresh object each time, so asking twice scrolls twice.
  const [scrollJob, setScrollJob] = useState<{ target: string } | null>(null);

  // Sales record form
  const [showForm, setShowForm] = useState(false);
  const [salesRecords, setSalesRecords] = useState<SalesRecord[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [salespeople, setSalespeople] = useState<Salesperson[]>([]);
  const [form, setForm] = useState(emptyForm);
  const [isSaving, setIsSaving] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  /**
   * How many line items ONE record has, tagged with the id it was counted for.
   * The flat fields below describe ONE product, so a bill that holds several is
   * shown with them LOCKED: the server refuses such an edit outright
   * (`SaleScalarsNotAttributableError`, HTTP 400), and locking the boxes is
   * what stops the admin carefully typing a number that is about to be
   * rejected — while every other field on the form stays editable.
   *
   * The id is stored WITH the count so switching records (or leaving edit mode)
   * falls back to 0 by comparison instead of by a reset write, which would be a
   * synchronous setState inside an effect and an extra render for every open.
   */
  const [lineCountFor, setLineCountFor] = useState<{ id: string; count: number } | null>(null);
  /**
   * The invoice / credit note that made the sale being edited (`null` for a
   * hand-typed one, and for a new sale). Such a sale's amounts, date, customer,
   * salesperson, product and document numbers belong to the document — the
   * server refuses a change (409) — so those fields are locked on the form and
   * only the costs, note, delivery note, warranty and serials stay editable.
   */
  const [editingAccountingDoc, setEditingAccountingDoc] = useState<SaleAccountingDoc | null>(null);
  const [viewingRecord, setViewingRecord] = useState<SalesRecord | null>(null);
  const [recordSearch, setRecordSearch] = useState("");
  /** The table keeps to the period picked at the top ("period"), or shows every sale ("all"). */
  const [recordScope, setRecordScope] = useState<RecordScope>("period");
  /** A Top 10 row the table is narrowed to. */
  const [recordFocus, setRecordFocus] = useState<SalesFocus | null>(null);
  // The corner toast (top right, drawn by the shared Toast with placement="top"
  // at the foot of the page): an error stays 8 seconds, a success 3, and its ✕
  // closes it.
  const { toast, show: showToast, close: closeToast } = useToastMessage();
  const [costItems, setCostItems] = useState<CostItemLocal[]>([]);
  const [showCostCalc, setShowCostCalc] = useState(false);
  const [costLoading, setCostLoading] = useState(false);
  const [costSubmitError, setCostSubmitError] = useState(false);
  const [formErrors, setFormErrors] = useState<Record<string, boolean>>({});
  const [pendingEquipments, setPendingEquipments] = useState<CustomerEquipment[]>([]);

  // ── Quotation → sale (Phase 2) ────────────────────────────────────────────
  // All of this stays EMPTY unless the admin picks a quotation. With nothing
  // picked, `lines` is [] → `linesActive` is false → the form renders and posts
  // exactly the legacy single-product shape it always has.
  const [quotationId, setQuotationId] = useState("");
  const [lines, setLines] = useState<SaleLineDraft[]>([]);
  const [linesDirty, setLinesDirty] = useState(false);
  const [quotationWarrantyTerms, setQuotationWarrantyTerms] = useState("");
  const [lineReport, setLineReport] = useState<LineEditorReport | null>(null);
  const [submitAttempted, setSubmitAttempted] = useState(false);
  // Task 13.3 — a ticked line that this quotation already sold.
  const [soldLineConfirm, setSoldLineConfirm] = useState<{ index: number; line: SaleLineDraft } | null>(null);
  // Tasks 13.4/13.5 — duplicate serials. Holds the dialog text; the save
  // request is NOT sent until the admin confirms.
  const [serialConfirm, setSerialConfirm] = useState<string | null>(null);
  const [checkingSerials, setCheckingSerials] = useState(false);

  /** The picker (and with it the line editor) belongs to the CREATE flow only:
   * `PUT /api/admin/sales/[id]` is the legacy single-product update route and
   * cannot take `items[]`, so an existing record keeps the plain text input and
   * behaves exactly as it does today. */
  const quotationEnabled = !editingId;
  const quotationPicked = quotationEnabled && !!quotationId;
  /** True only when a picked quotation actually produced product lines. */
  const linesActive = quotationEnabled && lines.length > 0;

  // Keyed on `editingId` alone, so EVERY way into edit mode counts the lines —
  // the form has a dozen of them. A failed or slow lookup deliberately leaves
  // the fields editable: this is a hint, and the PUT is the authority.
  useEffect(() => {
    if (!editingId) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/admin/sales/${encodeURIComponent(editingId)}/items`);
        if (!res.ok) return;
        const body = await res.json();
        if (!cancelled) {
          setLineCountFor({
            id: editingId,
            count: Array.isArray(body?.items) ? body.items.length : 0,
          });
        }
      } catch {
        /* leave it editable; the PUT still refuses an edit it cannot express */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [editingId]);
  /** 0 unless the count on hand belongs to the record currently being edited. */
  const editingLineCount =
    lineCountFor && editingId && lineCountFor.id === editingId ? lineCountFor.count : 0;
  /** This bill has several products, so the one-product fields cannot describe it. */
  const multiLineBill = editingLineCount > 1;
  /** The document that made the sale being edited — null on a new sale. */
  const accountingLock = editingId ? editingAccountingDoc : null;
  /** The money / product boxes are read-only: a multi-line bill, or a sale a document made. */
  const lockMoneyFields = multiLineBill || accountingLock !== null;

  const resetQuotationState = useCallback(() => {
    setQuotationId("");
    setLines([]);
    setLinesDirty(false);
    setQuotationWarrantyTerms("");
    setLineReport(null);
    setSubmitAttempted(false);
    setSoldLineConfirm(null);
    setSerialConfirm(null);
  }, []);

  /** How tall the pinned part of the period bar is right now. */
  const pinnedBarHeight = useCallback(() => {
    const bar = barRef.current;
    if (!bar) return 0;
    // On a phone the bar is `display: contents` (no box): only its strip is pinned.
    const pinned = window.getComputedStyle(bar).display === "contents" ? stripRef.current : bar;
    return pinned ? pinned.getBoundingClientRect().height : 0;
  }, []);
  /** The one way the page scrolls to something: its top lands just under the pinned bar. */
  const scrollUnderBar = useCallback((el: Element, behavior: ScrollBehavior) => {
    const top = window.scrollY + el.getBoundingClientRect().top - pinnedBarHeight() - BAR_GAP;
    window.scrollTo({ top: Math.max(0, top), behavior });
  }, [pinnedBarHeight]);
  useEffect(() => {
    if (!scrollJob) return;
    if (scrollJob.target === "panels") {
      // A tab was picked: only when the page is scrolled past the top of the panels
      // (or under the bar), bring their top back just under it.
      const panels = panelsRef.current;
      if (panels && panels.getBoundingClientRect().top < pinnedBarHeight() + BAR_GAP) scrollUnderBar(panels, "instant");
      return;
    }
    const el = document.getElementById(scrollJob.target);
    if (el) scrollUnderBar(el, "smooth");
  }, [scrollJob, pinnedBarHeight, scrollUnderBar]);

  const selectTab = (tab: DashTab) => {
    setActiveTab(tab);
    setScrollJob({ target: "panels" });
  };
  /** Every way to the sales table picks รายการขาย first, then scrolls to the table. */
  const goToRecords = () => {
    setActiveTab("records");
    setScrollJob({ target: "sales-records-section" });
  };
  /** The เงินเข้าจริง card: the chart, on the view that plots it. */
  const showCashChart = () => {
    setMoneyView("cash");
    setScrollJob({ target: "money-chart" });
  };
  /** A card says "ดูรายการขาย": the table, back to the period's whole list. */
  const showPeriodRecords = () => {
    setRecordScope("period");
    setRecordFocus(null);
    setRecordSearch("");
    goToRecords();
  };
  const onTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, tab: DashTab) => {
    const at = DASH_TABS.findIndex((t) => t.key === tab);
    let next = -1;
    if (e.key === "ArrowRight") next = (at + 1) % DASH_TABS.length;
    else if (e.key === "ArrowLeft") next = (at - 1 + DASH_TABS.length) % DASH_TABS.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = DASH_TABS.length - 1;
    if (next < 0) return;
    e.preventDefault();
    selectTab(DASH_TABS[next].key);
    document.getElementById(tabIdOf(DASH_TABS[next].key))?.focus({ preventScroll: true });
  };

  // Fetch dashboard data. Only the LATEST request may land: stepping through
  // periods with ◀ ▶ fires several, and a slow one for an earlier period must
  // not overwrite the figures of the period now on screen.
  const dashboardRequestRef = useRef(0);
  const fetchDashboard = useCallback(async () => {
    const request = ++dashboardRequestRef.current;
    setLoading(true);
    try {
      const res = await fetch(
        `/api/admin/dashboard?periodType=${encodeURIComponent(periodType)}&periodValue=${encodeURIComponent(periodValue)}`
      );
      if (!res.ok) {
        const message = await errorMessageOf(res, "โหลดข้อมูล Dashboard ไม่สำเร็จ");
        if (request !== dashboardRequestRef.current) return;
        // No figures rather than the PREVIOUS period's under the new period's
        // name — the badge already shows the period that was asked for.
        setData(null);
        setLoadError(message);
      } else {
        const body = await res.json();
        if (request !== dashboardRequestRef.current) return;
        setData(body);
        setLoadError(null);
      }
    } catch {
      if (request !== dashboardRequestRef.current) return;
      setData(null);
      setLoadError("โหลดข้อมูล Dashboard ไม่สำเร็จ ตรวจสอบการเชื่อมต่อแล้วลองใหม่");
    }
    if (request === dashboardRequestRef.current) setLoading(false);
  }, [periodType, periodValue]);

  // Fetch lookups
  const fetchLookups = useCallback(async () => {
    try {
      const [pRes, cRes, coRes, spRes] = await Promise.all([
        fetch("/api/products"), fetch("/api/customers?fields=list"), fetch("/api/companies"), fetch("/api/salespeople"),
      ]);
      if (pRes.ok) { const d = await pRes.json(); setProducts(Array.isArray(d) ? d : d.products || []); }
      if (cRes.ok) setCustomers(await cRes.json());
      if (coRes.ok) setCompanies(await coRes.json());
      if (spRes.ok) setSalespeople(await spRes.json());
    } catch { /* ignore */ }
  }, []);

  // The sales list's own load: a failure is said in the table (with ลองใหม่),
  // never "ยังไม่มีรายการขาย" — and Export will not write an empty file from it.
  const [recordsLoad, setRecordsLoad] = useState<{ status: "loading" | "ok" } | { status: "error"; message: string }>({ status: "loading" });
  // How many sales there are in all — the list is cut at its limit (newest first).
  const [recordsTotal, setRecordsTotal] = useState(0);
  const fetchRecords = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/sales?t=" + Date.now());
      if (!res.ok) {
        setRecordsLoad({ status: "error", message: await errorMessageOf(res, "โหลดรายการขายไม่สำเร็จ") });
        return;
      }
      const list: unknown = await res.json();
      if (!Array.isArray(list)) {
        setRecordsLoad({ status: "error", message: "โหลดรายการขายไม่สำเร็จ" });
        return;
      }
      setSalesRecords(list as SalesRecord[]);
      const total = Number(res.headers?.get?.("X-Total-Count"));
      setRecordsTotal(Number.isFinite(total) ? total : list.length);
      setRecordsLoad({ status: "ok" });
    } catch {
      setRecordsLoad({ status: "error", message: "โหลดรายการขายไม่สำเร็จ ตรวจสอบการเชื่อมต่อแล้วลองใหม่" });
    }
  }, []);

  // Not before the address has been read: the first request is the address's period.
  useEffect(() => { if (addressRead) fetchDashboard(); }, [addressRead, fetchDashboard]);
  useEffect(() => { fetchLookups(); fetchRecords(); }, [fetchLookups, fetchRecords]);

  // Write the view into the address on every change of period type, period value or
  // tab — replaced, not pushed (Back still leaves the page, as on /customers) — and
  // nothing else of the address is touched (`?edit=` stays). The view on first look
  // is only remembered: a bare /dashboard stays bare, and an address that is right
  // (or wrong) is left as it is until the user changes something.
  const shownViewRef = useRef<string | null>(null);
  useEffect(() => {
    if (!addressRead) return;
    const view = `${periodType} ${periodValue} ${activeTab}`;
    if (shownViewRef.current === view) return;
    const firstLook = shownViewRef.current === null;
    shownViewRef.current = view;
    if (firstLook) return;
    const { pathname, search, hash } = window.location;
    window.history.replaceState(null, "", pathname + dashboardSearch(search, { periodType, periodValue, tab: activeTab }) + hash);
  }, [addressRead, periodType, periodValue, activeTab]);

  // ── Opening and closing the form ──────────────────────────────────────────
  // What the form held as it opened, so closing it can tell whether anything
  // was typed since (SaleFormShell asks before throwing that away).
  const [formOpenSnapshot, setFormOpenSnapshot] = useState("");
  const formDirty = useMemo(
    () => showForm && saleFormSnapshot({ form, costItems, quotationId, lines }) !== formOpenSnapshot,
    [showForm, form, costItems, quotationId, lines, formOpenSnapshot]
  );

  /** Opens the form on `initialForm` — a new sale when `id` is null. The red
   * marks of an earlier attempt are cleared: they used to come back on a
   * fresh, empty form. */
  const openSaleForm = (id: string | null, initialForm: SalesFormData, initialCosts: CostItemLocal[], accountingDoc: SaleAccountingDoc | null = null) => {
    resetQuotationState();
    setEditingId(id);
    setEditingAccountingDoc(accountingDoc);
    setForm(initialForm);
    setCostItems(initialCosts);
    setShowCostCalc(initialCosts.length > 0);
    setFormErrors({});
    setCostSubmitError(false);
    setFormOpenSnapshot(saleFormSnapshot({ form: initialForm, costItems: initialCosts, quotationId: "", lines: [] }));
    setShowForm(true);
  };

  const closeSaleForm = () => {
    setShowForm(false);
    setEditingId(null);
  };

  /** Esc over the form closes the page's own question first, if one is open. */
  const interceptFormEscape = () => {
    if (serialConfirm) {
      if (!isSaving) setSerialConfirm(null);
      return true;
    }
    if (soldLineConfirm) {
      setSoldLineConfirm(null);
      return true;
    }
    return false;
  };


  // Dropdown options
  const productOptions: SearchableDropdownOption[] = useMemo(() =>
    products.map((p) => ({ value: p.id, label: stripHtml(p.title_th), subLabel: stripHtml(p.title_en) })),
    [products]
  );
  const customerOptions: SearchableDropdownOption[] = useMemo(() =>
    customers.map((c) => ({ value: c.id, label: c.name, subLabel: c.companyName || "" })),
    [customers]
  );
  const companyOptions: SearchableDropdownOption[] = useMemo(() =>
    companies.map((c) => ({ value: c.id, label: c.name })),
    [companies]
  );
  const salespersonOptions: SearchableDropdownOption[] = useMemo(() =>
    salespeople.map((s) => ({ value: s.id, label: s.name })),
    [salespeople]
  );
  // Values stay Gregorian (what the API takes); the labels are พ.ศ., like the
  // rest of the system. Keyed on the current year, not built once: a page left
  // open over New Year would otherwise jump to the new year with ปีนี้ while
  // its pickers lacked it.
  const thisYear = bangkokNow().year;
  const yearOptions: SearchableDropdownOption[] = useMemo(() =>
    Array.from({ length: PERIOD_YEARS_BACK + 1 }, (_, i) => {
      const y = thisYear - i;
      return { value: String(y), label: `ปี ${buddhistYear(y)}` };
    }),
    [thisYear]
  );

  // ── Period stepping ────────────────────────────────────────────────────────
  // ◀ ▶ move one month / quarter / year; the "now" button jumps back. Never
  // past the current period (nothing is sold in the future) nor before the
  // oldest year the pickers offer.
  const nowParts = bangkokNow();
  const latestPeriod = currentPeriodValue(periodType, nowParts);
  const earliestPeriod = earliestPeriodValue(periodType, nowParts);
  const canStepBack = comparePeriods(periodType, periodValue, earliestPeriod, nowParts) > 0;
  const canStepForward = comparePeriods(periodType, periodValue, latestPeriod, nowParts) < 0;
  const isCurrentPeriod = comparePeriods(periodType, periodValue, latestPeriod, nowParts) === 0;
  const stepPeriod = (delta: number) => setPeriodValue((v) => shiftPeriod(periodType, v, delta, bangkokNow()));
  const shownPeriodLabel = periodLabel(periodType, periodValue, nowParts);

  // ── The sales table ────────────────────────────────────────────────────────
  // It keeps to the period on screen — the days the API counted the figures
  // above over — so a Top 10 row's "3 ดีล" is 3 bills in it. The same list is
  // what Export writes. Both memoized: a new array on every render would
  // reset the table's page and fold its open rows each time anything changed.
  const periodRange = useMemo(() => periodDateRange(periodType, periodValue, bangkokNow()), [periodType, periodValue]);
  // The table can be missing sales only for days older than the oldest one it
  // holds: a period after that (the current year, usually) is complete however
  // many sales there are — so say it is cut only when what is on screen could be.
  const cutOff = useMemo(() => {
    if (recordsTotal <= salesRecords.length) return null;
    const oldest = salesRecords.reduce((min, r) => (String(r.saleDate).slice(0, 10) < min ? String(r.saleDate).slice(0, 10) : min), "9999-99-99");
    const reaches = recordScope === "all" || periodRange.start <= oldest;
    return reaches ? { shown: salesRecords.length, total: recordsTotal } : null;
  }, [recordsTotal, salesRecords, recordScope, periodRange]);
  const visibleRecords = useMemo(
    () =>
      filterSalesRecords(salesRecords, {
        range: recordScope === "period" ? periodRange : null,
        focus: recordFocus,
        search: recordSearch,
      }),
    [salesRecords, recordScope, periodRange, recordFocus, recordSearch]
  );

  // Chart data
  // Bars by month or by quarter is a choice for a YEAR only: a month's chart
  // is its days, a quarter's its months — "by quarter" would draw one bar
  // (item 5). The choice made on a year is kept for the next year shown.
  const chartView: "monthly" | "quarterly" = periodType === "year" ? chartMode : "monthly";
  const chartData = useMemo(() => {
    if (!data) return [];
    if (chartView === "monthly") {
      return data.revenueMonthly.map((r) => {
        const parts = r.period.split("-");
        if (parts.length === 3) {
          return { ...r, name: `${parseInt(parts[2], 10)} ${MONTHS_TH[parseInt(parts[1], 10) - 1]}` };
        }
        const monthIndex = parseInt(parts[1], 10) - 1;
        return { ...r, name: MONTHS_TH[monthIndex] };
      });
    }
    return data.revenueQuarterly.map((r) => ({ ...r, name: r.period.split("-")[1] }));
  }, [data, chartView]);

  // The bar of today's day / month / quarter, when the period on screen holds
  // it — its axis label is marked "วันนี้" / "เดือนนี้" / "ไตรมาสนี้". Every bar is
  // the chosen period's, so none is faded; this only says where "now" is.
  const currentTick = useMemo(() => {
    if (!data) return null;
    const { year, month, day } = bangkokParts(new Date());
    const mm = String(month + 1).padStart(2, "0");
    const quarterly = chartView === "quarterly";
    const wanted = quarterly
      ? [`${year}-Q${Math.floor(month / 3) + 1}`]
      : [`${year}-${mm}-${String(day).padStart(2, "0")}`, `${year}-${mm}`];
    const source = quarterly ? data.revenueQuarterly : data.revenueMonthly;
    const i = source.findIndex((r) => wanted.includes(r.period));
    if (i < 0 || !chartData[i]) return null;
    const marker = quarterly ? "ไตรมาสนี้" : source[i].period.length === 10 ? "วันนี้" : "เดือนนี้";
    return { name: chartData[i].name, marker };
  }, [data, chartView, chartData]);

  // Filtered sales records for table search

  // ── Quotation → sale wiring (tasks 10-13) ─────────────────────────────────

  /** A quotation finished loading in the picker (or the link was cleared). */
  const handleQuotationSelect = useCallback((selection: QuotationSelection | null) => {
    if (!selection) {
      setQuotationId("");
      setLines([]);
      setLinesDirty(false);
      setQuotationWarrantyTerms("");
      setLineReport(null);
      return;
    }
    // Task 10.4 — the link keeps BOTH ids: `quotationId` for the record and the
    // docNo as `quotationRef` (which the admin can still overtype afterwards).
    setQuotationId(selection.quotationId);
    if (selection.quotationRef) {
      setForm(prev => ({ ...prev, quotationRef: selection.quotationRef }));
    }
    setQuotationWarrantyTerms(selection.warrantyTerms || "");
    const drafts = buildLineDrafts({
      items: selection.items,
      sold: selection.sold,
      products,
      // ส่วนลดท้ายใบ, handed in WHOLE so `buildLineDrafts` can weight it against
      // every line of the quotation and freeze one baht share onto each. Weigh
      // it against the ticked lines instead and a partial sale would take the
      // entire bill discount, then take it again on the next partial sale.
      // A quotation without these keys prorates to zeros and converts exactly
      // as it always has.
      discount: selection.data?.discount,
      discountType: selection.data?.discountType,
      // …computed with the quotation's own arithmetic (quotationTotals.ts).
      totalsVersion: selection.data?.totalsVersion,
    });
    setLines(drafts);
    setLinesDirty(false);
    setLineReport(null);
    setSubmitAttempted(false);
    // On a line-item bill the product cost lives on each line, so the blank
    // "ต้นทุนสินค้า" row the calculator adds by default has nowhere to go.
    // Only rows with no amount typed into them are dropped — never money.
    if (drafts.length > 0) {
      setCostItems(prev => prev.filter(ci => !(ci.costType === "product_cost" && !(ci.amount > 0))));
    }
  }, [products]);

  const handleLinesChange = useCallback((next: SaleLineDraft[]) => {
    setLines(next);
    setLinesDirty(true);
  }, []);

  const handleReport = useCallback((report: LineEditorReport) => {
    setLineReport(report);
  }, []);

  /** Task 13.3 — ticking a line this quotation already sold asks first. */
  const handleRequestSelectSoldLine = useCallback((index: number, line: SaleLineDraft) => {
    setSoldLineConfirm({ index, line });
  }, []);

  const confirmSelectSoldLine = () => {
    const target = soldLineConfirm;
    setSoldLineConfirm(null);
    if (!target) return;
    setLines(prev => prev.map((l, i) => (i === target.index ? { ...l, selected: true } : l)));
    setLinesDirty(true);
  };

  /**
   * Tasks 12.2/13.4/13.5 and report 5 — every confirmable warning for the
   * current bill, as ready-to-show Thai lines. NONE of these is a blocker: they
   * are gathered so the admin can be asked ONCE (one dialog, never a chain of
   * four popups), say yes, and have the save proceed. Advisory throughout — a
   * failed lookup degrades to "nothing found" so it can never stall a save.
   *
   * `costRows` is the "ตัวช่วยคำนวณต้นทุน" sheet, needed for report 5: the
   * bill-level costs live there, not on the lines.
   */
  const collectSaveWarnings = async (
    drafts: SaleLineDraft[],
    costRows: readonly CostItemLocal[]
  ): Promise<string[]> => {
    const at = (lineIndex: number, machineIndex: number, productName: string) => {
      const base = productName ? `รายการที่ ${lineIndex + 1} (${productName})` : `รายการที่ ${lineIndex + 1}`;
      return `${base} เครื่องที่ ${machineIndex + 1}`;
    };

    // Task 12.2 — selling MORE than the quotation offered is legitimate, but the
    // spec asks for an explicit yes before it is written.
    const warnings = findOverQuotedLines(drafts).map(
      (line) =>
        `• «${line.productName || "ไม่ระบุชื่อสินค้า"}» ขาย ${line.qty} เครื่อง ` +
        `มากกว่าที่เสนอไว้ในใบเสนอราคา (${line.quotedQty} เครื่อง)`
    );

    warnings.push(...findDuplicateSerialsInForm(drafts).map(
      (group) =>
        `• «${group.serialNumber}» ซ้ำกันเองในฟอร์มนี้ (${group.occurrences
          .map((o) => at(o.lineIndex, o.machineIndex, o.productName))
          .join(" และ ")})`
    ));

    // Report 5 — the bill carries no bill-level cost at all (ค่ารถ / ค่าขนส่ง /
    // ค่าคอมมิชชั่น ฯลฯ), only the per-line ต้นทุนสินค้า. WARN ONLY: plenty of
    // real sales genuinely have none, so this joins the dialog above instead of
    // becoming a second popup — and, on its own, still opens it once.
    const billLevelCosts = summarizeBillLevelCosts(costRows);
    if (billLevelCosts.message) warnings.push(`• ${billLevelCosts.message}`);

    const serials = collectSerials(drafts);
    if (serials.length > 0) {
      // The lookup is advisory, so it must not only survive a failure — it must
      // survive a request that never answers. Without a deadline a stalled
      // connection leaves `checkingSerials` true forever, and that flag disables
      // the save button: a hung advisory call would become the hard block this
      // whole phase is designed not to have.
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), SERIAL_CHECK_TIMEOUT_MS);
      try {
        const res = await fetch(
          `/api/admin/equipments/serial-check?serials=${encodeURIComponent(serials.join(","))}`,
          { signal: controller.signal }
        );
        if (res.ok) {
          const body = await res.json();
          const matches: Array<{ serialNumber?: string; productName?: string; customerName?: string }> =
            Array.isArray(body?.matches) ? body.matches : [];
          const typed = new Map<string, string>();
          for (const s of serials) typed.set(normalizeSerial(s), s);
          const seen = new Set<string>();
          for (const m of matches) {
            const key = normalizeSerial(m?.serialNumber);
            if (!key || !typed.has(key) || seen.has(key)) continue;
            seen.add(key);
            const owner = String(m?.customerName || "").trim() || "ไม่ระบุลูกค้า";
            const product = String(m?.productName || "").trim();
            warnings.push(
              `• «${typed.get(key)}» มีอยู่ในระบบแล้ว — เป็นเครื่องของ ${owner}${product ? ` (${product})` : ""}`
            );
          }
        }
      } catch {
        /* advisory only — never block the save on a failed lookup */
      } finally {
        clearTimeout(timer);
      }
    }
    return warnings;
  };

  /** What stops the save right now — `saleFormProblems` over the form as it stands. */
  const currentProblems = () =>
    saleFormProblems({
      form,
      useLines: linesActive,
      lineErrors: linesActive ? (lineReport ? lineReport.errors : validateLineDrafts(lines)) : [],
      missingCosts: linesActive ? (lineReport ? lineReport.missingCosts : findMissingCosts(lines)) : [],
      costItems,
      showCostCalc,
      locked: accountingLock !== null,
    });
  // After a save that failed on them: the form keeps saying what is missing —
  // and painting it red — until each is filled (item 4).
  const liveProblems = showForm && submitAttempted ? currentProblems() : null;
  const fieldErrors: Partial<Record<string, boolean>> = liveProblems ? liveProblems.errors : formErrors;

  // Save sales record
  const handleSave = () => { void runSave(false); };

  /**
   * `serialsConfirmed` is true only when the admin has already pressed
   * "ยืนยันและบันทึก" in the duplicate-serial dialog (task 13.6: nothing is
   * posted before that).
   */
  const runSave = async (serialsConfirmed: boolean) => {
    if (isSaving || checkingSerials) return;
    const useLines = linesActive;
    setSubmitAttempted(true);

    // The product / quantity / price / warranty / serial rules live on the
    // LINES when a quotation is driving the bill, and on the flat fields when
    // it is not. `validateLineDrafts` is the only hard blocker on that side —
    // everything else in Phase 2 is a confirmable warning. The checks
    // themselves are `saleFormProblems` — the same the form shows live after
    // a failed save (item 4); here only what they open and point at.
    const { errors, missing } = currentProblems();

    const billCostTotal = costItems.reduce((acc, curr) => acc + curr.amount, 0);
    // Report 6 — ticked lines whose ต้นทุนสินค้า is still empty/0. A required
    // field exactly like the serial rule, never a confirmable warning, so it is
    // resolved HERE (before the confirm dialog below) and the admin is never
    // asked to approve a bill that cannot be saved anyway. `submitAttempted`,
    // set at the top of this function, is what makes the editor paint those
    // ต้นทุนสินค้า inputs red; this list only names them in the Thai summary.
    if (useLines) {
      // Product cost is per line here, so the cost calculator is optional and
      // must NOT carry a bill-level ต้นทุนสินค้า: `syncCostItems` cannot split
      // one number across several lines and would answer 400. Caught in the
      // form instead, in Thai, before anything is posted. (A line missing its
      // cost is NOT `setCostSubmitError`: those inputs are in the line editor,
      // and reddening the calculator would point at the wrong box.)
      if (errors.productCostOnBill) {
        setCostSubmitError(true);
        setShowCostCalc(true);
      }
      if (errors.costItems) setCostSubmitError(true);
    } else if (!showCostCalc || costItems.length === 0 || billCostTotal <= 0) {
      setCostSubmitError(true);
      setShowCostCalc(true);
      if (costItems.length === 0) {
        setCostItems([{ costType: "product_cost", label: "", amount: 0, note: "" }]);
      }
    } else if (errors.costItems) {
      setCostSubmitError(true);
    }

    if (missing.length > 0) {
      setFormErrors(errors);
      // What is missing now stays in the form's footer (`liveProblems`) until
      // it is filled — the 3-second toast it used to be was gone before the
      // admin had found the first red box.
      setTimeout(() => {
        const firstErrorElement = document.querySelector('.error-border');
        if (firstErrorElement) {
          firstErrorElement.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }, 100);
      return;
    }

    setFormErrors({});

    // Tasks 12.2/13.4-13.6 and report 5 — warn about over-quoted quantities,
    // duplicate serials and a bill with no bill-level cost, then WAIT for a
    // decision. Nothing has been sent at this point, and cancelling leaves the
    // form as it is. Every one of these warnings is confirmable: answering
    // "yes" always proceeds to the save, and they share ONE dialog so a save
    // never chains several popups. Reached only once the blockers above (report
    // 6 among them) are clear. Only the line-driven flow does this — the legacy
    // path is untouched.
    if (useLines && !serialsConfirmed) {
      setCheckingSerials(true);
      let warnings: string[] = [];
      try {
        warnings = await collectSaveWarnings(lines, costItems);
      } finally {
        setCheckingSerials(false);
      }
      if (warnings.length > 0) {
        setSerialConfirm(
          `พบข้อควรตรวจสอบ ${warnings.length} รายการ:\n\n${warnings.join("\n")}\n\n` +
            "ระบบยังบันทึกให้ได้ตามปกติ ต้องการบันทึกต่อหรือไม่?"
        );
        return;
      }
    }

    setIsSaving(true);
    try {
      const url = editingId ? `/api/admin/sales/${editingId}` : "/api/admin/sales";
      const method = editingId ? "PUT" : "POST";
      // Do not send costAmount here. The sync endpoint will calculate and update it.
      // This prevents a ghost costAmount if the sync endpoint fails.
      let payload: Record<string, unknown>;
      // The product cost the cost sheet must claim afterwards: the lines' own
      // total on a line-item bill, the calculator's own rows otherwise.
      let lineCostTotal = 0;
      if (useLines) {
        const parts = buildSalePayload(lines, { quotationRef: form.quotationRef.trim() });
        lineCostTotal = parts.costAmount;
        payload = {
          saleType: form.saleType,
          salespersonId: form.salespersonId,
          customerId: form.customerId,
          companyId: form.companyId,
          saleDate: form.saleDate,
          quotationId,
          quotationRef: form.quotationRef,
          poRef: form.poRef,
          deliveryRef: form.deliveryRef,
          invoiceRef: form.invoiceRef,
          receiptRef: form.receiptRef,
          note: form.note,
          // qty / totalAmount / costAmount and the scalar product columns are
          // derived from `items[]` by `createSaleWithLineItems`; warranty dates
          // are per machine now and ride on `equipments[]`.
          items: parts.items,
          equipments: parts.equipments,
        };
      } else {
        // `loadedEquipments` is form-local bookkeeping, never part of the sale
        // payload — it leaves here as `equipments`, paired with the serials.
        const { loadedEquipments, ...flat } = form;
        const legacy = { ...flat } as Record<string, unknown> & { saleType: string; serialNumbers?: string[]; qty?: number };
        // Trim serialNumbers to match qty (array may have stale entries beyond current qty)
        if (legacy.saleType === "equipment" && Array.isArray(legacy.serialNumbers)) {
          const cap = Math.max(1, legacy.qty || 1);
          // ZIP FIRST, THEN SLICE — one list, one cut. Sending the ids and the
          // serials as two separately-sliced arrays is exactly how box #2's
          // serial would land on machine #1: the id pass would then bind that
          // machine's service history to the wrong physical unit, confidently.
          // A box with no machine behind it (qty raised since loading, or a
          // record whose machines could not be read) sends no id and falls back
          // to the serial/positional matching that has always run.
          const paired = legacy.serialNumbers.map((sn, i) => {
            const existingId = loadedEquipments[i]?.id;
            return existingId ? { id: existingId, serialNumber: sn } : { serialNumber: sn };
          });
          legacy.equipments = paired.slice(0, cap);
          legacy.serialNumbers = legacy.serialNumbers.slice(0, cap);
        }
        // A sale a document made keeps its stored quantity: a debit note's is 0
        // (value added, no units), which this PUT refuses for a hand-typed
        // sale — so it is left out and the server keeps the one it has.
        if (accountingLock !== null) delete legacy.qty;
        payload = legacy;
      }
      const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      if (res.ok) {
        const savedData = await res.json();
        const savedRecord = method === "POST" ? savedData.record : savedData;
        const recordId = savedRecord?.id || editingId;

        // Save cost items
        let costSyncSuccess = true;
        if (recordId) {
          try {
            // On a line-item bill the sheet carries ONE ต้นทุนสินค้า row equal
            // to the lines' own total: `syncCostItems` treats the sheet as
            // authoritative, so omitting it would zero the per-line costs that
            // were just written (single line) or be refused as unattributable
            // (several lines).
            const validCostItems = useLines
              ? [
                  ...costItems.filter(ci => ci.amount > 0 && ci.costType !== "product_cost"),
                  ...(lineCostTotal > 0
                    ? [{ costType: "product_cost", label: "ต้นทุนสินค้าจากรายการสินค้า", amount: lineCostTotal, note: "" }]
                    : []),
                ]
              : costItems.filter(ci => ci.amount > 0);
            const syncRes = await fetch(`/api/admin/sales/${recordId}/costs/sync`, {
              method: "PUT",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(validCostItems),
            });
            if (!syncRes.ok) throw new Error("ไม่สามารถบันทึกต้นทุนใหม่ได้");
          } catch (err: any) {
            showToast(err.message || "เกิดข้อผิดพลาดในการบันทึกต้นทุน โปรดลองบันทึกอีกครั้ง", "error");
            costSyncSuccess = false;
          }
        }

        if (!costSyncSuccess) {
          if (useLines) {
            // The sale, its lines and its machines are already written (one
            // transaction) and the per-line ต้นทุนสินค้า is already on them —
            // only the bill-level extras failed. Shifting THIS form into edit
            // mode would arm a legacy PUT that cannot describe a multi-line
            // bill, so close it and point the admin at the saved record.
            showToast(
              "บันทึกยอดขายสำเร็จ แต่บันทึกค่าใช้จ่ายอื่นของใบขายไม่สำเร็จ — กรุณาแก้ต้นทุนจากรายการขายอีกครั้ง",
              "error"
            );
            setShowForm(false);
            setEditingId(null);
            setForm(emptyForm());
            setCostItems([]);
            setShowCostCalc(false);
            resetQuotationState();
            fetchDashboard();
            fetchRecords();
            setIsSaving(false);
            return;
          }
          // If sync fails, shift to edit mode (to prevent duplicates on retry)
          // and keep the form open so the user doesn't lose their typed cost items.
          setEditingId(recordId);
          setIsSaving(false);
          return;
        }

        showToast("บันทึกยอดขายและต้นทุนสำเร็จ", "success");
        setShowForm(false);
        setEditingId(null);
        setForm(emptyForm());
        setCostItems([]);
        setShowCostCalc(false);
        resetQuotationState();
        fetchDashboard();
        fetchRecords();
      } else {
        const err = await res.json();
        showToast(err.error || "เกิดข้อผิดพลาด", "error");
      }
    } catch { showToast("เกิดข้อผิดพลาด", "error"); }
    setIsSaving(false);
  };

  // Delete with confirm dialog
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const handleDelete = (id: string) => setDeleteTarget(id);

  // A sale being opened — to view or to edit: both fetch it first, and the
  // page used to sit still meanwhile, inviting a second click (item 7). The
  // ref answers a second click at once; the state draws the "loading" signs.
  const openingRef = useRef(false);
  const [opening, setOpening] = useState<{ id: string; kind: "view" | "edit" } | null>(null);
  const confirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      const res = await fetch(`/api/admin/sales/${deleteTarget}`, { method: "DELETE" });
      if (res.ok) {
        showToast("ลบสำเร็จ", "success");
        fetchDashboard();
        fetchRecords();
      } else {
        const err = await res.json();
        showToast(err.error || "เกิดข้อผิดพลาดในการลบ", "error");
      }
    } catch {
      showToast("เกิดข้อผิดพลาดในการลบ", "error");
    }
    setDeleteTarget(null);
  };

  // View — fetch full record (with serial numbers) before showing modal
  const handleView = async (rec: SalesRecord) => {
    if (openingRef.current) return;
    openingRef.current = true;
    setOpening({ id: rec.id, kind: "view" });
    try {
      const res = await fetch(`/api/admin/sales/${rec.id}`);
      if (res.ok) {
        const fullRec = await res.json();
        setViewingRecord(fullRec);
      } else {
        // Fallback to list record if fetch fails
        setViewingRecord(rec);
      }
    } catch {
      setViewingRecord(rec);
    } finally {
      openingRef.current = false;
      setOpening(null);
    }
  };

  // Edit
  const handleEdit = async (rec: SalesRecord) => {
    if (openingRef.current) return;
    openingRef.current = true;
    setOpening({ id: rec.id, kind: "edit" });
    try {
      const fullRes = await fetch(`/api/admin/sales/${rec.id}`);
      if (!fullRes.ok) throw new Error("โหลดข้อมูลยอดขายไม่สำเร็จ");
      const fullRec = await fullRes.json();

      const res = await fetch(`/api/admin/sales/${rec.id}/costs`);
      if (!res.ok) throw new Error("โหลดต้นทุนไม่สำเร็จ");
      const data = await res.json();

      // Editing an existing record is the legacy single-product flow: no
      // picker, no line editor, no multi-line payload (see `quotationEnabled`).
      const loadedForm: SalesFormData = {
        saleType: fullRec.saleType || "equipment",
        salespersonId: fullRec.salespersonId || "",
        customerId: fullRec.customerId || "",
        companyId: fullRec.companyId || "",
        productId: fullRec.productId || "",
        productName: fullRec.productName || "",
        categoryId: fullRec.categoryId,
        qty: storedQty(fullRec.qty),
        unitPrice: fullRec.unitPrice || 0,
        totalAmount: fullRec.totalAmount || 0,
        saleDate: fullRec.saleDate ? fullRec.saleDate.substring(0, 10) : "",
        quotationRef: fullRec.quotationRef || "",
        poRef: fullRec.poRef || "",
        deliveryRef: fullRec.deliveryRef || "",
        invoiceRef: fullRec.invoiceRef || "",
        receiptRef: fullRec.receiptRef || "",
        warrantyStartDate: fullRec.warrantyStartDate ? String(fullRec.warrantyStartDate).substring(0, 10) : "",
        warrantyEndDate: fullRec.warrantyEndDate ? String(fullRec.warrantyEndDate).substring(0, 10) : "",
        // The machines are loaded as (row id, serial, model) triples and the
        // serial boxes are filled FROM THAT SAME LIST, so box #i and
        // loadedEquipments[i] are always the same physical machine. That
        // alignment is what the save zips back together; `serialNumbers` alone
        // is the fallback for a record whose machines could not be read.
        serialNumbers: Array.isArray(fullRec.equipments)
          ? fullRec.equipments.map((eq: LoadedEquipment) => eq.serialNumber || "")
          : Array.isArray(fullRec.serialNumbers)
            ? [...fullRec.serialNumbers]
            : [],
        loadedEquipments: Array.isArray(fullRec.equipments)
          ? fullRec.equipments.map((eq: any): LoadedEquipment => ({
              id: String(eq?.id || ""),
              serialNumber: String(eq?.serialNumber || ""),
              productId: String(eq?.productId || ""),
              productName: String(eq?.productName || ""),
            }))
          : [],
        note: fullRec.note || "",
      };

      const loadedCosts: CostItemLocal[] = Array.isArray(data.items)
        ? data.items.map((it: any) => ({
            id: it.id, costType: it.costType, label: it.label,
            amount: Number(it.amount), note: it.note || "",
          }))
        : [];

      // Show form ONLY after all data (including cost items) is fully loaded
      // This prevents the user from clicking Save too early and accidentally wiping out cost items
      openSaleForm(fullRec.id, loadedForm, loadedCosts, fullRec.accountingDoc ?? null);
    } catch {
      showToast("เกิดข้อผิดพลาดในการดึงข้อมูลต้นทุน กรุณาลองใหม่", "error");
    } finally {
      openingRef.current = false;
      setOpening(null);
    }
  };

  // Cost calculator helpers
  const costTotal = useMemo(() => costItems.reduce((sum, c) => sum + (c.amount || 0), 0), [costItems]);
  // On a line-item bill the revenue and the product cost live on the lines; the
  // calculator below only holds the bill-level extras. Identical arithmetic to
  // before whenever no quotation line is in play.
  const lineSummaryTotal = linesActive ? lineReport?.summary.totalAmount ?? 0 : 0;
  const lineSummaryCost = linesActive ? lineReport?.summary.costAmount ?? 0 : 0;
  const billRevenue = linesActive ? lineSummaryTotal : (form.totalAmount || 0);
  const billCost = linesActive ? lineSummaryCost + costTotal : costTotal;
  const formProfit = billRevenue - billCost;
  const formMargin = billRevenue > 0 ? Math.round((formProfit / billRevenue) * 10000) / 100 : 0;

  // On a line-item bill "ต้นทุนสินค้า" is owned by the lines, so a new row here
  // defaults to a bill-level type instead (and the type list drops it below).
  const costTypeOptions = useMemo(
    () => (linesActive ? COST_TYPE_OPTIONS.filter((o) => o.value !== "product_cost") : COST_TYPE_OPTIONS),
    [linesActive]
  );
  const addLocalCostItem = () => {
    setCostItems([...costItems, { costType: linesActive ? "other" : "product_cost", label: "", amount: 0, note: "" }]);
    setShowCostCalc(true);
  };
  const removeLocalCostItem = (idx: number) => {
    setCostItems(costItems.filter((_, i) => i !== idx));
  };
  const updateLocalCostItem = (idx: number, field: keyof CostItemLocal, value: string | number) => {
    setCostSubmitError(false);
    setCostItems(costItems.map((c, i) => i === idx ? { ...c, [field]: value } : c));
  };

  /** The table, narrowed to one Top 10 row within the period on screen. */
  const showFocusedRecords = (focus: SalesFocus | null, search = "") => {
    setRecordScope("period");
    setRecordFocus(focus);
    setRecordSearch(search);
    goToRecords();
  };

  // Quick click-to-edit from rankings
  // A leaderboard row narrows the table to that salesperson's sales by their
  // id (item 10): the name used to go into the search box, which matched
  // customers of the same name, and "ไม่ระบุเซลล์" emptied it — every sale.
  const handleSalespersonClick = (s: SalespersonStat) => {
    showFocusedRecords({ kind: "salesperson", id: s.id, name: s.name });
  };

  /** A Top 10 row with ONE bill behind it in the period opens that bill;
   * otherwise the table is narrowed to the row's bills. */
  const openTopItem = (focus: SalesFocus) => {
    const matching = filterSalesRecords(salesRecords, { range: periodRange, focus, search: "" });
    if (matching.length === 1) {
      void handleView(matching[0]);
      return;
    }
    showFocusedRecords(focus);
  };

  const handleProductClick = (p: TopItem) => openTopItem({ kind: "product", id: p.id, name: p.name });

  const handleCustomerClick = (c: TopItem) => openTopItem({ kind: "company", id: c.id, name: c.name });

  // Export Excel — exactly the sales the table shows.
  const [isExporting, setIsExporting] = useState(false);
  const handleExport = async () => {
    if (isExporting) return;
    if (recordsLoad.status !== "ok") {
      showToast(recordsLoad.status === "error" ? "โหลดรายการขายไม่สำเร็จ — กดลองใหม่ที่ตารางก่อนส่งออก" : "กำลังโหลดรายการขาย รอสักครู่", "error");
      return;
    }
    const targetRecords = visibleRecords;
    if (targetRecords.length === 0) {
      showToast("ไม่มีข้อมูลยอดขายสำหรับส่งออก", "error");
      return;
    }
    setIsExporting(true);
    try {
      // Money arrives as DECIMAL strings ("3000.00"); written as they came,
      // Excel kept them as text, and a column of them would not sum.
      const money = (v: unknown) => Number(v) || 0;
      const rows = targetRecords.map((r) => {
        const total = money(r.totalAmount);
        const cost = money(r.costAmount);
        return {
          "วันที่": r.saleDate,
          "สินค้า": displayText(r.productName),
          "สินค้าทั้งหมดในบิล": (r.lineItems ?? []).map((line) => displayText(line.productName)).filter(Boolean).join(", "),
          "จำนวน": Number(r.qty) || 0,
          "ราคาต่อหน่วย": money(r.unitPrice),
          "ยอดรวม": total,
          "ต้นทุน": cost,
          "กำไร": total - cost,
          "อัตรากำไร%": total > 0 ? Math.round(((total - cost) / total) * 100) : 0,
          "ลูกค้า": r.customerName || "",
          "บริษัท": r.companyName || "",
          "เซลล์": r.salespersonName || "",
          "อ้างอิงใบเสนอราคา": r.quotationRef || "",
          "หมายเหตุ": r.note || "",
        };
      });
      const periodScoped = recordScope === "period";
      const sheetLabel = periodScoped ? shownPeriodLabel : "ทุกช่วงเวลา";
      const filename = salesExportFileName(periodScoped ? periodValue : null);
      await downloadExcel(filename, [{ name: `ยอดขาย ${sheetLabel}`, rows }]);
      showToast(
        `ส่งออก ${rows.length} รายการเป็นไฟล์ ${filename} เรียบร้อยแล้ว${cutOff ? ` (ไม่ครบ — ตารางมีเฉพาะ ${cutOff.shown.toLocaleString("th-TH")} รายการล่าสุดจากทั้งหมด ${cutOff.total.toLocaleString("th-TH")})` : ""}`,
        "success"
      );
    } catch {
      showToast("ไม่สามารถส่งออกไฟล์ Excel ได้", "error");
    } finally {
      setIsExporting(false);
    }
  };

  // Overview
  const ov = data?.overview;
  const curM = ov?.currentPeriod;
  const prevM = ov?.previousPeriod;

  // The big cards are four (the backlog is the fourth) or three; the small ones five.
  const bigGridClass = `grid gap-3 sm:gap-4 ${showBacklogCard ? "grid-cols-2 lg:grid-cols-4" : "grid-cols-1 sm:grid-cols-3"}`;
  const smallGridClass = "grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4";

  // ── Render ─────────────────────────────────────────────────────────────────

  return (
    <div className="min-h-screen bg-gray-50">
      <Suspense fallback={null}>
        <AutoEditHandler salesRecords={salesRecords} onEdit={handleEdit} />
      </Suspense>

      {/* Header */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-8 pb-4">
        <div className="flex flex-col xl:flex-row justify-between items-start xl:items-end gap-6">
          <div className="shrink-0 flex flex-col justify-center">
            <div className="flex items-center gap-3 mb-2">
              <img 
                src="/images/profin-logo-3.png" 
                alt="โลโก้ Profin" 
                className="h-10 sm:h-12 object-contain drop-shadow-sm"
              />
              <h1 className="text-3xl sm:text-4xl font-black text-[var(--brand-navy)] tracking-tight whitespace-nowrap">
                ภาพรวมยอดขาย
              </h1>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-sm font-medium whitespace-nowrap pl-[52px] sm:pl-[60px]">
              {/* The period actually on screen — it used to say ประจำปี even
                  with a single month picked. */}
              <span className="bg-[var(--brand-peach)] text-[var(--brand-orange-text)] px-3 py-1 rounded-full border border-orange-200 shadow-sm">
                ภาพรวม{shownPeriodLabel}
              </span>
            </div>
          </div>

          {/* The row wraps at every width (no flex-nowrap): every item is
              whitespace-nowrap shrink-0, so a narrow screen gets more lines,
              never a sideways scroll. The pages that used to be pills here
              (อุปกรณ์ที่ขาย, บันทึกรายจ่าย) and the jump down to the list are in
              the หน้าอื่น menu: fewer buttons, the same ways to go. */}
          <div className="flex flex-wrap items-center gap-2 sm:gap-3 w-full lg:w-auto">
            {/* ปุ่มกลับไประบบจัดการ — มุมขวาบน สไตล์เดียวกับหน้า admin อื่นๆ */}
            <AdminHomeButton />
            {/* The table's own count rides in the menu — every year's sales here
                said 120 beside a table that listed this year's 35. */}
            <DashboardMoreMenu recordsCount={visibleRecords.length} onScrollToRecords={goToRecords} />
            <button
              type="button"
              onClick={handleExport}
              disabled={isExporting}
              title="ส่งออกรายการขายที่ตารางแสดงเป็นไฟล์ Excel"
              className="h-[40px] px-4 max-sm:w-10 max-sm:px-0 max-sm:justify-center rounded-full border border-gray-200 bg-white text-sm font-semibold text-gray-700 hover:bg-gray-50 transition-all flex items-center gap-2 whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              <svg aria-hidden="true" className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"/></svg>
              {/* An icon alone below sm, in a 40 px square (a phone: the hub button,
                  หน้าอื่น and Excel then fit one row, with the row's smaller gap);
                  the word stays for a screen reader. */}
              <span className="sr-only sm:not-sr-only">{isExporting ? "กำลังส่งออก…" : "Excel"}</span>
            </button>

            {/* Action Button. With the accounting module on, a sale starts as an
                invoice (§8g): issuing it records the sale here by itself, so
                typing it in again would count it twice. Until then (the live
                site before go-live) the form below still records it. */}
            {isAccountingEnabled() ? (
              <Link
                href="/accounting/invoices/new"
                title="ออกใบแจ้งหนี้ในระบบบัญชี — ระบบจะบันทึกยอดขายที่นี่ให้อัตโนมัติ"
                className="px-5 py-2 bg-[var(--brand-orange)] text-[var(--brand-navy)] rounded-full text-sm font-semibold hover:bg-[var(--brand-orange-hover)] transition-all shadow-md flex items-center justify-center gap-1.5 whitespace-nowrap w-full sm:w-auto h-[40px] shrink-0"
              >
                <svg aria-hidden="true" className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 4v16m8-8H4"/></svg>
                บันทึกยอดขาย (ออกใบแจ้งหนี้)
              </Link>
            ) : (
              <button onClick={() => openSaleForm(null, emptyForm(), [])} className="px-5 py-2 bg-[var(--brand-orange)] text-[var(--brand-navy)] rounded-full text-sm font-semibold hover:bg-[var(--brand-orange-hover)] transition-all shadow-md flex items-center justify-center gap-1.5 whitespace-nowrap w-full sm:w-auto h-[40px] shrink-0">
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 4v16m8-8H4"/></svg>
                บันทึกยอดขาย
              </button>
            )}
          </div>
        </div>
      </div>

      {/* ── The period bar ───────────────────────────────────────────────────
          ONE bar, right under the header, holds the period controls AND the page's
          tabs — one copy of each. From sm up it is pinned to the top of the screen
          as a full-width strip (the tabs on the same row when there is room).
          Below sm (a phone) all of it would take too much of the screen, so the bar
          is `display: contents` there — the purchase order's toolbar trick: the
          controls are a white card that scrolls away with the page (its pickers,
          without the ◀ ▶ — the strip's are the phone's), and only the strip under
          it (a compact ◀ label ▶ line and the tabs) is pinned
          (`max-sm:sticky`, against the page container the bar sits in). Both wrappers
          are `contents` on a phone, or the strip would stick inside them and no further. */}
      <div
        ref={barRef}
        data-period-toolbar
        className="sm:sticky sm:top-0 sm:z-30 sm:bg-gray-50/95 sm:backdrop-blur sm:border-b sm:border-gray-200 max-sm:contents"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 sm:py-3 sm:flex sm:flex-wrap sm:items-center sm:gap-x-4 sm:gap-y-2 max-sm:contents">
          <div className="bg-white border border-gray-200 shadow-sm max-sm:mx-4 max-sm:mb-3 max-sm:grid max-sm:grid-cols-[minmax(0,1fr)_auto] max-sm:items-center max-sm:gap-2 max-sm:rounded-2xl max-sm:p-3 sm:inline-flex sm:flex-wrap sm:items-center sm:gap-y-1 sm:rounded-full sm:px-2 sm:py-1">
            <SearchableDropdown
              options={[
                { value: "month", label: "รายเดือน" },
                { value: "quarter", label: "รายไตรมาส" },
                { value: "year", label: "รายปี" }
              ]}
              value={periodType}
              onChange={(v) => {
                const type = v as PeriodType;
                // Picking the type already shown keeps the period on screen.
                if (type === periodType) return;
                setPeriodType(type);
                setPeriodValue(currentPeriodValue(type, bangkokNow()));
              }}
              className="w-28 shrink-0 bg-transparent max-sm:order-1 max-sm:w-full max-sm:rounded-full max-sm:bg-gray-50"
              buttonClassName="h-8 border-none bg-transparent hover:bg-gray-100 rounded-full shadow-none font-medium text-sm text-gray-700 transition-all"
              searchable={false}
            />
            <div className="h-4 w-px bg-gray-300 mx-1 shrink-0 max-sm:hidden"></div>
            <button
              type="button"
              onClick={() => stepPeriod(-1)}
              disabled={!canStepBack}
              aria-label="ช่วงก่อนหน้า"
              title="ช่วงก่อนหน้า"
              className="h-8 w-8 shrink-0 rounded-full text-gray-500 hover:bg-gray-100 hover:text-gray-900 transition-all disabled:opacity-30 disabled:hover:bg-transparent max-sm:hidden"
            >
              <svg aria-hidden="true" className="mx-auto h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 19l-7-7 7-7" /></svg>
            </button>
            {/* Month and year as two pickers, like the quarter's: the
                browser's own month input showed the year in ค.ศ. and let a
                future month be picked. */}
            {periodType === "month" && (
              <div className="flex gap-1 shrink-0 max-sm:order-4 max-sm:col-span-2 max-sm:min-w-0">
                <SearchableDropdown
                  options={MONTHS_TH.map((m, i) => ({ value: String(i + 1).padStart(2, "0"), label: m }))}
                  value={periodValue.split("-")[1] || "01"}
                  onChange={(v) => setPeriodValue(`${periodValue.split("-")[0]}-${v}`)}
                  className="w-24 bg-transparent max-sm:w-auto max-sm:min-w-0 max-sm:flex-1"
                  buttonClassName="h-8 border-none bg-transparent hover:bg-gray-100 rounded-full shadow-none font-medium text-sm text-gray-700 transition-all"
                  searchable={false}
                />
                <SearchableDropdown
                  options={yearOptions}
                  value={periodValue.split("-")[0]}
                  onChange={(v) => setPeriodValue(`${v}-${periodValue.split("-")[1] || "01"}`)}
                  className="w-28 bg-transparent max-sm:w-auto max-sm:min-w-0 max-sm:flex-1"
                  buttonClassName="h-8 border-none bg-transparent hover:bg-gray-100 rounded-full shadow-none font-medium text-sm text-gray-700 transition-all"
                  searchable={false}
                />
              </div>
            )}
            {periodType === "quarter" && (
              <div className="flex gap-1 shrink-0 max-sm:order-4 max-sm:col-span-2 max-sm:min-w-0">
                <SearchableDropdown
                  options={[
                    { value: "Q1", label: "Q1 (ม.ค. - มี.ค.)" },
                    { value: "Q2", label: "Q2 (เม.ย. - มิ.ย.)" },
                    { value: "Q3", label: "Q3 (ก.ค. - ก.ย.)" },
                    { value: "Q4", label: "Q4 (ต.ค. - ธ.ค.)" }
                  ]}
                  value={periodValue.split('-')[1] || "Q1"}
                  onChange={(v) => setPeriodValue(`${periodValue.split('-')[0]}-${v}`)}
                  className="w-32 bg-transparent max-sm:w-auto max-sm:min-w-0 max-sm:flex-1"
                  buttonClassName="h-8 border-none bg-transparent hover:bg-gray-100 rounded-full shadow-none font-medium text-sm text-gray-700 transition-all"
                  searchable={false}
                />
                <SearchableDropdown
                  options={yearOptions}
                  value={periodValue.split('-')[0]}
                  onChange={(v) => setPeriodValue(`${v}-${periodValue.split('-')[1] || "Q1"}`)}
                  className="w-28 bg-transparent max-sm:w-auto max-sm:min-w-0 max-sm:flex-1"
                  buttonClassName="h-8 border-none bg-transparent hover:bg-gray-100 rounded-full shadow-none font-medium text-sm text-gray-700 transition-all"
                  searchable={false}
                />
              </div>
            )}
            {periodType === "year" && (
              <div className="flex gap-1 shrink-0 max-sm:order-4 max-sm:col-span-2 max-sm:min-w-0">
                <SearchableDropdown
                  options={yearOptions}
                  value={periodValue}
                  onChange={setPeriodValue}
                  className="w-28 shrink-0 bg-transparent max-sm:w-auto max-sm:min-w-0 max-sm:flex-1"
                  buttonClassName="h-8 border-none bg-transparent hover:bg-gray-100 rounded-full shadow-none font-medium text-sm text-gray-700 transition-all"
                  searchable={false}
                />
              </div>
            )}
            <button
              type="button"
              onClick={() => stepPeriod(1)}
              disabled={!canStepForward}
              aria-label="ช่วงถัดไป"
              title="ช่วงถัดไป"
              className="h-8 w-8 shrink-0 rounded-full text-gray-500 hover:bg-gray-100 hover:text-gray-900 transition-all disabled:opacity-30 disabled:hover:bg-transparent max-sm:hidden"
            >
              <svg aria-hidden="true" className="mx-auto h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5l7 7-7 7" /></svg>
            </button>
            <button
              type="button"
              onClick={() => setPeriodValue(currentPeriodValue(periodType, bangkokNow()))}
              disabled={isCurrentPeriod}
              className="ml-1 h-8 px-3 shrink-0 max-sm:order-2 max-sm:ml-0 rounded-full text-xs font-semibold text-[var(--brand-orange-text)] border border-orange-200 hover:bg-orange-50 transition-all disabled:opacity-40 disabled:hover:bg-transparent whitespace-nowrap"
            >
              {currentPeriodName(periodType)}
            </button>
          </div>

          <div
            ref={stripRef}
            data-period-strip
            className="sm:ml-auto max-sm:sticky max-sm:top-0 max-sm:z-30 max-sm:bg-gray-50/95 max-sm:backdrop-blur max-sm:border-b max-sm:border-gray-200 max-sm:px-4 max-sm:py-1.5"
          >
            {/* A phone's compact period line. Its ◀ ▶ are the phone's only pair: the
                white card above hides its own below sm, so the period is not stepped
                from two places one under the other. */}
            <div className="sm:hidden mb-1.5 flex items-center justify-between gap-2">
              <button
                type="button"
                data-compact-step
                onClick={() => stepPeriod(-1)}
                disabled={!canStepBack}
                aria-label="ช่วงก่อนหน้า"
                title="ช่วงก่อนหน้า"
                className="h-8 w-8 shrink-0 rounded-full border border-gray-200 bg-white text-gray-500 hover:bg-gray-100 hover:text-gray-900 transition-all disabled:opacity-30 disabled:hover:bg-white"
              >
                <svg aria-hidden="true" className="mx-auto h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 19l-7-7 7-7" /></svg>
              </button>
              <span className="min-w-0 truncate text-sm font-semibold text-gray-800">{shownPeriodLabel}</span>
              <button
                type="button"
                data-compact-step
                onClick={() => stepPeriod(1)}
                disabled={!canStepForward}
                aria-label="ช่วงถัดไป"
                title="ช่วงถัดไป"
                className="h-8 w-8 shrink-0 rounded-full border border-gray-200 bg-white text-gray-500 hover:bg-gray-100 hover:text-gray-900 transition-all disabled:opacity-30 disabled:hover:bg-white"
              >
                <svg aria-hidden="true" className="mx-auto h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5l7 7-7 7" /></svg>
              </button>
            </div>
            <div role="tablist" aria-label="ส่วนของหน้า" className="grid grid-cols-3 gap-1 rounded-xl bg-gray-100 p-1 sm:inline-flex sm:w-auto">
              {DASH_TABS.map(({ key, label }) => {
                const selected = activeTab === key;
                return (
                  <button
                    key={key}
                    id={tabIdOf(key)}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    aria-controls={panelIdOf(key)}
                    tabIndex={selected ? 0 : -1}
                    onClick={() => selectTab(key)}
                    onKeyDown={(e) => onTabKeyDown(e, key)}
                    className={`min-w-0 inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border-b-2 px-2 sm:px-3 py-1.5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 ${
                      selected
                        ? "bg-white text-[var(--brand-navy)] shadow-sm border-[var(--brand-orange)]"
                        : "border-transparent text-gray-500 hover:bg-white/60 hover:text-gray-800"
                    }`}
                  >
                    {label}
                    {/* The table's own count, like the หน้าอื่น menu's. */}
                    {key === "records" && visibleRecords.length > 0 && (
                      <span data-tab-count className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-bold text-gray-600 max-[359px]:hidden">
                        {visibleRecords.length}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-6 pb-8">
        {/* A failed load says so — and offers to try again — instead of an empty period. */}
        {!loading && loadError && (
          <div role="alert" data-testid="dashboard-load-error" className="mb-8 bg-white rounded-2xl border border-red-100 p-6 text-center space-y-3">
            <p className="text-red-700 font-semibold">{loadError}</p>
            <p className="text-sm text-gray-500">ตัวเลขของ{shownPeriodLabel}ยังไม่ได้โหลด — ไม่ได้แปลว่าไม่มียอดขาย</p>
            <button type="button" onClick={() => void fetchDashboard()} className="px-5 py-2.5 rounded-xl border border-gray-300 font-semibold text-gray-700 hover:bg-gray-50">
              ลองใหม่
            </button>
          </div>
        )}

        <div ref={panelsRef} data-dash-panels>
          <div role="tabpanel" id={panelIdOf("overview")} aria-labelledby={tabIdOf("overview")} hidden={activeTab !== "overview"}>
            {/* ── Overview cards ────────────────────────────────────────────────
                Four big cards (each a button that leads to where its figure
                lives) over five small ones. Figures in one ink; colour is kept for
                the direction of the change, and the change says what it is measured
                against. */}
            {loading ? (
              <div className="space-y-3 sm:space-y-4 mb-8">
                <div className={bigGridClass}>
                  {Array.from({ length: showBacklogCard ? 4 : 3 }).map((_, i) => (
                    <div key={i} data-skeleton-card="big" className="bg-white rounded-2xl p-4 sm:p-5 shadow-sm animate-pulse border border-gray-100">
                      <div className="h-3 w-20 bg-gray-200 rounded mb-2" />
                      <div className="h-6 w-24 bg-gray-200 rounded mb-2" />
                      <div className="h-2 w-12 bg-gray-200 rounded" />
                    </div>
                  ))}
                </div>
                <div className={smallGridClass}>
                  {Array.from({ length: 5 }).map((_, i) => (
                    <div key={i} data-skeleton-card="small" className="bg-white rounded-2xl p-4 shadow-sm animate-pulse border border-gray-100">
                      <div className="h-3 w-20 bg-gray-200 rounded mb-2" />
                      <div className="h-5 w-16 bg-gray-200 rounded mb-2" />
                      <div className="h-2 w-12 bg-gray-200 rounded" />
                    </div>
                  ))}
                </div>
              </div>
            ) : ov && curM && prevM && (() => {
              const versus = previousPeriodPhrase(periodType);
              // The same period a year earlier (month and quarter): a second change
              // line on ยอดขาย and กำไร, worked out and coloured like the first.
              const lastYear = ov.sameLastYear ?? null;
              const lastYearVersus = sameLastYearPhrase(periodType);
              const lastYearLine = (now: number, then: number | undefined) =>
                lastYear && lastYearVersus && then !== undefined ? { change: pctChange(now, then), versus: lastYearVersus } : undefined;
              // Six months, oldest first — the big cards' trend lines.
              const trendRows = data?.trend ?? [];
              const marginOf = (p: typeof curM) => (p.revenue > 0 ? Math.round((p.profit / p.revenue) * 100) : null);
              const conversionOf = (p: typeof curM) => (p.quotations > 0 ? Math.round((p.deals / p.quotations) * 100) : null);
              const curMargin = marginOf(curM);
              const curConversion = conversionOf(curM);
              // เงินเข้าจริง is no new figure: it is the รายรับ the bars below plot,
              // added up over the period — in whole satang, so cents leave no float dust.
              const receivedTotal = (data?.revenueMonthly ?? []).reduce((sum, r) => sum + Math.round((r.received || 0) * 100), 0) / 100;
              const small = [
                { label: "ต้นทุนและรายจ่ายรวม", value: `฿${fmt(curM.cost)}`, change: pctChange(curM.cost, prevM.cost, { higherIsBetter: false }) },
                { label: "อัตรากำไร", value: curMargin === null ? "—" : `${curMargin}%`, change: pointChange(curMargin, marginOf(prevM)) },
                { label: "จำนวนดีล", value: String(curM.deals), change: pctChange(curM.deals, prevM.deals) },
                { label: "ลูกค้าใหม่", value: String(curM.newCustomers), change: pctChange(curM.newCustomers, prevM.newCustomers) },
                { label: "อัตราปิดการขาย", hint: "ดีล ÷ ใบเสนอราคา", value: curConversion === null ? "—" : `${curConversion}%`, change: pointChange(curConversion, conversionOf(prevM)) },
              ];
              const owed = backlog.state;
              return (
                <div className="space-y-3 sm:space-y-4 mb-8" data-overview-cards>
                  <div className={bigGridClass} data-testid="big-cards">
                    <BigCard
                      id="sales"
                      label={`ยอดขาย ${ov.periodLabel}`}
                      value={`฿${fmt(curM.revenue)}`}
                      change={pctChange(curM.revenue, prevM.revenue)}
                      versus={versus}
                      lastYear={lastYearLine(curM.revenue, lastYear?.revenue)}
                      trend={<Sparkline id="revenue" values={trendRows.map((r) => r.revenue)} />}
                      foot="ดูรายการขาย ›"
                      onClick={showPeriodRecords}
                    />
                    <BigCard
                      id="received"
                      label="เงินเข้าจริง"
                      value={`฿${fmt(receivedTotal)}`}
                      sub="เงินที่เก็บได้จริง ก่อน VAT"
                      trend={<Sparkline id="received" values={trendRows.map((r) => r.received)} />}
                      foot="ดูกราฟรายรับ ›"
                      onClick={showCashChart}
                    />
                    <BigCard
                      id="profit"
                      label={`กำไร ${ov.periodLabel}`}
                      value={`฿${fmt(curM.profit)}`}
                      change={pctChange(curM.profit, prevM.profit)}
                      versus={versus}
                      lastYear={lastYearLine(curM.profit, lastYear?.profit)}
                      trend={<Sparkline id="profit" values={trendRows.map((r) => r.profit)} />}
                      foot="ดูรายการขาย ›"
                      onClick={showPeriodRecords}
                    />
                    {showBacklogCard && (
                      <BigCard
                        id="backlog"
                        label="ยอดรอส่งของ"
                        value={
                          owed.status === "ok" ? (
                            `฿${fmt(owed.data.totals.backlogSatang / 100)}`
                          ) : owed.status === "error" ? (
                            <span className="text-sm font-semibold text-red-600">โหลดไม่สำเร็จ</span>
                          ) : (
                            <span data-backlog-loading aria-label="กำลังโหลดยอดรอส่งของ" className="block h-7 sm:h-9 w-24 rounded bg-gray-200 animate-pulse" />
                          )
                        }
                        sub={
                          owed.status === "ok" ? (
                            <>
                              {`ณ วันนี้ · ${owed.data.totals.count} PO`}
                              {owed.data.totals.lateCount > 0 && <span className="font-semibold text-red-600">{` · ส่งช้า ${owed.data.totals.lateCount}`}</span>}
                            </>
                          ) : undefined
                        }
                        foot="ดูรายละเอียด ›"
                        onClick={() => setScrollJob({ target: "backlog-section" })}
                      />
                    )}
                  </div>
                  <div className={smallGridClass} data-testid="small-cards">
                    {small.map((card) => <OverviewCard key={card.label} {...card} versus={versus} />)}
                  </div>
                </div>
              );
            })()}

            {/* ── Charts Row ─────────────────────────────────────────────────── */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-8">
              {/* The money chart: ONE chart, two views (the switch). The
                  note under it explains both. */}
              <div id="money-chart" className="lg:col-span-2 bg-white rounded-2xl p-6 shadow-sm border border-gray-100">
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 mb-4">
                  {/* The period picked, not the one last loaded: this heading stays
                      up while the next period loads. */}
                  <h2 className="text-lg font-bold text-gray-800">{`${moneyView === "sales" ? "ยอดขายและต้นทุน" : "รายรับและรายจ่าย"} ${shownPeriodLabel}`}</h2>
                  <div className="flex flex-wrap items-center gap-2">
                    {/* Only for a year — and not named like the period picker's รายเดือน / รายไตรมาส. */}
                    {periodType === "year" && (
                      <div role="group" aria-label="แบ่งแท่งกราฟ" className="flex bg-gray-100 rounded-lg p-1">
                        <button type="button" aria-pressed={chartMode === "monthly"} onClick={() => setChartMode("monthly")} className={`px-3 py-1 text-xs font-medium rounded-md transition-all ${chartMode === "monthly" ? "bg-white shadow-sm text-[var(--brand-orange-text)]" : "text-gray-500"}`}>
                          แยกตามเดือน
                        </button>
                        <button type="button" aria-pressed={chartMode === "quarterly"} onClick={() => setChartMode("quarterly")} className={`px-3 py-1 text-xs font-medium rounded-md transition-all ${chartMode === "quarterly" ? "bg-white shadow-sm text-[var(--brand-orange-text)]" : "text-gray-500"}`}>
                          แยกตามไตรมาส
                        </button>
                      </div>
                    )}
                    <div role="group" aria-label="มุมมองกราฟ" className="flex bg-gray-100 rounded-lg p-1">
                      {([["sales", "ยอดขาย & ต้นทุน"], ["cash", "รายรับ & รายจ่าย"]] as const).map(([view, label]) => (
                        <button key={view} type="button" aria-pressed={moneyView === view} onClick={() => setMoneyView(view)} className={`px-3 py-1 text-xs font-medium rounded-md transition-all ${moneyView === view ? "bg-white shadow-sm text-[var(--brand-orange-text)]" : "text-gray-500"}`}>
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
                {loading ? (
                  <div className="h-64 bg-gray-100 rounded-xl animate-pulse" />
                ) : loadError ? (
                  <LoadFailed tall />
                ) : moneyView === "sales" ? (
                  /* ยอดขาย & ต้นทุน (task 17.1). "ต้นทุนสินค้า" is RevenueByPeriod.cost =
                     SUM(sales_records.costAmount), i.e. every cost typed into the sale itself
                     (per-line product cost plus ค่ารถ/ค่าขนส่ง/ค่าคอมมิชชั่น), and it excludes
                     company expenses — those only show up in the other view. The profit series
                     used to live here; it is still computed in the store (revenue − cost −
                     rawExpense) and still drives the overview cards, it is simply no longer
                     plotted (task 17.5). */
                  <div key="sales" className="h-[280px] pb-4">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={chartData} margin={{ bottom: 20 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" vertical={false} />
                        <XAxis dataKey="name" tick={<PeriodTick current={currentTick} />} height={currentTick ? 40 : 30} axisLine={false} tickLine={false} />
                        <YAxis tickFormatter={(v: number) => fmt(v)} tick={{ fontSize: 11, fill: "#6b7280" }} axisLine={false} tickLine={false} />
                        <Tooltip content={SalesTooltip} />
                        <Legend formatter={(value: string) => legendLabel(value === "revenue" ? "ยอดขาย" : "ต้นทุนสินค้า")} wrapperStyle={{ paddingTop: "10px" }} />
                        <ReferenceLine y={0} stroke="#cbd5e1" />
                        {/* light violet, deliberately NOT the deep violet of รายจ่าย (task 17.2) */}
                        <Bar dataKey="cost" fill={COST_COLOR} radius={[4, 4, 0, 0]} name="cost" maxBarSize={40} />
                        <Bar dataKey="revenue" fill={MONEY_IN_COLOR} radius={[4, 4, 0, 0]} name="revenue" maxBarSize={40} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                ) : (
                  /* รายรับ & รายจ่าย: "รายรับ" is `received` — what was actually collected,
                     before VAT (withholding counted, deposits in, refunds out), by the day
                     it was paid — NOT `revenue`, the invoices the other view plots as ยอดขาย. */
                  <div key="cash" className="h-[280px] pb-4">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={chartData} margin={{ bottom: 20 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" vertical={false} />
                        <XAxis dataKey="name" tick={<PeriodTick current={currentTick} />} height={currentTick ? 40 : 30} axisLine={false} tickLine={false} />
                        <YAxis tickFormatter={(v: number) => fmt(v)} tick={{ fontSize: 11, fill: "#6b7280" }} axisLine={false} tickLine={false} />
                        <Tooltip content={CashTooltip} />
                        <Legend formatter={(value: string) => legendLabel(value === "expense" ? "รายจ่าย" : "รายรับ")} wrapperStyle={{ paddingTop: "10px" }} />
                        <Bar dataKey="expense" fill={EXPENSE_COLOR} radius={[4, 4, 0, 0]} name="expense" maxBarSize={40} />
                        <ReferenceLine y={0} stroke="#cbd5e1" />
                        <Bar dataKey="received" name="received" maxBarSize={40} radius={[4, 4, 0, 0]} fill={MONEY_IN_COLOR} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}

                {/* Task 17.4 — permanent note on what the two views count: ยอดขาย
                    (invoices issued, by issue date) vs รายรับ (money collected, by the
                    day it was paid), and the two different meanings of "ต้นทุน".
                    Lives outside the loading branch so it is always on screen, in BOTH
                    views: no tooltip, no popover, no accordion, no `hidden`/`sm:block`, no
                    truncate. Five short lines (round 2): a swatch of the series colour
                    starts each line that names a series, so the words can stay ink; each
                    says which view it belongs to. */}
                <section data-testid="chart-note" aria-labelledby="chart-note-title" className="mt-6 pt-4 border-t border-gray-100">
                  <h3 id="chart-note-title" className="text-xs font-semibold text-gray-600">หมายเหตุ</h3>
                  <ul className="mt-2 space-y-1.5 text-xs leading-relaxed text-gray-500">
                    <li className="flex items-start gap-2">
                      <span className="mt-1"><SeriesSwatch color={MONEY_IN_COLOR} /></span>
                      <span>“ยอดขาย” (มุมมอง ยอดขาย & ต้นทุน) — ใบแจ้งหนี้ที่ออกแล้ว นับตามวันที่ออกใบ</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="mt-1"><SeriesSwatch color={MONEY_IN_COLOR} /></span>
                      <span>“รายรับ” (มุมมอง รายรับ & รายจ่าย) — เงินที่เก็บได้จริง นับตามวันที่รับเงิน ก่อน VAT นับรวมส่วนที่ลูกค้าหัก ณ ที่จ่าย รวมเงินมัดจำ และหักเงินที่คืนลูกค้า ใบที่ยังไม่ได้เก็บเงินจึงยังไม่นับ</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="mt-1"><SeriesSwatch color={COST_COLOR} /></span>
                      <span>“ต้นทุนสินค้า” (มุมมอง ยอดขาย & ต้นทุน) — ต้นทุนทั้งหมดที่กรอกไว้ในยอดขาย (ราคาทุนสินค้า ค่ารถ ค่าขนส่ง ค่าคอมมิชชั่น ฯลฯ)</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="mt-1"><SeriesSwatch color={EXPENSE_COLOR} /></span>
                      <span>“รายจ่าย” (มุมมอง รายรับ & รายจ่าย) — ต้นทุนสินค้า รวมกับรายจ่ายบริษัท (ค่าเช่า เงินเดือน ค่าน้ำ-ค่าไฟ)</span>
                    </li>
                    <li>ตัวเลขสองมุมมองจึงไม่เท่ากันเป็นปกติ</li>
                  </ul>
                </section>
              </div>

              {/* Category Pie Chart */}
              <div className="bg-white rounded-2xl p-6 shadow-sm border border-gray-100">
                <h2 className="text-lg font-bold text-gray-800 mb-4">สัดส่วนตามหมวดหมู่</h2>
                {loading ? (
                  <div className="h-64 bg-gray-100 rounded-xl animate-pulse" />
                ) : loadError ? (
                  <LoadFailed tall />
                ) : (
                  <CategoryShareChart items={data?.revenueByCategory ?? []} />
                )}
              </div>
            </div>

            {/* ── Customer POs received in the period (the owner, 2026-11-20) ───
                Counted the day a PO is received, by its PO date, before delivery or
                payment — and never in the sales figures, which count when invoiced. */}
            {/* (not before the address is read: it asks for its own period on arrival) */}
            {accountingOn && addressRead && <OrdersChartSection periodType={periodType} range={periodRange} label={shownPeriodLabel} />}

            {/* ── Backlog: customer POs not delivered yet (§8g, step 5) ─────────
                As of today, whatever the period above, and never in its figures —
                a PO becomes sales delivery by delivery, when each is invoiced. Read
                once by the page (useBacklog), shared with the big card above. */}
            {accountingOn && <BacklogSection state={backlog.state} onRetry={backlog.retry} />}
          </div>

          <div role="tabpanel" id={panelIdOf("ranking")} aria-labelledby={tabIdOf("ranking")} hidden={activeTab !== "ranking"}>
            {/* ── Top Products + Top Customers ────────────────────────────────── */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-8">
              {/* Top Products */}
              <div className="bg-white rounded-2xl p-6 shadow-sm border border-gray-100">
                <h2 className="text-lg font-bold text-gray-800 mb-4">สินค้าขายดี 10 อันดับแรก</h2>
                {loading ? (
                  <div className="space-y-3">{Array.from({ length: 5 }).map((_, i) => (
                    <div key={i} className="flex gap-3 animate-pulse">
                      <div className="h-5 w-8 bg-gray-200 rounded" />
                      <div className="h-5 flex-1 bg-gray-200 rounded" />
                      <div className="h-5 w-24 bg-gray-200 rounded" />
                    </div>
                  ))}</div>
                ) : data && data.topProducts.length > 0 ? (
                  <div className="space-y-2">
                    {/* A row is a button — hover shows it can be opened, and the
                        keyboard can reach it — in place of a "(คลิกเพื่อดู/แก้ไข)"
                        note in the heading. */}
                    {data.topProducts.map((p, i) => (
                      <button key={p.id} type="button" onClick={() => handleProductClick(p)} className="group w-full text-left flex items-center gap-3 p-2 rounded-xl hover:bg-orange-50/60 focus-visible:bg-orange-50/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-200 cursor-pointer transition-colors">
                        <span className="w-7 h-7 rounded-full bg-[var(--brand-peach)] text-[var(--brand-orange-text)] flex items-center justify-center text-xs font-bold shrink-0">{i + 1}</span>
                        <span className="block flex-1 min-w-0">
                          <span className="block text-sm font-medium text-gray-800 truncate">{displayText(p.name)}</span>
                          <span className="block text-xs text-gray-400">{p.qty} เครื่อง · {p.deals} ดีล</span>
                        </span>
                        <span className="block text-right shrink-0">
                          <span className="block text-sm font-semibold text-gray-800">฿{fmt(p.revenue)}</span>
                          <span className="block text-xs text-gray-400">{p.percentage}%</span>
                        </span>
                        <span aria-hidden="true" className="shrink-0 text-gray-300 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity">›</span>
                      </button>
                    ))}
                  </div>
                ) : (
                  loadError ? <LoadFailed /> : <div className="text-center text-gray-400 py-8 text-sm">ยังไม่มีข้อมูล</div>
                )}
              </div>

              {/* Top Customers */}
              <div className="bg-white rounded-2xl p-6 shadow-sm border border-gray-100">
                <h2 className="text-lg font-bold text-gray-800 mb-4">ลูกค้ายอดซื้อสูงสุด 10 อันดับแรก</h2>
                {loading ? (
                  <div className="space-y-3">{Array.from({ length: 5 }).map((_, i) => (
                    <div key={i} className="flex gap-3 animate-pulse">
                      <div className="h-5 w-8 bg-gray-200 rounded" />
                      <div className="h-5 flex-1 bg-gray-200 rounded" />
                      <div className="h-5 w-24 bg-gray-200 rounded" />
                    </div>
                  ))}</div>
                ) : data && data.topCustomers.length > 0 ? (
                  <div className="space-y-2">
                    {data.topCustomers.map((c, i) => (
                      <button key={c.id} type="button" onClick={() => handleCustomerClick(c)} className="group w-full text-left flex items-center gap-3 p-2 rounded-xl hover:bg-orange-50/60 focus-visible:bg-orange-50/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-200 cursor-pointer transition-colors">
                        <span className="w-7 h-7 rounded-full bg-[var(--brand-peach)] text-[var(--brand-orange-text)] flex items-center justify-center text-xs font-bold shrink-0">{i + 1}</span>
                        <span className="block flex-1 min-w-0">
                          <span className="block text-sm font-medium text-gray-800 truncate">{c.name}</span>
                          <span className="block text-xs text-gray-400">{c.deals} ดีล</span>
                        </span>
                        <span className="block text-right shrink-0">
                          <span className="block text-sm font-semibold text-gray-800">฿{fmt(c.revenue)}</span>
                          <span className="block text-xs text-gray-400">{c.percentage}%</span>
                        </span>
                        <span aria-hidden="true" className="shrink-0 text-gray-300 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity">›</span>
                      </button>
                    ))}
                  </div>
                ) : (
                  loadError ? <LoadFailed /> : <div className="text-center text-gray-400 py-8 text-sm">ยังไม่มีข้อมูล</div>
                )}
              </div>
            </div>

            {/* ── Salesperson Leaderboard ──────────────────────────────────────── */}
            <div className="bg-white rounded-2xl p-6 shadow-sm border border-gray-100 mb-8">
              <div className="flex justify-between items-center mb-4">
                <h2 className="text-lg font-bold text-gray-800">ผลงานทีมขาย</h2>
              </div>
              {loading ? (
                <div className="space-y-4">{Array.from({ length: 3 }).map((_, i) => (
                  <div key={i} className="flex gap-4 animate-pulse">
                    <div className="h-6 w-40 bg-gray-200 rounded" />
                    <div className="h-6 flex-1 bg-gray-200 rounded" />
                    <div className="h-6 w-24 bg-gray-200 rounded" />
                  </div>
                ))}</div>
              ) : data && data.salespersonLeaderboard.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full">
                    <thead>
                      <tr className="text-left text-xs font-medium text-gray-400 uppercase tracking-wider">
                        <th className="pb-3 pr-4">#</th>
                        <th className="pb-3 pr-4">เซลล์</th>
                        <th className="pb-3 pr-4 text-right">ยอดขาย</th>
                        <th className="pb-3 pr-4 text-right">ดีล</th>
                        <th className="pb-3 pr-4 text-right">สัดส่วน</th>
                        <th className="pb-3 text-right">เฉลี่ย/ดีล</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.salespersonLeaderboard.map((s, i) => (
                        <tr
                          key={s.id}
                          onClick={() => handleSalespersonClick(s)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              handleSalespersonClick(s);
                            }
                          }}
                          tabIndex={0}
                          aria-label={`ดูประวัติการขายของ ${s.name}`}
                          className="group border-t border-gray-50 hover:bg-orange-50/60 focus-visible:bg-orange-50/60 focus-visible:outline-none cursor-pointer transition-colors"
                        >
                          <td className="py-3 pr-4">
                            <div className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold ${i < 3 ? "bg-[var(--brand-peach)] text-[var(--brand-orange-text)]" : "bg-gray-100 text-gray-500"}`}>{i + 1}</div>
                          </td>
                          <td className="py-3 pr-4 font-medium text-gray-800 flex items-center gap-2">
                            {s.name}
                        
                          </td>
                          <td className="py-3 pr-4 text-right font-semibold text-gray-800">฿{fmt(s.revenue)}</td>
                          <td className="py-3 pr-4 text-right text-gray-600">{s.deals}</td>
                          <td className="py-3 pr-4 text-right">
                            <div className="flex items-center justify-end gap-2">
                              <div className="w-16 h-2 bg-gray-100 rounded-full overflow-hidden">
                                <div className="h-full rounded-full" style={{ width: `${Math.min(s.percentage, 100)}%`, backgroundColor: MONEY_IN_COLOR }} />
                              </div>
                              <span className="text-sm text-gray-600">{s.percentage}%</span>
                            </div>
                          </td>
                          <td className="py-3 text-right text-sm text-gray-500 whitespace-nowrap">
                            ฿{fmt(s.avgDealSize)}
                            <span aria-hidden="true" className="ml-2 text-gray-300 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity">›</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                loadError ? <LoadFailed /> : <div className="text-center text-gray-400 py-8 text-sm">ยังไม่มีข้อมูล</div>
              )}
            </div>

          </div>

          <div role="tabpanel" id={panelIdOf("records")} aria-labelledby={tabIdOf("records")} hidden={activeTab !== "records"}>
            {/* ── The old hand-typed sales: the owner's one-time clean-up (§8f) ──
                Drawn only while there are some (and the server lets this admin see
                them — 2FA on); its delete refreshes the figures and the list below. */}
            {isAccountingEnabled() && (
              <ManualSalesCleanup
                showToast={showToast}
                onPurged={() => {
                  void fetchDashboard();
                  void fetchRecords();
                }}
              />
            )}

            {/* ── Sales Records Table ──────────────────────────────────────────── */}
            <SalesTable
                cutOff={cutOff}
                openingId={opening?.id ?? null}
                load={recordsLoad}
                onRetry={() => {
                  setRecordsLoad({ status: "loading" });
                  void fetchRecords();
                }}
                records={visibleRecords}
                periodLabel={shownPeriodLabel}
                scope={recordScope}
                onScopeChange={setRecordScope}
                focus={recordFocus}
                onClearFocus={() => setRecordFocus(null)}
                recordSearch={recordSearch}
                setRecordSearch={setRecordSearch}
                onView={handleView}
                onEdit={handleEdit}
                onDelete={handleDelete}
            />
          </div>
        </div>
      </div>

      {/* A sale being fetched to view or edit — said where the eye is, over everything. */}
      {opening && (
        <div role="status" aria-live="polite" data-testid="opening-sale" className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[120] flex items-center gap-2 rounded-full bg-gray-900/90 px-4 py-2 text-sm text-white shadow-lg">
          <Spinner className="h-4 w-4 text-white" />
          {opening.kind === "edit" ? "กำลังโหลดรายการขายเพื่อแก้ไข…" : "กำลังเปิดรายการขาย…"}
        </div>
      )}

      {/* ── View Sales Record Modal ─────────────────────────────────── */}
      {viewingRecord && (
        <ViewRecordModal
          record={viewingRecord}
          onClose={() => setViewingRecord(null)}
          onEdit={handleEdit}
        />
      )}

      {/* ── Add/Edit Sales Record Modal ─────────────────────────────────── */}
      {showForm && (
        <SaleFormShell
          title={editingId ? "แก้ไขรายการ" : "บันทึกยอดขาย"}
          dirty={formDirty}
          busy={isSaving || checkingSerials}
          onClose={closeSaleForm}
          interceptEscape={interceptFormEscape}
          summary={
            billRevenue > 0 || billCost > 0 ? (
              <div role="group" aria-label="ยอดของบิลนี้" className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm tabular-nums" data-testid="sale-form-summary">
                <span>ยอดขาย <span className="font-semibold text-gray-800">฿{fmtDec(billRevenue)}</span></span>
                <span>ต้นทุน <span className="font-semibold text-gray-800">฿{fmtDec(billCost)}</span></span>
                <span>กำไร <span className={`font-bold ${formProfit >= 0 ? "text-emerald-700" : "text-red-600"}`}>฿{fmtDec(formProfit)}</span></span>
                <span className={`px-2 py-0.5 rounded-full text-xs font-bold ${formMargin >= 20 ? "bg-emerald-100 text-emerald-700" : formMargin >= 10 ? "bg-amber-100 text-amber-700" : formMargin >= 0 ? "bg-red-100 text-red-700" : "bg-red-600 text-white"}`}>
                  อัตรากำไร {formMargin}%
                </span>
              </div>
            ) : null
          }
          notice={
            liveProblems && liveProblems.missing.length > 0 ? (
              <p role="alert" data-testid="sale-form-missing" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                {`กรุณากรอก: ${liveProblems.missing.join(", ")}`}
              </p>
            ) : null
          }
          actions={
            <button onClick={handleSave} disabled={isSaving || checkingSerials} className="px-5 py-2.5 bg-[var(--brand-orange)] text-[var(--brand-navy)] rounded-xl font-semibold hover:bg-[var(--brand-orange-hover)] transition-all text-sm disabled:opacity-50">
              {isSaving ? "กำลังบันทึก..." : checkingSerials ? "กำลังตรวจสอบหมายเลขซีเรียล..." : editingId ? "บันทึกการแก้ไข" : "บันทึกยอดขาย"}
            </button>
          }
        >
              {/* Item 9: the form in sections — what was sold, to whom, what it
                  cost, its documents, its warranty — headings over the fields. */}
              <h3 className="text-xs font-bold uppercase tracking-wide text-gray-500">ข้อมูลการขาย</h3>
              {/* A sale a document (an invoice) made: say so, once, at the top.
                  The multi-line notice below would tell the admin to delete the
                  sale and rebuild it from the quotation — wrong for an invoice's
                  sale, so it gives way to this one. */}
              {accountingLock && <SaleAccountingLockNotice doc={accountingLock} />}
              <fieldset disabled={accountingLock !== null} className="contents">
              <div className="flex items-center gap-6 pb-2">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="radio" name="saleType" value="equipment" checked={form.saleType === "equipment"} onChange={(e) => { const v = e.target.value; setForm(prev => ({ ...prev, saleType: v })); }} className="w-4 h-4 text-orange-600 accent-[var(--brand-orange)] focus:ring-orange-500" />
                  <span className="text-sm font-semibold text-gray-800">💻 ขายเครื่อง</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="radio" name="saleType" value="service" checked={form.saleType === "service"} onChange={(e) => { const v = e.target.value; setForm(prev => ({ ...prev, saleType: v })); }} className="w-4 h-4 text-orange-600 accent-[var(--brand-orange)] focus:ring-orange-500" />
                  <span className="text-sm font-semibold text-gray-800">🔧 ขายงานบริการ</span>
                </label>
              </div>
              </fieldset>
              <fieldset disabled={accountingLock !== null} className="contents">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-1.5">วันที่ขาย <span className="text-red-500">*</span></label>
                  <DatePicker
                      selected={form.saleDate ? new Date(form.saleDate) : null}
                      onChange={(date) => { const v = date ? toLocalDateString(date) : ""; setForm(prev => ({ ...prev, saleDate: v })); }}
                      className={`w-full px-4 py-2.5 border rounded-xl text-sm focus:outline-none focus:ring-2 transition-all disabled:bg-gray-100 disabled:text-gray-500 ${fieldErrors.saleDate ? "border-red-500 bg-red-50 focus:border-red-500 focus:ring-red-200 error-border" : "bg-gray-50 border-gray-200 focus:ring-orange-500/20 focus:border-orange-500"}`}
                    />
                </div>
                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-1.5">เซลล์</label>
                  <SearchableDropdown options={salespersonOptions} value={form.salespersonId} onChange={(v) => setForm(prev => ({ ...prev, salespersonId: v }))} placeholder="เลือกเซลล์..." />
                </div>
              </div>
              </fieldset>

              <h3 className="pt-3 border-t border-gray-100 text-xs font-bold uppercase tracking-wide text-gray-500">สินค้าและลูกค้า</h3>
              {/* ── Quotation picker (tasks 10-11) ─────────────────────────
                  Replaces the old plain "อ้างอิงใบเสนอราคา" text input, which
                  it still contains and keeps editable when no quotation is
                  picked (task 10.3). It also OWNS the ลูกค้า/บริษัท dropdowns
                  while it is on screen (auto-fill markers + inline create), so
                  the form's own copies below are rendered only when it is not.
                  Editing an existing record keeps the plain input and the
                  original ลูกค้า/บริษัท fields, exactly as today. */}
              {quotationEnabled && (
                <QuotationPickerSection
                  quotationId={quotationId}
                  quotationRef={form.quotationRef}
                  customerId={form.customerId}
                  companyId={form.companyId}
                  customers={customers}
                  companies={companies}
                  linesDirty={linesDirty}
                  disabled={isSaving}
                  onQuotationRefChange={(v) => setForm(prev => ({ ...prev, quotationRef: v }))}
                  onQuotationSelect={handleQuotationSelect}
                  onCustomerChange={(v) => {
                    const c = customers.find((x) => x.id === v);
                    setForm(prev => ({ ...prev, customerId: v, companyId: c?.companyId || prev.companyId }));
                  }}
                  onCompanyChange={(v) => setForm(prev => ({ ...prev, companyId: v }))}
                  onCustomerCreated={(c) =>
                    setCustomers(prev => [
                      { id: c.id, name: c.name, companyId: c.companyId || "", companyName: c.companyName },
                      ...prev,
                    ])
                  }
                  onCompanyCreated={(c) => setCompanies(prev => [{ id: c.id, name: c.name }, ...prev])}
                />
              )}

              {/* ── Line items of the picked quotation (task 12) ───────────── */}
              {quotationPicked && (
                <QuotationLineItemsEditor
                  lines={lines}
                  onLinesChange={handleLinesChange}
                  products={products}
                  warrantyTerms={quotationWarrantyTerms}
                  quotationRef={form.quotationRef}
                  submitAttempted={submitAttempted}
                  disabled={isSaving || checkingSerials}
                  onRequestSelectSoldLine={handleRequestSelectSoldLine}
                  onReport={handleReport}
                />
              )}

              {multiLineBill && !accountingLock && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-sm text-amber-900">
                  <p className="font-bold">ใบขายนี้มีสินค้า {editingLineCount} รายการ</p>
                  <p className="mt-1 leading-relaxed">
                    ช่องสินค้า จำนวน ราคาต่อหน่วย และยอดรวม จึงถูกล็อกไว้ — ฟอร์มนี้แก้ได้ครั้งละ 1 สินค้า
                    ถ้าแก้จากที่นี่ ยอดขายรวมจะไม่ตรงกับรายการสินค้าในบิล
                    กดลูกศร ▸ หน้าแถวในตาราง &quot;รายการขาย&quot; เพื่อดูรายการสินค้าทั้งหมดของบิลนี้
                    ถ้าต้องแก้จำนวน ราคา หรือตัวสินค้า ให้ลบใบขายนี้แล้วสร้างใหม่จากใบเสนอราคาเดิม
                    ส่วนวันที่ขาย ลูกค้า เลขที่ PO / ใบแจ้งหนี้ / ใบส่งของ / ใบเสร็จ การรับประกัน และหมายเหตุ แก้ได้ตามปกติ
                  </p>
                </div>
              )}

              {/* The flat single-product fields. They stay exactly as they were
                  and drive the save whenever no quotation line is in play —
                  except on a multi-line bill or a sale a document made, where
                  they are locked (see `lockMoneyFields`). `<fieldset disabled>` is how this project
                  disables a SearchableDropdown, and it carries to the plain
                  inputs in the same block for free. */}
              {!linesActive && (
              <fieldset disabled={lockMoneyFields} className="contents">
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1.5">สินค้าจากระบบ</label>
                <SearchableDropdown
                  options={productOptions}
                  value={form.productId}
                  onChange={(v) => {
                    const p = products.find((x) => x.id === v);
                    setForm(prev => ({ ...prev, productId: v, productName: p ? stripHtml(p.title_th) : prev.productName, categoryId: p?.categoryId ?? null }));
                  }}
                  placeholder="เลือกสินค้าจากแคตตาล็อก (หรือพิมพ์ชื่อด้านล่าง)..."
                />
              </div>
              </fieldset>
              )}

              {!linesActive && (
              <fieldset disabled={lockMoneyFields} className="contents">
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1.5">ชื่อสินค้าที่แสดง <span className="text-red-500">*</span></label>
                <input
                  type="text"
                  required
                  value={form.productName}
                  onChange={(e) => { const v = e.target.value; setForm(prev => ({ ...prev, productName: v })); }}
                  placeholder="ชื่อเครื่อง / สินค้า / บริการ"
                  className={`w-full px-3 py-2.5 border rounded-xl text-sm focus:ring-2 outline-none disabled:bg-gray-100 disabled:text-gray-500 ${fieldErrors.productName ? "border-red-500 bg-red-50 focus:border-red-500 focus:ring-red-200 error-border" : "border-gray-200 focus:ring-orange-200 focus:border-orange-400"}`}
                />
              </div>
              </fieldset>
              )}

              {!quotationEnabled && (
              <fieldset disabled={accountingLock !== null} className="contents">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-1.5">ลูกค้า</label>
                  <SearchableDropdown
                    options={customerOptions}
                    value={form.customerId}
                    onChange={(v) => {
                      const c = customers.find((x) => x.id === v);
                      setForm(prev => ({ ...prev, customerId: v, companyId: c?.companyId || prev.companyId }));
                    }}
                    placeholder="เลือกลูกค้า..."
                  />
                </div>
                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-1.5">บริษัท</label>
                  <SearchableDropdown options={companyOptions} value={form.companyId} onChange={(v) => setForm(prev => ({ ...prev, companyId: v }))} placeholder="เลือกบริษัท..." />
                </div>
              </div>
              </fieldset>
              )}

              {!linesActive && (
              <fieldset disabled={lockMoneyFields} className="contents">
              <div className="grid grid-cols-3 gap-4">
                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-1.5">จำนวน <span className="text-red-500">*</span></label>
                  <input
                    type="number"
                    min={1}
                    step={1}
                    value={form.qty || ""}
                    onChange={(e) => {
                      const val = e.target.value;
                      const q = val === "" ? 0 : Math.max(0, parseInt(val, 10) || 0);
                      setForm(prev => ({ ...prev, qty: q, totalAmount: q * prev.unitPrice }));
                    }}
                    onWheel={(e) => e.currentTarget.blur()}
                    placeholder="1"
                    className={`w-full px-3 py-2.5 border rounded-xl text-sm focus:ring-2 outline-none disabled:bg-gray-100 disabled:text-gray-500 ${fieldErrors.qty ? "border-red-500 bg-red-50 focus:border-red-500 focus:ring-red-200 error-border" : "border-gray-200 focus:ring-orange-200 focus:border-orange-400"}`}
                  />
                </div>
                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-1.5">ราคาต่อหน่วย (฿) <span className="text-red-500">*</span></label>
                  <FormattedNumberInput
                    value={form.unitPrice || 0}
                    onChange={(val) => {
                      const p = val;
                      setForm(prev => ({ ...prev, unitPrice: p, totalAmount: (prev.qty || 1) * p }));
                    }}
                    placeholder="0"
                    className={`w-full px-3 py-2.5 border rounded-xl text-sm focus:ring-2 outline-none font-medium text-gray-800 disabled:bg-gray-100 disabled:text-gray-500 ${fieldErrors.unitPrice ? "border-red-500 bg-red-50 focus:border-red-500 focus:ring-red-200 error-border" : "border-gray-200 focus:ring-orange-200 focus:border-orange-400"}`}
                  />
                </div>
                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-1.5">ยอดรวม (฿)</label>
                  <FormattedNumberInput
                    value={form.totalAmount || 0}
                    onChange={(val) => {
                      setForm(prev => ({ ...prev, totalAmount: val }));
                    }}
                    placeholder="0"
                    className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-orange-200 focus:border-orange-400 outline-none bg-gray-50 font-semibold text-gray-800 disabled:text-gray-500"
                  />
                </div>
              </div>
              </fieldset>
              )}

              <h3 className="pt-3 border-t border-gray-100 text-xs font-bold uppercase tracking-wide text-gray-500">ต้นทุน</h3>
              {/* ── Cost Calculator ──────────────────────────────────── */}
              <div className="border border-dashed border-orange-300 rounded-xl bg-orange-50/50 p-4">
                <div className="flex justify-between items-center mb-3">
                  <button
                    type="button"
                    onClick={() => { setShowCostCalc(!showCostCalc); if (!showCostCalc && costItems.length === 0) addLocalCostItem(); }}
                    className="text-sm font-semibold text-[var(--brand-orange-text)] hover:underline flex items-center gap-1.5"
                  >
                    💰 {showCostCalc ? "ซ่อน" : "เปิด"} ตัวช่วยคำนวณต้นทุน
                  </button>
                  {/* The profit and margin are in the footer now — always in sight (item 9). */}
                </div>

                {/* On a line-item bill the product cost is entered per line, so
                    this sheet is for the bill-level extras only. Sending a
                    bill-level ต้นทุนสินค้า as well would be a second, unsplittable
                    number for the same money — the API refuses it, so the type is
                    removed from the list here instead. */}
                {linesActive && (
                  <div className="mb-3 rounded-lg border border-orange-200 bg-white px-3 py-2 text-xs text-gray-700">
                    ต้นทุนสินค้าของบิลนี้กรอกที่ช่อง «ต้นทุนสินค้า» ของแต่ละรายการด้านบนแล้ว
                    (รวม ฿{fmtDec(lineSummaryCost)}) — ตารางนี้ใช้สำหรับค่าใช้จ่ายอื่นของใบขาย เช่น ค่ารถ ค่าขนส่ง ค่าคอมมิชชั่น
                  </div>
                )}

                {showCostCalc && (
                  <div className="space-y-2">
                    {costItems.map((ci, idx) => (
                      <div key={idx} className="flex gap-2 items-start">
                        <SearchableDropdown
                          options={costTypeOptions}
                          value={ci.costType}
                          onChange={(v) => updateLocalCostItem(idx, "costType", v)}
                          placeholder="เลือกประเภท..."
                          className="w-44 shrink-0"
                          buttonClassName={`h-[38px] ${linesActive && ci.costType === "product_cost" ? "border-red-500 bg-red-50 error-border" : "border-gray-200"}`}
                        />
                        <input
                          type="text"
                          value={ci.label}
                          onChange={(e) => updateLocalCostItem(idx, "label", e.target.value)}
                          placeholder="รายละเอียด (เช่น ค่ารถไปส่ง)"
                          className="flex-1 px-3 py-2 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-orange-200 outline-none"
                        />
                        <FormattedNumberInput
                          value={ci.amount || 0}
                          onChange={(val) => updateLocalCostItem(idx, "amount", val)}
                          placeholder="0"
                          className={`w-28 px-3 py-2 border rounded-lg text-sm text-right font-medium outline-none ${costSubmitError && (!ci.amount || ci.amount <= 0) ? "border-red-400 bg-red-50 focus:ring-2 focus:ring-red-200 error-border" : "border-gray-200 focus:ring-2 focus:ring-orange-200"}`}
                        />
                        <button
                          type="button"
                          onClick={() => removeLocalCostItem(idx)}
                          className="p-2 text-gray-400 hover:text-red-500 transition-colors shrink-0"
                          title="ลบรายการ"
                        >
                          ✕
                        </button>
                      </div>
                    ))}
                    {linesActive && costItems.some(ci => ci.costType === "product_cost") && (
                      <p className="text-xs text-red-600 font-semibold">
                        มีรายการประเภท «ต้นทุนสินค้า» อยู่ในตารางนี้ —
                        กรุณาเปลี่ยนประเภทหรือลบรายการนั้นทิ้ง แล้วกรอกต้นทุนสินค้าที่แต่ละรายการสินค้าด้านบนแทน
                      </p>
                    )}
                    <div className="flex justify-between items-center pt-2">
                      <button
                        type="button"
                        onClick={addLocalCostItem}
                        className="text-sm text-[var(--brand-orange-text)] hover:underline font-medium"
                      >
                        + เพิ่มรายการต้นทุน
                      </button>
                      <div className="text-sm font-semibold text-gray-700">
                        รวมต้นทุน{linesActive ? "อื่น" : ""}: <span className="text-gray-900">฿{fmtDec(costTotal)}</span>
                        {linesActive && (
                          <span className="text-gray-500 font-normal"> · รวมทั้งบิล ฿{fmtDec(billCost)}</span>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <h3 className="pt-3 border-t border-gray-100 text-xs font-bold uppercase tracking-wide text-gray-500">เอกสารอ้างอิง</h3>
              <div className={`grid gap-4 ${quotationEnabled ? "grid-cols-1" : "grid-cols-2"}`}>
                {/* When the picker is on screen it owns this field (it keeps the
                    same free-text input, always editable — task 10.3). */}
                {!quotationEnabled && (
                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-1.5">อ้างอิงใบเสนอราคา</label>
                  <input type="text" value={form.quotationRef} onChange={(e) => { const v = e.target.value; setForm(prev => ({ ...prev, quotationRef: v })); }} placeholder="เลขที่ใบเสนอราคา"
                    className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-orange-200 focus:border-orange-400 outline-none" />
                </div>
                )}
                <fieldset disabled={accountingLock !== null} className="contents">
                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-1.5">อ้างอิงใบ PO <span className="text-red-500">*</span></label>
                  <input type="text" value={form.poRef} onChange={(e) => { const v = e.target.value; setForm(prev => ({ ...prev, poRef: v })); }} placeholder="เลขที่ใบ PO"
                    className={`w-full px-3 py-2.5 border rounded-xl text-sm focus:ring-2 outline-none disabled:bg-gray-100 disabled:text-gray-500 ${fieldErrors.poRef ? "border-red-500 bg-red-50 focus:border-red-500 focus:ring-red-200 error-border" : "border-gray-200 focus:ring-orange-200 focus:border-orange-400"}`} />
                </div>
                </fieldset>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-1.5">อ้างอิงใบส่งสินค้า</label>
                  <input type="text" value={form.deliveryRef} onChange={(e) => { const v = e.target.value; setForm(prev => ({ ...prev, deliveryRef: v })); }} placeholder="เลขที่ใบส่งสินค้า"
                    className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-orange-200 focus:border-orange-400 outline-none" />
                </div>
                <fieldset disabled={accountingLock !== null} className="contents">
                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-1.5">อ้างอิงใบแจ้งหนี้</label>
                  <input type="text" value={form.invoiceRef} onChange={(e) => { const v = e.target.value; setForm(prev => ({ ...prev, invoiceRef: v })); }} placeholder="เลขที่ใบแจ้งหนี้"
                    className={`w-full px-3 py-2.5 border rounded-xl text-sm focus:ring-2 outline-none disabled:bg-gray-100 disabled:text-gray-500 ${fieldErrors.invoiceRef ? "border-red-500 bg-red-50 focus:border-red-500 focus:ring-red-200 error-border" : "border-gray-200 focus:ring-orange-200 focus:border-orange-400"}`} />
                </div>
                </fieldset>
                <fieldset disabled={accountingLock !== null} className="contents">
                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-1.5">อ้างอิงใบเสร็จ</label>
                  <input type="text" value={form.receiptRef} onChange={(e) => { const v = e.target.value; setForm(prev => ({ ...prev, receiptRef: v })); }} placeholder="เลขที่ใบเสร็จ"
                    className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-orange-200 focus:border-orange-400 outline-none disabled:bg-gray-100 disabled:text-gray-500" />
                </div>
                </fieldset>
              </div>

              {/* Bill-level warranty + serials: replaced by the per-machine rows
                  of the line editor whenever a quotation line is in play. */}
              {!linesActive && form.saleType === "equipment" && (
                <h3 className="pt-3 border-t border-gray-100 text-xs font-bold uppercase tracking-wide text-gray-500">การรับประกัน</h3>
              )}
              {!linesActive && form.saleType === "equipment" && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-semibold text-gray-700 mb-1.5">วันเริ่มรับประกัน <span className="text-red-500">*</span></label>
                    <DatePicker
                      selected={form.warrantyStartDate ? new Date(form.warrantyStartDate) : null}
                      onChange={(date) => { const v = date ? toLocalDateString(date) : ""; setForm(prev => ({ ...prev, warrantyStartDate: v })); }}
                      placeholderText="ไม่ระบุ"
                      isClearable
                      className={`w-full px-4 py-2.5 border rounded-xl text-sm focus:outline-none focus:ring-2 transition-all ${fieldErrors.warrantyStartDate ? "border-red-500 bg-red-50 focus:border-red-500 focus:ring-red-200 error-border" : "bg-gray-50 border-gray-200 focus:ring-orange-500/20 focus:border-orange-500"}`}
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-semibold text-gray-700 mb-1.5">วันหมดรับประกัน <span className="text-red-500">*</span></label>
                    <DatePicker
                      selected={form.warrantyEndDate ? new Date(form.warrantyEndDate) : null}
                      onChange={(date) => { const v = date ? toLocalDateString(date) : ""; setForm(prev => ({ ...prev, warrantyEndDate: v })); }}
                      placeholderText="ไม่ระบุ"
                      isClearable
                      className={`w-full px-4 py-2.5 border rounded-xl text-sm focus:outline-none focus:ring-2 transition-all ${fieldErrors.warrantyEndDate ? "border-red-500 bg-red-50 focus:border-red-500 focus:ring-red-200 error-border" : "bg-gray-50 border-gray-200 focus:ring-orange-500/20 focus:border-orange-500"}`}
                    />
                  </div>
                </div>
              )}

              {!linesActive && form.saleType === "equipment" && form.qty > 0 && (
                <div className="p-5 bg-gray-50 border border-gray-100 rounded-2xl">
                  {/* Report 7 — the flat form's serials are OPTIONAL too. The
                      red `*` outlived the rule it advertised: nothing in
                      `runSave` and nothing in POST /api/admin/sales blocks a
                      blank serial any more, so the marker was promising a
                      refusal that never comes. Same wording as the line editor,
                      including the consequence the admin is meant to weigh. */}
                  <label className="block text-sm font-semibold text-gray-700 mb-1">
                    หมายเลขซีเรียล{" "}
                    <span className="font-normal text-gray-400">(ใส่ทีหลังได้)</span>
                  </label>
                  <p className="text-xs text-gray-500 mb-3">
                    ยังไม่มีเลขเครื่องในมือ เว้นว่างไว้ก่อนแล้วบันทึกได้เลย —
                    เครื่องที่ยังไม่มีหมายเลขซีเรียลจะไปรออยู่ในหน้า «แจ้งเตือน»
                    หัวข้อ «ข้อมูลไม่ครบ» จนกว่าจะกลับมาใส่ให้
                  </p>
                  {editingId && form.loadedEquipments.length > 0 && (
                    <p className="text-xs text-gray-500 mb-3">
                      แต่ละช่องผูกกับ «เครื่องเดิม» ที่ระบุไว้ใต้ช่องนั้นแล้ว —
                      ประวัติซ่อม/สอบเทียบของเครื่องจะไม่สลับกัน แม้จะยังไม่มีหมายเลขซีเรียล
                    </p>
                  )}
                  {/* The sale form holds ONE product and ONE warranty pair. On a
                      bill whose machines are not all the same รุ่น the server
                      deliberately leaves each machine's model and warranty dates
                      alone rather than stamping the main line's over a different
                      machine — so saying so here is the difference between a
                      documented rule and an edit that silently does nothing. */}
                  {editingId && isMixedModelBill(form.loadedEquipments) && (
                    <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 mb-3">
                      ใบขายนี้มีเครื่องหลายรุ่นในบิลเดียว — การแก้ «สินค้า» และ «วันที่รับประกัน»
                      ด้านบนจะ<strong>ไม่</strong>ถูกเขียนทับลงเครื่องแต่ละเครื่อง
                      (กันไม่ให้เครื่องคนละรุ่นได้รุ่น/วันประกันผิด) ช่องหมายเลขซีเรียล
                      ด้านล่างยังบันทึกได้ตามปกติ ถ้าต้องแก้รุ่นหรือวันประกันของเครื่องใดเครื่องหนึ่ง
                      ให้แก้รายเครื่องที่หน้า «ลูกค้า → อุปกรณ์»
                    </p>
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {Array.from({ length: Math.min(form.qty, 50) }).map((_, i) => {
                      // Which physical machine this box is bound to. Without
                      // this line two blank-serial machines print identically
                      // and the admin has no way to tell which box is which.
                      const loaded = form.loadedEquipments[i];
                      return (
                      <div key={i} className="bg-white p-2 rounded-xl border border-gray-200">
                        <div className="flex items-center gap-3">
                          <span className="text-xs text-gray-500 font-bold bg-gray-100 px-2 py-1 rounded-md shrink-0">#{i + 1}</span>
                          <input
                            type="text"
                            value={(form.serialNumbers && form.serialNumbers[i]) || ""}
                            onChange={(e) => {
                              const val = e.target.value;
                              setForm(prev => {
                                const newSn = [...(prev.serialNumbers || [])];
                                newSn[i] = val;
                                return { ...prev, serialNumbers: newSn };
                              });
                            }}
                            placeholder="หมายเลขซีเรียล..."
                            className="w-full px-2 py-1 text-sm focus:outline-none bg-transparent"
                          />
                        </div>
                        {editingId && (
                          <p className="text-xs text-gray-400 pl-1 pt-1 leading-snug">
                            {loaded
                              ? `เครื่องเดิม: ${loaded.productName || "ไม่ระบุรุ่น"}${
                                  loaded.serialNumber ? ` • หมายเลขซีเรียลเดิม ${loaded.serialNumber}` : " • ยังไม่มีหมายเลขซีเรียล"
                                }`
                              : "เครื่องใหม่ (เพิ่มจากการเพิ่มจำนวน)"}
                          </p>
                        )}
                      </div>
                      );
                    })}
                  </div>
                </div>
              )}



              <h3 className="pt-3 border-t border-gray-100 text-xs font-bold uppercase tracking-wide text-gray-500">หมายเหตุ</h3>
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1.5">หมายเหตุ</label>
                <textarea value={form.note} onChange={(e) => { const v = e.target.value; setForm(prev => ({ ...prev, note: v })); }} rows={2} placeholder="หมายเหตุ (ถ้ามี)"
                  className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-orange-200 focus:border-orange-400 outline-none resize-none" />
              </div>
        </SaleFormShell>
      )}

      {/* The questions and the toast come AFTER the form, so they are drawn
          over it (same z-100 layer; the later one is on top). */}
      {deleteTarget && (
        <ConfirmDialog
          title="ยืนยันการลบ"
          message="ต้องการลบรายการขายนี้หรือไม่? การลบจะไม่สามารถย้อนกลับได้"
          confirmText="ลบ"
          cancelText="ยกเลิก"
          onConfirm={confirmDelete}
          onCancel={() => setDeleteTarget(null)}
        />
      )}
      {/* Task 13.3 — ticking a line this quotation already sold. Confirm and
          ALLOW: the customer coming back for the remaining machine is the
          normal case. Cancelling leaves the line unticked and the form as it
          was. */}
      {soldLineConfirm && (
        <ConfirmDialog
          title="รายการนี้เคยบันทึกขายแล้ว"
          message={
            `«${soldLineConfirm.line.productName || "ไม่ระบุชื่อสินค้า"}» ` +
            `ของใบเสนอราคานี้เคยบันทึกขายไปแล้ว ${soldLineConfirm.line.soldQty} รายการ\n\n` +
            "ต้องการเลือกรายการนี้เพื่อบันทึกขายเพิ่มหรือไม่? (ใบขายเดิมจะไม่ถูกแก้ไขหรือลบ)"
          }
          confirmText="เลือกรายการนี้"
          cancelText="ยกเลิก"
          onConfirm={confirmSelectSoldLine}
          onCancel={() => setSoldLineConfirm(null)}
        />
      )}
      {/* Tasks 12.2/13.4-13.6 and report 5 — over-quoted quantities, duplicate
          serials, an already-sold line and "no bill-level cost was entered",
          all in ONE dialog. The save request has NOT been sent yet; cancelling
          returns to the form with everything intact, confirming always proceeds
          to the save. */}
      {serialConfirm && (
        <ConfirmDialog
          title="ตรวจสอบก่อนบันทึก"
          message={serialConfirm}
          confirmText="ยืนยันและบันทึก"
          loadingText="กำลังบันทึก..."
          cancelText="ยกเลิก"
          loading={isSaving}
          onConfirm={() => { setSerialConfirm(null); void runSave(true); }}
          onCancel={() => setSerialConfirm(null)}
        />
      )}
      {toast && <Toast message={toast.message} type={toast.type} placement="top" onClose={closeToast} />}
    </div>
  );
}

// ── AutoEditHandler ──────────────────────────────────────────────────────────

function AutoEditHandler({
  salesRecords,
  onEdit,
}: {
  salesRecords: SalesRecord[];
  onEdit: (r: SalesRecord) => void;
}) {
  const searchParams = useSearchParams();
  const editIdFromUrl = searchParams.get("edit");
  const editHandledRef = useRef(false);

  useEffect(() => {
    if (editIdFromUrl && salesRecords.length > 0 && !editHandledRef.current) {
      editHandledRef.current = true;
      const rec = salesRecords.find((r) => r.id === editIdFromUrl);
      if (rec) {
        onEdit(rec);
      }
    }
  }, [editIdFromUrl, salesRecords, onEdit]);

  return null;
}
