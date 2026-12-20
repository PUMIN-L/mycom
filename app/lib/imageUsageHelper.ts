import { query } from "./db";
import { RowDataPacket } from "mysql2";
import { deleteCloudinaryImage, extractPublicId } from "./cloudinaryHelper";
import { unreadableImageDataMessage } from "./orphanDelete";
import { QUOTATION_LOGOS_SETTING } from "./quotationLogo";

export type ExcludeSource = {
  type: "product" | "content" | "document" | "quotation";
  id: string;
};

/**
 * Checks if a given Cloudinary image URL is still referenced by any product,
 * document, content block, quotation (uploaded images or line items),
 * salesperson (their signature picture), accounting document (the signature
 * picture it prints), the quotation logo library (an uploaded logo) or purchase
 * order (the approver's signature picture it keeps and prints) in the database.
 * @param imageUrl The URL to check
 * @param excludeSource The entity currently being deleted (to ignore it in the check)
 */
export async function isCloudinaryImageInUse(
  imageUrl: string,
  excludeSource?: ExcludeSource
): Promise<boolean> {
  if (!imageUrl || !imageUrl.includes("cloudinary.com")) return false;

  // 1. Check products table (Strict Equality)
  let productSql = "SELECT id FROM products WHERE image = ?";
  const productParams: any[] = [imageUrl];
  if (excludeSource?.type === "product") {
    productSql += " AND id != ?";
    productParams.push(excludeSource.id);
  }
  productSql += " LIMIT 1";
  const [productRows] = await query<RowDataPacket[]>(productSql, productParams);
  if (productRows.length > 0) return true;

  // 2. Check documents table (Strict Equality)
  let docSql = "SELECT id FROM documents WHERE (pdfUrl = ? OR coverUrl = ?)";
  const docParams: any[] = [imageUrl, imageUrl];
  if (excludeSource?.type === "document") {
    docSql += " AND id != ?";
    docParams.push(excludeSource.id);
  }
  docSql += " LIMIT 1";
  const [docRows] = await query<RowDataPacket[]>(docSql, docParams);
  if (docRows.length > 0) return true;

  // 3. Check contents table (JSON_SEARCH for exact match inside JSON array, prevents OOM and substring errors)
  let contentSql = "SELECT id FROM contents WHERE JSON_SEARCH(blocks, 'one', ?) IS NOT NULL";
  const contentParams: any[] = [imageUrl];
  if (excludeSource?.type === "content") {
    contentSql += " AND id != ?";
    contentParams.push(excludeSource.id);
  }
  contentSql += " LIMIT 1";
  const [contentRows] = await query<RowDataPacket[]>(contentSql, contentParams);
  if (contentRows.length > 0) return true;

  // 4. Check quotations table — both columns. `uploadedImages` lists the
  // images uploaded specifically for a quote (a custom line-item photo; an
  // "แก้ไข New Ver." clone reuses the same URL). `data` is the quote itself,
  // and a line item picked from the catalog carries a COPY of the product's
  // image URL (quotation/page.tsx: `imageUrl: p.image, imageUploaded: false`)
  // that is not in uploadedImages. Replacing that product's photo must not
  // delete the image an old quotation still prints.
  let quotationSql =
    "SELECT id FROM quotations WHERE (JSON_SEARCH(uploadedImages, 'one', ?) IS NOT NULL OR JSON_SEARCH(data, 'one', ?) IS NOT NULL)";
  const quotationParams: any[] = [imageUrl, imageUrl];
  if (excludeSource?.type === "quotation") {
    quotationSql += " AND id != ?";
    quotationParams.push(excludeSource.id);
  }
  quotationSql += " LIMIT 1";
  const [quotationRows] = await query<RowDataPacket[]>(quotationSql, quotationParams);
  if (quotationRows.length > 0) return true;

  // 5. Check salespeople — a signature picture (samples/mycom/signatures, v65).
  // It is printed on quotations, so /api/upload/delete (which asks this) must
  // never delete it while a salesperson still has it. No exclusion: nothing
  // that is being deleted through here owns a signature.
  const [salespersonRows] = await query<RowDataPacket[]>(
    "SELECT id FROM salespeople WHERE signatureUrl = ? LIMIT 1",
    [imageUrl]
  );
  if (salespersonRows.length > 0) return true;

  // 6. Check acc_documents — the signature picture an accounting document
  // PRINTS over our sign line (v68). A document keeps its own copy of the
  // address taken when a salesperson was picked, so the picture stays in use
  // after that person's picture is changed or the person is deleted — and every
  // reprint of the document needs it. No exclusion, like the salespeople check.
  const [documentRows] = await query<RowDataPacket[]>(
    "SELECT id FROM acc_documents WHERE signatureUrl = ? LIMIT 1",
    [imageUrl]
  );
  if (documentRows.length > 0) return true;

  // 7. The quotation logo library (the owner, 2026-12-16) — the uploaded logos
  // (samples/mycom/logos) are ONE JSON value in the settings row
  // `quotation_logos`. A new quotation prints the default logo, and a saved one
  // keeps its own copy of the address (found by check 4), so a logo the library
  // still holds must never be deleted from here. No exclusion: nothing that is
  // being deleted through here owns a logo.
  const [logoRows] = await query<RowDataPacket[]>(
    "SELECT value FROM settings WHERE name = ?",
    [QUOTATION_LOGOS_SETTING]
  );
  if (logoRows.length > 0 && settingValueHoldsImage(logoRows[0].value, imageUrl)) return true;

  // 8. Check purchase_orders — a saved PO keeps its OWN copy of the approver's
  // signature picture in `data` (`approverSignatureUrl`), the way an accounting
  // document does (check 6). That copy outlives the salesperson's picture
  // (replaced, or the person deleted), and every reprint of an old PO needs it.
  // Cancelled and replaced POs count too: they can still be opened and printed.
  // No exclusion: nothing that is being deleted through here owns a PO's picture.
  const [purchaseOrderRows] = await query<RowDataPacket[]>(
    "SELECT id FROM purchase_orders WHERE JSON_SEARCH(data, 'one', ?) IS NOT NULL LIMIT 1",
    [imageUrl]
  );
  if (purchaseOrderRows.length > 0) return true;

  return false;
}

