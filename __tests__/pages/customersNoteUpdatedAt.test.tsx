/**
 * /customers — "อัปเดตล่าสุด" column and order (add-customer-note-updated-at).
 *
 * GET /api/customers still answers in createdAt order (other pages' dropdowns
 * read it), so every ordering assertion here feeds the rows in THAT order and
 * checks the page re-sorts them itself.
 */
import { render, screen, waitFor, fireEvent, within } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import Customers from "@/app/customers/page";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/customers",
  useSearchParams: () => new URLSearchParams(),
  notFound: vi.fn(),
  redirect: vi.fn(),
}));
vi.mock("@/app/context/AuthContext", () => ({
  useAuth: () => ({ isLoggedIn: true, isLoading: false }),
}));
vi.mock("@/app/customers/EquipmentTab", () => ({ default: () => <div /> }));
vi.mock("@/app/components/modals/CustomerCallScheduleSection", () => ({ default: () => <div /> }));
vi.mock("@/app/lib/xlsxExport", () => ({ downloadExcel: vi.fn() }));

const base = { companyId: "co1", companyName: "บริษัท ก", department: "", phone: "", email: "" };

// createdAt DESC — the order the API really returns.
const NEWEST_NO_NOTE = {
  ...base,
  id: "c-empty",
  name: "ไม่มีบันทึก",
  note: "",
  createdAt: "2026-09-20T00:00:00.000Z",
  noteUpdatedAt: null,
};
const CALLED_LAST_WEEK = {
  ...base,
  id: "c-week",
  name: "โทรสัปดาห์ก่อน",
  note: "16/9/26 โทรติดตาม",
  createdAt: "2026-08-01T00:00:00.000Z",
  noteUpdatedAt: "2026-09-16T03:00:00.000Z",
};
const CALLED_TODAY = {
  ...base,
  id: "c-today",
  name: "โทรวันนี้",
  note: "24/9/26 โทรคุยเรื่องเวอร์เนีย",
  createdAt: "2025-01-01T00:00:00.000Z",
  noteUpdatedAt: "2026-09-24T07:30:00.000Z", // 14:30 Bangkok
};

function mockFetch(
  putResponse?: { noteUpdatedAt: string | null },
  list: unknown[] = [NEWEST_NO_NOTE, CALLED_LAST_WEEK, CALLED_TODAY]
) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === "/api/customers") {
      return { ok: true, status: 200, json: async () => list };
    }
    if (url.startsWith("/api/customers/") && init?.method === "PUT") {
      return { ok: true, status: 200, json: async () => ({ success: true, ...putResponse }) };
    }
    return { ok: true, status: 200, json: async () => [] };
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

/** Customer names in the order the customers table shows them. */
function customerOrder(): string[] {
  const table = screen.getByText("บันทึกล่าสุด").closest("table")!;
  return within(table)
    .getAllByRole("row")
    .slice(1)
    .map((r) => r.querySelector("p.font-semibold")?.textContent ?? "");
}

beforeEach(() => {
  window.history.replaceState({}, "", "/customers");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("/customers — อัปเดตล่าสุด", () => {
  it("lists the most recently updated note first and an empty note last", async () => {
    mockFetch();
    render(<Customers />);
    await screen.findByText("โทรวันนี้");

    expect(customerOrder()).toEqual(["โทรวันนี้", "โทรสัปดาห์ก่อน", "ไม่มีบันทึก"]);
  });

  it("shows when the note was last updated, in Bangkok time, and '-' for no note", async () => {
    mockFetch();
    render(<Customers />);
    await screen.findByText("โทรวันนี้");

    const cells = screen.getAllByTestId("customer-note-updated-at").map((c) => c.textContent);
    expect(cells).toEqual(["24 ก.ย. 2569 14:30", "16 ก.ย. 2569 10:00", "-"]);
  });

  it("lays the date out so one- and two-digit days line up", async () => {
    // "5 Sep" was narrower than "13 Sep", pushing that row's month, year and
    // time out of line. Zero-padded day + tabular digits + a fixed-width month.
    const ONE_DIGIT_DAY = { ...CALLED_LAST_WEEK, id: "c-5th", name: "วันที่ห้า", noteUpdatedAt: "2026-09-05T13:25:00.000Z" };
    mockFetch(undefined, [CALLED_TODAY, ONE_DIGIT_DAY]);
    render(<Customers />);
    await screen.findByText("วันที่ห้า");

    const cells = screen.getAllByTestId("customer-note-updated-at");
    expect(cells.map((c) => c.textContent)).toEqual(["24 ก.ย. 2569 14:30", "05 ก.ย. 2569 20:25"]);
    for (const cell of cells) {
      expect(cell.className).toContain("tabular-nums");
      const month = cell.querySelector("span.inline-block");
      expect(month?.className).toMatch(/w-\[/);
    }
  });

  it("gives a row whose note changed in the last 12 hours a pastel green background", async () => {
    const hoursAgo = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();
    mockFetch(undefined, [
      { ...CALLED_TODAY, id: "c-2h", name: "แก้เมื่อ 2 ชม.", noteUpdatedAt: hoursAgo(2) },
      { ...CALLED_TODAY, id: "c-13h", name: "แก้เมื่อ 13 ชม.", noteUpdatedAt: hoursAgo(13) },
      NEWEST_NO_NOTE,
    ]);
    render(<Customers />);
    await screen.findByText("แก้เมื่อ 2 ชม.");

    const rowOf = (name: string) => screen.getByText(name).closest("tr")!;
    expect(rowOf("แก้เมื่อ 2 ชม.").className).toContain("bg-green-100");
    expect(rowOf("แก้เมื่อ 13 ชม.").className).not.toContain("bg-green-100");
    expect(rowOf("ไม่มีบันทึก").className).not.toContain("bg-green-100");
  });

  it("moves a customer to the top the moment their note is saved from the detail modal", async () => {
    // The modal patches the list in place rather than refetching it, so this
    // is the path where a server-side ORDER BY alone would have left the
    // customer stuck where they were until a reload.
    const fetchMock = mockFetch({ noteUpdatedAt: "2026-09-24T09:00:00.000Z" });
    render(<Customers />);
    await screen.findByText("ไม่มีบันทึก");

    fireEvent.click(screen.getByText("ไม่มีบันทึก"));
    await screen.findByRole("heading", { name: "ไม่มีบันทึก" });
    // The modal's own บันทึกลูกค้า box — its heading is an <h3>, unlike the
    // column header and the note-search panel that share the words.
    const noteHeading = screen.getAllByText("บันทึกลูกค้า").find((el) => el.tagName === "H3")!;
    const noteBox = noteHeading.parentElement!.parentElement as HTMLElement;
    fireEvent.click(within(noteBox).getByRole("button", { name: "✏️ แก้ไข" }));
    fireEvent.change(noteBox.querySelector("textarea")!, {
      target: { value: "24/9/26 โทรครั้งแรก" },
    });
    fireEvent.click(within(noteBox).getByRole("button", { name: "บันทึก" }));

    await waitFor(() =>
      expect(customerOrder()).toEqual(["ไม่มีบันทึก", "โทรวันนี้", "โทรสัปดาห์ก่อน"])
    );
    expect(screen.getAllByTestId("customer-note-updated-at")[0].textContent).toBe("24 ก.ย. 2569 16:00");
    // Moved without a refetch — the stamp came from the PUT response.
    expect(fetchMock.mock.calls.filter(([u]) => String(u) === "/api/customers")).toHaveLength(1);
  });
});
