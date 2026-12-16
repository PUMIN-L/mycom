// @vitest-environment node
/**
 * The five document pages (invoice, billing note, receipt, credit note, debit note) each load their document from an API;
 * for the page to show and change OUR side's signature (schema v68) that document must carry the four fields —
 * signerId, signerName, signatureUrl, signDate — as stored, and null for every one on a document with none.
 *  • GET /api/accounting/documents/[id]       — invoice, receipt, credit note, debit note (`document`);
 *  • GET /api/accounting/billing-notes/[id]   — the billing note (`note`), of invoices and of typed items.
 * The store is the REAL one over a stand-in database; only what is beside the point is stubbed.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/app/lib/db", () => ({ query: vi.fn(), withTransaction: vi.fn() }));
import { query } from "@/app/lib/db";
vi.mock("@/app/lib/session", () => ({ getSession: vi.fn() }));
import { getSession } from "@/app/lib/session";
vi.mock("@/app/lib/twoFactor", () => ({ getTwoFactorUser: vi.fn() }));
import { getTwoFactorUser } from "@/app/lib/twoFactor";
vi.mock("@/app/lib/salesDashboardStore", () => ({ prepareSaleWithLineItems: vi.fn(), insertPreparedSaleTx: vi.fn() }));
vi.mock("@/app/lib/accounting/settings", () => ({
  getSellerProfile: vi.fn(async () => ({ seller: { name: "เรา" }, versionId: "v1" })),
  getSellerVersion: vi.fn(async () => ({ name: "เรา" })),
  getVatRate: vi.fn(async () => 7),
}));
vi.mock("@/app/lib/accounting/deleteCode", () => ({ checkDeleteCode: vi.fn(), spendDeleteCodeTx: vi.fn(), clearDeleteCodeAttempts: vi.fn() }));
vi.mock("@/app/lib/accounting/payments", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/app/lib/accounting/payments")>()),
  receiptDetail: vi.fn(async () => ({ payment: {}, invoice: {} })),
}));
vi.mock("@/app/lib/accounting/creditNotes", () => ({ creditContext: vi.fn(async () => null) }));
vi.mock("@/app/lib/accounting/debitNotes", () => ({ debitContext: vi.fn(async () => null) }));
vi.mock("@/app/lib/accounting/documents", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/app/lib/accounting/documents")>()),
  deletionImpact: vi.fn(async () => ({ status: "issued" })),
}));

import { GET as getDocument } from "@/app/api/accounting/documents/[id]/route";
import { GET as getBillingNote } from "@/app/api/accounting/billing-notes/[id]/route";

const admin = { userId: "admin-001", username: "admin", expiresAt: new Date() } as never;
const user = { id: "admin-001", username: "admin", passwordHash: "x", totpEnabled: true };
const req = (url: string) =>
  new NextRequest(`http://localhost:3000${url}`, { headers: { host: "localhost:3000", origin: "http://localhost:3000" } });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

const PIC = "https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/signatures/sig-somchai.png";
const SIGNED = { signerId: "sp1", signerName: "สมชาย ใจดี", signatureUrl: PIC, signDate: "2026-12-16" };
const NONE = { signerId: null, signerName: null, signatureUrl: null, signDate: null };
const FIELDS = ["signerId", "signerName", "signatureUrl", "signDate"] as const;
const pick = (doc: Record<string, unknown>) => Object.fromEntries(FIELDS.map((f) => [f, doc[f]]));

const LINE = {
  id: "l1", documentId: "x", sortOrder: 0, lineType: "goods", productId: "", name: "เครื่องชั่ง", description: "", qty: "1.00", unit: "เครื่อง",
  unitPriceSatang: 100000, discountSatang: 0, amountSatang: 100000, isMachine: 0, serials: "", warrantyMonths: null,
};
/** A stand-in table of acc_documents: rows by id; every other table is empty. */
function database(rows: Record<string, Record<string, unknown>>) {
  vi.mocked(query).mockImplementation((async (sql: string, params: unknown[] = []) => {
    if (/FROM acc_documents WHERE id = \?/.test(sql)) return [rows[String(params[0])] ? [rows[String(params[0])]] : []];
    if (/FROM acc_document_lines WHERE documentId = \?/.test(sql)) return [String(params[0]) === "bn-typed" ? [LINE] : []];
    return [[]];
  }) as never);
}
const row = (id: string, docType: string, sign: Record<string, unknown>) => ({
  id, docType, docNo: `${docType}2026120001`, status: "issued", source: "internal", issueDate: "2026-12-16", relatedDocId: null, ...sign,
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getSession).mockResolvedValue(admin);
  vi.mocked(getTwoFactorUser).mockResolvedValue(user);
});

describe("GET /api/accounting/documents/[id] carries our side's signature", () => {
  it.each([
    ["an invoice", "INV"],
    ["a receipt", "RE"],
    ["a credit note", "CN"],
    ["a debit note", "DN"],
  ])("%s: the four fields, as stored", async (_label, docType) => {
    database({ d1: row("d1", docType, SIGNED) });
    const res = await getDocument(req("/api/accounting/documents/d1"), ctx("d1"));
    expect(res.status).toBe(200);
    expect(pick((await res.json()).document)).toEqual(SIGNED);
  });

  it.each([
    ["an invoice", "INV"],
    ["a receipt", "RE"],
    ["a credit note", "CN"],
    ["a debit note", "DN"],
  ])("%s with none: null for each — NULL columns and an older row that has no such columns alike", async (_label, docType) => {
    database({ d1: row("d1", docType, NONE) });
    expect(pick((await (await getDocument(req("/api/accounting/documents/d1"), ctx("d1"))).json()).document)).toEqual(NONE);
    database({ d1: row("d1", docType, {}) });
    expect(pick((await (await getDocument(req("/api/accounting/documents/d1"), ctx("d1"))).json()).document)).toEqual(NONE);
  });

  it("a date alone comes as a date alone", async () => {
    database({ d1: row("d1", "INV", { ...NONE, signDate: "2026-12-16" }) });
    expect(pick((await (await getDocument(req("/api/accounting/documents/d1"), ctx("d1"))).json()).document)).toEqual({ ...NONE, signDate: "2026-12-16" });
  });
});

describe("GET /api/accounting/billing-notes/[id] carries our side's signature on the note", () => {
  it.each([
    ["a note of invoices", "bn-invoices"],
    ["a note of typed items", "bn-typed"],
  ])("%s: the four fields, as stored", async (_label, id) => {
    database({ [id]: row(id, "BN", SIGNED) });
    const res = await getBillingNote(req(`/api/accounting/billing-notes/${id}`), ctx(id));
    expect(res.status).toBe(200);
    expect(pick((await res.json()).note)).toEqual(SIGNED);
  });

  it.each([
    ["a note of invoices", "bn-invoices"],
    ["a note of typed items", "bn-typed"],
  ])("%s with none: null for each", async (_label, id) => {
    database({ [id]: row(id, "BN", NONE) });
    expect(pick((await (await getBillingNote(req(`/api/accounting/billing-notes/${id}`), ctx(id))).json()).note)).toEqual(NONE);
    database({ [id]: row(id, "BN", {}) });
    expect(pick((await (await getBillingNote(req(`/api/accounting/billing-notes/${id}`), ctx(id))).json()).note)).toEqual(NONE);
  });
});
