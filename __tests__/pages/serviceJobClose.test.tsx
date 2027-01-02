import { render, screen, fireEvent, waitFor, within, act, configure } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import SavedServiceJobsPage from '@/app/service-job/saved/page';

/**
 * ปิดงาน on /service-job/saved — the work done is typed per machine (CloseJobDialog), and a finished sheet can be saved as a PDF
 * (useFinishedJobPdf: the same paper and the same exporter as /service-job).
 */

configure({ asyncUtilTimeout: 5_000 });
vi.setConfig({ testTimeout: 30_000 });

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => '/service-job/saved',
  useSearchParams: () => new URLSearchParams(),
  notFound: vi.fn(),
  redirect: vi.fn(),
}));
vi.mock('@/app/context/AuthContext', () => ({ useAuth: () => ({ isLoggedIn: true, isLoading: false }) }));

/** What paperToPdf was handed, looked at the moment it was called; what pdf.save was named. */
const pdf = vi.hoisted(() => ({
  papers: [] as { testId: string | null; cells: string[]; text: string; displayNone: boolean; printRoot: boolean }[],
  saved: [] as string[],
  fail: false,
  hold: null as null | Promise<void>,
}));
vi.mock('@/app/quotation/paperPdf', () => ({
  paperToPdf: async (paper: HTMLElement) => {
    let hidden = false;
    for (let el: HTMLElement | null = paper; el; el = el.parentElement) if (el.style.display === 'none') hidden = true;
    const copy = paper.querySelector('[data-testid="job-copy-original"]');
    pdf.papers.push({
      testId: paper.getAttribute('data-testid'),
      cells: [...(copy?.querySelectorAll('[data-testid="job-paper-docs"] tbody tr') ?? [])].map((tr) => tr.children[3]?.textContent ?? ''),
      text: copy?.textContent ?? '',
      displayNone: hidden,
      printRoot: paper.hasAttribute('data-print-root'),
    });
    if (pdf.hold) await pdf.hold;
    if (pdf.fail) throw new Error('no PDF');
    return { save: (name: string) => pdf.saved.push(name) };
  },
}));

const ROW = {
  id: 'job-1',
  jobNo: '050926-22',
  companyId: 'co-1',
  customerId: 'cust-1',
  jobDate: '2026-09-05',
  technicianName: '',
  status: 'issued',
  completedAt: null,
  createdAt: '2026-09-05T02:00:00.000Z',
  equipmentCount: 2,
  customerName: 'คุณสมชาย',
  companyName: 'บจก. ตัวอย่าง',
};
const DONE = { ...ROW, status: 'completed', completedAt: '2026-09-08T02:00:00.000Z' };
const EQUIPMENTS = [
  { equipmentId: 'eq-1', productName: 'เครื่องชั่ง XYZ', serialNumber: 'SN-001', workNote: 'สอบเทียบ\nทำความสะอาด', workDone: null },
  { equipmentId: 'eq-2', productName: 'เครื่องวัด ABC', serialNumber: 'SN-002', workNote: '', workDone: null },
];
const SHEET = { ...ROW, scheduleId: null, equipments: EQUIPMENTS, additionalContactIds: ['cust-2', 'cust-1'] };
const CUSTOMERS = [
  { id: 'cust-1', companyId: 'co-1', name: 'สมชาย', phone: '081-111-2222' },
  { id: 'cust-2', companyId: 'co-1', name: 'สมหญิง', phone: '' },
];

type Answer = { ok: boolean; json: () => Promise<unknown> };
const ok = (body: unknown): Answer => ({ ok: true, json: async () => body });
const refuse = (error: string): Answer => ({ ok: false, json: async () => ({ error }) });

let list: Record<string, unknown>[] = [];
let sheets: Record<string, () => Answer | Promise<Answer>> = {};
let close: () => Answer | Promise<Answer>;
let failing: string[] = [];
let calls: { url: string; init?: RequestInit }[] = [];

