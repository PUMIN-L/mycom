import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  toLocalDateString,
  bangkokDateAtHour,
  bangkokDateAtHourFromNow,
  bangkokCurrentMonth,
  isValidDateString,
  addMonthsToDateString,
  addDaysToDateString,
  daysBetweenDateStrings,
  daysUntil,
  formatDisplayDate,
  formatSlashDate,
  formatDisplayDateTime,
  displayDateTimeParts,
  THAI_SHORT_MONTHS,
} from '@/app/lib/dateFormat';
import * as dateFormatModule from '@/app/lib/dateFormat';

describe('toLocalDateString', () => {
  it('formats using local calendar getters, not toISOString', () => {
    // Midnight LOCAL time on Aug 5th. toISOString() on this same Date shifts
    // to Aug 4th for any timezone ahead of UTC (e.g. Asia/Bangkok, UTC+7) —
    // exactly the react-datepicker failure mode this helper exists to avoid.
    const d = new Date(2026, 7, 5, 0, 0, 0); // month is 0-indexed: 7 = August
    expect(toLocalDateString(d)).toBe('2026-08-05');
  });

  it('pads single-digit month and day', () => {
    const d = new Date(2026, 0, 5, 0, 0, 0); // Jan 5
    expect(toLocalDateString(d)).toBe('2026-01-05');
  });

  it('is stable across any time-of-day on the same local calendar day', () => {
    const morning = new Date(2026, 7, 5, 0, 0, 1);
    const night = new Date(2026, 7, 5, 23, 59, 59);
    expect(toLocalDateString(morning)).toBe(toLocalDateString(night));
  });
});

describe('isValidDateString', () => {
  it('accepts a well-formed calendar date', () => {
    expect(isValidDateString('2026-02-14')).toBe(true);
  });

  it('rejects garbage text', () => {
    expect(isValidDateString('not-a-date')).toBe(false);
  });

  it('rejects a value with the wrong shape even if partially numeric', () => {
    expect(isValidDateString('2026/02/14')).toBe(false);
    expect(isValidDateString('26-02-14')).toBe(false);
    expect(isValidDateString('2026-02-14T00:00:00')).toBe(false);
  });

  it('rejects an empty string', () => {
    expect(isValidDateString('')).toBe(false);
  });

  it('rejects a month/day out of any calendar\'s range', () => {
    expect(isValidDateString('2026-13-01')).toBe(false);
  });

  // new Date("2026-02-31T00:00:00") is 3 March, not Invalid Date — the day
  // has to be compared back or it slips through.
  it('rejects a day past the end of its month, which new Date() would roll over', () => {
    expect(isValidDateString('2026-02-31')).toBe(false);
    expect(isValidDateString('2026-02-29')).toBe(false); // 2026 is not a leap year
    expect(isValidDateString('2026-04-31')).toBe(false);
    expect(isValidDateString('2026-01-32')).toBe(false);
    expect(isValidDateString('2026-00-10')).toBe(false);
    expect(isValidDateString('2026-05-00')).toBe(false);
  });

  it('accepts the last day of every month, leap days included', () => {
    expect(isValidDateString('2028-02-29')).toBe(true);
    expect(isValidDateString('2000-02-29')).toBe(true);
    expect(isValidDateString('2026-02-28')).toBe(true);
    expect(isValidDateString('2026-04-30')).toBe(true);
    expect(isValidDateString('2026-12-31')).toBe(true);
  });

  it('gives the same answer in any timezone the code runs in', () => {
    const realTZ = process.env.TZ;
    try {
      for (const tz of ['UTC', 'Asia/Bangkok', 'America/New_York', 'Pacific/Kiritimati']) {
        process.env.TZ = tz;
        expect(isValidDateString('2026-03-08')).toBe(true); // US DST starts
        expect(isValidDateString('2026-02-31')).toBe(false);
      }
    } finally {
      if (realTZ === undefined) delete process.env.TZ;
      else process.env.TZ = realTZ;
    }
  });
});

