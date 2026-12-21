import { render, screen, fireEvent, waitFor, within, act, configure } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import ServiceJobPage from '@/app/service-job/page';
import { descriptionLines } from '@/app/service-job/jobSheetParts';

/**
 * ใบ Job — the page, and the sheet it prints (step C.3: the page uses the new
 * JobSheetPaper, drawn on the shared SheetPaper like the quotation).
 *
 * These tests guard the three properties the PAPER depends on, all of which
 * look like styling and are therefore easy to "clean up" out of existence:
 *
 *   • the serial number is never typed — it is copied off the chosen machine,
 *   • the งานที่ทำ column and the description area are left blank to write in,
 *   • an unnamed technician prints as a LINE to write on, not an empty gap.
 *
 * Plus what the page does around the paper: both buttons that put it on paper
 * (พิมพ์ and ดาวน์โหลด PDF) SAVE FIRST, so a sheet is never printed under a
 * number the ledger never minted, and the auth gate, which is the difference
 * between an internal document and a customer list on the open web.
 *
 * What the paper itself draws (its stylesheet, the page-break rule) is guarded
 * in jobSheetPaper.test.tsx and sheetPaperJobOptions.test.tsx; here it is read
 * off the page, by the paper's test ids (`job-paper`, `job-sheet`,
 * `job-paper-docs`, `job-signatures`).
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

// The global mock in __tests__/setup.ts returns a FRESH router on every call,
// so a spy taken from it can never be asserted against.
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

/** What happened, in order: "post" / "put" for a save that reached the server,
 *  "pdf" for paperToPdf, "save:<file>" for pdf.save, "print" for window.print(). */
const events = vi.hoisted(() => [] as string[]);
/** What paperToPdf was handed, looked at the moment it was called. */
const pdf = vi.hoisted(() => ({
  papers: [] as { testId: string | null; text: string }[],
  fail: false,
}));
vi.mock('@/app/quotation/paperPdf', () => ({
  paperToPdf: async (paper: HTMLElement) => {
    events.push('pdf');
    pdf.papers.push({
      testId: paper.getAttribute('data-testid'),
      text: paper.querySelector('[data-testid="job-copy-original"]')?.textContent ?? '',
    });
    if (pdf.fail) throw new Error('the PDF could not be made');
    return { save: (name: string) => events.push(`save:${name}`) };
  },
}));

// ── Fixtures ─────────────────────────────────────────────────────────────────

const COMPANY = { id: 'co-1', name: 'บจก. ตัวอย่าง' };
const OTHER_COMPANY = { id: 'co-2', name: 'บจก. อื่น' };
/** WITH a phone since step S.1: the main contact with no phone is a warning, and a save would ask about it ("ยังขาดข้อมูลบางอย่าง"), which is not what the save tests here are about. */
const CONTACT = { id: 'cust-1', companyId: 'co-1', name: 'คุณสมชาย', phone: '081-111-2222' };
const OTHER_CONTACT = { id: 'cust-2', companyId: 'co-2', name: 'คุณสมหญิง' };
/** Two more contacts of the first company, for the คุณ tests (2026-12-16): one typed with no title, one with a title of its own. */
const PLAIN_CONTACT = { id: 'cust-3', companyId: 'co-1', name: 'พาคุเยน ชังกุ', phone: '081-234-5678' };
const TITLED_CONTACT = { id: 'cust-4', companyId: 'co-1', name: 'นายวิชัย', phone: '' };
const MACHINE = {
  id: 'eq-1',
  customerId: 'cust-1',
  productName: 'เครื่องชั่ง XYZ',
  serialNumber: 'SN-001',
};
const MACHINE_2 = {
  id: 'eq-2',
  customerId: 'cust-1',
  productName: 'เครื่องวัดความชื้น ABC',
  serialNumber: 'SN-002',
};

/** The sheet the server answers a save with. The job NUMBER on it is the
 *  server's, which is the whole point: nothing on the page may invent one. */
const SAVED_JOB = {
  id: 'job-1',
  jobNo: '120926-22',
  status: 'issued',
  companyId: 'co-1',
  customerId: 'cust-1',
  jobDate: '2026-09-12',
  technicianName: '',
  scheduleId: null,
  equipments: [
    { equipmentId: 'eq-1', productName: 'เครื่องชั่ง XYZ', serialNumber: 'SN-001' },
  ],
  // Saved with the sheet since v71 (customer ids, in printed order, without the main contact).
  additionalContactIds: [] as string[],
};

/** What GET /api/service-jobs/next-no answers with. A PREVIEW of the next free
 *  number — it reserves nothing, so it must never end up on the paper. */
let previewJobNo: string | null = '120926-30';
/** The sheet ?id= reopens, when a test sets one. */
let reopenedJob: Record<string, unknown> | null = null;
/** The contacts the list answers with. */
let customerList: Record<string, unknown>[] = [CONTACT, OTHER_CONTACT];
/** The server refuses to save (POST). */
let saveFails = false;
/** The sheet a save (POST or PUT) answers with, when a test sets one — else SAVED_JOB. */
let saveAnswer: Record<string, unknown> | null = null;

function mockFetch() {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'POST' || init?.method === 'PUT') events.push(init.method.toLowerCase());
    if (url === '/api/companies')
      return { ok: true, json: async () => [COMPANY, OTHER_COMPANY] };
    // The note-less list: this page never reads a customer's call log.
    if (url === '/api/customers?fields=list')
      return { ok: true, json: async () => customerList };
    if (url.startsWith('/api/admin/equipments'))
      return { ok: true, json: async () => [MACHINE, MACHINE_2] };
    if (url === '/api/settings/company-profile')
      return {
        ok: true,
        json: async () => ({ phone: '062-000-0000', addressDisplay: 'ที่อยู่จากการตั้งค่า' }),
      };
    if (url.startsWith('/api/service-jobs/next-no'))
      return previewJobNo === null
        ? { ok: false, json: async () => ({ error: 'ไม่สำเร็จ' }) }
        : { ok: true, json: async () => ({ jobNo: previewJobNo }) };
    if (url.startsWith('/api/service-jobs/') && !init)
      return reopenedJob
        ? { ok: true, json: async () => reopenedJob }
        : { ok: false, json: async () => ({ error: 'ไม่พบใบ Job' }) };
    if (url === '/api/service-jobs' && init?.method === 'POST')
      return saveFails
        ? { ok: false, json: async () => ({ error: 'บันทึกไม่สำเร็จ' }) }
        : { ok: true, json: async () => saveAnswer ?? SAVED_JOB };
    if (url.startsWith('/api/service-jobs/') && init?.method === 'PUT')
      return saveFails
        ? { ok: false, json: async () => ({ error: 'บันทึกไม่สำเร็จ' }) }
        : { ok: true, json: async () => saveAnswer ?? reopenedJob ?? SAVED_JOB };
    return { ok: true, json: async () => [] };
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

/** The hydrate effect reads window.location.search directly (the page stays
 *  mounted across query-string changes), so deep links are driven from here. */
function setSearch(search: string) {
  window.history.replaceState({}, '', `/service-job${search}`);
}

/** A literal string as a regex. "เลือกบริษัท..." unescaped would also match
 *  the contact picker's "เลือกบริษัทก่อน", since `.` matches anything. */
const literal = (text: string) => new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));

/** Open a SearchableDropdown by the placeholder on its closed button, then
 *  click the option whose label contains `option`. */
function pick(placeholder: string, option: string) {
  fireEvent.click(screen.getByRole('button', { name: literal(placeholder) }));
  const choices = screen.getAllByRole('button', { name: literal(option) });
  fireEvent.click(choices[choices.length - 1]);
}

