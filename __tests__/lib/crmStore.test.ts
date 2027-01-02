// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// A single transaction connection whose queries we script per test.
// withTransaction is mocked to invoke the callback with it directly (matching
// the pattern in quotationSave.test.ts), so the real transaction body runs.
const conn = { query: vi.fn() };
const topQuery = vi.fn();
vi.mock('@/app/lib/db', () => ({
  query: (...args: unknown[]) => topQuery(...args),
  withTransaction: vi.fn(async (fn: (c: typeof conn) => Promise<unknown>) => fn(conn)),
}));

import { withTransaction } from '@/app/lib/db';
import {
  syncEquipmentsForSalesRecord,
  syncEquipmentRowsForSalesRecord,
  findEquipmentsBySerial,
  cleanupEquipmentsForSalesRecord,
  getAlerts,
  completeScheduleWithLog,
  ScheduleNotPendingError,
  snoozeAlert,
  purgeExpiredAlertSnoozes,
  addEquipment,
  updateEquipment,
  addSchedule,
  listSchedules,
  updateSchedule,
  ScheduleCompletionRequiresLogError,
  declineWarrantyRenewal,
  countEquipments,
  listEquipments,
  listCompanyEquipments,
} from '@/app/lib/crmStore';
import { ALERT_LIST_DISPLAY_LIMIT } from '@/app/lib/alertThresholds';
import { netTotalSql, owingSql } from '@/app/lib/accounting/netTotal';

beforeEach(() => {
  vi.clearAllMocks();
  conn.query.mockReset();
  topQuery.mockReset();
});

/**
 * Route conn.query calls by SQL shape:
 *  - the initial "fetch existing equipment for this sale" SELECT resolves to
 *    `existingRows`;
 *  - every other query (UPDATE/INSERT) resolves to a generic success and is
 *    just recorded for assertions.
 */
function mockConnFor(existingRows: { id: string; serialNumber: string }[]) {
  conn.query.mockImplementation((sql: string) => {
    if (sql.includes('SELECT id, serialNumber FROM customer_equipments')) {
      return Promise.resolve([existingRows]);
    }
    return Promise.resolve([{ affectedRows: 1 }]);
  });
}

function callsMatching(pattern: string) {
  return conn.query.mock.calls.filter((c) => String(c[0]).includes(pattern));
}

const base = { customerId: 'cust-1', productId: 'prod-1' };

describe('syncEquipmentsForSalesRecord', () => {
  it('no-op: resubmitting the same serials only UPDATEs, never inserts/unlinks', async () => {
    mockConnFor([
      { id: 'eq-A', serialNumber: 'SN-A' },
      { id: 'eq-B', serialNumber: 'SN-B' },
    ]);

    await syncEquipmentsForSalesRecord('sale-1', ['SN-A', 'SN-B'], base);

    const updates = callsMatching('UPDATE customer_equipments SET');
    const inserts = callsMatching('INSERT INTO customer_equipments');
    const unlinks = callsMatching("SET salesRecordId = ''");
    expect(updates).toHaveLength(2);
    expect(inserts).toHaveLength(0);
    expect(unlinks).toHaveLength(0);
    // Each update targets the correct existing row id (identity, not position).
    expect(updates.some((c) => c[1].at(-1) === 'eq-A')).toBe(true);
    expect(updates.some((c) => c[1].at(-1) === 'eq-B')).toBe(true);
  });

  it('reorder: swapping submitted order keeps each serial attached to ITS OWN existing row', async () => {
    mockConnFor([
      { id: 'eq-A', serialNumber: 'SN-A' },
      { id: 'eq-B', serialNumber: 'SN-B' },
    ]);

    // Submitted in the OPPOSITE order from how they were created.
    await syncEquipmentsForSalesRecord('sale-1', ['SN-B', 'SN-A'], base);

    const updates = callsMatching('UPDATE customer_equipments SET');
    expect(updates).toHaveLength(2);
    // The row whose serial is SN-A must still be updated with serial "SN-A"
    // (params: customerId, productId, productName, serialNumber, ... , id) —
    // find the call targeting eq-A and check its serial param.
    const eqACall = updates.find((c) => c[1].at(-1) === 'eq-A')!;
    const eqBCall = updates.find((c) => c[1].at(-1) === 'eq-B')!;
    expect(eqACall[1][3]).toBe('SN-A'); // serialNumber is the 4th bound param
    expect(eqBCall[1][3]).toBe('SN-B');
  });

  it('grow: adding a new serial inserts exactly one new row, leaves the existing one alone', async () => {
    mockConnFor([{ id: 'eq-A', serialNumber: 'SN-A' }]);

    await syncEquipmentsForSalesRecord('sale-1', ['SN-A', 'SN-NEW'], base);

    const updates = callsMatching('UPDATE customer_equipments SET');
    const inserts = callsMatching('INSERT INTO customer_equipments');
    expect(updates).toHaveLength(1);
    expect(updates[0][1].at(-1)).toBe('eq-A');
    expect(inserts).toHaveLength(1);
    expect(inserts[0][0]).toContain('salesRecordId');
  });

  it('shrink: a removed serial is UNLINKED (salesRecordId cleared), never deleted', async () => {
    mockConnFor([
      { id: 'eq-A', serialNumber: 'SN-A' },
      { id: 'eq-B', serialNumber: 'SN-B' },
    ]);

    await syncEquipmentsForSalesRecord('sale-1', ['SN-A'], base);

    const deletes = callsMatching('DELETE FROM customer_equipments');
    const unlinks = callsMatching("UPDATE customer_equipments SET salesRecordId = ''");
    expect(deletes).toHaveLength(0); // NEVER delete — see fix-crm-data-integrity
    expect(unlinks).toHaveLength(1);
    expect(unlinks[0][1]).toEqual(['eq-B']);
    // eq-A (still submitted) is updated normally, not touched by the unlink path.
    const updates = callsMatching('UPDATE customer_equipments SET').filter(
      (c) => !String(c[0]).includes("salesRecordId = ''")
    );
    expect(updates).toHaveLength(1);
    expect(updates[0][1].at(-1)).toBe('eq-A');
  });

  it('does not mix up which unit owns which history when reordering AND shrinking together', async () => {
    // A (has history), B, C all exist; new submission drops B and reorders C before A.
    mockConnFor([
      { id: 'eq-A', serialNumber: 'SN-A' },
      { id: 'eq-B', serialNumber: 'SN-B' },
      { id: 'eq-C', serialNumber: 'SN-C' },
    ]);

    await syncEquipmentsForSalesRecord('sale-1', ['SN-C', 'SN-A'], base);

    const updates = callsMatching('UPDATE customer_equipments SET').filter(
      (c) => !String(c[0]).includes("salesRecordId = ''")
    );
    const unlinks = callsMatching("UPDATE customer_equipments SET salesRecordId = ''");
    expect(updates).toHaveLength(2);
    expect(updates.find((c) => c[1].at(-1) === 'eq-A')?.[1][3]).toBe('SN-A');
    expect(updates.find((c) => c[1].at(-1) === 'eq-C')?.[1][3]).toBe('SN-C');
    // Only B (not submitted) is unlinked — A's identity/history is untouched.
    expect(unlinks).toHaveLength(1);
    expect(unlinks[0][1]).toEqual(['eq-B']);
  });

  it('blank serials fall back to positional pairing so unrelated saves do not spawn duplicates', async () => {
    // Two existing rows that have never had a serial filled in.
    mockConnFor([
      { id: 'eq-1', serialNumber: '' },
      { id: 'eq-2', serialNumber: '' },
    ]);

    // Re-saving with blanks again (e.g. editing an unrelated field) must pair
    // positionally, not create 2 more blank rows.
    await syncEquipmentsForSalesRecord('sale-1', ['', ''], base);

    const inserts = callsMatching('INSERT INTO customer_equipments');
    const unlinks = callsMatching("UPDATE customer_equipments SET salesRecordId = ''");
    expect(inserts).toHaveLength(0);
    expect(unlinks).toHaveLength(0);
  });

  it('does nothing when salesRecordId is empty', async () => {
    await syncEquipmentsForSalesRecord('', ['SN-A'], base);
    expect(conn.query).not.toHaveBeenCalled();
  });

  it('caps the submitted list at 50 entries', async () => {
    mockConnFor([]);
    const many = Array.from({ length: 60 }, (_, i) => `SN-${i}`);
    await syncEquipmentsForSalesRecord('sale-1', many, base);
    const inserts = callsMatching('INSERT INTO customer_equipments');
    expect(inserts).toHaveLength(50);
  });
});

/**
 * Per-machine flavour (task 4.x / 9.8 / 9.9). Same invariants as the serial-list
 * flavour above — those tests still guard them — plus: each submitted row owns
 * its own model/warranty, and the positional fallback may only pair rows that
 * share a productId.
 *
 * The writer issues a SECOND read (`SELECT id, productId ...`) to learn which
 * model each existing row holds, but only when the leftovers span more than one
 * product group, so this helper answers both SELECTs from one fixture.
 */
type ExistingRow = { id: string; serialNumber: string; productId?: string };

function mockConnRowsFor(existingRows: ExistingRow[], target = conn) {
  target.query.mockImplementation((sql: string) => {
    if (sql.includes('SELECT id, serialNumber FROM customer_equipments')) {
      return Promise.resolve([
        existingRows.map((r) => ({ id: r.id, serialNumber: r.serialNumber })),
      ]);
    }
    if (sql.includes('SELECT id, productId FROM customer_equipments')) {
      return Promise.resolve([
        existingRows.map((r) => ({ id: r.id, productId: r.productId ?? '' })),
      ]);
    }
    return Promise.resolve([{ affectedRows: 1 }]);
  });
}

function updateCalls(target = conn) {
  return target.query.mock.calls.filter(
    (c) =>
      String(c[0]).includes('UPDATE customer_equipments SET') &&
      !String(c[0]).includes("salesRecordId = ''")
  );
}

// UPDATE bind order: customerId, productId, productName, serialNumber,
// quotationNumber, warrantyCertNumber, warrantyType, warrantyStartDate,
// warrantyEndDate, status, id
const P_PRODUCT_ID = 1;
const P_PRODUCT_NAME = 2;
const P_SERIAL = 3;
const P_WARRANTY_TYPE = 6;
const P_WARRANTY_END = 8;

// INSERT bind order: id, salesRecordId, customerId, productId, productName,
// serialNumber, quotationNumber, warrantyCertNumber, warrantyType, ...
const I_SERIAL = 5;
const I_WARRANTY_TYPE = 8;

describe('syncEquipmentRowsForSalesRecord — mixed-model bills', () => {
  const shared = { customerId: 'cust-1', productId: 'P1', productName: 'รุ่น P1' };

  it('binds each service history to its OWN serial when a two-model bill is resubmitted out of order (9.8)', async () => {
    // P1 x2 + P2 x1, created in that order. eq-P1a is the unit carrying the
    // service history we must not hand to another machine.
    mockConnRowsFor([
      { id: 'eq-P1a', serialNumber: 'SN-1', productId: 'P1' },
      { id: 'eq-P1b', serialNumber: 'SN-2', productId: 'P1' },
      { id: 'eq-P2a', serialNumber: 'SN-9', productId: 'P2' },
    ]);

    // Submitted in a completely different order, and the P2 machine now comes
    // first — positional matching would drag SN-9 onto eq-P1a.
    await syncEquipmentRowsForSalesRecord(
      'sale-1',
      [
        { serialNumber: 'SN-9', productId: 'P2', productName: 'รุ่น P2', warrantyEndDate: '2027-06-30' },
        { serialNumber: 'SN-2', productId: 'P1', productName: 'รุ่น P1', warrantyEndDate: '2027-01-31' },
        { serialNumber: 'SN-1', productId: 'P1', productName: 'รุ่น P1', warrantyEndDate: '2027-01-31' },
      ],
      shared
    );

    const updates = updateCalls();
    expect(updates).toHaveLength(3);
    expect(callsMatching('INSERT INTO customer_equipments')).toHaveLength(0);
    expect(callsMatching("UPDATE customer_equipments SET salesRecordId = ''")).toHaveLength(0);

    const byId = (id: string) => updates.find((c) => c[1].at(-1) === id)![1];
    expect(byId('eq-P1a')[P_SERIAL]).toBe('SN-1');
    expect(byId('eq-P1b')[P_SERIAL]).toBe('SN-2');
    expect(byId('eq-P2a')[P_SERIAL]).toBe('SN-9');
    // ...and each row keeps its own model + warranty, never the sale-level P1
    // template or a neighbouring line's values.
    expect(byId('eq-P2a')[P_PRODUCT_ID]).toBe('P2');
    expect(byId('eq-P2a')[P_PRODUCT_NAME]).toBe('รุ่น P2');
    expect(byId('eq-P2a')[P_WARRANTY_END]).toBe('2027-06-30');
    expect(byId('eq-P1a')[P_PRODUCT_ID]).toBe('P1');
    expect(byId('eq-P1a')[P_WARRANTY_END]).toBe('2027-01-31');
  });

  it('pairs blank-serial rows only within the same productId group (9.8)', async () => {
    // Nothing has a serial yet, so every pairing goes through the positional
    // fallback. Existing order is P1, P1, P2 — submission order is P2 first.
    mockConnRowsFor([
      { id: 'eq-1', serialNumber: '', productId: 'P1' },
      { id: 'eq-2', serialNumber: '', productId: 'P1' },
      { id: 'eq-3', serialNumber: '', productId: 'P2' },
    ]);

    await syncEquipmentRowsForSalesRecord(
      'sale-1',
      [
        { serialNumber: '', productId: 'P2', productName: 'รุ่น P2' },
        { serialNumber: '', productId: 'P1', productName: 'รุ่น P1' },
        { serialNumber: '', productId: 'P1', productName: 'รุ่น P1' },
      ],
      shared
    );

    const updates = updateCalls();
    expect(updates).toHaveLength(3);
    // Blank serials must not spawn duplicates or unlink anything.
    expect(callsMatching('INSERT INTO customer_equipments')).toHaveLength(0);
    expect(callsMatching("UPDATE customer_equipments SET salesRecordId = ''")).toHaveLength(0);

    const byId = (id: string) => updates.find((c) => c[1].at(-1) === id)![1];
    // Naive position matching would have written P2 onto eq-1.
    expect(byId('eq-3')[P_PRODUCT_ID]).toBe('P2');
    expect(byId('eq-1')[P_PRODUCT_ID]).toBe('P1');
    expect(byId('eq-2')[P_PRODUCT_ID]).toBe('P1');
  });

  it('lets serial identity win over position, then falls back within the group for the rest (9.8)', async () => {
    mockConnRowsFor([
      { id: 'eq-A', serialNumber: 'SN-A', productId: 'P1' },
      { id: 'eq-B', serialNumber: '', productId: 'P1' },
      { id: 'eq-C', serialNumber: '', productId: 'P2' },
    ]);

    await syncEquipmentRowsForSalesRecord(
      'sale-1',
      [
        { serialNumber: '', productId: 'P2', productName: 'รุ่น P2' },
        { serialNumber: '', productId: 'P1', productName: 'รุ่น P1' },
        { serialNumber: 'SN-A', productId: 'P1', productName: 'รุ่น P1' },
      ],
      shared
    );

    const updates = updateCalls();
    expect(updates).toHaveLength(3);
    const byId = (id: string) => updates.find((c) => c[1].at(-1) === id)![1];
    // SN-A stays on eq-A even though it was submitted last.
    expect(byId('eq-A')[P_SERIAL]).toBe('SN-A');
    // The two blanks are left to the fallback, which stays inside its group.
    expect(byId('eq-C')[P_PRODUCT_ID]).toBe('P2');
    expect(byId('eq-B')[P_PRODUCT_ID]).toBe('P1');
    expect(callsMatching('INSERT INTO customer_equipments')).toHaveLength(0);
    expect(callsMatching("UPDATE customer_equipments SET salesRecordId = ''")).toHaveLength(0);
  });

  it('falls back to the sale-level template for rows that name no model of their own', async () => {
    mockConnRowsFor([]);

    await syncEquipmentRowsForSalesRecord('sale-1', [{ serialNumber: 'SN-X' }], shared);

    const inserts = callsMatching('INSERT INTO customer_equipments');
    expect(inserts).toHaveLength(1);
    // INSERT bind order: id, salesRecordId, customerId, productId, productName, serialNumber, ...
    expect(inserts[0][1][3]).toBe('P1');
    expect(inserts[0][1][4]).toBe('รุ่น P1');
    expect(inserts[0][1][5]).toBe('SN-X');
  });

  it('UNLINKS the surplus row and issues no DELETE when the machine count drops (9.9)', async () => {
    mockConnRowsFor([
      { id: 'eq-A', serialNumber: 'SN-A', productId: 'P1' },
      { id: 'eq-B', serialNumber: 'SN-B', productId: 'P1' },
      { id: 'eq-C', serialNumber: 'SN-C', productId: 'P2' },
    ]);

    // 3 machines down to 2 — the P1 unit in the middle is dropped.
    await syncEquipmentRowsForSalesRecord(
      'sale-1',
      [
        { serialNumber: 'SN-A', productId: 'P1', productName: 'รุ่น P1' },
        { serialNumber: 'SN-C', productId: 'P2', productName: 'รุ่น P2' },
      ],
      shared
    );

    const unlinks = callsMatching("UPDATE customer_equipments SET salesRecordId = ''");
    expect(unlinks).toHaveLength(1);
    expect(unlinks[0][1]).toEqual(['eq-B']);
    // NEVER delete — the row plus its schedules/logs stay under the customer.
    // Assert against every statement issued, not just DELETE FROM
    // customer_equipments, so no other purge can sneak in either.
    expect(conn.query.mock.calls.filter((c) => /DELETE/i.test(String(c[0])))).toHaveLength(0);
    // The two kept machines are updated in place, each with its own serial.
    const updates = updateCalls();
    expect(updates).toHaveLength(2);
    expect(updates.find((c) => c[1].at(-1) === 'eq-A')![1][P_SERIAL]).toBe('SN-A');
    expect(updates.find((c) => c[1].at(-1) === 'eq-C')![1][P_SERIAL]).toBe('SN-C');
  });

  it('unlinks every surplus row when the bill drops to a single machine (9.9)', async () => {
    mockConnRowsFor([
      { id: 'eq-A', serialNumber: 'SN-A', productId: 'P1' },
      { id: 'eq-B', serialNumber: 'SN-B', productId: 'P1' },
      { id: 'eq-C', serialNumber: 'SN-C', productId: 'P2' },
    ]);

    await syncEquipmentRowsForSalesRecord(
      'sale-1',
      [{ serialNumber: 'SN-B', productId: 'P1', productName: 'รุ่น P1' }],
      shared
    );

    const unlinks = callsMatching("UPDATE customer_equipments SET salesRecordId = ''");
    expect(unlinks.map((c) => c[1][0]).sort()).toEqual(['eq-A', 'eq-C']);
    expect(conn.query.mock.calls.filter((c) => /DELETE/i.test(String(c[0])))).toHaveLength(0);
  });

  it('runs on a caller-supplied transaction connection without opening its own (atomic sale path)', async () => {
    // salesDashboardStore's createSaleWithLineItems writes the sale, its line
    // items and its machines in ONE withTransaction and hands that connection
    // down — the writer must join it, not start a nested transaction.
    const txConn = { query: vi.fn() };
    mockConnRowsFor([{ id: 'eq-A', serialNumber: 'SN-A', productId: 'P1' }], txConn);

    await syncEquipmentRowsForSalesRecord(
      'sale-1',
      [
        { serialNumber: 'SN-A', productId: 'P1', productName: 'รุ่น P1' },
        { serialNumber: 'SN-NEW', productId: 'P2', productName: 'รุ่น P2' },
      ],
      { customerId: 'cust-1' },
      txConn
    );

    expect(vi.mocked(withTransaction)).not.toHaveBeenCalled();
    expect(conn.query).not.toHaveBeenCalled();
    const updates = updateCalls(txConn);
    const inserts = txConn.query.mock.calls.filter((c) =>
      String(c[0]).includes('INSERT INTO customer_equipments')
    );
    expect(updates).toHaveLength(1);
    expect(updates[0][1].at(-1)).toBe('eq-A');
    expect(inserts).toHaveLength(1);
    expect(inserts[0][1][5]).toBe('SN-NEW');
    // The insert's id is generated inside the callback body, so a
    // withTransaction retry re-derives it rather than replaying a stale one.
    expect(inserts[0][1][0]).toEqual(expect.any(String));
    expect(inserts[0][1][0]).not.toBe('');
  });

  it('does nothing when salesRecordId is empty, even with a transaction connection', async () => {
    const txConn = { query: vi.fn() };
    await syncEquipmentRowsForSalesRecord('', [{ serialNumber: 'SN-A' }], {}, txConn);
    expect(txConn.query).not.toHaveBeenCalled();
    expect(vi.mocked(withTransaction)).not.toHaveBeenCalled();
  });
});

