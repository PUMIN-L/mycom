/**
 * /purchase-order — step P.3: saving a purchase order also saves its SUPPLIER (the owner, 2026-12-17: "ถ้าเป็นข้อมูลใหม่ให้เซฟข้อมูลใหม่ของรายชื่อผู้ขายไปด้วย
 * สามารถเพิ่มผู้ขายได้ในหน้านี้ไม่ต้องไปเพิ่มที่หน้ารายชื่อผู้ขาย"):
 *   • a supplier typed on the PO that the list does not have is ADDED to the list when the PO is saved (POST /api/suppliers first, then the PO, which
 *     carries the new id); one with the same name (case / spacing / punctuation aside) is linked instead, never duplicated;
 *   • a supplier that is in the list but whose details on the PO differ ASKS: a checkbox "อัปเดตข้อมูลผู้ขายในรายชื่อด้วย", ticked, listing what would
 *     change; ticked → the save PUTs only the changed fields; unticked → nothing is sent and the PO still saves;
 *   • picking a supplier fills the PO's e-mail from the supplier's;
 *   • a supplier request that fails never stops the PO — it is said afterwards;
 *   • a viewed PO shows none of it.
 *
 * The pure plan is guarded in lib/poSupplierSync.test.ts; the gates in front of the save (the missing-list) in purchaseOrderJump.test.tsx.
 */
import { render, screen, fireEvent, waitFor, within, configure } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const pushMock = vi.fn();
const replaceMock = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock, replace: replaceMock, prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/purchase-order",
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/app/context/AuthContext", () => ({
  useAuth: () => ({ isLoggedIn: true, isLoading: false }),
}));

/** What reached the server, in order: "supplier:POST", "supplier:PUT:<id>", "po:POST" (a new PO) and "po:supersede". */
const events = vi.hoisted(() => [] as string[]);

import PurchaseOrderPage from "@/app/purchase-order/page";

// Under the full parallel run with coverage (the pre-push hook) a starved
// worker has missed testing-library's 1 s default wait, e.g. for a save that
// is still running. Two tests here wait for a note or a box to go away
// (`not.toBeInTheDocument()`); that wait ends the moment it is gone, and no
// test relies on a wait running out to prove something never appears, so a
// longer ceiling costs the passing tests nothing. The test's own limit is
// raised with it: a test that chains several 5 s waits can outlast even the
// project's 15 s default.
configure({ asyncUtilTimeout: 5_000 });
vi.setConfig({ testTimeout: 30_000 });

interface Sup {
  id: string;
  companyName: string;
  contactName: string;
  phone: string;
  email?: string;
  address?: string;
  taxId?: string;
  note: string;
  createdAt: string;
}

const base = { note: "", createdAt: "2026-01-01" };
/** The same details `fillSupplier()`'s defaults type — a PO typed with them repeats this supplier exactly. */
const IMADA: Sup = { id: "s-imada", companyName: "IMADA Co., Ltd.", contactName: "สมใจ", phone: "0812345678", address: "1 ถนนทดสอบ", taxId: "0105500000000", ...base };
/** A supplier with an e-mail and no address. */
const SUP_A: Sup = { id: "sa", companyName: "บริษัท เอ จำกัด", contactName: "สมชาย", phone: "02-111-1111", email: "a@a.co.th", taxId: "0105500000001", ...base };
/** A supplier with an address and no e-mail. */
const SUP_B: Sup = { id: "sb", companyName: "บริษัท บี จำกัด", contactName: "สมหญิง", phone: "02-222-2222", address: "ที่อยู่ บี", taxId: "0105500000002", ...base };

type Outcome = "ok" | "fail" | "throw";

interface RouteOptions {
  suppliers?: Sup[];
  /** What POST /api/suppliers does. "ok-no-id" answers 200 with a body that has no id. */
  supplierPost?: Outcome | "ok-no-id";
  /** What PUT /api/suppliers/<id> does. */
  supplierPut?: Outcome;
  /** The statuses the PO's POST answers with, one per call (200 once they run out). */
  poStatuses?: number[];
  poById?: Record<string, unknown>;
}

