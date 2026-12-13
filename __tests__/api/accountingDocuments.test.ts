// @vitest-environment node
/**
 * /api/accounting/documents… — behind the same gate as the rest of the
 * module; a draft deleted as is, an ISSUED (or voided) one only with the 6-digit code emailed to the owner
 * (Q6, the owner 2026-12-13 — it replaces the password here; voiding keeps the password);
 * dates and types checked before anything is read.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { ApiError } from "@/app/lib/apiHelpers";

vi.mock("@/app/lib/db", () => ({ query: vi.fn(), withTransaction: vi.fn() }));
vi.mock("@/app/lib/session", () => ({ getSession: vi.fn() }));
import { getSession } from "@/app/lib/session";
vi.mock("@/app/lib/twoFactor", () => ({ getTwoFactorUser: vi.fn() }));
import { getTwoFactorUser } from "@/app/lib/twoFactor";
vi.mock("@/app/lib/twoFactorReauth", () => ({ requirePassword: vi.fn() }));
import { requirePassword } from "@/app/lib/twoFactorReauth";
vi.mock("@/app/lib/accounting/deleteCode", () => ({
  checkDeleteCode: vi.fn(async () => "RAW-STATE"),
  spendDeleteCodeTx: vi.fn(async () => {}),
  clearDeleteCodeAttempts: vi.fn(async () => {}),
}));
import { checkDeleteCode, clearDeleteCodeAttempts, spendDeleteCodeTx } from "@/app/lib/accounting/deleteCode";

vi.mock("@/app/lib/accounting/documents", () => ({
  listAccDocuments: vi.fn(async () => []),
  createInvoiceDraft: vi.fn(async () => ({ id: "d1" })),
  getAccDocument: vi.fn(),
  updateInvoiceDraft: vi.fn(async () => ({ id: "d1" })),
  deleteAccDocument: vi.fn(async () => ({ docNo: null })),
  deletionImpact: vi.fn(),
  issueInvoice: vi.fn(async () => ({ id: "d1", status: "issued" })),
  peekNextDocNo: vi.fn(async () => "INV2026110008"),
  documentSummary: vi.fn(async () => ({})),
  recordExternalInvoice: vi.fn(async () => ({ id: "x1" })),
  updateExternalReference: vi.fn(async () => ({ id: "x1" })),
  recentExternalNotes: vi.fn(async () => ["แฟ้ม 2569"]),
  billingNotesOf: vi.fn(async () => []),
  invoicePaperExtras: vi.fn(async () => ({ salespersonName: "", whtPercent: 0 })),
}));
import * as docs from "@/app/lib/accounting/documents";
vi.mock("@/app/lib/accounting/payments", () => ({ receiptDetail: vi.fn(async () => ({ payment: {}, invoice: {} })) }));
vi.mock("@/app/lib/accounting/creditNotes", () => ({ creditContext: vi.fn(async () => null) }));
import { creditContext } from "@/app/lib/accounting/creditNotes";
vi.mock("@/app/lib/accounting/debitNotes", () => ({ debitContext: vi.fn(async () => null) }));
import { debitContext } from "@/app/lib/accounting/debitNotes";
vi.mock("@/app/lib/accounting/settings", () => ({
  getSellerProfile: vi.fn(async () => ({ seller: { name: "เรา" }, versionId: "v1" })),
  getSellerVersion: vi.fn(async () => ({ name: "เราเวอร์ชันเก่า" })),
}));

import { GET as list, POST as create } from "@/app/api/accounting/documents/route";
import { GET as getOne, PUT as update, DELETE as remove } from "@/app/api/accounting/documents/[id]/route";
import { POST as issue } from "@/app/api/accounting/documents/[id]/issue/route";
import { GET as nextNumber } from "@/app/api/accounting/documents/next-number/route";
import { GET as summary } from "@/app/api/accounting/documents/summary/route";
import { GET as externalNotes, POST as recordExternal } from "@/app/api/accounting/documents/external/route";
import { PATCH as fixReference } from "@/app/api/accounting/documents/[id]/external/route";

const admin = { userId: "admin-001", username: "admin", expiresAt: new Date() } as never;
const user = { id: "admin-001", username: "admin", passwordHash: "x", totpEnabled: true };
const req = (url: string, init: { method?: string; body?: unknown } = {}) =>
  new NextRequest(`http://localhost:3000${url}`, {
    method: init.method ?? "GET",
    headers: { host: "localhost:3000", origin: "http://localhost:3000", "content-type": "application/json" },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const impact = (status: string) => ({ status, docNo: status === "draft" ? null : "INV2026110005", isLatestNumber: true, livePayments: 0, dependentDocs: 0, sale: null, machines: { total: 0, withHistory: 0 } });

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getSession).mockResolvedValue(admin);
  vi.mocked(getTwoFactorUser).mockResolvedValue(user);
  vi.mocked(requirePassword).mockResolvedValue(null);
  vi.mocked(checkDeleteCode).mockResolvedValue("RAW-STATE");
});

describe("the gate", () => {
  it("401s anonymous and 403s without two-factor login, on every document route", async () => {
    vi.mocked(getSession).mockResolvedValue(null);
    expect((await list(req("/api/accounting/documents"))).status).toBe(401);
    vi.mocked(getSession).mockResolvedValue(admin);
    vi.mocked(getTwoFactorUser).mockResolvedValue({ ...user, totpEnabled: false });
    expect((await create(req("/api/accounting/documents", { method: "POST", body: {} }))).status).toBe(403);
    expect((await issue(req("/api/accounting/documents/d1/issue", { method: "POST", body: {} }), ctx("d1"))).status).toBe(403);
    expect(docs.createInvoiceDraft).not.toHaveBeenCalled();
    expect(docs.issueInvoice).not.toHaveBeenCalled();
  });
});

describe("GET /api/accounting/documents", () => {
  it("passes the type, range and search through", async () => {
    await list(req("/api/accounting/documents?type=INV&from=2026-01-01&to=2027-01-01&q=PO-1"));
    expect(docs.listAccDocuments).toHaveBeenCalledWith({ type: "INV", from: "2026-01-01", to: "2027-01-01", q: "PO-1" });
  });

  it("refuses an unknown type or a date that does not exist", async () => {
    expect((await list(req("/api/accounting/documents?type=XX"))).status).toBe(400);
    expect((await list(req("/api/accounting/documents?from=2026-02-31"))).status).toBe(400);
    expect(docs.listAccDocuments).not.toHaveBeenCalled();
  });
});

describe("GET /api/accounting/documents/[id]", () => {
  it("prints an issued document under the company version it was issued with", async () => {
    vi.mocked(docs.getAccDocument).mockResolvedValue({ id: "d1", sellerVersionId: "v0" } as never);
    vi.mocked(docs.deletionImpact).mockResolvedValue(impact("issued") as never);
    const body = await (await getOne(req("/api/accounting/documents/d1"), ctx("d1"))).json();
    expect(body.seller).toEqual({ name: "เราเวอร์ชันเก่า" });
    expect(body.impact.isLatestNumber).toBe(true);
  });

  it("404s a document that is not there", async () => {
    vi.mocked(docs.getAccDocument).mockResolvedValue(null);
    expect((await getOne(req("/api/accounting/documents/x"), ctx("x"))).status).toBe(404);
  });

  // Step 8.
  it("an issued invoice brings its credit notes and any money due back — from the invoice already read", async () => {
    const inv = { id: "inv1", docType: "INV", status: "issued", sellerVersionId: "v0" };
    vi.mocked(docs.getAccDocument).mockResolvedValue(inv as never);
    vi.mocked(docs.deletionImpact).mockResolvedValue(impact("issued") as never);
    vi.mocked(creditContext).mockResolvedValueOnce({ invoice: inv, credit: {}, creditNotes: [{ id: "cn1", docNo: "CN2026110001", status: "issued", issueDate: "2026-11-19", totalSatang: 107000 }], refundDueSatang: 107000 } as never);
    const body = await (await getOne(req("/api/accounting/documents/inv1"), ctx("inv1"))).json();
    expect(creditContext).toHaveBeenCalledWith("inv1", inv);
    expect(body.credit).toEqual({ creditNotes: [{ id: "cn1", docNo: "CN2026110001", status: "issued", issueDate: "2026-11-19", totalSatang: 107000 }], refundDueSatang: 107000 });
    expect(body.creditOf).toBeUndefined();
  });

  // The credit note's paper prints เครดิต from the invoice it is set against (the owner's FlowAccount sample), so `creditOf` carries it.
  it("a credit note brings the invoice it was set against — with that invoice's credit days", async () => {
    vi.mocked(docs.getAccDocument).mockImplementation(async (id: string) =>
      (id === "cn1"
        ? { id: "cn1", docType: "CN", status: "issued", relatedDocId: "inv1", sellerVersionId: "v0" }
        : { id: "inv1", docType: "INV", docNo: "INV2026110001", issueDate: "2026-11-01", isTaxInvoice: true, status: "issued", creditDays: 30 }) as never
    );
    vi.mocked(docs.deletionImpact).mockResolvedValue(impact("issued") as never);
    const body = await (await getOne(req("/api/accounting/documents/cn1"), ctx("cn1"))).json();
    expect(body.creditOf).toEqual({ id: "inv1", docNo: "INV2026110001", issueDate: "2026-11-01", isTaxInvoice: true, creditDays: 30 });
    expect(creditContext).not.toHaveBeenCalled();
    expect(body.credit).toBeUndefined();
  });

  it("an invoice with no credit days to give answers creditDays: null — never undefined", async () => {
    vi.mocked(docs.getAccDocument).mockImplementation(async (id: string) =>
      (id === "cn1"
        ? { id: "cn1", docType: "CN", status: "issued", relatedDocId: "inv1", sellerVersionId: "v0" }
        : { id: "inv1", docType: "INV", docNo: "INV2026110001", issueDate: "2026-11-01", isTaxInvoice: true, status: "issued" }) as never
    );
    vi.mocked(docs.deletionImpact).mockResolvedValue(impact("issued") as never);
    const body = await (await getOne(req("/api/accounting/documents/cn1"), ctx("cn1"))).json();
    expect(body.creditOf).toHaveProperty("creditDays", null);
  });

  it("an invoice paid on the spot (0 credit days) answers 0 — kept apart from none", async () => {
    vi.mocked(docs.getAccDocument).mockImplementation(async (id: string) =>
      (id === "cn1"
        ? { id: "cn1", docType: "CN", status: "issued", relatedDocId: "inv1", sellerVersionId: "v0" }
        : { id: "inv1", docType: "INV", docNo: "INV2026110001", issueDate: "2026-11-01", isTaxInvoice: true, status: "issued", creditDays: 0 }) as never
    );
    vi.mocked(docs.deletionImpact).mockResolvedValue(impact("issued") as never);
    const body = await (await getOne(req("/api/accounting/documents/cn1"), ctx("cn1"))).json();
    expect(body.creditOf.creditDays).toBe(0);
  });

  // Debit notes (ใบเพิ่มหนี้, step 3.3): the mirror of `credit` / `creditOf`.
  describe("debit notes", () => {
    const NOTE = { id: "dn1", docNo: "DN2026110001", status: "issued", issueDate: "2026-11-19", totalSatang: 107000 };
    const INVOICE_DOC = { id: "inv1", docType: "INV", docNo: "INV2026110001", issueDate: "2026-11-01", isTaxInvoice: true, status: "issued", creditDays: 30 };

    it("an issued invoice brings its debit notes — read from the invoice already loaded", async () => {
      vi.mocked(docs.getAccDocument).mockResolvedValue({ ...INVOICE_DOC, sellerVersionId: "v0" } as never);
      vi.mocked(docs.deletionImpact).mockResolvedValue(impact("issued") as never);
      vi.mocked(debitContext).mockResolvedValueOnce({ invoice: INVOICE_DOC, debit: {}, debitNotes: [NOTE] } as never);
      const body = await (await getOne(req("/api/accounting/documents/inv1"), ctx("inv1"))).json();
      expect(debitContext).toHaveBeenCalledWith("inv1", expect.objectContaining({ id: "inv1", docType: "INV" }));
      // Only the notes go out — the context's `invoice` and `debit` figures are the editor's, not this page's.
      expect(body.debit).toEqual({ debitNotes: [NOTE] });
      expect(body.debitOf).toBeUndefined();
    });

    it("a voided invoice brings them too (its notes still show)", async () => {
      vi.mocked(docs.getAccDocument).mockResolvedValue({ ...INVOICE_DOC, status: "void", sellerVersionId: "v0" } as never);
      vi.mocked(docs.deletionImpact).mockResolvedValue(impact("void") as never);
      vi.mocked(debitContext).mockResolvedValueOnce({ invoice: INVOICE_DOC, debit: {}, debitNotes: [{ ...NOTE, status: "void" }] } as never);
      const body = await (await getOne(req("/api/accounting/documents/inv1"), ctx("inv1"))).json();
      expect(body.debit.debitNotes).toHaveLength(1);
    });

    it("an invoice the context answers nothing for omits the key", async () => {
      vi.mocked(docs.getAccDocument).mockResolvedValue({ ...INVOICE_DOC, sellerVersionId: "v0" } as never);
      vi.mocked(docs.deletionImpact).mockResolvedValue(impact("issued") as never);
      vi.mocked(debitContext).mockResolvedValueOnce(null);
      const body = await (await getOne(req("/api/accounting/documents/inv1"), ctx("inv1"))).json();
      expect(body).not.toHaveProperty("debit");
    });

    it("a draft invoice has no debit notes — nothing is read for it", async () => {
      vi.mocked(docs.getAccDocument).mockResolvedValue({ ...INVOICE_DOC, id: "d1", status: "draft", sellerVersionId: "v0" } as never);
      vi.mocked(docs.deletionImpact).mockResolvedValue(impact("draft") as never);
      const body = await (await getOne(req("/api/accounting/documents/d1"), ctx("d1"))).json();
      expect(debitContext).not.toHaveBeenCalled();
      expect(body).not.toHaveProperty("debit");
    });

    it("a credit note gets no `debit` and no `debitOf`", async () => {
      vi.mocked(docs.getAccDocument).mockImplementation(async (id: string) =>
        (id === "cn1" ? { id: "cn1", docType: "CN", status: "issued", relatedDocId: "inv1", sellerVersionId: "v0" } : INVOICE_DOC) as never
      );
      vi.mocked(docs.deletionImpact).mockResolvedValue(impact("issued") as never);
      const body = await (await getOne(req("/api/accounting/documents/cn1"), ctx("cn1"))).json();
      expect(debitContext).not.toHaveBeenCalled();
      expect(body).not.toHaveProperty("debit");
      expect(body).not.toHaveProperty("debitOf");
      expect(body.creditOf.id).toBe("inv1");
    });

    it("a debit note brings the invoice it was added to — with that invoice's credit days, like `creditOf`", async () => {
      vi.mocked(docs.getAccDocument).mockImplementation(async (id: string) =>
        (id === "dn1" ? { id: "dn1", docType: "DN", status: "issued", relatedDocId: "inv1", sellerVersionId: "v0" } : INVOICE_DOC) as never
      );
      vi.mocked(docs.deletionImpact).mockResolvedValue(impact("issued") as never);
      const body = await (await getOne(req("/api/accounting/documents/dn1"), ctx("dn1"))).json();
      expect(body.debitOf).toEqual({ id: "inv1", docNo: "INV2026110001", issueDate: "2026-11-01", isTaxInvoice: true, creditDays: 30 });
      expect(debitContext).not.toHaveBeenCalled();
      expect(creditContext).not.toHaveBeenCalled();
      expect(body).not.toHaveProperty("debit");
      expect(body).not.toHaveProperty("creditOf");
    });

    it("an invoice with no credit days to give answers creditDays: null; one paid on the spot answers 0", async () => {
      const withoutDays: Record<string, unknown> = { ...INVOICE_DOC };
      delete withoutDays.creditDays;
      vi.mocked(docs.deletionImpact).mockResolvedValue(impact("issued") as never);
      const dn = { id: "dn1", docType: "DN", status: "issued", relatedDocId: "inv1", sellerVersionId: "v0" };
      vi.mocked(docs.getAccDocument).mockImplementation(async (id: string) => (id === "dn1" ? dn : withoutDays) as never);
      expect((await (await getOne(req("/api/accounting/documents/dn1"), ctx("dn1"))).json()).debitOf).toHaveProperty("creditDays", null);
      vi.mocked(docs.getAccDocument).mockImplementation(async (id: string) => (id === "dn1" ? dn : { ...INVOICE_DOC, creditDays: 0 }) as never);
      expect((await (await getOne(req("/api/accounting/documents/dn1"), ctx("dn1"))).json()).debitOf.creditDays).toBe(0);
    });

    it("a debit note whose invoice cannot be read answers no `debitOf` — and still answers", async () => {
      vi.mocked(docs.getAccDocument).mockImplementation(async (id: string) => (id === "dn1" ? { id: "dn1", docType: "DN", status: "issued", relatedDocId: "gone", sellerVersionId: "v0" } : null) as never);
      vi.mocked(docs.deletionImpact).mockResolvedValue(impact("issued") as never);
      const res = await getOne(req("/api/accounting/documents/dn1"), ctx("dn1"));
      expect(res.status).toBe(200);
      expect(await res.json()).not.toHaveProperty("debitOf");
    });

    it("an invoice never answers `debitOf`", async () => {
      vi.mocked(docs.getAccDocument).mockResolvedValue({ ...INVOICE_DOC, relatedDocId: "bn1", sellerVersionId: "v0" } as never);
      vi.mocked(docs.deletionImpact).mockResolvedValue(impact("issued") as never);
      const body = await (await getOne(req("/api/accounting/documents/inv1"), ctx("inv1"))).json();
      expect(body).not.toHaveProperty("debitOf");
    });
  });
});

// The invoice's paper prints ผู้ขาย and uses the customer's usual withholding rate (the owner's FlowAccount invoice sample).
describe("GET /api/accounting/documents/[id] — the invoice's paper extras", () => {
  const read = async (doc: Record<string, unknown>) => {
    vi.mocked(docs.getAccDocument).mockResolvedValue({ sellerVersionId: "v0", ...doc } as never);
    vi.mocked(docs.deletionImpact).mockResolvedValue(impact("issued") as never);
    return (await getOne(req(`/api/accounting/documents/${String(doc.id)}`), ctx(String(doc.id)))).json();
  };

  it("an invoice answers paper: { salespersonName, whtPercent }, read for the document's salesperson and company", async () => {
    vi.mocked(docs.invoicePaperExtras).mockResolvedValueOnce({ salespersonName: "Pumin Lomwong", whtPercent: 3 });
    const doc = { id: "inv1", docType: "INV", status: "issued", salespersonId: "sp1", companyId: "co1" };
    const body = await read(doc);
    expect(docs.invoicePaperExtras).toHaveBeenCalledWith(expect.objectContaining({ salespersonId: "sp1", companyId: "co1" }));
    expect(body.paper).toEqual({ salespersonName: "Pumin Lomwong", whtPercent: 3 });
  });

  it("a draft invoice answers it too", async () => {
    vi.mocked(docs.invoicePaperExtras).mockResolvedValueOnce({ salespersonName: "", whtPercent: 0 });
    const body = await read({ id: "d1", docType: "INV", status: "draft", salespersonId: "", companyId: "" });
    expect(body.paper).toEqual({ salespersonName: "", whtPercent: 0 });
  });

  it("a customer PO answers no paper, and nothing is read for one", async () => {
    vi.mocked(docs.invoicePaperExtras).mockClear();
    const body = await read({ id: "x1", docType: "SO", status: "issued", salespersonId: "sp1", companyId: "co1", relatedDocId: null });
    expect(body).not.toHaveProperty("paper");
    expect(docs.invoicePaperExtras).not.toHaveBeenCalled();
  });

  // The credit note's paper (the owner's FlowAccount sample, 2026-12-12) prints ผู้ขาย and the หัก ณ ที่จ่าย column, as an invoice's does.
  it("a credit note answers it too: ผู้ขาย and the customer's usual withholding rate, read for its own salesperson and company", async () => {
    vi.mocked(docs.invoicePaperExtras).mockResolvedValueOnce({ salespersonName: "Pumin Lomwong", whtPercent: 3 });
    const body = await read({ id: "cn1", docType: "CN", status: "issued", salespersonId: "sp1", companyId: "co1", relatedDocId: null });
    expect(docs.invoicePaperExtras).toHaveBeenCalledWith(expect.objectContaining({ salespersonId: "sp1", companyId: "co1" }));
    expect(body.paper).toEqual({ salespersonName: "Pumin Lomwong", whtPercent: 3 });
  });

  // The debit note's paper (step 3.4) is the credit note's mirror: ผู้ขาย and the WHT column come from the same two reads.
  it("a debit note answers it too: ผู้ขาย and the customer's usual withholding rate, read for its own salesperson and company", async () => {
    vi.mocked(docs.invoicePaperExtras).mockResolvedValueOnce({ salespersonName: "Pumin Lomwong", whtPercent: 3 });
    const body = await read({ id: "dn1", docType: "DN", status: "issued", salespersonId: "sp1", companyId: "co1", relatedDocId: null });
    expect(docs.invoicePaperExtras).toHaveBeenCalledWith(expect.objectContaining({ salespersonId: "sp1", companyId: "co1" }));
    expect(body.paper).toEqual({ salespersonName: "Pumin Lomwong", whtPercent: 3 });
  });

  it("a debit note answers its paper beside `debitOf` — and still no `debit` or `creditOf`", async () => {
    vi.mocked(docs.invoicePaperExtras).mockResolvedValueOnce({ salespersonName: "Pumin Lomwong", whtPercent: 3 });
    vi.mocked(docs.getAccDocument).mockImplementation(async (id: string) =>
      (id === "dn1"
        ? { id: "dn1", docType: "DN", status: "issued", relatedDocId: "inv1", salespersonId: "sp1", companyId: "co1", sellerVersionId: "v0" }
        : { id: "inv1", docType: "INV", docNo: "INV2026110001", issueDate: "2026-11-01", isTaxInvoice: true, status: "issued", creditDays: 30 }) as never
    );
    vi.mocked(docs.deletionImpact).mockResolvedValue(impact("issued") as never);
    const body = await (await getOne(req("/api/accounting/documents/dn1"), ctx("dn1"))).json();
    expect(body.paper).toEqual({ salespersonName: "Pumin Lomwong", whtPercent: 3 });
    expect(body.debitOf).toEqual({ id: "inv1", docNo: "INV2026110001", issueDate: "2026-11-01", isTaxInvoice: true, creditDays: 30 });
    expect(body).not.toHaveProperty("debit");
    expect(body).not.toHaveProperty("creditOf");
  });

  // The receipt's paper (the owner's FlowAccount receipt sample, 2026-12-10) prints ผู้ขาย too — the name only.
  it("a receipt answers it too: ผู้ขาย for its paper, read for the receipt's own salesperson and company", async () => {
    vi.mocked(docs.invoicePaperExtras).mockResolvedValueOnce({ salespersonName: "Pumin Lomwong", whtPercent: 3 });
    const body = await read({ id: "re1", docType: "RE", status: "issued", salespersonId: "sp1", companyId: "co1", relatedDocId: "inv1", totalSatang: 2033000 });
    expect(docs.invoicePaperExtras).toHaveBeenCalledWith(expect.objectContaining({ salespersonId: "sp1", companyId: "co1" }));
    expect(body.paper).toEqual({ salespersonName: "Pumin Lomwong", whtPercent: 3 });
  });

  it("a receipt still brings its payment part as before", async () => {
    const body = await read({ id: "re1", docType: "RE", status: "issued", salespersonId: "", companyId: "", relatedDocId: "inv1", totalSatang: 2033000 });
    expect(body).toHaveProperty("receipt");
  });
});

describe("PUT /api/accounting/documents/[id]", () => {
  it("passes the editor's updatedAt along, so a save over a newer one is refused", async () => {
    await update(req("/api/accounting/documents/d1", { method: "PUT", body: { buyerName: "ก", expectedUpdatedAt: "t1" } }), ctx("d1"));
    expect(vi.mocked(docs.updateInvoiceDraft).mock.calls[0][3]).toBe("t1");
  });
});

describe("DELETE /api/accounting/documents/[id]", () => {
  const ACTOR = { userId: "admin-001", username: "admin" };

  it("deletes a draft at once — no code, no password", async () => {
    vi.mocked(docs.deletionImpact).mockResolvedValue(impact("draft") as never);
    const res = await remove(req("/api/accounting/documents/d1", { method: "DELETE" }), ctx("d1"));
    expect(res.status).toBe(200);
    expect(requirePassword).not.toHaveBeenCalled();
    expect(checkDeleteCode).not.toHaveBeenCalled();
    expect(docs.deleteAccDocument).toHaveBeenCalledWith("d1", ACTOR, { confirmed: false });
  });

  it("an issued one needs the emailed code, checked against THIS document and THIS user, and the password is no longer asked", async () => {
    vi.mocked(docs.deletionImpact).mockResolvedValue(impact("issued") as never);
    const res = await remove(req("/api/accounting/documents/d1", { method: "DELETE", body: { code: "123456" } }), ctx("d1"));
    expect(res.status).toBe(200);
    expect(checkDeleteCode).toHaveBeenCalledWith("123456", "d1", ACTOR);
    expect(requirePassword).not.toHaveBeenCalled();
    expect(docs.deleteAccDocument).toHaveBeenCalledWith("d1", ACTOR, { confirmed: true, spendCode: expect.any(Function) });
  });

  it("a password in the body opens nothing — an issued one without a code is refused and nothing is deleted", async () => {
    vi.mocked(docs.deletionImpact).mockResolvedValue(impact("issued") as never);
    vi.mocked(checkDeleteCode).mockRejectedValue(new ApiError(400, "กรุณากรอกรหัส 6 หลักจากอีเมล"));
    const res = await remove(req("/api/accounting/documents/d1", { method: "DELETE", body: { password: "right" } }), ctx("d1"));
    expect(res.status).toBe(400);
    expect(checkDeleteCode).toHaveBeenCalledWith(undefined, "d1", ACTOR);
    expect(requirePassword).not.toHaveBeenCalled();
    expect(docs.deleteAccDocument).not.toHaveBeenCalled();
    expect(clearDeleteCodeAttempts).not.toHaveBeenCalled();
  });

  it("no body at all, or a malformed code: 400 from the checker, nothing deleted", async () => {
    vi.mocked(docs.deletionImpact).mockResolvedValue(impact("issued") as never);
    vi.mocked(checkDeleteCode).mockRejectedValue(new ApiError(400, "กรุณากรอกรหัส 6 หลักจากอีเมล"));
    const noBody = await remove(req("/api/accounting/documents/d1", { method: "DELETE" }), ctx("d1"));
    expect(noBody.status).toBe(400);
    expect(checkDeleteCode).toHaveBeenLastCalledWith(undefined, "d1", ACTOR);
    const malformed = await remove(req("/api/accounting/documents/d1", { method: "DELETE", body: { code: "12ab" } }), ctx("d1"));
    expect(malformed.status).toBe(400);
    expect(checkDeleteCode).toHaveBeenLastCalledWith("12ab", "d1", ACTOR);
    expect((await malformed.json()).error).toBe("กรุณากรอกรหัส 6 หลักจากอีเมล");
    expect(docs.deleteAccDocument).not.toHaveBeenCalled();
  });

  it("the checker's refusals pass through (wrong code, no request or expired, too many tries) — nothing deleted", async () => {
    vi.mocked(docs.deletionImpact).mockResolvedValue(impact("issued") as never);
    for (const message of ["รหัสยืนยันไม่ถูกต้อง", "ไม่มีคำขอลบเอกสารนี้ หรือรหัสหมดอายุแล้ว กรุณาขอรหัสใหม่", "กรอกรหัส OTP ผิดเกินจำนวนที่กำหนด กรุณาขอรหัสใหม่"]) {
      vi.mocked(checkDeleteCode).mockRejectedValueOnce(new ApiError(400, message));
      const res = await remove(req("/api/accounting/documents/d1", { method: "DELETE", body: { code: "123456" } }), ctx("d1"));
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe(message);
    }
    expect(docs.deleteAccDocument).not.toHaveBeenCalled();
  });

  it("a voided document needs the code too", async () => {
    vi.mocked(docs.deletionImpact).mockResolvedValue(impact("void") as never);
    await remove(req("/api/accounting/documents/d1", { method: "DELETE", body: { code: "123456" } }), ctx("d1"));
    expect(checkDeleteCode).toHaveBeenCalledWith("123456", "d1", ACTOR);
    expect(docs.deleteAccDocument).toHaveBeenCalledWith("d1", ACTOR, { confirmed: true, spendCode: expect.any(Function) });
  });

  it("hands the store a way to spend EXACTLY the stored code the checker read, inside its transaction", async () => {
    vi.mocked(docs.deletionImpact).mockResolvedValue(impact("issued") as never);
    vi.mocked(checkDeleteCode).mockResolvedValue("THE-STATE-IT-READ");
    await remove(req("/api/accounting/documents/d1", { method: "DELETE", body: { code: "123456" } }), ctx("d1"));
    const opts = vi.mocked(docs.deleteAccDocument).mock.calls[0][2] as { spendCode: (conn: unknown) => Promise<void> };
    expect(spendDeleteCodeTx).not.toHaveBeenCalled(); // the route itself spends nothing
    const conn = { query: vi.fn() };
    await opts.spendCode(conn);
    expect(spendDeleteCodeTx).toHaveBeenCalledWith(conn, "THE-STATE-IT-READ");
  });

  it("after the delete went through, the guess count starts afresh", async () => {
    vi.mocked(docs.deletionImpact).mockResolvedValue(impact("issued") as never);
    await remove(req("/api/accounting/documents/d1", { method: "DELETE", body: { code: "123456" } }), ctx("d1"));
    expect(clearDeleteCodeAttempts).toHaveBeenCalledTimes(1);
  });

  it("a delete the store refuses (spent code, a payment, …) passes through and counts as nothing done", async () => {
    vi.mocked(docs.deletionImpact).mockResolvedValue(impact("issued") as never);
    vi.mocked(docs.deleteAccDocument).mockRejectedValueOnce(new ApiError(409, "รหัสนี้ถูกใช้ไปแล้ว กรุณาขอรหัสใหม่"));
    const res = await remove(req("/api/accounting/documents/d1", { method: "DELETE", body: { code: "123456" } }), ctx("d1"));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("รหัสนี้ถูกใช้ไปแล้ว กรุณาขอรหัสใหม่");
    expect(clearDeleteCodeAttempts).not.toHaveBeenCalled();
  });

  it("404s a document that is not there — no code is looked at", async () => {
    vi.mocked(docs.deletionImpact).mockResolvedValue(null);
    expect((await remove(req("/api/accounting/documents/x", { method: "DELETE" }), ctx("x"))).status).toBe(404);
    expect(checkDeleteCode).not.toHaveBeenCalled();
  });

  it("is behind the gate: anonymous 401, no two-factor 403 — nothing read, nothing deleted", async () => {
    vi.mocked(getSession).mockResolvedValue(null);
    expect((await remove(req("/api/accounting/documents/d1", { method: "DELETE", body: { code: "123456" } }), ctx("d1"))).status).toBe(401);
    vi.mocked(getSession).mockResolvedValue(admin);
    vi.mocked(getTwoFactorUser).mockResolvedValue({ ...user, totpEnabled: false });
    expect((await remove(req("/api/accounting/documents/d1", { method: "DELETE", body: { code: "123456" } }), ctx("d1"))).status).toBe(403);
    expect(docs.deletionImpact).not.toHaveBeenCalled();
    expect(docs.deleteAccDocument).not.toHaveBeenCalled();
  });
});

describe("issue / next number / summary", () => {
  it("issues with the editor's updatedAt", async () => {
    await issue(req("/api/accounting/documents/d1/issue", { method: "POST", body: { expectedUpdatedAt: "t1" } }), ctx("d1"));
    expect(docs.issueInvoice).toHaveBeenCalledWith("d1", expect.anything(), "t1");
  });

  it("previews the next number only for a real type and date", async () => {
    expect(await (await nextNumber(req("/api/accounting/documents/next-number?type=INV&date=2026-11-18"))).json()).toEqual({ docNo: "INV2026110008" });
    expect((await nextNumber(req("/api/accounting/documents/next-number?type=SO&date=2026-11-18"))).status).toBe(400);
    expect((await nextNumber(req("/api/accounting/documents/next-number?type=INV&date=2026-13-01"))).status).toBe(400);
  });

  it("summarises the month asked for (this month by default)", async () => {
    await summary(req("/api/accounting/documents/summary?month=2026-10"));
    expect(vi.mocked(docs.documentSummary).mock.calls[0].slice(1)).toEqual(["2026-10-01", "2026-11-01"]);
    expect((await summary(req("/api/accounting/documents/summary?month=2026-13"))).status).toBe(400);
  });
});

describe("outside documents", () => {
  it("records one with its number, storage note and printed VAT", async () => {
    const res = await recordExternal(req("/api/accounting/documents/external", { method: "POST", body: { buyerName: "ก", docNo: " IV-42 ", externalNote: "แฟ้ม", vatSatangOverride: 406002, lines: [] } }));
    expect(res.status).toBe(201);
    expect(vi.mocked(docs.recordExternalInvoice).mock.calls[0][1]).toEqual({ docNo: "IV-42", externalNote: "แฟ้ม", vatSatangOverride: 406002 });
  });

  it("suggests where papers were kept lately", async () => {
    expect(await (await externalNotes()).json()).toEqual({ notes: ["แฟ้ม 2569"] });
  });

  it("fixes a number with a reason", async () => {
    await fixReference(req("/api/accounting/documents/x1/external", { method: "PATCH", body: { docNo: " IV-0042 ", externalNote: "แฟ้ม", reason: "พิมพ์ผิด" } }), ctx("x1"));
    expect(docs.updateExternalReference).toHaveBeenCalledWith("x1", { docNo: "IV-0042", externalNote: "แฟ้ม", reason: "พิมพ์ผิด" }, expect.anything());
  });

  it("is behind the same gate", async () => {
    vi.mocked(getTwoFactorUser).mockResolvedValue({ ...user, totpEnabled: false });
    expect((await recordExternal(req("/api/accounting/documents/external", { method: "POST", body: {} }))).status).toBe(403);
    expect(docs.recordExternalInvoice).not.toHaveBeenCalled();
  });
});

// ── An invoice made from a ใบวางบิล of typed items (owner, 2026-12-08) ─────────────────────────────────
describe("POST /api/accounting/documents — billingNoteId", () => {
  const BODY = {
    issueDate: "2026-12-08", creditDays: 30, companyId: "co1", customerId: "c1", salespersonId: "", buyerName: "บริษัท เอ จำกัด", buyerAddress: "", buyerTaxId: "", buyerBranch: "",
    priceMode: "exclusive", discountSatang: 0, isTaxInvoice: true, customerPoNo: "", projectName: "", note: "",
    lines: [{ lineType: "goods", productId: "", name: "เครื่องชั่ง", qty: 1, unit: "เครื่อง", unitPriceSatang: 100000, discountSatang: 0, isMachine: false, serials: "", warrantyMonths: null }],
  };
  const post = (extra: Record<string, unknown>) => create(req("/api/accounting/documents", { method: "POST", body: { ...BODY, ...extra } }));

  it("passes the billing note's id as the third argument — the invoice is made from it", async () => {
    const res = await post({ billingNoteId: "bn-1" });
    expect(res.status).toBe(201);
    expect(vi.mocked(docs.createInvoiceDraft)).toHaveBeenCalledTimes(1);
    const [input, actor, opts] = vi.mocked(docs.createInvoiceDraft).mock.calls[0];
    expect(input).toMatchObject({ buyerName: "บริษัท เอ จำกัด" });
    expect(actor).toMatchObject({ username: "admin" });
    expect(opts).toEqual({ billingNoteId: "bn-1" });
  });

  it("the id is trimmed and cut to 36 characters (an id's length)", async () => {
    await post({ billingNoteId: `  ${"a".repeat(50)}  ` });
    expect(vi.mocked(docs.createInvoiceDraft).mock.calls[0][2]).toEqual({ billingNoteId: "a".repeat(36) });
  });

  it("without one — missing, empty, blank, or not a string (a number, an object, null) — it is a plain invoice draft: no third argument", async () => {
    await post({});
    await post({ billingNoteId: "" });
    await post({ billingNoteId: "   " });
    await post({ billingNoteId: 123 });
    await post({ billingNoteId: { id: "bn1" } });
    await post({ billingNoteId: null });
    await post({ billingNoteId: ["bn1"] });
    const all = vi.mocked(docs.createInvoiceDraft).mock.calls;
    expect(all).toHaveLength(7);
    for (const call of all) expect(call[2]).toBeUndefined();
  });

  it("the id is not part of the invoice the rules read", async () => {
    await post({ billingNoteId: "bn-1" });
    expect(vi.mocked(docs.createInvoiceDraft).mock.calls[0][0]).not.toHaveProperty("billingNoteId");
  });
});

describe("GET /api/accounting/documents/[id] — fromBillingNote", () => {
  const BN = { id: "bn1", docType: "BN", docNo: "BN2026120001", status: "issued", issueDate: "2026-12-08" };
  const answer = async (inv: Record<string, unknown>) => {
    vi.mocked(docs.getAccDocument).mockImplementation(async (id: string) => (id === "bn1" ? BN : id === inv.id ? inv : null) as never);
    vi.mocked(docs.deletionImpact).mockResolvedValue(impact(String(inv.status)) as never);
    return (await getOne(req(`/api/accounting/documents/${inv.id}`), ctx(String(inv.id)))).json();
  };

  it("an invoice made from a billing note says which — for a draft too", async () => {
    expect((await answer({ id: "inv1", docType: "INV", status: "draft", relatedDocId: "bn1", sellerVersionId: null })).fromBillingNote).toEqual({ id: "bn1", docNo: "BN2026120001" });
    expect((await answer({ id: "inv2", docType: "INV", status: "issued", relatedDocId: "bn1", sellerVersionId: "v0" })).fromBillingNote).toEqual({ id: "bn1", docNo: "BN2026120001" });
  });

  it("an invoice with no link says nothing — and the billing note is not even read", async () => {
    const body = await answer({ id: "inv3", docType: "INV", status: "issued", relatedDocId: null, sellerVersionId: "v0" });
    expect(body.fromBillingNote).toBeUndefined();
    expect(docs.getAccDocument).not.toHaveBeenCalledWith("bn1");
  });

  it("a link that is not to a billing note says nothing", async () => {
    vi.mocked(docs.getAccDocument).mockImplementation(async (id: string) => (id === "x1" ? { id: "x1", docType: "INV", status: "issued", relatedDocId: "other1", sellerVersionId: "v0" } : { id: "other1", docType: "SO" }) as never);
    vi.mocked(docs.deletionImpact).mockResolvedValue(impact("issued") as never);
    const body = await (await getOne(req("/api/accounting/documents/x1"), ctx("x1"))).json();
    expect(body.fromBillingNote).toBeUndefined();
  });

  it("a link to a document that is gone says nothing", async () => {
    vi.mocked(docs.getAccDocument).mockImplementation(async (id: string) => (id === "x2" ? { id: "x2", docType: "INV", status: "issued", relatedDocId: "gone", sellerVersionId: "v0" } : null) as never);
    vi.mocked(docs.deletionImpact).mockResolvedValue(impact("issued") as never);
    const body = await (await getOne(req("/api/accounting/documents/x2"), ctx("x2"))).json();
    expect(body.fromBillingNote).toBeUndefined();
  });

  it("only an invoice carries it: a receipt of a billing note (its relatedDocId is the note too) does not", async () => {
    const body = await answer({ id: "re1", docType: "RE", status: "issued", relatedDocId: "bn1", sellerVersionId: "v0" });
    expect(body.fromBillingNote).toBeUndefined();
  });
});
