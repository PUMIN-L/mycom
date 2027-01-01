/**
 * /dashboard — the บันทึกยอดขาย / แก้ไขรายการ window, through the real page:
 *
 *  • closing it with typing in it (Esc, ✕, ยกเลิก, the backdrop) asks first;
 *  • Esc in an open dropdown list closes only the list;
 *  • it cannot be closed while a save is under way;
 *  • an edited sale opened and left untouched closes without a question;
 *  • a fresh form does not carry the red marks of an earlier attempt;
 *  • the toast is drawn over the form.
 */
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cloneElement, type ReactElement } from "react";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/dashboard",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("recharts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("recharts")>();
  return {
    ...actual,
    ResponsiveContainer: ({ children }: { children: ReactElement }) => cloneElement(children, { width: 800, height: 280 } as never),
  };
});

import DashboardPage from "@/app/dashboard/page";

const DASHBOARD = {
  overview: {
    currentPeriod: { revenue: 0, cost: 0, profit: 0, deals: 0, newCustomers: 0, quotations: 0 },
    previousPeriod: { revenue: 0, cost: 0, profit: 0, deals: 0, newCustomers: 0, quotations: 0 },
    expiringWarranties: 0,
    periodLabel: "ปี 2026",
  },
  revenueMonthly: [],
  revenueQuarterly: [],
  revenueByCategory: [],
  topProducts: [],
  topCustomers: [],
  salespersonLeaderboard: [],
  insights: [],
};

const RECORD = {
  id: "rec-1",
  saleType: "service",
  salespersonId: "sp1",
  salespersonName: "สมชาย",
  customerId: "",
  companyId: "",
  productId: "",
  productName: "งานสอบเทียบ",
  categoryId: null,
  qty: 2,
  unitPrice: 1500,
  totalAmount: 3000,
  costAmount: 500,
  saleDate: "2026-11-10",
  quotationRef: "QT-1",
  poRef: "PO-9",
  deliveryRef: "",
  invoiceRef: "",
  receiptRef: "",
  warrantyStartDate: null,
  warrantyEndDate: null,
  note: "หมายเหตุเดิม",
  customerName: "คุณเอ",
  companyName: "",
};

const json = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body });
/** When set, answers a request first (return undefined to fall through). */
let override: ((path: string, init?: RequestInit) => unknown) | null = null;

beforeEach(() => {
  // The dashboard opens on the current year: pin it to the year of RECORD's
  // sale (noon in Bangkok). Only Date is faked; timers stay real.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-15T05:00:00.000Z"));
  // The page only ever renders at /dashboard, and reads its address only there.
  window.history.replaceState(null, "", "/dashboard");
  Element.prototype.scrollIntoView = vi.fn();
  override = null;
  // The new-sale FORM is what the live site uses until the accounting module
  // is switched on there (with it on, บันทึกยอดขาย opens an invoice instead —
  // pinned at the end of this file). React is already loaded, so this only
  // switches the module flag off.
  vi.stubEnv("NODE_ENV", "production");
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), "http://localhost");
    const custom = override?.(url.pathname, init);
    if (custom !== undefined) return custom;
    switch (url.pathname) {
      case "/api/admin/dashboard": return json(DASHBOARD);
      case "/api/salespeople": return json([{ id: "sp1", name: "สมชาย" }]);
      case "/api/admin/sales": return json([RECORD]);
      case "/api/admin/sales/rec-1": return json(RECORD);
      case "/api/admin/sales/rec-1/costs":
        return json({ items: [{ id: "ci1", costType: "transport", label: "ค่ารถ", amount: "500.00", note: "" }] });
      case "/api/admin/sales/rec-1/items": return json({ items: [{ id: "i1" }] });
      default: return json([]);
    }
  }));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const esc = () => fireEvent.keyDown(document, { key: "Escape" });
