import "server-only";
import type { RowDataPacket } from "mysql2";
import type { PoolConnection } from "mysql2/promise";
import { query, withTransaction } from "../db";
import { ApiError } from "../apiHelpers";
import { bangkokDateString, formatDisplayDate } from "../dateFormat";
import { allocateDocNo } from "./numbering";
import { writeAudit } from "./audit";
import { getSellerProfile, getVatRate } from "./settings";
import { computeTotals, formatSatang, mulDivRound, type DocTotals } from "./money";
import { columnsOf, getAccDocument, likeEscape, replaceLines, type AccDocument } from "./documents";
import { recomputePaidSatang, syncSaleReceiptRef } from "./paymentLedger";
import {
  BILLING_LIMITS,
  billedOutstandingSatang,
  billingEditBlockedByPayment,
  billingEditChanged,
  billingNoteEditChanges,
  billingNoteProblems,
  billingNoteTextProblem,
  billingStatusOf,
  cleanBillingNoteText,
  firstBillingProblem,
  spreadBillingPayment,
  typedBillingInputOf,
  typedBillingLockedChange,
  typedBillingNoteChanges,
  typedBillingProblems,
  type BilledInvoice,
  type BillingNoteEditState,
  type BillingNoteInput,
  type BillingNoteKind,
  type BillingStatus,
  type TypedBillingState,
} from "./billingRules";
import { BUYER_TAX_ID_NEEDED, dueDateOf, missingBuyerTaxId, type InvoiceInput } from "./invoiceRules";
import { effectiveInvoice, owedSatang } from "./creditRules";
import { netTotalSql, owingSql } from "./netTotal";
import { paperDebitedSatang, type BillingInvoicePaper, type PaperInvoiceIn, type PaperLineIn } from "./billingPaperTotals";
import { issuedDebitNotesOf } from "./creditLedger";
import { firstPaymentProblem, methodLabel, paymentProblems, receiptTitle, serviceBaseSatang, whtPoolOf, type PaymentInput } from "./paymentRules";
import { assertBankAccountUsable, insertPaymentTx, insertReceiptTx, listPaymentsWhere, vatOnLivePayments, type AccPayment } from "./payments";

// Billing notes (ใบวางบิล, docType BN) — step 7, ARCHITECTURE.md §8g.
//
// A BN gets its number when it is made (BN + month + running number; not a
// tax document) and lists the invoices it bills in `acc_billing_items`, with
// what each owed then. Money received against it is spread over those
// invoices, oldest first — one payment row per invoice (`billingNoteId`, one
// `groupId`), under ONE receipt, two when goods and services are mixed (the
// services' receipt is the tax invoice). Each row keeps its share of its
// invoice's VAT (`vatSatang`), as a receipt covering several invoices cannot.
//
// Locks: the billing note first, then its invoices (in one statement), then
// their payments and receipts. Voiding the group and deleting its receipt take
// the billing note first too, so they queue behind each other. Editing a note
// (`updateBillingNote`) follows the same order: the note, its items and live
// payments, then the new invoice set.
//
// A BN can also be made of TYPED ITEMS, with no invoice (owner, 2026-12-08:
// "ใบวางบิลสร้างใหม่เองได้โดยที่ไม่ต้องมีใบแจ้งหนี้ค้างชำระ"): its items are its own
// `acc_document_lines`, typed as an invoice's are, and its money columns are the server's own
// `computeTotals`. It is a statement only (แจ้งยอด) — no receivable, no sale, and no payment can
// be recorded against it; money is received on an invoice issued for it. The kind is never
// stored: a note with lines of its own is "items", one with `acc_billing_items` is "invoices".
// `createTypedBillingNote` / `updateTypedBillingNote` are its writers (the same lock order: the
// note first, then its lines); `updateBillingNote` refuses one.
//
// Money is received through an INVOICE made from the note (documents.ts `createInvoiceDraft`, which sets that
// invoice's `relatedDocId` to the note, under the note's lock). While a non-void one stands (`madeInvoiceOf`)
// the note keeps what the invoice was made from — only its ผู้ขาย and หมายเหตุ may change — and cannot be
// cancelled; its status follows the issued invoice's money. Lock order: the note first, then its lines, then the invoice.

interface Actor {
  userId: string;
  username: string;
}

const str = (v: unknown) => (v === null || v === undefined ? "" : String(v));
const strOrNull = (v: unknown) => (v === null || v === undefined || v === "" ? null : String(v));
const num = (v: unknown) => Number(v) || 0;

/**
 * A paper item's description (v62) as the paper's detail lines — printed under the item's name, as the invoice's paper
 * prints it: one entry (its line breaks kept) when there is some text, nothing at all when it is blank.
 */
const descriptionDetail = (description: unknown): { detailLines?: string[] } => {
  const text = str(description);
  return text.trim() === "" ? {} : { detailLines: [text] };
};

type Exec = Pick<PoolConnection, "query"> | null;
async function run(conn: Exec, sql: string, params: unknown[]): Promise<RowDataPacket[]> {
  const [rows] = conn ? await conn.query<RowDataPacket[]>(sql, params) : await query<RowDataPacket[]>(sql, params);
  return rows;
}
const marks = (n: number) => Array.from({ length: n }, () => "?").join(", ");

// ── Open invoices to bill ────────────────────────────────────────────────────

export interface OpenInvoice {
  id: string;
  docNo: string | null;
  issueDate: string;
  dueDate: string | null;
  totalSatang: number;
  paidSatang: number;
  outstandingSatang: number;
  /** Its credit in days — the form starts the note's credit from these. */
  creditDays: number;
  /** Its salesperson ("" when none) — the form's ผู้ขาย starts from the latest invoice's. */
  salespersonId: string;
  /** Open billing notes it is on already (it may be billed again — a lost one). The note being edited is not counted. */
  billedOn: { id: string; docNo: string | null }[];
  /**
   * Only when a note is being edited and this invoice is on it: what the invoice is
   * billed at on that note — what it stays at when kept, whatever it owes now.
   */
  billedOnThisNoteSatang?: number;
}

/**
 * A customer's invoices still owing, oldest first — by the customer record, or the
 * printed name for one typed by hand.
 *
 * `forNoteId` is the note the edit form is open on: its invoices come with what
 * they are billed at on it, and the ones that owe nothing now (paid directly
 * since) come too, with nothing outstanding — the admin may keep them on the note.
 */
export async function openInvoicesFor(customer: { companyId: string; buyerName: string }, forNoteId?: string): Promise<OpenInvoice[]> {
  const byCompany = Boolean(customer.companyId);
  const name = customer.buyerName.trim().toLowerCase();
  if (!byCompany && !name) return [];
  const owing = await run(
    null,
    `SELECT id, docNo, issueDate, dueDate, creditDays, salespersonId, totalSatang, paidSatang, creditedSatang, debitedSatang FROM acc_documents
      WHERE docType = 'INV' AND status = 'issued' AND ${owingSql()}
        AND ${byCompany ? "companyId = ?" : "(companyId IS NULL OR companyId = '') AND LOWER(TRIM(buyerName)) = ?"}
      ORDER BY issueDate ASC, docNo ASC LIMIT 500`,
    [byCompany ? customer.companyId : name]
  );
  // The note's own invoices: ONE read, joined to the invoices (their figures are needed for the ones owing nothing).
  const onNote = new Map<string, number>();
  const settled: RowDataPacket[] = [];
  if (forNoteId) {
    const items = await run(
      null,
      `SELECT bi.invoiceId, bi.amountSatang, i.id, i.docNo, i.status, i.issueDate, i.dueDate, i.creditDays, i.salespersonId, i.companyId, i.buyerName,
              i.totalSatang, i.paidSatang, i.creditedSatang, i.debitedSatang
         FROM acc_billing_items bi JOIN acc_documents i ON i.id = bi.invoiceId
        WHERE bi.billingNoteId = ? ORDER BY bi.sortOrder ASC`,
      [forNoteId]
    );
    const listed = new Set(owing.map((r) => String(r.id)));
    for (const it of items) {
      onNote.set(String(it.invoiceId), num(it.amountSatang));
      // Only an issued invoice of the customer asked for may stay on the note.
      const ours = byCompany ? str(it.companyId) === customer.companyId : !str(it.companyId) && sameName(it.buyerName, customer.buyerName);
      if (!listed.has(String(it.invoiceId)) && it.status === "issued" && ours) settled.push(it);
    }
  }
  const rows =
    settled.length === 0
      ? owing
      : [...owing, ...settled].sort((a, b) => str(a.issueDate).localeCompare(str(b.issueDate)) || str(a.docNo).localeCompare(str(b.docNo)));
  const ids = rows.map((r) => String(r.id));
  const billed = new Map<string, { id: string; docNo: string | null }[]>();
  if (ids.length > 0) {
    const refs = await run(
      null,
      `SELECT bi.invoiceId, b.id, b.docNo FROM acc_billing_items bi JOIN acc_documents b ON b.id = bi.billingNoteId
        WHERE bi.invoiceId IN (${marks(ids.length)}) AND b.status = 'issued'${forNoteId ? " AND b.id <> ?" : ""}`,
      forNoteId ? [...ids, forNoteId] : ids
    );
    for (const r of refs) {
      const key = String(r.invoiceId);
      billed.set(key, [...(billed.get(key) ?? []), { id: String(r.id), docNo: strOrNull(r.docNo) }]);
    }
  }
  return rows.map((r) => ({
    id: String(r.id),
    docNo: strOrNull(r.docNo),
    issueDate: str(r.issueDate),
    dueDate: strOrNull(r.dueDate),
    totalSatang: num(r.totalSatang),
    paidSatang: num(r.paidSatang),
    outstandingSatang: owingOf(r),
    creditDays: num(r.creditDays),
    salespersonId: str(r.salespersonId),
    billedOn: billed.get(String(r.id)) ?? [],
    ...(onNote.has(String(r.id)) ? { billedOnThisNoteSatang: onNote.get(String(r.id)) } : {}),
  }));
}

