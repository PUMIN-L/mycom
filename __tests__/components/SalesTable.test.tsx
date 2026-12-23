import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import SalesTable from '@/app/dashboard/SalesTable';
import type { SalesRecord } from '@/app/lib/types';

// ── Fixtures ────────────────────────────────────────────────────────────────

function makeRecord(over: Partial<SalesRecord> = {}): SalesRecord {
  return {
    id: 'sale-1',
    salespersonId: 'sp-1',
    customerId: 'c-1',
    companyId: 'co-1',
    productId: 'p-1',
    productName: 'เครื่องชั่ง XA-220',
    categoryId: 1,
    qty: 1,
    unitPrice: 120000,
    totalAmount: 300000,
    costAmount: 207000,
    saleType: 'equipment',
    saleDate: '2026-03-10',
    quotationRef: 'QT-2026-001',
    poRef: '',
    deliveryRef: '',
    invoiceRef: '',
    receiptRef: '',
    warrantyStartDate: null,
    warrantyEndDate: null,
    equipmentId: null,
    note: '',
    createdAt: '2026-03-10T00:00:00.000Z',
    salespersonName: 'สมชาย',
    customerName: 'คุณเอ',
    companyName: 'บริษัท เอ จำกัด',
    ...over,
  };
}

const ITEMS_BODY = {
  salesRecordId: 'sale-1',
  quotationId: 'q-77',
  quotationRef: 'QT-2026-001',
  items: [
    { id: 'i1', productName: 'เครื่องชั่ง XA-220', qty: 1, unitPrice: 120000, totalAmount: 120000, costAmount: 80000 },
    { id: 'i2', productName: 'เครื่องชั่ง PS-1000', qty: 2, unitPrice: 45000, totalAmount: 90000, costAmount: 60000 },
    { id: 'i3', productName: 'ตู้อบ OV-50', qty: 1, unitPrice: 90000, totalAmount: 90000, costAmount: 55000 },
  ],
  equipments: [
    {
      id: 'e1', productName: 'เครื่องชั่ง XA-220', serialNumber: 'SN-001',
      warrantyType: 'ประกันศูนย์', warrantyStartDate: '2026-03-10', warrantyEndDate: '2027-03-09', status: 'Active',
    },
  ],
};

/** The props a table needs besides its records and handlers. */
const FILTER_PROPS = {
  periodLabel: 'ปี 2026',
  scope: 'period' as const,
  onScopeChange: vi.fn(),
  focus: null,
  onClearFocus: vi.fn(),
  recordSearch: '',
  setRecordSearch: vi.fn(),
};

function renderTable(props: Partial<React.ComponentProps<typeof SalesTable>> = {}) {
  const onView = vi.fn();
  const utils = render(
    <SalesTable
      records={[makeRecord()]}
      {...FILTER_PROPS}
      onView={onView}
      onEdit={vi.fn()}
      onDelete={vi.fn()}
      {...props}
    />
  );
  return { ...utils, onView };
}

const expandButton = () => screen.getByRole('button', { name: 'ดูรายการสินค้าในบิล' });

