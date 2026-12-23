/**
 * /crm/alerts — the feed is split into groups by urgency (เลยกำหนด / วันนี้ /
 * ภายใน 7 วัน / ภายหลัง), each a one-column list of compact ROWS (it was one
 * mixed grid of tall cards: 23 alerts made a phone page 6,500 px long); and the
 * tab strip, which scrolls sideways on a phone, says so (a fade at the right
 * edge) and keeps the chosen tab in view.
 */
import { render, screen, within, fireEvent } from "@testing-library/react";
import type { AnchorHTMLAttributes, ReactNode } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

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
import { ALERT_GROUP_ORDER } from "@/app/lib/alertGroups";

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
  calibrationDate: "2025-10-12",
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
  companyName: "บ.โทร",
  scheduledDate: "2026-10-12",
  notes: "โน้ตนัดโทร",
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
  invoiceRef: "INV-9",
  receiptRef: "",
  salespersonName: "ฟอร์ด",
  ...over,
});
const bill = (over: Record<string, unknown> = {}) => ({
  id: "d3",
  docNo: "INV2026100001",
  buyerName: "บริษัท บิล จำกัด",
  companyId: "co1",
  billingDate: "2026-10-10",
  owedSatang: 100000,
  ...over,
});

/**
 * One payload that puts something in every group. Today is 7 Oct 2026.
 *   เลยกำหนด     บริการเลย (overdue visit), คุณเอกสารค้าง, บิลเลย (bill day passed)
 *   วันนี้        โทรวันนี้
 *   ภายใน 7 วัน  บริการสามวัน (3 days), บริการเจ็ดวัน (7), ประกันห้าวัน (5 left),
 *                สอบเทียบห้าวัน (5 left), บิลสามวัน (3)
 *   ภายหลัง      บริการแปดวัน (8), โทรอีกนาน (30), คุณข้อมูลขาด
 */
const everyGroup = () =>
  alertsPayload({
    upcomingSchedules: [
      visit({ id: "v1", customerName: "บริการเลย", scheduledDate: "2026-10-03", overdue: true }),
      visit({ id: "v2", customerName: "บริการสามวัน", scheduledDate: "2026-10-10" }),
      visit({ id: "v3", customerName: "บริการเจ็ดวัน", scheduledDate: "2026-10-14" }),
      visit({ id: "v4", customerName: "บริการแปดวัน", scheduledDate: "2026-10-15" }),
    ],
    customerCallFollowUps: [
      call({ id: "c1", customerName: "โทรวันนี้", scheduledDate: "2026-10-07" }),
      call({ id: "c2", customerName: "โทรอีกนาน", scheduledDate: "2026-11-06" }),
    ],
    customerCallFollowUpsTotal: 2,
    expiringWarranties: [warranty({ customerName: "ประกันห้าวัน", warrantyEndDate: "2026-10-12" })],
    nearingCalibration: [calibration({ customerName: "สอบเทียบห้าวัน", calibrationDate: "2025-10-12" })],
    nearingCalibrationTotal: 1,
    incompleteEquipments: [incomplete()],
    incompleteEquipmentsTotal: 1,
    missingDocuments: [missingDoc()],
    billingDue: [
      bill({ id: "b1", docNo: "INV-LATE", buyerName: "บิลเลย", billingDate: "2026-10-03" }),
      bill({ id: "b2", docNo: "INV-WEEK", buyerName: "บิลสามวัน", billingDate: "2026-10-10" }),
    ],
    billingDueTotal: 2,
    dueTaskCount: 2,
  });

const sectionOf = (group: string) => screen.getByTestId(`alert-group-${group}`);
const headingOf = (group: string) => within(sectionOf(group)).getByRole("heading", { level: 3 });
const namesIn = (group: string) =>
  within(sectionOf(group))
    .getAllByRole("heading", { level: 4 })
    .map((h) => h.textContent);
const rowOf = (name: string) => screen.getByText(name).closest(".group") as HTMLElement;
const hasClasses = (el: Element, wanted: string) => wanted.split(" ").every((c) => el.classList.contains(c));

