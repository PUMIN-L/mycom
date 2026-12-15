// @vitest-environment node
/**
 * The invoice's life (lib/accounting/documents.ts):
 *  • a draft's totals are computed by the server, never taken from the browser;
 *  • issuing gives the number, locks the draft, and creates its /dashboard
 *    sale and machines in the SAME transaction — refused when the draft
 *    changed since it was checked, or our company is not set up;
 *  • the sale is the invoice ex VAT, the bill discount shared over its lines;
 *  • deleting an issued one takes its sale and history-free machines along,
 *    keeps machines with service history, and gives the latest number back.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const conn = { query: vi.fn() };
vi.mock("@/app/lib/db", () => ({
  query: vi.fn(),
  withTransaction: vi.fn(async (fn: (c: typeof conn) => Promise<unknown>) => fn(conn)),
}));
import { query, withTransaction } from "@/app/lib/db";
import { ApiError } from "@/app/lib/apiHelpers";

vi.mock("@/app/lib/salesDashboardStore", () => ({
  prepareSaleWithLineItems: vi.fn(async (input: { sale: Record<string, unknown>; items: unknown[]; equipments: unknown[] }) => ({
    v: { ...input.sale },
    itemsToPersist: input.items,
    equipments: input.equipments,
    sharedEquipment: {},
  })),
  insertPreparedSaleTx: vi.fn(async () => "sale-1"),
}));
import { insertPreparedSaleTx, prepareSaleWithLineItems } from "@/app/lib/salesDashboardStore";

vi.mock("@/app/lib/accounting/settings", () => ({
  getSellerProfile: vi.fn(async () => ({ seller: {}, versionId: "v1" })),
  getVatRate: vi.fn(async () => 7),
}));
import { getSellerProfile } from "@/app/lib/accounting/settings";

vi.mock("@/app/lib/accounting/audit", () => ({ writeAudit: vi.fn(async () => {}) }));
import { writeAudit } from "@/app/lib/accounting/audit";

vi.mock("@/app/lib/accounting/numbering", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/app/lib/accounting/numbering")>()),
  allocateDocNo: vi.fn(async () => "INV2026110001"),
  releaseDocNoIfLatest: vi.fn(async () => true),
}));
import { allocateDocNo, releaseDocNoIfLatest } from "@/app/lib/accounting/numbering";

import {
  columnsOf,
  createInvoiceDraft,
  deleteAccDocument,
  deletionImpact,
  documentSummary,
  issueInvoice,
  listAccDocuments,
  recordExternalInvoice,
  replaceLines,
  updateExternalReference,
  invoicePaperExtras,
  peekNextDocNo,
  saleInputFromInvoice,
  updateInvoiceDraft,
  voidInvoice,
  warrantyEndOf,
  type AccDocument,
} from "@/app/lib/accounting/documents";
import type { InvoiceInput } from "@/app/lib/accounting/invoiceRules";
import { netTotalSql, owingSql } from "@/app/lib/accounting/netTotal";

const actor = { userId: "admin-001", username: "admin" };

type Handler = [RegExp, (params: unknown[]) => unknown];
/** A query() stand-in that answers each statement by the first pattern it matches. */
function router(handlers: Handler[]) {
  return async (sql: string, params: unknown[] = []) => {
    for (const [pattern, answer] of handlers) if (pattern.test(sql)) return [answer(params), []];
    return [[], []];
  };
}
const statements = () => vi.mocked(conn.query).mock.calls.map(([sql]) => String(sql));

const INPUT: InvoiceInput = {
  issueDate: "2026-11-18", creditDays: 30, companyId: "co1", customerId: "c1", salespersonId: "sp1",
  buyerName: "บริษัท เอ จำกัด", buyerAddress: "1 ถนนงามวงศ์วาน", buyerTaxId: "0107537000114", buyerNoTaxId: false, buyerBranch: "00000",
  priceMode: "exclusive", discountSatang: 0, isTaxInvoice: true, customerPoNo: "PO-1", projectName: "", note: "",
  lines: [{ lineType: "goods", productId: "p1", name: "เครื่องชั่ง AND GR-200", qty: 1, unit: "เครื่อง", unitPriceSatang: 5800000, discountSatang: 0, isMachine: true, serials: "D42", warrantyMonths: 12 }],
};

const DOC_ROW = {
  id: "d1", docType: "INV", docNo: null, status: "draft", source: "internal", externalNote: "", isTaxInvoice: 1,
  issueDate: "2026-11-18", dueDate: "2026-12-18", creditDays: 30, companyId: "co1", customerId: "c1", salespersonId: "sp1",
  buyerName: "บริษัท เอ จำกัด", buyerAddress: "1 ถนนงามวงศ์วาน", buyerTaxId: "0107537000114", buyerNoTaxId: 0, buyerBranch: "00000",
  sellerVersionId: null, priceMode: "exclusive", vatRate: "7.00", subtotalSatang: 5800000, discountSatang: 0, depositSatang: 0,
  vatBaseSatang: 5800000, vatSatang: 406000, totalSatang: 6206000, paidSatang: 0, customerPoNo: "PO-1", projectName: "", note: "",
  quotationId: null, salesOrderId: null, relatedDocId: null, salesRecordId: null, issuedAt: null, issuedBy: null,
  voidedAt: null, voidReason: null, createdAt: "2026-11-18T01:00:00.000Z", createdBy: "admin", updatedAt: "2026-11-18T01:00:00.000Z",
};
const LINE_ROW = {
  id: "l1", sortOrder: 0, lineType: "goods", productId: "p1", name: "เครื่องชั่ง AND GR-200", qty: "1.00", unit: "เครื่อง",
  unitPriceSatang: 5800000, discountSatang: 0, amountSatang: 5800000, isMachine: 1, serials: "D42", warrantyMonths: 12,
};

beforeEach(() => {
  vi.clearAllMocks();
  conn.query.mockReset();
  vi.mocked(query).mockReset();
  vi.mocked(getSellerProfile).mockResolvedValue({ seller: {} as never, versionId: "v1" });
});

describe("createInvoiceDraft", () => {
  it("computes the totals itself and writes the document, its lines and an audit line in one transaction", async () => {
    vi.mocked(query).mockImplementation(router([
      [/FROM acc_documents WHERE id/, () => [DOC_ROW]],
      [/FROM acc_document_lines/, () => [LINE_ROW]],
    ]) as never);
    conn.query.mockResolvedValue([{}, []]);
    await createInvoiceDraft(INPUT, actor);

    const insert = vi.mocked(conn.query).mock.calls.find(([sql]) => String(sql).startsWith("INSERT INTO acc_documents"))!;
    const cols = String(insert[0]).match(/\(([^)]+)\) VALUES/)![1].split(", ");
    const values = insert[1] as unknown[];
    const at = (col: string) => values[cols.indexOf(col)];
    expect(at("status")).toBe("draft");
    expect(at("totalSatang")).toBe(6206000);
    expect(at("vatSatang")).toBe(406000);
    expect(at("dueDate")).toBe("2026-12-18");
    expect(cols).not.toContain("docNo"); // no number before issuing
    expect(statements().some((s) => s.startsWith("INSERT INTO acc_document_lines"))).toBe(true);
    expect(writeAudit).toHaveBeenCalledWith(conn, expect.objectContaining({ action: "doc.create" }));
  });

  it("refuses a draft with a problem, in Thai, before opening a transaction", async () => {
    await expect(createInvoiceDraft({ ...INPUT, buyerName: "" }, actor)).rejects.toMatchObject({ status: 400, message: "กรุณาเลือกหรือกรอกชื่อลูกค้า" });
    expect(withTransaction).not.toHaveBeenCalled();
  });

  describe("a line's own withholding rate (v61 — only a billing note of typed items has one)", () => {
    const lineInsert = () => {
      const call = vi.mocked(conn.query).mock.calls.find(([sql]) => String(sql).startsWith("INSERT INTO acc_document_lines"))!;
      const cols = String(call[0]).match(/\(([^)]+)\) VALUES/)![1].split(", ");
      const values = call[1] as unknown[];
      return { cols, at: (col: string) => values[cols.indexOf(col)] };
    };

    it("an invoice's lines are written with whtPercent NULL — no rate of its own (the customer's rate is worked out on the services, as ever)", async () => {
      vi.mocked(query).mockImplementation(router([
        [/FROM acc_documents WHERE id/, () => [DOC_ROW]],
        [/FROM acc_document_lines/, () => [LINE_ROW]],
      ]) as never);
      conn.query.mockResolvedValue([{}, []]);
      await createInvoiceDraft(INPUT, actor);
      const insert = lineInsert();
      expect(insert.cols).toContain("whtPercent");
      expect(insert.at("whtPercent")).toBeNull();
    });

    it("a line that carries a rate writes it (the billing note of typed items' lines)", async () => {
      vi.mocked(query).mockImplementation(router([
        [/FROM acc_documents WHERE id/, () => [DOC_ROW]],
        [/FROM acc_document_lines/, () => [LINE_ROW]],
      ]) as never);
      conn.query.mockResolvedValue([{}, []]);
      // The invoice's own cleaning never gives a line a rate, but the writer is shared (a billing note of typed items uses it).
      await replaceLines(conn as never, "d1", [{ ...INPUT.lines[0], isMachine: false, whtPercent: 3 }, { ...INPUT.lines[0], isMachine: false, whtPercent: 0 }, { ...INPUT.lines[0], isMachine: false }]);
      const insert = lineInsert();
      const perLine = insert.cols.length;
      const values = vi.mocked(conn.query).mock.calls.find(([sql]) => String(sql).startsWith("INSERT INTO acc_document_lines"))![1] as unknown[];
      const at = insert.cols.indexOf("whtPercent");
      expect([values[at], values[perLine + at], values[2 * perLine + at]]).toEqual([3, 0, null]);
    });

    it("reads it back: the database's '3.00' is 3, 0 stays 0, and NULL (an invoice's line) stays null — not 0", async () => {
      for (const [stored, expected] of [["3.00", 3], ["0.00", 0], ["1.50", 1.5], [null, null], [undefined, null]] as const) {
        vi.mocked(query).mockImplementation(router([
          [/FROM acc_documents WHERE id/, () => [DOC_ROW]],
          [/FROM acc_document_lines/, () => [{ ...LINE_ROW, whtPercent: stored }]],
        ]) as never);
        conn.query.mockResolvedValue([{}, []]);
        const doc = await createInvoiceDraft(INPUT, actor);
        expect(doc.lines[0].whtPercent).toBe(expected);
      }
    });
  });
});

describe("a line's description (v62 — the second line printed under its name)", () => {
  const lineInsert = () => {
    const call = vi.mocked(conn.query).mock.calls.find(([sql]) => String(sql).startsWith("INSERT INTO acc_document_lines"))!;
    const cols = String(call[0]).match(/\(([^)]+)\) VALUES/)![1].split(", ");
    const values = call[1] as unknown[];
    const perLine = cols.length;
    return { cols, at: (col: string, line = 0) => values[line * perLine + cols.indexOf(col)] };
  };
  const readsBack = () =>
    vi.mocked(query).mockImplementation(router([
      [/FROM acc_documents WHERE id/, () => [DOC_ROW]],
      [/FROM acc_document_lines/, () => [LINE_ROW]],
    ]) as never);

  it("replaceLines writes it — the column in the INSERT, the line's text as the value; a line without one writes ''", async () => {
    conn.query.mockResolvedValue([{}, []]);
    const base = { ...INPUT.lines[0], isMachine: false };
    await replaceLines(conn as never, "d1", [{ ...base, description: "0.001 ความละเอียด" }, base]);
    const insert = lineInsert();
    expect(insert.cols).toContain("description");
    expect(insert.at("description", 0)).toBe("0.001 ความละเอียด");
    expect(insert.at("description", 1)).toBe("");
  });

  it("keeps the line breaks it was given", async () => {
    conn.query.mockResolvedValue([{}, []]);
    await replaceLines(conn as never, "d1", [{ ...INPUT.lines[0], description: "บรรทัดแรก\nบรรทัดสอง" }]);
    expect(lineInsert().at("description")).toBe("บรรทัดแรก\nบรรทัดสอง");
  });

  it("a draft created with a description stores it on its line", async () => {
    readsBack();
    conn.query.mockResolvedValue([{}, []]);
    await createInvoiceDraft({ ...INPUT, lines: [{ ...INPUT.lines[0], description: "รุ่นพิเศษ" }] }, actor);
    expect(lineInsert().at("description")).toBe("รุ่นพิเศษ");
  });

  it("a draft saved over with a changed description rewrites its lines with it — nothing compares the lines first", async () => {
    readsBack();
    conn.query.mockImplementation(router([[/FOR UPDATE/, () => [{ status: "draft", updatedAt: "t" }]]]));
    await updateInvoiceDraft("d1", { ...INPUT, lines: [{ ...INPUT.lines[0], description: "แก้รายละเอียด" }] }, actor, "t");
    expect(statements().some((s) => s === "DELETE FROM acc_document_lines WHERE documentId = ?")).toBe(true);
    expect(lineInsert().at("description")).toBe("แก้รายละเอียด");
  });

  it("reads it back as text: the stored text, and '' for an empty, NULL or missing one (an old line)", async () => {
    for (const [stored, expected] of [["0.001 ความละเอียด", "0.001 ความละเอียด"], ["บรรทัดแรก\nบรรทัดสอง", "บรรทัดแรก\nบรรทัดสอง"], ["", ""], [null, ""], [undefined, ""]] as const) {
      vi.mocked(query).mockImplementation(router([
        [/FROM acc_documents WHERE id/, () => [DOC_ROW]],
        [/FROM acc_document_lines/, () => [{ ...LINE_ROW, description: stored }]],
      ]) as never);
      conn.query.mockResolvedValue([{}, []]);
      const doc = await createInvoiceDraft(INPUT, actor);
      expect(doc.lines[0].description).toBe(expected);
    }
  });
});

describe("a document's หมายเหตุ (v63 — `remark`, printed on a credit note under its reason)", () => {
  it("reads it back as text: the stored text, and '' for an empty, NULL or missing one (an older document)", async () => {
    for (const [stored, expected] of [["ส่งคืนทางไปรษณีย์", "ส่งคืนทางไปรษณีย์"], ["", ""], [null, ""], [undefined, ""]] as const) {
      vi.mocked(query).mockImplementation(router([
        [/FROM acc_documents WHERE id/, () => [{ ...DOC_ROW, remark: stored }]],
        [/FROM acc_document_lines/, () => [LINE_ROW]],
      ]) as never);
      conn.query.mockResolvedValue([{}, []]);
      const doc = await createInvoiceDraft(INPUT, actor);
      expect(doc.remark).toBe(expected);
    }
  });

  it("an invoice draft writes none of it — only a credit note has one, and `note` is never touched by it", async () => {
    vi.mocked(query).mockImplementation(router([
      [/FROM acc_documents WHERE id/, () => [DOC_ROW]],
      [/FROM acc_document_lines/, () => [LINE_ROW]],
    ]) as never);
    conn.query.mockResolvedValue([{}, []]);
    await createInvoiceDraft(INPUT, actor);
    const insert = vi.mocked(conn.query).mock.calls.find(([sql]) => String(sql).startsWith("INSERT INTO acc_documents"))!;
    const cols = String(insert[0]).match(/\(([^)]+)\) VALUES/)![1].split(", ");
    expect(cols).not.toContain("remark");
  });
});

// v64 — what an invoice's issued debit notes added to it (a cache, like creditedSatang; its one writer is creditLedger.ts).
describe("what an invoice's debit notes added to it (v64 — `debitedSatang` / `debitedVatSatang`)", () => {
  it("reads both back as numbers — BIGINT comes as a string — and 0 for NULL or a missing column (an older row)", async () => {
    for (const [stored, expected] of [["107000", 107000], [7000, 7000], [0, 0], [null, 0], [undefined, 0]] as const) {
      vi.mocked(query).mockImplementation(router([
        [/FROM acc_documents WHERE id/, () => [{ ...DOC_ROW, debitedSatang: stored, debitedVatSatang: stored }]],
        [/FROM acc_document_lines/, () => [LINE_ROW]],
      ]) as never);
      conn.query.mockResolvedValue([{}, []]);
      const doc = await createInvoiceDraft(INPUT, actor);
      expect([doc.debitedSatang, doc.debitedVatSatang], String(stored)).toEqual([expected, expected]);
    }
  });

  it("each is its own column: the total and its VAT are not mixed up", async () => {
    vi.mocked(query).mockImplementation(router([
      [/FROM acc_documents WHERE id/, () => [{ ...DOC_ROW, debitedSatang: "107000", debitedVatSatang: "7000" }]],
      [/FROM acc_document_lines/, () => [LINE_ROW]],
    ]) as never);
    conn.query.mockResolvedValue([{}, []]);
    const doc = await createInvoiceDraft(INPUT, actor);
    expect(doc).toMatchObject({ debitedSatang: 107000, debitedVatSatang: 7000 });
  });

  it("an invoice draft writes neither — they are the ledger's, never the editor's", async () => {
    vi.mocked(query).mockImplementation(router([
      [/FROM acc_documents WHERE id/, () => [DOC_ROW]],
      [/FROM acc_document_lines/, () => [LINE_ROW]],
    ]) as never);
    conn.query.mockResolvedValue([{}, []]);
    await createInvoiceDraft(INPUT, actor);
    const insert = vi.mocked(conn.query).mock.calls.find(([sql]) => String(sql).startsWith("INSERT INTO acc_documents"))!;
    const cols = String(insert[0]).match(/\(([^)]+)\) VALUES/)![1].split(", ");
    expect(cols).not.toContain("debitedSatang");
    expect(cols).not.toContain("debitedVatSatang");
  });
});

