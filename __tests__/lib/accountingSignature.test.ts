// @vitest-environment node
//
// Our side's signature picture + date on every accounting paper (schema v68, the owner, 2026-12-16).
// On the document's own page someone picks, from the SALESPEOPLE, whose signature picture prints over OUR sign line
// (the picture only — never a name) and, optionally, a date beside it. Saved with the document, changeable any time
// (also after it is issued), a document starts with neither.
//   • rowToDoc / getAccDocument carry the four columns (null on an older row);
//   • setDocumentSignature — the whole wanted state in, one UPDATE and one history line out, nothing when unchanged;
//   • no document made from another ever copies them.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const conn = { query: vi.fn() };
vi.mock("@/app/lib/db", () => ({
  query: vi.fn(),
  withTransaction: vi.fn(async (fn: (c: typeof conn) => Promise<unknown>) => fn(conn)),
}));
import { query } from "@/app/lib/db";
vi.mock("@/app/lib/salesDashboardStore", () => ({ prepareSaleWithLineItems: vi.fn(), insertPreparedSaleTx: vi.fn() }));
vi.mock("@/app/lib/accounting/settings", () => ({ getVatRate: vi.fn(async () => 7), getSellerProfile: vi.fn() }));
vi.mock("@/app/lib/accounting/audit", () => ({ writeAudit: vi.fn(async () => {}) }));
import { writeAudit } from "@/app/lib/accounting/audit";
import { columnsOf, createInvoiceDraft, getAccDocument, setDocumentSignature } from "@/app/lib/accounting/documents";
import type { InvoiceInput } from "@/app/lib/accounting/invoiceRules";

const actor = { userId: "admin-001", username: "admin" };
const CLOUD = "demo";
const PIC = `https://res.cloudinary.com/${CLOUD}/image/upload/v1/samples/mycom/signatures/sig-somchai.png`;
const PIC_NEW = `https://res.cloudinary.com/${CLOUD}/image/upload/v2/samples/mycom/signatures/sig-somchai-2.png`;
const PIC_OTHER = `https://res.cloudinary.com/${CLOUD}/image/upload/v1/samples/mycom/signatures/sig-somsri.png`;

const LOCKED = {
  id: "d3",
  docType: "INV",
  status: "issued",
  source: "internal",
  docNo: "INV2026110033",
  signerId: null as string | null,
  signerName: null as string | null,
  signatureUrl: null as string | null,
  signDate: null as string | null,
};
const SOMCHAI = { id: "sp1", name: "สมชาย ใจดี", signatureUrl: PIC as string | null };

type Handler = [RegExp, (params: unknown[]) => unknown];
const router = (handlers: Handler[]) => async (sql: string, params: unknown[] = []) => {
  for (const [pattern, answer] of handlers) if (pattern.test(sql)) return [answer(params), []];
  return [[], []];
};
/** The connection answers the locked document and (when asked for) the salesperson; everything else is empty. */
const locked = (doc: Partial<typeof LOCKED> = {}, person: Record<string, unknown> | null = SOMCHAI) =>
  conn.query.mockImplementation(
    router([
      [/FROM acc_documents WHERE id = \? .*FOR UPDATE/, () => [{ ...LOCKED, ...doc }]],
      [/FROM salespeople WHERE id = \?/, (p) => (person && p[0] === person.id ? [person] : [])],
    ])
  );
const updates = () => conn.query.mock.calls.filter(([sql]) => String(sql).startsWith("UPDATE"));
const SIGNED = { signerId: "sp1", signerName: "สมชาย ใจดี", signatureUrl: PIC };

