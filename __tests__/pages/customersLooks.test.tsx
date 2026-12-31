/**
 * /customers — the looks (2026-12-22, step 2 of the round).
 *
 *  A. a filled orange button is --brand-orange with NAVY words (white on that
 *     orange is too faint), and the open tab's words are --brand-orange-text;
 *  B. dates on the lists are Thai month + Christian year (22 ธ.ค. 2026), the
 *     same as every other date on the site; the Excel files keep the stored dates;
 *  C. "expired" is said once on the equipment tab (the สถานะ badge), not again
 *     under the date;
 *  D. the อุปกรณ์ที่ขาย tab has a count like the other three, from a cheap
 *     `?count=1` call, and follows the tab's own list once it has loaded;
 *  E. the table header rows are a shade darker;
 *  F. the page header is shorter.
 */
import fs from "node:fs";
import path from "node:path";
import { render, screen, fireEvent, within, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import Customers from "@/app/customers/page";
import EquipmentTab from "@/app/customers/EquipmentTab";
import { toLocalDateString } from "@/app/lib/dateFormat";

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
vi.mock("@/app/components/modals/CustomerCallScheduleSection", () => ({ default: () => <div /> }));
vi.mock("@/app/components/modals/EquipmentDetailsModal", () => ({ default: () => <div /> }));
// The edit window is out of scope here; its save button stands in for "the
// machine was saved" (the tab then reloads its list).
vi.mock("@/app/components/modals/EquipmentEditModal", () => ({
  default: ({ onSaveSuccess }: { onSaveSuccess: () => void }) => (
    <button type="button" onClick={onSaveSuccess}>save-machine</button>
  ),
}));
vi.mock("@/app/lib/xlsxExport", () => ({ downloadExcel: vi.fn(async () => {}) }));

const BLANK = { addressNo: "", moo: "", soi: "", road: "", subDistrict: "", postalCode: "" };
const COMPANIES = [
  { ...BLANK, id: "co1", name: "บริษัท ก", district: "บางนา", province: "กรุงเทพมหานคร", phone: "021111111", note: "" },
];

const CUSTOMERS = [
  {
    // 00:30 UTC = 07:30 Bangkok, 22 December 2026.
    id: "c1", companyId: "co1", companyName: "บริษัท ก", name: "คุณสมชาย", department: "แล็บ",
    phone: "0812345678", email: "somchai@example.com", note: "โทรกลับ",
    createdAt: "2025-01-01T00:00:00.000Z", noteUpdatedAt: "2026-12-22T00:30:00.000Z",
  },
  {
    // 17:05 UTC on the 21st = 00:05 on the 22nd in Bangkok: the next Thai day.
    id: "c2", companyId: "co1", companyName: "บริษัท ก", name: "คุณสมหญิง", department: "",
    phone: "0899999999", email: "", note: "นัดแล้ว",
    createdAt: "2025-01-01T00:00:00.000Z", noteUpdatedAt: "2026-12-21T17:05:00.000Z",
  },
  {
    id: "c3", companyId: "", companyName: "", name: "คุณกมล", department: "",
    phone: "", email: "", note: "", createdAt: "2025-02-01T00:00:00.000Z", noteUpdatedAt: null,
  },
];

const SALESPEOPLE = [{ id: "s1", name: "คุณวิชัย", phone: "0861111111", email: "wichai@example.com", note: "" }];

/** Today plus `days`, as a stored warranty date (local calendar, like the tab). */
const day = (days: number) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return toLocalDateString(d);
};
function machine(id: string, over: Record<string, unknown> = {}) {
  return {
    id, customerId: "c1", productId: "p1", serialNumber: `SN-${id}`, quotationNumber: "", warrantyCertNumber: "",
    warrantyType: "1 ปี", warrantyStartDate: null, warrantyEndDate: null, status: "Active",
    createdAt: "2026-01-01T00:00:00.000Z", customerName: `ลูกค้า ${id}`, companyName: "บริษัท ก",
    productName: `เครื่อง ${id}`, ...over,
  };
}

let customers: unknown[];
let equipmentList: ReturnType<typeof machine>[];
/** What `?count=1` answers: a body, or "fail" (HTTP 500) / "reject" (no network). */
let countAnswer: unknown;

