// The job sheet (ใบบันทึกงานบริการ) as its paper prints it (step C.2) — pure, so every rule of ARCHITECTURE §13 is pinned by a unit test
// instead of being read off a rendered page. `JobSheetPaper.tsx` hands these parts to the shared SheetPaper; this file only decides WHAT is
// printed, never how it is drawn. The pattern is the quotation's (`quotation/quotePaper.ts`).
//
// The sheet is a piece of paper the technician fills in BY HAND, on site: the งานที่ทำ column of the machine table is EMPTY (and tall) unless the
// office typed something for that machine before issuing (v73) — the PDF of a CLOSED sheet (useFinishedJobPdf) hands the work recorded on
// closing in the same field —, the
// handwriting area is RULED, a blank technician is a LINE to write on, the serial number is the machine row's own (it is never typed on the
// sheet), and the foot has ONE signature block — the customer's (the technician's block was removed on purpose, 2026-09). The number shows
// only once it is minted. Nothing is in English (the owner dropped "SERVICE REPORT" and the English company name, 2026-12-17).
import type { SheetPaperJump, SheetPaperRow, SheetPaperRuledNote, SheetPaperSignature, SheetPaperTable } from "../accounting/SheetPaper";
import type { SellerProfile } from "../lib/accounting/types";
import { formatSlashDate, isValidDateString } from "../lib/dateFormat";
import { normalizeWorkNote } from "../lib/serviceJobNote";
import { withKhun } from "../lib/personName";
import { COMPANY } from "../quotation/quoteCompany";
import { formatPhone } from "../quotation/formatPhone";

// How many ruled 8.5mm lines the general description area carries.
//
// IT ADAPTS TO THE MACHINE COUNT, AND THAT IS THE WHOLE POINT. A fixed six
// lines was six lines whether the sheet listed one machine or eight: the
// one-machine sheet — the commonest one — then printed six lines and left
// roughly a THIRD OF THE A4 PAGE blank below the signatures, i.e. paper the
// technician is carrying and cannot write on, which is precisely the failure
// this document exists to avoid ("แค่เว้นช่องไว้ให้ช่างไปเขียนเองหน้างาน").
//
// So the note area takes back what the machine table does not use: a machine
// row costs about 20mm of page, a ruled line 8.5mm, hence ~2 lines returned per
// machine dropped. Bounded at both ends — never fewer than 3 (a note area
// smaller than that is decoration), never more than 12 (a nearly empty sheet
// must not print a page of stripes, and the signature block has to stay on the
// same page as the table).
//
// That is the MINIMUM: the count the paginator reserves under the machine table. The paper then goes further — on the CLOSING sheet the ruled
// area grows into whatever room is left above the signature, up to MAX_DESCRIPTION_LINES (`ruledNote.fillTo`; SheetPaper draws it), so a closing
// sheet that carries one machine and a lot of white is not paper the technician cannot write on. The shared SheetPaper MEASURES the sheet and
// deals the parts over A4 pages, so the page-break rule follows this automatically.
export const MIN_DESCRIPTION_LINES = 3;
export const MAX_DESCRIPTION_LINES = 12;
export function descriptionLines(machineCount: number): number {
  const forMachines = MAX_DESCRIPTION_LINES - 2 * Math.max(0, machineCount - 1);
  return Math.min(MAX_DESCRIPTION_LINES, Math.max(MIN_DESCRIPTION_LINES, forMachines));
}

// A typed "งานที่ทำ" makes its row taller than the 17mm it always was, and the rows, the reserved ruled lines and the signature must still fit
// one A4. So the reserved MINIMUM gives way: a note's printed lines are estimated (its own breaks plus wrapping at the column's width), what goes
// beyond the lines 17mm holds is added up, and one 8.5mm ruled line is given back per 1.6 of those text lines. The area still grows by `fillTo`.
const NOTE_CHARS_PER_LINE = 38;
const NOTE_LINES_IN_ROW = 3;
const NOTE_LINES_PER_RULED_LINE = 1.6;