// ── Make / cancel ────────────────────────────────────────────────────────────

const sameName = (a: unknown, b: unknown) => str(a).trim().toLowerCase() === str(b).trim().toLowerCase();

/**
 * What an invoice owes right now: its total less its credit notes, plus its debit notes (v64), less what was paid —
 * never below 0. The row must carry `creditedSatang` and `debitedSatang` (a column a row lacks counts as 0).
 */
const owingOf = (r: RowDataPacket) =>
  owedSatang({ totalSatang: num(r.totalSatang), creditedSatang: num(r.creditedSatang), debitedSatang: num(r.debitedSatang), paidSatang: num(r.paidSatang) });

/**
 * The invoices a note is made of, locked (one statement) and checked: each must be
 * there and an invoice (404), issued (409), the customer's (400) — and still owing
 * (409), unless it is `kept` (already on the note being edited: it stays at the amount
 * it was billed at even if it was paid since). Returned in the order given.
 */
async function lockedInvoicesFor(
  conn: Pick<PoolConnection, "query">,
  input: Pick<BillingNoteInput, "companyId" | "buyerName" | "invoiceIds">,
  kept: ReadonlyMap<string, number> = new Map()
): Promise<RowDataPacket[]> {
  const rows = await run(
    conn,
    `SELECT id, docType, status, docNo, issueDate, companyId, customerId, salespersonId, buyerName, buyerAddress, buyerTaxId, buyerNoTaxId, buyerBranch,
            vatRate, totalSatang, paidSatang, creditedSatang, debitedSatang
       FROM acc_documents WHERE id IN (${marks(input.invoiceIds.length)}) FOR UPDATE`,
    input.invoiceIds
  );
  const byId = new Map(rows.map((r) => [String(r.id), r]));
  return input.invoiceIds.map((invoiceId) => {
    const r = byId.get(invoiceId);
    if (!r || r.docType !== "INV") throw new ApiError(404, "ไม่พบใบแจ้งหนี้บางใบ — กรุณาเปิดหน้านี้ใหม่");
    if (r.status !== "issued") throw new ApiError(409, `ใบแจ้งหนี้ ${str(r.docNo) || "ร่าง"} ยังไม่ได้ออกหรือถูกยกเลิกแล้ว`);
    // Paid up = owing nothing now (a debit note added to it that is unpaid keeps it owing).
    if (!kept.has(invoiceId) && owingOf(r) <= 0) throw new ApiError(409, `ใบแจ้งหนี้ ${str(r.docNo)} ชำระครบแล้ว`);
    const ours = input.companyId ? str(r.companyId) === input.companyId : !str(r.companyId) && sameName(r.buyerName, input.buyerName);
    if (!ours) throw new ApiError(400, `ใบแจ้งหนี้ ${str(r.docNo)} เป็นของลูกค้ารายอื่น — ใบวางบิลหนึ่งใบเป็นของลูกค้ารายเดียว`);
    return r;
  });
}

/**
 * The customer as printed on the latest of the invoices (the first of a tie, in the
 * order given) — with the tax ID the paper prints: an invoice made before the
 * customer's record had one lacks it, so the record's own is taken then. The "no tax id" tick (v67) is copied from
 * the same invoice — but only when the note ends with no tax id (a number, the record's included, wins over the tick).
 */
async function buyerSnapshotOf(conn: Pick<PoolConnection, "query">, invoices: RowDataPacket[]) {
  const latest = [...invoices].sort((a, b) => str(b.issueDate).localeCompare(str(a.issueDate)))[0];
  let buyerTaxId = str(latest.buyerTaxId);
  let buyerBranch = str(latest.buyerBranch);
  if (!buyerTaxId && strOrNull(latest.companyId)) {
    const [company] = await run(conn, "SELECT taxId, branchCode FROM companies WHERE id = ? LIMIT 1", [str(latest.companyId)]);
    if (company && str(company.taxId).trim()) {
      buyerTaxId = str(company.taxId).trim();
      buyerBranch = buyerBranch || str(company.branchCode).trim();
    }
  }
  const buyerNoTaxId = Number(latest.buyerNoTaxId) === 1 && !buyerTaxId;
  return { latest, buyerTaxId, buyerNoTaxId, buyerBranch };
}

/**
 * Makes a billing note for one customer's open invoices: its number, the
 * customer as on the latest of them, what each owes now (read under their
 * locks), in ONE transaction.
 */
export async function createBillingNote(input: BillingNoteInput, actor: Actor): Promise<AccDocument> {
  const problem = firstBillingProblem(billingNoteProblems(input));
  if (problem) throw new ApiError(400, problem);
  // It prints our company as it is now — and keeps pointing at that version.
  const { versionId } = await getSellerProfile();
  if (!versionId) throw new ApiError(409, "ยังไม่ได้ตั้งข้อมูลบริษัทสำหรับพิมพ์บนเอกสาร — ไปที่ ตั้งค่าบัญชี ก่อน");
  const id = await withTransaction(async (conn) => {
    const invoices = await lockedInvoicesFor(conn, input);
    const { latest, buyerTaxId, buyerNoTaxId, buyerBranch } = await buyerSnapshotOf(conn, invoices);
    // ผู้ขาย: the one chosen on the form ("" none) — or, not given, the latest invoice's as before.
    const chosen = input.salespersonId !== null && input.salespersonId !== undefined;
    const salespersonId = chosen ? input.salespersonId! : str(latest.salespersonId);
    let salespersonName = "";
    if (salespersonId) {
      const [sp] = await run(conn, "SELECT id, name FROM salespeople WHERE id = ? LIMIT 1", [salespersonId]);
      // One chosen must be there; one copied from an invoice is kept as it was (its name then prints as none).
      if (!sp && chosen) throw new ApiError(400, "ไม่พบเซลล์ที่เลือก — อาจถูกลบไปแล้ว กรุณาเลือกผู้ขายใหม่");
      salespersonName = str(sp?.name).trim();
    }
    const amounts = invoices.map(owingOf);
    const total = amounts.reduce((s, a) => s + a, 0);
    const docNo = await allocateDocNo(conn, "BN", input.issueDate);
    const docId = crypto.randomUUID();
    const now = new Date().toISOString();
    const row: Record<string, unknown> = {
      id: docId,
      docType: "BN",
      docNo,
      status: "issued",
      source: "internal",
      isTaxInvoice: 0,
      issueDate: input.issueDate,
      // Credit in days (the form's) and the due date it makes — worked out here, never taken from the browser.
      dueDate: dueDateOf(input.issueDate, input.creditDays),
      creditDays: input.creditDays,
      companyId: strOrNull(latest.companyId),
      customerId: strOrNull(latest.customerId),
      salespersonId: strOrNull(salespersonId),
      buyerName: str(latest.buyerName),
      buyerAddress: str(latest.buyerAddress),
      buyerTaxId,
      buyerNoTaxId: buyerNoTaxId ? 1 : 0,
      buyerBranch,
      sellerVersionId: versionId,
      priceMode: "exclusive",
      vatRate: num(latest.vatRate),
      totalSatang: total,
      note: input.note,
      issuedAt: now,
      issuedBy: actor.username,
      createdAt: now,
      createdBy: actor.username,
      updatedAt: now,
    };
    const keys = Object.keys(row);
    await conn.query(`INSERT INTO acc_documents (${keys.join(", ")}) VALUES (${keys.map(() => "?").join(", ")})`, Object.values(row));
    const cols = ["id", "billingNoteId", "invoiceId", "sortOrder", "amountSatang"];
    await conn.query(
      `INSERT INTO acc_billing_items (${cols.join(", ")}) VALUES ${invoices.map(() => `(${marks(cols.length)})`).join(", ")}`,
      invoices.flatMap((r, i) => [crypto.randomUUID(), docId, String(r.id), i, amounts[i]])
    );
    await writeAudit(conn, {
      ...actor,
      action: "doc.issue",
      documentId: docId,
      docNo,
      detail: `ออกใบวางบิล · ${str(latest.buyerName)} · ${invoices.length} ใบแจ้งหนี้ · ${formatSatang(total)} บาท · เครดิต ${input.creditDays} วัน · ครบกำหนด ${formatDisplayDate(dueDateOf(input.issueDate, input.creditDays) ?? "")}${salespersonName ? ` · ผู้ขาย ${salespersonName}` : ""}`,
    });
    return docId;
  });
  return (await getAccDocument(id))!;
}

