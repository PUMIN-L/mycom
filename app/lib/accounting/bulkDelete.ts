import "server-only";
import type { PoolConnection } from "mysql2/promise";
import { ApiError } from "../apiHelpers";
import { withTransaction } from "../db";
import { formatDisplayDateTime } from "../dateFormat";
import { renderEmail, type EmailBlock } from "../emailHtml";
import { isMailConfigured } from "../mailer";
import {
  checkStoredDeleteCode,
  clearDeleteCodeAttempts,
  DELETE_CODE_TTL_MINUTES,
  issueDeleteCode,
  NOT_YOU_WARNING,
  spendDeleteCodeTx,
} from "./deleteCode";
import { deleteAccDocumentTx, deletionImpactTx, deletionTargets, type DeletionImpact, type DeletionTarget } from "./documents";
import { docTypeLabel } from "./exportRules";
import { formatSatang } from "./money";
import { parseDocNo } from "./numbering";
import type { AccDocStatus, AccDocType } from "./types";

// Deleting MANY accounting documents at once, with ONE emailed code (the owner, 2026-12-14, Q8: "ทำให้เลือกลบพร้อมกัน
// หลายๆใบได้ด้วย ถ้าอยากเลือกลบ"). It is Q6's single-document delete (deleteCode.ts, documents.ts) done in a batch, and
// every rule of that stands:
//   • what can be deleted is deleted, what cannot is SKIPPED — and the owner is told which and why BEFORE the code is
//     sent, from a preview that runs the whole batch inside a transaction that is always rolled back;
//   • the code goes to the owner's fixed inbox, lasts 10 minutes, is used once, is bound to the user who asked AND to
//     the exact set of selected documents (another selection needs a new code), shares Q6's key (so one live code at a
//     time, one a minute and five an hour, five guesses taken before comparing) and is spent inside the transaction;
//   • drafts alone need no code; voiding keeps the password.
//
// The ORDER matters. A document is deleted only when nothing is left that holds it — a payment, a receipt, a credit
// note, a billing note, an invoice delivered from it — so each pass goes receipts, credit notes, debit notes, invoices,
// billing notes, customer POs, and looks at each document's impact AFTER the ones before it have gone: a receipt goes
// before its invoice, which then has no live payment left. A document is left for the next pass when something that is
// also in the batch still holds it (an invoice on an open billing note: the note goes first, in the same pass, because
// it comes after the invoice in the order); passes repeat until one deletes nothing, and what is left is skipped.
// Within one type the LATEST number goes first, so each latest number goes back to the counter in turn.

interface Actor {
  userId: string;
  username: string;
}

/** The most documents one batch takes — thousands of queries a batch, and one email lists them all. */
export const BULK_DELETE_LIMIT = 100;

/** A document in a batch's answer: enough to name it and say what it was. A document that is not there has only its `id`. */
export interface BulkDeleteItem {
  id: string;
  docType: AccDocType | "";
  docNo: string | null;
  /** A customer PO's own number — the customer's. "" on every other document. */
  customerPoNo: string;
  buyerName: string;
  totalSatang: number;
  status: AccDocStatus | "";
}
export interface BulkDeleteSkipped extends BulkDeleteItem {
  /** Why it stays, in Thai — the single delete's own words. */
  reason: string;
}
export interface BulkDeleteOutcome {
  /** In the order they were (or would be) deleted. */
  deleted: BulkDeleteItem[];
  /** In the order they were selected. */
  skipped: BulkDeleteSkipped[];
}
export interface BulkDeletePreview extends BulkDeleteOutcome {
  /**
   * The code is needed: a selected document that exists is not a draft — the very rule `bulkDelete` applies, so the
   * screen is never offered a delete the server then refuses. (Not "something that would be deleted is not a draft":
   * with a draft to go and an issued one that stays, `bulkDelete` still asks for the code.)
   */
  needsCode: boolean;
}

