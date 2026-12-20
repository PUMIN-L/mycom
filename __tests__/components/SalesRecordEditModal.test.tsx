import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import SalesRecordEditModal from '@/app/components/modals/SalesRecordEditModal';

/**
 * The one-product edit form vs. a bill that holds several products.
 *
 * `PUT /api/admin/sales/[id]` REFUSES a scalar money edit on a multi-line bill
 * (`SaleScalarsNotAttributableError` → 400), because there is no defensible way
 * to split one จำนวน / ราคา/หน่วย across two different products and accepting
 * it left `sales_records.totalAmount` and SUM(line items) disagreeing forever.
 * This form's job is to make that refusal visible BEFORE the admin types:
 * the money boxes are locked and the reason is on screen, in Thai, with where
 * to make the change instead.
 */

const LOOKUPS = {
  customers: [{ id: 'c-1', name: 'คุณเอ', companyId: 'co-1' }],
  companies: [{ id: 'co-1', name: 'บริษัท เอ จำกัด' }],
  products: [{ id: 'p-b', title_th: 'Scale B' }],
  salespeople: [{ id: 'sp-1', name: 'สมชาย' }],
};

/** The 2-line bill from the report: ฿30,000 + ฿50,000 = ฿80,000. */
const MULTI_LINE_ITEMS = [
  { id: 'i1', productName: 'Scale A', qty: 1, unitPrice: 30000, totalAmount: 30000 },
  { id: 'i2', productName: 'Scale B', qty: 1, unitPrice: 50000, totalAmount: 50000 },
];

const RECORD = {
  id: 'rec-multi',
  saleType: 'equipment',
  salespersonId: 'sp-1',
  customerId: 'c-1',
  companyId: 'co-1',
  productId: 'p-b',
  productName: 'Scale B',
  categoryId: 1,
  qty: 2,
  unitPrice: 50000,
  totalAmount: 80000,
  saleDate: '2026-09-05',
  quotationRef: 'QT-9',
  poRef: 'PO-9',
  deliveryRef: '',
  invoiceRef: '',
  receiptRef: '',
  warrantyStartDate: '2026-09-05',
  warrantyEndDate: '2027-09-04',
  equipments: [],
  note: '',
};

/** Answers exactly the three requests the modal makes for an existing record. */
function installFetch(items: unknown[]) {
  const fetchMock = vi.fn(async (url: string) => {
    if (url.endsWith('/items')) {
      return { ok: true, json: async () => ({ items }) } as Response;
    }
    if (url.endsWith('/costs')) {
      return { ok: true, json: async () => ({ items: [] }) } as Response;
    }
    return { ok: true, json: async () => RECORD } as Response;
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function renderModal() {
  return render(
    <SalesRecordEditModal
      editingId="rec-multi"
      onClose={vi.fn()}
      onSaveSuccess={vi.fn()}
      {...LOOKUPS}
    />
  );
}

describe('SalesRecordEditModal — a bill this form cannot describe', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('locks the money boxes on a MULTI-line bill and says why, and where to go', async () => {
    installFetch(MULTI_LINE_ITEMS);
    renderModal();

    // The reason is on screen before anything is typed.
    expect(await screen.findByText('ใบขายนี้มีสินค้า 2 รายการ')).toBeInTheDocument();
    expect(screen.getByText(/ให้ลบใบขายนี้แล้วสร้างใหม่จากใบเสนอราคาเดิม/)).toBeInTheDocument();

    // ...and every field whose truth lives in the line items is read-only.
    expect(screen.getByDisplayValue('Scale B')).toBeDisabled(); // ชื่อสินค้าที่แสดง
    expect(screen.getByPlaceholderText('1')).toBeDisabled(); // จำนวน
    expect(screen.getByDisplayValue('50,000')).toBeDisabled(); // ราคาต่อหน่วย
    expect(screen.getByDisplayValue('80,000')).toBeDisabled(); // ยอดรวม

    // Everything the admin legitimately opens this form for stays editable —
    // a blanket refusal would block filling in the invoice number.
    expect(screen.getByPlaceholderText('เลขที่ใบ Invoice')).not.toBeDisabled();
    expect(screen.getByDisplayValue('PO-9')).not.toBeDisabled();
  });

  it('leaves a SINGLE-line bill exactly as it was — nothing locked, no notice', async () => {
    installFetch([MULTI_LINE_ITEMS[1]]);
    renderModal();

    expect(await screen.findByDisplayValue('Scale B')).not.toBeDisabled();
    expect(screen.getByPlaceholderText('1')).not.toBeDisabled();
    expect(screen.getByDisplayValue('50,000')).not.toBeDisabled();
    expect(screen.getByDisplayValue('80,000')).not.toBeDisabled();
    expect(screen.queryByText(/ใบขายนี้มีสินค้า/)).not.toBeInTheDocument();
  });

  it('leaves the fields editable when the line lookup fails — the PUT is the authority', async () => {
    // A hint that cannot be loaded must not silently lock a perfectly ordinary
    // single-product sale out of being edited.
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.endsWith('/items')) return { ok: false, json: async () => ({}) } as Response;
        if (url.endsWith('/costs')) return { ok: true, json: async () => ({ items: [] }) } as Response;
        return { ok: true, json: async () => RECORD } as Response;
      })
    );
    renderModal();

    await waitFor(() => expect(screen.getByPlaceholderText('1')).not.toBeDisabled());
    expect(screen.queryByText(/ใบขายนี้มีสินค้า/)).not.toBeInTheDocument();
  });
});

