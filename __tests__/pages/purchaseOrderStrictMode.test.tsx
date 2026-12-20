/**
 * /purchase-order inside <StrictMode> — what the page fills in by itself is still "nothing to lose", and an edit of the admin's still is.
 *
 * `useLeaveGuard` keeps its clean baseline as React STATE, and `setPoAuto` (the default approver arriving, the supplier of ?supplierId=, the number moving
 * past a taken one) calls `takeSnapshot` -> `setSnapshot(...)` INSIDE the `setPo` updater, so a state is set from inside another state's updater. It is the
 * SAME component, so it converges: React runs the updater at once, in the event, when nothing else is queued, and during the render of this component when
 * another update is already queued (two page-made fills landing in one tick) — there the set is a render-phase update of the same component. StrictMode
 * runs every updater twice; the second run is a no-op, because the mirror `cleanKeyRef` already holds the new key. These tests pin all of that: no React
 * warning on `console.error` ("Cannot update a component", "Too many re-renders", "not wrapped in act" ...), no `beforeunload` stop and no draft for
 * what the page filled in, and the stop and the draft for what the admin typed.
 */
import { StrictMode } from "react";
import { render, screen, fireEvent, waitFor, act, configure } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach, type MockInstance } from "vitest";
import { PO_DRAFTS_STORAGE_KEY } from "@/app/purchase-order/poDraft";
import { stubPoFetch, type PoFetchOptions } from "../helpers/poPageFetch";

const pushMock = vi.fn();
const replaceMock = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock, replace: replaceMock, prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/purchase-order",
  useSearchParams: () => new URLSearchParams(),
}));

const auth = { isLoggedIn: true, isLoading: false, user: { username: "admin", userId: "u1" } };
vi.mock("@/app/context/AuthContext", () => ({
  useAuth: () => auth,
}));

vi.mock("@/app/quotation/paperPdf", () => ({
  paperToPdf: async () => ({ save: () => {} }),
}));

import PurchaseOrderPage from "@/app/purchase-order/page";

configure({ asyncUtilTimeout: 5_000 });
vi.setConfig({ testTimeout: 30_000 });

let consoleError: MockInstance<typeof console.error>;

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  consoleError.mockRestore();
  window.history.pushState({}, "", "/purchase-order");
  vi.unstubAllGlobals();
});

/** Everything the page (or React) wrote to console.error, as text — it must be nothing. */
const errorsLogged = () => consoleError.mock.calls.map((args) => args.map((a) => (a instanceof Error ? a.message : String(a))).join(" "));

/** What the browser's close / refresh would see: was the page asked to stop it? */
function beforeUnloadAsks(): boolean {
  const e = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(e);
  return e.defaultPrevented;
}

const settle = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Let the draft timer (half a second) come due, inside act so whatever it sets is not a warning. */
const letDraftTimerRun = () =>
  act(async () => {
    await settle(800);
  });
const storedDrafts = (): Record<string, unknown> => JSON.parse(localStorage.getItem(PO_DRAFTS_STORAGE_KEY) || "{}");
const supplierBox = () => screen.getByLabelText("ชื่อบริษัทซัพพลายเออร์") as HTMLInputElement;
const numberBox = () => screen.getByLabelText("เลขที่ใบสั่งซื้อ") as HTMLInputElement;
const approverText = () => document.getElementById("po-approver")?.textContent ?? "";
const APPROVER = "คุณสมศรี อนุมัติ"; // salesperson p2 of the stub
const SUPPLIER = "บริษัท ก จำกัด"; // supplier s1 of the stub
const gate = () => {
  let open!: () => void;
  const wait = new Promise<void>((r) => {
    open = r;
  });
  return { wait, open };
};

/** The page inside StrictMode, up to its number being minted (a fresh PO is on screen). */
async function strictFreshPo(options: PoFetchOptions = {}) {
  const stub = stubPoFetch(options);
  render(
    <StrictMode>
      <PurchaseOrderPage />
    </StrictMode>
  );
  const box = (await screen.findByLabelText("เลขที่ใบสั่งซื้อ")) as HTMLInputElement;
  await waitFor(() => expect(box.value).toMatch(/^PO\d{6}-\d{2}$/));
  return stub;
}