/**
 * Per-machine warranty TYPE (the sale form's dropdown: ประกันหลังขายเครื่อง /
 * ประกันจากซื้อ service contact / อื่นๆ → free text). It is stored as the Thai
 * label itself, because customer_equipments.warrantyType is free text that
 * EquipmentEditModal edits by hand.
 *
 * Precedence: the row's own non-blank value → the sale-level `shared` value →
 * blank. A blank NEVER erases what an existing row already stores — the UPDATE
 * writes `COALESCE(NULLIF(?, ''), warrantyType)`, so an omitted field keeps the
 * column as-is instead of wiping a warranty someone typed by hand.
 */
describe('syncEquipmentRowsForSalesRecord — per-machine warranty type', () => {
  const shared = { customerId: 'cust-1', productId: 'P1', productName: 'รุ่น P1' };
  const AFTER_SALE = 'ประกันหลังขายเครื่อง';
  const SERVICE_CONTRACT = 'ประกันจากซื้อ service contact';

  it('gives two machines on ONE bill two DIFFERENT warranty types', async () => {
    mockConnRowsFor([
      { id: 'eq-A', serialNumber: 'SN-A', productId: 'P1' },
      { id: 'eq-B', serialNumber: 'SN-B', productId: 'P1' },
    ]);

    await syncEquipmentRowsForSalesRecord(
      'sale-1',
      [
        { serialNumber: 'SN-A', productId: 'P1', productName: 'รุ่น P1', warrantyType: AFTER_SALE },
        {
          serialNumber: 'SN-B',
          productId: 'P1',
          productName: 'รุ่น P1',
          warrantyType: SERVICE_CONTRACT,
        },
      ],
      shared
    );

    const updates = updateCalls();
    expect(updates).toHaveLength(2);
    const byId = (id: string) => updates.find((c) => c[1].at(-1) === id)![1];
    expect(byId('eq-A')[P_WARRANTY_TYPE]).toBe(AFTER_SALE);
    expect(byId('eq-B')[P_WARRANTY_TYPE]).toBe(SERVICE_CONTRACT);
    // Neither machine picked up the other's arrangement.
    expect(byId('eq-A')[P_WARRANTY_TYPE]).not.toBe(byId('eq-B')[P_WARRANTY_TYPE]);
  });

  it('keeps each machine on its OWN warranty type when the list is resubmitted out of order', async () => {
    // Identity matching (serial first) must carry the warranty type with the
    // physical unit, exactly like it carries the service history.
    mockConnRowsFor([
      { id: 'eq-A', serialNumber: 'SN-A', productId: 'P1' },
      { id: 'eq-B', serialNumber: 'SN-B', productId: 'P1' },
    ]);

    await syncEquipmentRowsForSalesRecord(
      'sale-1',
      [
        {
          serialNumber: 'SN-B',
          productId: 'P1',
          productName: 'รุ่น P1',
          warrantyType: SERVICE_CONTRACT,
        },
        { serialNumber: 'SN-A', productId: 'P1', productName: 'รุ่น P1', warrantyType: AFTER_SALE },
      ],
      shared
    );

    const updates = updateCalls();
    const byId = (id: string) => updates.find((c) => c[1].at(-1) === id)![1];
    expect(byId('eq-A')[P_SERIAL]).toBe('SN-A');
    expect(byId('eq-A')[P_WARRANTY_TYPE]).toBe(AFTER_SALE);
    expect(byId('eq-B')[P_SERIAL]).toBe('SN-B');
    expect(byId('eq-B')[P_WARRANTY_TYPE]).toBe(SERVICE_CONTRACT);
  });

  it('carries a free-text "อื่นๆ" value through verbatim, and mixes it with a dropdown value on the same bill', async () => {
    mockConnRowsFor([]);
    const CUSTOM = 'ประกันเครื่อง 2 ปี on-site';

    await syncEquipmentRowsForSalesRecord(
      'sale-1',
      [
        { serialNumber: 'SN-1', productId: 'P1', productName: 'รุ่น P1', warrantyType: CUSTOM },
        { serialNumber: 'SN-2', productId: 'P1', productName: 'รุ่น P1', warrantyType: AFTER_SALE },
      ],
      shared
    );

    const inserts = callsMatching('INSERT INTO customer_equipments');
    expect(inserts).toHaveLength(2);
    const bySerial = (sn: string) => inserts.find((c) => c[1][I_SERIAL] === sn)![1];
    expect(bySerial('SN-1')[I_WARRANTY_TYPE]).toBe(CUSTOM);
    expect(bySerial('SN-2')[I_WARRANTY_TYPE]).toBe(AFTER_SALE);
  });

  it('falls back to the sale-level template when a row names no warranty type of its own', async () => {
    mockConnRowsFor([{ id: 'eq-A', serialNumber: 'SN-A', productId: 'P1' }]);

    await syncEquipmentRowsForSalesRecord(
      'sale-1',
      [
        { serialNumber: 'SN-A', productId: 'P1', productName: 'รุ่น P1' }, // omitted entirely
        { serialNumber: 'SN-B', productId: 'P1', productName: 'รุ่น P1', warrantyType: '   ' }, // blank
      ],
      { ...shared, warrantyType: AFTER_SALE }
    );

    expect(updateCalls()[0][1][P_WARRANTY_TYPE]).toBe(AFTER_SALE);
    expect(callsMatching('INSERT INTO customer_equipments')[0][1][I_WARRANTY_TYPE]).toBe(AFTER_SALE);
  });

  it('a row that owns its warranty type beats the sale-level template', async () => {
    mockConnRowsFor([]);

    await syncEquipmentRowsForSalesRecord(
      'sale-1',
      [
        { serialNumber: 'SN-1', warrantyType: SERVICE_CONTRACT },
        { serialNumber: 'SN-2' },
      ],
      { ...shared, warrantyType: AFTER_SALE }
    );

    const inserts = callsMatching('INSERT INTO customer_equipments');
    const bySerial = (sn: string) => inserts.find((c) => c[1][I_SERIAL] === sn)![1];
    expect(bySerial('SN-1')[I_WARRANTY_TYPE]).toBe(SERVICE_CONTRACT);
    expect(bySerial('SN-2')[I_WARRANTY_TYPE]).toBe(AFTER_SALE);
  });

  it('does NOT blank an existing warranty type when the payload omits it (no silent data loss)', async () => {
    // eq-A already carries a hand-typed value from EquipmentEditModal. Editing
    // an unrelated field on the sale must leave it alone.
    mockConnRowsFor([{ id: 'eq-A', serialNumber: 'SN-A', productId: 'P1' }]);

    await syncEquipmentRowsForSalesRecord(
      'sale-1',
      [{ serialNumber: 'SN-A', productId: 'P1', productName: 'รุ่น P1' }],
      shared // no warrantyType anywhere in the payload
    );

    const update = updateCalls()[0];
    // The bound value is blank...
    expect(update[1][P_WARRANTY_TYPE]).toBe('');
    // ...and the statement therefore keeps the column's current value rather
    // than overwriting it with ''. Erasing a hand-typed warranty here would be
    // the data-loss bug this guards.
    expect(String(update[0]).replace(/\s+/g, ' ')).toContain(
      "warrantyType = COALESCE(NULLIF(?, ''), warrantyType)"
    );
    // Every other field still updates normally (the preserve rule is scoped to
    // warrantyType alone).
    expect(update[1][P_SERIAL]).toBe('SN-A');
    expect(update[1][P_PRODUCT_ID]).toBe('P1');
  });

  it('a supplied warranty type still overwrites whatever the row held before', async () => {
    mockConnRowsFor([{ id: 'eq-A', serialNumber: 'SN-A', productId: 'P1' }]);

    await syncEquipmentRowsForSalesRecord(
      'sale-1',
      [{ serialNumber: 'SN-A', productId: 'P1', productName: 'รุ่น P1', warrantyType: AFTER_SALE }],
      shared
    );

    // Non-blank param → NULLIF passes it through → the column is overwritten.
    expect(updateCalls()[0][1][P_WARRANTY_TYPE]).toBe(AFTER_SALE);
  });

  it('leaves the warranty type blank on a brand-new machine nobody typed one for', async () => {
    mockConnRowsFor([]);

    await syncEquipmentRowsForSalesRecord('sale-1', [{ serialNumber: 'SN-NEW' }], shared);

    const inserts = callsMatching('INSERT INTO customer_equipments');
    expect(inserts).toHaveLength(1);
    expect(inserts[0][1][I_WARRANTY_TYPE]).toBe('');
  });

  it('sanitizes the warranty type like every other free-text field', async () => {
    mockConnRowsFor([]);

    await syncEquipmentRowsForSalesRecord(
      'sale-1',
      [{ serialNumber: 'SN-1', warrantyType: '<script>alert(1)</script>ประกัน 1 ปี' }],
      shared
    );

    const written = String(
      callsMatching('INSERT INTO customer_equipments')[0][1][I_WARRANTY_TYPE]
    );
    expect(written).not.toContain('<script>');
    expect(written).toContain('ประกัน 1 ปี');
  });

  it('never turns a warranty type into an insert, an unlink or a delete', async () => {
    // The invariants the whole writer rests on are unaffected by the new field.
    mockConnRowsFor([
      { id: 'eq-A', serialNumber: 'SN-A', productId: 'P1' },
      { id: 'eq-B', serialNumber: 'SN-B', productId: 'P1' },
    ]);

    await syncEquipmentRowsForSalesRecord(
      'sale-1',
      [
        { serialNumber: 'SN-A', productId: 'P1', productName: 'รุ่น P1', warrantyType: AFTER_SALE },
        { serialNumber: 'SN-B', productId: 'P1', productName: 'รุ่น P1' },
      ],
      shared
    );

    expect(callsMatching('INSERT INTO customer_equipments')).toHaveLength(0);
    expect(callsMatching("UPDATE customer_equipments SET salesRecordId = ''")).toHaveLength(0);
    expect(conn.query.mock.calls.filter((c) => /DELETE/i.test(String(c[0])))).toHaveLength(0);
  });

  it('is idempotent: re-running the same payload rewrites the same rows in place', async () => {
    // withTransaction retries the callback, so a second identical run must not
    // duplicate rows or shuffle warranty types.
    const run = async () => {
      conn.query.mockReset();
      mockConnRowsFor([
        { id: 'eq-A', serialNumber: 'SN-A', productId: 'P1' },
        { id: 'eq-B', serialNumber: 'SN-B', productId: 'P1' },
      ]);
      await syncEquipmentRowsForSalesRecord(
        'sale-1',
        [
          {
            serialNumber: 'SN-A',
            productId: 'P1',
            productName: 'รุ่น P1',
            warrantyType: AFTER_SALE,
          },
          {
            serialNumber: 'SN-B',
            productId: 'P1',
            productName: 'รุ่น P1',
            warrantyType: SERVICE_CONTRACT,
          },
        ],
        shared
      );
      return updateCalls().map((c) => [c[1].at(-1), c[1][P_WARRANTY_TYPE]]);
    };

    const first = await run();
    const second = await run();
    expect(second).toEqual(first);
    expect(first).toEqual([
      ['eq-A', AFTER_SALE],
      ['eq-B', SERVICE_CONTRACT],
    ]);
    expect(callsMatching('INSERT INTO customer_equipments')).toHaveLength(0);
  });
});

