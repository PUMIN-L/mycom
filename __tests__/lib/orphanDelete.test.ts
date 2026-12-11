// @vitest-environment node
/**
 * The pure rules of the unused-picture scanner (lib/orphanDelete.ts) — shared by
 * the server (lib/orphanScan.ts) and the /settings screen.
 */
import { describe, it, expect } from "vitest";
import {
  ORPHAN_DELETE_MAX,
  ORPHAN_MIN_AGE_DAYS,
  tooManyUnused,
  isRecentUpload,
  tooManyUnusedMessage,
  unreadableImageDataMessage,
} from "@/app/lib/orphanDelete";

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse("2026-12-10T12:00:00.000Z");

describe("constants", () => {
  it("one delete is at most 50 files; a file under 7 days old is never called unused", () => {
    expect(ORPHAN_DELETE_MAX).toBe(50);
    expect(ORPHAN_MIN_AGE_DAYS).toBe(7);
  });
});

describe("tooManyUnused — more than half of Cloudinary looks unused", () => {
  it("exactly half is fine, one more is not", () => {
    expect(tooManyUnused(10, 5)).toBe(false);
    expect(tooManyUnused(10, 6)).toBe(true);
    expect(tooManyUnused(11, 5)).toBe(false);
    expect(tooManyUnused(11, 6)).toBe(true);
  });

  it("nothing unused, or everything unused", () => {
    expect(tooManyUnused(426, 0)).toBe(false);
    expect(tooManyUnused(426, 426)).toBe(true);
    expect(tooManyUnused(1, 1)).toBe(true);
  });

  it("no files at all is not abnormal", () => {
    expect(tooManyUnused(0, 0)).toBe(false);
  });
});

describe("isRecentUpload — uploaded less than 7 days ago", () => {
  it("one millisecond short of 7 days is recent; exactly 7 days is not", () => {
    expect(isRecentUpload(new Date(NOW - 7 * DAY + 1).toISOString(), NOW)).toBe(true);
    expect(isRecentUpload(new Date(NOW - 7 * DAY).toISOString(), NOW)).toBe(false);
    expect(isRecentUpload(new Date(NOW - 7 * DAY - 1).toISOString(), NOW)).toBe(false);
  });

  it("today, yesterday and a date in the future (clock skew) are recent", () => {
    expect(isRecentUpload(new Date(NOW).toISOString(), NOW)).toBe(true);
    expect(isRecentUpload(new Date(NOW - DAY).toISOString(), NOW)).toBe(true);
    expect(isRecentUpload(new Date(NOW + 3600_000).toISOString(), NOW)).toBe(true);
  });

  it("a month-old file is not recent", () => {
    expect(isRecentUpload("2026-11-10T00:00:00Z", NOW)).toBe(false);
  });

  it("a missing or unreadable date counts as recent — not knowing the age is not a reason to delete", () => {
    expect(isRecentUpload(undefined, NOW)).toBe(true);
    expect(isRecentUpload(null, NOW)).toBe(true);
    expect(isRecentUpload("", NOW)).toBe(true);
    expect(isRecentUpload("not a date", NOW)).toBe(true);
  });

  it("uses the clock when no time is given", () => {
    expect(isRecentUpload(new Date().toISOString())).toBe(true);
    expect(isRecentUpload("2020-01-01T00:00:00Z")).toBe(false);
  });
});

describe("the refusals' wording", () => {
  it("too many unused", () => {
    expect(tooManyUnusedMessage(300, 426)).toBe(
      "พบว่ารูปส่วนใหญ่ไม่ได้ใช้งาน (300 จาก 426 ไฟล์) ซึ่งผิดปกติ ระบบจึงไม่ให้ลบ — ฐานข้อมูลอาจไม่ครบ อย่าลบไฟล์เองใน Cloudinary"
    );
  });

  it("unreadable data", () => {
    expect(unreadableImageDataMessage("contents c1")).toBe(
      "อ่านข้อมูลรูปบางรายการในฐานข้อมูลไม่ได้ (contents c1) ระบบจึงไม่ให้ลบรูป เพื่อความปลอดภัย"
    );
  });
});
