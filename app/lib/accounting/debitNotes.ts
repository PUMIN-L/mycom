import "server-only";
import type { RowDataPacket } from "mysql2";
import type { PoolConnection } from "mysql2/promise";
import { query, withTransaction } from "../db";
import { ApiError } from "../apiHelpers";
import { insertDebitSaleTx } from "../salesDashboardStore";
import { allocateDocNo } from "./numbering";
import { writeAudit } from "./audit";
import { getSellerProfile } from "./settings";
import { allocateProportionally, formatSatang, satangToBaht } from "./money";
import { getAccDocument, likeEscape, replaceLines, type AccDocument } from "./documents";
import { creditedOf, debitedOf, recomputeDebitedTx } from "./creditLedger";
import { DEBIT_LIMITS, debitAddsGoods, debitNoteProblems, debitTotals, debitWithdrawProblem, type DebitInvoice, type DebitNoteInput } from "./debitRules";

// Debit notes (ใบเพิ่มหนี้, docType DN) — step 3.2a, ARCHITECTURE.md §8g, the mirror of creditNotes.ts.
//
// A debit note is issued at once (DN + month + running number), against an issued invoice (`relatedDocId`), a tax
// document when the invoice was the tax invoice (§86/9). It ADDS value to THAT invoice and the extra is collected on it
// — its รับชำระ, its receipt, its billing note — so the invoice keeps what its issued debit notes added
// (`debitedSatang` / `debitedVatSatang`), a cache with one writer (`recomputeDebitedTx`) like `creditedSatang`.
// What the invoice owes is total − credited + debited − paid.
//
// The dashboard's sales go UP in the debit note's own month — a sale of positive amounts in the SAME deal as the
// invoice's sale (`insertDebitSaleTx`), not a new deal — and the commission counts it in the PO's profit at once, its
// cost starting at 0 and typed later (commissionData.ts).
//
// A debit note the customer has already paid into cannot be taken away (`debitWithdrawProblem`): its receipts declared
// its VAT. Checked under the locks, for a void here and for a delete in documents.ts.
//
// Locks: the invoice first, then its debit notes / payments — the order every payment change takes.

interface Actor {
  userId: string;
  username: string;
}

const str = (v: unknown) => (v === null || v === undefined ? "" : String(v));
const strOrNull = (v: unknown) => (v === null || v === undefined || v === "" ? null : String(v));
const num = (v: unknown) => Number(v) || 0;

type Exec = Pick<PoolConnection, "query"> | null;
async function run(conn: Exec, sql: string, params: unknown[]): Promise<RowDataPacket[]> {
  const [rows] = conn ? await conn.query<RowDataPacket[]>(sql, params) : await query<RowDataPacket[]>(sql, params);
  return rows;
}

/** The invoice a debit note is set against, as the rules want it — with what its credit notes took off and its debit notes added. */
function debitInvoiceOf(
  inv: Pick<AccDocument, "issueDate" | "isTaxInvoice" | "priceMode" | "vatRate" | "totalSatang" | "vatSatang" | "vatBaseSatang" | "paidSatang">,
  credited: { totalSatang: number; baseSatang: number },
  debited: { totalSatang: number; baseSatang: number }
): DebitInvoice {
  return {
    issueDate: inv.issueDate,
    isTaxInvoice: inv.isTaxInvoice,
    priceMode: inv.priceMode,
    vatRate: inv.vatRate,
    totalSatang: inv.totalSatang,
    vatSatang: inv.vatSatang,
    vatBaseSatang: inv.vatBaseSatang,
    creditedSatang: credited.totalSatang,
    creditedBaseSatang: credited.baseSatang,
    debitedSatang: debited.totalSatang,
    debitedBaseSatang: debited.baseSatang,
    paidSatang: inv.paidSatang,
  };
}

export interface DebitContext {
  invoice: AccDocument;
  debit: DebitInvoice;
  /** Its debit notes, voided ones too, oldest first. */
  debitNotes: { id: string; docNo: string | null; status: string; issueDate: string; totalSatang: number }[];
}

/**
 * What the debit-note editor and the invoice page need. Null for anything but an
 * issued invoice. `loaded`: the invoice when the caller has read it already.
 */
export async function debitContext(invoiceId: string, loaded?: AccDocument): Promise<DebitContext | null> {
  const invoice = loaded ?? (await getAccDocument(invoiceId));
  if (!invoice || invoice.docType !== "INV" || invoice.status === "draft") return null;
  const credited = await creditedOf(null, invoiceId);
  const debited = await debitedOf(null, invoiceId);
  const notes = await run(
    null,
    "SELECT id, docNo, status, issueDate, totalSatang FROM acc_documents WHERE relatedDocId = ? AND docType = 'DN' ORDER BY issueDate ASC, docNo ASC",
    [invoiceId]
  );
  return {
    invoice,
    debit: debitInvoiceOf(invoice, credited, debited),
    debitNotes: notes.map((r) => ({ id: String(r.id), docNo: strOrNull(r.docNo), status: str(r.status), issueDate: str(r.issueDate), totalSatang: num(r.totalSatang) })),
  };
}

