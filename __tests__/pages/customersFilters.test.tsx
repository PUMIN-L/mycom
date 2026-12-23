/**
 * /customers step 4 (2026-12-23) — convenience:
 *  - the customers and companies tabs filter by เซลล์ผู้ดูแล and by จังหวัด
 *    (two dropdowns beside the search box, ANDed with it and with each other);
 *  - the salespeople tab says how many companies each looks after, and that
 *    number leads to the companies tab filtered to that person;
 *  - the customer window shows their company and their machines, the company
 *    window shows its machines, and "ดูในแท็บอุปกรณ์ที่ขาย" jumps to the
 *    equipment tab with its search filled in;
 *  - two small things from step 3: the legend gets its own line under the
 *    search row, and the page keeps room at the bottom for the bell.
 */
import { render, screen, fireEvent, within, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import Customers from "@/app/customers/page";
import { downloadExcel } from "@/app/lib/xlsxExport";
import { formatDisplayDate, toLocalDateString } from "@/app/lib/dateFormat";

const { replaceMock } = vi.hoisted(() => ({ replaceMock: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: replaceMock, prefetch: vi.fn(), back: vi.fn() }),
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

// ── A matchMedia that answers for (min-width: 1024px) ────────────────────────

function installMatchMedia(wide: boolean) {
  window.matchMedia = vi.fn((query: string) => ({
    matches: query === "(min-width: 1024px)" ? wide : false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
}
function removeMatchMedia() {
  delete (window as unknown as { matchMedia?: unknown }).matchMedia;
}

// ── Fixtures ─────────────────────────────────────────────────────────────────

const BLANK = { addressNo: "", moo: "", soi: "", road: "", subDistrict: "", district: "", postalCode: "", phone: "", note: "" };
// The API's order, newest added first. "กทม." and "กรุงเทพมหานคร" are one province.
const COMPANIES = [
  { ...BLANK, id: "co1", name: "บริษัท ก", province: "กทม.", salespersonId: "s1", addressNo: "12", road: "สุขุมวิท", subDistrict: "บางนา", district: "บางนา", postalCode: "10260", phone: "021111111" },
  { ...BLANK, id: "co2", name: "บริษัท ข", province: "กรุงเทพมหานคร", salespersonId: "s2" },
  { ...BLANK, id: "co3", name: "บริษัท ค", province: "ชลบุรี", salespersonId: "s1" },
  { ...BLANK, id: "co4", name: "บริษัท ง", province: "" },
  { ...BLANK, id: "co5", name: "บริษัท จ", province: "ระยอง", salespersonId: "s1" },
];
// Not in Thai order on purpose: วิชัย, มาลี, สมศรี → มาลี, วิชัย, สมศรี.
const SALESPEOPLE = [
  { id: "s1", name: "คุณวิชัย", phone: "0861111111", email: "wichai@example.com", note: "" },
  { id: "s2", name: "คุณมาลี", phone: "", email: "", note: "" },
  { id: "s3", name: "คุณสมศรี", phone: "", email: "", note: "" },
];

function customer(over: Record<string, unknown>) {
  return {
    id: "x", companyId: "", companyName: "", name: "x", department: "", phone: "", email: "", note: "",
    createdAt: "2025-01-01T00:00:00.000Z", noteUpdatedAt: null, ...over,
  };
}
const CUSTOMERS = [
  customer({ id: "c1", companyId: "co1", companyName: "บริษัท ก", name: "คุณสมชาย", phone: "0812345678", note: "โทรกลับ", noteUpdatedAt: "2026-03-06T05:00:00.000Z" }),
  customer({ id: "c2", companyId: "co2", companyName: "บริษัท ข", name: "คุณสมหญิง", note: "นัดแล้ว", noteUpdatedAt: "2026-03-05T05:00:00.000Z" }),
  customer({ id: "c3", name: "คุณกมล", note: "ไม่มีบริษัท", noteUpdatedAt: "2026-03-04T05:00:00.000Z" }),
  customer({ id: "c4", companyId: "co3", companyName: "บริษัท ค", name: "คุณอนันต์", note: "รอใบเสนอราคา", noteUpdatedAt: "2026-03-03T05:00:00.000Z" }),
  customer({ id: "c5", companyId: "co4", companyName: "บริษัท ง", name: "คุณพรทิพย์", note: "ไม่มีผู้ดูแล", noteUpdatedAt: "2026-03-02T05:00:00.000Z" }),
  customer({ id: "c6", companyId: "co5", companyName: "บริษัท จ", name: "คุณธนา", note: "ระยอง", noteUpdatedAt: "2026-03-01T05:00:00.000Z" }),
];
const ALL_CUSTOMERS = ["คุณกมล", "คุณธนา", "คุณพรทิพย์", "คุณสมชาย", "คุณสมหญิง", "คุณอนันต์"];
const ALL_COMPANIES = ["บริษัท ก", "บริษัท ข", "บริษัท ค", "บริษัท ง", "บริษัท จ"];

/** Today plus `days`, as a stored warranty date (the local calendar, like the tab). */
const day = (days: number) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return toLocalDateString(d);
};
function machine(id: string, over: Record<string, unknown> = {}) {
  return {
    id, customerId: "c1", productId: "p1", serialNumber: `SN-${id}`, quotationNumber: "", warrantyCertNumber: "",
    warrantyType: "1 ปี", warrantyStartDate: null, warrantyEndDate: null, status: "Active",
    createdAt: "2026-01-01T00:00:00.000Z", customerName: "คุณสมชาย", companyName: "บริษัท ก",
    productName: `เครื่อง ${id}`, ...over,
  };
}

let customers: unknown[];
let companies: unknown[];
let salespeople: unknown[];

/** What each URL answers; a function in the map is called with the URL. "hang" never answers, "fail" is HTTP 500, "401" is HTTP 401. */
type Answer = unknown | ((url: string) => unknown);
function mockFetch(over: Record<string, Answer> = {}) {
  const base: Record<string, Answer> = {
    "/api/customers": customers,
    "/api/companies": companies,
    "/api/salespeople": salespeople,
    "/api/salespeople/default-approver": { salespersonId: null },
    "/api/admin/equipments": [],
    "/api/admin/equipments?count=1": { count: 0 },
    ...over,
  };
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    let answer: unknown = url in base ? base[url] : [];
    if (typeof answer === "function") answer = (answer as (u: string) => unknown)(url);
    if (answer === "hang") return new Promise(() => {});
    if (answer === "fail") return { ok: false, status: 500, json: async () => ({ error: "x" }) };
    if (answer === "401") return { ok: false, status: 401, json: async () => ({ error: "Unauthorized" }) };
    return { ok: true, status: 200, json: async () => answer };
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}
const callsTo = (fetchMock: ReturnType<typeof mockFetch>, url: string) =>
  fetchMock.mock.calls.filter(([u]) => String(u) === url).length;

// ── Helpers ──────────────────────────────────────────────────────────────────

const tab = (name: RegExp) => screen.getByRole("tab", { name });
/** The names of the rows of the table on screen (customers, companies or salespeople), however they are ordered. */
const shown = () =>
  screen
    .queryAllByRole("row", { name: /^ดูข้อมูล / })
    .map((r) => (r.getAttribute("aria-label") ?? "").replace(/^ดูข้อมูล /, ""))
    .sort();
const expectShown = (names: string[]) => expect(shown()).toEqual([...names].sort());
const cardNames = (list: string) =>
  within(screen.getByRole("list", { name: list })).getAllByRole("listitem").map((li) => (li.getAttribute("aria-label") ?? "").replace(/^ดูข้อมูล /, "")).sort();

const SALESPERSON_ALL = "เซลล์ผู้ดูแล: ทั้งหมด";
const PROVINCE_ALL = "จังหวัด: ทั้งหมด";
const trigger = (name: string) => screen.getByRole("button", { name });
const openPanel = () => document.querySelector("[data-dropdown-panel]") as HTMLElement;
/** Open a dropdown (by what its closed button says) and choose one of its options. */
function pick(triggerName: string, option: string) {
  fireEvent.click(trigger(triggerName));
  fireEvent.click(within(openPanel()).getByRole("button", { name: option }));
}
/** What a dropdown offers, top to bottom; it is closed again afterwards. */
function optionsOf(triggerName: string): string[] {
  fireEvent.click(trigger(triggerName));
  const labels = Array.from(openPanel().querySelectorAll("button")).map((b) => b.textContent ?? "");
  fireEvent.keyDown(document, { key: "Escape" });
  return labels;
}
const searchBox = (label: string) => screen.getByRole("textbox", { name: label }) as HTMLInputElement;
const countText = (testId: string) => (screen.getByTestId(testId).textContent ?? "").trim();

async function loaded() {
  await screen.findByText("คุณสมชาย");
}
async function openTab(name: RegExp, marker: string) {
  await loaded();
  fireEvent.click(tab(name));
  await screen.findByText(marker);
}
const openCompaniesTab = () => openTab(/^บริษัท/, "ชื่อบริษัท");
const openSalespeopleTab = () => openTab(/^พนักงานขาย/, "ชื่อพนักงานขาย");

beforeEach(() => {
  window.history.replaceState({}, "", "/customers");
  customers = CUSTOMERS;
  companies = COMPANIES;
  salespeople = SALESPEOPLE;
});
afterEach(() => {
  removeMatchMedia();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

// ── 1. Customers: the two filters ────────────────────────────────────────────

describe("/customers — the customers tab filters by เซลล์ผู้ดูแล and จังหวัด", () => {
  it("has two dropdowns in the search row, beside the search box — and no native <select> on the page", async () => {
    mockFetch();
    render(<Customers />);
    await loaded();
    const row = screen.getByTestId("customer-search-row");
    expect(row).toContainElement(searchBox("ค้นหาลูกค้า"));
    expect(row).toContainElement(trigger(SALESPERSON_ALL));
    expect(row).toContainElement(trigger(PROVINCE_ALL));
    expect(document.querySelector("select")).toBeNull();
    // Named for a screen reader even when the closed button shows only a person's name.
    expect(within(row).getByRole("group", { name: "กรองตามผู้ดูแลบริษัท" })).toContainElement(trigger(SALESPERSON_ALL));
    expect(within(row).getByRole("group", { name: "กรองตามจังหวัด" })).toContainElement(trigger(PROVINCE_ALL));
  });

  it("offers ทั้งหมด first, every salesperson in Thai order, ไม่มีผู้ดูแล last", async () => {
    mockFetch();
    render(<Customers />);
    await loaded();
    expect(optionsOf(SALESPERSON_ALL)).toEqual([SALESPERSON_ALL, "คุณมาลี", "คุณวิชัย", "คุณสมศรี", "ไม่มีผู้ดูแล"]);
  });

  it("offers ทั้งหมด first, only the provinces the companies have — กทม. and กรุงเทพมหานคร as one — and ไม่ระบุจังหวัด last", async () => {
    mockFetch();
    render(<Customers />);
    await loaded();
    expect(optionsOf(PROVINCE_ALL)).toEqual([PROVINCE_ALL, "กรุงเทพมหานคร", "ชลบุรี", "ระยอง", "ไม่ระบุจังหวัด"]);
  });

  it("the province list has a search box (77 provinces); the few salespeople do not", async () => {
    mockFetch();
    render(<Customers />);
    await loaded();
    fireEvent.click(trigger(PROVINCE_ALL));
    expect(openPanel().querySelector("input")).not.toBeNull();
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.click(trigger(SALESPERSON_ALL));
    expect(openPanel().querySelector("input")).toBeNull();
    fireEvent.keyDown(document, { key: "Escape" });
  });

  it("a long list of salespeople gets a search box too", async () => {
    salespeople = Array.from({ length: 12 }, (_, i) => ({ id: `s${i + 1}`, name: `คนขาย ${i + 1}`, phone: "", email: "", note: "" }));
    mockFetch();
    render(<Customers />);
    await loaded();
    fireEvent.click(trigger(SALESPERSON_ALL));
    expect(openPanel().querySelector("input")).not.toBeNull();
    fireEvent.keyDown(document, { key: "Escape" });
  });

  it("starts with everyone, and the count is the plain total", async () => {
    mockFetch();
    render(<Customers />);
    await loaded();
    expectShown(ALL_CUSTOMERS);
    expect(countText("customer-count")).toBe("(6)");
  });

  it("เซลล์ผู้ดูแล: shows only the customers of the companies that person looks after", async () => {
    mockFetch();
    render(<Customers />);
    await loaded();
    pick(SALESPERSON_ALL, "คุณวิชัย");
    expectShown(["คุณสมชาย", "คุณอนันต์", "คุณธนา"]);
    expect(trigger("คุณวิชัย")).toBeInTheDocument();
    pick("คุณวิชัย", "คุณมาลี");
    expectShown(["คุณสมหญิง"]);
    pick("คุณมาลี", "คุณสมศรี");
    expectShown([]);
  });

  it("ไม่มีผู้ดูแล: a customer with no company, and one whose company has nobody", async () => {
    mockFetch();
    render(<Customers />);
    await loaded();
    pick(SALESPERSON_ALL, "ไม่มีผู้ดูแล");
    expectShown(["คุณกมล", "คุณพรทิพย์"]);
  });

  it("จังหวัด: 'กทม.' and 'กรุงเทพมหานคร' companies are one province", async () => {
    mockFetch();
    render(<Customers />);
    await loaded();
    pick(PROVINCE_ALL, "กรุงเทพมหานคร");
    expectShown(["คุณสมชาย", "คุณสมหญิง"]);
    pick("กรุงเทพมหานคร", "ชลบุรี");
    expectShown(["คุณอนันต์"]);
  });

  it("ไม่ระบุจังหวัด: no company, or a company with no province", async () => {
    mockFetch();
    render(<Customers />);
    await loaded();
    pick(PROVINCE_ALL, "ไม่ระบุจังหวัด");
    expectShown(["คุณกมล", "คุณพรทิพย์"]);
  });

  it("ทั้งหมด puts everyone back", async () => {
    mockFetch();
    render(<Customers />);
    await loaded();
    pick(SALESPERSON_ALL, "คุณมาลี");
    pick("คุณมาลี", SALESPERSON_ALL);
    expectShown(ALL_CUSTOMERS);
    expect(countText("customer-count")).toBe("(6)");
  });

  it("the two filters narrow together, and with the search (an AND of all three)", async () => {
    mockFetch();
    render(<Customers />);
    await loaded();
    pick(SALESPERSON_ALL, "คุณวิชัย");
    pick(PROVINCE_ALL, "กรุงเทพมหานคร");
    expectShown(["คุณสมชาย"]);

    // Clear the province: back to all three of วิชัย's; the search takes it down to one.
    pick("กรุงเทพมหานคร", PROVINCE_ALL);
    expectShown(["คุณสมชาย", "คุณอนันต์", "คุณธนา"]);
    fireEvent.change(searchBox("ค้นหาลูกค้า"), { target: { value: "ธนา" } });
    expectShown(["คุณธนา"]);
    // A search that matches nobody of that person's.
    fireEvent.change(searchBox("ค้นหาลูกค้า"), { target: { value: "สมหญิง" } });
    expectShown([]);
  });

  it("the count says 'พบ N จาก M' as soon as a filter is on, as a search does", async () => {
    mockFetch();
    render(<Customers />);
    await loaded();
    pick(SALESPERSON_ALL, "คุณวิชัย");
    expect(countText("customer-count")).toBe("(พบ 3 จาก 6)");
    pick(PROVINCE_ALL, "ระยอง");
    expect(countText("customer-count")).toBe("(พบ 1 จาก 6)");
    pick("ระยอง", PROVINCE_ALL);
    pick("คุณวิชัย", SALESPERSON_ALL);
    expect(countText("customer-count")).toBe("(6)");
  });

  it("a filter that matches nobody says so — and ล้างคำค้น clears the search AND both filters", async () => {
    mockFetch();
    render(<Customers />);
    await loaded();
    pick(SALESPERSON_ALL, "คุณสมศรี");
    pick(PROVINCE_ALL, "ระยอง");
    fireEvent.change(searchBox("ค้นหาลูกค้า"), { target: { value: "ธนา" } });
    expectShown([]);
    const message = screen.getByText("ไม่พบลูกค้าที่ตรงกับคำค้นหรือตัวกรอง");
    fireEvent.click(within(message.parentElement as HTMLElement).getByRole("button", { name: "ล้างคำค้น" }));

    expectShown(ALL_CUSTOMERS);
    expect(searchBox("ค้นหาลูกค้า").value).toBe("");
    expect(trigger(SALESPERSON_ALL)).toBeInTheDocument();
    expect(trigger(PROVINCE_ALL)).toBeInTheDocument();
    expect(countText("customer-count")).toBe("(6)");
  });

  it("with only a search and no filter the empty message is the old one", async () => {
    mockFetch();
    render(<Customers />);
    await loaded();
    fireEvent.change(searchBox("ค้นหาลูกค้า"), { target: { value: "ไม่มีใครชื่อนี้" } });
    expect(screen.getByText("ไม่พบลูกค้าที่ตรงกับคำค้น")).toBeInTheDocument();
  });

  it("the search box's own ✕ clears only the search, not the filters", async () => {
    mockFetch();
    render(<Customers />);
    await loaded();
    pick(SALESPERSON_ALL, "คุณวิชัย");
    fireEvent.change(searchBox("ค้นหาลูกค้า"), { target: { value: "ธนา" } });
    fireEvent.click(within(screen.getByTestId("customer-search-row")).getByRole("button", { name: "ล้างคำค้น" }));
    expect(searchBox("ค้นหาลูกค้า").value).toBe("");
    expectShown(["คุณสมชาย", "คุณอนันต์", "คุณธนา"]);
  });

  it("the Excel export is what is shown: the rows follow the filters", async () => {
    mockFetch();
    render(<Customers />);
    await loaded();
    pick(SALESPERSON_ALL, "คุณวิชัย");
    pick(PROVINCE_ALL, "กรุงเทพมหานคร");
    fireEvent.click(screen.getByRole("button", { name: "ส่งออก Excel" }));
    await waitFor(() => expect(downloadExcel).toHaveBeenCalledTimes(1));
    const rows = vi.mocked(downloadExcel).mock.calls[0][1][0].rows as unknown as Record<string, string>[];
    expect(rows.map((r) => r["ชื่อลูกค้า"])).toEqual(["คุณสมชาย"]);
    expect(rows[0]["เซลล์ผู้ดูแล"]).toBe("คุณวิชัย");
    expect(rows[0]["จังหวัด"]).toBe("กรุงเทพมหานคร");
  });

  it("with the filters back to all the export is everyone again", async () => {
    mockFetch();
    render(<Customers />);
    await loaded();
    pick(SALESPERSON_ALL, "ไม่มีผู้ดูแล");
    pick("ไม่มีผู้ดูแล", SALESPERSON_ALL);
    fireEvent.click(screen.getByRole("button", { name: "ส่งออก Excel" }));
    await waitFor(() => expect(downloadExcel).toHaveBeenCalledTimes(1));
    const rows = vi.mocked(downloadExcel).mock.calls[0][1][0].rows as unknown as Record<string, string>[];
    expect(rows.map((r) => r["ชื่อลูกค้า"]).sort()).toEqual([...ALL_CUSTOMERS].sort());
  });

  it("the filters are for the customers tab: the companies tab has its own and starts at all", async () => {
    mockFetch();
    render(<Customers />);
    await loaded();
    pick(SALESPERSON_ALL, "คุณวิชัย");
    fireEvent.click(tab(/^บริษัท/));
    await screen.findByText("ชื่อบริษัท");
    expectShown(ALL_COMPANIES);
    expect(trigger(SALESPERSON_ALL)).toBeInTheDocument();
    fireEvent.click(tab(/^ลูกค้า/));
    expect(trigger("คุณวิชัย")).toBeInTheDocument();
    expectShown(["คุณสมชาย", "คุณอนันต์", "คุณธนา"]);
  });
});

// ── 1b. Page 1 after a change ────────────────────────────────────────────────

describe("/customers — changing a filter goes back to page 1", () => {
  const pad = (n: number) => String(n).padStart(3, "0");
  /** 150 customers: 001–100 in co1 (ชลบุรี, s1), 101–150 in co2 (ระยอง, s2). "ลูกค้า 001" has the newest note. */
  const MANY = Array.from({ length: 150 }, (_, i) =>
    customer({
      id: `m${pad(i + 1)}`,
      companyId: i < 100 ? "co1" : "co2",
      companyName: i < 100 ? "บริษัท ก" : "บริษัท ข",
      name: `ลูกค้า ${pad(i + 1)}`,
      note: `บันทึก ${i + 1}`,
      noteUpdatedAt: new Date(Date.UTC(2026, 8, 1) - i * 3600_000).toISOString(),
    })
  );
  const TWO_COMPANIES = [
    { ...BLANK, id: "co1", name: "บริษัท ก", province: "ชลบุรี", salespersonId: "s1" },
    { ...BLANK, id: "co2", name: "บริษัท ข", province: "ระยอง", salespersonId: "s2" },
  ];
  const pager = () => screen.getByTestId("customer-pagination");
  const pageShown = () =>
    `${(within(pager()).getByRole("textbox", { name: "ไปที่หน้า" }) as HTMLInputElement).value} ${pager().querySelector("label span")?.textContent}`;
  const firstShown = () => screen.getAllByRole("row", { name: /^ดูข้อมูล / })[0].getAttribute("aria-label");

  it.each([
    ["เซลล์ผู้ดูแล", SALESPERSON_ALL, "คุณวิชัย"],
    ["จังหวัด", PROVINCE_ALL, "ชลบุรี"],
  ])("%s: from page 3 to page 1 of the filtered list", async (_name, triggerName, option) => {
    customers = MANY;
    companies = TWO_COMPANIES;
    mockFetch();
    render(<Customers />);
    await screen.findByText("ลูกค้า 001");
    fireEvent.click(within(pager()).getByRole("button", { name: "ถัดไป" }));
    fireEvent.click(within(pager()).getByRole("button", { name: "ถัดไป" }));
    expect(pageShown()).toBe("3 / 3");

    pick(triggerName, option);
    // 100 customers is two pages; had the page stayed at 3 it would show page 2 (ลูกค้า 051…).
    expect(pageShown()).toBe("1 / 2");
    expect(firstShown()).toBe("ดูข้อมูล ลูกค้า 001");
    expect(pager().textContent).toContain("แสดง 1 ถึง 50 จาก 100 รายการ");
  });
});

// ── 2. Companies: the same two filters ───────────────────────────────────────

describe("/customers — the companies tab filters by เซลล์ผู้ดูแล and จังหวัด", () => {
  it("has the two dropdowns in the search row, with the same choices", async () => {
    mockFetch();
    render(<Customers />);
    await openCompaniesTab();
    const row = screen.getByTestId("company-search-row");
    expect(row).toContainElement(searchBox("ค้นหาบริษัท"));
    expect(row).toContainElement(trigger(SALESPERSON_ALL));
    expect(row).toContainElement(trigger(PROVINCE_ALL));
    expect(optionsOf(SALESPERSON_ALL)).toEqual([SALESPERSON_ALL, "คุณมาลี", "คุณวิชัย", "คุณสมศรี", "ไม่มีผู้ดูแล"]);
    expect(optionsOf(PROVINCE_ALL)).toEqual([PROVINCE_ALL, "กรุงเทพมหานคร", "ชลบุรี", "ระยอง", "ไม่ระบุจังหวัด"]);
    expect(document.querySelector("select")).toBeNull();
  });

  it("เซลล์ผู้ดูแล: the companies that person looks after; ไม่มีผู้ดูแล: the companies with nobody", async () => {
    mockFetch();
    render(<Customers />);
    await openCompaniesTab();
    pick(SALESPERSON_ALL, "คุณวิชัย");
    expectShown(["บริษัท ก", "บริษัท ค", "บริษัท จ"]);
    pick("คุณวิชัย", "ไม่มีผู้ดูแล");
    expectShown(["บริษัท ง"]);
  });

  it("จังหวัด: by official name — กทม. and กรุงเทพมหานคร are one; ไม่ระบุจังหวัด: a company with none", async () => {
    mockFetch();
    render(<Customers />);
    await openCompaniesTab();
    pick(PROVINCE_ALL, "กรุงเทพมหานคร");
    expectShown(["บริษัท ก", "บริษัท ข"]);
    pick("กรุงเทพมหานคร", "ไม่ระบุจังหวัด");
    expectShown(["บริษัท ง"]);
  });

  it("both together, and with the search", async () => {
    mockFetch();
    render(<Customers />);
    await openCompaniesTab();
    pick(SALESPERSON_ALL, "คุณวิชัย");
    pick(PROVINCE_ALL, "กรุงเทพมหานคร");
    expectShown(["บริษัท ก"]);
    pick("กรุงเทพมหานคร", PROVINCE_ALL);
    // The search takes วิชัย's three down to the one in ชลบุรี.
    fireEvent.change(searchBox("ค้นหาบริษัท"), { target: { value: "ชลบุรี" } });
    expectShown(["บริษัท ค"]);
  });

  it("the count says 'พบ N จาก M' as soon as a filter is on", async () => {
    mockFetch();
    render(<Customers />);
    await openCompaniesTab();
    expect(countText("company-count")).toBe("(5)");
    pick(SALESPERSON_ALL, "คุณวิชัย");
    expect(countText("company-count")).toBe("(พบ 3 จาก 5)");
  });

  it("a filter that matches nobody says so — and ล้างคำค้น clears the search AND both filters", async () => {
    mockFetch();
    render(<Customers />);
    await openCompaniesTab();
    pick(SALESPERSON_ALL, "คุณสมศรี");
    pick(PROVINCE_ALL, "ชลบุรี");
    expectShown([]);
    const message = screen.getByText("ไม่พบบริษัทที่ตรงกับคำค้นหรือตัวกรอง");
    fireEvent.click(within(message.parentElement as HTMLElement).getByRole("button", { name: "ล้างคำค้น" }));
    expectShown(ALL_COMPANIES);
    expect(trigger(SALESPERSON_ALL)).toBeInTheDocument();
    expect(trigger(PROVINCE_ALL)).toBeInTheDocument();
    expect(searchBox("ค้นหาบริษัท").value).toBe("");
    expect(countText("company-count")).toBe("(5)");
  });

  it("changing a filter goes back to page 1", async () => {
    const pad = (n: number) => String(n).padStart(3, "0");
    companies = Array.from({ length: 120 }, (_, i) => ({
      ...BLANK,
      id: `k${pad(i + 1)}`,
      name: `บริษัท ${pad(i + 1)}`,
      province: i < 100 ? "ชลบุรี" : "ระยอง",
      salespersonId: i < 100 ? "s1" : "s2",
    }));
    customers = [];
    mockFetch();
    render(<Customers />);
    fireEvent.click(await screen.findByRole("tab", { name: /^บริษัท/ }));
    await screen.findByText("ชื่อบริษัท");
    const pager = () => screen.getByTestId("company-pagination");
    fireEvent.click(within(pager()).getByRole("button", { name: "ถัดไป" }));
    fireEvent.click(within(pager()).getByRole("button", { name: "ถัดไป" }));
    expect(pager().textContent).toContain("แสดง 101 ถึง 120 จาก 120 รายการ");

    pick(SALESPERSON_ALL, "คุณวิชัย");
    expect(pager().textContent).toContain("แสดง 1 ถึง 50 จาก 100 รายการ");
  });

  it("on a phone the same dropdowns sit above the cards, and they filter them", async () => {
    installMatchMedia(false);
    mockFetch();
    render(<Customers />);
    await screen.findByRole("list", { name: "รายชื่อลูกค้า" });
    fireEvent.click(tab(/^บริษัท/));
    await screen.findByRole("list", { name: "รายชื่อบริษัท" });
    pick(SALESPERSON_ALL, "คุณมาลี");
    expect(cardNames("รายชื่อบริษัท")).toEqual(["บริษัท ข"]);
    fireEvent.click(tab(/^ลูกค้า/));
    await screen.findByRole("list", { name: "รายชื่อลูกค้า" });
    pick(PROVINCE_ALL, "ชลบุรี");
    expect(cardNames("รายชื่อลูกค้า")).toEqual(["คุณอนันต์"]);
  });
});

// ── 3. Salespeople: บริษัทที่ดูแล ────────────────────────────────────────────

describe("/customers — the salespeople tab: บริษัทที่ดูแล", () => {
  const countButton = (name: string) => screen.getByRole("button", { name: `ดูบริษัทที่ ${name} ดูแล` });

  it("a column after the name counts the companies each person looks after — and 0 is a real 0", async () => {
    mockFetch();
    render(<Customers />);
    await openSalespeopleTab();
    const table = screen.getByText("ชื่อพนักงานขาย").closest("table") as HTMLElement;
    expect(within(table).getAllByRole("columnheader").map((h) => (h.textContent ?? "").replace(/[↕↑↓]/g, ""))).toEqual([
      "ชื่อพนักงานขาย", "บริษัทที่ดูแล", "เบอร์โทร", "อีเมล", "จัดการ",
    ]);
    expect(countButton("คุณวิชัย")).toHaveTextContent("3");
    expect(countButton("คุณมาลี")).toHaveTextContent("1");
    expect(countButton("คุณสมศรี")).toHaveTextContent("0");
    // One cell per header, in every row.
    for (const name of ["คุณวิชัย", "คุณมาลี", "คุณสมศรี"]) {
      expect(within(screen.getByRole("row", { name: `ดูข้อมูล ${name}` })).getAllByRole("cell")).toHaveLength(5);
    }
  });

  it("the number leads to the companies tab, filtered to that person, with the search cleared and without opening the person's window", async () => {
    mockFetch();
    render(<Customers />);
    await openCompaniesTab();
    fireEvent.change(searchBox("ค้นหาบริษัท"), { target: { value: "บริษัท ข" } });
    expectShown(["บริษัท ข"]);
    fireEvent.click(tab(/^พนักงานขาย/));
    await screen.findByText("ชื่อพนักงานขาย");

    fireEvent.click(countButton("คุณวิชัย"));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(tab(/^บริษัท/)).toHaveAttribute("aria-selected", "true");
    expect(window.location.search).toBe("?tab=companies");
    expect(searchBox("ค้นหาบริษัท").value).toBe("");
    expect(trigger("คุณวิชัย")).toBeInTheDocument();
    expectShown(["บริษัท ก", "บริษัท ค", "บริษัท จ"]);
    expect(countText("company-count")).toBe("(พบ 3 จาก 5)");
  });

  it("the list it leads to is as long as the number said (a province left over on that tab is cleared)", async () => {
    mockFetch();
    render(<Customers />);
    await openCompaniesTab();
    pick(PROVINCE_ALL, "ระยอง");
    fireEvent.click(tab(/^พนักงานขาย/));
    await screen.findByText("ชื่อพนักงานขาย");
    fireEvent.click(countButton("คุณวิชัย"));
    expect(trigger(PROVINCE_ALL)).toBeInTheDocument();
    expectShown(["บริษัท ก", "บริษัท ค", "บริษัท จ"]);
  });

  it("goes to page 1 of the companies", async () => {
    const pad = (n: number) => String(n).padStart(3, "0");
    companies = Array.from({ length: 120 }, (_, i) => ({ ...BLANK, id: `k${pad(i + 1)}`, name: `บริษัท ${pad(i + 1)}`, province: "ชลบุรี", salespersonId: i < 100 ? "s1" : "s2" }));
    mockFetch();
    render(<Customers />);
    fireEvent.click(await screen.findByRole("tab", { name: /^บริษัท/ }));
    await screen.findByText("ชื่อบริษัท");
    fireEvent.click(within(screen.getByTestId("company-pagination")).getByRole("button", { name: "ถัดไป" }));
    fireEvent.click(within(screen.getByTestId("company-pagination")).getByRole("button", { name: "ถัดไป" }));
    fireEvent.click(tab(/^พนักงานขาย/));
    await screen.findByText("ชื่อพนักงานขาย");
    fireEvent.click(countButton("คุณวิชัย"));
    expect(screen.getByTestId("company-pagination").textContent).toContain("แสดง 1 ถึง 50 จาก 100 รายการ");
  });

  it("Enter on the number does not open the person's window either", async () => {
    mockFetch();
    render(<Customers />);
    await openSalespeopleTab();
    fireEvent.keyDown(countButton("คุณวิชัย"), { key: "Enter" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("while the companies are not loaded: '-', not a button", async () => {
    mockFetch({ "/api/companies": "fail" });
    render(<Customers />);
    await openSalespeopleTab();
    expect(screen.queryByRole("button", { name: /^ดูบริษัทที่ / })).not.toBeInTheDocument();
    const row = screen.getByRole("row", { name: "ดูข้อมูล คุณวิชัย" });
    expect(within(row).getByTestId("salesperson-company-count")).toHaveTextContent("-");
  });

  it("on a phone each card has the line, with the same button", async () => {
    installMatchMedia(false);
    mockFetch();
    render(<Customers />);
    await screen.findByRole("list", { name: "รายชื่อลูกค้า" });
    fireEvent.click(tab(/^พนักงานขาย/));
    await screen.findByRole("list", { name: "รายชื่อพนักงานขาย" });
    const card = screen.getByRole("listitem", { name: "ดูข้อมูล คุณวิชัย" });
    expect(card).toHaveTextContent("บริษัทที่ดูแล");
    expect(within(card).getByRole("button", { name: "ดูบริษัทที่ คุณวิชัย ดูแล" })).toHaveTextContent("3");
    expect(within(screen.getByRole("listitem", { name: "ดูข้อมูล คุณสมศรี" })).getByRole("button", { name: "ดูบริษัทที่ คุณสมศรี ดูแล" })).toHaveTextContent("0");

    fireEvent.click(within(card).getByRole("button", { name: "ดูบริษัทที่ คุณวิชัย ดูแล" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await screen.findByRole("list", { name: "รายชื่อบริษัท" });
    expect(cardNames("รายชื่อบริษัท")).toEqual(["บริษัท ก", "บริษัท ค", "บริษัท จ"]);
    expect(trigger("คุณวิชัย")).toBeInTheDocument();
  });

  it("on a phone with the companies not loaded the card says '-'", async () => {
    installMatchMedia(false);
    mockFetch({ "/api/companies": "fail" });
    render(<Customers />);
    await screen.findByRole("list", { name: "รายชื่อลูกค้า" });
    fireEvent.click(tab(/^พนักงานขาย/));
    const card = await screen.findByRole("listitem", { name: "ดูข้อมูล คุณวิชัย" });
    expect(within(card).queryByRole("button", { name: /^ดูบริษัทที่ / })).not.toBeInTheDocument();
    expect(within(card).getByTestId("salesperson-company-count")).toHaveTextContent("-");
  });
});

// ── 4. The customer window: their company, their machines ────────────────────

describe("/customers — the customer window shows their company", () => {
  async function openCustomer(name: string) {
    await loaded();
    fireEvent.click(screen.getByRole("row", { name: `ดูข้อมูล ${name}` }));
    return screen.findByRole("dialog", { name });
  }

  it("a บริษัท box with the address, the phone (click to copy) and the เซลล์ผู้ดูแล", async () => {
    mockFetch();
    render(<Customers />);
    const dialog = await openCustomer("คุณสมชาย");
    const box = within(dialog).getByTestId("customer-company-box");
    expect(within(box).getByText("บริษัท", { selector: "h3" })).toBeInTheDocument();
    expect(box).toHaveTextContent("เลขที่ 12 ถนนสุขุมวิท");
    expect(box).toHaveTextContent("แขวงบางนา เขตบางนา");
    expect(box).toHaveTextContent("กรุงเทพมหานคร 10260");
    expect(within(box).getByRole("button", { name: "คัดลอก 02-111-1111" })).toBeInTheDocument();
    expect(box).toHaveTextContent("คุณวิชัย");
    // The company's NAME stays where it was — the button in the header, not said twice.
    expect(within(dialog).getAllByText("บริษัท ก")).toHaveLength(1);
  });

  it("says ไม่ระบุ for a company nobody looks after", async () => {
    mockFetch();
    render(<Customers />);
    const dialog = await openCustomer("คุณพรทิพย์");
    const box = within(dialog).getByTestId("customer-company-box");
    expect(box).toHaveTextContent("ไม่ระบุ");
    expect(box).not.toHaveTextContent("ไม่มีข้อมูลบริษัท");
  });

  it("says ไม่มีข้อมูลบริษัท for a customer with no company", async () => {
    mockFetch();
    render(<Customers />);
    const dialog = await openCustomer("คุณกมล");
    expect(within(dialog).getByTestId("customer-company-box")).toHaveTextContent("ไม่มีข้อมูลบริษัท");
  });

  it("says ไม่มีข้อมูลบริษัท for a company that is no longer in the list (and does not repeat its name)", async () => {
    customers = [...CUSTOMERS, customer({ id: "c7", companyId: "co-gone", companyName: "บริษัท ที่ถูกลบ", name: "คุณหายตัว", noteUpdatedAt: "2026-02-01T05:00:00.000Z", note: "x" })];
    mockFetch();
    render(<Customers />);
    const dialog = await openCustomer("คุณหายตัว");
    expect(within(dialog).getByTestId("customer-company-box")).toHaveTextContent("ไม่มีข้อมูลบริษัท");
    expect(within(dialog).getAllByText("บริษัท ที่ถูกลบ")).toHaveLength(1);
  });

  it("sits between the details box and บันทึกลูกค้า, with the machines after it", async () => {
    mockFetch();
    render(<Customers />);
    const dialog = await openCustomer("คุณสมชาย");
    const box = within(dialog).getByTestId("customer-company-box");
    const machines = within(dialog).getByTestId("machine-list");
    const note = within(dialog).getByText("บันทึกลูกค้า", { selector: "h3" });
    expect(dialog.querySelector("dl")!.compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(box.compareDocumentPosition(machines) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(machines.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe("/customers — the customer window lists their machines", () => {
  async function openCustomer(name = "คุณสมชาย") {
    await loaded();
    fireEvent.click(screen.getByRole("row", { name: `ดูข้อมูล ${name}` }));
    return screen.findByRole("dialog", { name });
  }
  const URL_C1 = "/api/admin/equipments?customerId=c1";
  const heading = (dialog: HTMLElement) => within(within(dialog).getByTestId("machine-list")).getByRole("heading");

  it("asks for that customer's machines when the window opens (and not before)", async () => {
    const fetchMock = mockFetch({ [URL_C1]: [machine("a")] });
    render(<Customers />);
    await loaded();
    expect(callsTo(fetchMock, URL_C1)).toBe(0);
    const dialog = await openCustomer();
    await within(dialog).findByText("เครื่อง a");
    expect(callsTo(fetchMock, URL_C1)).toBe(1);
  });

  it("says กำลังโหลด… while it waits, with no number in the heading", async () => {
    mockFetch({ [URL_C1]: "hang" });
    render(<Customers />);
    const dialog = await openCustomer();
    expect(within(dialog).getByText("กำลังโหลด…")).toBeInTheDocument();
    expect(heading(dialog)).toHaveTextContent(/^เครื่องที่ซื้อไป$/);
  });

  it("says ยังไม่มีเครื่อง for a customer with none, and the heading counts 0", async () => {
    mockFetch({ [URL_C1]: [] });
    render(<Customers />);
    const dialog = await openCustomer();
    expect(await within(dialog).findByText("ยังไม่มีเครื่อง")).toBeInTheDocument();
    expect(heading(dialog)).toHaveTextContent("เครื่องที่ซื้อไป (0)");
  });

  it("lists them under 'เครื่องที่ซื้อไป (N)': the product, the S/N, the end of the warranty", async () => {
    mockFetch({
      [URL_C1]: [
        machine("a", { productName: "<p>เครื่องชั่ง &amp; ตวง</p>", serialNumber: "SN-100", warrantyEndDate: day(90) }),
        machine("b", { warrantyEndDate: null }),
      ],
    });
    render(<Customers />);
    const dialog = await openCustomer();
    expect(await within(dialog).findByText("เครื่องชั่ง & ตวง")).toBeInTheDocument();
    expect(heading(dialog)).toHaveTextContent("เครื่องที่ซื้อไป (2)");
    const rows = within(dialog).getAllByTestId("machine-row");
    expect(rows).toHaveLength(2);
    // The catalog title is rich text: shown as text, not as markup.
    expect(rows[0]).not.toHaveTextContent("<p>");
    expect(within(rows[0]).getByText("SN-100")).toHaveClass("font-mono");
    expect(rows[0]).toHaveTextContent(`ประกันถึง ${formatDisplayDate(day(90))}`);
    // No date: nothing claimed about one.
    expect(rows[1]).not.toHaveTextContent("ประกันถึง");
  });

  it("the badge: อยู่ในประกัน green, หมดประกัน red, ไม่ระบุวันหมด gray", async () => {
    mockFetch({
      [URL_C1]: [
        machine("ok", { warrantyEndDate: day(90) }),
        machine("past", { warrantyEndDate: day(-5) }),
        machine("marked", { warrantyEndDate: null, status: "Expired" }),
        machine("none", { warrantyEndDate: null }),
      ],
    });
    render(<Customers />);
    const dialog = await openCustomer();
    await within(dialog).findByText("เครื่อง ok");
    const stateOf = (name: string) => within(within(dialog).getByText(`เครื่อง ${name}`).closest("[data-testid=machine-row]") as HTMLElement).getByTestId("machine-state");
    expect(stateOf("ok")).toHaveTextContent("อยู่ในประกัน");
    expect(stateOf("ok")).toHaveClass("bg-green-100", "text-green-700");
    expect(stateOf("past")).toHaveTextContent("หมดประกัน");
    expect(stateOf("past")).toHaveClass("bg-red-100", "text-red-700");
    expect(stateOf("marked")).toHaveTextContent("หมดประกัน");
    expect(stateOf("none")).toHaveTextContent("ไม่ระบุวันหมด");
    expect(stateOf("none")).toHaveClass("bg-gray-100", "text-gray-500");
  });

  it("an amber note 'หมดวันนี้' / 'เหลือ N วัน' for 30 days or fewer — and none for 31 or for an expired one", async () => {
    mockFetch({
      [URL_C1]: [
        machine("today", { warrantyEndDate: day(0) }),
        machine("ten", { warrantyEndDate: day(10) }),
        machine("thirty", { warrantyEndDate: day(30) }),
        machine("thirtyone", { warrantyEndDate: day(31) }),
        machine("past", { warrantyEndDate: day(-1) }),
      ],
    });
    render(<Customers />);
    const dialog = await openCustomer();
    await within(dialog).findByText("เครื่อง today");
    const rowOf = (name: string) => within(dialog).getByText(`เครื่อง ${name}`).closest("[data-testid=machine-row]") as HTMLElement;
    expect(within(rowOf("today")).getByTestId("machine-soon")).toHaveTextContent("หมดวันนี้");
    expect(within(rowOf("ten")).getByTestId("machine-soon")).toHaveTextContent("เหลือ 10 วัน");
    expect(within(rowOf("ten")).getByTestId("machine-soon")).toHaveClass("bg-amber-100", "text-amber-700");
    expect(within(rowOf("thirty")).getByTestId("machine-soon")).toHaveTextContent("เหลือ 30 วัน");
    expect(within(rowOf("thirtyone")).queryByTestId("machine-soon")).not.toBeInTheDocument();
    expect(within(rowOf("past")).queryByTestId("machine-soon")).not.toBeInTheDocument();
    // Still "in warranty" green for the ones that have not ended.
    expect(within(rowOf("today")).getByTestId("machine-state")).toHaveTextContent("อยู่ในประกัน");
  });

  it("many machines: the list scrolls (max-h-56), like the people list of a company", async () => {
    mockFetch({ [URL_C1]: Array.from({ length: 12 }, (_, i) => machine(`m${i}`)) });
    render(<Customers />);
    const dialog = await openCustomer();
    await within(dialog).findByText("เครื่อง m0");
    expect(heading(dialog)).toHaveTextContent("เครื่องที่ซื้อไป (12)");
    const list = within(dialog).getByRole("list", { name: "เครื่องที่ซื้อไป" });
    expect(list).toHaveClass("max-h-56", "overflow-y-auto");
    expect(within(list).getAllByRole("listitem")).toHaveLength(12);
  });

  it("a failed load says so with ลองใหม่ — and no number in the heading; ลองใหม่ asks again", async () => {
    let attempts = 0;
    mockFetch({ [URL_C1]: () => (++attempts === 1 ? "fail" : [machine("a")]) });
    render(<Customers />);
    const dialog = await openCustomer();
    const alert = await within(dialog).findByRole("alert");
    expect(alert).toHaveTextContent("โหลดรายการเครื่องไม่สำเร็จ");
    expect(heading(dialog)).toHaveTextContent(/^เครื่องที่ซื้อไป$/);
    expect(within(dialog).queryByText("ยังไม่มีเครื่อง")).not.toBeInTheDocument();

    fireEvent.click(within(alert).getByRole("button", { name: "ลองใหม่" }));
    expect(await within(dialog).findByText("เครื่อง a")).toBeInTheDocument();
    expect(attempts).toBe(2);
    expect(within(dialog).queryByRole("alert")).not.toBeInTheDocument();
    expect(heading(dialog)).toHaveTextContent("เครื่องที่ซื้อไป (1)");
  });

  it("an answer that is not a list is a failure, not 'no machines'", async () => {
    mockFetch({ [URL_C1]: { error: "x" } });
    render(<Customers />);
    const dialog = await openCustomer();
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("โหลดรายการเครื่องไม่สำเร็จ");
  });

  it("no network is a failure too", async () => {
    mockFetch({ [URL_C1]: () => { throw new Error("offline"); } });
    render(<Customers />);
    const dialog = await openCustomer();
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("โหลดรายการเครื่องไม่สำเร็จ");
  });

  it("a 401 sends the admin to the login page", async () => {
    mockFetch({ [URL_C1]: "401" });
    render(<Customers />);
    await openCustomer();
    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith("/loginlol"));
  });

  it("another customer's window asks for that customer's machines", async () => {
    const fetchMock = mockFetch({ "/api/admin/equipments?customerId=c2": [machine("z", { customerId: "c2", customerName: "คุณสมหญิง" })] });
    render(<Customers />);
    const dialog = await openCustomer("คุณสมหญิง");
    expect(await within(dialog).findByText("เครื่อง z")).toBeInTheDocument();
    expect(callsTo(fetchMock, URL_C1)).toBe(0);
  });
});

// ── 5. The company window: its machines ──────────────────────────────────────

describe("/customers — the company window lists its machines", () => {
  async function openCompany(name = "บริษัท ก") {
    await openCompaniesTab();
    fireEvent.click(screen.getByRole("row", { name: `ดูข้อมูล ${name}` }));
    return screen.findByRole("dialog", { name });
  }
  const URL_CO1 = "/api/admin/equipments?companyId=co1";

  it("asks for the machines of that company and lists them after the company's people", async () => {
    const fetchMock = mockFetch({ [URL_CO1]: [machine("a"), machine("b", { customerName: "คุณสมหญิง" })] });
    render(<Customers />);
    const dialog = await openCompany();
    expect(await within(dialog).findByText("เครื่อง a")).toBeInTheDocument();
    expect(callsTo(fetchMock, URL_CO1)).toBe(1);
    const list = within(dialog).getByTestId("machine-list");
    expect(within(list).getByRole("heading")).toHaveTextContent("เครื่องที่ซื้อไป (2)");
    expect(within(dialog).getByTestId("company-contacts").compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("has the same states: กำลังโหลด…, ยังไม่มีเครื่อง, failed with ลองใหม่", async () => {
    mockFetch({ [URL_CO1]: "hang" });
    const { unmount } = render(<Customers />);
    let dialog = await openCompany();
    expect(within(dialog).getByText("กำลังโหลด…")).toBeInTheDocument();
    unmount();

    mockFetch({ [URL_CO1]: [] });
    const second = render(<Customers />);
    dialog = await openCompany();
    expect(await within(dialog).findByText("ยังไม่มีเครื่อง")).toBeInTheDocument();
    second.unmount();

    mockFetch({ [URL_CO1]: "fail" });
    render(<Customers />);
    dialog = await openCompany();
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("โหลดรายการเครื่องไม่สำเร็จ");
    expect(within(dialog).getByRole("button", { name: "ลองใหม่" })).toBeInTheDocument();
  });

  it("a 401 sends the admin to the login page", async () => {
    mockFetch({ [URL_CO1]: "401" });
    render(<Customers />);
    await openCompany();
    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith("/loginlol"));
  });

  it("the window's other buttons are still the only ones with those names (แก้ไข, ปิด)", async () => {
    mockFetch({ [URL_CO1]: [machine("a")] });
    render(<Customers />);
    const dialog = await openCompany();
    await within(dialog).findByText("เครื่อง a");
    expect(within(dialog).getAllByRole("button", { name: "แก้ไข" })).toHaveLength(1);
    expect(within(dialog).getAllByRole("button", { name: "ปิด" })).toHaveLength(1);
  });
});

// ── 6. ดูในแท็บอุปกรณ์ที่ขาย ───────────────────────────────────────────────────

describe("/customers — ดูในแท็บอุปกรณ์ที่ขาย", () => {
  const EQUIPMENT = [
    machine("a", { customerId: "c1", customerName: "คุณสมชาย", companyName: "บริษัท ก" }),
    machine("b", { customerId: "c2", customerName: "คุณสมหญิง", companyName: "บริษัท ข" }),
    machine("c", { customerId: "c4", customerName: "คุณอนันต์", companyName: "บริษัท ก" }),
  ];
  const equipmentSearch = () => screen.getByRole("textbox", { name: "ค้นหาอุปกรณ์" }) as HTMLInputElement;
  const serials = () => screen.queryAllByRole("row", { name: /^ดูข้อมูล / }).map((r) => r.querySelector("td.font-mono")?.textContent);

  it("from the customer window: closes it, opens the equipment tab, and fills its search with the customer's name", async () => {
    mockFetch({ "/api/admin/equipments": EQUIPMENT, "/api/admin/equipments?count=1": { count: 3 }, "/api/admin/equipments?customerId=c1": [EQUIPMENT[0]] });
    render(<Customers />);
    await loaded();
    fireEvent.click(screen.getByRole("row", { name: "ดูข้อมูล คุณสมชาย" }));
    const dialog = await screen.findByRole("dialog", { name: "คุณสมชาย" });
    await within(dialog).findByText("เครื่อง a");

    fireEvent.click(within(dialog).getByRole("button", { name: "ดูในแท็บอุปกรณ์ที่ขาย" }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(tab(/^อุปกรณ์ที่ขาย/)).toHaveAttribute("aria-selected", "true");
    expect(window.location.search).toBe("?tab=equipment");
    await screen.findByText("SN-a");
    expect(equipmentSearch().value).toBe("คุณสมชาย");
    expect(serials()).toEqual(["SN-a"]);
  });

  it("from the company window: fills the search with the company's name", async () => {
    mockFetch({ "/api/admin/equipments": EQUIPMENT, "/api/admin/equipments?count=1": { count: 3 }, "/api/admin/equipments?companyId=co1": [EQUIPMENT[0], EQUIPMENT[2]] });
    render(<Customers />);
    await openCompaniesTab();
    fireEvent.click(screen.getByRole("row", { name: "ดูข้อมูล บริษัท ก" }));
    const dialog = await screen.findByRole("dialog", { name: "บริษัท ก" });
    await within(dialog).findByText("เครื่อง a");

    fireEvent.click(within(dialog).getByRole("button", { name: "ดูในแท็บอุปกรณ์ที่ขาย" }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(tab(/^อุปกรณ์ที่ขาย/)).toHaveAttribute("aria-selected", "true");
    await screen.findByText("SN-a");
    expect(equipmentSearch().value).toBe("บริษัท ก");
    expect(serials()).toEqual(["SN-a", "SN-c"]);
  });

  it("is there without any machines, and after a failed load", async () => {
    mockFetch({ "/api/admin/equipments?customerId=c1": [] });
    const first = render(<Customers />);
    await loaded();
    fireEvent.click(screen.getByRole("row", { name: "ดูข้อมูล คุณสมชาย" }));
    let dialog = await screen.findByRole("dialog", { name: "คุณสมชาย" });
    await within(dialog).findByText("ยังไม่มีเครื่อง");
    expect(within(dialog).getByRole("button", { name: "ดูในแท็บอุปกรณ์ที่ขาย" })).toBeInTheDocument();
    first.unmount();

    mockFetch({ "/api/admin/equipments?customerId=c1": "fail" });
    render(<Customers />);
    await loaded();
    fireEvent.click(screen.getByRole("row", { name: "ดูข้อมูล คุณสมชาย" }));
    dialog = await screen.findByRole("dialog", { name: "คุณสมชาย" });
    await within(dialog).findByRole("alert");
    expect(within(dialog).getByRole("button", { name: "ดูในแท็บอุปกรณ์ที่ขาย" })).toBeInTheDocument();
  });

  it("a second jump applies too, and the search is not carried to a tab the admin opens by hand later", async () => {
    mockFetch({ "/api/admin/equipments": EQUIPMENT, "/api/admin/equipments?count=1": { count: 3 }, "/api/admin/equipments?customerId=c1": [], "/api/admin/equipments?customerId=c2": [] });
    render(<Customers />);
    await loaded();
    fireEvent.click(screen.getByRole("row", { name: "ดูข้อมูล คุณสมชาย" }));
    fireEvent.click(within(await screen.findByRole("dialog", { name: "คุณสมชาย" })).getByRole("button", { name: "ดูในแท็บอุปกรณ์ที่ขาย" }));
    await screen.findByText("SN-a");
    expect(equipmentSearch().value).toBe("คุณสมชาย");

    // Back to the customers tab, the other customer's jump.
    fireEvent.click(tab(/^ลูกค้า/));
    fireEvent.click(await screen.findByRole("row", { name: "ดูข้อมูล คุณสมหญิง" }));
    fireEvent.click(within(await screen.findByRole("dialog", { name: "คุณสมหญิง" })).getByRole("button", { name: "ดูในแท็บอุปกรณ์ที่ขาย" }));
    await screen.findByText("SN-b");
    expect(equipmentSearch().value).toBe("คุณสมหญิง");

    // Leave and come back by clicking the tab: an empty box, as a tab opened by hand always was.
    fireEvent.click(tab(/^ลูกค้า/));
    await screen.findByRole("row", { name: "ดูข้อมูล คุณสมหญิง" });
    fireEvent.click(tab(/^อุปกรณ์ที่ขาย/));
    await screen.findByText("SN-c");
    expect(equipmentSearch().value).toBe("");
    expect(serials()).toEqual(["SN-a", "SN-b", "SN-c"]);
  });

  it("clicking the equipment tab while on it does not throw the list away", async () => {
    const fetchMock = mockFetch({ "/api/admin/equipments": EQUIPMENT, "/api/admin/equipments?count=1": { count: 3 } });
    render(<Customers />);
    await loaded();
    fireEvent.click(tab(/^อุปกรณ์ที่ขาย/));
    await screen.findByText("SN-a");
    fireEvent.change(equipmentSearch(), { target: { value: "คุณสมหญิง" } });
    const loads = callsTo(fetchMock, "/api/admin/equipments");
    fireEvent.click(tab(/^อุปกรณ์ที่ขาย/));
    expect(equipmentSearch().value).toBe("คุณสมหญิง");
    expect(callsTo(fetchMock, "/api/admin/equipments")).toBe(loads);
  });
});

// ── 7. Two small things seen on step 3 ───────────────────────────────────────

describe("/customers — the search row and the bell", () => {
  /** A customer whose note was changed a minute ago: the green legend shows. */
  const FRESH = customer({ id: "c1", companyId: "co1", companyName: "บริษัท ก", name: "คุณสมชาย", note: "เพิ่งโทร", noteUpdatedAt: new Date(Date.now() - 60_000).toISOString() });

  it("the green legend is on a line of its own UNDER the search row, never in it (at 768 px it squeezed the search box)", async () => {
    customers = [FRESH, ...CUSTOMERS.slice(1)];
    mockFetch();
    render(<Customers />);
    await loaded();
    const row = screen.getByTestId("customer-search-row");
    const legend = screen.getByTestId("recent-note-legend");
    expect(row).not.toContainElement(legend);
    expect(row.contains(searchBox("ค้นหาลูกค้า"))).toBe(true);
    expect(row.compareDocumentPosition(legend) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Nothing else shares the legend's line: it is a block, not a flex item beside the row.
    expect(legend.parentElement).toBe(row.parentElement);
  });

  it("the search row wraps instead of pushing the page wider: the search box shrinks, the dropdowns keep fixed widths and drop to the next line", async () => {
    mockFetch();
    render(<Customers />);
    await loaded();
    const row = screen.getByTestId("customer-search-row");
    expect(row).toHaveClass("flex", "flex-wrap");
    const search = searchBox("ค้นหาลูกค้า").closest("div") as HTMLElement;
    // Full width on a phone; from 768 px it takes the room that is left, between 16 rem and 36 rem.
    expect(search).toHaveClass("w-full", "md:w-auto", "md:flex-1", "md:min-w-[16rem]", "md:max-w-xl");
    for (const name of ["กรองตามผู้ดูแลบริษัท", "กรองตามจังหวัด"]) {
      const group = within(row).getByRole("group", { name });
      expect(group).toHaveClass("w-full", "sm:shrink-0");
      expect(group.className).toMatch(/\bsm:w-(48|52)\b/);
    }
  });

  it("the companies tab's search row is built the same way", async () => {
    mockFetch();
    render(<Customers />);
    await openCompaniesTab();
    const row = screen.getByTestId("company-search-row");
    expect(row).toHaveClass("flex", "flex-wrap");
    expect(searchBox("ค้นหาบริษัท").closest("div")).toHaveClass("w-full", "md:w-auto", "md:flex-1", "md:min-w-[16rem]", "md:max-w-xl");
  });

  it("a filter that is on is marked on the closed dropdown, so it is not mistaken for a plain list", async () => {
    mockFetch();
    render(<Customers />);
    await loaded();
    const group = within(screen.getByTestId("customer-search-row")).getByRole("group", { name: "กรองตามผู้ดูแลบริษัท" });
    expect(group).not.toHaveClass("ring-2");
    pick(SALESPERSON_ALL, "คุณวิชัย");
    expect(group).toHaveClass("ring-2");
    pick("คุณวิชัย", SALESPERSON_ALL);
    expect(group).not.toHaveClass("ring-2");
  });

  it("the page keeps at least pb-28 at the bottom, so the last row or card scrolls clear of the bell (88–96 px high)", async () => {
    mockFetch();
    const { container } = render(<Customers />);
    await loaded();
    const page = container.querySelector(".min-h-screen") as HTMLElement;
    const padding = /\bpb-(\d+)\b/.exec(page.className);
    expect(padding).not.toBeNull();
    expect(Number(padding![1])).toBeGreaterThanOrEqual(28);
  });
});