/** Queues one JSON response per call, in order. */
function mockFetchSequence(responses: Array<{ ok: boolean; status?: number; body?: unknown }>) {
  const fetchMock = vi.fn();
  responses.forEach((r) =>
    fetchMock.mockResolvedValueOnce({
      ok: r.ok,
      status: r.status ?? (r.ok ? 200 : 500),
      json: async () => r.body ?? {},
    })
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn());
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('SalesTable — expandable sale rows', () => {
  it('fires no detail request for rows nobody expanded', () => {
    const fetchMock = mockFetchSequence([]);
    const records = Array.from({ length: 50 }, (_, i) =>
      makeRecord({ id: `sale-${i}`, productName: `สินค้า ${i}` })
    );
    renderTable({ records });

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('expanding loads the line items and the machines of that bill', async () => {
    mockFetchSequence([
      { ok: true, body: ITEMS_BODY },
      { ok: true, body: { id: 'q-77' } }, // quotation existence probe
    ]);
    renderTable();

    fireEvent.click(expandButton());

    expect(await screen.findByText('รายการสินค้าในบิล (3)')).toBeInTheDocument();
    expect(screen.getByText('เครื่องชั่ง PS-1000')).toBeInTheDocument();
    expect(screen.getByText('฿45,000.00')).toBeInTheDocument(); // unit price
    expect(screen.getByText('เครื่องในบิลนี้ (1)')).toBeInTheDocument();
    expect(screen.getByText('SN-001')).toBeInTheDocument();
    expect(screen.getByText('2027-03-09')).toBeInTheDocument(); // warranty end
  });

  it('fetches once per row and serves the cache on re-expand', async () => {
    const fetchMock = mockFetchSequence([
      { ok: true, body: { ...ITEMS_BODY, quotationId: null } },
    ]);
    renderTable();

    fireEvent.click(expandButton());
    await screen.findByText('รายการสินค้าในบิล (3)');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'ซ่อนรายการในบิล' }));
    fireEvent.click(expandButton());

    await screen.findByText('รายการสินค้าในบิล (3)');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith('/api/admin/sales/sale-1/items');
  });

  it('expanding does not open the view modal (row click still does)', async () => {
    mockFetchSequence([{ ok: true, body: { ...ITEMS_BODY, quotationId: null } }]);
    const { onView } = renderTable();

    fireEvent.click(expandButton());
    await screen.findByText('รายการสินค้าในบิล (3)');
    expect(onView).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText('คุณเอ'));
    expect(onView).toHaveBeenCalledTimes(1);
  });

  it('a legacy backfilled sale expands to exactly one line, not an error', async () => {
    mockFetchSequence([
      {
        ok: true,
        body: {
          salesRecordId: 'sale-1', quotationId: null, quotationRef: '',
          items: [{ id: 'i1', productName: 'เครื่องเก่า', qty: 1, unitPrice: 50000, totalAmount: 50000, costAmount: 30000 }],
          equipments: [],
        },
      },
    ]);
    renderTable();

    fireEvent.click(expandButton());

    expect(await screen.findByText('รายการสินค้าในบิล (1)')).toBeInTheDocument();
    expect(screen.getByText('เครื่องเก่า')).toBeInTheDocument();
    expect(screen.queryByText('โหลดรายการสินค้าในใบขายไม่สำเร็จ')).not.toBeInTheDocument();
    // No machines is a normal state for this bill, explained rather than blank.
    expect(screen.getByText('ไม่มีเครื่อง/หมายเลขซีเรียลที่ผูกกับใบขายนี้')).toBeInTheDocument();
  });

  it('offers the source quotation when the sale has one and it still exists', async () => {
    mockFetchSequence([
      { ok: true, body: ITEMS_BODY },
      { ok: true, body: { id: 'q-77' } },
    ]);
    renderTable();

    fireEvent.click(expandButton());

    const link = await screen.findByRole('link', { name: /เปิดใบเสนอราคาต้นทาง/ });
    expect(link).toHaveAttribute('href', '/quotation?id=q-77&view=1');
  });

  it('disables the button with "ใบเสนอราคาถูกลบแล้ว" when the quotation was purged', async () => {
    mockFetchSequence([
      { ok: true, body: ITEMS_BODY },
      { ok: false, status: 404, body: { error: 'ไม่พบใบเสนอราคา' } },
    ]);
    renderTable();

    fireEvent.click(expandButton());

    expect(await screen.findByText('ใบเสนอราคาถูกลบแล้ว')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'เปิดใบเสนอราคาต้นทาง' })).toBeDisabled();
    expect(screen.queryByRole('link', { name: /เปิดใบเสนอราคาต้นทาง/ })).not.toBeInTheDocument();
  });

  it('does not claim a deletion when the probe itself failed', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ITEMS_BODY })
      .mockRejectedValueOnce(new Error('offline'));
    vi.stubGlobal('fetch', fetchMock);
    renderTable();

    fireEvent.click(expandButton());

    expect(await screen.findByText('ตรวจสอบใบเสนอราคาไม่สำเร็จ')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'เปิดใบเสนอราคาต้นทาง' })).toBeDisabled();
    expect(screen.queryByText('ใบเสนอราคาถูกลบแล้ว')).not.toBeInTheDocument();
  });

  it('says so when the sale has no source quotation, and still lists the bill', async () => {
    mockFetchSequence([{ ok: true, body: { ...ITEMS_BODY, quotationId: null } }]);
    renderTable();

    fireEvent.click(expandButton());

    expect(await screen.findByText('ใบขายนี้ไม่ได้มาจากใบเสนอราคาในระบบ')).toBeInTheDocument();
    expect(screen.getByText('ตู้อบ OV-50')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /เปิดใบเสนอราคาต้นทาง/ })).not.toBeInTheDocument();
  });

  it('keeps a failed detail fetch inside the expanded area, with a retry', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: false, status: 500, json: async () => ({ error: 'boom' }) })
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ ...ITEMS_BODY, quotationId: null }) });
    vi.stubGlobal('fetch', fetchMock);
    renderTable({ records: [makeRecord(), makeRecord({ id: 'sale-2', productName: 'แถวข้างบน' })] });

    fireEvent.click(screen.getAllByRole('button', { name: 'ดูรายการสินค้าในบิล' })[0]);

    expect(await screen.findByText('โหลดรายการสินค้าในใบขายไม่สำเร็จ')).toBeInTheDocument();
    // The rest of the table survives.
    expect(screen.getByText('แถวข้างบน')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'ดูรายการสินค้าในบิล' })).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: 'ลองอีกครั้ง' }));
    expect(await screen.findByText('รายการสินค้าในบิล (3)')).toBeInTheDocument();
  });

  it('shows a spinner while the detail is in flight', async () => {
    let resolve: (v: unknown) => void = () => {};
    const fetchMock = vi.fn().mockReturnValueOnce(new Promise((r) => { resolve = r; }));
    vi.stubGlobal('fetch', fetchMock);
    renderTable();

    fireEvent.click(expandButton());
    expect(screen.getByText('กำลังโหลดรายการในบิล...')).toBeInTheDocument();

    resolve({ ok: true, status: 200, json: async () => ({ ...ITEMS_BODY, quotationId: null }) });
    await waitFor(() => expect(screen.queryByText('กำลังโหลดรายการในบิล...')).not.toBeInTheDocument());
  });

  it('collapses and drops the cache when the records list is refreshed', async () => {
    const fetchMock = mockFetchSequence([
      { ok: true, body: { ...ITEMS_BODY, quotationId: null } },
      { ok: true, body: { ...ITEMS_BODY, quotationId: null } },
    ]);
    const { rerender } = renderTable();

    fireEvent.click(expandButton());
    await screen.findByText('รายการสินค้าในบิล (3)');

    // Parent refetched after an edit: same id, new array identity.
    rerender(
      <SalesTable
        records={[makeRecord({ totalAmount: 290000 })]}
        {...FILTER_PROPS}
        onView={vi.fn()} onEdit={vi.fn()} onDelete={vi.fn()}
      />
    );

    await waitFor(() => expect(screen.queryByText('รายการสินค้าในบิล (3)')).not.toBeInTheDocument());
    fireEvent.click(expandButton());
    await screen.findByText('รายการสินค้าในบิล (3)');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('renders one detail panel per expanded row, independently', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ ...ITEMS_BODY, quotationId: null }) })
      .mockResolvedValueOnce({
        ok: true, status: 200,
        json: async () => ({
          salesRecordId: 'sale-2', quotationId: null, quotationRef: '',
          items: [{ id: 'x', productName: 'สินค้าใบที่สอง', qty: 1, unitPrice: 10, totalAmount: 10, costAmount: 5 }],
          equipments: [],
        }),
      });
    vi.stubGlobal('fetch', fetchMock);
    renderTable({ records: [makeRecord(), makeRecord({ id: 'sale-2' })] });

    const buttons = screen.getAllByRole('button', { name: 'ดูรายการสินค้าในบิล' });
    fireEvent.click(buttons[0]);
    fireEvent.click(buttons[1]);

    await screen.findByText('รายการสินค้าในบิล (3)');
    await screen.findByText('สินค้าใบที่สอง');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(within(document.body).getAllByText(/รายการสินค้าในบิล/)).toHaveLength(2);
  });
});

