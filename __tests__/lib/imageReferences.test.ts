// @vitest-environment node
/**
 * Every place the site shows a Cloudinary file, with its page
 * (app/lib/imageReferences.ts) — and the same places imageUsageHelper's
 * getAllUsedImageUrls protects from deletion, so a new image location added
 * to one and not the other fails here.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/app/lib/db", () => ({ query: vi.fn() }));
vi.mock("@/app/lib/cloudinaryHelper", () => ({ deleteCloudinaryImage: vi.fn(), extractPublicId: vi.fn() }));
import { query } from "@/app/lib/db";
import { listImageReferences } from "@/app/lib/imageReferences";
import { getAllUsedImageUrls } from "@/app/lib/imageUsageHelper";

const CLD = "https://res.cloudinary.com/demo/image/upload/v1/";

type Rows = Record<string, unknown>[];
let tables: {
  contents: Rows;
  products: Rows;
  documents: Rows;
  quotations: Rows;
  purchaseOrders: Rows;
  salespeople: Rows;
  accDocuments: Rows;
  settings: Rows;
};

/** The quotation logo library as it sits in the settings table (`{ name, value }`). */
const libraryRow = (logos: Record<string, unknown>[], defaultId = "builtin") => ({
  name: "quotation_logos",
  value: JSON.stringify({ logos, defaultId }),
});
const LOGO_DIR = `${CLD}samples/mycom/logos/`;
const logoEntry = (id: string, name: string, file = `${id}.png`) => ({ id, url: `${LOGO_DIR}${file}`, name, createdAt: "2026-12-16T00:00:00.000Z" });

/** Answers each query from `tables`, paging quotations like the store asks. Any
 *  other table — the old billing_documents among them — is an error. */
function fakeDb() {
  vi.mocked(query).mockImplementation((async (sql: string, params: unknown[] = []) => {
    const page = (rows: Rows) => {
      const [after, limit] = params as [string, number];
      return rows
        .filter((r) => String(r.id) > after)
        .sort((a, b) => String(a.id).localeCompare(String(b.id)))
        .slice(0, limit);
    };
    if (/FROM contents/.test(sql)) return [tables.contents, []];
    if (/FROM products/.test(sql)) return [tables.products, []];
    if (/FROM documents/.test(sql)) return [tables.documents, []];
    if (/FROM quotations/.test(sql)) return [params.length ? page(tables.quotations) : tables.quotations, []];
    // A saved purchase order's own copy of the approver's signature picture (in its `data`): paged like the quotations.
    if (/FROM purchase_orders/.test(sql)) return [page(tables.purchaseOrders), []];
    // A salesperson's signature picture (v65): getAllUsedImageUrls protects it,
    // and since step 5.2 a quotation PRINTS it — so listImageReferences lists it.
    if (/FROM salespeople/.test(sql)) return [tables.salespeople, []];
    // The signature picture an accounting document prints over our sign line (v68): its own copy of the address.
    if (/FROM acc_documents/.test(sql)) return [tables.accDocuments, []];
    // The quotation logo library (the owner, 2026-12-16): ONE settings row, asked for by its name.
    if (/FROM settings/.test(sql)) return [tables.settings.filter((r) => r.name === params[0]), []];
    throw new Error(`unexpected SQL: ${sql}`);
  }) as never);
}

beforeEach(() => {
  vi.clearAllMocks();
  tables = { contents: [], products: [], documents: [], quotations: [], purchaseOrders: [], salespeople: [], accDocuments: [], settings: [] };
  fakeDb();
});

