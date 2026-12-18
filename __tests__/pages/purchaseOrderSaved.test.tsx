/**
 * /purchase-order/saved — the list of saved purchase orders (step P.4, 2026-12-17: it moved here from a small table under the paper on /purchase-order).
 * It is the quotation's saved page (pages/quotationSaved.test.tsx) for purchase orders, plus a STATUS filter.
 *
 * The network is mocked throughout: this file is about what the SCREEN does — which rows a search, a date range or a status leaves visible, what ลบที่เลือก
 * actually sends, and what it says when the server refuses some. The rules themselves are unit-tested in __tests__/lib/poSavedFilter.test.ts.
 *
 * The properties worth pinning are the ones a refactor would quietly break:
 *   • the date range follows the date PRINTED on the PO (`docDate`), and only a PO without one falls back to the day it was saved;
 *   • a bulk delete never touches a ticked row the filter (search, dates or status) has hidden;
 *   • a refused PO is NAMED with its reason, never folded into a count; the ones that did go are removed, the refused ones stay;
 *   • ticking a row, or its bin, does not also open it;
 *   • a PO of ANY status can be deleted.
 */
import { render, screen, fireEvent, waitFor, within, cleanup, configure } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import SavedPurchaseOrdersPage from "@/app/purchase-order/saved/page";

// Under the full parallel run with coverage (the pre-push hook) a starved
// worker has missed testing-library's 1 s default wait, e.g. for a delete that
// is still running. One test here waits for a row to go away (a `queryBy...`
// turning null); that wait ends the moment the row is gone, and no test relies
// on a wait running out to prove something never appears, so a longer ceiling
// costs the passing tests nothing. The test's own limit is raised with it: a
// test that chains several 5 s waits can outlast even the project's 15 s
// default.
configure({ asyncUtilTimeout: 5_000 });
vi.setConfig({ testTimeout: 30_000 });

const push = vi.fn();
const replace = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace, prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/purchase-order/saved",
  useSearchParams: () => new URLSearchParams(),
}));
const auth = { isLoggedIn: true, isLoading: false };
vi.mock("@/app/context/AuthContext", () => ({
  useAuth: () => auth,
}));

/** 10:00 Bangkok on the given day — unambiguously that Bangkok date. */
const at = (day: string) => `${day}T03:00:00.000Z`;

/**
 * As `/api/purchase-orders` answers: newest SAVED first. The dates on the papers differ from the days they were saved on (po-15 was saved the day after the
 * date it carries), so a range on the wrong one shows.
 *   active:     po-17, po-nodate        cancelled: po-15        superseded: po-10
 */
const POS = [
  { id: "po-17", docNo: "PO171226-01", docDate: "2026-12-17", createdAt: at("2026-12-17"), supplier: "บริษัท กอไก่ จำกัด", total: 10700, cancelledAt: null, supersededById: null },
  { id: "po-15", docNo: "PO151226-02", docDate: "2026-12-15", createdAt: at("2026-12-16"), supplier: "ห้างขอไข่", total: 5350, cancelledAt: at("2026-12-16"), supersededById: null },
  { id: "po-10", docNo: "PO101226-01", docDate: "2026-12-10", createdAt: at("2026-12-10"), supplier: "บริษัท กอไก่ จำกัด", total: 2140, cancelledAt: null, supersededById: "po-17" },
  // A PO saved with no date on it: filed under the day it was saved.
  { id: "po-nodate", docNo: "PO011226-01", docDate: "", createdAt: at("2026-12-01"), supplier: "Acme Trading", total: 1070, cancelledAt: null, supersededById: null },
];

interface DeleteBehaviour {
  /** Per PO id: what its DELETE answers. Default = 200. */
  [id: string]: { status?: number; body?: unknown };
}

function mockFetch(deletes: DeleteBehaviour = {}, list: unknown = POS, listStatus = 200) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const json = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body });
    if (init?.method === "DELETE") {
      const id = decodeURIComponent(url.split("/").pop()!);
      const behaviour = deletes[id] ?? {};
      return json(behaviour.status ?? 200, behaviour.body ?? { success: true });
    }
    if (url === "/api/purchase-orders") return json(listStatus, list);
    return json(404, {});
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const deleteCalls = (m: ReturnType<typeof mockFetch>) =>
  m.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === "DELETE").map(([u]) => String(u));

const TABLE = "po-saved-table";
/** The PO numbers currently in the table, top to bottom. */
const visibleDocNos = () =>
  screen.queryByTestId(TABLE)
    ? screen
        .getAllByRole("row")
        .slice(1)
        .map((row) => row.querySelector("td:nth-child(2) a")?.textContent?.trim() ?? "")
    : [];

const setRange = (from?: string, to?: string) => {
  if (from !== undefined) fireEvent.change(screen.getByPlaceholderText("วันที่เริ่มต้น"), { target: { value: from } });
  if (to !== undefined) fireEvent.change(screen.getByPlaceholderText("วันที่สิ้นสุด"), { target: { value: to } });
};

