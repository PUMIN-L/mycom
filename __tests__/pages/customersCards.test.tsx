/**
 * /customers on a phone (2026-12-23, step 3 of the round): below 1,024 px every
 * tab shows CARDS instead of its table — a call button and a mail link on each,
 * finger-sized buttons, the delete button always there — and from 1,024 px up
 * the tables are exactly what they were. Only ONE of the two is ever rendered
 * (the same name twice would break every test that finds a row by its text),
 * and where the width cannot be asked (jsdom has no matchMedia) it is the table.
 */
import { render, screen, fireEvent, within, waitFor, act } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import Customers from "@/app/customers/page";
import { formatDisplayDate, toLocalDateString } from "@/app/lib/dateFormat";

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
vi.mock("@/app/components/modals/EquipmentDetailsModal", () => ({
  default: ({ equipment }: { equipment: { id: string } }) => <div data-testid="eq-details">{equipment.id}</div>,
}));
vi.mock("@/app/components/modals/EquipmentEditModal", () => ({
  default: ({ initialData }: { initialData: { id?: string } }) => <div data-testid="eq-edit">{initialData.id ?? "new"}</div>,
}));
vi.mock("@/app/lib/xlsxExport", () => ({ downloadExcel: vi.fn(async () => {}) }));

// ── A matchMedia that answers for (min-width: 1024px) and can change its mind ──

type Listener = (event: { matches: boolean }) => void;
let isWide = false;
let mediaListeners: Set<Listener>;

function installMatchMedia(wide: boolean) {
  isWide = wide;
  mediaListeners = new Set();
  window.matchMedia = vi.fn((query: string) => ({
    get matches() {
      return query === "(min-width: 1024px)" ? isWide : false;
    },
    media: query,
    addEventListener: (type: string, fn: Listener) => {
      if (type === "change") mediaListeners.add(fn);
    },
    removeEventListener: (type: string, fn: Listener) => {
      if (type === "change") mediaListeners.delete(fn);
    },
  })) as unknown as typeof window.matchMedia;
}
/** The window is resized across 1,024 px: the browser fires `change`. */
function resizeTo(wide: boolean) {
  isWide = wide;
  act(() => mediaListeners.forEach((fn) => fn({ matches: wide })));
}
function removeMatchMedia() {
  delete (window as unknown as { matchMedia?: unknown }).matchMedia;
}

// ── Fixtures ─────────────────────────────────────────────────────────────────

const HOUR = 3600_000;
const BLANK = { addressNo: "", moo: "", soi: "", road: "", subDistrict: "", postalCode: "" };
// The API's order (newest added first): ข, ก, ค — neither by name nor by how many customers.
const COMPANIES = [
  { ...BLANK, id: "co2", name: "บริษัท ข", district: "", province: "", phone: "", note: "" },
  { ...BLANK, id: "co1", name: "บริษัท ก", district: "บางนา", province: "กรุงเทพมหานคร", phone: "021111111", note: "ลูกค้าเก่าแก่ ต้องโทรตามก่อนส่งของ", salespersonId: "s1" },
  { ...BLANK, id: "co3", name: "บริษัท ค", district: "ศรีราชา", province: "ชลบุรี", phone: "02-123-4567/8", note: "" },
];

function customer(over: Record<string, unknown>) {
  return {
    id: "x", companyId: "", companyName: "", name: "x", department: "", phone: "", email: "", note: "",
    createdAt: "2025-01-01T00:00:00.000Z", noteUpdatedAt: null, ...over,
  };
}
// Default order (the newest note first): c1, c2, c4, c3. By name ก → ฮ: c3, c1, c2, c4.
const CUSTOMERS = [
  // 05:00 UTC = 12:00 in Bangkok, 10 March 2026 = 10 มี.ค. 2026.
  customer({ id: "c1", companyId: "co1", companyName: "บริษัท ก", name: "คุณสมชาย", department: "แล็บ", phone: "0812345678", email: "somchai@example.com", note: "โทรกลับ", noteUpdatedAt: "2026-03-10T05:00:00.000Z" }),
  customer({ id: "c2", companyId: "co1", companyName: "บริษัท ก", name: "คุณสมหญิง", note: "นัดแล้ว", noteUpdatedAt: "2026-03-09T05:00:00.000Z" }),
  // No company, a phone that is words, an e-mail that is not one, no note.
  customer({ id: "c3", name: "คุณกมล", phone: "ติดต่อสำนักงาน", email: "not-an-email" }),
  customer({ id: "c4", companyId: "co3", companyName: "บริษัท ค", name: "คุณอนันต์", department: "จัดซื้อ", phone: "02-123-4567/8", email: "a@b.co", note: "รอใบเสนอราคา", noteUpdatedAt: "2026-02-01T05:00:00.000Z" }),
];

const SIGNATURE = "https://res.cloudinary.com/demo/image/upload/samples/mycom/signatures/s1.png";
const SALESPEOPLE = [
  { id: "s1", name: "คุณวิชัย", phone: "0861111111", email: "wichai@example.com", note: "", signatureUrl: SIGNATURE },
  { id: "s2", name: "คุณมาลี", phone: "", email: "", note: "" },
];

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
    createdAt: "2026-01-01T00:00:00.000Z", customerName: "คุณสมชาย", companyName: "บริษัท ก",
    productName: `เครื่อง ${id}`, ...over,
  };
}
const PRODUCT_IMAGE = "https://res.cloudinary.com/demo/image/upload/p.png";
// API order: ok, past, quiet. By the warranty's end, nearest first: past, ok, quiet.
const equipmentFixture = () => [
  machine("ok", { warrantyEndDate: day(10), productImage: PRODUCT_IMAGE }),
  machine("past", { warrantyEndDate: day(-5), ownershipSource: "customer_owned", customerName: "คุณสมหญิง" }),
  machine("quiet", { warrantyEndDate: day(90), warrantyAlertEnabled: false }),
];

let customers: unknown[];
let equipmentList: unknown[];

