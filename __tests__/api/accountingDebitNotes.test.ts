// @vitest-environment node
/**
 * The debit-note routes (step 3.2a) — behind the module's gate like the rest; what the browser sends is
 * cleaned before the store sees it; voiding a tax document asks a reason FIRST (a typo there spends no
 * password try), then the password. The mirror of the credit-note routes' tests.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest, NextResponse } from "next/server";

vi.mock("@/app/lib/db", () => ({ query: vi.fn(), withTransaction: vi.fn() }));
vi.mock("@/app/lib/session", () => ({ getSession: vi.fn() }));
import { getSession } from "@/app/lib/session";
vi.mock("@/app/lib/twoFactor", () => ({ getTwoFactorUser: vi.fn() }));
import { getTwoFactorUser } from "@/app/lib/twoFactor";
vi.mock("@/app/lib/twoFactorReauth", () => ({ requirePassword: vi.fn() }));
import { requirePassword } from "@/app/lib/twoFactorReauth";

vi.mock("@/app/lib/accounting/debitNotes", () => ({
  listDebitNotes: vi.fn(async () => []),
  issueDebitNote: vi.fn(async () => ({ id: "dn1", docType: "DN", docNo: "DN2026110001" })),
  debitContext: vi.fn(),
  voidDebitNote: vi.fn(async () => ({ id: "dn1", status: "void" })),
}));
import * as debits from "@/app/lib/accounting/debitNotes";

import { GET as list, POST as issue } from "@/app/api/accounting/debit-notes/route";
import { GET as context } from "@/app/api/accounting/debit-notes/context/route";
import { POST as voidDebit } from "@/app/api/accounting/debit-notes/[id]/void/route";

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
const post = (url: string, body?: unknown, raw?: string) => req(url, { method: "POST", body, raw });

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getSession).mockResolvedValue(admin);
  vi.mocked(getTwoFactorUser).mockResolvedValue(user);
  vi.mocked(requirePassword).mockResolvedValue(null);
});

describe("the gate", () => {
  it("401s anonymous and 403s without two-factor login, on every route", async () => {
    vi.mocked(getSession).mockResolvedValue(null);
    expect((await list(req("/api/accounting/debit-notes"))).status).toBe(401);
    expect((await context(req("/api/accounting/debit-notes/context?invoice=inv1"))).status).toBe(401);
    expect((await issue(post("/api/accounting/debit-notes", {}))).status).toBe(401);
    vi.mocked(getSession).mockResolvedValue(admin);
    vi.mocked(getTwoFactorUser).mockResolvedValue({ ...user, totpEnabled: false });
    expect((await list(req("/api/accounting/debit-notes"))).status).toBe(403);
    expect((await voidDebit(post("/api/accounting/debit-notes/dn1/void", { reason: "x", password: "p" }), ctx("dn1"))).status).toBe(403);
    expect(debits.issueDebitNote).not.toHaveBeenCalled();
    expect(debits.voidDebitNote).not.toHaveBeenCalled();
    expect(debits.listDebitNotes).not.toHaveBeenCalled();
  });
});

describe("/api/accounting/debit-notes", () => {
  it("lists in the range and search asked for, never cached — refuses a range that is not dates", async () => {
    const res = await list(req("/api/accounting/debit-notes?from=2026-11-01&to=2026-12-01&q=DN"));
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(debits.listDebitNotes).toHaveBeenCalledWith({ from: "2026-11-01", to: "2026-12-01", q: "DN" });
    expect((await list(req("/api/accounting/debit-notes?from=2026-02-30"))).status).toBe(400);
    expect((await list(req("/api/accounting/debit-notes?to=nope"))).status).toBe(400);
  });

  it("issues one from a cleaned body — 201, never cached, the actor passed on", async () => {
    const res = await issue(
      post("/api/accounting/debit-notes", {
        invoiceId: "inv1",
        issueDate: "2026-11-19",
        reason: "  เพิ่มราคาสินค้า เนื่องจากสินค้าเกินกว่าจำนวนที่ตกลงซื้อขาย  ",
        lines: [{ lineType: "goods", productId: "p1", name: "เครื่องวัดความดัน", qty: 1, unit: "เครื่อง", unitPriceSatang: 100000, discountSatang: 0, isMachine: true, serials: "SN1", sourceLineId: "pol1" }],
      })
    );
    expect(res.status).toBe(201);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    const [input, who] = vi.mocked(debits.issueDebitNote).mock.calls[0];
    expect(who).toEqual(actor);
    expect(input).toMatchObject({ invoiceId: "inv1", issueDate: "2026-11-19", reason: "เพิ่มราคาสินค้า เนื่องจากสินค้าเกินกว่าจำนวนที่ตกลงซื้อขาย" });
    // A debit note registers no machine and delivers nothing of a PO.
    expect(input.lines[0]).toMatchObject({ isMachine: false, serials: "", sourceLineId: "" });
  });

  it("passes the หมายเหตุ (trimmed) and each line's description on to the store", async () => {
    await issue(
      post("/api/accounting/debit-notes", {
        invoiceId: "inv1",
        issueDate: "2026-11-19",
        reason: "เพิ่มราคา",
        remark: "  ส่งเพิ่มอีก 1 เครื่อง  ",
        lines: [{ lineType: "goods", productId: "p1", name: "เครื่องวัดความดัน", description: "  เครื่อง Thickness\n0.001 ความละเอียด  ", qty: 1, unit: "เครื่อง", unitPriceSatang: 100000, discountSatang: 0 }],
      })
    );
    const [input] = vi.mocked(debits.issueDebitNote).mock.calls[0];
    expect(input.remark).toBe("ส่งเพิ่มอีก 1 เครื่อง");
    expect(input.lines[0].description).toBe("เครื่อง Thickness\n0.001 ความละเอียด");
  });

  it("a body with no หมายเหตุ reaches the store with an empty one", async () => {
    await issue(post("/api/accounting/debit-notes", { invoiceId: "inv1", issueDate: "2026-11-19", reason: "เพิ่มราคา", lines: [] }));
    expect(vi.mocked(debits.issueDebitNote).mock.calls[0][0].remark).toBe("");
  });
});

describe("/api/accounting/debit-notes/context", () => {
  it("answers what a debit note against the invoice needs — 404 when it is not an issued invoice", async () => {
    vi.mocked(debits.debitContext).mockResolvedValueOnce({ invoice: { id: "inv1" }, debit: {}, debitNotes: [] } as never);
    const res = await context(req("/api/accounting/debit-notes/context?invoice=inv1"));
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(debits.debitContext).toHaveBeenCalledWith("inv1");
    vi.mocked(debits.debitContext).mockResolvedValueOnce(null);
    expect((await context(req("/api/accounting/debit-notes/context?invoice=nope"))).status).toBe(404);
  });

  it("an id that is too long is cut to what an id can be", async () => {
    vi.mocked(debits.debitContext).mockResolvedValueOnce(null);
    await context(req(`/api/accounting/debit-notes/context?invoice=${"x".repeat(80)}`));
    expect(vi.mocked(debits.debitContext).mock.calls[0][0]).toHaveLength(36);
  });
});

describe("voiding a debit note", () => {
  const URL = "/api/accounting/debit-notes/dn1/void";

  it("asks the reason first — a blank one spends no password try", async () => {
    const res = await voidDebit(post(URL, { reason: "  ", password: "secret" }), ctx("dn1"));
    expect(res.status).toBe(400);
    expect(requirePassword).not.toHaveBeenCalled();
    expect(debits.voidDebitNote).not.toHaveBeenCalled();
    expect((await voidDebit(post(URL, undefined, "nope"), ctx("dn1"))).status).toBe(400);
  });

  it("then the password — a wrong one stops it", async () => {
    vi.mocked(requirePassword).mockResolvedValueOnce(NextResponse.json({ error: "รหัสผ่านไม่ถูกต้อง" }, { status: 403 }));
    expect((await voidDebit(post(URL, { reason: "ออกผิด", password: "wrong" }), ctx("dn1"))).status).toBe(403);
    expect(debits.voidDebitNote).not.toHaveBeenCalled();
  });

  it("voids it with the reason, trimmed, never cached", async () => {
    const res = await voidDebit(post(URL, { reason: " ออกผิดลูกค้า ", password: "secret" }), ctx("dn1"));
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(requirePassword).toHaveBeenCalledWith(user, "secret");
    expect(debits.voidDebitNote).toHaveBeenCalledWith("dn1", "ออกผิดลูกค้า", actor);
  });
});