const json = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body });
function mockFetch() {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    if (url === COUNT_URL) {
      if (countAnswer === "reject") throw new TypeError("Failed to fetch");
      if (countAnswer === "fail") return json({ error: "x" }, 500);
      return json(countAnswer);
    }
    if (url === "/api/customers") return json(customers);
    if (url === "/api/companies") return json(COMPANIES);
    if (url === "/api/salespeople") return json(SALESPEOPLE);
    if (url === "/api/admin/equipments") return json(equipmentList);
    if (url.startsWith("/api/admin/equipments/") && method === "DELETE") {
      const id = decodeURIComponent(url.slice("/api/admin/equipments/".length));
      equipmentList = equipmentList.filter((m) => m.id !== id);
      return json({ success: true });
    }
    return json([]);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const COUNT_URL = "/api/admin/equipments?count=1";
const countCalls = (fetchMock: ReturnType<typeof mockFetch>) => fetchMock.mock.calls.filter(([u]) => String(u) === COUNT_URL);
/** Wait until the count call has been made and its answer has been handled. */
async function settleCount(fetchMock: ReturnType<typeof mockFetch>) {
  await waitFor(() => expect(countCalls(fetchMock).length).toBeGreaterThan(0));
  await new Promise((r) => setTimeout(r, 0));
}

const tab = (name: RegExp) => screen.getByRole("tab", { name });
const tabText = (name: RegExp) => (tab(name).textContent ?? "").replace(/\s+/g, " ").trim();
const customerTable = () => screen.getByText("บันทึกล่าสุด").closest("table")!;
const companyTable = () => screen.getByText("ชื่อบริษัท").closest("table")!;
const noteCell = (name: string) => within(screen.getByRole("row", { name: `ดูข้อมูล ${name}` })).getByTestId("customer-note-updated-at");
const rowOf = (id: string) => screen.getByRole("row", { name: `ดูข้อมูล เครื่อง ${id} SN-${id}` });

async function loaded() {
  await screen.findByText("คุณสมชาย");
}
async function openEquipmentTab(firstSerial: string) {
  await loaded();
  fireEvent.click(tab(/^อุปกรณ์ที่ขาย/));
  await screen.findByText(firstSerial);
}

beforeEach(() => {
  window.history.replaceState({}, "", "/customers");
  customers = CUSTOMERS;
  equipmentList = [machine("a")];
  countAnswer = { count: 1 };
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

// ── A. Brand buttons ─────────────────────────────────────────────────────────

function expectBrandButton(button: HTMLElement) {
  expect(button).toHaveClass("bg-[var(--brand-orange)]", "hover:bg-[var(--brand-orange-hover)]", "text-[var(--brand-navy)]", "font-semibold");
  expect(button).not.toHaveClass("text-white");
  expect(button.className).not.toMatch(/bg-orange-(500|600)/);
}

describe("/customers looks — A. the orange buttons are brand orange with navy words", () => {
  it("เพิ่มลูกค้า", async () => {
    mockFetch();
    render(<Customers />);
    await loaded();
    expectBrandButton(screen.getByRole("button", { name: "เพิ่มลูกค้า" }));
  });

  it("เพิ่มบริษัท", async () => {
    mockFetch();
    render(<Customers />);
    await loaded();
    fireEvent.click(tab(/^บริษัท/));
    expectBrandButton(await screen.findByRole("button", { name: "เพิ่มบริษัท" }));
  });

  it("เพิ่มพนักงานขาย", async () => {
    mockFetch();
    render(<Customers />);
    await loaded();
    fireEvent.click(tab(/^พนักงานขาย/));
    expectBrandButton(await screen.findByRole("button", { name: "เพิ่มพนักงานขาย" }));
  });

  it("เพิ่มอุปกรณ์", async () => {
    mockFetch();
    render(<Customers />);
    await openEquipmentTab("SN-a");
    expectBrandButton(screen.getByRole("button", { name: "เพิ่มอุปกรณ์" }));
  });

  it("keeps the rest of the look: padding, round corners, shadow, one line", async () => {
    mockFetch();
    render(<Customers />);
    await loaded();
    expect(screen.getByRole("button", { name: "เพิ่มลูกค้า" })).toHaveClass(
      "px-5", "py-2.5", "rounded-xl", "shadow-sm", "hover:shadow-md", "flex", "items-center", "gap-2", "whitespace-nowrap"
    );
  });

  it("the empty equipment table's '+ เพิ่มอุปกรณ์ตัวแรก'", async () => {
    equipmentList = [];
    mockFetch();
    render(<Customers />);
    await loaded();
    fireEvent.click(tab(/^อุปกรณ์ที่ขาย/));
    expectBrandButton(await screen.findByRole("button", { name: "+ เพิ่มอุปกรณ์ตัวแรก" }));
  });

  it("the ลองใหม่ of a list that failed to load — on the page and on the equipment tab", async () => {
    const fetchMock = mockFetch();
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "/api/customers" || url === "/api/admin/equipments") return json({ error: "x" }, 500);
      if (url === "/api/companies") return json(COMPANIES);
      if (url === "/api/salespeople") return json(SALESPEOPLE);
      return json([]);
    });
    render(<Customers />);
    expectBrandButton(within(await screen.findByRole("alert")).getByRole("button", { name: "ลองใหม่" }));
    fireEvent.click(tab(/^อุปกรณ์ที่ขาย/));
    await waitFor(() => expect(screen.getByText("โหลดรายการอุปกรณ์ไม่สำเร็จ")).toBeInTheDocument());
    expectBrandButton(within(screen.getByText("โหลดรายการอุปกรณ์ไม่สำเร็จ").closest("[role=alert]") as HTMLElement).getByRole("button", { name: "ลองใหม่" }));
  });

  it("the save button of the add / edit forms", async () => {
    mockFetch();
    render(<Customers />);
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: "เพิ่มลูกค้า" }));
    const dialog = await screen.findByRole("dialog");
    expectBrandButton(within(dialog).getByRole("button", { name: "บันทึกข้อมูล" }));
  });

  it("no button anywhere in app/customers is filled orange with white words", () => {
    const dir = path.join(process.cwd(), "app", "customers");
    const offenders: string[] = [];
    for (const file of fs.readdirSync(dir).filter((f) => /\.tsx?$/.test(f))) {
      fs.readFileSync(path.join(dir, file), "utf8").split(/\r?\n/).forEach((line, i) => {
        if (/bg-orange-(500|600)/.test(line) && /\btext-white\b/.test(line)) offenders.push(`${file}:${i + 1}`);
      });
    }
    expect(offenders).toEqual([]);
  });

  it("leaves the red delete buttons red with white words", async () => {
    mockFetch();
    render(<Customers />);
    await openEquipmentTab("SN-a");
    fireEvent.click(within(rowOf("a")).getByRole("button", { name: "ลบอุปกรณ์" }));
    const confirm = screen.getByRole("button", { name: "ลบข้อมูล" });
    expect(confirm).toHaveClass("bg-red-500", "text-white");
  });
});

