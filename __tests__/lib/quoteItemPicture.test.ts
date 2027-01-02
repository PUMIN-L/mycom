/**
 * Where an item's picture sits on the quotation's paper and how big it is (app/quotation/itemPicture.ts).
 */
import { describe, it, expect } from "vitest";
import {
  NEW_PICTURE,
  PICTURE_POSITIONS,
  PICTURE_SIZES,
  chooseItemPicture,
  pictureLayoutOf,
  type PicturePosition,
  withNewPicture,
} from "@/app/quotation/itemPicture";

const URL = "https://img.example/a.jpg";

describe("pictureLayoutOf — what an item's two optional keys mean", () => {
  it("absent keys (an old quotation) are today's picture: under the spec, large", () => {
    expect(pictureLayoutOf({})).toEqual({ position: "below", size: "large" });
  });
  it.each(["right", "name", "below"] as const)("position %s is read", (p) => {
    expect(pictureLayoutOf({ imagePosition: p }).position).toBe(p);
  });
  it.each(["small", "medium", "large"] as const)("size %s is read", (s) => {
    expect(pictureLayoutOf({ imageSize: s }).size).toBe(s);
  });
  it("anything unknown reads as absent", () => {
    for (const bad of ["", "left", 1, null, {}, "Right"]) {
      expect(pictureLayoutOf({ imagePosition: bad, imageSize: bad }), String(bad)).toEqual({ position: "below", size: "large" });
    }
  });
});

describe("the choices", () => {
  it("a new line starts right of the spec, medium", () => {
    expect(NEW_PICTURE).toEqual({ imagePosition: "right", imageSize: "medium" });
  });
  it("are numbered 1, 2, 3 in that order, each with a name and two explaining lines", () => {
    expect(PICTURE_POSITIONS.map((p) => [p.number, p.value, p.label])).toEqual([
      [1, "right", "ขวาของสเปค"],
      [2, "name", "ใต้ชื่อเครื่อง"],
      [3, "below", "ใต้สเปค"],
    ]);
    for (const p of PICTURE_POSITIONS) expect(p.lines).toHaveLength(2);
    expect(PICTURE_SIZES.map((s) => [s.value, s.label])).toEqual([["small", "เล็ก"], ["medium", "กลาง"], ["large", "ใหญ่"]]);
  });
});

describe("withNewPicture — a picture put on a line", () => {
  const fill = { imageUrl: URL, imageUploaded: true };
  it("on a line with no picture and neither key, the new default comes with it", () => {
    expect(withNewPicture({ imageUrl: "" }, fill)).toEqual({ ...fill, ...NEW_PICTURE });
  });
  it.each([
    ["has a picture already", { imageUrl: URL }],
    ["has a position", { imageUrl: "", imagePosition: "below" as const }],
    ["has a size", { imageUrl: "", imageSize: "small" as const }],
  ])("a line that %s keeps what it has", (_what, item) => {
    expect(withNewPicture(item, fill)).toEqual(fill);
  });
  it("a fill with no picture adds nothing", () => {
    expect(withNewPicture({ imageUrl: "" }, { imageUrl: "", name: "x" })).toEqual({ imageUrl: "", name: "x" });
  });
});

describe("chooseItemPicture — a chip or the guide", () => {
  const old: { id: string; imageUrl: string; imagePosition?: PicturePosition } = { id: "a", imageUrl: URL };
  it("writes only the key chosen", () => {
    expect(chooseItemPicture(old, { imagePosition: "right" })).toEqual({ ...old, imagePosition: "right" });
    expect(chooseItemPicture(old, { imageSize: "small" })).toEqual({ ...old, imageSize: "small" });
  });
  it("what is already in effect changes nothing: the very same object", () => {
    expect(chooseItemPicture(old, { imagePosition: "below" })).toBe(old);
    expect(chooseItemPicture(old, { imageSize: "large" })).toBe(old);
  });
});
