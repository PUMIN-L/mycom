/**
 * /crm/tasks — how EASY the "สิ่งที่ต้องทำ" page is to use (step 5 of the
 * /crm/tasks work). The page, rendered whole with `fetch` stubbed.
 *
 *   - the pending list is split under headings by due date (เลยกำหนด / วันนี้ /
 *     ภายใน 7 วัน / ภายหลัง / ไม่มีกำหนด), each with the number of rows in it
 *   - a task is one thin row, not a tall card in a grid
 *   - a quick-add line at the top: type, press Enter, done
 *   - a search box that narrows what is shown (the chips keep their counts)
 *   - the chip strip scrolls sideways on a phone; จัดการหัวข้อ is an icon there
 *
 * The pure rules (which group, does the search match) are in
 * `__tests__/lib/taskGroups.test.ts`; this file proves the wiring.
 */
import { render, screen, waitFor, fireEvent, within, act } from "@testing-library/react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { bangkokDateString, formatDisplayDate } from "@/app/lib/dateFormat";

const pushMock = vi.fn();
// STABLE object — a fresh literal per call sends the page into a real infinite
// re-render loop through `handleUnauthorized` (see tasksChipTargets.test.tsx).
const routerMock = { push: pushMock, replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() };
vi.mock("next/navigation", () => ({
  usePathname: () => "/crm/tasks",
  useRouter: () => routerMock,
  useSearchParams: () => new URLSearchParams(),
  notFound: vi.fn(),
  redirect: vi.fn(),
}));
vi.mock("@/app/context/AuthContext", () => ({
  useAuth: () => ({ isLoggedIn: true, isLoading: false }),
}));
vi.mock("@/app/components/modals/CustomerCallScheduleSection", () => ({
  default: () => <div data-testid="call-schedule" />,
}));

import TasksPage from "@/app/crm/tasks/page";

const TODAY = bangkokDateString(new Date());

/** A calendar day `n` days from `from` (no timezone maths: pure UTC dates). */
function addDays(from: string, n: number): string {
  const [y, m, d] = from.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

function topic(id: number, name: string, icon: string, color: string, isActive = true) {
  return { id, name, icon, color, sortOrder: id, isActive, createdAt: "2026-01-01T00:00:00.000Z" };
}

const TOPICS = [
  topic(1, "โทรหาลูกค้า", "📞", "blue"),
  topic(2, "ส่งของ", "📦", "amber"),
  topic(3, "ทำใบเสนอราคา", "🧾", "green"),
  topic(4, "หัวข้อเก่า", "📁", "rose", false),
];

type Row = Record<string, unknown>;

function task(id: string, topicId: number, title: string, over: Row = {}): Row {
  const t = TOPICS.find((x) => x.id === topicId);
  return {
    id,
    topicId,
    title,
    detail: null,
    dueDate: null,
    status: "pending",
    completedAt: null,
    createdAt: "2026-09-01T00:00:00.000Z",
    topicName: t?.name ?? "",
    topicIcon: t?.icon ?? "",
    topicColor: t?.color ?? "slate",
    links: [],
    ...over,
  };
}

// One task in each dated group.
const LATE = task("late", 1, "งานเลยกำหนด", { dueDate: addDays(TODAY, -1) });
const NOW = task("now", 2, "งานวันนี้", { dueDate: TODAY });
const WEEK = task("week", 3, "งานสัปดาห์นี้", { dueDate: addDays(TODAY, 5) });
const LATER = task("later", 1, "งานภายหลัง", { dueDate: addDays(TODAY, 12) });
const NONE = task("none", 2, "งานไม่มีกำหนด");
const GROUPED = [LATE, NOW, WEEK, LATER, NONE];

function ok(body: unknown, status = 200): Response {
  return { ok: true, status, json: async () => body } as unknown as Response;
}
function fail(status: number, body: unknown): Response {
  return { ok: false, status, json: async () => body } as unknown as Response;
}

interface StubOptions {
  topics?: unknown[];
  tasks?: Row[];
  /** What a POST to /api/admin/tasks answers when it should fail. */
  postFails?: { status: number; error: string };
  topicsFail?: boolean;
}

/** A tiny stateful server: a POST really adds the task, a PATCH really moves it
 *  between the two lists, so a reload shows what the real one would. */
function stubFetch({ topics = TOPICS, tasks = GROUPED, postFails, topicsFail }: StubOptions = {}) {
  const rows: Row[] = tasks.map((t) => ({ ...t }));
  let serial = 0;
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith("/api/admin/task-topics")) {
      return topicsFail ? fail(500, { error: "x" }) : ok(topics);
    }
    if (url === "/api/admin/tasks" && init?.method === "POST") {
      if (postFails) return fail(postFails.status, { error: postFails.error });
      const body = JSON.parse(String(init.body));
      const t = TOPICS.find((x) => x.id === body.topicId);
      const created = task(`new${++serial}`, body.topicId, body.title, {
        createdAt: "2026-12-23T00:00:00.000Z",
        topicName: t?.name ?? "",
      });
      rows.push(created);
      return ok(created, 201);
    }
    const one = url.match(/^\/api\/admin\/tasks\/([^/?]+)$/);
    if (one && init?.method === "PATCH") {
      const target = rows.find((r) => r.id === one[1]);
      if (target) {
        target.status = JSON.parse(String(init.body)).status;
        target.completedAt = target.status === "done" ? "2026-12-23T03:00:00.000Z" : null;
      }
      return ok({});
    }
    const list = url.match(/^\/api\/admin\/tasks\?status=(pending|done)$/);
    if (list) return ok(rows.filter((r) => r.status === list[1]).map((r) => ({ ...r })));
    return ok([]);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

type FetchMock = ReturnType<typeof stubFetch>;

const postsOf = (fetchMock: FetchMock) =>
  fetchMock.mock.calls
    .filter(([url, init]) => String(url) === "/api/admin/tasks" && init?.method === "POST")
    .map(([, init]) => String(init?.body));

const listFetches = (fetchMock: FetchMock) =>
  fetchMock.mock.calls.filter(([url]) => String(url) === "/api/admin/tasks?status=pending").length;

async function renderLoaded(options?: StubOptions, anchor = "งานเลยกำหนด") {
  const fetchMock = stubFetch(options);
  const view = render(<TasksPage />);
  await screen.findByText(anchor);
  return { fetchMock, ...view };
}

const board = () => screen.getByRole("region", { name: "กระดานงานที่บันทึกเอง" });
const rowOf = (title: string) =>
  screen.getByRole("heading", { name: title }).closest('[data-testid="task-row"]') as HTMLElement;
const titleInput = () => screen.getByRole("textbox", { name: "งานใหม่" }) as HTMLInputElement;
const addButton = () => screen.getByRole("button", { name: "เพิ่ม" }) as HTMLButtonElement;
const searchBox = () => screen.getByRole("searchbox", { name: "ค้นหางาน" }) as HTMLInputElement;
const pickerButton = () => screen.getByRole("button", { name: "หัวข้อของงานใหม่" });
const quickForm = () => screen.getByRole("form", { name: "เพิ่มงานด่วน" });

function type(input: HTMLInputElement, value: string) {
  fireEvent.change(input, { target: { value } });
}

/** Opens the topic picker and chooses an option by its label. */
function pickTopic(label: string) {
  fireEvent.click(pickerButton());
  const panel = document.querySelector("[data-dropdown-panel]") as HTMLElement;
  fireEvent.click(within(panel).getByText(label));
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  pushMock.mockClear();
});