// A model name can hold "<" + a letter ("PS<B-200>") — the save keeps it
// (lib/htmlTags.ts). The table must show it, not read it as a tag and hide it;
// a catalog title copied in as rich text is still shown as text.
describe('SalesTable — product names', () => {
  it('shows a model with < + a letter exactly as saved', () => {
    renderTable({ records: [makeRecord({ productName: 'รุ่น PS<B-200>' })] });
    expect(screen.getByText('รุ่น PS<B-200>')).toBeTruthy();
  });

  it('reads a rich catalog title as text', () => {
    renderTable({ records: [makeRecord({ productName: '<p>A &amp; B</p>' })] });
    expect(screen.getByText('A & B')).toBeTruthy();
  });

  it("names the bill's other products under the one its columns name", () => {
    renderTable({
      records: [makeRecord({
        productName: 'เครื่องชั่ง XA-220',
        lineItems: [
          { productId: 'p-1', productName: 'เครื่องชั่ง XA-220' },
          { productId: 'p-2', productName: '<p>ตู้อบ &amp; ถาด</p>' },
          { productId: '', productName: 'ค่าติดตั้ง' },
        ],
      })],
    });
    expect(document.querySelector('[data-other-products]')!.textContent).toBe('+ ตู้อบ & ถาด, ค่าติดตั้ง');
  });

  it('adds nothing for a one-product bill', () => {
    renderTable({ records: [makeRecord({ lineItems: [{ productId: 'p-1', productName: 'เครื่องชั่ง XA-220' }] })] });
    expect(document.querySelector('[data-other-products]')).toBeNull();
  });
});

