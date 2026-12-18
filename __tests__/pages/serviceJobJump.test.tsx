import { render, screen, fireEvent, waitFor, within, configure } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import ServiceJobPage from '@/app/service-job/page';

/**
 * /service-job — step S.1: "ใบงานบริการให้ใช้งานง่ายเหมือนใบเสนอราคา" (the owner, 2026-12-17), the purchase order page's wiring (steps P.1–P.2) on the job sheet:
 *
 *   • a click on a part of the paper jumps to the box that makes it (a locked sheet — closed or cancelled — has no jumps at all);
 *   • a bar under the form lists what is missing, each a jump, and the boxes that still lack something are drawn red once the admin was sent to one;
 *   • FOUR things hold back a save, a print and a PDF — no company, no contact, no valid date, no machine — and a POP-UP says which (it replaced the old
 *     toast); a machine with no serial number in the register and the MAIN contact with no phone only ASK first ("ยังขาดข้อมูลบางอย่าง"), and only when the
 *     press WILL SAVE: the save button always, print / PDF when the sheet is new or changed. Reprinting a saved, unchanged sheet never asks, and a locked
 *     sheet never asks and never blocks.
 *
 * What the paper prints is guarded in jobSheetPaper.test.tsx; the missing-list itself in lib/jobChecks.test.ts; the rest of the page (the serial number
 * is never typed, save-first, the number is the server's) in serviceJobSheet.test.tsx.
 */

// Under the full parallel run with coverage (the pre-push hook) a starved
// worker has missed testing-library's 1 s default wait, e.g. for a save that
// is still running. No test in this file waits for something to NOT appear
// through `waitFor`, so a longer ceiling costs the passing tests nothing. The
// test's own limit is raised with it: a test that chains several 5 s waits
// can outlast even the project's 15 s default.
configure({ asyncUtilTimeout: 5_000 });
vi.setConfig({ testTimeout: 30_000 });

const replace = vi.fn();
const push = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace, push, prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => '/service-job',
  useSearchParams: () => new URLSearchParams(),
  notFound: vi.fn(),
  redirect: vi.fn(),
}));

let auth = { isLoggedIn: true, isLoading: false };
vi.mock('@/app/context/AuthContext', () => ({
  useAuth: () => auth,
}));

/** What happened, in order: "post" / "put" for a save that reached the server, "pdf" for paperToPdf, "save:<file>" for pdf.save, "print" for window.print(). */
const events = vi.hoisted(() => [] as string[]);
vi.mock('@/app/quotation/paperPdf', () => ({
  paperToPdf: async () => {
    events.push('pdf');
    return { save: (name: string) => events.push(`save:${name}`) };
  },
}));

// ── Fixtures ─────────────────────────────────────────────────────────────────

const COMPANY = { id: 'co-1', name: 'บจก. ตัวอย่าง' };
const OTHER_COMPANY = { id: 'co-2', name: 'บจก. อื่น' };
/** A contact WITH a phone — nothing to warn about. */
const CONTACT = { id: 'cust-1', companyId: 'co-1', name: 'คุณสมชาย', phone: '081-234-5678' };
/** The same company's contact with NO phone — the main contact with no phone is a warning. */
const NO_PHONE = { id: 'cust-5', companyId: 'co-1', name: 'คุณสมศรี' };
const OTHER_CONTACT = { id: 'cust-2', companyId: 'co-2', name: 'คุณสมหญิง', phone: '082-000-0000' };
const MACHINE = { id: 'eq-1', customerId: 'cust-1', productName: 'เครื่องชั่ง XYZ', serialNumber: 'SN-001' };
const MACHINE_2 = { id: 'eq-2', customerId: 'cust-1', productName: 'เครื่องวัดความชื้น ABC', serialNumber: 'SN-002' };
/** A machine whose register row has NO serial number — a warning when it is picked. */
const NO_SERIAL = { id: 'eq-3', customerId: 'cust-1', productName: 'เครื่องวัดค่า PQR', serialNumber: '' };

const SAVED_JOB = {
  id: 'job-1',
  jobNo: '120926-22',
  status: 'issued',
  companyId: 'co-1',
  customerId: 'cust-1',
  jobDate: '2026-09-12',
  technicianName: '',
  scheduleId: null,
  equipments: [{ equipmentId: 'eq-1', productName: 'เครื่องชั่ง XYZ', serialNumber: 'SN-001' }],
};

/** The sheet ?id= reopens, when a test sets one. */
let reopenedJob: Record<string, unknown> | null = null;
/** The contacts the list answers with. */
let customerList: Record<string, unknown>[] = [CONTACT, NO_PHONE, OTHER_CONTACT];
/** The server refuses to save. */
let saveFails = false;
/** The bodies that reached the server, in order. */
let sent: { method: string; body: Record<string, unknown> }[] = [];

