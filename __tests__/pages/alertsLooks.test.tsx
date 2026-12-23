/**
 * /crm/alerts — how the page LOOKS (the owner approved all of it):
 *  1. every date the admin reads is Thai month + Christian year ("7 ต.ค. 2026");
 *  2. Thai words ("เข้าบริการ", not "Service");
 *  3. brand colours — a card takes its look from one tone (late = red, today =
 *     amber, the rest calm gray), buttons are the brand orange (primary) or
 *     white (secondary), the selected tab is orange like /customers;
 *  4. a shorter header (icon buttons for the guide and refresh);
 *  5. the date search folded into one button beside the tabs;
 *  6. the bottom "สิ่งที่ต้องทำ" strip inside the page box, room for the bell.
 */
import { render, screen, within, fireEvent, waitFor } from "@testing-library/react";
import type { AnchorHTMLAttributes, ReactNode } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { CARD_BUTTON, PRIMARY_BUTTON, SECONDARY_BUTTON } from "@/app/crm/alerts/alertStyles";

const pushMock = vi.fn();
const routerMock = { push: pushMock, replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() };
vi.mock("next/navigation", () => ({
  usePathname: () => "/crm/alerts",
  useRouter: () => routerMock,
  useSearchParams: () => new URLSearchParams(),
  notFound: vi.fn(),
  redirect: vi.fn(),
}));
vi.mock("@/app/context/AuthContext", () => ({
  useAuth: () => ({ isLoggedIn: true, isLoading: false }),
}));
vi.mock("next/link", () => ({
  default: ({
    href,
    onClick,
    children,
    className,
    ...rest
  }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; children?: ReactNode }) => (
    <a
      href={href}
      className={className}
      aria-label={rest["aria-label"]}
      onClick={(e) => {
        onClick?.(e);
        e.preventDefault();
      }}
    >
      {children}
    </a>
  ),
}));

import AlertsPage from "@/app/crm/alerts/page";

// 12:00 on 7 Oct 2026 in Bangkok.
const NOW = new Date("2026-10-07T05:00:00.000Z");

function alertsPayload(over: Record<string, unknown> = {}) {
  return {
    expiringWarranties: [],
    nearingCalibration: [],
    nearingCalibrationTotal: 0,
    upcomingSchedules: [],
    incompleteEquipments: [],
    incompleteEquipmentsTotal: 0,
    missingDocuments: [],
    customerCallFollowUps: [],
    customerCallFollowUpsTotal: 0,
    billingDue: [],
    billingDueTotal: 0,
    dueTaskCount: 0,
    ...over,
  };
}

let fetchMock: ReturnType<typeof vi.fn>;
function stubFetch(alerts: Record<string, unknown>) {
  fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    const body = url.startsWith("/api/admin/alerts") ? alerts : [];
    return { ok: true, status: 200, json: async () => body } as unknown as Response;
  });
  vi.stubGlobal("fetch", fetchMock);
}
const alertsFetchCount = () =>
  fetchMock.mock.calls.filter(([u]) => String(u).startsWith("/api/admin/alerts?")).length;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  pushMock.mockClear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

// ── Alert rows, one per card type ─────────────────────────────────────────────
const warranty = (over: Record<string, unknown> = {}) => ({
  id: "eq-w",
  customerId: "c-3",
  customerName: "คุณประกัน",
  productName: "เครื่องวัด",
  serialNumber: "SN-W",
  warrantyEndDate: "2026-10-20",
  status: "Active",
  ...over,
});
const calibration = (over: Record<string, unknown> = {}) => ({
  id: "eq-k",
  customerId: "c-4",
  customerName: "คุณสอบเทียบ",
  productName: "เครื่องวัด",
  serialNumber: "SN-K",
  calibrationDate: "2026-02-01",
  status: "Active",
  ...over,
});
const visit = (over: Record<string, unknown> = {}) => ({
  id: "sch-1",
  customerId: "c-1",
  customerName: "คุณนัดบริการ",
  companyName: "บ.ก",
  productName: "เครื่องชั่ง",
  serialNumber: "SN-S",
  equipmentId: "eq-1",
  scheduleType: "service",
  scheduledDate: "2026-10-10",
  overdue: false,
  ...over,
});
const call = (over: Record<string, unknown> = {}) => ({
  id: "call-1",
  customerId: "c-2",
  customerName: "คุณนัดโทร",
  scheduledDate: "2026-10-12",
  notes: "โน้ต",
  overdue: false,
  ...over,
});
const incomplete = (over: Record<string, unknown> = {}) => ({
  id: "eq-i",
  customerId: "c-5",
  customerName: "คุณข้อมูลขาด",
  productName: "เครื่องพิมพ์",
  serialNumber: "",
  salesRecordId: "sale-9",
  createdAt: "2026-10-01T00:00:00",
  warrantyStartDate: "",
  ...over,
});
const missingDoc = (over: Record<string, unknown> = {}) => ({
  id: "sale-m",
  customerName: "คุณเอกสารค้าง",
  productName: "ตู้อบ",
  saleDate: "2026-09-01",
  deliveryRef: "",
  invoiceRef: "",
  receiptRef: "",
  salespersonName: "ฟอร์ด",
  ...over,
});
const bill = (over: Record<string, unknown> = {}) => ({
  id: "d3",
  docNo: "INV2026100001",
  buyerName: "บริษัท บิล จำกัด",
  companyId: "co1",
  billingDate: "2026-10-14",
  owedSatang: 100000,
  ...over,
});

/** One card of every type — the payload most of these tests render. */
const everyCard = () =>
  alertsPayload({
    upcomingSchedules: [visit()],
    customerCallFollowUps: [call()],
    customerCallFollowUpsTotal: 1,
    expiringWarranties: [warranty()],
    nearingCalibration: [calibration()],
    nearingCalibrationTotal: 1,
    incompleteEquipments: [incomplete()],
    incompleteEquipmentsTotal: 1,
    missingDocuments: [missingDoc()],
    billingDue: [bill()],
    billingDueTotal: 1,
    dueTaskCount: 4,
  });

