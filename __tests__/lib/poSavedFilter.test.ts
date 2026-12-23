// @vitest-environment node
/**
 * The rules behind /purchase-order/saved: which status a saved PO is in, what the search and the date range leave on screen, the counts the status
 * filter prints, and what one press of ลบที่เลือก can reach. The page itself is guarded in pages/purchaseOrderSaved.test.tsx; the date rules the quotation's
 * list shares (the Bangkok day, a backwards range) are in lib/savedDocFilter.test.ts.
 *
 * A PO's own date is the `docDate` typed on the paper (yyyy-mm-dd) — NOT the day it was saved. Only a PO with no readable one is filed under the Bangkok day
 * of `createdAt`, so it never vanishes from a range.
 */
import { describe, it, expect } from "vitest";
import { BULK_DELETE_MAX_ITEMS } from "@/app/lib/savedDocFilter";
import {
  PO_STATUS_LABEL,
  filterSavedPos,
  poRowDate,
  poSelectAllPlan,
  poStatusOf,
  poStatusOptions,
  poThaiDate,
  statusCounts,
  summarisePoStatuses,
  toSavedPos,
  visiblePoSelection,
} from "@/app/purchase-order/poSavedFilter";

/** 10:00 Bangkok on the given day — unambiguously that Bangkok date. */
const at = (day: string) => `${day}T03:00:00.000Z`;

type Row = Parameters<typeof filterSavedPos>[0][number];
const po = (id: string, extra: Partial<Row> = {}): Row => ({
  id,
  docNo: `PO-${id}`,
  docDate: "2026-12-10",
  createdAt: at("2026-12-10"),
  supplier: "บริษัท กอไก่ จำกัด",
  cancelledAt: null,
  supersededById: null,
  ...extra,
});

describe("poStatusOf", () => {
  it("a PO with neither mark is active", () => {
    expect(poStatusOf({ cancelledAt: null, supersededById: null })).toBe("active");
    expect(poStatusOf({})).toBe("active");
  });

  it("a cancelled PO is cancelled", () => {
    expect(poStatusOf({ cancelledAt: "2026-12-11T01:00:00.000Z", supersededById: null })).toBe("cancelled");
  });

  it("a superseded PO is superseded", () => {
    expect(poStatusOf({ cancelledAt: null, supersededById: "po-new" })).toBe("superseded");
  });

  it("cancelled wins over superseded, the way the old list drew it", () => {
    expect(poStatusOf({ cancelledAt: "2026-12-11T01:00:00.000Z", supersededById: "po-new" })).toBe("cancelled");
  });

  it("an empty text is no mark at all", () => {
    expect(poStatusOf({ cancelledAt: "", supersededById: "" })).toBe("active");
  });
});

describe("poRowDate — the day a PO is filed under", () => {
  it("is the PO's own date", () => {
    expect(poRowDate({ docDate: "2026-12-10", createdAt: at("2026-12-17") })).toBe("2026-12-10");
  });

  it("falls back to the Bangkok day of createdAt when the date is blank, missing or not a real day", () => {
    // 06:00 in the office on the 27th is stored as 23:00 UTC on the 26th.
    const saved = "2026-11-26T23:00:00.000Z";
    for (const docDate of ["", "   ", null, undefined, "not-a-date", "2026-02-31", "17/12/2026"]) {
      expect(poRowDate({ docDate, createdAt: saved })).toBe("2026-11-27");
    }
  });

  it("is empty when neither can be read", () => {
    expect(poRowDate({ docDate: "", createdAt: "" })).toBe("");
    expect(poRowDate({})).toBe("");
    expect(poRowDate({ docDate: "x", createdAt: "also not a date" })).toBe("");
  });
});