describe("/customers looks — A. the open tab's words are readable orange", () => {
  it("the selected tab has --brand-orange-text; the others do not", async () => {
    mockFetch();
    render(<Customers />);
    await loaded();
    const selected = tab(/^ลูกค้า/);
    expect(selected).toHaveAttribute("aria-selected", "true");
    expect(selected).toHaveClass("text-[var(--brand-orange-text)]");
    expect(selected).not.toHaveClass("text-orange-600");
    for (const other of [/^บริษัท/, /^พนักงานขาย/, /^อุปกรณ์ที่ขาย/]) {
      expect(tab(other)).toHaveAttribute("aria-selected", "false");
      expect(tab(other)).not.toHaveClass("text-[var(--brand-orange-text)]");
    }
  });

  it("the words move with the selection", async () => {
    mockFetch();
    render(<Customers />);
    await loaded();
    fireEvent.click(tab(/^บริษัท/));
    expect(tab(/^บริษัท/)).toHaveClass("text-[var(--brand-orange-text)]");
    expect(tab(/^ลูกค้า/)).not.toHaveClass("text-[var(--brand-orange-text)]");
  });
});

// ── B. Thai dates ────────────────────────────────────────────────────────────

describe("/customers looks — B. Thai dates on the lists", () => {
  it("บันทึกล่าสุด reads '22 ธ.ค. 2026' with the time on its own small line", async () => {
    mockFetch();
    render(<Customers />);
    await loaded();
    const cell = noteCell("คุณสมชาย");
    expect(cell.textContent).toBe("22 ธ.ค. 2026 07:30");
    const time = within(cell).getByText("07:30");
    expect(time).toHaveClass("block", "text-xs", "text-gray-400");
    expect(time.parentElement).toBe(cell);
    // No English month and no Buddhist year in the cell.
    expect(cell.textContent).not.toMatch(/[A-Za-z]/);
    expect(cell.textContent).not.toContain("2569");
  });

  it("an instant before Bangkok's midnight in UTC is already the next Thai day", async () => {
    mockFetch();
    render(<Customers />);
    await loaded();
    expect(noteCell("คุณสมหญิง").textContent).toBe("22 ธ.ค. 2026 00:05");
  });

  it("a customer with no note activity still shows just '-'", async () => {
    mockFetch();
    render(<Customers />);
    await loaded();
    const cell = noteCell("คุณกมล");
    expect(cell.textContent).toBe("-");
    expect(cell.querySelector("span.block")).toBeNull();
  });

  // Measured in the cell's font at 16 px: the widest Thai short month, "เม.ย.",
  // is about 1.92 em (30.7 px), the others 24.9 to 27.4 px. So 2 em (32 px)
  // fits them all and keeps the years in line — 2.8 em left 14 to 20 px of
  // empty space before the year ("22 ธ.ค.      2569" read as two values).
  it("the month sits in a box wide enough for the widest name (2 em), the same on every row, so the dates line up", async () => {
    const at = (id: string, name: string, iso: string) => ({ ...CUSTOMERS[0], id, name, noteUpdatedAt: iso });
    customers = [
      at("m1", "มีนา", "2026-03-10T05:00:00.000Z"),
      at("m2", "เมษา", "2026-04-04T05:00:00.000Z"),
      at("m3", "มิถุนา", "2026-06-25T05:00:00.000Z"),
      at("m4", "พฤษภา", "2026-05-01T05:00:00.000Z"),
    ];
    mockFetch();
    render(<Customers />);
    await screen.findByText("มีนา");
    const expected: Record<string, string> = {
      "มีนา": "10 มี.ค. 2026 12:00",
      "เมษา": "04 เม.ย. 2026 12:00",
      "มิถุนา": "25 มิ.ย. 2026 12:00",
      "พฤษภา": "01 พ.ค. 2026 12:00",
    };
    const widths = new Set<string>();
    for (const [name, text] of Object.entries(expected)) {
      const cell = noteCell(name);
      expect(cell.textContent).toBe(text);
      const month = cell.querySelector("span.inline-block") as HTMLElement;
      expect(month).toHaveClass("w-[2em]");
      expect(month).not.toHaveClass("w-[2.8em]");
      widths.add(month.className);
    }
    expect(widths.size).toBe(1);
  });

  it("the equipment tab's หมดประกัน cell is a Thai date", async () => {
    equipmentList = [machine("a", { warrantyEndDate: "2031-03-05" })];
    mockFetch();
    render(<Customers />);
    await openEquipmentTab("SN-a");
    const row = rowOf("a");
    expect(within(row).getByText("5 มี.ค. 2031")).toBeInTheDocument();
    expect(within(row).queryByText("5 Mar 2031")).not.toBeInTheDocument();
    expect(within(row).queryByText("5 มี.ค. 2574")).not.toBeInTheDocument();
    expect(within(row).queryByText("2031-03-05")).not.toBeInTheDocument();
  });

  it("the customers Excel file is written as it always was: a Christian-year file name, no Thai date inside", async () => {
    mockFetch();
    render(<Customers />);
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: "ส่งออก Excel" }));
    const { downloadExcel } = await import("@/app/lib/xlsxExport");
    await waitFor(() => expect(downloadExcel).toHaveBeenCalled());
    const [fileName, sheets] = vi.mocked(downloadExcel).mock.calls[0] as unknown as [string, { rows: Record<string, string>[] }[]];
    expect(fileName).toMatch(/^customers_\d{4}-\d{2}-\d{2}\.xlsx$/);
    expect(Number(fileName.slice("customers_".length, "customers_".length + 4))).toBeLessThan(2300);
    expect(Object.keys(sheets[0].rows[0])).toEqual([
      "ชื่อลูกค้า", "บริษัท", "จังหวัด", "เซลล์ผู้ดูแล", "แผนก", "เบอร์โทร", "อีเมล", "LINE ID", "ข้อมูลติดต่ออื่น", "บันทึกลูกค้า",
    ]);
    expect(JSON.stringify(sheets[0].rows)).not.toMatch(/\b25\d\d\b/);
  });

  it("the equipment Excel file writes its dates exactly as stored", async () => {
    equipmentList = [
      machine("a", {
        warrantyStartDate: "2026-01-10",
        warrantyEndDate: "2031-03-05",
        calibrationDate: "2026-02-02",
        createdAt: "2025-01-01T00:00:00.000Z",
      }),
    ];
    mockFetch();
    render(<Customers />);
    await openEquipmentTab("SN-a");
    fireEvent.click(screen.getByRole("button", { name: "ส่งออก Excel" }));
    const { downloadExcel } = await import("@/app/lib/xlsxExport");
    await waitFor(() => expect(downloadExcel).toHaveBeenCalled());
    const [fileName, sheets] = vi.mocked(downloadExcel).mock.calls[0] as unknown as [string, { rows: Record<string, string>[] }[]];
    expect(fileName).toMatch(/^CRM_Equipment_Backup_\d{4}-\d{2}-\d{2}\.xlsx$/);
    const row = sheets[0].rows[0];
    expect(row["เริ่มประกัน"]).toBe("2026-01-10");
    expect(row["หมดประกัน"]).toBe("2031-03-05");
    expect(row["วันที่สอบเทียบล่าสุด"]).toBe("2026-02-02");
    expect(row["วันที่บันทึก"]).toBe("2025-01-01T00:00:00.000Z");
  });
});