function stubFetch({ suppliers = [SUP_A, SUP_B], supplierPost = "ok", supplierPut = "ok", poStatuses = [], poById = {} }: RouteOptions = {}) {
  const db: Sup[] = suppliers.map((s) => ({ ...s }));
  const supplierPosts: Record<string, unknown>[] = [];
  const supplierPuts: { id: string; body: Record<string, unknown> }[] = [];
  const poPosts: { id: string; docNo: string; data: Record<string, unknown> }[] = [];
  const supersedePosts: { oldId: string; body: { id: string; data: Record<string, unknown> } }[] = [];
  const supplierMethods: string[] = [];
  let supplierGets = 0;
  let made = 0;
  const reply = (status: number, body: unknown) => ({ ok: status < 300, status, json: async () => body }) as unknown as Response;

  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";

    if (url === "/api/suppliers") {
      supplierMethods.push(method);
      if (method === "POST") {
        if (supplierPost === "throw") throw new Error("offline");
        if (supplierPost === "fail") return reply(500, { error: "x" });
        const body = JSON.parse(String(init?.body));
        supplierPosts.push(body);
        events.push("supplier:POST");
        if (supplierPost === "ok-no-id") return reply(200, { success: true });
        const created: Sup = { ...base, ...body, id: `new-${++made}` };
        db.unshift(created);
        return reply(200, created);
      }
      supplierGets++;
      return reply(200, db.map((s) => ({ ...s })));
    }
    const putMatch = url.match(/^\/api\/suppliers\/([^/]+)$/);
    if (putMatch) {
      supplierMethods.push(method);
      if (method === "PUT") {
        if (supplierPut === "throw") throw new Error("offline");
        if (supplierPut === "fail") return reply(500, { error: "x" });
        const body = JSON.parse(String(init?.body));
        supplierPuts.push({ id: putMatch[1], body });
        events.push(`supplier:PUT:${putMatch[1]}`);
        const at = db.findIndex((s) => s.id === putMatch[1]);
        if (at >= 0) db[at] = { ...db[at], ...body };
        return reply(200, db[at] ?? { id: putMatch[1], ...body });
      }
    }
    if (url === "/api/salespeople") return reply(200, []);
    if (url === "/api/salespeople/default-approver") return reply(200, { salespersonId: null });
    if (url === "/api/settings/company-profile") return reply(200, { phone: "062-000-0000", addressDisplay: "ที่อยู่จากการตั้งค่า" });
    if (url.startsWith("/api/purchase-orders/docnos")) return reply(200, []);
    const supersedeMatch = url.match(/^\/api\/purchase-orders\/([^/]+)\/supersede$/);
    if (supersedeMatch && method === "POST") {
      events.push("po:supersede");
      supersedePosts.push({ oldId: supersedeMatch[1], body: JSON.parse(String(init?.body)) });
      return reply(200, { id: "new-po" });
    }
    const oneMatch = url.match(/^\/api\/purchase-orders\/([^/]+)$/);
    if (oneMatch && method === "GET") {
      const rec = poById[oneMatch[1]];
      return rec ? reply(200, rec) : reply(404, { error: "ไม่พบใบสั่งซื้อ" });
    }
    if (url === "/api/purchase-orders" && method === "POST") {
      events.push("po:POST");
      poPosts.push(JSON.parse(String(init?.body)));
      const status = poStatuses.shift() ?? 200;
      // A 409 is the taken-number answer (its `code` is what moves the page to another number — step 4, B1).
      return reply(status, status < 300 ? { id: "created" } : status === 409 ? { error: "เลขที่ใบสั่งซื้อซ้ำ", code: "docno-taken" } : { error: "เลขที่ใบสั่งซื้อซ้ำ" });
    }
    return reply(200, []);
  });
  vi.stubGlobal("fetch", fetchMock);
  return { fetchMock, db, supplierPosts, supplierPuts, poPosts, supersedePosts, supplierMethods, supplierGets: () => supplierGets };
}

// ── Reading and filling the page ─────────────────────────────────────────────

const box = (id: string) => document.getElementById(id) as HTMLInputElement;
const type = (id: string, value: string) => fireEvent.change(box(id), { target: { value } });
const literal = (text: string) => new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
const saveButton = () => screen.getByRole("button", { name: "บันทึก" }) as HTMLButtonElement;
const noteEl = () => screen.queryByTestId("po-supplier-new");
const updateBox = () => screen.queryByTestId("po-supplier-update") as HTMLInputElement | null;

/** A fresh PO, ready: the number minted and the form on screen. */
async function freshPo() {
  const docNoBox = (await screen.findByLabelText("เลขที่ใบสั่งซื้อ")) as HTMLInputElement;
  await waitFor(() => expect(docNoBox.value).toMatch(/^PO\d{6}-\d{2}$/));
}