/**
 * Saving a sale is two requests: the record, then its costs
 * (PUT /api/admin/sales/[id]/costs/sync). The second one used to be fired and
 * forgotten — the modal said "saved" whatever it answered, so a refused or
 * lost cost write left every margin built on it wrong with nobody told.
 */
describe('SalesRecordEditModal — saving the costs', () => {
  const alertSpy = vi.fn();

  /** The record loads and saves; the cost sync answers with `costs`. */
  function installSaveFetch(costs: { ok: boolean; status: number; body?: unknown } | 'network-error') {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/costs/sync')) {
        if (costs === 'network-error') throw new TypeError('Failed to fetch');
        return { ok: costs.ok, status: costs.status, json: async () => costs.body ?? {} } as Response;
      }
      if (url.endsWith('/items')) {
        return { ok: true, json: async () => ({ items: [MULTI_LINE_ITEMS[1]] }) } as Response;
      }
      if (url.endsWith('/costs')) {
        return { ok: true, json: async () => ({ items: [] }) } as Response;
      }
      if (init?.method === 'PUT') {
        return { ok: true, status: 200, json: async () => RECORD } as Response;
      }
      return { ok: true, json: async () => RECORD } as Response;
    });
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  async function save(onSaveSuccess = vi.fn()) {
    render(
      <SalesRecordEditModal editingId="rec-multi" onClose={vi.fn()} onSaveSuccess={onSaveSuccess} {...LOOKUPS} />
    );
    await screen.findByDisplayValue('Scale B');
    fireEvent.click(screen.getByRole('button', { name: 'บันทึกข้อมูล' }));
    await waitFor(() => expect(onSaveSuccess).toHaveBeenCalled());
    return onSaveSuccess;
  }

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('alert', alertSpy);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('says nothing extra when the costs save too', async () => {
    const fetchMock = installSaveFetch({ ok: true, status: 200 });
    await save();
    expect(fetchMock.mock.calls.some(([u]) => String(u).endsWith('/costs/sync'))).toBe(true);
    expect(alertSpy).not.toHaveBeenCalled();
  });

  it('says the sale saved but its costs did not, with the server\'s reason', async () => {
    installSaveFetch({ ok: false, status: 400, body: { error: 'ต้นทุนนี้แยกตามสินค้าไม่ได้' } });
    await save();
    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(alertSpy.mock.calls[0][0]).toContain('บันทึกรายการขายแล้ว แต่บันทึกต้นทุนไม่สำเร็จ');
    expect(alertSpy.mock.calls[0][0]).toContain('ต้นทุนนี้แยกตามสินค้าไม่ได้');
  });

  it('names an expired session in Thai', async () => {
    installSaveFetch({ ok: false, status: 401, body: { error: 'Unauthorized' } });
    await save();
    expect(alertSpy.mock.calls[0][0]).toContain('เซสชันหมดอายุ');
    expect(alertSpy.mock.calls[0][0]).not.toContain('Unauthorized');
  });

  it('reports a cost request that never reached the server', async () => {
    installSaveFetch('network-error');
    await save();
    expect(alertSpy.mock.calls[0][0]).toContain('บันทึกต้นทุนไม่สำเร็จ');
  });

  it('still closes the form — for a new sale, saving again would create a second one', async () => {
    installSaveFetch({ ok: false, status: 500 });
    const onSaveSuccess = await save();
    expect(onSaveSuccess).toHaveBeenCalledTimes(1);
  });
});

