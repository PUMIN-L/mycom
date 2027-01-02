import { render, screen, fireEvent, waitFor, configure } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import ServiceJobPage from '@/app/service-job/page';
import { SHEET_HANDWRITING_CSS } from '@/app/accounting/billing-notes/billingPaperStyle';

/**
 * ใบงานบริการ — "งานที่ทำ" typed per machine before issuing (v73). Typed text prints in the machine's cell of the paper; blank prints as it always did.
 */

configure({ asyncUtilTimeout: 5_000 });
vi.setConfig({ testTimeout: 30_000 });

const push = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push, prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => '/service-job',
  useSearchParams: () => new URLSearchParams(),
  notFound: vi.fn(),
  redirect: vi.fn(),
}));
vi.mock('@/app/context/AuthContext', () => ({ useAuth: () => ({ isLoggedIn: true, isLoading: false }) }));
vi.mock('@/app/quotation/paperPdf', () => ({ paperToPdf: async () => ({ save: () => {} }) }));

const COMPANY = { id: 'co-1', name: 'บจก. ตัวอย่าง' };
const CONTACT = { id: 'cust-1', companyId: 'co-1', name: 'คุณสมชาย', phone: '081-111-2222' };
const M1 = { id: 'eq-1', customerId: 'cust-1', productName: 'เครื่องชั่ง XYZ', serialNumber: 'SN-001' };
const M2 = { id: 'eq-2', customerId: 'cust-1', productName: 'เครื่องวัดความชื้น ABC', serialNumber: 'SN-002' };
const row = (m: typeof M1, workNote?: string) => ({
  equipmentId: m.id,
  productName: m.productName,
  serialNumber: m.serialNumber,
  ...(workNote === undefined ? {} : { workNote }),
});
const JOB = {
  id: 'job-1',
  jobNo: '120926-22',
  status: 'issued',
  companyId: 'co-1',
  customerId: 'cust-1',
  jobDate: '2026-09-12',
  technicianName: '',
  scheduleId: null,
  equipments: [row(M1, '')],
  additionalContactIds: [] as string[],
};

let reopenedJob: Record<string, unknown> | null = null;
let saves: Record<string, unknown>[] = [];

const ok = (body: unknown) => ({ ok: true, json: async () => body });
beforeEach(() => {
  reopenedJob = null;
  saves = [];
  push.mockClear();
  window.history.replaceState({}, '', '/service-job');
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'POST' || init?.method === 'PUT') {
        const body = JSON.parse(String(init.body));
        saves.push(body);
        const notes = body.workNotes ?? {};
        return ok({
          ...JOB,
          equipments: (body.equipmentIds as string[]).map((id) => row(id === 'eq-1' ? M1 : M2, String(notes[id] ?? '').trim())),
        });
      }
      if (url === '/api/companies') return ok([COMPANY]);
      if (url === '/api/customers?fields=list') return ok([CONTACT]);
      if (url.startsWith('/api/admin/equipments')) return ok([M1, M2]);
      if (url.startsWith('/api/service-jobs/next-no')) return ok({ jobNo: '120926-30' });
      if (url.startsWith('/api/service-jobs/')) return ok(reopenedJob);
      return ok([]);
    })
  );
});
afterEach(() => vi.unstubAllGlobals());