/** The card a customer's name is printed on. */
const cardOf = (name: string) => screen.getByText(name).closest(".group") as HTMLElement;
/** The thin bar down the left side of a card. */
const barOf = (card: HTMLElement) => card.querySelector(".w-1.h-full") as HTMLElement;
/** Do all the classes of `wanted` (space separated) sit on `el`? */
const hasClasses = (el: Element, wanted: string) => wanted.split(" ").every((c) => el.classList.contains(c));
const headerOf = () => screen.getByRole("heading", { level: 1 }).closest(".z-30") as HTMLElement;
/** The whole feed: every group and every row in it. */
const feedOf = () => screen.getByTestId("alert-feed");
const detailsWindow = () => screen.getByText("รายละเอียดแจ้งเตือน").closest(".fixed") as HTMLElement;

const ENGLISH_MONTH = /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b/;
const ISO_DATE = /\d{4}-\d{2}-\d{2}/;
const OLD_COLOURS = /\b(indigo|violet|cyan|sky|rose|blue|emerald)-\d/;

// ── 1. Thai dates ─────────────────────────────────────────────────────────────
describe("/crm/alerts — every date is Thai month + Christian year", () => {
  it("the visit, call, incomplete, bill and missing-document cards print Thai dates", async () => {
    stubFetch(everyCard());
    render(<AlertsPage />);
    await screen.findByText("คุณนัดบริการ");
    expect(cardOf("คุณนัดบริการ").textContent).toContain("10 ต.ค. 2026");
    expect(cardOf("คุณนัดโทร").textContent).toContain("วันที่นัด: 12 ต.ค. 2026");
    expect(cardOf("คุณข้อมูลขาด").textContent).toContain("บันทึกเมื่อ 1 ต.ค. 2026");
    expect(cardOf("บริษัท บิล จำกัด").textContent).toContain("14 ต.ค. 2026");
    expect(cardOf("คุณเอกสารค้าง").textContent).toContain("1 ก.ย. 2026");
  });

  it("no English month and no ISO date anywhere in the feed", async () => {
    stubFetch(everyCard());
    render(<AlertsPage />);
    await screen.findByText("คุณนัดบริการ");
    const text = feedOf().textContent ?? "";
    expect(text).not.toMatch(ENGLISH_MONTH);
    expect(text).not.toMatch(ISO_DATE);
  });

  it("the visit's details window shows a Thai date, not an English or an ISO one", async () => {
    stubFetch(everyCard());
    render(<AlertsPage />);
    await screen.findByText("คุณนัดบริการ");
    fireEvent.click(cardOf("คุณนัดบริการ"));
    const text = detailsWindow().textContent ?? "";
    expect(text).toContain("10 ต.ค. 2026");
    expect(text).not.toMatch(ENGLISH_MONTH);
    expect(text).not.toMatch(ISO_DATE);
  });

  // The window of every card type: none of them prints a raw or English date.
  const WINDOWS: { type: string; name: string; thai: string[] }[] = [
    { type: "customer_call", name: "คุณนัดโทร", thai: ["12 ต.ค. 2026"] },
    { type: "warranty", name: "คุณประกัน", thai: ["20 ต.ค. 2026"] },
    { type: "calibration", name: "คุณสอบเทียบ", thai: ["1 ก.พ. 2026", "1 ก.พ. 2027"] },
    { type: "incomplete", name: "คุณข้อมูลขาด", thai: ["1 ต.ค. 2026"] },
    { type: "missing_doc", name: "คุณเอกสารค้าง", thai: ["1 ก.ย. 2026"] },
  ];
  it.each(WINDOWS)("$type: the details window dates are Thai", async ({ name, thai }) => {
    stubFetch(everyCard());
    render(<AlertsPage />);
    await screen.findByText(name);
    fireEvent.click(cardOf(name));
    const text = detailsWindow().textContent ?? "";
    for (const date of thai) expect(text).toContain(date);
    expect(text).not.toMatch(ENGLISH_MONTH);
    expect(text).not.toMatch(ISO_DATE);
  });
});

// ── 2. Thai words ─────────────────────────────────────────────────────────────
describe("/crm/alerts — Thai words", () => {
  it("the visit card says 🔧 เข้าบริการ and the feed has no 'Service' anywhere", async () => {
    stubFetch(everyCard());
    render(<AlertsPage />);
    await screen.findByText("คุณนัดบริการ");
    expect(cardOf("คุณนัดบริการ").textContent).toContain("🔧 เข้าบริการ");
    expect(feedOf().textContent).not.toMatch(/Service/);
  });

  it("the details window of a visit says เข้าบริการ, not Service", async () => {
    stubFetch(everyCard());
    render(<AlertsPage />);
    await screen.findByText("คุณนัดบริการ");
    fireEvent.click(cardOf("คุณนัดบริการ"));
    const dialog = detailsWindow();
    expect(within(dialog).getByText("เข้าบริการ")).toBeInTheDocument();
    expect(dialog.textContent).not.toMatch(/Service/);
  });

  it("a follow-up visit still says โทรติดตาม", async () => {
    stubFetch(alertsPayload({ upcomingSchedules: [visit({ scheduleType: "call" })] }));
    render(<AlertsPage />);
    await screen.findByText("คุณนัดบริการ");
    expect(cardOf("คุณนัดบริการ").textContent).toContain("📞 โทรติดตาม");
  });
});

