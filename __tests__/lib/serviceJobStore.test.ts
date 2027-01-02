// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest';

// The DB is mocked — these tests assert the SQL that is issued and its params.
const conn = { query: vi.fn() };
let runTransaction = async (fn: (c: typeof conn) => Promise<unknown>) => fn(conn);

vi.mock('@/app/lib/db', () => ({
  query: vi.fn(),
  withTransaction: vi.fn((fn: (c: typeof conn) => Promise<unknown>) => runTransaction(fn)),
}));

import { query } from '@/app/lib/db';
import {
  createJob,
  peekNextJobNo,
  updateJob,
  completeJob,
  cancelJob,
  deleteJob,
  getJob,
  listJobs,
  listJobsForEquipment,
  ServiceJobValidationError,
  ServiceJobCustomerMismatchError,
  ServiceJobDuplicateEquipmentError,
  ServiceJobNotEditableError,
} from '@/app/lib/serviceJobStore';

// ── Fixture state the mocked connection answers from ─────────────────────────

const JOB_DATE = '2026-09-05'; // → 050926-NN
const CUSTOMER = 'cust-1';

let equipmentOwners: Record<string, string>; // equipmentId → customerId
let ledgerDocNos: string[]; // what used_docnos already owns
let ledgerRejects: string[]; // numbers that answer ER_DUP_ENTRY on INSERT
let ledgerFatal: boolean; // the ledger INSERT fails for a REAL reason
let jobRow: Record<string, unknown> | null; // the row a FOR UPDATE read returns
let jobEquipmentIds: string[]; // rows in service_job_equipments for that job
let jobContactIds: string[]; // rows in service_job_contacts for that job, in the order the database returns them
let knownCustomers: string[]; // the ids that exist in `customers`
let jobNotes: Record<string, string | null>; // workNote of each machine row, by equipmentId
let jobDone: Record<string, string>; // resultDetails of this sheet's own log, by equipmentId
let scheduleExists: boolean; // is the linked appointment still there?
let statusFlipRows: number; // affectedRows of the guarded status UPDATE

const dupEntry = () => Object.assign(new Error('dup'), { code: 'ER_DUP_ENTRY' });

const sqlOf = (call: unknown[]) => String(call[0]);
const callsMatching = (needle: string) =>
  conn.query.mock.calls.filter((c) => sqlOf(c).includes(needle));

beforeEach(() => {
  vi.clearAllMocks();
  runTransaction = async (fn) => fn(conn);
  equipmentOwners = { 'eq-1': CUSTOMER, 'eq-2': CUSTOMER, 'eq-3': CUSTOMER };
  ledgerDocNos = [];
  ledgerRejects = [];
  ledgerFatal = false;
  jobRow = {
    id: 'job-1',
    jobNo: '050926-22',
    jobDate: JOB_DATE,
    status: 'issued',
    scheduleId: null,
  };
  jobEquipmentIds = ['eq-1', 'eq-2'];
  jobContactIds = [];
  jobNotes = {};
  jobDone = {};
  knownCustomers = [CUSTOMER, 'cust-2', 'cust-3', 'cust-4'];
  scheduleExists = true;
  statusFlipRows = 1;

  conn.query.mockImplementation(async (sql: string, params: unknown[] = []) => {
    if (sql.includes('FROM customers WHERE id IN')) {
      return [(params as string[]).filter((id) => knownCustomers.includes(id)).map((id) => ({ id }))];
    }
    if (sql.includes('FROM customer_equipments')) {
      const ids = params as string[];
      return [
        ids
          .filter((id) => equipmentOwners[id] !== undefined)
          .map((id) => ({ id, customerId: equipmentOwners[id] })),
      ];
    }
    if (sql.includes('SELECT docNo FROM used_docnos')) {
      const prefix = String(params[0]).replace(/%$/, '').replace(/\\/g, '');
      return [ledgerDocNos.filter((d) => d.startsWith(prefix)).map((docNo) => ({ docNo }))];
    }
    if (sql.includes('INSERT INTO used_docnos')) {
      if (ledgerFatal) throw new Error('connection reset');
      const docNo = String(params[0]);
      if (ledgerRejects.includes(docNo) || ledgerDocNos.includes(docNo)) throw dupEntry();
      ledgerDocNos.push(docNo);
      return [{ affectedRows: 1 }];
    }
    if (sql.includes('FROM service_jobs WHERE id = ?')) {
      return [jobRow ? [jobRow] : []];
    }
    if (sql.includes('SELECT equipmentId, workNote FROM service_job_equipments')) {
      return [jobEquipmentIds.map((equipmentId, sortOrder) => ({ equipmentId, sortOrder, workNote: jobNotes[equipmentId] ?? null }))];
    }
    if (sql.includes('FROM service_schedules WHERE id = ?')) {
      return [scheduleExists ? [{ id: params[0] }] : []];
    }
    if (sql.includes("SET status = 'completed'") && sql.includes('service_jobs')) {
      return [{ affectedRows: statusFlipRows }];
    }
    return [{ affectedRows: 1 }];
  });

  // getJob()'s read-back, on the pool rather than the transaction.
  (query as unknown as ReturnType<typeof vi.fn>).mockImplementation(
    async (sql: string) => {
      if (sql.includes('FROM service_job_contacts')) {
        return [jobContactIds.map((customerId) => ({ customerId }))];
      }
      if (sql.includes('FROM service_job_equipments')) {
        return [jobEquipmentIds.map((equipmentId, sortOrder) => ({
          equipmentId,
          sortOrder,
          serialNumber: `SN-${equipmentId}`,
          productName: 'เครื่องชั่ง XYZ',
          workNote: jobNotes[equipmentId] ?? null,
          workDone: jobDone[equipmentId] ?? null,
          warrantyEndDate: null,
        }))];
      }
      if (sql.includes('FROM service_jobs')) {
        return [jobRow ? [{ ...jobRow, linkedScheduleId: scheduleExists ? jobRow.scheduleId : null }] : []];
      }
      return [[]];
    }
  );
});

const input = (over: Record<string, unknown> = {}) => ({
  companyId: 'co-1',
  customerId: CUSTOMER,
  jobDate: JOB_DATE,
  equipmentIds: ['eq-1', 'eq-2'],
  ...over,
});

// ── Issuing a sheet ──────────────────────────────────────────────────────────

