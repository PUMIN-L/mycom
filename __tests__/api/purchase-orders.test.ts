// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { GET as listGET, POST as createPOST } from "@/app/api/purchase-orders/route";
import { GET as oneGET, DELETE as deleteDELETE } from "@/app/api/purchase-orders/[id]/route";
import { POST as cancelPOST } from "@/app/api/purchase-orders/[id]/cancel/route";
import { POST as supersedePOST } from "@/app/api/purchase-orders/[id]/supersede/route";
import { GET as docnosGET } from "@/app/api/purchase-orders/docnos/route";

// poStore fully mocked — error classes re-declared as real classes so the
// routes' `instanceof` checks work against the same reference (same
// convention __tests__/api/quotations.test.ts uses for DocNoConflictError).
vi.mock("@/app/lib/poStore", () => ({
  listPurchaseOrders: vi.fn(),
  createPurchaseOrder: vi.fn(),
  getPurchaseOrder: vi.fn(),
  deletePurchaseOrder: vi.fn(),
  cancelPurchaseOrder: vi.fn(),
  supersedePurchaseOrder: vi.fn(),
  PoDocNoConflictError: class PoDocNoConflictError extends Error {
    constructor(public docNo: string) {
      super(`docNo ${docNo} conflict`);
      this.name = "PoDocNoConflictError";
    }
  },
  PurchaseOrderNotFoundError: class PurchaseOrderNotFoundError extends Error {
    constructor(public id: string) {
      super(`not found ${id}`);
      this.name = "PurchaseOrderNotFoundError";
    }
  },
  PurchaseOrderFinalizedError: class PurchaseOrderFinalizedError extends Error {
    constructor(public id: string, public reason: "cancelled" | "superseded") {
      super(`finalized ${id}`);
      this.name = "PurchaseOrderFinalizedError";
    }
  },
  PurchaseOrderExistsError: class PurchaseOrderExistsError extends Error {
    constructor(public id: string, public docNo: string, public reason: "different" | "cancelled" | "superseded") {
      super(`exists ${id} ${reason}`);
      this.name = "PurchaseOrderExistsError";
    }
  },
}));
import {
  listPurchaseOrders,
  createPurchaseOrder,
  getPurchaseOrder,
  deletePurchaseOrder,
  cancelPurchaseOrder,
  supersedePurchaseOrder,
  PoDocNoConflictError,
  PurchaseOrderNotFoundError,
  PurchaseOrderFinalizedError,
  PurchaseOrderExistsError,
} from "@/app/lib/poStore";
import { computeQuoteTotals } from "@/app/lib/quotationTotals";

// The docnos route reuses quotationStore's ledger functions directly — mock
// that module too, same as __tests__/api/quotations.test.ts does.
vi.mock("@/app/lib/quotationStore", () => ({
  listRecentDocNos: vi.fn(),
  listDocNosByBase: vi.fn(),
}));
import { listRecentDocNos, listDocNosByBase } from "@/app/lib/quotationStore";

vi.mock("@/app/lib/session", () => ({ getSession: vi.fn() }));
import { getSession } from "@/app/lib/session";

// The save routes check the approver's signature picture with salesStore (the REAL one, so the check under test is the production one);
// its two imports that reach the database / next/cache are faked so nothing is touched — as __tests__/api/quotations.test.ts does.
vi.mock("@/app/lib/db", () => ({ query: vi.fn(), withTransaction: vi.fn() }));
vi.mock("@/app/lib/settingsStore", () => ({ getSetting: vi.fn(), setSetting: vi.fn() }));
import { withoutForeignPoPictures } from "@/app/lib/poPictures";

const adminSession = { userId: "1", username: "admin", expiresAt: new Date() } as any;

// The approver's picture is printed on the purchase order a SUPPLIER receives (step D.1), so only a picture in OUR signatures folder on OUR
// cloud may be stored: anything else is taken out of the data and the save goes on without it (the quotation's rule, api/quotations).
const OURS_SIGNATURE = "https://res.cloudinary.com/demo/image/upload/v1700000001/samples/mycom/signatures/somsri.jpg";
const FOREIGN_SIGNATURES: [string, unknown][] = [
  ["another cloud", OURS_SIGNATURE.replace("/demo/", "/someone-else/")],
  ["a foreign host", "https://evil.example.com/samples/mycom/signatures/x.png"],
  ["a picture outside the signatures folder", "https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/products/x.png"],
  ["a script address", "javascript:alert(1)"],
  ["not a string (a number)", 42],
  ["not a string (an object)", { url: OURS_SIGNATURE }],
  ["an empty string", ""],
];