describe("/crm/tasks — the pending list is grouped by due date", () => {
  it("puts a heading over each group, in order, with the number of rows under it", async () => {
    await renderLoaded();

    const groups = screen.getAllByTestId(/^task-group-/);
    expect(groups.map((g) => g.getAttribute("data-testid"))).toEqual([
      "task-group-late",
      "task-group-today",
      "task-group-week",
      "task-group-later",
      "task-group-none",
    ]);

    const labels = ["เลยกำหนด", "วันนี้", "ภายใน 7 วัน", "ภายหลัง", "ไม่มีกำหนด"];
    let rowTotal = 0;
    groups.forEach((section, i) => {
      const heading = within(section).getByRole("heading", { level: 3 });
      expect(heading).toHaveTextContent(labels[i]);
      const rows = section.querySelectorAll('[data-testid="task-row"]');
      // The count chip is the last thing in the heading, and it is true.
      expect(Number(heading.lastElementChild?.textContent)).toBe(rows.length);
      rowTotal += rows.length;
    });
    expect(rowTotal).toBe(GROUPED.length);
  });

  it("files each task under the right heading", async () => {
    await renderLoaded();

    const expected: Array<[string, string]> = [
      ["task-group-late", "งานเลยกำหนด"],
      ["task-group-today", "งานวันนี้"],
      ["task-group-week", "งานสัปดาห์นี้"],
      ["task-group-later", "งานภายหลัง"],
      ["task-group-none", "งานไม่มีกำหนด"],
    ];
    for (const [id, title] of expected) {
      const section = screen.getByTestId(id);
      expect(within(section).getAllByRole("heading", { level: 4 })).toHaveLength(1);
      expect(within(section).getByRole("heading", { level: 4, name: title })).toBeInTheDocument();
    }
  });

  it("a group with nothing in it has no heading at all", async () => {
    await renderLoaded({ tasks: [LATE, NONE] });

    expect(screen.getAllByTestId(/^task-group-/)).toHaveLength(2);
    expect(screen.queryByTestId("task-group-today")).not.toBeInTheDocument();
    expect(screen.queryByTestId("task-group-week")).not.toBeInTheDocument();
    expect(screen.queryByTestId("task-group-later")).not.toBeInTheDocument();
  });

  it("each heading has a dot (red, amber, then grays), the words and a gray count chip", async () => {
    await renderLoaded();

    const dots: Array<[string, string]> = [
      ["task-group-late", "bg-red-500"],
      ["task-group-today", "bg-amber-400"],
      ["task-group-week", "bg-gray-400"],
      ["task-group-later", "bg-gray-300"],
      ["task-group-none", "bg-gray-200"],
    ];
    for (const [id, dot] of dots) {
      const heading = within(screen.getByTestId(id)).getByRole("heading", { level: 3 });
      const dotEl = heading.querySelector("[aria-hidden]");
      expect(dotEl, id).toHaveClass(dot, "rounded-full");
      expect(heading.lastElementChild).toHaveClass("bg-gray-100", "text-gray-600", "rounded-full");
    }
  });

  it("the groups are space-y-6 apart and each holds a flex-col gap-2 list", async () => {
    await renderLoaded();

    const first = screen.getByTestId("task-group-late");
    expect(first.parentElement).toHaveClass("space-y-6");
    const list = first.querySelector("ul");
    expect(list).toHaveClass("flex", "flex-col", "gap-2");
  });
});