/**
 * A sale an invoice made belongs to the invoice (the CRM alerts page opens this
 * same form): what the accounting module owns is locked and said so, what it
 * does not own (costs, delivery note, note, serials) stays — and a cost-only
 * save is not blocked by the PO number or the warranty dates the invoice's sale
 * never carried.
 */
describe('SalesRecordEditModal — a sale an accounting document made', () => {
  const alertSpy = vi.fn();
  // The invoice made it: no PO typed on the sale, no warranty dates on the sale itself.
  const LINKED = {
    ...RECORD,
    id: 'rec-inv',
    poRef: '',
    invoiceRef: 'INV-2026-0007',
    receiptRef: 'RC-1',
    warrantyStartDate: null,
    warrantyEndDate: null,
    accountingDoc: { id: 'inv-1', docType: 'INV', docNo: 'INV-2026-0007' },
  };

  function install(record: unknown = LINKED, items: unknown[] = [MULTI_LINE_ITEMS[1]]) {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/costs/sync')) return { ok: true, status: 200, json: async () => ({}) } as Response;
      if (url.endsWith('/items')) return { ok: true, json: async () => ({ items }) } as Response;
      if (url.endsWith('/costs')) return { ok: true, json: async () => ({ items: [] }) } as Response;
      if (init?.method === 'PUT') return { ok: true, status: 200, json: async () => record } as Response;
      return { ok: true, json: async () => record } as Response;
    });
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }
  const open = (onSaveSuccess = vi.fn()) =>
    render(<SalesRecordEditModal editingId="rec-inv" onClose={vi.fn()} onSaveSuccess={onSaveSuccess} {...LOOKUPS} />);

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('alert', alertSpy);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('says where the sale came from and what is still editable, with a link to the document', async () => {
    install();
    open();
    const banner = await screen.findByTestId('sale-accounting-lock');
    expect(banner.textContent).toContain('ยอดขายนี้มาจากใบแจ้งหนี้ INV-2026-0007');
    expect(banner.textContent).toContain('แก้ได้ที่ระบบบัญชีเท่านั้น — ที่นี่แก้ได้เฉพาะ ต้นทุน หมายเหตุ เลขใบส่งของ การรับประกัน และ Serial');
    expect(screen.getByRole('link', { name: 'เปิดใบแจ้งหนี้' })).toHaveAttribute('href', '/accounting/invoices/inv-1');
  });

  it('locks what the invoice owns and leaves costs, delivery note and serials editable', async () => {
    install();
    open();
    await screen.findByTestId('sale-accounting-lock');
    expect(screen.getByLabelText(/ขายเครื่อง/)).toBeDisabled();
    expect(screen.getByLabelText(/ขายงาน Service/)).toBeDisabled();
    expect(screen.getByDisplayValue('Scale B')).toBeDisabled(); // ชื่อสินค้าที่แสดง
    expect(screen.getByPlaceholderText('1')).toBeDisabled(); // จำนวน
    expect(screen.getByDisplayValue('50,000')).toBeDisabled(); // ราคาต่อหน่วย
    expect(screen.getByDisplayValue('80,000')).toBeDisabled(); // ยอดรวม
    expect(screen.getByPlaceholderText('เลขที่ใบ PO')).toBeDisabled();
    expect(screen.getByPlaceholderText('เลขที่ใบ Invoice')).toBeDisabled();
    expect(screen.getByPlaceholderText('เลขที่ใบเสร็จ')).toBeDisabled();
    expect(screen.getByRole('button', { name: /สมชาย/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: /คุณเอ/ })).toBeDisabled();

    expect(screen.getByPlaceholderText('เลขที่ใบส่งสินค้า')).not.toBeDisabled();
    expect(screen.getByPlaceholderText('เลขที่ใบเสนอราคา')).not.toBeDisabled();
    expect(screen.getByRole('button', { name: /เปิด ตัวช่วยคำนวณต้นทุน/ })).not.toBeDisabled();
    expect(screen.getAllByPlaceholderText('Serial Number...')[0]).not.toBeDisabled();
  });

  it('saves a cost-only edit: the empty PO and the warranty dates it never had do not stop it', async () => {
    const fetchMock = install();
    const onSaveSuccess = vi.fn();
    open(onSaveSuccess);
    await screen.findByTestId('sale-accounting-lock');
    fireEvent.click(screen.getByRole('button', { name: 'บันทึกข้อมูล' }));
    await waitFor(() => expect(onSaveSuccess).toHaveBeenCalled());
    expect(alertSpy).not.toHaveBeenCalled();
    expect(fetchMock.mock.calls.some(([u, i]) => String(u) === '/api/admin/sales/rec-inv' && (i as RequestInit)?.method === 'PUT')).toBe(true);
  });

  it('does not show the multi-line banner on top of it', async () => {
    install(LINKED, MULTI_LINE_ITEMS);
    open();
    await screen.findByTestId('sale-accounting-lock');
    expect(screen.queryByText(/ใบขายนี้มีสินค้า/)).not.toBeInTheDocument();
    expect(screen.getByPlaceholderText('1')).toBeDisabled();
  });

  it('leaves a sale no document made alone — no banner, nothing locked, the PO still required', async () => {
    install({ ...LINKED, poRef: '', accountingDoc: null });
    open();
    expect(await screen.findByDisplayValue('Scale B')).not.toBeDisabled();
    expect(screen.queryByTestId('sale-accounting-lock')).not.toBeInTheDocument();
    expect(screen.getByPlaceholderText('เลขที่ใบ PO')).not.toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'บันทึกข้อมูล' }));
    await waitFor(() => expect(alertSpy).toHaveBeenCalledWith('กรุณากรอกข้อมูลที่จำเป็นให้ครบถ้วน'));
  });
});