const NOT_FOUND = "ไม่พบเอกสารนี้ (อาจถูกลบไปแล้ว)";
const LIVE_PAYMENTS = "มีรายการรับชำระแล้ว — ยกเลิกรายการรับชำระก่อนจึงจะลบได้";
const DEPENDENT_DOCS = "มีเอกสารอื่นอ้างถึงใบนี้ — ลบเอกสารนั้นก่อน";
const AUDIT_NOTE_WITH_CODE = " (ลบหลายใบพร้อมกัน · ยืนยันด้วยรหัสจากอีเมล)";
const AUDIT_NOTE_NO_CODE = " (ลบหลายใบพร้อมกัน)";

// ── The ids ──────────────────────────────────────────────────────────────────

/** The ids of a batch: 1 to 100 distinct, non-empty strings — else 400 in Thai. Handed back as given. */
export function validateBulkDeleteIds(ids: unknown): string[] {
  if (!Array.isArray(ids) || ids.length === 0) throw new ApiError(400, "กรุณาเลือกเอกสารที่ต้องการลบ");
  if (ids.length > BULK_DELETE_LIMIT) throw new ApiError(400, `เลือกได้ครั้งละไม่เกิน ${BULK_DELETE_LIMIT} ใบ`);
  if (ids.some((id) => typeof id !== "string" || id.trim() === "")) throw new ApiError(400, "รายการเอกสารที่เลือกไม่ถูกต้อง");
  if (new Set(ids).size !== ids.length) throw new ApiError(400, "มีเอกสารที่เลือกซ้ำกัน");
  return ids as string[];
}

/** What the code is bound to: the ids, sorted — the same set in any order is the same batch. */
const sortedIds = (ids: readonly string[]): string[] => [...ids].sort();

// ── The batch ────────────────────────────────────────────────────────────────

/**
 * A delete refused from INSIDE `deleteAccDocumentTx` — after the impact check, so after some writes (a deposit still
 * deducted, a number exhausted, …). The transaction cannot be carried on from, so it surfaces for the caller to roll
 * back and run the batch again with `id` skipped (`message` is the reason).
 */
export class BulkDocRefused extends Error {
  id: string;
  constructor(id: string, message: string) {
    super(message);
    this.name = "BulkDocRefused";
    this.id = id;
  }
}

const TYPE_ORDER: Record<string, number> = { RE: 0, CN: 1, DN: 2, INV: 3, BN: 4, SO: 5 };

/** Receipts → credit notes → debit notes → invoices → billing notes → customer POs; within a type the latest number first, drafts last. */
function compareForDelete(a: DeletionTarget, b: DeletionTarget): number {
  const byType = (TYPE_ORDER[a.docType] ?? 9) - (TYPE_ORDER[b.docType] ?? 9);
  if (byType !== 0) return byType;
  if (!a.docNo || !b.docNo) return a.docNo ? -1 : b.docNo ? 1 : 0;
  const pa = parseDocNo(a.docNo);
  const pb = parseDocNo(b.docNo);
  if (pa && pb) return pa.period !== pb.period ? (pa.period < pb.period ? 1 : -1) : pb.seq - pa.seq;
  if (pa || pb) return pa ? -1 : 1;
  return a.docNo < b.docNo ? 1 : a.docNo > b.docNo ? -1 : 0;
}

const itemOf = (t: DeletionTarget): BulkDeleteItem => ({
  id: t.id,
  docType: t.docType,
  docNo: t.docNo,
  customerPoNo: t.customerPoNo,
  buyerName: t.buyerName,
  totalSatang: t.totalSatang,
  status: t.status,
});
const unknownItem = (id: string): BulkDeleteItem => ({ id, docType: "", docNo: null, customerPoNo: "", buyerName: "", totalSatang: 0, status: "" });

/** Why this impact stops a delete — the same three conditions the single delete's dialog refuses on. Null when it may go. */
function whyBlocked(impact: DeletionImpact): string | null {
  if (impact.blockedReason) return impact.blockedReason;
  if (impact.livePayments > 0) return LIVE_PAYMENTS;
  if (impact.dependentDocs > 0) return DEPENDENT_DOCS;
  return null;
}