// v67 — the customer's tax id, or the tick that says they have none (the owner, 2026-12-15).
describe("the customer's tax id — or the tick that says they have none (v67 — `buyerNoTaxId`)", () => {
  const NEEDED = 'กรุณาใส่เลขประจำตัวผู้เสียภาษีของลูกค้า หรือติ๊ก "ลูกค้าไม่มีเลขผู้เสียภาษี"';
  const TICK_NOTE = " · ลูกค้าไม่มีเลขผู้เสียภาษี";
  const NO_ID = { buyerTaxId: "", buyerNoTaxId: 0 };
  const loadDraftWith = (over: Record<string, unknown>) =>
    vi.mocked(query).mockImplementation(router([
      [/FROM acc_documents WHERE id/, () => [{ ...DOC_ROW, ...over }]],
      [/FROM acc_document_lines/, () => [LINE_ROW]],
      [/FROM products WHERE id IN/, () => [{ id: "p1", categoryId: 4 }]],
    ]) as never);
  const insertColumns = () => {
    const insert = vi.mocked(conn.query).mock.calls.find(([sql]) => String(sql).startsWith("INSERT INTO acc_documents"))!;
    const cols = String(insert[0]).match(/\(([^)]+)\) VALUES/)![1].split(", ");
    return { cols, at: (col: string) => (insert[1] as unknown[])[cols.indexOf(col)] };
  };

  it("columnsOf writes the column — 1 for the tick, 0 for none", () => {
    const totals = { subtotalSatang: 0, discountSatang: 0, depositSatang: 0, vatBaseSatang: 0, vatSatang: 0, totalSatang: 0 };
    expect(columnsOf({ ...INPUT, buyerTaxId: "", buyerNoTaxId: true }, totals, 7)).toMatchObject({ buyerTaxId: "", buyerNoTaxId: 1 });
    expect(columnsOf({ ...INPUT, buyerNoTaxId: false }, totals, 7)).toMatchObject({ buyerNoTaxId: 0 });
  });

  it("reads it back as a boolean — 1 is ticked; 0, NULL and a missing column (an older row) are not", async () => {
    for (const [stored, expected] of [[1, true], ["1", true], [0, false], ["0", false], [null, false], [undefined, false]] as const) {
      vi.mocked(query).mockImplementation(router([
        [/FROM acc_documents WHERE id/, () => [{ ...DOC_ROW, buyerNoTaxId: stored }]],
        [/FROM acc_document_lines/, () => [LINE_ROW]],
      ]) as never);
      conn.query.mockResolvedValue([{}, []]);
      const doc = await createInvoiceDraft(INPUT, actor);
      expect(doc.buyerNoTaxId, String(stored)).toBe(expected);
    }
  });

  describe("saving a DRAFT is never blocked by it", () => {
    it("a new draft with neither a tax id nor the tick is written", async () => {
      loadDraftWith(NO_ID);
      conn.query.mockResolvedValue([{}, []]);
      await createInvoiceDraft({ ...INPUT, buyerTaxId: "", buyerNoTaxId: false }, actor);
      const { at } = insertColumns();
      expect(at("buyerTaxId")).toBe("");
      expect(at("buyerNoTaxId")).toBe(0);
    });

    it("a new draft with the tick writes 1", async () => {
      loadDraftWith({ buyerTaxId: "", buyerNoTaxId: 1 });
      conn.query.mockResolvedValue([{}, []]);
      await createInvoiceDraft({ ...INPUT, buyerTaxId: "", buyerNoTaxId: true }, actor);
      expect(insertColumns().at("buyerNoTaxId")).toBe(1);
    });

    it("saving over a draft with neither is written too", async () => {
      loadDraftWith(NO_ID);
      conn.query.mockImplementation(router([[/FOR UPDATE/, () => [{ status: "draft", updatedAt: DOC_ROW.updatedAt }]]]));
      await updateInvoiceDraft("d1", { ...INPUT, buyerTaxId: "", buyerNoTaxId: false }, actor, DOC_ROW.updatedAt);
      const update = vi.mocked(conn.query).mock.calls.find(([sql]) => String(sql).startsWith("UPDATE acc_documents SET"))!;
      const set = String(update[0]).match(/SET (.+) WHERE/)![1].split(", ").map((c) => c.replace(" = ?", ""));
      expect((update[1] as unknown[])[set.indexOf("buyerNoTaxId")]).toBe(0);
    });
  });

  describe("issuing", () => {
    it("is refused (400, the owner's words) for a draft with neither — before any number is spent or sale made", async () => {
      loadDraftWith(NO_ID);
      await expect(issueInvoice("d1", actor)).rejects.toMatchObject({ status: 400, message: NEEDED });
      expect(withTransaction).not.toHaveBeenCalled();
      expect(allocateDocNo).not.toHaveBeenCalled();
      expect(insertPreparedSaleTx).not.toHaveBeenCalled();
    });

    it("is refused for spaces alone (a stored '   ' is no tax id)", async () => {
      loadDraftWith({ buyerTaxId: "   ", buyerNoTaxId: 0 });
      await expect(issueInvoice("d1", actor)).rejects.toMatchObject({ status: 400, message: NEEDED });
    });

    it("goes through with the tick — and the history says the tick was used, at the end of the line", async () => {
      loadDraftWith({ buyerTaxId: "", buyerNoTaxId: 1 });
      conn.query.mockImplementation(router([[/FOR UPDATE/, () => [{ status: "draft", updatedAt: DOC_ROW.updatedAt }]]]));
      await issueInvoice("d1", actor, DOC_ROW.updatedAt);
      expect(allocateDocNo).toHaveBeenCalled();
      const audit = vi.mocked(writeAudit).mock.calls.find(([, a]) => (a as { action: string }).action === "doc.issue")![1] as { detail: string };
      expect(audit.detail.endsWith(TICK_NOTE)).toBe(true);
      expect(audit.detail).toContain("ออกใบแจ้งหนี้ · บริษัท เอ จำกัด · 62,060.00 บาท");
    });

    it("goes through with a tax id — and the history does not mention the tick", async () => {
      loadDraftWith({ buyerTaxId: "0107537000114", buyerNoTaxId: 0 });
      conn.query.mockImplementation(router([[/FOR UPDATE/, () => [{ status: "draft", updatedAt: DOC_ROW.updatedAt }]]]));
      await issueInvoice("d1", actor, DOC_ROW.updatedAt);
      const audit = vi.mocked(writeAudit).mock.calls.find(([, a]) => (a as { action: string }).action === "doc.issue")![1] as { detail: string };
      expect(audit.detail).not.toContain("ลูกค้าไม่มีเลขผู้เสียภาษี");
    });
  });

  it("an outside invoice (printed elsewhere) is NOT blocked without either", async () => {
    vi.mocked(query).mockImplementation(router([
      [/WHERE docType = 'INV' AND docNo = \? LIMIT 1/, () => []],
      [/FROM products WHERE id IN/, () => []],
      [/FROM acc_documents WHERE id/, () => [{ ...DOC_ROW, ...NO_ID, status: "issued", source: "external", docNo: "IV-2569/0042" }]],
      [/FROM acc_document_lines/, () => [LINE_ROW]],
    ]) as never);
    conn.query.mockResolvedValue([{}, []]);
    await recordExternalInvoice({ ...INPUT, buyerTaxId: "", buyerNoTaxId: false }, { docNo: "IV-2569/0042", externalNote: "แฟ้ม", vatSatangOverride: null }, actor);
    expect(insertColumns().at("status")).toBe("issued");
  });
});

describe("updateInvoiceDraft", () => {
  it("refuses to change an issued document", async () => {
    conn.query.mockImplementation(router([[/FOR UPDATE/, () => [{ status: "issued", updatedAt: "x" }]]]));
    await expect(updateInvoiceDraft("d1", INPUT, actor)).rejects.toMatchObject({ status: 409 });
  });

  it("refuses a save over a newer save from another tab", async () => {
    conn.query.mockImplementation(router([[/FOR UPDATE/, () => [{ status: "draft", updatedAt: "newer" }]]]));
    await expect(updateInvoiceDraft("d1", INPUT, actor, "older")).rejects.toMatchObject({ status: 409 });
    expect(statements().some((s) => s.startsWith("UPDATE acc_documents"))).toBe(false);
  });
});

describe("issueInvoice", () => {
  const loadDraft = () =>
    vi.mocked(query).mockImplementation(router([
      [/FROM acc_documents WHERE id/, () => [DOC_ROW]],
      [/FROM acc_document_lines/, () => [LINE_ROW]],
      [/FROM products WHERE id IN/, () => [{ id: "p1", categoryId: 4 }]],
    ]) as never);

  it("gives the number, creates the sale and machines, and locks the draft — in one transaction", async () => {
    loadDraft();
    conn.query.mockImplementation(router([[/FOR UPDATE/, () => [{ status: "draft", updatedAt: DOC_ROW.updatedAt }]]]));
    await issueInvoice("d1", actor, DOC_ROW.updatedAt);

    expect(allocateDocNo).toHaveBeenCalledWith(conn, "INV", "2026-11-18");
    const prepared = vi.mocked(insertPreparedSaleTx).mock.calls[0][1] as { v: Record<string, unknown> };
    expect(prepared.v.invoiceRef).toBe("INV2026110001");
    expect(prepared.v.note).toContain("INV2026110001");
    const saleInput = vi.mocked(prepareSaleWithLineItems).mock.calls[0][0];
    expect(saleInput.items[0]).toMatchObject({ productId: "p1", categoryId: 4, totalAmount: 58000, costAmount: 0 });
    expect(saleInput.equipments).toEqual([
      expect.objectContaining({ serialNumber: "D42", warrantyStartDate: "2026-11-18", warrantyEndDate: "2027-11-17", customerId: "c1" }),
    ]);
    const update = vi.mocked(conn.query).mock.calls.find(([sql]) => String(sql).startsWith("UPDATE acc_documents SET status = 'issued'"))!;
    expect((update[1] as unknown[]).slice(0, 3)).toEqual(["INV2026110001", "v1", "sale-1"]);
    expect(writeAudit).toHaveBeenCalledWith(conn, expect.objectContaining({ action: "doc.issue", docNo: "INV2026110001" }));
  });

  it("refuses while our company is not set up", async () => {
    loadDraft();
    vi.mocked(getSellerProfile).mockResolvedValue({ seller: {} as never, versionId: null });
    await expect(issueInvoice("d1", actor)).rejects.toMatchObject({ status: 409, message: expect.stringContaining("ตั้งค่าบัญชี") });
    expect(allocateDocNo).not.toHaveBeenCalled();
  });

  it("refuses when the draft changed after it was checked — no number is spent", async () => {
    loadDraft();
    conn.query.mockImplementation(router([[/FOR UPDATE/, () => [{ status: "draft", updatedAt: "changed-since" }]]]));
    await expect(issueInvoice("d1", actor)).rejects.toMatchObject({ status: 409 });
    expect(allocateDocNo).not.toHaveBeenCalled();
    expect(insertPreparedSaleTx).not.toHaveBeenCalled();
  });

  it("refuses an issued document", async () => {
    vi.mocked(query).mockImplementation(router([
      [/FROM acc_documents WHERE id/, () => [{ ...DOC_ROW, status: "issued" }]],
      [/FROM acc_document_lines/, () => [LINE_ROW]],
    ]) as never);
    await expect(issueInvoice("d1", actor)).rejects.toMatchObject({ status: 409 });
  });
});

describe("saleInputFromInvoice — the dashboard sale", () => {
  const doc = (over: Partial<AccDocument> = {}): AccDocument =>
    ({
      ...DOC_ROW,
      vatRate: 7,
      isTaxInvoice: true,
      lines: [
        { id: "a", sortOrder: 0, lineType: "goods", productId: "p1", name: "เครื่อง", qty: 2, unit: "", unitPriceSatang: 1000000, discountSatang: 0, amountSatang: 2000000, isMachine: true, serials: "A1", warrantyMonths: 12 },
        { id: "b", sortOrder: 1, lineType: "service", productId: "", name: "ติดตั้ง", qty: 1, unit: "", unitPriceSatang: 500000, discountSatang: 0, amountSatang: 500000, isMachine: false, serials: "", warrantyMonths: null },
      ],
      subtotalSatang: 2500000,
      discountSatang: 100000,
      vatBaseSatang: 2400000,
      ...over,
    }) as AccDocument;

  it("is the invoice ex VAT: the bill discount shared over the lines, adding up to the VAT base", () => {
    const { items, sale } = saleInputFromInvoice(doc(), new Map());
    expect(items.map((i) => i.totalAmount)).toEqual([19200, 4800]);
    expect(items[0]).toMatchObject({ qty: 2, unitPrice: 9600 });
    expect(sale).toMatchObject({ saleType: "equipment", saleDate: "2026-11-18", poRef: "PO-1", companyId: "co1" });
  });

  it("registers one machine per unit of a machine line, serials in order, blank for the rest", () => {
    const { equipments } = saleInputFromInvoice(doc(), new Map());
    expect(equipments.map((e) => e.serialNumber)).toEqual(["A1", ""]);
    expect(equipments[0].warrantyEndDate).toBe("2027-11-17");
  });

  it("is a service sale when nothing on it is goods", () => {
    const { sale, equipments } = saleInputFromInvoice(doc({ lines: [doc().lines[1]], subtotalSatang: 500000, discountSatang: 0, vatBaseSatang: 500000 }), new Map());
    expect(sale.saleType).toBe("service");
    expect(equipments).toEqual([]);
  });

  it("keeps what was sold when a deposit is deducted on the bill — the deposit paid for these same goods (step 6)", () => {
    // 24,000.00 sold; 10,000.00 of it paid ahead as a deposit → VAT base 14,000.00, the sale still 24,000.00
    const { items } = saleInputFromInvoice(doc({ depositSatang: 1000000, vatBaseSatang: 1400000 }), new Map());
    expect(items.map((i) => i.totalAmount)).toEqual([19200, 4800]);
  });
});

describe("warrantyEndOf", () => {
  it("is the start plus the months, less a day", () => {
    expect(warrantyEndOf("2026-11-18", 12)).toBe("2027-11-17");
    expect(warrantyEndOf("2026-01-31", 1)).toBe("2026-02-27");
    expect(warrantyEndOf("2026-11-18", 0)).toBeNull();
    expect(warrantyEndOf("2026-11-18", null)).toBeNull();
  });
});

