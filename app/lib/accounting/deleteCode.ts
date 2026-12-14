import "server-only";
import { randomInt, timingSafeEqual } from "crypto";
import type { ResultSetHeader } from "mysql2";
import type { PoolConnection } from "mysql2/promise";
import { ApiError } from "../apiHelpers";
import { formatDisplayDateTime } from "../dateFormat";
import { renderEmail } from "../emailHtml";
import { sendSystemHtmlEmail, isMailConfigured } from "../mailer";
import { claimOtpIssue, clearOtpAttempts, OTP_TOO_MANY_ATTEMPTS, resetOtpAttempts, takeOtpAttempt } from "../otpAttempts";
import { PASSWORD_OTP_EMAIL } from "../passwordReset";
import { getSetting, setSetting } from "../settingsStore";
import { getAccDocument, deletionImpact, type AccDocument } from "./documents";
import { docTypeLabel } from "./exportRules";
import { formatSatang } from "./money";

// Deleting an ISSUED (or voided) accounting document takes a 6-digit code emailed to the owner's fixed inbox
// (the owner, 2026-12-13, Q6 — "ถ้าจะลบให้ส่งรหัสไปที่ email … ส่งรหัสยืนยัน 6 ตัว แล้วเอากลับมากรอกถึงลบได้"), in
// place of the password, for every kind of document: they are all rows of acc_documents and go through ONE path,
// DELETE /api/accounting/documents/[id] → deleteAccDocument. A draft is still deleted at once; voiding keeps the
// password. The commission rate table's code (commissionRates.ts, ARCHITECTURE.md §8h) is the model, and the OTP
// rules of the rest of the site apply (otpAttempts.ts):
//   • ONE key for every document delete, so there is one live code at a time and a new request replaces the old
//     one; at most one code a minute and five an hour (claimOtpIssue);
//   • the code is stored WITH the document and the user it was asked for — it opens that delete and no other;
//   • a guess is taken before it is compared (five, the fifth wrong one wipes the code);
//   • the code is spent in the same transaction that deletes (spendDeleteCodeTx), so two tabs with one code delete
//     once, and a delete refused inside the transaction gives the code back with the rollback.
// The address is the fixed PASSWORD_OTP_EMAIL — never the contact email, which an admin session can change.
// The same code also opens a BATCH delete (bulkDelete.ts, Q8, the owner 2026-12-14): it is bound to the exact set of
// documents instead of one, under the same key — so there is still one live code at a time — and everything below that
// is not about the document (issuing, the guess-taking read, spending, clearing) is shared with it.

interface Actor {
  userId: string;
  username: string;
}

export const DELETE_CODE_TTL_MINUTES = 10;
const OTP_KEY = "acc_delete_otp";
const STATE_KEY = `${OTP_KEY}_state`;

const NO_REQUEST = "ไม่มีคำขอลบเอกสารนี้ หรือรหัสหมดอายุแล้ว กรุณาขอรหัสใหม่";

/** The amber box that ends every delete-code email. */
export const NOT_YOU_WARNING = "ถ้าไม่ใช่คุณเป็นคนขอ อย่ากรอกรหัสนี้ที่ไหน และตรวจสอบความปลอดภัยของบัญชีผู้ดูแลระบบทันที";

/** What the owner is told the document is: its type in Thai and its number — a customer PO has the customer's. */
function documentName(doc: Pick<AccDocument, "docType" | "docNo" | "isTaxInvoice" | "customerPoNo">): { name: string; number: string } {
  if (doc.docType === "SO") return { name: `PO ลูกค้า ${doc.customerPoNo}`.trim(), number: doc.customerPoNo };
  const number = doc.docNo ?? "";
  return { name: `${docTypeLabel(doc.docType, doc.isTaxInvoice)} ${number}`.trim(), number };
}

export interface DeleteCodeEmailInput {
  otp: string;
  doc: Pick<AccDocument, "docType" | "docNo" | "isTaxInvoice" | "customerPoNo" | "buyerName" | "totalSatang" | "status">;
  username: string;
  /** When — an ISO instant, shown in Thai time. */
  at: string;
  minutes: number;
}

