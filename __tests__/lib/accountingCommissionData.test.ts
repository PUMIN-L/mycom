// @vitest-environment node
/**
 * The commission month, from the real tables (lib/accounting/commissionData.ts):
 *  • the customer POs dated in the month (a cancelled one that delivered
 *    nothing is left out; one cancelled after delivering counts for what it
 *    delivered);
 *  • each PO's profit = its sales (every delivery, credit notes negative) less
 *    the costs typed on them — except "ค่าคอมมิชชั่น" rows; a sale with no cost
 *    typed is not known yet;
 *  • payable = chosen + delivered in full + paid in full + every cost typed —
 *    and EVERY PO of the month has its cost typed (the owner, 2026-12-17: the
 *    ladder counts the month's running profit, so one PO with an unknown cost
 *    can change the others' amounts): until then a PO that would be payable
 *    reads "month-cost-missing" (a paid-out mark stays "paid");
 *  • the ladder over the month (unpaid POs too), with the month's rate set.
 * The figures are the owner's worked example: A 80,000 / B 150,000 (unpaid) /
 * C 400,000, plus a ลูกค้าพี่ต่อ deal, one nobody chose, and the rest.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/app/lib/db", () => ({ query: vi.fn(), withTransaction: vi.fn() }));
import { query } from "@/app/lib/db";
import { commissionCosts, commissionCostsFor, commissionMonth } from "@/app/lib/accounting/commissionData";
import { commissionMonthSheets } from "@/app/lib/accounting/commissionExport";

const baht = (n: number) => Math.round(n * 100);
const po = (id: string, issueDate: string, commissionOf: string | null, status = "issued") => ({
  id,
  customerPoNo: `PO-${id}`,
  buyerName: `ลูกค้า ${id}`,
  issueDate,
  createdAt: `${issueDate}T02:00:00.000Z`,
  status,
  commissionOf,
});
const PO_ROWS = [
  po("A", "2026-11-03", "ford"),
  po("T", "2026-11-05", "tor"),
  po("N", "2026-11-06", null),
  po("V", "2026-11-07", "ford", "void"),
  po("B", "2026-11-10", "ford"),
  po("C", "2026-11-20", "ford"),
  po("G", "2026-11-25", "ford"),
  po("H", "2026-11-28", "ford"),
  po("W", "2026-11-29", "ford", "void"),
];
const line = (documentId: string, qty: number, deliveredQty: number) => ({ documentId, qty: String(qty), deliveredQty: String(deliveredQty) });
const LINES = [
  ...["A", "T", "N", "B", "C", "G"].map((id) => line(id, 1, 1)),
  line("H", 2, 0),
  line("V", 1, 0),
  line("W", 2, 1),
];
const inv = (salesOrderId: string, total: number, paid: number, credited = 0) => ({ salesOrderId, totalSatang: total, paidSatang: paid, creditedSatang: credited });
const INVOICES = [inv("A", 8_560_000, 8_560_000), inv("T", 11_235_000, 10_700_000, 535_000), inv("N", 100, 100), inv("B", 21_400_000, 0), inv("C", 74_900_000, 74_900_000), inv("C", 32_100_000, 32_100_000), inv("G", 100, 100), inv("W", 1_605_000, 1_605_000)];
const sale = (id: string, dealId: string, total: string, cost: string, commissionCost = "0.00") => ({ id, dealId, totalAmount: total, costAmount: cost, commissionCost });
const SALES = [
  sale("a1", "A", "100000.00", "20000.00"),
  sale("t1", "T", "110000.00", "5000.00"),
  sale("t2", "T", "-5000.00", "0.00"), // a credit note
  sale("n1", "N", "60000.00", "10000.00"),
  sale("b1", "B", "200000.00", "50000.00"),
  // ฿10,000 of C's first delivery is a "ค่าคอมมิชชั่น" cost row: not deducted.
  sale("c1", "C", "700000.00", "407500.00", "10000.00"),
  sale("c2", "C", "300000.00", "202500.00"),
  sale("g1", "G", "50000.00", "0.00"), // no cost typed yet
  sale("w1", "W", "15000.00", "5000.00"),
];

let calls: { sql: string; params: unknown[] }[] = [];
type Handler = [RegExp, (params: unknown[]) => unknown[]];
const route = (handlers: Handler[]) => async (sql: string, params: unknown[] = []) => {
  calls.push({ sql: String(sql), params });
  for (const [pattern, answer] of handlers) if (pattern.test(String(sql))) return [answer(params), []];
  return [[], []];
};

/** The main month, any part of it swapped — the sales, the lines, the POs, the invoices, the live paid-out marks. */
const install = (m: { pos?: unknown[]; lines?: unknown[]; invoices?: unknown[]; sales?: unknown[]; payouts?: unknown[] } = {}) =>
  vi.mocked(query).mockImplementation(
    route([
      [/FROM acc_commission_rates/, () => []],
      [/FROM acc_documents WHERE docType = 'SO' AND issueDate >= \?/, () => m.pos ?? PO_ROWS],
      [/FROM acc_document_lines/, () => m.lines ?? LINES],
      [/docType = 'INV' AND status = 'issued' AND salesOrderId IN/, () => m.invoices ?? INVOICES],
      [/FROM sales_records sr/, () => m.sales ?? SALES],
      [/salesOrderId IS NULL/, () => [{ n: 2 }]],
      [/FROM acc_commission_payouts WHERE salesOrderId IN .* AND voidedAt IS NULL/, () => m.payouts ?? []],
    ]) as never
  );
/** G's cost typed (฿30,000 of its ฿50,000): every PO of the month has its cost. */
const TYPED_SALES = SALES.map((s) => (s.id === "g1" ? { ...s, costAmount: "30000.00" } : s));
/** G's cost typed as the whole sale: no profit, so the ladder and every figure stay as in the main month — but nothing lacks cost. */
const TYPED_NO_PROFIT_SALES = SALES.map((s) => (s.id === "g1" ? { ...s, costAmount: "50000.00" } : s));

beforeEach(() => {
  vi.clearAllMocks();
  calls = [];
  install();
});

