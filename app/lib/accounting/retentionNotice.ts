import "server-only";
import { createHash } from "crypto";
import type { RowDataPacket } from "mysql2";
import { query, withTransaction } from "../db";
import { addDaysToDateString, bangkokDateString, formatDisplayDate } from "../dateFormat";
import { renderEmail, type EmailBlock, type EmailCell } from "../emailHtml";
import { isMailConfigured, sendSystemHtmlEmail } from "../mailer";
import { PASSWORD_OTP_EMAIL } from "../passwordReset";
import { excelFileBuffer } from "../xlsxServer";
import { docTypeLabel } from "./exportRules";
import { formatSatang } from "./money";
import { loadRetentionSets } from "./retention";
import { getRetentionPause } from "./retentionSettings";
import { NOTICE_DAYS, setsDueBy, type RetentionDoc, type RetentionSet } from "./retentionRules";
import {
  retentionFileName,
  retentionSheets,
  type RetentionSheetDoc,
  type RetentionSheetLine,
  type RetentionSheetPayment,
} from "./retentionSheets";

// The 30-day notice before accounting documents are deleted (the owner, 2026-12-14, Q7.2): "30 วันก่อนลบ ส่งอีเมลมาที่
// เรา พร้อมไฟล์ Excel รายการที่จะลบ". The nightly job (api/quotations/cleanup) calls sendRetentionNotices(); it emails the
// owner's fixed inbox the sets that are due within the next 30 days (or already overdue) with an Excel list of exactly what
// will go, and writes a row to acc_retention_notices for each set it told about. THIS STEP DELETES NOTHING — the delete
// (7.3) will only touch a set that has such a row, sent at least 30 days ago.
//
//   • Told ONCE per exact set: a row's `idsHash` is the sha256 of the set's sorted document ids and is UNIQUE. A set that
//     later gained or lost a document has another hash, so it is told again — which can only DELAY a delete, never hurry it.
//   • The row and the email are one unit: the row is written inside a transaction, THEN the email is sent, and only then does
//     the transaction commit. An email that fails rolls the row back (the next night tries again); and since a delete needs
//     a row, no email means no delete. Mail that is not set up at all is the same: nothing is written.
//   • `deleteOn` is the later of today + 30 days and the set's own due date — an overdue set is never deleted sooner than 30
//     days after the owner was told.

/** How many days before a delete the owner is told (defined with the rules, retentionRules.ts, so the pause switch can use it too). */
export { NOTICE_DAYS };
/** At most this many documents are listed in the email itself; the Excel file has them all. */
export const EMAIL_ROWS_MAX = 100;

// One IN (...) list never holds more than this many ids, and one INSERT never more than this many rows.
const IN_LIST_MAX = 500;
const INSERT_ROWS_MAX = 50;

const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export interface RetentionNoticeResult {
  /**
   * none: nothing new to tell · sent: one email went and the rows are written · mail-off: there is something to tell but
   * mail is not set up, so nothing was written · already: another run told the owner while this one was working ·
   * paused: the owner switched the automatic delete off (retentionSettings.ts), so nothing was read, written or sent.
   */
  status: "none" | "sent" | "mail-off" | "already" | "paused";
  /** The sets (and their documents) this notice is, or would have been, about. */
  sets: number;
  documents: number;
  /** The earliest day the delete may run, "YYYY-MM-DD". */
  deleteOn: string | null;
}

/** What stands for "this exact set of documents": the sha256 (hex) of the JSON of its sorted ids. */
export function retentionIdsHash(documentIds: string[]): string {
  return createHash("sha256").update(JSON.stringify(documentIds)).digest("hex");
}

// ── The email ────────────────────────────────────────────────────────────────

/**
 * What the owner is told a document is: its type in Thai (as printed — a tax invoice says so) and its number — a customer
 * PO has the customer's own.
 */
export function documentName(d: RetentionDoc, isTaxInvoice: boolean): string {
  if (d.docType === "SO") return `PO ลูกค้า ${d.customerPoNo}`.trim();
  const label = docTypeLabel(d.docType, isTaxInvoice);
  return d.docNo ? `${label} ${d.docNo}` : `${label} (ร่าง)`;
}

