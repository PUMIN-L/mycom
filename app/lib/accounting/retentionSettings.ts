import "server-only";
import { query } from "../db";
import { addDaysToDateString, bangkokDateString, formatDisplayDate, isValidDateString } from "../dateFormat";
import { getSetting, setSetting } from "../settingsStore";
import { writeAudit } from "./audit";
import { NOTICE_DAYS } from "./retentionRules";

// The pause switch of the 6-year delete (the owner, 2026-12-14: "หยุดลบอัตโนมัติ", behind the password like every other setting
// change). While it is on NOTHING is deleted and no notice is sent: the nightly job (sendRetentionNotices, runRetentionDeletes)
// reads it before anything else — and runRetentionDeletes again before each set. It lives in one `settings` row.
//
//   • An empty or missing row is "not paused". A JSON { at, by } is "paused, by this person, at this instant". ANY OTHER value is
//     paused too, with nobody named: a damaged setting must keep documents, never delete them.
//   • Switching back on first pushes every unused notice's day forward to today + 30 days, so nothing the owner was told about
//     goes the moment the switch is turned on — they get the 30 days again. Only THEN is the flag cleared, so a nightly run in
//     between still sees "paused".

/** The `settings` row that holds the switch. */
export const RETENTION_PAUSE_KEY = "acc_retention_paused";

export interface RetentionPause {
  paused: boolean;
  /** The instant it was paused (ISO), when known. */
  at: string | null;
  /** The username that paused it, when known. */
  by: string | null;
}

interface Actor {
  userId: string;
  username: string;
}

const NOT_PAUSED: RetentionPause = { paused: false, at: null, by: null };

/** Whether the owner has paused the automatic delete. A database error is not caught: the nightly job must not carry on blind. */
export async function getRetentionPause(): Promise<RetentionPause> {
  const raw = await getSetting(RETENTION_PAUSE_KEY);
  if (raw === null || raw === "") return { ...NOT_PAUSED };
  let at: string | null = null;
  let by: string | null = null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) {
      const fields = parsed as { at?: unknown; by?: unknown };
      if (typeof fields.at === "string") at = fields.at;
      if (typeof fields.by === "string") by = fields.by;
    }
  } catch {
    // Not JSON: a damaged value, which still means paused.
  }
  return { paused: true, at, by };
}

/**
 * Pauses or resumes the automatic delete (the password was already checked by the route). Pausing an already paused switch, or
 * resuming one that is not paused, changes nothing and writes nothing; otherwise one line goes to the audit log.
 * `today` ("YYYY-MM-DD", Bangkok) is for tests.
 */
export async function setRetentionPause(paused: boolean, actor: Actor, today: string = bangkokDateString(new Date())): Promise<RetentionPause> {
  const current = await getRetentionPause();
  if (current.paused === paused) return current;

  if (paused) {
    const at = new Date().toISOString();
    await setSetting(RETENTION_PAUSE_KEY, JSON.stringify({ at, by: actor.username }));
    await writeAudit(null, { ...actor, action: "settings.update", detail: "หยุดลบเอกสารบัญชีอัตโนมัติ (เก็บ 6 ปี)" });
    return { paused: true, at, by: actor.username };
  }

  if (!isValidDateString(today)) throw new Error(`วันที่ไม่ถูกต้อง: ${today}`);
  // First: nothing already told about may be deleted sooner than 30 days after the switch is turned back on.
  const earliest = addDaysToDateString(today, NOTICE_DAYS);
  await query("UPDATE acc_retention_notices SET deleteOn = ? WHERE deletedAt IS NULL AND deleteOn < ?", [earliest, earliest]);
  // Then the flag — in this order a nightly run in between still sees "paused".
  await setSetting(RETENTION_PAUSE_KEY, "");
  await writeAudit(null, {
    ...actor,
    action: "settings.update",
    detail: `เปิดลบเอกสารบัญชีอัตโนมัติอีกครั้ง — ชุดที่แจ้งไว้แล้วจะลบได้ไม่ก่อนวันที่ ${formatDisplayDate(earliest)}`,
  });
  return { ...NOT_PAUSED };
}
