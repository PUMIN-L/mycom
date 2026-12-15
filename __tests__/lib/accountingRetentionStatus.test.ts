// @vitest-environment node
/**
 * What the settings card will show about the 6-year delete (lib/accounting/retentionStatus.ts, Q7.4a): whether it is paused,
 * how many sets of accounting documents there are, the date of the next one, "the next round" (what the next notice or
 * delete is about), how many of that round the owner was already told about, the earliest day any of them could go, and
 * the Excel list of the round. Both functions only READ: nothing is written and nothing is sent.
 *
 * `loadRetentionSets`, the pause and `query` (the notices) are the fake world; the rules (7.1), the hash and the sheets
 * are the real ones; `readDetails` is watched so the ids handed to it can be asserted.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("@/app/lib/db", () => ({ query: vi.fn(), withTransaction: vi.fn() }));
import { query } from "@/app/lib/db";
vi.mock("@/app/lib/mailer", () => ({ isMailConfigured: vi.fn(() => true), sendSystemHtmlEmail: vi.fn(async () => {}) }));
import { sendSystemHtmlEmail } from "@/app/lib/mailer";
vi.mock("@/app/lib/xlsxServer", () => ({ excelFileBuffer: vi.fn(async () => Buffer.from("xlsx-bytes")) }));
vi.mock("@/app/lib/accounting/retention", () => ({ loadRetentionSets: vi.fn() }));
import { loadRetentionSets } from "@/app/lib/accounting/retention";
vi.mock("@/app/lib/accounting/retentionSettings", () => ({ getRetentionPause: vi.fn() }));
import { getRetentionPause } from "@/app/lib/accounting/retentionSettings";
vi.mock("@/app/lib/accounting/retentionNotice", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/app/lib/accounting/retentionNotice")>();
  return { ...actual, readDetails: vi.fn() };
});
import { readDetails, retentionIdsHash } from "@/app/lib/accounting/retentionNotice";

import { formatDisplayDate } from "@/app/lib/dateFormat";
import type { RetentionDoc, RetentionSet } from "@/app/lib/accounting/retentionRules";
import { retentionFileName } from "@/app/lib/accounting/retentionSheets";
import { retentionExport, retentionStatus } from "@/app/lib/accounting/retentionStatus";

// ── The fake world ───────────────────────────────────────────────────────────

const TODAY = "2032-12-02"; // + 30 days = 2033-01-01
const HORIZON = "2033-01-01";

const ruleDoc = (id: string): RetentionDoc => ({
  id, docType: "INV", docNo: `INV-${id}`, status: "issued", issueDate: "2026-03-05", customerPoNo: "", buyerName: `ลูกค้า ${id}`,
  totalSatang: 100000, relatedDocId: null, salesOrderId: null, salesRecordId: null,
});
/** A set of these documents, due on `dueDate` (null: an unreadable date, never due). */
const mkSet = (ids: string[], dueDate: string | null): RetentionSet => {
  const documentIds = [...ids].sort();
  return { key: documentIds[0], documentIds, documents: documentIds.map(ruleDoc), newestDate: dueDate === null ? null : "2026-03-05", dueDate };
};

interface NoticeRow {
  id: string;
  idsHash: string;
  documentIds: string;
  deleteOn: string;
  noticedAt: string;
  deletedAt: string | null;
}
let notices: NoticeRow[];
let statements: string[];

/** The owner was told about this exact set. */
function tell(set: RetentionSet, deleteOn: string, over: Partial<NoticeRow> = {}) {
  notices.push({
    id: `n-${set.key}`, idsHash: retentionIdsHash(set.documentIds), documentIds: JSON.stringify(set.documentIds), deleteOn,
    noticedAt: "2032-11-20T03:00:00.000Z", deletedAt: null, ...over,
  });
}
const world = (sets: RetentionSet[]) => vi.mocked(loadRetentionSets).mockResolvedValue(sets);

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(query).mockReset();
  vi.mocked(loadRetentionSets).mockReset();
  vi.mocked(getRetentionPause).mockReset();
  vi.mocked(readDetails).mockReset();
  notices = [];
  statements = [];
  vi.mocked(getRetentionPause).mockResolvedValue({ paused: false, at: null, by: null });
  vi.mocked(loadRetentionSets).mockResolvedValue([]);
  vi.mocked(readDetails).mockResolvedValue({ documents: [], lines: [], payments: [] });
  vi.mocked(query).mockImplementation((async (sql: string, params: unknown[] = []) => {
    const text = String(sql).replace(/\s+/g, " ").trim();
    statements.push(text);
    if (/^SELECT .* FROM acc_retention_notices WHERE idsHash IN \(.*\) AND deletedAt IS NULL$/.test(text)) {
      return [notices.filter((n) => params.includes(n.idsHash) && n.deletedAt === null).map((n) => ({ ...n })), []];
    }
    throw new Error(`unexpected statement: ${text}`);
  }) as never);
});

