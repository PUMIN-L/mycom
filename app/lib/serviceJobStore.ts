import { query, withTransaction } from "./db";
import type { RowDataPacket, ResultSetHeader } from "mysql2";
import type { PoolConnection } from "mysql2/promise";
import { sanitizePlainText } from "./sanitizeHtml";
import { isValidDateString } from "./dateFormat";
import { normalizeWorkNote, ownWorkNote, workNoteProblem } from "./serviceJobNote";
import { serviceJobDocNoPrefixes, nextServiceJobDocNo } from "./serviceJobNumber";
import { SERVICE_JOB_STATUSES } from "./types";
import type {
  ServiceJob,
  ServiceJobEquipment,
  ServiceJobStatus,
  ServiceJobSummary,
  CustomEquipment,
} from "./types";

// ── ใบ Job — the printed service job sheet ───────────────────────────────────
//
// WHAT THIS IS. A job sheet is a piece of paper. The office fills it in from
// data the system already holds, the technician carries it to the customer's
// site, writes what he did on it BY HAND, and the customer signs it with a pen.
// The signed paper comes back and is filed in a folder. Nothing is scanned,
// uploaded or signed on a screen.
//
// The system therefore owns exactly two moments, and nothing in between:
//
//   ออกใบ  (createJob)   → the data that gets printed, under a job number.
//   ปิดงาน (completeJob) → the record that the visit HAPPENED, under that
//                          number: one `service_logs` row per machine on the
//                          sheet, and the linked appointment closed.
//
// ⚠️ THE RULE THAT IS EASIEST TO BREAK, AND WORST TO BREAK: history is written
//    ONLY by completeJob. A sheet that was printed and never taken is not a
//    visit. If issuing wrote history, the database would claim a machine was
//    serviced on a day nobody went — and NOTHING downstream could ever tell
//    that record apart from a true one. If you are here to "simplify" by
//    writing the logs at creation time: that is the bug, not the simplification.
//
// ⚠️ NOTHING HERE TOUCHES `customer_equipments.calibrationDate`. The work
//    description is handwriting on paper, or free text typed on closing; the
//    system cannot know whether the visit was a calibration or a five-minute
//    lamp check. Guessing would push the next calibration reminder out — i.e.
//    silence an alert that should ring, on a machine nobody has actually
//    calibrated.

export type {
  ServiceJob,
  ServiceJobEquipment,
  ServiceJobStatus,
  ServiceJobSummary,
} from "./types";
export { SERVICE_JOB_STATUSES } from "./types";

/** Anything the admin can fix by changing what he typed. Carries a THAI
 * message, which routes hand straight back as a 400 — the message is the UI. */
export class ServiceJobValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ServiceJobValidationError";
  }
}

/** A machine that belongs to a DIFFERENT customer. A job sheet is one visit to
 * one site, not a bundle of customers — the printed paper has one company name
 * and one signature block, so a second customer's machine on it is a document
 * that cannot be true. */
export class ServiceJobCustomerMismatchError extends ServiceJobValidationError {
  constructor(public readonly equipmentId: string) {
    super("เครื่องที่เลือกไม่ได้เป็นของลูกค้ารายนี้ ใบ Job หนึ่งใบใช้ได้กับลูกค้ารายเดียว");
    this.name = "ServiceJobCustomerMismatchError";
  }
}

/** The same machine twice on one sheet. `service_job_equipments`' composite
 * PRIMARY KEY (jobId, equipmentId) also refuses this at the database, so this
 * error exists to say WHICH machine in Thai rather than to be the only guard. */
export class ServiceJobDuplicateEquipmentError extends ServiceJobValidationError {
  constructor(public readonly equipmentId: string) {
    super("เครื่องนี้อยู่ในใบงานนี้แล้ว");
    this.name = "ServiceJobDuplicateEquipmentError";
  }
}

/** An edit/close/cancel/delete asked for on a sheet whose status forbids it. */
export class ServiceJobNotEditableError extends ServiceJobValidationError {
  constructor(message: string) {
    super(message);
    this.name = "ServiceJobNotEditableError";
  }
}

/** Every candidate number for the day was already owned by the ledger. Not a
 * validation problem — nothing the admin typed can fix it — so it is NOT a
 * ServiceJobValidationError and surfaces as a 500 the way any other broken
 * invariant does. */
export class ServiceJobDocNoExhaustedError extends Error {
  constructor(public readonly jobDate: string) {
    super(`no free job number left for ${jobDate}`);
    this.name = "ServiceJobDocNoExhaustedError";
  }
}

export interface ServiceJobInput {
  companyId?: string;
  customerId?: string;
  jobDate?: string;
  technicianName?: string;
  scheduleId?: string | null;
  workSummary?: string | null;
  /** In printed order. The first is line 1 on the paper. */
  equipmentIds?: string[];
  /** Manually typed equipment not registered in the system.
   *
   *  ⚠️ `undefined` and `[]` mean DIFFERENT things here. `undefined` is "this
   *  caller does not know about the column" and leaves it exactly as it is on
   *  an edit; `[]` is "there are no typed machines on this sheet" and clears
   *  it. The job-sheet page has no UI for typed machines and therefore sends
   *  neither key — if `undefined` were folded into `[]`, every save from that
   *  page would erase entries written by another caller.
   *
   *  There is deliberately NO `jobNo` on this interface. The number is minted
   *  by `claimJobNo` inside the transaction that writes the row and is never
   *  taken from a caller: `used_docnos` is one shared, never-purged ledger that
   *  quotations (`QT…`) and billing (`INV`/`BN`/`RC`) draw from too, so a
   *  caller-chosen string can burn a number belonging to another document
   *  family, and a number two browsers can both choose is not a document
   *  number. */
  customEquipments?: { productName?: string; serialNumber?: string }[];
  /** The people printed under the main contact ("ผู้ติดต่อเพิ่มเติม"), as customer
   *  ids in printed order. Since v71 they are saved with the sheet — before that
   *  they were on screen only, and a reopened sheet had lost them.
   *
   *  ⚠️ The same contract as `customEquipments`: `undefined` is "this caller does
   *  not know about them" and leaves the saved list exactly as it is on an edit;
   *  `[]` is "there is nobody under the main contact" and clears it. Blanks,
   *  repeats and the sheet's own main contact are dropped silently (the main
   *  contact prints once, at the top); more than MAX_ADDITIONAL_CONTACTS is
   *  refused rather than cut. Like the main contact, a person is not checked
   *  against the company — only that the customer exists. */
  additionalContactIds?: string[];
  /** "งานที่ทำ" typed per machine (v73), equipmentId → text.
   *
   *  ⚠️ The same contract again: `undefined` is "this caller does not know
   *  about notes" and leaves the saved ones exactly as they are on an edit (an
   *  older open tab must not erase them); a map is the FULL replacement for the
   *  sheet's machines — one missing from it gets an empty note. Notes of
   *  machines not on the sheet are ignored. A note over the limits
   *  (serviceJobNote.ts) is refused, never cut. */
  workNotes?: Record<string, string>;
}

