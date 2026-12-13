/**
 * `formatPhone` (app/quotation/formatPhone.ts) — a Thai phone number as the quotation prints it. It used to live inside the
 * quotation page; it moved out, unchanged, so the quotation paper (quotePaper.ts) can use it too.
 */
import { describe, it, expect } from "vitest";
import { formatPhone } from "@/app/quotation/formatPhone";

describe("formatPhone", () => {
  it("ten digits (a mobile) come out as 3-3-4", () => {
    expect(formatPhone("0812345678")).toBe("081-234-5678");
    // Whatever was typed between the digits is dropped.
    expect(formatPhone("081 234 5678")).toBe("081-234-5678");
    expect(formatPhone("081-234-5678")).toBe("081-234-5678");
  });

  it("nine digits (a Bangkok landline) come out as 2-3-4", () => {
    expect(formatPhone("021234567")).toBe("02-123-4567");
    expect(formatPhone("02 123 4567")).toBe("02-123-4567");
  });

  it("anything else is left exactly as it was typed", () => {
    expect(formatPhone("12345")).toBe("12345");
    expect(formatPhone("+66 81 234 5678")).toBe("+66 81 234 5678");
    expect(formatPhone("081-234-5678 ต่อ 12")).toBe("081-234-5678 ต่อ 12");
    expect(formatPhone("")).toBe("");
  });
});