describe("deleteAccDocument", () => {
  const issuedRow = { id: "d1", docType: "INV", status: "issued", docNo: "INV2026110005", salesRecordId: "sale-1", buyerName: "บริษัท เอ", totalSatang: 6206000 };

  it("deletes a draft with no code and no number to give back", async () => {
    conn.query.mockImplementation(router([[/FOR UPDATE/, () => [{ ...issuedRow, status: "draft", docNo: null, salesRecordId: null }]]]));
    const result = await deleteAccDocument("d1", actor, { confirmed: false });
    expect(result).toMatchObject({ releasedNumber: false, saleDeleted: false });
    expect(statements()).toContain("DELETE FROM acc_documents WHERE id = ?");
    expect(releaseDocNoIfLatest).not.toHaveBeenCalled();
  });

  // The route saw a draft (so asked for no code); another tab issued it before the lock was taken.
  it("will not delete a draft that was issued in another tab since the route looked — it needs the emailed code now", async () => {
    conn.query.mockImplementation(router([[/FOR UPDATE/, () => [issuedRow]]]));
    await expect(deleteAccDocument("d1", actor, { confirmed: false })).rejects.toMatchObject({
      status: 409,
      message: "เอกสารนี้เพิ่งถูกออกเป็นเอกสารจริง — กดลบอีกครั้ง (ต้องใช้รหัสยืนยันจากอีเมล)",
    });
    expect(statements()).not.toContain("DELETE FROM acc_documents WHERE id = ?");
  });

  // Q6 (the owner, 2026-12-13): the emailed code is SPENT in the delete's own transaction — two tabs with one code
  // delete once, and a delete refused inside the transaction rolls the spend back with it.
  describe("the emailed code", () => {
    const freeRouter = (row: Record<string, unknown> = issuedRow) =>
      router([
        [/FROM acc_documents WHERE id = \? FOR UPDATE/, () => [row]],
        [/FROM acc_payments/, () => [{ n: 0 }]],
        [/WHERE relatedDocId/, () => [{ n: 0 }]],
        [/FROM acc_counters/, () => [{ lastNo: 5 }]],
      ]);
    const callOrder = (sql: string) => {
      const at = vi.mocked(conn.query).mock.calls.findIndex(([s]) => String(s) === sql);
      return at < 0 ? -1 : vi.mocked(conn.query).mock.invocationCallOrder[at];
    };

    it("is spent inside the transaction, with its connection — after the row is locked and the blocks checked, before anything is deleted", async () => {
      conn.query.mockImplementation(freeRouter({ ...issuedRow, salesRecordId: null }));
      const spendCode = vi.fn(async () => {});
      await deleteAccDocument("d1", actor, { confirmed: true, spendCode });
      expect(withTransaction).toHaveBeenCalledTimes(1);
      expect(spendCode).toHaveBeenCalledTimes(1);
      expect(spendCode).toHaveBeenCalledWith(conn);
      const spent = spendCode.mock.invocationCallOrder[0];
      expect(callOrder("SELECT COUNT(*) AS n FROM acc_payments WHERE documentId = ? AND voidedAt IS NULL FOR UPDATE")).toBeLessThan(spent);
      expect(callOrder("SELECT id, docType, status, docNo, salesRecordId, relatedDocId, salesOrderId, customerPoNo, buyerName, totalSatang, vatBaseSatang FROM acc_documents WHERE id = ? FOR UPDATE")).toBeLessThan(spent);
      for (const sql of ["DELETE FROM acc_payments WHERE documentId = ?", "DELETE FROM acc_document_lines WHERE documentId = ?", "DELETE FROM acc_documents WHERE id = ?"]) {
        expect(callOrder(sql)).toBeGreaterThan(spent);
      }
    });

    it("a delete that is blocked never spends it — the code stays good for the next try", async () => {
      conn.query.mockImplementation(router([
        [/FROM acc_documents WHERE id = \? FOR UPDATE/, () => [issuedRow]],
        [/FROM acc_payments/, () => [{ n: 1 }]],
      ]));
      const spendCode = vi.fn(async () => {});
      await expect(deleteAccDocument("d1", actor, { confirmed: true, spendCode })).rejects.toMatchObject({ status: 409, message: expect.stringContaining("รับชำระ") });
      expect(spendCode).not.toHaveBeenCalled();
    });

    it("a code that cannot be spent (already used by another tab) deletes nothing", async () => {
      conn.query.mockImplementation(freeRouter({ ...issuedRow, salesRecordId: null }));
      const spendCode = vi.fn(async () => {
        throw new ApiError(409, "รหัสนี้ถูกใช้ไปแล้ว กรุณาขอรหัสใหม่");
      });
      await expect(deleteAccDocument("d1", actor, { confirmed: true, spendCode })).rejects.toMatchObject({ status: 409, message: "รหัสนี้ถูกใช้ไปแล้ว กรุณาขอรหัสใหม่" });
      expect(statements()).not.toContain("DELETE FROM acc_documents WHERE id = ?");
      expect(writeAudit).not.toHaveBeenCalled();
    });

    it("a draft spends nothing (it never needed a code)", async () => {
      conn.query.mockImplementation(router([[/FOR UPDATE/, () => [{ ...issuedRow, status: "draft", docNo: null, salesRecordId: null }]]]));
      const spendCode = vi.fn(async () => {});
      await deleteAccDocument("d1", actor, { confirmed: false, spendCode });
      expect(spendCode).not.toHaveBeenCalled();
    });

    it("a voided document needs it too: spent before it is deleted", async () => {
      conn.query.mockImplementation(freeRouter({ ...issuedRow, status: "void", salesRecordId: null }));
      const spendCode = vi.fn(async () => {});
      await deleteAccDocument("d1", actor, { confirmed: true, spendCode });
      expect(spendCode).toHaveBeenCalledTimes(1);
      expect(statements()).toContain("DELETE FROM acc_documents WHERE id = ?");
    });

    it("the audit line of the delete says it was confirmed with the emailed code — and a draft's does not", async () => {
      conn.query.mockImplementation(freeRouter({ ...issuedRow, salesRecordId: null }));
      await deleteAccDocument("d1", actor, { confirmed: true, spendCode: vi.fn(async () => {}) });
      expect(writeAudit).toHaveBeenCalledWith(conn, expect.objectContaining({ action: "doc.delete", documentId: "d1", detail: expect.stringContaining("(ยืนยันด้วยรหัสจากอีเมล)") }));

      vi.mocked(writeAudit).mockClear();
      conn.query.mockImplementation(router([[/FOR UPDATE/, () => [{ ...issuedRow, status: "draft", docNo: null, salesRecordId: null }]]]));
      await deleteAccDocument("d1", actor, { confirmed: false });
      expect(vi.mocked(writeAudit).mock.calls.some(([, a]) => String(a.detail).includes("รหัสจากอีเมล"))).toBe(false);
    });
  });

  it("refuses while a payment is recorded against it", async () => {
    conn.query.mockImplementation(router([
      [/FROM acc_documents WHERE id = \? FOR UPDATE/, () => [issuedRow]],
      [/FROM acc_payments/, () => [{ n: 1 }]],
    ]));
    await expect(deleteAccDocument("d1", actor, { confirmed: true })).rejects.toMatchObject({ status: 409, message: expect.stringContaining("รับชำระ") });
  });

  it("counts payments and receipts with LOCKING reads — the snapshot would miss one committed while it waited", async () => {
    conn.query.mockImplementation(router([
      [/FROM acc_documents WHERE id = \? FOR UPDATE/, () => [issuedRow]],
      [/FROM acc_payments/, () => [{ n: 1 }]],
    ]));
    await expect(deleteAccDocument("d1", actor, { confirmed: true })).rejects.toMatchObject({ status: 409 });
    expect(statements()).toContain("SELECT COUNT(*) AS n FROM acc_payments WHERE documentId = ? AND voidedAt IS NULL FOR UPDATE");
    // Receipts / credit notes pointing at it, and — for a customer PO — the invoices delivered from it.
    expect(statements()).toContain("SELECT COUNT(*) AS n FROM acc_documents WHERE relatedDocId = ? OR salesOrderId = ? FOR UPDATE");
  });

  it("takes the sale and the history-free machines along, keeps the others, gives the number back", async () => {
    conn.query.mockImplementation(router([
      [/FROM acc_documents WHERE id = \? FOR UPDATE/, () => [issuedRow]],
      [/FROM acc_payments/, () => [{ n: 0 }]],
      [/WHERE relatedDocId/, () => [{ n: 0 }]],
      [/FROM acc_counters/, () => [{ lastNo: 5 }]],
      [/SELECT costAmount FROM sales_records/, () => [{ costAmount: "1200.00" }]],
      [/WHERE salesRecordId = \? AND id <>/, () => [{ n: 0 }]],
      [/FROM customer_equipments e/, () => [{ id: "m1", hasHistory: 0 }, { id: "m2", hasHistory: 1 }]],
    ]));
    const result = await deleteAccDocument("d1", actor, { confirmed: true });
    expect(result).toEqual({ docNo: "INV2026110005", releasedNumber: true, machinesDeleted: 1, machinesKept: 1, saleDeleted: true });
    const calls = vi.mocked(conn.query).mock.calls;
    expect(calls).toContainEqual(["DELETE FROM customer_equipments WHERE id = ?", ["m1"]]);
    expect(calls).toContainEqual(["UPDATE customer_equipments SET salesRecordId = '' WHERE id = ?", ["m2"]]);
    // Its lines and costs go first, by hand — orphans would only take space.
    const order = calls.map(([sql]) => String(sql));
    const saleAt = order.indexOf("DELETE FROM sales_records WHERE id = ?");
    expect(order.indexOf("DELETE FROM sales_record_items WHERE salesRecordId = ?")).toBeGreaterThan(-1);
    expect(order.indexOf("DELETE FROM sales_record_items WHERE salesRecordId = ?")).toBeLessThan(saleAt);
    expect(order.indexOf("DELETE FROM sale_cost_items WHERE salesRecordId = ?")).toBeLessThan(saleAt);
    expect(calls).toContainEqual(["DELETE FROM sales_records WHERE id = ?", ["sale-1"]]);
    expect(releaseDocNoIfLatest).toHaveBeenCalledWith(conn, "INV2026110005");
    expect(writeAudit).toHaveBeenCalledWith(conn, expect.objectContaining({ action: "doc.delete", detail: expect.stringContaining("คืนเลขเอกสาร") }));
  });

  it("takes the payments voided on an invoice along — dead rows of a document that is going", async () => {
    conn.query.mockImplementation(router([
      [/FROM acc_documents WHERE id = \? FOR UPDATE/, () => [{ ...issuedRow, salesRecordId: null }]],
      [/COUNT\(\*\) AS n FROM acc_payments/, () => [{ n: 0 }]],
      [/WHERE relatedDocId/, () => [{ n: 0 }]],
    ]));
    await deleteAccDocument("d1", actor, { confirmed: true });
    expect(vi.mocked(conn.query).mock.calls).toContainEqual(["DELETE FROM acc_payments WHERE documentId = ?", ["d1"]]);
  });

  // Step 4 — a receipt takes the payment it records along.
  describe("a receipt", () => {
    const receiptRow = { id: "re1", docType: "RE", status: "issued", docNo: "RE2026110003", salesRecordId: null, relatedDocId: "inv1", buyerName: "บริษัท เอ", totalSatang: 2033000 };
    function receiptDb() {
      conn.query.mockImplementation(router([
        [/SELECT docType, relatedDocId FROM acc_documents WHERE id = \?$/, () => [{ docType: "RE", relatedDocId: "inv1" }]],
        [/SELECT id, docType, docNo, salesRecordId, customerPoNo, vatRate FROM acc_documents WHERE id = \? FOR UPDATE/, () => [{ id: "inv1", docNo: "INV2026110001", salesRecordId: "sale-1" }]],
        [/SELECT id, docType, status, docNo, salesRecordId, relatedDocId, .*FROM acc_documents WHERE id = \? FOR UPDATE/, () => [receiptRow]],
        [/SELECT amountSatang, voidedAt, documentId FROM acc_payments WHERE receiptId/, () => [{ amountSatang: 2033000, voidedAt: null, documentId: "inv1" }]],
        [/SELECT docNo, docType, customerPoNo FROM acc_documents WHERE id = \?/, () => [{ docNo: "INV2026110001" }]],
        [/COUNT\(\*\) AS n FROM acc_payments/, () => [{ n: 0 }]],
        [/WHERE relatedDocId/, () => [{ n: 0 }]],
        [/FROM acc_counters/, () => [{ lastNo: 3 }]],
        [/COALESCE\(SUM\(amountSatang\), 0\) AS paid/, () => [{ paid: 0 }]],
        [/SELECT receiptId, externalReceiptNo FROM acc_payments/, () => []],
      ]));
    }

    it("deletes its payment, so the invoice owes that again, and the sale loses the receipt number — invoice locked first", async () => {
      receiptDb();
      const result = await deleteAccDocument("re1", actor, { confirmed: true });
      expect(result).toMatchObject({ docNo: "RE2026110003", releasedNumber: true, saleDeleted: false });
      const calls = vi.mocked(conn.query).mock.calls;
      expect(calls).toContainEqual(["DELETE FROM acc_payments WHERE receiptId = ?", ["re1"]]);
      expect(calls).toContainEqual(["UPDATE acc_documents SET paidSatang = ? WHERE id = ?", [0, "inv1"]]);
      expect(calls).toContainEqual(["UPDATE sales_records SET receiptRef = ? WHERE id = ?", ["", "sale-1"]]);
      expect(calls).toContainEqual(["DELETE FROM acc_documents WHERE id = ?", ["re1"]]);
      const order = statements();
      expect(order.findIndex((s) => s.startsWith("SELECT id, docType, docNo, salesRecordId, customerPoNo, vatRate FROM acc_documents"))).toBeLessThan(
        order.findIndex((s) => s.startsWith("SELECT id, docType, status"))
      );
      // The invoice's own history says what happened to its payment.
      expect(writeAudit).toHaveBeenCalledWith(conn, expect.objectContaining({ action: "doc.delete", documentId: "inv1", detail: expect.stringContaining("20,330.00") }));
      expect(writeAudit).toHaveBeenCalledWith(conn, expect.objectContaining({ action: "doc.delete", documentId: "re1", detail: expect.stringContaining("ลบรายการรับชำระของ INV2026110001") }));
    });

    it("says what goes with it before anything is deleted", async () => {
      vi.mocked(query).mockImplementation(router([
        [/SELECT id, docType, status, docNo, salesRecordId, relatedDocId, salesOrderId FROM acc_documents WHERE id = \?/, () => [receiptRow]],
        [/SELECT amountSatang, voidedAt, documentId FROM acc_payments WHERE receiptId/, () => [{ amountSatang: 2033000, voidedAt: null, documentId: "inv1" }]],
        [/SELECT docNo, docType, customerPoNo FROM acc_documents WHERE id = \?/, () => [{ docNo: "INV2026110001" }]],
        [/COUNT\(\*\) AS n/, () => [{ n: 0 }]],
        [/FROM acc_counters/, () => [{ lastNo: 3 }]],
      ]) as never);
      expect(await deletionImpact("re1")).toMatchObject({
        isLatestNumber: true,
        livePayments: 0,
        receiptPayment: { amountSatang: 2033000, voided: false, invoiceId: "inv1", invoiceNo: "INV2026110001" },
      });
    });
  });
});

describe("peekNextDocNo", () => {
  it("is past both the counter and the highest number on a document", async () => {
    vi.mocked(query).mockImplementation(router([
      [/FROM acc_counters/, () => [{ lastNo: 5 }]],
      [/MAX\(docNo\)/, () => [{ maxNo: "INV2026110007" }]],
    ]) as never);
    expect(await peekNextDocNo("INV", "2026-11-18")).toBe("INV2026110008");
  });
});

describe("listAccDocuments", () => {
  it("keeps to the type and range, searches with % and _ taken literally, newest first and by number within a day", async () => {
    vi.mocked(query).mockResolvedValue([[], []] as never);
    await listAccDocuments({ type: "INV", from: "2026-01-01", to: "2027-01-01", q: "50%_off" });
    const [sql, params] = vi.mocked(query).mock.calls[0];
    expect(sql).toContain("ORDER BY issueDate DESC, docNo DESC");
    expect(sql).toContain("ESCAPE '!'");
    expect(params).toEqual(["INV", "2026-01-01", "2027-01-01", "%50!%!_off%", "%50!%!_off%", "%50!%!_off%", "%50!%!_off%"]);
  });

  it("each document's item names, in their order, once each — read for the whole list at once", async () => {
    vi.mocked(query).mockImplementation(router([
      [/FROM acc_document_lines WHERE documentId IN/, () => [
        { documentId: "d1", name: "COMETECH QC-548D2 (5kN)" },
        { documentId: "d1", name: "ตุ้มน้ำหนัก 1 kg" },
        { documentId: "d1", name: "COMETECH QC-548D2 (5kN)" },
        { documentId: "d2", name: "  " },
      ]],
      [/FROM acc_documents d WHERE/, () => [
        { id: "d1", docType: "INV", docNo: "INV2026110004", status: "issued", totalSatang: 100 },
        { id: "d2", docType: "INV", docNo: "INV2026110005", status: "issued", totalSatang: 100 },
        { id: "d3", docType: "INV", docNo: "INV2026110006", status: "issued", totalSatang: 100 },
      ]],
    ]) as never);
    const rows = await listAccDocuments({ type: "INV" });
    expect(rows.map((r) => r.lineNames)).toEqual([["COMETECH QC-548D2 (5kN)", "ตุ้มน้ำหนัก 1 kg"], [], []]);
    const lineReads = vi.mocked(query).mock.calls.filter(([sql]) => /FROM acc_document_lines/.test(String(sql)));
    expect(lineReads).toHaveLength(1);
    expect(String(lineReads[0][0])).toMatch(/ORDER BY sortOrder ASC/);
    expect(lineReads[0][1]).toEqual(["d1", "d2", "d3"]);
  });

  it("an empty list asks nothing more", async () => {
    vi.mocked(query).mockResolvedValue([[], []] as never);
    expect(await listAccDocuments({ type: "INV" })).toEqual([]);
    expect(vi.mocked(query).mock.calls.some(([sql]) => /acc_document_lines/.test(String(sql)))).toBe(false);
  });

  it("names a receipt's invoice", async () => {
    vi.mocked(query).mockResolvedValue([[{ id: "re1", docType: "RE", docNo: "RE2026110001", status: "issued", relatedDocId: "inv1", relatedDocNo: "INV2026110001", totalSatang: 100 }], []] as never);
    const [row] = await listAccDocuments({ type: "RE" });
    expect(row).toMatchObject({ relatedDocId: "inv1", relatedDocNo: "INV2026110001" });
  });

  // v64: the list's status and owed figure need what the invoice's debit notes added, beside what its credit notes took off.
  it("each row carries what its debit notes added — read in the SELECT, a number (BIGINT comes as a string), 0 when there is none", async () => {
    vi.mocked(query).mockResolvedValue([[
      { id: "d1", docType: "INV", docNo: "INV2026110004", status: "issued", totalSatang: 100, creditedSatang: "20", debitedSatang: "35" },
      { id: "d2", docType: "INV", docNo: "INV2026110005", status: "issued", totalSatang: 100, creditedSatang: 0, debitedSatang: null },
      { id: "d3", docType: "INV", docNo: "INV2026110006", status: "issued", totalSatang: 100 },
    ], []] as never);
    const rows = await listAccDocuments({ type: "INV" });
    expect(rows.map((r) => [r.creditedSatang, r.debitedSatang])).toEqual([[20, 35], [0, 0], [0, 0]]);
    expect(String(vi.mocked(query).mock.calls[0][0])).toMatch(/creditedSatang,\s*debitedSatang/);
  });
});