describe('SalesTable — which sales it lists', () => {
  it('says the period in its heading, or ทุกช่วงเวลา', () => {
    const { rerender } = renderTable();
    expect(screen.getByRole('heading', { name: 'รายการขาย ปี 2026 (1)' })).toBeTruthy();
    rerender(
      <SalesTable records={[]} {...FILTER_PROPS} scope="all" onView={vi.fn()} onEdit={vi.fn()} onDelete={vi.fn()} />
    );
    expect(screen.getByRole('heading', { name: 'รายการขาย ทุกช่วงเวลา (0)' })).toBeTruthy();
    expect(screen.getByText('ยังไม่มีรายการขาย')).toBeTruthy();
  });

  it('switches between the period and every period', () => {
    const onScopeChange = vi.fn();
    renderTable({ onScopeChange });
    fireEvent.click(screen.getByRole('button', { name: 'ตามช่วงด้านบน' }));
    fireEvent.click(screen.getByRole('button', { name: 'ทุกช่วงเวลา' }));
    expect(onScopeChange).toHaveBeenCalledWith('all');
  });

  it('shows what a Top 10 row narrowed it to, and lets go of it', () => {
    const onClearFocus = vi.fn();
    renderTable({ focus: { kind: 'product', id: 'p-2', name: '<p>ตู้อบ</p>' }, onClearFocus });
    expect(document.querySelector('[data-sales-focus]')!.textContent).toContain('เฉพาะสินค้า «ตู้อบ»');
    fireEvent.click(screen.getByRole('button', { name: 'เลิกกรองเฉพาะสินค้า «ตู้อบ»' }));
    expect(onClearFocus).toHaveBeenCalledTimes(1);
  });

  it('says why the list is empty', () => {
    const { rerender } = renderTable({ records: [] });
    expect(screen.getByText('ยังไม่มีรายการขายในปี 2026')).toBeTruthy();

    rerender(
      <SalesTable records={[]} {...FILTER_PROPS} recordSearch=" ตู้ " onView={vi.fn()} onEdit={vi.fn()} onDelete={vi.fn()} />
    );
    expect(screen.getByText('ไม่พบรายการขายที่ตรงกับ «ตู้» ในปี 2026')).toBeTruthy();

    rerender(
      <SalesTable records={[]} {...FILTER_PROPS} focus={{ kind: 'company', id: 'co-9', name: 'บริษัท บี' }} onView={vi.fn()} onEdit={vi.fn()} onDelete={vi.fn()} />
    );
    expect(screen.getByText('ไม่มีรายการขายของบริษัท «บริษัท บี» ในปี 2026')).toBeTruthy();
  });

  it('goes back to the first page when it is handed a new list', () => {
    const records = Array.from({ length: 15 }, (_, i) => makeRecord({ id: `sale-${i}`, productName: `สินค้า ${i}` }));
    const { rerender } = renderTable({ records });
    fireEvent.click(screen.getByRole('button', { name: 'ถัดไป' }));
    expect(screen.getByText('หน้า 2 / 2')).toBeTruthy();
    rerender(
      <SalesTable records={records.slice(0, 12)} {...FILTER_PROPS} onView={vi.fn()} onEdit={vi.fn()} onDelete={vi.fn()} />
    );
    expect(screen.getByText('หน้า 1 / 2')).toBeTruthy();
  });
});

