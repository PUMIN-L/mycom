// @vitest-environment node
/**
 * The small-picture warning (lib/pictureSize.ts): the chosen file is measured in
 * the browser with createImageBitmap, and the upload goes through whatever the
 * answer is — so every failure must come out as "not small" (null), never as an
 * exception.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { SMALL_PICTURE_PX, smallPictureSize, smallPictureWarning } from "@/app/lib/pictureSize";

afterEach(() => {
  vi.unstubAllGlobals();
});

function stubBitmap(width: number, height: number) {
  const close = vi.fn();
  const create = vi.fn(async () => ({ width, height, close }));
  vi.stubGlobal("createImageBitmap", create);
  return { close, create };
}

const FILE = new Blob(["x"], { type: "image/jpeg" });

describe("smallPictureSize", () => {
  it("is 1000 px on the longer side", () => {
    expect(SMALL_PICTURE_PX).toBe(1000);
  });

  it("answers the size of a picture whose longer side is under 1000 px, and closes the bitmap", async () => {
    const { close, create } = stubBitmap(595, 842);
    expect(await smallPictureSize(FILE)).toEqual({ w: 595, h: 842 });
    expect(create).toHaveBeenCalledWith(FILE);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("judges by the LONGER side: 999 is small, 1000 is not", async () => {
    stubBitmap(999, 200);
    expect(await smallPictureSize(FILE)).toEqual({ w: 999, h: 200 });
    stubBitmap(200, 1000);
    expect(await smallPictureSize(FILE)).toBeNull();
  });

  it("answers null for a large picture, and still closes the bitmap", async () => {
    const { close } = stubBitmap(4000, 3000);
    expect(await smallPictureSize(FILE)).toBeNull();
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("answers null when the browser has no createImageBitmap", async () => {
    vi.stubGlobal("createImageBitmap", undefined);
    expect(await smallPictureSize(FILE)).toBeNull();
  });

  it("answers null for a file it cannot read — never an exception", async () => {
    vi.stubGlobal("createImageBitmap", vi.fn(async () => Promise.reject(new Error("bad image"))));
    expect(await smallPictureSize(FILE)).toBeNull();
    vi.stubGlobal("createImageBitmap", vi.fn(() => {
      throw new Error("thrown synchronously");
    }));
    expect(await smallPictureSize(FILE)).toBeNull();
  });

  it("answers null for a bitmap of no size", async () => {
    stubBitmap(0, 0);
    expect(await smallPictureSize(FILE)).toBeNull();
  });

  it("gives up, with null, on a browser that never answers — the caller waits for it after the save", async () => {
    vi.useFakeTimers();
    try {
      vi.stubGlobal("createImageBitmap", vi.fn(() => new Promise(() => undefined)));
      const answer = smallPictureSize(FILE);
      await vi.advanceTimersByTimeAsync(60_000);
      await expect(answer).resolves.toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("leaves no timer behind when it answers", async () => {
    vi.useFakeTimers();
    try {
      stubBitmap(595, 842);
      expect(await smallPictureSize(FILE)).toEqual({ w: 595, h: 842 });
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("smallPictureWarning", () => {
  const small = { w: 595, h: 842 };

  it("says nothing when no picture is small", () => {
    expect(smallPictureWarning([])).toBe("");
    expect(smallPictureWarning([null])).toBe("");
    expect(smallPictureWarning([null, null, null])).toBe("");
  });

  it("names the size when ONE picture was uploaded and it is small", () => {
    expect(smallPictureWarning([small])).toBe("ภาพนี้เล็ก (595×842) ขยายแล้วอาจไม่ชัด");
  });

  it("counts the small ones when several were uploaded at once", () => {
    expect(smallPictureWarning([small, { w: 300, h: 300 }])).toBe("มี 2 ภาพที่เล็ก ขยายแล้วอาจไม่ชัด");
    expect(smallPictureWarning([null, small, null])).toBe("มี 1 ภาพที่เล็ก ขยายแล้วอาจไม่ชัด");
  });
});
