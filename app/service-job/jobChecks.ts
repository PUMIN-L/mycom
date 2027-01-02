// What a service job sheet (ใบงานบริการ) still lacks before it is saved, printed or downloaded. Pure and dependency-free (the imports are a TYPE and the
// date check): the page's missing-list bar lists these (each a jump to the field), the pop-up lists the blockers, and the question "ยังขาดข้อมูลบางอย่าง"
// lists the rest. The model is the purchase order's `poChecks.ts` (step P.1).
//
// Exactly FOUR things hold a save, a print and a PDF back — `jobBlockers`, the rules the page's old toast (`validationError`) had: no company, no contact,
// no date of service that is a real yyyy-mm-dd, no machine. Everything after those (`jobProblems`) only WARNS — it is asked about, never required:
//   · a picked machine whose register row has no serial number (the serial is read off that row and never typed on the sheet, so the fix is on the
//     customer-management page);
//   · the MAIN contact with no phone (an additional contact is not asked about).
// The technician's name is NOT a problem: the page says it may be left blank on purpose, and the paper prints a line to write on.
//
// The page's own state is not the input — the contact's name and phone live in the customer list, not in the form — so the input is structural and the
// page assembles it. Nothing here may throw: a value that is not what it should be reads as empty, and an entry that is not a machine is a machine with
// nothing filled in.
import { isValidDateString } from "../lib/dateFormat";
import type { QuoteProblem } from "../quotation/quoteChecks";

/**
 * A problem is the quotation's: the same `{ key, text, target }`, so one summary shape serves every builder. `key` is unique within one result (a React
 * key, and the red mark's test id); `target` is where the field lives — "customer" (the company box, or the contact box when only the contact is
 * missing), "jobDate", "machines" (the add-machine box), or `machine:<equipmentId>` for one machine's card.
 */
export type JobProblem = QuoteProblem;

/** What the checks read. Structural on purpose: the page builds it from its form and the customer list. */
export interface JobCheckInput {
  /** The company chosen ("" = none). */
  companyId: string;
  /** The main contact chosen ("" = none). */
  customerId: string;
  /** The date of service, yyyy-mm-dd. */
  jobDate: string;
  /** The machines picked, in the order picked. `serialNumber` is the register row's own. `serialNotExpected`: the admin has just said there is none to give. */
  machines: { equipmentId: string; serialNumber: string; serialNotExpected?: boolean }[];
  /**
   * The MAIN contact as the customer list has it — left out when none is chosen or the list has not arrived yet (nothing is then asked about a phone
   * the page cannot see).
   */
  mainContact?: { name: string; phone: string };
}

/** Nothing, or only spaces — and anything that is not a text at all. */
const isBlank = (v: unknown) => typeof v !== "string" || v.trim() === "";

/** The input as a bag of keys we may read: whatever it really is, `null` and the like read as nothing at all. */
const read = (input: unknown): Partial<JobCheckInput> => (input !== null && typeof input === "object" ? (input as Partial<JobCheckInput>) : {});

/**
 * What a service job sheet cannot go without — the ONLY problems that hold back a save, a print and a PDF, in the order the form is read: the company,
 * the contact, the date of service (blank, or not a real yyyy-mm-dd), then at least one machine.
 */
export function jobBlockers(input: JobCheckInput): JobProblem[] {
  const q = read(input);
  const out: JobProblem[] = [];
  if (isBlank(q.companyId)) {
    out.push({ key: "company", text: "ยังไม่ได้เลือกบริษัทลูกค้า", target: "customer" });
  }
  if (isBlank(q.customerId)) {
    out.push({ key: "contact", text: "ยังไม่ได้เลือกผู้ติดต่อ", target: "customer" });
  }
  if (typeof q.jobDate !== "string" || !isValidDateString(q.jobDate)) {
    out.push({ key: "jobDate", text: "ยังไม่ได้ใส่วันที่เข้าบริการ", target: "jobDate" });
  }
  if (!Array.isArray(q.machines) || q.machines.length === 0) {
    out.push({ key: "machines", text: "ยังไม่ได้เลือกเครื่อง", target: "machines" });
  }
  return out;
}

/**
 * Everything missing: the four blockers first, then each machine whose register row has no serial number (`serial:<equipmentId>`, aimed at that
 * machine's card, numbered from 1 as the paper numbers them), then the main contact with no phone (`contactPhone`, aimed at the customer).
 *
 * A machine with no usable id — missing, not a text, empty, or one an earlier machine already has — is keyed by its row number instead, `#<n>` (so
 * `serial:#3` for the third, target `machine:#3`), which keeps every key unique in one result.
 */
export function jobProblems(input: JobCheckInput): JobProblem[] {
  const q = read(input);
  const out: JobProblem[] = [...jobBlockers(input)];

  type Machine = JobCheckInput["machines"][number];
  const machines: unknown[] = Array.isArray(q.machines) ? q.machines : [];
  const seen = new Set<string>();
  machines.forEach((entry, idx) => {
    const n = idx + 1;
    // An entry that is not a machine is a machine with nothing filled in.
    const machine: Partial<Machine> = entry !== null && typeof entry === "object" ? (entry as Partial<Machine>) : {};
    const id = typeof machine.equipmentId === "string" && machine.equipmentId !== "" && !seen.has(machine.equipmentId) ? machine.equipmentId : `#${n}`;
    seen.add(id);
    if (isBlank(machine.serialNumber) && machine.serialNotExpected !== true) {
      out.push({
        key: `serial:${id}`,
        text: `เครื่องที่ ${n}: ไม่มีหมายเลขเครื่องในทะเบียน (แก้ได้ที่หน้าจัดการลูกค้า)`,
        target: `machine:${id}`,
      });
    }
  });

  const contact: unknown = q.mainContact;
  if (contact !== null && typeof contact === "object") {
    const { name, phone } = contact as Partial<NonNullable<JobCheckInput["mainContact"]>>;
    if (isBlank(phone)) {
      const who = typeof name === "string" && name.trim() !== "" ? name.trim() : "(ไม่มีชื่อ)";
      out.push({ key: "contactPhone", text: `ผู้ติดต่อ ${who}: ไม่มีเบอร์โทร (แก้ได้ที่หน้าจัดการลูกค้า)`, target: "customer" });
    }
  }

  return out;
}
