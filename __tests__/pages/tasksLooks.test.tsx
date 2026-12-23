/**
 * /crm/tasks — how the "สิ่งที่ต้องทำ" page LOOKS (step 4 of the /crm/tasks work).
 *
 * What was wrong: the title and its sentence appeared twice (page header AND
 * board box), every card carried a "บันทึกเอง" stamp that said nothing, the
 * board sat in a dashed amber frame with every card tinted its topic's colour,
 * and the big green "เสร็จแล้ว" button was louder than the task itself.
 *
 * What is asserted here (the page, rendered whole with `fetch` stubbed):
 *   - one title, one sentence, no stamp anywhere
 *   - no frame, no topic tint — a small coloured dot says the topic instead
 *   - a round tick box instead of the green button; ticking shows an UNDO bar
 *     for 6 seconds instead of a toast
 *   - the buttons and the toggle use the same orange/navy/gray as /crm/alerts
 *
 * Step 5 turned the tall cards into thin rows (`li[data-testid=task-row]`),
 * so "a card" below is a row now; what each test protects is unchanged.
 */
import { render, screen, waitFor, fireEvent, within, act } from "@testing-library/react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { bangkokDateString, formatDisplayDate } from "@/app/lib/dateFormat";
import { PRIMARY_BUTTON, SECONDARY_BUTTON } from "@/app/crm/alerts/alertStyles";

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
const LONG_AGO = "2020-01-01";

type Json = unknown;

function topic(id: number, name: string, icon: string, color: string, isActive = true) {
  return { id, name, icon, color, sortOrder: id, isActive, createdAt: "2026-01-01T00:00:00.000Z" };
}

const TOPICS = [
  topic(1, "โทรหาลูกค้า", "📞", "blue"),
  topic(2, "ส่งของ", "📦", "amber"),
  topic(3, "ทำใบเสนอราคา", "🧾", "green"),
  topic(4, "หัวข้อเก่า", "📁", "rose", false),
];

function task(
  id: string,
  topicId: number,
  title: string,
  over: Record<string, unknown> = {}
) {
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

const T1 = task("t1", 1, "โทรหาคุณสมชาย");
const T2 = task("t2", 2, "ส่งของให้ลูกค้า", { dueDate: LONG_AGO });
const T3 = task("t3", 3, "ทำใบเสนอราคาบริษัท ก", { dueDate: TODAY });
const T4 = task("t4", 4, "งานในหัวข้อเก่า");
const D1 = task("d1", 1, "โทรหาคุณวิชัยแล้ว", {
  status: "done",
  completedAt: "2026-12-17T03:32:00.000Z",
});
const ALL_TASKS = [T1, T2, T3, T4, D1];

function ok(body: Json): Response {
  return { ok: true, status: 200, json: async () => body } as unknown as Response;
}

interface StubOptions {
  topics?: unknown[];
  tasks?: Array<Record<string, unknown>>;
  patchFails?: boolean;
}

/** A tiny stateful server: a PATCH really moves the task between the two lists,
 *  so the board's reload after a tick shows what the real one would. */
function stubFetch({ topics = TOPICS, tasks = ALL_TASKS, patchFails = false }: StubOptions = {}) {
  const status = new Map<string, string>(tasks.map((t) => [String(t.id), String(t.status)]));
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith("/api/admin/task-topics")) return ok(topics);
    const one = url.match(/^\/api\/admin\/tasks\/([^/?]+)$/);
    if (one && init?.method === "PATCH") {
      if (patchFails) {
        return {
          ok: false,
          status: 500,
          json: async () => ({ error: "บันทึกสถานะงานไม่ได้" }),
        } as unknown as Response;
      }
      status.set(one[1], JSON.parse(String(init.body)).status);
      return ok({});
    }
    const list = url.match(/^\/api\/admin\/tasks\?status=(pending|done)$/);
    if (list) {
      return ok(
        tasks
          .filter((t) => status.get(String(t.id)) === list[1])
          .map((t) => ({ ...t, status: status.get(String(t.id)) }))
      );
    }
    return ok([]);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function patchesOf(fetchMock: ReturnType<typeof stubFetch>) {
  return fetchMock.mock.calls
    .filter(([, init]) => init?.method === "PATCH")
    .map(([url, init]) => ({ url: String(url), body: String(init?.body) }));
}

const rowOf = (title: string) =>
  screen.getByRole("heading", { name: title }).closest('[data-testid="task-row"]') as HTMLElement;

const tickBox = (title: string) => screen.getByRole("checkbox", { name: `ติ๊กว่าเสร็จ: ${title}` });

async function renderLoaded(options?: StubOptions) {
  const fetchMock = stubFetch(options);
  const view = render(<TasksPage />);
  await screen.findByText("โทรหาคุณสมชาย");
  return { fetchMock, ...view };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  pushMock.mockClear();
});

