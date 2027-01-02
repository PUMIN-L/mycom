import { jsonError } from "../../lib/apiHelpers";
import { sanitizePlainText } from "../../lib/sanitizeHtml";
import { isValidDateString } from "../../lib/dateFormat";
import { normalizeWorkNote, ownWorkNote, workNoteProblem } from "../../lib/serviceJobNote";
import { ServiceJobValidationError } from "../../lib/serviceJobStore";
import type { ServiceJobInput } from "../../lib/serviceJobStore";

// Shared request handling for the ใบ Job routes. NOT a route itself — only
// `route.ts` files are routed, so this sits beside them as plain module.

const clean = (value: unknown, max: number): string =>
  sanitizePlainText(value == null ? "" : String(value)).trim().substring(0, max);

/**
 * Every value off the wire, sanitized, in the shape the store expects.
 *
 * Sanitizing here as well as in the store is deliberate belt-and-braces: this
 * layer is the project-wide rule ("every incoming value goes through
 * sanitizePlainText"), and the store's own pass protects any future caller that
 * does not come through HTTP.
 */
export function sanitizeJobBody(data: unknown): ServiceJobInput {
  const body = (data ?? {}) as Record<string, unknown>;
  const rawEquipments = Array.isArray(body.equipmentIds) ? body.equipmentIds : [];
  return {
    companyId: clean(body.companyId, 255),
    customerId: clean(body.customerId, 255),
    jobDate: clean(body.jobDate, 20),
    technicianName: clean(body.technicianName, 255),
    scheduleId: clean(body.scheduleId, 36) || null,
    workSummary:
      body.workSummary === undefined || body.workSummary === null
        ? null
        : clean(body.workSummary, 10000),
    // ⚠️ `jobNo` is NOT read off the body, on purpose, and must never be added
    // back. The number is minted by the store inside the transaction that
    // writes the row (see route.ts's own contract and claimJobNo): it is a
    // claim on `used_docnos`, the never-purged ledger quotations and billing
    // documents share, so a client string can burn a number belonging to
    // another document family and two clients can pick the same one.
    //
    // Order is meaning here — it is the order the machines print in.
    equipmentIds: rawEquipments.map((id) => clean(id, 36)).filter(Boolean),
    // Absent key → `undefined`, which tells the store to leave the column
    // alone on an edit. Present → the full replacement list. Folding the two
    // together would make every save from a client that has no typed-machine
    // UI erase the ones another client wrote.
    customEquipments: cleanCustomEquipments(body.customEquipments),
    // Same contract for the people printed under the main contact: an absent key
    // → `undefined`, so an edit from a client that does not send them leaves the
    // saved list alone; present → the full replacement list, `[]` clearing it.
    // The list is NOT cut here, on purpose: the store refuses more than its
    // limit in Thai, and cutting it here would save a sheet that quietly leaves
    // somebody off the paper instead of saying so.
    additionalContactIds: cleanContactIds(body.additionalContactIds),
    // And for the "งานที่ทำ" notes: no key → `undefined`, the saved ones stay.
    workNotes: cleanWorkTexts(body.workNotes),
  };
}

/** A per-machine map off the wire (the sheet's work notes, and the work done
 *  sent on closing), equipmentId → text, sanitized (line breaks kept) — or
 *  `undefined` when the caller sent no such key, or something that is not a
 *  map. Not cut to the limit: too long is refused. `fromEntries` keeps a
 *  "__proto__" key an ordinary one. */
export function cleanWorkTexts(raw: unknown): Record<string, string> | undefined {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  return Object.fromEntries(
    Object.entries(raw as Record<string, unknown>).map(([id, note]) => [
      clean(id, 36),
      normalizeWorkNote(sanitizePlainText(typeof note === "string" ? note : "")),
    ])
  );
}

/** The ids of the people under the main contact off the wire, sanitized and
 *  in order, blanks dropped — or `undefined` when the caller sent no such key.
 *  Something that is not a list reads as an empty one. */
function cleanContactIds(raw: unknown): string[] | undefined {
  if (raw === undefined || raw === null) return undefined;
  const list = Array.isArray(raw) ? raw : [];
  return list.map((id) => clean(id, 255)).filter(Boolean);
}

/** The typed (unregistered) machines off the wire, sanitized, or `undefined`
 *  when the caller sent no such key. Entries with neither a name nor a serial
 *  are dropped — they would print as a blank row on the paper. */
function cleanCustomEquipments(
  raw: unknown
): { productName: string; serialNumber: string }[] | undefined {
  if (raw === undefined || raw === null) return undefined;
  const list = Array.isArray(raw) ? raw : [];
  return list
    .map((entry) => {
      const row = (entry ?? {}) as Record<string, unknown>;
      return {
        productName: clean(row.productName, 255),
        serialNumber: clean(row.serialNumber, 255),
      };
    })
    .filter((entry) => entry.productName || entry.serialNumber);
}

/**
 * The shape checks worth answering before the store does, so the client
 * gets the same Thai 400 whether or not the request ever reaches a transaction.
 * Returns a response to send, or null to continue.
 */
export function badRequestForShape(input: ServiceJobInput): Response | null {
  if (!input.jobDate || !isValidDateString(input.jobDate)) {
    return jsonError("กรุณาระบุวันที่ให้ถูกต้อง (YYYY-MM-DD)", 400);
  }
  // A sheet needs at least one machine on it, but a TYPED one counts: the
  // store permits equipmentIds: [] when there are custom entries, so refusing
  // it here would make the v39 typed-machine feature unreachable through the
  // only API there is.
  const machineCount =
    (input.equipmentIds?.length ?? 0) + (input.customEquipments?.length ?? 0);
  if (machineCount === 0) {
    return jsonError("กรุณาเลือกหรือเพิ่มเครื่องอย่างน้อย 1 เครื่อง", 400);
  }
  // Only the notes of machines on the sheet are stored, so only they count.
  for (const [index, id] of (input.equipmentIds ?? []).entries()) {
    const problem = workNoteProblem(ownWorkNote(input.workNotes, id), index + 1);
    if (problem) return jsonError(problem, 400);
  }
  return null;
}

/**
 * Turn a store-level validation refusal into a 400 carrying its THAI message —
 * the message IS the error the admin reads. Anything else is rethrown, so a
 * real fault still becomes a logged 500 instead of being dressed up as the
 * admin's mistake.
 */
export function respondToJobError(error: unknown): Response {
  if (error instanceof ServiceJobValidationError) {
    return jsonError(error.message, 400);
  }
  throw error;
}
