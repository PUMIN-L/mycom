// @vitest-environment node
/**
 * The 30-day notice before accounting documents are deleted (lib/accounting/retentionNotice.ts, Q7.2): every night the
 * sets due within 30 days (or already overdue) are emailed to the owner's fixed inbox with an Excel list of exactly
 * what will go — ONCE per exact set of documents — and the notice is written down (acc_retention_notices) inside the
 * same transaction as the email, so no email means no row, and so later no delete. Nothing is deleted here.
 * The database is a small fake world; the transaction really keeps or drops what was written in it.
 */
import { createHash } from "crypto";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("@/app/lib/db", () => ({ query: vi.fn(), withTransaction: vi.fn() }));
import { query, withTransaction } from "@/app/lib/db";
vi.mock("@/app/lib/mailer", () => ({ isMailConfigured: vi.fn(() => true), sendSystemHtmlEmail: vi.fn(async () => {}) }));
import { isMailConfigured, sendSystemHtmlEmail } from "@/app/lib/mailer";
vi.mock("@/app/lib/xlsxServer", () => ({ excelFileBuffer: vi.fn(async () => Buffer.from("xlsx-bytes")) }));
import { excelFileBuffer } from "@/app/lib/xlsxServer";
vi.mock("@/app/lib/accounting/retention", () => ({ loadRetentionSets: vi.fn() }));
import { loadRetentionSets } from "@/app/lib/accounting/retention";
// The pause switch (Q7.4a) is asserted in accountingRetentionSettings.test.ts; here only that the notice honours it.
vi.mock("@/app/lib/accounting/retentionSettings", () => ({ getRetentionPause: vi.fn() }));
import { getRetentionPause } from "@/app/lib/accounting/retentionSettings";

import { PASSWORD_OTP_EMAIL } from "@/app/lib/passwordReset";
import type { RetentionDoc, RetentionSet } from "@/app/lib/accounting/retentionRules";
import { retentionFileName } from "@/app/lib/accounting/retentionSheets";
import { NOTICE_DAYS, retentionIdsHash, retentionNoticeEmail, sendRetentionNotices } from "@/app/lib/accounting/retentionNotice";

const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

// ── The fake world ───────────────────────────────────────────────────────────

const ruleDoc = (id: string, over: Partial<RetentionDoc> = {}): RetentionDoc => ({
  id, docType: "INV", docNo: `INV-${id}`, status: "issued", issueDate: "2026-03-05", customerPoNo: "", buyerName: `ลูกค้า ${id}`,
  totalSatang: 100000, relatedDocId: null, salesOrderId: null, salesRecordId: null, ...over,
});
const mkSet = (docs: RetentionDoc[], dueDate: string | null = "2033-01-01"): RetentionSet => {
  const documentIds = docs.map((d) => d.id).sort();
  return { key: documentIds[0], documentIds, documents: docs, newestDate: "2026-03-05", dueDate };
};

/** Hashes the owner has already been told about. */
let told = new Set<string>();
/** acc_documents rows by id (anything not here is read back as "not found"). */
let docRows = new Map<string, Record<string, unknown>>();
let lineRows: Record<string, unknown>[] = [];
let paymentRows: Record<string, unknown>[] = [];

const fullRow = (d: RetentionDoc): Record<string, unknown> => ({
  id: d.id, docType: d.docType, docNo: d.docNo, status: d.status, isTaxInvoice: 1, issueDate: d.issueDate, buyerName: d.buyerName,
  buyerTaxId: "0105512345678", buyerBranch: "00000", customerPoNo: d.customerPoNo, projectName: "", vatBaseSatang: "93458", vatSatang: "6542",
  totalSatang: String(d.totalSatang), paidSatang: "0", voidReason: null,
});

/** What was kept: only what a COMMITTED transaction wrote. */
let committed: unknown[][] = [];
let events: string[] = [];
let failInsertWith: Error | null = null;

function install() {
  vi.mocked(query).mockImplementation((async (sql: string, params: unknown[] = []) => {
    const text = String(sql);
    const ids = new Set(params.map(String));
    if (/FROM acc_retention_notices/.test(text)) return [params.filter((h) => told.has(String(h))).map((idsHash) => ({ idsHash })), []];
    if (/FROM acc_documents/.test(text)) return [[...ids].flatMap((id) => (docRows.has(id) ? [docRows.get(id)!] : [])), []];
    if (/FROM acc_document_lines/.test(text)) return [lineRows.filter((l) => ids.has(String(l.documentId))), []];
    if (/FROM acc_payments/.test(text)) {
      return [paymentRows.filter((p) => [p.documentId, p.receiptId, p.billingNoteId].some((x) => x != null && ids.has(String(x)))), []];
    }
    return [[], []];
  }) as never);
  vi.mocked(withTransaction).mockImplementation((async (fn: (conn: unknown) => Promise<unknown>) => {
    const written: unknown[][] = [];
    const conn = {
      query: vi.fn(async (sql: string, params: unknown[] = []) => {
        if (/INSERT INTO acc_retention_notices/.test(String(sql))) {
          if (failInsertWith) throw failInsertWith;
          events.push("insert");
          written.push(params);
        }
        return [{ affectedRows: 1 }, []];
      }),
    };
    try {
      const result = await fn(conn);
      events.push("commit");
      committed.push(...written);
      return result;
    } catch (error) {
      events.push("rollback");
      throw error;
    }
  }) as never);
  vi.mocked(sendSystemHtmlEmail).mockImplementation(async () => {
    events.push("email");
  });
}

