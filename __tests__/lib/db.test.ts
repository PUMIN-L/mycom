// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// db.ts talks to a real MySQL pool (mysql2/promise) and hashes the seed admin
// password with bcryptjs. Both are mocked here so we can exercise the retry
// wrapper, the lazy bootstrap and the connectivity probe without a database.
//
// db.ts caches the pool + init promise on globalThis, so each scenario re-imports
// the module through `freshImport()` (which resets the module registry AND wipes
// the cached globals) to get an un-initialised copy.
const { mockConnection, mockPool, createPoolMock, bcryptHash } = vi.hoisted(() => {
  const mockConnection = {
    query: vi.fn(),
    beginTransaction: vi.fn(),
    commit: vi.fn(),
    rollback: vi.fn(),
    release: vi.fn(),
  };
  const mockPool = {
    query: vi.fn(),
    getConnection: vi.fn(),
    end: vi.fn(),
  };
  return {
    mockConnection,
    mockPool,
    createPoolMock: vi.fn(() => mockPool),
    bcryptHash: vi.fn(async () => 'hashed-pw'),
  };
});

vi.mock('mysql2/promise', () => ({ default: { createPool: createPoolMock } }));
vi.mock('bcryptjs', () => ({ default: { hash: bcryptHash } }));

// Required DB_* env vars (the real createPool reads them; the mock ignores them,
// but set them so nothing along the way sees `undefined`).
process.env.DB_HOST = 'localhost';
process.env.DB_PORT = '4000';
process.env.DB_USER = 'tester';
process.env.DB_PASSWORD = 'pw';
process.env.DB_NAME = 'testdb';

// A version SELECT result that MATCHES SCHEMA_VERSION (73) → bootstrap fast-path,
// skipping DDL. Value is a string because settings stores VARCHAR values.
//
// ⚠️ This constant only ever goes UP, in step with db.ts. The bootstrap's fast
// path is `stored >= SCHEMA_VERSION`, so a number the live database has already
// recorded can never trigger a migration again — reusing one silently skips the
// entire migration in production (that is how v33 was burned).
const SCHEMA_VERSION = '73';
const SCHEMA_MATCH: [Array<{ value: string }>, unknown[]] = [[{ value: SCHEMA_VERSION }], []];
// An empty result → no schema_version row / no admin row → full bootstrap.
const EMPTY: [unknown[], unknown[]] = [[], []];

// The colour tokens the UI can render. The seed writes into the same column
// `cleanColor` validates against, so it has to stay inside this list.
import { TASK_TOPIC_COLORS } from '@/app/lib/types';

type DbModule = typeof import('@/app/lib/db');

async function freshImport(): Promise<DbModule> {
  vi.resetModules();
  delete (globalThis as Record<string, unknown>)._pool;
  delete (globalThis as Record<string, unknown>)._initPromise;
  return import('@/app/lib/db');
}

let warnSpy: ReturnType<typeof vi.spyOn>;
let errorSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  // Reset implementations so per-test `mockResolvedValueOnce` queues never leak.
  mockConnection.query.mockReset();
  mockConnection.beginTransaction.mockReset().mockResolvedValue(undefined);
  mockConnection.commit.mockReset().mockResolvedValue(undefined);
  mockConnection.rollback.mockReset().mockResolvedValue(undefined);
  mockConnection.release.mockReset();
  mockPool.query.mockReset();
  mockPool.getConnection.mockReset().mockResolvedValue(mockConnection);
  mockPool.end.mockReset();
  createPoolMock.mockClear().mockReturnValue(mockPool);
  bcryptHash.mockClear().mockResolvedValue('hashed-pw');

  // Bootstrap admin seed is opt-in via ADMIN_PASSWORD — default it OFF.
  delete process.env.ADMIN_PASSWORD;
  delete process.env.ADMIN_USERNAME;
  // The preview-deploy guard skips bootstrap when VERCEL_ENV==="preview"; keep it
  // unset so these tests deterministically exercise the real bootstrap.
  delete process.env.VERCEL_ENV;

  warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => { });
  errorSpy = vi.spyOn(console, 'error').mockImplementation(() => { });
});

afterEach(() => {
  warnSpy.mockRestore();
  errorSpy.mockRestore();
});

// ── v33 backfill simulator ────────────────────────────────────────────────────
// There is no database here, so "one line item per pre-existing sale, and a
// second run inserts nothing" is exercised by executing the backfill's REAL SQL
// against a tiny in-memory stand-in for the three tables it touches. The
// simulator interrogates the statement it was handed — does it carry the
// NOT EXISTS guard? does it key the new row off sr.id? does it exclude legacy
// product_cost rows? — instead of assuming any of it, so a backfill that lost
// one of those guards produces visibly wrong rows here instead of passing.
type FakeSale = {
  id: string;
  productId: string;
  productName: string;
  categoryId: number | null;
  qty: number;
  unitPrice: number;
  totalAmount: number;
  costAmount: number;
  createdAt: string;
};
type FakeCostItem = { salesRecordId: string; costType: string; amount: number };
type FakeLineItem = {
  id: string;
  salesRecordId: string;
  productId: string;
  productName: string;
  categoryId: number | null;
  qty: number;
  unitPrice: number;
  totalAmount: number;
  costAmount: number;
  quotationItemId: string | null;
  sortOrder: number;
  createdAt: string;
};
type FakeDb = { sales: FakeSale[]; costItems: FakeCostItem[]; lineItems: FakeLineItem[] };

const BACKFILL_INSERT = /INSERT INTO\s+sales_record_items/i;

let syntheticIdCounter = 0;

function applyBackfill(sql: string, db: FakeDb): void {
  const guarded =
    /WHERE NOT EXISTS\s*\(\s*SELECT 1 FROM sales_record_items sri WHERE sri\.salesRecordId = sr\.id\s*\)/i.test(sql);
  // `id` and `salesRecordId` both selected as sr.id → deterministic per sale, so
  // a racing second writer collides on the PRIMARY KEY instead of duplicating.
  const keyedOnSaleId = /SELECT\s+sr\.id\s*,\s*sr\.id\s*,/i.test(sql);
  const excludesProductCost = /costType\s*<>\s*'product_cost'/i.test(sql);

  for (const sale of db.sales) {
    if (guarded && db.lineItems.some((li) => li.salesRecordId === sale.id)) continue;
    const id = keyedOnSaleId ? sale.id : `synthetic-${++syntheticIdCounter}`;
    if (db.lineItems.some((li) => li.id === id)) {
      throw { code: 'ER_DUP_ENTRY', message: `Duplicate entry '${id}' for key 'PRIMARY'` };
    }
    const billLevelCost = db.costItems
      .filter(
        (ci) =>
          ci.salesRecordId === sale.id &&
          (!excludesProductCost || ci.costType !== 'product_cost'),
      )
      .reduce((sum, ci) => sum + ci.amount, 0);
    db.lineItems.push({
      id,
      salesRecordId: sale.id,
      productId: sale.productId,
      productName: sale.productName,
      categoryId: sale.categoryId,
      qty: sale.qty,
      unitPrice: sale.unitPrice,
      totalAmount: sale.totalAmount,
      costAmount: Math.max(0, sale.costAmount - billLevelCost),
      quotationItemId: null,
      sortOrder: 0,
      createdAt: sale.createdAt,
    });
  }
}

// Full-bootstrap mock (no schema_version row) where the backfill statement
// actually mutates `db`; every other statement is a no-op returning no rows.
function mockBootstrapAgainst(db: FakeDb): void {
  mockConnection.query.mockImplementation((sql: string) => {
    if (BACKFILL_INSERT.test(sql)) {
      applyBackfill(String(sql), db);
      return Promise.resolve([{ affectedRows: 0 }, []]);
    }
    return Promise.resolve(EMPTY);
  });
}

