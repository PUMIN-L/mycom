/**
 * The shared DatePicker passes ONE optional prop straight to react-datepicker: `onCalendarClose` — a caller that must not act on every
 * keystroke of a typed date (react-datepicker calls onChange on every prefix that parses) acts when the calendar closes instead.
 * Every other user leaves it out and is unchanged.
 */
import { render, fireEvent, cleanup } from "@testing-library/react";
import { describe, it, expect, vi, afterEach } from "vitest";
import DatePicker from "@/app/components/DatePicker";

afterEach(cleanup);

const DAY = new Date("2026-12-08T00:00:00");

describe("DatePicker — onCalendarClose", () => {
  it("is called when the calendar closes (Tab, a click on a day) — once each, never when it opens", () => {
    const onCalendarClose = vi.fn();
    const onChange = vi.fn();
    render(<DatePicker id="d" selected={DAY} onChange={onChange} onCalendarClose={onCalendarClose} />);
    const input = document.getElementById("d")!;
    fireEvent.focus(input); // opens
    expect(document.querySelector(".react-datepicker")).not.toBeNull();
    expect(onCalendarClose).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: "Tab" });
    expect(onCalendarClose).toHaveBeenCalledTimes(1);
    // Open it again and pick a day: onChange with that day, and the calendar closes.
    fireEvent.click(input);
    const day = document.querySelector(".react-datepicker__day--025:not(.react-datepicker__day--outside-month)") as HTMLElement;
    expect(day).not.toBeNull();
    fireEvent.click(day);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onCalendarClose).toHaveBeenCalledTimes(2);
  });

  it("is optional: without it the calendar opens, closes and changes exactly as before", () => {
    const onChange = vi.fn();
    render(<DatePicker id="d" selected={DAY} onChange={onChange} />);
    const input = document.getElementById("d")!;
    fireEvent.focus(input);
    fireEvent.keyDown(input, { key: "Tab" });
    fireEvent.click(input);
    fireEvent.click(document.querySelector(".react-datepicker__day--025:not(.react-datepicker__day--outside-month)") as HTMLElement);
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});
