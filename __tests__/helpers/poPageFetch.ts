/**
 * The server, as /purchase-order sees it — one stub shared by the step P.5 page tests (layout, leave guard, product picker, drafts), so each file says
 * only what it is about. Every route the page asks for has an answer; a test names just what it wants different.
 */
import { vi } from "vitest";

export const SIG_B = "https://res.cloudinary.com/demo/image/upload/v2/samples/mycom/signatures/bbb222.png";

export const SUPPLIERS = [
  {
    id: "s1",
    companyName: "บริษัท ก จำกัด",
    contactName: "คุณสมชาย",
    phone: "020000000",
    address: "ที่อยู่ ก",
    taxId: "0105500000000",
    createdAt: "2026-01-01",
    linkedProducts: [
      { id: "p-kho", title_th: "ค้อน", title_en: "" },
      { id: "p-eng", title_th: "", title_en: "Gauge" },
    ],
  },
  { id: "s2", companyName: "บริษัท ข จำกัด", contactName: "", phone: "", createdAt: "2026-01-02" },
];

export const SALESPEOPLE = [
  { id: "p1", name: "คุณวิชัย ยอดขาย", signatureUrl: null },
  { id: "p2", name: "คุณสมศรี อนุมัติ", signatureUrl: SIG_B },
];

/** The catalog: a `price` is a SELLING price and a purchase order must never take it. */
export const PRODUCTS = [
  { id: "p-kho", title_th: "ค้อน", title_en: "Hammer", image: "https://img.test/kho.png", price: 1234 },
  { id: "p-kor", title_th: "กล้อง", title_en: "Camera", image: "", price: 99 },
  { id: "p-khor", title_th: "ขาตั้ง", title_en: "Stand", image: "" },
  { id: "p-eng", title_th: "", title_en: "Gauge", image: "" },
];

/** A saved PO (opened with ?id=po1): a supplier and one item. */
export const SAVED_PO = {
  id: "po1",
  docNo: "PO150926-22",
  data: {
    docDate: "2026-09-15",
    supplierCompany: "บริษัท ก จำกัด",
    supplierId: "s1",
    items: [{ id: "i1", name: "น็อต", description: "", qty: 1, unit: "ชิ้น", unitPrice: 100 }],
  },
  cancelledAt: null,
  supersededById: null,
};

export interface PoFetchOptions {
  suppliers?: unknown[];
  /** GET /api/products: the catalog, or "fail" (an error answer) / "throw" (no connection). */
  products?: unknown[] | "fail" | "throw";
  poById?: Record<string, unknown>;
  salespeople?: unknown[];
  /** GET /api/salespeople/default-approver: the answer's body. */
  defaultApprover?: unknown;
  /** The default-approver answer waits for this. */
  holdDefault?: Promise<void>;
  /** The POST that saves a NEW PO (`createCalls` has it already) is answered only when this is settled. */
  holdCreate?: Promise<void>;
  /** The numbers the day's ledger already holds (every one of them counts as taken). */
  usedDocNos?: string[];
  createResponses?: Array<{ status: number; body: unknown }>;
  supersedeResponses?: Array<{ status: number; body: unknown }>;
}

const answer = (body: unknown, status = 200) => ({ ok: status < 300, status, json: async () => body }) as unknown as Response;

export function stubPoFetch({
  suppliers = SUPPLIERS,
  products = PRODUCTS,
  poById = {},
  salespeople = SALESPEOPLE,
  defaultApprover = { salespersonId: null },
  holdDefault,
  holdCreate,
  usedDocNos = [],
  createResponses = [{ status: 200, body: { id: "created" } }],
  supersedeResponses = [{ status: 200, body: { id: "new-po" } }],
}: PoFetchOptions = {}) {
  const createCalls: { id: string; docNo: string; data: Record<string, unknown> }[] = [];
  const supersedeCalls: { oldId: string; body: { id: string; docNo: string; data: Record<string, unknown> } }[] = [];

  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith("/api/suppliers")) return answer(suppliers);
    if (url === "/api/products") {
      if (products === "throw") throw new Error("offline");
      if (products === "fail") return answer({ error: "x" }, 500);
      return answer(products);
    }
    if (url === "/api/salespeople") return answer(salespeople);
    if (url === "/api/salespeople/default-approver") {
      if (holdDefault) await holdDefault;
      return answer(defaultApprover);
    }
    if (url === "/api/settings/company-profile") return answer({ phone: "062-000-0000", addressDisplay: "ที่อยู่จากการตั้งค่า" });
    if (url.startsWith("/api/purchase-orders/docnos")) return answer(usedDocNos.map((docNo) => ({ docNo })));
    const supersedeMatch = url.match(/^\/api\/purchase-orders\/([^/]+)\/supersede$/);
    if (supersedeMatch && init?.method === "POST") {
      supersedeCalls.push({ oldId: supersedeMatch[1], body: JSON.parse(String(init.body)) });
      const next = supersedeResponses.shift() ?? { status: 200, body: { id: "new-po" } };
      return answer(next.body, next.status);
    }
    const oneMatch = url.match(/^\/api\/purchase-orders\/([^/]+)$/);
    if (oneMatch && (!init || !init.method || init.method === "GET")) {
      const rec = poById[oneMatch[1]];
      return rec ? answer(rec) : answer({ error: "ไม่พบใบสั่งซื้อ" }, 404);
    }
    if (url === "/api/purchase-orders" && init?.method === "POST") {
      createCalls.push(JSON.parse(String(init.body)));
      if (holdCreate) await holdCreate;
      const next = createResponses.shift() ?? { status: 200, body: { id: "created" } };
      return answer(next.body, next.status);
    }
    return answer([]);
  });
  vi.stubGlobal("fetch", fetchMock);
  return { fetchMock, createCalls, supersedeCalls, urls: () => fetchMock.mock.calls.map((c) => String(c[0])) };
}