/**
 * Edits a billing note (owner, 2026-12-08: "แก้ได้ทุกอย่างจนกว่าจะรับเงิน"): the
 * customer, the invoices, the date, the credit, the ผู้ขาย and the text — all of it
 * until money is received against the note, then only the ผู้ขาย and the text.
 * The note's NUMBER never changes (not even when the date moves to another month).
 *
 * In ONE transaction, the note locked first (the lock order), then its items and
 * live payments, then — only when the customer or the invoices changed — the new
 * invoice set. An invoice already on the note keeps the amount it was billed at (it
 * need not still owe); a new one is billed at what it owes now. `expectedUpdatedAt`
 * (what the page opened) turns an edit over someone else's newer one into a 409.
 * Nothing changed writes nothing and leaves no line in the history.
 */
export async function updateBillingNote(id: string, input: BillingNoteInput, actor: Actor, expectedUpdatedAt?: string): Promise<AccDocument> {
  const problem = firstBillingProblem(billingNoteProblems(input));
  if (problem) throw new ApiError(400, problem);
  await withTransaction(async (conn) => {
    const [bn] = await run(
      conn,
      `SELECT id, docType, status, docNo, issueDate, creditDays, companyId, salespersonId, buyerName, totalSatang, note, updatedAt
         FROM acc_documents WHERE id = ? FOR UPDATE`,
      [id]
    );
    if (!bn || bn.docType !== "BN") throw new ApiError(404, "ไม่พบใบวางบิลนี้");
    if (bn.status === "void") throw new ApiError(409, "ใบวางบิลนี้ถูกยกเลิกแล้ว — แก้ไขไม่ได้");
    if (expectedUpdatedAt && str(bn.updatedAt) !== expectedUpdatedAt) throw new ApiError(409, "ใบวางบิลนี้ถูกแก้ไขไปแล้ว — กรุณาเปิดหน้านี้ใหม่");
    // A note of typed items has lines of its own: this form (invoices) must never give it billing items.
    const [own] = await run(conn, "SELECT COUNT(*) AS n FROM acc_document_lines WHERE documentId = ? FOR UPDATE", [id]);
    if (num(own?.n) > 0) throw new ApiError(409, "ใบวางบิลนี้เป็นแบบพิมพ์รายการเอง — แก้รายการได้ที่หน้าแก้ไขของใบนี้");
    // Locking reads: what the decision below rests on must be what is committed NOW, not a snapshot.
    const items = await run(conn, "SELECT invoiceId, amountSatang FROM acc_billing_items WHERE billingNoteId = ? ORDER BY sortOrder ASC FOR UPDATE", [id]);
    const [live] = await run(conn, "SELECT COUNT(*) AS n FROM acc_payments WHERE billingNoteId = ? AND voidedAt IS NULL FOR UPDATE", [id]);

    const before: BillingNoteEditState = {
      companyId: str(bn.companyId),
      buyerName: str(bn.buyerName),
      invoiceIds: items.map((it) => String(it.invoiceId)),
      issueDate: str(bn.issueDate),
      creditDays: num(bn.creditDays),
      salespersonId: str(bn.salespersonId),
      note: str(bn.note),
    };
    const after: BillingNoteEditState = {
      companyId: input.companyId,
      buyerName: input.buyerName,
      invoiceIds: input.invoiceIds,
      issueDate: input.issueDate,
      creditDays: input.creditDays,
      // Not given: the note keeps the one it has.
      salespersonId: input.salespersonId === null || input.salespersonId === undefined ? before.salespersonId : input.salespersonId,
      note: input.note,
    };
    const changes = billingNoteEditChanges(before, after);
    if (num(live?.n) > 0 && billingEditBlockedByPayment(changes)) throw new ApiError(409, "ใบวางบิลนี้มีการรับชำระแล้ว — แก้ได้เฉพาะผู้ขายและหมายเหตุ");
    if (!billingEditChanged(changes)) return;

    // ผู้ขาย: a new one must be there; an unchanged one is never checked (an old note may point at a deleted salesperson).
    const peopleNames = new Map<string, string>();
    if (changes.salesperson) {
      const wanted = [before.salespersonId, after.salespersonId].filter(Boolean);
      if (wanted.length > 0) {
        for (const sp of await run(conn, `SELECT id, name FROM salespeople WHERE id IN (${marks(wanted.length)})`, wanted)) peopleNames.set(String(sp.id), str(sp.name).trim());
      }
      if (after.salespersonId && !peopleNames.has(after.salespersonId)) throw new ApiError(400, "ไม่พบเซลล์ที่เลือก — อาจถูกลบไปแล้ว กรุณาเลือกผู้ขายใหม่");
    }

    // Only what changed is written: an old note's due date (a date typed as นัดชำระ, credit 0) survives an edit of its text.
    const columns: Record<string, unknown> = {};
    if (changes.issueDate || changes.creditDays) {
      columns.issueDate = input.issueDate;
      columns.creditDays = input.creditDays;
      // The server's own sum — never the browser's.
      columns.dueDate = dueDateOf(input.issueDate, input.creditDays);
    }
    if (changes.salesperson) columns.salespersonId = strOrNull(after.salespersonId);
    if (changes.note) columns.note = input.note;

    const parts: string[] = [];
    if (changes.issueDate) parts.push(`วันที่ ${formatDisplayDate(before.issueDate)} → ${formatDisplayDate(after.issueDate)}`);
    if (changes.creditDays) parts.push(`เครดิต ${before.creditDays} → ${after.creditDays} วัน`);
    if (changes.salesperson) parts.push(`ผู้ขาย ${peopleNames.get(before.salespersonId) || "–"} → ${peopleNames.get(after.salespersonId) || "–"}`);

    if (changes.customer || changes.invoices) {
      // The new set, locked AFTER the note. Those already on it are kept at what they were billed at.
      const kept = new Map(items.map((it) => [String(it.invoiceId), num(it.amountSatang)]));
      const invoices = await lockedInvoicesFor(conn, input, kept);
      const { latest, buyerTaxId, buyerNoTaxId, buyerBranch } = await buyerSnapshotOf(conn, invoices);
      const amounts = invoices.map((r) => kept.get(String(r.id)) ?? owingOf(r));
      const total = amounts.reduce((s, a) => s + a, 0);
      await conn.query("DELETE FROM acc_billing_items WHERE billingNoteId = ?", [id]);
      const cols = ["id", "billingNoteId", "invoiceId", "sortOrder", "amountSatang"];
      await conn.query(
        `INSERT INTO acc_billing_items (${cols.join(", ")}) VALUES ${invoices.map(() => `(${marks(cols.length)})`).join(", ")}`,
        invoices.flatMap((r, i) => [crypto.randomUUID(), id, String(r.id), i, amounts[i]])
      );
      Object.assign(columns, {
        companyId: strOrNull(latest.companyId),
        customerId: strOrNull(latest.customerId),
        buyerName: str(latest.buyerName),
        buyerAddress: str(latest.buyerAddress),
        buyerTaxId,
        buyerNoTaxId: buyerNoTaxId ? 1 : 0,
        buyerBranch,
        vatRate: num(latest.vatRate),
        totalSatang: total,
      });

      if (changes.customer) parts.push(`ลูกค้า ${before.buyerName} → ${str(latest.buyerName)}`);
      if (changes.invoices) {
        const added = invoices.filter((r) => !before.invoiceIds.includes(String(r.id))).map((r) => str(r.docNo));
        const goneIds = before.invoiceIds.filter((invoiceId) => !after.invoiceIds.includes(invoiceId));
        // A removed invoice's number — not in the new set, so read here (its number never changes once issued).
        const goneNos = new Map<string, string>();
        if (goneIds.length > 0) {
          for (const r of await run(conn, `SELECT id, docNo FROM acc_documents WHERE id IN (${marks(goneIds.length)})`, goneIds)) goneNos.set(String(r.id), str(r.docNo));
        }
        const gone = goneIds.map((invoiceId) => goneNos.get(invoiceId) || invoiceId);
        const said = [added.length > 0 ? `เพิ่ม ${added.join(", ")}` : "", gone.length > 0 ? `เอาออก ${gone.join(", ")}` : ""].filter(Boolean);
        // Neither added nor taken off: the same invoices, in another order.
        parts.push(`ใบแจ้งหนี้ ${said.length > 0 ? said.join(" · ") : "เปลี่ยนลำดับ"}`);
      }
      if (total !== num(bn.totalSatang)) parts.push(`ยอด ${formatSatang(num(bn.totalSatang))} → ${formatSatang(total)} บาท`);
    }
    if (changes.note) parts.push("แก้หมายเหตุ");

    // The number (`docNo`) and the company's version are never in this list.
    const row: Record<string, unknown> = { ...columns, updatedAt: new Date().toISOString() };
    const keys = Object.keys(row);
    await conn.query(`UPDATE acc_documents SET ${keys.map((k) => `${k} = ?`).join(", ")} WHERE id = ?`, [...Object.values(row), id]);
    await writeAudit(conn, { ...actor, action: "doc.update", documentId: id, docNo: strOrNull(bn.docNo), detail: ["แก้ไขใบวางบิล", ...parts].join(" · ") });
  });
  return (await getAccDocument(id))!;
}

