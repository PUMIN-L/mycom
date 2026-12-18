/**
 * /accounting/commission — "กำไรลดไปเท่าไหร่" of a credit note, edited right on the month screen
 * (the owner, 2026-12-18; components CreditLossEditor + MonthView):
 *  • a credit note's delivery says how much profit it took — "กำไรลดลง 300.00", or, while blank,
 *    "กำไรลดลงเต็มจำนวน 1,000.00 (ยังไม่ได้กรอก)" in a muted colour (never an alarm);
 *  • the button "แก้กำไรที่ลด" is on a credit note only, and "แก้ต้นทุน" is still never on one;
 *  • one number box (blank = the full amount), the credit's amount in its hint, the problems under it, บันทึก off while
 *    there is one; "ใช้เต็มจำนวน" only when a figure is stored; one editor at a time; a refusal said in the editor;
 *  • a PO whose commission is already paid says what was paid stays.
 */
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/accounting/commission",
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({}),
}));
vi.mock("@/app/lib/xlsxExport", async (original) => ({ ...(await original<typeof import("@/app/lib/xlsxExport")>()), downloadExcel: vi.fn(async () => {}) }));

import CommissionPage from "@/app/accounting/commission/page";
import { DEFAULT_COMMISSION_RULES } from "@/app/lib/accounting/commission";

const row = (o: Record<string, unknown>) => ({
  customerPoNo: `PO-${o.id}`,
  buyerName: `ลูกค้า ${o.id}`,
  status: "issued",
  orderStatus: "complete",
  salesSatang: 0,
  costSatang: 0,
  costMissing: false,
  paidInFull: true,
  owedSatang: 0,
  slices: [],
  countedSatang: 0,
  ladderFromSatang: null,
  ladderToSatang: null,
  fordSatang: 0,
  torSatang: 0,
  companySatang: 0,
  profitSatang: null,
  ...o,
});
const MONTH = {
  month: "2026-11",
  rateSet: { id: null, effectiveMonth: "0000-00", rules: DEFAULT_COMMISSION_RULES },
  rows: [
    row({ id: "K", issueDate: "2026-11-03", kind: "ford", profitSatang: 7_900_000, countedSatang: 7_900_000, ladderFromSatang: 0, ladderToSatang: 7_900_000, fordSatang: 2_133_000, torSatang: 1_817_000, companySatang: 3_950_000, commissionStatus: "payable" }),
    row({ id: "L", issueDate: "2026-11-04", kind: "ford", profitSatang: 7_970_000, countedSatang: 7_970_000, ladderFromSatang: 7_900_000, ladderToSatang: 15_870_000, fordSatang: 2_000_000, torSatang: 1_000_000, companySatang: 3_985_000, commissionStatus: "payable" }),
    row({
      id: "P", issueDate: "2026-11-05", kind: "ford", profitSatang: 7_900_000, countedSatang: 7_900_000, ladderFromSatang: 15_870_000, ladderToSatang: 23_770_000,
      fordSatang: 2_133_000, torSatang: 1_817_000, companySatang: 3_950_000, commissionStatus: "paid",
      payout: { id: "pay1", paidDate: "2026-11-24", fordSatang: 2_133_000, torSatang: 1_817_000, companySatang: 3_950_000 },
      differenceFordSatang: 0, differenceTorSatang: 0, paidButNot: null,
    }),
  ],
  totals: {
    ford: { totalSatang: 6_266_000, paidSatang: 2_133_000, payableSatang: 4_133_000, waitingSatang: 0, differenceSatang: 0 },
    tor: { totalSatang: 4_634_000, paidSatang: 1_817_000, payableSatang: 2_817_000, waitingSatang: 0, differenceSatang: 0 },
    companySatang: 11_885_000,
    profitSatang: 23_770_000,
    unassigned: 0,
    costMissing: 0,
  },
  invoicesWithoutPo: 0,
};

