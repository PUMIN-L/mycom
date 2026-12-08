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
vi.mock("@/app/lib/accounting/documents", () => ({
  getAccDocument: vi.fn(),
  likeEscape: (s: string) => s.replace(/[!%_]/g, (c) => `!${c}`),
}));
import { getAccDocument } from "@/app/lib/accounting/documents";
vi.mock("@/app/lib/accounting/settings", () => ({ getSellerProfile: vi.fn(async () => ({ seller: {}, versionId: "v1" })) }));
import { getSellerProfile } from "@/app/lib/accounting/settings";
vi.mock("@/app/lib/accounting/audit", () => ({ writeAudit: vi.fn(async () => {}) }));
import { writeAudit } from "@/app/lib/accounting/audit";
let seq = 0;
vi.mock("@/app/lib/accounting/numbering", () => ({ allocateDocNo: vi.fn(async (_c: unknown, type: string) => `${type}20261100${String(++seq).padStart(2, "0")}`) }));
import { allocateDocNo } from "@/app/lib/accounting/numbering";

import { billingNoteDetail, createBillingNote, listBillingNotes, openInvoicesFor, recordBillingPayment, updateBillingNote, updateBillingNoteText, voidBillingNote } from "@/app/lib/accounting/billingNotes";
import { suggestedBillingWhtSatang } from "@/app/lib/accounting/billingRules";
import type { PaymentInput } from "@/app/lib/accounting/paymentRules";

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
});

describe("openInvoicesFor", () => {
  it("lists a customer's invoices still owing, oldest first, with the open billing notes each is on", async () => {
    vi.mocked(query).mockImplementation(router([
      [/FROM acc_documents\s+WHERE docType = 'INV' AND status = 'issued' AND paidSatang \+ creditedSatang < totalSatang/, () => INV_ROWS],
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
  const lockedDb = (rows = INV_ROWS) => conn.query.mockImplementation(router([[/FROM acc_documents WHERE id IN \(\?, \?\) FOR UPDATE/, () => rows]]));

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
    expect(writeAudit).toHaveBeenCalledWith(conn, expect.objectContaining({ detail: expect.stringContaining("เครดิต 11 วัน · ครบกำหนด 30 Nov 2026") }));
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
      [/SELECT id, docNo, status, issueDate, dueDate, isTaxInvoice, totalSatang, vatSatang, vatBaseSatang, paidSatang, creditedSatang, creditedVatSatang\s+FROM acc_documents WHERE id IN/, () => INV_ROWS],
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
      [/SELECT id, docNo, status, issueDate, dueDate, isTaxInvoice, totalSatang, vatSatang, vatBaseSatang, paidSatang, creditedSatang, creditedVatSatang\s+FROM acc_documents WHERE id IN/, () => CREDITED_ROWS],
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
  function detailDb(o: { salesperson?: unknown[]; paperRows?: unknown[] } = {}) {
    vi.mocked(getAccDocument).mockResolvedValue(BN_NEW as never);
    vi.mocked(query).mockImplementation(router([
      [/SELECT invoiceId, amountSatang FROM acc_billing_items WHERE billingNoteId = \?/, () => [{ invoiceId: "A", amountSatang: 107000 }, { invoiceId: "B", amountSatang: 53500 }]],
      [/SELECT id, docNo, status, issueDate, dueDate, isTaxInvoice, totalSatang, vatSatang, vatBaseSatang, paidSatang, creditedSatang, creditedVatSatang\s+FROM acc_documents WHERE id IN/, () => INV_ROWS],
      [/SELECT documentId, lineType, amountSatang FROM acc_document_lines/, () => LINES],
      [/SELECT id, priceMode, vatRate, discountSatang, depositSatang, vatBaseSatang, vatSatang, totalSatang, creditedSatang FROM acc_documents WHERE id IN/, () => o.paperRows ?? PAPER_ROWS],
      [/SELECT documentId, lineType, name, qty, unit, unitPriceSatang, discountSatang FROM acc_document_lines WHERE documentId IN/, () => ITEM_LINES],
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
    // 20 Nov 2026 + 45 days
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
    expect(auditDetail()).toBe("แก้ไขใบวางบิล · วันที่ 19 Nov 2026 → 20 Nov 2026 · เครดิต 30 → 45 วัน · ผู้ขาย Pumin Lomwong → สมหญิง ขายเก่ง · แก้หมายเหตุ");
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