const savedCloud = process.env.CLOUDINARY_CLOUD_NAME;
beforeEach(() => {
  vi.clearAllMocks();
  conn.query.mockReset();
  process.env.CLOUDINARY_CLOUD_NAME = CLOUD;
  // The document read back after the change.
  vi.mocked(query).mockImplementation(
    router([
      [/FROM acc_documents WHERE id = \?/, () => [{ ...LOCKED, ...SIGNED, signDate: "2026-12-16" }]],
      [/FROM acc_document_lines/, () => []],
    ]) as never
  );
});
afterEach(() => {
  if (savedCloud === undefined) delete process.env.CLOUDINARY_CLOUD_NAME;
  else process.env.CLOUDINARY_CLOUD_NAME = savedCloud;
});

describe("the four columns are read back (rowToDoc — through getAccDocument)", () => {
  const read = async (over: Record<string, unknown>) => {
    vi.mocked(query).mockImplementation(
      router([
        [/FROM acc_documents WHERE id = \?/, () => [{ ...over }]],
        [/FROM acc_document_lines/, () => []],
      ]) as never
    );
    return (await getAccDocument("d3"))!;
  };

  it("a document with a signature and a date brings all four as stored", async () => {
    const doc = await read({ id: "d3", docType: "INV", ...SIGNED, signDate: "2026-12-16" });
    expect(doc).toMatchObject({ signerId: "sp1", signerName: "สมชาย ใจดี", signatureUrl: PIC, signDate: "2026-12-16" });
  });

  it("a document with none brings null for each — NULL, an empty text, and a row from before the columns existed", async () => {
    for (const row of [
      { id: "d3", signerId: null, signerName: null, signatureUrl: null, signDate: null },
      { id: "d3", signerId: "", signerName: "", signatureUrl: "", signDate: "" },
      { id: "d3" },
    ]) {
      const doc = await read(row);
      expect([doc.signerId, doc.signerName, doc.signatureUrl, doc.signDate], JSON.stringify(row)).toEqual([null, null, null, null]);
    }
  });

  it("a date alone is kept: the date does not need a signature", async () => {
    const doc = await read({ id: "d3", signerId: null, signerName: null, signatureUrl: null, signDate: "2026-12-16" });
    expect([doc.signerId, doc.signatureUrl, doc.signDate]).toEqual([null, null, "2026-12-16"]);
  });
});

