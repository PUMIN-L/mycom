// @vitest-environment node
/**
 * The 6-year delete (lib/accounting/retentionDelete.ts, Q7.3): every night, the sets of accounting documents that are
 * past their 6 years AND that the owner was told about (acc_retention_notices, step 7.2) at least 30 days ago are deleted
 * for good — one transaction per set, after a re-check under the row locks that the set is still exactly what the owner
 * was told about and still due. This step DELETES FINANCIAL RECORDS: every "skip" and "keep" here is a test.
 *
 * The database is a small fake world (documents, payments, billing items, commission payouts, notices): the lock and the
 * neighbourhood reads answer from it, every statement a transaction runs is recorded, and a transaction that throws is
 * "rolled back" (committed = false). The real retention rules and the real hash are used.
 */
import { describe, it, expect, vi, beforeEach, afterEach, type MockInstance } from "vitest";

vi.mock("@/app/lib/db", () => ({ query: vi.fn(), withTransaction: vi.fn() }));
import { query, withTransaction } from "@/app/lib/db";
vi.mock("@/app/lib/mailer", () => ({ isMailConfigured: vi.fn(() => true), sendSystemHtmlEmail: vi.fn(async () => {}) }));
import { isMailConfigured, sendSystemHtmlEmail } from "@/app/lib/mailer";
vi.mock("@/app/lib/accounting/retention", () => ({ loadRetentionSets: vi.fn() }));
import { loadRetentionSets } from "@/app/lib/accounting/retention";
// The pause switch (Q7.4a) is asserted in accountingRetentionSettings.test.ts; here only that the delete honours it.
vi.mock("@/app/lib/accounting/retentionSettings", () => ({ getRetentionPause: vi.fn() }));
import { getRetentionPause } from "@/app/lib/accounting/retentionSettings";

import { PASSWORD_OTP_EMAIL } from "@/app/lib/passwordReset";
import { AUDIT_DETAIL_MAX } from "@/app/lib/accounting/audit";
// The real rules, with buildRetentionSets watched: what the in-transaction re-check hands it is asserted below.
vi.mock("@/app/lib/accounting/retentionRules", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/app/lib/accounting/retentionRules")>();
  return { ...actual, buildRetentionSets: vi.fn(actual.buildRetentionSets) };
});
import { buildRetentionSets, type RetentionDoc, type RetentionSet } from "@/app/lib/accounting/retentionRules";
import { EMAIL_ROWS_MAX, retentionIdsHash } from "@/app/lib/accounting/retentionNotice";
import {
  DELETE_SETS_PER_NIGHT,
  DELETE_TIME_BUDGET_MS,
  retentionDeletedEmail,
  runRetentionDeletes,
} from "@/app/lib/accounting/retentionDelete";

// ── The fake world ───────────────────────────────────────────────────────────

type Row = Record<string, unknown>;
interface Stmt {
  sql: string;
  params: unknown[];
}
interface Tx {
  stmts: Stmt[];
  committed: boolean;
}

const TODAY = "2033-01-01"; // a set whose newest date is in 2026 is due on 2033-01-01
const NOTICED_AT = "2032-12-02T03:00:00.000Z"; // 10:00 on 2 ธ.ค. 2032 in Bangkok
const SYSTEM_NAME = "ระบบ (ลบอัตโนมัติ ครบ 6 ปี)";

let docs: Map<string, Row>;
let payments: Row[];
let billingItems: Row[];
let payouts: Row[];
let notices: Row[];
let txs: Tx[];
let outside: string[];
let events: string[];
let clock: number;
let tickMs: number;
let machinesAffected: number;
let noticeAffected: (params: unknown[]) => number;
let failWhen: ((label: string, params: unknown[]) => boolean) | null;
let runBodyTwice: boolean;

const norm = (sql: string) => sql.replace(/\s+/g, " ").trim();
const q = (n: number) => Array.from({ length: n }, () => "?").join(", ");
/** "DELETE FROM acc_payments WHERE …" → "DELETE acc_payments"; "UPDATE customer_equipments SET …" → "UPDATE customer_equipments". */
function stmtLabel(text: string): string {
  const m = /^(DELETE FROM|UPDATE|INSERT INTO) (\w+)/.exec(text);
  return m ? `${m[1].split(" ")[0]} ${m[2]}` : text.split(" ")[0];
}
const isWrite = (text: string) => /^(DELETE|UPDATE|INSERT)\b/.test(text);
const writesOf = (tx: Tx) => tx.stmts.filter((s) => isWrite(s.sql));
const labelsOf = (tx: Tx) => writesOf(tx).map((s) => stmtLabel(s.sql));
const stmtOf = (tx: Tx, label: string) => writesOf(tx).filter((s) => stmtLabel(s.sql) === label);
const byId = (a: Row, b: Row) => (String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0);

function docRow(id: string, over: Row = {}): Row {
  return {
    id, docType: "INV", docNo: `INV-${id}`, status: "issued", isTaxInvoice: 1, issueDate: "2026-03-05", customerPoNo: "",
    buyerName: `ลูกค้า ${id}`, totalSatang: "100000", relatedDocId: null, salesOrderId: null, salesRecordId: null, ...over,
  };
}
function addDoc(id: string, over: Row = {}): string {
  docs.set(id, docRow(id, over));
  return id;
}
const orNull = (v: unknown) => (v === null || v === undefined || v === "" ? null : String(v));
function toRuleDoc(r: Row): RetentionDoc {
  return {
    id: String(r.id), docType: String(r.docType), docNo: orNull(r.docNo), status: String(r.status), issueDate: String(r.issueDate),
    customerPoNo: String(r.customerPoNo ?? ""), buyerName: String(r.buyerName ?? ""), totalSatang: Number(r.totalSatang) || 0,
    relatedDocId: orNull(r.relatedDocId), salesOrderId: orNull(r.salesOrderId), salesRecordId: orNull(r.salesRecordId),
  };
}
/** The sets the rules (7.1) make of the world as it is NOW. */
function currentSets(): RetentionSet[] {
  return buildRetentionSets({
    documents: [...docs.values()].map(toRuleDoc),
    payments: payments.map((p) => ({ documentId: orNull(p.documentId), receiptId: orNull(p.receiptId), billingNoteId: orNull(p.billingNoteId), paidDate: String(p.paidDate) })),
    billingItems: billingItems.map((b) => ({ billingNoteId: String(b.billingNoteId), invoiceId: String(b.invoiceId) })),
    payouts: payouts.map((p) => ({ salesOrderId: String(p.salesOrderId), paidDate: String(p.paidDate) })),
  });
}
/** The owner was told about this exact set: its row, deleteOn today unless said otherwise. */
function tell(set: RetentionSet, over: Row = {}) {
  notices.push({
    id: `n-${set.key}`, idsHash: retentionIdsHash(set.documentIds), documentIds: JSON.stringify(set.documentIds), deleteOn: TODAY,
    noticedAt: NOTICED_AT, deletedAt: null, ...over,
  });
}
const tellAll = () => currentSets().forEach((s) => tell(s));

/** A customer PO, an invoice delivered from it (with a Dashboard sale), its receipt, a credit note and the billing note. */
function fullTree() {
  addDoc("so1", { docType: "SO", docNo: null, customerPoNo: "PO-77", buyerName: "บริษัท ก", totalSatang: "500000" });
  addDoc("inv1", { docNo: "INV2026030001", salesOrderId: "so1", salesRecordId: "s1", totalSatang: "107000", buyerName: "บริษัท ก" });
  addDoc("re1", { docType: "RE", docNo: "RE2026030001", relatedDocId: "inv1", salesRecordId: "s1", totalSatang: "107000" });
  addDoc("cn1", { docType: "CN", docNo: "CN2026030001", relatedDocId: "inv1", totalSatang: "10000" });
  addDoc("bn1", { docType: "BN", docNo: "BN2026030001", totalSatang: "107000" });
  billingItems.push({ id: "bi1", billingNoteId: "bn1", invoiceId: "inv1" });
  payments.push(
    { id: "p1", documentId: "inv1", receiptId: "re1", billingNoteId: "bn1", paidDate: "2026-04-01" },
    { id: "p2", documentId: "inv1", receiptId: null, billingNoteId: null, paidDate: "2026-04-02" }
  );
  payouts.push({ id: "po1", salesOrderId: "so1", paidDate: "2026-05-01" });
}
const TREE_IDS = ["bn1", "cn1", "inv1", "re1", "so1"];
/** One set of two: an invoice with a Dashboard sale, and its receipt. Key a1. */
function pair() {
  addDoc("a1", { salesRecordId: "s1" });
  addDoc("a2", { docType: "RE", docNo: "RE-a2", relatedDocId: "a1" });
}
const single = (id: string) => addDoc(id);

