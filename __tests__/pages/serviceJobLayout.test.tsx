/**
 * /service-job — step S.2, the form's layout (the owner, 2026-12-17: "ใบงานบริการด้วยทำให้ใช้งานง่ายเหมือนใบเสนอราคา"), the purchase order's step P.5 on the job sheet:
 *   • the form is three NUMBERED sections (the quotation's SectionHeading and SECTION card, its shared form styles on every box), every id / test id kept;
 *   • below xl (1280 px) a tablist — แก้ไข | ดูตัวอย่าง — shows the form or the paper, one at a time: only CSS classes hide the other pane, the paper is
 *     NEVER display:none (it measures its own copy to cut its sheets), the page remembers its scroll per view, the arrow keys move between the tabs, and a
 *     jump (a click on the paper, the pop-up's ไปกรอก) brings the form back;
 *   • a LOCKED sheet (closed or cancelled) keeps its look — the form (read-only) beside the paper, in the same two columns — so it has the tabs too;
 *   • the paper's column keeps its sticky scroll at xl and up.
 * The jumps, the bar, the pop-up and the gates have their own file (serviceJobJump); the rest of the page (the serial number is never typed, save-first, the
 * number is the server's) is in serviceJobSheet.
 */
import { render, screen, fireEvent, waitFor, within, configure } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import ServiceJobPage from '@/app/service-job/page';
import { SECTION, PICKER, INPUT, LABEL, DATE_INPUT } from '@/app/quotation/formStyles';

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

vi.mock('@/app/quotation/paperPdf', () => ({
  paperToPdf: async () => ({ save: () => {} }),
}));

// ── Fixtures ─────────────────────────────────────────────────────────────────

const COMPANY = { id: 'co-1', name: 'บจก. ตัวอย่าง' };
const OTHER_COMPANY = { id: 'co-2', name: 'บจก. อื่น' };
const CONTACT = { id: 'cust-1', companyId: 'co-1', name: 'คุณสมชาย', phone: '081-234-5678' };
const OTHER_CONTACT = { id: 'cust-2', companyId: 'co-2', name: 'คุณสมหญิง', phone: '082-000-0000' };
const MACHINE = { id: 'eq-1', customerId: 'cust-1', productName: 'เครื่องชั่ง XYZ', serialNumber: 'SN-001' };
const MACHINE_2 = { id: 'eq-2', customerId: 'cust-1', productName: 'เครื่องวัดความชื้น ABC', serialNumber: 'SN-002' };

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

