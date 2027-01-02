/**
 * /crm/alerts — four fixes on the alert cards (the owner approved them):
 *  1. the days-left line reads "หมดมาแล้ว 3 วัน", never "เหลือ -3 วัน";
 *  2. the warranty / calibration buttons are always visible (a phone has no
 *     hover, so the snooze button there could never be reached);
 *  3. what is due TODAY is above the missing documents and expired warranties;
 *  4. every card can be opened with the keyboard — the customer name is a real
 *     button (a link for วางบิล), and the buttons inside say what they do.
 */
import { render, screen, within, fireEvent, waitFor } from "@testing-library/react";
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
// A plain anchor that never navigates: the real Link would start a router
// navigation jsdom cannot do. The click still reaches the caller's onClick, so
// "does the click also run the card's own action" stays testable.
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
  scheduledDate: "2026-10-10",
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
  billingDate: "2026-10-10",
  owedSatang: 100000,
  ...over,
});

/** The card a customer's name is printed on. */
const cardOf = (name: string) => screen.getByText(name).closest(".group") as HTMLElement;

describe("/crm/alerts — the days-left line on the warranty and calibration cards", () => {
  it("a warranty that ended reads หมดมาแล้ว N วัน, never เหลือ -N วัน", async () => {
    stubFetch(alertsPayload({ expiringWarranties: [warranty({ warrantyEndDate: "2026-10-04" })] }));
    render(<AlertsPage />);
    await screen.findByText("คุณประกัน");
    expect(screen.getByText("หมดมาแล้ว 3 วัน")).toBeInTheDocument();
    expect(screen.queryByText(/เหลือ -/)).not.toBeInTheDocument();
    expect(screen.queryByText(/เหลือ 0 วัน/)).not.toBeInTheDocument();
  });

  it("a warranty ending today reads หมดวันนี้", async () => {
    stubFetch(alertsPayload({ expiringWarranties: [warranty({ warrantyEndDate: "2026-10-07" })] }));
    render(<AlertsPage />);
    await screen.findByText("คุณประกัน");
    expect(screen.getByText("หมดวันนี้")).toBeInTheDocument();
    expect(screen.queryByText(/เหลือ 0 วัน/)).not.toBeInTheDocument();
  });

  it("a warranty with days left keeps เหลือ N วัน; with no end date it says so", async () => {
    stubFetch(
      alertsPayload({
        expiringWarranties: [
          warranty({ warrantyEndDate: "2026-10-27" }),
          warranty({ id: "eq-w2", customerName: "คุณไม่มีวันหมด", warrantyEndDate: null }),
        ],
      })
    );
    render(<AlertsPage />);
    await screen.findByText("คุณประกัน");
    expect(within(cardOf("คุณประกัน")).getByText("เหลือ 20 วัน")).toBeInTheDocument();
    expect(within(cardOf("คุณไม่มีวันหมด")).getByText("ไม่ระบุวันหมด")).toBeInTheDocument();
    expect(screen.queryByText(/เหลือ\s+วัน/)).not.toBeInTheDocument();
  });

  it("a calibration due today reads ครบกำหนดวันนี้, past due reads เลยมาแล้ว N วัน", async () => {
    stubFetch(
      alertsPayload({
        nearingCalibration: [
          calibration({ calibrationDate: "2025-10-07" }),
          calibration({ id: "eq-k2", customerName: "คุณสอบเทียบเลย", calibrationDate: "2025-10-02" }),
        ],
        nearingCalibrationTotal: 2,
      })
    );
    render(<AlertsPage />);
    await screen.findByText("คุณสอบเทียบ");
    expect(within(cardOf("คุณสอบเทียบ")).getByText("ครบกำหนดวันนี้")).toBeInTheDocument();
    expect(within(cardOf("คุณสอบเทียบเลย")).getByText("เลยมาแล้ว 5 วัน")).toBeInTheDocument();
    expect(screen.queryByText(/เลยมาแล้ว 0 วัน/)).not.toBeInTheDocument();
  });

  it("a calibration with days left keeps เหลือ N วัน; with no date it says so", async () => {
    stubFetch(
      alertsPayload({
        nearingCalibration: [
          calibration({ calibrationDate: "2025-10-27" }),
          calibration({ id: "eq-k3", customerName: "คุณไม่มีวันสอบเทียบ", calibrationDate: null }),
        ],
        nearingCalibrationTotal: 2,
      })
    );
    render(<AlertsPage />);
    await screen.findByText("คุณสอบเทียบ");
    expect(within(cardOf("คุณสอบเทียบ")).getByText("เหลือ 20 วัน")).toBeInTheDocument();
    expect(within(cardOf("คุณไม่มีวันสอบเทียบ")).getByText("ไม่ระบุวันครบกำหนด")).toBeInTheDocument();
    expect(screen.queryByText(/null/)).not.toBeInTheDocument();
  });

  it("keeps the colours: ended warranties and past-due calibrations stay red", async () => {
    stubFetch(
      alertsPayload({
        expiringWarranties: [warranty({ warrantyEndDate: "2026-10-04" })],
        nearingCalibration: [calibration({ calibrationDate: "2025-10-02" })],
        nearingCalibrationTotal: 1,
      })
    );
    render(<AlertsPage />);
    await screen.findByText("คุณประกัน");
    // The brand's red pill (text-red-700 on bg-red-50) — and 0 days is now amber,
    // not red: see alertsLooks.test.tsx.
    expect(screen.getByText("หมดมาแล้ว 3 วัน").className).toContain("text-red-700");
    expect(screen.getByText("เลยมาแล้ว 5 วัน").className).toContain("text-red-700");
    expect(screen.getByText(/หมดประกันแล้ว/)).toBeInTheDocument();
    expect(screen.getByText(/เลยกำหนดสอบเทียบ/)).toBeInTheDocument();
  });
});