/** The company, the contact and then these machines, in this order. */
async function fillSheet(...machineNames: string[]) {
  pick('เลือกบริษัท...', 'บจก. ตัวอย่าง');
  pick('เลือกผู้ติดต่อ...', 'คุณสมชาย');
  await screen.findByRole('button', { name: literal('เลือกเครื่องเพื่อเพิ่มลงในใบ...') });
  for (const name of machineNames) pick('เลือกเครื่องเพื่อเพิ่มลงในใบ...', name);
}

// ── The paper, read off the page ─────────────────────────────────────────────

const paperEl = () => document.querySelector<HTMLElement>('[data-testid="job-paper"]')!;
const originalEl = () => document.querySelector<HTMLElement>('[data-testid="job-copy-original"]')!;
/** The real sheet (the hidden measuring copy has no test ids). In jsdom nothing is measured, so there is exactly one. */
const sheetEl = () =>
  document.querySelector<HTMLElement>('[data-testid="job-copy-original"] [data-testid="job-sheet"]')!;
const docsTable = () => screen.getByTestId('job-paper-docs');
/** The value cell of a row of the ruled box under the title, found by its label. */
const detailValue = (label: string) => {
  const dt = [...sheetEl().querySelectorAll('dl.bn-details dt')].find((el) => el.textContent === label);
  return dt!.nextElementSibling as HTMLElement;
};
/** The cells of each machine row of the paper's table. */
const machineRows = () =>
  [...docsTable().querySelectorAll('tbody tr')].map((tr) => [...tr.children].map((td) => td.textContent));
/** The customer's block of the paper. */
const customerBlock = () => sheetEl().querySelector('.bn-customer')!.textContent ?? '';
/** One "ผู้ติดต่อ …" line per contact on the paper. */
const contactLines = () =>
  [...sheetEl().querySelectorAll('.bn-customer p')]
    .map((p) => p.textContent ?? '')
    .filter((t) => t.startsWith('ผู้ติดต่อ'));
const ruledLines = () => originalEl().querySelectorAll('.bn-rule-line').length;

const downloadButton = () => screen.getByRole('button', { name: /ดาวน์โหลด PDF|กำลังสร้าง PDF/ }) as HTMLButtonElement;
const printButton = () => screen.getByRole('button', { name: /พิมพ์|กำลังเตรียมพิมพ์/ }) as HTMLButtonElement;

/** Give the page's own paints (two animation frames) and timers room to run. */
const settle = (ms = 100) => new Promise((r) => setTimeout(r, ms));

/** The font is still loading — so `prepareForPrint` has to WAIT for it, which is what lets a test see the order of the page's steps. */
function holdFont() {
  let loaded!: () => void;
  const ready = new Promise<void>((r) => {
    loaded = r;
  });
  const fonts = { status: 'loading', ready };
  Object.defineProperty(document, 'fonts', { configurable: true, value: fonts });
  return {
    load() {
      fonts.status = 'loaded';
      loaded();
    },
  };
}

const PAGE_TITLE = 'ใบงานบริการ | Profin Lab';
/** document.title at the moment window.print() was called, one per call. */
let titleAtPrint: string[] = [];
let printSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  auth = { isLoggedIn: true, isLoading: false };
  previewJobNo = '120926-30';
  reopenedJob = null;
  customerList = [CONTACT, OTHER_CONTACT];
  saveFails = false;
  saveAnswer = null;
  events.length = 0;
  pdf.papers.length = 0;
  pdf.fail = false;
  titleAtPrint = [];
  document.title = PAGE_TITLE;
  setSearch('');
  vi.clearAllMocks();
  // jsdom's window.print is a "not implemented" stub.
  printSpy = vi.spyOn(window, 'print').mockImplementation(() => {
    events.push('print');
    titleAtPrint.push(document.title);
  });
  mockFetch();
});

afterEach(() => {
  printSpy.mockRestore();
  delete (document as unknown as { fonts?: unknown }).fonts;
  document.title = '';
  vi.unstubAllGlobals();
});

// ── Auth gate ────────────────────────────────────────────────────────────────

describe('auth gate', () => {
  it('renders only a spinner and redirects when logged out — no customer data on screen', async () => {
    auth = { isLoggedIn: false, isLoading: false };
    render(<ServiceJobPage />);

    await waitFor(() => expect(replace).toHaveBeenCalledWith('/loginlol'));
    // The early return is the point: without it the form paints for a frame
    // and flashes company names and serial numbers before the redirect lands.
    expect(screen.queryByText('เครื่องในใบงานนี้')).not.toBeInTheDocument();
    expect(vi.mocked(fetch)).not.toHaveBeenCalled();
  });

  it('shows the spinner, not the form, while the session is still loading', () => {
    auth = { isLoggedIn: false, isLoading: true };
    render(<ServiceJobPage />);
    expect(replace).not.toHaveBeenCalled();
    expect(screen.queryByText('เครื่องในใบงานนี้')).not.toBeInTheDocument();
  });
});

// ── The printed sheet ────────────────────────────────────────────────────────