// ── A note of typed items — no invoice ───────────────────────────────────────

/** The invoice made from a note of typed items, as the pages and the rules see it. */
export interface MadeInvoice {
  id: string;
  /** null while it is a draft. */
  docNo: string | null;
  status: "draft" | "issued";
  /** What it comes to now — its credit notes taken off, its debit notes added. */
  totalSatang: number;
  paidSatang: number;
  /** What it still owes — nothing while it is a draft. */
  outstandingSatang: number;
}

/**
 * The invoice made from a note (`relatedDocId` = the note): the newest that is not voided, draft or issued — a voided one
 * does not count, after it another may be made. `conn` reads it under a lock (the note's lock is held by the caller);
 * without one it is a plain read for the pages.
 */
async function madeInvoiceOf(conn: Exec, noteId: string): Promise<MadeInvoice | null> {
  const [r] = await run(
    conn,
    `SELECT id, docNo, status, totalSatang, creditedSatang, debitedSatang, paidSatang FROM acc_documents WHERE relatedDocId = ? AND docType = 'INV' AND status <> 'void' ORDER BY createdAt DESC LIMIT 1${conn ? " FOR UPDATE" : ""}`,
    [noteId]
  );
  if (!r) return null;
  const issued = r.status === "issued";
  // What it comes to now: its credit notes taken off, its debit notes (v64) added.
  const total = num(r.totalSatang) - num(r.creditedSatang) + num(r.debitedSatang);
  const paid = num(r.paidSatang);
  return { id: String(r.id), docNo: strOrNull(r.docNo), status: issued ? "issued" : "draft", totalSatang: total, paidSatang: paid, outstandingSatang: issued ? Math.max(0, total - paid) : 0 };
}

/** The note's status from its made invoice: nothing owed until the invoice is issued, then the invoice's own money. */
const typedStatusOf = (status: string, made: Pick<MadeInvoice, "status" | "totalSatang" | "paidSatang"> | null): BillingStatus =>
  billingStatusOf({ status, kind: "items" }, made?.status === "issued" ? [{ totalSatang: made.totalSatang, paidSatang: made.paidSatang, billedSatang: made.totalSatang }] : []);

/**
 * What a note of typed items is made of, checked: the invoice's own rules for its header and
 * items (the same words) and each line's withholding rate, what a note does not carry forced off,
 * the totals the SERVER works out (never the browser's) at the accounting settings' VAT rate, and
 * a total above 0 baht. `requireTaxId`: whether the customer's tax id — or the tick — is asked for here (v67): always when making a
 * note; when editing one only if no invoice is made from it (that is read under the lock, so the edit asks for it there instead).
 */
async function typedBillingPlan(raw: InvoiceInput, opts: { requireTaxId: boolean }): Promise<{ input: InvoiceInput; vatRate: number; totals: DocTotals }> {
  const input = typedBillingInputOf(raw);
  const vatRate = await getVatRate();
  const problem = typedBillingProblems(input, vatRate, { requireTaxId: opts.requireTaxId }).first;
  if (problem) throw new ApiError(400, problem);
  const totals = computeTotals({ lines: input.lines, discountSatang: input.discountSatang, depositSatang: 0, priceMode: input.priceMode, vatRate });
  if (totals.totalSatang <= 0) throw new ApiError(400, "ยอดรวมต้องมากกว่า 0 บาท");
  return { input, vatRate, totals };
}

/**
 * Makes a billing note of typed items (owner, 2026-12-08): its number, its items as the lines of
 * the note, the server's own totals — in ONE transaction. It bills no invoice (no
 * `acc_billing_items`), is no receivable and no sale, and money cannot be received against it.
 * A ผู้ขาย chosen must exist — checked before the number is taken, so none is spent.
 */
export async function createTypedBillingNote(rawInput: InvoiceInput, actor: Actor): Promise<AccDocument> {
  const { input, vatRate, totals } = await typedBillingPlan(rawInput, { requireTaxId: true });
  // It prints our company as it is now — and keeps pointing at that version.
  const { versionId } = await getSellerProfile();
  if (!versionId) throw new ApiError(409, "ยังไม่ได้ตั้งข้อมูลบริษัทสำหรับพิมพ์บนเอกสาร — ไปที่ ตั้งค่าบัญชี ก่อน");
  const id = await withTransaction(async (conn) => {
    let salespersonName = "";
    if (input.salespersonId) {
      const [sp] = await run(conn, "SELECT id, name FROM salespeople WHERE id = ? LIMIT 1", [input.salespersonId]);
      if (!sp) throw new ApiError(400, "ไม่พบเซลล์ที่เลือก — อาจถูกลบไปแล้ว กรุณาเลือกผู้ขายใหม่");
      salespersonName = str(sp.name).trim();
    }
    const docNo = await allocateDocNo(conn, "BN", input.issueDate);
    const docId = crypto.randomUUID();
    const now = new Date().toISOString();
    const row: Record<string, unknown> = {
      id: docId,
      docType: "BN",
      docNo,
      status: "issued",
      source: "internal",
      // The header columns as an invoice's are worked out — the due date is the server's own sum of the credit.
      ...columnsOf(input, totals, vatRate),
      sellerVersionId: versionId,
      issuedAt: now,
      issuedBy: actor.username,
      createdAt: now,
      createdBy: actor.username,
      updatedAt: now,
    };
    const keys = Object.keys(row);
    await conn.query(`INSERT INTO acc_documents (${keys.join(", ")}) VALUES (${keys.map(() => "?").join(", ")})`, Object.values(row));
    await replaceLines(conn, docId, input.lines);
    await writeAudit(conn, {
      ...actor,
      action: "doc.issue",
      documentId: docId,
      docNo,
      detail: `ออกใบวางบิล (พิมพ์รายการเอง) · ${input.buyerName} · ${input.lines.length} รายการ · ${formatSatang(totals.totalSatang)} บาท · เครดิต ${input.creditDays} วัน · ครบกำหนด ${formatDisplayDate(dueDateOf(input.issueDate, input.creditDays) ?? "")}${salespersonName ? ` · ผู้ขาย ${salespersonName}` : ""}${input.buyerNoTaxId ? " · ลูกค้าไม่มีเลขผู้เสียภาษี" : ""}`,
    });
    return docId;
  });
  return (await getAccDocument(id))!;
}

/**
 * Edits a billing note of typed items (owner, 2026-12-08: everything — the customer, the
 * items, the date, the credit, the ผู้ขาย, the text — there is no money against it to protect).
 * The number never changes. In ONE transaction, the note locked first, then its own lines;
 * `expectedUpdatedAt` (what the page opened) turns an edit over someone else's newer one into a 409.
 * Nothing changed writes nothing and leaves no line in the history; otherwise ONE UPDATE with
 * the server's own totals, the items rewritten only when they changed, and ONE history line.
 * A note that bills invoices (no lines of its own) is refused — it has its own form.
 * Once an invoice is made from it (draft or issued, read under the lock) only the ผู้ขาย and the หมายเหตุ may change
 * (409 otherwise) — and then ONLY those two columns are written, never the items or the totals.
 * The customer's tax id — or the tick (v67) — is asked for only while the customer part can still change: with no invoice made
 * (checked below, under that same lock); an old note made without one can still have its ผู้ขาย and หมายเหตุ edited once an invoice stands.
 */
