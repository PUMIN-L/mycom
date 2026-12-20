import "server-only";
import type { RowDataPacket } from "mysql2";
import { query } from "./db";
import { displayText, htmlToText } from "./stripHtml";
import type { ImageReference } from "./missingImages";
import { QUOTATION_LOGOS_SETTING, parseLogoLibrary } from "./quotationLogo";

// Every place the site SHOWS a Cloudinary file, with the page it is on — for
// the missing-image scan (lib/missingImages.ts). The same sources as
// imageUsageHelper.getAllUsedImageUrls, which protects files from deletion,
// minus quotations' `uploadedImages`: that list only records which uploads a
// quote owns, and a file in it that the quote no longer prints shows nowhere.
// A salesperson's signature picture IS listed (since step 5.2 a quotation prints it), and so is the copy of it
// an accounting document keeps and prints (v68), and so is every logo in the quotation logo library (a quotation
// prints the one it is saved with above our company's name — that copy, `logoUrl` in the quotation's data, is found by
// the quotations' deep walk like any other address in `data`), and so is the approver's signature picture a saved
// purchase order keeps its own copy of in its `data` and prints on every reprint (read like the quotations).
// __tests__/lib/imageReferences.test.ts holds the two lists together.

const PAGE_SIZE = 100;

const BLOCK_LABEL: Record<string, string> = {
  image: "รูป",
  "text-image": "ข้อความ + รูป",
  gallery: "แกลเลอรี",
};

/** Each accounting paper's own page, where its signature is picked again. */
const ACCOUNTING_PAGE: Record<string, string> = {
  INV: "/accounting/invoices",
  BN: "/accounting/billing-notes",
  RE: "/accounting/receipts",
  CN: "/accounting/credit-notes",
  DN: "/accounting/debit-notes",
};

const isCloudinaryUrl = (value: unknown): value is string =>
  typeof value === "string" && value.includes("cloudinary.com");

function parsedJson(value: unknown): unknown {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value);
  } catch {
    return null; // malformed: nothing to show, nothing to find
  }
}

/**
 * Every Cloudinary URL inside a document's JSON (a quotation's or a purchase
 * order's `data`, whose shape is the client's), with where it sits: "รายการที่ 3" for a line
 * item (`items[2]`), otherwise just "in the document".
 */
function documentImages(data: unknown): { url: string; where: string }[] {
  const found: { url: string; where: string }[] = [];
  const walk = (value: unknown, item: number | null, parentKey: string | null) => {
    if (isCloudinaryUrl(value)) {
      found.push({ url: value, where: item === null ? "รูปในเอกสาร" : `รายการที่ ${item + 1}` });
      return;
    }
    if (Array.isArray(value)) {
      value.forEach((v, i) => walk(v, parentKey === "items" && item === null ? i : item, null));
      return;
    }
    if (value && typeof value === "object") {
      for (const [k, v] of Object.entries(value as Record<string, unknown>)) walk(v, item, k);
    }
  };
  walk(data, null, null);
  return found;
}

function customerOf(data: unknown): string {
  if (!data || typeof data !== "object") return "";
  const d = data as Record<string, unknown>;
  for (const key of ["customerCompany", "customerContact", "customerName"]) {
    if (typeof d[key] === "string" && d[key].trim()) return displayText(d[key] as string);
  }
  return "";
}

/** The supplier a purchase order is addressed to (`supplierCompany` in its data). */
function supplierOf(data: unknown): string {
  if (!data || typeof data !== "object") return "";
  const name = (data as Record<string, unknown>).supplierCompany;
  return typeof name === "string" ? displayText(name) : "";
}

const documentTitle = (docNo: unknown, party: string, fallback: string) =>
  [displayText(String(docNo ?? "")), party].filter(Boolean).join(" · ") || fallback;