// ── 3. Tones: red only for what is late ───────────────────────────────────────
describe("/crm/alerts — a card takes its look from its tone", () => {
  /** Assert the bar, the card, the chip and the pill of one card. */
  function expectTone(
    card: HTMLElement,
    tone: "late" | "today" | "normal",
    chip: HTMLElement,
    pill: HTMLElement
  ) {
    const bar = { late: "bg-red-500", today: "bg-amber-400", normal: "bg-gray-200" }[tone];
    const cardLook = {
      late: "bg-white border-red-200",
      today: "bg-amber-50/60 border-amber-200",
      normal: "bg-white border-gray-100",
    }[tone];
    const chipLook = tone === "late" ? "bg-red-50 text-red-700" : "bg-gray-100 text-gray-700";
    const pillLook = { late: "text-red-700 bg-red-50", today: "text-amber-800 bg-amber-100", normal: "text-gray-500" }[tone];
    expect(hasClasses(barOf(card), bar)).toBe(true);
    expect(hasClasses(card, cardLook)).toBe(true);
    expect(card.className).toContain("hover:shadow-md");
    expect(card.className).not.toMatch(/hover:border-/);
    expect(hasClasses(chip, chipLook)).toBe(true);
    expect(hasClasses(pill, pillLook)).toBe(true);
    if (tone === "normal") expect(pill.className).not.toMatch(/\bbg-/);
  }

  it("an overdue call is red: bar, card, chip and pill", async () => {
    stubFetch(
      alertsPayload({
        customerCallFollowUps: [call({ customerName: "โทรเลยกำหนด", scheduledDate: "2026-10-05", overdue: true })],
        customerCallFollowUpsTotal: 1,
      })
    );
    render(<AlertsPage />);
    await screen.findByText("โทรเลยกำหนด");
    const card = cardOf("โทรเลยกำหนด");
    expectTone(card, "late", within(card).getByText("📞 นัดโทรลูกค้า"), within(card).getByText("เลยกำหนด 2 วัน"));
  });

  it("today's call is amber, its pill still says วันนี้!, and nothing pulses", async () => {
    stubFetch(
      alertsPayload({
        customerCallFollowUps: [call({ customerName: "โทรวันนี้", scheduledDate: "2026-10-07" })],
        customerCallFollowUpsTotal: 1,
      })
    );
    render(<AlertsPage />);
    await screen.findByText("โทรวันนี้");
    const card = cardOf("โทรวันนี้");
    expectTone(card, "today", within(card).getByText("📞 นัดโทรลูกค้า"), within(card).getByText("วันนี้!"));
    expect(document.body.innerHTML).not.toContain("animate-pulse");
    expect(card.className).not.toMatch(/\bring-/);
  });

  it("a future call is calm gray", async () => {
    stubFetch(
      alertsPayload({
        customerCallFollowUps: [call({ customerName: "โทรอนาคต", scheduledDate: "2026-10-10" })],
        customerCallFollowUpsTotal: 1,
      })
    );
    render(<AlertsPage />);
    await screen.findByText("โทรอนาคต");
    const card = cardOf("โทรอนาคต");
    expectTone(card, "normal", within(card).getByText("📞 นัดโทรลูกค้า"), within(card).getByText("อีก 3 วัน"));
  });

  it("visits: overdue red, today amber, later gray", async () => {
    stubFetch(
      alertsPayload({
        upcomingSchedules: [
          visit({ id: "v1", customerName: "บริการเลย", scheduledDate: "2026-10-03", overdue: true }),
          visit({ id: "v2", customerName: "บริการวันนี้", scheduledDate: "2026-10-07" }),
          visit({ id: "v3", customerName: "บริการพรุ่งนี้", scheduledDate: "2026-10-09" }),
        ],
      })
    );
    render(<AlertsPage />);
    await screen.findByText("บริการเลย");
    for (const [name, tone, date] of [
      ["บริการเลย", "late", "3 ต.ค. 2026"],
      ["บริการวันนี้", "today", "7 ต.ค. 2026"],
      ["บริการพรุ่งนี้", "normal", "9 ต.ค. 2026"],
    ] as const) {
      const card = cardOf(name);
      expectTone(card, tone, within(card).getByText("🔧 เข้าบริการ"), within(card).getByText(new RegExp(date)));
    }
  });

  it("warranty: 3 days past is red (หมดประกันแล้ว), 0 days amber (หมดประกันวันนี้), 13 days gray (ประกันใกล้หมด)", async () => {
    stubFetch(
      alertsPayload({
        expiringWarranties: [
          warranty({ id: "w1", customerName: "ประกันเลย", warrantyEndDate: "2026-10-04" }),
          warranty({ id: "w2", customerName: "ประกันวันนี้", warrantyEndDate: "2026-10-07" }),
          warranty({ id: "w3", customerName: "ประกันอีกนาน", warrantyEndDate: "2026-10-20" }),
        ],
      })
    );
    render(<AlertsPage />);
    await screen.findByText("ประกันเลย");
    const rows = [
      ["ประกันเลย", "late", /หมดประกันแล้ว/, "หมดมาแล้ว 3 วัน"],
      ["ประกันวันนี้", "today", /หมดประกันวันนี้/, "หมดวันนี้"],
      ["ประกันอีกนาน", "normal", /ประกันใกล้หมด/, "เหลือ 13 วัน"],
    ] as const;
    for (const [name, tone, chip, pill] of rows) {
      const card = cardOf(name);
      expectTone(card, tone, within(card).getByText(chip), within(card).getByText(pill));
    }
  });

  it("calibration: past due red, due today amber (ครบกำหนดสอบเทียบวันนี้), later gray", async () => {
    stubFetch(
      alertsPayload({
        nearingCalibration: [
          calibration({ id: "k1", customerName: "สอบเทียบเลย", calibrationDate: "2025-10-02" }),
          calibration({ id: "k2", customerName: "สอบเทียบวันนี้", calibrationDate: "2025-10-07" }),
          calibration({ id: "k3", customerName: "สอบเทียบอีกนาน", calibrationDate: "2025-10-27" }),
        ],
        nearingCalibrationTotal: 3,
      })
    );
    render(<AlertsPage />);
    await screen.findByText("สอบเทียบเลย");
    const rows = [
      ["สอบเทียบเลย", "late", /เลยกำหนดสอบเทียบ/, "เลยมาแล้ว 5 วัน"],
      ["สอบเทียบวันนี้", "today", /ครบกำหนดสอบเทียบวันนี้/, "ครบกำหนดวันนี้"],
      ["สอบเทียบอีกนาน", "normal", /ใกล้ถึงกำหนดสอบเทียบ/, "เหลือ 20 วัน"],
    ] as const;
    for (const [name, tone, chip, pill] of rows) {
      const card = cardOf(name);
      expectTone(card, tone, within(card).getByText(chip), within(card).getByText(pill));
    }
  });

  it("bills: day passed red, today amber, ahead gray", async () => {
    stubFetch(
      alertsPayload({
        billingDue: [
          bill({ id: "b1", docNo: "INV-1", buyerName: "บิลเลย", billingDate: "2026-10-03" }),
          bill({ id: "b2", docNo: "INV-2", buyerName: "บิลวันนี้", billingDate: "2026-10-07" }),
          bill({ id: "b3", docNo: "INV-3", buyerName: "บิลล่วงหน้า", billingDate: "2026-10-10" }),
        ],
        billingDueTotal: 3,
      })
    );
    render(<AlertsPage />);
    await screen.findByText("INV-1");
    for (const [name, tone, date] of [
      ["บิลเลย", "late", "3 ต.ค. 2026"],
      ["บิลวันนี้", "today", "7 ต.ค. 2026"],
      ["บิลล่วงหน้า", "normal", "10 ต.ค. 2026"],
    ] as const) {
      const card = cardOf(name);
      expectTone(card, tone, within(card).getByText("📮 วางบิล"), within(card).getByText(date));
    }
  });

  it("a missing document is always red", async () => {
    stubFetch(alertsPayload({ missingDocuments: [missingDoc()] }));
    render(<AlertsPage />);
    await screen.findByText("คุณเอกสารค้าง");
    const card = cardOf("คุณเอกสารค้าง");
    expectTone(card, "late", within(card).getByText("เอกสารค้าง"), within(card).getByText("1 ก.ย. 2026"));
  });

  it("an incomplete card is calm gray", async () => {
    stubFetch(alertsPayload({ incompleteEquipments: [incomplete()], incompleteEquipmentsTotal: 1 }));
    render(<AlertsPage />);
    await screen.findByText("คุณข้อมูลขาด");
    const card = cardOf("คุณข้อมูลขาด");
    expect(hasClasses(barOf(card), "bg-gray-200")).toBe(true);
    expect(hasClasses(card, "bg-white border-gray-100")).toBe(true);
    expect(card.className).toContain("hover:shadow-md");
    expect(hasClasses(within(card).getByText(/ข้อมูลไม่ครบ/), "bg-gray-100 text-gray-700")).toBe(true);
  });
});

