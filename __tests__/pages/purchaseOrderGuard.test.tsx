/**
 * /purchase-order — step P.5, the warning before leaving the page with unsaved work (useLeaveGuard / LeaveGuardModal, as /service-job has).
 *
 * "Unsaved" means the admin's own edits: the form differs from the snapshot taken when the PO was seeded, loaded, restored or saved. What the PAGE fills
 * in by itself — the new number, the default approver, the supplier of `?supplierId=` — is never an edit. It applies only while EDITING (a new PO, or a
 * replacement); a PO that is only looked at never asks. It stands in front of the browser's close / refresh (beforeunload), the toolbar's
 * "📄 ใบสั่งซื้อที่บันทึกไว้", AdminHomeButton, and "+ สร้างใบใหม่" (starting a new PO throws the current one away too).
 */
import { render, screen, fireEvent, waitFor, configure } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { SAVED_PO, stubPoFetch, type PoFetchOptions } from "../helpers/poPageFetch";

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
});

afterEach(() => {
  window.history.pushState({}, "", "/purchase-order");
  vi.unstubAllGlobals();
});

const MODAL_TITLE = "มีการเปลี่ยนแปลงที่ยังไม่ได้บันทึก";
const modal = () => screen.queryByText(MODAL_TITLE);
const savedButton = () => screen.getByRole("button", { name: "📄 ใบสั่งซื้อที่บันทึกไว้" });
const newButton = () => screen.getByRole("button", { name: "+ สร้างใบใหม่" });
const supplierBox = () => screen.getByLabelText("ชื่อบริษัทซัพพลายเออร์") as HTMLInputElement;
const stay = () => fireEvent.click(screen.getByRole("button", { name: /อยู่ต่อในหน้านี้/ }));
const discard = () => fireEvent.click(screen.getByRole("button", { name: /ออกโดยไม่บันทึก/ }));
const saveAndLeave = () => fireEvent.click(screen.getByRole("button", { name: /บันทึกแล้วออก/ }));

/** What the browser's close / refresh would see: was the page asked to stop it? */
function beforeUnloadAsks(): boolean {
  const e = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(e);
  return e.defaultPrevented;
}

async function freshPo(options: PoFetchOptions = {}) {
  const stub = stubPoFetch(options);
  render(<PurchaseOrderPage />);
  const box = (await screen.findByLabelText("เลขที่ใบสั่งซื้อ")) as HTMLInputElement;
  await waitFor(() => expect(box.value).toMatch(/^PO\d{6}-\d{2}$/));
  return stub;
}

function typeSupplier(value = "บริษัท ทดสอบ จำกัด") {
  fireEvent.change(supplierBox(), { target: { value } });
}
/** Enough to be saved: the supplier's name and one item (the two blockers). */
function typeSavable() {
  typeSupplier();
  fireEvent.change(screen.getByLabelText("ชื่อรายการ 1"), { target: { value: "น็อต" } });
}
const settle = (ms = 80) => new Promise((r) => setTimeout(r, ms));

describe("a PO nobody has touched asks nothing", () => {
  it("a fresh PO (its number minted by the page): closing or refreshing is not stopped, and the saved list opens at once", async () => {
    await freshPo();
    await settle();
    expect(beforeUnloadAsks()).toBe(false);
    fireEvent.click(savedButton());
    expect(modal()).toBeNull();
    expect(pushMock).toHaveBeenCalledWith("/purchase-order/saved");
  });

  it("the default approver the page fills in is not an edit", async () => {
    await freshPo({ defaultApprover: { salespersonId: "p2" } });
    await waitFor(() => expect(document.getElementById("po-approver")!.textContent).toBe("คุณสมศรี อนุมัติ"));
    expect(beforeUnloadAsks()).toBe(false);
    fireEvent.click(savedButton());
    expect(modal()).toBeNull();
    expect(pushMock).toHaveBeenCalledWith("/purchase-order/saved");
  });

  it("…not even when the default arrives AFTER the PO is on screen (the answer is slow)", async () => {
    let release!: () => void;
    const holdDefault = new Promise<void>((r) => {
      release = r;
    });
    await freshPo({ defaultApprover: { salespersonId: "p2" }, holdDefault });
    expect(document.getElementById("po-approver")!.textContent).not.toBe("คุณสมศรี อนุมัติ");
    expect(beforeUnloadAsks()).toBe(false);
    release();
    await waitFor(() => expect(document.getElementById("po-approver")!.textContent).toBe("คุณสมศรี อนุมัติ"));
    expect(beforeUnloadAsks()).toBe(false);
  });

  it("the supplier of ?supplierId= that the page picks is not an edit either", async () => {
    window.history.pushState({}, "", "/purchase-order?supplierId=s1");
    await freshPo();
    await waitFor(() => expect(supplierBox().value).toBe("บริษัท ก จำกัด"));
    expect(beforeUnloadAsks()).toBe(false);
    fireEvent.click(savedButton());
    expect(modal()).toBeNull();
    expect(pushMock).toHaveBeenCalledWith("/purchase-order/saved");
  });

  it("an edit of the page's own fill (the admin changes the default approver) IS an edit", async () => {
    await freshPo({ defaultApprover: { salespersonId: "p2" } });
    await waitFor(() => expect(document.getElementById("po-approver")!.textContent).toBe("คุณสมศรี อนุมัติ"));
    fireEvent.click(document.getElementById("po-approver")!);
    fireEvent.click(await screen.findByText("คุณวิชัย ยอดขาย"));
    expect(beforeUnloadAsks()).toBe(true);
  });

  it("typing and then putting it back is no change", async () => {
    await freshPo();
    typeSupplier("ก");
    expect(beforeUnloadAsks()).toBe(true);
    typeSupplier("");
    expect(beforeUnloadAsks()).toBe(false);
  });

  it("+ สร้างใบใหม่ on a PO nobody touched starts a new one at once, with no question", async () => {
    await freshPo();
    fireEvent.click(newButton());
    await settle();
    expect(modal()).toBeNull();
    expect(screen.getByLabelText("เลขที่ใบสั่งซื้อ")).toBeInTheDocument();
    expect(pushMock).not.toHaveBeenCalled();
  });
});

