// @vitest-environment node
/**
 * The commission emails (lib/accounting/commissionEmails.ts) — to the owner's
 * fixed inbox only (the owner, 2026-11-25: "อีเมล ampumin@gmail.com เท่านั้น"),
 * the same one the password codes use, never the contact email an admin
 * session can change. This file: a PO's commission switched from one person to
 * the other.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/app/lib/db", () => ({ query: vi.fn(), withTransaction: vi.fn() }));
vi.mock("@/app/lib/mailer", () => ({ isMailConfigured: vi.fn(() => true), sendSystemHtmlEmail: vi.fn(async () => {}) }));
import { isMailConfigured, sendSystemHtmlEmail } from "@/app/lib/mailer";
import { PASSWORD_OTP_EMAIL } from "@/app/lib/passwordReset";
import {
  COMMISSION_EMAIL,
  commissionOwnerChangedEmail,
  commissionRatesChangedEmail,
  commissionRatesCodeEmail,
  notifyCommissionOwnerChanged,
} from "@/app/lib/accounting/commissionEmails";
import { DEFAULT_COMMISSION_RULES, FIRST_EFFECTIVE_MONTH, type RateRules, type RateSet } from "@/app/lib/accounting/commission";

const CHANGE = {
  customerPoNo: "PO-6611",
  buyerName: "บริษัท <เอ> จำกัด",
  issueDate: "2026-11-10",
  from: "ford" as const,
  to: "tor" as const,
  username: "admin",
  at: "2026-11-25T08:30:00.000Z",
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(isMailConfigured).mockReturnValue(true);
});

describe("where they go", () => {
  it("the owner's fixed inbox — the password codes' one", () => {
    expect(COMMISSION_EMAIL).toBe(PASSWORD_OTP_EMAIL);
    expect(COMMISSION_EMAIL).toBe("ampumin@gmail.com");
  });
});

describe("commissionOwnerChangedEmail", () => {
  const email = commissionOwnerChangedEmail(CHANGE);

  it("says which PO, from whom to whom, in the subject", () => {
    expect(email.subject).toBe("แจ้งเตือน: PO PO-6611 เปลี่ยนเป็นค่าคอมของ ลูกค้าพี่ต่อ");
  });

  it("tells the PO, the change, who and when — escaped — and warns", () => {
    expect(email.html).toMatch(/ลูกค้าฟอร์ด[\s\S]*→[\s\S]*ลูกค้าพี่ต่อ/);
    expect(email.html).toContain("PO-6611");
    expect(email.html).toContain("บริษัท &lt;เอ&gt; จำกัด");
    expect(email.html).toContain("10 Nov 2026");
    expect(email.html).toContain("admin");
    expect(email.html).toContain("25 Nov 2026");
    expect(email.html).toContain("ถ้าไม่ใช่คุณเป็นคนเปลี่ยน");
    // No money in it — the screen shows the figures.
    expect(email.html).not.toMatch(/บาท|฿/);
  });

  it("and the same in plain text", () => {
    expect(email.text).toContain("ค่าคอมของ: ลูกค้าฟอร์ด → ลูกค้าพี่ต่อ");
    expect(email.text).toContain("เลขที่ PO ลูกค้า: PO-6611");
    expect(email.text).toContain("ลูกค้า: บริษัท <เอ> จำกัด");
    expect(email.text).toContain("เปลี่ยนโดย: admin");
  });
});

// The note under the change. The ladder note is true only when ลูกค้าฟอร์ด is one side of the switch: a ลูกค้าฟอร์ด PO is on
// the month's ladder, so moving one on or off it can change the other ลูกค้าฟอร์ด POs of the month. A switch between ลูกค้าพี่ต่อ
// and ลูกค้าติดต่อมาเอง (neither is on the ladder) changes this PO's commission only — and the email says only that.
describe("commissionOwnerChangedEmail — ลูกค้าติดต่อมาเอง and the note under the change", () => {
  const LADDER_NOTE = "ค่าคอมของ PO ใบนี้ และของ PO ลูกค้าฟอร์ดใบอื่นในเดือนเดียวกัน อาจเปลี่ยนตาม ดูได้ที่หน้า ค่าคอมมิชชั่น ในระบบบัญชี";
  const SHORT_NOTE = "ค่าคอมของ PO ใบนี้อาจเปลี่ยนตาม ดูได้ที่หน้า ค่าคอมมิชชั่น ในระบบบัญชี";
  const kinds = ["ford", "tor", "direct"] as const;
  const pairs = kinds.flatMap((from) => kinds.filter((to) => to !== from).map((to) => [from, to] as const));

  it("names the new kind in the subject, and the change in both the html and the text", () => {
    const email = commissionOwnerChangedEmail({ ...CHANGE, from: "ford", to: "direct" });
    expect(email.subject).toBe("แจ้งเตือน: PO PO-6611 เปลี่ยนเป็นค่าคอมของ ลูกค้าติดต่อมาเอง");
    expect(email.html).toMatch(/ลูกค้าฟอร์ด[\s\S]*→[\s\S]*ลูกค้าติดต่อมาเอง/);
    expect(email.text).toContain("ค่าคอมของ: ลูกค้าฟอร์ด → ลูกค้าติดต่อมาเอง");
    const back = commissionOwnerChangedEmail({ ...CHANGE, from: "direct", to: "tor" });
    expect(back.subject).toBe("แจ้งเตือน: PO PO-6611 เปลี่ยนเป็นค่าคอมของ ลูกค้าพี่ต่อ");
    expect(back.text).toContain("ค่าคอมของ: ลูกค้าติดต่อมาเอง → ลูกค้าพี่ต่อ");
  });

  it("the ladder note when ลูกค้าฟอร์ด is on either side of the switch — in the html and in the text", () => {
    for (const [from, to] of pairs.filter(([f, t]) => f === "ford" || t === "ford")) {
      const email = commissionOwnerChangedEmail({ ...CHANGE, from, to });
      expect(email.html, `${from} → ${to}`).toContain(LADDER_NOTE);
      expect(email.text, `${from} → ${to}`).toContain(LADDER_NOTE);
    }
  });

  it("a shorter, true note when neither side is ลูกค้าฟอร์ด: only this PO's commission changes", () => {
    for (const [from, to] of [["tor", "direct"], ["direct", "tor"]] as const) {
      const email = commissionOwnerChangedEmail({ ...CHANGE, from, to });
      expect(email.html, `${from} → ${to}`).toContain(SHORT_NOTE);
      expect(email.text, `${from} → ${to}`).toContain(SHORT_NOTE);
      expect(email.html).not.toContain("ลูกค้าฟอร์ดใบอื่น");
      expect(email.text).not.toContain("ลูกค้าฟอร์ดใบอื่น");
    }
  });

  it("still no money in it, and still the warning", () => {
    for (const [from, to] of pairs) {
      const email = commissionOwnerChangedEmail({ ...CHANGE, from, to });
      expect(email.html).not.toMatch(/บาท|฿/);
      expect(email.html).toContain("ถ้าไม่ใช่คุณเป็นคนเปลี่ยน");
    }
  });
});

describe("the rate table's two emails", () => {
  const before: RateSet[] = [{ id: "r0", effectiveMonth: FIRST_EFFECTIVE_MONTH, rules: JSON.parse(JSON.stringify(DEFAULT_COMMISSION_RULES)) }];
  const rules: RateRules = JSON.parse(JSON.stringify(DEFAULT_COMMISSION_RULES));
  rules.ladder[1].fordBp = 3300;
  rules.ladder[1].torBp = 1700;
  const change = { kind: "save" as const, effectiveMonth: FIRST_EFFECTIVE_MONTH, rules };
  const after: RateSet[] = [
    { id: "r1", effectiveMonth: FIRST_EFFECTIVE_MONTH, rules },
    { id: "r2", effectiveMonth: "2029-04", rules: JSON.parse(JSON.stringify(DEFAULT_COMMISSION_RULES)) },
  ];

  it("the code: big, how long it lasts, exactly what it approves, and never to be passed on", () => {
    const email = commissionRatesCodeEmail({ otp: "482913", change, before, username: "admin", at: "2026-11-25T08:30:00.000Z", minutes: 15 });
    expect(email.subject).toBe("[รหัสยืนยัน] แก้ตารางอัตราค่าคอมมิชชั่น");
    expect(email.html).toContain("482913");
    expect(email.html).toContain("ใช้ได้ 15 นาที และใช้ได้ครั้งเดียว");
    expect(email.html).toContain("ตั้งแต่เริ่มต้น — แก้ชุดนี้");
    expect(email.html).toMatch(/background-color: #fef3c7[^>]*>32% → 33%/);
    expect(email.html).toContain("admin");
    expect(email.html).toMatch(/อย่าบอกรหัสนี้กับใคร/);
    expect(email.text).toContain("รหัสยืนยัน: 482913");
    expect(email.text).toContain("100,001 – 300,000 | 32% → 33% | 18% → 17% | 50%");
  });

  it("the ลูกค้าติดต่อมาเอง row is in the code email, before → after when it changed — and in every table listed after the save", () => {
    const direct: RateRules = JSON.parse(JSON.stringify(DEFAULT_COMMISSION_RULES));
    direct.directFlat = { fordBp: 3000, torBp: 2000 };
    const directChange = { kind: "save" as const, effectiveMonth: FIRST_EFFECTIVE_MONTH, rules: direct };
    const code = commissionRatesCodeEmail({ otp: "482913", change: directChange, before, username: "admin", at: "2026-11-25T08:30:00.000Z", minutes: 15 });
    expect(code.html).toContain("ดีลลูกค้าติดต่อมาเอง");
    expect(code.html).toMatch(/background-color: #fef3c7[^>]*>25% → 30%/);
    expect(code.html).toMatch(/background-color: #fef3c7[^>]*>25% → 20%/);
    expect(code.text).toContain("ดีลลูกค้าติดต่อมาเอง | 25% → 30% | 25% → 20% | 50%");
    // Nothing else of the table moved: no other rate is marked.
    expect(code.text).toContain("ดีลลูกค้าพี่ต่อ | 15% | 35% | 50%");

    const saved = commissionRatesChangedEmail({ change: directChange, before, after: [{ id: "r1", effectiveMonth: FIRST_EFFECTIVE_MONTH, rules: direct }], username: "admin", at: "2026-11-25T08:30:00.000Z" });
    expect(saved.html).toContain("25% → 30%");
    // The tables in force: the plain row, as it now stands.
    expect(saved.text).toContain("ดีลลูกค้าติดต่อมาเอง | 30% | 20% | 50%");
  });

  it("after the change: who, when, what changed — and every table now in force", () => {
    const email = commissionRatesChangedEmail({ change, before, after, username: "admin", at: "2026-11-25T08:30:00.000Z" });
    expect(email.subject).toBe("แจ้งเตือน: ตารางอัตราค่าคอมมิชชั่นถูกแก้แล้ว");
    expect(email.html).toContain("32% → 33%");
    expect(email.html).toContain("ตารางที่ใช้อยู่ตอนนี้");
    expect(email.html).toContain("ตั้งแต่เริ่มต้น");
    expect(email.html).toContain("ตั้งแต่เดือนเมษายน 2572");
    expect(email.html).toContain("เกิน 500,000");
    expect(email.html).toContain("ดีลลูกค้าพี่ต่อ");
    expect(email.html).toContain("ยอดค่าคอมที่บันทึกว่าจ่ายแล้ว ไม่เปลี่ยนตามตารางใหม่");
    expect(email.html).toContain("ถ้าไม่ใช่คุณเป็นคนเปลี่ยน");
    expect(email.text).toContain("แก้โดย: admin");
    expect(email.text).toContain("ตั้งแต่เดือนเมษายน 2572");
  });
});

describe("notifyCommissionOwnerChanged", () => {
  it("sends it to the owner's inbox and says it went", async () => {
    await expect(notifyCommissionOwnerChanged(CHANGE)).resolves.toBe(true);
    expect(sendSystemHtmlEmail).toHaveBeenCalledTimes(1);
    const [to, subject, html, text] = vi.mocked(sendSystemHtmlEmail).mock.calls[0];
    expect(to).toBe("ampumin@gmail.com");
    expect(subject).toContain("PO-6611");
    expect(html).toContain("ลูกค้าพี่ต่อ");
    expect(text).toContain("ลูกค้าพี่ต่อ");
  });

  it("says it did not go — never throws — when mail is not set up or sending fails", async () => {
    vi.mocked(isMailConfigured).mockReturnValue(false);
    await expect(notifyCommissionOwnerChanged(CHANGE)).resolves.toBe(false);
    expect(sendSystemHtmlEmail).not.toHaveBeenCalled();

    vi.mocked(isMailConfigured).mockReturnValue(true);
    vi.mocked(sendSystemHtmlEmail).mockRejectedValueOnce(new Error("SMTP down"));
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(notifyCommissionOwnerChanged(CHANGE)).resolves.toBe(false);
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });
});