/**
 * PASS 0 — matching by ROW ID, ahead of serial and ahead of position.
 *
 * The sale edit form loads a bill's machines and sends their
 * `customer_equipments.id` back on save, so a machine whose serial is still
 * blank (legal since serials became optional) stays on ITS OWN row instead of
 * being paired by the position of a text box the admin cannot tell apart.
 *
 * The id is a SELECTOR inside `WHERE salesRecordId = ?`, never an address:
 * anything not among this sale's own rows is ignored.
 */
describe('syncEquipmentRowsForSalesRecord — pass 0: row id', () => {
  const shared = { customerId: 'cust-1', productId: 'P1', productName: 'รุ่น P1' };

  /** Bound values keyed by column, so a statement that OMITS a column (the
   * mixed-model preserve rule below) can be read as easily as a full one. */
  function boundByColumn(call: unknown[]) {
    const sql = String(call[0]).replace(/\s+/g, ' ');
    const setPart = sql.slice(sql.indexOf('SET ') + 4, sql.lastIndexOf(' WHERE '));
    // Split on the commas that separate assignments only — never the ones
    // inside COALESCE(NULLIF(?, ''), col).
    const columns = setPart
      .split(/,\s*(?=[A-Za-z_]+\s*=)/)
      .map((fragment) => fragment.trim().split(/\s*=/)[0]);
    const params = call[1] as unknown[];
    const out: Record<string, unknown> = { __id: params[params.length - 1] };
    columns.forEach((col, i) => {
      out[col] = params[i];
    });
    return out;
  }

  const updatesByColumn = () => updateCalls().map((c) => boundByColumn(c));

  it('binds a machine to the id it was loaded from, even when another row already owns that serial', async () => {
    mockConnRowsFor([
      { id: 'eq-A', serialNumber: 'SN-A', productId: 'P1' },
      { id: 'eq-B', serialNumber: 'SN-B', productId: 'P1' },
    ]);

    // The admin corrected a mistyped serial: the machine in row eq-A is really
    // the one carrying SN-B. Serial matching alone would hand SN-B to eq-B.
    await syncEquipmentRowsForSalesRecord(
      'sale-1',
      [
        { id: 'eq-A', serialNumber: 'SN-B' },
        { id: 'eq-B', serialNumber: 'SN-A' },
      ],
      shared
    );

    const rows = updatesByColumn();
    expect(rows).toHaveLength(2);
    expect(rows.find((r) => r.__id === 'eq-A')!.serialNumber).toBe('SN-B');
    expect(rows.find((r) => r.__id === 'eq-B')!.serialNumber).toBe('SN-A');
    expect(callsMatching('INSERT INTO customer_equipments')).toHaveLength(0);
    expect(callsMatching("UPDATE customer_equipments SET salesRecordId = ''")).toHaveLength(0);
  });

  it('keeps two BLANK-serial machines of the same model on their own rows when the boxes are reordered', async () => {
    // The scenario this whole pass exists for: nothing distinguishes these two
    // rows — same model, no serial, invisible createdAt order — so position
    // used to decide, and a re-save that filled the serials in the other order
    // moved one machine's service history onto the other machine.
    mockConnRowsFor([
      { id: 'eq-1', serialNumber: '', productId: 'P1' },
      { id: 'eq-2', serialNumber: '', productId: 'P1' },
    ]);

    await syncEquipmentRowsForSalesRecord(
      'sale-1',
      [
        { id: 'eq-2', serialNumber: 'SN-SECOND' },
        { id: 'eq-1', serialNumber: 'SN-FIRST' },
      ],
      shared
    );

    const rows = updatesByColumn();
    expect(rows).toHaveLength(2);
    // Positional pairing would have written SN-SECOND onto eq-1.
    expect(rows.find((r) => r.__id === 'eq-1')!.serialNumber).toBe('SN-FIRST');
    expect(rows.find((r) => r.__id === 'eq-2')!.serialNumber).toBe('SN-SECOND');
    expect(callsMatching('INSERT INTO customer_equipments')).toHaveLength(0);
    expect(callsMatching("UPDATE customer_equipments SET salesRecordId = ''")).toHaveLength(0);
  });

  it('IGNORES an id that is not one of this sale’s machines, falling back to serial then position', async () => {
    mockConnRowsFor([
      { id: 'eq-A', serialNumber: 'SN-A', productId: 'P1' },
      { id: 'eq-B', serialNumber: '', productId: 'P1' },
    ]);

    // 'eq-OTHER' belongs to a different sale (or to nothing at all): a stale
    // tab, a hand-edited request. It must never reach that machine.
    await syncEquipmentRowsForSalesRecord(
      'sale-1',
      [
        { id: 'eq-OTHER', serialNumber: 'SN-A' }, // → falls back to the serial pass
        { id: 'eq-GONE', serialNumber: '' }, // → falls back to the positional pass
      ],
      shared
    );

    const rows = updatesByColumn();
    expect(rows.map((r) => r.__id).sort()).toEqual(['eq-A', 'eq-B']);
    expect(rows.find((r) => r.__id === 'eq-A')!.serialNumber).toBe('SN-A');
    expect(rows.find((r) => r.__id === 'eq-B')!.serialNumber).toBe('');
    // Nothing was written to, inserted for, or unlinked because of the foreign ids.
    expect(callsMatching('INSERT INTO customer_equipments')).toHaveLength(0);
    expect(callsMatching("UPDATE customer_equipments SET salesRecordId = ''")).toHaveLength(0);
    expect(
      conn.query.mock.calls.some((c) => JSON.stringify(c[1] ?? []).includes('eq-OTHER'))
    ).toBe(false);
    expect(conn.query.mock.calls.filter((c) => /DELETE/i.test(String(c[0])))).toHaveLength(0);
  });

  it('pairs the same id only ONCE, and the duplicate claim never lands on another machine', async () => {
    mockConnRowsFor([
      { id: 'eq-A', serialNumber: '', productId: 'P1' },
      { id: 'eq-B', serialNumber: '', productId: 'P1' },
    ]);

    await syncEquipmentRowsForSalesRecord(
      'sale-1',
      [
        { id: 'eq-A', serialNumber: 'SN-1' },
        { id: 'eq-A', serialNumber: 'SN-2' }, // duplicate claim
      ],
      shared
    );

    const rows = updatesByColumn();
    // First claim wins the id. The second says it is the SAME physical machine,
    // which cannot be true — so it is barred from the positional fallback: it
    // must not be handed eq-B and stamp SN-2 onto a machine the payload never
    // said anything about. It becomes a new row instead, and eq-B is UNLINKED,
    // never deleted, so its warranty/service history stays under the customer.
    expect(rows).toHaveLength(1);
    expect(rows[0].__id).toBe('eq-A');
    expect(rows[0].serialNumber).toBe('SN-1');
    const inserted = callsMatching('INSERT INTO customer_equipments');
    expect(inserted).toHaveLength(1);
    expect(inserted[0][1][5]).toBe('SN-2');
    expect(inserted[0][1][0]).not.toBe('eq-A');
    expect(callsMatching("UPDATE customer_equipments SET salesRecordId = ''")).toEqual([
      ["UPDATE customer_equipments SET salesRecordId = '' WHERE id = ?", ['eq-B']],
    ]);
    expect(conn.query.mock.calls.filter((c) => /DELETE/i.test(String(c[0])))).toHaveLength(0);
  });

  it('a duplicate id still gets the SERIAL pass — it lands on the machine that serial names', async () => {
    mockConnRowsFor([
      { id: 'eq-A', serialNumber: '', productId: 'P1' },
      { id: 'eq-B', serialNumber: 'SN-B', productId: 'P1' },
    ]);

    await syncEquipmentRowsForSalesRecord(
      'sale-1',
      [
        { id: 'eq-A', serialNumber: 'SN-1' },
        { id: 'eq-A', serialNumber: 'SN-B' }, // bad id, but a serial that IS eq-B
      ],
      shared
    );

    const rows = updatesByColumn();
    expect(rows.map((r) => r.__id).sort()).toEqual(['eq-A', 'eq-B']);
    expect(rows.find((r) => r.__id === 'eq-B')!.serialNumber).toBe('SN-B');
    expect(callsMatching('INSERT INTO customer_equipments')).toHaveLength(0);
    expect(callsMatching("UPDATE customer_equipments SET salesRecordId = ''")).toHaveLength(0);
  });

  it('a FOREIGN id still degrades to position — only a self-contradicting one is barred', async () => {
    mockConnRowsFor([
      { id: 'eq-A', serialNumber: '', productId: 'P1' },
      { id: 'eq-B', serialNumber: '', productId: 'P1' },
    ]);

    await syncEquipmentRowsForSalesRecord(
      'sale-1',
      [
        { id: 'not-this-sale-1', serialNumber: 'SN-1' },
        { id: 'not-this-sale-2', serialNumber: 'SN-2' },
      ],
      shared
    );

    const rows = updatesByColumn();
    expect(rows.find((r) => r.__id === 'eq-A')!.serialNumber).toBe('SN-1');
    expect(rows.find((r) => r.__id === 'eq-B')!.serialNumber).toBe('SN-2');
    expect(callsMatching('INSERT INTO customer_equipments')).toHaveLength(0);
    expect(callsMatching("UPDATE customer_equipments SET salesRecordId = ''")).toHaveLength(0);
  });

  it('matches an id even when the driver hands back a non-string id column', async () => {
    // A number/Buffer id would fail `===` against the submitted string and drop
    // the machine into the POSITIONAL pass — the exact rebind pass 0 prevents.
    conn.query.mockImplementation((sql: string) => {
      if (sql.includes('SELECT id, serialNumber FROM customer_equipments')) {
        return Promise.resolve([[
          { id: 1001, serialNumber: '' },
          { id: 1002, serialNumber: '' },
        ]]);
      }
      if (sql.includes('SELECT id, productId FROM customer_equipments')) {
        return Promise.resolve([[
          { id: 1001, productId: 'P1' },
          { id: 1002, productId: 'P1' },
        ]]);
      }
      return Promise.resolve([{ affectedRows: 1 }]);
    });

    await syncEquipmentRowsForSalesRecord(
      'sale-1',
      [
        { id: '1002', serialNumber: 'SN-SECOND' },
        { id: '1001', serialNumber: 'SN-FIRST' },
      ],
      shared
    );

    const rows = updatesByColumn();
    expect(rows.find((r) => r.__id === '1001')!.serialNumber).toBe('SN-FIRST');
    expect(rows.find((r) => r.__id === '1002')!.serialNumber).toBe('SN-SECOND');
  });

  it('an id nobody sent changes nothing: serial matching still decides, exactly as today', async () => {
    mockConnRowsFor([
      { id: 'eq-A', serialNumber: 'SN-A', productId: 'P1' },
      { id: 'eq-B', serialNumber: 'SN-B', productId: 'P1' },
    ]);

    await syncEquipmentRowsForSalesRecord(
      'sale-1',
      [
        { serialNumber: 'SN-B' }, // no id anywhere in the payload
        { serialNumber: 'SN-A' },
      ],
      shared
    );

    const rows = updatesByColumn();
    expect(rows.find((r) => r.__id === 'eq-A')!.serialNumber).toBe('SN-A');
    expect(rows.find((r) => r.__id === 'eq-B')!.serialNumber).toBe('SN-B');
  });

  it('an id nobody sent changes nothing: blank serials still pair positionally', async () => {
    mockConnRowsFor([
      { id: 'eq-1', serialNumber: '', productId: 'P1' },
      { id: 'eq-2', serialNumber: '', productId: 'P1' },
    ]);

    await syncEquipmentRowsForSalesRecord(
      'sale-1',
      [{ serialNumber: 'SN-FIRST' }, { serialNumber: 'SN-SECOND' }],
      shared
    );

    const rows = updatesByColumn();
    expect(rows.find((r) => r.__id === 'eq-1')!.serialNumber).toBe('SN-FIRST');
    expect(rows.find((r) => r.__id === 'eq-2')!.serialNumber).toBe('SN-SECOND');
    expect(callsMatching('INSERT INTO customer_equipments')).toHaveLength(0);
    expect(callsMatching("UPDATE customer_equipments SET salesRecordId = ''")).toHaveLength(0);
  });

  it('an id never becomes a new row’s primary key', async () => {
    mockConnRowsFor([]);

    await syncEquipmentRowsForSalesRecord(
      'sale-1',
      [{ id: 'eq-CHOSEN', serialNumber: 'SN-NEW' }],
      shared
    );

    const inserts = callsMatching('INSERT INTO customer_equipments');
    expect(inserts).toHaveLength(1);
    expect(inserts[0][1][0]).not.toBe('eq-CHOSEN');
    expect(inserts[0][1][0]).toEqual(expect.any(String));
  });

  it('a machine paired by id still keeps the history columns the sync never writes', async () => {
    mockConnRowsFor([{ id: 'eq-A', serialNumber: '', productId: 'P1' }]);

    await syncEquipmentRowsForSalesRecord(
      'sale-1',
      [{ id: 'eq-A', serialNumber: 'SN-A' }],
      shared
    );

    const sql = String(updateCalls()[0][0]);
    for (const column of ['note', 'calibrationDate', 'ownershipSource', 'warrantyAlertEnabled', 'salesRecordId', 'createdAt']) {
      expect(sql).not.toContain(`${column} =`);
    }
    expect(conn.query.mock.calls.filter((c) => /DELETE/i.test(String(c[0])))).toHaveLength(0);
  });

  /**
   * The second half of the same wound: a bill whose machines are NOT all one
   * model cannot be described by the sale form's ONE product + ONE warranty
   * pair, so a re-save must not stamp them over every machine.
   */
  describe('mixed-model bills are not restamped by the one-product template', () => {
    // What the legacy edit form actually sends: bare serials (plus, now, their
    // row ids) inheriting one sale-level product and one warranty pair.
    const legacyTemplate = {
      customerId: 'cust-1',
      productId: 'P1',
      productName: 'เครื่องวัด A',
      quotationNumber: 'QT-1',
      warrantyCertNumber: '',
      warrantyType: '',
      warrantyStartDate: '2026-03-01',
      warrantyEndDate: '2027-03-01',
      status: 'Active' as const,
    };

    it('leaves the model and warranty dates of every machine alone', async () => {
      // P1 x2 + P2 x1 — the ตู้อบ (eq-3) is a different model with a longer
      // warranty and its own installation history.
      mockConnRowsFor([
        { id: 'eq-1', serialNumber: '', productId: 'P1' },
        { id: 'eq-2', serialNumber: '', productId: 'P1' },
        { id: 'eq-3', serialNumber: '', productId: 'P2' },
      ]);

      await syncEquipmentRowsForSalesRecord(
        'sale-1',
        [
          { id: 'eq-1', serialNumber: 'SN-A-111' },
          { id: 'eq-2', serialNumber: 'SN-A-222' },
          { id: 'eq-3', serialNumber: 'SN-B-777' },
        ],
        legacyTemplate
      );

      const rows = updatesByColumn();
      expect(rows).toHaveLength(3);
      for (const row of rows) {
        // The columns the template cannot honestly describe are not in the
        // statement at all, so the stored values survive.
        expect(row).not.toHaveProperty('productId');
        expect(row).not.toHaveProperty('productName');
        expect(row).not.toHaveProperty('warrantyStartDate');
        expect(row).not.toHaveProperty('warrantyEndDate');
      }
      // ...while the serials the admin actually typed DO land, each on its own row.
      expect(rows.find((r) => r.__id === 'eq-3')!.serialNumber).toBe('SN-B-777');
      expect(rows.find((r) => r.__id === 'eq-1')!.serialNumber).toBe('SN-A-111');
      expect(callsMatching('INSERT INTO customer_equipments')).toHaveLength(0);
      expect(callsMatching("UPDATE customer_equipments SET salesRecordId = ''")).toHaveLength(0);
    });

    it('a row that names its OWN model still writes it, mixed bill or not', async () => {
      mockConnRowsFor([
        { id: 'eq-1', serialNumber: 'SN-1', productId: 'P1' },
        { id: 'eq-3', serialNumber: 'SN-9', productId: 'P2' },
      ]);

      await syncEquipmentRowsForSalesRecord(
        'sale-1',
        [
          { serialNumber: 'SN-1', productId: 'P1', productName: 'รุ่น P1', warrantyEndDate: '2027-01-31' },
          { serialNumber: 'SN-9', productId: 'P2', productName: 'รุ่น P2', warrantyEndDate: '2028-03-01' },
        ],
        legacyTemplate
      );

      const rows = updatesByColumn();
      expect(rows.find((r) => r.__id === 'eq-3')!.productId).toBe('P2');
      expect(rows.find((r) => r.__id === 'eq-3')!.warrantyEndDate).toBe('2028-03-01');
      expect(rows.find((r) => r.__id === 'eq-1')!.productId).toBe('P1');
    });

    it('a genuine ONE-MODEL sale still propagates a product change to every machine', async () => {
      // The behaviour that must not regress: all three machines are P1, the
      // admin changes the sale's product to P9, and the machines follow.
      mockConnRowsFor([
        { id: 'eq-1', serialNumber: 'SN-1', productId: 'P1' },
        { id: 'eq-2', serialNumber: 'SN-2', productId: 'P1' },
      ]);

      await syncEquipmentRowsForSalesRecord(
        'sale-1',
        [
          { id: 'eq-1', serialNumber: 'SN-1' },
          { id: 'eq-2', serialNumber: 'SN-2' },
        ],
        { ...legacyTemplate, productId: 'P9', productName: 'เครื่องวัด รุ่นใหม่' }
      );

      const rows = updatesByColumn();
      expect(rows).toHaveLength(2);
      for (const row of rows) {
        expect(row.productId).toBe('P9');
        expect(row.productName).toBe('เครื่องวัด รุ่นใหม่');
        expect(row.warrantyStartDate).toBe('2026-03-01');
        expect(row.warrantyEndDate).toBe('2027-03-01');
      }
    });

    it('never writes status on an existing row, so an Expired machine is not resurrected', async () => {
      mockConnRowsFor([{ id: 'eq-A', serialNumber: 'SN-A', productId: 'P1' }]);

      await syncEquipmentRowsForSalesRecord(
        'sale-1',
        [{ id: 'eq-A', serialNumber: 'SN-A' }],
        legacyTemplate // status: 'Active'
      );

      const sql = String(updateCalls()[0][0]);
      expect(sql).not.toContain('status =');
      // A brand-new machine still starts Active, though.
      conn.query.mockReset();
      mockConnRowsFor([]);
      await syncEquipmentRowsForSalesRecord('sale-1', [{ serialNumber: 'SN-NEW' }], legacyTemplate);
      // INSERT bind order: ..., warrantyStartDate, warrantyEndDate, status, ...
      expect(callsMatching('INSERT INTO customer_equipments')[0][1][11]).toBe('Active');
    });

    it('does not erase a hand-typed warranty certificate number', async () => {
      // The sale form has no ใบรับประกัน field and both sale routes send "" —
      // which must mean "no opinion", exactly like warrantyType.
      mockConnRowsFor([{ id: 'eq-A', serialNumber: 'SN-A', productId: 'P1' }]);

      await syncEquipmentRowsForSalesRecord(
        'sale-1',
        [{ id: 'eq-A', serialNumber: 'SN-A' }],
        legacyTemplate
      );

      const update = updateCalls()[0];
      expect(boundByColumn(update).warrantyCertNumber).toBe('');
      expect(String(update[0]).replace(/\s+/g, ' ')).toContain(
        "warrantyCertNumber = COALESCE(NULLIF(?, ''), warrantyCertNumber)"
      );
    });
  });

  /**
   * A sale an invoice made carries no warranty dates of its own (its machines
   * hold them), and the dashboard form no longer asks for them on such a sale —
   * so a cost-only or serial-only save arrives with a template that has NONE.
   * That must read as "no opinion", not as "clear the warranty of every machine".
   */
  describe('a sale-level template with no warranty dates leaves the machines\' own dates alone', () => {
    const bare = {
      customerId: 'cust-1', productId: 'P1', productName: 'เครื่องวัด A',
      quotationNumber: '', warrantyCertNumber: '', warrantyType: '',
      warrantyStartDate: null, warrantyEndDate: null, status: 'Active' as const,
    };

    it('does not write the dates of a row that inherits them, on a one-model sale', async () => {
      mockConnRowsFor([{ id: 'eq-1', serialNumber: '', productId: 'P1' }, { id: 'eq-2', serialNumber: '', productId: 'P1' }]);
      await syncEquipmentRowsForSalesRecord(
        'sale-1',
        [{ id: 'eq-1', serialNumber: 'SN-1' }, { id: 'eq-2', serialNumber: 'SN-2' }],
        bare
      );
      for (const row of updatesByColumn()) {
        expect(row).not.toHaveProperty('warrantyStartDate');
        expect(row).not.toHaveProperty('warrantyEndDate');
        // ...while the serial the admin typed lands.
        expect(row.serialNumber).toMatch(/^SN-[12]$/);
      }
    });

    it('still writes dates a row names itself, or that the template carries', async () => {
      mockConnRowsFor([{ id: 'eq-1', serialNumber: 'SN-1', productId: 'P1' }]);
      await syncEquipmentRowsForSalesRecord('sale-1', [{ id: 'eq-1', serialNumber: 'SN-1', warrantyStartDate: '2026-01-01', warrantyEndDate: '2027-01-01' }], bare);
      expect(updatesByColumn()[0].warrantyStartDate).toBe('2026-01-01');
      expect(updatesByColumn()[0].warrantyEndDate).toBe('2027-01-01');

      conn.query.mockReset();
      mockConnRowsFor([{ id: 'eq-1', serialNumber: 'SN-1', productId: 'P1' }]);
      await syncEquipmentRowsForSalesRecord('sale-1', [{ id: 'eq-1', serialNumber: 'SN-1' }], { ...bare, warrantyStartDate: '2026-03-01', warrantyEndDate: '2027-03-01' });
      expect(updatesByColumn()[0].warrantyStartDate).toBe('2026-03-01');
      expect(updatesByColumn()[0].warrantyEndDate).toBe('2027-03-01');
    });
  });

  /**
   * A sale an invoice made owns its product. Its "main" line (the largest
   * amount) can be a SERVICE, so the sale-level template carries the service's
   * product while every machine on the bill is one machine model — a list that
   * is NOT mixed, which is exactly the case that used to restamp the machines.
   * `keepModels` (the PUT route passes it for such a sale) stops that.
   */
  describe('keepModels — the machines of a sale a document made keep their own model', () => {
    // The template of an invoice whose biggest line is a service.
    const serviceMain = {
      customerId: 'cust-1', productId: 'SERVICE-9', productName: 'ค่าบริการติดตั้ง',
      quotationNumber: 'QT-1', warrantyCertNumber: '', warrantyType: '',
      warrantyStartDate: null, warrantyEndDate: null, status: 'Active' as const,
    };

    it('without keepModels a one-model sale is restamped with the template product (today)', async () => {
      mockConnRowsFor([
        { id: 'eq-1', serialNumber: '', productId: 'P1' },
        { id: 'eq-2', serialNumber: '', productId: 'P1' },
      ]);
      await syncEquipmentRowsForSalesRecord(
        'sale-1',
        [{ id: 'eq-1', serialNumber: 'SN-1' }, { id: 'eq-2', serialNumber: 'SN-2' }],
        serviceMain
      );
      for (const row of updatesByColumn()) {
        expect(row.productId).toBe('SERVICE-9');
        expect(row.productName).toBe('ค่าบริการติดตั้ง');
      }

      // `keepModels: false` is the same as leaving it out.
      conn.query.mockReset();
      mockConnRowsFor([{ id: 'eq-1', serialNumber: '', productId: 'P1' }]);
      await syncEquipmentRowsForSalesRecord(
        'sale-1',
        [{ id: 'eq-1', serialNumber: 'SN-1' }],
        serviceMain,
        undefined,
        { keepModels: false }
      );
      expect(updatesByColumn()[0].productId).toBe('SERVICE-9');
    });

    it('with keepModels a NON-mixed machine list keeps every machine\'s productId and productName', async () => {
      mockConnRowsFor([
        { id: 'eq-1', serialNumber: '', productId: 'P1' },
        { id: 'eq-2', serialNumber: '', productId: 'P1' },
      ]);
      await syncEquipmentRowsForSalesRecord(
        'sale-1',
        [{ id: 'eq-1', serialNumber: 'SN-1' }, { id: 'eq-2', serialNumber: 'SN-2' }],
        serviceMain,
        undefined,
        { keepModels: true }
      );
      const rows = updatesByColumn();
      expect(rows).toHaveLength(2);
      for (const row of rows) {
        expect(row).not.toHaveProperty('productId');
        expect(row).not.toHaveProperty('productName');
        // The serial the admin typed still lands, each on its own machine.
        expect(row.serialNumber).toMatch(/^SN-[12]$/);
      }
      expect(callsMatching('INSERT INTO customer_equipments')).toHaveLength(0);
      expect(callsMatching("UPDATE customer_equipments SET salesRecordId = ''")).toHaveLength(0);
    });

    it('with keepModels a row that names its OWN model still writes it', async () => {
      mockConnRowsFor([
        { id: 'eq-1', serialNumber: 'SN-1', productId: 'P1' },
        { id: 'eq-2', serialNumber: 'SN-2', productId: 'P1' },
      ]);
      await syncEquipmentRowsForSalesRecord(
        'sale-1',
        [
          { id: 'eq-1', serialNumber: 'SN-1', productId: 'P5', productName: 'รุ่น P5' },
          { id: 'eq-2', serialNumber: 'SN-2' },
        ],
        serviceMain,
        undefined,
        { keepModels: true }
      );
      const rows = updatesByColumn();
      expect(rows.find((r) => r.__id === 'eq-1')!.productId).toBe('P5');
      expect(rows.find((r) => r.__id === 'eq-1')!.productName).toBe('รุ่น P5');
      expect(rows.find((r) => r.__id === 'eq-2')).not.toHaveProperty('productId');
    });

    it('with keepModels a NEW machine is still born with the template product', async () => {
      mockConnRowsFor([{ id: 'eq-1', serialNumber: 'SN-1', productId: 'P1' }]);
      await syncEquipmentRowsForSalesRecord(
        'sale-1',
        [{ id: 'eq-1', serialNumber: 'SN-1' }, { serialNumber: 'SN-NEW' }],
        serviceMain,
        undefined,
        { keepModels: true }
      );
      const inserts = callsMatching('INSERT INTO customer_equipments');
      expect(inserts).toHaveLength(1);
      // INSERT bind order: id, salesRecordId, customerId, productId, productName, ...
      expect(inserts[0][1][3]).toBe('SERVICE-9');
      expect(inserts[0][1][4]).toBe('ค่าบริการติดตั้ง');
    });

    it('keepModels leaves the warranty-date rule alone: dates the template carries still stamp', async () => {
      mockConnRowsFor([{ id: 'eq-1', serialNumber: 'SN-1', productId: 'P1' }]);
      await syncEquipmentRowsForSalesRecord(
        'sale-1',
        [{ id: 'eq-1', serialNumber: 'SN-1' }],
        { ...serviceMain, warrantyStartDate: '2026-03-01', warrantyEndDate: '2027-03-01' },
        undefined,
        { keepModels: true }
      );
      const row = updatesByColumn()[0];
      expect(row).not.toHaveProperty('productId');
      expect(row.warrantyStartDate).toBe('2026-03-01');
      expect(row.warrantyEndDate).toBe('2027-03-01');
    });

    it('also works when the sync runs inside the caller\'s own connection', async () => {
      mockConnRowsFor([{ id: 'eq-1', serialNumber: 'SN-1', productId: 'P1' }]);
      await syncEquipmentRowsForSalesRecord(
        'sale-1',
        [{ id: 'eq-1', serialNumber: 'SN-1' }],
        serviceMain,
        conn as never,
        { keepModels: true }
      );
      expect(updatesByColumn()[0]).not.toHaveProperty('productId');
    });
  });
});

