/**
 * Finding an appointment without scrolling past a long call log: the
 * appointments sit ABOVE บันทึกลูกค้า, and old ones are folded away so that
 * they do not push the note down in turn.
 */
import { render, screen, fireEvent, waitFor, cleanup, within } from "@testing-library/react";
import { describe, it, expect, vi, afterEach } from "vitest";
import CustomerCallScheduleSection from "@/app/components/modals/CustomerCallScheduleSection";
import CustomerDetailsModal from "@/app/components/modals/CustomerDetailsModal";
import type { Customer } from "@/app/lib/types";

type Status = "pending" | "completed" | "cancelled";

const call = (id: string, status: Status, scheduledDate: string, customerId = "c1") => ({
  id,
  customerId,
  equipmentId: null,
  scheduleType: "phone_call",
  scheduledDate,
  status,
  notes: `นัด-${id}`,
});

const pendingCalls = (count: number) =>
  Array.from({ length: count }, (_, i) => call(`p${i + 1}`, "pending", `2027-0${i + 1}-01`));
const OLD = [1, 2, 3, 4].map((n) => call(`d${n}`, n === 2 ? "cancelled" : "completed", `2026-0${n}-01`));

/** A server that holds the appointments, so a delete really removes one. */
function mockServer(initial: ReturnType<typeof call>[]) {
  let rows = [...initial];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (init?.method === "DELETE") {
      rows = rows.filter((r) => !url.endsWith(`/${r.id}`));
      return { ok: true, status: 200, json: async () => ({}) } as unknown as Response;
    }
    const custId = /customerId=([^&]+)/.exec(url)?.[1];
    return { ok: true, status: 200, json: async () => rows.filter((r) => r.customerId === custId) } as unknown as Response;
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

/** The rows on screen, by their notes, top to bottom. */
const rowIds = () => screen.queryAllByText(/^นัด-/).map((el) => el.textContent!.replace("นัด-", ""));
const moreButton = () => screen.queryByRole("button", { name: /ดูนัดที่ผ่านมา/ });
const lessButton = () => screen.queryByRole("button", { name: "ย่อนัดที่ผ่านมา" });

async function renderSection(rows: ReturnType<typeof call>[]) {
  const fetchMock = mockServer(rows);
  const view = render(<CustomerCallScheduleSection customerId="c1" />);
  await screen.findAllByText(/^นัด-/);
  return { fetchMock, ...view };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the appointments list", () => {
  it("lists pending first, earliest first, then the others, newest first", async () => {
    await renderSection([OLD[0], call("late", "pending", "2027-05-01"), OLD[3], call("early", "pending", "2026-02-01")]);
    fireEvent.click(moreButton()!);
    expect(rowIds()).toEqual(["early", "late", "d4", "d1"]);
  });

  it.each([
    [0, ["d4", "d3", "d2"], 1],
    [2, ["p1", "p2", "d4"], 3],
    [3, ["p1", "p2", "p3"], 4],
    [5, ["p1", "p2", "p3", "p4", "p5"], 4],
  ])("with %i pending: the rest are behind a button that counts them", async (count, shown, hidden) => {
    await renderSection([...OLD, ...pendingCalls(count)]);
    expect(rowIds()).toEqual(shown);

    const more = moreButton()!;
    expect(more).toHaveTextContent(`ดูนัดที่ผ่านมาอีก ${hidden} นัด`);
    expect(more).toHaveAttribute("type", "button");
    expect(more).toHaveAttribute("aria-expanded", "false");

    fireEvent.click(more);
    expect(rowIds()).toEqual([...shown, ...["d4", "d3", "d2", "d1"].filter((id) => !shown.includes(id))]);
    expect(moreButton()).not.toBeInTheDocument();
    expect(lessButton()).toHaveAttribute("aria-expanded", "true");

    fireEvent.click(lessButton()!);
    expect(rowIds()).toEqual(shown);
    expect(moreButton()).toHaveAttribute("aria-expanded", "false");
  });

  it.each([
    ["3 old ones", OLD.slice(0, 3)],
    ["3 pending", pendingCalls(3)],
    ["5 pending, nothing old", pendingCalls(5)],
    ["2 pending and 1 old", [...pendingCalls(2), OLD[0]]],
  ])("has no button when nothing is hidden (%s)", async (_name, rows) => {
    await renderSection(rows);
    expect(rowIds()).toHaveLength(rows.length);
    expect(moreButton()).not.toBeInTheDocument();
    expect(lessButton()).not.toBeInTheDocument();
  });

  it("is folded again for a different customer, and on coming back", async () => {
    const second = [1, 2, 3, 4].map((n) => call(`b${n}`, "completed", `2026-0${n}-01`, "c2"));
    const { rerender } = await renderSection([...OLD, ...second]);
    fireEvent.click(moreButton()!);

    rerender(<CustomerCallScheduleSection customerId="c2" />);
    await screen.findByText("นัด-b4");
    expect(rowIds()).toEqual(["b4", "b3", "b2"]);
    expect(moreButton()).toHaveAttribute("aria-expanded", "false");

    rerender(<CustomerCallScheduleSection customerId="c1" />);
    await screen.findByText("นัด-d4");
    expect(rowIds()).toEqual(["d4", "d3", "d2"]);
  });

  it("an old row can be deleted once shown, and the list stays open after the refetch", async () => {
    const { fetchMock } = await renderSection([...OLD, ...pendingCalls(3)]);
    expect(screen.queryByText("นัด-d2")).not.toBeInTheDocument();
    fireEvent.click(moreButton()!);

    // d2 is the cancelled one: the ordinary delete question.
    const row = screen.getByText("นัด-d2").closest(".rounded-xl") as HTMLElement;
    fireEvent.click(within(row).getByTitle("ลบนัดหมาย"));
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "ลบ" }));

    await waitFor(() => expect(screen.queryByText("นัด-d2")).not.toBeInTheDocument());
    expect(fetchMock.mock.calls.some(([url, init]) => String(url) === "/api/admin/schedules/d2" && init?.method === "DELETE")).toBe(true);
    expect(rowIds()).toEqual(["p1", "p2", "p3", "d4", "d3", "d1"]);
    expect(lessButton()).toHaveAttribute("aria-expanded", "true");
  });
});