describe("/crm/tasks — the เสร็จแล้ว view stays one flat list", () => {
  const D1 = task("d1", 1, "ปิดงานเก่า", { status: "done", completedAt: "2026-12-10T03:00:00.000Z" });
  const D2 = task("d2", 2, "ปิดงานใหม่", { status: "done", completedAt: "2026-12-20T03:00:00.000Z" });

  it("has no group headings, and the newest closed task is first", async () => {
    await renderLoaded({ tasks: [...GROUPED, D1, D2] });
    fireEvent.click(screen.getByRole("button", { name: "เสร็จแล้ว" }));
    await screen.findByText("ปิดงานใหม่");

    expect(screen.queryAllByTestId(/^task-group-/)).toHaveLength(0);
    expect(screen.queryAllByRole("heading", { level: 3 })).toHaveLength(0);

    const titles = screen
      .getAllByTestId("task-row")
      .map((row) => within(row).getByRole("heading", { level: 4 }).textContent);
    expect(titles).toEqual(["ปิดงานใหม่", "ปิดงานเก่า"]);

    // ONE list, not one per group.
    expect(board().querySelectorAll("ul")).toHaveLength(1);
  });

  it("a done row says when it was closed, and wears no overdue marker", async () => {
    await renderLoaded({ tasks: [...GROUPED, D2] });
    fireEvent.click(screen.getByRole("button", { name: "เสร็จแล้ว" }));
    await screen.findByText("ปิดงานใหม่");

    const row = within(rowOf("ปิดงานใหม่"));
    expect(row.getByText(/ปิดงานเมื่อ/)).toHaveTextContent("20 ธ.ค. 2026 10:00");
    expect(row.queryByText(/เลยกำหนด|ถึงกำหนดวันนี้/)).not.toBeInTheDocument();
  });
});