export async function updateTypedBillingNote(id: string, rawInput: InvoiceInput, actor: Actor, expectedUpdatedAt?: string): Promise<AccDocument> {
  const { input, vatRate, totals } = await typedBillingPlan(rawInput, { requireTaxId: false });
  await withTransaction(async (conn) => {
    const [bn] = await run(
      conn,
      `SELECT id, docType, status, docNo, issueDate, creditDays, companyId, customerId, salespersonId, buyerName, buyerAddress, buyerTaxId, buyerNoTaxId, buyerBranch,
              priceMode, discountSatang, totalSatang, note, updatedAt
         FROM acc_documents WHERE id = ? FOR UPDATE`,
      [id]
    );
    if (!bn || bn.docType !== "BN") throw new ApiError(404, "ไม่พบใบวางบิลนี้");
    if (bn.status === "void") throw new ApiError(409, "ใบวางบิลนี้ถูกยกเลิกแล้ว — แก้ไขไม่ได้");
    if (expectedUpdatedAt && str(bn.updatedAt) !== expectedUpdatedAt) throw new ApiError(409, "ใบวางบิลนี้ถูกแก้ไขไปแล้ว — กรุณาเปิดหน้านี้ใหม่");
    // A locking read: what the decision below rests on must be what is committed NOW, not a snapshot.
    const stored = await run(
      conn,
      "SELECT lineType, productId, name, description, qty, unit, unitPriceSatang, discountSatang, whtPercent FROM acc_document_lines WHERE documentId = ? ORDER BY sortOrder ASC FOR UPDATE",
      [id]
    );
    if (stored.length === 0) throw new ApiError(409, "ใบวางบิลนี้วางบิลจากใบแจ้งหนี้ — แก้ได้ที่ฟอร์มใบวางบิลจากใบแจ้งหนี้");

    const before: TypedBillingState = {
      companyId: str(bn.companyId),
      customerId: str(bn.customerId),
      buyerName: str(bn.buyerName),
      buyerAddress: str(bn.buyerAddress),
      buyerTaxId: str(bn.buyerTaxId),
      buyerNoTaxId: Number(bn.buyerNoTaxId) === 1,
      buyerBranch: str(bn.buyerBranch),
      issueDate: str(bn.issueDate),
      creditDays: num(bn.creditDays),
      salespersonId: str(bn.salespersonId),
      priceMode: bn.priceMode === "inclusive" ? "inclusive" : "exclusive",
      discountSatang: num(bn.discountSatang),
      note: str(bn.note),
      lines: stored.map((l) => ({
        lineType: str(l.lineType),
        productId: str(l.productId),
        name: str(l.name),
        description: str(l.description),
        qty: num(l.qty),
        unit: str(l.unit),
        unitPriceSatang: num(l.unitPriceSatang),
        discountSatang: num(l.discountSatang),
        // NULL (a note made before the rates existed) is 0, ไม่หัก; the database gives "3.00" for a rate.
        whtPercent: num(l.whtPercent),
      })),
    };
    const after: TypedBillingState = {
      companyId: input.companyId,
      customerId: input.customerId,
      buyerName: input.buyerName,
      buyerAddress: input.buyerAddress,
      buyerTaxId: input.buyerTaxId,
      buyerNoTaxId: input.buyerNoTaxId,
      buyerBranch: input.buyerBranch,
      issueDate: input.issueDate,
      creditDays: input.creditDays,
      salespersonId: input.salespersonId,
      priceMode: input.priceMode,
      discountSatang: input.discountSatang,
      note: input.note,
      lines: input.lines.map((l) => ({
        lineType: l.lineType,
        productId: l.productId,
        name: l.name,
        description: l.description ?? "",
        qty: l.qty,
        unit: l.unit,
        unitPriceSatang: l.unitPriceSatang,
        discountSatang: l.discountSatang,
        whtPercent: l.whtPercent ?? 0,
      })),
    };
    const changes = typedBillingNoteChanges(before, after);
    if (!billingEditChanged(changes)) return;

    // An invoice made from the note: a locking read (the note's lock is held) — it decides what may still change.
    const made = await madeInvoiceOf(conn, id);
    if (made && typedBillingLockedChange(changes)) {
      throw new ApiError(409, `ใบวางบิลนี้มีใบแจ้งหนี้ ${made.docNo ?? "(ร่าง)"} แล้ว — แก้ได้เฉพาะผู้ขายและหมายเหตุ`);
    }
    // With no invoice made the customer part is still open, so the note needs the tax id (or the tick) as when it was made (v67).
    if (!made && missingBuyerTaxId(after)) throw new ApiError(400, BUYER_TAX_ID_NEEDED);

    // ผู้ขาย: a new one must be there; an unchanged one is never checked (an old note may point at a deleted salesperson).
    const peopleNames = new Map<string, string>();
    if (changes.salesperson) {
      const wanted = [before.salespersonId, after.salespersonId].filter(Boolean);
      if (wanted.length > 0) {
        for (const sp of await run(conn, `SELECT id, name FROM salespeople WHERE id IN (${marks(wanted.length)})`, wanted)) peopleNames.set(String(sp.id), str(sp.name).trim());
      }
      if (after.salespersonId && !peopleNames.has(after.salespersonId)) throw new ApiError(400, "ไม่พบเซลล์ที่เลือก — อาจถูกลบไปแล้ว กรุณาเลือกผู้ขายใหม่");
    }

    const parts: string[] = [];
    if (changes.issueDate) parts.push(`วันที่ ${formatDisplayDate(before.issueDate)} → ${formatDisplayDate(after.issueDate)}`);
    if (changes.creditDays) parts.push(`เครดิต ${before.creditDays} → ${after.creditDays} วัน`);
    if (changes.salesperson) parts.push(`ผู้ขาย ${peopleNames.get(before.salespersonId) || "–"} → ${peopleNames.get(after.salespersonId) || "–"}`);
    // The tick (v67) is said on its own; the customer part is only for the other customer fields (a tick alone is no 'แก้ข้อมูลลูกค้า').
    if (typedBillingNoteChanges({ ...before, buyerNoTaxId: after.buyerNoTaxId }, after).customer) {
      parts.push(before.buyerName !== after.buyerName ? `ลูกค้า ${before.buyerName} → ${after.buyerName}` : `แก้ข้อมูลลูกค้า ${before.buyerName}`);
    }
    if (before.buyerNoTaxId !== after.buyerNoTaxId) parts.push(after.buyerNoTaxId ? `ติ๊ก "ลูกค้าไม่มีเลขผู้เสียภาษี"` : `เอาติ๊ก "ลูกค้าไม่มีเลขผู้เสียภาษี" ออก`);
    if (changes.lines || changes.priceMode || changes.discount) parts.push("แก้รายการ");
    // With an invoice made, the totals are never rewritten — no ยอด part.
    if (!made && totals.totalSatang !== num(bn.totalSatang)) parts.push(`ยอด ${formatSatang(num(bn.totalSatang))} → ${formatSatang(totals.totalSatang)} บาท`);
    if (changes.note) parts.push("แก้หมายเหตุ");

    // The header columns as an invoice's are worked out (totals included — the server's own); the
    // number (`docNo`) and the company's version are never in this list. With an invoice made from the note
    // ONLY the ผู้ขาย and the หมายเหตุ are written (nothing else can have changed — refused above).
    const now = new Date().toISOString();
    const row: Record<string, unknown> = made
      ? { ...(changes.salesperson ? { salespersonId: strOrNull(after.salespersonId) } : {}), ...(changes.note ? { note: input.note } : {}), updatedAt: now }
      : { ...columnsOf(input, totals, vatRate), updatedAt: now };
    const keys = Object.keys(row);
    await conn.query(`UPDATE acc_documents SET ${keys.map((k) => `${k} = ?`).join(", ")} WHERE id = ?`, [...Object.values(row), id]);
    // The items only when they changed (their order counts) — never once an invoice is made from them.
    if (!made && changes.lines) await replaceLines(conn, id, input.lines);
    await writeAudit(conn, { ...actor, action: "doc.update", documentId: id, docNo: strOrNull(bn.docNo), detail: ["แก้ไขใบวางบิล", ...parts].join(" · ") });
  });
  return (await getAccDocument(id))!;
}

export const BILLING_VOID_REASON_MAX = BILLING_LIMITS.voidReason;

/**
 * The note's text (หมายเหตุ) alone — the quick edit on the note's page (PATCH);
 * `updateBillingNote` edits the whole note. Refused when the note is cancelled;
 * the same text again writes nothing and leaves no line in the history.
 */
export async function updateBillingNoteText(id: string, noteText: string, actor: Actor): Promise<AccDocument> {
  const note = cleanBillingNoteText(noteText);
  const problem = billingNoteTextProblem(note);
  if (problem) throw new ApiError(400, problem);
  await withTransaction(async (conn) => {
    const [bn] = await run(conn, "SELECT docType, status, docNo, note FROM acc_documents WHERE id = ? FOR UPDATE", [id]);
    if (!bn || bn.docType !== "BN") throw new ApiError(404, "ไม่พบใบวางบิลนี้");
    if (bn.status === "void") throw new ApiError(409, "ใบวางบิลนี้ถูกยกเลิกแล้ว — แก้หมายเหตุไม่ได้");
    if (str(bn.note) === note) return;
    await conn.query("UPDATE acc_documents SET note = ?, updatedAt = ? WHERE id = ?", [note, new Date().toISOString(), id]);
    await writeAudit(conn, {
      ...actor,
      action: "doc.update",
      documentId: id,
      docNo: strOrNull(bn.docNo),
      detail: `แก้หมายเหตุใบวางบิล · ${note ? (note.length > 100 ? `${note.slice(0, 100)}…` : note) : "ลบหมายเหตุ"}`,
    });
  });
  return (await getAccDocument(id))!;
}

/**
 * Cancels a billing note — with a reason; refused once money was received against it (void that first), and while an
 * invoice made from it stands (cancel or delete the invoice first).
 */
export async function voidBillingNote(id: string, reasonText: string, actor: Actor): Promise<AccDocument> {
  const reason = String(reasonText ?? "").trim();
  if (!reason) throw new ApiError(400, "กรุณาบอกเหตุผลที่ยกเลิก");
  if (reason.length > BILLING_LIMITS.voidReason) throw new ApiError(400, `เหตุผลยาวเกิน ${BILLING_LIMITS.voidReason} ตัวอักษร`);
  await withTransaction(async (conn) => {
    const [bn] = await run(conn, "SELECT docType, status, docNo FROM acc_documents WHERE id = ? FOR UPDATE", [id]);
    if (!bn || bn.docType !== "BN") throw new ApiError(404, "ไม่พบใบวางบิลนี้");
    if (bn.status === "void") throw new ApiError(409, "ใบวางบิลนี้ถูกยกเลิกไปแล้ว");
    const [live] = await run(conn, "SELECT COUNT(*) AS n FROM acc_payments WHERE billingNoteId = ? AND voidedAt IS NULL FOR UPDATE", [id]);
    if (num(live?.n) > 0) throw new ApiError(409, "ใบวางบิลนี้มีการรับชำระแล้ว — ยกเลิกรายการรับชำระก่อนจึงจะยกเลิกได้");
    // An invoice made from it (only a note of typed items can have one) stands on what this note says: it goes first.
    const made = await madeInvoiceOf(conn, id);
    if (made) throw new ApiError(409, `ใบวางบิลนี้มีใบแจ้งหนี้ ${made.docNo ?? "(ร่าง)"} — ยกเลิกหรือลบใบแจ้งหนี้นั้นก่อน`);
    const now = new Date().toISOString();
    await conn.query("UPDATE acc_documents SET status = 'void', voidReason = ?, voidedAt = ?, voidedBy = ?, updatedAt = ? WHERE id = ?", [reason, now, actor.username, now, id]);
    await writeAudit(conn, { ...actor, action: "doc.void", documentId: id, docNo: strOrNull(bn.docNo), detail: `ยกเลิกใบวางบิล · เหตุผล: ${reason}` });
  });
  return (await getAccDocument(id))!;
}

