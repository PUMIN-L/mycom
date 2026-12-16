/** useToast (components/inventory/inventoryUi.tsx): a new toast replaces the
 *  old one and gets its full time — the old timer does not cut it short. An
 *  error stays 8 seconds (the shared Toast.tsx rule), a success the time asked
 *  for, and the third value closes the toast by hand. */
import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { useToast } from '@/app/components/inventory/inventoryUi';

afterEach(() => vi.useRealTimers());

describe('useToast', () => {
  it('a second toast stays its full time', () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useToast(3500));
    act(() => result.current[1]('แรก'));
    act(() => vi.advanceTimersByTime(3000));
    act(() => result.current[1]('สอง', 'error'));
    act(() => vi.advanceTimersByTime(1000)); // the first one's 3.5 s are up
    expect(result.current[0]).toEqual({ message: 'สอง', type: 'error' });
    act(() => vi.advanceTimersByTime(6900)); // 7.9 s since the error
    expect(result.current[0]).toEqual({ message: 'สอง', type: 'error' });
    act(() => vi.advanceTimersByTime(200)); // 8.1 s
    expect(result.current[0]).toBeNull();
  });

  it('a success stays the time asked for', () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useToast(3500));
    act(() => result.current[1]('บันทึกแล้ว'));
    act(() => vi.advanceTimersByTime(3499));
    expect(result.current[0]).toEqual({ message: 'บันทึกแล้ว', type: 'success' });
    act(() => vi.advanceTimersByTime(1));
    expect(result.current[0]).toBeNull();
  });

  it('the third value closes the toast at once', () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useToast());
    act(() => result.current[1]('พัง', 'error'));
    expect(result.current[0]).not.toBeNull();
    act(() => result.current[2]());
    expect(result.current[0]).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });
});