describe('the printed sheet', () => {
  it('is the new paper: ONE sheet of ใบบันทึกงานบริการ, the print root, with nothing in English', async () => {
    render(<ServiceJobPage />);
    await screen.findByText('เครื่องในใบงานนี้');

    expect(paperEl()).toBeInTheDocument();
    // The print root: Ctrl+P and the พิมพ์ button print the paper and nothing else.
    expect(paperEl().hasAttribute('data-print-root')).toBe(true);
    expect(within(originalEl()).getByText('ใบบันทึกงานบริการ')).toBeInTheDocument();
    // ONE paper — no copy.
    expect(document.querySelector('[data-testid="job-copy-duplicate"]')).toBeNull();
    // The old sheet said "SERVICE REPORT", "PROFIN LAB SCALE CO., LTD." and "DOC NO." — none of it is on the new one.
    expect(paperEl().textContent).not.toMatch(/SERVICE REPORT/i);
    expect(paperEl().textContent).not.toMatch(/PROFIN LAB SCALE/i);
    expect(paperEl().textContent).not.toMatch(/DOC NO/i);
  });

  it('prints our company, and the address and phone from the settings', async () => {
    render(<ServiceJobPage />);
    await screen.findByText('เครื่องในใบงานนี้');

    expect(within(originalEl()).getByTestId('job-seller-name').textContent).toContain('บริษัท โปรฟิน แล็บสเกล จำกัด');
    // /settings' address and phone, once that fetch has landed (the page's own are only the fallback).
    await waitFor(() =>
      expect(within(originalEl()).getByTestId('job-seller-address').textContent).toContain('ที่อยู่จากการตั้งค่า')
    );
    expect(sheetEl().textContent).toContain('โทร. 062-000-0000');
  });

  it('prints the four columns, with งานที่ทำ present and EMPTY to write in', async () => {
    render(<ServiceJobPage />);
    await screen.findByText('เครื่องในใบงานนี้');

    const headers = within(docsTable())
      .getAllByRole('columnheader')
      .map((th) => th.textContent);
    expect(headers).toEqual(['ลำดับ', 'ชื่อเครื่อง', 'หมายเลขเครื่อง', 'งานที่ทำ']);

    await fillSheet('เครื่องชั่ง XYZ');
    // The last cell of the machine's row is the technician's, written by hand: the system never fills it in.
    expect(machineRows()).toEqual([['1', 'เครื่องชั่ง XYZ', 'SN-001', '']]);
  });

  it('with no machine picked yet, one row says so', async () => {
    render(<ServiceJobPage />);
    await screen.findByText('เครื่องในใบงานนี้');
    expect(machineRows()).toHaveLength(1);
    expect(machineRows()[0].join(' ')).toContain('— ยังไม่ได้เลือกเครื่อง —');
  });

  it('lists the machines in the order they were picked, and the ▲ ▼ buttons change the order on the paper', async () => {
    render(<ServiceJobPage />);
    await screen.findByText('เครื่องในใบงานนี้');

    // Picked second-machine first on purpose: the paper follows the picking, not the list.
    await fillSheet('เครื่องวัดความชื้น ABC', 'เครื่องชั่ง XYZ');
    expect(machineRows()).toEqual([
      ['1', 'เครื่องวัดความชื้น ABC', 'SN-002', ''],
      ['2', 'เครื่องชั่ง XYZ', 'SN-001', ''],
    ]);

    fireEvent.click(screen.getAllByTitle('เลื่อนลง')[0]);
    expect(machineRows()).toEqual([
      ['1', 'เครื่องชั่ง XYZ', 'SN-001', ''],
      ['2', 'เครื่องวัดความชื้น ABC', 'SN-002', ''],
    ]);
  });

  it('carries a ruled description area and ONE customer signature block', async () => {
    render(<ServiceJobPage />);
    await screen.findByText('เครื่องในใบงานนี้');

    // The ruled area: its label, then real bordered lines to write on.
    expect(within(originalEl()).getByText('รายละเอียดงานที่ทำ / หมายเหตุ')).toBeInTheDocument();
    expect(ruledLines()).toBeGreaterThan(0);

    const signatures = screen.getByTestId('job-signatures');
    // Only the customer's signature block — the technician's was removed (2026-09).
    expect(signatures.children).toHaveLength(1);
    expect(signatures.querySelectorAll('.bn-sig-pair')).toHaveLength(1);
    expect(within(signatures).getByText('ผู้รับบริการ')).toBeInTheDocument();
    expect(within(signatures).getByText('วันที่')).toBeInTheDocument();
    expect(signatures.textContent).not.toContain('ช่างผู้ปฏิบัติงาน');
    expect(within(signatures).queryByText('ชื่อตัวบรรจง')).toBeNull();
  });

  it('gives the ruled note area the page the machine table does not use', async () => {
    render(<ServiceJobPage />);
    await screen.findByText('เครื่องในใบงานนี้');

    // The lines are the writing room. A fixed count meant a one-machine sheet
    // printed six lines and left a third of the A4 page blank — paper the
    // technician carries to the site and cannot write on.
    //
    // descriptionLines(n) is the MINIMUM. In jsdom nothing is measured, so each
    // sheet has exactly that many; on the REAL closing sheet the paper grows the
    // area into the room above the signature, up to 12 lines (`ruledNote.fillTo`).
    const empty = ruledLines();
    expect(empty).toBe(descriptionLines(0));
    expect(empty).toBeGreaterThanOrEqual(10);

    await fillSheet('เครื่องชั่ง XYZ');
    const oneMachine = ruledLines();
    expect(oneMachine).toBe(descriptionLines(1));

    pick('เลือกเครื่องเพื่อเพิ่มลงในใบ...', 'เครื่องวัดความชื้น ABC');
    const twoMachines = ruledLines();
    expect(twoMachines).toBe(descriptionLines(2));

    // Each machine takes its own 17mm writing cell in the table, so the note
    // area gives room back as the table grows — and never shrinks to a token.
    expect(twoMachines).toBeLessThan(oneMachine);
    expect(twoMachines).toBeGreaterThanOrEqual(3);
  });

  it('leaves a RULED LINE, not an empty gap, where the customer signs and dates', async () => {
    render(<ServiceJobPage />);
    await screen.findByText('เครื่องในใบงานนี้');

    const signatures = screen.getByTestId('job-signatures');
    // A sign box and a date box, each a line to write on over its role — and nothing printed in them: no picture, no date.
    expect(signatures.querySelectorAll('.bn-sig-box')).toHaveLength(2);
    expect(signatures.querySelectorAll('.bn-sig-line')).toHaveLength(2);
    expect(signatures.querySelector('img')).toBeNull();
    expect(signatures.querySelector('.bn-sig-when')).toBeNull();
  });

  it('names the customer company on the signature block, once a company is chosen', async () => {
    render(<ServiceJobPage />);
    await screen.findByText('เครื่องในใบงานนี้');
    expect(screen.getByTestId('job-signatures').textContent).not.toContain('ในนาม');

    pick('เลือกบริษัท...', 'บจก. ตัวอย่าง');
    expect(screen.getByTestId('job-signatures').textContent).toContain('ในนาม บจก. ตัวอย่าง');
    expect(screen.getByTestId('job-buyer-name').textContent).toBe('บจก. ตัวอย่าง');
  });

  it('leaves the number row saying so until the server has minted a number', async () => {
    render(<ServiceJobPage />);
    await screen.findByText('เครื่องในใบงานนี้');

    // The preview is an ESTIMATE — it reserves nothing. Printing it would put
    // a number on paper that the ledger may hand to somebody else.
    await screen.findByText('120926-30');
    expect(detailValue('เลขที่').textContent).toBe('— ออกเลขที่เมื่อบันทึก —');
    expect(paperEl().textContent).not.toContain('120926-30');
  });

  it('shows the number the SERVER minted, once the sheet is saved', async () => {
    render(<ServiceJobPage />);
    await screen.findByText('เครื่องในใบงานนี้');
    await fillSheet('เครื่องชั่ง XYZ');

    fireEvent.click(screen.getByRole('button', { name: /บันทึกและออกเลขที่ใบ/ }));
    await waitFor(() => expect(detailValue('เลขที่').textContent).toBe('120926-22'));
    expect(paperEl().textContent).not.toContain('ออกเลขที่เมื่อบันทึก');
  });

  it('a blank technician prints as a LINE to write on (`.bn-blank`) — a typed name prints as the name, with no line', async () => {
    render(<ServiceJobPage />);
    await screen.findByText('เครื่องในใบงานนี้');

    // The old sheet's rule (task 5.7): never an empty gap where the technician writes his name by hand.
    expect(detailValue('ช่างผู้ปฏิบัติงาน').querySelectorAll('.bn-blank')).toHaveLength(1);
    expect(detailValue('ช่างผู้ปฏิบัติงาน').textContent).toBe('');

    fireEvent.change(screen.getByPlaceholderText(/เว้นว่างไว้ก็ได้/), { target: { value: 'ช่างสมชาย' } });
    expect(detailValue('ช่างผู้ปฏิบัติงาน').textContent).toBe('ช่างสมชาย');
    expect(detailValue('ช่างผู้ปฏิบัติงาน').querySelector('.bn-blank')).toBeNull();
  });

  it('a reopened sheet: its number, its date as dd/mm/yyyy, the company and the contact', async () => {
    reopenedJob = SAVED_JOB;
    setSearch('?id=job-1');
    render(<ServiceJobPage />);
    await screen.findByText('เครื่องในใบงานนี้');

    await waitFor(() => expect(detailValue('เลขที่').textContent).toBe('120926-22'));
    expect(detailValue('วันที่เข้าบริการ').textContent).toBe('12/09/2026');
    await waitFor(() => expect(screen.getByTestId('job-buyer-name').textContent).toBe('บจก. ตัวอย่าง'));
    await waitFor(() => expect(contactLines()).toEqual(['ผู้ติดต่อ คุณสมชาย โทร. 081-111-2222']));
    expect(machineRows()).toEqual([['1', 'เครื่องชั่ง XYZ', 'SN-001', '']]);
  });

  it('a cancelled sheet carries the ยกเลิก stamp; an issued and a closed one do not', async () => {
    reopenedJob = { ...SAVED_JOB, status: 'cancelled' };
    setSearch('?id=job-1');
    const { unmount } = render(<ServiceJobPage />);
    await screen.findByText('เครื่องในใบงานนี้');
    await waitFor(() => expect(screen.getByTestId('job-void-mark').textContent).toBe('ยกเลิก'));
    unmount();

    for (const status of ['issued', 'completed']) {
      reopenedJob = { ...SAVED_JOB, status };
      const again = render(<ServiceJobPage />);
      await waitFor(() => expect(detailValue('เลขที่').textContent).toBe('120926-22'));
      expect(screen.queryByTestId('job-void-mark'), status).toBeNull();
      again.unmount();
    }
  });
});