function mockFetch() {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'POST' || init?.method === 'PUT') {
      events.push(init.method.toLowerCase());
      sent.push({ method: init.method, body: JSON.parse(String(init.body)) });
    }
    if (url === '/api/companies') return { ok: true, json: async () => [COMPANY, OTHER_COMPANY] };
    if (url === '/api/customers?fields=list') return { ok: true, json: async () => customerList };
    if (url.startsWith('/api/admin/equipments')) return { ok: true, json: async () => [MACHINE, MACHINE_2, NO_SERIAL] };
    if (url === '/api/settings/company-profile') return { ok: true, json: async () => ({ phone: '062-000-0000', addressDisplay: 'ที่อยู่จากการตั้งค่า' }) };
    if (url.startsWith('/api/service-jobs/next-no')) return { ok: true, json: async () => ({ jobNo: '120926-30' }) };
    if (url.startsWith('/api/service-jobs/') && !init)
      return reopenedJob ? { ok: true, json: async () => reopenedJob } : { ok: false, json: async () => ({ error: 'ไม่พบใบ Job' }) };
    if (url.startsWith('/api/service-jobs/') && init?.method === 'PUT')
      return saveFails ? { ok: false, json: async () => ({ error: 'บันทึกไม่สำเร็จ' }) } : { ok: true, json: async () => reopenedJob ?? SAVED_JOB };
    if (url === '/api/service-jobs' && init?.method === 'POST')
      return saveFails ? { ok: false, json: async () => ({ error: 'บันทึกไม่สำเร็จ' }) } : { ok: true, json: async () => SAVED_JOB };
    return { ok: true, json: async () => [] };
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function setSearch(search: string) {
  window.history.replaceState({}, '', `/service-job${search}`);
}

const literal = (text: string) => new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));

/** Open a SearchableDropdown by the placeholder on its closed button, then click the option whose label contains `option`. */
function pick(placeholder: string, option: string) {
  fireEvent.click(screen.getByRole('button', { name: literal(placeholder) }));
  const choices = screen.getAllByRole('button', { name: literal(option) });
  fireEvent.click(choices[choices.length - 1]);
}

const pickCompany = () => pick('เลือกบริษัท...', 'บจก. ตัวอย่าง');
const pickContact = (name = 'คุณสมชาย') => pick('เลือกผู้ติดต่อ...', name);
async function pickMachines(...names: string[]) {
  await screen.findByRole('button', { name: literal('เลือกเครื่องเพื่อเพิ่มลงในใบ...') });
  for (const name of names) pick('เลือกเครื่องเพื่อเพิ่มลงในใบ...', name);
}
/** The company, the contact and then these machines. */
async function fill(contact: string, ...machines: string[]) {
  pickCompany();
  pickContact(contact);
  await pickMachines(...machines);
}

// ── The page and the paper, read off the DOM ─────────────────────────────────

const ready = () => screen.findByText('เครื่องในใบงานนี้');
const byId = (id: string) => document.getElementById(id);
const activeId = () => (document.activeElement as HTMLElement | null)?.id ?? '';
const paperEl = () => document.querySelector<HTMLElement>('[data-testid="job-paper"]')!;
const sheetEl = () => document.querySelector<HTMLElement>('[data-testid="job-copy-original"] [data-testid="job-sheet"]')!;
/** The label (dt) and the value (dd) of a row of the ruled box under the title. */
const detailLabel = (label: string) => [...sheetEl().querySelectorAll('dl.bn-details dt')].find((el) => el.textContent === label) as HTMLElement;
const detailValue = (label: string) => detailLabel(label).nextElementSibling as HTMLElement;
const customerBlock = () => sheetEl().querySelector<HTMLElement>('.bn-customer')!;
const tableHead = () => sheetEl().querySelector<HTMLElement>('thead')!;
const tableRow = (n: number) => sheetEl().querySelectorAll<HTMLElement>('tbody tr')[n];
const signatureBlock = () => screen.getByTestId('job-signatures').firstElementChild as HTMLElement;
const click = (el: Element) => fireEvent.click(el);

const saveButton = () => screen.getByRole('button', { name: /บันทึกและออกเลขที่ใบ|บันทึกการแก้ไข/ });
const downloadButton = () => screen.getByRole('button', { name: /ดาวน์โหลด PDF|กำลังสร้าง PDF/ }) as HTMLButtonElement;
const printButton = () => screen.getByRole('button', { name: /พิมพ์|กำลังเตรียมพิมพ์/ }) as HTMLButtonElement;

const bar = () => screen.queryByTestId('job-missing-bar');
const openList = (n: number) => fireEvent.click(screen.getByRole('button', { name: `ยังขาด ${n} อย่าง` }));
const problemLine = (key: string) => screen.queryByTestId(`problem-${key}`);
const REQUIRED = { name: 'กรอกข้อมูลให้ครบก่อน' };
const requiredDialog = () => screen.queryByRole('alertdialog', REQUIRED);
const questionTitle = () => screen.queryByText('ยังขาดข้อมูลบางอย่าง');
const questionMessage = () => screen.getByText(/ใบงานนี้ยังขาด/).textContent;

const settle = (ms = 100) => new Promise((r) => setTimeout(r, ms));

let printSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  auth = { isLoggedIn: true, isLoading: false };
  reopenedJob = null;
  customerList = [CONTACT, NO_PHONE, OTHER_CONTACT];
  saveFails = false;
  sent = [];
  events.length = 0;
  setSearch('');
  vi.clearAllMocks();
  printSpy = vi.spyOn(window, 'print').mockImplementation(() => {
    events.push('print');
  });
  mockFetch();
});

afterEach(() => {
  printSpy.mockRestore();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.title = '';
});

// ── The boxes have ids ───────────────────────────────────────────────────────

