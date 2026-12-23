// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Mock the external `nodemailer` package (NOT the module under test).
// `vi.hoisted` lets the shared mocks be referenced from the hoisted factory so
// we can assert on the SAME sendMail/createTransport instances the SUT uses.
const { sendMailMock, createTransportMock } = vi.hoisted(() => {
  const sendMailMock = vi.fn();
  const createTransportMock = vi.fn(() => ({ sendMail: sendMailMock }));
  return { sendMailMock, createTransportMock };
});

vi.mock('nodemailer', () => ({
  default: { createTransport: createTransportMock },
}));

// mailer reads process.env at CALL time (isMailConfigured / createTransport both
// read inside the function body — verified in source), so a static import is
// safe; no vi.resetModules()/dynamic-import dance is needed.
import {
  isMailConfigured,
  sendContactEmail,
  sendContactRecipientChangedEmail,
  sendOtpEmail,
  sendCompanyProfileOtpEmail,
  sendOrphanDeleteOtpEmail,
  sendEquipmentDeleteOtpEmail,
  sendNewDeviceLoginEmail,
  sendSystemHtmlEmail,
  type ContactMessage,
} from '@/app/lib/mailer';

const ORIGINAL_ENV = { ...process.env };

beforeEach(() => {
  vi.clearAllMocks();
  sendMailMock.mockResolvedValue({ messageId: 'test-id' });
});

afterEach(() => {
  // Restore env after every test so per-test SMTP_* mutations don't leak.
  process.env = { ...ORIGINAL_ENV };
});