describe("/crm/tasks — a task is one thin row, not a tall card", () => {
  it("every task is an li[data-testid=task-row] inside a ul; no <article>, no grid", async () => {
    await renderLoaded();

    const rows = screen.getAllByTestId("task-row");
    expect(rows).toHaveLength(GROUPED.length);
    for (const row of rows) {
      expect(row.tagName).toBe("LI");
      expect(row.parentElement?.tagName).toBe("UL");
    }
    expect(screen.queryAllByRole("article")).toHaveLength(0);
    expect(board().innerHTML).not.toContain("md:grid-cols-2");
    expect(board().innerHTML).not.toContain("grid-cols");
  });

  it("a row is white, rounded-xl and compact; a late one has a red border, a done one is faded", async () => {
    await renderLoaded();

    const normal = rowOf("งานไม่มีกำหนด");
    expect(normal).toHaveClass(
      "flex",
      "items-start",
      "gap-3",
      "bg-white",
      "border",
      "border-gray-100",
      "rounded-xl",
      "px-3",
      "py-2.5",
      "shadow-sm",
      "hover:shadow-md",
      "transition-all"
    );
    expect(normal).not.toHaveClass("opacity-75");
    expect(rowOf("งานเลยกำหนด")).toHaveClass("border-red-200");
    expect(rowOf("งานเลยกำหนด")).not.toHaveClass("border-gray-100");
    expect(rowOf("งานวันนี้")).toHaveClass("border-gray-100");
  });

  it("a done row is faded with a struck-through title", async () => {
    const done = task("d9", 1, "ปิดแล้วจ้า", { status: "done", completedAt: "2026-12-20T03:00:00.000Z" });
    await renderLoaded({ tasks: [...GROUPED, done] });
    fireEvent.click(screen.getByRole("button", { name: "เสร็จแล้ว" }));
    await screen.findByText("ปิดแล้วจ้า");

    expect(rowOf("ปิดแล้วจ้า")).toHaveClass("opacity-75");
    expect(screen.getByRole("heading", { name: "ปิดแล้วจ้า" })).toHaveClass("line-through", "text-gray-500");
  });

  it("the title is a bold h4 and the due marker sits beside it", async () => {
    await renderLoaded();

    const row = rowOf("งานเลยกำหนด");
    const title = within(row).getByRole("heading", { level: 4 });
    expect(title).toHaveClass("font-semibold", "text-gray-900", "break-words");
    // The marker pill is step 4's, unchanged: red-50 / red-700 for late.
    const marker = within(row).getByText(/เลยกำหนด 1 วัน/);
    expect(marker).toHaveClass("bg-red-50", "text-red-700", "rounded-lg", "text-xs", "font-bold");
    expect(title.parentElement).toContainElement(marker);
    expect(within(rowOf("งานวันนี้")).getByText(/ถึงกำหนดวันนี้/)).toHaveClass(
      "bg-amber-100",
      "text-amber-800"
    );
  });

  it("line two says the topic, the date and the days left — small and gray", async () => {
    await renderLoaded();

    const row = within(rowOf("งานภายหลัง"));
    const topicLabel = row.getByText("โทรหาลูกค้า");
    expect(topicLabel.querySelector(".bg-blue-500")).not.toBeNull();
    const line = topicLabel.closest(".text-xs") as HTMLElement;
    expect(line).toHaveClass("text-xs", "text-gray-500", "flex", "flex-wrap", "items-center");

    const date = row.getByText(formatDisplayDate(addDays(TODAY, 12)));
    expect(line).toContainElement(date);
    expect(date).toHaveClass("text-gray-700");
    expect(row.getByText(/อีก 12 วัน/)).toBeInTheDocument();

    // A date that has come is red / amber; no date says ไม่มีกำหนด.
    expect(within(rowOf("งานเลยกำหนด")).getByText(formatDisplayDate(addDays(TODAY, -1)))).toHaveClass(
      "text-red-600"
    );
    expect(within(rowOf("งานวันนี้")).getByText(formatDisplayDate(TODAY))).toHaveClass("text-amber-700");
    expect(within(rowOf("งานไม่มีกำหนด")).getByText("ไม่มีกำหนด")).toBeInTheDocument();
    // No "อีก N วัน" for a day that has not got one.
    expect(within(rowOf("งานวันนี้")).queryByText(/อีก \d+ วัน/)).not.toBeInTheDocument();
    expect(within(rowOf("งานไม่มีกำหนด")).queryByText(/อีก \d+ วัน/)).not.toBeInTheDocument();
  });

  it("a long detail is cut to one line; a task with no detail has no detail line", async () => {
    const long = "รายละเอียดยาวมาก ".repeat(40).trim();
    await renderLoaded({
      tasks: [task("long", 1, "งานรายละเอียดยาว", { detail: long }), task("plain", 2, "งานธรรมดา")],
    }, "งานรายละเอียดยาว");

    const detail = within(rowOf("งานรายละเอียดยาว")).getByText(long);
    expect(detail.tagName).toBe("P");
    expect(detail).toHaveClass("text-sm", "text-gray-600", "line-clamp-1");
    expect(rowOf("งานธรรมดา").querySelector("p")).toBeNull();
  });

  it("link chips still open the customer in place, and the row has edit and delete on the right", async () => {
    const withLink = task("lk", 1, "งานมีลิงก์", {
      links: [{ taskId: "lk", targetType: "customer", targetId: "c1", label: "บริษัท ตัวอย่าง", createdAt: "" }],
    });
    await renderLoaded({ tasks: [withLink] }, "งานมีลิงก์");

    const row = within(rowOf("งานมีลิงก์"));
    expect(row.getByRole("button", { name: /บริษัท ตัวอย่าง/ })).toBeInTheDocument();
    const edit = row.getByRole("button", { name: "แก้ไขงาน" });
    const del = row.getByRole("button", { name: "ลบงาน" });
    expect(edit.parentElement).toHaveClass("shrink-0", "flex", "gap-1.5");
    expect(edit.parentElement).toContainElement(del);
  });
});