describe('createJob', () => {
  it('claims the number by INSERTing into the SHARED used_docnos ledger BEFORE writing the sheet', async () => {
    await createJob(input());

    const ledger = callsMatching('INSERT INTO used_docnos');
    expect(ledger).toHaveLength(1);
    expect(ledger[0][1]).toEqual(['050926-22', expect.any(String), expect.any(String)]);

    const ledgerIndex = conn.query.mock.calls.findIndex((c) =>
      sqlOf(c).includes('INSERT INTO used_docnos')
    );
    const jobIndex = conn.query.mock.calls.findIndex((c) =>
      sqlOf(c).includes('INSERT INTO service_jobs')
    );
    expect(ledgerIndex).toBeGreaterThanOrEqual(0);
    expect(ledgerIndex).toBeLessThan(jobIndex);
    // The number belongs to THIS sheet: the ledger row and the job row carry
    // the same id.
    expect(ledger[0][1]![1]).toBe((callsMatching('INSERT INTO service_jobs')[0][1] as unknown[])[0]);
  });

  // THE FINDING THIS TEST EXISTS FOR: the page used to invent a number
  // client-side (prefix-of-today + Math.random) and the store INSERTed it
  // verbatim. `used_docnos` is one never-purged ledger shared with quotations
  // and billing, so that number was neither sequential, nor tied to the visit
  // date, nor even guaranteed to belong to this document family.
  it('IGNORES a caller-supplied job number and mints from the ledger anyway', async () => {
    // A quotation number, posted as if it were a job number, under a prefix
    // for a different day than the visit.
    await createJob(input({ jobNo: 'QT150926-03' } as Record<string, unknown>));

    const claimed = callsMatching('INSERT INTO used_docnos').map(
      (c) => (c[1] as unknown[])[0]
    );
    expect(claimed).toEqual(['050926-22']); // the day's next free number
    expect(claimed).not.toContain('QT150926-03');
    // And the sheet carries the minted number, not the suggested one.
    expect((callsMatching('INSERT INTO service_jobs')[0][1] as unknown[])[1]).toBe('050926-22');
  });

  it('numbers the sheet from ITS OWN visit date, not from whatever day it is issued', async () => {
    await createJob(input({ jobDate: '2026-09-15' }));
    // 15 Sep, not "today" — and from DOCNO_START, the same place every other
    // document family's day starts.
    expect((callsMatching('INSERT INTO used_docnos')[0][1] as unknown[])[0]).toBe('150926-22');
  });

  it('runs the day sequentially — -22 then -23 — instead of landing anywhere in it', async () => {
    ledgerDocNos = [];
    await createJob(input());
    conn.query.mockClear();
    await createJob(input());
    expect((callsMatching('INSERT INTO used_docnos')[0][1] as unknown[])[0]).toBe('050926-23');
  });

  it('reads the ledger WITHOUT a date window, under both prefixes for the day', async () => {
    const reads = callsMatching('SELECT docNo FROM used_docnos');
    await createJob(input());
    const after = callsMatching('SELECT docNo FROM used_docnos');
    expect(after.length - reads.length).toBe(2); // current + legacy shape
    for (const call of after) {
      // A 7-day window cannot see last year's colliding numbers; minting from
      // one hands back a number the PRIMARY KEY then refuses.
      expect(sqlOf(call)).not.toContain('createdAt >=');
    }
  });

  it('steps PAST a number another admin claimed a moment ago instead of failing', async () => {
    // The ledger read saw nothing, but -22 is taken by the time we INSERT:
    // two admins pressed บันทึก at the same instant.
    ledgerRejects = ['050926-22'];

    await createJob(input());

    const ledger = callsMatching('INSERT INTO used_docnos');
    expect(ledger.map((c) => (c[1] as unknown[])[0])).toEqual([
      '050926-22',
      '050926-23',
    ]);
    expect(callsMatching('INSERT INTO service_jobs')).toHaveLength(1);
  });

  it('propagates a non-duplicate ledger error instead of treating it as a taken number', async () => {
    ledgerFatal = true;
    await expect(createJob(input({ equipmentIds: ['eq-1'] }))).rejects.toThrow('connection reset');
    expect(callsMatching('INSERT INTO service_jobs')).toHaveLength(0);
  });

  it('writes every machine in printed order, in ONE multi-row insert', async () => {
    await createJob(input({ equipmentIds: ['eq-3', 'eq-1', 'eq-2'] }));

    const rows = callsMatching('INSERT INTO service_job_equipments');
    expect(rows).toHaveLength(1);
    const params = rows[0][1] as unknown[];
    const jobId = (callsMatching('INSERT INTO service_jobs')[0][1] as unknown[])[0];
    expect(params).toEqual([jobId, 'eq-3', 0, jobId, 'eq-1', 1, jobId, 'eq-2', 2]);
  });

  it('WRITES NO SERVICE HISTORY — a sheet that has only been printed is not a visit', async () => {
    await createJob(input());
    expect(callsMatching('service_logs')).toHaveLength(0);
    expect(callsMatching('service_schedules')).toHaveLength(0);
  });

  it('never touches calibrationDate — the system cannot know what the technician actually did', async () => {
    await createJob(input());
    expect(callsMatching('calibrationDate')).toHaveLength(0);
    expect(callsMatching('UPDATE customer_equipments')).toHaveLength(0);
  });

  it('accepts an empty technician name — the printed sheet then carries a blank line', async () => {
    await createJob(input({ technicianName: '' }));
    const params = callsMatching('INSERT INTO service_jobs')[0][1] as unknown[];
    expect(params[5]).toBe('');
  });

  it('stores the schedule link as a plain id, and creates fine without one', async () => {
    await createJob(input({ scheduleId: 'sch-9' }));
    expect((callsMatching('INSERT INTO service_jobs')[0][1] as unknown[])[6]).toBe('sch-9');

    conn.query.mockClear();
    await createJob(input());
    expect((callsMatching('INSERT INTO service_jobs')[0][1] as unknown[])[6]).toBeNull();
  });

  it('mints the id INSIDE the transaction callback, so a retried transaction cannot claim two numbers for one save', async () => {
    // withTransaction replays its callback after a transient connection loss.
    // An id minted outside would be reused; ids minted inside differ per run,
    // which is what makes the replay a fresh, complete attempt.
    runTransaction = async (fn) => {
      await fn(conn);
      return fn(conn);
    };
    await createJob(input());
    const jobInserts = callsMatching('INSERT INTO service_jobs');
    expect(jobInserts).toHaveLength(2);
    const firstId = (jobInserts[0][1] as unknown[])[0];
    const secondId = (jobInserts[1][1] as unknown[])[0];
    expect(firstId).not.toBe(secondId);
  });
});

describe('createJob — what it refuses', () => {


  it('refuses the same machine twice on one sheet, naming it in Thai', async () => {
    await expect(createJob(input({ equipmentIds: ['eq-1', 'eq-1'] }))).rejects.toBeInstanceOf(
      ServiceJobDuplicateEquipmentError
    );
    await expect(createJob(input({ equipmentIds: ['eq-1', 'eq-1'] }))).rejects.toThrow(
      'เครื่องนี้อยู่ในใบงานนี้แล้ว'
    );
    expect(conn.query).not.toHaveBeenCalled();
  });

  it('refuses a machine that is not in the system at all', async () => {
    await expect(createJob(input({ equipmentIds: ['eq-ghost'] }))).rejects.toThrow(
      'ไม่พบเครื่องที่เลือกในระบบ'
    );
    expect(callsMatching('INSERT INTO service_jobs')).toHaveLength(0);
  });

  it('refuses a sheet with no machine on it', async () => {
    await expect(createJob(input({ equipmentIds: [] }))).rejects.toBeInstanceOf(
      ServiceJobValidationError
    );
  });

  it('refuses a date that is not YYYY-MM-DD — the column is compared and sorted lexically', async () => {
    await expect(createJob(input({ jobDate: '05/09/2026' }))).rejects.toThrow('YYYY-MM-DD');
    await expect(createJob(input({ jobDate: '' }))).rejects.toBeInstanceOf(ServiceJobValidationError);
  });

  it('refuses a sheet with no customer or company', async () => {
    await expect(createJob(input({ customerId: '' }))).rejects.toThrow('ผู้ติดต่อ');
    await expect(createJob(input({ companyId: '' }))).rejects.toThrow('บริษัท');
  });
});

