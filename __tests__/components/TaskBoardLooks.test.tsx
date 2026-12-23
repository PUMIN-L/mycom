/**
 * TaskBoardSection — the parts of the new look that are easier to prove on the
 * board alone than through the whole /crm/tasks page (tasksLooks.test.tsx has
 * the page-level half): the toast hand-off, the undo bar's timer, the tick box
 * while a save is in flight, and the empty / loading / saved-notice boxes.
 */
import { render, screen, waitFor, fireEvent, within, act } from "@testing-library/react";
import { describe, it, expect, vi, afterEach } from "vitest";
import type { ComponentProps } from "react";
import TaskBoardSection from "@/app/components/TaskBoardSection";
import { PRIMARY_BUTTON, SECONDARY_BUTTON } from "@/app/crm/alerts/alertStyles";
import type { CrmTask } from "@/app/lib/types";

const TOPIC = {
  id: 1,
  name: "โทรหาลูกค้า",
  icon: "📞",
  color: "blue",
  sortOrder: 0,
  isActive: true,
  createdAt: "2026-01-01T00:00:00.000Z",
};

function makeTask(over: Partial<CrmTask> = {}): CrmTask {
  return {
    id: "t1",
    topicId: 1,
    title: "โทรหาคุณสมชาย",
    detail: null,
    dueDate: null,
    status: "pending",
    completedAt: null,
    createdAt: "2026-09-01T00:00:00.000Z",
    topicName: "โทรหาลูกค้า",
    topicIcon: "📞",
    topicColor: "blue",
    links: [],
    ...over,
  } as CrmTask;
}

function ok(body: unknown): Response {
  return { ok: true, status: 200, json: async () => body } as unknown as Response;
}

/** A board server. `patch` decides what a PATCH answers; the default is ok. */
function stubFetch(
  tasks: CrmTask[],
  patch: (url: string, init: RequestInit) => Promise<Response> = async () => ok({})
) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (init?.method === "PATCH") return patch(url, init);
    if (init?.method === "DELETE") return ok({});
    return ok(tasks);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function renderBoard(props: Partial<ComponentProps<typeof TaskBoardSection>> = {}) {
  return render(
    <TaskBoardSection topics={[TOPIC]} onCreateTask={vi.fn()} onEditTask={vi.fn()} {...props} />
  );
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("TaskBoardSection — ticking a task", () => {
  it("never calls the toast for a tick (the undo bar replaces it); undo uses the toast", async () => {
    stubFetch([makeTask()]);
    const onToast = vi.fn();
    renderBoard({ onToast });

    fireEvent.click(await screen.findByRole("checkbox", { name: "ติ๊กว่าเสร็จ: โทรหาคุณสมชาย" }));
    const bar = await screen.findByRole("status");
    expect(onToast).not.toHaveBeenCalled();

    fireEvent.click(within(bar).getByRole("button", { name: "ยกเลิก" }));
    await waitFor(() => expect(onToast).toHaveBeenCalledWith("เปิดงานกลับมาแล้ว", "success"));
    expect(onToast).toHaveBeenCalledTimes(1);
  });

  it("fires onTasksChanged after the tick and again after the undo", async () => {
    stubFetch([makeTask()]);
    const onTasksChanged = vi.fn();
    renderBoard({ onTasksChanged });

    fireEvent.click(await screen.findByRole("checkbox", { name: "ติ๊กว่าเสร็จ: โทรหาคุณสมชาย" }));
    const bar = await screen.findByRole("status");
    expect(onTasksChanged).toHaveBeenCalledTimes(1);

    fireEvent.click(within(bar).getByRole("button", { name: "ยกเลิก" }));
    await waitFor(() => expect(onTasksChanged).toHaveBeenCalledTimes(2));
  });

  it("does not fire onTasksChanged for a failed tick", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    stubFetch([makeTask()], async () =>
      ({ ok: false, status: 500, json: async () => ({ error: "ไม่สำเร็จ" }) }) as unknown as Response
    );
    const onTasksChanged = vi.fn();
    const onToast = vi.fn();
    renderBoard({ onTasksChanged, onToast });

    fireEvent.click(await screen.findByRole("checkbox", { name: "ติ๊กว่าเสร็จ: โทรหาคุณสมชาย" }));

    await waitFor(() => expect(onToast).toHaveBeenCalledWith("ไม่สำเร็จ", "error"));
    expect(onTasksChanged).not.toHaveBeenCalled();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("disables the tick box of the task that is being saved", async () => {
    let release: (res: Response) => void = () => {};
    stubFetch([makeTask()], () => new Promise<Response>((resolve) => (release = resolve)));
    renderBoard();

    const box = await screen.findByRole("checkbox", { name: "ติ๊กว่าเสร็จ: โทรหาคุณสมชาย" });
    fireEvent.click(box);
    await waitFor(() => expect(box).toBeDisabled());

    await act(async () => release(ok({})));
    await waitFor(() => expect(box).not.toBeDisabled());
  });

  it("cuts a very long title short inside the bar instead of growing the bar", async () => {
    const longTitle = "โทรหาลูกค้าเรื่องใบเสนอราคาเครื่องชั่งขนาดใหญ่ ".repeat(8).trim();
    stubFetch([makeTask({ title: longTitle })]);
    renderBoard();

    fireEvent.click(await screen.findByRole("checkbox", { name: `ติ๊กว่าเสร็จ: ${longTitle}` }));
    const bar = await screen.findByRole("status");

    const text = within(bar).getByText(`ปิดงาน “${longTitle}” แล้ว`);
    expect(text).toHaveClass("truncate", "min-w-0");
  });

  it("clears the bar's timer when the board unmounts", async () => {
    stubFetch([makeTask()]);
    const { unmount } = renderBoard();
    const box = await screen.findByRole("checkbox", { name: "ติ๊กว่าเสร็จ: โทรหาคุณสมชาย" });

    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const before = vi.getTimerCount();
    fireEvent.click(box);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByRole("status")).toBeInTheDocument();
    expect(vi.getTimerCount()).toBe(before + 1);

    unmount();
    expect(vi.getTimerCount()).toBe(before);
  });

  it("a second tick restarts the clock: the first tick's timer cannot hide the new bar early", async () => {
    stubFetch([makeTask(), makeTask({ id: "t2", title: "ส่งใบเสนอราคา" })]);
    renderBoard();
    const first = await screen.findByRole("checkbox", { name: "ติ๊กว่าเสร็จ: โทรหาคุณสมชาย" });
    const second = screen.getByRole("checkbox", { name: "ติ๊กว่าเสร็จ: ส่งใบเสนอราคา" });

    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    fireEvent.click(first);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4000);
    });
    expect(screen.getByRole("status")).toHaveTextContent("ปิดงาน “โทรหาคุณสมชาย” แล้ว");

    fireEvent.click(second);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByRole("status")).toHaveTextContent("ปิดงาน “ส่งใบเสนอราคา” แล้ว");

    // 4s + 3s: past the FIRST tick's 6s, but only 3s into the second's.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(screen.getByRole("status")).toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });
});