describe("listImageReferences", () => {
  it("content pages: a block's picture and each gallery picture, with the block and position", async () => {
    tables.contents = [
      {
        id: "c1",
        title: "<p>YASUDA &amp; No.120-FWP</p>",
        blocks: [
          { type: "text-image", imageUrl: `${CLD}a.jpg` },
          { type: "text", content: "<p>no picture</p>" },
          { type: "gallery", imageUrls: [`${CLD}b.png`, "/local.png", `${CLD}c.jpg`] },
          { type: "image", imageUrl: "https://example.com/not-cloudinary.jpg" },
          null,
        ],
      },
    ];
    expect(await listImageReferences()).toEqual([
      { kind: "content", sourceId: "c1", title: "YASUDA & No.120-FWP", href: "/showcase/c1", hidden: false, url: `${CLD}a.jpg`, where: "บล็อกที่ 1 (ข้อความ + รูป)" },
      { kind: "content", sourceId: "c1", title: "YASUDA & No.120-FWP", href: "/showcase/c1", hidden: false, url: `${CLD}b.png`, where: "บล็อกที่ 3 (แกลเลอรี) · รูปที่ 1" },
      { kind: "content", sourceId: "c1", title: "YASUDA & No.120-FWP", href: "/showcase/c1", hidden: false, url: `${CLD}c.jpg`, where: "บล็อกที่ 3 (แกลเลอรี) · รูปที่ 3" },
    ]);
  });

  it("reads blocks stored as a JSON string, and skips ones it cannot read", async () => {
    tables.contents = [
      { id: "s", title: "", blocks: JSON.stringify([{ type: "image", imageUrl: `${CLD}s.jpg` }]) },
      { id: "bad", title: "x", blocks: "{not json" },
      { id: "obj", title: "x", blocks: { not: "an array" } },
    ];
    const refs = await listImageReferences();
    expect(refs).toEqual([expect.objectContaining({ sourceId: "s", title: "s", where: "บล็อกที่ 1 (รูป)" })]);
  });

  it("products: the picture, named by the Thai title (else English, else id), hidden when unpublished", async () => {
    tables.products = [
      { id: "p1", image: `${CLD}p1.jpg`, title_th: "<p>เครื่องชั่ง</p>", title_en: "Scale", isPublished: 1 },
      { id: "p2", image: `${CLD}p2.jpg`, title_th: "", title_en: "<p>Oven</p>", isPublished: 0 },
      { id: "p3", image: `${CLD}p3.jpg`, title_th: "", title_en: "", isPublished: false },
      { id: "p4", image: "/images/local.png", title_th: "ท้องถิ่น", title_en: "", isPublished: 1 },
    ];
    expect(await listImageReferences()).toEqual([
      { url: `${CLD}p1.jpg`, kind: "product", sourceId: "p1", title: "เครื่องชั่ง", where: "รูปสินค้า", href: "/edit-product/p1", hidden: false },
      { url: `${CLD}p2.jpg`, kind: "product", sourceId: "p2", title: "Oven", where: "รูปสินค้า", href: "/edit-product/p2", hidden: true },
      { url: `${CLD}p3.jpg`, kind: "product", sourceId: "p3", title: "p3", where: "รูปสินค้า", href: "/edit-product/p3", hidden: true },
    ]);
  });

  it("catalogs: the cover and the PDF, hidden when unpublished", async () => {
    tables.documents = [
      { id: "d1", title: "แคตตาล็อก A & B", coverUrl: `${CLD}cover.jpg`, pdfUrl: "https://res.cloudinary.com/demo/raw/upload/v1/a.pdf", isPublished: 0 },
    ];
    const refs = await listImageReferences();
    expect(refs.map((r) => [r.where, r.title, r.href, r.hidden])).toEqual([
      ["รูปปก", "แคตตาล็อก A & B", "/documents", true],
      ["ไฟล์ PDF", "แคตตาล็อก A & B", "/documents", true],
    ]);
  });

  it("quotations: line-item pictures by item number, titled by number and customer, opened read-only", async () => {
    tables.quotations = [
      {
        id: "q1",
        docNo: "QT2026-0001",
        data: JSON.stringify({
          customerCompany: "บริษัท ก",
          items: [{ imageUrl: "" }, { imageUrl: `${CLD}q-item2.jpg`, machines: [{ photo: `${CLD}q-nested.jpg` }] }],
          logo: `${CLD}q-logo.png`,
        }),
      },
      { id: "q2", docNo: "QT2026-0002", data: { items: [{ imageUrl: "https://example.com/x.jpg" }] } },
    ];
    const refs = await listImageReferences();
    expect(refs).toEqual([
      { kind: "quotation", sourceId: "q1", title: "QT2026-0001 · บริษัท ก", href: "/quotation?id=q1&view=1", hidden: false, url: `${CLD}q-item2.jpg`, where: "รายการที่ 2" },
      { kind: "quotation", sourceId: "q1", title: "QT2026-0001 · บริษัท ก", href: "/quotation?id=q1&view=1", hidden: false, url: `${CLD}q-nested.jpg`, where: "รายการที่ 2" },
      { kind: "quotation", sourceId: "q1", title: "QT2026-0001 · บริษัท ก", href: "/quotation?id=q1&view=1", hidden: false, url: `${CLD}q-logo.png`, where: "รูปในเอกสาร" },
    ]);
  });

  // Step 5.2: the picture a salesperson signs with is printed on every
  // quotation they send, so a missing one must be found like a missing product
  // picture — and be fixable from the page where it is uploaded.
  it("salespeople: the signature picture, titled by the name, opened on the salespeople tab", async () => {
    tables.salespeople = [
      { id: "s1", name: "คุณวิชัย", signatureUrl: `${CLD}samples/mycom/signatures/wichai.png` },
      { id: "s2", name: "คุณสมศรี & ลูกน้อง", signatureUrl: `${CLD}samples/mycom/signatures/somsri.jpg` },
      { id: "s3", name: "ไม่มีรูป", signatureUrl: null },
      { id: "s4", name: "ว่าง", signatureUrl: "" },
      { id: "s5", name: "ที่อื่น", signatureUrl: "https://example.com/not-cloudinary.png" },
    ];
    expect(await listImageReferences()).toEqual([
      { kind: "salesperson", sourceId: "s1", title: "ลายเซ็น คุณวิชัย", where: "รูปลายเซ็น", href: "/customers?tab=salespeople", hidden: false, url: `${CLD}samples/mycom/signatures/wichai.png` },
      { kind: "salesperson", sourceId: "s2", title: "ลายเซ็น คุณสมศรี & ลูกน้อง", where: "รูปลายเซ็น", href: "/customers?tab=salespeople", hidden: false, url: `${CLD}samples/mycom/signatures/somsri.jpg` },
    ]);
  });

  it("a salesperson with no name is titled by the id", async () => {
    tables.salespeople = [{ id: "s9", name: "", signatureUrl: `${CLD}samples/mycom/signatures/x.png` }];
    expect((await listImageReferences())[0].title).toBe("ลายเซ็น s9");
  });

  it("asks only for salespeople who have a picture", async () => {
    await listImageReferences();
    const asked = vi.mocked(query).mock.calls.map(([sql]) => String(sql)).filter((sql) => /FROM salespeople/.test(sql));
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatch(/signatureUrl IS NOT NULL/);
    expect(asked[0]).toMatch(/signatureUrl != ''/);
  });

  // Schema v68: an accounting paper PRINTS the signature picture picked on its page — its own copy of the address, which
  // outlives the salesperson's picture — so a missing one must be found like the salesperson's own, and be fixable from
  // the document's page (pick again).
  describe("accounting documents: the signature picture printed over our sign line", () => {
    const SIG = `${CLD}samples/mycom/signatures/`;

    it("is its own kind, titled by the name picked and the number, opened on the document's page", async () => {
      tables.accDocuments = [
        { id: "i1", docType: "INV", docNo: "INV2026120001", signerName: "คุณวิชัย", signatureUrl: `${SIG}wichai.png` },
        { id: "b1", docType: "BN", docNo: "BN2026120002", signerName: "คุณสมศรี & ลูกน้อง", signatureUrl: `${SIG}somsri.jpg` },
      ];
      expect(await listImageReferences()).toEqual([
        { kind: "accountingDocument", sourceId: "i1", title: "ลายเซ็น คุณวิชัย · INV2026120001", where: "รูปลายเซ็น", href: "/accounting/invoices/i1", hidden: false, url: `${SIG}wichai.png` },
        { kind: "accountingDocument", sourceId: "b1", title: "ลายเซ็น คุณสมศรี & ลูกน้อง · BN2026120002", where: "รูปลายเซ็น", href: "/accounting/billing-notes/b1", hidden: false, url: `${SIG}somsri.jpg` },
      ]);
    });

    it("opens each type of paper on its own page: invoice, billing note, receipt, credit note, debit note", async () => {
      tables.accDocuments = ["INV", "BN", "RE", "CN", "DN"].map((docType) => ({
        id: `x-${docType}`, docType, docNo: `${docType}1`, signerName: "ก", signatureUrl: `${SIG}${docType}.png`,
      }));
      const refs = await listImageReferences();
      expect(refs.map((r) => r.href)).toEqual([
        "/accounting/invoices/x-INV",
        "/accounting/billing-notes/x-BN",
        "/accounting/receipts/x-RE",
        "/accounting/credit-notes/x-CN",
        "/accounting/debit-notes/x-DN",
      ]);
    });

    it("an id with a character that needs escaping is escaped in the link", async () => {
      tables.accDocuments = [{ id: "a/b c", docType: "RE", docNo: "RE1", signerName: "ก", signatureUrl: `${SIG}x.png` }];
      expect((await listImageReferences())[0].href).toBe("/accounting/receipts/a%2Fb%20c");
    });

    it("skips a document with none (NULL or empty) and a picture that is not on Cloudinary", async () => {
      tables.accDocuments = [
        { id: "n1", docType: "INV", docNo: "INV1", signerName: "ก", signatureUrl: null },
        { id: "n2", docType: "INV", docNo: "INV2", signerName: "ก", signatureUrl: "" },
        { id: "n3", docType: "INV", docNo: "INV3", signerName: "ก", signatureUrl: "https://example.com/not-cloudinary.png" },
      ];
      expect(await listImageReferences()).toEqual([]);
    });

    it("a draft has no number and a name may be missing: the title keeps what there is, else the id", async () => {
      tables.accDocuments = [
        { id: "d1", docType: "INV", docNo: null, signerName: "คุณวิชัย", signatureUrl: `${SIG}a.png` },
        { id: "d2", docType: "INV", docNo: "INV2", signerName: null, signatureUrl: `${SIG}b.png` },
        { id: "d3", docType: "INV", docNo: null, signerName: "", signatureUrl: `${SIG}c.png` },
      ];
      expect((await listImageReferences()).map((r) => r.title)).toEqual(["ลายเซ็น คุณวิชัย", "ลายเซ็น INV2", "ลายเซ็น d3"]);
    });

    it("comes after the salespeople and before the quotations, and the same picture on a salesperson and a document is two places", async () => {
      tables.salespeople = [{ id: "s1", name: "คุณวิชัย", signatureUrl: `${SIG}wichai.png` }];
      tables.accDocuments = [{ id: "i1", docType: "INV", docNo: "INV1", signerName: "คุณวิชัย", signatureUrl: `${SIG}wichai.png` }];
      tables.quotations = [{ id: "q1", docNo: "QT1", data: { logo: `${CLD}logo.png` } }];
      expect((await listImageReferences()).map((r) => r.kind)).toEqual(["salesperson", "accountingDocument", "quotation"]);
    });

    it("is ONE read of the documents, only of those that have a picture, with what the title and link need", async () => {
      await listImageReferences();
      const asked = vi.mocked(query).mock.calls.map(([sql]) => String(sql).replace(/\s+/g, " ")).filter((sql) => /FROM acc_documents/.test(sql));
      expect(asked).toEqual([
        "SELECT id, docType, docNo, signerName, signatureUrl FROM acc_documents WHERE signatureUrl IS NOT NULL AND signatureUrl != ''",
      ]);
    });
  });

  // The quotation logo library (the owner, 2026-12-16): an uploaded logo is a place the site SHOWS a file (it prints
  // above our company's name on a quotation), so a missing one is found like a missing product picture — and fixed on
  // the logo settings page, where it is uploaded again.
  describe("the quotation logo library: every uploaded logo", () => {
    it("is its own kind, titled by the logo's name, opened on the logo settings page", async () => {
      tables.settings = [libraryRow([logoEntry("l1", "Acme"), logoEntry("l2", "Beta & Co")], "l2")];
      expect(await listImageReferences()).toEqual([
        { kind: "quotationLogo", sourceId: "l1", title: "โลโก้ Acme", where: "คลังโลโก้ใบเสนอราคา", href: "/settings/quotation-logo", hidden: false, url: `${LOGO_DIR}l1.png` },
        { kind: "quotationLogo", sourceId: "l2", title: "โลโก้ Beta & Co", where: "คลังโลโก้ใบเสนอราคา", href: "/settings/quotation-logo", hidden: false, url: `${LOGO_DIR}l2.png` },
      ]);
    });

    it("a logo with no name is titled by its id", async () => {
      tables.settings = [libraryRow([logoEntry("l9", "")])];
      expect((await listImageReferences())[0].title).toBe("โลโก้ l9");
    });

    it("asks for the one settings row, by its name", async () => {
      await listImageReferences();
      const asked = vi.mocked(query).mock.calls
        .filter(([sql]) => /FROM settings/.test(String(sql)))
        .map(([sql, params]) => [String(sql).replace(/\s+/g, " "), params]);
      expect(asked).toEqual([["SELECT value FROM settings WHERE name = ?", ["quotation_logos"]]]);
    });

    it("lists nothing for no row, an empty value (a row only just created) or an empty library", async () => {
      expect(await listImageReferences()).toEqual([]);
      tables.settings = [{ name: "quotation_logos", value: "" }];
      expect(await listImageReferences()).toEqual([]);
      tables.settings = [libraryRow([])];
      expect(await listImageReferences()).toEqual([]);
    });

    it("skips a value it cannot read, like every other source here (this scan deletes nothing)", async () => {
      tables.settings = [{ name: "quotation_logos", value: "{not json" }];
      expect(await listImageReferences()).toEqual([]);
    });

    it("skips an entry that is not one of our logo addresses", async () => {
      tables.settings = [
        libraryRow([
          { id: "bad1", url: "https://example.com/logo.png", name: "ที่อื่น", createdAt: "" },
          { id: "bad2", url: `${CLD}samples/mycom/signatures/s.png`, name: "ลายเซ็น", createdAt: "" },
          logoEntry("ok", "ใช้ได้"),
        ]),
      ];
      expect((await listImageReferences()).map((r) => r.sourceId)).toEqual(["ok"]);
    });

    it("does not list the built-in logo — it is a file of this site, not on Cloudinary", async () => {
      tables.settings = [libraryRow([{ id: "builtin", url: "/images/profinlab-logo-wordmark.png", name: "x", createdAt: "" }])];
      expect(await listImageReferences()).toEqual([]);
    });

    it("comes after the accounting documents and before the quotations", async () => {
      tables.salespeople = [{ id: "s1", name: "ก", signatureUrl: `${CLD}samples/mycom/signatures/a.png` }];
      tables.accDocuments = [{ id: "i1", docType: "INV", docNo: "INV1", signerName: "ก", signatureUrl: `${CLD}samples/mycom/signatures/b.png` }];
      tables.settings = [libraryRow([logoEntry("l1", "Acme")])];
      tables.quotations = [{ id: "q1", docNo: "QT1", data: { items: [{ imageUrl: `${CLD}q.jpg` }] } }];
      expect((await listImageReferences()).map((r) => r.kind)).toEqual(["salesperson", "accountingDocument", "quotationLogo", "quotation"]);
    });

    it("the same logo kept inside a saved quotation (its own logoUrl) is a place of the quotation, found by the deep walk", async () => {
      tables.settings = [libraryRow([logoEntry("l1", "Acme")])];
      tables.quotations = [{ id: "q1", docNo: "QT1", data: JSON.stringify({ customerCompany: "บริษัท ก", logoUrl: `${LOGO_DIR}l1.png` }) }];
      const refs = await listImageReferences();
      expect(refs.map((r) => [r.kind, r.url, r.where])).toEqual([
        ["quotationLogo", `${LOGO_DIR}l1.png`, "คลังโลโก้ใบเสนอราคา"],
        ["quotation", `${LOGO_DIR}l1.png`, "รูปในเอกสาร"],
      ]);
    });
  });

  it("a signature picture kept inside a saved quotation is a place of the quotation (the picture it was saved with)", async () => {
    tables.quotations = [
      {
        id: "q1",
        docNo: "QT2026-0001",
        data: JSON.stringify({
          customerCompany: "บริษัท ก",
          sellerSignatureUrl: `${CLD}samples/mycom/signatures/wichai.png`,
          approverSignatureUrl: `${CLD}samples/mycom/signatures/somsri.jpg`,
        }),
      },
    ];
    const refs = await listImageReferences();
    expect(refs.map((r) => [r.kind, r.url, r.where])).toEqual([
      ["quotation", `${CLD}samples/mycom/signatures/wichai.png`, "รูปในเอกสาร"],
      ["quotation", `${CLD}samples/mycom/signatures/somsri.jpg`, "รูปในเอกสาร"],
    ]);
  });

  it("reads quotations a page at a time, all the way through", async () => {
    tables.quotations = Array.from({ length: 250 }, (_, i) => ({
      id: `q${String(i).padStart(3, "0")}`,
      docNo: `QT-${i}`,
      data: { items: [{ imageUrl: `${CLD}q${i}.jpg` }] },
    }));
    const refs = await listImageReferences();
    expect(refs).toHaveLength(250);
    const quotationQueries = vi.mocked(query).mock.calls.filter(([sql]) => /FROM quotations/.test(String(sql)));
    expect(quotationQueries.map(([, params]) => params)).toEqual([
      ["", 100],
      ["q099", 100],
      ["q199", 100],
    ]);
  });

  it("a document with no title or customer is named by its id", async () => {
    tables.quotations = [{ id: "q9", docNo: null, data: { items: [{ imageUrl: `${CLD}x.jpg` }] } }];
    expect((await listImageReferences())[0].title).toBe("q9");
  });

  // A saved purchase order keeps its own copy of the approver's signature picture in its `data` (`approverSignatureUrl`)
  // and prints it on every reprint — so a missing file is found like a missing quotation picture, on the PO's own page.
  describe("purchase orders: the pictures a saved PO prints", () => {
    const SIG = `${CLD}samples/mycom/signatures/`;

    it("is its own kind, titled by the number and the supplier, opened on the PO's page", async () => {
      tables.purchaseOrders = [
        { id: "po1", docNo: "PO2026-0001", data: JSON.stringify({ supplierCompany: "บริษัท ซัพพลาย จำกัด", approverSignatureUrl: `${SIG}wichai.png` }) },
      ];
      expect(await listImageReferences()).toEqual([
        { kind: "purchaseOrder", sourceId: "po1", title: "PO2026-0001 · บริษัท ซัพพลาย จำกัด", href: "/purchase-order?id=po1", hidden: false, url: `${SIG}wichai.png`, where: "รูปในเอกสาร" },
      ]);
    });

    it("a picture on a line item says which one, like the quotation's", async () => {
      tables.purchaseOrders = [{ id: "po1", docNo: "PO1", data: { supplierCompany: "ก", items: [{ name: "x" }, { name: "y", imageUrl: `${CLD}item2.jpg` }] } }];
      expect((await listImageReferences()).map((r) => [r.url, r.where])).toEqual([[`${CLD}item2.jpg`, "รายการที่ 2"]]);
    });

    it("the title keeps what there is — the number, the supplier — else the id; names go through displayText", async () => {
      const data = (supplierCompany: unknown) => ({ supplierCompany, approverSignatureUrl: `${SIG}a.png` });
      tables.purchaseOrders = [
        { id: "po-a", docNo: "PO2026-0002", data: data("") },
        { id: "po-b", docNo: null, data: data("บริษัท ข & ค") },
        { id: "po-c", docNo: "", data: data(undefined) },
        { id: "po-d", docNo: "<p>PO-4</p>", data: data("<p>บริษัท ง</p>") },
        { id: "po-e", docNo: "PO-5", data: data(7) },
      ];
      expect((await listImageReferences()).map((r) => r.title)).toEqual([
        "PO2026-0002",
        "บริษัท ข & ค",
        "po-c",
        "PO-4 · บริษัท ง",
        "PO-5",
      ]);
    });

    it("an id with a character that needs escaping is escaped in the link", async () => {
      tables.purchaseOrders = [{ id: "a/b c", docNo: "PO1", data: { approverSignatureUrl: `${SIG}x.png` } }];
      expect((await listImageReferences())[0].href).toBe("/purchase-order?id=a%2Fb%20c");
    });

    it("lists a cancelled and a replaced PO too — they can still be opened and printed — and asks nothing about status", async () => {
      tables.purchaseOrders = [
        { id: "po1", docNo: "PO1", cancelledAt: "2026-12-01T00:00:00.000Z", supersededById: "po3", data: { approverSignatureUrl: `${SIG}old.png` } },
        { id: "po3", docNo: "PO3", cancelledAt: null, supersededById: null, data: { approverSignatureUrl: `${SIG}new.png` } },
      ];
      expect((await listImageReferences()).map((r) => r.sourceId)).toEqual(["po1", "po3"]);
      const asked = vi.mocked(query).mock.calls.map(([sql]) => String(sql).replace(/\s+/g, " ")).filter((sql) => /FROM purchase_orders/.test(sql));
      expect(asked).toEqual(["SELECT id, docNo, data FROM purchase_orders WHERE id > ? ORDER BY id LIMIT ?"]);
    });

    it("skips a PO with no picture of ours, one whose data it cannot read (this scan deletes nothing) and an empty one", async () => {
      tables.purchaseOrders = [
        { id: "n1", docNo: "PO1", data: { approverSignatureUrl: "https://example.com/not-cloudinary.png" } },
        { id: "n2", docNo: "PO2", data: "{not json" },
        { id: "n3", docNo: "PO3", data: null },
        { id: "n4", docNo: "PO4", data: { supplierCompany: "ก" } },
      ];
      expect(await listImageReferences()).toEqual([]);
    });

    it("comes after the quotations", async () => {
      tables.quotations = [{ id: "q1", docNo: "QT1", data: { logo: `${CLD}logo.png` } }];
      tables.purchaseOrders = [{ id: "po1", docNo: "PO1", data: { approverSignatureUrl: `${SIG}a.png` } }];
      expect((await listImageReferences()).map((r) => r.kind)).toEqual(["quotation", "purchaseOrder"]);
    });

    it("reads purchase orders a page at a time, all the way through", async () => {
      tables.purchaseOrders = Array.from({ length: 250 }, (_, i) => ({
        id: `po${String(i).padStart(3, "0")}`,
        docNo: `PO-${i}`,
        data: { approverSignatureUrl: `${SIG}po${i}.png` },
      }));
      expect(await listImageReferences()).toHaveLength(250);
      const queries = vi.mocked(query).mock.calls.filter(([sql]) => /FROM purchase_orders/.test(String(sql)));
      expect(queries.map(([, params]) => params)).toEqual([
        ["", 100],
        ["po099", 100],
        ["po199", 100],
      ]);
    });
  });
});

