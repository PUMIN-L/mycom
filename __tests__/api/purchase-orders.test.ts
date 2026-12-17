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
} from "@/app/lib/poStore";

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
    expect((await res.json()).error).toBe("ยอดรวมสุทธิต้องไม่ติดลบ กรุณาตรวจสอบรายการสินค้า");
    expect(createPurchaseOrder).not.toHaveBeenCalled();
  });

  it("returns 409 when the docNo is already reserved", async () => {
    vi.mocked(getSession).mockResolvedValue(adminSession);
    vi.mocked(createPurchaseOrder).mockRejectedValue(new (PoDocNoConflictError as any)("PO150926-22"));
    const res = await createPOST(
      postReq("http://localhost/api/purchase-orders", { id: "po1", docNo: "PO150926-22" })
    );
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("เลขที่ใบสั่งซื้อนี้ถูกใช้ไปแล้ว กรุณาเปลี่ยนเลขที่");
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
    expect((await res.json()).error).toBe("ใบสั่งซื้อเดิมถูกยกเลิกไปแล้ว ไม่สามารถออกใบใหม่แทนได้");
  });

  it("returns 409 when the new docNo conflicts", async () => {
    vi.mocked(getSession).mockResolvedValue(adminSession);
    vi.mocked(supersedePurchaseOrder).mockRejectedValue(new (PoDocNoConflictError as any)("PO150926-23"));
    const res = await supersedePOST(
      postReq("http://localhost/api/purchase-orders/po1/supersede", { id: "po2", docNo: "PO150926-23" }),
      ctx("po1")
    );
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("เลขที่ใบสั่งซื้อนี้ถูกใช้ไปแล้ว กรุณาเปลี่ยนเลขที่");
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