describe("setDocumentSignature — picking", () => {
  it("picks a salesperson who has a picture: one UPDATE of the four columns, one history line naming them", async () => {
    locked();
    const doc = await setDocumentSignature("d3", { signerId: "sp1", signDate: null }, actor);
    expect(updates()).toHaveLength(1);
    // Not the document's content: its updatedAt (what a draft's save checks) is left alone, like วันวางบิล.
    expect(updates()[0][0]).toBe("UPDATE acc_documents SET signerId = ?, signerName = ?, signatureUrl = ?, signDate = ? WHERE id = ?");
    expect(updates()[0][1]).toEqual(["sp1", "สมชาย ใจดี", PIC, null, "d3"]);
    expect(String(updates()[0][0])).not.toContain("updatedAt");
    expect(writeAudit).toHaveBeenCalledTimes(1);
    expect(writeAudit).toHaveBeenCalledWith(
      conn,
      expect.objectContaining({ ...actor, action: "doc.update", documentId: "d3", docNo: "INV2026110033", detail: "ลายเซ็น — → สมชาย ใจดี" })
    );
    // The document as it stands now, read back.
    expect(doc.id).toBe("d3");
    expect(doc).toMatchObject({ signerId: "sp1", signatureUrl: PIC });
  });

  it("locks the document first, to change it", async () => {
    locked();
    await setDocumentSignature("d3", { signerId: "sp1", signDate: null }, actor);
    expect(String(conn.query.mock.calls[0][0])).toMatch(
      /^SELECT id, docType, status, source, docNo, signerId, signerName, signatureUrl, signDate FROM acc_documents WHERE id = \? LIMIT 1 FOR UPDATE$/
    );
    expect(conn.query.mock.calls[0][1]).toEqual(["d3"]);
  });

  it("keeps the name as it was WHEN PICKED, trimmed", async () => {
    locked({}, { ...SOMCHAI, name: "  สมชาย ใจดี  " });
    await setDocumentSignature("d3", { signerId: "sp1", signDate: null }, actor);
    expect(updates()[0][1]).toEqual(["sp1", "สมชาย ใจดี", PIC, null, "d3"]);
  });

  it("a date with a person, both at once — the history joins what changed with ' · '", async () => {
    locked();
    await setDocumentSignature("d3", { signerId: "sp1", signDate: "2026-12-16" }, actor);
    expect(updates()[0][1]).toEqual(["sp1", "สมชาย ใจดี", PIC, "2026-12-16", "d3"]);
    expect(writeAudit).toHaveBeenCalledWith(conn, expect.objectContaining({ detail: "ลายเซ็น — → สมชาย ใจดี · วันที่ข้างลายเซ็น — → 16 ธ.ค. 2026" }));
  });

  it("a date only: no person, the signature columns stay NULL", async () => {
    locked();
    await setDocumentSignature("d3", { signerId: null, signDate: "2026-12-16" }, actor);
    expect(updates()).toHaveLength(1);
    expect(updates()[0][1]).toEqual([null, null, null, "2026-12-16", "d3"]);
    expect(writeAudit).toHaveBeenCalledWith(conn, expect.objectContaining({ detail: "วันที่ข้างลายเซ็น — → 16 ธ.ค. 2026" }));
  });

  it("moves the date to any day — before the document's own date or years away is fine", async () => {
    locked({ ...SIGNED, signDate: "2026-12-16" });
    await setDocumentSignature("d3", { signerId: "sp1", signDate: "2020-01-02" }, actor);
    expect(updates()[0][1]).toEqual(["sp1", "สมชาย ใจดี", PIC, "2020-01-02", "d3"]);
    expect(writeAudit).toHaveBeenLastCalledWith(conn, expect.objectContaining({ detail: "วันที่ข้างลายเซ็น 16 ธ.ค. 2026 → 2 ม.ค. 2020" }));
  });

  it("clears the date and keeps the person: only the date is in the history", async () => {
    locked({ ...SIGNED, signDate: "2026-12-16" });
    await setDocumentSignature("d3", { signerId: "sp1", signDate: null }, actor);
    expect(updates()[0][1]).toEqual(["sp1", "สมชาย ใจดี", PIC, null, "d3"]);
    expect(writeAudit).toHaveBeenLastCalledWith(conn, expect.objectContaining({ detail: "วันที่ข้างลายเซ็น 16 ธ.ค. 2026 → —" }));
  });

  it("another person replaces the first: from whom to whom", async () => {
    locked(SIGNED, { id: "sp2", name: "สมศรี รักงาน", signatureUrl: PIC_OTHER });
    await setDocumentSignature("d3", { signerId: "sp2", signDate: null }, actor);
    expect(updates()[0][1]).toEqual(["sp2", "สมศรี รักงาน", PIC_OTHER, null, "d3"]);
    expect(writeAudit).toHaveBeenLastCalledWith(conn, expect.objectContaining({ detail: "ลายเซ็น สมชาย ใจดี → สมศรี รักงาน" }));
  });

  it("is allowed on every paper that has a sign line — INV, BN, RE, CN, DN — and on a draft", async () => {
    for (const docType of ["INV", "BN", "RE", "CN", "DN"]) {
      conn.query.mockReset();
      locked({ docType });
      await setDocumentSignature("d3", { signerId: "sp1", signDate: null }, actor);
      expect(updates(), docType).toHaveLength(1);
    }
    conn.query.mockReset();
    locked({ status: "draft", docNo: null as unknown as string });
    await setDocumentSignature("d3", { signerId: "sp1", signDate: null }, actor);
    expect(updates()).toHaveLength(1);
  });
});