/** `over` answers a URL with a body, or "hang" (never answers) or "fail" (HTTP 500). */
function mockFetch(over: Record<string, unknown> = {}) {
  const base: Record<string, unknown> = {
    "/api/customers": customers,
    "/api/companies": COMPANIES,
    "/api/salespeople": SALESPEOPLE,
    "/api/salespeople/default-approver": { salespersonId: "s1" },
    "/api/admin/equipments": equipmentList,
    "/api/admin/equipments?count=1": { count: equipmentList.length },
    ...over,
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
const callsTo = (fetchMock: ReturnType<typeof mockFetch>, url: string) =>
  fetchMock.mock.calls.filter(([u]) => String(u) === url).length;

const LIST = {
  customers: "รายชื่อลูกค้า",
  companies: "รายชื่อบริษัท",
  salespeople: "รายชื่อพนักงานขาย",
  equipments: "รายการอุปกรณ์ที่ขาย",
};
const tab = (name: RegExp) => screen.getByRole("tab", { name });
const cardList = (name: string) => screen.getByRole("list", { name });
const cards = (name: string) => within(cardList(name)).getAllByRole("listitem");
/** The cards' names, top to bottom, as their "ดูข้อมูล …" labels say. */
const cardLabels = (name: string) => cards(name).map((li) => (li.getAttribute("aria-label") ?? "").replace(/^ดูข้อมูล /, ""));
const cardOf = (label: string) => screen.getByRole("listitem", { name: `ดูข้อมูล ${label}` });
const EQUIPMENT_CARD = (id: string) => `เครื่อง ${id} SN-${id}`;

/** A tel: or mailto: link would make jsdom try to navigate: stop that, keep React's own handler. */
function click(el: HTMLElement) {
  el.addEventListener("click", (e) => e.preventDefault(), { once: true });
  fireEvent.click(el);
}

async function loaded() {
  await screen.findByText("คุณสมชาย");
}
async function openTab(name: RegExp, listName: string) {
  await loaded();
  fireEvent.click(tab(name));
  await screen.findByRole("list", { name: listName });
}
const openCompaniesTab = () => openTab(/^บริษัท/, LIST.companies);
const openSalespeopleTab = () => openTab(/^พนักงานขาย/, LIST.salespeople);
const openEquipmentTab = () => openTab(/^อุปกรณ์ที่ขาย/, LIST.equipments);

/** The "เรียงตาม" dropdown: open it, pick one of its choices. */
async function chooseSort(label: string) {
  fireEvent.click(screen.getByLabelText("เรียงตาม"));
  fireEvent.click(await screen.findByRole("button", { name: label }));
}

beforeEach(() => {
  window.history.replaceState({}, "", "/customers");
  customers = CUSTOMERS;
  equipmentList = equipmentFixture();
});
afterEach(() => {
  removeMatchMedia();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

// ── Which of the two is shown ────────────────────────────────────────────────

describe("/customers — cards below 1,024 px, the table from it", () => {
  it.each([
    ["customers", LIST.customers, async () => loaded()],
    ["companies", LIST.companies, async () => openCompaniesTab()],
    ["salespeople", LIST.salespeople, async () => openSalespeopleTab()],
    ["equipments", LIST.equipments, async () => openEquipmentTab()],
  ])("%s tab: a list of cards and no <table> when the window is narrow", async (_tab, listName, open) => {
    installMatchMedia(false);
    mockFetch();
    render(<Customers />);
    await open();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(document.querySelector("table")).toBeNull();
    expect(within(cardList(listName)).getAllByRole("listitem").length).toBeGreaterThan(0);
  });

  it.each([
    ["customers", LIST.customers, async () => loaded()],
    ["companies", LIST.companies, async () => openCompaniesTabWide()],
    ["salespeople", LIST.salespeople, async () => openSalespeopleTabWide()],
    ["equipments", LIST.equipments, async () => openEquipmentTabWide()],
  ])("%s tab: the table and no cards when the window is wide", async (_tab, listName, open) => {
    installMatchMedia(true);
    mockFetch();
    render(<Customers />);
    await open();
    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: listName })).not.toBeInTheDocument();
  });

  it.each([
    ["customers", LIST.customers, async () => loaded()],
    ["companies", LIST.companies, async () => openCompaniesTabWide()],
    ["salespeople", LIST.salespeople, async () => openSalespeopleTabWide()],
    ["equipments", LIST.equipments, async () => openEquipmentTabWide()],
  ])("%s tab: with no matchMedia at all (jsdom, the server) it is the table", async (_tab, listName, open) => {
    expect(window.matchMedia).toBeUndefined();
    mockFetch();
    render(<Customers />);
    await open();
    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: listName })).not.toBeInTheDocument();
  });

  it("only one of the two is rendered: each name is on the page once", async () => {
    installMatchMedia(false);
    mockFetch();
    render(<Customers />);
    await loaded();
    expect(screen.getAllByText("คุณสมชาย")).toHaveLength(1);
    expect(screen.getAllByText("คุณกมล")).toHaveLength(1);
  });

  it("a resize across 1,024 px swaps the cards for the table, and back, with no reload", async () => {
    installMatchMedia(false);
    const fetchMock = mockFetch();
    render(<Customers />);
    await loaded();
    const callsBefore = fetchMock.mock.calls.length;
    expect(screen.queryByRole("table")).not.toBeInTheDocument();

    resizeTo(true);
    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: LIST.customers })).not.toBeInTheDocument();
    expect(screen.getAllByText("คุณสมชาย")).toHaveLength(1);

    resizeTo(false);
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(cards(LIST.customers)).toHaveLength(4);
    expect(fetchMock.mock.calls.length).toBe(callsBefore);
  });
});

// Wide variants of the tab openers (the table is what they wait for).
async function openCompaniesTabWide() {
  await loaded();
  fireEvent.click(tab(/^บริษัท/));
  await screen.findByText("ชื่อบริษัท");
}
async function openSalespeopleTabWide() {
  await loaded();
  fireEvent.click(tab(/^พนักงานขาย/));
  await screen.findByText("ชื่อพนักงานขาย");
}
async function openEquipmentTabWide() {
  await loaded();
  fireEvent.click(tab(/^อุปกรณ์ที่ขาย/));
  await screen.findByText("SN-ok");
}

// ── The look of a card ───────────────────────────────────────────────────────