/**
 * The debit note's lines as positive sale lines, ex VAT — its base shared over them as an invoice's sale is. Goods
 * beyond the quantity agreed add their quantity to what was sold; a service beyond the terms or a price worked out too
 * low adds value only (quantity 0).
 */
async function debitSaleLines(input: DebitNoteInput, baseSatang: number) {
  const amounts = input.lines.map((l) => Math.max(0, Math.round((Math.round(l.qty * 100) * l.unitPriceSatang) / 100) - l.discountSatang));
  const shares = allocateProportionally(amounts, baseSatang);
  const ids = [...new Set(input.lines.map((l) => l.productId).filter(Boolean))];
  const categories = new Map<string, number>();
  if (ids.length > 0) {
    const rows = await run(null, `SELECT id, categoryId FROM products WHERE id IN (${ids.map(() => "?").join(", ")})`, ids);
    for (const r of rows) if (r.categoryId !== null && r.categoryId !== undefined) categories.set(String(r.id), Number(r.categoryId));
  }
  const addsGoods = debitAddsGoods(input.reason);
  return input.lines.map((l, i) => ({
    productId: l.productId,
    productName: l.name,
    categoryId: categories.get(l.productId) ?? null,
    qty: addsGoods && l.lineType === "goods" ? Math.round(l.qty) || 0 : 0,
    totalAmount: satangToBaht(shares[i]),
  }));
}

/**
 * Issues a debit note against an issued invoice, in ONE transaction: its number, the invoice's debited figures
 * re-summed, and the dashboard's sales raised in the debit note's month (a positive sale in the invoice sale's deal).
 * Checked again under the invoice's lock.
 */