// ── 3. Only the brand colours, no per-type colours ────────────────────────────
describe("/crm/alerts — no per-type colour is left", () => {
  /** Every element of the page outside the date-search panel (which is left as it was). */
  const pageClasses = (root: HTMLElement) =>
    Array.from(root.querySelectorAll("*"))
      .filter((el) => !el.closest("#alert-date-search"))
      .map((el) => el.getAttribute("class") ?? "");

  it("the header, tabs, feed and bottom strip use none of indigo / violet / cyan / sky / rose / blue / emerald", async () => {
    stubFetch(everyCard());
    const { container } = render(<AlertsPage />);
    await screen.findByText("คุณนัดบริการ");
    expect(pageClasses(container).filter((c) => OLD_COLOURS.test(c))).toEqual([]);
  });

  it("…on every tab, one by one", async () => {
    stubFetch(everyCard());
    const { container } = render(<AlertsPage />);
    await screen.findByText("คุณนัดบริการ");
    const strip = screen.getByRole("button", { name: /^ทั้งหมด/ }).parentElement as HTMLElement;
    for (const tab of within(strip).getAllByRole("button")) {
      fireEvent.click(tab);
      expect(pageClasses(container).filter((c) => OLD_COLOURS.test(c))).toEqual([]);
    }
  });

  it("…and when the follow-up calls failed to load (on ทั้งหมด and on its own tab)", async () => {
    stubFetch(alertsPayload({ customerCallFollowUps: undefined, upcomingSchedules: [visit()] }));
    const { container } = render(<AlertsPage />);
    await screen.findByText("คุณนัดบริการ");
    expect(screen.getByRole("button", { name: "ลองใหม่" })).toBeInTheDocument();
    expect(pageClasses(container).filter((c) => OLD_COLOURS.test(c))).toEqual([]);

    fireEvent.click(screen.getByRole("button", { name: /^นัดโทรลูกค้า/ }));
    const retry = await screen.findByRole("button", { name: "🔄 ลองใหม่" });
    expect(hasClasses(retry, PRIMARY_BUTTON)).toBe(true);
    expect(pageClasses(container).filter((c) => OLD_COLOURS.test(c))).toEqual([]);
  });

  it("…and when the whole load failed: the refresh button is the primary one", async () => {
    fetchMock = vi.fn(async () => ({ ok: false, status: 500, json: async () => ({}) }) as unknown as Response);
    vi.stubGlobal("fetch", fetchMock);
    const { container } = render(<AlertsPage />);
    const refresh = await screen.findByRole("button", { name: "🔄 รีเฟรช" });
    expect(hasClasses(refresh, PRIMARY_BUTTON)).toBe(true);
    expect(pageClasses(container).filter((c) => OLD_COLOURS.test(c))).toEqual([]);
  });

  it("the details window's edit button is the primary one (it was indigo)", async () => {
    stubFetch(everyCard());
    render(<AlertsPage />);
    await screen.findByText("คุณนัดบริการ");
    fireEvent.click(cardOf("คุณนัดบริการ"));
    const edit = within(detailsWindow()).getByRole("button", { name: "ไปแก้ไขข้อมูล" });
    expect(hasClasses(edit, PRIMARY_BUTTON)).toBe(true);
    expect(edit.className).not.toMatch(/indigo/);
  });
});