/** The email carrying the code: the code, and which document it deletes — nothing else about the customer. */
export function deleteCodeEmail(c: DeleteCodeEmailInput): { subject: string; html: string; text: string } {
  const { name, number } = documentName(c.doc);
  const { html, text } = renderEmail({
    title: "ยืนยันการลบเอกสารบัญชี",
    intro: "มีการขอลบเอกสารบัญชี ถ้าเป็นคุณเอง ให้นำรหัสด้านล่างไปกรอกในหน้าต่างลบเอกสาร",
    blocks: [
      { kind: "code", code: c.otp, note: `ใช้ได้ ${c.minutes} นาที และใช้ได้ครั้งเดียว · อย่าบอกรหัสนี้กับใคร` },
      {
        kind: "facts",
        rows: [
          ["เอกสาร", name],
          ["ลูกค้า", c.doc.buyerName],
          ["ยอดรวม", `${formatSatang(c.doc.totalSatang)} บาท`],
          ["สถานะ", c.doc.status === "void" ? "ยกเลิกแล้ว" : "ออกแล้ว"],
          ["ขอโดย", c.username],
          ["เวลา", `${formatDisplayDateTime(c.at)} (เวลาไทย)`],
        ],
      },
      { kind: "note", text: "รหัสนี้ใช้ลบได้เฉพาะเอกสารใบนี้เท่านั้น" },
    ],
    warning: NOT_YOU_WARNING,
  });
  return { subject: `[รหัสยืนยัน] ลบเอกสาร ${c.doc.docType === "SO" ? name : number}`, html, text };
}

/** What a code is asked for: one document, or the exact set of a batch. */
export type DeleteCodeBinding = { documentId: string } | { documentIds: string[] };

/**
 * Makes the one live code for `binding`, as `actor`, and emails it to the owner (`makeEmail` builds the message from
 * the code and the instant, an ISO string). `allowed: false` when codes are asked for too often (one a minute, five an
 * hour — every delete, single or batch, shares them). A code whose email failed is withdrawn (502). The caller has
 * already refused what must not be asked for and checked that mail is set up.
 */
export async function issueDeleteCode(
  actor: Actor,
  binding: DeleteCodeBinding,
  makeEmail: (otp: string, at: string) => { subject: string; html: string; text: string }
): Promise<{ allowed: true } | { allowed: false; retryAfterSeconds: number }> {
  const claim = await claimOtpIssue(OTP_KEY);
  if (!claim.allowed) return claim;
  const now = Date.now();
  const otp = randomInt(100000, 1000000).toString();
  await setSetting(STATE_KEY, JSON.stringify({ otp, expiresAt: now + DELETE_CODE_TTL_MINUTES * 60 * 1000, ...binding, userId: actor.userId }));
  await resetOtpAttempts(OTP_KEY);
  try {
    const email = makeEmail(otp, new Date(now).toISOString());
    await sendSystemHtmlEmail(PASSWORD_OTP_EMAIL, email.subject, email.html, email.text);
  } catch (error) {
    console.error("[accounting] the delete code email failed:", error);
    await setSetting(STATE_KEY, "");
    throw new ApiError(502, "ส่งอีเมลรหัสยืนยันไม่สำเร็จ กรุณาลองใหม่");
  }
  return { allowed: true };
}

/**
 * Emails a code for deleting `documentId`. Refused — before a code is used up and before anything is sent — for a
 * document that is not there (404), a draft (400: it needs no code), one that cannot be deleted (409, the reason
 * the dialog gives), or mail that is not set up (503). `allowed: false` when codes are asked for too often. A code
 * whose email failed is withdrawn (502).
 */