export async function issueDebitNote(input: DebitNoteInput, actor: Actor): Promise<AccDocument> {
  const invoice = await getAccDocument(input.invoiceId);
  if (!invoice || invoice.docType !== "INV") throw new ApiError(404, "ไม่พบใบแจ้งหนี้นี้");
  if (invoice.status !== "issued") throw new ApiError(409, invoice.status === "void" ? "ใบแจ้งหนี้นี้ถูกยกเลิกแล้ว — ออกใบเพิ่มหนี้ไม่ได้" : "ออกใบแจ้งหนี้ก่อนจึงจะเพิ่มหนี้ได้");
  const before = debitNoteProblems(input, debitInvoiceOf(invoice, await creditedOf(null, invoice.id), await debitedOf(null, invoice.id)));
  if (before.first) throw new ApiError(400, before.first);
  const { versionId } = await getSellerProfile();
  if (!versionId) throw new ApiError(409, "ยังไม่ได้ตั้งข้อมูลบริษัทสำหรับพิมพ์บนเอกสาร — ไปที่ ตั้งค่าบัญชี ก่อน");
  const totals = debitTotals(input, invoice);
  const saleLines = await debitSaleLines(input, totals.vatBaseSatang);

  const id = await withTransaction(async (conn) => {
    const [inv] = await run(conn, "SELECT status, totalSatang, paidSatang, salesRecordId FROM acc_documents WHERE id = ? FOR UPDATE", [invoice.id]);
    if (!inv || inv.status !== "issued") throw new ApiError(409, "ใบแจ้งหนี้นี้เปลี่ยนไปแล้ว — กรุณาเปิดหน้านี้ใหม่");
    const credited = await creditedOf(conn, invoice.id);
    const debited = await debitedOf(conn, invoice.id);
    const [paid] = await run(conn, "SELECT COALESCE(SUM(amountSatang), 0) AS p FROM acc_payments WHERE documentId = ? AND voidedAt IS NULL FOR UPDATE", [invoice.id]);
    const now_ = debitNoteProblems(input, debitInvoiceOf({ ...invoice, paidSatang: num(paid?.p) }, credited, debited));
    if (now_.first) throw new ApiError(409, now_.first);

    const docNo = await allocateDocNo(conn, "DN", input.issueDate);
    const docId = crypto.randomUUID();
    const now = new Date().toISOString();
    const row: Record<string, unknown> = {
      id: docId,
      docType: "DN",
      docNo,
      status: "issued",
      source: "internal",
      isTaxInvoice: invoice.isTaxInvoice ? 1 : 0,
      issueDate: input.issueDate,
      creditDays: 0,
      companyId: invoice.companyId || null,
      customerId: invoice.customerId || null,
      salespersonId: invoice.salespersonId || null,
      buyerName: invoice.buyerName,
      buyerAddress: invoice.buyerAddress,
      buyerTaxId: invoice.buyerTaxId,
      // Copied from the invoice, the "no tax id" tick too (v67) — never refused for lacking one: an invoice issued before the rule has neither.
      buyerNoTaxId: invoice.buyerNoTaxId ? 1 : 0,
      buyerBranch: invoice.buyerBranch,
      sellerVersionId: versionId,
      priceMode: invoice.priceMode,
      vatRate: invoice.vatRate,
      subtotalSatang: totals.subtotalSatang,
      vatBaseSatang: totals.vatBaseSatang,
      vatSatang: totals.vatSatang,
      totalSatang: totals.totalSatang,
      // What it was set against, as printed: the invoice as it stands — its value less credit notes, plus earlier debit notes.
      refValueSatang: invoice.vatBaseSatang - credited.baseSatang + debited.baseSatang,
      customerPoNo: invoice.customerPoNo,
      projectName: invoice.projectName,
      // The reason stays in `note`; the หมายเหตุ printed under it is its own column (v63).
      note: input.reason,
      remark: input.remark,
      relatedDocId: invoice.id,
      issuedAt: now,
      issuedBy: actor.username,
      createdAt: now,
      createdBy: actor.username,
      updatedAt: now,
    };
    const keys = Object.keys(row);
    await conn.query(`INSERT INTO acc_documents (${keys.join(", ")}) VALUES (${keys.map(() => "?").join(", ")})`, Object.values(row));
    await replaceLines(conn as PoolConnection, docId, input.lines);

    // The dashboard: more sold, in this month, in the SAME deal — when the invoice's sale is still there.
    const saleId = strOrNull(inv.salesRecordId);
    const [sale] = saleId ? await run(conn, "SELECT id, dealId FROM sales_records WHERE id = ?", [saleId]) : [];
    if (sale) {
      const debitSaleId = await insertDebitSaleTx(conn as PoolConnection, {
        saleDate: input.issueDate,
        dealId: str(sale.dealId) || String(sale.id),
        salespersonId: invoice.salespersonId,
        customerId: invoice.customerId,
        companyId: invoice.companyId,
        saleType: invoice.lines.some((l) => l.lineType === "goods") ? "equipment" : "service",
        poRef: invoice.customerPoNo,
        invoiceRef: docNo,
        note: `ใบเพิ่มหนี้ ${docNo} ของใบแจ้งหนี้ ${invoice.docNo}`,
        lines: saleLines,
      });
      await conn.query("UPDATE acc_documents SET salesRecordId = ? WHERE id = ?", [debitSaleId, docId]);
    }
    await recomputeDebitedTx(conn, invoice.id);
    await writeAudit(conn, {
      ...actor,
      action: "doc.issue",
      documentId: docId,
      docNo,
      detail: `ออกใบเพิ่มหนี้ · ${invoice.buyerName} · ${formatSatang(totals.totalSatang)} บาท · ของใบแจ้งหนี้ ${invoice.docNo} · ${input.reason}`,
    });
    await writeAudit(conn, {
      ...actor,
      action: "doc.update",
      documentId: invoice.id,
      docNo: invoice.docNo,
      detail: `เพิ่มหนี้ ${formatSatang(totals.totalSatang)} บาท (ใบเพิ่มหนี้ ${docNo})`,
    });
    return docId;
  });
  return (await getAccDocument(id))!;
}

/**
 * Voids a debit note (reason; the route asks the password): its number stays, marked ยกเลิก; the invoice no longer
 * owes it; its sale goes — and the costs typed on that sale with it. Refused when the customer has paid into it.
 */