// ── 3. The tabs ───────────────────────────────────────────────────────────────
describe("/crm/alerts — the tabs look like /customers", () => {
  const tabNamed = (name: RegExp) => screen.getByRole("button", { name });

  it("the selected tab is white with the orange text and an orange count; the others are quiet", async () => {
    stubFetch(everyCard());
    render(<AlertsPage />);
    await screen.findByText("คุณนัดบริการ");
    const all = tabNamed(/^ทั้งหมด/);
    expect(hasClasses(all, "bg-white text-[var(--brand-orange-text)] shadow-sm")).toBe(true);
    expect(hasClasses(all.querySelector("span") as HTMLElement, "bg-orange-100 text-orange-700")).toBe(true);
    const other = tabNamed(/^กำหนดการ/);
    expect(hasClasses(other, "text-gray-600 hover:text-gray-900 hover:bg-gray-200/50")).toBe(true);
    expect(other.className).not.toContain("text-[var(--brand-orange-text)]");
    expect(hasClasses(other.querySelector("span") as HTMLElement, "bg-gray-200 text-gray-600")).toBe(true);
  });

  it("clicking another tab moves the selected look to it", async () => {
    stubFetch(everyCard());
    render(<AlertsPage />);
    await screen.findByText("คุณนัดบริการ");
    fireEvent.click(tabNamed(/^วางบิล/));
    expect(tabNamed(/^วางบิล/).className).toContain("text-[var(--brand-orange-text)]");
    expect(tabNamed(/^ทั้งหมด/).className).not.toContain("text-[var(--brand-orange-text)]");
    // and the feed follows it
    expect(screen.queryByText("คุณนัดบริการ")).not.toBeInTheDocument();
    expect(screen.getByText("บริษัท บิล จำกัด")).toBeInTheDocument();
  });

  it("the strip sits on a gray rounded box and scrolls sideways on a phone", async () => {
    stubFetch(everyCard());
    render(<AlertsPage />);
    await screen.findByText("คุณนัดบริการ");
    const strip = tabNamed(/^ทั้งหมด/).parentElement as HTMLElement;
    expect(hasClasses(strip, "bg-gray-100 rounded-2xl p-1 overflow-x-auto no-scrollbar min-w-0")).toBe(true);
  });

  it("from sm up the strip WRAPS instead of scrolling, so no tab is ever cut off", async () => {
    stubFetch(everyCard());
    render(<AlertsPage />);
    await screen.findByText("คุณนัดบริการ");
    const strip = tabNamed(/^ทั้งหมด/).parentElement as HTMLElement;
    expect(hasClasses(strip, "sm:flex-wrap sm:overflow-visible")).toBe(true);
    // the date-search button keeps its size and stays on the strip's first line
    const search = document.querySelector("[aria-controls='alert-date-search']") as HTMLElement;
    expect(hasClasses(search, "shrink-0 self-start")).toBe(true);
  });

  it("every tab is px-3 (tight enough that all of them usually fit on one line)", async () => {
    stubFetch(everyCard());
    render(<AlertsPage />);
    await screen.findByText("คุณนัดบริการ");
    const strip = tabNamed(/^ทั้งหมด/).parentElement as HTMLElement;
    const tabs = within(strip).getAllByRole("button");
    expect(tabs).toHaveLength(8);
    for (const tab of tabs) {
      expect(tab.classList.contains("px-3")).toBe(true);
      expect(tab.classList.contains("px-4")).toBe(false);
    }
  });

  it("an unknown count is still – with its explaining title", () => {
    // The payload never arrives, so no tab knows its count.
    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));
    render(<AlertsPage />);
    const chip = tabNamed(/^ทั้งหมด/).querySelector("span") as HTMLElement;
    expect(chip.textContent).toBe("–");
    expect(chip).toHaveAttribute("title", "ยังไม่ทราบจำนวน (โหลดไม่สำเร็จ)");
  });
});