const postReq = (url: string, body: any) =>
  new NextRequest(url, {
    method: "POST",
    headers: { origin: "http://localhost", host: "localhost", "content-type": "application/json" },
    body: JSON.stringify(body),
  });
/** A body as TEXT — for numbers JSON.stringify cannot write (1e999 reads back as Infinity). */
const rawReq = (url: string, text: string) =>
  new NextRequest(url, {
    method: "POST",
    headers: { origin: "http://localhost", host: "localhost", "content-type": "application/json" },
    body: text,
  });

// What every 409 of the two save routes says, and the `code` the page decides by (step 4, B1): only "docno-taken" lets the page move to another
// number — a cancelled or a superseded PO, or one saved with other content, must not be answered by a new number and a second press.
const DOCNO_TAKEN = "เลขที่ใบสั่งซื้อนี้ถูกใช้ไปแล้ว กรุณาเปลี่ยนเลขที่";
const EXISTS_DIFFERENT = (docNo: string) =>
  `ใบสั่งซื้อ${docNo ? `เลขที่ ${docNo}` : "นี้"}บันทึกไว้แล้วก่อนหน้านี้ และข้อมูลไม่ตรงกับที่กำลังบันทึก กรุณาเปิดดูที่หน้าใบสั่งซื้อที่บันทึกไว้ ถ้าต้องการแก้ไขให้กด "ออกใบใหม่แทนใบนี้"`;
const EXISTS_CANCELLED = "ใบสั่งซื้อนี้ถูกยกเลิกไปแล้ว บันทึกทับไม่ได้";
const EXISTS_SUPERSEDED = "ใบสั่งซื้อนี้ถูกออกใบใหม่แทนไปแล้ว บันทึกทับไม่ได้";
const TOTAL_NOT_FINITE = "ยอดรวมสุทธิไม่ถูกต้อง กรุณาตรวจสอบจำนวนและราคาในรายการสินค้า";
const TOTAL_NEGATIVE = "ยอดรวมสุทธิต้องไม่ติดลบ กรุณาตรวจสอบรายการสินค้า";

/** Every way a save can find its id taken: [what the store threw, the message, the code]. */
const EXISTS_CASES: [string, () => Error, string][] = [
  ["a PO saved with other content", () => new PurchaseOrderExistsError("po1", "PO150926-22", "different"), EXISTS_DIFFERENT("PO150926-22")],
  ["a PO saved with other content and no stored number", () => new PurchaseOrderExistsError("po1", "", "different"), EXISTS_DIFFERENT("")],
  ["a cancelled PO", () => new PurchaseOrderExistsError("po1", "PO150926-22", "cancelled"), EXISTS_CANCELLED],
  ["a superseded PO", () => new PurchaseOrderExistsError("po1", "PO150926-22", "superseded"), EXISTS_SUPERSEDED],
];

function ctx(id: string) {
  return { params: Promise.resolve({ id }) };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getSession).mockResolvedValue(null);
});

describe("GET /api/purchase-orders (list)", () => {
  it("rejects anonymous callers with 401", async () => {
    const res = await listGET();
    expect(res.status).toBe(401);
    expect(listPurchaseOrders).not.toHaveBeenCalled();
  });

  it("returns the summary list to a logged-in admin", async () => {
    vi.mocked(getSession).mockResolvedValue(adminSession);
    const rows = [{ id: "po1", docNo: "PO150926-22", createdAt: "2026-09-15", supplier: "บริษัท ก", total: 100, cancelledAt: null, supersededById: null }];
    vi.mocked(listPurchaseOrders).mockResolvedValue(rows as any);
    const res = await listGET();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(rows);
  });
});

