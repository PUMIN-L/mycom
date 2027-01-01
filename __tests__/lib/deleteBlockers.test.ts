// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest";
import fs from "fs";
import path from "path";

vi.mock("@/app/lib/db", () => ({ query: vi.fn() }));
import { query } from "@/app/lib/db";
import { customerLinkCounts, companyLinkCounts, salespersonLinkCounts } from "@/app/lib/deleteBlockers";

const ROOT = path.resolve(__dirname, "../..");
const sqlOf = (n = 0) => String(vi.mocked(query).mock.calls[n][0]).replace(/\s+/g, " ");
const paramsOf = (n = 0) => vi.mocked(query).mock.calls[n][1];
/** "table.column" for every `FROM t WHERE c = ?` in a piece of SQL or source. */
function lookups(text: string): string[] {
  return [...text.matchAll(/FROM\s+(\w+)\s+WHERE\s+(\w+)\s*=\s*\?/gi)].map((m) => `${m[1]}.${m[2]}`).sort();
}

/** The accounting documents' answer when there are none of any type. */
const NO_DOCS = { invoices: 0, salesOrders: 0, billingNotes: 0, receipts: 0, creditNotes: 0, debitNotes: 0, otherAccountingDocs: 0 };

/**
 * The links read answers `row` (null = no row at all); the accounting documents' GROUP BY answers `docs`, one entry
 * per type with its count. Routed by the SQL, so the order the two are asked in does not matter.
 */
function answer(row: Record<string, unknown> | null, docs: { docType: unknown; n: unknown }[] = []) {
  vi.mocked(query).mockImplementation((async (sql: string) =>
    /FROM acc_documents/.test(sql) ? [docs] : [row === null ? [] : [row]]) as never);
}
/** The one query of the accounting documents among the calls made. */
const accountingCall = () => vi.mocked(query).mock.calls.find(([sql]) => /FROM acc_documents/.test(String(sql)))!;

beforeEach(() => {
  vi.mocked(query).mockReset();
});