function mockFetch() {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/companies') return { ok: true, json: async () => [COMPANY, OTHER_COMPANY] };
    if (url === '/api/customers?fields=list') return { ok: true, json: async () => [CONTACT, OTHER_CONTACT] };
    if (url.startsWith('/api/admin/equipments')) return { ok: true, json: async () => [MACHINE, MACHINE_2] };
    if (url === '/api/settings/company-profile') return { ok: true, json: async () => ({ phone: '062-000-0000', addressDisplay: 'ที่อยู่จากการตั้งค่า' }) };
    if (url.startsWith('/api/service-jobs/next-no')) return { ok: true, json: async () => ({ jobNo: '120926-30' }) };
    if (url.startsWith('/api/service-jobs/') && !init)
      return reopenedJob ? { ok: true, json: async () => reopenedJob } : { ok: false, json: async () => ({ error: 'ไม่พบใบ Job' }) };
    if (url === '/api/service-jobs' && init?.method === 'POST') return { ok: true, json: async () => SAVED_JOB };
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
const pickContact = () => pick('เลือกผู้ติดต่อ...', 'คุณสมชาย');
async function pickMachines(...names: string[]) {
  await screen.findByRole('button', { name: literal('เลือกเครื่องเพื่อเพิ่มลงในใบ...') });
  for (const name of names) pick('เลือกเครื่องเพื่อเพิ่มลงในใบ...', name);
}

// ── The page and the paper, read off the DOM ─────────────────────────────────

const ready = () => screen.findByText('เครื่องในใบงานนี้');
const byId = (id: string) => document.getElementById(id);
const activeId = () => (document.activeElement as HTMLElement | null)?.id ?? '';
const paperEl = () => document.querySelector<HTMLElement>('[data-testid="job-paper"]')!;
const sheetEl = () => document.querySelector<HTMLElement>('[data-testid="job-copy-original"] [data-testid="job-sheet"]')!;
const detailLabel = (label: string) => [...sheetEl().querySelectorAll('dl.bn-details dt')].find((el) => el.textContent === label) as HTMLElement;
const detailValue = (label: string) => detailLabel(label).nextElementSibling as HTMLElement;
const customerBlock = () => sheetEl().querySelector<HTMLElement>('.bn-customer')!;
const click = (el: Element) => fireEvent.click(el);

const saveButton = () => screen.getByRole('button', { name: /บันทึกและออกเลขที่ใบ|บันทึกการแก้ไข/ });

const tab = (key: 'edit' | 'preview') => document.getElementById(`job-tab-${key}`) as HTMLButtonElement;
const editPane = () => document.getElementById('job-edit-pane') as HTMLElement;
const previewPane = () => document.getElementById('job-preview-pane') as HTMLElement;
const layout = () => screen.getByTestId('job-layout');
/** The class tokens of an element (a class string is compared by whole tokens, so "max-xl:hidden" never matches "hidden"). */
const tokens = (el: HTMLElement) => el.className.split(/\s+/).filter(Boolean);
const words = (classes: string) => classes.split(/\s+/).filter(Boolean);

/** The page of a saved sheet (?id=), with the status given — and wait until it is the one on screen. */
async function openSaved(status: 'issued' | 'completed' | 'cancelled') {
  reopenedJob = { ...SAVED_JOB, status };
  setSearch('?id=job-1');
  render(<ServiceJobPage />);
  await ready();
  await waitFor(() => expect(detailValue('เลขที่').textContent).toBe('120926-22'));
}

beforeEach(() => {
  auth = { isLoggedIn: true, isLoading: false };
  reopenedJob = null;
  setSearch('');
  vi.clearAllMocks();
  mockFetch();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.title = '';
});

// ── Numbered sections ────────────────────────────────────────────────────────

describe('the form is three numbered sections, like the quotation\'s', () => {
  const SECTIONS: Array<[string, string, string]> = [
    ['job-section-customer', '1', 'ลูกค้า'],
    ['job-section-info', '2', 'ข้อมูลใบงาน'],
    ['job-section-machines', '3', 'เครื่องในใบงานนี้'],
  ];

  it('each section has its number badge and its heading, in this order', async () => {
    render(<ServiceJobPage />);
    await ready();
    const found = [...document.querySelectorAll<HTMLElement>('section[id^="job-section-"]')].map((s) => s.id);
    expect(found).toEqual(SECTIONS.map(([id]) => id));
    for (const [id, n, text] of SECTIONS) {
      const section = byId(id)!;
      const badge = within(section).getByTestId('section-badge');
      expect(badge.textContent).toBe(n);
      expect(badge.getAttribute('aria-hidden')).toBe('true');
      // The heading's accessible name is its words alone — the badge is decoration.
      expect(within(section).getByRole('heading', { name: text })).toBeInTheDocument();
    }
    expect(screen.getAllByTestId('section-badge')).toHaveLength(3);
  });

  it('every section is the quotation\'s card, and the form has no native <select>', async () => {
    render(<ServiceJobPage />);
    await ready();
    for (const [id] of SECTIONS) expect(byId(id)!.className).toContain(SECTION);
    expect(document.querySelectorAll('select')).toHaveLength(0);
  });

  it('the machine count stays on the machines\' heading row, and follows the picks', async () => {
    render(<ServiceJobPage />);
    await ready();
    const section = byId('job-section-machines')!;
    const row = () => within(section).getByRole('heading', { name: 'เครื่องในใบงานนี้' }).parentElement!.parentElement!;
    expect(within(row()).getByText('0 เครื่อง')).toBeInTheDocument();
    pickCompany();
    pickContact();
    await pickMachines('เครื่องชั่ง XYZ');
    expect(within(row()).getByText('1 เครื่อง')).toBeInTheDocument();
  });

  it('the boxes wear the shared form styles — the dropdowns PICKER, the technician INPUT, the date DATE_INPUT, the labels LABEL', async () => {
    render(<ServiceJobPage />);
    await ready();
    for (const id of ['job-company', 'job-contact', 'job-add-machine']) {
      const cls = tokens(byId(id)!);
      for (const t of words(PICKER)) expect(cls, `${id} ${t}`).toContain(t);
    }
    const technician = tokens(byId('job-technician')!);
    for (const t of words(INPUT)) expect(technician, `technician ${t}`).toContain(t);
    const date = tokens(byId('job-date')!);
    for (const t of words(DATE_INPUT)) expect(date, `date ${t}`).toContain(t);
    for (const label of ['บริษัทลูกค้า *', 'ผู้ติดต่อ *', 'วันที่เข้าบริการ *', 'เพิ่มเครื่อง']) {
      const cls = tokens(screen.getByText(label));
      for (const t of words(LABEL)) expect(cls, `${label} ${t}`).toContain(t);
    }
  });

  it('keeps every id and test id of step S.1', async () => {
    render(<ServiceJobPage />);
    await ready();
    for (const id of ['job-company', 'job-contact', 'job-date', 'job-technician', 'job-add-machine', 'job-paper-live']) {
      expect(byId(id), id).not.toBeNull();
    }
    expect(screen.getByTestId('job-no')).toBeInTheDocument();
    expect(screen.getByTestId('job-date-box')).toBeInTheDocument();
    expect(screen.getByTestId('job-date-box').contains(byId('job-date'))).toBe(true);
    // The bar still stands at the bottom of the form pane.
    expect(editPane().contains(screen.getByTestId('job-missing-bar'))).toBe(true);
    // A picked machine still has its card with its id.
    pickCompany();
    pickContact();
    await pickMachines('เครื่องชั่ง XYZ');
    expect(byId('job-machine-eq-1')!.getAttribute('tabindex')).toBe('-1');
    expect(editPane().contains(byId('job-machine-eq-1'))).toBe(true);
  });
});

// ── Edit / preview below xl ──────────────────────────────────────────────────

describe('below xl a tablist shows the form or the paper, one at a time', () => {
  it('a new sheet has the two tabs, แก้ไข selected, in a strip that only shows below xl', async () => {
    render(<ServiceJobPage />);
    await ready();
    const list = screen.getByRole('tablist', { name: 'มุมมอง' });
    expect(tokens(list.parentElement!.parentElement!)).toContain('xl:hidden');
    expect(within(list).getAllByRole('tab').map((t) => t.textContent)).toEqual(['แก้ไข', 'ดูตัวอย่าง']);
    expect(tab('edit').getAttribute('aria-selected')).toBe('true');
    expect(tab('preview').getAttribute('aria-selected')).toBe('false');
    // Roving tab stop: only the selected tab is in the tab order.
    expect(tab('edit').tabIndex).toBe(0);
    expect(tab('preview').tabIndex).toBe(-1);
    expect(tab('edit').getAttribute('aria-controls')).toBe('job-edit-pane');
    expect(tab('preview').getAttribute('aria-controls')).toBe('job-preview-pane');
  });

  it('the tabs are in the sticky toolbar, with the buttons, so they stay in view while either pane is scrolled', async () => {
    render(<ServiceJobPage />);
    await ready();
    let bar: HTMLElement | null = tab('edit');
    while (bar && !tokens(bar).includes('sticky')) bar = bar.parentElement;
    expect(bar).not.toBeNull();
    expect(bar!.contains(saveButton())).toBe(true);
    expect(bar!.contains(screen.getByRole('button', { name: /ดาวน์โหลด PDF/ }))).toBe(true);
  });

  it('in แก้ไข the form shows and the paper is moved off-screen and invisible — never display:none', async () => {
    render(<ServiceJobPage />);
    await ready();
    expect(tokens(editPane())).not.toContain('max-xl:hidden');
    const paper = tokens(previewPane());
    for (const c of ['max-xl:fixed', 'max-xl:-left-[10000px]', 'max-xl:invisible']) expect(paper, c).toContain(c);
    expect(paper).not.toContain('max-xl:hidden');
    expect(paper).not.toContain('hidden');
    // The paper is in the page in both views (it measures its own copy there).
    expect(previewPane().contains(paperEl())).toBe(true);
    expect(previewPane().contains(byId('job-paper-live'))).toBe(true);
    expect(editPane().contains(byId('job-company'))).toBe(true);
    expect(editPane().contains(paperEl())).toBe(false);
  });

  it('in ดูตัวอย่าง the form is hidden by CSS class only, and the paper is in view', async () => {
    render(<ServiceJobPage />);
    await ready();
    click(tab('preview'));
    expect(tab('preview').getAttribute('aria-selected')).toBe('true');
    expect(tab('edit').getAttribute('aria-selected')).toBe('false');
    expect(tab('preview').tabIndex).toBe(0);
    expect(tab('edit').tabIndex).toBe(-1);
    expect(tokens(editPane())).toContain('max-xl:hidden');
    const paper = tokens(previewPane());
    for (const c of ['max-xl:fixed', 'max-xl:-left-[10000px]', 'max-xl:invisible', 'max-xl:hidden', 'hidden']) expect(paper, c).not.toContain(c);
    // Nothing was unmounted: the form is still there, and so is the paper.
    expect(byId('job-company')).not.toBeNull();
    expect(previewPane().contains(paperEl())).toBe(true);
    // And back.
    click(tab('edit'));
    expect(tokens(editPane())).not.toContain('max-xl:hidden');
    expect(tokens(previewPane())).toContain('max-xl:invisible');
  });

  it('what was typed in แก้ไข is on the paper in ดูตัวอย่าง, and survives the round trip', async () => {
    render(<ServiceJobPage />);
    await ready();
    fireEvent.change(byId('job-technician')!, { target: { value: 'ช่างสลับหน้า' } });
    click(tab('preview'));
    expect(previewPane().textContent).toContain('ช่างสลับหน้า');
    click(tab('edit'));
    expect((byId('job-technician') as HTMLInputElement).value).toBe('ช่างสลับหน้า');
  });

  it('the arrow keys move between the two tabs and focus the one reached; Home and End go to the first and the last', async () => {
    render(<ServiceJobPage />);
    await ready();
    tab('edit').focus();
    fireEvent.keyDown(tab('edit'), { key: 'ArrowRight' });
    expect(tab('preview').getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(tab('preview'));
    fireEvent.keyDown(tab('preview'), { key: 'ArrowLeft' });
    expect(tab('edit').getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(tab('edit'));
    fireEvent.keyDown(tab('edit'), { key: 'End' });
    expect(tab('preview').getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(tab('preview'));
    fireEvent.keyDown(tab('preview'), { key: 'Home' });
    expect(tab('edit').getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(tab('edit'));
    // Any other key does nothing.
    fireEvent.keyDown(tab('edit'), { key: 'a' });
    expect(tab('edit').getAttribute('aria-selected')).toBe('true');
    expect(tokens(editPane())).not.toContain('max-xl:hidden');
  });

  it('a click on the paper (a jump) switches back to แก้ไข and puts the cursor in the box', async () => {
    render(<ServiceJobPage />);
    await ready();
    click(tab('preview'));
    expect(tokens(editPane())).toContain('max-xl:hidden');
    click(detailValue('ช่างผู้ปฏิบัติงาน'));
    expect(tab('edit').getAttribute('aria-selected')).toBe('true');
    expect(tokens(editPane())).not.toContain('max-xl:hidden');
    expect(tokens(previewPane())).toContain('max-xl:invisible');
    await waitFor(() => expect(activeId()).toBe('job-technician'));
  });

  it('…the customer block too (the company box), and a machine\'s row (its card)', async () => {
    render(<ServiceJobPage />);
    await ready();
    pickCompany();
    pickContact();
    await pickMachines('เครื่องชั่ง XYZ', 'เครื่องวัดความชื้น ABC');
    click(tab('preview'));
    click(customerBlock());
    expect(tab('edit').getAttribute('aria-selected')).toBe('true');
    await waitFor(() => expect(activeId()).toBe('job-company'));
    click(tab('preview'));
    click(sheetEl().querySelectorAll('tbody tr')[1]);
    expect(tab('edit').getAttribute('aria-selected')).toBe('true');
    await waitFor(() => expect(activeId()).toBe('job-machine-eq-2'));
  });

  it('the pop-up\'s ไปกรอก, pressed from ดูตัวอย่าง, brings the form back and goes to the first thing lacking', async () => {
    render(<ServiceJobPage />);
    await ready();
    click(tab('preview'));
    // The toolbar is above both views: a save with no company, contact or machine opens the pop-up.
    click(saveButton());
    const dialog = await screen.findByRole('alertdialog', { name: 'กรอกข้อมูลให้ครบก่อน' });
    click(within(dialog).getByRole('button', { name: 'ไปกรอก' }));
    expect(tab('edit').getAttribute('aria-selected')).toBe('true');
    expect(tokens(editPane())).not.toContain('max-xl:hidden');
    await waitFor(() => expect(activeId()).toBe('job-company'));
  });

  it('a jump that is already in แก้ไข does not touch the scroll', async () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    render(<ServiceJobPage />);
    await ready();
    click(detailValue('ช่างผู้ปฏิบัติงาน'));
    expect(tab('edit').getAttribute('aria-selected')).toBe('true');
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('the page remembers where it was scrolled in each view, and goes back there', async () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    try {
      render(<ServiceJobPage />);
      await ready();
      // Scrolled 340 px down the form, then to the paper: the paper's own memory (top) is restored…
      Object.defineProperty(window, 'scrollY', { configurable: true, value: 340 });
      click(tab('preview'));
      expect(scrollTo).toHaveBeenLastCalledWith(0, 0);
      // …and back to the form, at 340 again (the paper was left at 0).
      Object.defineProperty(window, 'scrollY', { configurable: true, value: 0 });
      click(tab('edit'));
      expect(scrollTo).toHaveBeenLastCalledWith(0, 340);
    } finally {
      Object.defineProperty(window, 'scrollY', { configurable: true, value: 0 });
    }
  });

  it('pressing the tab already shown changes nothing', async () => {
    render(<ServiceJobPage />);
    await ready();
    click(tab('edit'));
    expect(tokens(editPane())).not.toContain('max-xl:hidden');
    expect(tokens(previewPane())).toContain('max-xl:invisible');
    click(tab('preview'));
    click(tab('preview'));
    expect(tokens(editPane())).toContain('max-xl:hidden');
    expect(tokens(previewPane())).not.toContain('max-xl:invisible');
  });

  it('printing is not lost to the off-screen pane: the page\'s print rule puts the pane back in the flow', async () => {
    render(<ServiceJobPage />);
    await ready();
    // Below xl the pane is `position: fixed` at -10000px in the แก้ไข view, and the paper's print root is absolute (against the nearest positioned
    // ancestor) — so in print the pane must be an ordinary box again, as the quotation's page does.
    const css = [...document.querySelectorAll('style')].map((s) => s.textContent ?? '').join('\n');
    const rule = css.match(/@media print\s*\{[^@]*#job-preview-pane\s*\{([^}]*)\}/);
    expect(rule, 'a print rule for #job-preview-pane').not.toBeNull();
    for (const decl of ['position: static !important', 'left: auto !important', 'top: auto !important', 'width: auto !important', 'overflow: visible !important']) {
      expect(rule![1], decl).toContain(decl);
    }
  });
});

// ── The paper's column keeps its sticky scroll ───────────────────────────────

describe('the paper\'s column keeps its sticky scroll at xl and up', () => {
  const STICKY = ['xl:sticky', 'xl:top-[90px]', 'xl:max-h-[calc(100vh-100px)]', 'xl:overflow-y-auto', 'overflow-x-auto'];

  it('is the two-column grid, the form at 420 px and the paper beside it', async () => {
    render(<ServiceJobPage />);
    await ready();
    const cls = tokens(layout());
    expect(cls).toContain('grid');
    expect(cls).toContain('grid-cols-1');
    expect(cls).toContain('items-start');
    expect(cls).toContain('xl:grid-cols-[420px_1fr]');
    expect(layout().contains(editPane())).toBe(true);
    expect(layout().contains(previewPane())).toBe(true);
  });

  it('the pane keeps its sticky classes in the แก้ไข view and in the ดูตัวอย่าง view', async () => {
    render(<ServiceJobPage />);
    await ready();
    for (const c of STICKY) expect(tokens(previewPane()), `edit: ${c}`).toContain(c);
    click(tab('preview'));
    for (const c of STICKY) expect(tokens(previewPane()), `preview: ${c}`).toContain(c);
  });

  it('…and the toolbar above it is no taller at xl (the tab strip only shows below xl), so the paper still sticks at 90 px', async () => {
    render(<ServiceJobPage />);
    await ready();
    const strip = screen.getByRole('tablist', { name: 'มุมมอง' }).parentElement!.parentElement!;
    expect(tokens(strip)).toContain('xl:hidden');
  });
});

// ── A locked sheet keeps its look ────────────────────────────────────────────

describe('a locked sheet (closed or cancelled) keeps its layout — the form, read-only, beside the paper — and has the tabs too', () => {
  for (const status of ['completed', 'cancelled'] as const) {
    it(`a ${status} sheet is the same two-column grid, not a centred column`, async () => {
      await openSaved(status);
      const cls = tokens(layout());
      expect(cls).toContain('grid');
      expect(cls).toContain('items-start');
      expect(cls).toContain('xl:grid-cols-[420px_1fr]');
      expect(cls).not.toContain('flex-col');
      expect(cls).not.toContain('items-center');
      expect(layout().contains(editPane())).toBe(true);
      expect(layout().contains(previewPane())).toBe(true);
    });

    it(`a ${status} sheet has the two tabs, แก้ไข selected, and the form (read-only) is in the pane the first tab shows`, async () => {
      await openSaved(status);
      expect(screen.getByRole('tablist', { name: 'มุมมอง' })).toBeInTheDocument();
      expect(tab('edit').getAttribute('aria-selected')).toBe('true');
      expect(tokens(editPane())).not.toContain('max-xl:hidden');
      // The notice, the three numbered sections and their boxes are all in it; the boxes are shut.
      expect(editPane().textContent).toContain('แก้ไขไม่ได้');
      for (const id of ['job-section-customer', 'job-section-info', 'job-section-machines']) {
        expect(editPane().contains(byId(id)), id).toBe(true);
        expect(within(byId(id)!).getByTestId('section-badge')).toBeInTheDocument();
        expect(byId(id)!.querySelector('fieldset')!.disabled, id).toBe(true);
      }
      expect(screen.queryByTestId('job-missing-bar')).toBeNull();
    });
  }

  it('its paper is in the other pane, off-screen below xl in แก้ไข and in view in ดูตัวอย่าง — and keeps the sticky classes', async () => {
    await openSaved('completed');
    expect(previewPane().contains(paperEl())).toBe(true);
    for (const c of ['max-xl:fixed', 'max-xl:-left-[10000px]', 'max-xl:invisible']) expect(tokens(previewPane()), c).toContain(c);
    click(tab('preview'));
    expect(tab('preview').getAttribute('aria-selected')).toBe('true');
    expect(tokens(editPane())).toContain('max-xl:hidden');
    for (const c of ['max-xl:fixed', 'max-xl:invisible', 'max-xl:hidden']) expect(tokens(previewPane()), c).not.toContain(c);
    for (const c of ['xl:sticky', 'xl:top-[90px]', 'xl:max-h-[calc(100vh-100px)]', 'xl:overflow-y-auto']) expect(tokens(previewPane()), c).toContain(c);
    expect(previewPane().contains(paperEl())).toBe(true);
    // The form is still there, hidden by class only.
    expect(editPane().contains(byId('job-company'))).toBe(true);
  });

  it('a cancelled sheet\'s ยกเลิก stamp is on the paper in the preview pane', async () => {
    await openSaved('cancelled');
    expect(previewPane().contains(screen.getByTestId('job-void-mark'))).toBe(true);
    click(tab('preview'));
    expect(previewPane().contains(screen.getByTestId('job-void-mark'))).toBe(true);
  });

  it('the arrow keys work on it too', async () => {
    await openSaved('completed');
    tab('edit').focus();
    fireEvent.keyDown(tab('edit'), { key: 'ArrowRight' });
    expect(tab('preview').getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(tab('preview'));
    fireEvent.keyDown(tab('preview'), { key: 'ArrowLeft' });
    expect(tab('edit').getAttribute('aria-selected')).toBe('true');
  });

  it('a click on its paper leads nowhere, so ดูตัวอย่าง stays on the paper', async () => {
    await openSaved('completed');
    click(tab('preview'));
    click(customerBlock());
    click(detailValue('ช่างผู้ปฏิบัติงาน'));
    expect(tab('preview').getAttribute('aria-selected')).toBe('true');
    expect(tokens(editPane())).toContain('max-xl:hidden');
    // Nothing was focused: no jump ran.
    expect(document.activeElement).toBe(document.body);
  });

  it('an open sheet that was saved (issued) is edited like a new one: the tabs, the bar and the jumps', async () => {
    await openSaved('issued');
    expect(tab('edit').getAttribute('aria-selected')).toBe('true');
    expect(editPane().contains(screen.getByTestId('job-missing-bar'))).toBe(true);
    click(tab('preview'));
    click(detailValue('ช่างผู้ปฏิบัติงาน'));
    expect(tab('edit').getAttribute('aria-selected')).toBe('true');
    await waitFor(() => expect(activeId()).toBe('job-technician'));
  });
});
