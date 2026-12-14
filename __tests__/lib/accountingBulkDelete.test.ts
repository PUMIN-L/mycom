// @vitest-environment node
/**
 * Deleting MANY accounting documents at once with ONE emailed code (lib/accounting/bulkDelete.ts — the owner,
 * 2026-12-14, Q8: "ทำให้เลือกลบพร้อมกันหลายๆใบได้ด้วย ถ้าอยากเลือกลบ"), on Q6's single-document code (deleteCode.ts):
 *  • at most 100 documents, no duplicates; the order is receipts, credit notes, debit notes, invoices, billing notes,
 *    customer POs, the latest number of a type first — so a receipt goes before its invoice;
 *  • what can be deleted is, what cannot is SKIPPED with the reason the single-delete dialog gives;
 *  • the preview runs the whole delete inside a transaction that is always rolled back;
 *  • a refusal from inside a delete (after partial writes) rolls the batch back and runs it again without that document;
 *  • ONE code, bound to the user AND the exact set of ids; drafts alone need none; the code is spent inside the
 *    transaction before the first delete.
 * The database is a small fake world: documents that block one another, and a transaction that really rolls back.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { ApiError } from "@/app/lib/apiHelpers";

const settings = new Map<string, string>();
vi.mock("@/app/lib/settingsStore", () => ({
  getSetting: vi.fn(async (k: string) => settings.get(k) ?? null),
  setSetting: vi.fn(async (k: string, v: string) => {
    settings.set(k, v);
  }),
}));
vi.mock("@/app/lib/otpAttempts", () => ({
  claimOtpIssue: vi.fn(async () => ({ allowed: true })),
  takeOtpAttempt: vi.fn(async () => ({ allowed: true, last: false })),
  resetOtpAttempts: vi.fn(async () => {}),
  clearOtpAttempts: vi.fn(async () => {}),
  OTP_TOO_MANY_ATTEMPTS: "กรอกรหัส OTP ผิดเกินจำนวนที่กำหนด กรุณาขอรหัสใหม่",
}));
import { claimOtpIssue, clearOtpAttempts, resetOtpAttempts, takeOtpAttempt } from "@/app/lib/otpAttempts";
vi.mock("@/app/lib/db", () => ({ query: vi.fn(), withTransaction: vi.fn() }));
import { withTransaction } from "@/app/lib/db";
vi.mock("@/app/lib/mailer", () => ({ isMailConfigured: vi.fn(() => true), sendSystemHtmlEmail: vi.fn(async () => {}) }));
import { isMailConfigured, sendSystemHtmlEmail } from "@/app/lib/mailer";
vi.mock("@/app/lib/accounting/documents", () => ({
  getAccDocument: vi.fn(),
  deletionImpact: vi.fn(),
  deletionTargets: vi.fn(),
  deletionImpactTx: vi.fn(),
  deleteAccDocumentTx: vi.fn(),
}));
import { deleteAccDocumentTx, deletionImpactTx, deletionTargets } from "@/app/lib/accounting/documents";

import {
  BULK_DELETE_LIMIT,
  BulkDocRefused,
  bulkDelete,
  bulkDeleteCodeEmail,
  checkBulkDeleteCode,
  previewBulkDelete,
  requestBulkDeleteCode,
  runBulkDelete,
  validateBulkDeleteIds,
} from "@/app/lib/accounting/bulkDelete";
import { checkDeleteCode } from "@/app/lib/accounting/deleteCode";

const actor = { userId: "admin-001", username: "admin" };
const KEY = "acc_delete_otp";
const STATE = "acc_delete_otp_state";
const NONE = "ไม่มีคำขอลบเอกสารนี้ หรือรหัสหมดอายุแล้ว กรุณาขอรหัสใหม่";
const NOT_FOUND = "ไม่พบเอกสารนี้ (อาจถูกลบไปแล้ว)";
const LIVE = "มีรายการรับชำระแล้ว — ยกเลิกรายการรับชำระก่อนจึงจะลบได้";
const DEPENDENT = "มีเอกสารอื่นอ้างถึงใบนี้ — ลบเอกสารนั้นก่อน";
const BN_PAID = "ใบวางบิลนี้มีการรับชำระแล้ว — ยกเลิกรายการรับชำระก่อนจึงจะลบได้";
const SO_PAYOUTS = "มีประวัติการจ่ายค่าคอมของ PO นี้ — ลบไม่ได้ กด ยกเลิก PO แทน";
const INV_ON_BN = "ใบนี้อยู่ในใบวางบิล BN2026120001 — ยกเลิกหรือลบใบวางบิลนั้นก่อน";
const DEPOSIT = "ลบใบแจ้งหนี้ที่หักมัดจำก่อนจึงจะลบใบเสร็จมัดจำได้";
const WITH_CODE = " (ลบหลายใบพร้อมกัน · ยืนยันด้วยรหัสจากอีเมล)";
const NO_CODE = " (ลบหลายใบพร้อมกัน)";

// ── The fake world ───────────────────────────────────────────────────────────

interface FakeDoc {
  id: string;
  docType: string;
  status: string;
  docNo: string | null;
  customerPoNo: string;
  buyerName: string;
  totalSatang: number;
  /** Documents whose existence counts as a live payment on this one. */
  liveOn?: string[];
  /** Documents whose existence counts as "another document points at it". */
  dependents?: string[];
  /** Blocked with `reason` while any of `ids` still exists. */
  blockedBy?: { ids: string[]; reason: string };
  /** Always blocked, with this reason (impact.blockedReason). */
  blockedReason?: string;
  /** deleteAccDocumentTx refuses after the impact check, and after partial writes (a deposit still deducted…). */
  refuses?: string;
  /** deleteAccDocumentTx fails with a real fault. */
  crashes?: boolean;
}
let docs = new Map<string, FakeDoc>();
/** Everything that happened, in order: begin / spend / delete:<id> / commit / rollback. */
let events: string[] = [];
let impactCalls: string[] = [];
const conn = { query: vi.fn(), commit: vi.fn(async () => {}), rollback: vi.fn(async () => {}) };

const add = (id: string, docType: string, docNo: string | null, over: Partial<FakeDoc> = {}) => {
  docs.set(id, { id, docType, status: docNo ? "issued" : "draft", docNo, customerPoNo: "", buyerName: "บริษัท เอ จำกัด", totalSatang: 1000000, ...over });
};
const target = (d: FakeDoc) => ({
  id: d.id,
  docType: d.docType,
  status: d.status,
  docNo: d.docNo,
  customerPoNo: d.customerPoNo,
  buyerName: d.buyerName,
  totalSatang: d.totalSatang,
});
const item = (d: FakeDoc) => target(d);
/** The status the outside-the-transaction lookup of bulkDelete sees, when it differs from the truth (another tab). */
let staleStatus = new Map<string, string>();