function reservedLines(machines: JobSheetInput["machines"]): number {
  let extra = 0;
  for (const m of machines) {
    const note = normalizeWorkNote(m.workNote);
    if (!note) continue;
    const printed = note.split("\n").reduce((n, line) => n + Math.max(1, Math.ceil(line.length / NOTE_CHARS_PER_LINE)), 0);
    extra += Math.max(0, printed - NOTE_LINES_IN_ROW);
  }
  return Math.max(MIN_DESCRIPTION_LINES, descriptionLines(machines.length) - Math.ceil(extra / NOTE_LINES_PER_RULED_LINE));
}

/** What the paper is made of: the sheet's own data and our address / phone (the page's company profile from /settings). */
export interface JobSheetInput {
  /** The number the server minted — "" until the sheet is saved. */
  jobNo: string;
  /** yyyy-mm-dd, or "". */
  jobDate: string;
  /** May be "" — the technician is written by hand then. */
  technicianName: string;
  companyName: string;
  contacts: { name: string; phone: string }[];
  /**
   * `serialNumber` is read off the machine's own row; the sheet never types one. `equipmentId` (OPTIONAL — the page passes it) is the machine's
   * registry id: it is never printed, it only tells a click on the machine's row which card of the form to go to (`jobSheetJump`).
   */
  machines: { productName: string; serialNumber: string; equipmentId?: string; workNote?: string }[];
  /** Our address and phone, as /settings holds them (the page passes its `profile`). */
  profile: { address: string; phone: string };
  status: "issued" | "completed" | "cancelled";
}

export interface JobSheetParts {
  title: string;
  /** The ruled box under the title. */
  details: SheetPaperRow[];
  /** Our block. */
  seller: SellerProfile;
  /** The customer's block. */
  buyer: { name: string; address: string; taxId: string; branch: string; linesAfterName?: string[] };
  /** The machine table (the งานที่ทำ column is empty unless the office typed something). */
  table: SheetPaperTable;
  /** The handwriting area, ruled: at least `descriptionLines(machines)` lines (fewer for long typed notes), and on the closing sheet up to `MAX_DESCRIPTION_LINES` when the room is there. */
  ruledNote: SheetPaperRuledNote;
  /** ONE block — the customer's. */
  signatures: readonly [SheetPaperSignature];
  /** A cancelled sheet carries the "ยกเลิก" stamp. */
  voided: boolean;
}

/** What the number's row says on screen before the sheet is saved — the page saves before it prints or downloads, so a printed sheet always has its number. */
const NUMBER_PLACEHOLDER = "— ออกเลขที่เมื่อบันทึก —";

/** The head office's branch code — the paper prints "(สำนักงานใหญ่)" after our name. */
const HEAD_OFFICE = "00000";

/** The line of the table when no machine has been picked yet. */
const NO_MACHINE = "— ยังไม่ได้เลือกเครื่อง —";

