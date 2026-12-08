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

import { billingNoteDetail, createBillingNote, listBillingNotes, openInvoicesFor, recordBillingPayment, updateBillingNoteText, voidBillingNote } from "@/app/lib/accounting/billingNotes";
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
