// @vitest-environment node
/**
 * "กำไรลดไปเท่าไหร่" of a credit note (lib/accounting/creditLossRules.ts, ARCHITECTURE.md §8h) — pure rules:
 *  • the cost the commission counts for a sale: a credit with a loss typed counts exactly that loss off the profit
 *    (cost = total + loss, so profit = total − cost = −loss); blank = as stored (the full credit comes off);
 *  • what a request is (never throws on odd JSON), what is wrong with a loss, the one line the PO's history keeps.
 * Money in whole satang.
 */
import { describe, it, expect, vi } from "vitest";

vi.mock("@/app/lib/db", () => ({ query: vi.fn(), withTransaction: vi.fn() }));
import { AUDIT_DETAIL_MAX } from "@/app/lib/accounting/audit";
import {
  cleanCreditLossEdit,
  creditCostSatang,
  creditLossDetail,
  creditLossProblems,
  lossSatangOfColumn,
} from "@/app/lib/accounting/creditLossRules";

const baht = (n: number) => Math.round(n * 100);

describe("creditCostSatang — the cost the commission counts for a sale", () => {
  it("a credit with a loss typed: cost = total + loss, so the profit (total − cost) is exactly minus the loss", () => {
    const total = baht(-1_000);
    const cost = creditCostSatang(total, 0, baht(300));
    expect(cost).toBe(baht(-700));
    expect(total - cost).toBe(baht(-300));
  });

  it("a loss of 0 counts too: the credit takes nothing off the profit", () => {
    const total = baht(-1_000);
    expect(total - creditCostSatang(total, 0, 0)).toBe(0);
  });

  it("the whole credit as the loss is the same as today's full amount off", () => {
    const total = baht(-1_000);
    expect(total - creditCostSatang(total, 0, baht(1_000))).toBe(total);
  });

  it("with the override the stored cost (cost rows, ค่าคอม rows included) is NOT counted — the loss is the whole answer", () => {
    const total = baht(-1_000);
    expect(creditCostSatang(total, baht(250), baht(300))).toBe(baht(-700));
    expect(creditCostSatang(total, baht(-40), baht(300))).toBe(baht(-700));
  });

  it("a credit with NO loss typed (blank): the stored cost, as today", () => {
    expect(creditCostSatang(baht(-1_000), 0, null)).toBe(0);
    expect(creditCostSatang(baht(-1_000), baht(250), null)).toBe(baht(250));
  });

  it("a sale that is not a credit ignores a loss — the stored cost is counted", () => {
    expect(creditCostSatang(baht(50_000), baht(20_000), baht(300))).toBe(baht(20_000));
    expect(creditCostSatang(baht(50_000), baht(20_000), null)).toBe(baht(20_000));
    // A sale of 0 is not a credit either.
    expect(creditCostSatang(0, baht(5), baht(300))).toBe(baht(5));
  });
});

describe("lossSatangOfColumn — the column as the driver gives it", () => {
  it("NULL / absent / empty is blank (null); a DECIMAL is read as text into satang; 0.00 is a real 0", () => {
    expect(lossSatangOfColumn(null)).toBeNull();
    expect(lossSatangOfColumn(undefined)).toBeNull();
    expect(lossSatangOfColumn("")).toBeNull();
    expect(lossSatangOfColumn("300.00")).toBe(baht(300));
    expect(lossSatangOfColumn("0.00")).toBe(0);
    expect(lossSatangOfColumn(0)).toBe(0);
    expect(lossSatangOfColumn(1234.5)).toBe(123_450);
    expect(lossSatangOfColumn("1234.5")).toBe(123_450);
  });
});

