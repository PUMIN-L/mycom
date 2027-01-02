import mysql from "mysql2/promise";
import bcrypt from "bcryptjs";
import type { QueryResult, FieldPacket, RowDataPacket } from "mysql2";
import { repairTruncatedRichText } from "./sanitizeHtml";

// Bump whenever the schema below changes — a mismatch re-runs the (idempotent)
// bump; a match lets returning cold instances skip it in one SELECT.
//
// ONLY EVER INCREASE THIS, and never reuse a number that has already shipped.
// The skip check below is `stored >= SCHEMA_VERSION`, so a number the live
// database has already recorded can never trigger a migration again. v33 was
// burned by a feature that was later reverted: lowering the constant back to 32
// did not lower the 33 already written to `settings`, so the next change to
// reuse 33 was skipped entirely and its tables were never created in
// production. Reverting a migration means moving FORWARD to a new number.
const SCHEMA_VERSION = 73;

type DbPool = ReturnType<typeof mysql.createPool>;

// Cache the pool + init flag on globalThis so Next.js dev HMR reuses a single
// pool instead of leaking a new one (and re-running the seed) on every reload.
const globalForDb = globalThis as unknown as {
  _pool?: DbPool;
  _initPromise?: Promise<void>;
};

function createPool(): DbPool {
  return mysql.createPool({
    host: process.env.DB_HOST,
    port: parseInt(process.env.DB_PORT || "4000"),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    ssl: {
      minVersion: "TLSv1.2",
      rejectUnauthorized: true,
    },
    // Keep the pool small: on serverless (Vercel) EACH function instance holds
    // its own pool, so a high per-instance limit multiplies across instances and
    // can exhaust the cloud DB's connection budget. A handful is plenty for this
    // low-concurrency CMS (page renders issue queries sequentially).
    connectionLimit: 3,
    // maxIdle MUST equal connectionLimit. With maxIdle < connectionLimit, mysql2's
    // eviction timer destroys the surplus connection after EVERY request, so a page
    // that opens >maxIdle connections at once (e.g. /showcase/[id] runs ~4 queries
    // via Promise.all) pays a full ~1s+ TiDB TLS reconnect on the next view. Keeping
    // maxIdle == connectionLimit means warm sockets are never torn down between
    // requests. (Trade-off: the idle-eviction timer no longer arms, so server-side
    // drops aren't proactively recycled — but query() already retries transient
    // connection errors, which covers that.)
    maxIdle: 3,
    idleTimeout: 60_000,
    enableKeepAlive: true,
    keepAliveInitialDelay: 10_000,
    connectTimeout: 30_000,
  });
}

const pool: DbPool = globalForDb._pool ?? (globalForDb._pool = createPool());