/** Pick a supplier in the form's dropdown (the list must have arrived). */
async function pickSupplier(name: string) {
  fireEvent.click(document.querySelector("#po-section-supplier button")!);
  const panel = document.querySelector<HTMLElement>("[data-dropdown-panel]")!;
  fireEvent.click(await within(panel).findByText(name));
  await waitFor(() => expect(box("po-supplier-company").value).toBe(name));
}

/** The boxes of the supplier's section: only what a test names is typed (company, contact, phone, email, address, tax id). */
function fillSupplier(v: { company?: string; contact?: string; phone?: string; email?: string; address?: string; taxId?: string }) {
  if (v.company !== undefined) type("po-supplier-company", v.company);
  if (v.contact !== undefined) type("po-supplier-contact", v.contact);
  if (v.phone !== undefined) type("po-supplier-phone", v.phone);
  if (v.email !== undefined) type("po-supplier-email", v.email);
  if (v.address !== undefined) type("po-supplier-address", v.address);
  if (v.taxId !== undefined) type("po-supplier-tax-id", v.taxId);
}

/** Everything the missing-list asks about EXCEPT the supplier's boxes (an item, the dates, the buyer, both terms), so a save asks nothing. */
function fillRest() {
  type("po-delivery-date", "2026-12-30");
  type("po-issued-by", "คุณวิชัย");
  fireEvent.change(screen.getByLabelText("ชื่อรายการ 1"), { target: { value: "น็อตหกเหลี่ยม" } });
  fireEvent.change(screen.getByLabelText("จำนวน 1"), { target: { value: "10" } });
  fireEvent.change(screen.getByLabelText("ราคาต่อหน่วย 1"), { target: { value: "5" } });
  type("po-payment-terms", "เครดิต 30 วัน");
  type("po-delivery-terms", "ส่งภายใน 7 วัน");
  type("po-approved-date", "2026-12-17");
}

/** A brand-new supplier's details, all six boxes. */
const NEW_COMPANY = {
  company: "บริษัท ใหม่ จำกัด",
  contact: "สมใจ",
  phone: "081-234-5678",
  email: "somjai@new.co.th",
  address: "1 ถนนทดสอบ",
  taxId: "0105500000000",
};

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  events.length = 0;
});

afterEach(() => {
  window.history.pushState({}, "", "/purchase-order");
  vi.unstubAllGlobals();
});

// ── A supplier typed on the PO ───────────────────────────────────────────────