describe("cleanCreditLossEdit — what a request is", () => {
  it("a loss, with the loss it was opened with", () => {
    expect(cleanCreditLossEdit({ saleId: " s1 ", expectedLossSatang: null, lossSatang: 30_000 })).toEqual({ saleId: "s1", expectedLossSatang: null, lossSatang: 30_000 });
    expect(cleanCreditLossEdit({ saleId: "s1", expectedLossSatang: 30_000, lossSatang: 0 })).toEqual({ saleId: "s1", expectedLossSatang: 30_000, lossSatang: 0 });
  });

  it("null means back to the full amount", () => {
    expect(cleanCreditLossEdit({ saleId: "s1", expectedLossSatang: 30_000, lossSatang: null })).toEqual({ saleId: "s1", expectedLossSatang: 30_000, lossSatang: null });
  });

  it("never throws: anything malformed gives null", () => {
    const bad: unknown[] = [
      null,
      undefined,
      "x",
      7,
      true,
      [],
      [{ saleId: "s1", expectedLossSatang: null, lossSatang: 1 }],
      {},
      { saleId: "s1" },
      { saleId: "", expectedLossSatang: null, lossSatang: 1 },
      { saleId: "   ", expectedLossSatang: null, lossSatang: 1 },
      { saleId: 5, expectedLossSatang: null, lossSatang: 1 },
      { saleId: "s1", lossSatang: 1 }, // the loss it was opened with is missing
      { saleId: "s1", expectedLossSatang: null }, // the loss is missing — never read as "back to full"
      { saleId: "s1", expectedLossSatang: "0", lossSatang: 1 },
      { saleId: "s1", expectedLossSatang: null, lossSatang: "300" },
      { saleId: "s1", expectedLossSatang: null, lossSatang: 1.5 }, // whole satang only
      { saleId: "s1", expectedLossSatang: 0.5, lossSatang: 1 },
      { saleId: "s1", expectedLossSatang: null, lossSatang: Number.NaN },
      { saleId: "s1", expectedLossSatang: null, lossSatang: Number.POSITIVE_INFINITY },
      { saleId: "s1", expectedLossSatang: null, lossSatang: 2 ** 60 },
      { saleId: "s1", expectedLossSatang: undefined, lossSatang: 1 },
    ];
    for (const body of bad) expect(() => cleanCreditLossEdit(body), JSON.stringify(body)).not.toThrow();
    for (const body of bad) expect(cleanCreditLossEdit(body), JSON.stringify(body)).toBeNull();
  });

  it("a hostile object (a getter that throws, a null prototype) does not throw either", () => {
    const hostile = {
      get saleId(): string {
        throw new Error("boom");
      },
    };
    expect(() => cleanCreditLossEdit(hostile)).not.toThrow();
    expect(cleanCreditLossEdit(hostile)).toBeNull();
    const bare = Object.assign(Object.create(null), { saleId: "s1", expectedLossSatang: null, lossSatang: 100 });
    expect(cleanCreditLossEdit(bare)).toEqual({ saleId: "s1", expectedLossSatang: null, lossSatang: 100 });
  });

  it("a negative figure is a request (so it can be refused in Thai by creditLossProblems), not malformed", () => {
    expect(cleanCreditLossEdit({ saleId: "s1", expectedLossSatang: null, lossSatang: -100 })).toEqual({ saleId: "s1", expectedLossSatang: null, lossSatang: -100 });
  });
});

describe("creditLossProblems — what is wrong with a loss, in Thai", () => {
  it("nothing for a blank (back to full), 0, and anything up to the credit's amount — the amount itself included", () => {
    expect(creditLossProblems(null, baht(1_000))).toEqual([]);
    expect(creditLossProblems(0, baht(1_000))).toEqual([]);
    expect(creditLossProblems(1, baht(1_000))).toEqual([]);
    expect(creditLossProblems(baht(1_000), baht(1_000))).toEqual([]);
  });

  it("a negative loss", () => {
    expect(creditLossProblems(-1, baht(1_000))).toEqual(["กำไรที่ลดต้องไม่ติดลบ"]);
    expect(creditLossProblems(baht(-500), baht(1_000))).toEqual(["กำไรที่ลดต้องไม่ติดลบ"]);
  });

  it("more than the credit: says how much the credit is, as the screen formats money", () => {
    expect(creditLossProblems(baht(1_000) + 1, baht(1_000))).toEqual(["กำไรที่ลดต้องไม่เกินยอดใบลดหนี้ (1,000.00 บาท)"]);
    expect(creditLossProblems(baht(5_000), baht(1_234_567.8))).toEqual([]);
    expect(creditLossProblems(baht(2_000_000), baht(1_234_567.8))).toEqual(["กำไรที่ลดต้องไม่เกินยอดใบลดหนี้ (1,234,567.80 บาท)"]);
  });
});

describe("creditLossDetail — the line the PO's history keeps", () => {
  it("blank → a figure: เต็มจำนวน, then the amount", () => {
    expect(creditLossDetail({ invoiceRef: "CN-001", beforeSatang: null, afterSatang: baht(300), creditSatang: baht(1_000) })).toBe(
      "ใบลดหนี้ CN-001: กำไรที่ลด เต็มจำนวน 1,000.00 → 300.00"
    );
  });

  it("a figure → a figure", () => {
    expect(creditLossDetail({ invoiceRef: "CN-001", beforeSatang: baht(300), afterSatang: 0, creditSatang: baht(1_000) })).toBe("ใบลดหนี้ CN-001: กำไรที่ลด 300.00 → 0.00");
  });

  it("a figure → blank: back to เต็มจำนวน, with the credit's amount", () => {
    expect(creditLossDetail({ invoiceRef: "CN-001", beforeSatang: baht(300), afterSatang: null, creditSatang: baht(1_000) })).toBe(
      "ใบลดหนี้ CN-001: กำไรที่ลด 300.00 → เต็มจำนวน 1,000.00"
    );
  });

  it("a credit with no number is still named", () => {
    expect(creditLossDetail({ invoiceRef: "", beforeSatang: null, afterSatang: baht(1), creditSatang: baht(10) })).toMatch(/^ใบลดหนี้ \(ไม่มีเลขที่\): กำไรที่ลด เต็มจำนวน 10\.00 → 1\.00$/);
  });

  it("stays under the audit log's limit even for a very long number", () => {
    const line = creditLossDetail({ invoiceRef: "X".repeat(5_000), beforeSatang: baht(300), afterSatang: null, creditSatang: baht(999_999_999) });
    expect(line.length).toBeLessThan(AUDIT_DETAIL_MAX);
  });
});