// ── v71: the people printed under the main contact are SAVED with the sheet ──
//
// They used to be on screen and on the paper only: reopen the sheet and they were gone, so a reprint differed from the
// paper the customer signed. `service_job_contacts` keeps their ids and print order — names and phones are read live,
// like the main contact's. `additionalContactIds` has the same contract as `customEquipments`: undefined = "this
// caller does not know about them" (an edit leaves the saved list alone), [] = clear it.

describe('additional contacts — issuing a sheet', () => {
  const contactInserts = () => callsMatching('INSERT INTO service_job_contacts');
  const jobIdOfInsert = () => (callsMatching('INSERT INTO service_jobs')[0][1] as unknown[])[0];

  it('writes the people in the order picked, in ONE multi-row insert — after the sheet and its machines', async () => {
    await createJob(input({ additionalContactIds: ['cust-3', 'cust-2'] }));

    const rows = contactInserts();
    expect(rows).toHaveLength(1);
    const jobId = jobIdOfInsert();
    expect(rows[0][1]).toEqual([jobId, 'cust-3', 0, jobId, 'cust-2', 1]);
    // Re-runnable: withTransaction may replay the whole callback.
    expect(sqlOf(rows[0])).toContain('ON DUPLICATE KEY UPDATE sortOrder = VALUES(sortOrder)');

    const at = (needle: string) => conn.query.mock.calls.findIndex((c) => sqlOf(c).includes(needle));
    expect(at('INSERT INTO service_jobs')).toBeLessThan(at('INSERT INTO service_job_equipments'));
    expect(at('INSERT INTO service_job_equipments')).toBeLessThan(at('INSERT INTO service_job_contacts'));
  });

  it('drops blanks, repeats and the sheet\'s own main contact — silently, keeping the first of a repeat', async () => {
    await createJob(
      input({ additionalContactIds: ['', 'cust-2', '  ', 'cust-2', CUSTOMER, '  cust-3  ', 'cust-3'] })
    );
    const jobId = jobIdOfInsert();
    expect(contactInserts()).toHaveLength(1);
    expect(contactInserts()[0][1]).toEqual([jobId, 'cust-2', 0, jobId, 'cust-3', 1]);
  });

  it('with none — no key, an empty list, or only blanks and the main contact — writes nothing into the table and asks nothing about customers', async () => {
    for (const extra of [{}, { additionalContactIds: [] }, { additionalContactIds: ['', CUSTOMER] }]) {
      conn.query.mockClear();
      await createJob(input(extra));
      expect(callsMatching('service_job_contacts'), JSON.stringify(extra)).toHaveLength(0);
      expect(callsMatching('FROM customers'), JSON.stringify(extra)).toHaveLength(0);
      expect(callsMatching('INSERT INTO service_jobs')).toHaveLength(1);
    }
  });

  it('reads a malformed list (not an array) as an empty one — nothing written, nothing thrown', async () => {
    await createJob(input({ additionalContactIds: 'cust-2' as unknown as string[] }));
    expect(callsMatching('service_job_contacts')).toHaveLength(0);
  });

  it('refuses more than 20 people on one sheet, in Thai, before anything is written', async () => {
    const many = Array.from({ length: 21 }, (_, i) => `c-${i}`);
    await expect(createJob(input({ additionalContactIds: many }))).rejects.toBeInstanceOf(ServiceJobValidationError);
    await expect(createJob(input({ additionalContactIds: many }))).rejects.toThrow(
      'ใบงานบริการหนึ่งใบใส่ผู้ติดต่อเพิ่มเติมได้ไม่เกิน 20 คน'
    );
    expect(conn.query).not.toHaveBeenCalled();
  });

  it('accepts exactly 20 — and the limit counts the people left after blanks, repeats and the main contact are dropped', async () => {
    const twenty = Array.from({ length: 20 }, (_, i) => `c-${i}`);
    knownCustomers = [CUSTOMER, ...twenty];
    await createJob(input({ additionalContactIds: twenty }));
    const jobId = jobIdOfInsert();
    const params = contactInserts()[0][1] as unknown[];
    expect(params).toHaveLength(60);
    expect(params.slice(0, 3)).toEqual([jobId, 'c-0', 0]);
    expect(params.slice(-3)).toEqual([jobId, 'c-19', 19]);

    conn.query.mockClear();
    await createJob(input({ additionalContactIds: [...twenty, 'c-0', '', CUSTOMER] })); // 23 entries, 20 people
    expect((contactInserts()[0][1] as unknown[]).length).toBe(60);
  });

  it('refuses a person who is not in the system, in Thai — and claims NO job number', async () => {
    await expect(createJob(input({ additionalContactIds: ['cust-2', 'cust-ghost'] }))).rejects.toBeInstanceOf(
      ServiceJobValidationError
    );
    await expect(createJob(input({ additionalContactIds: ['cust-2', 'cust-ghost'] }))).rejects.toThrow(
      'ไม่พบผู้ติดต่อเพิ่มเติมที่เลือกในระบบ'
    );
    // The check runs before the ledger: a refused sheet must not burn a number.
    expect(callsMatching('INSERT INTO used_docnos')).toHaveLength(0);
    expect(callsMatching('INSERT INTO service_jobs')).toHaveLength(0);
    expect(contactInserts()).toHaveLength(0);
  });

  it('looks the people up with one SELECT on the transaction\'s connection', async () => {
    await createJob(input({ additionalContactIds: ['cust-3', 'cust-2'] }));
    const lookups = callsMatching('FROM customers');
    expect(lookups).toHaveLength(1);
    expect(sqlOf(lookups[0]).replace(/\s+/g, ' ')).toContain('SELECT id FROM customers WHERE id IN (?, ?)');
    expect(lookups[0][1]).toEqual(['cust-3', 'cust-2']);
    // …before the number is minted.
    const at = (needle: string) => conn.query.mock.calls.findIndex((c) => sqlOf(c).includes(needle));
    expect(at('FROM customers')).toBeLessThan(at('INSERT INTO used_docnos'));
  });

  it('does not check that the people belong to the sheet\'s company — the same rule as the main contact', async () => {
    // cust-4 is any customer in the system: only existence is asked.
    await createJob(input({ companyId: 'co-1', additionalContactIds: ['cust-4'] }));
    expect(contactInserts()).toHaveLength(1);
    expect(callsMatching('FROM customers')[0][1]).toEqual(['cust-4']);
  });
});

// ── Closing a sheet: the ONLY thing that writes history ──────────────────────