describe("/purchase-order — a supplier the list does not have is added when the PO is saved", () => {
  it("says so under the supplier's boxes, then POSTs the supplier FIRST — the PO that follows carries the new id", async () => {
    const h = stubFetch({ suppliers: [SUP_A] });
    render(<PurchaseOrderPage />);
    await freshPo();

    // No name yet: nothing to say.
    expect(noteEl()).not.toBeInTheDocument();
    expect(updateBox()).not.toBeInTheDocument();

    fillSupplier(NEW_COMPANY);
    fillRest();
    expect(noteEl()).toHaveTextContent("ผู้ขายรายใหม่ — จะเพิ่มเข้ารายชื่อผู้ขายให้เมื่อกดบันทึก");
    expect(updateBox()).not.toBeInTheDocument();
    // The note belongs to the supplier's section.
    expect(document.getElementById("po-section-supplier")).toContainElement(noteEl());

    fireEvent.click(saveButton());
    await waitFor(() => expect(h.poPosts).toHaveLength(1));

    expect(events).toEqual(["supplier:POST", "po:POST"]);
    expect(h.supplierPosts).toEqual([
      {
        companyName: "บริษัท ใหม่ จำกัด",
        contactName: "สมใจ",
        phone: "081-234-5678",
        email: "somjai@new.co.th",
        address: "1 ถนนทดสอบ",
        taxId: "0105500000000",
      },
    ]);
    expect(h.poPosts[0].data.supplierId).toBe("new-1");
    expect(h.poPosts[0].data.supplierCompany).toBe("บริษัท ใหม่ จำกัด");
    expect(await screen.findByText(literal("บันทึกใบสั่งซื้อสำเร็จ"))).toBeInTheDocument();
    // The list is read again afterwards (the page read it once on opening).
    await waitFor(() => expect(h.supplierGets()).toBeGreaterThanOrEqual(2));
    expect(h.db.map((s) => s.id)).toContain("new-1");
  });

  it("sends the details trimmed, and an empty text for a box left empty", async () => {
    const h = stubFetch({ suppliers: [] });
    render(<PurchaseOrderPage />);
    await freshPo();

    fillSupplier({ company: "  บริษัท ใหม่ จำกัด  ", contact: " สมใจ ", phone: " 081 ", address: " 1 ถนน ", taxId: " 0105500000000 " });
    fillRest();
    fireEvent.click(saveButton());
    // The e-mail is optional: nothing is missing.
    await waitFor(() => expect(h.poPosts).toHaveLength(1));
    expect(h.supplierPosts[0]).toEqual({
      companyName: "บริษัท ใหม่ จำกัด",
      contactName: "สมใจ",
      phone: "081",
      email: "",
      address: "1 ถนน",
      taxId: "0105500000000",
    });
  });

  it("the same name typed again (other case, spacing, punctuation) is the supplier already in the list — no duplicate, and the PO is linked to it", async () => {
    const h = stubFetch({ suppliers: [SUP_A, IMADA] });
    render(<PurchaseOrderPage />);
    await freshPo();

    fillSupplier({ company: "imada  co ltd", contact: "สมใจ", phone: "0812345678", address: "1 ถนนทดสอบ", taxId: "0-1055-00000-00-0" });
    fillRest();
    // Same supplier, same details (the tax id by its digits): nothing to say.
    expect(noteEl()).not.toBeInTheDocument();
    expect(updateBox()).not.toBeInTheDocument();

    fireEvent.click(saveButton());
    await waitFor(() => expect(h.poPosts).toHaveLength(1));

    expect(h.supplierMethods.filter((m) => m !== "GET")).toEqual([]);
    expect(events).toEqual(["po:POST"]);
    expect(h.poPosts[0].data.supplierId).toBe("s-imada");
    // The PO keeps its own words — the list's name is never copied over what was typed.
    expect(h.poPosts[0].data.supplierCompany).toBe("imada  co ltd");
  });

  it("an answer with no id still saves the PO — unlinked, and not reported as a failure", async () => {
    const h = stubFetch({ suppliers: [], supplierPost: "ok-no-id" });
    render(<PurchaseOrderPage />);
    await freshPo();
    fillSupplier(NEW_COMPANY);
    fillRest();
    fireEvent.click(saveButton());
    await waitFor(() => expect(h.poPosts).toHaveLength(1));
    expect(h.supplierPosts).toHaveLength(1);
    expect("supplierId" in h.poPosts[0].data).toBe(false);
    expect(await screen.findByText(literal("บันทึกใบสั่งซื้อสำเร็จ"))).toBeInTheDocument();
    expect(screen.queryByText(literal("เพิ่มผู้ขายเข้ารายชื่อไม่สำเร็จ"))).not.toBeInTheDocument();
  });
});

// ── Picking a supplier ───────────────────────────────────────────────────────

describe("/purchase-order — picking a supplier", () => {
  it("fills the e-mail from the supplier's; a supplier with none REMOVES one that was there", async () => {
    stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();

    await pickSupplier("บริษัท เอ จำกัด");
    expect(box("po-supplier-email").value).toBe("a@a.co.th");
    // Picking says nothing about adding or updating: the PO repeats the supplier.
    expect(noteEl()).not.toBeInTheDocument();
    expect(updateBox()).not.toBeInTheDocument();

    await pickSupplier("บริษัท บี จำกัด");
    expect(box("po-supplier-email").value).toBe("");
    expect(box("po-supplier-address").value).toBe("ที่อยู่ บี");
  });
});

// ── A supplier in the list, with details that differ ─────────────────────────