describe("the appointments in the customer window", () => {
  const NOTE = `${"โทรติดตามแล้ว ลูกค้าขอเวลา\n".repeat(700)}นัดล่าสุด: ส่งใบเสนอราคา`;
  const CUSTOMER: Customer = {
    id: "c1",
    companyId: "co1",
    companyName: "บริษัท ก",
    name: "สมชาย ใจดี",
    department: "ฝ่ายแล็บ",
    phone: "020000000",
    email: "somchai@example.com",
    note: NOTE,
  };

  async function renderWindow() {
    mockServer(pendingCalls(1));
    render(<CustomerDetailsModal customer={CUSTOMER} onClose={vi.fn()} onSaved={vi.fn()} showToast={vi.fn()} />);
    await screen.findByText("นัด-p1");
    return screen.getByRole("dialog", { name: "สมชาย ใจดี" });
  }

  it("come before บันทึกลูกค้า, which is still shown whole", async () => {
    const dialog = await renderWindow();
    const calls = screen.getByText("📞 นัดหมายโทรติดตาม", { selector: "h3" });
    const note = screen.getByText("บันทึกลูกค้า", { selector: "h3" });
    expect(calls.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const paragraph = Array.from(dialog.querySelectorAll("p")).find((el) => el.textContent === NOTE)!;
    expect(paragraph).toBeDefined();
    expect(paragraph.className).not.toMatch(/line-clamp|truncate|max-h-/);
  });

  it("keeps its own windows out of the spaced column, so their backdrop covers the whole screen", async () => {
    const dialog = await renderWindow();
    const body = dialog.querySelector(".overflow-y-auto") as HTMLElement;
    fireEvent.click(screen.getByRole("button", { name: "+ เพิ่มนัดหมาย" }));
    const overlay = screen.getByRole("dialog", { name: "เพิ่มนัดหมายโทรติดตาม" }).parentElement!;
    // `space-y-4` gives every direct child but the last a bottom margin, which
    // on a `fixed inset-0` overlay leaves a strip of the page uncovered.
    expect(overlay.parentElement).not.toBe(body);
    expect(body.children).toHaveLength(3);
  });
});
