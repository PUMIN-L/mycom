/**
 * /purchase-order — step P.5, items from the product catalog. Under the list of items a SearchableDropdown "เลือกจากสินค้าในระบบ..." offers the catalog
 * (GET /api/products, once logged in), the picked supplier's own linked products FIRST. A pick:
 *   • fills the LAST line when it is still untouched (empty name and description, quantity 1, price 0), else appends a new line — a line typed on is
 *     never overwritten;
 *   • fills the line's NAME only — never the price: a catalog price is a SELLING price, and a PO's price is what we pay the supplier;
 *   • then puts the cursor in that line's PRICE box.
 * The rules behind it (labels, order, "untouched") are guarded in lib/poProducts.test.ts.
 */
import { render, screen, fireEvent, waitFor, within, configure } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { SAVED_PO, stubPoFetch, type PoFetchOptions } from "../helpers/poPageFetch";

const pushMock = vi.fn();
const replaceMock = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock, replace: replaceMock, prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/purchase-order",
  useSearchParams: () => new URLSearchParams(),
}));

let auth = { isLoggedIn: true, isLoading: false, user: { username: "admin", userId: "u1" } };
vi.mock("@/app/context/AuthContext", () => ({
  useAuth: () => auth,
}));

vi.mock("@/app/quotation/paperPdf", () => ({
  paperToPdf: async () => ({ save: () => {} }),
}));

import PurchaseOrderPage from "@/app/purchase-order/page";

// Under the full parallel run with coverage (the pre-push hook) a starved
// worker has missed testing-library's 1 s default wait, e.g. for a save that
// is still running. No test in this file waits for something to NOT appear
// through `waitFor`, so a longer ceiling costs the passing tests nothing. The
// test's own limit is raised with it: a test that chains several 5 s waits
// can outlast even the project's 15 s default.
configure({ asyncUtilTimeout: 5_000 });
vi.setConfig({ testTimeout: 30_000 });

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  auth = { isLoggedIn: true, isLoading: false, user: { username: "admin", userId: "u1" } };
});

afterEach(() => {
  window.history.pushState({}, "", "/purchase-order");
  vi.unstubAllGlobals();
});

async function freshPo(options: PoFetchOptions = {}) {
  const stub = stubPoFetch(options);
  render(<PurchaseOrderPage />);
  const box = (await screen.findByLabelText("เลขที่ใบสั่งซื้อ")) as HTMLInputElement;
  await waitFor(() => expect(box.value).toMatch(/^PO\d{6}-\d{2}$/));
  // The catalog arrives with the page: wait for it, so a click on the picker finds its rows.
  if (options.products !== "fail" && options.products !== "throw") {
    await waitFor(() => expect(stub.urls()).toContain("/api/products"));
  }
  return stub;
}

const picker = () => document.getElementById("po-add-product") as HTMLButtonElement;
const nameBoxes = () => [...document.querySelectorAll<HTMLInputElement>('[id^="po-item-"][id$="-name"]')];
const priceBoxes = () => [...document.querySelectorAll<HTMLInputElement>('[id^="po-item-"][id$="-price"]')];
const qtyBoxes = () => [...document.querySelectorAll<HTMLInputElement>('[id^="po-item-"][id$="-qty"]')];
const itemIds = () => nameBoxes().map((b) => b.id.slice("po-item-".length, -"-name".length));

/** Open the picker and read its rows as [label, sub-line]. */
async function openPicker() {
  fireEvent.click(picker());
  const panel = document.querySelector<HTMLElement>("[data-dropdown-panel]")!;
  await waitFor(() => expect(panel.querySelectorAll("button").length).toBeGreaterThan(0));
  return panel;
}
const rowsOf = (panel: HTMLElement) =>
  [...panel.querySelectorAll("button")].map((b) => [...b.querySelectorAll("span.font-semibold")].map((s) => s.textContent).concat([...b.querySelectorAll("span.text-xs")].map((s) => s.textContent)));
async function pick(label: string) {
  const panel = await openPicker();
  fireEvent.click(within(panel).getByText(label));
}
async function pickSupplier(label: string) {
  fireEvent.click(screen.getByText("ค้นหาซัพพลายเออร์..."));
  const panel = document.querySelector<HTMLElement>("[data-dropdown-panel]")!;
  fireEvent.click(await within(panel).findByText(label));
}

