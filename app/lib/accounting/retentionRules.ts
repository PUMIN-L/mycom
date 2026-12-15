// How long accounting documents are kept — pure, no database (ARCHITECTURE.md §8g, Q7).
//
// The owner (2026-12-14): invoices / tax invoices, receipts, billing notes, credit notes and debit notes are kept 6
// years, then deleted automatically. This file is only the RULES — which documents are one set, when a set is due —
// so the nightly notice, the delete and the settings card can all ask the same question and get the same answer.
// Nothing here reads the database (retention.ts does) and nothing here deletes.
//
//   • The 6 years count from the END of the document's year: everything dated in 2026 is due on 1 January 2033.
//   • Linked documents are ONE SET and go together, only when EVERY document in the set is past its 6 years — so a set
//     is due 6 years after its NEWEST date.
//   • The newest date is the latest of the documents' dates, the dates money was received against them and the dates
//     commission was paid out on them (voided ones too): a set is never due earlier than its last money movement + 6 years.
//   • A date that cannot be read makes the whole set NEVER due. Err on the side of keeping.

import { isValidDateString } from "../dateFormat";

export const RETENTION_YEARS = 6;

/**
 * How many days before a delete the owner is told (the notice, retentionNotice.ts, re-exports this). Kept here, in the pure rules,
 * so the pause switch (retentionSettings.ts) can use it without importing the notice — which itself reads the switch.
 */
export const NOTICE_DAYS = 30;

// The company's system began in 2026, so a year like 0026 or 1026 can only be a typing mistake — and reading it would
// delete a set almost at once. Such a date is unreadable, like "2026-02-30" is.
const FIRST_READABLE_YEAR = 2000;
// The due date is written as four digits and compared as text; a year that would need five cannot be.
const LAST_DUE_YEAR = 9999;

/** One accounting document as the rules need it. */
export interface RetentionDoc {
  id: string;
  docType: string; // INV | RE | BN | CN | DN | SO
  docNo: string | null; // null on a draft
  status: string; // draft | issued | void | ...
  issueDate: string; // "YYYY-MM-DD", Bangkok calendar day
  customerPoNo: string; // a customer PO's own number ("" on other documents)
  buyerName: string;
  totalSatang: number;
  relatedDocId: string | null;
  salesOrderId: string | null;
  salesRecordId: string | null;
}
/** Money received against documents — a row names the invoice (or customer PO), the receipt and the billing note it went through. */
export interface RetentionPayment {
  documentId: string | null;
  receiptId: string | null;
  billingNoteId: string | null;
  paidDate: string;
}
export interface RetentionBillingItem {
  billingNoteId: string;
  invoiceId: string;
}
export interface RetentionPayout {
  salesOrderId: string;
  paidDate: string;
}

export interface RetentionSet {
  /** The smallest document id in the set: stable while the set's members stay the same. */
  key: string;
  /** Every member's id, sorted ascending. */
  documentIds: string[];
  /** The members, sorted by issueDate, then docNo (nulls last), then id. */
  documents: RetentionDoc[];
  /** The latest date in the set; null when the set has an unreadable date. */
  newestDate: string | null;
  /** 1 January of (year of newestDate + RETENTION_YEARS + 1); null = never due. */
  dueDate: string | null;
}

// Plain code-unit order, never the locale's: the same ids sort the same on every machine.
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

function isReadableDate(value: unknown): value is string {
  return typeof value === "string" && isValidDateString(value) && Number(value.slice(0, 4)) >= FIRST_READABLE_YEAR;
}

/** The day a document dated `date` may go: 1 January of the year after its 6th year. null when the date cannot be read. */
export function retentionDueDate(date: string): string | null {
  if (!isReadableDate(date)) return null;
  const year = Number(date.slice(0, 4)) + RETENTION_YEARS + 1;
  return year > LAST_DUE_YEAR ? null : `${year}-01-01`;
}

function compareDocs(a: RetentionDoc, b: RetentionDoc): number {
  const byDate = compare(a.issueDate, b.issueDate);
  if (byDate !== 0) return byDate;
  if (a.docNo !== b.docNo) {
    if (a.docNo === null) return 1; // no number yet: last
    if (b.docNo === null) return -1;
    const byNo = compare(a.docNo, b.docNo);
    if (byNo !== 0) return byNo;
  }
  return compare(a.id, b.id);
}

// null last, then by the key
function compareSets(a: RetentionSet, b: RetentionSet): number {
  if (a.dueDate !== b.dueDate) {
    if (a.dueDate === null) return 1;
    if (b.dueDate === null) return -1;
    return compare(a.dueDate, b.dueDate);
  }
  return compare(a.key, b.key);
}