/** Every row a committed transaction wrote to acc_retention_notices, as named columns (8 params per row). */
function noticeRows() {
  const rows: { id: string; setKey: string; idsHash: string; documentIds: string; documentCount: number; dueDate: string; deleteOn: string; noticedAt: string }[] = [];
  for (const params of committed) {
    for (let i = 0; i < params.length; i += 8) {
      const [id, setKey, idsHash, documentIds, documentCount, dueDate, deleteOn, noticedAt] = params.slice(i, i + 8) as [string, string, string, string, number, string, string, string];
      rows.push({ id, setKey, idsHash, documentIds, documentCount, dueDate, deleteOn, noticedAt });
    }
  }
  return rows;
}

/** Make one or more sets due and readable: the rule rows, and the full rows the notice reads back. */
function world(newSets: RetentionSet[]) {
  vi.mocked(loadRetentionSets).mockResolvedValue(newSets);
  for (const s of newSets) for (const d of s.documents) docRows.set(d.id, fullRow(d));
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(query).mockReset();
  vi.mocked(withTransaction).mockReset();
  vi.mocked(sendSystemHtmlEmail).mockReset();
  vi.mocked(isMailConfigured).mockReturnValue(true);
  vi.mocked(excelFileBuffer).mockResolvedValue(Buffer.from("xlsx-bytes"));
  told = new Set();
  docRows = new Map();
  lineRows = [];
  paymentRows = [];
  committed = [];
  events = [];
  failInsertWith = null;
  vi.mocked(loadRetentionSets).mockResolvedValue([]);
  vi.mocked(getRetentionPause).mockReset();
  vi.mocked(getRetentionPause).mockResolvedValue({ paused: false, at: null, by: null });
  install();
});

afterEach(() => {
  vi.restoreAllMocks();
});

const TODAY = "2032-12-02"; // + 30 days = 2033-01-01

// ── The hash ─────────────────────────────────────────────────────────────────

describe("retentionIdsHash", () => {
  it("is 64 hex characters, the same for the same ids, different for different ids", () => {
    const a = retentionIdsHash(["a1", "a2"]);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(retentionIdsHash(["a1", "a2"])).toBe(a);
    expect(retentionIdsHash(["a1", "a3"])).not.toBe(a);
    expect(retentionIdsHash(["a1"])).not.toBe(a);
    // One set of two is not two sets of one — the list's own shape counts, not just its letters.
    expect(retentionIdsHash(["a1a2"])).not.toBe(a);
  });

  it("is sha256 of the JSON of the (already sorted) ids — so a stored hash can never silently change meaning", () => {
    expect(retentionIdsHash(["a1", "a2"])).toBe(createHash("sha256").update('["a1","a2"]').digest("hex"));
    expect(retentionIdsHash([])).toBe(createHash("sha256").update("[]").digest("hex"));
  });
});

// ── What is told, and when ───────────────────────────────────────────────────