function installWorld() {
  vi.mocked(deletionTargets).mockImplementation((async (c: unknown, ids: string[]) =>
    // In no particular order, as a SQL IN (…) returns them.
    [...ids]
      .filter((id) => docs.has(id))
      .sort()
      .map((id) => ({ ...target(docs.get(id)!), ...(c === null && staleStatus.has(id) ? { status: staleStatus.get(id)! } : {}) }))) as never);
  vi.mocked(deletionImpactTx).mockImplementation((async (_c: unknown, id: string) => {
    const d = docs.get(id);
    if (!d) return null;
    impactCalls.push(id);
    const alive = (ids: string[] = []) => ids.filter((i) => docs.has(i)).length;
    const blockedReason = d.blockedReason ?? (d.blockedBy && alive(d.blockedBy.ids) > 0 ? d.blockedBy.reason : null);
    return {
      doc: target(d),
      impact: {
        status: d.status,
        docNo: d.docNo,
        isLatestNumber: false,
        livePayments: alive(d.liveOn),
        dependentDocs: alive(d.dependents),
        blockedReason,
        sale: null,
        machines: { total: 0, withHistory: 0 },
        receiptPayment: null,
        fromOrder: null,
      },
    };
  }) as never);
  vi.mocked(deleteAccDocumentTx).mockImplementation((async (_c: unknown, id: string, _a: unknown, opts: { confirmed: boolean }) => {
    const d = docs.get(id);
    if (!d) throw new ApiError(404, "ไม่พบเอกสารนี้");
    // What the real one does under the lock: an issued document needs the code that was checked.
    if (d.status !== "draft" && !opts.confirmed) {
      throw new ApiError(409, "เอกสารนี้เพิ่งถูกออกเป็นเอกสารจริง — กดลบอีกครั้ง (ต้องใช้รหัสยืนยันจากอีเมล)");
    }
    events.push(`delete:${id}`);
    docs.delete(id); // a partial write — a rolled-back transaction must give it back
    if (d.crashes) throw new Error("connection lost");
    if (d.refuses) throw new ApiError(409, d.refuses);
    return { docNo: d.docNo, releasedNumber: false, machinesDeleted: 0, machinesKept: 0, saleDeleted: false };
  }) as never);
  conn.query.mockImplementation((async (sql: string, params: unknown[]) => {
    if (/^UPDATE settings SET value = ''/.test(sql)) {
      events.push("spend");
      const [name, raw] = params as [string, string];
      if (raw !== "" && settings.get(name) === raw) {
        settings.set(name, "");
        return [{ affectedRows: 1 }, []];
      }
      return [{ affectedRows: 0 }, []];
    }
    throw new Error(`unexpected query: ${sql}`);
  }) as never);
  // A transaction that is real enough: a throw gives back every document and setting it touched.
  vi.mocked(withTransaction).mockImplementation((async (fn: (c: typeof conn) => Promise<unknown>) => {
    const docsBefore = new Map([...docs].map(([k, v]) => [k, { ...v }]));
    const settingsBefore = new Map(settings);
    events.push("begin");
    try {
      const result = await fn(conn);
      events.push("commit");
      await conn.commit();
      return result;
    } catch (error) {
      docs = docsBefore;
      settings.clear();
      for (const [k, v] of settingsBefore) settings.set(k, v);
      events.push("rollback");
      await conn.rollback();
      throw error;
    }
  }) as never);
}

const askedFor = (ids: string[], over: Record<string, unknown> = {}) =>
  settings.set(STATE, JSON.stringify({ otp: "123456", expiresAt: Date.now() + 60_000, documentIds: [...ids].sort(), userId: "admin-001", ...over }));
const run = (ids: string[], opts: { codeUsed?: boolean; refused?: Map<string, string> } = {}) =>
  runBulkDelete(conn as never, ids, actor, { codeUsed: true, ...opts });
const deletedIds = (r: { deleted: { id: string }[] }) => r.deleted.map((i) => i.id);
const deleteEvents = () => events.filter((e) => e.startsWith("delete:")).map((e) => e.slice(7));

beforeEach(() => {
  vi.clearAllMocks();
  settings.clear();
  docs = new Map();
  events = [];
  impactCalls = [];
  staleStatus = new Map();
  vi.mocked(isMailConfigured).mockReturnValue(true);
  vi.mocked(claimOtpIssue).mockResolvedValue({ allowed: true });
  vi.mocked(takeOtpAttempt).mockResolvedValue({ allowed: true, last: false });
  installWorld();
});

// ── The ids ──────────────────────────────────────────────────────────────────

describe("validateBulkDeleteIds", () => {
  it("accepts 1 to 100 distinct ids and hands them back as they were given", () => {
    expect(BULK_DELETE_LIMIT).toBe(100);
    expect(validateBulkDeleteIds(["b", "a"])).toEqual(["b", "a"]);
    const hundred = Array.from({ length: 100 }, (_, i) => `id-${i}`);
    expect(validateBulkDeleteIds(hundred)).toEqual(hundred);
  });

  it("refuses nothing selected, and more than 100 — saying the limit", () => {
    for (const none of [[], null, undefined, "abc", {}, 5]) {
      expect(() => validateBulkDeleteIds(none)).toThrow(expect.objectContaining({ status: 400, message: "กรุณาเลือกเอกสารที่ต้องการลบ" }));
    }
    const tooMany = Array.from({ length: 101 }, (_, i) => `id-${i}`);
    expect(() => validateBulkDeleteIds(tooMany)).toThrow(expect.objectContaining({ status: 400, message: "เลือกได้ครั้งละไม่เกิน 100 ใบ" }));
  });

  it("refuses a non-string or empty id, and a duplicate", () => {
    for (const bad of [[1], [null], [{}], ["a", ""], ["a", "   "], [["a"]], ["a", undefined]]) {
      expect(() => validateBulkDeleteIds(bad)).toThrow(expect.objectContaining({ status: 400, message: "รายการเอกสารที่เลือกไม่ถูกต้อง" }));
    }
    expect(() => validateBulkDeleteIds(["a", "b", "a"])).toThrow(expect.objectContaining({ status: 400, message: "มีเอกสารที่เลือกซ้ำกัน" }));
  });

  it("every entry point checks them first — no transaction, no code, no email", async () => {
    const bad = ["a", "a"];
    await expect(previewBulkDelete(bad, actor)).rejects.toMatchObject({ status: 400 });
    await expect(requestBulkDeleteCode(bad, actor)).rejects.toMatchObject({ status: 400 });
    await expect(bulkDelete(bad, "123456", actor)).rejects.toMatchObject({ status: 400 });
    await expect(bulkDelete([], undefined, actor)).rejects.toMatchObject({ status: 400 });
    expect(withTransaction).not.toHaveBeenCalled();
    expect(claimOtpIssue).not.toHaveBeenCalled();
    expect(sendSystemHtmlEmail).not.toHaveBeenCalled();
  });
});

