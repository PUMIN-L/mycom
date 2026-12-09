/**
 * /dashboard — the owner's tool to delete the OLD hand-typed sales
 * (app/dashboard/ManualSalesCleanup.tsx). "ลบยอดขายเก่าที่เคยกรอกเองบน Dashboard
 * ทั้งหมด": they were typed before the accounting module and have no payment
 * data. The delete cannot be undone and runs on the live database, so the screen
 * shows exactly what would go and the owner confirms by typing "ลบ {n} รายการ".
 */
import { render, screen, fireEvent, waitFor, cleanup, within, act } from "@testing-library/react";
import { describe, it, expect, vi, afterEach } from "vitest";
import ManualSalesCleanup from "@/app/dashboard/ManualSalesCleanup";
import { displayText } from "@/app/lib/stripHtml";

const ROWS = [
  { id: "s1", saleDate: "2026-03-20", productName: "เครื่องวัดความดัน", customerName: "คุณสมชาย", companyName: "บริษัท ก จำกัด", totalAmount: 1500, costAmount: 900, machines: 2 },
  { id: "s2", saleDate: "2026-01-05", productName: "ค่าบริการ", customerName: "", companyName: "", totalAmount: 2500.5, costAmount: 0, machines: 0 },
  { id: "s3", saleDate: "2026-02-11", productName: "เครื่องชั่ง", customerName: "คุณสมหญิง", companyName: "", totalAmount: 0, costAmount: 300.25, machines: 1 },
];
const LIST = {
  rows: ROWS,
  summary: { count: 3, totalAmount: 4000.5, costAmount: 1200.25, firstDate: "2026-01-05", lastDate: "2026-03-20", machines: 3 },
};
const EMPTY = { rows: [], summary: { count: 0, totalAmount: 0, costAmount: 0, firstDate: null, lastDate: null, machines: 0 } };

type Answer = { status: number; body: unknown };