// ── The job number ───────────────────────────────────────────────────────────
//
// It is not a field: it is a claim on `used_docnos`, the never-purged ledger
// quotations (QT…) and billing (INV/BN/RC) also draw from. The page shows it
// and the server owns it.

describe('เลขที่ใบงาน (JOB NO.)', () => {
  it('offers NO way to type a job number', async () => {
    render(<ServiceJobPage />);
    await screen.findByText('เครื่องในใบงานนี้');

    // The old free-text field let an admin type `QT150926-03` and burn a
    // quotation number in the shared ledger, permanently.
    expect(screen.queryByPlaceholderText('ระบบจะสร้างให้อัตโนมัติ หรือพิมพ์เอง')).toBeNull();
    for (const box of screen.getAllByRole('textbox')) {
      expect((box as HTMLInputElement).value).not.toMatch(/^\d{6}-\d{2}$/);
    }
  });

  it('SHOWS what number the sheet will carry, straight from the ledger', async () => {
    render(<ServiceJobPage />);
    await screen.findByText('เครื่องในใบงานนี้');

    await waitFor(() =>
      expect(screen.getByTestId('job-no').textContent).toBe('120926-30')
    );
    expect(vi.mocked(fetch)).toHaveBeenCalledWith(
      expect.stringContaining('/api/service-jobs/next-no?date=')
    );
    // …and says plainly that it is only an estimate until บันทึก.
    expect(screen.getByText(/ตัวอย่างเลขที่ถัดไป/)).toBeInTheDocument();
  });

  it('never sends a job number to the server — not even the previewed one', async () => {
    const fetchMock = vi.mocked(fetch);
    render(<ServiceJobPage />);
    await screen.findByText('เครื่องในใบงานนี้');

    await fillSheet('เครื่องชั่ง XYZ');

    fireEvent.click(screen.getByRole('button', { name: /บันทึกและออกเลขที่ใบ/ }));

    await waitFor(() => {
      const post = fetchMock.mock.calls.find(
        (c) => c[0] === '/api/service-jobs' && (c[1] as RequestInit)?.method === 'POST'
      );
      expect(post).toBeTruthy();
      const body = JSON.parse(String((post![1] as RequestInit).body));
      expect(body.jobNo).toBeUndefined();
      expect(JSON.stringify(body)).not.toContain('120926-30');
    });

    // And the sheet then carries the number the SERVER minted.
    await waitFor(() => expect(screen.getByTestId('job-no').textContent).toBe('120926-22'));
  });

  it('REFUSES to print a sheet whose number the database has never seen', async () => {
    // A closed sheet cannot be saved, so there is no way to mint a number for
    // it here — and paper stamped with a number in no row of used_docnos is
    // paper nobody can close. Refuse, in Thai, rather than print it.
    reopenedJob = { ...SAVED_JOB, jobNo: '', status: 'completed' };
    setSearch('?id=job-1');
    render(<ServiceJobPage />);
    await screen.findByText('เครื่องในใบงานนี้');
    await waitFor(() => expect(screen.getAllByText(/ปิดงานแล้ว/).length).toBeGreaterThan(0));

    fireEvent.click(downloadButton());
    expect(await screen.findByText(/ยังไม่มีเลขที่ใบงาน/)).toBeInTheDocument();
    // Nothing was made: no PDF, no save, nothing sent to the printer.
    await settle();
    expect(events).toEqual([]);
    expect(pdf.papers).toHaveLength(0);
  });
});

// ── ดาวน์โหลด PDF ────────────────────────────────────────────────────────────
//
// The PDF is `paperToPdf` of the paper (the quotation's exporter): there is no
// second, hand-made paginator on this page any more.

describe('ดาวน์โหลด PDF', () => {
  it('saves FIRST, then prepares the paper (waiting for the font), then makes the PDF of the paper and saves it under the job number', async () => {
    const font = holdFont();
    render(<ServiceJobPage />);
    await screen.findByText('เครื่องในใบงานนี้');
    await fillSheet('เครื่องชั่ง XYZ');

    fireEvent.click(downloadButton());
    await waitFor(() => expect(events).toEqual(['post']));

    // The save is done; the paper is still being prepared (the font is not in), so no PDF yet — and both buttons are shut.
    await settle();
    expect(events).toEqual(['post']);
    expect(downloadButton().disabled).toBe(true);
    expect(printButton().disabled).toBe(true);

    font.load();
    await waitFor(() => expect(events).toEqual(['post', 'pdf', 'save:ServiceJob-120926-22.pdf']));

    // What paperToPdf was handed: the paper, already carrying the number the save minted (never the "ออกเลขที่เมื่อบันทึก" placeholder).
    expect(pdf.papers).toHaveLength(1);
    expect(pdf.papers[0].testId).toBe('job-paper');
    expect(pdf.papers[0].text).toContain('120926-22');
    expect(pdf.papers[0].text).not.toContain('ออกเลขที่เมื่อบันทึก');

    await waitFor(() => expect(downloadButton().disabled).toBe(false));
    expect(printButton().disabled).toBe(false);
  });

  it('a sheet already saved and not touched is not saved again — the PDF is made straight away', async () => {
    reopenedJob = SAVED_JOB;
    setSearch('?id=job-1');
    render(<ServiceJobPage />);
    await screen.findByText('เครื่องในใบงานนี้');
    await waitFor(() => expect(detailValue('เลขที่').textContent).toBe('120926-22'));

    fireEvent.click(downloadButton());
    await waitFor(() => expect(events).toEqual(['pdf', 'save:ServiceJob-120926-22.pdf']));
  });

  it('a closed sheet cannot be saved, but still downloads under its number', async () => {
    reopenedJob = { ...SAVED_JOB, status: 'completed' };
    setSearch('?id=job-1');
    render(<ServiceJobPage />);
    await screen.findByText('เครื่องในใบงานนี้');
    await waitFor(() => expect(screen.getAllByText(/ปิดงานแล้ว/).length).toBeGreaterThan(0));

    fireEvent.click(downloadButton());
    await waitFor(() => expect(events).toEqual(['pdf', 'save:ServiceJob-120926-22.pdf']));
  });

  it('the file name keeps the number safe for a file system', async () => {
    reopenedJob = { ...SAVED_JOB, jobNo: 'JOB 12/09' };
    setSearch('?id=job-1');
    render(<ServiceJobPage />);
    await screen.findByText('เครื่องในใบงานนี้');
    await waitFor(() => expect(detailValue('เลขที่').textContent).toBe('JOB 12/09'));

    fireEvent.click(downloadButton());
    await waitFor(() => expect(events).toEqual(['pdf', 'save:ServiceJob-JOB_12_09.pdf']));
  });

  it('is REFUSED without a number, in Thai — and nothing is saved to PDF', async () => {
    reopenedJob = { ...SAVED_JOB, jobNo: '', status: 'completed' };
    setSearch('?id=job-1');
    render(<ServiceJobPage />);
    await screen.findByText('เครื่องในใบงานนี้');
    await waitFor(() => expect(screen.getAllByText(/ปิดงานแล้ว/).length).toBeGreaterThan(0));

    fireEvent.click(downloadButton());
    expect(await screen.findByText(literal('ยังไม่มีเลขที่ใบงาน กรุณากดบันทึกก่อนดาวน์โหลด PDF'))).toBeInTheDocument();
    await settle();
    expect(events).toEqual([]);
    expect(downloadButton().disabled).toBe(false);
  });

  it('a save that fails makes no PDF', async () => {
    saveFails = true;
    render(<ServiceJobPage />);
    await screen.findByText('เครื่องในใบงานนี้');
    await fillSheet('เครื่องชั่ง XYZ');

    fireEvent.click(downloadButton());
    expect(await screen.findByText(literal('บันทึกไม่สำเร็จ'))).toBeInTheDocument();
    await settle();
    expect(events).toEqual(['post']);
    await waitFor(() => expect(downloadButton().disabled).toBe(false));
  });

  it('a PDF that cannot be made says so, and the button is free again', async () => {
    pdf.fail = true;
    reopenedJob = SAVED_JOB;
    setSearch('?id=job-1');
    render(<ServiceJobPage />);
    await screen.findByText('เครื่องในใบงานนี้');
    await waitFor(() => expect(detailValue('เลขที่').textContent).toBe('120926-22'));

    fireEvent.click(downloadButton());
    expect(await screen.findByText(literal('สร้าง PDF ไม่สำเร็จ กรุณาลองใหม่'))).toBeInTheDocument();
    expect(events).toEqual(['pdf']);
    await waitFor(() => expect(downloadButton().disabled).toBe(false));
  });
});