// ── 3. The buttons ────────────────────────────────────────────────────────────
describe("/crm/alerts — the buttons", () => {
  it("เสร็จแล้ว, ใส่ Serial Number, ตามเอกสาร → and ออกใบวางบิล are the primary button", async () => {
    stubFetch(everyCard());
    render(<AlertsPage />);
    await screen.findByText("คุณนัดบริการ");
    const done = within(cardOf("คุณนัดบริการ")).getByRole("button", { name: "เสร็จแล้ว" });
    const serial = within(cardOf("คุณข้อมูลขาด")).getByRole("button", { name: "ใส่ Serial Number" });
    const chase = within(cardOf("คุณเอกสารค้าง")).getByRole("button", { name: "ตามเอกสาร →" });
    const issue = within(cardOf("บริษัท บิล จำกัด")).getByRole("link", { name: "ออกใบวางบิล" });
    for (const el of [done, serial, chase, issue]) expect(hasClasses(el, PRIMARY_BUTTON)).toBe(true);
    // the ✓ icon stays on เสร็จแล้ว
    expect(done.querySelector("svg")).not.toBeNull();
  });

  it("เพิ่มข้อมูล (an incomplete card that has its serial) is primary too", async () => {
    stubFetch(alertsPayload({ incompleteEquipments: [incomplete({ serialNumber: "SN-1" })], incompleteEquipmentsTotal: 1 }));
    render(<AlertsPage />);
    await screen.findByText("คุณข้อมูลขาด");
    expect(hasClasses(within(cardOf("คุณข้อมูลขาด")).getByRole("button", { name: "เพิ่มข้อมูล" }), PRIMARY_BUTTON)).toBe(true);
  });

  it("แก้ไข and ดูรายละเอียด → are the secondary button", async () => {
    stubFetch(everyCard());
    render(<AlertsPage />);
    await screen.findByText("คุณนัดบริการ");
    const secondary = [
      within(cardOf("คุณนัดบริการ")).getByRole("button", { name: "แก้ไข" }),
      within(cardOf("คุณนัดโทร")).getByRole("button", { name: "แก้ไข" }),
      within(cardOf("คุณประกัน")).getByRole("button", { name: "ดูรายละเอียด →" }),
      within(cardOf("คุณสอบเทียบ")).getByRole("button", { name: "ดูรายละเอียด →" }),
    ];
    for (const el of secondary) expect(hasClasses(el, SECONDARY_BUTTON)).toBe(true);
  });

  it("every snooze button is secondary and says เลื่อน beside its icon, keeping its name and title", async () => {
    stubFetch(everyCard());
    render(<AlertsPage />);
    await screen.findByText("คุณนัดบริการ");
    const snoozes = screen.getAllByRole("button", { name: "เลื่อนแจ้งเตือน" });
    expect(snoozes).toHaveLength(7);
    for (const b of snoozes) {
      expect(b).toHaveAttribute("title", "เลื่อนแจ้งเตือน");
      expect(b.textContent).toContain("เลื่อน");
      expect(hasClasses(b, SECONDARY_BUTTON)).toBe(true);
      // the icon is decoration; the word and the aria-label carry the meaning
      expect(b.querySelector("[aria-hidden='true']")).not.toBeNull();
    }
  });

  it("a card button's words never break onto two lines (whitespace-nowrap, px-2.5)", async () => {
    // (the browser at 1024px showed "เสร็จแล้ว" split into "เสร็จ / แล้ว")
    expect(CARD_BUTTON).toContain("whitespace-nowrap");
    expect(CARD_BUTTON.split(" ")).toContain("px-2.5");
    expect(CARD_BUTTON.split(" ")).not.toContain("px-3");
    stubFetch(everyCard());
    render(<AlertsPage />);
    await screen.findByText("คุณนัดบริการ");
    const buttons = [
      within(cardOf("คุณนัดบริการ")).getByRole("button", { name: "แก้ไข" }),
      within(cardOf("คุณนัดบริการ")).getByRole("button", { name: "เสร็จแล้ว" }),
      ...screen.getAllByRole("button", { name: "เลื่อนแจ้งเตือน" }),
      within(cardOf("คุณเอกสารค้าง")).getByRole("button", { name: "ตามเอกสาร →" }),
      within(cardOf("บริษัท บิล จำกัด")).getByRole("link", { name: "ออกใบวางบิล" }),
    ];
    for (const el of buttons) expect(hasClasses(el, "whitespace-nowrap px-2.5")).toBe(true);
  });

  it("the alerts are ONE column of rows (the 2/3-column grid of tall cards, ~272px each at lg, is gone)", async () => {
    stubFetch(everyCard());
    render(<AlertsPage />);
    await screen.findByText("คุณนัดบริการ");
    const feed = feedOf();
    // no grid of columns in the feed — a group is a <ul> of rows with gap-2
    // (a row lays itself out as a small grid on a phone, inside the row)
    expect(feed.querySelector("[class*='md:grid-cols'], [class*='xl:grid-cols'], [class*='lg:grid-cols']")).toBeNull();
    expect(feed.className).not.toMatch(/\bgrid\b/);
    const list = cardOf("คุณนัดบริการ").parentElement as HTMLElement;
    expect(list.tagName).toBe("UL");
    expect(hasClasses(list, "flex flex-col gap-2")).toBe(true);
    expect(list.className).not.toContain("grid");
  });

  it("a snooze button still opens the snooze window without opening the details", async () => {
    stubFetch(alertsPayload({ expiringWarranties: [warranty()] }));
    render(<AlertsPage />);
    await screen.findByText("คุณประกัน");
    fireEvent.click(screen.getByRole("button", { name: "เลื่อนแจ้งเตือน" }));
    expect(await screen.findByRole("heading", { name: /เลื่อนการแจ้งเตือน/ })).toBeInTheDocument();
    expect(screen.queryByText("รายละเอียดแจ้งเตือน")).not.toBeInTheDocument();
  });
});