const search = (value: string) => fireEvent.change(screen.getByRole("textbox", { name: "ค้นหาใบสั่งซื้อ" }), { target: { value } });

/** The status filter's closed button, and its open panel. */
const statusButton = () => document.getElementById("po-saved-status") as HTMLButtonElement;
const statusPanel = () => document.querySelector<HTMLElement>("[data-dropdown-panel]")!;
/** Open the status filter and pick the row that starts with this word (the label carries its count too: "ยกเลิกแล้ว (1)"). */
function pickStatus(word: string) {
  fireEvent.click(statusButton());
  const option = within(statusPanel())
    .getAllByText(new RegExp(`^${word}`))
    .find((el) => el.closest("button"))!;
  fireEvent.click(option);
}

/** Renders and waits for the first load to finish. */
async function renderPage(deletes?: DeleteBehaviour, list?: unknown) {
  const fetchMock = mockFetch(deletes, list);
  render(<SavedPurchaseOrdersPage />);
  await screen.findByTestId(TABLE);
  return fetchMock;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-17T03:00:00.000Z"));
  auth.isLoggedIn = true;
  auth.isLoading = false;
});

afterEach(() => {
  vi.useRealTimers();
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("/purchase-order/saved — the list", () => {
  it("lists every saved PO in the order the server gave, with the supplier, the total, the date on the paper and the status", async () => {
    await renderPage();
    expect(visibleDocNos()).toEqual(["PO171226-01", "PO151226-02", "PO101226-01", "PO011226-01"]);
    const row = screen.getByText("PO151226-02").closest("tr")!;
    expect(row.textContent).toContain("ห้างขอไข่");
    expect(row.textContent).toContain("5,350.00");
    // The PO's own date, short, in the Buddhist year (not the day it was saved: the 16th).
    expect(row.textContent).toContain("15 ธ.ค. 2569");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("ใบสั่งซื้อที่บันทึกไว้");
  });

  it("a PO saved with no date shows the day it was saved instead of a dash — the day its range is read on", async () => {
    await renderPage();
    expect(screen.getByText("PO011226-01").closest("tr")!.textContent).toContain("1 ธ.ค. 2569");
  });

  it("each PO has its status chip, in the colours the old list used", async () => {
    await renderPage();
    const chip = (docNo: string, word: string) => within(screen.getByText(docNo).closest("tr")!).getByText(word);
    expect(chip("PO171226-01", "ใช้งานอยู่").className).toContain("bg-emerald-50");
    expect(chip("PO151226-02", "ยกเลิกแล้ว").className).toContain("bg-red-50");
    expect(chip("PO101226-01", "ออกใบใหม่แทนแล้ว").className).toContain("bg-amber-50");
    expect(chip("PO011226-01", "ใช้งานอยู่").className).toContain("bg-emerald-50");
  });

  it("a PO both cancelled and replaced is shown as cancelled", async () => {
    await renderPage({}, [{ ...POS[0], id: "po-both", docNo: "PO-BOTH", cancelledAt: at("2026-12-16"), supersededById: "po-x" }]);
    const row = (await screen.findByText("PO-BOTH")).closest("tr")!;
    expect(within(row).getByText("ยกเลิกแล้ว")).toBeInTheDocument();
    expect(within(row).queryByText("ออกใบใหม่แทนแล้ว")).toBeNull();
  });

  it("asks the list without a cache — a PO saved a moment ago must be in it", async () => {
    const fetchMock = await renderPage();
    expect(fetchMock).toHaveBeenCalledWith("/api/purchase-orders", { cache: "no-store" });
  });

  it("says how many it found", async () => {
    await renderPage();
    expect(screen.getByText("พบ 4 ใบ")).toBeInTheDocument();
  });

  it("a click on a row opens the PO; the number is a link for the keyboard", async () => {
    await renderPage();
    const row = screen.getByText("PO151226-02").closest("tr")!;
    fireEvent.click(within(row).getByText("ห้างขอไข่"));
    expect(push).toHaveBeenCalledWith("/purchase-order?id=po-15");
    expect(screen.getByRole("link", { name: "PO101226-01" }).getAttribute("href")).toBe("/purchase-order?id=po-10");
  });

  it("the id in the address is encoded", async () => {
    await renderPage({}, [{ ...POS[0], id: "a b/c?d", docNo: "PO-ODD" }]);
    fireEvent.click(within(screen.getByText("PO-ODD").closest("tr")!).getByText("บริษัท กอไก่ จำกัด"));
    expect(push).toHaveBeenCalledWith("/purchase-order?id=a%20b%2Fc%3Fd");
  });

  it("the toolbar has the way back to the admin hub and + สร้างใบสั่งซื้อใหม่, which opens a blank PO", async () => {
    await renderPage();
    expect(screen.getByRole("link", { name: /กลับหน้าระบบจัดการ/ }).getAttribute("href")).toBe("/adminpanel");
    expect(screen.getByRole("link", { name: "+ สร้างใบสั่งซื้อใหม่" }).getAttribute("href")).toBe("/purchase-order");
  });

  it("uses no native <select> — the status filter is the shared SearchableDropdown", async () => {
    await renderPage();
    expect(document.querySelectorAll("select").length).toBe(0);
    expect(statusButton()).not.toBeNull();
    expect(statusButton().textContent).toContain("ทั้งหมด (4)");
  });

  it("with none saved, offers to make one", async () => {
    mockFetch({}, []);
    render(<SavedPurchaseOrdersPage />);
    expect(await screen.findByText("ยังไม่มีใบสั่งซื้อที่บันทึกไว้")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "สร้างใบสั่งซื้อใหม่" }).getAttribute("href")).toBe("/purchase-order");
  });

  it("a failed load says so and ลองใหม่ asks again", async () => {
    const fetchMock = mockFetch({}, { error: "x" }, 500);
    render(<SavedPurchaseOrdersPage />);
    expect(await screen.findByText("โหลดรายการใบสั่งซื้อไม่สำเร็จ")).toBeInTheDocument();
    mockFetch();
    fireEvent.click(screen.getByRole("button", { name: "ลองใหม่" }));
    expect(await screen.findByText("PO011226-01")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("an answer that is not a list is a failed load, not an empty one", async () => {
    mockFetch({}, { rows: [] });
    render(<SavedPurchaseOrdersPage />);
    expect(await screen.findByText("โหลดรายการใบสั่งซื้อไม่สำเร็จ")).toBeInTheDocument();
    expect(screen.queryByText("ยังไม่มีใบสั่งซื้อที่บันทึกไว้")).toBeNull();
  });

  it("no connection is a failed load too", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      })
    );
    render(<SavedPurchaseOrdersPage />);
    expect(await screen.findByText("โหลดรายการใบสั่งซื้อไม่สำเร็จ")).toBeInTheDocument();
  });

  it("an odd entry in the list (no id, not an object) is left out and does not break the page", async () => {
    mockFetch({}, [null, "x", { docNo: "PO-NOID" }, ...POS]);
    render(<SavedPurchaseOrdersPage />);
    await screen.findByText("PO011226-01");
    expect(visibleDocNos()).toEqual(["PO171226-01", "PO151226-02", "PO101226-01", "PO011226-01"]);
  });

  it("sends a signed-out visitor to the login page — and loads nothing", async () => {
    auth.isLoggedIn = false;
    const fetchMock = mockFetch();
    render(<SavedPurchaseOrdersPage />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/login"));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.queryByText("PO011226-01")).toBeNull();
  });
});

