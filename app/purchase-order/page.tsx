"use client";
import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import AdminHomeButton from "../components/AdminHomeButton";
import { useRouter } from "next/navigation";
import { useAuth } from "../context/AuthContext";
import Toast, { useToastMessage } from "../components/Toast";
import ConfirmDialog from "../components/ConfirmDialog";
import SearchableDropdown from "../components/SearchableDropdown";
import { poDocNoPrefix, nextPoDocNo } from "../lib/poNumber";
import { DOCNO_START, pad2 } from "../lib/quotationNumber";
import { toLocalDateString } from "../lib/dateFormat";
import { CURRENT_TOTALS_VERSION, computeQuoteTotals } from "../lib/quotationTotals";
import { formatTaxId } from "../lib/thaiTaxId";
import type { Supplier } from "../lib/types";
import { PROBLEM_BOX, PROBLEM_TEXT } from "../quotation/formStyles";
import { paperToPdf } from "../quotation/paperPdf";
import QuoteSummaryBar from "../quotation/QuoteSummaryBar";
import { COMPANY } from "../quotation/quoteCompany";
import type { SignaturePerson } from "../quotation/signatures";
import { usePrintFileTitle } from "../accounting/usePrintFileTitle";
import PurchaseOrderPaper, { type PurchaseOrderPaperHandle } from "./PurchaseOrderPaper";
import { poApproverOptions, withDefaultPoApprover, withPoApprover } from "./poApprover";
import { poBlockers, poProblems, type PoProblem } from "./poChecks";
import PoRequiredDialog from "./PoRequiredDialog";
import { supplierPlan, type SupplierPlan } from "./poSupplierSync";
import type { PoItem, PoState } from "./poTypes";

// ── ใบสั่งซื้อ (Purchase Order builder) ──────────────────────────────────────
// Admin-only tool, same shape as app/quotation/page.tsx: fill the form on the
// left, see the live A4 paper on the right. The paper is `PurchaseOrderPaper`
// (the shared SheetPaper, drawn from the owner's FlowAccount sample — step D.1);
// WHAT it prints is `poPaperParts`. This page only feeds it the form's data and
// puts it on paper: "ดาวน์โหลด PDF" is `paperToPdf` of the paper (client-side
// html2canvas + jsPDF, the quotation's exporter — no server-side PDF
// dependency, same reason quotations avoid one: it has already broken this app
// on Vercel once) and "พิมพ์" opens the browser's print dialog on the paper.
//
// UNLIKE quotations, a PO is never edited in place once saved (spec:
// add-purchase-order) — reopening one (`?id=`) is always view-only. The only
// ways to change what an issued PO says are "ยกเลิกใบนี้" (cancel — stops it
// counting, keeps the row) and "ออกใบใหม่แทนใบนี้" (supersede — a brand-new
// PO, brand-new number, linked back to the old one), so there is no
// versioning/draft-autosave machinery here the way the quotation builder has.
//
// What the owner asked for in step P.2 (2026-12-17), modelled on the quotation builder: a click on a part of the paper jumps to its box in the form
// (`jumpTo`, `onSheetClick`); a bar under the form lists what is missing (`poProblems`), each a jump, and the boxes that still lack something are
// drawn red once the admin was sent to one; ONLY `poBlockers` — no supplier name, no items — hold a save, a print and a PDF back (a pop-up,
// `PoRequiredDialog`), and anything else only ASKS first ("จะทำต่อเลย หรือกลับไปแก้") — the save button too. A NEW PO starts with the default approver
// and with no default terms.
//
// Step P.3 (2026-12-17): saving the PO also saves its SUPPLIER (`poSupplierSync.ts`, `syncSupplier`). A supplier typed here that the list does not have
// is ADDED to it (POST /api/suppliers, before the PO, which then carries the new id); one of the list whose details here differ asks first — a ticked
// checkbox "อัปเดตข้อมูลผู้ขายในรายชื่อด้วย" — and is PUT only with what changed. Picking a supplier fills the e-mail too. A supplier request that
// fails never stops the PO.

// Our ADDRESS and PHONE as the paper prints them are the admin-editable ones
// from the company profile in /settings (GET /api/settings/company-profile);
// these are the fallback for the seconds before that fetch lands or if it
// fails — a purchase order must print with an address either way. (Our NAME,
// tax id and logo are fixed, and live with the paper: poPaperParts /
// quoteCompany.) The same fallback the job-sheet page has.
const PROFILE_FALLBACK = {
  address:
    "93 ซอยงามวงศ์วาน 6 แยก 19 ถนนงามวงศ์วาน ตำบลบางเขน อำเภอเมืองนนทบุรี จ.นนทบุรี 11000",
  phone: "062-012-9895",
};

/** Our tax id as the form shows it, grouped (0-1255-69024-42-4) — the very number the paper prints (poPaper.ts), just not grouped there. */
const OUR_TAX_ID = formatTaxId(COMPANY.taxId);

/** The name the PO goes by as a file — `PO-<number>`, made safe for a file system. The PDF is saved as `<it>.pdf`, and the print dialog's "Save as
 *  PDF" suggests the same name (usePrintFileTitle below). */
function poFileBase(docNo: string): string {
  return `PO-${(docNo || "document").replace(/[^\w.-]/g, "_")}`;
}

/** Two animation frames: a state change made just before has been committed AND painted by the time this resolves. */
function nextPaint(): Promise<void> {
  return new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
  );
}

function randomId(): string {
  return typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15);
}

function newItem(): PoItem {
  return { id: randomId(), name: "", description: "", qty: 1, unit: "ชิ้น", unitPrice: 0 };
}

function emptyState(): PoState {
  return {
    id: "",
    docNo: "",
    docDate: "",
    deliveryDate: "",
    issuedBy: "",
    companyTaxId: "",
    supplierCompany: "",
    supplierContact: "",
    supplierPhone: "",
    supplierAddress: "",
    supplierTaxId: "",
    items: [],
    discount: 0,
    discountType: "amount",
    vatEnabled: true,
    // No default text any more (the owner, 2026-12-17): the terms are printed now, so a new PO starts with both blank — warned about when it is
    // saved, never compulsory. A saved PO keeps its own (loadExisting spreads it over this).
    paymentTerms: "",
    deliveryTerms: "",
    note: "",
  };
}

/** The PO with a supplier of the list picked into its boxes: the name, contact, phone, address and tax id are replaced by the supplier's own — and so is
 *  the e-mail (step P.3: a supplier keeps one now). A supplier with none REMOVES the key, exactly as `setSupplierEmail("")` does — never an empty text
 *  left behind, so a PO looks as it did before the box. */
function withSupplier(prev: PoState, s: Supplier): PoState {
  const next: PoState = {
    ...prev,
    supplierId: s.id,
    supplierCompany: s.companyName,
    supplierContact: s.contactName || "",
    supplierPhone: s.phone || "",
    supplierAddress: s.address || "",
    supplierTaxId: s.taxId || "",
  };
  const email = (s.email || "").trim();
  if (email) next.supplierEmail = email;
  else delete next.supplierEmail;
  return next;
}

/** The salespeople the approver is picked from — the rows of GET /api/salespeople. It is client-side JSON, so a row that is not a person is left out. */
function salespeopleOf(list: unknown): SignaturePerson[] {
  if (!Array.isArray(list)) return [];
  return list.filter(
    (p): p is SignaturePerson =>
      p !== null && typeof p === "object" && typeof (p as SignaturePerson).id === "string" && typeof (p as SignaturePerson).name === "string"
  );
}

const fmt = (n: number) =>
  n.toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const thaiDate = (iso: string) => {
  if (!iso) return "-";
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return iso;
  const months = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
  return `${d} ${months[m - 1]} ${y + 543}`;
};