describe("/crm/tasks — one title, one sentence, no stamp", () => {
  it("the title is a heading exactly once (the h1) and the board has no h2", async () => {
    await renderLoaded();

    expect(screen.getAllByText("สิ่งที่ต้องทำ")).toHaveLength(1);
    const headings = screen.getAllByRole("heading", { name: "สิ่งที่ต้องทำ" });
    expect(headings).toHaveLength(1);
    expect(headings[0].tagName).toBe("H1");
    expect(screen.queryAllByRole("heading", { level: 2 })).toHaveLength(0);
  });

  it("says its one sentence once; the old long sentence is gone", async () => {
    await renderLoaded();

    expect(screen.getAllByText("งานที่จดไว้เอง อยู่จนกว่าจะติ๊กว่าเสร็จ")).toHaveLength(1);
    expect(
      screen.queryByText(/รายการที่คุณจดไว้เอง ไม่ใช่แจ้งเตือนอัตโนมัติของระบบ/)
    ).not.toBeInTheDocument();
  });

  it("has no บันทึกเอง stamp anywhere — not in the header, the board or on a card", async () => {
    const { container } = await renderLoaded();

    expect(screen.queryAllByText(/บันทึกเอง/)).toHaveLength(0);
    expect(container.textContent).not.toContain("บันทึกเอง");
    // The done view has cards too.
    fireEvent.click(screen.getByRole("button", { name: "เสร็จแล้ว" }));
    await screen.findByText("โทรหาคุณวิชัยแล้ว");
    expect(container.textContent).not.toContain("บันทึกเอง");
  });

  it("keeps the section's accessible name for tests and screen readers", async () => {
    await renderLoaded();
    expect(screen.getByRole("region", { name: "กระดานงานที่บันทึกเอง" })).toBeInTheDocument();
  });
});