describe("/purchase-order/saved — ค้นหา", () => {
  it("searches the number and the supplier", async () => {
    await renderPage();
    search("ขอไข่");
    await waitFor(() => expect(visibleDocNos()).toEqual(["PO151226-02"]));
    search("กอไก่");
    await waitFor(() => expect(visibleDocNos()).toEqual(["PO171226-01", "PO101226-01"]));
    search("011226");
    await waitFor(() => expect(visibleDocNos()).toEqual(["PO011226-01"]));
    search("acme");
    await waitFor(() => expect(visibleDocNos()).toEqual(["PO011226-01"]));
  });

  it("says nothing matched — not that there are no POs — when a search hides them all", async () => {
    await renderPage();
    search("ไม่มีชื่อนี้");
    expect(await screen.findByText(/ไม่พบใบสั่งซื้อที่ตรงกับการค้นหา/)).toBeInTheDocument();
    expect(screen.queryByText("ยังไม่มีใบสั่งซื้อที่บันทึกไว้")).toBeNull();
    expect(screen.queryByTestId(TABLE)).toBeNull();
  });

  it("the ✕ clears the search", async () => {
    await renderPage();
    search("ขอไข่");
    await waitFor(() => expect(visibleDocNos()).toHaveLength(1));
    fireEvent.click(screen.getByRole("button", { name: "ล้างคำค้น" }));
    await waitFor(() => expect(visibleDocNos()).toHaveLength(4));
  });
});