describe('mailer', () => {
  describe('isMailConfigured', () => {
    it('returns true when both SMTP_USER and SMTP_PASS are present', () => {
      process.env.SMTP_USER = 'me@example.com';
      process.env.SMTP_PASS = 'app-password';
      expect(isMailConfigured()).toBe(true);
    });

    it('returns false when SMTP_USER is missing', () => {
      delete process.env.SMTP_USER;
      process.env.SMTP_PASS = 'app-password';
      expect(isMailConfigured()).toBe(false);
    });

    it('returns false when SMTP_PASS is missing', () => {
      process.env.SMTP_USER = 'me@example.com';
      delete process.env.SMTP_PASS;
      expect(isMailConfigured()).toBe(false);
    });

    it('returns false when both are missing', () => {
      delete process.env.SMTP_USER;
      delete process.env.SMTP_PASS;
      expect(isMailConfigured()).toBe(false);
    });
  });

  describe('sendContactEmail', () => {
    const msg: ContactMessage = {
      name: 'สมชาย',
      phone: '0812345678',
      email: 'visitor@example.com',
      subject: 'สอบถามสินค้า',
      message: 'รายละเอียดข้อความจากผู้ใช้',
    };

    it('sends with a STRUCTURED from/replyTo (header-injection safe) and the message fields', async () => {
      process.env.SMTP_USER = 'system@example.com';

      await sendContactEmail('admin@site.com', msg);

      expect(createTransportMock).toHaveBeenCalledTimes(1);
      expect(sendMailMock).toHaveBeenCalledTimes(1);

      const mail = sendMailMock.mock.calls[0][0];

      // `from` must be a structured object, never a hand-built string — this is
      // the guard against a visitor-controlled display name injecting headers.
      expect(mail.from).toEqual({ name: 'สมชาย (เว็บไซต์)', address: 'system@example.com' });
      expect(typeof mail.from).toBe('object');

      // `replyTo` carries the visitor's address as a structured object too.
      expect(mail.replyTo).toEqual({ name: 'สมชาย', address: 'visitor@example.com' });

      expect(mail.to).toBe('admin@site.com');
      expect(mail.subject).toBe('[ติดต่อจากเว็บไซต์] สอบถามสินค้า');

      // Body contains every message field.
      expect(mail.text).toContain('สมชาย');
      expect(mail.text).toContain('visitor@example.com');
      expect(mail.text).toContain('สอบถามสินค้า');
      expect(mail.text).toContain('รายละเอียดข้อความจากผู้ใช้');
    });

    it('falls back to an empty from.address when SMTP_USER is unset', async () => {
      delete process.env.SMTP_USER;
      await sendContactEmail('admin@site.com', msg);
      expect(sendMailMock.mock.calls[0][0].from.address).toBe('');
    });

    it('propagates SMTP failures (throws)', async () => {
      process.env.SMTP_USER = 'system@example.com';
      sendMailMock.mockRejectedValueOnce(new Error('SMTP down'));
      await expect(sendContactEmail('admin@site.com', msg)).rejects.toThrow('SMTP down');
    });
  });

  describe('sendContactRecipientChangedEmail', () => {
    it('notifies BOTH the old and new recipients with a structured to[]', async () => {
      process.env.SMTP_USER = 'system@example.com';

      await sendContactRecipientChangedEmail(
        ['old@site.com', 'new@site.com'],
        'old@site.com',
        'new@site.com'
      );

      expect(sendMailMock).toHaveBeenCalledTimes(1);
      const mail = sendMailMock.mock.calls[0][0];

      expect(mail.from).toEqual({ name: 'ระบบเว็บไซต์ (Profin Lab Scale)', address: 'system@example.com' });
      expect(mail.to).toEqual([
        { name: '', address: 'old@site.com' },
        { name: '', address: 'new@site.com' },
      ]);
      expect(mail.subject).toContain('เปลี่ยนอีเมล');
      // Both addresses appear in the audit-trail body.
      expect(mail.text).toContain('old@site.com');
      expect(mail.text).toContain('new@site.com');
    });

    it('falls back to an empty from.address when SMTP_USER is unset', async () => {
      delete process.env.SMTP_USER;
      await sendContactRecipientChangedEmail(['old@site.com', 'new@site.com'], 'old@site.com', 'new@site.com');
      expect(sendMailMock.mock.calls[0][0].from.address).toBe('');
    });

    it('propagates SMTP failures (throws)', async () => {
      process.env.SMTP_USER = 'system@example.com';
      sendMailMock.mockRejectedValueOnce(new Error('SMTP down'));
      await expect(
        sendContactRecipientChangedEmail(['old@site.com', 'new@site.com'], 'old@site.com', 'new@site.com')
      ).rejects.toThrow('SMTP down');
    });
  });

  describe('sendOtpEmail', () => {
    it('sends a single-recipient OTP email with the new email in the body', async () => {
      process.env.SMTP_USER = 'system@example.com';
      await sendOtpEmail('current@site.com', '123456', 'new@site.com');

      expect(sendMailMock).toHaveBeenCalledTimes(1);
      const mail = sendMailMock.mock.calls[0][0];
      expect(mail.from).toEqual({ name: 'ระบบเว็บไซต์ (Profin Lab Scale)', address: 'system@example.com' });
      expect(mail.to).toEqual({ name: '', address: 'current@site.com' });
      expect(mail.subject).toContain('OTP');
      expect(mail.text).toContain('123456');
      expect(mail.text).toContain('new@site.com');
    });

    it('propagates SMTP failures (throws)', async () => {
      sendMailMock.mockRejectedValueOnce(new Error('SMTP down'));
      await expect(sendOtpEmail('a@site.com', '123456', 'b@site.com')).rejects.toThrow('SMTP down');
    });
  });

  describe('sendCompanyProfileOtpEmail', () => {
    it('sends a single-recipient OTP email with the changes summary in the body', async () => {
      process.env.SMTP_USER = 'system@example.com';
      await sendCompanyProfileOtpEmail('admin@site.com', '654321', 'เบอร์โทรศัพท์: "02-000-1111" -> "02-999-8888"');

      const mail = sendMailMock.mock.calls[0][0];
      expect(mail.from).toEqual({ name: 'ระบบเว็บไซต์ (Profin Lab Scale)', address: 'system@example.com' });
      expect(mail.to).toEqual({ name: '', address: 'admin@site.com' });
      expect(mail.subject).toContain('ข้อมูลบริษัท');
      expect(mail.text).toContain('654321');
      expect(mail.text).toContain('02-999-8888');
    });

    it('propagates SMTP failures (throws)', async () => {
      sendMailMock.mockRejectedValueOnce(new Error('SMTP down'));
      await expect(sendCompanyProfileOtpEmail('a@site.com', '654321', 'summary')).rejects.toThrow('SMTP down');
    });
  });

  describe('sendOrphanDeleteOtpEmail', () => {
    it('sends a single-recipient OTP email with the image count in the body', async () => {
      process.env.SMTP_USER = 'system@example.com';
      await sendOrphanDeleteOtpEmail('admin@site.com', '11111', 7);

      const mail = sendMailMock.mock.calls[0][0];
      expect(mail.from).toEqual({ name: 'ระบบเว็บไซต์ (Profin Lab Scale)', address: 'system@example.com' });
      expect(mail.to).toEqual({ name: '', address: 'admin@site.com' });
      expect(mail.subject).toContain('Cloudinary');
      expect(mail.text).toContain('11111');
      expect(mail.text).toContain('7 รูป');
    });

    it('propagates SMTP failures (throws)', async () => {
      sendMailMock.mockRejectedValueOnce(new Error('SMTP down'));
      await expect(sendOrphanDeleteOtpEmail('a@site.com', '11111', 3)).rejects.toThrow('SMTP down');
    });
  });

  describe('sendEquipmentDeleteOtpEmail', () => {
    it('sends a single-recipient OTP email naming the equipment and completed-schedule count', async () => {
      process.env.SMTP_USER = 'system@example.com';
      await sendEquipmentDeleteOtpEmail('admin@site.com', '333333', {
        productName: 'เครื่องชั่ง A',
        serialNumber: 'SN-001',
        completedScheduleCount: 2,
      });

      const mail = sendMailMock.mock.calls[0][0];
      expect(mail.from).toEqual({ name: 'ระบบเว็บไซต์ (Profin Lab Scale)', address: 'system@example.com' });
      expect(mail.to).toEqual({ name: '', address: 'admin@site.com' });
      expect(mail.text).toContain('333333');
      expect(mail.text).toContain('เครื่องชั่ง A');
      expect(mail.text).toContain('SN-001');
      expect(mail.text).toContain('2 รายการ');
    });

    it('omits the serial number clause when not given', async () => {
      process.env.SMTP_USER = 'system@example.com';
      await sendEquipmentDeleteOtpEmail('admin@site.com', '333333', {
        productName: 'เครื่องชั่ง A',
        completedScheduleCount: 1,
      });
      const mail = sendMailMock.mock.calls[0][0];
      expect(mail.text).not.toContain('S/N');
    });

    it('propagates SMTP failures (throws)', async () => {
      sendMailMock.mockRejectedValueOnce(new Error('SMTP down'));
      await expect(
        sendEquipmentDeleteOtpEmail('a@site.com', '333333', { productName: 'X', completedScheduleCount: 1 })
      ).rejects.toThrow('SMTP down');
    });
  });

  describe('sendNewDeviceLoginEmail', () => {
    const info = {
      username: 'admin',
      awaitingCode: false,
      at: '2026-11-04T07:00:00.000Z',
      device: 'Chrome บน Windows',
      ip: '203.0.113.9',
      location: 'Bangkok, TH',
    };

    it('tells the owner who logged in, when (Thai time), from what and where, and what to do if it was not him', async () => {
      process.env.SMTP_USER = 'system@example.com';
      await sendNewDeviceLoginEmail('owner@site.com', info);
      const mail = sendMailMock.mock.calls[0][0];
      expect(mail.from).toEqual({ name: 'ระบบเว็บไซต์ (Profin Lab Scale)', address: 'system@example.com' });
      expect(mail.to).toEqual({ name: '', address: 'owner@site.com' });
      expect(mail.subject).toBe('แจ้งเตือน: มีการเข้าสู่ระบบจากอุปกรณ์ใหม่');
      expect(mail.text).toContain('บัญชีผู้ดูแลระบบ "admin" เข้าสู่ระบบจากอุปกรณ์ที่ระบบไม่รู้จัก');
      expect(mail.text).toContain('เวลา: 04 พ.ย. 2026 14:00 (เวลาไทย)');
      expect(mail.text).toContain('อุปกรณ์: Chrome บน Windows');
      expect(mail.text).toContain('IP: 203.0.113.9');
      expect(mail.text).toContain('ตำแหน่งโดยประมาณ: Bangkok, TH');
      expect(mail.text).toContain('เปลี่ยนรหัสผ่านทันที');
      expect(mail.text).toContain('เปิดการยืนยันตัวตน 2 ขั้น');
      // The owner's own ordinary reasons for a "new" browser, so one is not alarming.
      expect(mail.text).toContain('ใช้หน้าต่างไม่ระบุตัวตน (incognito)');
      expect(mail.text).toContain('หรือเพิ่งเปลี่ยนรหัสผ่าน / กดออกจากระบบอุปกรณ์อื่นทั้งหมด ไม่ต้องทำอะไร');
    });

    it('on a two-factor account: the password was right, the code is still ahead', async () => {
      await sendNewDeviceLoginEmail('owner@site.com', { ...info, awaitingCode: true, ip: null, location: null });
      const mail = sendMailMock.mock.calls[0][0];
      expect(mail.subject).toBe('แจ้งเตือน: มีคนใส่รหัสผ่านถูกต้องจากอุปกรณ์ใหม่');
      expect(mail.text).toContain('ใส่รหัสผ่านของบัญชีผู้ดูแลระบบ "admin" ถูกต้อง');
      expect(mail.text).toContain('ยังเข้าระบบไม่ได้ จนกว่าจะใส่รหัสจากแอปหรือรหัสสำรองถูก');
      expect(mail.text).toContain('IP: ไม่ทราบ');
      expect(mail.text).toContain('ตำแหน่งโดยประมาณ: ไม่ทราบ');
      expect(mail.text).toContain('อย่าบอกรหัสจากแอปกับใคร');
      expect(mail.text).not.toContain('เปิดการยืนยันตัวตน 2 ขั้น ถ้ายังไม่ได้เปิด');
    });

    it('no longer points at the login-history box (it is gone from /settings), and ends on its last instruction, not a blank line', async () => {
      await sendNewDeviceLoginEmail('owner@site.com', info);
      await sendNewDeviceLoginEmail('owner@site.com', { ...info, awaitingCode: true });
      const [plain, twoFactor] = sendMailMock.mock.calls.map(([mail]) => mail.text as string);
      for (const text of [plain, twoFactor]) {
        expect(text).not.toContain('ดูประวัติการเข้าสู่ระบบ');
        expect(text).not.toContain('ประวัติการเข้าสู่ระบบ');
        expect(text).toBe(text.trimEnd());
      }
      // Everything else stays: the last words are still what to do if it was not him.
      expect(plain.endsWith('2. เปิดการยืนยันตัวตน 2 ขั้น ถ้ายังไม่ได้เปิด')).toBe(true);
      expect(twoFactor.endsWith('และอย่าบอกรหัสจากแอปกับใคร')).toBe(true);
    });

    it('propagates SMTP failures (throws)', async () => {
      sendMailMock.mockRejectedValueOnce(new Error('SMTP down'));
      await expect(sendNewDeviceLoginEmail('owner@site.com', info)).rejects.toThrow('SMTP down');
    });
  });

  describe('sendSystemHtmlEmail', () => {
    it('sends the HTML and the text from the system sender to one plain address, with NO attachments key unless given', async () => {
      process.env.SMTP_USER = 'system@example.com';
      await sendSystemHtmlEmail('owner@site.com', 'หัวข้อ', '<p>เนื้อหา</p>', 'เนื้อหา');
      const mail = sendMailMock.mock.calls[0][0];
      expect(mail.from).toEqual({ name: 'ระบบเว็บไซต์ (Profin Lab Scale)', address: 'system@example.com' });
      expect(mail.to).toEqual({ name: '', address: 'owner@site.com' });
      expect(mail.subject).toBe('หัวข้อ');
      expect(mail.html).toBe('<p>เนื้อหา</p>');
      expect(mail.text).toBe('เนื้อหา');
      expect('attachments' in mail).toBe(false);
    });

    it('hands a file to nodemailer as an attachment when one is given (the 30-day notice\'s Excel list)', async () => {
      const content = Buffer.from('xlsx-bytes');
      const type = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
      await sendSystemHtmlEmail('owner@site.com', 's', '<p>h</p>', 't', [{ filename: 'เอกสาร.xlsx', content, contentType: type }]);
      const mail = sendMailMock.mock.calls[0][0];
      expect(mail.attachments).toEqual([{ filename: 'เอกสาร.xlsx', content, contentType: type }]);
      expect(mail.html).toBe('<p>h</p>');
    });

    it('propagates SMTP failures (throws), so a caller can undo what it wrote', async () => {
      sendMailMock.mockRejectedValueOnce(new Error('SMTP down'));
      await expect(sendSystemHtmlEmail('owner@site.com', 's', '<p>h</p>', 't', [{ filename: 'a.xlsx', content: Buffer.from('x') }])).rejects.toThrow('SMTP down');
    });
  });
});