// v64 — what is still owed across the invoices (the cards on the list) counts the debit notes, by the ONE net form.
describe("documentSummary", () => {
  it("asks for what is owed and overdue by the net form (total − credit notes + debit notes) — never the old 'paid + credited < total'", async () => {
    vi.mocked(query).mockResolvedValue([[{ outstanding: "107000", outstandingCount: "1", overdue: "107000", overdueCount: "1", issuedInMonth: "1070000" }], []] as never);
    const summary = await documentSummary("2026-12-12", "2026-12-01", "2027-01-01");
    // 10,700.00 paid in full but for a debit note of 1,070.00: it is owed, and it is counted.
    expect(summary).toEqual({ outstandingSatang: 107000, outstandingCount: 1, overdueSatang: 107000, overdueCount: 1, issuedInMonthSatang: 1070000 });
    const sql = String(vi.mocked(query).mock.calls[0][0]);
    expect(sql).toContain(`status = 'issued' AND ${owingSql()}`);
    // The sums add up what is owed: the net total less what was paid, for the outstanding and the overdue alike.
    expect(sql.split(`THEN ${netTotalSql()} - paidSatang END`)).toHaveLength(3);
    expect(sql).not.toContain("paidSatang + creditedSatang");
    expect(sql).not.toContain("totalSatang - creditedSatang - paidSatang");
    expect(vi.mocked(query).mock.calls[0][1]).toEqual(["2026-12-12", "2026-12-12", "2026-12-01", "2027-01-01"]);
  });

  it("answers 0 for everything when there is no invoice at all", async () => {
    vi.mocked(query).mockResolvedValue([[], []] as never);
    expect(await documentSummary("2026-12-12", "2026-12-01", "2027-01-01")).toEqual({
      outstandingSatang: 0, outstandingCount: 0, overdueSatang: 0, overdueCount: 0, issuedInMonthSatang: 0,
    });
  });
});