/** One PO's deliveries: an ordinary one (ex VAT 100,000, cost 20,000) and a credit note of 1,000.00 with the loss as given. */
const costsOf = (poId: string, loss: number | null, extra: Record<string, unknown> = {}) => {
  const credit = {
    saleId: `${poId.toLowerCase()}2`, saleDate: "2026-11-15", invoiceRef: `CN-${poId}`, credit: true, debit: false, salesSatang: -100_000,
    costSatang: loss === null ? 0 : -100_000 + loss, profitSatang: loss === null ? -100_000 : -loss, costMissing: false, storedCostSatang: 0,
    creditLossSatang: loss, items: [{ id: `${poId}-i2`, productName: "ตุ้มน้ำหนัก", qty: 0, costSatang: 0 }], costs: [], ...extra,
  };
  return {
    poId,
    customerPoNo: `PO-${poId}`,
    deliveries: [
      {
        saleId: `${poId.toLowerCase()}1`, saleDate: "2026-11-10", invoiceRef: `INV-${poId}`, credit: false, debit: false, salesSatang: 10_000_000, costSatang: 2_000_000, profitSatang: 8_000_000,
        costMissing: false, storedCostSatang: 2_000_000, creditLossSatang: null,
        items: [{ id: `${poId}-i1`, productName: "เครื่องชั่ง", qty: 1, costSatang: 2_000_000 }], costs: [],
      },
      credit,
    ],
    totals: { salesSatang: 9_900_000, costSatang: 2_000_000 + credit.costSatang, profitSatang: 9_900_000 - 2_000_000 - credit.costSatang, notCountedSatang: 0, waitingCostSalesSatang: 0 },
  };
};
let COSTS: Record<string, ReturnType<typeof costsOf>>;
/** K after a loss of 300.00 was saved on its credit note. */
const SAVED_K = costsOf("K", 30_000);

const json = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body, headers: new Headers() });
let override: ((path: string, init?: RequestInit) => unknown) | null;
let fetchMock: ReturnType<typeof vi.fn>;
const calls = (path: string, method = "GET") =>
  fetchMock.mock.calls.filter(([u, i]) => new URL(String(u), "http://localhost").pathname === path && ((i as RequestInit | undefined)?.method ?? "GET") === method);
const bodyOf = (path: string, method: string, n = 0) => JSON.parse(String((calls(path, method)[n][1] as RequestInit).body));
const lossPath = (id: string) => `/api/accounting/commission/orders/${id}/credit-loss`;

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-25T03:00:00Z"));
  override = null;
  COSTS = { K: costsOf("K", null), L: costsOf("L", 30_000), P: costsOf("P", null) };
  fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), "http://localhost");
    const custom = override?.(url.pathname, init);
    if (custom !== undefined) return custom;
    const method = init?.method ?? "GET";
    const costs = /^\/api\/accounting\/commission\/orders\/([^/]+)\/costs$/.exec(url.pathname);
    if (method === "GET" && costs) return json(COSTS[costs[1]]);
    const loss = /^\/api\/accounting\/commission\/orders\/([^/]+)\/credit-loss$/.exec(url.pathname);
    if (method === "PUT" && loss) return json(loss[1] === "K" ? SAVED_K : COSTS[loss[1]]);
    if (method === "GET" && url.pathname === "/api/accounting/commission") return json({ ...MONTH, month: url.searchParams.get("month") });
    if (method === "GET" && url.pathname === "/api/accounting/status") return json({ twoFactorEnabled: true, username: "admin" });
    return json({});
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const poRow = (id: string) => screen.getByTestId(`po-row-${id}`);
/** The page as it opens, and PO `id`'s costs open. */
async function opened(id: string) {
  render(<CommissionPage />);
  await screen.findByTestId("po-row-K");
  fireEvent.click(within(poRow(id)).getByRole("button", { name: "ดูต้นทุน" }));
  return screen.findByTestId(`costs-${id}`);
}
/** …and the editor of the credit note of PO `id` open. */
async function editing(id: string) {
  const panel = await opened(id);
  fireEvent.click(within(within(panel).getByTestId(`delivery-${id.toLowerCase()}2`)).getByRole("button", { name: "แก้กำไรที่ลด" }));
  return { panel, editor: screen.getByRole("region", { name: "แก้กำไรที่ลด ใบลดหนี้" }) };
}
const box = (editor: HTMLElement) => within(editor).getByLabelText("กำไรลดไปเท่าไหร่ (บาท ไม่รวม VAT)");

