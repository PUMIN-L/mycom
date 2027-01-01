"use client";
import { useState, useEffect, useRef, useMemo, useCallback, Suspense } from "react";
import AdminHomeButton from "../components/AdminHomeButton";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "../context/AuthContext";
import Toast, { useToastMessage } from "../components/Toast";
import EquipmentTab from "./EquipmentTab";
import DeleteDialog from "./DeleteDialog";
import { CompanyForm, CustomerForm, SalespersonForm } from "./EntityForms";
import { CompanyWindow, CustomerCompanyBox, SalespersonWindow } from "./ViewWindows";
import MachineList from "./MachineList";
import { CaretakerProvinceFilters } from "./ListFilterDropdowns";
import { DefaultApproverPicker, DefaultApproverPill, SignaturePill } from "./DefaultApproverPicker";
import { KIND_NOUN, caretakerNotice, type DeleteKind } from "./linkHelpers";
import type { Company, Salesperson } from "./types";
// ค้นหาในบันทึกลูกค้า (search only — the replace was removed 2026-12-04) — an
// ADDITION to this tab, never a replacement. It owns its own data and its own
// network calls, and it does not touch the ชื่อลูกค้า/ชื่อบริษัท box below it,
// which still filters `filteredCustomers` exactly as it always has.
import CustomerNoteSearchPanel from "../components/CustomerNoteSearchPanel";
import Pagination from "../components/Pagination";
import SortableTh from "../components/SortableTh";
import CopyText from "../components/CopyText";
import RowActions, { openOnKey } from "../components/RowActions";
import SearchBox from "../components/SearchBox";
import { downloadExcel } from "../lib/xlsxExport";
import { formatThaiPhone } from "../lib/phone";
import type { Customer } from "../lib/types";
import {
  customerNoteActivityAt,
  isNoteRecentlyUpdated,
} from "../lib/customerOrder";
import { bangkokDateString, displayDateTimeParts } from "../lib/dateFormat";
import {
  DEFAULT_CUSTOMER_SORT,
  FILTER_ALL,
  anyRecentlyNoted,
  caretakerFilterOptions,
  caretakerIdsByCompany,
  caretakersByCompany,
  companyCountsBySalesperson,
  companyDistrict,
  companyMatchesFilters,
  companyProvince,
  companySalespersonName,
  countCustomersByCompany,
  customerMatchesFilters,
  customerProvince,
  customerSalespersonName,
  hasFilters,
  matchesCompanySearch,
  matchesCustomerSearch,
  matchesSalespersonSearch,
  nextSort,
  provinceFilterOptions,
  provincesByCompany,
  searchWithTab,
  sortByName,
  sortCompanies,
  sortCustomers,
  type CompanySortKey,
  type CustomerSortKey,
  type CustomersTab,
  type ListFilters,
  type SortState,
  validFilterValue,
} from "./listHelpers";
import { LOGIN_PATH } from "../lib/loginPath";
import { useMinWidth } from "../lib/useMinWidth";
import { CompanyCards, CompanyCountButton, CustomerCards, SalespersonCards } from "./EntityCards";
import { CardSortSelect } from "./ListCards";
import { CardSkeleton, EmptyBox, EmptyCardBox, LoadErrorBox, LoadErrorCardBox } from "./ListBoxes";
import { PRIMARY_BUTTON, ROW_FOCUS, SECONDARY_BUTTON } from "./listStyles";
import {
  COMPANY_SORTS,
  CUSTOMER_SORTS,
  describeCompanySort,
  describeCustomerSort,
  pickSort,
  sortOptions,
  sortValue,
} from "./cardSort";

const CUSTOMERS_PER_PAGE = 50;
const TAB_ORDER: readonly CustomersTab[] = ["customers", "companies", "salespeople", "equipments"];
const COMPANIES_PER_PAGE = 50;

/** One look for every list on this page (and the equipment tab): a light
 *  header band, compact rows — a few thousand customers is a list to scan,
 *  not a gallery. px-3, not px-4: the customers table is the widest, and
 *  eight columns of px-4 padding were a few dozen pixels too many. */
const TH = "px-3 py-3 text-xs font-semibold";
const TD = "px-3 py-3";

/** The empty-table message: "nothing matches" when a search is narrowing the
 *  list (with a way to clear it) — not "there is no data", which is what the
 *  three lists used to say about a search that found nothing. The words and the
 *  button are EmptyBox's (./ListBoxes), shared with the cards. */
function EmptyRows({ colSpan, ...box }: { colSpan: number } & Parameters<typeof EmptyBox>[0]) {
  return (
    <tr>
      <td colSpan={colSpan} className="px-4 py-12 text-center text-gray-500">
        <EmptyBox {...box} />
      </td>
    </tr>
  );
}

// The icons over the empty messages: the table and the cards both show them.
const COMPANY_EMPTY_ICON = <svg className="w-12 h-12 text-gray-300" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1" d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4"></path></svg>;
const CUSTOMER_EMPTY_ICON = <svg className="w-12 h-12 text-gray-300" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z"></path></svg>;
const SALESPERSON_EMPTY_ICON = <svg className="w-12 h-12 text-gray-300" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1" d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z"></path></svg>;

/**
 * "อัปเดตล่าสุด" cell, in Thai ("22 ธ.ค. 2026" — Thai month, Christian year, like
 * every date the site shows; the Excel files write the same). Laid out in parts so every row's
 * date lines up: the day is zero-padded and the digits are tabular (the cell
 * sets `tabular-nums`; Inter supports it), and the month — the one part whose
 * LETTERS differ in width, "ม.ค." vs "เม.ย." — sits in a fixed-width box, so the
 * year starts at the same x on every row. The box is 2 em: measured in the
 * cell's font (16 px), the widest Thai short month, "เม.ย.", is about 1.92 em
 * (30.7 px) and the others 24.9 to 27.4 px, so 2 em (32 px) fits them all.
 * (2.8 em left 14 to 20 px of empty space, and "22 ธ.ค.      2026" read as two
 * separate values.) The time is a small gray second line under
 * the date: date and time on one line made this column wide, and at 1,024 px
 * the table was 24 px wider than its box. (The space before the block keeps
 * the cell's text reading "24 ก.ย. 2026 14:30".)
 */
function NoteUpdatedAt({ value }: { value: string | null }) {
  const p = displayDateTimeParts(value);
  if (!p) return <>-</>;
  return (
    <>
      {p.day} <span className="inline-block w-[2em]">{p.month}</span> {p.year} <span className="block text-xs text-gray-400">{p.time}</span>
    </>
  );
}
// The Viewing Customer modal itself — extracted (spec:
// open-customer-profile-in-place) so /crm/alerts can open the exact same
// view (department/email/phone, บันทึกลูกค้า, นัดโทรลูกค้า, and the
// "สร้างสิ่งที่ต้องทำ" button) in place of navigating to /customers, instead
// of a second copy of all of that living in that page's own file. This page
// keeps only the STATE of which customer is being viewed; everything else
// that used to be inline here now lives inside the component.
import CustomerDetailsModal from "../components/modals/CustomerDetailsModal";

/** The three lists this page loads itself (the equipment tab loads its own). */
type ListKey = "customers" | "companies" | "salespeople";
const LIST_KEYS: readonly ListKey[] = ["customers", "companies", "salespeople"];
const LIST_URL: Record<ListKey, string> = {
  customers: "/api/customers",
  companies: "/api/companies",
  salespeople: "/api/salespeople",
};
/**
 * Where each list stands. "error" is a list that has NEVER loaded — shown as
 * a failure with ลองใหม่, not as an empty list: "ยังไม่มีข้อมูลลูกค้า" and a
 * tab reading "ลูกค้า 0" made a failed load look like every customer was
 * gone. A list that loaded once and then fails to reload stays "ok", showing
 * what it had.
 */
type ListStatus = "loading" | "ok" | "error";
const LOAD_FAILED: Record<ListKey, string> = {
  customers: "โหลดรายชื่อลูกค้าไม่สำเร็จ",
  companies: "โหลดรายชื่อบริษัทไม่สำเร็จ",
  salespeople: "โหลดรายชื่อพนักงานขายไม่สำเร็จ",
};

/** In place of a list that could not be loaded: what failed, and a retry (LoadErrorBox, shared with the cards). */
function LoadErrorRow({ colSpan, ...box }: { colSpan: number } & Parameters<typeof LoadErrorBox>[0]) {
  return (
    <tr>
      <td colSpan={colSpan} className="px-4 py-14 text-center">
        <LoadErrorBox {...box} />
      </td>
    </tr>
  );
}

// Deep-link `?tab=` values. Task-board link chips (and the dashboard's existing
// `/customers?tab=equipment` link) are hand-written URLs, so every spelling a
// caller might reasonably use maps to a real tab; anything else is ignored and
// the page opens on its normal default.
const DEEP_LINK_TABS: Record<string, CustomersTab> = {
  customer: "customers",
  customers: "customers",
  company: "companies",
  companies: "companies",
  sales: "salespeople",
  salesperson: "salespeople",
  salespeople: "salespeople",
  equipment: "equipments",
  equipments: "equipments",
};

// Drop the deep-link parameters once they have been acted on, so closing the
// modal (or a refresh) doesn't reopen it. Same trick as `app/suppliers/page.tsx`.
function stripDeepLinkParams(keys: string[]) {
  if (typeof window === "undefined") return;
  const params = new URLSearchParams(window.location.search);
  keys.forEach((key) => params.delete(key));
  const qs = params.toString();
  window.history.replaceState({}, "", window.location.pathname + (qs ? `?${qs}` : ""));
}

