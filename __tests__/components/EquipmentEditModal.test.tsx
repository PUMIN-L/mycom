import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import EquipmentEditModal from '@/app/components/modals/EquipmentEditModal';

/**
 * The dialog opened from /crm/alerts and /crm/tasks has no lists handed to it,
 * so it fetches customers, companies and products itself. It used to put
 * whatever JSON came back into state without looking at the status: an error
 * body `{ error }` was then `.map`ped and the whole page crashed.
 */

const LISTS = {
  customers: [{ id: 'c-1', name: 'คุณเอ', companyId: 'co-1' }],
  companies: [{ id: 'co-1', name: 'บริษัท เอ จำกัด' }],
  products: [{ id: 'p-1', title_th: 'เครื่องชั่ง A', title_en: 'Scale A' }],
};
type ListName = keyof typeof LISTS;
const URLS: Record<ListName, string> = {
  customers: '/api/customers?fields=list',
  companies: '/api/companies',
  products: '/api/products',
};
const NOTICE = 'โหลดรายชื่อบางส่วนไม่สำเร็จ ตัวเลือกในช่องค้นหาอาจไม่ครบ';

/** How each list answers right now — a test changes it to let a retry succeed. */
type Mode = 'ok' | 'error-body' | 'http-500' | 'network' | 'object';
let modes: Record<ListName, Mode>;
let fetchMock: ReturnType<typeof vi.fn>;

function installFetch() {
  fetchMock = vi.fn(async (url: string) => {
    const name = (Object.keys(URLS) as ListName[]).find((n) => URLS[n] === url);
    if (!name) throw new Error(`unexpected request: ${url}`);
    const mode = modes[name];
    if (mode === 'network') throw new TypeError('Failed to fetch');
    if (mode === 'http-500') return { ok: false, status: 500, json: async () => ({ error: 'boom' }) } as Response;
    if (mode === 'error-body') return { ok: true, status: 200, json: async () => ({ error: 'Unauthorized' }) } as Response;
    if (mode === 'object') return { ok: true, status: 200, json: async () => ({ [name]: LISTS[name] }) } as Response;
    return { ok: true, status: 200, json: async () => LISTS[name] } as Response;
  });
  vi.stubGlobal('fetch', fetchMock);
}

const asked = (name: ListName) => fetchMock.mock.calls.filter(([u]) => u === URLS[name]).length;

function renderModal(props: Partial<React.ComponentProps<typeof EquipmentEditModal>> = {}) {
  return render(
    <EquipmentEditModal
      initialData={{ id: 'eq-1', customerId: 'c-1', productId: 'p-1', serialNumber: 'SN-1' }}
      onClose={vi.fn()}
      onSaveSuccess={vi.fn()}
      {...props}
    />
  );
}

const noticeText = () => screen.queryByText(NOTICE);
const serialBox = () => screen.getByPlaceholderText('หมายเลขเครื่อง') as HTMLInputElement;

