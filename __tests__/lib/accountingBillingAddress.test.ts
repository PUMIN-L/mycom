/**
 * The billing note's address breaks to a new line at the district (the owner,
 * 2026-12-08): "ตั้งแต่ อำเภอ ให้ลงมาบรรทัดใหม่ให้มาอยู่หน้า 11000" — so the postcode
 * is not left alone on a line of its own. The same rule for the customer's address:
 * "อำเภอ" (or "อ."), and for a Bangkok address "เขต" — which is where FlowAccount's
 * sample breaks the customer's address too. The helper runs AFTER spaceAddressLabels
 * (it also copes with the unspaced text) and only on this paper.
 */
import { describe, it, expect } from "vitest";
import { breakAtDistrict } from "@/app/lib/accounting/billingAddress";
import { spaceAddressLabels } from "@/app/lib/thaiAddressSpacing";

describe("breakAtDistrict — อำเภอ", () => {
  it("the seller's address: line 1 stops before อำเภอ, line 2 holds the district, the province and the postcode", () => {
    expect(breakAtDistrict("93 ถนน งามวงศ์วาน ตำบล บางเขน อำเภอ เมืองนนทบุรี จ. นนทบุรี 11000")).toBe(
      "93 ถนน งามวงศ์วาน ตำบล บางเขน\nอำเภอ เมืองนนทบุรี จ. นนทบุรี 11000",
    );
  });

  it("the text as it is stored (no space after the label words) breaks the same way", () => {
    expect(breakAtDistrict("93 ถนนงามวงศ์วาน ตำบลบางเขน อำเภอเมืองนนทบุรี จ.นนทบุรี 11000")).toBe(
      "93 ถนนงามวงศ์วาน ตำบลบางเขน\nอำเภอเมืองนนทบุรี จ.นนทบุรี 11000",
    );
  });

  it("after spaceAddressLabels (the order the paper uses) the result is the same text, broken", () => {
    const stored = "93 ถนนงามวงศ์วาน ตำบลบางเขน อำเภอเมืองนนทบุรี จ.นนทบุรี 11000";
    expect(breakAtDistrict(spaceAddressLabels(stored))).toBe("93 ถนน งามวงศ์วาน ตำบล บางเขน\nอำเภอ เมืองนนทบุรี จ. นนทบุรี 11000");
  });

  it("the whitespace before the marker IS the break: no trailing space on line 1, no leading space on line 2, however many spaces there were", () => {
    const out = breakAtDistrict("ตำบล บางเขน    อำเภอ เมือง จ. นนทบุรี");
    expect(out).toBe("ตำบล บางเขน\nอำเภอ เมือง จ. นนทบุรี");
    expect(out.split("\n").every((line) => line === line.trim())).toBe(true);
  });
});

describe("breakAtDistrict — อ. (the short form)", () => {
  it("อ. before a name breaks, spaced or not", () => {
    expect(breakAtDistrict("12 ต.บางเขน อ.เมืองนนทบุรี จ.นนทบุรี 11000")).toBe("12 ต.บางเขน\nอ.เมืองนนทบุรี จ.นนทบุรี 11000");
    expect(breakAtDistrict("12 ต. บางเขน อ. เมืองนนทบุรี จ. นนทบุรี 11000")).toBe("12 ต. บางเขน\nอ. เมืองนนทบุรี จ. นนทบุรี 11000");
  });

  it("อ.ส.ม. (another abbreviation) is not a district — and a real อ. after it still breaks", () => {
    expect(breakAtDistrict("ห้อง อ.ส.ม. 5 ถนน สุขุมวิท")).toBe("ห้อง อ.ส.ม. 5 ถนน สุขุมวิท");
    expect(breakAtDistrict("ห้อง อ.ส.ม. ต. บางเขน อ. เมือง จ. นนทบุรี")).toBe("ห้อง อ.ส.ม. ต. บางเขน\nอ. เมือง จ. นนทบุรี");
  });

  it("an อ. inside a word is not a marker", () => {
    expect(breakAtDistrict("12 ถนน ซอ.เมือง จ. นนทบุรี")).toBe("12 ถนน ซอ.เมือง จ. นนทบุรี");
  });
});