describe('findEquipmentsBySerial', () => {
  it('normalizes each serial with trim + lowercase, exactly like the sync matching (9.11)', async () => {
    topQuery.mockResolvedValue([[]]);

    await findEquipmentsBySerial(['  SN-a  ', 'sn-B']);

    const [sql, params] = topQuery.mock.calls[0];
    expect(String(sql)).toContain('LOWER(TRIM(e.serialNumber)) IN (?, ?)');
    expect(params).toEqual(['sn-a', 'sn-b']);
  });

  it('collapses serials that differ only by case/whitespace into one bind (9.11)', async () => {
    topQuery.mockResolvedValue([[]]);

    await findEquipmentsBySerial(['SN-A', ' sn-a', 'Sn-A  ']);

    const [sql, params] = topQuery.mock.calls[0];
    expect(params).toEqual(['sn-a']);
    expect(String(sql)).toContain('IN (?)');
  });

  it('returns the clashing machine with enough context to name it to the admin (9.11)', async () => {
    topQuery.mockResolvedValue([
      [
        {
          id: 'eq-A',
          serialNumber: 'SN-A',
          salesRecordId: 'sale-9',
          productName: 'รุ่น P1',
          customerName: 'สมชาย',
        },
      ],
    ]);

    const found = await findEquipmentsBySerial(['  sn-A ']);
    expect(found).toEqual([
      {
        id: 'eq-A',
        serialNumber: 'SN-A',
        salesRecordId: 'sale-9',
        productName: 'รุ่น P1',
        customerName: 'สมชาย',
      },
    ]);
  });

  it('skips the query entirely when every serial is blank', async () => {
    expect(await findEquipmentsBySerial(['', '   '])).toEqual([]);
    expect(await findEquipmentsBySerial([])).toEqual([]);
    expect(topQuery).not.toHaveBeenCalled();
  });

  it('is advisory only — a failed lookup degrades to "no duplicates" instead of blocking the save (D12/D13)', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    topQuery.mockRejectedValue(new Error('db down'));

    await expect(findEquipmentsBySerial(['SN-A'])).resolves.toEqual([]);
    errSpy.mockRestore();
  });
});

describe('countEquipments', () => {
  // The badge on /customers' อุปกรณ์ที่ขาย tab: the same rows listEquipments
  // returns, counted by the database instead of shipped to the browser.
  it('counts the rows of customer_equipments in one cheap query — no joins, no row data', async () => {
    topQuery.mockResolvedValue([[{ cnt: 42 }]]);

    expect(await countEquipments()).toBe(42);

    expect(topQuery).toHaveBeenCalledTimes(1);
    const [sql, params] = topQuery.mock.calls[0];
    expect(String(sql).replace(/\s+/g, ' ').trim()).toBe('SELECT COUNT(*) AS cnt FROM customer_equipments');
    expect(params ?? []).toEqual([]);
  });

  it('reads a BIGINT that arrives as a string, and an empty answer as zero', async () => {
    topQuery.mockResolvedValueOnce([[{ cnt: '7' }]]);
    expect(await countEquipments()).toBe(7);
    topQuery.mockResolvedValueOnce([[]]);
    expect(await countEquipments()).toBe(0);
  });

  it("counts one customer's machines with the same WHERE the list uses", async () => {
    topQuery.mockResolvedValue([[{ cnt: 3 }]]);

    expect(await countEquipments('c-1')).toBe(3);

    const [sql, params] = topQuery.mock.calls[0];
    expect(String(sql).replace(/\s+/g, ' ').trim()).toBe('SELECT COUNT(*) AS cnt FROM customer_equipments WHERE customerId = ?');
    expect(params).toEqual(['c-1']);
  });
});