/**
 * The value shown in the emails (this notice and the one after the delete, retentionDelete.ts): the INVOICES' alone, not
 * voided. A set also holds its receipts, credit and debit notes, billing note and customer PO, which are the same money
 * again — adding every document would show a 1,000 baht sale with its receipt as 2,000.
 */
export function invoiceValueSatang(sets: RetentionSet[]): number {
  return sets.reduce((sum, s) => sum + s.documents.reduce((t, d) => t + (d.docType === "INV" && d.status !== "void" ? d.totalSatang : 0), 0), 0);
}

/** The columns of the emails' document table (this notice's and the delete summary's): the last one is a number. */
export const EMAIL_TABLE_HEAD = ["ชุดที่", "เอกสาร", "วันที่", "ลูกค้า", "ยอดรวม"];

/** One table row per document, set by set (numbered 1..N in the order given), at most `EMAIL_ROWS_MAX` of them. */
export function emailDocumentRows(sets: RetentionSet[], taxInvoiceIds?: ReadonlySet<string>): EmailCell[][] {
  const rows: EmailCell[][] = [];
  for (const [i, set] of sets.entries()) {
    for (const d of set.documents) {
      if (rows.length >= EMAIL_ROWS_MAX) return rows;
      rows.push([String(i + 1), documentName(d, taxInvoiceIds?.has(d.id) ?? false), formatDisplayDate(d.issueDate), d.buyerName, formatSatang(d.totalSatang)]);
    }
  }
  return rows;
}

export interface RetentionNoticeEmailInput {
  /** The sets of this notice, numbered 1..N in this order. */
  sets: RetentionSet[];
  /** The day the delete may run, "YYYY-MM-DD". */
  deleteOn: string;
  /** The ids of the documents that are tax documents — named with their tax label, as in the Excel. None given: all plain. */
  taxInvoiceIds?: ReadonlySet<string>;
}

/** The notice: when, how many, how much, and the documents (the first 100; the attached Excel has them all). */
export function retentionNoticeEmail(input: RetentionNoticeEmailInput): { subject: string; html: string; text: string } {
  const documents = input.sets.reduce((sum, s) => sum + s.documents.length, 0);
  const invoiceValue = invoiceValueSatang(input.sets);
  const day = formatDisplayDate(input.deleteOn);
  const rows = emailDocumentRows(input.sets, input.taxInvoiceIds);

  const blocks: EmailBlock[] = [
    {
      kind: "facts",
      rows: [
        ["วันที่จะลบ", day],
        ["จำนวนชุด", `${input.sets.length} ชุด`],
        ["จำนวนเอกสาร", `${documents} ใบ`],
        ["มูลค่าใบแจ้งหนี้รวม (ไม่นับที่ยกเลิก)", `${formatSatang(invoiceValue)} บาท`],
      ],
    },
    { kind: "table", title: "เอกสารที่จะถูกลบ", head: EMAIL_TABLE_HEAD, rows, alignRight: [4] },
  ];
  if (documents > rows.length) blocks.push({ kind: "note", text: `และอีก ${documents - rows.length} ใบ — ดูทั้งหมดในไฟล์ Excel ที่แนบมา` });
  blocks.push({
    kind: "text",
    text: "ไฟล์ Excel ที่แนบมาเป็นสำเนาเต็มของสิ่งที่จะถูกลบ (เอกสาร รายการสินค้า และรับชำระ) เก็บไว้เป็นหลักฐานได้",
  });

  const { html, text } = renderEmail({
    title: "เอกสารบัญชีที่จะถูกลบอัตโนมัติ",
    intro:
      `เอกสารบัญชีด้านล่างเก็บครบ 6 ปีแล้ว (นับจากสิ้นปีของเอกสาร) ระบบจะลบทิ้งโดยอัตโนมัติในวันที่ ${day} หรือหลังจากนั้น — ` +
      `เอกสารที่เกี่ยวโยงกัน (เช่น ใบแจ้งหนี้ ใบเสร็จ ใบลดหนี้) จะถูกลบพร้อมกันเป็นชุด`,
    blocks,
  });
  return { subject: `[แจ้งล่วงหน้า] เอกสารบัญชีครบ 6 ปี ${documents} ใบ จะถูกลบวันที่ ${day}`, html, text };
}

// ── Reading ──────────────────────────────────────────────────────────────────

