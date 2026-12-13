/**
 * The signature block of the printed quotation (the orange paper).
 *
 * The old hand-built sheet gave only the customer's side a hand-filled date
 * line. The orange paper shares the signature block of every FlowAccount-style
 * paper (SheetPaper), which has two parties — the buyer's "ในนาม …
 * ผู้สั่งซื้อสินค้า" on the left and ours, "ในนาม บริษัท … ผู้อนุมัติ", on the
 * right — and gives each a line to sign and a line for the date. These tests
 * pin what the page shows there: who signs for whom, and that the customer
 * still has the date line that nothing else on the page records.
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

/** The party block (the left-hand or right-hand one) whose role line is `role`. */
function signatureBlockFor(role: string): HTMLElement {
  const roleEl = Array.from(signatures().querySelectorAll('.bn-sig-box > p')).find(
    (el) => el.textContent?.trim() === role
  );
  const block = roleEl?.closest('.bn-sig-box')?.parentElement?.parentElement;
  if (!block) throw new Error(`no signature block with the role "${role}"`);
  return block as HTMLElement;
}

describe('quotation printout — signature block', () => {
  it('has the buyer on the left and us on the right, each with a role line', async () => {
    render(<QuotationPage />);
    await waitFor(() => expect(document.querySelector('#quote-paper [data-testid="quotation-signatures"]')).not.toBeNull());
    const roles = Array.from(signatures().querySelectorAll('.bn-sig-box > p'))
      .map((el) => el.textContent?.trim())
      .filter((t) => t !== 'วันที่');
    expect(roles).toEqual(['ผู้สั่งซื้อสินค้า', 'ผู้อนุมัติ']);
    expect(signatureBlockFor('ผู้อนุมัติ').textContent).toContain('ในนาม บริษัท โปรฟิน แล็บสเกล จำกัด');
    expect(signatureBlockFor('ผู้อนุมัติ').classList.contains('bn-sig-right')).toBe(true);
    expect(signatureBlockFor('ผู้สั่งซื้อสินค้า').classList.contains('bn-sig-right')).toBe(false);
  });

  it('still gives the customer a date line to fill in', async () => {
    render(<QuotationPage />);
    await waitFor(() => expect(document.querySelector('#quote-paper [data-testid="quotation-signatures"]')).not.toBeNull());
    expect(signatureBlockFor('ผู้สั่งซื้อสินค้า').textContent).toContain('วันที่');
  });

  it('puts no old "ผู้เสนอราคา / ผู้สั่งซื้อ (ลูกค้า)" three-column block on the page any more', async () => {
    render(<QuotationPage />);
    await waitFor(() => expect(document.querySelector('#quote-paper [data-testid="quotation-signatures"]')).not.toBeNull());
    expect(document.querySelector('#quote-signatures')).toBeNull();
    expect(signatures().textContent).not.toContain('ผู้เสนอราคา');
    expect(signatures().textContent).not.toContain('______ / ______ / ______');
  });
});