describe('bangkokDateAtHour', () => {
  it('computes the UTC instant for 6 AM Bangkok on a given date, independent of local timezone', () => {
    // 06:00 +07:00 == 23:00 UTC the previous day. The computation must not
    // read any local Date getter/setter, so this holds no matter what
    // timezone the test runner itself is in.
    const d = bangkokDateAtHour('2026-08-05', 6);
    expect(d.toISOString()).toBe('2026-08-04T23:00:00.000Z');
  });

  it('handles an hour that keeps the same UTC calendar day (e.g. noon Bangkok)', () => {
    const d = bangkokDateAtHour('2026-08-05', 12);
    expect(d.toISOString()).toBe('2026-08-05T05:00:00.000Z');
  });
});

describe('bangkokDateAtHourFromNow', () => {
  afterEach(() => vi.useRealTimers());

  it('lands on the Bangkok calendar date N days out, at the given Bangkok hour', () => {
    // UTC 2026-08-04T19:00:00Z == Bangkok 2026-08-05 02:00. 3 days later in
    // Bangkok terms is 2026-08-08; 6 AM there is 2026-08-07T23:00:00Z.
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-04T19:00:00.000Z'));
    const d = bangkokDateAtHourFromNow(3, 6);
    expect(d.toISOString()).toBe('2026-08-07T23:00:00.000Z');
  });

  it('uses the Bangkok calendar date, not the server/runner UTC date, for "0 days from now"', () => {
    // Still Bangkok 2026-08-05 (02:00) even though UTC says Aug 4.
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-04T19:00:00.000Z'));
    const d = bangkokDateAtHourFromNow(0, 6);
    expect(d.toISOString()).toBe('2026-08-04T23:00:00.000Z'); // Aug 5 06:00 +07
  });
});

describe('bangkokCurrentMonth', () => {
  afterEach(() => vi.useRealTimers());

  it('returns the Bangkok calendar month, not the server UTC month, during the lag window', () => {
    // UTC 2026-08-31T19:00:00Z == Bangkok 2026-09-01 02:00 — a naive
    // server-UTC month would still say "2026-08".
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-31T19:00:00.000Z'));
    expect(bangkokCurrentMonth()).toBe('2026-09');
  });

  it('pads a single-digit month', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-15T04:00:00.000Z')); // Bangkok: Jan 15, 11:00
    expect(bangkokCurrentMonth()).toBe('2026-01');
  });
});

describe('addMonthsToDateString', () => {
  it('adds whole months within the same year', () => {
    expect(addMonthsToDateString('2026-01-15', 10)).toBe('2026-11-15');
  });

  it('rolls over into the next year', () => {
    expect(addMonthsToDateString('2026-06-01', 10)).toBe('2027-04-01');
  });

  // These pin the helper to MySQL's DATE_ADD(..., INTERVAL n MONTH), which the
  // alert queries filter with server-side while the alerts page displays this.
  // MySQL CLAMPS a day that does not exist in the target month to that month's
  // last day; plain Date.UTC(y, m + n, d) instead rolls the overflow into the
  // NEXT month, which is up to three days past what the SQL side computes for
  // the same row. These two must not drift apart.
  it('clamps to the last day when the target month is shorter (matches MySQL DATE_ADD)', () => {
    // MySQL: DATE_ADD('2026-01-31', INTERVAL 1 MONTH) = '2026-02-28'.
    // Date.UTC rollover would give '2026-03-03' — three days late.
    expect(addMonthsToDateString('2026-01-31', 1)).toBe('2026-02-28');
  });

  it('clamps the 10-month calibration offset the same way crmStore inverts it', () => {
    // crmStore.ts's CALIBRATION_WHERE documents exactly this case in the
    // comment explaining why its index-usable bound is widened by 3 days:
    // "31 Jan + 10 months = 30 Nov".
    expect(addMonthsToDateString('2026-01-31', 10)).toBe('2026-11-30');
  });

  it('clamps a leap day landing on a non-leap February', () => {
    // The one case that actually reached the alerts page: equipment calibrated
    // on 29 Feb, displayed with CALIBRATION_VALIDITY_MONTHS (12). MySQL gives
    // '2029-02-28'; rollover gave '2029-03-01', so the due date shown was a day
    // later than the date the SQL-driven search matched on.
    expect(addMonthsToDateString('2028-02-29', 12)).toBe('2029-02-28');
  });

  it('keeps a day that still exists in a leap-year February', () => {
    expect(addMonthsToDateString('2027-04-29', 10)).toBe('2028-02-29'); // 2028 is a leap year
  });

  it('leaves a day that exists in the target month untouched', () => {
    expect(addMonthsToDateString('2026-01-30', 1)).toBe('2026-02-28'); // clamped
    expect(addMonthsToDateString('2026-03-30', 1)).toBe('2026-04-30'); // not clamped
  });
});