// ── The passes ───────────────────────────────────────────────────────────────

describe("runBulkDelete — the order", () => {
  it("goes receipts, credit notes, debit notes, invoices, billing notes, customer POs", async () => {
    add("so1", "SO", null, { customerPoNo: "PO-1", status: "issued" });
    add("bn1", "BN", "BN2026120001");
    add("inv1", "INV", "INV2026120001");
    add("dn1", "DN", "DN2026120001");
    add("cn1", "CN", "CN2026120001");
    add("re1", "RE", "RE2026120001");
    const result = await run(["so1", "bn1", "inv1", "dn1", "cn1", "re1"]);
    expect(deletedIds(result)).toEqual(["re1", "cn1", "dn1", "inv1", "bn1", "so1"]);
    expect(deleteEvents()).toEqual(["re1", "cn1", "dn1", "inv1", "bn1", "so1"]);
    expect(result.skipped).toEqual([]);
  });

  it("within a type the LATEST number goes first — so each latest number goes back to the counter in turn; drafts last", async () => {
    add("a", "INV", "INV2026110009");
    add("b", "INV", "INV2026120002");
    add("c", "INV", null);
    add("d", "INV", "INV2026120010");
    add("e", "INV", "INV2026120001");
    add("f", "INV", null);
    const result = await run(["a", "b", "c", "d", "e", "f"]);
    // 2026-12 numbers newest first (10, 2, 1 — by number, not by text), then November, then the drafts as selected.
    expect(deletedIds(result)).toEqual(["d", "b", "e", "a", "c", "f"]);
  });

  it("a receipt goes before its invoice, which then has no live payment left", async () => {
    add("inv1", "INV", "INV2026120001", { liveOn: ["re1"] });
    add("re1", "RE", "RE2026120001");
    const result = await run(["inv1", "re1"]);
    expect(deletedIds(result)).toEqual(["re1", "inv1"]);
    expect(result.skipped).toEqual([]);
    // Looked at once — it was free by the time its turn came, so it needed no second pass.
    expect(impactCalls.filter((id) => id === "inv1")).toHaveLength(1);
  });

  it("an invoice on an open billing note waits for the next pass, after the note has gone", async () => {
    add("inv1", "INV", "INV2026120001", { blockedBy: { ids: ["bn1"], reason: INV_ON_BN } });
    add("bn1", "BN", "BN2026120001");
    const result = await run(["inv1", "bn1"]);
    expect(deletedIds(result)).toEqual(["bn1", "inv1"]);
    expect(impactCalls.filter((id) => id === "inv1")).toHaveLength(2); // blocked in pass 1, deleted in pass 2
    expect(result.skipped).toEqual([]);
  });

  it("asks for each document's impact under the batch's own connection, and deletes with the confirmed flag and the audit note", async () => {
    add("a", "INV", "INV2026120001");
    await run(["a"], { codeUsed: true });
    expect(deletionImpactTx).toHaveBeenCalledWith(conn, "a");
    expect(deleteAccDocumentTx).toHaveBeenCalledWith(conn, "a", actor, { confirmed: true, auditNote: WITH_CODE });
    add("b", "INV", null);
    await run(["b"], { codeUsed: false });
    expect(deleteAccDocumentTx).toHaveBeenLastCalledWith(conn, "b", actor, { confirmed: false, auditNote: NO_CODE });
  });

  it("describes each deleted document, in the order it was deleted", async () => {
    add("re1", "RE", "RE2026120004", { buyerName: "บริษัท บี", totalSatang: 250000 });
    add("so1", "SO", null, { status: "issued", customerPoNo: "PO-6611", totalSatang: 99 });
    const result = await run(["so1", "re1"]);
    expect(result.deleted).toEqual([
      { id: "re1", docType: "RE", docNo: "RE2026120004", customerPoNo: "", buyerName: "บริษัท บี", totalSatang: 250000, status: "issued" },
      { id: "so1", docType: "SO", docNo: null, customerPoNo: "PO-6611", buyerName: "บริษัท เอ จำกัด", totalSatang: 99, status: "issued" },
    ]);
  });
});

describe("runBulkDelete — what is skipped, and why", () => {
  it("an invoice whose payment's receipt is NOT selected stays, with the live-payment reason", async () => {
    add("inv1", "INV", "INV2026120001", { liveOn: ["re-other"], blockedReason: LIVE });
    add("re-other", "RE", "RE2026120009");
    add("inv2", "INV", "INV2026120002");
    const result = await run(["inv1", "inv2"]);
    expect(deletedIds(result)).toEqual(["inv2"]);
    expect(result.skipped).toEqual([{ ...item(docs.get("inv1")!), reason: LIVE }]);
  });

  it("uses the dialog's own words when only the counts say it is blocked", async () => {
    add("a", "INV", "INV2026120001", { liveOn: ["x"] });
    add("b", "INV", "INV2026120002", { dependents: ["x"] });
    add("x", "RE", "RE2026120001");
    const result = await run(["a", "b"]);
    expect(result.deleted).toEqual([]);
    expect(result.skipped.map((s) => [s.id, s.reason])).toEqual([
      ["a", LIVE],
      ["b", DEPENDENT],
    ]);
  });

  it("a billing note with live payments, and a customer PO with commission payouts, are skipped with their own reasons", async () => {
    add("bn1", "BN", "BN2026120001", { blockedReason: BN_PAID });
    add("so1", "SO", null, { status: "issued", customerPoNo: "PO-1", blockedReason: SO_PAYOUTS });
    const result = await run(["bn1", "so1"]);
    expect(result.deleted).toEqual([]);
    expect(result.skipped.map((s) => [s.id, s.reason])).toEqual([
      ["bn1", BN_PAID],
      ["so1", SO_PAYOUTS],
    ]);
    expect(deleteAccDocumentTx).not.toHaveBeenCalled();
  });

  it("an unknown id is skipped — and the skipped come back in the order they were selected, not the order tried", async () => {
    add("inv1", "INV", "INV2026120001", { blockedReason: LIVE });
    add("re1", "RE", "RE2026120001", { blockedReason: DEPENDENT });
    const result = await run(["inv1", "ghost", "re1"]);
    expect(result.deleted).toEqual([]);
    expect(result.skipped.map((s) => [s.id, s.reason])).toEqual([
      ["inv1", LIVE],
      ["ghost", NOT_FOUND],
      ["re1", DEPENDENT],
    ]);
    expect(result.skipped[1]).toMatchObject({ id: "ghost", docType: "", docNo: null, buyerName: "", totalSatang: 0, status: "" });
  });

  it("stops when a pass deletes nothing — each blocked document was looked at once, no endless loop", async () => {
    add("a", "INV", "INV2026120001", { blockedReason: LIVE });
    add("b", "INV", "INV2026120002", { blockedReason: LIVE });
    await run(["a", "b"]);
    expect(impactCalls).toEqual(["b", "a"]);
  });

  it("a skipped document does not stop the others", async () => {
    add("a", "INV", "INV2026120001", { blockedReason: LIVE });
    add("b", "INV", "INV2026120002");
    add("c", "CN", "CN2026120001");
    const result = await run(["a", "b", "c"]);
    expect(deletedIds(result)).toEqual(["c", "b"]);
    expect(result.skipped.map((s) => s.id)).toEqual(["a"]);
  });

  it("a document already refused by an earlier try is skipped with that reason, without being looked at again", async () => {
    add("a", "INV", "INV2026120001");
    add("b", "INV", "INV2026120002");
    const result = await run(["a", "b"], { refused: new Map([["b", DEPOSIT]]) });
    expect(deletedIds(result)).toEqual(["a"]);
    expect(result.skipped).toEqual([{ ...item(docs.get("b")!), reason: DEPOSIT }]);
    expect(impactCalls).toEqual(["a"]);
  });
});