/**
 * Runs the batch inside the transaction `conn` belongs to: passes over what is left, deleting each document whose
 * impact allows it NOW, until a pass deletes nothing; the rest are skipped with their reasons. `codeUsed` says the
 * emailed code confirmed the batch (so issued and voided documents may go; without it only a draft may — one issued in
 * another tab since is refused by the delete under its lock). `refused` holds documents an earlier try of this batch
 * had refused from inside their delete: they are skipped with that reason, unlooked-at.
 *
 * A refusal from inside a delete throws `BulkDocRefused` — the caller rolls back and tries again. Any other error is a
 * real fault and is not caught.
 */
export async function runBulkDelete(
  conn: PoolConnection,
  ids: string[],
  actor: Actor,
  opts: { codeUsed: boolean; refused?: ReadonlyMap<string, string> }
): Promise<BulkDeleteOutcome> {
  const refused = opts.refused ?? new Map<string, string>();
  const auditNote = opts.codeUsed ? AUDIT_NOTE_WITH_CODE : AUDIT_NOTE_NO_CODE;
  const known = new Map((await deletionTargets(conn, ids)).map((t) => [t.id, t]));
  const skipped = new Map<string, BulkDeleteSkipped>();
  const candidates: DeletionTarget[] = [];
  for (const id of ids) {
    const target = known.get(id);
    if (!target) skipped.set(id, { ...unknownItem(id), reason: NOT_FOUND });
    else if (refused.has(id)) skipped.set(id, { ...itemOf(target), reason: refused.get(id)! });
    else candidates.push(target);
  }

  const deleted: BulkDeleteItem[] = [];
  const stays = new Map<string, BulkDeleteSkipped>();
  let remaining = candidates.sort(compareForDelete).map((t) => t.id);
  while (remaining.length > 0) {
    const left: string[] = [];
    for (const id of remaining) {
      const found = await deletionImpactTx(conn, id);
      if (!found) {
        skipped.set(id, { ...unknownItem(id), reason: NOT_FOUND }); // gone since the first look
        continue;
      }
      const why = whyBlocked(found.impact);
      if (why) {
        left.push(id);
        stays.set(id, { ...itemOf(found.doc), reason: why });
        continue;
      }
      try {
        await deleteAccDocumentTx(conn, id, actor, { confirmed: opts.codeUsed, auditNote });
      } catch (error) {
        if (error instanceof ApiError) throw new BulkDocRefused(id, error.message);
        throw error;
      }
      deleted.push(itemOf(found.doc));
    }
    if (left.length === remaining.length) {
      // A whole pass deleted nothing: what is left stays.
      for (const id of left) skipped.set(id, stays.get(id)!);
      break;
    }
    remaining = left;
  }
  return { deleted, skipped: ids.flatMap((id) => (skipped.has(id) ? [skipped.get(id)!] : [])) };
}

/**
 * Runs `attempt` with the documents refused so far; when a delete is refused from inside (`BulkDocRefused`) the attempt
 * has been rolled back, so it runs again with that document skipped. Each retry skips one more document, so at most
 * one more try than there are documents — never an endless loop. Any other error passes through.
 */
async function withRefusalRetry<T>(ids: string[], attempt: (refused: Map<string, string>) => Promise<T>): Promise<T> {
  const refused = new Map<string, string>();
  for (let tries = 0; tries <= ids.length; tries++) {
    try {
      return await attempt(refused);
    } catch (error) {
      if (!(error instanceof BulkDocRefused) || refused.has(error.id)) throw error;
      refused.set(error.id, error.message);
    }
  }
  throw new Error("ลบเอกสารหลายใบไม่สำเร็จ กรุณาลองใหม่");
}

/** Thrown out of the preview's transaction to roll it back — carries what the batch would have done. */
class PreviewRollback extends Error {
  outcome: BulkDeleteOutcome;
  constructor(outcome: BulkDeleteOutcome) {
    super("ตัวอย่างการลบ — ยกเลิกธุรกรรมโดยตั้งใจ");
    this.name = "PreviewRollback";
    this.outcome = outcome;
  }
}

