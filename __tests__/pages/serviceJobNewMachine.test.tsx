import { render, screen, fireEvent, waitFor, within, act, configure } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import ServiceJobPage from '@/app/service-job/page';

/**
 * ใบงานบริการ — "+ เครื่องใหม่": a machine the customer did not buy from us, not
 * yet in the register, added from the sheet itself and kept in the customer's
 * history (POST /api/admin/equipments).
 */

configure({ asyncUtilTimeout: 5_000 });
vi.setConfig({ testTimeout: 30_000 });

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => '/service-job',
  useSearchParams: () => new URLSearchParams(),
  notFound: vi.fn(),
  redirect: vi.fn(),
}));
vi.mock('@/app/context/AuthContext', () => ({
  useAuth: () => ({ isLoggedIn: true, isLoading: false }),
}));
vi.mock('@/app/quotation/paperPdf', () => ({ paperToPdf: async () => ({ save: () => {} }) }));

const COMPANY = { id: 'co-1', name: 'บจก. ตัวอย่าง' };
const CONTACT = { id: 'cust-1', companyId: 'co-1', name: 'คุณสมชาย', phone: '081-111-2222' };
const SECOND = { id: 'cust-2', companyId: 'co-1', name: 'คุณสมหญิง', phone: '081-333-4444' };
const MACHINE = { id: 'eq-1', customerId: 'cust-1', productName: 'เครื่องชั่ง XYZ', serialNumber: 'SN-001' };
const CREATED = { id: 'eq-new', customerId: 'cust-1', productName: 'ปั๊มเก่า', serialNumber: 'AB-9' };

const DROPDOWN = 'เลือกเครื่องเพื่อเพิ่มลงในใบ...';
const NEW_BUTTON = '+ เครื่องใหม่ (ไม่ได้ซื้อจากเรา)';
const ADDED_TOAST = /เพิ่มเครื่องลงในใบ และเก็บไว้ในประวัติลูกค้าแล้ว/;

type Res = { ok: boolean; json: () => Promise<unknown> };
const ok = (body: unknown): Res => ({ ok: true, json: async () => body });

let equipmentList: unknown[] = [MACHINE];
let serialMatches: unknown[] = [];
let lookupFails = false;
let lookupGate: Promise<void> | null = null;
/** Holds the register's answer back, or makes it fail. */
let listGate: Promise<void> | null = null;
let listFails = false;
let postAnswer: () => Promise<Res> = async () => ok(CREATED);
let reopenedJob: Record<string, unknown> | null = null;
let posts: { url: string; body: Record<string, unknown> }[] = [];
let lookups: string[] = [];

function mockFetch() {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/companies') return ok([COMPANY]);
      if (url === '/api/customers?fields=list') return ok([CONTACT, SECOND]);
      if (url.startsWith('/api/admin/equipments/serial-check')) {
        lookups.push(url);
        await lookupGate;
        if (lookupFails) throw new TypeError('Failed to fetch');
        return ok({ matches: serialMatches });
      }
      if (url === '/api/admin/equipments' && init?.method === 'POST') {
        posts.push({ url, body: JSON.parse(String(init.body)) });
        return postAnswer();
      }
      if (url === '/api/admin/equipments') {
        await listGate;
        if (listFails) throw new TypeError('Failed to fetch');
        return ok(equipmentList);
      }
      if (url.startsWith('/api/service-jobs/next-no')) return ok({ jobNo: '120926-30' });
      if (url.startsWith('/api/service-jobs/') && !init) return ok(reopenedJob);
      return ok([]);
    })
  );
}