function chunked<T>(items: T[], size: number): T[][] {
  const parts: T[][] = [];
  for (let i = 0; i < items.length; i += size) parts.push(items.slice(i, i + size));
  return parts;
}
const marks = (n: number) => Array.from({ length: n }, () => "?").join(", ");

const str = (v: unknown) => (v === null || v === undefined ? "" : String(v));
const strOrNull = (v: unknown) => (v === null || v === undefined || v === "" ? null : String(v));
const num = (v: unknown) => Number(v) || 0;

/** Which of these hashes already have a notice (the sets the owner was already told about). */
async function toldHashes(hashes: string[]): Promise<Set<string>> {
  const told = new Set<string>();
  for (const part of chunked(hashes, IN_LIST_MAX)) {
    const [rows] = await query<RowDataPacket[]>(`SELECT idsHash FROM acc_retention_notices WHERE idsHash IN (${marks(part.length)})`, part);
    for (const r of rows) told.add(str(r.idsHash));
  }
  return told;
}

/** The documents in full, their lines and the money received against them — for the Excel list (this notice's, and the settings card's download). */
export async function readDetails(ids: string[]): Promise<{ documents: RetentionSheetDoc[]; lines: RetentionSheetLine[]; payments: RetentionSheetPayment[] }> {
  const documents: RetentionSheetDoc[] = [];
  const lines: RetentionSheetLine[] = [];
  // A payment that names documents in two different lists comes back from both: it is listed once.
  const payments = new Map<string, RetentionSheetPayment>();

  for (const part of chunked(ids, IN_LIST_MAX)) {
    const list = marks(part.length);

    const [docRows] = await query<RowDataPacket[]>(
      `SELECT id, docType, docNo, status, isTaxInvoice, issueDate, buyerName, buyerTaxId, buyerBranch, customerPoNo, projectName,
              vatBaseSatang, vatSatang, totalSatang, paidSatang, voidReason
         FROM acc_documents WHERE id IN (${list})`,
      part
    );
    for (const r of docRows) {
      documents.push({
        id: str(r.id),
        docType: str(r.docType),
        docNo: strOrNull(r.docNo),
        status: str(r.status),
        isTaxInvoice: num(r.isTaxInvoice) === 1,
        issueDate: str(r.issueDate),
        buyerName: str(r.buyerName),
        buyerTaxId: str(r.buyerTaxId),
        buyerBranch: str(r.buyerBranch),
        customerPoNo: str(r.customerPoNo),
        projectName: str(r.projectName),
        vatBaseSatang: num(r.vatBaseSatang),
        vatSatang: num(r.vatSatang),
        totalSatang: num(r.totalSatang),
        paidSatang: num(r.paidSatang),
        voidReason: strOrNull(r.voidReason),
      });
    }

    const [lineRows] = await query<RowDataPacket[]>(
      `SELECT documentId, sortOrder, name, description, qty, unit, unitPriceSatang, discountSatang, amountSatang, serials
         FROM acc_document_lines WHERE documentId IN (${list})`,
      part
    );
    for (const r of lineRows) {
      lines.push({
        documentId: str(r.documentId),
        sortOrder: num(r.sortOrder),
        name: str(r.name),
        description: str(r.description),
        qty: num(r.qty),
        unit: str(r.unit),
        unitPriceSatang: num(r.unitPriceSatang),
        discountSatang: num(r.discountSatang),
        amountSatang: num(r.amountSatang),
        serials: str(r.serials),
      });
    }

    const [payRows] = await query<RowDataPacket[]>(
      `SELECT id, documentId, receiptId, billingNoteId, paidDate, method, amountSatang, whtSatang, feeSatang, note, voidedAt
         FROM acc_payments
        WHERE documentId IN (${list}) OR receiptId IN (${list}) OR billingNoteId IN (${list})`,
      [...part, ...part, ...part]
    );
    for (const r of payRows) {
      const id = str(r.id);
      if (payments.has(id)) continue;
      payments.set(id, {
        id,
        documentId: strOrNull(r.documentId),
        receiptId: strOrNull(r.receiptId),
        billingNoteId: strOrNull(r.billingNoteId),
        paidDate: str(r.paidDate),
        method: str(r.method),
        amountSatang: num(r.amountSatang),
        whtSatang: num(r.whtSatang),
        feeSatang: num(r.feeSatang),
        note: str(r.note),
        voidedAt: strOrNull(r.voidedAt),
      });
    }
  }
  return { documents, lines, payments: [...payments.values()] };
}

