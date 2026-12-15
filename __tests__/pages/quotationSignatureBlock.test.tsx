/**
 * The signature block of the printed quotation (the quotation paper).
 *
 * The old hand-built sheet gave only the customer's side a hand-filled date
 * line. The quotation paper shares the signature block of every FlowAccount-style
 * paper (SheetPaper); since step 5.2 the quotation's has THREE blocks in one row —
 * the customer's "ในนาม … ผู้สั่งซื้อสินค้า" on the left, our salesperson's
 * ผู้เสนอราคา in the middle and ours, "ในนาม บริษัท … ผู้อนุมัติ", on the right. The
 * customer's block has a line to sign AND a line for the date; the other two are one
 * line each, with no date at all (the owner, 2026-12-13). These tests pin what the
 * page shows there: who signs for whom, and that the customer still has the date
 * line that nothing else on the page records.
 */
import { render, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import QuotationPage from '@/app/quotation/page';

vi.mock('@/app/context/AuthContext', () => ({
  useAuth: () => ({ isLoggedIn: true, isLoading: false }),
}));

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ ok: true, status: 200, json: async () => [] }))
  );
});

/** The signature block of the paper's ORIGINAL (the hidden measuring copy would repeat it). */
function signatures(): HTMLElement {
  const container = document.querySelector<HTMLElement>(
    '#quote-paper [data-testid="quotation-copy-original"] [data-testid="quotation-signatures"]'
  );
  if (!container) throw new Error('no quotation signature block rendered');
  return container;
}

/** The role line of each block: the sign box's last line (the name row and the วันที่ lines are not roles). */
function roles(): (string | null)[] {
  return Array.from(signatures().querySelectorAll('.bn-sig-3 > .bn-sig-pair > .bn-sig-box:first-child > p:last-child')).map(
    (el) => el.textContent?.trim() ?? null
  );
}

/** The party block (left, middle or right) whose role line is `role`. */
function signatureBlockFor(role: string): HTMLElement {
  const roleEl = Array.from(signatures().querySelectorAll('.bn-sig-box > p')).find(
    (el) => el.textContent?.trim() === role
  );
  const block = roleEl?.closest('.bn-sig-box')?.parentElement?.parentElement;
  if (!block) throw new Error(`no signature block with the role "${role}"`);
  return block as HTMLElement;
}

describe('quotation printout — signature block', () => {
  it('has the buyer on the left, our salesperson in the middle and us on the right, each with a role line', async () => {
    render(<QuotationPage />);
    await waitFor(() => expect(document.querySelector('#quote-paper [data-testid="quotation-signatures"]')).not.toBeNull());
    expect(roles()).toEqual(['ผู้สั่งซื้อสินค้า', 'ผู้เสนอราคา', 'ผู้อนุมัติ']);
    expect(signatureBlockFor('ผู้อนุมัติ').textContent).toContain('ในนาม บริษัท โปรฟิน แล็บสเกล จำกัด');
    // One row of three blocks: nothing is flushed right any more.
    expect(signatures().classList.contains('bn-sign-3')).toBe(true);
    expect(signatures().querySelector('.bn-sig-right')).toBeNull();
  });

  it('still gives the customer a date line to fill in', async () => {
    render(<QuotationPage />);
    await waitFor(() => expect(document.querySelector('#quote-paper [data-testid="quotation-signatures"]')).not.toBeNull());
    expect(signatureBlockFor('ผู้สั่งซื้อสินค้า').textContent).toContain('วันที่');
    expect(signatureBlockFor('ผู้สั่งซื้อสินค้า').querySelectorAll('.bn-sig-box')).toHaveLength(2);
  });

  it('gives our salesperson and the approver ONE line each — no date box, no วันที่, no date', async () => {
    render(<QuotationPage />);
    await waitFor(() => expect(document.querySelector('#quote-paper [data-testid="quotation-signatures"]')).not.toBeNull());
    for (const role of ['ผู้เสนอราคา', 'ผู้อนุมัติ']) {
      const block = signatureBlockFor(role);
      expect(block.querySelectorAll('.bn-sig-box'), role).toHaveLength(1);
      expect(block.querySelectorAll('.bn-sig-line'), role).toHaveLength(1);
      expect(block.textContent, role).not.toContain('วันที่');
      expect(block.textContent, role).not.toMatch(/\d{2}\/\d{2}\/\d{4}/);
    }
    // One วันที่ on the whole row: the customer's.
    expect(signatures().textContent!.split('วันที่')).toHaveLength(2);
  });

  it('gives the customer an empty row of dots to write a name in, with no picture and no date over the line', async () => {
    render(<QuotationPage />);
    await waitFor(() => expect(document.querySelector('#quote-paper [data-testid="quotation-signatures"]')).not.toBeNull());
    const customer = signatureBlockFor('ผู้สั่งซื้อสินค้า');
    expect(customer.querySelector('.bn-sig-name')?.textContent).toMatch(/^\.{20,}$/);
    expect(customer.querySelector('img')).toBeNull();
    expect(customer.querySelector('.bn-sig-date')).toBeNull();
  });

  it('puts no old "ผู้เสนอราคา / ผู้สั่งซื้อ (ลูกค้า)" three-column block on the page any more', async () => {
    render(<QuotationPage />);
    await waitFor(() => expect(document.querySelector('#quote-paper [data-testid="quotation-signatures"]')).not.toBeNull());
    expect(document.querySelector('#quote-signatures')).toBeNull();
    expect(signatures().textContent).not.toContain('______ / ______ / ______');
  });
});