// Step 3 — an invoice issued elsewhere, recorded here.
describe("recordExternalInvoice", () => {
  const FIELDS = { docNo: "IV-2569/0042", externalNote: "แฟ้มใบกำกับ 2569", vatSatangOverride: 406002 };
  const recorded = () =>
    vi.mocked(query).mockImplementation(router([
      [/WHERE docType = 'INV' AND docNo = \? LIMIT 1/, () => []],
      [/FROM products WHERE id IN/, () => []],
      [/FROM acc_documents WHERE id/, () => [{ ...DOC_ROW, status: "issued", source: "external", docNo: FIELDS.docNo }]],
      [/FROM acc_document_lines/, () => [LINE_ROW]],
    ]) as never);

  it("records it as issued, with its own number, where the paper is kept, the VAT as printed — and its sale", async () => {
    recorded();
    conn.query.mockResolvedValue([{}, []]);
    await recordExternalInvoice(INPUT, FIELDS, actor);

    const insert = vi.mocked(conn.query).mock.calls.find(([sql]) => String(sql).startsWith("INSERT INTO acc_documents"))!;
    const cols = String(insert[0]).match(/\(([^)]+)\) VALUES/)![1].split(", ");
    const at = (col: string) => (insert[1] as unknown[])[cols.indexOf(col)];
    expect(at("status")).toBe("issued");
    expect(at("source")).toBe("external");
    expect(at("docNo")).toBe("IV-2569/0042");
    expect(at("externalNote")).toBe("แฟ้มใบกำกับ 2569");
    expect(at("vatSatang")).toBe(406002);
    expect(at("totalSatang")).toBe(6206002);
    expect(allocateDocNo).not.toHaveBeenCalled(); // never one of our numbers
    const prepared = vi.mocked(insertPreparedSaleTx).mock.calls[0][1] as { v: Record<string, unknown> };
    expect(prepared.v.invoiceRef).toBe("IV-2569/0042");
    expect(writeAudit).toHaveBeenCalledWith(conn, expect.objectContaining({ action: "doc.issue", detail: expect.stringContaining("บันทึกเอกสารจากภายนอก") }));
  });

  it("refuses a number already recorded, before opening a transaction", async () => {
    vi.mocked(query).mockImplementation(router([[/WHERE docType = 'INV' AND docNo = \? LIMIT 1/, () => [{ id: "other" }]]]) as never);
    await expect(recordExternalInvoice(INPUT, FIELDS, actor)).rejects.toMatchObject({ status: 409, message: "เลขที่ IV-2569/0042 บันทึกไว้แล้ว" });
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it("says so when the database refuses a number that arrived at the same moment", async () => {
    recorded();
    vi.mocked(withTransaction).mockRejectedValueOnce(Object.assign(new Error("dup"), { code: "ER_DUP_ENTRY" }));
    await expect(recordExternalInvoice(INPUT, FIELDS, actor)).rejects.toMatchObject({ status: 409 });
  });

  it("refuses a number shaped like ours, and a VAT a typo away from the system's", async () => {
    await expect(recordExternalInvoice(INPUT, { ...FIELDS, docNo: "INV2026110001" }, actor)).rejects.toMatchObject({ status: 400 });
    await expect(recordExternalInvoice(INPUT, { ...FIELDS, vatSatangOverride: 40600 }, actor)).rejects.toMatchObject({ status: 400 });
    expect(withTransaction).not.toHaveBeenCalled();
  });
});

describe("updateExternalReference", () => {
  it("fixes the number and the storage note, with the reason in the audit log — the sale's number follows", async () => {
    vi.mocked(query).mockImplementation(router([
      [/FROM acc_documents WHERE id/, () => [{ ...DOC_ROW, status: "issued", source: "external" }]],
      [/FROM acc_document_lines/, () => [LINE_ROW]],
    ]) as never);
    conn.query.mockImplementation(router([
      [/FOR UPDATE/, () => [{ source: "external", docNo: "IV-42", externalNote: "แฟ้ม", salesRecordId: "sale-1" }]],
      [/AND id <>/, () => []],
    ]));
    await updateExternalReference("d1", { docNo: "IV-0042", externalNote: "แฟ้ม", reason: "พิมพ์เลขผิด" }, actor);
    expect(vi.mocked(conn.query).mock.calls).toContainEqual(["UPDATE sales_records SET invoiceRef = ? WHERE id = ?", ["IV-0042", "sale-1"]]);
    expect(writeAudit).toHaveBeenCalledWith(conn, expect.objectContaining({ detail: "แก้ เลขที่ IV-42 → IV-0042 · เหตุผล: พิมพ์เลขผิด" }));
  });

  it("wants a reason, and only for an outside document", async () => {
    await expect(updateExternalReference("d1", { docNo: "IV-1", externalNote: "แฟ้ม", reason: " " }, actor)).rejects.toMatchObject({ status: 400 });
    conn.query.mockImplementation(router([[/FOR UPDATE/, () => [{ source: "internal", docNo: "INV2026110001", externalNote: "", salesRecordId: null }]]]));
    await expect(updateExternalReference("d1", { docNo: "IV-1", externalNote: "แฟ้ม", reason: "ผิด" }, actor)).rejects.toMatchObject({ status: 409 });
  });
});

// Step 5 — an invoice that delivers (part of) a customer PO.
describe("delivering from a customer PO", () => {
  const FROM_PO: InvoiceInput = { ...INPUT, salesOrderId: "so1", lines: [{ ...INPUT.lines[0], sourceLineId: "a" }] };
  const PO_LINES = [{ id: "a", name: "เครื่องชั่ง AND GR-200", unit: "เครื่อง", qty: "2.00" }];
  /**
   * PO so1: line a, 2 scales. `earlier`: what issued invoice inv0 already
   * delivered of it. `d1` — the invoice at hand — sends 1 and counts once it
   * is issued (not while it is the invoice being checked).
   */
  const poDb = (earlier: string | null, order: Record<string, unknown> = { docType: "SO", status: "issued" }): Handler[] => [
    [/SELECT docType, status, vatRate FROM acc_documents WHERE id = \?/, () => [order]],
    [/SELECT id, name, unit, qty FROM acc_document_lines WHERE documentId = \?/, () => PO_LINES],
    [/WHERE salesOrderId = \? AND docType = 'INV' AND status = 'issued'/, (params) => [
      ...(earlier ? [{ id: "inv0" }] : []),
      ...(params.length === 1 ? [{ id: "d1" }] : []),
    ]],
    [/SELECT sourceLineId, qty FROM acc_document_lines WHERE documentId IN/, (params) => [
      ...(earlier && params.includes("inv0") ? [{ sourceLineId: "a", qty: earlier }] : []),
      ...(params.includes("d1") ? [{ sourceLineId: "a", qty: "1.00" }] : []),
    ]],
  ];
  const insertOf = (table: string) => {
    const call = vi.mocked(conn.query).mock.calls.find(([sql]) => String(sql).startsWith(`INSERT INTO ${table}`))!;
    const cols = String(call[0]).match(/\(([^)]+)\) VALUES/)![1].split(", ");
    return (col: string) => (call[1] as unknown[])[cols.indexOf(col)];
  };

  it("a draft keeps its PO and the PO line each of its lines delivers", async () => {
    vi.mocked(query).mockImplementation(router([...poDb(null), [/FROM acc_documents WHERE id/, () => [DOC_ROW]], [/FROM acc_document_lines/, () => [LINE_ROW]]]) as never);
    conn.query.mockResolvedValue([{}, []]);
    await createInvoiceDraft(FROM_PO, actor);
    expect(insertOf("acc_documents")("salesOrderId")).toBe("so1");
    expect(insertOf("acc_document_lines")("sourceLineId")).toBe("a");
  });

  it("an invoice not from a PO drops any PO pointer it was sent", async () => {
    vi.mocked(query).mockImplementation(router([[/FROM acc_documents WHERE id/, () => [DOC_ROW]], [/FROM acc_document_lines/, () => [LINE_ROW]]]) as never);
    conn.query.mockResolvedValue([{}, []]);
    await createInvoiceDraft({ ...FROM_PO, salesOrderId: "" }, actor);
    expect(insertOf("acc_documents")("salesOrderId")).toBeNull();
    expect(insertOf("acc_document_lines")("sourceLineId")).toBeNull();
  });

  it("a draft that takes more than the PO still holds is refused before anything is written", async () => {
    vi.mocked(query).mockImplementation(router(poDb("2.00")) as never);
    await expect(createInvoiceDraft(FROM_PO, actor)).rejects.toMatchObject({ status: 409, message: '"เครื่องชั่ง AND GR-200" ใน PO นี้ส่งครบแล้ว' });
    expect(withTransaction).not.toHaveBeenCalled();
  });

  const loadDelivery = () =>
    vi.mocked(query).mockImplementation(router([
      [/FROM acc_documents WHERE id/, () => [{ ...DOC_ROW, salesOrderId: "so1" }]],
      [/FROM acc_document_lines/, () => [{ ...LINE_ROW, sourceLineId: "a" }]],
      [/FROM products WHERE id IN/, () => [{ id: "p1", categoryId: 4 }]],
    ]) as never);
  const draftLock: Handler = [/SELECT status, updatedAt FROM acc_documents WHERE id = \? FOR UPDATE/, () => [{ status: "draft", updatedAt: DOC_ROW.updatedAt }]];

  it("issuing locks the invoice, then the PO, checks it BEFORE the number is spent — then ties the sale to the PO's deal and re-sums what was delivered", async () => {
    loadDelivery();
    conn.query.mockImplementation(router([draftLock, ...poDb("0.50")]));
    await issueInvoice("d1", actor, DOC_ROW.updatedAt);

    const order = statements();
    const invoiceLock = order.indexOf("SELECT status, updatedAt FROM acc_documents WHERE id = ? FOR UPDATE");
    const orderLock = order.indexOf("SELECT docType, status, vatRate FROM acc_documents WHERE id = ? FOR UPDATE");
    expect(invoiceLock).toBeGreaterThan(-1);
    expect(orderLock).toBeGreaterThan(invoiceLock);
    expect(vi.mocked(conn.query).mock.invocationCallOrder[orderLock]).toBeLessThan(vi.mocked(allocateDocNo).mock.invocationCallOrder[0]);

    const calls = vi.mocked(conn.query).mock.calls;
    expect(calls).toContainEqual(["UPDATE sales_records SET dealId = ? WHERE id = ?", ["so1", "sale-1"]]);
    // 0.50 earlier + 1 now — a re-sum over the issued invoices, never `+ ?`.
    expect(calls).toContainEqual(["UPDATE acc_document_lines SET deliveredQty = ? WHERE id = ?", [1.5, "a"]]);
    expect(order.findIndex((s) => s.startsWith("UPDATE acc_document_lines SET deliveredQty"))).toBeGreaterThan(
      order.findIndex((s) => s.startsWith("UPDATE acc_documents SET status = 'issued'"))
    );
  });

  it("issuing more than the PO still holds is refused — no number spent, no sale", async () => {
    loadDelivery();
    conn.query.mockImplementation(router([draftLock, ...poDb("1.50")]));
    await expect(issueInvoice("d1", actor)).rejects.toMatchObject({ status: 409, message: 'ส่ง "เครื่องชั่ง AND GR-200" เกินจำนวนที่เหลือใน PO — เหลือ 0.5 เครื่อง' });
    expect(allocateDocNo).not.toHaveBeenCalled();
    expect(insertPreparedSaleTx).not.toHaveBeenCalled();
  });

  it("issuing from a PO cancelled since the draft was saved is refused", async () => {
    loadDelivery();
    conn.query.mockImplementation(router([draftLock, ...poDb(null, { docType: "SO", status: "void" })]));
    await expect(issueInvoice("d1", actor)).rejects.toMatchObject({ status: 409, message: "PO ลูกค้านี้ถูกยกเลิกแล้ว — ส่งของจาก PO นี้ไม่ได้" });
    expect(allocateDocNo).not.toHaveBeenCalled();
  });

  it("an invoice from elsewhere, recorded against a PO: checked without counting itself, tied to the deal", async () => {
    vi.mocked(query).mockImplementation(router([
      ...poDb(null),
      [/WHERE docType = 'INV' AND docNo = \? LIMIT 1/, () => []],
      [/FROM products WHERE id IN/, () => []],
      [/FROM acc_documents WHERE id/, () => [{ ...DOC_ROW, status: "issued", source: "external", docNo: "IV-1", salesOrderId: "so1" }]],
      [/FROM acc_document_lines/, () => [LINE_ROW]],
    ]) as never);
    conn.query.mockImplementation(router(poDb(null)));
    await recordExternalInvoice(FROM_PO, { docNo: "IV-1", externalNote: "แฟ้ม", vatSatangOverride: null }, actor);
    const newId = insertOf("acc_documents")("id");
    const check = vi.mocked(conn.query).mock.calls.find(([sql]) => String(sql).includes("status = 'issued' AND id <> ?"))!;
    expect(check[1]).toEqual(["so1", newId]);
    expect(vi.mocked(conn.query).mock.calls).toContainEqual(["UPDATE sales_records SET dealId = ? WHERE id = ?", ["so1", "sale-1"]]);
  });

  it("deleting a delivery locks the PO after the invoice and gives the quantity back", async () => {
    conn.query.mockImplementation(router([
      [/SELECT docType, relatedDocId FROM acc_documents WHERE id = \?$/, () => [{ docType: "INV", relatedDocId: null }]],
      [/SELECT id, docType, status, docNo, salesRecordId, relatedDocId, .*FROM acc_documents WHERE id = \? FOR UPDATE/, () => [{
        id: "d1", docType: "INV", status: "issued", docNo: "INV2026110005", salesRecordId: null, relatedDocId: null,
        salesOrderId: "so1", customerPoNo: "PO-1", buyerName: "บริษัท เอ", totalSatang: 6206000,
      }]],
      [/COUNT\(\*\) AS n/, () => [{ n: 0 }]],
      [/SELECT id FROM acc_documents WHERE id = \? FOR UPDATE/, () => [{ id: "so1" }]],
      [/FROM acc_counters/, () => [{ lastNo: 9 }]],
      [/SELECT id, name, unit, qty FROM acc_document_lines/, () => PO_LINES],
    ]));
    await deleteAccDocument("d1", actor, { confirmed: true });
    const order = statements();
    const invoiceLock = order.findIndex((s) => s.startsWith("SELECT id, docType, status"));
    const orderLock = order.indexOf("SELECT id FROM acc_documents WHERE id = ? FOR UPDATE");
    const deleted = order.indexOf("DELETE FROM acc_documents WHERE id = ?");
    expect(orderLock).toBeGreaterThan(invoiceLock);
    expect(orderLock).toBeLessThan(deleted);
    expect(vi.mocked(conn.query).mock.calls).toContainEqual(["UPDATE acc_document_lines SET deliveredQty = ? WHERE id = ?", [0, "a"]]);
    expect(order.findIndex((s) => s.startsWith("UPDATE acc_document_lines SET deliveredQty"))).toBeGreaterThan(deleted);
    expect(writeAudit).toHaveBeenCalledWith(conn, expect.objectContaining({ action: "doc.delete", detail: expect.stringContaining("คืนจำนวนที่ส่งให้ PO ลูกค้า") }));
  });

  it("before deleting a delivery, says which PO its quantities go back to — a draft took nothing, so gives nothing back", async () => {
    const delivery = { id: "d1", docType: "INV", status: "issued", docNo: "INV2026110005", salesRecordId: null, relatedDocId: null, salesOrderId: "so1" };
    const impactDb = (row: Record<string, unknown>) =>
      vi.mocked(query).mockImplementation(router([
        [/SELECT id, docType, status, docNo, salesRecordId, relatedDocId, salesOrderId FROM acc_documents WHERE id = \?/, () => [row]],
        [/SELECT customerPoNo FROM acc_documents WHERE id = \?/, () => [{ customerPoNo: "PO-6611" }]],
        [/COUNT\(\*\) AS n/, () => [{ n: 0 }]],
      ]) as never);
    impactDb(delivery);
    expect(await deletionImpact("d1")).toMatchObject({ fromOrder: { id: "so1", customerPoNo: "PO-6611" } });
    impactDb({ ...delivery, status: "draft", docNo: null });
    expect(await deletionImpact("d1")).toMatchObject({ fromOrder: null });
  });

  // Step 6 — a delivery deducting the PO's deposit, before VAT.
  describe("with a deposit", () => {
    /** One deposit of 32,100.00 (30,000.00 before VAT) on the PO; `deducted` by other issued invoices. */
    const depositDb = (deducted: number): Handler[] => [
      [/SELECT id, amountSatang, receiptId FROM acc_payments WHERE documentId = \? AND voidedAt IS NULL/, () => [{ id: "p1", amountSatang: 3210000, receiptId: "re1" }]],
      [/SELECT id, vatBaseSatang FROM acc_documents WHERE id IN/, () => [{ id: "re1", vatBaseSatang: 3000000 }]],
      [/COALESCE\(SUM\(depositSatang\), 0\) AS d/, () => [{ d: deducted }]],
    ];
    // 58,000.00 less a 10,000.00 deposit → base 48,000.00, VAT 3,360.00
    const withDeposit = { ...DOC_ROW, salesOrderId: "so1", depositSatang: 1000000, vatBaseSatang: 4800000, vatSatang: 336000, totalSatang: 5136000 };
    const loadDepositDelivery = () =>
      vi.mocked(query).mockImplementation(router([
        [/FROM acc_documents WHERE id/, () => [withDeposit]],
        [/FROM acc_document_lines/, () => [{ ...LINE_ROW, sourceLineId: "a" }]],
        [/FROM products WHERE id IN/, () => [{ id: "p1", categoryId: 4 }]],
      ]) as never);

    it("issuing checks the deduction against what is left of the deposits, under the PO's lock, before the number is spent — the sale keeps the full value", async () => {
      loadDepositDelivery();
      conn.query.mockImplementation(router([draftLock, ...depositDb(0), ...poDb(null)]));
      await issueInvoice("d1", actor, DOC_ROW.updatedAt);
      const order = statements();
      const orderLock = order.indexOf("SELECT docType, status, vatRate FROM acc_documents WHERE id = ? FOR UPDATE");
      const deposits = order.indexOf("SELECT id, amountSatang, receiptId FROM acc_payments WHERE documentId = ? AND voidedAt IS NULL FOR UPDATE");
      expect(deposits).toBeGreaterThan(orderLock);
      expect(vi.mocked(conn.query).mock.invocationCallOrder[deposits]).toBeLessThan(vi.mocked(allocateDocNo).mock.invocationCallOrder[0]);
      const saleInput = vi.mocked(prepareSaleWithLineItems).mock.calls[0][0];
      expect(saleInput.items[0]).toMatchObject({ totalAmount: 58000 });
    });

    it("refuses to deduct more than is left of the deposits — no number spent", async () => {
      loadDepositDelivery();
      conn.query.mockImplementation(router([draftLock, ...depositDb(2500000), ...poDb(null)]));
      await expect(issueInvoice("d1", actor)).rejects.toMatchObject({ status: 409, message: "หักมัดจำเกินมัดจำที่เหลือ — เหลือ 5,000.00 บาท (ก่อน VAT)" });
      expect(allocateDocNo).not.toHaveBeenCalled();
    });

    it("an invoice not from a PO deducts no deposit, whatever it was sent", async () => {
      vi.mocked(query).mockImplementation(router([[/FROM acc_documents WHERE id/, () => [DOC_ROW]], [/FROM acc_document_lines/, () => [LINE_ROW]]]) as never);
      conn.query.mockResolvedValue([{}, []]);
      await createInvoiceDraft({ ...INPUT, depositSatang: 1000000 }, actor);
      expect(insertOf("acc_documents")("depositSatang")).toBe(0);
      expect(insertOf("acc_documents")("vatBaseSatang")).toBe(5800000);
    });

    it("records an outside invoice paid in full by the deposit — it comes to nothing and is still recorded", async () => {
      vi.mocked(query).mockImplementation(router([
        ...poDb(null),
        ...depositDb(0),
        [/WHERE docType = 'INV' AND docNo = \? LIMIT 1/, () => []],
        [/FROM products WHERE id IN/, () => []],
        [/FROM acc_documents WHERE id/, () => [{ ...withDeposit, status: "issued", source: "external", docNo: "IV-9" }]],
        [/FROM acc_document_lines/, () => [LINE_ROW]],
      ]) as never);
      conn.query.mockImplementation(router([...depositDb(0), ...poDb(null)]));
      const paidAhead = { ...FROM_PO, lines: [{ ...FROM_PO.lines[0], unitPriceSatang: 3000000 }], depositSatang: 3000000 };
      await recordExternalInvoice(paidAhead, { docNo: "IV-9", externalNote: "แฟ้ม", vatSatangOverride: null }, actor);
      expect(insertOf("acc_documents")("totalSatang")).toBe(0);
      expect(insertOf("acc_documents")("depositSatang")).toBe(3000000);
    });
  });

  describe("a deposit's receipt", () => {
    const receiptDb = (deducted: number) =>
      conn.query.mockImplementation(router([
        [/SELECT docType, relatedDocId FROM acc_documents WHERE id = \?$/, () => [{ docType: "RE", relatedDocId: "so1" }]],
        [/SELECT id, docType, docNo, salesRecordId, customerPoNo, vatRate FROM acc_documents WHERE id = \? FOR UPDATE/, () => [{ id: "so1", docType: "SO", docNo: null, salesRecordId: null, customerPoNo: "PO-6611", vatRate: "7.00" }]],
        [/SELECT id, docType, status, docNo, salesRecordId, relatedDocId, .*FROM acc_documents WHERE id = \? FOR UPDATE/, () => [{
          id: "re1", docType: "RE", status: "issued", docNo: "RE2026110007", salesRecordId: null, relatedDocId: "so1", salesOrderId: null, customerPoNo: "PO-6611",
          buyerName: "บริษัท เอ", totalSatang: 3210000, vatBaseSatang: 3000000,
        }]],
        [/SELECT amountSatang, voidedAt, documentId FROM acc_payments WHERE receiptId/, () => [{ amountSatang: 3210000, voidedAt: null, documentId: "so1" }]],
        [/SELECT docNo, docType, customerPoNo FROM acc_documents WHERE id = \?/, () => [{ docNo: null, docType: "SO", customerPoNo: "PO-6611" }]],
        [/COUNT\(\*\) AS n/, () => [{ n: 0 }]],
        [/SELECT id, amountSatang, receiptId FROM acc_payments WHERE documentId = \? AND voidedAt IS NULL/, () => [{ id: "p1", amountSatang: 3210000, receiptId: "re1" }]],
        [/SELECT id, vatBaseSatang FROM acc_documents WHERE id IN/, () => [{ id: "re1", vatBaseSatang: 3000000 }]],
        [/COALESCE\(SUM\(depositSatang\), 0\) AS d/, () => [{ d: deducted }]],
        [/FROM acc_counters/, () => [{ lastNo: 7 }]],
        [/COALESCE\(SUM\(amountSatang\), 0\) AS paid/, () => [{ paid: 0 }]],
      ]));

    it("cannot be deleted while an invoice has deducted that deposit", async () => {
      receiptDb(1000000);
      await expect(deleteAccDocument("re1", actor, { confirmed: true })).rejects.toMatchObject({ status: 409, message: expect.stringContaining("ลบใบแจ้งหนี้ที่หักมัดจำก่อน") });
      expect(statements()).not.toContain("DELETE FROM acc_documents WHERE id = ?");
    });

    it("goes with its deposit otherwise — the PO's history says so", async () => {
      receiptDb(0);
      await deleteAccDocument("re1", actor, { confirmed: true });
      const calls = vi.mocked(conn.query).mock.calls;
      expect(calls).toContainEqual(["DELETE FROM acc_payments WHERE receiptId = ?", ["re1"]]);
      expect(calls).toContainEqual(["UPDATE acc_documents SET paidSatang = ? WHERE id = ?", [0, "so1"]]);
      expect(writeAudit).toHaveBeenCalledWith(conn, expect.objectContaining({ documentId: "so1", docNo: "PO-6611", detail: "ลบใบเสร็จมัดจำ RE2026110007 · เงินมัดจำ 32,100.00 บาท ถูกลบด้วย" }));
    });

    it("says before deleting that it is a deposit, of which PO", async () => {
      vi.mocked(query).mockImplementation(router([
        [/SELECT id, docType, status, docNo, salesRecordId, relatedDocId, salesOrderId FROM acc_documents WHERE id = \?/, () => [{ id: "re1", docType: "RE", status: "issued", docNo: "RE2026110007", salesRecordId: null, relatedDocId: "so1", salesOrderId: null }]],
        [/SELECT amountSatang, voidedAt, documentId FROM acc_payments WHERE receiptId/, () => [{ amountSatang: 3210000, voidedAt: null, documentId: "so1" }]],
        [/SELECT docNo, docType, customerPoNo FROM acc_documents WHERE id = \?/, () => [{ docNo: null, docType: "SO", customerPoNo: "PO-6611" }]],
        [/COUNT\(\*\) AS n/, () => [{ n: 0 }]],
      ]) as never);
      expect((await deletionImpact("re1"))!.receiptPayment).toEqual({ amountSatang: 3210000, voided: false, invoiceId: "so1", invoiceNo: "PO PO-6611", deposit: true, billing: false, invoiceIds: ["so1"] });
    });
  });

  describe("the customer PO itself", () => {
    const soRow = {
      id: "so1", docType: "SO", status: "issued", docNo: null, salesRecordId: null, relatedDocId: null, salesOrderId: null,
      customerPoNo: "PO-6611", buyerName: "บริษัท เอ", totalSatang: 10700000,
    };
    /** `invoices` delivered from it, `receipts` of its deposits (voided ones too), `deposits` live, commission `payouts` marked (undone ones too). */
    const soDb = (invoices: number, receipts = 0, deposits = 0, payouts = 0) =>
      conn.query.mockImplementation(router([
        [/SELECT docType, relatedDocId FROM acc_documents WHERE id = \?$/, () => [{ docType: "SO", relatedDocId: null }]],
        [/SELECT id, docType, status, docNo, salesRecordId, relatedDocId, .*FROM acc_documents WHERE id = \? FOR UPDATE/, () => [soRow]],
        [/COUNT\(\*\) AS n FROM acc_payments/, () => [{ n: deposits }]],
        [/WHERE relatedDocId = \? OR salesOrderId = \?/, () => [{ n: invoices + receipts }]],
        [/COUNT\(\*\) AS n FROM acc_documents WHERE salesOrderId = \? FOR UPDATE/, () => [{ n: invoices }]],
        [/COUNT\(\*\) AS n FROM acc_commission_payouts WHERE salesOrderId = \? FOR UPDATE/, () => [{ n: payouts }]],
      ]));

    it("cannot be deleted once a commission was marked paid on it — undone or not, its history stays", async () => {
      soDb(0, 0, 0, 1);
      await expect(deleteAccDocument("so1", actor, { confirmed: true })).rejects.toMatchObject({
        status: 409,
        message: "มีประวัติการจ่ายค่าคอมของ PO นี้ — ลบไม่ได้ กด ยกเลิก PO แทน",
      });
      expect(statements()).not.toContain("DELETE FROM acc_documents WHERE id = ?");
    });

    it("cannot be deleted while an invoice delivers from it — cancelling is the way", async () => {
      soDb(1);
      await expect(deleteAccDocument("so1", actor, { confirmed: true })).rejects.toMatchObject({
        status: 409,
        message: "มีใบแจ้งหนี้ที่ส่งของจาก PO นี้แล้ว — ลบใบแจ้งหนี้นั้นก่อน หรือกด ยกเลิก PO แทน",
      });
      expect(statements()).not.toContain("DELETE FROM acc_documents WHERE id = ?");
    });

    it("cannot be deleted while it holds a deposit, or a deposit's receipt", async () => {
      soDb(0, 1, 1);
      await expect(deleteAccDocument("so1", actor, { confirmed: true })).rejects.toMatchObject({
        status: 409,
        message: "PO นี้มีเงินมัดจำแล้ว — ยกเลิกรายการมัดจำก่อนจึงจะลบได้",
      });
      soDb(0, 1, 0);
      await expect(deleteAccDocument("so1", actor, { confirmed: true })).rejects.toMatchObject({
        status: 409,
        message: expect.stringContaining("มีใบเสร็จมัดจำของ PO นี้"),
      });
    });

    it("goes with its lines and its plan otherwise, named by the customer's PO number — no number of ours to give back", async () => {
      soDb(0);
      const result = await deleteAccDocument("so1", actor, { confirmed: true });
      expect(result).toMatchObject({ releasedNumber: false, saleDeleted: false });
      expect(statements()).toContain("DELETE FROM acc_document_lines WHERE documentId = ?");
      expect(vi.mocked(conn.query).mock.calls).toContainEqual(["DELETE FROM acc_plan_items WHERE salesOrderId = ?", ["so1"]]);
      expect(releaseDocNoIfLatest).not.toHaveBeenCalled();
      expect(writeAudit).toHaveBeenCalledWith(conn, expect.objectContaining({ action: "doc.delete", docNo: "PO-6611", detail: expect.stringMatching(/^ลบ · PO ลูกค้า PO-6611 · /) }));
    });
  });
});