// ── Reading ──────────────────────────────────────────────────────────────────

export interface BillingNoteRow {
  id: string;
  docNo: string | null;
  status: string;
  billingStatus: BillingStatus;
  issueDate: string;
  dueDate: string | null;
  buyerName: string;
  totalSatang: number;
  /** What its invoices still owe now (a note of typed items: what its issued invoice owes — nothing while it is a statement). */
  outstandingSatang: number;
  invoiceCount: number;
  /** "items": typed items of its own, no invoice. "invoices": bills a customer's open invoices. */
  kind: BillingNoteKind;
  /** How many items of its own it has (0 for a note of invoices). */
  lineCount: number;
}

/** Billed invoices of `noteIds`, with how they stand now — read in one go. */
async function itemsOf(noteIds: string[]) {
  if (noteIds.length === 0) return new Map<string, { invoiceId: string; billedSatang: number; totalSatang: number; paidSatang: number; status: string }[]>();
  const rows = await run(
    null,
    `SELECT bi.billingNoteId, bi.invoiceId, bi.amountSatang, ${netTotalSql("i.")} AS totalSatang, i.paidSatang, i.status
       FROM acc_billing_items bi JOIN acc_documents i ON i.id = bi.invoiceId
      WHERE bi.billingNoteId IN (${marks(noteIds.length)}) ORDER BY bi.sortOrder ASC`,
    noteIds
  );
  const of = new Map<string, { invoiceId: string; billedSatang: number; totalSatang: number; paidSatang: number; status: string }[]>();
  for (const r of rows) {
    const key = String(r.billingNoteId);
    of.set(key, [
      ...(of.get(key) ?? []),
      { invoiceId: String(r.invoiceId), billedSatang: num(r.amountSatang), totalSatang: num(r.totalSatang), paidSatang: num(r.paidSatang), status: str(r.status) },
    ]);
  }
  return of;
}

/** Billing notes, newest first — in [from, to) by date when given, matching `q` (number, customer). */
export async function listBillingNotes(opts: { from?: string; to?: string; q?: string }): Promise<BillingNoteRow[]> {
  const where = ["docType = 'BN'"];
  const params: unknown[] = [];
  if (opts.from) {
    where.push("issueDate >= ?");
    params.push(opts.from);
  }
  if (opts.to) {
    where.push("issueDate < ?");
    params.push(opts.to);
  }
  const q = (opts.q ?? "").trim();
  if (q) {
    const like = `%${likeEscape(q)}%`;
    where.push("(docNo LIKE ? ESCAPE '!' OR buyerName LIKE ? ESCAPE '!')");
    params.push(like, like);
  }
  const rows = await run(
    null,
    `SELECT id, docNo, status, issueDate, dueDate, buyerName, totalSatang FROM acc_documents WHERE ${where.join(" AND ")} ORDER BY issueDate DESC, docNo DESC LIMIT 1000`,
    params
  );
  const ids = rows.map((r) => String(r.id));
  const items = await itemsOf(ids);
  // Which notes have items of their own (typed, no invoice) — ONE read for the whole list.
  const own = new Map<string, number>();
  if (ids.length > 0) {
    const counts = await run(null, `SELECT documentId, COUNT(*) AS n FROM acc_document_lines WHERE documentId IN (${marks(ids.length)}) GROUP BY documentId`, ids);
    for (const c of counts) own.set(String(c.documentId), num(c.n));
  }
  // The typed notes of the page: the invoice each had made, when it is ISSUED (a draft owes nothing yet) — ONE read for all of them.
  const typedIds = ids.filter((id) => (own.get(id) ?? 0) > 0);
  const issuedOf = new Map<string, { totalSatang: number; paidSatang: number }>();
  if (typedIds.length > 0) {
    const made = await run(
      null,
      `SELECT relatedDocId, ${netTotalSql()} AS totalSatang, paidSatang FROM acc_documents WHERE docType = 'INV' AND status = 'issued' AND relatedDocId IN (${marks(typedIds.length)})`,
      typedIds
    );
    for (const m of made) issuedOf.set(String(m.relatedDocId), { totalSatang: num(m.totalSatang), paidSatang: num(m.paidSatang) });
  }
  return rows.map((r) => {
    const its = items.get(String(r.id)) ?? [];
    const lineCount = own.get(String(r.id)) ?? 0;
    const kind: BillingNoteKind = lineCount > 0 ? "items" : "invoices";
    const issued = kind === "items" ? issuedOf.get(String(r.id)) : undefined;
    return {
      id: String(r.id),
      docNo: strOrNull(r.docNo),
      status: str(r.status),
      billingStatus: kind === "items" ? typedStatusOf(str(r.status), issued ? { status: "issued", ...issued } : null) : billingStatusOf({ status: str(r.status), kind }, its),
      issueDate: str(r.issueDate),
      dueDate: strOrNull(r.dueDate),
      buyerName: str(r.buyerName),
      totalSatang: num(r.totalSatang),
      // A note of typed items owes what its issued invoice still owes (nothing before that).
      outstandingSatang: issued ? Math.max(0, issued.totalSatang - issued.paidSatang) : its.reduce((s, i) => s + (i.status === "issued" ? Math.max(0, i.totalSatang - i.paidSatang) : 0), 0),
      invoiceCount: its.length,
      kind,
      lineCount,
    };
  });
}

/** A billed invoice as the payment side sees it — its totals NET of its credit notes and its debit notes (v64). */
export interface BillingNoteInvoiceCore extends BilledInvoice {
  docNo: string | null;
  issueDate: string;
  dueDate: string | null;
  status: string;
  /** What it owed when billed. */
  billedSatang: number;
  outstandingSatang: number;
}

export interface BillingNoteInvoice extends BillingNoteInvoiceCore {
  /** What the PAPER prints of it: its items and its own figures — before its credit notes. */
  paper: BillingInvoicePaper;
}

export interface BillingNoteDetail {
  note: AccDocument;
  /** "items": a note of typed items (its own lines, no invoice, a statement). "invoices": bills invoices. */
  kind: BillingNoteKind;
  /** A note of typed items as ONE paper "invoice" of its own items and figures; null for a note of invoices. */
  own: PaperInvoiceIn | null;
  /** The salesperson on the note — ผู้ขาย on the paper; "" when none (or one since deleted). */
  salespersonName: string;
  billingStatus: BillingStatus;
  /** A note of typed items: the invoice made from it (draft or issued; never a voided one); null when none — and always for a note of invoices. */
  madeInvoice: MadeInvoice | null;
  invoices: BillingNoteInvoice[];
  /** What its invoices still owe now — the most a payment against it may be. */
  outstandingSatang: number;
  /** Money received against it (live). */
  receivedSatang: number;
  /** The payments received against it — voided ones too — and the receipts they got. */
  payments: AccPayment[];
  defaultWhtPercent: number;
}