/** Every Cloudinary file the site shows, one reference per place it is shown. */
export async function listImageReferences(): Promise<ImageReference[]> {
  const refs: ImageReference[] = [];

  // 1. Showcase content pages: block pictures and gallery pictures.
  const [contentRows] = await query<RowDataPacket[]>(
    "SELECT id, title, blocks FROM contents WHERE blocks IS NOT NULL"
  );
  for (const row of contentRows) {
    const blocks = parsedJson(row.blocks);
    if (!Array.isArray(blocks)) continue;
    const id = String(row.id);
    const page = {
      kind: "content" as const,
      sourceId: id,
      title: htmlToText(String(row.title ?? "")) || id,
      href: `/showcase/${encodeURIComponent(id)}`,
      hidden: false,
    };
    blocks.forEach((block: Record<string, unknown> | null, i) => {
      if (!block || typeof block !== "object") return;
      const label = `บล็อกที่ ${i + 1} (${BLOCK_LABEL[String(block.type)] ?? String(block.type ?? "")})`;
      if (isCloudinaryUrl(block.imageUrl)) refs.push({ ...page, url: block.imageUrl, where: label });
      if (Array.isArray(block.imageUrls)) {
        block.imageUrls.forEach((u, j) => {
          if (isCloudinaryUrl(u)) refs.push({ ...page, url: u, where: `${label} · รูปที่ ${j + 1}` });
        });
      }
    });
  }

  // 2. Product pictures.
  const [productRows] = await query<RowDataPacket[]>(
    "SELECT id, image, title_th, title_en, isPublished FROM products WHERE image IS NOT NULL AND image != ''"
  );
  for (const row of productRows) {
    if (!isCloudinaryUrl(row.image)) continue;
    const id = String(row.id);
    refs.push({
      url: row.image,
      kind: "product",
      sourceId: id,
      title: htmlToText(String(row.title_th ?? "")) || htmlToText(String(row.title_en ?? "")) || id,
      where: "รูปสินค้า",
      href: `/edit-product/${encodeURIComponent(id)}`,
      hidden: row.isPublished === 0 || row.isPublished === false,
    });
  }

  // 3. Catalogs: the cover picture and the PDF itself.
  const [docRows] = await query<RowDataPacket[]>(
    "SELECT id, title, pdfUrl, coverUrl, isPublished FROM documents"
  );
  for (const row of docRows) {
    const id = String(row.id);
    const page = {
      kind: "document" as const,
      sourceId: id,
      title: displayText(String(row.title ?? "")) || id,
      href: "/documents",
      hidden: row.isPublished === 0 || row.isPublished === false,
    };
    if (isCloudinaryUrl(row.coverUrl)) refs.push({ ...page, url: row.coverUrl, where: "รูปปก" });
    if (isCloudinaryUrl(row.pdfUrl)) refs.push({ ...page, url: row.pdfUrl, where: "ไฟล์ PDF" });
  }

  // 4. Salespeople: the signature picture, printed on every quotation they send (step 5.2). Fixed on the salespeople tab.
  const [signatureRows] = await query<RowDataPacket[]>(
    "SELECT id, name, signatureUrl FROM salespeople WHERE signatureUrl IS NOT NULL AND signatureUrl != ''"
  );
  for (const row of signatureRows) {
    if (!isCloudinaryUrl(row.signatureUrl)) continue;
    const id = String(row.id);
    refs.push({
      url: row.signatureUrl,
      kind: "salesperson",
      sourceId: id,
      title: `ลายเซ็น ${displayText(String(row.name ?? "")) || id}`,
      where: "รูปลายเซ็น",
      href: "/customers?tab=salespeople",
      hidden: false,
    });
  }

  // 5. Accounting documents: the signature picture picked on a paper's page and printed over OUR sign line (v68). Each
  // document keeps its own copy of the address, which outlives the salesperson's picture — so a missing file is fixed
  // by picking again on the document's page. ONE read of the documents that have one.
  const [accountingRows] = await query<RowDataPacket[]>(
    "SELECT id, docType, docNo, signerName, signatureUrl FROM acc_documents WHERE signatureUrl IS NOT NULL AND signatureUrl != ''"
  );
  for (const row of accountingRows) {
    if (!isCloudinaryUrl(row.signatureUrl)) continue;
    const id = String(row.id);
    const name = displayText(String(row.signerName ?? ""));
    const docNo = displayText(String(row.docNo ?? ""));
    refs.push({
      url: row.signatureUrl,
      kind: "accountingDocument",
      sourceId: id,
      title: `ลายเซ็น ${[name, docNo].filter(Boolean).join(" · ") || id}`,
      where: "รูปลายเซ็น",
      href: `${ACCOUNTING_PAGE[String(row.docType)] ?? "/accounting/invoices"}/${encodeURIComponent(id)}`,
      hidden: false,
    });
  }

  // 6. The quotation logo library (the owner, 2026-12-16): every uploaded logo, printed above our company's name on the
  // quotations. ONE settings row of JSON; read with parseLogoLibrary, which keeps only entries it can print (an empty
  // value, a value that is not JSON or an entry that is not one of our logo addresses lists nothing — this scan deletes
  // nothing, so it skips what it cannot read). A missing file is fixed on the logo settings page, by uploading it again.
  const [logoRows] = await query<RowDataPacket[]>("SELECT value FROM settings WHERE name = ?", [QUOTATION_LOGOS_SETTING]);
  for (const row of logoRows) {
    for (const logo of parseLogoLibrary(typeof row.value === "string" ? row.value : null).logos) {
      refs.push({
        url: logo.url,
        kind: "quotationLogo",
        sourceId: logo.id,
        title: `โลโก้ ${displayText(logo.name) || logo.id}`,
        where: "คลังโลโก้ใบเสนอราคา",
        href: "/settings/quotation-logo",
        hidden: false,
      });
    }
  }

  // 7. Documents with a JSON `data` — what they print: the quotations, then the purchase orders (the approver's signature
  // picture a saved PO keeps its own copy of; cancelled and replaced ones too, they can still be opened). A page at a
  // time: two years of quotes, up to 200 KB each, is too much to hold at once.
  const documents = [
    {
      kind: "quotation" as const,
      sql: "SELECT id, docNo, data FROM quotations WHERE id > ? ORDER BY id LIMIT ?",
      href: (id: string) => `/quotation?id=${encodeURIComponent(id)}&view=1`,
      title: (docNo: unknown, data: unknown, id: string) => documentTitle(docNo, customerOf(data), id),
    },
    {
      kind: "purchaseOrder" as const,
      sql: "SELECT id, docNo, data FROM purchase_orders WHERE id > ? ORDER BY id LIMIT ?",
      href: (id: string) => `/purchase-order?id=${encodeURIComponent(id)}`,
      title: (docNo: unknown, data: unknown, id: string) => documentTitle(docNo, supplierOf(data), id),
    },
  ];
  for (const source of documents) {
    for (let after = ""; ; ) {
      const [rows] = await query<RowDataPacket[]>(source.sql, [after, PAGE_SIZE]);
      for (const row of rows) {
        const id = String(row.id);
        const data = parsedJson(row.data);
        const images = documentImages(data);
        if (images.length === 0) continue;
        const page = {
          kind: source.kind,
          sourceId: id,
          title: source.title(row.docNo, data, id),
          href: source.href(id),
          hidden: false,
        };
        for (const image of images) refs.push({ ...page, ...image });
      }
      if (rows.length < PAGE_SIZE) break;
      after = String(rows[rows.length - 1].id);
    }
  }

  return refs;
}