const sqlOfCall = (call: unknown[]) => String(call[0]);
const bootstrapSql = () => mockConnection.query.mock.calls.map(sqlOfCall);
// The v44 plain-text decode (db.ts decodeStoredPlainText) rewrites HTML
// entities in text columns back to the characters typed, and nothing else. The
// "purely additive" checks below are about their own migrations; this one is
// tested on its own at the end of the file.
const isEntityDecode = (sql: string) =>
  /^\s*UPDATE `\w+` SET `\w+` = REPLACE\(REPLACE\(REPLACE\(/.test(sql);
const indexOfSql = (needle: string | RegExp) =>
  mockConnection.query.mock.calls.findIndex((c) =>
    typeof needle === 'string' ? sqlOfCall(c).includes(needle) : needle.test(sqlOfCall(c)),
  );

describe('db.ts', () => {
  // ── getDbConnection ─────────────────────────────────────────────────────────
  describe('getDbConnection', () => {
    it('returns the pool (schema already current → bootstrap fast-path)', async () => {
      const db = await freshImport();
      mockConnection.query.mockResolvedValue(SCHEMA_MATCH);

      const pool = await db.getDbConnection();

      expect(pool).toBe(mockPool);
      // Fast-path: exactly one query (the schema_version SELECT), no seed, no hash.
      expect(mockConnection.query).toHaveBeenCalledTimes(1);
      expect(bcryptHash).not.toHaveBeenCalled();
      expect(mockConnection.release).toHaveBeenCalledTimes(1);
    });

    it('memoizes initialization across concurrent + repeat calls', async () => {
      const db = await freshImport();
      mockConnection.query.mockResolvedValue(SCHEMA_MATCH);

      const [a, b] = await Promise.all([db.getDbConnection(), db.getDbConnection()]);
      await db.getDbConnection();

      expect(a).toBe(mockPool);
      expect(b).toBe(mockPool);
      // One shared init promise → bootstrap acquires a connection only once.
      expect(mockPool.getConnection).toHaveBeenCalledTimes(1);
    });
  });

  // ── bootstrap / ensureInitialized (lazy, driven by first getDbConnection) ─────
  describe('bootstrap', () => {
    it('runs the full idempotent seed when the schema_version row is missing', async () => {
      process.env.ADMIN_PASSWORD = 'super-secret';
      process.env.ADMIN_USERNAME = 'root';
      const db = await freshImport();
      // Empty result for BOTH the schema_version SELECT and the admin-exists SELECT
      // → no fast-path, admin row absent → hash + insert.
      mockConnection.query.mockResolvedValue(EMPTY);

      await db.getDbConnection();

      expect(bcryptHash).toHaveBeenCalledWith('super-secret', 12);
      // The CREATE TABLE / seed statements ran on the pooled connection.
      expect(mockConnection.query).toHaveBeenCalledWith(
        expect.stringContaining('CREATE TABLE IF NOT EXISTS contents'),
      );
      expect(mockConnection.query).toHaveBeenCalledWith(
        expect.stringContaining('INSERT IGNORE INTO users'),
        expect.arrayContaining(['admin-001', 'root', 'hashed-pw']),
      );
      // Schema version is recorded so future cold instances take the fast path.
      // Stamping anything but the current SCHEMA_VERSION means every instance
      // re-runs the whole DDL forever (or skips a migration it never applied).
      expect(mockConnection.query).toHaveBeenCalledWith(
        expect.stringContaining("INSERT INTO settings"),
        [SCHEMA_VERSION],
      );
      expect(mockConnection.release).toHaveBeenCalledTimes(1);
    });

    // add-customer-note-updated-at: the backfill reads `revisions` and writes the
    // new column, so both have to exist by the time it runs.
    it('adds customers.noteUpdatedAt and backfills it from revisions, in that order', async () => {
      const db = await freshImport();
      mockConnection.query.mockResolvedValue(EMPTY);

      await db.getDbConnection();

      const revisionsIdx = indexOfSql('CREATE TABLE IF NOT EXISTS revisions');
      const addColumnIdx = indexOfSql('ADD COLUMN IF NOT EXISTS noteUpdatedAt');
      const backfillIdx = indexOfSql(/UPDATE customers c\s+SET c\.noteUpdatedAt/);

      expect(revisionsIdx).toBeGreaterThanOrEqual(0);
      expect(addColumnIdx).toBeGreaterThan(revisionsIdx);
      expect(backfillIdx).toBeGreaterThan(addColumnIdx);

      const backfill = bootstrapSql()[backfillIdx];
      // Only rows that have a note and no stamp yet — a re-run is a no-op and an
      // empty note stays NULL (it sorts to the bottom).
      expect(backfill).toContain('WHERE c.noteUpdatedAt IS NULL');
      expect(backfill).toContain("c.note <> ''");
      // A snapshot only counts when its note DIFFERS from the current one: an
      // old phone-number save used to write a snapshot too.
      expect(backfill).toMatch(/JSON_EXTRACT\(r\.data, '\$\.note'\)/);
      expect(backfill).toContain('<>');
      // Never edited → falls back to when the customer was created.
      expect(backfill).toMatch(/COALESCE\([\s\S]*c\.createdAt\)/);
    });

    // v43: contents.updatedAt — the sitemap's <lastmod> and the page's
    // dateModified. Backfilled from `revisions`, so that table must exist first.
    it('adds contents.updatedAt, to new tables too, and backfills it from revisions after they exist', async () => {
      const db = await freshImport();
      mockConnection.query.mockResolvedValue(EMPTY);

      await db.getDbConnection();

      const createContents = bootstrapSql()[indexOfSql('CREATE TABLE IF NOT EXISTS contents')];
      expect(createContents).toContain('updatedAt VARCHAR(255) NULL');

      const revisionsIdx = indexOfSql('CREATE TABLE IF NOT EXISTS revisions');
      const addColumnIdx = indexOfSql('ALTER TABLE contents ADD COLUMN IF NOT EXISTS updatedAt');
      const backfillIdx = indexOfSql(/UPDATE contents c\s+SET c\.updatedAt/);
      expect(addColumnIdx).toBeGreaterThan(revisionsIdx);
      expect(backfillIdx).toBeGreaterThan(addColumnIdx);

      const backfill = bootstrapSql()[backfillIdx];
      expect(backfill).toContain("r.entityType = 'content'");
      expect(backfill).toContain('MAX(r.createdAt)');
      // Only unstamped rows — a re-run changes nothing.
      expect(backfill).toContain('WHERE c.updatedAt IS NULL');
    });

    it('does not fail the whole bootstrap when the contents.updatedAt backfill fails', async () => {
      const db = await freshImport();
      const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      mockConnection.query.mockImplementation((sql: string) =>
        /UPDATE contents c\s+SET c\.updatedAt/.test(String(sql))
          ? Promise.reject(Object.assign(new Error('lock wait timeout'), { code: 'ER_LOCK_WAIT_TIMEOUT' }))
          : Promise.resolve(EMPTY),
      );

      await expect(db.getDbConnection()).resolves.toBe(mockPool);
      expect(mockConnection.query).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO settings'),
        [SCHEMA_VERSION],
      );
      expect(errSpy).toHaveBeenCalledWith(
        expect.stringContaining('contents.updatedAt backfill FAILED'),
        expect.anything(),
      );
      errSpy.mockRestore();
    });

    it('does not fail the whole bootstrap when the noteUpdatedAt backfill fails', async () => {
      const db = await freshImport();
      const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      mockConnection.query.mockImplementation((sql: string) =>
        /UPDATE customers c\s+SET c\.noteUpdatedAt/.test(String(sql))
          ? Promise.reject(Object.assign(new Error('Illegal mix of collations'), { code: 'ER_CANT_AGGREGATE_2COLLATIONS' }))
          : Promise.resolve(EMPTY),
      );

      await expect(db.getDbConnection()).resolves.toBe(mockPool);
      // It still finishes and records the version, so the site keeps serving —
      // /customers falls back to createdAt for a NULL stamp.
      expect(mockConnection.query).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO settings'),
        [SCHEMA_VERSION],
      );
      expect(errSpy).toHaveBeenCalledWith(
        expect.stringContaining('noteUpdatedAt backfill FAILED'),
        expect.anything(),
      );
      errSpy.mockRestore();
    });

    it('creates `products` BEFORE anything with a foreign key referencing it (fresh-DB bootstrap must not throw ER_FK_CANNOT_OPEN_PARENT)', async () => {
      const db = await freshImport();
      mockConnection.query.mockResolvedValue(EMPTY);

      await db.getDbConnection();

      const sqlOf = (call: unknown[]) => String(call[0]);
      const indexOfMatch = (needle: string) =>
        mockConnection.query.mock.calls.findIndex((c) => sqlOf(c).includes(needle));

      const productsIdx = indexOfMatch('CREATE TABLE IF NOT EXISTS products');
      const contentFkIdx = indexOfMatch('fk_content_product');
      const productSpecsIdx = indexOfMatch('CREATE TABLE IF NOT EXISTS product_specs');

      expect(productsIdx).toBeGreaterThanOrEqual(0);
      expect(contentFkIdx).toBeGreaterThanOrEqual(0);
      expect(productSpecsIdx).toBeGreaterThanOrEqual(0);
      // Both statements reference products(id) via a foreign key, so `products`
      // must exist first — on a real (FK-enforcing) database, creating either
      // of these before `products` throws ER_FK_CANNOT_OPEN_PARENT and bootstrap
      // never completes for a fresh install.
      expect(productsIdx).toBeLessThan(contentFkIdx);
      expect(productsIdx).toBeLessThan(productSpecsIdx);
    });

    it('creates `recurring_expenses` BEFORE the expenses.recurringExpenseId FK referencing it', async () => {
      const db = await freshImport();
      mockConnection.query.mockResolvedValue(EMPTY);

      await db.getDbConnection();

      const sqlOf = (call: unknown[]) => String(call[0]);
      const indexOfMatch = (needle: string) =>
        mockConnection.query.mock.calls.findIndex((c) => sqlOf(c).includes(needle));

      const recurringTableIdx = indexOfMatch('CREATE TABLE IF NOT EXISTS recurring_expenses');
      const fkIdx = indexOfMatch('fk_exp_recurring');

      expect(recurringTableIdx).toBeGreaterThanOrEqual(0);
      expect(fkIdx).toBeGreaterThanOrEqual(0);
      expect(recurringTableIdx).toBeLessThan(fkIdx);
    });

    it('propagates a REAL failure adding customer_equipments.salesRecordId instead of swallowing it', async () => {
      const db = await freshImport();
      const fatal = { code: 'ER_LOCK_WAIT_TIMEOUT', message: 'Lock wait timeout exceeded' };
      mockConnection.query.mockImplementation((sql: string) => {
        if (sql.includes('ADD COLUMN salesRecordId')) return Promise.reject(fatal);
        return Promise.resolve(EMPTY);
      });

      // A genuine DDL failure must propagate — not be console.warn'd away — so
      // schema_version is never stamped over a half-applied migration.
      await expect(db.getDbConnection()).rejects.toBe(fatal);
      // The schema_version stamp, not the v44 decode progress writes.
      const settingsCalls = mockConnection.query.mock.calls.filter((c) =>
        String(c[0]).includes("VALUES ('schema_version'")
      );
      expect(settingsCalls).toHaveLength(0);
    });

    it('still swallows the benign "column already exists" case for salesRecordId/productName', async () => {
      process.env.ADMIN_PASSWORD = 'pw';
      const db = await freshImport();
      const dup = { code: 'ER_DUP_FIELDNAME', message: 'Duplicate column name' };
      mockConnection.query.mockImplementation((sql: string) => {
        if (sql.includes('ADD COLUMN salesRecordId') || sql.includes('ADD COLUMN productName')) {
          return Promise.reject(dup);
        }
        return Promise.resolve(EMPTY);
      });

      // Should complete normally — the benign duplicate-column error is not
      // rethrown, and bootstrap still reaches the schema_version stamp.
      await db.getDbConnection();
      // The schema_version stamp, not the v44 decode progress writes.
      const settingsCalls = mockConnection.query.mock.calls.filter((c) =>
        String(c[0]).includes("VALUES ('schema_version'")
      );
      expect(settingsCalls).toHaveLength(1);
    });

    it('adds every v23 sales_records column independently, so a partial prior run does not block the rest', async () => {
      // Simulates a database where an earlier interrupted bootstrap already
      // added poRef and deliveryRef, but not the other four v23 columns. A
      // single multi-column ALTER would hit ER_DUP_FIELDNAME on poRef and
      // abort before ever reaching invoiceRef/receiptRef/warranty* — this
      // must add each column with its own statement so the rest still land.
      const db = await freshImport();
      const dupColumn = { code: 'ER_DUP_FIELDNAME', message: 'Duplicate column name' };
      const v23Columns = ['poRef', 'deliveryRef', 'invoiceRef', 'receiptRef', 'warrantyStartDate', 'warrantyEndDate'];
      const addedColumns: string[] = [];
      mockConnection.query.mockImplementation((sql: string) => {
        const m = /ALTER TABLE sales_records ADD COLUMN(?: IF NOT EXISTS)? (\w+)/.exec(sql);
        const column = m?.[1];
        if (column && v23Columns.includes(column)) {
          if (column === 'poRef' || column === 'deliveryRef') return Promise.reject(dupColumn);
          addedColumns.push(column);
        }
        return Promise.resolve(EMPTY);
      });

      await db.getDbConnection();

      expect(addedColumns).toEqual([
        'invoiceRef',
        'receiptRef',
        'warrantyStartDate',
        'warrantyEndDate',
      ]);
      // The schema_version stamp, not the v44 decode progress writes.
      const settingsCalls = mockConnection.query.mock.calls.filter((c) =>
        String(c[0]).includes("VALUES ('schema_version'")
      );
      expect(settingsCalls).toHaveLength(1); // bootstrap still completes
    });

    it('still swallows ER_CANT_CREATE_TABLE when the message confirms a duplicate constraint name', async () => {
      process.env.ADMIN_PASSWORD = 'pw';
      const db = await freshImport();
      const dupFk = {
        code: 'ER_CANT_CREATE_TABLE',
        message: "Can't create table `db`.`#sql-1` (errno: 121 \"Duplicate key on write or update\")",
      };
      mockConnection.query.mockImplementation((sql: string) => {
        if (sql.includes('fk_content_product')) return Promise.reject(dupFk);
        return Promise.resolve(EMPTY);
      });

      await db.getDbConnection();
      // The schema_version stamp, not the v44 decode progress writes.
      const settingsCalls = mockConnection.query.mock.calls.filter((c) =>
        String(c[0]).includes("VALUES ('schema_version'")
      );
      expect(settingsCalls).toHaveLength(1);
    });

    it('propagates ER_CANT_CREATE_TABLE when the message does NOT confirm a duplicate — a real FK failure, not "already exists"', async () => {
      const db = await freshImport();
      const realFailure = {
        code: 'ER_CANT_CREATE_TABLE',
        message: "Can't create table `db`.`#sql-1` (errno: 150 \"Foreign key constraint is incorrectly formed\")",
      };
      mockConnection.query.mockImplementation((sql: string) => {
        if (sql.includes('fk_content_product')) return Promise.reject(realFailure);
        return Promise.resolve(EMPTY);
      });

      // Must NOT be swallowed — a genuinely broken FK means ON DELETE CASCADE
      // never actually exists, which several stores rely on silently.
      await expect(db.getDbConnection()).rejects.toBe(realFailure);
      // The schema_version stamp, not the v44 decode progress writes.
      const settingsCalls = mockConnection.query.mock.calls.filter((c) =>
        String(c[0]).includes("VALUES ('schema_version'")
      );
      expect(settingsCalls).toHaveLength(0);
    });

    it('SKIPS bootstrap entirely on a Vercel preview deploy (never mutates the shared prod DB)', async () => {
      process.env.VERCEL_ENV = 'preview';
      try {
        const db = await freshImport();
        await db.getDbConnection();
        // Guard returns before acquiring a connection or running any statement.
        expect(mockPool.getConnection).not.toHaveBeenCalled();
        expect(mockConnection.query).not.toHaveBeenCalled();
      } finally {
        delete process.env.VERCEL_ENV;
      }
    });

    it('DOES bootstrap on preview when ALLOW_DB_BOOTSTRAP=1 (opt-in for a dedicated preview DB)', async () => {
      process.env.VERCEL_ENV = 'preview';
      process.env.ALLOW_DB_BOOTSTRAP = '1';
      try {
        const db = await freshImport();
        mockConnection.query.mockResolvedValue(SCHEMA_MATCH);
        await db.getDbConnection();
        expect(mockPool.getConnection).toHaveBeenCalledTimes(1);
      } finally {
        delete process.env.VERCEL_ENV;
        delete process.env.ALLOW_DB_BOOTSTRAP;
      }
    });

    it('falls through to full bootstrap when the settings table is absent (SELECT throws)', async () => {
      process.env.ADMIN_PASSWORD = 'pw';
      const db = await freshImport();
      mockConnection.query.mockImplementation((sql: string) => {
        // Only the version-probe SELECT rejects (settings table missing); the
        // later `INSERT INTO settings ... 'schema_version'` must still succeed.
        if (/SELECT value FROM settings/.test(sql)) {
          return Promise.reject(new Error("Table 'settings' doesn't exist"));
        }
        return Promise.resolve(EMPTY);
      });

      await db.getDbConnection();

      // The rejected version probe is swallowed and the seed still runs.
      expect(bcryptHash).toHaveBeenCalled();
    });

    it('skips the admin seed and warns when ADMIN_PASSWORD is unset', async () => {
      const db = await freshImport();
      mockConnection.query.mockResolvedValue(EMPTY);

      await db.getDbConnection();

      expect(bcryptHash).not.toHaveBeenCalled();
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining('ADMIN_PASSWORD not set'),
      );
    });

    it('does not re-hash when the admin row already exists', async () => {
      process.env.ADMIN_PASSWORD = 'pw';
      const db = await freshImport();
      mockConnection.query.mockImplementation((sql: string) => {
        // Version stale → run bootstrap; admin row present → skip hash + insert.
        if (/schema_version/.test(sql)) return Promise.resolve(EMPTY);
        if (/FROM users WHERE id = 'admin-001'/.test(sql)) {
          return Promise.resolve([[{ id: 'admin-001' }], []]);
        }
        return Promise.resolve(EMPTY);
      });

      await db.getDbConnection();

      expect(bcryptHash).not.toHaveBeenCalled();
    });

    it('retries the bootstrap on a transient error then succeeds', async () => {
      process.env.ADMIN_PASSWORD = 'pw';
      const db = await freshImport();
      mockConnection.query.mockResolvedValue(SCHEMA_MATCH);
      mockPool.getConnection
        .mockRejectedValueOnce({ code: 'ECONNRESET' }) // attempt 1: transient
        .mockResolvedValue(mockConnection); // attempt 2: fresh connection

      await db.getDbConnection();

      expect(mockPool.getConnection).toHaveBeenCalledTimes(2);
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining('DB init transient error'),
        'ECONNRESET',
      );
    });

    it('propagates a non-transient bootstrap error and clears the init promise so a later call retries', async () => {
      process.env.ADMIN_PASSWORD = 'pw';
      const db = await freshImport();
      const fatal = { code: 'ER_ACCESS_DENIED_ERROR', message: 'denied' };
      mockConnection.query.mockResolvedValue(SCHEMA_MATCH);
      mockPool.getConnection.mockRejectedValueOnce(fatal);

      await expect(db.getDbConnection()).rejects.toBe(fatal);
      expect(errorSpy).toHaveBeenCalledWith(
        'Failed to initialize database table:',
        fatal,
      );

      // _initPromise was cleared on failure → the next call re-inits successfully.
      const pool = await db.getDbConnection();
      expect(pool).toBe(mockPool);
    });
  });

  // ── v49: login history ───────────────────────────────────────────────────────
  describe('v49 login history', () => {
    it('creates login_events with every column the store writes, and its createdAt index', async () => {
      const db = await freshImport();
      mockConnection.query.mockResolvedValue(EMPTY);

      await db.getDbConnection();
      const create = bootstrapSql().find((s) => /CREATE TABLE IF NOT EXISTS login_events/.test(s));
      expect(create).toBeDefined();
      // The columns app/lib/loginEvents.ts inserts and reads.
      for (const column of [
        'id', 'userId', 'username', 'outcome', 'method', 'newDevice',
        'alert', 'attemptId', 'ip', 'location', 'userAgent', 'createdAt',
      ]) {
        expect(create).toMatch(new RegExp(`\\n\\s*${column} `));
      }
      expect(create).toMatch(/KEY idx_login_events_createdAt \(createdAt\)/);
    });
  });

  // ── v33: sales_record_items DDL + backfill ───────────────────────────────────
  describe('v33 sale line items', () => {
    it('issues the whole v33 DDL: the table, its four indexes, the CASCADE FK and the soft quotation link', async () => {
      const db = await freshImport();
      mockConnection.query.mockResolvedValue(EMPTY);

      await db.getDbConnection();
      const sql = bootstrapSql();
      const hasSql = (re: RegExp) => sql.some((s) => re.test(s));

      expect(hasSql(/CREATE TABLE IF NOT EXISTS sales_record_items/)).toBe(true);
      // Each index is also created standalone: a database whose table predates
      // one of them never gets it from CREATE TABLE IF NOT EXISTS.
      for (const index of [
        'idx_sri_salesRecord',
        'idx_sri_product',
        'idx_sri_category',
        'idx_sri_quotationItem',
      ]) {
        expect(
          hasSql(new RegExp(`CREATE INDEX ${index} ON sales_record_items`)),
        ).toBe(true);
      }
      // The CASCADE is what stops a deleted sale from leaving orphan revenue
      // lines behind that every report would keep counting.
      expect(
        hasSql(
          /ADD CONSTRAINT fk_sri_sales FOREIGN KEY \(salesRecordId\) REFERENCES sales_records\(id\) ON DELETE CASCADE/,
        ),
      ).toBe(true);

      // Soft link on the parent: column + index, and deliberately NO foreign key
      // to `quotations` — those are hard-purged by retention, and an FK would
      // either block the purge or cascade it into revenue rows.
      expect(hasSql(/ALTER TABLE sales_records ADD COLUMN IF NOT EXISTS quotationId VARCHAR\(36\) DEFAULT NULL/)).toBe(true);
      expect(hasSql(/CREATE INDEX idx_sr_quotation ON sales_records \(quotationId\)/)).toBe(true);
      expect(hasSql(/REFERENCES quotations/)).toBe(false);
    });

    it('creates sales_records (and sale_cost_items) before the line-item table, FK and backfill', async () => {
      const db = await freshImport();
      mockConnection.query.mockResolvedValue(EMPTY);

      await db.getDbConnection();

      const salesRecordsIdx = indexOfSql('CREATE TABLE IF NOT EXISTS sales_records');
      const costItemsIdx = indexOfSql('CREATE TABLE IF NOT EXISTS sale_cost_items');
      const lineItemsIdx = indexOfSql('CREATE TABLE IF NOT EXISTS sales_record_items');
      const fkIdx = indexOfSql('fk_sri_sales');
      const backfillIdx = indexOfSql(BACKFILL_INSERT);

      expect(salesRecordsIdx).toBeGreaterThanOrEqual(0);
      // FK parent first, or a fresh install dies on ER_FK_CANNOT_OPEN_PARENT.
      expect(salesRecordsIdx).toBeLessThan(lineItemsIdx);
      expect(lineItemsIdx).toBeLessThan(fkIdx);
      // The backfill reads sale_cost_items and writes sales_record_items, so
      // both must already exist when it runs.
      expect(costItemsIdx).toBeLessThan(backfillIdx);
      expect(lineItemsIdx).toBeLessThan(backfillIdx);
    });

    it('re-runs cleanly on a database where every v33 object already exists', async () => {
      const dupKey = { code: 'ER_DUP_KEYNAME', message: 'Duplicate key name' };
      const dupColumn = { code: 'ER_DUP_FIELDNAME', message: 'Duplicate column name' };
      const dupConstraint = {
        code: 'ER_CANT_CREATE_TABLE',
        message: "Can't create table `db`.`#sql-2` (errno: 121 \"Duplicate key on write or update\")",
      };
      const db = await freshImport();
      mockConnection.query.mockImplementation((sql: string) => {
        if (/CREATE INDEX idx_sri_/.test(sql) || /CREATE INDEX idx_sr_quotation/.test(sql)) {
          return Promise.reject(dupKey);
        }
        if (/ADD COLUMN IF NOT EXISTS quotationId/.test(sql)) return Promise.reject(dupColumn);
        if (/fk_sri_sales/.test(sql)) return Promise.reject(dupConstraint);
        return Promise.resolve(EMPTY);
      });

      await db.getDbConnection();

      // Second deploy against the same DB must still finish and stamp v33 —
      // "already exists" is the normal case on every redeploy, not a failure.
      expect(mockConnection.query).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO settings'),
        [SCHEMA_VERSION],
      );
    });

    it('backfills exactly one line item per pre-existing sale, and a second bootstrap adds none', async () => {
      const fake: FakeDb = {
        sales: [
          { id: 's1', productId: 'p1', productName: 'Microscope', categoryId: 3, qty: 2, unitPrice: 500, totalAmount: 1000, costAmount: 600, createdAt: '2025-01-05T00:00:00.000Z' },
          // Legacy product_cost row stays as history but is NOT subtracted, so
          // the line keeps the product share of the old cached total.
          { id: 's2', productId: 'p2', productName: 'Centrifuge', categoryId: 4, qty: 1, unitPrice: 2000, totalAmount: 2000, costAmount: 1000, createdAt: '2025-02-05T00:00:00.000Z' },
          // saleType='service' style row: no product, no category — still gets a
          // line item, or its revenue vanishes from the reports.
          { id: 's3', productId: '', productName: '', categoryId: null, qty: 1, unitPrice: 300, totalAmount: 300, costAmount: 50, createdAt: '2025-03-05T00:00:00.000Z' },
        ],
        costItems: [
          { salesRecordId: 's2', costType: 'product_cost', amount: 700 },
          { salesRecordId: 's2', costType: 'transport', amount: 120 },
          { salesRecordId: 's3', costType: 'commission', amount: 200 },
        ],
        lineItems: [],
      };

      const first = await freshImport();
      mockBootstrapAgainst(fake);
      await first.getDbConnection();

      expect(fake.lineItems).toHaveLength(fake.sales.length);
      expect(fake.lineItems.map((li) => li.salesRecordId)).toEqual(['s1', 's2', 's3']);
      expect(fake.lineItems[0]).toMatchObject({
        id: 's1',
        productId: 'p1',
        productName: 'Microscope',
        categoryId: 3,
        qty: 2,
        unitPrice: 500,
        totalAmount: 1000,
        costAmount: 600, // no cost items → whole cached cost is product cost
        quotationItemId: null,
        sortOrder: 0,
        createdAt: '2025-01-05T00:00:00.000Z',
      });
      // 1000 cached − 120 transport = 880 on the line; 880 + 120 reproduces the
      // very same total under the new composition rule. The 700 product_cost row
      // is neither subtracted nor deleted (it is simply no longer summed).
      expect(fake.lineItems[1].costAmount).toBe(880);
      // GREATEST(0, …): bill-level costs exceeding the cached total must not
      // write a negative product cost.
      expect(fake.lineItems[2].costAmount).toBe(0);

      // A second cold start (new instance, same database) re-runs the whole
      // bootstrap — the backfill must be a no-op, not a second set of rows that
      // would silently double every historical sale.
      const second = await freshImport();
      mockConnection.query.mockReset();
      mockBootstrapAgainst(fake);
      await second.getDbConnection();

      expect(fake.lineItems).toHaveLength(fake.sales.length);
      expect(fake.lineItems.map((li) => li.id)).toEqual(['s1', 's2', 's3']);
    });

    it('leaves a sale that already has line items untouched, and issues no UPDATE/DELETE at all', async () => {
      const existing: FakeLineItem = {
        id: 'li-existing',
        salesRecordId: 's1',
        productId: 'p9',
        productName: 'Hand-entered line',
        categoryId: 7,
        qty: 3,
        unitPrice: 100,
        totalAmount: 300,
        costAmount: 111,
        quotationItemId: 'qi-1',
        sortOrder: 2,
        createdAt: '2025-04-01T00:00:00.000Z',
      };
      const fake: FakeDb = {
        sales: [
          { id: 's1', productId: 'p1', productName: 'Microscope', categoryId: 3, qty: 2, unitPrice: 500, totalAmount: 1000, costAmount: 600, createdAt: '2025-01-05T00:00:00.000Z' },
          { id: 's2', productId: 'p2', productName: 'Centrifuge', categoryId: 4, qty: 1, unitPrice: 2000, totalAmount: 2000, costAmount: 1000, createdAt: '2025-02-05T00:00:00.000Z' },
        ],
        costItems: [],
        lineItems: [existing],
      };
      const snapshot = { ...existing };

      const db = await freshImport();
      mockBootstrapAgainst(fake);
      await db.getDbConnection();

      // s1 already had a line → skipped entirely; only s2 is backfilled.
      expect(fake.lineItems).toHaveLength(2);
      expect(fake.lineItems[0]).toEqual(snapshot);
      expect(fake.lineItems[1]).toMatchObject({ id: 's2', salesRecordId: 's2' });

      // The migration is purely additive: nothing in this bootstrap may rewrite
      // or remove a sale or a line item (sales_records.totalAmount/costAmount and
      // sale_cost_items must survive byte-for-byte).
      const mutations = bootstrapSql().filter(
        (s) =>
          /^\s*(UPDATE|DELETE)\b/i.test(s) &&
          /sales_records?|sales_record_items|sale_cost_items/i.test(s) &&
          !isEntityDecode(s),
      );
      expect(mutations).toEqual([]);
    });

    it('stands down when a concurrent bootstrap wins the backfill race, but still stamps the version', async () => {
      const db = await freshImport();
      const dupEntry = { code: 'ER_DUP_ENTRY', message: "Duplicate entry 's1' for key 'PRIMARY'" };
      mockConnection.query.mockImplementation((sql: string) => {
        if (BACKFILL_INSERT.test(sql)) return Promise.reject(dupEntry);
        return Promise.resolve(EMPTY);
      });

      await db.getDbConnection();

      // The other instance wrote exactly these rows — taking the app down over
      // it would be worse than useless.
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining('backfill lost a race'),
        'ER_DUP_ENTRY',
      );
      expect(mockConnection.query).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO settings'),
        [SCHEMA_VERSION],
      );
    });

    it('propagates a real backfill failure and never stamps the version over it', async () => {
      const db = await freshImport();
      const fatal = { code: 'ER_BAD_FIELD_ERROR', message: "Unknown column 'sr.categoryId'" };
      mockConnection.query.mockImplementation((sql: string) => {
        if (BACKFILL_INSERT.test(sql)) return Promise.reject(fatal);
        return Promise.resolve(EMPTY);
      });

      // Stamping v33 here would mark the migration done on a database whose
      // sales have no line items — every report would read zero for them, and
      // no later boot would ever retry.
      await expect(db.getDbConnection()).rejects.toBe(fatal);
      const settingsCalls = mockConnection.query.mock.calls.filter((c) =>
        sqlOfCall(c).includes('INSERT INTO settings'),
      );
      expect(settingsCalls).toHaveLength(0);
    });
  });

  // ── v35: task board tables + default-topic seed ──────────────────────────────
  describe('v35 task board', () => {
    // v45 — two-factor login (app/lib/twoFactor.ts).
    it('issues the v45 DDL: the four 2FA columns on users (one ALTER each) and user_backup_codes', async () => {
      const db = await freshImport();
      mockConnection.query.mockResolvedValue(EMPTY);

      await db.getDbConnection();
      const sql = bootstrapSql();
      const hasSql = (re: RegExp) => sql.some((s) => re.test(s));

      expect(hasSql(/ALTER TABLE users ADD COLUMN IF NOT EXISTS totpEnabled TINYINT\(1\) NOT NULL DEFAULT 0/)).toBe(true);
      expect(hasSql(/ALTER TABLE users ADD COLUMN IF NOT EXISTS totpSecret TEXT DEFAULT NULL/)).toBe(true);
      expect(hasSql(/ALTER TABLE users ADD COLUMN IF NOT EXISTS totpPendingSecret TEXT DEFAULT NULL/)).toBe(true);
      expect(hasSql(/ALTER TABLE users ADD COLUMN IF NOT EXISTS totpLastStep BIGINT DEFAULT NULL/)).toBe(true);
      // One column per statement: a multi-column ALTER that hits a duplicate
      // column aborts the rest, and that error is swallowed on every later run.
      expect(sql.filter((s) => /ALTER TABLE users ADD COLUMN/.test(s)).every((s) => (s.match(/ADD COLUMN/g) ?? []).length === 1)).toBe(true);

      const backupDdl = sql.find((s) => /CREATE TABLE IF NOT EXISTS user_backup_codes/.test(s))!;
      expect(backupDdl).toMatch(/codeHash CHAR\(64\) NOT NULL/);
      expect(backupDdl).toMatch(/UNIQUE KEY uq_user_backup_code \(userId, codeHash\)/);
      expect(backupDdl).not.toMatch(/REFERENCES|FOREIGN KEY/i);
    });

    it('v51–52: a sale knows the customer PO it delivers (dealId), and a PO has its payment plan', async () => {
      const db = await freshImport();
      mockConnection.query.mockResolvedValue(EMPTY);

      await db.getDbConnection();
      const sql = bootstrapSql();
      const hasSql = (re: RegExp) => sql.some((s) => re.test(s));
      expect(hasSql(/ALTER TABLE sales_records ADD COLUMN IF NOT EXISTS dealId VARCHAR\(36\) DEFAULT NULL/)).toBe(true);
      expect(hasSql(/CREATE INDEX idx_sr_deal ON sales_records \(dealId\)/)).toBe(true);
      const planDdl = sql.find((s) => /CREATE TABLE IF NOT EXISTS acc_plan_items/.test(s))!;
      expect(planDdl).toMatch(/salesOrderId VARCHAR\(36\) NOT NULL/);
      expect(planDdl).toMatch(/amountSatang BIGINT NOT NULL/);
      expect(planDdl).not.toMatch(/REFERENCES|FOREIGN KEY/i);
      expect(hasSql(/CREATE INDEX idx_api_so ON acc_plan_items \(salesOrderId\)/)).toBe(true);
    });

    it('v53: a billing note lists the invoices it bills; a payment knows its share of VAT and the payments it came with', async () => {
      const db = await freshImport();
      mockConnection.query.mockResolvedValue(EMPTY);

      await db.getDbConnection();
      const sql = bootstrapSql();
      const hasSql = (re: RegExp) => sql.some((s) => re.test(s));
      const itemsDdl = sql.find((s) => /CREATE TABLE IF NOT EXISTS acc_billing_items/.test(s))!;
      expect(itemsDdl).toMatch(/billingNoteId VARCHAR\(36\) NOT NULL/);
      expect(itemsDdl).toMatch(/invoiceId VARCHAR\(36\) NOT NULL/);
      expect(itemsDdl).not.toMatch(/REFERENCES|FOREIGN KEY/i);
      expect(hasSql(/ALTER TABLE acc_payments ADD COLUMN IF NOT EXISTS vatSatang BIGINT DEFAULT NULL/)).toBe(true);
      expect(hasSql(/ALTER TABLE acc_payments ADD COLUMN IF NOT EXISTS groupId VARCHAR\(36\) DEFAULT NULL/)).toBe(true);
      expect(hasSql(/CREATE INDEX idx_ap_group ON acc_payments \(groupId\)/)).toBe(true);
      expect(hasSql(/CREATE INDEX idx_ap_bn ON acc_payments \(billingNoteId\)/)).toBe(true);
    });

    it('v54: an invoice keeps what its credit notes took off it; a credit note the value it was set against', async () => {
      const db = await freshImport();
      mockConnection.query.mockResolvedValue(EMPTY);

      await db.getDbConnection();
      const hasSql = (re: RegExp) => bootstrapSql().some((s) => re.test(s));
      expect(hasSql(/ALTER TABLE acc_documents ADD COLUMN IF NOT EXISTS creditedSatang BIGINT NOT NULL DEFAULT 0/)).toBe(true);
      expect(hasSql(/ALTER TABLE acc_documents ADD COLUMN IF NOT EXISTS creditedVatSatang BIGINT NOT NULL DEFAULT 0/)).toBe(true);
      expect(hasSql(/ALTER TABLE acc_documents ADD COLUMN IF NOT EXISTS refValueSatang BIGINT DEFAULT NULL/)).toBe(true);
    });

    it('v66: the 30-day notices before the 6-year delete are kept in acc_retention_notices — one row per set, unique per exact set of documents', async () => {
      const db = await freshImport();
      mockConnection.query.mockResolvedValue(EMPTY);

      await db.getDbConnection();
      const ddl = bootstrapSql().find((s) => /CREATE TABLE IF NOT EXISTS acc_retention_notices/.test(s))!;
      expect(ddl).toBeDefined();
      for (const column of [
        /id VARCHAR\(36\) PRIMARY KEY/,
        /setKey VARCHAR\(36\) NOT NULL/,
        /idsHash CHAR\(64\) NOT NULL/,
        /documentIds MEDIUMTEXT NOT NULL/,
        /documentCount INT NOT NULL/,
        /dueDate VARCHAR\(10\) NOT NULL/,
        /deleteOn VARCHAR\(10\) NOT NULL/,
        /noticedAt VARCHAR\(30\) NOT NULL/,
        /deletedAt VARCHAR\(30\) DEFAULT NULL/,
      ]) {
        expect(ddl).toMatch(column);
      }
      // The hash is what stops a second notice for the same documents, even from two runs at once.
      expect(ddl).toMatch(/UNIQUE INDEX uq_arn_hash \(idsHash\)/);
      expect(ddl).toMatch(/INDEX idx_arn_delete \(deleteOn\)/);
      expect(ddl).not.toMatch(/REFERENCES|FOREIGN KEY/i);
    });

    it('issues the whole v35 DDL: three tables, every standalone index, the composite PK — and NOT ONE foreign key', async () => {
      const db = await freshImport();
      mockConnection.query.mockResolvedValue(EMPTY);

      await db.getDbConnection();
      const sql = bootstrapSql();
      const hasSql = (re: RegExp) => sql.some((s) => re.test(s));

      expect(hasSql(/CREATE TABLE IF NOT EXISTS task_topics/)).toBe(true);
      expect(hasSql(/CREATE TABLE IF NOT EXISTS crm_tasks/)).toBe(true);
      expect(hasSql(/CREATE TABLE IF NOT EXISTS task_links/)).toBe(true);

      // Each index is also created standalone: a database whose table predates
      // one of them never gets it from CREATE TABLE IF NOT EXISTS.
      expect(hasSql(/CREATE INDEX idx_tt_active_sort ON task_topics \(isActive, sortOrder\)/)).toBe(true);
      expect(hasSql(/CREATE INDEX idx_ct_status_due ON crm_tasks \(status, dueDate\)/)).toBe(true);
      expect(hasSql(/CREATE INDEX idx_ct_topic ON crm_tasks \(topicId\)/)).toBe(true);
      expect(hasSql(/CREATE INDEX idx_ct_createdAt ON crm_tasks \(createdAt\)/)).toBe(true);
      expect(hasSql(/CREATE INDEX idx_tl_target ON task_links \(targetType, targetId\)/)).toBe(true);

      const taskLinksDdl = sql.find((s) => /CREATE TABLE IF NOT EXISTS task_links/.test(s))!;
      expect(taskLinksDdl).toMatch(/PRIMARY KEY \(taskId, targetType, targetId\)/);
      // Every reference in this table group is a SOFT link. An FK on taskId
      // would be a cascade nobody asked for; an FK on targetId would either
      // block the 2-year quotation purge or let it destroy the task's history.
      expect(taskLinksDdl).not.toMatch(/REFERENCES|FOREIGN KEY/i);
      const crmTasksDdl = sql.find((s) => /CREATE TABLE IF NOT EXISTS crm_tasks/.test(s))!;
      expect(crmTasksDdl).not.toMatch(/REFERENCES|FOREIGN KEY/i);
      // dueDate is nullable ON PURPOSE — a post-it with no deadline is a valid
      // task, and only dated ones are ever counted by the bell.
      expect(crmTasksDdl).toMatch(/dueDate VARCHAR\(20\) DEFAULT NULL/);
      expect(sql.some((s) => /ADD CONSTRAINT \w+ FOREIGN KEY[\s\S]*(task_links|crm_tasks|task_topics)/.test(s))).toBe(false);

      // Stamping anything but the CURRENT version either re-runs the DDL
      // forever or (if a burned number were reused) skips the whole migration,
      // as v33 already did once.
      expect(mockConnection.query).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO settings'),
        [SCHEMA_VERSION],
      );
    });

    // ── v36: the emoji columns ───────────────────────────────────────────────
    // A topic's whole point is an emoji, and an emoji is FOUR bytes. Every other
    // column in db.ts inherits the database default, which has never mattered
    // because Thai is three. On a utf8mb3 default an unpinned column rejects the
    // INSERT outright under the strict sql_mode TiDB ships with (ERROR 1366
    // "Incorrect string value: '\xF0\x9F...' for column 'icon'") and stores '?'
    // without it — a save that fails, or an emoji that comes back as something
    // else. Both the CREATE and the repair for an already-created table are
    // asserted, because CREATE TABLE IF NOT EXISTS never revisits a table that
    // already exists — which is every database this feature has already reached.
    it('pins utf8mb4 on every task-board column that holds what a person typed', async () => {
      const db = await freshImport();
      mockConnection.query.mockResolvedValue(EMPTY);

      await db.getDbConnection();
      const sql = bootstrapSql();
      const hasSql = (re: RegExp) => sql.some((s) => re.test(s));
      const utf8mb4 = String.raw`CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`;

      const topicsDdl = sql.find((s) => /CREATE TABLE IF NOT EXISTS task_topics/.test(s))!;
      expect(topicsDdl).toMatch(new RegExp(String.raw`icon VARCHAR\(16\) ${utf8mb4}`));
      expect(topicsDdl).toMatch(new RegExp(String.raw`name VARCHAR\(255\) ${utf8mb4}`));
      const tasksDdl = sql.find((s) => /CREATE TABLE IF NOT EXISTS crm_tasks/.test(s))!;
      expect(tasksDdl).toMatch(new RegExp(String.raw`title VARCHAR\(255\) ${utf8mb4}`));
      expect(tasksDdl).toMatch(new RegExp(String.raw`detail TEXT ${utf8mb4}`));
      const linksDdl = sql.find((s) => /CREATE TABLE IF NOT EXISTS task_links/.test(s))!;
      expect(linksDdl).toMatch(new RegExp(String.raw`label VARCHAR\(255\) ${utf8mb4}`));

      // The tables the v35 deploy already created are converted in place.
      expect(hasSql(new RegExp(String.raw`ALTER TABLE task_topics MODIFY icon VARCHAR\(16\) ${utf8mb4}`))).toBe(true);
      expect(hasSql(new RegExp(String.raw`ALTER TABLE task_topics MODIFY name VARCHAR\(255\) ${utf8mb4}`))).toBe(true);
      expect(hasSql(new RegExp(String.raw`ALTER TABLE crm_tasks MODIFY title VARCHAR\(255\) ${utf8mb4}`))).toBe(true);
      expect(hasSql(new RegExp(String.raw`ALTER TABLE crm_tasks MODIFY detail TEXT ${utf8mb4}`))).toBe(true);
      expect(hasSql(new RegExp(String.raw`ALTER TABLE task_links MODIFY label VARCHAR\(255\) ${utf8mb4}`))).toBe(true);
    });

    it('logs, but does not take the whole app down, when a column cannot be widened', async () => {
      // An unconverted column is exactly the state the app already runs in, so
      // failing the bootstrap over it (= every route 500s) would be a far worse
      // outcome than the emoji bug it fixes.
      const db = await freshImport();
      const unsupported = { code: 'ER_UNSUPPORTED_DDL', message: 'unsupported modify charset' };
      mockConnection.query.mockImplementation((sql: string) =>
        /ALTER TABLE task_topics MODIFY icon/.test(sql) ? Promise.reject(unsupported) : Promise.resolve(EMPTY),
      );

      await db.getDbConnection();

      expect(errorSpy).toHaveBeenCalledWith(
        expect.stringContaining('utf8mb4'),
        unsupported,
      );
      expect(mockConnection.query).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO settings'),
        [SCHEMA_VERSION],
      );
    });

    it('re-runs cleanly on a database where every v35 object already exists', async () => {
      const dupKey = { code: 'ER_DUP_KEYNAME', message: 'Duplicate key name' };
      const db = await freshImport();
      mockConnection.query.mockImplementation((sql: string) => {
        if (/CREATE INDEX (idx_tt_|idx_ct_|idx_tl_)/.test(sql)) return Promise.reject(dupKey);
        return Promise.resolve(EMPTY);
      });

      await db.getDbConnection();

      expect(mockConnection.query).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO settings'),
        [SCHEMA_VERSION],
      );
    });

    it('adds ownershipSource and warrantyAlertEnabled as a PURELY ADDITIVE migration — no UPDATE/DELETE on existing units', async () => {
      const db = await freshImport();
      mockConnection.query.mockResolvedValue(EMPTY);

      await db.getDbConnection();
      const sql = bootstrapSql();

      expect(
        sql.some((s) =>
          /ALTER TABLE customer_equipments ADD COLUMN IF NOT EXISTS ownershipSource VARCHAR\(20\) NOT NULL DEFAULT 'sold_by_us'/.test(s),
        ),
      ).toBe(true);
      expect(
        sql.some((s) =>
          /ALTER TABLE customer_equipments ADD COLUMN IF NOT EXISTS warrantyAlertEnabled TINYINT\(1\) NOT NULL DEFAULT 1/.test(s),
        ),
      ).toBe(true);

      // A backfill that guessed ownership from salesRecordId/quotationNumber
      // would silently relabel hand-entered units we really did sell. Every
      // pre-existing row must simply take the column defaults, which is exactly
      // how the system behaved before the columns existed.
      const mutations = sql.filter(
        (s) => /^\s*(UPDATE|DELETE)\b/i.test(s) && /customer_equipments/i.test(s) && !isEntityDecode(s),
      );
      expect(mutations).toEqual([]);
    });

    it('adds each new customer_equipments column independently, so a partial prior run does not block the other', async () => {
      const db = await freshImport();
      const dupColumn = { code: 'ER_DUP_FIELDNAME', message: 'Duplicate column name' };
      const added: string[] = [];
      mockConnection.query.mockImplementation((sql: string) => {
        if (/ADD COLUMN IF NOT EXISTS ownershipSource/.test(sql)) return Promise.reject(dupColumn);
        if (/ADD COLUMN IF NOT EXISTS warrantyAlertEnabled/.test(sql)) {
          added.push('warrantyAlertEnabled');
        }
        return Promise.resolve(EMPTY);
      });

      await db.getDbConnection();

      expect(added).toEqual(['warrantyAlertEnabled']);
      expect(mockConnection.query).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO settings'),
        [SCHEMA_VERSION],
      );
    });
  });

  // ── v35: the five default topics ─────────────────────────────────────────────
  // Executed against a tiny in-memory stand-in for `task_topics`, so "seeds only
  // into an empty table" is exercised as BEHAVIOUR, not as a string match. The
  // simulator reads the real statement — is the NOT EXISTS guard on the whole
  // set? is it an INSERT IGNORE? does it carry ON DUPLICATE KEY UPDATE? — and
  // reproduces what each of those variants would actually do to existing rows.
  describe('v35 default task topics seed', () => {
    type FakeTopic = {
      id: number;
      name: string;
      icon: string;
      color: string;
      sortOrder: number;
      isActive: number;
      createdAt: string;
    };

    const TOPIC_SEED = /INSERT\s+(?:IGNORE\s+)?INTO\s+task_topics/i;
    /** The emptiness probe the seed now runs INSTEAD of a self-referencing
     * `WHERE NOT EXISTS (SELECT 1 FROM task_topics)` inside the INSERT. */
    const TOPIC_PROBE = /SELECT 1 FROM task_topics LIMIT 1/i;
    const COLOR_REPAIR = /UPDATE task_topics SET color = \? WHERE color = \?/i;

    /** The rows the seed actually binds, read out of its parameter list. */
    function parseSeedRows(sql: string, params: unknown[]) {
      const tuples = String(sql).match(/\(\?(?:\s*,\s*(?:\?|\d+))*\)/g) ?? [];
      const width = tuples.length > 0 ? params.length / tuples.length : 0;
      if (!Number.isInteger(width) || width === 0) return [];
      return tuples.map((_, i) => {
        const [id, name, icon, color, sortOrder, createdAt] = params.slice(i * width, (i + 1) * width);
        return {
          id: Number(id),
          name: String(name),
          icon: String(icon),
          color: String(color),
          sortOrder: Number(sortOrder),
          createdAt: String(createdAt),
        };
      });
    }

    function applyTopicSeed(sql: string, params: unknown[], topics: FakeTopic[]): void {
      const ignores = /INSERT\s+IGNORE/i.test(sql);
      const upserts = /ON DUPLICATE KEY UPDATE/i.test(sql);
      for (const { createdAt, ...row } of parseSeedRows(sql, params)) {
        const existing = topics.find((t) => t.id === row.id);
        if (existing) {
          if (upserts) {
            // What a per-row upsert would do: re-assert the shipped
            // name/colour/emoji and un-hide a topic the admin retired.
            Object.assign(existing, row, { isActive: 1 });
            continue;
          }
          if (ignores) continue;
          throw { code: 'ER_DUP_ENTRY', message: `Duplicate entry '${row.id}' for key 'PRIMARY'` };
        }
        topics.push({ ...row, isActive: 1, createdAt });
      }
    }

    /** The whole bootstrap, with task_topics backed by `topics`: the emptiness
     * probe answers from the rows, so "seeds only into an empty table" is
     * exercised as BEHAVIOUR — a seed that stopped guarding would visibly
     * duplicate-key here rather than pass a string match. */
    function mockBootstrapSeeding(topics: FakeTopic[]): void {
      mockConnection.query.mockImplementation((sql: string, params?: unknown[]) => {
        const bound = (params as unknown[]) ?? [];
        if (TOPIC_PROBE.test(sql)) {
          return Promise.resolve([topics.length > 0 ? [{ 1: 1 }] : [], []]);
        }
        if (TOPIC_SEED.test(sql)) {
          applyTopicSeed(String(sql), bound, topics);
          return Promise.resolve([{ affectedRows: topics.length }, []]);
        }
        if (COLOR_REPAIR.test(sql)) {
          const [to, from] = bound as string[];
          for (const topic of topics) if (topic.color === from) topic.color = to;
          return Promise.resolve([{ affectedRows: 0 }, []]);
        }
        return Promise.resolve(EMPTY);
      });
    }

    it('seeds exactly the five default topics into an empty table', async () => {
      const topics: FakeTopic[] = [];
      const db = await freshImport();
      mockBootstrapSeeding(topics);

      await db.getDbConnection();

      expect(topics).toHaveLength(5);
      expect(topics.map((t) => t.id)).toEqual([1, 2, 3, 4, 5]);
      expect(topics.map((t) => t.sortOrder)).toEqual([1, 2, 3, 4, 5]);
      expect(topics.every((t) => t.isActive === 1)).toBe(true);
      expect(topics.every((t) => t.name.length > 0 && t.icon.length > 0)).toBe(true);
      // createdAt is bound (an ISO string), never written as a SQL NOW().
      expect(topics.every((t) => !Number.isNaN(Date.parse(t.createdAt)))).toBe(true);
    });

    it('adds nothing on a second bootstrap — five rows stay five rows', async () => {
      const topics: FakeTopic[] = [];
      const first = await freshImport();
      mockBootstrapSeeding(topics);
      await first.getDbConnection();
      const afterFirst = topics.map((t) => ({ ...t }));

      const second = await freshImport();
      mockConnection.query.mockReset();
      mockBootstrapSeeding(topics);
      await second.getDbConnection();

      expect(topics).toEqual(afterFirst);
    });

    it('never overwrites a renamed/recoloured topic, never un-hides one, and never resurrects a deleted one', async () => {
      // The admin has since: renamed + recoloured #1, hidden #4, and deleted #2
      // and #5 outright. A new deploy must leave every one of those decisions
      // standing — the seed only ever describes a brand-new installation.
      const topics: FakeTopic[] = [
        { id: 1, name: 'โทรหาเจ้าประจำ', icon: '☎️', color: 'rose', sortOrder: 1, isActive: 1, createdAt: 'seeded' },
        { id: 3, name: 'รอทำใบเสนอราคา', icon: '📄', color: 'amber', sortOrder: 3, isActive: 1, createdAt: 'seeded' },
        { id: 4, name: 'นัดเข้า Service', icon: '🔧', color: 'purple', sortOrder: 4, isActive: 0, createdAt: 'seeded' },
        { id: 9, name: 'ทวงหนี้', icon: '💸', color: 'teal', sortOrder: 9, isActive: 1, createdAt: 'own' },
      ];
      const snapshot = topics.map((t) => ({ ...t }));

      const db = await freshImport();
      mockBootstrapSeeding(topics);
      await db.getDbConnection();

      expect(topics).toEqual(snapshot);
    });

    it('stands down when a concurrent bootstrap wins the seed race, but still stamps the version', async () => {
      const db = await freshImport();
      const dupEntry = { code: 'ER_DUP_ENTRY', message: "Duplicate entry '1' for key 'PRIMARY'" };
      // Empty when we look, populated by the winner by the time we re-check.
      let probes = 0;
      mockConnection.query.mockImplementation((sql: string) => {
        if (TOPIC_PROBE.test(sql)) {
          probes += 1;
          return Promise.resolve([probes === 1 ? [] : [{ 1: 1 }], []]);
        }
        if (TOPIC_SEED.test(sql)) return Promise.reject(dupEntry);
        return Promise.resolve(EMPTY);
      });

      await db.getDbConnection();

      // The other instance wrote exactly these rows; failing the boot over it
      // would take the app down for nothing.
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining('task_topics seed lost a race'),
        'ER_DUP_ENTRY',
      );
      expect(mockConnection.query).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO settings'),
        [SCHEMA_VERSION],
      );
    });

    // The failure that has no symptom: swallow one of these and the board has
    // NO topics for good — the version is stamped, so the seed is never tried
    // again, and nothing anywhere says a word. TiDB answers DML that follows
    // DDL closely (exactly this statement's position) with "Information schema
    // is changed ... try again later", whose text matches the concurrent-write
    // hints, so "another instance owns it" has to be VERIFIED, not assumed.
    it('refuses to stand down for a "concurrent write" that left the table empty', async () => {
      const db = await freshImport();
      const schemaChanged = {
        code: 'ER_UNKNOWN_ERROR',
        message:
          'Information schema is changed during the execution of the statement. [try again later]',
      };
      mockConnection.query.mockImplementation((sql: string) => {
        if (TOPIC_PROBE.test(sql)) return Promise.resolve([[], []]); // still empty
        if (TOPIC_SEED.test(sql)) return Promise.reject(schemaChanged);
        return Promise.resolve(EMPTY);
      });

      await expect(db.getDbConnection()).rejects.toBe(schemaChanged);
      const settingsCalls = mockConnection.query.mock.calls.filter((c) =>
        sqlOfCall(c).includes('INSERT INTO settings'),
      );
      expect(settingsCalls).toHaveLength(0);
    });

    it('never reads task_topics from inside the statement that writes it', async () => {
      const db = await freshImport();
      mockConnection.query.mockResolvedValue(EMPTY);

      await db.getDbConnection();

      const seed = bootstrapSql().find((s) => TOPIC_SEED.test(s))!;
      // "You cannot modify a table and select from the same table in a
      // subquery" is a documented MySQL restriction, and whether a given engine
      // (or optimizer plan) runs it anyway is not something a mocked DB can
      // establish. The emptiness check is a separate SELECT instead.
      expect(seed).not.toMatch(/FROM\s+task_topics/i);
      expect(seed).not.toMatch(/NOT EXISTS/i);
      expect(seed).toMatch(/VALUES\s*\(\?/i);
      expect(indexOfSql(TOPIC_PROBE)).toBeGreaterThanOrEqual(0);
    });

    it('seeds only colour TOKENS the UI can actually render', async () => {
      // v35 shipped 'emerald' and 'violet', which are in no token list: those
      // two topics rendered neutral grey, and `cleanColor` would have rejected
      // them on any later save.
      const topics: FakeTopic[] = [];
      const db = await freshImport();
      mockBootstrapSeeding(topics);

      await db.getDbConnection();

      for (const topic of topics) {
        expect(TASK_TOPIC_COLORS as readonly string[]).toContain(topic.color);
      }
    });

    it('repairs the two colour tokens v35 shipped that the app cannot render', async () => {
      const topics: FakeTopic[] = [
        { id: 2, name: 'นัดเข้าไปหาลูกค้า', icon: '🚗', color: 'emerald', sortOrder: 2, isActive: 1, createdAt: 'seeded' },
        { id: 4, name: 'นัดเข้า Service', icon: '🔧', color: 'violet', sortOrder: 4, isActive: 0, createdAt: 'seeded' },
        { id: 9, name: 'ทวงหนี้', icon: '💸', color: 'teal', sortOrder: 9, isActive: 1, createdAt: 'own' },
      ];
      const db = await freshImport();
      mockBootstrapSeeding(topics);

      await db.getDbConnection();

      expect(topics.map((t) => t.color)).toEqual(['green', 'purple', 'teal']);
      // The repair is the ONLY thing that touched them: names, emoji and the
      // hidden flag the admin set are all still exactly as they were.
      expect(topics.map((t) => t.name)).toEqual(['นัดเข้าไปหาลูกค้า', 'นัดเข้า Service', 'ทวงหนี้']);
      expect(topics.map((t) => t.isActive)).toEqual([1, 0, 1]);
    });

    it('propagates a real seed failure and never stamps the version over it', async () => {
      const db = await freshImport();
      const fatal = { code: 'ER_NO_SUCH_TABLE', message: "Table 'task_topics' doesn't exist" };
      mockConnection.query.mockImplementation((sql: string) => {
        if (TOPIC_SEED.test(sql)) return Promise.reject(fatal);
        return Promise.resolve(EMPTY);
      });

      await expect(db.getDbConnection()).rejects.toBe(fatal);
      const settingsCalls = mockConnection.query.mock.calls.filter((c) =>
        sqlOfCall(c).includes('INSERT INTO settings'),
      );
      expect(settingsCalls).toHaveLength(0);
    });

    it('creates task_topics before seeding it', async () => {
      const db = await freshImport();
      mockConnection.query.mockResolvedValue(EMPTY);

      await db.getDbConnection();

      const tableIdx = indexOfSql('CREATE TABLE IF NOT EXISTS task_topics');
      const seedIdx = indexOfSql(TOPIC_SEED);
      expect(tableIdx).toBeGreaterThanOrEqual(0);
      expect(seedIdx).toBeGreaterThan(tableIdx);
    });
  });

  // ── query() retry wrapper ─────────────────────────────────────────────────────
  describe('query', () => {
    it('resolves on the first attempt', async () => {
      const db = await freshImport();
      mockConnection.query.mockResolvedValue(SCHEMA_MATCH); // init fast-path
      mockPool.query.mockResolvedValue([[{ id: 1 }], []]);

      const [rows] = await db.query('SELECT * FROM contents');

      expect(rows).toEqual([{ id: 1 }]);
      expect(mockPool.query).toHaveBeenCalledTimes(1);
      expect(mockPool.query).toHaveBeenCalledWith('SELECT * FROM contents', undefined);
    });

    it('retries a transient error then succeeds', async () => {
      const db = await freshImport();
      mockConnection.query.mockResolvedValue(SCHEMA_MATCH);
      mockPool.query
        .mockRejectedValueOnce({ code: 'PROTOCOL_CONNECTION_LOST' })
        .mockResolvedValueOnce([[{ ok: 1 }], []]);

      const [rows] = await db.query('SELECT 1');

      expect(rows).toEqual([{ ok: 1 }]);
      expect(mockPool.query).toHaveBeenCalledTimes(2);
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining('DB transient error'),
        'PROTOCOL_CONNECTION_LOST',
      );
    });

    it('rethrows a non-transient error immediately (no retry)', async () => {
      const db = await freshImport();
      mockConnection.query.mockResolvedValue(SCHEMA_MATCH);
      const err = { code: 'ER_PARSE_ERROR', message: 'bad sql' };
      mockPool.query.mockRejectedValue(err);

      await expect(db.query('SELECT bad')).rejects.toBe(err);
      expect(mockPool.query).toHaveBeenCalledTimes(1);
    });

    it('gives up and rethrows after MAX_ATTEMPTS on a persistent transient error', async () => {
      const db = await freshImport();
      mockConnection.query.mockResolvedValue(SCHEMA_MATCH);
      const err = { code: 'ETIMEDOUT' };
      mockPool.query.mockRejectedValue(err);

      await expect(db.query('SELECT 1')).rejects.toBe(err);
      expect(mockPool.query).toHaveBeenCalledTimes(3);
    });

    it('treats a duplicate-key error on an INSERT RETRY as a (synthetic) success', async () => {
      const db = await freshImport();
      mockConnection.query.mockResolvedValue(SCHEMA_MATCH);
      mockPool.query
        .mockRejectedValueOnce({ code: 'ECONNRESET' }) // attempt 1: transient → retry
        .mockRejectedValueOnce({ code: 'ER_DUP_ENTRY' }); // attempt 2: dup key → treated as ok

      const [result] = await db.query('INSERT INTO products (id) VALUES (?)', ['p1']);

      expect(result).toMatchObject({ affectedRows: 0, insertId: 0, warningStatus: 0 });
      expect(mockPool.query).toHaveBeenCalledTimes(2);
    });

    it('does NOT swallow a duplicate-key error on the FIRST attempt', async () => {
      const db = await freshImport();
      mockConnection.query.mockResolvedValue(SCHEMA_MATCH);
      const dup = { code: 'ER_DUP_ENTRY', message: 'dup' };
      mockPool.query.mockRejectedValue(dup);

      // attempt === 1 so the synthetic-success shortcut does not apply, and
      // ER_DUP_ENTRY is not transient → surfaced immediately.
      await expect(db.query('INSERT INTO products (id) VALUES (?)', ['p1'])).rejects.toBe(dup);
      expect(mockPool.query).toHaveBeenCalledTimes(1);
    });
  });

  // ── pingDb() connectivity probe ───────────────────────────────────────────────
  describe('pingDb', () => {
    it('returns latencyMs on a successful SELECT 1 (no bootstrap)', async () => {
      const db = await freshImport();
      mockPool.query.mockResolvedValue([[{ '1': 1 }], []]);

      const res = await db.pingDb();

      expect(typeof res.latencyMs).toBe('number');
      expect(res.latencyMs).toBeGreaterThanOrEqual(0);
      expect(mockPool.query).toHaveBeenCalledWith('SELECT 1');
      // Probe must NOT trigger the bootstrap.
      expect(mockPool.getConnection).not.toHaveBeenCalled();
    });

    it('absorbs one transient error via a single retry', async () => {
      const db = await freshImport();
      mockPool.query
        .mockRejectedValueOnce({ code: 'ECONNRESET' })
        .mockResolvedValueOnce([[{ '1': 1 }], []]);

      const res = await db.pingDb();

      expect(res).toHaveProperty('latencyMs');
      expect(mockPool.query).toHaveBeenCalledTimes(2);
    });

    it('throws immediately on a non-transient error', async () => {
      const db = await freshImport();
      const err = { code: 'ER_ACCESS_DENIED_ERROR' };
      mockPool.query.mockRejectedValue(err);

      await expect(db.pingDb()).rejects.toBe(err);
      expect(mockPool.query).toHaveBeenCalledTimes(1);
    });

    it('throws after the second attempt on a persistent transient error', async () => {
      const db = await freshImport();
      const err = { code: 'EPIPE' };
      mockPool.query.mockRejectedValue(err);

      await expect(db.pingDb()).rejects.toBe(err);
      expect(mockPool.query).toHaveBeenCalledTimes(2);
    });
  });

  // ── withTransaction ───────────────────────────────────────────────────────────
  describe('withTransaction', () => {
    it('commits and returns the callback result', async () => {
      const db = await freshImport();
      mockConnection.query.mockResolvedValue(SCHEMA_MATCH);

      const result = await db.withTransaction(async (conn) => {
        expect(conn).toBe(mockConnection);
        return 'done';
      });

      expect(result).toBe('done');
      expect(mockConnection.beginTransaction).toHaveBeenCalledTimes(1);
      expect(mockConnection.commit).toHaveBeenCalledTimes(1);
      expect(mockConnection.rollback).not.toHaveBeenCalled();
      expect(mockConnection.release).toHaveBeenCalled();
    });

    it('retries the whole transaction on a transient connection error, then commits', async () => {
      const db = await freshImport();
      mockConnection.query.mockResolvedValue(SCHEMA_MATCH);
      // A stale TiDB socket surfaces on beginTransaction; the second attempt (a
      // fresh connection) succeeds — the save must not spuriously 500.
      mockConnection.beginTransaction
        .mockRejectedValueOnce(
          Object.assign(new Error('lost'), { code: 'PROTOCOL_CONNECTION_LOST' })
        )
        .mockResolvedValue(undefined);
      const fn = vi.fn().mockResolvedValue('ok');

      const result = await db.withTransaction(fn);

      expect(result).toBe('ok');
      expect(mockConnection.beginTransaction).toHaveBeenCalledTimes(2); // retried once
      expect(mockConnection.commit).toHaveBeenCalledTimes(1);
      expect(fn).toHaveBeenCalledTimes(1); // body ran only once (2nd attempt)
      expect(mockConnection.rollback).toHaveBeenCalledTimes(1); // rolled back the failed attempt
    });

    // The database rolled the loser back already; running it again waits for
    // the winner. recomputePaidAmount (invoice → payments) meeting a void
    // (payment → invoice) on one invoice is such a pair.
    it('retries the whole transaction when the database broke a deadlock by rolling it back', async () => {
      const db = await freshImport();
      mockConnection.query.mockResolvedValue(SCHEMA_MATCH);
      const deadlock = Object.assign(new Error('Deadlock found when trying to get lock; try restarting transaction'), {
        code: 'ER_LOCK_DEADLOCK',
        errno: 1213,
      });
      const fn = vi.fn().mockRejectedValueOnce(deadlock).mockResolvedValue('ok');

      const result = await db.withTransaction(fn);

      expect(result).toBe('ok');
      expect(fn).toHaveBeenCalledTimes(2);
      expect(mockConnection.rollback).toHaveBeenCalledTimes(1);
      expect(mockConnection.commit).toHaveBeenCalledTimes(1);
    });

    it('gives up on a deadlock that keeps happening, after the last attempt', async () => {
      const db = await freshImport();
      mockConnection.query.mockResolvedValue(SCHEMA_MATCH);
      const deadlock = Object.assign(new Error('Deadlock'), { code: 'ER_LOCK_DEADLOCK' });
      const fn = vi.fn().mockRejectedValue(deadlock);
      await expect(db.withTransaction(fn)).rejects.toBe(deadlock);
      expect(fn).toHaveBeenCalledTimes(3);
    });

    // A lock WAIT that timed out is not retried: the row is still held, and a
    // retry would only make the admin wait the whole timeout again.
    it('does NOT retry a lock-wait timeout', async () => {
      const db = await freshImport();
      mockConnection.query.mockResolvedValue(SCHEMA_MATCH);
      const timeout = Object.assign(new Error('Lock wait timeout exceeded'), { code: 'ER_LOCK_WAIT_TIMEOUT' });
      const fn = vi.fn().mockRejectedValue(timeout);
      await expect(db.withTransaction(fn)).rejects.toBe(timeout);
      expect(fn).toHaveBeenCalledTimes(1);
    });

    it('does NOT retry a non-transient (business) error — propagates immediately', async () => {
      const db = await freshImport();
      mockConnection.query.mockResolvedValue(SCHEMA_MATCH);
      const conflict = new Error('DocNoConflict'); // no transient .code
      await expect(
        db.withTransaction(async () => {
          throw conflict;
        }),
      ).rejects.toBe(conflict);
      expect(mockConnection.beginTransaction).toHaveBeenCalledTimes(1); // no retry
      expect(mockConnection.rollback).toHaveBeenCalledTimes(1);
    });

    it('rolls back and rethrows when the callback throws', async () => {
      const db = await freshImport();
      mockConnection.query.mockResolvedValue(SCHEMA_MATCH);
      const boom = new Error('boom');

      await expect(
        db.withTransaction(async () => {
          throw boom;
        }),
      ).rejects.toBe(boom);

      expect(mockConnection.rollback).toHaveBeenCalledTimes(1);
      expect(mockConnection.commit).not.toHaveBeenCalled();
      expect(mockConnection.release).toHaveBeenCalled();
    });

    it('swallows a rollback failure and still rethrows the original error', async () => {
      const db = await freshImport();
      mockConnection.query.mockResolvedValue(SCHEMA_MATCH);
      mockConnection.rollback.mockRejectedValueOnce(new Error('rollback failed'));
      const boom = new Error('original');

      await expect(
        db.withTransaction(async () => {
          throw boom;
        }),
      ).rejects.toBe(boom);

      expect(mockConnection.release).toHaveBeenCalled();
    });
  });
});