describe('the form: ids the jumps lead to', () => {
  it('has the three sections and the boxes of the form by id', async () => {
    render(<ServiceJobPage />);
    await ready();
    for (const id of ['job-section-customer', 'job-section-info', 'job-section-machines']) {
      expect(byId(id), id).not.toBeNull();
      expect(byId(id)!.tagName).toBe('SECTION');
    }
    // The company, the contact and the add-machine dropdown are the shared SearchableDropdown's trigger button (never a native <select>).
    for (const id of ['job-company', 'job-contact', 'job-add-machine']) {
      expect(byId(id), id).not.toBeNull();
      expect(byId(id)!.tagName).toBe('BUTTON');
    }
    expect(byId('job-date')!.tagName).toBe('INPUT');
    expect(byId('job-technician')!.tagName).toBe('INPUT');
    expect(document.querySelectorAll('select')).toHaveLength(0);
  });

  it('each picked machine is a card with an id of its own that can take the focus', async () => {
    render(<ServiceJobPage />);
    await ready();
    await fill('คุณสมชาย', 'เครื่องชั่ง XYZ', 'เครื่องวัดความชื้น ABC');
    for (const id of ['eq-1', 'eq-2']) {
      const card = byId(`job-machine-${id}`)!;
      expect(card, id).not.toBeNull();
      expect(card.tagName).toBe('LI');
      expect(card.getAttribute('tabindex')).toBe('-1');
    }
  });
});

// ── A click on the paper ─────────────────────────────────────────────────────

describe('a click on the paper jumps to the box that makes it', () => {
  it('the customer block → the company dropdown', async () => {
    render(<ServiceJobPage />);
    await ready();
    click(customerBlock());
    expect(activeId()).toBe('job-company');
  });

  it('…or the contact dropdown, once the company is chosen and the contact is not', async () => {
    render(<ServiceJobPage />);
    await ready();
    pickCompany();
    click(customerBlock());
    expect(activeId()).toBe('job-contact');
  });

  it('…and the company again when both are chosen', async () => {
    render(<ServiceJobPage />);
    await ready();
    pickCompany();
    pickContact();
    click(customerBlock());
    expect(activeId()).toBe('job-company');
  });

  it('the company name on the paper (inside the customer block) leads the same way', async () => {
    render(<ServiceJobPage />);
    await ready();
    pickCompany();
    pickContact();
    click(screen.getByTestId('job-buyer-name'));
    expect(activeId()).toBe('job-company');
  });

  it('the date row (its label and its value) → the date box', async () => {
    render(<ServiceJobPage />);
    await ready();
    click(detailLabel('วันที่เข้าบริการ'));
    expect(activeId()).toBe('job-date');
    (document.activeElement as HTMLElement).blur();
    click(detailValue('วันที่เข้าบริการ'));
    expect(activeId()).toBe('job-date');
  });

  it('the technician row → the technician box', async () => {
    render(<ServiceJobPage />);
    await ready();
    click(detailValue('ช่างผู้ปฏิบัติงาน'));
    expect(activeId()).toBe('job-technician');
    expect(document.activeElement!.tagName).toBe('INPUT');
  });

  it('the number row → the info section, scrolled to and nothing editable focused (the number is the server\'s)', async () => {
    const scroll = vi.fn();
    Object.defineProperty(Element.prototype, 'scrollIntoView', { configurable: true, writable: true, value: scroll });
    try {
      render(<ServiceJobPage />);
      await ready();
      click(detailValue('เลขที่'));
      expect(scroll).toHaveBeenCalledTimes(1);
      expect(scroll.mock.contexts[0]).toBe(byId('job-section-info'));
      expect(['INPUT', 'TEXTAREA', 'BUTTON']).not.toContain(document.activeElement!.tagName);
    } finally {
      delete (Element.prototype as unknown as { scrollIntoView?: unknown }).scrollIntoView;
    }
  });

  it('a machine\'s row → that machine\'s card', async () => {
    render(<ServiceJobPage />);
    await ready();
    await fill('คุณสมชาย', 'เครื่องชั่ง XYZ', 'เครื่องวัดความชื้น ABC');
    click(tableRow(1));
    expect(activeId()).toBe('job-machine-eq-2');
    click(tableRow(0).querySelector('td')!);
    expect(activeId()).toBe('job-machine-eq-1');
  });

  it('the table\'s head → the add-machine dropdown', async () => {
    render(<ServiceJobPage />);
    await ready();
    pickCompany();
    pickContact();
    await screen.findByRole('button', { name: literal('เลือกเครื่องเพื่อเพิ่มลงในใบ...') });
    click(tableHead().querySelector('th')!);
    expect(activeId()).toBe('job-add-machine');
  });

  it('the row that says no machine is picked → the add-machine dropdown too', async () => {
    render(<ServiceJobPage />);
    await ready();
    pickCompany();
    pickContact();
    await screen.findByRole('button', { name: literal('เลือกเครื่องเพื่อเพิ่มลงในใบ...') });
    click(tableRow(0));
    expect(activeId()).toBe('job-add-machine');
  });

  it('the signature block → the customer (the company dropdown, or the contact one when only the company is chosen)', async () => {
    render(<ServiceJobPage />);
    await ready();
    click(signatureBlock());
    expect(activeId()).toBe('job-company');
    pickCompany();
    click(signatureBlock().querySelector('.bn-sig-line')!);
    expect(activeId()).toBe('job-contact');
  });

  it('the ruled handwriting area and the logo lead nowhere', async () => {
    render(<ServiceJobPage />);
    await ready();
    click(sheetEl().querySelector('.bn-note-ruled')!);
    click(sheetEl().querySelector('.bn-rule-line')!);
    click(sheetEl().querySelector('img.bn-logo-above')!);
    expect(document.activeElement).toBe(document.body);
  });

  it('a click that ends a text selection (copying from the paper) leads nowhere', async () => {
    render(<ServiceJobPage />);
    await ready();
    vi.spyOn(window, 'getSelection').mockReturnValue({ toString: () => 'บจก.' } as unknown as Selection);
    click(customerBlock());
    expect(document.activeElement).toBe(document.body);
  });

  it('the paper sits in a wrapper with the quotation\'s hover hint for the parts that lead somewhere', async () => {
    render(<ServiceJobPage />);
    await ready();
    const live = byId('job-paper-live')!;
    expect(live.classList.contains('job-preview-live')).toBe(true);
    expect(live.contains(paperEl())).toBe(true);
    const css = [...document.querySelectorAll('style')].map((s) => s.textContent ?? '').join('\n');
    expect(css).toContain('.job-preview-live [data-jump]');
    expect(css).toContain('cursor: pointer');
    expect(css).toContain('.job-preview-live [data-jump]:hover');
    expect(css).toContain('dashed');
  });

  it('a closed sheet has no jumps at all: no data-jump on the paper, no hover wrapper', async () => {
    reopenedJob = { ...SAVED_JOB, status: 'completed' };
    setSearch('?id=job-1');
    render(<ServiceJobPage />);
    await ready();
    await waitFor(() => expect(detailValue('เลขที่').textContent).toBe('120926-22'));
    expect(paperEl().querySelectorAll('[data-jump]')).toHaveLength(0);
    expect(byId('job-paper-live')!.classList.contains('job-preview-live')).toBe(false);
    click(customerBlock());
    expect(document.activeElement).toBe(document.body);
  });

  it('a cancelled sheet has none either', async () => {
    reopenedJob = { ...SAVED_JOB, status: 'cancelled' };
    setSearch('?id=job-1');
    render(<ServiceJobPage />);
    await ready();
    await waitFor(() => expect(screen.getByTestId('job-void-mark')).toBeInTheDocument());
    expect(paperEl().querySelectorAll('[data-jump]')).toHaveLength(0);
  });

  it('an open sheet (issued, saved) still has them', async () => {
    reopenedJob = SAVED_JOB;
    setSearch('?id=job-1');
    render(<ServiceJobPage />);
    await ready();
    await waitFor(() => expect(detailValue('เลขที่').textContent).toBe('120926-22'));
    expect(paperEl().querySelectorAll('[data-jump]').length).toBeGreaterThan(5);
  });
});

