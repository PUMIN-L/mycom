/**
 * BlockRangeControl — the small labelled slider of the content editors (the picture's size in %,
 * the gap below a block in px): a slider for coarse changes and −/+ buttons for single steps.
 *
 * It sits in a block's ⚙ panel, which is only about 280 px wide on a 390 px phone (about 210 px on a
 * 320 px one), so below `sm:` it wraps: the label gets a line of its own and the slider takes what is
 * left of the second line. From `sm:` up it is the one-row, content-sized control it always was.
 * jsdom has no layout, so the narrow-screen part is pinned at the level of the classes.
 */
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { describe, it, expect, vi, afterEach } from "vitest";

import BlockRangeControl from "@/app/components/BlockRangeControl";

afterEach(() => {
  cleanup();
});

function control(props: Partial<React.ComponentProps<typeof BlockRangeControl>> = {}) {
  const onChange = vi.fn();
  const view = render(
    <BlockRangeControl label="🔍 ขนาดรูป" value={50} min={25} max={100} step={5} unit="%" onChange={onChange} {...props} />
  );
  const slider = view.container.querySelector('input[type="range"]') as HTMLInputElement;
  const root = view.container.firstElementChild as HTMLElement;
  return { ...view, onChange, slider, root };
}

const classes = (el: Element) => el.className.split(/\s+/);

describe("BlockRangeControl — what it does", () => {
  it("shows the label and the value with its unit", () => {
    control();
    expect(screen.getByText("🔍 ขนาดรูป")).toBeInTheDocument();
    expect(screen.getByText("50%")).toBeInTheDocument();
  });

  it("the slider has the given range and calls onChange with a NUMBER", () => {
    const { slider, onChange } = control();
    expect([slider.min, slider.max, slider.step, slider.value]).toEqual(["25", "100", "5", "50"]);
    fireEvent.change(slider, { target: { value: "70" } });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith(70);
  });

  it("+ and − move by one step", () => {
    const { onChange } = control();
    fireEvent.click(screen.getByLabelText("เพิ่มขนาด"));
    expect(onChange).toHaveBeenLastCalledWith(55);
    fireEvent.click(screen.getByLabelText("ลดขนาด"));
    expect(onChange).toHaveBeenLastCalledWith(45);
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it("− is off at the minimum and + at the maximum, and a step never goes past either end", () => {
    const low = control({ value: 25 });
    expect((screen.getByLabelText("ลดขนาด") as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByLabelText("เพิ่มขนาด") as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(screen.getByLabelText("ลดขนาด"));
    expect(low.onChange).not.toHaveBeenCalled();
    low.unmount();

    const high = control({ value: 100 });
    expect((screen.getByLabelText("เพิ่มขนาด") as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByLabelText("ลดขนาด") as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(screen.getByLabelText("เพิ่มขนาด"));
    expect(high.onChange).not.toHaveBeenCalled();
    high.unmount();
  });

  it("a step that would overshoot is clamped to the end", () => {
    const near = control({ value: 98, min: 0, max: 100, step: 4, unit: "px", label: "↕ ระยะห่างล่าง" });
    fireEvent.click(screen.getByLabelText("เพิ่มขนาด"));
    expect(near.onChange).toHaveBeenLastCalledWith(100);
    near.unmount();

    const bottom = control({ value: 2, min: 0, max: 100, step: 4, unit: "px", label: "↕ ระยะห่างล่าง" });
    fireEvent.click(screen.getByLabelText("ลดขนาด"));
    expect(bottom.onChange).toHaveBeenLastCalledWith(0);
  });

  it("the − and + are type=button (the control may sit in a form)", () => {
    control();
    expect(screen.getByLabelText("ลดขนาด").getAttribute("type")).toBe("button");
    expect(screen.getByLabelText("เพิ่มขนาด").getAttribute("type")).toBe("button");
  });
});

describe("BlockRangeControl — it fits a narrow column (a phone), and is what it was from sm up", () => {
  it("the root is full width and wraps below sm, and is content-sized and one row from sm", () => {
    const { root } = control();
    const c = classes(root);
    for (const name of ["w-full", "max-w-full", "flex-wrap", "sm:w-auto", "sm:flex-nowrap"]) expect(c, name).toContain(name);
    // what it has always had
    for (const name of ["flex", "items-center", "gap-2", "px-3", "py-1.5", "text-sm", "border", "border-gray-300", "rounded-lg", "bg-white", "text-gray-600"]) {
      expect(c, name).toContain(name);
    }
  });

  it("the label takes a line of its own below sm, and shares the row (never wraps itself) from sm", () => {
    control();
    const label = classes(screen.getByText("🔍 ขนาดรูป"));
    for (const name of ["basis-full", "sm:basis-auto", "whitespace-nowrap"]) expect(label, name).toContain(name);
  });

  it("the slider takes what is left of the line below sm (it may shrink), and is w-20 from sm", () => {
    const { slider } = control();
    const c = classes(slider);
    for (const name of ["min-w-0", "flex-1", "sm:flex-none", "sm:w-20", "accent-orange-500", "cursor-pointer"]) expect(c, name).toContain(name);
    // no fixed width on a phone
    expect(c).not.toContain("w-20");
  });

  it("the −/+ buttons and the value keep their size", () => {
    control();
    for (const label of ["ลดขนาด", "เพิ่มขนาด"]) {
      const c = classes(screen.getByLabelText(label));
      for (const name of ["w-6", "h-6", "shrink-0"]) expect(c, `${label} ${name}`).toContain(name);
    }
    const value = classes(screen.getByText("50%"));
    for (const name of ["w-12", "text-right", "font-semibold", "text-orange-600", "tabular-nums"]) expect(value, name).toContain(name);
  });
});