describe("runBulkDelete — a refusal from inside a delete", () => {
  it("is not carried on from: it surfaces as a BulkDocRefused naming the document, for the caller to roll back", async () => {
    add("re1", "RE", "RE2026120001", { refuses: DEPOSIT });
    add("inv1", "INV", "INV2026120001");
    const failure = await run(["re1", "inv1"]).catch((e) => e);
    expect(failure).toBeInstanceOf(BulkDocRefused);
    expect(failure).toMatchObject({ id: "re1", message: DEPOSIT });
    // Nothing after it was touched in this transaction.
    expect(deleteEvents()).toEqual(["re1"]);
  });

  it("a real fault is not wrapped", async () => {
    add("re1", "RE", "RE2026120001", { crashes: true });
    const failure = await run(["re1"]).catch((e) => e);
    expect(failure).toBeInstanceOf(Error);
    expect(failure).not.toBeInstanceOf(BulkDocRefused);
    expect(failure.message).toBe("connection lost");
  });
});

// ── The preview ──────────────────────────────────────────────────────────────

describe("previewBulkDelete", () => {
  it("says what would happen — and changes nothing: the transaction is rolled back, never committed", async () => {
    add("re1", "RE", "RE2026120001");
    add("inv1", "INV", "INV2026120001", { liveOn: ["re1"] });
    add("inv2", "INV", "INV2026120002", { blockedReason: LIVE });
    const preview = await previewBulkDelete(["inv1", "inv2", "re1"], actor);
    expect(preview.deleted.map((i) => i.id)).toEqual(["re1", "inv1"]);
    expect(preview.skipped.map((i) => [i.id, i.reason])).toEqual([["inv2", LIVE]]);
    expect(preview.needsCode).toBe(true);
    expect(events).toEqual(["begin", "delete:re1", "delete:inv1", "rollback"]);
    expect(conn.commit).not.toHaveBeenCalled();
    expect(conn.rollback).toHaveBeenCalledTimes(1);
    // The documents are all still there.
    expect([...docs.keys()].sort()).toEqual(["inv1", "inv2", "re1"]);
  });

  it("needs no code when every selected document is a draft", async () => {
    add("d1", "INV", null);
    add("d2", "SO", null, { customerPoNo: "PO-1" });
    const preview = await previewBulkDelete(["d1", "d2", "ghost"], actor);
    expect(preview.needsCode).toBe(false);
    expect(preview.deleted.map((i) => i.id).sort()).toEqual(["d1", "d2"]);
  });

  // bulkDelete asks for the code whenever a selected document that exists is not a draft — so the preview must say the
  // same, or the screen would offer a delete the server then refuses, and the code could not be asked for either.
  it("needs the code as soon as a selected document is not a draft — even when only the drafts among them would go", async () => {
    add("d1", "INV", null);
    add("inv2", "INV", "INV2026120002", { blockedReason: LIVE });
    const preview = await previewBulkDelete(["d1", "inv2"], actor);
    expect(preview.deleted.map((i) => i.id)).toEqual(["d1"]);
    expect(preview.skipped.map((i) => i.id)).toEqual(["inv2"]);
    expect(preview.needsCode).toBe(true);
  });

  it("a refusal from inside a delete: the batch is rolled back and run again without that document, which is reported skipped", async () => {
    add("re1", "RE", "RE2026120001", { refuses: DEPOSIT });
    add("re2", "RE", "RE2026120002");
    add("inv1", "INV", "INV2026120001");
    const preview = await previewBulkDelete(["re1", "re2", "inv1"], actor);
    expect(preview.deleted.map((i) => i.id)).toEqual(["re2", "inv1"]);
    expect(preview.skipped).toEqual([{ ...item(docs.get("re1")!), reason: DEPOSIT }]);
    expect(withTransaction).toHaveBeenCalledTimes(2);
    expect(events.filter((e) => e === "rollback")).toHaveLength(2);
    expect(events).not.toContain("commit");
    expect(docs.has("re1") && docs.has("re2") && docs.has("inv1")).toBe(true);
  });

  it("tries at most once more than there are documents, even when every one of them refuses", async () => {
    add("a", "RE", "RE2026120003", { refuses: "ไม่ได้ข้อ 1" });
    add("b", "RE", "RE2026120002", { refuses: "ไม่ได้ข้อ 2" });
    add("c", "RE", "RE2026120001", { refuses: "ไม่ได้ข้อ 3" });
    const preview = await previewBulkDelete(["a", "b", "c"], actor);
    expect(preview.deleted).toEqual([]);
    expect(preview.skipped.map((s) => [s.id, s.reason])).toEqual([
      ["a", "ไม่ได้ข้อ 1"],
      ["b", "ไม่ได้ข้อ 2"],
      ["c", "ไม่ได้ข้อ 3"],
    ]);
    expect(withTransaction).toHaveBeenCalledTimes(4);
  });

  it("a real fault fails the batch — no retry, nothing is committed", async () => {
    add("re1", "RE", "RE2026120001", { crashes: true });
    add("re2", "RE", "RE2026120002");
    await expect(previewBulkDelete(["re1", "re2"], actor)).rejects.toThrow("connection lost");
    expect(withTransaction).toHaveBeenCalledTimes(1);
    expect(events).not.toContain("commit");
    expect(docs.size).toBe(2);
  });
});