// ── 4. The header ─────────────────────────────────────────────────────────────
describe("/crm/alerts — a shorter header", () => {
  it("is py-4 with the tab row at mt-4, and the bell icon is orange", async () => {
    stubFetch(everyCard());
    render(<AlertsPage />);
    await screen.findByText("คุณนัดบริการ");
    const box = headerOf().firstElementChild as HTMLElement;
    expect(box.className).toContain("py-4");
    expect(box.className).not.toContain("py-6");
    const row = screen.getByRole("button", { name: /^ทั้งหมด/ }).parentElement?.parentElement as HTMLElement;
    expect(row.className).toContain("mt-4");
    expect(row.className).not.toContain("mt-8");
    const icon = screen.getByText("🔔");
    expect(hasClasses(icon, "bg-orange-50 text-orange-600")).toBe(true);
    expect(icon.className).not.toMatch(/rose/);
  });

  it("the bar is sticky from sm up only — on a phone it would cover a third of the screen", async () => {
    stubFetch(everyCard());
    render(<AlertsPage />);
    await screen.findByText("คุณนัดบริการ");
    const bar = headerOf();
    expect(bar.classList.contains("sm:sticky")).toBe(true);
    expect(bar.classList.contains("sm:top-0")).toBe(true);
    expect(bar.classList.contains("sticky")).toBe(false);
    expect(bar.classList.contains("top-0")).toBe(false);
    expect(bar.classList.contains("z-30")).toBe(true);
  });

  it("the guide and refresh icons sit together right after the to-do link, and come last from sm up", async () => {
    stubFetch(everyCard());
    render(<AlertsPage />);
    await screen.findByText("คุณนัดบริการ");
    const todo = within(headerOf()).getByRole("link", { name: /สิ่งที่ต้องทำ/ });
    const guide = within(headerOf()).getByRole("button", { name: "คู่มือการใช้งาน" });
    const refresh = within(headerOf()).getByRole("button", { name: "รีเฟรช" });
    const group = guide.parentElement as HTMLElement;
    expect(refresh.parentElement).toBe(group);
    expect(hasClasses(group, "flex items-center gap-2 sm:order-last")).toBe(true);
    // a direct child of the wrapping button row, straight after the to-do link
    expect(hasClasses(group.parentElement as HTMLElement, "flex flex-wrap")).toBe(true);
    expect(todo.parentElement).toBe(group.parentElement);
    expect(group.previousElementSibling).toBe(todo);
    // then the Dashboard / back-to-admin buttons
    const dashboard = within(headerOf()).getByRole("link", { name: /Dashboard/ });
    expect(group.nextElementSibling?.contains(dashboard)).toBe(true);
  });

  it("the to-do link is the primary button 'สิ่งที่ต้องทำ' with its navy count", async () => {
    stubFetch(everyCard());
    render(<AlertsPage />);
    await screen.findByText("คุณนัดบริการ");
    const link = within(headerOf()).getByRole("link", { name: /สิ่งที่ต้องทำ/ });
    expect(link).toHaveAttribute("href", "/crm/tasks");
    expect(link.textContent).toContain("📝");
    expect(link.textContent).not.toContain("ไปที่หน้า");
    expect(hasClasses(link, PRIMARY_BUTTON)).toBe(true);
    const count = within(link).getByText("4");
    expect(hasClasses(count, "bg-[var(--brand-navy)] text-white")).toBe(true);
  });

  it("no count chip when there is no due task", async () => {
    stubFetch(alertsPayload({ upcomingSchedules: [visit()], dueTaskCount: 0 }));
    render(<AlertsPage />);
    await screen.findByText("คุณนัดบริการ");
    const link = within(headerOf()).getByRole("link", { name: /สิ่งที่ต้องทำ/ });
    expect(link.querySelector("span.rounded-full")).toBeNull();
    expect(link.textContent).not.toMatch(/\d/);
  });

  it("the admin buttons are still there", async () => {
    stubFetch(everyCard());
    render(<AlertsPage />);
    await screen.findByText("คุณนัดบริการ");
    expect(within(headerOf()).getByRole("link", { name: /Dashboard/ })).toBeInTheDocument();
    expect(within(headerOf()).getByRole("link", { name: /กลับหน้าระบบจัดการ/ })).toBeInTheDocument();
  });

  it("คู่มือการใช้งาน is a 40×40 icon button that opens the guide as before", async () => {
    stubFetch(everyCard());
    render(<AlertsPage />);
    await screen.findByText("คุณนัดบริการ");
    const guide = within(headerOf()).getByRole("button", { name: "คู่มือการใช้งาน" });
    expect(guide.textContent?.trim()).toBe("📖");
    expect(hasClasses(guide, `h-10 w-10 ${SECONDARY_BUTTON}`)).toBe(true);
    expect(guide).toHaveAttribute("aria-haspopup", "dialog");
    expect(guide).toHaveAttribute("aria-expanded", "false");
    expect(guide).toHaveAttribute("title");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    fireEvent.click(guide);
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    expect(guide).toHaveAttribute("aria-expanded", "true");
  });

  it("รีเฟรช is a 40×40 icon button (no words) that loads the alerts again", async () => {
    stubFetch(everyCard());
    render(<AlertsPage />);
    await screen.findByText("คุณนัดบริการ");
    const refresh = within(headerOf()).getByRole("button", { name: "รีเฟรช" });
    expect(refresh.textContent?.trim()).toBe("");
    expect(refresh.querySelector("svg")).not.toBeNull();
    expect(refresh).toHaveAttribute("title", "โหลดแจ้งเตือนใหม่");
    expect(hasClasses(refresh, `h-10 w-10 ${SECONDARY_BUTTON}`)).toBe(true);
    const before = alertsFetchCount();
    fireEvent.click(refresh);
    await waitFor(() => expect(alertsFetchCount()).toBe(before + 1));
  });
});