describe("/customers cards — the shell", () => {
  beforeEach(() => installMatchMedia(false));

  it("one column on a phone, two from 640 px; each card white, rounded, with a border and a shadow", async () => {
    mockFetch();
    render(<Customers />);
    await loaded();
    const list = cardList(LIST.customers);
    expect(list.tagName).toBe("UL");
    expect(list).toHaveClass("grid", "sm:grid-cols-2", "gap-3");
    const card = cardOf("คุณสมชาย");
    expect(card.tagName).toBe("LI");
    expect(card).toHaveClass("bg-white", "rounded-2xl", "border", "border-gray-100", "shadow-sm", "p-4", "group", "cursor-pointer");
    expect(card).toHaveAttribute("tabindex", "0");
    // The same focus ring as a row.
    expect(card).toHaveClass("focus-visible:ring-2", "focus-visible:ring-orange-300");
  });

  it("the buttons and links of the bottom row are at least 40 px tall", async () => {
    mockFetch();
    render(<Customers />);
    await loaded();
    const card = cardOf("คุณสมชาย");
    expect(within(card).getByRole("link", { name: /^โทร/ })).toHaveClass("min-h-10");
    expect(within(card).getByRole("link", { name: /^อีเมล/ })).toHaveClass("min-h-10");
    for (const name of ["แก้ไข คุณสมชาย", "ลบ คุณสมชาย"]) {
      const button = within(card).getByRole("button", { name });
      expect(button).toHaveClass("p-2.5");
      expect(button.querySelector("svg")).toHaveClass("w-5", "h-5");
    }
  });
});

// ── ลูกค้า ───────────────────────────────────────────────────────────────────

describe("/customers cards — a customer", () => {
  beforeEach(() => installMatchMedia(false));

  it("shows the name, the company with the department under it, province · caretaker and the Thai note date", async () => {
    mockFetch();
    render(<Customers />);
    await loaded();
    const card = cardOf("คุณสมชาย");
    expect(within(card).getByText("คุณสมชาย")).toHaveClass("font-bold");
    const company = within(card).getByText("บริษัท ก");
    const department = within(card).getByText("แล็บ");
    expect(department).toHaveClass("text-sm", "text-gray-500");
    expect(company.compareDocumentPosition(department) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(card).getByText("กรุงเทพมหานคร · คุณวิชัย")).toHaveClass("text-gray-500");
    // The company's province and caretaker, as the table's columns show them; the Thai date, with the time.
    expect(card.textContent).toContain("บันทึกล่าสุด");
    expect(card.textContent).toContain("10 มี.ค. 2026 12:00");
    expect(card.textContent).not.toMatch(/Mar|2569/);
  });

  it("leaves out what is missing instead of printing a lone '-'", async () => {
    mockFetch();
    render(<Customers />);
    await loaded();
    // No company, no note: only the name (and what contact there is).
    const noCompany = cardOf("คุณกมล");
    expect(within(noCompany).queryByText("-")).not.toBeInTheDocument();
    expect(noCompany.textContent).not.toContain("·");
    expect(noCompany.textContent).not.toContain("บันทึกล่าสุด");
    // A province but nobody looking after the company: the province alone, no stray separator.
    const province = cardOf("คุณอนันต์");
    expect(within(province).getByText("ชลบุรี")).toBeInTheDocument();
    expect(province.textContent).not.toContain("·");
    // A company without a department: no empty line.
    expect(within(cardOf("คุณสมหญิง")).queryByText("แล็บ")).not.toBeInTheDocument();
  });

  it("โทร is a tel: link with the formatted number; อีเมล a mailto: link", async () => {
    mockFetch();
    render(<Customers />);
    await loaded();
    const card = cardOf("คุณสมชาย");
    const call = within(card).getByRole("link", { name: "โทร 081-234-5678" });
    expect(call).toHaveAttribute("href", "tel:+66812345678");
    const mail = within(card).getByRole("link", { name: /อีเมล/ });
    expect(mail).toHaveAttribute("href", "mailto:somchai@example.com");
    expect(mail).toHaveTextContent("อีเมล");
  });

  it("with no phone and no e-mail there is no link at all", async () => {
    mockFetch();
    render(<Customers />);
    await loaded();
    const card = cardOf("คุณสมหญิง");
    expect(within(card).queryAllByRole("link")).toHaveLength(0);
    expect(within(card).queryByText(/โทร/)).not.toBeInTheDocument();
    expect(within(card).queryByText(/อีเมล/)).not.toBeInTheDocument();
    // Edit and delete are still there.
    expect(within(card).getByRole("button", { name: "แก้ไข คุณสมหญิง" })).toBeInTheDocument();
  });

  it("a phone that is not a number is shown as plain text, and an e-mail that is not one is not linked", async () => {
    mockFetch();
    render(<Customers />);
    await loaded();
    const card = cardOf("คุณกมล");
    expect(within(card).queryAllByRole("link")).toHaveLength(0);
    expect(within(card).getByText("ติดต่อสำนักงาน")).toBeInTheDocument();
  });

  it("two numbers in one field: the first is the link, the rest stays on screen as typed", async () => {
    mockFetch();
    render(<Customers />);
    await loaded();
    const card = cardOf("คุณอนันต์");
    const call = within(card).getByRole("link", { name: "โทร 02-123-4567" });
    expect(call).toHaveAttribute("href", "tel:+6621234567");
    expect(card.textContent).toContain("/8");
    expect(within(card).getByRole("link", { name: /อีเมล/ })).toHaveAttribute("href", "mailto:a@b.co");
  });

  it("a click on the card opens the customer's window", async () => {
    mockFetch();
    render(<Customers />);
    await loaded();
    fireEvent.click(cardOf("คุณสมชาย"));
    expect(await screen.findByRole("heading", { name: "คุณสมชาย" })).toBeInTheDocument();
  });

  it("Enter on a focused card opens it", async () => {
    mockFetch();
    render(<Customers />);
    await loaded();
    const card = cardOf("คุณสมหญิง");
    fireEvent.keyDown(card, { key: "a" });
    expect(screen.queryByRole("heading", { name: "คุณสมหญิง" })).not.toBeInTheDocument();
    fireEvent.keyDown(card, { key: "Enter" });
    expect(await screen.findByRole("heading", { name: "คุณสมหญิง" })).toBeInTheDocument();
  });

  it("Space on a focused card opens it", async () => {
    mockFetch();
    render(<Customers />);
    await loaded();
    fireEvent.keyDown(cardOf("คุณกมล"), { key: " " });
    expect(await screen.findByRole("heading", { name: "คุณกมล" })).toBeInTheDocument();
  });

  it("the call link and the mail link do not open the window — by click or by key", async () => {
    mockFetch();
    render(<Customers />);
    await loaded();
    const card = cardOf("คุณสมชาย");
    const call = within(card).getByRole("link", { name: /^โทร/ });
    const mail = within(card).getByRole("link", { name: /^อีเมล/ });
    click(call);
    click(mail);
    for (const link of [call, mail]) {
      fireEvent.keyDown(link, { key: "Enter" });
      fireEvent.keyDown(link, { key: " " });
    }
    expect(screen.queryByRole("heading", { name: "คุณสมชาย" })).not.toBeInTheDocument();
  });

  it("แก้ไข opens the edit form, not the window", async () => {
    mockFetch();
    render(<Customers />);
    await loaded();
    fireEvent.click(within(cardOf("คุณสมชาย")).getByRole("button", { name: "แก้ไข คุณสมชาย" }));
    expect(await screen.findByRole("heading", { name: "แก้ไขข้อมูลลูกค้า" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "คุณสมชาย" })).not.toBeInTheDocument();
  });

  it("ลบ opens the delete dialog, not the window", async () => {
    mockFetch();
    render(<Customers />);
    await loaded();
    fireEvent.click(within(cardOf("คุณสมชาย")).getByRole("button", { name: "ลบ คุณสมชาย" }));
    expect(await screen.findByText("ยืนยันการลบลูกค้า")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "คุณสมชาย" })).not.toBeInTheDocument();
  });

  it("the delete button is always visible on a card (no opacity-0), and still hidden until hover in a table row", async () => {
    mockFetch();
    const { unmount } = render(<Customers />);
    await loaded();
    const onCard = within(cardOf("คุณสมชาย")).getByRole("button", { name: "ลบ คุณสมชาย" });
    expect(onCard.className).not.toContain("opacity-0");
    expect(onCard.className).not.toContain("group-hover:opacity-100");
    unmount();

    installMatchMedia(true);
    mockFetch();
    render(<Customers />);
    await loaded();
    const inRow = within(screen.getByRole("row", { name: "ดูข้อมูล คุณสมชาย" })).getByRole("button", { name: "ลบ คุณสมชาย" });
    expect(inRow.className).toContain("opacity-0");
    expect(inRow.className).toContain("group-hover:opacity-100");
  });
});