// ── The bar ──────────────────────────────────────────────────────────────────

describe('the bar under the form: what is missing, each a jump', () => {
  it('a new sheet lacks the company, the contact and a machine: "ยังขาด 3 อย่าง" — and no box is red yet', async () => {
    render(<ServiceJobPage />);
    await ready();
    expect(bar()).not.toBeNull();
    expect(screen.getByRole('button', { name: 'ยังขาด 3 อย่าง' })).toBeInTheDocument();
    expect(document.querySelectorAll('[data-testid^="problem-"]')).toHaveLength(0);
    expect(byId('job-company')!.className).not.toContain('border-red-400');
  });

  it('the list names each problem in Thai', async () => {
    render(<ServiceJobPage />);
    await ready();
    openList(3);
    const list = within(screen.getByTestId('job-missing-list'));
    expect(list.getAllByRole('button').map((b) => b.textContent)).toEqual(['ยังไม่ได้เลือกบริษัทลูกค้า', 'ยังไม่ได้เลือกผู้ติดต่อ', 'ยังไม่ได้เลือกเครื่อง']);
  });

  it('a problem picked in the list takes the admin to its box — and every box that lacks something turns red with a line under it', async () => {
    render(<ServiceJobPage />);
    await ready();
    openList(3);
    fireEvent.click(within(screen.getByTestId('job-missing-list')).getByRole('button', { name: 'ยังไม่ได้เลือกบริษัทลูกค้า' }));
    expect(activeId()).toBe('job-company');
    expect(screen.queryByTestId('job-missing-list')).toBeNull();
    expect(problemLine('company')!.textContent).toBe('ยังไม่ได้เลือกบริษัทลูกค้า');
    expect(problemLine('contact')!.textContent).toBe('ยังไม่ได้เลือกผู้ติดต่อ');
    expect(problemLine('machines')!.textContent).toBe('ยังไม่ได้เลือกเครื่อง');
    expect(byId('job-company')!.className).toContain('!border-red-400');
    expect(byId('job-contact')!.className).toContain('!border-red-400');
    expect(byId('job-add-machine')!.className).toContain('!border-red-400');
  });

  it('a box goes back to normal the moment its problem is fixed; when all are fixed the marking ends and says so', async () => {
    render(<ServiceJobPage />);
    await ready();
    openList(3);
    fireEvent.click(within(screen.getByTestId('job-missing-list')).getByRole('button', { name: 'ยังไม่ได้เลือกบริษัทลูกค้า' }));
    pickCompany();
    expect(problemLine('company')).toBeNull();
    expect(byId('job-company')!.className).not.toContain('border-red-400');
    expect(problemLine('contact')).not.toBeNull();
    pickContact();
    expect(problemLine('contact')).toBeNull();
    await pickMachines('เครื่องชั่ง XYZ');
    expect(document.querySelectorAll('[data-testid^="problem-"]')).toHaveLength(0);
    expect(within(bar()!).getByText('ข้อมูลครบแล้ว')).toBeInTheDocument();
    expect(within(bar()!).queryByRole('button')).toBeNull();
    // Marking has ended: a problem that comes back is not red until the admin is sent to it again.
    click(screen.getByTitle('นำออกจากใบนี้'));
    expect(screen.getByRole('button', { name: 'ยังขาด 1 อย่าง' })).toBeInTheDocument();
    expect(problemLine('machines')).toBeNull();
  });

  it('a complete sheet: "ข้อมูลครบแล้ว", and the technician left blank is NOT a problem', async () => {
    render(<ServiceJobPage />);
    await ready();
    await fill('คุณสมชาย', 'เครื่องชั่ง XYZ');
    expect(within(bar()!).getByText('ข้อมูลครบแล้ว')).toBeInTheDocument();
    expect((byId('job-technician') as HTMLInputElement).value).toBe('');
  });

  it('the MAIN contact with no phone is listed, named — and its jump goes to the contact dropdown', async () => {
    render(<ServiceJobPage />);
    await ready();
    await fill('คุณสมศรี', 'เครื่องชั่ง XYZ');
    openList(1);
    const entry = within(screen.getByTestId('job-missing-list')).getByRole('button');
    expect(entry.textContent).toBe('ผู้ติดต่อ คุณสมศรี: ไม่มีเบอร์โทร (แก้ได้ที่หน้าจัดการลูกค้า)');
    fireEvent.click(entry);
    expect(activeId()).toBe('job-contact');
    expect(problemLine('contactPhone')!.textContent).toBe('ผู้ติดต่อ คุณสมศรี: ไม่มีเบอร์โทร (แก้ได้ที่หน้าจัดการลูกค้า)');
    expect(byId('job-contact')!.className).toContain('!border-red-400');
  });

  it('an ADDITIONAL contact with no phone is not a problem — only the main one is asked about', async () => {
    render(<ServiceJobPage />);
    await ready();
    await fill('คุณสมชาย', 'เครื่องชั่ง XYZ');
    pick('เลือกผู้ติดต่อเพิ่ม...', 'คุณสมศรี');
    expect(within(bar()!).getByText('ข้อมูลครบแล้ว')).toBeInTheDocument();
  });

  it('a machine with no serial number in the register is listed by its number, and its jump goes to its card, which turns red', async () => {
    render(<ServiceJobPage />);
    await ready();
    await fill('คุณสมชาย', 'เครื่องชั่ง XYZ', 'เครื่องวัดค่า PQR');
    openList(1);
    const entry = within(screen.getByTestId('job-missing-list')).getByRole('button');
    expect(entry.textContent).toBe('เครื่องที่ 2: ไม่มีหมายเลขเครื่องในทะเบียน (แก้ได้ที่หน้าจัดการลูกค้า)');
    fireEvent.click(entry);
    expect(activeId()).toBe('job-machine-eq-3');
    // The card says which machine, so its line does not repeat "เครื่องที่ 2:".
    expect(problemLine('serial:eq-3')!.textContent).toBe('ไม่มีหมายเลขเครื่องในทะเบียน (แก้ได้ที่หน้าจัดการลูกค้า)');
    expect(byId('job-machine-eq-3')!.className).toContain('!border-red-400');
    expect(byId('job-machine-eq-1')!.className).not.toContain('border-red-400');
    expect(problemLine('serial:eq-1')).toBeNull();
  });

  it('a sheet with no valid date lists it, its jump goes to the date, and the date box is ringed in red', async () => {
    reopenedJob = { ...SAVED_JOB, jobDate: '' };
    setSearch('?id=job-1');
    render(<ServiceJobPage />);
    await ready();
    await waitFor(() => expect(screen.getByRole('button', { name: 'ยังขาด 1 อย่าง' })).toBeInTheDocument());
    openList(1);
    const entry = within(screen.getByTestId('job-missing-list')).getByRole('button');
    expect(entry.textContent).toBe('ยังไม่ได้ใส่วันที่เข้าบริการ');
    fireEvent.click(entry);
    expect(activeId()).toBe('job-date');
    expect(problemLine('jobDate')!.textContent).toBe('ยังไม่ได้ใส่วันที่เข้าบริการ');
    expect(screen.getByTestId('job-date-box').className).toContain('ring-');
    expect(screen.getByTestId('job-date-box').contains(byId('job-date'))).toBe(true);
  });

  it('no bar on a locked sheet (closed or cancelled) — there is nothing to fill in', async () => {
    reopenedJob = { ...SAVED_JOB, status: 'completed', equipments: [] };
    setSearch('?id=job-1');
    render(<ServiceJobPage />);
    await ready();
    await waitFor(() => expect(screen.getAllByText(/ปิดงานแล้ว/).length).toBeGreaterThan(0));
    expect(bar()).toBeNull();
    expect(document.querySelectorAll('[data-testid^="problem-"]')).toHaveLength(0);
  });

  it('the bar is part of the form, never of the paper', async () => {
    render(<ServiceJobPage />);
    await ready();
    expect(paperEl().contains(bar())).toBe(false);
    expect(bar()!.className).toContain('sticky');
    expect(bar()!.className).toContain('no-print');
  });
});