// ── พิมพ์ ────────────────────────────────────────────────────────────────────
//
// The paper prints itself (it is the print root), so this button only gets the
// sheet ready: it goes through the SAME save-first gate as the download.

describe('พิมพ์', () => {
  it('is a button beside ดาวน์โหลด PDF — white with an orange border, while the download stays the orange one', async () => {
    render(<ServiceJobPage />);
    await screen.findByText('เครื่องในใบงานนี้');

    expect(printButton().parentElement).toBe(downloadButton().parentElement);
    expect(printButton().className).toContain('bg-white');
    expect(printButton().className).toContain('border-orange-500');
    expect(printButton().className).not.toContain('bg-orange-500');
    expect(downloadButton().className).toContain('bg-orange-500');
  });

  it('saves FIRST, then prepares the paper, then opens the print dialog — with the file name as the title', async () => {
    const font = holdFont();
    render(<ServiceJobPage />);
    await screen.findByText('เครื่องในใบงานนี้');
    await fillSheet('เครื่องชั่ง XYZ');

    fireEvent.click(printButton());
    await waitFor(() => expect(events).toEqual(['post']));

    // Saved, but the paper is not ready (the font is not in): the dialog is not open yet, and both buttons are shut.
    await settle();
    expect(events).toEqual(['post']);
    expect(printButton().disabled).toBe(true);
    expect(downloadButton().disabled).toBe(true);

    font.load();
    await waitFor(() => expect(events).toEqual(['post', 'print']));
    // "Save as PDF" in the print dialog suggests the same name as the download.
    expect(titleAtPrint).toEqual(['ServiceJob-120926-22']);
    // The paper that goes to the printer carries the minted number.
    expect(detailValue('เลขที่').textContent).toBe('120926-22');
    expect(pdf.papers).toHaveLength(0);

    await waitFor(() => expect(printButton().disabled).toBe(false));
    expect(downloadButton().disabled).toBe(false);
  });

  it('a sheet already saved and not touched is printed without saving again', async () => {
    reopenedJob = SAVED_JOB;
    setSearch('?id=job-1');
    render(<ServiceJobPage />);
    await screen.findByText('เครื่องในใบงานนี้');
    await waitFor(() => expect(detailValue('เลขที่').textContent).toBe('120926-22'));

    fireEvent.click(printButton());
    await waitFor(() => expect(events).toEqual(['print']));
  });

  it('a closed sheet cannot be saved, but still prints under its number', async () => {
    reopenedJob = { ...SAVED_JOB, status: 'completed' };
    setSearch('?id=job-1');
    render(<ServiceJobPage />);
    await screen.findByText('เครื่องในใบงานนี้');
    await waitFor(() => expect(screen.getAllByText(/ปิดงานแล้ว/).length).toBeGreaterThan(0));

    fireEvent.click(printButton());
    await waitFor(() => expect(events).toEqual(['print']));
  });

  it('is REFUSED without a number, in Thai, like the download — nothing is printed', async () => {
    reopenedJob = { ...SAVED_JOB, jobNo: '', status: 'completed' };
    setSearch('?id=job-1');
    render(<ServiceJobPage />);
    await screen.findByText('เครื่องในใบงานนี้');
    await waitFor(() => expect(screen.getAllByText(/ปิดงานแล้ว/).length).toBeGreaterThan(0));

    fireEvent.click(printButton());
    expect(await screen.findByText(/ยังไม่มีเลขที่ใบงาน/)).toBeInTheDocument();
    await settle();
    expect(printSpy).not.toHaveBeenCalled();
    expect(events).toEqual([]);
    expect(printButton().disabled).toBe(false);
  });

  it('a save that fails prints nothing', async () => {
    saveFails = true;
    render(<ServiceJobPage />);
    await screen.findByText('เครื่องในใบงานนี้');
    await fillSheet('เครื่องชั่ง XYZ');

    fireEvent.click(printButton());
    expect(await screen.findByText(literal('บันทึกไม่สำเร็จ'))).toBeInTheDocument();
    await settle();
    expect(events).toEqual(['post']);
    expect(printSpy).not.toHaveBeenCalled();
  });

  it('a blocker (no company, no machine…) is told by a pop-up (it was a toast) and prints nothing — as for the download', async () => {
    render(<ServiceJobPage />);
    await screen.findByText('เครื่องในใบงานนี้');

    fireEvent.click(printButton());
    const dialog = await screen.findByRole('alertdialog', { name: 'กรอกข้อมูลให้ครบก่อน' });
    expect(within(dialog).getByText('ยังไม่ได้เลือกบริษัทลูกค้า')).toBeInTheDocument();
    expect(within(dialog).getByText('ยังไม่ได้เลือกเครื่อง')).toBeInTheDocument();
    // The old toast's words are gone.
    expect(screen.queryByText(literal('กรุณาเลือกบริษัทลูกค้า'))).toBeNull();
    await settle();
    expect(events).toEqual([]);
    expect(printSpy).not.toHaveBeenCalled();
  });
});

// ── Ctrl+P ───────────────────────────────────────────────────────────────────
//
// The paper is the print root, so Ctrl+P prints only the paper — on a sheet that
// has not been saved yet, with its on-screen "— ออกเลขที่เมื่อบันทึก —" placeholder
// where the number will be. That is accepted (the buttons are the saved route).
// The file name "Save as PDF" suggests is still the number's, once there is one.

describe('Ctrl+P', () => {
  it('on a saved sheet the print dialog suggests ServiceJob-<number>, and the page title comes back afterwards', async () => {
    reopenedJob = SAVED_JOB;
    setSearch('?id=job-1');
    render(<ServiceJobPage />);
    await screen.findByText('เครื่องในใบงานนี้');
    await waitFor(() => expect(detailValue('เลขที่').textContent).toBe('120926-22'));

    act(() => {
      window.dispatchEvent(new Event('beforeprint'));
    });
    expect(document.title).toBe('ServiceJob-120926-22');
    act(() => {
      window.dispatchEvent(new Event('afterprint'));
    });
    expect(document.title).toBe(PAGE_TITLE);
  });

  it('on a sheet with no number yet the title is left alone — never "ServiceJob-"', async () => {
    render(<ServiceJobPage />);
    await screen.findByText('เครื่องในใบงานนี้');

    act(() => {
      window.dispatchEvent(new Event('beforeprint'));
    });
    expect(document.title).toBe(PAGE_TITLE);
    // …and the paper that would print says that the number comes when the sheet is saved.
    expect(detailValue('เลขที่').textContent).toBe('— ออกเลขที่เมื่อบันทึก —');
  });
});