describe("/purchase-order — a supplier in the list whose details on the PO differ asks first", () => {
  /** A fresh PO with SUP_A picked and the empty address filled in, ready to save. */
  async function pickedWithAddress(options: RouteOptions = {}) {
    const h = stubFetch(options);
    render(<PurchaseOrderPage />);
    await freshPo();
    await pickSupplier("บริษัท เอ จำกัด");
    fillSupplier({ address: "1 ถนนทดสอบ" });
    fillRest();
    return h;
  }

  it("shows a ticked checkbox with exactly what would change — label: old → new, an empty old as (ว่าง)", async () => {
    await pickedWithAddress();
    const tick = updateBox()!;
    expect(tick).toBeInTheDocument();
    expect(tick.type).toBe("checkbox");
    expect(tick.id).toBe("po-supplier-update");
    expect(tick.checked).toBe(true);
    expect(screen.getByLabelText("อัปเดตข้อมูลผู้ขายในรายชื่อด้วย")).toBe(tick);
    expect(noteEl()).not.toBeInTheDocument();

    const section = document.getElementById("po-section-supplier")!;
    expect(section).toContainElement(tick);
    const lines = within(section).getAllByRole("listitem").map((li) => li.textContent);
    expect(lines).toEqual(["ที่อยู่: (ว่าง) → 1 ถนนทดสอบ"]);
  });

  it("lists every change, and a changed value shows the old one", async () => {
    stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();
    await pickSupplier("บริษัท เอ จำกัด");
    fillSupplier({ contact: "สมศักดิ์", phone: "02-999-9999", email: "new@a.co.th", address: "ที่อยู่ใหม่", taxId: "0105500000999" });
    const lines = within(document.getElementById("po-section-supplier")!)
      .getAllByRole("listitem")
      .map((li) => li.textContent);
    expect(lines).toEqual([
      "ผู้ติดต่อ: สมชาย → สมศักดิ์",
      "เบอร์โทร: 02-111-1111 → 02-999-9999",
      "อีเมล: a@a.co.th → new@a.co.th",
      "ที่อยู่: (ว่าง) → ที่อยู่ใหม่",
      "เลขผู้เสียภาษี: 0105500000001 → 0105500000999",
    ]);
  });

  it("ticked: the save PUTs ONLY the changed fields (and the name, which the route requires) before the PO — and the PO carries the supplier's id", async () => {
    const h = await pickedWithAddress();
    fireEvent.click(saveButton());
    await waitFor(() => expect(h.poPosts).toHaveLength(1));

    expect(events).toEqual(["supplier:PUT:sa", "po:POST"]);
    expect(h.supplierPuts).toEqual([{ id: "sa", body: { companyName: "บริษัท เอ จำกัด", address: "1 ถนนทดสอบ" } }]);
    expect(h.supplierMethods.filter((m) => m === "POST")).toEqual([]); // not added again: it is already in the list
    expect(h.poPosts[0].data.supplierId).toBe("sa");
    expect(await screen.findByText(literal("บันทึกใบสั่งซื้อสำเร็จ"))).toBeInTheDocument();
    await waitFor(() => expect(h.supplierGets()).toBeGreaterThanOrEqual(2)); // the list is read again
    expect(h.db.find((s) => s.id === "sa")?.address).toBe("1 ถนนทดสอบ");
  });

  it("UNticked (the details are for this PO only): nothing is sent to the supplier, and the PO still saves", async () => {
    const h = await pickedWithAddress();
    fireEvent.click(updateBox()!);
    expect(updateBox()!.checked).toBe(false);
    // The changes are still listed — the admin can tick again.
    expect(within(document.getElementById("po-section-supplier")!).getAllByRole("listitem")).toHaveLength(1);

    fireEvent.click(saveButton());
    await waitFor(() => expect(h.poPosts).toHaveLength(1));

    expect(events).toEqual(["po:POST"]);
    expect(h.supplierPuts).toEqual([]);
    expect(h.supplierMethods.filter((m) => m !== "GET")).toEqual([]);
    expect(h.poPosts[0].data.supplierId).toBe("sa");
    expect(h.poPosts[0].data.supplierAddress).toBe("1 ถนนทดสอบ"); // the PO has what was typed
    expect(h.db.find((s) => s.id === "sa")?.address).toBeUndefined(); // the list is as it was
  });

  it("the tick is not saved in the PO, and it starts ticked again for each new PO", async () => {
    const h = stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();
    await pickSupplier("บริษัท เอ จำกัด");
    fillSupplier({ address: "ที่อยู่ใหม่" });
    fireEvent.click(updateBox()!);
    expect(updateBox()!.checked).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "+ สร้างใบใหม่" }));
    // P.5: the PO in the form has unsaved work, so the leave guard asks before it is thrown away.
    fireEvent.click(await screen.findByRole("button", { name: /ออกโดยไม่บันทึก/ }));
    await waitFor(() => expect(box("po-supplier-company").value).toBe(""));
    await pickSupplier("บริษัท เอ จำกัด");
    fillSupplier({ address: "ที่อยู่ใหม่" });
    expect(updateBox()!.checked).toBe(true);

    fillRest();
    fireEvent.click(saveButton());
    await waitFor(() => expect(h.poPosts).toHaveLength(1));
    expect(JSON.stringify(h.poPosts[0])).not.toContain("po-supplier-update");
    expect(Object.keys(h.poPosts[0].data).filter((k) => /tick|update/i.test(k))).toEqual([]);
  });

  it("typing the name a little differently (a full stop, double spaces) never renames the supplier", async () => {
    const h = stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();
    await pickSupplier("บริษัท เอ จำกัด");
    fillSupplier({ company: "บริษัท  เอ  จำกัด.", address: "1 ถนนทดสอบ" });
    fillRest();
    // Still the same supplier, with one change: the address — the name is not on the list of changes.
    expect(within(document.getElementById("po-section-supplier")!).getAllByRole("listitem")).toHaveLength(1);
    fireEvent.click(saveButton());
    await waitFor(() => expect(h.poPosts).toHaveLength(1));
    expect(h.supplierPuts).toEqual([{ id: "sa", body: { companyName: "บริษัท เอ จำกัด", address: "1 ถนนทดสอบ" } }]);
    expect(h.poPosts[0].data.supplierCompany).toBe("บริษัท  เอ  จำกัด.");
  });

  it("a picked supplier whose name is typed over with a company the list does not have is a NEW supplier — the picked one is left alone", async () => {
    const h = stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();
    await pickSupplier("บริษัท เอ จำกัด");
    fillSupplier({ company: "บริษัท ซี จำกัด", address: "1 ถนนทดสอบ" });
    fillRest();
    expect(noteEl()).toBeInTheDocument();
    fireEvent.click(saveButton());
    await waitFor(() => expect(h.poPosts).toHaveLength(1));
    expect(h.supplierPuts).toEqual([]);
    expect(h.supplierPosts).toHaveLength(1);
    expect(h.supplierPosts[0].companyName).toBe("บริษัท ซี จำกัด");
    expect(h.poPosts[0].data.supplierId).toBe("new-1");
    expect(h.db.find((s) => s.id === "sa")?.companyName).toBe("บริษัท เอ จำกัด");
  });
});

