// @vitest-environment node
/**
 * Billing notes (lib/accounting/billingNotes.ts):
 *  • made for ONE customer's open invoices, numbered at once (BN series),
 *    each invoice's amount what it owed then — read under its lock;
 *  • cancelled with a reason, not once money came in against it;
 *  • money received against it: one payment row per invoice (one group),
 *    under ONE receipt — two when goods and services mix, the services' being
 *    the tax invoice — each row with its own share of VAT; never more than the
 *    invoices owe now (checked again under the locks).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const conn = { query: vi.fn() };
vi.mock("@/app/lib/db", () => ({
  query: vi.fn(),
  withTransaction: vi.fn(async (fn: (c: typeof conn) => Promise<unknown>) => fn(conn)),
}));
import { query, withTransaction } from "@/app/lib/db";
// The REAL documents module (its columnsOf and replaceLines are what a note of typed items writes with) — only the read is stubbed.
vi.mock("@/app/lib/salesDashboardStore", () => ({ prepareSaleWithLineItems: vi.fn(), insertPreparedSaleTx: vi.fn() }));
vi.mock("@/app/lib/accounting/documents", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/app/lib/accounting/documents")>()),
  getAccDocument: vi.fn(),
}));
import { getAccDocument } from "@/app/lib/accounting/documents";
vi.mock("@/app/lib/accounting/settings", () => ({
  getSellerProfile: vi.fn(async () => ({ seller: {}, versionId: "v1" })),
  getVatRate: vi.fn(async () => 7),
}));
import { getSellerProfile, getVatRate } from "@/app/lib/accounting/settings";
vi.mock("@/app/lib/accounting/audit", () => ({ writeAudit: vi.fn(async () => {}) }));
import { writeAudit } from "@/app/lib/accounting/audit";
let seq = 0;
vi.mock("@/app/lib/accounting/numbering", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/app/lib/accounting/numbering")>()),
  allocateDocNo: vi.fn(async (_c: unknown, type: string) => `${type}20261100${String(++seq).padStart(2, "0")}`),
}));
import { allocateDocNo } from "@/app/lib/accounting/numbering";

import {
  billingNoteDetail,
  createBillingNote,
  createTypedBillingNote,
  listBillingNotes,
  openInvoicesFor,
  recordBillingPayment,
  updateBillingNote,
  updateBillingNoteText,
  updateTypedBillingNote,
  voidBillingNote,
} from "@/app/lib/accounting/billingNotes";
import { suggestedBillingWhtSatang } from "@/app/lib/accounting/billingRules";
import { billingPaperFigures } from "@/app/lib/accounting/billingPaperTotals";
import { netTotalSql, owingSql } from "@/app/lib/accounting/netTotal";
import type { InvoiceInput } from "@/app/lib/accounting/invoiceRules";
import { suggestedWhtSatang, type PaymentInput } from "@/app/lib/accounting/paymentRules";

const actor = { userId: "admin-001", username: "admin" };

type Handler = [RegExp, (params: unknown[]) => unknown];
function router(handlers: Handler[]) {
  return async (sql: string, params: unknown[] = []) => {
    for (const [pattern, answer] of handlers) if (pattern.test(sql)) return [answer(params), []];
    return [[], []];
  };
}
const statements = () => conn.query.mock.calls.map(([sql]) => String(sql));
const inserts = (table: string) =>
  conn.query.mock.calls
    .filter(([sql]) => String(sql).startsWith(`INSERT INTO ${table}`))
    .map(([sql, values]) => {
      const cols = String(sql).match(/\(([^)]+)\) VALUES/)![1].split(", ");
      return (col: string) => (values as unknown[])[cols.indexOf(col)];
    });

/** A: goods 1,070.00 (the tax invoice already) · B: services 535.00 — both of บริษัท เอ, owing in full. */
const INV_ROWS = [
  { id: "A", docType: "INV", status: "issued", docNo: "INV2026110001", issueDate: "2026-11-01", dueDate: "2026-12-01", creditDays: 30, isTaxInvoice: 1, companyId: "co1", customerId: "c1", salespersonId: "sp1", buyerName: "บริษัท เอ จำกัด", buyerAddress: "1 ถนนงามวงศ์วาน", buyerTaxId: "0107537000114", buyerBranch: "00000", vatRate: "7.00", totalSatang: 107000, vatSatang: 7000, vatBaseSatang: 100000, paidSatang: 0, salesRecordId: "sale-A" },
  { id: "B", docType: "INV", status: "issued", docNo: "INV2026110002", issueDate: "2026-11-05", dueDate: "2026-12-05", creditDays: 30, isTaxInvoice: 0, companyId: "co1", customerId: "c1", salespersonId: "sp1", buyerName: "บริษัท เอ จำกัด", buyerAddress: "1 ถนนงามวงศ์วาน", buyerTaxId: "0107537000114", buyerBranch: "00000", vatRate: "7.00", totalSatang: 53500, vatSatang: 3500, vatBaseSatang: 50000, paidSatang: 0, salesRecordId: "sale-B" },
];
const LINES = [
  { documentId: "A", lineType: "goods", amountSatang: 100000 },
  { documentId: "B", lineType: "service", amountSatang: 50000 },
];
const BN = {
  id: "bn1", docType: "BN", docNo: "BN2026110001", status: "issued", issueDate: "2026-11-19", dueDate: "2026-11-30", companyId: "co1", customerId: "c1",
  salespersonId: "", buyerName: "บริษัท เอ จำกัด", buyerAddress: "1 ถนนงามวงศ์วาน", buyerTaxId: "0107537000114", buyerBranch: "00000", vatRate: 7,
  totalSatang: 160500, customerPoNo: "", projectName: "", lines: [],
};
const PAY: PaymentInput = {
  paidDate: "2026-11-19", method: "cheque", bankAccountId: "", amountSatang: 160500, whtPercent: 3, whtSatang: 1500, feeSatang: 0,
  cert50Received: false, cert50Note: "", externalReceiptNo: "", note: "เช็คกสิกร 123456",
};

beforeEach(() => {
  vi.clearAllMocks();
  seq = 0;
  conn.query.mockReset();
  vi.mocked(query).mockReset();
  vi.mocked(getSellerProfile).mockResolvedValue({ seller: {} as never, versionId: "v1" });
  vi.mocked(getVatRate).mockResolvedValue(7);
});

describe("openInvoicesFor", () => {
  it("lists a customer's invoices still owing, oldest first, with the open billing notes each is on", async () => {
    vi.mocked(query).mockImplementation(router([
      [/FROM acc_documents\s+WHERE docType = 'INV' AND status = 'issued'/, () => INV_ROWS],
      [/FROM acc_billing_items bi JOIN acc_documents b/, () => [{ invoiceId: "A", id: "bn0", docNo: "BN2026100003" }]],
    ]) as never);
    const rows = await openInvoicesFor({ companyId: "co1", buyerName: "" });
    expect(rows.map((r) => [r.id, r.outstandingSatang, r.billedOn.map((b) => b.docNo)])).toEqual([["A", 107000, ["BN2026100003"]], ["B", 53500, []]]);
    const [sql, params] = vi.mocked(query).mock.calls[0];
    expect(String(sql)).toContain("companyId = ?");
    expect(String(sql)).toContain("ORDER BY issueDate ASC");
    expect(params).toEqual(["co1"]);
  });

  it("says each invoice's credit days — what the form starts the note's credit with", async () => {
    vi.mocked(query).mockImplementation(router([
      [/FROM acc_documents\s+WHERE docType = 'INV' AND status = 'issued'/, () => [{ ...INV_ROWS[0], creditDays: 30 }, { ...INV_ROWS[1], creditDays: null }]],
    ]) as never);
    const rows = await openInvoicesFor({ companyId: "co1", buyerName: "" });
    expect(rows.map((r) => r.creditDays)).toEqual([30, 0]);
    expect(String(vi.mocked(query).mock.calls[0][0])).toContain("creditDays");
  });

  it("says each invoice's salesperson — what the form's ผู้ขาย starts from", async () => {
    vi.mocked(query).mockImplementation(router([
      [/FROM acc_documents\s+WHERE docType = 'INV' AND status = 'issued'/, () => [INV_ROWS[0], { ...INV_ROWS[1], salespersonId: null }]],
    ]) as never);
    const rows = await openInvoicesFor({ companyId: "co1", buyerName: "" });
    expect(rows.map((r) => r.salespersonId)).toEqual(["sp1", ""]);
    expect(String(vi.mocked(query).mock.calls[0][0])).toContain("salespersonId");
  });

  it("finds a customer typed by hand by name, whatever its case and spaces", async () => {
    vi.mocked(query).mockImplementation(router([]) as never);
    await openInvoicesFor({ companyId: "", buyerName: "  ร้าน บี  " });
    const [sql, params] = vi.mocked(query).mock.calls[0];
    expect(String(sql)).toContain("LOWER(TRIM(buyerName)) = ?");
    expect(params).toEqual(["ร้าน บี"]);
  });

  it("without a note to edit it reads nothing of any note's items, and says nothing of 'this note'", async () => {
    vi.mocked(query).mockImplementation(router([
      [/FROM acc_documents\s+WHERE docType = 'INV' AND status = 'issued'/, () => INV_ROWS],
    ]) as never);
    const rows = await openInvoicesFor({ companyId: "co1", buyerName: "" });
    expect(rows.every((r) => !("billedOnThisNoteSatang" in r))).toBe(true);
    const sqls = vi.mocked(query).mock.calls.map(([sql]) => String(sql));
    expect(sqls.some((s) => s.includes("JOIN acc_documents i ON i.id = bi.invoiceId"))).toBe(false);
    expect(sqls.some((s) => s.includes("b.id <> ?"))).toBe(false);
  });

  // ── For the edit form: the note being edited (owner, 2026-12-08) ──
  describe("for the note being edited (forNoteId)", () => {
    // A is on the note at 1,000.00 (it owes 1,070.00 now); D was paid directly since; E is another customer's; F was cancelled.
    const D = { ...INV_ROWS[0], id: "D", docNo: "INV2026100009", issueDate: "2026-10-09", dueDate: "2026-11-08", totalSatang: 53000, paidSatang: 53000, creditedSatang: 0, salespersonId: "sp2" };
    const itemOf = (row: Record<string, unknown>, amountSatang: number) => ({ invoiceId: row.id, amountSatang, ...row });
    const E = { ...INV_ROWS[0], id: "E", docNo: "INV2026100001", companyId: "co2", paidSatang: 107000 };
    const F = { ...INV_ROWS[0], id: "F", docNo: "INV2026100002", status: "void", paidSatang: 0 };
    const forNoteDb = (items: Record<string, unknown>[] = [itemOf(INV_ROWS[0], 100000), itemOf(D, 53000)]) =>
      vi.mocked(query).mockImplementation(router([
        [/FROM acc_documents\s+WHERE docType = 'INV' AND status = 'issued'/, () => INV_ROWS],
        [/FROM acc_billing_items bi JOIN acc_documents i ON i\.id = bi\.invoiceId\s+WHERE bi\.billingNoteId = \?/, () => items],
        [/FROM acc_billing_items bi JOIN acc_documents b ON/, () => [{ invoiceId: "B", id: "bn0", docNo: "BN2026100003" }]],
      ]) as never);

    it("says what each of the note's own invoices is billed at on it — and leaves the note itself out of 'on another note'", async () => {
      forNoteDb();
      const rows = await openInvoicesFor({ companyId: "co1", buyerName: "" }, "bn1");
      const a = rows.find((r) => r.id === "A")!;
      expect([a.billedOnThisNoteSatang, a.outstandingSatang]).toEqual([100000, 107000]);
      const b = rows.find((r) => r.id === "B")!;
      expect(b.billedOnThisNoteSatang).toBeUndefined();
      expect(b.billedOn.map((x) => x.docNo)).toEqual(["BN2026100003"]);
      const refs = vi.mocked(query).mock.calls.find(([sql]) => String(sql).includes("JOIN acc_documents b ON"))!;
      expect(String(refs[0])).toContain("b.id <> ?");
      // Every invoice on the list (the appended one too) and the note itself, last.
      expect([...(refs[1] as string[]).slice(0, -1)].sort()).toEqual(["A", "B", "D"]);
      expect((refs[1] as string[]).at(-1)).toBe("bn1");
      // The note's items: ONE read, in the note's order.
      const reads = vi.mocked(query).mock.calls.filter(([sql]) => String(sql).includes("JOIN acc_documents i ON i.id = bi.invoiceId"));
      expect(reads).toHaveLength(1);
      expect(String(reads[0][0])).toContain("ORDER BY bi.sortOrder ASC");
      expect(reads[0][1]).toEqual(["bn1"]);
    });

    it("an invoice of the note that owes nothing now (paid directly since) comes too — with 0 owing — the list still oldest first", async () => {
      forNoteDb();
      const rows = await openInvoicesFor({ companyId: "co1", buyerName: "" }, "bn1");
      expect(rows.map((r) => [r.id, r.docNo, r.outstandingSatang, r.billedOnThisNoteSatang])).toEqual([
        ["D", "INV2026100009", 0, 53000],
        ["A", "INV2026110001", 107000, 100000],
        ["B", "INV2026110002", 53500, undefined],
      ]);
      const d = rows[0];
      expect([d.issueDate, d.dueDate, d.totalSatang, d.paidSatang, d.creditDays, d.salespersonId]).toEqual(["2026-10-09", "2026-11-08", 53000, 53000, 30, "sp2"]);
    });

    it("only the asked customer's invoices — one of the note's that belongs to another, or was cancelled, is not offered", async () => {
      forNoteDb([itemOf(INV_ROWS[0], 100000), itemOf(E, 107000), itemOf(F, 107000)]);
      const rows = await openInvoicesFor({ companyId: "co1", buyerName: "" }, "bn1");
      expect(rows.map((r) => r.id)).toEqual(["A", "B"]);
    });

    it("a customer typed by hand: the note's invoice matched by name, whatever its case and spaces", async () => {
      const byName = { ...D, companyId: "", buyerName: " ร้าน บี " };
      const other = { ...D, id: "G", companyId: "co1", buyerName: "ร้าน บี" };
      vi.mocked(query).mockImplementation(router([
        [/FROM acc_documents\s+WHERE docType = 'INV' AND status = 'issued'/, () => []],
        [/JOIN acc_documents i ON i\.id = bi\.invoiceId/, () => [itemOf(byName, 53000), itemOf(other, 53000)]],
      ]) as never);
      const rows = await openInvoicesFor({ companyId: "", buyerName: "  ร้าน บี" }, "bn1");
      expect(rows.map((r) => r.id)).toEqual(["D"]);
    });
  });
});