beforeEach(() => {
  pdf.papers = [];
  pdf.saved = [];
  pdf.fail = false;
  pdf.hold = null;
  list = [ROW];
  sheets = { 'job-1': () => ok(SHEET) };
  close = () => ok({ ...SHEET, status: 'completed' });
  failing = [];
  calls = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      if (failing.includes(url)) return refuse('พัง');
      if (url.startsWith('/api/service-jobs?')) return ok(list);
      if (url.endsWith('/complete')) return close();
      if (url === '/api/companies') return ok([{ id: 'co-1', name: 'บจก. ตัวอย่าง' }]);
      if (url === '/api/customers?fields=list') return ok(CUSTOMERS);
      if (url === '/api/settings/company-profile') return ok({ addressDisplay: 'อาคารทดสอบ 99', phone: '02-000-0000' });
      const id = url.replace('/api/service-jobs/', '');
      return sheets[id] ? sheets[id]() : refuse('ไม่พบใบ Job');
    })
  );
});
afterEach(() => vi.unstubAllGlobals());

const completes = () => calls.filter((c) => c.url.endsWith('/complete'));
const listLoads = () => calls.filter((c) => c.url.startsWith('/api/service-jobs?'));
const dialog = () => screen.getByRole('dialog');
const inDialog = () => within(dialog());
const boxes = () => inDialog().getAllByLabelText('สรุปงานที่ทำ (ไม่ใส่ก็ได้)') as HTMLTextAreaElement[];
const confirm = () => inDialog().getByRole('button', { name: /^(ปิดงาน|กำลังปิดงาน\.\.\.)$/ }) as HTMLButtonElement;
const cancel = () => fireEvent.click(inDialog().getByRole('button', { name: 'ยกเลิก' }));
const esc = () => fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
const ASK = 'ทิ้งข้อความที่พิมพ์ไว้?';

async function open() {
  render(<SavedServiceJobsPage />);
  fireEvent.click(await screen.findByRole('button', { name: '✅ ปิดงาน' }));
}
async function openLoaded() {
  await open();
  await waitFor(() => expect(boxes()).toHaveLength(2));
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 30))));