// ── 1. The groups ─────────────────────────────────────────────────────────────
describe("/crm/alerts — the feed is grouped by urgency", () => {
  it("the headings come in the order เลยกำหนด → วันนี้ → ภายใน 7 วัน → ภายหลัง", async () => {
    stubFetch(everyGroup());
    render(<AlertsPage />);
    await screen.findByText("บริการเลย");
    const ids = screen.getAllByTestId(/^alert-group-/).map((el) => el.getAttribute("data-testid"));
    expect(ids).toEqual(ALERT_GROUP_ORDER.map((g) => `alert-group-${g}`));
    const words = ALERT_GROUP_ORDER.map((g) => headingOf(g).textContent);
    expect(words[0]).toContain("เลยกำหนด");
    expect(words[1]).toContain("วันนี้");
    expect(words[2]).toContain("ภายใน 7 วัน");
    expect(words[3]).toContain("ภายหลัง");
  });

  it("each heading is an h3 with the right count beside its words", async () => {
    stubFetch(everyGroup());
    render(<AlertsPage />);
    await screen.findByText("บริการเลย");
    const expected: [string, string, string][] = [
      ["late", "เลยกำหนด", "3"],
      ["today", "วันนี้", "1"],
      ["week", "ภายใน 7 วัน", "5"],
      ["later", "ภายหลัง", "3"],
    ];
    for (const [group, words, count] of expected) {
      const heading = headingOf(group);
      expect(heading.tagName).toBe("H3");
      expect(within(heading).getByText(words)).toBeInTheDocument();
      expect(within(heading).getByText(count)).toBeInTheDocument();
    }
  });

  it("an overdue visit is under เลยกำหนด, a call today under วันนี้, a warranty ending in 5 days under ภายใน 7 วัน, an incomplete machine under ภายหลัง", async () => {
    stubFetch(everyGroup());
    render(<AlertsPage />);
    await screen.findByText("บริการเลย");
    expect(within(sectionOf("late")).getByText("บริการเลย")).toBeInTheDocument();
    expect(within(sectionOf("today")).getByText("โทรวันนี้")).toBeInTheDocument();
    expect(within(sectionOf("week")).getByText("ประกันห้าวัน")).toBeInTheDocument();
    expect(within(sectionOf("later")).getByText("คุณข้อมูลขาด")).toBeInTheDocument();
  });

  it("every row is in exactly the group its date says", async () => {
    stubFetch(everyGroup());
    render(<AlertsPage />);
    await screen.findByText("บริการเลย");
    expect(namesIn("late")).toEqual(["บริการเลย", "คุณเอกสารค้าง", "บิลเลย"]);
    expect(namesIn("today")).toEqual(["โทรวันนี้"]);
    expect(namesIn("week")).toEqual(
      expect.arrayContaining(["บริการสามวัน", "บริการเจ็ดวัน", "ประกันห้าวัน", "สอบเทียบห้าวัน", "บิลสามวัน"])
    );
    expect(namesIn("week")).toHaveLength(5);
    expect(namesIn("later")).toEqual(
      expect.arrayContaining(["บริการแปดวัน", "โทรอีกนาน", "คุณข้อมูลขาด"])
    );
    expect(namesIn("later")).toHaveLength(3);
  });

  it("7 days ahead is still ภายใน 7 วัน, 8 days ahead is ภายหลัง", async () => {
    stubFetch(everyGroup());
    render(<AlertsPage />);
    await screen.findByText("บริการเลย");
    expect(within(sectionOf("week")).getByText("บริการเจ็ดวัน")).toBeInTheDocument();
    expect(within(sectionOf("later")).getByText("บริการแปดวัน")).toBeInTheDocument();
    expect(within(sectionOf("week")).queryByText("บริการแปดวัน")).not.toBeInTheDocument();
  });

  it("a warranty that has ended is เลยกำหนด; one ending today is วันนี้; no end date is ภายหลัง", async () => {
    stubFetch(
      alertsPayload({
        expiringWarranties: [
          warranty({ id: "w1", customerName: "ประกันหมดแล้ว", warrantyEndDate: "2026-10-04" }),
          warranty({ id: "w2", customerName: "ประกันหมดวันนี้", warrantyEndDate: "2026-10-07" }),
          warranty({ id: "w3", customerName: "ประกันไม่มีวัน", warrantyEndDate: null }),
        ],
      })
    );
    render(<AlertsPage />);
    await screen.findByText("ประกันหมดแล้ว");
    expect(namesIn("late")).toEqual(["ประกันหมดแล้ว"]);
    expect(namesIn("today")).toEqual(["ประกันหมดวันนี้"]);
    expect(namesIn("later")).toEqual(["ประกันไม่มีวัน"]);
  });

  it("a group with nothing in it has no heading at all", async () => {
    stubFetch(
      alertsPayload({
        upcomingSchedules: [visit({ customerName: "บริการเลย", scheduledDate: "2026-10-03", overdue: true })],
        incompleteEquipments: [incomplete()],
        incompleteEquipmentsTotal: 1,
      })
    );
    render(<AlertsPage />);
    await screen.findByText("บริการเลย");
    expect(screen.getAllByTestId(/^alert-group-/).map((el) => el.getAttribute("data-testid"))).toEqual([
      "alert-group-late",
      "alert-group-later",
    ]);
    expect(screen.queryByTestId("alert-group-today")).not.toBeInTheDocument();
    expect(screen.queryByTestId("alert-group-week")).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { level: 3, name: /ภายใน 7 วัน/ })).not.toBeInTheDocument();
  });

  it("inside a group the urgency order is kept (overdue visit, then the missing document, then the late bill)", async () => {
    stubFetch(everyGroup());
    render(<AlertsPage />);
    await screen.findByText("บริการเลย");
    expect(namesIn("late")).toEqual(["บริการเลย", "คุณเอกสารค้าง", "บิลเลย"]);
  });

  it("a tab narrows the feed and its groups follow it", async () => {
    stubFetch(everyGroup());
    render(<AlertsPage />);
    await screen.findByText("บริการเลย");
    fireEvent.click(screen.getByRole("button", { name: /^วางบิล/ }));
    expect(screen.getAllByTestId(/^alert-group-/).map((el) => el.getAttribute("data-testid"))).toEqual([
      "alert-group-late",
      "alert-group-week",
    ]);
    expect(namesIn("late")).toEqual(["บิลเลย"]);
    expect(namesIn("week")).toEqual(["บิลสามวัน"]);
    expect(within(headingOf("late")).getByText("1")).toBeInTheDocument();
  });

  it("the group dots are red for เลยกำหนด, amber for วันนี้ and gray for the rest — no new colour", async () => {
    stubFetch(everyGroup());
    render(<AlertsPage />);
    await screen.findByText("บริการเลย");
    const dot = (group: string) => headingOf(group).querySelector("[aria-hidden='true']") as HTMLElement;
    expect(dot("late").className).toContain("bg-red-500");
    expect(dot("today").className).toContain("bg-amber-400");
    expect(dot("week").className).toMatch(/bg-gray-/);
    expect(dot("later").className).toMatch(/bg-gray-/);
  });

  it("the empty state, the failed-load states and the hidden-count notes are as they were", async () => {
    stubFetch(alertsPayload());
    const { unmount } = render(<AlertsPage />);
    expect(await screen.findByText("ไม่มีแจ้งเตือน")).toBeInTheDocument();
    expect(screen.queryAllByTestId(/^alert-group-/)).toHaveLength(0);
    unmount();

    stubFetch(
      alertsPayload({
        incompleteEquipments: [incomplete()],
        incompleteEquipmentsTotal: 130,
      })
    );
    render(<AlertsPage />);
    expect(await screen.findByText(/และอีก 129 รายการที่ข้อมูลไม่ครบ/)).toBeInTheDocument();
  });
});

