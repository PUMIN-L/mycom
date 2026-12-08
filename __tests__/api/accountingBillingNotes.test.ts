// @vitest-environment node
/**
 * The billing-note routes — behind the module's gate like the rest; what the
 * browser sends is cleaned before the store sees it; cancelling asks for a
 * reason, not the password (not a tax document).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/app/lib/db", () => ({ query: vi.fn(), withTransaction: vi.fn() }));
vi.mock("@/app/lib/session", () => ({ getSession: vi.fn() }));
import { getSession } from "@/app/lib/session";
vi.mock("@/app/lib/twoFactor", () => ({ getTwoFactorUser: vi.fn() }));
import { getTwoFactorUser } from "@/app/lib/twoFactor";
vi.mock("@/app/lib/twoFactorReauth", () => ({ requirePassword: vi.fn() }));
import { requirePassword } from "@/app/lib/twoFactorReauth";

vi.mock("@/app/lib/accounting/billingNotes", () => ({
  listBillingNotes: vi.fn(async () => []),
  createBillingNote: vi.fn(async () => ({ id: "bn1", docType: "BN", docNo: "BN2026110001" })),
  openInvoicesFor: vi.fn(async () => []),
  billingNoteDetail: vi.fn(),
  recordBillingPayment: vi.fn(async () => ({ receipts: [{ id: "re1", docNo: "RE2026110007", title: "ใบเสร็จรับเงิน" }], groupId: "g1" })),
  voidBillingNote: vi.fn(async () => ({ id: "bn1", status: "void" })),
  updateBillingNoteText: vi.fn(async () => ({ id: "bn1", docType: "BN", note: "ใหม่" })),
  updateBillingNote: vi.fn(async () => ({ id: "bn1", docType: "BN", note: "แก้ทั้งใบ", updatedAt: "2026-11-20T00:00:00.000Z" })),
}));
import * as billing from "@/app/lib/accounting/billingNotes";
vi.mock("@/app/lib/accounting/documents", () => ({ deletionImpact: vi.fn(async () => ({ status: "issued" })) }));
vi.mock("@/app/lib/accounting/settings", () => ({
  getSellerProfile: vi.fn(async () => ({ seller: { name: "เรา (ปัจจุบัน)" }, versionId: "v2" })),
  getSellerVersion: vi.fn(async () => ({ name: "เรา (ตอนวางบิล)" })),
}));

import { GET as list, POST as create } from "@/app/api/accounting/billing-notes/route";
import { GET as openInvoices } from "@/app/api/accounting/billing-notes/open-invoices/route";
import { GET as getOne, PATCH as editNote, PUT as editBillingNote } from "@/app/api/accounting/billing-notes/[id]/route";
import { POST as pay } from "@/app/api/accounting/billing-notes/[id]/payments/route";
import { POST as cancel } from "@/app/api/accounting/billing-notes/[id]/void/route";

const admin = { userId: "admin-001", username: "admin", expiresAt: new Date() } as never;
const user = { id: "admin-001", username: "admin", passwordHash: "x", totpEnabled: true };
const actor = { userId: "admin-001", username: "admin" };
const req = (url: string, init: { method?: string; body?: unknown; raw?: string } = {}) =>
  new NextRequest(`http://localhost:3000${url}`, {
    method: init.method ?? "GET",
    headers: { host: "localhost:3000", origin: "http://localhost:3000", "content-type": "application/json" },
    body: init.raw ?? (init.body === undefined ? undefined : JSON.stringify(init.body)),
  });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getSession).mockResolvedValue(admin);
  vi.mocked(getTwoFactorUser).mockResolvedValue(user);
  vi.mocked(requirePassword).mockResolvedValue(null);
});

describe("the gate", () => {
  it("401s anonymous and 403s without two-factor login, on every billing-note route", async () => {
    vi.mocked(getSession).mockResolvedValue(null);
    expect((await list(req("/api/accounting/billing-notes"))).status).toBe(401);
    expect((await openInvoices(req("/api/accounting/billing-notes/open-invoices?companyId=co1"))).status).toBe(401);
    expect((await getOne(req("/api/accounting/billing-notes/bn1"), ctx("bn1"))).status).toBe(401);
    vi.mocked(getSession).mockResolvedValue(admin);
    vi.mocked(getTwoFactorUser).mockResolvedValue({ ...user, totpEnabled: false });
    expect((await create(req("/api/accounting/billing-notes", { method: "POST", body: {} }))).status).toBe(403);
    expect((await editNote(req("/api/accounting/billing-notes/bn1", { method: "PATCH", body: { note: "x" } }), ctx("bn1"))).status).toBe(403);
    expect((await pay(req("/api/accounting/billing-notes/bn1/payments", { method: "POST", body: {} }), ctx("bn1"))).status).toBe(403);
    expect((await cancel(req("/api/accounting/billing-notes/bn1/void", { method: "POST", body: { reason: "x" } }), ctx("bn1"))).status).toBe(403);
    expect(billing.createBillingNote).not.toHaveBeenCalled();
    expect(billing.recordBillingPayment).not.toHaveBeenCalled();
    expect(billing.voidBillingNote).not.toHaveBeenCalled();
    expect(billing.updateBillingNoteText).not.toHaveBeenCalled();
  });

  it("401s an anonymous note edit", async () => {
    vi.mocked(getSession).mockResolvedValue(null);
    expect((await editNote(req("/api/accounting/billing-notes/bn1", { method: "PATCH", body: { note: "x" } }), ctx("bn1"))).status).toBe(401);
    expect(billing.updateBillingNoteText).not.toHaveBeenCalled();
  });
});

describe("/api/accounting/billing-notes", () => {
  it("lists in the range and search asked for, never cached — refuses a range that is not dates", async () => {
    const res = await list(req("/api/accounting/billing-notes?from=2026-11-01&to=2026-12-01&q=BN"));
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(billing.listBillingNotes).toHaveBeenCalledWith({ from: "2026-11-01", to: "2026-12-01", q: "BN" });
    expect((await list(req("/api/accounting/billing-notes?to=2026-13-01"))).status).toBe(400);
  });

  it("makes one from a cleaned body — each invoice once — 201", async () => {
    const res = await create(
      req("/api/accounting/billing-notes", { method: "POST", body: { companyId: "co1", invoiceIds: ["A", "B", "A"], issueDate: "2026-11-19", creditDays: "30", note: " นัดรับเช็ค " } })
    );
    expect(res.status).toBe(201);
    expect(billing.createBillingNote).toHaveBeenCalledWith(
      // No ผู้ขาย sent: null — the store takes the latest invoice's.
      { companyId: "co1", buyerName: "", invoiceIds: ["A", "B"], issueDate: "2026-11-19", creditDays: 30, note: "นัดรับเช็ค", salespersonId: null },
      actor
    );
  });

  it("passes the ผู้ขาย chosen on the form — '' for none", async () => {
    await create(req("/api/accounting/billing-notes", { method: "POST", body: { companyId: "co1", invoiceIds: ["A"], issueDate: "2026-11-19", creditDays: 30, note: "", salespersonId: " sp9 " } }));
    expect(vi.mocked(billing.createBillingNote).mock.calls[0][0]).toMatchObject({ salespersonId: "sp9" });
    await create(req("/api/accounting/billing-notes", { method: "POST", body: { companyId: "co1", invoiceIds: ["A"], issueDate: "2026-11-19", creditDays: 30, note: "", salespersonId: "" } }));
    expect(vi.mocked(billing.createBillingNote).mock.calls[1][0]).toMatchObject({ salespersonId: "" });
  });

  it("takes the credit in days — the due date is not the browser's to send (the store works it out)", async () => {
    await create(req("/api/accounting/billing-notes", { method: "POST", body: { companyId: "co1", invoiceIds: ["A"], issueDate: "2026-11-19", creditDays: 45, dueDate: "2026-01-01", note: "" } }));
    const [input] = vi.mocked(billing.createBillingNote).mock.calls[0];
    expect(input).toMatchObject({ creditDays: 45 });
    expect(input).not.toHaveProperty("dueDate");
  });

  it("lists a customer's open invoices, by record or by name", async () => {
    await openInvoices(req("/api/accounting/billing-notes/open-invoices?buyerName=%E0%B8%A3%E0%B9%89%E0%B8%B2%E0%B8%99"));
    expect(billing.openInvoicesFor).toHaveBeenCalledWith({ companyId: "", buyerName: "ร้าน" }, undefined);
  });

  it("passes the note being edited (forNote) so its own invoices are listed with what they are billed at — cut to 64 characters", async () => {
    await openInvoices(req("/api/accounting/billing-notes/open-invoices?companyId=co1&forNote=bn1"));
    expect(billing.openInvoicesFor).toHaveBeenLastCalledWith({ companyId: "co1", buyerName: "" }, "bn1");
    await openInvoices(req(`/api/accounting/billing-notes/open-invoices?companyId=co1&forNote=${"x".repeat(100)}`));
    expect(vi.mocked(billing.openInvoicesFor).mock.calls[1][1]).toBe("x".repeat(64));
    // An empty one is no note at all.
    await openInvoices(req("/api/accounting/billing-notes/open-invoices?companyId=co1&forNote="));
    expect(vi.mocked(billing.openInvoicesFor).mock.calls[2][1]).toBeUndefined();
  });
});

describe("/api/accounting/billing-notes/[id]", () => {
  it("brings the note with our company as it was when billed, and what deleting it would do; 404 for none", async () => {
    vi.mocked(billing.billingNoteDetail).mockResolvedValueOnce({ note: { id: "bn1", sellerVersionId: "v1" } } as never);
    const res = await getOne(req("/api/accounting/billing-notes/bn1"), ctx("bn1"));
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.json()).toMatchObject({ seller: { name: "เรา (ตอนวางบิล)" }, impact: { status: "issued" } });
    vi.mocked(billing.billingNoteDetail).mockResolvedValueOnce(null);
    expect((await getOne(req("/api/accounting/billing-notes/zzz"), ctx("zzz"))).status).toBe(404);
  });

  it("records money received against it from a cleaned body — 201", async () => {
    const res = await pay(req("/api/accounting/billing-notes/bn1/payments", { method: "POST", body: { paidDate: "2026-11-19", method: "cheque", amountSatang: "160500", whtSatang: 1500, whtPercent: 3 } }), ctx("bn1"));
    expect(res.status).toBe(201);
    const [id, input, who] = vi.mocked(billing.recordBillingPayment).mock.calls[0];
    expect([id, who]).toEqual(["bn1", actor]);
    expect(input).toMatchObject({ amountSatang: 160500, method: "cheque", whtSatang: 1500, whtPercent: 3 });
  });

  it("PATCH changes the note's text only: cleaned, the editor named for the history — 200", async () => {
    const res = await editNote(req("/api/accounting/billing-notes/bn1", { method: "PATCH", body: { note: "  เดี๋ยวค่อยเก็บเงิน  ", creditDays: 99, buyerName: "อย่าแตะ" } }), ctx("bn1"));
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(billing.updateBillingNoteText).toHaveBeenCalledWith("bn1", "เดี๋ยวค่อยเก็บเงิน", actor);
    expect(await res.json()).toMatchObject({ id: "bn1", note: "ใหม่" });
  });

  it("PATCH passes an overlong note on UNCUT (one character past the limit) so the store refuses it; an empty one clears the note", async () => {
    await editNote(req("/api/accounting/billing-notes/bn1", { method: "PATCH", body: { note: "ก".repeat(5000) } }), ctx("bn1"));
    expect(String(vi.mocked(billing.updateBillingNoteText).mock.calls[0][1])).toHaveLength(1001);
    await editNote(req("/api/accounting/billing-notes/bn1", { method: "PATCH", body: { note: "" } }), ctx("bn1"));
    expect(vi.mocked(billing.updateBillingNoteText).mock.calls[1][1]).toBe("");
  });

  it("PATCH without a text (missing, not a string, not JSON) is 400 — never read as 'clear the note'", async () => {
    for (const body of [{}, { note: null }, { note: ["x"] }, { note: 5 }]) {
      expect((await editNote(req("/api/accounting/billing-notes/bn1", { method: "PATCH", body }), ctx("bn1"))).status).toBe(400);
    }
    expect((await editNote(req("/api/accounting/billing-notes/bn1", { method: "PATCH", raw: "nope" }), ctx("bn1"))).status).toBe(400);
    expect(billing.updateBillingNoteText).not.toHaveBeenCalled();
  });

  it("PATCH lets the store's refusals through — a cancelled note 409, too long 400, not a note 404", async () => {
    const { ApiError } = await import("@/app/lib/apiHelpers");
    for (const status of [409, 400, 404]) {
      vi.mocked(billing.updateBillingNoteText).mockRejectedValueOnce(new ApiError(status, "ไม่ได้"));
      expect((await editNote(req("/api/accounting/billing-notes/bn1", { method: "PATCH", body: { note: "x" } }), ctx("bn1"))).status).toBe(status);
    }
  });

  it("PUT edits the whole note from a cleaned body — each invoice once, the editor named, the page's updatedAt passed for the stale check — 200", async () => {
    const res = await editBillingNote(
      req("/api/accounting/billing-notes/bn1", {
        method: "PUT",
        body: { companyId: "co1", invoiceIds: ["A", "B", "A"], issueDate: "2026-11-20", creditDays: "45", note: " แก้ใหม่ ", salespersonId: " sp9 ", dueDate: "2026-01-01", expectedUpdatedAt: "2026-11-19T03:00:00.000Z" },
      }),
      ctx("bn1")
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(billing.updateBillingNote).toHaveBeenCalledWith(
      "bn1",
      { companyId: "co1", buyerName: "", invoiceIds: ["A", "B"], issueDate: "2026-11-20", creditDays: 45, note: "แก้ใหม่", salespersonId: "sp9" },
      actor,
      "2026-11-19T03:00:00.000Z"
    );
    // The due date is not the browser's to send.
    expect(vi.mocked(billing.updateBillingNote).mock.calls[0][1]).not.toHaveProperty("dueDate");
    expect(await res.json()).toMatchObject({ id: "bn1", note: "แก้ทั้งใบ" });
  });

  it("PUT without expectedUpdatedAt (or one that is not text) passes none; a long one is cut to 40 characters; no ผู้ขาย sent keeps the note's (null)", async () => {
    const body = { companyId: "co1", invoiceIds: ["A"], issueDate: "2026-11-20", creditDays: 30, note: "" };
    await editBillingNote(req("/api/accounting/billing-notes/bn1", { method: "PUT", body }), ctx("bn1"));
    expect(vi.mocked(billing.updateBillingNote).mock.calls[0][3]).toBeUndefined();
    expect(vi.mocked(billing.updateBillingNote).mock.calls[0][1]).toMatchObject({ salespersonId: null });
    await editBillingNote(req("/api/accounting/billing-notes/bn1", { method: "PUT", body: { ...body, expectedUpdatedAt: 12345 } }), ctx("bn1"));
    expect(vi.mocked(billing.updateBillingNote).mock.calls[1][3]).toBeUndefined();
    await editBillingNote(req("/api/accounting/billing-notes/bn1", { method: "PUT", body: { ...body, expectedUpdatedAt: "y".repeat(80) } }), ctx("bn1"));
    expect(vi.mocked(billing.updateBillingNote).mock.calls[2][3]).toBe("y".repeat(40));
  });

  it("PUT is behind the gate — 401 anonymous, 403 without two-factor — and lets the store's refusals through (a paid note 409, a problem 400, not a note 404)", async () => {
    vi.mocked(getSession).mockResolvedValue(null);
    expect((await editBillingNote(req("/api/accounting/billing-notes/bn1", { method: "PUT", body: {} }), ctx("bn1"))).status).toBe(401);
    vi.mocked(getSession).mockResolvedValue(admin);
    vi.mocked(getTwoFactorUser).mockResolvedValue({ ...user, totpEnabled: false });
    expect((await editBillingNote(req("/api/accounting/billing-notes/bn1", { method: "PUT", body: {} }), ctx("bn1"))).status).toBe(403);
    expect(billing.updateBillingNote).not.toHaveBeenCalled();
    vi.mocked(getTwoFactorUser).mockResolvedValue(user);
    const { ApiError } = await import("@/app/lib/apiHelpers");
    for (const status of [409, 400, 404]) {
      vi.mocked(billing.updateBillingNote).mockRejectedValueOnce(new ApiError(status, "ไม่ได้"));
      expect((await editBillingNote(req("/api/accounting/billing-notes/bn1", { method: "PUT", body: { companyId: "co1" } }), ctx("bn1"))).status).toBe(status);
    }
  });

  it("cancels with the reason — no password; a body that is not JSON passes no reason", async () => {
    await cancel(req("/api/accounting/billing-notes/bn1/void", { method: "POST", body: { reason: "วางบิลใหม่" } }), ctx("bn1"));
    expect(billing.voidBillingNote).toHaveBeenCalledWith("bn1", "วางบิลใหม่", actor);
    expect(requirePassword).not.toHaveBeenCalled();
    await cancel(req("/api/accounting/billing-notes/bn1/void", { method: "POST", raw: "nope" }), ctx("bn1"));
    expect(billing.voidBillingNote).toHaveBeenLastCalledWith("bn1", "", actor);
  });
});