describe("after the admin's own edit the page asks before it is left", () => {
  it("the browser's close / refresh is stopped", async () => {
    await freshPo();
    typeSupplier();
    expect(beforeUnloadAsks()).toBe(true);
  });

  it("📄 ใบสั่งซื้อที่บันทึกไว้ asks first; อยู่ต่อในหน้านี้ stays with everything typed and goes nowhere", async () => {
    await freshPo();
    typeSupplier();
    fireEvent.click(savedButton());
    expect(modal()).not.toBeNull();
    expect(pushMock).not.toHaveBeenCalled();
    stay();
    expect(modal()).toBeNull();
    expect(supplierBox().value).toBe("บริษัท ทดสอบ จำกัด");
    expect(pushMock).not.toHaveBeenCalled();
    expect(beforeUnloadAsks()).toBe(true);
  });

  it("ออกโดยไม่บันทึก leaves for where the admin was going", async () => {
    await freshPo();
    typeSupplier();
    fireEvent.click(savedButton());
    discard();
    expect(pushMock).toHaveBeenCalledWith("/purchase-order/saved");
    expect(modal()).toBeNull();
  });

  it("บันทึกแล้วออก saves the PO first and only then goes on", async () => {
    const { createCalls } = await freshPo();
    typeSavable();
    fireEvent.click(savedButton());
    saveAndLeave();
    await waitFor(() => expect(createCalls).toHaveLength(1));
    await waitFor(() => expect(pushMock).toHaveBeenCalledWith("/purchase-order/saved"));
    expect(createCalls[0].data.supplierCompany).toBe("บริษัท ทดสอบ จำกัด");
    expect(replaceMock).toHaveBeenCalledWith(expect.stringContaining("/purchase-order?id="));
  });

  it("…and does NOT go on when the save does not land: the question stays, nothing is left behind", async () => {
    const { createCalls } = await freshPo({ createResponses: [{ status: 500, body: { error: "เซิร์ฟเวอร์ล้ม" } }] });
    typeSavable();
    fireEvent.click(savedButton());
    saveAndLeave();
    await waitFor(() => expect(createCalls).toHaveLength(1));
    await settle();
    expect(pushMock).not.toHaveBeenCalled();
    expect(modal()).not.toBeNull();
  });

  it("บันทึกแล้วออก is off while the PO could not be saved anyway (no supplier name)", async () => {
    await freshPo();
    fireEvent.change(document.getElementById("po-note")!, { target: { value: "หมายเหตุ" } });
    fireEvent.click(savedButton());
    expect((screen.getByRole("button", { name: /บันทึกแล้วออก/ }) as HTMLButtonElement).disabled).toBe(true);
    discard();
    expect(pushMock).toHaveBeenCalledWith("/purchase-order/saved");
  });

  it("the way home (AdminHomeButton) and the Dashboard ask too, and a modified click still opens a new tab without asking", async () => {
    await freshPo();
    typeSupplier();
    fireEvent.click(screen.getByRole("link", { name: /กลับหน้าระบบจัดการ/ }), { ctrlKey: true });
    expect(modal()).toBeNull();
    fireEvent.click(screen.getByRole("link", { name: /กลับหน้าระบบจัดการ/ }));
    expect(modal()).not.toBeNull();
    expect(pushMock).not.toHaveBeenCalled();
    discard();
    expect(pushMock).toHaveBeenCalledWith("/adminpanel");

    pushMock.mockClear();
    typeSupplier("บริษัท สอง จำกัด");
    fireEvent.click(screen.getByRole("link", { name: /Dashboard/ }));
    expect(modal()).not.toBeNull();
    discard();
    expect(pushMock).toHaveBeenCalledWith("/dashboard");
  });

  it("an edit that the page then moves on from (it saves) leaves nothing to lose", async () => {
    const { createCalls } = await freshPo();
    typeSavable();
    fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
    // Whatever is still missing, the question "ยังขาดข้อมูลบางอย่าง" is answered: go on.
    fireEvent.click(await screen.findByRole("button", { name: "บันทึกต่อ" }));
    await waitFor(() => expect(createCalls).toHaveLength(1));
    await waitFor(() => expect(replaceMock).toHaveBeenCalled());
    await settle();
    expect(beforeUnloadAsks()).toBe(false);
    fireEvent.click(savedButton());
    expect(modal()).toBeNull();
    expect(pushMock).toHaveBeenCalledWith("/purchase-order/saved");
  });
});

