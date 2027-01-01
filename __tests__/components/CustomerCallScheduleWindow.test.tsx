/**
 * The appointments in the customer window: what is waiting (beside the
 * heading), loading and switching customer, the rows on a phone, and the date
 * of the จบงาน window.
 */

// West of Greenwich, where a "YYYY-MM-DD" read as UTC lands a day early.
process.env.TZ = "America/New_York";

import { render, screen, fireEvent, waitFor, cleanup, within, act } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import CustomerCallScheduleSection from "@/app/components/modals/CustomerCallScheduleSection";

type Status = "pending" | "completed" | "cancelled";
const call = (id: string, status: Status, scheduledDate: string) => ({
  id,
  customerId: "c1",
  equipmentId: null,
  scheduleType: "phone_call",
  scheduledDate,
  status,
  notes: `นัด-${id}`,
});

const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body }) as unknown as Response;
const EMPTY = "ยังไม่มีนัดหมายโทรติดตาม";
const LOADING = "กำลังโหลดนัดหมาย…";

function mockRows(rows: unknown[]) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) =>
    ok(!init?.method && String(input).startsWith("/api/admin/schedules?") ? rows : {})
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

/** Every list request waits here until the test answers it. */
function mockHeld() {
  const held: { url: string; answer: (res: Response) => void }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method) return Promise.resolve(ok({}));
      return new Promise<Response>((answer) => held.push({ url: String(input), answer }));
    })
  );
  return held;
}
const answer = async (request: { answer: (res: Response) => void }, res: Response) => {
  await act(async () => request.answer(res));
};

const heading = () => screen.getByRole("heading", { level: 3, name: "📞 นัดหมายโทรติดตาม" });
const headingRow = () => heading().parentElement!;
const notes = () => screen.queryAllByText(/^นัด-/).map((el) => el.textContent);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  // 23:00 on 4 Sep in New York, 10:00 on 5 Sep in Bangkok.
  vi.setSystemTime(new Date("2026-09-05T03:00:00Z"));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("what is waiting, beside the heading", () => {
  it("counts the pending calls, and the overdue ones in red, by the badge's rule", async () => {
    mockRows([
      call("before", "pending", "2026-09-03"),
      call("today", "pending", "2026-09-04"),
      call("later", "pending", "2026-10-01"),
      call("done", "completed", "2026-01-01"),
    ]);
    render(<CustomerCallScheduleSection customerId="c1" />);
    await screen.findByText("นัด-before");
    expect(within(headingRow()).getByText("ยังไม่ได้โทร 3")).toBeInTheDocument();
    expect(within(headingRow()).getByText("เกินกำหนด 1").className).toContain("text-red-");
    // Beside the h3, not inside it.
    expect(heading().textContent).toBe("📞 นัดหมายโทรติดตาม");
    expect(screen.getAllByText("⚠️ เกินกำหนด")).toHaveLength(1);
  });

  it("leaves a zero out", async () => {
    mockRows([call("later", "pending", "2026-10-01")]);
    render(<CustomerCallScheduleSection customerId="c1" />);
    await screen.findByText("นัด-later");
    expect(within(headingRow()).getByText("ยังไม่ได้โทร 1")).toBeInTheDocument();
    expect(within(headingRow()).queryByText(/เกินกำหนด/)).not.toBeInTheDocument();
  });

  it("says nothing when nothing is pending", async () => {
    mockRows([call("done", "completed", "2026-01-01"), call("off", "cancelled", "2026-01-02")]);
    render(<CustomerCallScheduleSection customerId="c1" />);
    await screen.findByText("นัด-done");
    expect(screen.queryByText(/ยังไม่ได้โทร \d|^เกินกำหนด/)).not.toBeInTheDocument();
  });

  it("says nothing while loading or after a failed load", async () => {
    const held = mockHeld();
    render(<CustomerCallScheduleSection customerId="c1" />);
    expect(headingRow()).not.toHaveTextContent(/ยังไม่ได้โทร|เกินกำหนด/);
    await answer(held[0], { ok: false, status: 500, json: async () => ({}) } as unknown as Response);
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(headingRow()).not.toHaveTextContent(/ยังไม่ได้โทร|เกินกำหนด/);
  });
});