/**
 * Group the documents into sets and say when each is due. Two documents are ONE set when
 *  • one's relatedDocId is the other (a receipt → its invoice or customer PO, a credit / debit note → its invoice, an
 *    invoice → the billing note it was made from — any non-empty link, whatever the types),
 *  • one's salesOrderId is the other (an invoice delivered from a customer PO),
 *  • they share a salesRecordId (one sale on the Dashboard made by several documents),
 *  • one payment row names both (its document, receipt and billing note are all one set),
 *  • a billing item names both (a billing note and an invoice on it).
 * A link to an id that is not among `documents` is ignored: it makes no member and joins nothing. Drafts and voided
 * documents are members like any other. The same input always gives the same output, whatever its order.
 */
export function buildRetentionSets(input: {
  documents: RetentionDoc[];
  payments: RetentionPayment[];
  billingItems: RetentionBillingItem[];
  payouts: RetentionPayout[];
}): RetentionSet[] {
  const byId = new Map<string, RetentionDoc>();
  for (const d of input.documents) if (!byId.has(d.id)) byId.set(d.id, d);

  // Union-find with path compression, over the ids of the documents only.
  const parent = new Map<string, string>();
  for (const id of byId.keys()) parent.set(id, id);
  const find = (id: string): string => {
    let root = id;
    while (parent.get(root) !== root) root = parent.get(root)!;
    let step = id;
    while (step !== root) {
      const next = parent.get(step)!;
      parent.set(step, root);
      step = next;
    }
    return root;
  };
  const union = (a: string, b: string) => {
    const rootA = find(a);
    const rootB = find(b);
    if (rootA !== rootB) parent.set(rootB, rootA);
  };
  const isMember = (id: string | null | undefined): id is string => !!id && byId.has(id);
  const link = (a: string | null | undefined, b: string | null | undefined) => {
    if (isMember(a) && isMember(b)) union(a, b);
  };

  const bySaleRecord = new Map<string, string>();
  for (const d of byId.values()) {
    link(d.id, d.relatedDocId);
    link(d.id, d.salesOrderId);
    if (d.salesRecordId) {
      const first = bySaleRecord.get(d.salesRecordId);
      if (first === undefined) bySaleRecord.set(d.salesRecordId, d.id);
      else union(first, d.id);
    }
  }
  // The members a payment row names: they are one set, and the row's date is a date of it.
  const paymentMembers = input.payments.map((p) => [p.documentId, p.receiptId, p.billingNoteId].filter(isMember));
  for (const members of paymentMembers) for (let i = 1; i < members.length; i++) union(members[0], members[i]);
  for (const b of input.billingItems) link(b.billingNoteId, b.invoiceId);

  // Every date that counts, per set: the newest, and whether any could not be read.
  const dates = new Map<string, { newest: string | null; unreadable: boolean }>();
  const note = (id: string, date: unknown) => {
    const root = find(id);
    let entry = dates.get(root);
    if (!entry) dates.set(root, (entry = { newest: null, unreadable: false }));
    if (!isReadableDate(date)) entry.unreadable = true;
    else if (entry.newest === null || date > entry.newest) entry.newest = date;
  };
  for (const d of byId.values()) note(d.id, d.issueDate);
  input.payments.forEach((p, i) => {
    if (paymentMembers[i].length > 0) note(paymentMembers[i][0], p.paidDate);
  });
  for (const p of input.payouts) if (isMember(p.salesOrderId)) note(p.salesOrderId, p.paidDate);

  const members = new Map<string, RetentionDoc[]>();
  for (const d of byId.values()) {
    const root = find(d.id);
    const list = members.get(root);
    if (list) list.push(d);
    else members.set(root, [d]);
  }

  const sets: RetentionSet[] = [];
  for (const [root, docs] of members) {
    const documents = [...docs].sort(compareDocs);
    const documentIds = documents.map((d) => d.id).sort(compare);
    const entry = dates.get(root)!;
    const newestDate = entry.unreadable ? null : entry.newest;
    sets.push({ key: documentIds[0], documentIds, documents, newestDate, dueDate: newestDate === null ? null : retentionDueDate(newestDate) });
  }
  return sets.sort(compareSets);
}

/** Is the set due on `day` ("YYYY-MM-DD")? A set that is never due, or a day that is not a real date, is not. */
export function isDueOn(set: RetentionSet, day: string): boolean {
  return set.dueDate !== null && isValidDateString(day) && set.dueDate <= day;
}

/** The sets that are due on `day`, by dueDate then key. Does not change `sets`. */
export function setsDueBy(sets: RetentionSet[], day: string): RetentionSet[] {
  return sets.filter((s) => isDueOn(s, day)).sort(compareSets);
}