beforeEach(() => {
  modes = { customers: 'ok', companies: 'ok', products: 'ok' };
  installFetch();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('EquipmentEditModal — its lists', () => {
  it('loads all three and shows no notice', async () => {
    renderModal({ initialData: {} });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    fireEvent.click(await screen.findByRole('button', { name: 'เลือกลูกค้า...' }));
    expect(await screen.findByText('คุณเอ')).toBeInTheDocument();
    expect(noticeText()).toBeNull();
  });

  it('takes the products from an object answer as well', async () => {
    modes.products = 'object';
    renderModal({ initialData: {} });
    fireEvent.click(await screen.findByRole('button', { name: 'เลือกสินค้า...' }));
    expect(await screen.findByText('เครื่องชั่ง A')).toBeInTheDocument();
    expect(noticeText()).toBeNull();
  });

  it('does not fetch a list it was handed, and says nothing', async () => {
    renderModal({ customers: LISTS.customers, companies: LISTS.companies, products: LISTS.products });
    expect(await screen.findByText('แก้ไขอุปกรณ์')).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(noticeText()).toBeNull();
  });

  it.each([
    ['customers', 'an error body with status 200', 'error-body'],
    ['customers', 'a failing status', 'http-500'],
    ['customers', 'a network error', 'network'],
    ['companies', 'an error body with status 200', 'error-body'],
    ['companies', 'a failing status', 'http-500'],
    ['companies', 'a network error', 'network'],
    ['products', 'an error body with status 200', 'error-body'],
    ['products', 'a failing status', 'http-500'],
    ['products', 'a network error', 'network'],
  ] as const)('%s answering %s does not crash the page — a red notice appears instead', async (name, _what, mode) => {
    modes[name] = mode;
    renderModal();
    const notice = await screen.findByRole('alert');
    expect(notice).toHaveTextContent(NOTICE);
    expect(screen.getByRole('button', { name: 'ลองใหม่' })).toHaveAttribute('type', 'button');
    // The form is still there and usable.
    expect(screen.getByText('แก้ไขอุปกรณ์')).toBeInTheDocument();
    expect(serialBox().value).toBe('SN-1');
  });

  it('one list failing leaves the others in place', async () => {
    modes.customers = 'http-500';
    renderModal({ initialData: {} });
    await screen.findByRole('alert');

    // The products arrived and fill their dropdown ...
    fireEvent.click(screen.getByRole('button', { name: 'เลือกสินค้า...' }));
    expect(await screen.findByText('เครื่องชั่ง A')).toBeInTheDocument();
    fireEvent.click(screen.getByText('เครื่องชั่ง A'));
    // ... and the customers' dropdown is simply empty.
    fireEvent.click(screen.getByRole('button', { name: 'เลือกลูกค้า...' }));
    expect(await screen.findByText('ไม่พบข้อมูลที่ค้นหา')).toBeInTheDocument();
  });

  it('ลองใหม่ asks only for the lists still missing, keeps what was typed, and the notice goes', async () => {
    modes.customers = 'network';
    renderModal({ initialData: {} });
    await screen.findByRole('alert');
    expect([asked('customers'), asked('companies'), asked('products')]).toEqual([1, 1, 1]);

    fireEvent.change(serialBox(), { target: { value: 'SN-777' } });
    modes.customers = 'ok';
    fireEvent.click(screen.getByRole('button', { name: 'ลองใหม่' }));

    await waitFor(() => expect(noticeText()).toBeNull());
    expect([asked('customers'), asked('companies'), asked('products')]).toEqual([2, 1, 1]);
    expect(serialBox().value).toBe('SN-777');
    // The list that came with the retry is in its dropdown.
    fireEvent.click(screen.getByRole('button', { name: 'เลือกลูกค้า...' }));
    expect(await screen.findByText('คุณเอ')).toBeInTheDocument();
  });

  it('keeps the notice when the retry fails again, and the typing too', async () => {
    modes.companies = 'error-body';
    renderModal({ initialData: {} });
    await screen.findByRole('alert');
    fireEvent.change(serialBox(), { target: { value: 'SN-9' } });

    fireEvent.click(screen.getByRole('button', { name: 'ลองใหม่' }));
    await waitFor(() => expect(asked('companies')).toBe(2));

    expect(screen.getByRole('alert')).toHaveTextContent(NOTICE);
    expect(serialBox().value).toBe('SN-9');
    expect(asked('customers')).toBe(1);
  });

  it('asks for several missing lists on one retry, and clears the notice only when every one is in', async () => {
    modes.customers = 'http-500';
    modes.products = 'http-500';
    renderModal({ initialData: {} });
    await screen.findByRole('alert');

    modes.customers = 'ok'; // products still down
    fireEvent.click(screen.getByRole('button', { name: 'ลองใหม่' }));
    await waitFor(() => expect(asked('products')).toBe(2));
    expect(screen.getByRole('alert')).toBeInTheDocument();

    modes.products = 'ok';
    fireEvent.click(screen.getByRole('button', { name: 'ลองใหม่' }));
    await waitFor(() => expect(noticeText()).toBeNull());
    expect([asked('customers'), asked('companies'), asked('products')]).toEqual([2, 1, 3]);
  });
});

describe('EquipmentEditModal — a machine with no catalog product', () => {
  it.each(['', '_custom'])('saves (productId %j) keeping its name, source and alert switch', async (productId) => {
    const onSaveSuccess = vi.fn();
    const posted: Record<string, unknown>[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === 'PUT') posted.push(JSON.parse(String(init.body)));
      return { ok: true, status: 200, json: async () => [] } as Response;
    }));
    const { container } = renderModal({
      initialData: {
        id: 'eq-1', customerId: 'c-1', productId, productName: 'ปั๊มเก่า', serialNumber: '',
        ownershipSource: 'customer_owned', warrantyAlertEnabled: 0 as unknown as boolean,
      },
      onSaveSuccess,
    });
    fireEvent.submit(container.querySelector('form')!);
    await waitFor(() => expect(onSaveSuccess).toHaveBeenCalled());
    expect(posted[0]).toMatchObject({
      productId: '', productName: 'ปั๊มเก่า', ownershipSource: 'customer_owned', warrantyAlertEnabled: false,
    });
    expect(screen.queryByText('กรุณาเลือกสินค้า')).toBeNull();
  });
});