describe("/customers cards — the green card", () => {
  const recent = () =>
    customer({ id: "c5", name: "คุณใหม่", note: "เพิ่งแก้", noteUpdatedAt: new Date(Date.now() - HOUR).toISOString() });

  it("a note changed in the last 12 hours makes the card green, like the row; the legend says 'การ์ดสีเขียว'", async () => {
    installMatchMedia(false);
    customers = [...CUSTOMERS, recent()];
    mockFetch();
    render(<Customers />);
    await screen.findByText("คุณใหม่");
    expect(cardOf("คุณใหม่")).toHaveClass("bg-green-100");
    expect(cardOf("คุณใหม่")).not.toHaveClass("bg-white");
    expect(cardOf("คุณสมชาย")).not.toHaveClass("bg-green-100");
    const legend = screen.getByTestId("recent-note-legend");
    expect(legend.textContent).toContain("การ์ดสีเขียว = บันทึกลูกค้าถูกแก้ภายใน 12 ชั่วโมงที่ผ่านมา");
    expect(legend.textContent).not.toContain("แถวสีเขียว");
  });

  it("on the table it is still 'แถวสีเขียว' and the row is green", async () => {
    installMatchMedia(true);
    customers = [...CUSTOMERS, recent()];
    mockFetch();
    render(<Customers />);
    await screen.findByText("คุณใหม่");
    expect(screen.getByRole("row", { name: "ดูข้อมูล คุณใหม่" })).toHaveClass("bg-green-100");
    const legend = screen.getByTestId("recent-note-legend");
    expect(legend.textContent).toContain("แถวสีเขียว = บันทึกลูกค้าถูกแก้ภายใน 12 ชั่วโมงที่ผ่านมา");
    expect(legend.textContent).not.toContain("การ์ดสีเขียว");
  });
});

// ── บริษัท ───────────────────────────────────────────────────────────────────

describe("/customers cards — a company", () => {
  beforeEach(() => installMatchMedia(false));

  it("shows the name, a two-line note, province · district, the caretaker and how many customers", async () => {
    mockFetch();
    render(<Customers />);
    await openCompaniesTab();
    const card = cardOf("บริษัท ก");
    expect(within(card).getByText("บริษัท ก")).toHaveClass("font-bold");
    expect(within(card).getByText("ลูกค้าเก่าแก่ ต้องโทรตามก่อนส่งของ")).toHaveClass("line-clamp-2", "text-gray-500");
    expect(within(card).getByText("กรุงเทพมหานคร · บางนา")).toBeInTheDocument();
    expect(within(card).getByText("เซลล์ผู้ดูแล: คุณวิชัย")).toBeInTheDocument();
    expect(card.textContent).toContain("ลูกค้า 2 คน");
    expect(within(card).getByTestId("company-customer-count")).toHaveTextContent("2");
  });

  it("leaves out the note, place and caretaker a company does not have", async () => {
    mockFetch();
    render(<Customers />);
    await openCompaniesTab();
    const card = cardOf("บริษัท ข");
    expect(card.textContent).not.toContain("·");
    expect(card.textContent).not.toContain("เซลล์ผู้ดูแล");
    expect(within(card).queryByText("-")).not.toBeInTheDocument();
    expect(card.textContent).toContain("ลูกค้า 0 คน");
    expect(within(card).queryAllByRole("link")).toHaveLength(0);
    // A company shows no e-mail link: it has no e-mail.
    expect(within(cardOf("บริษัท ก")).queryByRole("link", { name: /อีเมล/ })).not.toBeInTheDocument();
  });

  it("the customer count is '-' while the customers are not loaded", async () => {
    mockFetch({ "/api/customers": "fail" });
    render(<Customers />);
    await screen.findByText("โหลดรายชื่อลูกค้าไม่สำเร็จ");
    fireEvent.click(tab(/^บริษัท/));
    await screen.findByRole("list", { name: LIST.companies });
    expect(cardOf("บริษัท ก").textContent).toContain("ลูกค้า - คน");
  });

  it("โทร calls the company's phone; two numbers → the first", async () => {
    mockFetch();
    render(<Customers />);
    await openCompaniesTab();
    expect(within(cardOf("บริษัท ก")).getByRole("link", { name: "โทร 02-111-1111" })).toHaveAttribute("href", "tel:+6621111111");
    expect(within(cardOf("บริษัท ค")).getByRole("link", { name: "โทร 02-123-4567" })).toHaveAttribute("href", "tel:+6621234567");
  });

  it("a click opens the company's window; the call link, edit and delete do not", async () => {
    mockFetch();
    render(<Customers />);
    await openCompaniesTab();
    const card = cardOf("บริษัท ก");
    click(within(card).getByRole("link", { name: /^โทร/ }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    fireEvent.click(within(card).getByRole("button", { name: "แก้ไข บริษัท ก" }));
    expect(await screen.findByRole("heading", { name: /แก้ไขข้อมูลบริษัท/ })).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "บริษัท ก" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "ยกเลิก" }));

    fireEvent.click(within(card).getByRole("button", { name: "ลบ บริษัท ก" }));
    expect(await screen.findByText("ยืนยันการลบบริษัท")).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "บริษัท ก" })).not.toBeInTheDocument();
  });

  it("a click opens the window", async () => {
    mockFetch();
    render(<Customers />);
    await openCompaniesTab();
    fireEvent.click(cardOf("บริษัท ก"));
    expect(await screen.findByRole("dialog", { name: "บริษัท ก" })).toBeInTheDocument();
  });
});

