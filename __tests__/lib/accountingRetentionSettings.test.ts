// @vitest-environment node
/**
 * The pause switch of the 6-year delete (lib/accounting/retentionSettings.ts, Q7.4a): "หยุดลบอัตโนมัติ". While it is on,
 * NOTHING is deleted and no notice is sent (the nightly job reads it first — see the notice and delete tests). It is kept in
 * one `settings` row. A value that cannot be understood counts as PAUSED: a damaged setting keeps documents, it never
 * deletes them. Turning the switch back on first pushes every unused notice's day forward, so nothing the owner was told about
 * goes the moment it is switched on; the flag is cleared only AFTER that.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/app/lib/db", () => ({ query: vi.fn(), withTransaction: vi.fn() }));
import { query } from "@/app/lib/db";
vi.mock("@/app/lib/settingsStore", () => ({ getSetting: vi.fn(), setSetting: vi.fn() }));
import { getSetting, setSetting } from "@/app/lib/settingsStore";
vi.mock("@/app/lib/accounting/audit", () => ({ writeAudit: vi.fn(async () => {}) }));
import { writeAudit } from "@/app/lib/accounting/audit";

import { addDaysToDateString, formatDisplayDate } from "@/app/lib/dateFormat";
import { NOTICE_DAYS } from "@/app/lib/accounting/retentionRules";
import { getRetentionPause, RETENTION_PAUSE_KEY, setRetentionPause } from "@/app/lib/accounting/retentionSettings";

const ACTOR = { userId: "admin-001", username: "admin" };
const TODAY = "2032-12-02";
const PUSHED_TO = "2033-01-01"; // 2032-12-02 + 30 days

let events: string[];

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getSetting).mockReset();
  vi.mocked(setSetting).mockReset();
  vi.mocked(query).mockReset();
  vi.mocked(writeAudit).mockReset();
  events = [];
  vi.mocked(getSetting).mockResolvedValue(null);
  vi.mocked(query).mockImplementation((async (sql: string) => {
    events.push(`query:${String(sql).replace(/\s+/g, " ").trim().split(" ")[0]}`);
    return [{ affectedRows: 2 }, []];
  }) as never);
  vi.mocked(setSetting).mockImplementation(async (_name: string, value: string) => {
    events.push(`setSetting:${value === "" ? "(empty)" : "value"}`);
  });
  vi.mocked(writeAudit).mockImplementation(async () => {
    events.push("audit");
  });
});

describe("the setting", () => {
  it("is kept under acc_retention_paused", () => {
    expect(RETENTION_PAUSE_KEY).toBe("acc_retention_paused");
  });

  it("the notice period it pushes by is the notice's own 30 days (kept in the rules, re-exported by the notice)", () => {
    expect(NOTICE_DAYS).toBe(30);
  });
});

describe("getRetentionPause", () => {
  it("reads the one setting, and a missing row (null) is not paused", async () => {
    expect(await getRetentionPause()).toEqual({ paused: false, at: null, by: null });
    expect(getSetting).toHaveBeenCalledTimes(1);
    expect(getSetting).toHaveBeenCalledWith("acc_retention_paused");
  });

  it("an empty value is not paused", async () => {
    vi.mocked(getSetting).mockResolvedValue("");
    expect(await getRetentionPause()).toEqual({ paused: false, at: null, by: null });
  });

  it("a JSON { at, by } is paused, with who and when", async () => {
    vi.mocked(getSetting).mockResolvedValue(JSON.stringify({ at: "2032-11-20T03:00:00.000Z", by: "admin" }));
    expect(await getRetentionPause()).toEqual({ paused: true, at: "2032-11-20T03:00:00.000Z", by: "admin" });
  });

  it("a damaged value is PAUSED (fail safe: keep, never delete) — with no who or when", async () => {
    for (const damaged of ["{not json", "1", "true", "paused", " ", "null", "[]", '"x"']) {
      vi.mocked(getSetting).mockResolvedValue(damaged);
      expect(await getRetentionPause(), damaged).toEqual({ paused: true, at: null, by: null });
    }
  });

  it("a JSON object with a missing or wrong-typed field is paused and keeps only what is a text", async () => {
    vi.mocked(getSetting).mockResolvedValue(JSON.stringify({ at: "2032-11-20T03:00:00.000Z" }));
    expect(await getRetentionPause()).toEqual({ paused: true, at: "2032-11-20T03:00:00.000Z", by: null });
    vi.mocked(getSetting).mockResolvedValue(JSON.stringify({ at: 123, by: ["x"] }));
    expect(await getRetentionPause()).toEqual({ paused: true, at: null, by: null });
    vi.mocked(getSetting).mockResolvedValue("{}");
    expect(await getRetentionPause()).toEqual({ paused: true, at: null, by: null });
  });

  it("a database error is not swallowed: the caller (the nightly job) sees it and deletes nothing", async () => {
    vi.mocked(getSetting).mockRejectedValue(new Error("db down"));
    await expect(getRetentionPause()).rejects.toThrow("db down");
  });
});

describe("setRetentionPause(true)", () => {
  it("writes { at, by } to the setting and ONE audit line, and answers the new state", async () => {
    const before = Date.now();
    const state = await setRetentionPause(true, ACTOR);
    expect(setSetting).toHaveBeenCalledTimes(1);
    const [name, value] = vi.mocked(setSetting).mock.calls[0];
    expect(name).toBe("acc_retention_paused");
    const saved = JSON.parse(value);
    expect(saved.by).toBe("admin");
    expect(Date.parse(saved.at)).toBeGreaterThanOrEqual(before);
    expect(Date.parse(saved.at)).toBeLessThanOrEqual(Date.now());
    expect(state).toEqual({ paused: true, at: saved.at, by: "admin" });
    expect(writeAudit).toHaveBeenCalledTimes(1);
    expect(writeAudit).toHaveBeenCalledWith(null, { ...ACTOR, action: "settings.update", detail: "หยุดลบเอกสารบัญชีอัตโนมัติ (เก็บ 6 ปี)" });
    // Pausing touches no notice.
    expect(query).not.toHaveBeenCalled();
  });

  it("when it is already paused nothing changes: no write, no audit line, the current state comes back", async () => {
    vi.mocked(getSetting).mockResolvedValue(JSON.stringify({ at: "2032-11-20T03:00:00.000Z", by: "someone" }));
    const state = await setRetentionPause(true, ACTOR);
    expect(state).toEqual({ paused: true, at: "2032-11-20T03:00:00.000Z", by: "someone" });
    expect(setSetting).not.toHaveBeenCalled();
    expect(writeAudit).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();
  });

  it("a damaged value counts as already paused, so it is not overwritten", async () => {
    vi.mocked(getSetting).mockResolvedValue("garbage");
    expect(await setRetentionPause(true, ACTOR)).toEqual({ paused: true, at: null, by: null });
    expect(setSetting).not.toHaveBeenCalled();
    expect(writeAudit).not.toHaveBeenCalled();
  });

  it("pausing twice in a row writes the setting and the audit line only once", async () => {
    let stored: string | null = null;
    vi.mocked(getSetting).mockImplementation(async () => stored);
    vi.mocked(setSetting).mockImplementation(async (_n: string, v: string) => {
      stored = v;
    });
    await setRetentionPause(true, ACTOR);
    await setRetentionPause(true, ACTOR);
    expect(setSetting).toHaveBeenCalledTimes(1);
    expect(writeAudit).toHaveBeenCalledTimes(1);
  });
});

describe("setRetentionPause(false)", () => {
  const paused = () => vi.mocked(getSetting).mockResolvedValue(JSON.stringify({ at: "2032-11-20T03:00:00.000Z", by: "admin" }));

  it("pushes every unused notice's day to today + 30 days with the exact UPDATE, both values the same day", async () => {
    paused();
    await setRetentionPause(false, ACTOR, TODAY);
    expect(query).toHaveBeenCalledTimes(1);
    const [sql, params] = vi.mocked(query).mock.calls[0];
    expect(String(sql).replace(/\s+/g, " ").trim()).toBe("UPDATE acc_retention_notices SET deleteOn = ? WHERE deletedAt IS NULL AND deleteOn < ?");
    expect(params).toEqual([PUSHED_TO, PUSHED_TO]);
    expect(addDaysToDateString(TODAY, NOTICE_DAYS)).toBe(PUSHED_TO);
  });

  it("clears the flag only AFTER the notices were pushed (so a nightly run in between still sees 'paused'), then writes the audit line", async () => {
    paused();
    await setRetentionPause(false, ACTOR, TODAY);
    expect(events).toEqual(["query:UPDATE", "setSetting:(empty)", "audit"]);
    expect(setSetting).toHaveBeenCalledWith("acc_retention_paused", "");
  });

  it("the audit line names the day nothing told before can be deleted sooner than", async () => {
    paused();
    await setRetentionPause(false, ACTOR, TODAY);
    expect(writeAudit).toHaveBeenCalledTimes(1);
    expect(writeAudit).toHaveBeenCalledWith(null, {
      ...ACTOR,
      action: "settings.update",
      detail: `เปิดลบเอกสารบัญชีอัตโนมัติอีกครั้ง — ชุดที่แจ้งไว้แล้วจะลบได้ไม่ก่อนวันที่ ${formatDisplayDate(PUSHED_TO)}`,
    });
  });

  it("answers the new state: not paused", async () => {
    paused();
    expect(await setRetentionPause(false, ACTOR, TODAY)).toEqual({ paused: false, at: null, by: null });
  });

  it("a damaged (paused) value can be switched back on too", async () => {
    vi.mocked(getSetting).mockResolvedValue("garbage");
    await setRetentionPause(false, ACTOR, TODAY);
    expect(events).toEqual(["query:UPDATE", "setSetting:(empty)", "audit"]);
  });

  it("when it is not paused nothing is written: no update, no setting, no audit line", async () => {
    expect(await setRetentionPause(false, ACTOR, TODAY)).toEqual({ paused: false, at: null, by: null });
    vi.mocked(getSetting).mockResolvedValue("");
    expect(await setRetentionPause(false, ACTOR, TODAY)).toEqual({ paused: false, at: null, by: null });
    expect(query).not.toHaveBeenCalled();
    expect(setSetting).not.toHaveBeenCalled();
    expect(writeAudit).not.toHaveBeenCalled();
  });

  it("if pushing the notices fails the flag stays on (still paused) and nothing is logged as turned on", async () => {
    paused();
    vi.mocked(query).mockRejectedValue(new Error("db down"));
    await expect(setRetentionPause(false, ACTOR, TODAY)).rejects.toThrow("db down");
    expect(setSetting).not.toHaveBeenCalled();
    expect(writeAudit).not.toHaveBeenCalled();
  });

  it("today defaults to today in Bangkok", async () => {
    paused();
    vi.useFakeTimers();
    try {
      // 2032-12-01 17:30 UTC is 2032-12-02 00:30 in Bangkok.
      vi.setSystemTime(new Date("2032-12-01T17:30:00.000Z"));
      await setRetentionPause(false, ACTOR);
    } finally {
      vi.useRealTimers();
    }
    expect(vi.mocked(query).mock.calls[0][1]).toEqual([PUSHED_TO, PUSHED_TO]);
  });

  it("a day that is not a real date is refused before anything is written", async () => {
    paused();
    await expect(setRetentionPause(false, ACTOR, "not-a-day")).rejects.toThrow();
    expect(query).not.toHaveBeenCalled();
    expect(setSetting).not.toHaveBeenCalled();
    expect(writeAudit).not.toHaveBeenCalled();
  });
});