// ── What holds a save, a print and a PDF back ────────────────────────────────

describe('the four blockers: a pop-up, and nothing is saved, printed or downloaded', () => {
  const presses: [string, () => HTMLElement][] = [
    ['บันทึก', saveButton],
    ['พิมพ์', printButton],
    ['ดาวน์โหลด PDF', downloadButton],
  ];

  for (const [name, button] of presses) {
    it(`${name}: a new sheet with nothing filled shows the pop-up listing the blockers`, async () => {
      render(<ServiceJobPage />);
      await ready();
      fireEvent.click(button());
      const dialog = await screen.findByRole('alertdialog', REQUIRED);
      expect(within(dialog).getByText('ก่อนบันทึก พิมพ์ หรือดาวน์โหลดใบงาน ต้องมี')).toBeInTheDocument();
      expect(within(dialog).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
        'ยังไม่ได้เลือกบริษัทลูกค้า',
        'ยังไม่ได้เลือกผู้ติดต่อ',
        'ยังไม่ได้เลือกเครื่อง',
      ]);
      await settle();
      // Nothing reached the server, the printer or the PDF maker — and the old toast is gone.
      expect(events).toEqual([]);
      expect(screen.queryByText(literal('กรุณาเลือกบริษัทลูกค้า'))).toBeNull();
      expect(questionTitle()).toBeNull();
    });
  }

  it('ไปกรอก closes the pop-up, goes to the FIRST blocker and turns the red marks on', async () => {
    render(<ServiceJobPage />);
    await ready();
    fireEvent.click(saveButton());
    const dialog = await screen.findByRole('alertdialog', REQUIRED);
    expect(within(dialog).getByRole('button', { name: 'ไปกรอก' })).toHaveFocus();
    fireEvent.click(within(dialog).getByRole('button', { name: 'ไปกรอก' }));
    expect(requiredDialog()).toBeNull();
    expect(activeId()).toBe('job-company');
    expect(problemLine('company')).not.toBeNull();
    expect(problemLine('machines')).not.toBeNull();
    expect(events).toEqual([]);
  });

  it('ปิด and Esc only close it — nothing is marked, nothing is sent', async () => {
    render(<ServiceJobPage />);
    await ready();
    fireEvent.click(saveButton());
    fireEvent.click(within(await screen.findByRole('alertdialog', REQUIRED)).getByRole('button', { name: 'ปิด' }));
    expect(requiredDialog()).toBeNull();
    expect(document.querySelectorAll('[data-testid^="problem-"]')).toHaveLength(0);
    fireEvent.click(printButton());
    await screen.findByRole('alertdialog', REQUIRED);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(requiredDialog()).toBeNull();
    expect(events).toEqual([]);
  });

  it('no machine alone: only that one is listed, and ไปกรอก goes to the add-machine dropdown', async () => {
    render(<ServiceJobPage />);
    await ready();
    pickCompany();
    pickContact();
    await screen.findByRole('button', { name: literal('เลือกเครื่องเพื่อเพิ่มลงในใบ...') });
    fireEvent.click(saveButton());
    const dialog = await screen.findByRole('alertdialog', REQUIRED);
    expect(within(dialog).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['ยังไม่ได้เลือกเครื่อง']);
    fireEvent.click(within(dialog).getByRole('button', { name: 'ไปกรอก' }));
    expect(activeId()).toBe('job-add-machine');
  });

  it('no contact alone (the company is chosen): ไปกรอก goes to the contact dropdown', async () => {
    render(<ServiceJobPage />);
    await ready();
    pickCompany();
    fireEvent.click(printButton());
    const dialog = await screen.findByRole('alertdialog', REQUIRED);
    expect(within(dialog).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['ยังไม่ได้เลือกผู้ติดต่อ', 'ยังไม่ได้เลือกเครื่อง']);
    fireEvent.click(within(dialog).getByRole('button', { name: 'ไปกรอก' }));
    expect(activeId()).toBe('job-contact');
  });

  it('no valid date: the pop-up says so, and ไปกรอก goes to the date', async () => {
    reopenedJob = { ...SAVED_JOB, jobDate: '' };
    setSearch('?id=job-1');
    render(<ServiceJobPage />);
    await ready();
    await waitFor(() => expect(screen.getByRole('button', { name: 'ยังขาด 1 อย่าง' })).toBeInTheDocument());
    fireEvent.click(saveButton());
    const dialog = await screen.findByRole('alertdialog', REQUIRED);
    expect(within(dialog).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['ยังไม่ได้ใส่วันที่เข้าบริการ']);
    fireEvent.click(within(dialog).getByRole('button', { name: 'ไปกรอก' }));
    expect(activeId()).toBe('job-date');
    expect(events).toEqual([]);
  });

  it('a serial number or a phone missing is NOT a blocker: it never opens this pop-up', async () => {
    render(<ServiceJobPage />);
    await ready();
    await fill('คุณสมศรี', 'เครื่องวัดค่า PQR');
    fireEvent.click(saveButton());
    expect(await screen.findByText('ยังขาดข้อมูลบางอย่าง')).toBeInTheDocument();
    expect(requiredDialog()).toBeNull();
  });
});