// ── Asking for the code ──────────────────────────────────────────────────────

describe("requestBulkDeleteCode — asking for the code", () => {
  beforeEach(() => {
    add("inv2", "INV", "INV2026120002", { totalSatang: 6206000 });
    add("inv1", "INV", "INV2026120001", { totalSatang: 1000050 });
    add("so1", "SO", null, { status: "issued", customerPoNo: "PO-6611", buyerName: "บริษัท บี จำกัด", totalSatang: 100 });
    add("inv9", "INV", "INV2026120009", { blockedReason: LIVE, buyerName: "บริษัท ซี จำกัด" });
  });

  it("stores ONE code with the user and the sorted ids of the batch, shares Q6's key and limits, and emails the owner only", async () => {
    const before = Date.now();
    const result = await requestBulkDeleteCode(["so1", "inv2", "inv1", "inv9"], actor);
    expect(result).toMatchObject({ allowed: true, preview: { needsCode: true } });
    if (!result.allowed) throw new Error("not allowed");
    expect(result.preview.deleted.map((i) => i.id)).toEqual(["inv2", "inv1", "so1"]);
    expect(result.preview.skipped.map((i) => i.id)).toEqual(["inv9"]);
    const state = JSON.parse(settings.get(STATE)!);
    expect(state.otp).toMatch(/^\d{6}$/);
    // Every selected id — what is skipped included — sorted: a different selection needs a new code.
    expect(state.documentIds).toEqual(["inv1", "inv2", "inv9", "so1"]);
    expect(state.documentId).toBeUndefined();
    expect(state.userId).toBe("admin-001");
    expect(state.expiresAt).toBeGreaterThanOrEqual(before + 10 * 60 * 1000);
    expect(state.expiresAt).toBeLessThanOrEqual(Date.now() + 10 * 60 * 1000);
    expect(claimOtpIssue).toHaveBeenCalledWith(KEY);
    expect(resetOtpAttempts).toHaveBeenCalledWith(KEY);
    expect(sendSystemHtmlEmail).toHaveBeenCalledTimes(1);
    expect(vi.mocked(sendSystemHtmlEmail).mock.calls[0][0]).toBe("ampumin@gmail.com");
    // Looking at what would go changed nothing.
    expect(events).not.toContain("commit");
    expect(docs.size).toBe(4);
  });

  it("there is one live code at a time: a bulk code replaces a single one, and the other way round", async () => {
    settings.set(STATE, JSON.stringify({ otp: "111111", expiresAt: Date.now() + 60_000, documentId: "inv1", userId: "admin-001" }));
    await requestBulkDeleteCode(["inv1", "inv2"], actor);
    expect(JSON.parse(settings.get(STATE)!).documentIds).toEqual(["inv1", "inv2"]);
    expect(JSON.parse(settings.get(STATE)!).documentId).toBeUndefined();
  });

  it("the email: subject with the count; the code, the facts, the table in delete order, the skipped table, the note and the warning", async () => {
    await requestBulkDeleteCode(["so1", "inv2", "inv1", "inv9"], actor);
    const [, subject, html, text] = vi.mocked(sendSystemHtmlEmail).mock.calls[0];
    const otp = JSON.parse(settings.get(STATE)!).otp as string;
    expect(subject).toBe("[รหัสยืนยัน] ลบเอกสาร 3 ใบ");
    for (const body of [html, text]) {
      expect(body).toContain(otp);
      expect(body).toContain("ยืนยันการลบเอกสารบัญชี");
      expect(body).toContain("ใช้ได้ 10 นาที และใช้ได้ครั้งเดียว · อย่าบอกรหัสนี้กับใคร");
      expect(body).toContain("จำนวนที่จะลบ");
      expect(body).toContain("3 ใบ");
      // 62,060.00 + 10,000.50 + 1.00
      expect(body).toContain("72,061.50 บาท");
      expect(body).toContain("admin");
      expect(body).toContain("(เวลาไทย)");
      expect(body).toContain("INV2026120002");
      expect(body).toContain("INV2026120001");
      expect(body).toContain("PO ลูกค้า PO-6611");
      expect(body).toContain("บริษัท บี จำกัด");
      expect(body).toContain("62,060.00");
      expect(body).toContain("ออกแล้ว");
      expect(body.indexOf("INV2026120002")).toBeLessThan(body.indexOf("INV2026120001"));
      expect(body.indexOf("INV2026120001")).toBeLessThan(body.indexOf("PO ลูกค้า PO-6611"));
      expect(body).toContain("ข้ามไป (ลบไม่ได้)");
      expect(body).toContain("INV2026120009");
      expect(body).toContain(LIVE);
      expect(body).toContain("รหัสนี้ใช้ลบได้เฉพาะเอกสารชุดที่เลือกไว้เท่านั้น");
      expect(body).toContain("ถ้าไม่ใช่คุณเป็นคนขอ อย่ากรอกรหัสนี้ที่ไหน");
    }
  });

  it("a code asked for a draft too says ร่าง for it", async () => {
    add("d1", "INV", null, { buyerName: "บริษัท ดี จำกัด" });
    await requestBulkDeleteCode(["inv1", "d1"], actor);
    const [, , html, text] = vi.mocked(sendSystemHtmlEmail).mock.calls[0];
    expect(html).toContain("บริษัท ดี จำกัด");
    expect(text).toContain("ใบแจ้งหนี้ (ยังไม่มีเลขที่) | บริษัท ดี จำกัด | 10,000.00 | ร่าง");
  });

  it("nothing deletable: 409, before any code is used up or sent — and before the mail check", async () => {
    vi.mocked(isMailConfigured).mockReturnValue(false);
    await expect(requestBulkDeleteCode(["inv9", "ghost"], actor)).rejects.toMatchObject({ status: 409, message: "ไม่มีเอกสารที่ลบได้ในรายการที่เลือก" });
    expect(claimOtpIssue).not.toHaveBeenCalled();
    expect(sendSystemHtmlEmail).not.toHaveBeenCalled();
    expect(settings.has(STATE)).toBe(false);
  });

  it("only drafts selected: 400, they go at once with no code", async () => {
    add("d1", "INV", null);
    add("d2", "SO", null, { customerPoNo: "PO-2" });
    await expect(requestBulkDeleteCode(["d1", "d2", "ghost"], actor)).rejects.toMatchObject({ status: 400, message: "ใบร่างลบได้ทันที ไม่ต้องใช้รหัสยืนยัน" });
    expect(claimOtpIssue).not.toHaveBeenCalled();
    expect(sendSystemHtmlEmail).not.toHaveBeenCalled();
  });

  // Only a draft would go, but a skipped document is not a draft: bulkDelete then asks for the code (it cannot know
  // the skipped one stays), so the code must be askable — else the screen is at a dead end.
  it("only drafts deletable but an issued document selected too: the code is sent, and it opens exactly that delete", async () => {
    add("d1", "INV", null);
    const asked = await requestBulkDeleteCode(["d1", "inv9"], actor);
    expect(asked).toMatchObject({ allowed: true, preview: { needsCode: true } });
    const [, subject, , text] = vi.mocked(sendSystemHtmlEmail).mock.calls[0];
    expect(subject).toBe("[รหัสยืนยัน] ลบเอกสาร 1 ใบ");
    expect(text).toContain("ข้ามไป (ลบไม่ได้)");
    await expect(bulkDelete(["d1", "inv9"], undefined, actor)).rejects.toMatchObject({ status: 400, message: "กรุณากรอกรหัส 6 หลักจากอีเมล" });
    const code = JSON.parse(settings.get(STATE)!).otp as string;
    const result = await bulkDelete(["inv9", "d1"], code, actor);
    expect(result.deleted.map((i) => i.id)).toEqual(["d1"]);
    expect(result.skipped.map((i) => [i.id, i.reason])).toEqual([["inv9", LIVE]]);
  });

  it("cannot send without mail set up — says so, before a code is used up", async () => {
    vi.mocked(isMailConfigured).mockReturnValue(false);
    await expect(requestBulkDeleteCode(["inv1"], actor)).rejects.toMatchObject({ status: 503, message: "ระบบอีเมลยังไม่ได้ตั้งค่า จึงส่งรหัสยืนยันไม่ได้" });
    expect(claimOtpIssue).not.toHaveBeenCalled();
    expect(settings.has(STATE)).toBe(false);
  });

  it("asked too often: says how long to wait, stores and sends nothing", async () => {
    vi.mocked(claimOtpIssue).mockResolvedValue({ allowed: false, retryAfterSeconds: 42 });
    await expect(requestBulkDeleteCode(["inv1"], actor)).resolves.toEqual({ allowed: false, retryAfterSeconds: 42 });
    expect(settings.has(STATE)).toBe(false);
    expect(sendSystemHtmlEmail).not.toHaveBeenCalled();
  });

  it("a code whose email failed is withdrawn (502)", async () => {
    vi.mocked(sendSystemHtmlEmail).mockRejectedValueOnce(new Error("SMTP down"));
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(requestBulkDeleteCode(["inv1"], actor)).rejects.toMatchObject({ status: 502, message: "ส่งอีเมลรหัสยืนยันไม่สำเร็จ กรุณาลองใหม่" });
    expect(settings.get(STATE)).toBe("");
    err.mockRestore();
  });
});