describe("POST /api/purchase-orders (create)", () => {
  it("rejects anonymous callers with 401, without creating", async () => {
    const res = await createPOST(postReq("http://localhost/api/purchase-orders", { id: "po1" }));
    expect(res.status).toBe(401);
    expect(createPurchaseOrder).not.toHaveBeenCalled();
  });

  it("returns 400 when id is missing", async () => {
    vi.mocked(getSession).mockResolvedValue(adminSession);
    const res = await createPOST(postReq("http://localhost/api/purchase-orders", { docNo: "PO150926-22" }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("ต้องระบุ id ของเอกสาร");
    expect(createPurchaseOrder).not.toHaveBeenCalled();
  });

  it("returns 400 and never creates when the line items compute a negative grand total", async () => {
    vi.mocked(getSession).mockResolvedValue(adminSession);
    const res = await createPOST(
      postReq("http://localhost/api/purchase-orders", {
        id: "po1",
        docNo: "PO150926-22",
        data: { items: [{ qty: -5, unitPrice: 1000 }] },
      })
    );
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe(TOTAL_NEGATIVE);
    expect(createPurchaseOrder).not.toHaveBeenCalled();
  });

  // computeQuoteTotals can answer Infinity or NaN for numbers JSON itself can carry (1e200 × 1e200 overflows; "1e999" reads as Infinity, and
  // Infinity × 0 is NaN) — and neither is "< 0", so a check for a negative total alone let them through into a saved PO.
  describe("a grand total that is not a number", () => {
    it("really can happen: the totals come out Infinity or NaN for what a JSON body can carry", () => {
      expect(computeQuoteTotals({ items: [{ qty: 1e200, unitPrice: 1e200 }] }).grandTotal).toBe(Infinity);
      expect(JSON.parse('{"qty":1e999}').qty).toBe(Infinity);
      expect(computeQuoteTotals({ items: [{ qty: Infinity, unitPrice: 0 }] }).grandTotal).toBeNaN();
    });

    it("returns 400 with its own message and never creates — a total that overflows", async () => {
      vi.mocked(getSession).mockResolvedValue(adminSession);
      const res = await createPOST(
        postReq("http://localhost/api/purchase-orders", { id: "po1", docNo: "PO150926-22", data: { items: [{ qty: 1e200, unitPrice: 1e200 }] } })
      );
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe(TOTAL_NOT_FINITE);
      expect(createPurchaseOrder).not.toHaveBeenCalled();
    });

    it("... and a total that is NaN (an infinite quantity at no price)", async () => {
      vi.mocked(getSession).mockResolvedValue(adminSession);
      const res = await createPOST(
        rawReq("http://localhost/api/purchase-orders", '{"id":"po1","docNo":"PO150926-22","data":{"items":[{"qty":1e999,"unitPrice":0}]}}')
      );
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe(TOTAL_NOT_FINITE);
      expect(createPurchaseOrder).not.toHaveBeenCalled();
    });

    it("a negative total still has its own message (it is checked first)", async () => {
      vi.mocked(getSession).mockResolvedValue(adminSession);
      const res = await createPOST(
        postReq("http://localhost/api/purchase-orders", { id: "po1", data: { items: [{ qty: -1e200, unitPrice: 1e200 }] } })
      );
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe(TOTAL_NEGATIVE);
    });

    it("a big but finite total is saved as before", async () => {
      vi.mocked(getSession).mockResolvedValue(adminSession);
      vi.mocked(createPurchaseOrder).mockResolvedValue(undefined);
      const res = await createPOST(
        postReq("http://localhost/api/purchase-orders", { id: "po1", docNo: "PO150926-22", data: { items: [{ qty: 1e9, unitPrice: 1e9 }] } })
      );
      expect(res.status).toBe(200);
    });
  });

  it("returns 409 when the docNo is already reserved — with the code the page moves to another number by", async () => {
    vi.mocked(getSession).mockResolvedValue(adminSession);
    vi.mocked(createPurchaseOrder).mockRejectedValue(new (PoDocNoConflictError as any)("PO150926-22"));
    const res = await createPOST(
      postReq("http://localhost/api/purchase-orders", { id: "po1", docNo: "PO150926-22" })
    );
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: DOCNO_TAKEN, code: "docno-taken" });
  });

  it.each(EXISTS_CASES)("returns 409 with code po-exists for %s — and NOT the number's code", async (_why, thrown, message) => {
    vi.mocked(getSession).mockResolvedValue(adminSession);
    vi.mocked(createPurchaseOrder).mockRejectedValue(thrown());
    const res = await createPOST(
      postReq("http://localhost/api/purchase-orders", { id: "po1", docNo: "PO150926-22" })
    );
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: message, code: "po-exists" });
  });

  it("lets any other error through as the route's own 500", async () => {
    vi.mocked(getSession).mockResolvedValue(adminSession);
    vi.mocked(createPurchaseOrder).mockRejectedValue(new Error("boom"));
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await createPOST(postReq("http://localhost/api/purchase-orders", { id: "po1", docNo: "PO150926-22" }));
    logged.mockRestore();
    expect(res.status).toBe(500);
  });

  it("creates on success", async () => {
    vi.mocked(getSession).mockResolvedValue(adminSession);
    vi.mocked(createPurchaseOrder).mockResolvedValue(undefined);
    const res = await createPOST(
      postReq("http://localhost/api/purchase-orders", {
        id: "po1",
        docNo: "PO150926-22",
        data: { supplierCompany: "บริษัท ก" },
      })
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: "po1" });
    const saved = vi.mocked(createPurchaseOrder).mock.calls[0][0];
    expect(saved.id).toBe("po1");
    expect(saved.docNo).toBe("PO150926-22");
    expect(typeof saved.createdAt).toBe("string");
  });

  describe("the approver's signature picture in the data (step D.1)", () => {
    beforeEach(() => {
      vi.stubEnv("CLOUDINARY_CLOUD_NAME", "demo");
      vi.mocked(getSession).mockResolvedValue(adminSession);
      vi.mocked(createPurchaseOrder).mockResolvedValue(undefined);
    });
    afterEach(() => {
      vi.unstubAllEnvs();
    });

    async function savedData(data: Record<string, unknown>) {
      const res = await createPOST(postReq("http://localhost/api/purchase-orders", { id: "po1", docNo: "PO150926-22", data }));
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ id: "po1" });
      expect(createPurchaseOrder).toHaveBeenCalledTimes(1);
      return vi.mocked(createPurchaseOrder).mock.calls[0][0].data as Record<string, unknown>;
    }

    it("keeps the picture when it is ours (with the approver's id and name)", async () => {
      const data = await savedData({ supplierCompany: "บริษัท ก", approverId: "s2", approverName: "คุณสมศรี", approverSignatureUrl: OURS_SIGNATURE });
      expect(data.approverSignatureUrl).toBe(OURS_SIGNATURE);
      expect(data.approverName).toBe("คุณสมศรี");
      expect(data.approverId).toBe("s2");
      expect(data.supplierCompany).toBe("บริษัท ก");
    });

    it.each(FOREIGN_SIGNATURES)("drops a picture that is %s, keeps everything else, and still saves", async (_why, bad) => {
      const data = await savedData({ supplierCompany: "บริษัท ก", approverId: "s2", approverName: "คุณสมศรี", approverSignatureUrl: bad });
      expect(data).not.toHaveProperty("approverSignatureUrl");
      expect(data.approverName).toBe("คุณสมศรี");
      expect(data.approverId).toBe("s2");
      expect(data.supplierCompany).toBe("บริษัท ก");
    });

    it("drops every picture when the cloud name is not set (nothing is accepted then)", async () => {
      vi.stubEnv("CLOUDINARY_CLOUD_NAME", "");
      const data = await savedData({ approverName: "คุณสมศรี", approverSignatureUrl: OURS_SIGNATURE });
      expect(data).not.toHaveProperty("approverSignatureUrl");
    });

    it("leaves a PO without an approver exactly as it came (no key added)", async () => {
      const sent = { supplierCompany: "บริษัท ก", items: [{ qty: 1, unitPrice: 10 }] };
      const data = await savedData(sent);
      expect(data).toEqual(sent);
      expect(data).not.toHaveProperty("approverSignatureUrl");
    });
  });
});

