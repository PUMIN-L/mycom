import "server-only";
import type { ResultSetHeader, RowDataPacket } from "mysql2";
import type { PoolConnection } from "mysql2/promise";
import { query, withTransaction } from "../db";
import { bangkokDateString, formatDisplayDate, formatDisplayDateTime, isValidDateString } from "../dateFormat";
import { renderEmail, type EmailBlock } from "../emailHtml";
import { isMailConfigured, sendSystemHtmlEmail } from "../mailer";
import { PASSWORD_OTP_EMAIL } from "../passwordReset";
import { AUDIT_DETAIL_MAX, writeAudit } from "./audit";
import { formatSatang } from "./money";
import { loadRetentionSets } from "./retention";
import { documentName, EMAIL_TABLE_HEAD, emailDocumentRows, invoiceValueSatang, retentionIdsHash } from "./retentionNotice";
import { getRetentionPause } from "./retentionSettings";
import {
  buildRetentionSets,
  isDueOn,
  setsDueBy,
  type RetentionBillingItem,
  type RetentionDoc,
  type RetentionPayment,
  type RetentionPayout,
  type RetentionSet,
} from "./retentionRules";

// The 6-year delete itself (the owner, 2026-12-14, Q7.3): "เก็บไว้แค่ 6 ปีแล้วลบอัตโนมัติ". THIS DELETES FINANCIAL RECORDS FOR
// GOOD, so every rule below errs on the side of keeping. The nightly job (api/quotations/cleanup) calls runRetentionDeletes()
// after it has sent the day's notices (sendRetentionNotices, step 7.2).
//
// A set of documents may go only when ALL of these hold:
//   • it is due today or earlier (retentionRules: 6 years after its NEWEST date, counted from the end of that year);
//   • the owner was TOLD about exactly this set: an acc_retention_notices row has its hash AND stores the very same list of
//     ids, and has not been used (deletedAt IS NULL);
//   • that row's `deleteOn` (at least 30 days after the notice) has come;
//   • and, UNDER THE ROW LOCKS, it is still exactly that set and still due: a document that joined it since (a credit
//     note, a payment, a billing item, a shared sale), a member that is gone, or a payment dated later all make this night
//     skip it. Nothing is written for a skipped set; tomorrow reads the world again, and a set that changed has a new hash
//     and so waits for a new notice.
//
// Each set is its OWN transaction, so one bad set cannot undo another. At most DELETE_SETS_PER_NIGHT sets are started a
// night, and none after DELETE_TIME_BUDGET_MS — the rest go on the next nights.
//
// The owner's pause switch (retentionSettings.ts, Q7.4a) is read FIRST, before anything else, and again before EACH set (the
// owner may press it while the night's run is going): paused means nothing is read and nothing more is deleted.
//
// What is KEPT: the machines registered from a deleted sale (only unlinked from it), the audit log (one line per deleted
// document is added to it, never removed), and the document numbers (they are not released — these are years-old numbers).

/** At most this many sets a night; the rest go the next nights. */
export const DELETE_SETS_PER_NIGHT = 100;
/** No NEW set is started after this much time (the Vercel function has 60 seconds, see the route's maxDuration). */
export const DELETE_TIME_BUDGET_MS = 25_000;

export interface RetentionDeleteResult {
  deletedSets: number;
  deletedDocs: number;
  /** Machines unlinked from the deleted sales (they are kept). */
  machinesKept: number;
  /** Sets due today that cannot go yet: no notice for this exact set, or its deleteOn is later. */
  waiting: number;
  /** Sets found different inside the transaction (they are left alone and not counted as waiting). */
  skipped: { key: string; reason: "changed" | "not-due" }[];
  /** Sets whose transaction threw (logged; tried again next night). */
  failed: number;
  /** Sets that may go were left for the next night (the cap, the time budget, or the pause switch). */
  more: boolean;
  /** The owner's pause switch was on — at the start (nothing was read) or midway (the sets not yet started were left, so `more` too). */
  paused: boolean;
}