describe('completeJob', () => {
  it('flips the status, writes ONE service_logs row per machine under the job number, and closes the appointment', async () => {
    jobRow = {
      id: 'job-1',
      jobNo: '050926-22',
      jobDate: JOB_DATE,
      status: 'issued',
      scheduleId: 'sch-1',
    };
    jobEquipmentIds = ['eq-1', 'eq-2'];

    await completeJob('job-1');

    const logs = callsMatching('INSERT INTO service_logs');
    expect(logs).toHaveLength(2);
    for (const [, params] of logs) {
      const p = params as unknown[];
      expect(p[1]).toBe('sch-1'); // scheduleId — the appointment still exists
      expect(p[3]).toBe('job-1'); // jobId
      expect(p[4]).toBe('050926-22'); // serviceReportNumber === jobNo
      expect(p[5]).toBe(JOB_DATE); // actionDate
    }
    expect((logs[0][1] as unknown[])[2]).toBe('eq-1');
    expect((logs[1][1] as unknown[])[2]).toBe('eq-2');
    // Each log's id is minted inside the callback and is its own.
    expect((logs[0][1] as unknown[])[0]).not.toBe((logs[1][1] as unknown[])[0]);

    const flip = callsMatching('UPDATE service_jobs');
    expect(sqlOf(flip[0])).toContain("WHERE id = ? AND status = 'issued'");
    expect(callsMatching('UPDATE service_schedules')).toHaveLength(1);
  });

  it('marks the appointment with a status the rest of the CRM knows', async () => {
    jobRow = { id: 'job-1', jobNo: '050926-22', jobDate: JOB_DATE, status: 'issued', scheduleId: 'sch-1' };
    await completeJob('job-1');
    // SCHEDULE_STATUSES is pending | completed | cancelled — a value outside it
    // would be invisible to every existing filter and label.
    expect(sqlOf(callsMatching('UPDATE service_schedules')[0])).toContain("status = 'completed'");
  });

  it('CLOSING TWICE writes no second set of logs', async () => {
    jobRow = { id: 'job-1', jobNo: '050926-22', jobDate: JOB_DATE, status: 'completed', scheduleId: 'sch-1' };

    const result = await completeJob('job-1');

    expect(callsMatching('INSERT INTO service_logs')).toHaveLength(0);
    expect(callsMatching('UPDATE service_jobs')).toHaveLength(0);
    expect(callsMatching('UPDATE service_schedules')).toHaveLength(0);
    expect(result?.status).toBe('completed');
  });

  it('writes no logs when another writer won the status flip in between', async () => {
    statusFlipRows = 0; // the guarded UPDATE matched nothing
    await completeJob('job-1');
    expect(callsMatching('INSERT INTO service_logs')).toHaveLength(0);
  });

  it('a REPLAYED transaction callback still leaves exactly one set of logs', async () => {
    // withTransaction retries up to 3 times; the second run sees the sheet
    // already completed and stands down.
    jobRow = { id: 'job-1', jobNo: '050926-22', jobDate: JOB_DATE, status: 'issued', scheduleId: null };
    jobEquipmentIds = ['eq-1']; // one machine → one set is exactly one log
    runTransaction = async (fn) => {
      await fn(conn);
      // The first run committed before the connection dropped.
      jobRow = { ...(jobRow as object), status: 'completed' } as Record<string, unknown>;
      return fn(conn);
    };

    await completeJob('job-1');

    expect(callsMatching('INSERT INTO service_logs')).toHaveLength(1);
  });

  it('closes fine when the linked appointment has been DELETED — the sheet outlives it', async () => {
    jobRow = { id: 'job-1', jobNo: '050926-22', jobDate: JOB_DATE, status: 'issued', scheduleId: 'sch-gone' };
    scheduleExists = false;

    await expect(completeJob('job-1')).resolves.not.toBeNull();

    const logs = callsMatching('INSERT INTO service_logs');
    expect(logs).toHaveLength(2);
    // NULL, not the dangling id: service_logs.scheduleId carries a real FK, so
    // a dangling value would fail the whole close.
    expect((logs[0][1] as unknown[])[1]).toBeNull();
    expect(callsMatching('UPDATE service_schedules')).toHaveLength(0);
  });

  it('writes the log with no schedule at all for a walk-in sheet', async () => {
    jobRow = { id: 'job-1', jobNo: '050926-22', jobDate: JOB_DATE, status: 'issued', scheduleId: null };
    await completeJob('job-1');
    expect((callsMatching('INSERT INTO service_logs')[0][1] as unknown[])[1]).toBeNull();
    expect(callsMatching('FROM service_schedules')).toHaveLength(0);
  });

  it('never advances calibrationDate — the work was handwritten, the system cannot read it', async () => {
    await completeJob('job-1');
    expect(callsMatching('calibrationDate')).toHaveLength(0);
    expect(callsMatching('customer_equipments')).toHaveLength(0);
  });

  it('files the typed-back work summary on the sheet and in every log', async () => {
    await completeJob('job-1', { workSummary: 'เปลี่ยนโหลดเซลล์ + สอบเทียบ' });
    const flip = callsMatching('UPDATE service_jobs')[0][1] as unknown[];
    expect(flip[1]).toBe('เปลี่ยนโหลดเซลล์ + สอบเทียบ');
    expect((callsMatching('INSERT INTO service_logs')[0][1] as unknown[])[6]).toBe(
      'เปลี่ยนโหลดเซลล์ + สอบเทียบ'
    );
  });

  it('keeps the existing summary when the close sends none', async () => {
    await completeJob('job-1');
    const flip = callsMatching('UPDATE service_jobs')[0][1] as unknown[];
    expect(flip[1]).toBeNull();
    expect(sqlOf(callsMatching('UPDATE service_jobs')[0])).toContain('COALESCE(?, workSummary)');
  });

  it('returns null for a sheet that does not exist', async () => {
    jobRow = null;
    expect(await completeJob('nope')).toBeNull();
    expect(callsMatching('INSERT INTO service_logs')).toHaveLength(0);
  });

  it('refuses to close a cancelled sheet', async () => {
    jobRow = { id: 'job-1', jobNo: '050926-22', jobDate: JOB_DATE, status: 'cancelled', scheduleId: null };
    await expect(completeJob('job-1')).rejects.toBeInstanceOf(ServiceJobNotEditableError);
    expect(callsMatching('INSERT INTO service_logs')).toHaveLength(0);
  });
});

// ── Editing, cancelling, deleting ────────────────────────────────────────────

describe('updateJob', () => {
  // v39 keeps the typed (unregistered) machines in a JSON column. A caller
  // that says nothing about them — the job-sheet page has no UI for them —
  // must not blank the column: that is data loss with a 200 on it.
  it('leaves customEquipments ALONE when the caller sent no such key', async () => {
    await updateJob('job-1', input());
    const update = callsMatching('UPDATE service_jobs')[0];
    expect(sqlOf(update)).not.toContain('customEquipments');
    expect(update[1]).toEqual([
      'co-1', CUSTOMER, JOB_DATE, '', null, null, 'job-1',
    ]);
  });

  it('REPLACES customEquipments when the caller does send the key', async () => {
    await updateJob(
      'job-1',
      input({ customEquipments: [{ productName: 'เครื่องชั่ง', serialNumber: 'X1' }] })
    );
    const update = callsMatching('UPDATE service_jobs')[0];
    expect(sqlOf(update)).toContain('customEquipments = ?');
    expect((update[1] as unknown[])[6]).toBe(
      JSON.stringify([{ productName: 'เครื่องชั่ง', serialNumber: 'X1' }])
    );
  });

  it('CLEARS customEquipments on an explicit empty list', async () => {
    await updateJob('job-1', input({ customEquipments: [] }));
    const update = callsMatching('UPDATE service_jobs')[0];
    expect(sqlOf(update)).toContain('customEquipments = ?');
    expect((update[1] as unknown[])[6]).toBeNull();
  });

  it('replaces the machine list without ever rewriting the job number', async () => {
    await updateJob('job-1', input({ equipmentIds: ['eq-2', 'eq-3'] }));

    const del = callsMatching('DELETE FROM service_job_equipments');
    expect(del).toHaveLength(1);
    expect(del[0][1]).toEqual(['job-1', 'eq-2', 'eq-3']);
    expect(sqlOf(del[0])).toContain('NOT IN');
    expect(sqlOf(callsMatching('UPDATE service_jobs')[0])).not.toContain('jobNo');
    expect(callsMatching('INSERT INTO used_docnos')).toHaveLength(0);
  });

  it('writes nothing to customer_equipments — the registry is read, never edited, by a job sheet', async () => {
    await updateJob('job-1', input({ equipmentIds: ['eq-1', 'eq-3'] }));
    // The ONLY statement this store may aim at the equipment registry is the
    // ownership SELECT. Any write here — a calibrationDate nudged forward above
    // all — would be the system guessing what the handwriting on the paper said.
    const registryCalls = callsMatching('customer_equipments');
    expect(registryCalls).toHaveLength(1);
    expect(sqlOf(registryCalls[0])).toMatch(/^\s*SELECT/);
    expect(callsMatching('calibrationDate')).toHaveLength(0);
  });

  it('refuses to edit a CLOSED sheet — it is already service history', async () => {
    jobRow = { id: 'job-1', status: 'completed' };
    await expect(updateJob('job-1', input())).rejects.toBeInstanceOf(ServiceJobNotEditableError);
    expect(callsMatching('UPDATE service_jobs')).toHaveLength(0);
  });

  it('refuses to edit a cancelled sheet, and returns null for a missing one', async () => {
    jobRow = { id: 'job-1', status: 'cancelled' };
    await expect(updateJob('job-1', input())).rejects.toBeInstanceOf(ServiceJobNotEditableError);
    jobRow = null;
    expect(await updateJob('job-1', input())).toBeNull();
  });


});