describe("breakAtDistrict — เขต, for Bangkok only", () => {
  it("a Bangkok address (spaced, as spaceAddressLabels returns it) breaks before เขต — as the sample's customer does", () => {
    expect(breakAtDistrict("157,159 ซอย เทียนทะเล 26 แยก 6 ถนน บางขุนเทียน-ชายทะเล แขวง ท่าข้าม เขต บางขุนเทียน กรุงเทพมหานคร 10150")).toBe(
      "157,159 ซอย เทียนทะเล 26 แยก 6 ถนน บางขุนเทียน-ชายทะเล แขวง ท่าข้าม\nเขต บางขุนเทียน กรุงเทพมหานคร 10150",
    );
  });

  it("unspaced too", () => {
    expect(breakAtDistrict("157,159 ซอยเทียนทะเล 26 แขวงท่าข้าม เขตบางขุนเทียน กรุงเทพมหานคร 10150")).toBe(
      "157,159 ซอยเทียนทะเล 26 แขวงท่าข้าม\nเขตบางขุนเทียน กรุงเทพมหานคร 10150",
    );
  });

  it("กรุงเทพฯ and กทม. count as Bangkok", () => {
    expect(breakAtDistrict("1 ถนน สีลม แขวง สีลม เขต บางรัก กรุงเทพฯ 10500")).toBe("1 ถนน สีลม แขวง สีลม\nเขต บางรัก กรุงเทพฯ 10500");
    expect(breakAtDistrict("1 ถนน สีลม แขวง สีลม เขต บางรัก กทม. 10500")).toBe("1 ถนน สีลม แขวง สีลม\nเขต บางรัก กทม. 10500");
  });

  it("outside Bangkok เขต is not a district: no break", () => {
    const a = "99 ถนน สุขุมวิท เขต พัฒนาพิเศษ จังหวัด ชลบุรี 20150";
    expect(breakAtDistrict(a)).toBe(a);
  });

  it("เขตอุตสาหกรรม and เขตประกอบการ are places, not the district — even in Bangkok", () => {
    const a = "9 ถนน บางนา-ตราด เขตอุตสาหกรรม แขวง บางนา กรุงเทพมหานคร 10260";
    expect(breakAtDistrict(a)).toBe(a);
    const b = "9 ถนน บางนา-ตราด เขต ประกอบการ อุตสาหกรรม กรุงเทพมหานคร 10260";
    expect(breakAtDistrict(b)).toBe(b);
  });

  it("เขต inside a word is not a marker", () => {
    const a = "55 บ้านเขตร แขวง ท่าข้าม กรุงเทพมหานคร 10150";
    expect(breakAtDistrict(a)).toBe(a);
  });

  it("a Bangkok address with an อำเภอ-less form and a real อำเภอ before เขต: the first marker wins", () => {
    expect(breakAtDistrict("1 หมู่ 2 อำเภอ เมือง เขต บางรัก กรุงเทพมหานคร")).toBe("1 หมู่ 2\nอำเภอ เมือง เขต บางรัก กรุงเทพมหานคร");
  });
});

describe("breakAtDistrict — when it leaves the text alone", () => {
  it("no marker: unchanged; empty: empty", () => {
    const a = "93 ถนน งามวงศ์วาน ตำบล บางเขน จ. นนทบุรี 11000";
    expect(breakAtDistrict(a)).toBe(a);
    expect(breakAtDistrict("")).toBe("");
  });

  it("a marker at the very start is no break (nothing is above it) — with or without leading spaces", () => {
    expect(breakAtDistrict("อำเภอ เมือง จ. นนทบุรี 11000")).toBe("อำเภอ เมือง จ. นนทบุรี 11000");
    expect(breakAtDistrict("  อำเภอ เมือง จ. นนทบุรี")).toBe("  อำเภอ เมือง จ. นนทบุรี");
  });

  it("a marker that already starts a line: no second break (and not a blank line)", () => {
    const a = "93 ถนน งามวงศ์วาน ตำบล บางเขน\nอำเภอ เมือง จ. นนทบุรี 11000";
    expect(breakAtDistrict(a)).toBe(a);
    const b = "93 ถนน งามวงศ์วาน ตำบล บางเขน \n อำเภอ เมือง จ. นนทบุรี 11000";
    expect(breakAtDistrict(b)).toBe(b);
  });

  it("an address that already has its own line break above the marker is the writer's layout: untouched", () => {
    const a = "93 ถนน งามวงศ์วาน\nตำบล บางเขน อำเภอ เมือง จ. นนทบุรี 11000";
    expect(breakAtDistrict(a)).toBe(a);
  });

  it("a line break only BELOW the marker does not stop the break above it", () => {
    expect(breakAtDistrict("93 ถนน งามวงศ์วาน ตำบล บางเขน อำเภอ เมือง\nจ. นนทบุรี 11000")).toBe(
      "93 ถนน งามวงศ์วาน ตำบล บางเขน\nอำเภอ เมือง\nจ. นนทบุรี 11000",
    );
  });

  it("two markers: only the first breaks", () => {
    expect(breakAtDistrict("1 ต. ก อำเภอ ข อ. ค จ. ง")).toBe("1 ต. ก\nอำเภอ ข อ. ค จ. ง");
  });

  it("is idempotent: breaking a broken address changes nothing", () => {
    for (const a of [
      "93 ถนน งามวงศ์วาน ตำบล บางเขน อำเภอ เมืองนนทบุรี จ. นนทบุรี 11000",
      "157,159 ซอย เทียนทะเล 26 แขวง ท่าข้าม เขต บางขุนเทียน กรุงเทพมหานคร 10150",
    ]) {
      const once = breakAtDistrict(a);
      expect(breakAtDistrict(once)).toBe(once);
    }
  });
});

describe("the shared helper stays as it was", () => {
  it("spaceAddressLabels (the invoice's, the receipt's and the credit note's address) never adds a line break", () => {
    expect(spaceAddressLabels("93 ถนนงามวงศ์วาน ตำบลบางเขน อำเภอเมืองนนทบุรี จ.นนทบุรี 11000")).not.toContain("\n");
  });
});