export interface RetentionDeleteOptions {
  maxSets?: number;
  timeBudgetMs?: number;
  /** The clock for the time budget, in milliseconds; Date.now unless a test hands in its own. */
  now?: () => number;
}

// One IN (...) list never holds more than this many ids.
const IN_LIST_MAX = 500;

const SYSTEM_USER_ID = "system";
const SYSTEM_USERNAME = "ระบบ (ลบอัตโนมัติ ครบ 6 ปี)";
// The audit table's docNo column holds 60 characters: a longer value would make the insert fail and keep the whole set.
const AUDIT_DOC_NO_MAX = 60;
// A buyer's name is cut so the line always ends with the day the owner was told.
const AUDIT_BUYER_MAX = 150;

function chunked<T>(items: T[], size: number): T[][] {
  const parts: T[][] = [];
  for (let i = 0; i < items.length; i += size) parts.push(items.slice(i, i + size));
  return parts;
}
const marks = (n: number) => Array.from({ length: n }, () => "?").join(", ");

const str = (v: unknown) => (v === null || v === undefined ? "" : String(v));
const strOrNull = (v: unknown) => (v === null || v === undefined || v === "" ? null : String(v));
const num = (v: unknown) => Number(v) || 0;

// ── Reading ──────────────────────────────────────────────────────────────────

export interface NoticeRow {
  id: string;
  documentIds: string;
  deleteOn: string;
  noticedAt: string;
}

/** The notices still unused for these hashes (outside any transaction) — also what the settings card's status reads (retentionStatus.ts). */
export async function readNotices(hashes: string[]): Promise<Map<string, NoticeRow>> {
  const found = new Map<string, NoticeRow>();
  for (const part of chunked(hashes, IN_LIST_MAX)) {
    const [rows] = await query<RowDataPacket[]>(
      `SELECT id, idsHash, documentIds, deleteOn, noticedAt FROM acc_retention_notices WHERE idsHash IN (${marks(part.length)}) AND deletedAt IS NULL`,
      part
    );
    for (const r of rows) found.set(str(r.idsHash), { id: str(r.id), documentIds: str(r.documentIds), deleteOn: str(r.deleteOn), noticedAt: str(r.noticedAt) });
  }
  return found;
}

/**
 * Was the owner told about EXACTLY this set, in a notice that can still be used? The notice has the set's hash (the caller looked it
 * up by it), stores the very same list of ids, and its `deleteOn` is a real day — an empty or broken one would sort before every
 * day as text and let the set go at once, so it counts for nothing. (Whether that day has come is the caller's question.)
 */
export function noticeCovers(notice: NoticeRow, set: RetentionSet): boolean {
  return notice.documentIds === JSON.stringify(set.documentIds) && isValidDateString(notice.deleteOn);
}

// The columns of a RetentionDoc (retentionRules.ts) — and isTaxInvoice, to name a document as it is printed.
const DOC_COLUMNS = "id, docType, docNo, status, isTaxInvoice, issueDate, customerPoNo, buyerName, totalSatang, relatedDocId, salesOrderId, salesRecordId";

function docFrom(r: RowDataPacket): RetentionDoc {
  return {
    id: str(r.id),
    docType: str(r.docType),
    docNo: strOrNull(r.docNo),
    status: str(r.status),
    issueDate: str(r.issueDate),
    customerPoNo: str(r.customerPoNo),
    buyerName: str(r.buyerName),
    totalSatang: num(r.totalSatang),
    relatedDocId: strOrNull(r.relatedDocId),
    salesOrderId: strOrNull(r.salesOrderId),
    salesRecordId: strOrNull(r.salesRecordId),
  };
}

async function rowsOf(conn: PoolConnection, sql: string, params: unknown[]): Promise<RowDataPacket[]> {
  const [rows] = await conn.query<RowDataPacket[]>(sql, params);
  return rows;
}

/**
 * Locks the set's documents (by id order) and reads them. null when any of them is gone: the set is not what the owner
 * was told about any more.
 */