describe("+ สร้างใบใหม่ throws the PO on screen away — so it asks when there is work in it", () => {
  it("asks; อยู่ต่อ keeps the PO as it is", async () => {
    await freshPo();
    typeSupplier();
    fireEvent.click(newButton());
    expect(modal()).not.toBeNull();
    stay();
    expect(modal()).toBeNull();
    expect(supplierBox().value).toBe("บริษัท ทดสอบ จำกัด");
    expect(pushMock).not.toHaveBeenCalled();
  });

  it("ออกโดยไม่บันทึก starts the new PO — empty, clean, and the old work is not saved", async () => {
    const { createCalls } = await freshPo();
    typeSupplier();
    fireEvent.click(newButton());
    discard();
    await waitFor(() => expect(supplierBox().value).toBe(""));
    expect(modal()).toBeNull();
    expect(createCalls).toHaveLength(0);
    expect(pushMock).not.toHaveBeenCalled();
    await settle();
    expect(beforeUnloadAsks()).toBe(false);
    // The new one is guarded again from its own first edit.
    typeSupplier("ก");
    expect(beforeUnloadAsks()).toBe(true);
  });

  it("บันทึกแล้วออก saves the PO on screen, then starts the new one", async () => {
    const { createCalls } = await freshPo();
    typeSavable();
    fireEvent.click(newButton());
    saveAndLeave();
    await waitFor(() => expect(createCalls).toHaveLength(1));
    await waitFor(() => expect(supplierBox().value).toBe(""));
    expect(createCalls[0].data.supplierCompany).toBe("บริษัท ทดสอบ จำกัด");
    expect(modal()).toBeNull();
    // Starting a new PO is not a page change.
    expect(pushMock).not.toHaveBeenCalled();
    await settle();
    expect(beforeUnloadAsks()).toBe(false);
  });
});

describe("a PO that is only looked at never asks", () => {
  async function viewed() {
    window.history.pushState({}, "", "/purchase-order?id=po1");
    stubPoFetch({ poById: { po1: SAVED_PO } });
    render(<PurchaseOrderPage />);
    await waitFor(() => expect(screen.getByRole("button", { name: /ออกใบใหม่แทนใบนี้/ })).toBeInTheDocument());
  }

  it("not the browser's close / refresh, not the saved list, not the way home, not + สร้างใบใหม่", async () => {
    await viewed();
    await settle();
    expect(beforeUnloadAsks()).toBe(false);
    fireEvent.click(savedButton());
    expect(modal()).toBeNull();
    expect(pushMock).toHaveBeenLastCalledWith("/purchase-order/saved");
    fireEvent.click(screen.getByRole("link", { name: /กลับหน้าระบบจัดการ/ }));
    expect(modal()).toBeNull();
    expect(pushMock).toHaveBeenLastCalledWith("/adminpanel");
    fireEvent.click(newButton());
    await settle();
    expect(modal()).toBeNull();
  });
});

describe("a replacement (ออกใบใหม่แทนใบนี้) is edited — and guarded — like a new PO", () => {
  it("the new number and date the page gives it are not edits; the admin's typing is", async () => {
    window.history.pushState({}, "", "/purchase-order?id=po1");
    stubPoFetch({ poById: { po1: SAVED_PO } });
    render(<PurchaseOrderPage />);
    await waitFor(() => expect(screen.getByRole("button", { name: /ออกใบใหม่แทนใบนี้/ })).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: /ออกใบใหม่แทนใบนี้/ }));
    await waitFor(() => expect(screen.getByLabelText("ชื่อบริษัทซัพพลายเออร์")).toBeInTheDocument());
    await settle();
    expect(beforeUnloadAsks()).toBe(false);
    fireEvent.click(savedButton());
    expect(modal()).toBeNull();
    expect(pushMock).toHaveBeenCalledWith("/purchase-order/saved");

    pushMock.mockClear();
    typeSupplier("บริษัท แทนที่ จำกัด");
    expect(beforeUnloadAsks()).toBe(true);
    fireEvent.click(savedButton());
    expect(modal()).not.toBeNull();
    expect(pushMock).not.toHaveBeenCalled();
  });
});