async function previewOf(ids: string[], actor: Actor): Promise<BulkDeletePreview> {
  const outcome = await withRefusalRetry(ids, async (refused) => {
    try {
      await withTransaction(async (conn) => {
        // The whole batch really runs — so every later document sees what the earlier ones took away — and then the
        // transaction is thrown away: nothing is committed.
        throw new PreviewRollback(await runBulkDelete(conn, ids, actor, { codeUsed: true, refused }));
      });
    } catch (error) {
      if (error instanceof PreviewRollback) return error.outcome;
      throw error;
    }
    throw new Error("ดูตัวอย่างการลบไม่สำเร็จ กรุณาลองใหม่");
  });
  // An id that is not there has no status and, as in bulkDelete, does not ask for the code.
  return { ...outcome, needsCode: [...outcome.deleted, ...outcome.skipped].some((i) => i.status !== "" && i.status !== "draft") };
}

/** What deleting these documents would do — deleted and skipped, with reasons — and whether it needs the emailed code. Changes nothing. */
export async function previewBulkDelete(ids: unknown, actor: Actor): Promise<BulkDeletePreview> {
  return previewOf(validateBulkDeleteIds(ids), actor);
}

// ── The code ─────────────────────────────────────────────────────────────────

const statusLabel = (status: string) => (status === "draft" ? "ร่าง" : status === "void" ? "ยกเลิกแล้ว" : status ? "ออกแล้ว" : "");

/** What the owner is told a document is: its type in Thai and its number — a customer PO has the customer's. */
function itemName(i: BulkDeleteItem): string {
  if (!i.docType) return "เอกสารที่ไม่พบ";
  if (i.docType === "SO") return `PO ลูกค้า ${i.customerPoNo}`.trim();
  const label = docTypeLabel(i.docType, false);
  return i.docNo ? `${label} ${i.docNo}` : `${label} (ยังไม่มีเลขที่)`;
}

export interface BulkDeleteCodeEmailInput {
  otp: string;
  deleted: BulkDeleteItem[];
  skipped: BulkDeleteSkipped[];
  username: string;
  /** When — an ISO instant, shown in Thai time. */
  at: string;
  minutes: number;
}

/**
 * The email carrying the code for a batch: the code, how many documents and for how much, and a table of exactly
 * which — in the order they go — and which are skipped and why. Nothing else about the customers.
 */
export function bulkDeleteCodeEmail(c: BulkDeleteCodeEmailInput): { subject: string; html: string; text: string } {
  const count = c.deleted.length;
  const total = c.deleted.reduce((sum, d) => sum + d.totalSatang, 0);
  const blocks: EmailBlock[] = [
    { kind: "code", code: c.otp, note: `ใช้ได้ ${c.minutes} นาที และใช้ได้ครั้งเดียว · อย่าบอกรหัสนี้กับใคร` },
    {
      kind: "facts",
      rows: [
        ["จำนวนที่จะลบ", `${count} ใบ`],
        ["ยอดรวม", `${formatSatang(total)} บาท`],
        ["ขอโดย", c.username],
        ["เวลา", `${formatDisplayDateTime(c.at)} (เวลาไทย)`],
      ],
    },
    {
      kind: "table",
      title: "เอกสารที่จะลบ (ตามลำดับที่ลบ)",
      head: ["เอกสาร", "ลูกค้า", "ยอดรวม", "สถานะ"],
      rows: c.deleted.map((d) => [itemName(d), d.buyerName, formatSatang(d.totalSatang), statusLabel(d.status)]),
      alignRight: [2],
    },
  ];
  if (c.skipped.length > 0) {
    blocks.push({ kind: "table", title: "ข้ามไป (ลบไม่ได้)", head: ["เอกสาร", "เหตุผล"], rows: c.skipped.map((s) => [itemName(s), s.reason]) });
  }
  blocks.push({ kind: "note", text: "รหัสนี้ใช้ลบได้เฉพาะเอกสารชุดที่เลือกไว้เท่านั้น" });
  const { html, text } = renderEmail({
    title: "ยืนยันการลบเอกสารบัญชี",
    intro: "มีการขอลบเอกสารบัญชีหลายใบพร้อมกัน ถ้าเป็นคุณเอง ให้นำรหัสด้านล่างไปกรอกในหน้าต่างลบเอกสาร",
    blocks,
    warning: NOT_YOU_WARNING,
  });
  return { subject: `[รหัสยืนยัน] ลบเอกสาร ${count} ใบ`, html, text };
}