// ── 2. Rows, not cards ────────────────────────────────────────────────────────
describe("/crm/alerts — each alert is a compact row in a one-column list", () => {
  it("the feed is no longer a grid of columns; every group is a <ul> of <li> rows", async () => {
    stubFetch(everyGroup());
    render(<AlertsPage />);
    await screen.findByText("บริการเลย");
    const feed = screen.getByTestId("alert-feed");
    // (a ROW lays itself out as a small grid on a phone — that is inside the row;
    // what is gone is the grid that put several cards side by side)
    expect(feed.querySelector("[class*='md:grid-cols'], [class*='xl:grid-cols'], [class*='lg:grid-cols']")).toBeNull();
    expect(feed.className).not.toMatch(/\bgrid\b/);
    for (const group of ALERT_GROUP_ORDER) {
      expect(sectionOf(group).className).not.toMatch(/\bgrid\b/);
      const list = within(sectionOf(group)).getByRole("list");
      expect(list.tagName).toBe("UL");
      expect(list.className).not.toMatch(/\bgrid\b/);
      expect(hasClasses(list, "flex flex-col gap-2")).toBe(true);
      for (const row of within(list).getAllByRole("listitem")) expect(row.parentElement).toBe(list);
    }
    // 12 alerts in the payload = 12 rows, one <li> each
    expect(within(feed).getAllByRole("listitem")).toHaveLength(12);
  });

  it("a row is a clickable rounded box with the tone bar, with no tall padding and no mt-auto", async () => {
    stubFetch(everyGroup());
    render(<AlertsPage />);
    await screen.findByText("บริการเลย");
    const row = rowOf("บริการเลย");
    expect(row.tagName).toBe("LI");
    expect(hasClasses(row, "rounded-2xl border cursor-pointer relative overflow-hidden")).toBe(true);
    expect(row.querySelector(".w-1.h-full")).not.toBeNull();
    expect(row.className).not.toMatch(/\bp-5\b/);
    expect(row.innerHTML).not.toContain("mt-auto");
    expect(row.getAttribute("role")).toBeNull();
    for (const group of ALERT_GROUP_ORDER) {
      for (const li of within(sectionOf(group)).getAllByRole("listitem")) {
        expect(li.innerHTML).not.toContain("mt-auto");
        expect(li.className).not.toMatch(/\bp-5\b/);
      }
    }
  });

  it("the name is still the h4 button, and the facts under it are ONE grey clipped line", async () => {
    stubFetch(everyGroup());
    render(<AlertsPage />);
    await screen.findByText("บริการเลย");
    const row = rowOf("บริการเลย");
    const h4 = within(row).getByRole("heading", { level: 4 });
    expect(within(h4).getByRole("button", { name: "บริการเลย" })).toBeInTheDocument();
    const sub = within(row).getByText("เครื่องชั่ง").closest("p") as HTMLElement;
    expect(sub.className).toContain("text-gray-500");
    expect(sub.className).toContain("line-clamp-1");
    expect(sub.className).toContain("min-w-0");
  });

  it("the row still has every button, and the row itself opens the details window", async () => {
    stubFetch(everyGroup());
    render(<AlertsPage />);
    await screen.findByText("บริการเลย");
    const row = rowOf("บริการเลย");
    expect(within(row).getByRole("button", { name: "แก้ไข" })).toBeInTheDocument();
    expect(within(row).getByRole("button", { name: "เสร็จแล้ว" })).toBeInTheDocument();
    expect(within(row).getByRole("button", { name: "เลื่อนแจ้งเตือน" })).toBeInTheDocument();
    fireEvent.click(row);
    expect(await screen.findByText("รายละเอียดแจ้งเตือน")).toBeInTheDocument();
  });

  it("เสร็จแล้ว and เลื่อน work on their own — they do not also open the details window", async () => {
    stubFetch(everyGroup());
    render(<AlertsPage />);
    await screen.findByText("บริการเลย");
    const row = rowOf("บริการเลย");
    fireEvent.click(within(row).getByRole("button", { name: "เสร็จแล้ว" }));
    expect(await screen.findByText("✅ บันทึกผลการดำเนินงาน")).toBeInTheDocument();
    expect(screen.queryByText("รายละเอียดแจ้งเตือน")).not.toBeInTheDocument();

    fireEvent.click(within(row).getByRole("button", { name: "เลื่อนแจ้งเตือน" }));
    expect(await screen.findByRole("heading", { name: /เลื่อนการแจ้งเตือน/ })).toBeInTheDocument();
    expect(screen.queryByText("รายละเอียดแจ้งเตือน")).not.toBeInTheDocument();
  });

  it("the buttons keep their size on a row (nowrap, px-2.5) and fill the width only on a phone", async () => {
    stubFetch(everyGroup());
    render(<AlertsPage />);
    await screen.findByText("บริการเลย");
    const row = rowOf("บริการเลย");
    const edit = within(row).getByRole("button", { name: "แก้ไข" });
    const done = within(row).getByRole("button", { name: "เสร็จแล้ว" });
    for (const b of [edit, done]) {
      expect(hasClasses(b, "whitespace-nowrap px-2.5 max-md:flex-1")).toBe(true);
      expect(b.classList.contains("flex-1")).toBe(false);
    }
    // the buttons sit together in one row of actions, a direct child of the row
    expect(edit.parentElement).toBe(done.parentElement);
    expect(edit.parentElement?.parentElement).toBe(row);
  });

  it("the bill row keeps its test id, its links, its amount and its click to the invoice", async () => {
    stubFetch(alertsPayload({ billingDue: [bill()], billingDueTotal: 1 }));
    render(<AlertsPage />);
    const link = await screen.findByRole("link", { name: "บริษัท บิล จำกัด" });
    const row = link.closest("[data-testid='billing-due-card']") as HTMLElement;
    expect(row).not.toBeNull();
    expect(row.tagName).toBe("LI");
    expect(link).toHaveAttribute("href", "/accounting/invoices/d3");
    expect(link.closest("h4")).not.toBeNull();
    expect(within(row).getByRole("link", { name: "ออกใบวางบิล" })).toHaveAttribute(
      "href",
      `/accounting/billing-notes/new?companyId=co1&buyerName=${encodeURIComponent("บริษัท บิล จำกัด")}`
    );
    expect(row.textContent).toContain("1,000.00");
    expect(row.textContent).toContain("INV2026100001");
    fireEvent.click(link);
    expect(pushMock).not.toHaveBeenCalled();
    fireEvent.click(row);
    expect(pushMock).toHaveBeenCalledWith("/accounting/invoices/d3");
  });
});

