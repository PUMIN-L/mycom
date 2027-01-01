// What the delete dialog on /customers says about the records that still
// point at a customer, a company or a salesperson. Pure — the dialog renders
// it, the tests pin it. The counts come from GET /api/{kind}/[id]/links
// (app/lib/deleteBlockers.ts).

import { thCompare } from "../lib/thCompare";

export type DeleteKind = "customer" | "company" | "salesperson";

type LineSpec = { key: string; label: string; unit: string };

/** Each count the links route answers, in the order it is listed, with how
 *  it reads ("เครื่องมือ 2 เครื่อง"). */
const LINES: Record<DeleteKind, readonly LineSpec[]> = {
  customer: [
    { key: "equipments", label: "เครื่องมือ", unit: "เครื่อง" },
    { key: "salesRecords", label: "รายการขาย", unit: "รายการ" },
    { key: "callSchedules", label: "นัดโทรติดตาม", unit: "นัด" },
    { key: "serviceJobs", label: "ใบ Job", unit: "ใบ" },
    { key: "serviceJobContacts", label: "ใบ Job (ผู้ติดต่อเพิ่มเติม)", unit: "ใบ" },
  ],
  company: [
    { key: "customers", label: "ลูกค้า", unit: "ราย" },
    { key: "serviceJobs", label: "ใบ Job", unit: "ใบ" },
  ],
  salesperson: [{ key: "salesRecords", label: "รายการขาย", unit: "รายการ" }],
};

/** The accounting documents that name the record, per type — the same list for
 *  all three kinds, after the kind's own lines (lib/deleteBlockers.ts). */
const ACCOUNTING_LINES: readonly LineSpec[] = [
  { key: "salesOrders", label: "PO ลูกค้า", unit: "ใบ" },
  { key: "invoices", label: "ใบแจ้งหนี้", unit: "ใบ" },
  { key: "billingNotes", label: "ใบวางบิล", unit: "ใบ" },
  { key: "receipts", label: "ใบเสร็จรับเงิน", unit: "ใบ" },
  { key: "creditNotes", label: "ใบลดหนี้", unit: "ใบ" },
  { key: "debitNotes", label: "ใบเพิ่มหนี้", unit: "ใบ" },
  { key: "otherAccountingDocs", label: "เอกสารบัญชีอื่น", unit: "ใบ" },
];

/** Whose accounting documents they are, in the hint about them. */
const ACCOUNTING_NOUN: Record<DeleteKind, string> = {
  customer: "ลูกค้ารายนี้",
  company: "บริษัทนี้",
  salesperson: "พนักงานขายคนนี้",
};

/** The noun each kind goes by in the dialog's sentences. */
export const KIND_NOUN: Record<DeleteKind, { title: string; refused: string; done: string }> = {
  customer: { title: "ลูกค้า", refused: "ลบลูกค้ารายนี้ไม่ได้", done: "ลบลูกค้าสำเร็จ" },
  company: { title: "บริษัท", refused: "ลบบริษัทนี้ไม่ได้", done: "ลบบริษัทสำเร็จ" },
  salesperson: { title: "พนักงานขาย", refused: "ลบพนักงานขายคนนี้ไม่ได้", done: "ลบพนักงานขายสำเร็จ" },
};

/** What to do about them, under the list. */
export const BLOCKED_HINT: Record<DeleteKind, string> = {
  customer: "ต้องลบหรือย้ายรายการเหล่านี้ไปไว้กับลูกค้ารายอื่นก่อน จึงจะลบลูกค้ารายนี้ได้",
  company: "ต้องย้ายลูกค้าไปบริษัทอื่นหรือลบลูกค้าออกก่อน (และใบ Job ที่อ้างถึงบริษัทนี้) จึงจะลบบริษัทนี้ได้",
  salesperson: "ต้องเปลี่ยนพนักงานขายในรายการขายเหล่านั้นก่อน จึงจะลบพนักงานขายคนนี้ได้",
};

/** What to do when nothing but calls holds a customer: a call cannot be moved. */
const CALLS_ONLY_HINT = "ต้องลบนัดโทรเหล่านี้ก่อน จึงจะลบลูกค้ารายนี้ได้ (ประวัติการโทรจะหายไปด้วย)";

const CALLS_KEY = "callSchedules";

/** A count as the server sends it (a number, or its text); null when it is neither. */
function wholeCount(value: unknown): number | null {
  if (typeof value !== "number" && (typeof value !== "string" || value.trim() === "")) return null;
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 ? n : null;
}

/**
 * " (ยังไม่ได้โทร 1, เสร็จแล้ว 2)" after the call count, or only the word when
 * all are alike. Empty when the answer does not say (an older server during a
 * deploy) or what it says cannot be right: no status beats a wrong one.
 */