export interface ListServiceJobsOptions {
  status?: string;
  customerId?: string;
  companyId?: string;
  /** Inclusive `YYYY-MM-DD` bounds on jobDate — the column is VARCHAR and
   * compares lexically, which is chronological for this shape. */
  fromDate?: string;
  toDate?: string;
  /** Matched against jobNo. */
  search?: string;
  limit?: number;
}

// One sheet is one site visit. The cap is a sanity bound on a payload, not a
// business rule — nobody services 200 machines in one trip, but a broken client
// can post 200 ids.
const MAX_EQUIPMENTS_PER_JOB = 50;
// The people under the main contact are lines on one A4 paper, each a line of the
// customer's block — a sanity bound like the one above, not a business rule.
const MAX_ADDITIONAL_CONTACTS = 20;
const LIST_SAFETY_LIMIT = 500;
// How many numbers the mint may step past before giving up (see claimJobNo).
const MAX_DOCNO_ATTEMPTS = 50;

const text = (value: unknown, max: number): string =>
  sanitizePlainText(value == null ? "" : String(value)).trim().substring(0, max);

function clampListLimit(limit: number | undefined): number {
  if (limit == null || !Number.isFinite(limit)) return LIST_SAFETY_LIMIT;
  return Math.min(Math.max(Math.floor(limit), 1), LIST_SAFETY_LIMIT);
}

// ── Reads ────────────────────────────────────────────────────────────────────

// `scheduleId` is a plain id with NO foreign key (see db.ts v38), so the linked
// appointment can be deleted out from under a sheet that has already been
// printed. This LEFT JOIN is how that stays a normal state instead of a broken
// page: `linkedScheduleId` simply comes back NULL and the sheet reads, prints
// and closes exactly as before.
const JOB_SELECT = `
  SELECT j.*, c.name AS customerName, co.name AS companyName,
         s.id AS linkedScheduleId
  FROM service_jobs j
  LEFT JOIN customers c ON j.customerId = c.id
  LEFT JOIN companies co ON j.companyId = co.id
  LEFT JOIN service_schedules s ON s.id = j.scheduleId`;

// Names and serials are read LIVE from customer_equipments and never copied
// onto the job rows: the serial number on the paper must be the one the system
// holds for that unit — that is the entire reason the admin is not allowed to
// type it. LEFT JOIN so a machine row that has gone missing degrades to nulls
// instead of silently dropping a line the printed sheet actually had.
const JOB_EQUIPMENT_SELECT = `
  SELECT sje.equipmentId, sje.sortOrder, sje.workNote,
         e.serialNumber, e.warrantyEndDate, e.customerId,
         COALESCE(NULLIF(e.productName, ''), p.title_th) AS productName,
         sl.resultDetails AS workDone
  FROM service_job_equipments sje
  LEFT JOIN service_logs sl ON sl.jobId = sje.jobId AND sl.equipmentId = sje.equipmentId
  LEFT JOIN customer_equipments e ON sje.equipmentId = e.id
  LEFT JOIN products p ON e.productId = p.id`;

// The people under the main contact, in printed order. Only their ids come out of
// here: the name and phone on the paper are read live from `customers`, exactly
// as the main contact's are. The JOIN drops an id whose customer is gone (nobody
// can delete one that is listed — see DELETE /api/customers/[id] — but a sheet
// must never fail to open over a dangling id). `customerId` breaks a tie in
// `sortOrder` so two reads can never disagree on the order.
const JOB_CONTACT_SELECT = `
  SELECT sjc.customerId
  FROM service_job_contacts sjc
  JOIN customers c ON c.id = sjc.customerId
  WHERE sjc.jobId = ?
  ORDER BY sjc.sortOrder ASC, sjc.customerId ASC`;

function rowToJob(
  row: RowDataPacket,
  equipments: ServiceJobEquipment[],
  additionalContactIds: string[]
): ServiceJob {
  let customEquipments: CustomEquipment[] = [];
  try {
    const raw = row.customEquipments;
    if (typeof raw === "string") customEquipments = JSON.parse(raw);
    else if (Array.isArray(raw)) customEquipments = raw;
  } catch { /* malformed JSON — treat as empty */ }
  return {
    id: String(row.id),
    jobNo: row.jobNo ?? "",
    companyId: row.companyId ?? "",
    customerId: row.customerId ?? "",
    jobDate: row.jobDate ?? "",
    technicianName: row.technicianName ?? "",
    scheduleId: row.scheduleId ?? null,
    status: normalizeStatus(row.status),
    workSummary: row.workSummary ?? null,
    completedAt: row.completedAt ?? null,
    createdAt: row.createdAt ?? "",
    equipments,
    customEquipments,
    additionalContactIds,
    customerName: row.customerName ?? null,
    companyName: row.companyName ?? null,
    scheduleExists: row.linkedScheduleId != null,
  };
}

function normalizeStatus(value: unknown): ServiceJobStatus {
  const s = String(value ?? "");
  return (SERVICE_JOB_STATUSES as readonly string[]).includes(s)
    ? (s as ServiceJobStatus)
    : "issued";
}

