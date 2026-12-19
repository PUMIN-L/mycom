// @vitest-environment node
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import * as contact from '@/app/lib/contact';
import {
  LINE_URL,
  LINE_OA_ID,
  LINE_QR_IMAGE,
  LINE_QR_SIZE,
  CONTACT_EMAIL,
  COMPANY_LEGAL_NAME,
  COMPANY_TAX_ID,
} from '@/app/lib/contact';
import { COMPANY } from '@/app/quotation/quoteCompany';

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

describe('contact', () => {
  describe('constants', () => {
    it('LINE_URL is the add-friend link of the LINE Official Account', () => {
      expect(LINE_URL).toBe('https://lin.ee/ucMv0v9');
    });

    it("LINE_OA_ID is the LINE Official Account's own ID, the one a visitor types in LINE's friend search", () => {
      expect(LINE_OA_ID).toBe('@598bhfvv');
    });

    it('CONTACT_EMAIL is unchanged', () => {
      expect(CONTACT_EMAIL).toBe('ampumin@gmail.com');
    });
  });

  // The /contact page prints the company's name and tax id from contact.ts, the
  // quotation paper prints them from quoteCompany.ts. They are one company, so
  // one test keeps the two copies equal (contact.ts does not import quoteCompany.ts,
  // so the public site's contact details do not depend on the quotation feature).
  describe('the company identity mirrors the quotation paper', () => {
    it('COMPANY_LEGAL_NAME is the quotation seller name', () => {
      expect(COMPANY_LEGAL_NAME).toBe(COMPANY.name);
      expect(COMPANY_LEGAL_NAME).toBe('บริษัท โปรฟิน แล็บสเกล จำกัด');
    });

    it('COMPANY_TAX_ID is the quotation seller tax id: 13 digits, no dashes', () => {
      expect(COMPANY_TAX_ID).toBe(COMPANY.taxId);
      expect(COMPANY_TAX_ID).toBe('0125569024424');
      expect(COMPANY_TAX_ID).toMatch(/^\d{13}$/);
    });
  });

  describe('the LINE QR image', () => {
    it('is served from this site, at a fixed public path', () => {
      expect(LINE_QR_IMAGE).toBe('/images/line-oa-qr.png');
    });

    it('is a real PNG file in public/ whose pixel size is LINE_QR_SIZE', () => {
      // The path is the one next/image serves: public/ + LINE_QR_IMAGE.
      const file = path.resolve(__dirname, '../../public', LINE_QR_IMAGE.replace(/^\//, ''));
      expect(fs.existsSync(file), `${file} must exist`).toBe(true);

      const bytes = fs.readFileSync(file);
      expect([...bytes.subarray(0, 8)]).toEqual(PNG_SIGNATURE);

      // IHDR comes right after the signature: width and height are big-endian
      // uint32 at byte offsets 16 and 20.
      expect(bytes.readUInt32BE(16)).toBe(LINE_QR_SIZE);
      expect(bytes.readUInt32BE(20)).toBe(LINE_QR_SIZE);
      expect(LINE_QR_SIZE).toBe(540);
    });
  });

  describe('the old personal LINE ID is gone', () => {
    it('no longer exports LINE_ID, LINE_APP_URL or lineQrUrl', () => {
      const exported = Object.keys(contact);
      for (const gone of ['LINE_ID', 'LINE_APP_URL', 'lineQrUrl']) {
        expect(exported, `${gone} must not be exported any more`).not.toContain(gone);
      }
    });
  });
});