// ── The chained pickers ──────────────────────────────────────────────────────

describe('บริษัท → ผู้ติดต่อ → เครื่อง', () => {
  it('uses no native <select> anywhere on the page (AGENTS.md)', async () => {
    render(<ServiceJobPage />);
    await screen.findByText('เครื่องในใบงานนี้');
    expect(document.querySelectorAll('select').length).toBe(0);
  });

  it('filters contacts to the chosen company', async () => {
    render(<ServiceJobPage />);
    await screen.findByText('เครื่องในใบงานนี้');

    pick('เลือกบริษัท...', 'บจก. ตัวอย่าง');
    fireEvent.click(screen.getByRole('button', { name: literal('เลือกผู้ติดต่อ...') }));
    expect(screen.getByText('คุณสมชาย')).toBeInTheDocument();
    // The other company's contact is not on the list — a sheet must never name
    // a contact who does not work at the company printed above him.
    expect(screen.queryByText('คุณสมหญิง')).not.toBeInTheDocument();
  });

  it('takes the serial number off the chosen machine and offers no field to type one', async () => {
    render(<ServiceJobPage />);
    await screen.findByText('เครื่องในใบงานนี้');

    await fillSheet('เครื่องชั่ง XYZ');

    // On the sheet, in the หมายเลขเครื่อง column — never typed by the admin.
    expect(within(docsTable()).getByText('SN-001')).toBeInTheDocument();
    expect(machineRows()[0][2]).toBe('SN-001');
  });

  it('refuses the same machine twice, in Thai', async () => {
    render(<ServiceJobPage />);
    await screen.findByText('เครื่องในใบงานนี้');

    await fillSheet('เครื่องชั่ง XYZ');

    // The option is now disabled and says so, so the duplicate cannot even be
    // clicked — the composite PRIMARY KEY behind it is the last line, not the
    // only one.
    fireEvent.click(screen.getByRole('button', { name: literal('เลือกเครื่องเพื่อเพิ่มลงในใบ...') }));
    const option = screen.getByRole('button', { name: /อยู่ในใบนี้แล้ว/ });
    expect(option).toBeDisabled();

    // One row on the sheet, not two.
    expect(machineRows()).toHaveLength(1);
  });
});

// ── Changing the company with no machine on the sheet ────────────────────────
//
// With a machine picked, the change is asked about and clears the contacts (applyPartySwitch). With NO machine it used
// to change the company at once and clear the main contact only — company A's additional contacts stayed, in the form
// and on the paper, under company B.

describe('changing the company with no machine picked', () => {
  beforeEach(() => {
    customerList = [CONTACT, OTHER_CONTACT, PLAIN_CONTACT];
  });

  /** Company A, its contact, and one more of its people — no machine. */
  async function companyWithTwoContacts() {
    render(<ServiceJobPage />);
    await screen.findByText('เครื่องในใบงานนี้');
    pick('เลือกบริษัท...', 'บจก. ตัวอย่าง');
    pick('เลือกผู้ติดต่อ...', 'คุณสมชาย');
    pick('เลือกผู้ติดต่อเพิ่ม...', 'พาคุเยน ชังกุ');
    expect(contactLines()).toEqual([
      'ผู้ติดต่อ คุณสมชาย โทร. 081-111-2222',
      'ผู้ติดต่อ คุณพาคุเยน ชังกุ โทร. 081-234-5678',
    ]);
  }

  it("another company does not keep the old company's additional contacts — not in the form, not on the paper", async () => {
    await companyWithTwoContacts();
    expect(screen.getByText('พาคุเยน ชังกุ')).toBeInTheDocument(); // the chip under the picker

    pick('บจก. ตัวอย่าง', 'บจก. อื่น');

    // The chip and the name are gone from the form…
    expect(screen.queryByText('พาคุเยน ชังกุ')).not.toBeInTheDocument();
    expect(screen.queryByText('คุณสมชาย')).not.toBeInTheDocument();
    // …and from the paper: the new company has no contact picked yet, so no contact line at all.
    expect(contactLines()).toEqual([]);
    expect(customerBlock()).not.toContain('พาคุเยน');
    expect(customerBlock()).not.toContain('คุณสมชาย');
    expect(screen.getByTestId('job-buyer-name').textContent).toBe('บจก. อื่น');
  });

  it('they do not come back when the first company is picked again, and the new company can have its own', async () => {
    await companyWithTwoContacts();
    pick('บจก. ตัวอย่าง', 'บจก. อื่น');
    pick('เลือกผู้ติดต่อ...', 'คุณสมหญิง');
    expect(contactLines()).toEqual(['ผู้ติดต่อ คุณสมหญิง']);

    pick('บจก. อื่น', 'บจก. ตัวอย่าง');
    expect(contactLines()).toEqual([]);
    expect(screen.queryByText('พาคุเยน ชังกุ')).not.toBeInTheDocument();
  });

  it('picking the same company again changes nothing: the contact and the additional one stay', async () => {
    await companyWithTwoContacts();

    pick('บจก. ตัวอย่าง', 'บจก. ตัวอย่าง');

    expect(contactLines()).toEqual([
      'ผู้ติดต่อ คุณสมชาย โทร. 081-111-2222',
      'ผู้ติดต่อ คุณพาคุเยน ชังกุ โทร. 081-234-5678',
    ]);
    expect(screen.getByText('พาคุเยน ชังกุ')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: literal('คุณสมชาย') })).toBeInTheDocument();
  });
});

// ── คุณ before a contact's name on the printed sheet ─────────────────────────
//
// The owner, 2026-12-16: a contact's name printed on a paper always has คุณ in
// front, written with no space; one that already starts with a title is left
// as it is. DISPLAY ONLY: the pickers, the chips and what is saved keep the
// name exactly as the contact's record has it. On the new paper each contact is
// ONE "ผู้ติดต่อ …" line of the customer's block, the phone after it.