/**
 * Whether a settings value (JSON text, or already parsed) holds `imageUrl`
 * anywhere inside it. Read LENIENTLY so nothing stored is missed: every
 * Cloudinary address anywhere in the JSON counts, whatever the shape around it.
 * An empty value or none holds nothing. A text that is not JSON cannot be read —
 * the safe answer is "in use" when its raw text contains the address.
 */
function settingValueHoldsImage(value: unknown, imageUrl: string): boolean {
  if (value === null || value === undefined || value === "") return false;
  let json = value;
  if (typeof value === "string") {
    try {
      json = JSON.parse(value);
    } catch {
      return value.includes(imageUrl);
    }
  }
  const urls = new Set<string>();
  collectCloudinaryUrls(json, urls);
  return urls.has(imageUrl);
}

/**
 * Deletes an image from Cloudinary ONLY if nothing else in the database still
 * references it (see isCloudinaryImageInUse).
 */
export async function safeDeleteCloudinaryImage(
  imageUrl: string,
  excludeSource?: ExcludeSource
): Promise<boolean> {
  if (!imageUrl || !imageUrl.includes("cloudinary.com")) return false;

  const inUse = await isCloudinaryImageInUse(imageUrl, excludeSource);
  if (inUse) {
    console.log(`[SafeDelete] Image ${imageUrl} is still in use. Skipping Cloudinary deletion.`);
    return false;
  }
  
  return await deleteCloudinaryImage(imageUrl);
}

/**
 * Deletes multiple images from Cloudinary ONLY if they are not referenced
 * elsewhere in the database.
 */
export async function safeDeleteCloudinaryImages(
  imageUrls: string[],
  excludeSource?: ExcludeSource
): Promise<void> {
  // We process these sequentially to avoid hammering the DB/Cloudinary,
  // but they could be parallelized if needed.
  for (const url of imageUrls) {
    await safeDeleteCloudinaryImage(url, excludeSource);
  }
}

// ── Orphan scanning ──────────────────────────────────────────────────────────

const QUOTATION_PAGE = 100;

/**
 * A row that may hold pictures could not be read. The scan that lists "unused"
 * files stops on it instead of skipping the row: a skipped row's pictures look
 * unused, and "unused" is what the scanner offers to delete. `place` says
 * where, e.g. `contents c1`, `quotations q1`, `purchase_orders po1`.
 */