async function bootstrapSchemaOnce(): Promise<void> {
  // Never mutate/seed the DB from a Vercel PREVIEW deployment. Preview builds
  // share the production database (until a dedicated preview DB is provisioned),
  // so a branch that bumps SCHEMA_VERSION or edits seeds must NOT run
  // CREATE/ALTER/seed against prod before it is merged. Reads still work against
  // the existing prod schema. Set ALLOW_DB_BOOTSTRAP=1 for an environment that
  // has its OWN throwaway database and should bootstrap it.
  if (
    process.env.VERCEL_ENV === "preview" &&
    process.env.ALLOW_DB_BOOTSTRAP !== "1"
  ) {
    return;
  }
  const connection = await pool.getConnection();
  try {
    // Fast path: skip the whole bootstrap when the schema is already at the
    // current version. Collapses ~37 sequential round trips + a bcrypt hash
    // into ONE SELECT on returning cold instances (Vercel runs this per cold
    // start). All bootstrap statements are idempotent, so re-running after a
    // SCHEMA_VERSION bump is safe.
    try {
      const [verRows] = await connection.query<RowDataPacket[]>(
        "SELECT value FROM settings WHERE name = 'schema_version' LIMIT 1"
      );
      if (verRows.length > 0 && Number(verRows[0].value) >= SCHEMA_VERSION) {
        return;
      }
    } catch {
      // `settings` doesn't exist yet (fresh DB) — fall through to full bootstrap.
    }

    await connection.query(`
        CREATE TABLE IF NOT EXISTS contents (
          id VARCHAR(255) PRIMARY KEY,
          title TEXT NOT NULL,
          blocks JSON NOT NULL,
          createdAt VARCHAR(255) NOT NULL,
          productId VARCHAR(255) NULL,
          updatedAt VARCHAR(255) NULL
        )
      `);
    // Migration: add productId if it doesn't exist (for existing tables)
    try {
      await connection.query(
        `ALTER TABLE contents ADD COLUMN IF NOT EXISTS productId VARCHAR(255) NULL`
      );
    } catch (error) {
      if (!isBenignSchemaError(error)) throw error;
    }

    try {
      await connection.query(
        `CREATE INDEX idx_contents_productId ON contents (productId)`
      );
    } catch (error) {
      if (!isBenignSchemaError(error)) throw error;
    }

    // NOTE: the FK from contents.productId -> products(id), and the
    // product_specs table (which has an inline FK to products), are created
    // further down — AFTER the `products` table exists (see below `products`
    // block). Creating either before `products` exists throws
    // ER_FK_CANNOT_OPEN_PARENT on a fresh database (errno 1824), which is not
    // a benign error, so bootstrap would fail entirely for a first-time install.

    // ── Users table ────────────────────────────────────────────────────────
    await connection.query(`
        CREATE TABLE IF NOT EXISTS users (
          id VARCHAR(255) PRIMARY KEY,
          username VARCHAR(255) NOT NULL UNIQUE,
          passwordHash VARCHAR(255) NOT NULL,
          createdAt VARCHAR(255) NOT NULL
        )
      `);

    // Two-factor login (schema v45) — see app/lib/twoFactor.ts. One ALTER per
    // column with its own try/catch: a multi-column ALTER is not safe to re-run
    // (one column that already exists aborts the rest, and that error is
    // swallowed as benign on every later run). Every column is nullable
    // or has a literal default, so each is a metadata-only change. totpEnabled
    // defaults to 0: nobody is asked for a code until they turn it on.
    for (const columnDef of [
      "ADD COLUMN IF NOT EXISTS totpEnabled TINYINT(1) NOT NULL DEFAULT 0",
      "ADD COLUMN IF NOT EXISTS totpSecret TEXT DEFAULT NULL",
      "ADD COLUMN IF NOT EXISTS totpPendingSecret TEXT DEFAULT NULL",
      "ADD COLUMN IF NOT EXISTS totpLastStep BIGINT DEFAULT NULL",
    ]) {
      try {
        await connection.query(`ALTER TABLE users ${columnDef}`);
      } catch (error) {
        if (!isBenignSchemaError(error)) throw error;
      }
    }

    // One row per backup code, stored as an HMAC (never the code). usedAt is
    // set when it is spent; a code is good exactly once.
    await connection.query(`
        CREATE TABLE IF NOT EXISTS user_backup_codes (
          id VARCHAR(36) PRIMARY KEY,
          userId VARCHAR(255) NOT NULL,
          codeHash CHAR(64) NOT NULL,
          usedAt VARCHAR(255) DEFAULT NULL,
          createdAt VARCHAR(255) NOT NULL,
          UNIQUE KEY uq_user_backup_code (userId, codeHash)
        )
      `);

    // v49 — login record (lib/loginEvents.ts): one row per login step that
    // got past the password. Not shown anywhere since the /settings box was
    // removed (2026-12-22), but still written: the new-device email's hourly /
    // daily cap counts these rows. `alert` is what became of the
    // new-device email (NULL when none was due). `attemptId` is the same on a
    // two-factor login's password step and its code step. Pruned to a year on
    // write. The city in `location` and the user agent are free text from
    // headers, so utf8mb4.
    await connection.query(`
        CREATE TABLE IF NOT EXISTS login_events (
          id VARCHAR(36) PRIMARY KEY,
          userId VARCHAR(255) NOT NULL,
          username VARCHAR(255) NOT NULL,
          outcome VARCHAR(20) NOT NULL,
          method VARCHAR(10) NOT NULL,
          newDevice TINYINT(1) NOT NULL DEFAULT 0,
          alert VARCHAR(16) DEFAULT NULL,
          attemptId VARCHAR(36) DEFAULT NULL,
          ip VARCHAR(64) DEFAULT NULL,
          location VARCHAR(160) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
          userAgent VARCHAR(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
          createdAt VARCHAR(30) NOT NULL,
          KEY idx_login_events_createdAt (createdAt)
        )
      `);

    // ── Documents table ────────────────────────────────────────────────────
    await connection.query(`
        CREATE TABLE IF NOT EXISTS documents (
          id VARCHAR(255) PRIMARY KEY,
          title VARCHAR(255) NOT NULL,
          description TEXT,
          pdfUrl VARCHAR(1024) NOT NULL,
          coverUrl VARCHAR(1024) NOT NULL,
          createdAt VARCHAR(255) NOT NULL,
          sortOrder INT DEFAULT 0,
          isPublished BOOLEAN NOT NULL DEFAULT TRUE
        )
      `);

    // v48 — a catalog can be hidden from visitors without being deleted
    // (documentStore.isDocumentPublic). Every existing catalog stays shown.
    try {
      await connection.query(
        `ALTER TABLE documents ADD COLUMN IF NOT EXISTS isPublished BOOLEAN NOT NULL DEFAULT TRUE`
      );
    } catch (error) {
      if (!isBenignSchemaError(error)) throw error;
    }

    // ── Settings table (key-value store for CMS-configurable options) ─────
    await connection.query(`
        CREATE TABLE IF NOT EXISTS settings (
          name VARCHAR(191) PRIMARY KEY,
          value TEXT NOT NULL
        )
      `);

    // ── Contact messages (persisted leads from the public contact form) ───
    // Stored independently of the email send so a failed SMTP delivery never
    // drops the lead; `emailedOk` records whether the notification went out.
    await connection.query(`
        CREATE TABLE IF NOT EXISTS contact_messages (
          id VARCHAR(255) PRIMARY KEY,
          name VARCHAR(255) NOT NULL,
          email VARCHAR(320) NOT NULL,
          phone VARCHAR(255),
          subject VARCHAR(300),
          message TEXT NOT NULL,
          emailedOk BOOLEAN DEFAULT FALSE,
          createdAt VARCHAR(255) NOT NULL
        )
      `);
    try {
      await connection.query(
        `ALTER TABLE contact_messages ADD COLUMN IF NOT EXISTS phone VARCHAR(255) NULL`
      );
    } catch (error) {
      if (!isBenignSchemaError(error)) throw error;
    }
    try {
      await connection.query(
        `CREATE INDEX idx_contact_messages_createdAt ON contact_messages (createdAt)`
      );
    } catch (error) {
      // Only "index already exists" is benign here — rethrow anything real.
      if (!isBenignSchemaError(error)) throw error;
    }

    // ── Revisions (edit history for products / contents / documents) ──────
    // A snapshot of the PREVIOUS value is written before every update so an
    // accidental overwrite can be restored. Generic across entity types.
    await connection.query(`
        CREATE TABLE IF NOT EXISTS revisions (
          id VARCHAR(255) PRIMARY KEY,
          entityType VARCHAR(32) NOT NULL,
          entityId VARCHAR(255) NOT NULL,
          data JSON NOT NULL,
          createdAt VARCHAR(255) NOT NULL
        )
      `);
    try {
      await connection.query(
        `CREATE INDEX idx_revisions_entity ON revisions (entityType, entityId, createdAt)`
      );
    } catch (error) {
      // Only "index already exists" is benign here — rethrow anything real.
      if (!isBenignSchemaError(error)) throw error;
    }

    // ── v43: contents.updatedAt — when a content last CHANGED ──────────────
    // For the sitemap's <lastmod> and the Article JSON-LD's dateModified,
    // which both used createdAt, so an edited page looked untouched to Google.
    // updateContent stamps it only when something it writes differs from the
    // row — the same rule that gates its revision snapshot — so opening a
    // content and saving it unchanged does not move it. NULL = not edited since
    // the column existed; readers fall back to createdAt.
    try {
      await connection.query(
        `ALTER TABLE contents ADD COLUMN IF NOT EXISTS updatedAt VARCHAR(255) NULL`
      );
    } catch (error) {
      if (!isBenignSchemaError(error)) throw error;
    }

    // Backfill from `revisions` (created just above): every content update that
    // changed something wrote a snapshot at that moment, so the newest snapshot
    // is the last edit. Approximate for old rows — before "no change, no
    // snapshot" an unchanged save wrote one too, so a stamp can be a little
    // later than the real last change; for a <lastmod> that errs the right way.
    // No snapshot at all leaves NULL (MAX of nothing) → createdAt. Logged, not
    // thrown: a failed backfill must not take the site down, and NULL is the
    // documented fallback anyway. `WHERE updatedAt IS NULL` keeps a re-run a
    // no-op.
    try {
      await connection.query(
        `UPDATE contents c
            SET c.updatedAt = (
              SELECT MAX(r.createdAt)
                FROM revisions r
               WHERE r.entityType = 'content'
                 AND r.entityId = c.id)
          WHERE c.updatedAt IS NULL`
      );
    } catch (error) {
      console.error("[db:bootstrap] contents.updatedAt backfill FAILED — the sitemap will fall back to createdAt:", error);
    }

    // ── Quotations table (saved quotations; auto-purged after 30 days) ────
    // `uploadedImages` = only images uploaded FOR this quote (deletable);
    // catalog/product images are never stored here, so they survive deletes.
    await connection.query(`
        CREATE TABLE IF NOT EXISTS quotations (
          id VARCHAR(255) PRIMARY KEY,
          docNo VARCHAR(255),
          data JSON NOT NULL,
          uploadedImages JSON NOT NULL,
          createdAt VARCHAR(255) NOT NULL
        )
      `);
    try {
      await connection.query(
        `CREATE INDEX idx_quotations_createdAt ON quotations (createdAt)`
      );
    } catch (error) {
      // Only "index already exists" is benign here — rethrow anything real.
      if (!isBenignSchemaError(error)) throw error;
    }

    // ── Used quotation numbers ledger ─────────────────────────────────────
    // Records every issued quotation docNo so a number can't be reused even
    // after its quotation is deleted. docNo starts with the date, so numbers
    // roll over daily. NOTE: no longer purged (kept for conversion-rate
    // analytics), so it only grows — the createdAt index below is what keeps
    // listRecentDocNos()'s `WHERE createdAt >= ?` fast as it does.
    await connection.query(`
        CREATE TABLE IF NOT EXISTS used_docnos (
          docNo VARCHAR(255) PRIMARY KEY,
          quotationId VARCHAR(255) NOT NULL,
          createdAt VARCHAR(255) NOT NULL
        )
      `);
    try {
      await connection.query(
        `CREATE INDEX idx_used_docnos_createdAt ON used_docnos (createdAt)`
      );
    } catch (error) {
      if (!isBenignSchemaError(error)) throw error;
    }

    // ── Purchase orders (v41) ────────────────────────────────────────────────
    // One row per PO, `data` holding the whole document (items[], supplier
    // snapshot, terms) — same "opaque blob" shape as `quotations`, and the
    // SAME reasoning: no query in this app needs to join across PO line
    // items, so a separate line-items table would only be a second place for
    // the two to drift apart.
    //
    // `supersededById`/`cancelledAt` follow an issued invoice's model, not
    // `quotations`' looser "just re-save in place" one:
    // a PO is a commitment already sent to a supplier, so once saved it is
    // never mutated in place — correcting one means cancelling it
    // (`cancelledAt`) and issuing a brand-new PO with a brand-new number that
    // points back at it (`supersededById`), exactly like a corrected invoice.
    await connection.query(`
        CREATE TABLE IF NOT EXISTS purchase_orders (
          id VARCHAR(255) PRIMARY KEY,
          docNo VARCHAR(255),
          data JSON NOT NULL,
          supersededById VARCHAR(36) DEFAULT NULL,
          cancelledAt VARCHAR(255) DEFAULT NULL,
          createdAt VARCHAR(255) NOT NULL
        )
      `);
    for (const indexDef of [
      `CREATE INDEX idx_po_createdAt ON purchase_orders (createdAt)`,
      `CREATE INDEX idx_po_supersededById ON purchase_orders (supersededById)`,
    ]) {
      try {
        await connection.query(indexDef);
      } catch (error) {
        if (!isBenignSchemaError(error)) throw error;
      }
    }

    // ── Product categories table ──────────────────────────────────────────

    await connection.query(`
        CREATE TABLE IF NOT EXISTS product_categories (
          id INT PRIMARY KEY,
          name_th TEXT NOT NULL,
          name_en TEXT NOT NULL,
          name_zh TEXT NOT NULL,
          sortOrder INT DEFAULT 0
        )
      `);

    // ── Products table ──────────────────────────────────────────────────────
    await connection.query(`
        CREATE TABLE IF NOT EXISTS products (
          id VARCHAR(255) PRIMARY KEY,
          categoryId INT NOT NULL,
          image VARCHAR(1024) NOT NULL,
          title_th TEXT NOT NULL,
          title_en TEXT NOT NULL,
          title_zh TEXT NOT NULL,
          desc_th MEDIUMTEXT,
          desc_en MEDIUMTEXT,
          desc_zh MEDIUMTEXT,
          createdAt VARCHAR(255) NOT NULL,
          isPublished BOOLEAN DEFAULT TRUE,
          sortOrder INT DEFAULT 0,
          bestSellerRank INT NULL DEFAULT NULL,
          showBestSellerBadge BOOLEAN DEFAULT TRUE
        )
      `);

    try {
      await connection.query(
        `ALTER TABLE products ADD COLUMN IF NOT EXISTS isPublished BOOLEAN DEFAULT TRUE`
      );
    } catch (error) {
      // Swallow only "already exists" / "syntax unsupported"; rethrow a REAL
      // failure (lock timeout, permission) so it isn't silently skipped and
      // the schema_version below is never stamped over a broken migration.
      if (!isBenignSchemaError(error)) throw error;
    }

    try {
      await connection.query(
        `ALTER TABLE products ADD COLUMN IF NOT EXISTS sortOrder INT DEFAULT 0`
      );
    } catch (error) {
      if (!isBenignSchemaError(error)) throw error;
    }

    try {
      await connection.query(
        `ALTER TABLE products ADD COLUMN IF NOT EXISTS bestSellerRank INT NULL DEFAULT NULL`
      );
    } catch (error) {
      if (!isBenignSchemaError(error)) throw error;
    }

    try {
      await connection.query(
        `ALTER TABLE products ADD COLUMN IF NOT EXISTS showBestSellerBadge BOOLEAN DEFAULT TRUE`
      );
    } catch (error) {
      if (!isBenignSchemaError(error)) throw error;
    }

    try {
      await connection.query(
        `ALTER TABLE products ADD COLUMN IF NOT EXISTS pendingDeleteAt VARCHAR(255) NULL`
      );
    } catch (error) {
      if (!isBenignSchemaError(error)) throw error;
    }

    try {
      await connection.query(
        `CREATE INDEX idx_products_pendingDelete ON products (pendingDeleteAt)`
      );
    } catch (error) {
      if (!isBenignSchemaError(error)) throw error;
    }

    try {
      await connection.query(
        `CREATE INDEX idx_products_category_created ON products (categoryId, createdAt)`
      );
    } catch (error) {
      // Only "index already exists" is benign here — rethrow anything real.
      if (!isBenignSchemaError(error)) throw error;
    }

    try {
      await connection.query(
        `CREATE INDEX idx_products_categoryId ON products (categoryId)`
      );
    } catch (error) {
      if (!isBenignSchemaError(error)) throw error;
    }

    // v40 — ONE PRODUCT PER BEST-SELLER RANK, enforced by the database.
    //
    // `saveProduct` re-checked the rank with `SELECT ... FOR UPDATE` before
    // inserting, which cannot work: the row being claimed does not exist yet,
    // and TiDB takes no gap lock on a row that does not exist (the same fact
    // `saveQuotationAtomic` documents, which is why THAT code claims its number
    // with an INSERT instead). Two admins saving rank 1 at the same moment both
    // read zero rows and both inserted. A UNIQUE index is the only thing that
    // can actually refuse the second one. NULL is exempt, and MySQL allows any
    // number of NULLs in a unique index — which is exactly right, since most
    // products carry no rank at all.
    //
    // Duplicates already in production are cleared FIRST, or the index cannot
    // be built: the row that has held the rank longest keeps it and the others
    // are set back to "no rank". That is visible and repairable in the admin UI
    // — an unbuildable index would instead leave the constraint silently absent
    // forever. `createdAt` is the tie-break, `id` behind it, so the choice is
    // deterministic rather than whatever order the scan returned.
    try {
      await connection.query(
        `UPDATE products p
           JOIN (
             SELECT id FROM (
               SELECT id,
                      ROW_NUMBER() OVER (
                        PARTITION BY bestSellerRank ORDER BY createdAt ASC, id ASC
                      ) AS rn
                 FROM products
                WHERE bestSellerRank IS NOT NULL
             ) ranked WHERE ranked.rn > 1
           ) dupes ON dupes.id = p.id
            SET p.bestSellerRank = NULL`
      );
    } catch (error) {
      if (!isBenignSchemaError(error)) throw error;
    }

    try {
      await connection.query(
        `CREATE UNIQUE INDEX uq_products_bestSellerRank ON products (bestSellerRank)`
      );
    } catch (error) {
      if (!isBenignSchemaError(error)) throw error;
    }

    try {
      await connection.query(
        `ALTER TABLE products ADD CONSTRAINT fk_product_category FOREIGN KEY (categoryId) REFERENCES product_categories(id) ON DELETE RESTRICT`
      );
    } catch (error) {
      if (!isBenignSchemaError(error)) throw error;
    }

    // ── contents -> products FK (moved here so `products` already exists) ───
    try {
      await connection.query(
        `ALTER TABLE contents ADD CONSTRAINT fk_content_product FOREIGN KEY (productId) REFERENCES products(id) ON DELETE CASCADE`
      );
    } catch (error) {
      if (!isBenignSchemaError(error)) throw error;
    }

    // ── Product Specs table (has an inline FK to products, so it must be
    // created after `products` exists — see the NOTE near the contents table) ──
    await connection.query(`
        CREATE TABLE IF NOT EXISTS product_specs (
          id VARCHAR(255) PRIMARY KEY,
          productId VARCHAR(255) NOT NULL,
          name VARCHAR(255) NOT NULL,
          detail TEXT NOT NULL,
          createdAt VARCHAR(255) NOT NULL,
          FOREIGN KEY (productId) REFERENCES products(id) ON DELETE CASCADE
        )
      `);

    // ── Companies table ──────────────────────────────────────────────────────
    await connection.query(`
        CREATE TABLE IF NOT EXISTS companies (
          id VARCHAR(255) PRIMARY KEY,
          name VARCHAR(255) NOT NULL,
          addressNo VARCHAR(255),
          moo VARCHAR(255),
          soi VARCHAR(255),
          road VARCHAR(255),
          subDistrict VARCHAR(255),
          district VARCHAR(255),
          province VARCHAR(255),
          postalCode VARCHAR(255),
          phone VARCHAR(255),
          note TEXT,
          createdAt VARCHAR(255) NOT NULL
        )
      `);

    // ── Customers table ──────────────────────────────────────────────────────
    await connection.query(`
        CREATE TABLE IF NOT EXISTS customers (
          id VARCHAR(255) PRIMARY KEY,
          companyId VARCHAR(255) NOT NULL,
          name VARCHAR(255) NOT NULL,
          department VARCHAR(255),
          phone VARCHAR(255),
          email VARCHAR(255),
          note TEXT,
          createdAt VARCHAR(255) NOT NULL
        )
      `);

    try {
      await connection.query(
        `CREATE INDEX idx_customers_companyId ON customers (companyId)`
      );
    } catch (error) {
      if (!isBenignSchemaError(error)) throw error;
    }

    try {
      await connection.query(
        `CREATE INDEX idx_customers_createdAt ON customers (createdAt)`
      );
    } catch (error) {
      if (!isBenignSchemaError(error)) throw error;
    }

    try {
      await connection.query(
        `ALTER TABLE customers ADD CONSTRAINT fk_customer_company FOREIGN KEY (companyId) REFERENCES companies(id) ON DELETE RESTRICT`
      );
    } catch (error) {
      if (!isBenignSchemaError(error)) throw error;
    }

    // When `note` (บันทึกลูกค้า) last CHANGED — not when the row was last saved.
    // Every writer of `note` stamps it in the same UPDATE (see
    // add-customer-note-updated-at); editing a phone number does not.
    try {
      await connection.query(
        `ALTER TABLE customers ADD COLUMN IF NOT EXISTS noteUpdatedAt VARCHAR(255) NULL`
      );
    } catch (error) {
      if (!isBenignSchemaError(error)) throw error;
    }

    // v72: a customer's LINE ID and any other way to reach them (the owner:
    // somebody who wants information by LINE had no place for it). NULL until
    // typed; ALTER only, the CREATE TABLE above is unchanged. Not in
    // PLAIN_TEXT_COLUMNS: there are no rows from before v44 to repair.
    for (const columnDef of [
      "ADD COLUMN IF NOT EXISTS lineId VARCHAR(255) DEFAULT NULL",
      "ADD COLUMN IF NOT EXISTS otherContact VARCHAR(255) DEFAULT NULL",
    ]) {
      try {
        await connection.query(`ALTER TABLE customers ${columnDef}`);
      } catch (error) {
        if (!isBenignSchemaError(error)) throw error;
      }
    }

    // Backfill rows that have a note but no stamp yet, from `revisions`: every
    // note change writes a snapshot of the PREVIOUS value, so a snapshot's
    // createdAt is the moment the note changed.
    //
    // NOT simply the newest snapshot: before the "no change, no snapshot" rule
    // in PUT /api/customers/[id], saving a phone-number edit wrote one too. So
    // only snapshots whose note DIFFERS from the current note count — the
    // newest of those is exactly when the note became what it is now. No such
    // snapshot (never edited, or the real one was trimmed past
    // REVISION_KEEP.customer) falls back to createdAt.
    //
    // Both sides are forced to utf8mb4_bin: an exact, case-sensitive match is
    // the point, and comparing a JSON function's result against a TEXT column
    // of a different collation is an "Illegal mix of collations" error on
    // MySQL. `WHERE noteUpdatedAt IS NULL` keeps a later re-run a no-op.
    //
    // Logged, not thrown: a backfill that fails must not take the whole site's
    // bootstrap down with it. The page falls back to createdAt for a NULL
    // stamp, which is the documented fallback anyway.
    try {
      await connection.query(
        `UPDATE customers c
            SET c.noteUpdatedAt = COALESCE(
              (SELECT MAX(r.createdAt)
                 FROM revisions r
                WHERE r.entityType = 'customer'
                  AND r.entityId = c.id
                  AND CONVERT(COALESCE(JSON_UNQUOTE(JSON_EXTRACT(r.data, '$.note')), '') USING utf8mb4) COLLATE utf8mb4_bin
                      <> CONVERT(c.note USING utf8mb4) COLLATE utf8mb4_bin),
              c.createdAt)
          WHERE c.noteUpdatedAt IS NULL
            AND c.note IS NOT NULL
            AND c.note <> ''`
      );
    } catch (error) {
      console.error("[db:bootstrap] customers.noteUpdatedAt backfill FAILED — /customers will fall back to createdAt:", error);
    }

    // ── Salespeople table ────────────────────────────────────────────────────
    await connection.query(`
        CREATE TABLE IF NOT EXISTS salespeople (
          id VARCHAR(255) PRIMARY KEY,
          name VARCHAR(255) NOT NULL,
          phone VARCHAR(255),
          email VARCHAR(255),
          note TEXT,
          createdAt VARCHAR(255) NOT NULL
        )
      `);

    // ── Suppliers table ──────────────────────────────────────────────────────
    await connection.query(`
        CREATE TABLE IF NOT EXISTS suppliers (
          id VARCHAR(255) PRIMARY KEY,
          companyName VARCHAR(255) NOT NULL,
          contactName VARCHAR(255),
          phone VARCHAR(255),
          note TEXT,
          createdAt VARCHAR(255) NOT NULL
        )
      `);

    // v41: address/taxId, added for the purchase-order feature — a PO printed
    // for a supplier needs both on the header, and picking a supplier in the
    // PO builder prefills them (the PO document itself then keeps its own
    // snapshot, same as quotations do for customer fields, so editing a
    // supplier later never rewrites a PO already issued to them).
    for (const columnDef of [
      "ADD COLUMN IF NOT EXISTS address TEXT DEFAULT NULL",
      "ADD COLUMN IF NOT EXISTS taxId VARCHAR(255) DEFAULT NULL",
    ]) {
      try {
        await connection.query(`ALTER TABLE suppliers ${columnDef}`);
      } catch (error) {
        if (!isBenignSchemaError(error)) throw error;
      }
    }

    // v69: a supplier's e-mail (the owner, 2026-12-17). Edited on /suppliers;
    // picking a supplier on a purchase order fills the PO's contact e-mail from
    // it, and a supplier typed on a PO is added to this table with the e-mail
    // it was given. NULL until someone types one. An ALTER only, like v41's
    // two columns — the CREATE TABLE above is unchanged, so a fresh database
    // gets the column the way an existing one does. Not in PLAIN_TEXT_COLUMNS:
    // that list is the v44 backfill of rows written before sanitizePlainText
    // stopped escaping, and a column added after it has no such rows.
    for (const columnDef of ["ADD COLUMN IF NOT EXISTS email VARCHAR(255) DEFAULT NULL"]) {
      try {
        await connection.query(`ALTER TABLE suppliers ${columnDef}`);
      } catch (error) {
        if (!isBenignSchemaError(error)) throw error;
      }
    }

    // ── Product-Suppliers junction table ─────────────────────────────────────
    await connection.query(`
        CREATE TABLE IF NOT EXISTS product_suppliers (
          productId VARCHAR(255) NOT NULL,
          supplierId VARCHAR(255) NOT NULL,
          PRIMARY KEY (productId, supplierId)
        )
      `);

    try {
      await connection.query(
        `ALTER TABLE product_suppliers ADD CONSTRAINT fk_ps_product FOREIGN KEY (productId) REFERENCES products(id) ON DELETE CASCADE`
      );
    } catch (error) {
      if (!isBenignSchemaError(error)) throw error;
    }

    try {
      await connection.query(
        `ALTER TABLE product_suppliers ADD CONSTRAINT fk_ps_supplier FOREIGN KEY (supplierId) REFERENCES suppliers(id) ON DELETE CASCADE`
      );
    } catch (error) {
      if (!isBenignSchemaError(error)) throw error;
    }

    // ── CRM: sold equipment + warranty tracking ──────────────────────────────
    // Document references (quotation / warranty cert / service report) are TEXT
    // reference numbers only — no file uploads, per spec
    // (openspec/changes/add-crm-service-tracking).
    await connection.query(`
        CREATE TABLE IF NOT EXISTS customer_equipments (
          id VARCHAR(36) PRIMARY KEY,
          salesRecordId VARCHAR(255) DEFAULT '',
          customerId VARCHAR(255) NOT NULL,
          productId VARCHAR(255) NOT NULL,
          productName VARCHAR(255) DEFAULT '',
          serialNumber VARCHAR(255) NOT NULL DEFAULT '',
          quotationNumber VARCHAR(255) NOT NULL DEFAULT '',
          warrantyCertNumber VARCHAR(255) NOT NULL DEFAULT '',
          warrantyType VARCHAR(255) NOT NULL DEFAULT '',
          warrantyStartDate VARCHAR(20) DEFAULT NULL,
          warrantyEndDate VARCHAR(20) DEFAULT NULL,
          status VARCHAR(20) NOT NULL DEFAULT 'Active',
          note TEXT NULL,
          calibrationDate VARCHAR(20) DEFAULT NULL,
          ownershipSource VARCHAR(20) NOT NULL DEFAULT 'sold_by_us',
          warrantyAlertEnabled TINYINT(1) NOT NULL DEFAULT 1,
          createdAt VARCHAR(255) NOT NULL,
          INDEX idx_ce_customer (customerId),
          INDEX idx_ce_warrantyEnd (warrantyEndDate),
          INDEX idx_ce_calibrationDate (calibrationDate)
        )
      `);
    try {
      await connection.query(
        `CREATE INDEX idx_ce_createdAt ON customer_equipments (createdAt)`
      );
    } catch (error) {
      if (!isBenignSchemaError(error)) throw error;
    }
    try {
      await connection.query("ALTER TABLE customer_equipments ADD COLUMN salesRecordId VARCHAR(255) DEFAULT ''");
    } catch (error) {
      // Same pattern as every other migration in this file: swallow only
      // "already exists"; rethrow a REAL failure so it isn't silently skipped
      // and schema_version never gets stamped over a broken migration.
      if (!isBenignSchemaError(error)) throw error;
    }
    try {
      await connection.query("ALTER TABLE customer_equipments ADD COLUMN productName VARCHAR(255) DEFAULT ''");
    } catch (error) {
      if (!isBenignSchemaError(error)) throw error;
    }
    // v31: "note" (free-text log, e.g. "customer declined to renew warranty")
    // and "calibrationDate" (last calibration performed — the alert feed warns
    // 10 months after this date, same idea as the warranty-expiry alert).
    try {
      await connection.query("ALTER TABLE customer_equipments ADD COLUMN IF NOT EXISTS note TEXT NULL");
    } catch (error) {
      if (!isBenignSchemaError(error)) throw error;
    }
    try {
      await connection.query("ALTER TABLE customer_equipments ADD COLUMN IF NOT EXISTS calibrationDate VARCHAR(20) DEFAULT NULL");
    } catch (error) {
      if (!isBenignSchemaError(error)) throw error;
    }
    try {
      await connection.query(
        `CREATE INDEX idx_ce_calibrationDate ON customer_equipments (calibrationDate)`
      );
    } catch (error) {
      if (!isBenignSchemaError(error)) throw error;
    }
    // v35: "ownershipSource" (did WE sell this unit, or did the customer buy it
    // elsewhere and we merely service it) and "warrantyAlertEnabled" (per-unit
    // switch for the "warranty expiring" alert only — calibration and
    // incomplete-record alerts ignore it).
    //
    // ADDITIVE ONLY — deliberately NO `UPDATE` of existing rows anywhere on this
    // path. Every pre-existing unit takes the column defaults ('sold_by_us' +
    // alerts on), which is EXACTLY how the system behaved before this column
    // existed. Guessing the source from `salesRecordId`/`quotationNumber` was
    // rejected on purpose: plenty of units we did sell were entered by hand
    // before sales records existed and have an empty `salesRecordId`, so a
    // heuristic would silently mislabel them as customer-owned with no way to
    // tell a guess from a confirmed value. Reclassifying is an admin decision,
    // made per unit.
    for (const columnDef of [
      "ADD COLUMN IF NOT EXISTS ownershipSource VARCHAR(20) NOT NULL DEFAULT 'sold_by_us'",
      "ADD COLUMN IF NOT EXISTS warrantyAlertEnabled TINYINT(1) NOT NULL DEFAULT 1",
    ]) {
      try {
        await connection.query(`ALTER TABLE customer_equipments ${columnDef}`);
      } catch (error) {
        if (!isBenignSchemaError(error)) throw error;
      }
    }
    // Drop fk_ce_customer so equipments can be created without a customer
    // (serial numbers need to be saved even when no customer is selected)
    try {
      await connection.query(
        `ALTER TABLE customer_equipments DROP FOREIGN KEY fk_ce_customer`
      );
    } catch (error: any) {
      // ER_CANT_DROP_FIELD_OR_KEY = FK already dropped (idempotent)
      if (error.code !== 'ER_CANT_DROP_FIELD_OR_KEY' && !isBenignSchemaError(error)) throw error;
    }
    // NOTE: productId is a loose reference on purpose (no FK) — deleting a
    // product from the catalog must not block on, or cascade-delete, the record
    // of a unit already sold to a customer.

    // ── CRM: service / follow-up call schedules ─────────────────────────────
    // A schedule is scoped to EITHER an equipmentId OR a customerId (never
    // both) — a customer-level schedule is used for a general follow-up call
    // not tied to a specific piece of equipment, and is restricted to
    // scheduleType='phone_call' at the app layer (see crmStore.ts/addSchedule).
    await connection.query(`
        CREATE TABLE IF NOT EXISTS service_schedules (
          id VARCHAR(36) PRIMARY KEY,
          equipmentId VARCHAR(36) NULL,
          customerId VARCHAR(255) NULL,
          scheduleType VARCHAR(20) NOT NULL DEFAULT 'service',
          scheduledDate VARCHAR(20) NOT NULL,
          assignedToAdminId VARCHAR(255) NOT NULL DEFAULT '',
          status VARCHAR(20) NOT NULL DEFAULT 'pending',
          notes TEXT,
          createdAt VARCHAR(255) NOT NULL,
          INDEX idx_ss_equipment (equipmentId),
          INDEX idx_ss_customer (customerId),
          INDEX idx_ss_status_date (status, scheduledDate)
        )
      `);
    try {
      await connection.query(
        `ALTER TABLE service_schedules ADD CONSTRAINT fk_ss_equipment FOREIGN KEY (equipmentId) REFERENCES customer_equipments(id) ON DELETE CASCADE`
      );
    } catch (error) {
      if (!isBenignSchemaError(error)) throw error;
    }
    // v32: existing databases created equipmentId as NOT NULL — relax it so a
    // customer-scoped (no equipment) schedule can be inserted. MODIFY COLUMN
    // is safe/idempotent on an already-nullable column and never touches
    // existing row data (every existing row already has a real value).
    try {
      await connection.query(
        `ALTER TABLE service_schedules MODIFY COLUMN equipmentId VARCHAR(36) NULL`
      );
    } catch (error) {
      if (!isBenignSchemaError(error)) throw error;
    }
    try {
      await connection.query(
        `ALTER TABLE service_schedules ADD COLUMN IF NOT EXISTS customerId VARCHAR(255) NULL`
      );
    } catch (error) {
      if (!isBenignSchemaError(error)) throw error;
    }
    try {
      await connection.query(
        `CREATE INDEX idx_ss_customer ON service_schedules (customerId)`
      );
    } catch (error) {
      if (!isBenignSchemaError(error)) throw error;
    }
    try {
      await connection.query(
        `ALTER TABLE service_schedules ADD CONSTRAINT fk_ss_customer FOREIGN KEY (customerId) REFERENCES customers(id) ON DELETE CASCADE`
      );
    } catch (error) {
      if (!isBenignSchemaError(error)) throw error;
    }

    // ── CRM: post-action logs (service report / call result) ────────────────
    await connection.query(`
        CREATE TABLE IF NOT EXISTS service_logs (
          id VARCHAR(36) PRIMARY KEY,
          scheduleId VARCHAR(36) NOT NULL,
          serviceReportNumber VARCHAR(255) NOT NULL DEFAULT '',
          actionDate VARCHAR(255) NOT NULL,
          resultDetails TEXT,
          customerFeedback TEXT,
          createdAt VARCHAR(255) NOT NULL,
          INDEX idx_sl_schedule (scheduleId)
        )
      `);
    try {
      await connection.query(
        `ALTER TABLE service_logs ADD CONSTRAINT fk_sl_schedule FOREIGN KEY (scheduleId) REFERENCES service_schedules(id) ON DELETE CASCADE`
      );
    } catch (error) {
      if (!isBenignSchemaError(error)) throw error;
    }

    // ── v38: ใบ Job — the printed service job sheet ──────────────────────────
    //
    // A job sheet is a PIECE OF PAPER the office prints, the technician carries
    // to the site, writes on by hand and the customer signs. Nothing is ever
    // scanned back in. The system owns only the two ends of that trip: the data
    // printed on the sheet, and the fact — recorded when the signed paper comes
    // back — that the visit happened, under this job number.
    //
    // v38 first REPAIRS service_logs so it can hold a log that a job sheet
    // wrote. Until now a log could only exist under a schedule (`scheduleId`
    // NOT NULL + FK), but a job sheet is legitimately created with NO
    // appointment behind it ("งานด่วนที่ลูกค้าโทรเรียกวันนั้น" — see the spec),
    // so its log has no schedule to hang from. Three additive changes:
    //
    //   • `scheduleId` becomes NULLABLE. The FK stays exactly as it is — an FK
    //     permits NULL — so a schedule-linked log still cascades with its
    //     schedule and nothing about the existing flow changes.
    //   • `equipmentId` says WHICH MACHINE the visit touched. A schedule-born
    //     log reaches its machine through the schedule; a job-born log cannot,
    //     and the whole point of the sheet is per-machine history.
    //   • `jobId` says which sheet wrote it, and (jobId, equipmentId) is UNIQUE,
    //     so "ปิดงาน" pressed twice CANNOT write a second set of logs — the
    //     structure refuses it, not a check someone can later forget. NULLs
    //     compare as distinct in a MySQL/TiDB unique index, so every pre-v38
    //     row (both columns NULL) is untouched by it.
    for (const columnDef of [
      "ADD COLUMN equipmentId VARCHAR(36) DEFAULT NULL",
      "ADD COLUMN jobId VARCHAR(36) DEFAULT NULL",
    ]) {
      try {
        await connection.query(`ALTER TABLE service_logs ${columnDef}`);
      } catch (error) {
        if (!isBenignSchemaError(error)) throw error;
      }
    }
    try {
      await connection.query(
        `ALTER TABLE service_logs MODIFY COLUMN scheduleId VARCHAR(36) NULL`
      );
    } catch (error) {
      if (!isBenignSchemaError(error)) throw error;
    }
    for (const indexDef of [
      "CREATE INDEX idx_sl_equipment ON service_logs (equipmentId)",
      "CREATE UNIQUE INDEX uq_sl_job_equipment ON service_logs (jobId, equipmentId)",
    ]) {
      try {
        await connection.query(indexDef);
      } catch (error) {
        if (!isBenignSchemaError(error)) throw error;
      }
    }

    // One row per printed sheet.
    //
    // NO FOREIGN KEYS AT ALL, on purpose — the same rule `task_links` and
    // `sales_records.quotationId` already follow. A sheet that has been printed,
    // signed and filed is a fact about the past: it must not vanish, or refuse
    // to open, because the appointment it came from was deleted, or because a
    // customer/company row was tidied up. `scheduleId` in particular is a plain
    // id + index, never an FK, precisely so deleting a schedule leaves the sheet
    // whole (the store treats "schedule not found" as normal, not an error).
    //
    // `technicianName` is DELIBERATELY allowed to be empty: the owner's rule is
    // "พิมพ์ชื่อเอง หรือถ้าไม่พิมก็เว้นไว้ให้ช่างไปเขียนเอง" — an empty value
    // means the printed sheet carries a RULED BLANK LINE for a pen, not a hole.
    //
    // `status`: 'issued' (printed, not yet been) → 'completed' (paper came back)
    // or 'cancelled'. History is written ONLY on the completed transition — see
    // serviceJobStore.completeJob.
    await connection.query(`
        CREATE TABLE IF NOT EXISTS service_jobs (
          id VARCHAR(36) PRIMARY KEY,
          jobNo VARCHAR(255) NOT NULL UNIQUE,
          companyId VARCHAR(255) NOT NULL,
          customerId VARCHAR(255) NOT NULL,
          jobDate VARCHAR(20) NOT NULL,
          technicianName VARCHAR(255) NOT NULL DEFAULT '',
          scheduleId VARCHAR(36) DEFAULT NULL,
          status VARCHAR(20) NOT NULL DEFAULT 'issued',
          workSummary TEXT NULL,
          customEquipments JSON NULL,
          completedAt VARCHAR(255) DEFAULT NULL,
          createdAt VARCHAR(255) NOT NULL,
          INDEX idx_sj_customer (customerId),
          INDEX idx_sj_status_date (status, jobDate),
          INDEX idx_sj_schedule (scheduleId),
          INDEX idx_sj_createdAt (createdAt)
        )
      `);
    // Also standalone: a database whose table predates one of these indexes
    // would never get it from CREATE TABLE IF NOT EXISTS. ER_DUP_KEYNAME on
    // the fresh-DB path is benign.
    for (const indexDef of [
      "CREATE INDEX idx_sj_customer ON service_jobs (customerId)",
      "CREATE INDEX idx_sj_status_date ON service_jobs (status, jobDate)",
      "CREATE INDEX idx_sj_schedule ON service_jobs (scheduleId)",
      "CREATE INDEX idx_sj_createdAt ON service_jobs (createdAt)",
    ]) {
      try {
        await connection.query(indexDef);
      } catch (error) {
        if (!isBenignSchemaError(error)) throw error;
      }
    }

    // v39: customEquipments JSON column for manually typed equipment
    try {
      await connection.query(
        `ALTER TABLE service_jobs ADD COLUMN IF NOT EXISTS customEquipments JSON NULL`
      );
    } catch (error) {
      if (!isBenignSchemaError(error)) throw error;
    }

    // The machines on a sheet — one site visit can cover several ("1 ใบใส่
    // หลายเครื่องได้"), which is the normal case, not the exception.
    //
    // PRIMARY KEY (jobId, equipmentId), keyed exactly like `alert_snoozes
    // (alertType, referenceId)` and `task_links`. That composite key is what
    // makes THE SAME MACHINE TWICE ON ONE SHEET impossible by structure —
    // a rule the database enforces on every writer forever, rather than an
    // if-statement that the next form to be written can forget.
    //
    // `sortOrder` fixes the printed order, so a sheet reprinted next year lists
    // its machines in the same order as the one the customer signed.
    await connection.query(`
        CREATE TABLE IF NOT EXISTS service_job_equipments (
          jobId VARCHAR(36) NOT NULL,
          equipmentId VARCHAR(36) NOT NULL,
          sortOrder INT NOT NULL DEFAULT 0,
          workNote TEXT NULL,
          PRIMARY KEY (jobId, equipmentId),
          INDEX idx_sje_equipment (equipmentId)
        )
      `);
    // Answers "every job sheet this machine has ever been on" for the equipment
    // history panel, which reads by equipmentId — the opposite direction to the
    // primary key.
    try {
      await connection.query(
        `CREATE INDEX idx_sje_equipment ON service_job_equipments (equipmentId)`
      );
    } catch (error) {
      if (!isBenignSchemaError(error)) throw error;
    }
    // v73: "งานที่ทำ", typed by the office per machine before the sheet is
    // issued. NULL (every earlier sheet) prints as the empty cell it always was.
    try {
      await connection.query(
        `ALTER TABLE service_job_equipments ADD COLUMN IF NOT EXISTS workNote TEXT NULL`
      );
    } catch (error) {
      if (!isBenignSchemaError(error)) throw error;
    }

    // v71: the people printed under a sheet's main contact ("ผู้ติดต่อเพิ่มเติม"),
    // in printed order. They used to live on the screen only, so a reopened sheet
    // had lost them and a reprint was not the paper the customer signed.
    //
    // Ids only — names and phones are read live from `customers`, like the main
    // contact's (the paper must say what the customer record says). The composite
    // key makes the same person twice on one sheet impossible by structure, as
    // `service_job_equipments` does for a machine; `customerId` is the same size
    // as `service_jobs.customerId`. No foreign key, as the rest of this group. The
    // index is inline because the table is brand new, and purely additive: the
    // bootstrap writes nothing into it — sheets saved before v71 have no rows.
    await connection.query(`
        CREATE TABLE IF NOT EXISTS service_job_contacts (
          jobId VARCHAR(36) NOT NULL,
          customerId VARCHAR(255) NOT NULL,
          sortOrder INT NOT NULL DEFAULT 0,
          PRIMARY KEY (jobId, customerId),
          INDEX idx_sjc_customer (customerId)
        )
      `);

    // ── Sales records (permanent, normalized — the source of truth for
    // analytics). Quotations are purged once past their retention window
    // (2 years — RETENTION_DAYS in app/api/quotations/cleanup/route.ts), so
    // they cannot be used for historical revenue reporting. This table stores
    // every closed deal with indexed columns for fast GROUP BY queries.
    await connection.query(`
        CREATE TABLE IF NOT EXISTS sales_records (
          id VARCHAR(36) PRIMARY KEY,
          salespersonId VARCHAR(255) NOT NULL DEFAULT '',
          customerId VARCHAR(255) NOT NULL DEFAULT '',
          companyId VARCHAR(255) NOT NULL DEFAULT '',
          productId VARCHAR(255) NOT NULL DEFAULT '',
          productName VARCHAR(255) NOT NULL DEFAULT '',
          categoryId INT DEFAULT NULL,
          qty INT NOT NULL DEFAULT 1,
          unitPrice DECIMAL(12,2) NOT NULL DEFAULT 0,
          totalAmount DECIMAL(12,2) NOT NULL DEFAULT 0,
          costAmount DECIMAL(12,2) NOT NULL DEFAULT 0,
          saleType VARCHAR(50) NOT NULL DEFAULT 'equipment',
          saleDate DATE NOT NULL,
          quotationRef VARCHAR(255) NOT NULL DEFAULT '',
          poRef VARCHAR(255) NOT NULL DEFAULT '',
          deliveryRef VARCHAR(255) NOT NULL DEFAULT '',
          invoiceRef VARCHAR(255) NOT NULL DEFAULT '',
          receiptRef VARCHAR(255) NOT NULL DEFAULT '',
          warrantyStartDate DATE DEFAULT NULL,
          warrantyEndDate DATE DEFAULT NULL,
          equipmentId VARCHAR(36) DEFAULT NULL,
          quotationId VARCHAR(36) DEFAULT NULL,
          note TEXT,
          createdAt VARCHAR(255) NOT NULL,
          INDEX idx_sr_saleDate (saleDate),
          INDEX idx_sr_salesperson (salespersonId),
          INDEX idx_sr_customer (customerId),
          INDEX idx_sr_company (companyId),
          INDEX idx_sr_product (productId),
          INDEX idx_sr_category (categoryId),
          INDEX idx_sr_quotation (quotationId)
        )
      `);
    try {
      await connection.query(
        `ALTER TABLE sales_records ADD INDEX idx_sr_company (companyId)`
      );
    } catch (error) {
      if (!isBenignSchemaError(error)) throw error;
    }
    // v21: Add costAmount column to existing sales_records tables
    try {
      await connection.query(
        `ALTER TABLE sales_records ADD COLUMN costAmount DECIMAL(12,2) NOT NULL DEFAULT 0`
      );
    } catch (error) {
      if (!isBenignSchemaError(error)) throw error;
    }

    // v22: Add saleType column to existing sales_records tables
    try {
      await connection.query(
        `ALTER TABLE sales_records ADD COLUMN saleType VARCHAR(50) NOT NULL DEFAULT 'equipment'`
      );
    } catch (error) {
      if (!isBenignSchemaError(error)) throw error;
    }

    // v23: Add document tracking and warranty fields to sales_records.
    // One ALTER per column (not a single multi-column ALTER): a multi-column
    // ALTER is one all-or-nothing statement, but on a database where an
    // earlier run got interrupted partway through applying it (crash, TiDB
    // splitting it into multiple internal DDL jobs), some of these columns
    // can already exist while others don't. Re-running the multi-column form
    // would hit ER_DUP_FIELDNAME on the FIRST already-existing column and
    // abort the whole statement — silently leaving the later columns missing
    // forever, since that error is swallowed as benign on every future run
    // too. Each column added (and checked) independently is re-runnable from
    // any partial state.
    for (const columnDef of [
      "ADD COLUMN IF NOT EXISTS poRef VARCHAR(255) NOT NULL DEFAULT ''",
      "ADD COLUMN IF NOT EXISTS deliveryRef VARCHAR(255) NOT NULL DEFAULT ''",
      "ADD COLUMN IF NOT EXISTS invoiceRef VARCHAR(255) NOT NULL DEFAULT ''",
      "ADD COLUMN IF NOT EXISTS receiptRef VARCHAR(255) NOT NULL DEFAULT ''",
      "ADD COLUMN IF NOT EXISTS warrantyStartDate DATE DEFAULT NULL",
      "ADD COLUMN IF NOT EXISTS warrantyEndDate DATE DEFAULT NULL",
    ]) {
      try {
        await connection.query(`ALTER TABLE sales_records ${columnDef}`);
      } catch (error) {
        if (!isBenignSchemaError(error)) throw error;
      }
    }

    // v33: link a sale back to the quotation it was created from. Deliberately
    // has NO FOREIGN KEY to `quotations`: quotations are hard-deleted by the
    // retention cron, and an FK would either block that purge or (with cascade)
    // destroy revenue rows along with it. The link is soft — a sale whose
    // quotation is gone still reads/edits normally, and `quotationRef` (the
    // document number as text) is always stored alongside it.
    try {
      await connection.query(
        `ALTER TABLE sales_records ADD COLUMN IF NOT EXISTS quotationId VARCHAR(36) DEFAULT NULL`
      );
    } catch (error) {
      if (!isBenignSchemaError(error)) throw error;
    }
    try {
      await connection.query(
        `CREATE INDEX idx_sr_quotation ON sales_records (quotationId)`
      );
    } catch (error) {
      if (!isBenignSchemaError(error)) throw error;
    }

    // ── Sale cost items — breakdown of costs per sale (transport, service,
    // repair, shipping, commission etc.). The parent sales_records.costAmount
    // is the cached SUM and is recalculated whenever items change.
    await connection.query(`
        CREATE TABLE IF NOT EXISTS sale_cost_items (
          id VARCHAR(36) PRIMARY KEY,
          salesRecordId VARCHAR(36) NOT NULL,
          costType VARCHAR(50) NOT NULL DEFAULT 'other',
          label VARCHAR(255) NOT NULL DEFAULT '',
          amount DECIMAL(12,2) NOT NULL DEFAULT 0,
          note TEXT,
          createdAt VARCHAR(255) NOT NULL,
          INDEX idx_sci_salesRecord (salesRecordId)
        )
      `);
    try {
      await connection.query(
        `ALTER TABLE sale_cost_items ADD CONSTRAINT fk_sci_sales FOREIGN KEY (salesRecordId) REFERENCES sales_records(id) ON DELETE CASCADE`
      );
    } catch (error) {
      if (!isBenignSchemaError(error)) throw error;
    }

    // ── Sale line items (v33) — one row per product line under a sales_record.
    // Created AFTER sales_records (and after sale_cost_items, which the backfill
    // below reads) so the FK's parent already exists on a fresh database.
    //
    // COST COMPOSITION RULE — `sales_records.costAmount` (the number every
    // profit/margin query and Chart 1 "ต้นทุนสินค้า" reads) is EXACTLY:
    //   SUM(sales_record_items.costAmount)                              per-line product cost
    //   + SUM(sale_cost_items.amount WHERE costType <> 'product_cost')  bill-level costs
    //                                                                   (ค่ารถ/ค่าคอม/ฯลฯ)
    // Product cost now lives on the line item ONLY: new write paths must not
    // create `product_cost` rows in sale_cost_items, and existing ones are kept
    // as history but excluded from the sum — otherwise product cost is counted
    // twice.
    //
    // Types mirror sales_records / sale_cost_items exactly. quotationItemId is
    // nullable (a hand-typed line has no source QuoteItem) and, like
    // sales_records.quotationId, carries no FK to quotations.
    await connection.query(`
        CREATE TABLE IF NOT EXISTS sales_record_items (
          id VARCHAR(36) PRIMARY KEY,
          salesRecordId VARCHAR(36) NOT NULL,
          productId VARCHAR(255) NOT NULL DEFAULT '',
          productName VARCHAR(255) NOT NULL DEFAULT '',
          categoryId INT DEFAULT NULL,
          qty INT NOT NULL DEFAULT 1,
          unitPrice DECIMAL(12,2) NOT NULL DEFAULT 0,
          totalAmount DECIMAL(12,2) NOT NULL DEFAULT 0,
          costAmount DECIMAL(12,2) NOT NULL DEFAULT 0,
          quotationItemId VARCHAR(64) DEFAULT NULL,
          sortOrder INT NOT NULL DEFAULT 0,
          createdAt VARCHAR(255) NOT NULL,
          INDEX idx_sri_salesRecord (salesRecordId),
          INDEX idx_sri_product (productId),
          INDEX idx_sri_category (categoryId),
          INDEX idx_sri_quotationItem (quotationItemId)
        )
      `);
    // Also create each index standalone: a database whose table predates one of
    // them (partially applied earlier run) would never get it from CREATE TABLE
    // IF NOT EXISTS. ER_DUP_KEYNAME on the fresh-DB path is benign.
    for (const indexDef of [
      "CREATE INDEX idx_sri_salesRecord ON sales_record_items (salesRecordId)",
      "CREATE INDEX idx_sri_product ON sales_record_items (productId)",
      "CREATE INDEX idx_sri_category ON sales_record_items (categoryId)",
      "CREATE INDEX idx_sri_quotationItem ON sales_record_items (quotationItemId)",
    ]) {
      try {
        await connection.query(indexDef);
      } catch (error) {
        if (!isBenignSchemaError(error)) throw error;
      }
    }
    try {
      await connection.query(
        `ALTER TABLE sales_record_items ADD CONSTRAINT fk_sri_sales FOREIGN KEY (salesRecordId) REFERENCES sales_records(id) ON DELETE CASCADE`
      );
    } catch (error) {
      if (!isBenignSchemaError(error)) throw error;
    }

    // v24: Add expenses table for general business expenses
    await connection.query(`
        CREATE TABLE IF NOT EXISTS expenses (
          id VARCHAR(36) PRIMARY KEY,
          title VARCHAR(255) NOT NULL,
          amount DECIMAL(12,2) NOT NULL DEFAULT 0,
          expenseDate DATE NOT NULL,
          category VARCHAR(100) NOT NULL DEFAULT '',
          note TEXT,
          createdAt VARCHAR(255) NOT NULL,
          INDEX idx_exp_date (expenseDate)
        )
      `);

    // ── Alert Snoozes ──────────────────────────────────────────────────────────
    await connection.query(`
        CREATE TABLE IF NOT EXISTS alert_snoozes (
          alertType VARCHAR(50) NOT NULL,
          referenceId VARCHAR(255) NOT NULL,
          snoozeUntil VARCHAR(255) NOT NULL,
          createdAt VARCHAR(255) NOT NULL,
          PRIMARY KEY (alertType, referenceId),
          INDEX idx_alert_snoozes_until (snoozeUntil)
        )
      `);

    // ── CRM task board (v35): topics + manual tasks + cross-entity links ─────
    //
    // These three tables back the hand-written "things I need to remember" board
    // on /crm/alerts, which is a separate system from the automatic alert feed:
    // nothing here is ever created, closed or deleted by the system.

    // Topics are DATA, not an enum — the owner adds/renames/recolours/reorders
    // them at runtime, so they cannot live as a constant in the code.
    // `color` holds a TOKEN ("blue", "amber", …) that the UI maps to a class;
    // a raw CSS value from a user must never reach a style/class attribute.
    // Retiring a topic is `isActive = 0`, never a DELETE, so the tasks filed
    // under it keep their label.
    //
    // `icon` and `name` PIN utf8mb4 EXPLICITLY (v36). Every other column in
    // this file inherits the database's default charset, which has always been
    // fine because Thai is 3 bytes and fits utf8mb3 — but an emoji is FOUR, and
    // this is the first column in the app that is required to hold one. On a
    // database whose default is utf8mb3 an unpinned column either rejects the
    // whole INSERT (strict mode, which TiDB sets by default: ERROR 1366
    // "Incorrect string value: '\xF0\x9F...' for column 'icon'") or silently
    // stores '?' — i.e. exactly "I saved a topic and it failed" / "the emoji
    // came out as something else". Pinning costs nothing when the default is
    // already utf8mb4, and removes the failure mode when it is not.
    await connection.query(`
        CREATE TABLE IF NOT EXISTS task_topics (
          id INT PRIMARY KEY,
          name VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
          icon VARCHAR(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '',
          color VARCHAR(32) NOT NULL DEFAULT '',
          sortOrder INT DEFAULT 0,
          isActive TINYINT(1) NOT NULL DEFAULT 1,
          createdAt VARCHAR(255) NOT NULL,
          INDEX idx_tt_active_sort (isActive, sortOrder)
        )
      `);
    // Also create the index standalone: a database whose table predates it
    // (partially applied earlier run) would never get it from CREATE TABLE
    // IF NOT EXISTS. ER_DUP_KEYNAME on the fresh-DB path is benign.
    try {
      await connection.query(
        `CREATE INDEX idx_tt_active_sort ON task_topics (isActive, sortOrder)`
      );
    } catch (error) {
      if (!isBenignSchemaError(error)) throw error;
    }

    // `dueDate` is nullable ON PURPOSE: a note with no deadline is a complete,
    // valid task ("call this customer back sometime"), and only tasks that have
    // a due date which has already arrived are counted by the bell.
    // `topicId` is a soft reference with no FK — see the task_links note below
    // for why this whole table group avoids foreign keys.
    await connection.query(`
        CREATE TABLE IF NOT EXISTS crm_tasks (
          id VARCHAR(36) PRIMARY KEY,
          topicId INT NOT NULL,
          title VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
          detail TEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL,
          dueDate VARCHAR(20) DEFAULT NULL,
          status VARCHAR(20) NOT NULL DEFAULT 'pending',
          completedAt VARCHAR(255) DEFAULT NULL,
          createdAt VARCHAR(255) NOT NULL,
          INDEX idx_ct_status_due (status, dueDate),
          INDEX idx_ct_topic (topicId),
          INDEX idx_ct_createdAt (createdAt)
        )
      `);
    for (const indexDef of [
      "CREATE INDEX idx_ct_status_due ON crm_tasks (status, dueDate)",
      "CREATE INDEX idx_ct_topic ON crm_tasks (topicId)",
      "CREATE INDEX idx_ct_createdAt ON crm_tasks (createdAt)",
    ]) {
      try {
        await connection.query(indexDef);
      } catch (error) {
        if (!isBenignSchemaError(error)) throw error;
      }
    }

    // Polymorphic link rows, keyed like `alert_snoozes (alertType, referenceId)`.
    //
    // NO FOREIGN KEY ON THIS TABLE AT ALL — not on `targetId`, and deliberately
    // NOT on `taskId` either, so the whole table follows ONE rule instead of
    // two. `targetId` must stay soft because the targets die independently of
    // the task: quotations are hard-deleted by the 2-year retention cron, and an
    // FK would either block that purge or (with ON DELETE CASCADE) quietly
    // destroy the link — and with it the only record of what the task was about.
    // The same reasoning already governs `sales_records.quotationId` and
    // `customer_equipments.salesRecordId`. Extending it to `taskId` costs one
    // explicit DELETE: deleting a task removes its own link rows in the SAME
    // withTransaction (see taskStore.deleteTask); nothing cascades on its own,
    // and nothing here is ever cleaned up automatically — a link whose target
    // has been purged is KEPT and rendered as "ถูกลบแล้ว".
    //
    // `label` is a SNAPSHOT taken at link time (customer name, product + S/N,
    // quotation docNo, document title) and is deliberately NEVER re-synced with
    // the target. Display prefers the target's CURRENT name while the target
    // still exists and falls back to this snapshot once it is gone — which is
    // the entire point: it is what keeps a chip readable after its target has
    // been deleted or purged.
    await connection.query(`
        CREATE TABLE IF NOT EXISTS task_links (
          taskId VARCHAR(36) NOT NULL,
          targetType VARCHAR(20) NOT NULL,
          targetId VARCHAR(255) NOT NULL,
          label VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '',
          createdAt VARCHAR(255) NOT NULL,
          PRIMARY KEY (taskId, targetType, targetId),
          INDEX idx_tl_target (targetType, targetId)
        )
      `);
    try {
      await connection.query(
        `CREATE INDEX idx_tl_target ON task_links (targetType, targetId)`
      );
    } catch (error) {
      if (!isBenignSchemaError(error)) throw error;
    }

    // ── v36: pin utf8mb4 on the columns that hold what a PERSON typed ────────
    //
    // Repairs a table this bootstrap already created on an existing database:
    // CREATE TABLE IF NOT EXISTS never revisits a table that is already there,
    // so the explicit charsets added above only reach a brand-new install.
    // Widening utf8mb3 → utf8mb4 keeps every byte already stored (utf8mb3 is a
    // strict subset) and is a no-op where the column is utf8mb4 already.
    //
    // Deliberately NOT fatal. An unconverted column is precisely today's state,
    // which the whole app tolerates; taking the entire CMS down (bootstrap
    // failing = every route 500s) because one emoji column could not be
    // widened would be far worse than the bug being fixed. It is logged loudly
    // instead, and none of these columns is part of an index, so no key-length
    // limit can be hit.
    for (const alter of [
      `ALTER TABLE task_topics MODIFY name VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL`,
      `ALTER TABLE task_topics MODIFY icon VARCHAR(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT ''`,
      `ALTER TABLE crm_tasks MODIFY title VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL`,
      `ALTER TABLE crm_tasks MODIFY detail TEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL`,
      `ALTER TABLE task_links MODIFY label VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT ''`,
    ]) {
      try {
        await connection.query(alter);
      } catch (error) {
        if (isBenignSchemaError(error)) continue;
        console.error(
          `Could not widen a task-board column to utf8mb4 — emoji may not survive a save. Statement: ${alter}`,
          error
        );
      }
    }

    // ── Seed the five default topics — ONLY while the table is fully empty ────
    //
    // The guard covers the WHOLE table, and is NOT a per-id `INSERT IGNORE`.
    // Seeding row-by-row would resurrect a topic the admin deleted, and
    // re-assert a name/colour/emoji he changed, on the next deploy — the seed
    // only ever describes the state of a brand-new installation. Rows that
    // already exist (renamed, recoloured, hidden with isActive = 0, or deleted
    // outright) are therefore left exactly as they are.
    //
    // v36: the guard is now a SEPARATE read followed by a plain multi-row
    // VALUES insert. It used to be one `INSERT ... SELECT ... FROM (SELECT ...
    // UNION ALL ...) AS seed WHERE NOT EXISTS (SELECT 1 FROM task_topics)` —
    // a statement whose guard subquery reads the very table the statement
    // writes. MySQL does run that correctly (verified against 9.7: five rows on
    // an empty table, zero on a re-run), but it is the shape MySQL documents
    // under "you cannot modify a table and select from the same table in a
    // subquery", its outcome depends on whether the optimizer materializes the
    // derived table, and neither property is something a mocked-DB test in this
    // repo can pin down — nor something TiDB has to share. Two plain statements
    // depend on none of it. withTransaction() cannot be used here because it
    // awaits the very init promise this bootstrap is fulfilling.
    const [seededRows] = await connection.query<RowDataPacket[]>(
      "SELECT 1 FROM task_topics LIMIT 1"
    );
    if (seededRows.length === 0) {
      // Colour must be a token the UI can actually render (TASK_TOPIC_COLORS in
      // app/lib/types.ts). v35 shipped 'emerald' and 'violet', which are not in
      // that list, so those two topics drew neutral grey everywhere.
      const defaultTopics: Array<[number, string, string, string, number]> = [
        [1, "โทรหาลูกค้า", "📞", "blue", 1],
        [2, "นัดเข้าไปหาลูกค้า", "🚗", "green", 2],
        [3, "รอทำใบเสนอราคา", "📄", "amber", 3],
        [4, "นัดเข้า Service", "🔧", "purple", 4],
        [5, "อื่นๆ", "📌", "slate", 5],
      ];
      const seededAt = new Date().toISOString();
      try {
        await connection.query(
          `INSERT INTO task_topics (id, name, icon, color, sortOrder, isActive, createdAt)
           VALUES ${defaultTopics.map(() => "(?, ?, ?, ?, ?, 1, ?)").join(", ")}`,
          defaultTopics.flatMap(([id, name, icon, color, sortOrder]) => [
            id,
            name,
            icon,
            color,
            sortOrder,
            seededAt,
          ])
        );
      } catch (error) {
        // Two instances booting at once legitimately race here: both see an
        // empty table and both try to insert ids 1-5. The loser hits a
        // duplicate primary key / lock timeout / TiDB write conflict — in every
        // one of those cases the winner wrote exactly these same rows, so
        // standing down is correct and must NOT fail the whole bootstrap.
        if (!isConcurrentWriteError(error)) throw error;
        // ...but "the winner owns it" is a CLAIM, and it is only true if the
        // rows are actually there now. Verify before standing down: TiDB
        // reports "Information schema is changed ... try again later" for DML
        // that follows DDL closely — exactly this statement's position in the
        // bootstrap — and that message matches the concurrent-write hints. Left
        // unchecked, one such error would leave the board with NO topics AT ALL
        // and nothing would ever say so: schema_version gets stamped and the
        // seed is never attempted again.
        const [afterRows] = await connection.query<RowDataPacket[]>(
          "SELECT 1 FROM task_topics LIMIT 1"
        );
        if (afterRows.length === 0) throw error;
        console.warn(
          "task_topics seed lost a race with a concurrent bootstrap; the other instance owns it:",
          (error as { code?: string }).code
        );
      }
    }

    // v36 repair: v35 seeded topics 2 and 4 with the colour tokens 'emerald'
    // and 'violet', neither of which the app has ever had — they render neutral
    // grey, and `cleanColor` REJECTS them, so the admin cannot even save an
    // edit to such a row without the modal quietly switching its colour. No UI
    // can produce either value, so a row still holding one came from that seed
    // and nothing else: mapping them onto the nearest real tokens repairs what
    // was shipped without touching a colour anybody chose.
    for (const [shipped, replacement] of [
      ["emerald", "green"],
      ["violet", "purple"],
    ]) {
      await connection.query("UPDATE task_topics SET color = ? WHERE color = ?", [
        replacement,
        shipped,
      ]);
    }

    // ── Recurring expense templates (v29) ────────────────────────────────────
    // A template for a monthly cost (rent, salary, ...) that repeats every
    // month with the same amount. Generation is a manual, explicit admin
    // action (POST .../recurring/generate) — never a silent background cron
    // — so a real `expenses` row only ever appears because someone clicked
    // the button, matching the project-wide "never lose/silently mutate
    // financial data" rule. lastGeneratedMonth ("YYYY-MM") prevents
    // generating the same template twice for the same month.
    await connection.query(`
        CREATE TABLE IF NOT EXISTS recurring_expenses (
          id VARCHAR(36) PRIMARY KEY,
          title VARCHAR(255) NOT NULL,
          amount DECIMAL(12,2) NOT NULL DEFAULT 0,
          category VARCHAR(100) NOT NULL DEFAULT '',
          note TEXT,
          active BOOLEAN NOT NULL DEFAULT TRUE,
          lastGeneratedMonth VARCHAR(7),
          createdAt VARCHAR(255) NOT NULL
        )
      `);

    // Traceability only — which recurring template (if any) generated a given
    // expense row. ON DELETE SET NULL: deleting a template must never delete
    // (or otherwise touch) the real expense rows it already generated.
    try {
      await connection.query(
        `ALTER TABLE expenses ADD COLUMN recurringExpenseId VARCHAR(36) DEFAULT NULL`
      );
    } catch (error) {
      if (!isBenignSchemaError(error)) throw error;
    }
    try {
      await connection.query(
        `ALTER TABLE expenses ADD CONSTRAINT fk_exp_recurring FOREIGN KEY (recurringExpenseId) REFERENCES recurring_expenses(id) ON DELETE SET NULL`
      );
    } catch (error) {
      if (!isBenignSchemaError(error)) throw error;
    }

    // ── v33 backfill: one line item per pre-existing sale ──────────────────
    // Runs after ALL v33 DDL above, so both sales_record_items and
    // sale_cost_items exist. Reporting queries move to sales_record_items in
    // this release, so a sale left without a line item would silently drop its
    // revenue from "สินค้าขายดี" / "รายได้ตามหมวดหมู่" — hence NO filter here:
    // every sale is covered, including saleType='service' and rows with an
    // empty productId (they land in the existing "ไม่ระบุสินค้า"/"ไม่ระบุหมวด"
    // buckets, which is what the pre-migration queries already did).
    //
    // Purely additive and idempotent: a single INSERT ... SELECT guarded by
    // WHERE NOT EXISTS, so a sale that already has ANY line item is skipped and
    // a second run inserts nothing. It never UPDATEs or DELETEs a row in any
    // table — sales_records.totalAmount/costAmount and sale_cost_items are left
    // exactly as they are.
    //
    // costAmount is the product-cost SHARE of the old cached total, i.e. the old
    // sales_records.costAmount minus the bill-level cost items that keep living
    // in sale_cost_items — so the composition rule above reproduces the very
    // same total and no historical figure moves. Legacy `product_cost` rows are
    // intentionally NOT subtracted (they are no longer summed) and NOT deleted.
    // GREATEST(0, …) guards the odd legacy row whose cost items already exceed
    // the cached total, which would otherwise write a negative cost.
    //
    // ids: the sale's OWN id is reused as its backfilled line item's id instead
    // of UUID() (which TiDB does support). It is deterministic, so if two
    // instances boot and run this at the same time the loser collides on the
    // PRIMARY KEY and writes nothing, rather than inserting a SECOND line item
    // for the same sale under a fresh random id — a duplicate that would double
    // that sale's historical revenue with no unique constraint to catch it.
    // Line items created from here on still use crypto.randomUUID() in the app.
    //
    // A single statement is atomic on its own; withTransaction() cannot be used
    // here because it awaits the very init promise this bootstrap is fulfilling.
    try {
      await connection.query(`
        INSERT INTO sales_record_items
          (id, salesRecordId, productId, productName, categoryId, qty,
           unitPrice, totalAmount, costAmount, quotationItemId, sortOrder, createdAt)
        SELECT
          sr.id,
          sr.id,
          sr.productId,
          sr.productName,
          sr.categoryId,
          sr.qty,
          sr.unitPrice,
          sr.totalAmount,
          GREATEST(0, sr.costAmount - COALESCE((
            SELECT SUM(sci.amount)
            FROM sale_cost_items sci
            WHERE sci.salesRecordId = sr.id
              AND sci.costType <> 'product_cost'
          ), 0)),
          NULL,
          0,
          sr.createdAt
        FROM sales_records sr
        WHERE NOT EXISTS (
          SELECT 1 FROM sales_record_items sri WHERE sri.salesRecordId = sr.id
        )
      `);
    } catch (error) {
      // Only a concurrent bootstrap racing us is benign — the other instance is
      // writing (or already wrote) exactly these rows, so failing the whole
      // bootstrap over it would take the app down for nothing. Any other error
      // propagates, so schema_version is never stamped over a skipped backfill.
      if (!isConcurrentWriteError(error)) throw error;
      console.warn(
        "v33 line-item backfill lost a race with a concurrent bootstrap; the other instance owns it:",
        (error as { code?: string }).code
      );
    }

    // ── v47: asset register + stock (lib/inventoryStore.ts) ───────────────
    // One set of tables for both pages, told apart by `kind` ('asset' |
    // 'stock'): the two registers are identical in shape, and keeping them in
    // the same tables means one store, one set of routes, one UI. Keeping them
    // apart is the store's job — every query filters on kind, and an item only
    // ever joins a group of its own kind. Like the task board, NO foreign keys:
    // a group is deleted only when empty (checked in the store's transaction),
    // an item's events go in the same transaction as the item, and
    // `supplierId` is a soft link to `suppliers` (deleting a supplier keeps
    // the name the item carries in `supplierName`).
    //
    // Every column a person types into is utf8mb4 (see the task board above).
    // Dates are "YYYY-MM-DD" VARCHARs, compared lexically, like crm_tasks.
    await connection.query(`
        CREATE TABLE IF NOT EXISTS inventory_groups (
          id VARCHAR(36) PRIMARY KEY,
          kind VARCHAR(10) NOT NULL,
          name VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
          brand VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '',
          model VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '',
          category VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '',
          note TEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL,
          createdAt VARCHAR(255) NOT NULL,
          updatedAt VARCHAR(255) NOT NULL,
          INDEX idx_ig_kind (kind)
        )
      `);
    // `code` ("AS-0001" / "ST-0001") is handed out from inventory_counters and
    // never reused; `seq` is its number, for sorting. `statusParty` /
    // `statusDate` carry the extra fields of the current status (borrower +
    // return date, repair shop, reserved for, sold to + date, disposal date) —
    // what each means is lib/inventoryStatus.ts's, and the store clears them
    // whenever the status does not use them.
    await connection.query(`
        CREATE TABLE IF NOT EXISTS inventory_items (
          id VARCHAR(36) PRIMARY KEY,
          kind VARCHAR(10) NOT NULL,
          groupId VARCHAR(36) NOT NULL,
          code VARCHAR(20) NOT NULL,
          seq INT NOT NULL,
          serialNumber VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '',
          purchaseDate VARCHAR(10) NOT NULL,
          price DECIMAL(12,2) NOT NULL DEFAULT 0,
          supplierId VARCHAR(255) DEFAULT NULL,
          supplierName VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '',
          location VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '',
          custodian VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '',
          warrantyUntil VARCHAR(10) DEFAULT NULL,
          status VARCHAR(20) NOT NULL,
          statusParty VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '',
          statusDate VARCHAR(10) DEFAULT NULL,
          note TEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL,
          createdAt VARCHAR(255) NOT NULL,
          updatedAt VARCHAR(255) NOT NULL,
          UNIQUE INDEX idx_ii_kind_code (kind, code),
          INDEX idx_ii_group (groupId),
          INDEX idx_ii_kind_status (kind, status)
        )
      `);
    // The timeline of one item: written by the store in the same transaction
    // as the change it records, never edited, deleted with its item.
    await connection.query(`
        CREATE TABLE IF NOT EXISTS inventory_events (
          id VARCHAR(36) PRIMARY KEY,
          itemId VARCHAR(36) NOT NULL,
          kind VARCHAR(10) NOT NULL,
          eventType VARCHAR(20) NOT NULL,
          fromValue VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '',
          toValue VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '',
          detail VARCHAR(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '',
          createdAt VARCHAR(255) NOT NULL,
          INDEX idx_ie_item (itemId)
        )
      `);
    // The last code number handed out per kind. Only ever goes up, so a code
    // whose item was deleted is never given to another.
    await connection.query(`
        CREATE TABLE IF NOT EXISTS inventory_counters (
          kind VARCHAR(10) PRIMARY KEY,
          lastNo INT NOT NULL DEFAULT 0
        )
      `);
    for (const indexDef of [
      "CREATE INDEX idx_ig_kind ON inventory_groups (kind)",
      "CREATE UNIQUE INDEX idx_ii_kind_code ON inventory_items (kind, code)",
      "CREATE INDEX idx_ii_group ON inventory_items (groupId)",
      "CREATE INDEX idx_ii_kind_status ON inventory_items (kind, status)",
      "CREATE INDEX idx_ie_item ON inventory_events (itemId)",
    ]) {
      try {
        await connection.query(indexDef);
      } catch (error) {
        if (!isBenignSchemaError(error)) throw error;
      }
    }

    // ── v50: accounting module (lib/accounting/*, ARCHITECTURE.md §8g) ─────
    await createAccountingTables(connection);

    // ── v51: a sale knows its DEAL (the customer PO it was delivered from) ──
    // Every delivery of one PO is its own sale (its own date, machines and
    // costs), and the dashboard counts them as ONE deal:
    // COUNT(DISTINCT COALESCE(dealId, id)). NULL for every other sale.
    for (const statement of [
      "ALTER TABLE sales_records ADD COLUMN IF NOT EXISTS dealId VARCHAR(36) DEFAULT NULL",
      "CREATE INDEX idx_sr_deal ON sales_records (dealId)",
    ]) {
      try {
        await connection.query(statement);
      } catch (error) {
        if (!isBenignSchemaError(error)) throw error;
      }
    }

    // ── v52: a customer PO's payment plan (แผนเก็บเงิน — §8g step 6) ───────
    // What the customer is to pay and when: a deposit before delivery, or
    // collected on the invoices. Its status is worked out from the money
    // actually received, so nothing here goes stale. Deleted with its PO.
    await connection.query(`
      CREATE TABLE IF NOT EXISTS acc_plan_items (
        id VARCHAR(36) PRIMARY KEY,
        salesOrderId VARCHAR(36) NOT NULL,
        sortOrder INT NOT NULL DEFAULT 0,
        label VARCHAR(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
        stage VARCHAR(10) NOT NULL,
        amountSatang BIGINT NOT NULL,
        dueDate VARCHAR(10) DEFAULT NULL,
        INDEX idx_api_so (salesOrderId)
      )
    `);
    try {
      await connection.query("CREATE INDEX idx_api_so ON acc_plan_items (salesOrderId)");
    } catch (error) {
      if (!isBenignSchemaError(error)) throw error;
    }

    // ── v53: billing notes (ใบวางบิล — §8g step 7) ──────────────────────────
    // A billing note lists the invoices it bills (and how much of each, as
    // billed). Money received against it is one payment row PER INVOICE —
    // tied together by `groupId`, under one receipt — each knowing its own
    // share of VAT (`vatSatang`): a receipt covering several invoices cannot
    // say how much of its VAT belongs to which.
    await connection.query(`
      CREATE TABLE IF NOT EXISTS acc_billing_items (
        id VARCHAR(36) PRIMARY KEY,
        billingNoteId VARCHAR(36) NOT NULL,
        invoiceId VARCHAR(36) NOT NULL,
        sortOrder INT NOT NULL DEFAULT 0,
        amountSatang BIGINT NOT NULL,
        INDEX idx_abi_bn (billingNoteId),
        INDEX idx_abi_inv (invoiceId)
      )
    `);
    for (const statement of [
      "ALTER TABLE acc_payments ADD COLUMN IF NOT EXISTS vatSatang BIGINT DEFAULT NULL",
      "ALTER TABLE acc_payments ADD COLUMN IF NOT EXISTS groupId VARCHAR(36) DEFAULT NULL",
      "CREATE INDEX idx_abi_bn ON acc_billing_items (billingNoteId)",
      "CREATE INDEX idx_abi_inv ON acc_billing_items (invoiceId)",
      "CREATE INDEX idx_ap_bn ON acc_payments (billingNoteId)",
      "CREATE INDEX idx_ap_group ON acc_payments (groupId)",
    ]) {
      try {
        await connection.query(statement);
      } catch (error) {
        if (!isBenignSchemaError(error)) throw error;
      }
    }

    // ── v54: credit notes (ใบลดหนี้ — §8g step 8) ───────────────────────────
    // An invoice keeps what its issued credit notes took off it (VAT
    // included, and the VAT of it) — a cache with one writer, re-summed like
    // paidSatang. A credit note keeps the value it was set against as printed
    // (มูลค่าตามใบกำกับภาษีเดิม — the law asks for it on the paper).
    for (const statement of [
      "ALTER TABLE acc_documents ADD COLUMN IF NOT EXISTS creditedSatang BIGINT NOT NULL DEFAULT 0",
      "ALTER TABLE acc_documents ADD COLUMN IF NOT EXISTS creditedVatSatang BIGINT NOT NULL DEFAULT 0",
      "ALTER TABLE acc_documents ADD COLUMN IF NOT EXISTS refValueSatang BIGINT DEFAULT NULL",
    ]) {
      try {
        await connection.query(statement);
      } catch (error) {
        if (!isBenignSchemaError(error)) throw error;
      }
    }

    // ── v56: วันวางบิล (the owner, 2026-11-23) ─────────────────────────────
    // The day an invoice's bill is to be handed to the customer — internal,
    // never printed. The CRM alert opens BILLING_REMINDER_LEAD_DAYS before it
    // and reads the invoices by it on every bell poll, hence the index.
    for (const statement of [
      "ALTER TABLE acc_documents ADD COLUMN IF NOT EXISTS billingDate VARCHAR(10) DEFAULT NULL",
      "CREATE INDEX idx_acc_billing_date ON acc_documents (docType, billingDate)",
    ]) {
      try {
        await connection.query(statement);
      } catch (error) {
        if (!isBenignSchemaError(error)) throw error;
      }
    }

    // ── v57: เซลล์ผู้ดูแล (the owner, 2026-11-24) ──────────────────────────
    // The salesperson who looks after a company — optional, one per company.
    // No FK, like sales_records: deleting the salesperson sets it back to
    // NULL (salesStore.deleteSalesperson).
    for (const statement of [
      "ALTER TABLE companies ADD COLUMN IF NOT EXISTS salespersonId VARCHAR(255) DEFAULT NULL",
    ]) {
      try {
        await connection.query(statement);
      } catch (error) {
        if (!isBenignSchemaError(error)) throw error;
      }
    }

    // ── v58: ค่าคอมมิชชั่น — whose commission a customer PO is (§8h) ─────────
    // 'ford' | 'tor' (ลูกค้าฟอร์ด / ลูกค้าพี่ต่อ), chosen by hand on the PO —
    // the owner, 2026-11-25. NULL until chosen.
    for (const statement of [
      "ALTER TABLE acc_documents ADD COLUMN IF NOT EXISTS commissionOf VARCHAR(10) DEFAULT NULL",
    ]) {
      try {
        await connection.query(statement);
      } catch (error) {
        if (!isBenignSchemaError(error)) throw error;
      }
    }

    // ── v59: the commission rate table (§8h) ───────────────────────────────
    // Sets by the month they start (the 1st). Append-only: every save, and
    // every removal (removed = 1), is a row; the newest row of a month is that
    // month's set. Changed only with the owner's emailed code.
    await connection.query(`
      CREATE TABLE IF NOT EXISTS acc_commission_rates (
        id VARCHAR(36) PRIMARY KEY,
        effectiveMonth VARCHAR(7) NOT NULL,
        rulesJson TEXT NOT NULL,
        removed TINYINT(1) NOT NULL DEFAULT 0,
        createdAt VARCHAR(30) NOT NULL,
        createdBy VARCHAR(255) NOT NULL,
        INDEX idx_acr_month (effectiveMonth, createdAt)
      )
    `);
    try {
      await connection.query("CREATE INDEX idx_acr_month ON acc_commission_rates (effectiveMonth, createdAt)");
    } catch (error) {
      if (!isBenignSchemaError(error)) throw error;
    }

    // ── v60: commission paid-out marks (§8h) ───────────────────────────────
    // One row per mark, the amounts LOCKED as they were when it was paid (a
    // later change shows as a difference, never rewrites them). Undone with a
    // reason (voidedAt), never deleted. Read by PO, and by the day it was paid.
    await connection.query(`
      CREATE TABLE IF NOT EXISTS acc_commission_payouts (
        id VARCHAR(36) PRIMARY KEY,
        salesOrderId VARCHAR(36) NOT NULL,
        kind VARCHAR(10) NOT NULL,
        poMonth VARCHAR(7) NOT NULL,
        profitSatang BIGINT NOT NULL,
        ladderFromSatang BIGINT DEFAULT NULL,
        ladderToSatang BIGINT DEFAULT NULL,
        fordSatang BIGINT NOT NULL,
        torSatang BIGINT NOT NULL,
        companySatang BIGINT NOT NULL,
        rateSetId VARCHAR(36) DEFAULT NULL,
        paidDate VARCHAR(10) NOT NULL,
        createdAt VARCHAR(30) NOT NULL,
        createdBy VARCHAR(255) NOT NULL,
        voidedAt VARCHAR(30) DEFAULT NULL,
        voidedBy VARCHAR(255) DEFAULT NULL,
        voidReason VARCHAR(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
        INDEX idx_acp_so (salesOrderId),
        INDEX idx_acp_paid (paidDate)
      )
    `);
    for (const statement of [
      "CREATE INDEX idx_acp_so ON acc_commission_payouts (salesOrderId)",
      "CREATE INDEX idx_acp_paid ON acc_commission_payouts (paidDate)",
    ]) {
      try {
        await connection.query(statement);
      } catch (error) {
        if (!isBenignSchemaError(error)) throw error;
      }
    }

    // ── v61: a line's own withholding rate (the owner, 2026-12-08) ─────────
    // A billing note of typed items has each line's หัก ณ ที่จ่าย chosen one by
    // one (0 / 1 / 2 / 3 / 5, or a customer's own rate). NULL = no rate of its
    // own — every invoice and PO line, whose withholding is worked out on the
    // services at the customer's usual rate when money is received.
    for (const statement of [
      "ALTER TABLE acc_document_lines ADD COLUMN IF NOT EXISTS whtPercent DECIMAL(5,2) DEFAULT NULL",
    ]) {
      try {
        await connection.query(statement);
      } catch (error) {
        if (!isBenignSchemaError(error)) throw error;
      }
    }

    // ── v62: a line's own description (the owner, 2026-12-10) ──────────────
    // The second line printed under an item's name on the invoice and the
    // billing note ("เครื่อง Thickness" / "0.001 ความละเอียด"), as the owner's
    // FlowAccount sample has it. The name itself — used for the dashboard
    // sale, the machine register and the lists — stays as it is. '' = none.
    for (const statement of [
      "ALTER TABLE acc_document_lines ADD COLUMN IF NOT EXISTS description VARCHAR(1000) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT ''",
    ]) {
      try {
        await connection.query(statement);
      } catch (error) {
        if (!isBenignSchemaError(error)) throw error;
      }
    }

    // ── v63: a document's own หมายเหตุ (the owner, 2026-12-12) ─────────────
    // The owner's FlowAccount credit-note sample prints "สาเหตุ: <the reason>",
    // a blank line, then a separate free note. `note` stays the reason of a
    // credit note (nothing is moved); `remark` is that free note — '' = none.
    // The debit note will use it too.
    for (const statement of [
      "ALTER TABLE acc_documents ADD COLUMN IF NOT EXISTS remark VARCHAR(1000) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT ''",
    ]) {
      try {
        await connection.query(statement);
      } catch (error) {
        if (!isBenignSchemaError(error)) throw error;
      }
    }

    // ── v64: what an invoice's debit notes added to it (the owner, 2026-12-11) ──
    // The debit note (ใบเพิ่มหนี้) adds to the ORIGINAL invoice, so what the
    // invoice owes becomes total − credited + debited − paid, and the extra is
    // collected through the invoice's own รับชำระ, receipt and billing note.
    // Like creditedSatang (v54), the invoice keeps what its issued debit notes
    // added — VAT included, and the VAT of it — as a cache with ONE writer
    // (recomputeDebitedTx), a full re-sum. 0 on every row until a debit note is
    // issued. ALTERs only, as v54's: they run on a fresh database too.
    for (const statement of [
      "ALTER TABLE acc_documents ADD COLUMN IF NOT EXISTS debitedSatang BIGINT NOT NULL DEFAULT 0",
      "ALTER TABLE acc_documents ADD COLUMN IF NOT EXISTS debitedVatSatang BIGINT NOT NULL DEFAULT 0",
    ]) {
      try {
        await connection.query(statement);
      } catch (error) {
        if (!isBenignSchemaError(error)) throw error;
      }
    }

    // ── v65: a salesperson's signature picture (the owner, 2026-12-13) ──
    // The address of a picture in the Cloudinary folder samples/mycom/signatures
    // (lib/uploadLimits.ts isSignatureUrl is its shape), printed on the
    // quotation. NULL = none, which is every row until someone uploads one.
    // An ALTER only — the CREATE TABLE above is unchanged, so a fresh database
    // gets the column the way an existing one does. Not in PLAIN_TEXT_COLUMNS:
    // it is an address, checked by shape, never entity-escaped.
    for (const statement of [
      "ALTER TABLE salespeople ADD COLUMN IF NOT EXISTS signatureUrl VARCHAR(1000) DEFAULT NULL",
    ]) {
      try {
        await connection.query(statement);
      } catch (error) {
        if (!isBenignSchemaError(error)) throw error;
      }
    }

    // ── v66: who has been told about the 6-year delete (the owner, 2026-12-14) ──
    // Accounting documents are kept 6 years and then deleted; 30 days before, the
    // owner is emailed an Excel list of exactly what will go (accounting/
    // retentionNotice.ts). One row per SET of documents told about: `idsHash` is
    // the sha256 of the set's sorted document ids, UNIQUE, so the same documents
    // are told once (even from two runs at once) and a set that gained or lost a
    // document is a new one, told again. `deleteOn` is the earliest day the delete
    // may run; `deletedAt` is for the delete step. A new table, created with its
    // indexes — a fresh database and an existing one get it the same way.
    await connection.query(`
      CREATE TABLE IF NOT EXISTS acc_retention_notices (
        id VARCHAR(36) PRIMARY KEY,
        setKey VARCHAR(36) NOT NULL,
        idsHash CHAR(64) NOT NULL,
        documentIds MEDIUMTEXT NOT NULL,
        documentCount INT NOT NULL,
        dueDate VARCHAR(10) NOT NULL,
        deleteOn VARCHAR(10) NOT NULL,
        noticedAt VARCHAR(30) NOT NULL,
        deletedAt VARCHAR(30) DEFAULT NULL,
        UNIQUE INDEX uq_arn_hash (idsHash),
        INDEX idx_arn_delete (deleteOn)
      )
    `);

    // ── v67: "ลูกค้าไม่มีเลขผู้เสียภาษี" (the owner, 2026-12-15) ────────────
    // Every accounting document carries the CUSTOMER's tax id; a customer that
    // has none (a private person, a foreign company) is ticked instead, and
    // the document goes through without one — the tick shows in the history.
    // 0 on every row until someone ticks it. An ALTER for an existing database;
    // a fresh one has the column in its CREATE TABLE as well.
    for (const statement of [
      "ALTER TABLE acc_documents ADD COLUMN IF NOT EXISTS buyerNoTaxId TINYINT(1) NOT NULL DEFAULT 0",
    ]) {
      try {
        await connection.query(statement);
      } catch (error) {
        if (!isBenignSchemaError(error)) throw error;
      }
    }

    // ── v68: our side's signature picture + date on every accounting paper (the owner, 2026-12-16) ──
    // On the document's own page someone picks, from the salespeople, whose
    // signature picture prints over OUR sign line (the picture only — no name)
    // and, optionally, a date beside it. `signerId` is the salesperson picked
    // (the same type as salespersonId); `signerName` their name WHEN PICKED (a
    // snapshot, for the history and for the page's picker if they are deleted
    // later — never printed); `signatureUrl` a SNAPSHOT of their picture's
    // address (like a quotation's approverSignatureUrl), so changing or deleting
    // the salesperson's picture later changes no document; `signDate` the day
    // printed on our "วันที่" line, "YYYY-MM-DD". NULL on every row until someone
    // picks. ALTERs for an existing database; a fresh one has the columns in its
    // CREATE TABLE as well. signatureUrl is an address, never entity-escaped.
    for (const statement of [
      "ALTER TABLE acc_documents ADD COLUMN IF NOT EXISTS signerId VARCHAR(255) DEFAULT NULL",
      "ALTER TABLE acc_documents ADD COLUMN IF NOT EXISTS signerName VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL",
      "ALTER TABLE acc_documents ADD COLUMN IF NOT EXISTS signatureUrl VARCHAR(1000) DEFAULT NULL",
      "ALTER TABLE acc_documents ADD COLUMN IF NOT EXISTS signDate VARCHAR(10) DEFAULT NULL",
    ]) {
      try {
        await connection.query(statement);
      } catch (error) {
        if (!isBenignSchemaError(error)) throw error;
      }
    }

    // ── v70: a credit note's "กำไรลดไปเท่าไหร่" (the owner, 2026-12-18) ─────────
    // On the commission screen a credit note (ใบลดหนี้) gets how much profit it
    // really took — 0 up to its own amount, ex VAT, the same unit as
    // totalAmount, so DECIMAL(12,2) like it (§8h). It lives on the credit
    // note's SALE (a sales_records row with a NEGATIVE totalAmount, in the PO's
    // deal) and is NULL until someone types it: NULL means the full credit
    // amount, exactly as before. An ALTER only, like v33's quotationId and
    // v51's dealId — the CREATE TABLE above is unchanged, so a fresh database
    // gets the column the way an existing one does; here, after the
    // sales_records table exists. Nothing existing is altered and the bootstrap
    // writes nothing into it.
    for (const columnDef of ["ADD COLUMN IF NOT EXISTS creditProfitLoss DECIMAL(12,2) DEFAULT NULL"]) {
      try {
        await connection.query(`ALTER TABLE sales_records ${columnDef}`);
      } catch (error) {
        if (!isBenignSchemaError(error)) throw error;
      }
    }

    // ── Seed default admin user ────────────────────────────────────────────
    // Credentials come from the environment, never from source. If
    // ADMIN_PASSWORD is unset we skip the seed instead of creating a weak
    // default account. ADMIN_USERNAME defaults to "admin".
    const adminPassword = process.env.ADMIN_PASSWORD;
    if (adminPassword) {
      // Only hash + insert when the admin row is absent — bcrypt(cost 12) is
      // ~250ms of CPU, wasted on every run where the account already exists.
      const [adminRows] = await connection.query<RowDataPacket[]>(
        "SELECT id FROM users WHERE id = 'admin-001' LIMIT 1"
      );
      if (adminRows.length === 0) {
        const adminUsername = process.env.ADMIN_USERNAME || "admin";
        const passwordHash = await bcrypt.hash(adminPassword, 12);
        await connection.query(
          "INSERT IGNORE INTO users (id, username, passwordHash, createdAt) VALUES (?, ?, ?, ?)",
          ["admin-001", adminUsername, passwordHash, new Date().toISOString()]
        );
      }
    } else {
      console.warn(
        "ADMIN_PASSWORD not set — skipping admin user seed. Set ADMIN_PASSWORD to create/seed the admin account."
      );
    }

    // ── Seed product categories ────────────────────────────────────────────
    // const seedCategories = [
    //   { id: 0, th: "เครื่องมือวัดขนาด", en: "Measuring Tools", zh: "测量工具" },
    //   { id: 1, th: "ตู้อบความร้อน", en: "Heating Ovens", zh: "加热箱" },
    //   { id: 2, th: "เครื่องทดสอบวัสดุ", en: "Material Testers", zh: "材料测试仪" },
    //   { id: 3, th: "เครื่องวัดสี", en: "Color Meters", zh: "色差仪" },
    //   { id: 4, th: "เครื่องชั่งดิจิตอล", en: "Digital Balances", zh: "数显台秤" },
    //   { id: 5, th: "เครื่องชั่งความละเอียดสูง", en: "Precision Balances", zh: "精密天平" },
    //   { id: 6, th: "เครื่องมือทดสอบอื่นๆ", en: "Other Testers", zh: "其他测试仪" },
    // ];
    // for (const cat of seedCategories) {
    //   await connection.query(
    //     "INSERT IGNORE INTO product_categories (id, name_th, name_en, name_zh, sortOrder) VALUES (?, ?, ?, ?, ?)",
    //     [cat.id, cat.th, cat.en, cat.zh, cat.id]
    //   );
    // }

    // ── Seed products ──────────────────────────────────────────────────────
    // const seedProducts = [
    //   { id: "digital-caliper", categoryId: 0, image: "/images/digital-caliper.png", title_th: "เวอร์เนียร์ดิจิตอล", title_en: "Digital Caliper", title_zh: "数显卡尺", desc_th: "เครื่องมือวัดขนาดภายนอก ภายใน และความลึกแบบดิจิตอลความแม่นยำสูง", desc_en: "High-precision digital tool for measuring internal, external, and depth dimensions.", desc_zh: "高精度数显工具，用于测量内外径及深度尺寸。" },
    //   { id: "micrometer", categoryId: 0, image: "/images/micrometer.png", title_th: "ไมโครมิเตอร์", title_en: "Micrometer", title_zh: "千分尺", desc_th: "เครื่องมือวัดขนาดที่มีความละเอียดสูงพิเศษ สำหรับงานวิศวกรรมที่ต้องการความแม่นยำ", desc_en: "Ultra-high resolution measuring tool for precision engineering tasks.", desc_zh: "超高分辨率测量工具，适用于精密工程任务。" },
    //   { id: "dial-gauge", categoryId: 0, image: "/images/dial-gauge.png", title_th: "ไดอัลเกจ", title_en: "Dial Gauge", title_zh: "百分表", desc_th: "เครื่องมือวัดความคลาดเคลื่อนของตำแหน่งและระนาบ", desc_en: "Instrument for measuring position and flatness deviations.", desc_zh: "用于测量位置和平面度偏差的仪器。" },
    //   { id: "industrial-hot-air-oven", categoryId: 1, image: "/images/industrial-oven.png", title_th: "ตู้อบลมร้อนอุตสาหกรรม", title_en: "Industrial Hot Air Oven", title_zh: "工业热风烘箱", desc_th: "ตู้อบความร้อนสูงสำหรับการแปรรูปและทดสอบวัสดุในอุตสาหกรรม", desc_en: "High-temperature oven for material processing and industrial testing.", desc_zh: "用于材料处理和工业测试的高温烘箱。" },
    //   { id: "laboratory-drying-oven", categoryId: 1, image: "/images/hot-air-oven.png", title_th: "ตู้อบแห้งในห้องปฏิบัติการ", title_en: "Laboratory Drying Oven", title_zh: "实验室干燥箱", desc_th: "ตู้อบสำหรับงานวิเคราะห์และอบแห้งเครื่องแก้วในห้องแล็บ", desc_en: "Oven for analytical tasks and drying glassware in laboratories.", desc_zh: "用于实验室分析任务和玻璃器皿干燥的烘箱。" },
    //   { id: "vacuum-drying-oven", categoryId: 1, image: "/images/industrial-oven.png", title_th: "ตู้อบสุญญากาศ", title_en: "Vacuum Drying Oven", title_zh: "真空干燥箱", desc_th: "ตู้อบความร้อนในสภาวะสุญญากาศ ป้องกันการเกิดปฏิกิริยาออกซิเดชัน", desc_en: "Heat treatment in vacuum conditions to prevent oxidation.", desc_zh: "真空条件下的热处理，防止氧化。" },
    //   { id: "cof-tester", categoryId: 2, image: "/images/cof-tester.png", title_th: "เครื่องวัดค่า COF", title_en: "COF Tester", title_zh: "摩擦系数测试仪", desc_th: "วัดค่าสัมประสิทธิ์แรงเสียดทานของฟิล์มและบรรจุภัณฑ์", desc_en: "Measure coefficient of friction for films and packaging.", desc_zh: "测量薄膜和包装材料的摩擦系数。" },
    //   { id: "viscometer", categoryId: 2, image: "/images/viscometer.png", title_th: "เครื่องวัดความหนืด", title_en: "Viscometer", title_zh: "粘度计", desc_th: "วัดค่าความหนืดของของเหลว สี หมึก กาว และอื่นๆ", desc_en: "Measure viscosity of liquids, paints, inks, and adhesives.", desc_zh: "测量液体、油漆、油墨和粘合剂的粘度。" },
    //   { id: "film-thickness-gauge", categoryId: 2, image: "/images/film-tester.png", title_th: "เครื่องวัดความหนาฟิล์ม", title_en: "Film Thickness Gauge", title_zh: "薄膜测厚仪", desc_th: "วัดความหนาของแผ่นฟิล์มและพลาสติกแบบละเอียด", desc_en: "Precise measurement of film and plastic sheet thickness.", desc_zh: "精确测量薄膜和塑料片的厚度。" },
    //   { id: "portable-colorimeter", categoryId: 3, image: "/images/colorimeter.png", title_th: "เครื่องวัดสี", title_en: "Portable Colorimeter", title_zh: "便携式色差仪", desc_th: "เครื่องวัดสีแบบพกพา แม่นยำสูง สำหรับงานควบคุมคุณภาพ", desc_en: "High-precision portable color meter for quality control.", desc_zh: "高精度便携式色差仪，用于质量控制。" },
    //   { id: "spectrophotometer", categoryId: 3, image: "/images/colorimeter.png", title_th: "สเปกโตรโฟโตมิเตอร์", title_en: "Spectrophotometer", title_zh: "分光光度计", desc_th: "วิเคราะห์ค่าสีเชิงลึกและวัดค่าการสะท้อนแสง", desc_en: "In-depth color analysis and light reflectance measurement.", desc_zh: "深入的颜色分析和光反射率测量。" },
    //   { id: "gloss-meter", categoryId: 3, image: "/images/colorimeter.png", title_th: "เครื่องวัดความเงา", title_en: "Gloss Meter", title_zh: "光泽度计", desc_th: "วัดค่าความเงาของพื้นผิววัสดุหลายมุมมอง", desc_en: "Measure surface gloss of materials from multiple angles.", desc_zh: "从多个角度测量材料的表面光泽度。" },
    //   { id: "digital-bench-scale", categoryId: 4, image: "/images/bench-scale.png", title_th: "เครื่องชั่งตั้งโต๊ะดิจิตอล", title_en: "Digital Bench Scale", title_zh: "数显台秤", desc_th: "เครื่องชั่งตั้งโต๊ะความแม่นยำสูงสำหรับงานทั่วไป", desc_en: "High-precision bench scale for general purposes.", desc_zh: "用于通用目的的高精度台秤。" },
    //   { id: "counting-scale", categoryId: 4, image: "/images/bench-scale.png", title_th: "เครื่องชั่งนับจำนวน", title_en: "Counting Scale", title_zh: "计数秤", desc_th: "ฟังก์ชันนับจำนวนชิ้นงานความแม่นยำสูง", desc_en: "High-precision piece counting function.", desc_zh: "高精度的零件计数功能。" },
    //   { id: "waterproof-table-scale", categoryId: 4, image: "/images/bench-scale.png", title_th: "เครื่องชั่งกันน้ำ", title_en: "Waterproof Table Scale", title_zh: "防水桌秤", desc_th: "ทนทานต่อความชื้นและน้ำ เหมาะสำหรับอุตสาหกรรมอาหาร", desc_en: "Moisture and water resistant, ideal for food industry.", desc_zh: "防潮防水，是食品行业的理想选择。" },
    //   { id: "analytical-balance", categoryId: 5, image: "/images/analytical-balance.png", title_th: "เครื่องชั่งวิเคราะห์", title_en: "Analytical Balance", title_zh: "分析天平", desc_th: "ความละเอียดสูงพิเศษ 4-5 ตำแหน่ง สำหรับงานแล็บ", desc_en: "Ultra-high resolution (4-5 digits) for laboratory work.", desc_zh: "超高分辨率（4-5位），用于实验室工作。" },
    //   { id: "precision-balance", categoryId: 5, image: "/images/precision-balance.png", title_th: "เครื่องชั่งความแม่นยำสูง", title_en: "Precision Balance", title_zh: "精密天平", desc_th: "ชั่งน้ำหนักได้รวดเร็วและแม่นยำ พร้อมระบบกันลม", desc_en: "Fast and accurate weighing with windshield system.", desc_zh: "配备防风罩系统的快速准确称重。" },
    //   { id: "durometer", categoryId: 6, image: "/images/hardness-tester.png", title_th: "เครื่องวัดความแข็ง", title_en: "Durometer", title_zh: "邵氏硬度计", desc_th: "วัดความแข็งของโลหะ พลาสติก และยาง", desc_en: "Measure hardness of metals, plastics, and rubber.", desc_zh: "测量金属、塑料和橡胶的硬度值。" },
    //   { id: "leak-tester", categoryId: 6, image: "/images/leak-tester.png", title_th: "เครื่องทดสอบการรั่วซึม", title_en: "Leak Tester", title_zh: "泄漏测试仪", desc_th: "ตรวจสอบความสมบูรณ์ของบรรจุภัณฑ์", desc_en: "Check the integrity of packaging.", desc_zh: "检查包装的完整性。" },
    // ];
    // const now = new Date().toISOString();
    // for (const p of seedProducts) {
    //   await connection.query(
    //     "INSERT IGNORE INTO products (id, categoryId, image, title_th, title_en, title_zh, desc_th, desc_en, desc_zh, createdAt, isPublished) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    //     [p.id, p.categoryId, p.image, p.title_th, p.title_en, p.title_zh, p.desc_th, p.desc_en, p.desc_zh, now, true]
    //   );
    // }

    // v55 — the old billing module is gone. /billing (invoices, billing notes,
    // receipts and their payments) was replaced by the accounting module (the
    // acc_* tables) and removed; its documents were test documents only (the
    // owner, 2026-11-20), so its two tables are dropped, the payments first.
    // IF EXISTS: a fresh database never had them. Here, near the end, so every
    // table the clean-up below touches exists: the snoozes of the removed
    // "ลูกหนี้ค้างชำระ" alert and the old builder's default credit term mean
    // nothing without them.
    await connection.query("DROP TABLE IF EXISTS billing_payments");
    await connection.query("DROP TABLE IF EXISTS billing_documents");
    await connection.query("DELETE FROM alert_snoozes WHERE alertType = 'receivable'");
    await connection.query("DELETE FROM settings WHERE name = 'billing_credit_term_days'");

    // v46 — rich-text columns hold the WHOLE sanitized HTML (see
    // lib/richTextLimits.ts and widenRichTextColumns below).
    await widenRichTextColumns(connection);

    // v44 — plain-text columns hold text, not HTML entities (see
    // decodeStoredPlainText). Last, so every table it touches exists.
    //
    // A column that failed leaves the version UNSTAMPED: stamped, every later
    // cold start would take the fast path and that column would never be
    // retried. Unstamped, the next cold start re-runs this (idempotent)
    // bootstrap and the decode finishes only the columns left — for at most
    // PLAIN_TEXT_DECODE_MAX_ATTEMPTS bootstraps, then it gives up and stamps.
    if (!(await decodeStoredPlainText(connection))) return;

    // Record the schema version so future cold instances take the fast path.
    await connection.query(
      "INSERT INTO settings (name, value) VALUES ('schema_version', ?) ON DUPLICATE KEY UPDATE value = VALUES(value)",
      [String(SCHEMA_VERSION)]
    );

  } finally {
    connection.release();
  }
}