describe("/purchase-order/saved — สถานะ", () => {
  it("offers ทั้งหมด and each status, every one with its count", async () => {
    await renderPage();
    fireEvent.click(statusButton());
    const labels = [...statusPanel().querySelectorAll("button")].map((b) => b.textContent?.trim());
    expect(labels).toEqual(["ทั้งหมด (4)", "ใช้งานอยู่ (2)", "ยกเลิกแล้ว (1)", "ออกใบใหม่แทนแล้ว (1)"]);
    // A handful of fixed rows: no search box in the panel.
    expect(within(statusPanel()).queryByRole("textbox")).toBeNull();
  });

  it("shows only the POs in the chosen status", async () => {
    await renderPage();
    pickStatus("ใช้งานอยู่");
    await waitFor(() => expect(visibleDocNos()).toEqual(["PO171226-01", "PO011226-01"]));
    expect(screen.getByText("พบ 2 ใบ")).toBeInTheDocument();
    expect(statusButton().textContent).toContain("ใช้งานอยู่ (2)");

    pickStatus("ยกเลิกแล้ว");
    await waitFor(() => expect(visibleDocNos()).toEqual(["PO151226-02"]));

    pickStatus("ออกใบใหม่แทนแล้ว");
    await waitFor(() => expect(visibleDocNos()).toEqual(["PO101226-01"]));

    pickStatus("ทั้งหมด");
    await waitFor(() => expect(visibleDocNos()).toHaveLength(4));
  });

  it("the counts follow the search and the date range, so each number is what choosing it would show", async () => {
    await renderPage();
    search("กอไก่"); // po-17 (in use) and po-10 (replaced)
    await waitFor(() => expect(visibleDocNos()).toHaveLength(2));
    fireEvent.click(statusButton());
    const labels = [...statusPanel().querySelectorAll("button")].map((b) => b.textContent?.trim());
    expect(labels).toEqual(["ทั้งหมด (2)", "ใช้งานอยู่ (1)", "ยกเลิกแล้ว (0)", "ออกใบใหม่แทนแล้ว (1)"]);
  });

  it("the counts do not shrink with the status chosen — only the search and the range move them", async () => {
    await renderPage();
    pickStatus("ยกเลิกแล้ว");
    await waitFor(() => expect(visibleDocNos()).toEqual(["PO151226-02"]));
    expect(statusButton().textContent).toContain("ยกเลิกแล้ว (1)");
    fireEvent.click(statusButton());
    expect(within(statusPanel()).getByText("ใช้งานอยู่ (2)")).toBeInTheDocument();
  });

  it("says nothing matched when the status leaves none", async () => {
    await renderPage();
    search("acme"); // the one PO of Acme is in use
    await waitFor(() => expect(visibleDocNos()).toHaveLength(1));
    pickStatus("ยกเลิกแล้ว");
    expect(await screen.findByText(/ไม่พบใบสั่งซื้อที่ตรงกับ/)).toBeInTheDocument();
    expect(screen.queryByText("ยังไม่มีใบสั่งซื้อที่บันทึกไว้")).toBeNull();
  });
});

describe("/purchase-order/saved — ช่วงวันที่", () => {
  it("is read on the date printed on the PO — both ends included — not the day it was saved", async () => {
    await renderPage();
    setRange("2026-12-15", "2026-12-15");
    // po-15 carries 15 Dec but was saved on the 16th; po-17 and po-10 are other days.
    await waitFor(() => expect(visibleDocNos()).toEqual(["PO151226-02"]));
    setRange("2026-12-10", "2026-12-15");
    await waitFor(() => expect(visibleDocNos()).toEqual(["PO151226-02", "PO101226-01"]));
    expect(screen.getByText("พบ 2 ใบ")).toBeInTheDocument();
  });

  it("a PO with no date on it is found on the day it was saved", async () => {
    await renderPage();
    setRange("2026-12-01", "2026-12-01");
    await waitFor(() => expect(visibleDocNos()).toEqual(["PO011226-01"]));
    setRange("2026-12-02", "2026-12-31");
    await waitFor(() => expect(visibleDocNos()).toEqual(["PO171226-01", "PO151226-02", "PO101226-01"]));
  });

  it("takes one end on its own, and says so", async () => {
    await renderPage();
    setRange("2026-12-15", undefined);
    await waitFor(() => expect(visibleDocNos()).toEqual(["PO171226-01", "PO151226-02"]));
    // "เป็นต้นมา" belongs to the caption alone — "ตั้งแต่" is also the field label.
    expect(screen.getByText(/เป็นต้นมา/)).toBeInTheDocument();
  });

  it("names the date it reads — the PO's own — and says so when the range runs backwards", async () => {
    await renderPage();
    expect(screen.getByText(/ตามวันที่ของใบสั่งซื้อ/)).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText("วันที่สิ้นสุด"), { target: { value: "2026-12-05" } });
    fireEvent.change(screen.getByPlaceholderText("วันที่เริ่มต้น"), { target: { value: "2026-12-20" } });
    // Never a range that reads forwards but runs backwards: the end follows the start up.
    await waitFor(() =>
      expect(screen.queryByText(/อยู่หลังวันสิ้นสุด/) ?? screen.getByText(/กำลังดูใบสั่งซื้อ/)).toBeInTheDocument()
    );
  });

  it("ล้างช่วงวันที่ brings every PO back", async () => {
    await renderPage();
    setRange("2026-12-10", "2026-12-15");
    await waitFor(() => expect(visibleDocNos()).toHaveLength(2));
    fireEvent.click(screen.getByRole("button", { name: "ล้างช่วงวันที่" }));
    await waitFor(() => expect(visibleDocNos()).toHaveLength(4));
  });

  it("the วันนี้ shortcut shows only the POs dated today", async () => {
    await renderPage();
    fireEvent.click(screen.getByRole("button", { name: "วันนี้" }));
    await waitFor(() => expect(visibleDocNos()).toEqual(["PO171226-01"]));
  });

  it("a search, a range and a status narrow together", async () => {
    await renderPage();
    search("กอไก่");
    setRange("2026-12-01", "2026-12-12");
    pickStatus("ออกใบใหม่แทนแล้ว");
    await waitFor(() => expect(visibleDocNos()).toEqual(["PO101226-01"]));
    expect(screen.getByText("พบ 1 ใบ")).toBeInTheDocument();
  });
});