// ── 3. Nothing a card said is lost ────────────────────────────────────────────
describe("/crm/alerts — a row still says everything its card said", () => {
  it("visit: type, date with (เลยกำหนด), customer, product", async () => {
    stubFetch(everyGroup());
    render(<AlertsPage />);
    await screen.findByText("บริการเลย");
    const text = rowOf("บริการเลย").textContent ?? "";
    expect(text).toContain("🔧 เข้าบริการ");
    expect(text).toContain("3 ต.ค. 2026");
    expect(text).toContain("(เลยกำหนด)");
    expect(text).toContain("เครื่องชั่ง");
  });

  it("call: company, วันที่นัด, the days marker and the note", async () => {
    stubFetch(
      alertsPayload({
        customerCallFollowUps: [call({ customerName: "โทรเลย", scheduledDate: "2026-10-05", overdue: true })],
        customerCallFollowUpsTotal: 1,
      })
    );
    render(<AlertsPage />);
    await screen.findByText("โทรเลย");
    const text = rowOf("โทรเลย").textContent ?? "";
    expect(text).toContain("📞 นัดโทรลูกค้า");
    expect(text).toContain("บ.โทร");
    expect(text).toContain("วันที่นัด: 5 ต.ค. 2026");
    expect(text).toContain("เลยกำหนด 2 วัน");
    expect(text).toContain("โน้ตนัดโทร");
  });

  it("call without a note says ไม่มีโน้ต", async () => {
    stubFetch(
      alertsPayload({
        customerCallFollowUps: [call({ notes: "" })],
        customerCallFollowUpsTotal: 1,
      })
    );
    render(<AlertsPage />);
    await screen.findByText("คุณนัดโทร");
    expect(rowOf("คุณนัดโทร").textContent).toContain("ไม่มีโน้ต");
  });

  it("warranty and calibration: chip, days text and S/N", async () => {
    stubFetch(everyGroup());
    render(<AlertsPage />);
    await screen.findByText("บริการเลย");
    const w = rowOf("ประกันห้าวัน").textContent ?? "";
    expect(w).toContain("ประกันใกล้หมด");
    expect(w).toContain("เหลือ 5 วัน");
    expect(w).toContain("S/N: SN-W");
    const k = rowOf("สอบเทียบห้าวัน").textContent ?? "";
    expect(k).toContain("ใกล้ถึงกำหนดสอบเทียบ");
    expect(k).toContain("เหลือ 5 วัน");
    expect(k).toContain("S/N: SN-K");
  });

  it("incomplete: the N/M badge, S/N, the missing fields, where it came from and when", async () => {
    stubFetch(
      alertsPayload({
        incompleteEquipments: [
          incomplete({ id: "i1", customerName: "ข้อมูลขาดหนึ่ง", companyName: "บ.ขาด", quotationNumber: "QT-1" }),
          incomplete({ id: "i2", customerName: "ข้อมูลขาดสอง", serialNumber: "SN-2", warrantyStartDate: "2026-10-01" }),
        ],
        incompleteEquipmentsTotal: 2,
      })
    );
    render(<AlertsPage />);
    await screen.findByText("ข้อมูลขาดหนึ่ง");
    const one = rowOf("ข้อมูลขาดหนึ่ง").textContent ?? "";
    expect(one).toContain("⚠️ ข้อมูลไม่ครบ");
    expect(one).toContain("1/2 ในใบขายเดียวกัน");
    expect(one).toContain("บ.ขาด");
    expect(one).toContain("เครื่องพิมพ์");
    expect(one).toContain("S/N: — ยังไม่ได้ใส่");
    expect(one).toContain("ยังไม่ได้ใส่ Serial Number");
    expect(one).toContain("ยังไม่ได้ใส่วันเริ่มประกัน");
    expect(one).toContain("จากใบเสนอราคา QT-1");
    expect(one).toContain("บันทึกเมื่อ 1 ต.ค. 2026");
    expect(within(rowOf("ข้อมูลขาดหนึ่ง")).getByRole("button", { name: "ใส่ Serial Number" })).toBeInTheDocument();
    const two = rowOf("ข้อมูลขาดสอง").textContent ?? "";
    expect(two).toContain("2/2 ในใบขายเดียวกัน");
    expect(two).toContain("S/N: SN-2");
    expect(two).not.toContain("ยังไม่ได้ใส่วันเริ่มประกัน");
    expect(two).toContain("จากการบันทึกรายการขาย");
    expect(within(rowOf("ข้อมูลขาดสอง")).getByRole("button", { name: "เพิ่มข้อมูล" })).toBeInTheDocument();
  });

  it("bill: doc number, amount, the date, and how far the billing day is", async () => {
    stubFetch(everyGroup());
    render(<AlertsPage />);
    await screen.findByText("บริการเลย");
    const week = rowOf("บิลสามวัน").textContent ?? "";
    expect(week).toContain("INV-WEEK");
    expect(week).toContain("฿1,000.00");
    expect(week).toContain("10 ต.ค. 2026");
    expect(week).toContain("อีก 3 วันถึงวันวางบิล");
    const late = rowOf("บิลเลย").textContent ?? "";
    expect(late).toContain("เลยวันวางบิลมา 4 วัน");
  });

  it("missing document: both reasons", async () => {
    stubFetch(
      alertsPayload({
        missingDocuments: [missingDoc({ customerName: "ขาดทั้งสอง", deliveryRef: "", invoiceRef: "INV-1", receiptRef: "" })],
      })
    );
    render(<AlertsPage />);
    await screen.findByText("ขาดทั้งสอง");
    const text = rowOf("ขาดทั้งสอง").textContent ?? "";
    expect(text).toContain("เอกสารค้าง");
    expect(text).toContain("1 ก.ย. 2026");
    expect(text).toContain("ตู้อบ");
    expect(text).toContain("ขาดใบส่งสินค้า (เกิน 20 วัน)");
    expect(text).toContain("ขาดใบเสร็จ (เกิน 30 วัน)");
    expect(within(rowOf("ขาดทั้งสอง")).getByRole("button", { name: "ตามเอกสาร →" })).toBeInTheDocument();
  });

  it("the sub-line separator is decoration (aria-hidden), the facts are not", async () => {
    stubFetch(alertsPayload({ expiringWarranties: [warranty()] }));
    render(<AlertsPage />);
    await screen.findByText("คุณประกัน");
    const sub = within(rowOf("คุณประกัน")).getByText("เครื่องวัด").closest("p") as HTMLElement;
    const separators = sub.querySelectorAll("[aria-hidden='true']");
    expect(separators.length).toBeGreaterThan(0);
    for (const s of Array.from(separators)) expect(s.textContent?.trim()).toBe("·");
  });
});