describe('ปิดงาน — the dialog', () => {
  it('is a labelled modal dialog that keeps the whole meaning of the confirm, with focus inside', async () => {
    await openLoaded();
    expect(dialog()).toHaveAttribute('aria-modal', 'true');
    expect(dialog()).toHaveAccessibleName('ยืนยันการปิดงาน');
    expect(dialog().contains(document.activeElement)).toBe(true);
    const text = dialog().textContent!;
    for (const part of [
      'กระดาษที่เซ็นแล้วของใบ 050926-22',
      'ประวัติของเครื่องทั้ง 2 เครื่อง',
      'ปิดนัดหมายที่ผูกไว้',
      'จะแก้ไข ยกเลิก หรือลบไม่ได้อีก',
    ])
      expect(text).toContain(part);
    expect(completes()).toHaveLength(0);
  });

  it('lists each machine with its number, name, serial and a box prefilled with its workNote', async () => {
    await openLoaded();
    expect(dialog()).toHaveTextContent('1. เครื่องชั่ง XYZ');
    expect(dialog()).toHaveTextContent('หมายเลขเครื่อง: SN-001');
    expect(dialog()).toHaveTextContent('2. เครื่องวัด ABC');
    expect(boxes().map((b) => b.value)).toEqual(['สอบเทียบ\nทำความสะอาด', '']);
    expect(boxes()[0].maxLength).toBe(500);
  });

  it('shows the counter near the limit and the Thai line message, and does not send a text over the limits', async () => {
    await openLoaded();
    fireEvent.change(boxes()[1], { target: { value: 'ก'.repeat(460) } });
    expect(dialog()).toHaveTextContent('460/500');
    fireEvent.change(boxes()[1], { target: { value: Array(11).fill('ก').join('\n') } });
    expect(dialog()).toHaveTextContent('เครื่องที่ 2: งานที่ทำต้องไม่เกิน 10 บรรทัด');
    fireEvent.click(confirm());
    await settle();
    expect(completes()).toHaveLength(0);
  });

  it('while loading: a spinner, and the close button is off', async () => {
    const answer = deferred<Answer>();
    sheets['job-1'] = () => answer.promise;
    await open();
    expect(inDialog().getByRole('status')).toBeInTheDocument();
    expect(confirm()).toBeDisabled();
    await act(async () => answer.resolve(ok(SHEET)));
    await waitFor(() => expect(confirm()).not.toBeDisabled());
    expect(inDialog().queryByRole('status')).toBeNull();
  });

  it('sends every machine\'s text, a cleared one as ""', async () => {
    await openLoaded();
    fireEvent.change(boxes()[0], { target: { value: '' } });
    fireEvent.change(boxes()[1], { target: { value: 'เปลี่ยนจอ' } });
    fireEvent.click(confirm());
    await screen.findByText('ปิดงาน 050926-22 เรียบร้อย');
    expect(completes()).toHaveLength(1);
    expect(completes()[0].url).toBe('/api/service-jobs/job-1/complete');
    expect(completes()[0].init?.method).toBe('POST');
    expect(JSON.parse(String(completes()[0].init?.body))).toEqual({ results: { 'eq-1': '', 'eq-2': 'เปลี่ยนจอ' } });
  });

  it('load failed: a Thai message and ลองใหม่, and closing still works without texts', async () => {
    sheets['job-1'] = () => refuse('x');
    await open();
    await inDialog().findByRole('button', { name: 'ลองใหม่' });
    expect(dialog()).toHaveTextContent('โหลดรายการเครื่องไม่สำเร็จ');
    sheets['job-1'] = () => ok(SHEET);
    fireEvent.click(inDialog().getByRole('button', { name: 'ลองใหม่' }));
    await waitFor(() => expect(boxes()).toHaveLength(2));
  });

  it('load failed: closing sends no body at all', async () => {
    sheets['job-1'] = () => refuse('x');
    await open();
    await inDialog().findByRole('button', { name: 'ลองใหม่' });
    fireEvent.click(confirm());
    await screen.findByText('ปิดงาน 050926-22 เรียบร้อย');
    expect(completes()[0].init).toEqual({ method: 'POST' });
  });

  it('a late answer of a previous sheet never fills the dialog of another', async () => {
    const first = deferred<Answer>();
    const second = deferred<Answer>();
    list = [ROW, { ...ROW, id: 'job-2', jobNo: '050926-23' }];
    sheets = { 'job-1': () => first.promise, 'job-2': () => second.promise };
    render(<SavedServiceJobsPage />);
    const buttons = await screen.findAllByRole('button', { name: '✅ ปิดงาน' });
    fireEvent.click(buttons[0]);
    cancel();
    fireEvent.click(buttons[1]);
    await act(async () => first.resolve(ok(SHEET)));
    await settle();
    expect(inDialog().queryByLabelText('สรุปงานที่ทำ (ไม่ใส่ก็ได้)')).toBeNull();
    expect(confirm()).toBeDisabled();
    await act(async () => second.resolve(ok({ ...SHEET, id: 'job-2', equipments: [EQUIPMENTS[1]] })));
    await waitFor(() => expect(boxes()).toHaveLength(1));
  });

  it('a failure keeps every typed text and shows the server\'s Thai message', async () => {
    close = () => refuse('เครื่องที่ 1: งานที่ทำต้องไม่เกิน 500 ตัวอักษร');
    await openLoaded();
    fireEvent.change(boxes()[1], { target: { value: 'พิมพ์ไว้' } });
    fireEvent.click(confirm());
    await inDialog().findByText('เครื่องที่ 1: งานที่ทำต้องไม่เกิน 500 ตัวอักษร');
    expect(boxes()[1].value).toBe('พิมพ์ไว้');
    expect(confirm()).not.toBeDisabled();
  });

  it('a double press sends once; while sending, Esc and ยกเลิก do nothing', async () => {
    const answer = deferred<Answer>();
    close = () => answer.promise;
    await openLoaded();
    const button = confirm();
    fireEvent.click(button);
    fireEvent.click(button);
    expect(completes()).toHaveLength(1);
    expect(confirm()).toBeDisabled();
    esc();
    cancel();
    expect(dialog()).toBeInTheDocument();
    await act(async () => answer.resolve(ok(SHEET)));
    await screen.findByText('ปิดงาน 050926-22 เรียบร้อย');
    expect(completes()).toHaveLength(1);
  });

  it.each([['Esc', () => esc()], ['ยกเลิก', () => cancel()]])('%s closes at once when nothing was changed', async (_n, press) => {
    await openLoaded();
    press();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByText(ASK)).toBeNull();
  });

  it.each([['Esc', () => esc()], ['ยกเลิก', () => cancel()]])('%s asks once before throwing typed text away', async (_n, press) => {
    await openLoaded();
    fireEvent.change(boxes()[1], { target: { value: 'พิมพ์ไว้' } });
    press();
    expect(screen.getByText(ASK)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'กลับไปพิมพ์ต่อ' }));
    expect(screen.queryByText(ASK)).toBeNull();
    expect(boxes()[1].value).toBe('พิมพ์ไว้');
    press();
    fireEvent.click(screen.getByRole('button', { name: 'ทิ้งข้อความ' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(completes()).toHaveLength(0);
  });

  it('a click on the backdrop does not close it', async () => {
    await openLoaded();
    fireEvent.click(screen.getByTestId('close-job-backdrop'));
    expect(dialog()).toBeInTheDocument();
  });

  it('after success: the same dialog says so, the list reloads behind it, and it stays when the row is gone', async () => {
    await openLoaded();
    const loads = listLoads().length;
    list = [];
    fireEvent.click(confirm());
    await screen.findByText('ปิดงาน 050926-22 เรียบร้อย');
    await waitFor(() => expect(listLoads().length).toBe(loads + 1));
    await screen.findByText('ยังไม่มีใบ Job ในระบบ');
    expect(dialog()).toHaveTextContent('บันทึกลงประวัติเครื่อง 2 เครื่อง');
    expect(inDialog().getByRole('button', { name: '⬇️ บันทึก PDF' })).toBeInTheDocument();
    fireEvent.click(inDialog().getByRole('button', { name: 'ปิดหน้าต่าง' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('ปิดงาน — the sheet was closed or cancelled elsewhere', () => {
  const CLOSED = 'ใบนี้ถูกปิดงานไปก่อนแล้ว';
  const LOST = 'ใบนี้ถูกปิดงานไปก่อนแล้ว ข้อความที่พิมพ์ครั้งนี้ไม่ได้ถูกบันทึก';
  const SUCCESS = 'ปิดงาน 050926-22 เรียบร้อย';
  const noWayToClose = () => {
    expect(inDialog().queryByLabelText('สรุปงานที่ทำ (ไม่ใส่ก็ได้)')).toBeNull();
    expect(inDialog().queryByRole('button', { name: 'ปิดงาน' })).toBeNull();
    expect(screen.queryByText(SUCCESS)).toBeNull();
  };
  const closeWindow = () => {
    fireEvent.click(inDialog().getByRole('button', { name: 'ปิดหน้าต่าง' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  };

  it('already closed when the dialog loads: says so, offers the PDF, reloads the list once', async () => {
    sheets['job-1'] = () => ok({ ...SHEET, status: 'completed' });
    await open();
    await inDialog().findByText(CLOSED);
    noWayToClose();
    expect(inDialog().getByRole('button', { name: '⬇️ บันทึก PDF' })).toBeInTheDocument();
    await settle();
    expect(listLoads()).toHaveLength(2);
    expect(completes()).toHaveLength(0);
    closeWindow();
  });

  it('already cancelled when the dialog loads: says so, with no PDF', async () => {
    sheets['job-1'] = () => ok({ ...SHEET, status: 'cancelled' });
    await open();
    await inDialog().findByText('ใบนี้ถูกยกเลิกไปแล้ว');
    noWayToClose();
    expect(inDialog().queryByRole('button', { name: /PDF/ })).toBeNull();
    await settle();
    expect(listLoads()).toHaveLength(2);
    closeWindow();
  });

  it('an answer with no status is a failed load', async () => {
    sheets['job-1'] = () => ok({ ...SHEET, status: undefined });
    await open();
    await inDialog().findByRole('button', { name: 'ลองใหม่' });
  });

  const answerWith = (workDone: (string | null)[]) => () =>
    ok({ ...SHEET, status: 'completed', alreadyClosed: true, equipments: EQUIPMENTS.map((e, i) => ({ ...e, workDone: workDone[i] })) });

  it('closed by someone else before the press: never "เรียบร้อย" — the typed texts stay readable and nothing asks', async () => {
    close = answerWith(['ของคนอื่น', '']);
    await openLoaded();
    const loads = listLoads().length;
    fireEvent.change(boxes()[1], { target: { value: 'พิมพ์ไว้' } });
    fireEvent.click(confirm());
    await inDialog().findByText(LOST);
    expect(screen.queryByText(SUCCESS)).toBeNull();
    expect(boxes().map((b) => b.value)).toEqual(['สอบเทียบ\nทำความสะอาด', 'พิมพ์ไว้']);
    expect(boxes().every((b) => b.readOnly)).toBe(true);
    expect(inDialog().queryByRole('button', { name: 'ปิดงาน' })).toBeNull();
    expect(inDialog().getByRole('button', { name: '⬇️ บันทึก PDF' })).toBeInTheDocument();
    await waitFor(() => expect(listLoads()).toHaveLength(loads + 1));
    esc();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByText(ASK)).toBeNull();
  });

  it('a machine with no record counts as not saved', async () => {
    close = answerWith([null, null]);
    await openLoaded();
    fireEvent.click(confirm());
    await inDialog().findByText(LOST);
  });

  it('our own retry (already closed, every text as sent, normalized) is a normal success', async () => {
    close = answerWith(['สอบเทียบ\nทำความสะอาด', 'บรรทัด 1\nบรรทัด 2']);
    await openLoaded();
    fireEvent.change(boxes()[1], { target: { value: '  บรรทัด 1\nบรรทัด 2\n ' } });
    fireEvent.click(confirm());
    await screen.findByText(SUCCESS);
    expect(screen.queryByText(LOST)).toBeNull();
  });

  it('already closed when no texts were sent (the load had failed) is a normal success', async () => {
    sheets['job-1'] = () => refuse('x');
    close = answerWith(['ของคนอื่น', '']);
    await open();
    await inDialog().findByRole('button', { name: 'ลองใหม่' });
    fireEvent.click(confirm());
    await screen.findByText(SUCCESS);
  });
});

describe('the PDF of a finished sheet', () => {
  const FINISHED = {
    ...SHEET,
    status: 'completed',
    equipments: [
      { ...EQUIPMENTS[0], workDone: 'สรุปจริง' },
      { ...EQUIPMENTS[1], workDone: null, workNote: 'ที่พิมพ์ไว้' },
    ],
  };
  const rowButton = () => screen.getByRole('button', { name: /PDF สรุปงาน|กำลังสร้าง PDF/ }) as HTMLButtonElement;
  async function download(sheet: unknown = FINISHED) {
    list = [DONE];
    sheets['job-1'] = () => ok(sheet);
    render(<SavedServiceJobsPage />);
    fireEvent.click(await screen.findByRole('button', { name: '⬇️ PDF สรุปงาน' }));
  }
  const failed = async () => {
    await screen.findByText(/สร้าง PDF ไม่สำเร็จ กรุณาลองใหม่/);
    await waitFor(() => expect(rowButton()).not.toBeDisabled());
    expect(pdf.saved).toEqual([]);
    expect(document.querySelector('[data-testid="job-paper"]')).toBeNull();
  };

  it('only a completed sheet offers it', async () => {
    list = [ROW, { ...ROW, id: 'job-3', status: 'cancelled' }];
    render(<SavedServiceJobsPage />);
    await screen.findByRole('button', { name: '✅ ปิดงาน' });
    expect(screen.queryByRole('button', { name: /PDF/ })).toBeNull();
  });

  it('is the job sheet paper: workDone, else workNote; the customer, the contacts main first; the file name; then gone', async () => {
    await download();
    await waitFor(() => expect(pdf.saved).toEqual(['ServiceJob-050926-22-สรุปงาน.pdf']));
    const paper = pdf.papers[0];
    expect(paper.testId).toBe('job-paper');
    expect(paper.cells).toEqual(['สรุปจริง', 'ที่พิมพ์ไว้']);
    expect(paper.displayNone).toBe(false);
    expect(paper.printRoot).toBe(false);
    for (const part of ['050926-22', 'บจก. ตัวอย่าง', 'อาคารทดสอบ 99', 'เครื่องชั่ง XYZ', 'SN-002']) expect(paper.text).toContain(part);
    expect(paper.text.indexOf('สมชาย')).toBeLessThan(paper.text.indexOf('สมหญิง'));
    expect(paper.text.split('ผู้ติดต่อ ').length - 1).toBe(2);
    await waitFor(() => expect(document.querySelector('[data-testid="job-paper"]')).toBeNull());
  });

  it('a recorded empty text prints an empty cell, not the workNote', async () => {
    await download({ ...FINISHED, equipments: [{ ...EQUIPMENTS[0], workDone: '' }] });
    await waitFor(() => expect(pdf.saved).toHaveLength(1));
    expect(pdf.papers[0].cells).toEqual(['']);
  });

  it('one at a time, with a busy label', async () => {
    const hold = deferred<void>();
    pdf.hold = hold.promise;
    await download();
    await waitFor(() => expect(pdf.papers).toHaveLength(1));
    expect(rowButton()).toHaveTextContent('กำลังสร้าง PDF...');
    expect(rowButton()).toBeDisabled();
    fireEvent.click(rowButton());
    await act(async () => hold.resolve());
    await waitFor(() => expect(pdf.saved).toHaveLength(1));
    expect(pdf.papers).toHaveLength(1);
  });

  it.each(['/api/service-jobs/job-1', '/api/companies', '/api/customers?fields=list'])('fails, saving nothing, when %s cannot be fetched', async (url) => {
    failing = [url];
    await download();
    await failed();
    expect(pdf.papers).toHaveLength(0);
  });

  it('still makes the PDF, with the built-in address, when only the company profile fails', async () => {
    failing = ['/api/settings/company-profile'];
    await download();
    await waitFor(() => expect(pdf.saved).toHaveLength(1));
    expect(pdf.papers[0].text).toContain('งามวงศ์วาน');
  });

  it('is refused for a sheet that is not completed any more', async () => {
    await download(SHEET);
    await failed();
    expect(pdf.papers).toHaveLength(0);
  });

  it('a failure of the exporter takes the paper off the page and the sheet stays closed', async () => {
    pdf.fail = true;
    await download();
    await failed();
    expect(screen.getByText('✅ ปิดงานแล้ว')).toBeInTheDocument();
  });

  it('is saved from the success view of ปิดงาน', async () => {
    await openLoaded();
    sheets['job-1'] = () => ok(FINISHED);
    fireEvent.click(confirm());
    await screen.findByText('ปิดงาน 050926-22 เรียบร้อย');
    fireEvent.click(inDialog().getByRole('button', { name: '⬇️ บันทึก PDF' }));
    await waitFor(() => expect(pdf.saved).toEqual(['ServiceJob-050926-22-สรุปงาน.pdf']));
    expect(screen.getByText('ปิดงาน 050926-22 เรียบร้อย')).toBeInTheDocument();
  });
});