/** Our address with the white space inside each line tidied (runs of blanks, non-breaking ones too → one space, each line trimmed, empty lines dropped) and its line breaks kept. */
function tidyAddress(address: string): string {
  return address
    .split(/\r\n|\r|\n/)
    .map((line) => line.replace(/[ \t\u00a0]+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
}

export function jobSheetParts(input: JobSheetInput): JobSheetParts {
  const { jobNo, jobDate, technicianName, companyName, contacts, machines, profile, status } = input;

  // ── The ruled box. The date and the technician are `blank`: left empty, each prints as a LINE to write on (§13 — never an empty gap).
  const date = jobDate.trim();
  const details: SheetPaperRow[] = [
    { label: "เลขที่", value: jobNo.trim() || NUMBER_PLACEHOLDER },
    { label: "วันที่เข้าบริการ", value: isValidDateString(date) ? formatSlashDate(date) : "", blank: true },
    { label: "ช่างผู้ปฏิบัติงาน", value: technicianName.trim(), blank: true },
  ];

  // ── Our block: the fixed name and tax id; the address and phone are the settings' (the admin edits them).
  const seller: SellerProfile = {
    name: COMPANY.name,
    address: tidyAddress(profile.address),
    taxId: COMPANY.taxId,
    branchCode: HEAD_OFFICE,
    phone: formatPhone(profile.phone.trim()),
    email: "",
  };

  // ── The customer's block: the company, then ONE "ผู้ติดต่อ …" line per contact (a contact's name is PRINTED with คุณ in front — display
  // only). A contact with no name has no line, even with a phone.
  const contactLines = contacts
    .filter((c) => c.name.trim() !== "")
    .map((c) => {
      const phone = formatPhone(c.phone.trim());
      return `ผู้ติดต่อ ${withKhun(c.name)}${phone ? ` โทร. ${phone}` : ""}`;
    });
  const buyer: JobSheetParts["buyer"] = {
    name: companyName,
    address: "",
    taxId: "",
    branch: "",
    ...(contactLines.length > 0 ? { linesAfterName: contactLines } : {}),
  };

  // ── The machine table. The last cell of a machine's row is what the office typed, or EMPTY — then the technician writes the work in it by hand.
  const table: SheetPaperTable = {
    className: "bn-docs bn-job",
    columns: [
      { label: "ลำดับ", width: 8, headAlign: "center", cellAlign: "center" },
      { label: "ชื่อเครื่อง", width: 37, headAlign: "left", cellAlign: "left" },
      { label: "หมายเลขเครื่อง", width: 20, headAlign: "center", cellAlign: "center" },
      { label: "งานที่ทำ", width: 35, headAlign: "left", cellAlign: "left" },
    ],
    rows:
      machines.length > 0
        ? machines.map((m, i) => ({
            key: `m${i}`,
            cells: [String(i + 1), m.productName.trim() || "-", m.serialNumber.trim() || "-", normalizeWorkNote(m.workNote)],
            ruleAfter: true,
          }))
        : [{ key: "none", cells: ["", NO_MACHINE, "", ""], ruleAfter: true }],
  };

  return {
    title: "ใบบันทึกงานบริการ",
    details,
    seller,
    buyer,
    table,
    // `lines` is the least (what is reserved, and what the measuring copy draws); the closing sheet grows it into the room left, up to `fillTo`.
    ruledNote: { label: "รายละเอียดงานที่ทำ / หมายเหตุ", lines: reservedLines(machines), fillTo: MAX_DESCRIPTION_LINES },
    // ONE block: the customer who received the service signs (and dates) by hand.
    signatures: [{ party: companyName ? `ในนาม ${companyName}` : "", role: "ผู้รับบริการ" }],
    voided: status === "cancelled",
  };
}

/**
 * Where a click on each part of the paper leads (step S.1; the `jump` of SheetPaper — the quotation's and the purchase order's editors do the same,
 * `quotePaperJump` / `poPaperJump`). Pure. The targets are the page's `jumpTo` vocabulary:
 *  · the customer's block → "customer" (the company box, or the contact box once the company is chosen);
 *  · the rows of the ruled box, by their place in `details` → "jobNo", "jobDate", "technician";
 *  · the machine table's head → "machines" (the add-machine dropdown), and each machine's row (its key `m<i>`, as `jobSheetParts` gives it) →
 *    `machine:<equipmentId>` (that machine's card); a machine with no `equipmentId` and the row that says no machine is picked → "machines";
 *  · the signature block → "customer" — the customer is who signs;
 *  · NOTHING on the ruled handwriting area or the logo: they are for the technician's pen and the owner's logo, not for a field.
 */
export function jobSheetJump(input: Pick<JobSheetInput, "machines">): SheetPaperJump {
  const { machines } = input;
  const tableRows: Record<string, string> = {};
  if (machines.length === 0) {
    tableRows.none = "machines";
  } else {
    machines.forEach((m, i) => {
      tableRows[`m${i}`] = typeof m.equipmentId === "string" && m.equipmentId !== "" ? `machine:${m.equipmentId}` : "machines";
    });
  }
  return {
    buyer: "customer",
    // One entry per row of the ruled box (`details` in jobSheetParts): the number, the date, the technician.
    details: ["jobNo", "jobDate", "technician"],
    tableHead: "machines",
    tableRows,
    signatures: ["customer"],
  };
}