export class UnreadableImageDataError extends Error {
  readonly place: string;
  constructor(place: string) {
    super(unreadableImageDataMessage(place));
    this.name = "UnreadableImageDataError";
    this.place = place;
  }
}

// A file on Cloudinary inside a longer text (a link in a rich-text block, an
// <img> in its HTML). ASCII only — a Cloudinary address is — so a Thai word
// written straight after it is not taken along.
const CLOUDINARY_ADDRESS = /https:\/\/res\.cloudinary\.com\/[A-Za-z0-9\-._~:/?#@!$&*+,;=%]+/g;
const TRAILING_PUNCTUATION = /[.,;:!?]+$/;

/** Add every Cloudinary address in `text`: the text itself when it is one bare address, and each one inside it. */
function addCloudinaryAddresses(text: string, urls: Set<string>): void {
  if (!text.includes("cloudinary.com")) return;
  if (!/[\s"'<>]/.test(text)) urls.add(text); // one bare address, whatever its form
  for (const [address] of text.matchAll(CLOUDINARY_ADDRESS)) {
    urls.add(address);
    // "…see https://res.cloudinary.com/x/a.jpg." — keep the address without the
    // sentence's full stop too. Counting one too many as used is the safe side.
    const trimmed = address.replace(TRAILING_PUNCTUATION, "");
    if (trimmed !== address) urls.add(trimmed);
  }
}

/**
 * Every Cloudinary address anywhere inside a JSON value, of any shape — an
 * object where a list was expected, a null block, a field added later. For
 * every blob whose shape is the client's (a content's blocks, a quotation's
 * `data`).
 */
function collectCloudinaryUrls(value: unknown, urls: Set<string>): void {
  if (typeof value === "string") {
    addCloudinaryAddresses(value, urls);
  } else if (Array.isArray(value)) {
    for (const v of value) collectCloudinaryUrls(v, urls);
  } else if (value && typeof value === "object") {
    for (const v of Object.values(value as Record<string, unknown>)) collectCloudinaryUrls(v, urls);
  }
}

/**
 * A JSON column's value: already parsed (mysql2 parses JSON columns), or JSON
 * text. NULL holds no pictures. Text that is not JSON is unreadable (`place`).
 */
function readJson(value: unknown, place: string): unknown {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value);
  } catch {
    throw new UnreadableImageDataError(place);
  }
}

/**
 * Every row of a big table, a page of QUOTATION_PAGE at a time: `sql` is
 * `… WHERE id > ? ORDER BY id LIMIT ?`, asked with the last id seen and the page
 * size, until a page comes back short.
 */
async function forEachRowPaged(sql: string, onRow: (row: RowDataPacket) => void): Promise<void> {
  for (let after = ""; ; ) {
    const [rows] = await query<RowDataPacket[]>(sql, [after, QUOTATION_PAGE]);
    for (const row of rows) onRow(row);
    if (rows.length < QUOTATION_PAGE) break;
    after = String(rows[rows.length - 1].id);
  }
}

/**
 * Collect every Cloudinary URL currently referenced anywhere in the database
 * (products, documents, contents, quotations, salespeople's signature
 * pictures, the signature pictures accounting documents print, the quotation
 * logo library, the pictures saved purchase orders keep). Returns a Set for
 * O(1) lookup.
 *
 * Throws {@link UnreadableImageDataError} when a content's blocks, a
 * quotation's or purchase order's data or the logo library's value cannot be
 * read — see there.
 */
export async function getAllUsedImageUrls(): Promise<Set<string>> {
  const urls = new Set<string>();

  // 1. Product thumbnails
  const [productRows] = await query<RowDataPacket[]>(
    "SELECT image FROM products WHERE image IS NOT NULL AND image != ''"
  );
  for (const row of productRows) {
    if (row.image && row.image.includes("cloudinary.com")) urls.add(row.image);
  }

  // 2. Document PDFs + covers
  const [docRows] = await query<RowDataPacket[]>(
    "SELECT pdfUrl, coverUrl FROM documents"
  );
  for (const row of docRows) {
    if (row.pdfUrl && row.pdfUrl.includes("cloudinary.com")) urls.add(row.pdfUrl);
    if (row.coverUrl && row.coverUrl.includes("cloudinary.com")) urls.add(row.coverUrl);
  }

  // 3. Content blocks — the same deep walk as the quotations: a block's
  // `imageUrl` / `imageUrls[]`, but also any other field, and a link inside a
  // text block.
  const [contentRows] = await query<RowDataPacket[]>(
    "SELECT id, blocks FROM contents WHERE blocks IS NOT NULL"
  );
  for (const row of contentRows) {
    collectCloudinaryUrls(readJson(row.blocks, `contents ${row.id}`), urls);
  }

  // 4. Quotations: the images uploaded for the quote (`uploadedImages`) AND
  // every URL inside the quote itself (`data`) — a catalog line item carries a
  // copy of the product's image URL that uploadedImages does not list (see
  // isCloudinaryImageInUse). A page at a time: two years of quotes, up to
  // 200 KB each (the save route's cap), is too much to hold at once.
  await forEachRowPaged("SELECT id, uploadedImages, data FROM quotations WHERE id > ? ORDER BY id LIMIT ?", (row) => {
    const place = `quotations ${row.id}`;
    collectCloudinaryUrls(readJson(row.uploadedImages, place), urls);
    collectCloudinaryUrls(readJson(row.data, place), urls);
  });

  // 5. Salespeople's signature pictures (v65). They live in
  // samples/mycom/signatures, which the scan lists with every other file (it
  // lists by the prefix samples/mycom) — left out here, a signature printed on
  // quotations would be offered for deletion.
  const [signatureRows] = await query<RowDataPacket[]>(
    "SELECT signatureUrl FROM salespeople WHERE signatureUrl IS NOT NULL AND signatureUrl != ''"
  );
  for (const row of signatureRows) {
    if (row.signatureUrl && row.signatureUrl.includes("cloudinary.com")) urls.add(row.signatureUrl);
  }

  // 6. The signature pictures accounting documents print over our sign line
  // (v68) — each document keeps its OWN copy of the address, which can outlive
  // the salesperson's picture (replaced, or the person deleted). DISTINCT: the
  // same picture sits on many documents.
  const [documentSignatureRows] = await query<RowDataPacket[]>(
    "SELECT DISTINCT signatureUrl FROM acc_documents WHERE signatureUrl IS NOT NULL AND signatureUrl != ''"
  );
  for (const row of documentSignatureRows) {
    if (row.signatureUrl && row.signatureUrl.includes("cloudinary.com")) urls.add(row.signatureUrl);
  }

  // 7. The quotation logo library (the owner, 2026-12-16): the uploaded logos
  // live in samples/mycom/logos, which the scan lists with every other file —
  // left out here, a logo every new quotation prints would be offered for
  // deletion. ONE settings row of JSON; read with the same deep walk (any
  // shape, so nothing stored is missed). No row, or the empty value the row is
  // created with, holds nothing. A value that is not JSON STOPS the scan
  // (readJson) — never skipped: a skipped library's logos would look unused.
  const [logoRows] = await query<RowDataPacket[]>(
    "SELECT value FROM settings WHERE name = ?",
    [QUOTATION_LOGOS_SETTING]
  );
  for (const row of logoRows) {
    if (row.value === null || row.value === undefined || row.value === "") continue;
    collectCloudinaryUrls(readJson(row.value, `settings ${QUOTATION_LOGOS_SETTING}`), urls);
  }

  // 8. Saved purchase orders (`purchase_orders.data`) — each keeps its OWN copy
  // of the approver's signature picture (`approverSignatureUrl`), which outlives
  // the salesperson's picture (replaced, or the person deleted) and is printed
  // again with every reprint, so it must never look unused. The same deep walk
  // as the quotations, a page at a time, and cancelled and replaced POs are read
  // too: they can still be opened. A `data` that is not JSON STOPS the scan
  // (readJson) — never skipped: its pictures would look unused.
  await forEachRowPaged("SELECT id, data FROM purchase_orders WHERE id > ? ORDER BY id LIMIT ?", (row) => {
    collectCloudinaryUrls(readJson(row.data, `purchase_orders ${row.id}`), urls);
  });

  return urls;
}
