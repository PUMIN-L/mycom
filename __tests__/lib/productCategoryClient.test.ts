import { describe, it, expect, vi, afterEach } from "vitest";
import { createCategory, withCategory, CREATE_CATEGORY_FAILED, type ProductCategory } from "@/app/lib/productCategoryClient";
import { SESSION_EXPIRED_MESSAGE } from "@/app/lib/apiErrorMessage";

const ROW: ProductCategory = { id: 7, name_th: "ใหม่", name_en: "Fresh", name_zh: "新", sortOrder: 7 };

function answer(status: number, body: unknown, notJson = false) {
  const fetchMock = vi.fn(async () => ({
    ok: status < 400,
    status,
    json: async () => {
      if (notJson) throw new SyntaxError("Unexpected token <");
      return body;
    },
  }));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => vi.unstubAllGlobals());

describe("createCategory", () => {
  it("posts the three names and returns the stored row", async () => {
    const fetchMock = answer(201, ROW);
    await expect(createCategory({ th: "ใหม่", en: "Fresh", zh: "新" })).resolves.toEqual(ROW);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/products/categories");
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({ name_th: "ใหม่", name_en: "Fresh", name_zh: "新" });
  });

  it("uses the English name for an empty Chinese one", async () => {
    const fetchMock = answer(201, ROW);
    await createCategory({ th: "ใหม่", en: "Fresh", zh: "" });
    const init = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(String(init[1].body)).name_zh).toBe("Fresh");
  });

  it("a refusal throws the server's own reason", async () => {
    answer(400, { error: "ชื่อหมวดหมู่ยาวเกิน 255 ตัวอักษร" });
    await expect(createCategory({ th: "a", en: "b", zh: "" })).rejects.toThrow("ชื่อหมวดหมู่ยาวเกิน 255 ตัวอักษร");
  });

  it("a refusal with no reason, or not JSON, throws the Thai fallback", async () => {
    answer(500, {});
    await expect(createCategory({ th: "a", en: "b", zh: "" })).rejects.toThrow(CREATE_CATEGORY_FAILED);
    answer(502, null, true);
    await expect(createCategory({ th: "a", en: "b", zh: "" })).rejects.toThrow(CREATE_CATEGORY_FAILED);
  });

  it("an ended session says so, not the English word Unauthorized", async () => {
    answer(401, { error: "Unauthorized" });
    await expect(createCategory({ th: "a", en: "b", zh: "" })).rejects.toThrow(SESSION_EXPIRED_MESSAGE);
  });
});

describe("withCategory", () => {
  const OTHER: ProductCategory = { ...ROW, id: 1 };

  it("adds a category that is not in the list", () => {
    expect(withCategory([OTHER], ROW)).toEqual([OTHER, ROW]);
  });

  it("does not add one whose id is already there, and hands back the same list", () => {
    const list = [OTHER, ROW];
    expect(withCategory(list, { ...ROW })).toBe(list);
  });

  it("does not change the list it was given", () => {
    const list = [OTHER];
    withCategory(list, ROW);
    expect(list).toEqual([OTHER]);
  });
});