describe('listCompanyEquipments', () => {
  // The company window on /customers: every machine of every customer of one
  // company, in the same joined shape and newest-first order the list uses.
  const squash = (sql: unknown) => String(sql).replace(/\s+/g, ' ').trim();

  it("reads the machines of the customers whose companyId is the company's, newest first", async () => {
    const rows = [{ id: 'eq-2' }, { id: 'eq-1' }];
    topQuery.mockResolvedValue([rows]);

    expect(await listCompanyEquipments('co-1')).toEqual(rows);

    expect(topQuery).toHaveBeenCalledTimes(1);
    const [sql, params] = topQuery.mock.calls[0];
    expect(params).toEqual(['co-1']);
    expect(squash(sql)).toContain('WHERE c.companyId = ?');
    expect(squash(sql)).toMatch(/ORDER BY e\.createdAt DESC$/);
  });

  it("uses the same joined SELECT as every other equipment read (customer, company and product names)", async () => {
    topQuery.mockResolvedValue([[]]);
    await listCompanyEquipments('co-1');
    const company = squash(topQuery.mock.calls[0][0]);

    topQuery.mockClear();
    await listEquipments('c-1');
    const customer = squash(topQuery.mock.calls[0][0]);

    // The list by customer is the very same text with its own WHERE.
    expect(company.replace('WHERE c.companyId = ?', 'WHERE e.customerId = ?')).toBe(customer);
    expect(company).toContain('LEFT JOIN customers c ON e.customerId = c.id');
    expect(company).toContain('co.name AS companyName');
  });

  it('answers an empty list for a company with no machines', async () => {
    topQuery.mockResolvedValue([[]]);
    expect(await listCompanyEquipments('co-none')).toEqual([]);
  });
});

describe('addEquipment', () => {
  it('stores a provided calibrationDate, truncated/sanitized like the warranty dates', async () => {
    topQuery.mockImplementation((sql: string) => {
      if (sql.startsWith('INSERT INTO customer_equipments')) return Promise.resolve([{ affectedRows: 1 }]);
      return Promise.resolve([[{ id: 'eq-1', calibrationDate: '2026-01-15' }]]);
    });

    await addEquipment({ customerId: 'c1', productId: 'p1', calibrationDate: '2026-01-15' });

    const insertCall = topQuery.mock.calls.find((c) => String(c[0]).startsWith('INSERT INTO customer_equipments'))!;
    const params = insertCall[1] as unknown[];
    // calibrationDate is the 2nd-to-last param, right before createdAt.
    expect(params[params.length - 2]).toBe('2026-01-15');
  });

  it('defaults calibrationDate to null when not provided', async () => {
    topQuery.mockImplementation((sql: string) => {
      if (sql.startsWith('INSERT INTO customer_equipments')) return Promise.resolve([{ affectedRows: 1 }]);
      return Promise.resolve([[{ id: 'eq-1' }]]);
    });

    await addEquipment({ customerId: 'c1', productId: 'p1' });

    const insertCall = topQuery.mock.calls.find((c) => String(c[0]).startsWith('INSERT INTO customer_equipments'))!;
    const params = insertCall[1] as unknown[];
    expect(params[params.length - 2]).toBeNull();
  });
});

describe('updateEquipment', () => {
  // getEquipment()'s SELECT resolves productName live via
  // COALESCE(NULLIF(e.productName, ''), p.title_th) — simulate that resolved
  // value coming back on the "existing" read, exactly as the real EQUIPMENT_SELECT
  // would when the raw column is empty but a catalog product is linked.
  function mockQueryFor(existingRow: Record<string, unknown>, updatedRow: Record<string, unknown>) {
    let updated = false;
    topQuery.mockImplementation((sql: string) => {
      if (sql.startsWith('UPDATE customer_equipments')) {
        updated = true;
        return Promise.resolve([{ affectedRows: 1 }]);
      }
      return Promise.resolve([[updated ? updatedRow : existingRow]]);
    });
  }

  it('does not freeze the live catalog title into the raw column on an unrelated edit', async () => {
    mockQueryFor(
      {
        id: 'eq-1',
        productId: 'prod-1',
        productName: 'Live Catalog Title', // as resolved by the COALESCE
        warrantyStartDate: null,
      },
      { id: 'eq-1', productId: 'prod-1', productName: 'Live Catalog Title', warrantyStartDate: '2026-01-01' }
    );

    // Client echoes back the whole record it loaded (incl. the resolved
    // productName) even though only warrantyStartDate changed.
    await updateEquipment('eq-1', {
      productId: 'prod-1',
      productName: 'Live Catalog Title',
      warrantyStartDate: '2026-01-01',
    });

    const updateCall = topQuery.mock.calls.find((c) => String(c[0]).startsWith('UPDATE customer_equipments'))!;
    const [, params] = updateCall;
    // productName is the 2nd bound param (customerId, productId, productName, ...)
    expect((params as unknown[])[2]).toBe('');
  });

  it('keeps a custom equipment\'s own productName when there is no linked catalog product', async () => {
    mockQueryFor(
      { id: 'eq-2', productId: '', productName: 'ปั๊มมือสอง', warrantyStartDate: null },
      { id: 'eq-2', productId: '', productName: 'ปั๊มมือสอง', warrantyStartDate: '2026-01-01' }
    );

    await updateEquipment('eq-2', {
      productId: '_custom',
      productName: 'ปั๊มมือสอง',
      warrantyStartDate: '2026-01-01',
    });

    const updateCall = topQuery.mock.calls.find((c) => String(c[0]).startsWith('UPDATE customer_equipments'))!;
    const [, params] = updateCall;
    expect((params as unknown[])[2]).toBe('ปั๊มมือสอง');
  });

  // deleteProduct copied the title onto the machine when the product went: that
  // stored name is now the ONLY copy, and blanking it on the next save would
  // erase the machine's model for good.
  it("keeps the stored name of a machine whose catalog product has been deleted", async () => {
    let updated = false;
    topQuery.mockImplementation((sql: string) => {
      if (sql.startsWith('SELECT id FROM products')) return Promise.resolve([[]]); // gone
      if (sql.startsWith('UPDATE customer_equipments')) {
        updated = true;
        return Promise.resolve([{ affectedRows: 1 }]);
      }
      return Promise.resolve([[{ id: 'eq-9', productId: 'prod-gone', productName: 'เครื่องชั่ง PX224', note: updated ? 'x' : null }]]);
    });

    await updateEquipment('eq-9', { productId: 'prod-gone', productName: 'เครื่องชั่ง PX224', note: 'x' });

    const updateCall = topQuery.mock.calls.find((c) => String(c[0]).startsWith('UPDATE customer_equipments'))!;
    expect((updateCall[1] as unknown[])[2]).toBe('เครื่องชั่ง PX224');
  });

  it('persists note and calibrationDate', async () => {
    mockQueryFor(
      { id: 'eq-3', productId: 'p1', productName: '', note: null, calibrationDate: null },
      { id: 'eq-3', productId: 'p1', productName: '', note: 'x', calibrationDate: '2026-02-01' }
    );

    await updateEquipment('eq-3', { note: 'x', calibrationDate: '2026-02-01' });

    const updateCall = topQuery.mock.calls.find((c) => String(c[0]).startsWith('UPDATE customer_equipments'))!;
    const params = updateCall[1] as unknown[];
    // note = index 10, calibrationDate = index 11 (see the UPDATE column list).
    expect(params[10]).toBe('x');
    expect(params[11]).toBe('2026-02-01');
  });
});

describe('declineWarrantyRenewal', () => {
  function mockQueryFor(existingRow: Record<string, unknown>) {
    let updated = false;
    topQuery.mockImplementation((sql: string) => {
      if (sql.startsWith('UPDATE customer_equipments')) {
        updated = true;
        return Promise.resolve([{ affectedRows: 1 }]);
      }
      return Promise.resolve([[updated ? { ...existingRow, status: 'Expired' } : existingRow]]);
    });
  }

  it('returns null when the equipment does not exist', async () => {
    topQuery.mockResolvedValue([[]]);
    expect(await declineWarrantyRenewal('missing')).toBeNull();
    expect(topQuery.mock.calls.some((c) => String(c[0]).startsWith('UPDATE customer_equipments'))).toBe(false);
  });

  it('flips status to Expired and writes a dated note when there was none before', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-09-04T10:00:00.000Z')); // Bangkok: Sep 4
    mockQueryFor({ id: 'eq-1', productId: 'prod-1', productName: '', status: 'Active', note: null });

    await declineWarrantyRenewal('eq-1');

    const updateCall = topQuery.mock.calls.find((c) => String(c[0]).startsWith('UPDATE customer_equipments'))!;
    const params = updateCall[1] as unknown[];
    // status is the 10th bound param, note is the 11th (see the UPDATE column list).
    expect(params[9]).toBe('Expired');
    expect(params[10]).toBe('หมดประกันแล้ว วันที่ 2026-09-04 - ลูกค้าไม่ต่อประกัน');
    vi.useRealTimers();
  });

  it('appends to an existing note instead of overwriting it', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-09-04T10:00:00.000Z'));
    mockQueryFor({ id: 'eq-1', productId: 'prod-1', productName: '', status: 'Active', note: 'ติดตั้งเมื่อ 2026-01-01' });

    await declineWarrantyRenewal('eq-1');

    const updateCall = topQuery.mock.calls.find((c) => String(c[0]).startsWith('UPDATE customer_equipments'))!;
    const params = updateCall[1] as unknown[];
    expect(params[10]).toBe(
      'ติดตั้งเมื่อ 2026-01-01\nหมดประกันแล้ว วันที่ 2026-09-04 - ลูกค้าไม่ต่อประกัน'
    );
    vi.useRealTimers();
  });
});

describe('listSchedules', () => {
  it('filters by equipmentId when given', async () => {
    topQuery.mockResolvedValue([[]]);
    await listSchedules('eq-1');
    expect(topQuery).toHaveBeenCalledWith(
      expect.stringContaining('WHERE equipmentId = ?'),
      ['eq-1']
    );
  });

  it('filters by customerId when given (and no equipmentId)', async () => {
    topQuery.mockResolvedValue([[]]);
    await listSchedules(undefined, 'cust-1');
    expect(topQuery).toHaveBeenCalledWith(
      expect.stringContaining('WHERE customerId = ?'),
      ['cust-1']
    );
  });

  it('returns everything when neither filter is given', async () => {
    topQuery.mockResolvedValue([[]]);
    await listSchedules();
    expect(topQuery).toHaveBeenCalledWith(expect.not.stringContaining('WHERE'));
  });
});

describe('addSchedule', () => {
  it('stores an equipment-scoped schedule with customerId left null', async () => {
    topQuery.mockImplementation((sql: string) => {
      if (sql.startsWith('INSERT INTO service_schedules')) return Promise.resolve([{ affectedRows: 1 }]);
      return Promise.resolve([[{ id: 'sch-1', equipmentId: 'eq-1' }]]);
    });

    await addSchedule({ equipmentId: 'eq-1', scheduleType: 'service', scheduledDate: '2026-09-04' });

    const insertCall = topQuery.mock.calls.find((c) => String(c[0]).startsWith('INSERT INTO service_schedules'))!;
    const params = insertCall[1] as unknown[];
    // (id, equipmentId, customerId, scheduleType, ...)
    expect(params[1]).toBe('eq-1');
    expect(params[2]).toBeNull();
    expect(params[3]).toBe('service');
  });

  it('stores a customer-scoped schedule with equipmentId left null and forces scheduleType to phone_call', async () => {
    topQuery.mockImplementation((sql: string) => {
      if (sql.startsWith('INSERT INTO service_schedules')) return Promise.resolve([{ affectedRows: 1 }]);
      return Promise.resolve([[{ id: 'sch-1', customerId: 'cust-1' }]]);
    });

    // Even if the caller asks for "service", there's no equipment context.
    await addSchedule({ customerId: 'cust-1', scheduleType: 'service' as any, scheduledDate: '2026-09-04' });

    const insertCall = topQuery.mock.calls.find((c) => String(c[0]).startsWith('INSERT INTO service_schedules'))!;
    const params = insertCall[1] as unknown[];
    expect(params[1]).toBeNull();
    expect(params[2]).toBe('cust-1');
    expect(params[3]).toBe('phone_call');
  });

  it('prefers equipmentId over customerId if a caller supplies both', async () => {
    topQuery.mockImplementation((sql: string) => {
      if (sql.startsWith('INSERT INTO service_schedules')) return Promise.resolve([{ affectedRows: 1 }]);
      return Promise.resolve([[{ id: 'sch-1' }]]);
    });

    await addSchedule({
      equipmentId: 'eq-1',
      customerId: 'cust-1',
      scheduleType: 'service',
      scheduledDate: '2026-09-04',
    });

    const insertCall = topQuery.mock.calls.find((c) => String(c[0]).startsWith('INSERT INTO service_schedules'))!;
    const params = insertCall[1] as unknown[];
    expect(params[1]).toBe('eq-1');
    expect(params[2]).toBeNull();
  });
});

describe('updateSchedule', () => {
  it('rejects setting status to completed — that transition must go through completeScheduleWithLog', async () => {
    topQuery.mockResolvedValue([[{ id: 'sch-1', status: 'pending', notes: '' }]]);

    await expect(updateSchedule('sch-1', { status: 'completed' })).rejects.toThrow(
      ScheduleCompletionRequiresLogError
    );
    expect(topQuery.mock.calls.some((c) => String(c[0]).startsWith('UPDATE service_schedules'))).toBe(false);
  });

  it('allows a normal field update that does not touch status', async () => {
    topQuery.mockImplementation((sql: string) => {
      if (String(sql).startsWith('UPDATE service_schedules')) return Promise.resolve([{ affectedRows: 1 }]);
      return Promise.resolve([[{ id: 'sch-1', status: 'pending', notes: 'old' }]]);
    });

    const result = await updateSchedule('sch-1', { notes: 'new' });
    expect(result?.status).toBe('pending');
  });

  it('keeps a customer-scoped schedule as phone_call even if asked to change scheduleType', async () => {
    topQuery.mockImplementation((sql: string) => {
      if (String(sql).startsWith('UPDATE service_schedules')) return Promise.resolve([{ affectedRows: 1 }]);
      return Promise.resolve([[{ id: 'sch-1', customerId: 'cust-1', status: 'pending', scheduleType: 'phone_call', notes: '' }]]);
    });

    await updateSchedule('sch-1', { scheduleType: 'service' as any });

    const updateCall = topQuery.mock.calls.find((c) => String(c[0]).startsWith('UPDATE service_schedules'))!;
    const params = updateCall[1] as unknown[];
    expect(params[0]).toBe('phone_call'); // scheduleType is the 1st SET value
  });
});

describe('cleanupEquipmentsForSalesRecord', () => {
  it('unlinks equipment from the sale — never deletes the rows', async () => {
    topQuery.mockResolvedValue([{ affectedRows: 2 }]);
    await cleanupEquipmentsForSalesRecord('sale-1');
    expect(topQuery).toHaveBeenCalledTimes(1);
    const [sql, params] = topQuery.mock.calls[0];
    expect(sql).not.toContain('DELETE');
    expect(sql).toContain("UPDATE customer_equipments SET salesRecordId = ''");
    expect(params).toEqual(['sale-1']);
  });

  it('does nothing when salesRecordId is empty', async () => {
    await cleanupEquipmentsForSalesRecord('');
    expect(topQuery).not.toHaveBeenCalled();
  });
});