// ── 4. The phone tab strip ────────────────────────────────────────────────────
describe("/crm/alerts — the tab strip on a phone", () => {
  const stripOf = () => screen.getByRole("button", { name: /^ทั้งหมด/ }).parentElement as HTMLElement;
  const original = Object.getOwnPropertyDescriptor(Element.prototype, "scrollIntoView");

  afterEach(() => {
    if (original) Object.defineProperty(Element.prototype, "scrollIntoView", original);
    else delete (Element.prototype as unknown as Record<string, unknown>).scrollIntoView;
  });

  it("has a soft fade on its right edge below sm only, and room at the end so the last tab clears it", async () => {
    stubFetch(everyGroup());
    render(<AlertsPage />);
    await screen.findByText("บริการเลย");
    const classes = Array.from(stripOf().classList);
    const masks = classes.filter((c) => c.includes("mask-image"));
    expect(masks.length).toBeGreaterThan(0);
    for (const c of masks) expect(c.startsWith("max-sm:")).toBe(true);
    expect(masks.some((c) => /^max-sm:\[mask-image:linear-gradient\(to_right,/.test(c))).toBe(true);
    expect(classes).toContain("max-sm:pr-8");
  });

  it("from sm up nothing changes: it still wraps, with no fade", async () => {
    stubFetch(everyGroup());
    render(<AlertsPage />);
    await screen.findByText("บริการเลย");
    const strip = stripOf();
    expect(hasClasses(strip, "sm:flex-wrap sm:overflow-visible overflow-x-auto no-scrollbar")).toBe(true);
    expect(Array.from(strip.classList).filter((c) => c.includes("mask") && !c.startsWith("max-sm:"))).toEqual([]);
  });

  it("scrolls the tab you pick into view (nearest, both axes)", async () => {
    const spy = vi.fn();
    Object.defineProperty(Element.prototype, "scrollIntoView", { configurable: true, writable: true, value: spy });
    stubFetch(everyGroup());
    render(<AlertsPage />);
    await screen.findByText("บริการเลย");
    spy.mockClear();
    const billing = screen.getByRole("button", { name: /^วางบิล/ });
    fireEvent.click(billing);
    expect(spy).toHaveBeenCalledWith({ block: "nearest", inline: "nearest" });
    expect(spy.mock.contexts.at(-1)).toBe(billing);
    spy.mockClear();
    const calls = screen.getByRole("button", { name: /^นัดโทรลูกค้า/ });
    fireEvent.click(calls);
    expect(spy.mock.contexts.at(-1)).toBe(calls);
  });

  it("does not break where scrollIntoView does not exist (jsdom)", async () => {
    expect((Element.prototype as unknown as Record<string, unknown>).scrollIntoView).toBeUndefined();
    stubFetch(everyGroup());
    render(<AlertsPage />);
    await screen.findByText("บริการเลย");
    expect(() => fireEvent.click(screen.getByRole("button", { name: /^วางบิล/ }))).not.toThrow();
    expect(screen.getByText("บิลเลย")).toBeInTheDocument();
  });
});