describe("TaskBoardSection — the other card buttons", () => {
  it("edit hands the task to onEditTask", async () => {
    const t = makeTask();
    stubFetch([t]);
    const onEditTask = vi.fn();
    renderBoard({ onEditTask });

    fireEvent.click(await screen.findByRole("button", { name: "แก้ไขงาน" }));
    expect(onEditTask).toHaveBeenCalledTimes(1);
    expect(onEditTask.mock.calls[0][0]).toMatchObject({ id: "t1" });
  });

  it("delete asks first, then deletes and fires onTasksChanged", async () => {
    const fetchMock = stubFetch([makeTask()]);
    const onTasksChanged = vi.fn();
    renderBoard({ onTasksChanged });

    fireEvent.click(await screen.findByRole("button", { name: "ลบงาน" }));
    const dialog = (await screen.findByText("ยืนยันการลบงาน")).closest(".rounded-2xl") as HTMLElement;
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === "DELETE")).toBe(false);

    fireEvent.click(within(dialog).getByRole("button", { name: "ลบงาน" }));
    await waitFor(() =>
      expect(
        fetchMock.mock.calls.some(
          ([url, init]) => String(url) === "/api/admin/tasks/t1" && init?.method === "DELETE"
        )
      ).toBe(true)
    );
    await waitFor(() => expect(onTasksChanged).toHaveBeenCalledTimes(1));
  });
});