// ── C. "Expired" said once ───────────────────────────────────────────────────

describe("/customers looks — C. an expired warranty is said once", () => {
  beforeEach(() => {
    equipmentList = [
      machine("past", { warrantyEndDate: day(-5) }),
      machine("today", { warrantyEndDate: day(0) }),
      machine("ten", { warrantyEndDate: day(10) }),
      machine("later", { warrantyEndDate: day(90) }),
    ];
  });

  it("an expired machine has no 'หมดแล้ว' line under its date, but keeps the 'หมดประกัน' badge", async () => {
    mockFetch();
    render(<Customers />);
    await openEquipmentTab("SN-past");
    const past = rowOf("past");
    expect(within(past).queryByTestId("warranty-left")).not.toBeInTheDocument();
    expect(within(past).queryByText("หมดแล้ว")).not.toBeInTheDocument();
    expect(within(past).getByTestId("warranty-status")).toHaveTextContent("หมดประกัน");
    // The date itself is still there.
    expect(within(past).getByText(/^\d{1,2} \S+ 20\d\d$/)).toBeInTheDocument();
  });

  it("a machine ending today still says หมดวันนี้", async () => {
    mockFetch();
    render(<Customers />);
    await openEquipmentTab("SN-past");
    expect(within(rowOf("today")).getByTestId("warranty-left")).toHaveTextContent("หมดวันนี้");
    expect(within(rowOf("today")).getByTestId("warranty-status")).toHaveTextContent("อยู่ในประกัน");
  });

  it("a machine with days left still says เหลือ N วัน", async () => {
    mockFetch();
    render(<Customers />);
    await openEquipmentTab("SN-past");
    expect(within(rowOf("ten")).getByTestId("warranty-left")).toHaveTextContent("เหลือ 10 วัน");
    expect(within(rowOf("later")).getByTestId("warranty-left")).toHaveTextContent("เหลือ 90 วัน");
  });
});