describe('SalesTable — a sale with no cost yet', () => {
  it('says ยังไม่กรอกต้นทุน instead of a 100% margin (an invoice-made sale starts that way)', () => {
    renderTable({ records: [makeRecord({ costAmount: 0 }), makeRecord({ id: 'sale-2', costAmount: '0.00' as never, totalAmount: '5000.00' as never })] });
    expect(screen.getAllByTestId('no-cost-badge')).toHaveLength(2);
    expect(screen.queryByText('100%')).toBeNull();
  });

  it('still shows the margin once a cost is in', () => {
    renderTable({ records: [makeRecord({ costAmount: 207000, totalAmount: 300000 })] });
    expect(screen.queryByTestId('no-cost-badge')).toBeNull();
    expect(screen.getByText('31%')).toBeTruthy();
  });
});

// Item 8 — the table says what a click does, reads in the Christian year, marks a loss, and works from the keyboard.
describe('SalesTable — reading and using it', () => {
  it('says a row click opens the sale (แก้ไข edits), and offers no way to hide the table', () => {
    renderTable();
    expect(screen.getByText(/คลิกแถว \(หรือกด Enter\) เพื่อดูรายละเอียด/)).toBeTruthy();
    expect(screen.queryByText(/ซ่อนตาราง/)).toBeNull();
  });

  it('dates a sale in the Christian year, as every name on the dashboard is', () => {
    renderTable({ records: [makeRecord({ saleDate: '2026-03-10' })] });
    expect(screen.getByText('10 มี.ค. 2026')).toBeTruthy();
    expect(screen.queryByText('2026-03-10')).toBeNull();
  });

  it('marks a sale at a loss apart from a thin margin — and its profit in red', () => {
    renderTable({ records: [makeRecord({ id: 'loss', totalAmount: 1000, costAmount: 1200 }), makeRecord({ id: 'thin', totalAmount: 1000, costAmount: 950 })] });
    const loss = screen.getByText('-20%');
    const thin = screen.getByText('5%');
    expect(loss.className).toContain('bg-red-600');
    expect(thin.className).toContain('bg-red-100');
    expect(loss.className).not.toEqual(thin.className);
    expect(screen.getByText('฿-200.00').className).toContain('text-red-600');
    expect(screen.getByText('฿50.00').className).toContain('text-emerald-700');
  });

  it('opens a sale from the keyboard: Tab to its row, Enter — a key on a button inside stays the button\'s', () => {
    const { onView } = renderTable();
    const row = screen.getByRole('row', { name: /^ดูรายการขาย .* วันที่ 10 มี.ค. 2026$/ });
    expect(row.tabIndex).toBe(0);
    fireEvent.keyDown(row, { key: 'Enter' });
    expect(onView).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(row, { key: ' ' });
    expect(onView).toHaveBeenCalledTimes(2);
    fireEvent.keyDown(expandButton(), { key: 'Enter' });
    expect(onView).toHaveBeenCalledTimes(2);
  });

  it('searches with the shared search field — named, with its own ✕ to clear', () => {
    const setRecordSearch = vi.fn();
    renderTable({ recordSearch: 'PO-1', setRecordSearch });
    const box = screen.getByRole('textbox', { name: 'ค้นหารายการขาย' });
    expect((box as HTMLInputElement).value).toBe('PO-1');
    expect((box as HTMLInputElement).placeholder).toMatch(/^ค้นหาสินค้า .*PO ใบแจ้งหนี้$/);
    fireEvent.change(box, { target: { value: 'INV-9' } });
    expect(setRecordSearch).toHaveBeenLastCalledWith('INV-9');
  });
});