describe("loading, and switching customer", () => {
  it("says it is loading until the first answer, not that there are none", async () => {
    const held = mockHeld();
    render(<CustomerCallScheduleSection customerId="c1" />);
    const status = screen.getByRole("status");
    expect(status).toHaveTextContent(LOADING);
    expect(screen.queryByText(EMPTY)).not.toBeInTheDocument();
    const box = status.className;
    await answer(held[0], ok([]));
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(screen.getByText(EMPTY).className).toBe(box);
  });

  it("keeps the rows on screen during a refetch of the same customer", async () => {
    const held = mockHeld();
    render(<CustomerCallScheduleSection customerId="c1" />);
    await answer(held[0], ok([call("a", "pending", "2026-10-01")]));
    fireEvent.click(screen.getByTitle("ลบนัดหมาย"));
    await act(async () => {
      fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "ลบ" }));
    });
    expect(held).toHaveLength(2);
    expect(notes()).toEqual(["นัด-a"]);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    await answer(held[1], ok([]));
    expect(screen.getByText(EMPTY)).toBeInTheDocument();
  });

  it("drops the previous customer's rows at once", async () => {
    const held = mockHeld();
    const { rerender } = render(<CustomerCallScheduleSection customerId="c1" />);
    await answer(held[0], ok([call("a", "pending", "2026-08-01")]));
    rerender(<CustomerCallScheduleSection customerId="c2" />);
    expect(notes()).toEqual([]);
    expect(screen.getByRole("status")).toHaveTextContent(LOADING);
    expect(headingRow()).not.toHaveTextContent(/ยังไม่ได้โทร/);
  });

  it("ignores a late answer for the previous customer", async () => {
    const held = mockHeld();
    const { rerender } = render(<CustomerCallScheduleSection customerId="c1" />);
    rerender(<CustomerCallScheduleSection customerId="c2" />);
    await answer(held[1], ok([call("b", "pending", "2026-10-01")]));
    await answer(held[0], ok([call("a", "pending", "2026-10-01")]));
    expect(notes()).toEqual(["นัด-b"]);
  });

  it("keeps loading when only the previous customer has answered, even with a failure", async () => {
    const held = mockHeld();
    const { rerender } = render(<CustomerCallScheduleSection customerId="c1" />);
    rerender(<CustomerCallScheduleSection customerId="c2" />);
    await answer(held[0], { ok: false, status: 500, json: async () => ({}) } as unknown as Response);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(LOADING);
  });

  it("does not carry opened history over to another customer", async () => {
    const done = call("d", "completed", "2026-08-01");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) =>
        String(input).endsWith("/logs")
          ? ok([{ id: "l1", actionDate: "2026-08-01", resultDetails: "คุยแล้ว" }])
          : ok([done])
      )
    );
    const { rerender } = render(<CustomerCallScheduleSection customerId="c1" />);
    fireEvent.click(await screen.findByRole("button", { name: /ดูประวัติ/ }));
    await screen.findByText("คุยแล้ว");
    rerender(<CustomerCallScheduleSection customerId="c2" />);
    await screen.findByRole("button", { name: /ดูประวัติ/ });
    expect(screen.queryByText("คุยแล้ว")).not.toBeInTheDocument();
  });
});