// ── D. A count on the อุปกรณ์ที่ขาย tab ──────────────────────────────────────

describe("/customers looks — D. the equipment tab has a count", () => {
  it("shows the fetched count before the tab is opened", async () => {
    countAnswer = { count: 5 };
    mockFetch();
    render(<Customers />);
    await loaded();
    await waitFor(() => expect(tabText(/^อุปกรณ์ที่ขาย/)).toBe("อุปกรณ์ที่ขาย 5"));
  });

  it("asks for it once, with the other lists — not again when tabs are switched", async () => {
    const fetchMock = mockFetch();
    render(<Customers />);
    await loaded();
    await waitFor(() => expect(tabText(/^อุปกรณ์ที่ขาย/)).toBe("อุปกรณ์ที่ขาย 1"));
    fireEvent.click(tab(/^อุปกรณ์ที่ขาย/));
    await screen.findByText("SN-a");
    fireEvent.click(tab(/^ลูกค้า/));
    expect(countCalls(fetchMock)).toHaveLength(1);
  });

  it("once the tab has loaded its list, the badge shows that list's length instead of the fetched number", async () => {
    countAnswer = { count: 5 };
    equipmentList = [machine("a"), machine("b")];
    mockFetch();
    render(<Customers />);
    await loaded();
    await waitFor(() => expect(tabText(/^อุปกรณ์ที่ขาย/)).toBe("อุปกรณ์ที่ขาย 5"));
    fireEvent.click(tab(/^อุปกรณ์ที่ขาย/));
    await screen.findByText("SN-a");
    await waitFor(() => expect(tabText(/^อุปกรณ์ที่ขาย/)).toBe("อุปกรณ์ที่ขาย 2"));
  });

  it("adding a machine changes the badge at once", async () => {
    countAnswer = { count: 1 };
    mockFetch();
    render(<Customers />);
    await openEquipmentTab("SN-a");
    await waitFor(() => expect(tabText(/^อุปกรณ์ที่ขาย/)).toBe("อุปกรณ์ที่ขาย 1"));

    fireEvent.click(screen.getByRole("button", { name: "เพิ่มอุปกรณ์" }));
    equipmentList = [machine("new"), ...equipmentList];
    fireEvent.click(await screen.findByRole("button", { name: "save-machine" }));

    await screen.findByText("SN-new");
    await waitFor(() => expect(tabText(/^อุปกรณ์ที่ขาย/)).toBe("อุปกรณ์ที่ขาย 2"));
  });

  it("deleting a machine changes the badge at once", async () => {
    countAnswer = { count: 2 };
    equipmentList = [machine("a"), machine("b")];
    mockFetch();
    render(<Customers />);
    await openEquipmentTab("SN-a");
    await waitFor(() => expect(tabText(/^อุปกรณ์ที่ขาย/)).toBe("อุปกรณ์ที่ขาย 2"));

    fireEvent.click(within(rowOf("b")).getByRole("button", { name: "ลบอุปกรณ์" }));
    fireEvent.click(screen.getByRole("button", { name: "ลบข้อมูล" }));

    await waitFor(() => expect(screen.queryByText("SN-b")).not.toBeInTheDocument());
    await waitFor(() => expect(tabText(/^อุปกรณ์ที่ขาย/)).toBe("อุปกรณ์ที่ขาย 1"));
  });

  it("a count that is 0 is shown as 0 (a number, not a missing badge)", async () => {
    countAnswer = { count: 0 };
    equipmentList = [];
    mockFetch();
    render(<Customers />);
    await loaded();
    await waitFor(() => expect(tabText(/^อุปกรณ์ที่ขาย/)).toBe("อุปกรณ์ที่ขาย 0"));
  });

  it("a failed count call (HTTP error) shows no badge and no error", async () => {
    countAnswer = "fail";
    const fetchMock = mockFetch();
    render(<Customers />);
    await loaded();
    await settleCount(fetchMock);
    expect(tabText(/^อุปกรณ์ที่ขาย/)).toBe("อุปกรณ์ที่ขาย");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "ปิดข้อความ" })).not.toBeInTheDocument();
    // The other three tabs are untouched.
    expect(tabText(/^ลูกค้า/)).toBe("ลูกค้า 3");
  });

  it("a lost connection on the count call shows no badge and no error either", async () => {
    countAnswer = "reject";
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const fetchMock = mockFetch();
    render(<Customers />);
    await loaded();
    await settleCount(fetchMock);
    expect(tabText(/^อุปกรณ์ที่ขาย/)).toBe("อุปกรณ์ที่ขาย");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "ปิดข้อความ" })).not.toBeInTheDocument();
    errSpy.mockRestore();
  });

  it("an answer that is not { count: number } shows no badge", async () => {
    for (const bad of [[], { count: "7" }, { count: null }, {}]) {
      countAnswer = bad;
      const fetchMock = mockFetch();
      const { unmount } = render(<Customers />);
      await loaded();
      await settleCount(fetchMock);
      expect(tabText(/^อุปกรณ์ที่ขาย/)).toBe("อุปกรณ์ที่ขาย");
      unmount();
      vi.unstubAllGlobals();
    }
  });

  it("after a failed count, opening the tab still gives it a badge from its own list", async () => {
    countAnswer = "fail";
    equipmentList = [machine("a"), machine("b")];
    mockFetch();
    render(<Customers />);
    await openEquipmentTab("SN-a");
    await waitFor(() => expect(tabText(/^อุปกรณ์ที่ขาย/)).toBe("อุปกรณ์ที่ขาย 2"));
  });
});