describe("the catalog is fetched once, when logged in", () => {
  it("GET /api/products is asked for exactly once", async () => {
    const { urls } = await freshPo();
    expect(urls().filter((u) => u === "/api/products")).toHaveLength(1);
  });

  it("not asked for while logged out", async () => {
    auth = { isLoggedIn: false, isLoading: false, user: undefined as never };
    const { urls } = stubPoFetch();
    render(<PurchaseOrderPage />);
    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith("/loginlol"));
    await new Promise((r) => setTimeout(r, 60));
    expect(urls()).not.toContain("/api/products");
  });

  it.each(["fail", "throw"] as const)("an answer that is an error (%s) leaves the picker with no rows — and the page works", async (products) => {
    stubPoFetch({ products });
    render(<PurchaseOrderPage />);
    await screen.findByLabelText("เลขที่ใบสั่งซื้อ");
    await new Promise((r) => setTimeout(r, 60));
    fireEvent.click(picker());
    const panel = document.querySelector<HTMLElement>("[data-dropdown-panel]")!;
    expect(within(panel).getByText("ไม่พบข้อมูลที่ค้นหา")).toBeInTheDocument();
    expect(screen.getByLabelText("ชื่อรายการ 1")).toBeInTheDocument();
  });

  it("an answer that is not a list is no catalog", async () => {
    stubPoFetch({ products: { error: "nope" } as unknown as unknown[] });
    render(<PurchaseOrderPage />);
    await screen.findByLabelText("เลขที่ใบสั่งซื้อ");
    await new Promise((r) => setTimeout(r, 60));
    fireEvent.click(picker());
    const panel = document.querySelector<HTMLElement>("[data-dropdown-panel]")!;
    expect(within(panel).getByText("ไม่พบข้อมูลที่ค้นหา")).toBeInTheDocument();
  });
});