const fail = (text: string): never => {
  throw new Error(`unexpected read in a transaction: ${text}`);
};

function runInTx(tx: Tx, sql: string, params: unknown[]): [unknown, unknown[]] {
  const text = norm(sql);
  tx.stmts.push({ sql: text, params });
  const label = stmtLabel(text);
  if (failWhen?.(label, params)) throw new Error(`boom in ${label}`);
  const ids = new Set(params.map(String));
  const hit = (rows: Row[], ...cols: string[]) => rows.filter((r) => cols.some((c) => r[c] !== null && r[c] !== undefined && ids.has(String(r[c]))));
  const answer = (rows: Row[]): [unknown, unknown[]] => [rows.map((r) => ({ ...r })), []];

  if (/^SELECT .* FROM acc_documents WHERE id IN \(.*\) ORDER BY id FOR UPDATE$/.test(text)) return answer(hit([...docs.values()], "id").sort(byId));
  // The neighbour reads: ONE indexed column per statement, and a locking read (a plain read on TiDB is the snapshot of the
  // transaction's start). Any other shape of SELECT is refused below, so an OR or a missing FOR UPDATE cannot slip through.
  const one = /^SELECT .* FROM (acc_documents|acc_payments|acc_billing_items|acc_commission_payouts) WHERE (\w+) IN \(\?(?:, \?)*\)( FOR UPDATE)?$/.exec(text);
  if (one) {
    const [, table, column, forUpdate] = one;
    const rows = { acc_documents: [...docs.values()], acc_payments: payments, acc_billing_items: billingItems, acc_commission_payouts: payouts }[table]!;
    // acc_documents.salesRecordId has no index: that one read stays a plain read.
    if (table === "acc_documents" && column === "salesRecordId") return forUpdate ? fail(text) : answer(hit(rows, column));
    return forUpdate ? answer(hit(rows, column)) : fail(text);
  }
  if (/^SELECT /.test(text)) throw new Error(`unexpected read in a transaction: ${text}`);
  if (label === "UPDATE customer_equipments") return [{ affectedRows: machinesAffected }, []];
  if (label === "UPDATE acc_retention_notices") return [{ affectedRows: noticeAffected(params) }, []];
  return [{ affectedRows: 1 }, []];
}

function install() {
  vi.mocked(loadRetentionSets).mockImplementation(async () => currentSets());
  vi.mocked(query).mockImplementation((async (sql: string, params: unknown[] = []) => {
    const text = norm(sql);
    outside.push(text);
    if (/^SELECT .* FROM acc_retention_notices WHERE idsHash IN \(.*\) AND deletedAt IS NULL$/.test(text)) {
      return [notices.filter((n) => params.includes(n.idsHash) && n.deletedAt === null).map((n) => ({ ...n })), []];
    }
    throw new Error(`unexpected statement outside a transaction: ${text}`);
  }) as never);
  vi.mocked(withTransaction).mockImplementation((async (fn: (conn: unknown) => Promise<unknown>) => {
    const attempts = runBodyTwice ? 2 : 1;
    let result: unknown;
    for (let attempt = 1; attempt <= attempts; attempt++) {
      const tx: Tx = { stmts: [], committed: false };
      txs.push(tx);
      const conn = { query: vi.fn(async (sql: string, params: unknown[] = []) => runInTx(tx, sql, params)) };
      try {
        result = await fn(conn);
      } catch (error) {
        events.push("rollback");
        clock += tickMs;
        throw error;
      }
      tx.committed = attempt === attempts; // a body run twice (a retry) keeps only the last run
      events.push(tx.committed ? "commit" : "rollback");
      clock += tickMs;
    }
    return result;
  }) as never);
  vi.mocked(sendSystemHtmlEmail).mockImplementation(async () => {
    events.push("email");
  });
}

let errorSpy: MockInstance;
let warnSpy: MockInstance;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(query).mockReset();
  vi.mocked(withTransaction).mockReset();
  vi.mocked(sendSystemHtmlEmail).mockReset();
  vi.mocked(loadRetentionSets).mockReset();
  vi.mocked(getRetentionPause).mockReset();
  vi.mocked(getRetentionPause).mockResolvedValue({ paused: false, at: null, by: null });
  vi.mocked(isMailConfigured).mockReturnValue(true);
  docs = new Map();
  payments = [];
  billingItems = [];
  payouts = [];
  notices = [];
  txs = [];
  outside = [];
  events = [];
  clock = 0;
  tickMs = 0;
  machinesAffected = 0;
  noticeAffected = () => 1;
  failWhen = null;
  runBodyTwice = false;
  errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
  install();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const NOTHING = { deletedSets: 0, deletedDocs: 0, machinesKept: 0, waiting: 0, skipped: [], failed: 0, more: false, paused: false };

/** Take the sets as they are, tell the owner about them, THEN change the world and run on the stale sets. */
async function runStale(mutate: () => void, opts: Parameters<typeof runRetentionDeletes>[1] = {}) {
  const stale = currentSets();
  for (const s of stale) tell(s);
  mutate();
  vi.mocked(loadRetentionSets).mockResolvedValue(stale);
  return runRetentionDeletes(TODAY, opts);
}

// ── The constants ────────────────────────────────────────────────────────────

describe("the nightly limits", () => {
  it("at most 100 sets a night, and no new set is started after 25 seconds", () => {
    expect(DELETE_SETS_PER_NIGHT).toBe(100);
    expect(DELETE_TIME_BUDGET_MS).toBe(25_000);
  });
});

// ── Which sets may go ────────────────────────────────────────────────────────

