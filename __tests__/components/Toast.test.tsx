import { render, screen, fireEvent, renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import Toast, { TOAST_LONG_MS, toastDuration, useToastMessage } from '@/app/components/Toast';

/** The coloured box: the message is in its own element inside it. */
const boxOf = (message: HTMLElement) => message.parentElement as HTMLElement;

describe('Toast', () => {
  it('renders a success message correctly', () => {
    render(<Toast message="Data saved successfully" type="success" />);
    const message = screen.getByText('✅ Data saved successfully');
    expect(message).toBeInTheDocument();
    expect(boxOf(message)).toHaveClass('bg-green-500');
  });

  it('renders an error message correctly', () => {
    render(<Toast message="Failed to save" type="error" />);
    const message = screen.getByText('❌ Failed to save');
    expect(message).toBeInTheDocument();
    expect(boxOf(message)).toHaveClass('bg-red-500');
  });

  it('renders a warning in amber, with a warning sign', () => {
    render(<Toast message="ภาพนี้เล็ก (595×842) ขยายแล้วอาจไม่ชัด" type="warning" />);
    const message = screen.getByText('⚠️ ภาพนี้เล็ก (595×842) ขยายแล้วอาจไม่ชัด');
    const box = boxOf(message);
    expect(message).toBeInTheDocument();
    expect(box.className).toMatch(/\bbg-amber-/);
    expect(box).not.toHaveClass('bg-green-500');
    expect(box).not.toHaveClass('bg-red-500');
  });

  it('sits at the bottom right by default', () => {
    render(<Toast message="x" type="success" />);
    const box = boxOf(screen.getByText('✅ x'));
    expect(box).toHaveClass('fixed', 'bottom-6', 'right-6', 'animate-slideUp');
    expect(box).not.toHaveClass('top-6');
  });
});

describe('Toast — the ✕ button', () => {
  it('with onClose there is a button named "ปิดข้อความ", and pressing it calls onClose', () => {
    const onClose = vi.fn();
    render(<Toast message="Failed to save" type="error" onClose={onClose} />);
    const button = screen.getByRole('button', { name: 'ปิดข้อความ' });
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(button);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('without onClose there is no button', () => {
    render(<Toast message="Failed to save" type="error" />);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('is a plain button (never submits a form), white, with a focus ring and a click target of 28px or more', () => {
    render(<Toast message="x" type="error" onClose={() => {}} />);
    const button = screen.getByRole('button', { name: 'ปิดข้อความ' });
    expect(button).toHaveAttribute('type', 'button');
    expect(button).toHaveClass('text-white');
    expect(button.className).toMatch(/focus(-visible)?:ring/);
    expect(button).toHaveClass('h-7', 'w-7'); // 1.75rem = 28px
  });

  it('keeps the message in its own element, apart from the button', () => {
    render(<Toast message="Failed to save" type="error" onClose={() => {}} />);
    const message = screen.getByText('❌ Failed to save');
    const button = screen.getByRole('button', { name: 'ปิดข้อความ' });
    expect(message).not.toContainElement(button);
    expect(message.parentElement).toContainElement(button);
    // The box's text is the message and nothing more: the button is drawn, not typed.
    expect(boxOf(message).textContent).toBe('❌ Failed to save');
  });

  it('every type gets the same button', () => {
    for (const type of ['success', 'error', 'warning'] as const) {
      const { unmount } = render(<Toast message="x" type={type} onClose={() => {}} />);
      expect(screen.getAllByRole('button', { name: 'ปิดข้อความ' })).toHaveLength(1);
      unmount();
    }
  });
});

describe('Toast — placement="top"', () => {
  it('keeps the top-right look of /dashboard and /expenses: top-6 right-6, fade-in, emerald for success', () => {
    render(<Toast message="บันทึกแล้ว" type="success" placement="top" />);
    const box = boxOf(screen.getByText('บันทึกแล้ว'));
    expect(box).toHaveClass('fixed', 'top-6', 'right-6', 'animate-fade-in', 'bg-emerald-500');
    expect(box).not.toHaveClass('bottom-6');
    expect(box).not.toHaveClass('animate-slideUp');
    expect(box.className).toMatch(/(^|\s)z-(\[110\]|110)(\s|$)/);
  });

  it('is red for an error, and draws the message without an icon, as those pages always did', () => {
    render(<Toast message="ลบไม่สำเร็จ" type="error" placement="top" />);
    const message = screen.getByText('ลบไม่สำเร็จ');
    expect(boxOf(message)).toHaveClass('bg-red-500');
    expect(boxOf(message).textContent).toBe('ลบไม่สำเร็จ');
  });

  it('carries the same ✕', () => {
    const onClose = vi.fn();
    render(<Toast message="ลบไม่สำเร็จ" type="error" placement="top" onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'ปิดข้อความ' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('toastDuration', () => {
  it('an error and a warning stay 8 seconds', () => {
    expect(TOAST_LONG_MS).toBe(8000);
    expect(toastDuration('error')).toBe(8000);
    expect(toastDuration('warning')).toBe(8000);
    expect(toastDuration('error', 3500)).toBe(8000);
  });

  it('a success keeps the time its page gives it (3 s by default)', () => {
    expect(toastDuration('success')).toBe(3000);
    expect(toastDuration('success', 3500)).toBe(3500);
  });
});

describe('useToastMessage', () => {
  afterEach(() => vi.useRealTimers());

  const setup = (successMs?: number) => {
    vi.useFakeTimers();
    return renderHook(() => useToastMessage(successMs));
  };
  const tick = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });

  it('starts with no toast', () => {
    const { result } = setup();
    expect(result.current.toast).toBeNull();
  });

  it('show() with no type is a success', () => {
    const { result } = setup();
    act(() => result.current.show('บันทึกแล้ว'));
    expect(result.current.toast).toEqual({ message: 'บันทึกแล้ว', type: 'success' });
  });

  it('an error stays until 8000 ms, and is gone after', () => {
    const { result } = setup();
    act(() => result.current.show('พัง', 'error'));
    tick(7999);
    expect(result.current.toast).toEqual({ message: 'พัง', type: 'error' });
    tick(1);
    expect(result.current.toast).toBeNull();
  });

  it('a warning stays until 8000 ms, and is gone after', () => {
    const { result } = setup();
    act(() => result.current.show('ภาพเล็ก', 'warning'));
    tick(7999);
    expect(result.current.toast).toEqual({ message: 'ภาพเล็ก', type: 'warning' });
    tick(1);
    expect(result.current.toast).toBeNull();
  });

  it('a success goes at its successMs — 3000 by default', () => {
    const { result } = setup();
    act(() => result.current.show('ok'));
    tick(2999);
    expect(result.current.toast).not.toBeNull();
    tick(1);
    expect(result.current.toast).toBeNull();
  });

  it('a success goes at the successMs the page asked for (3500)', () => {
    const { result } = setup(3500);
    act(() => result.current.show('ok'));
    tick(3499);
    expect(result.current.toast).not.toBeNull();
    tick(1);
    expect(result.current.toast).toBeNull();
  });

  it('close() hides the toast at once, and show / close keep their identity', () => {
    const { result, rerender } = setup();
    const { show, close } = result.current;
    act(() => show('พัง', 'error'));
    expect(result.current.toast).not.toBeNull();
    act(() => close());
    expect(result.current.toast).toBeNull();
    rerender();
    expect(result.current.show).toBe(show);
    expect(result.current.close).toBe(close);
  });

  it('close() stops the timer', () => {
    const { result } = setup();
    act(() => result.current.show('พัง', 'error'));
    act(() => result.current.close());
    expect(vi.getTimerCount()).toBe(0);
  });

  it('a toast shown after close() is not cut short by the old timer', () => {
    const { result } = setup();
    act(() => result.current.show('แรก', 'error')); // its timer would fire at 8000
    tick(1000);
    act(() => result.current.close());
    act(() => result.current.show('สอง', 'error')); // shown at 1000, due at 9000
    tick(7500); // 8500: past the first one's 8000
    expect(result.current.toast).toEqual({ message: 'สอง', type: 'error' });
    tick(500); // 9000
    expect(result.current.toast).toBeNull();
  });

  it('a new toast replaces the old one and restarts the clock', () => {
    const { result } = setup();
    act(() => result.current.show('แรก'));
    tick(2500);
    act(() => result.current.show('สอง', 'error'));
    tick(5000); // 7500 in all: the first one is long gone, the second has 3000 left
    expect(result.current.toast).toEqual({ message: 'สอง', type: 'error' });
    tick(2999);
    expect(result.current.toast).not.toBeNull();
    tick(1);
    expect(result.current.toast).toBeNull();
  });

  it('a success after an error gets its own short time, not the error\'s', () => {
    const { result } = setup();
    act(() => result.current.show('พัง', 'error'));
    tick(1000);
    act(() => result.current.show('ok'));
    tick(3000);
    expect(result.current.toast).toBeNull();
  });

  it('nothing is left running after unmount', () => {
    const { result, unmount } = setup();
    act(() => result.current.show('พัง', 'error'));
    expect(vi.getTimerCount()).toBe(1);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