describe("filterSavedPos — search", () => {
  const rows = [
    po("a", { docNo: "PO201226-03", supplier: "บริษัท กอไก่ จำกัด" }),
    po("b", { docNo: "PO201226-02", supplier: "ห้างขอไข่" }),
    po("c", { docNo: "PO191226-01", supplier: "Acme Trading Co." }),
  ];
  const ids = (found: Row[]) => found.map((r) => r.id);

  it("matches the number or the supplier, whichever has it", () => {
    expect(ids(filterSavedPos(rows, { search: "201226" }))).toEqual(["a", "b"]);
    expect(ids(filterSavedPos(rows, { search: "ขอไข่" }))).toEqual(["b"]);
  });

  it("ignores case and the blanks around the words", () => {
    expect(ids(filterSavedPos(rows, { search: "  acme  " }))).toEqual(["c"]);
    expect(ids(filterSavedPos(rows, { search: "po191226" }))).toEqual(["c"]);
  });

  it("a blank search is no search", () => {
    expect(filterSavedPos(rows, { search: "   " })).toHaveLength(3);
    expect(filterSavedPos(rows, { search: "" })).toHaveLength(3);
    expect(filterSavedPos(rows, {})).toHaveLength(3);
    expect(filterSavedPos(rows)).toHaveLength(3);
  });

  it("does not search the status or the id", () => {
    expect(filterSavedPos(rows, { search: "ยกเลิก" })).toEqual([]);
    expect(filterSavedPos(rows, { search: "a" }).map((r) => r.id)).not.toContain("b");
  });

  it("keeps the order of the rows it is given", () => {
    expect(ids(filterSavedPos([...rows].reverse(), { search: "201226" }))).toEqual(["b", "a"]);
  });

  it("copes with a row that has no number or no supplier", () => {
    const odd: Row[] = [{ id: "x" }, { id: "y", docNo: null, supplier: null }, po("z", { docNo: "PO-Z" })];
    expect(filterSavedPos(odd, { search: "po-z" }).map((r) => r.id)).toEqual(["z"]);
    expect(filterSavedPos(odd, { search: "something" })).toEqual([]);
    // No search: the odd ones are still real rows.
    expect(filterSavedPos(odd, {})).toHaveLength(3);
  });
});

describe("filterSavedPos — the date range", () => {
  const rows = [
    po("dec30", { docDate: "2026-12-30", createdAt: at("2026-12-01") }), // dated far from the day it was saved
    po("dec15", { docDate: "2026-12-15", createdAt: at("2026-12-15") }),
    po("dec10", { docDate: "2026-12-10", createdAt: at("2026-12-20") }),
    po("dec01", { docDate: "2026-12-01", createdAt: at("2026-12-01") }),
  ];
  const ids = (found: Row[]) => found.map((r) => r.id);

  it("is read on the PO's own date — not the day it was saved", () => {
    // dec30 was SAVED on the 1st and dec10 on the 20th: the range follows the dates on the papers.
    expect(ids(filterSavedPos(rows, { from: "2026-12-10", to: "2026-12-15" }))).toEqual(["dec15", "dec10"]);
  });

  it("includes both ends", () => {
    expect(ids(filterSavedPos(rows, { from: "2026-12-10", to: "2026-12-10" }))).toEqual(["dec10"]);
    expect(ids(filterSavedPos(rows, { from: "2026-12-01", to: "2026-12-30" }))).toHaveLength(4);
  });

  it("takes one end on its own", () => {
    expect(ids(filterSavedPos(rows, { from: "2026-12-15" }))).toEqual(["dec30", "dec15"]);
    expect(ids(filterSavedPos(rows, { to: "2026-12-10" }))).toEqual(["dec10", "dec01"]);
  });

  it("a blank or invalid end is no end", () => {
    expect(filterSavedPos(rows, { from: "", to: "" })).toHaveLength(4);
    expect(filterSavedPos(rows, { from: "garbage", to: "2026-13-45" })).toHaveLength(4);
    expect(filterSavedPos(rows, { from: null, to: undefined })).toHaveLength(4);
    // One good end, one bad: the good one still counts.
    expect(ids(filterSavedPos(rows, { from: "2026-12-15", to: "garbage" }))).toEqual(["dec30", "dec15"]);
  });

  it("a backwards range covers nothing", () => {
    expect(filterSavedPos(rows, { from: "2026-12-20", to: "2026-12-05" })).toEqual([]);
  });

  it("a PO with no readable date is filed under the Bangkok day it was saved", () => {
    const undated = [
      po("blank", { docDate: "", createdAt: "2026-12-14T23:30:00.000Z" }), // 06:30 on the 15th in Bangkok
      po("junk", { docDate: "17/12/2026", createdAt: at("2026-12-17") }),
    ];
    expect(ids(filterSavedPos(undated, { from: "2026-12-15", to: "2026-12-15" }))).toEqual(["blank"]);
    expect(ids(filterSavedPos(undated, { from: "2026-12-14", to: "2026-12-14" }))).toEqual([]);
    expect(ids(filterSavedPos(undated, { from: "2026-12-17", to: "2026-12-17" }))).toEqual(["junk"]);
  });

  it("a PO whose date cannot be read at all stays with no range, and drops out as soon as there is one", () => {
    const hopeless: Row[] = [{ id: "h", docNo: "PO-H", docDate: "", createdAt: "" }, { id: "g" }];
    expect(filterSavedPos(hopeless, {})).toHaveLength(2);
    expect(filterSavedPos(hopeless, { from: "2026-01-01" })).toEqual([]);
    expect(filterSavedPos(hopeless, { to: "2030-01-01" })).toEqual([]);
  });
});