async function lockMembers(conn: PoolConnection, ids: string[]): Promise<{ docs: RetentionDoc[]; taxInvoiceIds: Set<string> } | null> {
  const docs: RetentionDoc[] = [];
  const taxInvoiceIds = new Set<string>();
  for (const part of chunked(ids, IN_LIST_MAX)) {
    const rows = await rowsOf(conn, `SELECT ${DOC_COLUMNS} FROM acc_documents WHERE id IN (${marks(part.length)}) ORDER BY id FOR UPDATE`, part);
    for (const r of rows) {
      docs.push(docFrom(r));
      if (num(r.isTaxInvoice) === 1) taxInvoiceIds.add(str(r.id));
    }
  }
  const found = new Set(docs.map((d) => d.id));
  if (docs.length !== ids.length || ids.some((id) => !found.has(id))) return null;
  return { docs, taxInvoiceIds };
}

/**
 * The sets the rules (retentionRules.ts, 7.1) make of the members and of EVERYTHING that touches them, read inside the
 * transaction: the documents that point at a member, the ones a member points at, the ones sharing a member's Dashboard
 * sale, the payments and billing items that name a member (and the documents they name), the commission payouts of a
 * member. If the set is still exactly the members, the set that holds them is the members and nothing else; any
 * neighbour at all makes it a different, larger set. (A neighbour's own neighbours need not be read: it is already
 * enough that the set differs.)
 *
 * These reads are LOCKING reads (FOR UPDATE), and each statement asks about ONE indexed column. Why locking: on TiDB (pessimistic
 * transactions) a plain SELECT reads the snapshot of the transaction's START, so a payment or a credit note committed while
 * lockMembers was still waiting for its locks (the payment code locks the invoice first, so it wins and we wait) would be
 * invisible here — the set would look unchanged and be deleted (our DELETEs read the latest rows) with that payment half-seen.
 * A locking read returns the latest committed rows, on TiDB and on MySQL alike. Why one column each: an OR over two columns can
 * fall back to a full scan, which on MySQL locks every row it scans; one column uses its own index and locks only what matches.
 */
