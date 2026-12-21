"use client";
import { useState, useEffect, useLayoutEffect, useMemo, useRef, useCallback } from "react";
import AdminHomeButton from "../components/AdminHomeButton";
import { useRouter } from "next/navigation";
import { useAuth } from "../context/AuthContext";
import Toast, { useToastMessage } from "../components/Toast";
import ConfirmDialog from "../components/ConfirmDialog";
import { LeaveGuardModal, useLeaveGuard } from "../components/LeaveGuard";
import SearchableDropdown from "../components/SearchableDropdown";
import { poDocNoPrefix, nextPoDocNo } from "../lib/poNumber";
import { DOCNO_START, pad2 } from "../lib/quotationNumber";
import { toLocalDateString } from "../lib/dateFormat";
import { CURRENT_TOTALS_VERSION, computeQuoteTotals } from "../lib/quotationTotals";
import { formatTaxId } from "../lib/thaiTaxId";
import type { Supplier } from "../lib/types";
import {
  FOCUS_RING,
  HINT,
  INPUT,
  LABEL,
  PICKER,
  PROBLEM_BOX,
  PROBLEM_TEXT,
  SECTION,
  SMALL_PRIMARY_BUTTON,
  SMALL_SECONDARY_BUTTON,
} from "../quotation/formStyles";
import { paperToPdf } from "../quotation/paperPdf";
import QuoteSummaryBar from "../quotation/QuoteSummaryBar";
import { COMPANY } from "../quotation/quoteCompany";
import { browserStorage, loadDraft, removeDraft, saveDraft, type QuoteDraft } from "../quotation/quoteDraft";
import SectionHeading from "../quotation/SectionHeading";
import type { SignaturePerson } from "../quotation/signatures";
import { usePrintFileTitle } from "../accounting/usePrintFileTitle";
import PurchaseOrderPaper, { type PurchaseOrderPaperHandle } from "./PurchaseOrderPaper";
import { poApproverOptions, withDefaultPoApprover, withPoApprover } from "./poApprover";
import { poBlockers, poProblems, type PoProblem } from "./poChecks";
import {
  PO_DRAFTS_STORAGE_KEY,
  isUsablePoDraftState,
  poDraftKey,
  poDraftTimeLabel,
  poFingerprint,
  poGuardData,
  type PoDraftContext,
  type PoGuardData,
} from "./poDraft";
import { isUntouchedPoItem, linkedProductIds, poProductLabel, poProductOptions, type PoProduct } from "./poProducts";
import PoRequiredDialog from "./PoRequiredDialog";
import { supplierPlan, type SupplierPlan } from "./poSupplierSync";
import type { PoItem, PoState } from "./poTypes";
import { LOGIN_PATH } from "../lib/loginPath";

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
// versioning machinery here the way the quotation builder has — but since step
// P.5 the PO being edited IS kept as a draft in the browser (see below).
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
//
// Step P.4 (2026-12-17): the list of saved POs ("ใบสั่งซื้อล่าสุด", a small table under the paper, with its search and its delete) is gone from this page: it is
// /purchase-order/saved (app/purchase-order/saved/page.tsx), reached by the "📄 ใบสั่งซื้อที่บันทึกไว้" button of the toolbar (`goToSaved`). This page no longer
// loads the list at all.
//
// Step P.5 (2026-12-17), "ใบสั่งซื้อควรใช้ง่ายเหมือนใบเสนอราคา", modelled on the quotation builder again:
//   • the form is six NUMBERED sections (SectionHeading, the quotation's form styles);
//   • below xl a tablist — แก้ไข | ดูตัวอย่าง — shows the form or the paper, one at a time (`view`, `switchView`): only CSS classes hide the other pane, the
//     paper is never display:none (it measures its own copy), and a click on the paper (`jumpTo`) brings the form back;
//   • a saved PO viewed alone sits in the CENTRE of the page;
//   • a warning before leaving with unsaved work (useLeaveGuard: the browser's close / refresh, the saved list, AdminHomeButton and "+ สร้างใบใหม่"). "Unsaved"
//     is the admin's own edits — what the page fills in itself (the number, the default approver, ?supplierId=) goes through `setPoAuto`, which carries the
//     clean snapshot along on a PO with no edits;
//   • items from the product catalog: GET /api/products, a picker under the list (the picked supplier's own products first) that fills a line's NAME only —
//     never the price: a catalog price is a SELLING price, a PO's is what we pay;
//   • the PO being edited is kept as a DRAFT in the browser (poDraft.ts, in the PO's own bucket of quotation/quoteDraft.ts), offered back — กู้คืน / ทิ้ง — when a
//     new PO (or a replacement) is opened again.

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

/** What the leave guard fingerprints for a PO — the one string `useLeaveGuard` compares, so the page's own snapshots and comparisons are built alike. */
const guardKey = (state: PoState, readOnly: boolean) => JSON.stringify(poGuardData(state, readOnly));