describe("a credit note's delivery on the commission screen", () => {
  it("blank: says the whole credit comes off the profit, still to be typed — in a muted colour, not an alarm", async () => {
    const panel = await opened("K");
    const credit = within(panel).getByTestId("delivery-k2");
    const line = within(credit).getByText("กำไรลดลงเต็มจำนวน 1,000.00 (ยังไม่ได้กรอก)");
    expect(line.className).toMatch(/text-gray-/);
    expect(line.className).not.toMatch(/red|amber|orange|yellow/);
    expect(line).not.toHaveAttribute("role", "alert");
    // Under the delivery's title.
    expect(credit.firstElementChild).toHaveTextContent("ใบลดหนี้ · CN-K");
    expect(within(credit).queryByText(/^กำไรลดลง [\d,]+\.\d\d$/)).not.toBeInTheDocument();
  });

  it("a figure typed: says how much profit it took", async () => {
    const panel = await opened("L");
    const credit = within(panel).getByTestId("delivery-l2");
    expect(within(credit).getByText("กำไรลดลง 300.00")).toBeInTheDocument();
    expect(credit).not.toHaveTextContent("ยังไม่ได้กรอก");
  });

  it("a loss of 0.00 is a figure too, not a blank", async () => {
    COSTS.L = costsOf("L", 0);
    const panel = await opened("L");
    expect(within(within(panel).getByTestId("delivery-l2")).getByText("กำไรลดลง 0.00")).toBeInTheDocument();
  });

  it("an ordinary delivery says nothing of it", async () => {
    const panel = await opened("K");
    expect(within(within(panel).getByTestId("delivery-k1")).queryByText(/กำไรลดลง/)).not.toBeInTheDocument();
  });

  it("the totals line is the profit the commission counts — the loss, not the full credit", async () => {
    const panel = await opened("L");
    expect(panel).toHaveTextContent("ยอดขาย 99,000.00 − ต้นทุน 19,300.00 = กำไร 79,700.00");
  });

  it("an answer that does not carry the field at all (an older one) reads as blank", async () => {
    const old = costsOf("K", null);
    delete (old.deliveries[1] as Record<string, unknown>).creditLossSatang;
    COSTS.K = old;
    const panel = await opened("K");
    expect(within(panel).getByText("กำไรลดลงเต็มจำนวน 1,000.00 (ยังไม่ได้กรอก)")).toBeInTheDocument();
  });
});