// v71 — the same contract as customEquipments above: no key leaves the saved list alone, [] clears it.
describe('updateJob — additional contacts', () => {
  const contactCalls = () => callsMatching('service_job_contacts');

  it('with NO key leaves the saved people alone — not one statement touches the table', async () => {
    await updateJob('job-1', input());
    expect(contactCalls()).toHaveLength(0);
    expect(callsMatching('FROM customers')).toHaveLength(0);
    // …and the rest of the edit still happens.
    expect(callsMatching('UPDATE service_jobs')).toHaveLength(1);
  });

  it('with a list: deletes the people left out, then upserts the rest with their new print order', async () => {
    await updateJob('job-1', input({ additionalContactIds: ['cust-3', 'cust-2'] }));

    const del = callsMatching('DELETE FROM service_job_contacts');
    expect(del).toHaveLength(1);
    expect(sqlOf(del[0]).replace(/\s+/g, ' ')).toContain('WHERE jobId = ? AND customerId NOT IN (?, ?)');
    expect(del[0][1]).toEqual(['job-1', 'cust-3', 'cust-2']);

    const ins = callsMatching('INSERT INTO service_job_contacts');
    expect(ins).toHaveLength(1);
    expect(ins[0][1]).toEqual(['job-1', 'cust-3', 0, 'job-1', 'cust-2', 1]);
    expect(sqlOf(ins[0])).toContain('ON DUPLICATE KEY UPDATE sortOrder = VALUES(sortOrder)');

    const at = (needle: string) => conn.query.mock.calls.findIndex((c) => sqlOf(c).includes(needle));
    expect(at('DELETE FROM service_job_contacts')).toBeLessThan(at('INSERT INTO service_job_contacts'));
  });

  it('with an EMPTY list clears every person of the sheet — one DELETE by jobId, no insert, no NOT IN', async () => {
    await updateJob('job-1', input({ additionalContactIds: [] }));
    const del = callsMatching('DELETE FROM service_job_contacts');
    expect(del).toHaveLength(1);
    expect(sqlOf(del[0]).replace(/\s+/g, ' ')).toContain('DELETE FROM service_job_contacts WHERE jobId = ?');
    expect(sqlOf(del[0])).not.toContain('NOT IN');
    expect(del[0][1]).toEqual(['job-1']);
    expect(callsMatching('INSERT INTO service_job_contacts')).toHaveLength(0);
    expect(callsMatching('FROM customers')).toHaveLength(0);
  });

  it('a list that is only blanks and the (new) main contact clears the sheet too', async () => {
    await updateJob('job-1', input({ customerId: 'cust-2', additionalContactIds: ['', 'cust-2'] }));
    expect(callsMatching('DELETE FROM service_job_contacts')[0][1]).toEqual(['job-1']);
    expect(callsMatching('INSERT INTO service_job_contacts')).toHaveLength(0);
  });

  it('drops the sheet\'s NEW main contact from the list — someone moved up from the list is not printed twice', async () => {
    await updateJob('job-1', input({ customerId: 'cust-2', additionalContactIds: ['cust-2', 'cust-3', 'cust-3'] }));
    expect(callsMatching('INSERT INTO service_job_contacts')[0][1]).toEqual(['job-1', 'cust-3', 0]);
    expect(callsMatching('DELETE FROM service_job_contacts')[0][1]).toEqual(['job-1', 'cust-3']);
  });

  it('refuses more than 20, and a person who is not in the system — in Thai, with the sheet left exactly as it was', async () => {
    const many = Array.from({ length: 21 }, (_, i) => `c-${i}`);
    await expect(updateJob('job-1', input({ additionalContactIds: many }))).rejects.toThrow(
      'ใบงานบริการหนึ่งใบใส่ผู้ติดต่อเพิ่มเติมได้ไม่เกิน 20 คน'
    );
    expect(conn.query).not.toHaveBeenCalled();

    await expect(updateJob('job-1', input({ additionalContactIds: ['cust-2', 'cust-ghost'] }))).rejects.toThrow(
      'ไม่พบผู้ติดต่อเพิ่มเติมที่เลือกในระบบ'
    );
    expect(callsMatching('UPDATE service_jobs')).toHaveLength(0);
    expect(callsMatching('DELETE FROM service_job_contacts')).toHaveLength(0);
    expect(callsMatching('INSERT INTO service_job_contacts')).toHaveLength(0);
  });

  it('a REPLAYED transaction callback lands on the same list — both halves are idempotent', async () => {
    runTransaction = async (fn) => {
      await fn(conn);
      return fn(conn);
    };
    await updateJob('job-1', input({ additionalContactIds: ['cust-3', 'cust-2'] }));
    const ins = callsMatching('INSERT INTO service_job_contacts');
    const del = callsMatching('DELETE FROM service_job_contacts');
    expect(ins).toHaveLength(2);
    expect(del).toHaveLength(2);
    expect(ins[1][1]).toEqual(ins[0][1]);
    expect(del[1][1]).toEqual(del[0][1]);
    expect(sqlOf(ins[1])).toContain('ON DUPLICATE KEY UPDATE');
  });

  it('an edit of a CLOSED or cancelled sheet is still refused, and writes no person', async () => {
    for (const status of ['completed', 'cancelled']) {
      jobRow = { id: 'job-1', status };
      conn.query.mockClear();
      await expect(
        updateJob('job-1', input({ additionalContactIds: ['cust-2'] }))
      ).rejects.toBeInstanceOf(ServiceJobNotEditableError);
      expect(callsMatching('service_job_contacts'), status).toHaveLength(0);
      expect(callsMatching('UPDATE service_jobs'), status).toHaveLength(0);
    }
  });

  it('a missing sheet is null and writes no person', async () => {
    jobRow = null;
    expect(await updateJob('job-1', input({ additionalContactIds: ['cust-2'] }))).toBeNull();
    expect(callsMatching('service_job_contacts')).toHaveLength(0);
  });

  it('the people are not touched by closing or cancelling a sheet', async () => {
    await completeJob('job-1');
    await cancelJob('job-1');
    expect(callsMatching('service_job_contacts')).toHaveLength(0);
  });
});