describe("/customers looks — D. EquipmentTab reports its list's length", () => {
  it("calls onCountChange with the length once the list has loaded — not before, not on a failed load", async () => {
    equipmentList = [machine("a"), machine("b"), machine("c")];
    mockFetch();
    const onCountChange = vi.fn();
    render(<EquipmentTab showToast={vi.fn()} onCountChange={onCountChange} />);
    expect(onCountChange).not.toHaveBeenCalled();
    await screen.findByText("SN-a");
    expect(onCountChange).toHaveBeenLastCalledWith(3);
    expect(onCountChange.mock.calls.every(([n]) => n === 3)).toBe(true);
  });

  it("does not call it when the list never loads", async () => {
    const fetchMock = mockFetch();
    fetchMock.mockImplementation(async () => json({ error: "x" }, 500));
    const onCountChange = vi.fn();
    render(<EquipmentTab showToast={vi.fn()} onCountChange={onCountChange} />);
    await screen.findByRole("alert");
    expect(onCountChange).not.toHaveBeenCalled();
  });

  it("calls it again with the new length after a delete", async () => {
    equipmentList = [machine("a"), machine("b"), machine("c")];
    mockFetch();
    const onCountChange = vi.fn();
    render(<EquipmentTab showToast={vi.fn()} onCountChange={onCountChange} />);
    await screen.findByText("SN-a");
    fireEvent.click(within(rowOf("c")).getByRole("button", { name: "ลบอุปกรณ์" }));
    fireEvent.click(screen.getByRole("button", { name: "ลบข้อมูล" }));
    await waitFor(() => expect(onCountChange).toHaveBeenLastCalledWith(2));
  });

  it("is optional: the tab works without it", async () => {
    mockFetch();
    render(<EquipmentTab showToast={vi.fn()} />);
    expect(await screen.findByText("SN-a")).toBeInTheDocument();
  });
});