describe("createBillingNote", () => {
  const INPUT = { companyId: "co1", buyerName: "", invoiceIds: ["A", "B"], issueDate: "2026-11-19", creditDays: 11, note: "นัดรับเช็ควันศุกร์" };
  const lockedDb = (rows: Record<string, unknown>[] = INV_ROWS) => conn.query.mockImplementation(router([[/FROM acc_documents WHERE id IN \(\?, \?\) FOR UPDATE/, () => rows]]));

  it("numbers it at once and lists each invoice with what it owes now — read under the invoices' locks", async () => {
    lockedDb([INV_ROWS[0], { ...INV_ROWS[1], paidSatang: 3500 }]);
    vi.mocked(getAccDocument).mockResolvedValue(BN as never);
    await createBillingNote(INPUT, actor);
    expect(statements()[0]).toContain("FOR UPDATE");
    expect(allocateDocNo).toHaveBeenCalledWith(conn, "BN", "2026-11-19");
    const [note] = inserts("acc_documents");
    expect(note("docType")).toBe("BN");
    expect(note("docNo")).toBe("BN2026110001");
    expect(note("status")).toBe("issued");
    expect(note("isTaxInvoice")).toBe(0);
    // The credit is the form's; the due date is the server's own sum: issue date + credit days.
    expect(note("creditDays")).toBe(11);
    expect(note("dueDate")).toBe("2026-11-30");
    expect(note("salespersonId")).toBe("sp1");
    expect(note("totalSatang")).toBe(107000 + 50000);
    expect(note("sellerVersionId")).toBe("v1");
    expect(note("buyerName")).toBe("บริษัท เอ จำกัด");
    const items = conn.query.mock.calls.find(([sql]) => String(sql).startsWith("INSERT INTO acc_billing_items"))!;
    expect((items[1] as unknown[]).filter((_, i) => i % 5 >= 2)).toEqual(["A", 0, 107000, "B", 1, 50000]);
    expect(writeAudit).toHaveBeenCalledWith(conn, expect.objectContaining({ action: "doc.issue", docNo: "BN2026110001", detail: expect.stringContaining("2 ใบแจ้งหนี้") }));
    expect(writeAudit).toHaveBeenCalledWith(conn, expect.objectContaining({ detail: expect.stringContaining("เครดิต 11 วัน · ครบกำหนด 30 พ.ย. 2026") }));
  });

  it("the due date is the issue date plus the credit days — the browser's own sum is never stored", async () => {
    lockedDb();
    vi.mocked(getAccDocument).mockResolvedValue(BN as never);
    await createBillingNote({ ...INPUT, creditDays: 30 }, actor);
    expect([inserts("acc_documents")[0]("creditDays"), inserts("acc_documents")[0]("dueDate")]).toEqual([30, "2026-12-19"]);
    conn.query.mockClear();
    seq = 0;
    lockedDb();
    await createBillingNote({ ...INPUT, creditDays: 0 }, actor);
    expect([inserts("acc_documents")[0]("creditDays"), inserts("acc_documents")[0]("dueDate")]).toEqual([0, "2026-11-19"]);
  });

  it("refuses a credit outside 0–365 days, before opening a transaction", async () => {
    await expect(createBillingNote({ ...INPUT, creditDays: 366 }, actor)).rejects.toMatchObject({ status: 400, message: "เครดิตต้องอยู่ระหว่าง 0–365 วัน" });
    await expect(createBillingNote({ ...INPUT, creditDays: -1 }, actor)).rejects.toMatchObject({ status: 400 });
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it("prints the customer's tax ID: the invoice's own, else the customer record's (an invoice made before it was filled in)", async () => {
    // As on the latest invoice, when it has one.
    lockedDb();
    vi.mocked(getAccDocument).mockResolvedValue(BN as never);
    await createBillingNote(INPUT, actor);
    expect([inserts("acc_documents")[0]("buyerTaxId"), inserts("acc_documents")[0]("buyerBranch")]).toEqual(["0107537000114", "00000"]);
    // None on the invoices: the customer record's current one.
    conn.query.mockReset();
    const noTax = INV_ROWS.map((r) => ({ ...r, buyerTaxId: "", buyerBranch: "" }));
    conn.query.mockImplementation(router([
      [/FROM acc_documents WHERE id IN \(\?, \?\) FOR UPDATE/, () => noTax],
      [/SELECT taxId, branchCode FROM companies WHERE id = \?/, () => [{ taxId: "0105551132071", branchCode: "00001" }]],
    ]));
    await createBillingNote(INPUT, actor);
    expect([inserts("acc_documents")[0]("buyerTaxId"), inserts("acc_documents")[0]("buyerBranch")]).toEqual(["0105551132071", "00001"]);
    expect(conn.query).toHaveBeenCalledWith(expect.stringContaining("FROM companies WHERE id = ?"), ["co1"]);
  });

  it("asks the customer record only when an invoice lacks the ID — and prints none when neither has it", async () => {
    lockedDb();
    vi.mocked(getAccDocument).mockResolvedValue(BN as never);
    await createBillingNote(INPUT, actor);
    expect(statements().some((s) => s.includes("FROM companies"))).toBe(false);
    conn.query.mockReset();
    conn.query.mockImplementation(router([[/FROM acc_documents WHERE id IN \(\?, \?\) FOR UPDATE/, () => INV_ROWS.map((r) => ({ ...r, buyerTaxId: "", buyerBranch: "" }))]]));
    await createBillingNote(INPUT, actor);
    expect([inserts("acc_documents")[0]("buyerTaxId"), inserts("acc_documents")[0]("buyerBranch")]).toEqual(["", ""]);
  });

  // The owner (2026-12-15): a note made from invoices COPIES the customer — and the "no tax id" tick — from the latest of
  // them, and is never refused for lacking a tax id (an invoice issued before the rule has neither, and cannot be edited).
  describe("the 'no tax id' tick (v67)", () => {
    const NO_ID = { buyerTaxId: "", buyerBranch: "" };
    const tickOf = () => [inserts("acc_documents")[0]("buyerTaxId"), inserts("acc_documents")[0]("buyerNoTaxId")];

    it("the invoices are read WITH the tick", async () => {
      lockedDb();
      vi.mocked(getAccDocument).mockResolvedValue(BN as never);
      await createBillingNote(INPUT, actor);
      expect(statements()[0]).toContain("buyerNoTaxId");
    });

    it("is copied from the latest invoice when it has the tick and the customer record has no tax id either", async () => {
      lockedDb(INV_ROWS.map((r) => ({ ...r, ...NO_ID, buyerNoTaxId: 1 })));
      vi.mocked(getAccDocument).mockResolvedValue(BN as never);
      await createBillingNote(INPUT, actor);
      expect(tickOf()).toEqual(["", 1]);
    });

    it("the customer record's own tax id still wins — the note then has the number and the tick is off", async () => {
      conn.query.mockImplementation(router([
        [/FROM acc_documents WHERE id IN \(\?, \?\) FOR UPDATE/, () => INV_ROWS.map((r) => ({ ...r, ...NO_ID, buyerNoTaxId: 1 }))],
        [/SELECT taxId, branchCode FROM companies WHERE id = \?/, () => [{ taxId: "0105551132071", branchCode: "00001" }]],
      ]));
      vi.mocked(getAccDocument).mockResolvedValue(BN as never);
      await createBillingNote(INPUT, actor);
      expect(tickOf()).toEqual(["0105551132071", 0]);
    });

    it("the LATEST invoice decides — an older invoice's tick is not copied, and a later one's is", async () => {
      // A (1 Nov) ticked, B (5 Nov, the latest) has a tax id.
      lockedDb([{ ...INV_ROWS[0], ...NO_ID, buyerNoTaxId: 1 }, { ...INV_ROWS[1], buyerNoTaxId: 0 }]);
      vi.mocked(getAccDocument).mockResolvedValue(BN as never);
      await createBillingNote(INPUT, actor);
      expect(tickOf()).toEqual(["0107537000114", 0]);
      conn.query.mockClear();
      seq = 0;
      // A has a tax id, B (the latest) is ticked.
      lockedDb([{ ...INV_ROWS[0], buyerNoTaxId: 0 }, { ...INV_ROWS[1], ...NO_ID, buyerNoTaxId: 1 }]);
      await createBillingNote(INPUT, actor);
      expect(tickOf()).toEqual(["", 1]);
    });

    it("is NOT refused when the invoices have neither a tax id nor the tick — an old invoice cannot be edited, so its note must still be possible", async () => {
      lockedDb(INV_ROWS.map((r) => ({ ...r, ...NO_ID, buyerNoTaxId: 0 })));
      vi.mocked(getAccDocument).mockResolvedValue(BN as never);
      await createBillingNote(INPUT, actor);
      expect(allocateDocNo).toHaveBeenCalled();
      expect(tickOf()).toEqual(["", 0]);
    });

    it("an older row without the column at all reads as no tick", async () => {
      lockedDb(INV_ROWS.map((r) => ({ ...r, ...NO_ID })));
      vi.mocked(getAccDocument).mockResolvedValue(BN as never);
      await createBillingNote(INPUT, actor);
      expect(tickOf()).toEqual(["", 0]);
    });
  });

  it("is for one customer only, and only invoices still owing", async () => {
    lockedDb([INV_ROWS[0], { ...INV_ROWS[1], companyId: "co2" }]);
    await expect(createBillingNote(INPUT, actor)).rejects.toMatchObject({ status: 400, message: expect.stringContaining("ลูกค้ารายอื่น") });
    lockedDb([INV_ROWS[0], { ...INV_ROWS[1], paidSatang: 53500 }]);
    await expect(createBillingNote(INPUT, actor)).rejects.toMatchObject({ status: 409, message: expect.stringContaining("ชำระครบแล้ว") });
    lockedDb([INV_ROWS[0], { ...INV_ROWS[1], status: "draft" }]);
    await expect(createBillingNote(INPUT, actor)).rejects.toMatchObject({ status: 409 });
    lockedDb([INV_ROWS[0]]);
    await expect(createBillingNote(INPUT, actor)).rejects.toMatchObject({ status: 404 });
    expect(allocateDocNo).not.toHaveBeenCalled();
  });

  it("knows a customer typed by hand by name", async () => {
    const byName = INV_ROWS.map((r) => ({ ...r, companyId: "", buyerName: "ร้าน บี " }));
    lockedDb(byName);
    vi.mocked(getAccDocument).mockResolvedValue(BN as never);
    await createBillingNote({ ...INPUT, companyId: "", buyerName: "ร้าน บี" }, actor);
    expect(allocateDocNo).toHaveBeenCalled();
  });

  describe("its ผู้ขาย (owner, 2026-12-08: chosen on the form, or a new one added there)", () => {
    const withPeople = (rows = INV_ROWS) =>
      conn.query.mockImplementation(router([
        [/FROM acc_documents WHERE id IN \(\?, \?\) FOR UPDATE/, () => rows],
        [/FROM salespeople WHERE id = \?/, (p) => (p[0] === "sp1" ? [{ id: "sp1", name: "Pumin Lomwong" }] : p[0] === "sp9" ? [{ id: "sp9", name: "สมหญิง ขายเก่ง" }] : [])],
      ]));

    it("the one chosen — looked up under the transaction — and its name in the history", async () => {
      withPeople();
      vi.mocked(getAccDocument).mockResolvedValue(BN as never);
      await createBillingNote({ ...INPUT, salespersonId: "sp9" }, actor);
      expect(inserts("acc_documents")[0]("salespersonId")).toBe("sp9");
      expect(conn.query).toHaveBeenCalledWith(expect.stringContaining("FROM salespeople WHERE id = ?"), ["sp9"]);
      expect(writeAudit).toHaveBeenCalledWith(conn, expect.objectContaining({ action: "doc.issue", detail: expect.stringContaining("ผู้ขาย สมหญิง ขายเก่ง") }));
    });

    it("'' is no ผู้ขาย — even when the invoices have one; nothing looked up", async () => {
      withPeople();
      vi.mocked(getAccDocument).mockResolvedValue(BN as never);
      await createBillingNote({ ...INPUT, salespersonId: "" }, actor);
      expect(inserts("acc_documents")[0]("salespersonId")).toBeNull();
      expect(statements().some((s) => s.includes("FROM salespeople"))).toBe(false);
      expect(writeAudit).toHaveBeenCalledWith(conn, expect.objectContaining({ detail: expect.not.stringContaining("ผู้ขาย") }));
    });

    it("none sent: the latest invoice's, as before — its name in the history too", async () => {
      withPeople();
      vi.mocked(getAccDocument).mockResolvedValue(BN as never);
      await createBillingNote(INPUT, actor);
      expect(inserts("acc_documents")[0]("salespersonId")).toBe("sp1");
      expect(writeAudit).toHaveBeenCalledWith(conn, expect.objectContaining({ detail: expect.stringContaining("ผู้ขาย Pumin Lomwong") }));
    });

    it("refuses one that is not there (deleted meanwhile) — 400, no number spent", async () => {
      withPeople();
      await expect(createBillingNote({ ...INPUT, salespersonId: "gone" }, actor)).rejects.toMatchObject({ status: 400, message: expect.stringContaining("ไม่พบเซลล์") });
      expect(allocateDocNo).not.toHaveBeenCalled();
    });
  });

  it("refuses a problem, or our company not set up, before opening a transaction", async () => {
    await expect(createBillingNote({ ...INPUT, invoiceIds: [] }, actor)).rejects.toMatchObject({ status: 400 });
    vi.mocked(getSellerProfile).mockResolvedValueOnce({ seller: {} as never, versionId: null });
    await expect(createBillingNote(INPUT, actor)).rejects.toMatchObject({ status: 409 });
    expect(withTransaction).not.toHaveBeenCalled();
  });
});

describe("voidBillingNote", () => {
  const noteDb = (live: number, status = "issued") =>
    conn.query.mockImplementation(router([
      [/SELECT docType, status, docNo FROM acc_documents WHERE id = \? FOR UPDATE/, () => [{ docType: "BN", status, docNo: "BN2026110001" }]],
      [/COUNT\(\*\) AS n FROM acc_payments WHERE billingNoteId = \?/, () => [{ n: live }]],
    ]));

  it("cancels it with the reason", async () => {
    noteDb(0);
    vi.mocked(getAccDocument).mockResolvedValue({ ...BN, status: "void" } as never);
    await voidBillingNote("bn1", " ลูกค้าขอวางบิลใหม่ ", actor);
    expect(conn.query).toHaveBeenCalledWith("UPDATE acc_documents SET status = 'void', voidReason = ?, voidedAt = ?, voidedBy = ?, updatedAt = ? WHERE id = ?", [
      "ลูกค้าขอวางบิลใหม่", expect.any(String), "admin", expect.any(String), "bn1",
    ]);
    expect(writeAudit).toHaveBeenCalledWith(conn, expect.objectContaining({ action: "doc.void", detail: "ยกเลิกใบวางบิล · เหตุผล: ลูกค้าขอวางบิลใหม่" }));
  });

  it("refuses once money came in against it, one cancelled already, and no reason", async () => {
    noteDb(1);
    await expect(voidBillingNote("bn1", "ผิด", actor)).rejects.toMatchObject({ status: 409, message: expect.stringContaining("มีการรับชำระแล้ว") });
    noteDb(0, "void");
    await expect(voidBillingNote("bn1", "ผิด", actor)).rejects.toMatchObject({ status: 409 });
    await expect(voidBillingNote("bn1", " ", actor)).rejects.toMatchObject({ status: 400 });
  });
});

describe("listBillingNotes", () => {
  it("says where each stands from its invoices now, and what they still owe", async () => {
    vi.mocked(query).mockImplementation(router([
      [/FROM acc_documents WHERE docType = 'BN'/, () => [BN]],
      [/FROM acc_billing_items bi JOIN acc_documents i/, () => [
        { billingNoteId: "bn1", invoiceId: "A", amountSatang: 107000, totalSatang: 107000, paidSatang: 107000, status: "issued" },
        { billingNoteId: "bn1", invoiceId: "B", amountSatang: 53500, totalSatang: 53500, paidSatang: 0, status: "issued" },
      ]],
    ]) as never);
    const [row] = await listBillingNotes({ q: "BN_1" });
    expect(row).toMatchObject({ docNo: "BN2026110001", billingStatus: "partial", outstandingSatang: 53500, invoiceCount: 2 });
    expect(vi.mocked(query).mock.calls[0][1]).toEqual(["%BN!_1%", "%BN!_1%"]);
  });
});

describe("recordBillingPayment", () => {
  /**
   * The note, its invoices, their lines — plainly read, and under the locks.
   * `paidB`: a payment on B that landed meanwhile — seen only under the lock.
   */
  function noteDb(paidB = 0) {
    const common: Handler[] = [
      [/SELECT invoiceId, amountSatang FROM acc_billing_items WHERE billingNoteId = \?/, () => [{ invoiceId: "A", amountSatang: 107000 }, { invoiceId: "B", amountSatang: 53500 }]],
      [/SELECT id, docNo, status, issueDate, dueDate, isTaxInvoice, totalSatang, vatSatang, vatBaseSatang, paidSatang, creditedSatang, creditedVatSatang, debitedSatang, debitedVatSatang\s+FROM acc_documents WHERE id IN/, () => INV_ROWS],
      [/SELECT documentId, lineType, amountSatang FROM acc_document_lines/, () => LINES],
    ];
    vi.mocked(getAccDocument).mockResolvedValue(BN as never);
    vi.mocked(query).mockImplementation(router([...common, [/SELECT whtPercent FROM companies/, () => [{ whtPercent: "3.00" }]]]) as never);
    conn.query.mockImplementation(router([
      [/SELECT status FROM acc_documents WHERE id = \? FOR UPDATE/, () => [{ status: "issued" }]],
      ...common,
      [/SELECT id, documentId, amountSatang, receiptId, vatSatang FROM acc_payments WHERE documentId IN/, () => (paidB ? [{ id: "p0", documentId: "B", amountSatang: paidB, receiptId: null, vatSatang: 0 }] : [])],
      [/COALESCE\(SUM\(amountSatang\), 0\) AS paid/, () => [{ paid: 0 }]],
      [/SELECT salesRecordId FROM acc_documents WHERE id = \?/, (p) => [{ salesRecordId: `sale-${p[0]}` }]],
    ]));
  }

  it("issues one receipt per kind — the goods' plain one, the services' tax invoice — and one payment per invoice under them", async () => {
    noteDb();
    const result = await recordBillingPayment("bn1", PAY, actor);
    // The note locked first, then its invoices.
    expect(statements()[0]).toBe("SELECT status FROM acc_documents WHERE id = ? FOR UPDATE");
    const [goods, services] = inserts("acc_documents");
    expect([goods("docType"), goods("isTaxInvoice"), goods("relatedDocId"), goods("totalSatang"), goods("vatSatang")]).toEqual(["RE", 0, "bn1", 107000, 7000]);
    expect([services("isTaxInvoice"), services("totalSatang"), services("vatSatang"), services("vatBaseSatang")]).toEqual([1, 53500, 3500, 50000]);
    const payments = inserts("acc_payments");
    expect(payments.map((p) => [p("documentId"), p("amountSatang"), p("whtSatang"), p("vatSatang"), p("billingNoteId")])).toEqual([
      ["A", 107000, 0, 7000, "bn1"],
      ["B", 53500, 1500, 3500, "bn1"],
    ]);
    expect(payments[0]("receiptId")).toBe(goods("id"));
    expect(payments[1]("receiptId")).toBe(services("id"));
    expect(payments[0]("groupId")).toBe(payments[1]("groupId"));
    expect(payments[0]("whtPercent")).toBe(0);
    expect(payments[1]("whtPercent")).toBe(3);
    expect(conn.query).toHaveBeenCalledWith("UPDATE acc_documents SET paidSatang = ? WHERE id = ?", [0, "A"]);
    expect(conn.query).toHaveBeenCalledWith("UPDATE acc_documents SET paidSatang = ? WHERE id = ?", [0, "B"]);
    expect(result.receipts.map((r) => r.title)).toEqual(["ใบเสร็จรับเงิน", "ใบเสร็จรับเงิน/ใบกำกับภาษี"]);
    expect(writeAudit).toHaveBeenCalledWith(conn, expect.objectContaining({ action: "payment.create", documentId: "bn1", detail: expect.stringContaining("2 ใบแจ้งหนี้") }));
  });

  it("its receipts copy the note's customer — the 'no tax id' tick (v67) too — and are never refused for lacking a tax id", async () => {
    noteDb();
    vi.mocked(getAccDocument).mockResolvedValue({ ...BN, buyerTaxId: "", buyerNoTaxId: true } as never);
    await recordBillingPayment("bn1", PAY, actor);
    for (const receipt of inserts("acc_documents")) expect([receipt("docType"), receipt("buyerTaxId"), receipt("buyerNoTaxId")]).toEqual(["RE", "", 1]);
    expect(inserts("acc_documents")).toHaveLength(2);
    conn.query.mockClear();
    seq = 0;
    noteDb();
    vi.mocked(getAccDocument).mockResolvedValue({ ...BN, buyerTaxId: "", buyerNoTaxId: false } as never);
    await recordBillingPayment("bn1", PAY, actor);
    for (const receipt of inserts("acc_documents")) expect([receipt("buyerTaxId"), receipt("buyerNoTaxId")]).toEqual(["", 0]);
  });

  it("issues ONE receipt when every invoice is of one kind", async () => {
    noteDb();
    await recordBillingPayment("bn1", { ...PAY, amountSatang: 100000, whtSatang: 0 }, actor);
    // 100,000 goes to A alone.
    expect(inserts("acc_documents")).toHaveLength(1);
    expect(inserts("acc_payments").map((p) => p("documentId"))).toEqual(["A"]);
  });

  it("issues no receipt of ours for one issued elsewhere — its number on each share", async () => {
    noteDb();
    await recordBillingPayment("bn1", { ...PAY, externalReceiptNo: "เล่ม 2/41" }, actor);
    expect(inserts("acc_documents")).toHaveLength(0);
    expect(inserts("acc_payments").every((p) => p("externalReceiptNo") === "เล่ม 2/41" && p("receiptId") === null)).toBe(true);
  });

  it("refuses more than the invoices owe now — a payment that came in meanwhile is seen under the lock", async () => {
    noteDb(50000);
    await expect(recordBillingPayment("bn1", { ...PAY, amountSatang: 160500, whtSatang: 0 }, actor)).rejects.toMatchObject({ status: 409, message: expect.stringContaining("ตอนนี้ค้างอยู่ 1,105.00 บาท") });
    expect(allocateDocNo).not.toHaveBeenCalled();
  });

  it("refuses a cancelled note, and more than it owes, before opening a transaction", async () => {
    vi.mocked(getAccDocument).mockResolvedValue({ ...BN, status: "void" } as never);
    vi.mocked(query).mockImplementation(router([]) as never);
    await expect(recordBillingPayment("bn1", PAY, actor)).rejects.toMatchObject({ status: 409 });
    noteDb();
    await expect(recordBillingPayment("bn1", { ...PAY, amountSatang: 160501 }, actor)).rejects.toMatchObject({ status: 400 });
    expect(withTransaction).not.toHaveBeenCalled();
  });
});

// Step 8 — an invoice on the note that a credit note took half off: B now 267.50, VAT 17.50, services 250.00.
describe("a billing note's invoice credited after it was billed", () => {
  const CREDITED_ROWS = [INV_ROWS[0], { ...INV_ROWS[1], creditedSatang: 26750, creditedVatSatang: 1750 }];
  const creditedDb = () => {
    const common: Handler[] = [
      [/SELECT invoiceId, amountSatang FROM acc_billing_items WHERE billingNoteId = \?/, () => [{ invoiceId: "A", amountSatang: 107000 }, { invoiceId: "B", amountSatang: 53500 }]],
      [/SELECT id, docNo, status, issueDate, dueDate, isTaxInvoice, totalSatang, vatSatang, vatBaseSatang, paidSatang, creditedSatang, creditedVatSatang, debitedSatang, debitedVatSatang\s+FROM acc_documents WHERE id IN/, () => CREDITED_ROWS],
      [/SELECT documentId, lineType, amountSatang FROM acc_document_lines/, () => LINES],
    ];
    vi.mocked(getAccDocument).mockResolvedValue(BN as never);
    vi.mocked(query).mockImplementation(router([...common, [/SELECT whtPercent FROM companies/, () => [{ whtPercent: "3.00" }]]]) as never);
    conn.query.mockImplementation(router([
      [/SELECT status FROM acc_documents WHERE id = \? FOR UPDATE/, () => [{ status: "issued" }]],
      ...common,
      [/COALESCE\(SUM\(amountSatang\), 0\) AS paid/, () => [{ paid: 0 }]],
      [/SELECT salesRecordId FROM acc_documents WHERE id = \?/, (p) => [{ salesRecordId: `sale-${p[0]}` }]],
    ]));
  };

  it("owes, and withholds on, what is left — its services shrinking with it", async () => {
    creditedDb();
    const detail = (await billingNoteDetail("bn1"))!;
    const b = detail.invoices.find((i) => i.id === "B")!;
    expect([b.totalSatang, b.vatSatang, b.outstandingSatang, b.serviceBaseSatang]).toEqual([26750, 1750, 26750, 25000]);
    expect(detail.outstandingSatang).toBe(107000 + 26750);
    // 3% of the 250.00 of services left — not of the 500.00 billed.
    expect(suggestedBillingWhtSatang(detail.invoices, 107000 + 26750, 3)).toBe(750);
  });

  it("the services' receipt declares the VAT left on it after the credit note", async () => {
    creditedDb();
    await recordBillingPayment("bn1", { ...PAY, amountSatang: 107000 + 26750, whtSatang: 750 }, actor);
    const [, services] = inserts("acc_documents");
    expect([services("isTaxInvoice"), services("totalSatang"), services("vatSatang")]).toEqual([1, 26750, 1750]);
    const payments = inserts("acc_payments");
    expect(payments.map((p) => [p("documentId"), p("amountSatang"), p("whtSatang"), p("vatSatang")])).toEqual([
      ["A", 107000, 0, 7000],
      ["B", 26750, 750, 1750],
    ]);
  });
});

// The paper (BillingNotePaper) prints the billed invoices' ITEMS and figures, the credit, and the salesperson.
describe("billingNoteDetail — what the paper needs", () => {
  const PAPER_ROWS = [
    { id: "A", priceMode: "exclusive", vatRate: "7.00", discountSatang: 0, depositSatang: 0, vatBaseSatang: 100000, vatSatang: 7000, totalSatang: 107000, creditedSatang: 0 },
    { id: "B", priceMode: "inclusive", vatRate: "7.00", discountSatang: 1000, depositSatang: 0, vatBaseSatang: 50000, vatSatang: 3500, totalSatang: 53500, creditedSatang: 0 },
  ];
  const ITEM_LINES = [
    { documentId: "A", lineType: "goods", name: "เครื่อง Thickness", qty: "1.00", unit: "เครื่อง", unitPriceSatang: 100000, discountSatang: 0 },
    { documentId: "B", lineType: "service", name: "ติดตั้ง", qty: "2.00", unit: "งาน", unitPriceSatang: 27250, discountSatang: 1000 },
    { documentId: "B", lineType: "goods", name: "สาย", qty: "1.00", unit: "เส้น", unitPriceSatang: 0, discountSatang: 0 },
  ];
  const BN_NEW = { ...BN, creditDays: 30, dueDate: "2026-12-19", salespersonId: "sp1" };
  function detailDb(o: { salesperson?: unknown[]; paperRows?: unknown[]; itemLines?: unknown[] } = {}) {
    vi.mocked(getAccDocument).mockResolvedValue(BN_NEW as never);
    vi.mocked(query).mockImplementation(router([
      [/SELECT invoiceId, amountSatang FROM acc_billing_items WHERE billingNoteId = \?/, () => [{ invoiceId: "A", amountSatang: 107000 }, { invoiceId: "B", amountSatang: 53500 }]],
      [/SELECT id, docNo, status, issueDate, dueDate, isTaxInvoice, totalSatang, vatSatang, vatBaseSatang, paidSatang, creditedSatang, creditedVatSatang, debitedSatang, debitedVatSatang\s+FROM acc_documents WHERE id IN/, () => INV_ROWS],
      [/SELECT documentId, lineType, amountSatang FROM acc_document_lines/, () => LINES],
      [/SELECT id, priceMode, vatRate, discountSatang, depositSatang, vatBaseSatang, vatSatang, totalSatang, creditedSatang, debitedSatang FROM acc_documents WHERE id IN/, () => o.paperRows ?? PAPER_ROWS],
      [/SELECT documentId, lineType, name, qty, unit, unitPriceSatang, discountSatang, description FROM acc_document_lines WHERE documentId IN/, () => o.itemLines ?? ITEM_LINES],
      [/SELECT name FROM salespeople WHERE id = \?/, () => o.salesperson ?? [{ name: "Pumin Lomwong" }]],
      [/SELECT whtPercent FROM companies/, () => [{ whtPercent: "3.00" }]],
    ]) as never);
  }

  it("brings each billed invoice's lines and own figures — read once for all of them, in the invoice's line order", async () => {
    detailDb();
    const detail = (await billingNoteDetail("bn1"))!;
    const [a, b] = detail.invoices;
    expect(a.paper).toMatchObject({ priceMode: "exclusive", vatRate: 7, vatBaseSatang: 100000, vatSatang: 7000, totalSatang: 107000, creditedSatang: 0 });
    expect(a.paper.lines).toEqual([{ lineType: "goods", name: "เครื่อง Thickness", qty: 1, unit: "เครื่อง", unitPriceSatang: 100000, discountSatang: 0 }]);
    expect(b.paper).toMatchObject({ priceMode: "inclusive", discountSatang: 1000 });
    expect(b.paper.lines.map((l) => [l.lineType, l.name, l.qty, l.discountSatang])).toEqual([["service", "ติดตั้ง", 2, 1000], ["goods", "สาย", 1, 0]]);
    // ONE grouped read of the lines (and of the figures) — not one per invoice.
    const sqls = vi.mocked(query).mock.calls.map(([sql]) => String(sql));
    expect(sqls.filter((s) => /FROM acc_document_lines WHERE documentId IN/.test(s) && s.includes("name, qty, unit"))).toHaveLength(1);
    expect(sqls.filter((s) => /priceMode, vatRate/.test(s))).toHaveLength(1);
    expect(sqls.find((s) => s.includes("name, qty, unit"))).toContain("ORDER BY documentId ASC, sortOrder ASC");
  });

  it("a billed invoice's line description (v62) arrives as the paper's detailLines — the second line under the name; a line with none (or an empty one) has no detailLines at all", async () => {
    detailDb({
      itemLines: [
        { ...ITEM_LINES[0], description: "0.001 ความละเอียด\nรุ่นพิเศษ" },
        { ...ITEM_LINES[1], description: "" },
        { ...ITEM_LINES[2], description: null },
      ],
    });
    const [a, b] = (await billingNoteDetail("bn1"))!.invoices;
    expect(a.paper.lines).toEqual([
      { lineType: "goods", name: "เครื่อง Thickness", qty: 1, unit: "เครื่อง", unitPriceSatang: 100000, discountSatang: 0, detailLines: ["0.001 ความละเอียด\nรุ่นพิเศษ"] },
    ]);
    for (const l of b.paper.lines) expect(l).not.toHaveProperty("detailLines");
    // Still ONE grouped read of the lines — the description rides on the same SELECT.
    const sqls = vi.mocked(query).mock.calls.map(([sql]) => String(sql));
    expect(sqls.filter((x) => /FROM acc_document_lines WHERE documentId IN/.test(x) && x.includes("name, qty, unit"))).toHaveLength(1);
    expect(sqls.find((x) => x.includes("name, qty, unit"))).toContain("description");
  });

  it("the figures are the invoice's own, before its credit notes — what the note's invoice figures already say is net", async () => {
    detailDb({ paperRows: [{ ...PAPER_ROWS[0], creditedSatang: 26750 }, PAPER_ROWS[1]] });
    const detail = (await billingNoteDetail("bn1"))!;
    // The payment side keeps its net figures; the paper's `paper` block holds the gross ones and the credit.
    expect(detail.invoices[0].paper).toMatchObject({ totalSatang: 107000, creditedSatang: 26750 });
  });

  it("brings the note's credit days and the salesperson's name", async () => {
    detailDb();
    const detail = (await billingNoteDetail("bn1"))!;
    expect(detail.note.creditDays).toBe(30);
    expect(detail.note.dueDate).toBe("2026-12-19");
    expect(detail.salespersonName).toBe("Pumin Lomwong");
    expect(vi.mocked(query).mock.calls.find(([sql]) => String(sql).includes("FROM salespeople"))![1]).toEqual(["sp1"]);
  });

  it("no salesperson on the note (or one since deleted): an empty name, and no lookup when there is none", async () => {
    detailDb({ salesperson: [] });
    expect((await billingNoteDetail("bn1"))!.salespersonName).toBe("");
    detailDb();
    vi.mocked(getAccDocument).mockResolvedValue({ ...BN_NEW, salespersonId: "" } as never);
    vi.mocked(query).mockClear();
    expect((await billingNoteDetail("bn1"))!.salespersonName).toBe("");
    expect(vi.mocked(query).mock.calls.some(([sql]) => String(sql).includes("FROM salespeople"))).toBe(false);
  });

  it("an invoice the second read did not find still comes, with what the first knew and no items", async () => {
    detailDb({ paperRows: [PAPER_ROWS[0]] });
    const b = (await billingNoteDetail("bn1"))!.invoices[1];
    expect(b.paper.lines).toEqual([]);
    expect(b.paper).toMatchObject({ totalSatang: 53500, vatSatang: 3500, creditedSatang: 0 });
  });
});

describe("updateBillingNoteText — the note typed under หมายเหตุ, edited later", () => {
  const noteDb = (o: Record<string, unknown> = {}) =>
    conn.query.mockImplementation(router([
      [/SELECT docType, status, docNo, note FROM acc_documents WHERE id = \? FOR UPDATE/, () => [{ docType: "BN", status: "issued", docNo: "BN2026110001", note: "เดิม", ...o }]],
    ]));

  it("saves the new text and says so in the history", async () => {
    noteDb();
    vi.mocked(getAccDocument).mockResolvedValue({ ...BN, note: "เดี๋ยวค่อยเก็บเงิน" } as never);
    const doc = await updateBillingNoteText("bn1", "  เดี๋ยวค่อยเก็บเงิน  ", actor);
    expect(conn.query).toHaveBeenCalledWith("UPDATE acc_documents SET note = ?, updatedAt = ? WHERE id = ?", ["เดี๋ยวค่อยเก็บเงิน", expect.any(String), "bn1"]);
    expect(writeAudit).toHaveBeenCalledWith(conn, expect.objectContaining({ action: "doc.update", documentId: "bn1", docNo: "BN2026110001", detail: expect.stringContaining("แก้หมายเหตุใบวางบิล") }));
    expect(doc).toMatchObject({ note: "เดี๋ยวค่อยเก็บเงิน" });
  });

  it("an empty text takes the note off", async () => {
    noteDb();
    vi.mocked(getAccDocument).mockResolvedValue(BN as never);
    await updateBillingNoteText("bn1", "   ", actor);
    expect(conn.query).toHaveBeenCalledWith("UPDATE acc_documents SET note = ?, updatedAt = ? WHERE id = ?", ["", expect.any(String), "bn1"]);
    expect(writeAudit).toHaveBeenCalledWith(conn, expect.objectContaining({ detail: expect.stringContaining("ลบหมายเหตุ") }));
  });

  it("the same text again writes nothing and leaves no line in the history", async () => {
    noteDb({ note: "เหมือนเดิม" });
    vi.mocked(getAccDocument).mockResolvedValue(BN as never);
    await updateBillingNoteText("bn1", "เหมือนเดิม", actor);
    expect(statements().some((s) => s.startsWith("UPDATE acc_documents"))).toBe(false);
    expect(writeAudit).not.toHaveBeenCalled();
  });

  it("refuses a cancelled note (409), one that is not a billing note (404)", async () => {
    noteDb({ status: "void" });
    await expect(updateBillingNoteText("bn1", "ใหม่", actor)).rejects.toMatchObject({ status: 409, message: expect.stringContaining("ยกเลิก") });
    noteDb({ docType: "INV" });
    await expect(updateBillingNoteText("bn1", "ใหม่", actor)).rejects.toMatchObject({ status: 404 });
    conn.query.mockImplementation(router([]));
    await expect(updateBillingNoteText("zzz", "ใหม่", actor)).rejects.toMatchObject({ status: 404 });
    expect(statements().some((s) => s.startsWith("UPDATE acc_documents"))).toBe(false);
    expect(writeAudit).not.toHaveBeenCalled();
  });

  it("refuses more than 1,000 characters before opening a transaction", async () => {
    await expect(updateBillingNoteText("bn1", "ก".repeat(1001), actor)).rejects.toMatchObject({ status: 400, message: "หมายเหตุยาวเกิน 1000 ตัวอักษร" });
    expect(withTransaction).not.toHaveBeenCalled();
    noteDb();
    vi.mocked(getAccDocument).mockResolvedValue(BN as never);
    await updateBillingNoteText("bn1", "ก".repeat(1000), actor);
    expect(withTransaction).toHaveBeenCalledTimes(1);
  });
});

// ── Editing a note after it is made (owner, 2026-12-08: "แก้ได้ทุกอย่างจนกว่าจะรับเงิน") ──
describe("updateBillingNote — everything until money is received, then only ผู้ขาย and หมายเหตุ", () => {
  // The note as stored: A (1,070.00) and B (535.00) billed, ผู้ขาย Pumin, credit 30 days.
  const NOTE_ROW = {
    id: "bn1", docType: "BN", status: "issued", docNo: "BN2026110001", issueDate: "2026-11-19", creditDays: 30, companyId: "co1", salespersonId: "sp1",
    buyerName: "บริษัท เอ จำกัด", totalSatang: 160500, note: "นัดรับเช็ค", updatedAt: "2026-11-19T03:00:00.000Z",
  };
  const ITEMS = [{ invoiceId: "A", amountSatang: 107000 }, { invoiceId: "B", amountSatang: 53500 }];
  // C: not on the note yet, issued 10 Nov for 800.00 — 100.00 paid, so it owes 700.00; its own address.
  const INV_C = { ...INV_ROWS[0], id: "C", docNo: "INV2026110003", issueDate: "2026-11-10", totalSatang: 80000, vatSatang: 5000, paidSatang: 10000, buyerAddress: "99 ถนนใหม่" };
  const PEOPLE = [{ id: "sp1", name: "Pumin Lomwong" }, { id: "sp9", name: "สมหญิง ขายเก่ง" }];
  const INPUT = { companyId: "co1", buyerName: "", invoiceIds: ["A", "B"], issueDate: "2026-11-19", creditDays: 30, note: "นัดรับเช็ค", salespersonId: null as string | null };

  interface Db {
    note?: Record<string, unknown>;
    items?: Record<string, unknown>[];
    live?: number;
    invoices?: Record<string, unknown>[];
  }
  const editDb = (o: Db = {}) => {
    const invoices = o.invoices ?? [...INV_ROWS, INV_C];
    conn.query.mockImplementation(router([
      [/FROM acc_documents WHERE id = \? FOR UPDATE/, () => [{ ...NOTE_ROW, ...o.note }]],
      [/FROM acc_billing_items WHERE billingNoteId = \? ORDER BY sortOrder ASC FOR UPDATE/, () => o.items ?? ITEMS],
      [/COUNT\(\*\) AS n FROM acc_payments WHERE billingNoteId = \? AND voidedAt IS NULL FOR UPDATE/, () => [{ n: o.live ?? 0 }]],
      [/FROM salespeople WHERE id IN/, (p) => PEOPLE.filter((x) => p.includes(x.id))],
      [/FROM acc_documents WHERE id IN \(.*\) FOR UPDATE/, (p) => invoices.filter((r) => p.includes(r.id))],
      [/SELECT id, docNo FROM acc_documents WHERE id IN/, (p) => [...INV_ROWS, INV_C].filter((r) => p.includes(r.id)).map((r) => ({ id: r.id, docNo: r.docNo }))],
    ]));
    vi.mocked(getAccDocument).mockResolvedValue({ ...BN, creditDays: 30 } as never);
  };
  /** The one UPDATE of the note: its columns and the value each gets. */
  const updateOf = () => {
    const calls = conn.query.mock.calls.filter(([sql]) => String(sql).startsWith("UPDATE acc_documents SET"));
    expect(calls.length).toBeLessThanOrEqual(1);
    if (calls.length === 0) return null;
    const [sql, values] = calls[0] as [string, unknown[]];
    const cols = sql.match(/^UPDATE acc_documents SET (.+) WHERE id = \?$/)![1].split(", ").map((c) => c.replace(/ = \?$/, ""));
    return { cols, get: (c: string) => values[cols.indexOf(c)], where: values[values.length - 1] };
  };
  const wrote = () => statements().some((s) => /^(UPDATE|DELETE|INSERT)/.test(s));
  const auditDetail = () => String(vi.mocked(writeAudit).mock.calls[0][1].detail);

  it("nothing changed: no write, no line in the history, no item rewrite — and no look at the invoices", async () => {
    editDb();
    const doc = await updateBillingNote("bn1", INPUT, actor);
    expect(wrote()).toBe(false);
    expect(writeAudit).not.toHaveBeenCalled();
    expect(statements().some((s) => /WHERE id IN \(.*\) FOR UPDATE/.test(s))).toBe(false);
    expect(doc).toMatchObject({ id: "bn1" });
  });

  it("locks the note first (it is the lock order), then reads its items and counts its live payments under locks", async () => {
    editDb();
    await updateBillingNote("bn1", INPUT, actor);
    const at = (re: RegExp) => statements().findIndex((s) => re.test(s));
    expect(at(/FROM acc_documents WHERE id = \? FOR UPDATE/)).toBe(0);
    expect(at(/FROM acc_billing_items WHERE billingNoteId = \? ORDER BY sortOrder ASC FOR UPDATE/)).toBeGreaterThan(0);
    expect(at(/COUNT\(\*\) AS n FROM acc_payments WHERE billingNoteId = \? AND voidedAt IS NULL FOR UPDATE/)).toBeGreaterThan(0);
  });

  it("the date, the credit, the ผู้ขาย and the text: ONE update — the due date the server's own sum — the number never written", async () => {
    editDb();
    await updateBillingNote("bn1", { ...INPUT, issueDate: "2026-11-20", creditDays: 45, salespersonId: "sp9", note: "เปลี่ยนนัด" }, actor);
    const u = updateOf()!;
    expect(u.where).toBe("bn1");
    expect(u.get("issueDate")).toBe("2026-11-20");
    expect(u.get("creditDays")).toBe(45);
    // 20 พ.ย. 2026 + 45 days
    expect(u.get("dueDate")).toBe("2027-01-04");
    expect(u.get("salespersonId")).toBe("sp9");
    expect(u.get("note")).toBe("เปลี่ยนนัด");
    expect(u.get("updatedAt")).toEqual(expect.any(String));
    // The number and the company's version never change — not even when the date moves to another month.
    expect(u.cols).not.toContain("docNo");
    expect(u.cols).not.toContain("sellerVersionId");
    expect(allocateDocNo).not.toHaveBeenCalled();
    // The items and the customer were not touched.
    expect(u.cols).not.toContain("totalSatang");
    expect(u.cols).not.toContain("buyerName");
    expect(statements().some((s) => s.includes("acc_billing_items") && /^(DELETE|INSERT)/.test(s))).toBe(false);
    expect(writeAudit).toHaveBeenCalledTimes(1);
    expect(writeAudit).toHaveBeenCalledWith(conn, expect.objectContaining({ ...actor, action: "doc.update", documentId: "bn1", docNo: "BN2026110001" }));
    expect(auditDetail()).toBe("แก้ไขใบวางบิล · วันที่ 19 พ.ย. 2026 → 20 พ.ย. 2026 · เครดิต 30 → 45 วัน · ผู้ขาย Pumin Lomwong → สมหญิง ขายเก่ง · แก้หมายเหตุ");
  });

  it("the history says only what changed — '–' for no ผู้ขาย", async () => {
    editDb();
    await updateBillingNote("bn1", { ...INPUT, salespersonId: "" }, actor);
    expect(auditDetail()).toBe("แก้ไขใบวางบิล · ผู้ขาย Pumin Lomwong → –");
    expect(updateOf()!.get("salespersonId")).toBeNull();
    vi.mocked(writeAudit).mockClear();
    editDb({ note: { salespersonId: "" } });
    await updateBillingNote("bn1", { ...INPUT, salespersonId: "sp9" }, actor);
    expect(auditDetail()).toBe("แก้ไขใบวางบิล · ผู้ขาย – → สมหญิง ขายเก่ง");
  });

  it("only the text: the due date of an old note (credit 0, a date typed as นัดชำระ) is left as it is", async () => {
    editDb({ note: { creditDays: 0, dueDate: "2026-12-20" } });
    await updateBillingNote("bn1", { ...INPUT, creditDays: 0, note: "" }, actor);
    const u = updateOf()!;
    expect(u.cols).toContain("note");
    expect(u.cols).not.toContain("dueDate");
    expect(u.cols).not.toContain("issueDate");
    expect(u.cols).not.toContain("creditDays");
    expect(auditDetail()).toBe("แก้ไขใบวางบิล · แก้หมายเหตุ");
  });

  it("no ผู้ขาย sent (null) keeps the stored one — and looks nothing up", async () => {
    editDb();
    await updateBillingNote("bn1", { ...INPUT, note: "ใหม่", salespersonId: null }, actor);
    expect(updateOf()!.cols).not.toContain("salespersonId");
    expect(statements().some((s) => s.includes("FROM salespeople"))).toBe(false);
  });

  describe("ผู้ขาย — must exist when it is changed to someone, never checked when unchanged", () => {
    it("a salesperson that is not there (deleted meanwhile): 400, nothing written", async () => {
      editDb();
      await expect(updateBillingNote("bn1", { ...INPUT, salespersonId: "gone" }, actor)).rejects.toMatchObject({
        status: 400, message: "ไม่พบเซลล์ที่เลือก — อาจถูกลบไปแล้ว กรุณาเลือกผู้ขายใหม่",
      });
      expect(wrote()).toBe(false);
      expect(writeAudit).not.toHaveBeenCalled();
    });

    it("the note's own, since deleted, is fine to keep — the name in the history is '–' then", async () => {
      editDb({ note: { salespersonId: "gone" } });
      await updateBillingNote("bn1", { ...INPUT, salespersonId: "gone", note: "ใหม่" }, actor);
      expect(updateOf()!.cols).toEqual(expect.arrayContaining(["note", "updatedAt"]));
      expect(updateOf()!.cols).not.toContain("salespersonId");
      expect(statements().some((s) => s.includes("FROM salespeople"))).toBe(false);
      // …and changing it to someone on the list reads both names in ONE query.
      vi.mocked(writeAudit).mockClear();
      conn.query.mockClear();
      await updateBillingNote("bn1", { ...INPUT, salespersonId: "sp9" }, actor);
      expect(statements().filter((s) => s.includes("FROM salespeople"))).toHaveLength(1);
      expect(auditDetail()).toBe("แก้ไขใบวางบิล · ผู้ขาย – → สมหญิง ขายเก่ง");
    });
  });

  describe("the invoices (or the customer) changed", () => {
    const lockOf = (s: string) => /WHERE id IN \(.*\) FOR UPDATE/.test(s);

    it("locks the note BEFORE the invoices; a kept invoice keeps the amount it was billed at (even paid since), a new one is billed at what it owes now", async () => {
      // A was paid in full directly since — it stays on the note at what it was billed.
      editDb({ invoices: [{ ...INV_ROWS[0], paidSatang: 107000 }, INV_C] });
      await updateBillingNote("bn1", { ...INPUT, invoiceIds: ["A", "C"] }, actor);
      const sqls = statements();
      expect(sqls.findIndex((s) => /FROM acc_documents WHERE id = \? FOR UPDATE/.test(s))).toBeLessThan(sqls.findIndex(lockOf));
      const items = conn.query.mock.calls.find(([sql]) => String(sql).startsWith("INSERT INTO acc_billing_items"))!;
      // sortOrder 0..n in the order given; C owes 800.00 − 100.00.
      expect((items[1] as unknown[]).filter((_, i) => i % 5 >= 2)).toEqual(["A", 0, 107000, "C", 1, 70000]);
      expect((items[1] as unknown[]).filter((_, i) => i % 5 === 1)).toEqual(["bn1", "bn1"]);
      // Fresh ids for the new rows.
      expect(new Set((items[1] as unknown[]).filter((_, i) => i % 5 === 0)).size).toBe(2);
      // The old rows go first.
      const deleteAt = sqls.findIndex((s) => s.startsWith("DELETE FROM acc_billing_items WHERE billingNoteId = ?"));
      expect(deleteAt).toBeGreaterThan(sqls.findIndex(lockOf));
      expect(deleteAt).toBeLessThan(sqls.findIndex((s) => s.startsWith("INSERT INTO acc_billing_items")));
      expect(conn.query).toHaveBeenCalledWith("DELETE FROM acc_billing_items WHERE billingNoteId = ?", ["bn1"]);
    });

    it("the total is the sum of what is billed; the customer as printed comes from the LATEST invoice of the new set; the vat rate too", async () => {
      editDb({ invoices: [INV_ROWS[0], { ...INV_C, issueDate: "2026-11-10", vatRate: "10.00" }] });
      await updateBillingNote("bn1", { ...INPUT, invoiceIds: ["A", "C"] }, actor);
      const u = updateOf()!;
      // 1,070.00 (A, as billed) + 700.00 (C, owing now)
      expect(u.get("totalSatang")).toBe(177000);
      // C (10 Nov) is later than A (1 Nov).
      expect([u.get("buyerAddress"), u.get("vatRate")]).toEqual(["99 ถนนใหม่", 10]);
      expect([u.get("companyId"), u.get("customerId"), u.get("buyerName"), u.get("buyerTaxId"), u.get("buyerBranch")]).toEqual(["co1", "c1", "บริษัท เอ จำกัด", "0107537000114", "00000"]);
      expect(u.cols).not.toContain("docNo");
      expect(u.cols).not.toContain("sellerVersionId");
      expect(u.cols).not.toContain("issueDate");
    });

    it("the history names the invoices added and taken off, and the total before → after", async () => {
      editDb();
      await updateBillingNote("bn1", { ...INPUT, invoiceIds: ["A", "C"] }, actor);
      expect(auditDetail()).toBe("แก้ไขใบวางบิล · ใบแจ้งหนี้ เพิ่ม INV2026110003 · เอาออก INV2026110002 · ยอด 1,605.00 → 1,770.00 บาท");
    });

    it("the tax ID falls back to the customer record's when the latest invoice has none — as when the note was made", async () => {
      conn.query.mockReset();
      editDb({ invoices: [{ ...INV_ROWS[0], buyerTaxId: "", buyerBranch: "" }, { ...INV_C, buyerTaxId: "", buyerBranch: "" }] });
      const base = conn.query.getMockImplementation()!;
      conn.query.mockImplementation(async (sql: string, params: unknown[] = []) =>
        /SELECT taxId, branchCode FROM companies WHERE id = \?/.test(sql) ? [[{ taxId: "0105551132071", branchCode: "00001" }], []] : base(sql, params));
      await updateBillingNote("bn1", { ...INPUT, invoiceIds: ["A", "C"] }, actor);
      expect([updateOf()!.get("buyerTaxId"), updateOf()!.get("buyerBranch")]).toEqual(["0105551132071", "00001"]);
    });

    it("the latest invoice's 'no tax id' tick (v67) goes on the note with the rest of the customer — and a set with neither is not refused", async () => {
      editDb({ invoices: [{ ...INV_ROWS[0], buyerTaxId: "", buyerBranch: "", buyerNoTaxId: 1 }, { ...INV_C, buyerTaxId: "", buyerBranch: "", buyerNoTaxId: 1 }] });
      await updateBillingNote("bn1", { ...INPUT, invoiceIds: ["A", "C"] }, actor);
      expect([updateOf()!.get("buyerTaxId"), updateOf()!.get("buyerNoTaxId")]).toEqual(["", 1]);
      conn.query.mockClear();
      editDb({ invoices: [{ ...INV_ROWS[0], buyerTaxId: "", buyerBranch: "" }, { ...INV_C, buyerTaxId: "", buyerBranch: "" }] });
      await updateBillingNote("bn1", { ...INPUT, invoiceIds: ["A", "C"] }, actor);
      expect([updateOf()!.get("buyerTaxId"), updateOf()!.get("buyerNoTaxId")]).toEqual(["", 0]);
    });

    it("the customer record's tax id, found for an invoice that lacks it, turns the tick off", async () => {
      conn.query.mockReset();
      editDb({ invoices: [{ ...INV_ROWS[0], buyerTaxId: "", buyerBranch: "", buyerNoTaxId: 1 }, { ...INV_C, buyerTaxId: "", buyerBranch: "", buyerNoTaxId: 1 }] });
      const base = conn.query.getMockImplementation()!;
      conn.query.mockImplementation(async (sql: string, params: unknown[] = []) =>
        /SELECT taxId, branchCode FROM companies WHERE id = \?/.test(sql) ? [[{ taxId: "0105551132071", branchCode: "00001" }], []] : base(sql, params));
      await updateBillingNote("bn1", { ...INPUT, invoiceIds: ["A", "C"] }, actor);
      expect([updateOf()!.get("buyerTaxId"), updateOf()!.get("buyerNoTaxId")]).toEqual(["0105551132071", 0]);
    });

    it("reordering alone rewrites the items in the new order — the billed amounts kept, the total the same", async () => {
      editDb();
      await updateBillingNote("bn1", { ...INPUT, invoiceIds: ["B", "A"] }, actor);
      const items = conn.query.mock.calls.find(([sql]) => String(sql).startsWith("INSERT INTO acc_billing_items"))!;
      expect((items[1] as unknown[]).filter((_, i) => i % 5 >= 2)).toEqual(["B", 0, 53500, "A", 1, 107000]);
      expect(updateOf()!.get("totalSatang")).toBe(160500);
      expect(auditDetail()).toBe("แก้ไขใบวางบิล · ใบแจ้งหนี้ เปลี่ยนลำดับ");
    });

    it("the customer changed: the new customer's invoices, the new customer on the note and in the history", async () => {
      const X = { ...INV_ROWS[0], id: "X", docNo: "INV2026110009", companyId: "co2", customerId: "c2", buyerName: "บริษัท บี จำกัด", buyerAddress: "2 ถนนบี", totalSatang: 50000, paidSatang: 0 };
      editDb({ invoices: [X] });
      await updateBillingNote("bn1", { ...INPUT, companyId: "co2", invoiceIds: ["X"] }, actor);
      const u = updateOf()!;
      expect([u.get("companyId"), u.get("customerId"), u.get("buyerName"), u.get("totalSatang")]).toEqual(["co2", "c2", "บริษัท บี จำกัด", 50000]);
      expect(auditDetail()).toBe("แก้ไขใบวางบิล · ลูกค้า บริษัท เอ จำกัด → บริษัท บี จำกัด · ใบแจ้งหนี้ เพิ่ม INV2026110009 · เอาออก INV2026110001, INV2026110002 · ยอด 1,605.00 → 500.00 บาท");
    });

    it("a new invoice that owes nothing now: 409 — and nothing changed", async () => {
      editDb({ invoices: [...INV_ROWS, { ...INV_C, paidSatang: 80000 }] });
      await expect(updateBillingNote("bn1", { ...INPUT, invoiceIds: ["A", "B", "C"] }, actor)).rejects.toMatchObject({ status: 409, message: expect.stringContaining("ชำระครบแล้ว") });
      expect(wrote()).toBe(false);
      expect(writeAudit).not.toHaveBeenCalled();
    });

    it("an invoice already on the note need not still owe — a credit note that settled it does not stop the edit", async () => {
      editDb({ invoices: [{ ...INV_ROWS[0], creditedSatang: 107000 }, INV_ROWS[1]] });
      await updateBillingNote("bn1", { ...INPUT, note: "ใหม่", invoiceIds: ["B", "A"] }, actor);
      expect(updateOf()!.get("totalSatang")).toBe(160500);
    });

    it("another customer's invoice: 400, as when making one", async () => {
      editDb({ invoices: [INV_ROWS[0], { ...INV_C, companyId: "co2" }] });
      await expect(updateBillingNote("bn1", { ...INPUT, invoiceIds: ["A", "C"] }, actor)).rejects.toMatchObject({
        status: 400, message: "ใบแจ้งหนี้ INV2026110003 เป็นของลูกค้ารายอื่น — ใบวางบิลหนึ่งใบเป็นของลูกค้ารายเดียว",
      });
      expect(wrote()).toBe(false);
    });

    it("an invoice typed-by-hand customer's: matched by name, whatever its case and spaces", async () => {
      const byHand = (r: Record<string, unknown>) => ({ ...r, companyId: "", customerId: "", buyerName: "ร้าน บี " });
      editDb({ note: { companyId: "", buyerName: "ร้าน บี" }, invoices: [byHand(INV_ROWS[0]), byHand(INV_C)] });
      await updateBillingNote("bn1", { ...INPUT, companyId: "", buyerName: "  ร้าน บี", invoiceIds: ["A", "C"] }, actor);
      expect(updateOf()!.get("totalSatang")).toBe(177000);
      conn.query.mockClear();
      editDb({ note: { companyId: "", buyerName: "ร้าน บี" }, invoices: [byHand(INV_ROWS[0]), { ...byHand(INV_C), buyerName: "ร้าน ซี" }] });
      await expect(updateBillingNote("bn1", { ...INPUT, companyId: "", buyerName: "ร้าน บี", invoiceIds: ["A", "C"] }, actor)).rejects.toMatchObject({ status: 400 });
    });

    it("an invoice that is not there, or not an invoice: 404; one cancelled or still a draft: 409", async () => {
      editDb({ invoices: [INV_ROWS[0]] });
      await expect(updateBillingNote("bn1", { ...INPUT, invoiceIds: ["A", "C"] }, actor)).rejects.toMatchObject({ status: 404 });
      editDb({ invoices: [INV_ROWS[0], { ...INV_C, docType: "RE" }] });
      await expect(updateBillingNote("bn1", { ...INPUT, invoiceIds: ["A", "C"] }, actor)).rejects.toMatchObject({ status: 404 });
      editDb({ invoices: [INV_ROWS[0], { ...INV_C, status: "void" }] });
      await expect(updateBillingNote("bn1", { ...INPUT, invoiceIds: ["A", "C"] }, actor)).rejects.toMatchObject({ status: 409 });
      editDb({ invoices: [INV_ROWS[0], { ...INV_C, status: "draft" }] });
      await expect(updateBillingNote("bn1", { ...INPUT, invoiceIds: ["A", "C"] }, actor)).rejects.toMatchObject({ status: 409 });
      expect(wrote()).toBe(false);
    });
  });

  describe("once money is received against the note", () => {
    const BLOCKED = "ใบวางบิลนี้มีการรับชำระแล้ว — แก้ได้เฉพาะผู้ขายและหมายเหตุ";

    it("the date, the credit, the invoices and the customer are refused — 409, nothing locked after the note, nothing written", async () => {
      for (const change of [{ issueDate: "2026-11-20" }, { creditDays: 45 }, { invoiceIds: ["A"] }, { invoiceIds: ["B", "A"] }, { companyId: "co2", invoiceIds: ["X"] }]) {
        editDb({ live: 1 });
        conn.query.mockClear();
        await expect(updateBillingNote("bn1", { ...INPUT, ...change }, actor)).rejects.toMatchObject({ status: 409, message: BLOCKED });
        expect(wrote()).toBe(false);
        expect(statements().some((s) => /WHERE id IN \(.*\) FOR UPDATE/.test(s))).toBe(false);
      }
      expect(writeAudit).not.toHaveBeenCalled();
    });

    it("the ผู้ขาย and the text alone are allowed — and nothing else is written", async () => {
      editDb({ live: 2 });
      await updateBillingNote("bn1", { ...INPUT, salespersonId: "sp9", note: "รับเช็คแล้ว" }, actor);
      const u = updateOf()!;
      expect([...u.cols].sort()).toEqual(["note", "salespersonId", "updatedAt"]);
      expect(auditDetail()).toBe("แก้ไขใบวางบิล · ผู้ขาย Pumin Lomwong → สมหญิง ขายเก่ง · แก้หมายเหตุ");
      expect(statements().some((s) => s.includes("acc_billing_items") && /^(DELETE|INSERT)/.test(s))).toBe(false);
    });

    it("the same figures again (an unchanged form) are not an 'edit' — nothing written", async () => {
      editDb({ live: 1 });
      await updateBillingNote("bn1", INPUT, actor);
      expect(wrote()).toBe(false);
    });
  });

  describe("refusals before anything is written", () => {
    it("a stale page: the note was changed since it was opened — 409", async () => {
      editDb();
      await expect(updateBillingNote("bn1", { ...INPUT, note: "ใหม่" }, actor, "2026-11-18T00:00:00.000Z")).rejects.toMatchObject({
        status: 409, message: "ใบวางบิลนี้ถูกแก้ไขไปแล้ว — กรุณาเปิดหน้านี้ใหม่",
      });
      expect(wrote()).toBe(false);
      // The page that is up to date goes through; so does a request that sends none.
      await updateBillingNote("bn1", { ...INPUT, note: "ใหม่" }, actor, NOTE_ROW.updatedAt);
      expect(updateOf()).not.toBeNull();
      conn.query.mockClear();
      await updateBillingNote("bn1", { ...INPUT, note: "ใหม่อีก" }, actor);
      expect(updateOf()).not.toBeNull();
    });

    it("a cancelled note: 409", async () => {
      editDb({ note: { status: "void" } });
      await expect(updateBillingNote("bn1", { ...INPUT, note: "ใหม่" }, actor)).rejects.toMatchObject({ status: 409, message: "ใบวางบิลนี้ถูกยกเลิกแล้ว — แก้ไขไม่ได้" });
      expect(wrote()).toBe(false);
    });

    it("not a billing note, or not there: 404", async () => {
      editDb({ note: { docType: "INV" } });
      await expect(updateBillingNote("bn1", INPUT, actor)).rejects.toMatchObject({ status: 404, message: "ไม่พบใบวางบิลนี้" });
      conn.query.mockImplementation(router([]));
      await expect(updateBillingNote("zzz", INPUT, actor)).rejects.toMatchObject({ status: 404 });
      expect(wrote()).toBe(false);
    });

    it("a problem with what was sent: 400 with the first one, before a transaction is opened", async () => {
      await expect(updateBillingNote("bn1", { ...INPUT, creditDays: 366 }, actor)).rejects.toMatchObject({ status: 400, message: "เครดิตต้องอยู่ระหว่าง 0–365 วัน" });
      await expect(updateBillingNote("bn1", { ...INPUT, invoiceIds: [] }, actor)).rejects.toMatchObject({ status: 400, message: "กรุณาเลือกใบแจ้งหนี้อย่างน้อย 1 ใบ" });
      await expect(updateBillingNote("bn1", { ...INPUT, issueDate: "" }, actor)).rejects.toMatchObject({ status: 400 });
      await expect(updateBillingNote("bn1", { ...INPUT, note: "ก".repeat(1001) }, actor)).rejects.toMatchObject({ status: 400 });
      expect(withTransaction).not.toHaveBeenCalled();
    });
  });
});

// ── A note of typed items — no invoice (owner, 2026-12-08: "ใบวางบิลสร้างใหม่เองได้โดยที่ไม่ต้องมีใบแจ้งหนี้ค้างชำระ") ──
// A statement only (แจ้งยอด): its items are typed like an invoice's, it is no receivable and no sale, and no money is received against it.
describe("a note of typed items", () => {
  // 2 × 1,000.00 of goods + 1 × 500.00 of service = 2,500.00; VAT 7 % = 175.00; 2,675.00 in all.
  const ITEMS: InvoiceInput["lines"] = [
    { lineType: "goods", productId: "p1", name: "เครื่องชั่ง", qty: 2, unit: "เครื่อง", unitPriceSatang: 100000, discountSatang: 0, isMachine: false, serials: "", warrantyMonths: null },
    { lineType: "service", productId: "", name: "ติดตั้ง", qty: 1, unit: "งาน", unitPriceSatang: 50000, discountSatang: 0, isMachine: false, serials: "", warrantyMonths: null },
  ];
  const TYPED: InvoiceInput = {
    issueDate: "2026-12-08", creditDays: 30, companyId: "co1", customerId: "c1", salespersonId: "sp1", buyerName: "บริษัท เอ จำกัด",
    buyerAddress: "1 ถนนงามวงศ์วาน", buyerTaxId: "0107537000114", buyerNoTaxId: false, buyerBranch: "00000", priceMode: "exclusive", discountSatang: 0,
    isTaxInvoice: false, customerPoNo: "", projectName: "", note: "นัดรับเช็ค", salesOrderId: "", depositSatang: 0, lines: ITEMS,
  };
  /** What a browser might send: everything a note does not carry switched ON. */
  const GREEDY: InvoiceInput = {
    ...TYPED,
    isTaxInvoice: true, customerPoNo: "PO-1", projectName: "โครงการ", salesOrderId: "so1", depositSatang: 5000,
    lines: [{ ...ITEMS[0], isMachine: true, serials: "SN-1, SN-2", warrantyMonths: 12, sourceLineId: "L1" }, ITEMS[1]],
  };
  const PEOPLE = [{ id: "sp1", name: "Pumin Lomwong" }, { id: "sp9", name: "สมหญิง ขายเก่ง" }];
  const peopleDb = () => conn.query.mockImplementation(router([[/FROM salespeople WHERE id = \?/, (p) => PEOPLE.filter((x) => x.id === p[0])]]));
  const wrote = () => statements().some((s) => /^(UPDATE|DELETE|INSERT)/.test(s));
  /** The rows the one INSERT into acc_document_lines wrote, by column. */
  const lineRows = () => {
    const call = conn.query.mock.calls.find(([sql]) => String(sql).startsWith("INSERT INTO acc_document_lines"));
    if (!call) return [];
    const cols = String(call[0]).match(/\(([^)]+)\) VALUES/)![1].split(", ");
    const values = call[1] as unknown[];
    return Array.from({ length: values.length / cols.length }, (_, i) => Object.fromEntries(cols.map((c, j) => [c, values[i * cols.length + j]])));
  };

  describe("createTypedBillingNote", () => {
    it("numbers it at once and writes it as a billing note — issued, no tax invoice, our company's version, the server's own totals", async () => {
      peopleDb();
      vi.mocked(getAccDocument).mockResolvedValue({ ...BN, lines: [{}] } as never);
      await createTypedBillingNote(TYPED, actor);
      expect(allocateDocNo).toHaveBeenCalledWith(conn, "BN", "2026-12-08");
      const [note] = inserts("acc_documents");
      expect([note("docType"), note("docNo"), note("status"), note("source"), note("isTaxInvoice"), note("sellerVersionId")]).toEqual(["BN", "BN2026110001", "issued", "internal", 0, "v1"]);
      expect([note("subtotalSatang"), note("discountSatang"), note("depositSatang"), note("vatBaseSatang"), note("vatSatang"), note("totalSatang"), note("vatRate"), note("priceMode")]).toEqual([
        250000, 0, 0, 250000, 17500, 267500, 7, "exclusive",
      ]);
      // The credit is the form's; the due date is the server's own sum: 8 ธ.ค. 2026 + 30 days.
      expect([note("creditDays"), note("dueDate"), note("issueDate")]).toEqual([30, "2027-01-07", "2026-12-08"]);
      expect([note("companyId"), note("customerId"), note("buyerName"), note("buyerAddress"), note("buyerTaxId"), note("buyerBranch"), note("note")]).toEqual([
        "co1", "c1", "บริษัท เอ จำกัด", "1 ถนนงามวงศ์วาน", "0107537000114", "00000", "นัดรับเช็ค",
      ]);
      expect(note("salespersonId")).toBe("sp1");
      expect([note("issuedBy"), note("createdBy")]).toEqual(["admin", "admin"]);
      expect(note("issuedAt")).toEqual(expect.any(String));
    });

    // The owner (2026-12-15): issued the moment it is made, so it cannot be made without the customer's tax id — or the tick.
    describe("the customer's tax id — or the 'no tax id' tick (v67)", () => {
      const NEEDED = 'กรุณาใส่เลขประจำตัวผู้เสียภาษีของลูกค้า หรือติ๊ก "ลูกค้าไม่มีเลขผู้เสียภาษี"';
      const NO_ID = { ...TYPED, buyerTaxId: "", buyerNoTaxId: false };

      it("with neither: 400 in the owner's words, before a transaction is opened — no number spent, nothing written", async () => {
        peopleDb();
        await expect(createTypedBillingNote(NO_ID, actor)).rejects.toMatchObject({ status: 400, message: NEEDED });
        expect(withTransaction).not.toHaveBeenCalled();
        expect(allocateDocNo).not.toHaveBeenCalled();
        expect(conn.query).not.toHaveBeenCalled();
      });

      it("spaces alone are no tax id", async () => {
        await expect(createTypedBillingNote({ ...NO_ID, buyerTaxId: "   " }, actor)).rejects.toMatchObject({ status: 400, message: NEEDED });
      });

      it("with the tick: made, the column written as 1 — and the history says the tick was used, at the end of the line", async () => {
        peopleDb();
        vi.mocked(getAccDocument).mockResolvedValue({ ...BN, lines: [{}] } as never);
        await createTypedBillingNote({ ...NO_ID, buyerNoTaxId: true }, actor);
        const [note] = inserts("acc_documents");
        expect([note("buyerTaxId"), note("buyerNoTaxId")]).toEqual(["", 1]);
        const detail = String(vi.mocked(writeAudit).mock.calls.find(([, a]) => a.action === "doc.issue")![1].detail);
        expect(detail.endsWith(" · ลูกค้าไม่มีเลขผู้เสียภาษี")).toBe(true);
        expect(detail).toContain("ออกใบวางบิล (พิมพ์รายการเอง) · บริษัท เอ จำกัด");
      });

      it("with a tax id: made, the tick written as 0 — and the history does not mention it", async () => {
        peopleDb();
        vi.mocked(getAccDocument).mockResolvedValue({ ...BN, lines: [{}] } as never);
        await createTypedBillingNote(TYPED, actor);
        const [note] = inserts("acc_documents");
        expect([note("buyerTaxId"), note("buyerNoTaxId")]).toEqual(["0107537000114", 0]);
        expect(String(vi.mocked(writeAudit).mock.calls[0][1].detail)).not.toContain("ลูกค้าไม่มีเลขผู้เสียภาษี");
      });
    });

    it("writes its items as the lines of the note — in order, each with its amount — and NO billing items (it bills no invoice)", async () => {
      peopleDb();
      vi.mocked(getAccDocument).mockResolvedValue({ ...BN, lines: [{}] } as never);
      await createTypedBillingNote(TYPED, actor);
      const docId = inserts("acc_documents")[0]("id");
      expect(lineRows().map((l) => [l.documentId, l.sortOrder, l.lineType, l.productId, l.name, l.qty, l.unit, l.unitPriceSatang, l.discountSatang, l.amountSatang])).toEqual([
        [docId, 0, "goods", "p1", "เครื่องชั่ง", 2, "เครื่อง", 100000, 0, 200000],
        [docId, 1, "service", "", "ติดตั้ง", 1, "งาน", 50000, 0, 50000],
      ]);
      expect(statements().some((s) => s.includes("acc_billing_items"))).toBe(false);
    });

    it("each item's description (v62) is written with its line — and kept when a note's machine, serials and warranty are forced off", async () => {
      peopleDb();
      vi.mocked(getAccDocument).mockResolvedValue({ ...BN, lines: [{}] } as never);
      await createTypedBillingNote({ ...GREEDY, lines: [{ ...GREEDY.lines[0], description: "0.001 ความละเอียด" }, ITEMS[1]] }, actor);
      expect(lineRows().map((l) => [l.name, l.description, l.isMachine])).toEqual([["เครื่องชั่ง", "0.001 ความละเอียด", 0], ["ติดตั้ง", "", 0]]);
    });

    it("the totals are the server's: a bill discount, a line discount and prices that include VAT", async () => {
      peopleDb();
      vi.mocked(getAccDocument).mockResolvedValue({ ...BN, lines: [{}] } as never);
      await createTypedBillingNote({ ...TYPED, priceMode: "inclusive", discountSatang: 1000, lines: [{ ...ITEMS[0], qty: 1, unitPriceSatang: 120000, discountSatang: 2000 }] }, actor);
      // 1,200.00 − 20.00 = 1,180.00; − 10.00 = 1,170.00 with VAT in it: 1,093.46 + 76.54.
      const [note] = inserts("acc_documents");
      expect([note("subtotalSatang"), note("discountSatang"), note("vatBaseSatang"), note("vatSatang"), note("totalSatang"), note("priceMode")]).toEqual([118000, 1000, 109346, 7654, 117000, "inclusive"]);
      expect(lineRows()[0]).toMatchObject({ discountSatang: 2000, amountSatang: 118000 });
    });

    it("takes the VAT rate from the accounting settings, as an invoice does", async () => {
      peopleDb();
      vi.mocked(getVatRate).mockResolvedValue(10);
      vi.mocked(getAccDocument).mockResolvedValue({ ...BN, lines: [{}] } as never);
      await createTypedBillingNote(TYPED, actor);
      const [note] = inserts("acc_documents");
      expect([note("vatRate"), note("vatSatang"), note("totalSatang")]).toEqual([10, 25000, 275000]);
    });

    it("what an invoice carries and a note does not is forced off — no tax invoice, PO no., project, PO link, deposit, machine, serials, warranty", async () => {
      peopleDb();
      vi.mocked(getAccDocument).mockResolvedValue({ ...BN, lines: [{}] } as never);
      await createTypedBillingNote(GREEDY, actor);
      const [note] = inserts("acc_documents");
      expect([note("isTaxInvoice"), note("customerPoNo"), note("projectName"), note("salesOrderId"), note("depositSatang")]).toEqual([0, "", "", null, 0]);
      // The 50.00 deposit was not deducted: 2,675.00 all the same.
      expect(note("totalSatang")).toBe(267500);
      expect(lineRows().map((l) => [l.isMachine, l.serials, l.warrantyMonths, l.sourceLineId])).toEqual([[0, "", null, null], [0, "", null, null]]);
    });

    it("the ผู้ขาย chosen is looked up inside the transaction — and its name goes into the history", async () => {
      peopleDb();
      vi.mocked(getAccDocument).mockResolvedValue({ ...BN, lines: [{}] } as never);
      await createTypedBillingNote({ ...TYPED, salespersonId: "sp9" }, actor);
      expect(conn.query).toHaveBeenCalledWith(expect.stringContaining("SELECT id, name FROM salespeople WHERE id = ? LIMIT 1"), ["sp9"]);
      expect(inserts("acc_documents")[0]("salespersonId")).toBe("sp9");
      expect(writeAudit).toHaveBeenCalledWith(conn, expect.objectContaining({ detail: expect.stringContaining("ผู้ขาย สมหญิง ขายเก่ง") }));
    });

    it("'' is no ผู้ขาย — nothing looked up, none in the history", async () => {
      peopleDb();
      vi.mocked(getAccDocument).mockResolvedValue({ ...BN, lines: [{}] } as never);
      await createTypedBillingNote({ ...TYPED, salespersonId: "" }, actor);
      expect(inserts("acc_documents")[0]("salespersonId")).toBeNull();
      expect(statements().some((s) => s.includes("FROM salespeople"))).toBe(false);
      expect(writeAudit).toHaveBeenCalledWith(conn, expect.objectContaining({ detail: expect.not.stringContaining("ผู้ขาย") }));
    });

    it("one that is not there (deleted meanwhile): 400 — and no number spent, nothing written", async () => {
      peopleDb();
      await expect(createTypedBillingNote({ ...TYPED, salespersonId: "gone" }, actor)).rejects.toMatchObject({
        status: 400, message: "ไม่พบเซลล์ที่เลือก — อาจถูกลบไปแล้ว กรุณาเลือกผู้ขายใหม่",
      });
      expect(allocateDocNo).not.toHaveBeenCalled();
      expect(wrote()).toBe(false);
      expect(writeAudit).not.toHaveBeenCalled();
    });

    it("leaves ONE line in the history: what was made, for whom, how many items, how much, the credit and the due date", async () => {
      peopleDb();
      vi.mocked(getAccDocument).mockResolvedValue({ ...BN, lines: [{}] } as never);
      await createTypedBillingNote(TYPED, actor);
      expect(writeAudit).toHaveBeenCalledTimes(1);
      expect(writeAudit).toHaveBeenCalledWith(conn, {
        ...actor, action: "doc.issue", documentId: inserts("acc_documents")[0]("id"), docNo: "BN2026110001",
        detail: "ออกใบวางบิล (พิมพ์รายการเอง) · บริษัท เอ จำกัด · 2 รายการ · 2,675.00 บาท · เครดิต 30 วัน · ครบกำหนด 7 ม.ค. 2027 · ผู้ขาย Pumin Lomwong",
      });
    });

    it("returns the note it made", async () => {
      peopleDb();
      vi.mocked(getAccDocument).mockResolvedValue({ ...BN, id: "made", lines: [{}] } as never);
      expect(await createTypedBillingNote(TYPED, actor)).toMatchObject({ id: "made", docType: "BN" });
      expect(getAccDocument).toHaveBeenCalledWith(inserts("acc_documents")[0]("id"));
    });

    it("a problem with what was sent: 400 with the first, before a transaction is opened", async () => {
      await expect(createTypedBillingNote({ ...TYPED, lines: [] }, actor)).rejects.toMatchObject({ status: 400, message: "กรุณาเพิ่มรายการสินค้าหรือบริการอย่างน้อย 1 รายการ" });
      await expect(createTypedBillingNote({ ...TYPED, buyerName: "" }, actor)).rejects.toMatchObject({ status: 400, message: "กรุณาเลือกหรือกรอกชื่อลูกค้า" });
      await expect(createTypedBillingNote({ ...TYPED, issueDate: "" }, actor)).rejects.toMatchObject({ status: 400 });
      await expect(createTypedBillingNote({ ...TYPED, creditDays: 366 }, actor)).rejects.toMatchObject({ status: 400, message: "เครดิตต้องอยู่ระหว่าง 0–365 วัน" });
      await expect(createTypedBillingNote({ ...TYPED, lines: [{ ...ITEMS[0], name: "" }] }, actor)).rejects.toMatchObject({ status: 400, message: "กรุณากรอกชื่อรายการ" });
      await expect(createTypedBillingNote({ ...TYPED, lines: [{ ...ITEMS[0], qty: 0 }] }, actor)).rejects.toMatchObject({ status: 400, message: "จำนวนต้องมากกว่า 0" });
      await expect(createTypedBillingNote({ ...TYPED, discountSatang: 999999999 }, actor)).rejects.toMatchObject({ status: 400, message: "ส่วนลดท้ายบิลมากกว่ายอดรวม" });
      expect(withTransaction).not.toHaveBeenCalled();
    });

    it("a total of nothing: 400 'ยอดรวมต้องมากกว่า 0 บาท', before a transaction is opened", async () => {
      await expect(createTypedBillingNote({ ...TYPED, lines: [{ ...ITEMS[0], unitPriceSatang: 0 }] }, actor)).rejects.toMatchObject({ status: 400, message: "ยอดรวมต้องมากกว่า 0 บาท" });
      expect(withTransaction).not.toHaveBeenCalled();
    });

    describe("each line's withholding rate (owner, 2026-12-08: หัก ณ ที่จ่าย — เลือก % ทีละรายการ)", () => {
      it("is written with the line — whatever the line is, goods or a service; a line sent none is 0 (ไม่หัก), never NULL (NULL is a line with no rate of its own: an invoice's)", async () => {
        peopleDb();
        vi.mocked(getAccDocument).mockResolvedValue({ ...BN, lines: [{}] } as never);
        await createTypedBillingNote({ ...TYPED, lines: [{ ...ITEMS[0], whtPercent: 3 }, ITEMS[1]] }, actor);
        expect(lineRows().map((l) => [l.name, l.whtPercent])).toEqual([["เครื่องชั่ง", 3], ["ติดตั้ง", 0]]);
        expect(String(conn.query.mock.calls.find(([sql]) => String(sql).startsWith("INSERT INTO acc_document_lines"))![0])).toContain("whtPercent");
      });

      it("a rate with decimals, and any rate from 0 to 100, is written as it is", async () => {
        peopleDb();
        vi.mocked(getAccDocument).mockResolvedValue({ ...BN, lines: [{}] } as never);
        await createTypedBillingNote({ ...TYPED, lines: [{ ...ITEMS[0], whtPercent: 1.5 }, { ...ITEMS[1], whtPercent: 100 }] }, actor);
        expect(lineRows().map((l) => l.whtPercent)).toEqual([1.5, 100]);
      });

      it("does not change the totals — the VAT and the total are the same, the withholding is only on the paper", async () => {
        peopleDb();
        vi.mocked(getAccDocument).mockResolvedValue({ ...BN, lines: [{}] } as never);
        await createTypedBillingNote({ ...TYPED, lines: [{ ...ITEMS[0], whtPercent: 5 }, { ...ITEMS[1], whtPercent: 3 }] }, actor);
        const [note] = inserts("acc_documents");
        expect([note("vatBaseSatang"), note("vatSatang"), note("totalSatang")]).toEqual([250000, 17500, 267500]);
      });

      it("a rate that is wrong — below 0, above 100, with 3 decimals, not a number — is a 400 in the line's words, before a transaction is opened", async () => {
        for (const whtPercent of [-1, 101, 1.234, NaN, Infinity]) {
          await expect(createTypedBillingNote({ ...TYPED, lines: [ITEMS[0], { ...ITEMS[1], whtPercent }] }, actor)).rejects.toMatchObject({ status: 400, message: "หัก ณ ที่จ่ายไม่ถูกต้อง" });
        }
        expect(withTransaction).not.toHaveBeenCalled();
        expect(allocateDocNo).not.toHaveBeenCalled();
      });
    });

    it("our company not set up: 409, before a transaction is opened", async () => {
      vi.mocked(getSellerProfile).mockResolvedValueOnce({ seller: {} as never, versionId: null });
      await expect(createTypedBillingNote(TYPED, actor)).rejects.toMatchObject({
        status: 409, message: "ยังไม่ได้ตั้งข้อมูลบริษัทสำหรับพิมพ์บนเอกสาร — ไปที่ ตั้งค่าบัญชี ก่อน",
      });
      expect(withTransaction).not.toHaveBeenCalled();
    });
  });

  describe("updateTypedBillingNote", () => {
    // The note as stored: the same two items, ผู้ขาย Pumin, credit 30 days, dated 8 Dec.
    const NOTE_ROW = {
      id: "bn1", docType: "BN", status: "issued", docNo: "BN2026120001", issueDate: "2026-12-08", creditDays: 30, companyId: "co1", customerId: "c1", salespersonId: "sp1",
      buyerName: "บริษัท เอ จำกัด", buyerAddress: "1 ถนนงามวงศ์วาน", buyerTaxId: "0107537000114", buyerNoTaxId: 0, buyerBranch: "00000", priceMode: "exclusive", discountSatang: 0,
      totalSatang: 267500, note: "นัดรับเช็ค", updatedAt: "2026-12-08T03:00:00.000Z",
    };
    // As the database gives them back: qty as text, no product as null, the rate as text ("0.00").
    const STORED = [
      { lineType: "goods", productId: "p1", name: "เครื่องชั่ง", description: "", qty: "2.00", unit: "เครื่อง", unitPriceSatang: 100000, discountSatang: 0, whtPercent: "0.00" },
      { lineType: "service", productId: null, name: "ติดตั้ง", description: "", qty: "1.00", unit: "งาน", unitPriceSatang: 50000, discountSatang: 0, whtPercent: "0.00" },
    ];
    const editDb = (o: { note?: Record<string, unknown>; lines?: unknown[] } = {}) => {
      conn.query.mockImplementation(router([
        [/FROM acc_documents WHERE id = \? FOR UPDATE/, () => [{ ...NOTE_ROW, ...o.note }]],
        [/FROM acc_document_lines WHERE documentId = \? ORDER BY sortOrder ASC FOR UPDATE/, () => o.lines ?? STORED],
        [/FROM salespeople WHERE id IN/, (p) => PEOPLE.filter((x) => p.includes(x.id))],
      ]));
      vi.mocked(getAccDocument).mockResolvedValue({ ...BN, id: "bn1", lines: [{}] } as never);
    };
    const updateOf = () => {
      const calls = conn.query.mock.calls.filter(([sql]) => String(sql).startsWith("UPDATE acc_documents SET"));
      expect(calls.length).toBeLessThanOrEqual(1);
      if (calls.length === 0) return null;
      const [sql, values] = calls[0] as [string, unknown[]];
      const cols = sql.match(/^UPDATE acc_documents SET (.+) WHERE id = \?$/)![1].split(", ").map((c) => c.replace(/ = \?$/, ""));
      return { cols, get: (c: string) => values[cols.indexOf(c)], where: values[values.length - 1] };
    };
    const auditDetail = () => String(vi.mocked(writeAudit).mock.calls[0][1].detail);

    it("locks the note first (the lock order), then reads its own lines under a lock", async () => {
      editDb();
      await updateTypedBillingNote("bn1", TYPED, actor);
      expect(statements()[0]).toMatch(/FROM acc_documents WHERE id = \? FOR UPDATE$/);
      expect(statements()[1]).toBe("SELECT lineType, productId, name, description, qty, unit, unitPriceSatang, discountSatang, whtPercent FROM acc_document_lines WHERE documentId = ? ORDER BY sortOrder ASC FOR UPDATE");
      expect(conn.query.mock.calls[1][1]).toEqual(["bn1"]);
    });

    it("nothing changed — the same items, qty '2.00' being 2 — writes nothing and leaves no line in the history", async () => {
      editDb();
      const doc = await updateTypedBillingNote("bn1", TYPED, actor);
      expect(wrote()).toBe(false);
      expect(writeAudit).not.toHaveBeenCalled();
      expect(doc).toMatchObject({ id: "bn1" });
    });

    it("what a note does not carry is not a change: machine, serials, PO no., a deposit sent again are dropped before comparing", async () => {
      editDb();
      await updateTypedBillingNote("bn1", GREEDY, actor);
      expect(wrote()).toBe(false);
      expect(writeAudit).not.toHaveBeenCalled();
    });

    it("the date, the credit, the ผู้ขาย and the text: ONE update — the server's own due date and totals — the number and the company's version never written", async () => {
      editDb();
      await updateTypedBillingNote("bn1", { ...TYPED, issueDate: "2026-12-10", creditDays: 45, salespersonId: "sp9", note: "เลื่อนนัด" }, actor);
      const u = updateOf()!;
      expect(u.where).toBe("bn1");
      expect([u.get("issueDate"), u.get("creditDays"), u.get("dueDate"), u.get("salespersonId"), u.get("note")]).toEqual(["2026-12-10", 45, "2027-01-24", "sp9", "เลื่อนนัด"]);
      expect([u.get("subtotalSatang"), u.get("vatSatang"), u.get("totalSatang"), u.get("isTaxInvoice"), u.get("depositSatang")]).toEqual([250000, 17500, 267500, 0, 0]);
      expect(u.get("updatedAt")).toEqual(expect.any(String));
      expect(u.cols).not.toContain("docNo");
      expect(u.cols).not.toContain("sellerVersionId");
      expect(u.cols).not.toContain("id");
      expect(allocateDocNo).not.toHaveBeenCalled();
      // The items were not touched.
      expect(statements().some((s) => s.includes("acc_document_lines") && /^(DELETE|INSERT)/.test(s))).toBe(false);
      expect(writeAudit).toHaveBeenCalledTimes(1);
      expect(writeAudit).toHaveBeenCalledWith(conn, expect.objectContaining({ ...actor, action: "doc.update", documentId: "bn1", docNo: "BN2026120001" }));
      expect(auditDetail()).toBe("แก้ไขใบวางบิล · วันที่ 8 ธ.ค. 2026 → 10 ธ.ค. 2026 · เครดิต 30 → 45 วัน · ผู้ขาย Pumin Lomwong → สมหญิง ขายเก่ง · แก้หมายเหตุ");
    });

    it("the items changed: they are rewritten whole, in order, after the note's row — the total before → after in the history", async () => {
      editDb();
      await updateTypedBillingNote("bn1", { ...TYPED, lines: [ITEMS[1], { ...ITEMS[0], qty: 3 }] }, actor);
      const sqls = statements();
      const updateAt = sqls.findIndex((s) => s.startsWith("UPDATE acc_documents"));
      const deleteAt = sqls.findIndex((s) => s === "DELETE FROM acc_document_lines WHERE documentId = ?");
      const insertAt = sqls.findIndex((s) => s.startsWith("INSERT INTO acc_document_lines"));
      expect(updateAt).toBeGreaterThan(1);
      expect(deleteAt).toBeGreaterThan(updateAt);
      expect(insertAt).toBeGreaterThan(deleteAt);
      expect(conn.query).toHaveBeenCalledWith("DELETE FROM acc_document_lines WHERE documentId = ?", ["bn1"]);
      expect(lineRows().map((l) => [l.documentId, l.sortOrder, l.name, l.qty, l.amountSatang])).toEqual([["bn1", 0, "ติดตั้ง", 1, 50000], ["bn1", 1, "เครื่องชั่ง", 3, 300000]]);
      // 3,500.00 + 245.00 VAT.
      expect(updateOf()!.get("totalSatang")).toBe(374500);
      expect(auditDetail()).toBe("แก้ไขใบวางบิล · แก้รายการ · ยอด 2,675.00 → 3,745.00 บาท");
    });

    describe("each line's description (v62 — printed under its name)", () => {
      it("a description changed ALONE is a change of the items: they are rewritten whole with it, the row is updated, ONE history line says 'แก้รายการ' — the total unchanged, so no 'ยอด' part", async () => {
        editDb();
        await updateTypedBillingNote("bn1", { ...TYPED, lines: [{ ...ITEMS[0], description: "0.001 ความละเอียด" }, ITEMS[1]] }, actor);
        expect(updateOf()).not.toBeNull();
        expect(conn.query).toHaveBeenCalledWith("DELETE FROM acc_document_lines WHERE documentId = ?", ["bn1"]);
        expect(lineRows().map((l) => [l.name, l.description])).toEqual([["เครื่องชั่ง", "0.001 ความละเอียด"], ["ติดตั้ง", ""]]);
        expect(updateOf()!.get("totalSatang")).toBe(267500);
        expect(writeAudit).toHaveBeenCalledTimes(1);
        expect(auditDetail()).toBe("แก้ไขใบวางบิล · แก้รายการ");
      });

      it("a description removed, or only its line breaks changed, is a change too", async () => {
        editDb({ lines: [{ ...STORED[0], description: "บรรทัดแรก\nบรรทัดสอง" }, STORED[1]] });
        await updateTypedBillingNote("bn1", { ...TYPED, lines: [{ ...ITEMS[0], description: "บรรทัดแรก บรรทัดสอง" }, ITEMS[1]] }, actor);
        expect(lineRows().map((l) => l.description)).toEqual(["บรรทัดแรก บรรทัดสอง", ""]);
        vi.mocked(writeAudit).mockClear();
        conn.query.mockClear();
        editDb({ lines: [{ ...STORED[0], description: "เดิม" }, STORED[1]] });
        await updateTypedBillingNote("bn1", TYPED, actor);
        expect(lineRows().map((l) => l.description)).toEqual(["", ""]);
        expect(auditDetail()).toBe("แก้ไขใบวางบิล · แก้รายการ");
      });

      it("the same description again — and a stored NULL (a row made before the column) against none — are not a change: nothing written, no line in the history", async () => {
        editDb({ lines: [{ ...STORED[0], description: "0.001 ความละเอียด\nรุ่นพิเศษ" }, { ...STORED[1], description: null }] });
        await updateTypedBillingNote("bn1", { ...TYPED, lines: [{ ...ITEMS[0], description: "0.001 ความละเอียด\nรุ่นพิเศษ" }, ITEMS[1]] }, actor);
        expect(wrote()).toBe(false);
        expect(writeAudit).not.toHaveBeenCalled();
      });
    });

    describe("each line's withholding rate", () => {
      it("a rate changed ALONE is a change of the items: the items are rewritten whole with the new rate, the row is updated, ONE history line says 'แก้รายการ' — the total unchanged, so no 'ยอด' part", async () => {
        editDb();
        await updateTypedBillingNote("bn1", { ...TYPED, lines: [ITEMS[0], { ...ITEMS[1], whtPercent: 3 }] }, actor);
        expect(updateOf()).not.toBeNull();
        expect(conn.query).toHaveBeenCalledWith("DELETE FROM acc_document_lines WHERE documentId = ?", ["bn1"]);
        expect(lineRows().map((l) => [l.name, l.whtPercent])).toEqual([["เครื่องชั่ง", 0], ["ติดตั้ง", 3]]);
        expect(updateOf()!.get("totalSatang")).toBe(267500);
        expect(writeAudit).toHaveBeenCalledTimes(1);
        expect(auditDetail()).toBe("แก้ไขใบวางบิล · แก้รายการ");
      });

      it("the same rates again — stored as text '3.00', sent as 3; a stored NULL (a note made before) against 0 — are not a change: nothing written, no line in the history", async () => {
        editDb({ lines: [{ ...STORED[0], whtPercent: null }, { ...STORED[1], whtPercent: "3.00" }] });
        await updateTypedBillingNote("bn1", { ...TYPED, lines: [ITEMS[0], { ...ITEMS[1], whtPercent: 3 }] }, actor);
        expect(wrote()).toBe(false);
        expect(writeAudit).not.toHaveBeenCalled();
      });

      it("a rate with decimals compares as a number: 1.5 stored as '1.50' is 1.5", async () => {
        editDb({ lines: [STORED[0], { ...STORED[1], whtPercent: "1.50" }] });
        await updateTypedBillingNote("bn1", { ...TYPED, lines: [ITEMS[0], { ...ITEMS[1], whtPercent: 1.5 }] }, actor);
        expect(wrote()).toBe(false);
      });

      it("the rate removed (3 → none) is a change too", async () => {
        editDb({ lines: [STORED[0], { ...STORED[1], whtPercent: "3.00" }] });
        await updateTypedBillingNote("bn1", TYPED, actor);
        expect(lineRows().map((l) => l.whtPercent)).toEqual([0, 0]);
        expect(auditDetail()).toBe("แก้ไขใบวางบิล · แก้รายการ");
      });

      it("a rate that is wrong: 400 in the line's words, before a transaction is opened — nothing locked, nothing written", async () => {
        for (const whtPercent of [-1, 100.5, 2.555, NaN]) {
          await expect(updateTypedBillingNote("bn1", { ...TYPED, lines: [{ ...ITEMS[0], whtPercent }, ITEMS[1]] }, actor)).rejects.toMatchObject({ status: 400, message: "หัก ณ ที่จ่ายไม่ถูกต้อง" });
        }
        expect(withTransaction).not.toHaveBeenCalled();
        expect(conn.query).not.toHaveBeenCalled();
      });
    });

    it("only the price mode, or only the bill discount, changed: the row says so (totals), the items are not rewritten", async () => {
      editDb();
      await updateTypedBillingNote("bn1", { ...TYPED, priceMode: "inclusive" }, actor);
      expect(statements().some((s) => s.includes("acc_document_lines") && /^(DELETE|INSERT)/.test(s))).toBe(false);
      expect([updateOf()!.get("priceMode"), updateOf()!.get("totalSatang")]).toEqual(["inclusive", 250000]);
      expect(auditDetail()).toBe("แก้ไขใบวางบิล · แก้รายการ · ยอด 2,675.00 → 2,500.00 บาท");
      vi.mocked(writeAudit).mockClear();
      conn.query.mockClear();
      await updateTypedBillingNote("bn1", { ...TYPED, discountSatang: 10000 }, actor);
      // 2,500.00 − 100.00 = 2,400.00; VAT 7 % = 168.00; 2,568.00.
      expect([updateOf()!.get("discountSatang"), updateOf()!.get("totalSatang")]).toEqual([10000, 256800]);
      expect(auditDetail()).toBe("แก้ไขใบวางบิล · แก้รายการ · ยอด 2,675.00 → 2,568.00 บาท");
    });

    it("the customer changed: the new customer on the row and in the history, the ผู้ขาย and items alone", async () => {
      editDb();
      await updateTypedBillingNote("bn1", { ...TYPED, companyId: "co2", customerId: "", buyerName: "บริษัท บี จำกัด", buyerAddress: "2 ถนนบี", buyerTaxId: "0105551132071" }, actor);
      const u = updateOf()!;
      expect([u.get("companyId"), u.get("customerId"), u.get("buyerName"), u.get("buyerAddress"), u.get("buyerTaxId")]).toEqual(["co2", null, "บริษัท บี จำกัด", "2 ถนนบี", "0105551132071"]);
      expect(auditDetail()).toBe("แก้ไขใบวางบิล · ลูกค้า บริษัท เอ จำกัด → บริษัท บี จำกัด");
    });

    it("the same customer's address changed: the history says the customer's details changed", async () => {
      editDb();
      await updateTypedBillingNote("bn1", { ...TYPED, buyerAddress: "99 ถนนใหม่" }, actor);
      expect(updateOf()!.get("buyerAddress")).toBe("99 ถนนใหม่");
      expect(auditDetail()).toBe("แก้ไขใบวางบิล · แก้ข้อมูลลูกค้า บริษัท เอ จำกัด");
    });

    // The owner (2026-12-15): the same rule as making one — a note cannot be saved without the customer's tax id or the tick.
    describe("the customer's tax id — or the 'no tax id' tick (v67)", () => {
      const NEEDED = 'กรุณาใส่เลขประจำตัวผู้เสียภาษีของลูกค้า หรือติ๊ก "ลูกค้าไม่มีเลขผู้เสียภาษี"';
      const TICK = 'ติ๊ก "ลูกค้าไม่มีเลขผู้เสียภาษี"';
      const UNTICK = 'เอาติ๊ก "ลูกค้าไม่มีเลขผู้เสียภาษี" ออก';
      // A note made WITH the tick: no tax id, the column 1.
      const TICKED_ROW = { buyerTaxId: "", buyerNoTaxId: 1 };

      // The rule is for a note whose customer part can still change — it is checked INSIDE the transaction, once the invoice made from
      // the note (if any) has been read under the lock; before it the plan only checks everything else.
      it("with neither, and no invoice made from the note: 400 in the owner's words, from inside the transaction — nothing written, no history", async () => {
        editDb();
        await expect(updateTypedBillingNote("bn1", { ...TYPED, buyerTaxId: "", buyerNoTaxId: false }, actor)).rejects.toMatchObject({ status: 400, message: NEEDED });
        expect(withTransaction).toHaveBeenCalled();
        expect(wrote()).toBe(false);
        expect(writeAudit).not.toHaveBeenCalled();
      });

      it("spaces alone are no tax id on an update either", async () => {
        editDb();
        await expect(updateTypedBillingNote("bn1", { ...TYPED, buyerTaxId: "   ", buyerNoTaxId: false }, actor)).rejects.toMatchObject({ status: 400, message: NEEDED });
        expect(wrote()).toBe(false);
      });

      it("an old note with neither (stored so) and no invoice made, only its หมายเหตุ changed: refused too — the customer part is still open, so it must be completed", async () => {
        editDb({ note: { buyerTaxId: "", buyerNoTaxId: 0 } });
        await expect(updateTypedBillingNote("bn1", { ...TYPED, buyerTaxId: "", buyerNoTaxId: false, note: "ใหม่" }, actor)).rejects.toMatchObject({ status: 400, message: NEEDED });
        expect(wrote()).toBe(false);
      });

      it("an old note with neither, saved again with NOTHING changed: nothing written, no history, no refusal (nothing to complete — nothing changed)", async () => {
        editDb({ note: { buyerTaxId: "", buyerNoTaxId: 0 } });
        await updateTypedBillingNote("bn1", { ...TYPED, buyerTaxId: "", buyerNoTaxId: false }, actor);
        expect(wrote()).toBe(false);
        expect(writeAudit).not.toHaveBeenCalled();
      });

      it("an old note with neither, the tick put on: it saves (the tick is one of the two ways)", async () => {
        editDb({ note: { buyerTaxId: "", buyerNoTaxId: 0 } });
        await updateTypedBillingNote("bn1", { ...TYPED, buyerTaxId: "", buyerNoTaxId: true, note: "ใหม่" }, actor);
        expect(updateOf()!.get("buyerNoTaxId")).toBe(1);
      });

      it("what else is wrong is still said first, before a transaction is opened — an item with no name is a 400 of its own", async () => {
        await expect(updateTypedBillingNote("bn1", { ...TYPED, buyerTaxId: "", buyerNoTaxId: false, lines: [{ ...ITEMS[0], name: "" }] }, actor)).rejects.toMatchObject({
          status: 400, message: expect.stringContaining("กรุณากรอกชื่อรายการ"),
        });
        expect(withTransaction).not.toHaveBeenCalled();
        expect(conn.query).not.toHaveBeenCalled();
      });

      it("the tick put on (the number taken away): one update with the column 1 and the number emptied; the history says so", async () => {
        editDb();
        await updateTypedBillingNote("bn1", { ...TYPED, buyerTaxId: "", buyerNoTaxId: true }, actor);
        const u = updateOf()!;
        expect([u.get("buyerTaxId"), u.get("buyerNoTaxId")]).toEqual(["", 1]);
        expect(auditDetail()).toBe(`แก้ไขใบวางบิล · แก้ข้อมูลลูกค้า บริษัท เอ จำกัด · ${TICK}`);
      });

      it("the tick alone changed (the number was already empty — an old note): only the tick is said", async () => {
        editDb({ note: { buyerTaxId: "" } });
        await updateTypedBillingNote("bn1", { ...TYPED, buyerTaxId: "", buyerNoTaxId: true }, actor);
        expect(updateOf()!.get("buyerNoTaxId")).toBe(1);
        expect(auditDetail()).toBe(`แก้ไขใบวางบิล · ${TICK}`);
      });

      it("the tick taken off and a tax id typed: the column 0 and the number written; the history says both", async () => {
        editDb({ note: TICKED_ROW });
        await updateTypedBillingNote("bn1", TYPED, actor);
        const u = updateOf()!;
        expect([u.get("buyerTaxId"), u.get("buyerNoTaxId")]).toEqual(["0107537000114", 0]);
        expect(auditDetail()).toBe(`แก้ไขใบวางบิล · แก้ข้อมูลลูกค้า บริษัท เอ จำกัด · ${UNTICK}`);
      });

      it("a note that already has the tick, saved again with it: nothing changed — nothing written, no line in the history", async () => {
        editDb({ note: TICKED_ROW });
        await updateTypedBillingNote("bn1", { ...TYPED, buyerTaxId: "", buyerNoTaxId: true }, actor);
        expect(wrote()).toBe(false);
        expect(writeAudit).not.toHaveBeenCalled();
      });

      it("the note is read WITH the tick (the select names the column)", async () => {
        editDb();
        await updateTypedBillingNote("bn1", TYPED, actor);
        expect(statements()[0]).toContain("buyerNoTaxId");
      });
    });

    describe("ผู้ขาย — must exist when it is changed to someone, never checked when unchanged", () => {
      it("a salesperson that is not there (deleted meanwhile): 400, nothing written", async () => {
        editDb();
        await expect(updateTypedBillingNote("bn1", { ...TYPED, salespersonId: "gone" }, actor)).rejects.toMatchObject({
          status: 400, message: "ไม่พบเซลล์ที่เลือก — อาจถูกลบไปแล้ว กรุณาเลือกผู้ขายใหม่",
        });
        expect(wrote()).toBe(false);
        expect(writeAudit).not.toHaveBeenCalled();
      });

      it("the note's own, since deleted, is fine to keep — nothing looked up", async () => {
        editDb({ note: { salespersonId: "gone" } });
        await updateTypedBillingNote("bn1", { ...TYPED, salespersonId: "gone", note: "ใหม่" }, actor);
        expect(statements().some((s) => s.includes("FROM salespeople"))).toBe(false);
        expect(auditDetail()).toBe("แก้ไขใบวางบิล · แก้หมายเหตุ");
      });

      it("to none: '–' in the history, and the column emptied; from none to someone likewise", async () => {
        editDb();
        await updateTypedBillingNote("bn1", { ...TYPED, salespersonId: "" }, actor);
        expect(auditDetail()).toBe("แก้ไขใบวางบิล · ผู้ขาย Pumin Lomwong → –");
        expect(updateOf()!.get("salespersonId")).toBeNull();
        vi.mocked(writeAudit).mockClear();
        editDb({ note: { salespersonId: "" } });
        await updateTypedBillingNote("bn1", { ...TYPED, salespersonId: "sp9" }, actor);
        expect(auditDetail()).toBe("แก้ไขใบวางบิล · ผู้ขาย – → สมหญิง ขายเก่ง");
      });
    });

    describe("refusals, before anything is written", () => {
      it("not a billing note, or not there: 404", async () => {
        editDb({ note: { docType: "INV" } });
        await expect(updateTypedBillingNote("bn1", TYPED, actor)).rejects.toMatchObject({ status: 404, message: "ไม่พบใบวางบิลนี้" });
        conn.query.mockImplementation(router([]));
        await expect(updateTypedBillingNote("zzz", TYPED, actor)).rejects.toMatchObject({ status: 404 });
        expect(wrote()).toBe(false);
      });

      it("a cancelled note: 409", async () => {
        editDb({ note: { status: "void" } });
        await expect(updateTypedBillingNote("bn1", { ...TYPED, note: "ใหม่" }, actor)).rejects.toMatchObject({ status: 409, message: "ใบวางบิลนี้ถูกยกเลิกแล้ว — แก้ไขไม่ได้" });
        expect(wrote()).toBe(false);
      });

      it("a stale page: the note was changed since it was opened — 409; an up-to-date page, or none sent, goes through", async () => {
        editDb();
        await expect(updateTypedBillingNote("bn1", { ...TYPED, note: "ใหม่" }, actor, "2026-12-07T00:00:00.000Z")).rejects.toMatchObject({
          status: 409, message: "ใบวางบิลนี้ถูกแก้ไขไปแล้ว — กรุณาเปิดหน้านี้ใหม่",
        });
        expect(wrote()).toBe(false);
        await updateTypedBillingNote("bn1", { ...TYPED, note: "ใหม่" }, actor, NOTE_ROW.updatedAt);
        expect(updateOf()).not.toBeNull();
        conn.query.mockClear();
        await updateTypedBillingNote("bn1", { ...TYPED, note: "ใหม่อีก" }, actor);
        expect(updateOf()).not.toBeNull();
      });

      it("a note that bills invoices (no lines of its own): 409, pointing at its own form — nothing written", async () => {
        editDb({ lines: [] });
        await expect(updateTypedBillingNote("bn1", TYPED, actor)).rejects.toMatchObject({
          status: 409, message: "ใบวางบิลนี้วางบิลจากใบแจ้งหนี้ — แก้ได้ที่ฟอร์มใบวางบิลจากใบแจ้งหนี้",
        });
        expect(wrote()).toBe(false);
        expect(writeAudit).not.toHaveBeenCalled();
      });

      it("a problem with what was sent: 400 with the first, a total of nothing 400 — before a transaction is opened", async () => {
        await expect(updateTypedBillingNote("bn1", { ...TYPED, lines: [] }, actor)).rejects.toMatchObject({ status: 400, message: "กรุณาเพิ่มรายการสินค้าหรือบริการอย่างน้อย 1 รายการ" });
        await expect(updateTypedBillingNote("bn1", { ...TYPED, buyerName: "" }, actor)).rejects.toMatchObject({ status: 400 });
        await expect(updateTypedBillingNote("bn1", { ...TYPED, lines: [{ ...ITEMS[0], unitPriceSatang: 0 }] }, actor)).rejects.toMatchObject({ status: 400, message: "ยอดรวมต้องมากกว่า 0 บาท" });
        expect(withTransaction).not.toHaveBeenCalled();
      });
    });
  });

  describe("updateBillingNote (the invoices kind) refuses a note of typed items", () => {
    it("after the note's lock, a locking count of its own lines — any: 409, and nothing else read or written (it can never get billing items)", async () => {
      conn.query.mockImplementation(router([
        [/FROM acc_documents WHERE id = \? FOR UPDATE/, () => [{ id: "bn1", docType: "BN", status: "issued", docNo: "BN2026120001", issueDate: "2026-12-08", creditDays: 30, companyId: "co1", salespersonId: "", buyerName: "บริษัท เอ จำกัด", totalSatang: 267500, note: "", updatedAt: "t1" }]],
        [/SELECT COUNT\(\*\) AS n FROM acc_document_lines WHERE documentId = \? FOR UPDATE/, () => [{ n: 2 }]],
      ]));
      await expect(
        updateBillingNote("bn1", { companyId: "co1", buyerName: "", invoiceIds: ["A"], issueDate: "2026-12-08", creditDays: 30, note: "", salespersonId: null }, actor)
      ).rejects.toMatchObject({ status: 409, message: "ใบวางบิลนี้เป็นแบบพิมพ์รายการเอง — แก้รายการได้ที่หน้าแก้ไขของใบนี้" });
      expect(statements()[0]).toMatch(/FROM acc_documents WHERE id = \? FOR UPDATE$/);
      expect(statements()[1]).toBe("SELECT COUNT(*) AS n FROM acc_document_lines WHERE documentId = ? FOR UPDATE");
      expect(conn.query.mock.calls[1][1]).toEqual(["bn1"]);
      expect(statements().some((s) => s.includes("acc_billing_items"))).toBe(false);
      expect(statements().some((s) => /^(UPDATE|DELETE|INSERT)/.test(s))).toBe(false);
      expect(writeAudit).not.toHaveBeenCalled();
    });
  });

  describe("reading it", () => {
    // The note as getAccDocument gives it: its items are its own lines.
    const DOC_LINES = [
      { id: "l1", sortOrder: 0, lineType: "goods", productId: "p1", name: "เครื่องชั่ง", qty: 2, unit: "เครื่อง", unitPriceSatang: 100000, discountSatang: 0, amountSatang: 200000, isMachine: false, serials: "", warrantyMonths: null, deliveredQty: 0, sourceLineId: "" },
      { id: "l2", sortOrder: 1, lineType: "service", productId: "", name: "ติดตั้ง", qty: 1, unit: "งาน", unitPriceSatang: 50000, discountSatang: 0, amountSatang: 50000, isMachine: false, serials: "", warrantyMonths: null, deliveredQty: 0, sourceLineId: "" },
    ];
    const TYPED_NOTE = {
      ...BN, id: "bn1", docNo: "BN2026120001", issueDate: "2026-12-08", dueDate: "2027-01-07", creditDays: 30, salespersonId: "sp1", priceMode: "exclusive", vatRate: 7,
      discountSatang: 0, depositSatang: 0, vatBaseSatang: 250000, vatSatang: 17500, totalSatang: 267500, lines: DOC_LINES,
    };
    const readDb = (note: Record<string, unknown> = TYPED_NOTE) => {
      vi.mocked(getAccDocument).mockResolvedValue(note as never);
      vi.mocked(query).mockImplementation(router([
        [/SELECT name FROM salespeople WHERE id = \?/, () => [{ name: "Pumin Lomwong" }]],
        [/SELECT whtPercent FROM companies/, () => [{ whtPercent: "3.00" }]],
      ]) as never);
    };

    it("billingNoteDetail: kind items, the note as ONE paper 'invoice' of its own items and figures — no invoices, nothing owing, nothing received", async () => {
      readDb();
      const detail = (await billingNoteDetail("bn1"))!;
      expect(detail.kind).toBe("items");
      expect([detail.invoices, detail.outstandingSatang, detail.receivedSatang, detail.payments]).toEqual([[], 0, 0, []]);
      expect(detail.billingStatus).toBe("statement");
      expect(detail.own).toEqual({
        id: "bn1", docNo: null, issueDate: "2026-12-08", priceMode: "exclusive", vatRate: 7, discountSatang: 0, depositSatang: 0, vatBaseSatang: 250000, vatSatang: 17500,
        totalSatang: 267500, creditedSatang: 0, billedSatang: 267500,
        // Each line carries its own rate (none stored = 0, ไม่หัก), and the paper is told to use them.
        lineWht: true,
        lines: [
          { lineType: "goods", name: "เครื่องชั่ง", qty: 2, unit: "เครื่อง", unitPriceSatang: 100000, discountSatang: 0, whtPercent: 0 },
          { lineType: "service", name: "ติดตั้ง", qty: 1, unit: "งาน", unitPriceSatang: 50000, discountSatang: 0, whtPercent: 0 },
        ],
        // The services' share of the 2,500.00 base — what the withholding is worked on.
        serviceBaseSatang: 50000,
      });
    });

    it("billingNoteDetail: a line's description (v62) is its detailLines on the paper — the same second line the invoice prints; a line with none has no detailLines", async () => {
      readDb({ ...TYPED_NOTE, lines: [{ ...DOC_LINES[0], description: "0.001 ความละเอียด\nรุ่นพิเศษ" }, { ...DOC_LINES[1], description: "" }] });
      const detail = (await billingNoteDetail("bn1"))!;
      expect(detail.own!.lines[0]).toMatchObject({ name: "เครื่องชั่ง", detailLines: ["0.001 ความละเอียด\nรุ่นพิเศษ"] });
      expect(detail.own!.lines[1]).not.toHaveProperty("detailLines");
    });

    it("billingNoteDetail: each line's own withholding rate goes to the paper (NULL — a note made before — as 0), goods or service", async () => {
      readDb({ ...TYPED_NOTE, lines: [{ ...DOC_LINES[0], whtPercent: 3 }, { ...DOC_LINES[1], whtPercent: null }] });
      const detail = (await billingNoteDetail("bn1"))!;
      expect(detail.own!.lineWht).toBe(true);
      expect(detail.own!.lines.map((l) => l.whtPercent)).toEqual([3, 0]);
      // The customer's usual rate is still answered (the invoices kind and an older paper use it) — the typed paper does not.
      expect(detail.defaultWhtPercent).toBe(3);
    });

    it("keeps the salesperson's name and the customer's usual withholding, and reads no invoice, billing item or payment", async () => {
      readDb();
      const detail = (await billingNoteDetail("bn1"))!;
      expect([detail.salespersonName, detail.defaultWhtPercent]).toEqual(["Pumin Lomwong", 3]);
      const sqls = vi.mocked(query).mock.calls.map(([sql]) => String(sql));
      expect(sqls.some((s) => s.includes("acc_billing_items") || s.includes("acc_payments"))).toBe(false);
    });

    it("a cancelled one is cancelled, not a statement", async () => {
      readDb({ ...TYPED_NOTE, status: "void" });
      expect((await billingNoteDetail("bn1"))!.billingStatus).toBe("cancelled");
    });

    it("a note that bills invoices: kind invoices, nothing 'own' — as before", async () => {
      vi.mocked(getAccDocument).mockResolvedValue({ ...BN, lines: [] } as never);
      vi.mocked(query).mockImplementation(router([
        [/SELECT invoiceId, amountSatang FROM acc_billing_items WHERE billingNoteId = \?/, () => [{ invoiceId: "A", amountSatang: 107000 }]],
        [/SELECT id, docNo, status, issueDate, dueDate, isTaxInvoice, totalSatang, vatSatang, vatBaseSatang, paidSatang, creditedSatang, creditedVatSatang, debitedSatang, debitedVatSatang\s+FROM acc_documents WHERE id IN/, () => [INV_ROWS[0]]],
      ]) as never);
      const detail = (await billingNoteDetail("bn1"))!;
      expect([detail.kind, detail.own]).toEqual(["invoices", null]);
      expect(detail.invoices).toHaveLength(1);
      expect(detail.billingStatus).toBe("open");
    });

    it("listBillingNotes: ONE more read — which notes have lines of their own — gives each row its kind; a typed one is a statement, owing nothing, with no invoice", async () => {
      const TYPED_ROW = { ...BN, id: "bn2", docNo: "BN2026120001", totalSatang: 267500 };
      vi.mocked(query).mockImplementation(router([
        [/FROM acc_documents WHERE docType = 'BN'/, () => [BN, TYPED_ROW, { ...TYPED_ROW, id: "bn3", docNo: "BN2026120002", status: "void" }]],
        [/FROM acc_billing_items bi JOIN acc_documents i/, () => [{ billingNoteId: "bn1", invoiceId: "A", amountSatang: 107000, totalSatang: 107000, paidSatang: 0, status: "issued" }]],
        [/SELECT documentId, COUNT\(\*\) AS n FROM acc_document_lines WHERE documentId IN \(\?, \?, \?\) GROUP BY documentId/, () => [{ documentId: "bn2", n: 2 }, { documentId: "bn3", n: 1 }]],
      ]) as never);
      const [a, b, c] = await listBillingNotes({});
      expect(a).toMatchObject({ id: "bn1", kind: "invoices", lineCount: 0, billingStatus: "open", outstandingSatang: 107000, invoiceCount: 1 });
      expect(b).toMatchObject({ id: "bn2", kind: "items", lineCount: 2, billingStatus: "statement", outstandingSatang: 0, invoiceCount: 0, totalSatang: 267500 });
      expect(c).toMatchObject({ id: "bn3", kind: "items", billingStatus: "cancelled", outstandingSatang: 0, invoiceCount: 0 });
      const counts = vi.mocked(query).mock.calls.filter(([sql]) => String(sql).includes("COUNT(*) AS n FROM acc_document_lines"));
      expect(counts).toHaveLength(1);
      expect(counts[0][1]).toEqual(["bn1", "bn2", "bn3"]);
    });

    it("listBillingNotes: nothing listed, no further read", async () => {
      vi.mocked(query).mockImplementation(router([]) as never);
      expect(await listBillingNotes({})).toEqual([]);
      expect(vi.mocked(query)).toHaveBeenCalledTimes(1);
    });
  });

  // ── An invoice made from the note (owner, 2026-12-08) ───────────────────────────────────────────────────
  // Money is received through an invoice made from the note (`acc_documents.relatedDocId` = the note). While one stands
  // (draft or issued, never a voided one) only the ผู้ขาย and the หมายเหตุ may change, the note cannot be cancelled, and
  // its status follows the issued invoice's money.
  describe("with an invoice made from it", () => {
    const MADE = /FROM acc_documents\s+WHERE relatedDocId = \? AND docType = 'INV' AND status <> 'void'/;
    const madeRow = (o: Record<string, unknown> = {}) => ({ id: "inv1", docNo: "INV2026120005", status: "issued", totalSatang: 267500, creditedSatang: 0, paidSatang: 0, ...o });
    const ITEMS_: InvoiceInput["lines"] = [
      { lineType: "goods", productId: "p1", name: "เครื่องชั่ง", qty: 2, unit: "เครื่อง", unitPriceSatang: 100000, discountSatang: 0, isMachine: false, serials: "", warrantyMonths: null },
      { lineType: "service", productId: "", name: "ติดตั้ง", qty: 1, unit: "งาน", unitPriceSatang: 50000, discountSatang: 0, isMachine: false, serials: "", warrantyMonths: null },
    ];
    const SAME: InvoiceInput = {
      issueDate: "2026-12-08", creditDays: 30, companyId: "co1", customerId: "c1", salespersonId: "sp1", buyerName: "บริษัท เอ จำกัด",
      buyerAddress: "1 ถนนงามวงศ์วาน", buyerTaxId: "0107537000114", buyerNoTaxId: false, buyerBranch: "00000", priceMode: "exclusive", discountSatang: 0,
      isTaxInvoice: false, customerPoNo: "", projectName: "", note: "นัดรับเช็ค", salesOrderId: "", depositSatang: 0, lines: ITEMS_,
    };
    const NOTE_ROW_ = {
      id: "bn1", docType: "BN", status: "issued", docNo: "BN2026120001", issueDate: "2026-12-08", creditDays: 30, companyId: "co1", customerId: "c1", salespersonId: "sp1",
      buyerName: "บริษัท เอ จำกัด", buyerAddress: "1 ถนนงามวงศ์วาน", buyerTaxId: "0107537000114", buyerBranch: "00000", priceMode: "exclusive", discountSatang: 0,
      totalSatang: 267500, note: "นัดรับเช็ค", updatedAt: "2026-12-08T03:00:00.000Z",
    };
    const STORED_ = [
      { lineType: "goods", productId: "p1", name: "เครื่องชั่ง", qty: "2.00", unit: "เครื่อง", unitPriceSatang: 100000, discountSatang: 0, whtPercent: "0.00" },
      { lineType: "service", productId: null, name: "ติดตั้ง", qty: "1.00", unit: "งาน", unitPriceSatang: 50000, discountSatang: 0, whtPercent: "0.00" },
    ];
    const PEOPLE_ = [{ id: "sp1", name: "Pumin Lomwong" }, { id: "sp9", name: "สมหญิง ขายเก่ง" }];
    const editDb = (made: Record<string, unknown> | null, note: Record<string, unknown> = {}) => {
      conn.query.mockImplementation(router([
        [/FROM acc_documents WHERE id = \? FOR UPDATE/, () => [{ ...NOTE_ROW_, ...note }]],
        [/FROM acc_document_lines WHERE documentId = \? ORDER BY sortOrder ASC FOR UPDATE/, () => STORED_],
        [MADE, () => (made ? [made] : [])],
        [/FROM salespeople WHERE id IN/, (p) => PEOPLE_.filter((x) => p.includes(x.id))],
      ]));
      vi.mocked(getAccDocument).mockResolvedValue({ ...BN, id: "bn1", lines: [{}] } as never);
    };
    const wrote = () => statements().some((s) => /^(UPDATE|DELETE|INSERT)/.test(s));
    const updates = () => conn.query.mock.calls.filter(([sql]) => String(sql).startsWith("UPDATE acc_documents SET")) as [string, unknown[]][];
    const auditDetail = () => String(vi.mocked(writeAudit).mock.calls[0][1].detail);

    describe("updateTypedBillingNote", () => {
      it("after the note's lock and its lines, the invoice made from it is read UNDER A LOCK (a plain read would see an old snapshot) — only when something changed", async () => {
        editDb(madeRow());
        await updateTypedBillingNote("bn1", { ...SAME, note: "ใหม่" }, actor);
        const order = statements();
        expect(order[0]).toMatch(/FROM acc_documents WHERE id = \? FOR UPDATE$/);
        expect(order[1]).toMatch(/FROM acc_document_lines WHERE documentId = \? ORDER BY sortOrder ASC FOR UPDATE$/);
        expect(order[2]).toMatch(MADE);
        expect(order[2]).toMatch(/LIMIT 1 FOR UPDATE$/);
        expect(conn.query.mock.calls[2][1]).toEqual(["bn1"]);
      });

      it("nothing changed: the invoice is not even read, nothing is written, no line in the history", async () => {
        editDb(madeRow());
        await updateTypedBillingNote("bn1", SAME, actor);
        expect(statements().some((s) => s.includes("relatedDocId"))).toBe(false);
        expect(wrote()).toBe(false);
        expect(writeAudit).not.toHaveBeenCalled();
      });

      it("only the ผู้ขาย and the หมายเหตุ changed: ONE update of just those two columns (and updatedAt) — no totals, no other column, the items never rewritten", async () => {
        editDb(madeRow());
        await updateTypedBillingNote("bn1", { ...SAME, salespersonId: "sp9", note: "เลื่อนนัด" }, actor);
        expect(updates()).toHaveLength(1);
        const [sql, values] = updates()[0];
        expect(sql).toBe("UPDATE acc_documents SET salespersonId = ?, note = ?, updatedAt = ? WHERE id = ?");
        expect([values[0], values[1], values[3]]).toEqual(["sp9", "เลื่อนนัด", "bn1"]);
        expect(values[2]).toEqual(expect.any(String));
        expect(statements().some((s) => s.includes("acc_document_lines") && /^(DELETE|INSERT)/.test(s))).toBe(false);
        expect(allocateDocNo).not.toHaveBeenCalled();
      });

      it("ONE history line with the same words as before and NO 'ยอด' part", async () => {
        editDb(madeRow());
        await updateTypedBillingNote("bn1", { ...SAME, salespersonId: "sp9", note: "เลื่อนนัด" }, actor);
        expect(writeAudit).toHaveBeenCalledTimes(1);
        expect(writeAudit).toHaveBeenCalledWith(conn, expect.objectContaining({ ...actor, action: "doc.update", documentId: "bn1", docNo: "BN2026120001" }));
        expect(auditDetail()).toBe("แก้ไขใบวางบิล · ผู้ขาย Pumin Lomwong → สมหญิง ขายเก่ง · แก้หมายเหตุ");
        expect(auditDetail()).not.toContain("ยอด");
      });

      it("the ผู้ขาย alone, or the หมายเหตุ alone, writes only its own column", async () => {
        editDb(madeRow());
        await updateTypedBillingNote("bn1", { ...SAME, salespersonId: "" }, actor);
        expect(updates()[0][0]).toBe("UPDATE acc_documents SET salespersonId = ?, updatedAt = ? WHERE id = ?");
        expect(updates()[0][1][0]).toBeNull();
        expect(auditDetail()).toBe("แก้ไขใบวางบิล · ผู้ขาย Pumin Lomwong → –");
        vi.mocked(writeAudit).mockClear();
        conn.query.mockClear();
        editDb(madeRow({ status: "draft", docNo: null }));
        await updateTypedBillingNote("bn1", { ...SAME, note: "" }, actor);
        expect(updates()[0][0]).toBe("UPDATE acc_documents SET note = ?, updatedAt = ? WHERE id = ?");
        expect(auditDetail()).toBe("แก้ไขใบวางบิล · แก้หมายเหตุ");
      });

      it("a ผู้ขาย that is not there is still a 400 — nothing written", async () => {
        editDb(madeRow());
        await expect(updateTypedBillingNote("bn1", { ...SAME, salespersonId: "gone" }, actor)).rejects.toMatchObject({
          status: 400, message: "ไม่พบเซลล์ที่เลือก — อาจถูกลบไปแล้ว กรุณาเลือกผู้ขายใหม่",
        });
        expect(wrote()).toBe(false);
      });

      it("anything else changed — the customer, the date, the credit, the price mode, the bill discount, the items — is a 409 with the invoice's number: nothing written, no history", async () => {
        const locked: Record<string, InvoiceInput> = {
          customer: { ...SAME, buyerAddress: "99 ถนนใหม่" },
          date: { ...SAME, issueDate: "2026-12-10" },
          credit: { ...SAME, creditDays: 45 },
          priceMode: { ...SAME, priceMode: "inclusive" },
          discount: { ...SAME, discountSatang: 10000 },
          items: { ...SAME, lines: [ITEMS_[0], { ...ITEMS_[1], qty: 2 }] },
          rate: { ...SAME, lines: [ITEMS_[0], { ...ITEMS_[1], whtPercent: 3 }] },
          description: { ...SAME, lines: [ITEMS_[0], { ...ITEMS_[1], description: "รายละเอียดใหม่" }] },
        };
        for (const [what, input] of Object.entries(locked)) {
          editDb(madeRow());
          await expect(updateTypedBillingNote("bn1", input, actor), what).rejects.toMatchObject({
            status: 409, message: "ใบวางบิลนี้มีใบแจ้งหนี้ INV2026120005 แล้ว — แก้ได้เฉพาะผู้ขายและหมายเหตุ",
          });
        }
        expect(wrote()).toBe(false);
        expect(writeAudit).not.toHaveBeenCalled();
      });

      it("a locked part together with the หมายเหตุ is still refused whole; a draft invoice has no number yet — '(ร่าง)'", async () => {
        editDb(madeRow({ status: "draft", docNo: null }));
        await expect(updateTypedBillingNote("bn1", { ...SAME, creditDays: 60, note: "ใหม่" }, actor)).rejects.toMatchObject({
          status: 409, message: "ใบวางบิลนี้มีใบแจ้งหนี้ (ร่าง) แล้ว — แก้ได้เฉพาะผู้ขายและหมายเหตุ",
        });
        expect(wrote()).toBe(false);
      });

      // The owner (2026-12-15): a note needs the customer's tax id — or the tick — ONLY while its customer part can still change.
      describe("the customer's tax id (v67) is not asked for once the customer part is locked", () => {
        const NEEDED = 'กรุณาใส่เลขประจำตัวผู้เสียภาษีของลูกค้า หรือติ๊ก "ลูกค้าไม่มีเลขผู้เสียภาษี"';
        /** An OLD note: made before v67, with no tax id and no tick. */
        const OLD = { buyerTaxId: "", buyerNoTaxId: 0 };
        const OLD_SAME: InvoiceInput = { ...SAME, buyerTaxId: "", buyerNoTaxId: false };

        it("an invoice made (issued): only the หมายเหตุ changed on an old note with neither — it SAVES, those columns only", async () => {
          editDb(madeRow(), OLD);
          await updateTypedBillingNote("bn1", { ...OLD_SAME, note: "เลื่อนนัด" }, actor);
          expect(updates()).toHaveLength(1);
          expect(updates()[0][0]).toBe("UPDATE acc_documents SET note = ?, updatedAt = ? WHERE id = ?");
          expect(auditDetail()).toBe("แก้ไขใบวางบิล · แก้หมายเหตุ");
        });

        it("an invoice made: only the ผู้ขาย changed — it SAVES (a draft invoice counts too)", async () => {
          editDb(madeRow({ status: "draft", docNo: null }), OLD);
          await updateTypedBillingNote("bn1", { ...OLD_SAME, salespersonId: "sp9" }, actor);
          expect(updates()[0][0]).toBe("UPDATE acc_documents SET salespersonId = ?, updatedAt = ? WHERE id = ?");
          expect(auditDetail()).toBe("แก้ไขใบวางบิล · ผู้ขาย Pumin Lomwong → สมหญิง ขายเก่ง");
        });

        it("an invoice made: a change to the locked part is still the 409 — not the tax-id 400", async () => {
          editDb(madeRow(), OLD);
          await expect(updateTypedBillingNote("bn1", { ...OLD_SAME, buyerAddress: "99 ถนนใหม่" }, actor)).rejects.toMatchObject({
            status: 409, message: "ใบวางบิลนี้มีใบแจ้งหนี้ INV2026120005 แล้ว — แก้ได้เฉพาะผู้ขายและหมายเหตุ",
          });
          expect(wrote()).toBe(false);
        });

        it("NO invoice made, the same old note, only the หมายเหตุ changed: refused with the tax-id words — nothing written", async () => {
          editDb(null, OLD);
          await expect(updateTypedBillingNote("bn1", { ...OLD_SAME, note: "เลื่อนนัด" }, actor)).rejects.toMatchObject({ status: 400, message: NEEDED });
          expect(wrote()).toBe(false);
          expect(writeAudit).not.toHaveBeenCalled();
        });

        it("NO invoice made, with the tick: it saves; with a tax id typed: it saves", async () => {
          editDb(null, OLD);
          await updateTypedBillingNote("bn1", { ...OLD_SAME, buyerNoTaxId: true, note: "เลื่อนนัด" }, actor);
          expect(wrote()).toBe(true);
          conn.query.mockClear();
          vi.mocked(writeAudit).mockClear();
          editDb(null, OLD);
          await updateTypedBillingNote("bn1", { ...OLD_SAME, buyerTaxId: "0107537000114", note: "เลื่อนนัด" }, actor);
          expect(wrote()).toBe(true);
        });
      });

      it("WITHOUT an invoice made from it: everything is open and written as ever — the items, the totals, the history's 'ยอด'", async () => {
        editDb(null);
        await updateTypedBillingNote("bn1", { ...SAME, lines: [ITEMS_[0], { ...ITEMS_[1], qty: 2 }], note: "ใหม่" }, actor);
        expect(updates()).toHaveLength(1);
        expect(updates()[0][0]).toContain("totalSatang = ?");
        expect(conn.query).toHaveBeenCalledWith("DELETE FROM acc_document_lines WHERE documentId = ?", ["bn1"]);
        // 2 × 1,000.00 + 2 × 500.00 = 3,000.00 + VAT 7 % = 3,210.00
        expect(auditDetail()).toBe("แก้ไขใบวางบิล · แก้รายการ · ยอด 2,675.00 → 3,210.00 บาท · แก้หมายเหตุ");
      });
    });

    describe("voidBillingNote", () => {
      const noteDb = (made: Record<string, unknown> | null, live = 0) =>
        conn.query.mockImplementation(router([
          [/SELECT docType, status, docNo FROM acc_documents WHERE id = \? FOR UPDATE/, () => [{ docType: "BN", status: "issued", docNo: "BN2026120001" }]],
          [/COUNT\(\*\) AS n FROM acc_payments WHERE billingNoteId = \?/, () => [{ n: live }]],
          [MADE, () => (made ? [made] : [])],
        ]));

      it("is refused while an invoice made from it stands — 409 with its number; a draft says '(ร่าง)' — nothing written", async () => {
        noteDb(madeRow());
        await expect(voidBillingNote("bn1", "ผิด", actor)).rejects.toMatchObject({
          status: 409, message: "ใบวางบิลนี้มีใบแจ้งหนี้ INV2026120005 — ยกเลิกหรือลบใบแจ้งหนี้นั้นก่อน",
        });
        noteDb(madeRow({ status: "draft", docNo: null }));
        await expect(voidBillingNote("bn1", "ผิด", actor)).rejects.toMatchObject({
          status: 409, message: "ใบวางบิลนี้มีใบแจ้งหนี้ (ร่าง) — ยกเลิกหรือลบใบแจ้งหนี้นั้นก่อน",
        });
        expect(wrote()).toBe(false);
        expect(writeAudit).not.toHaveBeenCalled();
      });

      it("reads it under a lock, after the note's lock and the payments check", async () => {
        noteDb(madeRow());
        await expect(voidBillingNote("bn1", "ผิด", actor)).rejects.toMatchObject({ status: 409 });
        const order = statements();
        expect(order[0]).toMatch(/FROM acc_documents WHERE id = \? FOR UPDATE$/);
        expect(order[1]).toMatch(/COUNT\(\*\) AS n FROM acc_payments WHERE billingNoteId = \?/);
        expect(order[2]).toMatch(MADE);
        expect(order[2]).toMatch(/LIMIT 1 FOR UPDATE$/);
      });

      it("money received against the note is still the first reason", async () => {
        noteDb(madeRow(), 1);
        await expect(voidBillingNote("bn1", "ผิด", actor)).rejects.toMatchObject({ status: 409, message: expect.stringContaining("มีการรับชำระแล้ว") });
      });

      it("with no invoice made from it (or only a voided one — the read leaves void out), it is cancelled as before", async () => {
        noteDb(null);
        vi.mocked(getAccDocument).mockResolvedValue({ ...BN, status: "void" } as never);
        await voidBillingNote("bn1", "ลูกค้าขอวางบิลใหม่", actor);
        expect(statements().some((s) => s.startsWith("UPDATE acc_documents SET status = 'void'"))).toBe(true);
      });
    });

    describe("reading it", () => {
      const DOC_LINES = [
        { id: "l1", sortOrder: 0, lineType: "goods", productId: "p1", name: "เครื่องชั่ง", qty: 2, unit: "เครื่อง", unitPriceSatang: 100000, discountSatang: 0, amountSatang: 200000, isMachine: false, serials: "", warrantyMonths: null, deliveredQty: 0, sourceLineId: "" },
      ];
      const TYPED_NOTE = {
        ...BN, id: "bn1", docNo: "BN2026120001", issueDate: "2026-12-08", dueDate: "2027-01-07", creditDays: 30, salespersonId: "sp1", priceMode: "exclusive", vatRate: 7,
        discountSatang: 0, depositSatang: 0, vatBaseSatang: 250000, vatSatang: 17500, totalSatang: 267500, lines: DOC_LINES,
      };
      const readDb = (made: Record<string, unknown> | null, note: Record<string, unknown> = TYPED_NOTE) => {
        vi.mocked(getAccDocument).mockResolvedValue(note as never);
        vi.mocked(query).mockImplementation(router([
          [/SELECT name FROM salespeople WHERE id = \?/, () => [{ name: "Pumin Lomwong" }]],
          [/SELECT whtPercent FROM companies/, () => [{ whtPercent: "3.00" }]],
          [MADE, () => (made ? [made] : [])],
        ]) as never);
      };

      it("billingNoteDetail with no invoice made from it: madeInvoice is null and it is a statement (แจ้งยอด)", async () => {
        readDb(null);
        const detail = (await billingNoteDetail("bn1"))!;
        expect(detail.madeInvoice).toBeNull();
        expect(detail.billingStatus).toBe("statement");
        expect(detail.outstandingSatang).toBe(0);
      });

      it("the invoice is read with a plain (unlocked) read, newest first, by relatedDocId = the note — never from acc_billing_items", async () => {
        readDb(madeRow());
        await billingNoteDetail("bn1");
        const call = vi.mocked(query).mock.calls.find(([sql]) => MADE.test(String(sql)))!;
        expect(String(call[0])).not.toContain("FOR UPDATE");
        expect(String(call[0])).toMatch(/ORDER BY createdAt DESC LIMIT 1$/);
        expect(call[1]).toEqual(["bn1"]);
        expect(vi.mocked(query).mock.calls.some(([sql]) => String(sql).includes("acc_billing_items"))).toBe(false);
      });

      it("a DRAFT invoice: madeInvoice is there (no number, nothing owed yet) — the note is still แจ้งยอด", async () => {
        readDb(madeRow({ status: "draft", docNo: null }));
        const detail = (await billingNoteDetail("bn1"))!;
        expect(detail.madeInvoice).toEqual({ id: "inv1", docNo: null, status: "draft", totalSatang: 267500, paidSatang: 0, outstandingSatang: 0 });
        expect(detail.billingStatus).toBe("statement");
      });

      it("an ISSUED invoice unpaid → รอชำระ (open), owing all of it", async () => {
        readDb(madeRow());
        const detail = (await billingNoteDetail("bn1"))!;
        expect(detail.madeInvoice).toEqual({ id: "inv1", docNo: "INV2026120005", status: "issued", totalSatang: 267500, paidSatang: 0, outstandingSatang: 267500 });
        expect(detail.billingStatus).toBe("open");
      });

      it("part paid → ชำระบางส่วน (partial); all paid → ชำระครบ (paid)", async () => {
        readDb(madeRow({ paidSatang: 100000 }));
        let detail = (await billingNoteDetail("bn1"))!;
        expect([detail.billingStatus, detail.madeInvoice!.outstandingSatang]).toEqual(["partial", 167500]);
        readDb(madeRow({ paidSatang: 267500 }));
        detail = (await billingNoteDetail("bn1"))!;
        expect([detail.billingStatus, detail.madeInvoice!.outstandingSatang]).toEqual(["paid", 0]);
      });

      it("its total is NET of its credit notes — what it comes to now", async () => {
        readDb(madeRow({ creditedSatang: 67500 }));
        const detail = (await billingNoteDetail("bn1"))!;
        expect(detail.madeInvoice).toMatchObject({ totalSatang: 200000, outstandingSatang: 200000 });
        readDb(madeRow({ creditedSatang: 67500, paidSatang: 200000 }));
        expect((await billingNoteDetail("bn1"))!.billingStatus).toBe("paid");
      });

      it("its debit notes (v64) are ADDED — what it comes to now: paid in full but for a debit note of 267.50 it is not paid, and owes that", async () => {
        readDb(madeRow({ debitedSatang: 26750, paidSatang: 267500 }));
        const detail = (await billingNoteDetail("bn1"))!;
        expect(detail.madeInvoice).toMatchObject({ totalSatang: 294250, paidSatang: 267500, outstandingSatang: 26750 });
        expect(detail.billingStatus).toBe("partial");
        // Paid up to the debit note too: paid.
        readDb(madeRow({ debitedSatang: 26750, paidSatang: 294250 }));
        expect((await billingNoteDetail("bn1"))!.billingStatus).toBe("paid");
      });

      it("a credit note and a debit note together: 2,675.00 − 675.00 + 267.50 = 2,267.50, less 2,000.00 paid owes 267.50", async () => {
        readDb(madeRow({ creditedSatang: 67500, debitedSatang: 26750, paidSatang: 200000 }));
        const detail = (await billingNoteDetail("bn1"))!;
        expect(detail.madeInvoice).toMatchObject({ totalSatang: 226750, paidSatang: 200000, outstandingSatang: 26750 });
        expect(detail.billingStatus).toBe("partial");
      });

      it("the invoice made from it is read with its debit notes' sum beside its credit notes'", async () => {
        readDb(madeRow());
        await billingNoteDetail("bn1");
        const call = vi.mocked(query).mock.calls.find(([sql]) => MADE.test(String(sql)))!;
        expect(String(call[0]).split("FROM acc_documents")[0]).toMatch(/creditedSatang, debitedSatang|debitedSatang, creditedSatang/);
      });

      it("a cancelled note stays ยกเลิก; the note still owes and has received nothing itself (money goes through the invoice)", async () => {
        readDb(madeRow({ paidSatang: 267500 }), { ...TYPED_NOTE, status: "void" });
        const detail = (await billingNoteDetail("bn1"))!;
        expect(detail.billingStatus).toBe("cancelled");
        expect([detail.invoices, detail.outstandingSatang, detail.receivedSatang, detail.payments]).toEqual([[], 0, 0, []]);
      });

      it("a note of invoices: madeInvoice is null and the invoice read is not even made", async () => {
        vi.mocked(getAccDocument).mockResolvedValue({ ...BN, lines: [] } as never);
        vi.mocked(query).mockImplementation(router([
          [/SELECT invoiceId, amountSatang FROM acc_billing_items WHERE billingNoteId = \?/, () => [{ invoiceId: "A", amountSatang: 107000 }]],
          [/SELECT id, docNo, status, issueDate, dueDate, isTaxInvoice, totalSatang, vatSatang, vatBaseSatang, paidSatang, creditedSatang, creditedVatSatang, debitedSatang, debitedVatSatang\s+FROM acc_documents WHERE id IN/, () => [INV_ROWS[0]]],
        ]) as never);
        const detail = (await billingNoteDetail("bn1"))!;
        expect(detail.madeInvoice).toBeNull();
        expect(vi.mocked(query).mock.calls.some(([sql]) => MADE.test(String(sql)))).toBe(false);
      });

      it("listBillingNotes: a typed note's status and outstanding follow its ISSUED invoice — ONE extra read for the typed notes of the page", async () => {
        const TYPED_ROW = (id: string, docNo: string) => ({ ...BN, id, docNo, totalSatang: 267500 });
        vi.mocked(query).mockImplementation(router([
          [/FROM acc_documents WHERE docType = 'BN'/, () => [BN, TYPED_ROW("bn2", "BN2026120001"), TYPED_ROW("bn3", "BN2026120002"), TYPED_ROW("bn4", "BN2026120003"), TYPED_ROW("bn5", "BN2026120004")]],
          [/FROM acc_billing_items bi JOIN acc_documents i/, () => [{ billingNoteId: "bn1", invoiceId: "A", amountSatang: 107000, totalSatang: 107000, paidSatang: 0, status: "issued" }]],
          [/COUNT\(\*\) AS n FROM acc_document_lines WHERE documentId IN/, () => [{ documentId: "bn2", n: 2 }, { documentId: "bn3", n: 2 }, { documentId: "bn4", n: 1 }, { documentId: "bn5", n: 1 }]],
          [/FROM acc_documents WHERE docType = 'INV' AND status = 'issued' AND relatedDocId IN/, () => [
            { relatedDocId: "bn2", totalSatang: 267500, paidSatang: 0 },
            { relatedDocId: "bn3", totalSatang: 267500, paidSatang: 100000 },
            { relatedDocId: "bn4", totalSatang: 267500, paidSatang: 267500 },
          ]],
        ]) as never);
        const rows = await listBillingNotes({});
        const byId = Object.fromEntries(rows.map((r) => [r.id, r]));
        expect(byId.bn1).toMatchObject({ kind: "invoices", billingStatus: "open", outstandingSatang: 107000, invoiceCount: 1 });
        expect(byId.bn2).toMatchObject({ kind: "items", billingStatus: "open", outstandingSatang: 267500, invoiceCount: 0 });
        expect(byId.bn3).toMatchObject({ kind: "items", billingStatus: "partial", outstandingSatang: 167500 });
        expect(byId.bn4).toMatchObject({ kind: "items", billingStatus: "paid", outstandingSatang: 0 });
        // No issued invoice (none made, or only a draft): a statement, owing nothing.
        expect(byId.bn5).toMatchObject({ kind: "items", billingStatus: "statement", outstandingSatang: 0 });
        const reads = vi.mocked(query).mock.calls.filter(([sql]) => String(sql).includes("relatedDocId IN"));
        expect(reads).toHaveLength(1);
        expect(String(reads[0][0])).toContain(`${netTotalSql()} AS totalSatang`);
        // Only the typed notes of the page — the note of invoices is not asked about.
        expect(reads[0][1]).toEqual(["bn2", "bn3", "bn4", "bn5"]);
      });

      it("listBillingNotes: a cancelled typed note is ยกเลิก whatever its invoice is", async () => {
        vi.mocked(query).mockImplementation(router([
          [/FROM acc_documents WHERE docType = 'BN'/, () => [{ ...BN, id: "bn2", status: "void" }]],
          [/COUNT\(\*\) AS n FROM acc_document_lines WHERE documentId IN/, () => [{ documentId: "bn2", n: 1 }]],
          [/relatedDocId IN/, () => [{ relatedDocId: "bn2", totalSatang: 267500, paidSatang: 267500 }]],
        ]) as never);
        const [row] = await listBillingNotes({});
        expect(row.billingStatus).toBe("cancelled");
      });

      it("listBillingNotes: with no typed note on the page the extra read is not made", async () => {
        vi.mocked(query).mockImplementation(router([
          [/FROM acc_documents WHERE docType = 'BN'/, () => [BN]],
          [/FROM acc_billing_items bi JOIN acc_documents i/, () => [{ billingNoteId: "bn1", invoiceId: "A", amountSatang: 107000, totalSatang: 107000, paidSatang: 0, status: "issued" }]],
        ]) as never);
        await listBillingNotes({});
        expect(vi.mocked(query).mock.calls.some(([sql]) => String(sql).includes("relatedDocId IN"))).toBe(false);
      });
    });
  });

  describe("no money can be received against it", () => {
    it("recordBillingPayment: 409 'รับชำระไม่ได้ — ออกใบแจ้งหนี้แล้วรับชำระที่ใบแจ้งหนี้' before anything is checked or written", async () => {
      vi.mocked(getAccDocument).mockResolvedValue({ ...BN, lines: [{ lineType: "goods", name: "x", qty: 1, unit: "", unitPriceSatang: 100, discountSatang: 0, amountSatang: 100 }] } as never);
      vi.mocked(query).mockImplementation(router([]) as never);
      await expect(recordBillingPayment("bn1", PAY, actor)).rejects.toMatchObject({
        status: 409, message: "ใบวางบิลแบบพิมพ์รายการเองรับชำระไม่ได้ — ออกใบแจ้งหนี้แล้วรับชำระที่ใบแจ้งหนี้",
      });
      // Even an amount the rules would refuse gets this answer first.
      await expect(recordBillingPayment("bn1", { ...PAY, amountSatang: 0 }, actor)).rejects.toMatchObject({ status: 409, message: expect.stringContaining("รับชำระไม่ได้") });
      expect(withTransaction).not.toHaveBeenCalled();
      expect(conn.query).not.toHaveBeenCalled();
      expect(allocateDocNo).not.toHaveBeenCalled();
      expect(writeAudit).not.toHaveBeenCalled();
    });
  });
});

// ── Debit notes (v64, the owner 2026-12-11): a debit note is ADDED to the original invoice ──────────────────────
// What an invoice comes to is total − credited + debited, and a billing note works out what its invoices owe, what
// each comes to, its VAT and its services from that. Nothing can issue a debit note yet, so on real data every
// figure is what it was; each place must be right the moment one exists.
describe("a billing note counts an invoice's debit notes (v64)", () => {
  /** Goods of 10,700.00 (VAT 700.00). */
  const BIG = { ...INV_ROWS[0], totalSatang: 1070000, vatSatang: 70000, vatBaseSatang: 1000000 };
  /** Paid in full, then given a debit note of 1,070.00 (VAT 70.00): it owes that again. */
  const DEBITED = { ...BIG, paidSatang: 1070000, debitedSatang: 107000, debitedVatSatang: 7000 };
  /** A credit note of 535.00 (VAT 35.00) and a debit note of 1,070.00 (VAT 70.00), 10,000.00 paid: owes 1,235.00. */
  const BOTH = { ...BIG, paidSatang: 1000000, creditedSatang: 53500, creditedVatSatang: 3500, debitedSatang: 107000, debitedVatSatang: 7000 };
  /** What a SELECT reads — the column list, before its FROM. */
  const columnsOf = (sql: unknown) => String(sql).split(/\sFROM\s/)[0];
  const INPUT = { companyId: "co1", buyerName: "", invoiceIds: ["A", "B"], issueDate: "2026-11-19", creditDays: 11, note: "" };

  describe("openInvoicesFor", () => {
    it("asks which invoices still owe by the ONE net form (total − credit notes + debit notes) — never the old 'paid + credited < total'", async () => {
      vi.mocked(query).mockImplementation(router([]) as never);
      await openInvoicesFor({ companyId: "co1", buyerName: "" });
      const sql = String(vi.mocked(query).mock.calls[0][0]);
      expect(sql).toContain(owingSql());
      expect(sql).not.toContain("paidSatang + creditedSatang");
      expect(columnsOf(sql)).toContain("debitedSatang");
    });

    it("an invoice paid in full whose debit note is unpaid is on the list, owing the debit note: 1,070.00", async () => {
      vi.mocked(query).mockImplementation(router([[/FROM acc_documents\s+WHERE docType = 'INV' AND status = 'issued'/, () => [{ ...DEBITED, id: "A" }]]]) as never);
      const [row] = await openInvoicesFor({ companyId: "co1", buyerName: "" });
      expect([row.id, row.paidSatang, row.outstandingSatang]).toEqual(["A", 1070000, 107000]);
    });

    it("with a credit note too: 10,700.00 − 535.00 + 1,070.00 − 10,000.00 = 1,235.00", async () => {
      vi.mocked(query).mockImplementation(router([[/FROM acc_documents\s+WHERE docType = 'INV' AND status = 'issued'/, () => [{ ...BOTH, id: "A" }]]]) as never);
      const [row] = await openInvoicesFor({ companyId: "co1", buyerName: "" });
      expect(row.outstandingSatang).toBe(123500);
    });

    it("the note being edited: its own invoices are read with their debit sums too, so one a debit note made owe again shows what it owes", async () => {
      vi.mocked(query).mockImplementation(router([
        [/FROM acc_documents\s+WHERE docType = 'INV' AND status = 'issued'/, () => []],
        [/JOIN acc_documents i ON i\.id = bi\.invoiceId/, () => [{ ...DEBITED, id: "A", invoiceId: "A", amountSatang: 1070000 }]],
      ]) as never);
      const rows = await openInvoicesFor({ companyId: "co1", buyerName: "" }, "bn1");
      expect(rows.map((r) => [r.id, r.outstandingSatang, r.billedOnThisNoteSatang])).toEqual([["A", 107000, 1070000]]);
      const items = vi.mocked(query).mock.calls.find(([sql]) => String(sql).includes("JOIN acc_documents i ON i.id = bi.invoiceId"))!;
      expect(columnsOf(items[0])).toContain("i.debitedSatang");
    });
  });

  describe("createBillingNote", () => {
    const lockedDb = (rows: Record<string, unknown>[]) => conn.query.mockImplementation(router([[/FROM acc_documents WHERE id IN \(\?, \?\) FOR UPDATE/, () => rows]]));
    const billedAt = () => {
      const items = conn.query.mock.calls.find(([sql]) => String(sql).startsWith("INSERT INTO acc_billing_items"))!;
      return (items[1] as unknown[]).filter((_, i) => i % 5 >= 2);
    };

    it("reads each invoice's debit sum under its lock — and an invoice paid in full but for a debit note is NOT 'ชำระครบแล้ว': it is billed at the debit note's 1,070.00", async () => {
      lockedDb([{ ...DEBITED, id: "A" }, INV_ROWS[1]]);
      vi.mocked(getAccDocument).mockResolvedValue(BN as never);
      await createBillingNote(INPUT, actor);
      expect(columnsOf(statements()[0])).toContain("debitedSatang");
      expect(billedAt()).toEqual(["A", 0, 107000, "B", 1, 53500]);
      expect(inserts("acc_documents")[0]("totalSatang")).toBe(107000 + 53500);
    });

    it("with a credit note too, it is billed at 1,235.00", async () => {
      lockedDb([{ ...BOTH, id: "A" }, INV_ROWS[1]]);
      vi.mocked(getAccDocument).mockResolvedValue(BN as never);
      await createBillingNote(INPUT, actor);
      expect(billedAt()).toEqual(["A", 0, 123500, "B", 1, 53500]);
    });

    it("one paid in full with no debit note is still refused — and so is one paid in full that a credit note and a debit note left even", async () => {
      lockedDb([{ ...BIG, id: "A", paidSatang: 1070000 }, INV_ROWS[1]]);
      await expect(createBillingNote(INPUT, actor)).rejects.toMatchObject({ status: 409, message: expect.stringContaining("ชำระครบแล้ว") });
      // 10,700.00 − 535.00 + 1,070.00 = 11,235.00 paid in full.
      lockedDb([{ ...BOTH, id: "A", paidSatang: 1123500 }, INV_ROWS[1]]);
      await expect(createBillingNote(INPUT, actor)).rejects.toMatchObject({ status: 409, message: expect.stringContaining("ชำระครบแล้ว") });
      expect(allocateDocNo).not.toHaveBeenCalled();
    });
  });

  describe("listBillingNotes", () => {
    it("reads its invoices' totals by the net form (credit notes off, debit notes on) — so an invoice paid but for a debit note is not 'paid'", async () => {
      vi.mocked(query).mockImplementation(router([
        [/FROM acc_documents WHERE docType = 'BN'/, () => [BN]],
        [/FROM acc_billing_items bi JOIN acc_documents i/, () => [{ billingNoteId: "bn1", invoiceId: "A", amountSatang: 107000, totalSatang: 117700, paidSatang: 107000, status: "issued" }]],
      ]) as never);
      const [row] = await listBillingNotes({});
      expect(row).toMatchObject({ billingStatus: "partial", outstandingSatang: 10700 });
      const sql = vi.mocked(query).mock.calls.map(([s]) => String(s)).find((s) => s.includes("FROM acc_billing_items bi JOIN acc_documents i"))!;
      expect(sql).toContain(`${netTotalSql("i.")} AS totalSatang`);
      // Not the old form, which stopped at the credit notes.
      expect(sql).not.toContain("i.creditedSatang AS totalSatang");
    });
  });

  describe("billingNoteDetail — each billed invoice as it stands now", () => {
    /** A: goods 1,070.00 paid, a debit note of 107.00 (VAT 7.00). B: services 500.00, a debit note of 53.50 (VAT 3.50) — 10% on each. */
    const ROWS = [
      { ...INV_ROWS[0], paidSatang: 107000, debitedSatang: 10700, debitedVatSatang: 700 },
      { ...INV_ROWS[1], debitedSatang: 5350, debitedVatSatang: 350 },
    ];
    const PAPERS = [
      { id: "A", priceMode: "exclusive", vatRate: "7.00", discountSatang: 0, depositSatang: 0, vatBaseSatang: 100000, vatSatang: 7000, totalSatang: 107000, creditedSatang: 0, debitedSatang: 10700 },
      { id: "B", priceMode: "exclusive", vatRate: "7.00", discountSatang: 0, depositSatang: 0, vatBaseSatang: 50000, vatSatang: 3500, totalSatang: 53500, creditedSatang: 0, debitedSatang: 5350 },
    ];
    // Step 3.2b: the debit notes themselves are read now — A's is of goods, B's of services — and both were issued BEFORE the
    // note was made (the `GROUP BY` read), so the paper carries them whole.
    const DN_DOCS = [
      { id: "dnA", relatedDocId: "A", totalSatang: 10700, vatBaseSatang: 10000 },
      { id: "dnB", relatedDocId: "B", totalSatang: 5350, vatBaseSatang: 5000 },
    ];
    const DN_LINES = [
      { documentId: "dnA", lineType: "goods", amountSatang: 10000 },
      { documentId: "dnB", lineType: "service", amountSatang: 5000 },
    ];
    const detailDb = (rows: Record<string, unknown>[] = ROWS) => {
      vi.mocked(getAccDocument).mockResolvedValue(BN as never);
      vi.mocked(query).mockImplementation(router([
        [/SELECT invoiceId, amountSatang FROM acc_billing_items WHERE billingNoteId = \?/, () => [{ invoiceId: "A", amountSatang: 107000 }, { invoiceId: "B", amountSatang: 53500 }]],
        [/SELECT id, docNo, status, issueDate, dueDate, isTaxInvoice, totalSatang, vatSatang, vatBaseSatang, paidSatang, creditedSatang, creditedVatSatang, debitedSatang, debitedVatSatang\s+FROM acc_documents WHERE id IN/, () => rows],
        [/GROUP BY relatedDocId/, () => [{ relatedDocId: "A", t: 10700 }, { relatedDocId: "B", t: 5350 }]],
        [/docType = 'DN' AND status = 'issued'/, () => DN_DOCS],
        [/SELECT documentId, lineType, amountSatang FROM acc_document_lines/, (params) => (params.includes("dnA") ? DN_LINES : LINES)],
        [/SELECT id, priceMode, vatRate, discountSatang, depositSatang, vatBaseSatang, vatSatang, totalSatang, creditedSatang, debitedSatang FROM acc_documents WHERE id IN/, () => PAPERS],
        [/SELECT whtPercent FROM companies/, () => [{ whtPercent: "3.00" }]],
      ]) as never);
    };

    it("an invoice's total and VAT are the net ones — credit notes off, debit notes ON — and what it owes is that less what was paid", async () => {
      detailDb();
      const detail = (await billingNoteDetail("bn1"))!;
      const [a, b] = detail.invoices;
      expect([a.totalSatang, a.vatSatang, a.paidSatang, a.outstandingSatang]).toEqual([117700, 7700, 107000, 10700]);
      expect([b.totalSatang, b.vatSatang, b.paidSatang, b.outstandingSatang]).toEqual([58850, 3850, 0, 58850]);
      expect(detail.outstandingSatang).toBe(10700 + 58850);
    });

    it("its services grow with it, in proportion — as they shrink after a credit note: 500.00 of 535.00 becomes 550.00 of 588.50", async () => {
      detailDb();
      const [a, b] = (await billingNoteDetail("bn1"))!.invoices;
      expect([a.serviceBaseSatang, b.serviceBaseSatang]).toEqual([0, 55000]);
    });

    it("a credit note and a debit note together: the VAT and the owing are both net", async () => {
      detailDb([{ ...INV_ROWS[0], paidSatang: 100000, creditedSatang: 10700, creditedVatSatang: 700, debitedSatang: 5350, debitedVatSatang: 350 }, INV_ROWS[1]]);
      const [a] = (await billingNoteDetail("bn1"))!.invoices;
      // 1,070.00 − 107.00 + 53.50 = 1,016.50, VAT 70.00 − 7.00 + 3.50 = 66.50; 1,000.00 paid.
      expect([a.totalSatang, a.vatSatang, a.outstandingSatang]).toEqual([101650, 6650, 1650]);
    });

    it("the note is not 'paid' while a debit note is unpaid — a note whose invoices are all paid up is", async () => {
      detailDb();
      expect((await billingNoteDetail("bn1"))!.billingStatus).toBe("partial");
      detailDb([{ ...INV_ROWS[0], paidSatang: 117700, debitedSatang: 10700, debitedVatSatang: 700 }, { ...INV_ROWS[1], paidSatang: 58850, debitedSatang: 5350, debitedVatSatang: 350 }]);
      expect((await billingNoteDetail("bn1"))!.billingStatus).toBe("paid");
    });

    it("the paper reads each invoice's debit sum and carries it — its 'บวกเพิ่มหนี้' row", async () => {
      detailDb();
      const [a, b] = (await billingNoteDetail("bn1"))!.invoices;
      expect([a.paper.debitedSatang, b.paper.debitedSatang]).toEqual([10700, 5350]);
      const sql = vi.mocked(query).mock.calls.map(([s]) => String(s)).find((s) => s.includes("priceMode, vatRate"))!;
      expect(columnsOf(sql)).toContain("debitedSatang");
    });

    it("an invoice with no debit note carries 0 on its paper (an old answer, a fixture without the column)", async () => {
      vi.mocked(getAccDocument).mockResolvedValue(BN as never);
      vi.mocked(query).mockImplementation(router([
        [/SELECT invoiceId, amountSatang FROM acc_billing_items WHERE billingNoteId = \?/, () => [{ invoiceId: "A", amountSatang: 107000 }]],
        [/SELECT id, priceMode, vatRate/, () => [{ id: "A", priceMode: "exclusive", vatRate: "7.00", discountSatang: 0, depositSatang: 0, vatBaseSatang: 100000, vatSatang: 7000, totalSatang: 107000, creditedSatang: 0 }]],
        [/FROM acc_documents WHERE id IN/, () => [INV_ROWS[0]]],
        [/SELECT documentId, lineType, amountSatang FROM acc_document_lines/, () => LINES],
      ]) as never);
      const [a] = (await billingNoteDetail("bn1"))!.invoices;
      expect(a.paper.debitedSatang).toBe(0);
    });
  });

  describe("recordBillingPayment", () => {
    /** A (goods 1,070.00 + debit note 107.00 → 1,177.00) and B (services 535.00), nothing paid. */
    const A = { ...INV_ROWS[0], debitedSatang: 10700, debitedVatSatang: 700 };
    const noteDb = () => {
      const common: Handler[] = [
        [/SELECT invoiceId, amountSatang FROM acc_billing_items WHERE billingNoteId = \?/, () => [{ invoiceId: "A", amountSatang: 107000 }, { invoiceId: "B", amountSatang: 53500 }]],
        [/SELECT id, docNo, status, issueDate, dueDate, isTaxInvoice, totalSatang, vatSatang, vatBaseSatang, paidSatang, creditedSatang, creditedVatSatang, debitedSatang, debitedVatSatang\s+FROM acc_documents WHERE id IN/, () => [A, INV_ROWS[1]]],
        [/SELECT documentId, lineType, amountSatang FROM acc_document_lines/, () => LINES],
      ];
      vi.mocked(getAccDocument).mockResolvedValue(BN as never);
      vi.mocked(query).mockImplementation(router([...common, [/SELECT whtPercent FROM companies/, () => [{ whtPercent: "3.00" }]]]) as never);
      conn.query.mockImplementation(router([
        [/SELECT status FROM acc_documents WHERE id = \? FOR UPDATE/, () => [{ status: "issued" }]],
        ...common,
        [/COALESCE\(SUM\(amountSatang\), 0\) AS paid/, () => [{ paid: 0 }]],
        [/SELECT salesRecordId FROM acc_documents WHERE id = \?/, (p) => [{ salesRecordId: `sale-${p[0]}` }]],
      ]));
    };
    const FULL = { ...PAY, amountSatang: 117700 + 53500, whtSatang: 0 };

    it("takes what the invoices owe WITH the debit note — 1,177.00 + 535.00 — and spreads it, each receipt declaring the VAT left on it (A: 77.00)", async () => {
      noteDb();
      await recordBillingPayment("bn1", FULL, actor);
      const [goods, services] = inserts("acc_documents");
      expect([goods("totalSatang"), goods("vatSatang"), services("totalSatang"), services("vatSatang")]).toEqual([117700, 7700, 53500, 3500]);
      expect(inserts("acc_payments").map((p) => [p("documentId"), p("amountSatang"), p("vatSatang")])).toEqual([["A", 117700, 7700], ["B", 53500, 3500]]);
    });

    it("refuses one satang more than they owe", async () => {
      noteDb();
      await expect(recordBillingPayment("bn1", { ...FULL, amountSatang: FULL.amountSatang + 1 }, actor)).rejects.toMatchObject({ status: 400 });
      expect(withTransaction).not.toHaveBeenCalled();
    });
  });
});

// ── Debit notes, step 3.2b (v64): the billing note's paper, and the withholding's pool ─────────────────────────────
// (1) A debit note issued AFTER a note was made must not be printed as "บวกเพิ่มหนี้" and then taken straight off as
//     "หักรับชำระแล้ว" — money nobody received. The paper shows the debit notes issued BEFORE the note (`createdAt`), or
//     more where the note billed more than the invoice came to without them; its services are scaled to that, so the
//     paper's withholding is what the payment dialog offers.
// (2) The withholding's pool of an invoice is the invoice and its issued debit notes: the DN's service lines count.
describe("a billing note and the debit notes issued around it (step 3.2b)", () => {
  const CREATED = "2026-12-05T03:00:00.000Z";
  const NOTE = { ...BN, createdAt: CREATED };
  const A_DEBIT = { ...INV_ROWS[0], debitedSatang: 10700, debitedVatSatang: 700 };
  const B_DEBIT = { ...INV_ROWS[1], debitedSatang: 5350, debitedVatSatang: 350 };
  const paperRow = (id: string, over: Record<string, unknown> = {}) => ({
    id, priceMode: "exclusive", vatRate: "7.00", discountSatang: 0, depositSatang: 0,
    ...(id === "A" ? { vatBaseSatang: 100000, vatSatang: 7000, totalSatang: 107000 } : { vatBaseSatang: 50000, vatSatang: 3500, totalSatang: 53500 }),
    creditedSatang: 0, ...over,
  });
  type Dn = { id: string; relatedDocId: string; totalSatang: number; vatBaseSatang: number; lines: { lineType: string; amountSatang: number }[] };
  /** A debit note of 100.00 + VAT 7.00 on A (goods) — of services; and one of 50.00 + VAT 3.50 on B (services) — of goods or services. */
  const DN_A_SERVICES: Dn = { id: "dnA", relatedDocId: "A", totalSatang: 10700, vatBaseSatang: 10000, lines: [{ lineType: "service", amountSatang: 10000 }] };
  const DN_A_GOODS: Dn = { id: "dnA", relatedDocId: "A", totalSatang: 10700, vatBaseSatang: 10000, lines: [{ lineType: "goods", amountSatang: 10000 }] };
  const DN_B_GOODS: Dn = { id: "dnB", relatedDocId: "B", totalSatang: 5350, vatBaseSatang: 5000, lines: [{ lineType: "goods", amountSatang: 5000 }] };
  const DN_B_SERVICES: Dn = { id: "dnB", relatedDocId: "B", totalSatang: 5350, vatBaseSatang: 5000, lines: [{ lineType: "service", amountSatang: 5000 }] };

  interface Scenario {
    rows: Record<string, unknown>[];
    papers: Record<string, unknown>[];
    /** What each invoice owed when billed — the note's items. */
    billed: Record<string, number>;
    dns?: Dn[];
    /** The debit notes issued BEFORE the note was made — what the GROUP BY read answers. */
    before?: Record<string, number>;
  }
  /** The handlers both the plain reads and the transaction answer: the note's items, the invoices, their lines, the debit notes. */
  const commonHandlers = (o: Scenario): Handler[] => {
    const dns = o.dns ?? [];
    const lineRows = [...LINES, ...dns.flatMap((d) => d.lines.map((l) => ({ documentId: d.id, ...l })))];
    return [
      [/SELECT invoiceId, amountSatang FROM acc_billing_items WHERE billingNoteId = \?/, () => Object.entries(o.billed).map(([invoiceId, amountSatang]) => ({ invoiceId, amountSatang }))],
      [/SELECT id, docNo, status, issueDate, dueDate, isTaxInvoice, totalSatang, vatSatang, vatBaseSatang, paidSatang, creditedSatang, creditedVatSatang, debitedSatang, debitedVatSatang\s+FROM acc_documents WHERE id IN/, () => o.rows],
      [/GROUP BY relatedDocId/, () => Object.entries(o.before ?? {}).map(([relatedDocId, t]) => ({ relatedDocId, t }))],
      [/docType = 'DN' AND status = 'issued'/, (params) => dns.filter((d) => params.includes(d.relatedDocId)).map((d) => ({ id: d.id, relatedDocId: d.relatedDocId, totalSatang: d.totalSatang, vatBaseSatang: d.vatBaseSatang }))],
      [/SELECT documentId, lineType, amountSatang FROM acc_document_lines/, (params) => lineRows.filter((l) => params.includes(l.documentId))],
      [/SELECT id, priceMode, vatRate, discountSatang, depositSatang, vatBaseSatang, vatSatang, totalSatang, creditedSatang, debitedSatang FROM acc_documents WHERE id IN/, () => o.papers],
      [/SELECT whtPercent FROM companies/, () => [{ whtPercent: "3.00" }]],
    ];
  };
  const detailOf = async (o: Scenario) => {
    vi.mocked(getAccDocument).mockResolvedValue(NOTE as never);
    vi.mocked(query).mockImplementation(router(commonHandlers(o)) as never);
    return (await billingNoteDetail("bn1"))!;
  };
  const plainSqls = () => vi.mocked(query).mock.calls.map(([sql]) => String(sql));
  const beforeCall = () => vi.mocked(query).mock.calls.filter(([sql]) => String(sql).includes("GROUP BY relatedDocId"));
  const poolCalls = () => vi.mocked(query).mock.calls.filter(([sql]) => /docType = 'DN' AND status = 'issued'/.test(String(sql)) && !String(sql).includes("GROUP BY"));
  /** The figures the page prints on the paper, as the page builds them (`paper.serviceBaseSatang ?? the invoice's own`). */
  const paperFigures = (detail: NonNullable<Awaited<ReturnType<typeof billingNoteDetail>>>, whtPercent: number) =>
    billingPaperFigures(
      detail.invoices.map((i) => ({ ...i.paper, id: i.id, docNo: i.docNo, issueDate: i.issueDate, billedSatang: i.billedSatang, serviceBaseSatang: i.paper.serviceBaseSatang ?? i.serviceBaseSatang })),
      whtPercent
    );

  describe("the paper's debit notes (paperDebitedSatang)", () => {
    // Worked case 1, as the database would have it: A comes to 1,070.00; 535.00 was received before the note, so the
    // note billed 535.00; a debit note of 107.00 was issued AFTER the note was made.
    const CASE1: Scenario = { rows: [{ ...A_DEBIT, paidSatang: 53500 }], papers: [paperRow("A", { debitedSatang: 10700 })], billed: { A: 53500 }, dns: [DN_A_GOODS], before: {} };

    it("case 1 — a note made BEFORE the debit note: the paper shows none of it, and the 535.00 'earlier' is only what was really received", async () => {
      const detail = await detailOf(CASE1);
      expect(detail.invoices[0].paper.debitedSatang).toBe(0);
      const f = paperFigures(detail, 0);
      expect(f.rows.some((r) => r.key === "debited")).toBe(false);
      expect([f.earlierSatang, f.payableSatang]).toEqual([53500, 53500]);
      // The money side is untouched: the invoice still owes the debit note too, and the note still outstanding on it.
      expect([detail.invoices[0].totalSatang, detail.invoices[0].outstandingSatang]).toEqual([117700, 64200]);
    });

    it("case 2 — a note made AFTER the debit note: it is shown (and asked for with the invoice)", async () => {
      const detail = await detailOf({ ...CASE1, rows: [A_DEBIT], billed: { A: 117700 }, before: { A: 10700 } });
      expect(detail.invoices[0].paper.debitedSatang).toBe(10700);
      const f = paperFigures(detail, 0);
      expect(f.rows.find((r) => r.key === "debited")?.amountSatang).toBe(10700);
      expect(f.rows.some((r) => r.key === "earlier")).toBe(false);
      expect(f.payableSatang).toBe(117700);
    });

    it("case 3 — made before the debit note, nothing paid, billed 1,070.00: shows nothing", async () => {
      const detail = await detailOf({ ...CASE1, rows: [A_DEBIT], billed: { A: 107000 }, before: {} });
      expect(detail.invoices[0].paper.debitedSatang).toBe(0);
      expect(paperFigures(detail, 0).payableSatang).toBe(107000);
    });

    it("case 4 — an invoice put on the note by an EDIT after the debit note (billed 1,177.00, no earlier debit note): shows it, the paper never asks for less than was billed", async () => {
      const detail = await detailOf({ ...CASE1, rows: [A_DEBIT], billed: { A: 117700 }, before: {} });
      expect(detail.invoices[0].paper.debitedSatang).toBe(10700);
      expect(paperFigures(detail, 0).payableSatang).toBe(117700);
    });

    it("with a credit note in the mix: billed is measured against total − credited", async () => {
      // A: 1,070.00 − 107.00 credited = 963.00; a debit note of 107.00 issued after the note, which billed the 963.00.
      const rows = [{ ...A_DEBIT, creditedSatang: 10700, creditedVatSatang: 700 }];
      const papers = [paperRow("A", { creditedSatang: 10700, debitedSatang: 10700 })];
      const detail = await detailOf({ rows, papers, billed: { A: 96300 }, dns: [DN_A_GOODS], before: {} });
      expect(detail.invoices[0].paper.debitedSatang).toBe(0);
      const f = paperFigures(detail, 0);
      expect([f.creditedSatang, f.debitedSatang, f.earlierSatang, f.payableSatang]).toEqual([10700, 0, 0, 96300]);
    });

    it("asks for the debit notes issued BEFORE the note's createdAt — issued ones only — in ONE read for every invoice that has one", async () => {
      await detailOf({
        rows: [A_DEBIT, B_DEBIT], papers: [paperRow("A", { debitedSatang: 10700 }), paperRow("B", { debitedSatang: 5350 })],
        billed: { A: 107000, B: 53500 }, dns: [DN_A_GOODS, DN_B_GOODS], before: { A: 10700 },
      });
      const calls = beforeCall();
      expect(calls).toHaveLength(1);
      const [sql, params] = calls[0];
      expect(String(sql)).toContain("docType = 'DN'");
      expect(String(sql)).toContain("status = 'issued'");
      expect(String(sql)).toContain("issuedAt < ?");
      expect(String(sql)).toMatch(/COALESCE\(SUM\(totalSatang\), 0\) AS t/);
      expect(String(sql)).toMatch(/relatedDocId IN \(\?, \?\)/);
      // The invoices' ids, then the note's own createdAt.
      expect(params).toEqual(["A", "B", CREATED]);
      // A plain read — the page's detail takes no lock.
      expect(String(sql)).not.toContain("FOR UPDATE");
    });

    it("asks only for the invoices that HAVE a debit note", async () => {
      const detail = await detailOf({
        rows: [A_DEBIT, INV_ROWS[1]], papers: [paperRow("A", { debitedSatang: 10700 }), paperRow("B")],
        billed: { A: 107000, B: 53500 }, dns: [DN_A_GOODS], before: {},
      });
      expect(beforeCall()[0][1]).toEqual(["A", CREATED]);
      expect(detail.invoices[1].paper.debitedSatang).toBe(0);
    });

    it("is not asked at all when no invoice of the note has a debit note — the note reads exactly what it read before", async () => {
      const detail = await detailOf({ rows: [INV_ROWS[0], INV_ROWS[1]], papers: [paperRow("A", { debitedSatang: 0 }), paperRow("B")], billed: { A: 107000, B: 53500 } });
      expect(plainSqls().some((s) => s.includes("docType = 'DN'"))).toBe(false);
      expect(detail.invoices.map((i) => i.paper.debitedSatang)).toEqual([0, 0]);
      // And no scaled services on any paper.
      for (const i of detail.invoices) expect(i.paper).not.toHaveProperty("serviceBaseSatang");
    });

    it("an invoice whose paper row the second read did not find is not asked about either (it has no debit figure)", async () => {
      await detailOf({ rows: [A_DEBIT, INV_ROWS[1]], papers: [paperRow("B")], billed: { A: 107000, B: 53500 }, dns: [DN_A_GOODS] });
      expect(beforeCall()).toHaveLength(0);
    });
  });

  describe("the paper's services (so its withholding is what the payment dialog offers)", () => {
    // B: services 500.00 + VAT = 535.00, billed 535.00 BEFORE a debit note of services 50.00 + VAT = 53.50.
    const MADE_BEFORE: Scenario = { rows: [B_DEBIT], papers: [paperRow("B", { debitedSatang: 5350 })], billed: { B: 53500 }, dns: [DN_B_SERVICES], before: {} };

    it("scaled to the paper's own net only when the shown debit differs from the current one: 550.00 of 588.50 → 500.00 of 535.00", async () => {
      const detail = await detailOf(MADE_BEFORE);
      const [b] = detail.invoices;
      // The invoice now comes to 588.50 with 550.00 of services (its own 500.00 + the debit note's 50.00).
      expect([b.totalSatang, b.serviceBaseSatang]).toEqual([58850, 55000]);
      expect(b.paper.debitedSatang).toBe(0);
      expect(b.paper.serviceBaseSatang).toBe(50000);
    });

    it("the paper's withholding then equals what the dialog suggests for the same billed share: suggestedWhtSatang(billed, coreNet, coreServices, rate)", async () => {
      const detail = await detailOf(MADE_BEFORE);
      const [b] = detail.invoices;
      const f = paperFigures(detail, 3);
      expect(f.whtSatang).toBe(suggestedWhtSatang(b.billedSatang, b.totalSatang, b.serviceBaseSatang, 3));
      expect(f.whtSatang).toBe(1500);
      expect(f.payableSatang).toBe(53500 - 1500);
      // Without the scaling the paper would have worked 3% of 550.00 over the invoice WITHOUT its debit note.
      expect(suggestedWhtSatang(53500, 53500, 55000, 3)).toBe(1650);
    });

    it("a note made AFTER the debit note shows all of it, so nothing is scaled — the paper uses the invoice's own services", async () => {
      const detail = await detailOf({ ...MADE_BEFORE, billed: { B: 58850 }, before: { B: 5350 } });
      const [b] = detail.invoices;
      expect(b.paper.debitedSatang).toBe(5350);
      expect(b.paper).not.toHaveProperty("serviceBaseSatang");
      const f = paperFigures(detail, 3);
      expect(f.whtSatang).toBe(suggestedWhtSatang(58850, 58850, 55000, 3));
      expect(f.whtSatang).toBe(1650);
    });

    it("scaled with a credit note in it too: paperNet = total − credited + shown, over the invoice's current net", async () => {
      // B: 535.00, 267.50 credited, a debit note of services 100.00 + VAT = 107.00 after the note; the note billed 267.50.
      const rows = [{ ...INV_ROWS[1], creditedSatang: 26750, creditedVatSatang: 1750, debitedSatang: 10700, debitedVatSatang: 700 }];
      const papers = [paperRow("B", { creditedSatang: 26750, debitedSatang: 10700 })];
      const dn: Dn = { id: "dnB", relatedDocId: "B", totalSatang: 10700, vatBaseSatang: 10000, lines: [{ lineType: "service", amountSatang: 10000 }] };
      const detail = await detailOf({ rows, papers, billed: { B: 26750 }, dns: [dn], before: {} });
      const [b] = detail.invoices;
      // Core: net 535.00 − 267.50 + 107.00 = 374.50; the pool (535.00 + 107.00 = 642.00) holds 600.00 of services → 350.00.
      expect([b.totalSatang, b.serviceBaseSatang]).toEqual([37450, 35000]);
      // Paper: net 267.50 (no debit note shown): 350.00 × 267.50 ÷ 374.50 = 250.00.
      expect(b.paper.debitedSatang).toBe(0);
      expect(b.paper.serviceBaseSatang).toBe(25000);
      expect(paperFigures(detail, 3).whtSatang).toBe(suggestedWhtSatang(26750, 37450, 35000, 3));
    });

    it("an invoice a credit note took everything from still shows its debit note (the note billed more than the invoice came to without it) — nothing is scaled, nothing divided by its zero net", async () => {
      // 535.00 + a debit note of 53.50, both credited in full: it comes to 0 now, and the note billed 535.00.
      const rows = [{ ...INV_ROWS[1], creditedSatang: 58850, creditedVatSatang: 3850, debitedSatang: 5350, debitedVatSatang: 350 }];
      const papers = [paperRow("B", { creditedSatang: 58850, debitedSatang: 5350 })];
      const detail = await detailOf({ rows, papers, billed: { B: 53500 }, dns: [DN_B_SERVICES], before: {} });
      const [b] = detail.invoices;
      expect(b.totalSatang).toBe(0);
      expect(b.paper.debitedSatang).toBe(5350);
      expect(b.paper).not.toHaveProperty("serviceBaseSatang");
    });
  });

  describe("the withholding's pool (the invoice and its issued debit notes) in billedInvoices", () => {
    it("an invoice of GOODS with a debit note of SERVICES: the services' 100.00 are its withholding base — today it would be 0", async () => {
      const detail = await detailOf({ rows: [A_DEBIT], papers: [paperRow("A", { debitedSatang: 10700 })], billed: { A: 117700 }, dns: [DN_A_SERVICES], before: { A: 10700 } });
      const [a] = detail.invoices;
      expect([a.totalSatang, a.serviceBaseSatang]).toEqual([117700, 10000]);
      // 3% of the 100.00 of services — on paying the whole 1,177.00.
      expect(suggestedBillingWhtSatang(detail.invoices, 117700, 3)).toBe(300);
    });

    it("an invoice of SERVICES with a debit note of GOODS keeps its own 500.00 — they are NOT scaled up to 550.00", async () => {
      const detail = await detailOf({ rows: [B_DEBIT], papers: [paperRow("B", { debitedSatang: 5350 })], billed: { B: 58850 }, dns: [DN_B_GOODS], before: { B: 5350 } });
      const [b] = detail.invoices;
      expect([b.totalSatang, b.serviceBaseSatang]).toEqual([58850, 50000]);
      expect(suggestedBillingWhtSatang(detail.invoices, 58850, 3)).toBe(1500);
    });

    it("an invoice of services with a debit note of services: both count — 550.00", async () => {
      const detail = await detailOf({ rows: [B_DEBIT], papers: [paperRow("B", { debitedSatang: 5350 })], billed: { B: 58850 }, dns: [DN_B_SERVICES], before: { B: 5350 } });
      expect(detail.invoices[0].serviceBaseSatang).toBe(55000);
    });

    it("with a credit note too the pool shrinks in proportion: 600.00 × 374.50 ÷ 642.00 = 350.00", async () => {
      const rows = [{ ...INV_ROWS[1], creditedSatang: 26750, creditedVatSatang: 1750, debitedSatang: 10700, debitedVatSatang: 700 }];
      const dn: Dn = { id: "dnB", relatedDocId: "B", totalSatang: 10700, vatBaseSatang: 10000, lines: [{ lineType: "service", amountSatang: 10000 }] };
      const detail = await detailOf({ rows, papers: [paperRow("B", { creditedSatang: 26750, debitedSatang: 10700 })], billed: { B: 53500 }, dns: [dn], before: { B: 10700 } });
      expect(detail.invoices[0].serviceBaseSatang).toBe(35000);
    });

    it("with no debit note the numbers are today's — a credit note alone still scales the invoice's own services: 500.00 → 250.00 — and no debit note is read", async () => {
      const rows = [INV_ROWS[0], { ...INV_ROWS[1], creditedSatang: 26750, creditedVatSatang: 1750 }];
      const detail = await detailOf({ rows, papers: [paperRow("A"), paperRow("B", { creditedSatang: 26750 })], billed: { A: 107000, B: 53500 } });
      expect([detail.invoices[0].serviceBaseSatang, detail.invoices[1].serviceBaseSatang]).toEqual([0, 25000]);
      expect(plainSqls().some((s) => s.includes("docType = 'DN'"))).toBe(false);
    });

    it("reads the debit notes of only the invoices that have one — ONE read of the documents and ONE of their lines for all of them", async () => {
      await detailOf({
        rows: [A_DEBIT, B_DEBIT], papers: [paperRow("A", { debitedSatang: 10700 }), paperRow("B", { debitedSatang: 5350 })],
        billed: { A: 117700, B: 58850 }, dns: [DN_A_SERVICES, DN_B_GOODS], before: { A: 10700, B: 5350 },
      });
      const pool = poolCalls();
      expect(pool).toHaveLength(1);
      expect(pool[0][1]).toEqual(["A", "B"]);
      const dnLines = vi.mocked(query).mock.calls.filter(([, params]) => Array.isArray(params) && params.includes("dnA"));
      expect(dnLines).toHaveLength(1);
      // And with one invoice without a debit note, it is not in the list.
      vi.mocked(query).mockClear();
      await detailOf({ rows: [A_DEBIT, INV_ROWS[1]], papers: [paperRow("A", { debitedSatang: 10700 }), paperRow("B")], billed: { A: 117700, B: 53500 }, dns: [DN_A_SERVICES], before: { A: 10700 } });
      expect(poolCalls()[0][1]).toEqual(["A"]);
    });
  });

  describe("recordBillingPayment — the withholding is spread by the pool's services", () => {
    const noteDb = (o: Scenario) => {
      vi.mocked(getAccDocument).mockResolvedValue(NOTE as never);
      vi.mocked(query).mockImplementation(router(commonHandlers(o)) as never);
      conn.query.mockImplementation(router([
        [/SELECT status FROM acc_documents WHERE id = \? FOR UPDATE/, () => [{ status: "issued" }]],
        ...commonHandlers(o),
        [/SELECT id, documentId, amountSatang, receiptId, vatSatang FROM acc_payments WHERE documentId IN/, () => []],
        [/COALESCE\(SUM\(amountSatang\), 0\) AS paid/, () => [{ paid: 0 }]],
        [/SELECT salesRecordId FROM acc_documents WHERE id = \?/, (p) => [{ salesRecordId: `sale-${p[0]}` }]],
      ]));
    };
    /** A (goods 1,070.00 + a debit note of SERVICES 107.00) and B (services 535.00): 1,177.00 + 535.00, nothing paid. */
    const SCENARIO: Scenario = {
      rows: [A_DEBIT, INV_ROWS[1]], papers: [paperRow("A", { debitedSatang: 10700 }), paperRow("B")],
      billed: { A: 117700, B: 53500 }, dns: [DN_A_SERVICES], before: { A: 10700 },
    };
    const FULL = { ...PAY, amountSatang: 117700 + 53500, whtSatang: 300 + 1500 };

    it("the debit note's 100.00 of services takes its 3.00 of the withholding — before this step all of it went to B", async () => {
      noteDb(SCENARIO);
      await recordBillingPayment("bn1", FULL, actor);
      expect(inserts("acc_payments").map((p) => [p("documentId"), p("amountSatang"), p("whtSatang")])).toEqual([
        ["A", 117700, 300],
        ["B", 53500, 1500],
      ]);
    });

    it("reads the debit notes UNDER THE LOCK in the transaction — documents, then lines — after the invoices", async () => {
      noteDb(SCENARIO);
      await recordBillingPayment("bn1", FULL, actor);
      const sqls = statements();
      const lockedInvoices = sqls.findIndex((s) => /FROM acc_documents WHERE id IN[\s\S]*FOR UPDATE$/.test(s));
      const lockedDn = sqls.findIndex((s) => /docType = 'DN' AND status = 'issued'/.test(s));
      expect(lockedInvoices).toBeGreaterThanOrEqual(0);
      expect(lockedDn).toBeGreaterThan(lockedInvoices);
      expect(sqls[lockedDn]).toMatch(/FOR UPDATE$/);
      const lockedLines = sqls.findIndex((s, i) => i > lockedDn && /FROM acc_document_lines WHERE documentId IN/.test(s) && s.includes("ORDER BY documentId ASC, sortOrder ASC"));
      expect(sqls[lockedLines]).toMatch(/FOR UPDATE$/);
    });

    it("an invoice of goods with a debit note of goods draws no withholding — and the note without any debit note spreads exactly as it did", async () => {
      noteDb({ ...SCENARIO, dns: [DN_A_GOODS] });
      await recordBillingPayment("bn1", { ...FULL, whtSatang: 1500 }, actor);
      expect(inserts("acc_payments").map((p) => p("whtSatang"))).toEqual([0, 1500]);
    });
  });
});