describe("bulkDeleteCodeEmail", () => {
  const base = { otp: "482913", username: "admin", at: "2026-12-14T03:00:00.000Z", minutes: 10 };
  const row = (over: Record<string, unknown> = {}) => ({
    id: "x",
    docType: "INV",
    docNo: "INV2026120001",
    customerPoNo: "",
    buyerName: "บริษัท เอ จำกัด",
    totalSatang: 6206000,
    status: "issued",
    ...over,
  });

  it("carries no other personal data — not the customer's address or tax id", () => {
    const email = bulkDeleteCodeEmail({
      ...base,
      deleted: [row({ buyerAddress: "99 ถนนลับ แขวงลับ", buyerTaxId: "0107537000114" })] as never,
      skipped: [],
    });
    for (const body of [email.html, email.text]) {
      expect(body).not.toContain("99 ถนนลับ");
      expect(body).not.toContain("0107537000114");
    }
  });

  it("escapes a customer's name and the reason", () => {
    const email = bulkDeleteCodeEmail({
      ...base,
      deleted: [row({ buyerName: "<b>บริษัท</b> & ลูกชาย" })] as never,
      skipped: [{ ...row({ id: "y", docNo: "INV2026120002" }), reason: "<i>ไม่ได้</i>" }] as never,
    });
    expect(email.html).not.toContain("<b>บริษัท</b>");
    expect(email.html).toContain("&lt;b&gt;บริษัท&lt;/b&gt; &amp; ลูกชาย");
    expect(email.html).not.toContain("<i>ไม่ได้</i>");
    expect(email.html).toContain("&lt;i&gt;ไม่ได้&lt;/i&gt;");
  });

  it("has no skipped table when nothing is skipped; a voided document says ยกเลิกแล้ว", () => {
    const email = bulkDeleteCodeEmail({ ...base, deleted: [row({ status: "void" })] as never, skipped: [] });
    expect(email.html).not.toContain("ข้ามไป");
    expect(email.html).toContain("ยกเลิกแล้ว");
    expect(email.subject).toBe("[รหัสยืนยัน] ลบเอกสาร 1 ใบ");
  });

  it("names a skipped document that is not there", () => {
    const email = bulkDeleteCodeEmail({
      ...base,
      deleted: [row()] as never,
      skipped: [{ id: "ghost", docType: "", docNo: null, customerPoNo: "", buyerName: "", totalSatang: 0, status: "", reason: NOT_FOUND }] as never,
    });
    expect(email.html).toContain(NOT_FOUND);
    expect(email.html).toContain("เอกสารที่ไม่พบ");
  });
});

// ── Typing the code ──────────────────────────────────────────────────────────