const formDialog = () => screen.queryByRole("dialog", { name: /บันทึกยอดขาย|แก้ไขรายการ/ });
const discardQuestion = () => screen.queryByText("ยังไม่ได้บันทึก");
const poInput = () => screen.getByPlaceholderText("เลขที่ใบ PO") as HTMLInputElement;

async function renderPage() {
  render(<DashboardPage />);
  // The records list has loaded once its row is in the table.
  await screen.findByText("งานสอบเทียบ");
}

async function openNewSale() {
  await renderPage();
  fireEvent.click(screen.getByRole("button", { name: "บันทึกยอดขาย" }));
  return screen.getByRole("dialog", { name: "บันทึกยอดขาย" });
}

describe("dashboard sale form — closing", () => {
  it("closes on Esc at once when nothing was typed", async () => {
    await openNewSale();
    esc();
    expect(formDialog()).toBeNull();
    expect(discardQuestion()).toBeNull();
  });

  it("asks before Esc throws typing away; Esc again goes back with the typing kept", async () => {
    await openNewSale();
    fireEvent.change(poInput(), { target: { value: "PO-1" } });

    esc();
    expect(discardQuestion()).toBeTruthy();
    esc();
    expect(discardQuestion()).toBeNull();
    expect(poInput().value).toBe("PO-1");

    esc();
    fireEvent.click(screen.getByRole("button", { name: "ปิดโดยไม่บันทึก" }));
    expect(formDialog()).toBeNull();
  });

  it("asks before a backdrop click throws typing away", async () => {
    await openNewSale();
    fireEvent.change(poInput(), { target: { value: "PO-1" } });
    fireEvent.click(screen.getByTestId("sale-form-backdrop"));
    expect(discardQuestion()).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "กลับไปกรอกต่อ" }));
    expect(formDialog()).toBeTruthy();
    expect(poInput().value).toBe("PO-1");
  });

  it("Esc in an open dropdown list closes only the list", async () => {
    const dialog = await openNewSale();
    fireEvent.click(within(dialog).getByRole("button", { name: "เลือกเซลล์..." }));
    expect(document.querySelector("[data-dropdown-panel]")).toBeTruthy();

    esc();
    expect(document.querySelector("[data-dropdown-panel]")).toBeNull();
    expect(formDialog()).toBeTruthy();
    expect(discardQuestion()).toBeNull();
  });

  it("cannot be closed while the save is under way", async () => {
    let posted = false;
    override = (path, init) => {
      if (path === "/api/admin/sales" && init?.method === "POST") {
        posted = true;
        return new Promise(() => {}); // never answers
      }
      return undefined;
    };
    const dialog = await openNewSale();
    fireEvent.click(within(dialog).getByLabelText(/ขายงานบริการ/));
    fireEvent.change(within(dialog).getByPlaceholderText("ชื่อเครื่อง / สินค้า / บริการ"), { target: { value: "งานซ่อม" } });
    const priceBox = within(dialog).getByText(/ราคาต่อหน่วย/).parentElement!.querySelector("input")!;
    fireEvent.change(priceBox, { target: { value: "1000" } });
    fireEvent.change(poInput(), { target: { value: "PO-1" } });
    fireEvent.click(within(dialog).getByRole("button", { name: /เปิด ตัวช่วยคำนวณต้นทุน/ }));
    const costRow = within(dialog).getByPlaceholderText("รายละเอียด (เช่น ค่ารถไปส่ง)").parentElement!;
    fireEvent.change(within(costRow).getByPlaceholderText("0"), { target: { value: "400" } });

    fireEvent.click(within(dialog).getByRole("button", { name: "บันทึกยอดขาย" }));
    await waitFor(() => expect(posted).toBe(true));
    expect(within(dialog).getByRole("button", { name: "ปิด" })).toBeDisabled();
    esc();
    fireEvent.click(screen.getByTestId("sale-form-backdrop"));
    expect(formDialog()).toBeTruthy();
    expect(discardQuestion()).toBeNull();
  });
});