describe("filterSavedPos — status", () => {
  const rows = [
    po("live1"),
    po("gone", { cancelledAt: "2026-12-11T01:00:00.000Z" }),
    po("old", { supersededById: "live1" }),
    po("both", { cancelledAt: "2026-12-11T01:00:00.000Z", supersededById: "live1" }),
    po("live2"),
  ];
  const ids = (found: Row[]) => found.map((r) => r.id);

  it("ทั้งหมด (or none given) keeps every status", () => {
    expect(filterSavedPos(rows, { status: "all" })).toHaveLength(5);
    expect(filterSavedPos(rows, {})).toHaveLength(5);
  });

  it("keeps one status only", () => {
    expect(ids(filterSavedPos(rows, { status: "active" }))).toEqual(["live1", "live2"]);
    expect(ids(filterSavedPos(rows, { status: "cancelled" }))).toEqual(["gone", "both"]);
    expect(ids(filterSavedPos(rows, { status: "superseded" }))).toEqual(["old"]);
  });

  it("a PO both cancelled and superseded is found under ยกเลิกแล้ว only", () => {
    expect(ids(filterSavedPos(rows, { status: "superseded" }))).not.toContain("both");
  });

  it("works together with the search and the range", () => {
    const mixed = [
      po("a", { supplier: "ก", docDate: "2026-12-05" }),
      po("b", { supplier: "ก", docDate: "2026-12-20", cancelledAt: "2026-12-21T01:00:00.000Z" }),
      po("c", { supplier: "ข", docDate: "2026-12-20", cancelledAt: "2026-12-21T01:00:00.000Z" }),
    ];
    expect(ids(filterSavedPos(mixed, { search: "ก", from: "2026-12-10", status: "cancelled" }))).toEqual(["b"]);
  });
});

describe("statusCounts", () => {
  it("counts each status and the whole", () => {
    const rows = [
      po("a"),
      po("b"),
      po("c", { cancelledAt: "2026-12-11T01:00:00.000Z" }),
      po("d", { supersededById: "a" }),
      po("e", { cancelledAt: "2026-12-11T01:00:00.000Z", supersededById: "a" }),
    ];
    expect(statusCounts(rows)).toEqual({ all: 5, active: 2, cancelled: 2, superseded: 1 });
  });

  it("is all zero for no rows", () => {
    expect(statusCounts([])).toEqual({ all: 0, active: 0, cancelled: 0, superseded: 0 });
  });

  it("always adds up: active + cancelled + superseded = all", () => {
    const rows: Row[] = [{ id: "1" }, po("2", { cancelledAt: "x" }), po("3", { supersededById: "y" }), { id: "4", docNo: null }];
    const c = statusCounts(rows);
    expect(c.active + c.cancelled + c.superseded).toBe(c.all);
  });
});

describe("PO_STATUS_LABEL and poStatusOptions — the words of the chip and of the filter", () => {
  it("the chip words the old list used", () => {
    expect(PO_STATUS_LABEL).toEqual({ active: "ใช้งานอยู่", cancelled: "ยกเลิกแล้ว", superseded: "ออกใบใหม่แทนแล้ว" });
  });

  it("the filter offers ทั้งหมด first, then each status, every one with its count", () => {
    expect(poStatusOptions({ all: 20, active: 12, cancelled: 5, superseded: 3 })).toEqual([
      { value: "all", label: "ทั้งหมด (20)" },
      { value: "active", label: "ใช้งานอยู่ (12)" },
      { value: "cancelled", label: "ยกเลิกแล้ว (5)" },
      { value: "superseded", label: "ออกใบใหม่แทนแล้ว (3)" },
    ]);
  });
});

describe("summarisePoStatuses — what a bulk delete names before it runs", () => {
  it("groups by status, in the filter's order, naming only the ones present", () => {
    const rows = [po("a"), po("b", { cancelledAt: "x" }), po("c"), po("d", { supersededById: "a" }), po("e", { cancelledAt: "y" })];
    expect(summarisePoStatuses(rows)).toBe("ใช้งานอยู่ 2 ใบ · ยกเลิกแล้ว 2 ใบ · ออกใบใหม่แทนแล้ว 1 ใบ");
    expect(summarisePoStatuses([po("a"), po("b")])).toBe("ใช้งานอยู่ 2 ใบ");
    expect(summarisePoStatuses([])).toBe("");
  });
});

