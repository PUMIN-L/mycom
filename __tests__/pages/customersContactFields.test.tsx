/**
 * /customers — a customer's LINE ID and other contact: under the name in the
 * table, on the phone card, in the search and in the Excel file. Each only
 * when there is one.
 */
import { render, screen, fireEvent, within, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import Customers from "@/app/customers/page";
import { downloadExcel } from "@/app/lib/xlsxExport";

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
vi.mock("@/app/lib/xlsxExport", () => ({ downloadExcel: vi.fn(async () => {}) }));

const base = {
  companyId: "", companyName: "", department: "", phone: "", email: "", note: "",
  createdAt: "2025-01-01T00:00:00.000Z", noteUpdatedAt: null,
};
const OTHER = "โทรผ่านคุณเอ ฝ่ายจัดซื้อ ชั้นสองของอาคารสำนักงานใหญ่";
const CUSTOMERS = [
  { ...base, id: "c1", name: "คุณสมชาย", email: "somchai@example.com", lineId: "somchai99", otherContact: OTHER },
  { ...base, id: "c2", name: "คุณสมหญิง" },
  { ...base, id: "c3", name: "คุณกมล", lineId: null, otherContact: null },
  { ...base, id: "c4", name: "คุณอนันต์", lineId: "  ", otherContact: " " },
];
const NAMES = CUSTOMERS.map((c) => c.name);

const writeText = vi.fn(async () => {});

beforeEach(() => {
  window.history.replaceState({}, "", "/customers");
  vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => ({
    ok: true, status: 200, json: async () => (String(input) === "/api/customers" ? CUSTOMERS : []),
  })));
});
afterEach(() => {
  delete (window as unknown as { matchMedia?: unknown }).matchMedia;
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

async function loaded() {
  render(<Customers />);
  await screen.findByText("คุณสมชาย");
}
/** Below 1,024 px: cards instead of the table. */
function narrow() {
  window.matchMedia = vi.fn((query: string) => ({
    matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
}
const row = (name: string) => screen.getByRole("row", { name: `ดูข้อมูล ${name}` });
const card = (name: string) => screen.getByRole("listitem", { name: `ดูข้อมูล ${name}` });

describe("/customers table — LINE ID and other contact under the name", () => {
  it("shows both under the e-mail, each on one shortened line with the whole text on hover", async () => {
    await loaded();
    const cell = within(row("คุณสมชาย")).getAllByRole("cell")[0];
    const email = within(cell).getByText("somchai@example.com");
    const line = within(cell).getByTitle("LINE: somchai99");
    const other = within(cell).getByText(OTHER);
    // The space between the two is the flex gap.
    expect(line).toHaveTextContent("LINE:somchai99");
    expect(line).toHaveClass("text-sm", "text-gray-500", "max-w-[12rem]");
    expect(within(line).getByRole("button")).toHaveClass("truncate", "min-w-0");
    expect(other).toHaveClass("text-sm", "text-gray-500", "truncate", "max-w-[12rem]");
    expect(other).toHaveAttribute("title", OTHER);
    expect(email.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(line.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // No new column.
    expect(within(row("คุณสมชาย")).getAllByRole("cell")).toHaveLength(7);
  });

  it("copying the LINE line copies the id only, and does not open the customer", async () => {
    await loaded();
    fireEvent.click(within(row("คุณสมชาย")).getByRole("button", { name: "คัดลอก somchai99" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("somchai99"));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it.each(["คุณสมหญิง", "คุณกมล", "คุณอนันต์"])("adds no line for %s, who has neither", async (name) => {
    await loaded();
    expect(within(row(name)).getAllByRole("cell")[0].textContent).toBe(name);
  });
});

describe("/customers cards — LINE ID and other contact", () => {
  it("shows both as gray lines of at most two lines, with no new button", async () => {
    narrow();
    await loaded();
    const c = card("คุณสมชาย");
    for (const text of ["LINE: somchai99", OTHER]) {
      expect(within(c).getByText(text)).toHaveClass("text-sm", "text-gray-500", "line-clamp-2", "break-words");
    }
    expect(within(c).queryByRole("button", { name: "คัดลอก somchai99" })).not.toBeInTheDocument();
  });

  it.each(["คุณสมหญิง", "คุณกมล", "คุณอนันต์"])("adds no line for %s", async (name) => {
    narrow();
    await loaded();
    expect(within(card(name)).queryByText(/LINE/)).not.toBeInTheDocument();
    expect(card(name).querySelectorAll("p")).toHaveLength(1);
  });
});

describe("/customers search and Excel — LINE ID and other contact", () => {
  it.each(["somchai99", "คุณเอ"])("finds the customer by %s", async (query) => {
    await loaded();
    fireEvent.change(screen.getByPlaceholderText("ค้นหาชื่อลูกค้า บริษัท จังหวัด แผนก เบอร์โทร อีเมล หรือ LINE ID..."), { target: { value: query } });
    await waitFor(() => expect(screen.queryByText("คุณสมหญิง")).not.toBeInTheDocument());
    expect(screen.getByText("คุณสมชาย")).toBeInTheDocument();
  });

  it("exports two columns after อีเมล, '-' when empty, every column keeping its width", async () => {
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: "ส่งออก Excel" }));
    await waitFor(() => expect(downloadExcel).toHaveBeenCalledTimes(1));
    const sheet = vi.mocked(downloadExcel).mock.calls[0][1][0];
    const rows = sheet.rows as unknown as Record<string, string>[];
    expect(Object.keys(rows[0])).toEqual([
      "ชื่อลูกค้า", "บริษัท", "จังหวัด", "เซลล์ผู้ดูแล", "แผนก", "เบอร์โทร", "อีเมล", "LINE ID", "ข้อมูลติดต่ออื่น", "บันทึกลูกค้า",
    ]);
    expect(sheet.columnWidths).toEqual([25, 30, 18, 20, 20, 15, 30, 20, 30, 40]);
    const byName = new Map(rows.map((r) => [r["ชื่อลูกค้า"], r]));
    expect(byName.get("คุณสมชาย")).toMatchObject({ "LINE ID": "somchai99", "ข้อมูลติดต่ออื่น": OTHER });
    for (const name of NAMES.slice(1)) {
      expect(byName.get(name)).toMatchObject({ "LINE ID": "-", "ข้อมูลติดต่ออื่น": "-" });
    }
  });
});
