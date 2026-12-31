/**
 * The order of the customer window's call appointments, and which of them are
 * shown before "ดูนัดที่ผ่านมาอีก N นัด" is pressed.
 */
import { describe, it, expect } from "vitest";
import { splitCallSchedules } from "@/app/lib/callScheduleList";

type Row = { id: string; status: "pending" | "completed" | "cancelled"; scheduledDate: string };

const p = (id: string, scheduledDate: string): Row => ({ id, status: "pending", scheduledDate });
const done = (id: string, scheduledDate: string): Row => ({ id, status: "completed", scheduledDate });
const off = (id: string, scheduledDate: string): Row => ({ id, status: "cancelled", scheduledDate });
const ids = (rows: Row[]) => rows.map((r) => r.id);

describe("splitCallSchedules", () => {
  it("puts pending first, earliest first; then the others, newest first", () => {
    const { shown, hidden } = splitCallSchedules([
      done("d-old", "2026-01-01"),
      p("p-late", "2027-03-01"),
      off("x-new", "2027-06-01"),
      p("p-overdue", "2026-02-01"),
      done("d-new", "2026-11-01"),
    ]);
    expect(ids([...shown, ...hidden])).toEqual(["p-overdue", "p-late", "x-new", "d-new", "d-old"]);
  });

  it("does not change the array it was given", () => {
    const rows = [done("d", "2026-01-01"), p("b", "2026-03-01"), p("a", "2026-02-01")];
    const before = ids(rows);
    splitCallSchedules(rows);
    expect(ids(rows)).toEqual(before);
  });

  it("keeps the given order for equal dates", () => {
    const { shown, hidden } = splitCallSchedules([
      done("d1", "2026-01-01"),
      p("p1", "2026-05-05"),
      done("d2", "2026-01-01"),
      p("p2", "2026-05-05"),
    ]);
    expect(ids([...shown, ...hidden])).toEqual(["p1", "p2", "d1", "d2"]);
  });

  const others = [1, 2, 3, 4, 5].map((n) => done(`d${n}`, `2026-0${n}-01`));
  const pending = (count: number) =>
    Array.from({ length: count }, (_, i) => p(`p${i + 1}`, `2027-0${i + 1}-01`));

  it.each([
    [0, ["d5", "d4", "d3"], 2],
    [2, ["p1", "p2", "d5"], 4],
    [3, ["p1", "p2", "p3"], 5],
    [5, ["p1", "p2", "p3", "p4", "p5"], 5],
  ])("with %i pending shows every one, the others only up to 3 rows", (count, shownIds, hiddenCount) => {
    const { shown, hidden } = splitCallSchedules([...others, ...pending(count)]);
    expect(ids(shown)).toEqual(shownIds);
    expect(hidden).toHaveLength(hiddenCount);
  });

  it("hides nothing with 3 rows or fewer, or none", () => {
    expect(splitCallSchedules([done("a", "2026-01-01"), off("b", "2026-01-02"), p("c", "2026-01-03")]).hidden).toEqual([]);
    expect(splitCallSchedules([])).toEqual({ shown: [], hidden: [] });
  });
});