describe("/crm/tasks — the page header", () => {
  it("is laid out like /crm/alerts: orange icon box, h1, one sentence, buttons that wrap", async () => {
    await renderLoaded();

    const icon = screen.getByText("📝");
    expect(icon).toHaveClass("w-10", "h-10", "bg-orange-50", "text-orange-600", "rounded-xl");

    const h1 = screen.getByRole("heading", { level: 1, name: "สิ่งที่ต้องทำ" });
    const sentence = screen.getByText("งานที่จดไว้เอง อยู่จนกว่าจะติ๊กว่าเสร็จ");
    // The sentence sits under the title, not beside it.
    expect(h1.compareDocumentPosition(sentence) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    const back = screen.getByRole("link", { name: /กลับไปหน้าแจ้งเตือน/ });
    const buttons = back.closest(".flex-wrap.items-center.gap-3");
    expect(buttons).not.toBeNull();
    // The admin home buttons ride in the same wrapping group.
    expect(buttons).toContainElement(screen.getByRole("link", { name: /กลับหน้าระบบจัดการ/ }));
  });

  it("is not sticky, and uses the py-4 band", async () => {
    await renderLoaded();

    const h1 = screen.getByRole("heading", { level: 1 });
    for (let el: HTMLElement | null = h1; el; el = el.parentElement) {
      expect(el.className).not.toMatch(/\bsticky\b/);
    }
    expect(h1.closest(".py-4")).not.toBeNull();
  });

  it("still leads back to /crm/alerts and to the admin home", async () => {
    await renderLoaded();

    expect(screen.getByRole("link", { name: /กลับไปหน้าแจ้งเตือน/ })).toHaveAttribute(
      "href",
      "/crm/alerts"
    );
    expect(screen.getByRole("link", { name: /กลับหน้าระบบจัดการ/ })).toHaveAttribute("href", "/lol");
  });

  it("leaves room at the bottom for the site-wide bell (pb-32 on the outer div)", async () => {
    const { container } = await renderLoaded();
    expect(container.firstElementChild).toHaveClass("min-h-screen", "pb-32");
  });
});

describe("/crm/tasks — the toolbar row", () => {
  it("holds the toggle, the counts, จัดการหัวข้อ and the create button in ONE wrapping row", async () => {
    await renderLoaded();

    const toggle = screen.getByRole("button", { name: "ที่ต้องทำ" });
    const create = screen.getByRole("button", { name: /สร้างงานใหม่/ });
    const manage = screen.getByRole("button", { name: /จัดการหัวข้อ/ });

    const row = create.closest(".justify-between");
    expect(row).not.toBeNull();
    expect(row).toHaveClass("flex", "flex-wrap", "items-center", "justify-between", "gap-3");
    expect(row).toContainElement(toggle);
    expect(row).toContainElement(manage);
    expect(row).toContainElement(screen.getByText("4 งาน"));
    expect(row).toContainElement(screen.getByText("ถึงกำหนดแล้ว 2"));
  });

  it("styles the buttons like /crm/alerts: orange with NAVY words, and white with a gray border", async () => {
    await renderLoaded();

    const create = screen.getByRole("button", { name: /สร้างงานใหม่/ });
    expect(create).toHaveClass("bg-[var(--brand-orange)]", "text-[var(--brand-navy)]");
    expect(create).toHaveClass(...PRIMARY_BUTTON.split(" "));

    const manage = screen.getByRole("button", { name: /จัดการหัวข้อ/ });
    expect(manage).toHaveClass(...SECONDARY_BUTTON.split(" "));
  });

  it("makes the toggle look like the alerts tab strip", async () => {
    await renderLoaded();

    const pending = screen.getByRole("button", { name: "ที่ต้องทำ" });
    const done = screen.getByRole("button", { name: "เสร็จแล้ว" });
    expect(pending).toHaveAttribute("aria-pressed", "true");
    expect(done).toHaveAttribute("aria-pressed", "false");

    expect(pending.parentElement).toHaveClass("inline-flex", "bg-gray-100", "rounded-2xl", "p-1");
    expect(pending).toHaveClass("bg-white", "text-[var(--brand-orange-text)]", "shadow-sm");
    expect(done).toHaveClass("text-gray-600", "hover:bg-gray-200/50");
    expect(done).not.toHaveClass("text-[var(--brand-orange-text)]");
  });
});

describe("/crm/tasks — no frame, calm colours", () => {
  it("the section has no border, no dashed border, no amber background", async () => {
    await renderLoaded();

    const board = screen.getByRole("region", { name: "กระดานงานที่บันทึกเอง" });
    expect(board.className).not.toContain("border-dashed");
    expect(board.className).not.toContain("bg-amber-50");
    expect(board.className).not.toMatch(/\bborder(-\d)?\b/);
    expect(board.className).not.toMatch(/\bbg-/);
  });

  it("no card carries a topic tint", async () => {
    await renderLoaded();

    const tint = /^bg-(blue|amber|green|rose|purple|teal|slate)-50$/;
    for (const row of screen.getAllByTestId("task-row")) {
      for (const el of [row, ...Array.from(row.querySelectorAll<HTMLElement>("*"))]) {
        for (const cls of Array.from(el.classList)) expect(cls).not.toMatch(tint);
      }
    }
  });

  it("a card is white with a gray border; an overdue pending one has a red border", async () => {
    await renderLoaded();

    const normal = rowOf("โทรหาคุณสมชาย");
    expect(normal).toHaveClass("bg-white", "border", "border-gray-100", "rounded-xl", "px-3", "py-2.5");
    expect(normal).toHaveClass("shadow-sm", "hover:shadow-md");
    expect(normal).not.toHaveClass("border-red-200");

    const overdue = rowOf("ส่งของให้ลูกค้า");
    expect(overdue).toHaveClass("bg-white", "border", "border-red-200", "rounded-xl");
    expect(overdue).not.toHaveClass("border-gray-100");

    // Due TODAY is amber on the marker only — the card's border stays gray.
    expect(rowOf("ทำใบเสนอราคาบริษัท ก")).toHaveClass("border-gray-100");
  });

  it("a row's topic label has a dot in the topic's colour and no tinted background", async () => {
    await renderLoaded();

    const pill = within(rowOf("โทรหาคุณสมชาย")).getByText("โทรหาลูกค้า");
    // Step 5: the topic is plain words on the row's small gray line, not a pill.
    expect(pill.closest(".text-xs")).toHaveClass("text-gray-500");
    expect(pill.className).not.toMatch(/\bbg-/);
    expect(pill.querySelector(".bg-blue-500")).not.toBeNull();
    expect(within(rowOf("ส่งของให้ลูกค้า")).getByText("ส่งของ").querySelector(".bg-amber-500")).not.toBeNull();
    expect(
      within(rowOf("ทำใบเสนอราคาบริษัท ก")).getByText("ทำใบเสนอราคา").querySelector(".bg-green-500")
    ).not.toBeNull();
  });

  it("a hidden topic's card says (ซ่อนอยู่) and its chip keeps a dashed border", async () => {
    await renderLoaded();

    expect(within(rowOf("งานในหัวข้อเก่า")).getByText("(ซ่อนอยู่)")).toBeInTheDocument();
    const chip = screen.getByRole("button", { name: /หัวข้อเก่า/ });
    expect(chip).toHaveClass("border-dashed");
    expect(chip.querySelector(".bg-rose-500")).not.toBeNull();
  });

  it("every topic colour has its own dot; an unknown colour falls back to slate", async () => {
    const colours: Array<[string, string]> = [
      ["blue", "bg-blue-500"],
      ["amber", "bg-amber-500"],
      ["green", "bg-green-500"],
      ["rose", "bg-rose-500"],
      ["purple", "bg-purple-500"],
      ["teal", "bg-teal-500"],
      ["slate", "bg-slate-400"],
      ["not-a-colour", "bg-slate-400"],
    ];
    const topics = colours.map(([color], i) => topic(i + 1, `หัวข้อ${i + 1}`, "📌", color));
    const tasks = colours.map(([color], i) => ({
      ...task(`c${i + 1}`, 1, `งานสี${i + 1}`),
      topicId: i + 1,
      topicName: `หัวข้อ${i + 1}`,
      topicColor: color,
    }));
    stubFetch({ topics, tasks });
    render(<TasksPage />);
    await screen.findByText("งานสี1");

    colours.forEach(([, dot], i) => {
      const pill = within(rowOf(`งานสี${i + 1}`)).getByText(`หัวข้อ${i + 1}`);
      expect(pill.querySelector(`.${dot}`), `card dot for ${colours[i][0]}`).not.toBeNull();
      const chip = screen.getByRole("button", { name: new RegExp(`หัวข้อ${i + 1}`) });
      expect(chip.querySelector(`.${dot}`), `chip dot for ${colours[i][0]}`).not.toBeNull();
    });
  });

  it("chips: unselected are white; the selected one is orange-tinted", async () => {
    await renderLoaded();

    const all = screen.getByRole("button", { name: /ทั้งหมด/ });
    const calls = screen.getByRole("button", { name: /โทรหาลูกค้า/ });
    expect(all).toHaveAttribute("aria-pressed", "true");
    expect(all).toHaveClass("bg-orange-50", "border-orange-300", "text-[var(--brand-orange-text)]");
    expect(all.querySelector(".bg-orange-100.text-orange-700")).not.toBeNull();

    expect(calls).toHaveClass("bg-white", "border-gray-200", "text-gray-700", "hover:bg-gray-50");
    expect(calls.querySelector(".bg-gray-100.text-gray-600")).not.toBeNull();

    fireEvent.click(calls);
    expect(calls).toHaveAttribute("aria-pressed", "true");
    expect(calls).toHaveClass("bg-orange-50", "border-orange-300", "text-[var(--brand-orange-text)]");
    expect(all).toHaveClass("bg-white");
    expect(all).not.toHaveClass("bg-orange-50");
  });

  it("the create-in-this-topic button is white and dashed, while the main one stays orange", async () => {
    await renderLoaded();

    fireEvent.click(screen.getByRole("button", { name: /โทรหาลูกค้า/ }));

    const main = screen.getByRole("button", { name: /^สร้างงานใน\s*“โทรหาลูกค้า”/ });
    expect(main).toHaveClass(...PRIMARY_BUTTON.split(" "));

    const inTopic = screen.getByRole("button", { name: /สร้างงานในหัวข้อ/ });
    expect(inTopic).toHaveClass(
      "bg-white",
      "border",
      "border-dashed",
      "border-gray-300",
      "text-gray-700",
      "hover:bg-gray-50"
    );
    expect(inTopic.className).not.toContain("amber");
  });

  it("due markers: red only for late, amber for today; the date text follows", async () => {
    await renderLoaded();

    const late = rowOf("ส่งของให้ลูกค้า");
    expect(within(late).getByText(/เลยกำหนด/)).toHaveClass("bg-red-50", "text-red-700");
    expect(within(late).getByText(formatDisplayDate(LONG_AGO))).toHaveClass("text-red-600");

    const today = rowOf("ทำใบเสนอราคาบริษัท ก");
    expect(within(today).getByText(/ถึงกำหนดวันนี้/)).toHaveClass("bg-amber-100", "text-amber-800");
    expect(within(today).getByText(formatDisplayDate(TODAY))).toHaveClass("text-amber-700");

    const plain = rowOf("โทรหาคุณสมชาย");
    expect(within(plain).getByText("ไม่มีกำหนด")).toHaveClass("text-gray-700");
    // Nobody wears a marker pill when there is nothing urgent.
    expect(within(plain).queryByText(/เลยกำหนด|ถึงกำหนดวันนี้/)).not.toBeInTheDocument();
  });
});

describe("/crm/tasks — a tick box instead of the green button", () => {
  it("every pending task has a round tick box, named after the task, unchecked", async () => {
    await renderLoaded();

    for (const title of ["โทรหาคุณสมชาย", "ส่งของให้ลูกค้า", "ทำใบเสนอราคาบริษัท ก", "งานในหัวข้อเก่า"]) {
      const box = tickBox(title);
      expect(box).toHaveAttribute("aria-checked", "false");
      expect(box).toHaveAttribute("type", "button");
      expect(box).not.toBeDisabled();
    }
  });

  it("the circle is 24px and its tap area is at least 40 by 40", async () => {
    await renderLoaded();

    const box = tickBox("โทรหาคุณสมชาย");
    expect(box).toHaveClass("p-2", "-m-2");
    const circle = box.querySelector("span");
    expect(circle).not.toBeNull();
    expect(circle).toHaveClass("w-6", "h-6", "rounded-full", "border-2");
    expect(circle).toHaveClass("border-gray-300", "bg-white");
  });

  it("sits on the title's line: the title row is a flex row with gap-3", async () => {
    await renderLoaded();

    const row = tickBox("โทรหาคุณสมชาย").parentElement;
    expect(row).toHaveClass("flex", "items-start", "gap-3");
    expect(row).toContainElement(screen.getByRole("heading", { name: "โทรหาคุณสมชาย" }));
  });

  it("no card has a button called เสร็จแล้ว or เปิดใหม่; the toggle outside the cards stays", async () => {
    await renderLoaded();

    for (const row of screen.getAllByTestId("task-row")) {
      expect(within(row).queryAllByRole("button", { name: /เสร็จแล้ว|เปิดใหม่/ })).toHaveLength(0);
    }
    expect(screen.getByRole("button", { name: "เสร็จแล้ว" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "เสร็จแล้ว" }));
    await screen.findByText("โทรหาคุณวิชัยแล้ว");
    for (const row of screen.getAllByTestId("task-row")) {
      expect(within(row).queryAllByRole("button", { name: /เสร็จแล้ว|เปิดใหม่/ })).toHaveLength(0);
    }
  });

  it("edit and delete stay, small, with a name for screen readers", async () => {
    await renderLoaded();

    const card = within(rowOf("โทรหาคุณสมชาย"));
    const edit = card.getByRole("button", { name: "แก้ไขงาน" });
    const del = card.getByRole("button", { name: "ลบงาน" });
    expect(edit).toHaveAttribute("title", "แก้ไขงาน");
    expect(del).toHaveAttribute("title", "ลบงาน");
    expect(edit).toHaveClass(...SECONDARY_BUTTON.split(" "));
    expect(del).toHaveClass(...SECONDARY_BUTTON.split(" "));
    // On the right of the row (step 5; they used to sit at the bottom right of a card).
    expect(edit.parentElement).toHaveClass("shrink-0", "flex", "gap-1.5");
    expect(edit.parentElement).toContainElement(del);
  });

  it("a task whose topic is gone offers ย้ายหัวข้อ, named for the screen reader", async () => {
    // What the API sends for a task whose topic row is really gone.
    const orphan = { ...task("o1", 1, "งานกำพร้า"), topicId: 99, topicName: "ไม่ระบุหัวข้อ" };
    stubFetch({ tasks: [orphan] });
    render(<TasksPage />);
    await screen.findByText("งานกำพร้า");

    const edit = within(rowOf("งานกำพร้า")).getByRole("button", {
      name: "แก้ไขงาน / ย้ายไปหัวข้ออื่น",
    });
    expect(edit).toHaveTextContent("ย้ายหัวข้อ");
  });
});

describe("/crm/tasks — ticking a task shows an undo bar, not a toast", () => {
  it("PATCHes status done, then shows a status bar with ยกเลิก — and no success toast", async () => {
    const { fetchMock } = await renderLoaded();

    fireEvent.click(tickBox("โทรหาคุณสมชาย"));

    const bar = await screen.findByRole("status");
    expect(bar).toHaveAttribute("aria-live", "polite");
    expect(bar).toHaveTextContent("ปิดงาน “โทรหาคุณสมชาย” แล้ว");
    expect(within(bar).getByRole("button", { name: "ยกเลิก" })).toBeInTheDocument();

    expect(patchesOf(fetchMock)).toEqual([{ url: "/api/admin/tasks/t1", body: '{"status":"done"}' }]);
    expect(screen.queryByText(/ปิดงานเป็นสำเร็จแล้ว/)).not.toBeInTheDocument();
    // The task left the pending list after the reload.
    await waitFor(() =>
      expect(screen.queryByRole("heading", { name: "โทรหาคุณสมชาย" })).not.toBeInTheDocument()
    );
  });

  it("the bar floats above the bell and the toast and looks like a navy snackbar", async () => {
    await renderLoaded();
    fireEvent.click(tickBox("โทรหาคุณสมชาย"));
    const bar = await screen.findByRole("status");

    // 96px up on a phone (full width), 112px up at the right from md: above the
    // site-wide bell (top edge 88 / 96px) and above the corner toast.
    expect(bar).toHaveClass("fixed", "bottom-24", "left-4", "right-4");
    expect(bar).toHaveClass("md:left-auto", "md:right-6", "md:bottom-28", "md:w-96");
    expect(bar).toHaveClass("z-[95]", "bg-[var(--brand-navy)]", "text-white", "rounded-xl", "shadow-lg");
    expect(bar).toHaveClass("px-4", "py-3", "flex", "items-center", "gap-3");
    expect(within(bar).getByRole("button", { name: "ยกเลิก" })).toHaveClass(
      "text-[var(--brand-orange)]",
      "font-bold",
      "whitespace-nowrap"
    );
  });

  it("a toast that appears while the bar is up cannot cover it (bar: bottom-24 / md:bottom-28)", async () => {
    await renderLoaded();
    fireEvent.click(tickBox("โทรหาคุณสมชาย"));
    const bar = await screen.findByRole("status");

    // A toast now: quick-add another task while the 6 seconds are running.
    fireEvent.change(screen.getByRole("textbox", { name: "งานใหม่" }), {
      target: { value: "งานที่เพิ่มระหว่างรอ" },
    });
    fireEvent.submit(screen.getByRole("form", { name: "เพิ่มงานด่วน" }));
    const toast = (await screen.findByText(/เพิ่มงาน “งานที่เพิ่มระหว่างรอ” แล้ว/)).parentElement as HTMLElement;
    expect(bar).toBeInTheDocument();

    // The toast is the shared corner one: 24px up, about 48px tall.
    expect(toast).toHaveClass("fixed", "bottom-6", "right-6");
    const TOAST_TOP_PX = 6 * 4 + 48;

    // The bar sits higher on both screen sizes, so the toast never covers its ยกเลิก.
    expect(bar).toHaveClass("bottom-24", "md:bottom-28");
    expect(bar.className).not.toMatch(/(^|\s)(md:)?bottom-(6|8|10)(\s|$)/);
    const offsets = (prefix: string) =>
      Array.from(bar.classList)
        .filter((cls) => cls.startsWith(`${prefix}bottom-`))
        .map((cls) => Number(cls.slice(`${prefix}bottom-`.length)) * 4);
    expect(offsets("")).toEqual([96]);
    expect(offsets("md:")).toEqual([112]);
    for (const px of [...offsets(""), ...offsets("md:")]) expect(px).toBeGreaterThan(TOAST_TOP_PX);
    // It is also above the bell (top edge 88px from the bottom on a phone, 96 from md).
    expect(offsets("")[0]).toBeGreaterThan(88);
    expect(offsets("md:")[0]).toBeGreaterThan(96);
    expect(within(bar).getByRole("button", { name: "ยกเลิก" })).toBeInTheDocument();
  });

  it("ยกเลิก PATCHes status pending for the same task and the bar goes at once", async () => {
    const { fetchMock } = await renderLoaded();

    fireEvent.click(tickBox("โทรหาคุณสมชาย"));
    const bar = await screen.findByRole("status");
    fireEvent.click(within(bar).getByRole("button", { name: "ยกเลิก" }));

    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    await waitFor(() =>
      expect(patchesOf(fetchMock)).toEqual([
        { url: "/api/admin/tasks/t1", body: '{"status":"done"}' },
        { url: "/api/admin/tasks/t1", body: '{"status":"pending"}' },
      ])
    );
    // The existing "reopened" toast, and the task is back on the board.
    expect(await screen.findByText(/เปิดงานกลับมาแล้ว/)).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "โทรหาคุณสมชาย" })).toBeInTheDocument();
  });

  it("hides by itself after 6 seconds — and is still there at 5.9", async () => {
    await renderLoaded();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

    fireEvent.click(tickBox("โทรหาคุณสมชาย"));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByRole("status")).toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5900);
    });
    expect(screen.getByRole("status")).toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("ticking a second task replaces the bar — only the latest one is offered", async () => {
    await renderLoaded();

    fireEvent.click(tickBox("โทรหาคุณสมชาย"));
    expect(await screen.findByRole("status")).toHaveTextContent("ปิดงาน “โทรหาคุณสมชาย” แล้ว");
    await waitFor(() =>
      expect(screen.queryByRole("heading", { name: "โทรหาคุณสมชาย" })).not.toBeInTheDocument()
    );

    fireEvent.click(tickBox("ส่งของให้ลูกค้า"));
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent("ปิดงาน “ส่งของให้ลูกค้า” แล้ว")
    );
    expect(screen.getAllByRole("status")).toHaveLength(1);
    expect(screen.queryByText(/ปิดงาน “โทรหาคุณสมชาย” แล้ว/)).not.toBeInTheDocument();
  });

  it("a failed tick shows the error toast and NO undo bar", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { fetchMock } = await renderLoaded({ patchFails: true });

    fireEvent.click(tickBox("โทรหาคุณสมชาย"));

    expect(await screen.findByText(/บันทึกสถานะงานไม่ได้/)).toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(patchesOf(fetchMock)).toHaveLength(1);
    // Still pending, and tickable again.
    await waitFor(() => expect(tickBox("โทรหาคุณสมชาย")).not.toBeDisabled());
    expect(tickBox("โทรหาคุณสมชาย")).toHaveAttribute("aria-checked", "false");
  });
});