describe("commissionMonth", () => {
  it("reads the month's POs by their PO date", async () => {
    await commissionMonth("2026-11");
    const poQuery = calls.find((c) => /docType = 'SO' AND issueDate >= \?/.test(c.sql))!;
    expect(poQuery.params).toEqual(["2026-11-01", "2026-12-01"]);
    // Every column of a join carries its table — companies has a salespersonId too.
    const salesQuery = calls.find((c) => /FROM sales_records sr/.test(c.sql))!;
    expect(salesQuery.sql).toMatch(/sr\.dealId IN/);
  });

  it("is null for a month that is not one", async () => {
    expect(await commissionMonth("2026-13")).toBeNull();
    expect(await commissionMonth("2026-1")).toBeNull();
  });

  it("each PO: its profit, its place on the ladder, its commission and where it stands", async () => {
    const m = (await commissionMonth("2026-11"))!;
    const r = new Map(m.rows.map((x) => [x.id, x]));
    // V was cancelled before anything went: not part of the month.
    expect([...r.keys()]).toEqual(["A", "T", "N", "B", "C", "G", "H", "W"]);

    // G has no cost typed, so no PO of the month that would be payable may be paid yet:
    // A, T, C and W read "month-cost-missing" (their amounts are as they were).
    expect(r.get("A")).toMatchObject({ profitSatang: baht(80_000), fordSatang: baht(21_600), torSatang: baht(18_400), companySatang: baht(40_000), commissionStatus: "month-cost-missing" });
    expect(r.get("B")).toMatchObject({ profitSatang: baht(150_000), ladderFromSatang: baht(80_000), ladderToSatang: baht(230_000), fordSatang: baht(47_000), commissionStatus: "awaiting-payment" });
    // C's commission row (฿10,000) is not deducted: 1,000,000 − 600,000.
    expect(r.get("C")).toMatchObject({ salesSatang: baht(1_000_000), costSatang: baht(600_000), profitSatang: baht(400_000), fordSatang: baht(138_500), torSatang: baht(61_500), commissionStatus: "month-cost-missing" });
    // A credit note lowers the profit: 110,000 − 5,000 − 5,000.
    expect(r.get("T")).toMatchObject({ kind: "tor", profitSatang: baht(100_000), fordSatang: baht(15_000), torSatang: baht(35_000), commissionStatus: "month-cost-missing" });
    expect(r.get("N")).toMatchObject({ kind: null, fordSatang: 0, torSatang: 0, commissionStatus: "unassigned" });
    // The PO that lacks the cost keeps its own status.
    expect(r.get("G")).toMatchObject({ costMissing: true, profitSatang: null, fordSatang: 0, commissionStatus: "cost-missing" });
    expect(r.get("H")).toMatchObject({ profitSatang: null, fordSatang: 0, commissionStatus: "not-delivered" });
    // Cancelled after one went: it counts for what it delivered.
    expect(r.get("W")).toMatchObject({ profitSatang: baht(10_000), ladderFromSatang: baht(630_000), fordSatang: baht(3_700), torSatang: baht(1_300), commissionStatus: "month-cost-missing" });
  });

  it("the month's totals for ฟอร์ด and พี่ต่อ — payable now and waiting — the company's, and what is not counted", async () => {
    const m = (await commissionMonth("2026-11"))!;
    // G's cost is not typed: nothing of the month is payable yet — the whole total waits.
    expect(m.totals.ford).toEqual({ totalSatang: baht(225_800), paidSatang: 0, payableSatang: 0, waitingSatang: baht(225_800), differenceSatang: 0 });
    expect(m.totals.tor).toEqual({ totalSatang: baht(144_200), paidSatang: 0, payableSatang: 0, waitingSatang: baht(144_200), differenceSatang: 0 });
    expect(m.totals.costMissing).toBe(1);
    expect(m.totals.companySatang).toBe(baht(370_000));
    expect(m.totals.profitSatang).toBe(baht(740_000));
    expect(m.totals.unassigned).toBe(1);
    expect(m.invoicesWithoutPo).toBe(2);
    expect(m.rateSet).toMatchObject({ id: null, effectiveMonth: "0000-00" });
  });

  it("an empty month asks nothing more of the database", async () => {
    vi.mocked(query).mockImplementation(route([[/salesOrderId IS NULL/, () => [{ n: 0 }]]]) as never);
    const m = (await commissionMonth("2026-10"))!;
    expect(m.rows).toEqual([]);
    expect(calls.some((c) => /FROM sales_records/.test(c.sql))).toBe(false);
    // No PO, no PO lacks a cost.
    expect(m.totals.costMissing).toBe(0);
  });
});

// The owner, 2026-12-17: "ต้องบันทึกต้นทุนให้ครบก่อนจ่ายค่าคอม". The ladder counts the month's running profit, so one PO with
// an unknown cost can change the others' amounts: no commission of the month is paid until EVERY PO of the month has its
// cost typed — chosen or not, delivered in full or in part, paid out or not. A PO that would be payable reads
// "month-cost-missing" meanwhile; every other status is as it was.
describe("commissionMonth — every cost of the month typed before any commission is paid", () => {
  const rowsOf = async () => {
    const m = (await commissionMonth("2026-11"))!;
    return { m, r: new Map(m.rows.map((x) => [x.id, x])) };
  };

  it("with G's cost typed too, nothing lacks cost: A, T, C, W and G are payable again", async () => {
    install({ sales: TYPED_SALES });
    const { m, r } = await rowsOf();
    expect(m.totals.costMissing).toBe(0);
    for (const id of ["A", "T", "C", "G", "W"]) expect(r.get(id)!.commissionStatus, id).toBe("payable");
    // The rest are as they were — H (nothing delivered, no sale) and V (cancelled before anything went) lack nothing.
    expect(r.get("B")!.commissionStatus).toBe("awaiting-payment");
    expect(r.get("N")!.commissionStatus).toBe("unassigned");
    expect(r.get("H")!.commissionStatus).toBe("not-delivered");
    // G now takes ฿20,000 of the ladder (630,000 – 650,000 at 37% / 13%) and W follows it.
    expect(r.get("G")).toMatchObject({ profitSatang: baht(20_000), ladderFromSatang: baht(630_000), ladderToSatang: baht(650_000), fordSatang: baht(7_400), torSatang: baht(2_600) });
    expect(m.totals.ford).toEqual({ totalSatang: baht(233_200), paidSatang: 0, payableSatang: baht(186_200), waitingSatang: baht(47_000), differenceSatang: 0 });
    expect(m.totals.tor).toEqual({ totalSatang: baht(146_800), paidSatang: 0, payableSatang: baht(118_800), waitingSatang: baht(28_000), differenceSatang: 0 });
  });

  it("a PO delivered only in part whose delivered sale has no cost still blocks the others — its own status stays not-delivered", async () => {
    install({
      sales: [...TYPED_SALES, sale("h1", "H", "20000.00", "0.00")],
      lines: LINES.map((l) => (l.documentId === "H" ? line("H", 2, 1) : l)),
    });
    const { m, r } = await rowsOf();
    expect(r.get("H")).toMatchObject({ orderStatus: "partial", costMissing: true, profitSatang: null, commissionStatus: "not-delivered" });
    expect(m.totals.costMissing).toBe(1);
    for (const id of ["A", "T", "C", "G", "W"]) expect(r.get(id)!.commissionStatus, id).toBe("month-cost-missing");
    expect(m.totals.ford.payableSatang).toBe(0);
    expect(m.totals.tor.payableSatang).toBe(0);
  });

  it("a PO nobody chose whose sale has no cost blocks the others — it stays 'unassigned'", async () => {
    install({ sales: TYPED_SALES.map((s) => (s.id === "n1" ? { ...s, costAmount: "0.00" } : s)) });
    const { m, r } = await rowsOf();
    expect(r.get("N")).toMatchObject({ kind: null, costMissing: true, commissionStatus: "unassigned" });
    expect(m.totals.unassigned).toBe(1);
    expect(m.totals.costMissing).toBe(1);
    for (const id of ["A", "T", "C", "G", "W"]) expect(r.get(id)!.commissionStatus, id).toBe("month-cost-missing");
  });

  it("a PO delivered in full with no sale at all counts as lacking cost", async () => {
    // G delivered everything, but no sale was ever recorded for it.
    install({ sales: TYPED_SALES.filter((s) => s.dealId !== "G") });
    const { m, r } = await rowsOf();
    expect(r.get("G")).toMatchObject({ orderStatus: "complete", costMissing: false, profitSatang: null, commissionStatus: "cost-missing" });
    expect(m.totals.costMissing).toBe(1);
    for (const id of ["A", "T", "C", "W"]) expect(r.get(id)!.commissionStatus, id).toBe("month-cost-missing");
  });

  it("a PO that delivered nothing and has no sale lacks nothing — it is simply not delivered yet", async () => {
    install({ sales: TYPED_SALES });
    const { m, r } = await rowsOf();
    expect(r.get("H")).toMatchObject({ orderStatus: "open", commissionStatus: "not-delivered" });
    expect(m.totals.costMissing).toBe(0);
  });

  it("the count is of POs, however many of their sales lack a cost", async () => {
    install({ sales: [...TYPED_SALES.filter((s) => s.dealId !== "G"), sale("g1", "G", "50000.00", "0.00"), sale("g2", "G", "10000.00", "0.00"), sale("n1x", "N", "1000.00", "0.00")] });
    const { m } = await rowsOf();
    expect(m.totals.costMissing).toBe(2);
  });

  it("a PO already paid out stays paid — not flagged — in a month where another PO lacks cost; the others wait", async () => {
    // A was paid 21,000 / 19,000 before G's cost went missing (or was never typed).
    install({
      payouts: [{ id: "pay-A", salesOrderId: "A", kind: "ford", profitSatang: baht(80_000), fordSatang: baht(21_000), torSatang: baht(19_000), companySatang: baht(40_000), paidDate: "2026-11-24", createdBy: "admin" }],
    });
    const { m, r } = await rowsOf();
    expect(r.get("A")).toMatchObject({ commissionStatus: "paid", paidButNot: null });
    expect([r.get("A")!.differenceFordSatang, r.get("A")!.differenceTorSatang]).toEqual([baht(600), baht(-600)]);
    // The unpaid ones wait for G's cost.
    expect(r.get("C")!.commissionStatus).toBe("month-cost-missing");
    expect(m.totals.costMissing).toBe(1);
    expect(m.totals.ford).toEqual({ totalSatang: baht(225_800), paidSatang: baht(21_000), payableSatang: 0, waitingSatang: baht(204_200), differenceSatang: baht(600) });
    expect(m.totals.tor).toEqual({ totalSatang: baht(144_200), paidSatang: baht(19_000), payableSatang: 0, waitingSatang: baht(125_800), differenceSatang: baht(-600) });
  });

  it("a paid PO that could not be paid on its own still reports its OWN reason — not the month's missing cost", async () => {
    // B's customer has not paid in full; its mark stands while G lacks cost.
    install({
      payouts: [{ id: "pay-B", salesOrderId: "B", kind: "ford", profitSatang: baht(150_000), fordSatang: baht(47_000), torSatang: baht(28_000), companySatang: baht(75_000), paidDate: "2026-11-24", createdBy: "admin" }],
    });
    const { r } = await rowsOf();
    expect(r.get("B")).toMatchObject({ commissionStatus: "paid", paidButNot: "awaiting-payment" });
  });

  it("a PO's own status comes first: only one that would be payable is held back", async () => {
    // Main month, G lacking: B waits for its customer, N is not chosen, H is not delivered, G lacks its own cost.
    const { r } = await rowsOf();
    expect(r.get("B")!.commissionStatus).toBe("awaiting-payment");
    expect(r.get("N")!.commissionStatus).toBe("unassigned");
    expect(r.get("H")!.commissionStatus).toBe("not-delivered");
    expect(r.get("G")!.commissionStatus).toBe("cost-missing");
  });

  it("a month with no POs has nothing lacking", async () => {
    install({ pos: [] });
    const m = (await commissionMonth("2026-11"))!;
    expect(m.rows).toEqual([]);
    expect(m.totals.costMissing).toBe(0);
  });
});