afterEach(() => {
  vi.useRealTimers();
});

const NOTHING = {
  paused: false, pausedAt: null, pausedBy: null, today: TODAY, totalSets: 0, totalDocs: 0, nextDueDate: null, roundSets: 0, roundDocs: 0,
  notifiedSets: 0, earliestDeleteOn: null, neverDueSets: 0,
};

// ── retentionStatus ──────────────────────────────────────────────────────────

describe("retentionStatus: nothing to report", () => {
  it("no sets at all: zeros and nulls, and the notices are not even read", async () => {
    expect(await retentionStatus(TODAY)).toEqual(NOTHING);
    expect(statements).toEqual([]);
  });

  it("the pause comes through with who and when", async () => {
    vi.mocked(getRetentionPause).mockResolvedValue({ paused: true, at: "2032-11-20T03:00:00.000Z", by: "admin" });
    expect(await retentionStatus(TODAY)).toEqual({ ...NOTHING, paused: true, pausedAt: "2032-11-20T03:00:00.000Z", pausedBy: "admin" });
  });

  it("a damaged setting (paused, nobody named) shows as paused with no who or when", async () => {
    vi.mocked(getRetentionPause).mockResolvedValue({ paused: true, at: null, by: null });
    expect(await retentionStatus(TODAY)).toMatchObject({ paused: true, pausedAt: null, pausedBy: null });
  });

  it("only sets that are never due (an unreadable date): counted, never in a round", async () => {
    world([mkSet(["a1"], null), mkSet(["b1", "b2"], null)]);
    expect(await retentionStatus(TODAY)).toEqual({ ...NOTHING, totalSets: 2, totalDocs: 3, neverDueSets: 2 });
    expect(statements).toEqual([]);
  });
});

describe("retentionStatus: the next round", () => {
  it("only far-future sets: the round is the sets of the NEXT due date, and nothing else", async () => {
    world([mkSet(["a1"], "2035-01-01"), mkSet(["b1", "b2"], "2035-01-01"), mkSet(["c1"], "2036-01-01")]);
    expect(await retentionStatus(TODAY)).toEqual({
      ...NOTHING, totalSets: 3, totalDocs: 4, nextDueDate: "2035-01-01", roundSets: 2, roundDocs: 3, notifiedSets: 0,
      // Not told yet, so it still has to be told: never before today + 30, and not before the set's own day.
      earliestDeleteOn: "2035-01-01",
    });
  });

  it("sets within 30 days plus a later one: the round is only the ones within 30 days (today + 30 itself is in, +31 is not)", async () => {
    world([mkSet(["a1"], "2032-12-20"), mkSet(["b1"], HORIZON), mkSet(["c1"], "2033-01-02"), mkSet(["d1"], "2036-01-01")]);
    expect(await retentionStatus(TODAY)).toEqual({
      ...NOTHING, totalSets: 4, totalDocs: 4, nextDueDate: "2032-12-20", roundSets: 2, roundDocs: 2, notifiedSets: 0,
      // Both are due before today + 30, so neither can go before then.
      earliestDeleteOn: HORIZON,
    });
  });

  it("an overdue set is in the round, and still cannot go sooner than 30 days from today when it was not told", async () => {
    world([mkSet(["a1"], "2030-01-01"), mkSet(["b1"], "2040-01-01")]);
    expect(await retentionStatus(TODAY)).toEqual({
      ...NOTHING, totalSets: 2, totalDocs: 2, nextDueDate: "2030-01-01", roundSets: 1, roundDocs: 1, notifiedSets: 0, earliestDeleteOn: HORIZON,
    });
  });

  it("the next due date is the earliest one whatever order the sets come in, and a never-due set is ignored for it", async () => {
    world([mkSet(["z1"], null), mkSet(["c1"], "2036-01-01"), mkSet(["a1"], "2034-06-01"), mkSet(["b1"], "2034-06-01")]);
    const status = await retentionStatus(TODAY);
    expect(status).toMatchObject({ nextDueDate: "2034-06-01", roundSets: 2, roundDocs: 2, neverDueSets: 1, totalSets: 4, totalDocs: 4 });
  });

  it("a set that is due only exactly one day past the next due date's day is not in a far-future round", async () => {
    world([mkSet(["a1"], "2035-01-01"), mkSet(["b1"], "2035-01-02")]);
    expect(await retentionStatus(TODAY)).toMatchObject({ roundSets: 1, nextDueDate: "2035-01-01" });
  });
});

