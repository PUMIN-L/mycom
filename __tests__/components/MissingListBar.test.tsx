/**
 * `MissingListBar` (app/components/MissingListBar.tsx, step S.1) — the bar stuck to the bottom of a form that lists what is still missing, each a
 * jump to its field. It is `QuoteSummaryBar` WITHOUT the money (a service job sheet has none), and generic: its test ids are prefixed by the
 * page (`idPrefix="job"` → `job-missing-bar`, `job-missing-list`). Nothing missing: it says so, and offers no list.
 */
import { render, screen, fireEvent, within, cleanup } from "@testing-library/react";
import { describe, it, expect, vi, afterEach } from "vitest";
import MissingListBar from "@/app/components/MissingListBar";

afterEach(cleanup);

const PROBLEMS = [
  { key: "company", text: "ยังไม่ได้เลือกบริษัทลูกค้า", target: "customer" },
  { key: "machines", text: "ยังไม่ได้เลือกเครื่อง", target: "machines" },
  { key: "serial:eq-1", text: "เครื่องที่ 1: ไม่มีหมายเลขเครื่องในทะเบียน (แก้ได้ที่หน้าจัดการลูกค้า)", target: "machine:eq-1" },
];

const bar = () => screen.getByTestId("job-missing-bar");

describe("MissingListBar — something missing", () => {
  it("shows one button with the count, and the list is closed until it is pressed", () => {
    render(<MissingListBar idPrefix="job" problems={PROBLEMS} onJump={vi.fn()} />);
    const button = within(bar()).getByRole("button", { name: "ยังขาด 3 อย่าง" });
    expect(button).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByTestId("job-missing-list")).toBeNull();
    expect(within(bar()).queryByText("ข้อมูลครบแล้ว")).toBeNull();
  });

  it("the button opens the list: each problem in its own text, in the order given", () => {
    render(<MissingListBar idPrefix="job" problems={PROBLEMS} onJump={vi.fn()} />);
    const button = screen.getByRole("button", { name: "ยังขาด 3 อย่าง" });
    fireEvent.click(button);
    expect(button).toHaveAttribute("aria-expanded", "true");
    const list = screen.getByTestId("job-missing-list");
    expect(button).toHaveAttribute("aria-controls", list.id);
    expect(within(list).getAllByRole("button").map((b) => b.textContent)).toEqual(PROBLEMS.map((p) => p.text));
  });

  it("pressing the button again closes the list", () => {
    render(<MissingListBar idPrefix="job" problems={PROBLEMS} onJump={vi.fn()} />);
    const button = screen.getByRole("button", { name: "ยังขาด 3 อย่าง" });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(screen.queryByTestId("job-missing-list")).toBeNull();
    expect(button).toHaveAttribute("aria-expanded", "false");
    expect(button).not.toHaveAttribute("aria-controls");
  });

  it("a problem picked in the list is a jump: onJump gets that problem and the list closes", () => {
    const onJump = vi.fn();
    render(<MissingListBar idPrefix="job" problems={PROBLEMS} onJump={onJump} />);
    fireEvent.click(screen.getByRole("button", { name: "ยังขาด 3 อย่าง" }));
    fireEvent.click(screen.getByRole("button", { name: PROBLEMS[2].text }));
    expect(onJump).toHaveBeenCalledTimes(1);
    expect(onJump).toHaveBeenCalledWith(PROBLEMS[2]);
    expect(screen.queryByTestId("job-missing-list")).toBeNull();
  });

  it("the count follows the problems; when they are all fixed the list that was open closes by itself and does not spring open again", () => {
    const { rerender } = render(<MissingListBar idPrefix="job" problems={PROBLEMS} onJump={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "ยังขาด 3 อย่าง" }));
    rerender(<MissingListBar idPrefix="job" problems={PROBLEMS.slice(0, 1)} onJump={vi.fn()} />);
    expect(screen.getByRole("button", { name: "ยังขาด 1 อย่าง" })).toBeInTheDocument();
    expect(within(screen.getByTestId("job-missing-list")).getAllByRole("button")).toHaveLength(1);
    rerender(<MissingListBar idPrefix="job" problems={[]} onJump={vi.fn()} />);
    expect(screen.queryByTestId("job-missing-list")).toBeNull();
    rerender(<MissingListBar idPrefix="job" problems={PROBLEMS} onJump={vi.fn()} />);
    expect(screen.getByRole("button", { name: "ยังขาด 3 อย่าง" })).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByTestId("job-missing-list")).toBeNull();
  });
});

describe("MissingListBar — nothing missing", () => {
  it("says ข้อมูลครบแล้ว and has no button and no list", () => {
    render(<MissingListBar idPrefix="job" problems={[]} onJump={vi.fn()} />);
    expect(within(bar()).getByText("ข้อมูลครบแล้ว")).toBeInTheDocument();
    expect(within(bar()).queryByRole("button")).toBeNull();
    expect(screen.queryByTestId("job-missing-list")).toBeNull();
  });
});

describe("MissingListBar — the markup", () => {
  it("test ids are prefixed by the page", () => {
    render(<MissingListBar idPrefix="abc" problems={PROBLEMS} onJump={vi.fn()} />);
    expect(screen.getByTestId("abc-missing-bar")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "ยังขาด 3 อย่าง" }));
    expect(screen.getByTestId("abc-missing-list")).toBeInTheDocument();
    expect(screen.queryByTestId("job-missing-bar")).toBeNull();
  });

  it("is a bar of the FORM, never of the paper: sticky at the bottom, not printed, and it has no money in it", () => {
    render(<MissingListBar idPrefix="job" problems={PROBLEMS} onJump={vi.fn()} />);
    expect(bar().className).toContain("sticky");
    expect(bar().className).toContain("bottom-2");
    expect(bar().className).toContain("no-print");
    expect(bar().textContent).not.toMatch(/บาท|VAT|สุทธิ|รวม/);
  });

  it("the list's id is unique for each prefix, so two bars on a page do not share one", () => {
    render(
      <>
        <MissingListBar idPrefix="a" problems={PROBLEMS} onJump={vi.fn()} />
        <MissingListBar idPrefix="b" problems={PROBLEMS} onJump={vi.fn()} />
      </>,
    );
    for (const b of screen.getAllByRole("button", { name: "ยังขาด 3 อย่าง" })) fireEvent.click(b);
    const ids = [screen.getByTestId("a-missing-list").id, screen.getByTestId("b-missing-list").id];
    expect(new Set(ids).size).toBe(2);
  });
});