// ── E. Darker table headings ─────────────────────────────────────────────────

describe("/customers looks — E. the header rows are gray-600", () => {
  const expectDarker = (table: HTMLElement) => {
    const row = table.querySelector("thead tr") as HTMLElement;
    expect(row).toHaveClass("bg-gray-50", "text-gray-600", "uppercase", "tracking-wider");
    expect(row).not.toHaveClass("text-gray-500");
  };

  it("customers", async () => {
    mockFetch();
    render(<Customers />);
    await loaded();
    expectDarker(customerTable());
  });

  it("companies", async () => {
    mockFetch();
    render(<Customers />);
    await loaded();
    fireEvent.click(tab(/^บริษัท/));
    await screen.findByText("ชื่อบริษัท");
    expectDarker(companyTable());
  });

  it("salespeople", async () => {
    mockFetch();
    render(<Customers />);
    await loaded();
    fireEvent.click(tab(/^พนักงานขาย/));
    expectDarker((await screen.findByText("ชื่อพนักงานขาย")).closest("table")!);
  });

  it("equipment", async () => {
    mockFetch();
    render(<Customers />);
    await openEquipmentTab("SN-a");
    expectDarker(screen.getByRole("table"));
  });
});

// ── F. A shorter page header ─────────────────────────────────────────────────

describe("/customers looks — F. the page header is shorter", () => {
  it("less space above, below, and smaller title and subtitle", async () => {
    mockFetch();
    render(<Customers />);
    await loaded();
    const h1 = screen.getByRole("heading", { level: 1, name: "ลูกค้าและบริษัท" });
    const page = h1.closest(".min-h-screen") as HTMLElement;
    expect(page).toHaveClass("pt-6", "sm:pt-10", "pb-32");
    expect(page).not.toHaveClass("pt-12");

    const header = h1.parentElement!.parentElement as HTMLElement;
    expect(header).toHaveClass("mb-6");
    expect(header).not.toHaveClass("mb-10");

    expect(h1).toHaveClass("text-2xl", "sm:text-3xl", "font-extrabold");
    expect(h1).not.toHaveClass("text-4xl");

    const subtitle = screen.getByText("จัดการรายชื่อลูกค้าและข้อมูลบริษัทคู่ค้าของคุณ");
    expect(subtitle).toHaveClass("text-gray-500", "mt-1", "text-sm", "sm:text-base");
    expect(subtitle).not.toHaveClass("mt-2");
    expect(subtitle).not.toHaveClass("text-lg");
  });
});