describe('completeScheduleWithLog', () => {
  it('inserts the log and flips the schedule to completed in one transaction, then returns the persisted row', async () => {
    conn.query.mockImplementation((sql: string) => {
      if (sql.includes('SELECT status FROM service_schedules')) {
        return Promise.resolve([[{ status: 'pending' }]]);
      }
      return Promise.resolve([{ affectedRows: 1 }]);
    });
    topQuery.mockResolvedValue([[{ id: 'log-1', scheduleId: 's1', resultDetails: 'Fixed it' }]]);

    const result = await completeScheduleWithLog('s1', {
      serviceReportNumber: 'SR-1',
      resultDetails: 'Fixed it',
      customerFeedback: 'Happy',
    });

    expect(result).toEqual({ id: 'log-1', scheduleId: 's1', resultDetails: 'Fixed it' });

    const insertCall = conn.query.mock.calls.find(([sql]) => String(sql).includes('INSERT INTO service_logs'));
    expect(insertCall![1]).toEqual(
      expect.arrayContaining(['s1', 'SR-1', 'Fixed it', 'Happy'])
    );
    const updateCall = conn.query.mock.calls.find(([sql]) => String(sql).includes('UPDATE service_schedules'));
    expect(updateCall![1]).toEqual(['s1']);

    // The insert must run before the status flip (log<->completed invariant).
    const insertIdx = conn.query.mock.calls.findIndex(([sql]) => String(sql).includes('INSERT INTO service_logs'));
    const updateIdx = conn.query.mock.calls.findIndex(([sql]) => String(sql).includes('UPDATE service_schedules'));
    expect(insertIdx).toBeLessThan(updateIdx);
  });

  it('rejects with ScheduleNotPendingError (no insert/update) when the schedule is not pending', async () => {
    conn.query.mockImplementation((sql: string) => {
      if (sql.includes('SELECT status FROM service_schedules')) {
        return Promise.resolve([[{ status: 'completed' }]]);
      }
      return Promise.resolve([{ affectedRows: 1 }]);
    });

    await expect(completeScheduleWithLog('s1', {})).rejects.toThrow(ScheduleNotPendingError);
    expect(conn.query).toHaveBeenCalledTimes(1); // only the SELECT ... FOR UPDATE
    expect(topQuery).not.toHaveBeenCalled();
  });

  it('rejects with ScheduleNotPendingError when the schedule does not exist', async () => {
    conn.query.mockResolvedValue([[]]);
    await expect(completeScheduleWithLog('missing', {})).rejects.toThrow(ScheduleNotPendingError);
  });

  it('propagates a failure from the log insert without flipping the schedule status', async () => {
    conn.query.mockImplementation((sql: string) => {
      if (sql.includes('SELECT status FROM service_schedules')) {
        return Promise.resolve([[{ status: 'pending' }]]);
      }
      if (sql.includes('INSERT INTO service_logs')) {
        return Promise.reject(new Error('insert failed'));
      }
      return Promise.resolve([{ affectedRows: 1 }]);
    });

    await expect(completeScheduleWithLog('s1', {})).rejects.toThrow('insert failed');
    const updateCall = conn.query.mock.calls.find(([sql]) => String(sql).includes('UPDATE service_schedules'));
    expect(updateCall).toBeUndefined();
    expect(topQuery).not.toHaveBeenCalled();
  });
});

describe('getAlerts — "today" must be Bangkok (UTC+7) time, not server UTC', () => {
  beforeEach(() => {
    topQuery.mockResolvedValue([[]]);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('uses the Bangkok calendar date for overdue/cutoff comparisons during the UTC-lag window', async () => {
    // UTC 2026-08-04T19:00:00Z = Bangkok 2026-08-05T02:00:00+07:00. A naive
    // server-UTC "today" would say "2026-08-04"; the correct Bangkok "today"
    // is "2026-08-05".
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-04T19:00:00.000Z'));

    await getAlerts(30, 7);

    const warrantyCall = topQuery.mock.calls.find(([sql]) =>
      String(sql).includes('warrantyEndDate')
    );
    expect(warrantyCall![1][0]).toBe('2026-08-05'); // today
    expect(warrantyCall![1][1]).toBe('2026-09-04'); // +30 days from Bangkok today

    const missingDocCall = topQuery.mock.calls.find(([sql]) =>
      String(sql).includes('DATEDIFF')
    );
    expect(missingDocCall![1]).toEqual(['2026-08-05', '2026-08-05', '2026-08-04T19:00:00.000Z']);

    const scheduleCall = topQuery.mock.calls.find(([sql]) =>
      String(sql).includes('service_schedules')
    );
    expect(scheduleCall![1][0]).toBe('2026-08-12'); // +7 days from Bangkok today
  });

  it('marks a pending schedule from "yesterday" (server-UTC) as overdue during the lag window', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-04T19:00:00.000Z')); // Bangkok: Aug 5, 02:00

    topQuery.mockImplementation((sql: string) => {
      if (String(sql).includes('service_schedules')) {
        return Promise.resolve([[{ id: 's1', scheduledDate: '2026-08-04', status: 'pending' }]]);
      }
      return Promise.resolve([[]]);
    });

    const alerts = await getAlerts();
    expect(alerts.upcomingSchedules[0].overdue).toBe(true);
  });

  it('resolves customerName/companyName for a customer-scoped schedule (no linked equipment)', async () => {
    topQuery.mockImplementation((sql: string) => {
      if (String(sql).includes('FROM service_schedules')) {
        return Promise.resolve([[
          { id: 's1', equipmentId: null, customerId: 'cust-1', scheduledDate: '2026-08-01', status: 'pending', customerName: 'สมชาย', companyName: 'ACME' },
        ]]);
      }
      return Promise.resolve([[]]);
    });

    const alerts = await getAlerts();
    expect(alerts.upcomingSchedules[0].customerName).toBe('สมชาย');
    expect(alerts.upcomingSchedules[0].companyName).toBe('ACME');
  });

  it('joins through customerId (not just the equipment path) to resolve customer/company', async () => {
    await getAlerts();
    const scheduleCall = topQuery.mock.calls.find(([sql]) => String(sql).includes('FROM service_schedules'));
    expect(String(scheduleCall![0])).toContain('LEFT JOIN customers c2 ON s.customerId = c2.id');
    expect(String(scheduleCall![0])).toContain('COALESCE(c.name, c2.name)');
  });

  it('reports the true incomplete-equipment total separately from the capped list', async () => {
    topQuery.mockImplementation((sql: string) => {
      if (String(sql).includes('SELECT COUNT(*) AS cnt')) {
        return Promise.resolve([[{ cnt: 137 }]]);
      }
      if (String(sql).includes('customer_equipments e') && String(sql).includes("e.serialNumber = ''")) {
        return Promise.resolve([Array.from({ length: 100 }, (_, i) => ({ id: `eq-${i}` }))]);
      }
      return Promise.resolve([[]]);
    });

    const alerts = await getAlerts();
    expect(alerts.incompleteEquipments).toHaveLength(100);
    expect(alerts.incompleteEquipmentsTotal).toBe(137);
  });

  it('excludes equipment manually marked Expired from the warranty-expiry alert query', async () => {
    // A warranty ending inside the alert window is normally worth flagging,
    // but an admin can also manually set an equipment's status to "Expired" —
    // that override must suppress the alert even if the date math still says
    // "expiring soon".
    await getAlerts();
    const warrantyCall = topQuery.mock.calls.find(([sql]) => String(sql).includes('warrantyEndDate'));
    expect(String(warrantyCall![0])).toContain("e.status != 'Expired'");
  });

  it('alerts starting 2 months before the 1-year calibration anniversary (i.e. 10 months after calibrationDate), compared against Bangkok "today"', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-04T19:00:00.000Z')); // Bangkok: Aug 5, 02:00

    await getAlerts(30, 7);

    const calibrationCall = topQuery.mock.calls.find(([sql]) => String(sql).includes('calibrationDate'));
    expect(calibrationCall![0]).toContain('DATE_ADD(e.calibrationDate, INTERVAL ? MONTH)');
    // 12 (1-year validity) - 2 (alert lead time) = 10 months; compared against
    // Bangkok "today" with no upper bound (see the next test for why).
    // Params: the exact rule (months, today), then the redundant index-usable
    // bound on the bare column (today, months), then "now" for the snooze.
    expect(calibrationCall![1]).toEqual([
      10,
      '2026-08-05',
      '2026-08-05',
      10,
      '2026-08-04T19:00:00.000Z',
    ]);
  });

  it('pairs the exact calibration rule with an index-usable bound on the bare column', async () => {
    // DATE_ADD() on the column cannot use idx_ce_calibrationDate, so this query
    // used to full-scan customer_equipments on every poll of every admin page.
    // The added predicate is a strict SUPERSET of the exact rule (month
    // arithmetic inverts exactly except where DATE_ADD clamped a day-of-month
    // to a shorter month, which can only pull the inverse earlier, by at most
    // 3 days) — so it can only ever help the optimiser, never hide a row.
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-04T19:00:00.000Z'));

    await getAlerts();

    const calibrationCall = topQuery.mock.calls.find(([sql]) =>
      String(sql).includes('calibrationDate')
    );
    const sql = String(calibrationCall![0]);
    // The exact rule is still there — the bound REPLACING it would move the
    // alert by a day at month-end boundaries.
    expect(sql).toContain('DATE_ADD(e.calibrationDate, INTERVAL ? MONTH) <= ?');
    expect(sql).toContain(
      "e.calibrationDate <= DATE_FORMAT(DATE_SUB(?, INTERVAL ? MONTH) + INTERVAL 3 DAY, '%Y-%m-%d')"
    );
  });

  it('caps nearingCalibration at the display limit and reports the true total', async () => {
    // Nothing closes this category but a NEW calibrationDate, so the backlog
    // only grows. Uncapped, an admin with a few thousand machines carrying a
    // stale calibration date got every one of them, fully joined, in EVERY
    // /api/admin/alerts response — on page load and every 5 minutes after.
    topQuery.mockImplementation((sql: string) => {
      const text = String(sql);
      if (text.includes('SELECT COUNT(*) AS cnt') && text.includes('calibrationDate')) {
        return Promise.resolve([[{ cnt: 3000 }]]);
      }
      if (text.includes('customer_equipments e') && text.includes('DATE_ADD(e.calibrationDate')) {
        return Promise.resolve([
          Array.from({ length: ALERT_LIST_DISPLAY_LIMIT }, (_, i) => ({ id: `eq-${i}` })),
        ]);
      }
      return Promise.resolve([[]]);
    });

    const alerts = await getAlerts();

    expect(alerts.nearingCalibration).toHaveLength(ALERT_LIST_DISPLAY_LIMIT);
    // The bell counts THIS, not the truncated array — 3000 machines must not
    // show up as "100 due for calibration".
    expect(alerts.nearingCalibrationTotal).toBe(3000);

    const listCall = topQuery.mock.calls.find(
      ([sqlText]) =>
        String(sqlText).includes('DATE_ADD(e.calibrationDate') &&
        !String(sqlText).includes('SELECT COUNT(*)')
    );
    expect(String(listCall![0])).toContain(`LIMIT ${ALERT_LIST_DISPLAY_LIMIT}`);

    // The counting twin must NOT carry the cap, or it would report 100 too.
    const countCall = topQuery.mock.calls.find(
      ([sqlText]) =>
        String(sqlText).includes('DATE_ADD(e.calibrationDate') &&
        String(sqlText).includes('SELECT COUNT(*)')
    );
    expect(String(countCall![0])).not.toContain('LIMIT');
    // Same filter on both sides, or the total describes a different question.
    expect(countCall![1]).toEqual(listCall![1]);
  });

  it('reports a calibration total of 0 rather than NaN when the count comes back empty', async () => {
    topQuery.mockResolvedValue([[]]);
    expect((await getAlerts()).nearingCalibrationTotal).toBe(0);
  });

  // ── ลูกหนี้ค้างชำระ — gone with the old /billing ──────────────────────────
  // The old billing module (billing_documents) is removed, and with it the
  // alert for its unpaid invoices. The feed must not ask for that table at all.
  it('no longer reads the old billing documents, and has no receivable keys', async () => {
    topQuery.mockResolvedValue([[]]);
    const alerts = await getAlerts();
    for (const [sql] of topQuery.mock.calls) expect(String(sql)).not.toContain('billing_documents');
    expect(alerts).not.toHaveProperty('overdueReceivables');
    expect(alerts).not.toHaveProperty('overdueReceivablesTotal');
  });

  it('still surfaces a calibration that is already overdue, not just ones approaching', async () => {
    // Unlike warranty (silenced by status='Expired'), nothing marks a
    // calibration as "done" except recording a NEW calibrationDate — so an
    // overdue one must keep alerting indefinitely, not just while it's still
    // within the upcoming window.
    await getAlerts();
    const calibrationCall = topQuery.mock.calls.find(([sql]) => String(sql).includes('calibrationDate'));
    expect(String(calibrationCall![0])).not.toMatch(/DATE_ADD\(e\.calibrationDate, INTERVAL \? MONTH\)\s*>=/);
  });

  it('returns nearingCalibration rows separately from expiringWarranties', async () => {
    topQuery.mockImplementation((sql: string) => {
      if (String(sql).includes('calibrationDate')) {
        return Promise.resolve([[{ id: 'eq-1', calibrationDate: '2025-11-05' }]]);
      }
      return Promise.resolve([[]]);
    });

    const alerts = await getAlerts();
    expect(alerts.nearingCalibration).toEqual([{ id: 'eq-1', calibrationDate: '2025-11-05' }]);
  });

  it('excludes an alert whose snoozeUntil filter would match in the real query (SQL shape regression guard)', async () => {
    // We can't exercise MySQL's actual filtering through a mocked query(), so
    // this asserts the query TEXT joins alert_snoozes and compares against
    // "now" for every alert type — the thing a future refactor could
    // accidentally drop and still pass every other getAlerts test here.
    await getAlerts();
    const queries = topQuery.mock.calls.map(([sql]) => String(sql));
    for (const sql of queries) {
      expect(sql).toContain('LEFT JOIN alert_snoozes');
      expect(sql).toContain('sno.snoozeUntil IS NULL OR sno.snoozeUntil <=');
    }
  });
});

describe('snoozeAlert', () => {
  it('upserts a snooze row keyed on (alertType, referenceId)', async () => {
    topQuery.mockResolvedValue([{ affectedRows: 1 }]);
    await snoozeAlert('schedule', 's1', '2026-08-07T23:00:00.000Z');

    expect(topQuery).toHaveBeenCalledTimes(1);
    const [sql, params] = topQuery.mock.calls[0];
    expect(sql).toContain('INSERT INTO alert_snoozes');
    expect(sql).toContain('ON DUPLICATE KEY UPDATE');
    expect(params[0]).toBe('schedule');
    expect(params[1]).toBe('s1');
    expect(params[2]).toBe('2026-08-07T23:00:00.000Z');
    // The UPDATE branch's snoozeUntil must match the INSERT branch's, so a
    // re-snooze of the same alert actually moves the date instead of no-op'ing.
    expect(params[4]).toBe('2026-08-07T23:00:00.000Z');
  });

  it('works for every alert type the UI can snooze', async () => {
    topQuery.mockResolvedValue([{ affectedRows: 1 }]);
    for (const type of ['warranty', 'incomplete', 'schedule', 'missing_doc']) {
      await snoozeAlert(type, 'ref-1', '2026-08-07T23:00:00.000Z');
      const [, params] = topQuery.mock.calls.at(-1)!;
      expect(params[0]).toBe(type);
    }
  });
});