describe("dashboard sale form — editing a sale", () => {
  async function openEdit() {
    await renderPage();
    fireEvent.click(screen.getByRole("tab", { name: /^รายการขาย/ })); // the table is in its own tab
    fireEvent.click(screen.getByRole("button", { name: "แก้ไข" }));
    return screen.findByRole("dialog", { name: "แก้ไขรายการ" });
  }

  it("opens with the sale's own values and closes without a question when nothing changed", async () => {
    await openEdit();
    expect(poInput().value).toBe("PO-9");
    expect(screen.getByDisplayValue("ค่ารถ")).toBeTruthy();
    esc();
    expect(formDialog()).toBeNull();
    expect(discardQuestion()).toBeNull();
  });

  it("asks once something in it was changed", async () => {
    await openEdit();
    fireEvent.change(screen.getByDisplayValue("หมายเหตุเดิม"), { target: { value: "หมายเหตุใหม่" } });
    esc();
    expect(discardQuestion()).toBeTruthy();
  });
});

// A sale an invoice made belongs to the invoice: what the accounting module owns
// (amounts, date, customer, salesperson, product, document numbers) is locked
// here, and what it does not (costs, note, delivery note, warranty, serials)
// stays — so the owner can still type the costs in afterwards.
describe("dashboard sale form — a sale an accounting document made", () => {
  const DOC = { id: "inv-1", docType: "INV", docNo: "INV-2026-0007" };
  // The invoice made it: no PO typed on the sale, and no warranty dates on the sale itself.
  const LINKED = { ...RECORD, poRef: "", invoiceRef: "INV-2026-0007", receiptRef: "RC-1", accountingDoc: DOC };
  let sent: { url: string; method: string; body: Record<string, unknown> | unknown[] }[] = [];

  function serve(sale: unknown, items: unknown[] = [{ id: "i1" }]) {
    sent = [];
    override = (path, init) => {
      if (path === "/api/admin/sales" && !init?.method) return json([sale]);
      if (path === "/api/admin/sales/rec-1/items") return json({ items });
      if (init?.method === "PUT" && (path === "/api/admin/sales/rec-1" || path === "/api/admin/sales/rec-1/costs/sync")) {
        sent.push({ url: path, method: "PUT", body: JSON.parse(String(init.body)) });
        return json(sale);
      }
      if (path === "/api/admin/sales/rec-1") return json(sale);
      return undefined;
    };
  }
  async function openEdit() {
    await renderPage();
    fireEvent.click(screen.getByRole("tab", { name: /^รายการขาย/ })); // the table is in its own tab
    fireEvent.click(screen.getByRole("button", { name: "แก้ไข" }));
    return screen.findByRole("dialog", { name: "แก้ไขรายการ" });
  }
  const inputUnder = (dialog: HTMLElement, label: RegExp) => within(dialog).getByText(label).parentElement!.querySelector("input")!;

  it("says where the sale came from and what can still be changed here, with a link to the document", async () => {
    serve(LINKED);
    const dialog = await openEdit();
    const banner = within(dialog).getByTestId("sale-accounting-lock");
    expect(within(banner).getByText("ยอดขายนี้มาจากใบแจ้งหนี้ INV-2026-0007")).toBeTruthy();
    expect(banner.textContent).toContain(
      "ยอดเงิน วันที่ขาย ลูกค้า เซลล์ สินค้า และเลขเอกสาร แก้ได้ที่ระบบบัญชีเท่านั้น — ที่นี่แก้ได้เฉพาะ ต้นทุน หมายเหตุ เลขใบส่งของ การรับประกัน และ Serial"
    );
    expect(within(banner).getByRole("link", { name: "เปิดใบแจ้งหนี้" })).toHaveAttribute("href", "/accounting/invoices/inv-1");
  });

  it("locks what the invoice owns — and leaves costs, delivery note and note editable", async () => {
    serve(LINKED);
    const dialog = await openEdit();
    for (const locked of [
      within(dialog).getByLabelText(/ขายเครื่อง/),
      within(dialog).getByLabelText(/ขายงานบริการ/),
      inputUnder(dialog, /^วันที่ขาย/),
      within(dialog).getByPlaceholderText("ชื่อเครื่อง / สินค้า / บริการ"),
      inputUnder(dialog, /^จำนวน/),
      inputUnder(dialog, /ราคาต่อหน่วย/),
      inputUnder(dialog, /^ยอดรวม/),
      poInput(),
      within(dialog).getByPlaceholderText("เลขที่ใบแจ้งหนี้"),
      within(dialog).getByPlaceholderText("เลขที่ใบเสร็จ"),
    ]) {
      expect(locked).toBeDisabled();
    }
    // The salesperson's dropdown is a button in a disabled fieldset too.
    expect(within(dialog).getByRole("button", { name: /สมชาย/ })).toBeDisabled();

    // What stays.
    expect(within(dialog).getByPlaceholderText("เลขที่ใบส่งสินค้า")).not.toBeDisabled();
    expect(screen.getByDisplayValue("หมายเหตุเดิม")).not.toBeDisabled();
    expect(screen.getByDisplayValue("ค่ารถ")).not.toBeDisabled();
    expect(within(dialog).getByRole("button", { name: /\+ เพิ่มรายการต้นทุน/ })).not.toBeDisabled();
  });

  it("saves the costs of an invoice's sale with no PO number on it — the empty PO does not block it", async () => {
    serve(LINKED);
    const dialog = await openEdit();
    expect(poInput().value).toBe("");
    const costRow = screen.getByDisplayValue("ค่ารถ").parentElement!;
    fireEvent.change(within(costRow).getByPlaceholderText("0"), { target: { value: "800" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "บันทึกการแก้ไข" }));

    await waitFor(() => expect(sent.map((s) => s.url)).toEqual(["/api/admin/sales/rec-1", "/api/admin/sales/rec-1/costs/sync"]));
    expect(within(dialog).queryByTestId("sale-form-missing")).toBeNull();
    expect((sent[1].body as { amount: number }[])[0].amount).toBe(800);
    await waitFor(() => expect(formDialog()).toBeNull());
  });

  it("does not show the multi-line banner on top — its advice to delete and recreate is wrong for an invoice's sale", async () => {
    serve(LINKED, [{ id: "i1" }, { id: "i2" }]);
    const dialog = await openEdit();
    expect(within(dialog).getByTestId("sale-accounting-lock")).toBeTruthy();
    expect(within(dialog).queryByText(/ใบขายนี้มีสินค้า/)).toBeNull();
    expect(within(dialog).getByPlaceholderText("ชื่อเครื่อง / สินค้า / บริการ")).toBeDisabled();
  });

  it("names the document by its type alone while it has no number — no double space", async () => {
    serve({ ...LINKED, accountingDoc: { id: "inv-9", docType: "INV", docNo: null } });
    const dialog = await openEdit();
    expect(within(dialog).getByText("ยอดขายนี้มาจากใบแจ้งหนี้")).toBeTruthy();
    expect(within(dialog).getByRole("link", { name: "เปิดใบแจ้งหนี้" })).toHaveAttribute("href", "/accounting/invoices/inv-9");
  });

  // A debit note's sale has quantity 0 (value added, no units). The form showed it as 1, and PUT refuses qty 0 for a
  // hand-typed sale — so a locked sale leaves qty out and the server keeps the one it has.
  describe("its quantity", () => {
    const DEBIT_DOC = { id: "dn-1", docType: "DN", docNo: "DN2026110001" };
    const DEBIT = { ...LINKED, qty: 0, unitPrice: 1000, totalAmount: 1000, invoiceRef: "DN2026110001", accountingDoc: DEBIT_DOC };
    const MACHINES = [
      { id: "e1", serialNumber: "SN-1", productId: "p1", productName: "เครื่องชั่ง" },
      { id: "e2", serialNumber: "SN-2", productId: "p1", productName: "เครื่องชั่ง" },
    ];
    const saveAndRead = async (dialog: HTMLElement) => {
      fireEvent.click(within(dialog).getByRole("button", { name: "บันทึกการแก้ไข" }));
      await waitFor(() => expect(sent.map((s) => s.url)).toEqual(["/api/admin/sales/rec-1", "/api/admin/sales/rec-1/costs/sync"]));
      return sent[0].body as Record<string, unknown>;
    };

    it("opens a debit note's sale with its stored 0, not 1, and does not send it", async () => {
      serve(DEBIT);
      const dialog = await openEdit();
      // The box shows an empty value for 0 (and "1" when the quantity was 1).
      expect(inputUnder(dialog, /^จำนวน/).value).toBe("");
      const body = await saveAndRead(dialog);
      expect("qty" in body).toBe(false);
      // The rest goes as before.
      expect(body.totalAmount).toBe(1000);
      expect(body.note).toBe("หมายเหตุเดิม");
    });

    it("leaves qty out of a locked sale's save whatever it holds, and sends its machines as before", async () => {
      serve({ ...LINKED, saleType: "equipment", qty: 2, equipments: MACHINES });
      const dialog = await openEdit();
      expect(inputUnder(dialog, /^จำนวน/).value).toBe("2");
      const body = await saveAndRead(dialog);
      expect("qty" in body).toBe(false);
      expect(body.equipments).toEqual([{ id: "e1", serialNumber: "SN-1" }, { id: "e2", serialNumber: "SN-2" }]);
      expect(body.serialNumbers).toEqual(["SN-1", "SN-2"]);
    });

    it("still trims the machines to the stored quantity when the quantity itself is left out", async () => {
      serve({ ...LINKED, saleType: "equipment", qty: 1, equipments: MACHINES });
      const dialog = await openEdit();
      const body = await saveAndRead(dialog);
      expect("qty" in body).toBe(false);
      expect(body.equipments).toEqual([{ id: "e1", serialNumber: "SN-1" }]);
      expect(body.serialNumbers).toEqual(["SN-1"]);
    });

    it("sends the quantity of a sale no document made, as before", async () => {
      serve(RECORD);
      const dialog = await openEdit();
      expect(inputUnder(dialog, /^จำนวน/).value).toBe("2");
      const body = await saveAndRead(dialog);
      expect(body.qty).toBe(2);
    });
  });

  it("leaves an ordinary sale exactly as it was — no banner, nothing locked, the PO still required", async () => {
    serve(RECORD);
    const dialog = await openEdit();
    expect(within(dialog).queryByTestId("sale-accounting-lock")).toBeNull();
    expect(poInput()).not.toBeDisabled();
    expect(within(dialog).getByPlaceholderText("เลขที่ใบแจ้งหนี้")).not.toBeDisabled();
    expect(inputUnder(dialog, /^วันที่ขาย/)).not.toBeDisabled();
    expect(within(dialog).getByPlaceholderText("ชื่อเครื่อง / สินค้า / บริการ")).not.toBeDisabled();
    // ...and the empty PO of a sale that had none is still asked for.
    fireEvent.change(poInput(), { target: { value: "" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "บันทึกการแก้ไข" }));
    expect((await within(dialog).findByTestId("sale-form-missing")).textContent).toContain("อ้างอิง PO");
    expect(sent).toEqual([]);
  });
});