async function setsAround(conn: PoolConnection, members: RetentionDoc[]): Promise<RetentionSet[]> {
  const ids = members.map((d) => d.id);
  const known = new Map(members.map((d) => [d.id, d]));
  const take = (rows: RowDataPacket[]) => {
    for (const r of rows) {
      const d = docFrom(r);
      if (!known.has(d.id)) known.set(d.id, d);
    }
  };
  // Documents named by a row we read but not read themselves yet.
  const wanted = new Set<string>();
  const want = (v: unknown) => {
    const id = strOrNull(v);
    if (id) wanted.add(id);
  };
  // A row that names members in two different lists, or that two of the queries below both find, is kept once, by its id.
  const payments = new Map<string, RetentionPayment>();
  const addPayments = (rows: RowDataPacket[]) => {
    for (const r of rows) {
      payments.set(str(r.id), { documentId: strOrNull(r.documentId), receiptId: strOrNull(r.receiptId), billingNoteId: strOrNull(r.billingNoteId), paidDate: str(r.paidDate) });
      want(r.documentId);
      want(r.receiptId);
      want(r.billingNoteId);
    }
  };
  const billingItems = new Map<string, RetentionBillingItem>();
  const addBillingItems = (rows: RowDataPacket[]) => {
    for (const r of rows) {
      billingItems.set(str(r.id), { billingNoteId: str(r.billingNoteId), invoiceId: str(r.invoiceId) });
      want(r.billingNoteId);
      want(r.invoiceId);
    }
  };
  const payouts: RetentionPayout[] = [];

  // The documents that point AT a member (acc_documents idx_acc_doc_related, idx_acc_doc_so).
  for (const part of chunked(ids, IN_LIST_MAX)) {
    const list = marks(part.length);
    take(await rowsOf(conn, `SELECT ${DOC_COLUMNS} FROM acc_documents WHERE relatedDocId IN (${list}) FOR UPDATE`, part));
    take(await rowsOf(conn, `SELECT ${DOC_COLUMNS} FROM acc_documents WHERE salesOrderId IN (${list}) FOR UPDATE`, part));
  }
  // The documents a member points at: named by the members' own rows, read by id below.
  for (const d of members) {
    want(d.relatedDocId);
    want(d.salesOrderId);
  }
  // The documents sharing a member's Dashboard sale. This one stays a PLAIN read: acc_documents.salesRecordId has no index, so
  // FOR UPDATE would lock every row of the table. That is acceptable because a document that joins a member's sale is made WITH
  // a relatedDocId / salesOrderId link to that member (a credit or debit note gets a sale of its own, not the invoice's), and
  // the locking reads above and below already catch such a link.
  const saleIds = [...new Set(members.map((d) => d.salesRecordId).filter((id): id is string => !!id))];
  for (const part of chunked(saleIds, IN_LIST_MAX)) {
    take(await rowsOf(conn, `SELECT ${DOC_COLUMNS} FROM acc_documents WHERE salesRecordId IN (${marks(part.length)})`, part));
  }

  for (const part of chunked(ids, IN_LIST_MAX)) {
    const list = marks(part.length);
    // Payments (idx_ap_doc, idx_ap_receipt, idx_ap_bn).
    addPayments(await rowsOf(conn, `SELECT id, documentId, receiptId, billingNoteId, paidDate FROM acc_payments WHERE documentId IN (${list}) FOR UPDATE`, part));
    addPayments(await rowsOf(conn, `SELECT id, documentId, receiptId, billingNoteId, paidDate FROM acc_payments WHERE receiptId IN (${list}) FOR UPDATE`, part));
    addPayments(await rowsOf(conn, `SELECT id, documentId, receiptId, billingNoteId, paidDate FROM acc_payments WHERE billingNoteId IN (${list}) FOR UPDATE`, part));
    // Billing items (idx_abi_bn, idx_abi_inv).
    addBillingItems(await rowsOf(conn, `SELECT id, billingNoteId, invoiceId FROM acc_billing_items WHERE billingNoteId IN (${list}) FOR UPDATE`, part));
    addBillingItems(await rowsOf(conn, `SELECT id, billingNoteId, invoiceId FROM acc_billing_items WHERE invoiceId IN (${list}) FOR UPDATE`, part));
    // Commission payouts (idx_acp_so).
    for (const r of await rowsOf(conn, `SELECT salesOrderId, paidDate FROM acc_commission_payouts WHERE salesOrderId IN (${list}) FOR UPDATE`, part)) {
      payouts.push({ salesOrderId: str(r.salesOrderId), paidDate: str(r.paidDate) });
    }
  }
  // The documents those rows name, by primary key.
  for (const part of chunked([...wanted].filter((id) => !known.has(id)), IN_LIST_MAX)) {
    take(await rowsOf(conn, `SELECT ${DOC_COLUMNS} FROM acc_documents WHERE id IN (${marks(part.length)}) FOR UPDATE`, part));
  }

  return buildRetentionSets({ documents: [...known.values()], payments: [...payments.values()], billingItems: [...billingItems.values()], payouts });
}

// ── Deleting ─────────────────────────────────────────────────────────────────

/**
 * Runs `sql(list)` once per chunk of at most 500 values, with the chunk given `times` over (a list used in several IN
 * clauses). Adds up what the statements changed.
 */
async function inChunks(conn: PoolConnection, values: string[], times: number, sql: (list: string) => string): Promise<number> {
  let affected = 0;
  for (const part of chunked(values, IN_LIST_MAX)) {
    const [result] = await conn.query<ResultSetHeader>(sql(marks(part.length)), Array.from({ length: times }, () => part).flat());
    affected += Number(result?.affectedRows) || 0;
  }
  return affected;
}

/**
 * Everything one set leaves behind, in the order the owner approved (the same tables deleteAccDocumentTx touches, but a
 * whole set goes together, payments and all). Children first: the foreign keys cascade only where the database enforces
 * them. Returns how many machines were unlinked from the deleted sales — they are KEPT.
 */