describe("commissionMonth — POs whose commission was marked paid", () => {
  const payout = (salesOrderId: string, ford: number, tor: number) => ({
    id: `pay-${salesOrderId}`,
    salesOrderId,
    kind: "ford",
    profitSatang: baht(80_000),
    fordSatang: baht(ford),
    torSatang: baht(tor),
    companySatang: baht(40_000),
    paidDate: "2026-11-24",
    createdBy: "admin",
  });
  // Every cost of the month is typed here (G's as its whole sale, so it adds no profit and every figure is as in the main
  // month) — what these tests are about is the paid / payable split, not the month's missing cost (that is tested above).
  const withPayouts = (rows: unknown[]) => install({ sales: TYPED_NO_PROFIT_SALES, payouts: rows });

  it("paid: what was locked, when, and the difference since — the totals split paid from payable", async () => {
    // A was paid 21,000 / 19,000; as it stands now it comes to 21,600 / 18,400.
    withPayouts([payout("A", 21_000, 19_000)]);
    const m = (await commissionMonth("2026-11"))!;
    const a = m.rows.find((r) => r.id === "A")!;
    expect(a.commissionStatus).toBe("paid");
    expect(a.payout).toMatchObject({ id: "pay-A", paidDate: "2026-11-24", fordSatang: baht(21_000), torSatang: baht(19_000) });
    expect([a.differenceFordSatang, a.differenceTorSatang]).toEqual([baht(600), baht(-600)]);
    expect(a.paidButNot).toBeNull();
    expect(m.totals.ford).toEqual({ totalSatang: baht(225_800), paidSatang: baht(21_000), payableSatang: baht(157_200), waitingSatang: baht(47_000), differenceSatang: baht(600) });
    expect(m.totals.tor).toMatchObject({ paidSatang: baht(19_000), payableSatang: baht(97_800), differenceSatang: baht(-600) });
  });

  it("paid, but as it stands now it could not be — a refund, a cost taken away — says so", async () => {
    // B's customer has not paid in full (any more).
    withPayouts([{ ...payout("B", 47_000, 28_000), profitSatang: baht(150_000) }]);
    const m = (await commissionMonth("2026-11"))!;
    const b = m.rows.find((r) => r.id === "B")!;
    expect(b.commissionStatus).toBe("paid");
    expect(b.paidButNot).toBe("awaiting-payment");
    expect([b.differenceFordSatang, b.differenceTorSatang]).toEqual([0, 0]);
  });

  it("a PO cancelled with nothing delivered — but marked paid before — stays in the month, so the mark shows and can be undone", async () => {
    // V's deliveries were taken back and V cancelled after its commission was paid 1,000 / 500.
    withPayouts([{ ...payout("V", 1_000, 500), companySatang: baht(1_500), profitSatang: baht(3_000) }]);
    const m = (await commissionMonth("2026-11"))!;
    expect(m.rows.map((r) => r.id)).toEqual(["A", "T", "N", "V", "B", "C", "G", "H", "W"]);
    const v = m.rows.find((r) => r.id === "V")!;
    expect(v).toMatchObject({ commissionStatus: "paid", paidButNot: "not-delivered", countedSatang: 0, fordSatang: 0, torSatang: 0 });
    expect([v.differenceFordSatang, v.differenceTorSatang]).toEqual([baht(-1_000), baht(-500)]);
    // It takes no place on the ladder: the others are as they were.
    expect(m.rows.find((r) => r.id === "B")).toMatchObject({ ladderFromSatang: baht(80_000), fordSatang: baht(47_000) });
    expect(m.totals.ford).toEqual({ totalSatang: baht(225_800), paidSatang: baht(1_000), payableSatang: baht(178_800), waitingSatang: baht(47_000), differenceSatang: baht(-1_000) });
    expect(m.totals.tor).toMatchObject({ paidSatang: baht(500), differenceSatang: baht(-500) });
  });

  it("reads only the live marks — an undone one is no payout", async () => {
    withPayouts([]);
    await commissionMonth("2026-11");
    const q = calls.find((c) => /FROM acc_commission_payouts/.test(c.sql))!;
    expect(q.sql).toMatch(/voidedAt IS NULL/);
  });
});