describe("/crm/alerts — the buttons on the warranty and calibration cards are always visible", () => {
  it("the action row has no opacity-0 and no group-hover:opacity-100", async () => {
    stubFetch(
      alertsPayload({
        expiringWarranties: [warranty()],
        nearingCalibration: [calibration()],
        nearingCalibrationTotal: 1,
      })
    );
    render(<AlertsPage />);
    await screen.findByText("คุณประกัน");
    for (const name of ["คุณประกัน", "คุณสอบเทียบ"]) {
      const card = cardOf(name);
      expect(card.innerHTML).not.toMatch(/opacity-0/);
      expect(card.innerHTML).not.toMatch(/group-hover:opacity-100/);
      const row = within(card).getByRole("button", { name: "ดูรายละเอียด →" }).parentElement as HTMLElement;
      expect(row.className).not.toMatch(/opacity/);
      // The snooze button is in the same visible row.
      expect(within(row).getByRole("button", { name: "เลื่อนแจ้งเตือน" })).toBeInTheDocument();
    }
  });
});

describe("/crm/alerts — the most urgent is at the top (groups first, urgency inside a group)", () => {
  const nameOrder = () =>
    screen
      .getAllByRole("heading", { level: 4 })
      .map((h) => h.textContent)
      .filter((t) => ["โทรเลยกำหนด", "โทรวันนี้", "เอกสารค้างราย", "ประกันหมดแล้ว", "โทรอนาคต"].includes(t ?? ""));

  // The rows are grouped เลยกำหนด → วันนี้ → ภายใน 7 วัน → ภายหลัง, and inside a
  // group they keep sortAlertsByUrgency's order: so everything already late
  // (the overdue call, then the missing document, then the expired warranty)
  // comes before today's call, and the far-off call is last.
  it("late first (overdue call, missing document, expired warranty), then today's call, then the future call", async () => {
    stubFetch(
      alertsPayload({
        expiringWarranties: [warranty({ customerName: "ประกันหมดแล้ว", warrantyEndDate: "2026-10-04" })],
        missingDocuments: [missingDoc({ customerName: "เอกสารค้างราย" })],
        customerCallFollowUps: [
          call({ id: "call-future", customerName: "โทรอนาคต", scheduledDate: "2026-10-20" }),
          call({ id: "call-today", customerName: "โทรวันนี้", scheduledDate: "2026-10-07" }),
          call({ id: "call-od", customerName: "โทรเลยกำหนด", scheduledDate: "2026-10-05", overdue: true }),
        ],
        customerCallFollowUpsTotal: 3,
      })
    );
    render(<AlertsPage />);
    await screen.findByText("โทรวันนี้");
    expect(nameOrder()).toEqual(["โทรเลยกำหนด", "เอกสารค้างราย", "ประกันหมดแล้ว", "โทรวันนี้", "โทรอนาคต"]);
  });
});