function callStatuses(total: number, record: Record<string, unknown>): string {
  const completed = wholeCount(record.callsCompleted);
  const cancelled = wholeCount(record.callsCancelled);
  if (completed === null || cancelled === null || completed + cancelled > total) return "";
  const parts = (
    [
      ["ยังไม่ได้โทร", total - completed - cancelled],
      ["เสร็จแล้ว", completed],
      ["ยกเลิก", cancelled],
    ] as const
  ).filter(([, n]) => n > 0);
  const text = parts.length === 1 ? parts[0][0] : parts.map(([word, n]) => `${word} ${n.toLocaleString("th-TH")}`).join(", ");
  return ` (${text})`;
}

/** Whether the links answer has calls — the dialog then offers to open them. */
export function hasCalls(counts: unknown): boolean {
  return linesOf(LINES.customer.filter((spec) => spec.key === CALLS_KEY), counts).length > 0;
}

/** The lines of `specs` that have a count, in order. */
function linesOf(specs: readonly LineSpec[], counts: unknown): string[] {
  if (!counts || typeof counts !== "object" || Array.isArray(counts)) return [];
  const record = counts as Record<string, unknown>;
  return specs.flatMap(({ key, label, unit }) => {
    const n = Number(record[key]);
    if (!Number.isFinite(n) || n <= 0) return [];
    const statuses = key === CALLS_KEY ? callStatuses(Math.floor(n), record) : "";
    return [`${label} ${Math.floor(n).toLocaleString("th-TH")} ${unit}${statuses}`];
  });
}

/**
 * One line per kind of record still pointing at it, with how many — the
 * kind's own records first, then its accounting documents by type. Empty
 * when nothing does (or the answer is not a set of counts at all: an old
 * build, a proxy page), which the dialog takes as "go ahead and ask".
 */
export function linkLines(kind: DeleteKind, counts: unknown): string[] {
  return [...linesOf(LINES[kind], counts), ...linesOf(ACCOUNTING_LINES, counts)];
}

/**
 * What to do about it, under the list — each hint is its own paragraph.
 * The kind's usual hint when any of its own records is there, and also when
 * there is no list at all (a refusal the server made on its own). When
 * accounting documents are there: a hint that says a draft can be edited or
 * deleted on the accounting pages and an issued paper must be kept, so keep the
 * record. Held ONLY by accounting documents, the usual hint is left out: it
 * would send the admin to move records that are not there. A customer held
 * ONLY by calls gets CALLS_ONLY_HINT instead: a call cannot be moved.
 */
export function blockedHints(kind: DeleteKind, counts: unknown): string[] {
  const hasAccounting = linesOf(ACCOUNTING_LINES, counts).length > 0;
  const own = linesOf(LINES[kind], counts).length;
  const onlyCalls = kind === "customer" && !hasAccounting && own === 1 && hasCalls(counts);
  const hints: string[] = [];
  if (onlyCalls) hints.push(CALLS_ONLY_HINT);
  else if (own > 0 || !hasAccounting) hints.push(BLOCKED_HINT[kind]);
  if (hasAccounting) {
    hints.push(`ใบร่างแก้ไขหรือลบได้ที่หน้าบัญชี ส่วนเอกสารที่ออกแล้วต้องเก็บไว้ จึงควรเก็บ${ACCOUNTING_NOUN[kind]}ไว้`);
  }
  return hints;
}

/** How many of the companies a salesperson looks after the notice names. */
const CARETAKER_NAMED = 5;

/**
 * Deleting a salesperson who is เซลล์ผู้ดูแล of companies is not refused —
 * those companies are left with nobody (salesStore.deleteSalesperson). The
 * confirm question says which first, ก→ฮ, five by name and the rest counted.
 * Null when they look after none.
 */
export function caretakerNotice(companyNames: readonly string[]): string | null {
  if (companyNames.length === 0) return null;
  const sorted = [...companyNames].sort(thCompare);
  const named = sorted.slice(0, CARETAKER_NAMED).join(", ");
  const rest = sorted.length - CARETAKER_NAMED;
  const more = rest > 0 ? ` และอีก ${rest.toLocaleString("th-TH")} บริษัท` : "";
  return `ดูแลบริษัทอยู่ ${sorted.length.toLocaleString("th-TH")} บริษัท: ${named}${more} — ลบแล้วบริษัทเหล่านี้จะเป็น เซลล์ผู้ดูแล: ไม่ระบุ`;
}

/** The links route of each kind. */
export function linksUrl(kind: DeleteKind, id: string): string {
  return `${apiBase(kind)}/${encodeURIComponent(id)}/links`;
}

export function deleteUrl(kind: DeleteKind, id: string): string {
  return `${apiBase(kind)}/${encodeURIComponent(id)}`;
}

function apiBase(kind: DeleteKind): string {
  return kind === "customer" ? "/api/customers" : kind === "company" ? "/api/companies" : "/api/salespeople";
}
