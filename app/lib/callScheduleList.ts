/**
 * The order of the customer window's call appointments, and which of them show
 * before "ดูนัดที่ผ่านมาอีก N นัด": every pending one, earliest first (so the
 * overdue are on top), then the finished and cancelled, newest first, only as
 * far as `CALL_ROWS` rows. Old calls must not push บันทึกลูกค้า, which is
 * below, off the screen.
 */
import type { ServiceSchedule } from "./types";

export const CALL_ROWS = 3;

/** A pending call whose day has passed. `today` is "YYYY-MM-DD", like `date`. */
export function isOverdueCall(status: string, date: string, today: string): boolean {
  return status === "pending" && date < today;
}

export function splitCallSchedules<T extends Pick<ServiceSchedule, "status" | "scheduledDate">>(
  schedules: readonly T[]
): { shown: T[]; hidden: T[] } {
  // "YYYY-MM-DD" sorts as text. `filter` copies, and `sort` is stable.
  const byDate = (a: T, b: T) => String(a.scheduledDate).localeCompare(String(b.scheduledDate));
  const pending = schedules.filter((s) => s.status === "pending").sort(byDate);
  const others = schedules.filter((s) => s.status !== "pending").sort((a, b) => byDate(b, a));
  const room = Math.max(0, CALL_ROWS - pending.length);
  return { shown: [...pending, ...others.slice(0, room)], hidden: others.slice(room) };
}