describe("/crm/alerts — the service-visit card says when it is today", () => {
  it("today: (วันนี้) in amber, and not (เลยกำหนด)", async () => {
    stubFetch(
      alertsPayload({
        upcomingSchedules: [visit({ customerName: "นัดบริการวันนี้", scheduledDate: "2026-10-07" })],
      })
    );
    render(<AlertsPage />);
    await screen.findByText("นัดบริการวันนี้");
    const card = cardOf("นัดบริการวันนี้");
    expect(within(card).getByText("(วันนี้)").className).toContain("text-amber-700");
    expect(card.textContent).not.toContain("(เลยกำหนด)");
  });

  it("overdue: (เลยกำหนด) as before, and not (วันนี้)", async () => {
    stubFetch(
      alertsPayload({
        upcomingSchedules: [visit({ customerName: "นัดบริการเลย", scheduledDate: "2026-10-03", overdue: true })],
      })
    );
    render(<AlertsPage />);
    await screen.findByText("นัดบริการเลย");
    const card = cardOf("นัดบริการเลย");
    expect(card.textContent).toContain("(เลยกำหนด)");
    expect(card.textContent).not.toContain("(วันนี้)");
  });

  it("a later day shows neither", async () => {
    stubFetch(
      alertsPayload({
        upcomingSchedules: [visit({ customerName: "นัดบริการพรุ่งนี้", scheduledDate: "2026-10-09" })],
      })
    );
    render(<AlertsPage />);
    await screen.findByText("นัดบริการพรุ่งนี้");
    const card = cardOf("นัดบริการพรุ่งนี้");
    expect(card.textContent).not.toContain("(วันนี้)");
    expect(card.textContent).not.toContain("(เลยกำหนด)");
  });
});