describe("the picker", () => {
  it("is a SearchableDropdown under the list of items, in the items section, saying เลือกจากสินค้าในระบบ...", async () => {
    await freshPo();
    const section = document.getElementById("po-section-items")!;
    expect(section.contains(picker())).toBe(true);
    expect(picker().tagName).toBe("BUTTON");
    expect(picker().textContent).toBe("เลือกจากสินค้าในระบบ...");
    // After the last item card.
    const lastCard = document.getElementById(`po-item-${itemIds().slice(-1)[0]}`)!;
    expect(lastCard.compareDocumentPosition(picker()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(document.querySelectorAll("select")).toHaveLength(0);
  });

  it("with no supplier picked, offers every product ก→ฮ (one with only an English title by that title), with its picture", async () => {
    await freshPo();
    const panel = await openPicker();
    const labels = rowsOf(panel).map((r) => r[0]);
    expect(labels).toHaveLength(4);
    expect(labels).toEqual(expect.arrayContaining(["กล้อง", "ขาตั้ง", "ค้อน", "Gauge"]));
    // No row is flagged as the supplier's.
    expect(within(panel).queryByText("สินค้าของผู้จำหน่ายรายนี้")).toBeNull();
    // Thai first: ก < ข < ค.
    expect(labels.indexOf("กล้อง")).toBeLessThan(labels.indexOf("ขาตั้ง"));
    expect(labels.indexOf("ขาตั้ง")).toBeLessThan(labels.indexOf("ค้อน"));
    expect(panel.querySelector('img[src="https://img.test/kho.png"]')).not.toBeNull();
  });

  it("with a supplier picked, that supplier's linked products come FIRST and say so, then all the others", async () => {
    await freshPo();
    await pickSupplier("บริษัท ก จำกัด");
    await waitFor(() => expect((screen.getByLabelText("ชื่อบริษัทซัพพลายเออร์") as HTMLInputElement).value).toBe("บริษัท ก จำกัด"));
    const panel = await openPicker();
    const rows = rowsOf(panel);
    expect(rows.map((r) => r[0]).slice(0, 2).sort()).toEqual(["Gauge", "ค้อน"].sort());
    expect(rows.slice(0, 2).every((r) => r[1] === "สินค้าของผู้จำหน่ายรายนี้")).toBe(true);
    expect(rows.slice(2).map((r) => r[0])).toEqual(["กล้อง", "ขาตั้ง"]);
    expect(rows.slice(2).every((r) => r.length === 1)).toBe(true);
    expect(rows).toHaveLength(4);
  });

  it("a supplier with no linked products changes nothing about the order", async () => {
    await freshPo();
    await pickSupplier("บริษัท ข จำกัด");
    await waitFor(() => expect((screen.getByLabelText("ชื่อบริษัทซัพพลายเออร์") as HTMLInputElement).value).toBe("บริษัท ข จำกัด"));
    const panel = await openPicker();
    expect(within(panel).queryByText("สินค้าของผู้จำหน่ายรายนี้")).toBeNull();
    expect(rowsOf(panel)).toHaveLength(4);
  });
});

describe("picking a product", () => {
  it("fills the untouched last line — its NAME only — and puts the cursor in its price box", async () => {
    await freshPo();
    const [id] = itemIds();
    expect(nameBoxes()).toHaveLength(1);
    await pick("ค้อน");
    expect(nameBoxes()).toHaveLength(1);
    expect(nameBoxes()[0].value).toBe("ค้อน");
    // The price is what we pay the supplier: the catalog's selling price (1234) is never taken.
    expect(priceBoxes()[0].value).toBe("");
    expect(qtyBoxes()[0].value).toBe("1");
    await waitFor(() => expect(document.activeElement).toBe(document.getElementById(`po-item-${id}-price`)));
  });

  it("the filled line keeps its unit, and the paper shows the name", async () => {
    await freshPo();
    await pick("ขาตั้ง");
    const unit = [...document.querySelectorAll<HTMLInputElement>("#po-section-items input")].find((i) => i.value === "ชิ้น");
    expect(unit).toBeTruthy();
    expect(document.getElementById("po-paper-live")!.textContent).toContain("ขาตั้ง");
  });

  it("appends a new line when the last one has been typed on — and leaves that line exactly as it was", async () => {
    await freshPo();
    const [first] = itemIds();
    fireEvent.change(screen.getByLabelText("ชื่อรายการ 1"), { target: { value: "น็อต" } });
    await pick("กล้อง");
    expect(nameBoxes().map((b) => b.value)).toEqual(["น็อต", "กล้อง"]);
    const [, second] = itemIds();
    expect(second).not.toBe(first);
    expect(priceBoxes().map((b) => b.value)).toEqual(["", ""]);
    await waitFor(() => expect(document.activeElement).toBe(document.getElementById(`po-item-${second}-price`)));
  });

  it.each([
    ["a description", () => fireEvent.change(document.querySelector<HTMLTextAreaElement>("#po-section-items textarea")!, { target: { value: "สีดำ" } })],
    ["a quantity", () => fireEvent.change(screen.getByLabelText("จำนวน 1"), { target: { value: "3" } })],
    ["a price", () => fireEvent.change(screen.getByLabelText("ราคาต่อหน่วย 1"), { target: { value: "5" } })],
  ] as const)("%s typed on the last line means a NEW line, never an overwrite", async (_what, touch) => {
    await freshPo();
    touch();
    await pick("ค้อน");
    expect(nameBoxes().map((b) => b.value)).toEqual(["", "ค้อน"]);
  });

  it("fills only the LAST line: earlier lines typed on are never touched, an untouched last one is filled", async () => {
    await freshPo();
    fireEvent.change(screen.getByLabelText("ชื่อรายการ 1"), { target: { value: "น็อต" } });
    fireEvent.click(document.getElementById("po-add-item")!);
    expect(nameBoxes()).toHaveLength(2);
    await pick("ค้อน");
    expect(nameBoxes().map((b) => b.value)).toEqual(["น็อต", "ค้อน"]);
  });

  it("two picks in a row make two lines: the second sees the first as touched", async () => {
    await freshPo();
    await pick("ค้อน");
    await pick("กล้อง");
    expect(nameBoxes().map((b) => b.value)).toEqual(["ค้อน", "กล้อง"]);
    await pick("ขาตั้ง");
    expect(nameBoxes().map((b) => b.value)).toEqual(["ค้อน", "กล้อง", "ขาตั้ง"]);
  });

  it("appends when every line has been removed", async () => {
    await freshPo();
    fireEvent.click(screen.getByTitle("ลบรายการ"));
    expect(nameBoxes()).toHaveLength(0);
    await pick("ค้อน");
    expect(nameBoxes().map((b) => b.value)).toEqual(["ค้อน"]);
    const [id] = itemIds();
    await waitFor(() => expect(document.activeElement).toBe(document.getElementById(`po-item-${id}-price`)));
  });

  it("a product with an English title only fills that title; HTML and the 🐧 marker never reach the line", async () => {
    await freshPo({
      products: [
        { id: "x1", title_th: "", title_en: "Gauge", image: "" },
        { id: "x2", title_th: "<p>🐧 เครื่อง <b>วัด</b> &amp; ทดสอบ</p>", title_en: "", image: "" },
      ],
    });
    await pick("Gauge");
    expect(nameBoxes()[0].value).toBe("Gauge");
    await pick("เครื่อง วัด & ทดสอบ");
    expect(nameBoxes().map((b) => b.value)).toEqual(["Gauge", "เครื่อง วัด & ทดสอบ"]);
  });

  it("a PO saved after a pick carries the name and the price the admin typed — never the catalog's", async () => {
    const { createCalls } = await freshPo();
    await pick("ค้อน");
    fireEvent.change(screen.getByLabelText("ชื่อบริษัทซัพพลายเออร์"), { target: { value: "บริษัท ทดสอบ จำกัด" } });
    fireEvent.change(screen.getByLabelText("ราคาต่อหน่วย 1"), { target: { value: "80" } });
    fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
    fireEvent.click(await screen.findByRole("button", { name: "บันทึกต่อ" }));
    await waitFor(() => expect(createCalls).toHaveLength(1));
    const items = createCalls[0].data.items as { name: string; unitPrice: number; qty: number }[];
    expect(items).toHaveLength(1);
    expect(items[0].name).toBe("ค้อน");
    expect(items[0].unitPrice).toBe(80);
    expect(items[0].qty).toBe(1);
  });
});

describe("a PO that is only looked at has no picker", () => {
  it("there is no form at all", async () => {
    window.history.pushState({}, "", "/purchase-order?id=po1");
    stubPoFetch({ poById: { po1: SAVED_PO } });
    render(<PurchaseOrderPage />);
    await waitFor(() => expect(screen.getByRole("button", { name: /ออกใบใหม่แทนใบนี้/ })).toBeInTheDocument());
    expect(document.getElementById("po-add-product")).toBeNull();
  });
});