// ── A supplier request that fails ────────────────────────────────────────────

describe("/purchase-order — a supplier request that fails never stops the PO", () => {
  it.each([
    ["answers an error", "fail" as const],
    ["cannot be reached", "throw" as const],
  ])("adding the supplier %s: the PO is saved, and the error toast comes AFTER the success one so it stays on screen", async (_name, supplierPost) => {
    const h = stubFetch({ suppliers: [SUP_A], supplierPost });
    render(<PurchaseOrderPage />);
    await freshPo();
    fillSupplier(NEW_COMPANY);
    fillRest();
    fireEvent.click(saveButton());
    await waitFor(() => expect(h.poPosts).toHaveLength(1));

    expect(events).toEqual(["po:POST"]);
    expect("supplierId" in h.poPosts[0].data).toBe(false); // nothing to link to
    expect(await screen.findByText(literal("บันทึกใบสั่งซื้อแล้ว แต่เพิ่มผู้ขายเข้ารายชื่อไม่สำเร็จ"))).toBeInTheDocument();
    // The PO is saved all the same: the page now only shows it.
    expect(replaceMock).toHaveBeenCalledWith(expect.stringMatching(/^\/purchase-order\?id=/));
    expect(screen.queryByText(literal("บันทึกใบสั่งซื้อสำเร็จ"))).not.toBeInTheDocument(); // replaced by the error one
  });

  it.each([
    ["answers an error", "fail" as const],
    ["cannot be reached", "throw" as const],
  ])("updating the supplier %s: the PO is saved with the supplier's id, and says the list was not updated", async (_name, supplierPut) => {
    const h = stubFetch({ supplierPut });
    render(<PurchaseOrderPage />);
    await freshPo();
    await pickSupplier("บริษัท เอ จำกัด");
    fillSupplier({ address: "1 ถนนทดสอบ" });
    fillRest();
    fireEvent.click(saveButton());
    await waitFor(() => expect(h.poPosts).toHaveLength(1));

    expect(h.poPosts[0].data.supplierId).toBe("sa");
    expect(await screen.findByText(literal("บันทึกใบสั่งซื้อแล้ว แต่อัปเดตรายชื่อผู้ขายไม่สำเร็จ"))).toBeInTheDocument();
    expect(replaceMock).toHaveBeenCalledWith(expect.stringMatching(/^\/purchase-order\?id=/));
  });

  it("a PO that fails after the supplier was added (a taken number, 409) leaves the supplier in the list — the next save links to it, with no duplicate", async () => {
    const h = stubFetch({ suppliers: [SUP_A], poStatuses: [409, 200] });
    render(<PurchaseOrderPage />);
    await freshPo();
    fillSupplier(NEW_COMPANY);
    fillRest();
    expect(noteEl()).toBeInTheDocument();

    fireEvent.click(saveButton());
    await waitFor(() => expect(h.poPosts).toHaveLength(1));
    expect(h.supplierPosts).toHaveLength(1);
    expect(await screen.findByText(literal("เลขที่ใบสั่งซื้อซ้ำ"))).toBeInTheDocument(); // the 409's message
    // The PO is still on the form, and the new supplier is the list's now: no "new supplier" note any more.
    expect(box("po-supplier-company").value).toBe("บริษัท ใหม่ จำกัด");
    await waitFor(() => expect(noteEl()).not.toBeInTheDocument());
    expect(h.db.map((s) => s.id)).toContain("new-1");

    fireEvent.click(saveButton());
    await waitFor(() => expect(h.poPosts).toHaveLength(2));
    expect(h.supplierPosts).toHaveLength(1); // not added again
    expect(events).toEqual(["supplier:POST", "po:POST", "po:POST"]);
    // Linked to the one made the first time — in the page's state as well as the list.
    expect(h.poPosts[0].data.supplierId).toBe("new-1");
    expect(h.poPosts[1].data.supplierId).toBe("new-1");
    expect(await screen.findByText(literal("บันทึกใบสั่งซื้อสำเร็จ"))).toBeInTheDocument();
  });

  it("a PO that fails after the supplier was UPDATED does not update it a second time — the details are the list's now", async () => {
    const h = stubFetch({ poStatuses: [409, 200] });
    render(<PurchaseOrderPage />);
    await freshPo();
    await pickSupplier("บริษัท เอ จำกัด");
    fillSupplier({ address: "1 ถนนทดสอบ" });
    fillRest();
    fireEvent.click(saveButton());
    await waitFor(() => expect(h.poPosts).toHaveLength(1));
    expect(h.supplierPuts).toHaveLength(1);
    await screen.findByText(literal("เลขที่ใบสั่งซื้อซ้ำ"));
    await waitFor(() => expect(updateBox()).not.toBeInTheDocument()); // nothing differs any more

    fireEvent.click(saveButton());
    await waitFor(() => expect(h.poPosts).toHaveLength(2));
    expect(h.supplierPuts).toHaveLength(1);
  });
});