describe("/purchase-order/saved — ลบ", () => {
  it("the bin on a row asks first — with the number — then deletes that one and drops it", async () => {
    const fetchMock = await renderPage();
    fireEvent.click(screen.getByRole("button", { name: "ลบใบสั่งซื้อ PO151226-02" }));
    expect(
      screen.getByText('ต้องการลบใบสั่งซื้อ "PO151226-02" ออกจากระบบถาวรใช่หรือไม่? การกระทำนี้ไม่สามารถย้อนกลับได้')
    ).toBeInTheDocument();
    // Nothing has been sent yet.
    expect(deleteCalls(fetchMock)).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "ลบถาวร" }));
    await waitFor(() => expect(deleteCalls(fetchMock)).toEqual(["/api/purchase-orders/po-15"]));
    await waitFor(() => expect(visibleDocNos()).toEqual(["PO171226-01", "PO101226-01", "PO011226-01"]));
    expect(await screen.findByText(/ลบใบสั่งซื้อ PO151226-02 แล้ว/)).toBeInTheDocument();
    // The bin did not also open the PO.
    expect(push).not.toHaveBeenCalled();
    // The status counts follow.
    expect(screen.getByText("พบ 3 ใบ")).toBeInTheDocument();
    expect(statusButton().textContent).toContain("ทั้งหมด (3)");
  });

  it("ยกเลิก in the question deletes nothing", async () => {
    const fetchMock = await renderPage();
    fireEvent.click(screen.getByRole("button", { name: "ลบใบสั่งซื้อ PO171226-01" }));
    fireEvent.click(screen.getByRole("button", { name: "ยกเลิก" }));
    expect(screen.queryByText(/ออกจากระบบถาวรใช่หรือไม่/)).toBeNull();
    expect(deleteCalls(fetchMock)).toEqual([]);
    expect(visibleDocNos()).toHaveLength(4);
  });

  it("a PO of ANY status can be deleted — in use, cancelled or replaced", async () => {
    const fetchMock = await renderPage();
    for (const docNo of ["PO171226-01", "PO151226-02", "PO101226-01"]) {
      fireEvent.click(screen.getByRole("button", { name: `ลบใบสั่งซื้อ ${docNo}` }));
      fireEvent.click(screen.getByRole("button", { name: "ลบถาวร" }));
      await waitFor(() => expect(screen.queryByText(docNo)).toBeNull());
    }
    expect(deleteCalls(fetchMock)).toEqual(["/api/purchase-orders/po-17", "/api/purchase-orders/po-15", "/api/purchase-orders/po-10"]);
  });

  it("a PO the server cannot find says so, and the row stays", async () => {
    await renderPage({ "po-15": { status: 404, body: { error: "ไม่พบใบสั่งซื้อ" } } });
    fireEvent.click(screen.getByRole("button", { name: "ลบใบสั่งซื้อ PO151226-02" }));
    fireEvent.click(screen.getByRole("button", { name: "ลบถาวร" }));
    // The toast reads "❌ <reason>" — the server's reason.
    expect(await screen.findByText(/ไม่พบใบสั่งซื้อ$/)).toBeInTheDocument();
    expect(visibleDocNos()).toContain("PO151226-02");
    // The question is closed again.
    expect(screen.queryByText(/ออกจากระบบถาวรใช่หรือไม่/)).toBeNull();
  });

  it("a refusal that gives no reason is still told, in our words", async () => {
    await renderPage({ "po-15": { status: 404, body: undefined }, "po-17": { status: 500, body: {} } });
    fireEvent.click(screen.getByRole("button", { name: "ลบใบสั่งซื้อ PO151226-02" }));
    fireEvent.click(screen.getByRole("button", { name: "ลบถาวร" }));
    expect(await screen.findByText(/ไม่พบใบสั่งซื้อนี้แล้ว/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "ลบใบสั่งซื้อ PO171226-01" }));
    fireEvent.click(screen.getByRole("button", { name: "ลบถาวร" }));
    expect(await screen.findByText(/ลบไม่สำเร็จ/)).toBeInTheDocument();
    expect(visibleDocNos()).toHaveLength(4);
  });

  it("no connection while deleting says so, and the row stays", async () => {
    const fetchMock = vi.fn(async (...args: [RequestInfo | URL, RequestInit?]) => {
      if (args[1]?.method === "DELETE") throw new TypeError("Failed to fetch");
      return { ok: true, status: 200, json: async () => POS };
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<SavedPurchaseOrdersPage />);
    await screen.findByText("PO011226-01");
    fireEvent.click(screen.getByRole("button", { name: "ลบใบสั่งซื้อ PO171226-01" }));
    fireEvent.click(screen.getByRole("button", { name: "ลบถาวร" }));
    expect(await screen.findByText(/เชื่อมต่อไม่สำเร็จ/)).toBeInTheDocument();
    expect(visibleDocNos()).toContain("PO171226-01");
  });

  it("a PO with no number is still deletable, and the question calls it by something", async () => {
    await renderPage({}, [{ ...POS[0], docNo: "" }, ...POS.slice(1)]);
    fireEvent.click(await screen.findByRole("button", { name: /ลบใบสั่งซื้อ \(ไม่มีเลขที่\)/ }));
    expect(screen.getByText(/ต้องการลบใบสั่งซื้อ "\(ไม่มีเลขที่\)"/)).toBeInTheDocument();
  });
});

