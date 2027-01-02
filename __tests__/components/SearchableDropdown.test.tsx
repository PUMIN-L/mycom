import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import SearchableDropdown from '@/app/components/SearchableDropdown';
import { DROPDOWN_PANEL_ATTR } from '@/app/lib/dialogLayer';

const options = [
  { value: 'a', label: 'ค่าน้ำ/ค่าไฟ' },
  { value: 'b', label: 'ค่าเดินทาง' },
  { value: 'c', label: 'ค่าโฆษณา/การตลาด' },
];

// Stubs the trigger's on-screen position/size so recalcPanelPosition() (which
// reads getBoundingClientRect() + window.innerHeight) sees a specific amount
// of space above/below it, without a real layout engine.
function mockTriggerRect(rect: { top: number; bottom: number }, innerHeight: number) {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    top: rect.top,
    bottom: rect.bottom,
    left: 0,
    right: 300,
    width: 300,
    height: rect.bottom - rect.top,
    x: 0,
    y: rect.top,
    toJSON: () => {},
  });
  vi.stubGlobal('innerHeight', innerHeight);
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('SearchableDropdown', () => {
  it('opens on click and lists the options', () => {
    mockTriggerRect({ top: 100, bottom: 140 }, 800);
    render(<SearchableDropdown options={options} value="" onChange={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: /select/i }));

    expect(screen.getByText('ค่าน้ำ/ค่าไฟ')).toBeInTheDocument();
    expect(screen.getByText('ค่าเดินทาง')).toBeInTheDocument();
  });

  it('calls onChange and closes when an option is picked', () => {
    mockTriggerRect({ top: 100, bottom: 140 }, 800);
    const onChange = vi.fn();
    render(<SearchableDropdown options={options} value="" onChange={onChange} />);

    fireEvent.click(screen.getByRole('button', { name: /select/i }));
    fireEvent.click(screen.getByText('ค่าเดินทาง'));

    expect(onChange).toHaveBeenCalledWith('b');
    expect(screen.queryByText('ค่าน้ำ/ค่าไฟ')).not.toBeInTheDocument();
  });

  it('opens downward with a full-height panel when there is plenty of room below', () => {
    mockTriggerRect({ top: 100, bottom: 140 }, 800); // ~650px below
    render(<SearchableDropdown options={options} value="" onChange={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: /select/i }));

    const panel = screen.getByText('ค่าน้ำ/ค่าไฟ').closest('div.fixed') as HTMLElement;
    expect(panel.style.top).toBe('144px'); // rect.bottom (140) + 4
    expect(panel.style.bottom).toBe('');
    expect(panel.style.maxHeight).toBe('288px');
  });

  it('flips upward and shrinks to fit when there is not enough room below the trigger', () => {
    // Trigger sits near the bottom of an 800px-tall viewport: only ~12px
    // below it, but ~692px above — this is exactly the case that used to
    // spill the panel past a modal's bottom edge instead of fitting it.
    mockTriggerRect({ top: 700, bottom: 740 }, 800);
    render(<SearchableDropdown options={options} value="" onChange={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: /select/i }));

    const panel = screen.getByText('ค่าน้ำ/ค่าไฟ').closest('div.fixed') as HTMLElement;
    expect(panel.style.bottom).toBe('104px'); // (800 - 700) + 4
    expect(panel.style.top).toBe('');
    expect(panel.style.maxHeight).toBe('288px'); // capped, plenty of room above
  });

  it('shrinks the downward panel to the actual space available instead of spilling past it', () => {
    // Only ~100px below the trigger, and even less above — nowhere good to
    // flip to, so it opens down but must not claim more than what's there.
    mockTriggerRect({ top: 50, bottom: 90 }, 200);
    render(<SearchableDropdown options={options} value="" onChange={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: /select/i }));

    const panel = screen.getByText('ค่าน้ำ/ค่าไฟ').closest('div.fixed') as HTMLElement;
    expect(panel.style.top).toBe('94px'); // rect.bottom (90) + 4
    // spaceBelow = 200 - 90 - 8 = 102
    expect(panel.style.maxHeight).toBe('102px');
  });

  it('renders the panel outside the trigger\'s DOM subtree (portaled to body) so an ancestor with overflow-hidden cannot clip it', () => {
    mockTriggerRect({ top: 100, bottom: 140 }, 800);
    const { container } = render(
      <div style={{ overflow: 'hidden' }}>
        <SearchableDropdown options={options} value="" onChange={vi.fn()} />
      </div>
    );

    fireEvent.click(screen.getByRole('button', { name: /select/i }));

    const panel = screen.getByText('ค่าน้ำ/ค่าไฟ').closest('div.fixed') as HTMLElement;
    expect(container.contains(panel)).toBe(false);
    expect(document.body.contains(panel)).toBe(true);
  });

  it('does not close when clicking inside the portaled panel', () => {
    mockTriggerRect({ top: 100, bottom: 140 }, 800);
    render(<SearchableDropdown options={options} value="" onChange={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: /select/i }));
    fireEvent.mouseDown(screen.getByPlaceholderText('ค้นหา...'));

    expect(screen.getByText('ค่าน้ำ/ค่าไฟ')).toBeInTheDocument();
  });
});