async function removeSet(conn: PoolConnection, ids: string[], saleIds: string[]): Promise<number> {
  const machinesKept = await inChunks(conn, saleIds, 1, (l) => `UPDATE customer_equipments SET salesRecordId = '' WHERE salesRecordId IN (${l})`);
  await inChunks(conn, saleIds, 1, (l) => `DELETE FROM sales_record_items WHERE salesRecordId IN (${l})`);
  await inChunks(conn, saleIds, 1, (l) => `DELETE FROM sale_cost_items WHERE salesRecordId IN (${l})`);
  await inChunks(conn, saleIds, 1, (l) => `DELETE FROM sales_records WHERE id IN (${l})`);
  // A sale (of another document) that still points at a customer PO that is going.
  await inChunks(conn, ids, 1, (l) => `UPDATE sales_records SET dealId = NULL WHERE dealId IN (${l})`);
  await inChunks(conn, ids, 3, (l) => `DELETE FROM acc_payments WHERE documentId IN (${l}) OR receiptId IN (${l}) OR billingNoteId IN (${l})`);
  await inChunks(conn, ids, 2, (l) => `DELETE FROM acc_billing_items WHERE billingNoteId IN (${l}) OR invoiceId IN (${l})`);
  await inChunks(conn, ids, 1, (l) => `DELETE FROM acc_plan_items WHERE salesOrderId IN (${l})`);
  await inChunks(conn, ids, 1, (l) => `DELETE FROM acc_commission_payouts WHERE salesOrderId IN (${l})`);
  await inChunks(conn, ids, 1, (l) => `DELETE FROM acc_document_lines WHERE documentId IN (${l})`);
  await inChunks(conn, ids, 1, (l) => `DELETE FROM acc_documents WHERE id IN (${l})`);
  return machinesKept;
}

function auditDetail(d: RetentionDoc, isTaxInvoice: boolean, noticedAt: string): string {
  return `ลบอัตโนมัติ (เก็บครบ 6 ปี) · ${documentName(d, isTaxInvoice)} · ${d.buyerName.slice(0, AUDIT_BUYER_MAX)} · ${formatSatang(d.totalSatang)} บาท · แจ้งเจ้าของล่วงหน้าเมื่อ ${formatDisplayDate(noticedAt)}`.slice(
    0,
    AUDIT_DETAIL_MAX
  );
}

type SetOutcome =
  | { kind: "skipped"; reason: "changed" | "not-due" }
  | { kind: "deleted"; set: RetentionSet; taxInvoiceIds: Set<string>; machinesKept: number };

/**
 * One set, in its own transaction: lock it, check under the lock that it is still exactly what the owner was told about
 * and still due, delete it, leave the audit lines and mark the notice used. A set that is not what it was writes NOTHING.
 * The body may be run again by `withTransaction` after a transient error or a deadlock (the work is rolled back first), so
 * it keeps nothing outside itself: everything it found goes out through its return value.
 */
async function deleteOneSet(set: RetentionSet, notice: NoticeRow, today: string): Promise<SetOutcome> {
  return withTransaction(async (conn): Promise<SetOutcome> => {
    const locked = await lockMembers(conn, set.documentIds);
    if (!locked) return { kind: "skipped", reason: "changed" };

    const rebuilt = (await setsAround(conn, locked.docs)).find((s) => s.documentIds.includes(set.key));
    if (!rebuilt || JSON.stringify(rebuilt.documentIds) !== notice.documentIds) return { kind: "skipped", reason: "changed" };
    if (!isDueOn(rebuilt, today)) return { kind: "skipped", reason: "not-due" };

    const ids = rebuilt.documentIds;
    const saleIds = [...new Set(rebuilt.documents.map((d) => d.salesRecordId).filter((id): id is string => !!id))];
    const machinesKept = await removeSet(conn, ids, saleIds);

    for (const d of rebuilt.documents) {
      await writeAudit(conn, {
        userId: SYSTEM_USER_ID,
        username: SYSTEM_USERNAME,
        action: "doc.retention.delete",
        documentId: d.id,
        // A customer PO has no number of ours — the customer's names it (as in the single delete's line).
        docNo: (d.docType === "SO" ? d.customerPoNo : d.docNo)?.slice(0, AUDIT_DOC_NO_MAX) || null,
        detail: auditDetail(d, locked.taxInvoiceIds.has(d.id), notice.noticedAt),
      });
    }

    // Marked used only if no other run did it first; otherwise the whole set rolls back.
    const [marked] = await conn.query<ResultSetHeader>("UPDATE acc_retention_notices SET deletedAt = ? WHERE id = ? AND deletedAt IS NULL", [
      new Date().toISOString(),
      notice.id,
    ]);
    if (marked.affectedRows !== 1) throw new Error(`ใบแจ้งล่วงหน้า ${notice.id} ถูกใช้ลบไปแล้ว (รอบอื่นลบชุดนี้ไปก่อน)`);

    return { kind: "deleted", set: rebuilt, taxInvoiceIds: locked.taxInvoiceIds, machinesKept };
  });
}

