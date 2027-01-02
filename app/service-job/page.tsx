"use client";
import { useState, useEffect, useLayoutEffect, useMemo, useCallback, useRef } from "react";
import AdminHomeButton from "../components/AdminHomeButton";
import { useRouter } from "next/navigation";
import { useAuth } from "../context/AuthContext";
import Toast, { useToastMessage } from "../components/Toast";
import ConfirmDialog from "../components/ConfirmDialog";
import SearchableDropdown from "../components/SearchableDropdown";
import DatePicker from "../components/DatePicker";
import { useLeaveGuard, LeaveGuardModal } from "../components/LeaveGuard";
import MissingListBar from "../components/MissingListBar";
import RequiredDialog from "../components/RequiredDialog";
import { DATE_INPUT, FOCUS_RING, HINT, INPUT, LABEL, PICKER, PROBLEM_BOX, PROBLEM_TEXT, SECTION } from "../quotation/formStyles";
import SectionHeading from "../quotation/SectionHeading";
import { paperToPdf } from "../quotation/paperPdf";
import { usePrintFileTitle } from "../accounting/usePrintFileTitle";
import JobSheetPaper, { type JobSheetPaperHandle } from "./JobSheetPaper";
import NewMachineForm, { NEW_MACHINE_LABEL, type RegisteredMachine, type SerialMatch } from "./NewMachineForm";
import { jobBlockers, jobProblems, type JobProblem } from "./jobChecks";
import { toLocalDateString, isValidDateString } from "../lib/dateFormat";
import { displayText } from "../lib/stripHtml";
import { WORK_NOTE_MAX_CHARS, workNoteProblem } from "../lib/serviceJobNote";
import type { ServiceJob, ServiceJobStatus } from "../lib/types";
import { LOGIN_PATH } from "../lib/loginPath";

// ── ใบ Job — สร้าง/แก้ไขใบบันทึกงานบริการ (the printed job sheet) ─────────────
//
// WHAT THIS PAGE IS FOR. It produces ONE piece of paper. The office fills the
// left-hand form from data the system already holds, prints the A4 sheet on the
// right (or downloads it as a PDF). The technician carries that paper to the
// site, writes what he did on it BY HAND, and the customer signs it with a pen.
// The signed paper comes back and is filed in a folder — nothing is scanned,
// uploaded or signed on a screen.
//
// The sheet itself is `JobSheetPaper` (the shared SheetPaper, drawn like the
// quotation — the owner, 2026-12-17); WHAT it prints is `jobSheetParts`. This
// page only feeds it the form's data and puts it on paper.
//
// Three rules the layout exists to serve, and which are easy to "tidy away":
//
//  1. THE SERIAL NUMBER IS NEVER TYPED ONTO THE SHEET. It is read off the
//     machine row the admin picked (`customer_equipments.serialNumber`). The one
//     place it is typed is "+ เครื่องใหม่" (NewMachineForm), which REGISTERS a
//     machine we did not sell — after checking the serial is not registered
//     already — and then picks that row. The serial is what binds a service history
//     to one physical unit; a typo binds that history to the wrong machine and
//     nobody ever finds out. The chosen customer's machines are listed first
//     and any other owner is named: one sheet is one visit to one site.
//
//  2. THE "งานที่ทำ" COLUMN IS EMPTY unless the office typed something for
//     that machine before issuing (v73, the box on its card), and the
//     description area below it is DELIBERATELY RULED (real bordered lines —
//     the owner prints with "Background graphics" off). The owner asked for room to write, not
//     a checklist to tick ("แค่เว้นช่องไว้ให้ช่างไปเขียนเองหน้างาน"). Blank white
//     space makes handwriting drift and scans back badly; the lines are the
//     difference between a form and a sheet of paper. How many lines
//     (`descriptionLines`) is the paper's business, in jobSheetParts.ts.
//
//  3. ISSUING WRITES NO SERVICE HISTORY. Saving here only produces the paper.
//     The visit is recorded when the signed paper comes back and someone presses
//     ปิดงาน on /service-job/saved (see serviceJobStore.completeJob).
//
// The job NUMBER is minted server-side, inside the transaction that writes the
// row (INSERT into the shared `used_docnos` ledger, `ER_DUP_ENTRY` → next free
// number). This page therefore never invents one, and the sheet shows a
// placeholder until the first save comes back — a number two browsers could
// both choose is not a document number. For the same reason BOTH buttons that
// put the sheet on paper (พิมพ์ and ดาวน์โหลด PDF) save first.
//
// Step S.1 (2026-12-17), "ใบงานบริการให้ใช้งานง่ายเหมือนใบเสนอราคา" — the
// purchase order page's wiring (steps P.1–P.2), none of the rules above moved:
//   • a click on a part of the paper jumps to the box that makes it (`jumpTo`,
//     `onSheetClick`; `jobSheetJump` gives the paper its `data-jump`s);
//   • a bar under the form lists what is missing (`jobProblems`), each a jump,
//     and the boxes that still lack something are drawn red once the admin was
//     sent to one;
//   • FOUR things hold a save, a print and a PDF back (`jobBlockers`: no
//     company, no contact, no valid date, no machine) — a pop-up says which
//     (`RequiredDialog`; it was a toast) and nothing is saved;
//   • the two warnings (a machine with no serial number in the register, the
//     MAIN contact with no phone) only ASK first, "ยังขาดข้อมูลบางอย่าง", and
//     only when the press WILL SAVE: the save button always, print and PDF when
//     the sheet is new or changed (`requestAction`). A locked sheet (closed or
//     cancelled) never asks and never blocks.
//
// Step S.2 (2026-12-18), the other half of the same request — the FORM like the quotation's (the purchase order's step P.5, none of the rules above moved):
//   • the form is three NUMBERED sections (SectionHeading, the quotation's shared form styles on every box);
//   • below xl a tablist — แก้ไข | ดูตัวอย่าง — shows the form or the paper, one at a time (`view`, `switchView`): only CSS classes hide the other pane, the
//     paper is never display:none (it measures its own copy), and a jump (`jumpTo`) brings the form back. A locked sheet has the tabs too — its form
//     (read-only) still sits beside its paper — and the paper's column keeps its sticky scroll at xl and up.

// Our ADDRESS and PHONE as the sheet prints them are the admin-editable ones
// from the company profile in /settings (GET /api/settings/company-profile);
// these are the fallback for the seconds before that fetch lands or if it
// fails — a job sheet must print with an address either way. (Our NAME, tax id
// and logo are fixed, and live with the paper: jobSheetParts / quoteCompany.)
const COMPANY = {
  address:
    "93 ซอยงามวงศ์วาน 6 แยก 19 ถนนงามวงศ์วาน ตำบลบางเขน อำเภอเมืองนนทบุรี จ.นนทบุรี 11000",
  phone: "062-012-9895",
};

/** The name the sheet goes by as a file — `ServiceJob-<number>`, made safe for a
 *  file system. The PDF is saved as `<it>.pdf`, and the print dialog's "Save as
 *  PDF" suggests the same name (usePrintFileTitle below). */
function jobFileBase(docNo: string): string {
  return `ServiceJob-${(docNo || "document").replace(/[^\w.-]/g, "_")}`;
}

/** Two animation frames: a state change made just before has been committed
 *  AND painted by the time this resolves. */
function nextPaint(): Promise<void> {
  return new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
  );
}

/** The counter under a "งานที่ทำ" box shows from this length on. */
const WORK_NOTE_COUNT_FROM = WORK_NOTE_MAX_CHARS - 50;

/** What the admin pressed: the save, the print dialog or the image PDF. Each asks first when the press will save and something is missing (`requestAction`). */
type JobAction = "save" | "print" | "pdf";
/** What the question says it is about to do ("จะ…ต่อเลยก็ได้"). */
const ACTION_WORD: Record<JobAction, string> = { save: "บันทึก", print: "พิมพ์", pdf: "ดาวน์โหลด" };
/** The "go on" button of the question. */
const ACTION_GO_ON: Record<JobAction, string> = { save: "บันทึกต่อ", print: "พิมพ์ต่อ", pdf: "ดาวน์โหลดต่อ" };

/** How many problems the "ยังขาดข้อมูลบางอย่าง" question spells out — it has no scroll, and a sheet of many machines with no serial would run off the screen. */
const MAX_PROBLEMS_IN_DIALOG = 8;

/** The question's text: what is lacking (the first few), then the choice — the purchase order's `incompleteMessage`, for a job sheet. */
function incompleteMessage(problems: JobProblem[], action: JobAction): string {
  const lines = problems.slice(0, MAX_PROBLEMS_IN_DIALOG).map((p) => `• ${p.text}`);
  const more = problems.length - lines.length;
  if (more > 0) lines.push(`…และอีก ${more} อย่าง`);
  return `ใบงานนี้ยังขาด ${problems.length} อย่าง\n${lines.join("\n")}\n\nจะ${ACTION_WORD[action]}ต่อเลยก็ได้ หรือกลับไปแก้ก่อน`;
}

/** What a box says under itself when it is marked red: the problem as it is — except a machine's, without "เครื่องที่ N:" (the card it is in already says which). */
function shortProblemText(p: JobProblem): string {
  return p.key.startsWith("serial:") ? p.text.replace(/^เครื่องที่ \d+: /, "") : p.text;
}