describe('SearchableDropdown — Esc, and how a window knows the list is open', () => {
  it('Esc closes the open list and picks nothing', () => {
    const onChange = vi.fn();
    render(<SearchableDropdown options={options} value="" onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: /select/i }));
    expect(screen.getByText('ค่าเดินทาง')).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByText('ค่าเดินทาง')).not.toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
    // Other keys leave it open.
    fireEvent.click(screen.getByRole('button', { name: /select/i }));
    fireEvent.keyDown(document, { key: 'a' });
    expect(screen.getByText('ค่าเดินทาง')).toBeInTheDocument();
  });

  it('marks its open list the way lib/dialogLayer looks for it, and only while open', () => {
    render(<SearchableDropdown options={options} value="" onChange={vi.fn()} />);
    const trigger = screen.getByRole('button', { name: /select/i });
    expect(document.querySelector(`[${DROPDOWN_PANEL_ATTR}]`)).toBeNull();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(trigger);
    expect(document.querySelector(`[${DROPDOWN_PANEL_ATTR}]`)).not.toBeNull();
    expect(trigger).toHaveAttribute('aria-expanded', 'true');

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(document.querySelector(`[${DROPDOWN_PANEL_ATTR}]`)).toBeNull();
  });

  it('takes an id, so a label names it, and points at the text that says what is wrong', () => {
    render(
      <>
        <label htmlFor="pick">หมวด</label>
        <SearchableDropdown id="pick" options={options} value="" onChange={vi.fn()} describedBy="pick-error" />
      </>
    );
    const trigger = screen.getByLabelText('หมวด');
    expect(trigger).toHaveAttribute('id', 'pick');
    expect(trigger).toHaveAttribute('aria-describedby', 'pick-error');
  });

  it('points at nothing unless told to', () => {
    render(<SearchableDropdown options={options} value="" onChange={vi.fn()} />);
    expect(screen.getByRole('button', { name: /select/i })).not.toHaveAttribute('aria-describedby');
  });
});