function rowToEquipment(row: RowDataPacket): ServiceJobEquipment {
  return {
    equipmentId: String(row.equipmentId),
    sortOrder: Number(row.sortOrder ?? 0),
    workNote: String(row.workNote ?? ""),
    workDone: row.workDone == null ? null : String(row.workDone),
    productName: row.productName ?? null,
    serialNumber: row.serialNumber ?? null,
    warrantyEndDate: row.warrantyEndDate ?? null,
  };
}

function rowToSummary(row: RowDataPacket): ServiceJobSummary {
  return {
    id: String(row.id),
    jobNo: row.jobNo ?? "",
    companyId: row.companyId ?? "",
    customerId: row.customerId ?? "",
    jobDate: row.jobDate ?? "",
    technicianName: row.technicianName ?? "",
    status: normalizeStatus(row.status),
    completedAt: row.completedAt ?? null,
    createdAt: row.createdAt ?? "",
    equipmentCount: Number(row.equipmentCount ?? 0),
    customerName: row.customerName ?? null,
    companyName: row.companyName ?? null,
    // Only the one-machine list selects it.
    ...(row.workDone === undefined ? {} : { workDone: row.workDone === null ? null : String(row.workDone) }),
  };
}

/** Machines on a sheet, in printed order — so a reprint next year lists them
 * exactly as the copy the customer signed. */
async function readEquipments(jobId: string): Promise<ServiceJobEquipment[]> {
  const [rows] = await query<RowDataPacket[]>(
    `${JOB_EQUIPMENT_SELECT} WHERE sje.jobId = ? ORDER BY sje.sortOrder ASC, sje.equipmentId ASC`,
    [jobId]
  );
  return rows.map(rowToEquipment);
}

/** The people under the main contact, as customer ids in printed order.
 *
 * Leaves out an id equal to the sheet's own main contact. An edit by a caller
 * that sent no list (it never touches them) may have made one of the saved
 * people the main contact; printing that person twice — as the main contact and
 * again under it — is a paper that cannot be right. */
async function readContacts(jobId: string, mainCustomerId: string): Promise<string[]> {
  const [rows] = await query<RowDataPacket[]>(JOB_CONTACT_SELECT, [jobId]);
  return rows.map((row) => String(row.customerId)).filter((id) => id !== mainCustomerId);
}

export async function getJob(id: string): Promise<ServiceJob | null> {
  const [rows] = await query<RowDataPacket[]>(`${JOB_SELECT} WHERE j.id = ?`, [id]);
  if (rows.length === 0) return null;
  const jobId = String(rows[0].id);
  // Two independent reads of the same sheet — asked together, not one after the other.
  const [equipments, additionalContactIds] = await Promise.all([
    readEquipments(jobId),
    readContacts(jobId, String(rows[0].customerId ?? "")),
  ]);
  return rowToJob(rows[0], equipments, additionalContactIds);
}

// `equipmentCount` as a correlated subquery keeps this ONE statement with no
// GROUP BY, so adding a filter below can never silently change the count.
const jobSummarySelect = (extraColumns = "") => `
  SELECT j.id, j.jobNo, j.companyId, j.customerId, j.jobDate, j.technicianName,
         j.status, j.completedAt, j.createdAt,
         c.name AS customerName, co.name AS companyName,
         (SELECT COUNT(*) FROM service_job_equipments sje WHERE sje.jobId = j.id)
           AS equipmentCount${extraColumns}
  FROM service_jobs j
  LEFT JOIN customers c ON j.customerId = c.id
  LEFT JOIN companies co ON j.companyId = co.id`;

/**
 * Issued sheets, newest first.
 *
 * ⚠️ ORDER BY createdAt, NEVER by jobNo. A job number embeds the date as DDMMYY,
 * which does not sort chronologically as text ("050926" < "060826"). The same
 * warning governs quotation and billing numbers — see quotationNumber.ts.
 */
export async function listJobs(
  options: ListServiceJobsOptions = {}
): Promise<ServiceJobSummary[]> {
  const where: string[] = [];
  const params: string[] = [];

  const status = String(options.status ?? "").trim();
  if (status && (SERVICE_JOB_STATUSES as readonly string[]).includes(status)) {
    where.push("j.status = ?");
    params.push(status);
  }
  const customerId = String(options.customerId ?? "").trim();
  if (customerId) {
    where.push("j.customerId = ?");
    params.push(customerId);
  }
  const companyId = String(options.companyId ?? "").trim();
  if (companyId) {
    where.push("j.companyId = ?");
    params.push(companyId);
  }
  // Lexical comparison on a VARCHAR "YYYY-MM-DD" column IS chronological —
  // which is exactly why every date in this app is stored in that shape.
  const fromDate = String(options.fromDate ?? "").trim();
  if (fromDate && isValidDateString(fromDate)) {
    where.push("j.jobDate >= ?");
    params.push(fromDate);
  }
  const toDate = String(options.toDate ?? "").trim();
  if (toDate && isValidDateString(toDate)) {
    where.push("j.jobDate <= ?");
    params.push(toDate);
  }
  const search = String(options.search ?? "").trim().slice(0, 100);
  if (search) {
    // `!` as the LIKE escape char, not the default backslash, whose meaning
    // depends on the NO_BACKSLASH_ESCAPES sql_mode.
    where.push("LOWER(j.jobNo) LIKE ? ESCAPE '!'");
    params.push(`%${search.toLowerCase().replace(/[!%_]/g, (ch) => `!${ch}`)}%`);
  }

  const sql =
    jobSummarySelect() +
    (where.length > 0 ? ` WHERE ${where.join(" AND ")}` : "") +
    ` ORDER BY j.createdAt DESC LIMIT ${clampListLimit(options.limit)}`;
  const [rows] =
    params.length > 0
      ? await query<RowDataPacket[]>(sql, params)
      : await query<RowDataPacket[]>(sql);
  return rows.map(rowToSummary);
}