describe("customerLinkCounts", () => {
  it("counts the machines, sales, follow-up calls, job sheets and job-sheet contact lines of one customer — and their accounting documents — in two queries", async () => {
    answer({ equipments: 2, salesRecords: "1", callSchedules: 0, serviceJobs: "3", serviceJobContacts: "2" });
    expect(await customerLinkCounts("cust-1")).toEqual({
      equipments: 2,
      salesRecords: 1,
      callSchedules: 0,
      callsCompleted: 0,
      callsCancelled: 0,
      serviceJobs: 3,
      serviceJobContacts: 2,
      ...NO_DOCS,
    });
    expect(query).toHaveBeenCalledTimes(2);
    expect(lookups(sqlOf(0))).toEqual([
      "customer_equipments.customerId",
      "sales_records.customerId",
      "service_job_contacts.customerId",
      "service_jobs.customerId",
      "service_schedules.customerId",
    ]);
    expect(sqlOf(0)).toContain("(SELECT COUNT(*) FROM service_job_contacts WHERE customerId = ?) AS serviceJobContacts");
    expect(paramsOf(0)).toEqual(["cust-1", "cust-1", "cust-1", "cust-1", "cust-1"]);
    expect(sqlOf(1)).toBe("SELECT docType, COUNT(*) AS n FROM acc_documents WHERE customerId = ? GROUP BY docType");
    expect(paramsOf(1)).toEqual(["cust-1"]);
  });

  // The dialog says which calls are done or cancelled: /crm/alerts lists only the pending ones, but all of them hold.
  it("says how many of the calls are done and how many cancelled, in the same first query", async () => {
    answer({ callSchedules: 5, callsCompleted: "2", callsCancelled: "1" });
    expect(await customerLinkCounts("cust-1")).toMatchObject({ callSchedules: 5, callsCompleted: 2, callsCancelled: 1 });
    expect(query).toHaveBeenCalledTimes(2);
    expect(sqlOf(0)).toContain("COUNT(*) AS callSchedules");
    expect(sqlOf(0)).toContain("SUM(status = 'completed') AS callsCompleted");
    expect(sqlOf(0)).toContain("SUM(status = 'cancelled') AS callsCancelled");
    // Every status still counts towards the total: the read of the calls is not narrowed.
    expect(sqlOf(0)).toContain("FROM service_schedules WHERE customerId = ?) AS calls");
    expect(sqlOf(0)).not.toContain("cust-1");
  });

  it("no calls at all: SUM answers NULL, which is none", async () => {
    answer({ callSchedules: 0, callsCompleted: null, callsCancelled: null });
    expect(await customerLinkCounts("x")).toMatchObject({ callSchedules: 0, callsCompleted: 0, callsCancelled: 0 });
  });

  it("reads nothing, NULL or nonsense as none", async () => {
    answer(null);
    expect(await customerLinkCounts("x")).toEqual({
      equipments: 0,
      salesRecords: 0,
      callSchedules: 0,
      callsCompleted: 0,
      callsCancelled: 0,
      serviceJobs: 0,
      serviceJobContacts: 0,
      ...NO_DOCS,
    });
    answer({ equipments: null, salesRecords: "abc", callSchedules: -2, serviceJobs: 1.9, serviceJobContacts: "x" });
    expect(await customerLinkCounts("x")).toEqual({
      equipments: 0,
      salesRecords: 0,
      callSchedules: 0,
      callsCompleted: 0,
      callsCancelled: 0,
      serviceJobs: 1,
      serviceJobContacts: 0,
      ...NO_DOCS,
    });
  });

  it("asks both at once, not one after the other", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    vi.mocked(query).mockImplementation((async (sql: string) => {
      if (/FROM acc_documents/.test(sql)) return [[]];
      await gate; // the links read is still out…
      return [[{ equipments: 0, salesRecords: 0, callSchedules: 0, serviceJobs: 0 }]];
    }) as never);
    const pending = customerLinkCounts("x");
    await Promise.resolve();
    await Promise.resolve();
    expect(query).toHaveBeenCalledTimes(2); // …and the accounting documents have been asked already
    release();
    await pending;
  });

  it("counts the accounting documents by type, whatever their status — drafts and void ones included", async () => {
    answer({ equipments: 0, salesRecords: 0, callSchedules: 0, serviceJobs: 0 }, [
      { docType: "INV", n: 2 },
      { docType: "SO", n: "1" },
      { docType: "BN", n: 3 },
      { docType: "RE", n: 4 },
      { docType: "CN", n: 5 },
      { docType: "DN", n: 6 },
    ]);
    expect(await customerLinkCounts("cust-1")).toMatchObject({
      invoices: 2,
      salesOrders: 1,
      billingNotes: 3,
      receipts: 4,
      creditNotes: 5,
      debitNotes: 6,
      otherAccountingDocs: 0,
    });
    // Not narrowed by status: a draft or a void paper keeps the record just the same.
    expect(accountingCall()[0]).not.toMatch(/status|cancel|void|draft/i);
  });

  it("a type it does not know (one added later) is counted as 'other', so it still blocks", async () => {
    answer({}, [
      { docType: "XX", n: 2 },
      { docType: "constructor", n: 1 }, // an Object.prototype name is not a type either
      { docType: null, n: 1 },
      { docType: "INV", n: 1 },
    ]);
    expect(await customerLinkCounts("cust-1")).toMatchObject({ invoices: 1, otherAccountingDocs: 4 });
  });

  it("a count that is nonsense is none", async () => {
    answer({}, [
      { docType: "INV", n: "abc" },
      { docType: "RE", n: null },
      { docType: "CN", n: -3 },
    ]);
    expect(await customerLinkCounts("x")).toMatchObject({ invoices: 0, receipts: 0, creditNotes: 0 });
  });

  it("checks exactly the tables DELETE /api/customers/[id] refuses on — the accounting documents among them", () => {
    const route = fs.readFileSync(path.join(ROOT, "app/api/customers/[id]/route.ts"), "utf8");
    const del = route.slice(route.indexOf("export const DELETE"));
    const counts = fs.readFileSync(path.join(ROOT, "app/lib/deleteBlockers.ts"), "utf8");
    const fn = counts.slice(counts.indexOf("customerLinkCounts"), counts.indexOf("companyLinkCounts"));
    expect(lookups(fn)).toEqual(lookups(del).filter((l) => !l.startsWith("customers.")));
    expect(lookups(fn)).toContain("acc_documents.customerId");
    expect(lookups(del)).toContain("acc_documents.customerId");
    // A person listed on a job sheet as an additional contact is held by the sheet, in both places.
    expect(lookups(fn)).toContain("service_job_contacts.customerId");
    expect(lookups(del)).toContain("service_job_contacts.customerId");
  });
});