describe("runRetentionDeletes: which sets may go", () => {
  it("nothing due: no notice read, no transaction, no email", async () => {
    addDoc("a1", { issueDate: "2027-03-05" }); // due 2034-01-01
    tell(currentSets()[0]);
    const result = await runRetentionDeletes(TODAY);
    expect(result).toEqual(NOTHING);
    expect(outside).toEqual([]);
    expect(withTransaction).not.toHaveBeenCalled();
    expect(sendSystemHtmlEmail).not.toHaveBeenCalled();
  });

  it("no documents at all: nothing happens", async () => {
    expect(await runRetentionDeletes(TODAY)).toEqual(NOTHING);
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it("a due set the owner was never told about waits: nothing is deleted", async () => {
    single("a1");
    const result = await runRetentionDeletes(TODAY);
    expect(result).toEqual({ ...NOTHING, waiting: 1 });
    expect(withTransaction).not.toHaveBeenCalled();
    expect(sendSystemHtmlEmail).not.toHaveBeenCalled();
  });

  it("a notice whose deleteOn is tomorrow waits; deleteOn today goes", async () => {
    single("a1");
    tell(currentSets()[0], { deleteOn: "2033-01-02" });
    expect(await runRetentionDeletes(TODAY)).toEqual({ ...NOTHING, waiting: 1 });
    expect(withTransaction).not.toHaveBeenCalled();

    notices = [];
    tell(currentSets()[0], { deleteOn: "2033-01-01" });
    const result = await runRetentionDeletes(TODAY);
    expect(result).toMatchObject({ deletedSets: 1, deletedDocs: 1, waiting: 0 });
  });

  it("a notice whose deleteOn is not a real date never lets a set go (an empty text would sort before any day)", async () => {
    single("a1");
    for (const bad of ["", "soon", "2033-13-45", "2033-1-1"]) {
      notices = [];
      tell(currentSets()[0], { deleteOn: bad });
      expect(await runRetentionDeletes(TODAY), bad).toEqual({ ...NOTHING, waiting: 1 });
    }
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it("a notice for a different list of documents (the set grew since) does not count: it waits", async () => {
    single("a1");
    tell(currentSets()[0]); // told about [a1]
    addDoc("a2", { relatedDocId: "a1" }); // the set is now [a1, a2]: another hash
    const result = await runRetentionDeletes(TODAY);
    expect(result).toEqual({ ...NOTHING, waiting: 1 });
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it("a notice that has the set's hash but another list of ids stored waits too", async () => {
    pair();
    const set = currentSets()[0];
    tell(set, { documentIds: JSON.stringify(["a1"]) });
    expect(await runRetentionDeletes(TODAY)).toEqual({ ...NOTHING, waiting: 1 });
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it("a notice that is already marked deleted is not read (deletedAt IS NULL): the set waits", async () => {
    single("a1");
    tell(currentSets()[0], { deletedAt: "2033-01-01T00:00:00.000Z" });
    expect(await runRetentionDeletes(TODAY)).toEqual({ ...NOTHING, waiting: 1 });
    expect(withTransaction).not.toHaveBeenCalled();
    expect(outside.every((s) => /^SELECT .* FROM acc_retention_notices WHERE idsHash IN \(.*\) AND deletedAt IS NULL$/.test(s))).toBe(true);
  });

  it("only due sets are looked at: a set due next year is neither deleted nor counted as waiting", async () => {
    single("a1");
    addDoc("b1", { issueDate: "2027-06-01" }); // due 2034-01-01
    tellAll();
    const result = await runRetentionDeletes(TODAY);
    expect(result).toMatchObject({ deletedSets: 1, deletedDocs: 1, waiting: 0 });
    expect(stmtOf(txs[0], "DELETE acc_documents")[0].params).toEqual(["a1"]);
  });

  it("a set with an unreadable date is never due, so never deleted, whatever its notice says", async () => {
    addDoc("a1", { issueDate: "2026-02-30" });
    tell(currentSets()[0]);
    expect(await runRetentionDeletes(TODAY)).toEqual(NOTHING);
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it("some due sets with a notice and some without: the told ones go, the others wait", async () => {
    single("a1");
    single("b1");
    single("c1");
    tell(currentSets().find((s) => s.key === "a1")!);
    tell(currentSets().find((s) => s.key === "c1")!);
    const result = await runRetentionDeletes(TODAY);
    expect(result).toMatchObject({ deletedSets: 2, deletedDocs: 2, waiting: 1 });
    expect(txs.map((tx) => stmtOf(tx, "DELETE acc_documents")[0].params)).toEqual([["a1"], ["c1"]]);
  });

  it("an invalid today deletes nothing", async () => {
    single("a1");
    tellAll();
    expect(await runRetentionDeletes("garbage")).toEqual(NOTHING);
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it("today defaults to today in Bangkok", async () => {
    single("a1");
    tellAll();
    vi.useFakeTimers({ toFake: ["Date"] });
    // 2032-12-31 16:59 UTC is still 2032-12-31 in Bangkok: the set is not due yet.
    vi.setSystemTime(new Date("2032-12-31T16:59:00.000Z"));
    expect(await runRetentionDeletes()).toEqual(NOTHING);
    // 2032-12-31 17:01 UTC is 2033-01-01 00:01 in Bangkok: due.
    vi.setSystemTime(new Date("2032-12-31T17:01:00.000Z"));
    expect(await runRetentionDeletes()).toMatchObject({ deletedSets: 1 });
  });

  it("reading the sets or the notices fails: the error comes out, nothing is deleted, nothing is sent", async () => {
    single("a1");
    tellAll();
    vi.mocked(loadRetentionSets).mockRejectedValue(new Error("db down"));
    await expect(runRetentionDeletes(TODAY)).rejects.toThrow("db down");
    vi.mocked(loadRetentionSets).mockImplementation(async () => currentSets());
    vi.mocked(query).mockRejectedValue(new Error("db down too"));
    await expect(runRetentionDeletes(TODAY)).rejects.toThrow("db down too");
    expect(withTransaction).not.toHaveBeenCalled();
    expect(sendSystemHtmlEmail).not.toHaveBeenCalled();
  });
});

// ── The delete itself ────────────────────────────────────────────────────────

describe("runRetentionDeletes: deleting a set", () => {
  it("one set: locks the members, reads the neighbourhood, then deletes in the order the owner approved — and nothing else", async () => {
    fullTree();
    tellAll();
    machinesAffected = 2;
    const result = await runRetentionDeletes(TODAY);
    expect(result).toEqual({ deletedSets: 1, deletedDocs: 5, machinesKept: 2, waiting: 0, skipped: [], failed: 0, more: false, paused: false });

    expect(txs).toHaveLength(1);
    const tx = txs[0];
    expect(tx.committed).toBe(true);

    // a. the members are locked FIRST, by id order, all of them in one statement
    expect(tx.stmts[0].sql).toBe(
      `SELECT id, docType, docNo, status, isTaxInvoice, issueDate, customerPoNo, buyerName, totalSatang, relatedDocId, salesOrderId, salesRecordId FROM acc_documents WHERE id IN (${q(5)}) ORDER BY id FOR UPDATE`
    );
    expect(tx.stmts[0].params).toEqual(TREE_IDS);

    // every read comes before the first write
    const firstWrite = tx.stmts.findIndex((s) => isWrite(s.sql));
    expect(firstWrite).toBeGreaterThan(0);
    expect(tx.stmts.slice(firstWrite).every((s) => isWrite(s.sql))).toBe(true);

    // c. the writes, in this order
    expect(labelsOf(tx)).toEqual([
      "UPDATE customer_equipments",
      "DELETE sales_record_items",
      "DELETE sale_cost_items",
      "DELETE sales_records",
      "UPDATE sales_records",
      "DELETE acc_payments",
      "DELETE acc_billing_items",
      "DELETE acc_plan_items",
      "DELETE acc_commission_payouts",
      "DELETE acc_document_lines",
      "DELETE acc_documents",
      "INSERT acc_audit_log",
      "INSERT acc_audit_log",
      "INSERT acc_audit_log",
      "INSERT acc_audit_log",
      "INSERT acc_audit_log",
      "UPDATE acc_retention_notices",
    ]);
    const one = (label: string) => stmtOf(tx, label)[0];
    // The machines are KEPT: unlinked from the deleted sale, never deleted (one sale s1, shared by two documents, named once).
    expect(one("UPDATE customer_equipments")).toEqual({ sql: `UPDATE customer_equipments SET salesRecordId = '' WHERE salesRecordId IN (?)`, params: ["s1"] });
    expect(one("DELETE sales_record_items")).toEqual({ sql: "DELETE FROM sales_record_items WHERE salesRecordId IN (?)", params: ["s1"] });
    expect(one("DELETE sale_cost_items")).toEqual({ sql: "DELETE FROM sale_cost_items WHERE salesRecordId IN (?)", params: ["s1"] });
    expect(one("DELETE sales_records")).toEqual({ sql: "DELETE FROM sales_records WHERE id IN (?)", params: ["s1"] });
    expect(one("UPDATE sales_records")).toEqual({ sql: `UPDATE sales_records SET dealId = NULL WHERE dealId IN (${q(5)})`, params: TREE_IDS });
    // Payments of every kind — a voided one too — whichever of the three columns names a member.
    expect(one("DELETE acc_payments")).toEqual({
      sql: `DELETE FROM acc_payments WHERE documentId IN (${q(5)}) OR receiptId IN (${q(5)}) OR billingNoteId IN (${q(5)})`,
      params: [...TREE_IDS, ...TREE_IDS, ...TREE_IDS],
    });
    expect(one("DELETE acc_billing_items")).toEqual({
      sql: `DELETE FROM acc_billing_items WHERE billingNoteId IN (${q(5)}) OR invoiceId IN (${q(5)})`,
      params: [...TREE_IDS, ...TREE_IDS],
    });
    expect(one("DELETE acc_plan_items")).toEqual({ sql: `DELETE FROM acc_plan_items WHERE salesOrderId IN (${q(5)})`, params: TREE_IDS });
    expect(one("DELETE acc_commission_payouts")).toEqual({ sql: `DELETE FROM acc_commission_payouts WHERE salesOrderId IN (${q(5)})`, params: TREE_IDS });
    expect(one("DELETE acc_document_lines")).toEqual({ sql: `DELETE FROM acc_document_lines WHERE documentId IN (${q(5)})`, params: TREE_IDS });
    expect(one("DELETE acc_documents")).toEqual({ sql: `DELETE FROM acc_documents WHERE id IN (${q(5)})`, params: TREE_IDS });

    // The notice row is marked, once, only if it still was not.
    const mark = one("UPDATE acc_retention_notices");
    expect(mark.sql).toBe("UPDATE acc_retention_notices SET deletedAt = ? WHERE id = ? AND deletedAt IS NULL");
    expect(mark.params[1]).toBe("n-bn1");
    expect(new Date(String(mark.params[0])).toISOString()).toBe(mark.params[0]);

    // KEPT: the machines, the audit log, the document numbers (the counters and the number ledger are not touched).
    const all = tx.stmts.map((s) => s.sql).join("\n");
    expect(all).not.toMatch(/DELETE FROM customer_equipments/);
    expect(all).not.toMatch(/(DELETE FROM|UPDATE|TRUNCATE|DROP) acc_audit_log/);
    expect(all).not.toMatch(/acc_counters|used_docnos/);
  });

  it("the audit log gets one line per document: the system as the user, the document's id and number, and the owner's notice day", async () => {
    fullTree();
    tellAll();
    await runRetentionDeletes(TODAY);
    const lines = stmtOf(txs[0], "INSERT acc_audit_log");
    expect(lines).toHaveLength(5);
    expect(lines[0].sql).toBe("INSERT INTO acc_audit_log (id, at, userId, username, action, documentId, docNo, detail) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
    const byDoc = new Map(lines.map((l) => [String(l.params[5]), l.params]));
    expect([...byDoc.keys()].sort()).toEqual(TREE_IDS);
    for (const [, p] of byDoc) {
      expect(p[0]).toMatch(/^[0-9a-f-]{36}$/);
      expect(p[2]).toBe("system");
      expect(p[3]).toBe(SYSTEM_NAME);
      expect(p[4]).toBe("doc.retention.delete");
      expect(String(p[7])).toMatch(/^ลบอัตโนมัติ \(เก็บครบ 6 ปี\) · .+ · .+ · .+ บาท · แจ้งเจ้าของล่วงหน้าเมื่อ 2 ธ.ค. 2032$/);
    }
    const inv = byDoc.get("inv1")!;
    expect(inv[6]).toBe("INV2026030001");
    expect(inv[7]).toBe("ลบอัตโนมัติ (เก็บครบ 6 ปี) · ใบแจ้งหนี้/ใบกำกับภาษี INV2026030001 · บริษัท ก · 1,070.00 บาท · แจ้งเจ้าของล่วงหน้าเมื่อ 2 ธ.ค. 2032");
    expect(byDoc.get("cn1")![7]).toContain("ใบลดหนี้ CN2026030001");
    expect(byDoc.get("bn1")![7]).toContain("ใบวางบิล BN2026030001");
    // A customer PO has no number of ours — the customer's names it (as in the single delete's line).
    expect(byDoc.get("so1")![6]).toBe("PO-77");
    expect(byDoc.get("so1")![7]).toContain("PO ลูกค้า PO-77");
  });

  it("a set with no Dashboard sale touches no sale and no machine, and reports no machines kept", async () => {
    single("a1");
    tellAll();
    machinesAffected = 9; // must not be read: the statement is not run
    const result = await runRetentionDeletes(TODAY);
    expect(result).toMatchObject({ deletedSets: 1, machinesKept: 0 });
    expect(labelsOf(txs[0])).toEqual([
      "UPDATE sales_records",
      "DELETE acc_payments",
      "DELETE acc_billing_items",
      "DELETE acc_plan_items",
      "DELETE acc_commission_payouts",
      "DELETE acc_document_lines",
      "DELETE acc_documents",
      "INSERT acc_audit_log",
      "UPDATE acc_retention_notices",
    ]);
  });

  it("an empty salesRecordId is not a sale: it is never put in a sale list", async () => {
    addDoc("a1", { salesRecordId: "" });
    tellAll();
    await runRetentionDeletes(TODAY);
    expect(labelsOf(txs[0])).not.toContain("UPDATE customer_equipments");
    expect(labelsOf(txs[0])).not.toContain("DELETE sales_records");
  });

  it("the machines count is what the unlink changed, added over the sales' lists", async () => {
    addDoc("a1", { salesRecordId: "s1" });
    addDoc("a2", { relatedDocId: "a1", salesRecordId: "s2" });
    tellAll();
    machinesAffected = 3;
    const result = await runRetentionDeletes(TODAY);
    expect(result.machinesKept).toBe(3);
    expect(stmtOf(txs[0], "UPDATE customer_equipments")[0].params).toEqual(["s1", "s2"]);
    expect(stmtOf(txs[0], "DELETE sales_records")[0].params).toEqual(["s1", "s2"]);
  });

  it("several sets: each in its own transaction, counted together, the set due first goes first", async () => {
    fullTree();
    single("z1");
    addDoc("y1", { issueDate: "2025-01-01" }); // due 2032-01-01: earlier
    tellAll();
    const result = await runRetentionDeletes(TODAY);
    expect(result).toMatchObject({ deletedSets: 3, deletedDocs: 7, waiting: 0, failed: 0, more: false });
    expect(txs).toHaveLength(3);
    expect(txs.every((tx) => tx.committed)).toBe(true);
    expect(txs.map((tx) => stmtOf(tx, "UPDATE acc_retention_notices")[0].params[1])).toEqual(["n-y1", "n-bn1", "n-z1"]);
  });

  it("an in-transaction retry (the body run twice) is counted once", async () => {
    fullTree();
    tellAll();
    machinesAffected = 2;
    runBodyTwice = true;
    const result = await runRetentionDeletes(TODAY);
    expect(result).toEqual({ deletedSets: 1, deletedDocs: 5, machinesKept: 2, waiting: 0, skipped: [], failed: 0, more: false, paused: false });
  });

  it("every value is a placeholder, every list holds at most 500 ids — a set of 1200 documents is deleted whole", async () => {
    addDoc("d0000");
    for (let i = 1; i < 1200; i++) addDoc(`d${String(i).padStart(4, "0")}`, { relatedDocId: "d0000" });
    const everyId = [...docs.keys()].sort();
    tellAll();
    const result = await runRetentionDeletes(TODAY);
    expect(result).toMatchObject({ deletedSets: 1, deletedDocs: 1200 });

    const tx = txs[0];
    for (const s of tx.stmts) {
      expect((s.sql.match(/\?/g) ?? []).length, s.sql).toBe(s.params.length);
      expect(s.params.length, s.sql).toBeLessThanOrEqual(1500); // the same 500 ids, three times
    }
    const idsOf = (label: string, from: number, size: number) => stmtOf(tx, label).flatMap((s) => s.params.slice(from, from + size));
    const sizes = stmtOf(tx, "DELETE acc_documents").map((s) => s.params.length);
    expect(sizes).toEqual([500, 500, 200]);
    expect(idsOf("DELETE acc_documents", 0, 500).sort()).toEqual(everyId);
    expect(stmtOf(tx, "DELETE acc_document_lines").flatMap((s) => s.params).sort()).toEqual(everyId);
    // The lock read and the neighbourhood reads are chunked the same way.
    const locks = tx.stmts.filter((s) => /ORDER BY id FOR UPDATE$/.test(s.sql));
    expect(locks.map((s) => s.params.length)).toEqual([500, 500, 200]);
    expect(locks.flatMap((s) => s.params).sort()).toEqual(everyId);
    // A payment is deleted when ANY of its three columns names a member of ANY chunk.
    const pay = stmtOf(tx, "DELETE acc_payments");
    expect(pay).toHaveLength(3);
    for (const s of pay) expect(s.params.length).toBeLessThanOrEqual(1500);
    expect(pay.flatMap((s) => s.params.slice(0, s.params.length / 3)).sort()).toEqual(everyId);
    expect(stmtOf(tx, "INSERT acc_audit_log")).toHaveLength(1200);
  });
});

// ── The neighbour reads are LOCKING reads ────────────────────────────────────

describe("runRetentionDeletes: the neighbour reads see the latest rows", () => {
  // On TiDB a plain SELECT in a transaction reads the snapshot of its START, so a payment or credit note committed while the
  // lock on the members was being waited for would be invisible — and the set would be deleted with it half-seen. A locking
  // read (FOR UPDATE) reads the latest committed rows. One indexed column per statement, so each lock uses its index.
  const neighbourReads = (tx: Tx) =>
    tx.stmts.filter((s) => /^SELECT /.test(s.sql) && !/ORDER BY id FOR UPDATE$/.test(s.sql) && !/WHERE salesRecordId IN/.test(s.sql));

  it("every read of what touches the set is FOR UPDATE, on ONE indexed column, with no OR", async () => {
    fullTree();
    tellAll();
    await runRetentionDeletes(TODAY);
    const reads = neighbourReads(txs[0]);
    for (const s of reads) {
      expect(s.sql, s.sql).toMatch(/ FOR UPDATE$/);
      expect(s.sql, s.sql).not.toMatch(/ OR /);
      expect((s.sql.match(/ IN \(/g) ?? []).length, s.sql).toBe(1);
    }
    const shape = reads.map((s) => /FROM (\w+) WHERE (\w+) IN/.exec(s.sql)!.slice(1).join("."));
    expect([...new Set(shape)].sort()).toEqual(
      [
        "acc_documents.relatedDocId",
        "acc_documents.salesOrderId",
        "acc_payments.documentId",
        "acc_payments.receiptId",
        "acc_payments.billingNoteId",
        "acc_billing_items.billingNoteId",
        "acc_billing_items.invoiceId",
        "acc_commission_payouts.salesOrderId",
      ].sort()
    );
    // Each of those once for this set (5 members fit one list), the member ids as its only parameters.
    expect(shape).toHaveLength(8);
    for (const s of reads) expect(s.params).toEqual(TREE_IDS);
  });

  it("the documents the set's rows name, read after them, are locked by primary key too", async () => {
    pair();
    await runStale(() => {
      addDoc("zz", { docType: "BN", docNo: "BN-zz" });
      docs.get("a1")!.relatedDocId = "zz";
    });
    const fetch = txs[0].stmts.filter((s) => /FROM acc_documents WHERE id IN/.test(s.sql) && !/ORDER BY/.test(s.sql));
    expect(fetch).toHaveLength(1);
    expect(fetch[0].sql).toBe(`SELECT id, docType, docNo, status, isTaxInvoice, issueDate, customerPoNo, buyerName, totalSatang, relatedDocId, salesOrderId, salesRecordId FROM acc_documents WHERE id IN (?) FOR UPDATE`);
    expect(fetch[0].params).toEqual(["zz"]);
  });

  it("the one plain read left is the documents sharing a member's Dashboard sale — acc_documents.salesRecordId has no index", async () => {
    fullTree();
    tellAll();
    await runRetentionDeletes(TODAY);
    const shared = txs[0].stmts.filter((s) => /^SELECT .* WHERE salesRecordId IN/.test(s.sql));
    expect(shared).toHaveLength(1);
    expect(shared[0].sql).not.toMatch(/FOR UPDATE/);
    expect(shared[0].params).toEqual(["s1"]);
    // Every other SELECT of the transaction locks.
    const plain = txs[0].stmts.filter((s) => /^SELECT /.test(s.sql) && !/FOR UPDATE$/.test(s.sql));
    expect(plain).toEqual(shared);
  });

  it("a row that comes back from two of the queries is counted once (payments by id, billing items by id)", async () => {
    addDoc("a1");
    addDoc("a2", { docType: "BN", docNo: "BN-a2" });
    addDoc("a3", { docType: "RE", docNo: "RE-a3", relatedDocId: "a1" });
    // Names three members: found by the documentId, the receiptId AND the billingNoteId query.
    payments.push({ id: "p1", documentId: "a1", receiptId: "a3", billingNoteId: "a2", paidDate: "2026-04-01" });
    // Names two members: found by the billingNoteId AND the invoiceId query.
    billingItems.push({ id: "bi1", billingNoteId: "a2", invoiceId: "a1" });
    tellAll();
    vi.mocked(buildRetentionSets).mockClear();
    await runRetentionDeletes(TODAY);
    const tx = txs[0];
    expect(tx.stmts.filter((s) => /^SELECT .* FROM acc_payments WHERE/.test(s.sql))).toHaveLength(3);
    expect(tx.stmts.filter((s) => /^SELECT .* FROM acc_billing_items WHERE/.test(s.sql))).toHaveLength(2);
    // The last call is the re-check inside the transaction (the one before it is the night's own read of every set).
    const input = vi.mocked(buildRetentionSets).mock.calls.at(-1)![0];
    expect(input.payments).toHaveLength(1);
    expect(input.billingItems).toHaveLength(1);
    expect(input.documents.map((d) => d.id).sort()).toEqual(["a1", "a2", "a3"]);
  });
});

// ── The re-check under the lock ──────────────────────────────────────────────

describe("runRetentionDeletes: what the owner was told about must still be exactly this", () => {
  const changed = { ...NOTHING, skipped: [{ key: "a1", reason: "changed" }] };
  const notDue = { ...NOTHING, skipped: [{ key: "a1", reason: "not-due" }] };

  const neighbours: [string, () => void][] = [
    ["a new credit note pointing at a member", () => addDoc("zz", { docType: "CN", docNo: "CN-zz", relatedDocId: "a1" })],
    ["a new invoice delivered from a member customer PO", () => addDoc("zz", { salesOrderId: "a1" })],
    ["a new document sharing a member's Dashboard sale", () => addDoc("zz", { salesRecordId: "s1" })],
    // The member's own link points out while the set stays joined by the others — nothing else says a document is missing.
    ["a member now pointing (relatedDocId) at a document outside the set", () => {
      addDoc("zz", { docType: "BN", docNo: "BN-zz" });
      docs.get("a1")!.relatedDocId = "zz";
    }],
    ["a member now pointing (salesOrderId) at a document outside the set", () => {
      addDoc("zz", { docType: "SO", docNo: null, customerPoNo: "PO-1" });
      docs.get("a2")!.salesOrderId = "zz";
    }],
    ["a member's link moved to a document outside the set (the set falls apart)", () => {
      addDoc("zz");
      docs.get("a2")!.relatedDocId = "zz";
    }],
    ["a payment row naming a member and a document outside the set", () => {
      addDoc("zz", { docType: "RE", docNo: "RE-zz" });
      payments.push({ id: "pz", documentId: "a1", receiptId: "zz", billingNoteId: null, paidDate: "2026-04-01" });
    }],
    ["a payment row naming an outside invoice and a member's receipt", () => {
      addDoc("zz");
      payments.push({ id: "pz", documentId: "zz", receiptId: "a2", billingNoteId: null, paidDate: "2026-04-01" });
    }],
    ["a billing item putting a member on an outside billing note", () => {
      addDoc("zz", { docType: "BN", docNo: "BN-zz" });
      billingItems.push({ id: "biz", billingNoteId: "zz", invoiceId: "a1" });
    }],
    ["a billing item putting an outside invoice on a member billing note", () => {
      addDoc("zz");
      billingItems.push({ id: "biz", billingNoteId: "a1", invoiceId: "zz" });
    }],
  ];

  it.each(neighbours)("%s: skipped as changed, and NO write ran", async (_name, mutate) => {
    pair();
    const result = await runStale(mutate);
    expect(result).toEqual(changed);
    expect(txs).toHaveLength(1);
    expect(writesOf(txs[0])).toEqual([]);
    expect(sendSystemHtmlEmail).not.toHaveBeenCalled();
  });

  it("a member is gone: skipped as changed after the lock alone — nothing else is even read", async () => {
    pair();
    const result = await runStale(() => docs.delete("a2"));
    expect(result).toEqual(changed);
    expect(txs[0].stmts).toHaveLength(1);
    expect(txs[0].stmts[0].sql).toMatch(/ORDER BY id FOR UPDATE$/);
  });

  it("a member gone from a set of more than 500: skipped as changed", async () => {
    addDoc("d0000");
    for (let i = 1; i < 700; i++) addDoc(`d${String(i).padStart(4, "0")}`, { relatedDocId: "d0000" });
    const result = await runStale(() => docs.delete("d0650"));
    expect(result).toEqual({ ...NOTHING, skipped: [{ key: "d0000", reason: "changed" }] });
    expect(writesOf(txs[0])).toEqual([]);
  });

  // A customer PO a1 and an invoice a2 delivered from it: the date rules (7.1) read the documents, the payments and the payouts.
  const later: [string, () => void][] = [
    ["a payment dated later on a member", () => payments.push({ id: "pz", documentId: "a2", receiptId: null, billingNoteId: null, paidDate: "2030-06-01" })],
    ["a commission payout dated later on a member customer PO", () => payouts.push({ id: "po1", salesOrderId: "a1", paidDate: "2031-01-01" })],
    ["a member whose date was changed to a later year", () => {
      docs.get("a2")!.issueDate = "2029-01-01";
    }],
    ["a payment whose date cannot be read", () => payments.push({ id: "pz", documentId: "a2", receiptId: null, billingNoteId: null, paidDate: "garbage" })],
    ["a member whose date cannot be read", () => {
      docs.get("a2")!.issueDate = "2026-02-30";
    }],
  ];

  it.each(later)("%s: the set is not due after all — skipped as not-due, and NO write ran", async (_name, mutate) => {
    addDoc("a1", { docType: "SO", docNo: null, customerPoNo: "PO-1" });
    addDoc("a2", { salesOrderId: "a1" });
    const result = await runStale(mutate);
    expect(result).toEqual(notDue);
    expect(txs).toHaveLength(1);
    expect(writesOf(txs[0])).toEqual([]);
    expect(sendSystemHtmlEmail).not.toHaveBeenCalled();
  });

  it("an unchanged world is not a reason to skip: the same checks pass and the set goes", async () => {
    pair();
    const result = await runStale(() => {});
    expect(result).toMatchObject({ deletedSets: 1, deletedDocs: 2, skipped: [] });
  });

  it("a skipped set does not stop the next one", async () => {
    pair();
    single("b1");
    const stale = currentSets();
    for (const s of stale) tell(s);
    addDoc("zz", { docType: "CN", docNo: "CN-zz", relatedDocId: "a1" });
    vi.mocked(loadRetentionSets).mockResolvedValue(stale);
    const result = await runRetentionDeletes(TODAY);
    expect(result).toMatchObject({ deletedSets: 1, deletedDocs: 1, skipped: [{ key: "a1", reason: "changed" }], waiting: 0, failed: 0 });
    expect(txs.map((tx) => writesOf(tx).length > 0)).toEqual([false, true]);
    // The skip is logged, with the set's key and why.
    expect(warnSpy.mock.calls.some((c) => String(c[0]).includes("[retention] delete skipped (changed)") && String(c[0]).includes("a1"))).toBe(true);
  });

  it("the facts that went into the e-mail are the LOCKED rows, not the ones read earlier in the night", async () => {
    pair();
    await runStale(() => {
      docs.get("a1")!.buyerName = "ชื่อใหม่ล่าสุด";
    });
    const [, , , text] = vi.mocked(sendSystemHtmlEmail).mock.calls[0];
    expect(text).toContain("ชื่อใหม่ล่าสุด");
    expect(text).not.toContain("ลูกค้า a1");
  });
});

// ── When a set cannot be deleted ─────────────────────────────────────────────

describe("runRetentionDeletes: a set that fails", () => {
  it("the notice row changes nothing (already marked): the whole set rolls back, counted as failed, the next set still goes", async () => {
    single("a1");
    single("b1");
    tellAll();
    noticeAffected = (params) => (params[1] === "n-a1" ? 0 : 1);
    const result = await runRetentionDeletes(TODAY);
    expect(result).toEqual({ deletedSets: 1, deletedDocs: 1, machinesKept: 0, waiting: 0, skipped: [], failed: 1, more: false, paused: false });
    expect(txs.map((tx) => tx.committed)).toEqual([false, true]);
    expect(events).toEqual(["rollback", "commit", "email"]);
    const logged = errorSpy.mock.calls.find((c) => c[0] === "[retention] delete FAILED");
    expect(logged?.[1]).toBe("a1");
    expect(logged?.[2]).toBeInstanceOf(Error);
    // The summary names only what was really deleted.
    const [, , , text] = vi.mocked(sendSystemHtmlEmail).mock.calls[0];
    expect(text).toContain("ลูกค้า b1");
    expect(text).not.toContain("ลูกค้า a1");
  });

  it("a statement that throws midway (a database error) rolls the set back and carries on with the next", async () => {
    single("a1");
    single("b1");
    tellAll();
    failWhen = (label, params) => label === "DELETE acc_payments" && params.includes("a1");
    const result = await runRetentionDeletes(TODAY);
    expect(result).toMatchObject({ deletedSets: 1, deletedDocs: 1, failed: 1 });
    expect(txs.map((tx) => tx.committed)).toEqual([false, true]);
    expect(errorSpy.mock.calls.some((c) => c[0] === "[retention] delete FAILED" && c[1] === "a1")).toBe(true);
  });

  it("every set failing is not an error out of the job: the result says how many", async () => {
    single("a1");
    single("b1");
    tellAll();
    failWhen = () => true;
    const result = await runRetentionDeletes(TODAY);
    expect(result).toEqual({ ...NOTHING, failed: 2 });
    expect(sendSystemHtmlEmail).not.toHaveBeenCalled();
  });
});

// ── The nightly limits ───────────────────────────────────────────────────────

describe("runRetentionDeletes: the cap and the time budget", () => {
  const threeSets = () => {
    single("a1");
    single("b1");
    single("c1");
    tellAll();
  };

  it("3 sets that may go with a cap of 2: two are deleted, the rest wait for tomorrow", async () => {
    threeSets();
    const result = await runRetentionDeletes(TODAY, { maxSets: 2 });
    expect(result).toMatchObject({ deletedSets: 2, deletedDocs: 2, more: true, waiting: 0 });
    expect(txs.map((tx) => stmtOf(tx, "UPDATE acc_retention_notices")[0].params[1])).toEqual(["n-a1", "n-b1"]);
  });

  it("a cap equal to the number of sets that may go is not 'more'", async () => {
    threeSets();
    const result = await runRetentionDeletes(TODAY, { maxSets: 3 });
    expect(result).toMatchObject({ deletedSets: 3, more: false });
  });

  it("a set that is skipped or fails counts toward the cap: no more than maxSets transactions a night", async () => {
    threeSets();
    failWhen = (label, params) => label === "DELETE acc_documents" && params.includes("a1");
    const result = await runRetentionDeletes(TODAY, { maxSets: 2 });
    expect(txs).toHaveLength(2);
    expect(result).toMatchObject({ deletedSets: 1, failed: 1, more: true });
  });

  it("the default cap is 100 sets", async () => {
    for (let i = 0; i < 105; i++) single(`s${String(i).padStart(3, "0")}`);
    tellAll();
    const result = await runRetentionDeletes(TODAY);
    expect(result).toMatchObject({ deletedSets: 100, deletedDocs: 100, more: true });
    expect(txs).toHaveLength(100);
  });

  it("past the time budget no NEW set is started (the one running finishes), and it is 'more'", async () => {
    for (const id of ["a1", "b1", "c1", "d1"]) single(id);
    tellAll();
    tickMs = 10_000; // each set takes 10 s on the fake clock
    const result = await runRetentionDeletes(TODAY, { timeBudgetMs: 15_000, now: () => clock });
    // t=0 start a1 → 10 s; b1 starts (10 < 15) → 20 s; c1 would start at 20 ≥ 15: stop.
    expect(result).toMatchObject({ deletedSets: 2, more: true });
    expect(txs).toHaveLength(2);
  });

  it("a budget already spent before the first set starts nothing: more, and no transaction", async () => {
    threeSets();
    const result = await runRetentionDeletes(TODAY, { timeBudgetMs: 0, now: () => clock });
    expect(result).toEqual({ ...NOTHING, more: true });
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it("enough time for everything is not 'more'", async () => {
    threeSets();
    tickMs = 1_000;
    const result = await runRetentionDeletes(TODAY, { timeBudgetMs: 25_000, now: () => clock });
    expect(result).toMatchObject({ deletedSets: 3, more: false });
  });

  it("no set that may go means no 'more' whatever the budget", async () => {
    single("a1"); // no notice
    expect(await runRetentionDeletes(TODAY, { timeBudgetMs: 0, now: () => clock })).toEqual({ ...NOTHING, waiting: 1 });
  });
});

// ── The summary e-mail ───────────────────────────────────────────────────────

describe("runRetentionDeletes: the summary e-mail", () => {
  it("ONE e-mail to the owner's fixed address after the deletes are committed, with no attachment", async () => {
    fullTree();
    single("z1");
    tellAll();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2033-01-01T20:30:00.000Z")); // 03:30 on 2 Jan in Bangkok
    await runRetentionDeletes(TODAY);
    expect(sendSystemHtmlEmail).toHaveBeenCalledTimes(1);
    expect(events).toEqual(["commit", "commit", "email"]);
    const call = vi.mocked(sendSystemHtmlEmail).mock.calls[0];
    expect(call).toHaveLength(4);
    const [to, subject, html, text] = call;
    expect(to).toBe(PASSWORD_OTP_EMAIL);
    expect(subject).toBe("[ลบแล้ว] เอกสารบัญชีครบ 6 ปี 6 ใบ (2 ชุด)");
    expect(html).toContain("ลบเอกสารบัญชีที่เก็บครบ 6 ปีแล้ว");
    expect(text).toContain("ลบเมื่อ: 02 ม.ค. 2033 03:30");
    expect(text).toContain("จำนวนชุด: 2 ชุด");
    expect(text).toContain("จำนวนเอกสาร: 6 ใบ");
    // The invoices only: inv1 (1,070.00) + z1 (1,000.00) — the receipt, credit note, billing note and PO are the same money again.
    expect(text).toContain("มูลค่าใบแจ้งหนี้รวม (ไม่นับที่ยกเลิก): 2,070.00 บาท");
    expect(text).toContain("ใบแจ้งหนี้/ใบกำกับภาษี INV2026030001");
    expect(text).toContain("PO ลูกค้า PO-77");
    expect(text).not.toContain("ยังมีเอกสารที่ครบกำหนดเหลืออยู่");
  });

  it("when the cap left sets for tomorrow, it says so", async () => {
    single("a1");
    single("b1");
    tellAll();
    await runRetentionDeletes(TODAY, { maxSets: 1 });
    const [, , , text] = vi.mocked(sendSystemHtmlEmail).mock.calls[0];
    expect(text).toContain("ยังมีเอกสารที่ครบกำหนดเหลืออยู่ ระบบจะลบต่อในคืนถัดไป");
  });

  it("is not sent when nothing was deleted: nothing at all, a set only waiting, a set only skipped", async () => {
    await runRetentionDeletes(TODAY); // nothing at all
    single("a1");
    await runRetentionDeletes(TODAY); // a1 waits: no notice
    expect(sendSystemHtmlEmail).not.toHaveBeenCalled();

    docs.clear();
    pair();
    const result = await runStale(() => addDoc("zz", { docType: "CN", docNo: "CN-zz", relatedDocId: "a1" })); // skipped
    expect(result).toMatchObject({ deletedSets: 0, skipped: [{ key: "a1", reason: "changed" }] });
    expect(sendSystemHtmlEmail).not.toHaveBeenCalled();
  });

  it("is not sent when mail is off, and the deletes still stand", async () => {
    vi.mocked(isMailConfigured).mockReturnValue(false);
    single("a1");
    tellAll();
    const result = await runRetentionDeletes(TODAY);
    expect(result).toMatchObject({ deletedSets: 1 });
    expect(txs[0].committed).toBe(true);
    expect(sendSystemHtmlEmail).not.toHaveBeenCalled();
    expect(warnSpy.mock.calls.some((c) => String(c[0]).includes("no summary e-mail was sent"))).toBe(true);
  });

  it("an e-mail that throws is only logged: the deletes are committed and the result still reports them", async () => {
    single("a1");
    single("b1");
    tellAll();
    vi.mocked(sendSystemHtmlEmail).mockRejectedValue(new Error("smtp down"));
    const result = await runRetentionDeletes(TODAY);
    expect(result).toEqual({ deletedSets: 2, deletedDocs: 2, machinesKept: 0, waiting: 0, skipped: [], failed: 0, more: false, paused: false });
    expect(txs.every((tx) => tx.committed)).toBe(true);
    expect(errorSpy.mock.calls.some((c) => String(c[0]).includes("summary") && c[1] instanceof Error)).toBe(true);
  });

  it("a failing e-mail does not undo or repeat anything: no second attempt, no extra transaction", async () => {
    single("a1");
    tellAll();
    vi.mocked(sendSystemHtmlEmail).mockRejectedValue(new Error("smtp down"));
    await runRetentionDeletes(TODAY);
    expect(sendSystemHtmlEmail).toHaveBeenCalledTimes(1);
    expect(txs).toHaveLength(1);
  });
});

describe("retentionDeletedEmail", () => {
  const ruleDoc = (id: string, over: Partial<RetentionDoc> = {}): RetentionDoc => ({
    id, docType: "INV", docNo: `INV-${id}`, status: "issued", issueDate: "2026-03-05", customerPoNo: "", buyerName: `ลูกค้า ${id}`,
    totalSatang: 100000, relatedDocId: null, salesOrderId: null, salesRecordId: null, ...over,
  });
  const mkSet = (documents: RetentionDoc[]): RetentionSet => {
    const documentIds = documents.map((d) => d.id).sort();
    return { key: documentIds[0], documentIds, documents, newestDate: "2026-03-05", dueDate: "2033-01-01" };
  };
  const AT = "2033-01-01T20:30:00.000Z"; // 02 ม.ค. 2033 03:30 in Bangkok

  it("the subject, the title, the intro and the facts", () => {
    const sets = [mkSet([ruleDoc("a1"), ruleDoc("a2", { docType: "RE", docNo: "RE-a2" })]), mkSet([ruleDoc("b1")])];
    const { subject, html, text } = retentionDeletedEmail({ sets, at: AT, more: false });
    expect(subject).toBe("[ลบแล้ว] เอกสารบัญชีครบ 6 ปี 3 ใบ (2 ชุด)");
    expect(html).toContain("ลบเอกสารบัญชีที่เก็บครบ 6 ปีแล้ว");
    expect(text).toContain("ลบโดยอัตโนมัติ");
    expect(text).toContain("30 วัน");
    expect(text).toContain("ไฟล์ Excel");
    expect(text).toContain("เครื่อง");
    expect(text).toContain("ลบเมื่อ: 02 ม.ค. 2033 03:30");
    expect(text).toContain("จำนวนชุด: 2 ชุด");
    expect(text).toContain("จำนวนเอกสาร: 3 ใบ");
    // The invoices a1 and b1 only (the receipt is the same money again).
    expect(text).toContain("มูลค่าใบแจ้งหนี้รวม (ไม่นับที่ยกเลิก): 2,000.00 บาท");
  });

  it("the value is the issued invoices only: a voided invoice, a receipt, a credit note and a PO are not added", () => {
    const sets = [
      mkSet([
        ruleDoc("a1", { totalSatang: 100000 }),
        ruleDoc("a2", { docType: "INV", status: "void", totalSatang: 50000 }),
        ruleDoc("a3", { docType: "RE", totalSatang: 100000 }),
        ruleDoc("a4", { docType: "CN", totalSatang: 10000 }),
        ruleDoc("a5", { docType: "SO", docNo: null, customerPoNo: "PO-5", totalSatang: 900000 }),
      ]),
      mkSet([ruleDoc("b1", { totalSatang: 25000 })]),
    ];
    expect(retentionDeletedEmail({ sets, at: AT, more: false }).text).toContain("มูลค่าใบแจ้งหนี้รวม (ไม่นับที่ยกเลิก): 1,250.00 บาท");
  });

  it("a notice with no invoice shows 0.00", () => {
    const sets = [mkSet([ruleDoc("a1", { docType: "BN", docNo: "BN-1" })])];
    expect(retentionDeletedEmail({ sets, at: AT, more: false }).text).toContain("มูลค่าใบแจ้งหนี้รวม (ไม่นับที่ยกเลิก): 0.00 บาท");
  });

  it("names the documents as printed: a tax invoice by its tax label, a customer PO by the customer's number, a draft as a draft", () => {
    const sets = [
      mkSet([
        ruleDoc("a1", { docNo: "INV-A1" }),
        ruleDoc("a2", { docNo: "INV-A2" }),
        ruleDoc("a3", { docType: "SO", docNo: null, customerPoNo: "PO-9" }),
        ruleDoc("a4", { docType: "BN", docNo: null, status: "draft" }),
      ]),
    ];
    const { text } = retentionDeletedEmail({ sets, at: AT, more: false, taxInvoiceIds: new Set(["a1"]) });
    expect(text).toContain("ใบแจ้งหนี้/ใบกำกับภาษี INV-A1");
    expect(text).toContain("| ใบแจ้งหนี้ INV-A2 |");
    expect(text).toContain("PO ลูกค้า PO-9");
    expect(text).toContain("ใบวางบิล (ร่าง)");
  });

  it("lists at most 100 documents, then says how many more", () => {
    expect(EMAIL_ROWS_MAX).toBe(100);
    const many = Array.from({ length: 130 }, (_, i) => ruleDoc(`d${String(i + 1).padStart(4, "0")}`, { docNo: `INV-${String(i + 1).padStart(4, "0")}` }));
    const { text } = retentionDeletedEmail({ sets: [mkSet(many)], at: AT, more: false });
    expect(text).toContain("INV-0100");
    expect(text).not.toContain("INV-0101");
    expect(text).toContain("และอีก 30 ใบ");
    expect(text).toContain("จำนวนเอกสาร: 130 ใบ");
  });

  it("no 'and N more' line when everything fits", () => {
    expect(retentionDeletedEmail({ sets: [mkSet([ruleDoc("a1")])], at: AT, more: false }).text).not.toContain("และอีก");
  });

  it("'more' adds the note that the rest goes tomorrow; not 'more' does not", () => {
    const sets = [mkSet([ruleDoc("a1")])];
    expect(retentionDeletedEmail({ sets, at: AT, more: true }).text).toContain("ยังมีเอกสารที่ครบกำหนดเหลืออยู่ ระบบจะลบต่อในคืนถัดไป");
    expect(retentionDeletedEmail({ sets, at: AT, more: false }).text).not.toContain("ยังมีเอกสารที่ครบกำหนดเหลืออยู่");
  });

  it("has no 'if it was not you' warning — nobody has to act on it", () => {
    const { html, text } = retentionDeletedEmail({ sets: [mkSet([ruleDoc("a1")])], at: AT, more: true });
    expect(html).not.toContain("#fff7ed");
    expect(text).not.toContain("ไม่ใช่คุณ");
  });

  it("a customer's name is escaped in the HTML", () => {
    const { html } = retentionDeletedEmail({ sets: [mkSet([ruleDoc("a1", { buyerName: "<b>x</b> & Co" })])], at: AT, more: false });
    expect(html).not.toContain("<b>x</b>");
    expect(html).toContain("&lt;b&gt;x&lt;/b&gt; &amp; Co");
  });
});

// ── Details ──────────────────────────────────────────────────────────────────

describe("the audit line stays short", () => {
  it("a very long buyer name or customer PO number cannot push the line past its limit — the notice day is still said", async () => {
    addDoc("a1", { buyerName: "ก".repeat(5000), docNo: "INV-" + "9".repeat(200) });
    addDoc("a2", { docType: "SO", docNo: null, customerPoNo: "P".repeat(300), relatedDocId: "a1", buyerName: "ข".repeat(5000) });
    tellAll();
    await runRetentionDeletes(TODAY);
    const lines = stmtOf(txs[0], "INSERT acc_audit_log");
    expect(lines).toHaveLength(2);
    for (const l of lines) {
      const detail = String(l.params[7]);
      expect(detail.length).toBeLessThanOrEqual(AUDIT_DETAIL_MAX);
      expect(detail).toContain("แจ้งเจ้าของล่วงหน้าเมื่อ 2 ธ.ค. 2032");
      expect(detail.startsWith("ลบอัตโนมัติ (เก็บครบ 6 ปี)")).toBe(true);
      // The audit table's docNo column holds 60 characters: a longer one would make the insert fail and keep the set.
      expect(String(l.params[6]).length).toBeLessThanOrEqual(60);
    }
  });
});

// ── The pause switch (Q7.4a) ─────────────────────────────────────────────────

describe("runRetentionDeletes: the pause switch", () => {
  const setPaused = (isPaused: () => boolean) =>
    vi.mocked(getRetentionPause).mockImplementation(async () => ({ paused: isPaused(), at: null, by: null }));

  it("not paused: the result says paused false, and the switch was read first, before any set", async () => {
    single("a1");
    tellAll();
    const result = await runRetentionDeletes(TODAY);
    expect(result.paused).toBe(false);
    expect(vi.mocked(getRetentionPause).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(loadRetentionSets).mock.invocationCallOrder[0]);
  });

  it("paused at the start: nothing is read, nothing is deleted, nothing is sent — even for a due set the owner was told about", async () => {
    pair();
    single("b1");
    tellAll();
    vi.mocked(getRetentionPause).mockResolvedValue({ paused: true, at: "2032-12-20T03:00:00.000Z", by: "admin" });
    const result = await runRetentionDeletes(TODAY);
    expect(result).toEqual({ ...NOTHING, paused: true });
    expect(loadRetentionSets).not.toHaveBeenCalled();
    expect(outside).toEqual([]);
    expect(query).not.toHaveBeenCalled();
    expect(withTransaction).not.toHaveBeenCalled();
    expect(txs).toEqual([]);
    expect(sendSystemHtmlEmail).not.toHaveBeenCalled();
    expect(isMailConfigured).not.toHaveBeenCalled();
  });

  it("a damaged setting counts as paused (the pause read says so): nothing goes", async () => {
    single("a1");
    tellAll();
    vi.mocked(getRetentionPause).mockResolvedValue({ paused: true, at: null, by: null });
    expect(await runRetentionDeletes(TODAY)).toEqual({ ...NOTHING, paused: true });
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it("a switch that cannot be read throws out of the delete — nothing was read or deleted", async () => {
    single("a1");
    tellAll();
    vi.mocked(getRetentionPause).mockRejectedValue(new Error("db down"));
    await expect(runRetentionDeletes(TODAY)).rejects.toThrow("db down");
    expect(loadRetentionSets).not.toHaveBeenCalled();
    expect(withTransaction).not.toHaveBeenCalled();
    expect(sendSystemHtmlEmail).not.toHaveBeenCalled();
  });

  it("the switch is read again before EACH set: three sets, four reads (once at the start, once before each)", async () => {
    for (const id of ["a1", "b1", "c1"]) single(id);
    tellAll();
    const result = await runRetentionDeletes(TODAY);
    expect(result).toMatchObject({ deletedSets: 3, paused: false, more: false });
    expect(getRetentionPause).toHaveBeenCalledTimes(4);
  });

  it("paused while the night's run is going: the sets not started are left, it is paused AND more, and the summary covers what was already deleted", async () => {
    for (const id of ["a1", "b1", "c1"]) single(id);
    tellAll();
    // The owner presses the switch after the first set has been deleted.
    setPaused(() => txs.length >= 1);
    const result = await runRetentionDeletes(TODAY);
    expect(result).toEqual({ ...NOTHING, deletedSets: 1, deletedDocs: 1, paused: true, more: true });
    expect(txs).toHaveLength(1);
    expect(stmtOf(txs[0], "DELETE acc_documents")[0].params).toEqual(["a1"]); // a1 went; b1 and c1 were never started
    // Not counted as waiting, skipped or failed: they simply were not started.
    expect(result.waiting).toBe(0);
    expect(result.failed).toBe(0);
    expect(sendSystemHtmlEmail).toHaveBeenCalledTimes(1);
    const [to, subject, , text] = vi.mocked(sendSystemHtmlEmail).mock.calls[0];
    expect(to).toBe(PASSWORD_OTP_EMAIL);
    expect(subject).toBe("[ลบแล้ว] เอกสารบัญชีครบ 6 ปี 1 ใบ (1 ชุด)");
    expect(text).toContain("ยังมีเอกสารที่ครบกำหนดเหลืออยู่");
    expect(events).toEqual(["commit", "email"]);
  });

  it("paused after the start but before the first set: no set is started, it is paused and more, and no e-mail goes (nothing was deleted)", async () => {
    single("a1");
    tellAll();
    let reads = 0;
    setPaused(() => ++reads > 1);
    const result = await runRetentionDeletes(TODAY);
    expect(result).toEqual({ ...NOTHING, paused: true, more: true });
    expect(withTransaction).not.toHaveBeenCalled();
    expect(sendSystemHtmlEmail).not.toHaveBeenCalled();
  });

  it("a switch that cannot be read in the middle of the run stops the run (nothing more is deleted), still sends the summary and logs it", async () => {
    for (const id of ["a1", "b1", "c1"]) single(id);
    tellAll();
    vi.mocked(getRetentionPause).mockImplementation(async () => {
      if (txs.length >= 1) throw new Error("db down mid-run");
      return { paused: false, at: null, by: null };
    });
    const result = await runRetentionDeletes(TODAY);
    expect(result).toMatchObject({ deletedSets: 1, deletedDocs: 1, more: true, paused: false, failed: 0 });
    expect(txs).toHaveLength(1);
    expect(sendSystemHtmlEmail).toHaveBeenCalledTimes(1);
    expect(errorSpy.mock.calls.some((c) => String(c[0]).includes("pause") && c[1] instanceof Error)).toBe(true);
  });

  it("the cap is checked before the switch: a run that has reached it does not read the switch again", async () => {
    for (const id of ["a1", "b1"]) single(id);
    tellAll();
    const result = await runRetentionDeletes(TODAY, { maxSets: 1 });
    expect(result).toMatchObject({ deletedSets: 1, more: true, paused: false });
    // The start, and before the first set — not before the second, which the cap refused.
    expect(getRetentionPause).toHaveBeenCalledTimes(2);
  });
});
