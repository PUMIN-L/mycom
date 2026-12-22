/**
 * Date -> "YYYY-MM-DD" using the LOCAL calendar day, not toISOString() (which
 * converts to UTC first). react-datepicker hands back "midnight local time"
 * for a freshly-picked date; toISOString() on that shifts it to the previous
 * day for any timezone ahead of UTC (e.g. Asia/Bangkok, UTC+7) between
 * midnight and the offset boundary. Client-side "today" markers have the same
 * failure mode. Use this wherever a Date needs to become a calendar-day
 * string on the client.
 */
export function toLocalDateString(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

const DISPLAY_MONTHS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

/**
 * "2026-06-12" -> "12 Jun 2026", for dates the user READS (appointments,
 * warranty dates). Stored values stay "YYYY-MM-DD" — that shape is what the
 * VARCHAR date columns sort lexically on, so this is display-only.
 *
 * Anything unparseable is returned unchanged rather than becoming
 * "Invalid Date": a stray value should look odd, not erase the row's date.
 */
export function formatDisplayDate(value?: string | null): string {
  if (!value) return "";
  const raw = String(value).trim();
  // A full timestamp is shown on BANGKOK's calendar: its first ten
  // characters are the UTC day, which is still yesterday here until 07:00.
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(INSTANT.test(raw) ? (bangkokDayOf(raw) ?? raw) : raw);
  if (!m) return raw;
  const monthIndex = Number(m[2]) - 1;
  if (monthIndex < 0 || monthIndex > 11) return raw;
  return `${Number(m[3])} ${DISPLAY_MONTHS[monthIndex]} ${m[1]}`;
}

/**
 * "2026-12-07" -> "07/12/2026": day/month/Christian year, what a printed
 * accounting paper writes (the owner's sample — not "7 Dec 2026", not a
 * Buddhist year). Display-only, like formatDisplayDate: a timestamp is read on
 * Bangkok's calendar, nothing gives "", and a value that is not a date comes
 * back unchanged rather than as "Invalid Date".
 */
export function formatSlashDate(value?: string | null): string {
  if (!value) return "";
  const raw = String(value).trim();
  const day = bangkokDayOf(raw) ?? raw;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(day);
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) return raw;
  return `${m[3]}/${m[2]}/${m[1]}`;
}

export interface DisplayDateTimeParts {
  /** Zero-padded ("05"), so a column of these lines up. */
  day: string;
  month: string;
  year: string;
  /** "HH:MM", 24-hour. */
  time: string;
}

/**
 * An ISO-8601 instant split into the Asia/Bangkok parts formatDisplayDateTime
 * prints, whatever timezone the viewer's device is set to — for a table that
 * lays the parts out itself to keep rows aligned. null for a missing or
 * unparseable value.
 */
export function displayDateTimeParts(value?: string | null): DisplayDateTimeParts | null {
  if (!value) return null;
  const t = Date.parse(String(value));
  if (isNaN(t)) return null;
  const shifted = new Date(t + BANGKOK_OFFSET_HOURS * 60 * 60 * 1000);
  return {
    day: String(shifted.getUTCDate()).padStart(2, "0"),
    month: DISPLAY_MONTHS[shifted.getUTCMonth()],
    year: String(shifted.getUTCFullYear()),
    time: `${String(shifted.getUTCHours()).padStart(2, "0")}:${String(shifted.getUTCMinutes()).padStart(2, "0")}`,
  };
}

/**
 * An ISO-8601 instant -> "24 Sep 2026 14:30" in Asia/Bangkok time — for
 * timestamps the user reads (e.g. when a customer's note was last updated).
 * Stored values stay ISO UTC. The day is zero-padded ("05 Sep") so that one-
 * and two-digit days are the same width in a column.
 *
 * Returns "" for a missing or unparseable value, so the caller decides what an
 * absent timestamp looks like.
 */
export function formatDisplayDateTime(value?: string | null): string {
  const p = displayDateTimeParts(value);
  return p ? `${p.day} ${p.month} ${p.year} ${p.time}` : "";
}

const THAI_SHORT_MONTHS = [
  "ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.",
  "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค.",
];

/** The Thai Buddhist era (พ.ศ.) runs 543 years ahead of the Christian one. */
const BUDDHIST_ERA_OFFSET = 543;

/**
 * "2026-12-22" -> "22 ธ.ค. 2569": day, Thai short month, Buddhist year — for the
 * lists a Thai admin reads on screen (the /customers tables). SCREENS ONLY: the
 * English formatDisplayDate stays what Excel exports, e-mails, error messages
 * and a printed paper use, so those keep writing what they always wrote.
 *
 * The same input rules as formatDisplayDate: a timestamp is read on Bangkok's
 * calendar, nothing gives "", and a value that is not a date (or has a month
 * that does not exist) comes back unchanged rather than as "Invalid Date".
 */