/** A billing note's invoices with how each stands now — `conn` reads them locked, in the note's order. */
async function billedInvoices(conn: Exec, noteId: string): Promise<BillingNoteInvoiceCore[]> {
  const items = await run(null, "SELECT invoiceId, amountSatang FROM acc_billing_items WHERE billingNoteId = ? ORDER BY sortOrder ASC", [noteId]);
  if (items.length === 0) return [];
  const ids = items.map((r) => String(r.invoiceId));
  const rows = await run(
    conn,
    `SELECT id, docNo, status, issueDate, dueDate, isTaxInvoice, totalSatang, vatSatang, vatBaseSatang, paidSatang, creditedSatang, creditedVatSatang, debitedSatang, debitedVatSatang
       FROM acc_documents WHERE id IN (${marks(ids.length)})${conn ? " FOR UPDATE" : ""}`,
    ids
  );
  const byId = new Map(rows.map((r) => [String(r.id), r]));
  const lines = await run(null, `SELECT documentId, lineType, amountSatang FROM acc_document_lines WHERE documentId IN (${marks(ids.length)})`, ids);
  const linesOf = new Map<string, { lineType: string; amountSatang: number }[]>();
  for (const l of lines) linesOf.set(String(l.documentId), [...(linesOf.get(String(l.documentId)) ?? []), { lineType: str(l.lineType), amountSatang: num(l.amountSatang) }]);
  // The withholding's pool also holds the invoice's issued debit notes (v64): their service lines count — read for the
  // invoices that have one, all in one go (with a lock when this read does, after the invoices').
  const debited = rows.filter((r) => num(r.debitedSatang) > 0).map((r) => String(r.id));
  const debitNotes = await issuedDebitNotesOf(conn, debited);
  return items.flatMap((it) => {
    const r = byId.get(String(it.invoiceId));
    if (!r) return [];
    // What it comes to now: its credit notes taken off (step 8), its debit notes added (v64) — total and VAT.
    const net = effectiveInvoice({
      totalSatang: num(r.totalSatang),
      vatSatang: num(r.vatSatang),
      creditedSatang: num(r.creditedSatang),
      creditedVatSatang: num(r.creditedVatSatang),
      debitedSatang: num(r.debitedSatang),
      debitedVatSatang: num(r.debitedVatSatang),
    });
    const total = net.totalSatang;
    const paid = num(r.paidSatang);
    // The services its withholding is worked on: those of the invoice AND of its issued debit notes (each note's own lines —
    // a note of services on an invoice of goods brings services in, a note of goods leaves the invoice's own alone). They
    // shrink with the invoice's credit notes, in proportion — as its own payment dialog sees them — or the withholding
    // worked out on what it comes to now would count services no longer there. They differ from the pool's total only
    // when something was credited, so with no credit note this is the pool's services as they are.
    const pool = whtPoolOf({ totalSatang: num(r.totalSatang), vatBaseSatang: num(r.vatBaseSatang), lines: linesOf.get(String(r.id)) ?? [] }, debitNotes.get(String(r.id)) ?? []);
    const serviceBase = total !== pool.totalSatang && pool.totalSatang > 0 ? mulDivRound([pool.serviceBaseSatang, Math.max(0, total)], pool.totalSatang) : pool.serviceBaseSatang;
    return [
      {
        id: String(r.id),
        docNo: strOrNull(r.docNo),
        status: str(r.status),
        issueDate: str(r.issueDate),
        dueDate: strOrNull(r.dueDate),
        billedSatang: num(it.amountSatang),
        totalSatang: total,
        vatSatang: net.vatSatang,
        paidSatang: paid,
        vatPaidSatang: 0,
        outstandingSatang: r.status === "issued" ? Math.max(0, total - paid) : 0,
        serviceBaseSatang: serviceBase,
        receiptIsTaxInvoice: Number(r.isTaxInvoice) !== 1,
      },
    ];
  });
}

/**
 * The items and own figures of the billed invoices, for the paper — ONE read of
 * the documents and ONE of their lines for all of them, never one per invoice.
 */
async function paperOf(invoiceIds: string[]): Promise<Map<string, BillingInvoicePaper>> {
  const out = new Map<string, BillingInvoicePaper>();
  if (invoiceIds.length === 0) return out;
  const docs = await run(
    null,
    `SELECT id, priceMode, vatRate, discountSatang, depositSatang, vatBaseSatang, vatSatang, totalSatang, creditedSatang, debitedSatang FROM acc_documents WHERE id IN (${marks(invoiceIds.length)})`,
    invoiceIds
  );
  const lines = await run(
    null,
    `SELECT documentId, lineType, name, qty, unit, unitPriceSatang, discountSatang, description FROM acc_document_lines WHERE documentId IN (${marks(invoiceIds.length)}) ORDER BY documentId ASC, sortOrder ASC`,
    invoiceIds
  );
  const linesOf = new Map<string, PaperLineIn[]>();
  for (const l of lines) {
    const key = String(l.documentId);
    // The line's description (v62) is the second line printed under its name — the same one its invoice prints.
    const detail = descriptionDetail(l.description);
    linesOf.set(key, [
      ...(linesOf.get(key) ?? []),
      { lineType: str(l.lineType), name: str(l.name), qty: num(l.qty), unit: str(l.unit), unitPriceSatang: num(l.unitPriceSatang), discountSatang: num(l.discountSatang), ...detail },
    ]);
  }
  for (const d of docs) {
    out.set(String(d.id), {
      priceMode: d.priceMode === "inclusive" ? "inclusive" : "exclusive",
      vatRate: num(d.vatRate),
      discountSatang: num(d.discountSatang),
      depositSatang: num(d.depositSatang),
      vatBaseSatang: num(d.vatBaseSatang),
      vatSatang: num(d.vatSatang),
      totalSatang: num(d.totalSatang),
      creditedSatang: num(d.creditedSatang),
      debitedSatang: num(d.debitedSatang),
      lines: linesOf.get(String(d.id)) ?? [],
    });
  }
  return out;
}

/**
 * A note of typed items as the page needs it: ONE paper "invoice" of its own items and
 * figures, nothing received against it and no invoices/payments of its own (none of those are
 * read), the invoice made from it (`madeInvoice`) — whose money its status follows: a statement
 * until that invoice is issued — the ผู้ขาย's name and the customer's usual withholding.
 */
async function typedBillingNoteDetail(note: AccDocument): Promise<BillingNoteDetail> {
  const own: PaperInvoiceIn = {
    id: note.id,
    docNo: null,
    issueDate: note.issueDate,
    priceMode: note.priceMode,
    vatRate: note.vatRate,
    discountSatang: note.discountSatang,
    depositSatang: note.depositSatang,
    vatBaseSatang: note.vatBaseSatang,
    vatSatang: note.vatSatang,
    totalSatang: note.totalSatang,
    creditedSatang: 0,
    // A statement: it bills what it comes to.
    billedSatang: note.totalSatang,
    // Each line has its own withholding rate (none stored — a note made before — is 0, ไม่หัก), and the paper is told so.
    lines: note.lines.map((l) => ({ lineType: l.lineType, name: l.name, qty: l.qty, unit: l.unit, unitPriceSatang: l.unitPriceSatang, discountSatang: l.discountSatang, whtPercent: l.whtPercent ?? 0, ...descriptionDetail(l.description) })),
    lineWht: true,
    // The services' share of the base — what the withholding is worked on, on a paper without line rates.
    serviceBaseSatang: serviceBaseSatang({ vatBaseSatang: note.vatBaseSatang, lines: note.lines }),
  };
  let salespersonName = "";
  if (note.salespersonId) {
    const [sp] = await run(null, "SELECT name FROM salespeople WHERE id = ? LIMIT 1", [note.salespersonId]);
    salespersonName = str(sp?.name).trim();
  }
  let defaultWhtPercent = 0;
  if (note.companyId) {
    const [company] = await run(null, "SELECT whtPercent FROM companies WHERE id = ? LIMIT 1", [note.companyId]);
    defaultWhtPercent = num(company?.whtPercent);
  }
  const madeInvoice = await madeInvoiceOf(null, note.id);
  return {
    note,
    kind: "items",
    own,
    salespersonName,
    billingStatus: typedStatusOf(note.status, madeInvoice),
    madeInvoice,
    invoices: [],
    outstandingSatang: 0,
    receivedSatang: 0,
    payments: [],
    defaultWhtPercent,
  };
}

/**
 * What each of these invoices' issued debit notes came to BEFORE `before` (an ISO time — the note's `createdAt`, like every
 * `issuedAt`): ONE read for all of them, keyed by invoice; one with none issued before is not in the map. Nothing is asked
 * for an empty list.
 */
async function debitedBeforeOf(invoiceIds: string[], before: string): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (invoiceIds.length === 0) return out;
  const rows = await run(
    null,
    `SELECT relatedDocId, COALESCE(SUM(totalSatang), 0) AS t FROM acc_documents
       WHERE docType = 'DN' AND status = 'issued' AND relatedDocId IN (${marks(invoiceIds.length)}) AND issuedAt < ? GROUP BY relatedDocId`,
    [...invoiceIds, before]
  );
  for (const r of rows) out.set(String(r.relatedDocId), num(r.t));
  return out;
}