// Bootstrap runs once per process — often on a serverless cold start, where the
// first DB round-trip can hit a transient connection error (TiDB drops idle
// sockets; the region hop makes cold connects flaky). Retry the whole block on
// transient errors: it is idempotent (CREATE IF NOT EXISTS / INSERT IGNORE), so
// re-running is safe, and mysql2 discards a fatally-errored connection on
// release, so each attempt acquires a fresh one. Without this, one flaky cold
// connection 500s the first page request (while /api/health, which skips init,
// still looks healthy).
// ── v44: plain-text columns hold TEXT, not HTML entities ────────────────────
//
// Every column below is written ONLY through sanitizePlainText, which until
// v44 stored sanitize-html's escaped output: "&" as "&amp;", "<" as "&lt;",
// ">" as "&gt;". Everything that reads them shows them as text, so the
// entities were shown literally ("A&amp;B Co., Ltd." on screen, on quotations,
// on the public site). sanitizePlainText now stores the characters; this
// decodes the rows written before it.
//
// ⚠️ PLAIN-TEXT COLUMNS ONLY. A rich-text column (products.title_*/desc_*,
// contents.title/blocks, product_categories.name_*) holds real HTML in which
// "&lt;script&gt;" is text that must STAY escaped — decoding one of those
// would turn it into markup. None of them is, or may ever be, in this list.
//
// The three entities are exactly what sanitize-html emits for text, and they
// are undone in the same order sanitizePlainText uses — "&amp;" LAST, so a
// stored "&amp;lt;" (the text "&lt;") becomes "&lt;", not "<".
//
// Each column is decoded ONCE: the ones done are recorded in the settings row
// PLAIN_TEXT_DECODE_PROGRESS as they finish, so a bootstrap that runs again —
// a later step failed and the version was not stamped — skips them instead of
// decoding a second time. A column that fails is logged and left as it was
// (it shows "&amp;" until a later bootstrap retries); it never takes the site
// down, like the other backfills — but it does keep the version unstamped, so
// that later bootstrap actually happens on the next cold start.
export const PLAIN_TEXT_COLUMNS: Readonly<Record<string, readonly string[]>> = {
  companies: ["name", "addressNo", "moo", "soi", "road", "subDistrict", "district", "province", "postalCode", "phone", "note"],
  customers: ["name", "department", "phone", "email", "note"],
  customer_equipments: ["productName", "serialNumber", "quotationNumber", "warrantyCertNumber", "warrantyType", "note"],
  service_schedules: ["notes"],
  service_logs: ["serviceReportNumber", "resultDetails", "customerFeedback"],
  documents: ["title", "description"],
  expenses: ["title", "category", "note"],
  recurring_expenses: ["title", "category", "note"],
  sales_records: ["productName", "quotationRef", "poRef", "deliveryRef", "invoiceRef", "receiptRef", "note"],
  sales_record_items: ["productName"],
  sale_cost_items: ["label", "note"],
  salespeople: ["name", "phone", "email", "note"],
  suppliers: ["companyName", "contactName", "phone", "note", "address", "taxId"],
  task_topics: ["name", "icon"],
  crm_tasks: ["title", "detail"],
  task_links: ["label"],
  product_specs: ["name", "detail"],
  // customEquipments is JSON; its only strings are the plain-text productName
  // and serialNumber, and replacing an entity with its character inside a
  // JSON string leaves valid JSON.
  service_jobs: ["technicianName", "workSummary", "customEquipments"],
};