describe("setDocumentSignature — taking it off", () => {
  it("null clears all three signature columns, the history says who was taken off", async () => {
    locked(SIGNED);
    await setDocumentSignature("d3", { signerId: null, signDate: null }, actor);
    expect(updates()).toHaveLength(1);
    expect(updates()[0][1]).toEqual([null, null, null, null, "d3"]);
    expect(writeAudit).toHaveBeenLastCalledWith(conn, expect.objectContaining({ detail: "ลายเซ็น สมชาย ใจดี → —" }));
  });

  it("taking off both at once names both", async () => {
    locked({ ...SIGNED, signDate: "2026-12-16" });
    await setDocumentSignature("d3", { signerId: null, signDate: null }, actor);
    expect(writeAudit).toHaveBeenLastCalledWith(
      conn,
      expect.objectContaining({ detail: "ลายเซ็น สมชาย ใจดี → — · วันที่ข้างลายเซ็น 16 ธ.ค. 2026 → —" })
    );
  });

  it("taking off needs no salesperson read — it works even when the person has been deleted since", async () => {
    locked(SIGNED, null);
    await setDocumentSignature("d3", { signerId: null, signDate: null }, actor);
    expect(updates()).toHaveLength(1);
    expect(conn.query.mock.calls.some(([sql]) => String(sql).includes("FROM salespeople"))).toBe(false);
  });
});

describe("setDocumentSignature — nothing changes, nothing is written", () => {
  it("the same person, picture and date again: no UPDATE, no history line", async () => {
    locked({ ...SIGNED, signDate: "2026-12-16" });
    const doc = await setDocumentSignature("d3", { signerId: "sp1", signDate: "2026-12-16" }, actor);
    expect(updates()).toHaveLength(0);
    expect(writeAudit).not.toHaveBeenCalled();
    expect(doc.id).toBe("d3");
  });

  it("none and none: no UPDATE, no history line", async () => {
    locked();
    await setDocumentSignature("d3", { signerId: null, signDate: null }, actor);
    expect(updates()).toHaveLength(0);
    expect(writeAudit).not.toHaveBeenCalled();
  });

  it("the same person whose picture has CHANGED since is a change: the new picture is taken, the history says so", async () => {
    locked(SIGNED, { ...SOMCHAI, signatureUrl: PIC_NEW });
    await setDocumentSignature("d3", { signerId: "sp1", signDate: null }, actor);
    expect(updates()).toHaveLength(1);
    expect(updates()[0][1]).toEqual(["sp1", "สมชาย ใจดี", PIC_NEW, null, "d3"]);
    expect(writeAudit).toHaveBeenLastCalledWith(conn, expect.objectContaining({ detail: "ลายเซ็น สมชาย ใจดี (รูปใหม่)" }));
  });

  it("the same person who has been renamed since is a change too: the new name is kept", async () => {
    locked(SIGNED, { ...SOMCHAI, name: "สมชาย ใจงาม" });
    await setDocumentSignature("d3", { signerId: "sp1", signDate: null }, actor);
    expect(updates()[0][1]).toEqual(["sp1", "สมชาย ใจงาม", PIC, null, "d3"]);
    expect(writeAudit).toHaveBeenLastCalledWith(conn, expect.objectContaining({ detail: "ลายเซ็น สมชาย ใจดี → สมชาย ใจงาม" }));
  });

  it("a new picture AND a new date: both are in the one history line", async () => {
    locked(SIGNED, { ...SOMCHAI, signatureUrl: PIC_NEW });
    await setDocumentSignature("d3", { signerId: "sp1", signDate: "2026-12-16" }, actor);
    expect(updates()).toHaveLength(1);
    expect(writeAudit).toHaveBeenLastCalledWith(
      conn,
      expect.objectContaining({ detail: "ลายเซ็น สมชาย ใจดี (รูปใหม่) · วันที่ข้างลายเซ็น — → 16 ธ.ค. 2026" })
    );
  });
});