// Step 7 — billing notes.
describe("deleting around a billing note", () => {
  it("refuses to delete an invoice while an open billing note lists it", async () => {
    conn.query.mockImplementation(router([
      [/SELECT docType, relatedDocId FROM acc_documents WHERE id = \?$/, () => [{ docType: "INV", relatedDocId: null }]],
      [/SELECT id, docType, status, docNo, salesRecordId, relatedDocId, .*FROM acc_documents WHERE id = \? FOR UPDATE/, () => [{
        id: "d1", docType: "INV", status: "issued", docNo: "INV2026110005", salesRecordId: null, relatedDocId: null, salesOrderId: null, customerPoNo: "", buyerName: "บริษัท เอ", totalSatang: 6206000,
      }]],
      [/COUNT\(\*\) AS n/, () => [{ n: 0 }]],
      [/FROM acc_billing_items bi JOIN acc_documents b/, () => [{ docNo: "BN2026110001" }]],
    ]));
    await expect(deleteAccDocument("d1", actor, { confirmed: true })).rejects.toMatchObject({
      status: 409,
      message: "ใบนี้อยู่ในใบวางบิล BN2026110001 — ยกเลิกหรือลบใบวางบิลนั้นก่อน",
    });
  });

  const noteDb = (live: number, receipts = 0) =>
    conn.query.mockImplementation(router([
      [/SELECT docType, relatedDocId FROM acc_documents WHERE id = \?$/, () => [{ docType: "BN", relatedDocId: null }]],
      [/SELECT id, docType, status, docNo, salesRecordId, relatedDocId, .*FROM acc_documents WHERE id = \? FOR UPDATE/, () => [{
        id: "bn1", docType: "BN", status: "issued", docNo: "BN2026110001", salesRecordId: null, relatedDocId: null, salesOrderId: null, customerPoNo: "", buyerName: "บริษัท เอ", totalSatang: 160500,
      }]],
      [/COUNT\(\*\) AS n FROM acc_payments WHERE billingNoteId = \?/, () => [{ n: live }]],
      [/WHERE relatedDocId = \? OR salesOrderId = \?/, () => [{ n: receipts }]],
      [/FROM acc_counters/, () => [{ lastNo: 1 }]],
    ]));

  it("refuses to delete a billing note money came in against, or one with its receipts left", async () => {
    noteDb(2);
    await expect(deleteAccDocument("bn1", actor, { confirmed: true })).rejects.toMatchObject({ status: 409, message: expect.stringContaining("มีการรับชำระแล้ว") });
    noteDb(0, 1);
    await expect(deleteAccDocument("bn1", actor, { confirmed: true })).rejects.toMatchObject({ status: 409, message: expect.stringContaining("มีใบเสร็จตามใบวางบิลนี้") });
  });

  it("deletes a billing note with its list; the payments voided on it stop pointing at it; its number goes back", async () => {
    noteDb(0);
    const result = await deleteAccDocument("bn1", actor, { confirmed: true });
    const calls = vi.mocked(conn.query).mock.calls;
    expect(calls).toContainEqual(["DELETE FROM acc_billing_items WHERE billingNoteId = ?", ["bn1"]]);
    expect(calls).toContainEqual(["UPDATE acc_payments SET billingNoteId = NULL WHERE billingNoteId = ?", ["bn1"]]);
    expect(result.releasedNumber).toBe(true);
  });

  it("deleting a billing note's receipt gives each invoice it paid its share back", async () => {
    conn.query.mockImplementation(router([
      [/SELECT docType, relatedDocId FROM acc_documents WHERE id = \?$/, () => [{ docType: "RE", relatedDocId: "bn1" }]],
      [/SELECT id, docType, docNo, salesRecordId, customerPoNo, vatRate FROM acc_documents WHERE id = \? FOR UPDATE/, () => [{ id: "bn1", docType: "BN", docNo: "BN2026110001", salesRecordId: null, customerPoNo: "", vatRate: "7.00" }]],
      [/SELECT id, docType, status, docNo, salesRecordId, relatedDocId, .*FROM acc_documents WHERE id = \? FOR UPDATE/, () => [{
        id: "re1", docType: "RE", status: "issued", docNo: "RE2026110007", salesRecordId: null, relatedDocId: "bn1", salesOrderId: null, customerPoNo: "", buyerName: "บริษัท เอ", totalSatang: 160500, vatBaseSatang: 150000,
      }]],
      [/SELECT amountSatang, voidedAt, documentId FROM acc_payments WHERE receiptId = \?/, () => [
        { amountSatang: 107000, voidedAt: null, documentId: "A" },
        { amountSatang: 53500, voidedAt: null, documentId: "B" },
      ]],
      [/SELECT docNo, docType, customerPoNo FROM acc_documents WHERE id = \?/, () => [{ docNo: "BN2026110001", docType: "BN", customerPoNo: "" }]],
      [/COUNT\(\*\) AS n/, () => [{ n: 0 }]],
      [/FROM acc_counters/, () => [{ lastNo: 7 }]],
      [/COALESCE\(SUM\(amountSatang\), 0\) AS paid/, () => [{ paid: 0 }]],
      [/SELECT docNo, salesRecordId FROM acc_documents WHERE id = \? FOR UPDATE/, (p) => [{ docNo: p[0] === "A" ? "INV2026110001" : "INV2026110002", salesRecordId: null }]],
    ]));
    await deleteAccDocument("re1", actor, { confirmed: true });
    const calls = vi.mocked(conn.query).mock.calls;
    expect(calls).toContainEqual(["DELETE FROM acc_payments WHERE receiptId = ?", ["re1"]]);
    expect(calls).toContainEqual(["UPDATE acc_documents SET paidSatang = ? WHERE id = ?", [0, "A"]]);
    expect(calls).toContainEqual(["UPDATE acc_documents SET paidSatang = ? WHERE id = ?", [0, "B"]]);
    expect(writeAudit).toHaveBeenCalledWith(conn, expect.objectContaining({ documentId: "A", detail: expect.stringContaining("ตามใบวางบิล BN2026110001") }));
    expect(writeAudit).toHaveBeenCalledWith(conn, expect.objectContaining({ documentId: "bn1", detail: expect.stringContaining("1,605.00") }));
  });
});

