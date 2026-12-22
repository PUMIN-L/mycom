/**
 * The days-left line on the warranty and calibration alert cards.
 *
 * The cards used to print `เหลือ ${daysLeft} วัน` for everything, which read
 * "เหลือ -3 วัน" for a warranty that had already ended (the server keeps sending
 * expired ones), "เหลือ 0 วัน" on the last day and "เหลือ  วัน" with no date.
 * `daysLeft` is the count on Bangkok's calendar (lib/dateFormat daysUntil):
 * 0 on the day itself, negative once past, null when there is no date.
 */

/** Warranty card: "เหลือ 5 วัน" / "หมดวันนี้" / "หมดมาแล้ว 3 วัน". */
export function warrantyDaysText(daysLeft: number | null): string {
  if (daysLeft === null) return "ไม่ระบุวันหมด";
  if (daysLeft > 0) return `เหลือ ${String(daysLeft)} วัน`;
  if (daysLeft === 0) return "หมดวันนี้";
  return `หมดมาแล้ว ${String(Math.abs(daysLeft))} วัน`;
}

/** Calibration card: "เหลือ 20 วัน" / "ครบกำหนดวันนี้" / "เลยมาแล้ว 5 วัน". */
export function calibrationDaysText(daysLeft: number | null): string {
  if (daysLeft === null) return "ไม่ระบุวันครบกำหนด";
  if (daysLeft > 0) return `เหลือ ${String(daysLeft)} วัน`;
  if (daysLeft === 0) return "ครบกำหนดวันนี้";
  return `เลยมาแล้ว ${String(Math.abs(daysLeft))} วัน`;
}