describe("sendRetentionNotices: nothing to tell", () => {
  it("nothing due: no email, no write, no reading of documents", async () => {
    world([]);
    const result = await sendRetentionNotices(TODAY);
    expect(result).toEqual({ status: "none", sets: 0, documents: 0, deleteOn: null });
    expect(sendSystemHtmlEmail).not.toHaveBeenCalled();
    expect(withTransaction).not.toHaveBeenCalled();
    expect(excelFileBuffer).not.toHaveBeenCalled();
  });

  it("a set that is not due for another 31 days is not told yet", async () => {
    world([mkSet([ruleDoc("a1")], "2033-01-02")]); // TODAY + 31
    const result = await sendRetentionNotices(TODAY);
    expect(result.status).toBe("none");
    expect(sendSystemHtmlEmail).not.toHaveBeenCalled();
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it("a set that is never due (an unreadable date) is never told", async () => {
    world([mkSet([ruleDoc("a1")], null)]);
    expect((await sendRetentionNotices(TODAY)).status).toBe("none");
    expect(sendSystemHtmlEmail).not.toHaveBeenCalled();
  });

  it("a set already told — exactly these documents — is not told again, and nothing is written", async () => {
    world([mkSet([ruleDoc("a1")], "2033-01-01")]);
    told.add(retentionIdsHash(["a1"]));
    const result = await sendRetentionNotices(TODAY);
    expect(result).toEqual({ status: "none", sets: 0, documents: 0, deleteOn: null });
    expect(sendSystemHtmlEmail).not.toHaveBeenCalled();
    expect(withTransaction).not.toHaveBeenCalled();
    expect(vi.mocked(query).mock.calls.some(([sql]) => /FROM acc_documents/.test(String(sql)))).toBe(false);
  });

  it("the same set after a new document joined it is a different set: told again", async () => {
    told.add(retentionIdsHash(["a1"]));
    world([mkSet([ruleDoc("a1"), ruleDoc("a2")], "2033-01-01")]);
    const result = await sendRetentionNotices(TODAY);
    expect(result.status).toBe("sent");
    expect(result.documents).toBe(2);
    expect(noticeRows().map((r) => r.idsHash)).toEqual([retentionIdsHash(["a1", "a2"])]);
  });

  it("tells only the sets not yet told, when some are", async () => {
    world([mkSet([ruleDoc("a1")]), mkSet([ruleDoc("b1")])]);
    told.add(retentionIdsHash(["a1"]));
    const result = await sendRetentionNotices(TODAY);
    expect(result).toMatchObject({ status: "sent", sets: 1, documents: 1 });
    expect(noticeRows().map((r) => r.setKey)).toEqual(["b1"]);
    // The Excel lists what is in THIS notice only.
    const sheets = vi.mocked(excelFileBuffer).mock.calls[0][0];
    expect(sheets[0].rows.map((r) => r["เลขที่"])).toEqual(["INV-b1"]);
  });
});

describe("sendRetentionNotices: the notice", () => {
  it("a set due within 30 days: ONE email to the owner's fixed address with ONE .xlsx attached, and its row written", async () => {
    world([mkSet([ruleDoc("a1"), ruleDoc("a2")], "2033-01-01")]);
    const result = await sendRetentionNotices(TODAY);
    expect(result).toEqual({ status: "sent", sets: 1, documents: 2, deleteOn: "2033-01-01" });

    expect(sendSystemHtmlEmail).toHaveBeenCalledTimes(1);
    const [to, subject, html, text, attachments] = vi.mocked(sendSystemHtmlEmail).mock.calls[0];
    expect(to).toBe(PASSWORD_OTP_EMAIL);
    expect(subject).toContain("[แจ้งล่วงหน้า]");
    expect(subject).toContain("2 ใบ");
    expect(html).toContain("เอกสารบัญชีที่จะถูกลบอัตโนมัติ");
    expect(text).toContain("1 ม.ค. 2033");
    expect(attachments).toEqual([{ filename: retentionFileName("2033-01-01"), content: Buffer.from("xlsx-bytes"), contentType: XLSX_TYPE }]);

    const rows = noticeRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      setKey: "a1",
      idsHash: retentionIdsHash(["a1", "a2"]),
      documentIds: JSON.stringify(["a1", "a2"]),
      documentCount: 2,
      dueDate: "2033-01-01",
      deleteOn: "2033-01-01",
    });
    expect(rows[0].id).toMatch(/^[0-9a-f-]{36}$/);
    expect(new Date(rows[0].noticedAt).toISOString()).toBe(rows[0].noticedAt);
  });

  it("writes the row, THEN sends the email, THEN commits — all in one transaction", async () => {
    world([mkSet([ruleDoc("a1")])]);
    await sendRetentionNotices(TODAY);
    expect(events).toEqual(["insert", "email", "commit"]);
    expect(withTransaction).toHaveBeenCalledTimes(1);
  });

  it("the horizon: due exactly today + 30 days is included, today + 31 is not", async () => {
    expect(NOTICE_DAYS).toBe(30);
    world([mkSet([ruleDoc("on")], "2033-01-01"), mkSet([ruleDoc("after")], "2033-01-02")]);
    const result = await sendRetentionNotices(TODAY);
    expect(result).toMatchObject({ status: "sent", sets: 1, documents: 1 });
    expect(noticeRows().map((r) => r.setKey)).toEqual(["on"]);
  });

  it("an overdue set is deleted no earlier than 30 days from TODAY, whatever its own due date was", async () => {
    world([mkSet([ruleDoc("old")], "2026-01-01")]);
    const result = await sendRetentionNotices("2026-12-14");
    expect(result.deleteOn).toBe("2027-01-13");
    expect(noticeRows()[0]).toMatchObject({ dueDate: "2026-01-01", deleteOn: "2027-01-13" });
  });

  it("a set due inside the window is deleted 30 days from today at the earliest, and on its due date at the latest", async () => {
    // The first night it is in the window is already past its due date: 2032-12-05 + 30 days is 2033-01-04.
    world([mkSet([ruleDoc("a1")], "2033-01-01")]);
    await sendRetentionNotices("2032-12-05");
    expect(noticeRows()[0]).toMatchObject({ dueDate: "2033-01-01", deleteOn: "2033-01-04" });
  });

  it("several sets in one night are ONE email with all their rows, the set due first listed first", async () => {
    world([mkSet([ruleDoc("a1")], "2033-01-01"), mkSet([ruleDoc("b1"), ruleDoc("b2")], "2032-12-20"), mkSet([ruleDoc("c1")], "2033-01-01")]);
    const result = await sendRetentionNotices(TODAY);
    expect(sendSystemHtmlEmail).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ status: "sent", sets: 3, documents: 4 });
    expect(noticeRows()).toHaveLength(3);
    expect(noticeRows().every((r) => r.deleteOn === "2033-01-01")).toBe(true);
    // The Excel names every document, numbered by set in the order they are given.
    const sheets = vi.mocked(excelFileBuffer).mock.calls[0][0];
    expect(sheets.map((s) => s.name)).toEqual(["เอกสาร", "รายการสินค้า", "รับชำระ"]);
    expect(sheets[0].rows.map((r) => [r["ชุดที่"], r["เลขที่"]])).toEqual([[1, "INV-b1"], [1, "INV-b2"], [2, "INV-a1"], [3, "INV-c1"]]);
  });

  it("puts the document's lines and the money received into the Excel it attaches", async () => {
    world([mkSet([ruleDoc("a1")])]);
    lineRows = [{ documentId: "a1", sortOrder: 0, name: "เครื่องชั่ง", description: "", qty: "2.00", unit: "เครื่อง", unitPriceSatang: "50000", discountSatang: "0", amountSatang: "100000", serials: "SN1" }];
    paymentRows = [
      { id: "p1", documentId: "a1", receiptId: null, billingNoteId: null, paidDate: "2026-04-01", method: "transfer", amountSatang: "107000", whtSatang: "0", feeSatang: "0", note: "", voidedAt: null },
    ];
    await sendRetentionNotices(TODAY);
    const [docs, lines, pays] = vi.mocked(excelFileBuffer).mock.calls[0][0];
    expect(docs.rows).toHaveLength(1);
    expect(docs.rows[0]["ยอดรวม"]).toBe(1000);
    expect(lines.rows[0]).toMatchObject({ "สินค้า/บริการ": "เครื่องชั่ง", "จำนวน": 2, "ราคาต่อหน่วย": 500, "จำนวนเงิน": 1000, "หมายเลขเครื่อง": "SN1" });
    expect(pays.rows[0]).toMatchObject({ "เอกสาร": "INV-a1", "วิธีรับ": "โอนเงิน", "จำนวนเงิน": 1070 });
  });

  it("passes the tax-invoice ids it read, so the email names a tax invoice with the tax label — and any other with the plain one", async () => {
    world([mkSet([ruleDoc("a1", { docNo: "INV-A1" }), ruleDoc("a2", { docNo: "INV-A2" })])]);
    // fullRow makes every document a tax invoice; this one is not.
    docRows.get("a2")!.isTaxInvoice = 0;
    await sendRetentionNotices(TODAY);
    const [, , html, text] = vi.mocked(sendSystemHtmlEmail).mock.calls[0];
    expect(text).toContain("ใบแจ้งหนี้/ใบกำกับภาษี INV-A1");
    expect(text).toContain("1 | ใบแจ้งหนี้ INV-A2 |");
    expect(html).toContain(">ใบแจ้งหนี้/ใบกำกับภาษี INV-A1</td>");
    expect(html).toContain(">ใบแจ้งหนี้ INV-A2</td>");
    // The Excel names them the same way.
    const [docs] = vi.mocked(excelFileBuffer).mock.calls[0][0];
    expect(docs.rows.map((r) => r["ประเภทเอกสาร"])).toEqual(["ใบแจ้งหนี้/ใบกำกับภาษี", "ใบแจ้งหนี้"]);
  });

  it("the email's value is the invoices only: an invoice with its receipt in one notice is counted once", async () => {
    world([mkSet([ruleDoc("inv", { docNo: "INV-1", totalSatang: 100000 }), ruleDoc("rec", { docType: "RE", docNo: "RE-1", totalSatang: 100000 })])]);
    await sendRetentionNotices(TODAY);
    const [, , , text] = vi.mocked(sendSystemHtmlEmail).mock.calls[0];
    expect(text).toContain("มูลค่าใบแจ้งหนี้รวม (ไม่นับที่ยกเลิก): 1,000.00 บาท");
  });

  it("reads in lists of at most 500 ids, and a payment that names documents in two lists is listed once", async () => {
    // 499 single documents, then a set of TWO (ids 499 and 500 of the flat list — split across two reads), then more.
    const docs: RetentionSet[] = [];
    for (let i = 0; i < 499; i++) docs.push(mkSet([ruleDoc(`s${String(i).padStart(4, "0")}`)]));
    docs.push(mkSet([ruleDoc("s0499a"), ruleDoc("s0499b")]));
    for (let i = 500; i < 1100; i++) docs.push(mkSet([ruleDoc(`s${String(i).padStart(4, "0")}`)]));
    world(docs);
    paymentRows = [
      { id: "split", documentId: "s0499a", receiptId: "s0499b", billingNoteId: null, paidDate: "2026-04-01", method: "cash", amountSatang: "100", whtSatang: "0", feeSatang: "0", note: "", voidedAt: null },
    ];
    const result = await sendRetentionNotices(TODAY);
    expect(result).toMatchObject({ status: "sent", sets: 1100, documents: 1101 });

    const calls = vi.mocked(query).mock.calls.map(([sql, params]) => [String(sql), (params ?? []) as unknown[]] as const);
    for (const [sql, params] of calls) {
      if (/FROM acc_payments/.test(sql)) expect(params.length, sql).toBeLessThanOrEqual(1500); // the same 500 ids three times
      else expect(params.length, sql).toBeLessThanOrEqual(500);
      // One "?" for every value: nothing is spliced into the SQL.
      expect((sql.match(/\?/g) ?? []).length, sql).toBe(params.length);
    }
    expect(calls.filter(([sql]) => /FROM acc_retention_notices/.test(sql)).length).toBeGreaterThanOrEqual(3);
    expect(calls.filter(([sql]) => /FROM acc_documents/.test(sql)).length).toBeGreaterThanOrEqual(3);

    const [docsSheet, , paysSheet] = vi.mocked(excelFileBuffer).mock.calls[0][0];
    expect(docsSheet.rows).toHaveLength(1101);
    expect(paysSheet.rows).toHaveLength(1);
    // Every set got a row, however many statements it took.
    expect(noticeRows()).toHaveLength(1100);
    expect(new Set(noticeRows().map((r) => r.idsHash)).size).toBe(1100);
  });

  it("reads only: SELECTs before the transaction, the one INSERT inside it", async () => {
    world([mkSet([ruleDoc("a1")])]);
    await sendRetentionNotices(TODAY);
    for (const [sql] of vi.mocked(query).mock.calls) {
      expect(String(sql).trim().toUpperCase().startsWith("SELECT"), String(sql)).toBe(true);
      expect(String(sql), String(sql)).not.toMatch(/\b(UPDATE|DELETE|REPLACE|DROP|TRUNCATE|ALTER)\b/i);
    }
  });

  it("today defaults to today in Bangkok", async () => {
    vi.useFakeTimers();
    try {
      // 2032-12-01 18:30 UTC is already 2032-12-02 in Bangkok → the horizon is 2033-01-01.
      vi.setSystemTime(new Date("2032-12-01T18:30:00.000Z"));
      world([mkSet([ruleDoc("on")], "2033-01-01")]);
      const result = await sendRetentionNotices();
      expect(result.status).toBe("sent");
      expect(result.deleteOn).toBe("2033-01-01");
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("sendRetentionNotices: when it cannot", () => {
  it("mail off: nothing written, nothing sent, status mail-off — one warning in the log", async () => {
    vi.mocked(isMailConfigured).mockReturnValue(false);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    world([mkSet([ruleDoc("a1")])]);
    const result = await sendRetentionNotices(TODAY);
    expect(result).toMatchObject({ status: "mail-off", sets: 1, documents: 1 });
    expect(sendSystemHtmlEmail).not.toHaveBeenCalled();
    expect(withTransaction).not.toHaveBeenCalled();
    expect(committed).toEqual([]);
    expect(warn).toHaveBeenCalledTimes(1);
    // The documents were not even read.
    expect(vi.mocked(query).mock.calls.some(([sql]) => /FROM acc_documents/.test(String(sql)))).toBe(false);
  });

  it("mail off but nothing to tell: none, and no warning", async () => {
    vi.mocked(isMailConfigured).mockReturnValue(false);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    world([]);
    expect((await sendRetentionNotices(TODAY)).status).toBe("none");
    expect(warn).not.toHaveBeenCalled();
  });

  it("the email fails: the error comes out, the transaction is rolled back, and NO row is kept", async () => {
    vi.mocked(sendSystemHtmlEmail).mockRejectedValue(new Error("SMTP down"));
    world([mkSet([ruleDoc("a1")])]);
    await expect(sendRetentionNotices(TODAY)).rejects.toThrow("SMTP down");
    // The INSERT was run (the email comes after it) — and thrown away with the rollback.
    expect(events).toEqual(["insert", "rollback"]);
    expect(committed).toEqual([]);
    expect(noticeRows()).toEqual([]);
  });

  it("the next night tries again after a failed email", async () => {
    world([mkSet([ruleDoc("a1")])]);
    vi.mocked(sendSystemHtmlEmail).mockRejectedValueOnce(new Error("SMTP down"));
    await expect(sendRetentionNotices(TODAY)).rejects.toThrow("SMTP down");
    const second = await sendRetentionNotices("2032-12-03");
    expect(second.status).toBe("sent");
    expect(noticeRows()).toHaveLength(1);
  });

  it("another run told the owner a moment ago (the hash is already stored): status already, no email, nothing kept", async () => {
    failInsertWith = Object.assign(new Error("Duplicate entry"), { code: "ER_DUP_ENTRY" });
    world([mkSet([ruleDoc("a1")])]);
    const result = await sendRetentionNotices(TODAY);
    expect(result).toMatchObject({ status: "already", sets: 1, documents: 1 });
    expect(sendSystemHtmlEmail).not.toHaveBeenCalled();
    expect(events).toEqual(["rollback"]);
    expect(committed).toEqual([]);
  });

  it("any other write error is not hidden", async () => {
    failInsertWith = Object.assign(new Error("table is gone"), { code: "ER_NO_SUCH_TABLE" });
    world([mkSet([ruleDoc("a1")])]);
    await expect(sendRetentionNotices(TODAY)).rejects.toThrow("table is gone");
    expect(sendSystemHtmlEmail).not.toHaveBeenCalled();
    expect(committed).toEqual([]);
  });

  it("a failed read stops before anything is written or sent", async () => {
    world([mkSet([ruleDoc("a1")])]);
    vi.mocked(query).mockRejectedValue(new Error("db down"));
    await expect(sendRetentionNotices(TODAY)).rejects.toThrow("db down");
    expect(withTransaction).not.toHaveBeenCalled();
    expect(sendSystemHtmlEmail).not.toHaveBeenCalled();
  });
});

// ── The email ────────────────────────────────────────────────────────────────

describe("retentionNoticeEmail", () => {
  const manySets = (docCount: number, voidEvery = 0): RetentionSet[] => {
    const out: RetentionSet[] = [];
    for (let i = 1; i <= docCount; i++) {
      out.push(mkSet([ruleDoc(`d${String(i).padStart(3, "0")}`, { buyerName: `ลูกค้า ${i}`, totalSatang: 100000, status: voidEvery && i % voidEvery === 0 ? "void" : "issued" })]));
    }
    return out;
  };

  it("the subject says how many documents and the day", () => {
    const { subject } = retentionNoticeEmail({ sets: manySets(3), deleteOn: "2033-01-01" });
    expect(subject).toBe("[แจ้งล่วงหน้า] เอกสารบัญชีครบ 6 ปี 3 ใบ จะถูกลบวันที่ 1 ม.ค. 2033");
  });

  it("the facts: the day, how many sets, how many documents, and the value of the invoices not void", () => {
    const { html, text } = retentionNoticeEmail({
      sets: [
        mkSet([ruleDoc("a1", { totalSatang: 107000 }), ruleDoc("a2", { docType: "RE", totalSatang: 107000 }), ruleDoc("a3", { status: "void", totalSatang: 999900 })]),
        mkSet([ruleDoc("b1", { totalSatang: 50050 })]),
      ],
      deleteOn: "2033-01-01",
    });
    for (const body of [html, text]) {
      expect(body).toContain("เอกสารบัญชีที่จะถูกลบอัตโนมัติ");
      expect(body).toContain("วันที่จะลบ");
      expect(body).toContain("1 ม.ค. 2033");
      expect(body).toContain("จำนวนชุด");
      expect(body).toContain("จำนวนเอกสาร");
      expect(body).toContain("มูลค่าใบแจ้งหนี้รวม (ไม่นับที่ยกเลิก)");
    }
    expect(text).toContain("จำนวนชุด: 2");
    expect(text).toContain("จำนวนเอกสาร: 4");
    // Two invoices, 1,070.00 + 500.50 — the receipt is the same money as its invoice, and the voided invoice's 9,999.00 is not money.
    expect(text).toContain("มูลค่าใบแจ้งหนี้รวม (ไม่นับที่ยกเลิก): 1,570.50 บาท");
    // The old fact (every document added together) is gone; only the table's per-document column keeps the word.
    expect(text).not.toContain("ยอดรวม:");
    expect(text).toContain("ชุดที่ | เอกสาร | วันที่ | ลูกค้า | ยอดรวม");
  });

  it("the value counts an invoice once, not again in its receipt: a 1,000 baht invoice with its 1,000 baht receipt is 1,000.00", () => {
    const { text } = retentionNoticeEmail({
      sets: [mkSet([ruleDoc("inv", { docType: "INV", totalSatang: 100000 }), ruleDoc("rec", { docType: "RE", docNo: "RE-rec", totalSatang: 100000 })])],
      deleteOn: "2033-01-01",
    });
    expect(text).toContain("มูลค่าใบแจ้งหนี้รวม (ไม่นับที่ยกเลิก): 1,000.00 บาท");
    expect(text).not.toContain("2,000.00 บาท");
    // The receipt's own row still shows its own total: one row is one document.
    expect(text).toContain("1 | ใบเสร็จรับเงิน RE-rec | 5 มี.ค. 2026 | ลูกค้า rec | 1,000.00");
  });

  it("a voided invoice is not counted", () => {
    const { text } = retentionNoticeEmail({
      sets: [
        mkSet([ruleDoc("ok", { totalSatang: 100000 }), ruleDoc("gone", { status: "void", totalSatang: 500000 })]),
        mkSet([ruleDoc("gone2", { status: "void", totalSatang: 70000 })]),
      ],
      deleteOn: "2033-01-01",
    });
    expect(text).toContain("มูลค่าใบแจ้งหนี้รวม (ไม่นับที่ยกเลิก): 1,000.00 บาท");
  });

  it("only invoices count: a customer PO, a billing note, a credit note, a debit note and a receipt add nothing — a notice without an invoice is 0.00", () => {
    const { text } = retentionNoticeEmail({
      sets: [
        mkSet([
          ruleDoc("so", { docType: "SO", customerPoNo: "PO-1", totalSatang: 100000 }),
          ruleDoc("bn", { docType: "BN", totalSatang: 100000 }),
          ruleDoc("cn", { docType: "CN", totalSatang: 10000 }),
          ruleDoc("dn", { docType: "DN", totalSatang: 20000 }),
          ruleDoc("re", { docType: "RE", totalSatang: 100000 }),
        ]),
      ],
      deleteOn: "2033-01-01",
    });
    expect(text).toContain("มูลค่าใบแจ้งหนี้รวม (ไม่นับที่ยกเลิก): 0.00 บาท");
  });

  it("a draft invoice counts like any invoice that is not void", () => {
    const { text } = retentionNoticeEmail({
      sets: [mkSet([ruleDoc("dr", { docNo: null, status: "draft", totalSatang: 25000 })])],
      deleteOn: "2033-01-01",
    });
    expect(text).toContain("มูลค่าใบแจ้งหนี้รวม (ไม่นับที่ยกเลิก): 250.00 บาท");
  });

  it("a tax invoice is named with the tax label when its id is in taxInvoiceIds; with the plain label when the set is not given", () => {
    const sets = [mkSet([ruleDoc("t1", { docNo: "INV-T1" }), ruleDoc("p1", { docNo: "INV-P1" })])];
    const withIds = retentionNoticeEmail({ sets, deleteOn: "2033-01-01", taxInvoiceIds: new Set(["t1"]) });
    expect(withIds.text).toContain("1 | ใบแจ้งหนี้/ใบกำกับภาษี INV-T1 |");
    // An id that is not in the set stays plain.
    expect(withIds.text).toContain("1 | ใบแจ้งหนี้ INV-P1 |");
    expect(withIds.html).toContain(">ใบแจ้งหนี้/ใบกำกับภาษี INV-T1</td>");
    expect(withIds.html).toContain(">ใบแจ้งหนี้ INV-P1</td>");

    const without = retentionNoticeEmail({ sets, deleteOn: "2033-01-01" });
    expect(without.text).toContain("1 | ใบแจ้งหนี้ INV-T1 |");
    expect(without.text).not.toContain("ใบกำกับภาษี");
    const empty = retentionNoticeEmail({ sets, deleteOn: "2033-01-01", taxInvoiceIds: new Set() });
    expect(empty.text).not.toContain("ใบกำกับภาษี");
  });

  it("a tax receipt is named with its tax label too, and a customer PO is still named by the customer's own number", () => {
    const { text } = retentionNoticeEmail({
      sets: [mkSet([ruleDoc("r1", { docType: "RE", docNo: "RE-R1" }), ruleDoc("so", { docType: "SO", customerPoNo: "PO-5" })])],
      deleteOn: "2033-01-01",
      taxInvoiceIds: new Set(["r1", "so"]),
    });
    expect(text).toContain("ใบเสร็จรับเงิน/ใบกำกับภาษี RE-R1");
    expect(text).toContain("PO ลูกค้า PO-5");
  });

  it("explains: past 6 years counted from the end of their year, deleted on or after the day, linked documents together", () => {
    const { text } = retentionNoticeEmail({ sets: manySets(1), deleteOn: "2033-01-01" });
    expect(text).toContain("6 ปี");
    expect(text).toContain("สิ้นปี");
    expect(text).toContain("เป็นชุด");
  });

  it("the table lists the set, the document (type and number), the date, the customer and the total", () => {
    const { html, text } = retentionNoticeEmail({
      sets: [mkSet([ruleDoc("a1", { docNo: "INV2026030001", buyerName: "บริษัท <เอ> จำกัด", issueDate: "2026-03-05", totalSatang: 107000 })])],
      deleteOn: "2033-01-01",
    });
    expect(text).toContain("ชุดที่ | เอกสาร | วันที่ | ลูกค้า | ยอดรวม");
    expect(text).toContain("1 | ใบแจ้งหนี้ INV2026030001 | 5 มี.ค. 2026 | บริษัท <เอ> จำกัด | 1,070.00");
    // Escaped in the HTML: a customer's name is typed by people.
    expect(html).toContain("บริษัท &lt;เอ&gt; จำกัด");
    expect(html).not.toContain("<เอ>");
  });

  it("a customer PO is named by the customer's own number, a draft has no number yet", () => {
    const { text } = retentionNoticeEmail({
      sets: [
        mkSet([ruleDoc("so", { docType: "SO", docNo: "SO2026030001", customerPoNo: "PO-77" }), ruleDoc("dr", { docNo: null, status: "draft", issueDate: "2026-04-01" })]),
      ],
      deleteOn: "2033-01-01",
    });
    expect(text).toContain("PO ลูกค้า PO-77");
    expect(text).toContain("ใบแจ้งหนี้ (ร่าง)");
  });

  it("at most 100 rows, then 'และอีก N ใบ — ดูทั้งหมดในไฟล์ Excel ที่แนบมา'", () => {
    const { html, text } = retentionNoticeEmail({ sets: manySets(105), deleteOn: "2033-01-01" });
    expect(html).toContain(">ลูกค้า 100</td>");
    expect(html).not.toContain(">ลูกค้า 101</td>");
    expect(text).toContain("ลูกค้า 100");
    expect(text).not.toContain("ลูกค้า 101");
    expect(html).toContain("และอีก 5 ใบ — ดูทั้งหมดในไฟล์ Excel ที่แนบมา");
    expect(text).toContain("และอีก 5 ใบ — ดูทั้งหมดในไฟล์ Excel ที่แนบมา");
    // The facts still count all of them.
    expect(text).toContain("จำนวนเอกสาร: 105");
  });

  it("exactly 100 documents: all listed, no 'และอีก' line", () => {
    const { html, text } = retentionNoticeEmail({ sets: manySets(100), deleteOn: "2033-01-01" });
    expect(html).toContain(">ลูกค้า 100</td>");
    expect(html).not.toContain("และอีก");
    expect(text).not.toContain("และอีก");
  });

  it("the rows are numbered by set, and a set's documents share its number", () => {
    const { text } = retentionNoticeEmail({
      sets: [mkSet([ruleDoc("a1", { docNo: "INV-A1" }), ruleDoc("a2", { docNo: "INV-A2" })]), mkSet([ruleDoc("b1", { docNo: "INV-B1" })])],
      deleteOn: "2033-01-01",
    });
    expect(text).toContain("1 | ใบแจ้งหนี้ INV-A1");
    expect(text).toContain("1 | ใบแจ้งหนี้ INV-A2");
    expect(text).toContain("2 | ใบแจ้งหนี้ INV-B1");
  });

  it("says the attached Excel is a full copy (documents, lines, payments) to keep as a record", () => {
    const { html, text } = retentionNoticeEmail({ sets: manySets(1), deleteOn: "2033-01-01" });
    for (const body of [html, text]) {
      expect(body).toContain("ไฟล์ Excel ที่แนบมา");
      expect(body).toContain("รายการสินค้า");
      expect(body).toContain("รับชำระ");
      expect(body).toContain("เก็บไว้");
    }
  });

  it("has NO 'if it was not you' warning — nobody asked for this email", () => {
    const { html, text } = retentionNoticeEmail({ sets: manySets(2), deleteOn: "2033-01-01" });
    // The warning is drawn in an amber box (#fff7ed); this email draws none.
    expect(html).not.toContain("#fff7ed");
    for (const body of [html, text]) {
      expect(body).not.toContain("ไม่ใช่คุณ");
      expect(body).not.toContain("ไม่ได้เป็นผู้ดำเนินการ");
      expect(body).not.toContain("ความปลอดภัย");
    }
  });
});

// ── The pause switch (Q7.4a) ─────────────────────────────────────────────────

describe("sendRetentionNotices: the pause switch", () => {
  it("paused: the first thing it does is read the switch, and it answers 'paused' having read, written and sent NOTHING", async () => {
    vi.mocked(getRetentionPause).mockResolvedValue({ paused: true, at: "2032-11-20T03:00:00.000Z", by: "admin" });
    world([mkSet([ruleDoc("a1")])]); // a due set the owner has not been told about
    const result = await sendRetentionNotices(TODAY);
    expect(result).toEqual({ status: "paused", sets: 0, documents: 0, deleteOn: null });
    expect(getRetentionPause).toHaveBeenCalledTimes(1);
    expect(loadRetentionSets).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();
    expect(isMailConfigured).not.toHaveBeenCalled();
    expect(excelFileBuffer).not.toHaveBeenCalled();
    expect(withTransaction).not.toHaveBeenCalled();
    expect(sendSystemHtmlEmail).not.toHaveBeenCalled();
    expect(committed).toEqual([]);
  });

  it("a damaged setting is paused too: the pause read says so, and nothing is sent", async () => {
    vi.mocked(getRetentionPause).mockResolvedValue({ paused: true, at: null, by: null });
    world([mkSet([ruleDoc("a1")])]);
    expect((await sendRetentionNotices(TODAY)).status).toBe("paused");
    expect(sendSystemHtmlEmail).not.toHaveBeenCalled();
  });

  it("not paused: it works as before (the switch is read once, first)", async () => {
    world([mkSet([ruleDoc("a1")])]);
    const result = await sendRetentionNotices(TODAY);
    expect(result).toMatchObject({ status: "sent", sets: 1, documents: 1 });
    expect(getRetentionPause).toHaveBeenCalledTimes(1);
    expect(vi.mocked(getRetentionPause).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(loadRetentionSets).mock.invocationCallOrder[0]);
  });

  it("a switch that cannot be read throws out of the notice: nothing is sent", async () => {
    vi.mocked(getRetentionPause).mockRejectedValue(new Error("db down"));
    world([mkSet([ruleDoc("a1")])]);
    await expect(sendRetentionNotices(TODAY)).rejects.toThrow("db down");
    expect(loadRetentionSets).not.toHaveBeenCalled();
    expect(sendSystemHtmlEmail).not.toHaveBeenCalled();
    expect(committed).toEqual([]);
  });
});