/** The company profile (address, phone — shown on the public site) lives in
 *  `settings` rows, written through the same sanitizePlainText. */
export const PLAIN_TEXT_SETTING_NAMES: readonly string[] = [
  "company_phone",
  "company_address_display",
  "company_address_street",
  "company_address_locality",
  "company_address_region",
  "company_address_postal_code",
  "company_address_country",
];

export const PLAIN_TEXT_DECODE_PROGRESS = "plaintext_decode_v44_done";

/** Bootstraps that ended with a column still undecoded, and how many of them
 *  to allow. Each one leaves the version unstamped so the next cold start
 *  retries — but a column that fails EVERY time (a missing privilege, an engine
 *  quirk) must not make every cold start re-run the whole bootstrap forever. */
export const PLAIN_TEXT_DECODE_ATTEMPTS = "plaintext_decode_v44_attempts";
export const PLAIN_TEXT_DECODE_MAX_ATTEMPTS = 5;

const decodeEntitiesSql = (col: string) =>
  `REPLACE(REPLACE(REPLACE(${col}, '&lt;', '<'), '&gt;', '>'), '&amp;', '&')`;
const hasEntitySql = (col: string) =>
  `(${col} LIKE '%&lt;%' OR ${col} LIKE '%&gt;%' OR ${col} LIKE '%&amp;%')`;