describe("/crm/alerts — every card can be opened with the keyboard", () => {
  // One row per card type: what to put in the payload, the name printed on the
  // card, and (where there is one) the button inside it that only worked by
  // the click bubbling up to the card.
  const CASES: {
    type: string;
    name: string;
    payload: () => Record<string, unknown>;
    inner?: string;
  }[] = [
    { type: "schedule", name: "คุณนัดบริการ", payload: () => alertsPayload({ upcomingSchedules: [visit()] }) },
    {
      type: "customer_call",
      name: "คุณนัดโทร",
      payload: () => alertsPayload({ customerCallFollowUps: [call()], customerCallFollowUpsTotal: 1 }),
    },
    {
      type: "warranty",
      name: "คุณประกัน",
      payload: () => alertsPayload({ expiringWarranties: [warranty()] }),
      inner: "ดูรายละเอียด →",
    },
    {
      type: "calibration",
      name: "คุณสอบเทียบ",
      payload: () => alertsPayload({ nearingCalibration: [calibration()], nearingCalibrationTotal: 1 }),
      inner: "ดูรายละเอียด →",
    },
    {
      type: "incomplete",
      name: "คุณข้อมูลขาด",
      payload: () => alertsPayload({ incompleteEquipments: [incomplete()], incompleteEquipmentsTotal: 1 }),
      inner: "ใส่ Serial Number",
    },
    {
      type: "incomplete (has a serial)",
      name: "คุณข้อมูลขาด",
      payload: () =>
        alertsPayload({ incompleteEquipments: [incomplete({ serialNumber: "SN-1" })], incompleteEquipmentsTotal: 1 }),
      inner: "เพิ่มข้อมูล",
    },
    {
      type: "missing_doc",
      name: "คุณเอกสารค้าง",
      payload: () => alertsPayload({ missingDocuments: [missingDoc()] }),
      inner: "ตามเอกสาร →",
    },
  ];

  it.each(CASES)("$type: the customer name is a real button that opens the details window", async (c) => {
    stubFetch(c.payload());
    render(<AlertsPage />);
    const control = await screen.findByRole("button", { name: c.name });
    expect(control.tagName).toBe("BUTTON");
    expect(control).toHaveAttribute("type", "button");

    // It sits in the card's name line (the h4), so the look of the card holds.
    expect(control.closest("h4")).not.toBeNull();

    // It can take focus, and it is the first control Tab reaches in its card.
    control.focus();
    expect(document.activeElement).toBe(control);
    const card = control.closest(".group") as HTMLElement;
    for (const other of within(card).getAllByRole("button")) {
      if (other === control) continue;
      expect(control.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }

    // The card itself is not a button (no buttons inside a button).
    expect(card.getAttribute("role")).toBeNull();

    // Activating it opens the details window — and runs no other card action.
    fireEvent.click(control);
    expect(await screen.findByText("รายละเอียดแจ้งเตือน")).toBeInTheDocument();
    expect(pushMock).not.toHaveBeenCalled();
    expect(
      fetchMock.mock.calls.some(([u]) => /\/api\/admin\/equipments\/|\/api\/customers\//.test(String(u)))
    ).toBe(false);
    expect(screen.queryByRole("button", { name: "ยืนยัน" })).not.toBeInTheDocument();
  });

  it.each(CASES.filter((c) => c.inner))("$type: the inner '$inner' is a real button that opens the same window", async (c) => {
    stubFetch(c.payload());
    render(<AlertsPage />);
    const card = (await screen.findByText(c.name)).closest(".group") as HTMLElement;
    const inner = within(card).getByRole("button", { name: c.inner as string });
    expect(inner).toHaveAttribute("type", "button");
    fireEvent.click(inner);
    expect(await screen.findByText("รายละเอียดแจ้งเตือน")).toBeInTheDocument();
    expect(pushMock).not.toHaveBeenCalled();
  });

  it("the card itself still opens the details window for the mouse", async () => {
    stubFetch(alertsPayload({ upcomingSchedules: [visit()] }));
    render(<AlertsPage />);
    await screen.findByText("คุณนัดบริการ");
    fireEvent.click(cardOf("คุณนัดบริการ"));
    expect(await screen.findByText("รายละเอียดแจ้งเตือน")).toBeInTheDocument();
  });

  it("วางบิล: the buyer name is a link to the invoice, and following it does not push a second time", async () => {
    stubFetch(alertsPayload({ billingDue: [bill()], billingDueTotal: 1 }));
    render(<AlertsPage />);
    const link = await screen.findByRole("link", { name: "บริษัท บิล จำกัด" });
    expect(link).toHaveAttribute("href", "/accounting/invoices/d3");
    expect(link.closest("h4")).not.toBeNull();
    link.focus();
    expect(document.activeElement).toBe(link);

    const card = link.closest("[data-testid='billing-due-card']") as HTMLElement;
    expect(card.getAttribute("role")).toBeNull();

    // The link navigates by itself; the card's own push must not run as well.
    fireEvent.click(link);
    expect(pushMock).not.toHaveBeenCalled();

    // The mouse path of the card is untouched.
    fireEvent.click(card);
    expect(pushMock).toHaveBeenCalledWith("/accounting/invoices/d3");
  });

  it("วางบิล: the invoice id is encoded in the link, like the card's push", async () => {
    stubFetch(alertsPayload({ billingDue: [bill({ id: "d 3/x" })], billingDueTotal: 1 }));
    render(<AlertsPage />);
    const link = await screen.findByRole("link", { name: "บริษัท บิล จำกัด" });
    expect(link).toHaveAttribute("href", "/accounting/invoices/d%203%2Fx");
  });

  it("every snooze button has the accessible name เลื่อนแจ้งเตือน (and keeps its title)", async () => {
    stubFetch(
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
      })
    );
    render(<AlertsPage />);
    await screen.findByText("คุณนัดบริการ");
    await waitFor(() => expect(screen.getAllByRole("button", { name: "เลื่อนแจ้งเตือน" })).toHaveLength(7));
    for (const b of screen.getAllByRole("button", { name: "เลื่อนแจ้งเตือน" })) {
      expect(b).toHaveAttribute("title", "เลื่อนแจ้งเตือน");
    }
  });
});