/** The BOX a problem is about, from its key (its target only names the section): the company, the contact (a missing phone is fixed on the customer page, so
 *  the contact's box is where to look), the date, the add-machine box and a machine's card. */
function boxOfProblem(p: JobProblem): string | undefined {
  switch (p.key) {
    case "company": return "job-company";
    case "contact":
    case "contactPhone": return "job-contact";
    case "jobDate": return "job-date";
    case "machines": return "job-add-machine";
  }
  return p.key.startsWith("serial:") ? `job-machine-${p.key.slice("serial:".length)}` : undefined;
}

interface CompanyRow {
  id: string;
  name: string;
}

interface CustomerRow {
  id: string;
  companyId: string;
  name: string;
  phone?: string;
  companyName?: string;
}

interface EquipmentRow {
  id: string;
  customerId: string;
  serialNumber?: string | null;
  productName?: string | null;
}

/** One machine line on the sheet. `serialNumber` is carried for PRINTING only
 * and always comes from the picked equipment row — it is never editable. */
interface PickedEquipment {
  equipmentId: string;
  productName: string;
  serialNumber: string;
  /** "งานที่ทำ" typed for this machine; "" = written by hand on the paper. */
  workNote: string;
}

const STATUS_LABELS: Record<ServiceJobStatus, string> = {
  issued: "ออกใบแล้ว (ยังไม่ปิดงาน)",
  completed: "ปิดงานแล้ว",
  cancelled: "ยกเลิกแล้ว",
};