export async function requestDeleteCode(
  documentId: string,
  actor: Actor
): Promise<{ allowed: true } | { allowed: false; retryAfterSeconds: number }> {
  const impact = await deletionImpact(documentId);
  if (!impact) throw new ApiError(404, "ไม่พบเอกสารนี้");
  if (impact.status === "draft") throw new ApiError(400, "ใบร่างลบได้ทันที ไม่ต้องใช้รหัสยืนยัน");
  if (impact.blockedReason) throw new ApiError(409, impact.blockedReason);
  const doc = await getAccDocument(documentId);
  if (!doc) throw new ApiError(404, "ไม่พบเอกสารนี้");
  if (!isMailConfigured()) throw new ApiError(503, "ระบบอีเมลยังไม่ได้ตั้งค่า จึงส่งรหัสยืนยันไม่ได้");
  return issueDeleteCode(actor, { documentId }, (otp, at) =>
    deleteCodeEmail({ otp, doc, username: actor.username, at, minutes: DELETE_CODE_TTL_MINUTES })
  );
}

function sameCode(expected: string, typed: string): boolean {
  const a = Buffer.from(expected);
  const b = Buffer.from(typed);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** The stored state, as far as it is trusted: every field is checked before it is believed. */
export interface DeleteCodeState {
  otp?: unknown;
  expiresAt?: unknown;
  documentId?: unknown;
  documentIds?: unknown;
  userId?: unknown;
}

/**
 * The code typed, against the live code — which must be for what `isForThis` says (one document, or one batch), asked
 * for by `actor`, and not expired: 400 for anything but six digits, for no request / an expired code / a code asked for
 * something else or by another user (one answer for all), for a wrong code and for too many wrong ones. The guess is
 * taken BEFORE comparing, so a burst cannot get more than five.
 *
 * Returns the stored state it read: the delete spends exactly that code, inside its transaction
 * (`spendDeleteCodeTx`). Call this BEFORE the transaction — it spends nothing itself.
 */
export async function checkStoredDeleteCode(typed: unknown, actor: Actor, isForThis: (state: DeleteCodeState) => boolean): Promise<string> {
  if (typeof typed !== "string" || !/^\d{6}$/.test(typed.trim())) throw new ApiError(400, "กรุณากรอกรหัส 6 หลักจากอีเมล");
  const code = typed.trim();
  const raw = await getSetting(STATE_KEY);
  let state: DeleteCodeState | null = null;
  try {
    state = raw ? JSON.parse(raw) : null;
  } catch {
    state = null;
  }
  if (!raw || !state || !isForThis(state) || state.userId !== actor.userId || typeof state.otp !== "string" || !(Number(state.expiresAt) > Date.now())) {
    throw new ApiError(400, NO_REQUEST);
  }
  const attempt = await takeOtpAttempt(OTP_KEY);
  const wrong = !sameCode(state.otp, code);
  if (!attempt.allowed || (wrong && attempt.last)) {
    await setSetting(STATE_KEY, "");
    throw new ApiError(400, OTP_TOO_MANY_ATTEMPTS);
  }
  if (wrong) throw new ApiError(400, "รหัสยืนยันไม่ถูกต้อง");
  return raw;
}

/**
 * The code typed, for deleting the ONE document `documentId` as `actor` (see `checkStoredDeleteCode`). A code asked
 * for a batch never opens it, even a batch of just this document.
 */
export async function checkDeleteCode(typed: unknown, documentId: string, actor: Actor): Promise<string> {
  return checkStoredDeleteCode(typed, actor, (state) => state.documentId === documentId && state.documentIds === undefined);
}

/**
 * Spends the code that `checkDeleteCode` read — run INSIDE the delete's transaction. It blanks the stored state
 * only if it is still that very one, so two requests with one code delete once (the second gets 409), and a delete
 * the transaction then refuses rolls this back: the code stays good for another try.
 */
export async function spendDeleteCodeTx(conn: Pick<PoolConnection, "query">, raw: string): Promise<void> {
  const [result] = await conn.query<ResultSetHeader>("UPDATE settings SET value = '' WHERE name = ? AND value = ?", [STATE_KEY, raw]);
  if (result.affectedRows !== 1) throw new ApiError(409, "รหัสนี้ถูกใช้ไปแล้ว กรุณาขอรหัสใหม่");
}

/** After a delete went through: the next code starts with a clean count. Never an error — the delete has happened. */
export async function clearDeleteCodeAttempts(): Promise<void> {
  try {
    await clearOtpAttempts(OTP_KEY);
  } catch (error) {
    console.error("[accounting] could not reset the delete code's attempts:", error);
  }
}