// ── v57: เซลล์ผู้ดูแล — the salesperson who looks after a company ─────────────
// Nullable (most companies have none yet), no FK: deleting the salesperson
// clears it (salesStore.deleteSalesperson), the way sales_records is loose.
describe("v57 — a company's salesperson", () => {
  it('adds the column, nullable, after the companies table exists', async () => {
    const db = await freshImport();
    mockConnection.query.mockResolvedValue(EMPTY);
    await db.getDbConnection();
    const sql = bootstrapSql().map((s) => s.replace(/\s+/g, ' ').trim());
    const alter = sql.indexOf('ALTER TABLE companies ADD COLUMN IF NOT EXISTS salespersonId VARCHAR(255) DEFAULT NULL');
    const create = sql.findIndex((s) => /CREATE TABLE IF NOT EXISTS companies/.test(s));
    expect(create).toBeGreaterThanOrEqual(0);
    expect(alter).toBeGreaterThan(create);
  });
});

// ── v58: ค่าคอมมิชชั่น — whose commission a customer PO is ─────────────────────
// 'ford' | 'tor', chosen by hand on the PO (the owner, 2026-11-25); NULL until
// chosen. Added after acc_documents exists.
describe("v58 — whose commission a customer PO is", () => {
  it('adds the column, nullable, after the accounting tables exist', async () => {
    const db = await freshImport();
    mockConnection.query.mockResolvedValue(EMPTY);
    await db.getDbConnection();
    const sql = bootstrapSql().map((s) => s.replace(/\s+/g, ' ').trim());
    const alter = sql.indexOf('ALTER TABLE acc_documents ADD COLUMN IF NOT EXISTS commissionOf VARCHAR(10) DEFAULT NULL');
    const create = sql.findIndex((s) => /CREATE TABLE IF NOT EXISTS acc_documents/.test(s));
    expect(create).toBeGreaterThanOrEqual(0);
    expect(alter).toBeGreaterThan(create);
  });
});