/** GET answers `list`, POST answers `purge` (or whatever the test sets). */
function stub(list: Answer, purge: Answer | (() => Promise<Answer>) = { status: 200, body: { deleted: 3, skipped: 0, machinesUnlinked: 3, totalAmount: 4000.5 } }) {
  const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
    const a = init?.method === "POST" ? (typeof purge === "function" ? await purge() : purge) : list;
    return { ok: a.status < 400, status: a.status, json: async () => a.body } as unknown as Response;
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const gets = (f: ReturnType<typeof stub>) => f.mock.calls.filter(([, init]) => (init?.method ?? "GET") === "GET");
const posts = (f: ReturnType<typeof stub>) => f.mock.calls.filter(([, init]) => init?.method === "POST");

function mount() {
  const showToast = vi.fn();
  const onPurged = vi.fn();
  const view = render(<ManualSalesCleanup showToast={showToast} onPurged={onPurged} />);
  return { ...view, showToast, onPurged };
}

async function openModal() {
  fireEvent.click(await screen.findByRole("button", { name: "ดูและลบยอดขายเก่า" }));
  return await screen.findByRole("dialog");
}
const typeConfirm = (text: string) => fireEvent.change(screen.getByLabelText(/พิมพ์ “ลบ 3 รายการ” เพื่อยืนยัน/), { target: { value: text } });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("the notice bar", () => {
  it("asks the server what is there, never cached", async () => {
    const f = stub({ status: 200, body: LIST });
    mount();
    await screen.findByTestId("manual-sales-bar");
    expect(f).toHaveBeenCalledWith("/api/accounting/manual-sales", { cache: "no-store" });
  });

  it("says how many and how much — and offers the button", async () => {
    stub({ status: 200, body: LIST });
    mount();
    const bar = await screen.findByTestId("manual-sales-bar");
    expect(bar.textContent).toContain("มียอดขายที่กรอกเองบน Dashboard (ไม่ได้มาจากใบแจ้งหนี้) 3 รายการ รวม ฿4,000.50");
    expect(within(bar).getByRole("button", { name: "ดูและลบยอดขายเก่า" })).toBeInTheDocument();
    // Nothing is open until the button is pressed.
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("is not there when nothing is left to delete", async () => {
    const f = stub({ status: 200, body: EMPTY });
    const { container } = mount();
    await waitFor(() => expect(f).toHaveBeenCalled());
    await waitFor(() => expect(container).toBeEmptyDOMElement());
  });

  it.each([401, 403, 404, 500])("is not there when the answer is %i (no 2FA, module off, not signed in, a failure) — the dashboard stays quiet", async (status) => {
    const f = stub({ status, body: { error: "x" } });
    const { container } = mount();
    await waitFor(() => expect(f).toHaveBeenCalled());
    await waitFor(() => expect(container).toBeEmptyDOMElement());
  });

  it("is not there for an answer of the wrong shape, or a dropped connection", async () => {
    let f = stub({ status: 200, body: [] });
    let view = mount();
    await waitFor(() => expect(f).toHaveBeenCalled());
    await waitFor(() => expect(view.container).toBeEmptyDOMElement());
    cleanup();
    f = stub({ status: 200, body: { rows: "x", summary: { count: "3" } } });
    view = mount();
    await waitFor(() => expect(f).toHaveBeenCalled());
    await waitFor(() => expect(view.container).toBeEmptyDOMElement());
    cleanup();
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    view = mount();
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    await waitFor(() => expect(view.container).toBeEmptyDOMElement());
  });
});

describe("the window", () => {
  it("shows the summary — how many, the sales and the cost, the days it covers", async () => {
    stub({ status: 200, body: LIST });
    mount();
    const dialog = await openModal();
    expect(dialog).toHaveAttribute("aria-modal", "true");
    const summary = within(dialog).getByTestId("manual-sales-summary").textContent ?? "";
    expect(summary).toContain("จำนวน 3 รายการ");
    expect(summary).toContain("ยอดขายรวม ฿4,000.50");
    expect(summary).toContain("ต้นทุนรวม ฿1,200.25");
    expect(summary).toContain("วันที่ 5 ม.ค. 2569 – 20 มี.ค. 2569");
  });

  it("lists every sale that would go: day, product, customer / company, sales, cost, machines", async () => {
    stub({ status: 200, body: LIST });
    mount();
    const dialog = await openModal();
    const table = within(dialog).getByRole("table");
    expect(within(table).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["วันที่ขาย", "สินค้า", "ลูกค้า / บริษัท", "ยอดขาย", "ต้นทุน", "เครื่อง"]);
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(3);
    const cells = (i: number) => within(rows[i]).getAllByRole("cell").map((c) => c.textContent);
    expect(cells(0)).toEqual(["20 มี.ค. 2569", "เครื่องวัดความดัน", "คุณสมชาย / บริษัท ก จำกัด", "1,500.00", "900.00", "2"]);
    expect(cells(1)).toEqual(["5 ม.ค. 2569", "ค่าบริการ", "—", "2,500.50", "0.00", "0"]);
    expect(cells(2)).toEqual(["11 ก.พ. 2569", "เครื่องชั่ง", "คุณสมหญิง", "0.00", "300.25", "1"]);
  });

  it("a product name that carries HTML or entities (a catalog title) reads as plain text", async () => {
    const html = "<b>เครื่อง</b> A &amp; B";
    stub({ status: 200, body: { ...LIST, rows: [{ ...ROWS[0], productName: html }, ...ROWS.slice(1)] } });
    mount();
    const dialog = await openModal();
    const row = within(within(dialog).getByRole("table")).getAllByRole("row")[1];
    const name = within(row).getAllByRole("cell")[1];
    expect(name.textContent).toBe(displayText(html));
    expect(name.textContent).toBe("เครื่อง A & B");
    expect(name.querySelector("b")).toBeNull();
  });

  it("warns, in a red-bordered box: it cannot be undone, what disappears, that the machines stay, what is not touched", async () => {
    stub({ status: 200, body: LIST });
    mount();
    const dialog = await openModal();
    const box = within(dialog).getByTestId("manual-sales-warnings");
    expect(box.className).toMatch(/border-red/);
    const items = within(box).getAllByRole("listitem").map((li) => li.textContent);
    expect(items).toEqual([
      "ลบแล้วกู้คืนไม่ได้ — ควรสำรองข้อมูล (backup) ฐานข้อมูลก่อนกดลบ",
      "ยอดขายและต้นทุนของรายการเหล่านี้จะหายจากกราฟ รายงาน และหน้ารายจ่าย (ส่วน “ต้นทุนขาย”) ตัวเลขเดือนเก่าจะลดลง",
      "เครื่องของลูกค้า 3 เครื่องยังอยู่ครบ พร้อมประกันและประวัติบริการ — แค่ไม่ผูกกับยอดขายแล้ว",
      "ไม่กระทบใบแจ้งหนี้ ใบเสร็จ ค่าคอมมิชชั่น และรายจ่ายบริษัท",
    ]);
  });

  it("the red button stays disabled until the text is typed — “ลบ 3 รายการ”, nothing else in it", async () => {
    stub({ status: 200, body: LIST });
    mount();
    const dialog = await openModal();
    const confirm = () => within(dialog).getByRole("button", { name: "ลบ 3 รายการ" });
    expect(confirm()).toBeDisabled();
    for (const wrong of ["ลบ 2 รายการ", "ลบ3รายการ", "ลบ  3 รายการ", "ลบ 3  รายการ", "ลบ 3 รายการx", "xลบ 3 รายการ", "delete", "   "]) {
      typeConfirm(wrong);
      expect(confirm()).toBeDisabled();
    }
    typeConfirm("ลบ 3 รายการ");
    expect(confirm()).toBeEnabled();
    typeConfirm("ลบ 3 รายการ.");
    expect(confirm()).toBeDisabled();
  });

  it("a stray space before or after the text (easy to type in Thai) does not leave the button disabled", async () => {
    stub({ status: 200, body: LIST });
    mount();
    const dialog = await openModal();
    const confirm = () => within(dialog).getByRole("button", { name: "ลบ 3 รายการ" });
    for (const padded of ["  ลบ 3 รายการ ", "ลบ 3 รายการ ", " ลบ 3 รายการ", "\tลบ 3 รายการ "]) {
      typeConfirm(padded);
      expect(confirm()).toBeEnabled();
    }
  });

  it("a click on a disabled button sends nothing", async () => {
    const f = stub({ status: 200, body: LIST });
    mount();
    const dialog = await openModal();
    fireEvent.click(within(dialog).getByRole("button", { name: "ลบ 3 รายการ" }));
    expect(posts(f)).toHaveLength(0);
  });

  it("Esc closes it, like the dashboard's other windows; so do ยกเลิก and ✕ — nothing sent", async () => {
    const f = stub({ status: 200, body: LIST });
    mount();
    await openModal();
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await openModal();
    fireEvent.click(screen.getByRole("button", { name: "ยกเลิก" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await openModal();
    fireEvent.click(screen.getByRole("button", { name: "ปิด" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(posts(f)).toHaveLength(0);
    // The bar is still there for the next time.
    expect(screen.getByTestId("manual-sales-bar")).toBeInTheDocument();
  });

  it("a text typed, then closed, is gone when it opens again", async () => {
    stub({ status: 200, body: LIST });
    mount();
    await openModal();
    typeConfirm("ลบ 3 รายการ");
    fireEvent.click(screen.getByRole("button", { name: "ยกเลิก" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await openModal();
    expect(screen.getByLabelText(/พิมพ์ “ลบ 3 รายการ” เพื่อยืนยัน/)).toHaveValue("");
    expect(screen.getByRole("button", { name: "ลบ 3 รายการ" })).toBeDisabled();
  });
});

describe("deleting", () => {
  it("sends exactly the ids it listed and the confirmation", async () => {
    const f = stub({ status: 200, body: LIST });
    mount();
    await openModal();
    typeConfirm("ลบ 3 รายการ");
    fireEvent.click(screen.getByRole("button", { name: "ลบ 3 รายการ" }));
    await waitFor(() => expect(posts(f)).toHaveLength(1));
    const [url, init] = posts(f)[0];
    expect(url).toBe("/api/accounting/manual-sales");
    expect(init?.headers).toMatchObject({ "Content-Type": "application/json" });
    expect(JSON.parse(String(init?.body))).toEqual({ ids: ["s1", "s2", "s3"], confirmText: "ลบ 3 รายการ" });
  });

  it("typed with stray spaces, it sends the canonical text — the server's exact check still holds", async () => {
    const f = stub({ status: 200, body: LIST });
    mount();
    await openModal();
    typeConfirm("  ลบ 3 รายการ ");
    fireEvent.click(screen.getByRole("button", { name: "ลบ 3 รายการ" }));
    await waitFor(() => expect(posts(f)).toHaveLength(1));
    expect(JSON.parse(String(posts(f)[0][1]?.body))).toEqual({ ids: ["s1", "s2", "s3"], confirmText: "ลบ 3 รายการ" });
  });

  it("success: a toast, the window closes, the page refreshes its figures and list, the bar asks again", async () => {
    const list: Answer = { status: 200, body: LIST };
    const f = stub(list, { status: 200, body: { deleted: 3, skipped: 0, machinesUnlinked: 3, totalAmount: 4000.5 } });
    const { showToast, onPurged } = mount();
    await openModal();
    typeConfirm("ลบ 3 รายการ");
    list.body = EMPTY; // what the server will say once they are gone
    fireEvent.click(screen.getByRole("button", { name: "ลบ 3 รายการ" }));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith("ลบยอดขายเก่าแล้ว 3 รายการ", "success"));
    expect(onPurged).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).toBeNull();
    // The bar asked again: nothing is left, so it is gone.
    await waitFor(() => expect(gets(f)).toHaveLength(2));
    await waitFor(() => expect(screen.queryByTestId("manual-sales-bar")).toBeNull());
  });

  it("says how many were skipped — rows that changed since the list was read", async () => {
    stub({ status: 200, body: LIST }, { status: 200, body: { deleted: 2, skipped: 1, machinesUnlinked: 2, totalAmount: 4000 } });
    const { showToast, onPurged } = mount();
    await openModal();
    typeConfirm("ลบ 3 รายการ");
    fireEvent.click(screen.getByRole("button", { name: "ลบ 3 รายการ" }));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith("ลบยอดขายเก่าแล้ว 2 รายการ · ข้าม 1 รายการ", "success"));
    expect(onPurged).toHaveBeenCalledTimes(1);
  });

  it("an error from the server is shown in the window, which stays open — no toast, no refresh", async () => {
    stub({ status: 200, body: LIST }, { status: 400, body: { error: "กรุณาพิมพ์ “ลบ 3 รายการ” ให้ตรงเพื่อยืนยัน" } });
    const { showToast, onPurged } = mount();
    const dialog = await openModal();
    typeConfirm("ลบ 3 รายการ");
    fireEvent.click(screen.getByRole("button", { name: "ลบ 3 รายการ" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("กรุณาพิมพ์ “ลบ 3 รายการ” ให้ตรงเพื่อยืนยัน");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(showToast).not.toHaveBeenCalled();
    expect(onPurged).not.toHaveBeenCalled();
    // The button is usable again (the text is still typed).
    expect(within(dialog).getByRole("button", { name: "ลบ 3 รายการ" })).toBeEnabled();
  });

  it("a dropped connection is said, and the window stays open", async () => {
    const f = stub({ status: 200, body: LIST });
    f.mockImplementation(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === "POST") throw new TypeError("Failed to fetch");
      return { ok: true, status: 200, json: async () => LIST } as unknown as Response;
    });
    const { showToast } = mount();
    const dialog = await openModal();
    typeConfirm("ลบ 3 รายการ");
    fireEvent.click(screen.getByRole("button", { name: "ลบ 3 รายการ" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("ตรวจสอบการเชื่อมต่อ");
    expect(showToast).not.toHaveBeenCalled();
  });

  it("while it sends: กำลังลบ…, the button and every way to close are disabled, Esc does nothing", async () => {
    let release: (a: Answer) => void = () => {};
    const f = stub({ status: 200, body: LIST }, () => new Promise<Answer>((resolve) => { release = resolve; }));
    const { showToast } = mount();
    const dialog = await openModal();
    typeConfirm("ลบ 3 รายการ");
    fireEvent.click(screen.getByRole("button", { name: "ลบ 3 รายการ" }));
    const sending = await within(dialog).findByRole("button", { name: "กำลังลบ…" });
    expect(sending).toBeDisabled();
    expect(within(dialog).getByRole("button", { name: "ยกเลิก" })).toBeDisabled();
    expect(within(dialog).getByRole("button", { name: "ปิด" })).toBeDisabled();
    expect(within(dialog).getByLabelText(/พิมพ์ “ลบ 3 รายการ” เพื่อยืนยัน/)).toBeDisabled();
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.click(dialog.parentElement as HTMLElement); // the backdrop
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    // And a second press cannot send a second delete.
    fireEvent.click(sending);
    expect(posts(f)).toHaveLength(1);
    await act(async () => release({ status: 200, body: { deleted: 3, skipped: 0, machinesUnlinked: 3, totalAmount: 4000.5 } }));
    await waitFor(() => expect(showToast).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