// Round 2, step 1 — the site's own colours and Thai words (no figure changes).
describe('SalesTable — the brand colours and Thai words', () => {
  it('heads the margin column อัตรากำไร, and no column in English', () => {
    renderTable();
    // The sortable headers carry an aria-hidden arrow (↑ ↓ ↕) beside their words.
    const headers = screen.getAllByRole('columnheader').map((th) => (th.textContent ?? '').replace(/[\u2191\u2193\u2195]/g, ''));
    expect(headers).toContain('อัตรากำไร');
    expect(headers).not.toContain('Margin');
    expect(headers.some((h) => /[A-Za-z]{3,}/.test(h ?? ''))).toBe(false);
  });

  it('draws แก้ไข, the expand arrow and the table itself without indigo, sky or yellow', async () => {
    mockFetchSequence([{ ok: true, body: { ...ITEMS_BODY, quotationId: null } }]);
    const { container } = renderTable();
    const edit = screen.getByRole('button', { name: 'แก้ไข' });
    expect(edit.className).toContain('bg-orange-50');
    expect(edit.className).toContain('text-[var(--brand-orange-text)]');
    fireEvent.click(expandButton());
    await screen.findByText('รายการสินค้าในบิล (3)');
    expect(screen.getByRole('button', { name: 'ซ่อนรายการในบิล' }).className).toContain('text-[var(--brand-orange-text)]');
    expect(container.innerHTML).not.toMatch(/\b(?:indigo|sky|violet|purple|blue|yellow)-\d/);
    // The meaning colours stay: the profit is green here.
    expect(screen.getByText('฿93,000.00').className).toContain('text-emerald-700');
  });

  it('lights a row in a soft orange when pointed at, and rings it in orange from the keyboard', () => {
    renderTable();
    const row = screen.getByRole('row', { name: /^ดูรายการขาย/ });
    expect(row.className).toContain('hover:bg-orange-50/60');
    expect(row.className).toContain('focus-visible:ring-orange-400');
  });

  it('says the filter chip in orange too, and the serial-number words in Thai in the bill', async () => {
    mockFetchSequence([{ ok: true, body: { ...ITEMS_BODY, quotationId: null } }]);
    renderTable({ focus: { kind: 'product', id: 'p-1', name: 'เครื่องชั่ง XA-220' } });
    const chip = document.querySelector('[data-sales-focus] span') as HTMLElement;
    expect(chip.className).toContain('bg-orange-50');
    expect(chip.className).toContain('text-[var(--brand-orange-text)]');
    fireEvent.click(expandButton());
    await screen.findByText('รายการสินค้าในบิล (3)');
    expect(screen.getByRole('columnheader', { name: 'หมายเลขซีเรียล' })).toBeInTheDocument();
    expect(screen.queryByText('Serial Number')).not.toBeInTheDocument();
  });
});

// A sale an accounting document made belongs to that document: no delete (the
// invoice would be left without its sale), a link to it instead; a credit
// note's negative sale cannot be edited here at all (the server refuses it).
describe('SalesTable — sales an accounting document made', () => {
  const INV = { id: 'inv-1', docType: 'INV', docNo: 'INV-2026-0007' };
  const CN = { id: 'cn-1', docType: 'CN', docNo: 'CN-2026-0002' };
  const editButton = () => screen.queryByRole('button', { name: 'แก้ไข' });
  const deleteButton = () => screen.queryByTitle('ลบรายการ');

  it('takes the delete button off an invoice sale and puts a link to the invoice in its place', () => {
    const { onView } = renderTable({ records: [makeRecord({ accountingDoc: INV })] });
    expect(deleteButton()).toBeNull();
    // Editing stays: costs are typed into an invoice's sale afterwards.
    expect(editButton()).not.toBeNull();
    const chip = screen.getByRole('link', { name: 'INV-2026-0007' });
    expect(chip.getAttribute('href')).toBe('/accounting/invoices/inv-1');
    expect(chip.getAttribute('title')).toBe('ดูเอกสารในระบบบัญชี');
    // Following it does not open the sale's window as well.
    fireEvent.click(chip);
    expect(onView).not.toHaveBeenCalled();
  });

  it('names the document by its type when it has no number yet', () => {
    renderTable({ records: [makeRecord({ id: 'a', accountingDoc: { ...INV, docNo: null } }), makeRecord({ id: 'b', accountingDoc: { ...CN, docNo: null } })] });
    expect(screen.getByRole('link', { name: 'ใบแจ้งหนี้' }).getAttribute('href')).toBe('/accounting/invoices/inv-1');
    expect(screen.getByRole('link', { name: 'ใบลดหนี้' }).getAttribute('href')).toBe('/accounting/credit-notes/cn-1');
  });

  it('gives a credit note\'s sale neither แก้ไข nor delete — only the link to the credit note', () => {
    renderTable({ records: [makeRecord({ totalAmount: -1000, costAmount: 0, accountingDoc: CN })] });
    expect(editButton()).toBeNull();
    expect(deleteButton()).toBeNull();
    expect(screen.getByRole('link', { name: 'CN-2026-0002' }).getAttribute('href')).toBe('/accounting/credit-notes/cn-1');
  });

  it('reads a negative total as a credit note too, whatever the link says', () => {
    renderTable({ records: [makeRecord({ totalAmount: '-1000.00' as never, accountingDoc: null })] });
    expect(editButton()).toBeNull();
  });

  it('leaves a sale no document made with both buttons and no link', () => {
    renderTable({ records: [makeRecord({ accountingDoc: null })] });
    expect(editButton()).not.toBeNull();
    expect(deleteButton()).not.toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
    // ...and one from a list that does not carry the field at all.
    renderTable({ records: [makeRecord({ id: 'old' })] });
    expect(screen.getAllByTitle('ลบรายการ').length).toBe(2);
  });
});