describe("checkBulkDeleteCode", () => {
  it("opens for the exact set of ids, in any order, and hands back the stored state so the delete can spend exactly that code", async () => {
    askedFor(["b", "a", "c"]);
    const raw = settings.get(STATE)!;
    await expect(checkBulkDeleteCode("123456", ["c", "a", "b"], actor)).resolves.toBe(raw);
    expect(takeOtpAttempt).toHaveBeenCalledWith(KEY);
    // Checking spends nothing.
    expect(settings.get(STATE)).toBe(raw);
  });

  it("another selection — fewer, more, or a different one — needs a new code, and spends no guess", async () => {
    askedFor(["a", "b"]);
    for (const other of [["a"], ["a", "b", "c"], ["a", "c"], ["b"]]) {
      await expect(checkBulkDeleteCode("123456", other, actor)).rejects.toMatchObject({ status: 400, message: NONE });
    }
    expect(takeOtpAttempt).not.toHaveBeenCalled();
  });

  it("another user's code, an expired one, none, an unreadable one: one answer", async () => {
    await expect(checkBulkDeleteCode("123456", ["a"], actor)).rejects.toMatchObject({ status: 400, message: NONE });
    askedFor(["a"], { userId: "someone-else" });
    await expect(checkBulkDeleteCode("123456", ["a"], actor)).rejects.toMatchObject({ status: 400, message: NONE });
    askedFor(["a"], { expiresAt: Date.now() - 1 });
    await expect(checkBulkDeleteCode("123456", ["a"], actor)).rejects.toMatchObject({ status: 400, message: NONE });
    settings.set(STATE, "{not json");
    await expect(checkBulkDeleteCode("123456", ["a"], actor)).rejects.toMatchObject({ status: 400, message: NONE });
    askedFor(["a"], { documentIds: "a" });
    await expect(checkBulkDeleteCode("123456", ["a"], actor)).rejects.toMatchObject({ status: 400, message: NONE });
    expect(takeOtpAttempt).not.toHaveBeenCalled();
  });

  it("a code asked for ONE document never opens a bulk delete — even of just that document", async () => {
    settings.set(STATE, JSON.stringify({ otp: "123456", expiresAt: Date.now() + 60_000, documentId: "a", userId: "admin-001" }));
    await expect(checkBulkDeleteCode("123456", ["a"], actor)).rejects.toMatchObject({ status: 400, message: NONE });
    expect(takeOtpAttempt).not.toHaveBeenCalled();
  });

  it("…and a bulk code never opens a single delete", async () => {
    askedFor(["a"]);
    await expect(checkDeleteCode("123456", "a", actor)).rejects.toMatchObject({ status: 400, message: NONE });
    askedFor(["a", "b"], { documentId: "a" });
    await expect(checkDeleteCode("123456", "a", actor)).rejects.toMatchObject({ status: 400, message: NONE });
    expect(takeOtpAttempt).not.toHaveBeenCalled();
  });

  it("a single delete's own code still opens it", async () => {
    settings.set(STATE, JSON.stringify({ otp: "123456", expiresAt: Date.now() + 60_000, documentId: "a", userId: "admin-001" }));
    await expect(checkDeleteCode("123456", "a", actor)).resolves.toBe(settings.get(STATE));
  });

  it("the same guard as the single code: six digits, the guess taken before comparing, the fifth wrong one wipes it", async () => {
    askedFor(["a"]);
    for (const typed of ["", "12345", "abcdef", "1234567", null, undefined, 123456]) {
      await expect(checkBulkDeleteCode(typed, ["a"], actor)).rejects.toMatchObject({ status: 400, message: "กรุณากรอกรหัส 6 หลักจากอีเมล" });
    }
    expect(takeOtpAttempt).not.toHaveBeenCalled();
    await expect(checkBulkDeleteCode("654321", ["a"], actor)).rejects.toMatchObject({ status: 400, message: "รหัสยืนยันไม่ถูกต้อง" });
    expect(takeOtpAttempt).toHaveBeenCalledWith(KEY);
    expect(settings.get(STATE)).not.toBe("");
    vi.mocked(takeOtpAttempt).mockResolvedValue({ allowed: true, last: true });
    await expect(checkBulkDeleteCode("654321", ["a"], actor)).rejects.toMatchObject({ status: 400, message: "กรอกรหัส OTP ผิดเกินจำนวนที่กำหนด กรุณาขอรหัสใหม่" });
    expect(settings.get(STATE)).toBe("");
    askedFor(["a"]);
    vi.mocked(takeOtpAttempt).mockResolvedValue({ allowed: false, last: false });
    await expect(checkBulkDeleteCode("123456", ["a"], actor)).rejects.toMatchObject({ status: 400, message: "กรอกรหัส OTP ผิดเกินจำนวนที่กำหนด กรุณาขอรหัสใหม่" });
    expect(settings.get(STATE)).toBe("");
  });
});

// ── Deleting ─────────────────────────────────────────────────────────────────

describe("bulkDelete — drafts only", () => {
  it("needs no code: none is checked, none is spent, none is cleared — and the audit note says so", async () => {
    add("d1", "INV", null);
    add("d2", "SO", null, { customerPoNo: "PO-2" });
    const result = await bulkDelete(["d1", "d2"], undefined, actor);
    expect(result.deleted.map((i) => i.id).sort()).toEqual(["d1", "d2"]);
    expect(result.skipped).toEqual([]);
    expect(takeOtpAttempt).not.toHaveBeenCalled();
    expect(events).not.toContain("spend");
    expect(clearOtpAttempts).not.toHaveBeenCalled();
    expect(events).toEqual(["begin", "delete:d1", "delete:d2", "commit"]);
    expect(deleteAccDocumentTx).toHaveBeenCalledWith(conn, "d1", actor, { confirmed: false, auditNote: NO_CODE });
  });

  it("an unknown id beside drafts changes nothing about that: skipped, no code", async () => {
    add("d1", "INV", null);
    const result = await bulkDelete(["d1", "ghost"], undefined, actor);
    expect(deletedIds(result)).toEqual(["d1"]);
    expect(result.skipped.map((s) => [s.id, s.reason])).toEqual([["ghost", NOT_FOUND]]);
    expect(takeOtpAttempt).not.toHaveBeenCalled();
  });

  it("only unknown ids: nothing to do, nothing needs a code", async () => {
    const result = await bulkDelete(["ghost"], undefined, actor);
    expect(result.deleted).toEqual([]);
    expect(result.skipped.map((s) => s.reason)).toEqual([NOT_FOUND]);
    expect(takeOtpAttempt).not.toHaveBeenCalled();
  });

  it("a draft that another tab issued since the lookup is NOT deleted without the code — it is skipped with the lock's own words", async () => {
    add("d1", "INV", "INV2026120001"); // issued now…
    staleStatus.set("d1", "draft"); // …but the lookup before the transaction saw a draft
    add("d2", "INV", null);
    const result = await bulkDelete(["d1", "d2"], undefined, actor);
    expect(deletedIds(result)).toEqual(["d2"]);
    expect(result.skipped).toEqual([
      {
        ...item(docs.get("d1")!),
        reason: "เอกสารนี้เพิ่งถูกออกเป็นเอกสารจริง — กดลบอีกครั้ง (ต้องใช้รหัสยืนยันจากอีเมล)",
      },
    ]);
    expect(docs.has("d1")).toBe(true);
  });
});