export async function voidDebitNote(id: string, reasonText: string, actor: Actor): Promise<AccDocument> {
  const reason = String(reasonText ?? "").trim();
  if (!reason) throw new ApiError(400, "กรุณาบอกเหตุผลที่ยกเลิก");
  if (reason.length > DEBIT_LIMITS.voidReason) throw new ApiError(400, `เหตุผลยาวเกิน ${DEBIT_LIMITS.voidReason} ตัวอักษร`);
  await withTransaction(async (conn) => {
    const [peek] = await run(conn, "SELECT relatedDocId FROM acc_documents WHERE id = ?", [id]);
    if (!peek?.relatedDocId) throw new ApiError(404, "ไม่พบใบเพิ่มหนี้นี้");
    // The invoice first, then the debit note.
    const [inv] = await run(conn, "SELECT id, docNo, totalSatang FROM acc_documents WHERE id = ? FOR UPDATE", [peek.relatedDocId]);
    const [dn] = await run(conn, "SELECT docType, status, docNo, salesRecordId, totalSatang FROM acc_documents WHERE id = ? FOR UPDATE", [id]);
    if (!dn || dn.docType !== "DN") throw new ApiError(404, "ไม่พบใบเพิ่มหนี้นี้");
    if (dn.status !== "issued") throw new ApiError(409, "ใบเพิ่มหนี้นี้ถูกยกเลิกไปแล้ว");
    if (inv) {
      // The customer has paid into it: its receipts declared its VAT, so it stays. Figures read under the invoice's lock.
      const credited = await creditedOf(conn, String(inv.id));
      const debited = await debitedOf(conn, String(inv.id));
      const [paid] = await run(conn, "SELECT COALESCE(SUM(amountSatang), 0) AS p FROM acc_payments WHERE documentId = ? AND voidedAt IS NULL FOR UPDATE", [inv.id]);
      const blocked = debitWithdrawProblem(
        { totalSatang: num(inv.totalSatang), creditedSatang: credited.totalSatang, debitedSatang: debited.totalSatang, paidSatang: num(paid?.p) },
        num(dn.totalSatang),
        "void"
      );
      if (blocked) throw new ApiError(409, blocked);
    }
    const now = new Date().toISOString();
    await conn.query("UPDATE acc_documents SET status = 'void', voidReason = ?, voidedAt = ?, voidedBy = ?, updatedAt = ?, salesRecordId = NULL WHERE id = ?", [
      reason,
      now,
      actor.username,
      now,
      id,
    ]);
    const saleId = strOrNull(dn.salesRecordId);
    if (saleId) {
      // Its lines and the costs typed on it first, by hand: orphans would only take space.
      await conn.query("DELETE FROM sales_record_items WHERE salesRecordId = ?", [saleId]);
      await conn.query("DELETE FROM sale_cost_items WHERE salesRecordId = ?", [saleId]);
      await conn.query("DELETE FROM sales_records WHERE id = ?", [saleId]);
    }
    if (inv) await recomputeDebitedTx(conn, String(inv.id));
    await writeAudit(conn, { ...actor, action: "doc.void", documentId: id, docNo: strOrNull(dn.docNo), detail: `ยกเลิกใบเพิ่มหนี้ · เหตุผล: ${reason}` });
    if (inv) {
      await writeAudit(conn, {
        ...actor,
        action: "doc.update",
        documentId: String(inv.id),
        docNo: strOrNull(inv.docNo),
        detail: `ยกเลิกใบเพิ่มหนี้ ${str(dn.docNo)} — ${formatSatang(num(dn.totalSatang))} บาท ออกจากยอดของใบนี้ · เหตุผล: ${reason}`,
      });
    }
  });
  return (await getAccDocument(id))!;
}

// ── Listing ──────────────────────────────────────────────────────────────────

export interface DebitNoteRow {
  id: string;
  docNo: string | null;
  status: string;
  issueDate: string;
  buyerName: string;
  totalSatang: number;
  invoiceId: string | null;
  invoiceNo: string | null;
  reason: string;
}

/** Debit notes, newest first — in [from, to) when given, matching `q` (number, customer, invoice). */
export async function listDebitNotes(opts: { from?: string; to?: string; q?: string }): Promise<DebitNoteRow[]> {
  const where = ["d.docType = 'DN'"];
  const params: unknown[] = [];
  if (opts.from) {
    where.push("d.issueDate >= ?");
    params.push(opts.from);
  }
  if (opts.to) {
    where.push("d.issueDate < ?");
    params.push(opts.to);
  }
  const q = (opts.q ?? "").trim();
  if (q) {
    const like = `%${likeEscape(q)}%`;
    where.push("(d.docNo LIKE ? ESCAPE '!' OR d.buyerName LIKE ? ESCAPE '!' OR i.docNo LIKE ? ESCAPE '!')");
    params.push(like, like, like);
  }
  const rows = await run(
    null,
    `SELECT d.id, d.docNo, d.status, d.issueDate, d.buyerName, d.totalSatang, d.relatedDocId, d.note, i.docNo AS invoiceNo
       FROM acc_documents d LEFT JOIN acc_documents i ON i.id = d.relatedDocId
      WHERE ${where.join(" AND ")} ORDER BY d.issueDate DESC, d.docNo DESC LIMIT 1000`,
    params
  );
  return rows.map((r) => ({
    id: String(r.id),
    docNo: strOrNull(r.docNo),
    status: str(r.status),
    issueDate: str(r.issueDate),
    buyerName: str(r.buyerName),
    totalSatang: num(r.totalSatang),
    invoiceId: strOrNull(r.relatedDocId),
    invoiceNo: strOrNull(r.invoiceNo),
    reason: str(r.note),
  }));
}