// The page sends the WHOLE wanted state, so changing only the day re-sends the signer already on the document. When that
// person has since been deleted or lost their picture, the document still holds the copy it took — it must not make the
// day impossible to change.
describe("setDocumentSignature — the document's own signer who can no longer be picked", () => {
  it("a deleted salesperson: the day can still be changed; the copy the document holds is kept as it is", async () => {
    locked({ ...SIGNED, signDate: "2026-12-16" }, null);
    await setDocumentSignature("d3", { signerId: "sp1", signDate: "2026-12-17" }, actor);
    expect(updates()).toHaveLength(1);
    expect(updates()[0][1]).toEqual(["sp1", "สมชาย ใจดี", PIC, "2026-12-17", "d3"]);
    expect(writeAudit).toHaveBeenLastCalledWith(conn, expect.objectContaining({ detail: "วันที่ข้างลายเซ็น 16 ธ.ค. 2026 → 17 ธ.ค. 2026" }));
  });

  it("a salesperson who has lost their picture (or has one that is not ours): the same", async () => {
    for (const signatureUrl of [null, "", "https://example.com/sig.png"]) {
      conn.query.mockReset();
      vi.mocked(writeAudit).mockClear();
      locked({ ...SIGNED, signDate: "2026-12-16" }, { ...SOMCHAI, signatureUrl });
      await setDocumentSignature("d3", { signerId: "sp1", signDate: null }, actor);
      expect(updates(), String(signatureUrl)).toHaveLength(1);
      expect(updates()[0][1]).toEqual(["sp1", "สมชาย ใจดี", PIC, null, "d3"]);
      expect(writeAudit).toHaveBeenLastCalledWith(conn, expect.objectContaining({ detail: "วันที่ข้างลายเซ็น 16 ธ.ค. 2026 → —" }));
    }
  });

  it("and with nothing else changed nothing is written", async () => {
    locked({ ...SIGNED, signDate: "2026-12-16" }, null);
    await setDocumentSignature("d3", { signerId: "sp1", signDate: "2026-12-16" }, actor);
    expect(updates()).toHaveLength(0);
    expect(writeAudit).not.toHaveBeenCalled();
  });

  it("it is only the document's OWN signer: any other person who cannot be picked is still refused", async () => {
    locked(SIGNED, null);
    await expect(setDocumentSignature("d3", { signerId: "sp9", signDate: null }, actor)).rejects.toMatchObject({ status: 400, message: "ไม่พบพนักงานขายคนนี้" });
    locked(SIGNED, { id: "sp9", name: "คนอื่น", signatureUrl: null });
    await expect(setDocumentSignature("d3", { signerId: "sp9", signDate: null }, actor)).rejects.toMatchObject({
      status: 400,
      message: "พนักงานขายคนนี้ยังไม่มีรูปลายเซ็น",
    });
    expect(updates()).toHaveLength(0);
  });

  it("a signer id with no picture copy on the document has nothing to keep: refused like any other", async () => {
    locked({ signerId: "sp1", signerName: "สมชาย ใจดี", signatureUrl: null }, null);
    await expect(setDocumentSignature("d3", { signerId: "sp1", signDate: null }, actor)).rejects.toMatchObject({ status: 400 });
    expect(updates()).toHaveLength(0);
  });

  it("taking the signature off still works for such a document", async () => {
    locked(SIGNED, null);
    await setDocumentSignature("d3", { signerId: null, signDate: null }, actor);
    expect(updates()[0][1]).toEqual([null, null, null, null, "d3"]);
  });
});