// ── The summary e-mail ───────────────────────────────────────────────────────

export interface RetentionDeletedEmailInput {
  /** The sets that were deleted (from the locked rows), numbered 1..N in this order. */
  sets: RetentionSet[];
  /** The instant the deletes ended, ISO — shown in Bangkok time. */
  at: string;
  /** Sets that may go were left for the next night. */
  more: boolean;
  /** The ids of the documents that are tax documents — named with their tax label, as in the notice. None given: all plain. */
  taxInvoiceIds?: ReadonlySet<string>;
}

/** What went: when, how many, how much (the invoices only), and the documents (the first 100). */
export function retentionDeletedEmail(input: RetentionDeletedEmailInput): { subject: string; html: string; text: string } {
  const documents = input.sets.reduce((sum, s) => sum + s.documents.length, 0);
  const rows = emailDocumentRows(input.sets, input.taxInvoiceIds);

  const blocks: EmailBlock[] = [
    {
      kind: "facts",
      rows: [
        ["ลบเมื่อ", formatDisplayDateTime(input.at)],
        ["จำนวนชุด", `${input.sets.length} ชุด`],
        ["จำนวนเอกสาร", `${documents} ใบ`],
        ["มูลค่าใบแจ้งหนี้รวม (ไม่นับที่ยกเลิก)", `${formatSatang(invoiceValueSatang(input.sets))} บาท`],
      ],
    },
    { kind: "table", title: "เอกสารที่ถูกลบ", head: EMAIL_TABLE_HEAD, rows, alignRight: [4] },
  ];
  if (documents > rows.length) blocks.push({ kind: "note", text: `และอีก ${documents - rows.length} ใบ — ดูรายการทั้งหมดในไฟล์ Excel ที่แนบไปกับอีเมลแจ้งล่วงหน้า` });
  if (input.more) blocks.push({ kind: "note", text: "ยังมีเอกสารที่ครบกำหนดเหลืออยู่ ระบบจะลบต่อในคืนถัดไป" });

  const { html, text } = renderEmail({
    title: "ลบเอกสารบัญชีที่เก็บครบ 6 ปีแล้ว",
    intro:
      "เอกสารบัญชีด้านล่างเก็บครบ 6 ปีแล้ว และถูกลบโดยอัตโนมัติตามที่แจ้งล่วงหน้าไว้เมื่อ 30 วันก่อน — " +
      "ไฟล์ Excel สำเนาเต็มแนบไปกับอีเมลแจ้งล่วงหน้าฉบับนั้นแล้ว ส่วนเครื่องที่ลงทะเบียนจากรายการขายเหล่านี้ยังเก็บไว้ (เพียงยกเลิกการเชื่อมกับรายการขายที่ถูกลบ)",
    blocks,
  });
  return { subject: `[ลบแล้ว] เอกสารบัญชีครบ 6 ปี ${documents} ใบ (${input.sets.length} ชุด)`, html, text };
}

// ── The night's run ──────────────────────────────────────────────────────────

/**
 * Deletes, for good, every set of accounting documents that is due, that the owner was told about (this exact set) at
 * least 30 days ago, and that is still exactly that set and still due under the lock — see the top of the file. `today` is
 * a Bangkok calendar day ("YYYY-MM-DD"). Throws only when the sets or the notices cannot be READ (nothing is deleted then);
 * a set whose transaction fails is counted, logged and left for tomorrow. After the deletes ONE summary e-mail goes to the
 * owner's fixed address — a failure of that is only logged, because the deletes are already committed.
 * While the owner's pause switch is on it does nothing at all (`paused: true`, nothing read): see the top of the file. A switch that
 * cannot be read at the START throws; one that cannot be read midway stops the run (more: true), logs it and still sends the summary.
 */
