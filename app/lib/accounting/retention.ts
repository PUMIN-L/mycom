import "server-only";
import type { RowDataPacket } from "mysql2";
import { query } from "../db";
import {
  buildRetentionSets,
  type RetentionBillingItem,
  type RetentionDoc,
  type RetentionPayment,
  type RetentionPayout,
  type RetentionSet,
} from "./retentionRules";

// What the 6-year keeping rules (retentionRules.ts, Q7) are read from — four plain reads, nothing stored, nothing
// locked, nothing written. Every row of each table, with only the columns the rules need: accounting volume is small
// (a few thousand documents a year), so a full read each night is cheap and a WHERE could only hide a link that
// holds a set together. Voided payments and payouts, drafts and voided documents are all read: they are all part of a set.

const str = (v: unknown) => (v === null || v === undefined ? "" : String(v));
const strOrNull = (v: unknown) => (v === null || v === undefined || v === "" ? null : String(v));
const num = (v: unknown) => Number(v) || 0;

async function run(sql: string): Promise<RowDataPacket[]> {
  const [rows] = await query<RowDataPacket[]>(sql, []);
  return rows;
}

/** Every accounting document, grouped into the sets that are kept and deleted together, each with its due date. */
export async function loadRetentionSets(): Promise<RetentionSet[]> {
  const docRows = await run(
    `SELECT id, docType, docNo, status, issueDate, customerPoNo, buyerName, totalSatang, relatedDocId, salesOrderId, salesRecordId
       FROM acc_documents`
  );
  const paymentRows = await run("SELECT documentId, receiptId, billingNoteId, paidDate FROM acc_payments");
  const itemRows = await run("SELECT billingNoteId, invoiceId FROM acc_billing_items");
  const payoutRows = await run("SELECT salesOrderId, paidDate FROM acc_commission_payouts");

  const documents: RetentionDoc[] = docRows.map((r) => ({
    id: str(r.id),
    docType: str(r.docType),
    docNo: strOrNull(r.docNo),
    status: str(r.status),
    issueDate: str(r.issueDate),
    customerPoNo: str(r.customerPoNo),
    buyerName: str(r.buyerName),
    totalSatang: num(r.totalSatang),
    relatedDocId: strOrNull(r.relatedDocId),
    salesOrderId: strOrNull(r.salesOrderId),
    salesRecordId: strOrNull(r.salesRecordId),
  }));
  const payments: RetentionPayment[] = paymentRows.map((r) => ({
    documentId: strOrNull(r.documentId),
    receiptId: strOrNull(r.receiptId),
    billingNoteId: strOrNull(r.billingNoteId),
    paidDate: str(r.paidDate),
  }));
  const billingItems: RetentionBillingItem[] = itemRows.map((r) => ({ billingNoteId: str(r.billingNoteId), invoiceId: str(r.invoiceId) }));
  const payouts: RetentionPayout[] = payoutRows.map((r) => ({ salesOrderId: str(r.salesOrderId), paidDate: str(r.paidDate) }));

  return buildRetentionSets({ documents, payments, billingItems, payouts });
}