describe("setDocumentSignature — what is refused", () => {
  it("a date that is not a date is a 400 — before anything is read", async () => {
    for (const signDate of ["2026-13-01", "2026-02-30", "16/12/2026", "2026-1-5", "tomorrow"]) {
      await expect(setDocumentSignature("d3", { signerId: null, signDate }, actor), signDate).rejects.toMatchObject({
        status: 400,
        message: "วันที่ข้างลายเซ็นไม่ถูกต้อง",
      });
    }
    expect(conn.query).not.toHaveBeenCalled();
  });

  it("a person with no picture can not be picked", async () => {
    for (const signatureUrl of [null, ""]) {
      locked({}, { ...SOMCHAI, signatureUrl });
      await expect(setDocumentSignature("d3", { signerId: "sp1", signDate: null }, actor)).rejects.toMatchObject({
        status: 400,
        message: "พนักงานขายคนนี้ยังไม่มีรูปลายเซ็น",
      });
    }
    expect(updates()).toHaveLength(0);
  });

  it("a picture that is not one of OUR signature pictures can not be picked — another cloud, another folder, another host", async () => {
    for (const signatureUrl of [
      PIC.replace(`/${CLOUD}/`, "/someone-else/"),
      `https://res.cloudinary.com/${CLOUD}/image/upload/v1/samples/mycom/logo.png`,
      "https://example.com/signatures/sig.png",
    ]) {
      locked({}, { ...SOMCHAI, signatureUrl });
      await expect(setDocumentSignature("d3", { signerId: "sp1", signDate: null }, actor), signatureUrl).rejects.toMatchObject({
        status: 400,
        message: "พนักงานขายคนนี้ยังไม่มีรูปลายเซ็น",
      });
    }
    expect(updates()).toHaveLength(0);
  });

  it("nothing is accepted when our cloud name is not set — like the quotation save", async () => {
    delete process.env.CLOUDINARY_CLOUD_NAME;
    locked();
    await expect(setDocumentSignature("d3", { signerId: "sp1", signDate: null }, actor)).rejects.toMatchObject({ status: 400 });
    expect(updates()).toHaveLength(0);
  });

  it("a person who is not there (deleted, or never was) is a 400", async () => {
    locked({}, null);
    await expect(setDocumentSignature("d3", { signerId: "ghost", signDate: null }, actor)).rejects.toMatchObject({
      status: 400,
      message: "ไม่พบพนักงานขายคนนี้",
    });
    expect(updates()).toHaveLength(0);
  });

  it("a cancelled document is a 409 — and the document is judged before the person", async () => {
    locked({ status: "void" }, null);
    await expect(setDocumentSignature("d3", { signerId: "ghost", signDate: null }, actor)).rejects.toMatchObject({
      status: 409,
      message: "เอกสารนี้ยกเลิกแล้ว",
    });
    expect(updates()).toHaveLength(0);
    expect(conn.query.mock.calls.some(([sql]) => String(sql).includes("FROM salespeople"))).toBe(false);
  });

  it("an invoice recorded from elsewhere has no paper here: a 409", async () => {
    locked({ source: "external" });
    await expect(setDocumentSignature("d3", { signerId: "sp1", signDate: null }, actor)).rejects.toMatchObject({
      status: 409,
      message: "เอกสารที่ออกจากที่อื่นไม่มีใบให้พิมพ์ในระบบ",
    });
    expect(updates()).toHaveLength(0);
  });

  it("a customer PO (SO), any other type, or nothing at all is not found", async () => {
    for (const docType of ["SO", "PO", "XX", ""]) {
      locked({ docType });
      await expect(setDocumentSignature("d3", { signerId: "sp1", signDate: null }, actor), docType).rejects.toMatchObject({
        status: 404,
        message: "ไม่พบเอกสาร",
      });
    }
    conn.query.mockImplementation(router([]));
    await expect(setDocumentSignature("nope", { signerId: "sp1", signDate: null }, actor)).rejects.toMatchObject({ status: 404, message: "ไม่พบเอกสาร" });
    expect(updates()).toHaveLength(0);
    expect(writeAudit).not.toHaveBeenCalled();
  });
});