describe("GET /api/purchase-orders/[id]", () => {
  it("rejects anonymous callers with 401", async () => {
    const res = await oneGET(new NextRequest("http://localhost/api/purchase-orders/po1"), ctx("po1"));
    expect(res.status).toBe(401);
  });

  it("returns 404 when not found", async () => {
    vi.mocked(getSession).mockResolvedValue(adminSession);
    vi.mocked(getPurchaseOrder).mockResolvedValue(null);
    const res = await oneGET(new NextRequest("http://localhost/api/purchase-orders/missing"), ctx("missing"));
    expect(res.status).toBe(404);
  });

  it("returns the PO to a logged-in admin", async () => {
    vi.mocked(getSession).mockResolvedValue(adminSession);
    const rec = { id: "po1", docNo: "PO150926-22", data: {}, supersededById: null, cancelledAt: null, createdAt: "2026-09-15" };
    vi.mocked(getPurchaseOrder).mockResolvedValue(rec as any);
    const res = await oneGET(new NextRequest("http://localhost/api/purchase-orders/po1"), ctx("po1"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(rec);
  });
});

describe("DELETE /api/purchase-orders/[id]", () => {
  it("rejects anonymous callers with 401, without deleting", async () => {
    const res = await deleteDELETE(
      new NextRequest("http://localhost/api/purchase-orders/po1", {
        method: "DELETE",
        headers: { origin: "http://localhost", host: "localhost" },
      }),
      ctx("po1")
    );
    expect(res.status).toBe(401);
    expect(deletePurchaseOrder).not.toHaveBeenCalled();
  });

  it("returns 404 when the PO does not exist", async () => {
    vi.mocked(getSession).mockResolvedValue(adminSession);
    vi.mocked(deletePurchaseOrder).mockRejectedValue(new (PurchaseOrderNotFoundError as any)("missing"));
    const res = await deleteDELETE(
      new NextRequest("http://localhost/api/purchase-orders/missing", {
        method: "DELETE",
        headers: { origin: "http://localhost", host: "localhost" },
      }),
      ctx("missing")
    );
    expect(res.status).toBe(404);
    expect((await res.json()).error).toBe("ไม่พบใบสั่งซื้อ");
  });

  it("deletes the PO and returns success for a logged-in admin", async () => {
    vi.mocked(getSession).mockResolvedValue(adminSession);
    vi.mocked(deletePurchaseOrder).mockResolvedValue(undefined);
    const res = await deleteDELETE(
      new NextRequest("http://localhost/api/purchase-orders/po1", {
        method: "DELETE",
        headers: { origin: "http://localhost", host: "localhost" },
      }),
      ctx("po1")
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true });
    expect(deletePurchaseOrder).toHaveBeenCalledWith("po1");
  });
});

describe("POST /api/purchase-orders/[id]/cancel", () => {
  it("rejects anonymous callers with 401", async () => {
    const res = await cancelPOST(postReq("http://localhost/api/purchase-orders/po1/cancel", {}), ctx("po1"));
    expect(res.status).toBe(401);
    expect(cancelPurchaseOrder).not.toHaveBeenCalled();
  });

  it("returns 404 for a missing PO", async () => {
    vi.mocked(getSession).mockResolvedValue(adminSession);
    vi.mocked(cancelPurchaseOrder).mockRejectedValue(new (PurchaseOrderNotFoundError as any)("missing"));
    const res = await cancelPOST(postReq("http://localhost/api/purchase-orders/missing/cancel", {}), ctx("missing"));
    expect(res.status).toBe(404);
  });

  it("returns 409 with a Thai message when the PO is already cancelled", async () => {
    vi.mocked(getSession).mockResolvedValue(adminSession);
    vi.mocked(cancelPurchaseOrder).mockRejectedValue(new (PurchaseOrderFinalizedError as any)("po1", "cancelled"));
    const res = await cancelPOST(postReq("http://localhost/api/purchase-orders/po1/cancel", {}), ctx("po1"));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("ใบสั่งซื้อนี้ถูกยกเลิกไปแล้ว");
  });

  it("returns 409 with a Thai message when the PO has already been superseded", async () => {
    vi.mocked(getSession).mockResolvedValue(adminSession);
    vi.mocked(cancelPurchaseOrder).mockRejectedValue(new (PurchaseOrderFinalizedError as any)("po1", "superseded"));
    const res = await cancelPOST(postReq("http://localhost/api/purchase-orders/po1/cancel", {}), ctx("po1"));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("ใบสั่งซื้อนี้ถูกออกใบใหม่แทนไปแล้ว ไม่สามารถยกเลิกได้");
  });

  it("cancels on success", async () => {
    vi.mocked(getSession).mockResolvedValue(adminSession);
    vi.mocked(cancelPurchaseOrder).mockResolvedValue(undefined);
    const res = await cancelPOST(postReq("http://localhost/api/purchase-orders/po1/cancel", {}), ctx("po1"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true });
    expect(cancelPurchaseOrder).toHaveBeenCalledWith("po1", expect.any(String));
  });
});

describe("POST /api/purchase-orders/[id]/supersede", () => {
  it("rejects anonymous callers with 401", async () => {
    const res = await supersedePOST(
      postReq("http://localhost/api/purchase-orders/po1/supersede", { id: "po2" }),
      ctx("po1")
    );
    expect(res.status).toBe(401);
    expect(supersedePurchaseOrder).not.toHaveBeenCalled();
  });

  it("returns 400 when the new id is missing", async () => {
    vi.mocked(getSession).mockResolvedValue(adminSession);
    const res = await supersedePOST(
      postReq("http://localhost/api/purchase-orders/po1/supersede", { docNo: "PO150926-23" }),
      ctx("po1")
    );
    expect(res.status).toBe(400);
    expect(supersedePurchaseOrder).not.toHaveBeenCalled();
  });

  it("returns 400 and never supersedes on a negative grand total", async () => {
    vi.mocked(getSession).mockResolvedValue(adminSession);
    const res = await supersedePOST(
      postReq("http://localhost/api/purchase-orders/po1/supersede", {
        id: "po2",
        data: { items: [{ qty: -1, unitPrice: 100 }] },
      }),
      ctx("po1")
    );
    expect(res.status).toBe(400);
    expect(supersedePurchaseOrder).not.toHaveBeenCalled();
  });

  it("returns 404 when the old PO doesn't exist", async () => {
    vi.mocked(getSession).mockResolvedValue(adminSession);
    vi.mocked(supersedePurchaseOrder).mockRejectedValue(new (PurchaseOrderNotFoundError as any)("po1"));
    const res = await supersedePOST(
      postReq("http://localhost/api/purchase-orders/po1/supersede", { id: "po2", docNo: "PO150926-23" }),
      ctx("po1")
    );
    expect(res.status).toBe(404);
  });

  it("returns 409 when the old PO is already cancelled", async () => {
    vi.mocked(getSession).mockResolvedValue(adminSession);
    vi.mocked(supersedePurchaseOrder).mockRejectedValue(new (PurchaseOrderFinalizedError as any)("po1", "cancelled"));
    const res = await supersedePOST(
      postReq("http://localhost/api/purchase-orders/po1/supersede", { id: "po2", docNo: "PO150926-23" }),
      ctx("po1")
    );
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "ใบสั่งซื้อเดิมถูกยกเลิกไปแล้ว ไม่สามารถออกใบใหม่แทนได้", code: "po-finalized" });
  });

  it("returns 409 with code po-finalized when the old PO is already superseded", async () => {
    vi.mocked(getSession).mockResolvedValue(adminSession);
    vi.mocked(supersedePurchaseOrder).mockRejectedValue(new PurchaseOrderFinalizedError("po1", "superseded"));
    const res = await supersedePOST(
      postReq("http://localhost/api/purchase-orders/po1/supersede", { id: "po2", docNo: "PO150926-23" }),
      ctx("po1")
    );
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "ใบสั่งซื้อเดิมถูกออกใบใหม่แทนไปแล้ว", code: "po-finalized" });
  });

  it("returns 409 when the new docNo conflicts — with the code the page moves to another number by", async () => {
    vi.mocked(getSession).mockResolvedValue(adminSession);
    vi.mocked(supersedePurchaseOrder).mockRejectedValue(new (PoDocNoConflictError as any)("PO150926-23"));
    const res = await supersedePOST(
      postReq("http://localhost/api/purchase-orders/po1/supersede", { id: "po2", docNo: "PO150926-23" }),
      ctx("po1")
    );
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: DOCNO_TAKEN, code: "docno-taken" });
  });

  it.each(EXISTS_CASES)("returns 409 with code po-exists for %s — and NOT the number's code", async (_why, thrown, message) => {
    vi.mocked(getSession).mockResolvedValue(adminSession);
    vi.mocked(supersedePurchaseOrder).mockRejectedValue(thrown());
    const res = await supersedePOST(
      postReq("http://localhost/api/purchase-orders/po1/supersede", { id: "po2", docNo: "PO150926-23" }),
      ctx("po1")
    );
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: message, code: "po-exists" });
  });

  it("lets any other error through as the route's own 500", async () => {
    vi.mocked(getSession).mockResolvedValue(adminSession);
    vi.mocked(supersedePurchaseOrder).mockRejectedValue(new Error("boom"));
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await supersedePOST(
      postReq("http://localhost/api/purchase-orders/po1/supersede", { id: "po2", docNo: "PO150926-23" }),
      ctx("po1")
    );
    logged.mockRestore();
    expect(res.status).toBe(500);
  });

  describe("a grand total that is not a number (the same check as the create route)", () => {
    it("returns 400 with its own message and never supersedes — a total that overflows", async () => {
      vi.mocked(getSession).mockResolvedValue(adminSession);
      const res = await supersedePOST(
        postReq("http://localhost/api/purchase-orders/po1/supersede", { id: "po2", data: { items: [{ qty: 1e200, unitPrice: 1e200 }] } }),
        ctx("po1")
      );
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe(TOTAL_NOT_FINITE);
      expect(supersedePurchaseOrder).not.toHaveBeenCalled();
    });

    it("... and a total that is NaN", async () => {
      vi.mocked(getSession).mockResolvedValue(adminSession);
      const res = await supersedePOST(
        rawReq("http://localhost/api/purchase-orders/po1/supersede", '{"id":"po2","data":{"items":[{"qty":1e999,"unitPrice":0}]}}'),
        ctx("po1")
      );
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe(TOTAL_NOT_FINITE);
      expect(supersedePurchaseOrder).not.toHaveBeenCalled();
    });

    it("a negative total keeps its own message", async () => {
      vi.mocked(getSession).mockResolvedValue(adminSession);
      const res = await supersedePOST(
        postReq("http://localhost/api/purchase-orders/po1/supersede", { id: "po2", data: { items: [{ qty: -1, unitPrice: 100 }] } }),
        ctx("po1")
      );
      expect((await res.json()).error).toBe(TOTAL_NEGATIVE);
    });
  });

  it("supersedes on success", async () => {
    vi.mocked(getSession).mockResolvedValue(adminSession);
    vi.mocked(supersedePurchaseOrder).mockResolvedValue(undefined);
    const res = await supersedePOST(
      postReq("http://localhost/api/purchase-orders/po1/supersede", {
        id: "po2",
        docNo: "PO150926-23",
        data: { supplierCompany: "บริษัท ก" },
      }),
      ctx("po1")
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: "po2" });
    expect(supersedePurchaseOrder).toHaveBeenCalledWith(
      "po1",
      expect.objectContaining({ id: "po2", docNo: "PO150926-23" })
    );
  });

  describe("the approver's signature picture in the data (step D.1)", () => {
    beforeEach(() => {
      vi.stubEnv("CLOUDINARY_CLOUD_NAME", "demo");
      vi.mocked(getSession).mockResolvedValue(adminSession);
      vi.mocked(supersedePurchaseOrder).mockResolvedValue(undefined);
    });
    afterEach(() => {
      vi.unstubAllEnvs();
    });

    async function savedData(data: Record<string, unknown>) {
      const res = await supersedePOST(postReq("http://localhost/api/purchase-orders/po1/supersede", { id: "po2", docNo: "PO150926-23", data }), ctx("po1"));
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ id: "po2" });
      expect(supersedePurchaseOrder).toHaveBeenCalledTimes(1);
      expect(vi.mocked(supersedePurchaseOrder).mock.calls[0][0]).toBe("po1");
      return vi.mocked(supersedePurchaseOrder).mock.calls[0][1].data as Record<string, unknown>;
    }

    it("keeps the picture when it is ours (with the approver's id and name)", async () => {
      const data = await savedData({ supplierCompany: "บริษัท ก", approverId: "s2", approverName: "คุณสมศรี", approverSignatureUrl: OURS_SIGNATURE });
      expect(data.approverSignatureUrl).toBe(OURS_SIGNATURE);
      expect(data.approverName).toBe("คุณสมศรี");
      expect(data.approverId).toBe("s2");
    });

    it.each(FOREIGN_SIGNATURES)("drops a picture that is %s, keeps everything else, and still saves", async (_why, bad) => {
      const data = await savedData({ supplierCompany: "บริษัท ก", approverId: "s2", approverName: "คุณสมศรี", approverSignatureUrl: bad });
      expect(data).not.toHaveProperty("approverSignatureUrl");
      expect(data.approverName).toBe("คุณสมศรี");
      expect(data.approverId).toBe("s2");
      expect(data.supplierCompany).toBe("บริษัท ก");
    });

    it("leaves a PO without an approver exactly as it came", async () => {
      const sent = { supplierCompany: "บริษัท ก" };
      expect(await savedData(sent)).toEqual(sent);
    });
  });
});

