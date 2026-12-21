import fs from 'fs';
import path from 'path';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import LineQrModal from '@/app/components/LineQrModal';
import { LINE_URL, LINE_APP_URL, LINE_OA_ID } from '@/app/lib/contact';

const QUESTION = 'ใช้ LINE บนคอมพิวเตอร์เครื่องนี้อยู่หรือไม่';
const APP_BUTTON = 'เปิดแอป LINE เลย';
const WINDOW_NOTE = 'หน้าต่างของบริษัทอาจขึ้นอยู่ด้านหลังหน้าต่าง LINE หลัก';
const FALLBACK = 'ถ้าแอปไม่เปิดขึ้นมา ให้สแกน QR หรือกดปุ่มด้านล่าง';
const ADD_FRIEND = 'เพิ่มเพื่อน LINE Official';

/** true when `b` comes after `a` in the document. */
function follows(a: Node, b: Node) {
  return Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
}

describe('LineQrModal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders nothing when isOpen is false', () => {
    const { container } = render(
      <LineQrModal isOpen={false} onClose={vi.fn()} />
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('renders the LINE Official title, the scan hint and the close button when isOpen is true', () => {
    const onClose = vi.fn();
    render(<LineQrModal isOpen={true} onClose={onClose} />);

    expect(screen.getByText('ติดต่อเราผ่าน LINE Official')).toBeInTheDocument();
    // The Footer tests look for these words to know the modal opened.
    expect(screen.getByText(/สแกน QR Code/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /close/i })).toBeInTheDocument();
  });

  it("shows the owner's QR image, served from this site", () => {
    render(<LineQrModal isOpen={true} onClose={vi.fn()} />);

    const qr = screen.getByRole('img', { name: 'LINE Official QR Code' });
    expect(qr.getAttribute('src')).toContain('/images/line-oa-qr.png');
    // Rendered unoptimized: the file is served as it is, so it never goes
    // through /_next/image (which would re-encode a QR).
    expect(qr.getAttribute('src')).not.toContain('/_next/image');
  });

  it('has the add-friend link, unchanged: the https link, in a new tab', () => {
    render(<LineQrModal isOpen={true} onClose={vi.fn()} />);

    const link = screen.getByRole('link', { name: ADD_FRIEND });
    expect(link.getAttribute('href')).toBe(LINE_URL);
    expect(link).toHaveAttribute('target', '_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
  });

  it('has exactly two links: the app link and the add-friend link', () => {
    render(<LineQrModal isOpen={true} onClose={vi.fn()} />);

    const links = screen.getAllByRole('link');
    expect(links).toHaveLength(2);
    expect(links.map((l) => l.getAttribute('href'))).toEqual([LINE_APP_URL, LINE_URL]);
  });

  describe('the question about the LINE program on this computer', () => {
    it('asks whether the visitor uses LINE on this computer, small, bold and dark', () => {
      render(<LineQrModal isOpen={true} onClose={vi.fn()} />);

      const question = screen.getByText(QUESTION);
      const cls = question.getAttribute('class') ?? '';
      expect(cls).toContain('text-sm');
      expect(cls).toContain('font-bold');
      expect(cls).toContain('text-gray-900');
    });

    it('has a plain app link, with no target, that opens the LINE program', () => {
      render(<LineQrModal isOpen={true} onClose={vi.fn()} />);

      const app = screen.getByRole('link', { name: APP_BUTTON });
      expect(app.tagName).toBe('A');
      expect(app.getAttribute('href')).toBe(LINE_APP_URL);
      expect(app.getAttribute('href')).toBe('line://ti/p/%40598bhfvv');
      // No target: a new tab would be left open and empty when nothing handles the link.
      expect(app).not.toHaveAttribute('target');
    });

    it('draws the LINE mark inside the app button, and hides it from screen readers', () => {
      render(<LineQrModal isOpen={true} onClose={vi.fn()} />);

      const app = screen.getByRole('link', { name: APP_BUTTON });
      const mark = app.querySelector('svg');
      expect(mark).not.toBeNull();
      expect(mark?.getAttribute('aria-hidden')).toBe('true');
    });

    it('stays open after the app link is clicked, and does not call onClose', () => {
      const onClose = vi.fn();
      const { container } = render(<LineQrModal isOpen={true} onClose={onClose} />);

      const app = screen.getByRole('link', { name: APP_BUTTON });
      // The page must not cancel the click (the browser has to follow the link). React
      // listens on the container, and this listener was added after it, so it runs
      // after the component's own handlers: it records whether they cancelled the click,
      // then cancels it itself so jsdom does not try to navigate.
      let cancelledByPage = true;
      container.addEventListener('click', (e) => {
        cancelledByPage = e.defaultPrevented;
        e.preventDefault();
      });
      fireEvent.click(app);

      expect(cancelledByPage).toBe(false);
      expect(onClose).not.toHaveBeenCalled();
      // The QR is still there, in case nothing opened.
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      expect(screen.getByRole('img', { name: 'LINE Official QR Code' })).toBeInTheDocument();
      expect(screen.getByRole('link', { name: ADD_FRIEND })).toBeInTheDocument();
    });

    it('says what to do when the app does not open, small and gray', () => {
      render(<LineQrModal isOpen={true} onClose={vi.fn()} />);

      const note = screen.getByText(FALLBACK).closest('p');
      expect(note).not.toBeNull();
      const cls = note?.getAttribute('class') ?? '';
      expect(cls).toContain('text-xs');
      expect(cls).toContain('text-gray-500');
    });

    // Found on 2026-12-21: the LINE program opens the company's account in a window
    // BEHIND its own main window. A web page cannot choose which window is in front,
    // so the visitor is told.
    it('warns that the company window may open behind the main LINE window', () => {
      render(<LineQrModal isOpen={true} onClose={vi.fn()} />);

      expect(screen.getByText(WINDOW_NOTE)).toBeInTheDocument();
    });

    it('puts the window warning and the fallback line in ONE small gray paragraph, one line each', () => {
      render(<LineQrModal isOpen={true} onClose={vi.fn()} />);

      const warning = screen.getByText(WINDOW_NOTE);
      const fallback = screen.getByText(FALLBACK);
      // Each is its own block-level span ...
      for (const line of [warning, fallback]) {
        expect(line.tagName).toBe('SPAN');
        expect((line.getAttribute('class') ?? '').split(/\s+/)).toContain('block');
      }
      // ... inside the same <p>, which is small and gray with the same margins as before.
      const paragraph = warning.closest('p');
      expect(paragraph).not.toBeNull();
      expect(fallback.closest('p')).toBe(paragraph);
      const classes = (paragraph?.getAttribute('class') ?? '').split(/\s+/);
      expect(classes).toContain('text-xs');
      expect(classes).toContain('text-gray-500');
      expect(classes).toContain('mt-2');
      expect(classes).toContain('mb-3');
      // Only those two lines are in it.
      expect(paragraph?.querySelectorAll('span')).toHaveLength(2);
    });

    it('the warning comes first, then the fallback line, both between the app button and the add-friend link', () => {
      render(<LineQrModal isOpen={true} onClose={vi.fn()} />);

      const app = screen.getByRole('link', { name: APP_BUTTON });
      const warning = screen.getByText(WINDOW_NOTE);
      const fallback = screen.getByText(FALLBACK);
      const friend = screen.getByRole('link', { name: ADD_FRIEND });

      const inOrder = [app, warning, fallback, friend];
      for (let i = 0; i < inOrder.length - 1; i++) {
        expect(follows(inOrder[i], inOrder[i + 1]), `item ${i} comes before item ${i + 1}`).toBe(true);
      }
    });
  });

  describe('the two buttons', () => {
    it('both are at least 44px tall and the same size', () => {
      render(<LineQrModal isOpen={true} onClose={vi.fn()} />);

      const app = screen.getByRole('link', { name: APP_BUTTON });
      const friend = screen.getByRole('link', { name: ADD_FRIEND });
      for (const el of [app, friend]) {
        const cls = el.getAttribute('class') ?? '';
        // min-h-11 is 2.75rem = 44px.
        expect(cls).toMatch(/\bmin-h-11\b|\bmin-h-\[44px\]/);
        for (const same of ['w-full', 'px-4', 'text-sm', 'font-bold', 'rounded-xl']) {
          expect(cls, `${same} on ${el.textContent}`).toContain(same);
        }
      }
    });

    it('the app button is the loud one: green ground, white words', () => {
      render(<LineQrModal isOpen={true} onClose={vi.fn()} />);

      const cls = screen.getByRole('link', { name: APP_BUTTON }).getAttribute('class') ?? '';
      expect(cls).toContain('bg-[#06C755]');
      expect(cls).toContain('text-white');
    });

    it('the add-friend link is the quiet one: white ground, a 1px green line, dark green words', () => {
      render(<LineQrModal isOpen={true} onClose={vi.fn()} />);

      const cls = screen.getByRole('link', { name: ADD_FRIEND }).getAttribute('class') ?? '';
      const classes = cls.split(/\s+/);
      expect(classes).toContain('bg-white');
      // `border` is 1px; `border-[#06C755]` is its colour.
      expect(classes).toContain('border');
      expect(classes).toContain('border-[#06C755]');
      expect(classes).not.toContain('bg-[#06C755]');
      expect(classes).not.toContain('text-white');
      // Dark green on white: #047a35 or darker, for contrast (about 5.5 : 1).
      expect(classes).toContain('text-[#047a35]');
    });
  });

  it("shows the Official Account's own LINE ID, between the QR and the app button", () => {
    render(<LineQrModal isOpen={true} onClose={vi.fn()} />);

    const label = screen.getByText('LINE ID:');
    const id = screen.getByText(LINE_OA_ID);
    expect(LINE_OA_ID).toBe('@598bhfvv');
    // The ID is its own element, so one click (select-all) selects it whole.
    expect(label).toContainElement(id);
    expect(id.tagName).toBe('SPAN');
    expect(id.getAttribute('class')).toContain('select-all');

    const qr = screen.getByRole('img', { name: 'LINE Official QR Code' });
    const app = screen.getByRole('link', { name: APP_BUTTON });
    expect(follows(qr, label)).toBe(true);
    expect(follows(label, app)).toBe(true);
  });

  it('is in this order: QR, LINE ID, question, app button, window warning, fallback line, add-friend link', () => {
    render(<LineQrModal isOpen={true} onClose={vi.fn()} />);

    const qr = screen.getByRole('img', { name: 'LINE Official QR Code' });
    const id = screen.getByText('LINE ID:');
    const question = screen.getByText(QUESTION);
    const app = screen.getByRole('link', { name: APP_BUTTON });
    const warning = screen.getByText(WINDOW_NOTE);
    const fallback = screen.getByText(FALLBACK);
    const friend = screen.getByRole('link', { name: ADD_FRIEND });

    const inOrder = [qr, id, question, app, warning, fallback, friend];
    for (let i = 0; i < inOrder.length - 1; i++) {
      expect(follows(inOrder[i], inOrder[i + 1]), `item ${i} comes before item ${i + 1}`).toBe(true);
    }
  });

  it('has no copy button, and the close button is still the only button', () => {
    const { container } = render(<LineQrModal isOpen={true} onClose={vi.fn()} />);

    expect(screen.queryByRole('button', { name: /คัดลอก|copy/i })).not.toBeInTheDocument();
    // The close button is the only button (the app and add-friend buttons are links).
    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect(screen.getByRole('button', { name: /close/i })).toBeInTheDocument();
    expect(container.innerHTML).not.toMatch(/puminkmutnb/);
  });

  describe('on a low screen', () => {
    // The card is taller with the question and two buttons. On a laptop at
    // 1366x650 it must scroll inside itself, not be cut off at the top and bottom.
    it('the card scrolls inside the screen and keeps its rounded corners', () => {
      render(<LineQrModal isOpen={true} onClose={vi.fn()} />);

      const card = screen.getByRole('dialog').firstElementChild as HTMLElement;
      const classes = (card.getAttribute('class') ?? '').split(/\s+/);
      expect(classes).toContain('max-h-[calc(100dvh-2rem)]');
      expect(classes).toContain('overflow-y-auto');
      expect(classes).not.toContain('overflow-hidden');
      expect(classes).toContain('rounded-3xl');
      // The close button is placed against this card, so it must stay `relative`.
      expect(classes).toContain('relative');
    });
  });

  describe('the source', () => {
    // The LINE mark's path is long. It lives in one small component
    // (components/LineMark.tsx, which the home page's LINE button shares), not
    // copied into each place it is drawn.
    it('draws the LINE mark from one path only, in LineMark.tsx, which the pop-up imports', () => {
      const dir = path.resolve(__dirname, '../../app/components');
      const markSource = fs.readFileSync(path.join(dir, 'LineMark.tsx'), 'utf8');
      expect(markSource.split('M19.365 9.863').length - 1).toBe(1);
      const modalSource = fs.readFileSync(path.join(dir, 'LineQrModal.tsx'), 'utf8');
      expect(modalSource).not.toContain('M19.365 9.863');
      expect(modalSource).toMatch(/import \{ LineMark \} from ["']\.\/LineMark["']/);
    });
  });

  it('calls onClose when close button is clicked', () => {
    const onClose = vi.fn();
    render(<LineQrModal isOpen={true} onClose={onClose} />);

    const closeBtn = screen.getByRole('button', { name: /close/i });
    fireEvent.click(closeBtn);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('calls onClose when Escape key is pressed', () => {
    const onClose = vi.fn();
    render(<LineQrModal isOpen={true} onClose={onClose} />);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