// ── a document made FROM another never takes its signature or date ──────────────
describe("the signature is never copied to another document", () => {
  const SIGNATURE_WORDS = /\b(signerId|signerName|signatureUrl|signDate)\b/;
  const dir = path.join(__dirname, "..", "..", "app", "lib", "accounting");

  it("no accounting library but documents.ts so much as names the four columns — so no INSERT of a receipt, billing note, credit note, debit note, PO, deposit or invoice can carry them", () => {
    const files = readdirSync(dir).filter((f) => /\.tsx?$/.test(f));
    expect(files.length).toBeGreaterThan(10);
    const mentioning = files.filter((f) => SIGNATURE_WORDS.test(readFileSync(path.join(dir, f), "utf8")));
    expect(mentioning).toEqual(["documents.ts"]);
  });

  it("in documents.ts they are only in the AccDocument type, in rowToDoc and in setDocumentSignature — never in a header column set a new document is written from", () => {
    const source = readFileSync(path.join(dir, "documents.ts"), "utf8").replace(/\r\n/g, "\n");
    // Cut those three blocks out (each ends at the first closing brace in column 0): what is left may mention the four
    // columns in comments only.
    let rest = source;
    for (const start of ["export interface AccDocument {", "function rowToDoc(", "export async function setDocumentSignature("]) {
      const at = rest.indexOf(start);
      expect(at, start).toBeGreaterThan(0);
      const end = rest.indexOf("\n}\n", at);
      expect(end, start).toBeGreaterThan(at);
      rest = rest.slice(0, at) + rest.slice(end + 3);
    }
    const code = rest.split("\n").filter((l) => SIGNATURE_WORDS.test(l) && !/^\s*(\/\*\*|\*|\/\/)/.test(l));
    expect(code).toEqual([]);
    // …and the three blocks do name them.
    expect(source.split("\n").filter((l) => SIGNATURE_WORDS.test(l)).length).toBeGreaterThanOrEqual(10);
  });

  const INPUT: InvoiceInput = {
    issueDate: "2026-12-16", creditDays: 30, companyId: "co1", customerId: "c1", salespersonId: "sp1",
    buyerName: "บริษัท เอ จำกัด", buyerAddress: "1 ถนนงามวงศ์วาน", buyerTaxId: "0107537000114", buyerNoTaxId: false, buyerBranch: "00000",
    priceMode: "exclusive", discountSatang: 0, isTaxInvoice: true, customerPoNo: "PO-1", projectName: "", note: "",
    lines: [{ lineType: "goods", productId: "p1", name: "เครื่องชั่ง", qty: 1, unit: "เครื่อง", unitPriceSatang: 5800000, discountSatang: 0, isMachine: false, serials: "", warrantyMonths: null }],
  };

  it("the header columns a document is written from (columnsOf — an invoice, a billing note, a PO) have none of them", () => {
    const totals = { subtotalSatang: 0, discountSatang: 0, depositSatang: 0, vatBaseSatang: 0, vatSatang: 0, totalSatang: 0 };
    const keys = Object.keys(columnsOf(INPUT, totals, 7));
    for (const key of ["signerId", "signerName", "signatureUrl", "signDate"]) expect(keys).not.toContain(key);
  });

  it("a new invoice draft's INSERT has none of the four — it starts with neither", async () => {
    vi.mocked(query).mockImplementation(
      router([
        [/FROM acc_documents WHERE id = \?/, () => [{ id: "new1", docType: "INV", status: "draft" }]],
        [/FROM acc_document_lines/, () => []],
      ]) as never
    );
    conn.query.mockResolvedValue([{}, []]);
    await createInvoiceDraft(INPUT, actor);
    const insert = conn.query.mock.calls.find(([sql]) => String(sql).startsWith("INSERT INTO acc_documents"))!;
    const cols = String(insert[0]).match(/\(([^)]+)\) VALUES/)![1].split(", ");
    for (const key of ["signerId", "signerName", "signatureUrl", "signDate"]) expect(cols).not.toContain(key);
  });
});
