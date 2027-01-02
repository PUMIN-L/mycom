// "งานที่ทำ" of one machine on a job sheet (ใบบันทึกงานบริการ, v73): what the office may type before issuing. The limits and how a typed text is
// read, in ONE place for the page, the API and the store. Pure — used by the client and the server. Blank means the paper's cell stays empty and
// the technician writes in it by hand.

export const WORK_NOTE_MAX_CHARS = 500;
export const WORK_NOTE_MAX_LINES = 10;

/** As it is stored, counted and printed: line breaks are LF, the ends trimmed, the inner line breaks kept. Anything but a text is "". */
export function normalizeWorkNote(value: unknown): string {
  return typeof value === "string" ? value.replace(/\r\n?/g, "\n").trim() : "";
}

/** The note of one machine in a map that came from outside: OWN keys only, so an id such as "constructor" is harmless. */
export function ownWorkNote(notes: Record<string, unknown> | undefined, equipmentId: string): unknown {
  return notes && Object.prototype.hasOwnProperty.call(notes, equipmentId) ? notes[equipmentId] : "";
}

/** The Thai refusal of a note that is too long, naming the machine by its number on the sheet — or null. Nothing is ever cut to fit. */
export function workNoteProblem(value: unknown, machineNo: number): string | null {
  const note = normalizeWorkNote(value);
  if (note.length > WORK_NOTE_MAX_CHARS) return `เครื่องที่ ${machineNo}: งานที่ทำต้องไม่เกิน ${WORK_NOTE_MAX_CHARS} ตัวอักษร`;
  if (note.split("\n").length > WORK_NOTE_MAX_LINES) return `เครื่องที่ ${machineNo}: งานที่ทำต้องไม่เกิน ${WORK_NOTE_MAX_LINES} บรรทัด`;
  return null;
}