// ── The dead rows nobody cleared ─────────────────────────────────────────────
//
// An `alert_snoozes` row whose `snoozeUntil` has passed is data nothing reads:
// every alert query in crmStore already ignores it, and re-snoozing the same
// alert UPDATEs the row rather than adding one. Nothing had ever deleted them.
describe('purgeExpiredAlertSnoozes', () => {
  it('deletes only rows whose snooze is already spent, and reports how many', async () => {
    topQuery.mockResolvedValue([{ affectedRows: 4 }]);
    const deleted = await purgeExpiredAlertSnoozes('2026-09-07');

    expect(deleted).toBe(4);
    expect(topQuery).toHaveBeenCalledTimes(1);
    const [sql, params] = topQuery.mock.calls[0];
    expect(String(sql).replace(/\s+/g, ' ')).toBe(
      'DELETE FROM alert_snoozes WHERE snoozeUntil < ?'
    );
    expect(params).toEqual(['2026-09-07']);
  });

  it("uses `<`, not `<=`, so a snooze the alert queries still honour survives", async () => {
    // The alert queries treat a snooze as spent at `snoozeUntil <= today`,
    // comparing a full ISO timestamp against a bare Bangkok date as TEXT — so
    // "2026-09-07T05:00:00.000Z" is NOT <= "2026-09-07" (the longer string
    // sorts after) and that snooze is still suppressing its alert all day.
    // `<` deletes a strict subset of what the alert queries already ignore;
    // `<=` would purge a live snooze and the alert would reappear a day early.
    topQuery.mockResolvedValue([{ affectedRows: 0 }]);
    await purgeExpiredAlertSnoozes('2026-09-07');
    const sql = String(topQuery.mock.calls[0][0]);
    expect(sql).toContain('snoozeUntil < ?');
    expect(sql).not.toContain('snoozeUntil <= ?');

    // Concretely, over the rows the cron would meet on 2026-09-07:
    const today = '2026-09-07';
    const expired = (u: string) => u < today;
    expect(expired('2026-09-06T23:00:00.000Z')).toBe(true);  // yesterday — spent
    expect(expired('2026-09-07T05:00:00.000Z')).toBe(false); // today — still live
    expect(expired('2026-12-01T00:00:00.000Z')).toBe(false); // future — untouched
  });

  it('defaults to today in Bangkok when no date is passed', async () => {
    topQuery.mockResolvedValue([{ affectedRows: 0 }]);
    await purgeExpiredAlertSnoozes();
    expect(topQuery.mock.calls[0][1][0]).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('reports 0 rather than throwing when the driver returns no affectedRows', async () => {
    topQuery.mockResolvedValue([{}]);
    expect(await purgeExpiredAlertSnoozes('2026-09-07')).toBe(0);
  });

  it('touches ONLY alert_snoozes — never service history or the docNo ledger', async () => {
    topQuery.mockResolvedValue([{ affectedRows: 1 }]);
    await purgeExpiredAlertSnoozes('2026-09-07');
    const sql = String(topQuery.mock.calls[0][0]);
    // service_logs is a record that a technician actually visited a customer;
    // used_docnos is kept forever for conversion-rate analytics.
    expect(sql).not.toMatch(/service_logs|used_docnos/);
  });
});

// ── The alert-feed split (add-crm-task-board, phase 1) ────────────────────────
//
// getAlerts() used to answer "which schedules are due?" with ONE query on a
// `scheduledDate <= today + scheduleDays` window. That window is right for a
// service visit booked against a machine and wrong for a follow-up CALL booked
// from the customer page: booking one six months out looked like it did nothing
// at all until the day came within the window. The categories are now split by
// SCOPE — equipment-scoped stays exactly as it was, customer-scoped drops the
// date window entirely.
//
// There is no database here, so the three schedule queries and the three
// equipment queries are executed against tiny in-memory tables by predicates
// DERIVED FROM THE STATEMENT ITSELF (does it bound the date? which snooze
// alertType does it join? does it test warrantyAlertEnabled?). A query that
// quietly loses its window, its snooze join or its scope filter therefore
// produces visibly wrong rows here instead of passing.

type FakeSchedule = {
  id: string;
  equipmentId: string | null;
  customerId: string | null;
  scheduleType?: string;
  scheduledDate: string;
  status: string;
  customerName?: string;
};
type FakeSnooze = { alertType: string; referenceId: string; snoozeUntil: string };
type FakeEquipment = {
  id: string;
  warrantyEndDate?: string | null;
  warrantyStartDate?: string | null;
  serialNumber?: string | null;
  status?: string;
  calibrationDate?: string | null;
  /** Left undefined for a row written before the column existed — the real
   * SELECT COALESCEs those to 1. */
  warrantyAlertEnabled?: number;
  ownershipSource?: string;
};
type AlertWorld = {
  schedules?: FakeSchedule[];
  snoozes?: FakeSnooze[];
  equipments?: FakeEquipment[];
};

/** MySQL DATE_ADD(date, INTERVAL n MONTH) for the YYYY-MM-DD strings used here. */
function addMonths(date: string, months: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const total = y * 12 + (m - 1) + months;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function snoozeHides(sql: string, params: unknown[], id: string, snoozes: FakeSnooze[]): boolean {
  if (!/sno\.snoozeUntil IS NULL OR sno\.snoozeUntil <= \?/.test(sql)) return false;
  const alertType = /sno\.alertType = '(\w+)'/.exec(sql)?.[1] ?? '';
  const nowIso = String(params[params.length - 1]);
  const snooze = snoozes.find((s) => s.alertType === alertType && s.referenceId === id);
  return !!snooze && snooze.snoozeUntil > nowIso;
}

function scheduleMatches(
  sql: string,
  params: unknown[],
  s: FakeSchedule,
  snoozes: FakeSnooze[]
): boolean {
  if (snoozeHides(sql, params, s.id, snoozes)) return false;
  if (/s\.equipmentId IS NOT NULL/.test(sql) && !s.equipmentId) return false;
  if (/s\.equipmentId IS NULL/.test(sql) && s.equipmentId) return false;
  if (/s\.customerId IS NOT NULL/.test(sql) && !s.customerId) return false;
  if (/s\.status = 'pending'/.test(sql) && s.status !== 'pending') return false;
  // The whole point of the split: only ONE of the two queries may carry this.
  if (/s\.scheduledDate <= \?/.test(sql) && !(s.scheduledDate <= String(params[0]))) return false;
  return true;
}

function equipmentMatches(
  sql: string,
  params: unknown[],
  e: FakeEquipment,
  snoozes: FakeSnooze[]
): boolean {
  if (snoozeHides(sql, params, e.id, snoozes)) return false;
  // Only the query that actually spells out the switch may be silenced by it.
  if (/e\.warrantyAlertEnabled = 1/.test(sql) && (e.warrantyAlertEnabled ?? 1) !== 1) return false;

  if (/e\.warrantyEndDate IS NOT NULL/.test(sql)) {
    const [today, cutoff] = params as string[];
    if (!e.warrantyEndDate) return false;
    if (!(e.warrantyEndDate >= today && e.warrantyEndDate <= cutoff)) return false;
    if (/e\.status != 'Expired'/.test(sql) && e.status === 'Expired') return false;
    return true;
  }
  if (/DATE_ADD\(e\.calibrationDate/.test(sql)) {
    if (!e.calibrationDate) return false;
    return addMonths(e.calibrationDate, Number(params[0])) <= String(params[1]);
  }
  if (/e\.serialNumber = ''/.test(sql)) {
    // A date nobody expects: the customer's own machine with the alert off.
    const noDateExpected =
      /e\.ownershipSource, 'sold_by_us'\) = 'customer_owned' AND COALESCE\(e\.warrantyAlertEnabled, 1\) = 0/.test(sql) &&
      e.ownershipSource === 'customer_owned' &&
      e.warrantyAlertEnabled === 0;
    return !e.serialNumber || (!e.warrantyStartDate && !noDateExpected);
  }
  return false;
}

function mockAlertWorld(world: AlertWorld): void {
  const schedules = world.schedules ?? [];
  const snoozes = world.snoozes ?? [];
  const equipments = world.equipments ?? [];

  topQuery.mockImplementation((sql: string, params: unknown[] = []) => {
    const isCount = /SELECT COUNT\(\*\) AS cnt/.test(sql);
    const limit = Number(/LIMIT (\d+)/.exec(sql)?.[1] ?? Infinity);

    // The customer-call count: one statement, shown and snoozed split by SUM.
    if (/AS snoozed/.test(sql)) {
      const [nowIso] = params as string[];
      const pending = schedules.filter((s) => scheduleMatches(sql, params, s, []));
      const snoozed = pending.filter((s) =>
        snoozes.some((z) => z.alertType === 'schedule' && z.referenceId === s.id && z.snoozeUntil > nowIso)
      ).length;
      // MySQL: SUM over no rows is NULL.
      return Promise.resolve([
        [pending.length ? { cnt: String(pending.length - snoozed), snoozed: String(snoozed) } : { cnt: null, snoozed: null }],
      ]);
    }

    let rows: unknown[] | null = null;
    if (/FROM service_schedules/.test(sql)) {
      rows = schedules
        .filter((s) => scheduleMatches(sql, params, s, snoozes))
        .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate));
    } else if (/FROM customer_equipments e/.test(sql)) {
      rows = equipments.filter((e) => equipmentMatches(sql, params, e, snoozes));
    }
    if (rows === null) return Promise.resolve([[]]);
    // COUNT(*) has no LIMIT of its own — that is exactly why it exists.
    if (isCount) return Promise.resolve([[{ cnt: rows.length }]]);
    return Promise.resolve([rows.slice(0, limit)]);
  });
}

/** Fixed "now": UTC 2026-09-05T03:00Z = Bangkok 2026-09-05 10:00 → today = 2026-09-05. */
const NOW = '2026-09-05T03:00:00.000Z';
const TODAY = '2026-09-05';

describe('getAlerts — equipment-scoped upcomingSchedules (regression: the window must NOT change)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(NOW));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('still hides an equipment-scoped visit booked 30 days out, and still shows one inside the 7-day window', async () => {
    mockAlertWorld({
      schedules: [
        { id: 'far', equipmentId: 'eq-1', customerId: null, scheduledDate: '2026-10-05', status: 'pending' },
        { id: 'near', equipmentId: 'eq-1', customerId: null, scheduledDate: '2026-09-08', status: 'pending' },
        { id: 'late', equipmentId: 'eq-2', customerId: null, scheduledDate: '2026-08-30', status: 'pending' },
      ],
    });

    const alerts = await getAlerts();

    expect(alerts.upcomingSchedules.map((s) => s.id)).toEqual(['late', 'near']);
    expect(alerts.upcomingSchedules.find((s) => s.id === 'late')!.overdue).toBe(true);
    expect(alerts.upcomingSchedules.find((s) => s.id === 'near')!.overdue).toBe(false);
  });

  it('still bounds the equipment-scoped query on exactly today + scheduleDays', async () => {
    mockAlertWorld({});
    await getAlerts(30, 7);

    const call = topQuery.mock.calls.find(
      ([sql]) => /FROM service_schedules/.test(String(sql)) && /s\.equipmentId IS NOT NULL/.test(String(sql))
    )!;
    expect(String(call[0])).toContain('s.scheduledDate <= ?');
    expect(call[1][0]).toBe('2026-09-12'); // TODAY + 7
  });

  it('still widens with a custom scheduleDays, exactly as before the split', async () => {
    mockAlertWorld({
      schedules: [
        { id: 'far', equipmentId: 'eq-1', customerId: null, scheduledDate: '2026-10-05', status: 'pending' },
      ],
    });

    expect((await getAlerts(30, 7)).upcomingSchedules).toHaveLength(0);
    expect((await getAlerts(30, 60)).upcomingSchedules.map((s) => s.id)).toEqual(['far']);
  });

  it('still excludes a non-pending equipment-scoped schedule', async () => {
    mockAlertWorld({
      schedules: [
        { id: 'done', equipmentId: 'eq-1', customerId: null, scheduledDate: '2026-09-06', status: 'completed' },
        { id: 'gone', equipmentId: 'eq-1', customerId: null, scheduledDate: '2026-09-06', status: 'cancelled' },
      ],
    });

    expect((await getAlerts()).upcomingSchedules).toEqual([]);
  });

  it('keeps a phone_call booked AGAINST A MACHINE in the equipment category, on the same window', async () => {
    // The split is by SCOPE, not by scheduleType.
    mockAlertWorld({
      schedules: [
        { id: 'call-eq', equipmentId: 'eq-1', customerId: null, scheduleType: 'phone_call', scheduledDate: '2026-09-07', status: 'pending' },
      ],
    });

    const alerts = await getAlerts();
    expect(alerts.upcomingSchedules.map((s) => s.id)).toEqual(['call-eq']);
    expect(alerts.customerCallFollowUps).toEqual([]);
  });
});

describe('getAlerts — customerCallFollowUps (customer-scoped, deliberately unbounded)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(NOW));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const inAYear: FakeSchedule = {
    id: 'call-1',
    equipmentId: null,
    customerId: 'cust-1',
    scheduleType: 'phone_call',
    scheduledDate: '2027-09-05',
    status: 'pending',
  };

  it('shows a call booked a YEAR out immediately, and does not call it overdue', async () => {
    mockAlertWorld({ schedules: [inAYear] });

    const alerts = await getAlerts();

    expect(alerts.customerCallFollowUps.map((s) => s.id)).toEqual(['call-1']);
    expect(alerts.customerCallFollowUps[0].overdue).toBe(false);
    expect(alerts.customerCallFollowUpsTotal).toBe(1);
    // The old single-query behaviour would have hidden it for 358 days.
    expect(alerts.upcomingSchedules).toEqual([]);
  });

  it('disappears the moment the call is completed (and when cancelled)', async () => {
    mockAlertWorld({ schedules: [{ ...inAYear, status: 'completed' }] });
    expect((await getAlerts()).customerCallFollowUps).toEqual([]);
    expect((await getAlerts()).customerCallFollowUpsTotal).toBe(0);

    mockAlertWorld({ schedules: [{ ...inAYear, status: 'cancelled' }] });
    expect((await getAlerts()).customerCallFollowUps).toEqual([]);
  });

  it('flags a customer-scoped call whose date has passed as overdue', async () => {
    mockAlertWorld({
      schedules: [{ ...inAYear, id: 'call-old', scheduledDate: '2026-08-01' }],
    });

    const alerts = await getAlerts();
    expect(alerts.customerCallFollowUps[0].overdue).toBe(true);
  });

  it('ignores scheduleDays entirely — 1 day or 365, the same calls come back', async () => {
    mockAlertWorld({ schedules: [inAYear] });

    const narrow = await getAlerts(30, 1);
    const wide = await getAlerts(30, 365);

    expect(narrow.customerCallFollowUps.map((s) => s.id)).toEqual(['call-1']);
    expect(wide.customerCallFollowUps.map((s) => s.id)).toEqual(['call-1']);
    expect(narrow.customerCallFollowUpsTotal).toBe(1);

    const customerCall = topQuery.mock.calls.find(
      ([sql]) =>
        /FROM service_schedules/.test(String(sql)) &&
        /s\.equipmentId IS NULL/.test(String(sql)) &&
        !/SELECT COUNT/.test(String(sql))
    )!;
    expect(String(customerCall[0])).not.toContain('s.scheduledDate <=');
  });

  it('files every pending schedule in EXACTLY ONE category — nothing is counted twice', async () => {
    mockAlertWorld({
      schedules: [
        { id: 'eq-soon', equipmentId: 'eq-1', customerId: null, scheduledDate: '2026-09-06', status: 'pending' },
        { id: 'eq-far', equipmentId: 'eq-1', customerId: null, scheduledDate: '2026-12-01', status: 'pending' },
        { id: 'cust-soon', equipmentId: null, customerId: 'cust-1', scheduledDate: '2026-09-06', status: 'pending' },
        { id: 'cust-far', equipmentId: null, customerId: 'cust-2', scheduledDate: '2027-06-01', status: 'pending' },
      ],
    });

    const alerts = await getAlerts();
    const equipmentIds = alerts.upcomingSchedules.map((s) => s.id);
    const callIds = alerts.customerCallFollowUps.map((s) => s.id);

    expect(equipmentIds).toEqual(['eq-soon']);
    expect(callIds).toEqual(['cust-soon', 'cust-far']);
    expect(equipmentIds.filter((id) => callIds.includes(id))).toEqual([]);
  });

  it('caps the list at 100 rows but reports the true total (130)', async () => {
    mockAlertWorld({
      schedules: Array.from({ length: 130 }, (_, i) => ({
        id: `call-${String(i).padStart(3, '0')}`,
        equipmentId: null,
        customerId: 'cust-1',
        scheduledDate: '2026-09-06',
        status: 'pending',
      })),
    });

    const alerts = await getAlerts();

    expect(alerts.customerCallFollowUps).toHaveLength(100);
    expect(alerts.customerCallFollowUpsTotal).toBe(130);
  });

  it('reports 0 rather than NaN when the count query comes back empty', async () => {
    topQuery.mockResolvedValue([[]]);
    expect((await getAlerts()).customerCallFollowUpsTotal).toBe(0);
  });
});