export async function billingNoteDetail(id: string): Promise<BillingNoteDetail | null> {
  const note = await getAccDocument(id);
  if (!note || note.docType !== "BN") return null;
  if (note.lines.length > 0) return typedBillingNoteDetail(note);
  const core = await billedInvoices(null, id);
  const papers = await paperOf(core.map((i) => i.id));
  // The paper shows the debit notes the note was made WITH — one issued afterwards is not on it, or it would be printed as
  // added and then taken off as "received" (see paperDebitedSatang). Asked only when an invoice has a debit note at all.
  const debited = core.filter((i) => (papers.get(i.id)?.debitedSatang ?? 0) > 0).map((i) => i.id);
  const debitedBefore = await debitedBeforeOf(debited, note.createdAt);
  // An invoice the second read did not find (deleted in between) keeps what the first knew, without items.
  const invoices: BillingNoteInvoice[] = core.map((i) => {
    const paper: BillingInvoicePaper = papers.get(i.id) ?? {
      priceMode: "exclusive",
      vatRate: 0,
      discountSatang: 0,
      depositSatang: 0,
      vatBaseSatang: i.totalSatang - i.vatSatang,
      vatSatang: i.vatSatang,
      totalSatang: i.totalSatang,
      creditedSatang: 0,
      lines: [],
    };
    const current = paper.debitedSatang ?? 0;
    if (current <= 0) return { ...i, paper };
    const shown = paperDebitedSatang({
      totalSatang: paper.totalSatang,
      creditedSatang: paper.creditedSatang,
      debitedSatang: current,
      debitedBeforeSatang: debitedBefore.get(i.id) ?? 0,
      billedSatang: i.billedSatang,
    });
    if (shown === current) return { ...i, paper };
    // The paper's net is smaller than the invoice's now, so its services are scaled to it (the invoice's own, which carry the
    // debit notes', are for what it comes to now): the paper's withholding is then what the payment dialog offers for the same
    // billed share. An invoice that comes to nothing now has nothing to scale by — it keeps the invoice's own.
    const paperNet = Math.max(0, paper.totalSatang - paper.creditedSatang + shown);
    const services = i.totalSatang > 0 ? mulDivRound([i.serviceBaseSatang, paperNet], i.totalSatang) : i.serviceBaseSatang;
    return { ...i, paper: { ...paper, debitedSatang: shown, serviceBaseSatang: services } };
  });
  let salespersonName = "";
  if (note.salespersonId) {
    const [sp] = await run(null, "SELECT name FROM salespeople WHERE id = ? LIMIT 1", [note.salespersonId]);
    salespersonName = str(sp?.name).trim();
  }
  const payments = await listPaymentsWhere("p.billingNoteId = ?", [id]);
  let defaultWhtPercent = 0;
  if (note.companyId) {
    const [company] = await run(null, "SELECT whtPercent FROM companies WHERE id = ? LIMIT 1", [note.companyId]);
    defaultWhtPercent = num(company?.whtPercent);
  }
  return {
    note,
    kind: "invoices",
    own: null,
    salespersonName,
    billingStatus: billingStatusOf(note, invoices),
    madeInvoice: null,
    invoices,
    outstandingSatang: note.status === "issued" ? billedOutstandingSatang(invoices.filter((i) => i.status === "issued")) : 0,
    receivedSatang: payments.filter((p) => !p.voidedAt).reduce((s, p) => s + p.amountSatang, 0),
    payments,
    defaultWhtPercent,
  };
}

// ── Money received against it ───────────────────────────────────────────────

export interface RecordedBillingPayment {
  receipts: { id: string; docNo: string; title: string }[];
  groupId: string;
}

/**
 * Money received against a billing note: spread over its invoices that still
 * owe (in its order), one payment row each, under one receipt per kind (a
 * plain one for goods, the tax invoice for services) — unless an outside
 * receipt's number is given. All in ONE transaction, under the note's lock
 * and its invoices' locks; never more than they owe now.
 */
export async function recordBillingPayment(noteId: string, input: PaymentInput, actor: Actor): Promise<RecordedBillingPayment> {
  const detail = await billingNoteDetail(noteId);
  if (!detail) throw new ApiError(404, "ไม่พบใบวางบิลนี้");
  // A note of typed items is a statement: no money is received against it (it is received on an invoice issued for it).
  if (detail.kind === "items") throw new ApiError(409, "ใบวางบิลแบบพิมพ์รายการเองรับชำระไม่ได้ — ออกใบแจ้งหนี้แล้วรับชำระที่ใบแจ้งหนี้");
  if (detail.note.status !== "issued") throw new ApiError(409, "ใบวางบิลนี้ถูกยกเลิกแล้ว — รับชำระไม่ได้");
  const problem = firstPaymentProblem(paymentProblems(input, { outstandingSatang: detail.outstandingSatang, today: bangkokDateString(new Date()) }));
  if (problem) throw new ApiError(400, problem);
  await assertBankAccountUsable(input.bankAccountId);
  const issuing = !input.externalReceiptNo;
  const versionId = issuing ? (await getSellerProfile()).versionId : null;
  if (issuing && !versionId) throw new ApiError(409, "ยังไม่ได้ตั้งข้อมูลบริษัทสำหรับพิมพ์บนใบเสร็จ — ไปที่ ตั้งค่าบัญชี ก่อน");
  const note = detail.note;

  return withTransaction(async (conn) => {
    const [bn] = await run(conn, "SELECT status FROM acc_documents WHERE id = ? FOR UPDATE", [noteId]);
    if (!bn || bn.status !== "issued") throw new ApiError(409, "ใบวางบิลนี้เปลี่ยนไปแล้ว — กรุณาเปิดหน้านี้ใหม่");
    const invoices = (await billedInvoices(conn, noteId)).filter((i) => i.status === "issued");
    if (invoices.length === 0) throw new ApiError(409, "ใบแจ้งหนี้ในใบวางบิลนี้ไม่มียอดค้างชำระแล้ว");
    const ids = invoices.map((i) => i.id);
    const live = await run(
      conn,
      `SELECT id, documentId, amountSatang, receiptId, vatSatang FROM acc_payments WHERE documentId IN (${marks(ids.length)}) AND voidedAt IS NULL FOR UPDATE`,
      ids
    );
    for (const inv of invoices) {
      const own = live.filter((p) => String(p.documentId) === inv.id);
      inv.paidSatang = own.reduce((s, p) => s + num(p.amountSatang), 0);
      inv.vatPaidSatang = await vatOnLivePayments(conn, own, inv);
    }
    const owed = billedOutstandingSatang(invoices);
    if (input.amountSatang > owed) {
      throw new ApiError(409, owed > 0 ? `ยอดเกินยอดค้างชำระของใบวางบิล — ตอนนี้ค้างอยู่ ${formatSatang(owed)} บาท` : "ใบแจ้งหนี้ในใบวางบิลนี้ไม่มียอดค้างชำระแล้ว");
    }
    const shares = spreadBillingPayment(invoices, input);
    const now = new Date().toISOString();
    const groupId = crypto.randomUUID();

    // One receipt per kind: the goods' plain receipt, the services' tax invoice.
    const receiptOf = new Map<boolean, { id: string; docNo: string; title: string }>();
    if (issuing) {
      for (const kind of [false, true]) {
        const mine = shares.filter((s) => s.receiptIsTaxInvoice === kind);
        if (mine.length === 0) continue;
        const amount = mine.reduce((s, x) => s + x.amountSatang, 0);
        const receipt = await insertReceiptTx(conn, {
          pays: note,
          relatedDocId: noteId,
          paidDate: input.paidDate,
          amountSatang: amount,
          vatSatang: mine.reduce((s, x) => s + x.vatSatang, 0),
          isTaxInvoice: kind,
          versionId: versionId!,
          actor,
          now,
        });
        const title = receiptTitle(kind);
        receiptOf.set(kind, { ...receipt, title });
        await writeAudit(conn, {
          ...actor,
          action: "doc.issue",
          documentId: receipt.id,
          docNo: receipt.docNo,
          detail: `ออก${title} · ${note.buyerName} · ${formatSatang(amount)} บาท · ตามใบวางบิล ${note.docNo} (${mine.length} ใบแจ้งหนี้)`,
        });
      }
    }

    const docNoOf = new Map(invoices.map((i) => [i.id, i.docNo]));
    for (const s of shares) {
      const receipt = receiptOf.get(s.receiptIsTaxInvoice) ?? null;
      await insertPaymentTx(conn, {
        documentId: s.invoiceId,
        receiptId: receipt?.id ?? null,
        input: {
          ...input,
          amountSatang: s.amountSatang,
          whtSatang: s.whtSatang,
          whtPercent: s.whtSatang > 0 ? input.whtPercent : 0,
          feeSatang: s.feeSatang,
        },
        actor,
        now,
        vatSatang: s.vatSatang,
        billingNoteId: noteId,
        groupId,
      });
      await recomputePaidSatang(conn, s.invoiceId);
      const [inv] = await run(conn, "SELECT salesRecordId FROM acc_documents WHERE id = ?", [s.invoiceId]);
      await syncSaleReceiptRef(conn, strOrNull(inv?.salesRecordId), s.invoiceId);
      await writeAudit(conn, {
        ...actor,
        action: "payment.create",
        documentId: s.invoiceId,
        docNo: docNoOf.get(s.invoiceId) ?? null,
        detail: `รับชำระ ${formatSatang(s.amountSatang)} บาท ตามใบวางบิล ${note.docNo}${receipt ? ` · ใบเสร็จ ${receipt.docNo}` : ` · ใบเสร็จจากที่อื่น ${input.externalReceiptNo}`}`,
      });
    }
    const receipts = [...receiptOf.values()];
    const parts = [
      `รับชำระ ${formatSatang(input.amountSatang)} บาท (${methodLabel(input.method)} ${formatDisplayDate(input.paidDate)}) · ${shares.length} ใบแจ้งหนี้`,
      input.whtSatang > 0 ? `หัก ณ ที่จ่าย ${input.whtPercent}% ${formatSatang(input.whtSatang)}` : null,
      input.feeSatang > 0 ? `ค่าธรรมเนียม ${formatSatang(input.feeSatang)}` : null,
      receipts.length > 0 ? `ใบเสร็จ ${receipts.map((r) => r.docNo).join(", ")}` : `ใบเสร็จจากที่อื่น ${input.externalReceiptNo}`,
    ].filter(Boolean);
    await writeAudit(conn, { ...actor, action: "payment.create", documentId: noteId, docNo: note.docNo, detail: parts.join(" · ") });
    return { receipts, groupId };
  });
}