// ── พนักงานขาย ───────────────────────────────────────────────────────────────

describe("/customers cards — a salesperson", () => {
  beforeEach(() => installMatchMedia(false));

  it("shows the name and its pills; โทร and อีเมล both link; there is no sort dropdown", async () => {
    mockFetch();
    render(<Customers />);
    await openSalespeopleTab();
    const card = cardOf("คุณวิชัย");
    expect(await within(card).findByText("ผู้อนุมัติค่าเริ่มต้น")).toBeInTheDocument();
    expect(within(card).getByText("มีรูปลายเซ็น")).toBeInTheDocument();
    expect(within(card).getByRole("link", { name: "โทร 086-111-1111" })).toHaveAttribute("href", "tel:+66861111111");
    expect(within(card).getByRole("link", { name: /อีเมล/ })).toHaveAttribute("href", "mailto:wichai@example.com");
    expect(screen.queryByLabelText("เรียงตาม")).not.toBeInTheDocument();
    // A salesperson with neither: just the name and the buttons.
    const bare = cardOf("คุณมาลี");
    expect(within(bare).queryAllByRole("link")).toHaveLength(0);
    expect(within(bare).queryByText("ผู้อนุมัติค่าเริ่มต้น")).not.toBeInTheDocument();
    expect(within(bare).queryByText("มีรูปลายเซ็น")).not.toBeInTheDocument();
  });

  it("a click opens the window; the links, edit and delete do not", async () => {
    mockFetch();
    render(<Customers />);
    await openSalespeopleTab();
    const card = cardOf("คุณวิชัย");
    click(within(card).getByRole("link", { name: /^โทร/ }));
    click(within(card).getByRole("link", { name: /^อีเมล/ }));
    fireEvent.click(within(card).getByRole("button", { name: "แก้ไข คุณวิชัย" }));
    await screen.findByRole("heading", { name: /แก้ไขข้อมูลพนักงานขาย/ });
    expect(screen.queryByRole("dialog", { name: "คุณวิชัย" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "ยกเลิก" }));
    fireEvent.click(within(card).getByRole("button", { name: "ลบ คุณวิชัย" }));
    expect(await screen.findByText("ยืนยันการลบพนักงานขาย")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "ยกเลิก" }));

    fireEvent.click(card);
    expect(await screen.findByRole("dialog", { name: "คุณวิชัย" })).toBeInTheDocument();
  });
});

// ── อุปกรณ์ที่ขาย ────────────────────────────────────────────────────────────