describe("toSavedPos — the list as the server answers it", () => {
  it("is null for an answer that is not a list — a failed load, never an empty one", () => {
    expect(toSavedPos({ rows: [] })).toBeNull();
    expect(toSavedPos(null)).toBeNull();
    expect(toSavedPos("x")).toBeNull();
    expect(toSavedPos(undefined)).toBeNull();
  });

  it("keeps the order and fills what is missing", () => {
    const list = toSavedPos([
      { id: "p1", docNo: "PO-1", docDate: "2026-12-10", createdAt: at("2026-12-10"), supplier: "ก", total: 1070, cancelledAt: null, supersededById: null },
      { id: "p2" },
    ])!;
    expect(list.map((r) => r.id)).toEqual(["p1", "p2"]);
    expect(list[0]).toEqual({
      id: "p1",
      docNo: "PO-1",
      docDate: "2026-12-10",
      createdAt: at("2026-12-10"),
      supplier: "ก",
      total: 1070,
      cancelledAt: null,
      supersededById: null,
    });
    expect(list[1]).toEqual({ id: "p2", docNo: "", docDate: "", createdAt: "", supplier: "", total: 0, cancelledAt: null, supersededById: null });
  });

  it("drops an entry that has no id — it could never be opened or deleted — and anything that is not an object", () => {
    const list = toSavedPos([{ id: "p1" }, { docNo: "PO-NOID" }, { id: "" }, { id: 7 }, null, "x", 3, [], { id: "p2" }])!;
    expect(list.map((r) => r.id)).toEqual(["p1", "p2"]);
  });

  it("a total that is not a number reads as 0, and a text that is not text as blank", () => {
    const [row] = toSavedPos([{ id: "p1", total: "lots", docNo: 5, supplier: { a: 1 }, createdAt: 12, docDate: false }])!;
    expect(row.total).toBe(0);
    expect(row.docNo).toBe("");
    expect(row.supplier).toBe("");
    expect(row.createdAt).toBe("");
    expect(row.docDate).toBe("");
    // A total sent as a numeric text is still a total.
    expect(toSavedPos([{ id: "p1", total: "1070.5" }])![0].total).toBe(1070.5);
  });

  it("keeps a cancelled or superseded mark, and only a text counts as one", () => {
    const [a, b, c] = toSavedPos([
      { id: "a", cancelledAt: "2026-12-11T01:00:00.000Z" },
      { id: "b", supersededById: "a" },
      { id: "c", cancelledAt: true, supersededById: 3 },
    ])!;
    expect(poStatusOf(a)).toBe("cancelled");
    expect(poStatusOf(b)).toBe("superseded");
    expect(poStatusOf(c)).toBe("active");
  });
});

describe("poThaiDate", () => {
  it("is the short Thai date, in the Christian year", () => {
    expect(poThaiDate("2026-12-17")).toBe("17 ธ.ค. 2026");
    expect(poThaiDate("2026-01-05")).toBe("5 ม.ค. 2026");
    expect(poThaiDate("2027-02-28")).toBe("28 ก.พ. 2027");
  });

  it("is a dash for nothing, and leaves a value that is not a date as it is", () => {
    expect(poThaiDate("")).toBe("-");
    expect(poThaiDate(null)).toBe("-");
    expect(poThaiDate(undefined)).toBe("-");
    expect(poThaiDate("soon")).toBe("soon");
    expect(poThaiDate("2026-13-01")).toBe("2026-13-01");
  });
});

describe("what ลบที่เลือก can reach", () => {
  const many = Array.from({ length: BULK_DELETE_MAX_ITEMS + 25 }, (_, i) => po(`p${i}`));

  it("select-all ticks the rows on screen, up to the cap, and says what it left out", () => {
    const plan = poSelectAllPlan(many);
    expect(plan.selectedCount).toBe(BULK_DELETE_MAX_ITEMS);
    expect(plan.ids).toEqual(many.slice(0, BULK_DELETE_MAX_ITEMS).map((r) => r.id));
    expect(plan.scopeCount).toBe(many.length);
    expect(plan.cappedOut).toBe(25);
  });

  it("select-all under the cap ticks them all", () => {
    const plan = poSelectAllPlan([po("a"), po("b")]);
    expect(plan).toEqual({ ids: ["a", "b"], selectedCount: 2, scopeCount: 2, cappedOut: 0 });
    expect(poSelectAllPlan([])).toEqual({ ids: [], selectedCount: 0, scopeCount: 0, cappedOut: 0 });
  });

  it("a ticked row the filter has hidden is not reached — the rows come back in screen order", () => {
    const onScreen = [po("a"), po("b"), po("c")];
    const ticked = new Set(["c", "a", "hidden-by-the-filter"]);
    expect(visiblePoSelection(onScreen, ticked).map((r) => r.id)).toEqual(["a", "c"]);
    expect(visiblePoSelection(onScreen, new Set())).toEqual([]);
  });
});