// ── 5. The date search, folded into a button ──────────────────────────────────
describe("/crm/alerts — the date search is one button beside the tabs", () => {
  const searchButton = () =>
    document.querySelector("[aria-controls='alert-date-search']") as HTMLElement;
  const panel = () => document.getElementById("alert-date-search") as HTMLElement;

  it("the big white box and its sentence are gone while the search is closed", async () => {
    stubFetch(everyCard());
    render(<AlertsPage />);
    await screen.findByText("คุณนัดบริการ");
    expect(
      screen.queryByText("เลือกวันเดียวหรือช่วงวัน ดูได้ทั้งอดีตและอนาคต แล้วติ๊กเลือกเพื่อเลื่อนวันพร้อมกัน")
    ).not.toBeInTheDocument();
    expect(screen.queryByText("เปิดการค้นหา")).not.toBeInTheDocument();
    // the only "ค้นหาแจ้งเตือนตามวันที่" left is the (hidden) panel's own heading
    const outside = screen
      .queryAllByText(/ค้นหาแจ้งเตือนตามวันที่/)
      .filter((el) => !el.closest("#alert-date-search"));
    expect(outside).toEqual([]);
    expect(panel().className).toContain("hidden");
  });

  it("a secondary button 'ค้นหาตามวันที่' follows the tab strip on the SAME row at every width", async () => {
    stubFetch(everyCard());
    render(<AlertsPage />);
    await screen.findByText("คุณนัดบริการ");
    const button = searchButton();
    expect(button).not.toBeNull();
    expect(button.tagName).toBe("BUTTON");
    expect(button.textContent).toContain("ค้นหาตามวันที่");
    expect(button.textContent).toContain("🔎");
    expect(hasClasses(button, SECONDARY_BUTTON)).toBe(true);
    expect(button.classList.contains("shrink-0")).toBe(true);
    expect(button).toHaveAttribute("aria-expanded", "false");
    const strip = screen.getByRole("button", { name: /^ทั้งหมด/ }).parentElement as HTMLElement;
    expect(strip.nextElementSibling).toBe(button);
    // one row that never wraps: the strip takes what the button leaves and scrolls inside
    const row = button.parentElement as HTMLElement;
    expect(hasClasses(row, "flex gap-2")).toBe(true);
    expect(row.classList.contains("flex-wrap")).toBe(false);
    expect(hasClasses(strip, "flex-1 min-w-0 overflow-x-auto")).toBe(true);
    expect(strip.classList.contains("w-full")).toBe(false);
    expect(strip.className).not.toContain("sm:w-auto");
  });

  it("below 2xl the search button is an icon (40×40 on a phone, 44×44 from sm); its name stays ค้นหาตามวันที่", async () => {
    stubFetch(everyCard());
    render(<AlertsPage />);
    await screen.findByText("คุณนัดบริการ");
    const button = screen.getByRole("button", { name: "ค้นหาตามวันที่" });
    expect(button).toBe(searchButton());
    expect(hasClasses(button, "max-sm:w-10 max-sm:h-10 max-sm:px-0 justify-center")).toBe(true);
    // from sm up a square, one tab-row high — the words would take ~150px of the tab strip
    expect(hasClasses(button, "sm:w-11 sm:h-11 sm:px-0")).toBe(true);
    // only from 2xl does it grow back to a button with its words
    expect(hasClasses(button, "2xl:w-auto 2xl:px-4")).toBe(true);
    expect(button).toHaveAttribute("title", "ค้นหาแจ้งเตือนตามวันที่");
    expect(button).toHaveAttribute("aria-controls", "alert-date-search");
    expect(button).toHaveAttribute("aria-expanded", "false");
    // the icon is decoration; the words stay in the DOM for screen readers, and show from 2xl up
    const icon = within(button).getByText("🔎");
    expect(icon).toHaveAttribute("aria-hidden", "true");
    const words = within(button).getByText("ค้นหาตามวันที่");
    expect(words.tagName).toBe("SPAN");
    expect(hasClasses(words, "sr-only 2xl:not-sr-only")).toBe(true);
    // not from sm any more (that is what made the tab strip wrap at 1440px)
    expect(words.classList.contains("sm:not-sr-only")).toBe(false);
    expect(button.classList.contains("sm:px-4")).toBe(false);
    expect(button.classList.contains("px-4")).toBe(false);
  });

  it("clicking it opens the panel and hides the tab row and the feed; the panel's own close brings them back", async () => {
    stubFetch(everyCard());
    render(<AlertsPage />);
    await screen.findByText("คุณนัดบริการ");
    const button = searchButton();
    const row = button.parentElement as HTMLElement;
    const card = cardOf("คุณนัดบริการ");
    expect(row.className).not.toMatch(/\bhidden\b/);
    expect(card.closest(".hidden")).toBeNull();

    fireEvent.click(button);
    expect(panel().className).not.toMatch(/\bhidden\b/);
    expect(row.className).toMatch(/\bhidden\b/);
    expect(row.classList.contains("flex")).toBe(false);
    expect(card.closest(".hidden")).not.toBeNull();
    expect(button).toHaveAttribute("aria-expanded", "true");

    fireEvent.click(screen.getByRole("button", { name: "ซ่อนการค้นหา" }));
    expect(panel().className).toMatch(/\bhidden\b/);
    expect(row.className).not.toMatch(/\bhidden\b/);
    expect(card.closest(".hidden")).toBeNull();
    expect(button).toHaveAttribute("aria-expanded", "false");
  });

  it("the panel's own buttons (ซ่อนการค้นหา, ค้นหา, เลือกทั้งหมด) are the primary button", async () => {
    stubFetch(everyCard());
    render(<AlertsPage />);
    await screen.findByText("คุณนัดบริการ");
    fireEvent.click(searchButton());
    const hide = screen.getByRole("button", { name: "ซ่อนการค้นหา" });
    const search = within(panel()).getByRole("button", { name: "ค้นหา" });
    for (const el of [hide, search]) expect(hasClasses(el, PRIMARY_BUTTON)).toBe(true);
    expect(panel().innerHTML).not.toMatch(/bg-indigo-600/);
  });
});

// ── 6. The bottom strip and the bell ──────────────────────────────────────────
describe("/crm/alerts — the สิ่งที่ต้องทำ strip at the bottom", () => {
  const stripLink = () => screen.getByRole("link", { name: /ไปที่หน้าสิ่งที่ต้องทำ/ });

  it("sits inside the page box, as wide as the cards", async () => {
    stubFetch(everyCard());
    render(<AlertsPage />);
    await screen.findByText("คุณนัดบริการ");
    const link = stripLink();
    expect(link).toHaveAttribute("href", "/crm/tasks");
    const box = link.closest(".max-w-7xl") as HTMLElement;
    expect(box).not.toBeNull();
    expect(hasClasses(box, "max-w-7xl mx-auto px-4 sm:px-6")).toBe(true);
    // the same box the cards are in, not the header's
    expect(box.contains(feedOf())).toBe(true);
    expect(box.contains(screen.getByRole("heading", { level: 1 }))).toBe(false);
  });

  it("is a white card with a gray border, no dashed amber frame; its pill is primary with the navy count", async () => {
    stubFetch(everyCard());
    render(<AlertsPage />);
    await screen.findByText("คุณนัดบริการ");
    const link = stripLink();
    expect(hasClasses(link, "bg-white border border-gray-200 rounded-2xl")).toBe(true);
    expect(link.className).not.toMatch(/dashed|amber/);
    const pill = within(link).getByText("ไปที่หน้าสิ่งที่ต้องทำ");
    expect(hasClasses(pill, PRIMARY_BUTTON)).toBe(true);
    expect(hasClasses(within(pill).getByText("4"), "bg-[var(--brand-navy)] text-white")).toBe(true);
    // no amber anywhere inside it either
    expect(link.innerHTML).not.toMatch(/amber/);
  });

  it("keeps its words and shows no count when nothing is due", async () => {
    stubFetch(alertsPayload({ upcomingSchedules: [visit()], dueTaskCount: 0 }));
    render(<AlertsPage />);
    await screen.findByText("คุณนัดบริการ");
    const link = stripLink();
    expect(within(link).getByText("สิ่งที่ต้องทำ")).toBeInTheDocument();
    expect(within(link).getByText("ไปที่หน้าสิ่งที่ต้องทำ")).toBeInTheDocument();
    expect(within(link).queryByText("0")).not.toBeInTheDocument();
  });

  it("the page leaves room for the bell at the bottom left (pb-32 on the root)", async () => {
    stubFetch(everyCard());
    const { container } = render(<AlertsPage />);
    await screen.findByText("คุณนัดบริการ");
    expect((container.firstElementChild as HTMLElement).className).toContain("pb-32");
  });
});