const literal = (text: string) => new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
function pick(placeholder: string, option: string) {
  fireEvent.click(screen.getByRole('button', { name: literal(placeholder) }));
  const choices = screen.getAllByRole('button', { name: literal(option) });
  fireEvent.click(choices[choices.length - 1]);
}
const ADD = 'เลือกเครื่องเพื่อเพิ่มลงในใบ...';
async function fillSheet(...names: string[]) {
  render(<ServiceJobPage />);
  await waitFor(() => {
    fireEvent.click(screen.getByRole('button', { name: literal('เลือกบริษัท...') }));
    const found = screen.queryAllByRole('button', { name: literal('บจก. ตัวอย่าง') }).length > 0;
    fireEvent.click(screen.getByRole('button', { name: literal('เลือกบริษัท...') }));
    expect(found).toBe(true);
  });
  pick('เลือกบริษัท...', 'บจก. ตัวอย่าง');
  pick('เลือกผู้ติดต่อ...', 'คุณสมชาย');
  await screen.findByRole('button', { name: literal(ADD) });
  for (const name of names) pick(ADD, name);
}
async function reopen(job: Record<string, unknown>) {
  reopenedJob = job;
  window.history.replaceState({}, '', '/service-job?id=job-1');
  render(<ServiceJobPage />);
  await waitFor(() => expect(box('eq-1')).not.toBeNull());
}

const box = (id: string) => document.getElementById(`job-work-note-${id}`) as HTMLTextAreaElement;
const type = (id: string, value: string) => fireEvent.change(box(id), { target: { value } });
/** The งานที่ทำ cells of the paper. */
const cells = () =>
  [...document.querySelectorAll('[data-testid="job-copy-original"] [data-testid="job-paper-docs"] tbody tr')].map((tr) => tr.children[3].textContent);
const save = () => fireEvent.click(screen.getByRole('button', { name: /บันทึกและออกเลขที่ใบ|บันทึกการแก้ไข/ }));
const LEAVE = 'มีการเปลี่ยนแปลงที่ยังไม่ได้บันทึก';
const leave = () => fireEvent.click(screen.getByRole('button', { name: /ใบงานบริการที่ออกแล้ว/ }));
const expectClean = () => {
  leave();
  expect(screen.queryByText(LEAVE)).toBeNull();
  expect(push).toHaveBeenCalledWith('/service-job/saved');
};
const expectDirty = () => {
  leave();
  expect(screen.getByText(LEAVE)).toBeInTheDocument();
  expect(push).not.toHaveBeenCalled();
};