// ── The notice ───────────────────────────────────────────────────────────────

const isDuplicateKey = (error: unknown) => (error as { code?: string } | null | undefined)?.code === "ER_DUP_ENTRY";

/**
 * Tells the owner, once, about every set that is due within the next 30 days (or already overdue) and has not been told
 * about yet — in ONE email with ONE Excel file — and records that it did. `today` is a Bangkok calendar day ("YYYY-MM-DD").
 * Deletes nothing. Throws when the email or a database call fails; nothing is kept then, so the next night tries again.
 * While the owner has paused the automatic delete it does NOTHING — the switch is read first, before anything else — and says "paused".
 */
export async function sendRetentionNotices(today: string = bangkokDateString(new Date())): Promise<RetentionNoticeResult> {
  if ((await getRetentionPause()).paused) return { status: "paused", sets: 0, documents: 0, deleteOn: null };
  const horizon = addDaysToDateString(today, NOTICE_DAYS);
  const due = setsDueBy(await loadRetentionSets(), horizon).map((set) => ({ set, hash: retentionIdsHash(set.documentIds) }));
  const told = await toldHashes(due.map((d) => d.hash));
  const fresh = due.filter((d) => !told.has(d.hash));
  if (fresh.length === 0) return { status: "none", sets: 0, documents: 0, deleteOn: null };

  // The later of today + 30 days and the set's own day: never sooner than 30 days after the owner was told.
  const entries = fresh.map(({ set, hash }) => ({ set, hash, deleteOn: set.dueDate !== null && set.dueDate > horizon ? set.dueDate : horizon }));
  const sets = entries.map((e) => e.set);
  const documents = sets.reduce((sum, s) => sum + s.documentIds.length, 0);
  const deleteOn = entries.reduce((earliest, e) => (e.deleteOn < earliest ? e.deleteOn : earliest), entries[0].deleteOn);

  // The owner must be told before anything can be deleted: no mail, no row — and so, later, no delete.
  if (!isMailConfigured()) {
    console.warn(
      `[retention] ${sets.length} set(s) of accounting documents are within ${NOTICE_DAYS} days of the 6-year delete, but mail is not set up (SMTP_USER / SMTP_PASS), so the owner could not be told — nothing is recorded and nothing will be deleted`
    );
    return { status: "mail-off", sets: sets.length, documents, deleteOn };
  }

  const details = await readDetails(sets.flatMap((s) => s.documentIds));
  const file = await excelFileBuffer(retentionSheets({ sets, deleteOn, ...details }));
  const taxInvoiceIds = new Set(details.documents.filter((d) => d.isTaxInvoice).map((d) => d.id));
  const email = retentionNoticeEmail({ sets, deleteOn, taxInvoiceIds });
  const noticedAt = new Date().toISOString();
  const rows = entries.map(({ set, hash, deleteOn: on }) => [crypto.randomUUID(), set.key, hash, JSON.stringify(set.documentIds), set.documentIds.length, set.dueDate, on, noticedAt]);

  try {
    // The rows first, THEN the email, THEN the commit. An email that throws takes the rows with it. (A transient database
    // error AT the commit can run this again, and then the owner gets the same email twice — harmless; a delete needs a row.)
    await withTransaction(async (conn) => {
      for (const part of chunked(rows, INSERT_ROWS_MAX)) {
        await conn.query(
          `INSERT INTO acc_retention_notices (id, setKey, idsHash, documentIds, documentCount, dueDate, deleteOn, noticedAt)
           VALUES ${part.map(() => "(?, ?, ?, ?, ?, ?, ?, ?)").join(", ")}`,
          part.flat()
        );
      }
      await sendSystemHtmlEmail(PASSWORD_OTP_EMAIL, email.subject, email.html, email.text, [
        { filename: retentionFileName(deleteOn), content: file, contentType: XLSX_TYPE },
      ]);
    });
  } catch (error) {
    // Another run has just told the owner about one of these very sets: it sent its email, and this one sends none.
    if (isDuplicateKey(error)) return { status: "already", sets: sets.length, documents, deleteOn };
    throw error;
  }
  return { status: "sent", sets: sets.length, documents, deleteOn };
}