describe("companyLinkCounts", () => {
  it("counts the company's customers and job sheets — and its accounting documents", async () => {
    answer({ customers: 4, serviceJobs: 0 }, [{ docType: "INV", n: 1 }]);
    expect(await companyLinkCounts("co-1")).toEqual({ customers: 4, serviceJobs: 0, ...NO_DOCS, invoices: 1 });
    expect(query).toHaveBeenCalledTimes(2);
    expect(lookups(sqlOf(0))).toEqual(["customers.companyId", "service_jobs.companyId"]);
    expect(paramsOf(0)).toEqual(["co-1", "co-1"]);
    expect(sqlOf(1)).toBe("SELECT docType, COUNT(*) AS n FROM acc_documents WHERE companyId = ? GROUP BY docType");
    expect(paramsOf(1)).toEqual(["co-1"]);
  });

  it("counts every type, and one it does not know as 'other'", async () => {
    answer({}, [
      { docType: "BN", n: 2 },
      { docType: "ZZ", n: 3 },
    ]);
    expect(await companyLinkCounts("co-1")).toEqual({ customers: 0, serviceJobs: 0, ...NO_DOCS, billingNotes: 2, otherAccountingDocs: 3 });
  });

  it("checks exactly the tables DELETE /api/companies/[id] refuses on — the accounting documents among them", () => {
    const route = fs.readFileSync(path.join(ROOT, "app/api/companies/[id]/route.ts"), "utf8");
    const del = route.slice(route.indexOf("export const DELETE"));
    const counts = fs.readFileSync(path.join(ROOT, "app/lib/deleteBlockers.ts"), "utf8");
    const fn = counts.slice(counts.indexOf("companyLinkCounts"), counts.indexOf("salespersonLinkCounts"));
    expect(lookups(fn)).toEqual(lookups(del).filter((l) => !l.startsWith("companies.")));
    expect(lookups(fn)).toContain("acc_documents.companyId");
    expect(lookups(del)).toContain("acc_documents.companyId");
  });
});

describe("salespersonLinkCounts", () => {
  it("counts the sales records that name the salesperson — and the accounting documents that do", async () => {
    answer({ salesRecords: "7" }, [{ docType: "RE", n: 2 }]);
    expect(await salespersonLinkCounts("sp-1")).toEqual({ salesRecords: 7, ...NO_DOCS, receipts: 2 });
    expect(query).toHaveBeenCalledTimes(2);
    expect(lookups(sqlOf(0))).toEqual(["sales_records.salespersonId"]);
    expect(paramsOf(0)).toEqual(["sp-1"]);
    expect(sqlOf(1)).toBe("SELECT docType, COUNT(*) AS n FROM acc_documents WHERE salespersonId = ? GROUP BY docType");
    expect(paramsOf(1)).toEqual(["sp-1"]);
  });

  it("only the document's salesperson counts — never the signer, whose name and picture the document keeps its own copy of", () => {
    const counts = fs.readFileSync(path.join(ROOT, "app/lib/deleteBlockers.ts"), "utf8");
    const fn = counts.slice(counts.indexOf("salespersonLinkCounts"));
    expect(fn).not.toMatch(/signerId/);
  });

  it("checks exactly the table DELETE /api/salespeople/[id] refuses on — the accounting documents among them", () => {
    const route = fs.readFileSync(path.join(ROOT, "app/api/salespeople/[id]/route.ts"), "utf8");
    const del = route.slice(route.indexOf("export const DELETE"));
    const counts = fs.readFileSync(path.join(ROOT, "app/lib/deleteBlockers.ts"), "utf8");
    const fn = counts.slice(counts.indexOf("salespersonLinkCounts"));
    expect(lookups(fn)).toEqual(lookups(del));
    expect(lookups(fn)).toContain("acc_documents.salespersonId");
    expect(lookups(del)).toContain("acc_documents.salespersonId");
  });
});