export default function PurchaseOrderPage() {
  const router = useRouter();
  const { isLoggedIn, isLoading, user } = useAuth();
  /** Whose drafts these are (poDraft.ts): a draft is never offered to, or overwritten by, another signed-in user. */
  const owner = user?.userId || "";
  const [po, setPo] = useState<PoState>(emptyState);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  /** The catalog (GET /api/products, once logged in) — what the picker under the items offers. */
  const [products, setProducts] = useState<PoProduct[]>([]);
  const [viewMode, setViewMode] = useState(false);
  const [loadedMeta, setLoadedMeta] = useState<{ cancelledAt: string | null; supersededById: string | null } | null>(null);
  const [supersedeOf, setSupersedeOf] = useState<string | null>(null);
  /** A PO is only LOOKED AT (a saved one: no form, no tabs, no guard, no draft) — as opposed to being edited, as a new PO or a replacement. */
  const isReadOnly = viewMode && !supersedeOf;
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

  // Below xl (1280px) the form and the paper do not fit side by side: one shows at a time, picked by the tabs in the toolbar (step P.5, as on the quotation).
  // Only CSS classes hide the other (the paper is never display:none — it measures its own hidden copy to cut its sheets), so at xl and up this changes
  // nothing. UI only, never saved.
  const [view, setView] = useState<"edit" | "preview">("edit");
  // The page's scroll position in each view, and the one to go back to: hiding the form shrinks the page, so without this "แก้ไข" would reopen at the top of
  // a long form.
  const viewScrollRef = useRef({ edit: 0, preview: 0 });
  const pendingScrollRef = useRef<number | null>(null);

  const [cancelling, setCancelling] = useState(false);
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  const { toast, show: showToast, close: closeToast } = useToastMessage(3500);
  const hydratedRef = useRef(false);

  // ── Drafts (poDraft.ts, step P.5) ─────────────────────────────────────────
  // WHICH document the open one is, for its draft: a new PO, or the replacement of a saved one.
  const [draftCtx, setDraftCtx] = useState<PoDraftContext>({ kind: "new" });
  // A draft found when the document opened, waiting for กู้คืน / ทิ้ง. Nothing is autosaved meanwhile — that would overwrite the very draft on offer.
  const [draftOffer, setDraftOffer] = useState<QuoteDraft<PoState> | null>(null);
  // The document is in place (a new one seeded, or a replacement started) and its draft looked for. Before this, an autosave pass would act on the wrong document.
  const [draftReady, setDraftReady] = useState(false);
  /** The number on the form is the one the PAGE issued (minted from the ledger), not one typed by hand — a draft remembers it, so กู้คืน mints it again. */
  const autoDocNoRef = useRef<string | null>(null);
  /** กู้คืน is waiting for a fresh number: a second press does nothing. */
  const restoringRef = useRef(false);
  /** The draft the autosave is about to write (its half second still to run) — also flushed when the page is hidden or closed, and dropped when the PO is saved
   *  or left on purpose. The timer writes only while the ref still holds ITS payload, so emptying the ref is what stops a half second that is still to run. */
  const draftPayloadRef = useRef<{ key: string; draft: QuoteDraft<PoState> } | null>(null);

  // ── The warning before leaving with unsaved work (useLeaveGuard, step P.5) ──
  // The guard's data is the PO WITHOUT its id while it is being edited, and one fixed mark while it is only looked at (poGuardData). Its snapshot is the "clean"
  // baseline: taken whenever the PO is seeded, loaded, replaced or saved (`takeSnapshot`), and carried along by `setPoAuto` when the PAGE changes a PO that has
  // no edits — so the number, the default approver and the supplier of ?supplierId= never count as an edit. A restored draft keeps the old baseline: it IS unsaved.
  const { isDirty, setSnapshot, guardedNavigate, showModal, confirmLeave, cancelLeave, setShowModal } = useLeaveGuard<PoGuardData>(poGuardData(po, isReadOnly));
  // The latest `setSnapshot` (the hook hands a new one every render), for callbacks that outlive one — the fetch answers. It is only ever called with its
  // argument, so which render's copy runs does not matter.
  const setSnapshotRef = useRef(setSnapshot);
  useEffect(() => {
    setSnapshotRef.current = setSnapshot;
  });
  /** What the hook now counts as clean (the same string it compares) — the hook keeps its snapshot to itself, and `setPoAuto` has to read it. "" = not taken yet. */
  const cleanKeyRef = useRef("");
  /** Take `state` — as it is, or is about to be, on screen — as the clean baseline. */
  const takeSnapshot = useCallback((state: PoState, readOnly: boolean) => {
    cleanKeyRef.current = guardKey(state, readOnly);
    setSnapshotRef.current(poGuardData(state, readOnly));
  }, []);
  /**
   * A change the PAGE makes, not the admin — the default approver arriving, the supplier of ?supplierId=, the number moving past a taken one. On a PO with no
   * edits it moves the clean snapshot along, so the change alone never makes it "unsaved" (nor keeps it as a draft); on one with edits the snapshot stays,
   * and the change is just one more difference. (The quotation's `setQAuto`.)
   *
   * `takeSnapshot` sets a state (the guard's baseline) from INSIDE this updater. That is fine: it is a state of this same component, so when the updater runs
   * during this component's own render it is a render-phase update of the same component and converges — it is not another component's state being set while
   * this one renders. And React may run an updater twice (StrictMode, or a render that is thrown away and redone): `cleanKeyRef` already holds the new key by
   * the second run, so `guardKey(prev, false) === cleanKeyRef.current` fails and the second run does nothing. `purchaseOrderStrictMode.test.tsx` pins it: the
   * page inside <StrictMode>, one fill and two fills in one tick, no React warning, no unsaved mark, no draft.
   */
  const setPoAuto = useCallback(
    (update: (prev: PoState) => PoState) => {
      setPo((prev) => {
        const next = update(prev);
        if (next !== prev && cleanKeyRef.current !== "" && guardKey(prev, false) === cleanKeyRef.current) takeSnapshot(next, false);
        return next;
      });
    },
    [takeSnapshot]
  );
  /** "+ สร้างใบใหม่" asked the question: when the admin answers it, a new PO is started instead of the page being left. */
  const pendingNewRef = useRef(false);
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
    // The page's own fill, not an edit (setPoAuto).
    setPoAuto((prev) => withDefaultPoApprover(prev, salespeopleRef.current, defaultApproverRef.current));
  }, [setPoAuto]);

  useEffect(() => {
    if (!isLoading && !isLoggedIn) router.replace(LOGIN_PATH);
  }, [isLoggedIn, isLoading, router]);

  // The company profile (our address and phone, for the paper), the salespeople (the approver picker), the default approver (the quotation's setting) and the
  // product catalog (the picker under the items), once logged in. A failure of any is silent: the paper keeps the fixed address and phone, the picker offers only
  // "เซ็นมือ" (a blank line to sign on), a new PO has no approver, and the product picker has no rows.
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
    // The catalog for the picker under the items (step P.5). A failure is silent: the picker has no rows, typing a line still works.
    fetch("/api/products")
      .then((r) => (r.ok ? r.json() : []))
      .then((list) => {
        if (!cancelled) setProducts(Array.isArray(list) ? list : []);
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

  // A tab was picked: put the page back where that view was left. A layout effect, so it runs before the focus effect above — a jump's own scroll to its box
  // comes after this one.
  useLayoutEffect(() => {
    const y = pendingScrollRef.current;
    pendingScrollRef.current = null;
    if (y !== null && y !== window.scrollY) window.scrollTo(0, y);
  }, [view]);

  // ── Draft autosave (step P.5) ─────────────────────────────────────────────
  // While the PO being edited has the admin's own unsaved edits it is kept, half a second after the last keystroke, as this document's draft; once it is saved
  // (or nothing differs any more) the draft is dropped. Never while a draft is on offer, and never for a PO that is only looked at.
  useEffect(() => {
    draftPayloadRef.current = null;
    if (!draftReady || isReadOnly || draftOffer || !po.id) return;
    const storage = browserStorage();
    const key = poDraftKey(draftCtx, owner);
    if (!isDirty) {
      removeDraft(storage, key, Date.now(), PO_DRAFTS_STORAGE_KEY);
      return;
    }
    const payload = {
      key,
      draft: {
        savedAt: new Date().toISOString(),
        state: po,
        // The number on it is the one the page issued — กู้คืน then mints it again instead of restoring one someone else may have taken since.
        autoDocNo: po.docNo === autoDocNoRef.current,
      },
    };
    draftPayloadRef.current = payload;
    const t = setTimeout(() => {
      // Only if this payload is still the one waiting. A save or a leave on purpose (handleSave, discardWork) and the flush below all empty the ref, and the
      // cleanup that clears this timer only runs when React commits the NEXT render — a timer that comes due before that must not bring the draft back.
      if (draftPayloadRef.current !== payload) return;
      saveDraft(storage, payload.key, payload.draft, Date.now(), PO_DRAFTS_STORAGE_KEY);
      draftPayloadRef.current = null;
    }, 500);
    return () => clearTimeout(t);
  }, [po, isDirty, isReadOnly, draftOffer, draftReady, draftCtx, owner]);

  // The last half-second of typing, when the tab is hidden or closed before the timer above fires. It empties the ref once it has written, so that timer, if it
  // comes due after all, finds nothing waiting and writes nothing a second time.
  useEffect(() => {
    const flush = () => {
      const p = draftPayloadRef.current;
      if (p) saveDraft(browserStorage(), p.key, p.draft, Date.now(), PO_DRAFTS_STORAGE_KEY);
      draftPayloadRef.current = null;
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flush();
    };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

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
    // The page's own fill, not an edit (setPoAuto).
    if (s) setPoAuto((prev) => withSupplier(prev, s));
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

  /** Open `ctx`'s draft for กู้คืน / ทิ้ง — unless it holds nothing the document on screen does not, or is not a draft this page can open (then it is simply
   *  dropped). Called when a new PO is seeded or a replacement started: those are the documents a draft belongs to. */
  function offerDraftFor(ctx: PoDraftContext, current: PoState) {
    const storage = browserStorage();
    const key = poDraftKey(ctx, owner);
    const d = loadDraft<PoState>(storage, key, Date.now(), PO_DRAFTS_STORAGE_KEY);
    setDraftCtx(ctx);
    if (d && isUsablePoDraftState(d.state) && poFingerprint(d.state) !== poFingerprint(current)) {
      setDraftOffer(d);
    } else {
      if (d) removeDraft(storage, key, Date.now(), PO_DRAFTS_STORAGE_KEY);
      setDraftOffer(null);
    }
    setDraftReady(true);
  }

  async function seedFresh() {
    const iso = toLocalDateString(new Date());
    const docNo = await mintDocNo(iso);
    // A NEW document: the current arithmetic. Not in emptyState() — a saved PO
    // is spread over that, and one saved without the key keeps its own.
    const fresh: PoState = {
      ...emptyState(),
      id: randomId(),
      docDate: iso,
      docNo,
      items: [newItem()],
      totalsVersion: CURRENT_TOTALS_VERSION,
    };
    setPo(fresh);
    // What the page itself has just put there — the number, the date — is not an edit: this is the clean baseline.
    takeSnapshot(fresh, false);
    autoDocNoRef.current = docNo;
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
    offerDraftFor({ kind: "new" }, fresh);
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
      const loaded: PoState = { ...emptyState(), ...(rec.data || {}), id: rec.id, docNo: rec.docNo || "" };
      setPo(loaded);
      // Only looked at: nothing here can be an edit, so the guard never asks (and there is no draft).
      takeSnapshot(loaded, true);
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

  // Hydrate ONCE, as soon as the admin is known to be logged in: reopen a saved PO (?id=…) or seed a fresh one. (Not before: a draft is the signed-in
  // user's, and its key names them — see `owner`.) Reads window.location.search directly (not useSearchParams) so this page never needs a Suspense
  // boundary — same trick app/quotation/page.tsx uses.
  useEffect(() => {
    if (!isLoggedIn || hydratedRef.current) return;
    hydratedRef.current = true;
    fetchSuppliers();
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
  }, [isLoggedIn]);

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

  /**
   * The picker under the list (step P.5): a catalog product as a line with its NAME filled in and the cursor in its PRICE — never the price itself: the catalog's is
   * a SELLING price, and a PO's is what we pay the supplier. When the LAST line is still untouched (a new PO starts with one blank line) that line is filled, so no
   * empty row stays above the new one; otherwise a line is appended. A line typed on in any way is never overwritten. The new line is made OUTSIDE the state
   * updater, so its id can be named in the focus request.
   */
  function addProductItem(productId: string) {
    const product = products.find((x) => x.id === productId);
    if (!product) return;
    const name = poProductLabel(product);
    const last = po.items[po.items.length - 1];
    if (last && isUntouchedPoItem(last)) {
      updateItem(last.id, { name });
      setFocusRequest({ id: `po-item-${last.id}-price`, section: `po-item-${last.id}` });
      return;
    }
    const item: PoItem = { ...newItem(), name };
    setPo((prev) => ({ ...prev, items: [...prev.items, item] }));
    setFocusRequest({ id: `po-item-${item.id}-price`, section: `po-item-${item.id}` });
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

  const isCancelled = Boolean(loadedMeta?.cancelledAt);
  const isSuperseded = Boolean(loadedMeta?.supersededById);

  /**
   * กู้คืน: the draft becomes the PO on screen — still UNSAVED (the clean snapshot stays the fresh one, so leaving still asks and the draft goes on being kept).
   * Everything it said comes back except its `id`: this PO keeps its NEW one, so a draft can never save over another document. A number the PAGE had issued is
   * minted again for the draft's date — the one it carried may have been taken since — while one typed by hand comes back as typed (a save that finds it taken
   * moves it on, as ever).
   */
  async function restoreDraft() {
    const d = draftOffer;
    if (!d || restoringRef.current) return;
    restoringRef.current = true;
    try {
      const base: PoState = { ...emptyState(), ...d.state, id: po.id };
      const docNo = d.autoDocNo ? await mintDocNo(base.docDate || toLocalDateString(new Date())) : base.docNo;
      // The draft keeps its approver as it was kept (even เซ็นมือ): the default is not filled in again over it, now or when its answer arrives.
      approverLockedRef.current = true;
      autoDocNoRef.current = d.autoDocNo ? docNo : null;
      setPo({ ...base, docNo });
      setDraftOffer(null);
      showToast("กู้คืนใบสั่งซื้อที่ยังไม่ได้บันทึกแล้ว", "success");
    } finally {
      restoringRef.current = false;
    }
  }

  /** ทิ้ง: forget the draft, keep the PO as it opened. */
  function discardDraft() {
    removeDraft(browserStorage(), poDraftKey(draftCtx, owner), Date.now(), PO_DRAFTS_STORAGE_KEY);
    setDraftOffer(null);
  }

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
    // The page moving its own number is not an edit (setPoAuto); the number it moves to is the page's own.
    setPoAuto((prev) => {
      if (prev.docNo.trim() !== taken) return prev;
      autoDocNoRef.current = next;
      return { ...prev, docNo: next };
    });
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
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        // Only "another PO has this number" is answered by moving to the next free one. The other 409s (this PO is saved already as something else,
        // or cancelled, or replaced; the PO being replaced is finalised) say nothing about the number: the server's message is shown and the page stays
        // as it is — a new number and "press save again" would be a wrong answer to them.
        if (res.status === 409 && data?.code === "docno-taken") {
          await handleDocNoConflict(data?.error);
          return false;
        }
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
      // Saved: nothing is left to lose and nothing to keep — the draft goes, and from here on the PO is only looked at, which the guard reads as clean.
      // Emptying the ref first is what stops a half second still to run (the autosave timer writes only while the ref holds its payload): the effect's
      // cleanup would clear that timer too, but only when React commits the next render, and the timer can come due before that.
      draftPayloadRef.current = null;
      removeDraft(browserStorage(), poDraftKey(draftCtx, owner), Date.now(), PO_DRAFTS_STORAGE_KEY);
      takeSnapshot(toSave, true);
      setViewMode(true);
      setLoadedMeta({ cancelledAt: null, supersededById: null });
      setSupersedeOf(null);
      freshRef.current = false; // saved: only looked at from here on, so the default approver is never given to it
      router.replace(`/purchase-order?id=${encodeURIComponent(po.id)}`);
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
    } catch {
      showToast("เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ กรุณาลองใหม่", "error");
    } finally {
      setCancelling(false);
    }
  }

  /** To the list of saved POs (/purchase-order/saved) — through the leave guard: with unsaved work in the form it asks first. */
  function goToSaved() {
    guardedNavigate("/purchase-order/saved");
  }

  /** "+ สร้างใบใหม่": starting a new PO throws the one on screen away, so with unsaved work in it the leave guard asks first (what it does with the answer is
   *  `leaveDone`); with none it just starts. */
  function requestNewPo() {
    if (isDirty) {
      pendingNewRef.current = true;
      setShowModal(true);
      return;
    }
    void seedFresh();
  }

  /** The admin's work is saved, or let go: go where they were going — a new PO ("+ สร้างใบใหม่"), or the page they asked for. */
  function leaveDone() {
    if (pendingNewRef.current) {
      pendingNewRef.current = false;
      cancelLeave(); // closes the question (there is no page to push to)
      void seedFresh();
    } else {
      confirmLeave();
    }
  }

  /** ออกโดยไม่บันทึก: left without saving, on purpose — its draft goes too. */
  function discardWork() {
    draftPayloadRef.current = null; // stops a half second still to run: the autosave timer writes only while the ref holds its payload
    removeDraft(browserStorage(), poDraftKey(draftCtx, owner), Date.now(), PO_DRAFTS_STORAGE_KEY);
    // A new PO is made a moment from now (it needs a number from the server); until then the old one is thrown away, so it is clean — the autosave must not
    // keep it again meanwhile. (Leaving the page: `confirmLeave` does this.)
    if (pendingNewRef.current) takeSnapshot(po, false);
    leaveDone();
  }

  async function startSupersede() {
    const oldId = po.id;
    const iso = toLocalDateString(new Date());
    const docNo = await mintDocNo(iso);
    // `totalsVersion` travels with `prev`: the replacement continues the PO
    // it replaces, in its arithmetic (quotationTotals.ts).
    freshRef.current = false; // the replacement keeps the old PO's approver (or the lack of one)
    const next: PoState = { ...po, id: randomId(), docNo, docDate: iso };
    setPo(next);
    // The new id, number and date are the page's own: the replacement starts clean (the admin's own edits are what the guard and the draft are about).
    takeSnapshot(next, false);
    autoDocNoRef.current = docNo;
    setSupersedeOf(oldId);
    setViewMode(false);
    setLoadedMeta(null);
    setUpdateSupplierList(true);
    offerDraftFor({ kind: "supersede", id: oldId }, next);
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
    // Below xl the form may be hidden behind the ดูตัวอย่าง tab: it is switched back to แก้ไข in the same render, so the box is there to focus.
    switchView("edit");
    setFocusRequest({ id, section });
  }

  /** Show the other view (below xl), remembering where the page was scrolled in the one being left and going back to where the other was. */
  function switchView(next: "edit" | "preview") {
    if (next === view) return;
    viewScrollRef.current[view] = window.scrollY;
    pendingScrollRef.current = viewScrollRef.current[next];
    setView(next);
  }

  /** The tabs' arrow keys: with two tabs, either arrow goes to the other; Home and End to the first and the last. */
  function onViewTabKeyDown(e: { key: string; preventDefault: () => void }) {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
    e.preventDefault();
    const next = e.key === "Home" ? "edit" : e.key === "End" ? "preview" : view === "edit" ? "preview" : "edit";
    switchView(next);
    document.getElementById(`po-tab-${next}`)?.focus();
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
      // A draft is waiting for กู้คืน / ทิ้ง: the form is locked, and nothing may be saved over it unasked.
      if (draftOffer) {
        showToast("เลือก กู้คืน หรือ ทิ้ง ใบที่ค้างอยู่ก่อน", "error");
        return;
      }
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
  // The picker under the items (step P.5): the catalog, the picked supplier's own linked products first.
  const pickedSupplier = suppliers.find((x) => x.id === po.supplierId);
  const productOptions = useMemo(() => poProductOptions(products, linkedProductIds(pickedSupplier)), [products, pickedSupplier]);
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

      {/* The toolbar. Below sm (a phone) this whole bar would take a third of a screen, so there it is `display: contents`: its own box is gone, the row is plain
          page content that scrolls away, and only the แก้ไข | ดูตัวอย่าง strip stays pinned (`max-sm:sticky`, against the page container this bar sits in). From sm up
          nothing differs: the bar is sticky, the tabs inside it. (The quotation's toolbar, the same way.) */}
      <div className="bg-white border-b border-gray-100 sticky top-0 z-30 max-sm:contents">
        <div className="max-w-[1560px] mx-auto px-4 sm:px-6 py-4 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 max-sm:bg-white max-sm:border-b max-sm:border-gray-100">
          <div>
            <AdminHomeButton className="mb-2" guard={guardedNavigate} />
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
            {/* The saved POs have a page of their own (step P.4). */}
            <button
              onClick={goToSaved}
              className="px-4 py-2 bg-white border border-gray-200 text-gray-700 font-semibold rounded-xl hover:bg-gray-50 text-sm shadow-sm"
            >
              📄 ใบสั่งซื้อที่บันทึกไว้
            </button>
            <button
              onClick={requestNewPo}
              className="px-4 py-2 bg-white border border-gray-200 text-gray-700 font-semibold rounded-xl hover:bg-gray-50 text-sm shadow-sm"
            >
              + สร้างใบใหม่
            </button>
            {!isReadOnly && (
              <button
                onClick={() => requestAction("save")}
                disabled={saving || !!draftOffer}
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
              disabled={generating || printing || saving || (!isReadOnly && !!draftOffer)}
              title="บันทึกใบนี้ก่อน (ถ้ายังไม่ได้บันทึก) แล้วเปิดหน้าต่างพิมพ์ — เลือก «บันทึกเป็น PDF» ได้ ตัวหนังสือคมชัด คัดลอกได้"
              className="px-4 py-2 bg-white border border-orange-500 text-orange-600 hover:bg-orange-50 font-semibold rounded-xl text-sm shadow-sm disabled:opacity-50"
            >
              {printing ? "กำลังเตรียมพิมพ์..." : "🖨️ พิมพ์"}
            </button>
            <button
              onClick={() => requestAction("pdf")}
              disabled={generating || printing || saving || (!isReadOnly && !!draftOffer)}
              className="px-4 py-2 bg-orange-500 hover:bg-orange-600 text-white font-semibold rounded-xl text-sm shadow-sm disabled:opacity-50"
            >
              {generating ? "กำลังสร้าง..." : "⬇️ ดาวน์โหลด PDF"}
            </button>
          </div>
        </div>
        {/* Below xl: the form or the paper, one at a time. In the toolbar so the tabs stay in view while either is scrolled. At xl and up both sit side by side
            and there is nothing to pick; a PO that is only looked at has no form, so no tabs. */}
        {!isReadOnly && (
          <div className="xl:hidden border-t border-gray-100 max-sm:sticky max-sm:top-0 max-sm:z-20 max-sm:bg-white/95 max-sm:backdrop-blur max-sm:border-b max-sm:border-gray-200 max-sm:shadow-sm">
            <div className="max-w-[1560px] mx-auto px-4 sm:px-6 py-2">
              <div role="tablist" aria-label="มุมมอง" className="flex w-full gap-1 rounded-xl bg-gray-100 p-1 sm:inline-flex sm:w-auto">
                {([
                  { key: "edit", label: "แก้ไข", pane: "po-edit-pane" },
                  { key: "preview", label: "ดูตัวอย่าง", pane: "po-preview-pane" },
                ] as const).map((t) => (
                  <button
                    key={t.key}
                    id={`po-tab-${t.key}`}
                    type="button"
                    role="tab"
                    aria-selected={view === t.key}
                    aria-controls={t.pane}
                    tabIndex={view === t.key ? 0 : -1}
                    onClick={() => switchView(t.key)}
                    onKeyDown={onViewTabKeyDown}
                    className={`flex-1 sm:flex-none px-5 py-1.5 rounded-lg text-sm font-semibold transition ${FOCUS_RING} ${
                      view === t.key ? "bg-white text-orange-600 shadow-sm" : "text-gray-600 hover:text-gray-900"
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {(isCancelled || isSuperseded) && (
        <div className={`max-w-[1560px] mx-auto px-4 sm:px-6 pt-4`}>
          <div className={`rounded-xl border px-4 py-3 text-sm font-semibold ${isCancelled ? "bg-red-50 border-red-200 text-red-700" : "bg-amber-50 border-amber-200 text-amber-700"}`}>
            {isCancelled ? "⚠️ ใบสั่งซื้อนี้ถูกยกเลิกแล้ว" : "ℹ️ ใบสั่งซื้อนี้ถูกออกใบใหม่แทนไปแล้ว"}
          </div>
        </div>
      )}

      {/* A saved PO that is only looked at is ONE column, centred (`items-center`); no `items-start` there, which pushed the paper to the left. While editing it
          is the form and the paper side by side (stacked below xl, one at a time — the tabs above). */}
      <div
        data-testid="po-layout"
        className={`max-w-[1560px] mx-auto px-4 sm:px-6 py-6 gap-6 ${
          isReadOnly ? "flex flex-col items-center" : "grid grid-cols-1 xl:grid-cols-[380px_1fr] 2xl:grid-cols-[400px_1fr] items-start"
        }`}
      >
        {/* ══ LEFT: form ══ */}
        {!isReadOnly && (
          <div id="po-edit-pane" className={`space-y-4 min-w-0 ${view === "preview" ? "max-xl:hidden" : ""}`}>
            {/* An unsaved PO left from before (poDraft.ts, kept by the autosave): back, or away. */}
            {draftOffer && (
              <div role="status" className="rounded-2xl border border-orange-200 bg-orange-50 p-4" data-testid="po-draft-offer">
                <p className="text-sm font-semibold text-orange-900">
                  พบใบสั่งซื้อที่ยังไม่ได้บันทึก (บันทึกร่างไว้เมื่อ {poDraftTimeLabel(draftOffer.savedAt)})
                </p>
                <p className="mt-0.5 text-xs text-orange-800">
                  เลขที่ {draftOffer.state.docNo || "-"}
                  {draftOffer.state.supplierCompany ? ` · ${draftOffer.state.supplierCompany}` : ""}
                </p>
                <div className="mt-3 flex gap-2">
                  <button type="button" onClick={restoreDraft} className={SMALL_PRIMARY_BUTTON}>
                    กู้คืน
                  </button>
                  <button type="button" onClick={discardDraft} className={SMALL_SECONDARY_BUTTON}>
                    ทิ้ง
                  </button>
                </div>
              </div>
            )}

            {/* Locked until the draft on offer is answered: typing now would be work the autosave cannot keep (it would overwrite that very draft), and
                a save would drop it unasked. */}
            <fieldset disabled={!!draftOffer} className="space-y-4 min-w-0 disabled:opacity-60">
            <section id="po-section-document" className={SECTION}>
              <SectionHeading n={1}>ข้อมูลเอกสาร</SectionHeading>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={LABEL}>เลขที่ใบสั่งซื้อ</label>
                  <input
                    id="po-doc-no"
                    aria-label="เลขที่ใบสั่งซื้อ"
                    className={`${INPUT} ${docNoMarked ? PROBLEM_BOX : ""}`}
                    value={po.docNo}
                    onChange={(e) => set("docNo", e.target.value)}
                  />
                  {docNoMarked && redLine("document")}
                </div>
                <div>
                  <label className={LABEL}>วันที่ออกเอกสาร</label>
                  <input id="po-doc-date" type="date" className={`${INPUT} ${docDateMarked ? PROBLEM_BOX : ""}`} value={po.docDate} onChange={(e) => set("docDate", e.target.value)} />
                  {docDateMarked && redLine("document")}
                </div>
                <div>
                  <label className={LABEL}>วันที่ต้องการรับสินค้า</label>
                  <input id="po-delivery-date" type="date" className={`${INPUT} ${redBox("deliveryDate")}`} value={po.deliveryDate} onChange={(e) => set("deliveryDate", e.target.value)} />
                  {redLine("deliveryDate")}
                </div>
                <div>
                  <label className={LABEL}>ผู้จัดทำ/ผู้สั่งซื้อ</label>
                  <input id="po-issued-by" className={`${INPUT} ${redBox("issuedBy")}`} value={po.issuedBy} onChange={(e) => set("issuedBy", e.target.value)} placeholder="ชื่อผู้สั่งซื้อ" />
                  {redLine("issuedBy")}
                </div>
                {/* Our tax id is ONE fixed number on every purchase order (COMPANY.taxId, as on the quotation): shown, never typed. The PO's own
                    `companyTaxId` key stays in the data (old POs have it, and what is saved and sent is unchanged) but the paper no longer reads it. */}
                <div className="col-span-2">
                  <p className={LABEL}>เลขผู้เสียภาษี (บริษัทเรา)</p>
                  <p className="text-sm text-gray-900 tabular-nums" data-testid="po-company-tax-id">{OUR_TAX_ID}</p>
                  <p className="mt-0.5 text-xs text-gray-500">เลขนี้ใช้กับใบสั่งซื้อทุกใบ</p>
                </div>
              </div>
            </section>

            <section id="po-section-supplier" className={SECTION}>
              <SectionHeading n={2}>ผู้จำหน่าย</SectionHeading>
              <div>
                <label className={LABEL}>เลือกจากรายชื่อซัพพลายเออร์ (ไม่บังคับ)</label>
                <SearchableDropdown
                  buttonClassName={PICKER}
                  options={supplierOptions}
                  value={po.supplierId || ""}
                  onChange={pickSupplier}
                  placeholder="ค้นหาซัพพลายเออร์..."
                />
              </div>
              <div>
                <label className={LABEL}>ชื่อบริษัท</label>
                <input
                  id="po-supplier-company"
                  aria-label="ชื่อบริษัทซัพพลายเออร์"
                  className={`${INPUT} ${redBox("supplier")}`}
                  value={po.supplierCompany}
                  onChange={(e) => set("supplierCompany", e.target.value)}
                />
                {redLine("supplier")}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={LABEL}>ผู้ติดต่อ</label>
                  <input id="po-supplier-contact" className={`${INPUT} ${redBox("supplierContact")}`} value={po.supplierContact} onChange={(e) => set("supplierContact", e.target.value)} />
                  {redLine("supplierContact")}
                </div>
                <div>
                  <label className={LABEL}>เบอร์โทร</label>
                  <input id="po-supplier-phone" className={`${INPUT} ${redBox("supplierPhone")}`} value={po.supplierPhone} onChange={(e) => set("supplierPhone", e.target.value)} />
                  {redLine("supplierPhone")}
                </div>
              </div>
              <div>
                <label className={LABEL}>อีเมลผู้ติดต่อ (ไม่บังคับ)</label>
                <input
                  id="po-supplier-email"
                  type="text"
                  inputMode="email"
                  aria-label="อีเมลผู้ติดต่อ"
                  className={INPUT}
                  value={po.supplierEmail ?? ""}
                  onChange={(e) => setSupplierEmail(e.target.value)}
                  placeholder="name@company.com"
                />
              </div>
              <div>
                <label className={LABEL}>ที่อยู่</label>
                <textarea id="po-supplier-address" className={`${INPUT} ${redBox("supplierAddress")}`} rows={2} value={po.supplierAddress} onChange={(e) => set("supplierAddress", e.target.value)} />
                {redLine("supplierAddress")}
              </div>
              <div>
                <label className={LABEL}>เลขประจำตัวผู้เสียภาษี</label>
                <input id="po-supplier-tax-id" className={`${INPUT} ${redBox("supplierTaxId")}`} value={po.supplierTaxId} onChange={(e) => set("supplierTaxId", e.target.value)} placeholder="0-0000-00000-00-0" />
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

            <section id="po-section-items" className={SECTION}>
              <SectionHeading
                n={3}
                actions={
                  <button
                    id="po-add-item"
                    type="button"
                    onClick={addItem}
                    className={`px-3 py-1.5 bg-orange-50 text-orange-700 font-semibold rounded-lg text-sm hover:bg-orange-100 ${FOCUS_RING} ${markText.has("items") ? `border ${PROBLEM_BOX}` : ""}`}
                  >
                    + เพิ่มรายการ
                  </button>
                }
              >
                รายการสินค้า
              </SectionHeading>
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
                            className={`${INPUT} ${redBox(`name:${it.id}`)}`}
                            placeholder="ชื่อรายการ"
                            value={it.name}
                            onChange={(e) => updateItem(it.id, { name: e.target.value })}
                          />
                          {redLine(`name:${it.id}`)}
                        </div>
                        <textarea
                          className={INPUT}
                          placeholder="รายละเอียดเพิ่มเติม (ไม่บังคับ)"
                          rows={2}
                          value={it.description}
                          onChange={(e) => updateItem(it.id, { description: e.target.value })}
                        />
                        <div className="grid grid-cols-3 gap-2">
                          <div>
                            <label className={LABEL}>จำนวน</label>
                            <NumberInput
                              id={`po-item-${it.id}-qty`}
                              ariaLabel={`จำนวน ${idx + 1}`}
                              className={`${INPUT} ${redBox(`qty:${it.id}`)}`}
                              value={it.qty}
                              onChange={(v) => updateItem(it.id, { qty: v })}
                            />
                            {redLine(`qty:${it.id}`)}
                          </div>
                          <div>
                            <label className={LABEL}>หน่วย</label>
                            <input className={INPUT} value={it.unit} onChange={(e) => updateItem(it.id, { unit: e.target.value })} />
                          </div>
                          <div>
                            <label className={LABEL}>ราคา/หน่วย</label>
                            <NumberInput
                              id={`po-item-${it.id}-price`}
                              ariaLabel={`ราคาต่อหน่วย ${idx + 1}`}
                              className={`${INPUT} ${redBox(`price:${it.id}`)}`}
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
              {/* From the catalog (step P.5): fills the NAME only — the PO's price is what THIS supplier charges, never the selling price. The picked
                  supplier's linked products come first. A picked product fills the last line when that is still untouched, else adds one. */}
              <SearchableDropdown
                id="po-add-product"
                className="w-full"
                buttonClassName={PICKER}
                placeholder="เลือกจากสินค้าในระบบ..."
                value=""
                onChange={addProductItem}
                options={productOptions}
              />
            </section>

            <section id="po-section-totals" className={SECTION}>
              <SectionHeading n={4}>ส่วนลด / ภาษี</SectionHeading>
              <div className="grid grid-cols-2 gap-3 items-end">
                <div>
                  <label className={LABEL}>ส่วนลดท้ายใบ</label>
                  <NumberInput id="po-discount" className={INPUT} value={po.discount} onChange={(v) => set("discount", v)} />
                </div>
                <SearchableDropdown
                  searchable={false}
                  className="w-full"
                  buttonClassName={PICKER}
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

            <section id="po-section-terms" className={SECTION}>
              <SectionHeading n={5}>เงื่อนไข / หมายเหตุ</SectionHeading>
              <div>
                <label className={LABEL}>เงื่อนไขการชำระเงิน</label>
                <input id="po-payment-terms" className={`${INPUT} ${redBox("paymentTerms")}`} value={po.paymentTerms} onChange={(e) => set("paymentTerms", e.target.value)} />
                {redLine("paymentTerms")}
              </div>
              <div>
                <label className={LABEL}>เงื่อนไขการส่งมอบ</label>
                <input id="po-delivery-terms" className={`${INPUT} ${redBox("deliveryTerms")}`} value={po.deliveryTerms} onChange={(e) => set("deliveryTerms", e.target.value)} />
                {redLine("deliveryTerms")}
              </div>
              <div>
                <label className={LABEL}>หมายเหตุเพิ่มเติม</label>
                <textarea id="po-note" className={INPUT} rows={2} value={po.note} onChange={(e) => set("note", e.target.value)} />
              </div>
            </section>

            {/* ผู้อนุมัติ — a section of its own: it is a signature on the paper, not a term of the order. The same picker as the quotation's
                (SearchableDropdown, never a native <select>). A NEW PO starts with nobody: a blank line to sign by hand. */}
            <section id="po-section-approver" className={SECTION}>
              <SectionHeading n={6}>ผู้อนุมัติ</SectionHeading>
              <div>
                <label htmlFor="po-approver" className={LABEL}>เลือกจากรายชื่อพนักงานขาย</label>
                <SearchableDropdown
                  id="po-approver"
                  className="w-full"
                  buttonClassName={PICKER}
                  placeholder="ไม่ใส่ลายเซ็น (เซ็นมือ)"
                  value={po.approverId || ""}
                  options={approverOptions}
                  onChange={pickApprover}
                />
                <p className={`mt-1 ${HINT}`}>
                  ลายเซ็นจะพิมพ์บนใบสั่งซื้อเหนือเส้นผู้อนุมัติ — เลือก &quot;ไม่ใส่ลายเซ็น&quot; เพื่อเซ็นด้วยมือ
                </p>
              </div>
              {/* วันที่อนุมัติ — printed on the date line beside the approver's signature. Optional: empty for a new PO, only warned about. */}
              <div>
                <label htmlFor="po-approved-date" className={LABEL}>วันที่อนุมัติ</label>
                <input
                  id="po-approved-date"
                  type="date"
                  aria-label="วันที่อนุมัติ"
                  className={`${INPUT} ${redBox("approvedDate")}`}
                  value={po.approvedDate ?? ""}
                  onChange={(e) => setApprovedDate(e.target.value)}
                />
                {redLine("approvedDate")}
                <p className={`mt-1 ${HINT}`}>พิมพ์บนเส้นวันที่ข้างลายเซ็นผู้อนุมัติ</p>
              </div>
            </section>
            </fieldset>

            {/* The money as it stands, and what is still lacking — each a jump to its box. Part of the FORM, never of the paper (which is what the print and
                the PDF are made from). */}
            <QuoteSummaryBar
              fmt={fmt}
              subtotal={totals.subtotal}
              discountTotal={totals.lineDiscountTotal + totals.discountValue}
              vatEnabled={po.vatEnabled}
              vat={totals.vat}
              grandTotal={totals.grandTotal}
              problems={draftOffer ? [] : problems}
              onJump={jumpToProblem}
            />
          </div>
        )}

        {/* ══ RIGHT: the A4 paper (view mode uses the full width) ══
            The paper (PurchaseOrderPaper, on the shared SheetPaper) draws its own A4 sheets, scaled to fit this column, so there is no white box
            round it here. It is the print root: พิมพ์ and Ctrl+P print it and nothing else, and ดาวน์โหลด PDF makes its image PDF. The list of saved POs
            used to sit under it; since step P.4 it is /purchase-order/saved (the 📄 button in the toolbar). */}
        {/* Below xl, in the แก้ไข view, the paper is moved off-screen and made invisible — NEVER display:none: it measures its own copy (its width, its
            rows' heights) to cut its sheets, and a box that is not laid out measures 0. Invisible also takes it out of the tab order and the reading. */}
        <div
          id="po-preview-pane"
          className={
            isReadOnly
              ? "w-full max-w-[210mm]"
              : `min-w-0 w-full ${view === "edit" ? "max-xl:fixed max-xl:-left-[10000px] max-xl:top-0 max-xl:w-[900px] max-xl:invisible" : ""}`
          }
        >
          <div className="overflow-x-auto rounded-sm pb-2">
            {/* The click-to-jump and its hover hint are edit mode only: the paper carries the data-jump parts (`jumps`) and this wrapper reads them. A PO
                that is only looked at has neither. */}
            <div id="po-paper-live" className={isReadOnly ? "" : "po-preview-live"} onClick={isReadOnly ? undefined : onSheetClick}>
              <PurchaseOrderPaper ref={paperRef} po={po} profile={profile} cancelled={isCancelled} jumps={!isReadOnly} />
            </div>
          </div>
        </div>
      </div>

      {loadingRecord && (
        <div className="fixed inset-0 z-[90] bg-white/60 flex items-center justify-center">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-orange-600"></div>
        </div>
      )}

      {/* Leaving the page (or starting another PO) with changes not saved: ask first. Editing only — a PO that is only looked at has nothing to lose. */}
      <LeaveGuardModal
        show={showModal}
        documentLabel="ใบสั่งซื้อ"
        saving={saving}
        saveDisabled={blockers.length > 0}
        onSave={async () => {
          if (!(await handleSave())) return;
          leaveDone();
          // confirmLeave takes its snapshot from the render it was made in — before the save finished — so the saved (now read-only) PO is marked clean again.
          takeSnapshot(po, true);
        }}
        onDiscard={discardWork}
        onCancel={() => {
          pendingNewRef.current = false;
          cancelLeave();
        }}
      />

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

      <style>{`
        /* The parts of the paper that a click jumps from (edit mode). Only under the live wrapper: a viewed PO and the PDF's own pictures never carry the hint. */
        .po-preview-live [data-jump] {
          cursor: pointer;
        }
        .po-preview-live [data-jump]:hover {
          outline: 2px dashed rgb(251 146 60 / 0.6);
          outline-offset: 2px;
        }
        @media print {
          /* A printed page is narrower than xl, so the max-xl: classes apply in print too: in the แก้ไข view the pane is fixed and 10000px off-screen,
             and the paper's print root is absolute (placed against the nearest positioned ancestor — this pane), so it would print blank. */
          #po-preview-pane {
            position: static !important; left: auto !important; top: auto !important;
            width: auto !important; max-height: none !important; overflow: visible !important;
          }
        }
      `}</style>
    </div>
  );
}