describe("a row on a phone", () => {
  it("stacks below sm, with buttons at least 40 px high", async () => {
    mockRows([call("a", "pending", "2026-10-01")]);
    render(<CustomerCallScheduleSection customerId="c1" />);
    const note = await screen.findByText("นัด-a");
    expect(note).toHaveClass("line-clamp-2", "sm:line-clamp-1");
    expect(note.parentElement!.parentElement).toHaveClass("flex", "flex-col", "sm:flex-row", "sm:justify-between");
    const remove = screen.getByRole("button", { name: "ลบนัดหมาย" });
    expect(remove).toHaveAttribute("title", "ลบนัดหมาย");
    expect(remove.parentElement).toHaveClass("flex-wrap", "sm:flex-nowrap");
    for (const button of [remove, screen.getByTitle("แก้ไขนัดหมาย"), screen.getByRole("button", { name: /จบงาน/ })]) {
      expect(button).toHaveClass("min-h-10", "sm:min-h-0");
    }
  });

  it("the history button is as high", async () => {
    mockRows([call("d", "completed", "2026-08-01")]);
    render(<CustomerCallScheduleSection customerId="c1" />);
    expect(await screen.findByRole("button", { name: /ดูประวัติ/ })).toHaveClass("min-h-10", "sm:min-h-0");
  });
});

describe("the date in the จบงาน window", () => {
  async function openFinish() {
    const fetchMock = mockRows([call("a", "pending", "2026-09-04")]);
    render(<CustomerCallScheduleSection customerId="c1" />);
    fireEvent.click(await screen.findByRole("button", { name: /จบงาน/ }));
    const dialog = screen.getByRole("dialog", { name: /บันทึกผลการโทรติดตาม/ });
    const input = within(dialog).getByLabelText(/วันที่ดำเนินการ/) as HTMLInputElement;
    const posts = () => fetchMock.mock.calls.filter(([, init]) => init?.method === "POST");
    const submit = () => fireEvent.click(within(dialog).getByRole("button", { name: "บันทึกผลงาน" }));
    const sent = () => JSON.parse(String((posts()[0][1] as RequestInit).body)).actionDate;
    return { dialog, input, posts, submit, sent };
  }

  it("is the shared DatePicker, opening on today", async () => {
    const { dialog, input } = await openFinish();
    expect(dialog.querySelector('input[type="date"]')).toBeNull();
    expect(input.closest(".react-datepicker-wrapper")).not.toBeNull();
    expect(input.value).toBe("2026-09-04");
  });

  it("sends today as YYYY-MM-DD when left alone", async () => {
    const { submit, sent, posts } = await openFinish();
    await act(async () => submit());
    expect(posts()).toHaveLength(1);
    expect(sent()).toBe("2026-09-04");
  });

  it("sends the day picked, not the day before", async () => {
    const { input, submit, sent } = await openFinish();
    fireEvent.focus(input);
    const day = document.querySelector(".react-datepicker__day--015:not(.react-datepicker__day--outside-month)") as HTMLElement;
    fireEvent.click(day);
    expect(input.value).toBe("2026-09-15");
    await act(async () => submit());
    expect(sent()).toBe("2026-09-15");
  });

  it("empty is refused with the add window's red border, and nothing is sent", async () => {
    const alerted = vi.fn();
    vi.stubGlobal("alert", alerted);
    const { input, submit, posts } = await openFinish();
    expect(input.className).not.toContain("!border-red-500");
    fireEvent.change(input, { target: { value: "" } });
    await act(async () => submit());
    expect(posts()).toHaveLength(0);
    expect(alerted).toHaveBeenCalledWith("กรุณาระบุวันที่ดำเนินการ");
    expect(input).toHaveClass("!border-red-500", "!bg-red-50", "!ring-red-200");
    fireEvent.change(input, { target: { value: "2026-09-02" } });
    expect(input.className).not.toContain("!border-red-500");
    await act(async () => submit());
    await waitFor(() => expect(posts()).toHaveLength(1));
  });

  it("opens clean again after being closed with the red border on", async () => {
    vi.stubGlobal("alert", vi.fn());
    const { dialog, input, submit } = await openFinish();
    fireEvent.change(input, { target: { value: "" } });
    submit();
    fireEvent.click(within(dialog).getByRole("button", { name: "ยกเลิก" }));
    fireEvent.click(screen.getByRole("button", { name: /จบงาน/ }));
    const again = screen.getByLabelText(/วันที่ดำเนินการ/) as HTMLInputElement;
    expect(again.value).toBe("2026-09-04");
    expect(again.className).not.toContain("!border-red-500");
  });
});