describe('ใบงานบริการ — งานที่ทำ', () => {
  it('each machine has a labelled box, empty, 2 rows, 500 characters at most, and the paper cell is blank', async () => {
    await fillSheet('เครื่องชั่ง XYZ');
    const area = screen.getByLabelText('งานที่ทำ (ไม่ใส่ก็ได้)') as HTMLTextAreaElement;
    expect(area).toBe(box('eq-1'));
    expect(area.tagName).toBe('TEXTAREA');
    expect(area.value).toBe('');
    expect(area.rows).toBe(2);
    expect(area.maxLength).toBe(500);
    expect(document.getElementById('job-machine-eq-1')).toContainElement(area);
    expect(document.getElementById('job-machine-eq-1')).toHaveTextContent('เว้นว่างไว้ = เว้นที่ให้ช่างเขียนด้วยลายมือ');
    expect(cells()).toEqual(['']);
  });

  it('what is typed prints in that machine\'s cell and is sent with the save', async () => {
    await fillSheet('เครื่องชั่ง XYZ', 'เครื่องวัดความชื้น ABC');
    type('eq-2', 'ล้าง\nสอบเทียบ');
    expect(cells()).toEqual(['', 'ล้าง\nสอบเทียบ']);
    save();
    await waitFor(() => expect(saves).toHaveLength(1));
    expect(saves[0].workNotes).toEqual({ 'eq-1': '', 'eq-2': 'ล้าง\nสอบเทียบ' });
    await screen.findByText(/ออกใบงานบริการเลขที่/);
    expect(box('eq-2').value).toBe('ล้าง\nสอบเทียบ');
    expectClean();
  });

  it('a note alone makes a saved sheet dirty, so print saves it first', async () => {
    await reopen(JOB);
    type('eq-1', 'ใหม่');
    expectDirty();
  });

  it('a reopened sheet shows its note and is not dirty', async () => {
    await reopen({ ...JOB, equipments: [row(M1, 'บรรทัด 1\nบรรทัด 2')] });
    expect(box('eq-1').value).toBe('บรรทัด 1\nบรรทัด 2');
    expect(cells()).toEqual(['บรรทัด 1\nบรรทัด 2']);
    expectClean();
  });

  it('an answer without workNote opens empty and clean', async () => {
    await reopen({ ...JOB, equipments: [row(M1)] });
    expect(box('eq-1').value).toBe('');
    expectClean();
  });

  it('reordering moves the note with its machine', async () => {
    await fillSheet('เครื่องชั่ง XYZ', 'เครื่องวัดความชื้น ABC');
    type('eq-1', 'หนึ่ง');
    fireEvent.click(screen.getAllByTitle('เลื่อนลง')[0]);
    expect(cells()).toEqual(['', 'หนึ่ง']);
    expect(box('eq-1').value).toBe('หนึ่ง');
  });

  it('removing a machine drops its note — adding it again starts empty', async () => {
    await fillSheet('เครื่องชั่ง XYZ');
    type('eq-1', 'หนึ่ง');
    fireEvent.click(screen.getByTitle('นำออกจากใบนี้'));
    pick(ADD, 'เครื่องชั่ง XYZ');
    expect(box('eq-1').value).toBe('');
  });

  it('a locked sheet shows the note but cannot be typed in', async () => {
    await reopen({ ...JOB, status: 'completed', equipments: [row(M1, 'ทำแล้ว')] });
    expect(box('eq-1')).toBeDisabled();
    expect(cells()).toEqual(['ทำแล้ว']);
  });

  it('shows a counter only near the limit', async () => {
    await fillSheet('เครื่องชั่ง XYZ');
    type('eq-1', 'ก'.repeat(449));
    expect(screen.queryByText('449/500')).toBeNull();
    type('eq-1', 'ก'.repeat(450));
    expect(screen.getByText('450/500')).toBeInTheDocument();
  });

  it('more than 10 lines: a message under the box, nothing saved, and a toast that jumps there', async () => {
    await fillSheet('เครื่องชั่ง XYZ');
    type('eq-1', Array(10).fill('ก').join('\n') + '\n');
    expect(screen.queryByText(/ไม่เกิน 10 บรรทัด/)).toBeNull();
    type('eq-1', Array(11).fill('ก').join('\n'));
    expect(screen.getByTestId('work-note-error-eq-1')).toHaveTextContent('ไม่เกิน 10 บรรทัด');
    expect(box('eq-1')).toHaveAttribute('aria-invalid', 'true');
    for (const name of [/บันทึกและออกเลขที่ใบ/, /พิมพ์/, /ดาวน์โหลด PDF/]) {
      box('eq-1').blur();
      fireEvent.click(screen.getByRole('button', { name }));
      expect(screen.getByText(/^❌ เครื่องที่ 1: งานที่ทำ.*ไม่เกิน 10 บรรทัด/)).toBeInTheDocument();
      await waitFor(() => expect(box('eq-1')).toHaveFocus());
    }
    expect(saves).toHaveLength(0);
    // The leave question cannot save it either.
    leave();
    expect(screen.getByRole('button', { name: /บันทึกแล้วออก/ })).toBeDisabled();
  });

  it('the paper keeps line breaks in the job table only, by CSS', () => {
    expect(SHEET_HANDWRITING_CSS).toContain('.billing-paper .bn-docs.bn-job .bn-docrow td { height: 17mm; white-space: pre-line; }');
  });
});

describe('ใบงานบริการ — the sheet as issued', () => {
  it('prints workNote, never the workDone recorded when the job was closed', async () => {
    await reopen({ ...JOB, status: 'completed', equipments: [{ ...row(M1, 'ที่พิมพ์ก่อนออกใบ'), workDone: 'สรุปตอนปิดงาน' }] });
    await waitFor(() => expect(cells()).toEqual(['ที่พิมพ์ก่อนออกใบ']));
    expect(document.querySelector('[data-testid="job-paper"]')!.textContent).not.toContain('สรุปตอนปิดงาน');
  });
});