function CustomersInner() {
  const router = useRouter();
  const { isLoggedIn, isLoading } = useAuth();
  const searchParams = useSearchParams();
  const [activeTab, setActiveTab] = useState<CustomersTab>("customers");
  // What "ดูในแท็บอุปกรณ์ที่ขาย" (in a customer's or a company's window) asks the
  // equipment tab to start with: a name for its search box, and a counter that
  // is the tab's `key` — a second jump, even with the same name, is a fresh
  // tab with the box filled in again. Null when the tab was opened by hand.
  const [equipmentSearch, setEquipmentSearch] = useState<{ text: string; key: number } | null>(null);
  const equipmentJumpsRef = useRef(0);
  // A tab shown here is written to the URL (`?tab=`), so a refresh opens the
  // same tab — the page used to fall back to ลูกค้า every time. Replaced, not
  // pushed: Back still leaves the page rather than walking through tabs.
  const showTab = (tab: CustomersTab) => {
    setActiveTab(tab);
    if (typeof window !== "undefined") {
      window.history.replaceState({}, "", window.location.pathname + searchWithTab(window.location.search, tab));
    }
  };
  /** A tab the admin picks (tab strip, arrow keys). Leaving the equipment tab
   *  forgets the name a jump put in its search box: opened by hand later, it
   *  starts empty, as it always did. Pressing the tab already open changes
   *  nothing — it must not throw the loaded list away. */
  const selectTab = (tab: CustomersTab) => {
    if (tab !== "equipments") setEquipmentSearch(null);
    showTab(tab);
  };

  // ── Deep linking ───────────────────────────────────────────────────────────
  // A task-board link chip points here to open one customer, or one machine's
  // detail modal on the equipment tab. Those chips are soft links: the customer
  // or machine they name may well have been deleted since (the whole point of
  // `task_links` carrying no foreign keys), so a dead id must land on the normal
  // page plus a plain notice — never an error page and never a blank screen.
  const [deepLinkNotice, setDeepLinkNotice] = useState<string | null>(null);
  const [pendingCustomerId, setPendingCustomerId] = useState<string | null>(null);
  const deepLinkReadRef = useRef(false);

  useEffect(() => {
    // Read once per mount: after this the URL is rewritten, and re-reading it
    // would only fight the user's own clicking around.
    if (deepLinkReadRef.current) return;
    deepLinkReadRef.current = true;

    const rawTab = (searchParams.get("tab") || "").trim().toLowerCase();
    const tabFromParam = DEEP_LINK_TABS[rawTab];
    const bareId = (searchParams.get("id") || "").trim();
    const customerId =
      (searchParams.get("customerId") || searchParams.get("customer") || "").trim() ||
      (tabFromParam !== "equipments" ? bareId : "");
    const equipmentId =
      (searchParams.get("equipmentId") || searchParams.get("edit_eq") || "").trim() ||
      (tabFromParam === "equipments" ? bareId : "");

    // An explicit tab wins; otherwise the kind of id given picks the tab for us.
    const tab = tabFromParam || (equipmentId ? "equipments" : customerId ? "customers" : null);
    if (tab) setActiveTab(tab);

    // Nothing to deep-link to — the page behaves exactly as it always has.
    if (!customerId && !equipmentId) return;

    // The customer list is fetched below; opening waits for it (see next effect).
    if (customerId) setPendingCustomerId(customerId);

    if (equipmentId) {
      // `EquipmentTab` already opens a machine's detail modal from
      // `?edit_eq=<id>&action=view`, which it reads off window.location once its
      // own list has loaded. Normalising the URL here — synchronously, before
      // that tab is even mounted — is what makes the friendlier `?equipmentId=`
      // spelling work without reaching into that component.
      if (typeof window !== "undefined") {
        window.history.replaceState(
          {},
          "",
          `${window.location.pathname}?tab=equipment&edit_eq=${encodeURIComponent(equipmentId)}&action=view`
        );
      }
      // That component stays silent when the id matches nothing, so confirm the
      // machine separately: one cheap GET, purely to be able to say "ถูกลบไปแล้ว"
      // instead of leaving the admin staring at a list that never opened.
      (async () => {
        try {
          const res = await fetch(`/api/admin/equipments/${encodeURIComponent(equipmentId)}`);
          if (res.status === 404) {
            setDeepLinkNotice("ไม่พบเครื่องที่ลิงก์อ้างถึง (อาจถูกลบไปแล้ว) — แสดงรายการอุปกรณ์ตามปกติ");
            // `EquipmentTab` only clears these params when it *finds* the
            // machine, so a dead id would otherwise sit in the URL and replay
            // this notice on every refresh. The tab itself stays.
            stripDeepLinkParams(["equipmentId", "edit_eq", "action", "id"]);
          }
        } catch {
          // A network hiccup is not proof the machine is gone: say nothing and
          // let the equipment tab load normally.
        }
      })();
    }
  }, [searchParams]);

  const [companies, setCompanies] = useState<Company[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [salespeople, setSalespeople] = useState<Salesperson[]>([]);
  const [isLoadingData, setIsLoadingData] = useState(true);
  // Per list, so one that failed says so on its own tab while the others work.
  // The tab counts wait for "ok" (a "0" before then is a lie) but survive a
  // REFETCH — every save reloads the lists, and the counts blinking out each
  // time was noise.
  const [listStatus, setListStatus] = useState<Record<ListKey, ListStatus>>({
    customers: "loading",
    companies: "loading",
    salespeople: "loading",
  });
  // Whether `/api/customers` has answered. A deep link that finds no matching
  // customer means two very different things depending on this, and an empty
  // list is not by itself proof of a failure (a fresh DB has none).
  const customersLoaded = listStatus.customers === "ok";

  // The open add / edit form, and what it opened with: a row with an id
  // edits it, anything else (`{}`, `{ companyId }`) adds one.
  const [companyForm, setCompanyForm] = useState<Partial<Company> | null>(null);
  const [customerForm, setCustomerForm] = useState<Partial<Customer> | null>(null);
  const [salespersonForm, setSalespersonForm] = useState<Partial<Salesperson> | null>(null);
  // The default ผู้อนุมัติ of a new quotation (one salesperson's id, or none),
  // as the picker last loaded or saved it — it marks that row and its window.
  const [defaultApproverId, setDefaultApproverId] = useState<string | null>(null);

  const [viewingCompany, setViewingCompany] = useState<Company | null>(null);
  const [viewingCustomer, setViewingCustomer] = useState<Customer | null>(null);
  const [viewingSalesperson, setViewingSalesperson] = useState<Salesperson | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<{ kind: DeleteKind; id: string; name: string } | null>(null);

  // One search box per tab. Companies used to have three (name / province /
  // district) side by side; one box takes every word of all three now.
  const [searchCustomerName, setSearchCustomerName] = useState("");
  const [searchCompany, setSearchCompany] = useState("");
  const [searchSalespersonName, setSearchSalespersonName] = useState("");
  // The two filters beside the search box — เซลล์ผู้ดูแล (a salesperson's id,
  // or "all" / "none") and จังหวัด (an official province name, or "all" /
  // "none") — one pair for the customers tab and its own pair for the companies
  // tab. They narrow together with the search.
  const [customerCaretakerFilter, setCustomerCaretakerFilter] = useState(FILTER_ALL);
  const [customerProvinceFilter, setCustomerProvinceFilter] = useState(FILTER_ALL);
  const [companyCaretakerFilter, setCompanyCaretakerFilter] = useState(FILTER_ALL);
  const [companyProvinceFilter, setCompanyProvinceFilter] = useState(FILTER_ALL);
  // The note search (CustomerNoteSearchPanel), folded away until asked for:
  // open, it sat ABOVE the name search as a second, bigger search box.
  const [showNoteSearch, setShowNoteSearch] = useState(false);
  // Bumped whenever something the note search's results describe may have
  // changed: a note saved in the customer window (opened from a result, or
  // from the list), a note edited in the customer form, a customer deleted. The
  // panel searches its term again on every bump — so a snippet updates, or the
  // row drops off once the word is gone. A bump with the panel closed, or open
  // but not yet searched, costs nothing: it sends no request.
  const [noteSearchVersion, setNoteSearchVersion] = useState(0);
  const refreshNoteSearch = () => setNoteSearchVersion((v) => v + 1);

  // One timer at a time (a second toast, e.g. two copies in a row, is not cut
  // short by the first's) and stable, so fetchData can be too.
  const { toast, show: showToast, close: closeToast } = useToastMessage();

  useEffect(() => {
    if (!isLoading && !isLoggedIn) {
      router.replace(LOGIN_PATH);
    }
  }, [isLoggedIn, isLoading, router]);

  // Second half of the customer deep link (the reader sits at the top of this
  // component): the id can only be matched once the customer list has arrived.
  useEffect(() => {
    if (!pendingCustomerId || isLoadingData) return;
    const target = customers.find((c) => c.id === pendingCustomerId);
    if (target) {
      setViewingCustomer(target);
    } else if (!customersLoaded) {
      // Distinguish "the list never loaded" from "this customer is gone" —
      // claiming a deletion that didn't happen would be worse than saying nothing.
      setDeepLinkNotice("เปิดลูกค้าที่ลิงก์อ้างถึงไม่ได้ เพราะโหลดรายชื่อลูกค้าไม่สำเร็จ");
    } else {
      setDeepLinkNotice("ไม่พบลูกค้าที่ลิงก์อ้างถึง (อาจถูกลบไปแล้ว) — แสดงหน้ารายชื่อลูกค้าตามปกติ");
    }
    setPendingCustomerId(null);
    stripDeepLinkParams(["customerId", "customer", "id"]);
  }, [pendingCustomerId, customers, customersLoaded, isLoadingData]);

  // The router through a ref: fetchData must never change, or everything
  // holding it would see a new one on every render.
  const routerRef = useRef(router);
  useEffect(() => {
    routerRef.current = router;
  }, [router]);
  // Which lists have loaded at least once — a reload that fails keeps what
  // they show; only a list that never loaded becomes an error.
  const everLoadedRef = useRef<Record<ListKey, boolean>>({ customers: false, companies: false, salespeople: false });
  const loadSeqRef = useRef(0);

  const fetchData = useCallback(async () => {
    // Only the latest load is applied: a save and then a quick delete start
    // two, and the first answering last would bring the deleted row back.
    const seq = ++loadSeqRef.current;
    const isLatest = () => seq === loadSeqRef.current;
    setIsLoadingData(true);
    const results = await Promise.all(
      LIST_KEYS.map(async (key) => {
        try {
          const res = await fetch(LIST_URL[key]);
          if (res.status === 401) return { key, unauthorized: true as const };
          if (!res.ok) return { key, rows: null };
          const body = await res.json();
          return { key, rows: Array.isArray(body) ? body : null };
        } catch (err) {
          console.error(`Failed to load ${key}`, err);
          return { key, rows: null };
        }
      })
    );
    if (!isLatest()) return;
    if (results.some((r) => "unauthorized" in r)) {
      routerRef.current.replace(LOGIN_PATH);
      return;
    }
    const status = {} as Record<ListKey, ListStatus>;
    let failedReload = false;
    let failedFirst = false;
    for (const r of results as { key: ListKey; rows: unknown[] | null }[]) {
      if (r.rows) {
        if (r.key === "customers") setCustomers(r.rows as Customer[]);
        else if (r.key === "companies") setCompanies(r.rows as Company[]);
        else setSalespeople(r.rows as Salesperson[]);
        everLoadedRef.current[r.key] = true;
        status[r.key] = "ok";
      } else if (everLoadedRef.current[r.key]) {
        failedReload = true;
        status[r.key] = "ok";
      } else {
        failedFirst = true;
        status[r.key] = "error";
      }
    }
    setListStatus(status);
    setIsLoadingData(false);
    if (failedReload) showToast("โหลดข้อมูลล่าสุดไม่สำเร็จ กรุณาลองใหม่", "error");
    else if (failedFirst) showToast("โหลดข้อมูลบางส่วนไม่สำเร็จ กรุณาลองใหม่", "error");
  }, [showToast]);

  useEffect(() => {
    if (isLoggedIn) fetchData();
  }, [isLoggedIn, fetchData]);

  // The อุปกรณ์ที่ขาย tab's count. Its list is loaded only by EquipmentTab, when
  // that tab is open, so the page asks for the NUMBER alone (a cheap COUNT,
  // once, as it loads the three lists). Once the tab has loaded its own list it
  // reports that list's length, and that number wins — so adding or deleting a
  // machine changes the badge at once. A failed count call is no error: the tab
  // simply shows no badge, like a list that has not loaded yet.
  const [equipmentCountFetched, setEquipmentCountFetched] = useState<number | null>(null);
  const [equipmentCountFromTab, setEquipmentCountFromTab] = useState<number | null>(null);
  const equipmentCount = equipmentCountFromTab ?? equipmentCountFetched;
  useEffect(() => {
    if (!isLoggedIn) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/admin/equipments?count=1");
        if (!res.ok) return;
        const count = (await res.json())?.count;
        if (!cancelled && Number.isInteger(count) && count >= 0) setEquipmentCountFetched(count);
      } catch {
        // No connection, or an answer that was not JSON: no badge.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isLoggedIn]);

  /** ลองใหม่ on a list that failed: it shows as loading again meanwhile. */
  const retryLoad = () => {
    setListStatus((s) => {
      const next = { ...s };
      for (const key of LIST_KEYS) if (next[key] === "error") next[key] = "loading";
      return next;
    });
    fetchData();
  };

  // ── Add / edit / delete ────────────────────────────────────────────────────
  // The forms (./EntityForms) and the delete dialog (./DeleteDialog) do their
  // own saving and say their own errors; the page closes them, says it worked
  // and reloads the lists.

  const onCompanySaved = () => {
    setCompanyForm(null);
    showToast("บันทึกข้อมูลบริษัทสำเร็จ", "success");
    fetchData();
  };
  /** A company added from inside the customer form, which stays open: on the
   *  list at once (the form's dropdown reads it), then confirmed by a reload. */
  const onCompanyCreated = (company: Company) => {
    if (company.id) setCompanies((prev) => [company, ...prev.filter((c) => c.id !== company.id)]);
    showToast("เพิ่มบริษัทแล้ว และเลือกให้ลูกค้ารายนี้แล้ว", "success");
    fetchData();
  };
  const onCustomerSaved = () => {
    setCustomerForm(null);
    showToast("บันทึกข้อมูลลูกค้าสำเร็จ", "success");
    fetchData();
    // The form edits the note as well as the name and the company.
    refreshNoteSearch();
  };
  const onSalespersonSaved = () => {
    setSalespersonForm(null);
    showToast("บันทึกข้อมูลพนักงานขายสำเร็จ", "success");
    fetchData();
  };

  const onDeleted = () => {
    if (!deleteTarget) return;
    const { kind, id } = deleteTarget;
    // Off the list at once; the reload below confirms it.
    if (kind === "customer") {
      setCustomers((prev) => prev.filter((c) => c.id !== id));
      setViewingCustomer((v) => (v?.id === id ? null : v));
      // A deleted customer must not stay in the note search's results.
      refreshNoteSearch();
    } else if (kind === "company") {
      setCompanies((prev) => prev.filter((c) => c.id !== id));
      setViewingCompany((v) => (v?.id === id ? null : v));
    } else {
      setSalespeople((prev) => prev.filter((s) => s.id !== id));
      setViewingSalesperson((v) => (v?.id === id ? null : v));
      // The server cleared the default when it was this salesperson (in the
      // same transaction as the delete): the page's copy must say so too.
      setDefaultApproverId((current) => (current === id ? null : current));
    }
    setDeleteTarget(null);
    showToast(KIND_NOUN[kind].done, "success");
    fetchData();
  };

  const deleteTargetCustomer =
    deleteTarget?.kind === "customer" ? customers.find((c) => c.id === deleteTarget.id) : undefined;

  // Companies: filtered, sorted when a header is clicked (newest first, as the
  // API sends them, until then), and paged like customers — the whole list in
  // one table was thousands of rows.
  const [companySort, setCompanySort] = useState<SortState<CompanySortKey> | null>(null);
  const [companyPage, setCompanyPage] = useState(1);
  // How many customers each company has — a column, and a sort.
  const customerCounts = useMemo(() => countCustomersByCompany(customers), [customers]);
  // เซลล์ผู้ดูแล by salesperson id — a column, a sort, and the search box.
  const salespersonNames = useMemo(() => new Map(salespeople.map((s) => [s.id, s.name])), [salespeople]);
  // What the two dropdowns offer (the same on both tabs): every salesperson, and
  // every province a listed company has. A choice that is no longer on offer — a
  // salesperson deleted, the last company of a province moved — counts as "all",
  // so the list never shows nothing under a dropdown that shows no choice.
  const caretakerOptions = useMemo(() => caretakerFilterOptions(salespeople), [salespeople]);
  const provinceChoices = useMemo(() => provinceFilterOptions(companies), [companies]);
  const companyFilters = useMemo<ListFilters>(
    () => ({
      salespersonId: validFilterValue(companyCaretakerFilter, caretakerOptions),
      province: validFilterValue(companyProvinceFilter, provinceChoices),
    }),
    [companyCaretakerFilter, companyProvinceFilter, caretakerOptions, provinceChoices]
  );
  const customerFilters = useMemo<ListFilters>(
    () => ({
      salespersonId: validFilterValue(customerCaretakerFilter, caretakerOptions),
      province: validFilterValue(customerProvinceFilter, provinceChoices),
    }),
    [customerCaretakerFilter, customerProvinceFilter, caretakerOptions, provinceChoices]
  );
  const filteredCompanies = useMemo(
    () =>
      sortCompanies(
        companies.filter(
          (c) =>
            companyMatchesFilters(c, companyFilters, salespersonNames) &&
            matchesCompanySearch(c, searchCompany, companySalespersonName(c, salespersonNames))
        ),
        companySort,
        customerCounts,
        salespersonNames
      ),
    [companies, searchCompany, companyFilters, companySort, customerCounts, salespersonNames]
  );
  /** A filter changed: the list is a different one, so back to page 1. */
  const changeCompanyCaretaker = (value: string) => {
    setCompanyCaretakerFilter(value);
    setCompanyPage(1);
  };
  const changeCompanyProvince = (value: string) => {
    setCompanyProvinceFilter(value);
    setCompanyPage(1);
  };
  /** ล้างคำค้น on the companies' empty message: the search AND both filters. */
  const clearCompanySearch = () => {
    setSearchCompany("");
    setCompanyCaretakerFilter(FILTER_ALL);
    setCompanyProvinceFilter(FILTER_ALL);
    setCompanyPage(1);
  };
  const sortCompaniesBy = (key: CompanySortKey) => {
    // A count starts with the most; names and places start ก→ฮ.
    setCompanySort((s) => nextSort(s, key, key === "customers" ? "desc" : "asc"));
    setCompanyPage(1);
  };
  /** The cards' "เรียงตาม": sets the sort a header sets, and starts from page 1 like a header click. */
  const chooseCompanySort = (value: string) => {
    const sort = pickSort(COMPANY_SORTS, value);
    if (sort === undefined) return; // not one on offer (the sort a header set, shown as it is)
    setCompanySort(sort);
    setCompanyPage(1);
  };
  const companyTotalPages = Math.max(1, Math.ceil(filteredCompanies.length / COMPANIES_PER_PAGE));
  const safeCompanyPage = Math.min(companyPage, companyTotalPages);
  const pagedCompanies = filteredCompanies.slice(
    (safeCompanyPage - 1) * COMPANIES_PER_PAGE,
    safeCompanyPage * COMPANIES_PER_PAGE
  );
  // A filter narrows the list as a search does: "พบ N จาก M", and an empty list
  // says nothing matched (with a way back) instead of "there is no data".
  const companyFiltering = hasFilters(companyFilters);
  const companySearching = searchCompany.trim() !== "" || companyFiltering;

  // Sorted HERE rather than by GET /api/customers: that route feeds several
  // dropdowns elsewhere that keep its createdAt order. Deriving the order from
  // `customers` also means a note saved from CustomerDetailsModal — which
  // patches this list in place instead of refetching — moves that customer to
  // the top at once.
  //
  // Memoized on exactly what it reads. Every keystroke anywhere on this page
  // (the edit-customer form, the company search on another tab) re-renders it,
  // and re-sorting ~6,000 customers on each of those is tens of milliseconds
  // of typing lag for a list that did not change.
  //
  // The search box also finds a phone number (digits only), an e-mail, the
  // company's province and the เซลล์ผู้ดูแล's name; a clicked header sorts by
  // name, company, province or salesperson instead of the note order.
  const [customerSort, setCustomerSort] = useState<SortState<CustomerSortKey>>(DEFAULT_CUSTOMER_SORT);
  // A customer's เซลล์ผู้ดูแล is their company's — read from the companies
  // list, by company id, so a change on the company shows here at once.
  const caretakers = useMemo(() => caretakersByCompany(companies, salespersonNames), [companies, salespersonNames]);
  // Their จังหวัด is their company's too (the owner, 2026-11-26), as stored —
  // shown by its official name, searched under any of its names.
  const provinces = useMemo(() => provincesByCompany(companies), [companies]);
  // The id of that same caretaker, for the เซลล์ผู้ดูแล filter.
  const caretakerIds = useMemo(() => caretakerIdsByCompany(companies, salespersonNames), [companies, salespersonNames]);
  const filteredCustomers = useMemo(
    () =>
      sortCustomers(
        customers.filter(
          (c) =>
            customerMatchesFilters(c, customerFilters, caretakerIds, provinces) &&
            matchesCustomerSearch(c, searchCustomerName, customerSalespersonName(c, caretakers), c.companyId ? provinces.get(c.companyId) : undefined)
        ),
        customerSort,
        caretakers,
        provinces
      ),
    [customers, searchCustomerName, customerFilters, customerSort, caretakers, caretakerIds, provinces]
  );
  const customerFiltering = hasFilters(customerFilters);
  const customerSearching = searchCustomerName.trim() !== "" || customerFiltering;
  /** A filter changed: the list is a different one, so back to page 1. */
  const changeCustomerCaretaker = (value: string) => {
    setCustomerCaretakerFilter(value);
    setCustomerPage(1);
  };
  const changeCustomerProvince = (value: string) => {
    setCustomerProvinceFilter(value);
    setCustomerPage(1);
  };
  /** ล้างคำค้น on the customers' empty message: the search AND both filters. */
  const clearCustomerSearch = () => {
    setSearchCustomerName("");
    setCustomerCaretakerFilter(FILTER_ALL);
    setCustomerProvinceFilter(FILTER_ALL);
    setCustomerPage(1);
  };
  const sortCustomersBy = (key: CustomerSortKey) => {
    // Dates start newest-first (the default order); names start ก→ฮ.
    setCustomerSort((s) => nextSort(s, key, key === "activity" ? "desc" : "asc"));
    setCustomerPage(1);
  };
  /** The cards' "เรียงตาม": sets the sort a header sets, and starts from page 1 like a header click. */
  const chooseCustomerSort = (value: string) => {
    const sort = pickSort(CUSTOMER_SORTS, value);
    if (!sort) return; // not one on offer (customers always have a sort, so never "default")
    setCustomerSort(sort);
    setCustomerPage(1);
  };

  // Paged: ~2,000 customers as one table was tens of thousands of DOM nodes,
  // all re-rendered on every keystroke in the edit form (its state lives on
  // this page). Only the RENDERED rows are paged — sorting, the count, Excel
  // export and deep links all still work from the full `filteredCustomers`.
  // The clamp is derived, not stored, so a shrinking list (delete, search)
  // can never strand the view on an empty page.
  const [customerPage, setCustomerPage] = useState(1);
  const customerTotalPages = Math.max(1, Math.ceil(filteredCustomers.length / CUSTOMERS_PER_PAGE));
  const safeCustomerPage = Math.min(customerPage, customerTotalPages);
  const pagedCustomers = filteredCustomers.slice(
    (safeCustomerPage - 1) * CUSTOMERS_PER_PAGE,
    safeCustomerPage * CUSTOMERS_PER_PAGE
  );

  // "Now" for the recently-updated highlight. Held in state and ticked once a
  // minute, so a row stops being highlighted when its 12 hours run out without
  // a reload — and so render stays pure (no Date.now() in the row loop).
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);

  const [salespersonSort, setSalespersonSort] = useState<SortState<"name"> | null>(null);
  const filteredSalespeople = sortByName(
    salespeople.filter((s) => matchesSalespersonSearch(s, searchSalespersonName)),
    salespersonSort
  );
  const salespersonSearching = searchSalespersonName.trim() !== "";
  // How many companies each salesperson looks after — a column (a card's line)
  // whose number leads to those companies. Known only once the companies have
  // loaded: before that it is "-", never a false 0.
  const companyCounts = useMemo(() => companyCountsBySalesperson(companies), [companies]);
  const companiesLoaded = listStatus.companies === "ok";
  /** The number was pressed: the companies tab, filtered to that person. The
   *  search is cleared and so is a province left over from before — the list
   *  must be as long as the number that led here. */
  const showCompaniesOf = (salesperson: Salesperson) => {
    setSearchCompany("");
    setCompanyCaretakerFilter(salesperson.id);
    setCompanyProvinceFilter(FILTER_ALL);
    setCompanyPage(1);
    selectTab("companies");
  };

  /** "ดูในแท็บอุปกรณ์ที่ขาย" in a window: closes it, opens that tab with its
   *  search box already holding the name (a customer's, a company's). */
  const showEquipmentsOf = (name: string) => {
    setViewingCustomer(null);
    setViewingCompany(null);
    equipmentJumpsRef.current += 1;
    setEquipmentSearch({ text: name, key: equipmentJumpsRef.current });
    showTab("equipments");
  };

  const copied = () => showToast("คัดลอกแล้ว", "success");
  const copyFailed = () => showToast("คัดลอกไม่สำเร็จ", "error");

  const [isExportingCustomers, setIsExportingCustomers] = useState(false);

  const handleExportCustomers = async () => {
    if (isExportingCustomers) return;
    if (filteredCustomers.length === 0) {
      showToast("ไม่มีข้อมูลลูกค้าสำหรับส่งออก", "error");
      return;
    }
    
    setIsExportingCustomers(true);
    try {
      const rows = filteredCustomers.map((c) => ({
        "ชื่อลูกค้า": c.name,
        "บริษัท": c.companyName || "-",
        "จังหวัด": customerProvince(c, provinces) || "-",
        "เซลล์ผู้ดูแล": customerSalespersonName(c, caretakers) || "-",
        "แผนก": c.department || "-",
        "เบอร์โทร": c.phone || "-",
        "อีเมล": c.email || "-",
        "LINE ID": c.lineId?.trim() || "-",
        "ข้อมูลติดต่ออื่น": c.otherContact?.trim() || "-",
        "บันทึกลูกค้า": c.note || "-"
      }));

      // Dated, so a second export does not land as "customers_export (1)".
      await downloadExcel(`customers_${bangkokDateString(new Date())}.xlsx`, [
        { name: "Customers", rows, columnWidths: [25, 30, 18, 20, 20, 15, 30, 20, 30, 40] },
      ]);
      showToast("ส่งออกไฟล์ลูกค้าสำเร็จ", "success");
    } catch (err) {
      console.error(err);
      showToast("เกิดข้อผิดพลาดในการส่งออกไฟล์", "error");
    } finally {
      setIsExportingCustomers(false);
    }
  };

  // A page change from the pager at the BOTTOM of a long table left the view
  // down there, at the end of the new page: back to the top of the list.
  const listTopRef = useRef<HTMLDivElement>(null);
  const showListTop = () => {
    const top = listTopRef.current;
    if (top && top.getBoundingClientRect().top < 0) top.scrollIntoView?.({ block: "start" });
  };
  const goToCustomerPage = (page: number) => {
    setCustomerPage(page);
    showListTop();
  };
  const goToCompanyPage = (page: number) => {
    setCompanyPage(page);
    showListTop();
  };

  // Each list: skeleton rows only until it first arrives. A reload after a
  // save keeps the rows (and the pager) on screen — the table used to flash
  // to five grey bars and back, and the page jumped with it.
  const firstLoad = (key: ListKey) => listStatus[key] === "loading";

  // Below 1,024 px every list is a list of cards instead of a wide table — a
  // table of seven columns does not fit a phone. Only ONE of the two is
  // rendered, never both hidden by CSS: the same names twice on the page would
  // double every text a test or a screen reader finds. Without a way to ask the
  // width (the server, jsdom) it is the table.
  const wide = useMinWidth(1024);

  // What each list says when it has nothing to show: the table's rows and the
  // cards use the same words and the same buttons.
  // ล้างคำค้น clears the search AND the two filters: with a filter on, "nothing
  // matches the search" would be wrong — the words name the filters too.
  const companiesEmpty = {
    searching: companySearching,
    emptyText: "ยังไม่มีข้อมูลบริษัท",
    noMatchText: companyFiltering ? "ไม่พบบริษัทที่ตรงกับคำค้นหรือตัวกรอง" : "ไม่พบบริษัทที่ตรงกับคำค้น",
    onClear: clearCompanySearch,
    icon: COMPANY_EMPTY_ICON,
  };
  const customersEmpty = {
    searching: customerSearching,
    emptyText: "ยังไม่มีข้อมูลลูกค้า",
    noMatchText: customerFiltering ? "ไม่พบลูกค้าที่ตรงกับคำค้นหรือตัวกรอง" : "ไม่พบลูกค้าที่ตรงกับคำค้น",
    onClear: clearCustomerSearch,
    icon: CUSTOMER_EMPTY_ICON,
  };
  const salespeopleEmpty = {
    searching: salespersonSearching,
    emptyText: "ยังไม่มีข้อมูลพนักงานขาย",
    noMatchText: "ไม่พบพนักงานขายที่ตรงกับคำค้น",
    onClear: () => setSearchSalespersonName(""),
    icon: SALESPERSON_EMPTY_ICON,
  };

  if (isLoading || !isLoggedIn) return null;

  return (
    // pb-32: the admin bell floats over the bottom-left corner, and it covered
    // the pager's "แสดง 1 ถึง 50 จาก …".
    <div className="min-h-screen bg-[#F8FAFC] pt-6 sm:pt-10 pb-32 font-sans">
      {toast && <Toast message={toast.message} type={toast.type} onClose={closeToast} />}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        
        {/* Header — short, so the list starts higher up the screen. */}
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center mb-6 gap-4">
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-gray-900 tracking-tight">ลูกค้าและบริษัท</h1>
            <p className="text-gray-500 mt-1 text-sm sm:text-base">จัดการรายชื่อลูกค้าและข้อมูลบริษัทคู่ค้าของคุณ</p>
          </div>
          <div className="flex gap-3 items-center flex-wrap">
            <AdminHomeButton />
          </div>
        </div>

        {/* Deep-link notice — a link chip pointed at a record that is no longer
            here. The page itself is fine; this just explains the empty landing. */}
        {deepLinkNotice && (
          <div className="mb-6 flex items-start gap-3 bg-amber-50 border border-amber-200 text-amber-800 rounded-2xl px-5 py-4">
            <span className="text-lg leading-none mt-0.5">⚠️</span>
            <p className="flex-1 text-sm font-medium">{deepLinkNotice}</p>
            <button
              type="button"
              onClick={() => setDeepLinkNotice(null)}
              aria-label="ปิดข้อความแจ้งเตือน"
              className="p-1 text-amber-500 hover:text-amber-700 hover:bg-amber-100 rounded-full transition-colors shrink-0"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12"></path></svg>
            </button>
          </div>
        )}

        {/* Tabs — short Thai names, each with how many it holds. */}
        {/* A real tab strip (WAI-ARIA tabs): one Tab stop — the open tab —
            and ←/→, Home/End to move between them. */}
        <div
          className="flex flex-wrap gap-1 bg-gray-200/50 p-1.5 rounded-2xl w-fit mb-6 shadow-inner"
          role="tablist"
          aria-label="ประเภทข้อมูล"
          onKeyDown={(e) => {
            const i = TAB_ORDER.indexOf(activeTab);
            const next =
              e.key === "ArrowRight" ? TAB_ORDER[(i + 1) % TAB_ORDER.length]
              : e.key === "ArrowLeft" ? TAB_ORDER[(i - 1 + TAB_ORDER.length) % TAB_ORDER.length]
              : e.key === "Home" ? TAB_ORDER[0]
              : e.key === "End" ? TAB_ORDER[TAB_ORDER.length - 1]
              : null;
            if (!next) return;
            e.preventDefault();
            selectTab(next);
            document.getElementById(`customers-tab-${next}`)?.focus();
          }}
        >
          {([
            { tab: "customers", label: "ลูกค้า", count: listStatus.customers === "ok" ? customers.length : null },
            { tab: "companies", label: "บริษัท", count: listStatus.companies === "ok" ? companies.length : null },
            { tab: "salespeople", label: "พนักงานขาย", count: listStatus.salespeople === "ok" ? salespeople.length : null },
            { tab: "equipments", label: "อุปกรณ์ที่ขาย", count: equipmentCount },
          ] as const).map(({ tab, label, count }) => (
            <button
              key={tab}
              type="button"
              role="tab"
              id={`customers-tab-${tab}`}
              aria-selected={activeTab === tab}
              aria-controls="customers-tabpanel"
              tabIndex={activeTab === tab ? 0 : -1}
              onClick={() => selectTab(tab)}
              className={`py-2.5 px-5 rounded-xl font-semibold text-sm transition-all duration-200 flex items-center gap-2 ${
                activeTab === tab ? "bg-white text-[var(--brand-orange-text)] shadow-sm" : "text-gray-600 hover:text-gray-900 hover:bg-gray-200/50"
              }`}
            >
              {label}
              {/* The space is for screen readers ("ลูกค้า 3", not "ลูกค้า3");
                  in a flex row it takes no room — the gap spaces the badge. */}
              {count !== null && (
                <>
                  {" "}
                  <span className={`text-xs font-bold px-2 py-0.5 rounded-full tabular-nums ${activeTab === tab ? "bg-orange-100 text-orange-700" : "bg-gray-200 text-gray-600"}`}>
                    {count.toLocaleString("th-TH")}
                  </span>
                </>
              )}
            </button>
          ))}
        </div>

        {/* Content Area */}
        <div
          ref={listTopRef}
          id="customers-tabpanel"
          role="tabpanel"
          aria-labelledby={`customers-tab-${activeTab}`}
          className="bg-white rounded-3xl shadow-sm border border-gray-100 overflow-hidden scroll-mt-4"
        >
          {activeTab === "companies" && (
            <div className="p-6">
              <div className="flex flex-wrap justify-between items-center gap-3 mb-5">
                <div className="flex items-center gap-3">
                  <div className="bg-orange-100 text-orange-600 p-2.5 rounded-xl">
                    <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4"></path></svg>
                  </div>
                  <h2 className="text-xl font-bold text-gray-800">
                    บริษัททั้งหมด
                    {listStatus.companies === "ok" && (
                      <span className="text-gray-400 text-base font-normal tabular-nums" data-testid="company-count">
                        {" "}({companySearching ? `พบ ${filteredCompanies.length.toLocaleString("th-TH")} จาก ${companies.length.toLocaleString("th-TH")}` : companies.length.toLocaleString("th-TH")})
                      </span>
                    )}
                  </h2>
                </div>
                <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                  <button
                    type="button"
                    onClick={() => { setCompanyForm({}); }}
                    className={PRIMARY_BUTTON}
                  >
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 4v16m8-8H4"></path></svg>
                    เพิ่มบริษัท
                  </button>
                </div>
              </div>

              {/* One box: name, address or phone — every word must match; and
                  the two filters beside it. A wrapping row: the search box takes
                  the room that is left (16 to 36 rem), the dropdowns keep their
                  widths and drop to the next line before the page gets wider. */}
              <div className="mb-5 flex flex-wrap items-center gap-3" data-testid="company-search-row">
                <SearchBox
                  className="w-full md:w-auto md:flex-1 md:min-w-[16rem] md:max-w-xl"
                  label="ค้นหาบริษัท"
                  placeholder="ค้นหาชื่อบริษัท อำเภอ จังหวัด หรือเบอร์โทร..."
                  value={searchCompany}
                  onChange={(value) => { setSearchCompany(value); setCompanyPage(1); }}
                />
                <CaretakerProvinceFilters
                  caretakerOptions={caretakerOptions}
                  provinceOptions={provinceChoices}
                  salespersonId={companyFilters.salespersonId}
                  province={companyFilters.province}
                  onSalespersonChange={changeCompanyCaretaker}
                  onProvinceChange={changeCompanyProvince}
                />
              </div>

              {!wide && (
                <>
                  {listStatus.companies === "ok" && filteredCompanies.length > 0 && (
                    <CardSortSelect
                      id="company-sort"
                      options={sortOptions(COMPANY_SORTS, companySort, describeCompanySort)}
                      value={sortValue(companySort)}
                      onChange={chooseCompanySort}
                    />
                  )}
                  {listStatus.companies === "error" ? (
                    <LoadErrorCardBox message={LOAD_FAILED.companies} onRetry={retryLoad} />
                  ) : firstLoad("companies") ? (
                    <CardSkeleton />
                  ) : filteredCompanies.length === 0 ? (
                    <EmptyCardBox {...companiesEmpty} />
                  ) : (
                    <CompanyCards
                      companies={pagedCompanies}
                      salespersonNames={salespersonNames}
                      customerCounts={customerCounts}
                      customersLoaded={listStatus.customers === "ok"}
                      onOpen={setViewingCompany}
                      onEdit={setCompanyForm}
                      onDelete={(c) => setDeleteTarget({ kind: "company", id: c.id, name: c.name })}
                    />
                  )}
                </>
              )}

              {wide && (
              <div className="overflow-x-auto">
                <table className="w-full text-left whitespace-nowrap">
                  <thead>
                    <tr className="bg-gray-50 text-gray-600 uppercase tracking-wider">
                      <SortableTh className={`${TH} rounded-l-xl`} dir={companySort?.key === "name" ? companySort.dir : null} onSort={() => sortCompaniesBy("name")}>ชื่อบริษัท</SortableTh>
                      {/* The province and the district — each sorts on its own; the search box matches both. */}
                      <SortableTh className={TH} dir={companySort?.key === "province" ? companySort.dir : null} onSort={() => sortCompaniesBy("province")}>จังหวัด</SortableTh>
                      <SortableTh className={TH} dir={companySort?.key === "district" ? companySort.dir : null} onSort={() => sortCompaniesBy("district")}>อำเภอ</SortableTh>
                      <SortableTh className={TH} dir={companySort?.key === "salesperson" ? companySort.dir : null} onSort={() => sortCompaniesBy("salesperson")}>เซลล์ผู้ดูแล</SortableTh>
                      {/* How many of its people are on the customers tab. */}
                      <SortableTh className={TH} dir={companySort?.key === "customers" ? companySort.dir : null} onSort={() => sortCompaniesBy("customers")}>ลูกค้า</SortableTh>
                      <th className={TH}>เบอร์โทร</th>
                      <th className={`${TH} text-right rounded-r-xl`}>จัดการ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-50">
                    {listStatus.companies === "error" ? (
                      <LoadErrorRow colSpan={7} message={LOAD_FAILED.companies} onRetry={retryLoad} />
                    ) : firstLoad("companies") ? (
                      Array.from({ length: 5 }).map((_, i) => (
                        <tr key={i} className="animate-pulse">
                          <td className={TD}><div className="h-5 bg-gray-200 rounded w-40"></div></td>
                          <td className={TD}><div className="h-5 bg-gray-200 rounded w-24"></div></td>
                          <td className={TD}><div className="h-5 bg-gray-200 rounded w-20"></div></td>
                          <td className={TD}><div className="h-5 bg-gray-200 rounded w-24"></div></td>
                          <td className={TD}><div className="h-5 bg-gray-200 rounded w-8"></div></td>
                          <td className={TD}><div className="h-5 bg-gray-200 rounded w-24"></div></td>
                          <td className={`${TD} text-right`}><div className="h-5 bg-gray-200 rounded w-12 ml-auto"></div></td>
                        </tr>
                      ))
                    ) : pagedCompanies.map(c => (
                      <tr
                        key={c.id}
                        tabIndex={0}
                        aria-label={`ดูข้อมูล ${c.name}`}
                        onClick={() => setViewingCompany(c)}
                        onKeyDown={openOnKey(() => setViewingCompany(c))}
                        className={`hover:bg-gray-50 ${ROW_FOCUS} transition-colors group cursor-pointer`}
                      >
                        {/* The name may wrap; the note is ONE gray line under it
                            (the whole note on hover) — it was a column of its
                            own, 350 px wide, which pushed จัดการ off the screen. */}
                        <td className={`${TD} whitespace-normal min-w-[10rem]`}>
                          <p className="font-semibold text-gray-900">{c.name}</p>
                          {c.note && <p className="text-sm text-gray-500 truncate max-w-[18rem]" title={c.note}>{c.note}</p>}
                        </td>
                        <td className={`${TD} text-gray-600 text-sm`}>{companyProvince(c) || "-"}</td>
                        <td className={`${TD} text-gray-600 text-sm`}>{companyDistrict(c) || "-"}</td>
                        <td className={`${TD} text-gray-600 text-sm`}>{companySalespersonName(c, salespersonNames) || "-"}</td>
                        <td className={`${TD} text-gray-600 tabular-nums`} data-testid="company-customer-count">
                          {listStatus.customers === "ok" ? (customerCounts.get(c.id) || 0).toLocaleString("th-TH") : "-"}
                        </td>
                        <td className={`${TD} text-gray-600`}>
                          <CopyText value={formatThaiPhone(c.phone)} onCopied={copied} onFailed={copyFailed} />
                        </td>
                        <td className={TD}>
                          <RowActions
                            name={c.name}
                            onEdit={() => setCompanyForm(c)}
                            onDelete={() => setDeleteTarget({ kind: "company", id: c.id, name: c.name })}
                          />
                        </td>
                      </tr>
                    ))}
                    {listStatus.companies === "ok" && filteredCompanies.length === 0 && (
                      <EmptyRows colSpan={7} {...companiesEmpty} />
                    )}
                  </tbody>
                </table>
              </div>
              )}
              {listStatus.companies === "ok" && (
                <Pagination
                  page={safeCompanyPage}
                  totalPages={companyTotalPages}
                  totalItems={filteredCompanies.length}
                  perPage={COMPANIES_PER_PAGE}
                  onPageChange={goToCompanyPage}
                  testId="company-pagination"
                />
              )}
            </div>
          )}

          {activeTab === "customers" && (
            <div className="p-6">
              <div className="flex flex-wrap justify-between items-center gap-3 mb-5">
                <div className="flex items-center gap-3">
                  <div className="bg-orange-100 text-orange-600 p-2.5 rounded-xl">
                    <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z"></path></svg>
                  </div>
                  <h2 className="text-xl font-bold text-gray-800">
                    ลูกค้าทั้งหมด
                    {listStatus.customers === "ok" && (
                      <span className="text-gray-400 text-base font-normal tabular-nums" data-testid="customer-count">
                        {" "}({customerSearching ? `พบ ${filteredCustomers.length.toLocaleString("th-TH")} จาก ${customers.length.toLocaleString("th-TH")}` : customers.length.toLocaleString("th-TH")})
                      </span>
                    )}
                  </h2>
                </div>
                <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                  <button
                    type="button"
                    onClick={handleExportCustomers}
                    disabled={isExportingCustomers || listStatus.customers !== "ok"}
                    className={SECONDARY_BUTTON}
                  >
                    {isExportingCustomers ? (
                      <div className="w-5 h-5 border-2 border-gray-500 border-t-transparent rounded-full animate-spin"></div>
                    ) : (
                      <svg aria-hidden="true" className="w-5 h-5 text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"></path></svg>
                    )}
                    ส่งออก Excel
                  </button>
                  <button
                    type="button"
                    onClick={() => { setCustomerForm({}); }}
                    className={PRIMARY_BUTTON}
                  >
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 4v16m8-8H4"></path></svg>
                    เพิ่มลูกค้า
                  </button>
                </div>
              </div>

              {/* The list's one search box — name, company, เซลล์ผู้ดูแล,
                  department, e-mail or phone — with the two filters and the
                  way into the note search beside it. A wrapping row: the
                  search box takes the room that is left (16 to 36 rem), the
                  dropdowns keep their widths and drop to the next line before
                  the page gets wider. */}
              <div className="mb-4">
                <div className="flex flex-wrap items-center gap-3" data-testid="customer-search-row">
                  <SearchBox
                    className="w-full md:w-auto md:flex-1 md:min-w-[16rem] md:max-w-xl"
                    label="ค้นหาลูกค้า"
                    placeholder="ค้นหาชื่อลูกค้า บริษัท จังหวัด แผนก เบอร์โทร อีเมล หรือ LINE ID..."
                    value={searchCustomerName}
                    onChange={(value) => {
                      setSearchCustomerName(value);
                      setCustomerPage(1);
                    }}
                  />
                  <CaretakerProvinceFilters
                    caretakerOptions={caretakerOptions}
                    provinceOptions={provinceChoices}
                    salespersonId={customerFilters.salespersonId}
                    province={customerFilters.province}
                    onSalespersonChange={changeCustomerCaretaker}
                    onProvinceChange={changeCustomerProvince}
                  />
                  <button
                    type="button"
                    onClick={() => setShowNoteSearch((open) => !open)}
                    aria-expanded={showNoteSearch}
                    aria-controls={showNoteSearch ? "customer-note-search" : undefined}
                    className={`px-4 py-2.5 rounded-xl text-sm font-semibold border transition-colors flex items-center gap-2 ${
                      showNoteSearch
                        ? "bg-orange-50 border-orange-200 text-orange-700 hover:bg-orange-100"
                        : "bg-white border-gray-200 text-gray-600 hover:bg-gray-50"
                    }`}
                  >
                    <svg aria-hidden="true" className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"></path></svg>
                    {showNoteSearch ? "ปิดค้นหาในบันทึก" : "ค้นหาในบันทึก"}
                  </button>
                </div>
                {/* What a green row means — it was never said anywhere. On a
                    line of its own under the row: beside the search box it
                    squeezed it at 768 px. */}
                {listStatus.customers === "ok" && anyRecentlyNoted(filteredCustomers, (c) => isNoteRecentlyUpdated(c, now)) && (
                  <p className="mt-3 flex items-center gap-2 text-xs text-gray-500" data-testid="recent-note-legend">
                    <span aria-hidden="true" className="inline-block w-3 h-3 rounded-sm bg-green-100 border border-green-200" />
                    {wide ? "แถวสีเขียว" : "การ์ดสีเขียว"} = บันทึกลูกค้าถูกแก้ภายใน 12 ชั่วโมงที่ผ่านมา
                  </p>
                )}
              </div>

              {/* ── ค้นหาคำใน "บันทึกลูกค้า" ────────────────────────────────
                  A SECOND, separate search: it looks inside every customer's
                  note instead of filtering this list by name. It searches
                  first (read-only); "เปลี่ยนคำนี้…" then changes the word in
                  the customers the admin ticks, with an undo. A single note is
                  still edited by opening the customer (เปิดดูลูกค้า). Folded
                  away until its button is pressed. */}
              {showNoteSearch && (
                <div id="customer-note-search">
                  <CustomerNoteSearchPanel
                    autoFocus
                    onToast={showToast}
                    onOpenCustomer={(customerId) => {
                      const target = customers.find((c) => c.id === customerId);
                      if (target) setViewingCustomer(target);
                      else showToast("ไม่พบลูกค้ารายนี้ในรายการแล้ว กรุณาโหลดหน้าใหม่", "error");
                    }}
                    // A note saved from the customer window opened out of the
                    // results (or a deleted customer) changes what the results
                    // describe: the panel searches its term again.
                    refreshKey={noteSearchVersion}
                    // A word change (or its undo) wrote notes straight to the
                    // database: re-read the list, or the customer window would
                    // open — and its edit form would save — the OLD note.
                    onNotesChanged={fetchData}
                    onUnauthorized={() => router.replace(LOGIN_PATH)}
                  />
                </div>
              )}

              {!wide && (
                <>
                  {listStatus.customers === "ok" && filteredCustomers.length > 0 && (
                    <CardSortSelect
                      id="customer-sort"
                      options={sortOptions(CUSTOMER_SORTS, customerSort, describeCustomerSort)}
                      value={sortValue(customerSort)}
                      onChange={chooseCustomerSort}
                    />
                  )}
                  {listStatus.customers === "error" ? (
                    <LoadErrorCardBox message={LOAD_FAILED.customers} onRetry={retryLoad} />
                  ) : firstLoad("customers") ? (
                    <CardSkeleton />
                  ) : filteredCustomers.length === 0 ? (
                    <EmptyCardBox {...customersEmpty} />
                  ) : (
                    <CustomerCards
                      customers={pagedCustomers}
                      now={now}
                      provinces={provinces}
                      caretakers={caretakers}
                      onOpen={setViewingCustomer}
                      onEdit={setCustomerForm}
                      onDelete={(c) => setDeleteTarget({ kind: "customer", id: c.id, name: c.name })}
                    />
                  )}
                </>
              )}

              {wide && (
              <div className="overflow-x-auto">
                <table className="w-full text-left whitespace-nowrap">
                  <thead>
                    <tr className="bg-gray-50 text-gray-600 uppercase tracking-wider">
                      <SortableTh className={`${TH} rounded-l-xl`} dir={customerSort.key === "name" ? customerSort.dir : null} onSort={() => sortCustomersBy("name")}>ชื่อลูกค้า</SortableTh>
                      <SortableTh className={TH} dir={customerSort.key === "company" ? customerSort.dir : null} onSort={() => sortCustomersBy("company")}>บริษัท</SortableTh>
                      {/* Their company's จังหวัด — the companies tab's, not a copy. */}
                      <SortableTh className={TH} dir={customerSort.key === "province" ? customerSort.dir : null} onSort={() => sortCustomersBy("province")}>จังหวัด</SortableTh>
                      {/* Their company's เซลล์ผู้ดูแล — the companies tab's, not a copy. */}
                      <SortableTh className={TH} dir={customerSort.key === "salesperson" ? customerSort.dir : null} onSort={() => sortCustomersBy("salesperson")}>เซลล์ผู้ดูแล</SortableTh>
                      <th className={TH}>เบอร์โทร</th>
                      <SortableTh className={TH} dir={customerSort.key === "activity" ? customerSort.dir : null} onSort={() => sortCustomersBy("activity")}>บันทึกล่าสุด</SortableTh>
                      <th className={`${TH} text-right rounded-r-xl`}>จัดการ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-50">
                    {listStatus.customers === "error" ? (
                      <LoadErrorRow colSpan={7} message={LOAD_FAILED.customers} onRetry={retryLoad} />
                    ) : firstLoad("customers") ? (
                      Array.from({ length: 5 }).map((_, i) => (
                        <tr key={i} className="animate-pulse">
                          <td className={TD}><div className="h-5 bg-gray-200 rounded w-28 mb-1.5"></div><div className="h-3.5 bg-gray-200 rounded w-36"></div></td>
                          <td className={TD}><div className="h-5 bg-gray-200 rounded w-32"></div></td>
                          <td className={TD}><div className="h-5 bg-gray-200 rounded w-20"></div></td>
                          <td className={TD}><div className="h-5 bg-gray-200 rounded w-24"></div></td>
                          <td className={TD}><div className="h-5 bg-gray-200 rounded w-24"></div></td>
                          <td className={TD}><div className="h-5 bg-gray-200 rounded w-32"></div></td>
                          <td className={`${TD} text-right`}><div className="h-5 bg-gray-200 rounded w-12 ml-auto"></div></td>
                        </tr>
                      ))
                    ) : pagedCustomers.map(c => (
                      <tr
                        key={c.id}
                        tabIndex={0}
                        aria-label={`ดูข้อมูล ${c.name}`}
                        onClick={() => setViewingCustomer(c)}
                        onKeyDown={openOnKey(() => setViewingCustomer(c))}
                        // Note changed in the last 12 hours → pastel green
                        // (green-100; green-50 was near-invisible on a white table).
                        className={`${isNoteRecentlyUpdated(c, now) ? "bg-green-100 hover:bg-green-200/60" : "hover:bg-gray-50"} ${ROW_FOCUS} transition-colors group cursor-pointer`}
                      >
                        {/* No initial-letter avatar: most names start with
                            "คุณ", so nearly every circle read "ค". */}
                        {/* The name and company cells may wrap — the rest of the
                            table stays on one line. */}
                        <td className={`${TD} whitespace-normal min-w-[9rem]`}>
                          <p className="font-semibold text-gray-900">{c.name}</p>
                          {c.email && (
                            <CopyText value={c.email} onCopied={copied} onFailed={copyFailed} className="text-sm text-gray-500" />
                          )}
                          {/* One shortened line each, so long text never widens
                              the table. Only the id is copied, not "LINE: ". */}
                          {c.lineId?.trim() && (
                            <p className="flex gap-1 text-sm text-gray-500 max-w-[12rem]" title={`LINE: ${c.lineId.trim()}`}>
                              <span className="shrink-0">LINE:</span>
                              <CopyText value={c.lineId} onCopied={copied} onFailed={copyFailed} className="min-w-0 truncate" />
                            </p>
                          )}
                          {c.otherContact?.trim() && (
                            <p className="text-sm text-gray-500 truncate max-w-[12rem]" title={c.otherContact.trim()}>{c.otherContact.trim()}</p>
                          )}
                        </td>
                        {/* The department is not a column of its own (it was
                            one, and pushed จัดการ off the screen): a small gray
                            line under the company, only when there is one. */}
                        <td className={`${TD} whitespace-normal min-w-[10rem]`}>
                          <p className="text-gray-700 font-medium">{c.companyName || "-"}</p>
                          {c.department && <p className="text-sm text-gray-500">{c.department}</p>}
                        </td>
                        <td className={`${TD} text-gray-600 text-sm`}>{customerProvince(c, provinces) || "-"}</td>
                        <td className={`${TD} text-gray-600`}>{customerSalespersonName(c, caretakers) || "-"}</td>
                        <td className={`${TD} text-gray-600 tabular-nums`}>
                          <CopyText value={formatThaiPhone(c.phone)} onCopied={copied} onFailed={copyFailed} />
                        </td>
                        <td className={`${TD} text-gray-600 tabular-nums`} data-testid="customer-note-updated-at">
                          <NoteUpdatedAt value={customerNoteActivityAt(c)} />
                        </td>
                        <td className={TD}>
                          <RowActions
                            name={c.name}
                            onEdit={() => setCustomerForm(c)}
                            onDelete={() => setDeleteTarget({ kind: "customer", id: c.id, name: c.name })}
                          />
                        </td>
                      </tr>
                    ))}
                    {listStatus.customers === "ok" && filteredCustomers.length === 0 && (
                      <EmptyRows colSpan={7} {...customersEmpty} />
                    )}
                  </tbody>
                </table>
              </div>
              )}
              {listStatus.customers === "ok" && (
                <Pagination
                  page={safeCustomerPage}
                  totalPages={customerTotalPages}
                  totalItems={filteredCustomers.length}
                  perPage={CUSTOMERS_PER_PAGE}
                  onPageChange={goToCustomerPage}
                  testId="customer-pagination"
                />
              )}
            </div>
          )}

          {activeTab === "salespeople" && (
            <div className="p-6">
              <div className="flex flex-wrap justify-between items-center gap-3 mb-5">
                <div className="flex items-center gap-3">
                  <div className="bg-orange-100 text-orange-600 p-2.5 rounded-xl">
                    <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z"></path></svg>
                  </div>
                  <h2 className="text-xl font-bold text-gray-800">
                    พนักงานขายทั้งหมด
                    {listStatus.salespeople === "ok" && (
                      <span className="text-gray-400 text-base font-normal tabular-nums" data-testid="salesperson-count">
                        {" "}({salespersonSearching ? `พบ ${filteredSalespeople.length.toLocaleString("th-TH")} จาก ${salespeople.length.toLocaleString("th-TH")}` : salespeople.length.toLocaleString("th-TH")})
                      </span>
                    )}
                  </h2>
                </div>
                <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                  <button
                    type="button"
                    onClick={() => { setSalespersonForm({}); }}
                    className={PRIMARY_BUTTON}
                  >
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 4v16m8-8H4"></path></svg>
                    เพิ่มพนักงานขาย
                  </button>
                </div>
              </div>

              <DefaultApproverPicker
                salespeople={salespeople}
                listStatus={listStatus.salespeople}
                value={defaultApproverId}
                onChange={setDefaultApproverId}
                showToast={showToast}
              />

              <SearchBox
                className="mb-4 w-full md:max-w-md"
                label="ค้นหาพนักงานขาย"
                placeholder="ค้นหาชื่อ เบอร์โทร หรืออีเมล..."
                value={searchSalespersonName}
                onChange={setSearchSalespersonName}
              />

              {!wide && (
                <>
                  {listStatus.salespeople === "error" ? (
                    <LoadErrorCardBox message={LOAD_FAILED.salespeople} onRetry={retryLoad} />
                  ) : firstLoad("salespeople") ? (
                    <CardSkeleton />
                  ) : filteredSalespeople.length === 0 ? (
                    <EmptyCardBox {...salespeopleEmpty} />
                  ) : (
                    <SalespersonCards
                      salespeople={filteredSalespeople}
                      defaultApproverId={defaultApproverId}
                      companyCounts={companyCounts}
                      companiesLoaded={companiesLoaded}
                      onShowCompanies={showCompaniesOf}
                      onOpen={setViewingSalesperson}
                      onEdit={setSalespersonForm}
                      onDelete={(s) => setDeleteTarget({ kind: "salesperson", id: s.id, name: s.name })}
                    />
                  )}
                </>
              )}

              {wide && (
              <div className="overflow-x-auto">
                <table className="w-full text-left whitespace-nowrap">
                  <thead>
                    <tr className="bg-gray-50 text-gray-600 uppercase tracking-wider">
                      <SortableTh className={`${TH} rounded-l-xl`} dir={salespersonSort?.dir ?? null} onSort={() => setSalespersonSort((s) => nextSort(s, "name"))}>ชื่อพนักงานขาย</SortableTh>
                      {/* How many companies they look after — the number opens those companies. */}
                      <th className={TH}>บริษัทที่ดูแล</th>
                      <th className={TH}>เบอร์โทร</th>
                      <th className={TH}>อีเมล</th>
                      <th className={`${TH} text-right rounded-r-xl`}>จัดการ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-50">
                    {listStatus.salespeople === "error" ? (
                      <LoadErrorRow colSpan={5} message={LOAD_FAILED.salespeople} onRetry={retryLoad} />
                    ) : firstLoad("salespeople") ? (
                      Array.from({ length: 5 }).map((_, i) => (
                        <tr key={i} className="animate-pulse">
                          <td className={TD}><div className="h-5 bg-gray-200 rounded w-28"></div></td>
                          <td className={TD}><div className="h-5 bg-gray-200 rounded w-10"></div></td>
                          <td className={TD}><div className="h-5 bg-gray-200 rounded w-24"></div></td>
                          <td className={TD}><div className="h-5 bg-gray-200 rounded w-32"></div></td>
                          <td className={`${TD} text-right`}><div className="h-5 bg-gray-200 rounded w-12 ml-auto"></div></td>
                        </tr>
                      ))
                    ) : filteredSalespeople.map(s => (
                      <tr
                        key={s.id}
                        tabIndex={0}
                        aria-label={`ดูข้อมูล ${s.name}`}
                        onClick={() => setViewingSalesperson(s)}
                        onKeyDown={openOnKey(() => setViewingSalesperson(s))}
                        className={`hover:bg-gray-50 ${ROW_FOCUS} transition-colors group cursor-pointer`}
                      >
                        <td className={TD}>
                          <p className="font-semibold text-gray-900">{s.name}</p>
                          {(s.id === defaultApproverId || s.signatureUrl) && (
                            <div className="mt-1 flex flex-wrap gap-1.5">
                              {s.id === defaultApproverId && <DefaultApproverPill />}
                              {s.signatureUrl && <SignaturePill />}
                            </div>
                          )}
                        </td>
                        <td className={`${TD} text-gray-600 tabular-nums`}>
                          <CompanyCountButton
                            name={s.name}
                            count={companyCounts.get(s.id) || 0}
                            loaded={companiesLoaded}
                            onClick={() => showCompaniesOf(s)}
                            size="row"
                          />
                        </td>
                        <td className={`${TD} text-gray-600 tabular-nums`}>
                          <CopyText value={formatThaiPhone(s.phone)} onCopied={copied} onFailed={copyFailed} />
                        </td>
                        <td className={`${TD} text-gray-600`}>
                          <CopyText value={s.email} onCopied={copied} onFailed={copyFailed} />
                        </td>
                        <td className={TD}>
                          <RowActions
                            name={s.name}
                            onEdit={() => setSalespersonForm(s)}
                            onDelete={() => setDeleteTarget({ kind: "salesperson", id: s.id, name: s.name })}
                          />
                        </td>
                      </tr>
                    ))}
                    {listStatus.salespeople === "ok" && filteredSalespeople.length === 0 && (
                      <EmptyRows colSpan={5} {...salespeopleEmpty} />
                    )}
                  </tbody>
                </table>
              </div>
              )}
            </div>
          )}

          {activeTab === "equipments" && (
            <EquipmentTab
              key={equipmentSearch?.key ?? 0}
              showToast={showToast}
              onCountChange={setEquipmentCountFromTab}
              initialSearch={equipmentSearch?.text}
            />
          )}
        </div>
      </div>

      {/* The read-only windows (./ViewWindows, CustomerDetailsModal). Each is
          a dialog: Esc and the backdrop close it, แก้ไข opens its form. All
          sit at z-100 — over the admin bell (z-90), which used to float on
          top of them and lead off the page when clicked. */}
      {viewingCompany && (
        <CompanyWindow
          company={viewingCompany}
          salespersonName={companySalespersonName(viewingCompany, salespersonNames)}
          customers={customers}
          customersLoaded={customersLoaded}
          onClose={() => setViewingCompany(null)}
          onEdit={() => {
            const company = viewingCompany;
            setViewingCompany(null);
            setCompanyForm(company);
          }}
          onOpenCustomer={(customer) => {
            setViewingCompany(null);
            setViewingCustomer(customer);
          }}
          onAddCustomer={() => {
            const companyId = viewingCompany.id;
            setViewingCompany(null);
            setCustomerForm({ companyId });
          }}
          onShowEquipments={() => showEquipmentsOf(viewingCompany.name)}
          onUnauthorized={() => router.replace(LOGIN_PATH)}
          onCopied={copied}
          onCopyFailed={copyFailed}
        />
      )}

      {/* The customer's window — CustomerDetailsModal (spec:
          open-customer-profile-in-place), shared with /crm/alerts so it can
          open the exact same view without navigating here. */}
      {viewingCustomer && (
        <CustomerDetailsModal
          customer={viewingCustomer}
          onClose={() => setViewingCustomer(null)}
          onSaved={(updated) => {
            setViewingCustomer(updated);
            setCustomers((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
            refreshNoteSearch();
          }}
          showToast={showToast}
          onEdit={() => {
            const customer = viewingCustomer;
            setViewingCustomer(null);
            setCustomerForm(customer);
          }}
          onOpenCompany={
            companies.some((c) => c.id === viewingCustomer.companyId)
              ? () => {
                  const company = companies.find((c) => c.id === viewingCustomer.companyId);
                  setViewingCustomer(null);
                  if (company) setViewingCompany(company);
                }
              : undefined
          }
          // What only this page has to say about a customer: their company
          // (from the companies list the page already holds) and their machines
          // (asked for when the window opens). The /crm pages pass nothing.
          extraSections={
            <>
              <CustomerCompanyBox
                company={companies.find((c) => c.id === viewingCustomer.companyId)}
                salespersonName={customerSalespersonName(viewingCustomer, caretakers)}
                onCopied={copied}
                onCopyFailed={copyFailed}
              />
              <MachineList
                url={`/api/admin/equipments?customerId=${encodeURIComponent(viewingCustomer.id)}`}
                onShowAll={() => showEquipmentsOf(viewingCustomer.name)}
                onUnauthorized={() => router.replace(LOGIN_PATH)}
              />
            </>
          }
        />
      )}

      {viewingSalesperson && (
        <SalespersonWindow
          salesperson={viewingSalesperson}
          isDefaultApprover={viewingSalesperson.id === defaultApproverId}
          onClose={() => setViewingSalesperson(null)}
          onEdit={() => {
            const salesperson = viewingSalesperson;
            setViewingSalesperson(null);
            setSalespersonForm(salesperson);
          }}
          onCopied={copied}
          onCopyFailed={copyFailed}
        />
      )}

      {/* Add / edit forms (./EntityForms): each asks before throwing typing
          away, and saves once however often บันทึกข้อมูล is pressed. */}
      {companyForm && (
        <CompanyForm
          company={companyForm}
          companies={companies}
          salespeople={salespeople}
          onClose={() => setCompanyForm(null)}
          onSaved={onCompanySaved}
        />
      )}
      {customerForm && (
        <CustomerForm
          customer={customerForm}
          companies={companies}
          customers={customers}
          salespeople={salespeople}
          onClose={() => setCustomerForm(null)}
          onSaved={onCustomerSaved}
          onCompanyCreated={onCompanyCreated}
        />
      )}
      {salespersonForm && (
        <SalespersonForm
          salesperson={salespersonForm}
          salespeople={salespeople}
          onClose={() => setSalespersonForm(null)}
          onSaved={onSalespersonSaved}
        />
      )}

      {/* Delete: says what still points at the record, before ลบ. */}
      {deleteTarget && (
        <DeleteDialog
          key={`${deleteTarget.kind}:${deleteTarget.id}`}
          kind={deleteTarget.kind}
          id={deleteTarget.id}
          name={deleteTarget.name}
          notice={
            deleteTarget.kind === "salesperson"
              ? caretakerNotice(companies.filter((c) => c.salespersonId === deleteTarget.id).map((c) => c.name))
              : null
          }
          onClose={() => setDeleteTarget(null)}
          onDeleted={onDeleted}
          // Calls are seen, and deleted, in the customer's window.
          onOpenCalls={
            deleteTargetCustomer
              ? () => {
                  setDeleteTarget(null);
                  setViewingCustomer(deleteTargetCustomer);
                }
              : undefined
          }
        />
      )}
    </div>
  );
}

export default function Customers() {
  return (
    <Suspense fallback={<div className="min-h-screen flex items-center justify-center bg-[#F8FAFC]"><div className="w-8 h-8 border-4 border-orange-500 border-t-transparent rounded-full animate-spin"></div></div>}>
      <CustomersInner />
    </Suspense>
  );
}