// A number field that keeps the user's RAW text (so partial values like "0.5"
// aren't clobbered by controlled-input reconciliation). Same component
// quotation's builder uses.
function NumberInput({
  id,
  value,
  onChange,
  className,
  placeholder,
  ariaLabel,
}: {
  /** The box's id — the target of a jump (the missing-list, a click on the paper). */
  id?: string;
  value: number;
  onChange: (value: number) => void;
  className?: string;
  placeholder?: string;
  ariaLabel?: string;
}) {
  const [text, setText] = useState(value === 0 ? "" : String(value));
  useEffect(() => {
    if ((Number(text) || 0) !== value) setText(value === 0 ? "" : String(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <input
      id={id}
      type="text"
      inputMode="decimal"
      aria-label={ariaLabel}
      className={className}
      placeholder={placeholder}
      value={text}
      onChange={(e) => {
        const raw = e.target.value;
        if (raw !== "" && !/^\d*\.?\d*$/.test(raw)) return;
        setText(raw);
        onChange(Math.max(0, Number(raw) || 0));
      }}
    />
  );
}

interface PoSummary {
  id: string;
  docNo: string;
  docDate: string;
  createdAt: string;
  supplier: string;
  total: number;
  cancelledAt: string | null;
  supersededById: string | null;
}

const inputCls =
  "w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-orange-500/20 outline-none transition-all disabled:bg-gray-50 disabled:text-gray-500";
const labelCls = "block text-xs font-semibold text-gray-600 mb-1";

/** What the admin pressed while EDITING: the save, the print dialog or the image PDF. Each asks first when something is missing (`requestAction`). */
type PoAction = "save" | "print" | "pdf";
/** What the question says it is about to do ("จะ…ต่อเลยก็ได้"). */
const ACTION_WORD: Record<PoAction, string> = { save: "บันทึก", print: "พิมพ์", pdf: "ดาวน์โหลด" };
/** The "go on" button of the question. */
const ACTION_GO_ON: Record<PoAction, string> = { save: "บันทึกต่อ", print: "พิมพ์ต่อ", pdf: "ดาวน์โหลดต่อ" };

/** How many problems the "ยังขาดข้อมูลบางอย่าง" dialog spells out — it has no scroll, and a PO of many bare lines would run off the screen. */
const MAX_PROBLEMS_IN_DIALOG = 8;

/** The dialog's text: what is lacking (the first few), then the choice — the quotation's `incompleteMessage`, for a purchase order. */
function incompleteMessage(problems: PoProblem[], action: PoAction): string {
  const lines = problems.slice(0, MAX_PROBLEMS_IN_DIALOG).map((p) => `• ${p.text}`);
  const more = problems.length - lines.length;
  if (more > 0) lines.push(`…และอีก ${more} อย่าง`);
  return `ใบสั่งซื้อนี้ยังขาด ${problems.length} อย่าง\n${lines.join("\n")}\n\nจะ${ACTION_WORD[action]}ต่อเลยก็ได้ หรือกลับไปแก้ก่อน`;
}

/** What a line's box says under itself when it is marked red: the problem without "รายการที่ N:" — the card it is in already says which line. */
const LINE_PROBLEM_SHORT: Record<string, string> = { name: "ยังไม่มีชื่อ", qty: "จำนวนเป็น 0", price: "ราคาเป็น 0" };
/** The short red line for a problem, fitting the box it goes under. */
function shortProblemText(p: PoProblem): string {
  return p.target.startsWith("item:") ? (LINE_PROBLEM_SHORT[p.key.split(":")[0]] ?? p.text) : p.text;
}

/** The box a click on a part of the paper (or a target of the missing-list) leads to, and the section that holds it (it is scrolled to when the box is
 *  not there). "document" and `item:<id>` are worked out in `jumpTo`. An unknown target leads nowhere. */
const JUMP_TARGETS = new Map<string, { id: string; section: string }>([
  ["docNo", { id: "po-doc-no", section: "po-section-document" }],
  ["docDate", { id: "po-doc-date", section: "po-section-document" }],
  ["deliveryDate", { id: "po-delivery-date", section: "po-section-document" }],
  ["issuedBy", { id: "po-issued-by", section: "po-section-document" }],
  ["supplier", { id: "po-supplier-company", section: "po-section-supplier" }],
  ["supplierContact", { id: "po-supplier-contact", section: "po-section-supplier" }],
  ["supplierPhone", { id: "po-supplier-phone", section: "po-section-supplier" }],
  ["supplierEmail", { id: "po-supplier-email", section: "po-section-supplier" }],
  ["items", { id: "po-add-item", section: "po-section-items" }],
  ["totals", { id: "po-discount", section: "po-section-totals" }],
  // The printed หมายเหตุ holds the payment terms, the delivery terms and the note: all three lead to the first box of the section.
  ["terms", { id: "po-payment-terms", section: "po-section-terms" }],
  ["note", { id: "po-payment-terms", section: "po-section-terms" }],
  ["approver", { id: "po-approver", section: "po-section-approver" }],
  ["approvedDate", { id: "po-approved-date", section: "po-section-approver" }],
]);

/** The BOX a problem is about, from its key (its target only names the section): the supplier's name and four details, the dates, the buyer, the terms,
 *  the approver's date, the + เพิ่มรายการ button and an item's name / quantity / price. */
function boxOfProblem(p: PoProblem, docNoFilled: boolean): string | undefined {
  switch (p.key) {
    case "supplier": return "po-supplier-company";
    case "supplierContact": return "po-supplier-contact";
    case "supplierPhone": return "po-supplier-phone";
    case "supplierAddress": return "po-supplier-address";
    case "supplierTaxId": return "po-supplier-tax-id";
    case "deliveryDate": return "po-delivery-date";
    case "issuedBy": return "po-issued-by";
    case "document": return docNoFilled ? "po-doc-date" : "po-doc-no";
    case "paymentTerms": return "po-payment-terms";
    case "deliveryTerms": return "po-delivery-terms";
    case "approvedDate": return "po-approved-date";
    case "items": return "po-add-item";
  }
  const line = /^(name|qty|price):(.+)$/.exec(p.key);
  return line ? `po-item-${line[2]}-${line[1]}` : undefined;
}

export default function PurchaseOrderPage() {
  const router = useRouter();
  const { isLoggedIn, isLoading } = useAuth();
  const [po, setPo] = useState<PoState>(emptyState);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [viewMode, setViewMode] = useState(false);
  const [loadedMeta, setLoadedMeta] = useState<{ cancelledAt: string | null; supersededById: string | null } | null>(null);
  const [supersedeOf, setSupersedeOf] = useState<string | null>(null);
  const [recent, setRecent] = useState<PoSummary[]>([]);
  const [recentSearch, setRecentSearch] = useState("");
  const [loadingRecord, setLoadingRecord] = useState(false);
  const [saving, setSaving] = useState(false);
  /** The PDF is being made (ดาวน์โหลด PDF), from the save to the file. */
  const [generating, setGenerating] = useState(false);
  /** The paper is being got ready for the print dialog (พิมพ์), from the save to the dialog opening. */
  const [printing, setPrinting] = useState(false);
  /** Our address and phone as the paper prints them: the company profile's once it has arrived, the fixed ones until then (or if it never does). */
  const [profile, setProfile] = useState(PROFILE_FALLBACK);
  /** The people the approver is picked from. Empty until the list arrives — and when it cannot: the picker is then just "เซ็นมือ". */
  const [salespeople, setSalespeople] = useState<SignaturePerson[]>([]);
  /** The paper's handle: `prepareForPrint` — the font in, the sheets measured and dealt — before a print or a PDF. */
  const paperRef = useRef<PurchaseOrderPaperHandle>(null);

  // ── Jumps, red marks and the two gates (step P.2) ─────────────────────────
  /** A jump asked for a box: the box's id, and the section that holds it (scrolled to when the box is not there). A FRESH object every time, so the
   *  same jump twice in a row still runs the focus effect. */
  const [focusRequest, setFocusRequest] = useState<{ id: string; section: string } | null>(null);
  /** The id of the PO whose boxes are drawn red — set once the admin was sent to a problem (กลับไปแก้, or a problem of the bar's list). "" = none. */
  const [marksFor, setMarksFor] = useState("");
  /** The question "ยังขาดข้อมูลบางอย่าง" is open, for this action. */
  const [askFor, setAskFor] = useState<PoAction | null>(null);
  /** The pop-up of the two blockers (no supplier name, no items) is open. */
  const [showRequired, setShowRequired] = useState(false);
  /** The checkbox "อัปเดตข้อมูลผู้ขายในรายชื่อด้วย" (step P.3): ticked, a save also brings the supplier of the list up to date with what the PO says. UI state only —
   *  never saved in the PO — and ticked again for each new PO (seedFresh) and each replacement (startSupersede). */
  const [updateSupplierList, setUpdateSupplierList] = useState(true);

  const [cancelling, setCancelling] = useState(false);
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const { toast, show: showToast, close: closeToast } = useToastMessage(3500);
  const hydratedRef = useRef(false);
  // A new PO started from a supplier's window on /suppliers (สร้างใบสั่งซื้อ →
  // ?supplierId=) opens with that supplier picked. Applied once BOTH the fresh
  // PO is seeded and the suppliers are in, whichever comes last: seedFresh
  // replaces the whole state, so picking before it would be wiped out.
  const pendingSupplierRef = useRef<string | null>(null);
  const loadedSuppliersRef = useRef<Supplier[] | null>(null);
  const freshSeededRef = useRef(false);
  // The default approver (step P.2): a NEW PO is given the one the quotation uses, once BOTH the salespeople and the default have arrived — whichever
  // comes last, and a PO seeded after either has come (seedFresh) too. These are refs, not state: they are read from the callbacks of the fetches and
  // from seedFresh, which the hydrate effect closes over at the FIRST render.
  const salespeopleRef = useRef<SignaturePerson[]>([]);
  const defaultApproverRef = useRef<string | null>(null);
  /** The PO on screen is a FRESH one (seeded by seedFresh, not saved yet): the only kind that is ever given the default. A viewed PO, a replacement (it
   *  keeps the old PO's approver) and a PO that has just been saved are not. */
  const freshRef = useRef(false);
  /** The admin has picked in the approver's picker (a person, or เซ็นมือ): from then on the default never comes back for this PO. Reset by seedFresh. */
  const approverLockedRef = useRef(false);

  /** Give the fresh PO on screen the default approver — if it is fresh, the admin has not chosen, and both answers are in. A no-op otherwise
   *  (`withDefaultPoApprover` hands the same object back, so nothing re-renders). Called as each answer arrives and by seedFresh. */
  const applyDefaultApprover = useCallback(() => {
    if (!freshRef.current || approverLockedRef.current) return;
    setPo((prev) => withDefaultPoApprover(prev, salespeopleRef.current, defaultApproverRef.current));
  }, []);

  useEffect(() => {
    if (!isLoading && !isLoggedIn) router.replace("/login");
  }, [isLoggedIn, isLoading, router]);

  // The company profile (our address and phone, for the paper), the salespeople (the approver picker) and the default approver (the quotation's setting),
  // once logged in. A failure of any is silent: the paper keeps the fixed address and phone, the picker offers only "เซ็นมือ" (a blank line to sign on), and
  // a new PO has no approver.
  useEffect(() => {
    if (!isLoggedIn) return;
    let cancelled = false;
    fetch("/api/settings/company-profile")
      .then((r) => (r.ok ? r.json() : null))
      .then((p) => {
        if (cancelled || !p) return;
        setProfile({
          address: p.addressDisplay || PROFILE_FALLBACK.address,
          phone: p.phone || PROFILE_FALLBACK.phone,
        });
      })
      .catch(() => {});
    fetch("/api/salespeople")
      .then((r) => (r.ok ? r.json() : null))
      .then((list) => {
        if (cancelled) return;
        const people = salespeopleOf(list);
        salespeopleRef.current = people;
        setSalespeople(people);
        applyDefaultApprover();
      })
      .catch(() => {});
    fetch("/api/salespeople/default-approver")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (cancelled) return;
        const id = d && typeof d === "object" && !Array.isArray(d) ? (d as { salespersonId?: unknown }).salespersonId : null;
        if (typeof id !== "string" || id === "") return;
        defaultApproverRef.current = id;
        applyDefaultApprover();
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isLoggedIn, applyDefaultApprover]);

  // The summary bar's list (or a click on the paper) sent the admin to a box: bring it into view and focus it. A section stands in when the box itself is
  // not on the page. (jsdom has no scrollIntoView.)
  useEffect(() => {
    if (!focusRequest) return;
    const el = document.getElementById(focusRequest.id) ?? document.getElementById(focusRequest.section);
    if (!el) return;
    el.focus({ preventScroll: true });
    if (typeof el.scrollIntoView === "function") el.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [focusRequest]);

  // ── The file name "Save as PDF" suggests ──────────────────────────────────
  // Chrome names that file after document.title. For the time of a print the title reads `PO-<number>` — the PDF download's name minus .pdf — and
  // `afterprint` puts it back. The shared hook registers its listeners once, for the page's life, so Ctrl+P is covered as well as the พิมพ์ button. A
  // PO with no number has no name: the title is then left alone.
  const markPrintTitle = usePrintFileTitle(po.docNo ? poFileBase(po.docNo) : "");

  const supplierLoadFailedRef = useRef(false);
  function applyPendingSupplier() {
    const wanted = pendingSupplierRef.current;
    const list = loadedSuppliersRef.current;
    if (!wanted || !list || !freshSeededRef.current) return;
    pendingSupplierRef.current = null;
    const s = list.find((x) => x.id === wanted);
    if (s) setPo((prev) => withSupplier(prev, s));
    else if (supplierLoadFailedRef.current) showToast("โหลดรายชื่อซัพพลายเออร์ไม่สำเร็จ กรุณากรอกข้อมูลผู้ขายเอง", "error");
    else showToast("ไม่พบซัพพลายเออร์ที่เลือกมา กรุณาเลือกจากรายการ", "error");
  }

  const fetchSuppliers = async () => {
    let list: Supplier[] = [];
    let failed = true;
    try {
      const res = await fetch("/api/suppliers");
      if (res.ok) {
        const body = await res.json();
        if (Array.isArray(body)) {
          list = body;
          failed = false;
        }
        setSuppliers(list);
      }
    } catch {
      /* the supplier picker just stays empty — typing the fields by hand still works */
    }
    supplierLoadFailedRef.current = failed;
    loadedSuppliersRef.current = list;
    applyPendingSupplier();
  };

  const fetchRecent = async () => {
    try {
      const res = await fetch("/api/purchase-orders");
      if (res.ok) setRecent(await res.json());
    } catch {
      /* the recent-list panel just stays empty */
    }
  };

  /** The next free PO number for `isoDate`, read from the non-windowed ledger
   *  (never the 7-day one — see quotationNumber.ts's header for why minting
   *  from a windowed list can hand back a number the ledger already owns). */
  async function mintDocNo(isoDate: string): Promise<string> {
    const prefix = poDocNoPrefix(isoDate);
    try {
      const res = await fetch(`/api/purchase-orders/docnos?base=${encodeURIComponent(prefix)}`);
      if (res.ok) {
        const list = await res.json();
        const used = (Array.isArray(list) ? list : []).map((d: { docNo?: string }) => d.docNo || "");
        return nextPoDocNo(isoDate, used);
      }
    } catch {
      /* fall through to the un-checked starting number below */
    }
    return `${prefix}${pad2(DOCNO_START)}`;
  }

  async function seedFresh() {
    const iso = toLocalDateString(new Date());
    const docNo = await mintDocNo(iso);
    // A NEW document: the current arithmetic. Not in emptyState() — a saved PO
    // is spread over that, and one saved without the key keeps its own.
    setPo({
      ...emptyState(),
      id: randomId(),
      docDate: iso,
      docNo,
      items: [newItem()],
      totalsVersion: CURRENT_TOTALS_VERSION,
    });
    setViewMode(false);
    setLoadedMeta(null);
    setSupersedeOf(null);
    setUpdateSupplierList(true);
    freshSeededRef.current = true;
    // A new PO: the default approver, unless the admin chooses otherwise (a new choice lock for a new PO).
    freshRef.current = true;
    approverLockedRef.current = false;
    applyDefaultApprover();
    applyPendingSupplier();
  }

  async function loadExisting(id: string) {
    setLoadingRecord(true);
    try {
      const res = await fetch(`/api/purchase-orders/${encodeURIComponent(id)}`);
      if (!res.ok) {
        showToast("ไม่พบใบสั่งซื้อ", "error");
        await seedFresh();
        return;
      }
      const rec = await res.json();
      freshRef.current = false; // a saved PO keeps the approver it was saved with
      setPo({ ...emptyState(), ...(rec.data || {}), id: rec.id, docNo: rec.docNo || "" });
      setLoadedMeta({ cancelledAt: rec.cancelledAt ?? null, supersededById: rec.supersededById ?? null });
      setViewMode(true);
      setSupersedeOf(null);
    } catch {
      showToast("โหลดใบสั่งซื้อไม่สำเร็จ", "error");
      await seedFresh();
    } finally {
      setLoadingRecord(false);
    }
  }

  // Hydrate ONCE on mount: reopen a saved PO (?id=…) or seed a fresh one.
  // Reads window.location.search directly (not useSearchParams) so this page
  // never needs a Suspense boundary — same trick app/quotation/page.tsx uses.
  useEffect(() => {
    if (hydratedRef.current) return;
    hydratedRef.current = true;
    fetchSuppliers();
    fetchRecent();
    const params = new URLSearchParams(window.location.search);
    const id = params.get("id");
    if (id) {
      loadExisting(id);
    } else {
      // Only for a NEW PO: an issued one (?id=) keeps the supplier it has.
      pendingSupplierRef.current = params.get("supplierId");
      seedFresh();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function set<K extends keyof PoState>(key: K, value: PoState[K]) {
    setPo((prev) => ({ ...prev, [key]: value }));
  }

  function updateItem(id: string, patch: Partial<PoItem>) {
    setPo((prev) => ({
      ...prev,
      items: prev.items.map((it) => (it.id === id ? { ...it, ...patch } : it)),
    }));
  }

  function removeItem(id: string) {
    setPo((prev) => ({ ...prev, items: prev.items.filter((it) => it.id !== id) }));
  }

  function addItem() {
    setPo((prev) => ({ ...prev, items: [...prev.items, newItem()] }));
  }

  function pickSupplier(id: string) {
    const s = suppliers.find((x) => x.id === id);
    if (!s) return;
    // Every supplier box is replaced by the supplier's own — the e-mail too (step P.3: a supplier keeps one now).
    setPo((prev) => withSupplier(prev, s));
  }

  /** The supplier contact's e-mail is OPTIONAL and a PO is one JSON blob: the key is written only when something is typed, and REMOVED when the
   *  box is emptied (or holds only blanks) — never an empty string left behind, so a PO saved without one looks just like it did before the box. */
  function setSupplierEmail(value: string) {
    setPo((prev) => {
      if (value.trim() === "") {
        if (!("supplierEmail" in prev)) return prev;
        const next = { ...prev };
        delete next.supplierEmail;
        return next;
      }
      return prev.supplierEmail === value ? prev : { ...prev, supplierEmail: value };
    });
  }

  /** วันที่อนุมัติ is OPTIONAL and a PO is one JSON blob: the key is written only when a date is typed, and REMOVED when the box is emptied — never an
   *  empty string left behind (as `setSupplierEmail`). */
  function setApprovedDate(value: string) {
    setPo((prev) => {
      if (value.trim() === "") {
        if (!("approvedDate" in prev)) return prev;
        const next = { ...prev };
        delete next.approvedDate;
        return next;
      }
      return prev.approvedDate === value ? prev : { ...prev, approvedDate: value };
    });
  }

  /** ผู้อนุมัติ was picked: "" is เซ็นมือ (no keys at all), anything else a person of the list. */
  function pickApprover(id: string) {
    const person = id === "" ? null : salespeople.find((p) => p.id === id);
    if (person === undefined) return; // the stored row of a person who has left the list: nothing to change to
    // The admin's own choice — even เซ็นมือ: the default approver never comes back for this PO.
    approverLockedRef.current = true;
    setPo((prev) => withPoApprover(prev, person));
  }

  const filteredRecent = useMemo(() => {
    const term = recentSearch.trim().toLowerCase();
    if (!term) return recent;
    return recent.filter(
      (r) => r.docNo.toLowerCase().includes(term) || r.supplier.toLowerCase().includes(term)
    );
  }, [recent, recentSearch]);

  const isCancelled = Boolean(loadedMeta?.cancelledAt);
  const isSuperseded = Boolean(loadedMeta?.supersededById);
  const isReadOnly = viewMode && !supersedeOf;

  /** The 409 path both create and supersede share: re-read the day's
   *  non-windowed ledger and advance past the taken number. NOT
   *  auto-resubmitted — the number is printed on a document a supplier
   *  receives, so the admin sees the new one before it is committed. */
  async function handleDocNoConflict(serverMessage?: string | null) {
    const taken = po.docNo.trim();
    const next = await mintDocNo(po.docDate || toLocalDateString(new Date()));
    if (!next || next === taken) {
      showToast(serverMessage || "เลขที่ใบสั่งซื้อซ้ำ กรุณาเปลี่ยนเลขที่", "error");
      return;
    }
    setPo((prev) => (prev.docNo.trim() === taken ? { ...prev, docNo: next } : prev));
    showToast(
      `เลขที่ ${taken} ถูกใช้ไปแล้ว ระบบเปลี่ยนเป็น ${next} ให้อัตโนมัติ — กรุณากดบันทึกอีกครั้ง`,
      "error"
    );
  }

  /**
   * The supplier's half of a save (step P.3), run once the gates have passed and BEFORE the PO is POSTed: carry out what `supplierPlan` says —
   * a supplier typed on the PO is ADDED to the list (POST /api/suppliers), and a supplier of the list whose details differ is brought up to date
   * (PUT) when the checkbox is ticked. Answers the id the PO is to carry (the new supplier's, or the one matched by id or name), whether the list
   * changed, and what failed. It NEVER throws, and a request that fails never stops the PO: the caller saves it all the same and says so afterwards.
   * What succeeded is put in the page's own list at once (the next save finds a supplier just added, even if the PO then fails — a taken number —
   * and the reload that follows is slower than the admin's next click); the reload itself is the caller's.
   */
  async function syncSupplier(plan: SupplierPlan): Promise<{ supplierId?: string; changed: boolean; failed: "create" | "update" | null }> {
    const headers = { "Content-Type": "application/json" };
    const idOf = (body: unknown): string | undefined => {
      const id = body !== null && typeof body === "object" ? (body as { id?: unknown }).id : undefined;
      return typeof id === "string" && id !== "" ? id : undefined;
    };
    if (plan.kind === "create") {
      try {
        const res = await fetch("/api/suppliers", { method: "POST", headers, body: JSON.stringify(plan.data) });
        if (!res.ok) return { changed: false, failed: "create" };
        const made: unknown = await res.json().catch(() => null);
        const id = idOf(made);
        if (id) setSuppliers((prev) => (prev.some((s) => s.id === id) ? prev : [made as Supplier, ...prev]));
        // Saved, though there may be no id to link the PO to (it is then saved unlinked): not a failure.
        return { supplierId: id, changed: true, failed: null };
      } catch {
        return { changed: false, failed: "create" };
      }
    }
    if (plan.kind === "linked") {
      const supplierId = plan.supplierId;
      if (plan.changes.length === 0 || !updateSupplierList) return { supplierId, changed: false, failed: null };
      try {
        const res = await fetch(`/api/suppliers/${encodeURIComponent(supplierId)}`, { method: "PUT", headers, body: JSON.stringify(plan.patch) });
        if (!res.ok) return { supplierId, changed: false, failed: "update" };
        const updated: unknown = await res.json().catch(() => null);
        if (idOf(updated) === supplierId) setSuppliers((prev) => prev.map((s) => (s.id === supplierId ? (updated as Supplier) : s)));
        return { supplierId, changed: true, failed: null };
      } catch {
        return { supplierId, changed: false, failed: "update" };
      }
    }
    return { changed: false, failed: null };
  }

  /** The save itself — it never ASKS about what is missing (that is `requestAction`, in front of every button). The two blockers hold it back all the
   *  same: this is also the save-first gate of the print and the PDF, and a blocker there would otherwise reach the server. */
  async function handleSave(): Promise<boolean> {
    if (saving) return false;
    if (poBlockers(po).length > 0) {
      setShowRequired(true);
      return false;
    }
    setSaving(true);
    try {
      // The supplier first (step P.3): added to the list, or brought up to date, and the PO then carries its id — in what is POSTed AND in the
      // page's state, so a save that fails below (a taken number) and is pressed again links to the same supplier, never adds it twice.
      const sync = await syncSupplier(supplierPlan(po, suppliers));
      if (sync.supplierId && sync.supplierId !== po.supplierId) {
        const linkedId = sync.supplierId;
        setPo((prev) => (prev.supplierId === linkedId ? prev : { ...prev, supplierId: linkedId }));
      }
      if (sync.changed) void fetchSuppliers();
      const toSave: PoState = sync.supplierId ? { ...po, supplierId: sync.supplierId } : po;

      const endpoint = supersedeOf
        ? `/api/purchase-orders/${encodeURIComponent(supersedeOf)}/supersede`
        : "/api/purchase-orders";
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: po.id, docNo: po.docNo, data: toSave }),
      });
      if (res.status === 409) {
        const data = await res.json().catch(() => null);
        await handleDocNoConflict(data?.error);
        return false;
      }
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        showToast(data?.error || "บันทึกใบสั่งซื้อไม่สำเร็จ", "error");
        return false;
      }
      showToast(supersedeOf ? "ออกใบสั่งซื้อใหม่แทนใบเดิมสำเร็จ" : "บันทึกใบสั่งซื้อสำเร็จ", "success");
      // A supplier request that failed did not stop the PO — it is said AFTER the success toast (one toast replaces another), so it stays on screen.
      if (sync.failed) {
        showToast(
          sync.failed === "create" ? "บันทึกใบสั่งซื้อแล้ว แต่เพิ่มผู้ขายเข้ารายชื่อไม่สำเร็จ" : "บันทึกใบสั่งซื้อแล้ว แต่อัปเดตรายชื่อผู้ขายไม่สำเร็จ",
          "error"
        );
      }
      setViewMode(true);
      setLoadedMeta({ cancelledAt: null, supersededById: null });
      setSupersedeOf(null);
      freshRef.current = false; // saved: only looked at from here on, so the default approver is never given to it
      router.replace(`/purchase-order?id=${encodeURIComponent(po.id)}`);
      fetchRecent();
      return true;
    } catch {
      showToast("เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ กรุณาลองใหม่", "error");
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function handleCancel() {
    if (cancelling) return;
    setCancelling(true);
    try {
      const res = await fetch(`/api/purchase-orders/${encodeURIComponent(po.id)}/cancel`, {
        method: "POST",
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        showToast(data?.error || "ยกเลิกใบสั่งซื้อไม่สำเร็จ", "error");
        return;
      }
      setLoadedMeta((prev) => (prev ? { ...prev, cancelledAt: new Date().toISOString() } : prev));
      showToast("ยกเลิกใบสั่งซื้อสำเร็จ", "success");
      setShowCancelConfirm(false);
      fetchRecent();
    } catch {
      showToast("เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ กรุณาลองใหม่", "error");
    } finally {
      setCancelling(false);
    }
  }

  async function handleDelete(id: string) {
    if (deletingId) return;
    setDeletingId(id);
    try {
      const res = await fetch(`/api/purchase-orders/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        showToast(data?.error || "ลบใบสั่งซื้อไม่สำเร็จ", "error");
        return;
      }
      // Remove from the local list immediately
      setRecent((prev) => prev.filter((r) => r.id !== id));
      showToast("ลบใบสั่งซื้อสำเร็จ", "success");
      setPendingDeleteId(null);
      // If currently viewing the deleted PO, reset to a fresh form
      if (po.id === id) {
        seedFresh();
        router.replace("/purchase-order");
      }
    } catch {
      showToast("เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ กรุณาลองใหม่", "error");
    } finally {
      setDeletingId(null);
    }
  }

  async function startSupersede() {
    const oldId = po.id;
    const iso = toLocalDateString(new Date());
    const docNo = await mintDocNo(iso);
    // `totalsVersion` travels with `prev`: the replacement continues the PO
    // it replaces, in its arithmetic (quotationTotals.ts).
    freshRef.current = false; // the replacement keeps the old PO's approver (or the lack of one)
    setPo((prev) => ({ ...prev, id: randomId(), docNo, docDate: iso }));
    setSupersedeOf(oldId);
    setViewMode(false);
    setLoadedMeta(null);
    setUpdateSupplierList(true);
    showToast(`สร้างใบสั่งซื้อใหม่ ${docNo} แทนใบเดิม — แก้ไขแล้วกดบันทึก`, "success");
  }

  // ── Jumps: from a click on the paper, and from the missing-list ───────────

  /**
   * Take the admin to a box of the form: set a FRESH `focusRequest` (the focus effect focuses the box, or scrolls to its section when the box is not on
   * the page, once this render has shown it). The one helper behind a click on the paper and the summary bar's list — the quotation's `jumpTo`.
   * `target` is a `poProblems` target — supplier, items, document, terms, approver, `item:<id>` — or what only the paper asks for (`poPaperJump`):
   * docNo, docDate, deliveryDate, issuedBy, supplierContact / Phone / Email, totals, note, approvedDate. `fieldId` names another box than the usual
   * one. An unknown target does nothing.
   */
  function jumpTo(target: string, fieldId?: string) {
    let id: string;
    let section: string;
    if (target.startsWith("item:")) {
      const itemId = target.slice("item:".length);
      id = fieldId ?? `po-item-${itemId}-name`;
      // An item with no usable id (`#3`, from poChecks) has no card to go to: the items' section.
      section = itemId.startsWith("#") ? "po-section-items" : `po-item-${itemId}`;
    } else if (target === "document") {
      // The number first, else the date.
      id = fieldId ?? (po.docNo.trim() ? "po-doc-date" : "po-doc-no");
      section = "po-section-document";
    } else {
      const place = JUMP_TARGETS.get(target);
      if (!place) return;
      id = fieldId ?? place.id;
      section = place.section;
    }
    setFocusRequest({ id, section });
  }

  /** The admin picked a problem in the bar's list — or pressed กลับไปแก้ / ไปกรอก: take them to its box, and mark every box that lacks something. */
  function jumpToProblem(p: PoProblem) {
    jumpTo(p.target, boxOfProblem(p, po.docNo.trim() !== ""));
    setMarksFor(po.id);
  }

  /** A click anywhere on the paper (edit mode): the nearest part marked `data-jump` says where to go. */
  function onSheetClick(e: { target: EventTarget }) {
    // Selecting text on the paper to copy it ends in a click as well.
    if (window.getSelection()?.toString()) return;
    const target = (e.target as Element).closest("[data-jump]")?.getAttribute("data-jump");
    if (!target) return;
    jumpTo(target);
  }

  // ── The gates in front of บันทึก, พิมพ์ and ดาวน์โหลด PDF ─────────────────

  /** Do what was pressed — with no more questions: the save, the print dialog (it saves first) or the image PDF (it saves first). */
  function runAction(action: PoAction) {
    if (action === "save") void handleSave();
    else if (action === "print") void handlePrint();
    else void handleDownloadPdf();
  }

  /**
   * Every press of บันทึก, 🖨️ พิมพ์ and ⬇️ ดาวน์โหลด PDF while EDITING (a new PO, or a replacement) comes here first:
   *  - the supplier's name or the items missing (`poBlockers`) → the pop-up, and NOTHING is saved, printed or made;
   *  - anything else missing → the question "ยังขาดข้อมูลบางอย่าง" (กลับไปแก้, or go on) — the save button asks too;
   *  - nothing missing → straight on.
   * A PO that is only looked at prints and downloads as before, never asked. Going on runs `runAction` directly, so the save inside the print and the
   * PDF does not ask a second time.
   */
  function requestAction(action: PoAction) {
    if (saving || generating || printing) return;
    if (!isReadOnly) {
      if (blockers.length > 0) {
        setShowRequired(true);
        return;
      }
      if (problems.length > 0) {
        setAskFor(action);
        return;
      }
    }
    runAction(action);
  }

  // ── On paper: save first, then print or download ──────────────────────────
  //
  // BOTH buttons that put the paper on paper (ดาวน์โหลด PDF and พิมพ์) go through `saveBeforePaper`, so a purchase order is never printed — and never
  // downloaded — without being a real record.

  /** A PO that hasn't been saved yet (or is being superseded) is saved first — the paper is the copy a supplier keeps, so it must correspond to a
   *  real record. A PO already saved (reopened, view-only) is not saved again. Answers whether the paper may go: false when the save did not land
   *  (the toast has said why), and then nothing is made or printed. */
  async function saveBeforePaper(): Promise<boolean> {
    if (!viewMode || supersedeOf) return handleSave();
    return true;
  }

  // ── PDF ───────────────────────────────────────────────────────────────────
  //
  // The SAME exporter /quotation uses (`paperToPdf`: jspdf + html2canvas-pro rasterising the paper's own sheets, both dynamically imported so they
  // load on click and never run on the server — heavy PDF/DOM libraries have broken this app on Vercel before). There is deliberately no second
  // exporter in this project, and no hand-made pagination here any more: the paper measures its own parts in the real layout and deals them over
  // fixed A4 sheets, so the PDF is one image page per sheet, cut exactly where the paper cuts.
  async function generatePdf(docNo: string) {
    // A save immediately before this one has just turned the page to its read-only layout: wait for React to actually paint it before measuring.
    await nextPaint();
    // The font in, the parts measured, the sheets dealt (returns at once when that is already so).
    await paperRef.current?.prepareForPrint();
    const paper = document.querySelector<HTMLElement>('[data-testid="po-paper"]');
    if (!paper) throw new Error("The purchase order's paper is not on the page.");
    const pdf = await paperToPdf(paper);
    pdf.save(`${poFileBase(docNo)}.pdf`);
  }

  async function handleDownloadPdf() {
    if (generating || printing) return;
    setGenerating(true);
    try {
      // The number that is on the form when the button is pressed is the one that is saved, and the one the file carries.
      const docNo = po.docNo;
      if (!(await saveBeforePaper())) return;
      await generatePdf(docNo);
    } catch {
      showToast("สร้าง PDF ไม่สำเร็จ กรุณาลองใหม่", "error");
    } finally {
      setGenerating(false);
    }
  }

  // ── Print ─────────────────────────────────────────────────────────────────
  //
  // The PDF above is a picture of the paper; this is the paper itself, so the text stays sharp and copyable. The paper is the PRINT ROOT (its own
  // stylesheet shows nothing but it), so this button only has to get it ready: save first (the same gate as the download), the title carrying the
  // file name (some browsers read it before `beforeprint` has run), the paper's own sheets measured — and then the browser's dialog.
  //
  // Ctrl+P needs none of this and prints the paper too, but straight off the screen: a PO not saved yet then prints with the number it has on the
  // form. That is accepted — the buttons are the saved route.
  async function handlePrint() {
    if (generating || printing) return;
    setPrinting(true);
    try {
      if (!(await saveBeforePaper())) return;
      // The same wait as the PDF's: the read-only layout must be painted before the sheets are measured and printed.
      await nextPaint();
      markPrintTitle();
      // Synchronous when the sheets are already dealt (the usual case), a promise while the font or a picture is still on its way. A failed
      // preparation still prints what is on screen, as the quotation does.
      const ready = paperRef.current?.prepareForPrint();
      if (ready) await ready.then(undefined, () => undefined);
      window.print();
    } catch {
      showToast("เปิดหน้าต่างพิมพ์ไม่สำเร็จ กรุณาลองใหม่", "error");
    } finally {
      setPrinting(false);
    }
  }

  const supplierOptions = suppliers.map((s) => ({
    value: s.id,
    label: s.companyName,
    subLabel: s.contactName || undefined,
  }));

  // The ผู้อนุมัติ picker's rows: nobody (to sign by hand) first, then the salespeople, and the stored approver if the list no longer has them.
  const approverOptions = poApproverOptions(salespeople, po);

  // What the PO still lacks — listed in the bar under the form and asked about before a save, a print and a PDF. Only the two blockers (no supplier
  // name, no items) hold anything back.
  const problems = poProblems(po);
  const blockers = poBlockers(po);
  // What a save will do to the supplier list (step P.3): a typed supplier is added, one of the list whose details differ asks first. Shown under the
  // supplier's boxes while editing, and carried out by handleSave from the same `supplierPlan`.
  const supplierSync = useMemo(() => supplierPlan(po, suppliers), [po, suppliers]);
  // Nothing to say any more (the PO is only being looked at, or both are there): the pop-up is forgotten, so it cannot spring open by itself the next
  // time one goes missing.
  if (showRequired && (isReadOnly || blockers.length === 0)) setShowRequired(false);

  // The red marks: once the admin has been sent to a problem (กลับไปแก้, ไปกรอก, or a problem picked in the bar's list) every box that still lacks something
  // is drawn red with a short line under it. Read from the problems RIGHT NOW, never a copy — a box goes back to normal the moment its problem is gone, and a
  // lack that appears meanwhile shows at once. Everything fixed — or another PO on screen — ends the marking, so a problem that comes back later is not red
  // until the admin is sent to it again. key → the line.
  const markText = new Map<string, string>();
  if (marksFor !== "" && marksFor === po.id && !isReadOnly) {
    for (const p of problems) markText.set(p.key, shortProblemText(p));
  }
  if (marksFor !== "" && (marksFor !== po.id || problems.length === 0)) setMarksFor("");
  /** A marked box's red border, and the red line under it. */
  const redBox = (key: string) => (markText.has(key) ? PROBLEM_BOX : "");
  const redLine = (key: string) =>
    markText.has(key) ? (
      <p className={PROBLEM_TEXT} data-testid={`problem-${key}`}>
        {markText.get(key)}
      </p>
    ) : null;
  // The document's number and date share one problem: only the box that is blank is marked.
  const docNoMarked = markText.has("document") && !(po.docNo || "").trim();
  const docDateMarked = markText.has("document") && !(po.docDate || "").trim();

  // The money for the bar, from the PO's own arithmetic (the paper's, poPaperParts).
  const totals = computeQuoteTotals({
    items: Array.isArray(po.items) ? po.items : [],
    discount: po.discount,
    discountType: po.discountType,
    vatEnabled: po.vatEnabled,
    totalsVersion: po.totalsVersion,
  });

  if (isLoading || !isLoggedIn) {
    return (
      <div className="flex justify-center items-center h-screen bg-gray-50">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-orange-600"></div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50/50">
      {toast && (
        <div className="fixed top-6 right-6 z-[100] animate-in slide-in-from-top-4 fade-in">
          <Toast message={toast.message} type={toast.type} onClose={closeToast} />
        </div>
      )}

      <div className="bg-white border-b border-gray-100 sticky top-0 z-30">
        <div className="max-w-[1560px] mx-auto px-4 sm:px-6 py-4 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
          <div>
            <AdminHomeButton className="mb-2" />
            <h1 className="text-xl font-bold text-gray-900">📝 ใบสั่งซื้อ (Purchase Order)</h1>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {isReadOnly && !isCancelled && !isSuperseded && (
              <button
                onClick={startSupersede}
                className="px-4 py-2 bg-white border border-gray-200 text-gray-700 font-semibold rounded-xl hover:bg-gray-50 text-sm shadow-sm"
              >
                ✏️ ออกใบใหม่แทนใบนี้
              </button>
            )}
            {isReadOnly && !isCancelled && !isSuperseded && (
              <button
                onClick={() => setShowCancelConfirm(true)}
                className="px-4 py-2 bg-white border border-red-200 text-red-600 font-semibold rounded-xl hover:bg-red-50 text-sm shadow-sm"
              >
                ยกเลิกใบนี้
              </button>
            )}
            <button
              onClick={() => seedFresh()}
              className="px-4 py-2 bg-white border border-gray-200 text-gray-700 font-semibold rounded-xl hover:bg-gray-50 text-sm shadow-sm"
            >
              + สร้างใบใหม่
            </button>
            {!isReadOnly && (
              <button
                onClick={() => requestAction("save")}
                disabled={saving}
                className="px-4 py-2 bg-gray-800 hover:bg-gray-900 text-white font-semibold rounded-xl text-sm shadow-sm disabled:opacity-50"
              >
                {saving ? "กำลังบันทึก..." : "บันทึก"}
              </button>
            )}

            {/* พิมพ์ — the paper prints itself (it is the print root); the button
                saves first, exactly as the download does, so a PO is never
                printed without being a real record. Secondary (white, orange
                border): the download stays the orange one. */}
            <button
              onClick={() => requestAction("print")}
              disabled={generating || printing || saving}
              title="บันทึกใบนี้ก่อน (ถ้ายังไม่ได้บันทึก) แล้วเปิดหน้าต่างพิมพ์ — เลือก «บันทึกเป็น PDF» ได้ ตัวหนังสือคมชัด คัดลอกได้"
              className="px-4 py-2 bg-white border border-orange-500 text-orange-600 hover:bg-orange-50 font-semibold rounded-xl text-sm shadow-sm disabled:opacity-50"
            >
              {printing ? "กำลังเตรียมพิมพ์..." : "🖨️ พิมพ์"}
            </button>
            <button
              onClick={() => requestAction("pdf")}
              disabled={generating || printing || saving}
              className="px-4 py-2 bg-orange-500 hover:bg-orange-600 text-white font-semibold rounded-xl text-sm shadow-sm disabled:opacity-50"
            >
              {generating ? "กำลังสร้าง..." : "⬇️ ดาวน์โหลด PDF"}
            </button>
          </div>
        </div>
      </div>

      {(isCancelled || isSuperseded) && (
        <div className={`max-w-[1560px] mx-auto px-4 sm:px-6 pt-4`}>
          <div className={`rounded-xl border px-4 py-3 text-sm font-semibold ${isCancelled ? "bg-red-50 border-red-200 text-red-700" : "bg-amber-50 border-amber-200 text-amber-700"}`}>
            {isCancelled ? "⚠️ ใบสั่งซื้อนี้ถูกยกเลิกแล้ว" : "ℹ️ ใบสั่งซื้อนี้ถูกออกใบใหม่แทนไปแล้ว"}
          </div>
        </div>
      )}

      <div className={`max-w-[1560px] mx-auto px-4 sm:px-6 py-6 ${isReadOnly ? "flex flex-col items-center" : "grid grid-cols-1 xl:grid-cols-[380px_1fr] 2xl:grid-cols-[400px_1fr]"} gap-6 items-start`}>
        {/* ══ LEFT: form ══ */}
        {!isReadOnly && (
          <div className="space-y-5">
            <section id="po-section-document" className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 space-y-4">
              <h2 className="font-bold text-gray-800">ข้อมูลเอกสาร</h2>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={labelCls}>เลขที่ใบสั่งซื้อ</label>
                  <input
                    id="po-doc-no"
                    aria-label="เลขที่ใบสั่งซื้อ"
                    className={`${inputCls} ${docNoMarked ? PROBLEM_BOX : ""}`}
                    value={po.docNo}
                    onChange={(e) => set("docNo", e.target.value)}
                  />
                  {docNoMarked && redLine("document")}
                </div>
                <div>
                  <label className={labelCls}>วันที่ออกเอกสาร</label>
                  <input id="po-doc-date" type="date" className={`${inputCls} ${docDateMarked ? PROBLEM_BOX : ""}`} value={po.docDate} onChange={(e) => set("docDate", e.target.value)} />
                  {docDateMarked && redLine("document")}
                </div>
                <div>
                  <label className={labelCls}>วันที่ต้องการรับสินค้า</label>
                  <input id="po-delivery-date" type="date" className={`${inputCls} ${redBox("deliveryDate")}`} value={po.deliveryDate} onChange={(e) => set("deliveryDate", e.target.value)} />
                  {redLine("deliveryDate")}
                </div>
                <div>
                  <label className={labelCls}>ผู้จัดทำ/ผู้สั่งซื้อ</label>
                  <input id="po-issued-by" className={`${inputCls} ${redBox("issuedBy")}`} value={po.issuedBy} onChange={(e) => set("issuedBy", e.target.value)} placeholder="ชื่อผู้สั่งซื้อ" />
                  {redLine("issuedBy")}
                </div>
                {/* Our tax id is ONE fixed number on every purchase order (COMPANY.taxId, as on the quotation): shown, never typed. The PO's own
                    `companyTaxId` key stays in the data (old POs have it, and what is saved and sent is unchanged) but the paper no longer reads it. */}
                <div className="col-span-2">
                  <p className={labelCls}>เลขผู้เสียภาษี (บริษัทเรา)</p>
                  <p className="text-sm text-gray-900 tabular-nums" data-testid="po-company-tax-id">{OUR_TAX_ID}</p>
                  <p className="mt-0.5 text-xs text-gray-500">เลขนี้ใช้กับใบสั่งซื้อทุกใบ</p>
                </div>
              </div>
            </section>

            <section id="po-section-supplier" className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 space-y-4">
              <h2 className="font-bold text-gray-800">ผู้ขาย / ซัพพลายเออร์</h2>
              <div>
                <label className={labelCls}>เลือกจากรายชื่อซัพพลายเออร์ (ไม่บังคับ)</label>
                <SearchableDropdown
                  options={supplierOptions}
                  value={po.supplierId || ""}
                  onChange={pickSupplier}
                  placeholder="ค้นหาซัพพลายเออร์..."
                />
              </div>
              <div>
                <label className={labelCls}>ชื่อบริษัท</label>
                <input
                  id="po-supplier-company"
                  aria-label="ชื่อบริษัทซัพพลายเออร์"
                  className={`${inputCls} ${redBox("supplier")}`}
                  value={po.supplierCompany}
                  onChange={(e) => set("supplierCompany", e.target.value)}
                />
                {redLine("supplier")}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={labelCls}>ผู้ติดต่อ</label>
                  <input id="po-supplier-contact" className={`${inputCls} ${redBox("supplierContact")}`} value={po.supplierContact} onChange={(e) => set("supplierContact", e.target.value)} />
                  {redLine("supplierContact")}
                </div>
                <div>
                  <label className={labelCls}>เบอร์โทร</label>
                  <input id="po-supplier-phone" className={`${inputCls} ${redBox("supplierPhone")}`} value={po.supplierPhone} onChange={(e) => set("supplierPhone", e.target.value)} />
                  {redLine("supplierPhone")}
                </div>
              </div>
              <div>
                <label className={labelCls}>อีเมลผู้ติดต่อ (ไม่บังคับ)</label>
                <input
                  id="po-supplier-email"
                  type="text"
                  inputMode="email"
                  aria-label="อีเมลผู้ติดต่อ"
                  className={inputCls}
                  value={po.supplierEmail ?? ""}
                  onChange={(e) => setSupplierEmail(e.target.value)}
                  placeholder="name@company.com"
                />
              </div>
              <div>
                <label className={labelCls}>ที่อยู่</label>
                <textarea id="po-supplier-address" className={`${inputCls} ${redBox("supplierAddress")}`} rows={2} value={po.supplierAddress} onChange={(e) => set("supplierAddress", e.target.value)} />
                {redLine("supplierAddress")}
              </div>
              <div>
                <label className={labelCls}>เลขประจำตัวผู้เสียภาษี</label>
                <input id="po-supplier-tax-id" className={`${inputCls} ${redBox("supplierTaxId")}`} value={po.supplierTaxId} onChange={(e) => set("supplierTaxId", e.target.value)} placeholder="0-0000-00000-00-0" />
                {redLine("supplierTaxId")}
              </div>
              {/* What the save will do to the supplier list (step P.3). A supplier typed here that the list does not have is ADDED when the PO is saved —
                  no trip to /suppliers. One that is in the list but whose details here differ ASKS: ticked by default, and the admin may untick it when
                  the details are for this PO only. Nothing to say when the PO simply repeats the supplier (or has no name yet). */}
              {supplierSync.kind === "create" && (
                <p
                  data-testid="po-supplier-new"
                  className="rounded-lg border border-sky-100 bg-sky-50 px-3 py-2 text-xs text-sky-800"
                >
                  ผู้ขายรายใหม่ — จะเพิ่มเข้ารายชื่อผู้ขายให้เมื่อกดบันทึก
                </p>
              )}
              {supplierSync.kind === "linked" && supplierSync.changes.length > 0 && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 space-y-1.5">
                  <label htmlFor="po-supplier-update" className="flex items-start gap-2 text-sm font-semibold text-gray-800">
                    <input
                      id="po-supplier-update"
                      data-testid="po-supplier-update"
                      type="checkbox"
                      className="mt-0.5"
                      checked={updateSupplierList}
                      onChange={(e) => setUpdateSupplierList(e.target.checked)}
                    />
                    อัปเดตข้อมูลผู้ขายในรายชื่อด้วย
                  </label>
                  <ul className="space-y-0.5 pl-6 text-xs text-gray-700">
                    {supplierSync.changes.map((c) => (
                      <li key={c.field} className="whitespace-pre-line wrap-break-word">
                        {`${c.label}: ${c.from === "" ? "(ว่าง)" : c.from} → ${c.to}`}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>

            <section id="po-section-items" className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-bold text-gray-800">รายการสินค้า</h2>
                <button
                  id="po-add-item"
                  onClick={addItem}
                  className={`px-3 py-1.5 bg-orange-50 text-orange-700 font-semibold rounded-lg text-sm hover:bg-orange-100 ${markText.has("items") ? `border ${PROBLEM_BOX}` : ""}`}
                >
                  + เพิ่มรายการ
                </button>
              </div>
              {redLine("items")}
              <div className="space-y-3">
                {po.items.map((it, idx) => (
                  <div key={it.id} id={`po-item-${it.id}`} className="border border-gray-100 rounded-xl p-3 space-y-2">
                    <div className="flex items-start gap-2">
                      <span className="text-xs font-bold text-gray-400 mt-2 w-4">{idx + 1}</span>
                      <div className="flex-1 space-y-2">
                        <div>
                          <input
                            id={`po-item-${it.id}-name`}
                            aria-label={`ชื่อรายการ ${idx + 1}`}
                            className={`${inputCls} ${redBox(`name:${it.id}`)}`}
                            placeholder="ชื่อรายการ"
                            value={it.name}
                            onChange={(e) => updateItem(it.id, { name: e.target.value })}
                          />
                          {redLine(`name:${it.id}`)}
                        </div>
                        <textarea
                          className={inputCls}
                          placeholder="รายละเอียดเพิ่มเติม (ไม่บังคับ)"
                          rows={2}
                          value={it.description}
                          onChange={(e) => updateItem(it.id, { description: e.target.value })}
                        />
                        <div className="grid grid-cols-3 gap-2">
                          <div>
                            <label className={labelCls}>จำนวน</label>
                            <NumberInput
                              id={`po-item-${it.id}-qty`}
                              ariaLabel={`จำนวน ${idx + 1}`}
                              className={`${inputCls} ${redBox(`qty:${it.id}`)}`}
                              value={it.qty}
                              onChange={(v) => updateItem(it.id, { qty: v })}
                            />
                            {redLine(`qty:${it.id}`)}
                          </div>
                          <div>
                            <label className={labelCls}>หน่วย</label>
                            <input className={inputCls} value={it.unit} onChange={(e) => updateItem(it.id, { unit: e.target.value })} />
                          </div>
                          <div>
                            <label className={labelCls}>ราคา/หน่วย</label>
                            <NumberInput
                              id={`po-item-${it.id}-price`}
                              ariaLabel={`ราคาต่อหน่วย ${idx + 1}`}
                              className={`${inputCls} ${redBox(`price:${it.id}`)}`}
                              value={it.unitPrice}
                              onChange={(v) => updateItem(it.id, { unitPrice: v })}
                            />
                            {redLine(`price:${it.id}`)}
                          </div>
                        </div>
                      </div>
                      <button
                        onClick={() => removeItem(it.id)}
                        className="p-2 text-gray-400 hover:text-red-500 rounded-lg hover:bg-red-50"
                        title="ลบรายการ"
                      >
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                        </svg>
                      </button>
                    </div>
                  </div>
                ))}
                {po.items.length === 0 && (
                  <p className="text-center text-gray-400 text-sm py-6">ยังไม่มีรายการสินค้า — กด &quot;เพิ่มรายการ&quot;</p>
                )}
              </div>
            </section>

            <section id="po-section-totals" className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 space-y-4">
              <h2 className="font-bold text-gray-800">ส่วนลด / ภาษี</h2>
              <div className="grid grid-cols-2 gap-3 items-end">
                <div>
                  <label className={labelCls}>ส่วนลดท้ายใบ</label>
                  <NumberInput id="po-discount" className={inputCls} value={po.discount} onChange={(v) => set("discount", v)} />
                </div>
                <SearchableDropdown
                  searchable={false}
                  className="w-full"
                  buttonClassName={`${inputCls} h-[38px]`}
                  value={po.discountType}
                  options={[
                    { value: "amount", label: "บาท (฿)" },
                    { value: "percent", label: "เปอร์เซ็นต์ (%)" },
                  ]}
                  onChange={(val) => set("discountType", val as "amount" | "percent")}
                />
              </div>
              <label className="flex items-center gap-2 text-sm font-medium text-gray-700">
                <input type="checkbox" checked={po.vatEnabled} onChange={(e) => set("vatEnabled", e.target.checked)} />
                คิดภาษีมูลค่าเพิ่ม 7%
              </label>
            </section>

            <section id="po-section-terms" className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 space-y-4">
              <h2 className="font-bold text-gray-800">เงื่อนไข / หมายเหตุ</h2>
              <div>
                <label className={labelCls}>เงื่อนไขการชำระเงิน</label>
                <input id="po-payment-terms" className={`${inputCls} ${redBox("paymentTerms")}`} value={po.paymentTerms} onChange={(e) => set("paymentTerms", e.target.value)} />
                {redLine("paymentTerms")}
              </div>
              <div>
                <label className={labelCls}>เงื่อนไขการส่งมอบ</label>
                <input id="po-delivery-terms" className={`${inputCls} ${redBox("deliveryTerms")}`} value={po.deliveryTerms} onChange={(e) => set("deliveryTerms", e.target.value)} />
                {redLine("deliveryTerms")}
              </div>
              <div>
                <label className={labelCls}>หมายเหตุเพิ่มเติม</label>
                <textarea id="po-note" className={inputCls} rows={2} value={po.note} onChange={(e) => set("note", e.target.value)} />
              </div>
            </section>

            {/* ผู้อนุมัติ — a section of its own: it is a signature on the paper, not a term of the order. The same picker as the quotation's
                (SearchableDropdown, never a native <select>). A NEW PO starts with nobody: a blank line to sign by hand. */}
            <section id="po-section-approver" className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 space-y-3">
              <h2 className="font-bold text-gray-800">ผู้อนุมัติ</h2>
              <div>
                <label htmlFor="po-approver" className={labelCls}>เลือกจากรายชื่อพนักงานขาย</label>
                <SearchableDropdown
                  id="po-approver"
                  className="w-full"
                  placeholder="ไม่ใส่ลายเซ็น (เซ็นมือ)"
                  value={po.approverId || ""}
                  options={approverOptions}
                  onChange={pickApprover}
                />
                <p className="mt-1 text-xs text-gray-500">
                  ลายเซ็นจะพิมพ์บนใบสั่งซื้อเหนือเส้นผู้อนุมัติ — เลือก &quot;ไม่ใส่ลายเซ็น&quot; เพื่อเซ็นด้วยมือ
                </p>
              </div>
              {/* วันที่อนุมัติ — printed on the date line beside the approver's signature. Optional: empty for a new PO, only warned about. */}
              <div>
                <label htmlFor="po-approved-date" className={labelCls}>วันที่อนุมัติ</label>
                <input
                  id="po-approved-date"
                  type="date"
                  aria-label="วันที่อนุมัติ"
                  className={`${inputCls} ${redBox("approvedDate")}`}
                  value={po.approvedDate ?? ""}
                  onChange={(e) => setApprovedDate(e.target.value)}
                />
                {redLine("approvedDate")}
                <p className="mt-1 text-xs text-gray-500">พิมพ์บนเส้นวันที่ข้างลายเซ็นผู้อนุมัติ</p>
              </div>
            </section>

            {/* The money as it stands, and what is still lacking — each a jump to its box. Part of the FORM, never of the paper (which is what the print and
                the PDF are made from). */}
            <QuoteSummaryBar
              fmt={fmt}
              subtotal={totals.subtotal}
              discountTotal={totals.lineDiscountTotal + totals.discountValue}
              vatEnabled={po.vatEnabled}
              vat={totals.vat}
              grandTotal={totals.grandTotal}
              problems={problems}
              onJump={jumpToProblem}
            />
          </div>
        )}

        {/* ══ RIGHT: the A4 paper + recent list (view mode uses the full width) ══
            The paper (PurchaseOrderPaper, on the shared SheetPaper) draws its own A4 sheets, scaled to fit this column, so there is no white box
            round it here. It is the print root: พิมพ์ and Ctrl+P print it and nothing else, and ดาวน์โหลด PDF makes its image PDF. */}
        <div className={isReadOnly ? "w-full max-w-[210mm]" : "min-w-0 w-full"}>
          <div className="overflow-x-auto rounded-sm pb-2">
            {/* The click-to-jump and its hover hint are edit mode only: the paper carries the data-jump parts (`jumps`) and this wrapper reads them. A PO
                that is only looked at has neither. */}
            <div id="po-paper-live" className={isReadOnly ? "" : "po-preview-live"} onClick={isReadOnly ? undefined : onSheetClick}>
              <PurchaseOrderPaper ref={paperRef} po={po} profile={profile} cancelled={isCancelled} jumps={!isReadOnly} />
            </div>
          </div>

          {/* Recent POs — click to open in place */}
          <div className="mt-6 bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
            <div className="flex items-center justify-between gap-3 mb-4">
              <h2 className="text-base font-bold text-gray-800">📋 ใบสั่งซื้อล่าสุด</h2>
              {recent.length > 0 && (
                <input
                  type="text"
                  value={recentSearch}
                  onChange={(e) => setRecentSearch(e.target.value)}
                  placeholder="🔍 ค้นหาเลขที่/ผู้ขาย..."
                  className="px-3 py-2 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-orange-500/20 focus:border-orange-300 outline-none w-64 bg-gray-50/50 transition"
                />
              )}
            </div>
            {recent.length === 0 ? (
              <div className="text-center py-8">
                <div className="text-3xl mb-2">📭</div>
                <p className="text-sm text-gray-400">ยังไม่มีใบสั่งซื้อที่บันทึกไว้</p>
              </div>
            ) : filteredRecent.length === 0 ? (
              <div className="text-center py-8">
                <div className="text-3xl mb-2">🔍</div>
                <p className="text-sm text-gray-400">ไม่พบใบสั่งซื้อที่ตรงกับคำค้นหา</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-xs uppercase tracking-wider text-gray-500 border-b-2 border-gray-100">
                      <th className="py-2.5 pr-3 text-left font-semibold">เลขที่</th>
                      <th className="py-2.5 pr-3 text-left font-semibold">ผู้ขาย</th>
                      <th className="py-2.5 pr-3 text-left font-semibold">วันที่</th>
                      <th className="py-2.5 pr-3 text-right font-semibold">ยอดรวม</th>
                      <th className="py-2.5 pr-3 text-left font-semibold">สถานะ</th>
                      <th className="py-2.5 w-10"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-50">
                    {filteredRecent.map((r) => (
                      <tr
                        key={r.id}
                        className="hover:bg-orange-50/40 cursor-pointer transition-colors"
                        onClick={() => {
                          router.replace(`/purchase-order?id=${encodeURIComponent(r.id)}`);
                          loadExisting(r.id);
                        }}
                      >
                        <td className="py-2.5 pr-3 font-mono font-semibold text-gray-800">{r.docNo || "-"}</td>
                        <td className="py-2.5 pr-3 text-gray-600">{r.supplier || "-"}</td>
                        <td className="py-2.5 pr-3 text-gray-500 text-xs">{r.docDate ? thaiDate(r.docDate) : "-"}</td>
                        <td className="py-2.5 pr-3 text-right font-medium text-gray-800">{fmt(r.total)}</td>
                        <td className="py-2.5 pr-3">
                          {r.cancelledAt ? (
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-red-50 text-red-600 border border-red-100">ยกเลิกแล้ว</span>
                          ) : r.supersededById ? (
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-600 border border-amber-100">ออกใบใหม่แทนแล้ว</span>
                          ) : (
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-600 border border-emerald-100">ใช้งานอยู่</span>
                          )}
                        </td>
                        <td className="py-2.5 text-right">
                          <button
                            id={`delete-po-${r.id}`}
                            aria-label={`ลบใบสั่งซื้อ ${r.docNo}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              setPendingDeleteId(r.id);
                            }}
                            disabled={deletingId === r.id}
                            className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 transition-colors disabled:opacity-40"
                          >
                            {deletingId === r.id ? (
                              <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-red-400 border-t-transparent" />
                            ) : (
                              <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor">
                                <path fillRule="evenodd" d="M9 2a1 1 0 00-.894.553L7.382 4H4a1 1 0 000 2v10a2 2 0 002 2h8a2 2 0 002-2V6a1 1 0 100-2h-3.382l-.724-1.447A1 1 0 0011 2H9zM7 8a1 1 0 012 0v6a1 1 0 11-2 0V8zm5-1a1 1 0 00-1 1v6a1 1 0 102 0V8a1 1 0 00-1-1z" clipRule="evenodd" />
                              </svg>
                            )}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>

      {loadingRecord && (
        <div className="fixed inset-0 z-[90] bg-white/60 flex items-center justify-center">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-orange-600"></div>
        </div>
      )}

      {/* บันทึก / พิมพ์ / ดาวน์โหลด PDF with something lacking: ask before going on. */}
      {askFor && (
        <ConfirmDialog
          title="ยังขาดข้อมูลบางอย่าง"
          message={incompleteMessage(problems, askFor)}
          confirmText={ACTION_GO_ON[askFor]}
          cancelText="กลับไปแก้"
          onConfirm={() => {
            const goOn = askFor;
            setAskFor(null);
            runAction(goOn);
          }}
          onCancel={() => {
            // กลับไปแก้: nothing saved, nothing printed — and straight to the first thing lacking.
            setAskFor(null);
            if (problems[0]) jumpToProblem(problems[0]);
          }}
        />
      )}

      {/* The supplier's name or the items are missing: nothing is done, and this says which and takes the admin to the first. No "go on anyway". */}
      {showRequired && (
        <PoRequiredDialog
          problems={blockers}
          onClose={() => setShowRequired(false)}
          onGo={(first) => {
            setShowRequired(false);
            jumpToProblem(first);
          }}
        />
      )}

      {showCancelConfirm && (
        <ConfirmDialog
          title="ยกเลิกใบสั่งซื้อ"
          message={`ต้องการยกเลิกใบสั่งซื้อ "${po.docNo}" ใช่หรือไม่? เอกสารจะยังอยู่ในระบบแต่จะไม่นับเป็นรายการที่ใช้งานอยู่`}
          confirmText="ยืนยันการยกเลิก"
          loadingText="กำลังยกเลิก..."
          onConfirm={handleCancel}
          onCancel={() => setShowCancelConfirm(false)}
          loading={cancelling}
        />
      )}

      {pendingDeleteId && (
        <ConfirmDialog
          title="ลบใบสั่งซื้อ"
          message={`ต้องการลบใบสั่งซื้อ "${recent.find((r) => r.id === pendingDeleteId)?.docNo || pendingDeleteId}" ออกจากระบบถาวรใช่หรือไม่? การกระทำนี้ไม่สามารถย้อนกลับได้`}
          confirmText="ลบถาวร"
          loadingText="กำลังลบ..."
          onConfirm={() => handleDelete(pendingDeleteId)}
          onCancel={() => setPendingDeleteId(null)}
          loading={deletingId === pendingDeleteId}
        />
      )}

      <style>{`
        /* The parts of the paper that a click jumps from (edit mode). Only under the live wrapper: a viewed PO and the PDF's own pictures never carry the hint. */
        .po-preview-live [data-jump] {
          cursor: pointer;
        }
        .po-preview-live [data-jump]:hover {
          outline: 2px dashed rgb(251 146 60 / 0.6);
          outline-offset: 2px;
        }
      `}</style>
    </div>
  );
}