/** True once every target is decoded — or once PLAIN_TEXT_DECODE_MAX_ATTEMPTS
 *  bootstraps have tried and some still failed. The caller stamps the version
 *  only on true. */
async function decodeStoredPlainText(connection: mysql.PoolConnection): Promise<boolean> {
  const done = new Set<string>();
  try {
    const [rows] = await connection.query<RowDataPacket[]>(
      "SELECT value FROM settings WHERE name = ? LIMIT 1",
      [PLAIN_TEXT_DECODE_PROGRESS]
    );
    const parsed = JSON.parse(String(rows?.[0]?.value ?? "[]"));
    if (Array.isArray(parsed)) for (const t of parsed) done.add(String(t));
  } catch {
    // No progress row yet (or an unreadable one): start from the beginning.
  }

  const targets = [
    ...Object.entries(PLAIN_TEXT_COLUMNS).flatMap(([table, cols]) => cols.map((c) => `${table}.${c}`)),
    "settings.company_profile",
  ];
  for (const target of targets) {
    if (done.has(target)) continue;
    try {
      if (target === "settings.company_profile") {
        await connection.query(
          `UPDATE settings SET value = ${decodeEntitiesSql("value")}
            WHERE name IN (?) AND ${hasEntitySql("value")}`,
          [PLAIN_TEXT_SETTING_NAMES]
        );
      } else {
        const [table, col] = target.split(".");
        const c = `\`${col}\``;
        await connection.query(
          `UPDATE \`${table}\` SET ${c} = ${decodeEntitiesSql(c)} WHERE ${hasEntitySql(c)}`
        );
      }
      done.add(target);
      await connection.query(
        "INSERT INTO settings (name, value) VALUES (?, ?) ON DUPLICATE KEY UPDATE value = VALUES(value)",
        [PLAIN_TEXT_DECODE_PROGRESS, JSON.stringify([...done])]
      );
    } catch (error) {
      console.error(`[db:bootstrap] decoding stored entities in ${target} FAILED — it keeps showing "&amp;" until a later bootstrap retries:`, error);
    }
  }

  const left = targets.filter((target) => !done.has(target));
  if (left.length === 0) return true;

  let attempts = 0;
  try {
    const [rows] = await connection.query<RowDataPacket[]>(
      "SELECT value FROM settings WHERE name = ? LIMIT 1",
      [PLAIN_TEXT_DECODE_ATTEMPTS]
    );
    attempts = Number(rows?.[0]?.value) || 0;
  } catch {
    // Unreadable: count this one as the first.
  }
  attempts += 1;
  try {
    await connection.query(
      "INSERT INTO settings (name, value) VALUES (?, ?) ON DUPLICATE KEY UPDATE value = VALUES(value)",
      [PLAIN_TEXT_DECODE_ATTEMPTS, String(attempts)]
    );
  } catch {
    // Not recorded: the next bootstrap simply counts from where it can.
  }
  if (attempts >= PLAIN_TEXT_DECODE_MAX_ATTEMPTS) {
    console.error(
      `[db:bootstrap] giving up decoding stored entities in ${left.join(", ")} after ${attempts} bootstraps — ` +
        `they keep showing "&amp;"; the schema version is stamped so cold starts stop re-running the bootstrap`
    );
    return true;
  }
  return false;
}