describe('formatDisplayDateTime', () => {
  it('renders an ISO instant as Bangkok date and time, Thai short month, Christian year', () => {
    // 07:30 UTC = 14:30 in Bangkok (UTC+7).
    expect(formatDisplayDateTime('2026-09-24T07:30:00.000Z')).toBe('24 ก.ย. 2026 14:30');
  });

  it('rolls over to the next Bangkok day when UTC is still the day before', () => {
    // 20:15 UTC on the 23rd is 03:15 on the 24th in Bangkok — the day a
    // toISOString().slice(0, 10) would get wrong.
    expect(formatDisplayDateTime('2026-09-23T20:15:00.000Z')).toBe('24 ก.ย. 2026 03:15');
  });

  it('zero-pads the day, hours and minutes', () => {
    // "01 ม.ค.", not "1 ม.ค.": in a column, a one-digit day pushed the month,
    // year and time of that row out of line with a two-digit day's row.
    expect(formatDisplayDateTime('2026-01-01T00:05:00.000Z')).toBe('01 ม.ค. 2026 07:05');
    expect(formatDisplayDateTime('2026-09-05T13:25:00.000Z')).toBe('05 ก.ย. 2026 20:25');
  });

  it('rolls the Christian year over with the Bangkok new year (no Buddhist year anywhere)', () => {
    // 17:30 UTC on 31 Dec is 00:30 on 1 Jan in Bangkok.
    expect(formatDisplayDateTime('2026-12-31T17:30:00.000Z')).toBe('01 ม.ค. 2027 00:30');
    expect(formatDisplayDateTime('2026-12-22T00:30:00.000Z')).toBe('22 ธ.ค. 2026 07:30');
  });

  it('writes the Thai short month for each of the twelve months', () => {
    THAI_SHORT_MONTHS.forEach((name, i) => {
      const mm = String(i + 1).padStart(2, '0');
      expect(formatDisplayDateTime(`2026-${mm}-15T05:00:00.000Z`)).toBe(`15 ${name} 2026 12:00`);
    });
  });

  it('exposes the same parts for a table that lays them out itself', () => {
    expect(displayDateTimeParts('2026-09-05T13:25:00.000Z')).toEqual({
      day: '05',
      month: 'ก.ย.',
      year: '2026',
      time: '20:25',
    });
    expect(displayDateTimeParts(null)).toBeNull();
    expect(displayDateTimeParts('not-a-date')).toBeNull();
  });

  it('the parts split an instant on Bangkok\'s calendar and keep the Christian year', () => {
    // 17:00 UTC = 00:00 on the 22nd in Bangkok; one minute earlier is still the 21st.
    expect(displayDateTimeParts('2026-12-21T17:00:00.000Z')).toEqual({ day: '22', month: 'ธ.ค.', year: '2026', time: '00:00' });
    expect(displayDateTimeParts('2026-12-21T16:59:00.000Z')).toEqual({ day: '21', month: 'ธ.ค.', year: '2026', time: '23:59' });
    expect(displayDateTimeParts('2026-12-31T17:30:00.000Z')).toEqual({ day: '01', month: 'ม.ค.', year: '2027', time: '00:30' });
  });

  it('the parts name each of the twelve months in Thai', () => {
    THAI_SHORT_MONTHS.forEach((name, i) => {
      const mm = String(i + 1).padStart(2, '0');
      expect(displayDateTimeParts(`2026-${mm}-15T05:00:00.000Z`)?.month).toBe(name);
    });
  });

  it('returns "" for a missing or unparseable value, so the caller picks the placeholder', () => {
    expect(formatDisplayDateTime(null)).toBe('');
    expect(formatDisplayDateTime(undefined)).toBe('');
    expect(formatDisplayDateTime('')).toBe('');
    expect(formatDisplayDateTime('not-a-date')).toBe('');
  });
});