// ── v59: the commission rate table — sets by the month they start ─────────────
// Append-only: every save (and every removal) is a row; the newest row of a
// month is that month's set. Read by the month, newest first.
describe("v59 — the commission rate table", () => {
  it('creates acc_commission_rates with the month index — no foreign key', async () => {
    const db = await freshImport();
    mockConnection.query.mockResolvedValue(EMPTY);
    await db.getDbConnection();
    const sql = bootstrapSql().map((s) => s.replace(/\s+/g, ' ').trim());
    const create = sql.find((s) => s.startsWith('CREATE TABLE IF NOT EXISTS acc_commission_rates'));
    expect(create).toBeDefined();
    for (const column of ['id VARCHAR(36) PRIMARY KEY', 'effectiveMonth VARCHAR(7) NOT NULL', 'rulesJson TEXT NOT NULL', 'removed TINYINT(1) NOT NULL DEFAULT 0', 'createdAt VARCHAR(30) NOT NULL', 'createdBy VARCHAR(255) NOT NULL']) {
      expect(create).toContain(column);
    }
    expect(create).toContain('INDEX idx_acr_month (effectiveMonth, createdAt)');
    expect(create).not.toMatch(/FOREIGN KEY/i);
    expect(sql).toContain('CREATE INDEX idx_acr_month ON acc_commission_rates (effectiveMonth, createdAt)');
  });
});

// ── v60: commission paid-out marks ───────────────────────────────────────────
// One row per mark: the amounts LOCKED when it was paid; undone with a reason
// (voidedAt) rather than deleted. Read by PO and by the day it was paid.
describe("v60 — commission paid-out marks", () => {
  it('creates acc_commission_payouts with its two indexes — no foreign key', async () => {
    const db = await freshImport();
    mockConnection.query.mockResolvedValue(EMPTY);
    await db.getDbConnection();
    const sql = bootstrapSql().map((s) => s.replace(/\s+/g, ' ').trim());
    const create = sql.find((s) => s.startsWith('CREATE TABLE IF NOT EXISTS acc_commission_payouts'));
    expect(create).toBeDefined();
    for (const column of [
      'id VARCHAR(36) PRIMARY KEY',
      'salesOrderId VARCHAR(36) NOT NULL',
      'kind VARCHAR(10) NOT NULL',
      'poMonth VARCHAR(7) NOT NULL',
      'profitSatang BIGINT NOT NULL',
      'ladderFromSatang BIGINT DEFAULT NULL',
      'ladderToSatang BIGINT DEFAULT NULL',
      'fordSatang BIGINT NOT NULL',
      'torSatang BIGINT NOT NULL',
      'companySatang BIGINT NOT NULL',
      'rateSetId VARCHAR(36) DEFAULT NULL',
      'paidDate VARCHAR(10) NOT NULL',
      'voidedAt VARCHAR(30) DEFAULT NULL',
    ]) {
      expect(create).toContain(column);
    }
    expect(create).toContain('INDEX idx_acp_so (salesOrderId)');
    expect(create).toContain('INDEX idx_acp_paid (paidDate)');
    expect(create).not.toMatch(/FOREIGN KEY/i);
    expect(sql).toContain('CREATE INDEX idx_acp_so ON acc_commission_payouts (salesOrderId)');
    expect(sql).toContain('CREATE INDEX idx_acp_paid ON acc_commission_payouts (paidDate)');
  });
});

// ── v61: a line's own withholding rate (the owner, 2026-12-08) ───────────────
// A billing note of typed items has each line's หัก ณ ที่จ่าย chosen one by one:
// 0 / 1 / 2 / 3 / 5 (or any rate to 2 decimals). NULL = no rate of its own — every
// invoice and PO line. Added after acc_document_lines exists, and in its CREATE.
describe("v61 — a document line's own withholding rate", () => {
  it('adds the column, nullable DECIMAL(5,2), after the lines table exists — and the fresh CREATE has it too', async () => {
    const db = await freshImport();
    mockConnection.query.mockResolvedValue(EMPTY);
    await db.getDbConnection();
    const sql = bootstrapSql().map((s) => s.replace(/\s+/g, ' ').trim());
    const alter = sql.indexOf('ALTER TABLE acc_document_lines ADD COLUMN IF NOT EXISTS whtPercent DECIMAL(5,2) DEFAULT NULL');
    const create = sql.findIndex((s) => /CREATE TABLE IF NOT EXISTS acc_document_lines/.test(s));
    expect(create).toBeGreaterThanOrEqual(0);
    expect(alter).toBeGreaterThan(create);
    expect(sql[create]).toContain('whtPercent DECIMAL(5,2) DEFAULT NULL');
  });

  it('is purely additive: the only statement touching it is the ADD COLUMN — no UPDATE of existing lines, no DROP', async () => {
    const db = await freshImport();
    mockConnection.query.mockResolvedValue(EMPTY);
    await db.getDbConnection();
    const sql = bootstrapSql().map((s) => s.replace(/\s+/g, ' ').trim());
    const touching = sql.filter((s) => /whtPercent/.test(s) && /acc_document_lines/.test(s) && !/^CREATE TABLE/.test(s));
    expect(touching).toEqual(['ALTER TABLE acc_document_lines ADD COLUMN IF NOT EXISTS whtPercent DECIMAL(5,2) DEFAULT NULL']);
    expect(sql.some((s) => /^UPDATE acc_document_lines/.test(s))).toBe(false);
  });

  it('a database that already has the column (a benign duplicate-column error) goes on to the version stamp', async () => {
    const dupColumn = { code: 'ER_DUP_FIELDNAME', message: 'Duplicate column name' };
    const db = await freshImport();
    mockConnection.query.mockImplementation((sql: string) =>
      /ALTER TABLE acc_document_lines ADD COLUMN IF NOT EXISTS whtPercent/.test(String(sql)) ? Promise.reject(dupColumn) : Promise.resolve(EMPTY),
    );
    await db.getDbConnection();
    expect(mockConnection.query).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO settings'), [SCHEMA_VERSION]);
  });

  it('any other error from the ALTER is not swallowed', async () => {
    const fatal = { code: 'ER_ACCESS_DENIED_ERROR', message: 'denied' };
    const db = await freshImport();
    mockConnection.query.mockImplementation((sql: string) =>
      /ALTER TABLE acc_document_lines ADD COLUMN IF NOT EXISTS whtPercent/.test(String(sql)) ? Promise.reject(fatal) : Promise.resolve(EMPTY),
    );
    await expect(db.getDbConnection()).rejects.toBe(fatal);
  });

  it('is stamped after the ALTER — and a database already at 60 runs the migration (the fast path is only for >= the current version)', async () => {
    const db = await freshImport();
    mockConnection.query.mockResolvedValue(EMPTY);
    await db.getDbConnection();
    const alterAt = indexOfSql('ALTER TABLE acc_document_lines ADD COLUMN IF NOT EXISTS whtPercent');
    const stampAt = mockConnection.query.mock.calls.findIndex((c) => Array.isArray(c[1]) && c[1][0] === SCHEMA_VERSION);
    expect(alterAt).toBeGreaterThanOrEqual(0);
    expect(stampAt).toBeGreaterThan(alterAt);

    // At 60 the version SELECT answers 60 — below the current version, so the whole DDL (this ALTER included) runs.
    mockConnection.query.mockClear();
    const db60 = await freshImport();
    mockConnection.query.mockImplementation((sql: string) =>
      /FROM settings WHERE name = 'schema_version'/.test(String(sql)) ? Promise.resolve([[{ value: '60' }], []]) : Promise.resolve(EMPTY),
    );
    await db60.getDbConnection();
    expect(indexOfSql('ALTER TABLE acc_document_lines ADD COLUMN IF NOT EXISTS whtPercent')).toBeGreaterThanOrEqual(0);

    // At the current version the fast path is taken: nothing is altered.
    mockConnection.query.mockClear();
    const dbNow = await freshImport();
    mockConnection.query.mockResolvedValue(SCHEMA_MATCH);
    await dbNow.getDbConnection();
    expect(indexOfSql('ALTER TABLE acc_document_lines')).toBe(-1);
  });
});

