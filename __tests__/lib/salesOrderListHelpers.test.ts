// @vitest-environment node
// The PO list = the range's rows plus the POs still waiting from other dates.
import { describe, it, expect } from "vitest";
import { withWaiting } from "@/app/accounting/sales-orders/listHelpers";

const po = (id: string, issueDate: string, over: Record<string, unknown> = {}) => ({ id, issueDate, ...over });
const ids = (rows: { id: string }[]) => rows.map((r) => r.id);

describe("withWaiting", () => {
  it("adds the waiting POs the range does not have, by issueDate, newest first", () => {
    const ranged = [po("b", "2027-03-01"), po("a", "2027-01-05")];
    const waiting = [po("old", "2025-06-01"), po("new", "2027-04-01"), po("mid", "2027-02-01"), po("last", "2026-12-31")];
    const merged = withWaiting(ranged, waiting);
    expect(ids(merged.rows)).toEqual(["new", "b", "mid", "a", "last", "old"]);
    expect(merged.added).toBe(4);
  });

  it("keeps the server's order for the range's rows and puts them first on the same day", () => {
    const ranged = [po("second", "2027-01-01"), po("first", "2027-01-01")];
    const merged = withWaiting(ranged, [po("x", "2027-01-01")]);
    expect(ids(merged.rows)).toEqual(["second", "first", "x"]);
  });

  it("uses the range's row where both have a PO, and never lists one twice", () => {
    const ranged = [po("a", "2027-01-05", { from: "range" })];
    const merged = withWaiting(ranged, [po("a", "2027-01-05", { from: "backlog" }), po("z", "2026-01-01"), po("z", "2026-01-01")]);
    expect(merged.rows).toEqual([po("a", "2027-01-05", { from: "range" }), po("z", "2026-01-01")]);
    expect(merged.added).toBe(1);
  });

  it.each([
    ["nothing", undefined],
    ["null", null],
    ["not an array", { id: "z" }],
    ["a string", "rows"],
    ["a row without an id", [po("z", "2026-01-01"), { issueDate: "2026-01-02" }]],
    ["an empty id", [po("", "2026-01-01")]],
    ["a null row", [null]],
  ])("gives the range's list alone when the backlog rows are %s", (_name, waiting) => {
    const ranged = [po("a", "2027-01-05")];
    expect(withWaiting(ranged, waiting)).toEqual({ rows: ranged, added: 0 });
  });
});
