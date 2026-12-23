/**
 * The pure rules behind the /crm/tasks page's "easy to use" step: which dated
 * group a task sits in (เลยกำหนด / วันนี้ / ภายใน 7 วัน / ภายหลัง / ไม่มีกำหนด)
 * and whether the search box finds it. React-free, so it is proved here and
 * the page tests (tasksUse.test.tsx) only prove the wiring.
 */
import { describe, it, expect } from "vitest";
import {
  TASK_GROUP_LABEL,
  TASK_GROUP_ORDER,
  groupTasks,
  matchesTaskSearch,
  taskGroupOf,
} from "@/app/lib/taskBoard";
import type { CrmTask, TaskTopic } from "@/app/lib/types";

const TODAY = "2026-12-23";

function makeTask(over: Partial<CrmTask> = {}): CrmTask {
  return {
    id: "t1",
    topicId: 1,
    title: "โทรหาคุณสมชาย",
    detail: null,
    dueDate: null,
    status: "pending",
    completedAt: null,
    createdAt: "2026-12-01T00:00:00.000Z",
    links: [],
    ...over,
  } as CrmTask;
}

const TOPICS: TaskTopic[] = [
  { id: 1, name: "โทรหาลูกค้า", icon: "📞", color: "blue", sortOrder: 0, isActive: true, createdAt: "" },
  { id: 2, name: "ส่งของ", icon: "📦", color: "amber", sortOrder: 1, isActive: true, createdAt: "" },
];

describe("taskGroupOf — which dated group a due date falls in", () => {
  it("yesterday is late, today is today", () => {
    expect(taskGroupOf("2026-12-22", TODAY)).toBe("late");
    expect(taskGroupOf("2020-01-01", TODAY)).toBe("late");
    expect(taskGroupOf(TODAY, TODAY)).toBe("today");
  });

  it("1 to 7 days ahead is this week; 8 or more is later", () => {
    expect(taskGroupOf("2026-12-24", TODAY)).toBe("week"); // +1
    expect(taskGroupOf("2026-12-30", TODAY)).toBe("week"); // +7
    expect(taskGroupOf("2026-12-31", TODAY)).toBe("later"); // +8
    expect(taskGroupOf("2027-06-01", TODAY)).toBe("later");
  });

  it("counts real calendar days across a month and a year end", () => {
    // 28 Dec + 7 days is 4 Jan: a plain string comparison would get this wrong.
    expect(taskGroupOf("2027-01-04", "2026-12-28")).toBe("week");
    expect(taskGroupOf("2027-01-05", "2026-12-28")).toBe("later");
    // 2028 is a leap year: 29 Feb exists, so 24 Feb + 7 days is 2 Mar.
    expect(taskGroupOf("2028-03-02", "2028-02-24")).toBe("week");
    expect(taskGroupOf("2028-03-03", "2028-02-24")).toBe("later");
  });

  it("no real YYYY-MM-DD means no due date", () => {
    expect(taskGroupOf(null, TODAY)).toBe("none");
    expect(taskGroupOf(undefined, TODAY)).toBe("none");
    expect(taskGroupOf("", TODAY)).toBe("none");
    expect(taskGroupOf("2026-13-40", TODAY)).toBe("none");
    expect(taskGroupOf("2026-02-31", TODAY)).toBe("none");
    expect(taskGroupOf("2026-12-23T10:00:00.000Z", TODAY)).toBe("none");
    expect(taskGroupOf("not a date", TODAY)).toBe("none");
  });
});

describe("the group order and the group words", () => {
  it("runs late → today → week → later → none", () => {
    expect([...TASK_GROUP_ORDER]).toEqual(["late", "today", "week", "later", "none"]);
  });

  it("has Thai words for every group", () => {
    expect(TASK_GROUP_LABEL).toEqual({
      late: "เลยกำหนด",
      today: "วันนี้",
      week: "ภายใน 7 วัน",
      later: "ภายหลัง",
      none: "ไม่มีกำหนด",
    });
  });
});

