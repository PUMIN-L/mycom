// @vitest-environment node
/**
 * The unused-picture scan (lib/orphanScan.ts) — ONE place that lists
 * Cloudinary, reads the database, matches the two and applies the guards, for
 * the scan screen and for the delete's fresh re-check alike.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("@/app/lib/session", () => ({ getSession: vi.fn() }));
vi.mock("@/app/lib/db", () => ({ query: vi.fn() }));

// The matching must use the REAL extractPublicId; only the network call is faked.
vi.mock("@/app/lib/cloudinaryHelper", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/app/lib/cloudinaryHelper")>()),
  listAllCloudinaryAssets: vi.fn(),
}));
vi.mock("cloudinary", () => ({
  v2: { config: vi.fn(), uploader: { destroy: vi.fn(), upload_stream: vi.fn() }, api: { resources: vi.fn() }, utils: {} },
}));
// The real UnreadableImageDataError, a fake reader of the database.
vi.mock("@/app/lib/imageUsageHelper", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/app/lib/imageUsageHelper")>()),
  getAllUsedImageUrls: vi.fn(),
}));

import { query } from "@/app/lib/db";
import { listAllCloudinaryAssets, type CloudinaryAsset } from "@/app/lib/cloudinaryHelper";
import { getAllUsedImageUrls, UnreadableImageDataError } from "@/app/lib/imageUsageHelper";
import { ApiError } from "@/app/lib/apiHelpers";
import { scanOrphans } from "@/app/lib/orphanScan";

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse("2026-12-10T12:00:00.000Z");
const OLD = new Date(NOW - 30 * DAY).toISOString();
const FRESH = new Date(NOW - 2 * DAY).toISOString();

const asset = (name: string, createdAt: string = OLD, resourceType = "image"): CloudinaryAsset => ({
  publicId: `samples/mycom/${name}`,
  secureUrl: `https://res.cloudinary.com/demo/${resourceType}/upload/v1/samples/mycom/${name}.jpg`,
  format: "jpg",
  bytes: 1000,
  resourceType,
  createdAt,
});

const usedUrl = (name: string) => `https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/${name}.jpg`;

function files(list: CloudinaryAsset[], used: string[] = []) {
  vi.mocked(listAllCloudinaryAssets).mockResolvedValue(list);
  vi.mocked(getAllUsedImageUrls).mockResolvedValue(new Set(used));
}

beforeEach(() => {
  vi.clearAllMocks();
  files([]);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("scanOrphans — matching", () => {
  it("a file is in use when a stored address is its secure_url", async () => {
    const a = asset("a");
    const b = asset("b");
    files([a, b], [a.secureUrl]);
    const scan = await scanOrphans(NOW);
    expect(scan.orphans.map((o) => o.publicId)).toEqual([b.publicId]);
    expect(scan.total).toBe(2);
    expect(scan.inUse).toBe(1);
    expect(scan.recentCount).toBe(0);
  });

  it("…or when the stored address differs only in version or transformation (same public id)", async () => {
    files([asset("a"), asset("b")], ["https://res.cloudinary.com/demo/image/upload/w_300,f_auto/v9/samples/mycom/a.jpg"]);
    const scan = await scanOrphans(NOW);
    expect(scan.orphans.map((o) => o.publicId)).toEqual(["samples/mycom/b"]);
  });

  it("…or a raw file (a PDF) whose public id keeps its extension", async () => {
    const pdf: CloudinaryAsset = {
      publicId: "samples/mycom/doc_x.pdf",
      secureUrl: "https://res.cloudinary.com/demo/raw/upload/v1/samples/mycom/doc_x.pdf",
      format: "pdf",
      bytes: 5000,
      resourceType: "raw",
      createdAt: OLD,
    };
    files([pdf, asset("other")], [pdf.secureUrl, usedUrl("other")]);
    const scan = await scanOrphans(NOW);
    expect(scan.orphans).toEqual([]);
    expect(scan.inUse).toBe(2);
  });

  it("…or a file whose public id, without its extension, is a stored public id", async () => {
    const cover: CloudinaryAsset = { ...asset("doc_x"), publicId: "samples/mycom/doc_x.jpg", format: "jpg" };
    files([cover, asset("zzz")], ["https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/doc_x"]);
    const scan = await scanOrphans(NOW);
    expect(scan.orphans.map((o) => o.publicId)).toEqual(["samples/mycom/zzz"]);
  });

  it("answers every file Cloudinary has as `assets`", async () => {
    const list = [asset("a"), asset("b", FRESH)];
    files(list, [usedUrl("a")]);
    expect((await scanOrphans(NOW)).assets).toEqual(list);
  });
});

describe("scanOrphans — the order: Cloudinary first, then the database", () => {
  it("a picture saved while the list was being read is then seen as used", async () => {
    const order: string[] = [];
    vi.mocked(listAllCloudinaryAssets).mockImplementation(async () => {
      order.push("cloudinary");
      return [asset("a")];
    });
    vi.mocked(getAllUsedImageUrls).mockImplementation(async () => {
      order.push("database");
      return new Set([usedUrl("a")]);
    });
    const scan = await scanOrphans(NOW);
    expect(order).toEqual(["cloudinary", "database"]);
    expect(scan.orphans).toEqual([]);
  });
});

describe("guard 4 — a file uploaded less than 7 days ago is never unused", () => {
  it("is left out of the list and counted in recentCount; not counted as in use either", async () => {
    files([asset("old-unused"), asset("fresh-unused", FRESH), asset("used", FRESH), asset("old-used")], [usedUrl("used"), usedUrl("old-used")]);
    const scan = await scanOrphans(NOW);
    expect(scan.orphans.map((o) => o.publicId)).toEqual(["samples/mycom/old-unused"]);
    expect(scan.recent.map((o) => o.publicId)).toEqual(["samples/mycom/fresh-unused"]);
    expect(scan.recentCount).toBe(1);
    expect(scan.total).toBe(4);
    expect(scan.inUse).toBe(2); // total − unused (the old unused one and the recent one)
  });

  it("7 days to the millisecond: one short is recent, exactly 7 days is listed", async () => {
    // Used files give guard 2 room: two unused of five is not "most".
    files(
      [
        asset("edge-recent", new Date(NOW - 7 * DAY + 1).toISOString()),
        asset("edge-old", new Date(NOW - 7 * DAY).toISOString()),
        asset("k1"),
        asset("k2"),
        asset("k3"),
      ],
      [usedUrl("k1"), usedUrl("k2"), usedUrl("k3")]
    );
    const scan = await scanOrphans(NOW);
    expect(scan.recent.map((o) => o.publicId)).toEqual(["samples/mycom/edge-recent"]);
    expect(scan.orphans.map((o) => o.publicId)).toEqual(["samples/mycom/edge-old"]);
  });

  it("a file with no readable date counts as recent", async () => {
    files([asset("nodate", ""), asset("baddate", "yesterday-ish"), asset("k1"), asset("k2"), asset("k3"), asset("k4")], ["k1", "k2", "k3", "k4"].map(usedUrl));
    const scan = await scanOrphans(NOW);
    expect(scan.orphans).toEqual([]);
    expect(scan.recentCount).toBe(2);
  });

  it("uses the clock when no time is given", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    files([asset("fresh", FRESH), asset("old"), asset("k1"), asset("k2")], [usedUrl("k1"), usedUrl("k2")]);
    const scan = await scanOrphans();
    expect(scan.recentCount).toBe(1);
    expect(scan.orphans.map((o) => o.publicId)).toEqual(["samples/mycom/old"]);
  });
});

describe("guard 2 — an abnormal share looks unused: refuse", () => {
  const refusal = (unused: number, total: number) =>
    `พบว่ารูปส่วนใหญ่ไม่ได้ใช้งาน (${unused} จาก ${total} ไฟล์) ซึ่งผิดปกติ ระบบจึงไม่ให้ลบ — ฐานข้อมูลอาจไม่ครบ อย่าลบไฟล์เองใน Cloudinary`;

  it("more than half unused → 409 with the exact words", async () => {
    files([asset("a"), asset("b"), asset("c")], [usedUrl("a")]);
    const error = await scanOrphans(NOW).catch((e) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(409);
    expect(error.message).toBe(refusal(2, 3));
  });

  it("exactly half unused is fine", async () => {
    files([asset("a"), asset("b"), asset("c"), asset("d")], [usedUrl("a"), usedUrl("b")]);
    const scan = await scanOrphans(NOW);
    expect(scan.orphans).toHaveLength(2);
  });

  it("recent files count as unused for this guard", async () => {
    files([asset("a", FRESH), asset("b", FRESH), asset("c", FRESH), asset("d")], [usedUrl("d")]);
    const error = await scanOrphans(NOW).catch((e) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(409);
    expect(error.message).toBe(refusal(3, 4));
  });

  it("an empty Cloudinary is not abnormal", async () => {
    files([], []);
    expect(await scanOrphans(NOW)).toMatchObject({ total: 0, inUse: 0, recentCount: 0, orphans: [] });
  });
});

describe("guard 3 — unreadable data stops the scan", () => {
  it("→ 409 with the place", async () => {
    vi.mocked(listAllCloudinaryAssets).mockResolvedValue([asset("a")]);
    vi.mocked(getAllUsedImageUrls).mockRejectedValue(new UnreadableImageDataError("contents c1"));
    const error = await scanOrphans(NOW).catch((e) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(409);
    expect(error.message).toBe("อ่านข้อมูลรูปบางรายการในฐานข้อมูลไม่ได้ (contents c1) ระบบจึงไม่ให้ลบรูป เพื่อความปลอดภัย");
  });

  it("any other failure is not disguised — it goes up as it is", async () => {
    vi.mocked(getAllUsedImageUrls).mockRejectedValue(new Error("connection lost"));
    await expect(scanOrphans(NOW)).rejects.toThrow("connection lost");
    vi.mocked(getAllUsedImageUrls).mockResolvedValue(new Set());
    vi.mocked(listAllCloudinaryAssets).mockRejectedValue(new Error("rate limited"));
    await expect(scanOrphans(NOW)).rejects.toThrow("rate limited");
  });
});

// A salesperson's signature picture is listed by the scan like every other
// file (it lives in samples/mycom/signatures, under the prefix the scan
// lists), so the database read must count it as used — otherwise the scan would
// offer a signature that is printed on quotations for deletion. This runs the
// REAL getAllUsedImageUrls against a stand-in database.
describe("a salesperson's signature picture is in use", () => {
  const signature = (createdAt: string): CloudinaryAsset => ({
    publicId: "samples/mycom/signatures/sig-somchai",
    secureUrl: "https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/signatures/sig-somchai.png",
    format: "png",
    bytes: 20_000,
    resourceType: "image",
    createdAt,
  });
  const EIGHT_DAYS_AGO = new Date(NOW - 8 * DAY).toISOString();

  /** products and salespeople answer; every other table is empty. */
  async function readRealDatabase(salespeople: { signatureUrl: string | null }[], productImages: string[]) {
    const actual = await vi.importActual<typeof import("@/app/lib/imageUsageHelper")>("@/app/lib/imageUsageHelper");
    vi.mocked(getAllUsedImageUrls).mockImplementation(actual.getAllUsedImageUrls);
    vi.mocked(query).mockImplementation((async (sql: string) => {
      if (sql.includes("FROM salespeople")) return [salespeople];
      if (sql.includes("FROM products")) return [productImages.map((image) => ({ image }))];
      return [[]];
    }) as never);
  }

  it("a signature a salesperson has — 8 days old — is NOT an orphan", async () => {
    const sig = signature(EIGHT_DAYS_AGO);
    vi.mocked(listAllCloudinaryAssets).mockResolvedValue([sig, asset("k1"), asset("k2")]);
    await readRealDatabase([{ signatureUrl: sig.secureUrl }], [usedUrl("k1"), usedUrl("k2")]);
    const scan = await scanOrphans(NOW);
    expect(scan.orphans).toEqual([]);
    expect(scan.recent).toEqual([]);
    expect(scan.inUse).toBe(3);
  });

  it("the same file that no salesperson has any more IS an orphan", async () => {
    const sig = signature(EIGHT_DAYS_AGO);
    vi.mocked(listAllCloudinaryAssets).mockResolvedValue([sig, asset("k1"), asset("k2")]);
    await readRealDatabase([{ signatureUrl: null }, { signatureUrl: "" }], [usedUrl("k1"), usedUrl("k2")]);
    const scan = await scanOrphans(NOW);
    expect(scan.orphans.map((o) => o.publicId)).toEqual(["samples/mycom/signatures/sig-somchai"]);
    expect(scan.inUse).toBe(2);
  });

  it("a signature kept by a salesperson is matched by public id too (a stored address with another version)", async () => {
    const sig = signature(EIGHT_DAYS_AGO);
    vi.mocked(listAllCloudinaryAssets).mockResolvedValue([sig, asset("k1"), asset("k2")]);
    await readRealDatabase(
      [{ signatureUrl: "https://res.cloudinary.com/demo/image/upload/v9/samples/mycom/signatures/sig-somchai.png" }],
      [usedUrl("k1"), usedUrl("k2")]
    );
    expect((await scanOrphans(NOW)).orphans).toEqual([]);
  });
});