// ส่วนลด is recovered as qty × unitPrice − totalAmount. That identity holds for the lines a quotation makes, but a
// credit note's price cut (qty 0, total −500) came out as a false "−฿500" discount.
describe('SalesTable — the ส่วนลด column of an expanded bill', () => {
  type Line = { id: string; productName: string; qty: number; unitPrice: number; totalAmount: number; costAmount: number };

  /** Expands the one row over `items` and returns the ส่วนลด cell text of each product, by name. */
  async function discountsOf(items: Line[]) {
    mockFetchSequence([{ ok: true, body: { ...ITEMS_BODY, quotationId: null, items, equipments: [] } }]);
    renderTable();
    fireEvent.click(expandButton());
    await screen.findByText(`รายการสินค้าในบิล (${items.length})`);
    const cells: Record<string, string> = {};
    for (const it of items) {
      const row = screen.getByText(it.productName).closest('tr') as HTMLElement;
      // สินค้า | จำนวน | ราคา/หน่วย | ส่วนลด | ยอดรวม | ต้นทุนสินค้า
      cells[it.productName] = within(row).getAllByRole('cell')[3].textContent ?? '';
    }
    return cells;
  }

  it('still shows the discount of an ordinary line', async () => {
    const cells = await discountsOf([
      { id: 'a', productName: 'เครื่องลดราคา', qty: 2, unitPrice: 60000, totalAmount: 100000, costAmount: 0 },
      { id: 'b', productName: 'เครื่องเต็มราคา', qty: 1, unitPrice: 40000, totalAmount: 40000, costAmount: 0 },
    ]);
    expect(cells['เครื่องลดราคา']).toBe('−฿20,000.00');
    expect(cells['เครื่องเต็มราคา']).toBe('—');
  });

  it('shows — for a credit note\'s price cut (qty 0, a negative total), not a false discount', async () => {
    const cells = await discountsOf([{ id: 'a', productName: 'ส่วนลดค่าติดตั้ง', qty: 0, unitPrice: -500, totalAmount: -500, costAmount: 0 }]);
    expect(cells['ส่วนลดค่าติดตั้ง']).toBe('—');
  });

  it('shows — for goods taken back (a negative qty and total), even where the arithmetic would give a figure', async () => {
    const cells = await discountsOf([
      // −2 × 200 = −400; −400 − (−600) = 200 would read as a ฿200 discount.
      { id: 'a', productName: 'คืนเครื่อง', qty: -2, unitPrice: 200, totalAmount: -600, costAmount: 0 },
    ]);
    expect(cells['คืนเครื่อง']).toBe('—');
  });

  it('shows — for a negative total whatever the quantity', async () => {
    const cells = await discountsOf([{ id: 'a', productName: 'ลดหนี้ราคา', qty: 1, unitPrice: 100, totalAmount: -50, costAmount: 0 }]);
    expect(cells['ลดหนี้ราคา']).toBe('—');
  });

  it('shows — for a debit note\'s value added (qty 0, a positive total)', async () => {
    const cells = await discountsOf([{ id: 'a', productName: 'ค่าติดตั้งเพิ่ม', qty: 0, unitPrice: 400, totalAmount: 400, costAmount: 0 }]);
    expect(cells['ค่าติดตั้งเพิ่ม']).toBe('—');
  });
});