describe('formatDisplayDate', () => {
  it('renders a stored date as day / Thai short month / Christian year', () => {
    expect(formatDisplayDate('2026-06-12')).toBe('12 มิ.ย. 2026');
    expect(formatDisplayDate('2026-12-22')).toBe('22 ธ.ค. 2026');
  });

  it('drops the leading zero on single-digit days', () => {
    expect(formatDisplayDate('2026-01-05')).toBe('5 ม.ค. 2026');
  });

  it('handles both ends of the year', () => {
    expect(formatDisplayDate('2026-01-31')).toBe('31 ม.ค. 2026');
    expect(formatDisplayDate('2026-12-01')).toBe('1 ธ.ค. 2026');
  });

  it('has the right Thai short name for each of the twelve months', () => {
    expect(THAI_SHORT_MONTHS).toEqual([
      'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.',
      'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.',
    ]);
    THAI_SHORT_MONTHS.forEach((name, i) => {
      const mm = String(i + 1).padStart(2, '0');
      expect(formatDisplayDate(`2026-${mm}-15`)).toBe(`15 ${name} 2026`);
    });
  });

  it('keeps the Christian year — no Buddhist-era offset, whatever the year', () => {
    expect(formatDisplayDate('1999-12-31')).toBe('31 ธ.ค. 1999');
    expect(formatDisplayDate('2031-03-05')).toBe('5 มี.ค. 2031');
    expect(formatDisplayDate('2100-01-01')).toBe('1 ม.ค. 2100');
  });

  it('accepts a full timestamp and reads only the calendar day', () => {
    expect(formatDisplayDate('2026-06-12T00:00:00.000Z')).toBe('12 มิ.ย. 2026');
  });

  it("shows a stored instant on BANGKOK's calendar, not the UTC day", () => {
    // 20:00 UTC on the 7th is 03:00 on the 8th in Bangkok: the job was closed
    // on the 8th, which is the day the owner remembers.
    expect(formatDisplayDate('2026-09-07T20:00:00.000Z')).toBe('8 ก.ย. 2026');
    expect(formatDisplayDate('2026-09-07T16:59:59.999Z')).toBe('7 ก.ย. 2026');
    expect(formatDisplayDate('2026-09-07T17:00:00.000Z')).toBe('8 ก.ย. 2026');
    // An explicit offset is honoured too.
    expect(formatDisplayDate('2026-09-08T01:00:00+07:00')).toBe('8 ก.ย. 2026');
  });

  it("the new year starts in Bangkok first: an instant on 31 Dec UTC can already be 1 Jan", () => {
    expect(formatDisplayDate('2026-12-31T18:00:00Z')).toBe('1 ม.ค. 2027');
    expect(formatDisplayDate('2026-12-31T16:59:59.999Z')).toBe('31 ธ.ค. 2026');
    expect(formatDisplayDate('2026-12-31T17:00:00.000Z')).toBe('1 ม.ค. 2027');
  });

  it('leaves a plain date, and a date-time naming no zone, on its own day', () => {
    expect(formatDisplayDate('2026-09-07')).toBe('7 ก.ย. 2026');
    expect(formatDisplayDate('2026-09-07T23:30:00')).toBe('7 ก.ย. 2026');
  });

  it('returns an empty string for a missing value rather than "Invalid Date"', () => {
    expect(formatDisplayDate('')).toBe('');
    expect(formatDisplayDate(null)).toBe('');
    expect(formatDisplayDate(undefined)).toBe('');
  });

  it('passes an unparseable value straight through instead of mangling it', () => {
    // A stray value should look odd on screen, not erase the row's date.
    expect(formatDisplayDate('ไม่ระบุ')).toBe('ไม่ระบุ');
    expect(formatDisplayDate('2026-13-01')).toBe('2026-13-01');
    expect(formatDisplayDate('2026-00-10')).toBe('2026-00-10');
  });
});