// ── What only asks ───────────────────────────────────────────────────────────

describe('the two warnings: the question "ยังขาดข้อมูลบางอย่าง" — only when the press will save', () => {
  it('SAVE: asks, naming what is missing; บันทึกต่อ then saves ONCE', async () => {
    render(<ServiceJobPage />);
    await ready();
    await fill('คุณสมศรี', 'เครื่องชั่ง XYZ');
    fireEvent.click(saveButton());
    expect(await screen.findByText('ยังขาดข้อมูลบางอย่าง')).toBeInTheDocument();
    expect(questionMessage()).toBe(
      'ใบงานนี้ยังขาด 1 อย่าง\n• ผู้ติดต่อ คุณสมศรี: ไม่มีเบอร์โทร (แก้ได้ที่หน้าจัดการลูกค้า)\n\nจะบันทึกต่อเลยก็ได้ หรือกลับไปแก้ก่อน',
    );
    await settle();
    expect(events).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'บันทึกต่อ' }));
    await waitFor(() => expect(events).toEqual(['post']));
    expect(questionTitle()).toBeNull();
    await settle();
    expect(events).toEqual(['post']);
    expect(sent).toHaveLength(1);
  });

  it('SAVE: กลับไปแก้ saves nothing, goes to the first thing missing and turns the red marks on', async () => {
    render(<ServiceJobPage />);
    await ready();
    await fill('คุณสมชาย', 'เครื่องชั่ง XYZ', 'เครื่องวัดค่า PQR');
    fireEvent.click(saveButton());
    expect(await screen.findByText('ยังขาดข้อมูลบางอย่าง')).toBeInTheDocument();
    expect(questionMessage()).toContain('• เครื่องที่ 2: ไม่มีหมายเลขเครื่องในทะเบียน (แก้ได้ที่หน้าจัดการลูกค้า)');
    fireEvent.click(screen.getByRole('button', { name: 'กลับไปแก้' }));
    expect(questionTitle()).toBeNull();
    expect(activeId()).toBe('job-machine-eq-3');
    expect(problemLine('serial:eq-3')).not.toBeNull();
    await settle();
    expect(events).toEqual([]);
  });

  it('PRINT of a NEW sheet asks; พิมพ์ต่อ saves once, prints, and never asks a second time', async () => {
    render(<ServiceJobPage />);
    await ready();
    await fill('คุณสมศรี', 'เครื่องชั่ง XYZ');
    fireEvent.click(printButton());
    expect(await screen.findByText('ยังขาดข้อมูลบางอย่าง')).toBeInTheDocument();
    expect(questionMessage()).toContain('จะพิมพ์ต่อเลยก็ได้');
    expect(events).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'พิมพ์ต่อ' }));
    await waitFor(() => expect(events).toEqual(['post', 'print']));
    expect(questionTitle()).toBeNull();
    expect(sent).toHaveLength(1);
  });

  it('PDF of a NEW sheet asks; ดาวน์โหลดต่อ saves once and makes the PDF', async () => {
    render(<ServiceJobPage />);
    await ready();
    await fill('คุณสมชาย', 'เครื่องวัดค่า PQR');
    fireEvent.click(downloadButton());
    expect(await screen.findByText('ยังขาดข้อมูลบางอย่าง')).toBeInTheDocument();
    expect(questionMessage()).toContain('จะดาวน์โหลดต่อเลยก็ได้');
    fireEvent.click(screen.getByRole('button', { name: 'ดาวน์โหลดต่อ' }));
    await waitFor(() => expect(events).toEqual(['post', 'pdf', 'save:ServiceJob-120926-22.pdf']));
    expect(questionTitle()).toBeNull();
  });

  it('PRINT and PDF: กลับไปแก้ prints and downloads nothing', async () => {
    render(<ServiceJobPage />);
    await ready();
    await fill('คุณสมศรี', 'เครื่องชั่ง XYZ');
    fireEvent.click(printButton());
    fireEvent.click(await screen.findByRole('button', { name: 'กลับไปแก้' }));
    fireEvent.click(downloadButton());
    fireEvent.click(await screen.findByRole('button', { name: 'กลับไปแก้' }));
    await settle();
    expect(events).toEqual([]);
    expect(activeId()).toBe('job-contact');
  });

  it('PRINT of a saved sheet that was CHANGED asks (it will save first); พิมพ์ต่อ saves the change, then prints', async () => {
    reopenedJob = SAVED_JOB;
    customerList = [{ ...CONTACT, phone: '' }, NO_PHONE, OTHER_CONTACT];
    setSearch('?id=job-1');
    render(<ServiceJobPage />);
    await ready();
    await waitFor(() => expect(detailValue('เลขที่').textContent).toBe('120926-22'));
    await waitFor(() => expect(screen.getByRole('button', { name: 'ยังขาด 1 อย่าง' })).toBeInTheDocument());
    fireEvent.change(byId('job-technician')!, { target: { value: 'ช่างสมชาย' } });
    fireEvent.click(printButton());
    expect(await screen.findByText('ยังขาดข้อมูลบางอย่าง')).toBeInTheDocument();
    expect(questionMessage()).toContain('ผู้ติดต่อ คุณสมชาย: ไม่มีเบอร์โทร');
    fireEvent.click(screen.getByRole('button', { name: 'พิมพ์ต่อ' }));
    await waitFor(() => expect(events).toEqual(['put', 'print']));
  });

  it('REPRINT of a saved sheet that was not touched NEVER asks — even with the same two gaps', async () => {
    reopenedJob = { ...SAVED_JOB, equipments: [{ equipmentId: 'eq-1', productName: 'เครื่องชั่ง XYZ', serialNumber: '' }] };
    customerList = [{ ...CONTACT, phone: '' }, NO_PHONE, OTHER_CONTACT];
    setSearch('?id=job-1');
    render(<ServiceJobPage />);
    await ready();
    await waitFor(() => expect(detailValue('เลขที่').textContent).toBe('120926-22'));
    // The sheet lacks a serial and the contact's phone (the bar says so)…
    await waitFor(() => expect(screen.getByRole('button', { name: 'ยังขาด 2 อย่าง' })).toBeInTheDocument());
    // …but printing it saves nothing, so nothing is asked.
    fireEvent.click(printButton());
    await waitFor(() => expect(events).toEqual(['print']));
    expect(questionTitle()).toBeNull();
    await waitFor(() => expect(downloadButton().disabled).toBe(false));
    fireEvent.click(downloadButton());
    await waitFor(() => expect(events).toEqual(['print', 'pdf', 'save:ServiceJob-120926-22.pdf']));
    expect(questionTitle()).toBeNull();
    expect(sent).toHaveLength(0);
  });

  it('SAVE of a saved sheet asks even when it was not touched (the button always asks); บันทึกต่อ sends the PUT', async () => {
    reopenedJob = { ...SAVED_JOB, equipments: [{ equipmentId: 'eq-1', productName: 'เครื่องชั่ง XYZ', serialNumber: '' }] };
    setSearch('?id=job-1');
    render(<ServiceJobPage />);
    await ready();
    await waitFor(() => expect(detailValue('เลขที่').textContent).toBe('120926-22'));
    await waitFor(() => expect(screen.getByRole('button', { name: 'ยังขาด 1 อย่าง' })).toBeInTheDocument());
    fireEvent.click(saveButton());
    expect(await screen.findByText('ยังขาดข้อมูลบางอย่าง')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'บันทึกต่อ' }));
    await waitFor(() => expect(events).toEqual(['put']));
  });

  it('a COMPLETE sheet is never asked: save, print and PDF go straight on', async () => {
    render(<ServiceJobPage />);
    await ready();
    await fill('คุณสมชาย', 'เครื่องชั่ง XYZ');
    fireEvent.click(saveButton());
    await waitFor(() => expect(events).toEqual(['post']));
    expect(questionTitle()).toBeNull();
    expect(requiredDialog()).toBeNull();
    // The sheet is saved and clean now: print and PDF go on with no save and no question.
    await waitFor(() => expect(printButton().disabled).toBe(false));
    fireEvent.click(printButton());
    await waitFor(() => expect(events).toEqual(['post', 'print']));
    await waitFor(() => expect(downloadButton().disabled).toBe(false));
    fireEvent.click(downloadButton());
    await waitFor(() => expect(events).toEqual(['post', 'print', 'pdf', 'save:ServiceJob-120926-22.pdf']));
    expect(questionTitle()).toBeNull();
  });

  it('a complete NEW sheet goes straight to print — saved first, with no question', async () => {
    render(<ServiceJobPage />);
    await ready();
    await fill('คุณสมชาย', 'เครื่องชั่ง XYZ');
    fireEvent.click(printButton());
    await waitFor(() => expect(events).toEqual(['post', 'print']));
    expect(questionTitle()).toBeNull();
  });

  it('the question lists the first 8 and counts the rest', async () => {
    reopenedJob = {
      ...SAVED_JOB,
      equipments: Array.from({ length: 10 }, (_, i) => ({ equipmentId: `eq-x${i}`, productName: `เครื่อง ${i + 1}`, serialNumber: '' })),
    };
    setSearch('?id=job-1');
    render(<ServiceJobPage />);
    await ready();
    await waitFor(() => expect(screen.getByRole('button', { name: 'ยังขาด 10 อย่าง' })).toBeInTheDocument());
    fireEvent.click(saveButton());
    expect(await screen.findByText('ยังขาดข้อมูลบางอย่าง')).toBeInTheDocument();
    const message = questionMessage()!;
    expect(message).toContain('ใบงานนี้ยังขาด 10 อย่าง');
    expect(message.split('\n').filter((l) => l.startsWith('• '))).toHaveLength(8);
    expect(message).toContain('…และอีก 2 อย่าง');
    expect(message).toContain('• เครื่องที่ 8: ');
    expect(message).not.toContain('• เครื่องที่ 9: ');
  });

  it('going on with a save the server refuses toasts the reason and does not ask again', async () => {
    saveFails = true;
    render(<ServiceJobPage />);
    await ready();
    await fill('คุณสมศรี', 'เครื่องชั่ง XYZ');
    fireEvent.click(saveButton());
    fireEvent.click(await screen.findByRole('button', { name: 'บันทึกต่อ' }));
    expect(await screen.findByText(literal('บันทึกไม่สำเร็จ'))).toBeInTheDocument();
    expect(questionTitle()).toBeNull();
    expect(events).toEqual(['post']);
  });
});