describe('cancelJob / deleteJob', () => {
  it('cancels an issued sheet but KEEPS its number claimed in the ledger', async () => {
    await cancelJob('job-1');
    expect(sqlOf(callsMatching('UPDATE service_jobs')[0])).toContain("status = 'cancelled'");
    expect(callsMatching('DELETE FROM used_docnos')).toHaveLength(0);
  });

  it('refuses to cancel a closed sheet — its logs would describe a visit the sheet denies', async () => {
    jobRow = { id: 'job-1', status: 'completed' };
    await expect(cancelJob('job-1')).rejects.toBeInstanceOf(ServiceJobNotEditableError);
    expect(callsMatching('UPDATE service_jobs')).toHaveLength(0);
  });

  it('deletes an issued sheet with its machine rows, and never its number', async () => {
    expect(await deleteJob('job-1')).toBe(true);
    expect(callsMatching('DELETE FROM service_job_equipments')).toHaveLength(1);
    expect(callsMatching('DELETE FROM service_jobs')).toHaveLength(1);
    expect(callsMatching('DELETE FROM used_docnos')).toHaveLength(0);
  });

  it('refuses to delete a CLOSED sheet — machines’ service history names it', async () => {
    jobRow = { id: 'job-1', status: 'completed' };
    await expect(deleteJob('job-1')).rejects.toBeInstanceOf(ServiceJobNotEditableError);
    expect(callsMatching('DELETE FROM service_jobs')).toHaveLength(0);
    expect(callsMatching('service_job_contacts')).toHaveLength(0);
  });

  it('deletes the sheet\'s people with it, in the same transaction and before the sheet row', async () => {
    expect(await deleteJob('job-1')).toBe(true);
    const del = callsMatching('DELETE FROM service_job_contacts');
    expect(del).toHaveLength(1);
    expect(del[0][1]).toEqual(['job-1']);
    const at = (needle: string) => conn.query.mock.calls.findIndex((c) => sqlOf(c).includes(needle));
    expect(at('DELETE FROM service_job_contacts')).toBeLessThan(at('DELETE FROM service_jobs'));
  });

  it('returns false for a sheet that is not there', async () => {
    jobRow = null;
    expect(await deleteJob('job-1')).toBe(false);
  });
});

// ── Reads ────────────────────────────────────────────────────────────────────

describe('reads', () => {
  const lastQuerySql = () => {
    const mock = query as unknown as ReturnType<typeof vi.fn>;
    return String(mock.mock.calls[mock.mock.calls.length - 1][0]);
  };

  it('getJob reports a DELETED appointment as scheduleExists:false instead of failing', async () => {
    jobRow = { id: 'job-1', jobNo: '050926-22', jobDate: JOB_DATE, status: 'issued', scheduleId: 'sch-gone' };
    scheduleExists = false;
    const job = await getJob('job-1');
    expect(job?.scheduleExists).toBe(false);
    expect(job?.scheduleId).toBe('sch-gone');
    expect(job?.equipments).toHaveLength(2);
  });

  it('getJob returns null when there is no such sheet', async () => {
    jobRow = null;
    expect(await getJob('nope')).toBeNull();
  });

  it('getJob returns the sheet\'s people as customer ids, in printed order', async () => {
    jobRow = { id: 'job-1', jobNo: '050926-22', jobDate: JOB_DATE, status: 'issued', scheduleId: null, customerId: CUSTOMER };
    jobContactIds = ['cust-3', 'cust-2', 'cust-4'];
    const mock = query as unknown as ReturnType<typeof vi.fn>;
    const job = await getJob('job-1');
    expect(job?.additionalContactIds).toEqual(['cust-3', 'cust-2', 'cust-4']);

    // The database does the ordering (print order, then id for a stable tie) and drops a person who no longer exists…
    const read = mock.mock.calls.find((c) => String(c[0]).includes('FROM service_job_contacts'))!;
    const sql = String(read[0]).replace(/\s+/g, ' ');
    expect(sql).toContain('SELECT sjc.customerId FROM service_job_contacts sjc JOIN customers c ON c.id = sjc.customerId');
    expect(sql).toContain('WHERE sjc.jobId = ?');
    expect(sql).toContain('ORDER BY sjc.sortOrder ASC, sjc.customerId ASC');
    expect(read[1]).toEqual(['job-1']);
  });

  it('getJob has an empty list for a sheet with no people — never undefined', async () => {
    jobContactIds = [];
    expect((await getJob('job-1'))?.additionalContactIds).toEqual([]);
  });

  it('getJob leaves out the sheet\'s own main contact — an edit by a caller that sent no list may have made one of them the main contact', async () => {
    jobRow = { id: 'job-1', jobNo: '050926-22', jobDate: JOB_DATE, status: 'issued', scheduleId: null, customerId: 'cust-2' };
    jobContactIds = ['cust-3', 'cust-2', 'cust-4'];
    expect((await getJob('job-1'))?.additionalContactIds).toEqual(['cust-3', 'cust-4']);
  });

  it('getJob asks for the people while the machines are being read — not one after the other', async () => {
    const mock = query as unknown as ReturnType<typeof vi.fn>;
    const base = mock.getMockImplementation() as (sql: string, params?: unknown[]) => Promise<unknown>;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    mock.mockImplementation(async (sql: string, params?: unknown[]) => {
      if (sql.includes('FROM service_job_equipments')) await gate; // the machines read is still out…
      return base(sql, params);
    });
    const pending = getJob('job-1');
    await new Promise((r) => setTimeout(r, 0));
    // …and the people have been asked for already.
    expect(mock.mock.calls.some((c) => String(c[0]).includes('FROM service_job_contacts'))).toBe(true);
    release();
    await pending;
  });

  it('closing and cancelling answer with the sheet\'s people too (they return getJob)', async () => {
    jobRow = { id: 'job-1', jobNo: '050926-22', jobDate: JOB_DATE, status: 'issued', scheduleId: null, customerId: CUSTOMER };
    jobContactIds = ['cust-3'];
    expect((await completeJob('job-1'))?.additionalContactIds).toEqual(['cust-3']);
    expect((await cancelJob('job-1'))?.additionalContactIds).toEqual(['cust-3']);
  });

  it('a list does not carry the people — a list of 500 sheets must not fan out into 500 extra reads', async () => {
    const mock = query as unknown as ReturnType<typeof vi.fn>;
    mock.mockClear();
    await listJobs();
    expect(mock.mock.calls.some((c) => String(c[0]).includes('service_job_contacts'))).toBe(false);
  });

  it('lists by createdAt, NEVER by job number (DDMMYY does not sort)', async () => {
    await listJobs();
    expect(lastQuerySql()).toContain('ORDER BY j.createdAt DESC');
    expect(lastQuerySql()).not.toContain('ORDER BY j.jobNo');
  });

  it('filters on status, customer and a date window, ignoring a malformed date', async () => {
    const mock = query as unknown as ReturnType<typeof vi.fn>;
    await listJobs({ status: 'completed', customerId: CUSTOMER, fromDate: '2026-09-01', toDate: 'nope' });
    const [sql, params] = mock.mock.calls[mock.mock.calls.length - 1];
    expect(String(sql)).toContain('j.status = ?');
    expect(String(sql)).toContain('j.jobDate >= ?');
    expect(String(sql)).not.toContain('j.jobDate <= ?');
    expect(params).toEqual(['completed', CUSTOMER, '2026-09-01']);
  });

  it('ignores a status outside the known set rather than filtering on garbage', async () => {
    const mock = query as unknown as ReturnType<typeof vi.fn>;
    await listJobs({ status: 'whatever' });
    expect(String(mock.mock.calls[mock.mock.calls.length - 1][0])).not.toContain('j.status = ?');
  });

  it('listJobsForEquipment asks for every sheet this machine has been on', async () => {
    const mock = query as unknown as ReturnType<typeof vi.fn>;
    await listJobsForEquipment('eq-1');
    const [sql, params] = mock.mock.calls[mock.mock.calls.length - 1];
    expect(String(sql)).toContain('sjel.equipmentId = ?');
    expect(String(sql)).toContain('ORDER BY j.createdAt DESC');
    expect(params).toEqual(['eq-1']);
  });
});