describe("commissionCosts — what a PO's profit is made of", () => {
  beforeEach(() => {
    vi.mocked(query).mockImplementation(
      route([
        [/FROM acc_documents WHERE id = \?/, () => [{ id: "C", docType: "SO", customerPoNo: "PO-C" }]],
        [
          /FROM sales_records sr/,
          () => [
            { id: "c1", saleDate: "2026-12-10", invoiceRef: "INV2026120003", totalAmount: "700000.00", costAmount: "417500.00" },
            { id: "c2", saleDate: "2026-12-20", invoiceRef: "INV2026120010", totalAmount: "300000.00", costAmount: "0.00" },
            { id: "cn", saleDate: "2026-12-28", invoiceRef: "CN2026120001", totalAmount: "-10000.00", costAmount: "0.00" },
          ],
        ],
        [/FROM sales_record_items/, () => [
          { id: "i1", salesRecordId: "c1", productName: "เครื่องชั่ง A", qty: 2, costAmount: "400000.00" },
          { id: "i2", salesRecordId: "c2", productName: "เครื่องชั่ง B", qty: 1, costAmount: "0.00" },
        ]],
        [/FROM sale_cost_items/, () => [
          { id: "k1", salesRecordId: "c1", costType: "shipping", label: "Kerry", note: "", amount: "6000.00" },
          { id: "k2", salesRecordId: "c1", costType: "transport", label: "", note: "รถบริษัท", amount: "1500.00" },
          { id: "k3", salesRecordId: "c1", costType: "commission", label: "", note: "", amount: "10000.00" },
        ]],
      ]) as never
    );
  });

  it("by delivery: sales, each product's cost, the other costs by type — the commission row shown but not counted; ids to edit them by", async () => {
    const c = (await commissionCosts("C"))!;
    expect(c.customerPoNo).toBe("PO-C");
    const [d1, d2, cn] = c.deliveries;
    expect(d1).toMatchObject({ saleId: "c1", saleDate: "2026-12-10", invoiceRef: "INV2026120003", credit: false, debit: false, salesSatang: baht(700_000), costSatang: baht(407_500), profitSatang: baht(292_500), costMissing: false });
    // The cost as the sale stores it (ค่าคอม included) — what an edit checks nobody changed meanwhile.
    expect(d1.storedCostSatang).toBe(baht(417_500));
    expect(d1.items).toEqual([{ id: "i1", productName: "เครื่องชั่ง A", qty: 2, costSatang: baht(400_000) }]);
    expect(d1.costs).toEqual([
      { id: "k1", costType: "shipping", typeLabel: "ค่าขนส่ง", label: "Kerry", note: "", amountSatang: baht(6_000), counted: true },
      { id: "k2", costType: "transport", typeLabel: "ค่ารถ / ค่าเดินทาง", label: "", note: "รถบริษัท", amountSatang: baht(1_500), counted: true },
      { id: "k3", costType: "commission", typeLabel: "ค่าคอมมิชชั่น", label: "", note: "", amountSatang: baht(10_000), counted: false },
    ]);
    // Nothing typed for the second delivery yet.
    expect(d2).toMatchObject({ costSatang: 0, costMissing: true });
    // A credit note: negative, nothing to type.
    expect(cn).toMatchObject({ credit: true, debit: false, salesSatang: baht(-10_000), costMissing: false });
    // The totals are what the commission counts: a delivery with no cost yet is
    // left out (its sales shown apart), as the month's row leaves it out.
    expect(c.totals).toEqual({
      salesSatang: baht(690_000),
      costSatang: baht(407_500),
      profitSatang: baht(282_500),
      notCountedSatang: baht(10_000),
      waitingCostSalesSatang: baht(300_000),
    });
  });

  it("reads the costs the way the dashboard counts them — the old product_cost rows left out — with their ids", async () => {
    await commissionCosts("C");
    const costQuery = calls.find((c) => /FROM sale_cost_items/.test(c.sql))!;
    expect(costQuery.sql).toMatch(/costType <> 'product_cost'/);
    expect(costQuery.sql).toMatch(/^SELECT id, salesRecordId,/);
    expect(calls.find((c) => /FROM sales_record_items/.test(c.sql))!.sql).toMatch(/^SELECT id, salesRecordId,/);
  });

  it("only a customer PO", async () => {
    vi.mocked(query).mockImplementation(route([[/FROM acc_documents WHERE id = \?/, () => [{ id: "X", docType: "INV", customerPoNo: "" }]]]) as never);
    expect(await commissionCosts("X")).toBeNull();
    vi.mocked(query).mockImplementation(route([]) as never);
    expect(await commissionCosts("nope")).toBeNull();
  });
});

describe("commissionCostsFor — many POs' costs in one go (the Excel, the PDF)", () => {
  it("every PO's sales at once, then their lines and costs at once — grouped by PO, each as commissionCosts reads it", async () => {
    vi.mocked(query).mockImplementation(
      route([
        [
          /FROM sales_records sr WHERE sr\.dealId IN/,
          () => [
            { id: "a1", dealId: "A", saleDate: "2026-11-10", invoiceRef: "INV2026110001", totalAmount: "100000.00", costAmount: "20000.00" },
            { id: "c1", dealId: "C", saleDate: "2026-12-10", invoiceRef: "INV2026120003", totalAmount: "700000.00", costAmount: "417500.00" },
          ],
        ],
        [/FROM sales_record_items/, () => [
          { salesRecordId: "c1", productName: "เครื่องชั่ง A", qty: 2, costAmount: "400000.00" },
          { salesRecordId: "a1", productName: "เครื่องชั่ง B", qty: 1, costAmount: "20000.00" },
        ]],
        [/FROM sale_cost_items/, () => [
          { salesRecordId: "c1", costType: "shipping", label: "Kerry", note: "", amount: "7500.00" },
          { salesRecordId: "c1", costType: "commission", label: "", note: "", amount: "10000.00" },
        ]],
      ]) as never
    );
    const out = await commissionCostsFor([
      { id: "A", customerPoNo: "PO-A" },
      { id: "C", customerPoNo: "PO-C" },
      { id: "Z", customerPoNo: "PO-Z" },
    ]);
    expect(Object.keys(out)).toEqual(["A", "C", "Z"]);
    expect(out.C.customerPoNo).toBe("PO-C");
    expect(out.C.deliveries).toHaveLength(1);
    expect(out.C.deliveries[0]).toMatchObject({ saleId: "c1", salesSatang: baht(700_000), costSatang: baht(407_500), profitSatang: baht(292_500) });
    expect(out.C.totals.notCountedSatang).toBe(baht(10_000));
    expect(out.A.totals).toMatchObject({ salesSatang: baht(100_000), costSatang: baht(20_000), profitSatang: baht(80_000) });
    expect(out.Z).toEqual({
      poId: "Z",
      customerPoNo: "PO-Z",
      deliveries: [],
      totals: { salesSatang: 0, costSatang: 0, profitSatang: 0, notCountedSatang: 0, waitingCostSalesSatang: 0 },
    });
    for (const table of [/FROM sales_records sr/, /FROM sales_record_items/, /FROM sale_cost_items/]) {
      expect(calls.filter((c) => table.test(c.sql))).toHaveLength(1);
    }
    expect(calls.find((c) => /FROM sales_records sr/.test(c.sql))!.params).toEqual(["A", "C", "Z"]);
    expect(calls.find((c) => /FROM sale_cost_items/.test(c.sql))!.sql).toMatch(/costType <> 'product_cost'/);
  });

  it("no PO, no question to the database", async () => {
    expect(await commissionCostsFor([])).toEqual({});
    expect(calls).toHaveLength(0);
  });
});