describe("the buttons", () => {
  it("แก้กำไรที่ลด on a credit note only — and แก้ต้นทุน still never on one", async () => {
    const panel = await opened("K");
    const delivery = within(panel).getByTestId("delivery-k1");
    const credit = within(panel).getByTestId("delivery-k2");
    expect(within(delivery).getByRole("button", { name: "แก้ต้นทุน" })).toBeInTheDocument();
    expect(within(delivery).queryByRole("button", { name: "แก้กำไรที่ลด" })).not.toBeInTheDocument();
    expect(within(credit).getByRole("button", { name: "แก้กำไรที่ลด" })).toBeInTheDocument();
    expect(within(credit).queryByRole("button", { name: "แก้ต้นทุน" })).not.toBeInTheDocument();
    expect(within(panel).getAllByRole("button", { name: "แก้กำไรที่ลด" })).toHaveLength(1);
  });

  it("one editor at a time: opening the credit note's closes the cost editor, and the other way round", async () => {
    const panel = await opened("K");
    fireEvent.click(within(within(panel).getByTestId("delivery-k1")).getByRole("button", { name: "แก้ต้นทุน" }));
    expect(screen.getByRole("region", { name: "แก้ต้นทุน ส่งของครั้งที่ 1" })).toBeInTheDocument();
    fireEvent.click(within(within(panel).getByTestId("delivery-k2")).getByRole("button", { name: "แก้กำไรที่ลด" }));
    expect(screen.queryByRole("region", { name: /^แก้ต้นทุน/ })).not.toBeInTheDocument();
    expect(screen.getByRole("region", { name: "แก้กำไรที่ลด ใบลดหนี้" })).toBeInTheDocument();
    fireEvent.click(within(within(panel).getByTestId("delivery-k1")).getByRole("button", { name: "แก้ต้นทุน" }));
    expect(screen.queryByRole("region", { name: "แก้กำไรที่ลด ใบลดหนี้" })).not.toBeInTheDocument();
    expect(screen.getByRole("region", { name: "แก้ต้นทุน ส่งของครั้งที่ 1" })).toBeInTheDocument();
  });
});