// ── v62: a line's own description, printed under its name (the owner, 2026-12-10) ─────
// The owner's FlowAccount sample prints a second line under each item's name ("เครื่อง Thickness" / "0.001
// ความละเอียด"). It is a column of its own — the name (used for the dashboard sale, the machine register and the
// lists) stays as it is. Added after acc_document_lines exists, and in its CREATE.
describe("v62 — a document line's description", () => {
  const COLUMN = "description VARCHAR(1000) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT ''";
  const ALTER = `ALTER TABLE acc_document_lines ADD COLUMN IF NOT EXISTS ${COLUMN}`;

  it("adds the column — VARCHAR(1000), NOT NULL, empty by default, in the name's charset — after the lines table exists and after the v61 ALTER; the fresh CREATE has it too", async () => {
    const db = await freshImport();
    mockConnection.query.mockResolvedValue(EMPTY);
    await db.getDbConnection();
    const sql = bootstrapSql().map((s) => s.replace(/\s+/g, ' ').trim());
    const alter = sql.indexOf(ALTER);
    const create = sql.findIndex((s) => /CREATE TABLE IF NOT EXISTS acc_document_lines/.test(s));
    const v61 = sql.indexOf('ALTER TABLE acc_document_lines ADD COLUMN IF NOT EXISTS whtPercent DECIMAL(5,2) DEFAULT NULL');
    expect(create).toBeGreaterThanOrEqual(0);
    expect(alter).toBeGreaterThan(create);
    expect(alter).toBeGreaterThan(v61);
    expect(sql[create]).toContain(COLUMN);
  });

  it('is purely additive: the only statement touching it is the ADD COLUMN — no UPDATE of existing lines, no DROP', async () => {
    const db = await freshImport();
    mockConnection.query.mockResolvedValue(EMPTY);
    await db.getDbConnection();
    const sql = bootstrapSql().map((s) => s.replace(/\s+/g, ' ').trim());
    const touching = sql.filter((s) => /\bdescription\b/.test(s) && /acc_document_lines/.test(s) && !/^CREATE TABLE/.test(s));
    expect(touching).toEqual([ALTER]);
    expect(sql.some((s) => /^UPDATE acc_document_lines/.test(s))).toBe(false);
  });

  it('a database that already has the column (a benign duplicate-column error) goes on to the version stamp', async () => {
    const dupColumn = { code: 'ER_DUP_FIELDNAME', message: 'Duplicate column name' };
    const db = await freshImport();
    mockConnection.query.mockImplementation((sql: string) =>
      /ALTER TABLE acc_document_lines ADD COLUMN IF NOT EXISTS description/.test(String(sql)) ? Promise.reject(dupColumn) : Promise.resolve(EMPTY),
    );
    await db.getDbConnection();
    expect(mockConnection.query).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO settings'), [SCHEMA_VERSION]);
  });

  it('any other error from the ALTER is not swallowed', async () => {
    const fatal = { code: 'ER_ACCESS_DENIED_ERROR', message: 'denied' };
    const db = await freshImport();
    mockConnection.query.mockImplementation((sql: string) =>
      /ALTER TABLE acc_document_lines ADD COLUMN IF NOT EXISTS description/.test(String(sql)) ? Promise.reject(fatal) : Promise.resolve(EMPTY),
    );
    await expect(db.getDbConnection()).rejects.toBe(fatal);
  });

  it('is stamped after the ALTER — and a database already at 61 runs the migration (the fast path is only for >= the current version)', async () => {
    expect(Number(SCHEMA_VERSION)).toBeGreaterThanOrEqual(62);
    const db = await freshImport();
    mockConnection.query.mockResolvedValue(EMPTY);
    await db.getDbConnection();
    const alterAt = indexOfSql('ALTER TABLE acc_document_lines ADD COLUMN IF NOT EXISTS description');
    const stampAt = mockConnection.query.mock.calls.findIndex((c) => Array.isArray(c[1]) && c[1][0] === SCHEMA_VERSION);
    expect(alterAt).toBeGreaterThanOrEqual(0);
    expect(stampAt).toBeGreaterThan(alterAt);

    // At 61 the version SELECT answers 61 — below 62, so the whole DDL (this ALTER included) runs.
    mockConnection.query.mockClear();
    const db61 = await freshImport();
    mockConnection.query.mockImplementation((sql: string) =>
      /FROM settings WHERE name = 'schema_version'/.test(String(sql)) ? Promise.resolve([[{ value: '61' }], []]) : Promise.resolve(EMPTY),
    );
    await db61.getDbConnection();
    expect(indexOfSql('ALTER TABLE acc_document_lines ADD COLUMN IF NOT EXISTS description')).toBeGreaterThanOrEqual(0);

    // At the current version the fast path is taken: nothing is altered.
    mockConnection.query.mockClear();
    const dbNow = await freshImport();
    mockConnection.query.mockResolvedValue(SCHEMA_MATCH);
    await dbNow.getDbConnection();
    expect(indexOfSql('ALTER TABLE acc_document_lines')).toBe(-1);
  });
});