// v64 (the owner, 2026-12-11): a debit note is ADDED to the original invoice, so what the customer still owes counts
// it — a PO whose invoice is paid in full but for an unpaid debit note is not paid in full, and its commission waits.
// (What is OWED is the describe below; the debit note's own sale counts in the PO's profit — the one after it.)
describe("commissionMonth — a debit note added to the PO's invoice", () => {
  const debitedInvoice = (total: number, paid: number, o: { credited?: number; debited?: number } = {}) => ({
    ...inv("A", total, paid, o.credited ?? 0),
    debitedSatang: o.debited ?? 0,
  });
  const monthOf = async (invoices: Record<string, unknown>[]) => {
    vi.mocked(query).mockImplementation(
      route([
        [/FROM acc_commission_rates/, () => []],
        [/FROM acc_documents WHERE docType = 'SO' AND issueDate >= \?/, () => [po("A", "2026-11-03", "ford")]],
        [/FROM acc_document_lines/, () => [line("A", 1, 1)]],
        [/docType = 'INV' AND status = 'issued' AND salesOrderId IN/, () => invoices],
        [/FROM sales_records sr/, () => [sale("a1", "A", "100000.00", "20000.00")]],
        [/salesOrderId IS NULL/, () => [{ n: 0 }]],
      ]) as never
    );
    return (await commissionMonth("2026-11"))!.rows[0];
  };

  it("reads each invoice's debit sum beside its credit sum", async () => {
    await monthOf([]);
    const read = calls.find((c) => /docType = 'INV' AND status = 'issued' AND salesOrderId IN/.test(c.sql))!;
    expect(read.sql.split(/\sFROM\s/)[0]).toMatch(/creditedSatang,\s*debitedSatang/);
  });

  it("paid in full but for a debit note of 1,070.00: it still owes 1,070.00 — not paid in full, so awaiting payment", async () => {
    const row = await monthOf([debitedInvoice(1_070_000, 1_070_000, { debited: 107_000 })]);
    expect(row).toMatchObject({ owedSatang: 107_000, paidInFull: false, commissionStatus: "awaiting-payment" });
  });

  it("with a credit note too (535.00 off, 1,070.00 on, 10,000.00 paid): it owes 1,235.00", async () => {
    const row = await monthOf([debitedInvoice(1_070_000, 1_000_000, { credited: 53_500, debited: 107_000 })]);
    expect(row).toMatchObject({ owedSatang: 123_500, paidInFull: false });
  });

  it("once the debit note is paid too, the PO is paid in full again — payable", async () => {
    const row = await monthOf([debitedInvoice(1_070_000, 1_177_000, { debited: 107_000 })]);
    expect(row).toMatchObject({ owedSatang: 0, paidInFull: true, commissionStatus: "payable" });
  });

  it("an invoice with no debit note is as it was (the column absent from an old row = 0)", async () => {
    const row = await monthOf([inv("A", 1_070_000, 1_070_000)]);
    expect(row).toMatchObject({ owedSatang: 0, paidInFull: true, commissionStatus: "payable" });
  });
});

// Step 3.2a (the owner, 2026-12-11): a debit note's sale joins the PO's deal and counts in its profit AT ONCE — its cost
// STARTS at 0 and is typed later, so it is never "waiting for cost" (a normal delivery with no cost still waits).
describe("a debit note's sale in the PO's profit — never waiting for its cost", () => {
  const DEBIT_EXISTS = "EXISTS (SELECT 1 FROM acc_documents dn WHERE dn.salesRecordId = sr.id AND dn.docType = 'DN') AS fromDebitNote";
  const debitSale = (id: string, dealId: string, total: string, cost = "0.00") => ({ ...sale(id, dealId, total, cost), fromDebitNote: 1 });
  const normalSale = (id: string, dealId: string, total: string, cost: string) => ({ ...sale(id, dealId, total, cost), fromDebitNote: 0 });

  const monthWith = async (sales: Record<string, unknown>[]) => {
    vi.mocked(query).mockImplementation(
      route([
        [/FROM acc_commission_rates/, () => []],
        [/FROM acc_documents WHERE docType = 'SO' AND issueDate >= \?/, () => [po("A", "2026-11-03", "ford")]],
        [/FROM acc_document_lines/, () => [line("A", 1, 1)]],
        [/docType = 'INV' AND status = 'issued' AND salesOrderId IN/, () => [inv("A", 1_070_000, 1_070_000)]],
        [/FROM sales_records sr/, () => sales],
        [/salesOrderId IS NULL/, () => [{ n: 0 }]],
      ]) as never
    );
    return (await commissionMonth("2026-11"))!.rows[0];
  };

  describe("commissionMonth", () => {
    it("asks, for each sale, whether a debit note made it — the existing alias `c` of the cost join is left alone", async () => {
      await monthWith([]);
      const salesQuery = calls.find((c) => /FROM sales_records sr/.test(c.sql))!;
      expect(salesQuery.sql).toContain(DEBIT_EXISTS);
      expect(salesQuery.sql).toMatch(/\) c\s+ON c\.salesRecordId = sr\.id/);
    });

    it("a debit note's sale with cost 0 counts in the profit at once — not costMissing; the PO is payable when the rest is", async () => {
      const row = await monthWith([normalSale("a1", "A", "100000.00", "20000.00"), debitSale("a2", "A", "10000.00")]);
      expect(row).toMatchObject({ costMissing: false, profitSatang: baht(90_000), salesSatang: baht(110_000), costSatang: baht(20_000), commissionStatus: "payable" });
    });

    it("its cost, once the owner types it, is taken off like any other: 10,000.00 − 4,000.00", async () => {
      const row = await monthWith([normalSale("a1", "A", "100000.00", "20000.00"), debitSale("a2", "A", "10000.00", "4000.00")]);
      expect(row).toMatchObject({ costMissing: false, profitSatang: baht(86_000), costSatang: baht(24_000), commissionStatus: "payable" });
    });

    it("a normal delivery with cost 0 still waits — even with a debit note beside it", async () => {
      const waiting = await monthWith([normalSale("a1", "A", "100000.00", "0.00")]);
      expect(waiting).toMatchObject({ costMissing: true, profitSatang: null, commissionStatus: "cost-missing" });
      const withDebit = await monthWith([normalSale("a1", "A", "100000.00", "0.00"), debitSale("a2", "A", "10000.00")]);
      expect(withDebit).toMatchObject({ costMissing: true, commissionStatus: "cost-missing" });
    });

    it("the flag arriving as a string or a boolean from the driver reads the same (only a true 1 counts)", async () => {
      expect((await monthWith([{ ...sale("a2", "A", "10000.00", "0.00"), fromDebitNote: "1" }])).costMissing).toBe(false);
      expect((await monthWith([{ ...sale("a2", "A", "10000.00", "0.00"), fromDebitNote: true }])).costMissing).toBe(false);
      expect((await monthWith([{ ...sale("a2", "A", "10000.00", "0.00"), fromDebitNote: "0" }])).costMissing).toBe(true);
      expect((await monthWith([sale("a2", "A", "10000.00", "0.00")])).costMissing).toBe(true);
    });
  });

  describe("commissionCosts / commissionCostsFor", () => {
    const SALES = [
      { id: "c1", dealId: "C", saleDate: "2026-12-10", invoiceRef: "INV2026120003", totalAmount: "700000.00", costAmount: "407500.00", fromDebitNote: 0 },
      { id: "c2", dealId: "C", saleDate: "2026-12-20", invoiceRef: "INV2026120010", totalAmount: "300000.00", costAmount: "0.00", fromDebitNote: 0 },
      { id: "dn", dealId: "C", saleDate: "2026-12-28", invoiceRef: "DN2026120001", totalAmount: "10000.00", costAmount: "0.00", fromDebitNote: 1 },
    ];
    const install = () =>
      vi.mocked(query).mockImplementation(
        route([
          [/FROM acc_documents WHERE id = \?/, () => [{ id: "C", docType: "SO", customerPoNo: "PO-C" }]],
          [/FROM sales_records sr/, () => SALES],
          [/FROM sales_record_items/, () => [{ id: "i1", salesRecordId: "c1", productName: "เครื่องชั่ง A", qty: 2, costAmount: "400000.00" }]],
          [/FROM sale_cost_items/, () => []],
        ]) as never
      );

    it("both reads ask whether a debit note made each sale", async () => {
      install();
      await commissionCosts("C");
      await commissionCostsFor([{ id: "C", customerPoNo: "PO-C" }]);
      const salesQueries = calls.filter((c) => /FROM sales_records sr/.test(c.sql));
      expect(salesQueries).toHaveLength(2);
      for (const q of salesQueries) expect(q.sql).toContain(DEBIT_EXISTS);
    });

    it("its delivery: `debit: true`, not a credit note, not waiting for cost — its sales count in the PO's totals at once", async () => {
      install();
      const [d1, d2, dn] = (await commissionCosts("C"))!.deliveries;
      expect(dn).toMatchObject({ saleId: "dn", invoiceRef: "DN2026120001", debit: true, credit: false, salesSatang: baht(10_000), costSatang: 0, profitSatang: baht(10_000), costMissing: false });
      // The ordinary deliveries are as they were — and the one with no cost still waits.
      expect(d1).toMatchObject({ debit: false, costMissing: false });
      expect(d2).toMatchObject({ debit: false, costMissing: true });
      expect((await commissionCosts("C"))!.totals).toEqual({
        salesSatang: baht(710_000),
        costSatang: baht(400_000),
        profitSatang: baht(310_000),
        notCountedSatang: 0,
        waitingCostSalesSatang: baht(300_000),
      });
    });

    it("the same for many POs at once", async () => {
      install();
      const out = await commissionCostsFor([{ id: "C", customerPoNo: "PO-C" }]);
      expect(out.C.deliveries.map((d) => [d.invoiceRef, d.debit, d.costMissing])).toEqual([
        ["INV2026120003", false, false],
        ["INV2026120010", false, true],
        ["DN2026120001", true, false],
      ]);
      expect(out.C.totals.profitSatang).toBe(baht(310_000));
      expect(out.C.totals.waitingCostSalesSatang).toBe(baht(300_000));
    });

    it("its cost, once typed, is deducted: the delivery's profit is its sale less it", async () => {
      vi.mocked(query).mockImplementation(
        route([
          [/FROM acc_documents WHERE id = \?/, () => [{ id: "C", docType: "SO", customerPoNo: "PO-C" }]],
          [/FROM sales_records sr/, () => [{ ...SALES[2], costAmount: "4000.00" }]],
          [/FROM sales_record_items/, () => [{ id: "i9", salesRecordId: "dn", productName: "ค่าติดตั้ง", qty: 0, costAmount: "4000.00" }]],
          [/FROM sale_cost_items/, () => []],
        ]) as never
      );
      const [dn] = (await commissionCosts("C"))!.deliveries;
      expect(dn).toMatchObject({ debit: true, salesSatang: baht(10_000), costSatang: baht(4_000), profitSatang: baht(6_000), costMissing: false });
    });
  });
});