describe('getAlerts — an existing schedule snooze still applies after the split', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(NOW));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('BOTH schedule queries (and the count) still join alert_snoozes on alertType = \'schedule\'', async () => {
    mockAlertWorld({});
    await getAlerts();

    const scheduleQueries = topQuery.mock.calls
      .map(([sql]) => String(sql))
      .filter((sql) => /FROM service_schedules/.test(sql));
    expect(scheduleQueries).toHaveLength(3); // equipment list, call list, call count
    for (const sql of scheduleQueries) {
      expect(sql).toContain("LEFT JOIN alert_snoozes sno ON sno.alertType = 'schedule'");
      expect(sql).toContain('sno.referenceId = s.id');
      expect(sql).toContain('sno.snoozeUntil IS NULL OR sno.snoozeUntil <= ?');
    }
  });

  it('a snooze taken under the OLD single-query feed still hides the call — and its count', async () => {
    mockAlertWorld({
      schedules: [
        { id: 'call-1', equipmentId: null, customerId: 'cust-1', scheduledDate: '2026-09-06', status: 'pending' },
        { id: 'call-2', equipmentId: null, customerId: 'cust-2', scheduledDate: '2026-09-07', status: 'pending' },
      ],
      snoozes: [{ alertType: 'schedule', referenceId: 'call-1', snoozeUntil: '2026-09-20T00:00:00.000Z' }],
    });

    const alerts = await getAlerts();

    expect(alerts.customerCallFollowUps.map((s) => s.id)).toEqual(['call-2']);
    expect(alerts.customerCallFollowUpsTotal).toBe(1);
  });

  it('counts the customer calls whose snooze is still running, apart from the total', async () => {
    const call = (id: string, over: Partial<FakeSchedule> = {}): FakeSchedule => ({
      id, equipmentId: null, customerId: 'cust-1', scheduledDate: '2026-09-06', status: 'pending', ...over,
    });
    mockAlertWorld({
      schedules: [
        call('snoozed-1'),
        call('snoozed-2'),
        call('woke'),
        call('plain'),
        call('done', { status: 'completed' }),
        call('machine', { equipmentId: 'eq-1' }),
        call('nobody', { customerId: null }),
      ],
      snoozes: ['snoozed-1', 'snoozed-2', 'done', 'machine', 'nobody']
        .map((referenceId) => ({ alertType: 'schedule', referenceId, snoozeUntil: '2026-09-20T00:00:00.000Z' }))
        .concat({ alertType: 'schedule', referenceId: 'woke', snoozeUntil: NOW }),
    });

    const alerts = await getAlerts();

    expect(alerts.customerCallSnoozedTotal).toBe(2);
    expect(alerts.customerCallFollowUpsTotal).toBe(2);
    expect(alerts.customerCallFollowUps.map((s) => s.id).sort()).toEqual(['plain', 'woke']);
  });

  it('reads the SUM of no rows (NULL) as 0, from the same one count query', async () => {
    mockAlertWorld({});

    const alerts = await getAlerts();

    expect(alerts.customerCallSnoozedTotal).toBe(0);
    expect(alerts.customerCallFollowUpsTotal).toBe(0);
    const counts = topQuery.mock.calls.filter(
      ([sql]) => /FROM service_schedules/.test(String(sql)) && /SUM\(/.test(String(sql))
    );
    expect(counts).toHaveLength(1);
    expect(counts[0][1]).toEqual([NOW, NOW]);
  });

  it('still hides a snoozed equipment-scoped schedule', async () => {
    mockAlertWorld({
      schedules: [
        { id: 'eq-1s', equipmentId: 'eq-1', customerId: null, scheduledDate: '2026-09-06', status: 'pending' },
      ],
      snoozes: [{ alertType: 'schedule', referenceId: 'eq-1s', snoozeUntil: '2026-09-20T00:00:00.000Z' }],
    });

    expect((await getAlerts()).upcomingSchedules).toEqual([]);
  });

  it('lets an EXPIRED snooze through again in both categories', async () => {
    mockAlertWorld({
      schedules: [
        { id: 'call-1', equipmentId: null, customerId: 'cust-1', scheduledDate: '2026-09-06', status: 'pending' },
        { id: 'eq-1s', equipmentId: 'eq-1', customerId: null, scheduledDate: '2026-09-06', status: 'pending' },
      ],
      snoozes: [
        { alertType: 'schedule', referenceId: 'call-1', snoozeUntil: '2026-09-01T00:00:00.000Z' },
        { alertType: 'schedule', referenceId: 'eq-1s', snoozeUntil: '2026-09-01T00:00:00.000Z' },
      ],
    });

    const alerts = await getAlerts();
    expect(alerts.customerCallFollowUps.map((s) => s.id)).toEqual(['call-1']);
    expect(alerts.upcomingSchedules.map((s) => s.id)).toEqual(['eq-1s']);
  });

  it('does not let a snooze of ANOTHER alert type hide a call', async () => {
    mockAlertWorld({
      schedules: [
        { id: 'call-1', equipmentId: null, customerId: 'cust-1', scheduledDate: '2026-09-06', status: 'pending' },
      ],
      snoozes: [{ alertType: 'warranty', referenceId: 'call-1', snoozeUntil: '2026-09-20T00:00:00.000Z' }],
    });

    expect((await getAlerts()).customerCallFollowUps.map((s) => s.id)).toEqual(['call-1']);
  });
});

describe('getAlerts — warrantyAlertEnabled silences the warranty alert ONLY', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(NOW));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  // One machine that would otherwise trip all three equipment alerts: warranty
  // ending inside the 30-day window, a calibration older than 10 months, and no
  // serial number recorded.
  const noisyUnit: FakeEquipment = {
    id: 'eq-1',
    warrantyEndDate: '2026-09-20',
    warrantyStartDate: null,
    serialNumber: '',
    status: 'Active',
    calibrationDate: '2025-06-01',
  };

  it('warrantyAlertEnabled = 0 drops it from expiringWarranties but NOT from nearingCalibration or incompleteEquipments', async () => {
    mockAlertWorld({ equipments: [{ ...noisyUnit, warrantyAlertEnabled: 0 }] });

    const alerts = await getAlerts();

    expect(alerts.expiringWarranties).toEqual([]);
    expect(alerts.nearingCalibration.map((e) => e.id)).toEqual(['eq-1']);
    expect(alerts.incompleteEquipments.map((e) => e.id)).toEqual(['eq-1']);
    expect(alerts.incompleteEquipmentsTotal).toBe(1);
  });

  it('warrantyAlertEnabled = 1 alerts on all three, as always', async () => {
    mockAlertWorld({ equipments: [{ ...noisyUnit, warrantyAlertEnabled: 1 }] });

    const alerts = await getAlerts();

    expect(alerts.expiringWarranties.map((e) => e.id)).toEqual(['eq-1']);
    expect(alerts.nearingCalibration.map((e) => e.id)).toEqual(['eq-1']);
    expect(alerts.incompleteEquipments.map((e) => e.id)).toEqual(['eq-1']);
  });

  it("the customer's own machine with the alert off is not incomplete for a missing warranty date only", async () => {
    const own = { warrantyStartDate: null, ownershipSource: 'customer_owned', warrantyAlertEnabled: 0 };
    mockAlertWorld({
      equipments: [
        { id: 'own-complete', serialNumber: 'SN-1', ...own },
        { id: 'own-no-serial', serialNumber: '', ...own },
        { id: 'own-alert-on', serialNumber: 'SN-2', ...own, warrantyAlertEnabled: 1 },
        { id: 'ours-alert-off', serialNumber: 'SN-3', ...own, ownershipSource: 'sold_by_us' },
      ],
    });

    const alerts = await getAlerts();

    expect(alerts.incompleteEquipments.map((e) => e.id)).toEqual(['own-no-serial', 'own-alert-on', 'ours-alert-off']);
    expect(alerts.incompleteEquipmentsTotal).toBe(3);
  });

  it('the incomplete list and its count ask with the very same WHERE', async () => {
    mockAlertWorld({});

    await getAlerts();

    const wheres = topQuery.mock.calls
      .map(([sql]) => String(sql))
      .filter((sql) => sql.includes("sno.alertType = 'incomplete'"))
      .map((sql) => sql.slice(sql.indexOf('WHERE')).split('ORDER BY')[0].trim());
    expect(wheres).toHaveLength(2);
    expect(wheres[0]).toBe(wheres[1]);
    expect(wheres[0]).toContain("= 'customer_owned'");
  });

  it('a pre-existing unit that never set the column still alerts exactly as it did before v35', async () => {
    // The column defaults to 1 and the SELECT COALESCEs a NULL to 1, so the
    // migration cannot silently mute anybody's warranty reminders.
    mockAlertWorld({ equipments: [noisyUnit] });

    expect((await getAlerts()).expiringWarranties.map((e) => e.id)).toEqual(['eq-1']);
  });

  it('only the warranty query FILTERS on warrantyAlertEnabled (the others merely select it)', async () => {
    mockAlertWorld({});
    await getAlerts();

    const sqlFor = (needle: RegExp) =>
      String(topQuery.mock.calls.find(([sql]) => needle.test(String(sql)))![0]);

    expect(sqlFor(/e\.warrantyEndDate IS NOT NULL/)).toContain('e.warrantyAlertEnabled = 1');
    expect(sqlFor(/DATE_ADD\(e\.calibrationDate/)).not.toContain('e.warrantyAlertEnabled = 1');
    expect(sqlFor(/e\.serialNumber = ''/)).not.toContain('e.warrantyAlertEnabled = 1');
  });

  it('exposes ownershipSource/warrantyAlertEnabled with safe defaults on every equipment read', async () => {
    mockAlertWorld({});
    await getAlerts();

    const warrantySql = String(
      topQuery.mock.calls.find(([sql]) => /e\.warrantyEndDate IS NOT NULL/.test(String(sql)))![0]
    );
    expect(warrantySql).toContain("COALESCE(e.ownershipSource, 'sold_by_us') AS ownershipSource");
    expect(warrantySql).toContain('COALESCE(e.warrantyAlertEnabled, 1) AS warrantyAlertEnabled');
  });
});

describe('getAlerts — every pre-existing key survives the split', () => {
  it('returns all six original keys, the three customer-call keys and the two billing-date keys', async () => {
    topQuery.mockResolvedValue([[]]);

    const alerts = await getAlerts();

    expect(Object.keys(alerts).sort()).toEqual(
      [
        'customerCallFollowUps',
        'customerCallFollowUpsTotal',
        'customerCallSnoozedTotal',
        'expiringWarranties',
        'incompleteEquipments',
        'incompleteEquipmentsTotal',
        'missingDocuments',
        'nearingCalibration',
        'nearingCalibrationTotal',
        'upcomingSchedules',
        'billingDue',
        'billingDueTotal',
        // Adding or removing a category must never happen quietly — that is
        // what this exhaustive assertion is for. (The two receivable keys went
        // with the old /billing.)
      ].sort()
    );
  });
});

// ── วางบิล (v56) ─────────────────────────────────────────────────────────────
// An invoice whose วันวางบิล is BILLING_REMINDER_LEAD_DAYS (7) away or past,
// still owed, not yet on an issued billing note, not snoozed (the owner,
// 2026-11-23).
describe('getAlerts — วางบิล', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-23T05:00:00.000Z')); // noon in Bangkok
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });
  const billingCalls = () => topQuery.mock.calls.filter(([s]) => /FROM acc_documents d/.test(String(s)));

  it('opens 7 days before the day and stays while money is owed and no issued billing note carries it', async () => {
    topQuery.mockResolvedValue([[]]);
    await getAlerts();
    const list = billingCalls().find(([s]) => !/COUNT\(\*\)/.test(String(s)))!;
    const sql = String(list[0]).replace(/\s+/g, ' ');
    expect(sql).toContain("d.docType = 'INV' AND d.status = 'issued'");
    expect(sql).toContain('d.billingDate IS NOT NULL AND d.billingDate <= ?');
    expect(sql).toContain(owingSql('d.'));
    expect(sql).toContain(
      "NOT EXISTS (SELECT 1 FROM acc_billing_items bi JOIN acc_documents bn ON bn.id = bi.billingNoteId WHERE bi.invoiceId = d.id AND bn.status = 'issued')"
    );
    expect(sql).toContain("LEFT JOIN alert_snoozes sno ON sno.alertType = 'billing_date' AND sno.referenceId = d.id");
    expect(sql).toContain('ORDER BY d.billingDate ASC');
    expect(sql).toContain(`LIMIT ${ALERT_LIST_DISPLAY_LIMIT}`);
    // Seven days after Bangkok's 23 Nov 2026 — and a snooze until now.
    expect(list[1]).toEqual(['2026-11-30', '2026-11-23T05:00:00.000Z']);
    // The counting twin: the same question, no cap.
    const count = billingCalls().find(([s]) => /COUNT\(\*\)/.test(String(s)))!;
    expect(String(count[0])).not.toContain('LIMIT');
    expect(count[1]).toEqual(list[1]);
  });

  it('answers each card with what is still owed, as a number, and the true total apart from the capped list', async () => {
    topQuery.mockImplementation((sql: string) => {
      const text = String(sql);
      if (/FROM acc_documents d/.test(text) && /COUNT\(\*\)/.test(text)) return Promise.resolve([[{ cnt: '143' }]]);
      if (/FROM acc_documents d/.test(text)) {
        return Promise.resolve([[{ id: 'd3', docNo: 'INV2026110033', buyerName: 'บริษัท เอ จำกัด', companyId: 'co1', billingDate: '2026-11-25', owed: '2033000' }]]);
      }
      return Promise.resolve([[]]);
    });
    const alerts = await getAlerts();
    expect(alerts.billingDue).toEqual([
      { id: 'd3', docNo: 'INV2026110033', buyerName: 'บริษัท เอ จำกัด', companyId: 'co1', billingDate: '2026-11-25', owedSatang: 2033000 },
    ]);
    expect(alerts.billingDueTotal).toBe(143);
  });

  // v64 (the owner, 2026-12-11): a debit note is ADDED to the original invoice, as a credit note is taken off it.
  it('works out what is owed by the ONE net form — credit notes off, debit notes on: an invoice paid in full but for an unpaid debit note still asks for วางบิล, owing the debit note', async () => {
    topQuery.mockResolvedValue([[]]);
    await getAlerts();
    const list = billingCalls().find(([s]) => !/COUNT\(\*\)/.test(String(s)))!;
    const sql = String(list[0]).replace(/\s+/g, ' ');
    // The filter and the figure both come from netTotal.ts — no hand-written "total less credit".
    expect(sql).toContain(owingSql('d.'));
    expect(sql).toContain(`${netTotalSql('d.')} - d.paidSatang`);
    expect(sql).not.toContain('d.paidSatang + d.creditedSatang');
    expect(sql).not.toContain('d.totalSatang - d.creditedSatang - d.paidSatang');
    // The counting twin shares the same rule, so the total and the list never disagree.
    const count = billingCalls().find(([s]) => /COUNT\(\*\)/.test(String(s)))!;
    expect(String(count[0]).replace(/\s+/g, ' ')).toContain(owingSql('d.'));
  });

  it('asks nothing of the accounting tables while the module is switched off', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('NEXT_PUBLIC_ACCOUNTING_ENABLED', '');
    topQuery.mockResolvedValue([[]]);
    const alerts = await getAlerts();
    expect(billingCalls()).toHaveLength(0);
    expect(alerts.billingDue).toEqual([]);
    expect(alerts.billingDueTotal).toBe(0);
  });
});
