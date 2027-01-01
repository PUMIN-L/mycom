/**
 * The line "+ เพิ่มบันทึกวันนี้" prepares in the customer window: the note as
 * it is, then "• โทร (D/M/YY) " on its own line — today on Bangkok's calendar,
 * Christian year, no leading zeros, as the log is written by hand. The text
 * already there is never altered.
 */
import { bangkokParts } from "./dateFormat";

export function draftTodayCallLine(note: string, now: Date): string {
  const { year, month, day } = bangkokParts(now);
  const yy = String(year % 100).padStart(2, "0");
  const gap = note && !note.endsWith("\n") ? "\n" : "";
  return `${note}${gap}• โทร (${day}/${month + 1}/${yy}) `;
}