// The owner, 2026-12-18: a credit note (ใบลดหนี้) gets "กำไรลดไปเท่าไหร่" — how much profit it really took (0 .. its amount,
// ex VAT; schema v70, sales_records.creditProfitLoss). Blank = the full credit comes off the profit, exactly as before — and
// a credit never waits for a cost. With a loss typed, the credit's counted cost is total + loss (so profit = −loss) and its
// stored cost / cost rows are not counted. The month's loop and poCostsOf must agree.
describe("a credit note's profit loss (v70)", () => {
  const PO = [po("A", "2026-11-03", "ford")];
  const ONE_LINE = [line("A", 1, 1)];
  const PAID = [inv("A", 1_070_000, 1_070_000)];
  /** A's delivery (100,000 less 20,000 cost) and a credit note of 1,000.00 — its loss as given (undefined = column NULL / absent). */
  const credit = (loss: string | null | undefined, extra: Record<string, unknown> = {}) => ({
    ...sale("cn1", "A", "-1000.00", "0.00"),
    ...(loss === undefined ? {} : { creditProfitLoss: loss }),
    ...extra,
  });
  const monthOf = async (sales: unknown[], more: { payouts?: unknown[] } = {}) => {
    install({ pos: PO, lines: ONE_LINE, invoices: PAID, sales, ...more });
    return (await commissionMonth("2026-11"))!.rows[0];
  };
  const DELIVERY = sale("a1", "A", "100000.00", "20000.00");

  it("all three sales reads select the column", async () => {
    await commissionMonth("2026-11");
    expect(calls.find((c) => /FROM sales_records sr/.test(c.sql))!.sql).toMatch(/\bsr\.creditProfitLoss\b/);
    calls = [];
    install();
    vi.mocked(query).mockImplementation(
      route([
        [/FROM acc_documents WHERE id = \?/, () => [{ id: "A", docType: "SO", customerPoNo: "PO-A" }]],
        [/FROM sales_records sr/, () => []],
      ]) as never
    );
    await commissionCosts("A");
    await commissionCostsFor([{ id: "A", customerPoNo: "PO-A" }]);
    const reads = calls.filter((c) => /FROM sales_records sr/.test(c.sql));
    expect(reads).toHaveLength(2);
    for (const r of reads) expect(r.sql).toMatch(/\bsr\.creditProfitLoss\b/);
  });

  it("blank (NULL, or a driver that leaves the key out): the full credit comes off the profit, as before", async () => {
    for (const blank of [undefined, null]) {
      const r = await monthOf([DELIVERY, credit(blank)]);
      expect(r).toMatchObject({ salesSatang: baht(99_000), costSatang: baht(20_000), profitSatang: baht(79_000), costMissing: false });
    }
  });

  it("a loss typed: only that much comes off the profit — the credit's cost is total + loss, so profit = −loss", async () => {
    const r = await monthOf([DELIVERY, credit("300.00")]);
    expect(r).toMatchObject({ salesSatang: baht(99_000), costSatang: baht(19_300), profitSatang: baht(79_700), costMissing: false });
    // 79,700 on the first step (27% / 23%), the company keeps the rest.
    expect(r).toMatchObject({ fordSatang: baht(21_519), torSatang: baht(18_331), companySatang: baht(39_850) });
  });

  it("a loss of 0.00 is a real answer: the goods came back whole, the credit takes nothing off the profit", async () => {
    const r = await monthOf([DELIVERY, credit("0.00")]);
    expect(r).toMatchObject({ profitSatang: baht(80_000), costSatang: baht(19_000) });
  });

  it("the whole credit as the loss is the same as blank", async () => {
    const r = await monthOf([DELIVERY, credit("1000.00")]);
    expect(r).toMatchObject({ profitSatang: baht(79_000), costSatang: baht(20_000) });
  });

  it("with a loss typed the credit sale's own stored cost and cost rows (ค่าคอม too) are NOT counted; without, they are, as before", async () => {
    // A stray cost of 400.00 on the credit sale, 100.00 of it a ค่าคอมมิชชั่น row.
    const stray = { costAmount: "400.00", commissionCost: "100.00" };
    expect(await monthOf([DELIVERY, credit("300.00", stray)])).toMatchObject({ profitSatang: baht(79_700), costSatang: baht(19_300) });
    expect(await monthOf([DELIVERY, credit(null, stray)])).toMatchObject({ profitSatang: baht(78_700), costSatang: baht(20_300) });
  });

  it("a credit never waits for a cost, blank or not: the PO stays payable, nothing held back", async () => {
    for (const loss of [undefined, "300.00"]) {
      const r = await monthOf([DELIVERY, credit(loss)]);
      expect(r).toMatchObject({ costMissing: false, commissionStatus: "payable" });
    }
  });

  it("a loss on a sale that is not a credit is ignored — the stored cost is counted", async () => {
    const r = await monthOf([{ ...DELIVERY, creditProfitLoss: "300.00" }]);
    expect(r).toMatchObject({ profitSatang: baht(80_000), costSatang: baht(20_000) });
  });

  it("a PO already marked paid: what was paid stays locked and the change shows as a difference", async () => {
    // Paid 21,330 / 18,170 while the credit was blank (profit 79,000); the loss typed afterwards makes it 79,700.
    const paid = { id: "pay-A", salesOrderId: "A", kind: "ford", profitSatang: baht(79_000), fordSatang: baht(21_330), torSatang: baht(18_170), companySatang: baht(39_500), paidDate: "2026-11-24", createdBy: "admin" };
    const r = await monthOf([DELIVERY, credit("300.00")], { payouts: [paid] });
    expect(r.commissionStatus).toBe("paid");
    expect(r.payout).toMatchObject({ fordSatang: baht(21_330), torSatang: baht(18_170) });
    expect([r.differenceFordSatang, r.differenceTorSatang]).toEqual([baht(189), baht(161)]);
  });

  describe("commissionCosts / commissionCostsFor — the per-delivery breakdown", () => {
    const SALES = (loss: string | null | undefined, cost = "0.00") => [
      { id: "a1", dealId: "A", saleDate: "2026-11-10", invoiceRef: "INV2026110001", totalAmount: "100000.00", costAmount: "20000.00", fromDebitNote: 0 },
      { id: "cn1", dealId: "A", saleDate: "2026-11-15", invoiceRef: "CN2026110001", totalAmount: "-1000.00", costAmount: cost, fromDebitNote: 0, ...(loss === undefined ? {} : { creditProfitLoss: loss }) },
    ];
    const installCosts = (sales: unknown[], costRows: unknown[] = []) =>
      vi.mocked(query).mockImplementation(
        route([
          [/FROM acc_documents WHERE id = \?/, () => [{ id: "A", docType: "SO", customerPoNo: "PO-A" }]],
          [/FROM sales_records sr/, () => sales],
          [/FROM sales_record_items/, () => [{ id: "i1", salesRecordId: "a1", productName: "เครื่องชั่ง A", qty: 1, costAmount: "20000.00" }]],
          [/FROM sale_cost_items/, () => costRows],
        ]) as never
      );

    it("a credit with a loss typed: its delivery carries the stored loss, and its counted cost and profit; the totals count them", async () => {
      installCosts(SALES("300.00"));
      const [d1, cn] = (await commissionCosts("A"))!.deliveries;
      expect(d1).toMatchObject({ credit: false, creditLossSatang: null, costSatang: baht(20_000), profitSatang: baht(80_000) });
      expect(cn).toMatchObject({ saleId: "cn1", credit: true, salesSatang: baht(-1_000), creditLossSatang: baht(300), costSatang: baht(-700), profitSatang: baht(-300), costMissing: false, storedCostSatang: 0 });
      expect((await commissionCosts("A"))!.totals).toEqual({ salesSatang: baht(99_000), costSatang: baht(19_300), profitSatang: baht(79_700), notCountedSatang: 0, waitingCostSalesSatang: 0 });
    });

    it("blank: creditLossSatang is null, the credit's cost and profit as before (the full credit off)", async () => {
      for (const blank of [undefined, null]) {
        installCosts(SALES(blank));
        const c = (await commissionCosts("A"))!;
        expect(c.deliveries[1]).toMatchObject({ credit: true, creditLossSatang: null, costSatang: 0, profitSatang: baht(-1_000) });
        expect(c.totals.profitSatang).toBe(baht(79_000));
      }
    });

    it("a loss of 0.00 is kept as 0 (not blank)", async () => {
      installCosts(SALES("0.00"));
      const cn = (await commissionCosts("A"))!.deliveries[1];
      expect(cn).toMatchObject({ creditLossSatang: 0, costSatang: baht(-1_000), profitSatang: 0 });
    });

    it("the items and cost rows of the credit are still listed as stored — but with a loss typed they are not counted", async () => {
      installCosts(SALES("300.00", "100.00"), [
        { id: "k1", salesRecordId: "cn1", costType: "other", label: "", note: "", amount: "60.00" },
        { id: "k2", salesRecordId: "cn1", costType: "commission", label: "", note: "", amount: "40.00" },
      ]);
      const cn = (await commissionCosts("A"))!.deliveries[1];
      expect(cn.costs.map((c) => [c.id, c.amountSatang, c.counted])).toEqual([["k1", baht(60), true], ["k2", baht(40), false]]);
      expect(cn).toMatchObject({ creditLossSatang: baht(300), costSatang: baht(-700), profitSatang: baht(-300), storedCostSatang: baht(100) });
    });

    it("a loss stored on a sale that is not a credit is not reported (null) and not counted", async () => {
      installCosts([{ id: "a1", dealId: "A", saleDate: "2026-11-10", invoiceRef: "INV1", totalAmount: "100000.00", costAmount: "20000.00", fromDebitNote: 0, creditProfitLoss: "300.00" }]);
      const [d] = (await commissionCosts("A"))!.deliveries;
      expect(d).toMatchObject({ credit: false, creditLossSatang: null, costSatang: baht(20_000), profitSatang: baht(80_000) });
    });

    it("commissionCostsFor reads the loss the same way", async () => {
      installCosts(SALES("300.00"));
      const out = await commissionCostsFor([{ id: "A", customerPoNo: "PO-A" }]);
      expect(out.A.deliveries[1]).toMatchObject({ creditLossSatang: baht(300), costSatang: baht(-700), profitSatang: baht(-300) });
      expect(out.A.totals.profitSatang).toBe(baht(79_700));
    });
  });

  describe("everything that reads the figures agrees", () => {
    const SALES = [
      { id: "a1", dealId: "A", saleDate: "2026-11-10", invoiceRef: "INV2026110001", totalAmount: "100000.00", costAmount: "20000.00", commissionCost: "0.00", fromDebitNote: 0 },
      { id: "cn1", dealId: "A", saleDate: "2026-11-15", invoiceRef: "CN2026110001", totalAmount: "-1000.00", costAmount: "0.00", commissionCost: "0.00", fromDebitNote: 0, creditProfitLoss: "300.00" },
    ];
    const installBoth = () =>
      vi.mocked(query).mockImplementation(
        route([
          [/FROM acc_commission_rates/, () => []],
          [/FROM acc_documents WHERE docType = 'SO' AND issueDate >= \?/, () => PO],
          [/FROM acc_document_lines/, () => ONE_LINE],
          [/docType = 'INV' AND status = 'issued' AND salesOrderId IN/, () => PAID],
          [/FROM acc_documents WHERE id = \?/, () => [{ id: "A", docType: "SO", customerPoNo: "PO-A" }]],
          [/FROM sales_records sr/, () => SALES],
          [/FROM sales_record_items/, () => [{ id: "i1", salesRecordId: "a1", productName: "เครื่องชั่ง A", qty: 1, costAmount: "20000.00" }]],
          [/FROM sale_cost_items/, () => []],
          [/salesOrderId IS NULL/, () => [{ n: 0 }]],
        ]) as never
      );

    it("the month's loop and the PO's breakdown give the same sales, cost and profit", async () => {
      installBoth();
      const row = (await commissionMonth("2026-11"))!.rows[0];
      const costs = (await commissionCosts("A"))!;
      expect(costs.totals).toMatchObject({ salesSatang: row.salesSatang, costSatang: row.costSatang, profitSatang: row.profitSatang });
      expect(row.profitSatang).toBe(baht(79_700));
    });

    it("the workbook prints the same: the PO's profit on the month sheet, and the counted profit and cost on the costs sheet", async () => {
      installBoth();
      const month = (await commissionMonth("2026-11"))!;
      const costs = await commissionCostsFor([{ id: "A", customerPoNo: "PO-A" }]);
      const sheets = commissionMonthSheets(month, costs);
      const summary = sheets.find((s) => s.name === "สรุปรายเดือน")!;
      expect(summary.rows[0]).toMatchObject({ "เลขที่ PO": "PO-A", "กำไร": 79_700 });
      const detail = sheets.find((s) => s.name === "รายละเอียดต้นทุน")!;
      expect(detail.rows.find((r) => r["การส่งของ"] === "รวม PO นี้")).toMatchObject({ "ประเภท": "กำไรที่นับ", "รายการ": "ยอดขาย 99,000.00 − ต้นทุน 19,300.00", "จำนวนเงิน": 79_700 });
    });
  });
});