async function initializeDb(): Promise<void> {
  const MAX_ATTEMPTS = 3;
  let lastError: unknown;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      await bootstrapSchemaOnce();
      return;
    } catch (error) {
      lastError = error;
      if (isTransientDbError(error) && attempt < MAX_ATTEMPTS) {
        console.warn(
          `DB init transient error (attempt ${attempt}/${MAX_ATTEMPTS}), retrying:`,
          (error as { code?: string }).code
        );
        await new Promise((resolve) => setTimeout(resolve, 200 * attempt));
        continue;
      }
      console.error("Failed to initialize database table:", error);
      throw error;
    }
  }
  throw lastError;
}

// Memoize initialization as a single shared promise so concurrent cold-start
// callers await ONE init run instead of each racing the full CREATE/seed block.
export async function getDbConnection(): Promise<DbPool> {
  if (!globalForDb._initPromise) {
    globalForDb._initPromise = initializeDb().catch((error) => {
      // Clear on failure so a later call can retry initialization.
      globalForDb._initPromise = undefined;
      throw error;
    });
  }
  await globalForDb._initPromise;
  return pool;
}

// Run statements inside a single transaction on one pooled connection, for
// multi-statement operations that must be atomic (id allocation, reordering).
// A thrown error rolls the whole thing back instead of leaving partial writes.
export async function withTransaction<T>(
  fn: (conn: mysql.PoolConnection) => Promise<T>
): Promise<T> {
  const p = await getDbConnection();
  const MAX_ATTEMPTS = 3;
  let lastError: unknown;

  // Retry the whole transaction on a TRANSIENT connection error (a stale TiDB
  // socket surfaces as PROTOCOL_CONNECTION_LOST on beginTransaction, before any
  // work). Each attempt acquires a FRESH pooled connection (mysql2 discards the
  // errored one on release), rollback discards any partial work, and callers
  // pass idempotent bodies — so retrying is safe and mirrors query()'s behavior.
  // Without this, saves that the old query()-based path would have retried now
  // spuriously 500 after an idle period.
  //
  // A DEADLOCK is retried the same way, here and only here: the database has
  // already rolled the losing transaction back, so running it again simply
  // waits for the winner and then works on what it committed. Two
  // transactions that lock the same rows in opposite orders can meet like
  // that — recomputePaidAmount locks an invoice and then its payments, while a
  // void locks the payment first — and the loser used to come back as a 500.
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const conn = await p.getConnection();
    try {
      await conn.beginTransaction();
      const result = await fn(conn);
      await conn.commit();
      return result;
    } catch (error) {
      try {
        await conn.rollback();
      } catch {
        /* ignore rollback failure */
      }
      lastError = error;
      // Business errors (e.g. DocNoConflictError) have no transient DB code, so
      // they propagate immediately instead of being retried.
      if (!(isTransientDbError(error) || isDeadlock(error)) || attempt === MAX_ATTEMPTS) throw error;
      console.warn(
        `DB transaction ${isDeadlock(error) ? "deadlock" : "transient error"} (attempt ${attempt}/${MAX_ATTEMPTS}), retrying:`,
        (error as { code?: string }).code
      );
      await new Promise((resolve) => setTimeout(resolve, 150 * attempt));
    } finally {
      conn.release();
    }
  }
  throw lastError;
}

