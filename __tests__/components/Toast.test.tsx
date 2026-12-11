import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import Toast from '@/app/components/Toast';

describe('Toast', () => {
  it('renders a success message correctly', () => {
    render(<Toast message="Data saved successfully" type="success" />);
    const toast = screen.getByText('✅ Data saved successfully');
    expect(toast).toBeInTheDocument();
    expect(toast).toHaveClass('bg-green-500');
  });

  it('renders an error message correctly', () => {
    render(<Toast message="Failed to save" type="error" />);
    const toast = screen.getByText('❌ Failed to save');
    expect(toast).toBeInTheDocument();
    expect(toast).toHaveClass('bg-red-500');
  });

  it('renders a warning in amber, with a warning sign', () => {
    render(<Toast message="ภาพนี้เล็ก (595×842) ขยายแล้วอาจไม่ชัด" type="warning" />);
    const toast = screen.getByText('⚠️ ภาพนี้เล็ก (595×842) ขยายแล้วอาจไม่ชัด');
    expect(toast).toBeInTheDocument();
    expect(toast.className).toMatch(/\bbg-amber-/);
    expect(toast).not.toHaveClass('bg-green-500');
    expect(toast).not.toHaveClass('bg-red-500');
  });
});
