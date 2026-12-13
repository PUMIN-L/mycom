// @vitest-environment node
/**
 * Deleting an ISSUED (or voided) accounting document needs a 6-digit code emailed to the owner's fixed inbox
 * (lib/accounting/deleteCode.ts — the owner, 2026-12-13, Q6), the commission rate table's code reused:
 *  • ONE code at a time for every document delete (one otp key), bound to the document and to the user who asked;
 *  • a draft, an unknown and a blocked document never use up a code or send an email;
 *  • a guess is taken before it is compared (five, the fifth wrong one wipes the code);
 *  • the code is spent INSIDE the delete's transaction, so two tabs with one code delete once.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const settings = new Map<string, string>();
vi.mock("@/app/lib/settingsStore", () => ({
  getSetting: vi.fn(async (k: string) => settings.get(k) ?? null),
  setSetting: vi.fn(async (k: string, v: string) => {
    settings.set(k, v);
  }),
}));
vi.mock("@/app/lib/otpAttempts", () => ({
  claimOtpIssue: vi.fn(async () => ({ allowed: true })),
  takeOtpAttempt: vi.fn(async () => ({ allowed: true, last: false })),
  resetOtpAttempts: vi.fn(async () => {}),
  clearOtpAttempts: vi.fn(async () => {}),
  OTP_TOO_MANY_ATTEMPTS: "กรอกรหัส OTP ผิดเกินจำนวนที่กำหนด กรุณาขอรหัสใหม่",
}));
import { claimOtpIssue, clearOtpAttempts, resetOtpAttempts, takeOtpAttempt } from "@/app/lib/otpAttempts";
vi.mock("@/app/lib/db", () => ({ query: vi.fn(), withTransaction: vi.fn() }));
vi.mock("@/app/lib/mailer", () => ({ isMailConfigured: vi.fn(() => true), sendSystemHtmlEmail: vi.fn(async () => {}) }));
import { isMailConfigured, sendSystemHtmlEmail } from "@/app/lib/mailer";
vi.mock("@/app/lib/accounting/documents", () => ({ getAccDocument: vi.fn(), deletionImpact: vi.fn() }));
import { deletionImpact, getAccDocument } from "@/app/lib/accounting/documents";

import {
  DELETE_CODE_TTL_MINUTES,
  checkDeleteCode,
  clearDeleteCodeAttempts,
  requestDeleteCode,
  spendDeleteCodeTx,
} from "@/app/lib/accounting/deleteCode";

const actor = { userId: "admin-001", username: "admin" };
const KEY = "acc_delete_otp";
const STATE = "acc_delete_otp_state";
const NONE = "ไม่มีคำขอลบเอกสารนี้ หรือรหัสหมดอายุแล้ว กรุณาขอรหัสใหม่";
const PAID_DN = "ลูกค้าชำระยอดของใบเพิ่มหนี้นี้แล้ว — ยกเลิกรายการรับชำระก่อนจึงจะลบใบเพิ่มหนี้ได้";

const invoice = (over: Record<string, unknown> = {}) =>
  ({
    id: "d1",
    docType: "INV",
    docNo: "INV2026110005",
    status: "issued",
    isTaxInvoice: false,
    buyerName: "บริษัท เอ จำกัด",
    buyerAddress: "99 ถนนลับ แขวงลับ กรุงเทพ",
    buyerTaxId: "0107537000114",
    customerPoNo: "PO-1",
    totalSatang: 6206000,
    ...over,
  }) as never;
const impactOf = (over: Record<string, unknown> = {}) => ({ status: "issued", blockedReason: null, ...over }) as never;

beforeEach(() => {
  vi.clearAllMocks();
  settings.clear();
  vi.mocked(isMailConfigured).mockReturnValue(true);
  vi.mocked(claimOtpIssue).mockResolvedValue({ allowed: true });
  vi.mocked(takeOtpAttempt).mockResolvedValue({ allowed: true, last: false });
  vi.mocked(getAccDocument).mockResolvedValue(invoice());
  vi.mocked(deletionImpact).mockResolvedValue(impactOf());
});

describe("requestDeleteCode — asking for the code", () => {
  it("stores the code with the document and the user it is for, starts its guesses afresh, and emails it to the owner only", async () => {
    const before = Date.now();
    await expect(requestDeleteCode("d1", actor)).resolves.toEqual({ allowed: true });
    const state = JSON.parse(settings.get(STATE)!);
    expect(state.otp).toMatch(/^\d{6}$/);
    expect(state.documentId).toBe("d1");
    expect(state.userId).toBe("admin-001");
    expect(DELETE_CODE_TTL_MINUTES).toBe(10);
    expect(state.expiresAt).toBeGreaterThanOrEqual(before + 10 * 60 * 1000);
    expect(state.expiresAt).toBeLessThanOrEqual(Date.now() + 10 * 60 * 1000);
    expect(claimOtpIssue).toHaveBeenCalledWith(KEY);
    expect(resetOtpAttempts).toHaveBeenCalledWith(KEY);
    expect(sendSystemHtmlEmail).toHaveBeenCalledTimes(1);
    expect(vi.mocked(sendSystemHtmlEmail).mock.calls[0][0]).toBe("ampumin@gmail.com");
  });

  it("the email: subject with the number; the code, the document, the customer, the total, the status, who and when", async () => {
    await requestDeleteCode("d1", actor);
    const [, subject, html, text] = vi.mocked(sendSystemHtmlEmail).mock.calls[0];
    const otp = JSON.parse(settings.get(STATE)!).otp as string;
    expect(subject).toBe("[รหัสยืนยัน] ลบเอกสาร INV2026110005");
    for (const body of [html, text]) {
      expect(body).toContain(otp);
      expect(body).toContain("ยืนยันการลบเอกสารบัญชี");
      expect(body).toContain("ใบแจ้งหนี้ INV2026110005");
      expect(body).toContain("บริษัท เอ จำกัด");
      expect(body).toContain("62,060.00");
      expect(body).toContain("ออกแล้ว");
      expect(body).toContain("admin");
      expect(body).toContain("(เวลาไทย)");
      expect(body).toContain("ใช้ได้ 10 นาที และใช้ได้ครั้งเดียว · อย่าบอกรหัสนี้กับใคร");
      expect(body).toContain("รหัสนี้ใช้ลบได้เฉพาะเอกสารใบนี้เท่านั้น");
      expect(body).toContain("ถ้าไม่ใช่คุณเป็นคนขอ อย่ากรอกรหัสนี้ที่ไหน");
    }
  });

  it("the email carries no other personal data — not the customer's address or tax id", async () => {
    await requestDeleteCode("d1", actor);
    const [, , html, text] = vi.mocked(sendSystemHtmlEmail).mock.calls[0];
    for (const body of [html, text]) {
      expect(body).not.toContain("99 ถนนลับ");
      expect(body).not.toContain("0107537000114");
    }
  });

  it("names the type with the words the app already uses, and a voided document says ยกเลิกแล้ว", async () => {
    vi.mocked(getAccDocument).mockResolvedValue(invoice({ docType: "CN", docNo: "CN2026110001", status: "void" }));
    vi.mocked(deletionImpact).mockResolvedValue(impactOf({ status: "void" }));
    await requestDeleteCode("d1", actor);
    const [, subject, html] = vi.mocked(sendSystemHtmlEmail).mock.calls[0];
    expect(subject).toBe("[รหัสยืนยัน] ลบเอกสาร CN2026110001");
    expect(html).toContain("ใบลดหนี้ CN2026110001");
    expect(html).toContain("ยกเลิกแล้ว");
  });

  it("a customer PO has no number of ours — it is named by the customer's", async () => {
    vi.mocked(getAccDocument).mockResolvedValue(invoice({ docType: "SO", docNo: null, customerPoNo: "PO-6611" }));
    await requestDeleteCode("d1", actor);
    const [, subject, html] = vi.mocked(sendSystemHtmlEmail).mock.calls[0];
    expect(subject).toBe("[รหัสยืนยัน] ลบเอกสาร PO ลูกค้า PO-6611");
    expect(html).toContain("PO ลูกค้า PO-6611");
  });

  it("a customer's name is escaped in the email", async () => {
    vi.mocked(getAccDocument).mockResolvedValue(invoice({ buyerName: "<b>บริษัท</b> & ลูกชาย" }));
    await requestDeleteCode("d1", actor);
    const [, , html] = vi.mocked(sendSystemHtmlEmail).mock.calls[0];
    expect(html).not.toContain("<b>บริษัท</b>");
    expect(html).toContain("&lt;b&gt;บริษัท&lt;/b&gt; &amp; ลูกชาย");
  });

  it("a draft is deleted at once — no code, nothing used up, nothing sent", async () => {
    vi.mocked(deletionImpact).mockResolvedValue(impactOf({ status: "draft" }));
    vi.mocked(getAccDocument).mockResolvedValue(invoice({ status: "draft", docNo: null }));
    await expect(requestDeleteCode("d1", actor)).rejects.toMatchObject({ status: 400, message: "ใบร่างลบได้ทันที ไม่ต้องใช้รหัสยืนยัน" });
    expect(claimOtpIssue).not.toHaveBeenCalled();
    expect(sendSystemHtmlEmail).not.toHaveBeenCalled();
    expect(settings.has(STATE)).toBe(false);
  });

  it("a document that cannot be deleted says why (409) — nothing used up, nothing sent", async () => {
    vi.mocked(deletionImpact).mockResolvedValue(impactOf({ blockedReason: PAID_DN }));
    await expect(requestDeleteCode("d1", actor)).rejects.toMatchObject({ status: 409, message: PAID_DN });
    expect(claimOtpIssue).not.toHaveBeenCalled();
    expect(sendSystemHtmlEmail).not.toHaveBeenCalled();
    expect(settings.has(STATE)).toBe(false);
  });

  it("a document that is not there: 404 — nothing used up, nothing sent", async () => {
    vi.mocked(deletionImpact).mockResolvedValue(null);
    await expect(requestDeleteCode("x", actor)).rejects.toMatchObject({ status: 404, message: "ไม่พบเอกสารนี้" });
    vi.mocked(deletionImpact).mockResolvedValue(impactOf());
    vi.mocked(getAccDocument).mockResolvedValue(null);
    await expect(requestDeleteCode("x", actor)).rejects.toMatchObject({ status: 404, message: "ไม่พบเอกสารนี้" });
    expect(claimOtpIssue).not.toHaveBeenCalled();
    expect(sendSystemHtmlEmail).not.toHaveBeenCalled();
  });

  it("cannot send without mail set up — says so, before a code is used up", async () => {
    vi.mocked(isMailConfigured).mockReturnValue(false);
    await expect(requestDeleteCode("d1", actor)).rejects.toMatchObject({ status: 503, message: "ระบบอีเมลยังไม่ได้ตั้งค่า จึงส่งรหัสยืนยันไม่ได้" });
    expect(claimOtpIssue).not.toHaveBeenCalled();
    expect(settings.has(STATE)).toBe(false);
  });

  it("asked too often: says how long to wait, stores and sends nothing", async () => {
    vi.mocked(claimOtpIssue).mockResolvedValue({ allowed: false, retryAfterSeconds: 42 });
    await expect(requestDeleteCode("d1", actor)).resolves.toEqual({ allowed: false, retryAfterSeconds: 42 });
    expect(settings.has(STATE)).toBe(false);
    expect(sendSystemHtmlEmail).not.toHaveBeenCalled();
  });

  it("a code whose email failed is withdrawn (502)", async () => {
    vi.mocked(sendSystemHtmlEmail).mockRejectedValueOnce(new Error("SMTP down"));
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(requestDeleteCode("d1", actor)).rejects.toMatchObject({ status: 502, message: "ส่งอีเมลรหัสยืนยันไม่สำเร็จ กรุณาลองใหม่" });
    expect(settings.get(STATE)).toBe("");
    err.mockRestore();
  });

  it("there is one live code at a time: asking for another document replaces the first", async () => {
    await requestDeleteCode("d1", actor);
    const first = JSON.parse(settings.get(STATE)!);
    await requestDeleteCode("d2", actor);
    const second = JSON.parse(settings.get(STATE)!);
    expect(first.documentId).toBe("d1");
    expect(second.documentId).toBe("d2");
    expect(claimOtpIssue).toHaveBeenNthCalledWith(1, KEY);
    expect(claimOtpIssue).toHaveBeenNthCalledWith(2, KEY);
  });
});

describe("checkDeleteCode — typing the code", () => {
  const asked = (over: Record<string, unknown> = {}) =>
    settings.set(STATE, JSON.stringify({ otp: "123456", expiresAt: Date.now() + 60_000, documentId: "d1", userId: "admin-001", ...over }));

  it("the right code: hands back the stored state it was read from, so the delete can spend exactly that code", async () => {
    asked();
    const raw = settings.get(STATE)!;
    await expect(checkDeleteCode("123456", "d1", actor)).resolves.toBe(raw);
    expect(takeOtpAttempt).toHaveBeenCalledWith(KEY);
    // Checking does not spend it — the delete's transaction does.
    expect(settings.get(STATE)).toBe(raw);
  });

  it("spaces round the code are ignored", async () => {
    asked();
    await expect(checkDeleteCode(" 123456 ", "d1", actor)).resolves.toBe(settings.get(STATE));
  });

  it("a wrong code: refused, the guess counted, the code kept", async () => {
    asked();
    await expect(checkDeleteCode("654321", "d1", actor)).rejects.toMatchObject({ status: 400, message: "รหัสยืนยันไม่ถูกต้อง" });
    expect(takeOtpAttempt).toHaveBeenCalledWith(KEY);
    expect(settings.get(STATE)).not.toBe("");
  });

  it("the fifth wrong code wipes it — and the right one on the fifth guess still works", async () => {
    asked();
    vi.mocked(takeOtpAttempt).mockResolvedValue({ allowed: true, last: true });
    await expect(checkDeleteCode("654321", "d1", actor)).rejects.toMatchObject({ status: 400, message: "กรอกรหัส OTP ผิดเกินจำนวนที่กำหนด กรุณาขอรหัสใหม่" });
    expect(settings.get(STATE)).toBe("");
    asked();
    await expect(checkDeleteCode("123456", "d1", actor)).resolves.toBe(settings.get(STATE));
    expect(settings.get(STATE)).not.toBe("");
  });

  it("the guess is taken BEFORE comparing: with the guesses used up even the right code is refused, and the code wiped", async () => {
    asked();
    vi.mocked(takeOtpAttempt).mockResolvedValue({ allowed: false, last: false });
    await expect(checkDeleteCode("123456", "d1", actor)).rejects.toMatchObject({ status: 400, message: "กรอกรหัส OTP ผิดเกินจำนวนที่กำหนด กรุณาขอรหัสใหม่" });
    expect(settings.get(STATE)).toBe("");
  });

  it("not six digits: asks for them, spends no guess", async () => {
    asked();
    for (const typed of ["", "12345", "abcdef", "1234567", "12 3456", null, undefined, 123456, { code: "123456" }]) {
      await expect(checkDeleteCode(typed, "d1", actor)).rejects.toMatchObject({ status: 400, message: "กรุณากรอกรหัส 6 หลักจากอีเมล" });
    }
    expect(takeOtpAttempt).not.toHaveBeenCalled();
  });

  it("no code asked for, an unreadable one, an expired one, another document's or another user's: one answer, no guess spent", async () => {
    await expect(checkDeleteCode("123456", "d1", actor)).rejects.toMatchObject({ status: 400, message: NONE });
    settings.set(STATE, "");
    await expect(checkDeleteCode("123456", "d1", actor)).rejects.toMatchObject({ status: 400, message: NONE });
    settings.set(STATE, "{not json");
    await expect(checkDeleteCode("123456", "d1", actor)).rejects.toMatchObject({ status: 400, message: NONE });
    asked({ expiresAt: Date.now() - 1 });
    await expect(checkDeleteCode("123456", "d1", actor)).rejects.toMatchObject({ status: 400, message: NONE });
    asked({ documentId: "d2" });
    await expect(checkDeleteCode("123456", "d1", actor)).rejects.toMatchObject({ status: 400, message: NONE });
    asked({ userId: "someone-else" });
    await expect(checkDeleteCode("123456", "d1", actor)).rejects.toMatchObject({ status: 400, message: NONE });
    asked({ otp: 123456 });
    await expect(checkDeleteCode("123456", "d1", actor)).rejects.toMatchObject({ status: 400, message: NONE });
    expect(takeOtpAttempt).not.toHaveBeenCalled();
  });
});

describe("spendDeleteCodeTx — inside the delete's transaction", () => {
  const conn = { query: vi.fn() };
  beforeEach(() => conn.query.mockReset());

  it("blanks the stored code only if it is still the one that was read", async () => {
    conn.query.mockResolvedValue([{ affectedRows: 1 }, []]);
    await expect(spendDeleteCodeTx(conn as never, "RAW-STATE")).resolves.toBeUndefined();
    expect(conn.query).toHaveBeenCalledWith("UPDATE settings SET value = '' WHERE name = ? AND value = ?", [STATE, "RAW-STATE"]);
  });

  it("a code already spent (two tabs, one code): 409, so the second delete rolls back", async () => {
    conn.query.mockResolvedValue([{ affectedRows: 0 }, []]);
    await expect(spendDeleteCodeTx(conn as never, "RAW-STATE")).rejects.toMatchObject({ status: 409, message: "รหัสนี้ถูกใช้ไปแล้ว กรุณาขอรหัสใหม่" });
  });
});

describe("clearDeleteCodeAttempts — after a delete went through", () => {
  it("resets the count of guesses", async () => {
    await clearDeleteCodeAttempts();
    expect(clearOtpAttempts).toHaveBeenCalledWith(KEY);
  });

  it("never turns a delete that happened into an error", async () => {
    vi.mocked(clearOtpAttempts).mockRejectedValueOnce(new Error("db down"));
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(clearDeleteCodeAttempts()).resolves.toBeUndefined();
    err.mockRestore();
  });
});