describe("retentionStatus: told or not yet told", () => {
  it("a set the owner was told about uses its notice's day; a set not yet told uses max(its day, today + 30)", async () => {
    const told = mkSet(["a1"], "2032-12-20");
    const fresh = mkSet(["b1"], "2032-12-28");
    world([told, fresh]);
    tell(told, "2032-12-15");
    const status = await retentionStatus(TODAY);
    expect(status).toMatchObject({ roundSets: 2, notifiedSets: 1, earliestDeleteOn: "2032-12-15" });
  });

  it("when every set of the round is told, the earliest notice day is the earliest day; a not-yet-told one later does not lower it", async () => {
    const a = mkSet(["a1"], "2032-12-20");
    const b = mkSet(["b1"], "2032-12-21");
    world([a, b]);
    tell(a, "2033-01-05");
    tell(b, "2033-01-03");
    expect(await retentionStatus(TODAY)).toMatchObject({ notifiedSets: 2, earliestDeleteOn: "2033-01-03" });
  });

  it("a not-yet-told set can be the earliest: today + 30 is before a told set's later day", async () => {
    const told = mkSet(["a1"], "2032-12-20");
    const fresh = mkSet(["b1"], "2032-12-28");
    world([told, fresh]);
    tell(told, "2033-02-01"); // pushed back by a resume, say
    expect(await retentionStatus(TODAY)).toMatchObject({ notifiedSets: 1, earliestDeleteOn: HORIZON });
  });

  it("reads only the notices of the round, in one query for the hashes of its sets, unused ones only", async () => {
    const a = mkSet(["a1"], "2032-12-20");
    const far = mkSet(["f1"], "2040-01-01");
    world([a, far]);
    tell(a, HORIZON);
    await retentionStatus(TODAY);
    expect(statements).toHaveLength(1);
    expect(statements[0]).toContain("AND deletedAt IS NULL");
    expect(vi.mocked(query).mock.calls[0][1]).toEqual([retentionIdsHash(a.documentIds)]);
  });

  it("a notice for different ids does not count: the same hash with another list of ids stored, or a hash of another list", async () => {
    const a = mkSet(["a1", "a2"], "2032-12-20");
    // b grew since it was told: a notice exists for [b1] alone, but the set is now [b1, b2] (another hash)
    const grown = mkSet(["b1", "b2"], "2032-12-21");
    world([a, grown]);
    tell(a, "2032-12-10", { documentIds: JSON.stringify(["a1"]) }); // the hash is a's, the stored ids are not
    tell(mkSet(["b1"], "2032-12-21"), "2032-12-11");
    expect(await retentionStatus(TODAY)).toMatchObject({ roundSets: 2, notifiedSets: 0, earliestDeleteOn: HORIZON });
  });

  it("a notice that was already used (deletedAt set) does not count", async () => {
    const a = mkSet(["a1"], "2032-12-20");
    world([a]);
    tell(a, "2032-12-10", { deletedAt: "2032-12-12T00:00:00.000Z" });
    expect(await retentionStatus(TODAY)).toMatchObject({ roundSets: 1, notifiedSets: 0, earliestDeleteOn: HORIZON });
  });

  it("a notice whose day is not a real date does not count either (the delete would never let it go): it still has to be told", async () => {
    const a = mkSet(["a1"], "2032-12-20");
    world([a]);
    tell(a, "");
    expect(await retentionStatus(TODAY)).toMatchObject({ notifiedSets: 0, earliestDeleteOn: HORIZON });
    notices = [];
    tell(a, "soon");
    expect(await retentionStatus(TODAY)).toMatchObject({ notifiedSets: 0, earliestDeleteOn: HORIZON });
  });

  it("a set outside the round that was told does not count in the round's numbers", async () => {
    const near = mkSet(["a1"], "2032-12-20");
    const far = mkSet(["f1"], "2040-01-01");
    world([near, far]);
    tell(far, "2040-01-01");
    expect(await retentionStatus(TODAY)).toMatchObject({ roundSets: 1, notifiedSets: 0, earliestDeleteOn: HORIZON });
  });
});