export function formatThaiDate(value?: string | null): string {
  if (!value) return "";
  const raw = String(value).trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(INSTANT.test(raw) ? (bangkokDayOf(raw) ?? raw) : raw);
  if (!m) return raw;
  const monthIndex = Number(m[2]) - 1;
  if (monthIndex < 0 || monthIndex > 11) return raw;
  return `${Number(m[3])} ${THAI_SHORT_MONTHS[monthIndex]} ${Number(m[1]) + BUDDHIST_ERA_OFFSET}`;
}

/**
 * displayDateTimeParts with the Thai short month and the Buddhist year ("22",
 * "ธ.ค.", "2569", "07:30"), for a table that lays the parts out itself. The
 * Bangkok shift is displayDateTimeParts' own (the day is zero-padded the same
 * way, so a column lines up); null for a missing or unparseable value.
 */
export function thaiDateTimeParts(value?: string | null): DisplayDateTimeParts | null {
  const p = displayDateTimeParts(value);
  if (!p) return null;
  return {
    ...p,
    month: THAI_SHORT_MONTHS[DISPLAY_MONTHS.indexOf(p.month)],
    year: String(Number(p.year) + BUDDHIST_ERA_OFFSET),
  };
}

/**
 * True for a "YYYY-MM-DD" string naming a day that exists. Several date
 * columns (warranty/schedule dates) are plain VARCHAR compared and sorted
 * LEXICALLY in SQL — that only sorts chronologically if every stored value is
 * actually in this shape, so any input crossing into one of those columns
 * must be checked with this before being trusted.
 *
 * "2026-02-31" is refused, not just "2026-13-01": `new Date()` does not fail on
 * a day past the end of the month, it rolls over into the next one, so the
 * parsed day is compared back. A DATE column (sales, expenses) rejects such a
 * value outright, and in a VARCHAR one it is a date nobody can pick again.
 */
export function isValidDateString(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const parsed = new Date(Date.UTC(y, m - 1, d));
  return parsed.getUTCFullYear() === y && parsed.getUTCMonth() === m - 1 && parsed.getUTCDate() === d;
}

// Bangkok is UTC+7 year-round (no DST), so a fixed offset is exact. Use these
// wherever a client-side feature (e.g. "snooze until 6 AM") must land on the
// same wall-clock Bangkok time regardless of what timezone the ADMIN'S OWN
// device happens to be set to — `d.setHours(6, 0, 0, 0)` uses the browser's
// local timezone, which silently produces the wrong instant (sometimes even
// the wrong calendar day) for anyone not physically in UTC+7.
const BANGKOK_OFFSET_HOURS = 7;

/** The Y/M/D that `date` falls on in Bangkok, independent of local timezone. */
export function bangkokParts(date: Date): { year: number; month: number; day: number } {
  const shifted = new Date(date.getTime() + BANGKOK_OFFSET_HOURS * 60 * 60 * 1000);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth(), // 0-indexed
    day: shifted.getUTCDate(),
  };
}

/**
 * `date` as a "YYYY-MM-DD" Bangkok calendar-day string — for server code
 * (Vercel's clock is UTC) comparing against VARCHAR date columns that are
 * stored/compared as plain Bangkok-local date strings (warranty/schedule
 * dates, dashboard "today" cutoffs). Using `date.toISOString()` or local
 * getters directly here would pick the wrong Bangkok day for up to 7 hours
 * around UTC midnight.
 */
/** An ISO-8601 INSTANT: a date-time that says which zone it is in. */
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/i;

/**
 * The Bangkok calendar day ("YYYY-MM-DD") of a stored value. An ISO INSTANT
 * (createdAt, completedAt — "…Z" or "…+07:00") is converted: its own first
 * ten characters are the UTC day, which is the day before here until 07:00.
 * A plain date ("2026-10-15"), or a date-time that names no zone, keeps its
 * own day. A DATE column that arrives as midnight UTC lands on the same day.
 * null when there is no date to read.
 */
export function bangkokDayOf(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const raw = String(value).trim();
  if (INSTANT.test(raw)) {
    const t = Date.parse(raw);
    if (!Number.isNaN(t)) return bangkokDateString(new Date(t));
  }
  const m = /^\d{4}-\d{2}-\d{2}/.exec(raw);
  return m ? m[0] : null;
}