// The third kind (the owner, 2026-12-18): ลูกค้าติดต่อมาเอง — flat 25 / 25, not counted in the month's ladder (the owner's
// answer), otherwise a PO like the rest: the same statuses, the same totals.
describe("commissionMonth — a ลูกค้าติดต่อมาเอง PO", () => {
  const DIRECT_POS = [po("A", "2026-11-03", "ford"), po("D", "2026-11-04", "direct"), po("B", "2026-11-10", "ford")];
  const DIRECT_LINES = ["A", "D", "B"].map((id) => line(id, 1, 1));
  const DIRECT_INVOICES = [inv("A", 8_560_000, 8_560_000), inv("D", 13_910_000, 13_910_000), inv("B", 21_400_000, 21_400_000)];
  const DIRECT_SALES = [
    sale("a1", "A", "100000.00", "20000.00"), // profit 80,000
    sale("d1", "D", "130000.00", "30000.00"), // profit 100,000
    sale("b1", "B", "200000.00", "50000.00"), // profit 150,000
  ];
  const installDirect = (m: { sales?: unknown[]; invoices?: unknown[]; payouts?: unknown[] } = {}) =>
    install({ pos: DIRECT_POS, lines: DIRECT_LINES, invoices: m.invoices ?? DIRECT_INVOICES, sales: m.sales ?? DIRECT_SALES, payouts: m.payouts });
  const rowsOf = async () => new Map((await commissionMonth("2026-11"))!.rows.map((r) => [r.id, r]));

  it("is read as 'direct' and worked out flat 25 / 25 on its profit, with no place on the ladder", async () => {
    installDirect();
    const r = await rowsOf();
    expect(r.get("D")).toMatchObject({
      kind: "direct",
      profitSatang: baht(100_000),
      countedSatang: baht(100_000),
      fordSatang: baht(25_000),
      torSatang: baht(25_000),
      companySatang: baht(50_000),
      ladderFromSatang: null,
      ladderToSatang: null,
      slices: [],
      commissionStatus: "payable",
    });
  });

  it("the ลูกค้าฟอร์ด POs of the month climb the ladder as if it were not there: A 0 → 80,000, B 80,000 → 230,000", async () => {
    installDirect();
    const r = await rowsOf();
    expect(r.get("A")).toMatchObject({ ladderFromSatang: 0, ladderToSatang: baht(80_000), fordSatang: baht(21_600), torSatang: baht(18_400), companySatang: baht(40_000) });
    expect(r.get("B")).toMatchObject({ ladderFromSatang: baht(80_000), ladderToSatang: baht(230_000), fordSatang: baht(47_000), torSatang: baht(28_000), companySatang: baht(75_000) });
  });

  it("its status follows the same rules: it waits for the customer to pay like any PO", async () => {
    installDirect({ invoices: [inv("A", 8_560_000, 8_560_000), inv("D", 13_910_000, 0), inv("B", 21_400_000, 21_400_000)] });
    expect((await rowsOf()).get("D")).toMatchObject({ kind: "direct", commissionStatus: "awaiting-payment", fordSatang: baht(25_000) });
  });

  it("the month's totals add its shares to each person's — payable now — and the company's", async () => {
    installDirect();
    const m = (await commissionMonth("2026-11"))!;
    expect(m.totals.ford).toEqual({ totalSatang: baht(93_600), paidSatang: 0, payableSatang: baht(93_600), waitingSatang: 0, differenceSatang: 0 });
    expect(m.totals.tor).toEqual({ totalSatang: baht(71_400), paidSatang: 0, payableSatang: baht(71_400), waitingSatang: 0, differenceSatang: 0 });
    expect(m.totals.companySatang).toBe(baht(165_000));
    expect(m.totals.profitSatang).toBe(baht(330_000));
    expect(m.totals.unassigned).toBe(0);
  });

  it("marked paid: what was locked is kept, and the difference since is worked out as for the others", async () => {
    const payout = { id: "pay-D", salesOrderId: "D", profitSatang: baht(100_000), fordSatang: baht(24_000), torSatang: baht(26_000), companySatang: baht(50_000), paidDate: "2026-11-24", createdBy: "admin" };
    installDirect({ payouts: [payout] });
    const d = (await rowsOf()).get("D")!;
    expect(d).toMatchObject({ commissionStatus: "paid", differenceFordSatang: baht(1_000), differenceTorSatang: baht(-1_000), paidButNot: null });
    expect(d.payout).toMatchObject({ id: "pay-D", fordSatang: baht(24_000), torSatang: baht(26_000) });
  });

  it("the month's Excel lists it as flat, outside the ladder, with the table's 25 / 25", async () => {
    installDirect();
    const sheets = commissionMonthSheets((await commissionMonth("2026-11"))!, null);
    const summary = sheets.find((s) => s.name === "สรุปรายเดือน")!;
    expect(summary.rows.find((r) => r["เลขที่ PO"] === "PO-D")).toMatchObject({ "ค่าคอมของ": "ลูกค้าติดต่อมาเอง", "ช่วงในบันได": "", "ฟอร์ด": 25_000, "พี่ต่อ": 25_000 });
    const ladder = sheets.find((s) => s.name === "ขั้นบันได")!;
    expect(ladder.rows.find((r) => r["เลขที่ PO"] === "PO-D")).toMatchObject({
      "กำไรสะสมจาก": "อัตราคงที่ ไม่อยู่ในขั้นบันได",
      "% ฟอร์ด": "25%",
      "% พี่ต่อ": "25%",
      "% บริษัท": "50%",
      "กำไรในช่วงนี้": 100_000,
    });
  });
});