describe("retentionStatus: it only reads", () => {
  it("every statement is a SELECT, and nothing is emailed", async () => {
    const a = mkSet(["a1"], "2032-12-20");
    world([a, mkSet(["b1"], "2040-01-01")]);
    tell(a, HORIZON);
    await retentionStatus(TODAY);
    expect(statements.length).toBeGreaterThan(0);
    expect(statements.every((s) => s.startsWith("SELECT"))).toBe(true);
    expect(sendSystemHtmlEmail).not.toHaveBeenCalled();
  });

  it("today defaults to today in Bangkok", async () => {
    vi.useFakeTimers();
    // 2032-12-01 17:30 UTC is 2032-12-02 00:30 in Bangkok.
    vi.setSystemTime(new Date("2032-12-01T17:30:00.000Z"));
    world([mkSet(["a1"], HORIZON), mkSet(["b1"], "2033-01-02")]);
    const status = await retentionStatus();
    expect(status).toMatchObject({ today: TODAY, roundSets: 1 });
  });

  it("an error reading the sets or the notices comes out", async () => {
    vi.mocked(loadRetentionSets).mockRejectedValue(new Error("db down"));
    await expect(retentionStatus(TODAY)).rejects.toThrow("db down");
    world([mkSet(["a1"], "2032-12-20")]);
    vi.mocked(query).mockRejectedValue(new Error("db down too"));
    await expect(retentionStatus(TODAY)).rejects.toThrow("db down too");
  });
});

// ── retentionExport ──────────────────────────────────────────────────────────

describe("retentionExport", () => {
  it("is null when the round is empty: no sets, or only never-due sets — and no details are read", async () => {
    expect(await retentionExport(TODAY)).toBeNull();
    world([mkSet(["a1"], null)]);
    expect(await retentionExport(TODAY)).toBeNull();
    expect(readDetails).not.toHaveBeenCalled();
  });

  it("the file of the round: its three sheets and its name, from the earliest delete day", async () => {
    const a = mkSet(["a1", "a2"], "2032-12-20");
    const b = mkSet(["b1"], "2032-12-28");
    const far = mkSet(["f1"], "2040-01-01");
    world([far, b, a]); // any order in, the rules' order out
    tell(a, "2032-12-15");
    const file = await retentionExport(TODAY);
    expect(file).not.toBeNull();
    expect(file!.filename).toBe(retentionFileName("2032-12-15"));
    expect(file!.filename).toBe("เอกสารบัญชีครบ6ปี-ลบวันที่-2032-12-15.xlsx");
    expect(file!.sets).toBe(2);
    expect(file!.documents).toBe(3);
    expect(file!.sheets.map((s) => s.name)).toEqual(["เอกสาร", "รายการสินค้า", "รับชำระ"]);
    expect(file!.sheets[0].rows).toHaveLength(3);
    expect(file!.sheets[0].title?.join(" ")).toContain(formatDisplayDate("2032-12-15"));
    expect(file!.sheets[0].rows.every((r) => r["วันที่จะลบ"] === formatDisplayDate("2032-12-15"))).toBe(true);
  });

  it("reads the details of exactly the round's documents — not the far-future sets'", async () => {
    const a = mkSet(["a1", "a2"], "2032-12-20");
    const b = mkSet(["b1"], "2032-12-28");
    const far = mkSet(["f1"], "2040-01-01");
    world([far, b, a]);
    await retentionExport(TODAY);
    expect(readDetails).toHaveBeenCalledTimes(1);
    expect(vi.mocked(readDetails).mock.calls[0][0]).toEqual(["a1", "a2", "b1"]);
  });

  it("with only far-future sets the file is the next due date's sets, named for that day", async () => {
    world([mkSet(["a1"], "2035-01-01"), mkSet(["c1"], "2036-01-01")]);
    const file = await retentionExport(TODAY);
    expect(file).toMatchObject({ filename: retentionFileName("2035-01-01"), sets: 1, documents: 1 });
    expect(vi.mocked(readDetails).mock.calls[0][0]).toEqual(["a1"]);
  });

  it("hands what readDetails found to the sheets (a payment of the round is listed)", async () => {
    const a = mkSet(["a1"], "2032-12-20");
    world([a]);
    vi.mocked(readDetails).mockResolvedValue({
      documents: [],
      lines: [],
      payments: [{ id: "p1", documentId: "a1", receiptId: null, billingNoteId: null, paidDate: "2026-04-01", method: "transfer", amountSatang: 100000, whtSatang: 0, feeSatang: 0, note: "", voidedAt: null }],
    });
    const file = await retentionExport(TODAY);
    expect(file!.sheets[2].rows).toHaveLength(1);
  });

  it("only reads: every statement is a SELECT, nothing is emailed", async () => {
    const a = mkSet(["a1"], "2032-12-20");
    world([a]);
    tell(a, HORIZON);
    await retentionExport(TODAY);
    expect(statements.every((s) => s.startsWith("SELECT"))).toBe(true);
    expect(sendSystemHtmlEmail).not.toHaveBeenCalled();
  });

  it("today defaults to today in Bangkok", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2032-12-01T17:30:00.000Z"));
    world([mkSet(["a1"], "2032-12-20")]);
    const file = await retentionExport();
    expect(file?.filename).toBe(retentionFileName(HORIZON));
  });
});