describe("withoutForeignPoPictures (app/lib/poPictures.ts)", () => {
  beforeEach(() => {
    vi.stubEnv("CLOUDINARY_CLOUD_NAME", "demo");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("gives the very SAME object back when there is nothing to remove (ours, or no key at all)", () => {
    const clean = { supplierCompany: "บริษัท ก", approverSignatureUrl: OURS_SIGNATURE };
    expect(withoutForeignPoPictures(clean)).toBe(clean);
    const none = { supplierCompany: "บริษัท ก" };
    expect(withoutForeignPoPictures(none)).toBe(none);
    const empty = {};
    expect(withoutForeignPoPictures(empty)).toBe(empty);
  });

  it.each(FOREIGN_SIGNATURES)("takes out a picture that is %s — a new object, the rest untouched, the input not changed", (_why, bad) => {
    const data = { supplierCompany: "บริษัท ก", approverName: "คุณสมศรี", approverSignatureUrl: bad };
    const result = withoutForeignPoPictures(data);
    expect(result).not.toBe(data);
    expect(result).toEqual({ supplierCompany: "บริษัท ก", approverName: "คุณสมศรี" });
    expect(result).not.toHaveProperty("approverSignatureUrl");
    expect(data.approverSignatureUrl).toBe(bad);
  });

  it("returns what is not an object as it is: a string, a number, null, undefined, and an array", () => {
    const list = [{ approverSignatureUrl: "https://evil.example.com/x.png" }];
    expect(withoutForeignPoPictures(list)).toBe(list);
    expect(withoutForeignPoPictures("text")).toBe("text");
    expect(withoutForeignPoPictures(7)).toBe(7);
    expect(withoutForeignPoPictures(null)).toBeNull();
    expect(withoutForeignPoPictures(undefined)).toBeUndefined();
  });
});

describe("GET /api/purchase-orders/docnos", () => {
  it("rejects anonymous callers with 401", async () => {
    const res = await docnosGET();
    expect(res.status).toBe(401);
    expect(listRecentDocNos).not.toHaveBeenCalled();
  });

  it("returns the recent ledger with no ?base=", async () => {
    vi.mocked(getSession).mockResolvedValue(adminSession);
    vi.mocked(listRecentDocNos).mockResolvedValue([{ docNo: "PO150926-22", quotationId: "po1" }] as any);
    const res = await docnosGET();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([{ docNo: "PO150926-22", quotationId: "po1" }]);
  });

  it("mints from the non-windowed ledger when ?base= is given", async () => {
    vi.mocked(getSession).mockResolvedValue(adminSession);
    vi.mocked(listDocNosByBase).mockResolvedValue([{ docNo: "PO150926-22", quotationId: "po1" }] as any);
    const res = await docnosGET(
      new NextRequest("http://localhost/api/purchase-orders/docnos?base=PO150926-")
    );
    expect(res.status).toBe(200);
    expect(listDocNosByBase).toHaveBeenCalledWith("PO150926-");
    expect(listRecentDocNos).not.toHaveBeenCalled();
  });
});