describe('คุณ before the contacts on the sheet', () => {
  beforeEach(() => {
    customerList = [CONTACT, OTHER_CONTACT, PLAIN_CONTACT, TITLED_CONTACT];
  });

  it('a contact whose record has no title prints as คุณ… on the sheet, with the phone after it', async () => {
    render(<ServiceJobPage />);
    await screen.findByText('เครื่องในใบงานนี้');

    pick('เลือกบริษัท...', 'บจก. ตัวอย่าง');
    pick('เลือกผู้ติดต่อ...', 'พาคุเยน ชังกุ');

    expect(contactLines()).toEqual(['ผู้ติดต่อ คุณพาคุเยน ชังกุ โทร. 081-234-5678']);
    // The company's name is not a person's: no คุณ.
    expect(screen.getByTestId('job-buyer-name').textContent).toBe('บจก. ตัวอย่าง');
    expect(customerBlock()).not.toContain('คุณบจก.');
  });

  it('the picker itself keeps the bare name — the closed button and the option list never say คุณพาคุเยน', async () => {
    render(<ServiceJobPage />);
    await screen.findByText('เครื่องในใบงานนี้');

    pick('เลือกบริษัท...', 'บจก. ตัวอย่าง');
    pick('เลือกผู้ติดต่อ...', 'พาคุเยน ชังกุ');
    // The closed picker now shows the chosen contact's own name.
    expect(screen.getByRole('button', { name: literal('พาคุเยน ชังกุ') })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /คุณพาคุเยน/ })).toBeNull();
    // …and so does the list when it is opened again.
    fireEvent.click(screen.getByRole('button', { name: literal('พาคุเยน ชังกุ') }));
    expect(screen.queryByRole('button', { name: /คุณพาคุเยน/ })).toBeNull();
    expect(screen.getAllByText('พาคุเยน ชังกุ').length).toBeGreaterThan(0);
  });

  it('a name that already starts with a title is not given a second one — คุณสมชาย and นายวิชัย print as they are', async () => {
    render(<ServiceJobPage />);
    await screen.findByText('เครื่องในใบงานนี้');

    pick('เลือกบริษัท...', 'บจก. ตัวอย่าง');
    pick('เลือกผู้ติดต่อ...', 'คุณสมชาย');
    pick('เลือกผู้ติดต่อเพิ่ม...', 'นายวิชัย');

    expect(contactLines()).toEqual(['ผู้ติดต่อ คุณสมชาย โทร. 081-111-2222', 'ผู้ติดต่อ นายวิชัย']);
    expect(customerBlock()).not.toContain('คุณคุณ');
    expect(customerBlock()).not.toContain('คุณนาย');
  });

  it('every contact of the sheet — the main one and the additional ones — gets it, and the chip in the form does not', async () => {
    render(<ServiceJobPage />);
    await screen.findByText('เครื่องในใบงานนี้');

    pick('เลือกบริษัท...', 'บจก. ตัวอย่าง');
    pick('เลือกผู้ติดต่อ...', 'คุณสมชาย');
    pick('เลือกผู้ติดต่อเพิ่ม...', 'พาคุเยน ชังกุ');

    expect(contactLines()).toEqual([
      'ผู้ติดต่อ คุณสมชาย โทร. 081-111-2222',
      'ผู้ติดต่อ คุณพาคุเยน ชังกุ โทร. 081-234-5678',
    ]);

    // The chip under the picker is on the screen form, outside the sheet: the bare name.
    const chip = screen.getByText('พาคุเยน ชังกุ');
    expect(paperEl().contains(chip)).toBe(false);
    expect(chip.textContent).not.toContain('คุณ');
  });

  it('no contact picked yet: no contact line at all, never a bare คุณ', async () => {
    render(<ServiceJobPage />);
    await screen.findByText('เครื่องในใบงานนี้');

    expect(contactLines()).toEqual([]);
    expect(customerBlock()).not.toContain('คุณ');
  });
});

// ── The people under the main contact are saved with the sheet (v71) ─────────
//
// "ผู้ติดต่อเพิ่มเติม" used to be on the screen and on the paper only: reopen the sheet and they were gone, so a reprint was
// not the paper the customer had signed. They are now part of the document — in what a save sends, in what a reopened sheet
// adopts, and in the fingerprint the leave guard compares (which is also what decides whether พิมพ์ / ดาวน์โหลด PDF save).