/**
 * Opened from /crm/alerts and /crm/tasks the dialog is handed no lists: it
 * fetches customers, companies, products and salespeople itself, and the record
 * and its costs. Each of those used to be put into state without a look at the
 * status — an error body was `.map`ped and the page crashed — and a record
 * that could not be loaded left an EMPTY form (or, with only its costs missing,
 * a form whose save then deleted every stored cost).
 */
describe('SalesRecordEditModal — opened with no lists', () => {
  const NOTICE = 'โหลดรายชื่อบางส่วนไม่สำเร็จ ตัวเลือกในช่องค้นหาอาจไม่ครบ';
  const PANEL = 'โหลดรายการขายไม่สำเร็จ กรุณาลองใหม่';
  const COST_ROW = { id: 'ci-1', costType: 'transport', label: 'ค่ารถไปส่ง', amount: '500.00', note: '' };

  type ListName = 'customers' | 'companies' | 'products' | 'salespeople';
  const LIST_URLS: Record<ListName, string> = {
    customers: '/api/customers?fields=list',
    companies: '/api/companies',
    products: '/api/products',
    salespeople: '/api/salespeople',
  };
  type Mode = 'ok' | 'error-body' | 'http-500' | 'network';
  type RecordMode = 'ok' | 'http-500' | 'network';
  type CostsMode = 'ok' | 'http-500' | 'network' | 'no-items';

  const state = {
    lists: {} as Record<ListName, Mode>,
    record: 'ok' as RecordMode,
    costs: 'ok' as CostsMode,
    costRows: [] as unknown[],
    // Per sale id, when a test needs two different sales.
    records: {} as Record<string, unknown>,
    costRowsOf: {} as Record<string, unknown[]>,
    gate: null as null | { id: string; promise: Promise<void> },
  };
  let fetchMock: ReturnType<typeof vi.fn>;
  const alertSpy = vi.fn();

  const reply = (body: unknown, ok = true, status = 200) => ({ ok, status, json: async () => body }) as Response;

  function installFetch() {
    fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      const list = (Object.keys(LIST_URLS) as ListName[]).find((n) => LIST_URLS[n] === url);
      if (list) {
        const mode = state.lists[list];
        if (mode === 'network') throw new TypeError('Failed to fetch');
        if (mode === 'http-500') return reply({ error: 'boom' }, false, 500);
        if (mode === 'error-body') return reply({ error: 'Unauthorized' });
        return reply(list === 'salespeople' ? { salespeople: LOOKUPS.salespeople } : LOOKUPS[list]);
      }
      const m = /^\/api\/admin\/sales\/([^/]+)(\/costs\/sync|\/costs|\/items)?$/.exec(url);
      if (!m) throw new Error(`unexpected request: ${url}`);
      const [, id, tail] = m;
      if (state.gate && state.gate.id === id && !tail) await state.gate.promise;
      if (tail === '/costs/sync') return reply({ success: true, items: [] });
      if (tail === '/items') return reply({ items: [MULTI_LINE_ITEMS[1]] });
      if (tail === '/costs') {
        if (state.costs === 'network') throw new TypeError('Failed to fetch');
        if (state.costs === 'http-500') return reply({ error: 'boom' }, false, 500);
        if (state.costs === 'no-items') return reply({ error: 'Unauthorized' });
        return reply({ items: state.costRowsOf[id] ?? state.costRows });
      }
      if (init?.method === 'PUT') return reply(RECORD);
      if (state.record === 'network') throw new TypeError('Failed to fetch');
      if (state.record === 'http-500') return reply({ error: 'boom' }, false, 500);
      return reply(state.records[id] ?? RECORD);
    });
    vi.stubGlobal('fetch', fetchMock);
  }

  const asked = (url: string) => fetchMock.mock.calls.filter(([u]) => u === url).length;
  const sent = (suffix: string) =>
    fetchMock.mock.calls.filter(([u, i]) => String(u).endsWith(suffix) && (i as RequestInit | undefined)?.method === 'PUT');

  function open(props: Partial<React.ComponentProps<typeof SalesRecordEditModal>> = {}) {
    return render(<SalesRecordEditModal editingId="rec-multi" onClose={vi.fn()} onSaveSuccess={vi.fn()} {...props} />);
  }
  const deliveryBox = () => screen.getByPlaceholderText('เลขที่ใบส่งสินค้า') as HTMLInputElement;

  beforeEach(() => {
    vi.clearAllMocks();
    state.lists = { customers: 'ok', companies: 'ok', products: 'ok', salespeople: 'ok' };
    state.record = 'ok';
    state.costs = 'ok';
    state.costRows = [];
    state.records = {};
    state.costRowsOf = {};
    state.gate = null;
    installFetch();
    vi.stubGlobal('alert', alertSpy);
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe('its lists', () => {
    it('loads them all and shows no notice', async () => {
      open();
      expect(await screen.findByRole('button', { name: /สมชาย/ })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /คุณเอ/ })).toBeInTheDocument();
      expect(screen.queryByRole('alert')).toBeNull();
    });

    it.each([
      ['customers', 'an error body with status 200', 'error-body'],
      ['customers', 'a failing status', 'http-500'],
      ['customers', 'a network error', 'network'],
      ['companies', 'an error body with status 200', 'error-body'],
      ['companies', 'a failing status', 'http-500'],
      ['products', 'an error body with status 200', 'error-body'],
      ['products', 'a network error', 'network'],
      ['salespeople', 'an error body with status 200', 'error-body'],
      ['salespeople', 'a failing status', 'http-500'],
      ['salespeople', 'a network error', 'network'],
    ] as const)('%s answering %s does not crash the page — a red notice appears, the form is still there', async (name, _what, mode) => {
      state.lists[name] = mode;
      open();
      const notice = await screen.findByRole('alert');
      expect(notice).toHaveTextContent(NOTICE);
      expect(screen.getByRole('button', { name: 'ลองใหม่' })).toHaveAttribute('type', 'button');
      // The record itself is on the form, and it can be saved.
      expect(await screen.findByDisplayValue('Scale B')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'บันทึกข้อมูล' })).toBeInTheDocument();
    });

    it('one list failing leaves the others in place', async () => {
      state.lists.customers = 'http-500';
      open();
      await screen.findByRole('alert');
      // The salespeople arrived: the record's salesperson is named. The customers did not.
      expect(screen.getByRole('button', { name: /สมชาย/ })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'เลือกลูกค้า...' })).toBeInTheDocument();
    });

    it('ลองใหม่ asks only for the missing lists — not the record — keeps what was typed, and the notice goes', async () => {
      state.lists.customers = 'network';
      open();
      await screen.findByRole('alert');
      expect(asked('/api/admin/sales/rec-multi')).toBe(1);

      fireEvent.change(deliveryBox(), { target: { value: 'DO-5' } });
      state.lists.customers = 'ok';
      fireEvent.click(screen.getByRole('button', { name: 'ลองใหม่' }));

      await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
      expect(asked(LIST_URLS.customers)).toBe(2);
      expect([asked(LIST_URLS.companies), asked(LIST_URLS.products), asked(LIST_URLS.salespeople)]).toEqual([1, 1, 1]);
      // The record, its costs and its lines were not asked for again.
      expect(asked('/api/admin/sales/rec-multi')).toBe(1);
      expect(asked('/api/admin/sales/rec-multi/costs')).toBe(1);
      expect(deliveryBox().value).toBe('DO-5');
      expect(screen.getByRole('button', { name: /คุณเอ/ })).toBeInTheDocument();
    });

    it('keeps the notice, and the typing, when the retry fails again', async () => {
      state.lists.products = 'error-body';
      open();
      await screen.findByRole('alert');
      fireEvent.change(deliveryBox(), { target: { value: 'DO-6' } });
      fireEvent.click(screen.getByRole('button', { name: 'ลองใหม่' }));
      await waitFor(() => expect(asked(LIST_URLS.products)).toBe(2));
      expect(screen.getByRole('alert')).toHaveTextContent(NOTICE);
      expect(deliveryBox().value).toBe('DO-6');
    });

    it('fetches no list it was handed', async () => {
      open({ ...LOOKUPS });
      expect(await screen.findByDisplayValue('Scale B')).toBeInTheDocument();
      expect(Object.values(LIST_URLS).some((u) => asked(u) > 0)).toBe(false);
      expect(screen.queryByRole('alert')).toBeNull();
    });
  });

  describe('its record', () => {
    it('shows the record, its costs and no panel when everything loads', async () => {
      state.costRows = [COST_ROW];
      open();
      expect(await screen.findByDisplayValue('Scale B')).toBeInTheDocument();
      expect(screen.getByDisplayValue('ค่ารถไปส่ง')).toBeInTheDocument();
      expect(screen.queryByText(PANEL)).toBeNull();
    });

    it.each([
      ['the sale answering a failing status', { record: 'http-500' }],
      ['the sale not reaching the server', { record: 'network' }],
      ['its costs answering a failing status', { costs: 'http-500' }],
      ['its costs not reaching the server', { costs: 'network' }],
      ['its costs answering with no items array', { costs: 'no-items' }],
    ] as const)('%s: a panel stands in place of the form — no save anywhere, and no save request', async (_what, fail) => {
      Object.assign(state, fail);
      const onClose = vi.fn();
      open({ onClose });

      const panel = await screen.findByRole('alert');
      expect(panel).toHaveTextContent(PANEL);
      expect(screen.getByRole('button', { name: 'ลองใหม่' })).toHaveAttribute('type', 'button');
      // No form to type into, nothing to save with.
      expect(screen.queryByRole('button', { name: 'บันทึกข้อมูล' })).toBeNull();
      expect(screen.queryByPlaceholderText('เลขที่ใบ PO')).toBeNull();
      expect(screen.queryByDisplayValue('Scale B')).toBeNull();
      expect(sent('/costs/sync')).toHaveLength(0);
      expect(sent('/api/admin/sales/rec-multi')).toHaveLength(0);

      // The dialog can still be closed.
      fireEvent.click(screen.getByRole('button', { name: 'ปิด' }));
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('keeps the list notice out of the panel — only one ลองใหม่ at a time', async () => {
      state.record = 'http-500';
      state.lists.customers = 'http-500';
      open();
      await screen.findByText(PANEL);
      expect(screen.getAllByRole('button', { name: 'ลองใหม่' })).toHaveLength(1);
    });

    it('ลองใหม่ loads the record again, and the form takes the panel\'s place', async () => {
      state.costs = 'http-500';
      open();
      await screen.findByText(PANEL);
      const before = asked('/api/admin/sales/rec-multi/costs');

      state.costs = 'ok';
      state.costRows = [COST_ROW];
      fireEvent.click(screen.getByRole('button', { name: 'ลองใหม่' }));

      expect(await screen.findByDisplayValue('Scale B')).toBeInTheDocument();
      expect(screen.queryByText(PANEL)).toBeNull();
      expect(asked('/api/admin/sales/rec-multi/costs')).toBe(before + 1);
      expect(screen.getByDisplayValue('ค่ารถไปส่ง')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'บันทึกข้อมูล' })).toBeInTheDocument();
    });

    it('says so again when the retry fails too', async () => {
      state.record = 'http-500';
      open();
      await screen.findByText(PANEL);
      fireEvent.click(screen.getByRole('button', { name: 'ลองใหม่' }));
      await waitFor(() => expect(asked('/api/admin/sales/rec-multi')).toBe(2));
      expect(await screen.findByText(PANEL)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'บันทึกข้อมูล' })).toBeNull();
    });

    it('ignores an answer that arrives after the dialog moved to another sale', async () => {
      let release: () => void = () => {};
      state.gate = { id: 'rec-a', promise: new Promise<void>((r) => { release = r; }) };
      state.records['rec-a'] = { ...RECORD, id: 'rec-a', productName: 'Sale A' };
      state.records['rec-b'] = { ...RECORD, id: 'rec-b', productName: 'Sale B' };
      const { rerender } = open({ editingId: 'rec-a', ...LOOKUPS });

      // A is still on its way when the dialog moves to B.
      rerender(<SalesRecordEditModal editingId="rec-b" onClose={vi.fn()} onSaveSuccess={vi.fn()} {...LOOKUPS} />);
      expect(await screen.findByDisplayValue('Sale B')).toBeInTheDocument();

      release();
      await waitFor(() => expect(asked('/api/admin/sales/rec-a/costs')).toBeLessThanOrEqual(1));
      await new Promise((r) => setTimeout(r, 20));
      expect(screen.getByDisplayValue('Sale B')).toBeInTheDocument();
      expect(screen.queryByDisplayValue('Sale A')).toBeNull();
    });

    it('does not carry one sale\'s costs over to another that has none', async () => {
      state.records['rec-a'] = { ...RECORD, id: 'rec-a', productName: 'Sale A' };
      state.records['rec-b'] = { ...RECORD, id: 'rec-b', productName: 'Sale B' };
      state.costRowsOf['rec-a'] = [COST_ROW];
      state.costRowsOf['rec-b'] = [];
      const { rerender } = open({ editingId: 'rec-a', ...LOOKUPS });
      expect(await screen.findByDisplayValue('ค่ารถไปส่ง')).toBeInTheDocument();

      rerender(<SalesRecordEditModal editingId="rec-b" onClose={vi.fn()} onSaveSuccess={vi.fn()} {...LOOKUPS} />);
      expect(await screen.findByDisplayValue('Sale B')).toBeInTheDocument();
      expect(screen.queryByDisplayValue('ค่ารถไปส่ง')).toBeNull();

      // Saving B sends B's own (empty) cost sheet, not A's.
      fireEvent.click(screen.getByRole('button', { name: 'บันทึกข้อมูล' }));
      await waitFor(() => expect(sent('/costs/sync')).toHaveLength(1));
      expect(JSON.parse(String((sent('/costs/sync')[0][1] as RequestInit).body))).toEqual([]);
    });
  });

  // PUT refuses qty 0 for a hand-typed sale; a debit note's sale has 0 (value added, no units).
  describe('its quantity', () => {
    const INV_DOC = { id: 'inv-1', docType: 'INV', docNo: 'INV-2026-0007' };
    const LOCKED = { ...RECORD, id: 'rec-inv', poRef: '', warrantyStartDate: null, warrantyEndDate: null, accountingDoc: INV_DOC };
    const MACHINES = [
      { id: 'e1', serialNumber: 'SN-1', productId: 'p-b', productName: 'Scale B' },
      { id: 'e2', serialNumber: 'SN-2', productId: 'p-b', productName: 'Scale B' },
    ];
    const qtyBox = () => screen.getByPlaceholderText('1') as HTMLInputElement;
    const putBody = (id: string) => {
      const call = fetchMock.mock.calls.find(([u, i]) => u === `/api/admin/sales/${id}` && (i as RequestInit | undefined)?.method === 'PUT');
      return JSON.parse(String((call![1] as RequestInit).body)) as Record<string, unknown>;
    };
    async function saveSale(id: string, sale: unknown) {
      state.records[id] = sale;
      const onSaveSuccess = vi.fn();
      open({ editingId: id, onSaveSuccess, ...LOOKUPS });
      await screen.findByDisplayValue('Scale B');
      fireEvent.click(screen.getByRole('button', { name: 'บันทึกข้อมูล' }));
      await waitFor(() => expect(onSaveSuccess).toHaveBeenCalled());
      return putBody(id);
    }

    it('shows a debit note\'s stored 0, not 1, and leaves qty out of its save', async () => {
      const debit = { ...LOCKED, id: 'rec-dn', qty: 0, unitPrice: 1000, totalAmount: 1000, accountingDoc: { id: 'dn-1', docType: 'DN', docNo: 'DN2026110001' } };
      state.records['rec-dn'] = debit;
      open({ editingId: 'rec-dn', ...LOOKUPS });
      await screen.findByDisplayValue('Scale B');
      expect(qtyBox().value).toBe('');

      fireEvent.click(screen.getByRole('button', { name: 'บันทึกข้อมูล' }));
      await waitFor(() => expect(sent('/api/admin/sales/rec-dn')).toHaveLength(1));
      const body = putBody('rec-dn');
      expect('qty' in body).toBe(false);
      expect(body.totalAmount).toBe(1000);
    });

    it('leaves qty out of a locked sale\'s save and sends its machines\' ids and serials as before', async () => {
      const body = await saveSale('rec-inv', { ...LOCKED, qty: 2, equipments: MACHINES });
      expect('qty' in body).toBe(false);
      expect(body.equipments).toEqual([{ id: 'e1', serialNumber: 'SN-1' }, { id: 'e2', serialNumber: 'SN-2' }]);
      expect(body.serialNumbers).toEqual(['SN-1', 'SN-2']);
    });

    it('still trims the machines to the stored quantity when the quantity itself is left out', async () => {
      const body = await saveSale('rec-inv', { ...LOCKED, qty: 1, equipments: MACHINES });
      expect('qty' in body).toBe(false);
      expect(body.equipments).toEqual([{ id: 'e1', serialNumber: 'SN-1' }]);
      expect(body.serialNumbers).toEqual(['SN-1']);
    });

    it('sends the quantity of a sale no document made, as before', async () => {
      const body = await saveSale('rec-hand', { ...RECORD, id: 'rec-hand', qty: 2, equipments: MACHINES });
      expect(body.qty).toBe(2);
      expect(body.equipments).toEqual([{ id: 'e1', serialNumber: 'SN-1' }, { id: 'e2', serialNumber: 'SN-2' }]);
    });

    it('shows a hand-typed sale with no quantity at all as 1', async () => {
      state.records['rec-hand'] = { ...RECORD, id: 'rec-hand', qty: undefined };
      open({ editingId: 'rec-hand', ...LOOKUPS });
      await screen.findByDisplayValue('Scale B');
      expect(qtyBox().value).toBe('1');
    });
  });
});
