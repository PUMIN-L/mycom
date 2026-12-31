/**
 * /customers — the tables fit the screen (2026-12-22, step 1 of the round).
 *
 * Measured in a real browser: the customers table was 1,311 px wide in a
 * 1,166 px box, so จัดการ (edit / delete) sat past the right edge. The fix:
 * the แผนก column is gone (the department is a small gray line under the
 * company's name), the companies' หมายเหตุ column is gone (the note is one
 * gray line under the company's name), the name and company cells wrap, and
 * the cells are a little tighter. On a phone the equipment tab's invisible
 * จัดการ header span widened the whole page, and the header buttons were
 * squeezed into three-line pills.
 *
 * A browser measures the widths; these tests pin the markup that makes them
 * come out right.
 */
import { render, screen, fireEvent, within, waitFor } from "@testing-library/react";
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
vi.mock("@/app/components/modals/CustomerCallScheduleSection", () => ({ default: () => <div /> }));
vi.mock("@/app/components/modals/EquipmentDetailsModal", () => ({ default: () => <div /> }));
vi.mock("@/app/components/modals/EquipmentEditModal", () => ({ default: () => <div /> }));
vi.mock("@/app/lib/xlsxExport", () => ({ downloadExcel: vi.fn(async () => {}) }));

const LONG_NOTE =
  "ลูกค้าเก่าแก่ของเรา จ่ายเงินช้าเสมอ ต้องโทรตามทุกครั้งก่อนส่งของ และห้ามลืมแนบใบกำกับภาษีตัวจริงไปกับของทุกครั้งที่ส่ง";

const BLANK = { addressNo: "", moo: "", soi: "", road: "", subDistrict: "", postalCode: "" };
const COMPANIES = [
  { ...BLANK, id: "co1", name: "บริษัท ก", district: "บางนา", province: "กรุงเทพมหานคร", phone: "021111111", note: LONG_NOTE },
  { ...BLANK, id: "co2", name: "บริษัท ข", district: "", province: "", phone: "", note: "" },
];

const CUSTOMERS = [
  {
    id: "c1", companyId: "co1", companyName: "บริษัท ก", name: "คุณสมชาย", department: "แล็บ",
    phone: "0812345678", email: "somchai@example.com", note: "โทรกลับ",
    createdAt: "2025-01-01T00:00:00.000Z", noteUpdatedAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: "c2", companyId: "co1", companyName: "บริษัท ก", name: "คุณสมหญิง", department: "",
    phone: "0899999999", email: "", note: "นัดแล้ว",
    createdAt: "2025-01-01T00:00:00.000Z", noteUpdatedAt: "2026-01-02T00:00:00.000Z",
  },
  {
    // A department but no company: the "-" stays, the department goes under it.
    id: "c3", companyId: "", companyName: "", name: "คุณกมล", department: "จัดซื้อ",
    phone: "", email: "", note: "", createdAt: "2025-02-01T00:00:00.000Z", noteUpdatedAt: null,
  },
];

const SALESPEOPLE = [{ id: "s1", name: "คุณวิชัย", phone: "0861111111", email: "wichai@example.com", note: "" }];

const EQUIPMENT = [
  {
    id: "e1", customerId: "c1", productId: "p1", serialNumber: "SN-01", quotationNumber: "",
    warrantyCertNumber: "", warrantyType: "", warrantyStartDate: null, warrantyEndDate: null,
    status: "Active", createdAt: "2025-01-01T00:00:00.000Z",
    customerName: "คุณสมชาย", companyName: "บริษัท ก", productName: "เครื่องวัด",
  },
];