describe("/crm/tasks — quick add", () => {
  it("is a form with the input, a topic picker and a เพิ่ม button — in the pending view only", async () => {
    await renderLoaded();

    const form = quickForm();
    const input = titleInput();
    expect(form).toContainElement(input);
    expect(input).toHaveAttribute("placeholder", "พิมพ์งานใหม่ แล้วกด Enter");
    expect(input).toHaveAttribute("maxlength", "255");
    expect(form).toContainElement(pickerButton());
    expect(form).toContainElement(addButton());
    expect(addButton()).toHaveAttribute("type", "submit");

    fireEvent.click(screen.getByRole("button", { name: "เสร็จแล้ว" }));
    await waitFor(() => expect(screen.queryByRole("form", { name: "เพิ่มงานด่วน" })).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "ที่ต้องทำ" }));
    expect(await screen.findByRole("form", { name: "เพิ่มงานด่วน" })).toBeInTheDocument();
  });

  it("the quick-add form and the search box share one row on a computer and stack on a phone", async () => {
    await renderLoaded();

    const row = quickForm().parentElement as HTMLElement;
    expect(row).toHaveClass("flex", "flex-col", "lg:flex-row", "gap-3");
    expect(quickForm()).toHaveClass("flex-1");
    expect(row).toContainElement(searchBox());
    expect(searchBox().parentElement).toHaveClass("lg:w-64");

    // Inside the form: the input on top on a phone, the rest beside it from sm.
    const inner = titleInput().parentElement as HTMLElement;
    expect(inner).toHaveClass("flex", "flex-col", "sm:flex-row", "gap-2");
    expect(inner).toContainElement(pickerButton());
    expect(inner).toContainElement(addButton());
  });

  it("the picker lists the ACTIVE topics only, in the order given, and starts on the first", async () => {
    await renderLoaded();

    expect(pickerButton()).toHaveTextContent("📞 โทรหาลูกค้า");
    fireEvent.click(pickerButton());
    const panel = document.querySelector("[data-dropdown-panel]") as HTMLElement;
    // No search box in the panel: three fixed options.
    expect(within(panel).queryByPlaceholderText("ค้นหา...")).not.toBeInTheDocument();
    const options = within(panel).getAllByRole("button").map((b) => b.textContent);
    expect(options).toEqual(["📞 โทรหาลูกค้า", "📦 ส่งของ", "🧾 ทำใบเสนอราคา"]);
    expect(panel.textContent).not.toContain("หัวข้อเก่า");
  });

  it("type + Enter sends the trimmed title to the first active topic, empties the box and reloads", async () => {
    const { fetchMock } = await renderLoaded();
    const listsBefore = listFetches(fetchMock);

    type(titleInput(), "  ซื้อสาย LAN  ");
    fireEvent.submit(quickForm());

    await waitFor(() => expect(postsOf(fetchMock)).toEqual(['{"topicId":1,"title":"ซื้อสาย LAN"}']));
    expect(await screen.findByText(/เพิ่มงาน “ซื้อสาย LAN” แล้ว/)).toBeInTheDocument();
    await waitFor(() => expect(titleInput().value).toBe(""));
    // Fetched again, and the new row is on the board.
    await waitFor(() => expect(listFetches(fetchMock)).toBeGreaterThan(listsBefore));
    expect(await screen.findByRole("heading", { level: 4, name: "ซื้อสาย LAN" })).toBeInTheDocument();
  });

  it("the เพิ่ม button does the same as Enter, and the cursor stays in the box", async () => {
    const { fetchMock } = await renderLoaded();

    type(titleInput(), "โทรกลับคุณวิชัย");
    expect(addButton()).not.toBeDisabled();
    // A real click leaves the focus on the button; the box must get it back.
    addButton().focus();
    fireEvent.click(addButton());

    await waitFor(() => expect(postsOf(fetchMock)).toHaveLength(1));
    await waitFor(() => expect(titleInput().value).toBe(""));
    await waitFor(() => expect(document.activeElement).toBe(titleInput()));
  });

  it("with a topic chip open, the picker follows it and the task goes to that topic", async () => {
    const { fetchMock } = await renderLoaded();

    fireEvent.click(screen.getByRole("button", { name: /^ส่งของ/ }));
    await waitFor(() => expect(pickerButton()).toHaveTextContent("📦 ส่งของ"));

    type(titleInput(), "ส่งของให้คุณสมหญิง");
    fireEvent.submit(quickForm());
    await waitFor(() => expect(postsOf(fetchMock)).toEqual(['{"topicId":2,"title":"ส่งของให้คุณสมหญิง"}']));
    // The chip it was filed under is the open one, so the board stays on it.
    await screen.findByRole("heading", { level: 4, name: "ส่งของให้คุณสมหญิง" });
    expect(screen.getByRole("button", { name: /^ส่งของ/ })).toHaveAttribute("aria-pressed", "true");
  });

  it("another topic picked by hand wins; the board then goes to ทั้งหมด so the new task shows", async () => {
    const { fetchMock } = await renderLoaded();

    fireEvent.click(screen.getByRole("button", { name: /^ส่งของ/ }));
    await waitFor(() => expect(pickerButton()).toHaveTextContent("📦 ส่งของ"));

    pickTopic("🧾 ทำใบเสนอราคา");
    expect(pickerButton()).toHaveTextContent("🧾 ทำใบเสนอราคา");

    type(titleInput(), "เตรียมใบเสนอราคา");
    fireEvent.submit(quickForm());
    await waitFor(() => expect(postsOf(fetchMock)).toEqual(['{"topicId":3,"title":"เตรียมใบเสนอราคา"}']));

    // The open chip (ส่งของ) would have hidden it: back to ทั้งหมด.
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /^ทั้งหมด/ })).toHaveAttribute("aria-pressed", "true")
    );
    expect(await screen.findByRole("heading", { level: 4, name: "เตรียมใบเสนอราคา" })).toBeInTheDocument();
  });

  it("a blank or spaces-only title sends nothing and the button is disabled", async () => {
    const { fetchMock } = await renderLoaded();

    expect(addButton()).toBeDisabled();
    type(titleInput(), "     ");
    expect(addButton()).toBeDisabled();
    fireEvent.submit(quickForm());
    fireEvent.click(addButton());

    // Give a wrongly-sent request every chance to show up.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(postsOf(fetchMock)).toHaveLength(0);
    expect(screen.queryByText(/เพิ่มงาน “/)).not.toBeInTheDocument();
  });

  it("a failed save shows the server's Thai reason, and the text stays", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { fetchMock } = await renderLoaded({
      postFails: { status: 400, error: "หัวข้อนี้ถูกซ่อนไปแล้ว กรุณาเลือกหัวข้ออื่น" },
    });
    const listsBefore = listFetches(fetchMock);

    type(titleInput(), "งานที่เซฟไม่ได้");
    fireEvent.submit(quickForm());

    expect(await screen.findByText(/หัวข้อนี้ถูกซ่อนไปแล้ว กรุณาเลือกหัวข้ออื่น/)).toBeInTheDocument();
    expect(titleInput().value).toBe("งานที่เซฟไม่ได้");
    expect(postsOf(fetchMock)).toHaveLength(1);
    expect(listFetches(fetchMock)).toBe(listsBefore);
    // The button is back, so the admin can try again.
    await waitFor(() => expect(addButton()).not.toBeDisabled());
  });

  it("a server answer with no reason falls back to เพิ่มงานไม่สำเร็จ", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await renderLoaded({ postFails: { status: 500, error: "" } });

    type(titleInput(), "งานที่เซฟไม่ได้");
    fireEvent.submit(quickForm());

    expect(await screen.findByText(/เพิ่มงานไม่สำเร็จ/)).toBeInTheDocument();
    expect(titleInput().value).toBe("งานที่เซฟไม่ได้");
  });

  it("a 401 sends the admin to the login page", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await renderLoaded({ postFails: { status: 401, error: "ไม่ได้เข้าสู่ระบบ" } });
    routerMock.replace.mockClear();

    type(titleInput(), "งานตอนหมดเซสชัน");
    fireEvent.submit(quickForm());

    await waitFor(() => expect(routerMock.replace).toHaveBeenCalled());
    expect(titleInput().value).toBe("งานตอนหมดเซสชัน");
  });

  it("with no active topic the whole line is switched off and says why", async () => {
    await renderLoaded({ topics: [topic(4, "หัวข้อเก่า", "📁", "rose", false)], tasks: [LATE] });

    const input = titleInput();
    expect(input).toBeDisabled();
    expect(input).toHaveAttribute("placeholder", "ยังไม่มีหัวข้อ — เพิ่มหัวข้อที่ “จัดการหัวข้อ” ก่อน");
    expect(pickerButton()).toBeDisabled();
    expect(addButton()).toBeDisabled();
  });

  it("with no topics at all it is switched off the same way", async () => {
    await renderLoaded({ topics: [], tasks: [LATE] });

    expect(titleInput()).toBeDisabled();
    expect(titleInput().getAttribute("placeholder")).toMatch(/^ยังไม่มีหัวข้อ/);
    expect(addButton()).toBeDisabled();
  });

  it("when the topics could not be loaded it is switched off too, without the no-topics words", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await renderLoaded({ topicsFail: true, tasks: [LATE] });

    await waitFor(() => expect(titleInput()).toBeDisabled());
    expect(titleInput().getAttribute("placeholder")).not.toMatch(/ยังไม่มีหัวข้อ/);
    expect(pickerButton()).toBeDisabled();
    expect(addButton()).toBeDisabled();
  });

  it("a hidden search that would not show the new task is cleared; one that would is kept", async () => {
    await renderLoaded();

    // "สมชาย" matches nothing on this board, so the new task would be hidden.
    type(searchBox(), "ไม่มีคำนี้");
    expect(await screen.findByText(/ไม่พบงานที่ตรงกับ/)).toBeInTheDocument();
    type(titleInput(), "คุยกับคุณสมชาย");
    fireEvent.submit(quickForm());
    await screen.findByRole("heading", { level: 4, name: "คุยกับคุณสมชาย" });
    expect(searchBox().value).toBe("");

    // Now a search the new task DOES match stays where it is.
    type(searchBox(), "คุณวิชัย");
    await waitFor(() => expect(screen.queryAllByTestId("task-row")).toHaveLength(0));
    type(titleInput(), "โทรหาคุณวิชัย");
    fireEvent.submit(quickForm());
    await screen.findByRole("heading", { level: 4, name: "โทรหาคุณวิชัย" });
    expect(searchBox().value).toBe("คุณวิชัย");
  });
});