// ── Query helper with transient-error retry ──────────────────────────────────
//
// Cloud databases (TiDB Cloud here) close idle connections server-side, so a
// pooled connection can be dead by the time we use it — surfacing as
// `ECONNRESET` / `PROTOCOL_CONNECTION_LOST` on the next query. mysql2 discards
// the broken socket when a query errors, so retrying simply acquires a fresh
// connection. Use this instead of `pool.query` for all app queries.
//
// Safe for the writes in this schema: every INSERT uses an explicit primary key,
// so a rare "committed but ack lost" retry fails with a duplicate-key error
// rather than double-inserting; UPDATE/DELETE are idempotent.
const TRANSIENT_DB_ERROR_CODES = new Set([
  "ECONNRESET",
  "PROTOCOL_CONNECTION_LOST",
  "ETIMEDOUT",
  "EPIPE",
  "ECONNREFUSED",
  "ER_CON_COUNT_ERROR",
]);

function isTransientDbError(error: unknown): boolean {
  const code = (error as { code?: string } | null | undefined)?.code;
  return code !== undefined && TRANSIENT_DB_ERROR_CODES.has(code);
}

/** MySQL/TiDB error 1213 — the transaction was rolled back to break a deadlock. */
function isDeadlock(error: unknown): boolean {
  return (error as { code?: string } | null | undefined)?.code === "ER_LOCK_DEADLOCK";
}

function isDuplicateKeyError(error: unknown): boolean {
  return (error as { code?: string } | null | undefined)?.code === "ER_DUP_ENTRY";
}

// Errors that mean "another writer got there first / is holding the rows right
// now", as opposed to a broken statement. Only used by the idempotent v33
// backfill, where two instances booting at once legitimately race: the loser
// hits a duplicate primary key (ids are derived from the sale id), a lock
// timeout/deadlock, or TiDB's optimistic write conflict — in every one of those
// cases the winner writes exactly the same rows, so the loser can stand down.
const CONCURRENT_WRITE_ERROR_CODES = new Set([
  "ER_DUP_ENTRY",
  "ER_LOCK_DEADLOCK",
  "ER_LOCK_WAIT_TIMEOUT",
]);

// TiDB's write conflict (errno 9007) has no mysql2 code mapping, so it is
// matched on message text.
const WRITE_CONFLICT_MESSAGE_HINTS = ["write conflict", "try again later"];

function isConcurrentWriteError(error: unknown): boolean {
  const err = error as { code?: string; message?: string; sqlMessage?: string } | null | undefined;
  if (err?.code !== undefined && CONCURRENT_WRITE_ERROR_CODES.has(err.code)) return true;
  const text = `${err?.message ?? ""} ${err?.sqlMessage ?? ""}`.toLowerCase();
  return WRITE_CONFLICT_MESSAGE_HINTS.some((hint) => text.includes(hint));
}

// Errors that are genuinely safe to ignore when running the idempotent schema
// migrations (ADD COLUMN / CREATE INDEX): the column/index already exists, or
// the engine doesn't support the `IF NOT EXISTS` syntax. Anything else (lock
// timeout, permission, connection) is a REAL failure that must propagate so the
// migration is retried/surfaced instead of being silently — and permanently —
// skipped while schema_version gets stamped anyway.
const BENIGN_SCHEMA_ERROR_CODES = new Set([
  "ER_DUP_FIELDNAME", // column already exists
  "ER_DUP_KEYNAME", // index already exists
  "ER_PARSE_ERROR", // `IF NOT EXISTS` syntax unsupported on this engine
  "ER_FK_DUP_NAME", // foreign key already exists
  "ER_DUP_KEY", // duplicate key/constraint
]);