describe("groupTasks", () => {
  const late1 = makeTask({ id: "late1", dueDate: "2026-12-20" });
  const late2 = makeTask({ id: "late2", dueDate: "2026-12-22" });
  const today1 = makeTask({ id: "today1", dueDate: TODAY });
  const week1 = makeTask({ id: "week1", dueDate: "2026-12-25" });
  const week2 = makeTask({ id: "week2", dueDate: "2026-12-30" });
  const later1 = makeTask({ id: "later1", dueDate: "2027-02-01" });
  const none1 = makeTask({ id: "none1" });
  const none2 = makeTask({ id: "none2", dueDate: "garbage" });

  it("puts the groups in the fixed order, whatever order the tasks arrive in", () => {
    const groups = groupTasks([none1, later1, week1, today1, late1], TODAY);
    expect(groups.map((g) => g.group)).toEqual(["late", "today", "week", "later", "none"]);
  });

  it("drops a group that has nothing in it", () => {
    const groups = groupTasks([week1, none1], TODAY);
    expect(groups.map((g) => g.group)).toEqual(["week", "none"]);
  });

  it("keeps the order the tasks came in inside each group (it never re-sorts)", () => {
    const groups = groupTasks([week2, late2, none2, week1, late1, none1], TODAY);
    const byGroup = Object.fromEntries(groups.map((g) => [g.group, g.tasks.map((t) => t.id)]));
    expect(byGroup).toEqual({
      late: ["late2", "late1"],
      week: ["week2", "week1"],
      none: ["none2", "none1"],
    });
  });

  it("every task lands in exactly one group", () => {
    const all = [late1, late2, today1, week1, week2, later1, none1, none2];
    const groups = groupTasks(all, TODAY);
    expect(groups.reduce((total, g) => total + g.tasks.length, 0)).toBe(all.length);
  });

  it("answers an empty list (or a missing one) with no groups", () => {
    expect(groupTasks([], TODAY)).toEqual([]);
    expect(groupTasks(null as unknown as CrmTask[], TODAY)).toEqual([]);
  });
});

describe("matchesTaskSearch", () => {
  const task = makeTask({
    title: "ส่งใบเสนอราคา Acme",
    detail: "โทรนัดวันพุธ ขอคุยกับคุณวิชัย",
    topicId: 2,
    links: [
      { taskId: "t1", targetType: "customer", targetId: "c1", label: "บริษัท ตัวอย่าง จำกัด", createdAt: "" },
    ],
  });

  it("finds the text in the title", () => {
    expect(matchesTaskSearch(task, "ใบเสนอราคา", TOPICS)).toBe(true);
  });

  it("finds the text in the detail", () => {
    expect(matchesTaskSearch(task, "คุณวิชัย", TOPICS)).toBe(true);
  });

  it("finds the text in the topic's name", () => {
    expect(matchesTaskSearch(task, "ส่งของ", TOPICS)).toBe(true);
    expect(matchesTaskSearch(task, "โทรหาลูกค้า", TOPICS)).toBe(false);
  });

  it("finds the text in a link's label", () => {
    expect(matchesTaskSearch(task, "ตัวอย่าง", TOPICS)).toBe(true);
  });

  it("ignores upper and lower case", () => {
    expect(matchesTaskSearch(task, "acme", TOPICS)).toBe(true);
    expect(matchesTaskSearch(task, "ACME", TOPICS)).toBe(true);
  });

  it("trims the query", () => {
    expect(matchesTaskSearch(task, "  acme  ", TOPICS)).toBe(true);
  });

  it("an empty or blank query matches everything", () => {
    expect(matchesTaskSearch(task, "", TOPICS)).toBe(true);
    expect(matchesTaskSearch(task, "   ", TOPICS)).toBe(true);
    expect(matchesTaskSearch(makeTask({ title: "x" }), "", TOPICS)).toBe(true);
  });

  it("says no when nothing matches", () => {
    expect(matchesTaskSearch(task, "ไม่มีคำนี้อยู่เลย", TOPICS)).toBe(false);
  });

  it("copes with a task that has no detail, no links and an unknown topic", () => {
    const bare = makeTask({ title: "งานเปล่า", detail: null, links: undefined, topicId: 99 });
    expect(matchesTaskSearch(bare, "เปล่า", TOPICS)).toBe(true);
    expect(matchesTaskSearch(bare, "ลิงก์", TOPICS)).toBe(false);
    // The fallback heading is what the row shows, so it is searchable too.
    expect(matchesTaskSearch(bare, "ไม่ระบุหัวข้อ", TOPICS)).toBe(true);
  });

  it("also finds the link's CURRENT name when a target index is given", () => {
    const index = { customer: { c1: "ชื่อใหม่ของลูกค้า" } };
    expect(matchesTaskSearch(task, "ชื่อใหม่", TOPICS, index)).toBe(true);
    // The snapshot taken at link time still matches.
    expect(matchesTaskSearch(task, "ตัวอย่าง", TOPICS, index)).toBe(true);
    expect(matchesTaskSearch(task, "ชื่อใหม่", TOPICS)).toBe(false);
  });
});