/** What each URL answers; a function in the map is called with the url (to hang, to fail). */
type Answer = unknown | ((url: string) => unknown);
function mockFetch(overrides: Record<string, Answer> = {}) {
  const base: Record<string, Answer> = {
    "/api/customers": CUSTOMERS,
    "/api/companies": COMPANIES,
    "/api/salespeople": SALESPEOPLE,
    "/api/admin/equipments": EQUIPMENT,
    ...overrides,
  };
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    const answer = url in base ? base[url] : [];
    if (answer === "hang") return new Promise(() => {});
    if (answer === "fail") return { ok: false, status: 500, json: async () => ({ error: "x" }) };
    return { ok: true, status: 200, json: async () => answer };
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const tab = (name: RegExp) => screen.getByRole("tab", { name });
const customerTable = () => screen.getByText("บันทึกล่าสุด").closest("table")!;
const companyTable = () => screen.getByText("ชื่อบริษัท").closest("table")!;
const headerTexts = (table: HTMLElement) =>
  within(table).getAllByRole("columnheader").map((h) => (h.textContent ?? "").replace(/[↕↑↓]/g, ""));
const cellsOf = (name: string) => within(screen.getByRole("row", { name: `ดูข้อมูล ${name}` })).getAllByRole("cell");

async function loaded() {
  await screen.findByText("คุณสมชาย");
}
async function openCompaniesTab() {
  await loaded();
  fireEvent.click(tab(/^บริษัท/));
  await screen.findByText("ชื่อบริษัท");
}

beforeEach(() => {
  window.history.replaceState({}, "", "/customers");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("/customers — the customers table fits", () => {
  it("has seven columns: no แผนก header, จัดการ last", async () => {
    mockFetch();
    render(<Customers />);
    await loaded();
    expect(headerTexts(customerTable())).toEqual([
      "ชื่อลูกค้า", "บริษัท", "จังหวัด", "เซลล์ผู้ดูแล", "เบอร์โทร", "บันทึกล่าสุด", "จัดการ",
    ]);
    expect(within(customerTable()).queryByText("แผนก")).not.toBeInTheDocument();
    // Every body row has the same seven cells.
    for (const name of ["คุณสมชาย", "คุณสมหญิง", "คุณกมล"]) expect(cellsOf(name)).toHaveLength(7);
  });

  it("shows the department as a small gray line under the company's name, in the same cell", async () => {
    mockFetch();
    render(<Customers />);
    await loaded();
    const cell = cellsOf("คุณสมชาย")[1];
    const company = within(cell).getByText("บริษัท ก");
    const department = within(cell).getByText("แล็บ");
    expect(company).toHaveClass("text-gray-700", "font-medium");
    expect(department).toHaveClass("text-sm", "text-gray-500");
    // Under it, not beside it: a second block after the name.
    expect(company.compareDocumentPosition(department) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(company.tagName).toBe("P");
    expect(department.tagName).toBe("P");
    // …and it is not repeated in any other cell of the row.
    const others = cellsOf("คุณสมชาย").filter((c) => c !== cell);
    expect(others.some((c) => (c.textContent ?? "").includes("แล็บ"))).toBe(false);
  });

  it("shows no extra line for a customer with no department", async () => {
    mockFetch();
    render(<Customers />);
    await loaded();
    const cell = cellsOf("คุณสมหญิง")[1];
    expect(cell.textContent).toBe("บริษัท ก");
    expect(cell.querySelectorAll("p")).toHaveLength(1);
  });

  it("keeps the '-' for a customer with no company, and the department under it", async () => {
    mockFetch();
    render(<Customers />);
    await loaded();
    const cell = cellsOf("คุณกมล")[1];
    const dash = within(cell).getByText("-");
    expect(dash).toHaveClass("text-gray-700", "font-medium");
    expect(within(cell).getByText("จัดซื้อ")).toHaveClass("text-sm", "text-gray-500");
    expect(dash.compareDocumentPosition(within(cell).getByText("จัดซื้อ")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("lets the name and company cells wrap (the table stays nowrap for the rest)", async () => {
    mockFetch();
    render(<Customers />);
    await loaded();
    const cells = cellsOf("คุณสมชาย");
    expect(cells[0]).toHaveClass("whitespace-normal", "min-w-[9rem]");
    expect(cells[1]).toHaveClass("whitespace-normal", "min-w-[10rem]");
    expect(customerTable()).toHaveClass("whitespace-nowrap");
    for (const cell of cells.slice(2)) expect(cell).not.toHaveClass("whitespace-normal");
  });

  it("puts the time of บันทึกล่าสุด on its own small gray line under the date (at 1,024 px the one-line date and time left the table 24 px too wide)", async () => {
    mockFetch();
    render(<Customers />);
    await loaded();
    const cell = within(screen.getByRole("row", { name: "ดูข้อมูล คุณสมชาย" })).getByTestId("customer-note-updated-at");
    // 2026-01-01T00:00Z is 07:00 in Bangkok.
    const time = within(cell).getByText("07:00");
    expect(time).toHaveClass("block", "text-xs", "text-gray-400");
    // A separate element directly in the cell; the date is not inside it.
    expect(time.parentElement).toBe(cell);
    expect(time.textContent).toBe("07:00");
    // The cell as a whole still reads date, then time — both there, in that order.
    expect(cell.textContent).toBe("01 ม.ค. 2026 07:00");
    expect(cell.textContent?.indexOf("01 ม.ค. 2026")).toBeLessThan(cell.textContent?.indexOf("07:00") ?? -1);
    // The fixed-width month box that lines the dates up stays.
    expect(cell.querySelector("span.inline-block")?.className).toMatch(/w-\[/);
    // The cell keeps its test id, its digits and its sort header.
    expect(cell).toHaveClass("tabular-nums");
  });

  it("a customer with no note activity still shows just '-' in บันทึกล่าสุด, no time line", async () => {
    mockFetch();
    render(<Customers />);
    await loaded();
    const cell = within(screen.getByRole("row", { name: "ดูข้อมูล คุณกมล" })).getByTestId("customer-note-updated-at");
    expect(cell.textContent).toBe("-");
    expect(cell.querySelector("span.block")).toBeNull();
  });

  it("uses the tighter px-3 cell padding", async () => {
    mockFetch();
    render(<Customers />);
    await loaded();
    for (const th of within(customerTable()).getAllByRole("columnheader")) {
      expect(th).toHaveClass("px-3");
      expect(th).not.toHaveClass("px-4");
    }
    for (const td of cellsOf("คุณสมชาย")) {
      expect(td).toHaveClass("px-3");
      expect(td).not.toHaveClass("px-4");
    }
  });

  it("still finds a customer by the department", async () => {
    mockFetch();
    render(<Customers />);
    await loaded();
    fireEvent.change(screen.getByRole("textbox", { name: "ค้นหาลูกค้า" }), { target: { value: "แล็บ" } });
    expect(screen.getByRole("row", { name: "ดูข้อมูล คุณสมชาย" })).toBeInTheDocument();
    expect(screen.queryByRole("row", { name: "ดูข้อมูล คุณสมหญิง" })).not.toBeInTheDocument();
  });

  it("still opens a customer from a click on the row, the green-row colour untouched", async () => {
    mockFetch({
      "/api/customers": [{ ...CUSTOMERS[0], noteUpdatedAt: new Date(Date.now() - 3600_000).toISOString() }, ...CUSTOMERS.slice(1)],
    });
    render(<Customers />);
    await loaded();
    const row = screen.getByRole("row", { name: "ดูข้อมูล คุณสมชาย" });
    expect(row).toHaveClass("bg-green-100");
    fireEvent.click(row);
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });

  it("the Excel file still has the department and the note", async () => {
    mockFetch();
    render(<Customers />);
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: "ส่งออก Excel" }));
    const { downloadExcel } = await import("@/app/lib/xlsxExport");
    await waitFor(() => expect(downloadExcel).toHaveBeenCalled());
    const sheet = (vi.mocked(downloadExcel).mock.calls[0][1] as { rows: Record<string, string>[] }[])[0];
    expect(Object.keys(sheet.rows[0])).toEqual([
      "ชื่อลูกค้า", "บริษัท", "จังหวัด", "เซลล์ผู้ดูแล", "แผนก", "เบอร์โทร", "อีเมล", "LINE ID", "ข้อมูลติดต่ออื่น", "บันทึกลูกค้า",
    ]);
    const byName = new Map(sheet.rows.map((r) => [r["ชื่อลูกค้า"], r]));
    expect(byName.get("คุณสมชาย")?.["แผนก"]).toBe("แล็บ");
    expect(byName.get("คุณสมชาย")?.["บันทึกลูกค้า"]).toBe("โทรกลับ");
  });
});

describe("/customers — the companies table fits", () => {
  it("has seven columns: no หมายเหตุ header, จัดการ last", async () => {
    mockFetch();
    render(<Customers />);
    await openCompaniesTab();
    expect(headerTexts(companyTable())).toEqual([
      "ชื่อบริษัท", "จังหวัด", "อำเภอ", "เซลล์ผู้ดูแล", "ลูกค้า", "เบอร์โทร", "จัดการ",
    ]);
    expect(within(companyTable()).queryByText("หมายเหตุ")).not.toBeInTheDocument();
    for (const name of ["บริษัท ก", "บริษัท ข"]) expect(cellsOf(name)).toHaveLength(7);
  });

  it("shows the note as one truncated gray line under the name, the whole note on hover", async () => {
    mockFetch();
    render(<Customers />);
    await openCompaniesTab();
    const cell = cellsOf("บริษัท ก")[0];
    const name = within(cell).getByText("บริษัท ก");
    const note = within(cell).getByText(LONG_NOTE);
    expect(note).toHaveClass("text-sm", "text-gray-500", "truncate", "max-w-[18rem]");
    expect(note).toHaveAttribute("title", LONG_NOTE);
    expect(name.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("shows no note line, and no '-', for a company without a note", async () => {
    mockFetch();
    render(<Customers />);
    await openCompaniesTab();
    const cell = cellsOf("บริษัท ข")[0];
    expect(cell.textContent).toBe("บริษัท ข");
    expect(cell.querySelectorAll("p")).toHaveLength(1);
    expect(within(cell).queryByText("-")).not.toBeInTheDocument();
  });

  it("lets the name cell wrap (the table stays nowrap for the rest)", async () => {
    mockFetch();
    render(<Customers />);
    await openCompaniesTab();
    const cells = cellsOf("บริษัท ก");
    expect(cells[0]).toHaveClass("whitespace-normal", "min-w-[10rem]");
    expect(companyTable()).toHaveClass("whitespace-nowrap");
    for (const cell of cells.slice(1)) expect(cell).not.toHaveClass("whitespace-normal");
  });

  it("uses the tighter px-3 cell padding", async () => {
    mockFetch();
    render(<Customers />);
    await openCompaniesTab();
    for (const th of within(companyTable()).getAllByRole("columnheader")) {
      expect(th).toHaveClass("px-3");
      expect(th).not.toHaveClass("px-4");
    }
    for (const td of cellsOf("บริษัท ก")) {
      expect(td).toHaveClass("px-3");
      expect(td).not.toHaveClass("px-4");
    }
  });

  it("still opens a company from a click on the row", async () => {
    mockFetch();
    render(<Customers />);
    await openCompaniesTab();
    fireEvent.click(screen.getByRole("row", { name: "ดูข้อมูล บริษัท ก" }));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });
});

describe("/customers — the salespeople table's padding", () => {
  it("uses the tighter px-3 cell padding too", async () => {
    mockFetch();
    render(<Customers />);
    await loaded();
    fireEvent.click(tab(/^พนักงานขาย/));
    const table = (await screen.findByText("ชื่อพนักงานขาย")).closest("table")!;
    for (const th of within(table).getAllByRole("columnheader")) expect(th).toHaveClass("px-3");
    for (const td of within(screen.getByRole("row", { name: "ดูข้อมูล คุณวิชัย" })).getAllByRole("cell")) expect(td).toHaveClass("px-3");
  });
});

describe("/customers — the loading, error and empty rows span the seven columns", () => {
  const skeletonCells = () => Array.from(document.querySelectorAll("tr.animate-pulse")).map((r) => r.querySelectorAll("td").length);

  it("customers: the skeleton rows have seven cells", async () => {
    mockFetch({ "/api/customers": "hang" });
    render(<Customers />);
    await waitFor(() => expect(skeletonCells().length).toBeGreaterThan(0));
    for (const n of skeletonCells()) expect(n).toBe(7);
  });

  it("customers: the load-failed row spans seven", async () => {
    mockFetch({ "/api/customers": "fail" });
    render(<Customers />);
    const alert = await screen.findByRole("alert");
    expect((alert.closest("td") as HTMLTableCellElement).colSpan).toBe(7);
  });

  it("customers: the 'no customers yet' row spans seven", async () => {
    mockFetch({ "/api/customers": [] });
    render(<Customers />);
    const text = await screen.findByText("ยังไม่มีข้อมูลลูกค้า");
    expect((text.closest("td") as HTMLTableCellElement).colSpan).toBe(7);
  });

  it("companies: the skeleton rows have seven cells", async () => {
    mockFetch({ "/api/companies": "hang" });
    render(<Customers />);
    // The three lists load together: with the companies hanging, nothing else
    // has arrived either, so go straight to the tab.
    fireEvent.click(tab(/^บริษัท/));
    await waitFor(() => expect(skeletonCells().length).toBeGreaterThan(0));
    for (const n of skeletonCells()) expect(n).toBe(7);
  });

  it("companies: the load-failed row spans seven", async () => {
    mockFetch({ "/api/companies": "fail" });
    render(<Customers />);
    await loaded();
    fireEvent.click(tab(/^บริษัท/));
    const alert = await screen.findByRole("alert");
    expect((alert.closest("td") as HTMLTableCellElement).colSpan).toBe(7);
  });

  it("companies: the 'no companies yet' row spans seven", async () => {
    mockFetch({ "/api/companies": [] });
    render(<Customers />);
    await loaded();
    fireEvent.click(tab(/^บริษัท/));
    const text = await screen.findByText("ยังไม่มีข้อมูลบริษัท");
    expect((text.closest("td") as HTMLTableCellElement).colSpan).toBe(7);
  });
});

describe("/customers — the header buttons wrap instead of being squeezed", () => {
  /** The box that holds a tab's header buttons, found through its main button. */
  const groupOf = (button: HTMLElement) => button.parentElement as HTMLElement;
  const expectWrapping = (group: HTMLElement, buttonCount: number) => {
    expect(group).toHaveClass("flex", "flex-wrap", "items-center", "gap-2", "sm:gap-3");
    expect(group.children).toHaveLength(buttonCount);
    for (const child of Array.from(group.children)) expect(child).toHaveClass("whitespace-nowrap");
  };

  it("customers: ส่งออก Excel and เพิ่มลูกค้า", async () => {
    mockFetch();
    render(<Customers />);
    await loaded();
    expectWrapping(groupOf(screen.getByRole("button", { name: "เพิ่มลูกค้า" })), 2);
  });

  it("companies: เพิ่มบริษัท", async () => {
    mockFetch();
    render(<Customers />);
    await openCompaniesTab();
    expectWrapping(groupOf(screen.getByRole("button", { name: "เพิ่มบริษัท" })), 1);
  });

  it("salespeople: เพิ่มพนักงานขาย", async () => {
    mockFetch();
    render(<Customers />);
    await loaded();
    fireEvent.click(tab(/^พนักงานขาย/));
    expectWrapping(groupOf(await screen.findByRole("button", { name: "เพิ่มพนักงานขาย" })), 1);
  });

  it("equipment: ส่งออก Excel, แจ้งเตือน and เพิ่มอุปกรณ์", async () => {
    mockFetch();
    render(<Customers />);
    await loaded();
    fireEvent.click(tab(/^อุปกรณ์ที่ขาย/));
    await screen.findByText("SN-01");
    const group = groupOf(screen.getByRole("button", { name: "เพิ่มอุปกรณ์" }));
    expectWrapping(group, 3);
    expect(within(group).getByRole("link", { name: /แจ้งเตือน/ })).toHaveClass("whitespace-nowrap");
  });
});

describe("/customers — the equipment tab on a phone", () => {
  it("its scroll box is positioned, so the invisible จัดการ header span stays inside it", async () => {
    mockFetch();
    render(<Customers />);
    await loaded();
    fireEvent.click(tab(/^อุปกรณ์ที่ขาย/));
    await screen.findByText("SN-01");
    const box = screen.getByRole("table").parentElement as HTMLElement;
    // `sr-only` is position: absolute. With no positioned ancestor inside the
    // scroll box its containing block is OUTSIDE the box, and it widens the page.
    expect(box).toHaveClass("overflow-x-auto", "relative");
    expect(box.querySelector("span.sr-only")).not.toBeNull();
  });
});