// ── A locked sheet never asks and never blocks ───────────────────────────────

describe('a locked sheet (closed or cancelled) prints as it did — no pop-up, no question', () => {
  it('a closed sheet that lacks everything still prints and downloads under its number', async () => {
    reopenedJob = { ...SAVED_JOB, status: 'completed', companyId: '', customerId: '', jobDate: '', equipments: [] };
    setSearch('?id=job-1');
    render(<ServiceJobPage />);
    await ready();
    await waitFor(() => expect(screen.getAllByText(/ปิดงานแล้ว/).length).toBeGreaterThan(0));
    fireEvent.click(printButton());
    await waitFor(() => expect(events).toEqual(['print']));
    await waitFor(() => expect(downloadButton().disabled).toBe(false));
    fireEvent.click(downloadButton());
    await waitFor(() => expect(events).toEqual(['print', 'pdf', 'save:ServiceJob-120926-22.pdf']));
    expect(requiredDialog()).toBeNull();
    expect(questionTitle()).toBeNull();
  });

  it('a cancelled sheet with a machine that has no serial prints with no question', async () => {
    reopenedJob = { ...SAVED_JOB, status: 'cancelled', equipments: [{ equipmentId: 'eq-1', productName: 'เครื่องชั่ง XYZ', serialNumber: '' }] };
    setSearch('?id=job-1');
    render(<ServiceJobPage />);
    await ready();
    await waitFor(() => expect(screen.getByTestId('job-void-mark')).toBeInTheDocument());
    fireEvent.click(printButton());
    await waitFor(() => expect(events).toEqual(['print']));
    expect(questionTitle()).toBeNull();
  });
});