// ── The gates still come first ───────────────────────────────────────────────

describe("/purchase-order — the gates in front of the save still come first", () => {
  it("no supplier name: the pop-up of what is required, and no supplier is added or asked about", async () => {
    const h = stubFetch();
    render(<PurchaseOrderPage />);
    await freshPo();
    fillRest();
    fireEvent.click(saveButton());
    expect(await screen.findByRole("alertdialog", { name: "กรอกข้อมูลให้ครบก่อน" })).toBeInTheDocument();
    expect(events).toEqual([]);
    expect(h.supplierMethods.filter((m) => m !== "GET")).toEqual([]);
  });

  it("something else missing: the question asks first — nothing is sent while it is open or after กลับไปแก้, and บันทึกต่อ adds the supplier and saves", async () => {
    const h = stubFetch({ suppliers: [] });
    render(<PurchaseOrderPage />);
    await freshPo();
    fillSupplier({ company: NEW_COMPANY.company, contact: "สมใจ", phone: "081", address: "1 ถนน" }); // no tax id
    fillRest();
    fireEvent.click(saveButton());
    expect(await screen.findByText("ยังขาดข้อมูลบางอย่าง")).toBeInTheDocument();
    expect(events).toEqual([]);

    fireEvent.click(screen.getByRole("button", { name: "กลับไปแก้" }));
    expect(events).toEqual([]);

    fireEvent.click(saveButton());
    fireEvent.click(await screen.findByRole("button", { name: "บันทึกต่อ" }));
    await waitFor(() => expect(h.poPosts).toHaveLength(1));
    expect(events).toEqual(["supplier:POST", "po:POST"]);
    expect(h.poPosts[0].data.supplierId).toBe("new-1");
  });
});

// ── A viewed PO, and a replacement ───────────────────────────────────────────