describe("/customers cards — a machine", () => {
  beforeEach(() => installMatchMedia(false));

  it("shows the product with its picture and the status badge, S/N, customer and company, origin, warranty type, end date and days left", async () => {
    mockFetch();
    render(<Customers />);
    await openEquipmentTab();
    const card = cardOf(EQUIPMENT_CARD("ok"));
    expect(within(card).getByText("เครื่อง ok")).toBeInTheDocument();
    const picture = card.querySelector("img") as HTMLImageElement;
    expect(picture).toHaveAttribute("src", PRODUCT_IMAGE);
    expect(picture).toHaveAttribute("alt", "");
    expect(within(card).getByTestId("warranty-status")).toHaveTextContent("อยู่ในประกัน");
    expect(within(card).getByText("SN-ok")).toHaveClass("font-mono");
    expect(within(card).getByText("คุณสมชาย")).toBeInTheDocument();
    expect(within(card).getByText("บริษัท ก")).toBeInTheDocument();
    expect(within(card).getByText(/เราขายเอง/)).toBeInTheDocument();
    expect(card.textContent).toContain("1 ปี");
    expect(card.textContent).toContain(formatDisplayDate(day(10)));
    expect(within(card).getByTestId("warranty-left")).toHaveTextContent("เหลือ 10 วัน");
    // No 🔕 chip: the alert is on.
    expect(within(card).queryByText(/ปิดเตือนประกัน/)).not.toBeInTheDocument();
  });

  it("an expired machine: the end date and the หมดประกัน badge, nothing extra under the date", async () => {
    mockFetch();
    render(<Customers />);
    await openEquipmentTab();
    const card = cardOf(EQUIPMENT_CARD("past"));
    expect(within(card).getByTestId("warranty-status")).toHaveTextContent("หมดประกัน");
    expect(within(card).queryByTestId("warranty-left")).not.toBeInTheDocument();
    expect(within(card).queryByText("หมดแล้ว")).not.toBeInTheDocument();
    expect(card.textContent).toContain(formatDisplayDate(day(-5)));
    // Bought elsewhere, kept by us: the other origin badge.
    expect(within(card).getByText(/ลูกค้าซื้อมาเอง เราดูแลให้/)).toBeInTheDocument();
    expect(within(card).getByText("คุณสมหญิง")).toBeInTheDocument();
  });

  it("the 🔕 chip when the warranty alert is off, on one line", async () => {
    mockFetch();
    render(<Customers />);
    await openEquipmentTab();
    const chip = within(cardOf(EQUIPMENT_CARD("quiet"))).getByText(/ปิดเตือนประกัน/);
    expect(chip).toHaveClass("whitespace-nowrap");
    expect(chip.textContent).toContain("🔕");
  });

  it("the table's 🔕 chip does not break onto two lines either", async () => {
    installMatchMedia(true);
    mockFetch();
    render(<Customers />);
    await openEquipmentTabWide();
    const row = screen.getByRole("row", { name: `ดูข้อมูล ${EQUIPMENT_CARD("quiet")}` });
    expect(within(row).getByText(/ปิดเตือนประกัน/)).toHaveClass("whitespace-nowrap");
  });

  it("ใบ Job links to the sheet for this machine", async () => {
    mockFetch();
    render(<Customers />);
    await openEquipmentTab();
    const link = within(cardOf(EQUIPMENT_CARD("ok"))).getByRole("link", { name: /ใบ Job/ });
    expect(link).toHaveAttribute("href", "/service-job?equipmentId=ok");
    expect(link).toHaveClass("min-h-10");
  });

  it("a click opens the details; the ใบ Job link, edit and delete do not", async () => {
    mockFetch();
    render(<Customers />);
    await openEquipmentTab();
    const card = cardOf(EQUIPMENT_CARD("ok"));
    click(within(card).getByRole("link", { name: /ใบ Job/ }));
    expect(screen.queryByTestId("eq-details")).not.toBeInTheDocument();

    fireEvent.click(within(card).getByRole("button", { name: "แก้ไขอุปกรณ์" }));
    expect(await screen.findByTestId("eq-edit")).toHaveTextContent("ok");
    expect(screen.queryByTestId("eq-details")).not.toBeInTheDocument();
  });

  it("ลบ opens the confirmation, not the details; the button is finger-sized and always visible", async () => {
    mockFetch();
    render(<Customers />);
    await openEquipmentTab();
    const card = cardOf(EQUIPMENT_CARD("ok"));
    const del = within(card).getByRole("button", { name: "ลบอุปกรณ์" });
    expect(del.className).not.toContain("opacity-0");
    expect(del).toHaveClass("p-2.5");
    expect(del.querySelector("svg")).toHaveClass("w-5", "h-5");
    expect(within(card).getByRole("button", { name: "แก้ไขอุปกรณ์" })).toHaveClass("p-2.5");
    fireEvent.click(del);
    expect(screen.getByText("ยืนยันการลบอุปกรณ์")).toBeInTheDocument();
    expect(screen.queryByTestId("eq-details")).not.toBeInTheDocument();
  });

  it("a click and Enter on the card open the details", async () => {
    mockFetch();
    render(<Customers />);
    await openEquipmentTab();
    fireEvent.keyDown(cardOf(EQUIPMENT_CARD("past")), { key: "Enter" });
    expect(await screen.findByTestId("eq-details")).toHaveTextContent("past");
  });

  it("the table's delete is still hidden until hover, and its buttons are the small ones", async () => {
    installMatchMedia(true);
    mockFetch();
    render(<Customers />);
    await openEquipmentTabWide();
    const del = within(screen.getByRole("row", { name: `ดูข้อมูล ${EQUIPMENT_CARD("ok")}` })).getByRole("button", { name: "ลบอุปกรณ์" });
    expect(del.className).toContain("opacity-0");
    expect(del).toHaveClass("p-1.5");
  });
});

// ── Sorting on cards ─────────────────────────────────────────────────────────