describe("/purchase-order/saved — เลือกหลายใบแล้วลบพร้อมกัน", () => {
  it("ticking a row selects it without opening the PO", async () => {
    await renderPage();
    fireEvent.click(screen.getByLabelText("เลือก PO011226-01"));
    expect(screen.getByRole("button", { name: /ลบที่เลือก \(1\)/ })).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });

  it("เลือกทั้งหมด ticks every row on screen — only the ones on screen, whatever hid the others", async () => {
    await renderPage();
    setRange("2026-12-10", "2026-12-15");
    await waitFor(() => expect(visibleDocNos()).toHaveLength(2));
    fireEvent.click(screen.getByRole("button", { name: "☑️ เลือกทั้งหมด" }));
    expect(screen.getByRole("button", { name: /ลบที่เลือก \(2\)/ })).toBeInTheDocument();
    expect(screen.getByText(/เลือกไว้ 2 จาก 2 ใบที่เห็นอยู่/)).toBeInTheDocument();

    // …and by status.
    fireEvent.click(screen.getByRole("button", { name: "ล้างช่วงวันที่" }));
    fireEvent.click(screen.getByRole("button", { name: "ล้างการเลือก" }));
    pickStatus("ยกเลิกแล้ว");
    await waitFor(() => expect(visibleDocNos()).toHaveLength(1));
    fireEvent.click(screen.getByRole("button", { name: "☑️ เลือกทั้งหมด" }));
    expect(screen.getByRole("button", { name: /ลบที่เลือก \(1\)/ })).toBeInTheDocument();
  });

  it("the box in the table's head ticks and unticks every row on screen", async () => {
    await renderPage();
    const head = screen.getByLabelText("เลือกทั้งหมดที่เห็นอยู่") as HTMLInputElement;
    fireEvent.click(head);
    expect(screen.getByRole("button", { name: /ลบที่เลือก \(4\)/ })).toBeInTheDocument();
    expect((screen.getByLabelText("เลือกทั้งหมดที่เห็นอยู่") as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByLabelText("เลือกทั้งหมดที่เห็นอยู่"));
    expect(screen.queryByRole("button", { name: /ลบที่เลือก/ })).toBeNull();
  });

  it("deletes the selected POs one at a time, names the count, the statuses and the range first, and drops them from the table", async () => {
    const fetchMock = await renderPage();
    setRange("2026-12-10", "2026-12-15");
    await waitFor(() => expect(visibleDocNos()).toHaveLength(2));
    fireEvent.click(screen.getByRole("button", { name: "☑️ เลือกทั้งหมด" }));
    fireEvent.click(screen.getByRole("button", { name: /ลบที่เลือก \(2\)/ }));

    // The question names the count, WHAT is about to go (a PO still in use is the one to notice) and the range, so a wrong month shows before ลบ.
    expect(screen.getByText(/กำลังจะลบใบสั่งซื้อ 2 ใบ/)).toBeInTheDocument();
    expect(screen.getByText(/ยกเลิกแล้ว 1 ใบ · ออกใบใหม่แทนแล้ว 1 ใบ/)).toBeInTheDocument();
    expect(screen.getByText(/ช่วงวันที่: 10 Dec 2026 ถึง 15 Dec 2026/)).toBeInTheDocument();
    expect(deleteCalls(fetchMock)).toEqual([]);

    fireEvent.click(screen.getByRole("button", { name: "ลบ 2 ใบ" }));
    await waitFor(() => expect(deleteCalls(fetchMock)).toHaveLength(2));
    expect(deleteCalls(fetchMock).sort()).toEqual(["/api/purchase-orders/po-10", "/api/purchase-orders/po-15"]);

    fireEvent.click(screen.getByRole("button", { name: "ล้างช่วงวันที่" }));
    await waitFor(() => expect(visibleDocNos()).toEqual(["PO171226-01", "PO011226-01"]));
    expect(await screen.findByText(/ลบแล้ว 2 ใบ/)).toBeInTheDocument();
  });

  it("the question counts a PO still in use among the ones about to go", async () => {
    await renderPage();
    fireEvent.click(screen.getByRole("button", { name: "☑️ เลือกทั้งหมด" }));
    fireEvent.click(screen.getByRole("button", { name: /ลบที่เลือก \(4\)/ }));
    expect(screen.getByText(/ใช้งานอยู่ 2 ใบ · ยกเลิกแล้ว 1 ใบ · ออกใบใหม่แทนแล้ว 1 ใบ/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "ยกเลิก" }));
    expect(screen.queryByText(/กำลังจะลบใบสั่งซื้อ/)).toBeNull();
  });

  // THE SAFETY PROPERTY: tick rows, narrow the filter, delete — the rows that are no longer in front of the admin must survive.
  it("never deletes a ticked row the filter has hidden — by date", async () => {
    const fetchMock = await renderPage();
    fireEvent.click(screen.getByRole("button", { name: "☑️ เลือกทั้งหมด" })); // all 4
    expect(screen.getByRole("button", { name: /ลบที่เลือก \(4\)/ })).toBeInTheDocument();

    setRange("2026-12-15", "2026-12-15"); // only PO151226-02 left on screen
    await waitFor(() => expect(visibleDocNos()).toEqual(["PO151226-02"]));
    expect(screen.getByText(/อีก 3 ใบที่ติ๊กไว้ถูกตัวกรองซ่อนอยู่ จะไม่ถูกลบ/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /ลบที่เลือก \(1\)/ }));
    fireEvent.click(screen.getByRole("button", { name: "ลบ 1 ใบ" }));
    await waitFor(() => expect(deleteCalls(fetchMock)).toEqual(["/api/purchase-orders/po-15"]));
  });

  it("never deletes a ticked row the filter has hidden — by status or by search", async () => {
    const fetchMock = await renderPage();
    fireEvent.click(screen.getByRole("button", { name: "☑️ เลือกทั้งหมด" }));
    pickStatus("ออกใบใหม่แทนแล้ว");
    await waitFor(() => expect(visibleDocNos()).toEqual(["PO101226-01"]));
    fireEvent.click(screen.getByRole("button", { name: /ลบที่เลือก \(1\)/ }));
    fireEvent.click(screen.getByRole("button", { name: "ลบ 1 ใบ" }));
    await waitFor(() => expect(deleteCalls(fetchMock)).toEqual(["/api/purchase-orders/po-10"]));

    // And the ones still ticked and hidden are not reached by a search either.
    pickStatus("ทั้งหมด");
    search("acme");
    await waitFor(() => expect(visibleDocNos()).toEqual(["PO011226-01"]));
    fireEvent.click(screen.getByRole("button", { name: /ลบที่เลือก \(1\)/ }));
    fireEvent.click(screen.getByRole("button", { name: "ลบ 1 ใบ" }));
    await waitFor(() => expect(deleteCalls(fetchMock)).toEqual(["/api/purchase-orders/po-10", "/api/purchase-orders/po-nodate"]));
  });

  it("names the POs the server refused, and keeps them, while the rest go", async () => {
    const fetchMock = await renderPage({
      "po-10": { status: 500, body: { error: "ลบใบสั่งซื้อไม่สำเร็จ" } },
      "po-15": { status: 404, body: { error: "ไม่พบใบสั่งซื้อ" } },
    });
    fireEvent.click(screen.getByRole("button", { name: "☑️ เลือกทั้งหมด" }));
    fireEvent.click(screen.getByRole("button", { name: /ลบที่เลือก \(4\)/ }));
    fireEvent.click(screen.getByRole("button", { name: "ลบ 4 ใบ" }));
    await waitFor(() => expect(deleteCalls(fetchMock)).toHaveLength(4));

    const report = await screen.findByRole("alert");
    expect(within(report).getByRole("heading", { name: /ลบไม่ได้ 2 ใบ/ })).toBeInTheDocument();
    const listed = within(report).getAllByRole("listitem");
    expect(listed).toHaveLength(2);
    // In the order they were tried, each with its own reason.
    expect(listed[0].textContent).toContain("PO151226-02");
    expect(listed[0].textContent).toContain("ไม่พบใบสั่งซื้อ");
    expect(listed[1].textContent).toContain("PO101226-01");
    expect(listed[1].textContent).toContain("ลบใบสั่งซื้อไม่สำเร็จ");

    await waitFor(() => expect(visibleDocNos()).toEqual(["PO151226-02", "PO101226-01"]));
    // A refused one stays ticked, ready for another try.
    expect((screen.getByLabelText("เลือก PO101226-01") as HTMLInputElement).checked).toBe(true);
    expect(screen.getByText(/ลบแล้ว 2 ใบ/)).toBeInTheDocument();
    expect(screen.getByText(/ลบไม่ได้ 2 ใบ/, { selector: "span" })).toBeInTheDocument();

    // The report can be closed.
    fireEvent.click(within(report).getByRole("button", { name: "ปิด" }));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("two POs with the same number are both named in the report — none is lost under the other", async () => {
    const twins = [
      { ...POS[0], id: "twin-1", docNo: "PO-TWIN" },
      { ...POS[0], id: "twin-2", docNo: "PO-TWIN" },
    ];
    await renderPage({ "twin-1": { status: 500, body: { error: "ขัดข้อง" } }, "twin-2": { status: 500, body: { error: "ขัดข้อง" } } }, twins);
    fireEvent.click(screen.getByRole("button", { name: "☑️ เลือกทั้งหมด" }));
    fireEvent.click(screen.getByRole("button", { name: /ลบที่เลือก \(2\)/ }));
    fireEvent.click(screen.getByRole("button", { name: "ลบ 2 ใบ" }));
    const report = await screen.findByRole("alert");
    expect(within(report).getAllByRole("listitem")).toHaveLength(2);
  });

  it("a dropped connection mid-sweep is reported for that PO, and the sweep carries on", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (init?.method === "DELETE") {
        if (url.endsWith("po-15")) throw new TypeError("Failed to fetch");
        return { ok: true, status: 200, json: async () => ({ success: true }) };
      }
      return { ok: true, status: 200, json: async () => POS };
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<SavedPurchaseOrdersPage />);
    await screen.findByText("PO011226-01");
    fireEvent.click(screen.getByRole("button", { name: "☑️ เลือกทั้งหมด" }));
    fireEvent.click(screen.getByRole("button", { name: /ลบที่เลือก \(4\)/ }));
    fireEvent.click(screen.getByRole("button", { name: "ลบ 4 ใบ" }));
    const report = await screen.findByRole("alert");
    expect(within(report).getByRole("listitem").textContent).toContain("PO151226-02 — เชื่อมต่อไม่สำเร็จ");
    await waitFor(() => expect(visibleDocNos()).toEqual(["PO151226-02"]));
  });

  it("when every delete is refused, nothing leaves the table", async () => {
    const all: DeleteBehaviour = Object.fromEntries(POS.map((p) => [p.id, { status: 500, body: { error: "ขัดข้อง" } }]));
    const fetchMock = await renderPage(all);
    fireEvent.click(screen.getByRole("button", { name: "☑️ เลือกทั้งหมด" }));
    fireEvent.click(screen.getByRole("button", { name: /ลบที่เลือก \(4\)/ }));
    fireEvent.click(screen.getByRole("button", { name: "ลบ 4 ใบ" }));
    await waitFor(() => expect(deleteCalls(fetchMock)).toHaveLength(4));
    expect(await screen.findByText(/ลบไม่ได้ 4 ใบ/, { selector: "h3" })).toBeInTheDocument();
    expect(visibleDocNos()).toHaveLength(4);
  });

  it("เลือกทั้งหมด takes at most 100 at a time and says what it left", async () => {
    const lots = Array.from({ length: 120 }, (_, i) => ({
      ...POS[0],
      id: `bulk-${i}`,
      docNo: `PO-B${String(i).padStart(3, "0")}`,
    }));
    mockFetch({}, lots);
    render(<SavedPurchaseOrdersPage />);
    await screen.findByText("PO-B000");
    fireEvent.click(screen.getByRole("button", { name: "☑️ เลือกทั้งหมด" }));
    expect(screen.getByRole("button", { name: /ลบที่เลือก \(100\)/ })).toBeInTheDocument();
    expect(screen.getByText(/เลือกไว้ 100 จาก 120 ใบที่เห็นอยู่/)).toBeInTheDocument();
    expect(screen.getByText(/เลือกทั้งหมดได้ครั้งละ 100 ใบ/)).toBeInTheDocument();
    expect(screen.getByText(/เลือกได้ครั้งละไม่เกิน 100 ใบ จึงเลือกให้ 100 ใบ \(เหลืออีก 20 ใบ/)).toBeInTheDocument();
  });

  it("ล้างการเลือก unticks everything", async () => {
    await renderPage();
    fireEvent.click(screen.getByRole("button", { name: "☑️ เลือกทั้งหมด" }));
    fireEvent.click(screen.getByRole("button", { name: "ล้างการเลือก" }));
    expect(screen.queryByRole("button", { name: /ลบที่เลือก/ })).not.toBeInTheDocument();
  });
});