describe("/purchase-order — a PO that is only looked at, and one being replaced", () => {
  /** A saved PO with everything filled in, whose supplier is NOT in the list. */
  const SAVED = {
    id: "po1",
    docNo: "PO150926-22",
    data: {
      id: "po1",
      docNo: "PO150926-22",
      docDate: "2026-09-15",
      deliveryDate: "2026-09-30",
      issuedBy: "คุณวิชัย",
      supplierCompany: "บริษัท ใหม่ จำกัด",
      supplierContact: "สมใจ",
      supplierPhone: "081-234-5678",
      supplierAddress: "1 ถนนทดสอบ",
      supplierTaxId: "0105500000000",
      items: [{ id: "i1", name: "น็อต", description: "", qty: 1, unit: "ชิ้น", unitPrice: 100 }],
      discount: 0,
      discountType: "amount",
      vatEnabled: true,
      paymentTerms: "เครดิต 30 วัน",
      deliveryTerms: "ส่งภายใน 7 วัน",
      note: "",
      approvedDate: "2026-09-15",
    },
    cancelledAt: null,
    supersededById: null,
  };

  it("a viewed PO shows no note and no checkbox, and sends nothing to /api/suppliers but the list", async () => {
    window.history.pushState({}, "", "/purchase-order?id=po1");
    const h = stubFetch({ suppliers: [SUP_A], poById: { po1: SAVED } });
    render(<PurchaseOrderPage />);
    await waitFor(() => expect(screen.getByText("ออกใบใหม่แทนใบนี้", { exact: false })).toBeInTheDocument());
    await waitFor(() => expect(h.supplierGets()).toBeGreaterThanOrEqual(1));

    expect(noteEl()).not.toBeInTheDocument();
    expect(updateBox()).not.toBeInTheDocument();
    expect(screen.queryByLabelText("อัปเดตข้อมูลผู้ขายในรายชื่อด้วย")).not.toBeInTheDocument();
    expect(h.supplierMethods.filter((m) => m !== "GET")).toEqual([]);
    expect(events).toEqual([]);
  });

  it("a replacement (ออกใบใหม่แทนใบนี้) goes the same way as a new PO: the note, the supplier added first, then the replacement carrying its id", async () => {
    window.history.pushState({}, "", "/purchase-order?id=po1");
    const h = stubFetch({ suppliers: [SUP_A], poById: { po1: SAVED } });
    render(<PurchaseOrderPage />);
    const supersede = await screen.findByRole("button", { name: /ออกใบใหม่แทนใบนี้/ });
    await waitFor(() => expect(h.supplierGets()).toBeGreaterThanOrEqual(1));
    fireEvent.click(supersede);

    await waitFor(() => expect(box("po-supplier-company")).toBeTruthy());
    expect(box("po-supplier-company").value).toBe("บริษัท ใหม่ จำกัด");
    expect(noteEl()).toHaveTextContent("ผู้ขายรายใหม่");

    fireEvent.click(saveButton());
    await waitFor(() => expect(h.supersedePosts).toHaveLength(1));
    expect(events).toEqual(["supplier:POST", "po:supersede"]);
    expect(h.supplierPosts[0]).toMatchObject({ companyName: "บริษัท ใหม่ จำกัด", contactName: "สมใจ", phone: "081-234-5678", address: "1 ถนนทดสอบ", taxId: "0105500000000" });
    expect(h.supersedePosts[0].oldId).toBe("po1");
    expect(h.supersedePosts[0].body.data.supplierId).toBe("new-1");
  });

  it("a replacement of a PO whose supplier is in the list and unchanged adds and updates nothing", async () => {
    window.history.pushState({}, "", "/purchase-order?id=po1");
    const same = { ...SAVED, data: { ...SAVED.data, supplierCompany: "IMADA Co., Ltd.", supplierContact: "สมใจ", supplierPhone: "0812345678" } };
    const h = stubFetch({ suppliers: [IMADA], poById: { po1: same } });
    render(<PurchaseOrderPage />);
    const supersede = await screen.findByRole("button", { name: /ออกใบใหม่แทนใบนี้/ });
    await waitFor(() => expect(h.supplierGets()).toBeGreaterThanOrEqual(1));
    fireEvent.click(supersede);
    await waitFor(() => expect(box("po-supplier-company")).toBeTruthy());
    expect(noteEl()).not.toBeInTheDocument();
    expect(updateBox()).not.toBeInTheDocument();

    fireEvent.click(saveButton());
    await waitFor(() => expect(h.supersedePosts).toHaveLength(1));
    expect(events).toEqual(["po:supersede"]);
    expect(h.supersedePosts[0].body.data.supplierId).toBe("s-imada");
  });
});
