/**
 * What an invoice comes to NOW (lib/accounting/netTotal.ts) — pure, the one SQL form of the figure:
 * its own total, less its credit notes, plus its debit notes (the owner, 2026-12-11: a debit note adds to the
 * original invoice). `p` is a table alias with its dot ("i."), or nothing. Every place that asks what an invoice
 * owes uses these instead of writing `totalSatang - creditedSatang` by hand.
 */
import { describe, it, expect } from "vitest";
import { netTotalSql, netVatSql, overpaidSql, owingSql } from "@/app/lib/accounting/netTotal";

describe("netTotalSql", () => {
  it("is the total less what its credit notes took off, plus what its debit notes added", () => {
    expect(netTotalSql()).toBe("(totalSatang - creditedSatang + debitedSatang)");
  });

  it("takes a table alias with its dot", () => {
    expect(netTotalSql("i.")).toBe("(i.totalSatang - i.creditedSatang + i.debitedSatang)");
    expect(netTotalSql("d.")).toBe("(d.totalSatang - d.creditedSatang + d.debitedSatang)");
  });

  it("an empty prefix is no prefix", () => {
    expect(netTotalSql("")).toBe(netTotalSql());
  });

  it("is wrapped in brackets — so it can be added to, subtracted from or compared as one figure", () => {
    expect(netTotalSql().startsWith("(")).toBe(true);
    expect(netTotalSql().endsWith(")")).toBe(true);
    expect(`SUM(${netTotalSql("i.")} - i.paidSatang)`).toBe("SUM((i.totalSatang - i.creditedSatang + i.debitedSatang) - i.paidSatang)");
  });
});

describe("netVatSql", () => {
  it("is the VAT less what its credit notes took off, plus what its debit notes added", () => {
    expect(netVatSql()).toBe("(vatSatang - creditedVatSatang + debitedVatSatang)");
    expect(netVatSql("i.")).toBe("(i.vatSatang - i.creditedVatSatang + i.debitedVatSatang)");
  });
});

describe("owingSql", () => {
  it("it still owes something: paid is below what it comes to now", () => {
    expect(owingSql()).toBe("paidSatang < (totalSatang - creditedSatang + debitedSatang)");
    expect(owingSql("i.")).toBe("i.paidSatang < (i.totalSatang - i.creditedSatang + i.debitedSatang)");
  });

  it("is built from the net total — the same text, so the two can never drift apart", () => {
    expect(owingSql("x.")).toContain(netTotalSql("x."));
  });
});

describe("overpaidSql", () => {
  it("it was paid more than it now comes to — money to hand back", () => {
    expect(overpaidSql()).toBe("paidSatang > (totalSatang - creditedSatang + debitedSatang)");
    expect(overpaidSql("i.")).toBe("i.paidSatang > (i.totalSatang - i.creditedSatang + i.debitedSatang)");
  });

  it("is built from the net total too", () => {
    expect(overpaidSql("x.")).toContain(netTotalSql("x."));
  });
});

describe("the prefix is only ever the alias", () => {
  it("every column in every form carries it, none is left bare", () => {
    for (const make of [netTotalSql, netVatSql, owingSql, overpaidSql]) {
      const sql = make("i.");
      // Take out the alias'd columns: nothing that looks like a column may remain.
      expect(sql.replace(/i\.\w+/g, "").match(/[A-Za-z]/g), sql).toBeNull();
    }
  });
});