describe("/purchase-order in StrictMode — what the page fills in is not an edit", () => {
  it("the default approver and the ?supplierId= supplier arrive on their own: no React warning, no stop on close, no draft after the timer", async () => {
    window.history.pushState({}, "", "/purchase-order?supplierId=s1");
    await strictFreshPo({ defaultApprover: { salespersonId: "p2" } });
    await waitFor(() => expect(approverText()).toBe(APPROVER));
    await waitFor(() => expect(supplierBox().value).toBe(SUPPLIER));

    expect(beforeUnloadAsks()).toBe(false);
    await letDraftTimerRun();
    expect(storedDrafts()["u1/new"]).toBeUndefined();
    expect(localStorage.getItem(PO_DRAFTS_STORAGE_KEY)).toBeNull();
    expect(beforeUnloadAsks()).toBe(false);
    expect(errorsLogged()).toEqual([]);
  });

  it("the default approver alone is the same", async () => {
    await strictFreshPo({ defaultApprover: { salespersonId: "p2" } });
    await waitFor(() => expect(approverText()).toBe(APPROVER));
    expect(beforeUnloadAsks()).toBe(false);
    await letDraftTimerRun();
    expect(localStorage.getItem(PO_DRAFTS_STORAGE_KEY)).toBeNull();
    expect(beforeUnloadAsks()).toBe(false);
    expect(errorsLogged()).toEqual([]);
  });

  it("two fills landing in ONE tick (one act) — the second updater runs during the render — are not an edit either, and not a warning", async () => {
    window.history.pushState({}, "", "/purchase-order?supplierId=s1");
    const approver = gate();
    const suppliers = gate();
    const { fetchMock } = stubPoFetch({ defaultApprover: { salespersonId: "p2" }, holdDefault: approver.wait });
    const base = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).startsWith("/api/suppliers")) await suppliers.wait;
      return base(input, init);
    });
    render(
      <StrictMode>
        <PurchaseOrderPage />
      </StrictMode>
    );
    const box = (await screen.findByLabelText("เลขที่ใบสั่งซื้อ")) as HTMLInputElement;
    await waitFor(() => expect(box.value).toMatch(/^PO\d{6}-\d{2}$/));
    // The fresh PO is on screen and has neither fill yet.
    expect(approverText()).not.toBe(APPROVER);
    expect(supplierBox().value).toBe("");
    expect(beforeUnloadAsks()).toBe(false);

    // Both answers are let go together: both fills are set within this one act, so they are applied in one render.
    await act(async () => {
      suppliers.open();
      approver.open();
      await settle(0);
    });
    expect(approverText()).toBe(APPROVER);
    expect(supplierBox().value).toBe(SUPPLIER);

    expect(beforeUnloadAsks()).toBe(false);
    await letDraftTimerRun();
    expect(localStorage.getItem(PO_DRAFTS_STORAGE_KEY)).toBeNull();
    expect(beforeUnloadAsks()).toBe(false);
    expect(errorsLogged()).toEqual([]);
  });

  it("...and after the page's own fills, a change the admin makes IS unsaved: close is stopped and a draft is kept", async () => {
    window.history.pushState({}, "", "/purchase-order?supplierId=s1");
    await strictFreshPo({ defaultApprover: { salespersonId: "p2" } });
    await waitFor(() => expect(approverText()).toBe(APPROVER));
    await waitFor(() => expect(supplierBox().value).toBe(SUPPLIER));
    expect(beforeUnloadAsks()).toBe(false);

    fireEvent.change(supplierBox(), { target: { value: "บริษัท ที่พิมพ์เอง จำกัด" } });
    expect(beforeUnloadAsks()).toBe(true);
    await waitFor(() => expect(storedDrafts()["u1/new"]).toBeDefined());
    expect(errorsLogged()).toEqual([]);

    // Put back as the page had filled it, the PO is clean again: the baseline the page's fills moved along is the one it is compared with.
    fireEvent.change(supplierBox(), { target: { value: SUPPLIER } });
    expect(beforeUnloadAsks()).toBe(false);
    expect(errorsLogged()).toEqual([]);
  });

  it("an edit made BEFORE a page fill arrives stays unsaved when the fill lands (the fill is one more difference)", async () => {
    const approver = gate();
    await strictFreshPo({ defaultApprover: { salespersonId: "p2" }, holdDefault: approver.wait });
    fireEvent.change(supplierBox(), { target: { value: "บริษัท ที่พิมพ์เอง จำกัด" } });
    expect(beforeUnloadAsks()).toBe(true);

    await act(async () => {
      approver.open();
      await settle(0);
    });
    await waitFor(() => expect(approverText()).toBe(APPROVER));
    expect(beforeUnloadAsks()).toBe(true);
    expect(supplierBox().value).toBe("บริษัท ที่พิมพ์เอง จำกัด");
    expect(errorsLogged()).toEqual([]);
  });

  it("the number moving past a taken one (409 docno-taken) on a PO the admin has edited is one more difference, and no warning", async () => {
    const used: string[] = [];
    const { createCalls } = await strictFreshPo({
      usedDocNos: used,
      createResponses: [{ status: 409, body: { error: "เลขที่ใบสั่งซื้อนี้ถูกใช้ไปแล้ว กรุณาเปลี่ยนเลขที่", code: "docno-taken" } }],
    });
    const first = numberBox().value;
    used.push(first); // someone else took it in the meantime
    fireEvent.change(supplierBox(), { target: { value: "บริษัท ทดสอบ จำกัด" } });
    fireEvent.change(screen.getByLabelText("ชื่อรายการ 1"), { target: { value: "น็อต" } });
    fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
    // Whatever is still missing, the question "ยังขาดข้อมูลบางอย่าง" is answered: go on.
    fireEvent.click(await screen.findByRole("button", { name: "บันทึกต่อ" }));
    await waitFor(() => expect(createCalls).toHaveLength(1));
    await waitFor(() => expect(numberBox().value).not.toBe(first));
    expect(numberBox().value).toMatch(/^PO\d{6}-\d{2}$/);
    expect(beforeUnloadAsks()).toBe(true);
    await letDraftTimerRun();
    expect(storedDrafts()["u1/new"]).toBeDefined();
    expect(errorsLogged()).toEqual([]);
  });
});