// Step 8 — an issued invoice voided (its number kept), and a credit note deleted.
describe("voidInvoice", () => {
  const INV_ROW = { docType: "INV", status: "issued", docNo: "INV2026110005", salesRecordId: "sale-1", salesOrderId: null, buyerName: "บริษัท เอ", totalSatang: 6206000 };
  const voidDb = (over: { row?: Record<string, unknown> | null; live?: number; notes?: number; debits?: number; billed?: string[]; machines?: { id: string; hasHistory: number }[] } = {}) => {
    vi.mocked(query).mockImplementation(router([]) as never);
    conn.query.mockImplementation(router([
      [/SELECT docType, status, docNo, salesRecordId, salesOrderId, buyerName, totalSatang FROM acc_documents WHERE id = \? FOR UPDATE/, () => (over.row === null ? [] : [{ ...INV_ROW, ...over.row }])],
      [/COUNT\(\*\) AS n FROM acc_payments WHERE documentId = \? AND voidedAt IS NULL FOR UPDATE/, () => [{ n: over.live ?? 0 }]],
      [/docType = 'CN' AND status = 'issued' FOR UPDATE/, () => [{ n: over.notes ?? 0 }]],
      [/docType = 'DN' AND status = 'issued' FOR UPDATE/, () => [{ n: over.debits ?? 0 }]],
      [/FROM acc_billing_items bi JOIN acc_documents b/, () => (over.billed ?? []).map((docNo) => ({ docNo }))],
      [/SELECT id FROM sales_records WHERE id = \?/, (p) => [{ id: p[0] }]],
      [/FROM customer_equipments e/, () => over.machines ?? []],
      [/SELECT id FROM acc_documents WHERE id = \? FOR UPDATE/, () => [{ id: "so1" }]],
      [/SELECT id, name, unit, qty FROM acc_document_lines WHERE documentId = \?/, () => [{ id: "pol1", name: "เครื่องชั่ง", unit: "เครื่อง", qty: 2 }]],
      [/SELECT id FROM acc_documents WHERE salesOrderId = \? AND docType = 'INV' AND status = 'issued'/, () => []],
    ]));
  };

  it("asks why, within its length, before anything is locked", async () => {
    await expect(voidInvoice("d1", " ", actor)).rejects.toMatchObject({ status: 400, message: "กรุณาบอกเหตุผลที่ยกเลิก" });
    await expect(voidInvoice("d1", "ก".repeat(301), actor)).rejects.toMatchObject({ status: 400 });
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it("voids only an issued invoice", async () => {
    voidDb({ row: null });
    await expect(voidInvoice("d1", "ออกผิด", actor)).rejects.toMatchObject({ status: 404 });
    voidDb({ row: { docType: "RE" } });
    await expect(voidInvoice("d1", "ออกผิด", actor)).rejects.toMatchObject({ status: 404 });
    voidDb({ row: { status: "draft" } });
    await expect(voidInvoice("d1", "ออกผิด", actor)).rejects.toMatchObject({ status: 409, message: "ร่างยังไม่ใช่เอกสาร — ลบร่างได้เลย ไม่ต้องยกเลิก" });
    voidDb({ row: { status: "void" } });
    await expect(voidInvoice("d1", "ออกผิด", actor)).rejects.toMatchObject({ status: 409, message: "ใบแจ้งหนี้นี้ถูกยกเลิกไปแล้ว" });
  });

  it("refuses while money, a credit note or an open billing note hangs off it — read with locks", async () => {
    voidDb({ live: 1 });
    await expect(voidInvoice("d1", "ออกผิด", actor)).rejects.toMatchObject({ status: 409, message: expect.stringContaining("มีรายการรับชำระแล้ว") });
    voidDb({ notes: 1 });
    await expect(voidInvoice("d1", "ออกผิด", actor)).rejects.toMatchObject({ status: 409, message: "มีใบลดหนี้ของใบนี้ — ยกเลิกใบลดหนี้ก่อนจึงจะยกเลิกใบแจ้งหนี้ได้" });
    voidDb({ billed: ["BN2026110001"] });
    await expect(voidInvoice("d1", "ออกผิด", actor)).rejects.toMatchObject({ status: 409, message: "ใบนี้อยู่ในใบวางบิล BN2026110001 — ยกเลิกใบวางบิลนั้นก่อน" });
    expect(statements().some((s) => s.includes("SET status = 'void'"))).toBe(false);
  });

  // Step 3.2a — the debit note is added to THIS invoice, so the invoice cannot be voided while one stands on it.
  it("refuses while an ISSUED debit note stands on it — a locking read, in its own words", async () => {
    voidDb({ debits: 1 });
    await expect(voidInvoice("d1", "ออกผิด", actor)).rejects.toMatchObject({ status: 409, message: "มีใบเพิ่มหนี้ของใบนี้ — ยกเลิกใบเพิ่มหนี้ก่อนจึงจะยกเลิกใบแจ้งหนี้ได้" });
    expect(statements().some((s) => s.includes("SET status = 'void'"))).toBe(false);
    expect(statements().some((s) => s.startsWith("DELETE FROM"))).toBe(false);
    const read = statements().find((s) => s.includes("docType = 'DN'"))!;
    expect(read).toContain("relatedDocId = ?");
    expect(read).toContain("status = 'issued'");
    expect(read.endsWith("FOR UPDATE")).toBe(true);
  });

  it("allows it when no debit note stands on it any more — a voided one is not counted (only issued ones are asked for)", async () => {
    voidDb({ debits: 0 });
    await voidInvoice("d1", "ออกผิด", actor);
    expect(statements().some((s) => s.includes("SET status = 'void'"))).toBe(true);
  });

  it("a credit note is named first when both stand on it — and its own message is unchanged", async () => {
    voidDb({ notes: 1, debits: 1 });
    await expect(voidInvoice("d1", "ออกผิด", actor)).rejects.toMatchObject({ status: 409, message: "มีใบลดหนี้ของใบนี้ — ยกเลิกใบลดหนี้ก่อนจึงจะยกเลิกใบแจ้งหนี้ได้" });
  });

  it("keeps the number marked void with its reason, and takes the sale and history-free machines along", async () => {
    voidDb({ machines: [{ id: "m1", hasHistory: 0 }, { id: "m2", hasHistory: 1 }] });
    await voidInvoice("d1", "ลูกค้ายกเลิกคำสั่งซื้อ", actor);
    const calls = vi.mocked(conn.query).mock.calls;
    expect(calls).toContainEqual([expect.stringContaining("SET status = 'void', voidReason = ?"), ["ลูกค้ายกเลิกคำสั่งซื้อ", expect.any(String), "admin", expect.any(String), "d1"]]);
    expect(statements().find((s) => s.includes("SET status = 'void'"))).toContain("salesRecordId = NULL");
    expect(calls).toContainEqual(["DELETE FROM customer_equipments WHERE id = ?", ["m1"]]);
    expect(calls).toContainEqual(["UPDATE customer_equipments SET salesRecordId = '' WHERE id = ?", ["m2"]]);
    expect(calls).toContainEqual(["DELETE FROM sales_records WHERE id = ?", ["sale-1"]]);
    expect(statements()).not.toContain("DELETE FROM acc_documents WHERE id = ?");
    expect(releaseDocNoIfLatest).not.toHaveBeenCalled();
    expect(writeAudit).toHaveBeenCalledWith(conn, expect.objectContaining({
      action: "doc.void",
      docNo: "INV2026110005",
      detail: "ยกเลิกใบแจ้งหนี้ · บริษัท เอ · 62,060.00 บาท · ลบรายการขายใน dashboard · ลบเครื่อง 1 เครื่อง · เก็บเครื่องที่มีประวัติไว้ 1 เครื่อง · เหตุผล: ลูกค้ายกเลิกคำสั่งซื้อ",
    }));
  });

  it("a delivery gives its quantities back to the PO — locked after the invoice", async () => {
    voidDb({ row: { salesOrderId: "so1", salesRecordId: null } });
    await voidInvoice("d1", "ส่งผิดรุ่น", actor);
    const order = statements();
    expect(order.indexOf("SELECT id FROM acc_documents WHERE id = ? FOR UPDATE")).toBeGreaterThan(0);
    expect(vi.mocked(conn.query).mock.calls).toContainEqual(["UPDATE acc_document_lines SET deliveredQty = ? WHERE id = ?", [0, "pol1"]]);
    expect(writeAudit).toHaveBeenCalledWith(conn, expect.objectContaining({ detail: expect.stringContaining("คืนจำนวนที่ส่งให้ PO ลูกค้า") }));
  });
});

describe("deleting a credit note", () => {
  it("locks its invoice first and gives the invoice back what it took off — its negative sale goes with it", async () => {
    conn.query.mockImplementation(router([
      [/SELECT docType, relatedDocId FROM acc_documents WHERE id = \?$/, () => [{ docType: "CN", relatedDocId: "inv1" }]],
      [/SELECT id, docType, docNo, salesRecordId, customerPoNo, vatRate FROM acc_documents WHERE id = \? FOR UPDATE/, () => [{ id: "inv1", docType: "INV", docNo: "INV2026110001", salesRecordId: "sale-1", customerPoNo: "", vatRate: "7.00" }]],
      [/SELECT id, docType, status, docNo, salesRecordId, relatedDocId, .*FROM acc_documents WHERE id = \? FOR UPDATE/, () => [{
        id: "cn1", docType: "CN", status: "issued", docNo: "CN2026110001", salesRecordId: "credit-sale-1", relatedDocId: "inv1", salesOrderId: null, customerPoNo: "", buyerName: "บริษัท เอ", totalSatang: 107000, vatBaseSatang: 100000,
      }]],
      [/COUNT\(\*\) AS n/, () => [{ n: 0 }]],
      [/FROM acc_counters/, () => [{ lastNo: 1 }]],
      [/SELECT costAmount FROM sales_records/, () => [{ costAmount: "0.00" }]],
      [/FROM customer_equipments e/, () => []],
      [/SUM\(totalSatang\), 0\) AS t, COALESCE\(SUM\(vatSatang\), 0\) AS v/, () => [{ t: 0, v: 0, b: 0 }]],
    ]));
    const result = await deleteAccDocument("cn1", actor, { confirmed: true });
    expect(result).toMatchObject({ docNo: "CN2026110001", releasedNumber: true, saleDeleted: true });
    const calls = vi.mocked(conn.query).mock.calls;
    expect(calls).toContainEqual(["DELETE FROM sales_records WHERE id = ?", ["credit-sale-1"]]);
    expect(calls).toContainEqual(["UPDATE acc_documents SET creditedSatang = ?, creditedVatSatang = ? WHERE id = ?", [0, 0, "inv1"]]);
    const order = statements();
    expect(order.findIndex((s) => s.startsWith("SELECT id, docType, docNo, salesRecordId, customerPoNo, vatRate"))).toBeLessThan(order.findIndex((s) => s.startsWith("SELECT id, docType, status")));
    // The credited sum is read under the lock, after the credit note is gone.
    expect(order.find((s) => s.includes("AS t, COALESCE(SUM(vatSatang)"))).toContain("FOR UPDATE");
    expect(order.findIndex((s) => s.includes("AS t, COALESCE(SUM(vatSatang)"))).toBeGreaterThan(order.indexOf("DELETE FROM acc_documents WHERE id = ?"));
    expect(writeAudit).toHaveBeenCalledWith(conn, expect.objectContaining({ documentId: "inv1", detail: "ลบใบลดหนี้ CN2026110001 — 1,070.00 บาท กลับเป็นยอดของใบนี้" }));
    // Not a receipt: no payment of its own to take, no paid figure to re-sum.
    expect(calls).not.toContainEqual(["DELETE FROM acc_payments WHERE receiptId = ?", ["cn1"]]);
    expect(order.some((s) => s.startsWith("UPDATE acc_documents SET paidSatang"))).toBe(false);
  });

  it("an invoice with a credit note cannot be deleted before it", async () => {
    conn.query.mockImplementation(router([
      [/SELECT docType, relatedDocId FROM acc_documents WHERE id = \?$/, () => [{ docType: "INV", relatedDocId: null }]],
      [/SELECT id, docType, status, docNo, salesRecordId, relatedDocId, .*FROM acc_documents WHERE id = \? FOR UPDATE/, () => [{
        id: "inv1", docType: "INV", status: "issued", docNo: "INV2026110001", salesRecordId: null, relatedDocId: null, salesOrderId: null, customerPoNo: "", buyerName: "บริษัท เอ", totalSatang: 214000,
      }]],
      [/COUNT\(\*\) AS n FROM acc_payments/, () => [{ n: 0 }]],
      [/WHERE relatedDocId = \? OR salesOrderId = \?/, () => [{ n: 1 }]],
    ]));
    await expect(deleteAccDocument("inv1", actor, { confirmed: true })).rejects.toMatchObject({ status: 409, message: expect.stringContaining("ใบลดหนี้") });
  });

  it("an invoice with a debit note (or a credit note, or a receipt) hanging off it names all three", async () => {
    conn.query.mockImplementation(router([
      [/SELECT docType, relatedDocId FROM acc_documents WHERE id = \?$/, () => [{ docType: "INV", relatedDocId: null }]],
      [/SELECT id, docType, status, docNo, salesRecordId, relatedDocId, .*FROM acc_documents WHERE id = \? FOR UPDATE/, () => [{
        id: "inv1", docType: "INV", status: "issued", docNo: "INV2026110001", salesRecordId: null, relatedDocId: null, salesOrderId: null, customerPoNo: "", buyerName: "บริษัท เอ", totalSatang: 214000,
      }]],
      [/COUNT\(\*\) AS n FROM acc_payments/, () => [{ n: 0 }]],
      [/WHERE relatedDocId = \? OR salesOrderId = \?/, () => [{ n: 1 }]],
    ]));
    await expect(deleteAccDocument("inv1", actor, { confirmed: true })).rejects.toMatchObject({
      status: 409,
      message: "มีเอกสารอื่นอ้างถึงใบนี้ (ใบเสร็จ / ใบลดหนี้ / ใบเพิ่มหนี้) — ลบเอกสารนั้นก่อน",
    });
  });
});

// Step 3.2a — a debit note deleted: its invoice is locked first, its debit re-summed, its sale goes with it;
// one the customer has paid into stays (its receipts declared its VAT).
describe("deleting a debit note", () => {
  const DN_ROW = {
    id: "dn1", docType: "DN", status: "issued", docNo: "DN2026110001", salesRecordId: "debit-sale-1", relatedDocId: "inv1", salesOrderId: null, customerPoNo: "", buyerName: "บริษัท เอ", totalSatang: 107000, vatBaseSatang: 100000,
  };
  type Over = { dn?: Record<string, unknown>; paid?: number; credited?: number; debitedBefore?: number };
  /** The invoice 2,140.00 with its one 1,070.00 debit note (still issued while the delete checks); once it is gone the debit sum is 0. */
  const dnDb = (over: Over = {}) => {
    const before = over.debitedBefore ?? 107000;
    const dnSums = [{ t: before, v: before ? 7000 : 0, b: before ? 100000 : 0 }, { t: 0, v: 0, b: 0 }];
    conn.query.mockImplementation(router([
      [/SELECT docType, relatedDocId FROM acc_documents WHERE id = \?$/, () => [{ docType: "DN", relatedDocId: "inv1" }]],
      [/SELECT id, docType, docNo, salesRecordId, customerPoNo, vatRate FROM acc_documents WHERE id = \? FOR UPDATE/, () => [{ id: "inv1", docType: "INV", docNo: "INV2026110001", salesRecordId: "sale-1", customerPoNo: "", vatRate: "7.00" }]],
      [/SELECT id, docType, status, docNo, salesRecordId, relatedDocId, .*FROM acc_documents WHERE id = \? FOR UPDATE/, () => [{ ...DN_ROW, ...over.dn }]],
      [/SELECT totalSatang FROM acc_documents WHERE id = \?/, (p) => [{ totalSatang: p[0] === "inv1" ? 214000 : 107000 }]],
      [/COUNT\(\*\) AS n/, () => [{ n: 0 }]],
      [/AS p FROM acc_payments WHERE documentId = \? AND voidedAt IS NULL/, () => [{ p: over.paid ?? 0 }]],
      [/FROM acc_counters/, () => [{ lastNo: 1 }]],
      [/SELECT costAmount FROM sales_records/, () => [{ costAmount: "0.00" }]],
      [/FROM customer_equipments e/, () => []],
      [/AS t, COALESCE\(SUM\(vatSatang\), 0\) AS v[\s\S]*docType = 'CN'/, () => [{ t: over.credited ?? 0, v: 0, b: 0 }]],
      [/AS t, COALESCE\(SUM\(vatSatang\), 0\) AS v[\s\S]*docType = 'DN'/, () => [dnSums.length > 1 ? dnSums.shift()! : dnSums[0]]],
    ]));
  };
  const REFUSAL = "ลูกค้าชำระยอดของใบเพิ่มหนี้นี้แล้ว — ยกเลิกรายการรับชำระก่อนจึงจะลบใบเพิ่มหนี้ได้";

  it("locks its invoice first, gives the invoice back what it added — its sale goes with it, costs typed on it too", async () => {
    dnDb();
    const result = await deleteAccDocument("dn1", actor, { confirmed: true });
    expect(result).toMatchObject({ docNo: "DN2026110001", releasedNumber: true, saleDeleted: true });
    const calls = vi.mocked(conn.query).mock.calls;
    expect(calls).toContainEqual(["DELETE FROM sales_record_items WHERE salesRecordId = ?", ["debit-sale-1"]]);
    expect(calls).toContainEqual(["DELETE FROM sale_cost_items WHERE salesRecordId = ?", ["debit-sale-1"]]);
    expect(calls).toContainEqual(["DELETE FROM sales_records WHERE id = ?", ["debit-sale-1"]]);
    expect(calls).toContainEqual(["DELETE FROM acc_documents WHERE id = ?", ["dn1"]]);
    // The debited sum is re-summed — the debit note gone, nothing left on the invoice.
    expect(calls).toContainEqual(["UPDATE acc_documents SET debitedSatang = ?, debitedVatSatang = ? WHERE id = ?", [0, 0, "inv1"]]);
    const order = statements();
    expect(order.findIndex((s) => s.startsWith("SELECT id, docType, docNo, salesRecordId, customerPoNo, vatRate"))).toBeLessThan(order.findIndex((s) => s.startsWith("SELECT id, docType, status")));
    // The re-sum reads under the lock, after the debit note is gone.
    const resum = order.findLastIndex((s) => s.includes("AS t, COALESCE(SUM(vatSatang)") && s.includes("docType = 'DN'"));
    expect(order[resum]).toContain("FOR UPDATE");
    expect(resum).toBeGreaterThan(order.indexOf("DELETE FROM acc_documents WHERE id = ?"));
    expect(releaseDocNoIfLatest).toHaveBeenCalledWith(conn, "DN2026110001");
    // The invoice's own history says what happened.
    expect(writeAudit).toHaveBeenCalledWith(conn, expect.objectContaining({
      action: "doc.delete",
      documentId: "inv1",
      docNo: "INV2026110001",
      detail: "ลบใบเพิ่มหนี้ DN2026110001 — 1,070.00 บาท ออกจากยอดของใบนี้",
    }));
    expect(writeAudit).toHaveBeenCalledWith(conn, expect.objectContaining({ action: "doc.delete", documentId: "dn1", detail: expect.stringContaining("ลบรายการขายใน dashboard") }));
  });

  it("is NOT a receipt: no payment is taken, no paid figure re-summed, no 'ลบใบเสร็จ' written, the credited sum untouched", async () => {
    dnDb();
    await deleteAccDocument("dn1", actor, { confirmed: true });
    const calls = vi.mocked(conn.query).mock.calls;
    expect(calls).not.toContainEqual(["DELETE FROM acc_payments WHERE receiptId = ?", ["dn1"]]);
    expect(statements().some((s) => s.startsWith("UPDATE acc_documents SET paidSatang"))).toBe(false);
    expect(statements().some((s) => s.startsWith("UPDATE acc_documents SET creditedSatang"))).toBe(false);
    expect(statements().some((s) => s.startsWith("UPDATE sales_records SET receiptRef"))).toBe(false);
    expect(vi.mocked(writeAudit).mock.calls.some(([, a]) => String(a.detail).includes("ลบใบเสร็จ"))).toBe(false);
  });

  it("will not delete an issued debit note unconfirmed (no emailed code)", async () => {
    dnDb();
    await expect(deleteAccDocument("dn1", actor, { confirmed: false })).rejects.toMatchObject({ status: 409 });
    expect(statements()).not.toContain("DELETE FROM acc_documents WHERE id = ?");
  });

  describe("one the customer has paid into", () => {
    it("is refused: paid more than the invoice comes to without it (2,140.00) — nothing deleted, nothing re-summed", async () => {
      dnDb({ paid: 214001 });
      await expect(deleteAccDocument("dn1", actor, { confirmed: true })).rejects.toMatchObject({ status: 409, message: REFUSAL });
      expect(statements()).not.toContain("DELETE FROM acc_documents WHERE id = ?");
      expect(statements().some((s) => s.startsWith("DELETE FROM sales_records"))).toBe(false);
      expect(statements().some((s) => s.startsWith("UPDATE acc_documents SET debitedSatang"))).toBe(false);
      expect(writeAudit).not.toHaveBeenCalled();
    });

    it("is allowed when paid exactly up to what the invoice comes to without it", async () => {
      dnDb({ paid: 214000 });
      await deleteAccDocument("dn1", actor, { confirmed: true });
      expect(statements()).toContain("DELETE FROM acc_documents WHERE id = ?");
    });

    it("counts what a credit note took off: 2,140.00 − 535.00 credited → 1,605.00 is the most that may be paid", async () => {
      dnDb({ paid: 160501, credited: 53500 });
      await expect(deleteAccDocument("dn1", actor, { confirmed: true })).rejects.toMatchObject({ status: 409, message: REFUSAL });
      conn.query.mockReset();
      dnDb({ paid: 160500, credited: 53500 });
      await deleteAccDocument("dn1", actor, { confirmed: true });
      expect(statements()).toContain("DELETE FROM acc_documents WHERE id = ?");
    });

    it("reads the invoice's payments and sums with LOCKING reads inside the delete (the snapshot would miss a payment committed meanwhile)", async () => {
      dnDb({ paid: 214001 });
      await expect(deleteAccDocument("dn1", actor, { confirmed: true })).rejects.toMatchObject({ status: 409 });
      expect(statements()).toContain("SELECT COALESCE(SUM(amountSatang), 0) AS p FROM acc_payments WHERE documentId = ? AND voidedAt IS NULL FOR UPDATE");
      const sums = statements().filter((s) => s.includes("AS t, COALESCE(SUM(vatSatang)"));
      expect(sums.length).toBeGreaterThanOrEqual(2);
      for (const s of sums) expect(s).toContain("FOR UPDATE");
    });
  });

  it("a VOIDED debit note deletes freely — even when the invoice has been paid in full since", async () => {
    dnDb({ dn: { status: "void", salesRecordId: null }, paid: 999999, debitedBefore: 0 });
    const result = await deleteAccDocument("dn1", actor, { confirmed: true });
    expect(result).toMatchObject({ docNo: "DN2026110001", saleDeleted: false });
    expect(statements()).toContain("DELETE FROM acc_documents WHERE id = ?");
    // Nothing to weigh: the payments were never even read for it.
    expect(statements().some((s) => s.includes("AS p FROM acc_payments"))).toBe(false);
    expect(vi.mocked(conn.query).mock.calls).toContainEqual(["UPDATE acc_documents SET debitedSatang = ?, debitedVatSatang = ? WHERE id = ?", [0, 0, "inv1"]]);
  });

  describe("deletionImpact — what the dialog says before anything is deleted (plain reads)", () => {
    const impactDb = (o: { status?: string; paid?: number }) =>
      vi.mocked(query).mockImplementation(router([
        [/SELECT id, docType, status, docNo, salesRecordId, relatedDocId, salesOrderId FROM acc_documents WHERE id = \?/, () => [{ ...DN_ROW, status: o.status ?? "issued" }]],
        [/SELECT totalSatang FROM acc_documents WHERE id = \?/, (p) => [{ totalSatang: p[0] === "inv1" ? 214000 : 107000 }]],
        [/COUNT\(\*\) AS n/, () => [{ n: 0 }]],
        [/AS p FROM acc_payments WHERE documentId = \?/, () => [{ p: o.paid ?? 0 }]],
        [/FROM acc_counters/, () => [{ lastNo: 1 }]],
        [/SELECT costAmount FROM sales_records/, () => [{ costAmount: "0.00" }]],
        [/WHERE salesRecordId = \? AND id <>/, () => [{ n: 0 }]],
        [/FROM customer_equipments e/, () => []],
        [/AS t, COALESCE\(SUM\(vatSatang\), 0\) AS v[\s\S]*docType = 'CN'/, () => [{ t: 0, v: 0, b: 0 }]],
        [/AS t, COALESCE\(SUM\(vatSatang\), 0\) AS v[\s\S]*docType = 'DN'/, () => [{ t: 107000, v: 7000, b: 100000 }]],
      ]) as never);

    it("blocks an issued one the customer has paid into — with the reason, no locks taken", async () => {
      impactDb({ paid: 214001 });
      expect(await deletionImpact("dn1")).toMatchObject({ blockedReason: REFUSAL, sale: { id: "debit-sale-1" } });
      expect(vi.mocked(query).mock.calls.every(([sql]) => !String(sql).includes("FOR UPDATE"))).toBe(true);
    });

    it("lets one go that nobody has paid into, and one paid exactly up to the invoice without it", async () => {
      impactDb({ paid: 0 });
      expect((await deletionImpact("dn1"))!.blockedReason).toBeNull();
      impactDb({ paid: 214000 });
      expect((await deletionImpact("dn1"))!.blockedReason).toBeNull();
    });

    it("a voided one is never blocked", async () => {
      impactDb({ status: "void", paid: 999999 });
      expect((await deletionImpact("dn1"))!.blockedReason).toBeNull();
    });
  });
});

// ── An invoice made from a ใบวางบิล of typed items (owner, 2026-12-08) ────────────────────────────────────
// `relatedDocId` = the note's id, set ONLY when the draft is made, under the note's own lock (the lock order:
// the note first). One non-void invoice per note; a voided one does not count.
describe("createInvoiceDraft — made from a billing note (opts.billingNoteId)", () => {
  const BN_ROW = { id: "bn1", docType: "BN", status: "issued", docNo: "BN2026120001" };
  const BN_LOCK = /SELECT id, docType, status, docNo FROM acc_documents WHERE id = \? FOR UPDATE/;
  const bnDb = (o: { bn?: Record<string, unknown> | null; lines?: number; existing?: Record<string, unknown> | null } = {}) => {
    vi.mocked(query).mockImplementation(router([
      [/FROM acc_documents WHERE id/, () => [DOC_ROW]],
      [/FROM acc_document_lines/, () => [LINE_ROW]],
    ]) as never);
    conn.query.mockImplementation(router([
      [BN_LOCK, () => (o.bn === null ? [] : [{ ...BN_ROW, ...o.bn }])],
      [/SELECT COUNT\(\*\) AS n FROM acc_document_lines WHERE documentId = \? FOR UPDATE/, () => [{ n: o.lines ?? 2 }]],
      [/FROM acc_documents WHERE relatedDocId = \? AND docType = 'INV' AND status <> 'void' LIMIT 1 FOR UPDATE/, () => (o.existing ? [o.existing] : [])],
    ]));
  };
  const wrote = () => statements().some((s) => /^(UPDATE|DELETE|INSERT)/.test(s));
  const insertRow = () => {
    const call = vi.mocked(conn.query).mock.calls.find(([sql]) => String(sql).startsWith("INSERT INTO acc_documents"))!;
    const cols = String(call[0]).match(/\(([^)]+)\) VALUES/)![1].split(", ");
    const values = call[1] as unknown[];
    return { cols, at: (col: string) => values[cols.indexOf(col)] };
  };
  /** What the browser might send for a delivery: a PO, a deposit, a PO line. A note's invoice carries none of them. */
  const GREEDY: InvoiceInput = { ...INPUT, salesOrderId: "so1", depositSatang: 50000, lines: [{ ...INPUT.lines[0], isMachine: false, serials: "", warrantyMonths: null, sourceLineId: "L1" }] };

  it("locks the billing note FIRST in the transaction — before its own lines, the invoice made from it, and the INSERT", async () => {
    bnDb();
    await createInvoiceDraft(INPUT, actor, { billingNoteId: "bn1" });
    const order = statements();
    expect(order[0]).toMatch(BN_LOCK);
    expect(vi.mocked(conn.query).mock.calls[0][1]).toEqual(["bn1"]);
    expect(order[1]).toBe("SELECT COUNT(*) AS n FROM acc_document_lines WHERE documentId = ? FOR UPDATE");
    expect(order[2]).toMatch(/WHERE relatedDocId = \? AND docType = 'INV' AND status <> 'void' LIMIT 1 FOR UPDATE$/);
    expect(order.findIndex((s) => s.startsWith("INSERT INTO acc_documents"))).toBeGreaterThan(2);
  });

  it("writes relatedDocId = the billing note's id — and is still a draft with the server's own totals", async () => {
    bnDb();
    await createInvoiceDraft(INPUT, actor, { billingNoteId: "bn1" });
    const row = insertRow();
    expect(row.at("relatedDocId")).toBe("bn1");
    expect([row.at("docType"), row.at("status"), row.at("totalSatang")]).toEqual(["INV", "draft", 6206000]);
  });

  it("the invoice never delivers from a PO: the PO link, the deposit and a PO line are forced off", async () => {
    bnDb();
    await createInvoiceDraft(GREEDY, actor, { billingNoteId: "bn1" });
    const row = insertRow();
    expect([row.at("salesOrderId"), row.at("depositSatang"), row.at("totalSatang")]).toEqual([null, 0, 6206000]);
    const lineInsert = vi.mocked(conn.query).mock.calls.find(([sql]) => String(sql).startsWith("INSERT INTO acc_document_lines"))!;
    const cols = String(lineInsert[0]).match(/\(([^)]+)\) VALUES/)![1].split(", ");
    expect((lineInsert[1] as unknown[])[cols.indexOf("sourceLineId")]).toBeNull();
  });

  it("the audit line says where it came from: the note's number, the customer, the total", async () => {
    bnDb();
    await createInvoiceDraft(INPUT, actor, { billingNoteId: "bn1" });
    expect(writeAudit).toHaveBeenCalledTimes(1);
    expect(writeAudit).toHaveBeenCalledWith(conn, expect.objectContaining({ action: "doc.create", detail: "ร่างใบแจ้งหนี้ · จากใบวางบิล BN2026120001 · บริษัท เอ จำกัด · 62,060.00 บาท" }));
  });

  it("not a billing note (or not there): 404 — nothing written", async () => {
    bnDb({ bn: { docType: "INV" } });
    await expect(createInvoiceDraft(INPUT, actor, { billingNoteId: "bn1" })).rejects.toMatchObject({ status: 404, message: "ไม่พบใบวางบิลนี้" });
    bnDb({ bn: null });
    await expect(createInvoiceDraft(INPUT, actor, { billingNoteId: "zzz" })).rejects.toMatchObject({ status: 404, message: "ไม่พบใบวางบิลนี้" });
    expect(wrote()).toBe(false);
    expect(writeAudit).not.toHaveBeenCalled();
  });

  it("a cancelled billing note: 409 — nothing written", async () => {
    bnDb({ bn: { status: "void" } });
    await expect(createInvoiceDraft(INPUT, actor, { billingNoteId: "bn1" })).rejects.toMatchObject({
      status: 409, message: "ใบวางบิลนี้ถูกยกเลิกแล้ว — สร้างใบแจ้งหนี้จากใบนี้ไม่ได้",
    });
    expect(wrote()).toBe(false);
  });

  it("a billing note of invoices (no lines of its own): 409 — only a note of typed items has an invoice made from it", async () => {
    bnDb({ lines: 0 });
    await expect(createInvoiceDraft(INPUT, actor, { billingNoteId: "bn1" })).rejects.toMatchObject({
      status: 409, message: "สร้างใบแจ้งหนี้ได้เฉพาะใบวางบิลแบบพิมพ์รายการเอง",
    });
    expect(wrote()).toBe(false);
  });

  it("an invoice made from it already: 409 with its number — or 'ร่าง' for a draft — to open that one instead", async () => {
    bnDb({ existing: { id: "inv9", docNo: "INV2026120003", status: "issued" } });
    await expect(createInvoiceDraft(INPUT, actor, { billingNoteId: "bn1" })).rejects.toMatchObject({
      status: 409, message: "ใบวางบิลนี้มีใบแจ้งหนี้แล้ว (INV2026120003) — เปิดใบแจ้งหนี้นั้นแทน",
    });
    bnDb({ existing: { id: "inv9", docNo: null, status: "draft" } });
    await expect(createInvoiceDraft(INPUT, actor, { billingNoteId: "bn1" })).rejects.toMatchObject({
      status: 409, message: "ใบวางบิลนี้มีใบแจ้งหนี้แล้ว (ร่าง) — เปิดใบแจ้งหนี้นั้นแทน",
    });
    expect(wrote()).toBe(false);
  });

  it("an invoice that was VOIDED does not count: the read leaves void out (status <> 'void'), so a new one can be made", async () => {
    // Nothing live is found (the database skips the voided one) — the draft is made.
    bnDb({ existing: null });
    await createInvoiceDraft(INPUT, actor, { billingNoteId: "bn1" });
    expect(statements().some((s) => s.includes("relatedDocId = ? AND docType = 'INV' AND status <> 'void'"))).toBe(true);
    expect(insertRow().at("relatedDocId")).toBe("bn1");
  });

  it("a problem with the invoice itself is still a 400 before a transaction is opened", async () => {
    await expect(createInvoiceDraft({ ...INPUT, buyerName: "" }, actor, { billingNoteId: "bn1" })).rejects.toMatchObject({ status: 400 });
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it("WITHOUT the option nothing changes: no billing note is read, and no relatedDocId is written", async () => {
    vi.mocked(query).mockImplementation(router([
      [/FROM acc_documents WHERE id/, () => [DOC_ROW]],
      [/FROM acc_document_lines/, () => [LINE_ROW]],
    ]) as never);
    conn.query.mockResolvedValue([{}, []]);
    await createInvoiceDraft(INPUT, actor);
    expect(insertRow().cols).not.toContain("relatedDocId");
    expect(statements().some((s) => s.includes("FOR UPDATE"))).toBe(false);
    expect(writeAudit).toHaveBeenCalledWith(conn, expect.objectContaining({ detail: "ร่างใบแจ้งหนี้ · บริษัท เอ จำกัด · 62,060.00 บาท" }));
  });

  it("saving over the draft later never touches the link: the UPDATE has no relatedDocId", async () => {
    vi.mocked(query).mockResolvedValue([[], []] as never);
    conn.query.mockImplementation(router([[/FOR UPDATE/, () => [{ status: "draft", updatedAt: "t1" }]]]));
    await updateInvoiceDraft("d1", INPUT, actor, "t1");
    const update = statements().find((s) => s.startsWith("UPDATE acc_documents SET"))!;
    expect(update).toBeDefined();
    expect(update).not.toContain("relatedDocId");
  });
});

describe("deleting a billing note that has an invoice made from it", () => {
  const BN_ROW_FOR_DELETE = { id: "bn1", docType: "BN", status: "issued", docNo: "BN2026120001", salesRecordId: null, relatedDocId: null, salesOrderId: null, customerPoNo: "", buyerName: "บริษัท เอ", totalSatang: 267500 };
  const INV_MESSAGE = "มีใบแจ้งหนี้ที่สร้างจากใบวางบิลนี้ — ลบใบแจ้งหนี้นั้นก่อน";
  /** `invoices` = INVs (any status) pointing at the note; `dependents` = every document pointing at it (those INVs and receipts). */
  const noteDb = (o: { live?: number; invoices?: number; dependents?: number }) =>
    conn.query.mockImplementation(router([
      [/SELECT docType, relatedDocId FROM acc_documents WHERE id = \?$/, () => [{ docType: "BN", relatedDocId: null }]],
      [/SELECT id, docType, status, docNo, salesRecordId, relatedDocId, .*FROM acc_documents WHERE id = \? FOR UPDATE/, () => [BN_ROW_FOR_DELETE]],
      [/COUNT\(\*\) AS n FROM acc_payments WHERE billingNoteId = \?/, () => [{ n: o.live ?? 0 }]],
      [/WHERE relatedDocId = \? OR salesOrderId = \?/, () => [{ n: o.dependents ?? 0 }]],
      [/WHERE relatedDocId = \? AND docType = 'INV'/, () => [{ n: o.invoices ?? 0 }]],
      [/FROM acc_counters/, () => [{ lastNo: 1 }]],
    ]));

  it("is refused: the invoice made from it goes first — whatever its status, void included", async () => {
    noteDb({ invoices: 1, dependents: 1 });
    await expect(deleteAccDocument("bn1", actor, { confirmed: true })).rejects.toMatchObject({ status: 409, message: INV_MESSAGE });
    expect(statements()).not.toContain("DELETE FROM acc_documents WHERE id = ?");
  });

  it("counts them with a LOCKING read inside the delete — and on any status, not only the live ones", async () => {
    noteDb({ invoices: 1, dependents: 1 });
    await expect(deleteAccDocument("bn1", actor, { confirmed: true })).rejects.toMatchObject({ status: 409 });
    expect(statements()).toContain("SELECT COUNT(*) AS n FROM acc_documents WHERE relatedDocId = ? AND docType = 'INV' FOR UPDATE");
  });

  it("the order of the reasons: money received first, then the invoice, then the receipts left", async () => {
    noteDb({ live: 1, invoices: 1, dependents: 2 });
    await expect(deleteAccDocument("bn1", actor, { confirmed: true })).rejects.toMatchObject({ status: 409, message: expect.stringContaining("มีการรับชำระแล้ว") });
    noteDb({ invoices: 1, dependents: 2 });
    await expect(deleteAccDocument("bn1", actor, { confirmed: true })).rejects.toMatchObject({ status: 409, message: INV_MESSAGE });
  });

  it("a billing note with only a voided receipt keeps the old message — no invoice made from it", async () => {
    noteDb({ invoices: 0, dependents: 1 });
    await expect(deleteAccDocument("bn1", actor, { confirmed: true })).rejects.toMatchObject({
      status: 409, message: "มีใบเสร็จตามใบวางบิลนี้ (ที่ยกเลิกแล้ว) — ลบใบเสร็จนั้นก่อน",
    });
  });

  it("with nothing hanging off it, it is deleted as before", async () => {
    noteDb({});
    const result = await deleteAccDocument("bn1", actor, { confirmed: true });
    expect(result.docNo).toBe("BN2026120001");
    expect(statements()).toContain("DELETE FROM acc_documents WHERE id = ?");
  });

  it("the dialog's impact (before anything is deleted) says the same", async () => {
    vi.mocked(query).mockImplementation(router([
      [/SELECT id, docType, status, docNo, salesRecordId, relatedDocId, salesOrderId FROM acc_documents WHERE id = \?/, () => [BN_ROW_FOR_DELETE]],
      [/COUNT\(\*\) AS n FROM acc_payments WHERE billingNoteId = \?/, () => [{ n: 0 }]],
      [/WHERE relatedDocId = \? OR salesOrderId = \?/, () => [{ n: 1 }]],
      [/WHERE relatedDocId = \? AND docType = 'INV'/, () => [{ n: 1 }]],
      [/FROM acc_counters/, () => [{ lastNo: 1 }]],
    ]) as never);
    expect(await deletionImpact("bn1")).toMatchObject({ livePayments: 0, dependentDocs: 1, blockedReason: INV_MESSAGE });
  });
});

describe("listAccDocuments — onBillingNote also counts an invoice made from an ISSUED billing note", () => {
  const sqlOfList = async (type: "INV" | "RE" = "INV") => {
    vi.mocked(query).mockResolvedValue([[], []] as never);
    await listAccDocuments({ type });
    return String(vi.mocked(query).mock.calls[0][0]);
  };

  it("the SQL ORs a second EXISTS into onBillingNote: the invoice's relatedDocId is a BN that is issued", async () => {
    const sql = await sqlOfList();
    // The old rule stays: listed in acc_billing_items of an issued note.
    expect(sql).toContain("FROM acc_billing_items bi JOIN acc_documents bn ON bn.id = bi.billingNoteId WHERE bi.invoiceId = d.id AND bn.status = 'issued'");
    // The new one.
    expect(sql).toContain("EXISTS (SELECT 1 FROM acc_documents bn WHERE bn.id = d.relatedDocId AND bn.docType = 'BN' AND bn.status = 'issued')");
    expect(sql).toMatch(/\) OR \(d\.docType = 'INV' AND EXISTS \(SELECT 1 FROM acc_documents bn WHERE bn\.id = d\.relatedDocId/);
    expect(sql).toMatch(/\) AS onBillingNote/);
  });

  it("only an INVOICE can be on a billing note this way — a receipt's relatedDocId is a BN too, and must not mark it (d.docType = 'INV' guards the clause)", async () => {
    const sql = await sqlOfList("RE");
    const clause = sql.slice(sql.indexOf("OR (d.docType = 'INV'"), sql.indexOf("AS onBillingNote"));
    expect(clause).toContain("d.docType = 'INV' AND EXISTS");
  });

  it("the row's onBillingNote is what the database answered (1 → true, 0 → false)", async () => {
    vi.mocked(query).mockResolvedValue([[
      { id: "i1", docType: "INV", docNo: "INV2026120001", status: "issued", totalSatang: 100, onBillingNote: 1 },
      { id: "i2", docType: "INV", docNo: "INV2026120002", status: "issued", totalSatang: 100, onBillingNote: 0 },
    ], []] as never);
    const rows = await listAccDocuments({ type: "INV" });
    expect(rows.map((r) => r.onBillingNote)).toEqual([true, false]);
  });
});

// What an invoice's paper prints that the document itself does not hold (the owner's FlowAccount invoice sample):
// ผู้ขาย (the salesperson's name) and the customer company's usual withholding rate — the same two reads the billing note's paper makes.
describe("invoicePaperExtras", () => {
  const sqlOf = () => vi.mocked(query).mock.calls.map(([sql]) => String(sql));

  it("is the salesperson's name, trimmed, and the company's usual withholding rate, as a number", async () => {
    vi.mocked(query).mockImplementation(router([
      [/FROM salespeople WHERE id = \? LIMIT 1/, () => [{ name: "  Pumin Lomwong " }]],
      [/FROM companies WHERE id = \? LIMIT 1/, () => [{ whtPercent: "3.00" }]],
    ]) as never);
    expect(await invoicePaperExtras({ salespersonId: "sp1", companyId: "co1" })).toEqual({ salespersonName: "Pumin Lomwong", whtPercent: 3 });
    const calls = vi.mocked(query).mock.calls;
    expect(calls.find(([sql]) => /FROM salespeople/.test(String(sql)))![1]).toEqual(["sp1"]);
    expect(calls.find(([sql]) => /FROM companies/.test(String(sql)))![1]).toEqual(["co1"]);
    expect(sqlOf().some((sql) => /SELECT name FROM salespeople/.test(sql))).toBe(true);
    expect(sqlOf().some((sql) => /SELECT whtPercent FROM companies/.test(sql))).toBe(true);
  });

  it("no salesperson and no company on the document: nothing is read — a blank name and no withholding", async () => {
    expect(await invoicePaperExtras({ salespersonId: "", companyId: "" })).toEqual({ salespersonName: "", whtPercent: 0 });
    expect(query).not.toHaveBeenCalled();
  });

  it("one that is not found (deleted since), or a company with no rate: a blank name / 0", async () => {
    vi.mocked(query).mockImplementation(router([
      [/FROM salespeople/, () => []],
      [/FROM companies/, () => [{ whtPercent: null }]],
    ]) as never);
    expect(await invoicePaperExtras({ salespersonId: "gone", companyId: "co1" })).toEqual({ salespersonName: "", whtPercent: 0 });
  });

  it("a rate with decimals stays as it is (1.5)", async () => {
    vi.mocked(query).mockImplementation(router([[/FROM companies/, () => [{ whtPercent: "1.50" }]]]) as never);
    expect(await invoicePaperExtras({ salespersonId: "", companyId: "co1" })).toEqual({ salespersonName: "", whtPercent: 1.5 });
  });
});