describe("/crm/tasks — the เสร็จแล้ว view", () => {
  async function openDoneView(options?: StubOptions) {
    const loaded = await renderLoaded(options);
    fireEvent.click(screen.getByRole("button", { name: "เสร็จแล้ว" }));
    await screen.findByText("โทรหาคุณวิชัยแล้ว");
    return loaded;
  }

  it("a done task's box is ticked, named เปิดงานกลับมา, and its title is struck through", async () => {
    await openDoneView();

    const box = screen.getByRole("checkbox", { name: "เปิดงานกลับมา: โทรหาคุณวิชัยแล้ว" });
    expect(box).toHaveAttribute("aria-checked", "true");
    expect(box.querySelector("span")).toHaveClass("bg-emerald-500", "border-emerald-500", "text-white");
    expect(box.querySelector("span")).toHaveTextContent("✓");

    const title = screen.getByRole("heading", { name: "โทรหาคุณวิชัยแล้ว" });
    expect(title).toHaveClass("line-through", "text-gray-500");
  });

  it("clicking it reopens the task: PATCH pending, the existing toast, and NO undo bar", async () => {
    const { fetchMock } = await openDoneView();

    fireEvent.click(screen.getByRole("checkbox", { name: "เปิดงานกลับมา: โทรหาคุณวิชัยแล้ว" }));

    await waitFor(() =>
      expect(patchesOf(fetchMock)).toEqual([{ url: "/api/admin/tasks/d1", body: '{"status":"pending"}' }])
    );
    expect(await screen.findByText(/เปิดงานกลับมาแล้ว/)).toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });
});
