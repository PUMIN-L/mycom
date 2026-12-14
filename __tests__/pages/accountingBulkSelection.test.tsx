/**
 * Q8.2 — the tick boxes of the six accounting lists, the parts that stand alone:
 *  • useBulkSelection: toggle, toggle all shown, "some" (the indeterminate header box), and PRUNING — a row the
 *    page no longer shows is never still selected, so nothing hidden can be deleted;
 *  • BulkDeleteBar: shown only with something ticked, its count, the red "ลบที่เลือก", "ยกเลิกการเลือก", and the
 *    over-100 lock (the server's own limit — pinned below to the number in bulkDelete.ts);
 *  • BulkSelectBox: the box itself — its label, the indeterminate state, and that a click on it never reaches the
 *    row it sits in.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { render, renderHook, screen, fireEvent, act } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import { useBulkSelection } from "@/app/accounting/useBulkSelection";
import BulkDeleteBar, { BULK_DELETE_MAX } from "@/app/accounting/BulkDeleteBar";
import BulkSelectBox from "@/app/accounting/BulkSelectBox";

const hook = (initial: string[]) => renderHook(({ ids }: { ids: string[] }) => useBulkSelection(ids), { initialProps: { ids: initial } });

describe("useBulkSelection", () => {
  it("starts with nothing selected", () => {
    const { result } = hook(["a", "b", "c"]);
    expect(result.current.count).toBe(0);
    expect(result.current.selectedIds).toEqual([]);
    expect(result.current.isSelected("a")).toBe(false);
    expect(result.current.allShownSelected).toBe(false);
    expect(result.current.someShownSelected).toBe(false);
  });

  it("toggle selects a row and deselects it again", () => {
    const { result } = hook(["a", "b", "c"]);
    act(() => result.current.toggle("b"));
    expect(result.current.isSelected("b")).toBe(true);
    expect(result.current.isSelected("a")).toBe(false);
    expect(result.current.count).toBe(1);
    act(() => result.current.toggle("b"));
    expect(result.current.isSelected("b")).toBe(false);
    expect(result.current.count).toBe(0);
  });

  it("selectedIds follow the order the rows are SHOWN, not the order they were ticked", () => {
    const { result } = hook(["a", "b", "c", "d"]);
    act(() => result.current.toggle("d"));
    act(() => result.current.toggle("b"));
    act(() => result.current.toggle("c"));
    expect(result.current.selectedIds).toEqual(["b", "c", "d"]);
  });

  it("someShownSelected is true for a partial selection only — that is the indeterminate state of the header box", () => {
    const { result } = hook(["a", "b", "c"]);
    act(() => result.current.toggle("a"));
    expect(result.current.someShownSelected).toBe(true);
    expect(result.current.allShownSelected).toBe(false);
    act(() => result.current.toggle("b"));
    act(() => result.current.toggle("c"));
    expect(result.current.someShownSelected).toBe(false);
    expect(result.current.allShownSelected).toBe(true);
  });

  it("toggleAllShown selects every shown row, and a second press clears them", () => {
    const { result } = hook(["a", "b", "c"]);
    act(() => result.current.toggleAllShown());
    expect(result.current.selectedIds).toEqual(["a", "b", "c"]);
    expect(result.current.allShownSelected).toBe(true);
    act(() => result.current.toggleAllShown());
    expect(result.current.selectedIds).toEqual([]);
    expect(result.current.count).toBe(0);
  });

  it("toggleAllShown on a partial selection selects the rest (it does not clear)", () => {
    const { result } = hook(["a", "b", "c"]);
    act(() => result.current.toggle("b"));
    act(() => result.current.toggleAllShown());
    expect(result.current.selectedIds).toEqual(["a", "b", "c"]);
  });

  it("with no rows shown, 'all selected' is false (an empty header box is not ticked)", () => {
    const { result } = hook([]);
    expect(result.current.allShownSelected).toBe(false);
    act(() => result.current.toggleAllShown());
    expect(result.current.count).toBe(0);
  });

  it("clear() empties the selection", () => {
    const { result } = hook(["a", "b"]);
    act(() => result.current.toggleAllShown());
    act(() => result.current.clear());
    expect(result.current.count).toBe(0);
    expect(result.current.selectedIds).toEqual([]);
    expect(result.current.isSelected("a")).toBe(false);
  });

  it("an id that is not shown cannot be selected", () => {
    const { result } = hook(["a", "b"]);
    act(() => result.current.toggle("zzz"));
    expect(result.current.count).toBe(0);
    expect(result.current.isSelected("zzz")).toBe(false);
  });

  describe("when the shown rows change", () => {
    it("a row that is no longer shown drops out — and does NOT come back ticked when it is shown again", () => {
      const { result, rerender } = hook(["a", "b", "c"]);
      act(() => result.current.toggleAllShown());
      expect(result.current.count).toBe(3);
      rerender({ ids: ["a", "c"] }); // a filter hid b
      expect(result.current.selectedIds).toEqual(["a", "c"]);
      expect(result.current.count).toBe(2);
      expect(result.current.isSelected("b")).toBe(false);
      rerender({ ids: ["a", "b", "c"] }); // the filter was lifted
      expect(result.current.isSelected("b")).toBe(false);
      expect(result.current.selectedIds).toEqual(["a", "c"]);
    });

    it("a reload that sends different rows drops every id that is gone, in that very render", () => {
      const { result, rerender } = hook(["a", "b"]);
      act(() => result.current.toggleAllShown());
      rerender({ ids: ["x", "y"] });
      expect(result.current.count).toBe(0);
      expect(result.current.selectedIds).toEqual([]);
      expect(result.current.allShownSelected).toBe(false);
    });

    it("the same rows in a new array change nothing", () => {
      const { result, rerender } = hook(["a", "b", "c"]);
      act(() => result.current.toggle("b"));
      rerender({ ids: ["a", "b", "c"] });
      expect(result.current.selectedIds).toEqual(["b"]);
    });

    it("rows that are reordered keep their ticks, listed in the new order", () => {
      const { result, rerender } = hook(["a", "b", "c"]);
      act(() => result.current.toggle("a"));
      act(() => result.current.toggle("c"));
      rerender({ ids: ["c", "b", "a"] });
      expect(result.current.selectedIds).toEqual(["c", "a"]);
    });

    it("new rows arriving do not become selected", () => {
      const { result, rerender } = hook(["a"]);
      act(() => result.current.toggleAllShown());
      rerender({ ids: ["a", "b"] });
      expect(result.current.selectedIds).toEqual(["a"]);
      expect(result.current.allShownSelected).toBe(false);
      expect(result.current.someShownSelected).toBe(true);
    });
  });
});

describe("BulkDeleteBar", () => {
  const setup = (count: number) => {
    const onDelete = vi.fn();
    const onClear = vi.fn();
    render(<BulkDeleteBar count={count} onDelete={onDelete} onClear={onClear} />);
    return { onDelete, onClear };
  };

  it("is not there when nothing is selected", () => {
    setup(0);
    expect(screen.queryByTestId("bulk-delete-bar")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "ลบที่เลือก" })).not.toBeInTheDocument();
  });

  it("says how many are selected and offers ลบที่เลือก and ยกเลิกการเลือก", () => {
    const { onDelete, onClear } = setup(3);
    expect(screen.getByText("เลือกแล้ว 3 ใบ")).toBeInTheDocument();
    const del = screen.getByRole("button", { name: "ลบที่เลือก" });
    expect(del).toBeEnabled();
    expect(del.className).toContain("bg-red-600");
    fireEvent.click(del);
    expect(onDelete).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "ยกเลิกการเลือก" }));
    expect(onClear).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("เลือกได้ครั้งละไม่เกิน 100 ใบ")).not.toBeInTheDocument();
  });

  it("is fixed to the bottom of the screen, white, under the dialogs' z-110", () => {
    setup(1);
    const bar = screen.getByTestId("bulk-delete-bar");
    expect(bar).toHaveClass("fixed", "bottom-0", "bg-white");
    expect(bar.className).not.toMatch(/\bz-(110|\[?1\d\d\]?|9999)\b/);
    expect(bar.className).toMatch(/\bz-\d+\b/);
  });

  it("leaves room at the left for the admin bell, which floats over the bottom-left corner of every admin page", () => {
    setup(2);
    const inner = screen.getByTestId("bulk-delete-bar").firstElementChild as HTMLElement;
    expect(inner).toHaveClass("pl-24", "md:pl-32");
    // The count sits inside that padded container, so the bell cannot cover it.
    expect(inner).toContainElement(screen.getByText("เลือกแล้ว 2 ใบ"));
  });

  it("exactly 100 is still allowed", () => {
    const { onDelete } = setup(100);
    expect(screen.getByText("เลือกแล้ว 100 ใบ")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "ลบที่เลือก" }));
    expect(onDelete).toHaveBeenCalledTimes(1);
  });

  it("over 100 locks the red button and says why — clearing still works", () => {
    const { onDelete, onClear } = setup(101);
    expect(screen.getByText("เลือกแล้ว 101 ใบ")).toBeInTheDocument();
    expect(screen.getByText("เลือกได้ครั้งละไม่เกิน 100 ใบ")).toBeInTheDocument();
    const del = screen.getByRole("button", { name: "ลบที่เลือก" });
    expect(del).toBeDisabled();
    fireEvent.click(del);
    expect(onDelete).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "ยกเลิกการเลือก" }));
    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it("its limit is the server's: the number in bulkDelete.ts", () => {
    const source = readFileSync(path.resolve(__dirname, "../../app/lib/accounting/bulkDelete.ts"), "utf8");
    const match = /export const BULK_DELETE_LIMIT\s*=\s*(\d+)/.exec(source);
    expect(match).not.toBeNull();
    expect(BULK_DELETE_MAX).toBe(Number(match![1]));
  });
});

describe("BulkSelectBox", () => {
  it("is a checkbox named by its label, ticked or not as told", () => {
    const { rerender } = render(<BulkSelectBox label="เลือก INV2026110001" checked={false} onChange={() => {}} />);
    const box = screen.getByRole("checkbox", { name: "เลือก INV2026110001" });
    expect(box).not.toBeChecked();
    rerender(<BulkSelectBox label="เลือก INV2026110001" checked onChange={() => {}} />);
    expect(screen.getByRole("checkbox", { name: "เลือก INV2026110001" })).toBeChecked();
  });

  it("a click asks for the change and never reaches the row around it", () => {
    const onChange = vi.fn();
    const onRowClick = vi.fn();
    render(
      <table>
        <tbody>
          <tr onClick={onRowClick}>
            <td>
              <BulkSelectBox label="เลือก x" checked={false} onChange={onChange} />
            </td>
          </tr>
        </tbody>
      </table>
    );
    fireEvent.click(screen.getByRole("checkbox", { name: "เลือก x" }));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onRowClick).not.toHaveBeenCalled();
  });

  it("indeterminate shows as the half-ticked box (the header box when only some rows are ticked)", () => {
    const { rerender } = render(<BulkSelectBox label="เลือกทั้งหมดที่แสดงอยู่" checked={false} indeterminate onChange={() => {}} />);
    const box = screen.getByRole("checkbox", { name: "เลือกทั้งหมดที่แสดงอยู่" }) as HTMLInputElement;
    expect(box.indeterminate).toBe(true);
    expect(box).toBePartiallyChecked();
    rerender(<BulkSelectBox label="เลือกทั้งหมดที่แสดงอยู่" checked indeterminate={false} onChange={() => {}} />);
    expect((screen.getByRole("checkbox", { name: "เลือกทั้งหมดที่แสดงอยู่" }) as HTMLInputElement).indeterminate).toBe(false);
  });
});