export async function runRetentionDeletes(today: string = bangkokDateString(new Date()), opts: RetentionDeleteOptions = {}): Promise<RetentionDeleteResult> {
  const maxSets = opts.maxSets ?? DELETE_SETS_PER_NIGHT;
  const timeBudgetMs = opts.timeBudgetMs ?? DELETE_TIME_BUDGET_MS;
  const now = opts.now ?? Date.now;
  const startedAt = now();
  const result: RetentionDeleteResult = { deletedSets: 0, deletedDocs: 0, machinesKept: 0, waiting: 0, skipped: [], failed: 0, more: false, paused: false };

  // The owner's pause switch comes first: paused, and not a thing is read or deleted. (If it cannot be read the error comes out
  // — the route logs it — and nothing was deleted.)
  if ((await getRetentionPause()).paused) return { ...result, paused: true };

  // Due ON OR BEFORE today — not the notice's 30-day horizon.
  const due = setsDueBy(await loadRetentionSets(), today).map((set) => ({ set, hash: retentionIdsHash(set.documentIds) }));
  if (due.length === 0) return result;
  const notices = await readNotices(due.map((d) => d.hash));

  const deletable: { set: RetentionSet; notice: NoticeRow }[] = [];
  for (const { set, hash } of due) {
    const notice = notices.get(hash);
    // A deleteOn that is not a real day never lets a set go: as text, "" sorts before every day.
    if (notice && noticeCovers(notice, set) && notice.deleteOn <= today) {
      deletable.push({ set, notice });
    } else {
      result.waiting += 1;
    }
  }

  const deleted: RetentionSet[] = [];
  const taxInvoiceIds = new Set<string>();
  let started = 0;
  for (const { set, notice } of deletable) {
    if (started >= maxSets || now() - startedAt >= timeBudgetMs) {
      result.more = true;
      break;
    }
    // The owner may have pressed the pause switch while this run was going: no set is started after that.
    try {
      if ((await getRetentionPause()).paused) {
        result.paused = true;
        result.more = true;
        break;
      }
    } catch (error) {
      // Nothing more is deleted (we do not know the switch); what was already deleted is still reported below.
      console.error("[retention] could not read the pause switch midway — stopping the delete for tonight", error);
      result.more = true;
      break;
    }
    started += 1;
    try {
      const outcome = await deleteOneSet(set, notice, today);
      if (outcome.kind === "skipped") {
        console.warn(`[retention] delete skipped (${outcome.reason}) for the set of ${set.key}: it is not what the owner was told about`);
        result.skipped.push({ key: set.key, reason: outcome.reason });
      } else {
        result.deletedSets += 1;
        result.deletedDocs += outcome.set.documents.length;
        result.machinesKept += outcome.machinesKept;
        deleted.push(outcome.set);
        for (const id of outcome.taxInvoiceIds) taxInvoiceIds.add(id);
      }
    } catch (error) {
      console.error("[retention] delete FAILED", set.key, error);
      result.failed += 1;
    }
  }

  if (deleted.length > 0) {
    if (!isMailConfigured()) {
      console.warn(`[retention] ${deleted.length} set(s) deleted, but mail is not set up (SMTP_USER / SMTP_PASS): no summary e-mail was sent`);
    } else {
      try {
        const email = retentionDeletedEmail({ sets: deleted, at: new Date().toISOString(), more: result.more, taxInvoiceIds });
        await sendSystemHtmlEmail(PASSWORD_OTP_EMAIL, email.subject, email.html, email.text);
      } catch (error) {
        // The deletes are committed and cannot be taken back: a summary that will not go is only a message lost.
        console.error("[retention] delete summary e-mail FAILED (the documents ARE deleted)", error);
      }
    }
  }
  return result;
}