export default function ServiceJobPage() {
  const router = useRouter();
  const { isLoggedIn, isLoading } = useAuth();

  // ── The document ──────────────────────────────────────────────────────────
  const [jobId, setJobId] = useState("");
  /** The number the SERVER minted for this sheet. Empty until a save comes
   *  back. Nothing on this page ever writes anything else into it — see the
   *  JOB NO. block in the form. */
  const [jobNo, setJobNo] = useState("");
  /** What the ledger says the next free number for `jobDate` is — a PREVIEW,
   *  shown so the admin knows what he is about to print. It reserves nothing
   *  and is never sent back to the server, never printed, and never allowed
   *  to stand in for `jobNo` on the sheet. */
  const [nextJobNoPreview, setNextJobNoPreview] = useState("");
  const [status, setStatus] = useState<ServiceJobStatus>("issued");
  const [companyId, setCompanyId] = useState("");
  const [customerId, setCustomerId] = useState("");
  const [jobDate, setJobDate] = useState("");
  const [technicianName, setTechnicianName] = useState("");
  const [scheduleId, setScheduleId] = useState<string | null>(null);
  /** The linked appointment was deleted after this sheet was issued. A NORMAL
   * state (the link is a plain id with no FK, on purpose) — the sheet still
   * opens, prints and closes; the screen just says so instead of breaking. */
  const [scheduleGone, setScheduleGone] = useState(false);
  const [picked, setPicked] = useState<PickedEquipment[]>([]);
  /** The people printed under the main contact ("ผู้ติดต่อเพิ่มเติม"): customer ids in printed order, never the main contact itself. Part of the document — saved with the sheet
   *  (since v71), reopened with it, and in the leave guard's fingerprint — and picked from the main contact's company (the pickers offer nobody else; the server only checks that
   *  they exist). Names and phones are read live from the customer list, as the main contact's are. */
  const [additionalContacts, setAdditionalContacts] = useState<string[]>([]);

  // ── "+ เครื่องใหม่" ─────────────────────────────────────────────────────────
  /** The open form: the contact it was opened for, the name to start with, and a key so reopening starts afresh. */
  const [newMachine, setNewMachine] = useState<{ customerId: string; name: string; key: number } | null>(null);
  /** Machines registered here with "ไม่มี / อ่านหมายเลขไม่ได้" ticked: not warned about for the rest of this visit. */
  const [noSerialIds, setNoSerialIds] = useState<Set<string>>(new Set());

  // ── Lookups ───────────────────────────────────────────────────────────────
  const [companies, setCompanies] = useState<CompanyRow[]>([]);
  const [customers, setCustomers] = useState<CustomerRow[]>([]);
  const [equipments, setEquipments] = useState<EquipmentRow[]>([]);
  const [equipmentsLoading, setEquipmentsLoading] = useState(false);
  const [profile, setProfile] = useState({
    address: COMPANY.address,
    phone: COMPANY.phone,
  });

  // ── UI ────────────────────────────────────────────────────────────────────
  const [hydrating, setHydrating] = useState(false);
  const [saving, setSaving] = useState(false);
  /** The PDF is being made (ดาวน์โหลด PDF), from the save to the file. */
  const [generating, setGenerating] = useState(false);
  /** The sheet is being got ready for the print dialog (พิมพ์), from the save to the dialog opening. */
  const [printing, setPrinting] = useState(false);
  /** The paper's handle: `prepareForPrint` — the font in, the sheets measured and dealt — before a print or a PDF. */
  const paperRef = useRef<JobSheetPaperHandle>(null);

  // ── Jumps, red marks and the two gates (step S.1) ─────────────────────────
  /** A jump asked for a box: the box's id, and the section that holds it (scrolled to when the box is not on the page). A FRESH object every time, so the same
   *  jump twice in a row still runs the focus effect. */
  const [focusRequest, setFocusRequest] = useState<{ id: string; section: string } | null>(null);
  /** Which sheet's boxes are drawn red — `docKey` of the sheet on screen, set once the admin was sent to a problem (กลับไปแก้, ไปกรอก, or the bar's list). "" = none. */
  const [marksFor, setMarksFor] = useState("");
  /** The question "ยังขาดข้อมูลบางอย่าง" is open, for this action. */
  const [askFor, setAskFor] = useState<JobAction | null>(null);
  /** The pop-up of the four blockers (no company, contact, date or machine) is open. */
  const [showRequired, setShowRequired] = useState(false);

  // Below xl (1280px) the form and the paper do not fit side by side: one shows at a time, picked by the tabs in the toolbar (step S.2, as on the quotation and
  // the purchase order). Only CSS classes hide the other (the paper is never display:none — it measures its own hidden copy to cut its sheets), so at xl and up
  // this changes nothing. UI only, never saved — and the same for a locked sheet, whose form is still there beside the paper.
  const [view, setView] = useState<"edit" | "preview">("edit");
  // The page's scroll position in each view, and the one to go back to: hiding the form shrinks the page, so without this "แก้ไข" would reopen at the top of
  // a long form.
  const viewScrollRef = useRef({ edit: 0, preview: 0 });
  const pendingScrollRef = useRef<number | null>(null);

  const [confirmSwitchParty, setConfirmSwitchParty] = useState<
    { kind: "company"; value: string } | { kind: "customer"; value: string } | null
  >(null);
  const { toast, show: showToast, close: closeToast } = useToastMessage();
  // The hydrate effect below must run EXACTLY once. Its deps include `adopt`,
  // which is rebuilt on every keystroke (setSnapshot closes over the current
  // form), so without this flag every edit would re-run the whole hydration and
  // throw away what was just typed.
  const hydratedRef = useRef(false);

  // Auth gate — copied verbatim from the other admin pages, INCLUDING the
  // early-return spinner below. Without that return the form paints for a frame
  // before the redirect lands, which on a shared screen means flashing customer
  // names and serial numbers at whoever is not logged in.
  useEffect(() => {
    if (!isLoading && !isLoggedIn) router.replace(LOGIN_PATH);
  }, [isLoggedIn, isLoading, router]);

  // ── Unsaved-changes guard ─────────────────────────────────────────────────
  // Fingerprints exactly what a save would send, so reordering machines counts
  // as a change (the order is what prints) but a re-fetched display name does
  // not. The people under the main contact are in it too, in their printed order:
  // adding or removing one (or putting one back in another place) is a change, and so a print or a PDF saves the
  // sheet first. ⚠️ The fingerprint is JSON.stringify, so EVERY `setSnapshot({…})`
  // on this page must carry exactly these keys in exactly this order — a
  // difference would make a clean sheet look changed and save it again before
  // every print.
  const formData = useMemo(
    () => ({
      companyId,
      customerId,
      jobDate,
      technicianName,
      scheduleId,
      equipmentIds: picked.map((p) => p.equipmentId),
      additionalContactIds: additionalContacts,
      // Beside `equipmentIds`, in the same order.
      workNotes: picked.map((p) => p.workNote),
    }),
    [companyId, customerId, jobDate, technicianName, scheduleId, picked, additionalContacts]
  );
  const { isDirty, setSnapshot, guardedNavigate, showModal, confirmLeave, cancelLeave } =
    useLeaveGuard(formData);

  const locked = status !== "issued";
  // The form belongs to one contact of an editable sheet.
  if (newMachine && (newMachine.customerId !== customerId || locked)) setNewMachine(null);
  /** The sheet as it is NOW, for an answer that arrives after the press. */
  const sheetRef = useRef({ customerId, locked });
  useEffect(() => {
    sheetRef.current = { customerId, locked };
  }, [customerId, locked]);
  /** Whether putting the sheet on paper SAVES it first: a sheet not saved yet, or one changed since it was saved. A locked sheet is never saved. The ONE condition
   *  behind both `saveBeforePaper` and the question "ยังขาดข้อมูลบางอย่าง" (a press that will not save never asks). */
  const savesBeforePaper = !locked && (isDirty || !jobId);

  // ── The file name "Save as PDF" suggests ──────────────────────────────────
  // Chrome names that file after document.title. For the time of a print the
  // title reads `ServiceJob-<number>` — the PDF download's name minus .pdf —
  // and `afterprint` puts it back. The shared hook registers its listeners once,
  // for the page's life, so Ctrl+P is covered as well as the พิมพ์ button. A
  // sheet with no number yet has no name: the title is then left alone.
  const markPrintTitle = usePrintFileTitle(jobNo ? jobFileBase(jobNo) : "");

  // ── The number the sheet is going to carry ────────────────────────────────
  // For a sheet that has not been saved yet, ask the ledger what the next free
  // number for this date is and SHOW it, so the admin is not choosing a date
  // and pressing print with no idea what number comes out. It is a preview:
  // the server mints the real number on save (another admin may take this one
  // first), so it is never sent back, never written onto the sheet and never
  // put into `jobNo`.
  useEffect(() => {
    if (!isLoggedIn || jobId || !jobDate || !isValidDateString(jobDate)) return;
    let cancelled = false;
    fetch(`/api/service-jobs/next-no?date=${encodeURIComponent(jobDate)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (cancelled) return;
        setNextJobNoPreview(typeof data?.jobNo === "string" ? data.jobNo : "");
      })
      .catch(() => {
        if (!cancelled) setNextJobNoPreview("");
      });
    // Clearing belongs in the cleanup, not the body: the date changing, or the
    // sheet being saved, must drop the OLD preview immediately rather than
    // leave yesterday's number under a new date while the next answer lands.
    return () => {
      cancelled = true;
      setNextJobNoPreview("");
    };
  }, [isLoggedIn, jobId, jobDate]);

  // ── Lookups: companies + contacts ─────────────────────────────────────────
  useEffect(() => {
    if (!isLoggedIn) return;
    fetch("/api/companies")
      .then((r) => (r.ok ? r.json() : []))
      .then((list) => setCompanies(Array.isArray(list) ? list : []))
      .catch(() => { });
    fetch("/api/customers?fields=list")
      .then((r) => (r.ok ? r.json() : []))
      .then((list) => setCustomers(Array.isArray(list) ? list : []))
      .catch(() => { });
    fetch("/api/settings/company-profile")
      .then((r) => (r.ok ? r.json() : null))
      .then((p) => {
        if (!p) return;
        setProfile({
          address: p.addressDisplay || COMPANY.address,
          phone: p.phone || COMPANY.phone,
        });
      })
      .catch(() => { });
  }, [isLoggedIn]);

  // ── Lookup: all machines in the system ────────────────────────────────────
  // We now load all equipments so the user can pick any machine in the system,
  // even if it belongs to another customer. A machine added with "+ เครื่องใหม่"
  // while this is on its way is kept: the answer (or its failure) never drops a
  // row the page already has.
  useEffect(() => {
    if (!isLoggedIn) {
      setEquipments([]);
      return;
    }
    let cancelled = false;
    setEquipmentsLoading(true);
    fetch(`/api/admin/equipments`)
      .then((r) => (r.ok ? r.json() : []))
      .then((list) => {
        if (cancelled) return;
        const rows: EquipmentRow[] = Array.isArray(list) ? list : [];
        setEquipments((prev) => {
          const ids = new Set(rows.map((r) => r.id));
          return [...rows, ...prev.filter((p) => !ids.has(p.id))];
        });
      })
      .catch(() => { })
      .finally(() => {
        if (!cancelled) setEquipmentsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isLoggedIn]);

  /** Adopt a saved sheet as "the document open on screen": state AND the clean
   * snapshot, so isDirty only fires on edits made from here on. */
  const adopt = useCallback(
    (job: ServiceJob) => {
      const rows: PickedEquipment[] = (job.equipments || []).map((e) => ({
        equipmentId: e.equipmentId,
        productName: displayText(e.productName || ""),
        serialNumber: e.serialNumber || "",
        // An answer without the key opens as "".
        workNote: displayText(e.workNote || ""),
      }));
      setJobId(job.id);
      setJobNo(job.jobNo || "");
      setStatus(job.status);
      setCompanyId(job.companyId || "");
      setCustomerId(job.customerId || "");
      setJobDate(job.jobDate || "");
      setTechnicianName(job.technicianName || "");
      setScheduleId(job.scheduleId || null);
      setScheduleGone(Boolean(job.scheduleId) && job.scheduleExists === false);
      setPicked(rows);
      // An answer without the key (an older build's) must open with nobody under the main contact, not crash.
      const people = Array.isArray(job.additionalContactIds) ? job.additionalContactIds : [];
      setAdditionalContacts(people);
      setSnapshot({
        companyId: job.companyId || "",
        customerId: job.customerId || "",
        jobDate: job.jobDate || "",
        technicianName: job.technicianName || "",
        scheduleId: job.scheduleId || null,
        equipmentIds: rows.map((r) => r.equipmentId),
        additionalContactIds: people,
        workNotes: rows.map((r) => r.workNote),
      });
    },
    [setSnapshot]
  );

  // ── Hydrate ───────────────────────────────────────────────────────────────
  // Runs ONCE on mount and reads the query string directly, exactly as
  // /quotation does: Next.js keeps this client component mounted when only the
  // query string changes, so anything that depends on a param has to be done
  // here or in place — never by expecting this effect to run again.
  //
  //   ?id=<jobId>          reopen a saved sheet
  //   ?scheduleId=<id>     a sheet FOR AN EXISTING APPOINTMENT — customer and
  //                        machine are pulled from that appointment
  //   ?equipmentId=<id>    a sheet for one machine (from the equipment registry)
  useEffect(() => {
    if (!isLoggedIn || hydratedRef.current) return;
    hydratedRef.current = true;
    const params = new URLSearchParams(window.location.search);
    const reopenId = params.get("id");
    const fromSchedule = params.get("scheduleId");
    const fromEquipment = params.get("equipmentId");

    if (reopenId) {
      setHydrating(true);
      fetch(`/api/service-jobs/${encodeURIComponent(reopenId)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((job) => {
          if (job?.id) adopt(job as ServiceJob);
          else showToast("ไม่พบใบงานบริการนี้ — เริ่มใบใหม่แทน", "error");
        })
        .catch(() => showToast("โหลดใบงานบริการไม่สำเร็จ", "error"))
        .finally(() => setHydrating(false));
      return;
    }

    const today = toLocalDateString(new Date());
    setJobDate(today);

    // NO number is invented here. A job number is a claim on `used_docnos` —
    // the never-purged ledger quotations and billing share — and the server
    // mints it inside the transaction that writes the row. What this page
    // shows before that is the PREVIEW fetched below, clearly labelled as one.

    if (!fromSchedule && !fromEquipment) {
      // A blank new sheet: today's date is the system's suggestion, not the
      // admin's work, so it must not count as an unsaved change — otherwise
      // opening the page and leaving it would raise the leave guard.
      setSnapshot({
        companyId: "",
        customerId: "",
        jobDate: today,
        technicianName: "",
        scheduleId: null,
        equipmentIds: [],
        additionalContactIds: [],
        workNotes: [],
      });
      return;
    }

    setHydrating(true);
    (async () => {
      try {
        let equipmentId = fromEquipment || "";
        if (fromSchedule) {
          const res = await fetch(`/api/admin/schedules/${encodeURIComponent(fromSchedule)}`);
          if (!res.ok) throw new Error("schedule");
          const schedule = await res.json();
          equipmentId = String(schedule?.equipmentId || "");
          setScheduleId(fromSchedule);
          if (schedule?.scheduledDate && isValidDateString(String(schedule.scheduledDate))) {
            setJobDate(String(schedule.scheduledDate));
          }
          if (!equipmentId) {
            // A customer-scoped appointment (a follow-up phone call) has no
            // machine behind it, and a job sheet with no machine is not a
            // document — so the link is kept and the admin picks the machines.
            showToast("นัดหมายนี้ไม่ได้ผูกกับเครื่อง กรุณาเลือกเครื่องเอง", "error");
            return;
          }
        }
        const eqRes = await fetch(`/api/admin/equipments/${encodeURIComponent(equipmentId)}`);
        if (!eqRes.ok) throw new Error("equipment");
        const eq = await eqRes.json();
        const custRes = await fetch("/api/customers?fields=list");
        const custList: CustomerRow[] = custRes.ok ? await custRes.json() : [];
        const owner = custList.find((c) => c.id === eq.customerId);
        setCustomerId(String(eq.customerId || ""));
        setCompanyId(String(owner?.companyId || ""));
        setPicked([
          {
            equipmentId: String(eq.id),
            productName: displayText(eq.productName || ""),
            serialNumber: String(eq.serialNumber || ""),
            workNote: "",
          },
        ]);
      } catch {
        showToast("ดึงข้อมูลจากนัดหมาย/เครื่องไม่สำเร็จ กรุณาเลือกเอง", "error");
      } finally {
        setHydrating(false);
      }
    })();
  }, [isLoggedIn, adopt, showToast, setSnapshot]);

  // The bar's list (or a click on the paper, or a pop-up's ไปกรอก) sent the admin to a box: bring it into view and focus it. A section stands in when the box
  // itself is not on the page. (jsdom has no scrollIntoView.)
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

  // ── Dropdown options ──────────────────────────────────────────────────────
  const companyOptions = useMemo(
    () => companies.map((c) => ({ value: c.id, label: c.name || "(ไม่มีชื่อบริษัท)" })),
    [companies]
  );

  // ผู้ติดต่อ — filtered to the chosen company. This is the second link in the
  // chain บริษัท → ผู้ติดต่อ → เครื่อง, and it is what keeps a sheet from
  // naming a contact who does not work at the company printed above him.
  const customerOptions = useMemo(
    () =>
      customers
        .filter((c) => c.companyId === companyId)
        .map((c) => ({ value: c.id, label: c.name || "(ไม่มีชื่อ)" })),
    [customers, companyId]
  );

  const pickedIds = useMemo(() => new Set(picked.map((p) => p.equipmentId)), [picked]);

  // เครื่อง — the customer's machines, with the ones already on the sheet
  // greyed out rather than hidden, so the admin can see the machine IS there
  // and why it cannot be picked twice.
  const equipmentOptions = useMemo(() => {
    // Sort so the selected customer's equipments appear first
    const sorted = [...equipments].sort((a, b) => {
      const aIsOwner = a.customerId === customerId;
      const bIsOwner = b.customerId === customerId;
      if (aIsOwner && !bIsOwner) return -1;
      if (!aIsOwner && bIsOwner) return 1;
      return (a.productName || "").localeCompare(b.productName || "");
    });

    return sorted.map((e) => {
      const name = displayText(e.productName || "") || "(ไม่ทราบชื่อเครื่อง)";
      const already = pickedIds.has(e.id);
      const isOwner = e.customerId === customerId;
      
      let ownerLabel = "";
      if (!isOwner) {
        const owner = customers.find(c => c.id === e.customerId);
        ownerLabel = owner ? ` [ของ: ${owner.name}]` : " [เครื่องของลูกค้ารายอื่น]";
      }

      return {
        value: e.id,
        label: already ? `${name} — อยู่ในใบนี้แล้ว` : `${name}${ownerLabel}`,
        subLabel: `หมายเลขเครื่อง: ${e.serialNumber || "—"}`,
        disabled: already,
      };
    });
  }, [equipments, pickedIds, customerId, customers]);

  const companyName = useMemo(
    () => companies.find((c) => c.id === companyId)?.name || "",
    [companies, companyId]
  );
  const customerName = useMemo(
    () => customers.find((c) => c.id === customerId)?.name || "",
    [customers, customerId]
  );
  const customerPhone = useMemo(
    () => customers.find((c) => c.id === customerId)?.phone || "",
    [customers, customerId]
  );

  /** All contacts to display on the sheet: primary + additional. */
  const allContacts = useMemo(() => {
    const ids = [customerId, ...additionalContacts].filter(Boolean);
    const seen = new Set<string>();
    const result: { name: string; phone: string }[] = [];
    for (const id of ids) {
      if (seen.has(id)) continue;
      seen.add(id);
      const c = customers.find((r) => r.id === id);
      if (c) result.push({ name: c.name || "", phone: c.phone || "" });
    }
    return result;
  }, [customerId, additionalContacts, customers]);

  /** The machines as the paper wants them: the name, the serial number and the typed
   *  "งานที่ทำ", in the order picked. The serial is the machine row's own — the paper never types one.
   *  (The paper itself takes back what the machine table does not use for its ruled
   *  writing area — `descriptionLines`, in jobSheetParts.ts.) */
  const sheetMachines = useMemo(
    () => picked.map((p) => ({ productName: p.productName, serialNumber: p.serialNumber, equipmentId: p.equipmentId, workNote: p.workNote })),
    [picked]
  );

  // ── What the sheet still lacks (step S.1) ─────────────────────────────────
  // Listed in the bar under the form, and asked about before a save, a print and a PDF. Only the four blockers (no company, contact, valid date or machine)
  // hold anything back; a machine with no serial number in the register and the MAIN contact with no phone only warn. The contact's name and phone are the
  // customer list's, which is why the checks are handed them (and none while the list has not arrived: nothing is asked about a phone that cannot be seen).
  const mainContactFound = customerId !== "" && customers.some((c) => c.id === customerId);
  const checkInput = {
    companyId,
    customerId,
    jobDate,
    machines: picked.map((p) => ({ equipmentId: p.equipmentId, serialNumber: p.serialNumber, serialNotExpected: noSerialIds.has(p.equipmentId) })),
    mainContact: mainContactFound ? { name: customerName, phone: customerPhone } : undefined,
  };
  const problems = jobProblems(checkInput);
  const blockers = jobBlockers(checkInput);
  // Nothing to say any more (the sheet is locked, or all four are there): the pop-up is forgotten, so it cannot spring open by itself the next time one goes missing.
  if (showRequired && (locked || blockers.length === 0)) setShowRequired(false);

  // The red marks: once the admin has been sent to a problem every box that still lacks something is drawn red with a line under it. Read from the problems
  // RIGHT NOW, never a copy — a box goes back to normal the moment its problem is gone, and a lack that appears meanwhile shows at once. Everything fixed, a
  // locked sheet, or another sheet on screen (a save gives a new sheet its id) ends the marking, so a problem that comes back later is not red until the admin is
  // sent to it again. key → the line.
  const docKey = jobId || "new";
  const markText = new Map<string, string>();
  if (marksFor !== "" && marksFor === docKey && !locked) {
    for (const p of problems) markText.set(p.key, shortProblemText(p));
  }
  if (marksFor !== "" && (marksFor !== docKey || locked || problems.length === 0)) setMarksFor("");
  /** A marked box's red border. */
  const redBox = (key: string) => (markText.has(key) ? PROBLEM_BOX : "");
  /** The red line under a marked box. */
  const redLine = (key: string) =>
    markText.has(key) ? (
      <p className={PROBLEM_TEXT} data-testid={`problem-${key}`}>
        {markText.get(key)}
      </p>
    ) : null;

  // ── Machine list edits ────────────────────────────────────────────────────

  function addEquipment(equipmentId: string) {
    if (!equipmentId) return;
    if (pickedIds.has(equipmentId)) {
      showToast("เครื่องนี้อยู่ในใบงานนี้แล้ว", "error");
      return;
    }
    const row = equipments.find((e) => e.id === equipmentId);
    if (!row) {
      showToast("ไม่พบเครื่องที่เลือกในรายการของลูกค้ารายนี้", "error");
      return;
    }
    setPicked((prev) => [
      ...prev,
      {
        equipmentId: row.id,
        productName: displayText(row.productName || ""),
        // NEVER typed. Straight off the machine row — see the header note.
        serialNumber: String(row.serialNumber || ""),
        workNote: "",
      },
    ]);
  }

  /** The register as the new-machine form's duplicate check reads it. */
  const knownMachines = useMemo<SerialMatch[]>(
    () =>
      equipments.map((e) => ({
        id: e.id,
        serialNumber: String(e.serialNumber || ""),
        productName: String(e.productName || ""),
        customerName: customers.find((c) => c.id === e.customerId)?.name || "",
      })),
    [equipments, customers]
  );

  /** The button is always pressable on an editable sheet: with no contact it says what to choose first and goes there. */
  function openNewMachine(name = "") {
    if (!customerId) {
      showToast(
        companyId
          ? "เลือกผู้ติดต่อก่อน แล้วกด “+ เครื่องใหม่” อีกครั้ง"
          : "เลือกบริษัทลูกค้าและผู้ติดต่อก่อน แล้วกด “+ เครื่องใหม่” อีกครั้ง",
        "error"
      );
      jumpTo("customer");
      return;
    }
    setNewMachine((prev) => ({ customerId, name, key: (prev?.key ?? 0) + 1 }));
  }

  /** Put a machine on the sheet (once) and take the admin to its card. */
  function putOnSheet(id: string, productName: string, serialNumber: string) {
    setPicked((prev) =>
      prev.some((p) => p.equipmentId === id)
        ? prev
        : [...prev, { equipmentId: id, productName: displayText(productName), serialNumber, workNote: "" }]
    );
    setFocusRequest({ id: `job-machine-${id}`, section: "job-section-machines" });
  }

  function pickExistingMachine(match: SerialMatch) {
    putOnSheet(match.id, match.productName, match.serialNumber);
    setNewMachine(null);
  }

  /** The new machine is in the register. It goes on the sheet only if the sheet is still the one it was added from. Called after an await: read `sheetRef`, not state. */
  function onMachineCreated(row: RegisteredMachine, forCustomerId: string, noSerial: boolean) {
    setEquipments((prev) => [...prev, { ...row, customerId: row.customerId || forCustomerId }]);
    if (noSerial) setNoSerialIds((prev) => new Set(prev).add(row.id));
    const sheet = sheetRef.current;
    if (sheet.customerId !== forCustomerId || sheet.locked) {
      showToast("เก็บเครื่องไว้ในประวัติลูกค้าแล้ว แต่ไม่ได้เพิ่มลงในใบนี้", "success");
      return;
    }
    putOnSheet(row.id, row.productName || "", String(row.serialNumber || ""));
    showToast("เพิ่มเครื่องลงในใบ และเก็บไว้ในประวัติลูกค้าแล้ว", "success");
  }

  const setWorkNote = (equipmentId: string, workNote: string) =>
    setPicked((prev) => prev.map((p) => (p.equipmentId === equipmentId ? { ...p, workNote } : p)));

  /** Per machine: why its note is over the limits, or null (`maxLength` stops the characters, not the lines). */
  const noteProblems = picked.map((p, idx) => workNoteProblem(p.workNote, idx + 1));
  const longNoteAt = noteProblems.findIndex((problem) => problem !== null);

  /** Say which note is too long and go to its box. true = nothing may be saved. */
  function holdBackForNotes(): boolean {
    if (longNoteAt < 0) return false;
    const { equipmentId } = picked[longNoteAt];
    showToast(noteProblems[longNoteAt]!, "error");
    jumpTo(`machine:${equipmentId}`, `job-work-note-${equipmentId}`);
    return true;
  }

  const removeEquipment = (equipmentId: string) =>
    setPicked((prev) => prev.filter((p) => p.equipmentId !== equipmentId));

  const moveEquipment = (equipmentId: string, dir: -1 | 1) =>
    setPicked((prev) => {
      const idx = prev.findIndex((p) => p.equipmentId === equipmentId);
      const to = idx + dir;
      if (idx < 0 || to < 0 || to >= prev.length) return prev;
      const next = [...prev];
      [next[idx], next[to]] = [next[to], next[idx]];
      return next;
    });

  // Changing the company or the contact changes WHOSE machines may be on the
  // sheet, so the machine list cannot survive it — every row would belong to
  // somebody else. Confirmed rather than silently dropped, because the machines
  // are the slowest part of the form to refill.
  function requestCompany(value: string) {
    if (value === companyId) return;
    if (picked.length > 0) {
      setConfirmSwitchParty({ kind: "company", value });
      return;
    }
    setCompanyId(value);
    setCustomerId("");
    // Another company's people must not print under this one — the same clear as applyPartySwitch.
    setAdditionalContacts([]);
  }

  function requestCustomer(value: string) {
    if (value === customerId) return;
    if (picked.length > 0) {
      setConfirmSwitchParty({ kind: "customer", value });
      return;
    }
    setCustomerId(value);
    // Remove from additional if it was there
    setAdditionalContacts((prev) => prev.filter((id) => id !== value));
  }

  function applyPartySwitch() {
    if (!confirmSwitchParty) return;
    setPicked([]);
    if (confirmSwitchParty.kind === "company") {
      setCompanyId(confirmSwitchParty.value);
      setCustomerId("");
      setAdditionalContacts([]);
    } else {
      setCustomerId(confirmSwitchParty.value);
      setAdditionalContacts((prev) => prev.filter((id) => id !== confirmSwitchParty!.value));
    }
    setConfirmSwitchParty(null);
  }

  // ── Save ──────────────────────────────────────────────────────────────────

  /** Persist, and hand back the SAVED sheet (null if nothing was written). The
   * caller needs the returned row, not just a boolean: the job NUMBER is minted
   * by the server and only exists on that response — reading it back out of
   * component state would race the render that puts it there.
   *
   * It never ASKS about what is missing (that is `requestAction`, in front of
   * every button). The four blockers hold it back all the same — the same
   * rules the old toast had, now the pop-up — because this is also the
   * save-first gate of the print and the PDF, and the leave guard's save. */
  async function save(): Promise<ServiceJob | null> {
    if (saving || locked) return null;
    if (blockers.length > 0) {
      setShowRequired(true);
      return null;
    }
    if (holdBackForNotes()) return null;
    setSaving(true);
    const body = {
      companyId,
      customerId,
      jobDate,
      technicianName,
      scheduleId,
      equipmentIds: picked.map((p) => p.equipmentId),
      // Always sent, `[]` when there are none: the server reads an absent key as "leave them
      // alone", so only an explicit empty list can clear the ones a sheet had.
      additionalContactIds: additionalContacts,
      // Always sent, for the same reason.
      workNotes: Object.fromEntries(picked.map((p) => [p.equipmentId, p.workNote])),
      // jobNo is deliberately absent: the server owns it. It is also why the
      // leave-guard fingerprint above does not track it — there is nothing
      // about the number for the admin to change, and so nothing to lose.
    };
    try {
      const res = await fetch(
        jobId ? `/api/service-jobs/${encodeURIComponent(jobId)}` : "/api/service-jobs",
        {
          method: jobId ? "PUT" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      );
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        // The store's Thai validation messages ARE the error text (a machine
        // belonging to another customer, a bad date) — show them as they are.
        showToast(data?.error || "บันทึกใบงานบริการไม่สำเร็จ", "error");
        return null;
      }
      const saved = data as ServiceJob;
      adopt(saved);
      showToast(
        jobId ? "บันทึกการแก้ไขแล้ว" : `ออกใบงานบริการเลขที่ ${saved.jobNo || ""} แล้ว`,
        "success"
      );
      return saved;
    } catch {
      showToast("เกิดข้อผิดพลาดในการบันทึก", "error");
      return null;
    } finally {
      setSaving(false);
    }
  }

  // ── Jumps: from a click on the paper, and from the missing-list ───────────

  /**
   * Take the admin to a box of the form: set a FRESH `focusRequest` (the focus effect focuses the box, or scrolls to its section when the box is not on the
   * page). The one helper behind a click on the paper, the bar's list and the pop-ups — the purchase order's `jumpTo`. `target` is a `jobChecks` target
   * (customer, jobDate, machines, `machine:<id>`) or what only the paper asks for (`jobSheetJump`: jobNo, technician). `fieldId` names another box than the usual
   * one. An unknown target does nothing.
   */
  function jumpTo(target: string, fieldId?: string) {
    let id: string;
    let section: string;
    if (target === "customer") {
      // The company first; the contact once the company is chosen and the contact is not.
      id = fieldId ?? (companyId && !customerId ? "job-contact" : "job-company");
      section = "job-section-customer";
    } else if (target === "jobNo") {
      // The number is the server's — there is nothing to type: the section is scrolled to and nothing editable is focused.
      id = "job-section-info";
      section = "job-section-info";
    } else if (target === "jobDate") {
      id = fieldId ?? "job-date";
      section = "job-section-info";
    } else if (target === "technician") {
      id = fieldId ?? "job-technician";
      section = "job-section-info";
    } else if (target === "machines") {
      id = fieldId ?? "job-add-machine";
      section = "job-section-machines";
    } else if (target.startsWith("machine:")) {
      id = fieldId ?? `job-machine-${target.slice("machine:".length)}`;
      section = "job-section-machines";
    } else {
      return;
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
    document.getElementById(`job-tab-${next}`)?.focus();
  }

  /** The admin picked a problem in the bar's list — or pressed กลับไปแก้ / ไปกรอก: take them to its box, and mark every box that lacks something. */
  function jumpToProblem(p: JobProblem) {
    jumpTo(p.target, boxOfProblem(p));
    setMarksFor(docKey);
  }

  /** A click anywhere on the paper (a sheet that is not locked): the nearest part marked `data-jump` says where to go. */
  function onSheetClick(e: { target: EventTarget }) {
    // Selecting text on the paper to copy it ends in a click as well.
    if (window.getSelection()?.toString()) return;
    const target = (e.target as Element).closest("[data-jump]")?.getAttribute("data-jump");
    if (!target) return;
    jumpTo(target);
  }

  // ── The gates in front of บันทึก, พิมพ์ and ดาวน์โหลด PDF ─────────────────

  /** Do what was pressed — with no more questions: the save, the print dialog (it saves first) or the image PDF (it saves first). */
  function runAction(action: JobAction) {
    if (action === "save") void save();
    else if (action === "print") void handlePrint();
    else void handleDownload();
  }

  /**
   * Every press of 💾 บันทึก, 🖨️ พิมพ์ and ⬇️ ดาวน์โหลด PDF on a sheet that is not locked comes here first:
   *  - a blocker missing (no company, contact, valid date or machine) → the pop-up, and NOTHING is saved, printed or made;
   *  - else, a warning (a machine with no serial number, the main contact with no phone) AND this press will save → the question "ยังขาดข้อมูลบางอย่าง"
   *    (กลับไปแก้, or go on). The save button always saves; พิมพ์ and ดาวน์โหลด PDF save only a sheet that is new or changed (`savesBeforePaper`) — printing
   *    a saved sheet again writes nothing, so it never asks;
   *  - nothing to ask → straight on.
   * A locked sheet (closed or cancelled) prints as it did: no pop-up, no question. Going on runs `runAction` directly, so the save inside the print and the PDF does
   * not ask a second time.
   */
  function requestAction(action: JobAction) {
    if (saving || generating || printing) return;
    if (!locked) {
      if (blockers.length > 0) {
        setShowRequired(true);
        return;
      }
      if (holdBackForNotes()) return;
      if (problems.length > 0 && (action === "save" || savesBeforePaper)) {
        setAskFor(action);
        return;
      }
    }
    runAction(action);
  }

  // ── On paper: save first, then print or download ──────────────────────────
  //
  // BOTH buttons that put the sheet on paper go through `saveBeforePaper`, so a
  // sheet is never printed — and never downloaded — under a number the ledger
  // never minted.

  /** Save first (so the paper's number exists in the ledger and the sheet can be
   * found when it comes back), and hand back the number the paper carries — or
   * null when it must not go to paper, and the toast has said why. `what` is
   * the action's name in the refusal ("ดาวน์โหลด PDF" / "พิมพ์").
   *
   * A sheet printed under a number the database has never heard of is a sheet
   * nobody can close. */
  async function saveBeforePaper(what: string): Promise<string | null> {
    let docNo = jobNo;
    let savedId = jobId;
    if (savesBeforePaper) {
      const saved = await save();
      if (!saved) return null;
      // Straight off the response, not out of state: the number is minted by
      // the server and `setJobNo` has not rendered yet.
      docNo = saved.jobNo;
      savedId = saved.id;
    }
    // The last gate before paper. A number reaches this line ONLY by having
    // come back from a save, so anything missing here means the sheet in
    // front of the admin is not in the database — and a sheet printed under
    // a number the ledger never minted is a sheet nobody can close. Refuse,
    // in Thai, instead of printing something that cannot be trusted.
    if (!savedId || !docNo) {
      showToast(`ยังไม่มีเลขที่ใบงาน กรุณากดบันทึกก่อน${what}`, "error");
      return null;
    }
    return docNo;
  }

  // ── PDF ───────────────────────────────────────────────────────────────────
  //
  // The SAME exporter /quotation uses (`paperToPdf`: jspdf + html2canvas-pro
  // rasterising the paper's own sheets, both dynamically imported so they load
  // on click and never run on the server — heavy PDF/DOM libraries have broken
  // this app on Vercel before). There is deliberately no second exporter in
  // this project, and no hand-made pagination here any more: the paper measures
  // its own parts in the real layout and deals them over fixed A4 sheets (the
  // machine table runs on to a second sheet when there are many machines, and
  // the signature always goes with a listed machine — `closingWithLastRow`), so
  // the PDF is one image page per sheet, cut exactly where the paper cuts.
  async function generatePdf(docNo: string) {
    // A save immediately before this one puts the freshly-minted job number
    // into state; wait for React to actually paint it before measuring, or the
    // first sheet a new job ever prints carries the "— ออกเลขที่เมื่อบันทึก —"
    // placeholder where its number should be.
    await nextPaint();
    // The font in, the parts measured, the sheets dealt (returns at once when
    // that is already so).
    await paperRef.current?.prepareForPrint();
    const paper = document.querySelector<HTMLElement>('[data-testid="job-paper"]');
    if (!paper) throw new Error("The job sheet's paper is not on the page.");
    const pdf = await paperToPdf(paper);
    pdf.save(`${jobFileBase(docNo)}.pdf`);
  }

  async function handleDownload() {
    if (generating || printing) return;
    setGenerating(true);
    try {
      const docNo = await saveBeforePaper("ดาวน์โหลด PDF");
      if (!docNo) return;
      await generatePdf(docNo);
    } catch {
      showToast("สร้าง PDF ไม่สำเร็จ กรุณาลองใหม่", "error");
    } finally {
      setGenerating(false);
    }
  }

  // ── Print ─────────────────────────────────────────────────────────────────
  //
  // The PDF above is a picture of the paper; this is the paper itself, so the
  // text stays sharp and copyable. The paper is the PRINT ROOT (its own
  // stylesheet shows nothing but it), so this button only has to get it ready:
  // save first (the same gate as the download), the title carrying the file
  // name (some browsers read it before `beforeprint` has run), the paper's own
  // sheets measured — and then the browser's dialog.
  //
  // Ctrl+P needs none of this and prints the paper too, but straight off the
  // screen: an UNSAVED sheet then prints with its "— ออกเลขที่เมื่อบันทึก —"
  // placeholder where the number will be. That is accepted — the buttons are
  // the saved route.
  async function handlePrint() {
    if (generating || printing) return;
    setPrinting(true);
    try {
      const docNo = await saveBeforePaper("พิมพ์");
      if (!docNo) return;
      // The same wait as the PDF's: the number the save minted must be painted
      // on the sheets before they are measured and printed.
      await nextPaint();
      markPrintTitle();
      // Synchronous when the sheets are already dealt (the usual case), a
      // promise while the font or a picture is still on its way. A failed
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


  if (isLoading || !isLoggedIn) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="animate-spin h-8 w-8 border-4 border-orange-400 border-t-transparent rounded-full" />
      </div>
    );
  }

  return (
    <>
      <div className="min-h-screen bg-gray-100">
        {toast && <Toast message={toast.message} type={toast.type} onClose={closeToast} />}

        {confirmSwitchParty && (
          <ConfirmDialog
            title="เปลี่ยนลูกค้าของใบงานนี้?"
            message={`ใบงานบริการ 1 ใบใช้ได้กับลูกค้ารายเดียว — เครื่อง ${picked.length} เครื่องที่เลือกไว้จะถูกนำออกจากใบนี้ทั้งหมด`}
            confirmText="เปลี่ยนและล้างรายการเครื่อง"
            cancelText="ยกเลิก"
            onConfirm={applyPartySwitch}
            onCancel={() => setConfirmSwitchParty(null)}
          />
        )}

        {/* บันทึก / พิมพ์ / ดาวน์โหลด PDF that will save, with something lacking: ask before going on. */}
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

        {/* No company, contact, valid date or machine: nothing is done, and this says which and takes the admin to the first. No "go on anyway". */}
        {showRequired && (
          <RequiredDialog
            intro="ก่อนบันทึก พิมพ์ หรือดาวน์โหลดใบงาน ต้องมี"
            problems={blockers}
            onClose={() => setShowRequired(false)}
            onGo={(first) => {
              setShowRequired(false);
              jumpToProblem(first);
            }}
          />
        )}

        {/* ── Toolbar ── */}
        {/* Below sm (a phone) this whole bar would take a third of a screen, so there it is `display: contents`: its own box is gone, the row is plain page
            content that scrolls away, and only the แก้ไข | ดูตัวอย่าง strip stays pinned (`max-sm:sticky`, against the page container this bar sits in). From
            sm up nothing differs: the bar is sticky, the tabs inside it. (The quotation's and the purchase order's toolbars, the same way.) */}
        <div className="sticky top-0 z-20 bg-white border-b border-gray-200 shadow-sm max-sm:contents">
          <div className="max-w-[1400px] mx-auto px-4 py-3 flex items-center justify-between gap-3 flex-wrap max-sm:bg-white max-sm:border-b max-sm:border-gray-200">
            <div className="flex items-baseline gap-3 flex-wrap">
              <h1 className="text-xl font-bold text-gray-900">
                🔧 {jobId ? "ใบงานบริการ" : "สร้างใบงานบริการ"}
              </h1>
              {jobNo && (
                <span className="px-2.5 py-1 rounded-lg bg-gray-100 border border-gray-200 text-gray-700 text-sm font-bold font-mono">
                  {jobNo}
                </span>
              )}
              {jobId && (
                <span
                  className={`px-2.5 py-1 rounded-full text-xs font-bold ${status === "completed"
                      ? "bg-green-100 text-green-700"
                      : status === "cancelled"
                        ? "bg-gray-100 text-gray-500"
                        : "bg-amber-100 text-amber-700"
                    }`}
                >
                  {STATUS_LABELS[status]}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <AdminHomeButton guard={guardedNavigate} />
              <button
                onClick={() => guardedNavigate("/service-job/saved")}
                className="px-4 py-2 rounded-lg border border-gray-300 text-gray-700 text-sm font-semibold hover:bg-gray-50 transition"
              >
                📄 ใบงานบริการที่ออกแล้ว
              </button>
              {!locked && (
                <button
                  onClick={() => requestAction("save")}
                  disabled={saving}
                  className="px-5 py-2 rounded-lg border border-green-500 text-green-600 text-sm font-bold hover:bg-green-50 transition disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {saving ? "กำลังบันทึก..." : jobId ? "💾 บันทึกการแก้ไข" : "💾 บันทึกและออกเลขที่ใบ"}
                </button>
              )}

              {/* พิมพ์ — the paper prints itself (it is the print root); the
                  button saves first, exactly as the download does, so a sheet
                  is never printed under a number the ledger never minted.
                  Secondary (white, orange border): the download stays the
                  orange one. */}
              <button
                onClick={() => requestAction("print")}
                disabled={generating || printing || saving}
                title="บันทึกใบนี้ก่อน (ถ้ายังไม่ได้บันทึก) แล้วเปิดหน้าต่างพิมพ์ — เลือก «บันทึกเป็น PDF» ได้ ตัวหนังสือคมชัด คัดลอกได้"
                className="px-5 py-2 rounded-lg bg-white border border-orange-500 text-orange-600 text-sm font-bold hover:bg-orange-50 transition disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {printing ? "กำลังเตรียมพิมพ์..." : "🖨️ พิมพ์"}
              </button>
              <button
                onClick={() => requestAction("pdf")}
                disabled={generating || printing || saving}
                className="px-5 py-2 rounded-lg bg-orange-500 text-white text-sm font-bold hover:bg-orange-600 transition shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {generating ? "กำลังสร้าง PDF..." : "⬇️ ดาวน์โหลด PDF"}
              </button>
            </div>
          </div>
          {/* Below xl: the form or the paper, one at a time. In the toolbar so the tabs stay in view while either is scrolled. At xl and up both sit side by side
              and there is nothing to pick. A locked sheet has them too: its form (read-only) is still beside its paper. */}
          <div className="xl:hidden border-t border-gray-100 max-sm:sticky max-sm:top-0 max-sm:z-20 max-sm:bg-white/95 max-sm:backdrop-blur max-sm:border-b max-sm:border-gray-200 max-sm:shadow-sm">
            <div className="max-w-[1400px] mx-auto px-4 py-2">
              <div role="tablist" aria-label="มุมมอง" className="flex w-full gap-1 rounded-xl bg-gray-100 p-1 sm:inline-flex sm:w-auto">
                {([
                  { key: "edit", label: "แก้ไข", pane: "job-edit-pane" },
                  { key: "preview", label: "ดูตัวอย่าง", pane: "job-preview-pane" },
                ] as const).map((t) => (
                  <button
                    key={t.key}
                    id={`job-tab-${t.key}`}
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
        </div>

        {/* The same two columns for every sheet — a locked one (closed or cancelled) too: its form is shown read-only beside its paper. Stacked below xl, where the
            tabs above pick which of the two shows. */}
        <div
          data-testid="job-layout"
          className="max-w-[1400px] mx-auto px-4 py-6 grid grid-cols-1 xl:grid-cols-[420px_1fr] gap-6 items-start"
        >
          {/* ══ LEFT: the form ══ */}
          <div id="job-edit-pane" className={`space-y-4 min-w-0 ${view === "preview" ? "max-xl:hidden" : ""}`}>
            {locked && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-800">
                {status === "completed" ? (
                  <>
                    ใบงานนี้<span className="font-bold">ปิดงานแล้ว</span> — แก้ไขไม่ได้
                    เพราะถูกบันทึกเป็นประวัติการเข้าบริการของเครื่องทุกตัวในใบนี้แล้ว
                    ยังพิมพ์ซ้ำได้ตามปกติ
                  </>
                ) : (
                  <>
                    ใบงานนี้<span className="font-bold">ถูกยกเลิกแล้ว</span> — แก้ไขไม่ได้
                    แต่ยังเปิดดูและพิมพ์ได้
                  </>
                )}
              </div>
            )}

            {hydrating && (
              <div className="rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm text-gray-500">
                กำลังดึงข้อมูล...
              </div>
            )}

            {scheduleId && (
              <div
                className={`rounded-xl border px-4 py-3 text-sm ${scheduleGone
                    ? "border-gray-200 bg-gray-50 text-gray-600"
                    : "border-indigo-200 bg-indigo-50 text-indigo-800"
                  }`}
              >
                {scheduleGone ? (
                  <>
                    📅 นัดหมายที่ผูกไว้กับใบนี้ถูกลบไปแล้ว — ใบงานบริการยังอยู่ครบและพิมพ์ได้ตามปกติ
                  </>
                ) : (
                  <>📅 ใบนี้ผูกกับนัดหมายเดิม — เมื่อกดปิดงาน นัดหมายนั้นจะถูกปิดตามให้ด้วย</>
                )}
              </div>
            )}

            {/* ── ลูกค้า: บริษัท → ผู้ติดต่อ ─────────────────────────────────
                Both are SearchableDropdown, never a native <select>
                (AGENTS.md): a native one is painted by the operating system, so
                on a dark-mode machine it opens as a dark grey popup in the
                middle of this white form. The disabled state is a
                <fieldset disabled> wrapper — the component has no `disabled`
                prop. */}
            <section id="job-section-customer" className={SECTION}>
              <SectionHeading n={1}>ลูกค้า</SectionHeading>
              <fieldset disabled={locked} className="space-y-3 disabled:opacity-60">
                <div>
                  <label className={LABEL}>บริษัทลูกค้า *</label>
                  <SearchableDropdown
                    id="job-company"
                    options={companyOptions}
                    value={companyId}
                    onChange={requestCompany}
                    placeholder="เลือกบริษัท..."
                    buttonClassName={`${PICKER} ${redBox("company")}`}
                  />
                  {redLine("company")}
                </div>
                <div>
                  <label className={LABEL}>ผู้ติดต่อ *</label>
                  <fieldset disabled={!companyId} className="disabled:opacity-60">
                    <SearchableDropdown
                      id="job-contact"
                      options={customerOptions}
                      value={customerId}
                      onChange={requestCustomer}
                      placeholder={companyId ? "เลือกผู้ติดต่อ..." : "เลือกบริษัทก่อน"}
                      buttonClassName={`${PICKER} ${redBox("contact")} ${redBox("contactPhone")}`}
                    />
                  </fieldset>
                  {redLine("contact")}
                  {redLine("contactPhone")}
                  {companyId && customerOptions.length === 0 && (
                    <p className="text-xs text-amber-600 mt-1">
                      บริษัทนี้ยังไม่มีผู้ติดต่อในระบบ
                    </p>
                  )}
                </div>
                <div>
                  <label className={LABEL}>ผู้ติดต่อเพิ่มเติม</label>
                  <fieldset disabled={!customerId} className="disabled:opacity-60">
                    <SearchableDropdown
                      options={customerOptions.filter(
                        (o) => o.value !== customerId && !additionalContacts.includes(o.value)
                      )}
                      value=""
                      onChange={(v) => {
                        if (v && v !== customerId && !additionalContacts.includes(v)) {
                          setAdditionalContacts((prev) => [...prev, v]);
                        }
                      }}
                      placeholder={customerId ? "เลือกผู้ติดต่อเพิ่ม..." : "เลือกผู้ติดต่อหลักก่อน"}
                      buttonClassName={PICKER}
                    />
                  </fieldset>
                  {additionalContacts.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      {additionalContacts.map((id) => {
                        const c = customers.find((r) => r.id === id);
                        return (
                          <span
                            key={id}
                            className="inline-flex items-center gap-1 bg-blue-50 text-blue-700 text-xs font-medium px-2.5 py-1 rounded-full border border-blue-200"
                          >
                            {c?.name || id}
                            {!locked && (
                              <button
                                type="button"
                                onClick={() => setAdditionalContacts((prev) => prev.filter((x) => x !== id))}
                                className="hover:text-red-500 transition text-blue-400"
                              >
                                ×
                              </button>
                            )}
                          </span>
                        );
                      })}
                    </div>
                  )}
                </div>
              </fieldset>
            </section>

            {/* ── วันที่ + ช่าง ───────────────────────────────────────────── */}
            <section id="job-section-info" className={SECTION}>
              <SectionHeading n={2}>ข้อมูลใบงาน</SectionHeading>
              <fieldset disabled={locked} className="space-y-3 disabled:opacity-60">
                {/* เลขที่ใบงาน — READ-ONLY, on purpose.
                    The number is not a field the admin owns: it is a claim on
                    `used_docnos`, the shared ledger quotations (QT…) and
                    billing (INV/BN/RC) draw from and which is never purged. A
                    typed number lands in that ledger verbatim, so one typo
                    burns a number another document family needed, and a number
                    the browser chose is a number two browsers can choose. So
                    the server mints it — and this block exists so the admin
                    can still SEE what the sheet will carry before he prints. */}
                <div>
                  <label className={LABEL}>เลขที่ใบงาน (JOB NO.)</label>
                  <div
                    data-testid="job-no"
                    className="w-full px-3 py-2 border border-gray-200 bg-gray-50 rounded-lg text-sm font-mono font-bold text-gray-800"
                  >
                    {jobNo || nextJobNoPreview || "—"}
                  </div>
                  <p className={`mt-1 ${HINT}`}>
                    {jobNo
                      ? "ระบบออกเลขที่นี้ให้แล้ว และแก้ไขไม่ได้ — เลขที่เดียวกันนี้อยู่บนกระดาษที่ช่างถือไป"
                      : nextJobNoPreview
                        ? "ตัวอย่างเลขที่ถัดไปของวันที่เลือก ระบบจะออกเลขที่จริงตอนกดบันทึก (ถ้ามีคนบันทึกก่อน ระบบจะเลื่อนไปเลขถัดไปให้เอง)"
                        : "ระบบจะออกเลขที่ให้อัตโนมัติตอนกดบันทึก"}
                  </p>
                </div>
                <div>
                  <label className={LABEL}>วันที่เข้าบริการ *</label>
                  {/* The red ring is on this wrapper: the DatePicker's own box has its classes inside the component. */}
                  <div data-testid="job-date-box" className={markText.has("jobDate") ? "rounded-lg ring-2 ring-red-300" : ""}>
                    <DatePicker
                      id="job-date"
                      className={DATE_INPUT}
                      selected={jobDate ? new Date(`${jobDate}T00:00:00`) : null}
                      onChange={(date) => setJobDate(date ? toLocalDateString(date) : "")}
                      placeholderText="เลือกวันที่"
                    />
                  </div>
                  {redLine("jobDate")}
                </div>
                <div>
                  <label className={LABEL}>ชื่อช่างผู้ปฏิบัติงาน (ไม่บังคับ)</label>
                  <input
                    id="job-technician"
                    className={INPUT}
                    value={technicianName}
                    onChange={(e) => setTechnicianName(e.target.value)}
                    placeholder="เว้นว่างไว้ก็ได้ — ให้ช่างเขียนชื่อเองบนกระดาษ"
                  />
                  <p className={`mt-1 ${HINT}`}>
                    ถ้าเว้นว่าง เอกสารที่พิมพ์ออกมาจะมี
                    <span className="font-semibold">เส้นบรรทัดว่าง</span>
                    ให้ช่างเขียนชื่อเองหน้างาน
                  </p>
                </div>
              </fieldset>
            </section>

            {/* ── เครื่อง ─────────────────────────────────────────────────── */}
            <section id="job-section-machines" className={SECTION}>
              <SectionHeading n={3} actions={<span className={HINT}>{picked.length} เครื่อง</span>}>
                เครื่องในใบงานนี้
              </SectionHeading>
              <fieldset disabled={locked} className="space-y-3 disabled:opacity-60">
                <div>
                  <label className={LABEL}>เพิ่มเครื่อง</label>
                  <fieldset disabled={!customerId || equipmentsLoading} className="disabled:opacity-60">
                    <SearchableDropdown
                      id="job-add-machine"
                      options={equipmentOptions}
                      value=""
                      onChange={addEquipment}
                      placeholder={
                        !customerId
                          ? "เลือกผู้ติดต่อก่อน"
                          : equipmentsLoading
                            ? "กำลังโหลดเครื่อง..."
                            : "เลือกเครื่องเพื่อเพิ่มลงในใบ..."
                      }
                      buttonClassName={`${PICKER} ${redBox("machines")}`}
                      noResultsAction={{ label: NEW_MACHINE_LABEL, onClick: openNewMachine }}
                    />
                  </fieldset>
                  {redLine("machines")}
                  {customerId && !equipmentsLoading && equipments.length === 0 && (
                    <p className="text-xs text-amber-600 mt-1">
                      ยังไม่มีเครื่องในระบบ กด “+ เครื่องใหม่” เพื่อเพิ่มได้เลย
                    </p>
                  )}
                  <NewMachineForm
                    draft={newMachine}
                    disabled={locked}
                    customerId={customerId}
                    customerName={customerName}
                    knownMachines={knownMachines}
                    pickedIds={pickedIds}
                    onOpen={() => openNewMachine()}
                    onClose={() => setNewMachine(null)}
                    onUseExisting={pickExistingMachine}
                    onCreated={onMachineCreated}
                    onLateError={(message) => showToast(message, "error")}
                  />
                </div>

                {picked.length === 0 ? (
                  <p className="text-sm text-gray-400 text-center py-4">
                    ยังไม่ได้เลือกเครื่อง
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {picked.map((p, idx) => (
                      <li
                        key={p.equipmentId}
                        id={`job-machine-${p.equipmentId}`}
                        tabIndex={-1}
                        className={`flex items-start gap-2 border border-gray-200 rounded-lg p-3 bg-gray-50/60 ${FOCUS_RING} ${redBox(`serial:${p.equipmentId}`)}`}
                      >
                        <span className="w-6 h-6 shrink-0 rounded-full bg-white border border-gray-300 text-xs font-bold text-gray-600 flex items-center justify-center">
                          {idx + 1}
                        </span>
                        <div className="flex-1 min-w-0">
                          <div className="text-sm font-semibold text-gray-800 break-words">
                            {p.productName || "(ไม่ทราบชื่อเครื่อง)"}
                          </div>
                          {/* Read-only, from customer_equipments. There is no
                              input for this anywhere on the page. */}
                          <div className="text-xs text-gray-500 font-mono mt-0.5">
                            หมายเลขเครื่อง: {p.serialNumber || "—"}
                          </div>
                          {redLine(`serial:${p.equipmentId}`)}
                          <label htmlFor={`job-work-note-${p.equipmentId}`} className={`${LABEL} mt-2`}>
                            งานที่ทำ (ไม่ใส่ก็ได้)
                          </label>
                          <textarea
                            id={`job-work-note-${p.equipmentId}`}
                            className={`${INPUT} resize-y ${noteProblems[idx] ? PROBLEM_BOX : ""}`}
                            rows={2}
                            maxLength={WORK_NOTE_MAX_CHARS}
                            value={p.workNote}
                            onChange={(e) => setWorkNote(p.equipmentId, e.target.value)}
                            aria-invalid={noteProblems[idx] ? true : undefined}
                            aria-describedby={`job-work-note-hint-${p.equipmentId}`}
                          />
                          <div className="flex items-start justify-between gap-2">
                            <p id={`job-work-note-hint-${p.equipmentId}`} className={HINT}>
                              เว้นว่างไว้ = เว้นที่ให้ช่างเขียนด้วยลายมือ
                            </p>
                            {p.workNote.length >= WORK_NOTE_COUNT_FROM && (
                              <span className={`${HINT} shrink-0`}>
                                {p.workNote.length}/{WORK_NOTE_MAX_CHARS}
                              </span>
                            )}
                          </div>
                          {noteProblems[idx] && (
                            <p className={PROBLEM_TEXT} data-testid={`work-note-error-${p.equipmentId}`}>
                              {noteProblems[idx]}
                            </p>
                          )}
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => moveEquipment(p.equipmentId, -1)}
                            disabled={idx === 0}
                            title="เลื่อนขึ้น"
                            className="p-1.5 text-gray-400 hover:text-gray-700 rounded hover:bg-white disabled:opacity-30"
                          >
                            ▲
                          </button>
                          <button
                            type="button"
                            onClick={() => moveEquipment(p.equipmentId, 1)}
                            disabled={idx === picked.length - 1}
                            title="เลื่อนลง"
                            className="p-1.5 text-gray-400 hover:text-gray-700 rounded hover:bg-white disabled:opacity-30"
                          >
                            ▼
                          </button>
                          <button
                            type="button"
                            onClick={() => removeEquipment(p.equipmentId)}
                            title="นำออกจากใบนี้"
                            className="p-1.5 text-gray-400 hover:text-red-500 rounded hover:bg-red-50"
                          >
                            ✕
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="text-xs text-gray-500 bg-gray-50 border border-gray-200 rounded-lg px-3 py-2">
                  ℹ️ ลำดับนี้คือลำดับที่พิมพ์บนกระดาษ — พิมพ์ซ้ำอีกครั้งก็จะเรียงเหมือนเดิม
                  หมายเลขเครื่องมาจากทะเบียนเครื่องของลูกค้าเสมอ เครื่องที่ยังไม่มีในทะเบียนให้กด “+ เครื่องใหม่”
                </p>
              </fieldset>
            </section>

            {/* What is still missing, each a jump to its box (step S.1). Part of the FORM, never of the paper (which is what the print and the PDF are made
                from); a locked sheet has nothing to fill in. */}
            {!locked && <MissingListBar idPrefix="job" problems={problems} onJump={jumpToProblem} />}
          </div>

          {/* ══ RIGHT: the A4 sheet — this is what gets printed ══
              The paper (JobSheetPaper, on the shared SheetPaper) draws its own
              A4 sheets, scaled to fit this column, so there is no white box
              round it here. It is the print root: พิมพ์ and Ctrl+P print it and
              nothing else, and ดาวน์โหลด PDF makes its image PDF.
              Below xl, in the แก้ไข view, the pane is moved off-screen and made invisible — NEVER display:none: the paper measures its own copy (its width, its
              rows' heights) to cut its sheets, and a box that is not laid out measures 0. Invisible also takes it out of the tab order and the reading. At xl
              and up the pane keeps its sticky scroll. */}
          <div
            id="job-preview-pane"
            className={`min-w-0 overflow-x-auto xl:sticky xl:top-[90px] xl:max-h-[calc(100vh-100px)] xl:overflow-y-auto rounded-sm ${
              view === "edit" ? "max-xl:fixed max-xl:-left-[10000px] max-xl:top-0 max-xl:w-[900px] max-xl:invisible" : ""
            }`}
          >
            {/* The click-to-jump and its hover hint are for a sheet that can still be edited: the paper carries the data-jump parts (`jumps`) and this wrapper reads
                them. A locked sheet (closed or cancelled) has neither. */}
            <div id="job-paper-live" className={locked ? "" : "job-preview-live"} onClick={locked ? undefined : onSheetClick}>
              <JobSheetPaper
                ref={paperRef}
                jobNo={jobNo}
                jobDate={jobDate}
                technicianName={technicianName}
                companyName={companyName}
                contacts={allContacts}
                machines={sheetMachines}
                profile={profile}
                status={status}
                jumps={!locked}
              />
            </div>
          </div>
        </div>

        <style>{`
          /* The parts of the paper that a click jumps from (a sheet that is not locked). Only under the live wrapper: a locked sheet and the PDF's own pictures never carry the hint. */
          .job-preview-live [data-jump] {
            cursor: pointer;
          }
          .job-preview-live [data-jump]:hover {
            outline: 2px dashed rgb(251 146 60 / 0.6);
            outline-offset: 2px;
          }
          /* Printing: the paper is the print root and is placed (absolute) against the nearest positioned ancestor. Below xl the pane is fixed and off-screen in the
             แก้ไข view (and sticky at xl) — and a print page is narrower than xl — so in print it is an ordinary box again, or the paper would land 10000px to the left
             of the page. (The quotation's page does the same.) */
          @media print {
            #job-preview-pane {
              position: static !important; left: auto !important; top: auto !important;
              width: auto !important; max-height: none !important; overflow: visible !important;
            }
          }
        `}</style>
      </div>

      <LeaveGuardModal
        show={showModal}
        documentLabel="ใบงานบริการ"
        saving={saving}
        saveDisabled={locked || blockers.length > 0 || longNoteAt >= 0}
        onSave={async () => {
          if (await save()) confirmLeave();
        }}
        onDiscard={confirmLeave}
        onCancel={cancelLeave}
      />
    </>
  );
}