describe("the scan covers what deletion protects", () => {
  it("every file getAllUsedImageUrls protects is in the scan — except a quote's uploadedImages the quote no longer prints", async () => {
    tables.contents = [{ id: "c", title: "C", blocks: [{ type: "image", imageUrl: `${CLD}c.jpg` }, { type: "gallery", imageUrls: [`${CLD}g.jpg`] }] }];
    tables.products = [{ id: "p", image: `${CLD}p.jpg`, title_th: "P", title_en: "", isPublished: 1 }];
    tables.documents = [{ id: "d", title: "D", coverUrl: `${CLD}d.jpg`, pdfUrl: `${CLD}d.pdf`, isPublished: 1 }];
    tables.salespeople = [{ id: "s", name: "S", signatureUrl: `${CLD}samples/mycom/signatures/s.png` }];
    // A picture only an accounting document keeps (its person has since replaced theirs) is protected — and scanned.
    tables.accDocuments = [{ id: "a", docType: "INV", docNo: "INV1", signerName: "S", signatureUrl: `${CLD}samples/mycom/signatures/s-old.png` }];
    // Every logo in the quotation logo library is protected — and scanned (it prints on the quotations).
    tables.settings = [libraryRow([logoEntry("l1", "Acme"), logoEntry("l2", "Beta")], "l1")];
    // A picture only a saved purchase order keeps (its approver has since replaced theirs) is protected — and scanned.
    tables.purchaseOrders = [
      { id: "po", docNo: "PO1", data: { supplierCompany: "S", approverSignatureUrl: `${CLD}samples/mycom/signatures/s-po-old.png` } },
    ];
    tables.quotations = [
      {
        id: "q",
        docNo: "Q",
        uploadedImages: JSON.stringify([`${CLD}q-upload.jpg`, `${CLD}q-dropped.jpg`]),
        data: JSON.stringify({ items: [{ imageUrl: `${CLD}q-upload.jpg` }, { imageUrl: `${CLD}p.jpg` }] }),
      },
    ];

    const protectedUrls = await getAllUsedImageUrls();
    const scanned = new Set((await listImageReferences()).map((r) => r.url));
    const notScanned = [...protectedUrls].filter((u) => !scanned.has(u));
    expect(protectedUrls.has(`${CLD}samples/mycom/signatures/s-old.png`)).toBe(true); // a document's own copy is protected…
    expect(protectedUrls.has(`${CLD}samples/mycom/signatures/s-po-old.png`)).toBe(true); // …so is a purchase order's own copy…
    expect(scanned.has(`${CLD}samples/mycom/signatures/s-po-old.png`)).toBe(true);
    expect(protectedUrls.has(`${CLD}samples/mycom/signatures/s.png`)).toBe(true); // the signature is protected…
    expect(protectedUrls.has(`${LOGO_DIR}l1.png`)).toBe(true); // a library logo is protected…
    expect(protectedUrls.has(`${LOGO_DIR}l2.png`)).toBe(true);
    expect(scanned.has(`${LOGO_DIR}l1.png`) && scanned.has(`${LOGO_DIR}l2.png`)).toBe(true); // …and scanned
    expect(notScanned).toEqual([`${CLD}q-dropped.jpg`]); // …and, now that a quotation prints it, scanned
  });
});