describe('additional contacts are part of the sheet (v71)', () => {
  /** A fifth person of the first company — nobody on the reopened sheet, so there is someone left to add. */
  const EXTRA_CONTACT = { id: 'cust-5', companyId: 'co-1', name: 'สมศักดิ์ ใจดี', phone: '' };
  /** The saved sheet the tests reopen: two people under the main contact, in this printed order. */
  const WITH_TWO = { ...SAVED_JOB, additionalContactIds: ['cust-3', 'cust-4'] };
  const THREE_LINES = [
    'ผู้ติดต่อ คุณสมชาย โทร. 081-111-2222',
    'ผู้ติดต่อ คุณพาคุเยน ชังกุ โทร. 081-234-5678',
    'ผู้ติดต่อ นายวิชัย',
  ];
  const LEAVE_TITLE = 'มีการเปลี่ยนแปลงที่ยังไม่ได้บันทึก';

  beforeEach(() => {
    customerList = [CONTACT, OTHER_CONTACT, PLAIN_CONTACT, TITLED_CONTACT, EXTRA_CONTACT];
  });

  /** The saves (POST / PUT) that reached the server, and the body of the last one. */
  const saveCalls = () =>
    vi.mocked(fetch).mock.calls.filter((c) => ['POST', 'PUT'].includes((c[1] as RequestInit | undefined)?.method ?? ''));
  const lastSaveBody = () => {
    const calls = saveCalls();
    return JSON.parse(String((calls[calls.length - 1][1] as RequestInit).body));
  };
  /** "📄 ใบงานบริการที่ออกแล้ว" — leaves through the guard: straight away when the sheet is clean, the question when it is not. */
  const leaveButton = () => screen.getByRole('button', { name: /ใบงานบริการที่ออกแล้ว/ });
  /** The × of the chip under the picker that shows this name. */
  const chipRemove = (name: string) => within(screen.getByText(name)).getByRole('button', { name: '×' });
  const expectClean = () => {
    fireEvent.click(leaveButton());
    expect(push).toHaveBeenCalledWith('/service-job/saved');
    expect(screen.queryByText(LEAVE_TITLE)).toBeNull();
  };
  const expectDirty = () => {
    fireEvent.click(leaveButton());
    expect(screen.getByText(LEAVE_TITLE)).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  };

  /** Reopen a saved sheet and wait until the contacts' names have arrived (the paper prints them from the customer list). */
  async function reopen(job: Record<string, unknown>, lines: string[] = THREE_LINES) {
    reopenedJob = job;
    setSearch('?id=job-1');
    render(<ServiceJobPage />);
    await screen.findByText('เครื่องในใบงานนี้');
    await waitFor(() => expect(contactLines()).toEqual(lines));
  }

  // ── What a save sends ──────────────────────────────────────────────────────

  it('a save sends the people as ids, in the order they were picked — after the main contact is chosen', async () => {
    saveAnswer = { ...SAVED_JOB, additionalContactIds: ['cust-4', 'cust-3'] };
    render(<ServiceJobPage />);
    await screen.findByText('เครื่องในใบงานนี้');
    await fillSheet('เครื่องชั่ง XYZ');
    pick('เลือกผู้ติดต่อเพิ่ม...', 'นายวิชัย');
    pick('เลือกผู้ติดต่อเพิ่ม...', 'พาคุเยน ชังกุ');

    fireEvent.click(screen.getByRole('button', { name: /บันทึกและออกเลขที่ใบ/ }));
    await waitFor(() => expect(events).toEqual(['post']));

    expect(lastSaveBody()).toMatchObject({
      companyId: 'co-1',
      customerId: 'cust-1',
      equipmentIds: ['eq-1'],
      additionalContactIds: ['cust-4', 'cust-3'],
    });
  });

  it('a sheet with none sends an EMPTY list, not a missing key', async () => {
    render(<ServiceJobPage />);
    await screen.findByText('เครื่องในใบงานนี้');
    await fillSheet('เครื่องชั่ง XYZ');
    fireEvent.click(screen.getByRole('button', { name: /บันทึกและออกเลขที่ใบ/ }));
    await waitFor(() => expect(events).toEqual(['post']));
    expect(lastSaveBody().additionalContactIds).toEqual([]);
  });

  it('taking the last person off a saved sheet and saving sends [] — that is how a list is cleared', async () => {
    await reopen(WITH_TWO);
    fireEvent.click(chipRemove('พาคุเยน ชังกุ'));
    fireEvent.click(chipRemove('นายวิชัย'));
    saveAnswer = { ...SAVED_JOB, additionalContactIds: [] };
    fireEvent.click(screen.getByRole('button', { name: /บันทึกการแก้ไข/ }));
    await waitFor(() => expect(events).toEqual(['put']));
    expect(lastSaveBody().additionalContactIds).toEqual([]);
  });

  // ── A reopened sheet ───────────────────────────────────────────────────────

  it('a reopened sheet shows its people as chips under the picker AND prints them, in the saved order', async () => {
    await reopen(WITH_TWO);

    // The chips are the form's: the bare names, each with its ×.
    expect(screen.getByText('พาคุเยน ชังกุ')).toBeInTheDocument();
    expect(screen.getByText('นายวิชัย')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: '×' })).toHaveLength(2);
    // The paper: the main contact, then the saved people in their printed order.
    expect(contactLines()).toEqual(THREE_LINES);
  });

  it('a reopened sheet is clean: the leave guard does not ask', async () => {
    await reopen(WITH_TWO);
    expectClean();
  });

  it('a reopened sheet is printed and downloaded without being saved again', async () => {
    await reopen(WITH_TWO);

    fireEvent.click(printButton());
    await waitFor(() => expect(events).toEqual(['print']));
    await waitFor(() => expect(printButton().disabled).toBe(false));
    fireEvent.click(downloadButton());
    await waitFor(() => expect(events).toEqual(['print', 'pdf', 'save:ServiceJob-120926-22.pdf']));
    // No PUT at any point, and no "ยังขาดข้อมูลบางอย่าง" question — nothing was going to be saved.
    expect(saveCalls()).toHaveLength(0);
    expect(screen.queryByText('ยังขาดข้อมูลบางอย่าง')).toBeNull();
  });

  it('a saved answer without the key (an older build, a sheet from before v71) still opens — with no people and clean', async () => {
    const legacy: Record<string, unknown> = { ...SAVED_JOB };
    delete legacy.additionalContactIds;
    await reopen(legacy, ['ผู้ติดต่อ คุณสมชาย โทร. 081-111-2222']);

    expect(screen.queryAllByRole('button', { name: '×' })).toHaveLength(0);
    expectClean();
    fireEvent.click(printButton());
    await waitFor(() => expect(events).toEqual(['print']));
  });

  // ── A change is a change ───────────────────────────────────────────────────

  it('adding a person to a saved sheet makes it changed — the leave guard asks, and printing saves it first, with the list', async () => {
    await reopen(WITH_TWO);
    pick('เลือกผู้ติดต่อเพิ่ม...', 'สมศักดิ์ ใจดี');
    expect(screen.getByText('สมศักดิ์ ใจดี')).toBeInTheDocument();
    expectDirty();
    // Stay on the page, then print: the print saves the sheet first (it is changed), carrying the new list.
    fireEvent.click(screen.getByRole('button', { name: /อยู่ต่อในหน้านี้/ }));
    saveAnswer = { ...SAVED_JOB, additionalContactIds: ['cust-3', 'cust-4', 'cust-5'] };
    fireEvent.click(printButton());
    await waitFor(() => expect(events).toEqual(['put', 'print']));
    expect(lastSaveBody().additionalContactIds).toEqual(['cust-3', 'cust-4', 'cust-5']);
  });

  it('taking a person off a saved sheet makes it changed, and the save sends the shorter list', async () => {
    await reopen(WITH_TWO);
    fireEvent.click(chipRemove('พาคุเยน ชังกุ'));
    expect(screen.queryByText('พาคุเยน ชังกุ')).toBeNull();
    expect(contactLines()).toEqual(['ผู้ติดต่อ คุณสมชาย โทร. 081-111-2222', 'ผู้ติดต่อ นายวิชัย']);
    expectDirty();

    fireEvent.click(screen.getByRole('button', { name: /อยู่ต่อในหน้านี้/ }));
    saveAnswer = { ...SAVED_JOB, additionalContactIds: ['cust-4'] };
    fireEvent.click(screen.getByRole('button', { name: /บันทึกการแก้ไข/ }));
    await waitFor(() => expect(events).toEqual(['put']));
    expect(lastSaveBody().additionalContactIds).toEqual(['cust-4']);
  });

  it('the fingerprint is the list as printed: putting the last one back is clean again, putting the first one back at the end is not', async () => {
    await reopen(WITH_TWO);

    // The last one off and on again: the same list, so the same sheet.
    fireEvent.click(chipRemove('นายวิชัย'));
    pick('เลือกผู้ติดต่อเพิ่ม...', 'นายวิชัย');
    expectClean();
  });

  it('…but the first one off and on again moves it to the end — the paper would print in another order, so it is a change', async () => {
    await reopen(WITH_TWO);
    fireEvent.click(chipRemove('พาคุเยน ชังกุ'));
    pick('เลือกผู้ติดต่อเพิ่ม...', 'พาคุเยน ชังกุ');
    expect(contactLines()).toEqual([
      'ผู้ติดต่อ คุณสมชาย โทร. 081-111-2222',
      'ผู้ติดต่อ นายวิชัย',
      'ผู้ติดต่อ คุณพาคุเยน ชังกุ โทร. 081-234-5678',
    ]);
    expectDirty();
  });

  // ── After a save ───────────────────────────────────────────────────────────

  it('after a save the sheet is clean again, and printing it does not save it a second time', async () => {
    saveAnswer = { ...SAVED_JOB, additionalContactIds: ['cust-3'] };
    render(<ServiceJobPage />);
    await screen.findByText('เครื่องในใบงานนี้');
    await fillSheet('เครื่องชั่ง XYZ');
    pick('เลือกผู้ติดต่อเพิ่ม...', 'พาคุเยน ชังกุ');

    fireEvent.click(screen.getByRole('button', { name: /บันทึกและออกเลขที่ใบ/ }));
    await waitFor(() => expect(events).toEqual(['post']));
    await screen.findByRole('button', { name: /บันทึกการแก้ไข/ });

    expect(screen.getByText('พาคุเยน ชังกุ')).toBeInTheDocument();
    expectClean();
    fireEvent.click(printButton());
    await waitFor(() => expect(events).toEqual(['post', 'print']));
  });

  it('the sheet adopts the list the SERVER answered with — a person the server left out is gone from the form and the paper', async () => {
    // The page sent cust-3; the server answers with an empty list (say, the person was deleted meanwhile).
    saveAnswer = { ...SAVED_JOB, additionalContactIds: [] };
    render(<ServiceJobPage />);
    await screen.findByText('เครื่องในใบงานนี้');
    await fillSheet('เครื่องชั่ง XYZ');
    pick('เลือกผู้ติดต่อเพิ่ม...', 'พาคุเยน ชังกุ');
    expect(contactLines()).toHaveLength(2);

    fireEvent.click(screen.getByRole('button', { name: /บันทึกและออกเลขที่ใบ/ }));
    await waitFor(() => expect(events).toEqual(['post']));
    await screen.findByRole('button', { name: /บันทึกการแก้ไข/ });

    expect(screen.queryByText('พาคุเยน ชังกุ')).toBeNull();
    expect(contactLines()).toEqual(['ผู้ติดต่อ คุณสมชาย โทร. 081-111-2222']);
    expectClean();
  });

  // ── A closed or cancelled sheet ────────────────────────────────────────────

  it.each(['completed', 'cancelled'] as const)('a %s sheet shows its people and prints them — with no × to take one off', async (status) => {
    await reopen({ ...WITH_TWO, status });

    expect(screen.getByText('พาคุเยน ชังกุ')).toBeInTheDocument();
    expect(screen.getByText('นายวิชัย')).toBeInTheDocument();
    expect(screen.queryAllByRole('button', { name: '×' })).toHaveLength(0);
    expect(contactLines()).toEqual(THREE_LINES);

    fireEvent.click(printButton());
    await waitFor(() => expect(events).toEqual(['print']));
    expect(saveCalls()).toHaveLength(0);
  });
});