// ── Previewing the next number ───────────────────────────────────────────────
//
// The job-sheet page must be able to SHOW what number a sheet will carry
// before it is printed — the field on screen is read-only, so this read is the
// only way the admin finds out without saving.

describe('peekNextJobNo', () => {
  it('answers the next free number for the date, under both prefixes, un-windowed', async () => {
    ledgerDocNos = ['050926-22', '050926-23'];
    (query as unknown as ReturnType<typeof vi.fn>).mockImplementation(
      async (sql: string, params: unknown[] = []) => {
        if (sql.includes('SELECT docNo FROM used_docnos')) {
          const prefix = String(params[0]).replace(/%$/, '').replace(/\\/g, '');
          return [ledgerDocNos.filter((d) => d.startsWith(prefix)).map((docNo) => ({ docNo }))];
        }
        return [[]];
      }
    );

    expect(await peekNextJobNo(JOB_DATE)).toBe('050926-24');
    const reads = (query as unknown as ReturnType<typeof vi.fn>).mock.calls.filter((c) =>
      String(c[0]).includes('SELECT docNo FROM used_docnos')
    );
    expect(reads).toHaveLength(2); // current + legacy shape
    for (const call of reads) expect(String(call[0])).not.toContain('createdAt >=');
  });

  it('RESERVES NOTHING — it is a read, so the number is still free afterwards', async () => {
    (query as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([[]]);
    await peekNextJobNo(JOB_DATE);
    const writes = (query as unknown as ReturnType<typeof vi.fn>).mock.calls.filter((c) =>
      /INSERT|UPDATE|DELETE/i.test(String(c[0]))
    );
    expect(writes).toHaveLength(0);
  });

  it('refuses a malformed date in Thai instead of previewing a nonsense prefix', async () => {
    for (const bad of ['', '05/09/2026', '2026-9-5', 'tomorrow']) {
      await expect(peekNextJobNo(bad)).rejects.toBeInstanceOf(ServiceJobValidationError);
    }
  });
});

// ── งานที่ทำ typed in the office before issuing (v73) ─────────────────────────

describe('work notes per machine', () => {
  const inserted = () => callsMatching('INSERT INTO service_job_equipments')[0];
  const newId = () => (callsMatching('INSERT INTO service_jobs')[0][1] as unknown[])[0];

  it('writes each machine\'s note in the same multi-row upsert, in print order; a machine missing from the map gets none', async () => {
    await createJob(input({ equipmentIds: ['eq-3', 'eq-1'], workNotes: { 'eq-1': 'สอบเทียบ' } }));
    const rows = callsMatching('INSERT INTO service_job_equipments');
    expect(rows).toHaveLength(1);
    expect(sqlOf(rows[0])).toContain('workNote = VALUES(workNote)');
    expect(rows[0][1]).toEqual([newId(), 'eq-3', 0, null, newId(), 'eq-1', 1, 'สอบเทียบ']);
  });

  it('with NO map the statement does not touch workNote — an older tab cannot erase saved notes', async () => {
    await updateJob('job-1', input());
    expect(sqlOf(inserted())).not.toContain('workNote');
    expect(inserted()[1]).toEqual(['job-1', 'eq-1', 0, 'job-1', 'eq-2', 1]);
  });

  it('with a map on an edit it is the full replacement — an empty map clears every note', async () => {
    await updateJob('job-1', input({ workNotes: {} }));
    expect(sqlOf(inserted())).toContain('workNote = VALUES(workNote)');
    expect(inserted()[1]).toEqual(['job-1', 'eq-1', 0, null, 'job-1', 'eq-2', 1, null]);
  });

  it('stores only the notes of machines on the sheet', async () => {
    await createJob(input({ equipmentIds: ['eq-1'], workNotes: { 'eq-1': 'a', 'eq-2': 'b' } }));
    expect(inserted()[1]).toEqual([newId(), 'eq-1', 0, 'a']);
  });

  it.each(['constructor', '__proto__', 'toString'])('a machine id "%s" with no note of its own stores none', async (id) => {
    equipmentOwners = Object.fromEntries([[id, CUSTOMER]]);
    await createJob(input({ equipmentIds: [id], workNotes: {} }));
    expect(inserted()[1]).toEqual([newId(), id, 0, null]);
  });

  it('an OWN "__proto__" key is an ordinary note', async () => {
    equipmentOwners = Object.fromEntries([['__proto__', CUSTOMER]]);
    await createJob(input({ equipmentIds: ['__proto__'], workNotes: JSON.parse('{"__proto__":"x"}') }));
    expect(inserted()[1]).toEqual([newId(), '__proto__', 0, 'x']);
  });

  it('turns CRLF into LF, trims the ends, keeps inner line breaks, strips tags, keeps < and &', async () => {
    await createJob(input({ equipmentIds: ['eq-1'], workNotes: { 'eq-1': '  ก\r\n\r\nข <b>หนา</b> 5 < 10 & ok\r\n ' } }));
    expect((inserted()[1] as unknown[])[3]).toBe('ก\n\nข หนา 5 < 10 & ok');
  });

  it('accepts exactly 500 characters and 10 lines', async () => {
    const long = 'ก'.repeat(500);
    const ten = Array.from({ length: 10 }, (_, i) => String(i)).join('\r\n');
    await createJob(input({ workNotes: { 'eq-1': long, 'eq-2': `${ten}\r\n` } }));
    const params = inserted()[1] as unknown[];
    expect(params[3]).toBe(long);
    expect(String(params[7]).split('\n')).toHaveLength(10);
  });

  it.each([
    ['501 characters', 'ก'.repeat(501), 'ไม่เกิน 500 ตัวอักษร'],
    ['11 lines', Array(11).fill('ก').join('\n'), 'ไม่เกิน 10 บรรทัด'],
  ])('refuses %s in Thai — nothing cut, nothing written', async (_what, note, message) => {
    const promise = createJob(input({ workNotes: { 'eq-2': note } }));
    await expect(promise).rejects.toThrow(ServiceJobValidationError);
    await expect(createJob(input({ workNotes: { 'eq-2': note } }))).rejects.toThrow(message);
    await expect(updateJob('job-1', input({ workNotes: { 'eq-2': note } }))).rejects.toThrow('เครื่องที่ 2');
    expect(conn.query).not.toHaveBeenCalled();
  });

  it('reads the note back with the machine, "" when there is none', async () => {
    jobNotes = { 'eq-1': 'บรรทัด 1\nบรรทัด 2' };
    const job = await getJob('job-1');
    expect(job!.equipments.map((e) => e.workNote)).toEqual(['บรรทัด 1\nบรรทัด 2', '']);
    const select = (query as unknown as ReturnType<typeof vi.fn>).mock.calls.map((c) => String(c[0])).find((s) => s.includes('FROM service_job_equipments'));
    expect(select).toContain('sje.workNote');
  });
});

// ── สรุปงานที่ทำ typed when closing ───────────────────────────────────────────

describe('completeJob — the work done, per machine', () => {
  const logs = () => callsMatching('INSERT INTO service_logs').map((c) => c[1] as unknown[]);
  /** [equipmentId, resultDetails] of each log written. */
  const written = () => logs().map((p) => [p[2], p[6]]);
  const pool = () => (query as unknown as ReturnType<typeof vi.fn>).mock.calls.map((c) => String(c[0]));

  it('writes each machine\'s own text exactly into its log', async () => {
    jobNotes = { 'eq-1': 'ก่อนไป', 'eq-2': 'ก่อนไป 2' };
    await completeJob('job-1', { results: { 'eq-1': 'สอบเทียบแล้ว', 'eq-2': 'เปลี่ยนจอ' } });
    expect(written()).toEqual([['eq-1', 'สอบเทียบแล้ว'], ['eq-2', 'เปลี่ยนจอ']]);
  });

  it('with `results`, a missing or cleared machine records "" — never the workNote or the summary', async () => {
    jobNotes = { 'eq-1': 'ก่อนไป', 'eq-2': 'ก่อนไป 2' };
    await completeJob('job-1', { results: { 'eq-1': '' }, workSummary: 'รวม' });
    expect(written()).toEqual([['eq-1', ''], ['eq-2', '']]);
  });

  it('without `results`, each machine records its own workNote ("" when none)', async () => {
    jobNotes = { 'eq-1': 'บรรทัด 1\nบรรทัด 2' };
    await completeJob('job-1');
    expect(written()).toEqual([['eq-1', 'บรรทัด 1\nบรรทัด 2'], ['eq-2', '']]);
  });

  it('without `results`, a given workSummary wins over the workNote', async () => {
    jobNotes = { 'eq-1': 'ก่อนไป' };
    await completeJob('job-1', { workSummary: 'รวม' });
    expect(written()).toEqual([['eq-1', 'รวม'], ['eq-2', 'รวม']]);
  });

  it.each(['constructor', '__proto__', 'toString'])('a machine id "%s" with no text of its own records ""', async (id) => {
    jobEquipmentIds = [id];
    await completeJob('job-1', { results: {} });
    expect(written()).toEqual([[id, '']]);
  });

  it('turns CRLF into LF, trims, strips tags, keeps < and &; a value that is not text is ""', async () => {
    await completeJob('job-1', { results: { 'eq-1': '  ก\r\nข <b>หนา</b> 5 < 10 & ok ', 'eq-2': 7 as unknown as string } });
    expect(written()).toEqual([['eq-1', 'ก\nข หนา 5 < 10 & ok'], ['eq-2', '']]);
  });

  it('something that is not a map reads as no `results`', async () => {
    jobNotes = { 'eq-1': 'ก่อนไป' };
    await completeJob('job-1', { results: ['x'] as unknown as Record<string, string> });
    expect(written()).toEqual([['eq-1', 'ก่อนไป'], ['eq-2', '']]);
  });

  it.each([
    ['501 characters', 'ก'.repeat(501), 'เครื่องที่ 2: งานที่ทำต้องไม่เกิน 500 ตัวอักษร'],
    ['11 lines', Array(11).fill('ก').join('\n'), 'เครื่องที่ 2: งานที่ทำต้องไม่เกิน 10 บรรทัด'],
  ])('refuses %s in Thai before anything is written', async (_what, value, message) => {
    jobRow = { ...jobRow!, scheduleId: 'sch-1' };
    const promise = completeJob('job-1', { results: { 'eq-1': 'ok', 'eq-2': value } });
    await expect(promise).rejects.toThrow(ServiceJobValidationError);
    await expect(completeJob('job-1', { results: { 'eq-2': value } })).rejects.toThrow(message);
    expect(conn.query.mock.calls.filter((c) => /^\s*(INSERT|UPDATE|DELETE)/.test(sqlOf(c)))).toHaveLength(0);
  });

  it('closing a closed sheet again writes nothing', async () => {
    jobRow = { ...jobRow!, status: 'completed' };
    await completeJob('job-1', { results: { 'eq-1': 'ใหม่' } });
    expect(logs()).toHaveLength(0);
    expect(callsMatching('UPDATE service_jobs')).toHaveLength(0);
  });

  it('a replayed transaction writes the same texts again, with no leftovers', async () => {
    runTransaction = async (fn) => {
      await fn(conn);
      conn.query.mockClear();
      return fn(conn);
    };
    await completeJob('job-1', { results: { 'eq-1': 'ก', 'eq-2': 'ข' } });
    expect(written()).toEqual([['eq-1', 'ก'], ['eq-2', 'ข']]);
  });

  it('never changes workNote — a reprint must match the paper the customer signed', async () => {
    await completeJob('job-1', { results: { 'eq-1': 'ก' } });
    expect(callsMatching('UPDATE service_job_equipments')).toHaveLength(0);
    expect(callsMatching('INSERT INTO service_job_equipments')).toHaveLength(0);
  });

  it('getJob reads this sheet\'s own log of each machine as workDone, null when there is none', async () => {
    jobDone = { 'eq-1': 'ทำแล้ว' };
    const job = await getJob('job-1');
    expect(job!.equipments.map((e) => e.workDone)).toEqual(['ทำแล้ว', null]);
    const select = pool().find((s) => s.includes('FROM service_job_equipments'))!;
    expect(select).toMatch(/LEFT JOIN service_logs sl ON sl\.jobId = sje\.jobId AND sl\.equipmentId = sje\.equipmentId/);
    expect(select).toContain('sl.resultDetails AS workDone');
  });

  it('an empty recorded text reads back as "", not null', async () => {
    jobDone = { 'eq-1': '' };
    expect((await getJob('job-1'))!.equipments[0].workDone).toBe('');
  });

  it('listJobsForEquipment carries this machine\'s log on each sheet; listJobs does not ask for it', async () => {
    const row = { id: 'job-1', jobNo: '050926-22', status: 'completed', equipmentCount: 2 };
    (query as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([[{ ...row, workDone: 'ทำแล้ว' }, { ...row, id: 'job-2', workDone: null }]]);
    expect((await listJobsForEquipment('eq-1')).map((j) => j.workDone)).toEqual(['ทำแล้ว', null]);
    expect(pool()[0]).toMatch(/LEFT JOIN service_logs sl ON sl\.jobId = j\.id AND sl\.equipmentId = sjel\.equipmentId/);
    await listJobs();
    expect(pool()[1]).not.toContain('service_logs');
  });
});

describe('completeJob — says when it wrote nothing because the sheet was already closed', () => {
  it('no flag on the request that closes the sheet', async () => {
    expect(await completeJob('job-1', { results: {} })).not.toHaveProperty('alreadyClosed');
  });

  it('alreadyClosed on a sheet that is closed already', async () => {
    jobRow = { ...jobRow!, status: 'completed' };
    expect(await completeJob('job-1', { results: { 'eq-1': 'ใหม่' } })).toMatchObject({ id: 'job-1', alreadyClosed: true });
  });

  it('alreadyClosed when another writer closed it between the read and the flip', async () => {
    statusFlipRows = 0;
    expect(await completeJob('job-1')).toMatchObject({ alreadyClosed: true });
  });

  it('getJob never carries it', async () => {
    jobRow = { ...jobRow!, status: 'completed' };
    expect(await getJob('job-1')).not.toHaveProperty('alreadyClosed');
  });
});