// ── v63: a document's own หมายเหตุ, printed under a credit note's reason (the owner, 2026-12-12) ─────
// The owner's FlowAccount credit-note sample prints "สาเหตุ: <the reason>", a blank line, then a separate free note.
// `note` stays the reason; `remark` is the free note — a column of its own on acc_documents ('' = none), which the
// debit note will use too. Added after acc_documents exists, and in its CREATE.
describe("v63 — a document's หมายเหตุ", () => {
  const COLUMN = "remark VARCHAR(1000) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT ''";
  const ALTER = `ALTER TABLE acc_documents ADD COLUMN IF NOT EXISTS ${COLUMN}`;

  it("adds the column — VARCHAR(1000), NOT NULL, empty by default, in the name's charset — after the documents table exists and after the v62 ALTER; the fresh CREATE has it too", async () => {
    const db = await freshImport();
    mockConnection.query.mockResolvedValue(EMPTY);
    await db.getDbConnection();
    const sql = bootstrapSql().map((s) => s.replace(/\s+/g, ' ').trim());
    const alter = sql.indexOf(ALTER);
    const create = sql.findIndex((s) => /CREATE TABLE IF NOT EXISTS acc_documents \(/.test(s));
    const v62 = sql.indexOf("ALTER TABLE acc_document_lines ADD COLUMN IF NOT EXISTS description VARCHAR(1000) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT ''");
    expect(create).toBeGreaterThanOrEqual(0);
    expect(v62).toBeGreaterThan(create);
    expect(alter).toBeGreaterThan(create);
    expect(alter).toBeGreaterThan(v62);
    expect(sql[create]).toContain(COLUMN);
  });

  it('is purely additive: the only statement touching it is the ADD COLUMN — no UPDATE of existing documents, no DROP', async () => {
    const db = await freshImport();
    mockConnection.query.mockResolvedValue(EMPTY);
    await db.getDbConnection();
    const sql = bootstrapSql().map((s) => s.replace(/\s+/g, ' ').trim());
    const touching = sql.filter((s) => /\bremark\b/.test(s) && /acc_documents/.test(s) && !/^CREATE TABLE/.test(s));
    expect(touching).toEqual([ALTER]);
    expect(sql.some((s) => /^UPDATE acc_documents SET remark/.test(s))).toBe(false);
    expect(sql.some((s) => /^ALTER TABLE acc_documents DROP/.test(s))).toBe(false);
  });

  it('a database that already has the column (a benign duplicate-column error) goes on to the version stamp', async () => {
    const dupColumn = { code: 'ER_DUP_FIELDNAME', message: 'Duplicate column name' };
    const db = await freshImport();
    mockConnection.query.mockImplementation((sql: string) =>
      /ALTER TABLE acc_documents ADD COLUMN IF NOT EXISTS remark/.test(String(sql)) ? Promise.reject(dupColumn) : Promise.resolve(EMPTY),
    );
    await db.getDbConnection();
    expect(mockConnection.query).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO settings'), [SCHEMA_VERSION]);
  });

  it('any other error from the ALTER is not swallowed', async () => {
    const fatal = { code: 'ER_ACCESS_DENIED_ERROR', message: 'denied' };
    const db = await freshImport();
    mockConnection.query.mockImplementation((sql: string) =>
      /ALTER TABLE acc_documents ADD COLUMN IF NOT EXISTS remark/.test(String(sql)) ? Promise.reject(fatal) : Promise.resolve(EMPTY),
    );
    await expect(db.getDbConnection()).rejects.toBe(fatal);
  });

  it('is stamped after the ALTER — and a database already at 62 runs the migration (the fast path is only for >= the current version)', async () => {
    expect(Number(SCHEMA_VERSION)).toBeGreaterThanOrEqual(63);
    const db = await freshImport();
    mockConnection.query.mockResolvedValue(EMPTY);
    await db.getDbConnection();
    const alterAt = indexOfSql('ALTER TABLE acc_documents ADD COLUMN IF NOT EXISTS remark');
    const stampAt = mockConnection.query.mock.calls.findIndex((c) => Array.isArray(c[1]) && c[1][0] === SCHEMA_VERSION);
    expect(alterAt).toBeGreaterThanOrEqual(0);
    expect(stampAt).toBeGreaterThan(alterAt);

    // At 62 the version SELECT answers 62 — below 63, so the whole DDL (this ALTER included) runs.
    mockConnection.query.mockClear();
    const db62 = await freshImport();
    mockConnection.query.mockImplementation((sql: string) =>
      /FROM settings WHERE name = 'schema_version'/.test(String(sql)) ? Promise.resolve([[{ value: '62' }], []]) : Promise.resolve(EMPTY),
    );
    await db62.getDbConnection();
    expect(indexOfSql('ALTER TABLE acc_documents ADD COLUMN IF NOT EXISTS remark')).toBeGreaterThanOrEqual(0);

    // At the current version the fast path is taken: nothing is altered.
    mockConnection.query.mockClear();
    const dbNow = await freshImport();
    mockConnection.query.mockResolvedValue(SCHEMA_MATCH);
    await dbNow.getDbConnection();
    expect(indexOfSql('ALTER TABLE acc_documents')).toBe(-1);
  });
});

// ── v64: what an invoice's debit notes added to it (the owner, 2026-12-11) ─────
// The debit note (ใบเพิ่มหนี้) adds to the ORIGINAL invoice, so the invoice keeps what its issued debit notes added —
// VAT included, and the VAT of it — a cache with one writer (recomputeDebitedTx), re-summed like creditedSatang (v54).
// ALTERs only, added after acc_documents exists and after the v63 ALTER; they also run on a fresh database.
describe("v64 — what an invoice's debit notes added to it", () => {
  const TOTAL = 'ALTER TABLE acc_documents ADD COLUMN IF NOT EXISTS debitedSatang BIGINT NOT NULL DEFAULT 0';
  const VAT = 'ALTER TABLE acc_documents ADD COLUMN IF NOT EXISTS debitedVatSatang BIGINT NOT NULL DEFAULT 0';

  it('adds both columns — BIGINT, NOT NULL, 0 by default — after the documents table exists and after the v63 ALTER', async () => {
    const db = await freshImport();
    mockConnection.query.mockResolvedValue(EMPTY);
    await db.getDbConnection();
    const sql = bootstrapSql().map((s) => s.replace(/\s+/g, ' ').trim());
    const create = sql.findIndex((s) => /CREATE TABLE IF NOT EXISTS acc_documents \(/.test(s));
    const v63 = sql.findIndex((s) => /^ALTER TABLE acc_documents ADD COLUMN IF NOT EXISTS remark /.test(s));
    const total = sql.indexOf(TOTAL);
    const vat = sql.indexOf(VAT);
    expect(create).toBeGreaterThanOrEqual(0);
    expect(v63).toBeGreaterThan(create);
    expect(total).toBeGreaterThan(v63);
    expect(vat).toBeGreaterThan(total);
    // ALTERs only (like v54's creditedSatang): the fresh CREATE does not carry them.
    expect(sql[create]).not.toContain('debitedSatang');
  });

  it('is purely additive: the only statements touching them are the two ADD COLUMNs — no UPDATE of existing documents, no DROP', async () => {
    const db = await freshImport();
    mockConnection.query.mockResolvedValue(EMPTY);
    await db.getDbConnection();
    const sql = bootstrapSql().map((s) => s.replace(/\s+/g, ' ').trim());
    const touching = sql.filter((s) => /\bdebited(Vat)?Satang\b/.test(s));
    expect(touching).toEqual([TOTAL, VAT]);
    expect(sql.some((s) => /^UPDATE acc_documents SET debited/.test(s))).toBe(false);
    expect(sql.some((s) => /^ALTER TABLE acc_documents DROP/.test(s))).toBe(false);
  });

  it('a database that already has the columns (a benign duplicate-column error) goes on to the version stamp', async () => {
    const dupColumn = { code: 'ER_DUP_FIELDNAME', message: 'Duplicate column name' };
    const db = await freshImport();
    mockConnection.query.mockImplementation((sql: string) =>
      /ALTER TABLE acc_documents ADD COLUMN IF NOT EXISTS debited/.test(String(sql)) ? Promise.reject(dupColumn) : Promise.resolve(EMPTY),
    );
    await db.getDbConnection();
    expect(mockConnection.query).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO settings'), [SCHEMA_VERSION]);
  });

  it('any other error from an ALTER is not swallowed', async () => {
    const fatal = { code: 'ER_ACCESS_DENIED_ERROR', message: 'denied' };
    for (const column of ['debitedSatang', 'debitedVatSatang']) {
      const db = await freshImport();
      mockConnection.query.mockImplementation((sql: string) =>
        new RegExp(`ALTER TABLE acc_documents ADD COLUMN IF NOT EXISTS ${column}\\b`).test(String(sql)) ? Promise.reject(fatal) : Promise.resolve(EMPTY),
      );
      await expect(db.getDbConnection(), column).rejects.toBe(fatal);
    }
  });

  it('is stamped after the ALTERs — and a database already at 63 runs the migration (the fast path is only for >= the current version)', async () => {
    expect(Number(SCHEMA_VERSION)).toBeGreaterThanOrEqual(64);
    const db = await freshImport();
    mockConnection.query.mockResolvedValue(EMPTY);
    await db.getDbConnection();
    const alterAt = indexOfSql('ALTER TABLE acc_documents ADD COLUMN IF NOT EXISTS debitedVatSatang');
    const stampAt = mockConnection.query.mock.calls.findIndex((c) => Array.isArray(c[1]) && c[1][0] === SCHEMA_VERSION);
    expect(alterAt).toBeGreaterThanOrEqual(0);
    expect(stampAt).toBeGreaterThan(alterAt);

    // At 63 the version SELECT answers 63 — below 64, so the whole DDL (these ALTERs included) runs.
    mockConnection.query.mockClear();
    const db63 = await freshImport();
    mockConnection.query.mockImplementation((sql: string) =>
      /FROM settings WHERE name = 'schema_version'/.test(String(sql)) ? Promise.resolve([[{ value: '63' }], []]) : Promise.resolve(EMPTY),
    );
    await db63.getDbConnection();
    expect(indexOfSql('ALTER TABLE acc_documents ADD COLUMN IF NOT EXISTS debitedSatang')).toBeGreaterThanOrEqual(0);
    expect(indexOfSql('ALTER TABLE acc_documents ADD COLUMN IF NOT EXISTS debitedVatSatang')).toBeGreaterThanOrEqual(0);

    // At the current version the fast path is taken: nothing is altered.
    mockConnection.query.mockClear();
    const dbNow = await freshImport();
    mockConnection.query.mockResolvedValue(SCHEMA_MATCH);
    await dbNow.getDbConnection();
    expect(indexOfSql('ALTER TABLE acc_documents')).toBe(-1);
  });
});

// ── v65: a salesperson's signature picture (the owner, 2026-12-13) ─────────────
// The address of a picture in samples/mycom/signatures, printed on the quotation (step 5.2); NULL = none. A column
// on salespeople, added by an ALTER only — the CREATE TABLE itself is unchanged, so a fresh database gets it the
// same way an existing one does. Not in PLAIN_TEXT_COLUMNS: it is an address, validated by shape, never entity-escaped.
describe("v65 — a salesperson's signature picture", () => {
  const ALTER = 'ALTER TABLE salespeople ADD COLUMN IF NOT EXISTS signatureUrl VARCHAR(1000) DEFAULT NULL';

  it('adds the column — VARCHAR(1000), NULL by default — after the salespeople table exists and after the v64 ALTERs', async () => {
    const db = await freshImport();
    mockConnection.query.mockResolvedValue(EMPTY);
    await db.getDbConnection();
    const sql = bootstrapSql().map((s) => s.replace(/\s+/g, ' ').trim());
    const create = sql.findIndex((s) => /CREATE TABLE IF NOT EXISTS salespeople \(/.test(s));
    const alter = sql.indexOf(ALTER);
    const v64 = sql.indexOf('ALTER TABLE acc_documents ADD COLUMN IF NOT EXISTS debitedVatSatang BIGINT NOT NULL DEFAULT 0');
    expect(create).toBeGreaterThanOrEqual(0);
    expect(v64).toBeGreaterThan(create);
    expect(alter).toBeGreaterThan(create);
    expect(alter).toBeGreaterThan(v64);
  });

  it('is a separate ALTER: the CREATE TABLE salespeople does not carry the column', async () => {
    const db = await freshImport();
    mockConnection.query.mockResolvedValue(EMPTY);
    await db.getDbConnection();
    const create = bootstrapSql().find((s) => /CREATE TABLE IF NOT EXISTS salespeople \(/.test(s))!;
    expect(create).toBeDefined();
    expect(create).not.toContain('signatureUrl');
  });

  it('is purely additive: the only statement touching it is the ADD COLUMN — no UPDATE of existing salespeople, no DROP', async () => {
    const db = await freshImport();
    mockConnection.query.mockResolvedValue(EMPTY);
    await db.getDbConnection();
    const sql = bootstrapSql().map((s) => s.replace(/\s+/g, ' ').trim());
    // (acc_documents has a signatureUrl of its own since v68 — a document's copy of the picture; see the v68 tests.)
    const touching = sql.filter((s) => /\bsignatureUrl\b/.test(s) && !/\bacc_documents\b/.test(s));
    expect(touching).toEqual([ALTER]);
    expect(sql.some((s) => /^UPDATE salespeople/.test(s))).toBe(false);
    expect(sql.some((s) => /^ALTER TABLE salespeople DROP/.test(s))).toBe(false);
  });

  it('is not a plain-text column: the v44 entity decode never touches an address', async () => {
    const db = await freshImport();
    expect(db.PLAIN_TEXT_COLUMNS.salespeople).toBeDefined(); // the table's typed text IS decoded…
    expect(db.PLAIN_TEXT_COLUMNS.salespeople).not.toContain('signatureUrl'); // …but never an address
  });

  it('a database that already has the column (a benign duplicate-column error) goes on to the version stamp', async () => {
    const dupColumn = { code: 'ER_DUP_FIELDNAME', message: 'Duplicate column name' };
    const db = await freshImport();
    mockConnection.query.mockImplementation((sql: string) =>
      /ALTER TABLE salespeople ADD COLUMN IF NOT EXISTS signatureUrl/.test(String(sql)) ? Promise.reject(dupColumn) : Promise.resolve(EMPTY),
    );
    await db.getDbConnection();
    expect(mockConnection.query).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO settings'), [SCHEMA_VERSION]);
  });

  it('any other error from the ALTER is not swallowed — and the version is not stamped', async () => {
    const fatal = { code: 'ER_ACCESS_DENIED_ERROR', message: 'denied' };
    const db = await freshImport();
    mockConnection.query.mockImplementation((sql: string) =>
      /ALTER TABLE salespeople ADD COLUMN IF NOT EXISTS signatureUrl/.test(String(sql)) ? Promise.reject(fatal) : Promise.resolve(EMPTY),
    );
    await expect(db.getDbConnection()).rejects.toBe(fatal);
    expect(mockConnection.query).not.toHaveBeenCalledWith(expect.stringContaining('INSERT INTO settings'), [SCHEMA_VERSION]);
  });

  it('is stamped after the ALTER — and a database already at 64 runs the migration (the fast path is only for >= the current version)', async () => {
    expect(Number(SCHEMA_VERSION)).toBeGreaterThanOrEqual(65);
    const db = await freshImport();
    mockConnection.query.mockResolvedValue(EMPTY);
    await db.getDbConnection();
    const alterAt = indexOfSql(ALTER);
    const stampAt = mockConnection.query.mock.calls.findIndex((c) => Array.isArray(c[1]) && c[1][0] === SCHEMA_VERSION);
    expect(alterAt).toBeGreaterThanOrEqual(0);
    expect(stampAt).toBeGreaterThan(alterAt);

    // At 64 the version SELECT answers 64 — below 65, so the whole DDL (this ALTER included) runs.
    mockConnection.query.mockClear();
    const db64 = await freshImport();
    mockConnection.query.mockImplementation((sql: string) =>
      /FROM settings WHERE name = 'schema_version'/.test(String(sql)) ? Promise.resolve([[{ value: '64' }], []]) : Promise.resolve(EMPTY),
    );
    await db64.getDbConnection();
    expect(indexOfSql(ALTER)).toBeGreaterThanOrEqual(0);

    // At the current version the fast path is taken: nothing is altered.
    mockConnection.query.mockClear();
    const dbNow = await freshImport();
    mockConnection.query.mockResolvedValue(SCHEMA_MATCH);
    await dbNow.getDbConnection();
    expect(indexOfSql('ALTER TABLE salespeople')).toBe(-1);
  });
});

// ── v66: who has been told about the 6-year delete (Q7.2) ────────────────────
// A new table, created with its indexes in the one CREATE TABLE IF NOT EXISTS — so a fresh database and an
// existing one get it the same way, and re-running it is harmless.
describe('v66 — acc_retention_notices', () => {
  const CREATE = 'CREATE TABLE IF NOT EXISTS acc_retention_notices';

  it('is created before the version is stamped, and nothing else about the existing tables changes with it', async () => {
    expect(Number(SCHEMA_VERSION)).toBeGreaterThanOrEqual(66);
    const db = await freshImport();
    mockConnection.query.mockResolvedValue(EMPTY);
    await db.getDbConnection();
    const createAt = indexOfSql(CREATE);
    const stampAt = mockConnection.query.mock.calls.findIndex((c) => Array.isArray(c[1]) && c[1][0] === SCHEMA_VERSION);
    expect(createAt).toBeGreaterThanOrEqual(0);
    expect(stampAt).toBeGreaterThan(createAt);
    // Only that table: no ALTER, UPDATE or DROP mentions it, and it is never written to by the bootstrap.
    const touching = bootstrapSql().map((s) => s.replace(/\s+/g, ' ').trim()).filter((s) => /acc_retention_notices/.test(s));
    expect(touching).toHaveLength(1);
    expect(touching[0].startsWith(CREATE)).toBe(true);
  });

  it('a database already at 65 runs the migration; at the current version the fast path creates nothing', async () => {
    const db65 = await freshImport();
    mockConnection.query.mockImplementation((sql: string) =>
      /FROM settings WHERE name = 'schema_version'/.test(String(sql)) ? Promise.resolve([[{ value: '65' }], []]) : Promise.resolve(EMPTY),
    );
    await db65.getDbConnection();
    expect(indexOfSql(CREATE)).toBeGreaterThanOrEqual(0);

    mockConnection.query.mockClear();
    const dbNow = await freshImport();
    mockConnection.query.mockResolvedValue(SCHEMA_MATCH);
    await dbNow.getDbConnection();
    expect(indexOfSql(CREATE)).toBe(-1);
  });

  it('a real failure of the CREATE is not swallowed — and the version is not stamped', async () => {
    const fatal = { code: 'ER_ACCESS_DENIED_ERROR', message: 'denied' };
    const db = await freshImport();
    mockConnection.query.mockImplementation((sql: string) =>
      new RegExp(CREATE).test(String(sql)) ? Promise.reject(fatal) : Promise.resolve(EMPTY),
    );
    await expect(db.getDbConnection()).rejects.toBe(fatal);
    expect(mockConnection.query).not.toHaveBeenCalledWith(expect.stringContaining('INSERT INTO settings'), [SCHEMA_VERSION]);
  });
});

// ── v67: "ลูกค้าไม่มีเลขผู้เสียภาษี" — the tick that lets a document through without the customer's tax id ──
// The owner (2026-12-15): every accounting document carries the customer's tax id; a customer that has none (a private
// person, a foreign company) is ticked instead. A flag on acc_documents, 0 on every row until someone ticks it — added
// after the table exists (an ALTER, so an existing database gets it) and in its CREATE (so a fresh one has it at once).
describe('v67 — the customer has no tax id', () => {
  const COLUMN = 'buyerNoTaxId TINYINT(1) NOT NULL DEFAULT 0';
  const ALTER = `ALTER TABLE acc_documents ADD COLUMN IF NOT EXISTS ${COLUMN}`;

  it('adds the column — TINYINT(1), NOT NULL, 0 by default — after the documents table exists and after the v66 table; the fresh CREATE has it too', async () => {
    const db = await freshImport();
    mockConnection.query.mockResolvedValue(EMPTY);
    await db.getDbConnection();
    const sql = bootstrapSql().map((s) => s.replace(/\s+/g, ' ').trim());
    const create = sql.findIndex((s) => /CREATE TABLE IF NOT EXISTS acc_documents \(/.test(s));
    const v66 = sql.findIndex((s) => s.startsWith('CREATE TABLE IF NOT EXISTS acc_retention_notices'));
    const alter = sql.indexOf(ALTER);
    expect(create).toBeGreaterThanOrEqual(0);
    expect(v66).toBeGreaterThan(create);
    expect(alter).toBeGreaterThan(v66);
    expect(sql[create]).toContain(COLUMN);
  });

  it('is purely additive: the only statement touching it is the ADD COLUMN — no UPDATE of existing documents, no DROP', async () => {
    const db = await freshImport();
    mockConnection.query.mockResolvedValue(EMPTY);
    await db.getDbConnection();
    const sql = bootstrapSql().map((s) => s.replace(/\s+/g, ' ').trim());
    const touching = sql.filter((s) => /\bbuyerNoTaxId\b/.test(s) && !/^CREATE TABLE/.test(s));
    expect(touching).toEqual([ALTER]);
    expect(sql.some((s) => /^UPDATE acc_documents SET buyerNoTaxId/.test(s))).toBe(false);
    expect(sql.some((s) => /^ALTER TABLE acc_documents DROP/.test(s))).toBe(false);
  });

  it('a database that already has the column (a benign duplicate-column error) goes on to the version stamp', async () => {
    const dupColumn = { code: 'ER_DUP_FIELDNAME', message: 'Duplicate column name' };
    const db = await freshImport();
    mockConnection.query.mockImplementation((sql: string) =>
      /ALTER TABLE acc_documents ADD COLUMN IF NOT EXISTS buyerNoTaxId/.test(String(sql)) ? Promise.reject(dupColumn) : Promise.resolve(EMPTY),
    );
    await db.getDbConnection();
    expect(mockConnection.query).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO settings'), [SCHEMA_VERSION]);
  });

  it('any other error from the ALTER is not swallowed — and the version is not stamped', async () => {
    const fatal = { code: 'ER_ACCESS_DENIED_ERROR', message: 'denied' };
    const db = await freshImport();
    mockConnection.query.mockImplementation((sql: string) =>
      /ALTER TABLE acc_documents ADD COLUMN IF NOT EXISTS buyerNoTaxId/.test(String(sql)) ? Promise.reject(fatal) : Promise.resolve(EMPTY),
    );
    await expect(db.getDbConnection()).rejects.toBe(fatal);
    expect(mockConnection.query).not.toHaveBeenCalledWith(expect.stringContaining('INSERT INTO settings'), [SCHEMA_VERSION]);
  });

  it('is stamped after the ALTER — and a database already at 66 runs the migration (the fast path is only for >= the current version)', async () => {
    expect(Number(SCHEMA_VERSION)).toBeGreaterThanOrEqual(67);
    const db = await freshImport();
    mockConnection.query.mockResolvedValue(EMPTY);
    await db.getDbConnection();
    const alterAt = indexOfSql('ALTER TABLE acc_documents ADD COLUMN IF NOT EXISTS buyerNoTaxId');
    const stampAt = mockConnection.query.mock.calls.findIndex((c) => Array.isArray(c[1]) && c[1][0] === SCHEMA_VERSION);
    expect(alterAt).toBeGreaterThanOrEqual(0);
    expect(stampAt).toBeGreaterThan(alterAt);

    // At 66 the version SELECT answers 66 — below 67, so the whole DDL (this ALTER included) runs.
    mockConnection.query.mockClear();
    const db66 = await freshImport();
    mockConnection.query.mockImplementation((sql: string) =>
      /FROM settings WHERE name = 'schema_version'/.test(String(sql)) ? Promise.resolve([[{ value: '66' }], []]) : Promise.resolve(EMPTY),
    );
    await db66.getDbConnection();
    expect(indexOfSql('ALTER TABLE acc_documents ADD COLUMN IF NOT EXISTS buyerNoTaxId')).toBeGreaterThanOrEqual(0);

    // At the current version the fast path is taken: nothing is altered.
    mockConnection.query.mockClear();
    const dbNow = await freshImport();
    mockConnection.query.mockResolvedValue(SCHEMA_MATCH);
    await dbNow.getDbConnection();
    expect(indexOfSql('ALTER TABLE acc_documents')).toBe(-1);
  });
});

// ── v68: our side's signature picture + date on every accounting paper ───────
// The owner (2026-12-16): on the document's own page someone picks, from the salespeople, whose signature picture
// prints over OUR sign line, and optionally a date beside it. Four nullable columns on acc_documents — NULL until
// someone picks — added after the table exists (ALTERs, so an existing database gets them) and in its CREATE (so a
// fresh one has them at once). `signatureUrl` is a SNAPSHOT of the picture's address when picked.
describe('v68 — our side signature picture and date on the accounting papers', () => {
  const COLUMNS = [
    'signerId VARCHAR(255) DEFAULT NULL',
    'signerName VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL',
    'signatureUrl VARCHAR(1000) DEFAULT NULL',
    'signDate VARCHAR(10) DEFAULT NULL',
  ];
  const ALTERS = COLUMNS.map((c) => `ALTER TABLE acc_documents ADD COLUMN IF NOT EXISTS ${c}`);
  const normalised = () => bootstrapSql().map((s) => s.replace(/\s+/g, ' ').trim());

  it('adds the four columns — all nullable, NULL by default — after the documents table and after the v67 ALTER; the fresh CREATE has them too', async () => {
    const db = await freshImport();
    mockConnection.query.mockResolvedValue(EMPTY);
    await db.getDbConnection();
    const sql = normalised();
    const create = sql.findIndex((s) => /CREATE TABLE IF NOT EXISTS acc_documents \(/.test(s));
    const v67 = sql.indexOf('ALTER TABLE acc_documents ADD COLUMN IF NOT EXISTS buyerNoTaxId TINYINT(1) NOT NULL DEFAULT 0');
    expect(create).toBeGreaterThanOrEqual(0);
    expect(v67).toBeGreaterThan(create);
    for (const alter of ALTERS) expect(sql.indexOf(alter), alter).toBeGreaterThan(v67);
    // The name is Thai text — the same character set and collation as the table's other Thai columns (buyerName …).
    expect(sql[create]).toContain('buyerName VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL');
    for (const column of COLUMNS) expect(sql[create], column).toContain(column);
  });

  it('is purely additive: the only statements touching them are the four ADD COLUMNs — no UPDATE of existing documents, no DROP, no index', async () => {
    const db = await freshImport();
    mockConnection.query.mockResolvedValue(EMPTY);
    await db.getDbConnection();
    const sql = normalised();
    const touching = sql.filter((s) => /ALTER TABLE acc_documents ADD COLUMN IF NOT EXISTS (signerId|signerName|signatureUrl|signDate)\b/.test(s));
    expect(touching).toEqual(ALTERS);
    // Nothing else of acc_documents mentions them besides its CREATE TABLE.
    const others = sql.filter((s) => /\b(signerId|signerName|signDate)\b/.test(s) && !/^CREATE TABLE/.test(s) && !ALTERS.includes(s));
    expect(others).toEqual([]);
    expect(sql.some((s) => /^UPDATE acc_documents SET (signerId|signerName|signatureUrl|signDate)/.test(s))).toBe(false);
    expect(sql.some((s) => /^ALTER TABLE acc_documents DROP/.test(s))).toBe(false);
    expect(sql.some((s) => /^CREATE (UNIQUE )?INDEX .* ON acc_documents \([^)]*(signerId|signatureUrl|signDate)/.test(s))).toBe(false);
  });

  it('a database that already has a column (a benign duplicate-column error) goes on to the version stamp', async () => {
    const dupColumn = { code: 'ER_DUP_FIELDNAME', message: 'Duplicate column name' };
    const db = await freshImport();
    mockConnection.query.mockImplementation((sql: string) =>
      /ALTER TABLE acc_documents ADD COLUMN IF NOT EXISTS (signerId|signerName|signatureUrl|signDate)/.test(String(sql))
        ? Promise.reject(dupColumn)
        : Promise.resolve(EMPTY),
    );
    await db.getDbConnection();
    expect(mockConnection.query).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO settings'), [SCHEMA_VERSION]);
  });

  it('any other error from one of the ALTERs is not swallowed — and the version is not stamped', async () => {
    const fatal = { code: 'ER_ACCESS_DENIED_ERROR', message: 'denied' };
    for (const column of ['signerId', 'signerName', 'signatureUrl', 'signDate']) {
      mockConnection.query.mockReset();
      const db = await freshImport();
      mockConnection.query.mockImplementation((sql: string) =>
        new RegExp(`ALTER TABLE acc_documents ADD COLUMN IF NOT EXISTS ${column}\\b`).test(String(sql)) ? Promise.reject(fatal) : Promise.resolve(EMPTY),
      );
      await expect(db.getDbConnection(), column).rejects.toBe(fatal);
      expect(mockConnection.query).not.toHaveBeenCalledWith(expect.stringContaining('INSERT INTO settings'), [SCHEMA_VERSION]);
    }
  });

  it('is stamped after the ALTERs — and a database already at 67 runs the migration (the fast path is only for >= the current version)', async () => {
    expect(Number(SCHEMA_VERSION)).toBeGreaterThanOrEqual(68);
    const db = await freshImport();
    mockConnection.query.mockResolvedValue(EMPTY);
    await db.getDbConnection();
    const stampAt = mockConnection.query.mock.calls.findIndex((c) => Array.isArray(c[1]) && c[1][0] === SCHEMA_VERSION);
    for (const alter of ALTERS) {
      const at = indexOfSql(alter);
      expect(at, alter).toBeGreaterThanOrEqual(0);
      expect(stampAt).toBeGreaterThan(at);
    }

    // At 67 the version SELECT answers 67 — below 68, so the whole DDL (these ALTERs included) runs.
    mockConnection.query.mockClear();
    const db67 = await freshImport();
    mockConnection.query.mockImplementation((sql: string) =>
      /FROM settings WHERE name = 'schema_version'/.test(String(sql)) ? Promise.resolve([[{ value: '67' }], []]) : Promise.resolve(EMPTY),
    );
    await db67.getDbConnection();
    for (const alter of ALTERS) expect(indexOfSql(alter), alter).toBeGreaterThanOrEqual(0);

    // At the current version the fast path is taken: nothing is altered.
    mockConnection.query.mockClear();
    const dbNow = await freshImport();
    mockConnection.query.mockResolvedValue(SCHEMA_MATCH);
    await dbNow.getDbConnection();
    expect(indexOfSql('ALTER TABLE acc_documents')).toBe(-1);
  });
});

// ── v69: a supplier's e-mail ──────────────────────────────────────────────────
// The owner (2026-12-17): a supplier gets an e-mail, edited on /suppliers; picking a supplier on the purchase order fills the
// PO's contact e-mail from it. One nullable column on `suppliers` — NULL until someone types one — added by an ALTER only
// (the table's CREATE is unchanged, as for v41's address / taxId and v65's signatureUrl). Not in PLAIN_TEXT_COLUMNS: that
// list is the v44 backfill of rows written BEFORE sanitizePlainText stopped escaping, and this column has no such rows.
describe('v69 — a supplier\'s e-mail', () => {
  const ALTER = 'ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS email VARCHAR(255) DEFAULT NULL';
  const normalised = () => bootstrapSql().map((s) => s.replace(/\s+/g, ' ').trim());

  it('adds the column — nullable, NULL by default — after the suppliers table and after the v41 ALTERs', async () => {
    const db = await freshImport();
    mockConnection.query.mockResolvedValue(EMPTY);
    await db.getDbConnection();
    const sql = normalised();
    const create = sql.findIndex((s) => /CREATE TABLE IF NOT EXISTS suppliers \(/.test(s));
    const v41 = sql.indexOf('ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS taxId VARCHAR(255) DEFAULT NULL');
    const alter = sql.indexOf(ALTER);
    expect(create).toBeGreaterThanOrEqual(0);
    expect(v41).toBeGreaterThan(create);
    expect(alter).toBeGreaterThan(v41);
  });

  it('is purely additive: the only statement touching suppliers.email is that one ADD COLUMN — no UPDATE of existing suppliers, no DROP, no index', async () => {
    const db = await freshImport();
    mockConnection.query.mockResolvedValue(EMPTY);
    await db.getDbConnection();
    const sql = normalised();
    expect(sql.filter((s) => /^ALTER TABLE suppliers\b.*\bemail\b/.test(s))).toEqual([ALTER]);
    expect(sql.some((s) => /^UPDATE `?suppliers`? SET `?email/.test(s))).toBe(false);
    expect(sql.some((s) => /^ALTER TABLE suppliers DROP/.test(s))).toBe(false);
    expect(sql.some((s) => /^CREATE (UNIQUE )?INDEX .* ON suppliers\b/.test(s))).toBe(false);
  });

  it('is not in the v44 plain-text backfill — that list repairs rows written before v44, and none of these exist', async () => {
    const db = await freshImport();
    expect(db.PLAIN_TEXT_COLUMNS.suppliers).toBeDefined(); // the table's older text IS decoded…
    expect(db.PLAIN_TEXT_COLUMNS.suppliers).not.toContain('email'); // …a column added after v44 never needs it
  });

  it('a database that already has the column (a benign duplicate-column error) goes on to the version stamp', async () => {
    const dupColumn = { code: 'ER_DUP_FIELDNAME', message: 'Duplicate column name' };
    const db = await freshImport();
    mockConnection.query.mockImplementation((sql: string) =>
      /ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS email/.test(String(sql)) ? Promise.reject(dupColumn) : Promise.resolve(EMPTY),
    );
    await db.getDbConnection();
    expect(mockConnection.query).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO settings'), [SCHEMA_VERSION]);
  });

  it('any other error from the ALTER is not swallowed — and the version is not stamped', async () => {
    const fatal = { code: 'ER_ACCESS_DENIED_ERROR', message: 'denied' };
    const db = await freshImport();
    mockConnection.query.mockImplementation((sql: string) =>
      /ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS email/.test(String(sql)) ? Promise.reject(fatal) : Promise.resolve(EMPTY),
    );
    await expect(db.getDbConnection()).rejects.toBe(fatal);
    expect(mockConnection.query).not.toHaveBeenCalledWith(expect.stringContaining('INSERT INTO settings'), [SCHEMA_VERSION]);
  });

  it('is stamped after the ALTER — and a database already at 68 runs the migration (the fast path is only for >= the current version)', async () => {
    expect(Number(SCHEMA_VERSION)).toBeGreaterThanOrEqual(69);
    const db = await freshImport();
    mockConnection.query.mockResolvedValue(EMPTY);
    await db.getDbConnection();
    const at = indexOfSql(ALTER);
    const stampAt = mockConnection.query.mock.calls.findIndex((c) => Array.isArray(c[1]) && c[1][0] === SCHEMA_VERSION);
    expect(at).toBeGreaterThanOrEqual(0);
    expect(stampAt).toBeGreaterThan(at);

    // At 68 the version SELECT answers 68 — below 69, so the whole DDL (this ALTER included) runs.
    mockConnection.query.mockClear();
    const db68 = await freshImport();
    mockConnection.query.mockImplementation((sql: string) =>
      /FROM settings WHERE name = 'schema_version'/.test(String(sql)) ? Promise.resolve([[{ value: '68' }], []]) : Promise.resolve(EMPTY),
    );
    await db68.getDbConnection();
    expect(indexOfSql(ALTER)).toBeGreaterThanOrEqual(0);

    // At the current version the fast path is taken: nothing is altered.
    mockConnection.query.mockClear();
    const dbNow = await freshImport();
    mockConnection.query.mockResolvedValue(SCHEMA_MATCH);
    await dbNow.getDbConnection();
    expect(indexOfSql('ALTER TABLE suppliers')).toBe(-1);
  });
});

// ── v70: a credit note's "กำไรลดไปเท่าไหร่" ──────────────────────────────────────
// The owner (2026-12-18): on the commission screen a credit note gets how much profit it really took (0 .. its amount, ex VAT).
// One nullable column on sales_records — NULL means the full credit amount — added by an ALTER only, after the sales_records
// table exists (the table's CREATE is unchanged, as for v33's quotationId and v51's dealId). DECIMAL(12,2) like totalAmount.
describe('v70 — a credit note\'s profit loss', () => {
  const ALTER = 'ALTER TABLE sales_records ADD COLUMN IF NOT EXISTS creditProfitLoss DECIMAL(12,2) DEFAULT NULL';
  const normalised = () => bootstrapSql().map((s) => s.replace(/\s+/g, ' ').trim());

  it('adds the column — nullable, NULL by default, the same type as totalAmount — after the sales_records table exists', async () => {
    const db = await freshImport();
    mockConnection.query.mockResolvedValue(EMPTY);
    await db.getDbConnection();
    const sql = normalised();
    const create = sql.findIndex((s) => /CREATE TABLE IF NOT EXISTS sales_records \(/.test(s));
    const alter = sql.indexOf(ALTER);
    expect(create).toBeGreaterThanOrEqual(0);
    expect(alter).toBeGreaterThan(create);
    expect(ALTER).toContain('DECIMAL(12,2)');
    expect(ALTER).not.toContain('NOT NULL');
    // totalAmount is DECIMAL(12,2) too — the loss is in the same unit as the credit it belongs to.
    expect(sql[create]).toContain('totalAmount DECIMAL(12,2)');
    // The CREATE is unchanged: a fresh database gets the column the way an existing one does.
    expect(sql[create]).not.toContain('creditProfitLoss');
  });

  it('is purely additive: the only statement touching it is that one ADD COLUMN — no UPDATE of existing sales, no DROP, no index', async () => {
    const db = await freshImport();
    mockConnection.query.mockResolvedValue(EMPTY);
    await db.getDbConnection();
    const sql = normalised();
    expect(sql.filter((s) => /\bcreditProfitLoss\b/.test(s))).toEqual([ALTER]);
    expect(sql.some((s) => /^UPDATE `?sales_records`? SET/.test(s) && /creditProfitLoss/.test(s))).toBe(false);
    expect(sql.some((s) => /^ALTER TABLE sales_records DROP/.test(s))).toBe(false);
  });

  it('a database that already has the column (a benign duplicate-column error) goes on to the version stamp', async () => {
    const dupColumn = { code: 'ER_DUP_FIELDNAME', message: 'Duplicate column name' };
    const db = await freshImport();
    mockConnection.query.mockImplementation((sql: string) =>
      /ALTER TABLE sales_records ADD COLUMN IF NOT EXISTS creditProfitLoss/.test(String(sql)) ? Promise.reject(dupColumn) : Promise.resolve(EMPTY),
    );
    await db.getDbConnection();
    expect(mockConnection.query).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO settings'), [SCHEMA_VERSION]);
  });

  it('any other error from the ALTER is not swallowed — and the version is not stamped', async () => {
    const fatal = { code: 'ER_ACCESS_DENIED_ERROR', message: 'denied' };
    const db = await freshImport();
    mockConnection.query.mockImplementation((sql: string) =>
      /ALTER TABLE sales_records ADD COLUMN IF NOT EXISTS creditProfitLoss/.test(String(sql)) ? Promise.reject(fatal) : Promise.resolve(EMPTY),
    );
    await expect(db.getDbConnection()).rejects.toBe(fatal);
    expect(mockConnection.query).not.toHaveBeenCalledWith(expect.stringContaining('INSERT INTO settings'), [SCHEMA_VERSION]);
  });

  it('is stamped after the ALTER — and a database already at 69 runs the migration (the fast path is only for >= the current version)', async () => {
    expect(Number(SCHEMA_VERSION)).toBeGreaterThanOrEqual(70);
    const db = await freshImport();
    mockConnection.query.mockResolvedValue(EMPTY);
    await db.getDbConnection();
    const at = indexOfSql(ALTER);
    const stampAt = mockConnection.query.mock.calls.findIndex((c) => Array.isArray(c[1]) && c[1][0] === SCHEMA_VERSION);
    expect(at).toBeGreaterThanOrEqual(0);
    expect(stampAt).toBeGreaterThan(at);

    // At 69 the version SELECT answers 69 — below 70, so the whole DDL (this ALTER included) runs.
    mockConnection.query.mockClear();
    const db69 = await freshImport();
    mockConnection.query.mockImplementation((sql: string) =>
      /FROM settings WHERE name = 'schema_version'/.test(String(sql)) ? Promise.resolve([[{ value: '69' }], []]) : Promise.resolve(EMPTY),
    );
    await db69.getDbConnection();
    expect(indexOfSql(ALTER)).toBeGreaterThanOrEqual(0);

    // At the current version the fast path is taken: nothing is altered.
    mockConnection.query.mockClear();
    const dbNow = await freshImport();
    mockConnection.query.mockResolvedValue(SCHEMA_MATCH);
    await dbNow.getDbConnection();
    expect(indexOfSql('creditProfitLoss')).toBe(-1);
  });
});

// ── v71: the people printed under a job sheet's main contact ──────────────────
// The owner (2026-12-20): a job sheet's "ผู้ติดต่อเพิ่มเติม" are SAVED with the sheet, so a reprint is the paper the customer signed.
// One new table, `service_job_contacts` — ids and print order only (names and phones are read live, like the main contact) — made
// right after `service_job_equipments`. The composite key makes the same person twice on one sheet impossible; no foreign key,
// as for the rest of the job-sheet group. Purely additive: the bootstrap writes nothing into it.
describe('v71 — a job sheet\'s additional contacts', () => {
  const normalised = () => bootstrapSql().map((s) => s.replace(/\s+/g, ' ').trim());
  const createAt = (sql: string[]) => sql.findIndex((s) => /^CREATE TABLE IF NOT EXISTS service_job_contacts \(/.test(s));

  it('creates the table right after service_job_equipments, keyed (jobId, customerId), with the print order and an index on the person', async () => {
    const db = await freshImport();
    mockConnection.query.mockResolvedValue(EMPTY);
    await db.getDbConnection();
    const sql = normalised();
    const jobs = sql.findIndex((s) => /^CREATE TABLE IF NOT EXISTS service_jobs \(/.test(s));
    const equipments = sql.findIndex((s) => /^CREATE TABLE IF NOT EXISTS service_job_equipments \(/.test(s));
    const create = createAt(sql);
    expect(jobs).toBeGreaterThanOrEqual(0);
    expect(equipments).toBeGreaterThan(jobs);
    expect(create).toBeGreaterThan(equipments);
    const ddl = sql[create];
    expect(ddl).toContain('jobId VARCHAR(36) NOT NULL');
    expect(ddl).toContain('sortOrder INT NOT NULL DEFAULT 0');
    expect(ddl).toContain('PRIMARY KEY (jobId, customerId)');
    // The index is inline — the table is brand new, so there is no separate CREATE INDEX to guard.
    expect(ddl).toContain('INDEX idx_sjc_customer (customerId)');
  });

  it('the person column is the same size as service_jobs.customerId (and customers.id) — the ids are compared and joined', async () => {
    const db = await freshImport();
    mockConnection.query.mockResolvedValue(EMPTY);
    await db.getDbConnection();
    const sql = normalised();
    const column = (ddl: string) => ddl.match(/\bcustomerId (VARCHAR\(\d+\)) NOT NULL/)?.[1];
    const jobsDdl = sql.find((s) => /^CREATE TABLE IF NOT EXISTS service_jobs \(/.test(s))!;
    const contactsDdl = sql[createAt(sql)];
    expect(column(jobsDdl)).toBe('VARCHAR(255)');
    expect(column(contactsDdl)).toBe(column(jobsDdl));
    const customersDdl = sql.find((s) => /^CREATE TABLE IF NOT EXISTS customers \(/.test(s))!;
    expect(customersDdl).toContain('id VARCHAR(255) PRIMARY KEY');
  });

  it('has no foreign key — like every table of the job-sheet group, a person is a plain id', async () => {
    const db = await freshImport();
    mockConnection.query.mockResolvedValue(EMPTY);
    await db.getDbConnection();
    const sql = normalised();
    expect(sql[createAt(sql)]).not.toMatch(/FOREIGN KEY|REFERENCES/i);
    expect(sql.some((s) => /ADD CONSTRAINT/i.test(s) && /service_job_contacts/.test(s))).toBe(false);
  });

  it('is purely additive: the only statement touching service_job_contacts is that one CREATE TABLE — no ALTER, no row written, no DROP, no separate index', async () => {
    const db = await freshImport();
    mockConnection.query.mockResolvedValue(EMPTY);
    await db.getDbConnection();
    const sql = normalised();
    const touching = sql.filter((s) => /\bservice_job_contacts\b/.test(s));
    expect(touching).toHaveLength(1);
    expect(touching[0]).toMatch(/^CREATE TABLE IF NOT EXISTS service_job_contacts \(/);
    // Nothing is copied into it from the sheets that already exist — they were never saved with contacts.
    expect(sql.some((s) => /^(INSERT|REPLACE|UPDATE|DELETE|DROP|ALTER)\b/.test(s) && /service_job_contacts/.test(s))).toBe(false);
    expect(sql.some((s) => /^CREATE (UNIQUE )?INDEX .* ON service_job_contacts\b/.test(s))).toBe(false);
    // …and the older tables of the group are not altered by this version.
    expect(sql.some((s) => /^ALTER TABLE service_jobs\b.*\badditional/i.test(s))).toBe(false);
  });

  it('an error from the CREATE is not swallowed — and the version is not stamped', async () => {
    const fatal = { code: 'ER_ACCESS_DENIED_ERROR', message: 'denied' };
    const db = await freshImport();
    mockConnection.query.mockImplementation((sql: string) =>
      /CREATE TABLE IF NOT EXISTS service_job_contacts/.test(String(sql)) ? Promise.reject(fatal) : Promise.resolve(EMPTY),
    );
    await expect(db.getDbConnection()).rejects.toBe(fatal);
    expect(mockConnection.query).not.toHaveBeenCalledWith(expect.stringContaining('INSERT INTO settings'), [SCHEMA_VERSION]);
  });

  it('is stamped after the CREATE — and a database already at 70 runs the migration (the fast path is only for >= the current version)', async () => {
    expect(Number(SCHEMA_VERSION)).toBeGreaterThanOrEqual(71);
    const db = await freshImport();
    mockConnection.query.mockResolvedValue(EMPTY);
    await db.getDbConnection();
    const at = indexOfSql('CREATE TABLE IF NOT EXISTS service_job_contacts');
    const stampAt = mockConnection.query.mock.calls.findIndex((c) => Array.isArray(c[1]) && c[1][0] === SCHEMA_VERSION);
    expect(at).toBeGreaterThanOrEqual(0);
    expect(stampAt).toBeGreaterThan(at);

    // At 70 the version SELECT answers 70 — below 71, so the whole DDL (this CREATE included) runs.
    mockConnection.query.mockClear();
    const db70 = await freshImport();
    mockConnection.query.mockImplementation((sql: string) =>
      /FROM settings WHERE name = 'schema_version'/.test(String(sql)) ? Promise.resolve([[{ value: '70' }], []]) : Promise.resolve(EMPTY),
    );
    await db70.getDbConnection();
    expect(indexOfSql('CREATE TABLE IF NOT EXISTS service_job_contacts')).toBeGreaterThanOrEqual(0);

    // At the current version the fast path is taken: nothing is created.
    mockConnection.query.mockClear();
    const dbNow = await freshImport();
    mockConnection.query.mockResolvedValue(SCHEMA_MATCH);
    await dbNow.getDbConnection();
    expect(indexOfSql('service_job_contacts')).toBe(-1);
  });
});

// ── v72: a customer's LINE ID and other contact ──────────────────────────────
// The owner: a customer who wants information by LINE had no place for it, and the admin typed "ส่งข้อมูลทางไลน์" into the
// e-mail box. Two nullable columns on `customers`, by ALTER only (the CREATE is unchanged). Not in PLAIN_TEXT_COLUMNS: that
// is the v44 backfill, and these columns have no rows from before it.
describe("v72 — a customer's LINE ID and other contact", () => {
  const ALTERS = [
    'ALTER TABLE customers ADD COLUMN IF NOT EXISTS lineId VARCHAR(255) DEFAULT NULL',
    'ALTER TABLE customers ADD COLUMN IF NOT EXISTS otherContact VARCHAR(255) DEFAULT NULL',
  ];
  const TOUCHES = /ALTER TABLE customers ADD COLUMN IF NOT EXISTS (lineId|otherContact)/;
  const normalised = () => bootstrapSql().map((s) => s.replace(/\s+/g, ' ').trim());

  it('adds both columns — nullable, NULL by default — after the customers table and after noteUpdatedAt', async () => {
    const db = await freshImport();
    mockConnection.query.mockResolvedValue(EMPTY);
    await db.getDbConnection();
    const sql = normalised();
    const create = sql.findIndex((s) => /CREATE TABLE IF NOT EXISTS customers \(/.test(s));
    const stamp = sql.indexOf('ALTER TABLE customers ADD COLUMN IF NOT EXISTS noteUpdatedAt VARCHAR(255) NULL');
    expect(create).toBeGreaterThanOrEqual(0);
    expect(stamp).toBeGreaterThan(create);
    for (const alter of ALTERS) expect(sql.indexOf(alter)).toBeGreaterThan(stamp);
  });

  it('is purely additive: only those two ADD COLUMNs touch them — no UPDATE, no DROP, no index', async () => {
    const db = await freshImport();
    mockConnection.query.mockResolvedValue(EMPTY);
    await db.getDbConnection();
    const sql = normalised();
    expect(sql.filter((s) => /\b(lineId|otherContact)\b/.test(s))).toEqual(ALTERS);
  });

  it('is not in the v44 plain-text backfill — none of these rows existed before v44', async () => {
    const db = await freshImport();
    expect(db.PLAIN_TEXT_COLUMNS.customers).toBeDefined();
    expect(db.PLAIN_TEXT_COLUMNS.customers).not.toContain('lineId');
    expect(db.PLAIN_TEXT_COLUMNS.customers).not.toContain('otherContact');
  });

  it('a database that already has the columns (benign duplicate-column errors) goes on to the version stamp', async () => {
    const dupColumn = { code: 'ER_DUP_FIELDNAME', message: 'Duplicate column name' };
    const db = await freshImport();
    mockConnection.query.mockImplementation((sql: string) =>
      TOUCHES.test(String(sql)) ? Promise.reject(dupColumn) : Promise.resolve(EMPTY),
    );
    await db.getDbConnection();
    expect(mockConnection.query).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO settings'), [SCHEMA_VERSION]);
  });

  it('any other error from the ALTER is not swallowed — and the version is not stamped', async () => {
    const fatal = { code: 'ER_ACCESS_DENIED_ERROR', message: 'denied' };
    const db = await freshImport();
    mockConnection.query.mockImplementation((sql: string) =>
      TOUCHES.test(String(sql)) ? Promise.reject(fatal) : Promise.resolve(EMPTY),
    );
    await expect(db.getDbConnection()).rejects.toBe(fatal);
    expect(mockConnection.query).not.toHaveBeenCalledWith(expect.stringContaining('INSERT INTO settings'), [SCHEMA_VERSION]);
  });

  it('a database at 71 runs the migration; one at the current version takes the fast path', async () => {
    expect(Number(SCHEMA_VERSION)).toBeGreaterThanOrEqual(72);
    const db71 = await freshImport();
    mockConnection.query.mockImplementation((sql: string) =>
      /FROM settings WHERE name = 'schema_version'/.test(String(sql)) ? Promise.resolve([[{ value: '71' }], []]) : Promise.resolve(EMPTY),
    );
    await db71.getDbConnection();
    for (const alter of ALTERS) expect(normalised()).toContain(alter);

    mockConnection.query.mockClear();
    const dbNow = await freshImport();
    mockConnection.query.mockResolvedValue(SCHEMA_MATCH);
    await dbNow.getDbConnection();
    expect(normalised().some((s) => TOUCHES.test(s))).toBe(false);
  });
});

// ── v56: วันวางบิล — the day an invoice's bill is handed to the customer ─────
// Nullable (most invoices have none), and an index for the CRM alert that
// reads the invoices by it on every bell poll.
describe("v56 — an invoice's billing date", () => {
  it('adds the column, nullable, and the index the alert reads by — after the table exists', async () => {
    const db = await freshImport();
    mockConnection.query.mockResolvedValue(EMPTY);
    await db.getDbConnection();
    const sql = bootstrapSql().map((s) => s.replace(/\s+/g, ' ').trim());
    const alter = sql.indexOf('ALTER TABLE acc_documents ADD COLUMN IF NOT EXISTS billingDate VARCHAR(10) DEFAULT NULL');
    const index = sql.indexOf('CREATE INDEX idx_acc_billing_date ON acc_documents (docType, billingDate)');
    const create = sql.findIndex((s) => /CREATE TABLE IF NOT EXISTS acc_documents/.test(s));
    expect(create).toBeGreaterThanOrEqual(0);
    expect(alter).toBeGreaterThan(create);
    expect(index).toBeGreaterThan(alter);
  });
});

// ── v55: the old /billing is gone ───────────────────────────────────────────
// Its two tables (billing_documents and billing_payments, v37 and before) held
// test documents only, and the accounting module replaced them. v55 drops them
// on an existing database and no longer creates them on a fresh one.
describe('v55 — the old billing tables are dropped', () => {
  async function bootstrap() {
    const db = await freshImport();
    mockConnection.query.mockResolvedValue(EMPTY);
    await db.getDbConnection();
    return { db, sql: bootstrapSql().map((s) => s.replace(/\s+/g, ' ').trim()) };
  }

  it('drops both tables, the payments first, and never creates or alters them again', async () => {
    const { sql } = await bootstrap();
    const paymentsDrop = sql.indexOf('DROP TABLE IF EXISTS billing_payments');
    const documentsDrop = sql.indexOf('DROP TABLE IF EXISTS billing_documents');
    expect(paymentsDrop).toBeGreaterThanOrEqual(0);
    expect(documentsDrop).toBeGreaterThan(paymentsDrop);
    expect(sql.some((s) => /CREATE TABLE IF NOT EXISTS billing_/.test(s))).toBe(false);
    expect(sql.some((s) => /ALTER TABLE billing_|ON billing_(documents|payments)|UPDATE billing_|FROM billing_/.test(s))).toBe(false);
  });

  it('clears what only meant something with them: the old alert snoozes and the old credit term', async () => {
    const { sql } = await bootstrap();
    const clearSnoozes = sql.indexOf("DELETE FROM alert_snoozes WHERE alertType = 'receivable'");
    const clearTerm = sql.indexOf("DELETE FROM settings WHERE name = 'billing_credit_term_days'");
    expect(clearSnoozes).toBeGreaterThanOrEqual(0);
    expect(clearTerm).toBeGreaterThanOrEqual(0);
    // Not before the tables it touches exist — on a fresh database
    // alert_snoozes is created further down the bootstrap.
    const createSnoozes = sql.findIndex((s) => /CREATE TABLE IF NOT EXISTS alert_snoozes/.test(s));
    expect(createSnoozes).toBeGreaterThanOrEqual(0);
    expect(clearSnoozes).toBeGreaterThan(createSnoozes);
    // Only those rows: nothing else in either table is deleted.
    expect(sql.filter((s) => /^DELETE FROM (alert_snoozes|settings)\b/.test(s))).toEqual([
      "DELETE FROM alert_snoozes WHERE alertType = 'receivable'",
      "DELETE FROM settings WHERE name = 'billing_credit_term_days'",
    ]);
  });

  it('stamps v55 only after the drop', async () => {
    await bootstrap();
    const drop = indexOfSql('DROP TABLE IF EXISTS billing_documents');
    const stamp = mockConnection.query.mock.calls.findIndex((c) => Array.isArray(c[1]) && c[1][0] === SCHEMA_VERSION);
    expect(drop).toBeGreaterThanOrEqual(0);
    expect(stamp).toBeGreaterThan(drop);
  });

  it('the plain-text decode no longer lists their columns — they would not exist to read', async () => {
    const { db } = await bootstrap();
    expect(Object.keys(db.PLAIN_TEXT_COLUMNS)).not.toContain('billing_documents');
    expect(Object.keys(db.PLAIN_TEXT_COLUMNS)).not.toContain('billing_payments');
  });
});

// v44 — plain-text columns used to store sanitize-html's escaped output
// ("A&amp;B"), which every screen then showed literally. The bootstrap decodes
// the rows written before sanitizePlainText stopped doing that.
describe('v44 plain-text decode', () => {
  const DECODE = /^UPDATE `(\w+)` SET `(\w+)` = REPLACE\(REPLACE\(REPLACE\(`\2`, '&lt;', '<'\), '&gt;', '>'\), '&amp;', '&'\) WHERE/;
  const decodeCalls = () =>
    bootstrapSql()
      .map((sql) => sql.replace(/\s+/g, ' ').trim().match(DECODE))
      .filter((m): m is RegExpMatchArray => m !== null)
      .map((m) => `${m[1]}.${m[2]}`);
  const progressWrites = () =>
    mockConnection.query.mock.calls.filter(
      (c) => typeof c[0] === 'string' && c[0].includes('INSERT INTO settings') && Array.isArray(c[1]) && c[1][0] === 'plaintext_decode_v44_done'
    );

  it('decodes every listed plain-text column, &amp; last, only rows that hold an entity', async () => {
    const db = await freshImport();
    mockConnection.query.mockResolvedValue(EMPTY);
    await db.getDbConnection();

    const expected = Object.entries(db.PLAIN_TEXT_COLUMNS).flatMap(([t, cs]) => cs.map((c) => `${t}.${c}`));
    expect(decodeCalls()).toEqual(expected);
    const one = bootstrapSql().find((s) => s.includes('UPDATE `customers` SET `note`'))!;
    expect(one).toContain("WHERE (`note` LIKE '%&lt;%' OR `note` LIKE '%&gt;%' OR `note` LIKE '%&amp;%')");
  });

  it('never touches a rich-text column — decoding real HTML would turn escaped text into markup', async () => {
    const db = await freshImport();
    const rich = ['title_th', 'title_en', 'title_zh', 'desc_th', 'desc_en', 'desc_zh', 'blocks', 'name_th', 'name_en', 'name_zh'];
    for (const [table, cols] of Object.entries(db.PLAIN_TEXT_COLUMNS)) {
      expect(['products', 'contents', 'product_categories']).not.toContain(table);
      for (const c of cols) expect(rich).not.toContain(c);
    }
  });

  it('decodes the company profile settings (the public address and phone)', async () => {
    const db = await freshImport();
    mockConnection.query.mockResolvedValue(EMPTY);
    await db.getDbConnection();
    const call = mockConnection.query.mock.calls.find((c) => /^UPDATE settings SET value = REPLACE/.test(sqlOfCall(c).trim()))!;
    expect(call).toBeDefined();
    expect(call[1]).toEqual([db.PLAIN_TEXT_SETTING_NAMES]);
    expect(db.PLAIN_TEXT_SETTING_NAMES).toContain('company_address_display');
  });

  it('runs before the version is stamped, and records each column as it finishes', async () => {
    const db = await freshImport();
    mockConnection.query.mockResolvedValue(EMPTY);
    await db.getDbConnection();

    const lastDecode = bootstrapSql().map((s, i) => [s, i] as const).filter(([s]) => /^UPDATE `\w+` SET `\w+` = REPLACE/.test(s.trim())).pop()![1];
    const stamp = mockConnection.query.mock.calls.findIndex((c) => Array.isArray(c[1]) && c[1][0] === SCHEMA_VERSION);
    expect(lastDecode).toBeLessThan(stamp);

    const writes = progressWrites();
    const total = Object.values(db.PLAIN_TEXT_COLUMNS).flat().length + 1; // + the settings target
    expect(writes).toHaveLength(total);
    expect(JSON.parse(writes.at(-1)![1][1])).toHaveLength(total);
  });

  it('skips the columns a previous bootstrap already decoded — never decodes twice', async () => {
    const db = await freshImport();
    mockConnection.query.mockImplementation((sql: string, params?: unknown[]) =>
      typeof sql === 'string' && sql.startsWith('SELECT value FROM settings WHERE name = ?') && Array.isArray(params) && params[0] === 'plaintext_decode_v44_done'
        ? Promise.resolve([[{ value: JSON.stringify(['customers.note', 'companies.name']) }], []])
        : Promise.resolve(EMPTY),
    );
    await db.getDbConnection();
    expect(decodeCalls()).not.toContain('customers.note');
    expect(decodeCalls()).not.toContain('companies.name');
    expect(decodeCalls()).toContain('customers.name');
  });

  // A failed column must not be stamped over: with the version stamped, every
  // later cold start takes the fast path and the column is never retried —
  // it would show "&amp;" for good.
  it('logs a column that fails, leaves it unrecorded, keeps the site up — and leaves the version unstamped', async () => {
    const db = await freshImport();
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    mockConnection.query.mockImplementation((sql: string) =>
      typeof sql === 'string' && sql.includes('UPDATE `suppliers` SET `taxId`')
        ? Promise.reject(Object.assign(new Error('lock wait timeout'), { code: 'ER_LOCK_WAIT_TIMEOUT' }))
        : Promise.resolve(EMPTY),
    );

    await expect(db.getDbConnection()).resolves.toBe(mockPool);
    expect(errSpy).toHaveBeenCalledWith(expect.stringContaining('suppliers.taxId FAILED'), expect.anything());
    const last = JSON.parse(progressWrites().at(-1)![1][1]);
    expect(last).not.toContain('suppliers.taxId');
    expect(last).toContain('suppliers.address');
    expect(mockConnection.query).not.toHaveBeenCalledWith(expect.stringContaining('INSERT INTO settings'), [SCHEMA_VERSION]);
    expect(mockConnection.release).toHaveBeenCalledTimes(1);
    errSpy.mockRestore();
  });

  it('counts each bootstrap that ends with a column undecoded', async () => {
    const db = await freshImport();
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    mockConnection.query.mockImplementation((sql: string, params?: unknown[]) => {
      if (typeof sql === 'string' && sql.includes('UPDATE `suppliers` SET `taxId`')) {
        return Promise.reject(Object.assign(new Error('lock wait timeout'), { code: 'ER_LOCK_WAIT_TIMEOUT' }));
      }
      if (typeof sql === 'string' && sql.startsWith('SELECT value FROM settings') && Array.isArray(params) && params[0] === db.PLAIN_TEXT_DECODE_ATTEMPTS) {
        return Promise.resolve([[{ value: '2' }], []]);
      }
      return Promise.resolve(EMPTY);
    });

    await db.getDbConnection();
    expect(mockConnection.query).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO settings'), [db.PLAIN_TEXT_DECODE_ATTEMPTS, '3']);
    expect(mockConnection.query).not.toHaveBeenCalledWith(expect.stringContaining('INSERT INTO settings'), [SCHEMA_VERSION]);
    errSpy.mockRestore();
  });

  // A column that fails every time must not make every cold start re-run the
  // whole bootstrap forever.
  it('gives up after PLAIN_TEXT_DECODE_MAX_ATTEMPTS bootstraps — logs which columns, and stamps the version', async () => {
    const db = await freshImport();
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    mockConnection.query.mockImplementation((sql: string, params?: unknown[]) => {
      if (typeof sql === 'string' && sql.includes('UPDATE `suppliers` SET `taxId`')) {
        return Promise.reject(Object.assign(new Error('permission denied'), { code: 'ER_TABLEACCESS_DENIED_ERROR' }));
      }
      if (typeof sql === 'string' && sql.startsWith('SELECT value FROM settings') && Array.isArray(params) && params[0] === db.PLAIN_TEXT_DECODE_ATTEMPTS) {
        return Promise.resolve([[{ value: String(db.PLAIN_TEXT_DECODE_MAX_ATTEMPTS - 1) }], []]);
      }
      return Promise.resolve(EMPTY);
    });

    await db.getDbConnection();
    expect(errSpy).toHaveBeenCalledWith(expect.stringMatching(/giving up .*suppliers\.taxId/));
    expect(mockConnection.query).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO settings'), [SCHEMA_VERSION]);
    errSpy.mockRestore();
  });

  it('on the next cold start, decodes only the column that failed, then stamps the version', async () => {
    const db = await freshImport();
    const everythingButTaxId = [
      ...Object.entries(db.PLAIN_TEXT_COLUMNS).flatMap(([t, cs]) => cs.map((c) => `${t}.${c}`)),
      'settings.company_profile',
    ].filter((t) => t !== 'suppliers.taxId');
    mockConnection.query.mockImplementation((sql: string, params?: unknown[]) =>
      typeof sql === 'string' && sql.startsWith('SELECT value FROM settings WHERE name = ?') && Array.isArray(params) && params[0] === 'plaintext_decode_v44_done'
        ? Promise.resolve([[{ value: JSON.stringify(everythingButTaxId) }], []])
        : Promise.resolve(EMPTY),
    );

    await db.getDbConnection();
    expect(decodeCalls()).toEqual(['suppliers.taxId']);
    expect(mockConnection.query).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO settings'), [SCHEMA_VERSION]);
  });
});

// v46 — rich text used to be cut to 255 (10,000 for descriptions) characters
// OF HTML, mid-tag, into VARCHAR(255). The columns are widened to hold the
// whole HTML, and values the old cut broke are mended.
describe('v46 rich-text columns', () => {
  const ALTER = /^ALTER TABLE (\w+) MODIFY `(\w+)` (TEXT NOT NULL|MEDIUMTEXT)$/;
  const alters = () =>
    bootstrapSql()
      .map((s) => s.trim().match(ALTER))
      .filter((m): m is RegExpMatchArray => m !== null)
      .map((m) => `${m[1]}.${m[2]} ${m[3]}`);

  it('widens every rich-text column: titles and names to TEXT, descriptions to MEDIUMTEXT', async () => {
    const db = await freshImport();
    mockConnection.query.mockResolvedValue(EMPTY);
    await db.getDbConnection();
    expect(alters()).toEqual([
      'products.title_th TEXT NOT NULL',
      'products.title_en TEXT NOT NULL',
      'products.title_zh TEXT NOT NULL',
      'products.desc_th MEDIUMTEXT',
      'products.desc_en MEDIUMTEXT',
      'products.desc_zh MEDIUMTEXT',
      'product_categories.name_th TEXT NOT NULL',
      'product_categories.name_en TEXT NOT NULL',
      'product_categories.name_zh TEXT NOT NULL',
      'contents.title TEXT NOT NULL',
    ]);
  });

  it('creates them wide on a fresh database too', async () => {
    const db = await freshImport();
    mockConnection.query.mockResolvedValue(EMPTY);
    await db.getDbConnection();
    const create = (table: string) =>
      bootstrapSql().find((s) => new RegExp(`CREATE TABLE IF NOT EXISTS ${table} \\(`).test(s))!.replace(/\s+/g, ' ');
    expect(create('products')).toContain('title_th TEXT NOT NULL');
    expect(create('products')).toContain('desc_th MEDIUMTEXT');
    expect(create('product_categories')).toContain('name_th TEXT NOT NULL');
    expect(create('contents')).toContain('title TEXT NOT NULL');
    expect(create('products')).not.toMatch(/title_\w+ VARCHAR/);
  });

  // The old cut left exactly `cap` characters — that, and only that, is mended.
  describe('mending values the old cut broke', () => {
    const CUT = '<p><strong><span class="ql-size-large">' + 'x'.repeat(203) + '</span></stro';
    const WHOLE_255 = '<p>' + 'y'.repeat(248) + '</p>';
    const CUT_254 = CUT.slice(0, 254);

    function runWith(rowsFor: (table: string, column: string) => Array<{ id: string; value: string }>) {
      mockConnection.query.mockImplementation((sql: string) => {
        const m = /^SELECT id, `(\w+)` AS value FROM (\w+) WHERE CHAR_LENGTH/.exec(String(sql).trim());
        if (m) return Promise.resolve([rowsFor(m[2], m[1]), []]);
        return Promise.resolve(EMPTY);
      });
    }
    const repairs = () =>
      mockConnection.query.mock.calls.filter((c) => /^UPDATE (products|product_categories|contents) SET `\w+` = \? WHERE id = \? AND `\w+` = \?$/.test(sqlOfCall(c)));

    it('rewrites a value cut mid-tag, well-formed — guarded on the value it read', async () => {
      expect(CUT).toHaveLength(255);
      const db = await freshImport();
      runWith((t, c) => (t === 'products' && c === 'title_en' ? [{ id: 'p1', value: CUT }] : []));
      await db.getDbConnection();
      expect(repairs()).toHaveLength(1);
      const [sql, params] = repairs()[0] as [string, unknown[]];
      expect(sql).toBe('UPDATE products SET `title_en` = ? WHERE id = ? AND `title_en` = ?');
      expect(params).toEqual(['<p><strong><span class="ql-size-large">' + 'x'.repeat(203) + '</span></strong></p>', 'p1', CUT]);
    });

    it('asks the database only for long values, and mends only those exactly at the old cap', async () => {
      const db = await freshImport();
      runWith((t, c) => (t === 'products' && c === 'title_th' ? [{ id: 'a', value: WHOLE_255 }, { id: 'b', value: CUT_254 }] : []));
      await db.getDbConnection();
      // a: 255 long but intact → nothing to mend; b: broken but 254 — not what the cut left
      expect(repairs()).toHaveLength(0);
      const select = mockConnection.query.mock.calls.find((c) => sqlOfCall(c).startsWith('SELECT id, `title_th`'))!;
      expect(select[1]).toEqual([127]);
      const desc = mockConnection.query.mock.calls.find((c) => sqlOfCall(c).startsWith('SELECT id, `desc_th`'))!;
      expect(desc[1]).toEqual([5000]);
    });

    it('mends a description at the old 10,000 cap', async () => {
      const cutDesc = ('<p><em>' + 'd'.repeat(10_000)).slice(0, 10_000);
      const db = await freshImport();
      runWith((t, c) => (t === 'products' && c === 'desc_zh' ? [{ id: 'p9', value: cutDesc }] : []));
      await db.getDbConnection();
      expect(repairs()).toHaveLength(1);
      expect((repairs()[0][1] as unknown[])[0]).toMatch(/<\/em><\/p>$/);
    });

    it('runs before the version is stamped', async () => {
      const db = await freshImport();
      runWith(() => []);
      await db.getDbConnection();
      const lastWiden = Math.max(...bootstrapSql().map((s, i) => (/^ALTER TABLE \w+ MODIFY `/.test(s.trim()) ? i : -1)));
      const stamp = indexOfSql("('schema_version', ?)");
      expect(lastWiden).toBeGreaterThan(-1);
      expect(stamp).toBeGreaterThan(lastWiden);
    });
  });

  it('a column that cannot be widened is logged, the rest still are, and the site stays up', async () => {
    const db = await freshImport();
    const refused = { code: 'ER_UNSUPPORTED_DDL', message: 'unsupported modify column' };
    mockConnection.query.mockImplementation((sql: string) =>
      /^ALTER TABLE products MODIFY `title_th`/.test(String(sql).trim()) ? Promise.reject(refused) : Promise.resolve(EMPTY)
    );
    await expect(db.getDbConnection()).resolves.toBeDefined();
    expect(alters()).toContain('contents.title TEXT NOT NULL');
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('widening products.title_th to TEXT NOT NULL FAILED'), refused);
    expect(indexOfSql("('schema_version', ?)")).toBeGreaterThan(-1);
  });

  it('never touches a plain-text column (those hold text, where a "<" is a character)', async () => {
    const db = await freshImport();
    for (const { table } of db.RICH_TEXT_COLUMNS) {
      expect(Object.keys(db.PLAIN_TEXT_COLUMNS)).not.toContain(table);
    }
  });
});

// v47 — the asset register + stock (lib/inventoryStore.ts). Four tables told
// apart by `kind`, soft links only, a unique code per kind, every typed column
// utf8mb4, and each index also created standalone.
describe('v47 asset register + stock', () => {
  it('creates the four tables, their indexes, and NOT ONE foreign key', async () => {
    const db = await freshImport();
    mockConnection.query.mockResolvedValue(EMPTY);
    await db.getDbConnection();
    const sql = bootstrapSql();
    const ddl = (table: string) => sql.find((s) => s.includes(`CREATE TABLE IF NOT EXISTS ${table} (`))!;

    for (const table of ['inventory_groups', 'inventory_items', 'inventory_events', 'inventory_counters']) {
      expect(ddl(table), table).toBeDefined();
      expect(ddl(table), table).not.toMatch(/REFERENCES|FOREIGN KEY/i);
    }
    expect(ddl('inventory_items')).toMatch(/UNIQUE INDEX idx_ii_kind_code \(kind, code\)/);
    expect(ddl('inventory_items')).toMatch(/price DECIMAL\(12,2\)/);
    expect(ddl('inventory_counters')).toMatch(/kind VARCHAR\(10\) PRIMARY KEY/);
    for (const col of ['name', 'brand', 'model', 'category']) {
      expect(ddl('inventory_groups')).toContain(`${col} VARCHAR(255) CHARACTER SET utf8mb4`);
    }
    for (const col of ['serialNumber', 'supplierName', 'location', 'custodian', 'statusParty']) {
      expect(ddl('inventory_items')).toContain(`${col} VARCHAR(255) CHARACTER SET utf8mb4`);
    }
    for (const idx of [
      /CREATE INDEX idx_ig_kind ON inventory_groups \(kind\)/,
      /CREATE UNIQUE INDEX idx_ii_kind_code ON inventory_items \(kind, code\)/,
      /CREATE INDEX idx_ii_group ON inventory_items \(groupId\)/,
      /CREATE INDEX idx_ii_kind_status ON inventory_items \(kind, status\)/,
      /CREATE INDEX idx_ie_item ON inventory_events \(itemId\)/,
    ]) {
      expect(sql.some((s) => idx.test(s)), String(idx)).toBe(true);
    }
    expect(mockConnection.query).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO settings'), [SCHEMA_VERSION]);
  });
});

// ── v48: a catalog can be hidden without being deleted ───────────────────────
describe('v48 documents.isPublished', () => {
  it('adds the column to an existing table, shown by default, and creates new tables with it', async () => {
    const db = await freshImport();
    mockConnection.query.mockResolvedValue(EMPTY);

    await db.getDbConnection();
    const sql = bootstrapSql();

    expect(sql.some((s) => /ALTER TABLE documents ADD COLUMN IF NOT EXISTS isPublished BOOLEAN NOT NULL DEFAULT TRUE/.test(s))).toBe(true);
    const create = sql.find((s) => s.includes('CREATE TABLE IF NOT EXISTS documents ('))!;
    expect(create).toMatch(/isPublished BOOLEAN NOT NULL DEFAULT TRUE/);
    expect(mockConnection.query).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO settings'), [SCHEMA_VERSION]);
  });
});

// ── v73: the งานที่ทำ a job sheet's machine can carry before it is issued ─────
describe('v73 — a work note per machine of a job sheet', () => {
  const normalised = () => bootstrapSql().map((s) => s.replace(/\s+/g, ' ').trim());
  const ALTER = 'ALTER TABLE service_job_equipments ADD COLUMN IF NOT EXISTS workNote TEXT NULL';

  it('is in the CREATE TABLE, and added to an existing table after it', async () => {
    const db = await freshImport();
    mockConnection.query.mockResolvedValue(EMPTY);
    await db.getDbConnection();
    const sql = normalised();
    const create = sql.findIndex((s) => /^CREATE TABLE IF NOT EXISTS service_job_equipments \(/.test(s));
    expect(sql[create]).toContain('workNote TEXT NULL');
    expect(sql.indexOf(ALTER)).toBeGreaterThan(create);
    expect(sql.filter((s) => /\bworkNote\b/.test(s))).toEqual([sql[create], ALTER]);
  });

  it('is not in the v44 plain-text backfill — no such row existed before v44', async () => {
    const db = await freshImport();
    expect(db.PLAIN_TEXT_COLUMNS.service_job_equipments).toBeUndefined();
  });

  it('a duplicate column goes on to the version stamp; any other error is thrown and nothing is stamped', async () => {
    const db = await freshImport();
    mockConnection.query.mockImplementation((sql: string) =>
      String(sql).includes(ALTER) ? Promise.reject({ code: 'ER_DUP_FIELDNAME', message: 'Duplicate column name' }) : Promise.resolve(EMPTY),
    );
    await db.getDbConnection();
    expect(mockConnection.query).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO settings'), [SCHEMA_VERSION]);

    mockConnection.query.mockClear();
    const fatal = { code: 'ER_ACCESS_DENIED_ERROR', message: 'denied' };
    const db2 = await freshImport();
    mockConnection.query.mockImplementation((sql: string) => (String(sql).includes(ALTER) ? Promise.reject(fatal) : Promise.resolve(EMPTY)));
    await expect(db2.getDbConnection()).rejects.toBe(fatal);
    expect(mockConnection.query).not.toHaveBeenCalledWith(expect.stringContaining('INSERT INTO settings'), [SCHEMA_VERSION]);
  });

  it('a database at 72 runs it', async () => {
    expect(Number(SCHEMA_VERSION)).toBeGreaterThanOrEqual(73);
    const db = await freshImport();
    mockConnection.query.mockImplementation((sql: string) =>
      /FROM settings WHERE name = 'schema_version'/.test(String(sql)) ? Promise.resolve([[{ value: '72' }], []]) : Promise.resolve(EMPTY),
    );
    await db.getDbConnection();
    expect(normalised()).toContain(ALTER);
  });
});