// The old English formatter and the separate Thai Buddhist-year one are one
// helper now: every date a person reads is day + Thai short month + Christian
// year (owner's decision 2026-12-23).
describe('one people-facing date helper', () => {
  it('formatThaiDate, thaiDateTimeParts, BUDDHIST_ERA_OFFSET and DISPLAY_MONTHS are gone', () => {
    const exported = Object.keys(dateFormatModule);
    for (const gone of ['formatThaiDate', 'thaiDateTimeParts', 'BUDDHIST_ERA_OFFSET', 'DISPLAY_MONTHS']) {
      expect(exported).not.toContain(gone);
    }
  });

  it('never writes an English month or a Buddhist year', () => {
    const out = [
      formatDisplayDate('2026-12-22'),
      formatDisplayDateTime('2026-12-22T00:30:00.000Z'),
      Object.values(displayDateTimeParts('2026-12-22T00:30:00.000Z')!).join(' '),
    ].join(' ');
    expect(out).not.toMatch(/[A-Za-z]/);
    expect(out).not.toContain('2569');
  });
});

// ── Credit terms and ageing ────────────────────────────────────────────────
describe('addDaysToDateString', () => {
  it('adds a credit term and keeps the lexically-sortable shape', () => {
    expect(addDaysToDateString('2026-08-01', 30)).toBe('2026-08-31');
  });

  it('rolls over a month and a year boundary', () => {
    expect(addDaysToDateString('2026-08-15', 30)).toBe('2026-09-14');
    expect(addDaysToDateString('2026-12-20', 30)).toBe('2027-01-19');
  });

  it('handles a leap day without shifting a day', () => {
    expect(addDaysToDateString('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDaysToDateString('2028-02-28', 2)).toBe('2028-03-01');
  });

  it('a term of 0 (เงินสด) returns the same day', () => {
    expect(addDaysToDateString('2026-08-01', 0)).toBe('2026-08-01');
  });

  it('returns an unparseable input UNCHANGED rather than "NaN-NaN-NaN"', () => {
    // These values reach VARCHAR columns compared lexically — a malformed one
    // must look odd, never silently poison a range query.
    expect(addDaysToDateString('', 30)).toBe('');
    expect(addDaysToDateString('01/08/2026', 30)).toBe('01/08/2026');
  });
});

describe('daysBetweenDateStrings', () => {
  it('is positive when the second date is later, negative when earlier', () => {
    expect(daysBetweenDateStrings('2026-08-25', '2026-09-06')).toBe(12);
    expect(daysBetweenDateStrings('2026-09-09', '2026-09-06')).toBe(-3);
  });

  it('is 0 for the same day — money due today is not late today', () => {
    expect(daysBetweenDateStrings('2026-09-06', '2026-09-06')).toBe(0);
  });

  it('counts whole days across a year boundary', () => {
    expect(daysBetweenDateStrings('2026-12-31', '2027-01-01')).toBe(1);
  });

  it('returns null for a missing or malformed side, so a caller can render "-"', () => {
    expect(daysBetweenDateStrings(null, '2026-09-06')).toBeNull();
    expect(daysBetweenDateStrings('2026-09-06', undefined)).toBeNull();
    expect(daysBetweenDateStrings('not-a-date', '2026-09-06')).toBeNull();
  });
});

// Days left until a "YYYY-MM-DD" date, on Bangkok's calendar. The page used
// new Date(str) - Date.now(): str parses as UTC midnight (07:00 in Bangkok),
// so before 7 a.m. Bangkok time the due day itself read as "1 day left".
describe('daysUntil', () => {
  it('is 0 on the day itself, at any hour in Bangkok', () => {
    expect(daysUntil('2026-10-07', new Date('2026-10-06T17:30:00.000Z'))).toBe(0); // 00:30 Bangkok
    expect(daysUntil('2026-10-07', new Date('2026-10-06T23:59:00.000Z'))).toBe(0); // 06:59 Bangkok
    expect(daysUntil('2026-10-07', new Date('2026-10-07T16:59:00.000Z'))).toBe(0); // 23:59 Bangkok
  });

  it("counts forward and back from Bangkok's today", () => {
    const lateEvening = new Date('2026-10-06T16:00:00.000Z'); // 23:00 on the 6th in Bangkok
    expect(daysUntil('2026-10-07', lateEvening)).toBe(1);
    expect(daysUntil('2026-10-01', lateEvening)).toBe(-5);
    expect(daysUntil('2026-10-07T00:00:00.000Z', lateEvening)).toBe(1);
  });

  it('null for no date or not a date', () => {
    expect(daysUntil(null)).toBeNull();
    expect(daysUntil('')).toBeNull();
    expect(daysUntil('soon')).toBeNull();
  });
});

describe('bangkokDayOf', () => {
  it("is the Bangkok calendar day of an instant", async () => {
    const { bangkokDayOf } = await import('@/app/lib/dateFormat');
    expect(bangkokDayOf('2026-10-14T20:30:00.000Z')).toBe('2026-10-15');
    expect(bangkokDayOf('2026-10-14T10:00:00.000Z')).toBe('2026-10-14');
  });

  it('keeps a plain date, and a DATE column that arrived as midnight UTC, on its own day', async () => {
    const { bangkokDayOf } = await import('@/app/lib/dateFormat');
    expect(bangkokDayOf('2026-10-15')).toBe('2026-10-15');
    expect(bangkokDayOf('2026-10-15T00:00:00.000Z')).toBe('2026-10-15');
    // A date-time that names no zone is not an instant: it keeps its own day.
    expect(bangkokDayOf('2026-09-07T23:30:00')).toBe('2026-09-07');
  });

  it('is null when there is no date to read', async () => {
    const { bangkokDayOf } = await import('@/app/lib/dateFormat');
    for (const v of [null, undefined, '', 'ไม่ระบุ']) expect(bangkokDayOf(v)).toBeNull();
  });
});

describe("formatSlashDate", () => {
  it("writes a stored day as DD/MM/YYYY, the Christian year — a paper's date (07/12/2026, not the 7 ธ.ค. 2026 shape of the on-screen dates)", () => {
    expect(formatSlashDate("2026-12-07")).toBe("07/12/2026");
    expect(formatSlashDate("2027-01-06")).toBe("06/01/2027");
    expect(formatSlashDate("2026-11-30")).toBe("30/11/2026");
  });

  it("nothing in, nothing out", () => {
    expect(formatSlashDate("")).toBe("");
    expect(formatSlashDate(null)).toBe("");
    expect(formatSlashDate(undefined)).toBe("");
  });

  it("keeps the day of a timestamp on Bangkok's calendar, like the other display formats", () => {
    // 2026-12-06T18:30:00Z is already 7 December in Bangkok.
    expect(formatSlashDate("2026-12-06T18:30:00.000Z")).toBe("07/12/2026");
    expect(formatSlashDate("2026-12-07 08:00:00")).toBe("07/12/2026");
  });

  it("anything that is not a date comes back as it was, rather than an invalid date or an empty cell", () => {
    expect(formatSlashDate("soon")).toBe("soon");
    expect(formatSlashDate("2026-13-01")).toBe("2026-13-01");
  });
});