describe("/crm/tasks — search", () => {
  const A = task("a", 1, "ติดตามคุณสมชาย");
  const B = task("b", 2, "ห่อพัสดุ", { detail: "ใส่กล่องใหญ่", dueDate: addDays(TODAY, -2) });
  const C = task("c", 3, "จัดเอกสารให้ครบ", {
    dueDate: addDays(TODAY, 4),
    links: [{ taskId: "c", targetType: "customer", targetId: "c1", label: "บริษัท ตัวอย่าง จำกัด", createdAt: "" }],
  });
  const SEARCHABLE = [A, B, C];

  const rowTitles = () =>
    screen.queryAllByTestId("task-row").map((row) => within(row).getByRole("heading", { level: 4 }).textContent);

  it("has a labelled search box with a magnifier, in both views", async () => {
    await renderLoaded({ tasks: SEARCHABLE }, "ติดตามคุณสมชาย");

    const box = searchBox();
    expect(box).toHaveAttribute("type", "search");
    expect(box).toHaveAttribute("placeholder", "ค้นหางาน");
    expect(box.parentElement?.querySelector('[aria-hidden]')).toHaveTextContent("🔍");

    fireEvent.click(screen.getByRole("button", { name: "เสร็จแล้ว" }));
    expect(searchBox()).toBeInTheDocument();
  });

  it("finds a task by its title", async () => {
    await renderLoaded({ tasks: SEARCHABLE }, "ติดตามคุณสมชาย");
    expect(screen.getByText("3 งาน")).toBeInTheDocument();

    type(searchBox(), "สมชาย");
    expect(rowTitles()).toEqual(["ติดตามคุณสมชาย"]);
    expect(screen.getByText("1 งาน")).toBeInTheDocument();
  });

  it("finds a task by its detail", async () => {
    await renderLoaded({ tasks: SEARCHABLE }, "ติดตามคุณสมชาย");
    type(searchBox(), "กล่องใหญ่");
    expect(rowTitles()).toEqual(["ห่อพัสดุ"]);
    expect(screen.getByText("1 งาน")).toBeInTheDocument();
  });

  it("finds a task by its topic's name", async () => {
    await renderLoaded({ tasks: SEARCHABLE }, "ติดตามคุณสมชาย");
    type(searchBox(), "ส่งของ");
    expect(rowTitles()).toEqual(["ห่อพัสดุ"]);
  });

  it("finds a task by a link's label", async () => {
    await renderLoaded({ tasks: SEARCHABLE }, "ติดตามคุณสมชาย");
    type(searchBox(), "ตัวอย่าง");
    expect(rowTitles()).toEqual(["จัดเอกสารให้ครบ"]);
  });

  it("ignores case and surrounding spaces", async () => {
    const mixed = task("m", 1, "Order ใหม่ ABC");
    await renderLoaded({ tasks: [mixed, A] }, "Order ใหม่ ABC");
    type(searchBox(), "  abc ");
    expect(rowTitles()).toEqual(["Order ใหม่ ABC"]);
  });

  it("the groups and their counts follow the search; a group that empties loses its heading", async () => {
    await renderLoaded({ tasks: SEARCHABLE }, "ติดตามคุณสมชาย");
    expect(screen.getAllByTestId(/^task-group-/)).toHaveLength(3);

    type(searchBox(), "สมชาย");
    const groups = screen.getAllByTestId(/^task-group-/);
    expect(groups.map((g) => g.getAttribute("data-testid"))).toEqual(["task-group-none"]);
    const heading = within(groups[0]).getByRole("heading", { level: 3 });
    expect(heading.lastElementChild).toHaveTextContent("1");
  });

  it("the chips keep the counts of ALL the tasks while a search narrows the rows", async () => {
    await renderLoaded({ tasks: SEARCHABLE }, "ติดตามคุณสมชาย");
    const all = screen.getByRole("button", { name: /^ทั้งหมด/ });
    expect(all).toHaveTextContent("3");

    type(searchBox(), "สมชาย");
    expect(screen.getByRole("button", { name: /^ทั้งหมด/ })).toHaveTextContent("3");
    expect(screen.getByRole("button", { name: /^ส่งของ/ })).toHaveTextContent("1");
    expect(screen.getByText("1 งาน")).toBeInTheDocument();
  });

  it("the search narrows what the open chip shows, it does not replace the chip", async () => {
    await renderLoaded({ tasks: [A, task("a2", 1, "โทรกลับร้านค้า"), B] }, "ติดตามคุณสมชาย");
    fireEvent.click(screen.getByRole("button", { name: /^โทรหาลูกค้า/ }));
    expect(rowTitles()).toHaveLength(2);

    type(searchBox(), "ร้านค้า");
    expect(rowTitles()).toEqual(["โทรกลับร้านค้า"]);
  });

  it("no match: says so with the words typed, and ล้างคำค้นหา brings every row back", async () => {
    await renderLoaded({ tasks: SEARCHABLE }, "ติดตามคุณสมชาย");

    type(searchBox(), "  zzz  ");
    expect(await screen.findByText("ไม่พบงานที่ตรงกับ “zzz”")).toBeInTheDocument();
    expect(screen.queryAllByTestId("task-row")).toHaveLength(0);
    expect(screen.queryAllByTestId(/^task-group-/)).toHaveLength(0);
    expect(screen.getByText("0 งาน")).toBeInTheDocument();

    const clear = screen.getByRole("button", { name: "ล้างคำค้นหา" });
    expect(clear.className).toContain("border-gray-200");
    fireEvent.click(clear);

    expect(searchBox().value).toBe("");
    expect(rowTitles()).toHaveLength(3);
    expect(screen.getByText("3 งาน")).toBeInTheDocument();
    expect(screen.queryByText(/ไม่พบงานที่ตรงกับ/)).not.toBeInTheDocument();
  });

  it("the words typed stay when the view switches to เสร็จแล้ว and back", async () => {
    const done = task("dn", 1, "ปิดงานคุณสมชายแล้ว", { status: "done", completedAt: "2026-12-20T03:00:00.000Z" });
    const doneOther = task("dn2", 2, "ปิดงานอื่น", { status: "done", completedAt: "2026-12-19T03:00:00.000Z" });
    await renderLoaded({ tasks: [...SEARCHABLE, done, doneOther] }, "ติดตามคุณสมชาย");

    type(searchBox(), "สมชาย");
    fireEvent.click(screen.getByRole("button", { name: "เสร็จแล้ว" }));
    await screen.findByText("ปิดงานคุณสมชายแล้ว");
    expect(searchBox().value).toBe("สมชาย");
    // It narrows the done list too.
    expect(rowTitles()).toEqual(["ปิดงานคุณสมชายแล้ว"]);

    fireEvent.click(screen.getByRole("button", { name: "ที่ต้องทำ" }));
    await screen.findByText("ติดตามคุณสมชาย");
    expect(searchBox().value).toBe("สมชาย");
    expect(rowTitles()).toEqual(["ติดตามคุณสมชาย"]);
  });

  it("an empty board says it is empty, not that a search found nothing", async () => {
    await renderLoaded({ tasks: [] }, "ยังไม่มีงานบนกระดาน");
    // The search box is there (an empty board still has the box) ...
    expect(searchBox().value).toBe("");
    // ... but with nothing typed, the empty board never blames a search.
    expect(screen.queryByText(/ไม่พบงานที่ตรงกับ/)).not.toBeInTheDocument();
  });
});