/**
 * Emails ONE code for deleting this batch: previews it first (nothing changes), so the owner is told which documents
 * would go and which are skipped before any code is used up. Refused — before a code is used up and before anything is
 * sent — for nothing deletable (409), only drafts selected (400: they go at once), or mail that is not set up (503).
 * `allowed: false` when codes are asked for too often (Q6's limits — one key for every delete). A code whose email
 * failed is withdrawn (502). The code opens this exact set of ids, for this user, and nothing else.
 */
export async function requestBulkDeleteCode(
  ids: unknown,
  actor: Actor
): Promise<{ allowed: true; preview: BulkDeletePreview } | { allowed: false; retryAfterSeconds: number }> {
  const valid = validateBulkDeleteIds(ids);
  const preview = await previewOf(valid, actor);
  if (preview.deleted.length === 0) throw new ApiError(409, "ไม่มีเอกสารที่ลบได้ในรายการที่เลือก");
  if (!preview.needsCode) throw new ApiError(400, "ใบร่างลบได้ทันที ไม่ต้องใช้รหัสยืนยัน");
  if (!isMailConfigured()) throw new ApiError(503, "ระบบอีเมลยังไม่ได้ตั้งค่า จึงส่งรหัสยืนยันไม่ได้");
  const issued = await issueDeleteCode(actor, { documentIds: sortedIds(valid) }, (otp, at) =>
    bulkDeleteCodeEmail({ otp, deleted: preview.deleted, skipped: preview.skipped, username: actor.username, at, minutes: DELETE_CODE_TTL_MINUTES })
  );
  return issued.allowed ? { allowed: true, preview } : issued;
}

/**
 * The code typed, for deleting exactly this batch as `actor` — `checkStoredDeleteCode`'s rules, and the stored ids must
 * equal these (sorted) exactly. A code asked for ONE document never opens a batch, even of just that document.
 * Returns the stored state it read, for `spendDeleteCodeTx`. Call it BEFORE the transaction.
 */
export async function checkBulkDeleteCode(typed: unknown, ids: unknown, actor: Actor): Promise<string> {
  const wanted = sortedIds(validateBulkDeleteIds(ids));
  return checkStoredDeleteCode(typed, actor, (state) => {
    const stored = state.documentIds;
    return state.documentId === undefined && Array.isArray(stored) && stored.length === wanted.length && wanted.every((id, i) => stored[i] === id);
  });
}

// ── Deleting ─────────────────────────────────────────────────────────────────

/**
 * Deletes the batch. Drafts alone go with no code; anything else needs the one emailed code for exactly this set
 * (`checkBulkDeleteCode`), which is SPENT inside the transaction before the first delete — in every try, so a try
 * that is rolled back gives it back. If nothing at all could be deleted the spend is still committed: the code was
 * used on that selection. The attempts are cleared after the commit. Returns what was deleted and what skipped.
 */
export async function bulkDelete(ids: unknown, code: unknown, actor: Actor): Promise<BulkDeleteOutcome> {
  const valid = validateBulkDeleteIds(ids);
  // Every selected document that exists is a draft → no code. (The delete checks again under its lock.)
  const found = await deletionTargets(null, valid);
  const raw = found.every((t) => t.status === "draft") ? null : await checkBulkDeleteCode(code, valid, actor);
  const outcome = await withRefusalRetry(valid, (refused) =>
    withTransaction(async (conn) => {
      if (raw !== null) await spendDeleteCodeTx(conn, raw);
      return runBulkDelete(conn, valid, actor, { codeUsed: raw !== null, refused });
    })
  );
  if (raw !== null) await clearDeleteCodeAttempts();
  return outcome;
}