// A snoozed call is not in the feed; without a word about it the owner thought
// it was gone.
describe("/crm/alerts — says how many customer calls are snoozed", () => {
  const line = (n: number) =>
    `⏱️ เลื่อนนัดโทรลูกค้าไว้ ${n} นัด — จะกลับมาแจ้งเมื่อถึงเวลาที่เลื่อน`;
  const anyLine = () => screen.queryByText(/เลื่อนนัดโทรลูกค้าไว้/);
  const tab = (label: string) => screen.getByRole("button", { name: new RegExp(`^${label}`) });

  it("under the list on ทั้งหมด and นัดโทรลูกค้า only, and the tab counts do not include it", async () => {
    stubFetch(
      alertsPayload({
        customerCallFollowUps: [call()],
        customerCallFollowUpsTotal: 1,
        customerCallSnoozedTotal: 2,
      })
    );
    render(<AlertsPage />);
    await screen.findByText("คุณนัดโทร");
    expect(screen.getByText(line(2))).toBeInTheDocument();
    expect(tab("ทั้งหมด").textContent).toBe("ทั้งหมด1");
    expect(tab("นัดโทรลูกค้า").textContent).toBe("นัดโทรลูกค้า1");
    fireEvent.click(tab("นัดโทรลูกค้า"));
    expect(screen.getByText(line(2))).toBeInTheDocument();
    fireEvent.click(tab("กำหนดการ"));
    expect(anyLine()).not.toBeInTheDocument();
  });

  it("shows under the empty box too, on both tabs", async () => {
    stubFetch(alertsPayload({ customerCallSnoozedTotal: 1 }));
    render(<AlertsPage />);
    await screen.findByText("ไม่มีแจ้งเตือน");
    expect(screen.getByText(line(1))).toBeInTheDocument();
    fireEvent.click(tab("นัดโทรลูกค้า"));
    expect(screen.getByText("ไม่มีแจ้งเตือน")).toBeInTheDocument();
    expect(screen.getByText(line(1))).toBeInTheDocument();
  });

  it.each([
    ["0", 0],
    ["missing (an older server)", undefined],
    ["null", null],
    ["not a number", "abc"],
    ["a string", "3"],
  ])("says nothing when the number is %s", async (_name, value) => {
    stubFetch(alertsPayload({ customerCallSnoozedTotal: value }));
    render(<AlertsPage />);
    await screen.findByText("ไม่มีแจ้งเตือน");
    expect(anyLine()).not.toBeInTheDocument();
  });

  it("says nothing when the calls category failed", async () => {
    stubFetch(alertsPayload({ customerCallFollowUps: undefined, customerCallSnoozedTotal: 2 }));
    render(<AlertsPage />);
    await screen.findByText(/โหลดรายการ “นัดโทรลูกค้า” ไม่สำเร็จ/);
    expect(anyLine()).not.toBeInTheDocument();
    fireEvent.click(tab("นัดโทรลูกค้า"));
    expect(anyLine()).not.toBeInTheDocument();
  });

  it("says nothing while loading or when the whole load failed", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: false, status: 500, json: async () => ({}) }) as unknown as Response)
    );
    render(<AlertsPage />);
    expect(anyLine()).not.toBeInTheDocument();
    await screen.findByText("โหลดข้อมูลแจ้งเตือนไม่สำเร็จ");
    expect(anyLine()).not.toBeInTheDocument();
  });
});

describe("ข้อมูลไม่ครบ — the customer's own machine with the warranty alert off", () => {
  it("does not say the warranty date is missing, on the card or in its details", async () => {
    stubFetch(
      alertsPayload({
        incompleteEquipments: [incomplete({ ownershipSource: "customer_owned", warrantyAlertEnabled: 0 })],
        incompleteEquipmentsTotal: 1,
      })
    );
    render(<AlertsPage />);
    const name = await screen.findByRole("button", { name: "คุณข้อมูลขาด" });
    expect(screen.getByText("ยังไม่ได้ใส่ Serial Number")).toBeInTheDocument();
    expect(screen.queryByText("ยังไม่ได้ใส่วันเริ่มประกัน")).toBeNull();
    fireEvent.click(name);
    expect(await screen.findByText(/ยังไม่ได้ใส่ Serial Number ของเครื่องนี้/)).toBeInTheDocument();
    expect(screen.queryByText(/ยังไม่ได้ใส่วันเริ่มประกัน/)).toBeNull();
  });
});