describe("the editor", () => {
  it("one number box, labelled and hinted: empty while blank, the credit's amount in the hint; no ใช้เต็มจำนวน yet", async () => {
    const { editor } = await editing("K");
    expect(box(editor)).toHaveValue("");
    expect(editor).toHaveTextContent("ยอดใบลดหนี้ (ไม่รวม VAT) 1,000.00 บาท — ถ้าได้สินค้าคืนมาและขายต่อได้ กำไรจะลดน้อยกว่ายอดนี้ · เว้นว่าง = ลดเต็มจำนวน");
    expect(within(editor).getByRole("button", { name: "บันทึก" })).toBeEnabled();
    expect(within(editor).getByRole("button", { name: "ยกเลิก" })).toBeInTheDocument();
    expect(within(editor).queryByRole("button", { name: "ใช้เต็มจำนวน" })).not.toBeInTheDocument();
    expect(within(editor).queryByRole("alert")).not.toBeInTheDocument();
  });

  it("starts at the stored value, and offers ใช้เต็มจำนวน", async () => {
    const { editor } = await editing("L");
    expect(box(editor)).toHaveValue("300.00");
    expect(within(editor).getByRole("button", { name: "ใช้เต็มจำนวน" })).toBeInTheDocument();
  });

  it("a stored 0.00 starts as 0.00, not as an empty box", async () => {
    COSTS.L = costsOf("L", 0);
    const { editor } = await editing("L");
    expect(box(editor)).toHaveValue("0.00");
  });

  it("a figure typed is saved — the PUT carries the sale, the loss it opened with, and the loss in satang; the costs and the month are read again", async () => {
    const { panel, editor } = await editing("K");
    fireEvent.change(box(editor), { target: { value: "300" } });
    fireEvent.click(within(editor).getByRole("button", { name: "บันทึก" }));
    await waitFor(() => expect(calls(lossPath("K"), "PUT")).toHaveLength(1));
    expect(bodyOf(lossPath("K"), "PUT")).toEqual({ saleId: "k2", expectedLossSatang: null, lossSatang: 30_000 });
    // The saved costs show at once (the answer), the editor closes, the month is read again and the owner is told.
    expect(await within(panel).findByText("กำไรลดลง 300.00")).toBeInTheDocument();
    expect(panel).toHaveTextContent("ยอดขาย 99,000.00 − ต้นทุน 19,300.00 = กำไร 79,700.00");
    expect(screen.queryByRole("region", { name: /^แก้กำไรที่ลด/ })).not.toBeInTheDocument();
    await waitFor(() => expect(calls("/api/accounting/commission").length).toBeGreaterThanOrEqual(2));
    expect(screen.getByText(/บันทึกกำไรที่ลดแล้ว/)).toBeInTheDocument();
  });

  it("typed with thousands separators and decimals: 1,000.50 is 100,050 satang when the credit is that big", async () => {
    (COSTS.K.deliveries[1] as { salesSatang: number }).salesSatang = -250_000;
    const { editor } = await editing("K");
    expect(editor).toHaveTextContent("2,500.00 บาท");
    fireEvent.change(box(editor), { target: { value: "1,000.50" } });
    fireEvent.click(within(editor).getByRole("button", { name: "บันทึก" }));
    await waitFor(() => expect(calls(lossPath("K"), "PUT")).toHaveLength(1));
    expect(bodyOf(lossPath("K"), "PUT")).toMatchObject({ lossSatang: 100_050 });
  });

  it("0 is saved as 0 (the goods came back whole), not as blank", async () => {
    const { editor } = await editing("K");
    fireEvent.change(box(editor), { target: { value: "0" } });
    fireEvent.click(within(editor).getByRole("button", { name: "บันทึก" }));
    await waitFor(() => expect(calls(lossPath("K"), "PUT")).toHaveLength(1));
    expect(bodyOf(lossPath("K"), "PUT")).toEqual({ saleId: "k2", expectedLossSatang: null, lossSatang: 0 });
  });

  it("an empty box saved means back to the full amount (null)", async () => {
    const { editor } = await editing("L");
    fireEvent.change(box(editor), { target: { value: "" } });
    fireEvent.click(within(editor).getByRole("button", { name: "บันทึก" }));
    await waitFor(() => expect(calls(lossPath("L"), "PUT")).toHaveLength(1));
    expect(bodyOf(lossPath("L"), "PUT")).toEqual({ saleId: "l2", expectedLossSatang: 30_000, lossSatang: null });
  });

  it("ใช้เต็มจำนวน sends null at once, whatever is in the box", async () => {
    const { editor } = await editing("L");
    fireEvent.change(box(editor), { target: { value: "123" } });
    fireEvent.click(within(editor).getByRole("button", { name: "ใช้เต็มจำนวน" }));
    await waitFor(() => expect(calls(lossPath("L"), "PUT")).toHaveLength(1));
    expect(bodyOf(lossPath("L"), "PUT")).toEqual({ saleId: "l2", expectedLossSatang: 30_000, lossSatang: null });
  });

  it("more than the credit: said under the box as it is typed, and บันทึก stays off — nothing is sent", async () => {
    const { editor } = await editing("K");
    fireEvent.change(box(editor), { target: { value: "1,500" } });
    expect(within(editor).getByRole("alert")).toHaveTextContent("กำไรที่ลดต้องไม่เกินยอดใบลดหนี้ (1,000.00 บาท)");
    const save = within(editor).getByRole("button", { name: "บันทึก" });
    expect(save).toBeDisabled();
    fireEvent.click(save);
    expect(calls(lossPath("K"), "PUT")).toHaveLength(0);
    // Back within range: the problem goes, บันทึก comes back.
    fireEvent.change(box(editor), { target: { value: "1,000" } });
    expect(within(editor).queryByRole("alert")).not.toBeInTheDocument();
    expect(within(editor).getByRole("button", { name: "บันทึก" })).toBeEnabled();
  });

  it("a negative figure: said so, บันทึก off", async () => {
    const { editor } = await editing("K");
    fireEvent.change(box(editor), { target: { value: "-5" } });
    expect(within(editor).getByRole("alert")).toHaveTextContent("กำไรที่ลดต้องไม่ติดลบ");
    expect(within(editor).getByRole("button", { name: "บันทึก" })).toBeDisabled();
  });

  it("text that is not a figure: asked for a figure, บันทึก off", async () => {
    const { editor } = await editing("K");
    fireEvent.change(box(editor), { target: { value: "สามร้อย" } });
    expect(within(editor).getByRole("alert")).toHaveTextContent("กรุณากรอกตัวเลข เช่น 1,500 หรือ 1500.50");
    expect(within(editor).getByRole("button", { name: "บันทึก" })).toBeDisabled();
    expect(calls(lossPath("K"), "PUT")).toHaveLength(0);
  });

  it("the same figure as stored — nothing changed: said so, nothing sent", async () => {
    const { editor } = await editing("L");
    fireEvent.click(within(editor).getByRole("button", { name: "บันทึก" }));
    expect(within(editor).getByRole("alert")).toHaveTextContent("ไม่มีอะไรเปลี่ยน");
    expect(calls(lossPath("L"), "PUT")).toHaveLength(0);
  });

  it("blank left blank — nothing changed either: said so, nothing sent", async () => {
    const { editor } = await editing("K");
    fireEvent.click(within(editor).getByRole("button", { name: "บันทึก" }));
    expect(within(editor).getByRole("alert")).toHaveTextContent("ไม่มีอะไรเปลี่ยน");
    expect(calls(lossPath("K"), "PUT")).toHaveLength(0);
  });

  it("a refusal from the server is said in the editor, which keeps what was typed", async () => {
    override = (path, init) =>
      path === lossPath("K") && init?.method === "PUT"
        ? json({ error: "กำไรที่ลดของใบลดหนี้นี้ถูกแก้จากที่อื่นหลังจากเปิดดู — กรุณาโหลดใหม่แล้วแก้อีกครั้ง" }, 409)
        : undefined;
    const { editor } = await editing("K");
    fireEvent.change(box(editor), { target: { value: "300" } });
    fireEvent.click(within(editor).getByRole("button", { name: "บันทึก" }));
    expect(await within(editor).findByRole("alert")).toHaveTextContent("ถูกแก้จากที่อื่นหลังจากเปิดดู");
    expect(box(editor)).toHaveValue("300");
    // Typing again clears the old refusal; ยกเลิก closes the editor.
    fireEvent.change(box(editor), { target: { value: "310" } });
    expect(within(editor).queryByRole("alert")).not.toBeInTheDocument();
    fireEvent.click(within(editor).getByRole("button", { name: "ยกเลิก" }));
    expect(screen.queryByRole("region", { name: /^แก้กำไรที่ลด/ })).not.toBeInTheDocument();
  });

  it("a network failure is said in the editor too", async () => {
    override = (path, init) => {
      if (path === lossPath("K") && init?.method === "PUT") throw new Error("offline");
      return undefined;
    };
    const { editor } = await editing("K");
    fireEvent.change(box(editor), { target: { value: "300" } });
    fireEvent.click(within(editor).getByRole("button", { name: "บันทึก" }));
    expect(await within(editor).findByRole("alert")).toHaveTextContent("บันทึกกำไรที่ลดไม่สำเร็จ");
  });

  it("a PO already paid: the editor says what was paid stays — and a save still goes through", async () => {
    const { editor } = await editing("P");
    expect(editor).toHaveTextContent(
      "PO นี้บันทึกจ่ายค่าคอมแล้ว — แก้กำไรที่ลดได้ แต่ยอดที่จ่ายไปจะไม่เปลี่ยน ส่วนที่ต่างจะขึ้นเป็น \"ส่วนต่างหลังจ่าย\""
    );
    fireEvent.change(box(editor), { target: { value: "300" } });
    fireEvent.click(within(editor).getByRole("button", { name: "บันทึก" }));
    await waitFor(() => expect(calls(lossPath("P"), "PUT")).toHaveLength(1));
  });

  it("a PO not paid has no such note", async () => {
    const { editor } = await editing("K");
    expect(editor).not.toHaveTextContent("บันทึกจ่ายค่าคอมแล้ว");
  });
});
