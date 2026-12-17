import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import LineQrModal from '@/app/components/LineQrModal';
import { LINE_URL } from '@/app/lib/contact';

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

  it('has one plain link that adds the Official Account as a friend, in a new tab', () => {
    render(<LineQrModal isOpen={true} onClose={vi.fn()} />);

    const link = screen.getByRole('link', { name: 'เพิ่มเพื่อน LINE Official' });
    expect(link.getAttribute('href')).toBe(LINE_URL);
    expect(link).toHaveAttribute('target', '_blank');
    expect(link.getAttribute('rel')).toContain('noopener');
    expect(screen.getAllByRole('link')).toHaveLength(1);
  });

  it('shows no LINE ID and no copy button — the personal ID is gone', () => {
    render(<LineQrModal isOpen={true} onClose={vi.fn()} />);

    expect(screen.queryByRole('button', { name: /คัดลอก/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/@puminkmutnb/)).not.toBeInTheDocument();
    expect(screen.queryByText('LINE ID')).not.toBeInTheDocument();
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