describe("/crm/tasks — on a phone", () => {
  it("the topic chips are ONE row that scrolls sideways, with a fade on the right", async () => {
    await renderLoaded();

    const strip = screen.getByRole("button", { name: /^ทั้งหมด/ }).parentElement as HTMLElement;
    expect(strip).toHaveClass("flex", "gap-2", "overflow-x-auto", "no-scrollbar", "max-sm:pr-8");
    expect(strip).toHaveClass(
      "max-sm:[mask-image:linear-gradient(to_right,black_calc(100%_-_2rem),transparent)]"
    );
    expect(strip).toHaveClass("sm:flex-wrap", "sm:overflow-visible");

    for (const chip of Array.from(strip.children)) {
      expect(chip).toHaveClass("shrink-0", "whitespace-nowrap");
    }
    expect(strip.children.length).toBeGreaterThan(1);
  });

  it("the chip that gets picked is scrolled into view", async () => {
    const scrollIntoView = vi.fn();
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
      configurable: true,
      writable: true,
      value: scrollIntoView,
    });
    try {
      await renderLoaded();
      // The strip appearing is not a pick: the page is not nudged for it.
      expect(scrollIntoView).not.toHaveBeenCalled();

      fireEvent.click(screen.getByRole("button", { name: /^ทำใบเสนอราคา/ }));
      await waitFor(() => expect(scrollIntoView).toHaveBeenCalled());
      expect(scrollIntoView).toHaveBeenLastCalledWith({ block: "nearest", inline: "nearest" });
    } finally {
      delete (HTMLElement.prototype as unknown as Record<string, unknown>).scrollIntoView;
    }
  });

  it("does not break where the browser has no scrollIntoView (it never throws)", async () => {
    await renderLoaded();
    expect(() => fireEvent.click(screen.getByRole("button", { name: /^ส่งของ/ }))).not.toThrow();
    // The page carried on: the chip is on and the quick-add picker followed it.
    expect(screen.getByRole("button", { name: /^ส่งของ/ })).toHaveAttribute("aria-pressed", "true");
    await waitFor(() => expect(pickerButton()).toHaveTextContent("📦 ส่งของ"));
  });

  it("จัดการหัวข้อ is an icon below sm: the words are sr-only there and the button is named", async () => {
    await renderLoaded();

    const manage = screen.getByRole("button", { name: "จัดการหัวข้อ" });
    expect(manage).toHaveAttribute("aria-label", "จัดการหัวข้อ");
    const words = within(manage).getByText("จัดการหัวข้อ");
    expect(words).toHaveClass("sr-only", "sm:not-sr-only");
    expect(manage.textContent).toContain("\u{1F3F7}");
  });

  it("the toolbar is tight: toggle buttons px-3 sm:px-4 and gap-2 between the toggle and the counts", async () => {
    await renderLoaded();

    for (const name of ["ที่ต้องทำ", "เสร็จแล้ว"]) {
      const button = screen.getByRole("button", { name });
      expect(button).toHaveClass("px-3", "sm:px-4");
      expect(button).not.toHaveClass("px-4");
    }
    const left = screen.getByRole("button", { name: "ที่ต้องทำ" }).parentElement?.parentElement;
    expect(left).toHaveClass("flex", "flex-wrap", "items-center", "gap-2");
    expect(left).not.toHaveClass("gap-3");
  });
});