describe("dashboard sale form — a fresh start", () => {
  it("does not carry the red marks of an earlier attempt into a new form", async () => {
    const dialog = await openNewSale();
    fireEvent.click(within(dialog).getByRole("button", { name: "บันทึกยอดขาย" }));
    await waitFor(() => expect(document.querySelectorAll(".error-border").length).toBeGreaterThan(0));

    fireEvent.click(within(dialog).getByRole("button", { name: "ปิด" }));
    expect(formDialog()).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "บันทึกยอดขาย" }));
    expect(formDialog()).toBeTruthy();
    expect(document.querySelectorAll(".error-border").length).toBe(0);
  });

  // Item 4 — the list of what is missing stays in the form, by the save button, until it is all filled.
  it("keeps what is missing in the form — each thing drops off, and its red border goes, as it is filled", async () => {
    const dialog = await openNewSale();
    fireEvent.click(within(dialog).getByRole("button", { name: "บันทึกยอดขาย" }));
    const notice = await within(dialog).findByTestId("sale-form-missing");
    expect(notice.getAttribute("role")).toBe("alert");
    expect(notice.textContent).toMatch(/^กรุณากรอก:/);
    expect(notice.textContent).toContain("อ้างอิง PO");
    const po = within(dialog).getByPlaceholderText("เลขที่ใบ PO");
    expect(po.className).toContain("error-border");

    fireEvent.change(po, { target: { value: "PO-2569-01" } });
    expect(within(dialog).getByTestId("sale-form-missing").textContent).not.toContain("อ้างอิง PO");
    expect(po.className).not.toContain("error-border");
    // The rest is still said — nothing vanished on a timer.
    expect(within(dialog).getByTestId("sale-form-missing").textContent).toContain("ชื่อสินค้า");
  });
});