describe('SearchableDropdown — an optional thumbnail on a row', () => {
  const withImages = [
    { value: 'p1', label: 'เครื่องชั่งดิจิทัล', subLabel: 'รุ่น A', imageUrl: 'https://img.example/p1.jpg' },
    { value: 'p2', label: 'เครื่องวัดค่า pH' }, // no picture
    { value: 'p3', label: 'ตู้อบลมร้อน', imageUrl: '' }, // an empty address is no picture either
  ];
  const open = () => {
    render(<SearchableDropdown options={withImages} value="" onChange={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /select/i }));
  };
  const rowOf = (label: string) => screen.getByText(label).closest('button') as HTMLButtonElement;

  it('shows a small lazy thumbnail with the given address before the label', () => {
    open();
    const row = rowOf('เครื่องชั่งดิจิทัล');
    const img = row.querySelector('img') as HTMLImageElement;
    expect(img).not.toBeNull();
    expect(img).toHaveAttribute('src', 'https://img.example/p1.jpg');
    expect(img).toHaveAttribute('loading', 'lazy');
    expect(img).toHaveAttribute('alt', ''); // decorative: the label already names the row
    expect(img.className).toContain('w-7'); // 28px
    expect(img.className).toContain('h-7');
    expect(img.className).toContain('object-contain');
    // The picture comes first, then the label, then the sub-line.
    const text = row.textContent!;
    expect(text.indexOf('เครื่องชั่งดิจิทัล')).toBeLessThan(text.indexOf('รุ่น A'));
    expect(img.compareDocumentPosition(screen.getByText('เครื่องชั่งดิจิทัล')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('a row without an address (or with an empty one) has no thumbnail, and keeps today\'s markup', () => {
    open();
    for (const label of ['เครื่องวัดค่า pH', 'ตู้อบลมร้อน']) {
      const row = rowOf(label);
      expect(row.querySelector('img')).toBeNull();
      // Exactly as before the thumbnail existed: the label is a direct child of the row button.
      expect(row.firstElementChild).toBe(screen.getByText(label));
    }
  });

  it('only the rows that have one carry an image', () => {
    open();
    expect(document.querySelectorAll('[data-dropdown-panel] img')).toHaveLength(1);
  });

  it('still filters by label and by sub-label, and picking a row with a thumbnail works', () => {
    const onChange = vi.fn();
    render(<SearchableDropdown options={withImages} value="" onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: /select/i }));

    fireEvent.change(screen.getByPlaceholderText('ค้นหา...'), { target: { value: 'ตู้อบ' } });
    expect(screen.queryByText('เครื่องชั่งดิจิทัล')).not.toBeInTheDocument();
    expect(screen.getByText('ตู้อบลมร้อน')).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText('ค้นหา...'), { target: { value: 'รุ่น a' } }); // the sub-line, any case
    expect(screen.getByText('เครื่องชั่งดิจิทัล')).toBeInTheDocument();
    expect(screen.queryByText('ตู้อบลมร้อน')).not.toBeInTheDocument();
    expect(document.querySelectorAll('[data-dropdown-panel] img')).toHaveLength(1);

    fireEvent.click(screen.getByText('เครื่องชั่งดิจิทัล'));
    expect(onChange).toHaveBeenCalledWith('p1');
  });

  it('the closed trigger shows no thumbnail — only the label of the selection', () => {
    render(<SearchableDropdown options={withImages} value="p1" onChange={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'เครื่องชั่งดิจิทัล' })).toBeInTheDocument();
    expect(document.querySelector('img')).toBeNull();
  });
});

describe('SearchableDropdown — noResultsAction', () => {
  const search = (text: string) => {
    fireEvent.click(screen.getByRole('button', { name: /select/i }));
    fireEvent.change(screen.getByPlaceholderText('ค้นหา...'), { target: { value: text } });
  };

  it('offers the action under "not found"; pressing it closes the list and hands over the search', () => {
    mockTriggerRect({ top: 100, bottom: 140 }, 800);
    const onClick = vi.fn();
    render(<SearchableDropdown options={options} value="" onChange={vi.fn()} noResultsAction={{ label: '+ ใหม่', onClick }} />);
    search('zzz');
    expect(screen.getByText('ไม่พบข้อมูลที่ค้นหา')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '+ ใหม่' }));
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(onClick).toHaveBeenCalledWith('zzz');
    expect(screen.queryByPlaceholderText('ค้นหา...')).toBeNull();
  });

  it('is not shown while something matches, nor without the prop', () => {
    mockTriggerRect({ top: 100, bottom: 140 }, 800);
    const { unmount } = render(
      <SearchableDropdown options={options} value="" onChange={vi.fn()} noResultsAction={{ label: '+ ใหม่', onClick: vi.fn() }} />
    );
    search('ค่า');
    expect(screen.queryByRole('button', { name: '+ ใหม่' })).toBeNull();
    unmount();
    render(<SearchableDropdown options={options} value="" onChange={vi.fn()} />);
    search('zzz');
    expect(screen.getByText('ไม่พบข้อมูลที่ค้นหา').parentElement!.querySelector('button')).toBeNull();
  });
});