describe("/customers cards — the เรียงตาม dropdown", () => {
  beforeEach(() => installMatchMedia(false));

  it("customers: starts on the note order; ชื่อลูกค้า (ก → ฮ) puts the cards in name order", async () => {
    mockFetch();
    render(<Customers />);
    await loaded();
    expect(cardLabels(LIST.customers)).toEqual(["คุณสมชาย", "คุณสมหญิง", "คุณอนันต์", "คุณกมล"]);
    expect(screen.getByLabelText("เรียงตาม")).toHaveTextContent("บันทึกล่าสุด (ใหม่ → เก่า)");

    await chooseSort("ชื่อลูกค้า (ก → ฮ)");
    expect(cardLabels(LIST.customers)).toEqual(["คุณกมล", "คุณสมชาย", "คุณสมหญิง", "คุณอนันต์"]);
    expect(screen.getByLabelText("เรียงตาม")).toHaveTextContent("ชื่อลูกค้า (ก → ฮ)");

    await chooseSort("บริษัท (ก → ฮ)");
    expect(cardLabels(LIST.customers).slice(0, 3)).toEqual(["คุณสมชาย", "คุณสมหญิง", "คุณอนันต์"]);
    expect(cardLabels(LIST.customers)[3]).toBe("คุณกมล"); // no company: last
  });

  it("offers exactly the five customer sorts", async () => {
    mockFetch();
    render(<Customers />);
    await loaded();
    fireEvent.click(screen.getByLabelText("เรียงตาม"));
    await screen.findByRole("button", { name: "ชื่อลูกค้า (ก → ฮ)" });
    for (const label of ["ชื่อลูกค้า (ก → ฮ)", "บริษัท (ก → ฮ)", "จังหวัด (ก → ฮ)", "เซลล์ผู้ดูแล (ก → ฮ)"]) {
      expect(screen.getByRole("button", { name: label })).toBeInTheDocument();
    }
    // No search box in it: five fixed choices.
    expect(screen.queryByPlaceholderText("ค้นหา...")).not.toBeInTheDocument();
  });

  it("it sets the very same sort the headers set: widen the window and the header shows it", async () => {
    mockFetch();
    render(<Customers />);
    await loaded();
    await chooseSort("ชื่อลูกค้า (ก → ฮ)");
    resizeTo(true);
    const header = screen.getByRole("columnheader", { name: /ชื่อลูกค้า/ });
    expect(header).toHaveAttribute("aria-sort", "ascending");
    expect(screen.getByRole("columnheader", { name: /บันทึกล่าสุด/ })).toHaveAttribute("aria-sort", "none");
    // …and the other way round: a header click on the table shows in the dropdown on the cards.
    fireEvent.click(within(header).getByRole("button"));
    expect(header).toHaveAttribute("aria-sort", "descending");
    resizeTo(false);
    expect(screen.getByLabelText("เรียงตาม")).toHaveTextContent("ชื่อลูกค้า (ฮ → ก)");
    expect(cardLabels(LIST.customers)).toEqual(["คุณอนันต์", "คุณสมหญิง", "คุณสมชาย", "คุณกมล"]);
  });

  it("choosing a sort goes back to page 1", async () => {
    // 60 customers named in reverse of their note order: "ลูกค้า 60" is the newest note, "ลูกค้า 01" the oldest.
    customers = Array.from({ length: 60 }, (_, i) =>
      customer({
        id: `n${i + 1}`, name: `ลูกค้า ${String(61 - (i + 1)).padStart(2, "0")}`, note: "บันทึก",
        noteUpdatedAt: new Date(Date.UTC(2026, 0, 1, 12) - (i + 1) * 60_000).toISOString(),
      })
    );
    mockFetch();
    render(<Customers />);
    await screen.findByText("ลูกค้า 60");
    const pager = screen.getByTestId("customer-pagination");
    fireEvent.click(within(pager).getByRole("button", { name: "ถัดไป" }));
    expect((within(screen.getByTestId("customer-pagination")).getByRole("textbox", { name: "ไปที่หน้า" }) as HTMLInputElement).value).toBe("2");
    expect(cardLabels(LIST.customers)[0]).toBe("ลูกค้า 10");

    await chooseSort("ชื่อลูกค้า (ก → ฮ)");
    expect((within(screen.getByTestId("customer-pagination")).getByRole("textbox", { name: "ไปที่หน้า" }) as HTMLInputElement).value).toBe("1");
    expect(cards(LIST.customers)).toHaveLength(50);
    expect(cardLabels(LIST.customers)[0]).toBe("ลูกค้า 01");
  });

  it("companies: the list's own order, then ลูกค้ามากสุดก่อน; ค่าเริ่มต้น goes back", async () => {
    mockFetch();
    render(<Customers />);
    await openCompaniesTab();
    expect(cardLabels(LIST.companies)).toEqual(["บริษัท ข", "บริษัท ก", "บริษัท ค"]);
    expect(screen.getByLabelText("เรียงตาม")).toHaveTextContent("ค่าเริ่มต้น (เพิ่มล่าสุดก่อน)");

    await chooseSort("ลูกค้ามากสุดก่อน");
    expect(cardLabels(LIST.companies)).toEqual(["บริษัท ก", "บริษัท ค", "บริษัท ข"]);
    expect(screen.getByLabelText("เรียงตาม")).toHaveTextContent("ลูกค้ามากสุดก่อน");

    await chooseSort("ชื่อบริษัท (ก → ฮ)");
    expect(cardLabels(LIST.companies)).toEqual(["บริษัท ก", "บริษัท ข", "บริษัท ค"]);

    await chooseSort("ค่าเริ่มต้น (เพิ่มล่าสุดก่อน)");
    expect(cardLabels(LIST.companies)).toEqual(["บริษัท ข", "บริษัท ก", "บริษัท ค"]);
    expect(screen.getByLabelText("เรียงตาม")).toHaveTextContent("ค่าเริ่มต้น (เพิ่มล่าสุดก่อน)");
  });

  it("companies: a sort chosen goes back to page 1", async () => {
    const many = Array.from({ length: 60 }, (_, i) => ({
      ...BLANK, id: `k${i + 1}`, name: `บริษัท ${String(i + 1).padStart(2, "0")}`, district: "", province: "", phone: "", note: "",
    }));
    mockFetch({ "/api/companies": many });
    render(<Customers />);
    await loaded();
    fireEvent.click(tab(/^บริษัท/));
    await screen.findByRole("list", { name: LIST.companies });
    fireEvent.click(within(screen.getByTestId("company-pagination")).getByRole("button", { name: "ถัดไป" }));
    expect(cardLabels(LIST.companies)[0]).toBe("บริษัท 51");
    await chooseSort("ชื่อบริษัท (ก → ฮ)");
    expect((within(screen.getByTestId("company-pagination")).getByRole("textbox", { name: "ไปที่หน้า" }) as HTMLInputElement).value).toBe("1");
    expect(cardLabels(LIST.companies)[0]).toBe("บริษัท 01");
  });

  it("equipment: the list's own order, then หมดประกัน (เก่า → ใหม่)", async () => {
    mockFetch();
    render(<Customers />);
    await openEquipmentTab();
    expect(cardLabels(LIST.equipments)).toEqual([EQUIPMENT_CARD("ok"), EQUIPMENT_CARD("past"), EQUIPMENT_CARD("quiet")]);
    expect(screen.getByLabelText("เรียงตาม")).toHaveTextContent("ค่าเริ่มต้น (เพิ่มล่าสุดก่อน)");

    await chooseSort("หมดประกัน (เก่า → ใหม่)");
    expect(cardLabels(LIST.equipments)).toEqual([EQUIPMENT_CARD("past"), EQUIPMENT_CARD("ok"), EQUIPMENT_CARD("quiet")]);
    expect(screen.getByLabelText("เรียงตาม")).toHaveTextContent("หมดประกัน (เก่า → ใหม่)");
  });

  it("equipment: a sort chosen goes back to page 1", async () => {
    // Twelve machines, ten to a page; the last one ends its warranty first.
    equipmentList = Array.from({ length: 12 }, (_, i) =>
      machine(String(i + 1).padStart(2, "0"), { warrantyEndDate: day(100 - i) })
    );
    mockFetch();
    render(<Customers />);
    await openEquipmentTab();
    fireEvent.click(within(screen.getByTestId("equipment-pagination")).getByRole("button", { name: "ถัดไป" }));
    expect(cardLabels(LIST.equipments)).toEqual([EQUIPMENT_CARD("11"), EQUIPMENT_CARD("12")]);

    await chooseSort("หมดประกัน (เก่า → ใหม่)");
    expect((within(screen.getByTestId("equipment-pagination")).getByRole("textbox", { name: "ไปที่หน้า" }) as HTMLInputElement).value).toBe("1");
    expect(cardLabels(LIST.equipments)[0]).toBe(EQUIPMENT_CARD("12"));
  });

  it("there is no sort dropdown on the wide tables", async () => {
    installMatchMedia(true);
    mockFetch();
    render(<Customers />);
    await loaded();
    expect(screen.queryByLabelText("เรียงตาม")).not.toBeInTheDocument();
    fireEvent.click(tab(/^บริษัท/));
    await screen.findByText("ชื่อบริษัท");
    expect(screen.queryByLabelText("เรียงตาม")).not.toBeInTheDocument();
    fireEvent.click(tab(/^อุปกรณ์ที่ขาย/));
    await screen.findByText("SN-ok");
    expect(screen.queryByLabelText("เรียงตาม")).not.toBeInTheDocument();
  });

  it("with no matchMedia at all there is no sort dropdown either", async () => {
    removeMatchMedia();
    mockFetch();
    render(<Customers />);
    await loaded();
    expect(screen.queryByLabelText("เรียงตาม")).not.toBeInTheDocument();
  });

  it("there is no dropdown over a list that did not load, or that is empty", async () => {
    mockFetch({ "/api/customers": "fail" });
    render(<Customers />);
    await screen.findByText("โหลดรายชื่อลูกค้าไม่สำเร็จ");
    expect(screen.queryByLabelText("เรียงตาม")).not.toBeInTheDocument();
  });
});