describe("dashboard — บันทึกยอดขาย with the accounting module on", () => {
  it("leads to a new invoice instead of the form — issuing it records the sale here", async () => {
    vi.unstubAllEnvs(); // the module is on outside production
    await renderPage();
    const link = screen.getByRole("link", { name: /บันทึกยอดขาย/ });
    expect(link).toHaveAttribute("href", "/accounting/invoices/new");
    expect(screen.queryByRole("button", { name: "บันทึกยอดขาย" })).toBeNull();
  });
});

// Item 9 — the form in sections, the bill's money always in sight, one green for "save".
describe("dashboard sale form — sections and the bill's money", () => {
  it("heads its parts: what was sold, to whom, what it cost, its documents, a note", async () => {
    const dialog = await openNewSale();
    const headings = within(dialog).getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
    expect(headings).toEqual(expect.arrayContaining(["ข้อมูลการขาย", "สินค้าและลูกค้า", "ต้นทุน", "เอกสารอ้างอิง", "หมายเหตุ"]));
    // A machine sale has its warranty under its own heading; a service sale has none.
    expect(headings).toContain("การรับประกัน");
    fireEvent.click(within(dialog).getByLabelText(/ขายงานบริการ/));
    expect(within(dialog).queryByRole("heading", { name: "การรับประกัน" })).toBeNull();
  });

  it("shows sales, cost, profit and margin by the save button — as they are typed", async () => {
    const dialog = await openNewSale();
    expect(within(dialog).queryByTestId("sale-form-summary")).toBeNull();
    fireEvent.click(within(dialog).getByLabelText(/ขายงานบริการ/));
    const priceBox = within(dialog).getByText(/ราคาต่อหน่วย/).parentElement!.querySelector("input")!;
    fireEvent.change(priceBox, { target: { value: "1000" } });
    fireEvent.click(within(dialog).getByRole("button", { name: /เปิด ตัวช่วยคำนวณต้นทุน/ }));
    const costRow = within(dialog).getByPlaceholderText("รายละเอียด (เช่น ค่ารถไปส่ง)").parentElement!;
    fireEvent.change(within(costRow).getByPlaceholderText("0"), { target: { value: "1200" } });
    const summary = within(dialog).getByTestId("sale-form-summary");
    expect(summary.textContent).toMatch(/ยอดขาย ฿1,000\.00/);
    expect(summary.textContent).toMatch(/ต้นทุน ฿1,200\.00/);
    expect(summary.textContent).toMatch(/กำไร ฿-200\.00/);
    expect(within(summary).getByText("อัตรากำไร -20%").className).toContain("bg-red-600");
    expect(summary.textContent).not.toContain("Margin");
    // The save button is the header's orange (navy words), not a second colour for the same action.
    const save = within(dialog).getByRole("button", { name: "บันทึกยอดขาย" });
    expect(save.className).toContain("bg-[var(--brand-orange)]");
    expect(save.className).toContain("text-[var(--brand-navy)]");
    expect(save.className).toContain("hover:bg-[var(--brand-orange-hover)]");
    expect(save.className).not.toContain("text-white");
  });

  it("keeps the margin badge's meaning colours: 20% and over green, 10-20% amber, under that red", async () => {
    const dialog = await openNewSale();
    fireEvent.click(within(dialog).getByLabelText(/ขายงานบริการ/));
    const priceBox = within(dialog).getByText(/ราคาต่อหน่วย/).parentElement!.querySelector("input")!;
    fireEvent.change(priceBox, { target: { value: "1000" } });
    fireEvent.click(within(dialog).getByRole("button", { name: /เปิด ตัวช่วยคำนวณต้นทุน/ }));
    const costBox = () => within(within(dialog).getByPlaceholderText("รายละเอียด (เช่น ค่ารถไปส่ง)").parentElement!).getByPlaceholderText("0");
    const badge = (text: string) => within(within(dialog).getByTestId("sale-form-summary")).getByText(text);
    fireEvent.change(costBox(), { target: { value: "700" } }); // profit 300 → 30%
    expect(badge("อัตรากำไร 30%").className).toContain("bg-emerald-100");
    fireEvent.change(costBox(), { target: { value: "850" } }); // 15%
    expect(badge("อัตรากำไร 15%").className).toContain("bg-amber-100");
    fireEvent.change(costBox(), { target: { value: "950" } }); // 5%
    expect(badge("อัตรากำไร 5%").className).toContain("bg-red-100");
  });

  it("draws the form's cost box and its fields in orange, not green or indigo — and in Thai words", async () => {
    const dialog = await openNewSale();
    const open = within(dialog).getByRole("button", { name: /เปิด ตัวช่วยคำนวณต้นทุน/ });
    expect(open.className).toContain("text-[var(--brand-orange-text)]");
    const box = open.closest("div.border-dashed") as HTMLElement;
    expect(box.className).toContain("border-orange-300");
    expect(box.className).toContain("bg-orange-50/50");
    // The cost box and the page's own fields: nothing green for decoration, nothing indigo.
    fireEvent.click(open);
    expect(box.innerHTML).not.toMatch(/\b(?:indigo|sky|violet|purple|blue|yellow|emerald)-\d/);
    expect(within(box).getByRole("button", { name: "+ เพิ่มรายการต้นทุน" }).className).toContain("text-[var(--brand-orange-text)]");
    expect(within(dialog).getByPlaceholderText("เลขที่ใบ PO").className).toContain("focus:border-orange-400");
    expect(within(dialog).getByPlaceholderText("เลขที่ใบ PO").className).not.toContain("indigo");
    expect(within(dialog).getByRole("radio", { name: /ขายเครื่อง/ }).className).toContain("text-orange-600");
    expect(within(dialog).getByRole("radio", { name: /ขายงานบริการ/ }).className).toContain("text-orange-600");
    // Thai words for the invoice reference and the kind of sale.
    expect(within(dialog).getByText("อ้างอิงใบแจ้งหนี้")).toBeTruthy();
    expect(within(dialog).getByPlaceholderText("เลขที่ใบแจ้งหนี้")).toBeTruthy();
    expect(within(dialog).queryByText(/Invoice|Service/)).toBeNull();
  });
});