beforeEach(() => {
  equipmentList = [MACHINE];
  serialMatches = [];
  lookupFails = false;
  lookupGate = null;
  listGate = null;
  listFails = false;
  postAnswer = async () => ok(CREATED);
  reopenedJob = null;
  posts = [];
  lookups = [];
  window.history.replaceState({}, '', '/service-job');
  mockFetch();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const literal = (text: string) => new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
function pick(placeholder: string, option: string) {
  fireEvent.click(screen.getByRole('button', { name: literal(placeholder) }));
  const choices = screen.getAllByRole('button', { name: literal(option) });
  fireEvent.click(choices[choices.length - 1]);
}

const newButton = () => screen.getByRole('button', { name: NEW_BUTTON }) as HTMLButtonElement;
const nameBox = () => screen.getByLabelText(/ชื่อเครื่อง \/ รุ่น/) as HTMLInputElement;
const serialBox = () => screen.getByLabelText(/^หมายเลขเครื่อง/) as HTMLInputElement;
const noSerialBox = () => screen.getByLabelText('ไม่มี / อ่านหมายเลขไม่ได้') as HTMLInputElement;
const addButton = () => screen.getByRole('button', { name: 'เพิ่มลงในใบ' }) as HTMLButtonElement;
const formEl = () => screen.queryByTestId('new-machine-form');
const card = (id: string) => document.getElementById(`job-machine-${id}`);
const type = (box: HTMLInputElement, value: string) => fireEvent.change(box, { target: { value } });

async function chooseContact() {
  render(<ServiceJobPage />);
  await waitFor(() => expect(lookupsReady()).toBe(true));
  pick('เลือกบริษัท...', 'บจก. ตัวอย่าง');
  pick('เลือกผู้ติดต่อ...', 'คุณสมชาย');
  await screen.findByRole('button', { name: literal(DROPDOWN) });
}
/** The company list has arrived: its picker has an option to offer. */
function lookupsReady() {
  fireEvent.click(screen.getByRole('button', { name: literal('เลือกบริษัท...') }));
  const found = screen.queryAllByRole('button', { name: literal('บจก. ตัวอย่าง') }).length > 0;
  fireEvent.click(screen.getByRole('button', { name: literal('เลือกบริษัท...') }));
  return found;
}

async function openForm(name = '', serial = '') {
  await chooseContact();
  fireEvent.click(newButton());
  if (name) type(nameBox(), name);
  if (serial) type(serialBox(), serial);
}

describe('ใบงานบริการ — + เครื่องใหม่', () => {
  it('with no company: can be pressed, says what to choose and goes to the company box', async () => {
    render(<ServiceJobPage />);
    expect(newButton()).toBeEnabled();
    expect(newButton().id).toBe('job-new-machine');
    fireEvent.click(newButton());
    expect(screen.getByText(/เลือกบริษัทลูกค้าและผู้ติดต่อก่อน แล้วกด “\+ เครื่องใหม่” อีกครั้ง/)).toBeInTheDocument();
    expect(formEl()).toBeNull();
    expect(posts).toHaveLength(0);
    await waitFor(() => expect(document.getElementById('job-company')).toHaveFocus());
    // Only a way there: the sheet's other boxes are not marked red.
    expect(screen.queryByTestId('problem-company')).toBeNull();
  });

  it('with a company but no contact: goes to the contact box, then opens once one is chosen', async () => {
    render(<ServiceJobPage />);
    await waitFor(() => expect(lookupsReady()).toBe(true));
    pick('เลือกบริษัท...', 'บจก. ตัวอย่าง');
    fireEvent.click(newButton());
    expect(screen.getByText(/^❌ เลือกผู้ติดต่อก่อน แล้วกด “\+ เครื่องใหม่” อีกครั้ง$/)).toBeInTheDocument();
    expect(formEl()).toBeNull();
    await waitFor(() => expect(document.getElementById('job-contact')).toHaveFocus());
    pick('เลือกผู้ติดต่อ...', 'คุณสมชาย');
    expect(formEl()).toBeNull();
    fireEvent.click(newButton());
    expect(nameBox()).toHaveFocus();
  });

  /** The contact is chosen while the register's answer is still held back. */
  async function chooseContactWhileLoading() {
    let release!: () => void;
    listGate = new Promise<void>((resolve) => { release = resolve; });
    render(<ServiceJobPage />);
    await waitFor(() => expect(lookupsReady()).toBe(true));
    pick('เลือกบริษัท...', 'บจก. ตัวอย่าง');
    pick('เลือกผู้ติดต่อ...', 'คุณสมชาย');
    expect(screen.getByRole('button', { name: /กำลังโหลดเครื่อง/ })).toBeInTheDocument();
    return () => act(async () => release());
  }

  it.each([
    ['answers', false],
    ['fails', true],
  ])('a machine added while the register loads stays when the load %s', async (_how, fails) => {
    listFails = fails;
    const release = await chooseContactWhileLoading();
    fireEvent.click(newButton());
    type(nameBox(), 'ปั๊มเก่า');
    type(serialBox(), 'AB-9');
    fireEvent.click(addButton());
    await screen.findByText(ADDED_TOAST);
    await release();
    expect(card('eq-new')).toHaveTextContent('ปั๊มเก่า');
    fireEvent.click(screen.getByRole('button', { name: literal(DROPDOWN) }));
    expect(screen.getByRole('button', { name: /ปั๊มเก่า — อยู่ในใบนี้แล้ว/ })).toBeDisabled();
    if (!fails) expect(screen.getByRole('button', { name: /เครื่องชั่ง XYZ/ })).toBeEnabled();
  });

  it('the open form keeps its text when the register arrives', async () => {
    const release = await chooseContactWhileLoading();
    fireEvent.click(newButton());
    type(nameBox(), 'ปั๊มเก่า');
    const box = nameBox();
    await release();
    expect(nameBox()).toBe(box);
    expect(box.value).toBe('ปั๊มเก่า');
  });

  it('opens inline with the cursor in the name, and says whose history it goes to', async () => {
    await openForm();
    expect(nameBox()).toHaveFocus();
    expect(formEl()).toHaveTextContent('เครื่องนี้จะถูกเก็บในประวัติของ คุณสมชาย');
    expect(nameBox().className).toContain('text-base');
  });

  it('requires a name and a serial number (or the checkbox)', async () => {
    await openForm();
    fireEvent.click(addButton());
    expect(nameBox()).toHaveAttribute('aria-invalid', 'true');
    expect(serialBox()).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getAllByRole('alert')).toHaveLength(2);
    type(nameBox(), '   ');
    fireEvent.click(addButton());
    expect(nameBox()).toHaveAttribute('aria-invalid', 'true');
    expect(posts).toHaveLength(0);
  });

  it('ticking the checkbox clears and disables the serial box', async () => {
    await openForm('ปั๊มเก่า', 'AB-9');
    fireEvent.click(noSerialBox());
    expect(serialBox()).toBeDisabled();
    expect(serialBox().value).toBe('');
  });

  it('POSTs exactly the register row, adds it to the paper and the list, and focuses its card', async () => {
    await openForm('  ปั๊มเก่า  ', ' AB-9 ');
    fireEvent.submit(formEl()!.querySelector('form')!);
    await screen.findByText(ADDED_TOAST);
    expect(posts).toHaveLength(1);
    expect(posts[0].body).toEqual({
      customerId: 'cust-1',
      productId: '_custom',
      productName: 'ปั๊มเก่า',
      serialNumber: 'AB-9',
      ownershipSource: 'customer_owned',
      warrantyAlertEnabled: false,
    });
    expect(lookups).toEqual(['/api/admin/equipments/serial-check?serials=AB-9']);
    expect(formEl()).toBeNull();
    expect(card('eq-new')).toHaveTextContent('ปั๊มเก่า');
    await waitFor(() => expect(card('eq-new')).toHaveFocus());
    expect(screen.getByTestId('job-paper-docs')).toHaveTextContent('AB-9');
    // …and the dropdown now knows it (greyed: already on the sheet).
    fireEvent.click(screen.getByRole('button', { name: literal(DROPDOWN) }));
    expect(screen.getByRole('button', { name: /ปั๊มเก่า — อยู่ในใบนี้แล้ว/ })).toBeDisabled();
  });

  it('a machine with no serial number posts "" and is not warned about', async () => {
    postAnswer = async () => ok({ ...CREATED, serialNumber: '' });
    await openForm('ปั๊มเก่า');
    fireEvent.click(noSerialBox());
    fireEvent.click(addButton());
    await screen.findByText(ADDED_TOAST);
    expect(posts[0].body.serialNumber).toBe('');
    expect(lookups).toHaveLength(0);
    expect(screen.queryByText(/ยังขาด/)).toBeNull();
    expect(screen.getByText('ข้อมูลครบแล้ว')).toBeInTheDocument();
  });

  it('a double press sends one request, with the buttons disabled meanwhile', async () => {
    let answer!: (r: Res) => void;
    postAnswer = () => new Promise<Res>((resolve) => { answer = resolve; });
    await openForm('ปั๊มเก่า', 'AB-9');
    const form = formEl()!.querySelector('form')!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(screen.getByRole('button', { name: 'กำลังเพิ่ม...' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'ยกเลิก' })).toBeDisabled();
    await waitFor(() => expect(posts).toHaveLength(1));
    await act(async () => answer(ok(CREATED)));
    expect(posts).toHaveLength(1);
    expect(lookups).toHaveLength(1);
  });

  it("shows the server's error and keeps what was typed", async () => {
    postAnswer = async () => ({ ok: false, json: async () => ({ error: 'บันทึกอุปกรณ์ไม่สำเร็จ (ทดสอบ)' }) });
    await openForm('ปั๊มเก่า', 'AB-9');
    fireEvent.click(addButton());
    expect(await screen.findByText('บันทึกอุปกรณ์ไม่สำเร็จ (ทดสอบ)')).toBeInTheDocument();
    expect(nameBox().value).toBe('ปั๊มเก่า');
    expect(serialBox().value).toBe('AB-9');
    expect(addButton()).toBeEnabled();
  });

  it('says เพิ่มเครื่องไม่สำเร็จ when the server gives no text', async () => {
    postAnswer = async () => { throw new TypeError('Failed to fetch'); };
    await openForm('ปั๊มเก่า', 'AB-9');
    fireEvent.click(addButton());
    expect(await screen.findByText('เพิ่มเครื่องไม่สำเร็จ')).toBeInTheDocument();
  });

  it('a registered serial: ใช้เครื่องเดิม puts that machine on the sheet and creates nothing', async () => {
    serialMatches = [{ id: 'eq-9', serialNumber: 'ab-9', productName: 'ปั๊มในทะเบียน', customerName: 'คุณเจ้าของ' }];
    await openForm('ปั๊มเก่า', 'AB-9');
    fireEvent.click(addButton());
    const box = await screen.findByTestId('new-machine-duplicate');
    expect(box).toHaveTextContent('หมายเลขนี้มีในระบบแล้ว');
    expect(box).toHaveTextContent('ปั๊มในทะเบียน');
    expect(box).toHaveTextContent('คุณเจ้าของ');
    fireEvent.click(within(box).getByRole('button', { name: 'ใช้เครื่องเดิม' }));
    expect(card('eq-9')).toHaveTextContent('ab-9');
    expect(formEl()).toBeNull();
    expect(posts).toHaveLength(0);
  });

  it('finds the serial among the loaded machines when the lookup fails, and shows at most 3', async () => {
    lookupFails = true;
    equipmentList = [1, 2, 3, 4].map((n) => ({ ...MACHINE, id: `eq-${n}`, serialNumber: ' sn-A,1 ' }));
    await openForm('ปั๊มเก่า', 'SN-a,1');
    fireEvent.click(addButton());
    const box = await screen.findByTestId('new-machine-duplicate');
    expect(within(box).getAllByRole('button', { name: 'ใช้เครื่องเดิม' })).toHaveLength(3);
    expect(box).toHaveTextContent('คุณสมชาย');
    expect(posts).toHaveLength(0);
  });

  it('says อยู่ในใบนี้แล้ว for a match already on the sheet; เป็นคนละเครื่อง creates', async () => {
    await chooseContact();
    pick(DROPDOWN, 'เครื่องชั่ง XYZ');
    fireEvent.click(newButton());
    type(nameBox(), 'ปั๊มเก่า');
    type(serialBox(), 'sn-001');
    fireEvent.click(addButton());
    const box = await screen.findByTestId('new-machine-duplicate');
    expect(box).toHaveTextContent('อยู่ในใบนี้แล้ว');
    expect(within(box).queryByRole('button', { name: 'ใช้เครื่องเดิม' })).toBeNull();
    fireEvent.click(within(box).getByRole('button', { name: 'เป็นคนละเครื่อง เพิ่มใหม่' }));
    await screen.findByText(ADDED_TOAST);
    expect(posts).toHaveLength(1);
    expect(posts[0].body.serialNumber).toBe('sn-001');
  });

  it('editing the serial takes the amber box away', async () => {
    await openForm('ปั๊มเก่า', 'SN-001');
    fireEvent.click(addButton());
    await screen.findByTestId('new-machine-duplicate');
    type(serialBox(), 'SN-002');
    expect(screen.queryByTestId('new-machine-duplicate')).toBeNull();
  });

  it('a failed lookup still saves', async () => {
    lookupFails = true;
    await openForm('ปั๊มเก่า', 'AB-9');
    fireEvent.click(addButton());
    await screen.findByText(ADDED_TOAST);
    expect(posts).toHaveLength(1);
  });

  it('contact changed while saving: kept in the register, not put on the sheet', async () => {
    let answer!: (r: Res) => void;
    postAnswer = () => new Promise<Res>((resolve) => { answer = resolve; });
    await openForm('ปั๊มเก่า', 'AB-9');
    fireEvent.click(addButton());
    await waitFor(() => expect(posts).toHaveLength(1));
    pick('คุณสมชาย', 'คุณสมหญิง');
    expect(formEl()).toBeNull();
    await act(async () => answer(ok(CREATED)));
    expect(posts[0].body.customerId).toBe('cust-1');
    expect(card('eq-new')).toBeNull();
    expect(screen.queryByText(ADDED_TOAST)).toBeNull();
    expect(screen.getByText(/ไม่ได้เพิ่มลงในใบนี้/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: literal(DROPDOWN) }));
    expect(screen.getByRole('button', { name: /ปั๊มเก่า/ })).toBeEnabled();
  });

  it('contact changed during the serial lookup: still registered for the contact of the press', async () => {
    let release!: () => void;
    lookupGate = new Promise<void>((resolve) => { release = resolve; });
    await openForm('ปั๊มเก่า', 'AB-9');
    fireEvent.click(addButton());
    pick('คุณสมชาย', 'คุณสมหญิง');
    await act(async () => release());
    await screen.findByText(/ไม่ได้เพิ่มลงในใบนี้/);
    expect(posts[0].body.customerId).toBe('cust-1');
    expect(card('eq-new')).toBeNull();
  });

  it('is disabled on a locked sheet', async () => {
    reopenedJob = {
      id: 'job-1', jobNo: '120926-22', status: 'completed', companyId: 'co-1', customerId: 'cust-1',
      jobDate: '2026-09-12', technicianName: '', scheduleId: null, equipments: [], additionalContactIds: [],
    };
    window.history.replaceState({}, '', '/service-job?id=job-1');
    render(<ServiceJobPage />);
    await screen.findAllByText(/แก้ไขไม่ได้/);
    expect(newButton()).toBeDisabled();
    expect(formEl()).toBeNull();
  });

  it('Esc and ยกเลิก close the form', async () => {
    await openForm('ปั๊มเก่า');
    fireEvent.keyDown(nameBox(), { key: 'Escape' });
    expect(formEl()).toBeNull();
    fireEvent.click(newButton());
    expect(nameBox().value).toBe('');
    fireEvent.click(screen.getByRole('button', { name: 'ยกเลิก' }));
    expect(formEl()).toBeNull();
  });

  it("the dropdown's empty search offers it, with the search as the name", async () => {
    await chooseContact();
    fireEvent.click(screen.getByRole('button', { name: literal(DROPDOWN) }));
    type(screen.getByPlaceholderText('ค้นหา...') as HTMLInputElement, 'เครื่องปั่น');
    const offers = screen.getAllByRole('button', { name: NEW_BUTTON });
    fireEvent.click(offers[offers.length - 1]);
    expect(screen.queryByPlaceholderText('ค้นหา...')).toBeNull();
    expect(nameBox().value).toBe('เครื่องปั่น');
  });

  it('with no machine in the system, points to the button', async () => {
    equipmentList = [];
    await chooseContact();
    expect(screen.getByText('ยังไม่มีเครื่องในระบบ กด “+ เครื่องใหม่” เพื่อเพิ่มได้เลย')).toBeInTheDocument();
  });
});