export function bangkokDateString(date: Date): string {
  const { year, month, day } = bangkokParts(date);
  return `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/**
 * UTC instant for `hour`:00 Bangkok time on the given "YYYY-MM-DD" calendar
 * date (e.g. from an `<input type="date">`) — independent of the caller's own
 * local timezone.
 */
export function bangkokDateAtHour(dateStr: string, hour: number): Date {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, hour - BANGKOK_OFFSET_HOURS, 0, 0, 0));
}

/**
 * UTC instant for `hour`:00 Bangkok time, `daysFromNow` days after the
 * current Bangkok calendar date.
 */
export function bangkokDateAtHourFromNow(daysFromNow: number, hour: number): Date {
  const { year, month, day } = bangkokParts(new Date());
  return new Date(Date.UTC(year, month, day + daysFromNow, hour - BANGKOK_OFFSET_HOURS, 0, 0, 0));
}

/** The current calendar month ("YYYY-MM") in Bangkok — used server-side to
 * default "which month" for monthly-recurring generation without the
 * server's UTC clock potentially naming the wrong month in the last few
 * hours of the last day of a Bangkok month. */
export function bangkokCurrentMonth(): string {
  const { year, month } = bangkokParts(new Date());
  return `${year}-${String(month + 1).padStart(2, "0")}`;
}

/**
 * `dateStr` ("YYYY-MM-DD") shifted forward by `days` days — for credit terms
 * ("ครบกำหนด = วันที่เอกสาร + เครดิต N วัน"). UTC internally so the result never
 * shifts by a day from the caller's own timezone, and the output keeps the
 * "YYYY-MM-DD" shape those VARCHAR date columns are compared lexically on.
 *
 * An unparseable input is returned unchanged rather than becoming "NaN-NaN-NaN":
 * a stray value must look odd, not silently poison a range query.
 */
export function addDaysToDateString(dateStr: string, days: number): string {
  if (!isValidDateString(String(dateStr ?? "").trim())) return dateStr;
  const [y, m, d] = dateStr.split("-").map(Number);
  const shifted = new Date(Date.UTC(y, m - 1, d + Math.trunc(days)));
  const yyyy = shifted.getUTCFullYear();
  const mm = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(shifted.getUTCDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Whole calendar days from `from` to `to`, both "YYYY-MM-DD" — positive when
 * `to` is later. Used for "เกินกำหนด N วัน" and for the ageing buckets, where
 * both ends are already Bangkok calendar dates, so plain UTC midnights give the
 * exact day difference with no DST or offset to reason about.
 *
 * Returns null when either side is not a valid date string, so a caller can
 * render "-" instead of a number computed from garbage.
 */
export function daysBetweenDateStrings(
  from: string | null | undefined,
  to: string | null | undefined
): number | null {
  const a = String(from ?? "").trim();
  const b = String(to ?? "").trim();
  if (!isValidDateString(a) || !isValidDateString(b)) return null;
  const [ay, am, ad] = a.split("-").map(Number);
  const [by, bm, bd] = b.split("-").map(Number);
  const diff = Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad);
  return Math.round(diff / 86400000);
}

/**
 * Whole days from TODAY IN BANGKOK to `dateStr` ("YYYY-MM-DD", or a datetime
 * whose first 10 characters are one): 0 on the day itself, negative once past.
 * null when it is not a date.
 *
 * `new Date("2026-10-07").getTime() - Date.now()` is the trap this replaces:
 * the string parses as UTC midnight — 07:00 in Bangkok — so between midnight
 * and 7 a.m. Bangkok time the count was one day too high ("1 day left" on the
 * due day itself), and the server-side alerts, which use Bangkok's calendar,
 * disagreed with what the page printed.
 */
export function daysUntil(dateStr: string | null | undefined, now: Date = new Date()): number | null {
  if (!dateStr) return null;
  return daysBetweenDateStrings(bangkokDateString(now), String(dateStr).trim().slice(0, 10));
}

/**
 * `dateStr` ("YYYY-MM-DD") shifted forward by `months` calendar months — for
 * "N months after X" reminders (e.g. calibration due 10 months after the last
 * calibration date). Uses UTC internally so the result never shifts by a day
 * from the caller's own timezone.
 *
 * A day that does not exist in the target month is CLAMPED to that month's
 * last day (Jan 31 + 1 month = Feb 28), which is what MySQL's
 * DATE_ADD(..., INTERVAL n MONTH) does. The two must agree: the alert queries
 * filter with DATE_ADD server-side while callers display this.
 *
 * Plain `Date.UTC(y, m + months, d)` does NOT do this — it rolls the overflow
 * into the following month (Jan 31 + 1 = Mar 3), which is three days past what
 * the SQL side computes for the same input. crmStore.ts's calibration query
 * already documents the clamping behaviour it has to invert ("31 Jan + 10
 * months = 30 Nov"); this function is the display side of that same rule.
 */
export function addMonthsToDateString(dateStr: string, months: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  // Day 0 of the month AFTER the target month is the target month's last day.
  const lastDayOfTarget = new Date(Date.UTC(y, m - 1 + months + 1, 0)).getUTCDate();
  const shifted = new Date(Date.UTC(y, m - 1 + months, Math.min(d, lastDayOfTarget)));
  const yyyy = shifted.getUTCFullYear();
  const mm = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(shifted.getUTCDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}