describe("bulkDelete — with the code", () => {
  beforeEach(() => {
    add("re1", "RE", "RE2026120001");
    add("inv1", "INV", "INV2026120001", { liveOn: ["re1"] });
    add("d1", "INV", null);
  });

  it("an issued document in the batch needs the code — none given: 400, nothing deleted, no transaction", async () => {
    await expect(bulkDelete(["re1", "inv1", "d1"], undefined, actor)).rejects.toMatchObject({ status: 400, message: "กรุณากรอกรหัส 6 หลักจากอีเมล" });
    expect(withTransaction).not.toHaveBeenCalled();
    expect(docs.size).toBe(3);
  });

  it("the code is checked against the exact sorted set — in any order of selection", async () => {
    askedFor(["re1", "inv1", "d1"]);
    const result = await bulkDelete(["inv1", "d1", "re1"], "123456", actor);
    expect(deletedIds(result)).toEqual(["re1", "inv1", "d1"]);
    expect(takeOtpAttempt).toHaveBeenCalledWith(KEY);
  });

  it("a code asked for another selection deletes nothing", async () => {
    askedFor(["re1", "inv1"]);
    await expect(bulkDelete(["re1", "inv1", "d1"], "123456", actor)).rejects.toMatchObject({ status: 400, message: NONE });
    expect(withTransaction).not.toHaveBeenCalled();
    expect(docs.size).toBe(3);
  });

  it("a wrong code deletes nothing", async () => {
    askedFor(["re1", "inv1", "d1"]);
    await expect(bulkDelete(["re1", "inv1", "d1"], "000000", actor)).rejects.toMatchObject({ status: 400, message: "รหัสยืนยันไม่ถูกต้อง" });
    expect(docs.size).toBe(3);
    expect(settings.get(STATE)).not.toBe("");
  });

  it("the code is SPENT inside the transaction, before the first delete, and the guesses are cleared after the commit", async () => {
    askedFor(["re1", "inv1", "d1"]);
    const result = await bulkDelete(["re1", "inv1", "d1"], "123456", actor);
    expect(events).toEqual(["begin", "spend", "delete:re1", "delete:inv1", "delete:d1", "commit"]);
    expect(settings.get(STATE)).toBe("");
    expect(clearOtpAttempts).toHaveBeenCalledWith(KEY);
    expect(vi.mocked(clearOtpAttempts).mock.invocationCallOrder[0]).toBeGreaterThan(conn.commit.mock.invocationCallOrder[0]);
    expect(result.skipped).toEqual([]);
    expect(deleteAccDocumentTx).toHaveBeenCalledWith(conn, "re1", actor, { confirmed: true, auditNote: WITH_CODE });
  });

  it("two tabs with one code delete once: the second is refused at the spend, nothing is deleted, and it is rolled back", async () => {
    askedFor(["re1", "inv1", "d1"]);
    // The other tab spends the code between our check (which has read it) and our transaction.
    vi.mocked(takeOtpAttempt).mockImplementationOnce(async () => {
      settings.set(STATE, "");
      return { allowed: true, last: false };
    });
    await expect(bulkDelete(["re1", "inv1", "d1"], "123456", actor)).rejects.toMatchObject({ status: 409, message: "รหัสนี้ถูกใช้ไปแล้ว กรุณาขอรหัสใหม่" });
    expect(events).toEqual(["begin", "spend", "rollback"]);
    expect(docs.size).toBe(3);
    expect(clearOtpAttempts).not.toHaveBeenCalled();
  });

  it("when nothing at all can be deleted, the spend is still committed — the code was used on that selection", async () => {
    docs.clear();
    add("inv1", "INV", "INV2026120001", { blockedReason: LIVE });
    add("inv2", "INV", "INV2026120002", { blockedReason: DEPENDENT });
    askedFor(["inv1", "inv2"]);
    const result = await bulkDelete(["inv1", "inv2"], "123456", actor);
    expect(result.deleted).toEqual([]);
    expect(result.skipped.map((s) => [s.id, s.reason])).toEqual([
      ["inv1", LIVE],
      ["inv2", DEPENDENT],
    ]);
    expect(events).toEqual(["begin", "spend", "commit"]);
    expect(settings.get(STATE)).toBe("");
    expect(clearOtpAttempts).toHaveBeenCalledWith(KEY);
  });

  it("a refusal from inside a delete: rolled back (the spend with it), run again without that document, the spend taken again and committed once", async () => {
    docs.clear();
    add("re1", "RE", "RE2026120001", { refuses: DEPOSIT });
    add("inv1", "INV", "INV2026120001");
    askedFor(["re1", "inv1"]);
    const result = await bulkDelete(["re1", "inv1"], "123456", actor);
    expect(deletedIds(result)).toEqual(["inv1"]);
    expect(result.skipped.map((s) => [s.id, s.reason])).toEqual([["re1", DEPOSIT]]);
    expect(events).toEqual(["begin", "spend", "delete:re1", "rollback", "begin", "spend", "delete:inv1", "commit"]);
    expect(settings.get(STATE)).toBe("");
    expect(docs.has("re1")).toBe(true);
    expect(clearOtpAttempts).toHaveBeenCalledTimes(1);
  });

  it("a real fault fails the batch: rolled back, the code still good, nothing deleted, guesses not cleared", async () => {
    docs.clear();
    add("re1", "RE", "RE2026120001", { crashes: true });
    add("inv1", "INV", "INV2026120001");
    askedFor(["re1", "inv1"]);
    const raw = settings.get(STATE)!;
    await expect(bulkDelete(["re1", "inv1"], "123456", actor)).rejects.toThrow("connection lost");
    expect(events).toEqual(["begin", "spend", "delete:re1", "rollback"]);
    expect(settings.get(STATE)).toBe(raw);
    expect(docs.size).toBe(2);
    expect(clearOtpAttempts).not.toHaveBeenCalled();
  });

  it("a voided document needs the code too (it is not a draft)", async () => {
    docs.clear();
    add("v1", "CN", "CN2026120001", { status: "void" });
    await expect(bulkDelete(["v1"], undefined, actor)).rejects.toMatchObject({ status: 400 });
    askedFor(["v1"]);
    const result = await bulkDelete(["v1"], "123456", actor);
    expect(deletedIds(result)).toEqual(["v1"]);
  });
});
