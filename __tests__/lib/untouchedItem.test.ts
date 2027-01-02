/**
 * Is a quotation line still exactly as "+ รายการพิมพ์เอง" made it
 * (app/quotation/untouchedItem.ts)? The builder fills such a line with a
 * catalog product instead of leaving it empty above the new one.
 */
import { describe, it, expect } from "vitest";
import { blankItemFields, isUntouchedItem } from "@/app/quotation/untouchedItem";

/** A line as `newItem()` in the page makes it. */
const fresh = () => ({ id: "a", ...blankItemFields() });

describe("blankItemFields — what a new line starts with", () => {
  it("is one piece, เครื่อง, no price, nothing typed, no picture", () => {
    expect(blankItemFields()).toEqual({
      name: "",
      description: "",
      imageUrl: "",
      imageUploaded: false,
      qty: 1,
      unit: "เครื่อง",
      unitPrice: 0,
      imagePosition: "right",
      imageSize: "medium",
    });
  });

  it("hands out a new object each time", () => {
    expect(blankItemFields()).not.toBe(blankItemFields());
  });
});

describe("isUntouchedItem", () => {
  it("the picture's position and size are no touch: chosen, changed or absent", () => {
    expect(isUntouchedItem({ ...fresh(), imagePosition: "below", imageSize: "large" } as unknown as ReturnType<typeof fresh>)).toBe(true);
    const old = { id: "a", ...blankItemFields() } as Record<string, unknown>;
    delete old.imagePosition;
    delete old.imageSize;
    expect(isUntouchedItem(old as unknown as Parameters<typeof isUntouchedItem>[0])).toBe(true);
  });

  it("is true for a line fresh from a new-line button, whatever its id", () => {
    expect(isUntouchedItem(fresh())).toBe(true);
    const other = { ...fresh(), id: "something-else" };
    expect(isUntouchedItem(other)).toBe(true);
  });

  it("is true when the keys a saved line may lack are simply absent or undefined", () => {
    expect(isUntouchedItem({ ...fresh(), productId: undefined, discount: undefined, discountType: undefined })).toBe(true);
  });

  it("a name or description of only spaces is still blank", () => {
    expect(isUntouchedItem({ ...fresh(), name: "   " })).toBe(true);
    expect(isUntouchedItem({ ...fresh(), description: " \n " })).toBe(true);
  });

  it("a line of an older shape with no name or description key reads as blank, not as an error", () => {
    const old = { id: "a", ...blankItemFields() } as Record<string, unknown>;
    delete old.name;
    delete old.description;
    expect(isUntouchedItem(old as unknown as Parameters<typeof isUntouchedItem>[0])).toBe(true);
  });

  it.each<[string, Record<string, unknown>]>([
    ["a name typed", { name: "เครื่องชั่ง" }],
    ["a description typed", { description: "สเปค" }],
    ["a price typed", { unitPrice: 1 }],
    ["a quantity changed", { qty: 2 }],
    ["a quantity of 0", { qty: 0 }],
    ["another unit (a chip, or typed)", { unit: "ชุด" }],
    ["the unit emptied", { unit: "" }],
    ["a catalog product behind it", { productId: "p1" }],
    ["a picture", { imageUrl: "https://img.example/a.jpg" }],
    ["an uploaded picture", { imageUploaded: true }],
    ["a discount", { discount: 100 }],
    ["a discount of 0 that was written down", { discount: 0 }],
    ["a discount kind chosen", { discountType: "percent" }],
  ])("is false once there is %s", (_what, change) => {
    expect(isUntouchedItem({ ...fresh(), ...change })).toBe(false);
  });
});