/**
 * Every job sheet this machine has ever been on, newest first — the service
 * history of one unit, which is the whole reason the sheet exists. `workDone`
 * is what was recorded for THIS machine when that sheet was closed.
 *
 * Includes sheets that are still `issued`. They are NOT evidence of a visit
 * (only `completed` is), so a caller rendering history must show the status
 * beside each row rather than treating the list as "times we went".
 */
export async function listJobsForEquipment(
  equipmentId: string
): Promise<ServiceJobSummary[]> {
  const [rows] = await query<RowDataPacket[]>(
    `${jobSummarySelect(", sl.resultDetails AS workDone")}
     JOIN service_job_equipments sjel ON sjel.jobId = j.id
     LEFT JOIN service_logs sl ON sl.jobId = j.id AND sl.equipmentId = sjel.equipmentId
     WHERE sjel.equipmentId = ?
     ORDER BY j.createdAt DESC
     LIMIT ${LIST_SAFETY_LIMIT}`,
    [equipmentId]
  );
  return rows.map(rowToSummary);
}

// ── Validation ───────────────────────────────────────────────────────────────

/** A per-machine map (equipmentId → text) as it came in, or `undefined` when it is not a map. */
function asTextMap(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

/** The text of each machine of `equipmentIds`, in that order ("" = none). One over the limits is refused in Thai — not `text()`: that one cuts. */
function machineTexts(map: Record<string, unknown>, equipmentIds: string[]): string[] {
  return equipmentIds.map((equipmentId, index) => {
    const raw = ownWorkNote(map, equipmentId);
    const note = normalizeWorkNote(sanitizePlainText(typeof raw === "string" ? raw : ""));
    const problem = workNoteProblem(note, index + 1);
    if (problem) throw new ServiceJobValidationError(problem);
    return note;
  });
}

interface NormalizedInput {
  companyId: string;
  customerId: string;
  jobDate: string;
  technicianName: string;
  scheduleId: string | null;
  workSummary: string | null;
  equipmentIds: string[];
  /** undefined = the caller said nothing about typed machines (leave the
   *  column alone on an edit); an array = the full replacement list. */
  customEquipments: CustomEquipment[] | undefined;
  /** undefined = the caller said nothing about the people under the main
   *  contact (leave the saved list alone on an edit); an array = the full
   *  replacement list, cleaned: no blanks, no repeats, no main contact. */
  additionalContactIds: string[] | undefined;
  /** undefined = leave the saved notes alone; else one per `equipmentIds`,
   *  same order ("" = none). */
  workNotes: string[] | undefined;
}

function normalizeInput(input: ServiceJobInput): NormalizedInput {
  const companyId = text(input.companyId, 255);
  const customerId = text(input.customerId, 255);
  const jobDate = text(input.jobDate, 20);

  if (!companyId) throw new ServiceJobValidationError("กรุณาเลือกบริษัทลูกค้า");
  if (!customerId) throw new ServiceJobValidationError("กรุณาเลือกผู้ติดต่อ");
  if (!jobDate || !isValidDateString(jobDate)) {
    throw new ServiceJobValidationError("กรุณาระบุวันที่ให้ถูกต้อง (YYYY-MM-DD)");
  }

  const rawIds = Array.isArray(input.equipmentIds) ? input.equipmentIds : [];
  const equipmentIds: string[] = [];
  for (const raw of rawIds) {
    const equipmentId = text(raw, 36);
    if (!equipmentId) continue;
    // The composite PRIMARY KEY would refuse this anyway; saying so in Thai,
    // naming the machine, is friendlier than a duplicate-key 500.
    if (equipmentIds.includes(equipmentId)) {
      throw new ServiceJobDuplicateEquipmentError(equipmentId);
    }
    equipmentIds.push(equipmentId);
  }

  // Parse custom (manually typed) equipment entries. A caller that sends no
  // `customEquipments` key at all keeps `undefined` here — see the interface.
  let customEquipments: CustomEquipment[] | undefined;
  if (input.customEquipments !== undefined) {
    const rawCustom = Array.isArray(input.customEquipments) ? input.customEquipments : [];
    customEquipments = [];
    for (const raw of rawCustom) {
      const productName = text(raw?.productName, 255);
      const serialNumber = text(raw?.serialNumber, 255);
      if (!productName && !serialNumber) continue; // skip fully empty entries
      customEquipments.push({ productName: productName || "", serialNumber: serialNumber || "" });
    }
  }
  const customCount = customEquipments?.length ?? 0;

  if (equipmentIds.length === 0 && customCount === 0) {
    throw new ServiceJobValidationError("กรุณาเลือกหรือเพิ่มเครื่องอย่างน้อย 1 เครื่อง");
  }
  if (equipmentIds.length + customCount > MAX_EQUIPMENTS_PER_JOB) {
    throw new ServiceJobValidationError(
      `ใบงานบริการหนึ่งใบใส่เครื่องได้ไม่เกิน ${MAX_EQUIPMENTS_PER_JOB} เครื่อง`
    );
  }

  // The people under the main contact. As for `customEquipments`, a caller that
  // sends no key at all keeps `undefined` here — see the interface. Repeats and
  // the main contact are dropped without a word (the composite key would refuse
  // a repeat anyway, and the main contact prints once, at the top), but a list
  // that is simply too long is refused: cutting it would print a sheet that
  // quietly leaves somebody off.
  let additionalContactIds: string[] | undefined;
  if (input.additionalContactIds !== undefined) {
    const rawContacts = Array.isArray(input.additionalContactIds) ? input.additionalContactIds : [];
    const seen = new Set<string>([customerId]);
    additionalContactIds = [];
    for (const raw of rawContacts) {
      const contactId = text(raw, 255);
      if (!contactId || seen.has(contactId)) continue;
      seen.add(contactId);
      additionalContactIds.push(contactId);
      // Counted as they are kept, so a huge payload is refused at the 21st
      // person instead of being walked to the end first.
      if (additionalContactIds.length > MAX_ADDITIONAL_CONTACTS) {
        throw new ServiceJobValidationError(
          `ใบงานบริการหนึ่งใบใส่ผู้ติดต่อเพิ่มเติมได้ไม่เกิน ${MAX_ADDITIONAL_CONTACTS} คน`
        );
      }
    }
  }

  // Anything that is not a map reads as no key at all: it must not erase what
  // is saved.
  const noteMap = asTextMap(input.workNotes);
  const workNotes = noteMap && machineTexts(noteMap, equipmentIds);

  return {
    companyId,
    customerId,
    jobDate,
    technicianName: text(input.technicianName, 255),
    scheduleId: text(input.scheduleId, 36) || null,
    workSummary:
      input.workSummary === undefined || input.workSummary === null
        ? null
        : text(input.workSummary, 10000),
    equipmentIds,
    customEquipments,
    additionalContactIds,
    workNotes,
  };
}

/**
 * Every machine on the sheet must exist. We no longer restrict machines to
 * the sheet's customer, allowing borrowing/picking any machine in the system.
 *
 * Runs on the TRANSACTION's connection, so the check and the rows it authorises
 * are one atomic read-then-write rather than a check against a snapshot some
 * other statement may already have moved on from.
 */
async function assertEquipmentsExist(
  conn: PoolConnection,
  equipmentIds: string[]
): Promise<void> {
  const placeholders = equipmentIds.map(() => "?").join(", ");
  const [rows] = await conn.query<RowDataPacket[]>(
    `SELECT id, customerId FROM customer_equipments WHERE id IN (${placeholders})`,
    equipmentIds
  );
  const validIds = new Set<string>();
  for (const row of rows) validIds.add(String(row.id));
  for (const equipmentId of equipmentIds) {
    if (!validIds.has(equipmentId)) {
      throw new ServiceJobValidationError("ไม่พบเครื่องที่เลือกในระบบ");
    }
  }
}

/**
 * Every person under the main contact must be a customer that exists — the same
 * "read, then write on the same connection" as `assertEquipmentsExist`. Only
 * existence is asked, not the company: the main contact is not checked against
 * the company either, and a sheet for one site may well name a person who works
 * for the firm that pays.
 *
 * Runs BEFORE the number is claimed, so a refused sheet burns none.
 */
async function assertContactsExist(
  conn: PoolConnection,
  contactIds: string[]
): Promise<void> {
  const placeholders = contactIds.map(() => "?").join(", ");
  const [rows] = await conn.query<RowDataPacket[]>(
    `SELECT id FROM customers WHERE id IN (${placeholders})`,
    contactIds
  );
  const validIds = new Set<string>();
  for (const row of rows) validIds.add(String(row.id));
  for (const contactId of contactIds) {
    if (!validIds.has(contactId)) {
      throw new ServiceJobValidationError("ไม่พบผู้ติดต่อเพิ่มเติมที่เลือกในระบบ");
    }
  }
}

// ── Document number ──────────────────────────────────────────────────────────

const LEDGER_SCAN_SQL =
  "SELECT docNo FROM used_docnos WHERE docNo LIKE ? ESCAPE '\\\\'";

/** The LIKE argument for one prefix, with the wildcards in it escaped. */
const ledgerLikeArg = (prefix: string) =>
  `${prefix.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/**
 * Every number the ledger already owns under this day's job prefixes.
 *
 * NOT windowed by date. `used_docnos` is never purged, so it still owns every
 * number ever issued, and a 7-day window cannot see a number a colliding date
 * shape parked under this prefix in another year — minting from one hands back
 * a number the PRIMARY KEY then refuses.
 *
 * `run` is the connection to read on: the transaction's own inside claimJobNo,
 * the pool for the read-only preview.
 */
async function readTakenJobNos(
  run: (sql: string, params: unknown[]) => Promise<[RowDataPacket[], unknown]>,
  jobDate: string
): Promise<Set<string>> {
  const taken = new Set<string>();
  for (const prefix of serviceJobDocNoPrefixes(jobDate)) {
    const [rows] = await run(LEDGER_SCAN_SQL, [ledgerLikeArg(prefix)]);
    for (const row of rows) taken.add(String(row.docNo));
  }
  return taken;
}

/**
 * The number a sheet issued for `jobDate` WOULD get, for showing on screen
 * before it is saved.
 *
 * ⚠️ THIS RESERVES NOTHING. It is a SELECT on the pool with no transaction
 * behind it, so between this answer and the save another admin may claim it
 * and `claimJobNo` will hand this sheet the next one instead. It exists so the
 * admin can see roughly what number he is about to print, and every caller
 * must present it as an estimate — never write it onto a document, and never
 * send it back as the number to use.
 */
export async function peekNextJobNo(jobDate: string): Promise<string> {
  const date = text(jobDate, 20);
  if (!date || !isValidDateString(date)) {
    throw new ServiceJobValidationError("กรุณาระบุวันที่ให้ถูกต้อง (YYYY-MM-DD)");
  }
  const taken = await readTakenJobNos(
    (sql, params) => query<RowDataPacket[]>(sql, params),
    date
  );
  return nextServiceJobDocNo(date, Array.from(taken));
}

/**
 * Claim `<DDMMYY>-NN` from the SHARED `used_docnos` ledger — the same
 * register quotations and billing documents use, so all three document families
 * are kept apart by one PRIMARY KEY instead of three hopeful conventions.
 * (`quotationId` is that ledger's owner column whatever kind of document owns
 * the number; billing already stores its own ids there.)
 *
 * THE NUMBER IS DECIDED BY AN INSERT, NEVER BY A SELECT. Reading the ledger and
 * trusting what it said lets two admins clicking บันทึก at the same instant both
 * "win" the same number: TiDB takes no gap lock on a row that does not exist
 * yet, so even `SELECT … FOR UPDATE` before the insert is a no-op for a brand
 * new number. The PRIMARY KEY is the only arbiter that always holds — so the
 * loser here gets `ER_DUP_ENTRY`, steps PAST that number and tries the next
 * one, and comes away with a number of his own instead of an error telling him
 * to go and invent one himself. Identical reasoning to saveQuotationAtomic.
 *
 * THIS IS THE ONLY PLACE A JOB NUMBER IS DECIDED. Nothing off the wire reaches
 * it: the number a sheet carries is a function of its own jobDate and the
 * ledger, never of anything a browser typed.
 */
async function claimJobNo(
  conn: PoolConnection,
  jobId: string,
  jobDate: string,
  now: string
): Promise<string> {
  // Read on the transaction's own connection (the pool is a different session).
  const taken = await readTakenJobNos(
    (sql, params) => conn.query<RowDataPacket[]>(sql, params),
    jobDate
  );

  for (let attempt = 0; attempt < MAX_DOCNO_ATTEMPTS; attempt++) {
    // nextServiceJobDocNo already refuses to return anything in `taken`, so
    // each pass proposes a number strictly further along the day's sequence.
    const candidate = nextServiceJobDocNo(jobDate, Array.from(taken));
    try {
      await conn.query(
        "INSERT INTO used_docnos (docNo, quotationId, createdAt) VALUES (?, ?, ?)",
        [candidate, jobId, now]
      );
      return candidate;
    } catch (err) {
      if ((err as { code?: string })?.code !== "ER_DUP_ENTRY") throw err;
      // Someone claimed it between our read and our insert. Their number, not
      // ours — remember it and take the next free one.
      taken.add(candidate);
    }
  }
  throw new ServiceJobDocNoExhaustedError(jobDate);
}

// ── Writes ───────────────────────────────────────────────────────────────────

const INSERT_JOB_EQUIPMENTS_SQL = `
  INSERT INTO service_job_equipments (jobId, equipmentId, sortOrder)
  VALUES {VALUES}
  ON DUPLICATE KEY UPDATE sortOrder = VALUES(sortOrder)`;

// Used only when the caller sent notes: without them the statement above must
// not name `workNote`, or an edit would blank what is saved.
const INSERT_JOB_EQUIPMENTS_WITH_NOTES_SQL = `
  INSERT INTO service_job_equipments (jobId, equipmentId, sortOrder, workNote)
  VALUES {VALUES}
  ON DUPLICATE KEY UPDATE sortOrder = VALUES(sortOrder), workNote = VALUES(workNote)`;

/** One multi-row INSERT, so the machine list can never land half-written.
 * `ON DUPLICATE KEY UPDATE` keeps it re-runnable: withTransaction may replay
 * this whole callback after a dropped connection. */
async function writeEquipments(
  conn: PoolConnection,
  jobId: string,
  equipmentIds: string[],
  workNotes: string[] | undefined
): Promise<void> {
  const values = equipmentIds.map(() => (workNotes ? "(?, ?, ?, ?)" : "(?, ?, ?)")).join(", ");
  const params: (string | number | null)[] = [];
  equipmentIds.forEach((equipmentId, index) => {
    params.push(jobId, equipmentId, index);
    if (workNotes) params.push(workNotes[index] || null);
  });
  const sql = workNotes ? INSERT_JOB_EQUIPMENTS_WITH_NOTES_SQL : INSERT_JOB_EQUIPMENTS_SQL;
  await conn.query(sql.replace("{VALUES}", values), params);
}

const INSERT_JOB_CONTACTS_SQL = `
  INSERT INTO service_job_contacts (jobId, customerId, sortOrder)
  VALUES {VALUES}
  ON DUPLICATE KEY UPDATE sortOrder = VALUES(sortOrder)`;

/** The people under the main contact, in printed order — one multi-row INSERT,
 * re-runnable for the same reason as `writeEquipments`: withTransaction may
 * replay this whole callback, and a replay must land on the same list. */
async function writeContacts(
  conn: PoolConnection,
  jobId: string,
  contactIds: string[]
): Promise<void> {
  const values = contactIds.map(() => "(?, ?, ?)").join(", ");
  const params: (string | number)[] = [];
  contactIds.forEach((contactId, index) => {
    params.push(jobId, contactId, index);
  });
  await conn.query(INSERT_JOB_CONTACTS_SQL.replace("{VALUES}", values), params);
}

/**
 * Issue a sheet: reserve its number and write it with its machines, atomically.
 *
 * ⚠️ The id and timestamp are minted INSIDE the callback. `withTransaction`
 * replays its callback up to 3 times after a transient connection loss, and an
 * id minted outside would make the replay claim a SECOND number for what the
 * caller sees as one save.
 *
 * Writes NO history — see the header. Status starts `issued`.
 */
export async function createJob(input: ServiceJobInput): Promise<ServiceJob> {
  const data = normalizeInput(input);

  const jobId = await withTransaction(async (conn) => {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();

    if (data.equipmentIds.length > 0) {
      await assertEquipmentsExist(conn, data.equipmentIds);
    }
    if (data.additionalContactIds && data.additionalContactIds.length > 0) {
      await assertContactsExist(conn, data.additionalContactIds);
    }

    // The number is ALWAYS minted here, from the sheet's own jobDate. There is
    // no caller-supplied alternative, by design: a caller-chosen string is
    // written into a ledger shared with quotations and billing, under whatever
    // date prefix the caller felt like, and `used_docnos` is never purged — so
    // one typo permanently burns a number another document family was going to
    // need. See the note on ServiceJobInput.
    const jobNo = await claimJobNo(conn, id, data.jobDate, now);

    await conn.query(
      `INSERT INTO service_jobs
         (id, jobNo, companyId, customerId, jobDate, technicianName, scheduleId,
          status, workSummary, customEquipments, completedAt, createdAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'issued', ?, ?, NULL, ?)`,
      [
        id,
        jobNo,
        data.companyId,
        data.customerId,
        data.jobDate,
        data.technicianName,
        data.scheduleId,
        data.workSummary,
        data.customEquipments && data.customEquipments.length > 0
          ? JSON.stringify(data.customEquipments)
          : null,
        now,
      ]
    );
    if (data.equipmentIds.length > 0) {
      await writeEquipments(conn, id, data.equipmentIds, data.workNotes);
    }
    if (data.additionalContactIds && data.additionalContactIds.length > 0) {
      await writeContacts(conn, id, data.additionalContactIds);
    }
    return id;
  });

  // Read back what was actually persisted (joined names, live serials) instead
  // of echoing the caller's input back at him.
  return (await getJob(jobId))!;
}

/**
 * Edit a sheet that has NOT been closed yet.
 *
 * `jobNo` is never rewritten: the number is on paper that may already be in a
 * technician's bag, and it is the handle the office uses when that paper comes
 * back. A `completed` sheet is history and a `cancelled` one is closed — both
 * refuse edits in Thai rather than quietly rewriting a record of the past.
 */
export async function updateJob(
  id: string,
  input: ServiceJobInput
): Promise<ServiceJob | null> {
  const data = normalizeInput(input);

  const found = await withTransaction(async (conn) => {
    const [rows] = await conn.query<RowDataPacket[]>(
      "SELECT id, status FROM service_jobs WHERE id = ? FOR UPDATE",
      [id]
    );
    if (rows.length === 0) return false;
    const status = normalizeStatus(rows[0].status);
    if (status !== "issued") {
      throw new ServiceJobNotEditableError(
        status === "completed"
          ? "ใบงานที่ปิดแล้วแก้ไขไม่ได้ เพราะถูกบันทึกเป็นประวัติการเข้าบริการแล้ว"
          : "ใบงานที่ยกเลิกแล้วแก้ไขไม่ได้"
      );
    }

    if (data.equipmentIds.length > 0) {
      await assertEquipmentsExist(conn, data.equipmentIds);
    }
    if (data.additionalContactIds && data.additionalContactIds.length > 0) {
      await assertContactsExist(conn, data.additionalContactIds);
    }

    // `customEquipments` is only rewritten when the caller actually sent the
    // key. A caller that knows nothing about typed machines (the job-sheet
    // page has no UI for them) must not blank the column on every edit —
    // that is data loss with a 200 on it.
    const rewriteCustom = data.customEquipments !== undefined;
    await conn.query(
      `UPDATE service_jobs SET
         companyId = ?, customerId = ?, jobDate = ?, technicianName = ?,
         scheduleId = ?, workSummary = ?${rewriteCustom ? ", customEquipments = ?" : ""}
       WHERE id = ?`,
      [
        data.companyId,
        data.customerId,
        data.jobDate,
        data.technicianName,
        data.scheduleId,
        data.workSummary,
        ...(rewriteCustom
          ? [
              data.customEquipments!.length > 0
                ? JSON.stringify(data.customEquipments)
                : null,
            ]
          : []),
        id,
      ]
    );
    // Drop the machines that are no longer on the sheet, then upsert the rest
    // with their new print order. Both halves are idempotent, so a replayed
    // callback lands on the same final list.
    if (data.equipmentIds.length > 0) {
      const placeholders = data.equipmentIds.map(() => "?").join(", ");
      await conn.query(
        `DELETE FROM service_job_equipments
         WHERE jobId = ? AND equipmentId NOT IN (${placeholders})`,
        [id, ...data.equipmentIds]
      );
      await writeEquipments(conn, id, data.equipmentIds, data.workNotes);
    } else {
      // No system equipment — remove all
      await conn.query("DELETE FROM service_job_equipments WHERE jobId = ?", [id]);
    }
    // The people under the main contact, only when the caller sent the key — as
    // for `customEquipments` above, a caller that knows nothing about them must
    // not empty the list on every edit. Same two idempotent halves as the
    // machines: drop whoever is no longer on the sheet, then upsert the rest
    // with their new print order.
    if (data.additionalContactIds !== undefined) {
      if (data.additionalContactIds.length > 0) {
        const placeholders = data.additionalContactIds.map(() => "?").join(", ");
        await conn.query(
          `DELETE FROM service_job_contacts
           WHERE jobId = ? AND customerId NOT IN (${placeholders})`,
          [id, ...data.additionalContactIds]
        );
        await writeContacts(conn, id, data.additionalContactIds);
      } else {
        await conn.query("DELETE FROM service_job_contacts WHERE jobId = ?", [id]);
      }
    }
    return true;
  });

  return found ? getJob(id) : null;
}

/**
 * ปิดงาน — the signed paper is back in the office.
 *
 * THIS IS THE ONLY FUNCTION THAT WRITES SERVICE HISTORY, and it does the whole
 * thing in ONE transaction:
 *   • `status` → `completed` + `completedAt`
 *   • one `service_logs` row PER MACHINE on the sheet, with
 *     `serviceReportNumber` = `jobNo` — the meaning that column has been
 *     waiting for since add-crm-service-tracking created it — and in
 *     `resultDetails` the work done on that machine: with `results`
 *     (equipmentId → text) exactly that text, "" when the machine is missing
 *     from it; without (an older tab, or a dialog that could not load the
 *     machines) `workSummary` if given, else the machine's own `workNote`.
 *     A text over the limits of serviceJobNote.ts is refused before anything
 *     is written. `workNote` itself is never changed: a reprint of the sheet
 *     must match the paper the customer signed.
 *   • the linked appointment closed, IF it still exists
 *
 * CLOSING TWICE WRITES NOTHING THE SECOND TIME. Three independent guards, in
 * order: the row is read `FOR UPDATE`; the status flip is `WHERE status =
 * 'issued'` and a zero-row result means someone else already closed it, so the
 * logs are skipped; and `service_logs` carries a UNIQUE (jobId, equipmentId).
 * The first two also make the callback safe to REPLAY, which withTransaction
 * does up to 3 times on a dropped connection — and every UUID here is minted
 * inside the callback for the same reason.
 *
 * `alreadyClosed: true` on the answer = this call wrote nothing because the sheet
 * was closed before it — so whatever texts it carried were not recorded, unless
 * they are the ones already there (a retry after a lost answer).
 */
export async function completeJob(
  id: string,
  options: { workSummary?: string | null; results?: Record<string, string> } = {}
): Promise<(ServiceJob & { alreadyClosed?: true }) | null> {
  const results = asTextMap(options.results);
  const workSummary =
    options.workSummary === undefined || options.workSummary === null
      ? null
      : text(options.workSummary, 10000);

  const outcome = await withTransaction(async (conn) => {
    const now = new Date().toISOString();

    const [jobRows] = await conn.query<RowDataPacket[]>(
      "SELECT id, jobNo, jobDate, status, scheduleId FROM service_jobs WHERE id = ? FOR UPDATE",
      [id]
    );
    if (jobRows.length === 0) return "missing";
    const job = jobRows[0];
    const status = normalizeStatus(job.status);
    if (status === "cancelled") {
      throw new ServiceJobNotEditableError("ใบงานที่ยกเลิกแล้วปิดงานไม่ได้");
    }
    // Already closed: return WITHOUT touching service_logs. A second set of
    // logs would be a second visit that never happened.
    if (status === "completed") return "already";

    const [equipmentRows] = await conn.query<RowDataPacket[]>(
      "SELECT equipmentId, workNote FROM service_job_equipments WHERE jobId = ? ORDER BY sortOrder ASC, equipmentId ASC",
      [id]
    );

    // Read, and refused when too long, before anything is written.
    const equipmentIds = equipmentRows.map((row) => String(row.equipmentId));
    const details = results
      ? machineTexts(results, equipmentIds)
      : equipmentRows.map((row) => workSummary ?? String(row.workNote ?? ""));

    // The appointment may have been deleted since the sheet was issued — that
    // is an ordinary state (no FK, on purpose). `service_logs.scheduleId` DOES
    // carry a foreign key, so writing a dangling id here would make the whole
    // close fail on a sheet whose only sin is that its appointment is gone.
    // Resolve it first: still there → link the logs and close it; gone → the
    // logs simply carry NULL, which v38 made legal for exactly this case.
    let scheduleId: string | null = null;
    if (job.scheduleId) {
      const [scheduleRows] = await conn.query<RowDataPacket[]>(
        "SELECT id FROM service_schedules WHERE id = ? FOR UPDATE",
        [String(job.scheduleId)]
      );
      if (scheduleRows.length > 0) scheduleId = String(job.scheduleId);
    }

    const [res] = await conn.query<ResultSetHeader>(
      `UPDATE service_jobs
         SET status = 'completed', completedAt = ?, workSummary = COALESCE(?, workSummary)
       WHERE id = ? AND status = 'issued'`,
      [now, workSummary, id]
    );
    // Zero rows = another writer closed it between the read and here. Standing
    // down leaves exactly one set of logs, written by whoever won.
    if ((res?.affectedRows ?? 0) === 0) return "already";

    const jobNo = String(job.jobNo ?? "");
    const actionDate = String(job.jobDate ?? "") || now;
    for (const [index, equipmentId] of equipmentIds.entries()) {
      await conn.query(
        `INSERT INTO service_logs
           (id, scheduleId, equipmentId, jobId, serviceReportNumber, actionDate,
            resultDetails, customerFeedback, createdAt)
         VALUES (?, ?, ?, ?, ?, ?, ?, '', ?)`,
        [
          crypto.randomUUID(),
          scheduleId,
          equipmentId,
          id,
          jobNo,
          actionDate,
          details[index],
          now,
        ]
      );
    }

    if (scheduleId) {
      // `completed`, not `done`: SCHEDULE_STATUSES is
      // pending | completed | cancelled, and a value outside it would be
      // invisible to every existing filter and label in the CRM. The
      // "a completed schedule always has a result log" invariant that
      // updateSchedule() enforces holds here — the logs above ARE that log.
      await conn.query(
        "UPDATE service_schedules SET status = 'completed' WHERE id = ? AND status <> 'completed'",
        [scheduleId]
      );
    }
    return "completed";
  });

  if (outcome === "missing") return null;
  const job = await getJob(id);
  return job && outcome === "already" ? { ...job, alreadyClosed: true } : job;
}

/**
 * The trip never happened. Only an `issued` sheet can be cancelled: a
 * `completed` one has already written service history, and cancelling it would
 * leave logs describing a visit the sheet denies.
 *
 * The number stays claimed in `used_docnos` forever — that ledger is never
 * purged, and a number that was printed on paper must never be handed to a
 * second document.
 */
export async function cancelJob(id: string): Promise<ServiceJob | null> {
  const found = await withTransaction(async (conn) => {
    const [rows] = await conn.query<RowDataPacket[]>(
      "SELECT id, status FROM service_jobs WHERE id = ? FOR UPDATE",
      [id]
    );
    if (rows.length === 0) return false;
    const status = normalizeStatus(rows[0].status);
    if (status === "completed") {
      throw new ServiceJobNotEditableError(
        "ใบงานที่ปิดแล้วยกเลิกไม่ได้ เพราะถูกบันทึกเป็นประวัติการเข้าบริการแล้ว"
      );
    }
    if (status === "issued") {
      await conn.query(
        "UPDATE service_jobs SET status = 'cancelled' WHERE id = ? AND status = 'issued'",
        [id]
      );
    }
    return true;
  });
  return found ? getJob(id) : null;
}

/**
 * Delete a sheet that was never closed (a mistake caught before it mattered).
 *
 * A `completed` sheet is REFUSED: its `service_logs` rows are the service
 * history of real machines, and deleting the sheet they name would leave that
 * history pointing at nothing. Its number is kept in `used_docnos` either way.
 */
export async function deleteJob(id: string): Promise<boolean> {
  return withTransaction(async (conn) => {
    const [rows] = await conn.query<RowDataPacket[]>(
      "SELECT id, status FROM service_jobs WHERE id = ? FOR UPDATE",
      [id]
    );
    if (rows.length === 0) return false;
    if (normalizeStatus(rows[0].status) === "completed") {
      throw new ServiceJobNotEditableError(
        "ใบงานที่ปิดแล้วลบไม่ได้ เพราะเป็นประวัติการเข้าบริการของเครื่อง"
      );
    }
    await conn.query("DELETE FROM service_job_equipments WHERE jobId = ?", [id]);
    // No foreign key to do it for us: a person row left behind would be a line
    // for a sheet that no longer exists, and it would still hold that customer
    // against deletion (DELETE /api/customers/[id]).
    await conn.query("DELETE FROM service_job_contacts WHERE jobId = ?", [id]);
    await conn.query("DELETE FROM service_jobs WHERE id = ?", [id]);
    return true;
  });
}