describe("TaskBoardSection — empty, loading and saved boxes", () => {
  it("the empty board is a white box with a quiet border and an orange create button", async () => {
    stubFetch([]);
    renderBoard();

    const title = await screen.findByText("ยังไม่มีงานบนกระดาน");
    const box = title.closest(".rounded-2xl");
    expect(box).toHaveClass("bg-white", "border", "border-gray-100");
    expect(box?.className).not.toContain("amber");

    expect(screen.getByRole("button", { name: /สร้างงานแรก/ })).toHaveClass(...PRIMARY_BUTTON.split(" "));
  });

  it("an empty FILTER offers ← ดูทั้งหมด as the white button and the create button as orange", async () => {
    stubFetch([makeTask()]);
    const other = { ...TOPIC, id: 2, name: "อื่นๆ", icon: "📌", color: "slate", sortOrder: 1 };
    renderBoard({ topics: [TOPIC, other] });

    // "อื่นๆ" is an active topic with no task: its chip is offered, and
    // choosing it leaves the board empty FOR THAT FILTER only.
    fireEvent.click(await screen.findByRole("button", { name: /อื่นๆ/ }));

    const title = await screen.findByText("ไม่มีงานค้างในหัวข้อ “อื่นๆ”");
    expect(title.closest(".rounded-2xl")).toHaveClass("bg-white", "border", "border-gray-100");
    expect(screen.getByRole("button", { name: "← ดูทั้งหมด" })).toHaveClass(
      ...SECONDARY_BUTTON.split(" ")
    );
    // The toolbar's create button and the empty box's own — both orange.
    const creates = screen.getAllByRole("button", { name: /^สร้างงานใน\s*“อื่นๆ”/ });
    expect(creates).toHaveLength(2);
    for (const create of creates) expect(create).toHaveClass(...PRIMARY_BUTTON.split(" "));
  });

  it("the loading spinner is orange", () => {
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(() => {})));
    const { container } = renderBoard();

    const spinner = container.querySelector(".animate-spin");
    expect(spinner).not.toBeNull();
    expect(spinner).toHaveClass("border-orange-200", "border-t-[var(--brand-orange)]");
    expect(spinner?.className).not.toContain("amber");
  });

  it("the saved-notice box is white with a gray border", async () => {
    stubFetch([makeTask()]);
    renderBoard({ revealTask: makeTask() });

    const notice = await screen.findByText(/ไว้ใต้หัวข้อ/);
    expect(notice.parentElement).toHaveClass("bg-white", "border", "border-gray-200");
    expect(notice.parentElement?.className).not.toContain("amber");
  });

  it("a saved task that the search would hide clears the search, so the save is never invisible", async () => {
    stubFetch([makeTask(), makeTask({ id: "t2", title: "ส่งใบเสนอราคา" })]);
    const { rerender } = renderBoard();

    fireEvent.change(await screen.findByRole("searchbox", { name: "ค้นหางาน" }), {
      target: { value: "สมชาย" },
    });
    expect(screen.queryByRole("heading", { name: "ส่งใบเสนอราคา" })).not.toBeInTheDocument();

    // The admin saves "ส่งใบเสนอราคา" through the create window: it does not
    // match "สมชาย", so the box is emptied and both rows are there again.
    rerender(
      <TaskBoardSection
        topics={[TOPIC]}
        onCreateTask={vi.fn()}
        onEditTask={vi.fn()}
        revealTask={makeTask({ id: "t2", title: "ส่งใบเสนอราคา" })}
      />
    );
    expect(await screen.findByRole("heading", { name: "ส่งใบเสนอราคา" })).toBeInTheDocument();
    expect(screen.getByRole<HTMLInputElement>("searchbox", { name: "ค้นหางาน" }).value).toBe("");
    expect(screen.getByText(/ไว้ใต้หัวข้อ/)).toBeInTheDocument();
  });

  it("a saved task the search DOES match leaves the search alone", async () => {
    stubFetch([makeTask()]);
    const { rerender } = renderBoard();

    fireEvent.change(await screen.findByRole("searchbox", { name: "ค้นหางาน" }), {
      target: { value: "สมชาย" },
    });
    rerender(
      <TaskBoardSection
        topics={[TOPIC]}
        onCreateTask={vi.fn()}
        onEditTask={vi.fn()}
        revealTask={makeTask()}
      />
    );
    await screen.findByText(/ไว้ใต้หัวข้อ/);
    expect(screen.getByRole<HTMLInputElement>("searchbox", { name: "ค้นหางาน" }).value).toBe("สมชาย");
  });

  it("the failed-load box keeps its retry button", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: false, status: 500, json: async () => ({}) }) as unknown as Response)
    );
    renderBoard();

    const retry = await screen.findByRole("button", { name: "ลองอีกครั้ง" });
    expect(retry).toBeInTheDocument();
    // No count for a list that failed to load — 0 would be a lie.
    expect(screen.queryByText(/^\d+ งาน$/)).not.toBeInTheDocument();
  });
});

describe("TaskBoardSection — the secondary button look", () => {
  it("จัดการหัวข้อ is the white gray-bordered button", async () => {
    stubFetch([makeTask()]);
    renderBoard({ onManageTopics: vi.fn() });

    await screen.findByText("โทรหาคุณสมชาย");
    expect(screen.getByRole("button", { name: /จัดการหัวข้อ/ })).toHaveClass(
      ...SECONDARY_BUTTON.split(" ")
    );
  });
});