describe("/crm/tasks — the step-4 tick box and undo bar still work on a row", () => {
  it("ticking a row PATCHes done, shows the undo bar, and ยกเลิก brings the row back", async () => {
    const { fetchMock } = await renderLoaded();

    fireEvent.click(screen.getByRole("checkbox", { name: "ติ๊กว่าเสร็จ: งานไม่มีกำหนด" }));
    const bar = await screen.findByRole("status");
    expect(bar).toHaveTextContent("ปิดงาน “งานไม่มีกำหนด” แล้ว");
    await waitFor(() =>
      expect(screen.queryByRole("heading", { level: 4, name: "งานไม่มีกำหนด" })).not.toBeInTheDocument()
    );
    // The group it left has no rows, so its heading went with it.
    expect(screen.queryByTestId("task-group-none")).not.toBeInTheDocument();

    fireEvent.click(within(bar).getByRole("button", { name: "ยกเลิก" }));
    expect(await screen.findByRole("heading", { level: 4, name: "งานไม่มีกำหนด" })).toBeInTheDocument();
    expect(screen.getByTestId("task-group-none")).toBeInTheDocument();
    const patches = fetchMock.mock.calls.filter(([, init]) => init?.method === "PATCH");
    expect(patches.map(([, init]) => String(init?.body))).toEqual(['{"status":"done"}', '{"status":"pending"}']);
  });
});