// ── Loading, error, empty ────────────────────────────────────────────────────

describe("/customers cards — loading, a list that did not load, nothing to show", () => {
  beforeEach(() => installMatchMedia(false));

  it("while a list loads: three gray pulsing cards, no table", async () => {
    mockFetch({ "/api/customers": "hang" });
    render(<Customers />);
    const skeleton = await screen.findByRole("list", { name: "กำลังโหลดรายการ" });
    const items = within(skeleton).getAllByRole("listitem");
    expect(items).toHaveLength(3);
    for (const item of items) expect(item).toHaveClass("animate-pulse");
    expect(skeleton).toHaveClass("grid", "sm:grid-cols-2", "gap-3");
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("เรียงตาม")).not.toBeInTheDocument();
  });

  it("a list that never loaded says so with ลองใหม่, which asks again", async () => {
    const fetchMock = mockFetch({ "/api/customers": "fail" });
    render(<Customers />);
    const message = await screen.findByText("โหลดรายชื่อลูกค้าไม่สำเร็จ");
    const box = message.closest("[role=alert]") as HTMLElement;
    expect(box).not.toBeNull();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.queryByText("ยังไม่มีข้อมูลลูกค้า")).not.toBeInTheDocument();
    expect(callsTo(fetchMock, "/api/customers")).toBe(1);

    fireEvent.click(within(box).getByRole("button", { name: "ลองใหม่" }));
    await waitFor(() => expect(callsTo(fetchMock, "/api/customers")).toBe(2));
  });

  it("an empty list says there is nothing yet", async () => {
    customers = [];
    mockFetch();
    render(<Customers />);
    expect(await screen.findByText("ยังไม่มีข้อมูลลูกค้า")).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: LIST.customers })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("เรียงตาม")).not.toBeInTheDocument();
  });

  it("a search that finds nothing says so, and ล้างคำค้น brings the cards back", async () => {
    mockFetch();
    render(<Customers />);
    await loaded();
    const box = screen.getByRole("textbox", { name: "ค้นหาลูกค้า" }) as HTMLInputElement;
    fireEvent.change(box, { target: { value: "ไม่มีใครชื่อนี้" } });
    expect(screen.getByText("ไม่พบลูกค้าที่ตรงกับคำค้น")).toBeInTheDocument();
    expect(screen.queryByText("ยังไม่มีข้อมูลลูกค้า")).not.toBeInTheDocument();
    expect(screen.queryByRole("list", { name: LIST.customers })).not.toBeInTheDocument();

    // The search box has a clear button of its own: this is the one in the message.
    const message = screen.getByText("ไม่พบลูกค้าที่ตรงกับคำค้น");
    fireEvent.click(within(message.parentElement as HTMLElement).getByRole("button", { name: "ล้างคำค้น" }));
    expect(box.value).toBe("");
    expect(cards(LIST.customers)).toHaveLength(4);
  });

  it("the same on the companies and salespeople tabs", async () => {
    mockFetch({ "/api/companies": [], "/api/salespeople": "fail" });
    render(<Customers />);
    await loaded();
    fireEvent.click(tab(/^บริษัท/));
    expect(await screen.findByText("ยังไม่มีข้อมูลบริษัท")).toBeInTheDocument();
    fireEvent.click(tab(/^พนักงานขาย/));
    const message = await screen.findByText("โหลดรายชื่อพนักงานขายไม่สำเร็จ");
    expect(message.closest("[role=alert]")).not.toBeNull();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("equipment: three pulsing cards while it loads", async () => {
    mockFetch({ "/api/admin/equipments": "hang" });
    render(<Customers />);
    await loaded();
    fireEvent.click(tab(/^อุปกรณ์ที่ขาย/));
    const skeleton = await screen.findByRole("list", { name: "กำลังโหลดรายการ" });
    const items = within(skeleton).getAllByRole("listitem");
    expect(items).toHaveLength(3);
    for (const item of items) expect(item).toHaveClass("animate-pulse");
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("equipment: a list that did not load says so, and ลองใหม่ asks again", async () => {
    const fetchMock = mockFetch({ "/api/admin/equipments": "fail" });
    render(<Customers />);
    await loaded();
    fireEvent.click(tab(/^อุปกรณ์ที่ขาย/));
    const message = await screen.findByText("โหลดรายการอุปกรณ์ไม่สำเร็จ");
    const box = message.closest("[role=alert]") as HTMLElement;
    expect(box).not.toBeNull();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    const before = callsTo(fetchMock, "/api/admin/equipments");

    fireEvent.click(within(box).getByRole("button", { name: "ลองใหม่" }));
    await waitFor(() => expect(callsTo(fetchMock, "/api/admin/equipments")).toBe(before + 1));
  });

  it("equipment: nothing yet offers the first machine; a filter that finds nothing offers to clear it", async () => {
    equipmentList = [];
    mockFetch();
    const { unmount } = render(<Customers />);
    await loaded();
    fireEvent.click(tab(/^อุปกรณ์ที่ขาย/));
    expect(await screen.findByText("ยังไม่มีอุปกรณ์ที่บันทึกไว้")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "+ เพิ่มอุปกรณ์ตัวแรก" }));
    expect(await screen.findByTestId("eq-edit")).toHaveTextContent("new");
    unmount();

    equipmentList = equipmentFixture();
    mockFetch();
    render(<Customers />);
    await openEquipmentTab();
    const search = screen.getByRole("textbox", { name: "ค้นหาอุปกรณ์" }) as HTMLInputElement;
    fireEvent.change(search, { target: { value: "ไม่มีเครื่องนี้" } });
    expect(screen.getByText("ไม่พบอุปกรณ์ที่ตรงกับตัวกรอง")).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: LIST.equipments })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "ล้างตัวกรองทั้งหมด" }));
    expect(search.value).toBe("");
    expect(cards(LIST.equipments)).toHaveLength(3);
  });
});