// ER_CANT_CREATE_TABLE (1005) is a generic wrapper MySQL/TiDB uses for many
// different `ALTER TABLE ADD CONSTRAINT` failures. "the constraint name
// already exists" — the case this bootstrap re-runs into on every deploy — is
// truly benign, but the SAME code also covers a constraint that genuinely
// can't be created (existing data violates it, the referenced column isn't
// indexed, a type/collation mismatch): those must NOT be swallowed, or the FK
// (and whatever ON DELETE CASCADE behavior the app relies on, e.g. deleting
// an equipment cascading to its schedules/logs) silently never exists while
// schema_version still gets stamped as if it did. Telling them apart needs
// the message text, not just the code.
const DUPLICATE_CONSTRAINT_MESSAGE_HINTS = ["duplicate", "already exists"];

/**
 * v50 — the accounting module (ARCHITECTURE.md §8g). Additive only: new
 * tables, and three nullable columns on `companies` (a customer's tax ID,
 * branch and usual withholding). Like the task board and the asset register,
 * NO foreign keys — the store's transactions keep the links.
 *
 * Kept small on purpose (the owner asked to store only what is needed): money
 * is whole satang in BIGINT, a document carries the customer as printed but
 * points at OUR company's version (acc_seller_versions) instead of copying it,
 * there is no JSON copy of a document, no file, no PDF.
 */
async function createAccountingTables(connection: mysql.PoolConnection): Promise<void> {
  const TEXT = "CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci";
  for (const columnDef of [
    "ADD COLUMN IF NOT EXISTS taxId VARCHAR(30) DEFAULT NULL",
    "ADD COLUMN IF NOT EXISTS branchCode VARCHAR(5) DEFAULT NULL",
    "ADD COLUMN IF NOT EXISTS whtPercent DECIMAL(5,2) DEFAULT NULL",
  ]) {
    try {
      await connection.query(`ALTER TABLE companies ${columnDef}`);
    } catch (error) {
      if (!isBenignSchemaError(error)) throw error;
    }
  }

  // Our company as it prints — one row per real change, newest is current.
  await connection.query(`
      CREATE TABLE IF NOT EXISTS acc_seller_versions (
        id VARCHAR(36) PRIMARY KEY,
        name VARCHAR(255) ${TEXT} NOT NULL,
        address VARCHAR(500) ${TEXT} NOT NULL,
        taxId VARCHAR(13) NOT NULL,
        branchCode VARCHAR(5) NOT NULL,
        phone VARCHAR(100) ${TEXT} NOT NULL DEFAULT '',
        email VARCHAR(255) NOT NULL DEFAULT '',
        createdAt VARCHAR(30) NOT NULL,
        createdBy VARCHAR(255) NOT NULL,
        INDEX idx_asv_createdAt (createdAt)
      )
    `);
  await connection.query(`
      CREATE TABLE IF NOT EXISTS acc_bank_accounts (
        id VARCHAR(36) PRIMARY KEY,
        bankName VARCHAR(100) ${TEXT} NOT NULL,
        accountNo VARCHAR(30) NOT NULL,
        accountName VARCHAR(255) ${TEXT} NOT NULL DEFAULT '',
        isActive TINYINT(1) NOT NULL DEFAULT 1,
        sortOrder INT NOT NULL DEFAULT 0,
        createdAt VARCHAR(30) NOT NULL
      )
    `);
  // The last number handed out per series and month (lib/accounting/numbering.ts).
  await connection.query(`
      CREATE TABLE IF NOT EXISTS acc_counters (
        docType VARCHAR(4) NOT NULL,
        period CHAR(6) NOT NULL,
        lastNo INT NOT NULL DEFAULT 0,
        PRIMARY KEY (docType, period)
      )
    `);
  // One row per document of every type. `docNo` is NULL while a draft (the
  // number comes with issuing); a draft or an SO (customer PO) row may have
  // none for good. Statuses: draft | issued | void. `source` 'external' is a
  // document issued elsewhere and only recorded here (`externalNote`: where the
  // paper is kept). `paidSatang` is a cache with one writer (the payments store).
  await connection.query(`
      CREATE TABLE IF NOT EXISTS acc_documents (
        id VARCHAR(36) PRIMARY KEY,
        docType VARCHAR(4) NOT NULL,
        docNo VARCHAR(60) ${TEXT} DEFAULT NULL,
        status VARCHAR(10) NOT NULL,
        source VARCHAR(10) NOT NULL DEFAULT 'internal',
        externalNote VARCHAR(255) ${TEXT} NOT NULL DEFAULT '',
        isTaxInvoice TINYINT(1) NOT NULL DEFAULT 0,
        issueDate VARCHAR(10) NOT NULL,
        dueDate VARCHAR(10) DEFAULT NULL,
        creditDays SMALLINT DEFAULT NULL,
        companyId VARCHAR(255) DEFAULT NULL,
        customerId VARCHAR(255) DEFAULT NULL,
        salespersonId VARCHAR(255) DEFAULT NULL,
        buyerName VARCHAR(255) ${TEXT} NOT NULL DEFAULT '',
        buyerAddress VARCHAR(500) ${TEXT} NOT NULL DEFAULT '',
        buyerTaxId VARCHAR(30) NOT NULL DEFAULT '',
        buyerNoTaxId TINYINT(1) NOT NULL DEFAULT 0,
        buyerBranch VARCHAR(5) NOT NULL DEFAULT '',
        sellerVersionId VARCHAR(36) DEFAULT NULL,
        priceMode VARCHAR(10) NOT NULL DEFAULT 'exclusive',
        vatRate DECIMAL(5,2) NOT NULL DEFAULT 7.00,
        subtotalSatang BIGINT NOT NULL DEFAULT 0,
        discountSatang BIGINT NOT NULL DEFAULT 0,
        depositSatang BIGINT NOT NULL DEFAULT 0,
        vatBaseSatang BIGINT NOT NULL DEFAULT 0,
        vatSatang BIGINT NOT NULL DEFAULT 0,
        totalSatang BIGINT NOT NULL DEFAULT 0,
        paidSatang BIGINT NOT NULL DEFAULT 0,
        customerPoNo VARCHAR(100) ${TEXT} NOT NULL DEFAULT '',
        projectName VARCHAR(255) ${TEXT} NOT NULL DEFAULT '',
        note VARCHAR(1000) ${TEXT} NOT NULL DEFAULT '',
        remark VARCHAR(1000) ${TEXT} NOT NULL DEFAULT '',
        quotationId VARCHAR(36) DEFAULT NULL,
        salesOrderId VARCHAR(36) DEFAULT NULL,
        relatedDocId VARCHAR(36) DEFAULT NULL,
        salesRecordId VARCHAR(36) DEFAULT NULL,
        expectedDeliveryDate VARCHAR(10) DEFAULT NULL,
        voidReason VARCHAR(500) ${TEXT} DEFAULT NULL,
        voidedAt VARCHAR(30) DEFAULT NULL,
        voidedBy VARCHAR(255) DEFAULT NULL,
        issuedAt VARCHAR(30) DEFAULT NULL,
        issuedBy VARCHAR(255) DEFAULT NULL,
        signerId VARCHAR(255) DEFAULT NULL,
        signerName VARCHAR(255) ${TEXT} DEFAULT NULL,
        signatureUrl VARCHAR(1000) DEFAULT NULL,
        signDate VARCHAR(10) DEFAULT NULL,
        createdAt VARCHAR(30) NOT NULL,
        createdBy VARCHAR(255) NOT NULL,
        updatedAt VARCHAR(30) NOT NULL,
        UNIQUE INDEX uq_acc_doc_no (docType, docNo),
        INDEX idx_acc_doc_type_date (docType, issueDate),
        INDEX idx_acc_doc_company (companyId),
        INDEX idx_acc_doc_related (relatedDocId),
        INDEX idx_acc_doc_so (salesOrderId)
      )
    `);
  await connection.query(`
      CREATE TABLE IF NOT EXISTS acc_document_lines (
        id VARCHAR(36) PRIMARY KEY,
        documentId VARCHAR(36) NOT NULL,
        sortOrder INT NOT NULL DEFAULT 0,
        lineType VARCHAR(10) NOT NULL DEFAULT 'goods',
        productId VARCHAR(255) NOT NULL DEFAULT '',
        name VARCHAR(500) ${TEXT} NOT NULL,
        description VARCHAR(1000) ${TEXT} NOT NULL DEFAULT '',
        qty DECIMAL(12,2) NOT NULL DEFAULT 1,
        unit VARCHAR(30) ${TEXT} NOT NULL DEFAULT '',
        unitPriceSatang BIGINT NOT NULL DEFAULT 0,
        discountSatang BIGINT NOT NULL DEFAULT 0,
        amountSatang BIGINT NOT NULL DEFAULT 0,
        isMachine TINYINT(1) NOT NULL DEFAULT 0,
        serials VARCHAR(1000) ${TEXT} NOT NULL DEFAULT '',
        warrantyMonths SMALLINT DEFAULT NULL,
        deliveredQty DECIMAL(12,2) NOT NULL DEFAULT 0,
        sourceLineId VARCHAR(36) DEFAULT NULL,
        whtPercent DECIMAL(5,2) DEFAULT NULL,
        INDEX idx_adl_doc (documentId)
      )
    `);
  // Money received against a document. Never deleted: a mistake is VOIDED
  // (voidedAt + reason) and recorded again, as in billingPayments.ts.
  await connection.query(`
      CREATE TABLE IF NOT EXISTS acc_payments (
        id VARCHAR(36) PRIMARY KEY,
        documentId VARCHAR(36) NOT NULL,
        receiptId VARCHAR(36) DEFAULT NULL,
        billingNoteId VARCHAR(36) DEFAULT NULL,
        paidDate VARCHAR(10) NOT NULL,
        method VARCHAR(10) NOT NULL,
        bankAccountId VARCHAR(36) DEFAULT NULL,
        amountSatang BIGINT NOT NULL,
        whtPercent DECIMAL(5,2) NOT NULL DEFAULT 0,
        whtSatang BIGINT NOT NULL DEFAULT 0,
        feeSatang BIGINT NOT NULL DEFAULT 0,
        cert50Received TINYINT(1) NOT NULL DEFAULT 0,
        cert50Note VARCHAR(255) ${TEXT} NOT NULL DEFAULT '',
        externalReceiptNo VARCHAR(60) ${TEXT} NOT NULL DEFAULT '',
        note VARCHAR(500) ${TEXT} NOT NULL DEFAULT '',
        voidedAt VARCHAR(30) DEFAULT NULL,
        voidedBy VARCHAR(255) DEFAULT NULL,
        voidReason VARCHAR(500) ${TEXT} DEFAULT NULL,
        createdAt VARCHAR(30) NOT NULL,
        createdBy VARCHAR(255) NOT NULL,
        INDEX idx_ap_doc (documentId),
        INDEX idx_ap_receipt (receiptId),
        INDEX idx_ap_bank (bankAccountId)
      )
    `);
  // Who did what, when — appended only (lib/accounting/audit.ts).
  await connection.query(`
      CREATE TABLE IF NOT EXISTS acc_audit_log (
        id VARCHAR(36) PRIMARY KEY,
        at VARCHAR(30) NOT NULL,
        userId VARCHAR(255) NOT NULL,
        username VARCHAR(255) NOT NULL,
        action VARCHAR(32) NOT NULL,
        documentId VARCHAR(36) DEFAULT NULL,
        docNo VARCHAR(60) ${TEXT} DEFAULT NULL,
        detail VARCHAR(1000) ${TEXT} NOT NULL DEFAULT '',
        INDEX idx_aal_at (at),
        INDEX idx_aal_doc (documentId)
      )
    `);
}

function isBenignSchemaError(error: unknown): boolean {
  const err = error as { code?: string; message?: string; sqlMessage?: string } | null | undefined;
  const code = err?.code;
  if (code === undefined) return false;
  if (BENIGN_SCHEMA_ERROR_CODES.has(code)) return true;
  if (code === "ER_CANT_CREATE_TABLE") {
    const text = `${err?.message ?? ""} ${err?.sqlMessage ?? ""}`.toLowerCase();
    return DUPLICATE_CONSTRAINT_MESSAGE_HINTS.some((hint) => text.includes(hint));
  }
  return false;
}

// ── v46: rich text is limited by its text, never cut by length of HTML ──────
//
// The stores used to save sanitizeRichText(x).substring(0, cap) into a
// VARCHAR(255) (titles, category names) or cut descriptions at 10,000. The cap
// counted the HTML, so a formatted title the form accepted (it counts TEXT)
// was cut mid-tag — "…</span></stro" — and that half-written tag swallowed the
// page rendered after it. The columns now hold the whole HTML: TEXT for titles
// and names, MEDIUMTEXT for descriptions (lib/richTextLimits.ts keeps the HTML
// under what each can hold). VARCHAR → TEXT keeps every byte stored.
//
// Then each value that is EXACTLY a cap long — what .substring(0, cap) leaves
// when it cut — is made well-formed again (repairTruncatedRichText): the
// half-written tag at its end is dropped and every element left open is
// closed. A value that was never cut is left exactly as it is. The text that was cut off is gone for good; the admin
// sees the shortened title in the editor and can finish it.
//
// Deliberately NOT fatal, like the task-board widening: an unwidened column is
// today's state. A save whose HTML does not fit is then refused by the
// database (an error, not a cut), which is still better than the site down.
export const RICH_TEXT_COLUMNS: ReadonlyArray<{
  table: string;
  column: string;
  type: "TEXT NOT NULL" | "MEDIUMTEXT";
  /** The length the old code cut this column to. */
  oldCap: number;
}> = [
  { table: "products", column: "title_th", type: "TEXT NOT NULL", oldCap: 255 },
  { table: "products", column: "title_en", type: "TEXT NOT NULL", oldCap: 255 },
  { table: "products", column: "title_zh", type: "TEXT NOT NULL", oldCap: 255 },
  { table: "products", column: "desc_th", type: "MEDIUMTEXT", oldCap: 10000 },
  { table: "products", column: "desc_en", type: "MEDIUMTEXT", oldCap: 10000 },
  { table: "products", column: "desc_zh", type: "MEDIUMTEXT", oldCap: 10000 },
  { table: "product_categories", column: "name_th", type: "TEXT NOT NULL", oldCap: 255 },
  { table: "product_categories", column: "name_en", type: "TEXT NOT NULL", oldCap: 255 },
  { table: "product_categories", column: "name_zh", type: "TEXT NOT NULL", oldCap: 255 },
  { table: "contents", column: "title", type: "TEXT NOT NULL", oldCap: 255 },
];

async function widenRichTextColumns(connection: mysql.PoolConnection): Promise<void> {
  for (const { table, column, type, oldCap } of RICH_TEXT_COLUMNS) {
    const col = `\`${column}\``;
    try {
      await connection.query(`ALTER TABLE ${table} MODIFY ${col} ${type}`);
    } catch (error) {
      if (!isBenignSchemaError(error)) {
        console.error(
          `[db:bootstrap] widening ${table}.${column} to ${type} FAILED — a save whose HTML is longer than the old column is refused until it is widened:`,
          error
        );
      }
    }
    try {
      // CHAR_LENGTH counts code points, .substring UTF-16 units: an emoji is
      // one and two. Fetch generously and match the exact JS length below.
      const [rows] = await connection.query<RowDataPacket[]>(
        `SELECT id, ${col} AS value FROM ${table} WHERE CHAR_LENGTH(${col}) >= ?`,
        [Math.floor(oldCap / 2)]
      );
      for (const row of rows) {
        const stored = row.value == null ? "" : String(row.value);
        if (stored.length !== oldCap) continue;
        const repaired = repairTruncatedRichText(stored);
        if (repaired === null) continue;
        await connection.query(`UPDATE ${table} SET ${col} = ? WHERE id = ? AND ${col} = ?`, [
          repaired,
          row.id,
          stored,
        ]);
      }
    } catch (error) {
      console.error(`[db:bootstrap] repairing cut rich text in ${table}.${column} FAILED:`, error);
    }
  }
}

// ── Lightweight connectivity probe (for /api/health) ─────────────────────────
//
// Deliberately does NOT call getDbConnection(), so it never triggers the
// CREATE TABLE / seed bootstrap — it only answers "can we reach the database
// right now?". One retry absorbs a stale pooled socket (TiDB drops idle
// connections server-side; mysql2 discards the broken one on error, so a retry
// grabs a fresh connection). Returns the round-trip latency in ms.
export async function pingDb(): Promise<{ latencyMs: number }> {
  const start = Date.now();
  let lastError: unknown;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      await pool.query("SELECT 1");
      return { latencyMs: Date.now() - start };
    } catch (error) {
      lastError = error;
      if (attempt === 2 || !isTransientDbError(error)) throw error;
    }
  }
  throw lastError;
}

export async function query<T extends QueryResult>(
  sql: string,
  params?: unknown[]
): Promise<[T, FieldPacket[]]> {
  const db = await getDbConnection();
  const MAX_ATTEMPTS = 3;
  const isInsert = /^\s*insert/i.test(sql);
  let lastError: unknown;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      return await db.query<T>(sql, params);
    } catch (error) {
      // A duplicate-key error on a RETRY of an INSERT almost always means the
      // previous attempt actually committed but its ack was lost to a transient
      // error. Treat it as success rather than surfacing a spurious failure —
      // safe here because every INSERT uses an explicit primary key and no
      // caller reads insertId.
      if (attempt > 1 && isInsert && isDuplicateKeyError(error)) {
        return [{ affectedRows: 0, insertId: 0, warningStatus: 0 } as unknown as T, []];
      }
      lastError = error;
      if (!isTransientDbError(error) || attempt === MAX_ATTEMPTS) throw error;
      console.warn(
        `DB transient error (attempt ${attempt}/${MAX_ATTEMPTS}), retrying:`,
        (error as { code?: string }).code
      );
      await new Promise((resolve) => setTimeout(resolve, 150 * attempt));
    }
  }
  throw lastError;
}
